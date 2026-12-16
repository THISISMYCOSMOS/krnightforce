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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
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
		// Saved again and again: listed once (review #15).
		await run({ cwd: dir, tool_input: { file_path: file } });
		await run({ cwd: dir, tool_input: { file_path: file } });
		expect(readFileSync(join(dir, ".proofkit-cache", "stop-gate", "maps.want"), "utf8")).toBe(
			"privacy-spec.json\n",
		);
	});

	it("says once, without node, that the map was not redrawn (review #9)", () => {
		const shell = fileURLToPath(
			new URL("../../../plugins/proof-kit/scripts/hooks/redraw-map.sh", import.meta.url),
		);
		const dir = mkdtempSync(join(tmpdir(), "redraw-"));
		const bin = join(dir, ".bin");
		mkdirSync(bin);
		writeFileSync(join(bin, "uname"), "#!/usr/bin/env bash\necho Linux\n", { mode: 0o755 });
		const PATH = `${bin}${delimiter}/usr/bin${delimiter}/bin`;
		try {
			execFileSync("bash", ["-c", "command -v node"], { env: { PATH } });
			return; // node sits in /usr/bin or /bin here: this case cannot be set up.
		} catch {}
		const file = join(dir, "privacy-spec.json");
		writeFileSync(file, JSON.stringify(spec));
		const input = JSON.stringify({ cwd: dir, tool_input: { file_path: file } });
		const hookRun = () =>
			execFileSync("bash", [shell], {
				input,
				env: { PATH, CLAUDE_PROJECT_DIR: dir },
				encoding: "utf8",
			});
		const out = hookRun();
		expect(JSON.parse(out).systemMessage).toContain("node is not installed");
		expect(hookRun()).toBe("");
		expect(existsSync(join(dir, "privacy-map.html"))).toBe(false);
	});

	it("gives a second spec in one folder its own map", async () => {
		const dir = mkdtempSync(join(tmpdir(), "redraw-"));
		const file = join(dir, "pass.privacy-spec.json");
		writeFileSync(file, JSON.stringify(spec));
		await run({ cwd: dir, tool_input: { file_path: file } });
		expect(existsSync(join(dir, "pass.privacy-map.html"))).toBe(true);
	});
});

/** spec-for.mjs, which both hooks use to tell which spec judges each contract. */
describe("spec-for", () => {
	const specFor = fileURLToPath(
		new URL("../../../plugins/proof-kit/scripts/hooks/spec-for.mjs", import.meta.url),
	);
	const table = (dir: string) =>
		execFileSync(process.execPath, [specFor, dir], { encoding: "utf8" }).trim().split("\n");
	const project = (files: Record<string, unknown>) => {
		const dir = mkdtempSync(join(tmpdir(), "spec-for-"));
		for (const [f, body] of Object.entries(files)) {
			mkdirSync(join(dir, f, ".."), { recursive: true });
			writeFileSync(join(dir, f), typeof body === "string" ? body : JSON.stringify(body));
		}
		return dir;
	};

	it("lets a contract field win over a spec beside the contract (review #5)", () => {
		const dir = project({
			"a.compact": "",
			"b.compact": "",
			"privacy-spec.json": { hidden: [] },
			// A relative field is read from the spec's own folder.
			"specs/strict.privacy-spec.json": { contract: "../b.compact", hidden: [] },
		});
		expect(table(dir)).toEqual([
			"C\ta.compact\tprivacy-spec.json",
			"C\tb.compact\tspecs/strict.privacy-spec.json",
		]);
	});

	it("lists a second spec that names a contract another spec judges (review #5)", () => {
		const dir = project({
			"b.compact": "",
			"b.privacy-spec.json": { hidden: [] },
			"specs/one.privacy-spec.json": { contract: "../b.compact", hidden: [] },
			"specs/two.privacy-spec.json": { contract: "../b.compact", hidden: [] },
		});
		expect(table(dir)).toEqual([
			"C\tb.compact\tspecs/one.privacy-spec.json",
			"O\tb.privacy-spec.json\t",
			"O\tspecs/two.privacy-spec.json\t../b.compact",
			"A\tb.compact\tspecs/one.privacy-spec.json\tspecs/two.privacy-spec.json",
			"A\tb.compact\tspecs/one.privacy-spec.json\tb.privacy-spec.json",
		]);
	});

	it("never binds a field naming a contract in a skipped folder to a same-named file elsewhere (review #14)", () => {
		// build/ is skipped, but the file the field names is there: src/token.compact is
		// another contract.
		const skipped = project({
			"build/token.compact": "",
			"src/token.compact": "",
			"plan/privacy-spec.json": { contract: "../build/token.compact", hidden: [] },
		});
		expect(table(skipped)).toEqual([
			"C\tsrc/token.compact\t",
			"O\tplan/privacy-spec.json\t../build/token.compact",
		]);
		// A field naming a path where nothing is yet still finds the contract by its name.
		const planned = project({
			"src/token.compact": "",
			"plan/privacy-spec.json": { contract: "lib/token.compact", hidden: [] },
		});
		expect(table(planned)).toEqual(["C\tsrc/token.compact\tplan/privacy-spec.json"]);
	});

	it("reads a contract field from the spec's own folder only, never also from the project root", () => {
		// pkg's spec names its sibling; the root contract of the same name has no spec.
		const dir = project({
			"poll.compact": "",
			"pkg/poll.compact": "",
			"pkg/privacy-spec.json": { contract: "poll.compact", hidden: [] },
		});
		expect(table(dir)).toEqual([
			"C\tpkg/poll.compact\tpkg/privacy-spec.json",
			// No spec ("C<TAB>poll.compact<TAB>", the last tab trimmed).
			"C\tpoll.compact",
		]);
		// "./poll.compact" is the same path.
		const dotted = project({
			"poll.compact": "",
			"pkg/poll.compact": "",
			"pkg/privacy-spec.json": { contract: "./poll.compact", hidden: [] },
		});
		expect(table(dotted)).toEqual([
			"C\tpkg/poll.compact\tpkg/privacy-spec.json",
			// No spec ("C<TAB>poll.compact<TAB>", the last tab trimmed).
			"C\tpoll.compact",
		]);
		// With a spec in both folders, each judges its own contract and no conflict is made up.
		const both = project({
			"poll.compact": "",
			"privacy-spec.json": { hidden: [] },
			"pkg/poll.compact": "",
			"pkg/privacy-spec.json": { contract: "poll.compact", hidden: [] },
		});
		expect(table(both)).toEqual([
			"C\tpkg/poll.compact\tpkg/privacy-spec.json",
			"C\tpoll.compact\tprivacy-spec.json",
		]);
		// A contract elsewhere is named from the spec's folder ("../"), or by an absolute path.
		const up = project({
			"contracts/poll.compact": "",
			"plan/privacy-spec.json": { contract: "../contracts/poll.compact", hidden: [] },
		});
		expect(table(up)).toEqual(["C\tcontracts/poll.compact\tplan/privacy-spec.json"]);
		const abs = project({ "contracts/poll.compact": "", "plan/privacy-spec.json": "{}" });
		writeFileSync(
			join(abs, "plan", "privacy-spec.json"),
			JSON.stringify({ contract: join(abs, "contracts", "poll.compact"), hidden: [] }),
		);
		expect(table(abs)).toEqual(["C\tcontracts/poll.compact\tplan/privacy-spec.json"]);
	});
});
