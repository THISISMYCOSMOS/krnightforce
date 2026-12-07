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

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { attack, loadCompiled, loadSpec } from "../src/index.js";

/**
 * Completion criterion X3 (preparation): the plan map puts each value where the spec
 * promises it, the run result beside it, every difference with its meaning, and what was
 * not tested. Whether a first-time reader can read it is a person test; this checks that
 * the page holds the answers to its four questions for split-witness.
 */
type Value = { input: string; label: string; result: { st: string; text: string } };
type View = {
	places: { id: string; values: Value[] }[];
	unlisted: Value[];
	diffs: { name: string; step: string; meaning: string; next: string }[];
	untested: { name: string }[];
	quiet: string[];
	noSpec: string | null;
	checks: { name: string; meaning: string }[];
	pending?: boolean;
	counts: { untestable: number } | null;
};
type Spec = Record<string, unknown>;
const planMap = (await import(
	new URL("../../../plugins/proof-kit/scripts/plan-map.mjs", import.meta.url).href
)) as {
	view: (spec: Spec | null, report: unknown, title: string, source?: string) => View;
	render: (spec: Spec | null, views: View[]) => string;
	promises: (spec: Spec) => { input: string; places: Set<string> }[];
	resultFor: (report: unknown, input: string) => unknown;
};

const specFile = fileURLToPath(
	new URL("./fixtures/split-witness.privacy-spec.json", import.meta.url),
);
const spec = JSON.parse(readFileSync(specFile, "utf8")) as Spec;
const managed = (v: string) =>
	fileURLToPath(new URL(`./fixtures/managed/scenarios/split-witness__${v}`, import.meta.url));

const place = (v: View, id: string) =>
	(v.places.find((p) => p.id === id)?.values ?? []).map((x) => x.label);

describe("plan map", () => {
	it("puts every spec value in the promised place", () => {
		const p = planMap.promises(spec);
		const where = Object.fromEntries(p.map((x) => [x.input, [...x.places].join(",")]));
		expect(where["witness:issuer_secret"]).toBe("device");
		expect(where["witness:pass_secret"]).toBe("device");
		expect(where["witness:birth_year"]).toBe("fact");
		expect(where["arg:season"]).toBe("public");
	});

	it("links a parent value's difference to the leaf the engine reported", () => {
		const report = {
			spec: "privacy-spec.json",
			units: [
				{
					circuit: "join",
					status: "tested",
					inputs: [
						{
							input: "witness:profile.age",
							status: "tested",
							findings: [{ kind: "EXPOSED", where: "value", onChain: true, failure: true }],
						},
					],
				},
			],
		};
		const r = planMap.resultFor(report, "witness:profile") as { st: string; id?: string };
		expect(r.st).toBe("diff");
		expect(r.id).toBe("witness:profile.age");
	});

	it("keeps a path-only promise apart from a public value", () => {
		const p = planMap.promises({
			hidden: [{ input: "witness:choice" }],
			mayReveal: [{ circuit: "vote", input: "witness:choice", kind: "path" }],
		});
		expect([...p[0].places]).toEqual(["fact"]);
	});

	it("never reads an empty difference list as safe", () => {
		const report = { units: [], summary: { failures: 0, untestable: 0, runs: 0 } };
		const html = planMap.render(spec, [planMap.view(spec, report, "A")]);
		expect(html).toContain("시험 안 한 범위");
		expect(html).toContain("안전 증명 아님");
		expect(html).not.toContain("<script src");
	});

	it("shows the promises before any run, each marked as not run yet", () => {
		const v = planMap.view(spec, null, "A", "privacy-spec.json");
		expect(v.pending).toBe(true);
		const results = v.places.flatMap((p) => p.values).map((x) => x.result.text);
		expect(results.length).toBe(4);
		expect(new Set(results)).toEqual(new Set(["실행 전"]));
		const html = planMap.render(spec, [v]);
		expect(html).toContain("아직 실행 전");
		expect(v.counts).toBeNull();
	});

	it("lists steps that use no secret in one line, not as untested", () => {
		const report = {
			spec: "privacy-spec.json",
			units: [{ circuit: "close", status: "tested", inputs: [] }],
			summary: { failures: 0, untestable: 0, runs: 1 },
		};
		const v = planMap.view(spec, report, "A");
		expect(v.quiet).toEqual(["close"]);
		expect(v.untested).toHaveLength(0);
	});

	it("keeps allowed disclosures and a missing spec on the page, not only failures", () => {
		const dir = mkdtempSync(join(tmpdir(), "plan-map-"));
		const specPath = join(dir, "privacy-spec.json");
		writeFileSync(
			specPath,
			JSON.stringify({
				mayReveal: [
					{ circuit: "redeem", input: "witness:birth_year", kind: "fact", fact: "over 18" },
				],
			}),
		);
		const finding = {
			kind: "PARTIAL",
			where: "value",
			attack: "A1",
			onChain: true,
			failure: false,
			derived: "direct",
			disclosure: "spec",
			detail: "birth year mod 100",
			evidence: {},
		};
		const units = [
			{
				circuit: "redeem",
				status: "tested",
				inputs: [{ input: "witness:birth_year", status: "tested", findings: [finding] }],
			},
		];
		const local = JSON.parse(readFileSync(specPath, "utf8")) as Spec;
		const v = planMap.view(null, { spec: specPath, units }, "A");
		expect(v.noSpec).toBeNull();
		expect(v.checks).toHaveLength(1);
		expect(v.checks[0].meaning).toContain("over 18");
		expect(v.checks[0].meaning).toContain("birth year mod 100");
		// A report from another machine names a spec path that is gone; the supplied spec wins.
		const moved = planMap.view(local, { spec: "/gone/privacy-spec.json", units }, "A");
		expect(moved.checks[0].meaning).toContain("over 18");
		const bare = planMap.view(spec, { spec: null, units }, "A");
		expect(bare.noSpec).toBeTruthy();
	});

	it("keeps an untestable input out of the clean results", () => {
		const report = {
			units: [
				{
					circuit: "redeem",
					status: "tested",
					inputs: [
						{
							input: "witness:birth_year",
							status: "untestable",
							reason:
								"every varied run failed (the contract rejects other values; needs a scenario)",
							findings: [],
						},
					],
				},
			],
			summary: { failures: 0, untestable: 1, runs: 10 },
		};
		const v = planMap.view(spec, report, "A");
		const birth = v.places.flatMap((p) => p.values).find((x) => x.input === "witness:birth_year");
		expect(birth?.result.st).toBe("untested");
		expect(v.untested.map((x) => x.name)).toContain("생년");
	});

	const compiled = existsSync(managed("holed"));
	it.skipIf(!compiled)(
		"split-witness: the four questions have their answers on the page",
		async () => {
			const s = loadSpec(specFile);
			const holed = planMap.view(
				spec,
				await attack(await loadCompiled(managed("holed")), { spec: s }),
				"취약 버전",
			);
			const fixed = planMap.view(
				spec,
				await attack(await loadCompiled(managed("fixed")), { spec: s }),
				"수정 버전",
			);
			// (1) a value that stays on my device, (2) a value public on chain
			expect(place(holed, "device")).toEqual(expect.arrayContaining(["발급자 비밀", "패스 비밀"]));
			expect(place(holed, "public")).toContain("시즌");
			// (3) where the run differs from the promise, and what it means
			expect(holed.diffs.map((d) => d.name).sort()).toEqual(["생년", "패스 비밀"]);
			for (const d of holed.diffs) {
				expect(d.step).toBe("시즌 입장");
				expect(d.meaning).toContain("두 번 이상 읽음");
				expect(d.next).toContain("Read a secret witness once");
			}
			// (4) the fixed version has no difference, and the untested line is still there
			expect(fixed.diffs).toEqual([]);
			const html = planMap.render(spec, [holed, fixed]);
			expect(html).toContain("시험 범위에서 약속과 다른 값 없음");
			expect(html).toContain("안전 증명 아님");
		},
		120_000,
	);
});
