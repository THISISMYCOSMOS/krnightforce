// node --test bench/tools/blind-s2-s10/match-holes.test.mjs
// Fixtures: the public answer keys bench/blind/*/holes.md (adversarial review M6, M11).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { classify, failureRows, hasWord, parseHoles } from "./match-holes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const blind = join(here, "..", "..", "blind");
const read = (p) => readFileSync(join(blind, p, "holes.md"), "utf8");
const row = (circuit, input, kind, where = "value", attack = "A1", derived = "direct") => {
	const report = { units: [{ circuit, inputs: [{ input, type: "Uint", findings: [{ kind, where, attack, derived, failure: true, location: "op 0", detail: "" }] }] }] };
	return failureRows(report)[0];
};

test("whole-word names: short names do not match inside other words", () => {
	assert.equal(hasWord("the paid amount and identity", "id"), false);
	assert.equal(hasWord("uses `id` as key", "id"), true);
	assert.equal(hasWord("witness:salary,", "salary"), true);
	assert.equal(hasWord("salaryBand", "salary"), false);
});

test("lounge-tier: one failure that two entries name is ambiguous, not a match to both (M6)", () => {
	const holes = parseHoles(read("lounge-tier"), ["enterLounge", "publishStatement"]);
	assert.deepEqual(holes.map((h) => [h.id, h.circuits]), [["H1", ["enterLounge"]], ["H2", ["enterLounge"]], ["H3", ["enterLounge"]]]);
	const cats = { H1: { category: "A5", expressible: true }, H2: { category: "A3", expressible: false }, H3: { category: "X", expressible: false } };
	const r = classify(row("enterLounge", "witness:memberPoints", "PARTIAL", "path", "A5"), holes, cats, []);
	assert.equal(r.cls, "애매");
	assert.deepEqual(r.holes, ["H1", "H3"]);
});

test("salary-band: single entry on the circuit with a corresponding kind matches", () => {
	const holes = parseHoles(read("salary-band"), ["issueSalary", "applyWithBand", "postJob"]);
	assert.deepEqual(holes.map((h) => h.id), ["H1", "H2", "H3"]);
	const cats = { H1: { category: "A2", expressible: true }, H2: { category: "A3", expressible: false }, H3: { category: "A1", expressible: true } };
	const hit = classify(row("issueSalary", "arg:amount", "RECOVERABLE", "value", "A2", "hash"), holes, cats, []);
	assert.equal(hit.cls, "일치");
	assert.deepEqual(hit.holes, ["H1"]);
	// witness:salary is named by H2 and H3 on applyWithBand: ambiguous (rule 3)
	assert.equal(classify(row("applyWithBand", "witness:salary", "EXPOSED"), holes, cats, []).cls, "애매");
	// a circuit no entry names: mismatch
	assert.equal(classify(row("postJob", "arg:lo", "EXPOSED"), holes, cats, []).cls, "불일치");
});

test("rule 1: kind that does not correspond to the category is ambiguous", () => {
	const holes = parseHoles(read("salary-band"), ["issueSalary", "applyWithBand", "postJob"]);
	const cats = { H1: { category: "A2", expressible: true } };
	const r = classify(row("issueSalary", "arg:amount", "PARTIAL", "path", "A5"), holes, cats, []);
	assert.equal(r.cls, "애매");
});

test("rule 2: a failure also in the fixed version is ambiguous", () => {
	const holes = parseHoles(read("salary-band"), ["issueSalary", "applyWithBand", "postJob"]);
	const cats = { H1: { category: "A2", expressible: true } };
	const f = row("issueSalary", "arg:amount", "RECOVERABLE", "value", "A2", "hash");
	assert.equal(classify(f, holes, cats, [f]).cls, "애매");
});

test("rule 5: unreadable answer key is ambiguous", () => {
	assert.equal(classify(row("c", "witness:x", "EXPOSED"), [], {}, []).cls, "애매");
	const holes = parseHoles("## H1 something\nno field here\n", ["c", "d"]);
	assert.equal(holes[0].circuits, null);
	assert.equal(classify(row("d", "witness:x", "EXPOSED"), holes, {}, []).cls, "애매");
});

test("entries split at same-level headings, keep sub-headings, read a field on the next line", () => {
	const md = "# Holes\n## H1 — leak\n### Circuit\n`placeBid`\n### What leaks\nbidAmount goes out\n## H2 — other\n- **Circuit:** `claim`\nuses salt\n## Fix summary\nplaceBid fixed\n";
	const holes = parseHoles(md, ["placeBid", "claim"]);
	assert.deepEqual(holes.map((h) => [h.id, h.circuits]), [["H1", ["placeBid"]], ["H2", ["claim"]]]);
	assert.ok(hasWord(holes[0].text, "bidAmount"));
	assert.ok(!holes[1].text.includes("Fix summary"));
});

test("all four public answer keys split into entries with circuits", () => {
	const circuits = {
		"hidden-raffle": null,
		"whistleblower-inbox": null,
	};
	for (const p of Object.keys(circuits)) {
		const md = read(p);
		const ids = [...md.matchAll(/^##\s*(H\d+)/gm)].map((m) => m[1]);
		const known = [...new Set([...md.matchAll(/`([a-zA-Z_]\w*)`/g)].map((m) => m[1]))];
		const holes = parseHoles(md, known);
		assert.deepEqual(holes.map((h) => h.id), ids, p);
		for (const h of holes) assert.ok(h.circuits === null || h.circuits.length > 0, `${p} ${h.id}`);
	}
});
