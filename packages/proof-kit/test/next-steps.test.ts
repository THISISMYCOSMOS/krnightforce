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

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { type Answer, attack, loadCompiled, loadSpec } from "../src/index.js";

/**
 * Completion criterion X2: every result the engine reports gets a plain meaning and a next
 * action. The plugin's next-steps script sorts a report into rows; here every compiled
 * fixture, bench scenario and design-guide example is attacked and no item may be left
 * without a row. The rows and the skill's reference table must list the same ids.
 */
type Item = { row: string | null; circuit: string | null; input: string | null; reason?: string };
type Guide = Record<string, { meaning: string; next: string }>;
// A plain JavaScript module shipped with the plugin, loaded by URL so TypeScript does not resolve it.
const nextSteps = (await import(
	new URL("../../../plugins/proof-kit/scripts/next-steps.mjs", import.meta.url).href
)) as { GUIDE: Guide; classify: (r: unknown) => Item[]; describe: (i: Item) => string };
const { GUIDE, describe: describeItem } = nextSteps;
const classifyReport = nextSteps.classify;

const managed = fileURLToPath(new URL("./fixtures/managed/", import.meta.url));
const scenarios = fileURLToPath(new URL("../../../bench/scenarios/", import.meta.url));
const reference = fileURLToPath(
	new URL(
		"../../../plugins/proof-kit/skills/proof-attack/references/next-steps.md",
		import.meta.url,
	),
);

const seen = new Map<string, number>();

describe("next-steps guide", () => {
	it("the script and the skill reference list the same rows", () => {
		const md = readFileSync(reference, "utf8");
		const inTable = [...md.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1]);
		expect(inTable.sort()).toEqual(Object.keys(GUIDE).sort());
	});

	it("every row has a meaning and a next action", () => {
		for (const [id, g] of Object.entries(
			GUIDE as Record<string, { meaning: string; next: string }>,
		)) {
			expect(g.meaning.length, id).toBeGreaterThan(20);
			expect(g.next.length, id).toBeGreaterThan(5);
		}
	});

	it("keeps the engine's kind: a hash-derived PARTIAL stays a property leak with its own fix", () => {
		const finding = (kind: string, derived: string) => ({
			kind,
			where: "value",
			attack: "A1",
			onChain: true,
			failure: true,
			derived,
			disclosure: null,
			evidence: {},
		});
		const rows = classifyReport({
			units: [
				{
					circuit: "c",
					status: "tested",
					inputs: [
						{ input: "witness:a", status: "tested", findings: [finding("PARTIAL", "hash")] },
						{ input: "witness:b", status: "tested", findings: [finding("RECOVERABLE", "hash")] },
						{ input: "witness:c", status: "tested", findings: [finding("EXPOSED", "direct")] },
						{ input: "witness:d", status: "tested", findings: [finding("PARTIAL", "direct")] },
						{ input: "witness:e", status: "tested", findings: [finding("RECOVERABLE", "direct")] },
					],
				},
			],
		}).map((i) => i.row);
		expect(rows).toEqual([
			"fail-partial-hash",
			"fail-recoverable",
			"fail-exposed",
			"fail-partial",
			"fail-recoverable-direct",
		]);
		// A direct recovery can be an intended disclosure; only a hash recovery cannot.
		expect(GUIDE["fail-recoverable-direct"].next).toContain("mayReveal");
		// A spec entry cannot clear a hash-derived failure, so the guide must not offer one alone.
		expect(GUIDE["fail-partial-hash"].next).toContain("does not clear");
	});

	it("an item with no row is still listed, never dropped", () => {
		const items = classifyReport({
			units: [{ circuit: "c", status: "untestable", reason: "something new", inputs: [] }],
		});
		expect(items).toHaveLength(1);
		expect(items[0].row).toBeNull();
		expect(describeItem(items[0])).toContain("[no guide row]");
	});
});

function targets(): { name: string; dir: string; spec: string | null }[] {
	const out: { name: string; dir: string; spec: string | null }[] = [];
	// Compiled by `npm run fixtures` (CI does it first); without them only the table tests run.
	if (!existsSync(managed)) return out;
	for (const d of readdirSync(managed, { withFileTypes: true })) {
		if (!d.isDirectory() || d.name === "scenarios" || d.name === "examples") continue;
		out.push({ name: d.name, dir: join(managed, d.name), spec: null });
	}
	for (const name of readdirSync(scenarios, { withFileTypes: true }).filter((d) =>
		d.isDirectory(),
	)) {
		const answer = JSON.parse(
			readFileSync(join(scenarios, name.name, "answer.json"), "utf8"),
		) as Answer;
		for (const c of answer.contracts)
			out.push({
				name: `scenarios/${name.name} ${c.variant}`,
				dir: join(managed, "scenarios", `${name.name}__${c.variant}`),
				spec: answer.spec ? join(scenarios, name.name, answer.spec) : null,
			});
	}
	const examples = join(managed, "examples");
	if (existsSync(examples))
		for (const d of readdirSync(examples))
			out.push({ name: `examples/${d}`, dir: join(examples, d), spec: null });
	return out;
}

describe("X2: every reported item has a guide row", () => {
	const all = targets();
	if (all.length === 0) it.skip("needs compiled fixtures (npm run fixtures)", () => {});
	for (const t of all) {
		it(t.name, async () => {
			const r = await attack(await loadCompiled(t.dir), { spec: t.spec ? loadSpec(t.spec) : null });
			const items = classifyReport(JSON.parse(JSON.stringify(r)));
			for (const i of items) seen.set(i.row ?? "(none)", (seen.get(i.row ?? "(none)") ?? 0) + 1);
			const missing = items.filter((i) => i.row === null);
			expect(missing, "items with no guide row").toEqual([]);
		}, 120_000);
	}
	afterAll(() => {
		// Which rows the corpus exercised, for the X2 record.
		console.log(
			`next-steps rows seen: ${[...seen]
				.map(([k, v]) => `${k} ${v}`)
				.sort()
				.join(", ")}`,
		);
	});
});
