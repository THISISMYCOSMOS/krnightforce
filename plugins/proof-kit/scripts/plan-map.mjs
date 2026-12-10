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
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { GUIDE, classify, fill } from "./next-steps.mjs";

const PLACES = [
	{ id: "device", label: "내 기기에만" },
	{ id: "fact", label: "조건만 증명" },
	{ id: "public", label: "체인에 공개" },
];

const PATH_FACT = "어느 칸(갈래)을 골랐는지만 공개, 값은 숨김";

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
export function resultFor(report, input, places = new Set()) {
	const entries = [];
	for (const u of report.units ?? [])
		for (const i of u.inputs ?? [])
			if (i.input === input || i.input.startsWith(`${input}.`))
				entries.push({ circuit: u.circuit, i });
	if (entries.length === 0) {
		const down = (report.units ?? [])
			.filter((u) => u.status === "untestable")
			.map((u) => u.circuit);
		return down.length > 0
			? { st: "untested", text: "미시험 (단계 실행 실패)" }
			: // The spec names it, but no circuit of the compiled contract takes it: the plan and
				// the code no longer talk about the same value.
				{ st: "gone", text: "코드에 없음" };
	}
	const findings = entries.flatMap((e) => e.i.findings ?? []);
	// The detail item is keyed by the input the engine reported (a leaf such as
	// witness:profile.age), so link to that, not to the spec's parent name.
	const failed = entries.find((e) => (e.i.findings ?? []).some((f) => f.failure));
	if (failed) return { st: "diff", text: "약속과 다름", id: failed.i.input };
	if (entries.some((e) => e.i.status === "untestable")) return { st: "untested", text: "미시험" };
	if (findings.some((f) => f.evidence?.entropyAssumed))
		return { st: "untested", text: "미시험 (복원 시도 없음)" };
	const onChain = findings.filter((f) => f.onChain);
	if (onChain.some((f) => f.disclosure === "spec")) return { st: "ok", text: "공개, 명세대로" };
	if (onChain.some((f) => f.disclosure === "declared"))
		return { st: "ok", text: "공개, 코드에서 직접" };
	const masked = places.has("public") ? "공개 허용, 실제 기록은 가린 값만" : "가린 값만 체인에";
	if (onChain.some((f) => f.kind === "TAG"))
		return { st: "ok", text: `${masked} · 같은 값이면 같은 기록` };
	if (onChain.some((f) => f.kind === "MASKED")) return { st: "ok", text: masked };
	return { st: "ok", text: "체인 기록에 흔적 없음" };
}

function labelOf(spec, input) {
	return spec?.story?.labels?.[input] ?? input.replace(/^(witness|arg):/, "");
}

/** The step's name in the user's words: the part of `does` before its conditions. */
function stepOf(spec, circuit) {
	const does = spec?.story?.steps?.find((s) => s.circuit === circuit)?.does;
	return does ? does.split(",")[0].trim() : circuit;
}

/**
 * Everything the page shows for one report. With no report (right after /proof:spec, before
 * any engine run) it shows the promises only, each marked "실행 전": nothing is checked yet.
 */
export function view(spec, report, title, source = null) {
	if (!report) return pendingView(spec, title, source);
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
		assumed: p?.assumed ?? false,
		why: p?.why ?? null,
		result: resultFor(report, input, p?.places),
	});
	const detail = (it) => ({
		id: it.input,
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
				meaning: `명세: ${it.says ?? "(문장 없음)"} · 실제 기록: ${it.kind}, ${it.detail ?? ""}`,
				next: ko(it, "next"),
				evidence: it.saw ?? evidence(it),
			})),
		// Only what a run showed to differ from the promise. A linking clue is read from tags
		// already found, not from an attack, so it is listed apart and never counted as a
		// difference: a contract with no failure must not show a red count.
		diffs: items.filter((it) => it.row?.startsWith("fail-")).map(detail),
		clues: items.filter((it) => it.row === "link-clue").map(detail),
		notes: specNotes(spec),
		untested: items
			.filter((it) => it.row === null || /^(untestable|note-|unchecked|verifier)/.test(it.row))
			// Spec lines no attack reads are grouped under their own words (notes), not
			// repeated one row each under an engine key.
			.filter(
				(it) => it.row !== "note-tag" && it.row !== "note-no-hidden" && it.row !== "unchecked-spec",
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
			untestable: (report.summary?.untestable ?? 0) + (report.summary?.untestableCircuits ?? 0),
			assumed: report.summary?.assumed ?? 0,
			unchecked: report.summary?.unchecked ?? 0,
			runs: report.summary?.runs ?? 0,
		},
		engine: report.version,
	};
}

// The plan check of /proof:spec step 1 (design-tips.md, Part D): a type per plan sentence
// with what that type needs, and the five lifecycle answers. None of it is tested by a run.
const TYPES = {
	"own-fact": { label: "본인 값의 사실", needs: "그 값을 보증할 쪽" },
	membership: { label: "집단 소속", needs: "등록하는 쪽. 집단 크기가 곧 익명 범위" },
	once: { label: "1회 제한", needs: "'1회'의 단위, 사용자가 보관할 비밀" },
	total: { label: "합계", needs: "선택이 공개되거나, 집계자 한 명을 믿어야 함", open: true },
	compare: {
		label: "비교",
		needs: "사람마다 두 번 호출하고 공개하지 않은 사람을 처리하거나, 모든 값을 보는 주최자",
		open: true,
	},
	time: { label: "시각", needs: "시각의 출처. 기준 시각은 공개됨" },
	"real-world": {
		label: "현실 사실",
		needs: "증명으로는 확인 못 함. 확인하고 보증할 쪽",
		open: true,
	},
	cancel: { label: "취소", needs: "이미 발급한 것을 무효로 만드는 방법", open: true },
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
			chosen,
			open: Boolean(t?.open) && !chosen,
		};
	});
	const life = story?.lifecycle;
	const lifecycle = LIFECYCLE.map(([key, label]) => {
		const raw = typeof life?.[key] === "string" ? life[key].trim() : "";
		if (!raw) return { label, state: "unasked", text: "아직 묻지 않음" };
		// "not handled", with or without a note after it ("not handled (refunds are out of scope)").
		if (/^not handled/i.test(raw)) {
			const note = raw.replace(/^not handled\s*/i, "");
			return { label, state: "unhandled", text: note ? `미처리 ${note}` : "미처리" };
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
			benefit = { state: "unasked", text: "아직 묻지 않음", oneSided: null };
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
					? "도입하는 쪽 아직 묻지 않음"
					: oneSided
						? `도입하는 쪽(${adopter})이 얻는 것 없음`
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
	const known = new Set([
		...promises(spec).map((p) => p.input),
		...Object.keys(story.labels ?? {}),
	]);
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
					if (id && known.has(id)) uses.add(id);
				}
		return {
			off: !st.circuit,
			name: String(st.does ?? "")
				.split(",")[0]
				.trim(),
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
	const flow = x.flow.length
		? `<nav class="flow" aria-label="흐름">${x.flow.map((f, i) => `<button type="button" data-step="${i}" data-uses="${esc(JSON.stringify(f.uses))}" aria-pressed="false">${esc(f.name)}${f.off ? ' <span class="sub">체인 밖</span>' : ""}</button>`).join('<span aria-hidden="true">›</span>')}</nav><p class="flowinfo sub" id="flowinfo" data-steps="${esc(JSON.stringify(x.flow.map((f) => ({ a: f.actor, d: f.does, l: f.labels, s: f.seen }))))}">단계를 누르면 그때 움직이는 값이 아래에서 강조됨</p>`
		: "";
	const cell = (a) => (a.length ? a.map(esc).join(", ") : "없음");
	const knows = x.knows.rows.length
		? `<details class="fold box"${x.knows.confirmed ? "" : " open"}><summary>누가 무엇을 아나 ${x.knows.rows.length}줄 <span class="sub">· ${x.knows.confirmed ? "확인함" : "확인 전. 틀린 줄이 있으면 말해 주기"}</span></summary><table class="kn"><thead><tr><th>누가</th><th>아는 것</th><th>모르는 것</th></tr></thead><tbody>${x.knows.rows.map((r) => `<tr><th>${esc(r.who)}</th><td>${cell(r.sees)}</td><td>${cell(r.not)}</td></tr>`).join("")}</tbody></table></details>`
		: "";
	const limits = x.limits.length
		? `<details class="fold box"><summary>이 설계의 한계 ${x.limits.length}개 <span class="sub">· 최근: ${esc(x.limits[x.limits.length - 1].text)}</span></summary><ul>${x.limits.map((l) => `<li>${esc(l.text)}${l.after ? ` <span class="sub">(${esc(l.after)} 뒤)</span>` : ""}</li>`).join("")}</ul></details>`
		: "";
	const assumed = x.assumed.length
		? `<details class="fold box"><summary>추천으로 정한 것 ${x.assumed.length}개 <span class="sub">· ${x.reviewed ? "확인함" : "구현 전에 한 번 확인"}</span></summary><ul>${x.assumed.map((a) => `<li><b>${esc(a.what)}</b>${a.chose ? ` · ${esc(a.chose)}` : ""}${a.why ? ` <span class="sub">· ${esc(a.why)}</span>` : ""}</li>`).join("")}</ul></details>`
		: "";
	const clashes = x.clashes
		.map(
			(c) =>
				`<div class="clash${c.chosen ? "" : " on"}"><h2>${c.chosen ? "정한 충돌" : "정하는 중인 충돌"} · ${esc(c.between.join(" 대 "))}</h2>${c.leaks ? `<p>새는 것: ${esc(c.leaks)}</p>` : ""}${c.values.length ? `<p class="sub">걸린 값: ${c.values.map((v) => esc(labelOf(spec, v))).join(", ")}</p>` : ""}${c.options.length ? `<div class="opts">${c.options.map((o) => `<div><b>${esc(o.name)}</b>${o.cost ? `<br><span class="sub">${esc(o.cost)}</span>` : ""}</div>`).join("")}</div>` : ""}${c.chosen ? `<p>정한 것: ${esc(c.chosen)}</p>` : ""}</div>`,
		)
		.join("");
	return { flow, knows, limits, assumed, clashes };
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

/**
 * The parts of the spec no attack reads, in the user's words: what they accepted, which
 * actions must not be linkable, and who vouches for each value.
 */
export function specNotes(spec) {
	const groups = [
		{
			title: "감수하기로 한 노출",
			items: (spec?.acceptedLeakage ?? []).map(String),
		},
		{
			title: "서로 이어지면 안 되는 동작",
			items: (spec?.unlinkable ?? []).map(
				(u) =>
					`${(u.actions ?? []).map((a) => stepOf(spec, a)).join(" ↔ ")}${u.why ? `: ${u.why}` : ""}`,
			),
		},
		{
			title: "값을 보증하는 쪽",
			items: (spec?.vouchedBy ?? []).map(
				(v) => `${labelOf(spec, v.input)}: ${v.by}${v.how ? ` (${v.how})` : ""}`,
			),
		},
	];
	return groups.filter((g) => g.items.length > 0);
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
			result: { st: "none", text: "자리 미정" },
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
		notes: specNotes(spec),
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
			c.direct = someAssumed && !c.assumed && c.result?.text !== "자리 미정";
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
			? `<br><span class="open">미결정</span> <span class="need">필요: ${esc(c.needs)}</span>`
			: c.chosen
				? `<br><span class="need">정한 것: ${esc(c.chosen)}</span>`
				: "";
		return `<li><span>${esc(s.actor)}</span><span>${esc(s.does)}${type}${more}</span></li>`;
	};
	const life = check.lifecycle.length
		? check.asked
			? `<p class="life"><span>수명 주기</span><span>${check.lifecycle.map((x) => `${esc(x.label)} ${x.state === "unhandled" || x.state === "unasked" ? `<span class="open">${esc(x.text)}</span>` : esc(x.text)}`).join(" · ")}</span></p>`
			: `<p class="life"><span>수명 주기</span><span>아직 묻지 않음 (종료, 탈퇴, 분실, 재발급, 변경, 동시 호출)</span></p>`
		: "";
	// Same line style as the lifecycle: who gains from the hiding, and promises that collide.
	const bf = check.benefit;
	const gainLine = bf
		? `<p class="life"><span>숨김의 이득</span><span>${
				bf.gains?.length
					? `${bf.gains.map((g) => `${esc(g.who)}${g.who === bf.adopter ? "(도입)" : ""} ${esc(g.text)}`).join(" · ")}${bf.state === "one-sided" ? ` · <span class="open">${esc(bf.text)}</span>` : bf.state === "unasked" ? ` · <span class="open">${esc(bf.text)}</span>` : bf.accepted ? ` · 정한 것: ${esc(bf.accepted)}` : ""}`
					: esc(bf.text)
			}</span></p>`
		: "";
	const clashLine = check.conflicts.length
		? `<p class="life"><span>약속 충돌</span><span>${check.conflicts.map((c) => `${esc(c.between.join(" 대 "))} ${c.open ? `<span class="open">미결정</span>` : `정한 것: ${esc(c.chosen)}`}`).join(" · ")}</span></p>`
		: "";
	// What a one-off drawing does not do: name what has to be decided before anything else.
	const first = [
		...steps
			.map((s, i) => ({ s, c: check.steps[i] }))
			.filter((x) => x.c.open)
			.map(
				(x) =>
					`<li><b>${esc(x.s.does.split(",")[0].trim())}</b> · ${esc(x.c.type)} 문장은 회로 하나로 안 됨. 필요: ${esc(x.c.needs)}</li>`,
			),
		...(check.asked
			? check.lifecycle
					.filter((x) => x.state === "unhandled" || x.state === "unasked")
					.map((x) => `<li><b>${esc(x.label)}</b> · ${esc(x.text)}</li>`)
			: []),
		...check.conflicts
			.filter((c) => c.open)
			.map(
				(c) =>
					`<li><b>${esc(c.between.join(" 대 "))}</b> · 두 약속을 함께 지킬 수 없음. 하나를 골라야 함</li>`,
			),
		...(bf && spec?.story?.benefit && bf.state !== "answered"
			? [`<li><b>숨김의 이득</b> · ${esc(bf.text)}</li>`]
			: []),
		...(extras.knows.rows.length && !extras.knows.confirmed
			? ["<li><b>누가 무엇을 아나</b> · 표 확인 전</li>"]
			: []),
		...(extras.assumed.length && !extras.reviewed && views.some((v) => !v.pending)
			? [`<li><b>추천으로 정한 것 ${extras.assumed.length}개</b> · 확인 없이 구현됨</li>`]
			: []),
	];
	const firstBox = first.length
		? `<div class="first"><h2>먼저 정할 것 ${first.length}건</h2><ul>${first.join("")}</ul></div>`
		: "";
	const plan = steps.length
		? `${xh.flow}${xh.clashes}<ol class="steps">${steps.map(stepLine).join("")}</ol>${life}${gainLine}${clashLine}${firstBox}${xh.knows}${xh.limits}${xh.assumed}`
		: `<p class="sub">기획 문장 없음. /proof:spec이 privacy-spec.json에 story를 쓰면 여기에 표시</p>`;
	const data = JSON.stringify(views).replace(/</g, "\\u003c");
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
:root{--bg:#fff;--s1:#fafafa;--s2:#f2f2f2;--ink:#171717;--sub:#666;--line:#eaeaea;--red:#da2f35;--redbg:#fff5f5;--acc:#0000fe;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#000;--s1:#0a0a0a;--s2:#171717;--ink:#ededed;--sub:#a1a1a1;--line:#2e2e2e;--red:#ff6166;--redbg:#2a0d0e;--acc:#6b8afd;color-scheme:dark}}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{animation:none!important;transition:none!important}}
body{margin:0;background:var(--bg);color:var(--ink);font:400 14px/1.6 "Noto Sans KR",system-ui,sans-serif;word-break:keep-all}
main{max-width:1040px;margin:0 auto;padding:32px 24px 64px}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left}
:focus-visible{outline:2px solid var(--acc);outline-offset:2px;border-radius:4px}
code,.m{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px;font-variant-ligatures:none;color:var(--sub)}
h1{font-size:20px;font-weight:600;margin:0}
h2{font-size:14px;font-weight:600;margin:0}
.sub{color:var(--sub)}
.phase{display:flex;gap:8px;margin:12px 0 0;padding:0;list-style:none;color:var(--sub);font-size:13px}
.phase li+li::before{content:"›";margin-right:8px}
.phase .on{color:var(--ink);font-weight:600}
.status{font-size:20px;font-weight:600;margin:20px 0 0}
.status .n{color:var(--red)}
.news{margin:8px 0 0;padding:8px 12px;border-left:2px solid var(--acc);background:var(--s1);font-size:13px}
.news b{font-weight:600}
.steps{margin:20px 0 0;padding:0;list-style:none;color:var(--sub)}
.steps li{display:grid;grid-template-columns:72px 1fr;gap:8px}
.ty{margin-left:6px;padding:0 6px;border:1px solid var(--line);border-radius:4px;font-size:12px;white-space:nowrap}
.open{color:var(--ink);font-weight:500}
.need{font-size:13px}
.life{display:grid;grid-template-columns:72px 1fr;gap:8px;margin:8px 0 0;color:var(--sub)}
.first{margin:16px 0 0;padding:12px 16px;border:1px solid var(--ink);border-radius:8px}
.first ul{margin:6px 0 0;padding-left:18px}
.first b{font-weight:600}
.flow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:20px 0 0;color:var(--sub)}
.flow button{padding:4px 12px;border:1px solid var(--line);border-radius:999px;color:var(--ink);font-weight:500}
.flow button[aria-pressed=true]{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}
.flowinfo{margin:6px 0 0;font-size:13px}
.board.pick .chip:not(.hl),.tray.pick .chip:not(.hl){opacity:.35}
.chip.hl{border-color:var(--acc)}
.box{margin-top:8px;border:1px solid var(--line);border-radius:8px;padding:0 12px}
.box>summary{padding:10px 0}
.kn{width:100%;border-collapse:collapse;margin:0 0 12px;font-size:13px}
.kn th,.kn td{text-align:left;vertical-align:top;padding:6px 8px 6px 0;border-top:1px solid var(--line);font-weight:400}
.kn thead th,.kn tbody th{color:var(--sub);white-space:nowrap}
.clash{margin:12px 0 0;padding:12px 16px;border:1px solid var(--line);border-radius:8px}
.clash.on{border-color:var(--ink)}
.clash p{margin:4px 0 0}
.opts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.opts>div{padding:8px 12px;background:var(--s1);border:1px solid var(--line);border-radius:8px}
section{margin-top:40px}
.sh{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.seg{display:flex;background:var(--s2);border-radius:8px;padding:2px}
.seg button{padding:4px 12px;border-radius:6px;color:var(--sub);white-space:nowrap}
.seg button[aria-pressed=true]{background:var(--bg);color:var(--ink);box-shadow:0 0 0 1px var(--line)}
.tray{margin-top:16px;padding:12px;border:1px dashed var(--sub);border-radius:8px}
.tray>h3,.col>h3{font-size:13px;font-weight:600;margin:0}
.tray .chips{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px}
.board{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:16px}
.col{background:var(--s1);border:1px solid var(--line);border-radius:8px;padding:12px;min-height:120px}
.col>p{margin:2px 0 10px;color:var(--sub);font-size:12px}
.col .chips{display:grid;gap:8px}
.empty{color:var(--sub);font-size:13px}
.chip{background:var(--bg);border:1px solid var(--line);border-radius:8px;position:relative}
.chip>summary{list-style:none;cursor:pointer;padding:10px 12px;display:grid;gap:6px}
.chip>summary::-webkit-details-marker{display:none}
.chip .nm{font-weight:500}
.chip .ex{color:var(--sub);font-size:12px}
.tag{display:inline-block;padding:0 6px;border-radius:4px;background:var(--s2);font-size:12px;color:var(--sub);white-space:nowrap}
.stamp{justify-self:start;padding:1px 8px;border:1px solid var(--sub);border-radius:999px;font-size:12px;color:var(--sub)}
.stamp.none{border-style:dashed}
.stamp.ok{border-color:var(--ink);color:var(--ink)}
.stamp.untested,.stamp.gone{border-style:dotted}
.stamp.diff{border-color:var(--red);color:var(--red);font-weight:600}
.chip.diff{border-color:var(--red);background:var(--redbg)}
.chip .body{padding:0 12px 12px;font-size:13px;color:var(--sub);display:grid;gap:6px}
.chip .body a{color:var(--red)}
.copy{justify-self:start;padding:2px 10px;border:1px solid var(--line);border-radius:6px;color:var(--ink)}
.chip.changed{box-shadow:0 0 0 2px var(--acc)}
.chip.changed>summary::after{content:"방금 바뀜";position:absolute;top:-9px;right:10px;padding:0 6px;border-radius:4px;background:var(--acc);color:#fff;font-size:11px}
.chip.moving{transition:transform .7s cubic-bezier(.2,.8,.2,1);z-index:2}
.head{font-size:16px;font-weight:600;margin:16px 0 4px}
.head .n{color:var(--red)}
.it{border-bottom:1px solid var(--line)}
.it>button{display:grid;grid-template-columns:1fr 16px;gap:16px;width:100%;padding:14px 0}
.it .nm{font-weight:500}
.it .chev{color:var(--sub);transition:transform .2s}
.it[open]>button .chev{transform:rotate(90deg)}
.det{display:none;padding:0 0 16px}
.it[open] .det{display:block;animation:rise .2s ease-out}
.det dl{display:grid;grid-template-columns:72px 1fr;gap:4px 12px;margin:0}
.det dt{color:var(--sub)}.det dd{margin:0}
.fold{border-bottom:1px solid var(--line)}
.fold>summary{cursor:pointer;padding:12px 0}
.fold ul{margin:0 0 12px;padding-left:18px;color:var(--sub)}
@keyframes rise{from{opacity:0;transform:translateY(4px)}}
#body{transition:opacity .15s}
#body.out{opacity:0}
@media (max-width:720px){.board,.tray .chips,.opts{grid-template-columns:1fr}}
</style>
</head>
<body>
<main>
<h1 id="name"></h1>
<p class="m" id="path"></p>
<ol class="phase" id="phase"></ol>
<p class="status" id="status"></p>
<div id="news"></div>
${plan}
<div id="body"></div>
</main>
<script>
const V=${data};
const HINT={device:"체인에 아무것도 안 감",fact:"조건이 맞다는 것만 체인에",public:"값 그대로 체인에"};
const e=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
let cur=0;
function item(x){return '<div class="it"'+(x.id?' id="d-'+e(x.id)+'"':'')+'><button aria-expanded="false"><span><span class="nm">'+e(x.name)+'</span>'+(x.step&&x.step!==x.name?' <span class="sub">· '+e(x.step)+'</span>':'')+'<br>'+e(x.meaning)+'</span><span class="chev">›</span></button><div class="det"><dl>'+(x.next?'<dt>다음 행동</dt><dd>'+e(x.next)+'</dd>':'')+'<dt>엔진 근거</dt><dd class="m">'+e(x.evidence)+'</dd></dl></div></div>'}
function chip(x,place){
 const ask='「'+x.label+'」 자리를 바꾸고 싶어. 가능한 선택지와 각각 무엇이 달라지는지 알려 줘.';
 const ex=[x.facts.length?'조건: '+x.facts.join(', '):'',x.share?x.share+'도 봄':''].filter(Boolean).join(' · ');
 return '<details class="chip '+x.result.st+'" data-id="'+e(x.input)+'" data-place="'+e(place)+'" data-stamp="'+e(x.result.text)+'"><summary><span><span class="nm">'+e(x.label)+'</span>'+(x.assumed?' <span class="tag">추천으로 정함</span>':'')+(x.direct?' <span class="tag">직접 정함</span>':'')+(x.clash?' <span class="tag">충돌 정하는 중</span>':'')+(ex?'<br><span class="ex">'+e(ex)+'</span>':'')+'</span><span class="stamp '+x.result.st+'">'+e(x.result.text)+'</span></summary><div class="body">'
  +(x.why?'<span>'+(x.assumed?'추천 이유: ':'이유: ')+e(x.why)+'</span>':'')
  +(x.result.st==="diff"?'<a href="#d-'+e(x.result.id||x.input)+'">무엇이 다른지 보기</a>':'')
  +'<code>'+e(x.input)+'</code>'
  +(place!=="code"?'<span>바꾸려면 Claude에게 이렇게 말하기</span><button class="copy" data-copy="'+e(ask)+'">'+e(ask)+' (복사)</button>':'')
  +'</div></details>'}
function remember(){try{const pos={};document.querySelectorAll(".chip").forEach(c=>{const r=c.getBoundingClientRect();pos[c.dataset.id]={x:r.left+scrollX,y:r.top+scrollY,place:c.dataset.place,stamp:c.dataset.stamp}});sessionStorage.setItem("pk",JSON.stringify({cur,y:scrollY,pos}))}catch{}}
const PLACE={none:"자리 미정",device:"내 기기에만",fact:"조건만 증명",public:"체인에 공개",code:"코드에 새로 생김"};
function replay(k){
 const news=[];
 document.querySelectorAll(".chip").forEach(c=>{
  const o=k.pos[c.dataset.id],nm=c.querySelector(".nm").textContent;
  if(!o){c.classList.add("changed");news.push('<b>'+e(nm)+'</b> 새로 생김 ('+e(PLACE[c.dataset.place])+')');return}
  const moved=o.place!==c.dataset.place,stamped=o.stamp!==c.dataset.stamp;
  if(moved)news.push('<b>'+e(nm)+'</b> '+e(PLACE[o.place])+' → '+e(PLACE[c.dataset.place]));
  else if(stamped)news.push('<b>'+e(nm)+'</b> '+e(o.stamp)+' → '+e(c.dataset.stamp));
  if(moved||stamped)c.classList.add("changed");
  const r=c.getBoundingClientRect(),dx=o.x-(r.left+scrollX),dy=o.y-(r.top+scrollY);
  if(moved&&(dx||dy)){c.style.transform='translate('+dx+'px,'+dy+'px)';requestAnimationFrame(()=>requestAnimationFrame(()=>{c.classList.add("moving");c.style.transform=""}));c.addEventListener("transitionend",()=>c.classList.remove("moving"),{once:true})}
 });
 const gone=Object.keys(k.pos).filter(id=>!document.querySelector('.chip[data-id="'+CSS.escape(id)+'"]'));
 if(gone.length)news.push('지도에서 빠진 값 '+gone.length+'개');
 document.getElementById("news").innerHTML=news.length?'<p class="news">방금 바뀐 것 '+news.length+'개: '+news.slice(0,4).join(' · ')+(news.length>4?' · 외 '+(news.length-4)+'개':'')+'</p>':'';
}
function draw(){
 const v=V[cur],c=v.counts,ck=v.check||{open:0,unhandled:0,typed:0};
 document.getElementById("name").textContent=v.contract.split(/[\\\\/]/).pop();document.getElementById("path").textContent=v.contract;
 const all=v.places.flatMap(p=>p.values),und=v.undecided||[];
 const ph=v.pending?(all.length?1:0):2;
 document.getElementById("phase").innerHTML=["기획 문장","값의 자리","실행 확인"].map((t,i)=>'<li'+(i===ph?' class="on"':'')+'>'+t+'</li>').join("");
 let st;
 if(v.pending){const todo=[und.length?'자리 미정 '+und.length+'개':'',ck.open?'미결정 '+ck.open+'건':'',ck.unhandled?'수명 주기 빈칸 '+ck.unhandled+'건':''].filter(Boolean);
  st=(todo.length?'기획 중 · '+todo.join(' · '):'기획 정리됨 · 값 '+all.length+'개 모두 자리 정함')+' <span class="sub">· 아직 실행 전</span>'}
 else{const n=new Set(v.diffs.map(d=>d.id)).size;st=(n?'<span class="n">약속과 다른 값 '+n+'개</span>':'시험 범위에서 약속과 다른 값 없음')+(c.untestable?' <span class="sub">· 미시험 '+c.untestable+'건</span>':'')}
 if(ck.clash)st='정하는 중인 충돌 '+ck.clash+'건 <span class="sub">·</span> '+st;
 document.getElementById("status").innerHTML=st;
 const seg=V.length>1?'<div class="seg" role="group" aria-label="버전">'+V.map((w,i)=>'<button data-v="'+i+'" aria-pressed="'+(i===cur)+'">'+e(w.title)+'</button>').join("")+'</div>':'';
 let h='<section><div class="sh"><h2>내 약속: 값마다 어디에 남나</h2>'+seg+'</div>';
 if(v.pending&&v.progress) h+='<p class="sub" id="progress">기획 진행: 기획 문장 '+v.progress.steps+'단계 · 자리 정한 값 '+v.progress.placed+'개 · 자리 미정 '+v.progress.undecided+'개'+(ck.open?' · 미결정 '+ck.open+'건':'')+(ck.unhandled?' · 미처리 '+ck.unhandled+'건':'')+'</p>';
 if(und.length) h+='<div class="tray"><h3>자리 미정 '+und.length+'개</h3><div class="chips">'+und.map(x=>chip(x,"none")).join("")+'</div></div>';
 const none=v.pending&&v.progress&&v.progress.placed===0?'아직 정하지 않음':'없음';
 h+='<div class="board">';
 for(const p of v.places) h+='<div class="col" data-col="'+p.id+'"><h3>'+e(p.label)+'</h3><p>'+HINT[p.id]+'</p><div class="chips">'+(p.values.length?p.values.map(x=>chip(x,p.id)).join(""):'<span class="empty">'+none+'</span>')+'</div></div>';
 h+='</div>';
 if(v.unlisted.length) h+='<div class="tray"><h3>약속에 없는데 코드에 새로 생긴 값 '+v.unlisted.length+'개</h3><div class="chips">'+v.unlisted.map(x=>chip(x,"code")).join("")+'</div></div>';
 const assumed=all.filter(x=>x.assumed).length;
 if(assumed) h+='<p class="sub">추천으로 정한 값 '+assumed+'개. 직접 정하지 않은 자리이므로 값을 눌러 이유를 보고, 다르면 바꾸기</p>';
 if(v.quiet.length) h+='<p class="sub">비밀을 쓰지 않는 단계: '+v.quiet.map(e).join(", ")+' (실행에서 숨긴 입력 없음)</p>';
 h+='</section>';
 if(v.pending){h+='<section><p class="head">아직 실행 전</p><p class="sub">위 약속은 명세에 적은 말이고 엔진이 아직 확인하지 않음. 계약이 컴파일되면 값마다 실행 결과가 찍히고, 약속과 다르면 그 값이 빨갛게 바뀜</p>'}
 else{
  h+='<section><div class="sh"><h2>약속과 다른 곳</h2></div>';
  if(v.noSpec) h+='<p class="head"><span class="n">명세 없이 판정</span></p><p class="sub">'+e(v.noSpec)+'</p>';
  h+=v.diffs.length?'<p class="head"><span class="n">'+v.diffs.length+'건</span></p>'+v.diffs.map(item).join(""):'<p class="head">시험 범위에서 약속과 다른 값 없음</p>';
  if(v.clues.length) h+='<p class="head">연결 단서 '+v.clues.length+'건</p><p class="sub">실패가 아님. 이어지면 안 된다고 한 동작에 같은 값이면 같은 기록이 남는 곳. 연결 여부를 실행으로 확인한 것은 아님</p>'+v.clues.map(item).join("");
  if(v.checks.length) h+='<p class="head">명세가 허용한 공개 '+v.checks.length+'건, 명세 문장과 실제 기록을 맞춰 볼 것</p>'+v.checks.map(item).join("");
  h+='</section><section><div class="sh"><h2>시험 안 한 범위</h2></div>';
  h+='<p>미시험 '+c.untestable+'건 · 복원 시도 없음 '+c.assumed+'건 · 엔진 미확인 명세 항목 '+c.unchecked+'건</p><p class="sub">확인 범위는 공격 목록(A1 노출, A2 복원, A5 경로, T2 나눠 읽기, T4 남의 경로) 안의 실행 '+c.runs+'회. 다른 값 없음은 안전 증명 아님</p>';
  if(ck.typed||ck.asked) h+='<p class="sub">기획 점검(문장 유형 '+ck.typed+'개, 수명 주기)은 실행으로 확인하지 않음'+(ck.open?' · 미결정 '+ck.open+'건':'')+(ck.unhandled?' · 미처리 '+ck.unhandled+'건':'')+'</p>';
  h+=v.untested.map(item).join("");
 }
 if(v.notes&&v.notes.length){
  if(v.pending) h+='</section><section><div class="sh"><h2>함께 적어 둔 약속</h2></div><p class="sub">실행으로 확인하지 않는 항목</p>';
  h+=v.notes.map(g=>'<details class="fold"><summary>'+e(g.title)+' '+g.items.length+'개 <span class="sub">· 실행으로 확인하지 않음</span></summary><ul>'+g.items.map(t=>'<li>'+e(t)+'</li>').join("")+'</ul></details>').join("");
 }
 h+='</section>';
 const b=document.getElementById("body");b.innerHTML=h;
 if(typeof pick!=="undefined")showPick();
 b.querySelectorAll(".it>button").forEach(x=>x.onclick=()=>{const it=x.parentElement,o=!it.hasAttribute("open");it.toggleAttribute("open",o);x.setAttribute("aria-expanded",o)});
 b.querySelectorAll(".seg button").forEach(x=>x.onclick=()=>{const n=+x.dataset.v;if(n===cur)return;b.classList.add("out");setTimeout(()=>{cur=n;draw();b.classList.remove("out")},150)});
 b.querySelectorAll(".copy").forEach(x=>x.onclick=()=>{const t=x.dataset.copy;const done=()=>{x.textContent="복사됨. Claude 대화에 붙여 넣기"};if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(done,()=>{});else{const a=document.createElement("textarea");a.value=t;document.body.append(a);a.select();try{document.execCommand("copy");done()}catch{}a.remove()}});
}
let pick=-1;
function showPick(){
 const info=document.getElementById("flowinfo");if(!info)return;
 const btns=[...document.querySelectorAll(".flow button")],on=btns[pick];
 btns.forEach((b,i)=>b.setAttribute("aria-pressed",i===pick));
 const uses=on?JSON.parse(on.dataset.uses):[];
 document.querySelectorAll(".chip").forEach(c=>c.classList.toggle("hl",uses.includes(c.dataset.id)));
 document.querySelectorAll(".board,.tray").forEach(b=>b.classList.toggle("pick",!!on&&uses.length>0));
 if(!on){info.textContent="단계를 누르면 그때 움직이는 값이 아래에서 강조됨";return}
 const s=JSON.parse(info.dataset.steps)[pick];
 info.innerHTML='<b>'+e(s.a)+'</b> · '+e(s.d)+'<br>이때 움직이는 값: '+(s.l.length?s.l.map(e).join(", "):"아직 적지 않음")+(s.s?'<br>이때 누가 무엇을 보나: '+e(s.s):'');
}
document.addEventListener("click",ev=>{const b=ev.target.closest(".flow button");if(!b)return;const n=+b.dataset.step;pick=pick===n?-1:n;showPick()});
draw();
try{const k=JSON.parse(sessionStorage.getItem("pk")||"null");sessionStorage.removeItem("pk");if(k){if(V[k.cur]&&k.cur!==cur){cur=k.cur;draw()}scrollTo(0,k.y);if(k.pos)replay(k)}}catch{}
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
