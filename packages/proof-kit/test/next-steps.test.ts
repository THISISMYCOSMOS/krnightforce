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

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Completion criterion X2: every result the engine reports gets a plain meaning and a next
 * action. The plugin's next-steps script sorts a report into rows. Here the rows are checked
 * against the skill's reference table and against hand-made findings; bench.test.ts checks
 * that no item of a real bench report is left without a row (no second attack run here).
 */
type Item = { row: string | null; circuit: string | null; input: string | null; reason?: string };
type Guide = Record<string, { meaning: string; next: string }>;
// A plain JavaScript module shipped with the plugin, loaded by URL so TypeScript does not resolve it.
const nextSteps = (await import(
	new URL("../../../plugins/proof-kit/scripts/next-steps.mjs", import.meta.url).href
)) as {
	GUIDE: Guide;
	classify: (r: unknown) => Item[];
	describe: (i: Item) => string;
	guideText: (r: unknown, o?: { hook?: boolean }) => string;
};
const { GUIDE, describe: describeItem } = nextSteps;
const classifyReport = nextSteps.classify;

const reference = fileURLToPath(
	new URL(
		"../../../plugins/proof-kit/skills/proof-attack/references/next-steps.md",
		import.meta.url,
	),
);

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
			spec: "privacy-spec.json",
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

	it("shows the engine's reason for an untestable item", () => {
		const items = classifyReport({
			spec: "privacy-spec.json",
			units: [
				{ circuit: "claim", status: "untestable", reason: "base run failed: no bid", inputs: [] },
			],
		});
		expect(items[0].row).toBe("untestable-circuit");
		expect(describeItem(items[0])).toContain("Reason: base run failed: no bid");
	});

	it("never calls a T2-only input bound: the split-read test found it unbound", () => {
		expect(GUIDE["note-t2-only"].next).not.toMatch(/Nothing|bound by/);
		expect(GUIDE["note-t2-only"].next).toContain("Fix the split-read failure");
	});

	it("says first when the run used no spec", () => {
		const text = nextSteps.guideText({ spec: null, units: [] }, { hook: true });
		expect(text.split("\n")[0]).toContain("[no-spec]");
	});

	it("puts the spec's words next to what the engine saw for an allowed disclosure", () => {
		const dir = mkdtempSync(join(tmpdir(), "next-steps-"));
		const spec = join(dir, "privacy-spec.json");
		writeFileSync(
			spec,
			JSON.stringify({
				mayReveal: [
					{ circuit: "join", input: "witness:age", kind: "fact", fact: "age >= 18", why: "entry" },
				],
			}),
		);
		const report = {
			spec,
			units: [
				{
					circuit: "join",
					status: "tested",
					inputs: [
						{
							input: "witness:age",
							status: "tested",
							findings: [
								{
									kind: "PARTIAL",
									where: "value",
									location: "op 2",
									attack: "A1",
									onChain: true,
									failure: false,
									derived: "direct",
									disclosure: "spec",
									detail: "values 17 and 40 differ",
									evidence: {},
								},
							],
						},
					],
				},
			],
		};
		const text = nextSteps.guideText(report, { hook: true });
		expect(text).not.toContain("[no-spec]");
		expect(text).toContain("[public-spec] join · witness:age");
		expect(text).toContain('Spec says: fact "age >= 18" (why: entry)');
		expect(text).toContain("Engine saw: PARTIAL at value (op 2): values 17 and 40 differ");
	});

	it("reads a fixed tag as a linking clue only where the spec says actions must not be linked", () => {
		const tag = (circuit: string) => ({
			circuit,
			status: "tested",
			inputs: [
				{
					input: "witness:memberSecret",
					status: "tested",
					findings: [
						{
							kind: "TAG",
							where: "value",
							attack: "A1",
							onChain: true,
							failure: false,
							derived: "hash",
							disclosure: "declared",
							detail: "same input, same tag",
							evidence: {},
						},
					],
				},
			],
		});
		const dir = mkdtempSync(join(tmpdir(), "next-steps-"));
		const spec = join(dir, "privacy-spec.json");
		writeFileSync(spec, JSON.stringify({ unlinkable: [{ actions: ["vote"], why: "ballots" }] }));
		const linked = classifyReport({ spec, units: [tag("vote"), tag("adminSet")] });
		const clues = linked.filter((i) => i.row === "link-clue");
		expect(clues).toHaveLength(1);
		expect(clues[0].circuit).toBe("vote");
		expect(nextSteps.guideText({ spec, units: [tag("vote")] }, { hook: true })).toContain(
			"[link-clue] vote",
		);
		// A tag not tried for recovery (entropy assumed from the name) still links calls.
		const assumed = tag("vote");
		assumed.inputs[0].findings[0].evidence = { entropyAssumed: true } as never;
		expect(classifyReport({ spec, units: [assumed] }).some((i) => i.row === "link-clue")).toBe(
			true,
		);
		const plain = classifyReport({ spec: "privacy-spec.json", units: [tag("vote")] });
		expect(plain.some((i) => i.row === "link-clue")).toBe(false);
		expect(plain.some((i) => i.row === "public-declared")).toBe(true);
	});

	it("prints two findings that read the same once, with the count", () => {
		// The same hidden input recovered at two places of one circuit gave the same item twice.
		const finding = (location: string) => ({
			kind: "RECOVERABLE",
			where: "value",
			location,
			attack: "A2",
			onChain: true,
			failure: true,
			derived: "hash",
			disclosure: null,
			detail: "recovered",
			evidence: {},
		});
		const report = {
			spec: "privacy-spec.json",
			units: [
				{
					circuit: "register",
					status: "tested",
					inputs: [
						{
							input: "witness:plate",
							status: "tested",
							findings: [finding("op 3"), finding("op 9")],
						},
					],
				},
			],
		};
		const text = nextSteps.guideText(report, { hook: true });
		expect(text.match(/\[fail-recoverable\]/g)).toHaveLength(1);
		expect(text).toContain("- [fail-recoverable] register · witness:plate (2 findings)\n  Means:");
	});

	it("shows the Stop hook a value shared with a verifier that has nothing to check against (review #7)", () => {
		const report = {
			spec: "privacy-spec.json",
			units: [],
			verifierChecks: [
				{ input: "witness:age", shareWith: "pharmacy", status: "missing", circuits: [] },
			],
		};
		const text = nextSteps.guideText(report, { hook: true });
		expect(text).toContain("- [verifier-missing] witness:age");
		expect(text).toContain("pharmacy");
		// A verifier that has its commitment on chain is not a hook item.
		const ok = { ...report, verifierChecks: [{ ...report.verifierChecks[0], status: "ok" }] };
		expect(nextSteps.guideText(ok, { hook: true })).toBe("");
	});

	it("says when a circuit took no hidden input, and leaves it out of the hook", () => {
		const report = {
			spec: "privacy-spec.json",
			units: [
				{ circuit: "<constructor>", status: "tested", inputs: [] },
				{ circuit: "close", status: "tested", inputs: [] },
			],
		};
		const rows = classifyReport(report).map((i) => `${i.row} ${i.circuit}`);
		expect(rows).toEqual(["note-no-hidden close"]);
		expect(nextSteps.guideText(report, { hook: true })).toBe("");
	});

	it("never describes a path-only permission as revealing the value", () => {
		const dir = mkdtempSync(join(tmpdir(), "next-steps-"));
		const spec = join(dir, "privacy-spec.json");
		writeFileSync(
			spec,
			JSON.stringify({ mayReveal: [{ circuit: "vote", input: "witness:choice", kind: "path" }] }),
		);
		const items = classifyReport({
			spec,
			units: [
				{
					circuit: "vote",
					status: "tested",
					inputs: [
						{
							input: "witness:choice",
							status: "tested",
							findings: [
								{
									kind: "PARTIAL",
									where: "path",
									onChain: true,
									failure: false,
									derived: "direct",
									disclosure: "spec",
									detail: "counter differs",
									evidence: {},
								},
							],
						},
					],
				},
			],
		}) as (Item & { says?: string })[];
		const says = items.find((i) => i.row === "public-spec")?.says ?? "";
		expect(says).toContain("which ledger cell or branch it selects");
		expect(says).not.toContain("the value itself");
	});

	it("lists a hidden input no circuit read as untested, unless the contract does not declare it", () => {
		// Codex review C2: a witness read only in a branch the base run does not take is never
		// attacked. Without this row the run reads as a pass.
		const dir = mkdtempSync(join(tmpdir(), "next-steps-unread-"));
		const spec = join(dir, "privacy-spec.json");
		writeFileSync(spec, JSON.stringify({ hidden: [{ input: "witness:pin" }] }));
		const build = (witnesses: string[]) => {
			const b = mkdtempSync(join(tmpdir(), "next-steps-build-"));
			mkdirSync(join(b, "compiler"));
			writeFileSync(
				join(b, "compiler", "contract-info.json"),
				JSON.stringify({ witnesses: witnesses.map((name) => ({ name })), circuits: [] }),
			);
			return b;
		};
		const report = (contract?: string) => ({
			spec,
			contract,
			units: [
				{
					circuit: "run",
					status: "tested",
					inputs: [{ input: "witness:flag", status: "tested", findings: [] }],
				},
			],
		});
		const rows = (r: unknown) => classifyReport(r).map((i) => `${i.row} ${i.input}`);
		expect(rows(report(build(["flag", "pin"])))).toContain("untestable-unread witness:pin");
		// The build cannot be read: still not a pass.
		expect(rows(report())).toContain("untestable-unread witness:pin");
		// The contract no longer declares it: plan and code drifted, which the map shows apart.
		expect(rows(report(build(["flag"])))).not.toContain("untestable-unread witness:pin");
		expect(nextSteps.guideText(report(), { hook: true })).toContain(
			"[untestable-unread] witness:pin",
		);
	});

	it("lists a ledger Merkle path as untested with its own reason, not as unread", () => {
		const dir = mkdtempSync(join(tmpdir(), "next-steps-path-"));
		const spec = join(dir, "privacy-spec.json");
		writeFileSync(spec, JSON.stringify({ hidden: [{ input: "witness:cred_path" }] }));
		const b = mkdtempSync(join(tmpdir(), "next-steps-build-"));
		mkdirSync(join(b, "compiler"));
		writeFileSync(
			join(b, "compiler", "contract-info.json"),
			JSON.stringify({
				witnesses: [
					{ name: "secret" },
					{
						name: "cred_path",
						arguments: [{ name: "leaf" }],
						"result type": { "type-name": "Struct", name: "MerkleTreePath" },
					},
				],
				circuits: [],
			}),
		);
		const units = [
			{
				circuit: "show",
				status: "tested",
				inputs: [{ input: "witness:secret", status: "tested", findings: [] }],
			},
		];
		const rows = (r: unknown) => classifyReport(r).map((i) => `${i.row} ${i.input}`);
		expect(rows({ spec, contract: b, units })).toContain("note-ledger-path witness:cred_path");
		expect(rows({ spec, contract: b, units })).not.toContain("untestable-unread witness:cred_path");
		// From the report's setup line alone (build moved or unreadable).
		const setup = { witnesses: ["cred_path = path of its leaf in the ledger's Merkle tree"] };
		expect(rows({ spec, units, setup })).toContain("note-ledger-path witness:cred_path");
		expect(nextSteps.guideText({ spec, units, setup }, { hook: true })).toContain(
			"[note-ledger-path] witness:cred_path",
		);
	});

	it("shows the Stop hook a tag that was not tried or not made by a hash", () => {
		// Codex review C4 and C6: neither is a failure, and neither is shown hidden.
		const tag = (derived: string, evidence: Record<string, unknown>) => ({
			spec: "privacy-spec.json",
			units: [
				{
					circuit: "register",
					status: "tested",
					inputs: [
						{
							input: "witness:secret",
							status: "tested",
							findings: [
								{
									kind: "TAG",
									where: "value",
									attack: "A1",
									onChain: true,
									failure: false,
									derived,
									disclosure: null,
									detail: "one-to-one function",
									evidence,
								},
							],
						},
					],
				},
			],
		});
		const direct = nextSteps.guideText(tag("direct", {}), { hook: true });
		expect(direct).toContain("[note-tag-direct] register · witness:secret");
		const assumed = nextSteps.guideText(tag("hash", { entropyAssumed: true }), { hook: true });
		expect(assumed).toContain("[note-assumed-entropy] register · witness:secret");
		// A tag made by a hash of a value the user called secret stays out of the hook.
		expect(nextSteps.guideText(tag("hash", {}), { hook: true })).toBe("");
	});

	it("says a spec range the engine could not use is untested, and shows the Stop hook", () => {
		// Codex review C3: a Field named tier with range 0..100 is taken as a high-entropy secret
		// from its name, so its hash on chain reads as not recoverable.
		const dir = mkdtempSync(join(tmpdir(), "next-steps-range-"));
		const specFile = (hidden: unknown) => {
			const f = join(dir, `spec-${Math.random()}.json`);
			writeFileSync(f, JSON.stringify({ hidden }));
			return f;
		};
		const ranged = specFile([{ input: "witness:tier", range: "0..100" }]);
		const report = (spec: string, entropy: string) => ({
			spec,
			units: [
				{
					circuit: "register",
					status: "tested",
					inputs: [
						{
							input: "witness:tier",
							type: "Field",
							entropy,
							status: "tested",
							findings: [
								{
									kind: "TAG",
									where: "value",
									attack: "A1",
									onChain: true,
									failure: false,
									derived: "hash",
									disclosure: null,
									detail: "one-to-one function of a high-entropy value: not recoverable",
									evidence: { tried: 12000 },
								},
							],
						},
					],
				},
			],
		});
		expect(nextSteps.guideText(report(ranged, "secret"), { hook: true })).toContain(
			"[untestable-range] register · witness:tier",
		);
		// The engine tried the range (a guessable value), or the spec gave no range: not flagged.
		expect(nextSteps.guideText(report(ranged, "guessable"), { hook: true })).toBe("");
		const plain = specFile([{ input: "witness:tier" }]);
		expect(nextSteps.guideText(report(plain, "secret"), { hook: true })).toBe("");
	});

	it("every row has Korean text for the plan map", () => {
		for (const [id, g] of Object.entries(
			GUIDE as Record<string, { ko?: { meaning: string; next: string } }>,
		)) {
			expect(g.ko?.meaning, id).toBeTruthy();
			expect(g.ko?.next, id).toBeTruthy();
		}
	});

	it("an item with no row is still listed, never dropped", () => {
		const items = classifyReport({
			spec: "privacy-spec.json",
			units: [{ circuit: "c", status: "untestable", reason: "something new", inputs: [] }],
		});
		expect(items).toHaveLength(1);
		expect(items[0].row).toBeNull();
		expect(describeItem(items[0])).toContain("[no guide row]");
	});
});
