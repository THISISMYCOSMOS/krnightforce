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

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * run-attack.sh, the script behind /proof-kit:attack, in a throwaway project. The compiler is
 * faked: it copies the prebuilt member-holed fixture, so no Compact toolchain is needed.
 */
const script = fileURLToPath(
	new URL("../../../plugins/proof-kit/scripts/run-attack.sh", import.meta.url),
);
const sources = fileURLToPath(new URL("../../../docs/design-guide/examples/", import.meta.url));
const build = fileURLToPath(new URL("./fixtures/managed/examples/member-holed/", import.meta.url));
const runtime = fileURLToPath(
	new URL("../node_modules/@midnight-ntwrk/compact-runtime", import.meta.url),
);

let project: string;

function attack(...args: string[]) {
	return spawnSync("bash", [script, ...args], {
		cwd: project,
		encoding: "utf8",
		env: { ...process.env, COMPACTC: join(project, "fake-compactc") },
	});
}

describe.skipIf(process.platform === "win32")("run-attack.sh", () => {
	beforeEach(() => {
		project = mkdtempSync(join(tmpdir(), "proofkit-run-attack-"));
		writeFileSync(
			join(project, "fake-compactc"),
			`#!/usr/bin/env bash\ncp -r "${build}." "$3/"\n`,
			{ mode: 0o755 },
		);
		mkdirSync(join(project, "node_modules", "@midnight-ntwrk"), { recursive: true });
		symlinkSync(runtime, join(project, "node_modules", "@midnight-ntwrk", "compact-runtime"));
	});

	afterEach(() => rmSync(project, { recursive: true, force: true }));

	it("refuses a contract whose file name has a quote with a clear reason, not runtime advice", () => {
		copyFileSync(join(sources, "member-holed.compact"), join(project, "it's.compact"));
		const r = attack("it's.compact");
		expect(r.status).toBe(2);
		expect(r.stdout).toContain("cannot test: the contract's file name contains a quote (')");
		expect(r.stdout).not.toContain("npm install");
		expect(r.stdout).not.toContain("failures");
	});

	it("finds and reads a spec whose name starts with a dash", () => {
		copyFileSync(join(sources, "member-holed.compact"), join(project, "-lead.compact"));
		writeFileSync(
			join(project, "-lead.privacy-spec.json"),
			JSON.stringify({ version: 1, hidden: [{ input: "witness:memberSecret" }], mayReveal: [] }),
		);
		const r = attack("./-lead.compact");
		expect(r.status, r.stderr).toBe(1);
		expect(r.stdout).toMatch(/^spec: .*-lead\.privacy-spec\.json$/m);
		expect(r.stdout).toContain("failures 1");
	});
});
