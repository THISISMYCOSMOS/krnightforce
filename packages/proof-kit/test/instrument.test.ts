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

import { execFileSync, spawn } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { attack, loadCompiled } from "../src/index.js";

const pkg = fileURLToPath(new URL("..", import.meta.url));
const cache = join(pkg, ".proofkit-cache", "instrument-test");
const vault = fileURLToPath(new URL("./fixtures/managed/vault", import.meta.url));

afterAll(() => rmSync(cache, { recursive: true, force: true }));

describe("hash logging unavailable (U5)", () => {
	it("reports hash-dependent inputs as untestable when the runtime import is not recognized", async () => {
		rmSync(cache, { recursive: true, force: true });
		mkdirSync(cache, { recursive: true });
		const dir = join(cache, "vault");
		cpSync(vault, dir, { recursive: true });
		const indexJs = join(dir, "contract", "index.js");
		const src = readFileSync(indexJs, "utf8");
		const single = "import * as __compactRuntime from '@midnight-ntwrk/compact-runtime';";
		expect(src).toContain(single);
		// Same import with double quotes: it still resolves, but the engine's pattern no longer matches.
		writeFileSync(
			indexJs,
			src.replace(single, 'import * as __compactRuntime from "@midnight-ntwrk/compact-runtime";'),
		);

		const r = await attack(await loadCompiled(dir));
		const input = (circuit: string, name: string) =>
			r.units.find((u) => u.circuit === circuit)?.inputs.find((i) => i.input === name);
		const reason = "hash logging unavailable: compiled runtime import not recognized";
		// The vote choice is only reached through its hash: nothing else can be tested.
		const vote = input("vote", "witness:vote_choice");
		expect(vote?.status).toBe("untestable");
		expect(vote?.reason).toContain(reason);
		expect(vote?.findings).toEqual([]);
		// The PIN keeps its hash-independent T2 finding, but A2 must not report a clean pass.
		const pin = input("register", "witness:secret_pin");
		expect(pin?.reason).toContain(reason);
		expect(pin?.findings.some((f) => f.attack === "A2")).toBe(false);
		expect(r.summary.untestable).toBeGreaterThan(0);
	}, 120_000);
});

describe("instrumented copies live in a private temp folder of the run (review #6)", () => {
	const tsx = ["--import", "tsx"];
	const harness = fileURLToPath(new URL("../src/harness.ts", import.meta.url));
	const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
	const left = (tmp: string) => readdirSync(tmp).filter((n) => n.startsWith("proofkit"));

	it("uses a fresh 0700 folder per process, never the shared tmp/proofkit, and removes it on exit", async () => {
		const tmp = mkdtempSync(join(tmpdir(), "pk-tmp-test-"));
		try {
			const script = `import { loadCompiled, instrumentDir } from ${JSON.stringify(pathToFileURL(harness).href)};
await loadCompiled(${JSON.stringify(vault)});
const d = instrumentDir();
const fs = await import("node:fs");
process.stdout.write(JSON.stringify({ d, mode: fs.statSync(d).mode & 0o777, files: fs.readdirSync(d).length }));`;
			const run = (env: Record<string, string>) =>
				JSON.parse(
					execFileSync(process.execPath, [...tsx, "--input-type=module", "-e", script], {
						cwd: pkg,
						env: { ...process.env, TMPDIR: tmp, ...env },
						encoding: "utf8",
					}),
				);
			const a = run({});
			expect(a.d.startsWith(join(tmp, "proofkit-"))).toBe(true);
			expect(a.mode).toBe(0o700);
			expect(a.files).toBe(1);
			expect(existsSync(join(tmp, "proofkit"))).toBe(false);
			// Removed when the process ended.
			expect(existsSync(a.d)).toBe(false);
			expect(left(tmp)).toEqual([]);
			// Kept only when asked, to debug the copies.
			const b = run({ PROOFKIT_KEEP_TMP: "1" });
			expect(existsSync(join(b.d, readdirSync(b.d)[0], "index.mjs"))).toBe(true);
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	}, 120_000);

	it("removes it when the attack is stopped with SIGTERM", async () => {
		const tmp = mkdtempSync(join(tmpdir(), "pk-tmp-test-"));
		try {
			const child = spawn(
				process.execPath,
				[...tsx, cli, "attack", vault, "--json", "--out", join(tmp, "r.json")],
				{ cwd: pkg, env: { ...process.env, TMPDIR: tmp }, stdio: "ignore" },
			);
			// Wait until the run has made its folder, then stop it.
			const t0 = Date.now();
			while (left(tmp).length === 0 && Date.now() - t0 < 60_000)
				await new Promise((r) => setTimeout(r, 100));
			expect(left(tmp).length).toBe(1);
			child.kill("SIGTERM");
			const code = await new Promise((r) => child.on("close", (c, s) => r(c ?? s)));
			expect(code).not.toBe(0);
			expect(left(tmp)).toEqual([]);
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	}, 120_000);
});
