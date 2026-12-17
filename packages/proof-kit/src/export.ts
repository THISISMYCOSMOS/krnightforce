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

import { dirname, join, relative, sep } from "node:path";
import type { Finding, Replay, Report } from "./attack.js";
import type { Compiled, Trace } from "./harness.js";
import type { Value } from "./values.js";

/**
 * Replay code written into the exported test. It needs only the Compact runtime and the
 * compiled contract: witnesses return the values recorded at export, call by call.
 * `check` says whether the hole is still there (`hole`), or that the recorded setup no
 * longer runs (`setupError`: the contract changed, export again).
 * The engine runs this same code on each failure before writing it (`selfCheck`).
 */
export const REPLAY_JS = `function proofkitReplay(rt, Contract, witnessNames) {
	const PK = "0".repeat(64);
	const dec = (x) => {
		if (Array.isArray(x)) return x.map(dec);
		if (x && typeof x === "object") {
			if ("$bytes" in x) return Uint8Array.from(x.$bytes.match(/../g) ?? [], (h) => parseInt(h, 16));
			if ("$big" in x) return BigInt(x.$big);
			if ("$undef" in x) return undefined;
			return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, dec(v)]));
		}
		return x;
	};
	const norm = (v) => {
		if (v instanceof Uint8Array) return Array.from(v, (b) => b.toString(16).padStart(2, "0")).join("");
		if (typeof v === "bigint") return v + "n";
		if (Array.isArray(v)) return v.map(norm);
		if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)]));
		return v;
	};
	const strings = (x, out = []) => {
		if (typeof x === "string") out.push(x);
		else if (Array.isArray(x)) for (const v of x) strings(v, out);
		else if (x && typeof x === "object") for (const v of Object.values(x)) strings(v, out);
		return out;
	};
	const message = (e) => String((e && e.message) || e).split("\\n")[0];
	// One recorded run: deploy, setup calls, attacked call (the last call; none for the constructor).
	async function run(encoded) {
		const trace = dec(encoded);
		const phases = [trace.deploy, ...trace.calls];
		let phase = 0;
		let used = {};
		const witnesses = {};
		for (const name of witnessNames) {
			witnesses[name] = (ctx) => {
				const i = used[name] ?? 0;
				used[name] = i + 1;
				const list = phases[phase].witnesses[name];
				if (list && list.length) return [ctx.privateState, list[Math.min(i, list.length - 1)]];
				// Not read in this call when recorded: the value it had last.
				for (let p = phase - 1; p >= 0; p--) {
					const l = phases[p].witnesses[name];
					if (l && l.length) return [ctx.privateState, l[l.length - 1]];
				}
				throw new Error("witness " + name + " was not read when this run was recorded");
			};
		}
		let contract;
		try {
			contract = new Contract(witnesses);
		} catch (e) {
			return { setupError: message(e) };
		}
		let state;
		try {
			const init = await contract.initialState(rt.createConstructorContext({}, PK), ...trace.deploy.args);
			state = init.currentContractState.data;
		} catch (e) {
			if (trace.calls.length === 0) return { ok: false, error: message(e) };
			return { setupError: "constructor: " + message(e) };
		}
		if (trace.calls.length === 0) {
			const enc = norm(state.state.encode());
			const ops = Array.isArray(enc.content) ? enc.content : [enc];
			return { ok: true, ops, shape: ops.map((o) => (o && o.tag) ?? "?").join(",") };
		}
		for (let i = 0; i < trace.calls.length; i++) {
			const c = trace.calls[i];
			phase = i + 1;
			used = {};
			const ctx = rt.createCircuitContext({
				circuitId: c.circuit,
				contractAddress: rt.DUMMY_ADDRESS,
				coinPublicKeyOrZswapState: PK,
				contractState: state,
				privateState: {},
				time: c.time,
			});
			let r;
			try {
				r = await contract.circuits[c.circuit](ctx, ...c.args);
			} catch (e) {
				if (i < trace.calls.length - 1) return { setupError: "setup call " + c.circuit + ": " + message(e) };
				return { ok: false, error: message(e) };
			}
			if (i < trace.calls.length - 1) {
				state = r.context.callContext.currentQueryContext.state;
				continue;
			}
			const ops = norm(r.context.callProofDataTrace.at(-1).publicTranscript);
			return { ok: true, ops, shape: ops.map((o) => Object.keys(o)[0]).join(",") };
		}
	}
	const at = (o, base, key) => {
		if (key === "shape") return o.shape;
		if (o.shape !== base.shape) return "shape:" + o.shape;
		return JSON.stringify(o.ops[Number(key.slice(3))]);
	};
	// Whether the hole the engine found is still there. Every run but the attack must succeed.
	async function check(replay) {
		const out = [];
		for (const [i, r] of replay.runs.entries()) {
			const o = await run(r.trace);
			if (o.setupError) return { setupError: r.label + ": " + o.setupError };
			const attack = replay.check.kind === "rejects" && i === 1;
			if (!o.ok && !attack) return { setupError: r.label + ": " + o.error };
			out.push(o);
		}
		const c = replay.check;
		if (c.kind === "rejects") return { hole: out[1].ok };
		if (c.kind === "notContains") {
			const v = c.key === "shape" ? null : out[0].ops[Number(c.key.slice(3))];
			return { hole: strings(v).some((s) => s === c.encoding || s === c.encoding + "n") };
		}
		return { hole: at(out[1], out[0], c.key) === at(out[0], out[0], c.key) };
	}
	return { run, check };
}`;

/** JSON with tags for the values JSON cannot hold (bytes, bigints, undefined). */
export function encodeValue(v: Value): unknown {
	if (v instanceof Uint8Array) return { $bytes: Buffer.from(v).toString("hex") };
	if (typeof v === "bigint") return { $big: v.toString() };
	if (v === undefined) return { $undef: 1 };
	if (Array.isArray(v)) return v.map(encodeValue);
	if (v && typeof v === "object") {
		const proto = Object.getPrototypeOf(v);
		if (proto !== Object.prototype && proto !== null)
			throw new Error(`cannot write a value of class ${proto?.constructor?.name ?? "?"}`);
		return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encodeValue(x)]));
	}
	return v;
}

function encodeTrace(t: Trace): unknown {
	const call = (c: Trace["deploy"]) => ({
		circuit: c.circuit,
		args: encodeValue(c.args),
		...(c.time === undefined ? {} : { time: c.time }),
		witnesses: encodeValue(c.witnesses),
	});
	return { deploy: call(t.deploy), calls: t.calls.map(call) };
}

export interface ExportedFailure {
	circuit: string;
	input: string;
	finding: Finding;
	/** Why the failure is not in the file, when it is not. */
	skipped?: string;
}

export interface ExportResult {
	/** The test file, or null when there is no failure to export. */
	text: string | null;
	failures: ExportedFailure[];
}

type Check = { hole?: boolean; setupError?: string };

/** The replay code, loaded in this process, for the self-check. */
function loadReplay(c: Compiled): { check: (r: unknown) => Promise<Check> } {
	const make = new Function(`${REPLAY_JS}\nreturn proofkitReplay;`)() as (
		rt: unknown,
		Contract: unknown,
		names: string[],
	) => { check: (r: unknown) => Promise<Check> };
	return make(
		c.rt,
		c.Contract,
		c.witnesses.map((w) => w.name),
	);
}

function importPath(fromFile: string, compiledDir: string): string {
	const p = relative(dirname(fromFile), join(compiledDir, "contract", "index.js"))
		.split(sep)
		.join("/");
	return p.startsWith(".") ? p : `./${p}`;
}

/**
 * Write the failures of a report made with `replay: true` as a vitest file. Each failure is
 * first replayed here with the code the file will run; one that does not show the hole the
 * same way is left out and listed with the reason.
 */
export async function exportTests(
	c: Compiled,
	report: Report,
	outFile: string,
): Promise<ExportResult> {
	const replay = loadReplay(c);
	const failures: ExportedFailure[] = [];
	const kept: { f: ExportedFailure; data: unknown }[] = [];
	for (const u of report.units) {
		for (const i of u.inputs) {
			for (const f of i.findings) {
				if (!f.failure) continue;
				const e: ExportedFailure = { circuit: u.circuit, input: i.input, finding: f };
				failures.push(e);
				const r: Replay | undefined = f.replay;
				if (!r) {
					e.skipped = "no recorded runs (attack without replay)";
					continue;
				}
				if (r.unavailable) {
					e.skipped = r.unavailable;
					continue;
				}
				let data: unknown;
				try {
					data = {
						check: r.check,
						runs: r.runs.map((x) => ({ label: x.label, trace: encodeTrace(x.trace) })),
					};
				} catch (err) {
					e.skipped = (err as Error).message;
					continue;
				}
				// Round-trip through JSON, as the file will.
				data = JSON.parse(JSON.stringify(data));
				const res = await replay.check(data);
				if (res.setupError) e.skipped = `replay did not run: ${res.setupError}`;
				else if (!res.hole) e.skipped = "replay did not show the hole";
				else kept.push({ f: e, data });
			}
		}
	}
	if (kept.length === 0) return { text: null, failures };
	const contract = report.source ?? report.contract;
	const name = contract.split(/[\\/]/).pop() ?? "contract";
	const tests = kept
		.map(({ f }, k) => {
			const d = f.finding;
			const title = `${f.circuit} ${f.input} [${d.attack}] ${d.kind.toLowerCase()} at ${d.location}`;
			const why = `${title}: ${d.detail} (criteria ${d.criteria.join(", ")})`;
			return `\tit(${JSON.stringify(title)}, async () => {
		const r = await replay.check(FAILURES[${k}]);
		expect(r.setupError, "the recorded setup no longer runs: the contract changed since export; run proofkit export again").toBeUndefined();
		expect(r.hole, ${JSON.stringify(why)}).toBe(false);
	}, 120_000);`;
		})
		.join("\n\n");
	const text = `// @ts-nocheck
// Generated by proof-kit ${report.version} (\`proofkit export\`) from ${name}
// (compiler ${report.compilerVersion}, runtime ${report.runtimeVersion}, seed ${report.options.seed}).
// Each test replays the runs behind one failure of \`proofkit attack\` with the Compact runtime
// and the compiled contract only. It fails while the hole is there. A fix that keeps the
// circuit's calls makes it pass; a fix that changes the calls or the witnesses makes the
// recorded setup stop running, and the test says so: then run \`proofkit export\` again.
import * as rt from "@midnight-ntwrk/compact-runtime";
import { describe, expect, it } from "vitest";
import { Contract } from ${JSON.stringify(importPath(outFile, c.dir))};

${REPLAY_JS}

const WITNESSES = ${JSON.stringify(c.witnesses.map((w) => w.name))};
const replay = proofkitReplay(rt, Contract, WITNESSES);

const FAILURES = ${JSON.stringify(
		kept.map((k) => k.data),
		null,
		1,
	)};

describe(${JSON.stringify(`proof-kit: ${name}`)}, () => {
${tests}
});
`;
	return { text, failures };
}
