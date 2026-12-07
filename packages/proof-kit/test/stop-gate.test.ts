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

import { execFileSync, spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The plugin's Stop hook against a throwaway git project. The compiler is faked: it copies
 * the prebuilt fixture named like the contract, so the run needs no Compact toolchain.
 * `uname` is faked as Linux, because the hook refuses native Windows shells.
 */
const slash = (p: string) => p.replace(/\\/g, "/");
const hook = slash(
	fileURLToPath(new URL("../../../plugins/proof-kit/scripts/hooks/stop-gate.sh", import.meta.url)),
);
const sources = fileURLToPath(new URL("../../../docs/design-guide/examples/", import.meta.url));
const builds = slash(fileURLToPath(new URL("./fixtures/managed/examples/", import.meta.url)));

// Git's plain bash: bin/bash.exe would put /usr/bin ahead of the faked uname.
const gitBash = "C:/Program Files/Git/usr/bin/bash.exe";
const bash = process.platform === "win32" ? (existsSync(gitBash) ? gitBash : null) : "bash";

let project: string;
let bin: string;

function git(...args: string[]): void {
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
		cwd: project,
		stdio: "ignore",
	});
}

function addContract(name: string): void {
	copyFileSync(join(sources, `${name}.compact`), join(project, `${name}.compact`));
}

function stop(input: Record<string, unknown> = {}): {
	decision?: string;
	reason?: string;
	systemMessage?: string;
} {
	const r = spawnSync(bash as string, [hook], {
		input: JSON.stringify({
			hook_event_name: "Stop",
			stop_hook_active: false,
			cwd: project,
			...input,
		}),
		encoding: "utf8",
		env: {
			...process.env,
			PATH: `${bin}${delimiter}${process.env.PATH}`,
			COMPACTC: `${slash(bin)}/fake-compactc`,
			FAKE_BUILDS: builds,
			CLAUDE_PROJECT_DIR: slash(project),
		},
	});
	expect(r.status, r.stderr).toBe(0);
	return r.stdout.trim() ? JSON.parse(r.stdout) : {};
}

describe.skipIf(!bash)("Stop hook", () => {
	beforeEach(() => {
		project = mkdtempSync(join(tmpdir(), "proofkit-stop-"));
		bin = join(project, ".fakebin");
		mkdirSync(bin);
		// Executable on Linux and macOS too; Git Bash on Windows ignores the mode.
		const exe = { mode: 0o755 };
		writeFileSync(join(bin, "uname"), "#!/usr/bin/env bash\necho Linux\n", exe);
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\n[ -z "$KILL_HOOK" ] || kill -9 "$PPID"\nname=$(basename "$2" .compact)\n[ -d "$FAKE_BUILDS/$name" ] || { echo "error: cannot compile" >&2; exit 1; }\ncp -r "$FAKE_BUILDS/$name/." "$3/"\n',
			exe,
		);
		// The hook runs the plugin's bundled engine, which loads the project's runtime.
		mkdirSync(join(project, "node_modules", "@midnight-ntwrk"), { recursive: true });
		symlinkSync(
			fileURLToPath(new URL("../node_modules/@midnight-ntwrk/compact-runtime", import.meta.url)),
			join(project, "node_modules", "@midnight-ntwrk", "compact-runtime"),
			"junction",
		);
		writeFileSync(join(project, ".gitignore"), "node_modules/\n.fakebin/\n.proofkit-cache/\n");
		git("init", "-q");
	});

	afterEach(() => rmSync(project, { recursive: true, force: true }));

	it("blocks when a changed contract has a failure, once per content", () => {
		addContract("member-holed");
		const first = stop();
		expect(first.decision).toBe("block");
		expect(first.reason).toContain("member-holed.compact: 1 failure(s)");
		// X2: each item says what it means and what to do next.
		expect(first.reason).toContain("[fail-foreign-path]");
		expect(first.reason).toMatch(/Means: .+\n\s+Next: .+Membership in a group/);
		// The same content is not reported twice, so the hook never loops on a known result.
		expect(stop()).toEqual({});
	}, 120_000);

	it("blocks when a changed contract has an untestable input and no failure", () => {
		addContract("issuer-fixed");
		const r = stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("issuer-fixed.compact: 0 failure(s), 1 untestable input(s)");
		expect(r.reason).toMatch(/\[untestable-[a-z-]+\]/);
		expect(r.reason).not.toContain("[no guide row]");
		expect(r.reason).toMatch(/Next: .+/);
	}, 120_000);

	it("blocks when a changed contract does not compile, since it was not tested", () => {
		writeFileSync(join(project, "broken.compact"), "this is not compact\n");
		const r = stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("broken.compact: does not compile");
		expect(r.reason).toContain("Next: fix the compile error");
	}, 120_000);

	it("lets a clean contract, a committed contract and a reattempt through", () => {
		addContract("member-fixed");
		// Not blocked; the user is told it was judged without a spec.
		const clean = stop();
		expect(clean.decision).toBeUndefined();
		expect(clean.systemMessage).toContain("[no-spec]");
		addContract("member-holed");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(stop()).toEqual({});
		writeFileSync(join(project, "broken.compact"), "x\n");
		expect(stop({ stop_hook_active: true })).toEqual({});
	}, 120_000);

	it("checks a contract again after a run that was cut short (hook timeout)", () => {
		addContract("member-holed");
		// The hook is killed mid-check, as Claude Code does when its timeout passes.
		const killed = spawnSync(bash as string, [hook], {
			input: JSON.stringify({ hook_event_name: "Stop", stop_hook_active: false, cwd: project }),
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${bin}${delimiter}${process.env.PATH}`,
				COMPACTC: `${slash(bin)}/fake-compactc`,
				FAKE_BUILDS: builds,
				CLAUDE_PROJECT_DIR: slash(project),
				KILL_HOOK: "1",
			},
		});
		expect(killed.stdout.trim()).toBe("");
		const next = stop();
		expect(next.decision).toBe("block");
		expect(next.reason).toContain("member-holed.compact: 1 failure(s)");
	}, 120_000);

	it("says once, without blocking, why changed contracts were skipped (no compact-runtime)", () => {
		rmSync(join(project, "node_modules"), { recursive: true });
		const quiet = stop();
		expect(quiet).toEqual({});
		addContract("member-holed");
		const r = stop();
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain("1 changed contract(s) were not checked");
		expect(r.systemMessage).toContain("npm install @midnight-ntwrk/compact-runtime");
		expect(stop()).toEqual({});
	}, 120_000);

	it("says a contract beside a changed spec was skipped too (no compact-runtime)", () => {
		addContract("member-holed");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		rmSync(join(project, "node_modules"), { recursive: true });
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		const r = stop();
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain("1 changed contract(s) were not checked");
	}, 120_000);

	it("says when a contract was judged without a spec", () => {
		addContract("member-holed");
		const r = stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("[no-spec]");
	}, 120_000);

	it("checks the contract again when the spec beside it changes, and shows the lines it allows", () => {
		addContract("member-holed");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(stop()).toEqual({});
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({
				hidden: [],
				mayReveal: [
					{
						circuit: "act",
						input: "witness:memberSecret",
						kind: "fact",
						fact: "is a member",
						why: "test",
					},
				],
			}),
		);
		const r = stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: 1 failure(s)");
		expect(r.reason).toContain("privacy-spec.json changed and allows more");
		expect(r.reason).toContain('+ act · witness:memberSecret · fact · "is a member" · (why: test)');
		expect(r.reason).not.toContain("[no-spec]");
		// The same spec and contract are not reported twice.
		expect(stop()).toEqual({});
	}, 120_000);

	it("finds the contract beside a changed spec in a folder with spaces and Korean letters", () => {
		const dir = join(project, "내 계약");
		mkdirSync(dir);
		copyFileSync(join(sources, "member-holed.compact"), join(dir, "member-holed.compact"));
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(stop()).toEqual({});
		writeFileSync(
			join(dir, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:memberSecret" }], mayReveal: [] }),
		);
		const r = stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("내 계약/member-holed.compact: 1 failure(s)");
		expect(r.reason).not.toContain("was deleted");
	}, 120_000);

	it("checks the contracts again when the spec beside them is deleted", () => {
		addContract("member-holed");
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:memberSecret" }], mayReveal: [] }),
		);
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(stop()).toEqual({});
		rmSync(join(project, "privacy-spec.json"));
		const r = stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: 1 failure(s)");
		expect(r.reason).toContain("[no-spec]");
		expect(r.reason).toContain("privacy-spec.json was deleted");
	}, 120_000);

	it("checks the contract beside a changed spec again after a run that was cut short", () => {
		addContract("member-holed");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(stop()).toEqual({});
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:memberSecret" }], mayReveal: [] }),
		);
		const killed = spawnSync(bash as string, [hook], {
			input: JSON.stringify({ hook_event_name: "Stop", stop_hook_active: false, cwd: project }),
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${bin}${delimiter}${process.env.PATH}`,
				COMPACTC: `${slash(bin)}/fake-compactc`,
				FAKE_BUILDS: builds,
				CLAUDE_PROJECT_DIR: slash(project),
				KILL_HOOK: "1",
			},
		});
		expect(killed.stdout.trim()).toBe("");
		const next = stop();
		expect(next.decision).toBe("block");
		expect(next.reason).toContain("member-holed.compact: 1 failure(s)");
	}, 120_000);
});
