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
import { type Report, attack, formatText, loadCompiled, loadSpec } from "../src/index.js";

/**
 * Criterion J5/R2: a value recovered from a hash or commitment is a failure whether or
 * not the leakage description allows revealing it. A value exposed in the clear that the
 * description allows stays a non-failure.
 */
const fixture = (name: string) =>
	fileURLToPath(new URL(`./fixtures/managed/${name}`, import.meta.url));

const dir = mkdtempSync(join(tmpdir(), "decide-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function specAllowing(circuit: string, input: string) {
	const p = join(dir, `spec-${circuit}.json`);
	writeFileSync(p, JSON.stringify({ mayReveal: [{ circuit, input, kind: "value", why: "test" }] }));
	return loadSpec(p);
}

function find(r: Report, circuit: string, input: string, kind: string) {
	const i = r.units.find((u) => u.circuit === circuit)?.inputs.find((x) => x.input === input);
	return i?.findings.find((f) => f.kind === kind);
}

describe("decide: spec versus hash recovery", () => {
	it("fails a PIN recovered from an unsalted hash even though the spec allows revealing it", async () => {
		const spec = specAllowing("register", "witness:secret_pin");
		const r = await attack(await loadCompiled(fixture("vault")), { spec });
		const f = find(r, "register", "witness:secret_pin", "RECOVERABLE");
		expect(f).toMatchObject({ derived: "hash", failure: true, disclosure: "spec" });
		expect(formatText(r)).toContain("allowed by spec, but recovered from a hash");
	}, 120_000);

	it("keeps a plain exposure allowed by the spec as a non-failure", async () => {
		const spec = specAllowing("issue", "witness:holder_age");
		const r = await attack(await loadCompiled(fixture("setup")), { spec });
		const f = find(r, "issue", "witness:holder_age", "EXPOSED");
		expect(f).toMatchObject({ derived: "direct", failure: false, disclosure: "spec" });
	}, 120_000);
});
