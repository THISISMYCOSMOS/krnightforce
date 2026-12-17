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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The map hook outside a Midnight project, and the Midnight-project gate next to compact-core's.
 *
 * midnight-expert's rule (PR #307): a hook must exit 0 at once, writing nothing, outside a
 * Midnight project. The hooks of this plugin use pk_is_midnight_project, a port of
 * compact-core's compact_is_midnight_project. When compact-core's hooks are present
 * (COMPACT_CORE_DIR, or plugins/compact-core beside this plugin in midnight-expert), the two
 * gates are compared on the same folders. The Stop hook's side is in stop-hook-gate.test.ts.
 */
const hooks = fileURLToPath(new URL("../../../plugins/proof-kit/scripts/hooks/", import.meta.url));
const mapGate = join(hooks, "redraw-map.sh");
const coreDir = [
	process.env.COMPACT_CORE_DIR,
	fileURLToPath(new URL("../../../plugins/compact-core", import.meta.url)),
].find((d) => d && existsSync(join(d, "scripts", "hooks", "Stop.sh")));
const coreHooks = coreDir ? join(coreDir, "scripts", "hooks") : "";
const unix = process.platform !== "win32";

let root: string;
let home: string;

function run(
	cmd: string,
	args: string[],
	input: unknown,
	env: Record<string, string> = {},
): Promise<{ status: number | null; stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(cmd, args, { env: { ...process.env, HOME: home, ...env } });
		let stdout = "";
		let stderr = "";
		child.stdout.setEncoding("utf8").on("data", (d) => {
			stdout += d;
		});
		child.stderr.setEncoding("utf8").on("data", (d) => {
			stderr += d;
		});
		child.on("error", reject);
		child.on("close", (status) => resolve({ status, stdout, stderr }));
		child.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
	});
}

/** Whether a folder is a Midnight project, by this plugin's gate or by compact-core's. */
function gate(lib: string, fn: string, dir: string): boolean {
	try {
		execFileSync("bash", ["-c", `source "$1"; ${fn} "$2"`, "gate", lib, dir], {
			stdio: "ignore",
			env: { ...process.env, HOME: home },
		});
		return true;
	} catch {
		return false;
	}
}

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "proofkit-gate-"));
	home = mkdtempSync(join(tmpdir(), "proofkit-home-"));
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(home, { recursive: true, force: true });
});

describe.skipIf(!unix)("the map hook outside a Midnight project", () => {
	it("the map hook ignores every write but a spec, and a spec outside a project draws nothing", async () => {
		const write = (file: string, content = "") => ({
			cwd: root,
			tool_name: "Write",
			tool_input: { file_path: join(root, file), content },
		});
		// Any other file: out at the string test, before node starts.
		let r = await run("bash", [mapGate], write("notes.md", "see privacy-spec.json"), {
			CLAUDE_PROJECT_DIR: root,
		});
		expect(r).toEqual({ status: 0, stdout: "", stderr: "" });
		// The file system root is never a project (nor is the home directory), even with a spec write.
		r = await run("bash", [mapGate], write("privacy-spec.json"), { CLAUDE_PROJECT_DIR: "/" });
		expect(r).toEqual({ status: 0, stdout: "", stderr: "" });
		expect(existsSync(join(root, "privacy-map.html"))).toBe(false);
		expect(existsSync(join(root, ".proofkit-cache"))).toBe(false);
	});

	it("the map hook draws the map once the spec exists (a plan before any contract)", async () => {
		writeFileSync(
			join(root, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:pin" }] }),
		);
		const r = await run(
			"bash",
			[mapGate],
			{ cwd: root, tool_name: "Write", tool_input: { file_path: join(root, "privacy-spec.json") } },
			{ CLAUDE_PROJECT_DIR: root },
		);
		expect(r.status, r.stderr).toBe(0);
		expect(JSON.parse(r.stdout).hookSpecificOutput.additionalContext).toContain("was drawn at");
		expect(readFileSync(join(root, "privacy-map.html"), "utf8")).toContain("not run yet");
	});

	it("on a native Windows shell it says WSL in one line and draws nothing", async () => {
		writeFileSync(join(root, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		// A uname that answers like Git Bash (MSYS2) does.
		const bin = mkdtempSync(join(tmpdir(), "proofkit-uname-"));
		for (const shell of ["MINGW64_NT-10.0", "MSYS_NT-10.0", "CYGWIN_NT-10.0"]) {
			writeFileSync(join(bin, "uname"), `#!/bin/sh\necho ${shell}\n`, { mode: 0o755 });
			const r = await run(
				"bash",
				[mapGate],
				{
					cwd: root,
					tool_name: "Write",
					tool_input: { file_path: join(root, "privacy-spec.json") },
				},
				{ CLAUDE_PROJECT_DIR: root, PATH: `${bin}:${process.env.PATH}` },
			);
			expect(r.status).toBe(0);
			expect(r.stdout).toBe("");
			expect(r.stderr.trim().split("\n")).toEqual([
				"proof-kit: native Windows is not supported; run Claude Code inside WSL.",
			]);
		}
		expect(existsSync(join(root, "privacy-map.html"))).toBe(false);
		rmSync(bin, { recursive: true, force: true });
	});
});

describe.skipIf(!unix || !coreDir)("the Midnight project gate matches compact-core's", () => {
	const ours = join(hooks, "_common.sh");
	const cases: [string, (d: string) => void][] = [
		["an empty folder", () => {}],
		["a folder with a contract", (d) => writeFileSync(join(d, "c.compact"), "")],
		[
			"a contract only under node_modules",
			(d) => {
				mkdirSync(join(d, "node_modules", "x"), { recursive: true });
				writeFileSync(join(d, "node_modules", "x", "c.compact"), "");
			},
		],
		[
			"a package.json naming a Midnight package",
			(d) =>
				writeFileSync(
					join(d, "package.json"),
					JSON.stringify({ dependencies: { "@midnight-ntwrk/compact-runtime": "0.21.0" } }),
				),
		],
		[
			"a git remote naming midnight",
			(d) => {
				execFileSync("git", ["init", "-q"], { cwd: d });
				execFileSync("git", ["remote", "add", "origin", "https://example.org/midnight-app.git"], {
					cwd: d,
				});
			},
		],
		["an unrelated git repository", (d) => execFileSync("git", ["init", "-q"], { cwd: d })],
	];
	for (const [name, make] of cases) {
		it(name, () => {
			make(root);
			expect(gate(ours, "pk_is_midnight_project", root)).toBe(
				gate(join(coreHooks, "_compact-check.sh"), "compact_is_midnight_project", root),
			);
		});
	}

	it("differs only where documented: a spec alone counts for this plugin", () => {
		writeFileSync(join(root, "privacy-spec.json"), "{}");
		expect(gate(ours, "pk_is_midnight_project", root)).toBe(true);
		expect(gate(join(coreHooks, "_compact-check.sh"), "compact_is_midnight_project", root)).toBe(
			false,
		);
	});
});
