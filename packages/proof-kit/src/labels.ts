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

/**
 * Every user-facing word the engine prints in Markdown (map, compare, bench), in one table.
 * English is the default. Korean is opt-in: set PROOFKIT_LANG=ko (the plugin's hooks and
 * scripts read the same variable). Anything else, or nothing, is English. Messages meant for
 * Claude or for scripts (errors, JSON) stay English whatever the language.
 *
 * The map colors (hidden, proof, public, risk, untested) use the same words as the plan map
 * (plugins/proof-kit/scripts/labels.mjs); a test keeps the two tables in step.
 */
export type Lang = "en" | "ko";

/** The language asked for in PROOFKIT_LANG ("ko" or "en"; anything else is "en"). */
export function lang(env: Record<string, string | undefined> = process.env): Lang {
	return String(env.PROOFKIT_LANG ?? "")
		.trim()
		.toLowerCase()
		.startsWith("ko")
		? "ko"
		: "en";
}

const en = {
	cls: {
		hidden: "hidden",
		proof: "proof only",
		public: "public",
		risk: "at risk",
		untested: "not tested",
	},
	why: {
		allowedBySpec: "allowed by the spec",
		declared: "disclose() in the code",
		entropyAssumed: "entropy assumed from name and type: no candidates tried",
		noDifference: "no difference on chain",
	},
	mermaid: {
		hidden: "Hidden values",
		circuits: "Circuits",
		onChain: "What stays on chain",
		verifier: "verifier",
		noCommit: "(no commitment on chain)",
		untested: "not tested",
	},
	summary: (failures: number, tested: number, untestable: number, spec: boolean, missing: number) =>
		`${failures} failure(s) · ${tested} input(s) tested · ${untestable} not tested · spec ${spec ? "used" : "none"}${missing ? ` · ${missing} with no commitment for the verifier` : ""}`,
	mapHeading: "Privacy map",
	mapIntro:
		"Hidden value → circuit → what stays on chain. Colors come only from `proofkit attack` reports.",
	legendHeading: "Legend",
	legend: [
		"| Color | Meaning (which field of the engine report it comes from) |",
		"| --- | --- |",
		"| hidden | Changing the value changes nothing that stays on chain |",
		"| proof only | Stays on chain but masked by a nonce or secret (`MASKED`, `TAG`) |",
		"| public | Revealed, but the spec allows it or the code declares it with `disclose()` (`disclosure`) |",
		"| at risk | Failure (`failure: true`: `EXPOSED`, `RECOVERABLE`, `PARTIAL`, `UNBOUND`) |",
		"| not tested | The engine could not run it (`untestable`). Not a pass |",
		"",
		'A value marked "verifier: …" is the spec\'s `shareWith`: only that party gets the opening (value + nonce), off the ledger. The color is for the public ledger. "No commitment on chain" means the party has no commitment on chain to check the opening against.',
		"",
		'When one value is used by several circuits, its left-hand color follows the worst result (at risk > not tested > public > proof only > hidden). A pass means "not reproduced by this list of attacks", not that the contract is safe.',
	].join("\n"),
	holed: "holed",
	fixed: "fixed",
	result: "result",
	optionA: "Option A",
	optionB: "Option B",
	compare: {
		none: "none",
		heading: (a: string, b: string) => `# Design fork: ${a} / ${b}`,
		intro: (spec: boolean) =>
			`Both options were run and attacked with the same spec (${spec ? "used" : "none"}). Colors come only from the engine reports; this does not judge which option is better.`,
		verdict: (title: string, failures: number, tested: number, untestable: number) =>
			`- **${title}**: ${failures} failure(s) · ${tested} input(s) tested · ${untestable} not tested`,
		differs: "What differs",
		same: "No input changes color between the two options.",
		circuit: "Circuit",
		input: "Input",
		wholeCircuit: "(whole circuit)",
		footer:
			'A pass means "not reproduced by this list of attacks", not that the contract is safe. The colors mean the same as in the `proofkit map` legend.',
	},
	bench: {
		totals: (
			t: {
				keysMet: number;
				scenarios: number;
				holedFound: number;
				holedExpected: number;
				fixedFalseFailures: number;
				wrongDisclosures: number;
				untestableInputs: number;
				testedInputs: number;
				untestableUnits: number;
				verifierMissing: number;
			},
			detection: string,
			untestable: string,
		) =>
			`answer keys met ${t.keysMet}/${t.scenarios} · holed found ${t.holedFound}/${t.holedExpected} (${detection}) · false failures on fixed ${t.fixedFalseFailures} · intended disclosures that failed ${t.wrongDisclosures} · untested inputs ${t.untestableInputs}/${t.testedInputs + t.untestableInputs} (${untestable}) · untested circuits ${t.untestableUnits} · verifier check missing ${t.verifierMissing}`,
		header:
			"| Scenario | Variant | Answer key | Expected failures found | False failures | Intended disclosures failed | Not tested (circuits/inputs) | Verifier check missing |",
		error: "error",
		met: "met",
		notMet: "**not met**",
		missed: "missed",
		footer:
			"These are hand-made scenarios, so they work as a regression test. Evidence of detection power has to come from measuring unseen repositories (`--corpus`).",
		item: "Item",
		value: "Value",
		contracts: (n: number, loadErrors: number, timeouts: number) =>
			`| Contracts | ${n} (load errors ${loadErrors}, timeouts ${timeouts}) |`,
		circuits: (n: number, untestable: number) => `| Circuits | ${n} (not tested ${untestable}) |`,
		inputs: (tested: number, untestable: number, share: string) =>
			`| Inputs | tested ${tested}, not tested ${untestable}${share ? ` (${share})` : ""} |`,
		failures: (n: number, contracts: number) =>
			`| Failures | ${n} (contracts with at least one failure ${contracts}) |`,
		failureKind: "Failures",
		corpusFooter:
			"Per-contract rows are written to the `--out` file only (keep it under `private/`, so third-party repository names stay out of public records). Verifier checks do not apply: there is no spec.",
	},
};

export type Labels = typeof en;

const ko: Labels = {
	cls: {
		hidden: "숨김",
		proof: "증명만",
		public: "공개",
		risk: "위험",
		untested: "시험 못 함",
	},
	why: {
		allowedBySpec: "누출 설명이 허용",
		declared: "disclose 선언",
		entropyAssumed: "이름·타입으로 엔트로피 추정: 후보 대입 안 함",
		noDifference: "체인에서 차이 없음",
	},
	mermaid: {
		hidden: "숨긴 값",
		circuits: "회로",
		onChain: "체인에 남는 것",
		verifier: "검증자",
		noCommit: "(체인에 커밋 없음)",
		untested: "시험 못 함",
	},
	summary: (failures, tested, untestable, spec, missing) =>
		`실패 ${failures}건 · 시험한 입력 ${tested}개 · 시험 못 함 ${untestable}개 · 누출 설명 ${spec ? "사용" : "없음"}${missing ? ` · 검증자가 대조할 커밋 없음 ${missing}개` : ""}`,
	mapHeading: "프라이버시 지도",
	mapIntro: "숨긴 값 → 회로 → 체인에 남는 것. 색은 `proofkit attack` 보고서에서만 가져옵니다.",
	legendHeading: "범례",
	legend: [
		"| 색 | 뜻 (엔진 보고서의 어느 칸에서 오는가) |",
		"| --- | --- |",
		"| 숨김 | 값을 바꿔도 체인에 남는 것이 달라지지 않음 |",
		"| 증명만 | 체인에 남지만 nonce·비밀로 가려짐 (`MASKED`, `TAG`) |",
		"| 공개 | 드러나지만 누출 설명이 허용했거나 코드가 `disclose()`로 선언함 (`disclosure`) |",
		"| 위험 | 실패 (`failure: true`: `EXPOSED`, `RECOVERABLE`, `PARTIAL`, `UNBOUND`) |",
		"| 시험 못 함 | 엔진이 돌리지 못함 (`untestable`). 통과가 아님 |",
		"",
		'"검증자: …"가 붙은 값은 누출 설명의 `shareWith`로, 그 상대에게만 opening(값 + nonce)을 장부 밖으로 건넵니다. 색은 공개 장부 기준입니다. "체인에 커밋 없음"이면 상대가 opening을 대조할 커밋이 체인에 없습니다.',
		"",
		'한 값이 여러 회로에 쓰이면, 왼쪽 칸의 색은 가장 나쁜 결과(위험 > 시험 못 함 > 공개 > 증명만 > 숨김)를 따릅니다. 통과는 "이 공격 목록으로 재현되지 않음"이지 안전하다는 뜻이 아닙니다.',
	].join("\n"),
	holed: "구멍 판",
	fixed: "고친 판",
	result: "결과",
	optionA: "A안",
	optionB: "B안",
	compare: {
		none: "없음",
		heading: (a, b) => `# 갈림길 비교: ${a} / ${b}`,
		intro: (spec) =>
			`같은 누출 설명(${spec ? "사용" : "없음"})으로 두 안을 실행해 공격한 결과입니다. 색은 엔진 보고서에서만 가져오며, 어느 안이 낫다는 판단은 하지 않습니다.`,
		verdict: (title, failures, tested, untestable) =>
			`- **${title}**: 실패 ${failures}건 · 시험한 입력 ${tested}개 · 시험 못 함 ${untestable}개`,
		differs: "무엇이 다른가",
		same: "두 안에서 색이 달라지는 입력이 없습니다.",
		circuit: "회로",
		input: "입력",
		wholeCircuit: "(회로 전체)",
		footer:
			'통과는 "이 공격 목록으로 재현되지 않음"이지 안전하다는 뜻이 아닙니다. 색의 뜻은 `proofkit map`의 범례와 같습니다.',
	},
	bench: {
		totals: (t, detection, untestable) =>
			`정답표 충족 ${t.keysMet}/${t.scenarios} · 구멍 판 탐지 ${t.holedFound}/${t.holedExpected} (${detection}) · 고친 판 헛 실패 ${t.fixedFalseFailures} · 의도한 공개가 실패한 수 ${t.wrongDisclosures} · 시험 못 한 입력 ${t.untestableInputs}/${t.testedInputs + t.untestableInputs} (${untestable}) · 시험 못 한 회로 ${t.untestableUnits} · 검증자 확인 없음 ${t.verifierMissing}`,
		header:
			"| 시나리오 | 판 | 정답표 | 기대 실패 찾음 | 헛 실패 | 의도한 공개 실패 | 시험 못 함 (회로/입력) | 검증자 확인 없음 |",
		error: "오류",
		met: "충족",
		notMet: "**불충족**",
		missed: "놓침",
		footer:
			"직접 만든 시나리오라 회귀 시험 역할입니다. 탐지력의 근거는 처음 보는 레포 측정(`--corpus`)에서 나와야 합니다.",
		item: "항목",
		value: "값",
		contracts: (n, loadErrors, timeouts) =>
			`| 계약 | ${n} (불러오기 오류 ${loadErrors}, 시간 초과 ${timeouts}) |`,
		circuits: (n, untestable) => `| 회로 | ${n} (시험 못 함 ${untestable}) |`,
		inputs: (tested, untestable, share) =>
			`| 입력 | 시험함 ${tested}, 시험 못 함 ${untestable}${share ? ` (${share})` : ""} |`,
		failures: (n, contracts) => `| 실패 | ${n} (실패가 하나라도 있는 계약 ${contracts}) |`,
		failureKind: "실패",
		corpusFooter:
			"계약별 행은 `--out` 파일에만 씁니다(제3자 레포 이름이 공개 기록에 남지 않게, `private/`에 두세요). 검증자 확인은 누출 설명이 없어 해당 없습니다.",
	},
};

export const LABELS: Record<Lang, Labels> = { en, ko };

/** The table for the language asked for now (read on every call, so tests can switch it). */
export function labels(l: Lang = lang()): Labels {
	return LABELS[l];
}
