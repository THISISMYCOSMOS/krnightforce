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
 * This is what makes the map follow the planning talk: /proof:spec saves the spec as a
 * draft after each agreed step (the story, then a place per value), and every save lands
 * on the page without anyone running /proof:map.
 *
 * A spec that changed has not been run yet, so the page is drawn from the spec alone and
 * every value reads 실행 전; results come back when the contract is attacked again (the
 * Stop hook redraws the same page with its report). Never blocks and never decides anything:
 * on any problem it says so in one line and exits 0.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PLAN_MAP = fileURLToPath(new URL("../plan-map.mjs", import.meta.url));

/** The map file that belongs to a spec file: privacy-map.html in the same folder. */
export function mapPathFor(specPath) {
	const name = basename(specPath);
	// A second spec in one folder (pass.privacy-spec.json) gets its own map (pass.privacy-map.html).
	const prefix = name.slice(0, -"privacy-spec.json".length);
	return join(dirname(specPath), `${prefix}privacy-map.html`);
}

/** Redraw the plan map of one spec file. Returns what to tell Claude, or null to stay silent. */
export function redraw(specPath) {
	if (!basename(specPath).endsWith("privacy-spec.json") || !existsSync(specPath)) return null;
	let spec;
	try {
		spec = JSON.parse(readFileSync(specPath, "utf8"));
	} catch {
		return `proof-kit: ${specPath} is not valid JSON, so the plan map was not redrawn. Fix the file; the map redraws when it is saved again.`;
	}
	const out = mapPathFor(specPath);
	const first = !existsSync(out);
	const run = spawnSync(process.execPath, [PLAN_MAP, "--spec", specPath, "--out", out, "--live"], {
		encoding: "utf8",
	});
	if (run.status !== 0)
		return `proof-kit: the plan map could not be redrawn (${(run.stderr ?? "").split("\n")[0]}).`;
	const steps = (spec?.story?.steps ?? []).length;
	const placed = new Set([
		...(spec?.hidden ?? []).map((h) => h.input),
		...(spec?.mayReveal ?? []).map((m) => m.input),
	]).size;
	const state = `${steps} plan step(s), ${placed} value(s) with a place, all 실행 전 (not run yet)`;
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
		const said = redraw(path);
		if (said)
			process.stdout.write(
				JSON.stringify({
					hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: said },
				}),
			);
	});
}
