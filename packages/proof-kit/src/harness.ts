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

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type CType, fromInfo, fromRuntimeString } from "./types.js";
import { type Value, defaultValue, prng, same, show } from "./values.js";

// biome-ignore lint/suspicious/noExplicitAny: the runtime and compiled contracts are untyped JS here.
type Any = any;

export interface InputSpec {
	/** "witness" values come from witness functions; "arg" values are circuit arguments. */
	source: "witness" | "arg";
	name: string;
	type: CType;
}

export interface CircuitSpec {
	name: string;
	args: InputSpec[];
}

export interface Compiled {
	dir: string;
	sourceFile: string | null;
	compilerVersion: string;
	runtimeVersion: string;
	witnesses: InputSpec[];
	circuits: CircuitSpec[];
	pureCircuits: string[];
	/** Pure circuits with one argument, callable off-chain (used to build a consistent setup). */
	pureFns: { name: string; arg: CType; result: CType; fn: (x: Value) => Value }[];
	constructorArgs: { type: CType; value: Value }[];
	/**
	 * Witnesses that return a `MerkleTreePath` for a leaf argument. The runner answers
	 * them with the leaf's real path in the ledger's tree (as a wallet would), so they
	 * are setup plumbing, not attacked inputs.
	 */
	ledgerPaths: string[];
	/**
	 * Of `ledgerPaths`, the witnesses that return a `MerkleTreePath` without a leaf
	 * argument. The runner answers them with the path of a leaf an earlier call in the run
	 * passed in (the latest that a ledger tree holds), as the user who enrolled it would.
	 */
	freePaths?: string[];
	/** Whether a circuit reads the block time (blockTimeLt and friends). */
	usesBlockTime: boolean;
	/** False when the compiled runtime import was not recognized: hash outputs are not logged, so verdicts that need that log are unavailable. */
	hashLogging: boolean;
	/**
	 * Witnesses each circuit can read on some branch, from the compiled code (the calls
	 * reachable from the circuit's body). Null when the code could not be read that way.
	 * A run reads only the witnesses on the branch it takes; the rest need another run.
	 */
	mayRead: Record<string, string[]> | null;
	/**
	 * The leakage description's ranges by input id, set by the attack before the setup
	 * search: base values of witnesses lie inside them.
	 */
	ranges?: Map<string, [bigint, bigint]>;
	/** The field modulus of the runtime (values wrap around it). */
	fieldModulus: bigint;
	rt: Any;
	Contract: Any;
}

/** What one run leaves where an outside observer can see it. */
export interface Observation {
	ok: boolean;
	error?: string;
	/** Normalized public transcript ops (circuit call) or top-level ledger cells (constructor). */
	ops: unknown[];
	/** Op kinds in order; a different sequence means a different path through the circuit. */
	shape: string;
	/** Circuit return value, normalized. */
	result: unknown;
	/** Witnesses called during the constructor and during the circuit call. */
	calledInConstructor: Set<string>;
	calledInCircuit: Set<string>;
	/**
	 * How many times each witness was read during the attacked call (not setup calls),
	 * by read key: the witness name, or `name(args)` for a witness that takes arguments.
	 * A parameterized witness called with different arguments is several inputs.
	 */
	witnessReads: Record<string, number>;
	/**
	 * Outputs of the runtime's hash and commitment functions during this run
	 * (deployment and call), normalized like transcript values. Used to tell a
	 * value derived through a hash or commitment from a direct disclose().
	 */
	hashes: Set<string>;
	/**
	 * Raw outputs of the hash and commitment functions during the attacked call only, in
	 * order, also when the call failed. The setup search uses them as candidate values
	 * for setup-call arguments (a key the circuit derives from a secret before checking
	 * that it was registered).
	 */
	targetLog: unknown[];
	/**
	 * How far the attacked call got: ledger queries and asserts it reached, also when it
	 * failed. Two failures with the same message (a phase check and a time check that
	 * both say "voting closed") differ here, so the setup search can see progress.
	 */
	reached?: number;
	/**
	 * The call (the attacked one, or with `setup` the setup call that failed) stopped at
	 * the assert right after a block-time check: another block time may let it pass.
	 */
	timeBlocked?: boolean;
	/**
	 * Set by the attack when this run only succeeded with the setup calls moving along
	 * with the varied input (linked arguments or ArgRefs resolved against it).
	 */
	followed?: boolean;
	/**
	 * First leaf each Merkle path witness was asked for during the attacked call, by
	 * witness name (raw values, ready for `findPathForLeaf`).
	 */
	pathLeaves?: Record<string, unknown>;
	/** The attacked call was answered with the path of another leaf (`Assignment.foreignPath`). */
	foreignPath?: boolean;
	/**
	 * Set when the per-unit run cap refused this run: it never happened, so it is
	 * neither a rejection by the contract nor a missing collision.
	 */
	capped?: boolean;
	/**
	 * The hash and commitment calls of the attacked call, in order, with the values they
	 * hashed (the runtime type argument left out). Used to tell whether a secret that
	 * changes a hashed value hides it, or only enters through a value already public.
	 */
	hashCalls?: { out: unknown; ins: unknown[] }[];
	/** The Merkle roots the attacked call computed from a path (`merkleTreePathRoot`). */
	merkleRoots?: unknown[];
	/**
	 * The roots of the ledger's Merkle trees during the call, past roots included (computed
	 * on first use: a recovery attack makes thousands of runs that never need them).
	 */
	ledgerRoots?: () => Set<string>;
	/**
	 * What was public before the attacked call: the ledger state and the setup transcripts,
	 * with the arguments each setup call was given (by parameter name).
	 */
	before?: {
		state: Any;
		setupOps: unknown[];
		setupArgs: { circuit: string; args: { name?: string; v: Value }[] }[];
	};
}

/**
 * A setup-call argument computed per run instead of fixed, so it follows the attacked
 * assignment: from a witness through a function (a pure circuit or persistentHash), or
 * the n-th hash/commitment output the attacked circuit computes in a probe run made
 * after the earlier setup calls.
 */
export class ArgRef {
	constructor(
		readonly label: string,
		readonly from:
			| { witness: string; fn: (x: Value) => Value }
			/** Output `log` of the attacked circuit, or of circuit `of` called with its args. */
			| { log: number; of?: { circuit: string; args: Value[] } },
	) {}
	toString(): string {
		return this.label;
	}
}

/** One call of a recorded run, with the values each witness returned during it, in order. */
export interface TraceCall {
	circuit: string;
	args: Value[];
	time?: number;
	witnesses: Record<string, Value[]>;
}

/**
 * A recorded run: the deployment, then the setup calls, then the attacked call (last in
 * `calls`; absent for a constructor run). Enough to replay it with the runtime alone.
 */
export interface Trace {
	deploy: TraceCall;
	calls: TraceCall[];
}

/** A circuit call made before the attacked one, to reach a state where it can run. */
export interface SetupCall {
	circuit: string;
	/** Fixed values, or ArgRef values resolved for each run. */
	args: Value[];
	/** Block time (seconds) for this call; the runtime's default (now) when absent. */
	time?: number;
}

/**
 * A witness whose value is a function of another witness in a real deployment,
 * e.g. the owner key stored at registration is `ownerKeyOf(owner_secret)`.
 */
export interface WitnessRelation {
	target: string;
	source: string;
	label: string;
	fn: (x: Value) => Value;
}

/** Per-run input assignment: witness name → value, and circuit argument values in order. */
export interface Assignment {
	witnesses: Record<string, Value>;
	args: Value[];
	/**
	 * Give one witness a different value on some of its reads in the attacked call
	 * (not in setup calls): "first" replaces the first read, "rest" every later read.
	 * Used by the split-witness attack (T2). `key` is the read key from
	 * `Observation.witnessReads`; only reads with that key are split. With `setup`, the
	 * setup calls also read the split value.
	 */
	split?: { key: string; value: Value; at: "first" | "rest"; setup?: boolean };
	/**
	 * The deployment and the setup calls read these witness values instead of `witnesses`:
	 * an earlier user (the victim) set up the state the attacked call then runs on.
	 */
	victim?: Record<string, Value>;
	/**
	 * By Merkle path witness name: when the leaf the attacked call asks for has no path in
	 * the ledger, answer with the path of this leaf instead (the foreign-path attack, T4).
	 */
	foreignPath?: Record<string, unknown>;
}

export const PK = "0".repeat(64);

export function normalize(v: unknown): unknown {
	if (v instanceof Uint8Array) return Buffer.from(v).toString("hex");
	if (typeof v === "bigint") return `${v}n`;
	if (Array.isArray(v)) return v.map(normalize);
	if (v && typeof v === "object")
		return Object.fromEntries(
			Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, normalize(x)]),
		);
	return v;
}

function findSource(dir: string): string | null {
	const map = join(dir, "contract", "index.js.map");
	if (!existsSync(map)) return null;
	try {
		const m = JSON.parse(readFileSync(map, "utf8")) as { sources?: string[]; sourceRoot?: string };
		const src = m.sources?.[0];
		if (!src) return null;
		const p = resolve(join(dir, "contract"), m.sourceRoot ?? "", src);
		return existsSync(p) ? p : null;
	} catch {
		return null;
	}
}

const HASH_FUNCTIONS = ["persistentHash", "persistentCommit", "transientHash", "transientCommit"];
/** Runtime calls counted as progress through a circuit (see `Observation.reached`). */
const STEP_FUNCTIONS = ["queryLedgerState", "assert"];

function runtimeUrl(indexJs: string): string {
	try {
		return pathToFileURL(createRequire(indexJs).resolve("@midnight-ntwrk/compact-runtime")).href;
	} catch {
		return pathToFileURL(createRequire(import.meta.url).resolve("@midnight-ntwrk/compact-runtime"))
			.href;
	}
}

/** Set to keep the instrumented copies after the process ends (to debug them). */
export const KEEP_TMP_ENV = "PROOFKIT_KEEP_TMP";
let runDir: string | null = null;

/**
 * This process's own folder for the instrumented copies: made fresh by mkdtemp under the
 * system temp folder (mode 0700, a name no other user can predict or take first), and removed
 * when the process exits unless PROOFKIT_KEEP_TMP is set. A shared fixed path would let
 * another user of the machine swap the module between its write and its import.
 */
export function instrumentDir(): string {
	if (runDir && existsSync(runDir)) return runDir;
	runDir = mkdtempSync(join(tmpdir(), "proofkit-"));
	const dir = runDir;
	process.once("exit", () => {
		if (!process.env[KEEP_TMP_ENV]) rmSync(dir, { recursive: true, force: true });
	});
	return dir;
}

/**
 * Write a copy of the compiled contract whose runtime import goes through a
 * wrapper that logs hash and commitment outputs. The copy lives in this process's
 * temp folder (instrumentDir); the user's files are not touched.
 */
function instrumented(indexJs: string, rtUrl: string): { url: string; logging: boolean } {
	const src = readFileSync(indexJs, "utf8");
	const line = /^import \* as __compactRuntime from '@midnight-ntwrk\/compact-runtime';$/m;
	if (!line.test(src)) return { url: pathToFileURL(indexJs).href, logging: false };
	const id = createHash("sha256")
		.update(indexJs)
		.update(src)
		.update(rtUrl)
		.digest("hex")
		.slice(0, 16);
	const dir = join(instrumentDir(), id);
	// Written once per process: a second load of the same contract imports the same module.
	if (existsSync(join(dir, "index.mjs")))
		return { url: pathToFileURL(join(dir, "index.mjs")).href, logging: true };
	mkdirSync(dir, { recursive: true });
	const wrapper = join(dir, "runtime.mjs");
	const fns = [
		...HASH_FUNCTIONS.map(
			(f) =>
				`export function ${f}(...a) { const v = rt.${f}(...a); const l = globalThis.__proofkitHashLog; if (l) l.push(v); const c = globalThis.__proofkitHashCalls; if (c) c.push({ out: v, ins: a.slice(1) }); return v; }`,
		),
		...STEP_FUNCTIONS.map(
			(f) =>
				`export function ${f}(...a) { const s = globalThis.__proofkitSteps; if (s) s.n++; return rt.${f}(...a); }`,
		),
	].join("\n");
	writeFileSync(
		wrapper,
		`import * as rt from ${JSON.stringify(rtUrl)};\nexport * from ${JSON.stringify(rtUrl)};\n${fns}\n`,
	);
	const out = join(dir, "index.mjs");
	// The roots `merkleTreePathRoot` computes (the standard library compiles it to a method of
	// the contract class), so a disclosed root can be told from other hashed values.
	const roots = /^export class Contract\b/m.test(src)
		? "\nfor (const k of Object.getOwnPropertyNames(Contract.prototype)) {\n  if (!/^_merkleTreePathRoot/.test(k)) continue;\n  const f = Contract.prototype[k];\n  Contract.prototype[k] = function (...a) { const v = f.apply(this, a); const r = globalThis.__proofkitMerkleRoots; if (r) r.push(v); return v; };\n}\n"
		: "";
	// The compiler's source map stays beside the original, so the copy drops its comment
	// (a loader that follows it, such as vitest's, would report a missing file).
	writeFileSync(
		out,
		src
			.replace(
				line,
				`import * as __compactRuntime from ${JSON.stringify(pathToFileURL(wrapper).href)};`,
			)
			.replace(/^\/\/# sourceMappingURL=.*$/m, "") + roots,
	);
	return { url: pathToFileURL(out).href, logging: true };
}

/** Normalized strings under which a hash output can appear in a transcript. */
function hashForms(v: unknown): string[] {
	if (v instanceof Uint8Array) return [Buffer.from(v).toString("hex")];
	if (typeof v === "bigint") {
		let x = v;
		let hex = "";
		while (x > 0n) {
			hex += (x & 0xffn).toString(16).padStart(2, "0");
			x >>= 8n;
		}
		return [`${v}n`, hex];
	}
	return [];
}

function collectHashes(log: unknown[]): Set<string> {
	return new Set(log.flatMap(hashForms));
}

/** Load a compiled contract directory (the out dir given to `compact compile`). */
export async function loadCompiled(dir: string, sourceFile?: string): Promise<Compiled> {
	const abs = resolve(dir);
	const info = JSON.parse(readFileSync(join(abs, "compiler", "contract-info.json"), "utf8"));
	const indexJs = join(abs, "contract", "index.js");
	// Use the runtime the contract itself resolves, so classes and WASM state are shared.
	const rt: Any = await import(runtimeUrl(indexJs));
	const inst = instrumented(indexJs, runtimeUrl(indexJs));
	const mod = await import(inst.url);
	const witnesses: InputSpec[] = (info.witnesses ?? []).map((w: Any) => ({
		source: "witness",
		name: w.name,
		type: fromInfo(w["result type"]),
	}));
	const isPath = (w: Any) =>
		w["result type"]?.["type-name"] === "Struct" && w["result type"]?.name === "MerkleTreePath";
	const freePaths: string[] = (info.witnesses ?? [])
		.filter((w: Any) => isPath(w) && (w.arguments ?? []).length === 0)
		.map((w: Any) => w.name as string);
	const ledgerPaths: string[] = (info.witnesses ?? [])
		.filter((w: Any) => isPath(w))
		.map((w: Any) => w.name as string);
	const circuits: CircuitSpec[] = [];
	const pureCircuits: string[] = [];
	const pureFns: Compiled["pureFns"] = [];
	for (const c of info.circuits ?? []) {
		if (c.pure) {
			pureCircuits.push(c.name);
			const fn = mod.pureCircuits?.[c.name];
			if (typeof fn === "function" && (c.arguments ?? []).length === 1) {
				pureFns.push({
					name: c.name,
					arg: fromInfo(c.arguments[0].type),
					result: fromInfo(c["result-type"]),
					fn: (x: Value) => fn(x),
				});
			}
			continue;
		}
		circuits.push({
			name: c.name,
			args: (c.arguments ?? []).map((a: Any) => ({
				source: "arg",
				name: a.name,
				type: fromInfo(a.type),
			})),
		});
	}
	const compiled: Compiled = {
		dir: abs,
		sourceFile: sourceFile ? resolve(sourceFile) : findSource(abs),
		compilerVersion: info["compiler-version"] ?? "unknown",
		runtimeVersion: info["runtime-version"] ?? "unknown",
		witnesses,
		circuits,
		pureCircuits,
		pureFns,
		constructorArgs: [],
		ledgerPaths,
		freePaths,
		hashLogging: inst.logging,
		mayRead: witnessReach(
			readFileSync(indexJs, "utf8"),
			witnesses.map((w) => w.name),
		),
		fieldModulus:
			typeof rt.FIELD_MODULUS === "bigint"
				? rt.FIELD_MODULUS
				: typeof rt.MAX_FIELD === "bigint"
					? rt.MAX_FIELD + 1n
					: 0n,
		usesBlockTime: /blockTime(?:Lt|Gt|Lte|Gte)/.test(readFileSync(indexJs, "utf8")),
		rt,
		Contract: mod.Contract,
	};
	compiled.constructorArgs = await discoverConstructorArgs(compiled);
	return compiled;
}

/**
 * Witnesses each exported circuit can read, from the compiled JavaScript: the circuit's
 * entry in `this.circuits` calls its body `this._name_N(...)`, bodies call each other and
 * the per-witness helpers, and a helper calls `this.witnesses.<name>(...)`. Every helper
 * reachable from the entry counts, on any branch. Null when the layout is not recognized.
 */
export function witnessReach(src: string, witnessNames: string[]): Record<string, string[]> | null {
	const lines = src.split("\n");
	// Methods of the contract class, two spaces in: `  _name_0(` or `  async _name_0(`.
	const bodies = new Map<string, string[]>();
	let current: string | null = null;
	for (const line of lines) {
		const m = /^ {2}(?:async )?(_[A-Za-z0-9_]+)\(/.exec(line);
		if (m) {
			current = m[1];
			bodies.set(current, []);
			continue;
		}
		if (/^ {2}\S/.test(line) || /^\S/.test(line)) current = null;
		if (current) bodies.get(current)?.push(line);
	}
	// Exported circuits: `      name: async (...args_1) => {` inside `this.circuits = {`.
	const entries = new Map<string, string[]>();
	const start = lines.findIndex((l) => /^ {4}this\.circuits = \{/.test(l));
	if (start < 0 || bodies.size === 0) return null;
	let entry: string | null = null;
	for (let i = start + 1; i < lines.length; i++) {
		const line = lines[i];
		if (/^ {4}\};/.test(line)) break;
		const m = /^ {6}([A-Za-z0-9_$]+): async \(/.exec(line);
		if (m) {
			entry = m[1];
			entries.set(entry, []);
			continue;
		}
		if (entry) entries.get(entry)?.push(line);
	}
	if (entries.size === 0) return null;
	const calls = (body: string[]) => {
		const out = new Set<string>();
		for (const l of body) for (const m of l.matchAll(/this\.(_[A-Za-z0-9_]+)\(/g)) out.add(m[1]);
		return out;
	};
	const direct = (body: string[]) => {
		const out = new Set<string>();
		for (const l of body)
			for (const m of l.matchAll(/this\.witnesses\.([A-Za-z0-9_$]+)\(/g))
				if (witnessNames.includes(m[1])) out.add(m[1]);
		return out;
	};
	const out: Record<string, string[]> = {};
	for (const [name, body] of entries) {
		const seen = new Set<string>();
		const read = new Set<string>(direct(body));
		const todo = [...calls(body)];
		while (todo.length > 0) {
			const f = todo.pop() as string;
			if (seen.has(f)) continue;
			seen.add(f);
			const b = bodies.get(f);
			if (!b) continue;
			for (const w of direct(b)) read.add(w);
			for (const g of calls(b)) if (!seen.has(g)) todo.push(g);
		}
		out[name] = [...read].sort();
	}
	return out;
}

/**
 * contract-info.json does not describe constructor parameters. Learn them from the
 * runtime's own argument checks: the count from the arity error, each type from the
 * type error it raises for an undefined argument.
 */
async function discoverConstructorArgs(c: Compiled): Promise<{ type: CType; value: Value }[]> {
	const rnd = prng(7);
	const contract = new c.Contract(stubWitnesses(c));
	const ctx = () => c.rt.createConstructorContext({}, PK);
	let count = 0;
	try {
		await contract.initialState(ctx());
		return [];
	} catch (e) {
		const m = /expected (\d+) arguments/.exec(String((e as Error).message));
		if (!m) return [];
		count = Number(m[1]) - 1;
	}
	// Probe with a string: it fails every non-string type check with a readable
	// type error, where undefined can crash a check (e.g. `x.buffer`) first.
	const PROBE = "\u0000proof-kit-probe";
	const types: (CType | null)[] = Array(count).fill(null);
	const values: Value[] = Array(count).fill(PROBE);
	for (let guard = 0; guard <= count; guard++) {
		try {
			await contract.initialState(ctx(), ...values);
			break;
		} catch (e) {
			const msg = String((e as Error).message);
			const m = /constructor argument (\d+) .*expected value of type (.+) but received/.exec(msg);
			if (!m) break; // not a type error: every remaining argument accepted the probe
			const k = Number(m[1]) - 1;
			if (types[k] !== null) break;
			types[k] = fromRuntimeString(m[2]);
			values[k] = defaultValue(types[k] as CType, `ctor${k}`, rnd);
		}
	}
	return types.map((t, i) => ({ type: t ?? { kind: "opaque", name: "Opaque" }, value: values[i] }));
}

function stubWitnesses(c: Compiled): Record<string, Any> {
	const rnd = prng(11);
	const out: Record<string, Any> = {};
	for (const w of c.witnesses) {
		const v = defaultValue(w.type, w.name, rnd);
		out[w.name] = (ctx: Any) => [ctx.privateState, v];
	}
	return out;
}

/** Read key of one witness call: the name, plus the arguments if the witness takes any. */
export function readKey(name: string, args: unknown[]): string {
	return args.length === 0 ? name : `${name}(${args.map((x) => show(x as Value)).join(", ")})`;
}

function errorText(e: unknown): string {
	return String((e as Error)?.message ?? e)
		.split("\n")[0]
		.slice(0, 200);
}

/**
 * Runs a compiled contract under changing witness values. Witness stubs read the
 * current assignment, so one deployment is reused for every circuit run whose
 * constructor-time witness values are the same.
 */
export class Runner {
	private current: Assignment = { witnesses: {}, args: [] };
	private readonly defaults: Record<string, Value> = {};
	private readonly contract: Any;
	/** Deployments, setup-call steps and probes, shared by every runner of this contract. */
	private readonly cache: Shared;
	private phase: "constructor" | "circuit" = "constructor";
	private calledInConstructor = new Set<string>();
	private calledInCircuit = new Set<string>();
	/** True only while the attacked call runs (after setup calls). */
	private target = false;
	private reads: Record<string, number> = {};
	private pathLeaves: Record<string, unknown> = {};
	private foreignUsed = false;
	/** The ledger as the first witness of the attacked call saw it. */
	private targetLedger: Any = undefined;
	/** Values the calls before the current one passed in, for `Compiled.freePaths`. */
	private pathCandidates: unknown[] = [];
	/** Set by `recordRun`: the run being recorded for a replay. */
	private rec: { trace: Trace; phase: TraceCall } | null = null;
	/** True while a probe for a setup-call argument runs (not part of the recorded run). */
	private probing = false;
	/** While a setup call runs: each witness value it read from the assignment (see `Step.reads`). */
	private stepReads: StepRead[] | null = null;
	/** While a setup call runs: every witness it read, in order (see `Step.called`). */
	private stepCalled: Set<string> | null = null;
	/** Ids of executed setup-call steps, for `Shared.byReads`. */
	private static stepIds = 0;
	runs = 0;
	/** Runs across every Runner (calls, constructor observations, probes): search cost. */
	static totalRuns = 0;
	/** Block time (seconds) for the attacked call of a circuit, chosen by the setup search. */
	readonly targetTimes = new Map<string, number>();
	static readonly CACHE_LIMIT = 4000;
	/** Steps kept per `Shared.byReads` key: the setup calls run the same way for most candidates. */
	static readonly READS_PER_KEY = 16;
	/** Reuse setup-call steps across assignments (`reusableStep`); off only to check it changes nothing. */
	static reuseSteps = true;
	/** Setup-call steps actually run, across every Runner: what reuse saves. */
	static stepsRun = 0;

	constructor(
		private readonly c: Compiled,
		/** Constructor arguments as a function of the assignment (see setup.ts). */
		private readonly ctorPlan: (a: Assignment) => Value[] = () =>
			c.constructorArgs.map((x) => x.value),
		/** Witnesses derived from other witnesses (see setup.ts). */
		readonly relations: WitnessRelation[] = [],
		/** Base witness values chosen by the setup search instead of the defaults. */
		readonly overrides: Record<string, Value> = {},
	) {
		let cache = shared.get(c);
		if (!cache) {
			cache = {
				deployments: new Map(),
				ctorWitnesses: null,
				steps: new Map(),
				byReads: new Map(),
				byReadsCount: 0,
				probes: new Map(),
			};
			shared.set(c, cache);
		}
		this.cache = cache;
		const rnd = prng(11);
		const witnesses: Record<string, Any> = {};
		for (const w of c.witnesses)
			this.defaults[w.name] = defaultValue(w.type, w.name, rnd, (label) =>
				c.ranges?.get(`witness:${label}`),
			);
		for (const [k, v] of Object.entries(overrides)) if (k in this.defaults) this.defaults[k] = v;
		for (const r of relations) this.defaults[r.target] = r.fn(this.defaults[r.source]);
		for (const w of c.witnesses) {
			witnesses[w.name] = (ctx: Any, ...args: unknown[]) => {
				let r: [Any, Value];
				try {
					r = answer(ctx, args);
				} catch (e) {
					// A read that threw may not throw under another assignment: the step that
					// stopped here is never reused for one.
					if (this.stepReads && !this.target && !this.probing)
						this.stepReads.push({
							name: w.name,
							key: "",
							v: null as unknown as Value,
							threw: true,
						});
					throw e;
				}
				// Record what the witness returned, for a replay without the engine (export.ts).
				if (this.rec && !this.probing) {
					const call = this.rec.phase;
					const list = call.witnesses[w.name] ?? [];
					list.push(r[1]);
					call.witnesses[w.name] = list;
				}
				return r;
			};
			const answer = (ctx: Any, args: unknown[]): [Any, Value] => {
				(this.phase === "constructor" ? this.calledInConstructor : this.calledInCircuit).add(
					w.name,
				);
				if (this.stepCalled && !this.target && !this.probing) this.stepCalled.add(w.name);
				if (this.target && this.targetLedger === undefined) this.targetLedger = ctx.ledger;
				const a = this.current;
				let v = this.witnessValue(w.name, a);
				if (c.freePaths?.includes(w.name) && args.length === 0) {
					// No leaf asked for: the path of the latest leaf an earlier call passed in.
					for (const leaf of [...this.pathCandidates].reverse()) {
						const p = pathFromLedger(ctx.ledger, leaf);
						if (p === undefined) continue;
						if (this.target) {
							if (!(w.name in this.pathLeaves)) this.pathLeaves[w.name] = leaf;
							// The foreign-path attack: the caller changed, the path stays the victim's.
							if (a.foreignPath?.[w.name] !== undefined) this.foreignUsed = true;
						}
						return [ctx.privateState, p];
					}
				}
				if (c.ledgerPaths.includes(w.name) && args.length > 0) {
					if (this.target && !(w.name in this.pathLeaves)) this.pathLeaves[w.name] = args[0];
					const p = pathFromLedger(ctx.ledger, args[0]);
					if (p !== undefined) return [ctx.privateState, p];
					// The foreign-path attack: the leaf asked for is not enrolled, so answer
					// with an enrolled leaf's path, as a caller holding someone else's path would.
					const other = this.target ? a.foreignPath?.[w.name] : undefined;
					if (other !== undefined) {
						const q = pathFromLedger(ctx.ledger, other);
						if (q !== undefined) {
							this.foreignUsed = true;
							return [ctx.privateState, q];
						}
					}
				}
				if (this.target) {
					const key = readKey(w.name, args);
					const n = (this.reads[key] ?? 0) + 1;
					this.reads[key] = n;
					const sp = a.split;
					if (sp && sp.key === key && (sp.at === "first" ? n === 1 : n > 1)) v = sp.value;
				} else if (this.phase === "circuit" && a.split?.setup) {
					// The setup calls see the split value too: the attacker's earlier state (a
					// ticket bought with one number) matches the read the circuit does not bind.
					if (a.split.key === readKey(w.name, args)) v = a.split.value;
				}
				// A setup call's read of the assignment: what decides whether its step can be
				// reused under another assignment (the path answers above follow the ledger and
				// the earlier calls, which the step's key already fixes).
				if (this.stepReads && !this.target && !this.probing)
					this.stepReads.push({ name: w.name, key: readKey(w.name, args), v });
				return [ctx.privateState, v];
			};
		}
		this.contract = new c.Contract(witnesses);
		// Note where each block-time check happens, to tell a call stopped by the time (the
		// assert right after a check) from one stopped by anything else.
		const proto = Object.getPrototypeOf(this.contract);
		for (const name of Object.getOwnPropertyNames(proto)) {
			if (!/^_blockTime(Lt|Gt|Lte|Gte)_\d+$/.test(name)) continue;
			const orig = proto[name] as (...a: unknown[]) => Promise<unknown>;
			this.contract[name] = async (...a: unknown[]) => {
				const r = await orig.apply(this.contract, a);
				const st = (globalThis as { __proofkitSteps?: Steps }).__proofkitSteps;
				if (st) st.timeAt = st.n;
				return r;
			};
		}
	}

	/**
	 * A witness value under an assignment. A derived witness follows its source
	 * (an attack that varies the owner secret also changes the owner key), unless
	 * the assignment varies the derived witness itself.
	 */
	private witnessValue(name: string, a: Assignment): Value {
		const own = name in a.witnesses ? a.witnesses[name] : this.defaults[name];
		const r = this.relations.find((x) => x.target === name);
		if (!r || !same(own, this.defaults[name])) return own;
		return r.fn(this.witnessValue(r.source, a));
	}

	/**
	 * A setup-call step run before under another assignment, from the same state with the
	 * same call, that this assignment would run the same way: every witness value it read
	 * is the value this assignment gives (the circuit is deterministic, so equal reads in
	 * the same order mean the same run). Saves rerunning the setup calls for each candidate
	 * of an input they never read.
	 */
	private reusableStep(key: string, a: Assignment): Step | undefined {
		for (const step of this.cache.byReads.get(key) ?? []) {
			const reads = step.reads ?? [];
			if (
				reads.every(
					(r) =>
						!r.threw &&
						same(
							a.split?.setup && a.split.key === r.key
								? a.split.value
								: this.witnessValue(r.name, a),
							r.v,
						),
				)
			)
				return step;
		}
		return undefined;
	}

	/**
	 * Run `fn` (one observe call) with recording on, bypassing the deployment and setup-step
	 * caches, and return the observation with the concrete run: constructor arguments,
	 * resolved setup calls and block times, and every value each witness returned, by call.
	 * The last deployment `fn` makes is the one recorded.
	 */
	async recordRun(fn: () => Promise<Observation>): Promise<{ obs: Observation; trace: Trace }> {
		const trace: Trace = {
			deploy: { circuit: "<constructor>", args: [], witnesses: {} },
			calls: [],
		};
		this.rec = { trace, phase: trace.deploy };
		try {
			const obs = await fn();
			return { obs, trace };
		} finally {
			this.rec = null;
		}
	}

	defaultWitness(name: string): Value {
		return this.defaults[name];
	}

	/** Every witness value a call can read under `a` (the split value of setup calls too). */
	private witnessKey(a: Assignment): string {
		const w = this.c.witnesses.map((x) => show(this.witnessValue(x.name, a))).join("|");
		return a.split?.setup ? `${w}|split ${a.split.key}=${show(a.split.value)}` : w;
	}

	private deployKey(a: Assignment): string {
		const names = this.cache.ctorWitnesses ?? this.c.witnesses.map((w) => w.name);
		const w = names.map((n) => show(this.witnessValue(n, a))).join("|");
		return `${w}#${show(this.ctorArgs(a))}`;
	}

	/** Constructor arguments of the base assignment (defaults for every witness). */
	baseCtorArgs(): Value[] {
		return this.ctorArgs({ witnesses: {}, args: [] });
	}

	private ctorArgs(a: Assignment): Value[] {
		try {
			return this.ctorPlan(this.complete(a));
		} catch {
			return this.c.constructorArgs.map((x) => x.value);
		}
	}

	/** The assignment with defaults filled in for witnesses it does not mention. */
	complete(a: Assignment): Assignment {
		const witnesses: Record<string, Value> = {};
		for (const w of this.c.witnesses) witnesses[w.name] = this.witnessValue(w.name, a);
		return { witnesses, args: a.args };
	}

	private async deploy(a: Assignment): Promise<{
		ok: boolean;
		error?: string;
		state?: Any;
		called: Set<string>;
		hashes: Set<string>;
	}> {
		const key = this.deployKey(a);
		const hit = this.rec ? undefined : this.cache.deployments.get(key);
		if (hit) return hit;
		this.current = a;
		this.phase = "constructor";
		this.calledInConstructor = new Set();
		const log: unknown[] = [];
		const g = globalThis as { __proofkitHashLog?: unknown[] };
		g.__proofkitHashLog = log;
		let out: { ok: boolean; error?: string; state?: Any; called: Set<string>; hashes: Set<string> };
		const ctorArgs = this.ctorArgs(a);
		if (this.rec) {
			// A recorded run starts here: every observe call deploys first.
			const ctor: TraceCall = { circuit: "<constructor>", args: ctorArgs, witnesses: {} };
			this.rec.trace.deploy = ctor;
			this.rec.trace.calls = [];
			this.rec.phase = ctor;
		}
		try {
			const init = await this.contract.initialState(
				this.c.rt.createConstructorContext({}, PK),
				...ctorArgs,
			);
			out = {
				ok: true,
				state: init.currentContractState.data,
				called: this.calledInConstructor,
				hashes: collectHashes(log),
			};
		} catch (e) {
			out = {
				ok: false,
				error: errorText(e),
				called: this.calledInConstructor,
				hashes: collectHashes(log),
			};
		} finally {
			g.__proofkitHashLog = undefined;
		}
		if (this.cache.ctorWitnesses === null) {
			this.cache.ctorWitnesses = [...out.called].sort();
			this.cache.deployments.clear();
		}
		if (!this.rec) this.cache.deployments.set(this.deployKey(a), out);
		return out;
	}

	/**
	 * Every 64 runs, let the event loop run once. An attack is a chain of promises that never
	 * waits for I/O, so without this nothing else (a timer, a signal handler, the engine's
	 * parent going away) is seen until it ends. Only scheduling: no run changes.
	 */
	private static async breathe(): Promise<void> {
		if (Runner.totalRuns % 64 === 0) await new Promise((r) => setImmediate(r));
	}

	/** Observe the constructor: the initial public ledger state. */
	async observeConstructor(a: Assignment): Promise<Observation> {
		this.runs++;
		Runner.totalRuns++;
		await Runner.breathe();
		const d = await this.deploy(a);
		if (!d.ok) return failed(`constructor: ${d.error}`, d.called, new Set());
		const ops = opsOfState(d.state);
		return {
			ok: true,
			ops,
			shape: ops.map((o) => (o as { tag?: string }).tag ?? "?").join(","),
			result: null,
			calledInConstructor: d.called,
			calledInCircuit: new Set(),
			witnessReads: {},
			hashes: d.hashes,
			targetLog: [],
		};
	}

	private async call(name: string, state: Any, args: Value[], time?: number): Promise<Any> {
		const ctx = this.c.rt.createCircuitContext({
			circuitId: name,
			contractAddress: this.c.rt.DUMMY_ADDRESS,
			coinPublicKeyOrZswapState: PK,
			contractState: state,
			privateState: {},
			time,
		});
		return this.contract.circuits[name](ctx, ...args);
	}

	/**
	 * Resolve ArgRef setup arguments for one run. A log reference runs the attacked
	 * circuit once from the current state (a probe, not counted as the attacked call and
	 * not split) and takes the n-th hash or commitment output it computed, even if the
	 * probe then failed.
	 */
	private async resolveArgs(
		args: Value[],
		a: Assignment,
		target: string,
		state: Any,
		stateKey: string,
	): Promise<Value[]> {
		// `a` is the assignment the references are resolved against: the attacked run's
		// own, or the base assignment when the caller pins them (see observeCall).
		if (!args.some((x) => x instanceof ArgRef)) return args;
		// Hash outputs of each probed circuit in this resolution.
		const probed = new Map<string, unknown[]>();
		const out: Value[] = [];
		for (const x of args) {
			if (!(x instanceof ArgRef)) {
				out.push(x);
				continue;
			}
			if ("witness" in x.from) {
				out.push(x.from.fn(this.witnessValue(x.from.witness, a)));
				continue;
			}
			const src = x.from.of?.circuit ?? target;
			const pargs = x.from.of?.args ?? a.args;
			let probe = probed.get(src) ?? null;
			const pkey = `${stateKey}|probe ${src} ${show(pargs)} ${this.targetTimes.get(src)} ${this.witnessKey(a)}`;
			if (probe === null) probe = this.cache.probes.get(pkey) ?? null;
			if (probe === null) {
				const g = globalThis as { __proofkitHashLog?: unknown[] };
				const saved = g.__proofkitHashLog;
				const plog: unknown[] = [];
				g.__proofkitHashLog = plog;
				const wasTarget = this.target;
				const wasCurrent = this.current;
				this.target = false;
				this.current = a;
				this.probing = true;
				this.runs++;
				Runner.totalRuns++;
				try {
					await this.call(src, state, pargs, this.targetTimes.get(src));
				} catch {
					// Expected: the probe usually fails at the check the setup call satisfies.
				} finally {
					this.target = wasTarget;
					this.current = wasCurrent;
					this.probing = false;
					g.__proofkitHashLog = saved;
				}
				probe = plog;
				if (this.cache.probes.size >= Runner.CACHE_LIMIT) this.cache.probes.clear();
				this.cache.probes.set(pkey, plog);
			}
			probed.set(src, probe);
			if (x.from.log >= probe.length) throw new Error(`no hash output #${x.from.log}`);
			out.push(probe[x.from.log]);
		}
		return out;
	}

	/**
	 * Deploy (or reuse a deployment), run the setup calls in `prefix`, call the circuit,
	 * and return what its call leaves on chain. Setup calls use the same witness values.
	 * ArgRef setup arguments are resolved against `refs` when given (the attack pins
	 * them to the base assignment), else against `a`.
	 */
	async observeCall(
		circuit: CircuitSpec,
		a: Assignment,
		prefix: SetupCall[] = [],
		refs?: Assignment,
	): Promise<Observation> {
		this.runs++;
		Runner.totalRuns++;
		await Runner.breathe();
		// The deployment and setup calls run with the victim's witness values when given.
		const s: Assignment = a.victim ? { witnesses: a.victim, args: a.args } : a;
		const d = await this.deploy(s);
		if (!d.ok) return failed(`constructor: ${d.error}`, d.called, new Set());
		this.current = s;
		this.phase = "circuit";
		// Setup calls are logged too: their hashes can reach this call's transcript as ledger reads.
		const log: unknown[] = [];
		const g = globalThis as { __proofkitHashLog?: unknown[]; __proofkitSteps?: Steps };
		g.__proofkitHashLog = log;
		let state = d.state;
		const setupOps: unknown[] = [];
		const setupArgs: { circuit: string; args: { name?: string; v: Value }[] }[] = [];
		let stateKey = prefix.length > 0 ? `${this.deployKey(s)}#${this.witnessKey(s)}` : "";
		// The state before each setup call by where it came from (the deployment, then the step
		// before), without the witness values: the key of `Shared.byReads`.
		let from = prefix.length > 0 ? `deploy ${this.deployKey(s)}` : "";
		this.pathCandidates = [];
		for (const p of prefix) {
			let step: Step;
			try {
				const args = await this.resolveArgs(p.args, refs ?? s, circuit.name, state, stateKey);
				const params = this.c.circuits.find((x) => x.name === p.circuit)?.args ?? [];
				setupArgs.push({
					circuit: p.circuit,
					args: args.map((v, j) => ({ name: params[j]?.name, v })),
				});
				const callKey = `${p.circuit}(${show(args)})@${p.time}`;
				stateKey = `${stateKey}|${callKey}`;
				const readsKey = `${from}|${callKey}`;
				pathLeavesOf(args, this.pathCandidates);
				let hit = this.rec ? undefined : this.cache.steps.get(stateKey);
				if (!hit && !this.rec && Runner.reuseSteps) {
					hit = this.reusableStep(readsKey, s);
					// Running the call would have marked the witnesses it read as read in
					// `calledInCircuit` (still the previous observation's set at this point);
					// a reused step marks them the same way, so every result stays as if it ran.
					if (hit) {
						for (const n of hit.called ?? []) this.calledInCircuit.add(n);
						// ...and is kept under this key as a run step would be, so the exact cache
						// fills and clears at the same moments as when every step ran.
						if (this.cache.steps.size >= Runner.CACHE_LIMIT) this.cache.steps.clear();
						this.cache.steps.set(stateKey, hit);
					}
				}
				if (hit) step = hit;
				else {
					const slog: unknown[] = [];
					g.__proofkitHashLog = slog;
					const sst: Steps = { n: 0, timeAt: -1 };
					g.__proofkitSteps = sst;
					if (this.rec) {
						const call: TraceCall = { circuit: p.circuit, args, time: p.time, witnesses: {} };
						this.rec.trace.calls.push(call);
						this.rec.phase = call;
					}
					const reads: StepRead[] = [];
					const called = new Set<string>();
					this.stepReads = reads;
					this.stepCalled = called;
					const id = ++Runner.stepIds;
					Runner.stepsRun++;
					try {
						const r = await this.call(p.circuit, state, args, p.time);
						step = {
							state: r.context.callContext.currentQueryContext.state,
							log: slog,
							ops: normalize(
								r.context.callProofDataTrace.at(-1)?.publicTranscript ?? [],
							) as unknown[],
							id,
							reads,
							called,
						};
					} catch (e) {
						step = {
							log: slog,
							error: errorText(e),
							timeBlocked: stoppedByTime(sst),
							id,
							reads,
							called,
						};
					} finally {
						g.__proofkitSteps = undefined;
						this.stepReads = null;
						this.stepCalled = null;
					}
					if (this.cache.steps.size >= Runner.CACHE_LIMIT) this.cache.steps.clear();
					this.cache.steps.set(stateKey, step);
					if (!this.rec) {
						// At most CACHE_LIMIT steps in all, as for the exact cache (each holds a
						// ledger state); clearing only costs reruns, never a different result.
						if (this.cache.byReadsCount >= Runner.CACHE_LIMIT) {
							this.cache.byReads.clear();
							this.cache.byReadsCount = 0;
						}
						const list = this.cache.byReads.get(readsKey) ?? [];
						if (list.length >= Runner.READS_PER_KEY) list.shift();
						else this.cache.byReadsCount++;
						list.push(step);
						this.cache.byReads.set(readsKey, list);
					}
				}
				from = `step ${step.id}`;
			} catch (e) {
				step = { log: [], error: errorText(e) };
			}
			if (step.error !== undefined) {
				g.__proofkitHashLog = undefined;
				return {
					...failed(`setup ${p.circuit}: ${step.error}`, d.called, new Set()),
					timeBlocked: step.timeBlocked,
				};
			}
			log.push(...step.log);
			if (step.ops) setupOps.push(...step.ops);
			state = step.state;
		}
		g.__proofkitHashLog = log;
		const hashCalls: { out: unknown; ins: unknown[] }[] = [];
		const merkleRoots: unknown[] = [];
		const gc = globalThis as { __proofkitHashCalls?: unknown[]; __proofkitMerkleRoots?: unknown[] };
		gc.__proofkitHashCalls = hashCalls;
		gc.__proofkitMerkleRoots = merkleRoots;
		const before = { state, setupOps, setupArgs };
		const logStart = log.length;
		this.calledInCircuit = new Set();
		this.reads = {};
		this.pathLeaves = {};
		this.targetLedger = undefined;
		this.foreignUsed = false;
		this.current = a;
		this.target = true;
		const steps: Steps = { n: 0, timeAt: -1 };
		g.__proofkitSteps = steps;
		if (this.rec) {
			const call: TraceCall = {
				circuit: circuit.name,
				args: a.args,
				time: this.targetTimes.get(circuit.name),
				witnesses: {},
			};
			this.rec.trace.calls.push(call);
			this.rec.phase = call;
		}
		try {
			const res = await this.call(circuit.name, state, a.args, this.targetTimes.get(circuit.name));
			const trace = res.context.callProofDataTrace.at(-1);
			const ops = normalize(trace.publicTranscript) as unknown[];
			return {
				ok: true,
				ops,
				shape: ops.map((o) => Object.keys(o as object)[0]).join(","),
				result: normalize(res.result),
				calledInConstructor: d.called,
				calledInCircuit: this.calledInCircuit,
				witnessReads: { ...this.reads },
				hashes: new Set([...d.hashes, ...collectHashes(log)]),
				targetLog: log.slice(logStart),
				reached: steps.n,
				pathLeaves: { ...this.pathLeaves },
				foreignPath: this.foreignUsed,
				hashCalls,
				merkleRoots,
				ledgerRoots: lazyRoots(this.targetLedger),
				before,
			};
		} catch (e) {
			return {
				...failed(errorText(e), d.called, this.calledInCircuit),
				witnessReads: { ...this.reads },
				targetLog: log.slice(logStart),
				reached: steps.n,
				timeBlocked: stoppedByTime(steps),
				pathLeaves: { ...this.pathLeaves },
				foreignPath: this.foreignUsed,
			};
		} finally {
			this.target = false;
			g.__proofkitHashLog = undefined;
			g.__proofkitSteps = undefined;
			gc.__proofkitHashCalls = undefined;
			gc.__proofkitMerkleRoots = undefined;
		}
	}
}

/** Byte-string and number leaves of call arguments, in order: candidate Merkle leaves. */
function pathLeavesOf(v: unknown, out: unknown[]): void {
	if (v instanceof Uint8Array || typeof v === "bigint") out.push(v);
	else if (Array.isArray(v)) for (const x of v) pathLeavesOf(x, out);
	else if (v && typeof v === "object") for (const x of Object.values(v)) pathLeavesOf(x, out);
}

/**
 * The path of `leaf` in any Merkle tree of the ledger, as a wallet would look it up
 * (`findPathForLeaf`), or undefined when no tree holds the leaf.
 */
function pathFromLedger(ledger: Any, leaf: unknown): Value | undefined {
	if (!ledger || typeof ledger !== "object") return undefined;
	for (const k of Object.keys(ledger)) {
		let field: Any;
		try {
			field = ledger[k];
		} catch {
			continue;
		}
		if (!field || typeof field.findPathForLeaf !== "function") continue;
		try {
			const p = field.findPathForLeaf(leaf);
			if (p) return p as Value;
		} catch {
			// A tree of another leaf type rejects the value; try the next one.
		}
	}
	return undefined;
}

function lazyRoots(ledger: Any): () => Set<string> {
	let out: Set<string> | undefined;
	return () => {
		if (out === undefined) {
			out = new Set();
			rootsOfLedger(ledger, out);
		}
		return out;
	};
}

/** Add the forms of the roots of the ledger's Merkle trees, past roots included, to `out`. */
function rootsOfLedger(ledger: Any, out: Set<string>): void {
	if (!ledger || typeof ledger !== "object") return;
	for (const k of Object.keys(ledger)) {
		let field: Any;
		try {
			field = ledger[k];
		} catch {
			continue;
		}
		if (!field || typeof field.root !== "function") continue;
		const roots: unknown[] = [];
		try {
			roots.push(field.root());
			if (typeof field.history === "function") roots.push(...field.history());
		} catch {
			// an empty tree has no root yet
		}
		for (const r of roots) for (const v of scalarsOf(r)) for (const f of valueForms(v)) out.add(f);
	}
}

function failed(error: string, ctor: Set<string>, circ: Set<string>): Observation {
	return {
		targetLog: [],
		ok: false,
		error,
		ops: [],
		shape: "",
		result: null,
		calledInConstructor: ctor,
		calledInCircuit: circ,
		witnessReads: {},
		hashes: new Set(),
	};
}

/**
 * Every value an observer of the chain holds at the attacked call: the ledger state
 * before it, what the setup calls put on chain, and the call's own transcript. Bytes as
 * hex; numbers as `<n>n` and as little-endian hex (their two transcript forms).
 */
export function publicStrings(o: Observation): Set<string> {
	const out = new Set<string>();
	const add = (x: unknown): void => {
		if (typeof x === "string") out.add(x);
		else if (Array.isArray(x)) for (const v of x) add(v);
		else if (x && typeof x === "object") for (const v of Object.values(x)) add(v);
	};
	if (o.before) {
		try {
			add(opsOfState(o.before.state));
		} catch {
			// a state that does not encode adds nothing
		}
		add(o.before.setupOps);
	}
	add(o.ops);
	return out;
}

/** The forms a hashed value can take in a transcript (see `publicStrings`). */
export function valueForms(v: unknown): string[] {
	if (v instanceof Uint8Array) return [Buffer.from(v).toString("hex")];
	if (typeof v === "bigint") return hashForms(v);
	if (typeof v === "boolean") return [v ? "01" : ""];
	return [];
}

/** The scalar values inside a hashed value, in order (struct fields, vector elements). */
export function scalarsOf(v: unknown, out: unknown[] = []): unknown[] {
	if (v instanceof Uint8Array || typeof v === "bigint" || typeof v === "boolean") out.push(v);
	else if (Array.isArray(v)) for (const x of v) scalarsOf(x, out);
	else if (v && typeof v === "object") for (const x of Object.values(v)) scalarsOf(x, out);
	return out;
}

function opsOfState(state: Any): unknown[] {
	const enc = normalize(state.state.encode()) as { content?: unknown[] };
	return Array.isArray(enc.content) ? enc.content : [enc];
}

/** Progress through one call: runtime steps, and the step of the last block-time check. */
interface Steps {
	n: number;
	timeAt: number;
}

/** Whether a failed call stopped at the assert right after a block-time check. */
function stoppedByTime(s: Steps): boolean {
	return s.timeAt >= 0 && s.n === s.timeAt + 1;
}

/** One step of a setup-call prefix: the state after it, or why it failed. */
interface Step {
	state?: Any;
	log: unknown[];
	/** The setup call's public transcript: what it put on chain. */
	ops?: unknown[];
	error?: string;
	timeBlocked?: boolean;
	/** Which run made this step (the key of the steps after it in `Shared.byReads`). */
	id?: number;
	/** Every witness value the call read from the assignment, in order (not the path answers). */
	reads?: StepRead[];
	/** Every witness the call read, path answers too, in the order first read. */
	called?: Set<string>;
}

/** One witness read of a setup call: the witness, its read key (with arguments), and the value. */
interface StepRead {
	name: string;
	key: string;
	v: Value;
	/** The read threw (the step stopped there): never matched. */
	threw?: boolean;
}

/**
 * Caches shared by every runner of one contract. A deployment is fixed by the
 * constructor arguments and the witnesses the constructor reads; a setup-call step by
 * the deployment, every witness value a call can read, the earlier steps, and its own
 * resolved arguments and time (with the hash outputs it logged, which the attacked run
 * reports); a probe by the state and the probed call.
 */
interface Shared {
	deployments: Map<
		string,
		{ ok: boolean; error?: string; state?: Any; called: Set<string>; hashes: Set<string> }
	>;
	/** Witnesses the constructor reads; only these decide whether a deployment can be reused. */
	ctorWitnesses: string[] | null;
	steps: Map<string, Step>;
	/**
	 * Setup-call steps by the state they ran from (the deployment or the step before) and
	 * the call, without the witness values: one is reused when the assignment gives the same
	 * value for every witness read it made (`Runner.reusableStep`).
	 */
	byReads: Map<string, Step[]>;
	/** Steps held in `byReads`. */
	byReadsCount: number;
	probes: Map<string, unknown[]>;
}

const shared = new WeakMap<Compiled, Shared>();
