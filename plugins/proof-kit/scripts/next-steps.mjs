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

/**
 * One row per kind of result. `{circuit}`, `{input}` and `{party}` are filled in. `ko` is the
 * same row in Korean, for the plan map (plan-map.mjs).
 */
export const GUIDE = {
	"fail-exposed": {
		meaning: "Anyone reading the chain sees {input} of {circuit} as it is.",
		next: 'If it may be public, record it in privacy-spec.json `mayReveal` with the reason (/proof:spec). If not, apply "Hide a value: salted commitment", or "Reveal only a fact" when only a property is needed.',
		ko: {
			meaning: "체인을 읽는 누구나 {input} 값을 그대로 확인 가능 ({circuit} 단계)",
			next: '공개해도 되는 값이면 privacy-spec.json mayReveal에 이유와 함께 기록(/proof:spec). 아니면 "Hide a value: salted commitment" 패턴, 조건만 필요하면 "Reveal only a fact" 패턴 적용',
		},
	},
	"fail-recoverable": {
		meaning:
			"{input} of {circuit} is behind a hash or commitment, but anyone can find it by trying candidates against what is on chain.",
		next: 'Apply "Hide a value: salted commitment": a fresh nonce per value, kept by the user. Being listed in `mayReveal` does not cover this.',
		ko: {
			meaning:
				"{input} 값은 해시·커밋 뒤에 있지만 후보 대입으로 체인 기록만으로 복원 가능 ({circuit} 단계)",
			next: '"Hide a value: salted commitment" 패턴 적용: 값마다 새 nonce, 사용자가 보관. mayReveal 기록으로는 해결 안 됨',
		},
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
		ko: {
			meaning: "{input} 값의 일부 성질이 체인 기록으로 드러남 ({circuit} 단계)",
			next: '의도한 공개면 mayReveal에 kind "fact"로 기록. 아니면 "Reveal only a fact" 패턴으로 필요한 참·거짓만 공개',
		},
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
		ko: {
			meaning:
				"{input} 값에 따라 {circuit} 단계가 건드리는 장부 칸이나 실행 경로가 달라짐. 지켜보는 사람이 값을 알 수 있음",
			next: '"Do not choose ledger cells by a hidden value" 패턴 적용',
		},
	},
	"fail-split-read": {
		meaning:
			"{circuit} reads {input} more than once, so a user can pass the check with one value and use a different one.",
		next: 'Apply "Read a secret witness once": read it into a local value once, then check and use that value.',
		ko: {
			meaning:
				"{circuit} 단계가 {input} 값을 두 번 이상 읽음. 확인에는 등록 값, 사용에는 다른 값을 넣어도 통과",
			next: '"Read a secret witness once" 패턴 적용: 한 번 읽어 지역 값으로 확인과 사용에 함께 씀',
		},
	},
	"fail-foreign-path": {
		meaning:
			"{circuit} accepts the Merkle path of another member's leaf, so a caller can act as a member without being one.",
		next: 'Apply "Membership in a group": compute the leaf in the circuit from the caller\'s own secret and check the path against that leaf.',
		ko: {
			meaning:
				"{circuit} 단계가 다른 회원 리프의 Merkle 경로를 받아들임. 등록되지 않은 사람도 회원처럼 통과",
			next: '"Membership in a group" 패턴 적용: 호출자 비밀로 리프를 회로 안에서 계산하고 경로의 리프와 대조',
		},
	},
	"public-declared": {
		meaning:
			"{circuit} puts {input} (or a fact about it) on chain on purpose (the code discloses it), and no privacy-spec.json says whether that is intended.",
		next: "Write privacy-spec.json with /proof:spec so the engine can tell an intended disclosure from a leak.",
		ko: {
			meaning:
				"{circuit} 단계가 {input} 값(또는 그 사실)을 코드에서 직접 공개. 의도 여부를 적은 프라이버시 명세 없음",
			next: "/proof:spec으로 privacy-spec.json 작성. 엔진이 의도한 공개와 누출을 구분하게 됨",
		},
	},
	"public-spec": {
		meaning:
			"{circuit} puts {input} (or a fact about it) on chain, and privacy-spec.json `mayReveal` allows it. The engine does not read the spec's fact sentence, so what the spec says and what the engine saw are shown side by side.",
		next: "Check that the engine saw no more than the spec says. If it shows more (the whole value, or another property), narrow the spec or fix the contract.",
		ko: {
			meaning:
				"{circuit} 단계가 {input} 값(또는 그 사실)을 공개하고 privacy-spec.json mayReveal이 허용. 엔진은 명세의 fact 문장을 읽지 않으므로 명세 문장과 엔진 관찰을 나란히 표시",
			next: "엔진이 본 것이 명세 문장보다 많지 않은지 확인. 더 많이 드러나면(값 전체, 다른 성질) 명세를 좁히거나 계약 수정",
		},
	},
	"no-spec": {
		meaning:
			"This run used no privacy-spec.json (none was given and none sits next to the contract), so it was judged without your promise: every value the code discloses directly passes as declared.",
		next: "Pass the spec with `--spec <path>` (or put privacy-spec.json next to the contract) and run again.",
		ko: {
			meaning:
				"이번 실행은 privacy-spec.json 없이 판정(지정 없음, 계약 옆에도 없음). 내 약속 없이 판정해 코드가 직접 공개한 값은 모두 선언된 공개로 통과",
			next: "--spec <경로>로 명세를 넘기거나 계약 옆에 privacy-spec.json을 두고 다시 실행",
		},
	},
	"untestable-circuit": {
		meaning:
			"{circuit} could not be run from the engine's setup, so nothing in it was tested. This is not a pass.",
		next: "Read the error in the reason. Usually the circuit needs an earlier call or a second user. Check its inputs by hand with the design check (proof:proof-spec, design-tips Part B) and say so in the report.",
		ko: {
			meaning:
				"{circuit} 단계를 엔진 준비 과정에서 실행하지 못해 그 안의 값 전부 미시험. 통과 아님",
			next: "사유의 오류 확인. 보통 앞선 호출이나 두 번째 사용자가 필요한 경우. 설계 점검(design-tips Part B)으로 입력을 손으로 확인하고 미시험으로 표시",
		},
	},
	"untestable-type": {
		meaning:
			"The engine cannot build values of the type of {input} in {circuit}, so it was not varied. This is not a pass.",
		next: "Check this input by hand with the design check (proof:proof-spec, design-tips Part B) and list it as untested.",
		ko: {
			meaning: "엔진이 {input} 값의 타입을 만들 수 없어 바꿔 보지 못함 ({circuit} 단계). 통과 아님",
			next: "설계 점검(design-tips Part B)으로 손으로 확인하고 미시험으로 표시",
		},
	},
	"untestable-rejected": {
		meaning:
			"{circuit} rejects every other value of {input}, so the engine could not vary it. A check may bind it, but that was not shown. This is not a pass.",
		next: "Find the check that rejects other values and confirm it ties the input to something the contract or an issuer vouches for (bound by, in circuit-design.md).",
		ko: {
			meaning:
				"{circuit} 단계가 {input} 자리에 다른 값을 넣으면 모두 거절해 바꿔 보지 못함. 확인으로 묶였을 수 있으나 미증명. 통과 아님",
			next: "다른 값을 거절하는 확인을 찾아, 계약이나 발급자가 보증하는 값에 묶이는지 circuit-design.md의 bound by에 기록",
		},
	},
	"untestable-run-cap": {
		meaning:
			"The run limit for {circuit} was reached before every attack run on {input} happened. This is not a pass.",
		next: "Run /proof:attack again with a larger `--budget` (the run limit is the budget plus 2000).",
		ko: {
			meaning: "{circuit} 단계의 실행 한도에 걸려 {input} 값 공격 실행이 다 끝나지 않음. 통과 아님",
			next: "/proof:attack을 더 큰 --budget으로 다시 실행 (실행 한도는 budget + 2000)",
		},
	},
	"untestable-budget": {
		meaning:
			"{input} of {circuit} looks guessable, but it was not found within the candidates tried. It may still be found with more tries. This is not a pass.",
		next: "Give the value's real range in privacy-spec.json (`range`), or run again with a larger `--budget`.",
		ko: {
			meaning:
				"{input} 값은 추측 가능한 값으로 보이나 시도한 후보 안에서 찾지 못함 ({circuit} 단계). 더 시도하면 찾을 수 있음. 통과 아님",
			next: "privacy-spec.json에 실제 범위(range) 기록, 또는 더 큰 --budget으로 다시 실행",
		},
	},
	"untestable-hash-log": {
		meaning:
			"The engine could not recognize the compiled contract's runtime import, so it could not tell hashes from plain values for {input} in {circuit}. This is not a pass.",
		next: "Compile with Compact compiler 0.36.0 and the matching @midnight-ntwrk/compact-runtime, then run again.",
		ko: {
			meaning:
				"엔진이 컴파일된 계약의 런타임 import를 알아보지 못해 {input} 값의 해시와 평문을 구분 못 함 ({circuit} 단계). 통과 아님",
			next: "Compact 컴파일러 0.36.0과 맞는 @midnight-ntwrk/compact-runtime으로 컴파일 후 다시 실행",
		},
	},
	"note-assumed-entropy": {
		meaning:
			"{input} of {circuit} goes on chain as a hash or tag, and the engine assumed from its name and type that it cannot be guessed. Recovery was not tried.",
		next: "If the value is not truly random (a date, an id number, a small count), give its range in privacy-spec.json (`range`) and run again.",
		ko: {
			meaning:
				"{input} 값이 해시·태그로 체인에 오름. 이름과 타입만 보고 추측 불가 값으로 가정, 복원 시도 없음 ({circuit} 단계)",
			next: "완전한 무작위 값이 아니면(날짜, 번호, 작은 개수) privacy-spec.json에 range 기록 후 다시 실행",
		},
	},
	"note-tag": {
		meaning:
			"{input} of {circuit} goes on chain as a tag that is the same every time for the same value, so two actions with the same value can be linked.",
		next: 'If these actions must not be linkable, apply "One action per member, unlinkable: scoped nullifier". Otherwise nothing.',
		ko: {
			meaning:
				"{input} 값이 같으면 늘 같은 태그로 체인에 오름 ({circuit} 단계). 같은 값을 쓴 두 행동 연결 가능",
			next: '연결되면 안 되는 행동이면 "One action per member, unlinkable: scoped nullifier" 패턴 적용. 아니면 조치 없음',
		},
	},
	"link-clue": {
		meaning:
			"privacy-spec.json says {circuit} must not be linkable, but {input} goes on chain there as a fixed tag: calls that use the same {input} leave the same tag, so they can be linked. No attack checks linking yet (A3 is planned); this only reads the tags already found.",
		next: 'Apply "One action per member, unlinkable: scoped nullifier": mix a scope (round, season) into the tag. If the link is acceptable after all, move it from `unlinkable` to `acceptedLeakage`.',
		ko: {
			meaning:
				"명세는 {circuit} 단계를 연결되면 안 된다고 했지만 {input} 값이 그 단계에서 고정 태그로 체인에 오름. 같은 {input} 값을 쓴 호출은 같은 태그를 남겨 연결 가능. 연결 공격(A3)은 계획 단계, 이미 찾은 태그만 읽은 결과",
			next: '"One action per member, unlinkable: scoped nullifier" 패턴으로 태그에 범위(회차, 시즌)를 섞음. 연결을 받아들이면 unlinkable에서 acceptedLeakage로 옮김',
		},
	},
	"note-no-hidden": {
		meaning:
			"{circuit} took no hidden input in this run: it uses only public arguments and ledger state, so there was nothing to hide and nothing to attack.",
		next: "Nothing, if the design says this step uses no secret. If it should use one (an owner key, a member secret), check that the circuit reads the witness.",
		ko: {
			meaning:
				"{circuit} 단계는 이번 실행에서 숨긴 입력 없음. 공개 인자와 장부 상태만 사용해 숨길 값도 공격할 값도 없음",
			next: "설계상 비밀을 쓰지 않는 단계면 조치 없음. 비밀(소유자 키, 회원 비밀)을 써야 하는 단계면 회로가 witness를 읽는지 확인",
		},
	},
	"note-setup-follow": {
		meaning:
			"{input} of {circuit} could only be varied together with the setup calls before it, so a leak through a value those calls wrote cannot be seen.",
		next: "Check by hand whether the earlier call writes {input} (or something made from it) to the ledger.",
		ko: {
			meaning:
				"{input} 값은 앞선 준비 호출과 함께 바꿔야만 시험 가능. 준비 호출이 쓴 값을 통한 누출은 확인 불가 ({circuit} 단계)",
			next: "앞선 호출이 {input} 값(또는 그로 만든 값)을 장부에 쓰는지 손으로 확인",
		},
	},
	"note-setup-wrote": {
		meaning:
			"The value that differed in {circuit} equals a value an earlier setup call wrote, so this may be that write read back, or a real leak of {input}.",
		next: "Check by hand which ledger cell holds it. The verdict stands until then.",
		ko: {
			meaning:
				"{circuit} 단계에서 달라진 값이 앞선 준비 호출이 쓴 값과 같음. 다시 읽은 값인지 {input} 값의 실제 누출인지 미구분",
			next: "어느 장부 칸에 있는지 손으로 확인. 그 전까지 판정 유지",
		},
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
		ko: {
			meaning:
				"명세상 {input} 값은 {party}에게 공유되지만 가린 값이나 해시를 체인에 올리는 회로가 없어 대조 기준 없음",
			next: '"Keep what a verifier will re-check" 또는 "Show the verifier only" 패턴 적용',
		},
	},
	"unchecked-spec": {
		meaning:
			"The spec entry {input} is not checked by any attack in this engine (linking, accepted leakage and vouching are planned).",
		next: "Review it by hand with the design check (proof:proof-spec, design-tips Part B) and list it as untested.",
		ko: {
			meaning:
				"명세 항목({input})은 이 엔진의 어떤 공격도 확인하지 않음 (연결, 감수한 누출, 보증은 계획 단계)",
			next: "설계 점검(design-tips Part B)으로 손으로 확인하고 미시험으로 표시",
		},
	},
	"stop-compile": {
		meaning: "{input} changed and does not compile, so it was not tested.",
		next: "Fix the compile error, then let the check run again (or run /proof:attack).",
		ko: {
			meaning: "바뀐 계약({input})이 컴파일되지 않아 미시험",
			next: "컴파일 오류를 고친 뒤 다시 확인(또는 /proof:attack)",
		},
	},
	"stop-engine": {
		meaning: "{input} changed and the engine could not run on it, so it was not tested.",
		next: "Read the engine error. If it says @midnight-ntwrk/compact-runtime is missing, run `npm install @midnight-ntwrk/compact-runtime` in the project.",
		ko: {
			meaning: "바뀐 계약({input})에서 엔진이 실행되지 못해 미시험",
			next: "엔진 오류 확인. @midnight-ntwrk/compact-runtime이 없다는 오류면 프로젝트에서 npm install @midnight-ntwrk/compact-runtime 실행",
		},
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
export function classify(report, { spec } = {}) {
	// The spec object, when the caller already loaded it (a report moved from another machine
	// keeps the engine's old absolute path); otherwise the path the report names.
	const specData = spec ?? readSpec(report.spec);
	const items = [];
	const add = (row, circuit, input, extra = {}) => items.push({ row, circuit, input, ...extra });
	if (report.units && !report.spec) add("no-spec", null, null);
	const allowed = specEntries(specData);
	for (const u of report.units ?? []) {
		if (u.status === "untestable") {
			add(/^base run failed/.test(u.reason ?? "") ? "untestable-circuit" : null, u.circuit, null, {
				reason: u.reason,
			});
			continue;
		}
		if ((u.inputs ?? []).length === 0 && u.circuit !== "<constructor>")
			add("note-no-hidden", u.circuit, null);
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
				if (row === "public-spec")
					add(row, u.circuit, i.input, {
						kind: f.kind,
						where: f.where,
						detail: f.detail,
						says: allowed(u.circuit, i.input),
						saw: `${f.kind} at ${f.where}${f.location ? ` (${f.location})` : ""}: ${f.detail}`,
					});
				else if (row !== undefined)
					add(row, u.circuit, i.input, { kind: f.kind, where: f.where, detail: f.detail });
				if (f.evidence?.setupWrote) add("note-setup-wrote", u.circuit, i.input, { kind: f.kind });
			}
		}
	}
	// Linking clues: an input that goes on chain as a tag, gathered over its circuits.
	const tags = new Map();
	for (const u of report.units ?? [])
		for (const i of u.inputs ?? [])
			if (
				// A tag with assumed entropy was not tried for recovery, but it is still the same
				// on every call with the same value, so it is still a linking clue.
				(i.findings ?? []).some((f) => f.onChain && f.kind === "TAG")
			) {
				const name = i.input.replace(/\..*$/, "");
				if (!tags.has(name)) tags.set(name, []);
				if (!tags.get(name).includes(u.circuit)) tags.get(name).push(u.circuit);
			}
	// Only where the spec says actions must not be linkable: a tag elsewhere (an operator's
	// own key) is expected and stays a plain note-tag.
	const unlinkable = new Set((specData?.unlinkable ?? []).flatMap((u) => u.actions ?? []));
	for (const [input, circuits] of tags) {
		const named = circuits.filter((c) => unlinkable.has(c));
		if (named.length > 0) add("link-clue", named.join(", "), input, { circuits: named });
	}
	for (const v of report.verifierChecks ?? [])
		if (v.status === "missing") add("verifier-missing", null, v.input, { party: v.shareWith });
	for (const s of report.uncheckedSpec ?? []) add("unchecked-spec", null, s);
	return items;
}

/**
 * The spec's own words for an allowed disclosure: a lookup by circuit and input over the
 * `mayReveal` entries of the spec the report names. Empty when the file cannot be read.
 */
function readSpec(path) {
	try {
		return path ? JSON.parse(readFileSync(path, "utf8")) : null;
	} catch {
		return null;
	}
}

function specEntries(spec) {
	return (circuit, input) =>
		(spec?.mayReveal ?? [])
			.filter(
				(m) =>
					(!m.circuit || m.circuit === circuit) &&
					(m.input === input || input.startsWith(`${m.input}.`)),
			)
			.map((m) =>
				[
					m.kind ?? "value",
					m.kind === "fact"
						? `"${m.fact ?? ""}"`
						: m.kind === "path"
							? "which ledger cell or branch it selects (not the value)"
							: "the value itself",
					m.why && `(why: ${m.why})`,
				]
					.filter(Boolean)
					.join(" "),
			)
			.join("; ") || "(no matching mayReveal entry found)";
}

export function fill(text, item) {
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
	const side = item.says ? `\n  Spec says: ${item.says}\n  Engine saw: ${item.saw}` : "";
	return `- [${item.row}] ${where}\n  Means: ${fill(g.meaning, item)}${reason}${side}\n  Next: ${fill(g.next, item)}`;
}

/**
 * Items sorted: no spec first, then failures, untestable, allowed disclosures and notes.
 * `hook` keeps what the Stop hook shows: no spec, failures, linking clues on actions the spec
 * calls unlinkable, untestable and allowed disclosures (the spec's words next to what the engine saw).
 */
export function guideText(report, { hook = false } = {}) {
	const rank = (row) =>
		row === "no-spec"
			? 0
			: row === null || row.startsWith("fail-") || row === "link-clue"
				? 1
				: row.startsWith("untestable")
					? 2
					: row === "public-spec"
						? 3
						: 4;
	const items = classify(report)
		.filter(
			(i) =>
				!hook || i.row === null || /^(no-spec|fail-|link-clue|untestable|public-spec)/.test(i.row),
		)
		.sort((a, b) => rank(a.row) - rank(b.row));
	return items.map(describe).join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const args = process.argv.slice(2);
	const file = args.find((a) => !a.startsWith("--"));
	if (!file) {
		process.stderr.write("usage: next-steps.mjs <report.json> [--json] [--hook]\n");
		process.exit(2);
	}
	const report = JSON.parse(readFileSync(file, "utf8"));
	const items = classify(report);
	if (args.includes("--json")) process.stdout.write(`${JSON.stringify(items, null, 2)}\n`);
	else {
		const text = guideText(report, { hook: args.includes("--hook") });
		if (text) process.stdout.write(`${text}\n`);
	}
	process.exit(items.some((i) => i.row === null) ? 4 : 0);
}
