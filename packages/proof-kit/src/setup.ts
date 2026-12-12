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

import {
	ArgRef,
	type Assignment,
	type CircuitSpec,
	type Compiled,
	type Observation,
	PK,
	Runner,
	type SetupCall,
	type WitnessRelation,
} from "./harness.js";
import { type CType, typeToString } from "./types.js";
import {
	type Value,
	baseLeafValue,
	leaves,
	prng,
	rangedLeaves,
	same,
	setLeaf,
	show,
} from "./values.js";

/**
 * Zero-config setup search. Contracts often reject a call unless the deployment is
 * consistent with the caller's secrets (an owner commitment passed to the constructor)
 * or an earlier call created some state (a registered passport). This module only looks
 * for a starting point where the base run succeeds; it never decides a verdict.
 */

export interface CtorPlan {
	label: string;
	plan: (a: Assignment) => Value[];
}

export interface Setup {
	runner: Runner;
	constructor: string;
	prefixes: Map<string, SetupCall[]>;
	/** Witness relations the setup assumed, e.g. "owner_key = ownerKeyOf(owner_secret())". */
	witnesses: string[];
	/** Base argument values the search chose for a circuit whose defaults did not run. */
	args: Map<string, Value[]>;
	/** Base witness values chosen instead of the defaults, e.g. "points = 5000 (base value)". */
	overrides: string[];
	/** Block times chosen for circuits that check the time, e.g. "bid at 1, reveal at 2". */
	times: Record<string, string>;
	/** Runs the search itself made (calls, constructor observations, probes). */
	searchRuns: number;
}

/** Hints for the search: numeric literals in the source (boundary values). */
export interface SetupOptions {
	constants?: bigint[];
	/** Inclusive value ranges from the leakage description, by input id ("witness:x"). */
	ranges?: Map<string, [bigint, bigint]>;
}

export function hashName(s: string): number {
	let h = 0;
	for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	return h;
}

/** Base argument values of a circuit. Consumes `rnd` the same way every time. */
export function baseArgs(
	circuit: CircuitSpec,
	rnd: () => number,
	ranges?: Map<string, [bigint, bigint]>,
): Value[] {
	return circuit.args.map((spec) => {
		let v: Value = spec.type.kind === "vector" ? [] : spec.type.kind === "struct" ? {} : null;
		for (const leaf of rangedLeaves(spec.type, (l) => `arg:${l}`, spec.name, ranges)) {
			const lv = baseLeafValue(leaf, spec.name, rnd);
			v = leaf.path.length === 0 ? lv : setLeaf(v, leaf.path, lv);
		}
		return v;
	});
}

export function unitSeed(seed: number, name: string): number {
	return seed * 7919 + hashName(name);
}

const key = (t: CType) => typeToString(t);

function pkBytes(): Uint8Array {
	return Uint8Array.from(Buffer.from(PK, "hex"));
}

/** Ways to fill one constructor argument from the caller's own values. */
function derivations(c: Compiled, t: CType): { label: string; fn: (a: Assignment) => Value }[] {
	const out: { label: string; fn: (a: Assignment) => Value }[] = [];
	for (const p of c.pureFns) {
		if (key(p.result) !== key(t)) continue;
		for (const w of c.witnesses) {
			if (key(w.type) === key(p.arg))
				out.push({ label: `${p.name}(${w.name}())`, fn: (a) => p.fn(a.witnesses[w.name]) });
		}
	}
	if (t.kind === "bytes" && t.length === 32) {
		const B32 = new c.rt.CompactTypeBytes(32);
		for (const w of c.witnesses) {
			if (w.type.kind === "bytes" && w.type.length === 32) {
				out.push({
					label: `persistentHash(${w.name}())`,
					fn: (a) => c.rt.persistentHash(B32, a.witnesses[w.name]),
				});
			}
		}
		out.push({ label: "ownPublicKey bytes", fn: () => pkBytes() });
	}
	if (t.kind === "struct" && t.fields.length === 1 && t.fields[0].name === "bytes") {
		out.push({ label: "ownPublicKey()", fn: () => ({ bytes: pkBytes() }) });
	}
	for (const w of c.witnesses) {
		if (key(w.type) === key(t)) out.push({ label: `${w.name}()`, fn: (a) => a.witnesses[w.name] });
	}
	// Constructors often bound counts and sizes (e.g. "two to five candidates").
	if (t.kind === "uint") {
		for (const n of [2n, 3n, 1n, 0n, 5n, 10n, 100n])
			if (n <= t.max) out.push({ label: `${n}`, fn: () => n });
	}
	return out;
}

export function ctorPlans(c: Compiled): CtorPlan[] {
	const defaults = c.constructorArgs.map((x) => x.value);
	const plans: CtorPlan[] = [{ label: "defaults", plan: () => defaults }];
	const perArg = c.constructorArgs.map((x) => derivations(c, x.type));
	// Every argument that has a derivation takes its first one.
	if (perArg.some((d) => d.length > 0)) {
		plans.push({
			label: perArg
				.map((d, i) => (d[0] ? `arg${i + 1}=${d[0].label}` : null))
				.filter(Boolean)
				.join(", "),
			plan: (a) => defaults.map((v, i) => (perArg[i][0] ? perArg[i][0].fn(a) : v)),
		});
	}
	// One argument at a time, every derivation.
	perArg.forEach((ds, i) => {
		for (const d of ds) {
			plans.push({
				label: `arg${i + 1}=${d.label}`,
				plan: (a) => defaults.map((v, j) => (j === i ? d.fn(a) : v)),
			});
		}
	});
	// Deadlines: a constructor that takes several times usually needs them in order
	// (bidding ends before reveal ends). Give the numeric arguments increasing values.
	if (c.usesBlockTime) {
		let n = 0n;
		const ordered = c.constructorArgs.map((x) => {
			if (x.type.kind !== "uint" || x.type.max < 1000n) return x.value;
			n += 10n;
			return n;
		});
		if (n >= 20n) plans.splice(1, 0, { label: "deadlines in order", plan: () => ordered });
	}
	return plans.slice(0, 48);
}

/**
 * Block times worth trying for a contract that checks the time: 0, and each numeric
 * constructor argument with its neighbours (a deadline, and just before and after it).
 * Empty when no circuit reads the block time, so other contracts search as before.
 */
export function timeCandidates(c: Compiled, runner: Runner): number[] {
	if (!c.usesBlockTime) return [];
	const out: number[] = [];
	const add = (n: bigint) => {
		if (n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER)) return;
		if (!out.includes(Number(n))) out.push(Number(n));
	};
	add(0n);
	for (const v of runner.baseCtorArgs()) {
		if (typeof v !== "bigint") continue;
		add(v - 1n);
		add(v);
		add(v + 1n);
	}
	return out.slice(0, 10);
}

/** Ways one witness can be a function of another: a pure circuit, or persistentHash. */
export function witnessRelations(c: Compiled): WitnessRelation[] {
	const out: WitnessRelation[] = [];
	for (const b of c.witnesses) {
		for (const a of c.witnesses) {
			if (a === b) continue;
			for (const p of c.pureFns) {
				if (key(p.arg) === key(a.type) && key(p.result) === key(b.type))
					out.push({ target: b.name, source: a.name, label: `${p.name}(${a.name}())`, fn: p.fn });
			}
			const isB32 = (t: CType) => t.kind === "bytes" && t.length === 32;
			if (isB32(a.type) && isB32(b.type)) {
				const B32 = new c.rt.CompactTypeBytes(32);
				out.push({
					target: b.name,
					source: a.name,
					label: `persistentHash(${a.name}())`,
					fn: (x) => c.rt.persistentHash(B32, x),
				});
			}
		}
	}
	return out;
}

interface Attempt {
	runner: Runner;
	label: string;
	ok: Set<string>;
	prefixes: Map<string, SetupCall[]>;
	/** Base arguments chosen for circuits whose default arguments did not run. */
	args: Map<string, Value[]>;
	/** Circuits that still cannot run, with or without setup calls. */
	missing: number;
	/** Witnesses those circuits read before failing. */
	reads: Set<string>;
	/** The lone base run (error, hash outputs) of each circuit that still cannot run. */
	lone: Map<string, Observation>;
	/** For each circuit that still cannot run, the partial setups that got it furthest. */
	hints: Map<string, Hint[]>;
}

/** A circuit found runnable: its setup calls, arguments and block time. */
interface Known {
	prefix: SetupCall[];
	args: Value[];
	time?: number;
}

/** A partial setup: setup calls and the circuit's arguments, with what the run did. */
interface Hint {
	prefix: SetupCall[];
	args: Value[];
	obs: Observation;
}

/** Whether a runner lets the circuit of a hint run, or fail differently. */
async function moves(
	runner: Runner,
	circuit: CircuitSpec,
	h: Hint,
): Promise<"ok" | "moved" | "same"> {
	const o = await runner.observeCall(circuit, { witnesses: {}, args: h.args }, h.prefix);
	if (o.ok) return "ok";
	return o.error !== h.obs.error || further(o, h.obs) ? "moved" : "same";
}

/** Whether the circuit of a hint runs, or gets strictly further, under a trial runner. */
async function advances(runner: Runner, circuit: CircuitSpec, h: Hint): Promise<boolean> {
	const o = await runner.observeCall(circuit, { witnesses: {}, args: h.args }, h.prefix);
	return o.ok || further(o, h.obs);
}

/** Whether run `o` got further through the circuit than run `than` (see `reached`). */
const further = (o: Observation, than: Observation) => (o.reached ?? 0) > (than.reached ?? 0);

/**
 * A runner for a trial setup that starts from the block times the best attempt chose,
 * so a cheap check replays its hints at the times they were observed at.
 */
function trialRunner(
	S: Search,
	best: Attempt,
	plan: CtorPlan | undefined,
	relations: WitnessRelation[],
	overrides: Record<string, Value>,
): Runner {
	const r = new Runner(S.c, plan?.plan, relations, overrides);
	for (const [k, v] of best.runner.targetTimes) r.targetTimes.set(k, v);
	return r;
}

/**
 * Whether relations (and overrides) let a still-missing circuit run after the setup
 * calls that got it furthest before: a cheap screen before a full attempt.
 */
async function screen(
	S: Search,
	best: Attempt,
	plan: CtorPlan[],
	relations: WitnessRelation[],
	overrides: Record<string, Value>,
): Promise<boolean> {
	const runner = trialRunner(S, best, plan[0], relations, overrides);
	for (const [name, hs] of best.hints) {
		for (const h of hs) if ((await moves(runner, byName(S, name), h)) === "ok") return true;
	}
	return false;
}

interface Search {
	c: Compiled;
	seed: number;
	constants: bigint[];
	ranges: Map<string, [bigint, bigint]>;
	/** Runs allowed per missing circuit in the setup-call search. */
	budget: number;
	/** Most setup calls before the attacked one. */
	depth: number;
	/** Checks left for the constructor-value and base-value steps together. */
	checks: { left: number };
}

/**
 * Pick the constructor plan under which the most units run, then setup calls for the
 * rest. When circuits still cannot run, widen in steps, keeping a step only if fewer
 * circuits are missing:
 * 1. a constructor argument taken from a hash or commitment a failing circuit computes
 *    (a commitment fixed at deployment and revealed later);
 * 2. a base value for a numeric witness from the source's constants (a threshold);
 * 3. one witness made a function of another (greedily, up to three relations): a
 *    contract that stores `ownerKeyOf(secret)` and recomputes it later needs both to agree.
 * Setup calls themselves are searched up to three deep (see `solve`).
 */
export async function chooseSetup(
	c: Compiled,
	seed: number,
	options: SetupOptions = {},
): Promise<Setup> {
	const S: Search = {
		c,
		seed,
		constants: options.constants ?? [],
		ranges: options.ranges ?? new Map(),
		budget: c.usesBlockTime ? 600 : 200,
		depth: 3,
		checks: { left: 60 },
	};
	const runs0 = Runner.totalRuns;
	let best = await attempt(S, ctorPlans(c), [], {});
	let plan = ctorPlans(c).filter((p) => p.label === best.label);
	const relations: WitnessRelation[] = [];
	const overrides: Record<string, Value> = {};

	// 1. Constructor arguments from values a failing circuit computes.
	if (best.missing > 0 && plan.length > 0) {
		const step = await ctorFromLogs(S, best, plan[0]);
		if (step) {
			best = step.a;
			plan = [step.plan];
		}
	}
	// 1b. One constructor argument at a time changed in the chosen plan: the plan that
	//     lets the admin circuits run can still fix a bound wrongly (the number of
	//     options equal to the voter's choice).
	for (let i = 0; i < 2 && best.missing > 0 && plan.length > 0; i++) {
		const step = await ctorRefine(S, best, plan[0]);
		if (!step) break;
		best = step.a;
		plan = [step.plan];
	}
	// 2. Base witness values that pass a check, greedily, at most two.
	const overrideLabels: Record<string, string> = {};
	for (let i = 0; i < 2 && best.missing > 0; i++) {
		const step = await witnessOverride(S, best, plan, relations, overrides);
		if (!step) break;
		overrides[step.name] = step.value;
		best = step.a;
	}
	// 2b. A witness (or one field of a struct witness) set to a value the failing circuit
	//     computes: a credential whose holder field must equal the holder's public key,
	//     computed by a circuit the contract does not export.
	for (let i = 0; i < 2 && best.missing > 0; i++) {
		const step = await witnessFromLog(S, best, plan, relations, overrides);
		if (!step) break;
		overrides[step.name] = step.value;
		overrideLabels[step.name] = step.label;
		best = step.a;
	}
	// 3. Witness relations.
	while (best.missing > 0 && relations.length < 3) {
		// Try sources the failing circuits read first: a member circuit that recomputes
		// ownerKeyOf(owner_secret()) reads owner_secret, not the operator's secret.
		const reads = best.reads;
		const all = witnessRelations(c).sort(
			(x, y) => Number(reads.has(y.source)) - Number(reads.has(x.source)),
		);
		// Two sources can both unblock the base runs when their default values happen to
		// be equal (every secret Bytes<32> starts from the same value). So a relation must
		// also show that the target follows the source: with the source changed, the newly
		// runnable circuits still run. Verified relations win; one that cannot be checked
		// (no other value to try) is a fallback; one that fails the check is dropped.
		let step: { a: Attempt; r: WitnessRelation } | null = null;
		let fallback: { a: Attempt; r: WitnessRelation } | null = null;
		// Screening each relation with one setup call and a small budget is enough to see
		// whether it unblocks anything; the chosen one is redone with the full search.
		const quick: Search = { ...S, budget: 16, depth: 1 };
		for (const r of all) {
			// One relation per target, and no cycles through earlier relations.
			if (relations.some((x) => x.target === r.target || x.source === r.target)) continue;
			if (relations.some((x) => x.target === r.source)) continue;
			if (r.target in overrides) continue;
			if (!(await screen(S, best, plan, [...relations, r], overrides))) continue;
			const a = await attempt(quick, plan, [...relations, r], overrides);
			if (a.missing >= best.missing) continue;
			const verdict = await follows(S, a, best, r);
			if (verdict === false) continue;
			if (verdict === null) {
				if (a.missing < (fallback?.a.missing ?? best.missing)) fallback = { a, r };
				continue;
			}
			if (a.missing < (step?.a.missing ?? best.missing)) step = { a, r };
			if (step?.a.missing === 0) break;
		}
		step ??= fallback;
		if (!step) break;
		relations.push(step.r);
		// Redo the chosen relation with the full search budget.
		const full = await attempt(S, plan, relations, overrides);
		best = full.missing <= step.a.missing ? full : step.a;
	}
	best.runner.runs = 0;
	return {
		runner: best.runner,
		constructor: best.label,
		prefixes: best.prefixes,
		witnesses: [
			...c.ledgerPaths.map((w) => `${w} = path of its leaf in the ledger's Merkle tree`),
			...relations.map((r) => `${r.target} = ${r.label}`),
		],
		args: best.args,
		times: timesOf(best),
		overrides: Object.entries(overrides).map(
			([k, v]) => `${overrideLabels[k] ?? `${k} = ${show(v)}`} (base value)`,
		),
		searchRuns: Runner.totalRuns - runs0,
	};
}

function timesOf(a: Attempt): Record<string, string> {
	const out: Record<string, string> = {};
	for (const circuit of new Set([...a.runner.targetTimes.keys(), ...a.prefixes.keys()])) {
		const parts = (a.prefixes.get(circuit) ?? [])
			.filter((p) => p.time !== undefined)
			.map((p) => `${p.circuit} at ${p.time}`);
		const t = a.runner.targetTimes.get(circuit);
		if (t !== undefined) parts.push(`${circuit} at ${t}`);
		if (parts.length > 0) out[circuit] = parts.join(", ");
	}
	return out;
}

function runnable(x: Attempt, name: string): boolean {
	return x.ok.has(name) || x.prefixes.has(name) || x.args.has(name);
}

/** Another value of the same type as `base`, or undefined when there is none to try. */
function otherValue(t: CType, base: Value, rnd: () => number): Value | undefined {
	if (t.kind === "bytes") {
		const out = new Uint8Array(t.length);
		do for (let i = 0; i < t.length; i++) out[i] = Math.floor(rnd() * 256);
		while (same(out, base));
		return out;
	}
	if (t.kind === "uint") {
		const b = base as bigint;
		if (b > 0n) return b - 1n;
		return t.max > 0n ? 1n : undefined;
	}
	if (t.kind === "field") return (base as bigint) + 1n;
	if (t.kind === "boolean") return !(base as boolean);
	return undefined;
}

const baseOf = (S: Search, circuit: CircuitSpec): Value[] =>
	baseArgs(circuit, prng(unitSeed(S.seed, circuit.name)), S.ranges);

/**
 * Whether the target of relation `r` really follows its source: run every circuit that
 * `r` made runnable with the source set to another value. True if all still run, false
 * if one fails, null if no other source value can be built.
 */
async function follows(
	S: Search,
	a: Attempt,
	before: Attempt,
	r: WitnessRelation,
): Promise<boolean | null> {
	const w = S.c.witnesses.find((x) => x.name === r.source);
	if (!w) return null;
	const alt = otherValue(w.type, a.runner.defaultWitness(r.source), prng(S.seed * 31 + 7));
	if (alt === undefined) return null;
	const newly = S.c.circuits.filter((x) => runnable(a, x.name) && !runnable(before, x.name));
	if (newly.length === 0) return null;
	for (const circuit of newly) {
		const o = await a.runner.observeCall(
			circuit,
			{ witnesses: { [r.source]: alt }, args: a.args.get(circuit.name) ?? baseOf(S, circuit) },
			a.prefixes.get(circuit.name) ?? [],
		);
		if (!o.ok) return false;
	}
	return true;
}

async function attempt(
	S: Search,
	plans: CtorPlan[],
	relations: WitnessRelation[],
	overrides: Record<string, Value>,
): Promise<Attempt> {
	const { c } = S;
	let best: { runner: Runner; label: string; ok: Set<string> } | null = null;
	for (const p of plans) {
		const runner = new Runner(c, p.plan, relations, overrides);
		const ok = new Set<string>();
		if ((await runner.observeConstructor({ witnesses: {}, args: [] })).ok) ok.add("<constructor>");
		for (const circuit of c.circuits) {
			if ((await runner.observeCall(circuit, { witnesses: {}, args: baseOf(S, circuit) })).ok)
				ok.add(circuit.name);
		}
		if (!best || ok.size > best.ok.size) best = { runner, label: p.label, ok };
		if (ok.size === c.circuits.length + 1) break;
	}
	const chosen = best as { runner: Runner; label: string; ok: Set<string> };
	const prefixes = new Map<string, SetupCall[]>();
	const args = new Map<string, Value[]>();
	const lone = new Map<string, Observation>();
	const hints = new Map<string, Hint[]>();
	const reads = new Set<string>();
	// A circuit found runnable becomes one setup step for the others: its own setup calls,
	// then the call itself at its time (cast a vote, then close and reveal). Circuits still
	// missing are searched again while a pass finds a new such step, at most twice.
	const known = new Map<string, Known>();
	let pending = c.circuits.filter((x) => !chosen.ok.has(x.name));
	// Known steps each circuit was last searched with: searched again only with new ones.
	const seenWith = new Map<string, number>();
	for (let pass = 0; pass < 3 && pending.length > 0; pass++) {
		let learned = false;
		const still: CircuitSpec[] = [];
		for (const circuit of pending) {
			if (seenWith.get(circuit.name) === known.size) {
				still.push(circuit);
				continue;
			}
			seenWith.set(circuit.name, known.size);
			const r = await solve(S, chosen.runner, circuit, reads, known);
			if (r.found) {
				if (r.prefix.length > 0) prefixes.set(circuit.name, r.prefix);
				if (r.args) args.set(circuit.name, r.args);
				const time = chosen.runner.targetTimes.get(circuit.name);
				const own = r.args ?? baseOf(S, circuit);
				known.set(circuit.name, {
					prefix: ownOutputs(r.prefix, circuit.name, own),
					args: own,
					time,
				});
				if (r.prefix.length > 0 || time !== undefined || r.args) learned = true;
				lone.delete(circuit.name);
				hints.delete(circuit.name);
			} else {
				still.push(circuit);
				lone.set(circuit.name, r.lone);
				hints.set(circuit.name, r.hints);
			}
		}
		pending = still;
		if (!learned) break;
	}
	let missing = pending.length;
	if (!chosen.ok.has("<constructor>")) missing++;
	return { ...chosen, prefixes, args, missing, reads, lone, hints };
}

const isB32 = (t: CType) => t.kind === "bytes" && t.length === 32;
const isNum = (t: CType) => t.kind === "uint" || t.kind === "field";

/** Whether a raw hash/commitment output can stand in for a value of type `t`. */
function fitsType(t: CType, v: unknown): boolean {
	if (isB32(t)) return v instanceof Uint8Array && v.length === 32;
	if (t.kind === "field") return typeof v === "bigint";
	return false;
}

/**
 * Candidate numeric values for an input: 0, 1, the source's constants and their
 * neighbours, the max; within the leakage description's range for that input when it
 * gives one (its bounds first).
 */
function numericCandidates(S: Search, t: CType, base: Value, id: string): bigint[] {
	const range = S.ranges.get(id);
	const lo = range ? range[0] : 0n;
	const max = range ? range[1] : t.kind === "uint" ? t.max : null;
	const out: bigint[] = [];
	const add = (n: bigint) => {
		if (n < lo || (max !== null && n > max) || n === base || out.includes(n)) return;
		out.push(n);
	};
	if (range) {
		add(range[0]);
		add(range[1]);
	}
	add(0n);
	add(1n);
	for (const k of S.constants) {
		add(k);
		add(k + 1n);
		add(k - 1n);
	}
	if (max !== null) add(max);
	return out.slice(0, 40);
}

/**
 * Variants of a setup call's arguments: the base values, numbers at their maximum, and
 * for each 32-byte or field argument, a value the attacked circuit computes (its n-th
 * hash or commitment output) or a function of a witness. The last two are ArgRefs,
 * resolved per run so they follow the attacked assignment.
 */
function setupArgVariants(S: Search, s: CircuitSpec, targetLog: unknown[]): Value[][] {
	const base = baseOf(S, s);
	const out: Value[][] = [base];
	const atMax = base.map((v, i) =>
		s.args[i].type.kind === "uint" ? (s.args[i].type as { max: bigint }).max : v,
	);
	if (!atMax.every((v, i) => same(v, base[i]))) out.push(atMax);
	s.args.forEach((spec, i) => {
		const t = spec.type;
		const put = (ref: ArgRef) => out.push(base.map((v, j) => (j === i ? ref : v)));
		targetLog.slice(0, 8).forEach((v, k) => {
			if (fitsType(t, v)) put(new ArgRef(`output #${k} of the attacked circuit`, { log: k }));
		});
		for (const w of S.c.witnesses) {
			if (key(w.type) === key(t)) put(new ArgRef(`${w.name}()`, { witness: w.name, fn: (x) => x }));
			for (const p of S.c.pureFns) {
				if (key(p.arg) === key(w.type) && key(p.result) === key(t))
					put(new ArgRef(`${p.name}(${w.name}())`, { witness: w.name, fn: p.fn }));
			}
		}
	});
	return out.slice(0, 24);
}

type Solved =
	| { found: true; prefix: SetupCall[]; args?: Value[] }
	| { found: false; lone: Observation; hints: Hint[] };

/**
 * Find a way to run one circuit: alone with other numeric arguments, then after up to
 * three setup calls. A setup call is kept for extension when it ran and the attacked
 * circuit then failed differently or computed more (progress), or at least the call
 * changed state; failing setup calls are dropped. Bounded by `S.budget` runs.
 */
async function solve(
	S: Search,
	runner: Runner,
	circuit: CircuitSpec,
	reads: Set<string>,
	known: Map<string, Known> = new Map(),
): Promise<Solved> {
	const base = baseOf(S, circuit);
	const lone = await runner.observeCall(circuit, { witnesses: {}, args: base });
	for (const w of lone.calledInCircuit) reads.add(w);
	// Every run counts against the budget, probes and retries included.
	const start = Runner.totalRuns;
	const spent = () => Runner.totalRuns - start >= S.budget;
	// For a contract that checks the time, a failing run is retried at other block times.
	// A time that lets the call run, or gets it furthest, is kept for it (a reveal that
	// passes its time window and stops at the amount check). One probe at the earliest
	// candidate first: if the call stops at the same point there, the time is not what
	// stops it and the other times are skipped (they would only spend the budget).
	// Block time never goes back: each call runs at or after the time of the call before
	// it, and a call without a time runs now, after every candidate time.
	const times = timeCandidates(S.c, runner);
	const setTime = (t: number | undefined) => {
		if (t === undefined) runner.targetTimes.delete(circuit.name);
		else runner.targetTimes.set(circuit.name, t);
	};
	const observe = async (args: Value[], prefix: SetupCall[]): Promise<Observation> => {
		const floor = lastTime(prefix);
		const saved = runner.targetTimes.get(circuit.name);
		const first = at(saved) >= floor ? saved : undefined;
		setTime(first);
		const o = await runner.observeCall(circuit, { witnesses: {}, args }, prefix);
		// Only a call stopped by a block-time check is tried at other times.
		if (o.ok || times.length === 0 || !o.timeBlocked) return o;
		let best = o;
		let bestTime = first;
		for (const t of times) {
			if (t === first || t < floor || spent()) continue;
			setTime(t);
			const o2 = await runner.observeCall(circuit, { witnesses: {}, args }, prefix);
			for (const w of o2.calledInCircuit) reads.add(w);
			if (o2.ok) return o2;
			if (further(o2, best)) {
				best = o2;
				bestTime = t;
			}
			// Past its time checks: what stops it now does not depend on the time.
			if (!o2.timeBlocked) break;
		}
		setTime(bestTime);
		return best;
	};
	let root = lone;
	if (times.length > 0) {
		const o = await observe(base, []);
		if (o.ok) return { found: true, prefix: [] };
		if (further(o, lone)) root = o;
	}
	// Other numeric values of the attacked circuit's own top-level arguments.
	const argVariants: { args: Value[]; from: Value; to: Value }[] = [];
	circuit.args.forEach((spec, i) => {
		if (!isNum(spec.type)) return;
		for (const n of numericCandidates(S, spec.type, base[i], `arg:${spec.name}`))
			argVariants.push({ args: base.map((v, j) => (j === i ? n : v)), from: base[i], to: n });
	});
	// A setup call that passed the same number usually passes it for the same reason (a
	// bid placed with the amount later revealed), so it changes along with the argument.
	const linked = (prefix: SetupCall[], from: Value, to: Value): SetupCall[] =>
		prefix.map((p) => ({
			...p,
			args: p.args.map((x) => (typeof x === "bigint" && x === from ? to : x)),
		}));
	type Node = { prefix: SetupCall[]; obs: Observation; progress: boolean };
	// Hash and commitment outputs the circuit computed in any run so far.
	const computed = new Set<string>(root.targetLog.map((v) => show(v as Value)));
	let frontier: Node[] = [{ prefix: [], obs: root, progress: true }];
	// Partial setups that got the circuit further, deepest last: hints for the later
	// steps (constructor values, base witness values, relations).
	const progressed: Hint[] = [{ prefix: [], args: base, obs: lone }];
	// The six partial setups that got the circuit furthest (latest first among equals), in
	// the order they were found: the later steps (base values, relations) start from them.
	const fail = (): Solved => ({
		found: false,
		lone,
		hints: progressed
			.map((h, i) => ({ h, i }))
			.sort((x, y) => (y.h.obs.reached ?? 0) - (x.h.obs.reached ?? 0) || y.i - x.i)
			.slice(0, 6)
			.sort((x, y) => x.i - y.i)
			.map((x) => x.h),
	});
	for (let depth = 0; depth <= S.depth; depth++) {
		for (const node of frontier.slice(0, 3)) {
			for (const v of argVariants.slice(0, 16)) {
				const prefixes = [node.prefix];
				const moved = linked(node.prefix, v.from, v.to);
				if (moved.some((p, i) => p !== node.prefix[i] && !same(p.args, node.prefix[i].args)))
					prefixes.push(moved);
				for (const prefix of prefixes) {
					if (spent()) return fail();
					const { args } = v;
					const o = await observe(args, prefix);
					for (const w of o.calledInCircuit) reads.add(w);
					if (!o.ok && (o.error !== node.obs.error || further(o, node.obs)))
						progressed.push({ prefix, args, obs: o });
					if (o.ok)
						return {
							found: true,
							prefix: await bindToWitnesses(S, runner, circuit, prefix, args),
							args,
						};
				}
			}
		}
		if (depth === S.depth) break;
		const next: Node[] = [];
		// Run the circuit after `prefix`: the solution if it runs, else a node to extend
		// unless a setup call failed ("setup", or "setup-time" when a block-time check
		// stopped it, so another time may let it pass).
		const tryPrefix = async (
			node: Node,
			prefix: SetupCall[],
		): Promise<Solved | "setup" | "setup-time" | "ran"> => {
			const o = await observe(base, prefix);
			for (const w of o.calledInCircuit) reads.add(w);
			if (o.ok)
				return { found: true, prefix: await bindToWitnesses(S, runner, circuit, prefix, base) };
			if ((o.error ?? "").startsWith("setup ")) return o.timeBlocked ? "setup-time" : "setup";
			const progress =
				o.error !== node.obs.error ||
				o.targetLog.length > node.obs.targetLog.length ||
				further(o, node.obs);
			next.push({ prefix, obs: o, progress });
			return "ran";
		};
		for (const node of frontier) {
			for (const s of S.c.circuits) {
				if (s === circuit) continue;
				// A circuit already found runnable, with its own setup calls and time, as one step.
				const k = known.get(s.name);
				if (k && (k.prefix.length > 0 || k.time !== undefined)) {
					const call: SetupCall =
						k.time === undefined
							? { circuit: s.name, args: k.args }
							: { circuit: s.name, args: k.args, time: k.time };
					const prefix = [...node.prefix, ...k.prefix, call];
					if (inOrder(prefix)) {
						if (spent()) return fail();
						const r = await tryPrefix(node, prefix);
						if (typeof r === "object") return r;
					}
				}
				// A setup call runs at the earliest candidate time not before the calls ahead of
				// it where it does not fail (a bid before the bidding deadline), else now. The
				// time found for one argument variant is tried first for the next ones.
				const floor = lastTime(node.prefix);
				const slots = [...times.filter((t) => t >= floor), undefined];
				let hit: number | undefined;
				for (const sargs of setupArgVariants(S, s, node.obs.targetLog)) {
					const order = hit === undefined ? slots : [hit, ...slots.filter((t) => t !== hit)];
					for (const st of order) {
						if (spent()) return fail();
						const call: SetupCall =
							st === undefined
								? { circuit: s.name, args: sargs }
								: { circuit: s.name, args: sargs, time: st };
						const r = await tryPrefix(node, [...node.prefix, call]);
						if (typeof r === "object") return r;
						if (r === "setup-time") continue;
						if (r === "ran") hit = st;
						break;
					}
				}
			}
		}
		// Keep the calls that made progress first; drop repeats of the same outcome. Among
		// calls with the same outcome, keep first one whose argument is a value the circuit
		// itself computed in some run (the member leaf a vote recomputes): registering that
		// value is what a later step needs, an arbitrary one is not.
		for (const n of next) for (const v of n.obs.targetLog) computed.add(show(v as Value));
		const matches = (n: Node) =>
			(n.prefix.at(-1)?.args ?? []).filter(
				(x) =>
					x instanceof ArgRef &&
					"witness" in x.from &&
					computed.has(show(x.from.fn(runner.defaultWitness(x.from.witness)))),
			).length;
		const seen = new Set<string>();
		frontier = next
			.sort((x, y) => Number(y.progress) - Number(x.progress) || matches(y) - matches(x))
			.filter((n) => {
				const k = `${n.progress}|${n.obs.error}|${n.prefix.map((p) => p.circuit).join(",")}`;
				if (seen.has(k)) return false;
				seen.add(k);
				return true;
			})
			.slice(0, 4);
		for (const n of frontier)
			if (n.progress) progressed.push({ prefix: n.prefix, args: base, obs: n.obs });
		if (frontier.length === 0) break;
	}
	return fail();
}

/**
 * A numeric setup argument that equals a witness's base value is often that witness in
 * the real flow (an issuer records the salary the employee later proves). Make it follow
 * the witness, so the attack can vary the witness without breaking the setup; keep the
 * change only if the base run still passes.
 */
async function bindToWitnesses(
	S: Search,
	runner: Runner,
	circuit: CircuitSpec,
	prefix: SetupCall[],
	base: Value[],
): Promise<SetupCall[]> {
	let cur = prefix;
	const rnd = prng(S.seed * 17 + 3);
	for (let i = 0; i < cur.length; i++) {
		const spec = byName(S, cur[i].circuit);
		for (let j = 0; j < cur[i].args.length; j++) {
			const v = cur[i].args[j];
			const t = spec.args[j]?.type;
			if (!t || v instanceof ArgRef) continue;
			// A whole witness of the same type and value; for other than a top-level number,
			// also one field of a struct witness (the age on a credential the issuer records).
			const refs: { ref: ArgRef; witness: string; field?: string }[] = [];
			for (const w of S.c.witnesses) {
				const d = runner.defaultWitness(w.name);
				if (key(w.type) === key(t) && same(d, v))
					refs.push({
						ref: new ArgRef(`${w.name}()`, { witness: w.name, fn: (x) => x }),
						witness: w.name,
					});
				if (w.type.kind !== "struct") continue;
				for (const f of w.type.fields) {
					if (key(f.type) !== key(t) || !same((d as Record<string, Value>)[f.name], v)) continue;
					refs.push({
						ref: new ArgRef(`${w.name}().${f.name}`, {
							witness: w.name,
							fn: (x) => (x as Record<string, Value>)[f.name],
						}),
						witness: w.name,
						field: f.name,
					});
				}
			}
			for (const r of refs) {
				const cand = cur.map((p, k) =>
					k === i ? { ...p, args: p.args.map((x, m) => (m === j ? r.ref : x)) } : p,
				);
				if (!(await runner.observeCall(circuit, { witnesses: {}, args: base }, cand)).ok) continue;
				// Several witnesses start from the same value (every secret Bytes<32> does), so
				// beyond a top-level number the binding must hold with the witness changed too.
				// A number is changed both ways: a threshold check may reject one direction.
				if (r.field !== undefined || !isNum(t)) {
					const alts = [otherValue(t, v, rnd)];
					if (t.kind === "uint" && (v as bigint) < t.max) alts.push((v as bigint) + 1n);
					const d = runner.defaultWitness(r.witness) as Record<string, Value>;
					let holds = false;
					for (const alt of alts) {
						if (alt === undefined || holds) continue;
						const value = r.field === undefined ? alt : { ...d, [r.field]: alt };
						const o = await runner.observeCall(
							circuit,
							{ witnesses: { [r.witness]: value as Value }, args: base },
							cand,
						);
						holds = o.ok;
					}
					if (!holds) continue;
				}
				cur = cand;
				break;
			}
		}
	}
	return cur;
}

const byName = (S: Search, name: string) =>
	S.c.circuits.find((x) => x.name === name) as CircuitSpec;

/**
 * Constructor arguments from values a failing circuit computes: a contract that commits
 * to a secret at deployment and checks the reveal later needs the constructor to receive
 * exactly the commitment the reveal computes. Kept only if fewer circuits miss.
 */
async function ctorFromLogs(
	S: Search,
	best: Attempt,
	plan: CtorPlan,
): Promise<{ a: Attempt; plan: CtorPlan } | null> {
	const types = S.c.constructorArgs.map((x) => x.type);
	const tried = new Set<string>();
	for (const [name, hs] of best.hints) {
		const circuit = byName(S, name);
		for (const h of hs) {
			for (const [k, v] of h.obs.targetLog.slice(0, 6).entries()) {
				for (let i = 0; i < types.length; i++) {
					if (!fitsType(types[i], v) || tried.has(`${i}|${show(v)}`)) continue;
					tried.add(`${i}|${show(v)}`);
					const label = `arg${i + 1}=output #${k} of ${name}()`;
					const p: CtorPlan = {
						label: plan.label === "defaults" ? label : `${plan.label}, ${label}`,
						plan: (a) => plan.plan(a).map((x, j) => (j === i ? v : x)),
					};
					// Cheap check first: does the circuit now get further from this hint?
					if (S.checks.left-- <= 0) return null;
					if ((await moves(trialRunner(S, best, p, [], {}), circuit, h)) === "same") continue;
					const a = await attempt(S, [p], [], {});
					// The first value that lets more circuits run is kept.
					if (a.missing < best.missing) return { a, plan: p };
				}
			}
		}
	}
	return null;
}

/**
 * A base value for one numeric witness that lets more circuits run (points above a
 * threshold). Cheap check on the missing circuits' lone runs first, then the full
 * search. Kept only if fewer circuits miss.
 */
async function witnessOverride(
	S: Search,
	best: Attempt,
	plan: CtorPlan[],
	relations: WitnessRelation[],
	overrides: Record<string, Value>,
): Promise<{ name: string; value: Value; a: Attempt } | null> {
	for (const w of S.c.witnesses) {
		if (!best.reads.has(w.name) || !isNum(w.type) || w.name in overrides) continue;
		for (const n of numericCandidates(
			S,
			w.type,
			best.runner.defaultWitness(w.name),
			`witness:${w.name}`,
		)) {
			const trial = { ...overrides, [w.name]: n };
			const r = trialRunner(S, best, plan[0], relations, trial);
			if (S.checks.left-- <= 0) return null;
			let moved = false;
			for (const [name, hs] of best.hints) {
				for (const h of hs) {
					if ((await moves(r, byName(S, name), h)) !== "same") {
						moved = true;
						break;
					}
				}
				if (moved) break;
			}
			if (!moved) continue;
			const a = await attempt(S, plan, relations, trial);
			// The first value that lets more circuits run is kept.
			if (a.missing < best.missing) return { name: w.name, value: n, a };
		}
	}
	return null;
}

/** The plan's label with argument `i` now filled by `how`. */
function relabel(label: string, i: number, how: string): string {
	const segs =
		label === "defaults" ? [] : label.split(", ").filter((x) => !x.startsWith(`arg${i + 1}=`));
	segs.push(`arg${i + 1}=${how}`);
	return segs.join(", ");
}

/**
 * The chosen constructor plan with one argument filled another way (numeric arguments
 * first). Cheap check on the missing circuits' hints, then the full search; kept only
 * if fewer circuits miss.
 */
async function ctorRefine(
	S: Search,
	best: Attempt,
	plan: CtorPlan,
): Promise<{ a: Attempt; plan: CtorPlan } | null> {
	const args = S.c.constructorArgs;
	const order = args
		.map((_, i) => i)
		.sort((x, y) => Number(isNum(args[y].type)) - Number(isNum(args[x].type)));
	let screens = 40;
	// Full searches allowed: a check that passes does not always mean fewer circuits miss.
	let full = 4;
	for (const i of order) {
		for (const d of derivations(S.c, args[i].type)) {
			const label = relabel(plan.label, i, d.label);
			if (label === plan.label) continue;
			const p: CtorPlan = {
				label,
				plan: (a) => plan.plan(a).map((x, j) => (j === i ? d.fn(a) : x)),
			};
			if (screens-- <= 0) return null;
			const r = trialRunner(S, best, p, [], {});
			let moved = false;
			for (const [name, hs] of best.hints) {
				for (const h of hs) if (!moved && (await advances(r, byName(S, name), h))) moved = true;
				if (moved) break;
			}
			if (!moved) continue;
			if (full-- <= 0) return null;
			const a = await attempt(S, [p], [], {});
			if (a.missing < best.missing) return { a, plan: p };
		}
	}
	return null;
}

/**
 * A witness, or one field of a struct witness, set to a hash or commitment output the
 * failing circuit computes before it stops (the holder field of a credential that must
 * equal the holder's public key). Cheap check first, then the full search; kept only if
 * fewer circuits miss.
 */
async function witnessFromLog(
	S: Search,
	best: Attempt,
	plan: CtorPlan[],
	relations: WitnessRelation[],
	overrides: Record<string, Value>,
): Promise<{ name: string; value: Value; label: string; a: Attempt } | null> {
	let screens = 40;
	let full = 4;
	const tried = new Set<string>();
	for (const [name, hs] of best.hints) {
		const circuit = byName(S, name);
		for (const h of hs) {
			for (const w of S.c.witnesses) {
				if (!h.obs.calledInCircuit.has(w.name) || w.name in overrides) continue;
				if (S.c.ledgerPaths.includes(w.name) || relations.some((r) => r.target === w.name))
					continue;
				const slots: { field?: string; t: CType }[] =
					w.type.kind === "struct"
						? w.type.fields.map((f) => ({ field: f.name, t: f.type }))
						: [{ t: w.type }];
				for (const [k, v] of h.obs.targetLog.slice(0, 6).entries()) {
					for (const slot of slots) {
						if (!fitsType(slot.t, v)) continue;
						const id = `${w.name}.${slot.field ?? ""}|${show(v as Value)}`;
						if (tried.has(id)) continue;
						tried.add(id);
						const base = best.runner.defaultWitness(w.name) as Record<string, Value>;
						const value = (slot.field === undefined ? v : { ...base, [slot.field]: v }) as Value;
						const trial = { ...overrides, [w.name]: value };
						if (screens-- <= 0) return null;
						if (!(await advances(trialRunner(S, best, plan[0], relations, trial), circuit, h)))
							continue;
						if (full-- <= 0) return null;
						const a = await attempt(S, plan, relations, trial);
						if (a.missing < best.missing) {
							const field = slot.field === undefined ? "" : `.${slot.field}`;
							return {
								name: w.name,
								value,
								label: `${w.name}${field} = output #${k} of ${name}()`,
								a,
							};
						}
					}
				}
			}
		}
	}
	return null;
}

/**
 * A circuit's setup calls made usable before another circuit: an argument that was
 * "output n of the attacked circuit" now names this circuit's own output n.
 */
function ownOutputs(prefix: SetupCall[], circuit: string, args: Value[]): SetupCall[] {
	return prefix.map((p) => ({
		...p,
		args: p.args.map((x) =>
			x instanceof ArgRef && "log" in x.from && x.from.of === undefined
				? new ArgRef(`output #${x.from.log} of ${circuit}()`, {
						log: x.from.log,
						of: { circuit, args },
					})
				: x,
		),
	}));
}

/** A block time for ordering: a call without one runs now, after every candidate time. */
const at = (t: number | undefined) => t ?? Number.POSITIVE_INFINITY;

/** The time of the last call in a prefix (-Infinity when there is none). */
function lastTime(prefix: SetupCall[]): number {
	return prefix.reduce((m, p) => Math.max(m, at(p.time)), Number.NEGATIVE_INFINITY);
}

/** Whether the calls of a prefix run at non-decreasing block times. */
function inOrder(prefix: SetupCall[]): boolean {
	return prefix.every((p, i) => i === 0 || at(p.time) >= at(prefix[i - 1].time));
}
