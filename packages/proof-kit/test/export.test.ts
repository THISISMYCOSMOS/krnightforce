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

// D4: failures exported as vitest files reproduce in a separate vitest run that loads only
// the Compact runtime and the compiled contract (not this package).
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportTests } from "../src/export.js";
import { type LoadedSpec, type Report, attack, loadCompiled, loadSpec } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, "fixtures", "managed", name);
// Under the package so the exported files resolve the runtime and vitest from its node_modules.
const outDir = join(here, "..", ".proofkit-cache", "export-test");
const vitest = join(
	dirname(createRequire(import.meta.url).resolve("vitest/package.json")),
	"vitest.mjs",
);

interface Exported {
	name: string;
	report: Report;
	file: string | null;
	failures: { title: string; skipped?: string }[];
}

async function exportFixture(name: string, spec: LoadedSpec | null = null): Promise<Exported> {
	const c = await loadCompiled(fixture(name));
	const report = await attack(c, { spec, replay: true });
	const file = join(outDir, `${name.replace(/[\\/]/g, "_")}.test.ts`);
	const res = await exportTests(c, report, file);
	if (res.text !== null) writeFileSync(file, res.text);
	return {
		name,
		report,
		file: res.text === null ? null : file,
		failures: res.failures.map((f) => ({
			title: `${f.circuit} ${f.input} [${f.finding.attack}]`,
			skipped: f.skipped,
		})),
	};
}

interface VitestJson {
	numFailedTests: number;
	numPassedTests: number;
	testResults: {
		name: string;
		assertionResults: { title: string; status: string; failureMessages: string[] }[];
	}[];
}

/**
 * Run vitest in a child process on the given folder only, with no config of this package.
 * Asynchronous on purpose: a synchronous spawn blocks this worker for minutes, and vitest's
 * worker RPC then times out ("Timeout calling onTaskUpdate") and fails the run.
 */
function runVitest(root: string): Promise<VitestJson> {
	const json = join(root, "result.json");
	return new Promise((done) => {
		execFile(
			process.execPath,
			[vitest, "run", "--root", root, "--reporter=json", `--outputFile=${json}`],
			{ encoding: "utf8", timeout: 300_000 },
			() => done(JSON.parse(readFileSync(json, "utf8")) as VitestJson),
		);
	});
}

const runExported = (): Promise<VitestJson> => runVitest(outDir);

const inlineSpec = (): LoadedSpec => ({
	path: "inline",
	spec: { mayReveal: [] },
	ranges: new Map(),
});

describe("proofkit export (D4)", () => {
	const exported: Exported[] = [];
	let result: VitestJson;

	beforeAll(async () => {
		rmSync(outDir, { recursive: true, force: true });
		mkdirSync(outDir, { recursive: true });
		exported.push(await exportFixture("split_untestable")); // T2
		exported.push(await exportFixture("examples/member-holed")); // T4
		exported.push(await exportFixture("a2_threshold")); // A2
		exported.push(await exportFixture("setup_bound_threshold", inlineSpec())); // A1 partial
		const scenario = join(here, "..", "..", "..", "bench", "scenarios", "predicate-disclosure");
		exported.push(
			await exportFixture(
				"scenarios/predicate-disclosure__holed",
				loadSpec(join(scenario, "privacy-spec.json")),
			),
		); // A1 exposed
		result = await runExported();
	}, 600_000);

	afterAll(() => {
		rmSync(outDir, { recursive: true, force: true });
	});

	it("writes every failure the attack found", () => {
		for (const e of exported) {
			expect(e.report.summary.failures, e.name).toBeGreaterThan(0);
			expect(
				e.failures.filter((f) => f.skipped),
				e.name,
			).toEqual([]);
			expect(e.file, e.name).not.toBeNull();
		}
		const kinds = new Set(
			exported.flatMap((e) =>
				e.report.units.flatMap((u) =>
					u.inputs.flatMap((i) =>
						i.findings.filter((f) => f.failure).map((f) => `${f.attack} ${f.kind}`),
					),
				),
			),
		);
		expect([...kinds].sort()).toEqual(
			["A1 EXPOSED", "A1 PARTIAL", "A2 RECOVERABLE", "T2 UNBOUND", "T4 UNBOUND"].sort(),
		);
	});

	it("reproduces each failure as a failing test in a run without this package", () => {
		const total = exported.reduce((n, e) => n + e.failures.length, 0);
		expect(result.numFailedTests).toBe(total);
		expect(result.numPassedTests).toBe(0);
		const tests = result.testResults.flatMap((t) => t.assertionResults);
		for (const e of exported) {
			for (const f of e.failures) {
				const t = tests.find((x) => x.title.startsWith(f.title));
				expect(t?.status, f.title).toBe("failed");
				// The failure is the hole itself, not a replay that no longer runs.
				expect(t?.failureMessages.join("\n"), f.title).toContain(f.title);
			}
		}
	});

	it("exports nothing for a fixed contract", async () => {
		const fixed = await exportFixture("examples/member-fixed");
		expect(fixed.report.summary.failures).toBe(0);
		expect(fixed.file).toBeNull();
	}, 120_000);

	it("passes once the contract binds the Merkle path (holed export run against the fixed build)", async () => {
		const holed = exported.find((e) => e.name === "examples/member-holed")?.file as string;
		const swapDir = join(outDir, "swap");
		mkdirSync(swapDir, { recursive: true });
		const text = readFileSync(holed, "utf8").replace(
			/from "(.*)\/examples\/member-holed\/contract\/index\.js"/,
			'from "../$1/examples/member-fixed/contract/index.js"',
		);
		expect(text).toContain("member-fixed");
		writeFileSync(join(swapDir, "member.test.ts"), text);
		const r = await runVitest(swapDir);
		expect([r.numPassedTests, r.numFailedTests]).toEqual([1, 0]);
	}, 300_000);
});
