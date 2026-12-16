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
import { afterAll, describe, expect, it } from "vitest";
import { SPEC_VERSION, loadSpec } from "../src/spec.js";

const dir = mkdtempSync(join(tmpdir(), "pk-spec-version-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function write(name: string, spec: unknown): string {
	const p = join(dir, name);
	writeFileSync(p, JSON.stringify(spec));
	return p;
}

// @ts-expect-error: plain .mjs script without types
const nextSteps = (await import("../../../plugins/proof-kit/scripts/next-steps.mjs")) as {
	classify: (r: unknown, o?: { spec?: unknown }) => { row: string | null }[];
};

describe("spec version", () => {
	it("reads a spec without a version as version 1, and says it was assumed", () => {
		const s = loadSpec(write("none.json", { hidden: [] }));
		expect(s.version).toBe(SPEC_VERSION);
		expect(s.versionAssumed).toBe(true);
		const v = loadSpec(write("one.json", { version: 1, hidden: [] }));
		expect(v.version).toBe(1);
		expect(v.versionAssumed).toBe(false);
	});

	it("refuses a version newer than the engine reads, or one that is not a whole number", () => {
		expect(() => loadSpec(write("two.json", { version: SPEC_VERSION + 1 }))).toThrow(
			/newer than this engine reads.*update the proof-kit plugin/,
		);
		expect(() => loadSpec(write("str.json", { version: "1" }))).toThrow(/whole number/);
		expect(() => loadSpec(write("zero.json", { version: 0 }))).toThrow(/whole number/);
	});

	it("asks for the version in the next steps only when the spec has none", () => {
		const report = { units: [], spec: "privacy-spec.json" };
		const rows = (spec: unknown) => nextSteps.classify(report, { spec }).map((i) => i.row);
		expect(rows({ hidden: [] })).toContain("note-spec-version");
		expect(rows({ version: 1, hidden: [] })).not.toContain("note-spec-version");
		expect(nextSteps.classify({ units: [], spec: null }).map((i) => i.row)).not.toContain(
			"note-spec-version",
		);
	});
});
