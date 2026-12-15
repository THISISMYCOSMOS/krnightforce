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
 * The plan map: one HTML page that puts the user's privacy promise (privacy-spec.json)
 * next to what the engine's runs showed (attack --json reports).
 *
 *   1. My promise: every value in one of three places (my device only, proven as a
 *      condition only, public on chain), each with the run result beside it.
 *   2. Where the run differs from the promise, with what it means and the next step.
 *   3. What was not tested, always shown, so "no differences" never reads as "safe".
 *   4. Who checks each promise: Proof Kit's run, midnight-expert's review (an area only; its
 *      results are not read), or neither tool.
 *
 * Two reports (for example a holed and a fixed version, or two designs) can be switched.
 * With the spec and no report (right after /proof:spec) the page shows the promises only,
 * each marked 실행 전, so a plan is never read as checked before the engine ran.
 * It never decides a verdict: results come from the reports, meanings and next steps from
 * next-steps.mjs.
 *
 * While the plan is still being made the spec is a draft: a story with no places yet, then
 * places for some values. The page shows how far the plan has come (steps, values with a
 * place, values named in the story that have no place yet), so it can be redrawn after
 * every agreed step of /proof:spec.
 *
 * With --live the page reloads itself when the file is written again: a small stamp file
 * (<out>.live.js) is written beside it and the open page asks for it every two seconds.
 * A page opened from disk cannot read files, but it can load a script, so no server is needed.
 *
 *   node plan-map.mjs --spec privacy-spec.json [report.json [report-b.json]]
 *        [--title <a> [--title <b>]] [--out privacy-map.html] [--live]
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { GUIDE, classify, declaredInputs, fill, ledgerPathInputs, specRange } from "./next-steps.mjs";

const PLACES = [
	{ id: "device", label: "내 기기에만" },
	{ id: "fact", label: "조건만 증명" },
	{ id: "public", label: "체인에 공개" },
];

const PATH_FACT = "선택한 칸이나 갈래만 공개되고, 값은 숨겨짐";

/** Where the spec promises each input goes. */
export function promises(spec) {
	const out = new Map();
	const get = (input) => {
		if (!out.has(input))
			out.set(input, {
				input,
				places: new Set(),
				facts: [],
				circuits: [],
				// What each circuit may reveal ("" = any circuit), so a step shows only its own.
				at: {},
				share: null,
				assumed: false,
				why: null,
			});
		return out.get(input);
	};
	for (const h of spec?.hidden ?? []) {
		const p = get(h.input);
		p.hidden = true;
		if (h.shareWith) p.share = h.shareWith;
		// A place /proof:spec chose by its recommendation and the user has not confirmed.
		if (h.assumed) p.assumed = true;
		if (h.why) p.why = h.why;
	}
	for (const m of spec?.mayReveal ?? []) {
		const p = get(m.input);
		const at = p.at[m.circuit ?? ""] ?? { places: [], facts: [] };
		p.at[m.circuit ?? ""] = at;
		const place = m.kind === "fact" || m.kind === "path" ? "fact" : "public";
		if (!at.places.includes(place)) at.places.push(place);
		if (m.kind === "fact" && m.fact) at.facts.push(m.fact);
		if (m.kind === "path") at.facts.push(PATH_FACT);
		if (m.kind === "fact") {
			p.places.add("fact");
			if (m.fact) p.facts.push(m.fact);
		} else if (m.kind === "path") {
			// Only which ledger cell or branch it selects may leave, not the value itself.
			p.places.add("fact");
			p.path = true;
			if (!p.facts.includes(PATH_FACT)) p.facts.push(PATH_FACT);
		} else p.places.add("public");
		if (m.circuit && !p.circuits.includes(m.circuit)) p.circuits.push(m.circuit);
		if (m.assumed) p.assumed = true;
		if (m.why && !p.why) p.why = m.why;
	}
	for (const p of out.values()) if (p.hidden && p.places.size === 0) p.places.add("device");
	return [...out.values()];
}

/** What the runs of one report showed for one input, from its findings only. */
export function resultFor(report, input, places = new Set(), ranged = false) {
	const entries = [];
	for (const u of report.units ?? [])
		for (const i of u.inputs ?? [])
			if (i.input === input || i.input.startsWith(`${input}.`))
				entries.push({ circuit: u.circuit, i });
	if (entries.length === 0) {
		const down = (report.units ?? [])
			.filter((u) => u.status === "untestable")
			.map((u) => u.circuit);
		if (down.length > 0) return { st: "untested", text: "테스트 안 함 (단계 실행 실패)" };
		// The spec names it, but the compiled contract does not declare it: the plan and the
		// code no longer talk about the same value.
		const declared = declaredInputs(report);
		if (declared && !declared.has(input.replace(/\..*$/, "")))
			return { st: "gone", text: "코드에 없음" };
		// A Merkle path from the ledger is never an input of its own: the engine attacks the leaf
		// it proves and reports the path only when another member's path (T4) is accepted. Not
		// "not read": the report cannot tell whether it was read or whether T4 ran.
		if (ledgerPathInputs(report).has(input.replace(/\..*$/, "")))
			return { st: "untested", text: "테스트 안 함 (경로 값은 직접 공격하지 않음)" };
		// Declared (or the build cannot be read) but read by no circuit in this run: the engine
		// attacks what one base run reads, so a value read only in another branch was not tested.
		return { st: "untested", text: "테스트 안 함 (이번 실행에서 안 읽힘)" };
	}
	const findings = entries.flatMap((e) => e.i.findings ?? []);
	// The detail item is keyed by the input the engine reported (a leaf such as
	// witness:profile.age), so link to that, not to the spec's parent name.
	const failed = entries.find((e) => (e.i.findings ?? []).some((f) => f.failure));
	if (failed) return { st: "diff", text: "약속과 다름", id: failed.i.input };
	if (entries.some((e) => /not read in any run/.test(e.i.reason ?? "")))
		return { st: "untested", text: "테스트 안 함 (어느 실행에서도 안 읽힘)" };
	if (entries.some((e) => e.i.status === "untestable")) return { st: "untested", text: "테스트 안 함" };
	// Assumed high-entropy and not tried at all. One tried with a guessable value in its
	// place and not recovered reads like any other tag.
	if (findings.some((f) => f.evidence?.entropyAssumed && !f.evidence?.guessableStandIn))
		return { st: "untested", text: "테스트 안 함 (복원 시도 없음)" };
	const onChain = findings.filter((f) => f.onChain);
	// One-to-one on chain but not a hash output the engine saw: recovery was not tried, and
	// plain arithmetic (x * 2) can be worked back, so it is not shown hidden.
	if (onChain.some((f) => f.kind === "TAG" && f.derived === "direct"))
		return { st: "untested", text: "가려졌는지 미확인 (해시 없이 기록됨)" };
	// The spec gives it a range, but the engine took it from its name as a high-entropy secret:
	// the value it hid lay outside the range, so trying the range could not find it.
	if (
		ranged &&
		entries.some((e) => e.i.entropy === "secret") &&
		onChain.some((f) => f.kind === "TAG")
	)
		return { st: "untested", text: "테스트 안 함 (명세 범위로 시험 못 함)" };
	if (onChain.some((f) => f.disclosure === "spec")) return { st: "ok", text: "명세대로 공개" };
	if (onChain.some((f) => f.disclosure === "declared"))
		return { st: "ok", text: "코드에서 직접 공개" };
	const masked = places.has("public") ? "공개가 허용됐고 실제로는 가린 값만 기록됨" : "가린 값만 기록됨";
	if (onChain.some((f) => f.kind === "TAG"))
		return { st: "ok", text: `${masked} · 같은 값은 같은 기록을 남김` };
	if (onChain.some((f) => f.kind === "MASKED")) return { st: "ok", text: masked };
	return { st: "ok", text: "체인에 기록이 남지 않음" };
}

/**
 * The particle after a word: the first form after a final consonant, the second after a
 * vowel ("주체가", "방법이"). Digits read as Korean numbers; anything else gets "이(가)".
 */
export function josa(word, withFinal, withoutFinal) {
	const c = String(word ?? "").trim().slice(-1);
	const k = c.charCodeAt(0);
	if (k >= 0xac00 && k <= 0xd7a3) return (k - 0xac00) % 28 ? withFinal : withoutFinal;
	if (/[0-9]/.test(c)) return "013678".includes(c) ? withFinal : withoutFinal;
	return `${withFinal}(${withoutFinal})`;
}

/**
 * The page's fonts as @font-face rules with the files inlined, so the map looks the same
 * offline and after the HTML file is moved. Korean text is Pretendard (400, 500, 600),
 * a Latin-only name is Outfit (Midnight's brand font), code is JetBrains Mono. A missing
 * file only drops its rule: the font stacks fall back to system fonts.
 */
let fontCss = null;
export function fontFaces() {
	if (fontCss !== null) return fontCss;
	const dir = fileURLToPath(new URL("../assets/fonts/", import.meta.url));
	const face = (family, file, weight) => {
		const path = `${dir}${file}`;
		if (!existsSync(path)) return "";
		const data = readFileSync(path).toString("base64");
		return `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${data}) format("woff2");font-weight:${weight};font-style:normal;font-display:swap}\n`;
	};
	fontCss = [
		face("Pretendard", "Pretendard-Regular.subset.woff2", 400),
		face("Pretendard", "Pretendard-Medium.subset.woff2", 500),
		face("Pretendard", "Pretendard-SemiBold.subset.woff2", 600),
		face("Outfit", "Outfit-latin.woff2", "400 600"),
		face("JetBrains Mono", "JetBrainsMono-latin.woff2", "400 600"),
	].join("");
	return fontCss;
}

function labelOf(spec, input) {
	return spec?.story?.labels?.[input] ?? input.replace(/^(witness|arg):/, "");
}

/**
 * The step's name: the part of a plan sentence before its first condition. A comma inside
 * a number ("1회 2,000원 적립") is part of the name, not a break.
 */
export function stepName(does) {
	return String(does ?? "")
		.split(/,(?!\d)/)[0]
		.trim();
}

/** The step's name in the user's words: the part of `does` before its conditions. */
function stepOf(spec, circuit) {
	const does = spec?.story?.steps?.find((s) => s.circuit === circuit)?.does;
	return does ? stepName(does) : circuit;
}

/**
 * Everything the page shows for one report. With no report (right after /proof:spec, before
 * any engine run) it shows the promises only, each marked "실행 전": nothing is checked yet.
 */
export function view(spec, report, title, source = null) {
	const v = report ? runView(spec, report, title) : pendingView(spec, title, source);
	// The board draws one row per plan step with the values that move in it.
	v.flow = planExtras(spec, report).flow.map((f) => ({
		n: f.name,
		a: f.actor,
		s: f.seen,
		u: f.uses,
		off: f.off,
		c: f.circuit,
	}));
	v.who = checkers(spec, v);
	return v;
}

// midnight-expert as read on 2026-12-15 at commit 2ad0192 (2026-12-14). /audit-compact
// (compact-core) has an LLM reviewer walk compact-security/references/threat-catalog.md, which
// pulls the privacy items from compact-review/references/privacy-review.md, and confirms
// Critical/High findings through midnight-verify. It looks for code patterns and never reads
// privacy-spec.json. Proof Kit does not know whether it ran or what it found, so the map names
// only the area such a review covers, never that anything was checked there.
const MX = "midnight-expert 2ad0192";
const AUDIT = `${MX} compact-core /audit-compact`;
const PLACE_KO = { device: "비공개", fact: "조건만 증명", public: "공개" };

/**
 * Who checks each promise, in three groups:
 *   pk   · Proof Kit ran the contract and the result is on the map (or will be, before a run).
 *   mx   · Proof Kit did not check it, and midnight-expert's /audit-compact, when someone runs it,
 *          reviews that kind of code. Nothing of it is read here: an area, not a result.
 *   none · Neither tool checks it.
 * The promises are the values the spec places, the spec lines no attack reads (unlinkable,
 * vouchedBy, acceptedLeakage), and three that hold for every contract (marked so): who may call
 * each step, the proof server, and wallet and fee records.
 */
export function checkers(spec, v) {
	const pk = [];
	const mx = [];
	const none = [];
	const values = new Map();
	for (const pl of v.places ?? [])
		for (const x of pl.values) {
			if (!values.has(x.input)) values.set(x.input, { x, at: [] });
			values.get(x.input).at.push(PLACE_KO[pl.id] ?? pl.id);
		}
	// A value only the code has still has a run result (it can fail with no spec at all), so it
	// is listed too: otherwise the red count here and in the headline would disagree.
	for (const x of v.unlisted ?? []) if (!values.has(x.input)) values.set(x.input, { x, at: ["약속에 없음"] });
	for (const { x, at } of values.values()) {
		const text = String(x.result?.text ?? "").split(" · ").join(", ");
		if (x.result?.st === "untested")
			mx.push({
				id: x.input,
				name: x.label,
				sub: at.join(", "),
				state: `Proof Kit ${text}`,
				why: "Proof Kit이 이 값을 실행으로 확인하지 못했습니다. 비공개 값이 체인에 드러나는지는 /audit-compact의 개인정보 검토 항목입니다.",
				next: "midnight-expert의 /audit-compact로 계약을 검토하세요.",
				basis: `${AUDIT} · threat-catalog 9·10·16번, privacy-review`,
			});
		else
			pk.push({
				id: x.input,
				// The input the result belongs to: a parent and its leaf can share one difference.
				rid: x.result?.id ?? x.input,
				name: x.label,
				sub: at.join(", "),
				state: text,
				st: x.result?.st,
			});
	}
	for (const u of spec?.unlinkable ?? []) {
		const acts = (u.actions ?? []).map(String);
		const hits = (v.clues ?? []).filter((c) => (c.circ ?? []).some((k) => acts.includes(k))).length;
		mx.push({
			name: acts.map((a) => stepOf(spec, a)).join(" ↔ "),
			sub: "서로 연결되면 안 되는 동작",
			state: hits ? `Proof Kit 단서 ${hits}건, 연결 시험 없음` : "Proof Kit 연결 시험 없음",
			why: `${u.why ? `${u.why}. ` : ""}Proof Kit의 연결 공격(A3)은 아직 없습니다. 솔트 재사용, 커밋과 nullifier의 같은 도메인처럼 두 동작을 잇는 코드는 /audit-compact의 검토 항목입니다.`,
			next: "midnight-expert의 /audit-compact로 계약을 검토하세요.",
			basis: `${AUDIT} · threat-catalog 10번, privacy-review "Same domain for commit + nullifier"`,
		});
	}
	for (const b of spec?.vouchedBy ?? []) {
		// T2 and T4 test only whether a witness is bound to itself or to the caller's secret, not
		// whether its value is true, but a failure there is still Proof Kit's own finding.
		const bound = (v.diffs ?? []).filter(
			(d) =>
				(d.id === b.input || String(d.id ?? "").startsWith(`${b.input}.`)) &&
				["fail-split-read", "fail-foreign-path"].includes(d.row),
		).length;
		mx.push({
			id: b.input,
			name: labelOf(spec, b.input),
			sub: `값을 보증하는 주체 · ${b.by}`,
			state: `${bound ? `Proof Kit 약속과 다름 ${bound}건, ` : "Proof Kit "}보증 확인 시험 없음`,
			why: `${b.how ? `보증 방법 · ${b.how}. ` : ""}회로가 보증을 확인하지 않으면 사용자가 거짓 값을 넣을 수 있습니다. 확인 없이 믿은 witness 값은 /audit-compact의 검토 항목입니다. 보증 주체가 현실에서 정직한지는 두 도구 모두 확인하지 않습니다.`,
			next: "midnight-expert의 /audit-compact로 계약을 검토하세요.",
			basis: `${AUDIT} · threat-catalog 2번, witness-trust-boundary`,
		});
	}
	const onChain = (spec?.story?.steps ?? []).filter((s) => s.circuit);
	mx.push({
		name: "사칭·권한",
		sub: "호출 권한 확인 · 모든 계약 공통",
		state: "",
		why: `Proof Kit 엔진은 호출자의 신원을 확인하지 않습니다. 단계마다 호출 권한을 확인하는 코드가 있는지는 /audit-compact의 검토 항목입니다. 명세에 적은 수행자와 맞는지는 검토하지 않습니다.${onChain.length ? ` 체인에서 실행하는 단계 ${onChain.length}개 · ${onChain.map((s) => `${stepName(s.does)}(${s.actor || "수행자 미지정"})`).join(", ")}` : ""}`,
		next: "midnight-expert의 /audit-compact로 계약을 검토하세요.",
		basis: `${AUDIT} · threat-catalog 1·3·4·5·20번`,
	});
	for (const a of spec?.acceptedLeakage ?? [])
		none.push({
			name: String(a),
			sub: "감수하기로 한 노출",
			state: "",
			why: "Proof Kit과 midnight-expert 모두 명세의 이 문장을 읽지 않습니다.",
			next: "실제 노출이 이 문장보다 넓지 않은지 값별 실행 결과와 비교하세요.",
			basis: "Proof Kit 엔진은 acceptedLeakage를 읽지 않음",
		});
	none.push(
		{
			name: "증명 서버",
			sub: "비공개 값이 전달되는 곳 · 모든 계약 공통",
			state: "",
			why: "외부 증명 서버에서 증명을 만들면 비공개 값이 그 서버로 전달됩니다. 보호 여부는 서버의 신뢰 실행 환경(TEE)에 달려 있습니다. Proof Kit은 로컬 런타임에서만 실행하고, midnight-expert의 proof-server는 설정·API 참고 자료입니다.",
			next: "",
			basis: `${MX} plugins/proof-server (설정·API 참고 자료)`,
		},
		{
			name: "지갑·수수료 기록",
			sub: "거래끼리 이어지는지 · 모든 계약 공통",
			state: "",
			why: "수수료 주소, 비차폐 토큰, 네트워크 메타데이터가 거래를 서로 잇는지는 Proof Kit 범위 밖입니다. midnight-expert의 midnight-wallet은 SDK 참고 자료와 시험용 지갑 관리입니다.",
			next: "",
			basis: `${MX} plugins/midnight-wallet (거래 연결 검사 없음)`,
		},
	);
	return { pk, mx, none };
}

function runView(spec, report, title) {
	const items = classify(report, { spec: spec ?? undefined });
	const word = (it) => ({
		...it,
		circuit: it.circuit
			? it.circuit
					.split(", ")
					.map((c) => stepOf(spec, c))
					.join(", ")
			: null,
		input: it.input ? labelOf(spec, it.input) : null,
	});
	const ko = (it, key) => (it.row ? fill(GUIDE[it.row].ko[key], word(it)) : (it.reason ?? ""));
	const evidence = (it) =>
		[it.kind, it.where, it.circuit && `circuit ${it.circuit}`, it.input, it.detail ?? it.reason]
			.filter(Boolean)
			.join(" · ");
	const spec2 = promises(spec);
	const known = new Set(spec2.map((p) => p.input));
	const extra = [];
	for (const u of report.units ?? [])
		for (const i of u.inputs ?? [])
			if (!known.has(i.input) && ![...known].some((k) => i.input.startsWith(`${k}.`))) {
				known.add(i.input);
				extra.push(i.input);
			}
	const value = (input, p) => ({
		input,
		label: labelOf(spec, input),
		share: p?.share ?? null,
		facts: p?.facts ?? [],
		at: p?.at ?? {},
		assumed: p?.assumed ?? false,
		why: p?.why ?? null,
		result: resultFor(report, input, p?.places, specRange(spec, input)),
	});
	const detail = (it) => ({
		id: it.input,
		// The circuits that produced it, so the board draws it under the step that failed.
		circ: String(it.circuit ?? "").split(", ").filter(Boolean),
		row: it.row ?? null,
		name: labelOf(spec, it.input ?? ""),
		// A clue can name several circuits ("transfer, enter"): each in the user's words.
		step: (it.circuit ?? "")
			.split(", ")
			.map((c) => stepOf(spec, c))
			.join(", "),
		meaning: ko(it, "meaning"),
		next: ko(it, "next"),
		evidence: evidence(it),
	});
	return {
		title,
		check: planCheck(spec),
		contract: report.source ?? report.contract,
		places: PLACES.map((pl) => ({
			...pl,
			values: spec2.filter((p) => p.places.has(pl.id)).map((p) => value(p.input, p)),
		})),
		unlisted: extra.map((x) => value(x, null)),
		quiet: items.filter((it) => it.row === "note-no-hidden").map((it) => stepOf(spec, it.circuit)),
		// Not failures, but the engine does not read the spec's sentence: show the spec's
		// words next to what the run saw, so an allowed line never hides a larger leak.
		noSpec: items.some((it) => it.row === "no-spec") ? ko({ row: "no-spec" }, "meaning") : null,
		checks: items
			.filter((it) => it.row === "public-spec")
			.map((it) => ({
				id: `c-${it.input}`,
				name: labelOf(spec, it.input ?? ""),
				step: stepOf(spec, it.circuit),
				meaning: `명세 문장 · ${it.says ?? "(문장 없음)"} / 실제 기록 · ${it.kind}, ${it.detail ?? ""}`,
				next: ko(it, "next"),
				evidence: it.saw ?? evidence(it),
			})),
		// Only what a run showed to differ from the promise. A linking clue is read from tags
		// already found, not from an attack, so it is listed apart and never counted as a
		// difference: a contract with no failure must not show a red count.
		diffs: items.filter((it) => it.row?.startsWith("fail-")).map(detail),
		clues: items.filter((it) => it.row === "link-clue").map(detail),
		untested: items
			.filter((it) => it.row === null || /^(untestable|note-|unchecked|verifier)/.test(it.row))
			// Spec lines no attack reads are listed under who checks them (checkers), not
			// repeated one row each under an engine key.
			.filter(
				(it) =>
					it.row !== "note-tag" &&
					it.row !== "note-no-hidden" &&
					it.row !== "unchecked-spec" &&
					it.row !== "note-spec-version",
			)
			.map((it) => ({
				name: it.input ? labelOf(spec, it.input) : stepOf(spec, it.circuit),
				step: it.circuit ? stepOf(spec, it.circuit) : "",
				meaning: ko(it, "meaning"),
				next: it.row ? ko(it, "next") : "",
				evidence: evidence(it),
			})),
		counts: {
			failures: report.summary?.failures ?? 0,
			tested: report.summary?.tested ?? 0,
			untestable:
				(report.summary?.untestable ?? 0) +
				(report.summary?.untestableCircuits ?? 0) +
				items.filter((it) =>
					["untestable-unread", "untestable-range", "note-ledger-path"].includes(it.row),
				).length,
			assumed: report.summary?.assumed ?? 0,
			unshown: items.filter((it) => it.row === "note-tag-direct").length,
			unchecked: report.summary?.unchecked ?? 0,
			runs: report.summary?.runs ?? 0,
		},
		engine: report.version,
	};
}

// The plan check of /proof:spec step 1 (plan-check.md): a type per plan sentence
// with what that type needs, and the five lifecycle answers. None of it is tested by a run.
const TYPES = {
	"own-fact": {
		label: "본인 값에 관한 사실",
		needs: "해당 값이 맞다고 보증할 주체가 필요합니다.",
		need: "값을 보증할 주체",
	},
	membership: {
		label: "집단 소속",
		needs: "구성원을 등록할 주체가 필요합니다. 집단의 크기가 익명성의 범위를 결정합니다.",
		need: "구성원을 등록할 주체",
	},
	once: {
		label: "1회 제한",
		needs: "무엇을 기준으로 한 번만 허용할지, 사용자가 어떤 비밀을 보관할지 정해야 합니다.",
		need: "한 번의 기준과 사용자가 보관할 비밀",
	},
	total: {
		label: "합계",
		needs: "각자의 선택을 공개하거나, 집계자 한 명을 신뢰해야 합니다.",
		need: "선택 공개나 신뢰할 집계자",
		open: true,
	},
	compare: {
		label: "비교",
		needs:
			"참여자마다 두 번 호출하고 공개하지 않은 참여자를 처리하거나, 전체 값을 볼 수 있는 주최자가 필요합니다.",
		need: "두 번 호출과 미공개 참여자 처리, 또는 전체 값을 보는 주최자",
		open: true,
	},
	time: {
		label: "시각",
		needs: "시각 정보를 어디서 가져올지 정해야 합니다. 기준 시각은 공개됩니다.",
		need: "시각 정보의 출처",
	},
	"real-world": {
		label: "현실의 사실",
		needs: "증명과 별도로 사실을 확인하고 보증할 주체가 필요합니다.",
		need: "사실을 확인하고 보증할 주체",
		open: true,
	},
	cancel: {
		label: "취소",
		needs: "이미 발급한 것을 무효로 만들 방법이 필요합니다.",
		need: "이미 발급한 것을 무효로 만들 방법",
		open: true,
	},
};
const LIFECYCLE = [
	["ends", "종료"],
	["leaves", "탈퇴"],
	["loses", "분실"],
	["reissue", "재발급"],
	["changes", "변경"],
	["rush", "동시 호출"],
];

/**
 * The plan check as the page shows it. A sentence whose type cannot hold as one circuit
 * (total, compare, real-world, cancel) is 미결정 until the spec records what the user chose
 * (`steps[].needs`); a lifecycle answer of "not handled" is 미처리; a key with no answer was
 * not asked yet. It reads the spec only and decides nothing about the contract.
 */
export function planCheck(spec) {
	const story = spec?.story;
	const steps = (story?.steps ?? []).map((st) => {
		const t = TYPES[st.type];
		const chosen = typeof st.needs === "string" && st.needs.trim() ? st.needs.trim() : null;
		return {
			type: t ? t.label : null,
			needs: t ? t.needs : null,
			need: t ? t.need : null,
			chosen,
			open: Boolean(t?.open) && !chosen,
		};
	});
	const life = story?.lifecycle;
	const lifecycle = LIFECYCLE.map(([key, label]) => {
		const raw = typeof life?.[key] === "string" ? life[key].trim() : "";
		if (!raw) return { label, state: "unasked", text: "질문 전" };
		// "not handled", with or without a note after it ("not handled (refunds are out of scope)").
		if (/^not handled/i.test(raw)) {
			const note = raw.replace(/^not handled\s*/i, "");
			return { label, state: "unhandled", text: note ? `미처리 · ${note}` : "미처리" };
		}
		const assumed = /\(assumed[^)]*\)/i.test(raw);
		const text = raw.replace(/\s*\(assumed[^)]*\)/i, "");
		return {
			label,
			state: assumed ? "assumed" : "answered",
			text: assumed ? `${text} (가정)` : text,
		};
	});
	// Who gains from the hiding (`story.benefit`): the side that has to adopt the service
	// must gain something, or the hiding helps one side only and nobody deploys it.
	const none = (v) =>
		typeof v !== "string" || !v.trim() || /^(nothing|none|없음)(?![\p{L}\p{N}])/iu.test(v.trim());
	const b = story?.benefit;
	let benefit = null;
	if (steps.length) {
		if (!b || typeof b !== "object") {
			benefit = { state: "unasked", text: "질문 전", oneSided: null };
		} else {
			const gains = Object.entries(b.gains ?? {}).map(([who, g]) => ({
				who,
				text: none(g) ? "없음" : String(g).trim(),
				none: none(g),
			}));
			const adopter = typeof b.adopter === "string" ? b.adopter.trim() : "";
			const hit = gains.find((g) => g.who === adopter);
			const accepted =
				typeof b.accepted === "string" && b.accepted.trim() ? b.accepted.trim() : null;
			const oneSided = Boolean(adopter) && (!hit || hit.none);
			benefit = {
				state: !adopter ? "unasked" : oneSided && !accepted ? "one-sided" : "answered",
				adopter,
				gains,
				accepted,
				oneSided,
				text: !adopter
					? "도입 주체에게 질문 전"
					: oneSided
						? `도입 주체(${adopter})가 얻는 이점 없음`
						: "",
			};
		}
	}
	// Two promises that cannot both hold (`story.conflicts[]`), open until the user picks.
	const conflicts = (Array.isArray(story?.conflicts) ? story.conflicts : []).map((c) => {
		const chosen = typeof c?.chosen === "string" && c.chosen.trim() ? c.chosen.trim() : null;
		return {
			between: (Array.isArray(c?.between) ? c.between : []).map(String),
			chosen,
			open: !chosen,
		};
	});
	const extraOpen =
		conflicts.filter((c) => c.open).length +
		(benefit && story?.benefit && benefit.state !== "answered" ? 1 : 0);
	return {
		steps,
		benefit,
		conflicts,
		typed: steps.filter((x) => x.type).length,
		open: steps.filter((x) => x.open).length + extraOpen,
		lifecycle: steps.length ? lifecycle : [],
		asked: Boolean(life),
		unhandled: life
			? lifecycle.filter((x) => x.state !== "answered" && x.state !== "assumed").length
			: 0,
	};
}

/**
 * What the plan says beyond the places, all from optional `story` fields the engine does not
 * read: the flow (which values move at each step and who sees what then), the who-knows
 * table, the limits of this design in on-site words, every decision made by recommendation,
 * and change requests that collide with a promise. Nothing here is tested by a run.
 */
export function planExtras(spec, report = null) {
	const story = spec?.story ?? {};
	const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
	const list = (v) => (Array.isArray(v) ? v : []);
	// A step moves the values it names (`uses`), the values the spec reveals in its circuit,
	// and, once the code has run, the inputs the engine saw in that circuit.
	const flow = list(story.steps).map((st) => {
		const uses = new Set(list(st.uses).map(String));
		for (const m of list(spec?.mayReveal))
			if (m?.circuit && m.circuit === st.circuit) uses.add(m.input);
		for (const u of list(report?.units))
			if (u?.circuit && u.circuit === st.circuit)
				for (const i of list(u.inputs)) {
					const id = typeof i === "string" ? i : i?.input;
					// A value only the report knows (added in code) still belongs to its circuit's step.
					if (id) uses.add(id);
				}
		return {
			off: !st.circuit,
			circuit: st.circuit ?? null,
			name: stepName(String(st.does ?? "")),
			actor: st.actor ?? "",
			does: st.does ?? "",
			uses: [...uses],
			labels: [...uses].map((i) => labelOf(spec, i)),
			seen: str(st.seen),
		};
	});
	const k = story.knows;
	const knows = {
		rows: list(k?.rows).map((r) => ({
			who: String(r?.who ?? ""),
			sees: list(r?.sees).map(String),
			not: list(r?.not).map(String),
		})),
		confirmed: k?.confirmed === true,
	};
	const limits = list(story.limits)
		.map((l) =>
			typeof l === "string"
				? { text: l.trim(), after: null }
				: { text: str(l?.text), after: str(l?.after) },
		)
		.filter((l) => l.text);
	// Every decision the user did not make: places set by recommendation, lifecycle answers
	// marked "(assumed)", and other decisions written to `story.assumptions`.
	const assumed = [
		...promises(spec)
			.filter((p) => p.assumed)
			.map((p) => ({
				what: labelOf(spec, p.input),
				chose: [...p.places].map((id) => PLACES.find((x) => x.id === id)?.label ?? id).join(", "),
				why: p.why ?? null,
			})),
		...planCheck(spec)
			.lifecycle.filter((x) => x.state === "assumed")
			.map((x) => ({ what: x.label, chose: x.text.replace(/\s*\(가정\)$/, ""), why: null })),
		...list(story.assumptions)
			.map((a) => ({ what: str(a?.what), chose: str(a?.chose), why: str(a?.why) }))
			.filter((a) => a.what),
	];
	// A conflict that names what leaks, the values it touches or its options came from a
	// change request (or was worked out in detail); it goes on the map before any code changes.
	const clashes = list(story.conflicts)
		.map((c) => ({
			between: list(c?.between).map(String),
			leaks: str(c?.leaks),
			values: list(c?.values).map(String),
			options: list(c?.options)
				.map((o) => ({ name: str(o?.name), cost: str(o?.cost) }))
				.filter((o) => o.name),
			chosen: str(c?.chosen),
		}))
		.filter((c) => c.leaks || c.values.length || c.options.length);
	return {
		flow,
		knows,
		limits,
		assumed,
		reviewed: story.assumedReviewed === true,
		clashes,
		clashOpen: clashes.filter((c) => !c.chosen).length,
	};
}

/** The plan extras as page fragments. Kept apart from render() so the page layout can move them. */
export function planExtrasHtml(spec, x) {
	const cell = (a) => (a.length ? a.map(esc).join(", ") : "없음");
	const knows = x.knows.rows.length
		? `<details class="fold box" id="knows"><summary>참여자별로 아는 정보 ${x.knows.rows.length}줄 <span class="sub">${x.knows.confirmed ? "확인 완료" : "확인 전. 틀린 내용이 있으면 알려 주세요."}</span></summary><table class="kn"><thead><tr><th>참여자</th><th>아는 정보</th><th>모르는 정보</th></tr></thead><tbody>${x.knows.rows.map((r) => `<tr><th>${esc(r.who)}</th><td>${cell(r.sees)}</td><td>${cell(r.not)}</td></tr>`).join("")}</tbody></table></details>`
		: "";
	const limits = x.limits.length
		? `<details class="fold box"><summary>이 설계의 한계 ${x.limits.length}개 <span class="sub">최근 · ${esc(x.limits[x.limits.length - 1].text)}</span></summary><ul>${x.limits.map((l) => `<li>${esc(l.text)}${l.after ? ` <span class="sub">(${esc(l.after)} 뒤)</span>` : ""}</li>`).join("")}</ul></details>`
		: "";
	const assumed = x.assumed.length
		? `<details class="fold box"><summary>추천안을 적용한 항목 ${x.assumed.length}개 <span class="sub">${x.reviewed ? "확인 완료" : "구현 전 확인 필요"}</span></summary><ul>${x.assumed.map((a) => `<li><b>${esc(a.what)}</b>${a.chose ? ` · ${esc(a.chose)}` : ""}${a.why ? ` <span class="sub">${esc(a.why)}</span>` : ""}</li>`).join("")}</ul></details>`
		: "";
	const clashes = x.clashes
		.map(
			(c) =>
				`<div class="clash${c.chosen ? "" : " on"}"><h2>${c.chosen ? "결정 완료" : "해결할 충돌"} · ${esc(c.between.join(" ↔ "))}</h2>${c.leaks ? `<p>드러나는 정보 · ${esc(c.leaks)}</p>` : ""}${c.values.length ? `<p class="sub">관련 값 · ${c.values.map((v) => esc(labelOf(spec, v))).join(", ")}</p>` : ""}${c.options.length ? `<div class="opts">${c.options.map((o) => `<div><b>${esc(o.name)}</b>${o.cost ? `<br><span class="sub">${esc(o.cost)}</span>` : ""}</div>`).join("")}</div>` : ""}${c.chosen ? `<p>결정 · ${esc(c.chosen)}</p>` : ""}</div>`,
		)
		.join("");
	return { knows, limits, assumed, clashes };
}

/**
 * Values the story names (story.labels) that have no place in the spec yet. While the plan
 * is being made these are the open decisions, so the page lists them instead of hiding them.
 */
export function undecided(spec) {
	const placed = promises(spec).map((p) => p.input);
	const has = (input) => placed.some((k) => k === input || input.startsWith(`${k}.`));
	return Object.keys(spec?.story?.labels ?? {}).filter((input) => !has(input));
}

function pendingView(spec, title, source) {
	const spec2 = promises(spec);
	const open = undecided(spec);
	return {
		title,
		pending: true,
		check: planCheck(spec),
		progress: {
			steps: (spec?.story?.steps ?? []).length,
			placed: spec2.length,
			undecided: open.length,
		},
		undecided: open.map((input) => ({
			input,
			label: labelOf(spec, input),
			share: null,
			facts: [],
			assumed: false,
			why: null,
			result: { st: "none", text: "위치 미정" },
		})),
		// The planned contract name when the draft has one; the page title reads better than a path.
		contract: spec?.contract ?? source ?? "privacy-spec.json",
		places: PLACES.map((pl) => ({
			...pl,
			values: spec2
				.filter((p) => p.places.has(pl.id))
				.map((p) => ({
					input: p.input,
					label: labelOf(spec, p.input),
					share: p.share,
					facts: p.facts,
					at: p.at,
					assumed: p.assumed,
					why: p.why,
					result: { st: "none", text: "실행 전" },
				})),
		})),
		unlisted: [],
		quiet: [],
		noSpec: null,
		checks: [],
		diffs: [],
		clues: [],
		untested: [],
		counts: null,
		engine: null,
	};
}

const esc = (s) =>
	String(s ?? "").replace(
		/[&<>"']/g,
		(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
	);

/** The whole page. Data is embedded; the page needs no network. */
export function render(spec, views, live = null) {
	const steps = spec?.story?.steps ?? [];
	const check = planCheck(spec);
	const extras = planExtras(spec);
	const xh = planExtrasHtml(spec, extras);
	// Cards carry what the plan says about them: caught in an open conflict, or decided by
	// the user (shown only when some other value was set by recommendation).
	const inClash = new Set(extras.clashes.filter((c) => !c.chosen).flatMap((c) => c.values));
	for (const v of views) {
		const all = [...(v.undecided ?? []), ...v.places.flatMap((p) => p.values)];
		const someAssumed = all.some((c) => c.assumed);
		for (const c of all) {
			c.clash = inClash.has(c.input);
			c.direct = someAssumed && !c.assumed && c.result?.text !== "위치 미정";
		}
		v.check = { ...(v.check ?? { open: 0, unhandled: 0, typed: 0 }), clash: extras.clashOpen };
	}
	// The plan check sits on the plan itself: the type after each sentence, and one more
	// line only where something is still open or the user chose an option. No color: red is
	// kept for a run that differs from the promise.
	const stepLine = (s, i) => {
		const c = check.steps[i];
		// A step with no circuit is something a person does outside the contract.
		const off = s.circuit ? "" : ' <span class="ty">체인 밖</span>';
		const type = `${c.type ? ` <span class="ty">${esc(c.type)}</span>` : ""}${off}`;
		const more = c.open
			? `<br><span class="open">미결정</span> <span class="need">필요한 것 · ${esc(c.needs)}</span>`
			: c.chosen
				? `<br><span class="need">결정 · ${esc(c.chosen)}</span>`
				: "";
		return `<li><span>${esc(s.actor)}</span><span>${esc(s.does)}${type}${more}</span></li>`;
	};
	const life = check.lifecycle.length
		? check.asked
			? `<p class="life"><span>수명 주기</span><span>${check.lifecycle.map((x) => `<b>${esc(x.label)}</b> ${x.state === "unhandled" || x.state === "unasked" ? `<span class="open">${esc(x.text)}</span>` : esc(x.text)}`).join("<br>")}</span></p>`
			: `<p class="life"><span>수명 주기</span><span>질문 전 (종료, 탈퇴, 분실, 재발급, 변경, 동시 호출)</span></p>`
		: "";
	// Same line style as the lifecycle: who gains from the hiding, and promises that collide.
	const bf = check.benefit;
	const gainLine = bf
		? `<p class="life"><span>비공개의 이점</span><span>${
				bf.gains?.length
					? `${bf.gains.map((g) => `${esc(g.who)}${g.who === bf.adopter ? "(도입 주체)" : ""} · ${esc(g.text)}`).join("<br>")}${bf.state === "one-sided" || bf.state === "unasked" ? `<br><span class="open">${esc(bf.text)}</span>` : bf.accepted ? `<br>결정 · ${esc(bf.accepted)}` : ""}`
					: esc(bf.text)
			}</span></p>`
		: "";
	const clashLine = check.conflicts.length
		? `<p class="life"><span>약속 충돌</span><span>${check.conflicts.map((c) => `${esc(c.between.join(" ↔ "))} ${c.open ? `<span class="open">(미결정)</span>` : `· 결정 · ${esc(c.chosen)}`}`).join("<br>")}</span></p>`
		: "";
	// What a one-off drawing does not do: name what has to be decided before anything else.
	const first = [
		...steps
			.map((s, i) => ({ s, c: check.steps[i] }))
			.filter((x) => x.c.open)
			.map(
				(x) =>
					`<li><b>${esc(stepName(x.s.does))}</b> 단계의 ${esc(x.c.type)} 문장을 구현하려면 회로 하나에 더해 ${esc(x.c.need)}${josa(x.c.need, "이", "가")} 필요합니다.</li>`,
			),
		...(check.asked
			? check.lifecycle
					.filter((x) => x.state === "unhandled" || x.state === "unasked")
					.map((x) => `<li><b>${esc(x.label)}</b> ${esc(x.text)}</li>`)
			: []),
		...check.conflicts
			.filter((c) => c.open)
			.map(
				(c) =>
					`<li><b>${esc(c.between.join(" ↔ "))}</b> · 두 약속 중 어느 쪽을 지킬지 정해야 합니다.</li>`,
			),
		...(bf && spec?.story?.benefit && bf.state !== "answered"
			? [`<li><b>비공개의 이점</b> · ${esc(bf.text)}</li>`]
			: []),
		...(extras.knows.rows.length && !extras.knows.confirmed
			? ["<li><b>참여자별로 아는 정보</b> · 확인 전</li>"]
			: []),
		...(extras.assumed.length && !extras.reviewed && views.some((v) => !v.pending)
			? [`<li><b>추천안을 적용한 항목 ${extras.assumed.length}개</b> · 확인 전 구현됨</li>`]
			: []),
	];
	const firstBox = first.length
		? `<div class="first"><h2>먼저 정할 것 ${first.length}건</h2><ul>${first.join("")}</ul></div>`
		: "";
	const plan = steps.length
		? `<section class="plan"><details class="fold"><summary><h2>기획 문장 ${steps.length}개</h2> <span class="sub">수명 주기와 비공개의 이점 포함</span></summary><ol class="steps">${steps.map(stepLine).join("")}</ol>${life}${gainLine}${clashLine}</details>${xh.knows}${xh.limits}${xh.assumed}</section>`
		: `<section class="plan"><p class="sub">기획 문장이 없습니다. /proof:spec으로 privacy-spec.json에 story를 추가하면 여기에 표시됩니다.</p></section>`;
	// Rows keep one order for the whole planning talk (the order values were first named),
	// so a value that changes place moves sideways across the line and nothing else moves.
	const order = [
		...Object.keys(spec?.story?.labels ?? {}),
		...(spec?.hidden ?? []).map((h) => h.input),
		...(spec?.mayReveal ?? []).map((m) => m.input),
	].filter((x, i, a) => a.indexOf(x) === i);
	const data = JSON.stringify(views).replace(/</g, "\\u003c");
	const ord = JSON.stringify(order).replace(/</g, "\\u003c");
	// Live reload: the page loads the stamp script again and again; when the stamp differs
	// from the one it was drawn with, the file was rewritten. Before reloading it remembers
	// where every value sat and what its stamp said, so the new page can move each value from
	// its old place to its new one and mark what changed.
	const liveJs = live
		? `const LIVE=${JSON.stringify(live)};window.__pkLive=s=>{if(s!==LIVE.stamp){remember();location.reload()}};setInterval(()=>{const t=document.createElement("script");t.src=LIVE.src+"?"+Date.now();t.onload=t.onerror=()=>t.remove();document.head.append(t)},2000);`
		: "";
	return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(basename(views[0]?.contract ?? "contract"))} · 프라이버시 지도</title>
<style>
${fontFaces()}/* Design language: Midnight docs theme (midnightntwrk/midnight-docs src/css/custom.css):
   dark #101010 page, #0a0a0a bar, #e1e1e6 text, #0000fe as the one accent (solid fill for
   what is active or public, #005aff where it has to read as a line), square corners,
   1px hairlines instead of filled cards, small bold labels at reduced opacity, and a 2px
   left rule as the active marker. Red is kept for a value that broke its promise. */
:root{--sans:Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,sans-serif;--mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--bg:#101010;--bar:#0a0a0a;--ink:#e1e1e6;--sub:#8e8e96;--line:rgba(255,255,255,.08);--line2:rgba(255,255,255,.16);--blue:#0000fe;--ray:#005aff;--und:#8c8cff;--red:#ff6b6b;--tipbg:#161616;--lift:0 10px 24px rgba(0,0,0,.55);color-scheme:dark}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{animation:none!important;transition:none!important}}
body{margin:0;background:var(--bg);color:var(--ink);font:400 14px/1.6 var(--sans);letter-spacing:-.01em;word-break:keep-all;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left}
:focus-visible{outline:1px solid var(--ray);outline-offset:2px}
code,.m{font-family:var(--mono);letter-spacing:0;font-size:12px;font-variant-ligatures:none;color:var(--sub)}
h1,h2{font-size:14px;font-weight:600;margin:0}
b,strong{font-weight:600}
.sub{color:var(--sub)}
main{max-width:1120px;margin:0 auto;padding:0 28px 96px}
/* Bar: full width, darker than the page, one hairline under it. */
.top{display:flex;justify-content:space-between;align-items:center;gap:16px;height:56px;background:var(--bar);box-shadow:0 0 0 100vmax var(--bar);clip-path:inset(0 -100vmax)}
.brand{display:flex;align-items:center;gap:14px;min-width:0}.mn{flex:0 0 auto;display:block;color:#fff}.sep{flex:0 0 1px;height:16px;background:var(--line2)}
.top h1{font:500 15px/1 Outfit,var(--sans);letter-spacing:0;color:var(--ink)}
.phase{display:flex;margin:0;padding:0;list-style:none;font-size:12px;color:var(--sub)}
.phase li{padding:3px 10px;white-space:nowrap;border:1px solid var(--line2);margin-left:-1px}
.phase .on{background:var(--blue);border-color:var(--blue);color:#fff;font-weight:600;position:relative}
.status{font-size:44px;line-height:1.12;font-weight:600;letter-spacing:-.02em;margin:64px 0 14px;color:#fff}
.status .n,.status.bad{color:var(--red)}
.lead{margin:0 0 44px;color:var(--sub);max-width:760px}.scope{font-size:14px}
.news{margin:-28px 0 28px;font-size:12px;color:var(--sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-left:10px;border-left:2px solid var(--ray)}
.news:empty{display:none}
.news b{color:var(--ink);font-weight:600}
.seg{display:inline-flex;margin:0 0 20px}
.seg button{padding:4px 14px;border:1px solid var(--line2);margin-left:-1px;color:var(--sub);white-space:nowrap}
.seg button[aria-pressed=true]{background:var(--blue);border-color:var(--blue);color:#fff}
/* Board: two columns split by the boundary, rows split by hairlines, nothing filled. */
.board{list-style:none;margin:0;padding:0;border-bottom:1px solid var(--line)}
.cols,.step{display:grid;grid-template-columns:240px minmax(0,1fr)}
.cols{position:sticky;top:0;z-index:4;background:var(--bg)}
.cols .h,.cols .p{padding:14px 20px 12px}
.cols .h{text-align:right}
.cols b{display:block;font-size:12px;font-weight:600;letter-spacing:.04em;color:var(--ink);opacity:.85}
.cols small{display:block;font-size:12px;color:var(--sub)}
.zone{display:grid;grid-template-columns:minmax(0,1fr) 2px minmax(0,1fr);position:relative}
.line{background:var(--ray)}
.step .zone>.h,.step .zone>.p{padding:20px;display:flex;flex-wrap:wrap;gap:6px;align-content:center;min-height:76px;border-top:1px solid var(--line)}
.step .zone>.h{justify-content:flex-end}
.step .zone>.p{flex-direction:column;align-items:flex-start;justify-content:center;flex-wrap:nowrap}
.who{position:relative;display:flex;gap:14px;padding:20px 16px 20px 0;border-top:1px solid var(--line);outline:none}
.no{font:500 12px/22px var(--mono);letter-spacing:0;flex:0 0 22px;color:var(--sub)}
.who b{display:block;font-weight:600;color:#fff}
.who span{display:block;font-size:12px;color:var(--sub)}
.who b.has{text-decoration:underline dotted var(--sub);text-underline-offset:4px;cursor:help}
.who>div{position:relative}
.tip{display:none;position:absolute;left:0;top:calc(100% + 6px);z-index:5;width:340px;padding:10px 12px;border:1px solid var(--line2);background:var(--tipbg);font-style:normal;font-size:12px;line-height:1.6;color:var(--ink)}
.who:hover .tip,.who:focus .tip,.step.show .tip{display:block}
/* Values: a hidden value is a plain outlined token; what reaches the chain is solid blue;
   an undecided value is dashed light blue; a broken promise is outlined red. */
.chip{position:relative;display:inline-flex;align-items:center;height:28px;padding:0 10px;border:1px solid var(--line2);background:transparent;color:var(--ink);white-space:nowrap;font:inherit;cursor:pointer;transition:border-color .12s}
.chip:hover{border-color:var(--sub)}
.chip.und{border:1px dashed var(--und);color:var(--und);background:var(--bg)}
.chip.pub,.chip.proof{background:var(--blue);border-color:var(--blue);color:#fff;font-weight:500}
.chip.proof{display:inline-block;height:auto;min-height:28px;line-height:26px}
.chip.proof summary{list-style:none;cursor:pointer}.chip.proof summary::-webkit-details-marker{display:none}
.chip.proof code{display:block;padding-bottom:6px;line-height:1.4;opacity:.8;color:#fff}
.chip.bad{border-color:var(--red);color:var(--red);font-weight:500}
.chip.code{border:1px dashed var(--line2);color:var(--sub)}
.chip.untested{opacity:.55}
.chip.hl{box-shadow:0 0 0 1px var(--ink)}
.chip.bad.hl{box-shadow:0 0 0 1px var(--red)}
.chip.on{box-shadow:0 0 0 1px #fff}
.chip.flip{z-index:3}
.chip.just::after{content:"";position:absolute;inset:-4px;border:1px solid var(--ray);pointer-events:none;animation:glow 4.5s ease-in .5s backwards}
@keyframes glow{0%,60%{opacity:1}100%{opacity:0}}
.cross{display:inline-flex;align-items:center;margin-left:-26px;max-width:calc(100% + 26px);min-width:0}
.cross .chip{min-width:0;white-space:normal;height:auto;min-height:28px;text-align:left;line-height:1.45;padding-top:5px;padding-bottom:5px;overflow-wrap:anywhere}
.cross i{flex:0 0 36px;border-top:2px solid var(--ray);position:relative;margin-right:8px;transform-origin:left}
.cross i::after{content:"";position:absolute;right:-3px;top:-6px;border:5px solid transparent;border-left:8px solid var(--ray)}
.cross.bad i{border-color:var(--red)}.cross.bad i::after{border-left-color:var(--red)}
.mid{grid-column:1/-1;display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:6px;padding:0 20px 20px;margin-top:-8px;position:relative}
.mid::before{content:"";position:absolute;left:calc(50% - 1px);top:0;bottom:0;width:2px;background:var(--ray)}
.mid .chip{position:relative;z-index:1}
.nil{font-size:12px;color:var(--sub)}
.step.off .line{background:var(--line2)}
.step.off .who b{color:var(--sub)}
.offnote{font-size:12px;color:var(--sub)}
.foot{margin-top:14px;font-size:12px;color:var(--sub)}
/* Detail under a step: same page, a 2px left rule marks it, no card. */
.det{grid-column:1/-1;margin:0 0 0 36px;padding:16px 20px 20px;border-left:2px solid var(--ray);border-top:1px solid var(--line)}
.det[hidden]{display:none}
.det.bad{border-left-color:var(--red)}
.det dl{display:grid;grid-template-columns:96px 1fr;gap:6px 16px;margin:0}
.det dt{color:var(--sub)}.det dd{margin:0}
.det.bad dt:first-child+dd{color:var(--red)}
.det h3{font-size:14px;font-weight:600;margin:0 0 12px;color:#fff}
.det.bad h3{color:var(--red)}
.copy{justify-self:start;padding:4px 12px;border:1px solid var(--line2);color:var(--ink);transition:border-color .12s}
.copy:hover{border-color:var(--ray)}
/* Below the board: sections with a small bold label and a hairline. */
section{margin-top:56px}
.sh{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding-bottom:10px;border-bottom:1px solid var(--line)}
.sh h2,.first h2,.fold>summary h2{font-size:12px;font-weight:600;letter-spacing:.04em;opacity:.85}
.first{margin:32px 0 0;padding:2px 0 2px 16px;border-left:2px solid var(--ray)}
.first ul{margin:6px 0 0;padding:0;list-style:none}
.first li{padding:2px 0}
.first b{font-weight:600;color:#fff}
.clash{margin:24px 0 0;padding:2px 0 2px 16px;border-left:2px solid var(--line2)}
.clash.on{border-left-color:var(--ray)}
.clash h2{font-size:14px;font-weight:600;color:#fff}
.clash p{margin:4px 0 0}
.opts{display:grid;grid-template-columns:1fr 1fr;gap:0 24px;margin-top:8px}
.opts>div{padding:8px 0;border-top:1px solid var(--line)}
.box{margin-top:0}
.kn{width:100%;border-collapse:collapse;margin:0 0 12px}
.kn th,.kn td{text-align:left;vertical-align:top;padding:8px 12px 8px 0;border-top:1px solid var(--line);font-weight:400}
.kn thead th,.kn tbody th{color:var(--sub);white-space:nowrap}
.steps{margin:12px 0 0;padding:0;list-style:none;color:var(--sub)}
.steps li{display:grid;grid-template-columns:96px 1fr;gap:8px;padding:4px 0}
.ty{margin-left:6px;padding:0 6px;border:1px solid var(--line2);font-size:12px;white-space:nowrap}
.open{color:var(--ink);font-weight:500}
.need{font-size:14px}
.life{display:grid;grid-template-columns:96px 1fr;gap:8px;margin:10px 0 0;color:var(--sub)}
.head{font-size:14px;font-weight:600;margin:18px 0 4px;color:#fff}
.head .n,.cols .n,.fold .n{color:var(--red)}
.it{border-bottom:1px solid var(--line)}
.it>button{display:grid;grid-template-columns:1fr 16px;gap:16px;width:100%;padding:14px 0}
.it .nm{font-weight:500;color:#fff}
.it .chev{color:var(--sub);transition:transform .2s}
.it[open]>button .chev{transform:rotate(90deg)}
.it .idet{display:none;padding:0 0 16px}
.it[open] .idet{display:block;animation:rise .2s ease-out}
.idet dl{display:grid;grid-template-columns:96px 1fr;gap:4px 12px;margin:0}
.idet dt{color:var(--sub)}.idet dd{margin:0}
.more{font-size:12px;color:var(--sub)}
.more>summary{cursor:pointer;color:var(--sub)}
.more dl{display:grid;grid-template-columns:96px 1fr;gap:4px 12px;margin:6px 0 0}
.more dd{margin:0}
.fold{border-bottom:1px solid var(--line)}
.fold>summary{cursor:pointer;padding:14px 0}
.fold>summary h2{display:inline}
.fold ul{margin:0 0 12px;padding-left:18px;color:var(--sub)}
@keyframes rise{from{opacity:0;transform:translateY(4px)}}
#body{transition:opacity .15s}
#body.out{opacity:0}
@media (max-width:760px){main{padding:0 16px 56px}.top{flex-wrap:wrap;height:auto;padding:12px 0;row-gap:10px}.phase{width:100%}.status{font-size:30px;margin-top:36px}.lead{margin-bottom:28px}.cols,.step{grid-template-columns:minmax(0,1fr)}.cols>div:first-child{display:none}.who{padding:20px 0 10px;cursor:pointer}.who b.has{text-decoration:none}.who b.has::after{content:" ▾";color:var(--sub);font-weight:400}.step.show .who b.has::after{content:" ▴"}.tip{position:static;width:auto;margin-top:8px}.who:hover .tip{display:none}.step.show .who .tip{display:block}.step .zone>.h,.step .zone>.p{padding:12px;min-height:56px}.chip{white-space:normal;height:auto;min-height:28px;max-width:100%}.cross{max-width:calc(100% + 26px)}.cross i{flex:0 0 28px}.det{margin-left:0;padding:12px 0 16px 12px}.det dl{grid-template-columns:72px 1fr}.opts{grid-template-columns:1fr}}
</style>
</head>
<body>
<main>
<div class="top"><div class="brand"><svg class="mn" width="81" height="18" role="img" aria-label="Midnight" viewBox="0 0 116 26" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12.5089 0.5C5.59981 0.5 0 6.09581 0 13C0 19.9042 5.59981 25.5 12.5089 25.5C19.4181 25.5 25.0179 19.9042 25.0179 13C25.0179 6.09581 19.4181 0.5 12.5089 0.5ZM12.5089 23.1945C6.88273 23.1945 2.30715 18.6204 2.30715 13C2.30715 7.37957 6.88273 2.8055 12.5089 2.8055C18.1351 2.8055 22.7107 7.37957 22.7107 13C22.7107 18.6204 18.1334 23.1945 12.5089 23.1945Z" fill="currentColor"/><path d="M13.6827 11.8271H11.3351V14.1731H13.6827V11.8271Z" fill="currentColor"/><path d="M13.6827 8.12158H11.3351V10.4675H13.6827V8.12158Z" fill="currentColor"/><path d="M13.6827 4.41797H11.3351V6.76392H13.6827V4.41797Z" fill="currentColor"/><path d="M46.7076 8.01937C46.0424 7.67117 45.3015 7.49883 44.4832 7.49883C43.6649 7.49883 42.8958 7.67645 42.2235 8.03168C41.671 8.3236 41.2046 8.71753 40.8245 9.20817C40.4725 8.7017 40.0237 8.30074 39.4782 8.00706C38.8447 7.66765 38.1407 7.49707 37.3699 7.49707C36.5516 7.49707 35.8212 7.67117 35.1789 8.01761C34.8164 8.21281 34.4978 8.4555 34.2163 8.73863V7.72744H31.2721V18.8909H34.2163V12.291C34.2163 11.8425 34.3166 11.4609 34.5172 11.1444C34.7178 10.8278 34.98 10.5851 35.3056 10.4146C35.6294 10.2457 36.0008 10.1596 36.4178 10.1596C37.0355 10.1596 37.5529 10.3442 37.97 10.7153C38.3871 11.0863 38.5965 11.6104 38.5965 12.291V18.8909H41.5407V12.291C41.5407 11.8425 41.641 11.4609 41.8417 11.1444C42.0423 10.8278 42.308 10.5851 42.6406 10.4146C42.9732 10.2457 43.3393 10.1596 43.7423 10.1596C44.3441 10.1596 44.8545 10.3442 45.2716 10.7153C45.6887 11.0863 45.8981 11.6104 45.8981 12.291V18.8909H48.8652V11.8038C48.8652 10.8929 48.6716 10.1209 48.2862 9.48778C47.899 8.8547 47.3746 8.36405 46.7094 8.01761L46.7076 8.01937Z" fill="currentColor"/><path d="M53.1864 7.73145H50.2422V18.8949H53.1864V7.73145Z" fill="currentColor"/><path d="M62.8879 8.74419C62.5887 8.44875 62.2455 8.19903 61.8566 7.99679C61.216 7.66442 60.4857 7.49911 59.6656 7.49911C58.6308 7.49911 57.7034 7.7541 56.8851 8.26409C56.0667 8.77408 55.4209 9.46521 54.9492 10.3375C54.4776 11.2097 54.2418 12.2104 54.2418 13.3376C54.2418 14.4649 54.4776 15.418 54.9492 16.2903C55.4209 17.1625 56.065 17.8536 56.8851 18.3636C57.7034 18.8736 58.6308 19.1286 59.6656 19.1286C60.4681 19.1286 61.1984 18.9545 61.8566 18.6081C62.2596 18.3953 62.6098 18.135 62.9108 17.829V18.8965H65.8303V2.17236H62.8861V8.74419H62.8879ZM61.6824 15.9983C61.2495 16.2604 60.7391 16.3923 60.1531 16.3923C59.597 16.3923 59.0989 16.2656 58.659 16.0106C58.219 15.7557 57.8741 15.3934 57.6277 14.9221C57.3796 14.4508 57.2564 13.9144 57.2564 13.313C57.2564 12.7115 57.3796 12.1594 57.6277 11.7039C57.8741 11.2484 58.219 10.8861 58.659 10.6153C59.0989 10.3445 59.6058 10.2108 60.1777 10.2108C60.7497 10.2108 61.2512 10.3463 61.6842 10.6153C62.1171 10.8861 62.4567 11.2484 62.7031 11.7039C62.9495 12.1594 63.0744 12.6957 63.0744 13.313C63.0744 13.9302 62.9512 14.4473 62.7031 14.9115C62.455 15.374 62.1153 15.7381 61.6842 16.0001L61.6824 15.9983Z" fill="currentColor"/><path d="M75.6433 8.11277C74.9939 7.70302 74.2601 7.49902 73.4417 7.49902C72.6234 7.49902 71.835 7.68367 71.1698 8.05474C70.7914 8.26576 70.4606 8.52428 70.1737 8.82675V7.73116H67.2295V18.8946H70.1737V12.4793C70.1737 12.0309 70.274 11.6299 70.4746 11.2747C70.6753 10.9195 70.9498 10.6451 71.2982 10.4517C71.6467 10.2582 72.0427 10.1615 72.4914 10.1615C73.1549 10.1615 73.7039 10.3778 74.1369 10.8104C74.5698 11.243 74.7862 11.7988 74.7862 12.4776V18.8929H77.7305V11.8286C77.7305 11.0883 77.5457 10.3849 77.1743 9.72187C76.803 9.05888 76.2944 8.52076 75.645 8.11277H75.6433Z" fill="currentColor"/><path d="M82.0285 7.73145H79.0843V18.8949H82.0285V7.73145Z" fill="currentColor"/><path d="M91.7314 8.71264C91.4445 8.43303 91.1084 8.19386 90.723 7.99865C90.0666 7.66628 89.3204 7.50098 88.4862 7.50098C87.4972 7.50098 86.6014 7.74366 85.7972 8.23079C84.9929 8.71792 84.3629 9.37738 83.9089 10.211C83.4531 11.0445 83.2243 11.9871 83.2243 13.037C83.2243 14.0869 83.4513 15.033 83.9089 15.8736C84.3647 16.7159 84.9947 17.3825 85.7972 17.8766C86.5997 18.3708 87.5042 18.617 88.5091 18.617C89.3274 18.617 90.0613 18.4517 90.7107 18.1193C91.089 17.9259 91.4199 17.6867 91.7067 17.4071V18.3866C91.7067 19.236 91.4322 19.9043 90.8831 20.3896C90.334 20.8768 89.5738 21.1194 88.6006 21.1194C87.8439 21.1194 87.1945 20.984 86.6542 20.7132C86.114 20.4424 85.6265 20.0449 85.1936 19.5209L83.3158 21.3973C83.8561 22.1693 84.5794 22.7672 85.4822 23.1928C86.3867 23.6166 87.4409 23.8294 88.6464 23.8294C89.8519 23.8294 90.8602 23.6008 91.763 23.1453C92.6676 22.6899 93.3733 22.0532 93.8836 21.2337C94.394 20.416 94.6492 19.4576 94.6492 18.362V7.73135H91.7296V8.71264H91.7314ZM90.5611 15.5482C90.1352 15.7874 89.6372 15.907 89.067 15.907C88.4968 15.907 88.0199 15.7839 87.5957 15.5359C87.1699 15.2897 86.839 14.9486 86.5997 14.5177C86.3603 14.0851 86.2407 13.5997 86.2407 13.0581C86.2407 12.4866 86.3603 11.9889 86.5997 11.5633C86.839 11.1395 87.1716 10.8036 87.5957 10.5556C88.0199 10.3094 88.5197 10.1846 89.0916 10.1846C89.6636 10.1846 90.1387 10.3077 90.5628 10.5556C90.9869 10.8036 91.316 11.1395 91.5483 11.5633C91.7806 11.9889 91.8968 12.4866 91.8968 13.0581C91.8968 13.6296 91.7806 14.108 91.5483 14.5406C91.316 14.9732 90.9887 15.3091 90.5628 15.5482H90.5611Z" fill="currentColor"/><path d="M104.333 8.04427C103.676 7.682 102.923 7.49911 102.073 7.49911C101.223 7.49911 100.47 7.68376 99.8135 8.05482C99.4492 8.26057 99.1307 8.51029 98.8509 8.80397V2.17236H95.9066V18.8947H98.8509V12.4794C98.8509 12.031 98.9512 11.63 99.1518 11.2748C99.3524 10.9195 99.627 10.6452 99.9754 10.4518C100.324 10.2583 100.72 10.1616 101.169 10.1616C101.832 10.1616 102.381 10.3779 102.814 10.8105C103.247 11.2431 103.463 11.7988 103.463 12.4776V18.893H106.408V11.8287C106.408 10.9793 106.226 10.2267 105.864 9.57071C105.501 8.91476 104.991 8.40477 104.335 8.04251L104.333 8.04427Z" fill="currentColor"/><path d="M115.494 7.73114H112.875V3.07617H109.931V7.73114H107.289V10.3022H109.931V18.8946H112.875V10.3022H115.494V7.73114Z" fill="currentColor"/><path d="M51.7018 5.85478C52.6232 5.85478 53.3702 5.10838 53.3702 4.18764C53.3702 3.26691 52.6232 2.52051 51.7018 2.52051C50.7804 2.52051 50.0335 3.26691 50.0335 4.18764C50.0335 5.10838 50.7804 5.85478 51.7018 5.85478Z" fill="currentColor"/><path d="M80.5554 5.85478C81.4768 5.85478 82.2238 5.10838 82.2238 4.18764C82.2238 3.26691 81.4768 2.52051 80.5554 2.52051C79.634 2.52051 78.8871 3.26691 78.8871 4.18764C78.8871 5.10838 79.634 5.85478 80.5554 5.85478Z" fill="currentColor"/></svg><span class="sep" aria-hidden="true"></span><h1 id="name"></h1></div><ol class="phase" id="phase"></ol></div>
<p class="status" id="status"></p>
<p class="lead"><span id="lead"></span><br><span class="scope" id="scope"></span></p>
<p class="news" id="news"></p>
<div id="body"></div>
${firstBox}
${xh.clashes}
${plan}
<div id="rest"></div>
</main>
<script>
const V=${data},ORD=${ord};
const e=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const PLACE={none:"위치 미정",device:"비공개",fact:"조건만 증명",public:"공개",code:"약속에 없음"};
function jo(w,a,b){const c=String(w).trim().slice(-1),k=c.charCodeAt(0);if(k>=0xac00&&k<=0xd7a3)return (k-0xac00)%28?a:b;if(/[0-9]/.test(c))return "013678".includes(c)?a:b;return a+"("+b+")"}
// What the chain learned, in the user's words, per kind of difference.
const LEAK={"fail-exposed":"원래 값이 체인에 그대로 남음","fail-recoverable":"체인 기록만으로 원래 값을 복원할 수 있음","fail-recoverable-direct":"체인 기록만으로 원래 값을 복원할 수 있음","fail-partial":"체인 기록으로 값의 일부를 복원할 수 있음","fail-partial-hash":"체인 기록으로 값의 일부를 복원할 수 있음","fail-path":"기록한 장부 칸을 보면 값을 추정할 수 있음","fail-split-read":"검사할 때와 기록할 때 서로 다른 값을 넣어도 통과함","fail-foreign-path":"다른 사람의 경로로도 통과함"};
let cur=0;
// What a difference means and what to do, in the user's words. The engine's own sentence
// stays under 자세히; a kind not in this table shows only the engine's sentence there.
const PLAIN={
 "fail-exposed":["체인에 {v} 값의 평문이 그대로 남습니다.","{v} 값은 커밋으로 가리고, 평문은 사용자 기기에만 보관하세요."],
 "fail-recoverable":["체인에 남은 건 {v} 값의 해시입니다. 원래 값은 추측하기 쉬워 후보를 대입해 찾았습니다.","값마다 새 난수(솔트)를 섞어 커밋하고, 난수는 사용자 기기에만 보관하세요."],
 "fail-recoverable-direct":["체인 기록만으로 {v} 값을 바로 계산할 수 있습니다.","{v} 값은 새 난수(솔트)와 함께 커밋하세요. 계산에 쓰이는 기록은 체인에 남기지 마세요."],
 "fail-partial":["체인 기록을 보면 {v} 값의 일부를 추정할 수 있습니다.","새 난수와 함께 값 전체를 커밋해 일부가 드러나는 마스킹을 대체하세요."],
 "fail-partial-hash":["후보를 대입해 해시를 비교하면 {v} 값의 일부를 추정할 수 있습니다.","새 난수와 함께 값 전체를 커밋해 일부가 드러나는 마스킹을 대체하세요."],
 "fail-path":["{v}에 따라 선택한 칸이나 갈래가 체인에 드러나 값을 추정할 수 있습니다.","값과 관계없이 같은 칸에 기록하거나, 칸 이름을 커밋으로 가리세요."],
 "fail-split-read":["{v} 값을 따로 읽기 때문에 검사할 때와 기록할 때 서로 다른 값을 넣어도 통과합니다.","비밀 값을 한 번 읽고, 검사와 기록에 그 값을 함께 쓰세요."],
 "fail-foreign-path":["다른 사람의 {v} 경로를 써도 증명이 통과합니다.","내 비밀로 경로의 리프를 다시 계산하고, 묶음의 루트와 대조하세요."]};
function plain(x,label){const t=PLAIN[x.row];return t?{real:t[0].split("{v}").join(label||x.name),next:t[1].split("{v}").join(label||x.name)}:null}
function more(x){return '<details class="more"><summary>자세히</summary><dl><dt>엔진 설명</dt><dd>'+e(x.meaning)+'</dd>'+(x.next?'<dt>엔진 조치</dt><dd>'+e(x.next)+'</dd>':'')+'<dt>판정 근거</dt><dd class="m">'+e(x.evidence)+'</dd></dl></details>'}
function item(x){const p=x.row&&x.row.startsWith("fail-")?plain(x):null;if(p||(x.row&&x.row.startsWith("fail-")))return '<div class="it" id="d-'+e(x.id)+'"><button aria-expanded="false"><span><span class="nm">'+e(x.name)+'</span>'+(x.step&&x.step!==x.name?' <span class="sub">'+e(x.step)+'</span>':'')+'<br>'+e(p?p.real:LEAK[x.row]||"약속과 다르게 노출됨")+'</span><span class="chev">›</span></button><div class="idet"><dl>'+(p?'<dt>다음 행동</dt><dd>'+e(p.next)+'</dd>':'')+'</dl>'+more(x)+'</div></div>';
 return '<div class="it"'+(x.id?' id="d-'+e(x.id)+'"':'')+'><button aria-expanded="false"><span><span class="nm">'+e(x.name)+'</span>'+(x.step&&x.step!==x.name?' <span class="sub">'+e(x.step)+'</span>':'')+'</span><span class="chev">›</span></button><div class="idet"><dl><dt>설명</dt><dd>'+e(x.meaning)+'</dd>'+(x.next?'<dt>다음 행동</dt><dd>'+e(x.next)+'</dd>':'')+'<dt>판정 근거</dt><dd class="m">'+e(x.evidence)+'</dd></dl></div></div>'}
// One promise and who checks it. The reason and the source sit under the fold.
function whoItem(x){return '<div class="it"><button aria-expanded="false"><span><span class="nm">'+e(x.name)+'</span>'+(x.sub?' <span class="sub">'+e(x.sub)+'</span>':'')+(x.state?'<br>'+e(x.state):'')+'</span><span class="chev">›</span></button><div class="idet"><dl><dt>설명</dt><dd>'+e(x.why)+'</dd>'+(x.next?'<dt>다음 행동</dt><dd>'+e(x.next)+'</dd>':'')+'<dt>근거</dt><dd class="m">'+e(x.basis)+'</dd></dl></div></div>'}
function whoLine(v){const w=v.who||{pk:[],mx:[],none:[]};return '확인 주체 · Proof Kit '+(v.pending?'실행 전 ':'실행 결과 ')+w.pk.length+'건 · midnight-expert 검토 영역 '+w.mx.length+'건 · 확인 도구 없음 '+w.none.length+'건'}
function whoSection(v){
 const w=v.who||{pk:[],mx:[],none:[]},c=v.counts,bad=new Set(w.pk.filter(x=>x.st==="diff").map(x=>x.rid)).size;
 let r='<section id="who"><div class="sh"><h2>약속별 확인 주체</h2></div>';
 // Proof Kit's own rows repeat the board, so they stay folded; the two other groups are the gaps.
 r+='<details class="fold"><summary>Proof Kit '+(v.pending?'실행 전 ':'실행 결과 ')+w.pk.length+'건'+(bad?' <span class="n">약속과 다름 '+bad+'건</span>':'')+'</summary><p class="sub">'+(c?'로컬 런타임에서 실행 '+c.runs+'회. ':'')+'증명 생성과 체인 제출 단계는 실행하지 않습니다.</p><ul>'+w.pk.map(x=>'<li><b>'+e(x.name)+'</b> · '+e(x.sub)+' · '+(x.st==="diff"?'<span class="n">'+e(x.state)+'</span>':e(x.state))+'</li>').join("")+'</ul></details>';
 r+='<p class="head">midnight-expert 검토 영역 '+w.mx.length+'건</p><p class="sub">/audit-compact를 실행하면 위협 목록에 따라 검토하는 영역입니다. midnight-expert는 이 명세를 읽지 않으며, 실행 여부와 결과는 이 지도에 나오지 않습니다.</p>'+w.mx.map(whoItem).join("");
 r+='<p class="head">확인 도구 없음 '+w.none.length+'건</p><p class="sub">Proof Kit과 midnight-expert 모두 이 약속과 대조하지 않는 항목입니다.</p>'+w.none.map(whoItem).join("");
 return r+'</section>';
}
function stampText(t){return String(t).split(" · ").join(", ")}
const OPS={">=":"이상","<=":"이하","!=":"아님","==":"같음",">":"초과","<":"미만"};
function sayFact(code,label,input){const parts=String(code||"").split(/\\s*(&&|\\|\\|)\\s*/);if(parts.length>1)return parts.map((x,i)=>i%2?(x==="&&"?" 그리고 ":" 또는 "):sayOne(x,label,input)).join("");return sayOne(code,label,input)}
function sayOne(code,label,input){const m=/^\\s*([A-Za-z_][\\w.]*)\\s*(>=|<=|==|!=|>|<)\\s*(.+?)\\s*$/.exec(code||"");if(!m)return code||"조건을 충족함";const nm=m[1]===String(input).split(":").pop()?label:m[1];const op=OPS[m[2]];return op==="같음"?nm+", "+m[3]+jo(m[3],"과","와")+" 같음":nm+", "+m[3]+" "+op}
function vals(v){const W=new Map();for(const p of v.places)for(const x of p.values){if(!W.has(x.input))W.set(x.input,Object.assign({},x,{place:p.id,all:new Set()}));W.get(x.input).all.add(p.id)}for(const x of v.undecided||[])if(!W.has(x.input))W.set(x.input,Object.assign({},x,{place:"none"}));for(const x of v.unlisted||[])if(!W.has(x.input))W.set(x.input,Object.assign({},x,{place:"code"}));return W}
function diffOf(v,x){return v.diffs.find(d=>d.id===(x.result&&x.result.id||x.input))||null}
function chip(x,cls,ok){const st=ok?"ok":x.result&&x.result.st;return '<button type="button" class="chip'+(cls?' '+cls:'')+(st==="diff"?' bad':'')+(st==="untested"?' untested':'')+'" data-id="'+e(x.input)+'" data-place="'+e(x.place)+'" data-stamp="'+e(ok?"":x.result&&x.result.text)+'">'+e(x.label)+'</button>'}
function cross(inner,bad){return '<span class="cross'+(bad?' bad':'')+'"><i></i>'+inner+'</span>'}
function allowAt(x,c){if(!c||!x.at)return null;const a=x.at[c],b=x.at[""];if(!a&&!b&&Object.keys(x.at).length)return {places:[],facts:[]};if(!a&&!b)return null;return {places:[...(a?a.places:[]),...(b?b.places:[])],facts:[...(a?a.facts:[]),...(b?b.facts:[])]}}
function under(d,x,key){return d.id===key||d.id===x.input||String(d.id||"").startsWith(x.input+".")}
function rightSide(ids,W,v,shown,c){
 const out=[],bad=new Set();
 for(const id of ids){const x=W.get(id);if(x.result&&x.result.st==="diff"){const key=x.result.id||x.input,ds=v.diffs.filter(d=>under(d,x,key)&&!shown.has(d)&&(!c||!d.circ||!d.circ.length||d.circ.includes(c)));if(!ds.length&&v.diffs.some(d=>under(d,x,key)))continue;ds.forEach(d=>shown.add(d));bad.add(id);const seen=new Set(),one=(ds.length?ds:[diffOf(v,x)]).filter(d=>{const k=d?d.row:"";if(seen.has(k))return false;seen.add(k);return true});for(const d of one)out.push(cross('<button type="button" class="chip bad" data-id="'+e(id)+'" data-diff="'+(d?v.diffs.indexOf(d):-1)+'">'+e(x.label)+' · '+e(d?LEAK[d.row]||"약속과 다르게 노출됨":"약속과 다름")+'</button>',true))}}
 for(const id of ids){const x=W.get(id),A=allowAt(x,c);if(A?A.places.includes("fact"):x.all&&x.all.has("fact"))out.push(cross('<button type="button" class="chip proof" data-id="'+e(id)+'">조건만 증명 · '+e((A?A.facts:x.facts).map(f=>sayFact(f,x.label,id)).join(", ")||"조건을 충족함")+'</button>'))}
 for(const id of ids){const x=W.get(id),A=allowAt(x,c);if((A?A.places.includes("public"):x.all&&x.all.has("public"))&&!bad.has(id))out.push(cross(chip(x,"pub",x.result&&x.result.st==="diff")))}
 // Without a spec line, a value the run saw disclosed on purpose still shows where it went.
 for(const id of ids){const x=W.get(id);if(x.place==="code"&&!bad.has(id)&&x.result&&x.result.st==="ok"&&/공개/.test(x.result.text||""))out.push(cross(chip(x,"pub")))}
 return out.join("")||'<span class="nil">체인에 남는 값 없음</span>';
}
function stepRow(f,i,W,v,used,shown){
 const top=id=>{if(W.has(id))return id;const k=[...W.keys()].filter(w=>String(id).startsWith(w+".")).sort((a,b)=>b.length-a.length)[0];return k||null};
 const ids=[...new Set(f.u.map(top).filter(Boolean))];if(!f.off)ids.forEach(id=>used.add(id));
 const L=ids.filter(id=>{const x=W.get(id),A=allowAt(x,f.c);return ["device","fact"].includes(x.place)||(x.place==="public"&&A&&!A.places.includes("public"))}).map(id=>chip(W.get(id))).join("");
 const M=ids.filter(id=>["none","code"].includes(W.get(id).place)).map(id=>chip(W.get(id),W.get(id).place==="code"?"code":"und")).join("");
 const R=f.off?"":rightSide(ids,W,v,shown,f.c);
 return '<li class="step'+(f.off?' off':'')+'" data-step="'+i+'" data-name="'+e(f.n)+'"><div class="who" tabindex="0"><i class="no">'+String(i+1).padStart(2,"0")+'</i><div><b'+(f.s?' class="has"':'')+'>'+e(f.n)+'</b><span>'+e(f.a||"수행자 미지정")+'</span>'+(f.s?'<em class="tip">'+e(f.s)+'</em>':'')+'</div></div><div class="zone"><div class="h">'+(f.off?'<span class="offnote">체인 밖에서 진행</span>':L)+'</div><div class="line"></div><div class="p">'+R+'</div>'+(M?'<div class="mid">'+M+'</div>':'')+'</div><div class="det" hidden></div></li>';
}
function board(v){
 const W=vals(v),used=new Set(),shown=new Set();
 let h=(v.flow||[]).map((f,i)=>stepRow(f,i,W,v,used,shown)).join("");
 const rest=[...W.keys()].filter(id=>!used.has(id)||v.diffs.some(d=>under(d,W.get(id),(W.get(id).result&&W.get(id).result.id)||id)&&!shown.has(d)));
 if(rest.length)h+=stepRow({n:(v.flow||[]).length?"단계 미지정":"값",a:rest.length+"개",u:rest},-1,W,v,used,shown).replace('<i class="no">00</i>','<i class="no"></i>').replace('class="step"','class="step loose"');
 return {W,h};
}
function valueDet(x,v){
 const ask="「"+x.label+"」의 위치를 바꾸고 싶어. 어떤 선택지가 있고, 각각 뭐가 달라지는지 알려 줘.";
 return '<h3>'+e(x.label)+'</h3><dl><dt>위치</dt><dd>'+e(x.all&&x.all.size>1?[...x.all].map(p=>PLACE[p]).join(", "):PLACE[x.place])+(x.share?' · '+e(x.share)+'에게도 공유':'')+'</dd>'+(x.why?'<dt>'+(x.assumed?'추천 이유':'이유')+'</dt><dd>'+e(x.why)+'</dd>':'')+(x.assumed?'<dt>정한 방식</dt><dd>추천안 적용</dd>':'')+(x.clash?'<dt>충돌</dt><dd>충돌 해결 중</dd>':'')+(x.place==="code"?'<dt>명세</dt><dd>코드에만 있는 값입니다.</dd>':'')+(x.place==="fact"?'<dt>조건</dt><dd><code>'+e(x.facts.join(", "))+'</code></dd>':'')+(!v.pending&&x.result&&x.result.st!=="none"?'<dt>실행 결과</dt><dd>'+e(stampText(x.result.text))+'</dd>':'')+(x.place!=="none"?'<dt>확인 주체</dt><dd>'+(x.result&&x.result.st==="untested"?'midnight-expert 검토 영역 (/audit-compact)':v.pending?'Proof Kit (실행 전)':'Proof Kit 실행')+'</dd>':'')+'<dt>코드 이름</dt><dd><code>'+e(x.input)+'</code></dd>'+(x.place!=="code"?'<dt>위치 변경 요청</dt><dd><button class="copy" data-copy="'+e(ask)+'">'+e(ask)+' (복사)</button></dd>':'')+'</dl>';
}
function diffDet(x,v,i){
 const d=(i>=0&&v.diffs[i])||diffOf(v,x)||{};const pl=plain(d,x.label);const factOnly=x.place==="fact"&&/^fail-(exposed|recoverable|partial)/.test(d.row||"");if(pl&&factOnly)pl.next="「"+x.label+"」 값은 체인에 쓰지 말고, 약속한 조건("+x.facts.join(", ")+")이 맞는지만 공개하세요. 값을 장부에 쓰는 줄을 지우면 됩니다.";const fix="체인 기록에서 「"+x.label+"」 값이 드러났어. "+(factOnly?"약속대로 조건만 증명하도록 고쳐 줘.":"약속대로 숨기도록 고쳐 줘.");
 const m=/recovered the hidden value (.+?) after (\\d+) candidates/.exec(d.evidence||"");
 return '<h3>'+e(x.label)+' · 약속과 다름</h3><dl><dt>실제 결과</dt><dd>'+e(pl?pl.real:LEAK[d.row]||"약속과 다르게 노출됨")+(m?' · 후보 '+e(m[2])+'개를 대입해 원래 값 '+e(m[1])+jo(m[1],'을','를')+' 찾음':'')+'</dd>'+(x.why?'<dt>약속</dt><dd>'+e(x.why)+'</dd>':'')+(pl?'<dt>다음 행동</dt><dd>'+e(pl.next)+'</dd>':'')+'<dt>수정 요청</dt><dd><button class="copy" data-copy="'+e(fix)+'">'+e(fix)+' (복사)</button></dd><dt></dt><dd>'+more(d)+'</dd></dl>';
}
function openDet(step,html,bad){const d=step.querySelector(".det");d.innerHTML=html;d.classList.toggle("bad",!!bad);d.hidden=false;d.querySelectorAll(".copy").forEach(bindCopy)}
function bindCopy(x){x.onclick=ev=>{ev.stopPropagation();const t=x.dataset.copy;const done=()=>{x.textContent="복사했습니다. Claude 대화에 붙여 넣으세요."};if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(done,()=>{});else{const a=document.createElement("textarea");a.value=t;document.body.append(a);a.select();try{document.execCommand("copy");done()}catch{}a.remove()}}}
function keyOf(c){const s=c.closest(".step");return (s?s.dataset.name:"")+"|"+c.dataset.id+"|"+(c.dataset.place?"v":c.classList.contains("proof")?"p":"x")}
function remember(){try{const pos={},chips={},steps=[];document.querySelectorAll(".step[data-name]").forEach(s=>steps.push(s.dataset.name));document.querySelectorAll(".chip[data-id]").forEach(c=>{const r=c.getBoundingClientRect();chips[keyOf(c)]={x:r.left+scrollX,y:r.top+scrollY,c:!!c.closest(".cross")};if(c.dataset.place&&!pos[c.dataset.id])pos[c.dataset.id]={place:c.dataset.place,stamp:c.dataset.stamp}});const opened=[...document.querySelectorAll(".step .det:not([hidden])")].map(d=>({s:d.closest(".step").dataset.name,k:d.dataset.key||""}));sessionStorage.setItem("pk",JSON.stringify({cur,y:scrollY,pos,chips,steps,opened}))}catch{}}
function reopen(list){for(const o of list){const st=[...document.querySelectorAll(".step[data-name]")].find(x=>x.dataset.name===o.s);if(!st||!o.k)continue;const [id,di]=o.k.split("!"),cs=[...st.querySelectorAll(".chip[data-id]")].filter(x=>x.dataset.id===id&&(!!x.dataset.diff)===(di!==undefined)),c=cs.find(x=>di===undefined||x.dataset.diff===di)||cs[0];if(!c)continue;const d=st.querySelector(".det");const k=c.dataset.id+(c.dataset.diff?"!"+c.dataset.diff:"");if(d.hidden||d.dataset.key!==k)c.click()}}
function replay(k){
 const news=[],seen=new Set(),changed=[];
 document.querySelectorAll(".chip[data-place]").forEach(c=>{
  const id=c.dataset.id;if(seen.has(id))return;seen.add(id);
  const o=k.pos[id],nm=c.textContent;
  if(!o){changed.push(id);news.push('<b>'+e(nm)+'</b> 추가');return}
  const moved=o.place!==c.dataset.place,stamped=o.stamp!==c.dataset.stamp;
  if(moved)news.push('<b>'+e(nm)+'</b> · '+e(PLACE[o.place])+' → '+e(PLACE[c.dataset.place]));
  else if(stamped)news.push('<b>'+e(nm)+'</b> · '+e(stampText(c.dataset.stamp)));
  if(moved||stamped)changed.push(id);
 });
 // Only a value that changed moves: from where it sat to where it sits now, once. A tab in
 // the background shows the final state without motion.
 // Only a value that changed moves, once: from where it sat to where it sits now, on a spring
 // that slows into place with no visible bounce. While it travels it lifts a little (scale and
 // shadow) and settles flat on arrival. An arrow to the chain draws in the last part of the trip,
 // so its tip reaches the line just as the chip lands. A tab in the background, or a reader who
 // asked for less motion, gets the final state.
 const chips=k.chips||{},still=document.hidden||matchMedia("(prefers-reduced-motion:reduce)").matches;
 const SPRING=CSS.supports("transition-timing-function","linear(0,1)")?"linear(0,0.046,0.154,0.29,0.431,0.564,0.68,0.776,0.853,0.911,0.953,0.982,1.001,1.012,1.018,1.02,1.019,1.017,1.015,1.012,1.009,1.007,1.005,1.003,1)":"cubic-bezier(.22,1,.36,1)";
 const T=520,lift=getComputedStyle(document.documentElement).getPropertyValue("--lift").trim();
 if(!still)document.querySelectorAll(".chip[data-id]").forEach(c=>{
  if(!changed.includes(c.dataset.id))return;
  const o=chips[keyOf(c)],x=c.closest(".cross"),arrow=x&&!(o&&o.c)?x.querySelector("i"):null;
  if(!o){if(!k.chips)return;
   if(arrow)arrow.animate([{transform:"scaleX(0)"},{transform:"scaleX(1)"}],{duration:300,easing:"cubic-bezier(.3,0,.2,1)",fill:"backwards"});
   c.animate([{opacity:0,transform:"translateX(-8px) scale(.96)"},{opacity:1,transform:"none"}],{duration:T-120,delay:arrow?200:0,easing:SPRING,fill:"backwards"});
   return}
  const r=c.getBoundingClientRect(),dx=o.x-(r.left+scrollX),dy=o.y-(r.top+scrollY);
  if(Math.abs(dx)<1&&Math.abs(dy)<1)return;
  c.classList.add("flip");
  c.animate([{transform:"translate("+dx+"px,"+dy+"px)"},{transform:"none"}],{duration:T,easing:SPRING});
  c.animate([{scale:"1",boxShadow:"0 0 0 transparent"},{scale:"1.04",boxShadow:lift,offset:.35},{scale:"1",boxShadow:"0 0 0 transparent"}],{duration:T,easing:"ease-in-out"}).finished.then(()=>c.classList.remove("flip"),()=>{});
  if(arrow)arrow.animate([{transform:"scaleX(0)"},{transform:"scaleX(1)"}],{duration:T-220,delay:220,easing:"cubic-bezier(.3,0,.2,1)",fill:"backwards"});
 });
 changed.forEach(id=>document.querySelectorAll('.chip[data-id="'+CSS.escape(id)+'"]').forEach(c=>c.classList.add("just")));
 const gone=Object.keys(k.pos).filter(id=>!seen.has(id));
 if(gone.length)news.push('지도에서 빠진 값 '+gone.length+'개');
 document.getElementById("news").innerHTML=news.length?(news.length>1?'방금 '+news.length+'개 변경됨 · ':'방금 변경됨 · ')+news.slice(0,3).join(', ')+(news.length>3?' 외 '+(news.length-3)+'개':''):'';
}
function draw(){
 const v=V[cur],c=v.counts,ck=v.check||{open:0,unhandled:0,typed:0};
 document.getElementById("name").textContent=v.contract.split(/[\\\\/]/).pop();
 const {W,h:rows}=board(v);
 const n=p=>[...W.values()].filter(x=>x.place===p).length,has=p=>[...W.values()].filter(x=>x.all&&x.all.has(p)).length;
 const pub=has("public"),hid=W.size-pub-n("none")-n("code"),open=n("none")+n("code");
 const ph=v.pending?(W.size-open?1:0):2;
 document.getElementById("phase").innerHTML=["기획 문장","값 배치","실행 결과"].map((t,i)=>'<li'+(i===ph?' class="on"':'')+'>'+t+'</li>').join("");
 let st;
 if(v.pending){const todo=[open?'위치 미정 '+open+'개':'',ck.open?'미결정 사항 '+ck.open+'건':'',ck.unhandled?'수명 주기 답변 없음 '+ck.unhandled+'건':''].filter(Boolean);
  st=todo.length?'기획 중 · '+todo.join(' · '):'값 '+W.size+'개의 위치를 모두 정했습니다.'}
 else{const k=new Set(v.diffs.map(d=>d.id)).size;st=k?'<span class="n">약속과 다르게 처리된 값 '+k+'개</span>':'테스트한 범위에서 약속과 다른 값이 없었습니다.'}
 if(ck.clash)st='해결할 충돌 '+ck.clash+'건. '+st;
 document.getElementById("status").innerHTML=st;
 document.getElementById("scope").textContent=whoLine(v);
 document.getElementById("lead").textContent=v.pending?"아직 실행하지 않았습니다. 단계별로 내 기기에 남는 값과 파란 선을 넘어 체인에 남는 값을 볼 수 있습니다.":"실행 "+c.runs+"회"+(c.untestable?" · 테스트 안 함 "+c.untestable+"건":"")+". 단계별로 내 기기에 남은 값과 파란 선을 넘어 체인에 남은 값을 볼 수 있습니다.";
 const seg=V.length>1?'<div class="seg" role="group" aria-label="버전">'+V.map((w,i)=>'<button data-v="'+i+'" aria-pressed="'+(i===cur)+'">'+e(w.title)+'</button>').join("")+'</div>':'';
 let h=seg+'<ol class="board" aria-label="단계마다 숨김과 공개"><li class="cols"><div></div><div class="zone"><div class="h"><b>비공개 '+hid+'개</b><small>내 기기와 증명 내부</small></div><div class="line"></div><div class="p"><b>공개 '+pub+'개'+(has("fact")?' · 조건 '+has("fact")+'개':'')+(v.diffs&&v.diffs.length?' · <span class="n">약속과 다름 '+new Set(v.diffs.map(d=>d.id)).size+'개</span>':'')+'</b><small>누구나 볼 수 있는 체인 기록</small></div></div></li>';
 h+=W.size?rows:'<li class="step"><div class="who"></div><div class="zone"><div class="h"></div><div class="line"></div><div class="p"><span class="nil">값 없음</span></div></div></li>';
 h+='</ol>';
 const unt=[...W.values()].filter(x=>x.result&&x.result.st==="untested").length;
 const foot=[open?'선 위의 연한 파란색 값 '+open+'개는 위치가 아직 정해지지 않았습니다.':'',unt&&!v.pending?'흐리게 표시된 값 '+unt+'개는 테스트하지 않았습니다.':'',v.quiet.length?'비공개 입력이 없는 단계 · '+v.quiet.map(e).join(", "):''].filter(Boolean);
 if(foot.length)h+='<p class="foot">'+foot.join(' ')+'</p>';
 const b=document.getElementById("body");b.innerHTML=h;
 let r='';
 if(!v.pending){
  r+='<section><div class="sh"><h2>약속과 다른 결과</h2></div>';
  if(v.noSpec) r+='<p class="head"><span class="n">명세 없이 판정</span></p><p class="sub">'+e(v.noSpec)+'</p>';
  r+=v.diffs.length?'<p class="head"><span class="n">'+v.diffs.length+'건</span></p>'+v.diffs.map(item).join(""):'<p class="head">테스트한 범위에서 약속과 다른 값이 없었습니다.</p>';
  if(v.clues.length) r+='<p class="head">동작을 연결할 수 있는 단서 '+v.clues.length+'건</p><p class="sub">참고 항목입니다. 명세에서 서로 연결되면 안 된다고 정한 동작에 같은 값을 쓰면 같은 기록이 남습니다. 실제로 두 동작을 연결할 수 있는지는 테스트하지 않았습니다.</p>'+v.clues.map(item).join("");
  if(v.checks.length) r+='<p class="head">명세가 허용한 공개 '+v.checks.length+'건</p><p class="sub">명세에서 허용한 내용과 실제로 체인에 남은 기록을 비교해 보세요.</p>'+v.checks.map(item).join("");
  r+='</section>'+whoSection(v)+'<section><div class="sh"><h2>테스트하지 않은 항목</h2></div>';
  r+='<p>테스트 안 함 '+c.untestable+'건 · 복원 시도 없음 '+c.assumed+'건'+(c.unshown?' · 가려졌는지 미확인 '+c.unshown+'건':'')+' · 엔진에서 확인하지 않은 명세 항목 '+c.unchecked+'건</p><p class="sub">결과는 실행 '+c.runs+'회의 테스트 범위에만 해당합니다. 테스트 대상은 A1 노출, A2 복원, A5 경로, T2 나눠 읽기, T4 다른 사람의 경로입니다.</p>';
  if(ck.typed||ck.asked) r+='<p class="sub">기획 점검 항목(문장 유형 '+ck.typed+'개, 수명 주기)은 실행 테스트 범위 밖입니다.'+[ck.open?'미결정 '+ck.open+'건':'',ck.unhandled?'미처리 '+ck.unhandled+'건':''].filter(Boolean).map((t,i)=>(i?' · ':' ')+t).join('')+'</p>';
  r+=v.untested.map(item).join("");
  r+='</section>';
 }
 // Before a run the promises and who will check them are all there is below the plan.
 else r+=whoSection(v);
 const R=document.getElementById("rest");R.innerHTML=r;
 R.querySelectorAll(".it>button").forEach(x=>x.onclick=()=>{const it=x.parentElement,o=!it.hasAttribute("open");it.toggleAttribute("open",o);x.setAttribute("aria-expanded",o)});
 b.querySelectorAll(".seg button").forEach(x=>x.onclick=()=>{const k=+x.dataset.v;if(k===cur)return;b.classList.add("out");setTimeout(()=>{cur=k;draw();b.classList.remove("out")},150)});
 // A difference from the promise opens where it crosses the line; every other value opens on click.
 b.querySelectorAll('.chip[data-diff]').forEach(x=>openDet(x.closest(".step"),diffDet(W.get(x.dataset.id),v,+x.dataset.diff),true));
 b.querySelectorAll(".chip").forEach(x=>{
  const same=()=>b.querySelectorAll('.chip[data-id="'+CSS.escape(x.dataset.id)+'"]');
  x.onmouseenter=()=>same().forEach(y=>y.classList.add("hl"));x.onmouseleave=()=>same().forEach(y=>y.classList.remove("hl"));
  x.onclick=()=>{const s=x.closest(".step"),d=s.querySelector(".det"),w=W.get(x.dataset.id),key=x.dataset.id+(x.dataset.diff?"!"+x.dataset.diff:"");
   if(!d.hidden&&d.dataset.key===key){d.hidden=true;x.classList.remove("on");return}
   s.querySelectorAll(".chip.on").forEach(y=>y.classList.remove("on"));x.classList.add("on");
   openDet(s,x.dataset.diff?diffDet(w,v,+x.dataset.diff):valueDet(w,v),!!x.dataset.diff);d.dataset.key=key};
 });
 b.querySelectorAll(".who").forEach(w=>w.onclick=()=>{if(matchMedia("(max-width:760px)").matches)w.closest(".step").classList.toggle("show")});
}
draw();
try{const k=JSON.parse(sessionStorage.getItem("pk")||"null");sessionStorage.removeItem("pk");if(k){if(V[k.cur]&&k.cur!==cur){cur=k.cur;draw()}reopen(k.opened||[]);scrollTo(0,k.y);if(k.pos)replay(k)}}catch{}
${liveJs}
addEventListener("hashchange",()=>{const t=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(t&&!t.hasAttribute("open"))t.querySelector("button").click()});
</script>
</body>
</html>
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const args = process.argv.slice(2);
	let specPath;
	let out = "privacy-map.html";
	const titles = [];
	const reports = [];
	let live = false;
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--spec") specPath = args[++i];
		else if (args[i] === "--out") out = args[++i];
		else if (args[i] === "--title") titles.push(args[++i]);
		else if (args[i] === "--live") live = true;
		else reports.push(args[i]);
	}
	if (reports.length > 2 || (reports.length === 0 && !specPath)) {
		process.stderr.write(
			"usage: plan-map.mjs [--spec privacy-spec.json] [<report.json> [<report-b.json>]] [--title a [--title b]] [--out file.html] [--live]\n" +
				"  with --spec and no report: the promises only, marked 실행 전 (before any engine run)\n",
		);
		process.exit(2);
	}
	const spec = specPath ? JSON.parse(readFileSync(specPath, "utf8")) : null;
	const views = reports.length
		? reports.map((f, i) =>
				view(spec, JSON.parse(readFileSync(f, "utf8")), titles[i] ?? (i === 0 ? "A안" : "B안")),
			)
		: [view(spec, null, titles[0] ?? "A안", specPath)];
	if (live) {
		// The stamp is a hash of what the page shows, so writing the same plan again does not
		// reload an open page.
		const stamp = createHash("sha256")
			.update(JSON.stringify([spec?.story ?? null, views]))
			.digest("hex")
			.slice(0, 16);
		writeFileSync(out, render(spec, views, { stamp, src: `${basename(out)}.live.js` }));
		writeFileSync(
			`${out}.live.js`,
			`window.__pkLive&&window.__pkLive(${JSON.stringify(stamp)});\n`,
		);
	} else writeFileSync(out, render(spec, views));
	process.stdout.write(`${out}\n`);
}
