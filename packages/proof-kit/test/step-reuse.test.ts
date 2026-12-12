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

// Setup-call steps are reused across assignments when every witness value they read is the
// same (Runner.reusableStep). That only skips work: the report, run counts included, must be
// the same as with every step run again.

import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { type Report, Runner, attack, loadCompiled } from "../src/index.js";
import { chooseSetup } from "../src/setup.js";

const fixture = (name: string) =>
	fileURLToPath(new URL(`./fixtures/managed/${name}`, import.meta.url));

/** Drop timings so two reports can be compared. */
function stable(r: Report): unknown {
	return JSON.parse(JSON.stringify(r, (k, v) => (k === "ms" ? undefined : v)));
}

/** Attack with step reuse on or off; a fresh load, so no cache carries over. */
async function run(name: string, reuse: boolean): Promise<{ report: Report; steps: number }> {
	Runner.reuseSteps = reuse;
	const before = Runner.stepsRun;
	const report = await attack(await loadCompiled(fixture(name)));
	return { report, steps: Runner.stepsRun - before };
}

afterEach(() => {
	Runner.reuseSteps = true;
});

describe("setup-call step reuse", () => {
	// setup_chain: setup calls that do not read the input being recovered.
	// examples/member-fixed: a reused step must mark the witnesses it read as the run did,
	// or the foreign-path attack (T4) picks other witnesses to change.
	// setup_merkle: Merkle path answers during setup calls.
	for (const name of ["setup_chain", "examples/member-fixed", "setup_merkle"]) {
		it(`${name}: same report with and without reuse`, async () => {
			const off = await run(name, false);
			const on = await run(name, true);
			expect(stable(on.report)).toEqual(stable(off.report));
			expect(on.steps).toBeLessThanOrEqual(off.steps);
		}, 60_000);
	}

	it("a reused step is kept like a run one: the next same call marks nothing", async () => {
		// A, then B twice (B differs only by a split key no call reads). Without reuse the
		// second B finds its step in the exact cache and marks no witness in the observation
		// before it; with reuse it must do the same.
		const marks: string[][] = [];
		for (const reuse of [false, true]) {
			Runner.reuseSteps = reuse;
			const c = await loadCompiled(fixture("setup"));
			const setup = await chooseSetup(c, 1);
			const target = c.circuits.find((x) => x.name === "isAdult");
			const prefix = setup.prefixes.get("isAdult") ?? [];
			expect(target && prefix.length > 0).toBe(true);
			if (!target) return;
			const args = setup.args.get("isAdult") ?? prefix[0].args;
			const B = {
				witnesses: {},
				args,
				split: { key: "unread", value: 1n, at: "first" as const, setup: true },
			};
			await setup.runner.observeCall(target, { witnesses: {}, args }, prefix);
			const o2 = await setup.runner.observeCall(target, B, prefix);
			expect(o2.ok).toBe(true);
			await setup.runner.observeCall(target, B, prefix);
			marks.push([...o2.calledInCircuit]);
		}
		expect(marks[1]).toEqual(marks[0]);
	}, 60_000);

	it("setup_chain: runs far fewer setup calls", async () => {
		const off = await run("setup_chain", false);
		const on = await run("setup_chain", true);
		expect(on.steps * 4).toBeLessThan(off.steps);
	}, 60_000);
});
