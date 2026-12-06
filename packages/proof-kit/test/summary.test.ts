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

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { attack, formatText, loadCompiled, loadSpec } from "../src/index.js";

const fixture = (name: string) =>
	fileURLToPath(new URL(`./fixtures/managed/${name}`, import.meta.url));

describe("summary: untestable inputs, untestable circuits, unchecked spec entries (J2/J4)", () => {
	it("counts a circuit whose every input is untestable, next to the failure count", async () => {
		const r = await attack(await loadCompiled(fixture("setup_chain")));
		expect(r.summary.untestable).toBe(3);
		expect(r.summary.untestableCircuits).toBe(1);
		expect(r.summary.unchecked).toBe(0);
		expect(r.uncheckedSpec).toEqual([]);
		const text = formatText(r);
		const line = text.split("\n").find((l) => l.includes("failure(s)"));
		expect(line).toMatch(
			/^2 failure\(s\); untestable: 3 input\(s\), 1 whole circuit\(s\); 0 spec entry\(ies\) not checkable by this engine; 1 input\(s\) tested; \d+ runs in \d+ ms$/,
		);
		expect(text).toContain(
			"Pass means: not reproduced by this attack list. It does not mean safe.",
		);
	}, 120_000);

	it("counts spec entries no attack evaluates (unlinkable, acceptedLeakage, vouchedBy)", async () => {
		const dir = mkdtempSync(join(tmpdir(), "proofkit-summary-"));
		const path = join(dir, "privacy-spec.json");
		writeFileSync(
			path,
			JSON.stringify({
				hidden: [{ input: "witness:secret" }],
				acceptedLeakage: ["that open was called"],
				unlinkable: [{ actions: ["vote", "vote"], why: "two polls" }],
				vouchedBy: [{ input: "witness:secret", by: "issuer" }],
			}),
		);
		const r = await attack(await loadCompiled(fixture("vault_fixed")), { spec: loadSpec(path) });
		expect(r.summary.unchecked).toBe(3);
		expect(r.uncheckedSpec).toEqual([
			"unlinkable: vote, vote",
			"acceptedLeakage: that open was called",
			"vouchedBy: witness:secret",
		]);
		expect(formatText(r)).toContain(
			"3 spec entry(ies) not checkable by this engine (unlinkable: vote, vote;",
		);
	}, 120_000);
});
