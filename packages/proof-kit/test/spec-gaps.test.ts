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

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
	type PrivacySpec,
	type Report,
	attack,
	covers,
	loadCompiled,
	loadSpec,
} from "../src/index.js";
import { parseFact } from "../src/spec.js";

/**
 * Gaps found by the S0 measurement of 2026-12-07 (engine d167994):
 * - J1: a `mayReveal` fact allowed every PARTIAL finding on its input, whatever it said.
 * - J3: an id made public by an earlier call the spec allows failed again in every later
 *   call that looks it up; a Merkle path witness without a leaf argument left the circuit
 *   unrunnable (its base run failed).
 */
const fixture = (name: string) =>
	fileURLToPath(new URL(`./fixtures/managed/${name}`, import.meta.url));

const dir = mkdtempSync(join(tmpdir(), "spec-gaps-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
function spec(s: PrivacySpec) {
	const p = join(dir, `spec-${n++}.json`);
	writeFileSync(p, JSON.stringify(s));
	return loadSpec(p);
}

function failures(r: Report) {
	return r.units.flatMap((u) =>
		(u.inputs ?? []).flatMap((i) =>
			i.findings.filter((f) => f.failure).map((f) => `${u.circuit} ${i.input} ${f.kind}`),
		),
	);
}

describe("parseFact", () => {
	it("reads one comparison or a range with the input's name", () => {
		const lt = parseFact("homeZone < 100", "witness:homeZone");
		expect(lt?.(99n)).toBe(true);
		expect(lt?.(100n)).toBe(false);
		expect(parseFact("18 <= age", "witness:cred.age")?.(18n)).toBe(true);
		const range = parseFact("1 <= n <= 3", "arg:n");
		expect([0n, 1n, 3n, 4n].map((v) => range?.(v))).toEqual([false, true, true, false]);
	});

	it("gives null for a sentence or another name", () => {
		expect(parseFact("over 18", "witness:age")).toBeNull();
		expect(parseFact("score < 10", "witness:age")).toBeNull();
		expect(parseFact(undefined, "witness:age")).toBeNull();
	});
});

describe("J1: a fact allows only what it says", () => {
	const s: PrivacySpec = {
		mayReveal: [{ circuit: "c", input: "witness:z", kind: "fact", fact: "z < 50" }],
	};
	const partial = { kind: "PARTIAL", where: "path" };
	it("covers an observation that follows the fact, not one that splits a side of it", () => {
		const follows = [
			{ v: 1n, k: "a" },
			{ v: 49n, k: "a" },
			{ v: 50n, k: "b" },
		];
		const splits = [...follows, { v: 2n, k: "b" }];
		expect(covers(s, "c", "witness:z", partial, follows)).toBe(true);
		expect(covers(s, "c", "witness:z", partial, splits)).toBe(false);
		const sentence: PrivacySpec = {
			mayReveal: [{ circuit: "c", input: "witness:z", kind: "fact", fact: "a valid zone" }],
		};
		expect(covers(sentence, "c", "witness:z", partial, follows)).toBe(false);
	});

	it("reads a Boolean sample as 0 or 1, and allows nothing for samples it cannot compare (review #12)", () => {
		const flag: PrivacySpec = {
			mayReveal: [{ circuit: "c", input: "witness:flag", kind: "fact", fact: "flag == 1" }],
		};
		// The observation follows the flag: exactly what "flag == 1" says.
		const follows = [
			{ v: true, k: "a" },
			{ v: false, k: "b" },
		];
		expect(covers(flag, "c", "witness:flag", partial, follows)).toBe(true);
		// Two true samples that look different: more than the fact.
		expect(covers(flag, "c", "witness:flag", partial, [...follows, { v: true, k: "c" }])).toBe(
			false,
		);
		// Bytes cannot be compared with "z < 50": the fact is not taken as written.
		const bytes = [
			{ v: new Uint8Array([1]), k: "a" },
			{ v: new Uint8Array([2]), k: "b" },
		];
		expect(covers(s, "c", "witness:z", partial, bytes)).toBe(false);
	});

	it("fails which half of the zones moves a counter when the fact only says zone < 100", async () => {
		const c = await loadCompiled(fixture("fact_zone"));
		const loose = spec({
			mayReveal: [{ circuit: "enter", input: "witness:zone", kind: "fact", fact: "zone < 100" }],
		});
		expect(failures(await attack(c, { spec: loose }))).toEqual(["enter witness:zone PARTIAL"]);
		const exact = spec({
			mayReveal: [{ circuit: "enter", input: "witness:zone", kind: "fact", fact: "zone < 50" }],
		});
		expect(failures(await attack(c, { spec: exact }))).toEqual([]);
	}, 120_000);

	it("allows nothing with a fact it cannot read, and lists it as unchecked", async () => {
		const c = await loadCompiled(fixture("fact_zone"));
		const r = await attack(c, {
			spec: spec({
				mayReveal: [
					{ circuit: "enter", input: "witness:zone", kind: "fact", fact: "a valid zone" },
				],
			}),
		});
		expect(r.uncheckedSpec).toContain('mayReveal fact: enter witness:zone "a valid zone"');
		expect(failures(r)).toEqual(["enter witness:zone PARTIAL"]);
		const f = r.units
			.find((u) => u.circuit === "enter")
			?.inputs.flatMap((i) => i.findings)
			.find((x) => x.failure);
		expect(f?.detail).toContain('"a valid zone" cannot be checked by this engine');
	}, 120_000);
});

describe("J3: values public before the call", () => {
	it("does not fail an id looked up again after an earlier call the spec allows revealed it", async () => {
		const c = await loadCompiled(fixture("public_key_arg"));
		const allowed = spec({
			mayReveal: [{ circuit: "open", input: "arg:id", kind: "value" }],
		});
		const r = await attack(c, { spec: allowed });
		expect(failures(r)).toEqual([]);
		const use = r.units.find((u) => u.circuit === "use")?.inputs.find((i) => i.input === "arg:id");
		expect(use?.findings.some((f) => f.kind === "EXPOSED" && f.disclosure === "spec")).toBe(true);
		// Without that entry the id is not public, and both calls fail as before.
		const none = await attack(c, { spec: spec({}) });
		expect(failures(none).filter((f) => f.startsWith("use "))).toHaveLength(2);
	}, 120_000);

	it("runs a circuit whose Merkle path witness takes no leaf, and finds the path not tied to the caller", async () => {
		const fixed = await attack(await loadCompiled(fixture("free_path_fixed")), { spec: spec({}) });
		expect(fixed.units.find((u) => u.circuit === "claim")?.status).toBe("tested");
		expect(failures(fixed)).toEqual([]);
		const holed = await attack(await loadCompiled(fixture("free_path_holed")), { spec: spec({}) });
		expect(failures(holed)).toEqual(["claim witness:memberPath UNBOUND"]);
	}, 120_000);

	it("does not take a rejection by a check of another witness as the path being tied", async () => {
		const holed = await attack(await loadCompiled(fixture("free_path_extra_check")), {
			spec: spec({}),
		});
		expect(failures(holed)).toEqual(["claim witness:memberPath UNBOUND"]);
		const fixed = await attack(await loadCompiled(fixture("free_path_extra_check_fixed")), {
			spec: spec({}),
		});
		expect(failures(fixed)).toEqual([]);
	}, 120_000);
});
