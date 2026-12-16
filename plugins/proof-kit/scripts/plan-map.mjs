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
 * With the spec and no report (right after /proof-kit:spec) the page shows the promises only,
 * each marked "not run yet", so a plan is never read as checked before the engine ran.
 * It never decides a verdict: results come from the reports, meanings and next steps from
 * next-steps.mjs.
 *
 * While the plan is still being made the spec is a draft: a story with no places yet, then
 * places for some values. The page shows how far the plan has come (steps, values with a
 * place, values named in the story that have no place yet), so it can be redrawn after
 * every agreed step of /proof-kit:spec.
 *
 * With --live the page reloads itself when the file is written again: a small stamp file
 * (.proofkit-cache/<out name>.live.js, in the folder of the page) is written with it and the
 * open page asks for it every two seconds. A page opened from disk cannot read files, but it
 * can load a script, so no server is needed. The stamp lives in the cache folder, which
 * carries its own .gitignore, so only the page itself shows in the user's git status.
 *
 *   node plan-map.mjs --spec privacy-spec.json [report.json [report-b.json]]
 *        [--title <a> [--title <b>]] [--out privacy-map.html] [--live]
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fmt, josa, labels } from "./labels.mjs";
import {
	GUIDE,
	classify,
	declaredInputs,
	fill,
	ledgerPathInputs,
	specRange,
} from "./next-steps.mjs";

export { josa };

/** The three places a value can be promised to, labeled in the language asked for. */
const placeList = () => {
	const L = labels().places;
	return [
		{ id: "device", label: L.device },
		{ id: "fact", label: L.fact },
		{ id: "public", label: L.public },
	];
};

/** Where the spec promises each input goes. */
export function promises(spec) {
	const PATH_FACT = labels().pathFact;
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
		// A place /proof-kit:spec chose by its recommendation and the user has not confirmed.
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
	const T = labels().result;
	const entries = [];
	for (const u of report.units ?? [])
		for (const i of u.inputs ?? [])
			if (i.input === input || i.input.startsWith(`${input}.`))
				entries.push({ circuit: u.circuit, i });
	if (entries.length === 0) {
		const down = (report.units ?? [])
			.filter((u) => u.status === "untestable")
			.map((u) => u.circuit);
		if (down.length > 0) return { st: "untested", text: T.stepFailed };
		// The spec names it, but the compiled contract does not declare it: the plan and the
		// code no longer talk about the same value.
		const declared = declaredInputs(report);
		if (declared && !declared.has(input.replace(/\..*$/, ""))) return { st: "gone", text: T.gone };
		// A Merkle path from the ledger is never an input of its own: the engine attacks the leaf
		// it proves and reports the path only when another member's path (T4) is accepted. Not
		// "not read": the report cannot tell whether it was read or whether T4 ran.
		if (ledgerPathInputs(report).has(input.replace(/\..*$/, "")))
			return { st: "untested", text: T.ledgerPath };
		// Declared (or the build cannot be read) but read by no circuit in this run: the engine
		// attacks what one base run reads, so a value read only in another branch was not tested.
		return { st: "untested", text: T.notReadRun };
	}
	const findings = entries.flatMap((e) => e.i.findings ?? []);
	// The detail item is keyed by the input the engine reported (a leaf such as
	// witness:profile.age), so link to that, not to the spec's parent name.
	const failed = entries.find((e) => (e.i.findings ?? []).some((f) => f.failure));
	if (failed) return { st: "diff", text: T.differs, id: failed.i.input };
	if (entries.some((e) => /not read in any run/.test(e.i.reason ?? "")))
		return { st: "untested", text: T.notReadAny };
	if (entries.some((e) => e.i.status === "untestable")) return { st: "untested", text: T.untested };
	// Assumed high-entropy and not tried at all. One tried with a guessable value in its
	// place and not recovered reads like any other tag.
	if (findings.some((f) => f.evidence?.entropyAssumed && !f.evidence?.guessableStandIn))
		return { st: "untested", text: T.noRecovery };
	const onChain = findings.filter((f) => f.onChain);
	// One-to-one on chain but not a hash output the engine saw: recovery was not tried, and
	// plain arithmetic (x * 2) can be worked back, so it is not shown hidden.
	if (onChain.some((f) => f.kind === "TAG" && f.derived === "direct"))
		return { st: "untested", text: T.unmasked };
	// The spec gives it a range, but the engine took it from its name as a high-entropy secret:
	// the value it hid lay outside the range, so trying the range could not find it.
	if (
		ranged &&
		entries.some((e) => e.i.entropy === "secret") &&
		onChain.some((f) => f.kind === "TAG")
	)
		return { st: "untested", text: T.range };
	if (onChain.some((f) => f.disclosure === "spec"))
		return { st: "ok", text: T.specPublic, pub: true };
	if (onChain.some((f) => f.disclosure === "declared"))
		return { st: "ok", text: T.codePublic, pub: true };
	const masked = places.has("public") ? T.maskedAllowed : T.masked;
	if (onChain.some((f) => f.kind === "TAG"))
		return { st: "ok", text: `${masked} · ${T.sameRecord}` };
	if (onChain.some((f) => f.kind === "MASKED")) return { st: "ok", text: masked };
	return { st: "ok", text: T.nothing };
}

/**
 * The page's fonts as @font-face rules with the files inlined, so the map looks the same
 * offline and after the HTML file is moved: a Latin-only name is Outfit (Midnight's brand
 * font), code is JetBrains Mono. Body text, Korean included (PROOFKIT_LANG=ko), uses the
 * system font stack in --sans. A missing file only drops its rule: the font stacks fall back
 * to system fonts.
 */
let fontCss;
export function fontFaces() {
	if (fontCss !== undefined) return fontCss;
	const dir = fileURLToPath(new URL("../assets/fonts/", import.meta.url));
	const face = (family, file, weight) => {
		const path = `${dir}${file}`;
		if (!existsSync(path)) return "";
		const data = readFileSync(path).toString("base64");
		return `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${data}) format("woff2");font-weight:${weight};font-style:normal;font-display:swap}\n`;
	};
	fontCss = [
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
 * a number ("earn 2,000 points") is part of the name, not a break.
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
 * Everything the page shows for one report. With no report (right after /proof-kit:spec, before
 * any engine run) it shows the promises only, each marked "not run yet": nothing is checked yet.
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
	const L = labels().who;
	const pk = [];
	const mx = [];
	const none = [];
	const values = new Map();
	for (const pl of v.places ?? [])
		for (const x of pl.values) {
			if (!values.has(x.input)) values.set(x.input, { x, at: [] });
			values.get(x.input).at.push(L.place[pl.id] ?? pl.id);
		}
	// A value only the code has still has a run result (it can fail with no spec at all), so it
	// is listed too: otherwise the red count here and in the headline would disagree.
	for (const x of v.unlisted ?? [])
		if (!values.has(x.input)) values.set(x.input, { x, at: [L.notInPromise] });
	for (const { x, at } of values.values()) {
		const text = String(x.result?.text ?? "")
			.split(" · ")
			.join(", ");
		if (x.result?.st === "untested")
			mx.push({
				id: x.input,
				name: x.label,
				sub: at.join(", "),
				state: `Proof Kit ${text}`,
				why: L.untestedWhy,
				next: L.auditNext,
				basis: `${AUDIT} · ${L.basisPrivacy}`,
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
			sub: L.unlinkSub,
			state: hits ? fmt(L.unlinkClues, { n: hits }) : L.unlinkNone,
			why: `${u.why ? `${u.why}. ` : ""}${L.unlinkWhy}`,
			next: L.auditNext,
			basis: `${AUDIT} · ${L.basisLink}`,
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
			sub: fmt(L.vouchSub, { by: b.by }),
			state: bound ? fmt(L.vouchBound, { n: bound }) : L.vouchNone,
			why: `${b.how ? fmt(L.vouchHow, { how: b.how }) : ""}${L.vouchWhy}`,
			next: L.auditNext,
			basis: `${AUDIT} · ${L.basisVouch}`,
		});
	}
	const onChain = (spec?.story?.steps ?? []).filter((s) => s.circuit);
	mx.push({
		name: L.authName,
		sub: L.authSub,
		state: "",
		why: `${L.authWhy}${onChain.length ? fmt(L.authSteps, { n: onChain.length, list: onChain.map((s) => `${stepName(s.does)} (${s.actor || L.noActor})`).join(", ") }) : ""}`,
		next: L.auditNext,
		basis: `${AUDIT} · ${L.basisAuth}`,
	});
	for (const a of spec?.acceptedLeakage ?? [])
		none.push({
			name: String(a),
			sub: L.acceptedSub,
			state: "",
			why: L.acceptedWhy,
			next: L.acceptedNext,
			basis: L.acceptedBasis,
		});
	none.push(
		{
			name: L.proverName,
			sub: L.proverSub,
			state: "",
			why: L.proverWhy,
			next: "",
			basis: `${MX} ${L.proverBasis}`,
		},
		{
			name: L.walletName,
			sub: L.walletSub,
			state: "",
			why: L.walletWhy,
			next: "",
			basis: `${MX} ${L.walletBasis}`,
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
	// The engine's meaning and next step in the page's language (GUIDE rows carry a Korean copy).
	const L = labels();
	const say = (it, key) =>
		it.row
			? fill((L.html === "ko" && GUIDE[it.row].ko?.[key]) || GUIDE[it.row][key], word(it))
			: (it.reason ?? "");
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
		circ: String(it.circuit ?? "")
			.split(", ")
			.filter(Boolean),
		row: it.row ?? null,
		name: labelOf(spec, it.input ?? ""),
		// A clue can name several circuits ("transfer, enter"): each in the user's words.
		step: (it.circuit ?? "")
			.split(", ")
			.map((c) => stepOf(spec, c))
			.join(", "),
		meaning: say(it, "meaning"),
		next: say(it, "next"),
		evidence: evidence(it),
	});
	return {
		title,
		check: planCheck(spec),
		contract: report.source ?? report.contract,
		places: placeList().map((pl) => ({
			...pl,
			values: spec2.filter((p) => p.places.has(pl.id)).map((p) => value(p.input, p)),
		})),
		unlisted: extra.map((x) => value(x, null)),
		quiet: items.filter((it) => it.row === "note-no-hidden").map((it) => stepOf(spec, it.circuit)),
		// Not failures, but the engine does not read the spec's sentence: show the spec's
		// words next to what the run saw, so an allowed line never hides a larger leak.
		noSpec: items.some((it) => it.row === "no-spec") ? say({ row: "no-spec" }, "meaning") : null,
		checks: items
			.filter((it) => it.row === "public-spec")
			.map((it) => ({
				id: `c-${it.input}`,
				name: labelOf(spec, it.input ?? ""),
				step: stepOf(spec, it.circuit),
				meaning: fmt(L.checkMeaning, {
					says: it.says ?? L.noSentence,
					kind: it.kind,
					detail: it.detail ?? "",
				}),
				next: say(it, "next"),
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
				meaning: say(it, "meaning"),
				next: it.row ? say(it, "next") : "",
				evidence: evidence(it),
			})),
		counts: {
			failures: report.summary?.failures ?? 0,
			tested: report.summary?.tested ?? 0,
			untestable:
				(report.summary?.untestable ?? 0) +
				(report.summary?.untestableCircuits ?? 0) +
				items.filter((it) =>
					[
						"untestable-unread",
						"untestable-range",
						"note-ledger-path",
						"verifier-missing",
					].includes(it.row),
				).length,
			assumed: report.summary?.assumed ?? 0,
			unshown: items.filter((it) => it.row === "note-tag-direct").length,
			unchecked: report.summary?.unchecked ?? 0,
			runs: report.summary?.runs ?? 0,
		},
		engine: report.version,
	};
}

// The plan check of /proof-kit:spec step 1 (plan-check.md): a type per plan sentence
// with what that type needs, and the five lifecycle answers. None of it is tested by a run.
/** Types whose sentence cannot hold as one circuit: open until the user records a choice. */
const OPEN_TYPES = new Set(["total", "compare", "real-world", "cancel"]);
const LIFECYCLE = ["ends", "leaves", "loses", "reissue", "changes", "rush"];

/**
 * The plan check as the page shows it. A sentence whose type cannot hold as one circuit
 * (total, compare, real-world, cancel) is undecided until the spec records what the user chose
 * (`steps[].needs`); a lifecycle answer of "not handled" stays not handled; a key with no answer was
 * not asked yet. It reads the spec only and decides nothing about the contract.
 */
export function planCheck(spec) {
	const L = labels();
	const story = spec?.story;
	const steps = (story?.steps ?? []).map((st) => {
		const t = L.types[st.type];
		const chosen = typeof st.needs === "string" && st.needs.trim() ? st.needs.trim() : null;
		return {
			type: t ? t.label : null,
			needs: t ? t.needs : null,
			need: t ? t.need : null,
			chosen,
			open: Boolean(t) && OPEN_TYPES.has(st.type) && !chosen,
		};
	});
	const life = story?.lifecycle;
	const lifecycle = LIFECYCLE.map((key) => {
		const label = L.lifecycle[key];
		const raw = typeof life?.[key] === "string" ? life[key].trim() : "";
		if (!raw) return { label, state: "unasked", text: L.notAsked };
		// "not handled", with or without a note after it ("not handled (refunds are out of scope)").
		if (/^not handled/i.test(raw)) {
			const note = raw.replace(/^not handled\s*/i, "");
			return { label, state: "unhandled", text: note ? `${L.notHandled} · ${note}` : L.notHandled };
		}
		const assumed = /\(assumed[^)]*\)/i.test(raw);
		const text = raw.replace(/\s*\(assumed[^)]*\)/i, "");
		return {
			label,
			state: assumed ? "assumed" : "answered",
			answer: text,
			text: assumed ? `${text} (${L.assumed})` : text,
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
			benefit = { state: "unasked", text: L.notAsked, oneSided: null };
		} else {
			const gains = Object.entries(b.gains ?? {}).map(([who, g]) => ({
				who,
				text: none(g) ? L.none : String(g).trim(),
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
				text: !adopter ? L.adopterNotAsked : oneSided ? fmt(L.adopterNoGain, { who: adopter }) : "",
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
				chose: [...p.places]
					.map((id) => placeList().find((x) => x.id === id)?.label ?? id)
					.join(", "),
				why: p.why ?? null,
			})),
		...planCheck(spec)
			.lifecycle.filter((x) => x.state === "assumed")
			.map((x) => ({ what: x.label, chose: x.answer, why: null })),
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
	const L = labels().extras;
	const cell = (a) => (a.length ? a.map(esc).join(", ") : esc(labels().none));
	const knows = x.knows.rows.length
		? `<details class="fold box" id="knows"><summary>${esc(fmt(L.knows, { n: x.knows.rows.length }))} <span class="sub">${esc(x.knows.confirmed ? L.confirmed : L.knowsUnconfirmed)}</span></summary><table class="kn"><thead><tr><th>${esc(L.participant)}</th><th>${esc(L.sees)}</th><th>${esc(L.not)}</th></tr></thead><tbody>${x.knows.rows.map((r) => `<tr><th>${esc(r.who)}</th><td>${cell(r.sees)}</td><td>${cell(r.not)}</td></tr>`).join("")}</tbody></table></details>`
		: "";
	const limits = x.limits.length
		? `<details class="fold box"><summary>${esc(fmt(L.limits, { n: x.limits.length }))} <span class="sub">${esc(L.latest)} · ${esc(x.limits[x.limits.length - 1].text)}</span></summary><ul>${x.limits.map((l) => `<li>${esc(l.text)}${l.after ? ` <span class="sub">${esc(fmt(L.after, { after: l.after }))}</span>` : ""}</li>`).join("")}</ul></details>`
		: "";
	const assumed = x.assumed.length
		? `<details class="fold box"><summary>${esc(fmt(L.assumed, { n: x.assumed.length }))} <span class="sub">${esc(x.reviewed ? L.confirmed : L.reviewNeeded)}</span></summary><ul>${x.assumed.map((a) => `<li><b>${esc(a.what)}</b>${a.chose ? ` · ${esc(a.chose)}` : ""}${a.why ? ` <span class="sub">${esc(a.why)}</span>` : ""}</li>`).join("")}</ul></details>`
		: "";
	const clashes = x.clashes
		.map(
			(c) =>
				`<div class="clash${c.chosen ? "" : " on"}"><h2>${esc(c.chosen ? L.decided : L.toResolve)} · ${esc(c.between.join(" ↔ "))}</h2>${c.leaks ? `<p>${esc(L.leaks)} · ${esc(c.leaks)}</p>` : ""}${c.values.length ? `<p class="sub">${esc(L.values)} · ${c.values.map((v) => esc(labelOf(spec, v))).join(", ")}</p>` : ""}${c.options.length ? `<div class="opts">${c.options.map((o) => `<div><b>${esc(o.name)}</b>${o.cost ? `<br><span class="sub">${esc(o.cost)}</span>` : ""}</div>`).join("")}</div>` : ""}${c.chosen ? `<p>${esc(L.decision)} · ${esc(c.chosen)}</p>` : ""}</div>`,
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
	const T = labels().result;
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
			result: { st: "none", text: T.noPlace, open: true },
		})),
		// The planned contract name when the draft has one; the page title reads better than a path.
		contract: spec?.contract ?? source ?? "privacy-spec.json",
		places: placeList().map((pl) => ({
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
					result: { st: "none", text: T.notRun },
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
	const LL = labels();
	const P = LL.plan;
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
			c.direct = someAssumed && !c.assumed && !c.result?.open;
		}
		v.check = { ...(v.check ?? { open: 0, unhandled: 0, typed: 0 }), clash: extras.clashOpen };
	}
	// The plan check sits on the plan itself: the type after each sentence, and one more
	// line only where something is still open or the user chose an option. No color: red is
	// kept for a run that differs from the promise.
	const stepLine = (s, i) => {
		const c = check.steps[i];
		// A step with no circuit is something a person does outside the contract.
		const off = s.circuit ? "" : ` <span class="ty">${esc(P.offChain)}</span>`;
		const type = `${c.type ? ` <span class="ty">${esc(c.type)}</span>` : ""}${off}`;
		const more = c.open
			? `<br><span class="open">${esc(P.undecided)}</span> <span class="need">${esc(P.needs)} · ${esc(c.needs)}</span>`
			: c.chosen
				? `<br><span class="need">${esc(P.decision)} · ${esc(c.chosen)}</span>`
				: "";
		return `<li><span>${esc(s.actor)}</span><span>${esc(s.does)}${type}${more}</span></li>`;
	};
	const life = check.lifecycle.length
		? check.asked
			? `<p class="life"><span>${esc(P.lifecycle)}</span><span>${check.lifecycle.map((x) => `<b>${esc(x.label)}</b> ${x.state === "unhandled" || x.state === "unasked" ? `<span class="open">${esc(x.text)}</span>` : esc(x.text)}`).join("<br>")}</span></p>`
			: `<p class="life"><span>${esc(P.lifecycle)}</span><span>${esc(LL.notAsked)} (${esc(Object.values(LL.lifecycle).join(", "))})</span></p>`
		: "";
	// Same line style as the lifecycle: who gains from the hiding, and promises that collide.
	const bf = check.benefit;
	const gainLine = bf
		? `<p class="life"><span>${esc(P.benefit)}</span><span>${
				bf.gains?.length
					? `${bf.gains.map((g) => `${esc(g.who)}${g.who === bf.adopter ? esc(P.adopter) : ""} · ${esc(g.text)}`).join("<br>")}${bf.state === "one-sided" || bf.state === "unasked" ? `<br><span class="open">${esc(bf.text)}</span>` : bf.accepted ? `<br>${esc(P.decision)} · ${esc(bf.accepted)}` : ""}`
					: esc(bf.text)
			}</span></p>`
		: "";
	const clashLine = check.conflicts.length
		? `<p class="life"><span>${esc(P.conflicts)}</span><span>${check.conflicts.map((c) => `${esc(c.between.join(" ↔ "))} ${c.open ? `<span class="open">(${esc(P.undecided)})</span>` : `· ${esc(P.decision)} · ${esc(c.chosen)}`}`).join("<br>")}</span></p>`
		: "";
	// What a one-off drawing does not do: name what has to be decided before anything else.
	const first = [
		...steps
			.map((s, i) => ({ s, c: check.steps[i] }))
			.filter((x) => x.c.open)
			.map(
				(x) =>
					`<li>${fmt(P.firstStep, { step: esc(stepName(x.s.does)), type: esc(x.c.type), need: esc(x.c.need) })}</li>`,
			),
		...(check.asked
			? check.lifecycle
					.filter((x) => x.state === "unhandled" || x.state === "unasked")
					.map((x) => `<li><b>${esc(x.label)}</b> ${esc(x.text)}</li>`)
			: []),
		...check.conflicts
			.filter((c) => c.open)
			.map((c) => `<li><b>${esc(c.between.join(" ↔ "))}</b> ${esc(P.firstConflict)}</li>`),
		...(bf && spec?.story?.benefit && bf.state !== "answered"
			? [`<li><b>${esc(P.benefit)}</b> · ${esc(bf.text)}</li>`]
			: []),
		...(extras.knows.rows.length && !extras.knows.confirmed
			? [`<li><b>${esc(P.firstKnows)}</b> · ${esc(P.notConfirmed)}</li>`]
			: []),
		...(extras.assumed.length && !extras.reviewed && views.some((v) => !v.pending)
			? [
					`<li><b>${esc(fmt(P.firstAssumed, { n: extras.assumed.length }))}</b> · ${esc(P.firstAssumedState)}</li>`,
				]
			: []),
	];
	const firstBox = first.length
		? `<div class="first"><h2>${esc(fmt(P.decideFirst, { n: first.length }))}</h2><ul>${first.join("")}</ul></div>`
		: "";
	const plan = steps.length
		? `<section class="plan"><details class="fold"><summary><h2>${esc(fmt(P.steps, { n: steps.length }))}</h2> <span class="sub">${esc(P.stepsSub)}</span></summary><ol class="steps">${steps.map(stepLine).join("")}</ol>${life}${gainLine}${clashLine}</details>${xh.knows}${xh.limits}${xh.assumed}</section>`
		: `<section class="plan"><p class="sub">${esc(P.noPlan)}</p></section>`;
	// Rows keep one order for the whole planning talk (the order values were first named),
	// so a value that changes place moves sideways across the line and nothing else moves.
	const order = [
		...Object.keys(spec?.story?.labels ?? {}),
		...(spec?.hidden ?? []).map((h) => h.input),
		...(spec?.mayReveal ?? []).map((m) => m.input),
	].filter((x, i, a) => a.indexOf(x) === i);
	const data = JSON.stringify(views).replace(/</g, "\\u003c");
	const ord = JSON.stringify(order).replace(/</g, "\\u003c");
	// The page's words, in the language asked for (labels.mjs), with the same template filler.
	const words = JSON.stringify(LL.page).replace(/</g, "\\u003c");
	// Live reload: the page loads the stamp script again and again; when the stamp differs
	// from the one it was drawn with, the file was rewritten. Before reloading it remembers
	// where every value sat and what its stamp said, so the new page can move each value from
	// its old place to its new one and mark what changed.
	const liveJs = live
		? `const LIVE=${JSON.stringify(live)};window.__pkLive=s=>{if(s!==LIVE.stamp){remember();location.reload()}};setInterval(()=>{const t=document.createElement("script");t.src=LIVE.src+"?"+Date.now();t.onload=t.onerror=()=>t.remove();document.head.append(t)},2000);`
		: "";
	return `<!DOCTYPE html>
<html lang="${LL.html}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(basename(views[0]?.contract ?? "contract"))} · ${esc(LL.title)}</title>
<style>
${fontFaces()}/* Design language: Midnight docs theme (midnightntwrk/midnight-docs src/css/custom.css):
   dark #101010 page, #0a0a0a bar, #e1e1e6 text, #0000fe as the one accent (solid fill for
   what is active or public, #005aff where it has to read as a line), square corners,
   1px hairlines instead of filled cards, small bold labels at reduced opacity, and a 2px
   left rule as the active marker. Red is kept for a value that broke its promise. */
:root{--sans:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,sans-serif;--mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--bg:#101010;--bar:#0a0a0a;--ink:#e1e1e6;--sub:#8e8e96;--line:rgba(255,255,255,.08);--line2:rgba(255,255,255,.16);--blue:#0000fe;--ray:#005aff;--und:#8c8cff;--red:#ff6b6b;--tipbg:#161616;--lift:0 10px 24px rgba(0,0,0,.55);color-scheme:dark}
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
const V=${data},ORD=${ord},T=${words};
${josa.toString()}
${fmt.toString()}
const e=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const PLACE=T.place;
// What the chain learned, in the user's words, per kind of difference.
const LEAK=T.leak;
let cur=0;
// What a difference means and what to do, in the user's words. The engine's own sentence
// stays under Details; a kind not in this table shows only the engine's sentence there.
const PLAIN=T.plain;
function plain(x,label){const t=PLAIN[x.row];return t?{real:fmt(t[0],{v:label||x.name}),next:fmt(t[1],{v:label||x.name})}:null}
function more(x){return '<details class="more"><summary>'+e(T.details)+'</summary><dl><dt>'+e(T.engineMeaning)+'</dt><dd>'+e(x.meaning)+'</dd>'+(x.next?'<dt>'+e(T.engineNext)+'</dt><dd>'+e(x.next)+'</dd>':'')+'<dt>'+e(T.evidence)+'</dt><dd class="m">'+e(x.evidence)+'</dd></dl></details>'}
function item(x){const p=x.row&&x.row.startsWith("fail-")?plain(x):null;if(p||(x.row&&x.row.startsWith("fail-")))return '<div class="it" id="d-'+e(x.id)+'"><button aria-expanded="false"><span><span class="nm">'+e(x.name)+'</span>'+(x.step&&x.step!==x.name?' <span class="sub">'+e(x.step)+'</span>':'')+'<br>'+e(p?p.real:LEAK[x.row]||T.exposed)+'</span><span class="chev">›</span></button><div class="idet"><dl>'+(p?'<dt>'+e(T.next)+'</dt><dd>'+e(p.next)+'</dd>':'')+'</dl>'+more(x)+'</div></div>';
 return '<div class="it"'+(x.id?' id="d-'+e(x.id)+'"':'')+'><button aria-expanded="false"><span><span class="nm">'+e(x.name)+'</span>'+(x.step&&x.step!==x.name?' <span class="sub">'+e(x.step)+'</span>':'')+'</span><span class="chev">›</span></button><div class="idet"><dl><dt>'+e(T.meaning)+'</dt><dd>'+e(x.meaning)+'</dd>'+(x.next?'<dt>'+e(T.next)+'</dt><dd>'+e(x.next)+'</dd>':'')+'<dt>'+e(T.evidence)+'</dt><dd class="m">'+e(x.evidence)+'</dd></dl></div></div>'}
// One promise and who checks it. The reason and the source sit under the fold.
function whoItem(x){return '<div class="it"><button aria-expanded="false"><span><span class="nm">'+e(x.name)+'</span>'+(x.sub?' <span class="sub">'+e(x.sub)+'</span>':'')+(x.state?'<br>'+e(x.state):'')+'</span><span class="chev">›</span></button><div class="idet"><dl><dt>'+e(T.meaning)+'</dt><dd>'+e(x.why)+'</dd>'+(x.next?'<dt>'+e(T.next)+'</dt><dd>'+e(x.next)+'</dd>':'')+'<dt>'+e(T.basis)+'</dt><dd class="m">'+e(x.basis)+'</dd></dl></div></div>'}
function whoLine(v){const w=v.who||{pk:[],mx:[],none:[]};return fmt(T.whoLine,{state:v.pending?T.notRun:T.ran,pk:w.pk.length,mx:w.mx.length,none:w.none.length})}
function whoSection(v){
 const w=v.who||{pk:[],mx:[],none:[]},c=v.counts,bad=new Set(w.pk.filter(x=>x.st==="diff").map(x=>x.rid)).size;
 let r='<section id="who"><div class="sh"><h2>'+e(T.whoHead)+'</h2></div>';
 // Proof Kit's own rows repeat the board, so they stay folded; the two other groups are the gaps.
 r+='<details class="fold"><summary>'+e(fmt(T.pkSummary,{state:v.pending?T.notRun:T.ran,n:w.pk.length}))+(bad?' <span class="n">'+e(fmt(T.pkBad,{n:bad}))+'</span>':'')+'</summary><p class="sub">'+(c?e(fmt(T.pkRuns,{n:c.runs})):'')+e(T.pkScope)+'</p><ul>'+w.pk.map(x=>'<li><b>'+e(x.name)+'</b> · '+e(x.sub)+' · '+(x.st==="diff"?'<span class="n">'+e(x.state)+'</span>':e(x.state))+'</li>').join("")+'</ul></details>';
 r+='<p class="head">'+e(fmt(T.mxHead,{n:w.mx.length}))+'</p><p class="sub">'+e(T.mxSub)+'</p>'+w.mx.map(whoItem).join("");
 r+='<p class="head">'+e(fmt(T.noneHead,{n:w.none.length}))+'</p><p class="sub">'+e(T.noneSub)+'</p>'+w.none.map(whoItem).join("");
 return r+'</section>';
}
function stampText(t){return String(t).split(" · ").join(", ")}
const OPS=T.ops;
function sayFact(code,label,input){const parts=String(code||"").split(/\\s*(&&|\\|\\|)\\s*/);if(parts.length>1)return parts.map((x,i)=>i%2?(x==="&&"?T.and:T.or):sayOne(x,label,input)).join("");return sayOne(code,label,input)}
function sayOne(code,label,input){const m=/^\\s*([A-Za-z_][\\w.]*)\\s*(>=|<=|==|!=|>|<)\\s*(.+?)\\s*$/.exec(code||"");if(!m)return code||T.factMet;const nm=m[1]===String(input).split(":").pop()?label:m[1];return fmt(m[2]==="=="?T.opEq:T.op,{nm,v:m[3],op:OPS[m[2]]})}
function vals(v){const W=new Map();for(const p of v.places)for(const x of p.values){if(!W.has(x.input))W.set(x.input,Object.assign({},x,{place:p.id,all:new Set()}));W.get(x.input).all.add(p.id)}for(const x of v.undecided||[])if(!W.has(x.input))W.set(x.input,Object.assign({},x,{place:"none"}));for(const x of v.unlisted||[])if(!W.has(x.input))W.set(x.input,Object.assign({},x,{place:"code"}));return W}
function diffOf(v,x){return v.diffs.find(d=>d.id===(x.result&&x.result.id||x.input))||null}
function chip(x,cls,ok){const st=ok?"ok":x.result&&x.result.st;return '<button type="button" class="chip'+(cls?' '+cls:'')+(st==="diff"?' bad':'')+(st==="untested"?' untested':'')+'" data-id="'+e(x.input)+'" data-place="'+e(x.place)+'" data-stamp="'+e(ok?"":x.result&&x.result.text)+'">'+e(x.label)+'</button>'}
function cross(inner,bad){return '<span class="cross'+(bad?' bad':'')+'"><i></i>'+inner+'</span>'}
function allowAt(x,c){if(!c||!x.at)return null;const a=x.at[c],b=x.at[""];if(!a&&!b&&Object.keys(x.at).length)return {places:[],facts:[]};if(!a&&!b)return null;return {places:[...(a?a.places:[]),...(b?b.places:[])],facts:[...(a?a.facts:[]),...(b?b.facts:[])]}}
function under(d,x,key){return d.id===key||d.id===x.input||String(d.id||"").startsWith(x.input+".")}
function rightSide(ids,W,v,shown,c){
 const out=[],bad=new Set();
 for(const id of ids){const x=W.get(id);if(x.result&&x.result.st==="diff"){const key=x.result.id||x.input,ds=v.diffs.filter(d=>under(d,x,key)&&!shown.has(d)&&(!c||!d.circ||!d.circ.length||d.circ.includes(c)));if(!ds.length&&v.diffs.some(d=>under(d,x,key)))continue;ds.forEach(d=>shown.add(d));bad.add(id);const seen=new Set(),one=(ds.length?ds:[diffOf(v,x)]).filter(d=>{const k=d?d.row:"";if(seen.has(k))return false;seen.add(k);return true});for(const d of one)out.push(cross('<button type="button" class="chip bad" data-id="'+e(id)+'" data-diff="'+(d?v.diffs.indexOf(d):-1)+'">'+e(x.label)+' · '+e(d?LEAK[d.row]||T.exposed:T.differs)+'</button>',true))}}
 for(const id of ids){const x=W.get(id),A=allowAt(x,c);if(A?A.places.includes("fact"):x.all&&x.all.has("fact"))out.push(cross('<button type="button" class="chip proof" data-id="'+e(id)+'">'+e(fmt(T.conditionChip,{facts:(A?A.facts:x.facts).map(f=>sayFact(f,x.label,id)).join(", ")||T.factMet}))+'</button>'))}
 for(const id of ids){const x=W.get(id),A=allowAt(x,c);if((A?A.places.includes("public"):x.all&&x.all.has("public"))&&!bad.has(id))out.push(cross(chip(x,"pub",x.result&&x.result.st==="diff")))}
 // Without a spec line, a value the run saw disclosed on purpose still shows where it went.
 for(const id of ids){const x=W.get(id);if(x.place==="code"&&!bad.has(id)&&x.result&&x.result.st==="ok"&&x.result.pub)out.push(cross(chip(x,"pub")))}
 return out.join("")||'<span class="nil">'+e(T.nothingOnChain)+'</span>';
}
function stepRow(f,i,W,v,used,shown){
 const top=id=>{if(W.has(id))return id;const k=[...W.keys()].filter(w=>String(id).startsWith(w+".")).sort((a,b)=>b.length-a.length)[0];return k||null};
 const ids=[...new Set(f.u.map(top).filter(Boolean))];if(!f.off)ids.forEach(id=>used.add(id));
 const L=ids.filter(id=>{const x=W.get(id),A=allowAt(x,f.c);return ["device","fact"].includes(x.place)||(x.place==="public"&&A&&!A.places.includes("public"))}).map(id=>chip(W.get(id))).join("");
 const M=ids.filter(id=>["none","code"].includes(W.get(id).place)).map(id=>chip(W.get(id),W.get(id).place==="code"?"code":"und")).join("");
 const R=f.off?"":rightSide(ids,W,v,shown,f.c);
 return '<li class="step'+(f.off?' off':'')+'" data-step="'+i+'" data-name="'+e(f.n)+'"><div class="who" tabindex="0"><i class="no">'+String(i+1).padStart(2,"0")+'</i><div><b'+(f.s?' class="has"':'')+'>'+e(f.n)+'</b><span>'+e(f.a||T.noActor)+'</span>'+(f.s?'<em class="tip">'+e(f.s)+'</em>':'')+'</div></div><div class="zone"><div class="h">'+(f.off?'<span class="offnote">'+e(T.offChain)+'</span>':L)+'</div><div class="line"></div><div class="p">'+R+'</div>'+(M?'<div class="mid">'+M+'</div>':'')+'</div><div class="det" hidden></div></li>';
}
function board(v){
 const W=vals(v),used=new Set(),shown=new Set();
 let h=(v.flow||[]).map((f,i)=>stepRow(f,i,W,v,used,shown)).join("");
 const rest=[...W.keys()].filter(id=>!used.has(id)||v.diffs.some(d=>under(d,W.get(id),(W.get(id).result&&W.get(id).result.id)||id)&&!shown.has(d)));
 if(rest.length)h+=stepRow({n:(v.flow||[]).length?T.looseStep:T.values,a:fmt(T.count,{n:rest.length}),u:rest},-1,W,v,used,shown).replace('<i class="no">00</i>','<i class="no"></i>').replace('class="step"','class="step loose"');
 return {W,h};
}
function valueDet(x,v){
 const ask=fmt(T.askMove,{label:x.label});
 return '<h3>'+e(x.label)+'</h3><dl><dt>'+e(T.placeDt)+'</dt><dd>'+e(x.all&&x.all.size>1?[...x.all].map(p=>PLACE[p]).join(", "):PLACE[x.place])+(x.share?' · '+e(fmt(T.shared,{who:x.share})):'')+'</dd>'+(x.why?'<dt>'+e(x.assumed?T.whyRec:T.why)+'</dt><dd>'+e(x.why)+'</dd>':'')+(x.assumed?'<dt>'+e(T.howSet)+'</dt><dd>'+e(T.byRec)+'</dd>':'')+(x.clash?'<dt>'+e(T.clash)+'</dt><dd>'+e(T.resolving)+'</dd>':'')+(x.place==="code"?'<dt>'+e(T.spec)+'</dt><dd>'+e(T.codeOnly)+'</dd>':'')+(x.place==="fact"?'<dt>'+e(T.condition)+'</dt><dd><code>'+e(x.facts.join(", "))+'</code></dd>':'')+(!v.pending&&x.result&&x.result.st!=="none"?'<dt>'+e(T.runResult)+'</dt><dd>'+e(stampText(x.result.text))+'</dd>':'')+(x.place!=="none"?'<dt>'+e(T.whoChecks)+'</dt><dd>'+e(x.result&&x.result.st==="untested"?T.mxArea:v.pending?T.pkPending:T.pkRun)+'</dd>':'')+'<dt>'+e(T.codeName)+'</dt><dd><code>'+e(x.input)+'</code></dd>'+(x.place!=="code"?'<dt>'+e(T.askMoveDt)+'</dt><dd><button class="copy" data-copy="'+e(ask)+'">'+e(ask+T.copy)+'</button></dd>':'')+'</dl>';
}
function diffDet(x,v,i){
 const d=(i>=0&&v.diffs[i])||diffOf(v,x)||{};const pl=plain(d,x.label);const factOnly=x.place==="fact"&&/^fail-(exposed|recoverable|partial)/.test(d.row||"");if(pl&&factOnly)pl.next=fmt(T.factOnlyNext,{label:x.label,facts:x.facts.join(", ")});const fix=fmt(T.fixAsk,{label:x.label})+(factOnly?T.fixFact:T.fixHide);
 const m=/recovered the hidden value (.+?) after (\\d+) candidates/.exec(d.evidence||"");
 return '<h3>'+e(fmt(T.diffTitle,{label:x.label}))+'</h3><dl><dt>'+e(T.actual)+'</dt><dd>'+e(pl?pl.real:LEAK[d.row]||T.exposed)+(m?e(fmt(T.recovered,{n:m[2],v:m[1]})):'')+'</dd>'+(x.why?'<dt>'+e(T.promise)+'</dt><dd>'+e(x.why)+'</dd>':'')+(pl?'<dt>'+e(T.next)+'</dt><dd>'+e(pl.next)+'</dd>':'')+'<dt>'+e(T.fixDt)+'</dt><dd><button class="copy" data-copy="'+e(fix)+'">'+e(fix+T.copy)+'</button></dd><dt></dt><dd>'+more(d)+'</dd></dl>';
}
function openDet(step,html,bad){const d=step.querySelector(".det");d.innerHTML=html;d.classList.toggle("bad",!!bad);d.hidden=false;d.querySelectorAll(".copy").forEach(bindCopy)}
function bindCopy(x){x.onclick=ev=>{ev.stopPropagation();const t=x.dataset.copy;const done=()=>{x.textContent=T.copied};if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(done,()=>{});else{const a=document.createElement("textarea");a.value=t;document.body.append(a);a.select();try{document.execCommand("copy");done()}catch{}a.remove()}}}
function keyOf(c){const s=c.closest(".step");return (s?s.dataset.name:"")+"|"+c.dataset.id+"|"+(c.dataset.place?"v":c.classList.contains("proof")?"p":"x")}
function remember(){try{const pos={},chips={},steps=[];document.querySelectorAll(".step[data-name]").forEach(s=>steps.push(s.dataset.name));document.querySelectorAll(".chip[data-id]").forEach(c=>{const r=c.getBoundingClientRect();chips[keyOf(c)]={x:r.left+scrollX,y:r.top+scrollY,c:!!c.closest(".cross")};if(c.dataset.place&&!pos[c.dataset.id])pos[c.dataset.id]={place:c.dataset.place,stamp:c.dataset.stamp}});const opened=[...document.querySelectorAll(".step .det:not([hidden])")].map(d=>({s:d.closest(".step").dataset.name,k:d.dataset.key||""}));sessionStorage.setItem("pk",JSON.stringify({cur,y:scrollY,pos,chips,steps,opened}))}catch{}}
function reopen(list){for(const o of list){const st=[...document.querySelectorAll(".step[data-name]")].find(x=>x.dataset.name===o.s);if(!st||!o.k)continue;const [id,di]=o.k.split("!"),cs=[...st.querySelectorAll(".chip[data-id]")].filter(x=>x.dataset.id===id&&(!!x.dataset.diff)===(di!==undefined)),c=cs.find(x=>di===undefined||x.dataset.diff===di)||cs[0];if(!c)continue;const d=st.querySelector(".det");const k=c.dataset.id+(c.dataset.diff?"!"+c.dataset.diff:"");if(d.hidden||d.dataset.key!==k)c.click()}}
function replay(k){
 const news=[],seen=new Set(),changed=[];
 document.querySelectorAll(".chip[data-place]").forEach(c=>{
  const id=c.dataset.id;if(seen.has(id))return;seen.add(id);
  const o=k.pos[id],nm=c.textContent;
  if(!o){changed.push(id);news.push('<b>'+e(nm)+'</b> '+e(T.added));return}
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
 if(gone.length)news.push(e(fmt(T.gone,{n:gone.length})));
 document.getElementById("news").innerHTML=news.length?e(news.length>1?fmt(T.changedMany,{n:news.length}):T.changedOne)+news.slice(0,3).join(', ')+(news.length>3?e(fmt(T.more,{n:news.length-3})):''):'';
}
function draw(){
 const v=V[cur],c=v.counts,ck=v.check||{open:0,unhandled:0,typed:0};
 document.getElementById("name").textContent=v.contract.split(/[\\\\/]/).pop();
 const {W,h:rows}=board(v);
 const n=p=>[...W.values()].filter(x=>x.place===p).length,has=p=>[...W.values()].filter(x=>x.all&&x.all.has(p)).length;
 const pub=has("public"),hid=W.size-pub-n("none")-n("code"),open=n("none")+n("code");
 const ph=v.pending?(W.size-open?1:0):2;
 document.getElementById("phase").innerHTML=T.phases.map((t,i)=>'<li'+(i===ph?' class="on"':'')+'>'+e(t)+'</li>').join("");
 let st;
 if(v.pending){const todo=[open?fmt(T.todoNoPlace,{n:open}):'',ck.open?fmt(T.todoUndecided,{n:ck.open}):'',ck.unhandled?fmt(T.todoLife,{n:ck.unhandled}):''].filter(Boolean);
  st=e(todo.length?T.planning+todo.join(' · '):fmt(T.allPlaced,{n:W.size}))}
 else{const k=new Set(v.diffs.map(d=>d.id)).size;st=k?'<span class="n">'+e(fmt(T.differValues,{n:k}))+'</span>':e(T.noDiff)}
 if(ck.clash)st=e(fmt(T.clashes,{n:ck.clash}))+st;
 document.getElementById("status").innerHTML=st;
 document.getElementById("scope").textContent=whoLine(v);
 document.getElementById("lead").textContent=v.pending?T.leadPending:fmt(T.leadRun,{runs:c.runs,untested:c.untestable?fmt(T.leadUntested,{n:c.untestable}):""});
 const seg=V.length>1?'<div class="seg" role="group" aria-label="'+e(T.versions)+'">'+V.map((w,i)=>'<button data-v="'+i+'" aria-pressed="'+(i===cur)+'">'+e(w.title)+'</button>').join("")+'</div>':'';
 let h=seg+'<ol class="board" aria-label="'+e(T.board)+'"><li class="cols"><div></div><div class="zone"><div class="h"><b>'+e(fmt(T.privateN,{n:hid}))+'</b><small>'+e(T.privateSub)+'</small></div><div class="line"></div><div class="p"><b>'+e(fmt(T.publicN,{n:pub}))+(has("fact")?e(fmt(T.factsN,{n:has("fact")})):'')+(v.diffs&&v.diffs.length?' · <span class="n">'+e(fmt(T.differN,{n:new Set(v.diffs.map(d=>d.id)).size}))+'</span>':'')+'</b><small>'+e(T.publicSub)+'</small></div></div></li>';
 h+=W.size?rows:'<li class="step"><div class="who"></div><div class="zone"><div class="h"></div><div class="line"></div><div class="p"><span class="nil">'+e(T.noValues)+'</span></div></div></li>';
 h+='</ol>';
 const unt=[...W.values()].filter(x=>x.result&&x.result.st==="untested").length;
 const foot=[open?e(fmt(T.footOpen,{n:open})):'',unt&&!v.pending?e(fmt(T.footUntested,{n:unt})):'',v.quiet.length?e(T.footQuiet)+v.quiet.map(e).join(", "):''].filter(Boolean);
 if(foot.length)h+='<p class="foot">'+foot.join(' ')+'</p>';
 const b=document.getElementById("body");b.innerHTML=h;
 let r='';
 if(!v.pending){
  r+='<section><div class="sh"><h2>'+e(T.diffsHead)+'</h2></div>';
  if(v.noSpec) r+='<p class="head"><span class="n">'+e(T.noSpec)+'</span></p><p class="sub">'+e(v.noSpec)+'</p>';
  r+=v.diffs.length?'<p class="head"><span class="n">'+e(fmt(T.count,{n:v.diffs.length}))+'</span></p>'+v.diffs.map(item).join(""):'<p class="head">'+e(T.noDiff)+'</p>';
  if(v.clues.length) r+='<p class="head">'+e(fmt(T.linkClues,{n:v.clues.length}))+'</p><p class="sub">'+e(T.linkCluesSub)+'</p>'+v.clues.map(item).join("");
  if(v.checks.length) r+='<p class="head">'+e(fmt(T.checksHead,{n:v.checks.length}))+'</p><p class="sub">'+e(T.checksSub)+'</p>'+v.checks.map(item).join("");
  r+='</section>'+whoSection(v)+'<section><div class="sh"><h2>'+e(T.untestedHead)+'</h2></div>';
  r+='<p>'+e(fmt(T.untestedLine,{u:c.untestable,a:c.assumed,unshown:c.unshown?fmt(T.unshown,{n:c.unshown}):"",c:c.unchecked}))+'</p><p class="sub">'+e(fmt(T.scope,{runs:c.runs}))+'</p>';
  if(ck.typed||ck.asked) r+='<p class="sub">'+e(fmt(T.planScope,{n:ck.typed}))+[ck.open?fmt(T.openN,{n:ck.open}):'',ck.unhandled?fmt(T.unhandledN,{n:ck.unhandled}):''].filter(Boolean).map((t,i)=>(i?' · ':' ')+e(t)).join('')+'</p>';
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

/** The stamp script a --live page loads, relative to the page. */
export function liveSrc(out) {
	return `.proofkit-cache/${basename(out)}.live.js`;
}

/**
 * Where the stamp of a --live page is written: .proofkit-cache/ in the page's folder, created
 * with a .gitignore of its own so the stamp never shows in the user's git status.
 */
export function livePathFor(out) {
	const cache = join(dirname(out), ".proofkit-cache");
	mkdirSync(cache, { recursive: true });
	const ignore = join(cache, ".gitignore");
	if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
	return join(cache, `${basename(out)}.live.js`);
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
				"  with --spec and no report: the promises only, marked not run yet (before any engine run)\n" +
				"  PROOFKIT_LANG=ko draws the page in Korean (default English)\n",
		);
		process.exit(2);
	}
	const spec = specPath ? JSON.parse(readFileSync(specPath, "utf8")) : null;
	const views = reports.length
		? reports.map((f, i) =>
				view(
					spec,
					JSON.parse(readFileSync(f, "utf8")),
					titles[i] ?? (i === 0 ? labels().optionA : labels().optionB),
				),
			)
		: [view(spec, null, titles[0] ?? labels().optionA, specPath)];
	if (live) {
		// The stamp is a hash of what the page shows, so writing the same plan again does not
		// reload an open page.
		const stamp = createHash("sha256")
			.update(JSON.stringify([spec?.story ?? null, views]))
			.digest("hex")
			.slice(0, 16);
		writeFileSync(out, render(spec, views, { stamp, src: liveSrc(out) }));
		writeFileSync(
			livePathFor(out),
			`window.__pkLive&&window.__pkLive(${JSON.stringify(stamp)});\n`,
		);
	} else writeFileSync(out, render(spec, views));
	process.stdout.write(`${out}\n`);
}
