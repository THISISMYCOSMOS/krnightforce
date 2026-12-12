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
import { affineFit, hashedWith } from "../src/attack.js";
import { valueForms } from "../src/harness.js";
import { type PrivacySpec, type Report, attack, loadCompiled, loadSpec } from "../src/index.js";
import { entropyAssumed, entropyOf, masks } from "../src/values.js";

/**
 * Engine gaps from the Codex review of 2026-12-11 (C1–C6) and the S2–S10 misses:
 * - C2: a witness read only on a branch the base run did not take was never attacked.
 * - C3: a spec range was ignored for a value whose name said "high-entropy".
 * - C4: a value assumed high-entropy from its name was never tried, yet reported tested.
 * - C6: plain arithmetic on a secret (`secret + 123`) read as an unrecoverable tag.
 * - C1: arithmetic after a hash (`hash(pin) + 1`) read as a direct disclosure.
 * - C5: an unknown circuit name attacked nothing and exited 0.
 * - R4 (in part): a value assumed high-entropy hid the guessable value hashed with it.
 * - R4: a named secret that enters a hash only through a public value (its roster leaf) hid it.
 * - Re-measurement: a Merkle root checked against a tree differed between runs only because the
 *   setup built a different tree, and a secret the call checks against a registered key (so
 *   none of its other values run) did not count as hiding what it is hashed with.
 *   The leaf counts as public when it is on chain or an earlier call's argument the spec lets it reveal.
 */
const fixture = (name: string) =>
	fileURLToPath(new URL(`./fixtures/managed/${name}`, import.meta.url));

const dir = mkdtempSync(join(tmpdir(), "engine-gaps-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
function spec(s: PrivacySpec) {
	const p = join(dir, `spec-${n++}.json`);
	writeFileSync(p, JSON.stringify(s));
	return loadSpec(p);
}

function failures(r: Report, circuit?: string) {
	return r.units
		.filter((u) => circuit === undefined || u.circuit === circuit)
		.flatMap((u) =>
			(u.inputs ?? []).flatMap((i) =>
				i.findings.filter((f) => f.failure).map((f) => `${u.circuit} ${i.input} ${f.kind}`),
			),
		);
}

function input(r: Report, circuit: string, id: string) {
	return r.units.find((u) => u.circuit === circuit)?.inputs.find((i) => i.input === id);
}

describe("C2: a witness read only on another branch", () => {
	it("is attacked from a run that took that branch", async () => {
		const c = await loadCompiled(fixture("gap_branch"));
		expect(c.mayRead?.run).toEqual(["flag", "pin"]);
		const r = await attack(c, {
			spec: spec({
				hidden: [{ input: "witness:pin" }],
				mayReveal: [
					{ circuit: "run", input: "witness:flag", kind: "value" },
					{ circuit: "run", input: "witness:flag", kind: "path" },
				],
			}),
		});
		expect(failures(r)).toEqual(["run witness:pin EXPOSED"]);
		const pin = input(r, "run", "witness:pin");
		expect(pin?.status).toBe("tested");
		expect(pin?.reason).toMatch(
			/read only on another branch: attacked from a run with flag = false/,
		);
	});

	it("is untestable, not skipped, when no run reaches the branch", async () => {
		const r = await attack(await loadCompiled(fixture("gap_branch_never")), {
			spec: spec({ hidden: [{ input: "witness:pin" }] }),
		});
		const pin = input(r, "run", "witness:pin");
		expect(pin?.status).toBe("untestable");
		expect(pin?.reason).toMatch(/not read in any run/);
		expect(r.summary.untestable).toBe(1);
	});
});

describe("C3: the spec range decides the values of a numeric input", () => {
	it("recovers a hashed Field inside its range whatever its name says", async () => {
		const r = await attack(await loadCompiled(fixture("gap_range_field")), {
			spec: spec({ hidden: [{ input: "witness:tier", range: "0..100" }] }),
		});
		expect(failures(r)).toEqual(["register witness:tier RECOVERABLE"]);
		const f = input(r, "register", "witness:tier")?.findings[0];
		expect(f?.evidence.guessableStandIn).toBeUndefined();
		expect(input(r, "register", "witness:tier")?.entropy).toBe("enumerable");
	});

	it("names do not override a range", () => {
		const leaf = {
			path: [],
			type: { kind: "field" as const },
			range: [0n, 100n] as [bigint, bigint],
		};
		expect(entropyOf(leaf, "secret")).toBe("enumerable");
		expect(masks(leaf, "secret")).toBe(false);
	});
});

describe("C4: a value assumed high-entropy is tried with a guessable stand-in", () => {
	it("fails an unsalted hash of it, and passes a commitment with a named nonce", async () => {
		const r = await attack(await loadCompiled(fixture("gap_assumed")), {
			spec: spec({ hidden: [{ input: "witness:plate" }, { input: "witness:plateNonce" }] }),
		});
		expect(failures(r, "register")).toEqual(["register witness:plate RECOVERABLE"]);
		const f = input(r, "register", "witness:plate")?.findings[0];
		expect(f?.evidence.guessableStandIn).toBe('"0042"');
		expect(f?.evidence.tried).toBeGreaterThan(0);
		expect(failures(r, "registerCommitted")).toEqual([]);
	});

	it("does not fail a stand-in recovery of a value the spec lets go public", async () => {
		const r = await attack(await loadCompiled(fixture("gap_assumed")), {
			spec: spec({
				hidden: [{ input: "witness:plateNonce" }],
				mayReveal: [{ circuit: "register", input: "witness:plate", kind: "value" }],
			}),
			circuits: ["register"],
		});
		expect(failures(r)).toEqual([]);
	});

	it("tells named secrets, hash outputs and public keys from assumed values", () => {
		const b = { path: [], type: { kind: "bytes" as const, length: 32 } };
		expect(entropyAssumed(b, "plate")).toBe(true);
		expect(entropyAssumed(b, "ownerSecret")).toBe(false);
		expect(entropyAssumed(b, "leaf")).toBe(false);
		expect(entropyAssumed(b, "ownerPk")).toBe(false);
		expect(masks(b, "salt")).toBe(true);
		expect(masks(b, "plate")).toBe(false);
		expect(masks(b, "leaf")).toBe(false);
		expect(masks(b, "publicKey")).toBe(false);
	});
});

describe("R4 in part: only a named secret hides what it is hashed with", () => {
	it("recovers an amount hashed with a holder id, not one salted as well", async () => {
		const r = await attack(await loadCompiled(fixture("gap_known_mask")), {
			spec: spec({
				hidden: [{ input: "arg:amount", range: "0..1000" }, { input: "arg:salt" }],
				mayReveal: [
					{ circuit: "issue", input: "arg:holder", kind: "value" },
					{ circuit: "issueSalted", input: "arg:holder", kind: "value" },
				],
			}),
		});
		expect(failures(r, "issue")).toEqual(["issue arg:amount RECOVERABLE"]);
		expect(failures(r, "issueSalted")).toEqual([]);
	});
});

describe("R4: a secret that enters only through a public value hides nothing", () => {
	it("recovers a month hashed with the public roster leaf, not one hashed with the secret", async () => {
		const r = await attack(await loadCompiled(fixture("gap_public_mask")), {
			spec: spec({
				hidden: [
					{ input: "witness:claimMonth", range: "1..12" },
					{ input: "witness:memberSecret" },
				],
			}),
		});
		expect(failures(r, "claim")).toEqual(["claim witness:claimMonth RECOVERABLE"]);
		const f = input(r, "claim", "witness:claimMonth")?.findings[0];
		expect(f?.evidence.knownMasks).toEqual(["witness:memberSecret"]);
		expect(f?.detail).toMatch(/only through values already on chain/);
		expect(failures(r, "claimKeyed")).toEqual([]);
		expect(input(r, "claimKeyed", "witness:claimMonth")?.findings[0]?.kind).toBe("MASKED");
	});

	it("counts a leaf the spec lets an earlier call reveal as public", async () => {
		const r = await attack(await loadCompiled(fixture("gap_roster_arg")), {
			spec: spec({
				hidden: [{ input: "witness:studentSecret" }, { input: "witness:lecture", range: "1..30" }],
				mayReveal: [{ circuit: "enrol", input: "arg:student", kind: "value" }],
			}),
		});
		expect(failures(r)).toEqual(["attend witness:lecture RECOVERABLE"]);
		const f = input(r, "attend", "witness:lecture")?.findings[0];
		expect(f?.evidence.knownMasks).toEqual(["witness:studentSecret"]);
	});
});

describe("review: correct designs do not fail", () => {
	it("keeps commitments with a named nonce, a nonce behind a public commitment, a branch salt and a pad hidden", async () => {
		const r = await attack(await loadCompiled(fixture("gap_review")), {
			spec: spec({
				hidden: [
					{ input: "witness:amount", range: "0..1000" },
					{ input: "witness:commitNonce" },
					{ input: "witness:r" },
					{ input: "witness:pin", range: "0..9999" },
					{ input: "witness:pinSalt" },
					{ input: "witness:blinding" },
				],
				mayReveal: [
					{ circuit: "branchSalted", input: "witness:flag", kind: "value" },
					{ circuit: "branchSalted", input: "witness:flag", kind: "path" },
				],
			}),
		});
		expect(failures(r)).toEqual([]);
		for (const [circuit, id] of [
			["deposit", "witness:amount"],
			["renew", "witness:amount"],
			["depositR", "witness:amount"],
			["branchSalted", "witness:pin"],
			["padded", "witness:amount"],
		])
			expect(
				input(r, circuit, id)?.findings.every((f) => f.kind === "MASKED"),
				`${circuit} ${id}`,
			).toBe(true);
	});

	it("names: a secret word wins over a hash-output word, a public word over a secret word", () => {
		const bytes = { path: [], type: { kind: "bytes" as const, length: 32 } };
		expect(masks(bytes, "commitNonce")).toBe(true);
		expect(masks(bytes, "nullifierKey")).toBe(true);
		expect(masks(bytes, "r")).toBe(true);
		expect(masks(bytes, "publicKey")).toBe(false);
		expect(masks(bytes, "leaf")).toBe(false);
		expect(entropyAssumed(bytes, "dogTag")).toBe(true);
		expect(entropyAssumed(bytes, "emailHash")).toBe(true);
		expect(entropyAssumed(bytes, "commitment")).toBe(false);
	});
});

describe("re-measurement: public roots and secrets that cannot vary", () => {
	it("does not recover a listed code from the list's public root", async () => {
		const r = await attack(await loadCompiled(fixture("gap_registered")), {
			spec: spec({
				hidden: [
					{ input: "witness:code", range: "0..999" },
					{ input: "witness:memberSecret" },
					{ input: "witness:amount", range: "0..1000" },
					{ input: "witness:tier", range: "0..3" },
				],
				mayReveal: [
					{ circuit: "addCode", input: "arg:c", kind: "value" },
					{ circuit: "enrol", input: "arg:leaf", kind: "value" },
				],
			}),
		});
		expect(failures(r)).toEqual([]);
		expect(input(r, "claim", "witness:code")?.findings).toEqual([]);
		expect(input(r, "spend", "witness:amount")?.findings[0]?.kind).toBe("MASKED");
	});

	it("traces a secret into a hash through values no observer holds", () => {
		const b = (n: number) => new Uint8Array(32).fill(n);
		const [pad, sk, key, leaf, nf] = [b(1), b(2), b(3), b(4), b(5)];
		const hex = (x: Uint8Array) => valueForms(x)[0];
		const obs = (pub: Uint8Array[]) => ({
			hashCalls: [
				{ out: key, ins: [[pad, sk]] },
				{ out: leaf, ins: [[key, 7n]] },
				{ out: nf, ins: [[pad, leaf, 9n]] },
			],
			ops: [{ push: { value: hex(nf) } }],
			pub: new Set(pub.map(hex)),
		});
		const secret = new Set([hex(sk)]);
		const hidden = obs([]);
		expect(hashedWith(hidden as never, "op 0", secret, hidden.pub)).toBe(true);
		// The member key made from the secret is on chain: the secret hides nothing behind it.
		const published = obs([key]);
		expect(hashedWith(published as never, "op 0", secret, published.pub)).toBe(false);
	});
});

describe("C6 and C1: arithmetic", () => {
	it("fits a line through three points over the field, and only then", () => {
		const p = 101n;
		expect(
			affineFit(
				[
					[1n, 125n],
					[2n, 126n],
					[5n, 129n],
				],
				p,
			),
		).toEqual({ a: 1n, b: 23n });
		expect(
			affineFit(
				[
					[1n, 2n],
					[2n, 4n],
				],
				p,
			),
		).toBeNull();
		expect(
			affineFit(
				[
					[1n, 1n],
					[2n, 4n],
					[3n, 9n],
				],
				p,
			),
		).toBeNull();
	});

	it("fails secret + 123 and secret * 2, not a commitment with a nonce", async () => {
		const r = await attack(await loadCompiled(fixture("gap_arith")), {
			spec: spec({
				hidden: [
					{ input: "witness:secret", shareWith: "insurer" },
					{ input: "witness:secretNonce" },
					{ input: "witness:pin" },
				],
			}),
		});
		expect(failures(r, "plus")).toEqual(["plus witness:secret RECOVERABLE"]);
		expect(failures(r, "times")).toEqual(["times witness:secret RECOVERABLE"]);
		expect(failures(r, "committedOnly")).toEqual([]);
		const f = input(r, "plus", "witness:secret")?.findings[0];
		expect(f?.evidence.arithmetic).toEqual({ a: "1", b: "123" });
		expect(f?.derived).toBe("direct");
	});

	it("counts hash(pin) + 1 as through the hash, so it fails without a spec", async () => {
		const r = await attack(await loadCompiled(fixture("gap_arith")), { circuits: ["hashPlusOne"] });
		const f = input(r, "hashPlusOne", "witness:pin")?.findings[0];
		expect(f?.derived).toBe("hash");
		expect(failures(r)).toEqual(["hashPlusOne witness:pin RECOVERABLE"]);
	});
});

describe("C5: an unknown circuit name", () => {
	it("is an error, not an empty pass", async () => {
		const c = await loadCompiled(fixture("gap_arith"));
		await expect(attack(c, { circuits: ["plsu"] })).rejects.toThrow(/unknown circuit plsu/);
	});
});
