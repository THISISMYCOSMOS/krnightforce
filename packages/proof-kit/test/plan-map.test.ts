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

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { attack, loadCompiled, loadSpec } from "../src/index.js";

/**
 * Completion criterion X3 (preparation): the plan map puts each value where the spec
 * promises it, the run result beside it, every difference with its meaning, and what was
 * not tested. Whether a first-time reader can read it is a person test; this checks that
 * the page holds the answers to its four questions for split-witness.
 */
type Value = {
	input: string;
	label: string;
	assumed?: boolean;
	why?: string | null;
	result: { st: string; text: string };
};
type View = {
	check?: { open: number; unhandled: number };
	places: { id: string; values: Value[] }[];
	progress?: { steps: number; placed: number; undecided: number };
	undecided?: Value[];
	unlisted: Value[];
	diffs: { name: string; step: string; meaning: string; next: string }[];
	clues?: { name: string; step: string }[];
	who?: Record<
		"pk" | "mx" | "none",
		{ name: string; sub: string; state: string; st?: string; why?: string; basis?: string }[]
	>;
	untested: { name: string }[];
	quiet: string[];
	noSpec: string | null;
	checks: { name: string; meaning: string }[];
	pending?: boolean;
	counts: { untestable: number; unshown?: number } | null;
};
// biome-ignore lint/suspicious/noExplicitAny: test specs are loose JSON
type Spec = Record<string, any>;
const planMap = (await import(
	new URL("../../../plugins/proof-kit/scripts/plan-map.mjs", import.meta.url).href
)) as {
	view: (spec: Spec | null, report: unknown, title: string, source?: string) => View;
	render: (spec: Spec | null, views: View[], live?: { stamp: string; src: string }) => string;
	undecided: (spec: Spec) => string[];
	planCheck: (spec: Spec) => {
		steps: { type: string | null; needs: string | null; chosen: string | null; open: boolean }[];
		typed: number;
		open: number;
		unhandled: number;
		asked: boolean;
		lifecycle: { label: string; state: string; text: string }[];
		benefit: { state: string; oneSided: boolean | null; adopter?: string } | null;
		conflicts: { between: string[]; chosen: string | null; open: boolean }[];
	};
	planExtras: (
		spec: Spec,
		report?: unknown,
	) => {
		flow: { name: string; uses: string[]; labels: string[]; seen: string | null }[];
		knows: { rows: { who: string; sees: string[]; not: string[] }[]; confirmed: boolean };
		limits: { text: string; after: string | null }[];
		assumed: { what: string; chose: string | null; why: string | null }[];
		reviewed: boolean;
		clashes: { between: string[]; leaks: string | null; chosen: string | null }[];
		clashOpen: number;
	};
	promises: (spec: Spec) => { input: string; places: Set<string> }[];
	resultFor: (report: unknown, input: string, places?: Set<string>, ranged?: boolean) => unknown;
	stepName: (does: string) => string;
};

// The page is in English unless PROOFKIT_LANG=ko; the tests below set it themselves.
// biome-ignore lint/performance/noDelete: an unset variable, not the string "undefined"
delete process.env.PROOFKIT_LANG;

const specFile = fileURLToPath(
	new URL("./fixtures/split-witness.privacy-spec.json", import.meta.url),
);
const spec = JSON.parse(readFileSync(specFile, "utf8")) as Spec;
const managed = (v: string) =>
	fileURLToPath(new URL(`./fixtures/managed/scenarios/split-witness__${v}`, import.meta.url));

const place = (v: View, id: string) =>
	(v.places.find((p) => p.id === id)?.values ?? []).map((x) => x.label);

describe("plan map", () => {
	it("never shadows the page's label table T inside the page script (replay notices)", () => {
		const html = planMap.render(null, [planMap.view(null, null, "t")]);
		const script = html.slice(html.indexOf("const V="));
		// T is the label table; a nested const/let T (an animation duration once) breaks T.added etc.
		expect(script.match(/(?:const|let|var)\s+T\s*=|[,(]\s*T\s*=\s*\d/g) ?? []).toEqual([]);
		expect(script).toContain("T.added");
	});
	it("keeps a comma inside a number in the step name, and shows who acts at each step", () => {
		expect(planMap.stepName("1회 2,000원 적립, 회원만")).toBe("1회 2,000원 적립");
		expect(planMap.stepName("티켓 발급,주최자만")).toBe("티켓 발급");
		const s = {
			contract: "points.compact",
			hidden: [{ input: "witness:card" }],
			story: {
				labels: { "witness:card": "카드 번호" },
				steps: [
					{ actor: "손님", does: "1회 2,000원 적립, 회원만", circuit: "earn" },
					{ actor: "가게", does: "포인트 사용, 잔액 안에서", circuit: "spend" },
				],
			},
		};
		const x = planMap.planExtras(s);
		expect(x.flow.map((f) => f.name)).toEqual(["1회 2,000원 적립", "포인트 사용"]);
		const html = planMap.render(s, [planMap.view(s, null, "A")]);
		expect(html).toContain("1회 2,000원 적립");
		expect(html).not.toMatch(/>1회 2</);
		// The board is drawn in the page from the data: each step carries who acts.
		expect(html).toContain('"n":"1회 2,000원 적립","a":"손님"');
		expect(html).toContain('"n":"포인트 사용","a":"가게"');
	});
	it("puts every spec value in the promised place", () => {
		const p = planMap.promises(spec);
		const where = Object.fromEntries(p.map((x) => [x.input, [...x.places].join(",")]));
		expect(where["witness:issuer_secret"]).toBe("device");
		expect(where["witness:pass_secret"]).toBe("device");
		expect(where["witness:birth_year"]).toBe("fact");
		expect(where["arg:season"]).toBe("public");
	});

	it("links a parent value's difference to the leaf the engine reported", () => {
		const report = {
			spec: "privacy-spec.json",
			units: [
				{
					circuit: "join",
					status: "tested",
					inputs: [
						{
							input: "witness:profile.age",
							status: "tested",
							findings: [{ kind: "EXPOSED", where: "value", onChain: true, failure: true }],
						},
					],
				},
			],
		};
		const r = planMap.resultFor(report, "witness:profile") as { st: string; id?: string };
		expect(r.st).toBe("diff");
		expect(r.id).toBe("witness:profile.age");
	});

	it("keeps a path-only promise apart from a public value", () => {
		const p = planMap.promises({
			hidden: [{ input: "witness:choice" }],
			mayReveal: [{ circuit: "vote", input: "witness:choice", kind: "path" }],
		});
		expect([...p[0].places]).toEqual(["fact"]);
	});

	it("never reads an empty difference list as safe", () => {
		const report = { units: [], summary: { failures: 0, untestable: 0, runs: 0 } };
		const html = planMap.render(spec, [planMap.view(spec, report, "A")]);
		expect(html).toContain("What was not tested");
		expect(html).toContain("Results cover only what the");
		expect(html).not.toContain("<script src");
	});

	it("shows the promises before any run, each marked as not run yet", () => {
		const v = planMap.view(spec, null, "A", "privacy-spec.json");
		expect(v.pending).toBe(true);
		const results = v.places.flatMap((p) => p.values).map((x) => x.result.text);
		expect(results.length).toBe(4);
		expect(new Set(results)).toEqual(new Set(["not run yet"]));
		const html = planMap.render(spec, [v]);
		expect(html).toContain("Not run yet.");
		expect(v.counts).toBeNull();
	});

	it("shows a plan still being made: steps, and the values that have no place yet", () => {
		// What /proof-kit:spec saves right after step 1: the story only.
		const draft = { contract: "pass.compact", story: spec.story };
		const v = planMap.view(draft, null, "A", "privacy-spec.json");
		expect(v.progress).toEqual({ steps: 2, placed: 0, undecided: 4 });
		expect(v.undecided?.map((x) => x.label)).toEqual([
			"issuer secret",
			"birth year",
			"pass secret",
			"season",
		]);
		expect(new Set(v.undecided?.map((x) => x.result.text))).toEqual(new Set(["no place yet"]));
		// After the user agreed to one item: it moves to its place, the rest stay open.
		const next = { ...draft, hidden: [{ input: "witness:birth_year" }] };
		const v2 = planMap.view(next, null, "A", "privacy-spec.json");
		expect(v2.progress).toEqual({ steps: 2, placed: 1, undecided: 3 });
		expect(place(v2, "device")).toEqual(["birth year"]);
		expect(planMap.undecided(next)).not.toContain("witness:birth_year");
		// The finished spec leaves nothing open.
		expect(planMap.undecided(spec)).toEqual([]);
		expect(planMap.render(draft, [v])).toContain("no place yet");
	});

	it("puts the plan check on the plan: sentence types, open choices, lifecycle answers", () => {
		const auction = {
			story: {
				actors: ["입찰자", "주최자"],
				steps: [
					{ actor: "입찰자", does: "봉인 입찰", circuit: "bid", type: "own-fact" },
					{ actor: "주최자", does: "최고가 낙찰", circuit: "settle", type: "compare" },
					{ actor: "주최자", does: "낙찰 취소", circuit: "cancel" },
				],
				lifecycle: {
					ends: "마감 시각, 주최자 공개 값",
					leaves: "not handled",
					loses: "재입찰 없음 (assumed)",
				},
			},
		};
		const c = planMap.planCheck(auction);
		expect(c.steps.map((x) => x.type)).toEqual(["fact about one's own value", "comparison", null]);
		// A comparison of several people's hidden values is open until the user's choice is written.
		expect(c.steps.map((x) => x.open)).toEqual([false, true, false]);
		expect(c.open).toBe(1);
		expect(c.lifecycle.map((x) => x.state)).toEqual([
			"answered",
			"unhandled",
			"assumed",
			"unasked",
			"unasked",
			"unasked",
		]);
		expect(c.unhandled).toBe(4);
		const html = planMap.render(auction, [planMap.view(auction, null, "A")]);
		expect(html).toContain("undecided");
		expect(html).toContain("재입찰 없음 (assumed)");
		expect(html).toContain("not handled");

		const settled = structuredClone(auction);
		Object.assign(settled.story.steps[1], { needs: "커밋 뒤 공개, 공개하지 않으면 탈락" });
		const c2 = planMap.planCheck(settled);
		expect(c2.open).toBe(0);
		expect(c2.steps[1].chosen).toBe("커밋 뒤 공개, 공개하지 않으면 탈락");
		// A story without types or lifecycle (older specs) shows the plan as before.
		const plain = planMap.planCheck(spec);
		expect(plain.typed + plain.open + plain.unhandled).toBe(0);
		expect(plain.asked).toBe(false);
		// With a report the check stays on the page and is named as not tested by a run.
		const report = { units: [], summary: { failures: 0, untestable: 0, runs: 0 } };
		expect(planMap.view(auction, report, "A")).toMatchObject({ check: { open: 1, unhandled: 4 } });
	});

	it("shows who gains from the hiding and promises that collide, open until the user picks", () => {
		const ticket: Spec = {
			story: {
				actors: ["관람객", "주최자"],
				steps: [{ actor: "관람객", does: "입장", circuit: "enter", type: "once" }],
				lifecycle: { reissue: "새 표 발급, 옛 표는 무효 목록에 올림" },
				benefit: {
					adopter: "주최자",
					gains: { 관람객: "좌석이 알려지지 않음", 주최자: "nothing" },
				},
				conflicts: [{ between: ["분실하면 재발급", "누가 가진 표인지 아무도 모름"] }],
			},
		};
		const c = planMap.planCheck(ticket);
		expect(c.benefit).toMatchObject({ state: "one-sided", oneSided: true, adopter: "주최자" });
		expect(c.conflicts[0].open).toBe(true);
		expect(c.open).toBe(2);
		const html = planMap.render(ticket, [planMap.view(ticket, null, "A")]);
		expect(html).toContain("Benefit of privacy");
		expect(html).toContain("the adopter (주최자) gains nothing");
		expect(html).toContain("분실하면 재발급 ↔ 누가 가진 표인지 아무도 모름");
		expect(html).toContain("<b>reissue</b> 새 표 발급, 옛 표는 무효 목록에 올림");

		const settled = structuredClone(ticket);
		settled.story.benefit.gains.주최자 = "암표 신고가 줄어듦";
		settled.story.conflicts[0].chosen = "재발급 때 주최자는 옛 표와 새 표가 같은 사람임을 앎";
		const c2 = planMap.planCheck(settled);
		expect(c2.open).toBe(0);
		expect(c2.benefit).toMatchObject({ state: "answered", oneSided: false });
		// The user may keep a one-sided hiding on purpose; then it is recorded, not open.
		const kept = structuredClone(ticket);
		kept.story.benefit.accepted = "주최자 이득 없이 시작, 규제 대응용";
		kept.story.conflicts = [];
		expect(planMap.planCheck(kept).open).toBe(0);
		// "없음" (Korean for nothing) counts as nothing too, with or without a note after it.
		for (const word of ["없음", "없음 (운영 부담만 늘어남)", "None"]) {
			const ko = structuredClone(ticket);
			ko.story.benefit.gains.주최자 = word;
			expect(planMap.planCheck(ko).benefit).toMatchObject({ state: "one-sided" });
		}
		const real = structuredClone(ticket);
		real.story.benefit.gains.주최자 = "없음직한 민원이 줄어듦";
		expect(planMap.planCheck(real).benefit).toMatchObject({ state: "answered" });
		// Before the question is asked the line says so and nothing is counted as open.
		const unasked = planMap.planCheck({ story: { steps: ticket.story.steps } });
		expect(unasked.benefit).toMatchObject({ state: "unasked" });
		expect(unasked.open).toBe(0);
	});

	it("puts the flow, who knows what, on-site limits, recommendations and change conflicts on the plan", () => {
		const s2: Spec = structuredClone(spec);
		const first = s2.hidden[0].input as string;
		s2.hidden[0].assumed = true;
		s2.hidden[0].why = "묻지 않고 정함";
		Object.assign(s2.story.steps[0], { uses: [first], seen: "입구 직원이 좌석을 봄" });
		Object.assign(s2.story, {
			lifecycle: { loses: "재발급 없음 (assumed)" },
			knows: { rows: [{ who: "판매자 본인", sees: ["배지 등급"], not: ["누가 몇 점 줬는지"] }] },
			limits: ["입구에서 통신이 필요함", { text: "캡처로는 입장 못 함", after: "입장" }],
			assumptions: [{ what: "공연 규모", chose: "좌석 1~500" }],
			conflicts: [
				{ between: ["분실하면 재발급", "누가 가졌는지 모름"] },
				{
					between: ["양도 때 실명 확인", "주최자도 모름"],
					leaks: "주최자가 받는 사람의 실명을 앎",
					values: [first],
					options: [{ name: "횟수만 제한", cost: "암표를 다 막지는 못함" }, { name: "실명 확인" }],
				},
			],
		});
		const x = planMap.planExtras(s2);
		expect(x.flow[0]).toMatchObject({ uses: [first], seen: "입구 직원이 좌석을 봄" });
		expect(x.knows).toMatchObject({ confirmed: false, rows: [{ who: "판매자 본인" }] });
		expect(x.limits.map((l) => l.text)).toEqual(["입구에서 통신이 필요함", "캡처로는 입장 못 함"]);
		// A place, a lifecycle answer and a plain decision, all made by recommendation.
		expect(x.assumed.map((a) => a.what)).toHaveLength(3);
		expect(x.assumed.map((a) => a.what)).toContain("공연 규모");
		// Only the conflict that says what leaks is a change conflict.
		expect(x.clashes).toHaveLength(1);
		expect(x.clashOpen).toBe(1);

		const views = [planMap.view(s2, null, "A")];
		const html = planMap.render(s2, views);
		expect(html).toContain('"flow":[');
		expect(html).toContain("What each participant knows: 1 row(s)");
		expect(html).toContain("not confirmed yet");
		expect(html).toContain("Limits of this design: 2");
		expect(html).toContain("Set by recommendation: 3");
		expect(html).toContain("Conflict to resolve · 양도 때 실명 확인 ↔ 주최자도 모름");
		expect(html).toContain("What is revealed · 주최자가 받는 사람의 실명을 앎");
		// The page data carries the count for the headline and the tags for the cards.
		expect(html).toContain('"clash":1');
		expect(html).toMatch(/"clash":true/);
		expect(html).toMatch(/"direct":true/);

		const done: Spec = structuredClone(s2);
		done.story.knows.confirmed = true;
		done.story.assumedReviewed = true;
		done.story.conflicts[1].chosen = "횟수만 제한";
		const y = planMap.planExtras(done);
		expect(y).toMatchObject({ reviewed: true, clashOpen: 0, knows: { confirmed: true } });
		const html2 = planMap.render(done, [planMap.view(done, null, "A")]);
		expect(html2).toContain("Decided");
		expect(html2).not.toContain("<b>What each participant knows</b> · not confirmed yet");
		// A step a person takes outside the contract has no circuit and says so.
		const people: Spec = structuredClone(s2);
		people.story.steps.splice(1, 0, {
			actor: "운영자",
			does: "신청 심사, 서류 확인",
			seen: "신청 서류",
		});
		const withPeople = planMap.render(people, [planMap.view(people, null, "A")]);
		expect(planMap.planExtras(people).flow[1]).toMatchObject({ name: "신청 심사", uses: [] });
		expect(withPeople).toContain('"n":"신청 심사","a":"운영자","s":"신청 서류","u":[],"off":true');
		expect(html).not.toContain(">off chain<");
		// A spec without any of these fields draws no empty boxes.
		const plain = planMap.render(spec, [planMap.view(spec, null, "A")]);
		for (const t of [
			"What each participant knows",
			"Limits of this design",
			"Set by recommendation",
			'class="clash',
		]) {
			expect(plain).not.toContain(t);
		}
	});

	it("never counts a linking clue as a difference: no failure, no red count", () => {
		// A value that goes on chain as a fixed tag in a step the spec calls unlinkable. No
		// attack failed, so the page must not say anything differs from the promise.
		const s = {
			hidden: [{ input: "witness:pass_secret" }],
			unlinkable: [{ actions: ["redeem", "redeem"], why: "two entries by one member" }],
			acceptedLeakage: ["when an entry happened"],
			vouchedBy: [{ input: "witness:pass_secret", by: "issuer" }],
			story: { labels: { "witness:pass_secret": "pass secret" }, steps: spec.story.steps },
		};
		const report = {
			units: [
				{
					circuit: "redeem",
					status: "tested",
					inputs: [
						{
							input: "witness:pass_secret",
							status: "tested",
							findings: [{ kind: "TAG", where: "value", onChain: true }],
						},
					],
				},
			],
			summary: { failures: 0, untestable: 0, runs: 3 },
		};
		const v = planMap.view(s, report, "A");
		expect(v.diffs).toEqual([]);
		expect(v.clues).toHaveLength(1);
		expect(v.clues?.[0].step).toBe("enter a season");
		// The spec lines no attack reads are listed under who checks them, in the user's words.
		expect(v.who?.mx.map((x) => [x.name, x.sub])).toEqual([
			["enter a season ↔ enter a season", "actions that must not be linked"],
			["pass secret", "who vouches for the value · issuer"],
			["Impersonation and permissions", "who may call each step · every contract"],
		]);
		// The clue is counted on its pair, but linking itself was not tested.
		expect(v.who?.mx[0].state).toBe("Proof Kit: 1 clue(s), no linking test");
		expect(v.who?.mx[1].state).toBe("Proof Kit: no vouching test");
		expect(v.who?.none[0]).toMatchObject({
			name: "when an entry happened",
			sub: "exposure accepted",
		});
		const html = planMap.render(s, [v]);
		expect(html).toContain("Linking clues");
		expect(html).toContain("For reference.");
	});

	it("names who checks each promise, and never calls a review area checked", () => {
		const s = {
			hidden: [{ input: "witness:pin" }, { input: "witness:nick" }],
			mayReveal: [{ circuit: "join", input: "arg:club", kind: "value" }],
			acceptedLeakage: ["가입 시각"],
			story: {
				labels: { "witness:pin": "PIN", "witness:nick": "별명", "arg:club": "모임" },
				steps: [
					{ actor: "회원", does: "모임 가입, 회원만", circuit: "join" },
					{ actor: "회원", does: "물건 직거래" },
				],
			},
		};
		const report = {
			units: [
				{
					circuit: "join",
					status: "tested",
					inputs: [
						{
							input: "witness:pin",
							status: "tested",
							findings: [{ kind: "MASKED", where: "value", onChain: true }],
						},
						{
							input: "arg:club",
							status: "tested",
							findings: [{ kind: "EXPOSED", where: "value", onChain: true, disclosure: "spec" }],
						},
					],
				},
			],
			summary: { failures: 0, untestable: 0, runs: 4 },
		};
		const v = planMap.view(s, report, "A");
		const who = v.who as NonNullable<View["who"]>;
		// Run and seen: Proof Kit. Declared but not read in this run: not Proof Kit's to claim.
		expect(who.pk.map((x) => [x.name, x.state])).toEqual([
			["PIN", "only a masked value is recorded"],
			["모임", "public, as the spec allows"],
		]);
		expect(who.mx.map((x) => x.name)).toEqual(["별명", "Impersonation and permissions"]);
		expect(who.mx[0].state).toBe("Proof Kit not tested (not read in this run)");
		// Only steps on chain are named for the caller check; the off-chain trade is not. The
		// review looks for an authorization check in code, not for the spec's actors.
		expect(who.mx[1].why).toContain(
			"Whether that matches the actor written in the spec is not reviewed",
		);
		expect(who.mx[1].why).toContain("모임 가입 (회원)");
		expect(who.mx[1].why).not.toContain("물건 직거래");
		expect(who.none.map((x) => x.name)).toEqual([
			"가입 시각",
			"Proof server",
			"Wallet and fee records",
		]);
		// A review area is never reported as a result.
		for (const x of [...who.mx, ...who.none])
			expect(`${x.state} ${x.why}`).not.toMatch(/확인됨|통과|verified|passed|confirmed/);
		const html = planMap.render(s, [v]);
		expect(html).toContain("Who checks each promise");
		expect(html).toContain("whether it ran and what it found are not on this map");
		// Before a run every placed value waits for Proof Kit, and the gaps are already listed.
		const p = planMap.view(s, null, "A").who as NonNullable<View["who"]>;
		expect(p.pk.map((x) => x.state)).toEqual(["not run yet", "not run yet", "not run yet"]);
		expect(p.mx.map((x) => x.name)).toEqual(["Impersonation and permissions"]);
		expect(p.none).toHaveLength(3);
	});

	it("lists a failing value the spec does not place, so the red counts agree", () => {
		const report = {
			units: [
				{
					circuit: "join",
					status: "tested",
					inputs: [
						{
							input: "witness:pin",
							status: "tested",
							findings: [{ kind: "EXPOSED", where: "value", onChain: true, failure: true }],
						},
						{
							input: "witness:nick",
							status: "tested",
							findings: [{ kind: "MASKED", where: "value", onChain: true }],
						},
					],
				},
			],
			summary: { failures: 1, untestable: 0, runs: 2 },
		};
		// No spec at all: every value is the code's own, and the failure is still Proof Kit's result.
		const bare = planMap.view(null, report, "A").who as NonNullable<View["who"]>;
		expect(bare.pk.map((x) => [x.name, x.sub, x.st])).toEqual([
			["pin", "not in the promise", "diff"],
			["nick", "not in the promise", "ok"],
		]);
		// A spec that places one value: the other one is listed after it, not dropped.
		const s = { hidden: [{ input: "witness:nick" }] };
		const placed = planMap.view(s, report, "A").who as NonNullable<View["who"]>;
		expect(placed.pk.map((x) => [x.name, x.sub])).toEqual([
			["nick", "private"],
			["pin", "not in the promise"],
		]);
		const html = planMap.render(null, [planMap.view(null, report, "A")]);
		expect(html).toContain('"sub":"not in the promise"');
	});

	it("marks a place set by recommendation, and a promised value the code no longer has", () => {
		const s = {
			hidden: [
				{ input: "witness:nonce", assumed: true, why: "난수는 기기에만 두는 것이 기본" },
				{ input: "witness:seat" },
			],
		};
		const pending = planMap.view(s, null, "A");
		const [nonce, seat] = pending.places[0].values;
		expect(nonce.assumed).toBe(true);
		expect(nonce.why).toBe("난수는 기기에만 두는 것이 기본");
		expect(seat.assumed).toBe(false);
		expect(planMap.render(s, [pending])).toContain("by recommendation");
		// After the run: the code takes a value the plan never named, and dropped one it did
		// (the compiled contract no longer declares witness:nonce).
		const build = mkdtempSync(join(tmpdir(), "plan-map-gone-"));
		mkdirSync(join(build, "compiler"));
		writeFileSync(
			join(build, "compiler", "contract-info.json"),
			JSON.stringify({
				witnesses: [{ name: "seat" }, { name: "extra" }],
				circuits: [{ name: "enter", arguments: [] }],
			}),
		);
		const report = {
			contract: build,
			units: [
				{
					circuit: "enter",
					status: "tested",
					inputs: [
						{ input: "witness:seat", status: "tested", findings: [] },
						{ input: "witness:extra", status: "tested", findings: [] },
					],
				},
			],
			summary: { failures: 0, untestable: 0, runs: 1 },
		};
		const v = planMap.view(s, report, "A");
		expect(v.places[0].values.map((x) => x.result.text)).toEqual([
			"not in the code",
			"nothing recorded on chain",
		]);
		expect(v.unlisted.map((x) => x.input)).toEqual(["witness:extra"]);
	});

	it("never says a hidden value the contract declares but no circuit read is gone from the code", () => {
		// Codex review C2: the engine attacks what one base run reads, so a witness read only in
		// another branch is missing from the report. It is untested, not removed from the code.
		const build = mkdtempSync(join(tmpdir(), "plan-map-unread-"));
		mkdirSync(join(build, "compiler"));
		writeFileSync(
			join(build, "compiler", "contract-info.json"),
			JSON.stringify({
				witnesses: [{ name: "flag" }, { name: "pin" }],
				circuits: [{ name: "run", arguments: [] }],
			}),
		);
		const s = { hidden: [{ input: "witness:pin" }] };
		const units = [
			{
				circuit: "run",
				status: "tested",
				inputs: [{ input: "witness:flag", status: "tested", findings: [] }],
			},
		];
		const report = { contract: build, units, summary: { failures: 0, untestable: 0, runs: 3 } };
		const r = planMap.resultFor(report, "witness:pin") as { st: string; text: string };
		expect(r).toEqual({ st: "untested", text: "not tested (not read in this run)" });
		// A report whose build cannot be read says the same: unknown is not "gone".
		expect(planMap.resultFor({ units }, "witness:pin")).toEqual(r);
		const v = planMap.view(s, report, "A");
		expect(v.counts?.untestable).toBe(1);
		expect(v.untested.map((x) => x.name)).toContain("pin");
	});

	it("says why a ledger Merkle path is untested: never attacked itself, not 'not read'", () => {
		// E2E 12/11: a hidden cred_path(leaf) was shown as 테스트 안 함 (안 읽힘) although the
		// circuit reads it; the engine attacks the leaf and reports the path only on a T4 failure.
		// The report cannot show that T4 ran, so it stays untested (Codex review on PR 21).
		const build = mkdtempSync(join(tmpdir(), "plan-map-path-"));
		mkdirSync(join(build, "compiler"));
		const pathType = { "type-name": "Struct", name: "MerkleTreePath" };
		writeFileSync(
			join(build, "compiler", "contract-info.json"),
			JSON.stringify({
				witnesses: [
					{ name: "secret" },
					{ name: "cred_path", arguments: [{ name: "leaf" }], "result type": pathType },
				],
				circuits: [{ name: "show", arguments: [] }],
			}),
		);
		const units = [
			{
				circuit: "show",
				status: "tested",
				inputs: [{ input: "witness:secret", status: "tested", findings: [] }],
			},
		];
		const report = { contract: build, units, summary: { failures: 0, untestable: 0, runs: 3 } };
		const r = planMap.resultFor(report, "witness:cred_path") as { st: string; text: string };
		expect(r).toEqual({
			st: "untested",
			text: "not tested (path values are not attacked directly)",
		});
		// The setup line the report keeps is enough when the build cannot be read.
		const moved = {
			units,
			setup: { witnesses: ["cred_path = path of its leaf in the ledger's Merkle tree"] },
		};
		expect(planMap.resultFor(moved, "witness:cred_path")).toEqual(r);
		const v = planMap.view({ hidden: [{ input: "witness:cred_path" }] }, report, "A");
		expect(v.counts?.untestable).toBe(1);
	});

	it("counts a value shared with a verifier that has nothing to check against as not tested (review #7)", () => {
		const report = {
			units: [
				{
					circuit: "check",
					status: "tested",
					inputs: [{ input: "witness:age", status: "tested", findings: [] }],
				},
			],
			verifierChecks: [
				{ input: "witness:age", shareWith: "pharmacy", status: "missing", circuits: [] },
			],
			summary: { failures: 0, untestable: 0, runs: 1 },
		};
		const v = planMap.view(
			{ hidden: [{ input: "witness:age", shareWith: "pharmacy" }] },
			report,
			"A",
		);
		expect(v.counts?.untestable).toBe(1);
		expect(v.untested.length).toBe(1);
	});

	it("does not show a one-to-one value that is not a hash output as hidden", () => {
		// Codex review C6: disclose(secret() * 2) is a TAG with derived "direct"; it can be
		// worked back, so the map must not draw it as only a masked value.
		const tag = (derived: string) => ({
			units: [
				{
					circuit: "register",
					status: "tested",
					inputs: [
						{
							input: "witness:secret",
							status: "tested",
							findings: [
								{
									kind: "TAG",
									where: "value",
									attack: "A1",
									onChain: true,
									failure: false,
									derived,
									disclosure: null,
									detail: "one-to-one function of a high-entropy value",
									evidence: {},
								},
							],
						},
					],
				},
			],
			summary: { failures: 0, untestable: 0, runs: 15 },
		});
		expect(planMap.resultFor(tag("direct"), "witness:secret")).toEqual({
			st: "untested",
			text: "masking not confirmed (recorded without a hash)",
		});
		expect((planMap.resultFor(tag("hash"), "witness:secret") as { st: string }).st).toBe("ok");
		// Codex review C3: a spec range on a value the engine took as a secret from its name.
		const secret = tag("hash");
		(secret.units[0].inputs[0] as Record<string, unknown>).entropy = "secret";
		expect(planMap.resultFor(secret, "witness:secret", new Set(), true)).toEqual({
			st: "untested",
			text: "not tested (the spec's range could not be tried)",
		});
		const v = planMap.view({ hidden: [{ input: "witness:secret" }] }, tag("direct"), "A");
		expect(v.counts?.unshown).toBe(1);
		expect(planMap.render(null, [v])).toContain("masking not confirmed");
	});

	it("reloads an open page only with --live, and only when what it shows changed", async () => {
		const dir = mkdtempSync(join(tmpdir(), "plan-map-live-"));
		const specPath = join(dir, "privacy-spec.json");
		const out = join(dir, "privacy-map.html");
		const script = fileURLToPath(
			new URL("../../../plugins/proof-kit/scripts/plan-map.mjs", import.meta.url),
		);
		const draw = async (s: Spec) => {
			writeFileSync(specPath, JSON.stringify(s));
			await promisify(execFile)(process.execPath, [
				script,
				"--spec",
				specPath,
				"--out",
				out,
				"--live",
			]);
			return readFileSync(join(dir, ".proofkit-cache", "privacy-map.html.live.js"), "utf8");
		};
		const first = await draw({ story: spec.story });
		// The stamp sits in a cache folder with its own .gitignore, not beside the page.
		expect(readFileSync(out, "utf8")).toContain('"src":".proofkit-cache/privacy-map.html.live.js"');
		expect(existsSync(`${out}.live.js`)).toBe(false);
		expect(readFileSync(join(dir, ".proofkit-cache", ".gitignore"), "utf8")).toBe("*\n");
		expect(await draw({ story: spec.story })).toBe(first);
		expect(await draw(spec)).not.toBe(first);
		// Without --live the page stays one file that loads nothing.
		await promisify(execFile)(process.execPath, [
			script,
			"--spec",
			specPath,
			"--out",
			join(dir, "plain.html"),
		]);
		expect(existsSync(join(dir, ".proofkit-cache", "plain.html.live.js"))).toBe(false);
		expect(readFileSync(join(dir, "plain.html"), "utf8")).not.toContain("__pkLive");
	});

	it("lists steps that use no secret in one line, not as untested", () => {
		const report = {
			spec: "privacy-spec.json",
			units: [{ circuit: "close", status: "tested", inputs: [] }],
			summary: { failures: 0, untestable: 0, runs: 1 },
		};
		const v = planMap.view(spec, report, "A");
		expect(v.quiet).toEqual(["close"]);
		// The step is not untested; only the spec's hidden values, which no circuit read in this
		// run, are (Codex review C2).
		expect(v.untested.map((x) => x.name)).toEqual(
			spec.hidden.map((h: { input: string }) => spec.story.labels[h.input]),
		);
	});

	it("keeps allowed disclosures and a missing spec on the page, not only failures", () => {
		const dir = mkdtempSync(join(tmpdir(), "plan-map-"));
		const specPath = join(dir, "privacy-spec.json");
		writeFileSync(
			specPath,
			JSON.stringify({
				mayReveal: [
					{ circuit: "redeem", input: "witness:birth_year", kind: "fact", fact: "over 18" },
				],
			}),
		);
		const finding = {
			kind: "PARTIAL",
			where: "value",
			attack: "A1",
			onChain: true,
			failure: false,
			derived: "direct",
			disclosure: "spec",
			detail: "birth year mod 100",
			evidence: {},
		};
		const units = [
			{
				circuit: "redeem",
				status: "tested",
				inputs: [{ input: "witness:birth_year", status: "tested", findings: [finding] }],
			},
		];
		const local = JSON.parse(readFileSync(specPath, "utf8")) as Spec;
		const v = planMap.view(null, { spec: specPath, units }, "A");
		expect(v.noSpec).toBeNull();
		expect(v.checks).toHaveLength(1);
		expect(v.checks[0].meaning).toContain("over 18");
		expect(v.checks[0].meaning).toContain("birth year mod 100");
		// A report from another machine names a spec path that is gone; the supplied spec wins.
		const moved = planMap.view(local, { spec: "/gone/privacy-spec.json", units }, "A");
		expect(moved.checks[0].meaning).toContain("over 18");
		const bare = planMap.view(spec, { spec: null, units }, "A");
		expect(bare.noSpec).toBeTruthy();
	});

	it("keeps an untestable input out of the clean results", () => {
		const report = {
			units: [
				{
					circuit: "redeem",
					status: "tested",
					inputs: [
						{
							input: "witness:birth_year",
							status: "untestable",
							reason:
								"every varied run failed (the contract rejects other values; needs a scenario)",
							findings: [],
						},
					],
				},
			],
			summary: { failures: 0, untestable: 1, runs: 10 },
		};
		const v = planMap.view(spec, report, "A");
		const birth = v.places.flatMap((p) => p.values).find((x) => x.input === "witness:birth_year");
		expect(birth?.result.st).toBe("untested");
		expect(v.untested.map((x) => x.name)).toContain("birth year");
	});

	const compiled = existsSync(managed("holed"));
	it.skipIf(!compiled)(
		"split-witness: the four questions have their answers on the page",
		async () => {
			const s = loadSpec(specFile);
			const holed = planMap.view(
				spec,
				await attack(await loadCompiled(managed("holed")), { spec: s }),
				"holed version",
			);
			const fixed = planMap.view(
				spec,
				await attack(await loadCompiled(managed("fixed")), { spec: s }),
				"fixed version",
			);
			// (1) a value that stays on my device, (2) a value public on chain
			expect(place(holed, "device")).toEqual(
				expect.arrayContaining(["issuer secret", "pass secret"]),
			);
			expect(place(holed, "public")).toContain("season");
			// (3) where the run differs from the promise, and what it means
			expect(holed.diffs.map((d) => d.name).sort()).toEqual(["birth year", "pass secret"]);
			for (const d of holed.diffs) {
				expect(d.step).toBe("enter a season");
				expect(d.meaning).toContain("more than once");
				expect(d.next).toContain("Read a secret witness once");
			}
			// A split read on a vouched value is Proof Kit's own finding on that promise.
			const vouch = (v: View) =>
				v.who?.mx.find((x) => x.sub.startsWith("who vouches for the value"));
			expect(vouch(holed)?.state).toBe("Proof Kit: differs from the promise 1, no vouching test");
			expect(vouch(fixed)?.state).toBe("Proof Kit: no vouching test");
			// (4) the fixed version has no difference, and the untested line is still there
			expect(fixed.diffs).toEqual([]);
			const html = planMap.render(spec, [holed, fixed]);
			expect(html).toContain("No value differed from the promise in what was tested.");
			expect(html).toContain("Results cover only what the");
		},
		120_000,
	);
});

describe("plan map language (PROOFKIT_LANG)", () => {
	afterEach(() => {
		// biome-ignore lint/performance/noDelete: an unset variable, not the string "undefined"
		delete process.env.PROOFKIT_LANG;
	});

	it("draws in English by default", () => {
		const v = planMap.view(spec, null, "A", "privacy-spec.json");
		const html = planMap.render(spec, [v]);
		expect(html).toContain('<html lang="en">');
		expect(html).toContain("Privacy map</title>");
		expect(html).toContain('"notRun":"not run yet"');
		expect(html).not.toContain("Pretendard-");
		expect(html).not.toContain('font-family:"Pretendard"');
		expect(html).not.toContain("실행 전");
	});

	it("draws in Korean with PROOFKIT_LANG=ko, labels and particles included", () => {
		process.env.PROOFKIT_LANG = "ko";
		const v = planMap.view(spec, null, "A", "privacy-spec.json");
		expect(new Set(v.places.flatMap((p) => p.values).map((x) => x.result.text))).toEqual(
			new Set(["실행 전"]),
		);
		const html = planMap.render(spec, [v]);
		expect(html).toContain('<html lang="ko">');
		expect(html).toContain("프라이버시 지도</title>");
		// Korean text uses the system font stack; no Korean font is embedded.
		expect(html).not.toContain("Pretendard");
		expect(html).toContain('"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR"');
		expect(html).toContain('"todoNoPlace":"위치 미정 {n}개"');
		// A plan sentence whose type needs a decision: the Korean particle follows the noun.
		const auction = {
			story: {
				steps: [{ actor: "주최자", does: "최고가 낙찰", circuit: "settle", type: "compare" }],
			},
		};
		const page = planMap.render(auction, [planMap.view(auction, null, "A")]);
		expect(page).toContain("먼저 정할 것 1건");
		expect(page).toContain("미결정");
		expect(page).toContain("주최자가 필요합니다.");
	});

	it("uses the engine's Korean meaning and next step in a Korean run map", async () => {
		const s = loadSpec(specFile);
		const report = await attack(await loadCompiled(managed("holed")), { spec: s });
		process.env.PROOFKIT_LANG = "ko";
		const holed = planMap.view(spec, report, "A");
		for (const d of holed.diffs) expect(d.meaning).toContain("두 번 이상 읽습니다");
		expect(holed.who?.mx.map((x) => x.name)).toContain("사칭·권한");
		// biome-ignore lint/performance/noDelete: an unset variable, not the string "undefined"
		delete process.env.PROOFKIT_LANG;
		const en = planMap.view(spec, report, "A");
		for (const d of en.diffs) expect(d.meaning).toContain("more than once");
	}, 120_000);

	it("keeps the five map colors in step with the engine's table", async () => {
		const plugin = (await import(
			new URL("../../../plugins/proof-kit/scripts/labels.mjs", import.meta.url).href
		)) as { CLASS_LABELS: Record<string, Record<string, string>>; LABELS: Record<string, unknown> };
		const { LABELS } = await import("../src/labels.js");
		expect(plugin.CLASS_LABELS.en).toEqual(LABELS.en.cls);
		expect(plugin.CLASS_LABELS.ko).toEqual(LABELS.ko.cls);
		// Every key of the English table has a Korean entry, and the other way round.
		const keys = (o: unknown, p = ""): string[] =>
			Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
				v && typeof v === "object" && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`],
			);
		expect(keys(plugin.LABELS.ko).sort()).toEqual(keys(plugin.LABELS.en).sort());
	});
});
