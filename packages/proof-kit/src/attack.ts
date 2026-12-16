// This file is part of krnightforce.
// Copyright (C) krnightforce contributors
// SPDX-License-Identifier: Apache-2.0
// Licensed under the Apache License, Version 2.0 (the "License");
// You may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//	https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { readFileSync } from "node:fs";
import {
	ArgRef,
	type Assignment,
	type CircuitSpec,
	type Compiled,
	type InputSpec,
	type Observation,
	type Runner,
	type SetupCall,
	type Trace,
	normalize,
	publicStrings,
	scalarsOf,
	valueForms,
} from "./harness.js";
import { chooseSetup, unitSeed } from "./setup.js";
import { type LoadedSpec, covers, parseFact, unreadFacts } from "./spec.js";
import { typeToString } from "./types.js";
import {
	type Entropy,
	type Leaf,
	type Value,
	altSecret,
	baseLeafValue,
	candidates,
	entropyAssumed,
	entropyOf,
	getLeaf,
	guessableValue,
	leaves,
	masks,
	prng,
	rangedLeaves,
	same,
	samples,
	setLeaf,
	show,
	transcriptEncoding,
} from "./values.js";

/**
 * Verdict for one place where a hidden input changes what an observer sees.
 * - EXPOSED: the value is copied there verbatim.
 * - RECOVERABLE: trying candidate values reproduces the observation, so the value can be recovered.
 * - PARTIAL: different values collide, so a property of the value leaks (e.g. `x > 100`).
 * - TAG: a deterministic, non-recoverable function of a high-entropy value. Not a failure here,
 *   but it is the same every time the value is reused, so it can link actions (A3).
 * - MASKED: the difference also depends on another secret input (a salt or key), so it hides the value.
 */
/**
 * UNBOUND: an input the call does not tie to what it should. T2: one witness read several
 * times in a call accepts different values per read. T4: a Merkle path witness accepts the
 * path of another enrolled leaf than the one the call asked for.
 */
export type Kind = "EXPOSED" | "RECOVERABLE" | "PARTIAL" | "TAG" | "MASKED" | "UNBOUND";
/** ledger: constructor state. value/path: circuit transcript. result: return value (not on chain). */
export type Where = "ledger" | "value" | "path" | "result";

export const FAILURE_KINDS: Kind[] = ["EXPOSED", "RECOVERABLE", "PARTIAL"];

export interface Finding {
	kind: Kind;
	where: Where;
	/** "op 3" (transcript op index), "cell 1" (ledger field index), "shape" or "result". */
	location: string;
	attack: "A1" | "A2" | "A5" | "T2" | "T4";
	/** Only on-chain findings can fail. Return values go to the caller, not the chain. */
	onChain: boolean;
	failure: boolean;
	detail: string;
	evidence: Record<string, unknown>;
	/**
	 * How the differing value was produced: "hash" when every differing value was an
	 * output of the runtime's hash or commitment functions in that run, "direct" otherwise.
	 */
	derived: "hash" | "direct" | null;
	/**
	 * Why a finding of a failure kind is not a failure: "declared" (no spec, and the code
	 * disclosed it directly), "spec" (the leakage description allows it). Null otherwise.
	 */
	disclosure: "declared" | "spec" | null;
	/** Design criteria (plugins/proof-kit/skills/proof-spec/references/criteria.md) a failure breaks. Empty when not a failure. */
	criteria: number[];
	/** The recorded runs behind a failure, for `proofkit export`. Only with `AttackOptions.replay`. */
	replay?: Replay;
}

/**
 * What an exported test replays and checks for one failure (see export.ts). The test fails
 * while the hole is there; against a fix that keeps the circuit's calls it passes.
 * - rejects: run 0 (the base run) must succeed and run 1 (the attack) must be rejected.
 * - notContains: run 0 must not hold `encoding` (the hidden value) at `key`.
 * - differs: runs 0 and 1 must differ at `key` ("shape" or "op n"; ledger cells for the
 *   constructor). Used for a collision (two values, one observation) and for a recovery
 *   (the victim's run, and the attacker's run with the same guess and every other secret
 *   changed: if they match, the attacker can recompute the observation from guesses).
 */
export interface Replay {
	check:
		| { kind: "rejects" }
		| { kind: "notContains"; key: string; encoding: string }
		| { kind: "differs"; key: string };
	runs: { label: string; trace: Trace }[];
	/** Set when the runs could not be recorded as the engine saw them: the failure is not exportable. */
	unavailable?: string;
}

/** Assignments behind a failing finding, recorded after the unit when replays are asked for. */
interface Plan {
	check: Replay["check"];
	runs: { label: string; a: Assignment; mode?: "vary" | "fixed" | "follow" }[];
}
const plans = new WeakMap<Finding, Plan>();
/** The (value, observation) pairs behind a PARTIAL finding, for checking a `mayReveal` fact. */
const partialSamples = new WeakMap<Finding, { v: Value; k: string }[]>();

/** Map a failing finding to the design criteria it breaks. */
export function criteriaFor(f: Pick<Finding, "kind" | "where" | "failure">): number[] {
	if (!f.failure) return [];
	if (f.kind === "UNBOUND") return [10];
	if (f.where === "path") return [7, 2];
	if (f.kind === "RECOVERABLE") return [4, 5];
	if (f.kind === "EXPOSED") return [1, 2];
	if (f.kind === "PARTIAL") return [6, 2];
	return [];
}

export interface InputReport {
	input: string;
	type: string;
	entropy: Entropy;
	status: "tested" | "untestable";
	reason?: string;
	samples: number;
	findings: Finding[];
}

export interface UnitReport {
	/** Circuit name, or "<constructor>". */
	circuit: string;
	status: "tested" | "untestable";
	reason?: string;
	inputs: InputReport[];
	runs: number;
	ms: number;
}

export interface Report {
	tool: "proof-kit";
	version: string;
	contract: string;
	source: string | null;
	compilerVersion: string;
	runtimeVersion: string;
	options: { budget: number; seed: number; circuits: string[] };
	/** The leakage description used, or null (zero-config rule). */
	spec: string | null;
	/** How the engine reached a state where calls run (zero-config setup search). */
	setup: {
		constructor: string;
		prefixes: Record<string, string[]>;
		/** Block times the setup search chose, by circuit, e.g. "bid at 1, reveal at 2". */
		times: Record<string, string>;
		witnesses: string[];
		/** Base arguments the setup search chose for a circuit, shown as values. */
		args: Record<string, string>;
		/** Runs the setup search made before the attack. */
		searchRuns: number;
	};
	units: UnitReport[];
	pureCircuits: string[];
	/**
	 * One per hidden input with `shareWith` in the leakage description: "ok" when some
	 * circuit puts a nonce-masked or hashed value of the input on chain (a MASKED or TAG
	 * finding), so the named party can check the opening it gets off chain; "missing"
	 * otherwise. Not privacy failures; counted in `summary.verifierMissing`.
	 */
	verifierChecks: VerifierCheck[];
	/** Names of the unchecked leakage-description entries, e.g. "unlinkable: vote, vote". Empty without a spec. */
	uncheckedSpec: string[];
	summary: {
		failures: number;
		tested: number;
		/** Inputs the engine could not test (circuits that failed as a whole are not counted here). */
		untestable: number;
		/** Circuits not really attacked: see `untestableCircuit`. */
		untestableCircuits: number;
		/**
		 * Inputs with a tag of a value whose high entropy is only assumed from its name and
		 * type (`Finding.evidence.entropyAssumed`): not attacked by recovery, not a failure.
		 */
		assumed: number;
		/** Entries of the leakage description that no attack in this engine evaluates. */
		unchecked: number;
		verifierMissing: number;
		runs: number;
		ms: number;
	};
}

export interface VerifierCheck {
	input: string;
	shareWith: string;
	status: "ok" | "missing";
	/** Circuits where a commitment or hash of the input lands on chain. */
	circuits: string[];
}

/**
 * A circuit that was not really attacked: the whole unit is untestable (for example its base
 * run failed), or it has inputs and every one of them is untestable. A circuit with no inputs
 * that ran is tested, not untestable.
 */
export function untestableCircuit(u: UnitReport): boolean {
	return (
		u.status === "untestable" ||
		(u.inputs.length > 0 && u.inputs.every((i) => i.status === "untestable"))
	);
}

/**
 * Entries of the leakage description that no attack here evaluates (only `hidden`, `mayReveal`
 * and `hidden[].shareWith` are read; see spec.ts). `acceptedLeakage` and `vouchedBy` are
 * descriptions only, and `unlinkable` needs the linking attack A3, which is not implemented.
 * A `mayReveal` fact that `parseFact` cannot read is unchecked too.
 * One name per entry. No spec gives an empty list.
 */
export function uncheckedSpecEntries(spec: LoadedSpec | null): string[] {
	if (!spec) return [];
	const s = spec.spec;
	return [
		...(s.unlinkable ?? []).map((u) => `unlinkable: ${u.actions.join(", ")}`),
		...(s.acceptedLeakage ?? []).map((a) => `acceptedLeakage: ${a}`),
		...(s.vouchedBy ?? []).map((v) => `vouchedBy: ${v.input}`),
		// A fact the engine cannot read is not checked, and allows nothing.
		...(s.mayReveal ?? [])
			.filter((m) => m.kind === "fact" && parseFact(m.fact, m.input) === null)
			.map((m) => `mayReveal fact: ${m.circuit} ${m.input} "${m.fact ?? ""}"`),
	];
}

/** Verifier checks from the findings only (execution results), never from the source. */
export function verifierChecks(units: UnitReport[], spec: LoadedSpec | null): VerifierCheck[] {
	const out: VerifierCheck[] = [];
	for (const h of spec?.spec.hidden ?? []) {
		if (!h.shareWith) continue;
		const circuits: string[] = [];
		for (const u of units) {
			const hit = u.inputs.some(
				(i) =>
					(i.input === h.input || i.input.startsWith(`${h.input}.`)) &&
					i.findings.some((f) => f.onChain && (f.kind === "MASKED" || f.kind === "TAG")),
			);
			if (hit) circuits.push(u.circuit);
		}
		out.push({
			input: h.input,
			shareWith: h.shareWith,
			status: circuits.length > 0 ? "ok" : "missing",
			circuits,
		});
	}
	return out;
}

export interface AttackOptions {
	/** Max candidates tried per input in the recovery attack (A2). */
	budget?: number;
	/** Seed for sampled values. Same seed, same report. */
	seed?: number;
	/** Only these circuits (and the constructor if "<constructor>" is listed). */
	circuits?: string[];
	/** Leakage description. Without it, direct disclosures count as declared. */
	spec?: LoadedSpec | null;
	/**
	 * Hard cap on runs per unit (setup calls, probes and retries included). Default:
	 * budget + 2000. Runs past it never happen and are reported as "run cap reached".
	 */
	runCap?: number;
	/** Record the runs behind each failure (`Finding.replay`) for `proofkit export`. */
	replay?: boolean;
}

type Opts = {
	budget: number;
	seed: number;
	circuits: string[];
	spec: LoadedSpec | null;
	runCap: number;
	replay: boolean;
	/** Field modulus of the runtime, for the arithmetic checks (0 when unknown). */
	modulus: bigint;
};

export const VERSION = "0.0.1";
const CTOR = "<constructor>";

interface HiddenLeaf {
	id: string;
	spec: InputSpec;
	/** Index in the circuit's argument list for args. */
	argIndex: number;
	leaf: Leaf;
	label: string;
	entropy: Entropy;
}

/** Numeric literals in the source, used as boundary values (e.g. 100 in `x > 100`). */
function sourceConstants(file: string | null): bigint[] {
	if (!file) return [];
	try {
		const text = readFileSync(file, "utf8").replace(/\/\/.*$/gm, "");
		const nums = new Set<bigint>();
		for (const m of text.matchAll(/(?<![\w.<])(\d{1,20})(?![\w.])/g)) {
			const n = BigInt(m[1]);
			if (n > 3n) nums.add(n);
		}
		return [...nums].slice(0, 32);
	} catch {
		return [];
	}
}

function withLeaf(a: Assignment, h: HiddenLeaf, v: Value): Assignment {
	if (h.spec.source === "witness") {
		return {
			witnesses: {
				...a.witnesses,
				[h.spec.name]: setLeaf(a.witnesses[h.spec.name], h.leaf.path, v),
			},
			args: a.args,
		};
	}
	const args = [...a.args];
	args[h.argIndex] = setLeaf(args[h.argIndex], h.leaf.path, v);
	return { witnesses: a.witnesses, args };
}

function leafValue(a: Assignment, h: HiddenLeaf): Value {
	const root = h.spec.source === "witness" ? a.witnesses[h.spec.name] : a.args[h.argIndex];
	return getLeaf(root, h.leaf.path);
}

/** One observable place: an op/cell index, the op-kind sequence, or the return value. */
function keysOf(base: Observation): string[] {
	return ["shape", ...base.ops.map((_, i) => `op ${i}`), "result"];
}

function valueAt(o: Observation, base: Observation, key: string): string {
	if (key === "shape") return o.shape;
	if (key === "result") return JSON.stringify(o.result);
	if (o.shape !== base.shape) return `shape:${o.shape}`;
	return JSON.stringify(o.ops[Number(key.slice(3))]);
}

function leafStrings(x: unknown, out: string[] = []): string[] {
	if (typeof x === "string") out.push(x);
	else if (Array.isArray(x)) for (const v of x) leafStrings(v, out);
	else if (x && typeof x === "object") for (const v of Object.values(x)) leafStrings(v, out);
	return out;
}

/** Hex strings inside an observed value, for the "copied verbatim" check. */
function containsEncoding(o: Observation, key: string, enc: string): boolean {
	const target = key === "result" ? o.result : key === "shape" ? null : o.ops[Number(key.slice(3))];
	return leafStrings(target).some((s) => s === enc || s === `${enc}n`);
}

/** Whether a leaf's value appears verbatim in an on-chain place of an observation. */
function copiedOnChain(h: HiddenLeaf, v: Value, o: Observation): boolean {
	const enc = transcriptEncoding(h.leaf, v);
	if (enc === null || enc.length < 2) return false;
	return o.ops.some((_, i) => containsEncoding(o, `op ${i}`, enc));
}

export async function attack(c: Compiled, options: AttackOptions = {}): Promise<Report> {
	const opts: Opts = {
		budget: options.budget ?? 12000,
		seed: options.seed ?? 1,
		circuits: options.circuits ?? [],
		spec: options.spec ?? null,
		runCap: options.runCap ?? (options.budget ?? 12000) + 2000,
		replay: options.replay ?? false,
		modulus: c.fieldModulus ?? 0n,
	};
	const started = performance.now();
	// A circuit name that is not in the contract would attack nothing and read as a pass.
	const known = new Set([CTOR, ...c.circuits.map((x) => x.name), ...c.pureCircuits]);
	const unknown = opts.circuits.filter((n) => !known.has(n));
	if (unknown.length > 0)
		throw new Error(
			`unknown circuit ${unknown.join(", ")}; the contract has ${[...known].join(", ")}`,
		);
	// The spec's ranges decide base values of witnesses too (setup search and attack alike).
	c.ranges = opts.spec?.ranges ?? new Map();
	const setup = await chooseSetup(c, opts.seed, {
		constants: sourceConstants(c.sourceFile),
		ranges: opts.spec?.ranges,
	});
	const runner = setup.runner;
	const constants = sourceConstants(c.sourceFile);
	const units: UnitReport[] = [];

	const wanted = (name: string) => opts.circuits.length === 0 || opts.circuits.includes(name);
	if (wanted(CTOR)) units.push(await attackUnit(c, runner, null, constants, opts, []));
	for (const circuit of c.circuits) {
		if (wanted(circuit.name))
			units.push(
				await attackUnit(
					c,
					runner,
					circuit,
					constants,
					opts,
					setup.prefixes.get(circuit.name) ?? [],
					setup.args.get(circuit.name),
				),
			);
	}

	let failures = 0;
	let tested = 0;
	let untestable = 0;
	let untestableCircuits = 0;
	let assumed = 0;
	for (const u of units) {
		if (untestableCircuit(u)) untestableCircuits++;
		for (const i of u.inputs) {
			if (i.status === "tested") tested++;
			else untestable++;
			failures += i.findings.filter((f) => f.failure).length;
			if (
				i.findings.some(
					(f) =>
						f.kind === "TAG" &&
						f.evidence.entropyAssumed === true &&
						f.evidence.guessableStandIn === undefined,
				)
			)
				assumed++;
		}
	}
	const checks = verifierChecks(units, opts.spec);
	const uncheckedSpec = uncheckedSpecEntries(opts.spec);
	return {
		tool: "proof-kit",
		version: VERSION,
		contract: c.dir,
		source: c.sourceFile,
		compilerVersion: c.compilerVersion,
		runtimeVersion: c.runtimeVersion,
		options: { budget: opts.budget, seed: opts.seed, circuits: opts.circuits },
		spec: opts.spec?.path ?? null,
		setup: {
			constructor: setup.constructor,
			witnesses: [...setup.witnesses, ...setup.overrides],
			searchRuns: setup.searchRuns,
			args: Object.fromEntries(
				[...setup.args].map(([k, v]) => [k, v.map((x) => show(x)).join(", ")]),
			),
			prefixes: Object.fromEntries(
				[...setup.prefixes].map(([k, v]) => [k, v.map((x) => x.circuit)]),
			),
			times: setup.times,
		},
		units,
		pureCircuits: c.pureCircuits,
		verifierChecks: checks,
		uncheckedSpec,
		summary: {
			failures,
			tested,
			untestable,
			untestableCircuits,
			assumed,
			unchecked: uncheckedSpec.length,
			verifierMissing: checks.filter((x) => x.status === "missing").length,
			runs: runner.runs,
			ms: Math.round(performance.now() - started),
		},
	};
}

async function attackUnit(
	c: Compiled,
	runner: Runner,
	circuit: CircuitSpec | null,
	constants: bigint[],
	opts: Opts,
	prefix: SetupCall[],
	argBase?: Value[],
): Promise<UnitReport> {
	const t0 = performance.now();
	const runs0 = runner.runs;
	const name = circuit?.name ?? CTOR;
	const rnd = prng(unitSeed(opts.seed, name));

	// Base assignment: realistic values for every witness and argument.
	const base: Assignment = { witnesses: {}, args: [] };
	for (const w of c.witnesses) base.witnesses[w.name] = runner.defaultWitness(w.name);
	const hidden: HiddenLeaf[] = [];
	if (circuit) {
		circuit.args.forEach((spec, argIndex) => {
			let v: Value = null;
			const ls = rangedLeaves(spec.type, (l) => `arg:${l}`, spec.name, opts.spec?.ranges);
			for (const leaf of ls) {
				const label = [spec.name, ...leaf.path].join(".");
				const lv = baseLeafValue(leaf, spec.name, rnd);
				v = leaf.path.length === 0 ? lv : setLeaf(v ?? skeleton(spec), leaf.path, lv);
				hidden.push({
					id: `arg:${label}`,
					spec,
					argIndex,
					leaf,
					label,
					entropy: entropyOf(leaf, spec.name),
				});
			}
			base.args.push(v);
		});
		// Arguments the setup search chose because the defaults did not run.
		if (argBase) base.args = [...argBase];
	}

	// The setup calls stay as found by default: their arguments do not move with the
	// input being varied, and ArgRefs resolve against the base assignment. Moving them
	// could hide a leak (a stored threshold that follows the secret it is compared
	// with). Only when that run fails, the setup calls follow: first arguments that
	// passed the attacked call's base values (an id registered then looked up), then
	// ArgRefs resolved against the varied assignment (a key derived from the secret).
	// Such runs are marked `followed`; the finding's evidence counts them.
	const hasRefs = prefix.some((p) => p.args.some((x) => x instanceof ArgRef));
	// Modes: "fixed" keeps the setup calls as found; "follow" lets them move with the
	// input in one run (an input that cannot vary otherwise); "vary" tries fixed first.
	// Every run (setup calls, probes, retries) counts against a hard cap per unit.
	const capRuns = opts.runCap;
	const cap = runs0 + capRuns;
	/** Witnesses read only on another branch, and the first run that read each of them. */
	const watch = new Set<string>();
	const branchRuns = new Map<string, { a: Assignment; o: Observation }>();
	const observe = async (
		a: Assignment,
		mode: "vary" | "fixed" | "follow" = "vary",
		force = false,
	): Promise<Observation> => {
		const o = await observeOnce(a, mode, force);
		if (o.ok && watch.size > 0 && !a.split && !a.foreignPath && !a.victim) {
			for (const w of watch) {
				if (!o.calledInCircuit.has(w) || branchRuns.has(w)) continue;
				branchRuns.set(w, { a, o });
			}
		}
		return o;
	};
	const observeOnce = async (
		a: Assignment,
		mode: "vary" | "fixed" | "follow" = "vary",
		force = false,
	): Promise<Observation> => {
		if (runner.runs >= cap && !force) return capped(capRuns);
		if (!circuit) return runner.observeConstructor(a);
		const linked = linkPrefix(prefix, base.args, a.args);
		const follow = async () => {
			const o = await runner.observeCall(circuit, a, linked, hasRefs ? undefined : base);
			return o.ok ? { ...o, followed: true } : o;
		};
		if (mode === "follow") return follow();
		const fixed = await runner.observeCall(circuit, a, prefix, base);
		if (fixed.ok || mode !== "vary" || (linked === prefix && !hasRefs)) return fixed;
		if (runner.runs >= cap && !force) return fixed;
		const o = await follow();
		return o.ok ? o : fixed;
	};
	const baseObs = await observe(base);
	if (!baseObs.ok) {
		return {
			circuit: name,
			status: "untestable",
			reason: `base run failed: ${baseObs.error}`,
			inputs: [],
			runs: runner.runs - runs0,
			ms: Math.round(performance.now() - t0),
		};
	}

	// Witnesses this unit reads. A circuit is attacked on what it reads during the call;
	// the constructor on what it reads while deploying.
	const used = circuit ? baseObs.calledInCircuit : baseObs.calledInConstructor;
	// Witnesses the circuit can read on a branch the base run did not take (C2). Runs made
	// for the other inputs are watched for one that reads them; that run becomes the base
	// for attacking them. One the runs never reach is reported, not skipped.
	const branchOnly =
		circuit && c.mayRead
			? (c.mayRead[circuit.name] ?? []).filter((w) => !used.has(w) && !c.ledgerPaths.includes(w))
			: [];
	for (const w of branchOnly) watch.add(w);
	for (const w of c.witnesses) {
		if (!used.has(w.name)) continue;
		// A Merkle path looked up in the ledger is plumbing; the leaf it proves is the input.
		if (c.ledgerPaths.includes(w.name)) continue;
		for (const leaf of rangedLeaves(w.type, (l) => `witness:${l}`, w.name, opts.spec?.ranges)) {
			const label = [w.name, ...leaf.path].join(".");
			hidden.push({
				id: `witness:${label}`,
				spec: w,
				argIndex: -1,
				leaf,
				label,
				entropy: entropyOf(leaf, w.name),
			});
		}
	}

	// Secrets that can mask a difference: one alternative run per secret leaf.
	const maskRuns = new Map<string, Observation>();
	/** The other value each secret leaf took in its mask run (a recovery replay changes them all). */
	const maskAlts = new Map<string, Value>();
	for (const h of hidden) {
		// Only a value named as a secret hides what it is combined with (see `masks`).
		if (!masks(h.leaf, h.spec.name)) continue;
		const alt = altSecret(h.leaf, leafValue(base, h), rnd);
		maskAlts.set(h.id, alt);
		// Masking is judged with the setup calls fixed when they can stay fixed: a secret
		// that only moves the state they build must not count as hiding another input. A
		// secret the setup must follow (a member key) still masks what it is hashed with.
		const mo = await observe(withLeaf(base, h, alt));
		// A secret copied onto the chain is known to every observer, so it masks nothing:
		// the inputs hashed with it stay open to recovery with it held at its base value.
		if (mo.ok && copiedOnChain(h, leafValue(base, h), baseObs) && copiedOnChain(h, alt, mo))
			continue;
		maskRuns.set(h.id, mo);
	}

	const inputs: InputReport[] = [];
	for (const h of hidden) {
		// An input that can vary with the setup calls fixed is attacked that way only: a
		// setup call that moved with it would write the varied value to the ledger and the
		// attacked call would read it back (a false exposure), or hide a comparison with
		// it. Only an input that cannot vary at all with them fixed (a key the setup must
		// register, a salary the record must hold) lets them follow.
		let fixable = prefix.length === 0;
		const passed: Value[] = [];
		if (!fixable) {
			const b = leafValue(base, h);
			const all = samples(h.leaf, h.label, b, constants, prng(unitSeed(opts.seed, h.id))).filter(
				(v) => !same(v, b),
			);
			// Spread over the samples (low, high, middle...): a check like `s >= stored`
			// rejects one side only.
			const n = all.length;
			const spread = [...new Set([0, n - 1, n >> 1, 1, n - 2, n >> 2])]
				.filter((i) => i >= 0 && i < n)
				.map((i) => all[i]);
			// Plus the source constants +-1 and the spec range bounds: a narrow window around
			// a stored threshold (`s >= stored && s <= stored + 10`) is reached through them.
			const t = h.leaf.type;
			const edges: Value[] = [];
			if (t.kind === "uint" || t.kind === "field") {
				const max = t.kind === "uint" ? t.max : null;
				const range = opts.spec?.ranges.get(h.id);
				// Values next to the base too: a stored value equal to the base opens a window
				// just above or below it.
				// The source constants also act as offsets from such a stored value
				// (`s <= stored + 10`, `s > stored + 5`).
				const near =
					typeof b === "bigint"
						? [
								b - 2n,
								b - 1n,
								b + 1n,
								b + 2n,
								...constants.flatMap((k) => [b + k - 1n, b + k, b + k + 1n, b - k]),
							]
						: [];
				const raw = [...near, ...constants.flatMap((k) => [k - 1n, k, k + 1n]), ...(range ?? [])];
				for (const v of raw) if (v >= 0n && (max === null || v <= max)) edges.push(v);
			}
			const tries: Value[] = [];
			for (const v of [...spread, ...edges])
				if (!same(v, b) && !tries.some((x) => same(x, v))) tries.push(v);
			// Values that ran with the setup fixed also join A1's samples: a narrow window
			// may hold none of the generic samples.
			for (const v of tries.slice(0, 40)) {
				if ((await observe(withLeaf(base, h, v), "fixed")).ok) {
					fixable = true;
					passed.push(v);
					if (passed.length >= 10) break;
				}
			}
		}
		let followed = 0;
		const counted = async (a: Assignment) => {
			const o = await observe(a, fixable ? "fixed" : "follow");
			if (o.followed) followed++;
			return o;
		};
		// In follow mode the setup calls write values that move with this input (a linked
		// argument, or a reference computed from this witness). A difference that is exactly
		// such a value is the setup call's write read back, not a leak of the attacked call.
		const setupWritten = fixable
			? undefined
			: (a: Assignment): Value[] => {
					const out: Value[] = [];
					const linked = linkPrefix(prefix, base.args, a.args);
					prefix.forEach((p, i) => {
						p.args.forEach((x, j) => {
							if (x instanceof ArgRef) {
								if (
									"witness" in x.from &&
									h.spec.source === "witness" &&
									x.from.witness === h.spec.name
								) {
									try {
										out.push(x.from.fn(a.witnesses[h.spec.name]));
									} catch {
										// a reference that cannot be computed for this value writes nothing
									}
								}
							} else if (linked[i].args[j] !== x) out.push(linked[i].args[j]);
						});
					});
					return out;
				};
		// Setup calls that pass this whole argument on as one of their own, where the spec
		// allows that circuit to reveal it: the value is public before this call runs.
		const publishedBy: string[] = [];
		if (!fixable && opts.spec && h.argIndex >= 0 && h.leaf.path.length === 0) {
			const b = base.args[h.argIndex];
			for (const p of prefix) {
				const spec = c.circuits.find((x) => x.name === p.circuit);
				p.args.forEach((x, j) => {
					const param = spec?.args[j];
					if (!param || x instanceof ArgRef || !same(x, b)) return;
					const finding = { kind: "EXPOSED", where: "value" };
					if (covers(opts.spec?.spec ?? {}, p.circuit, `arg:${param.name}`, finding))
						if (!publishedBy.includes(p.circuit)) publishedBy.push(p.circuit);
				});
			}
		}
		const report = await attackLeaf(
			h,
			base,
			baseObs,
			counted,
			maskRuns,
			hidden,
			constants,
			opts,
			rnd,
			circuit === null,
			name,
			setupWritten,
			passed,
			publishedBy,
		);
		// Runs that needed the setup calls to move with this input: say so with the finding.
		// The setup calls then put values derived from the input on chain themselves, and
		// a read of them back shows up in this call too; the reader should know.
		if (followed > 0) for (const f of report.findings) f.evidence.setupFollowed = followed;
		if (opts.replay) {
			for (const f of report.findings) {
				const p = plans.get(f);
				if (!p) continue;
				// Varied runs ran as `counted` did; the base run as the unit's base run.
				for (const r of p.runs) r.mode ??= fixable ? "fixed" : "follow";
				if (f.kind === "RECOVERABLE") {
					// The attacker's run: the same guess, every other secret changed (those whose
					// mask run ran). Equal to the victim's run where the guess is all it takes.
					let guess = base;
					for (const m of hidden) {
						const alt = maskAlts.get(m.id);
						if (m.id === h.id || alt === undefined || !maskRuns.get(m.id)?.ok) continue;
						guess = withLeaf(guess, m, alt);
					}
					p.runs.push({
						label: "attacker: same guess, other secrets changed",
						a: guess,
						mode: "vary",
					});
				}
			}
		}
		// Without the hash log a value cannot be traced to a hash, and A2 finds nothing to
		// recover: no failure here is not a pass.
		if (!c.hashLogging && report.status === "tested" && report.findings.every((f) => !f.failure)) {
			report.status = "untestable";
			report.reason = "hash logging unavailable: compiled runtime import not recognized";
		}
		// Findings that rest on the hash log (A1/A2/A3 classification) cannot be trusted
		// without it: a value read as a direct disclosure may have been a hash.
		if (!c.hashLogging)
			report.findings = report.findings.filter((f) => f.failure || f.derived === null);
		if (!fixable) {
			const note =
				"tested with setup calls following this input; leaks through the setup-written value cannot be seen";
			report.reason = report.reason ? `${report.reason}; ${note}` : note;
		}
		inputs.push(report);
	}
	if (circuit) await splitWitnessAttack(c, base, baseObs, observe, inputs, rnd, prefix.length > 0);
	if (circuit) await foreignPathAttack(c, base, baseObs, observe, inputs, rnd);
	// C2: witnesses read only on another branch, attacked from a run that took it.
	for (const name of branchOnly) {
		const w = c.witnesses.find((x) => x.name === name);
		if (!w || !circuit) continue;
		const wl = rangedLeaves(w.type, (l) => `witness:${l}`, name, opts.spec?.ranges).map(
			(leaf): HiddenLeaf => {
				const label = [name, ...leaf.path].join(".");
				return {
					id: `witness:${label}`,
					spec: w,
					argIndex: -1,
					leaf,
					label,
					entropy: entropyOf(leaf, name),
				};
			},
		);
		const run = branchRuns.get(name);
		if (!run) {
			for (const h of wl)
				inputs.push({
					input: h.id,
					type: typeToString(h.leaf.type),
					entropy: h.entropy,
					status: "untestable",
					reason:
						"not read in any run: the circuit reads it only on a branch none of the runs took (another value of an input it depends on may reach it)",
					samples: 0,
					findings: [],
				});
			continue;
		}
		const where = assignmentDiff(c, circuit, base, run.a);
		// Inputs the branch reads, for its own mask runs: with every other branch-only
		// witness this run read (a salt read beside the attacked value on the same branch).
		const siblings = branchOnly
			.filter((other) => other !== name && run.o.calledInCircuit.has(other))
			.flatMap((other) => {
				const ow = c.witnesses.find((x) => x.name === other);
				if (!ow) return [];
				return rangedLeaves(ow.type, (l) => `witness:${l}`, other, opts.spec?.ranges).map(
					(leaf): HiddenLeaf => {
						const label = [other, ...leaf.path].join(".");
						return {
							id: `witness:${label}`,
							spec: ow,
							argIndex: -1,
							leaf,
							label,
							entropy: entropyOf(leaf, other),
						};
					},
				);
			});
		const bHidden = [
			...hidden.filter((x) => x.spec.source === "arg" || run.o.calledInCircuit.has(x.spec.name)),
			...wl,
			...siblings,
		];
		const bMasks = new Map<string, Observation>();
		for (const m of bHidden) {
			if (!masks(m.leaf, m.spec.name)) continue;
			const alt = altSecret(m.leaf, leafValue(run.a, m), rnd);
			const mo = await observe(withLeaf(run.a, m, alt));
			if (mo.ok && copiedOnChain(m, leafValue(run.a, m), run.o) && copiedOnChain(m, alt, mo))
				continue;
			bMasks.set(m.id, mo);
		}
		for (const h of wl) {
			const report = await attackLeaf(
				h,
				run.a,
				run.o,
				(a) => observe(a),
				bMasks,
				bHidden,
				constants,
				opts,
				rnd,
				false,
				circuit.name,
			);
			const note = `read only on another branch: attacked from a run with ${where}`;
			report.reason = report.reason ? `${note}; ${report.reason}` : note;
			for (const f of report.findings) f.evidence.branch = where;
			inputs.push(report);
		}
	}
	if (opts.replay) {
		for (const i of inputs) {
			for (const f of i.findings) {
				if (f.failure) f.replay = await recordReplay(runner, f, observe);
			}
		}
	}
	return {
		circuit: name,
		status: "tested",
		inputs,
		runs: runner.runs - runs0,
		ms: Math.round(performance.now() - t0),
	};
}

/**
 * T2, split witness. Each call to a witness function inside a circuit is a separate
 * private input (probe p29). When the attacked call reads a witness more than once,
 * give one read a different value (first read, or every later read) and run it. If
 * the call still succeeds, the circuit accepted two values for what the design treats
 * as one, e.g. the age checked against a credential and the age compared with 18.
 * Verdict from execution only; a call that rejects every split is not reported.
 */
async function splitWitnessAttack(
	c: Compiled,
	base: Assignment,
	baseObs: Observation,
	observe: (a: Assignment) => Promise<Observation>,
	inputs: InputReport[],
	rnd: () => number,
	hasSetup: boolean,
): Promise<void> {
	for (const [key, reads] of Object.entries(baseObs.witnessReads)) {
		// Reads are counted per witness and arguments: a witness that takes an argument
		// and is called with different ones is several inputs, not one read twice.
		if (reads < 2) continue;
		const name = key.includes("(") ? key.slice(0, key.indexOf("(")) : key;
		const w = c.witnesses.find((x) => x.name === name);
		if (!w) continue;
		const baseValue = base.witnesses[name];
		// Alternative whole-witness values: change one leaf at a time.
		const alts: { label: string; value: Value }[] = [];
		for (const leaf of leaves(w.type)) {
			const label = [name, ...leaf.path].join(".");
			const lb = getLeaf(baseValue, leaf.path);
			const e = entropyOf(leaf, name);
			const pool =
				e === "secret"
					? [altSecret(leaf, lb, rnd)]
					: [...candidates(leaf, label, 64)].filter((v) => !same(v, lb));
			// A few spread-out candidates: low, high and middle values reach both sides of a check.
			const pick =
				pool.length <= 6
					? pool
					: [0, 1, 2, pool.length - 1, pool.length - 2, pool.length >> 1].map((i) => pool[i]);
			for (const v of pick) {
				const value =
					leaf.path.length === 0 ? v : setLeaf(structuredClone(baseValue), leaf.path, v);
				alts.push({ label, value });
			}
		}
		const accepted: { read: string; label: string; value: string }[] = [];
		let acceptedRun: Assignment | null = null;
		let capped = 0;
		// Without and then with the setup calls reading the split value: an attacker's
		// earlier state (a ticket bought with one number) can match the unbound read.
		for (const setupToo of [false, true]) {
			if (setupToo && (accepted.length > 0 || !hasSetup)) break;
			for (const at of ["rest", "first"] as const) {
				for (const alt of alts) {
					const run: Assignment = {
						...base,
						split: { key, value: alt.value, at, setup: setupToo },
					};
					const o = await observe(run);
					if (o.capped) capped++;
					if (o.ok) {
						acceptedRun ??= run;
						accepted.push({
							read: `${at === "first" ? "read 1" : `reads 2..${reads}`}${setupToo ? " and the setup calls" : ""}`,
							label: alt.label,
							value: show(alt.value),
						});
						break;
					}
				}
			}
		}
		if (accepted.length === 0) {
			// Split runs refused by the run cap did not happen: no UNBOUND is not a pass.
			if (capped > 0) {
				const id = `witness:${name}`;
				const r = inputs.find((i) => i.input === id || i.input.startsWith(`${id}.`));
				if (r?.findings.every((f) => !f.failure)) {
					r.status = "untestable";
					r.reason = `${r.reason ? `${r.reason}; ` : ""}T2: run cap reached before every split value ran (${capped} refused)`;
				}
			}
			continue;
		}
		const finding: Finding = {
			kind: "UNBOUND",
			where: "value",
			location: key === name ? `${reads} reads` : `${reads} reads of ${key}`,
			attack: "T2",
			onChain: true,
			failure: true,
			detail: `the call reads it ${reads} times and still succeeds when ${accepted[0].read.startsWith("read 1") ? "the first read" : "the later reads"}${accepted[0].read.endsWith("setup calls") ? " and the setup calls" : ""} return ${accepted[0].value} instead of ${show(baseValue)}: each read is a separate input. Read it once and pass the value`,
			evidence: { reads, accepted },
			derived: null,
			disclosure: null,
			criteria: [10],
		};
		if (acceptedRun)
			plans.set(finding, {
				check: { kind: "rejects" },
				runs: [
					{ label: "base run", a: base, mode: "vary" },
					{
						label: `split: ${accepted[0].read} return ${accepted[0].value}`,
						a: acceptedRun,
						mode: "vary",
					},
				],
			});
		const id = `witness:${name}`;
		let report = inputs.find((i) => i.input === id || i.input.startsWith(`${id}.`));
		if (!report) {
			report = {
				input: id,
				type: typeToString(w.type),
				entropy: "guessable",
				status: "tested",
				samples: 0,
				findings: [],
			};
			inputs.push(report);
		}
		// A1 may have found every whole-value change rejected (one read is bound by a
		// check): T2 still tested it, so the input counts as tested, with A1's note kept.
		if (report.status === "untestable") {
			report.status = "tested";
			report.reason = `A1: ${report.reason ?? "every varied run failed"}; tested by T2`;
		}
		report.findings.push(finding);
	}
}

/**
 * T4, foreign Merkle path. A path witness proves that some leaf is in the tree; the
 * circuit must check that it is the caller's leaf. The base run enrolled one leaf (the
 * victim's) through the setup calls. Now change one other witness the call reads (the
 * caller's secret): the call then asks for the path of a leaf that is not enrolled, and
 * is answered with the victim's path, as a caller holding someone else's path would. If
 * the call still succeeds, the path is not tied to the caller. The deployment and setup
 * calls keep the victim's values. Verdict from execution only; runs where the leaf asked
 * for did not change (the witness does not feed it) prove nothing and are not reported.
 */
async function foreignPathAttack(
	c: Compiled,
	base: Assignment,
	baseObs: Observation,
	observe: (a: Assignment, mode?: "vary" | "fixed" | "follow") => Promise<Observation>,
	inputs: InputReport[],
	rnd: () => number,
): Promise<void> {
	const asked = baseObs.pathLeaves ?? {};
	const paths = Object.keys(asked);
	if (paths.length === 0) return;
	const accepted: { label: string; value: Value; run: Assignment }[] = [];
	let capped = 0;
	let ran = 0;
	// A path witness without a leaf argument asks for no leaf, so a run cannot show that the
	// changed witness feeds the leaf. Every other witness the call reads is changed in turn
	// instead. A change the call rejects with the victim's path ties the path to the caller
	// only when the same change runs once the caller enrolls its own leaf (the setup calls
	// follow the changed value): a rejection for another reason (a check of that witness
	// alone) says nothing about the path. The path is untied when some change is accepted
	// with the victim's path and no change ties it.
	const free = paths.some((p) => c.freePaths?.includes(p));
	let tied = 0;
	for (const w of c.witnesses) {
		if (accepted.length > 0 && !free) break;
		if (c.ledgerPaths.includes(w.name) || !baseObs.calledInCircuit.has(w.name)) continue;
		const baseValue = base.witnesses[w.name];
		for (const leaf of leaves(w.type)) {
			const label = [w.name, ...leaf.path].join(".");
			const lb = getLeaf(baseValue, leaf.path);
			const v =
				entropyOf(leaf, w.name) === "secret"
					? altSecret(leaf, lb, rnd)
					: [...candidates(leaf, label, 8)].find((x) => !same(x, lb));
			if (v === undefined) continue;
			const value = leaf.path.length === 0 ? v : setLeaf(structuredClone(baseValue), leaf.path, v);
			const run: Assignment = {
				...base,
				witnesses: { ...base.witnesses, [w.name]: value },
				victim: base.witnesses,
				foreignPath: asked,
			};
			const o = await observe(run, "fixed");
			if (o.capped) capped++;
			if (!o.foreignPath) continue;
			ran++;
			if (o.ok) {
				accepted.push({ label, value: v, run });
				if (!free) break;
			} else if (free && !o.capped) {
				const own = await observe({ ...base, witnesses: run.witnesses }, "follow");
				// A control run the cap refused cannot clear the path: count it as tying.
				if (own.ok || own.capped) tied++;
			}
		}
	}
	if (free && tied > 0) accepted.length = 0;
	for (const pw of paths) {
		const id = `witness:${pw}`;
		const w = c.witnesses.find((x) => x.name === pw);
		if (!w) continue;
		// The path stays plumbing (no input of its own) unless T4 found something to say:
		// a failure, or no run at all because of the run cap.
		let report = inputs.find((i) => i.input === id);
		if (!report && (accepted.length > 0 || (ran === 0 && capped > 0))) {
			report = {
				input: id,
				type: typeToString(w.type),
				entropy: "guessable",
				status: "tested",
				samples: 0,
				findings: [],
			};
			inputs.push(report);
		}
		if (!report) continue;
		if (accepted.length === 0) {
			// Foreign-path runs refused by the run cap did not happen: no finding is not a pass.
			if (ran === 0 && capped > 0) {
				report.status = "untestable";
				report.reason = `T4: run cap reached before a foreign-path run (${capped} refused)`;
			}
			continue;
		}
		const a = accepted[0];
		const finding: Finding = {
			kind: "UNBOUND",
			where: "value",
			location: "path of another leaf",
			attack: "T4",
			onChain: true,
			failure: true,
			detail: free
				? `with ${accepted.map((x) => x.label).join(", ")} changed in turn, the call still succeeds with the path of the leaf enrolled for the earlier caller. The path is not tied to the caller: compare path.leaf with the leaf computed in the circuit`
				: `with ${a.label} = ${show(a.value)} the call asks for the path of a leaf that is not enrolled; answered with the path of the enrolled leaf, it still succeeds. The path is not tied to the caller: compare path.leaf with the leaf computed in the circuit`,
			evidence: { changed: a.label, value: show(a.value), enrolledLeaf: show(asked[pw] as Value) },
			derived: null,
			disclosure: null,
			criteria: [10],
		};
		plans.set(finding, {
			check: { kind: "rejects" },
			runs: [
				{ label: "base run", a: base, mode: "vary" },
				{
					label: `${a.label} changed, answered with the enrolled leaf's path`,
					a: a.run,
					mode: "fixed",
				},
			],
		});
		report.findings.push(finding);
	}
}

/** The inputs where `a` differs from `base`, for a reader: "flag = false". */
function assignmentDiff(
	c: Compiled,
	circuit: CircuitSpec,
	base: Assignment,
	a: Assignment,
): string {
	const short = (v: Value) => {
		const t = show(v);
		return t.length > 24 ? `${t.slice(0, 21)}...` : t;
	};
	const out: string[] = [];
	circuit.args.forEach((spec, i) => {
		if (!same(base.args[i], a.args[i])) out.push(`${spec.name} = ${short(a.args[i])}`);
	});
	for (const w of c.witnesses) {
		if (!(w.name in a.witnesses) || same(base.witnesses[w.name], a.witnesses[w.name])) continue;
		out.push(`${w.name} = ${short(a.witnesses[w.name])}`);
	}
	return out.length > 0 ? out.join(", ") : "the same inputs";
}

const mod = (x: bigint, p: bigint) => ((x % p) + p) % p;

function inverse(a: bigint, p: bigint): bigint {
	let [r0, r1] = [mod(a, p), p];
	let [s0, s1] = [1n, 0n];
	while (r1 !== 0n) {
		const q = r0 / r1;
		[r0, r1] = [r1, r0 - q * r1];
		[s0, s1] = [s1, s0 - q * s1];
	}
	return mod(s0, p);
}

/**
 * The line y = a·x + b (mod p) through every point, a ≠ 0, or null. Needs three points
 * with distinct x: any two points lie on a line.
 */
export function affineFit(points: [bigint, bigint][], p: bigint): { a: bigint; b: bigint } | null {
	if (p <= 1n) return null;
	const byX = new Map<bigint, bigint>();
	for (const [x0, y0] of points) {
		const x = mod(x0, p);
		const y = mod(y0, p);
		const prev = byX.get(x);
		if (prev !== undefined && prev !== y) return null;
		byX.set(x, y);
	}
	const pts = [...byX];
	if (pts.length < 3) return null;
	const [[x1, y1], [x2, y2]] = pts;
	const a = mod((y2 - y1) * inverse(x2 - x1, p), p);
	if (a === 0n) return null;
	const b = mod(y1 - a * x1, p);
	for (const [x, y] of pts) if (mod(a * x + b - y, p) !== 0n) return null;
	return { a, b };
}

/** A small signed rendering of a field element: p - 3 reads as -3. */
function signed(x: bigint, p: bigint): string {
	return x > p / 2n ? `-${p - x}` : `${x}`;
}

/** An input value as an integer, for the arithmetic checks (bytes little-endian). */
function intOf(v: unknown): bigint | null {
	if (typeof v === "bigint") return v;
	if (typeof v === "number" && Number.isInteger(v)) return BigInt(v);
	if (typeof v === "boolean") return v ? 1n : 0n;
	if (v instanceof Uint8Array && v.length <= 32) {
		let x = 0n;
		for (let i = v.length - 1; i >= 0; i--) x = (x << 8n) | BigInt(v[i]);
		return x;
	}
	return null;
}

/** A transcript value as an integer: "123n", or little-endian hex bytes ("" is 0). */
function numOf(s: string): bigint | null {
	if (/^\d+n$/.test(s)) return BigInt(s.slice(0, -1));
	if (s === "") return 0n;
	if (s.length <= 64 && /^(?:[0-9a-f]{2})+$/.test(s)) {
		let x = 0n;
		for (let i = s.length - 2; i >= 0; i -= 2)
			x = (x << 8n) | BigInt(Number.parseInt(s.slice(i, i + 2), 16));
		return x;
	}
	return null;
}

/**
 * Positions of the values at `key` that differ between the base run and some run of the
 * pool, with the strings of every run (runs whose value at `key` has another layout are
 * left out).
 */
function differingPositions(
	baseObs: Observation,
	runs: { o: Observation }[],
	key: string,
): { positions: number[]; strings: string[][] } {
	const b = leafStrings(observedAt(baseObs, key));
	const strings = [b];
	const positions = new Set<number>();
	for (const r of runs) {
		const s = leafStrings(observedAt(r.o, key));
		if (s.length !== b.length) {
			strings.push([]);
			continue;
		}
		strings.push(s);
		s.forEach((x, i) => {
			if (x !== b[i]) positions.add(i);
		});
	}
	return { positions: [...positions], strings };
}

/**
 * C6: a value at `key` that is an invertible arithmetic function of the input
 * (observed = a·v + b over the field: `secret + 123`, `amount * 45`). Not a hash and not
 * one-way: anyone computes the input back. Null when no differing position fits a line.
 */
function arithmeticOf(
	baseObs: Observation,
	baseValue: Value,
	pool: { v: Value; o: Observation }[],
	key: string,
	p: bigint,
): { a: bigint; b: bigint; position: number } | null {
	if (p <= 1n || key === "shape" || key === "result") return null;
	const xs = [intOf(baseValue), ...pool.map((x) => intOf(x.v))];
	if (xs.some((x) => x === null)) return null;
	const { positions, strings } = differingPositions(baseObs, pool, key);
	for (const i of positions) {
		const pts: [bigint, bigint][] = [];
		strings.forEach((s, k) => {
			if (s.length === 0) return;
			const y = numOf(s[i]);
			if (y !== null) pts.push([xs[k] as bigint, y]);
		});
		const fit = affineFit(pts, p);
		if (fit) return { ...fit, position: i };
	}
	return null;
}

/**
 * C1: every differing value at `key` is an arithmetic function (a·h + b) of the same hash
 * or commitment output of the attacked call (`hash(pin) + 1`): it came through a hash.
 */
function viaHashArithmetic(
	baseObs: Observation,
	pool: { o: Observation }[],
	key: string,
	p: bigint,
): boolean {
	if (p <= 1n || key === "shape" || key === "result") return false;
	const runs = [baseObs, ...pool.map((x) => x.o)];
	const { positions, strings } = differingPositions(baseObs, pool, key);
	if (positions.length === 0) return false;
	const logs = runs.map((o) => o.targetLog.map(intOf));
	const n = Math.min(...logs.map((l) => l.length));
	return positions.every((i) => {
		for (let j = 0; j < n; j++) {
			const pts: [bigint, bigint][] = [];
			strings.forEach((s, k) => {
				if (s.length === 0) return;
				const x = logs[k][j];
				const y = numOf(s[i]);
				if (x !== null && y !== null) pts.push([x, y]);
			});
			if (affineFit(pts, p)) return true;
		}
		return false;
	});
}

/** The observation for a run the per-unit run cap did not allow. */
function capped(limit: number): Observation {
	return {
		ok: false,
		capped: true,
		error: `run cap reached (${limit} runs)`,
		ops: [],
		shape: "",
		result: null,
		calledInConstructor: new Set(),
		calledInCircuit: new Set(),
		witnessReads: {},
		hashes: new Set(),
		targetLog: [],
	};
}

function skeleton(spec: InputSpec): Value {
	return spec.type.kind === "vector" ? [] : {};
}

async function attackLeaf(
	h: HiddenLeaf,
	base: Assignment,
	baseObs: Observation,
	observe: (a: Assignment) => Promise<Observation>,
	maskRuns: Map<string, Observation>,
	hidden: HiddenLeaf[],
	constants: bigint[],
	opts: Opts,
	rnd: () => number,
	isConstructor: boolean,
	unit: string,
	setupWritten?: (a: Assignment) => Value[],
	extraSamples: Value[] = [],
	publishedBy: string[] = [],
): Promise<InputReport> {
	const report: InputReport = {
		input: h.id,
		type: typeToString(h.leaf.type),
		entropy: h.entropy,
		status: "tested",
		samples: 0,
		findings: [],
	};
	if (h.entropy === "untestable") {
		report.status = "untestable";
		report.reason = `cannot build values of type ${report.type}`;
		return report;
	}

	// A1: vary only this leaf.
	const baseValue = leafValue(base, h);
	// A replayed run of one value of this leaf: the base run itself for the base value.
	const runOf = (v: Value, label: string): Plan["runs"][number] =>
		same(v, baseValue) ? { label, a: base, mode: "vary" } : { label, a: withLeaf(base, h, v) };
	const values = samples(h.leaf, h.label, baseValue, constants, rnd);
	for (const v of extraSamples) if (!values.some((x) => same(x, v))) values.push(v);
	const obs: { v: Value; o: Observation }[] = [{ v: baseValue, o: baseObs }];
	// Runs the per-unit cap refused never happened: they are counted apart from runs the
	// contract rejected, and a verdict cannot rest on a sample set they cut short.
	let capDrops = 0;
	let capReason = "run cap reached";
	// Set when recovery of a low-entropy value ended without reaching it.
	let budgetOut = false;
	for (const v of values.slice(1)) {
		const o = await observe(withLeaf(base, h, v));
		if (o.capped) {
			capDrops++;
			capReason = o.error ?? capReason;
		} else if (o.ok) obs.push({ v, o });
	}
	report.samples = obs.length;
	if (obs.length < 2) {
		report.status = "untestable";
		report.reason =
			capDrops > 0
				? capReason
				: "every varied run failed (the contract rejects other values; needs a scenario)";
		return report;
	}

	const sameShape = obs.filter((x) => x.o.shape === baseObs.shape);
	const differing: string[] = [];
	for (const key of keysOf(baseObs)) {
		const pool = key === "shape" ? obs : sameShape;
		const moved = pool.filter((x) => valueAt(x.o, baseObs, key) !== valueAt(baseObs, baseObs, key));
		if (moved.length === 0) continue;
		// A Merkle root the call proves membership against is the tree's root, already on
		// the ledger: it differs between runs only because the setup built a different tree.
		if (key !== "shape" && moved.every((x) => onlyPublicRoots(baseObs, x.o, key))) continue;
		differing.push(key);
	}
	if (differing.length === 0) {
		// Nothing moved in the runs that happened, but runs the cap refused might have.
		if (capDrops > 0) {
			report.status = "untestable";
			report.reason = capReason;
		}
		return report;
	}

	// Whether another hidden input also changes the value at `key`: then the offset of a
	// fitted `a·x + b` holds that input (`amount + blinding`), and inverting needs it.
	const movedByOther = async (key: string): Promise<boolean> => {
		const r2 = prng(unitSeed(opts.seed, `${unit}:${h.id}:arithmetic`));
		const baseAtKey = valueAt(baseObs, baseObs, key);
		for (const m of hidden) {
			if (m.id === h.id || m.entropy === "untestable") continue;
			const kind = { kind: "EXPOSED", where: "value" };
			if (opts.spec && covers(opts.spec.spec, unit, m.id, kind)) continue;
			const mb = leafValue(base, m);
			const alts =
				m.entropy === "secret"
					? [altSecret(m.leaf, mb, r2)]
					: samples(m.leaf, m.label, mb, constants, r2)
							.filter((v) => !same(v, mb))
							.slice(0, 3);
			for (const v of alts) {
				if (same(v, mb)) continue;
				const o = await observe(withLeaf(base, m, v));
				if (o.ok && o.shape === baseObs.shape && valueAt(o, baseObs, key) !== baseAtKey)
					return true;
			}
		}
		return false;
	};

	const rawFormsOf = (x: HiddenLeaf): Set<string> =>
		new Set(scalarsOf(leafValue(base, x)).flatMap((v) => valueForms(v)));
	const rawForms = new Set(hidden.flatMap((x) => [...rawFormsOf(x)]));
	// Public at the attacked call: what is on chain, and the arguments of earlier calls the
	// spec lets those calls reveal (a roster leaf the office enrols, known from its records).
	const publicOf = (o: Observation): Set<string> => {
		const out = publicStrings(o);
		for (const call of o.before?.setupArgs ?? [])
			for (const a of call.args) {
				if (!a.name || !opts.spec) continue;
				const kind = { kind: "EXPOSED", where: "value" };
				if (!covers(opts.spec.spec, call.circuit, `arg:${a.name}`, kind)) continue;
				for (const v of scalarsOf(a.v)) for (const f of valueForms(v)) out.add(f);
			}
		return out;
	};

	const needRecovery: string[] = [];
	for (const key of differing) {
		const where: Where = isConstructor
			? "ledger"
			: key === "result"
				? "result"
				: key === "shape" || isPathOp(baseObs, key)
					? "path"
					: "value";
		const onChain = where !== "result";
		const location = isConstructor && key.startsWith("op ") ? `cell ${key.slice(3)}` : key;
		const pool = key === "shape" ? obs : sameShape;
		const baseAt = valueAt(baseObs, baseObs, key);

		// Masked by another secret? Not by one that enters only through values already
		// public (a roster leaf made from a member's secret): an observer holds those.
		const changedBy = hidden
			.filter((m) => m.id !== h.id && maskRuns.has(m.id))
			.filter((m) => {
				const mo = maskRuns.get(m.id) as Observation;
				if (mo.ok) return valueAt(mo, baseObs, key) !== baseAt;
				// A secret the call rejects other values for (checked against a registered
				// key): no run shows it moving the value, so follow the hash calls instead.
				return hashedWith(baseObs, key, rawFormsOf(m), publicOf(baseObs));
			});
		const knownMasks = changedBy
			.filter((m) =>
				knownMask(baseObs, maskRuns.get(m.id) as Observation, key, pool, rawForms, publicOf),
			)
			.map((m) => m.id);
		const maskedBy = changedBy.map((m) => m.id).filter((id) => !knownMasks.includes(id));
		const derived = derivedVia(baseObs, pool, key, opts.modulus);
		const wrote =
			setupWritten !== undefined && writtenBySetup(baseObs, base, h, pool, key, setupWritten);
		const mk = (kind: Kind, detail: string, evidence: Record<string, unknown>): Finding => ({
			kind,
			where,
			location,
			attack: where === "path" ? "A5" : kind === "RECOVERABLE" ? "A2" : "A1",
			onChain,
			failure: onChain && FAILURE_KINDS.includes(kind),
			detail:
				knownMasks.length > 0
					? `${detail} (${knownMasks.join(", ")} also changes it, but only through values already on chain)`
					: detail,
			evidence: {
				...evidence,
				...(wrote ? { setupWrote: true } : {}),
				...(knownMasks.length > 0 ? { knownMasks } : {}),
			},
			derived,
			disclosure: null,
			criteria: [],
		});
		if (maskedBy.length > 0) {
			report.findings.push(
				mk("MASKED", `changes with this input but is masked by ${maskedBy.join(", ")}`, {
					maskedBy,
				}),
			);
			continue;
		}

		// Copied verbatim?
		const verbatim = pool.filter((x) => {
			const enc =
				key === "result" && typeof x.v === "bigint" && x.v > 0n
					? `${x.v}n`
					: transcriptEncoding(h.leaf, x.v);
			return enc !== null && enc.length >= 2 && containsEncoding(x.o, key, enc);
		});
		if (verbatim.length >= 2) {
			const f = mk("EXPOSED", "the input appears verbatim", {
				examples: verbatim.slice(0, 3).map((x) => show(x.v)),
			});
			// Replay a varied value rather than the base one: it shows the input itself lands there.
			const x = verbatim.find((y) => !same(y.v, baseValue)) ?? verbatim[0];
			const enc =
				key === "result" && typeof x.v === "bigint" && x.v > 0n
					? `${x.v}n`
					: (transcriptEncoding(h.leaf, x.v) as string);
			plans.set(f, {
				check: { kind: "notContains", key, encoding: enc },
				runs: [runOf(x.v, `${h.label} = ${show(x.v)}`)],
			});
			report.findings.push(f);
			continue;
		}

		// Collisions: different inputs, same observation → a property of the input leaks.
		const groups = new Map<string, Value[]>();
		for (const x of pool) {
			const k = valueAt(x.o, baseObs, key);
			groups.set(k, [...(groups.get(k) ?? []), x.v]);
		}
		if (groups.size < pool.length) {
			const classes = [...groups.values()].map((vs) => vs.slice(0, 4).map(show));
			const f = mk(
				"PARTIAL",
				`${groups.size} distinct observations for ${pool.length} inputs: a property of the input leaks`,
				{
					classes,
				},
			);
			partialSamples.set(
				f,
				pool.map((x) => ({ v: x.v, k: valueAt(x.o, baseObs, key) })),
			);
			const pair = [...groups.values()].find((vs) => vs.length >= 2) as Value[];
			plans.set(f, {
				check: { kind: "differs", key },
				runs: [
					runOf(pair[0], `${h.label} = ${show(pair[0])}`),
					runOf(pair[1], `${h.label} = ${show(pair[1])}`),
				],
			});
			report.findings.push(f);
			continue;
		}
		// Invertible arithmetic on the input (C6): not hidden, whatever its entropy.
		const arith = arithmeticOf(
			baseObs,
			baseValue,
			pool.filter((x) => x.o !== baseObs),
			key,
			opts.modulus,
		);
		if (arith && !(await movedByOther(key))) {
			const p = opts.modulus;
			const f = mk(
				"RECOVERABLE",
				`the value there is ${signed(arith.a, p)}·${h.label} + ${signed(arith.b, p)}: invertible arithmetic, not a hash, so anyone computes the input back`,
				{ arithmetic: { a: signed(arith.a, p), b: signed(arith.b, p) }, tried: 0 },
			);
			plans.set(f, {
				check: { kind: "differs", key },
				runs: [runOf(baseValue, `victim: ${h.label} = ${show(baseValue)}`)],
			});
			report.findings.push(f);
			continue;
		}
		needRecovery.push(key);
		report.findings.push(mk("TAG", "pending recovery", {}));
	}

	// A2: try candidates once for all places that still look one-to-one.
	const assumedKeys: string[] = [];
	if (needRecovery.length > 0) {
		const {
			out: recovered,
			capHit,
			beyond,
			tried,
		} = await recover(
			h,
			base,
			baseObs,
			observe,
			needRecovery,
			opts.budget,
			values,
			obs,
			opts.spec?.ranges.get(h.id),
		);
		if (capHit) {
			capDrops++;
			capReason = `run cap reached during recovery after ${tried} candidates`;
		}
		for (const f of report.findings) {
			const key = f.location.startsWith("cell ") ? `op ${f.location.slice(5)}` : f.location;
			if (f.kind !== "TAG" || !needRecovery.includes(key)) continue;
			const r = recovered.get(key);
			if (r && !r.exact) {
				f.kind = "PARTIAL";
				f.failure = f.onChain;
				f.detail = `another value (${show(r.value)}) gives the same observation: a property of the input leaks`;
				f.evidence = { collision: show(r.value), tried: r.tried };
				// The sampled values are one-to-one here; the collision adds a pair that agrees.
				const at = valueAt(baseObs, baseObs, key);
				partialSamples.set(f, [
					...obs
						.filter((x) => x.o.shape === baseObs.shape || key === "shape")
						.map((x) => ({ v: x.v, k: valueAt(x.o, baseObs, key) })),
					{ v: r.value, k: at },
				]);
				plans.set(f, {
					check: { kind: "differs", key },
					runs: [
						runOf(baseValue, `${h.label} = ${show(baseValue)}`),
						runOf(r.value, `${h.label} = ${show(r.value)}`),
					],
				});
			} else if (r) {
				f.kind = "RECOVERABLE";
				f.attack = f.where === "path" ? "A5" : "A2";
				f.failure = f.onChain;
				const known = f.evidence.knownMasks as string[] | undefined;
				f.detail = `recovered the hidden value ${show(r.value)} after ${r.tried} candidates${
					known
						? ` (${known.join(", ")} also changes it, but only through values already on chain)`
						: ""
				}`;
				f.evidence = { ...f.evidence, recovered: show(r.value), tried: r.tried };
				// The attacker's run is added by the caller, which knows the other secrets.
				plans.set(f, {
					check: { kind: "differs", key },
					runs: [runOf(baseValue, `victim: ${h.label} = ${show(baseValue)}`)],
				});
			} else {
				// High entropy taken from the type alone (no secret word in the name): tried
				// below with a guessable value in its place. With a numeric range in the spec,
				// recovery did run on such a value (`tried` > 0).
				const assumed =
					h.entropy === "secret" && tried === 0 && entropyAssumed(h.leaf, h.spec.name);
				if (assumed) {
					f.evidence = { ...f.evidence, entropyAssumed: true };
					assumedKeys.push(key);
				}
				f.detail = assumed
					? "one-to-one function of a value assumed high-entropy from its name and type"
					: h.entropy === "secret"
						? "one-to-one function of a high-entropy value: not recoverable, but identical whenever the value is reused (A3)"
						: capHit
							? `not recovered: run cap reached after ${tried} candidates`
							: beyond
								? `not recovered within ${tried} candidates (the value lies beyond them)`
								: `not recovered within ${tried} candidates`;
				// The candidates actually tried: none for a high-entropy value.
				f.evidence = { ...f.evidence, tried };
				if (h.entropy !== "secret" && !capHit) budgetOut = true;
			}
		}
	}
	// C4: a value whose high entropy is only assumed from its name and type is tried as a
	// guessable one (an id, a number, a name): put a guessable value in its place and
	// recover it from the same places. A recovery shows the place is an unmasked one-to-one
	// function that a guessable real value would not survive. When that run is rejected,
	// nothing was tried, and the input is not tested.
	const untried: string[] = [];
	if (assumedKeys.length > 0) {
		const gv = guessableValue(h.leaf);
		const gBase = gv === null ? null : withLeaf(base, h, gv);
		const gObs = gBase ? await observe(gBase) : null;
		const assumedOf = (k: string) =>
			report.findings.find(
				(f) =>
					f.kind === "TAG" &&
					f.evidence.entropyAssumed === true &&
					(f.location.startsWith("cell ") ? `op ${f.location.slice(5)}` : f.location) === k,
			);
		if (!gBase || !gObs?.ok) {
			if (gObs?.capped) {
				capDrops++;
				capReason = gObs.error ?? capReason;
			}
			for (const k of assumedKeys) {
				const f = assumedOf(k);
				if (!f) continue;
				f.detail = `${f.detail}: a guessable stand-in value was rejected, so no candidate was tried. If the real value is guessable (a plate, an email, a short id) it can be recovered; identical whenever the value is reused (A3)`;
				untried.push(k);
			}
		} else {
			const g = await recover(
				h,
				gBase,
				gObs,
				observe,
				assumedKeys,
				opts.budget,
				[],
				[],
				undefined,
				"guessable",
			);
			if (g.capHit) {
				capDrops++;
				capReason = `run cap reached during recovery after ${g.tried} candidates`;
			}
			for (const k of assumedKeys) {
				const f = assumedOf(k);
				if (!f) continue;
				const r = g.out.get(k);
				const stand = show(gv);
				if (r?.exact) {
					f.kind = "RECOVERABLE";
					f.attack = f.where === "path" ? "A5" : "A2";
					f.failure = f.onChain;
					f.detail = `a value assumed high-entropy only from its name and type: with a guessable value (${stand}) in its place it was recovered after ${r.tried} candidates. If the real value is an id, a number or a name, anyone can recover it the same way: hash it with a secret nonce, or name the input as a secret if it is random`;
					f.evidence = {
						...f.evidence,
						recovered: stand,
						tried: r.tried,
						guessableStandIn: stand,
					};
					plans.set(f, {
						check: { kind: "differs", key: k },
						runs: [{ label: `victim: ${h.label} = ${stand}`, a: gBase, mode: "vary" }],
					});
				} else if (r) {
					f.kind = "PARTIAL";
					f.failure = f.onChain;
					f.detail = `a value assumed high-entropy only from its name and type: with a guessable value (${stand}) in its place, another value (${show(r.value)}) gives the same observation: a property of the input leaks`;
					f.evidence = {
						...f.evidence,
						collision: show(r.value),
						tried: r.tried,
						guessableStandIn: stand,
					};
				} else {
					f.detail = `${f.detail}: with a guessable value (${stand}) in its place, not recovered within ${g.tried} candidates; identical whenever the value is reused (A3)`;
					f.evidence = { ...f.evidence, tried: g.tried, guessableStandIn: stand };
				}
			}
		}
	}
	for (const f of report.findings) {
		decide(f, h.id, unit, opts.spec, publishedBy);
		if (f.evidence.setupWrote) {
			// The difference equals a value a following setup call wrote. It may be that
			// value read back, or a real leak of the same value: the engine cannot tell
			// which cell wrote it, so the verdict stands and the finding is annotated.
			f.detail = `${f.detail}; the value equals what a following setup call wrote, so it may be that value read back: check by hand`;
		}
		f.criteria = criteriaFor(f);
	}
	if (untried.length > 0 && !report.findings.some((f) => f.failure)) {
		// Nothing was tried for a value assumed high-entropy: not shown to be hidden.
		report.status = "untestable";
		report.reason =
			"a value assumed high-entropy from its name and type reaches the chain one-to-one, and a guessable stand-in value was rejected: recovery was not tried";
	}
	if (budgetOut && !report.findings.some((f) => f.failure)) {
		// A low-entropy value the candidates did not reach is not shown to be hidden: a
		// larger budget may still recover it, so it must not read as proof-only.
		report.status = "untestable";
		report.reason = `not recovered within ${opts.budget} candidates: a low-entropy value may still be recoverable with a larger --budget`;
	}
	if (capDrops > 0) {
		if (report.findings.some((f) => f.failure)) {
			for (const f of report.findings) f.evidence.capped = capDrops;
		} else {
			// Not every planned run happened: no failure here is not a pass.
			report.status = "untestable";
			report.reason = capReason;
		}
	}
	return report;
}

/**
 * Whether, in follow mode, every value that differs at `key` from the base run is one
 * the following setup calls wrote for that run (an argument linked to the input, or a
 * reference computed from it).
 */
function writtenBySetup(
	baseObs: Observation,
	base: Assignment,
	h: HiddenLeaf,
	pool: { v: Value; o: Observation }[],
	key: string,
	setupWritten: (a: Assignment) => Value[],
): boolean {
	if (key === "shape" || key === "result") return false;
	// The transcript holds values in their ledger encoding; a value written by the setup
	// call is compared both in that encoding (for this input's type) and normalized.
	const written = (a: Assignment) => {
		const out: string[] = [];
		for (const w of setupWritten(a)) {
			leafStrings(normalize(w), out);
			try {
				const enc = transcriptEncoding(h.leaf, w);
				if (enc !== null) out.push(enc);
			} catch {
				// a value of another type has no encoding as this input
			}
		}
		return out;
	};
	const inW = (ws: string[], s: string) =>
		ws.some((y) => y === s || `${y}n` === s || y === `${s}n`);
	const baseLeaves = leafStrings(observedAt(baseObs, key));
	const baseWritten = written(base);
	let differs = false;
	for (const x of pool) {
		const xl = leafStrings(observedAt(x.o, key));
		const fromBase = baseLeaves.filter((s) => !xl.includes(s));
		const fromX = xl.filter((s) => !baseLeaves.includes(s));
		if (fromBase.length + fromX.length === 0) continue;
		differs = true;
		const w = written(withLeaf(base, h, x.v));
		if (!fromX.every((s) => inW(w, s)) || !fromBase.every((s) => inW(baseWritten, s))) return false;
	}
	return differs;
}

/**
 * The failure rule (docs/design-guide.md chapter 5). With a leakage description, a
 * failure kind on chain fails unless mayReveal allows it, except that a finding that
 * came through a hash or commitment always fails. Without one, it fails only
 * when it came through a hash or commitment, which the compiler trusts to hide;
 * a direct disclose() is a declared disclosure.
 */
function decide(
	f: Finding,
	input: string,
	unit: string,
	spec: LoadedSpec | null,
	publishedBy: string[] = [],
): void {
	f.disclosure = null;
	if (!f.onChain || !FAILURE_KINDS.includes(f.kind)) {
		f.failure = false;
		return;
	}
	if (spec && f.kind === "EXPOSED" && f.derived !== "hash" && publishedBy.length > 0) {
		// The same value went on chain in an earlier call the spec allows to reveal it (a
		// public ride id registered, then looked up): this call reveals nothing new.
		f.disclosure = "spec";
		f.failure = false;
		f.detail = `${f.detail}; already public: ${publishedBy.join(", ")} reveals the same value (allowed by spec)`;
		return;
	}
	if (spec) {
		if (covers(spec.spec, unit, input, f, partialSamples.get(f))) {
			f.disclosure = "spec";
			// A value recovered from a hash or commitment fails even when the spec allows it
			// (plan section 4); the spec mark stays so the report can say so. A recovery that
			// rests on a guessable stand-in for a value the spec lets go public breaks no
			// promise: the real value may not be guessable, and it may be revealed anyway.
			f.failure = f.derived === "hash" && f.evidence.guessableStandIn === undefined;
		} else {
			f.failure = true;
			const unread = f.kind === "PARTIAL" ? unreadFacts(spec.spec, unit, input) : [];
			if (unread.length > 0)
				f.detail = `${f.detail}; the spec's fact ${unread.map((x) => `"${x}"`).join(", ")} cannot be checked by this engine, so it does not allow this`;
		}
		return;
	}
	if (f.derived === "hash") {
		f.failure = true;
		return;
	}
	f.failure = false;
	f.disclosure = "declared";
}

/**
 * R4: whether a secret that changes the value at `key` enters it only through values an
 * observer already holds. The value there is the output of hash calls of the attacked
 * call, and every hashed value that differs between the base run and the secret's run is
 * public in its run (on the ledger before the call, written by a setup call, or in the
 * call's transcript). Then the secret hides nothing there: an observer can hash the public
 * values with candidates of the attacked input, as the recovery attack does. The attacked
 * input itself must reach that hash through a value that is not public: one that enters
 * only through a public commitment the secret hides (`hash(commit(amount, nonce), epoch)`)
 * cannot be tried without the secret.
 */
function knownMask(
	baseObs: Observation,
	mo: Observation,
	key: string,
	pool: { o: Observation }[],
	/** The base values of the hidden inputs: a hashed value equal to one is not a derived public value. */
	rawForms: Set<string>,
	/** What an observer holds at the attacked call of a run (see `publicStrings`). */
	publicOf: (o: Observation) => Set<string>,
): boolean {
	if (key === "shape" || key === "result" || mo.shape !== baseObs.shape) return false;
	const bc = baseObs.hashCalls;
	const mc = mo.hashCalls;
	if (!bc || !mc || bc.length !== mc.length) return false;
	const at = new Set(leafStrings(observedAt(baseObs, key)));
	const atM = new Set(leafStrings(observedAt(mo, key)));
	const outputs = bc
		.map((_, i) => i)
		.filter(
			(i) =>
				valueForms(bc[i].out).some((f) => at.has(f)) &&
				valueForms(mc[i].out).some((f) => atM.has(f)),
		);
	if (outputs.length === 0) return false;
	const pubB = publicOf(baseObs);
	const pubM = publicOf(mo);
	// Only a value of 8 bytes or more counts as found on chain: a small number's one or two
	// bytes turn up anywhere in an encoded state by chance.
	const isPublic = (forms: string[], pub: Set<string>) =>
		forms.some((f) => f.length >= 16 && !f.endsWith("n") && pub.has(f));
	// A run of the attacked input that changed the value at `key`, with the same hash calls.
	const own = pool.find(
		(x) =>
			x.o !== baseObs &&
			x.o.shape === baseObs.shape &&
			x.o.hashCalls?.length === bc.length &&
			valueAt(x.o, baseObs, key) !== valueAt(baseObs, baseObs, key),
	)?.o;
	if (!own?.hashCalls) return false;
	const ownCalls = own.hashCalls;
	const pubO = publicOf(own);
	return outputs.every((i) => {
		const xb = bc[i].ins.flatMap((x) => scalarsOf(x));
		const xm = mc[i].ins.flatMap((x) => scalarsOf(x));
		const xo = ownCalls[i].ins.flatMap((x) => scalarsOf(x));
		if (xb.length !== xm.length || xb.length !== xo.length) return false;
		let changed = false;
		let direct = false;
		for (let j = 0; j < xb.length; j++) {
			const fb = valueForms(xb[j]);
			const fm = valueForms(xm[j]);
			const fo = valueForms(xo[j]);
			if (fb.join() !== fo.join() && !(isPublic(fb, pubB) && isPublic(fo, pubO))) direct = true;
			if (fb.join() === fm.join()) continue;
			changed = true;
			// The secret must enter through a value made from it (a roster leaf), not as a value
			// that only equals another input's (two inputs can share a default value).
			if (fb.some((f) => rawForms.has(f))) return false;
			if (!isPublic(fb, pubB) || !isPublic(fm, pubM)) return false;
		}
		return changed && direct;
	});
}

/**
 * Whether the raw value of a secret enters the value at `key` of the base run through its
 * hash calls, by a route of values no observer holds (a public key made from it blocks the
 * route, as in `knownMask`). For a secret whose varied runs all fail.
 */
export function hashedWith(
	baseObs: Observation,
	key: string,
	secret: Set<string>,
	pub: Set<string>,
): boolean {
	const calls = baseObs.hashCalls;
	if (!calls || key === "shape" || key === "result") return false;
	const at = new Set(leafStrings(observedAt(baseObs, key)));
	const isPublic = (forms: string[]) =>
		forms.some((f) => f.length >= 16 && !f.endsWith("n") && pub.has(f));
	const seen = new Set<number>();
	const reach = (i: number): boolean => {
		if (seen.has(i)) return false;
		seen.add(i);
		for (const x of calls[i].ins.flatMap((v) => scalarsOf(v))) {
			const f = valueForms(x);
			if (f.some((v) => secret.has(v))) return true;
			if (isPublic(f)) continue;
			for (let j = 0; j < i; j++)
				if (valueForms(calls[j].out).some((v) => f.includes(v)) && reach(j)) return true;
		}
		return false;
	};
	return calls.some((c, i) => valueForms(c.out).some((f) => at.has(f)) && reach(i));
}

/**
 * Whether the value at `key` differs between two runs only in Merkle roots each run
 * computed from a path and that are a root of a ledger tree in that run (a public root).
 */
function onlyPublicRoots(a: Observation, b: Observation, key: string): boolean {
	const la = leafStrings(observedAt(a, key));
	const lb = leafStrings(observedAt(b, key));
	const fromA = la.filter((s) => !lb.includes(s));
	const fromB = lb.filter((s) => !la.includes(s));
	if (fromA.length + fromB.length === 0) return false;
	const publicRoot = (o: Observation) => {
		const roots = new Set(
			(o.merkleRoots ?? []).flatMap((r) => scalarsOf(r).flatMap((v) => valueForms(v))),
		);
		return (s: string) => s.length >= 16 && roots.has(s) && (o.ledgerRoots?.().has(s) ?? false);
	};
	return fromA.every(publicRoot(a)) && fromB.every(publicRoot(b));
}

function observedAt(o: Observation, key: string): unknown {
	if (key === "result") return o.result;
	if (key === "shape") return null;
	return o.ops[Number(key.slice(3))];
}

/** Strip the "n" suffix normalize() puts on bigints, matching both forms. */
function inHashes(set: Set<string>, s: string): boolean {
	return set.has(s);
}

/** Whether every value that differs between the base run and the samples is a hash or commitment output. */
function derivedVia(
	baseObs: Observation,
	pool: { o: Observation }[],
	key: string,
	modulus = 0n,
): "hash" | "direct" {
	if (key === "shape") return "direct";
	// Arithmetic after a hash (`hash(pin) + 1`) still came through the hash.
	const viaHash = () => (viaHashArithmetic(baseObs, pool, key, modulus) ? "hash" : "direct");
	const baseLeaves = leafStrings(observedAt(baseObs, key));
	let differs = false;
	for (const x of pool) {
		const xl = leafStrings(observedAt(x.o, key));
		const fromBase = baseLeaves.filter((s) => !xl.includes(s));
		const fromX = xl.filter((s) => !baseLeaves.includes(s));
		if (fromBase.length + fromX.length === 0) continue;
		differs = true;
		if (
			!fromBase.every((s) => inHashes(baseObs.hashes, s)) ||
			!fromX.every((s) => inHashes(x.o.hashes, s))
		) {
			return viaHash();
		}
	}
	return differs ? "hash" : "direct";
}

/**
 * Setup calls that passed the same value as the attacked call (e.g. the ID that
 * `issue` registers and `isAdult` looks up) get the varied value too.
 */
function linkPrefix(prefix: SetupCall[], baseArgs: Value[], args: Value[]): SetupCall[] {
	if (prefix.length === 0) return prefix;
	let changed = false;
	const out = prefix.map((p) => ({
		circuit: p.circuit,
		args: p.args.map((v) => {
			const j = baseArgs.findIndex((b) => same(b, v));
			if (j < 0 || same(args[j], v)) return v;
			changed = true;
			return args[j];
		}),
	}));
	return changed ? out : prefix;
}

/** Values lo..hi (inclusive) from the leakage description, most of the budget at most. */
function* rangeValues([lo, hi]: [bigint, bigint], budget: number): Generator<Value> {
	let n = 0;
	for (let v = lo; v <= hi && n < budget; v++, n++) yield v;
}

function isPathOp(base: Observation, key: string): boolean {
	if (!key.startsWith("op ")) return false;
	const op = base.ops[Number(key.slice(3))] as Record<string, unknown> | undefined;
	return op !== undefined && "idx" in op;
}

async function recover(
	h: HiddenLeaf,
	base: Assignment,
	baseObs: Observation,
	observe: (a: Assignment) => Promise<Observation>,
	keys: string[],
	budget: number,
	sampled: Value[],
	sampledObs: { v: Value; o: Observation }[],
	range?: [bigint, bigint],
	/** Candidates of this entropy instead of the leaf's own (a guessable stand-in). */
	as?: Entropy,
): Promise<{
	out: Map<string, { value: Value; tried: number; exact: boolean }>;
	capHit: boolean;
	beyond: boolean;
	tried: number;
}> {
	const out = new Map<string, { value: Value; tried: number; exact: boolean }>();
	const target = leafValue(base, h);
	// If the samples already cover the whole domain, the observation pins the value down.
	if (h.entropy === "enumerable") {
		const domain = [...candidates(h.leaf, h.label, budget)];
		if (domain.every((d) => sampled.some((s) => same(s, d)))) {
			for (const k of keys) out.set(k, { value: target, tried: sampledObs.length, exact: true });
			return { out, capHit: false, beyond: false, tried: sampledObs.length };
		}
	}
	let tried = 0;
	const want = new Map(keys.map((k) => [k, valueAt(baseObs, baseObs, k)]));
	const numeric = h.leaf.type.kind === "uint" || h.leaf.type.kind === "field";
	const pool =
		range && numeric ? rangeValues(range, budget) : candidates(h.leaf, h.label, budget, as);
	let reached = false;
	let capHit = false;
	for (const cand of pool) {
		tried++;
		if (same(cand, target)) {
			// Trying the true value always matches; count it only as a try, the match
			// below would be trivially true. Keep searching for an earlier collision.
			for (const k of keys) if (!out.has(k)) out.set(k, { value: cand, tried, exact: true });
			reached = true;
			break;
		}
		const o = await observe(withLeaf(base, h, cand));
		if (o.capped) {
			// The cap refused this and every later candidate: they were not tried.
			capHit = true;
			tried--;
			break;
		}
		if (!o.ok) continue;
		for (const k of keys) {
			if (!out.has(k) && valueAt(o, baseObs, k) === want.get(k))
				out.set(k, { value: cand, tried, exact: false });
		}
		if (out.size === keys.length) break;
	}
	// The base value can lie past the enumerated candidates (the setup search may pick a
	// threshold from the source, e.g. 5000). Candidates that did not run say nothing about
	// it: the verdict is "not recovered", with the reason.
	const beyond = !reached && !capHit && out.size < keys.length;
	return { out, capHit, beyond, tried };
}

/**
 * Record the runs behind a failing finding (its plan) and check that they show the failure
 * as the engine saw it. A failure whose runs do not is marked unavailable, not exported.
 */
async function recordReplay(
	runner: Runner,
	f: Finding,
	observe: (
		a: Assignment,
		mode?: "vary" | "fixed" | "follow",
		force?: boolean,
	) => Promise<Observation>,
): Promise<Replay> {
	const p = plans.get(f);
	if (!p)
		return {
			check: { kind: "rejects" },
			runs: [],
			unavailable: `no replay for ${f.attack} ${f.kind}`,
		};
	const runs: Replay["runs"] = [];
	const obs: Observation[] = [];
	for (const r of p.runs) {
		const rec = await runner.recordRun(() => observe(r.a, r.mode, true));
		runs.push({ label: r.label, trace: rec.trace });
		obs.push(rec.obs);
	}
	const out: Replay = { check: p.check, runs };
	const failedRun = obs.findIndex((o) => !o.ok);
	if (failedRun >= 0) {
		out.unavailable = `recorded run "${runs[failedRun].label}" failed: ${obs[failedRun].error}`;
		return out;
	}
	const c = p.check;
	if (c.kind === "notContains" && !containsEncoding(obs[0], c.key, c.encoding))
		out.unavailable = `recorded run does not hold the value at ${c.key}`;
	if (c.kind === "differs" && valueAt(obs[1], obs[0], c.key) !== valueAt(obs[0], obs[0], c.key))
		out.unavailable = `recorded runs differ at ${c.key}`;
	return out;
}
