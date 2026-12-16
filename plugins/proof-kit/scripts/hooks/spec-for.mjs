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
 * Which spec judges each contract of a project, shared by the Stop hook and the map hook so
 * both read the same result for the same contents.
 *
 * A contract is judged with the first of:
 *   1. <name>.privacy-spec.json beside it (a second spec in one folder, as for pass.compact),
 *   2. privacy-spec.json beside it (what the engine finds by itself),
 *   3. a spec elsewhere in the project whose "contract" field names it: a path from the project
 *      root or from the spec's folder, or, when no file is at that path, the same file name
 *      (the plan named the file before the code landed in another folder).
 * The engine is given that spec with --spec. A spec no contract resolves to is an orphan: a
 * contract judged without a spec while an orphan exists was judged without the user's promise,
 * which the Stop hook reports instead of passing.
 *
 * A contract's kept result (reports/<key>/<hash>) is keyed by its path and by the contents of
 * the contract, its spec and the plugin's engine, as the Stop hook records them.
 *
 * Skipped, so neither hook ever looks there: folders whose name starts with "." and the
 * folders the Midnight-project gate skips (node_modules, target, dist, build, vendor, Library),
 * and every path a pattern in .proofkit-ignore at the project root matches. That file takes one
 * pattern per line ("#" starts a comment), matched against the path from the project root:
 * "*" and "?" stay within one folder name, "**" crosses folders, a pattern with no "/" (or only
 * a trailing one) matches a file or folder of that name at any depth, a leading "/" anchors it
 * at the root, and a folder that matches skips everything under it.
 *
 *   node spec-for.mjs <project-root>
 * prints one line per contract, "C<TAB>contract<TAB>spec" (spec empty when none), then one per
 * orphan, "O<TAB>spec<TAB>its contract field". Paths are relative to the root, with "/".
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { isAbsolute, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";

// The folders the Midnight-project gate (_common.sh) skips, besides every hidden one.
const SKIP = new Set(["node_modules", "target", "dist", "build", "vendor", "Library"]);
const SPEC = "privacy-spec.json";
export const IGNORE_FILE = ".proofkit-ignore";
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** One .proofkit-ignore pattern as a test on a path from the root ("a/b/c.compact"). */
function globTest(line) {
	let p = line.trim();
	const anchored = p.startsWith("/");
	p = p.replace(/^\/+/, "").replace(/\/+$/, "");
	if (!p) return null;
	let re = "";
	for (let i = 0; i < p.length; i++) {
		const ch = p[i];
		if (ch === "*" && p[i + 1] === "*") {
			// "**/" is any number of folders; "**" alone is anything.
			if (p[i + 2] === "/") {
				re += "(?:.*/)?";
				i += 2;
			} else {
				re += ".*";
				i += 1;
			}
		} else if (ch === "*") re += "[^/]*";
		else if (ch === "?") re += "[^/]";
		else re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	// No "/" inside: a name at any depth. Otherwise a path from the root.
	const rx = new RegExp(anchored || p.includes("/") ? `^${re}$` : `(?:^|/)${re}$`);
	return (path) => rx.test(path);
}

/** The patterns of <root>/.proofkit-ignore as one test (none: nothing is ignored). */
export function ignoreTest(root) {
	let text = "";
	try {
		text = readFileSync(join(root, IGNORE_FILE), "utf8");
	} catch {}
	const tests = text
		.split(/\r?\n/)
		.filter((l) => l.trim() && !l.trim().startsWith("#"))
		.map(globTest)
		.filter(Boolean);
	return (path) => tests.some((t) => t(path));
}

/** Every .compact and *privacy-spec.json under root (relative, "/"), sorted. */
function walk(root) {
	const contracts = [];
	const specs = [];
	const ignored = ignoreTest(root);
	const stack = [""];
	while (stack.length) {
		const rel = stack.pop();
		let entries;
		try {
			entries = readdirSync(join(root, rel), { withFileTypes: true });
		} catch {
			continue;
		}
		for (const e of entries) {
			const p = rel ? `${rel}/${e.name}` : e.name;
			if (ignored(p)) continue;
			if (e.isDirectory()) {
				if (!SKIP.has(e.name) && !e.name.startsWith(".")) stack.push(p);
				continue;
			}
			let file = e.isFile();
			if (e.isSymbolicLink()) {
				try {
					file = statSync(join(root, p)).isFile();
				} catch {}
			}
			if (!file) continue;
			if (e.name.endsWith(".compact")) contracts.push(p);
			else if (e.name.endsWith(SPEC)) specs.push(p);
		}
	}
	return { contracts: contracts.sort(byCode), specs: specs.sort(byCode) };
}

const inDir = (dir, name) => (dir === "." ? name : `${dir}/${name}`);

/** The contract field of a spec, as a path relative to the root and to the spec's folder. */
function named(root, spec) {
	let field = "";
	try {
		const c = JSON.parse(readFileSync(join(root, spec), "utf8"))?.contract;
		if (typeof c === "string") field = c.trim();
	} catch {}
	if (!field) return { field, paths: [] };
	const f = field.replace(/\\/g, "/");
	const fromRoot = isAbsolute(field) ? relative(root, field).replace(/\\/g, "/") : f;
	const paths = [posix.normalize(fromRoot), posix.normalize(posix.join(posix.dirname(spec), f))]
		.map((p) => p.replace(/^\.\//, ""))
		.filter((p) => !p.startsWith("../"));
	return { field, paths, base: posix.basename(f) };
}

/** { links: Map contract -> spec ("" when none), orphans: [{ spec, field }] } for a project. */
export function resolveAll(root) {
	const { contracts, specs } = walk(root);
	const have = new Set(contracts);
	const specSet = new Set(specs);
	const fields = new Map(specs.map((s) => [s, named(root, s)]));
	const links = new Map();
	for (const c of contracts) {
		const dir = posix.dirname(c);
		const own = inDir(dir, `${posix.basename(c, ".compact")}.${SPEC}`);
		const beside = inDir(dir, SPEC);
		let spec = specSet.has(own) ? own : specSet.has(beside) ? beside : "";
		if (!spec) spec = specs.find((s) => fields.get(s).paths.includes(c)) ?? "";
		if (!spec)
			spec =
				specs.find((s) => {
					const n = fields.get(s);
					return n.base === posix.basename(c) && !n.paths.some((p) => have.has(p));
				}) ?? "";
		links.set(c, spec);
	}
	const used = new Set(links.values());
	const orphans = specs
		.filter((s) => !used.has(s))
		.map((s) => ({ spec: s, field: fields.get(s).field }));
	return { links, orphans };
}

/** The contracts a spec judges, sorted. */
export function contractsOf(links, spec) {
	return [...links].filter(([, s]) => s === spec).map(([c]) => c);
}

/** The Stop hook's name for a contract path (a/b and a_b differ). */
export function contractKey(contract) {
	return contract
		.replace(/\.compact$/, "")
		.replace(/_/g, "_u")
		.replace(/\//g, "_s")
		.replace(/ /g, "_w");
}

const ENGINE = fileURLToPath(new URL("../../engine/proofkit.mjs", import.meta.url));

/**
 * The hash a contract's result is kept under (the Stop hook's chash): the contract, its spec
 * and the engine that judged them, so a result of another engine is never shown.
 */
export function contractHash(root, contract, spec) {
	const h = createHash("sha256");
	for (const f of [contract, spec]) {
		const p = join(root, f);
		if (f && existsSync(p)) h.update(readFileSync(p));
	}
	if (existsSync(ENGINE)) h.update(readFileSync(ENGINE));
	return h.digest("hex");
}

/**
 * The kept result the Stop hook would draw a spec's map from, for the current contents: the
 * contract that most needs attention (highest rank, first on a tie) among those checked with
 * these contents. `missing` lists the contracts of the spec with no kept result for them.
 */
export function keptResult(root, spec) {
	const { links } = resolveAll(root);
	const contracts = contractsOf(links, spec);
	const reports = join(root, ".proofkit-cache", "stop-gate", "reports");
	let best = null;
	const missing = [];
	for (const c of contracts) {
		const kept = join(reports, contractKey(c), contractHash(root, c, spec));
		let rank = 0;
		try {
			rank = Number.parseInt(readFileSync(`${kept}.rank`, "utf8"), 10) || 0;
		} catch {
			missing.push(c);
			continue;
		}
		if (!best || rank > best.rank) best = { contract: c, rank, kept };
	}
	const report = best && existsSync(`${best.kept}.json`) ? `${best.kept}.json` : null;
	return { contracts, pick: best?.contract ?? null, rank: best?.rank ?? 0, report, missing };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = process.argv[2] ?? ".";
	const { links, orphans } = resolveAll(root);
	const lines = [...links].map(([c, s]) => `C\t${c}\t${s}`);
	for (const o of orphans) lines.push(`O\t${o.spec}\t${o.field}`);
	process.stdout.write(lines.length ? `${lines.join("\n")}\n` : "");
}
