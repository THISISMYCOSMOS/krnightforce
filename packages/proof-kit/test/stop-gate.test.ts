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
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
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
 * the prebuilt fixture named like the contract, so the run needs no Compact toolchain. The hook
 * checks only contracts that a privacy spec judges, so most cases put one at the root (addSpec).
 * `uname` is faked as Linux, because the hook refuses native Windows shells.
 */
const slash = (p: string) => p.replace(/\\/g, "/");
const hook = slash(
	fileURLToPath(new URL("../../../plugins/proof-kit/scripts/hooks/stop-gate.sh", import.meta.url)),
);
const mapHook = fileURLToPath(
	new URL("../../../plugins/proof-kit/scripts/hooks/redraw-map.mjs", import.meta.url),
);
const managed = slash(fileURLToPath(new URL("./fixtures/managed/", import.meta.url)));
// A spec under which branch_unread fails (pin is exposed on one branch); without it, it passes.
const pinSpec = {
	hidden: [{ input: "witness:pin", why: "pin" }],
	mayReveal: [
		{ circuit: "run", input: "witness:flag", kind: "value", why: "mode" },
		{ circuit: "run", input: "witness:flag", kind: "path", why: "mode" },
	],
};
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

/** A spec at the project root, which judges every contract there: the hook checks only those. */
function addSpec(spec: Record<string, unknown> = { version: 1, hidden: [] }): void {
	writeFileSync(join(project, "privacy-spec.json"), JSON.stringify(spec));
}

/** Compiles each named contract from another prebuilt fixture (name -> fixture). */
function aliasContracts(alias: Record<string, string>): void {
	const cases = Object.entries(alias)
		.map(([from, to]) => `${from}) name=${to} ;;`)
		.join(" ");
	writeFileSync(
		join(bin, "fake-compactc"),
		`#!/usr/bin/env bash\nname=$(basename "$2" .compact)\ncase "$name" in ${cases} esac\ncp -r "$FAKE_BUILDS/$name/." "$3/"\n`,
		{ mode: 0o755 },
	);
}

/**
 * Runs the hook without blocking the test worker: a synchronous spawn holds the worker's
 * event loop for the whole engine run, and vitest then times out its own progress reports.
 */
function runHook(
	input: Record<string, unknown>,
	extraEnv: Record<string, string> = {},
): Promise<{ status: number | null; stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(bash as string, [hook], {
			env: {
				...process.env,
				PATH: `${bin}${delimiter}${process.env.PATH}`,
				COMPACTC: `${slash(bin)}/fake-compactc`,
				FAKE_BUILDS: builds,
				CLAUDE_PROJECT_DIR: slash(project),
				// A slow runner must not trip the per-stop time budget; its own test sets it.
				PROOFKIT_STOP_BUDGET: "600",
				...extraEnv,
			},
		});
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
		child.stdin.end(
			JSON.stringify({ hook_event_name: "Stop", stop_hook_active: false, cwd: project, ...input }),
		);
	});
}

/** The map hook (PostToolUse) after a Write of the given file, run as Claude Code runs it. */
function saved(file: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [mapHook], {
			env: { ...process.env, CLAUDE_PROJECT_DIR: project },
			stdio: ["pipe", "pipe", "inherit"],
		});
		let out = "";
		child.stdout.setEncoding("utf8").on("data", (d) => {
			out += d;
		});
		child.on("error", reject);
		child.on("close", () => resolve(out));
		child.stdin.end(
			JSON.stringify({ cwd: project, tool_name: "Write", tool_input: { file_path: file } }),
		);
	});
}

async function stop(input: Record<string, unknown> = {}): Promise<{
	decision?: string;
	reason?: string;
	systemMessage?: string;
}> {
	const r = await runHook(input);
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

	it("blocks when a changed contract has a failure, once per content", async () => {
		addSpec();
		addContract("member-holed");
		const first = await stop();
		expect(first.decision).toBe("block");
		expect(first.reason).toContain("member-holed.compact: 1 failure(s)");
		// X2: each item says what it means and what to do next.
		expect(first.reason).toContain("[fail-foreign-path]");
		expect(first.reason).toMatch(/Means: .+\n\s+Next: .+Membership in a group/);
		// The same content is not reported twice, so the hook never loops on a known result.
		expect(await stop()).toEqual({});
	}, 120_000);

	it("keeps its cache out of the project's git status", async () => {
		// A project whose .gitignore says nothing about the cache.
		writeFileSync(join(project, ".gitignore"), "node_modules/\n.fakebin/\n");
		addSpec();
		addContract("member-holed");
		await stop();
		const status = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], {
			cwd: project,
			encoding: "utf8",
		});
		expect(status).toContain("member-holed.compact");
		expect(status).not.toContain(".proofkit-cache");
	}, 120_000);

	it("checks every contract checked before again once the plugin's engine changed", async () => {
		addSpec();
		addContract("member-holed");
		expect((await stop()).decision).toBe("block");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(await stop()).toEqual({});
		// A plugin update brings another engine: the committed contract's old verdict no longer
		// applies, so it is checked again and said again, once.
		const plugin = join(project, ".fakebin", "plugin");
		cpSync(fileURLToPath(new URL("../../../plugins/proof-kit/", import.meta.url)), plugin, {
			recursive: true,
		});
		appendFileSync(join(plugin, "engine", "proofkit.mjs"), "\n// another engine\n");
		const updated = async () => {
			const r = await runHook({}, { CLAUDE_PLUGIN_ROOT: slash(plugin) });
			expect(r.status, r.stderr).toBe(0);
			return r.stdout.trim() ? JSON.parse(r.stdout) : {};
		};
		const r = await updated();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: 1 failure(s)");
		expect(r.reason).toContain("The plugin's engine changed since the last check");
		expect(r.reason?.match(/member-holed\.compact: 1 failure/g)).toHaveLength(1);
		expect(await updated()).toEqual({});
	}, 120_000);

	it("blocks when a changed contract has an untestable input and no failure", async () => {
		addSpec();
		addContract("issuer-fixed");
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("issuer-fixed.compact: 0 failure(s), 1 untestable input(s)");
		expect(r.reason).toMatch(/\[untestable-[a-z-]+\]/);
		expect(r.reason).not.toContain("[no guide row]");
		expect(r.reason).toMatch(/Next: .+/);
	}, 120_000);

	it("blocks when a changed contract does not compile, since it was not tested", async () => {
		addSpec();
		writeFileSync(join(project, "broken.compact"), "this is not compact\n");
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("broken.compact: does not compile");
		expect(r.reason).toContain("yourself to see the whole error, fix it");
		// The block asks Claude to compile in its own Bash call (compact-core counts only that).
		expect(r.reason).toContain("compile it yourself in its own Bash call");
	}, 120_000);

	it("leaves a Midnight project without a privacy spec alone: no run, no block, nothing written", async () => {
		addContract("member-holed");
		writeFileSync(join(project, "broken.compact"), "this is not compact\n");
		expect(await stop()).toEqual({});
		expect(existsSync(join(project, ".proofkit-cache"))).toBe(false);
		// Outside git too, with no last-run stamp: nothing is swept.
		rmSync(join(project, ".git"), { recursive: true, force: true });
		expect(await stop()).toEqual({});
		expect(existsSync(join(project, ".proofkit-cache"))).toBe(false);
	}, 120_000);

	it("checks only the contracts a spec judges, and never says a word about the others", async () => {
		mkdirSync(join(project, "app"));
		copyFileSync(
			join(sources, "member-holed.compact"),
			join(project, "app", "member-holed.compact"),
		);
		writeFileSync(join(project, "app", "broken.compact"), "this is not compact\n");
		mkdirSync(join(project, "spec"));
		copyFileSync(
			join(sources, "member-holed.compact"),
			join(project, "spec", "member-holed.compact"),
		);
		writeFileSync(
			join(project, "spec", "privacy-spec.json"),
			JSON.stringify({ version: 1, hidden: [] }),
		);
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("spec/member-holed.compact: 1 failure(s)");
		expect(r.reason).not.toContain("app/");
		expect(r.reason).not.toContain("[no-spec]");
	}, 120_000);

	it("does nothing with PROOFKIT_STOP_HOOK=off", async () => {
		addSpec();
		addContract("member-holed");
		const off = await runHook({}, { PROOFKIT_STOP_HOOK: "off" });
		expect(off.status, off.stderr).toBe(0);
		expect(off.stdout.trim()).toBe("");
		expect(existsSync(join(project, ".proofkit-cache"))).toBe(false);
		expect((await stop()).decision).toBe("block");
	}, 120_000);

	it("never looks in node_modules, hidden or build folders, or what .proofkit-ignore names", async () => {
		// Not ignored by git: git would list them all as untracked.
		writeFileSync(join(project, ".gitignore"), ".fakebin/\n");
		const place = (dir: string) => {
			mkdirSync(join(project, dir), { recursive: true });
			copyFileSync(
				join(sources, "member-holed.compact"),
				join(project, dir, "member-holed.compact"),
			);
			writeFileSync(
				join(project, dir, "privacy-spec.json"),
				JSON.stringify({ version: 1, hidden: [] }),
			);
		};
		for (const dir of [
			"node_modules/some-lib",
			".hidden",
			"build",
			"dist/x",
			"vendor",
			"gen/out",
			"keep",
		])
			place(dir);
		writeFileSync(join(project, ".proofkit-ignore"), "# generated\ngen/\n");
		const only = (r: { reason?: string }) => {
			expect(r.reason).toContain("keep/member-holed.compact: 1 failure(s)");
			expect(r.reason?.match(/member-holed\.compact: 1 failure/g)).toHaveLength(1);
		};
		only(await stop());
		// The same outside git, at the first run there (no last-run stamp).
		rmSync(join(project, ".git"), { recursive: true, force: true });
		rmSync(join(project, ".proofkit-cache"), { recursive: true });
		only(await stop());
	}, 120_000);

	it("attacks at most PROOFKIT_STOP_MAX contracts in one stop and says which wait for the next", async () => {
		aliasContracts({
			a1: "member-holed",
			a2: "member-holed",
			a3: "member-holed",
			a4: "member-holed",
		});
		addSpec();
		for (const n of ["a1", "a2", "a3", "a4"])
			copyFileSync(join(sources, "member-holed.compact"), join(project, `${n}.compact`));
		const first = await stop();
		expect(first.reason?.match(/a\d\.compact: 1 failure/g)).toEqual([
			"a1.compact: 1 failure",
			"a2.compact: 1 failure",
			"a3.compact: 1 failure",
		]);
		expect(first.reason).toContain(
			"1 more contract(s) with a spec were not checked in this stop (at most 3 per stop; PROOFKIT_STOP_MAX sets it): a4.compact.",
		);
		const second = await stop();
		expect(second.reason?.match(/a\d\.compact: 1 failure/g)).toEqual(["a4.compact: 1 failure"]);
		expect(second.reason).not.toContain("were not checked in this stop");
		expect(await stop()).toEqual({});
		// Outside git, the first run (no last-run stamp) takes the same three, then the rest.
		rmSync(join(project, ".git"), { recursive: true, force: true });
		rmSync(join(project, ".proofkit-cache"), { recursive: true });
		const one = await runHook({}, { PROOFKIT_STOP_MAX: "1" });
		const r = JSON.parse(one.stdout);
		expect(r.reason?.match(/a\d\.compact: 1 failure/g)).toEqual(["a1.compact: 1 failure"]);
		expect(r.reason).toContain("3 more contract(s) with a spec were not checked in this stop");
		expect(r.reason).toContain("a2.compact, a3.compact, a4.compact");
		expect(existsSync(join(project, ".proofkit-cache", "stop-gate", "last-run"))).toBe(false);
		const rest = await stop();
		expect(rest.reason?.match(/a\d\.compact: 1 failure/g)).toHaveLength(3);
		expect(existsSync(join(project, ".proofkit-cache", "stop-gate", "last-run"))).toBe(true);
		expect(await stop()).toEqual({});
	}, 120_000);

	it("starts no new contract once the stop's time budget is spent, and says which wait", async () => {
		aliasContracts({ b1: "member-holed", b2: "member-holed", b3: "member-holed" });
		addSpec();
		for (const n of ["b1", "b2", "b3"])
			copyFileSync(join(sources, "member-holed.compact"), join(project, `${n}.compact`));
		// A budget of 0 s is spent before the loop starts: the first contract still runs.
		const spent = { PROOFKIT_STOP_BUDGET: "0" };
		const first = JSON.parse((await runHook({}, spent)).stdout);
		expect(first.reason?.match(/b\d\.compact: 1 failure/g)).toEqual(["b1.compact: 1 failure"]);
		expect(first.reason).toContain(
			"2 more contract(s) with a spec were not checked in this stop (no new contract is started after 0 s, so the stop ends inside its 30 s timeout; PROOFKIT_STOP_BUDGET sets it): b2.compact, b3.compact. They are checked at the next stop",
		);
		expect(first.reason).not.toContain("at most 3 per stop");
		const second = JSON.parse((await runHook({}, spent)).stdout);
		expect(second.reason?.match(/b\d\.compact: 1 failure/g)).toEqual(["b2.compact: 1 failure"]);
		expect(second.reason).toContain("1 more contract(s) with a spec were not checked");
		// With the default budget the rest goes in one stop.
		const rest = await runHook({}, { PROOFKIT_STOP_BUDGET: "" });
		const r = JSON.parse(rest.stdout);
		expect(r.reason?.match(/b\d\.compact: 1 failure/g)).toEqual(["b3.compact: 1 failure"]);
		expect(r.reason).not.toContain("were not checked in this stop");
		expect(await stop()).toEqual({});
	}, 120_000);

	it("on a native Windows shell says WSL in one line and does nothing else", async () => {
		addSpec();
		addContract("member-holed");
		for (const shell of ["MINGW64_NT-10.0", "MSYS_NT-10.0", "CYGWIN_NT-10.0"]) {
			writeFileSync(join(bin, "uname"), `#!/usr/bin/env bash\necho ${shell}\n`, { mode: 0o755 });
			const r = await runHook({});
			expect(r.status).toBe(0);
			expect(r.stdout).toBe("");
			expect(r.stderr.trim()).toBe(
				"proof-kit: native Windows is not supported; run Claude Code inside WSL.",
			);
		}
		expect(existsSync(join(project, ".proofkit-cache"))).toBe(false);
	}, 120_000);

	it("lets a clean contract, a committed contract and a reattempt through", async () => {
		addSpec();
		addContract("member-fixed");
		// Not blocked.
		const clean = await stop();
		expect(clean.decision).toBeUndefined();
		expect(JSON.stringify(clean)).not.toContain("[no-spec]");
		// Committed with its own spec before any stop: not changed, so not checked.
		mkdirSync(join(project, "other"));
		copyFileSync(
			join(sources, "member-holed.compact"),
			join(project, "other", "member-holed.compact"),
		);
		writeFileSync(
			join(project, "other", "privacy-spec.json"),
			JSON.stringify({ version: 1, hidden: [] }),
		);
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(await stop()).toEqual({});
		// A reattempt is checked but never blocked; the next stop tells Claude.
		writeFileSync(join(project, "broken.compact"), "x\n");
		const again = await stop({ stop_hook_active: true });
		expect(again.decision).toBeUndefined();
		expect(again.systemMessage).toContain("broken.compact: does not compile");
		const next = await stop();
		expect(next.decision).toBe("block");
		expect(next.reason).toContain("broken.compact: does not compile");
		expect(await stop()).toEqual({});
	}, 120_000);

	it("checks a reattempt, so the map shows the fix in the same turn", async () => {
		// FAQ 12/12: after the block Claude fixed the contract, but the reattempt was not checked,
		// so the map stayed red until the end of the next turn.
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\nif grep -q HOLED "$2"; then name=member-holed; else name=owner-fixed; fi\ncp -r "$FAKE_BUILDS/$name/." "$3/"\n',
			{ mode: 0o755 },
		);
		const clean = readFileSync(join(sources, "owner-fixed.compact"), "utf8");
		const holed = `${readFileSync(join(sources, "member-holed.compact"), "utf8")}\n// HOLED\n`;
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		writeFileSync(join(project, "a-x.compact"), holed);
		expect((await stop()).reason).toContain("a-x.compact: 1 failure(s)");
		expect(readFileSync(join(project, "privacy-map.html"), "utf8")).toContain('"failures":1');
		// Fixed in the same turn: the reattempt redraws the map, and passes.
		writeFileSync(join(project, "a-x.compact"), clean);
		const fixed = await stop({ stop_hook_active: true });
		expect(fixed.decision).toBeUndefined();
		const page = readFileSync(join(project, "privacy-map.html"), "utf8");
		expect(page).toContain('"failures":0');
		expect(page).not.toContain('"failures":1');
		expect(await stop()).toEqual({});
		// A fix that still fails: shown on the map and to the user now, to Claude at the next stop.
		writeFileSync(join(project, "a-x.compact"), `${holed}// again\n`);
		expect((await stop()).decision).toBe("block");
		writeFileSync(join(project, "a-x.compact"), `${holed}// still\n`);
		const still = await stop({ stop_hook_active: true });
		expect(still.decision).toBeUndefined();
		expect(still.systemMessage).toContain("still not clean");
		expect(still.systemMessage).toContain("a-x.compact: 1 failure(s)");
		expect(readFileSync(join(project, "privacy-map.html"), "utf8")).toContain('"failures":1');
		const next = await stop();
		expect(next.decision).toBe("block");
		expect(next.reason).toContain("a-x.compact: 1 failure(s)");
		expect(await stop()).toEqual({});
	}, 120_000);

	it("drops what a reattempt left pending once the contract is put back to checked contents", async () => {
		// Codex review of PR 27: the reattempt's problem stayed pending, and a contract put back to
		// contents checked before skipped the check, so the next stop blocked with the old problem.
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\nif grep -q BROKEN "$2"; then echo "error: syntax" >&2; exit 1; fi\ncp -r "$FAKE_BUILDS/owner-fixed/." "$3/"\n',
			{ mode: 0o755 },
		);
		const clean = readFileSync(join(sources, "owner-fixed.compact"), "utf8");
		addSpec();
		writeFileSync(join(project, "a-x.compact"), clean);
		expect((await stop()).decision).toBeUndefined();
		writeFileSync(join(project, "a-x.compact"), `${clean}\n// BROKEN\n`);
		const broken = await stop({ stop_hook_active: true });
		expect(broken.systemMessage).toContain("a-x.compact: does not compile");
		writeFileSync(join(project, "a-x.compact"), clean);
		const back = await stop();
		expect(back.decision).toBeUndefined();
		expect(JSON.stringify(back)).not.toContain("does not compile");
	}, 120_000);

	it("tells the user once, without blocking, when a spec judges no contract while contracts have none", async () => {
		// Codex review of PR 27: only the spec's own check can say the spec was not applied.
		mkdirSync(join(project, "src"));
		copyFileSync(join(sources, "owner-fixed.compact"), join(project, "src", "owner-fixed.compact"));
		expect(await stop()).toEqual({});
		mkdirSync(join(project, "plan"));
		writeFileSync(join(project, "plan", "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		const r = await stop();
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain(
			"plan/privacy-spec.json judges no contract (no contract field), and these contracts have no spec, so this hook does not check them: src/owner-fixed.compact",
		);
		expect(await stop()).toEqual({});
	}, 120_000);

	it("does not check a deleted contract that a deleted spec judged", async () => {
		// Codex review of PR 27: the last run's table still listed the deleted contract.
		mkdirSync(join(project, "src"));
		mkdirSync(join(project, "plan"));
		copyFileSync(
			join(sources, "member-holed.compact"),
			join(project, "src", "member-holed.compact"),
		);
		writeFileSync(
			join(project, "plan", "privacy-spec.json"),
			JSON.stringify({ contract: "src/member-holed.compact", hidden: [] }),
		);
		expect((await stop()).decision).toBe("block");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		rmSync(join(project, "src", "member-holed.compact"));
		rmSync(join(project, "plan", "privacy-spec.json"));
		const r = await stop();
		expect(r.decision).toBeUndefined();
		expect(JSON.stringify(r)).not.toContain("does not compile");
		// No spec left: the next stop does nothing.
		expect(await stop()).toEqual({});
	}, 120_000);

	it("drops a spec-not-applied warning once the spec judges the contract it names", async () => {
		// Codex review of PR 27: a reattempt's warning stayed pending after the contract the spec
		// names was written, though neither the spec nor the other contract changed.
		aliasContracts({ a: "owner-fixed", b: "owner-fixed" });
		const clean = readFileSync(join(sources, "owner-fixed.compact"), "utf8");
		mkdirSync(join(project, "plan"));
		writeFileSync(
			join(project, "plan", "privacy-spec.json"),
			JSON.stringify({ contract: "b.compact", hidden: [] }),
		);
		writeFileSync(join(project, "a.compact"), clean);
		const warned = await stop({ stop_hook_active: true });
		expect(warned.decision).toBeUndefined();
		expect(warned.systemMessage).toContain(
			'plan/privacy-spec.json judges no contract (its contract field: "b.compact")',
		);
		expect(warned.systemMessage).not.toContain("a.compact:");
		writeFileSync(join(project, "b.compact"), clean);
		const r = await stop();
		expect(r.decision).toBeUndefined();
		expect(JSON.stringify(r)).not.toContain("judges no contract");
	}, 120_000);

	it("keeps the results on the map when the spec is saved again unchanged", async () => {
		// FAQ 12/12: the map hook drew every value back to "not run yet", and nothing changed in git,
		// so the Stop hook never put the results back.
		addContract("member-holed");
		const spec = JSON.stringify({ hidden: [] });
		writeFileSync(join(project, "privacy-spec.json"), spec);
		expect((await stop()).decision).toBe("block");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		writeFileSync(join(project, "privacy-spec.json"), spec);
		const said = await saved(join(project, "privacy-spec.json"));
		expect(said).toContain("already checked for these exact contents (member-holed.compact)");
		const page = readFileSync(join(project, "privacy-map.html"), "utf8");
		expect(page).not.toContain('"pending":true');
		expect(page).toContain('"failures":1');
		expect(await stop()).toEqual({});
		// No result kept (a fresh clone): drawn from the spec, and the next stop checks the
		// contract though git lists nothing as changed.
		rmSync(join(project, ".proofkit-cache"), { recursive: true });
		writeFileSync(join(project, "privacy-spec.json"), spec);
		expect(await saved(join(project, "privacy-spec.json"))).toContain("not run yet");
		expect(readFileSync(join(project, "privacy-map.html"), "utf8")).toContain('"pending":true');
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: 1 failure(s)");
		expect(readFileSync(join(project, "privacy-map.html"), "utf8")).toContain('"failures":1');
		expect(await stop()).toEqual({});
	}, 120_000);

	it("judges a contract with the spec in another folder that names it", async () => {
		// FAQ 12/12: the engine only looked beside the contract, so the hole passed (no spec, every
		// disclose declared) and the map beside the spec stayed "not run yet".
		mkdirSync(join(project, "contracts"));
		mkdirSync(join(project, "plan"));
		copyFileSync(
			fileURLToPath(new URL("./fixtures/branch_unread.compact", import.meta.url)),
			join(project, "contracts", "branch_unread.compact"),
		);
		writeFileSync(
			join(project, "plan", "privacy-spec.json"),
			JSON.stringify({ contract: "contracts/branch_unread.compact", ...pinSpec }),
		);
		const run = await runHook({}, { FAKE_BUILDS: managed });
		expect(run.status, run.stderr).toBe(0);
		const r = JSON.parse(run.stdout);
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("contracts/branch_unread.compact: 1 failure(s)");
		expect(r.reason).toContain("[fail-exposed] run · witness:pin");
		expect(r.reason).not.toContain("[no-spec]");
		expect(r.reason).toContain(
			"- plan/privacy-map.html (results of contracts/branch_unread.compact)",
		);
		expect(readFileSync(join(project, "plan", "privacy-map.html"), "utf8")).toContain(
			'"failures":1',
		);
	}, 120_000);

	it("finds the spec by the file name the plan gave, and a second spec named after the contract", async () => {
		mkdirSync(join(project, "src"));
		copyFileSync(
			fileURLToPath(new URL("./fixtures/branch_unread.compact", import.meta.url)),
			join(project, "src", "branch_unread.compact"),
		);
		// The plan named the file before the code landed in src/.
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({ contract: "branch_unread.compact", ...pinSpec }),
		);
		const first = JSON.parse((await runHook({}, { FAKE_BUILDS: managed })).stdout);
		expect(first.reason).toContain("src/branch_unread.compact: 1 failure(s)");
		expect(first.reason).not.toContain("[no-spec]");
		expect(first.reason).toContain("- privacy-map.html (results of src/branch_unread.compact)");
		// A spec named after the contract, beside it, comes first and gets its own map.
		rmSync(join(project, "privacy-spec.json"));
		writeFileSync(join(project, "src", "branch_unread.privacy-spec.json"), JSON.stringify(pinSpec));
		const second = JSON.parse((await runHook({}, { FAKE_BUILDS: managed })).stdout);
		expect(second.reason).toContain("src/branch_unread.compact: 1 failure(s)");
		expect(second.reason).not.toContain("[no-spec]");
		expect(second.reason).toContain("- src/branch_unread.privacy-map.html");
		expect(readFileSync(join(project, "src", "branch_unread.privacy-map.html"), "utf8")).toContain(
			'"failures":1',
		);
	}, 120_000);

	it("does not check a contract without a spec while a spec in the project judges no contract", async () => {
		mkdirSync(join(project, "contracts"));
		mkdirSync(join(project, "plan"));
		copyFileSync(
			fileURLToPath(new URL("./fixtures/branch_unread.compact", import.meta.url)),
			join(project, "contracts", "branch_unread.compact"),
		);
		writeFileSync(join(project, "plan", "privacy-spec.json"), JSON.stringify(pinSpec));
		const run = await runHook({}, { FAKE_BUILDS: managed });
		const r = JSON.parse(run.stdout);
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain(
			"plan/privacy-spec.json judges no contract (no contract field), and these contracts have no spec, so this hook does not check them: contracts/branch_unread.compact",
		);
		expect(r.systemMessage).toContain('set its "contract" field to that contract\'s path');
		expect(r.systemMessage).not.toContain("failure(s)");
		// Once the spec names the contract, it is judged with it.
		writeFileSync(
			join(project, "plan", "privacy-spec.json"),
			JSON.stringify({ contract: "contracts/branch_unread.compact", ...pinSpec }),
		);
		const fixed = JSON.parse((await runHook({}, { FAKE_BUILDS: managed })).stdout);
		expect(fixed.reason).toContain("[fail-exposed] run · witness:pin");
		expect(fixed.reason).not.toContain("judges no contract");
	}, 120_000);

	it("checks a contract again after a run that was cut short (hook timeout)", async () => {
		addSpec();
		addContract("member-holed");
		// The hook is killed mid-check, as Claude Code does when its timeout passes.
		const killed = await runHook({}, { KILL_HOOK: "1" });
		expect(killed.stdout.trim()).toBe("");
		const next = await stop();
		expect(next.decision).toBe("block");
		expect(next.reason).toContain("member-holed.compact: 1 failure(s)");
	}, 120_000);

	it("says once, without blocking, why changed contracts were skipped (no compact-runtime)", async () => {
		rmSync(join(project, "node_modules"), { recursive: true });
		const quiet = await stop();
		expect(quiet).toEqual({});
		addSpec();
		expect(await stop()).toEqual({});
		addContract("member-holed");
		const r = await stop();
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain("1 changed contract(s) with a privacy spec were not checked");
		// The runtime the plugin's compact-toolchain.txt names for its compiler.
		expect(r.systemMessage).toContain(
			"npm install @midnight-ntwrk/compact-runtime@0.21.0 in the project (the runtime Compact compiler 0.36.1 output needs",
		);
		expect(await stop()).toEqual({});
	}, 120_000);

	it("says once, without blocking, that no compiler was found, and checks once there is one", async () => {
		addSpec();
		addContract("member-holed");
		const missing = await runHook({}, { COMPACTC: `${slash(bin)}/no-such-compactc` });
		expect(missing.status, missing.stderr).toBe(0);
		const r = JSON.parse(missing.stdout);
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain("were not checked: no Compact compiler was found");
		// Not recorded as checked: with the compiler, the same contents are tested.
		const next = await stop();
		expect(next.decision).toBe("block");
		expect(next.reason).toContain("member-holed.compact: 1 failure(s)");
	}, 120_000);

	it("says a contract beside a changed spec was skipped too (no compact-runtime)", async () => {
		addContract("member-holed");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		rmSync(join(project, "node_modules"), { recursive: true });
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		const r = await stop();
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain("1 changed contract(s) with a privacy spec were not checked");
	}, 120_000);

	it("finds the project's runtime in a parent node_modules (a monorepo)", async () => {
		// The project is a folder of a workspace whose runtime is installed at the top.
		const app = join(project, "packages", "app");
		mkdirSync(app, { recursive: true });
		cpSync(join(project, "node_modules"), join(project, "workspace-modules"), {
			recursive: true,
			verbatimSymlinks: true,
		});
		rmSync(join(project, "node_modules"), { recursive: true });
		const top = join(project, "node_modules");
		cpSync(join(project, "workspace-modules"), top, { recursive: true, verbatimSymlinks: true });
		rmSync(join(project, "workspace-modules"), { recursive: true });
		copyFileSync(join(sources, "member-holed.compact"), join(app, "member-holed.compact"));
		writeFileSync(join(app, "privacy-spec.json"), JSON.stringify({ version: 1, hidden: [] }));
		const run = await runHook({}, { CLAUDE_PROJECT_DIR: slash(app) });
		expect(run.status, run.stderr).toBe(0);
		const r = JSON.parse(run.stdout);
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: 1 failure(s)");
	}, 120_000);

	it("checks a contract again when only its spec changed, in a project without git", async () => {
		rmSync(join(project, ".git"), { recursive: true, force: true });
		addSpec();
		addContract("member-holed");
		expect((await stop()).decision).toBe("block");
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:memberSecret" }], mayReveal: [] }),
		);
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: 1 failure(s)");
		expect(r.reason).not.toContain("[no-spec]");
	}, 120_000);

	it("fills the plan map beside the spec with the run results, and leaves projects without a spec alone", async () => {
		addContract("member-holed");
		expect(await stop()).toEqual({});
		expect(existsSync(join(project, "privacy-map.html"))).toBe(false);

		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("The plan map was redrawn with these results");
		expect(r.reason).toContain("- privacy-map.html");
		const page = readFileSync(join(project, "privacy-map.html"), "utf8");
		// Results, not the plan-only page, and it can reload an open page.
		expect(page).not.toContain('"pending":true');
		expect(page).toContain('"failures":');
		expect(existsSync(join(project, ".proofkit-cache", "privacy-map.html.live.js"))).toBe(true);
		expect(existsSync(join(project, "privacy-map.html.live.js"))).toBe(false);
	}, 120_000);

	it("never lets a clean contract's map cover a failure beside the same spec", async () => {
		// Codex review C7: one map per folder used to be redrawn per contract, so the last one
		// checked won (owner-fixed is checked after member-holed).
		addContract("member-holed");
		addContract("owner-fixed");
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: 1 failure(s)");
		expect(r.reason).toContain(
			"- privacy-map.html (results of member-holed.compact; one map per spec",
		);
		expect(r.reason).toContain("among member-holed.compact, owner-fixed.compact");
		expect(r.reason?.match(/- privacy-map\.html/g)).toHaveLength(1);
		const page = readFileSync(join(project, "privacy-map.html"), "utf8");
		expect(page).toContain("member-holed.compact");
		expect(page).toContain('"failures":1');
	}, 120_000);

	it("draws the map from the spec alone once the contract stops compiling", async () => {
		// Codex review C8: an old result must not read as the current one.
		addContract("member-holed");
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		await stop();
		expect(readFileSync(join(project, "privacy-map.html"), "utf8")).not.toContain('"pending":true');
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\necho "error: syntax" >&2\nexit 1\n',
			{
				mode: 0o755,
			},
		);
		writeFileSync(
			join(project, "member-holed.compact"),
			`${readFileSync(join(project, "member-holed.compact"), "utf8")}\n// edited\n`,
		);
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: does not compile, so it was not tested");
		expect(r.reason).toContain("drawn from the spec alone, every value not run yet");
		expect(readFileSync(join(project, "privacy-map.html"), "utf8")).toContain('"pending":true');
		// Put back to the contents checked before: not said again, but the map shows its
		// result again instead of the spec alone.
		copyFileSync(join(sources, "member-holed.compact"), join(project, "member-holed.compact"));
		expect(await stop()).toEqual({});
		const page = readFileSync(join(project, "privacy-map.html"), "utf8");
		expect(page).not.toContain('"pending":true');
		expect(page).toContain('"failures":1');
	}, 120_000);

	it("keeps the result of a/b.compact apart from a_b.compact", async () => {
		// Their kept results once shared one name, so the clean one covered the failure beside
		// the spec. Under C sorting x/ runs first and x_ second, as in that report.
		aliasContracts({ "x_member-holed": "owner-fixed" });
		mkdirSync(join(project, "x"));
		copyFileSync(join(sources, "member-holed.compact"), join(project, "x", "member-holed.compact"));
		copyFileSync(join(sources, "owner-fixed.compact"), join(project, "x_member-holed.compact"));
		writeFileSync(join(project, "x", "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		const run = await runHook({}, { LC_ALL: "C" });
		expect(run.status, run.stderr).toBe(0);
		const r = JSON.parse(run.stdout);
		expect(r.reason).toContain("x/member-holed.compact: 1 failure(s)");
		expect(r.reason).toContain("- x/privacy-map.html (results of x/member-holed.compact)");
		expect(readFileSync(join(project, "x", "privacy-map.html"), "utf8")).toContain('"failures":1');
	}, 120_000);

	it("shows the contract the hook asks to check over a clean one beside it", async () => {
		// a-quiet (owner-fixed) is clean; member-fixed has no failure but values the engine did
		// not try. Both exit 0, and the first on a tie used to win.
		aliasContracts({ "a-quiet": "owner-fixed" });
		copyFileSync(join(sources, "owner-fixed.compact"), join(project, "a-quiet.compact"));
		addContract("member-fixed");
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		const r = await stop();
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain("member-fixed.compact: no failure; check these");
		expect(r.systemMessage).toContain(
			"- privacy-map.html (results of member-fixed.compact; one map per spec",
		);
	}, 120_000);

	it("still shows a failure and draws its map when the run was cut short after it", async () => {
		// A run killed in b/ has recorded a/ as checked without showing a/'s failure or drawing
		// its map (the maps are drawn after the loop); the next run skips a/ and must still do both.
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\ncase "$2" in b/*) [ -z "$KILL_HOOK" ] || kill -9 "$PPID" ;; esac\nname=$(basename "$2" .compact)\ncp -r "$FAKE_BUILDS/$name/." "$3/"\n',
			{ mode: 0o755 },
		);
		for (const [dir, name] of [
			["a", "member-holed"],
			["b", "owner-fixed"],
		]) {
			mkdirSync(join(project, dir));
			copyFileSync(join(sources, `${name}.compact`), join(project, dir, `${name}.compact`));
			writeFileSync(join(project, dir, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		}
		const killed = await runHook({}, { KILL_HOOK: "1" });
		expect(killed.stdout.trim()).toBe("");
		expect(existsSync(join(project, "a", "privacy-map.html"))).toBe(false);
		const next = await stop();
		expect(next.decision).toBe("block");
		expect(next.reason).toContain("a/member-holed.compact: 1 failure(s)");
		expect(next.reason).toContain("- a/privacy-map.html (results of a/member-holed.compact)");
		expect(readFileSync(join(project, "a", "privacy-map.html"), "utf8")).toContain('"failures":1');
		expect(existsSync(join(project, "b", "privacy-map.html"))).toBe(true);
		// Shown once: the same contents do not block again.
		expect(await stop()).toEqual({});
	}, 120_000);

	it("shows the result of a contract's current contents after it is put back", async () => {
		// a-x is clean, then fails, then is put back to its clean contents, which are not
		// checked again; a change beside it must not redraw the map with a-x's old failure.
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\nif grep -q HOLED "$2"; then name=member-holed; else name=owner-fixed; fi\ncp -r "$FAKE_BUILDS/$name/." "$3/"\n',
			{ mode: 0o755 },
		);
		const clean = readFileSync(join(sources, "owner-fixed.compact"), "utf8");
		const holed = `${readFileSync(join(sources, "member-holed.compact"), "utf8")}\n// HOLED\n`;
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		writeFileSync(join(project, "a-x.compact"), clean);
		await stop();
		writeFileSync(join(project, "a-x.compact"), holed);
		expect((await stop()).reason).toContain("a-x.compact: 1 failure(s)");
		writeFileSync(join(project, "a-x.compact"), clean);
		writeFileSync(join(project, "b-y.compact"), clean);
		await stop();
		const page = readFileSync(join(project, "privacy-map.html"), "utf8");
		expect(page).toContain('"failures":0');
		expect(page).not.toContain('"failures":1');
	}, 120_000);

	it("redraws the map when a contract is put back to its committed contents", async () => {
		// Clean and committed, then a failure, then put back with git checkout: git no longer
		// lists the contract as changed, but the map must not keep showing the failure.
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\nif grep -q HOLED "$2"; then name=member-holed; else name=owner-fixed; fi\ncp -r "$FAKE_BUILDS/$name/." "$3/"\n',
			{ mode: 0o755 },
		);
		const clean = readFileSync(join(sources, "owner-fixed.compact"), "utf8");
		const holed = `${readFileSync(join(sources, "member-holed.compact"), "utf8")}\n// HOLED\n`;
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ hidden: [] }));
		writeFileSync(join(project, "a-x.compact"), clean);
		await stop();
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		writeFileSync(join(project, "a-x.compact"), holed);
		expect((await stop()).reason).toContain("a-x.compact: 1 failure(s)");
		expect(readFileSync(join(project, "privacy-map.html"), "utf8")).toContain('"failures":1');
		git("checkout", "--", "a-x.compact");
		expect(await stop()).toEqual({});
		const page = readFileSync(join(project, "privacy-map.html"), "utf8");
		expect(page).toContain('"failures":0');
		expect(page).not.toContain('"failures":1');
	}, 120_000);

	it("checks a contract the engine could not run again once the compiler or runtime changed", async () => {
		// A runtime that does not match the compiler leaves the contract untested. The fix the
		// hook asks for (install the matching runtime, or another compiler) does not change the
		// contract, so its contents alone must not keep it from being checked again.
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\nif [ "$1" = --version ]; then cat "$FAKE_DIR/version"; exit 0; fi\nname=$(basename "$2" .compact)\ncp -r "$FAKE_BUILDS/$name/." "$3/"\nif [ -e "$FAKE_DIR/broken" ]; then echo "throw new Error(\'Version mismatch: compiled code expects 9.9.9, runtime is 0.21.0\');" > "$3/contract/index.js"; fi\n',
			{ mode: 0o755 },
		);
		writeFileSync(join(bin, "version"), "0.37.0\n");
		writeFileSync(join(bin, "broken"), "");
		addSpec();
		copyFileSync(join(sources, "member-holed.compact"), join(project, "member-holed.compact"));
		const env = { FAKE_DIR: slash(bin) };
		const first = await runHook({}, env);
		expect(JSON.parse(first.stdout).reason).toContain("the engine could not run");
		// Nothing changed: not blocked again.
		expect((await runHook({}, env)).stdout.trim()).toBe("");
		// The compiler changed (compact update 0.36.0): checked again, and now it runs.
		writeFileSync(join(bin, "version"), "0.36.0\n");
		rmSync(join(bin, "broken"));
		const again = await runHook({}, env);
		expect(JSON.parse(again.stdout).reason).toContain("member-holed.compact: 1 failure(s)");
	}, 120_000);

	it("keeps that retry for a committed contract until it finishes", async () => {
		// Committed, so git does not list it: only the retry brings it back. A retry cut short
		// (hook timeout) must still be there at the next stop.
		writeFileSync(
			join(bin, "fake-compactc"),
			'#!/usr/bin/env bash\nif [ "$1" = --version ]; then cat "$FAKE_DIR/version"; exit 0; fi\n[ ! -e "$FAKE_DIR/kill" ] || kill -9 "$PPID"\nname=$(basename "$2" .compact)\ncp -r "$FAKE_BUILDS/$name/." "$3/"\nif [ -e "$FAKE_DIR/broken" ]; then echo "throw new Error(\'Version mismatch\');" > "$3/contract/index.js"; fi\n',
			{ mode: 0o755 },
		);
		writeFileSync(join(bin, "version"), "0.37.0\n");
		writeFileSync(join(bin, "broken"), "");
		addSpec();
		copyFileSync(join(sources, "member-holed.compact"), join(project, "member-holed.compact"));
		const env = { FAKE_DIR: slash(bin) };
		expect(JSON.parse((await runHook({}, env)).stdout).reason).toContain(
			"the engine could not run",
		);
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		writeFileSync(join(bin, "version"), "0.36.0\n");
		rmSync(join(bin, "broken"));
		writeFileSync(join(bin, "kill"), "");
		expect((await runHook({}, env)).status).not.toBe(0);
		rmSync(join(bin, "kill"));
		const again = await runHook({}, env);
		expect(JSON.parse(again.stdout).reason).toContain("member-holed.compact: 1 failure(s)");
		// Finished: not retried again.
		expect((await runHook({}, env)).stdout.trim()).toBe("");
	}, 120_000);

	it("rebuilds a kept result that is gone, without saying it again", async () => {
		// Only the last 8 contents of a contract keep their result. A checked contract whose
		// result is gone must not drop out of the map, so a clean one beside it covers it.
		aliasContracts({ "a-x": "member-holed", "b-y": "owner-fixed" });
		copyFileSync(join(sources, "member-holed.compact"), join(project, "a-x.compact"));
		writeFileSync(join(project, "privacy-spec.json"), JSON.stringify({ version: 1, hidden: [] }));
		expect((await stop()).reason).toContain("a-x.compact: 1 failure(s)");
		rmSync(join(project, ".proofkit-cache", "stop-gate", "reports"), { recursive: true });
		copyFileSync(join(sources, "owner-fixed.compact"), join(project, "b-y.compact"));
		expect(await stop()).toEqual({});
		const page = readFileSync(join(project, "privacy-map.html"), "utf8");
		expect(page).toContain("a-x.compact");
		expect(page).toContain('"failures":1');
	}, 120_000);

	it("blocks a value read only on a branch the base run did not take", async () => {
		// Codex review C2: the base run takes the flag branch, so the base run never reads pin.
		// The engine runs the circuit again with the flag flipped and attacks pin from that run.
		copyFileSync(
			fileURLToPath(new URL("./fixtures/branch_unread.compact", import.meta.url)),
			join(project, "branch_unread.compact"),
		);
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({
				hidden: [{ input: "witness:pin", why: "pin" }],
				mayReveal: [
					{ circuit: "run", input: "witness:flag", kind: "value", why: "mode" },
					{ circuit: "run", input: "witness:flag", kind: "path", why: "mode" },
				],
			}),
		);
		const run = await runHook(
			{},
			{ FAKE_BUILDS: slash(fileURLToPath(new URL("./fixtures/managed/", import.meta.url))) },
		);
		expect(run.status, run.stderr).toBe(0);
		const r = JSON.parse(run.stdout);
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("branch_unread.compact: 1 failure(s)");
		expect(r.reason).toContain("[fail-exposed] run · witness:pin");
		expect(await stop()).toEqual({});
	}, 120_000);

	it("blocks when a hidden value of the spec was read in no run", async () => {
		// pin is read only behind a passphrase no generated value matches, so no run reads it.
		copyFileSync(
			fileURLToPath(new URL("./fixtures/gap_branch_never.compact", import.meta.url)),
			join(project, "gap_branch_never.compact"),
		);
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:pin", why: "pin" }] }),
		);
		const run = await runHook(
			{},
			{ FAKE_BUILDS: slash(fileURLToPath(new URL("./fixtures/managed/", import.meta.url))) },
		);
		expect(run.status, run.stderr).toBe(0);
		const r = JSON.parse(run.stdout);
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("gap_branch_never.compact: 0 failure(s), 1 untestable input(s)");
		expect(r.reason).toContain("[untestable-unread] run · witness:pin");
		expect(await stop()).toEqual({});
	}, 120_000);

	it("checks the contract again when the spec beside it changes, and shows the lines it allows", async () => {
		addContract("member-holed");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(await stop()).toEqual({});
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
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("member-holed.compact: 1 failure(s)");
		expect(r.reason).toContain("privacy-spec.json changed and allows more");
		expect(r.reason).toContain('+ act · witness:memberSecret · fact · "is a member" · (why: test)');
		expect(r.reason).not.toContain("[no-spec]");
		// The same spec and contract are not reported twice.
		expect(await stop()).toEqual({});
	}, 120_000);

	it("finds the contract beside a changed spec in a folder with spaces and Korean letters", async () => {
		const dir = join(project, "내 계약");
		mkdirSync(dir);
		copyFileSync(join(sources, "member-holed.compact"), join(dir, "member-holed.compact"));
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(await stop()).toEqual({});
		writeFileSync(
			join(dir, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:memberSecret" }], mayReveal: [] }),
		);
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("내 계약/member-holed.compact: 1 failure(s)");
		expect(r.reason).not.toContain("was deleted");
	}, 120_000);

	it("treats contract names with a leading dash, quotes or $() as names, never as options or code", async () => {
		aliasContracts({ "-lead": "member-holed" });
		addSpec();
		copyFileSync(join(sources, "member-holed.compact"), join(project, "-lead.compact"));
		copyFileSync(
			join(sources, "member-holed.compact"),
			join(project, "a $(touch pwned) 'q'.compact"),
		);
		const r = await stop();
		expect(r.decision).toBe("block");
		expect(r.reason).toContain("- -lead.compact: 1 failure(s)");
		// The fake compiler knows no build for the other name, so it reads as not compiled.
		expect(r.reason).toContain("- a $(touch pwned) 'q'.compact: does not compile");
		expect(existsSync(join(project, "pwned"))).toBe(false);
	}, 120_000);

	it("stops checking the contracts whose spec was deleted, and says so once", async () => {
		addContract("member-holed");
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:memberSecret" }], mayReveal: [] }),
		);
		expect((await stop()).decision).toBe("block");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(await stop()).toEqual({});
		rmSync(join(project, "privacy-spec.json"));
		const r = await stop();
		expect(r.decision).toBeUndefined();
		expect(r.systemMessage).toContain(
			"privacy-spec.json was deleted: the contracts it judged have no spec now, so this hook no longer checks them",
		);
		expect(r.systemMessage).not.toContain("failure(s)");
		expect(await stop()).toEqual({});
	}, 120_000);

	it("checks the contract beside a changed spec again after a run that was cut short", async () => {
		addContract("member-holed");
		git("add", "-A");
		git("commit", "-q", "-m", "x");
		expect(await stop()).toEqual({});
		writeFileSync(
			join(project, "privacy-spec.json"),
			JSON.stringify({ hidden: [{ input: "witness:memberSecret" }], mayReveal: [] }),
		);
		const killed = await runHook({}, { KILL_HOOK: "1" });
		expect(killed.stdout.trim()).toBe("");
		const next = await stop();
		expect(next.decision).toBe("block");
		expect(next.reason).toContain("member-holed.compact: 1 failure(s)");
	}, 120_000);
});
