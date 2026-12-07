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
 * What each result in a proof-kit attack report means for the app, and what to do next.
 *
 * Reads the engine's JSON report (`attack --json`) and gives one line per failure,
 * untestable circuit or input, and note that needs a person, each with a row of
 * GUIDE: a plain meaning and one next action. It never decides a verdict: it only
 * sorts what the report already says. The rows are documented, with the same ids, in
 * skills/proof-attack/references/next-steps.md; a test keeps the two in step.
 *
 *   node next-steps.mjs report.json [--json]
 *
 * Exit 0, or 4 when some item matched no row (the guide needs a new row).
 */

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** One row per kind of result. `{circuit}` and `{input}` are filled in. */
export const GUIDE = {
	"fail-exposed": {
		meaning: "Anyone reading the chain sees {input} of {circuit} as it is.",
		next: 'If it may be public, record it in privacy-spec.json `mayReveal` with the reason (/proof:spec). If not, apply "Hide a value: salted commitment", or "Reveal only a fact" when only a property is needed.',
	},
	"fail-recoverable": {
		meaning:
			"{input} of {circuit} is behind a hash or commitment, but anyone can find it by trying candidates against what is on chain.",
		next: 'Apply "Hide a value: salted commitment": a fresh nonce per value, kept by the user. Being listed in `mayReveal` does not cover this.',
	},
	"fail-recoverable-direct": {
		meaning:
			"{circuit} puts a value made one-to-one from {input} on chain (not a hash), so anyone can work back to {input}.",
		next: 'If {input} may be public, record it in privacy-spec.json `mayReveal` (`kind: "value"`) with the reason. If not, apply "Hide a value: salted commitment", or "Reveal only a fact" when only a property is needed.',
		ko: {
			meaning:
				"{circuit} 단계가 {input} 값을 일대일로 바꾼 값(해시 아님)을 체인에 올려, 거꾸로 계산해 {input} 값을 되찾을 수 있음",
			next: '공개해도 되는 값이면 privacy-spec.json mayReveal에 kind "value"로 이유와 함께 기록. 아니면 "Hide a value: salted commitment" 패턴, 조건만 필요하면 "Reveal only a fact" 패턴 적용',
		},
	},
	"fail-partial": {
		meaning:
			"The chain shows a property of {input} in {circuit}: different values give different public results, though some look the same.",
		next: 'If that property is meant to be public, record it as `kind: "fact"` in `mayReveal`. If not, apply "Reveal only a fact" and disclose only the yes/no the design needs.',
	},
	"fail-partial-hash": {
		meaning:
			"A hash or commitment of {input} in {circuit} goes on chain, and values that share a property give the same record, so the property can be read from it.",
		next: 'Listing the fact in `mayReveal` does not clear this: a value recovered through a hash fails even when allowed. Apply "Hide a value: salted commitment" (a fresh nonce per value), or "Reveal only a fact" to disclose the yes/no directly instead of through the hash.',
		ko: {
			meaning:
				"{input} 값의 해시·커밋이 체인에 오르고, 같은 성질의 값이면 같은 기록이 되어 그 성질이 드러남 ({circuit} 단계)",
			next: 'mayReveal에 fact로 기록해도 해결 안 됨(해시에서 되찾은 값은 허용돼도 실패). "Hide a value: salted commitment" 패턴으로 값마다 새 nonce, 또는 "Reveal only a fact" 패턴으로 해시 대신 참·거짓을 직접 공개',
		},
	},
	"fail-path": {
		meaning:
			"Which ledger cell {circuit} touches, or which steps it runs, depends on {input}, so a watcher learns it.",
		next: 'Apply "Do not choose ledger cells by a hidden value".',
	},
	"fail-split-read": {
		meaning:
			"{circuit} reads {input} more than once, so a user can pass the check with one value and use a different one.",
		next: 'Apply "Read a secret witness once": read it into a local value once, then check and use that value.',
	},
	"fail-foreign-path": {
		meaning:
			"{circuit} accepts the Merkle path of another member's leaf, so a caller can act as a member without being one.",
		next: 'Apply "Membership in a group": compute the leaf in the circuit from the caller\'s own secret and check the path against that leaf.',
	},
	"public-declared": {
		meaning:
			"{circuit} puts {input} (or a fact about it) on chain on purpose (the code discloses it), and no privacy-spec.json says whether that is intended.",
		next: "Write privacy-spec.json with /proof:spec so the engine can tell an intended disclosure from a leak.",
	},
	"public-spec": {
		meaning: "{circuit} puts {input} on chain, and privacy-spec.json `mayReveal` allows it.",
		next: "Nothing, unless the reason in the spec no longer holds.",
	},
	"untestable-circuit": {
		meaning:
			"{circuit} could not be run from the engine's setup, so nothing in it was tested. This is not a pass.",
		next: "Read the error in the reason. Usually the circuit needs an earlier call or a second user. Check its inputs by hand with the design check (proof:proof-spec, design-tips Part B) and say so in the report.",
	},
	"untestable-type": {
		meaning:
			"The engine cannot build values of the type of {input} in {circuit}, so it was not varied. This is not a pass.",
		next: "Check this input by hand with the design check (proof:proof-spec, design-tips Part B) and list it as untested.",
	},
	"untestable-rejected": {
		meaning:
			"{circuit} rejects every other value of {input}, so the engine could not vary it. A check may bind it, but that was not shown. This is not a pass.",
		next: "Find the check that rejects other values and confirm it ties the input to something the contract or an issuer vouches for (bound by, in circuit-design.md).",
	},
	"untestable-run-cap": {
		meaning:
			"The run limit for {circuit} was reached before every attack run on {input} happened. This is not a pass.",
		next: "Run /proof:attack again with a larger `--budget` (the run limit is the budget plus 2000).",
	},
	"untestable-budget": {
		meaning:
			"{input} of {circuit} looks guessable, but it was not found within the candidates tried. It may still be found with more tries. This is not a pass.",
		next: "Give the value's real range in privacy-spec.json (`range`), or run again with a larger `--budget`.",
	},
	"untestable-hash-log": {
		meaning:
			"The engine could not recognize the compiled contract's runtime import, so it could not tell hashes from plain values for {input} in {circuit}. This is not a pass.",
		next: "Compile with Compact compiler 0.36.0 and the matching @midnight-ntwrk/compact-runtime, then run again.",
	},
	"note-assumed-entropy": {
		meaning:
			"{input} of {circuit} goes on chain as a hash or tag, and the engine assumed from its name and type that it cannot be guessed. Recovery was not tried.",
		next: "If the value is not truly random (a date, an id number, a small count), give its range in privacy-spec.json (`range`) and run again.",
	},
	"note-tag": {
		meaning:
			"{input} of {circuit} goes on chain as a tag that is the same every time for the same value, so two actions with the same value can be linked.",
		next: 'If these actions must not be linkable, apply "One action per member, unlinkable: scoped nullifier". Otherwise nothing.',
	},
	"note-setup-follow": {
		meaning:
			"{input} of {circuit} could only be varied together with the setup calls before it, so a leak through a value those calls wrote cannot be seen.",
		next: "Check by hand whether the earlier call writes {input} (or something made from it) to the ledger.",
	},
	"note-setup-wrote": {
		meaning:
			"The value that differed in {circuit} equals a value an earlier setup call wrote, so this may be that write read back, or a real leak of {input}.",
		next: "Check by hand which ledger cell holds it. The verdict stands until then.",
	},
	"note-t2-only": {
		meaning:
			"{circuit} rejects every other whole value of {input}, so only the split-read test ran on it, and it showed the reads are not tied together (the failure above). Exposure and recovery were not tested on this input.",
		next: "Fix the split-read failure first, then run /proof:attack again so the whole-value tests can run.",
		ko: {
			meaning:
				"{circuit} 단계가 {input} 자리의 다른 값을 모두 거절해 나눠 읽기 시험만 실행, 그 시험에서 읽기끼리 묶이지 않음이 드러남(위 실패). 노출·복원 시험은 이 값에 미실행",
			next: "나눠 읽기 실패를 먼저 고친 뒤 /proof:attack을 다시 실행해 값 전체 시험까지 확인",
		},
	},
	"verifier-missing": {
		meaning:
			"{input} is shared with {party} in the spec, but no circuit puts a masked or hashed value of it on chain, so {party} has nothing to check what it receives against.",
		next: 'Apply "Keep what a verifier will re-check" or "Show the verifier only".',
	},
	"unchecked-spec": {
		meaning:
			"The spec entry {input} is not checked by any attack in this engine (linking, accepted leakage and vouching are planned).",
		next: "Review it by hand with the design check (proof:proof-spec, design-tips Part B) and list it as untested.",
	},
	"stop-compile": {
		meaning: "{input} changed and does not compile, so it was not tested.",
		next: "Fix the compile error, then let the check run again (or run /proof:attack).",
	},
	"stop-engine": {
		meaning: "{input} changed and the engine could not run on it, so it was not tested.",
		next: "Read the engine error. If it says @midnight-ntwrk/compact-runtime is missing, run `npm install @midnight-ntwrk/compact-runtime` in the project.",
	},
};

/** The row for an untestable reason, or null. */
function untestableRow(reason) {
	const r = reason ?? "";
	if (/hash logging unavailable/.test(r)) return "untestable-hash-log";
	if (/cannot build values of type/.test(r)) return "untestable-type";
	if (/not recovered within \d+ candidates/.test(r)) return "untestable-budget";
	if (/run cap reached/.test(r)) return "untestable-run-cap";
	if (/every varied run failed/.test(r)) return "untestable-rejected";
	return null;
}

function findingRow(f) {
	if (f.failure) {
		if (f.kind === "UNBOUND") return f.attack === "T2" ? "fail-split-read" : "fail-foreign-path";
		if (f.where === "path") return "fail-path";
		// The kind decides the row; hash provenance only matters when the kind does not say it.
		if (f.kind === "RECOVERABLE")
			return f.derived === "hash" ? "fail-recoverable" : "fail-recoverable-direct";
		if (f.kind === "PARTIAL") return f.derived === "hash" ? "fail-partial-hash" : "fail-partial";
		if (f.kind === "EXPOSED") return f.derived === "hash" ? "fail-recoverable" : "fail-exposed";
		return null;
	}
	if (!f.onChain) return undefined;
	if (f.disclosure === "spec") return "public-spec";
	if (f.disclosure === "declared") return "public-declared";
	if (f.kind === "TAG") return f.evidence?.entropyAssumed ? "note-assumed-entropy" : "note-tag";
	return undefined;
}

/**
 * Every item of the report that a person should read, with its row.
 * `row` is null when no row matches; such an item still appears, so it is never dropped.
 */
export function classify(report) {
	const items = [];
	const add = (row, circuit, input, extra = {}) => items.push({ row, circuit, input, ...extra });
	for (const u of report.units ?? []) {
		if (u.status === "untestable") {
			add(/^base run failed/.test(u.reason ?? "") ? "untestable-circuit" : null, u.circuit, null, {
				reason: u.reason,
			});
			continue;
		}
		for (const i of u.inputs ?? []) {
			if (i.status === "untestable") {
				add(untestableRow(i.reason), u.circuit, i.input, { reason: i.reason });
			} else if (i.reason) {
				if (/setup calls following this input/.test(i.reason))
					add("note-setup-follow", u.circuit, i.input, { reason: i.reason });
				if (/tested by T2/.test(i.reason))
					add("note-t2-only", u.circuit, i.input, { reason: i.reason });
			}
			for (const f of i.findings ?? []) {
				const row = findingRow(f);
				if (row !== undefined)
					add(row, u.circuit, i.input, { kind: f.kind, where: f.where, detail: f.detail });
				if (f.evidence?.setupWrote) add("note-setup-wrote", u.circuit, i.input, { kind: f.kind });
			}
		}
	}
	for (const v of report.verifierChecks ?? [])
		if (v.status === "missing") add("verifier-missing", null, v.input, { party: v.shareWith });
	for (const s of report.uncheckedSpec ?? []) add("unchecked-spec", null, s);
	return items;
}

function fill(text, item) {
	return text
		.replaceAll("{circuit}", item.circuit ?? "the contract")
		.replaceAll("{input}", item.input ?? "its inputs")
		.replaceAll("{party}", item.party ?? "the verifier");
}

/** One item as text: what happened, what it means, what to do. */
export function describe(item) {
	const where = [item.circuit, item.input].filter(Boolean).join(" · ");
	if (!item.row) return `- [no guide row] ${where}${item.reason ? ` (${item.reason})` : ""}`;
	const g = GUIDE[item.row];
	const reason = item.reason && /^untestable/.test(item.row) ? `\n  Reason: ${item.reason}` : "";
	return `- [${item.row}] ${where}\n  Means: ${fill(g.meaning, item)}${reason}\n  Next: ${fill(g.next, item)}`;
}

/** Items sorted failures first, then untestable, then notes. */
export function guideText(report, { failuresOnly = false } = {}) {
	const order = (row) =>
		row === null ? 0 : row.startsWith("fail-") ? 1 : row.startsWith("untestable") ? 2 : 3;
	const items = classify(report)
		.filter((i) => !failuresOnly || i.row === null || /^(fail-|untestable)/.test(i.row))
		.filter((i) => i.row !== "public-spec")
		.sort((a, b) => order(a.row) - order(b.row));
	return items.map(describe).join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const args = process.argv.slice(2);
	const file = args.find((a) => !a.startsWith("--"));
	if (!file) {
		process.stderr.write("usage: next-steps.mjs <report.json> [--json] [--failures-only]\n");
		process.exit(2);
	}
	const report = JSON.parse(readFileSync(file, "utf8"));
	const items = classify(report);
	if (args.includes("--json")) process.stdout.write(`${JSON.stringify(items, null, 2)}\n`);
	else {
		const text = guideText(report, { failuresOnly: args.includes("--failures-only") });
		if (text) process.stdout.write(`${text}\n`);
	}
	process.exit(items.some((i) => i.row === null) ? 4 : 0);
}
