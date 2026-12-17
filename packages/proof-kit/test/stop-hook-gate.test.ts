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
	appendFileSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The Stop hook outside a Midnight project, and next to compact-core's Stop hook.
 *
 * midnight-expert's rule (PR #307): a hook must exit 0 at once, writing nothing, outside a
 * Midnight project. When compact-core's hooks are present (COMPACT_CORE_DIR, or
 * plugins/compact-core beside this plugin in midnight-expert), both Stop hooks are run on one
 * session: a fake transcript, the same hook input, compact-core's state under a temporary HOME.
 */
const slash = (p: string) => p.replace(/\\/g, "/");
const hooks = fileURLToPath(new URL("../../../plugins/proof-kit/scripts/hooks/", import.meta.url));
const stopGate = join(hooks, "stop-gate.sh");
const sources = fileURLToPath(new URL("../../../docs/design-guide/examples/", import.meta.url));
const builds = slash(fileURLToPath(new URL("./fixtures/managed/examples/", import.meta.url)));
const coreDir = [
	process.env.COMPACT_CORE_DIR,
	fileURLToPath(new URL("../../../plugins/compact-core", import.meta.url)),
].find((d) => d && existsSync(join(d, "scripts", "hooks", "Stop.sh")));
const coreHooks = coreDir ? join(coreDir, "scripts", "hooks") : "";
const hasJq = (() => {
	try {
		execFileSync("jq", ["--version"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
})();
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

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "proofkit-gate-"));
	home = mkdtempSync(join(tmpdir(), "proofkit-home-"));
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(home, { recursive: true, force: true });
});

describe.skipIf(!unix)("the Stop hook outside a Midnight project", () => {
	it("the Stop hook exits 0 at once and writes nothing", async () => {
		writeFileSync(join(root, "README.md"), "# not midnight\n");
		const r = await run(
			"bash",
			[stopGate],
			{ cwd: root, stop_hook_active: false },
			{
				CLAUDE_PROJECT_DIR: root,
			},
		);
		expect(r).toEqual({ status: 0, stdout: "", stderr: "" });
		expect(existsSync(join(root, ".proofkit-cache"))).toBe(false);
	});
});

describe.skipIf(!unix || !coreDir || !hasJq)("both Stop hooks on one session", () => {
	let bin: string;
	const sid = "sess-proofkit";
	const transcript = () => join(root, ".claude-transcript", `${sid}.jsonl`);
	const env = () => ({
		CLAUDE_PROJECT_DIR: root,
		PATH: `${bin}${delimiter}${process.env.PATH}`,
		COMPACTC: `${bin}/fake-compactc`,
		FAKE_BUILDS: builds,
	});
	const input = (stopHookActive = false) => ({
		session_id: sid,
		transcript_path: transcript(),
		cwd: root,
		hook_event_name: "Stop",
		stop_hook_active: stopHookActive,
	});
	/** compact-core's queued reminder for this session, if any. */
	const queued = (): string[] => {
		const out = execFileSync(
			"bash",
			[
				"-c",
				'source "$1"; f=$(compact_state_file "$2" "$3"); jq -c \'[(.on_next_user_prompt // [])[] | select(.type == "compact-not-compiled") | .files[]]\' "$f"',
				"q",
				join(coreHooks, "_compact-check.sh"),
				root,
				sid,
			],
			{ encoding: "utf8", env: { ...process.env, HOME: home } },
		);
		return JSON.parse(out);
	};
	/** A Bash tool call in the transcript, as Claude Code writes it. */
	const said = (command: string) =>
		appendFileSync(
			transcript(),
			`${JSON.stringify({
				type: "assistant",
				timestamp: new Date(Date.now() + 2000).toISOString(),
				message: {
					role: "assistant",
					content: [{ type: "tool_use", name: "Bash", input: { command } }],
				},
			})}\n`,
		);

	beforeEach(() => {
		bin = join(root, ".fakebin");
		mkdirSync(bin);
		const exe = { mode: 0o755 };
		writeFileSync(join(bin, "uname"), "#!/usr/bin/env bash\necho Linux\n", exe);
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\nname=$(basename "$2" .compact)\ncp -r "$FAKE_BUILDS/$name/." "$3/"\n',
			exe,
		);
		mkdirSync(join(root, "node_modules", "@midnight-ntwrk"), { recursive: true });
		symlinkSync(
			fileURLToPath(new URL("../node_modules/@midnight-ntwrk/compact-runtime", import.meta.url)),
			join(root, "node_modules", "@midnight-ntwrk", "compact-runtime"),
		);
		writeFileSync(
			join(root, ".gitignore"),
			"node_modules/\n.fakebin/\n.proofkit-cache/\n.claude-transcript/\n",
		);
		execFileSync("git", ["init", "-q"], { cwd: root });
		mkdirSync(join(root, ".claude-transcript"));
		writeFileSync(transcript(), "");
	});

	it("each says its own thing, and one compile Claude runs satisfies compact-core", async () => {
		// The session starts with no contract; compact-core takes its baseline.
		const start = await run(
			"bash",
			[join(coreHooks, "SessionStart-compact-check.sh")],
			{
				session_id: sid,
				cwd: root,
			},
			env(),
		);
		expect(start.status, start.stderr).toBe(0);
		// Claude writes a contract with a hole, after the baseline, and the spec that judges it
		// (Proof Kit's Stop hook checks only contracts a spec judges).
		writeFileSync(join(root, "privacy-spec.json"), JSON.stringify({ version: 1, hidden: [] }));
		copyFileSync(join(sources, "member-holed.compact"), join(root, "member-holed.compact"));
		const later = new Date(Date.now() + 1000);
		utimesSync(join(root, "member-holed.compact"), later, later);

		// The end of the turn: both Stop hooks get the same input, side by side.
		const [pk, core] = await Promise.all([
			run("bash", [stopGate], input(), env()),
			run("bash", [join(coreHooks, "Stop.sh")], input(), env()),
		]);
		// Proof Kit blocks on the failure it ran, and asks Claude to compile what it changes.
		expect(pk.status, pk.stderr).toBe(0);
		const block = JSON.parse(pk.stdout);
		expect(block.decision).toBe("block");
		expect(block.reason).toContain("member-holed.compact: 1 failure(s)");
		expect(block.reason).toContain("compact compile --skip-zk <file> <out-dir>");
		// compact-core does not block on a first trigger: it queues a reminder for the contract
		// (Proof Kit's own compile is not in the transcript). Only the project's contract is
		// listed: nothing Proof Kit wrote under .proofkit-cache reads as a contract.
		expect(core.status, core.stderr).toBe(0);
		expect(queued()).toEqual([join(root, "member-holed.compact")]);

		// Claude follows the block reason: compiles the contract itself (as the transcript records
		// it), and the turn ends again with stop_hook_active.
		said("compact compile --skip-zk member-holed.compact /tmp/out-member");
		const [pk2, core2] = await Promise.all([
			run("bash", [stopGate], input(true), env()),
			run("bash", [join(coreHooks, "Stop.sh")], input(true), env()),
		]);
		// Proof Kit never blocks a reattempt; it has said this content once already.
		expect(pk2.status, pk2.stderr).toBe(0);
		expect(pk2.stdout).toBe("");
		// compact-core sees the compile and drops its reminder.
		expect(core2.status, core2.stderr).toBe(0);
		expect(queued()).toEqual([]);
	}, 120_000);
});
