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
			out.set(input, { input, places: new Set(), facts: [], circuits: [], share: null });
		return out.get(input);
	};
	for (const h of spec?.hidden ?? []) {
		const p = get(h.input);
		p.hidden = true;
		if (h.shareWith) p.share = h.shareWith;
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
			: { st: "none", text: "결과 없음" };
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
		circuit: it.circuit ? stepOf(spec, it.circuit) : null,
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
		result: resultFor(report, input, p?.places),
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
		diffs: items
			.filter((it) => it.row?.startsWith("fail-") || it.row === "link-clue")
			.map((it) => ({
				id: it.input,
				name: labelOf(spec, it.input ?? ""),
				step: stepOf(spec, it.circuit),
				meaning: ko(it, "meaning"),
				next: ko(it, "next"),
				evidence: evidence(it),
			})),
		untested: items
			.filter((it) => it.row === null || /^(untestable|note-|unchecked|verifier)/.test(it.row))
			.filter((it) => it.row !== "note-tag" && it.row !== "note-no-hidden")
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
		if (/^not handled$/i.test(raw)) return { label, state: "unhandled", text: "미처리" };
		const assumed = /\(assumed[^)]*\)/i.test(raw);
		const text = raw.replace(/\s*\(assumed[^)]*\)/i, "");
		return {
			label,
			state: assumed ? "assumed" : "answered",
			text: assumed ? `${text} (가정)` : text,
		};
	});
	return {
		steps,
		typed: steps.filter((x) => x.type).length,
		open: steps.filter((x) => x.open).length,
		lifecycle: steps.length ? lifecycle : [],
		asked: Boolean(life),
		unhandled: life
			? lifecycle.filter((x) => x.state !== "answered" && x.state !== "assumed").length
			: 0,
	};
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
					result: { st: "none", text: "실행 전" },
				})),
		})),
		unlisted: [],
		quiet: [],
		noSpec: null,
		checks: [],
		diffs: [],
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
	// The plan check sits on the plan itself: the type after each sentence, and one more
	// line only where something is still open or the user chose an option. No color: red is
	// kept for a run that differs from the promise.
	const stepLine = (s, i) => {
		const c = check.steps[i];
		const type = c.type ? ` <span class="ty">${esc(c.type)}</span>` : "";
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
			: `<p class="life"><span>수명 주기</span><span>아직 묻지 않음 (종료, 탈퇴, 분실, 변경, 동시 호출)</span></p>`
		: "";
	const plan = steps.length
		? `<ol class="steps">${steps.map(stepLine).join("")}</ol>${life}`
		: `<p class="sub">기획 문장 없음. /proof:spec이 privacy-spec.json에 story를 쓰면 여기에 표시</p>`;
	const data = JSON.stringify(views).replace(/</g, "\\u003c");
	// Live reload: the page loads the stamp script again and again; when the stamp differs
	// from the one it was drawn with, the file was rewritten, so it reloads (keeping the
	// chosen version and the scroll position).
	const liveJs = live
		? `const LIVE=${JSON.stringify(live)};window.__pkLive=s=>{if(s!==LIVE.stamp){try{sessionStorage.setItem("pk",JSON.stringify({cur,y:scrollY}))}catch{}location.reload()}};setInterval(()=>{const t=document.createElement("script");t.src=LIVE.src+"?"+Date.now();t.onload=t.onerror=()=>t.remove();document.head.append(t)},2000);try{const k=JSON.parse(sessionStorage.getItem("pk")||"null");sessionStorage.removeItem("pk");if(k){if(V[k.cur]){cur=k.cur;draw()}scrollTo(0,k.y)}}catch{}`
		: "";
	return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(basename(views[0]?.contract ?? "contract"))} · 프라이버시 지도</title>
<style>
:root{--bg:#fff;--s1:#fafafa;--s2:#f2f2f2;--ink:#171717;--sub:#666;--line:#eaeaea;--red:#da2f35;--acc:#0000fe;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#000;--s1:#0a0a0a;--s2:#171717;--ink:#ededed;--sub:#a1a1a1;--line:#2e2e2e;--red:#ff6166;color-scheme:dark}}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{animation:none!important;transition:none!important}}
body{margin:0;background:var(--bg);color:var(--ink);font:400 14px/1.6 "Noto Sans KR",system-ui,sans-serif;word-break:keep-all}
main{max-width:880px;margin:0 auto;padding:32px 24px 64px}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left}
:focus-visible{outline:2px solid var(--acc);outline-offset:2px;border-radius:4px}
code,.m{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px;font-variant-ligatures:none;color:var(--sub)}
h1{font-size:20px;font-weight:600;margin:0}
h2{font-size:14px;font-weight:600;margin:0}
.sub{color:var(--sub)}
.steps{margin:12px 0 0;padding:0;list-style:none;color:var(--sub)}
.steps li{display:grid;grid-template-columns:72px 1fr;gap:8px}
.ty{margin-left:6px;padding:0 6px;border:1px solid var(--line);border-radius:4px;font-size:12px;white-space:nowrap}
.open{color:var(--ink);font-weight:500}
.need{font-size:13px}
.life{display:grid;grid-template-columns:72px 1fr;gap:8px;margin:8px 0 0;color:var(--sub)}
section{margin-top:40px}
.sh{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.seg{display:flex;background:var(--s2);border-radius:8px;padding:2px}
.seg button{padding:4px 12px;border-radius:6px;color:var(--sub);white-space:nowrap}
.seg button[aria-pressed=true]{background:var(--bg);color:var(--ink);box-shadow:0 0 0 1px var(--line)}
.row{display:grid;grid-template-columns:120px 1fr;gap:16px;padding:14px 0;border-bottom:1px solid var(--line)}
.row>.k{color:var(--sub)}
.v{display:grid;grid-template-columns:1fr 240px;gap:16px;padding:2px 0}
.v .r{color:var(--sub)}
.v .r.diff{color:var(--red);font-weight:500;text-decoration:none}
.v a.r.diff:hover{text-decoration:underline;text-underline-offset:3px}
.head{font-size:20px;font-weight:600;margin:16px 0 4px}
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
@keyframes rise{from{opacity:0;transform:translateY(4px)}}
#body{transition:opacity .15s}
#body.out{opacity:0}
</style>
</head>
<body>
<main>
<h1 id="name"></h1>
<p class="m" id="path"></p>
${plan}
<div id="body"></div>
</main>
<script>
const V=${data};
const e=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
let cur=0;
function item(x){return '<div class="it"'+(x.id?' id="d-'+e(x.id)+'"':'')+'><button aria-expanded="false"><span><span class="nm">'+e(x.name)+'</span>'+(x.step&&x.step!==x.name?' <span class="sub">· '+e(x.step)+'</span>':'')+'<br>'+e(x.meaning)+'</span><span class="chev">›</span></button><div class="det"><dl>'+(x.next?'<dt>다음 행동</dt><dd>'+e(x.next)+'</dd>':'')+'<dt>엔진 근거</dt><dd class="m">'+e(x.evidence)+'</dd></dl></div></div>'}
function val(x){const extra=[x.facts.length?'조건: '+x.facts.join(', '):'',x.share?x.share+' 공유':''].filter(Boolean).join(' · ');return '<div class="v"><span>'+e(x.label)+' <code>'+e(x.input)+'</code>'+(extra?'<br><span class="sub">'+e(extra)+'</span>':'')+'</span>'+(x.result.st==="diff"?'<a class="r diff" href="#d-'+e(x.result.id||x.input)+'">'+e(x.result.text)+'</a>':'<span class="r '+x.result.st+'">'+e(x.result.text)+'</span>')+'</div>'}
function draw(){
 const v=V[cur],c=v.counts;
 document.getElementById("name").textContent=v.contract.split(/[\\/]/).pop();document.getElementById("path").textContent=v.contract;
 const seg=V.length>1?'<div class="seg" role="group" aria-label="버전">'+V.map((w,i)=>'<button data-v="'+i+'" aria-pressed="'+(i===cur)+'">'+e(w.title)+'</button>').join("")+'</div>':'';
 let h='<section><div class="sh"><h2>내 약속</h2>'+seg+'</div>';
 if(v.pending&&v.progress) h+='<p class="sub" id="progress">기획 진행: 기획 문장 '+v.progress.steps+'단계 · 자리 정한 값 '+v.progress.placed+'개 · 자리 미정 '+v.progress.undecided+'개'+(v.check&&v.check.open?' · 미결정 '+v.check.open+'건':'')+(v.check&&v.check.unhandled?' · 미처리 '+v.check.unhandled+'건':'')+'</p>';
 const none=v.pending&&v.progress&&v.progress.placed===0?'아직 정하지 않음':'없음';
 for(const p of v.places) h+='<div class="row"><span class="k">'+e(p.label)+'</span><div>'+(p.values.length?p.values.map(val).join(""):'<span class="sub">'+none+'</span>')+'</div></div>';
 if(v.undecided&&v.undecided.length) h+='<div class="row"><span class="k">자리 미정</span><div>'+v.undecided.map(val).join("")+'</div></div>';
 if(v.unlisted.length) h+='<div class="row"><span class="k">명세에 없는 값</span><div>'+v.unlisted.map(val).join("")+'</div></div>';
 if(v.quiet.length) h+='<p class="sub">비밀을 쓰지 않는 단계: '+v.quiet.map(e).join(", ")+' (실행에서 숨긴 입력 없음)</p>';
 if(v.pending){h+='</section><section><p class="head">아직 실행 전</p><p class="sub">위 약속은 명세에 적은 말이고 엔진이 아직 확인하지 않음. 계약을 컴파일하고 /proof:attack을 돌리면 결과 칸이 채워짐</p></section>';const b=document.getElementById("body");b.innerHTML=h;return}
 h+='</section><section><div class="sh"><h2>약속과 다른 곳</h2></div>';
 if(v.noSpec) h+='<p class="head"><span class="n">명세 없이 판정</span></p><p class="sub">'+e(v.noSpec)+'</p>';
 h+=v.diffs.length?'<p class="head"><span class="n">'+v.diffs.length+'건</span></p>'+v.diffs.map(item).join(""):'<p class="head">시험 범위에서 약속과 다른 값 없음</p>';
 if(v.checks.length) h+='<p class="head">명세가 허용한 공개 '+v.checks.length+'건, 명세 문장과 실제 기록을 맞춰 볼 것</p>'+v.checks.map(item).join("");
 h+='</section><section><div class="sh"><h2>시험 안 한 범위</h2></div>';
 h+='<p>미시험 '+c.untestable+'건 · 복원 시도 없음 '+c.assumed+'건 · 엔진 미확인 명세 항목 '+c.unchecked+'건</p><p class="sub">확인 범위는 공격 목록(A1 노출, A2 복원, A5 경로, T2 나눠 읽기, T4 남의 경로) 안의 실행 '+c.runs+'회. 다른 값 없음은 안전 증명 아님</p>';
 if(v.check&&(v.check.typed||v.check.asked)) h+='<p class="sub">기획 점검(문장 유형 '+v.check.typed+'개, 수명 주기)은 실행으로 확인하지 않음'+(v.check.open?' · 미결정 '+v.check.open+'건':'')+(v.check.unhandled?' · 미처리 '+v.check.unhandled+'건':'')+'</p>';
 h+=v.untested.map(item).join("")+'</section>';
 const b=document.getElementById("body");b.innerHTML=h;
 b.querySelectorAll(".it>button").forEach(x=>x.onclick=()=>{const it=x.parentElement,o=!it.hasAttribute("open");it.toggleAttribute("open",o);x.setAttribute("aria-expanded",o)});
 b.querySelectorAll(".seg button").forEach(x=>x.onclick=()=>{const n=+x.dataset.v;if(n===cur)return;b.classList.add("out");setTimeout(()=>{cur=n;draw();b.classList.remove("out")},150)});
}
draw();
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
