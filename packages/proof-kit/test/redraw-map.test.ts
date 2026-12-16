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

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The PostToolUse hook that makes the plan map follow the planning talk: every write of a
 * privacy-spec.json redraws privacy-map.html beside it, from the spec alone.
 */
const hook = fileURLToPath(
	new URL("../../../plugins/proof-kit/scripts/hooks/redraw-map.mjs", import.meta.url),
);
const spec = JSON.parse(
	readFileSync(
		fileURLToPath(new URL("./fixtures/split-witness.privacy-spec.json", import.meta.url)),
		"utf8",
	),
) as { story: unknown; hidden: unknown[] };

// Async on purpose: a blocking spawn starves the vitest worker's RPC on a busy CI runner.
function run(input: unknown): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [hook], { stdio: ["pipe", "pipe", "inherit"] });
		let out = "";
		child.stdout.on("data", (d) => {
			out += d;
		});
		child.on("error", reject);
		child.on("close", (code) =>
			code === 0 ? resolve(out) : reject(new Error(`redraw-map exited ${code}`)),
		);
		child.stdin.end(JSON.stringify(input));
	});
}
const said = (out: string) =>
	(JSON.parse(out) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } })
		.hookSpecificOutput;

describe("redraw-map hook", () => {
	it("draws the map on the first save and redraws it on every later one", async () => {
		const dir = mkdtempSync(join(tmpdir(), "redraw-"));
		const file = join(dir, "privacy-spec.json");
		const map = join(dir, "privacy-map.html");

		writeFileSync(file, JSON.stringify({ story: spec.story }));
		const first = said(
			await run({ cwd: dir, tool_name: "Write", tool_input: { file_path: file } }),
		);
		expect(first.hookEventName).toBe("PostToolUse");
		expect(first.additionalContext).toContain("was drawn at");
		expect(first.additionalContext).toContain("open this file");
		expect(first.additionalContext).toContain("2 plan step(s), 0 value(s) with a place");
		const before = readFileSync(map, "utf8");
		expect(before).toContain("no place yet");
		const stamp = readFileSync(join(dir, ".proofkit-cache", "privacy-map.html.live.js"), "utf8");

		writeFileSync(file, JSON.stringify(spec));
		// A relative path is resolved against the hook's cwd field.
		const second = said(
			await run({ cwd: dir, tool_name: "Edit", tool_input: { file_path: "privacy-spec.json" } }),
		);
		expect(second.additionalContext).toContain("was redrawn");
		expect(second.additionalContext).toContain("4 value(s) with a place");
		expect(second.additionalContext).not.toContain("open this file");
		expect(readFileSync(map, "utf8")).not.toBe(before);
		expect(readFileSync(join(dir, ".proofkit-cache", "privacy-map.html.live.js"), "utf8")).not.toBe(
			stamp,
		);
	});

	it("stays silent for every other file", async () => {
		const dir = mkdtempSync(join(tmpdir(), "redraw-"));
		writeFileSync(join(dir, "pass.compact"), "");
		writeFileSync(join(dir, "notes.json"), "{}");
		for (const f of ["pass.compact", "notes.json", "missing/privacy-spec.json"])
			expect(await run({ cwd: dir, tool_input: { file_path: join(dir, f) } })).toBe("");
		expect(await run({ cwd: dir, tool_input: {} })).toBe("");
		expect(await run("not an object")).toBe("");
		expect(existsSync(join(dir, "privacy-map.html"))).toBe(false);
	});

	it("says so, without failing, when the spec is not valid JSON", async () => {
		const dir = mkdtempSync(join(tmpdir(), "redraw-"));
		const file = join(dir, "privacy-spec.json");
		writeFileSync(file, "{ not json");
		const r = said(await run({ cwd: dir, tool_input: { file_path: file } }));
		expect(r.additionalContext).toContain("not valid JSON");
		expect(existsSync(join(dir, "privacy-map.html"))).toBe(false);
	});

	it("keeps the cache it writes out of the project's git status", async () => {
		// A spec that judges a contract with no kept result is listed for the next stop, in
		// .proofkit-cache, which gets its own .gitignore.
		const dir = mkdtempSync(join(tmpdir(), "redraw-"));
		writeFileSync(join(dir, "pass.compact"), "");
		const file = join(dir, "privacy-spec.json");
		writeFileSync(file, JSON.stringify(spec));
		await run({ cwd: dir, tool_input: { file_path: file } });
		expect(readFileSync(join(dir, ".proofkit-cache", "stop-gate", "maps.want"), "utf8")).toBe(
			"privacy-spec.json\n",
		);
		expect(readFileSync(join(dir, ".proofkit-cache", ".gitignore"), "utf8")).toBe("*\n");
	});

	it("gives a second spec in one folder its own map", async () => {
		const dir = mkdtempSync(join(tmpdir(), "redraw-"));
		const file = join(dir, "pass.privacy-spec.json");
		writeFileSync(file, JSON.stringify(spec));
		await run({ cwd: dir, tool_input: { file_path: file } });
		expect(existsSync(join(dir, "pass.privacy-map.html"))).toBe(true);
	});
});
