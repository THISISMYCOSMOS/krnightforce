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
 *   1. a spec whose "contract" field names it: a path from the spec's own folder, or an
 *      absolute path inside the project (what the user wrote wins over where a file happens
 *      to sit). A relative field is never also tried from the project root, so a package's
 *      spec that names its sibling never claims a root contract of the same name, which has
 *      no spec of its own and is left alone,
 *   2. <name>.privacy-spec.json beside it (a second spec in one folder, as for pass.compact),
 *   3. privacy-spec.json beside it (what the engine finds by itself),
 *   4. a spec whose "contract" field has the same file name, when nothing exists at the path
 *      it names, not even in a folder the walk skips (the plan named the file before the code
 *      landed in another folder).
 * The engine is given that spec with --spec. A spec no contract resolves to is an orphan, and
 * a spec that names a contract another spec judges (two "contract" fields naming one file, or
 * a field and a <name>.privacy-spec.json) is a conflict: both are listed, so the Stop hook can
 * say that a promise of the user's is applied to nothing.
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
 *   node spec-for.mjs <project-root> [--hash]
 * prints one line per contract, "C<TAB>contract<TAB>spec" (spec empty when none), then one per
 * orphan, "O<TAB>spec<TAB>its contract field", then one per conflict, "A<TAB>contract<TAB>spec
 * that judges it<TAB>spec that also names it". Paths are relative to the root, with "/".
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

/**
 * The contract field of a spec, as a path from the project root: a relative field is read from
 * the spec's folder only; an absolute one is taken as written (and dropped outside the root).
 */
function named(root, spec) {
	let field = "";
	try {
		const c = JSON.parse(readFileSync(join(root, spec), "utf8"))?.contract;
		if (typeof c === "string") field = c.trim();
	} catch {}
	if (!field) return { field, paths: [] };
	const f = field.replace(/\\/g, "/");
	const path = isAbsolute(field)
		? relative(root, field).replace(/\\/g, "/")
		: posix.join(posix.dirname(spec), f);
	const paths = [posix.normalize(path)]
		.map((p) => p.replace(/^\.\//, ""))
		.filter((p) => p !== ".." && !p.startsWith("../") && !isAbsolute(p));
	return { field, paths, base: posix.basename(f) };
}

/**
 * { links: Map contract -> spec ("" when none), orphans: [{ spec, field }],
 *   conflicts: [{ contract, spec, other }] } for a project.
 */
export function resolveAll(root) {
	const { contracts, specs } = walk(root);
	const specSet = new Set(specs);
	const fields = new Map(specs.map((s) => [s, named(root, s)]));
	// The path a field names exists (a file, even in a folder the walk skips): the same file
	// name elsewhere is then never taken for it.
	const namedExists = (n) =>
		n.paths.some((p) => {
			try {
				return statSync(join(root, p)).isFile();
			} catch {
				return false;
			}
		});
	const links = new Map();
	const conflicts = [];
	for (const c of contracts) {
		const dir = posix.dirname(c);
		const own = inDir(dir, `${posix.basename(c, ".compact")}.${SPEC}`);
		const beside = inDir(dir, SPEC);
		// Every spec that names this contract: by its field, or by its own file name.
		const claims = specs.filter((s) => fields.get(s).paths.includes(c));
		if (specSet.has(own) && !claims.includes(own)) claims.push(own);
		let spec = claims[0] ?? "";
		for (const other of claims.slice(1)) conflicts.push({ contract: c, spec, other });
		if (!spec && specSet.has(beside)) spec = beside;
		if (!spec)
			spec =
				specs.find((s) => {
					const n = fields.get(s);
					return n.base === posix.basename(c) && !namedExists(n);
				}) ?? "";
		links.set(c, spec);
	}
	const used = new Set(links.values());
	const orphans = specs
		.filter((s) => !used.has(s))
		.map((s) => ({ spec: s, field: fields.get(s).field }));
	return { links, orphans, conflicts };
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
	const args = process.argv.slice(2);
	const root = args.find((a) => !a.startsWith("--")) ?? ".";
	// --hash: each contract a spec judges gets its contractHash as a fourth field, so the Stop
	// hook hashes every judged contract in this one process.
	const hash = args.includes("--hash");
	const { links, orphans, conflicts } = resolveAll(root);
	const lines = [...links].map(([c, s]) =>
		hash && s ? `C\t${c}\t${s}\t${contractHash(root, c, s)}` : `C\t${c}\t${s}`,
	);
	for (const o of orphans) lines.push(`O\t${o.spec}\t${o.field}`);
	for (const a of conflicts) lines.push(`A\t${a.contract}\t${a.spec}\t${a.other}`);
	process.stdout.write(lines.length ? `${lines.join("\n")}\n` : "");
}
