#!/usr/bin/env node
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

import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { resolve } from "node:path";
import { type Report, attack } from "./attack.js";
import { corpusMarkdown, runCorpus, runScenarios, scenarioMarkdown } from "./bench.js";
import { compareJson, compareMarkdown, runCompare } from "./compare.js";
import { exportTests } from "./export.js";
import { formatText } from "./format.js";
import { loadCompiled } from "./harness.js";
import { labels } from "./labels.js";
import { renderMapMarkdown } from "./map.js";
import { findSpec, loadSpec } from "./spec.js";

const USAGE = `usage: proofkit attack <compiled-dir> [--source <file.compact>] [--json] [--out <file>]
                         [--spec <privacy-spec.json> | --no-spec]
                         [--budget <n>] [--seed <n>] [--circuit <name>]...

       proofkit export <compiled-dir> [--out <file.test.ts>] [--source <file.compact>]
                       [--spec <privacy-spec.json> | --no-spec] [--budget <n>] [--seed <n>]

       proofkit map <report.json | compiled-dir> [<report.json | compiled-dir>]
                    [--title <a> [--title <b>]] [--heading <h>] [--spec <file> | --no-spec] [--out <file.md>]

       proofkit compare <A.compact | A-compiled-dir> <B.compact | B-compiled-dir> [--spec <file>]
                        [--title <a> --title <b>] [--out <file.md>] [--json]

       proofkit bench [--scenarios <dir>] [--compiled <dir>] [--no-compile] [--json] [--out <file>]
       proofkit bench --corpus <dir> [--timeout <seconds>] [--json] [--out <private-file>]

Without --spec, privacy-spec.json next to the contract source is used if present.
\`bench\` checks each scenario pair in bench/scenarios against its answer.json (compiling into
.proofkit-cache/bench with $COMPACTC, compactc or compact); exit 1 if any key is not met.
\`bench --corpus\` attacks every compiled contract under <dir> without a spec and prints aggregates
only (each contract runs in its own process, 180 s limit unless --timeout); per-contract rows (which may name third-party repos) go to --out, meant for private/.
\`map\` draws the privacy map (Mermaid in Markdown) from attack reports; give two to put a
holed and a fixed version side by side. A compiled-dir is attacked first.
\`compare\` attacks two options at one design decision with the same spec and lists every input
whose map color differs (exit 0 when it ran, 2 on usage or compile error; failures do not change it).
\`export\` attacks the contract and writes each failure as a vitest test (default
proof-attack.test.ts) that replays it with the Compact runtime alone: it fails while the hole is
there. Exit 0 when every failure was written (or there was none), 1 when some could not be.
<compiled-dir> is the output directory given to \`compact compile\` (it holds contract/ and compiler/).
Exit code of attack: 0 no failures and every input tested, 1 failures found, 2 usage or load error,
3 no failures but some inputs untestable (not checked, so not a pass).
Markdown output (map, compare, bench) is in English; set PROOFKIT_LANG=ko for Korean.`;

async function main(argv: string[]): Promise<number> {
	const [cmd, dir, ...rest] = argv;
	if (cmd === "map" && dir) return mapMain([dir, ...rest]);
	if (cmd === "bench") return benchMain(argv.slice(1));
	if (cmd === "compare") return compareMain(argv.slice(1));
	if (cmd === "export") return exportMain(argv.slice(1));
	if (cmd !== "attack" || !dir) {
		process.stderr.write(`${USAGE}\n`);
		return 2;
	}
	let source: string | undefined;
	let specPath: string | undefined;
	let noSpec = false;
	let json = false;
	let out: string | undefined;
	let budget: number | undefined;
	let seed: number | undefined;
	const circuits: string[] = [];
	for (let i = 0; i < rest.length; i++) {
		const a = rest[i];
		if (a === "--json") json = true;
		else if (a === "--source") source = rest[++i];
		else if (a === "--spec") specPath = rest[++i];
		else if (a === "--no-spec") noSpec = true;
		else if (a === "--out") out = rest[++i];
		else if (a === "--budget") budget = Number(rest[++i]);
		else if (a === "--seed") seed = Number(rest[++i]);
		else if (a === "--circuit") circuits.push(rest[++i]);
		else {
			process.stderr.write(`unknown option ${a}\n${USAGE}\n`);
			return 2;
		}
	}
	let compiled: Awaited<ReturnType<typeof loadCompiled>>;
	try {
		compiled = await loadCompiled(dir, source);
	} catch (e) {
		process.stderr.write(`cannot load ${dir}: ${(e as Error).message}\n`);
		return 2;
	}
	let spec = null;
	try {
		const p = noSpec ? null : (specPath ?? findSpec(compiled.sourceFile));
		spec = p ? loadSpec(p) : null;
	} catch (e) {
		process.stderr.write(`cannot read spec: ${(e as Error).message}\n`);
		return 2;
	}
	let report: Report;
	try {
		report = await attack(compiled, {
			spec,
			budget,
			seed,
			circuits: circuits.length ? circuits : undefined,
		});
	} catch (e) {
		// An unknown --circuit name: nothing would be attacked, so it must not read as a pass.
		process.stderr.write(`cannot attack ${dir}: ${(e as Error).message}\n`);
		return 2;
	}
	const text = json ? JSON.stringify(report, null, 2) : formatText(report);
	if (out) writeFileSync(out, `${text}\n`);
	else process.stdout.write(`${text}\n`);
	if (report.summary.failures > 0) return 1;
	// An untestable input was not checked at all, so the run must not read as a pass.
	return report.summary.untestable > 0 || report.summary.untestableCircuits > 0 ? 3 : 0;
}

const EOL = "\n";

async function exportMain(args: string[]): Promise<number> {
	let dir: string | undefined;
	let source: string | undefined;
	let specPath: string | undefined;
	let noSpec = false;
	let out = "proof-attack.test.ts";
	let budget: number | undefined;
	let seed: number | undefined;
	const withValue = ["--out", "--source", "--spec", "--budget", "--seed"];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (withValue.includes(a) && (args[i + 1] === undefined || args[i + 1].startsWith("--"))) {
			process.stderr.write(`${a} needs a value${EOL}${USAGE}${EOL}`);
			return 2;
		}
		if (a === "--out") out = args[++i];
		else if (a === "--source") source = args[++i];
		else if (a === "--spec") specPath = args[++i];
		else if (a === "--no-spec") noSpec = true;
		else if (a === "--budget") budget = Number(args[++i]);
		else if (a === "--seed") seed = Number(args[++i]);
		else if (a.startsWith("--") || dir !== undefined) {
			process.stderr.write(`unknown option ${a}${EOL}${USAGE}${EOL}`);
			return 2;
		} else dir = a;
	}
	if (!dir) {
		process.stderr.write(`${USAGE}${EOL}`);
		return 2;
	}
	let compiled: Awaited<ReturnType<typeof loadCompiled>>;
	let spec = null;
	try {
		compiled = await loadCompiled(dir, source);
		const p = noSpec ? null : (specPath ?? findSpec(compiled.sourceFile));
		spec = p ? loadSpec(p) : null;
	} catch (e) {
		process.stderr.write(`cannot load ${dir}: ${(e as Error).message}${EOL}`);
		return 2;
	}
	const report = await attack(compiled, { spec, budget, seed, replay: true });
	const res = await exportTests(compiled, report, resolve(out));
	const written = res.failures.filter((f) => !f.skipped);
	if (res.text !== null) writeFileSync(out, res.text);
	const lines =
		res.failures.length === 0
			? ["no failures: nothing to export"]
			: [
					`${written.length} of ${res.failures.length} failure(s) written${res.text !== null ? ` to ${out}` : ""}`,
				];
	for (const f of res.failures)
		if (f.skipped)
			lines.push(`  not written: ${f.circuit} ${f.input} [${f.finding.attack}]: ${f.skipped}`);
	process.stdout.write(`${lines.join(EOL)}${EOL}`);
	return written.length === res.failures.length ? 0 : 1;
}

async function benchMain(args: string[]): Promise<number> {
	let scenarios = "bench/scenarios";
	let compiled = ".proofkit-cache/bench";
	let corpus: string | undefined;
	let noCompile = false;
	let json = false;
	let out: string | undefined;
	let timeout: number | undefined;
	const withValue = ["--scenarios", "--compiled", "--corpus", "--out", "--timeout"];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (withValue.includes(a) && (args[i + 1] === undefined || args[i + 1].startsWith("--"))) {
			process.stderr.write(`${a} needs a value\n${USAGE}\n`);
			return 2;
		}
		if (a === "--scenarios") scenarios = args[++i];
		else if (a === "--compiled") compiled = args[++i];
		else if (a === "--corpus") corpus = args[++i];
		else if (a === "--no-compile") noCompile = true;
		else if (a === "--json") json = true;
		else if (a === "--out") out = args[++i];
		else if (a === "--timeout") {
			timeout = Number(args[++i]);
			// setTimeout clamps delays above 2^31-1 ms to 1 ms, so cap at one day.
			if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 86400) {
				process.stderr.write(`--timeout needs a number of seconds between 0 and 86400\n${USAGE}\n`);
				return 2;
			}
		} else {
			process.stderr.write(`unknown option ${a}\n${USAGE}\n`);
			return 2;
		}
	}
	if (corpus) {
		const b = await runCorpus(corpus, { timeoutSeconds: timeout });
		// Stdout gets aggregates only; rows may name third-party repos.
		process.stdout.write(json ? `${JSON.stringify(b.totals, null, 2)}\n` : corpusMarkdown(b));
		if (out) {
			try {
				writeFileSync(out, `${JSON.stringify(b, null, 2)}\n`);
			} catch {
				// Do not print the error: its message carries only the out path, but keep the log clean.
				process.stderr.write("cannot write the --out file\n");
				return 2;
			}
		}
		// Nothing measured is a broken run, not a clean one.
		const t = b.totals;
		return t.contracts === 0 || t.loadErrors + t.timeouts === t.contracts ? 2 : 0;
	}
	const b = await runScenarios({ scenarios, compiled, noCompile });
	const text = json ? `${JSON.stringify(b, null, 2)}\n` : scenarioMarkdown(b);
	if (out) writeFileSync(out, text);
	else process.stdout.write(text);
	return b.totals.keysMet === b.totals.scenarios ? 0 : 1;
}

async function mapMain(args: string[]): Promise<number> {
	const sources: string[] = [];
	const titles: string[] = [];
	let heading: string | undefined;
	let specPath: string | undefined;
	let noSpec = false;
	let out: string | undefined;
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === "--title") titles.push(args[++i]);
		else if (a === "--heading") heading = args[++i];
		else if (a === "--spec") specPath = args[++i];
		else if (a === "--no-spec") noSpec = true;
		else if (a === "--out") out = args[++i];
		else if (a.startsWith("--")) {
			process.stderr.write(`unknown option ${a}\n${USAGE}\n`);
			return 2;
		} else sources.push(a);
	}
	if (sources.length < 1 || sources.length > 2) {
		process.stderr.write(`${USAGE}\n`);
		return 2;
	}
	const maps: { title: string; report: Report }[] = [];
	for (const [i, src] of sources.entries()) {
		let report: Report;
		try {
			if (src.endsWith(".json")) report = JSON.parse(readFileSync(src, "utf8")) as Report;
			else {
				const compiled = await loadCompiled(src);
				const p = noSpec ? null : (specPath ?? findSpec(compiled.sourceFile));
				report = await attack(compiled, { spec: p ? loadSpec(p) : null });
			}
		} catch (e) {
			process.stderr.write(`cannot read ${src}: ${(e as Error).message}\n`);
			return 2;
		}
		const L = labels();
		const fallback = sources.length === 2 ? (i === 0 ? L.holed : L.fixed) : L.result;
		maps.push({ title: titles[i] ?? fallback, report });
	}
	const md = renderMapMarkdown(maps, heading);
	if (out) writeFileSync(out, md);
	else process.stdout.write(md);
	return 0;
}

async function compareMain(args: string[]): Promise<number> {
	const sources: string[] = [];
	const titles: string[] = [];
	let specPath: string | undefined;
	let out: string | undefined;
	let json = false;
	const withValue = ["--spec", "--title", "--out"];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (withValue.includes(a) && (args[i + 1] === undefined || args[i + 1].startsWith("--"))) {
			process.stderr.write(`${a} needs a value\n${USAGE}\n`);
			return 2;
		}
		if (a === "--spec") specPath = args[++i];
		else if (a === "--title") titles.push(args[++i]);
		else if (a === "--out") out = args[++i];
		else if (a === "--json") json = true;
		else if (a.startsWith("--")) {
			process.stderr.write(`unknown option ${a}\n${USAGE}\n`);
			return 2;
		} else sources.push(a);
	}
	if (sources.length !== 2) {
		process.stderr.write(`compare needs two contracts\n${USAGE}\n`);
		return 2;
	}
	let result: Awaited<ReturnType<typeof runCompare>>;
	try {
		result = await runCompare([sources[0], sources[1]], { spec: specPath ?? null, titles });
	} catch (e) {
		const msg = String((e as Error).message ?? e).split("\n")[0];
		process.stderr.write(`cannot compile, load or attack: ${msg}\n`);
		return 2;
	}
	const text = json ? `${JSON.stringify(compareJson(result), null, 2)}\n` : compareMarkdown(result);
	if (out) writeFileSync(out, text);
	else process.stdout.write(text);
	return 0;
}

/**
 * The engine runs with one garbage-collector thread. By default Node collects on helper
 * threads, and around the thousands of short circuit runs of an attack they used more CPU
 * than the attack itself: on the repository's 70 test contracts, CPU time fell by about 40%
 * with one thread, and wall time did not grow. The flag only works when Node starts, so an engine started
 * without it starts itself again with it, and passes on the exit code and the signals (the
 * hooks pass the flag, so they start one process). Results do not depend on it.
 * PROOFKIT_PARALLEL_GC=1 keeps Node's default.
 */
const ONE_GC_THREAD = "--single-threaded-gc";
const RELAUNCHED = "PROOFKIT_ONE_GC_THREAD_CHILD";

/** Exit code of the engine started again with one GC thread, or null to run here. */
function relaunched(): Promise<number | null> {
	const v = process.versions as Record<string, string | undefined>;
	if (
		process.execArgv.includes(ONE_GC_THREAD) ||
		process.env.PROOFKIT_PARALLEL_GC === "1" ||
		// `bench` attacks in child processes, which get the flag themselves (bench.ts).
		process.argv[2] === "bench" ||
		// A debugger attached to this process should see the attack, not a launcher.
		process.execArgv.some((a) => a.startsWith("--inspect")) ||
		// Another runtime as execPath may not take the V8 flag.
		process.release?.name !== "node" ||
		v.bun !== undefined ||
		v.deno !== undefined
	)
		return Promise.resolve(null);
	return new Promise((done) => {
		let child: ChildProcess;
		let started = false;
		try {
			child = spawn(
				process.execPath,
				[ONE_GC_THREAD, ...process.execArgv, ...process.argv.slice(1)],
				// The channel tells the child when this process is gone (killed without a signal
				// it can pass on), so an attack never keeps running on its own.
				{
					stdio: ["inherit", "inherit", "inherit", "ipc"],
					env: { ...process.env, [RELAUNCHED]: "1" },
				},
			);
		} catch {
			done(null);
			return;
		}
		const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
		const pass = (s: NodeJS.Signals) => child.kill(s);
		for (const s of signals) process.on(s, pass);
		child.on("spawn", () => {
			started = true;
		});
		child.on("error", () => {
			// Could not start: run in this process instead.
			if (!started) {
				for (const s of signals) process.off(s, pass);
				done(null);
			}
		});
		child.on("exit", (code, signal) => {
			for (const s of signals) process.off(s, pass);
			if (signal) {
				process.kill(process.pid, signal);
				// The signal may be ignored here (a background job ignores SIGINT): never exit 0
				// for an attack that was stopped.
				done(128 + (constants.signals[signal] ?? 0));
			} else done(code ?? 2);
		});
	});
}

if (process.env[RELAUNCHED] === "1" && process.channel) {
	// Started again by the engine: stop when that process is gone, and do not hold it open.
	process.channel.unref();
	process.on("disconnect", () => process.exit(2));
	// Processes this one starts (bench children) carry the flag in execArgv already.
	delete process.env[RELAUNCHED];
}

/**
 * The process that runs the attack ends on a stop signal through process.exit, so its exit
 * handlers run: the temp folder of instrumented copies (harness.ts, instrumentDir) is removed
 * even when the Stop hook or the user stops the run.
 */
function exitOnSignals(): void {
	for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
		process.once(s, () => process.exit(128 + (constants.signals[s] ?? 0)));
}

relaunched()
	.then((code) => {
		if (code !== null) return code;
		exitOnSignals();
		return main(process.argv.slice(2));
	})
	.then(
		(code) => process.exit(code),
		(e) => {
			process.stderr.write(`${(e as Error).stack ?? e}\n`);
			process.exit(2);
		},
	);
