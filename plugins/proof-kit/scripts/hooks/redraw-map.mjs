#!/usr/bin/env node
// This file is part of krnightforce.
// Copyright (C) 2026 krnightforce contributors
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

/**
 * PostToolUse hook (Write|Edit): when a privacy-spec.json is written, redraw the plan map
 * beside it (privacy-map.html, with --live so an open page reloads itself).
 *
 * This is what makes the map follow the planning talk: /proof-kit:spec saves the spec as a
 * draft after each agreed step (the story, then a place per value), and every save lands
 * on the page without anyone running /proof-kit:map.
 *
 * A spec that changed has not been run yet, so the page is drawn from the spec alone and
 * every value reads "not run yet"; results come back when the contract is attacked again (the
 * Stop hook redraws the same page with its report). A spec saved with contents the Stop hook
 * already checked (saved again unchanged, or put back) keeps the results it kept for them,
 * instead of turning every value back to "not run yet". When the spec judges contracts with no kept
 * result for the current contents, the spec is listed in maps.want, so the next stop checks
 * them even if git lists nothing as changed. Never blocks and never decides anything: on any
 * problem it says so in one line and exits 0.
 */

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keptResult } from "./spec-for.mjs";

const PLAN_MAP = fileURLToPath(new URL("../plan-map.mjs", import.meta.url));

/** The map file that belongs to a spec file: privacy-map.html in the same folder. */
export function mapPathFor(specPath) {
	const name = basename(specPath);
	// A second spec in one folder (pass.privacy-spec.json) gets its own map (pass.privacy-map.html).
	const prefix = name.slice(0, -"privacy-spec.json".length);
	return join(dirname(specPath), `${prefix}privacy-map.html`);
}

/**
 * The kept result to draw a spec's map from (null for none), as the Stop hook would pick it.
 * A spec outside the project root, or any error, means none: the map is drawn from the spec.
 */
function kept(specPath, root) {
	if (!root) return null;
	const rel = relative(root, specPath).replace(/\\/g, "/");
	if (rel.startsWith("../") || isAbsolute(rel)) return null;
	try {
		const k = keptResult(root, rel);
		if (k.missing.length) {
			const state = join(root, ".proofkit-cache", "stop-gate");
			mkdirSync(state, { recursive: true });
			// The cache is ours, not the user's: keep it out of their git status and commits.
			const ignore = join(root, ".proofkit-cache", ".gitignore");
			if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
			// Once per spec: the list is read at every stop and cleared only by one that
			// finished, so a spec saved many times must not grow it.
			const want = join(state, "maps.want");
			let listed = [];
			try {
				listed = readFileSync(want, "utf8").split("\n");
			} catch {}
			if (!listed.includes(rel)) appendFileSync(want, `${rel}\n`);
		}
		return k.pick ? k : null;
	} catch {
		return null;
	}
}

/**
 * Redraw the plan map of one spec file. `root` is the project root the Stop hook keeps its
 * results under. Returns what to tell Claude, or null to stay silent.
 */
export function redraw(specPath, root) {
	if (!basename(specPath).endsWith("privacy-spec.json") || !existsSync(specPath)) return null;
	let spec;
	try {
		spec = JSON.parse(readFileSync(specPath, "utf8"));
	} catch {
		return `proof-kit: ${specPath} is not valid JSON, so the plan map was not redrawn. Fix the file; the map redraws when it is saved again.`;
	}
	const out = mapPathFor(specPath);
	const first = !existsSync(out);
	const k = kept(specPath, root);
	const report = k?.report ? [k.report] : [];
	const run = spawnSync(
		process.execPath,
		[PLAN_MAP, "--spec", specPath, ...report, "--out", out, "--live"],
		{ encoding: "utf8" },
	);
	if (run.status !== 0)
		return `proof-kit: the plan map could not be redrawn (${(run.stderr ?? "").split("\n")[0]}).`;
	if (report.length)
		return `proof-kit: the plan map at ${out} was redrawn with the results already checked for these exact contents (${k.pick}); the spec and contracts are as they were when checked. The open page reloads by itself.`;
	const steps = (spec?.story?.steps ?? []).length;
	const placed = new Set([
		...(spec?.hidden ?? []).map((h) => h.input),
		...(spec?.mayReveal ?? []).map((m) => m.input),
	]).size;
	const state = `${steps} plan step(s), ${placed} value(s) with a place, all not run yet`;
	return first
		? `proof-kit: the plan map was drawn at ${out} (${state}). Tell the user once to open this file in a browser and keep it open: it redraws by itself each time the plan changes.`
		: `proof-kit: the plan map at ${out} was redrawn (${state}). The open page reloads by itself; do not ask the user to reopen it.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	let text = "";
	process.stdin.on("data", (d) => {
		text += d;
	});
	process.stdin.on("end", () => {
		let input = {};
		try {
			input = JSON.parse(text);
		} catch {}
		const file = input?.tool_input?.file_path;
		if (typeof file !== "string") return;
		const path = isAbsolute(file) ? file : resolve(input.cwd ?? process.cwd(), file);
		const said = redraw(path, process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
		if (said)
			process.stdout.write(
				JSON.stringify({
					hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: said },
				}),
			);
	});
}
