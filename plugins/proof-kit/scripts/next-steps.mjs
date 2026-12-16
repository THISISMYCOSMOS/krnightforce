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

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * One row per kind of result. `{circuit}`, `{input}` and `{party}` are filled in. `ko` is the
 * same row in Korean, for the plan map (plan-map.mjs).
 */
export const GUIDE = {
	"fail-exposed": {
		meaning: "Anyone reading the chain sees {input} of {circuit} as it is.",
		next: 'If it may be public, record it in privacy-spec.json `mayReveal` with the reason (/proof-kit:spec). If not, apply "Hide a value: salted commitment", or "Reveal only a fact" when only a property is needed.',
		ko: {
			meaning: "{circuit} 단계에서 체인에 남긴 {input} 값을 누구나 그대로 읽을 수 있습니다.",
			next: "공개해도 되는 값이면 /proof-kit:spec으로 privacy-spec.json의 mayReveal에 값과 이유를 기록하세요. 값을 숨겨야 하면 “Hide a value: salted commitment”, 조건만 공개하면 되면 “Reveal only a fact” 패턴을 적용하세요.",
		},
	},
	"fail-recoverable": {
		meaning:
			"{input} of {circuit} is behind a hash or commitment, but anyone can find it by trying candidates against what is on chain.",
		next: 'Apply "Hide a value: salted commitment": a fresh nonce per value, kept by the user. Being listed in `mayReveal` does not cover this.',
		ko: {
			meaning:
				"{circuit} 단계에서 {input} 값은 해시나 커밋으로 가려져 있지만, 체인 기록에 후보를 대입해 원래 값을 복원할 수 있습니다.",
			next: "“Hide a value: salted commitment” 패턴을 적용하세요. 값마다 새 nonce를 쓰고 사용자 기기에 보관하세요. mayReveal에 공개 허용을 기록해도 복원은 여전히 가능합니다.",
		},
	},
	"fail-recoverable-direct": {
		meaning:
			"{circuit} puts a value made one-to-one from {input} on chain (not a hash), so anyone can work back to {input}.",
		next: 'If {input} may be public, record it in privacy-spec.json `mayReveal` (`kind: "value"`) with the reason. If not, apply "Hide a value: salted commitment", or "Reveal only a fact" when only a property is needed.',
		ko: {
			meaning:
				"{circuit} 단계는 {input} 값에 역산할 수 있는 일대일 변환을 적용해 체인에 기록합니다. 이 기록을 거꾸로 계산하면 원래 값을 구할 수 있습니다.",
			next: '공개해도 되는 값이면 privacy-spec.json의 mayReveal에 kind: "value"로 이유와 함께 기록하세요. 값을 숨겨야 하면 “Hide a value: salted commitment”, 조건만 공개하면 되면 “Reveal only a fact” 패턴을 적용하세요.',
		},
	},
	"fail-recoverable-assumed": {
		meaning:
			"{input} of {circuit} goes on chain through a hash with no secret mixed in. The engine cannot tell from its name and type whether the value is random, so it put a guessable value (an id, a number) in its place, and trying candidates found it. A real value that can be guessed is found the same way.",
		next: 'If the value can be guessed (an id number, a plate, a date, a name), apply "Hide a value: salted commitment". If it is a random secret, name it as one (secret, key, salt or nonce in the name) and run again.',
		ko: {
			meaning:
				"{circuit} 단계는 {input} 값을 비밀 값 없이 해시해 체인에 기록합니다. 엔진은 이름과 타입만으로는 무작위 값인지 알 수 없어 추측할 수 있는 값(번호, 숫자)을 대신 넣었고, 후보를 대입해 그 값을 찾았습니다. 실제 값도 추측할 수 있으면 같은 방법으로 찾을 수 있습니다.",
			next: "번호, 차량 번호, 날짜, 이름처럼 추측할 수 있는 값이면 “Hide a value: salted commitment” 패턴을 적용하세요. 무작위 비밀 값이면 이름에 secret, key, salt, nonce 중 하나를 넣어 비밀임을 밝히고 다시 실행하세요.",
		},
	},
	"fail-partial": {
		meaning:
			"The chain shows a property of {input} in {circuit}: different values give different public results, though some look the same.",
		next: 'If that property is meant to be public, record it as `kind: "fact"` in `mayReveal`. If not, apply "Reveal only a fact" and disclose only the yes/no the design needs.',
		ko: {
			meaning: "{circuit} 단계의 체인 기록을 보면 {input} 값의 일부 성질을 알 수 있습니다.",
			next: '의도한 공개라면 mayReveal에 kind: "fact"로 기록하세요. 의도하지 않은 공개라면 “Reveal only a fact” 패턴으로 필요한 참·거짓만 공개하세요.',
		},
	},
	"fail-partial-hash": {
		meaning:
			"A hash or commitment of {input} in {circuit} goes on chain, and values that share a property give the same record, so the property can be read from it.",
		next: 'Listing the fact in `mayReveal` does not clear this: a value recovered through a hash fails even when allowed. Apply "Hide a value: salted commitment" (a fresh nonce per value), or "Reveal only a fact" to disclose the yes/no directly instead of through the hash.',
		ko: {
			meaning:
				"{circuit} 단계는 {input} 값의 해시나 커밋을 체인에 기록합니다. 같은 성질을 가진 값이 같은 기록을 남겨 해당 성질을 알아낼 수 있습니다.",
			next: "해시에서 성질을 알아낼 수 있으면 mayReveal에서 공개를 허용해도 실패로 판정합니다. “Hide a value: salted commitment” 패턴으로 값마다 새 nonce를 쓰거나, “Reveal only a fact” 패턴으로 필요한 참·거짓을 직접 공개하세요.",
		},
	},
	"fail-path": {
		meaning:
			"Which ledger cell {circuit} touches, or which steps it runs, depends on {input}, so a watcher learns it.",
		next: 'Apply "Do not choose ledger cells by a hidden value".',
		ko: {
			meaning:
				"{input} 값에 따라 {circuit} 단계가 접근하는 장부 칸이나 실행 경로가 달라집니다. 관찰자는 그 차이로 값을 알아낼 수 있습니다.",
			next: "“Do not choose ledger cells by a hidden value” 패턴을 적용하세요.",
		},
	},
	"fail-split-read": {
		meaning:
			"{circuit} reads {input} more than once, so a user can pass the check with one value and use a different one.",
		next: 'Apply "Read a secret witness once": read it into a local value once, then check and use that value.',
		ko: {
			meaning:
				"{circuit} 단계에서 {input} 값을 두 번 이상 읽습니다. 검사할 때 등록된 값을 넣고 실제로 사용할 때 다른 값을 넣어도 통과합니다.",
			next: "“Read a secret witness once” 패턴을 적용하세요. 한 번 읽은 비밀을 지역 변수에 담고, 검사할 때와 사용할 때 그 변수를 쓰세요.",
		},
	},
	"fail-foreign-path": {
		meaning:
			"{circuit} accepts the Merkle path of another member's leaf, so a caller can act as a member without being one.",
		next: 'Apply "Membership in a group": compute the leaf in the circuit from the caller\'s own secret and check the path against that leaf.',
		ko: {
			meaning:
				"{circuit} 단계가 다른 회원 리프의 Merkle 경로도 받아들입니다. 등록되지 않은 사람도 회원 자격 검사를 통과할 수 있습니다.",
			next: "“Membership in a group” 패턴을 적용하세요. 호출자의 비밀로 회로 안에서 리프를 계산하고, 경로의 리프와 대조하세요.",
		},
	},
	"public-declared": {
		meaning:
			"{circuit} puts {input} (or a fact about it) on chain on purpose (the code discloses it), and no privacy-spec.json says whether that is intended.",
		next: "Write privacy-spec.json with /proof-kit:spec so the engine can tell an intended disclosure from a leak.",
		ko: {
			meaning:
				"{circuit} 단계는 {input} 값이나 그 값에 관한 사실을 코드에서 직접 공개합니다. 공개가 의도된 것인지 판단할 프라이버시 명세가 없습니다.",
			next: "/proof-kit:spec으로 privacy-spec.json을 작성하세요. 엔진이 명세를 기준으로 의도한 공개와 누출을 구분합니다.",
		},
	},
	"public-spec": {
		meaning:
			"{circuit} puts {input} (or a fact about it) on chain, and privacy-spec.json `mayReveal` allows it. The engine does not read the spec's fact sentence, so what the spec says and what the engine saw are shown side by side.",
		next: "Check that the engine saw no more than the spec says. If it shows more (the whole value, or another property), narrow the spec or fix the contract.",
		ko: {
			meaning:
				"{circuit} 단계는 {input} 값이나 그 값에 관한 사실을 공개하며, privacy-spec.json의 mayReveal이 이를 허용합니다. 엔진은 fact 문장의 의미까지 판정하지 않습니다. 사용자가 직접 비교할 수 있도록 명세 문장과 관찰 결과를 나란히 보여 줍니다.",
			next: "실제로 공개된 내용이 명세에서 허용한 범위 안에 있는지 확인하세요. 값 전체나 다른 성질까지 드러나면 명세의 허용 범위를 좁히거나 계약을 수정하세요.",
		},
	},
	"no-spec": {
		meaning:
			"This run used no privacy-spec.json (none was given and none sits next to the contract), so it was judged without your promise: every value the code discloses directly passes as declared.",
		next: "Pass the spec with `--spec <path>` (or put privacy-spec.json next to the contract) and run again.",
		ko: {
			meaning:
				"이번 실행은 명세 파일을 지정하지 않았고 계약 파일 옆에도 privacy-spec.json이 없어, 코드에서 직접 공개한 값을 모두 선언된 공개로 처리했습니다.",
			next: "--spec <경로>로 명세 파일을 지정하거나, 계약 파일 옆에 privacy-spec.json을 두고 다시 실행하세요.",
		},
	},
	"note-spec-version": {
		meaning:
			'privacy-spec.json has no "version" field, so it was read as version 1, the rules of this engine. A later engine may read fields such as unlinkable differently; the version says which rules the user agreed to.',
		next: 'Add "version": 1 at the top of privacy-spec.json after the user confirms the spec still says what they want.',
		ko: {
			meaning:
				"privacy-spec.json에 version 칸이 없어 현재 엔진 규칙(버전 1)으로 읽었습니다. 이후 엔진은 unlinkable 같은 항목을 다르게 판정할 수 있습니다. version은 사용자가 어떤 규칙에 동의했는지 기록합니다.",
			next: '명세 내용이 지금도 맞는지 사용자와 확인한 뒤, privacy-spec.json 맨 위에 "version": 1을 추가하세요.',
		},
	},
	"untestable-circuit": {
		meaning:
			"{circuit} could not be run from the engine's setup, so nothing in it was tested. This is not a pass.",
		next: "Read the error in the reason. Usually the circuit needs an earlier call or a second user. Check its inputs by hand with the design check (proof-kit:proof-spec, design-check.md) and say so in the report.",
		ko: {
			meaning:
				"엔진이 준비 과정에서 {circuit} 단계를 실행하지 못했습니다. 이 단계의 모든 값은 테스트하지 않은 상태입니다.",
			next: "실패 사유에 표시된 오류를 확인하세요. 이 단계에 앞선 호출이나 두 번째 사용자가 필요한 경우가 있습니다. 설계 점검 문서(design-check.md)를 따라 입력을 직접 확인하고 테스트하지 않은 값으로 표시하세요.",
		},
	},
	"untestable-type": {
		meaning:
			"The engine cannot build values of the type of {input} in {circuit}, so it was not varied. This is not a pass.",
		next: "Check this input by hand with the design check (proof-kit:proof-spec, design-check.md) and list it as untested.",
		ko: {
			meaning:
				"엔진이 {input} 값의 타입에 맞는 테스트 값을 만들 수 없어, {circuit} 단계에서 이 값을 바꿔 보는 테스트를 하지 못했습니다.",
			next: "설계 점검 문서(design-check.md)를 따라 직접 확인하고 테스트하지 않은 값으로 표시하세요.",
		},
	},
	"untestable-rejected": {
		meaning:
			"{circuit} rejects every other value of {input}, so the engine could not vary it. A check may bind it, but that was not shown. This is not a pass.",
		next: "Find the check that rejects other values and confirm it ties the input to something the contract or an issuer vouches for (bound by, in circuit-design.md).",
		ko: {
			meaning:
				"{circuit} 단계에서 {input} 자리에 넣은 다른 값이 모두 거절됐습니다. 검사가 입력값을 특정 값에 묶고 있을 수 있지만, 이번 실행으로는 확인하지 못했습니다.",
			next: "다른 값을 거절하는 검사를 찾아보세요. 계약이나 발급자가 보증한 값에 입력값을 묶는지 확인하고, circuit-design.md의 bound by에 기록하세요.",
		},
	},
	"untestable-run-cap": {
		meaning:
			"The run limit for {circuit} was reached before every attack run on {input} happened. This is not a pass.",
		next: "Run /proof-kit:attack again with a larger `--budget` (the run limit is the budget plus 2000).",
		ko: {
			meaning: "{circuit} 단계가 실행 한도에 도달해 {input} 값의 테스트를 끝내지 못했습니다.",
			next: "--budget을 높여 /proof-kit:attack을 다시 실행하세요. 실행 한도는 budget + 2000입니다.",
		},
	},
	"untestable-budget": {
		meaning:
			"{input} of {circuit} looks guessable, but it was not found within the candidates tried. It may still be found with more tries. This is not a pass.",
		next: "Give the value's real range in privacy-spec.json (`range`), or run again with a larger `--budget`.",
		ko: {
			meaning:
				"{circuit} 단계의 {input} 값은 추측할 수 있는 값으로 보이지만, 이번에 시도한 후보에서는 찾지 못했습니다. 후보를 더 시도하면 찾을 수도 있습니다.",
			next: "privacy-spec.json의 range에 실제 값의 범위를 기록하거나, --budget을 높여 다시 실행하세요.",
		},
	},
	"untestable-hash-log": {
		meaning:
			"The engine could not recognize the compiled contract's runtime import, so it could not tell hashes from plain values for {input} in {circuit}. This is not a pass.",
		next: "Compile with the compiler and @midnight-ntwrk/compact-runtime pair listed in the plugin's compact-toolchain.txt, then run again.",
		ko: {
			meaning:
				"엔진이 컴파일된 계약의 런타임 import를 인식하지 못해 {circuit} 단계의 {input} 값이 해시인지 평문인지 구분하지 못했습니다.",
			next: "플러그인의 compact-toolchain.txt에 적힌 컴파일러와 @midnight-ntwrk/compact-runtime 조합으로 다시 컴파일한 뒤 실행하세요.",
		},
	},
	"note-ledger-path": {
		meaning:
			"privacy-spec.json hides {input}, a Merkle path the circuit looks up in the ledger. The engine never attacks the path value itself: it attacks the leaf the path proves, and shows the path only when a run with another member's path (T4) is accepted. So whether the path stays hidden was not tested, and this report cannot tell whether T4 ran. This is not a pass.",
		next: "Check by hand that no circuit puts the path itself on chain (only the root it leads to), and that the circuit compares the path's leaf with the leaf it computes from the caller's secret. List the path as untested.",
		ko: {
			meaning:
				"명세는 {input} 값을 숨기도록 정했습니다. 이 값은 회로가 장부에서 찾아 쓰는 Merkle 경로입니다. 엔진은 경로 값 자체를 공격하지 않고, 경로가 증명하는 리프를 공격합니다. 다른 사람의 경로로 바꾼 실행(T4)이 통과할 때만 경로를 보고하므로, 경로가 숨겨지는지는 테스트하지 않았고 T4가 실행됐는지도 이 결과로는 알 수 없습니다.",
			next: "경로 자체가 체인에 남지 않는지(경로로 계산한 루트만 남는지), 회로가 경로의 리프를 호출자의 비밀로 계산한 리프와 대조하는지 직접 확인하고, 테스트하지 않은 값으로 표시하세요.",
		},
	},
	"untestable-unread": {
		meaning:
			"{input} was not read in any run, so it was not attacked. The engine tries other values of a circuit's inputs to reach a branch that reads a value; none of its runs reached one that reads {input}. This is not a pass.",
		next: "Find where the code reads {input}. If only some branch reads it, check that branch by hand with the design check (proof-kit:proof-spec, design-check.md) and list it as untested. If the code no longer uses it, update privacy-spec.json.",
		ko: {
			meaning:
				"어느 실행에서도 {input} 값을 읽지 않아 테스트하지 않았습니다. 엔진은 회로 입력에 다른 값을 넣어 값을 읽는 분기까지 가 보지만, {input} 값을 읽는 분기에 닿은 실행이 없었습니다.",
			next: "코드에서 {input} 값을 읽는 곳을 찾아보세요. 특정 분기에서만 읽는다면 설계 점검 문서(design-check.md)를 따라 그 분기를 직접 확인하고 테스트하지 않은 값으로 표시하세요. 코드에서 더 이상 쓰지 않는 값이면 privacy-spec.json을 고치세요.",
		},
	},
	"untestable-assumed": {
		meaning:
			"{input} of {circuit} goes on chain one-to-one, and the engine cannot tell from its name and type whether it can be guessed. It tried to put a guessable value in its place, but {circuit} rejected that value, so recovery was not tried. This is not a pass.",
		next: 'If the value can be guessed (an id number, a plate, a date), apply "Hide a value: salted commitment". If it is a random secret, name it as one (secret, key, salt or nonce in the name). Otherwise check it by hand and list it as untested.',
		ko: {
			meaning:
				"{circuit} 단계에서 {input} 값은 일대일로 체인에 기록됩니다. 엔진은 이름과 타입만으로는 추측할 수 있는 값인지 알 수 없어 추측할 수 있는 값을 대신 넣어 보려 했지만, {circuit} 단계가 그 값을 거절해 복원을 시도하지 못했습니다. 통과가 아닙니다.",
			next: "번호, 차량 번호, 날짜처럼 추측할 수 있는 값이면 “Hide a value: salted commitment” 패턴을 적용하세요. 무작위 비밀 값이면 이름에 secret, key, salt, nonce 중 하나를 넣어 밝히세요. 그 밖에는 직접 확인하고 테스트하지 않은 값으로 표시하세요.",
		},
	},
	"untestable-range": {
		meaning:
			"privacy-spec.json gives {input} a range, but the engine took it from its name as a high-entropy secret, so the value it hid in the run lay outside that range and trying the range could not find it. Whether {input} of {circuit} can be recovered from the chain was not shown. This is not a pass.",
		next: 'Keep the value in a `Uint` (the engine tries a `Uint` within its range), or apply "Hide a value: salted commitment". Until then, check by hand whether its hash can be undone by trying the range, and list it as untested.',
		ko: {
			meaning:
				"명세는 {input} 값에 범위를 정했지만, 엔진은 이름을 보고 추측할 수 없는 값으로 가정해 범위 밖의 값을 숨긴 채 실행했습니다. 그래서 범위 안의 후보를 대입해도 찾을 수 없었고, {circuit} 단계에서 이 값을 체인 기록으로 복원할 수 있는지는 확인하지 못했습니다. 통과가 아닙니다.",
			next: "값을 Uint 타입에 담으면 엔진이 범위 안에서 대입합니다. 또는 “Hide a value: salted commitment” 패턴을 적용하세요. 그 전까지는 범위 안의 값을 대입해 해시를 되돌릴 수 있는지 직접 확인하고 테스트하지 않은 값으로 표시하세요.",
		},
	},
	"note-assumed-entropy": {
		meaning:
			"{input} of {circuit} goes on chain as a hash or tag, and the engine assumed from its name and type that it cannot be guessed. Recovery was not tried.",
		next: 'If the value can be guessed (a date, an id number, a plate, a small count), keep it in a `Uint` with a `range` in privacy-spec.json, or apply "Hide a value: salted commitment". Otherwise check it by hand and treat it as untested.',
		ko: {
			meaning:
				"{circuit} 단계에서 {input} 값은 해시나 태그로 체인에 남습니다. 엔진은 이름과 타입만 보고 추측할 수 없는 값으로 가정해 복원을 시도하지 않았습니다.",
			next: "날짜, 번호, 차량 번호, 작은 개수처럼 추측할 수 있는 값이면 Uint 타입에 담아 privacy-spec.json에 range를 기록하거나, “Hide a value: salted commitment” 패턴을 적용하세요. 그렇지 않으면 직접 확인하고 테스트하지 않은 값으로 다루세요.",
		},
	},
	"note-tag-direct": {
		meaning:
			"{input} of {circuit} goes on chain as a value that changes one-to-one with it, but not as the output of a hash or commitment the engine saw. Plain arithmetic (x * 2, x + 1) is worked back and reported as a failure; this value is not that, but the engine did not show that it cannot be worked back either.",
		next: 'If {input} must stay hidden, put it through a hash or commitment ("Hide a value: salted commitment"). If the step uses a one-way function the engine does not count as a hash (a public key made from a secret key), check it by hand and list it as untested.',
		ko: {
			meaning:
				"{circuit} 단계에서 {input} 값은 일대일로 바뀌는 값으로 체인에 남지만, 엔진이 확인한 해시나 커밋의 출력은 아닙니다. 단순 연산(x * 2, x + 1)은 엔진이 거꾸로 계산해 실패로 보고합니다. 이 값은 그런 연산은 아니지만, 거꾸로 계산할 수 없다는 것도 확인하지 못했습니다.",
			next: "값을 숨겨야 하면 “Hide a value: salted commitment” 패턴으로 해시나 커밋을 거쳐 기록하세요. 비밀 키로 만든 공개 키처럼 엔진이 해시로 세지 않는 일방향 함수라면 직접 확인하고 테스트하지 않은 값으로 표시하세요.",
		},
	},
	"note-tag": {
		meaning:
			"{input} of {circuit} goes on chain as a tag that is the same every time for the same value, so two actions with the same value can be linked.",
		next: 'If these actions must not be linkable, apply "One action per member, unlinkable: scoped nullifier". Otherwise nothing.',
		ko: {
			meaning:
				"{circuit} 단계에서 {input} 값이 같으면 체인에 같은 태그가 남습니다. 두 동작에서 같은 값을 썼는지 태그로 알 수 있습니다.",
			next: "두 동작을 연결할 수 없어야 한다면 “One action per member, unlinkable: scoped nullifier” 패턴을 적용하세요. 연결을 허용하는 설계라면 조치가 필요 없는 항목입니다.",
		},
	},
	"link-clue": {
		meaning:
			"privacy-spec.json says {circuit} must not be linkable, but {input} goes on chain there as a fixed tag: calls that use the same {input} leave the same tag, so they can be linked. No attack in this engine checks linking; this only reads the tags already found.",
		next: 'Apply "One action per member, unlinkable: scoped nullifier": mix a scope (round, season) into the tag. If the link is acceptable after all, move it from `unlinkable` to `acceptedLeakage`.',
		ko: {
			meaning:
				"명세에 따르면 {circuit} 단계의 호출은 서로 연결할 수 없어야 합니다. 현재는 같은 {input} 값을 쓴 호출이 체인에 같은 태그를 남겨 연결 단서가 됩니다. 이 결과는 이미 관찰한 태그만 바탕으로 했으며, 이 엔진에는 연결을 시험하는 공격이 없습니다.",
			next: "“One action per member, unlinkable: scoped nullifier” 패턴을 적용해 태그에 회차나 시즌 같은 범위를 포함하세요. 연결을 허용하기로 했다면 unlinkable 항목을 acceptedLeakage로 옮기세요.",
		},
	},
	"note-no-hidden": {
		meaning:
			"{circuit} took no hidden input in this run: it uses only public arguments and ledger state, so there was nothing to hide and nothing to attack.",
		next: "Nothing, if the design says this step uses no secret. If it should use one (an owner key, a member secret), check that the circuit reads the witness.",
		ko: {
			meaning:
				"이번 실행에서 {circuit} 단계는 공개 인자와 장부 상태만 사용했습니다. 테스트할 비공개 입력이 없습니다.",
			next: "소유자 키나 회원 비밀을 써야 하는 단계라면 회로가 witness를 읽는지 확인하세요. 설계상 비공개 입력을 쓰지 않는 단계라면 조치가 필요 없습니다.",
		},
	},
	"note-setup-follow": {
		meaning:
			"{input} of {circuit} could only be varied together with the setup calls before it, so a leak through a value those calls wrote cannot be seen.",
		next: "Check by hand whether the earlier call writes {input} (or something made from it) to the ledger.",
		ko: {
			meaning:
				"{circuit} 단계에서 {input} 값은 앞선 준비 호출과 함께 바꿔야 테스트할 수 있습니다. 준비 호출이 장부에 쓴 값을 통해 정보가 드러나는지는 확인하지 못했습니다.",
			next: "앞선 호출이 {input} 값이나 그 값으로 만든 결과를 장부에 쓰는지 직접 확인하세요.",
		},
	},
	"note-setup-wrote": {
		meaning:
			"The value that differed in {circuit} equals a value an earlier setup call wrote, so this may be that write read back, or a real leak of {input}.",
		next: "Check by hand which ledger cell holds it. The verdict stands until then.",
		ko: {
			meaning:
				"{circuit} 단계에서 달라진 값이 앞선 준비 호출에서 쓴 값과 같습니다. 이전 기록을 다시 읽은 것인지, {input} 값이 실제로 드러난 것인지 이번 실행으로는 구분할 수 없습니다.",
			next: "해당 값이 기록된 장부 칸을 직접 확인하세요. 확인할 때까지 현재 판정을 유지하세요.",
		},
	},
	"note-t2-only": {
		meaning:
			"{circuit} rejects every other whole value of {input}, so only the split-read test ran on it, and it showed the reads are not tied together (the failure above). Exposure and recovery were not tested on this input.",
		next: "Fix the split-read failure first, then run /proof-kit:attack again so the whole-value tests can run.",
		ko: {
			meaning:
				"{circuit} 단계는 {input} 자리에 넣은 다른 값을 모두 거절했습니다. 이번에는 나눠 읽기만 테스트했고, 두 읽기에 서로 다른 값을 써도 통과하는 것을 확인했습니다. 노출과 복원은 테스트하지 않았습니다.",
			next: "나눠 읽기 문제를 먼저 고친 뒤 /proof-kit:attack을 다시 실행해 이 값의 나머지 테스트도 확인하세요.",
		},
	},
	"verifier-missing": {
		meaning:
			"{input} is shared with {party} in the spec, but no circuit puts a masked or hashed value of it on chain, so {party} has nothing to check what it receives against.",
		next: 'Apply "Keep what a verifier will re-check" or "Show the verifier only".',
		ko: {
			meaning:
				"명세는 {input} 값을 {party}에게 공유하도록 정합니다. 가린 값이나 해시를 체인에 기록하는 회로가 없어, 공유한 값과 대조할 기준이 없습니다.",
			next: "“Keep what a verifier will re-check” 또는 “Show the verifier only” 패턴을 적용하세요.",
		},
	},
	"unchecked-spec": {
		meaning:
			"The spec entry {input} is not checked by any attack in this engine (it has no attack for linking, accepted leakage or vouching).",
		next: "Review it by hand with the design check (proof-kit:proof-spec, design-check.md) and list it as untested.",
		ko: {
			meaning:
				"현재 엔진의 테스트 범위에 명세 항목({input})이 포함되지 않습니다. 이 엔진에는 연결, 감수한 노출, 값 보증을 시험하는 공격이 없습니다.",
			next: "설계 점검 문서(design-check.md)를 따라 직접 확인하고 테스트하지 않은 항목으로 표시하세요.",
		},
	},
	"stop-compile": {
		meaning: "{input} changed and does not compile, so it was not tested.",
		next: "Fix the compile error, then let the check run again (or run /proof-kit:attack).",
		ko: {
			meaning: "변경한 계약({input})이 컴파일되지 않아 테스트하지 못했습니다.",
			next: "컴파일 오류를 고친 뒤 다시 확인하거나 /proof-kit:attack을 실행하세요.",
		},
	},
	"stop-engine": {
		meaning: "{input} changed and the engine could not run on it, so it was not tested.",
		next: "Read the engine error. If it says @midnight-ntwrk/compact-runtime is missing, or `Version mismatch: compiled code expects X`, run `npm install @midnight-ntwrk/compact-runtime@X` in the project (X is the runtime that compiler's output needs; the plugin's compact-toolchain.txt lists the tested pair).",
		ko: {
			meaning: "변경한 계약({input})에서 엔진이 실행되지 않아 테스트하지 못했습니다.",
			next: "엔진 오류를 확인하세요. @midnight-ntwrk/compact-runtime이 없거나 `Version mismatch: compiled code expects X`가 나오면 프로젝트에서 npm install @midnight-ntwrk/compact-runtime@X를 실행하세요. X는 그 컴파일러의 결과가 요구하는 런타임이며, 검증된 조합은 플러그인의 compact-toolchain.txt에 있습니다.",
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
	if (/not read in any run/.test(r)) return "untestable-unread";
	if (/guessable stand-in value was rejected/.test(r)) return "untestable-assumed";
	return null;
}

function findingRow(f) {
	if (f.failure) {
		if (f.kind === "UNBOUND") return f.attack === "T2" ? "fail-split-read" : "fail-foreign-path";
		if (f.where === "path") return "fail-path";
		// The kind decides the row; hash provenance only matters when the kind does not say it.
		if (f.kind === "RECOVERABLE" && f.evidence?.guessableStandIn) return "fail-recoverable-assumed";
		if (f.kind === "RECOVERABLE")
			return f.derived === "hash" ? "fail-recoverable" : "fail-recoverable-direct";
		if (f.kind === "PARTIAL") return f.derived === "hash" ? "fail-partial-hash" : "fail-partial";
		if (f.kind === "EXPOSED") return f.derived === "hash" ? "fail-recoverable" : "fail-exposed";
		return null;
	}
	if (!f.onChain) return undefined;
	if (f.disclosure === "spec") return "public-spec";
	if (f.disclosure === "declared") return "public-declared";
	if (f.kind === "TAG")
		return f.evidence?.entropyAssumed && !f.evidence?.guessableStandIn
			? "note-assumed-entropy"
			: "note-tag";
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
	if (report.spec && specData && specData.version === undefined)
		add("note-spec-version", null, null);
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
				// A tag that is not a hash output the engine saw: one-to-one, recovery not tried,
				// and plain arithmetic can be worked back. Not a failure, but not shown hidden.
				if (f.onChain && !f.failure && f.kind === "TAG" && f.derived === "direct")
					add("note-tag-direct", u.circuit, i.input, {
						kind: f.kind,
						where: f.where,
						detail: f.detail,
					});
				if (f.evidence?.setupWrote) add("note-setup-wrote", u.circuit, i.input, { kind: f.kind });
			}
		}
	}
	// Hidden inputs of the spec that no circuit read in this run were never attacked: the engine
	// attacks what one base run reads, so a value read only in another branch is left out.
	// An input the compiled contract does not declare at all is the plan and code drifting
	// apart (the map says "not in the code"), not an untested value.
	// A Merkle path looked up in the ledger is never an input of its own, read or not: the
	// engine attacks the leaf it proves and reports the path only when another member's path
	// (T4) is accepted. The report cannot say whether the path was read or T4 ran, so the path
	// stays untested on the map, with that reason instead of "no circuit read it". The hook
	// shows it as a notice, like an assumed entropy, and does not block every membership
	// contract on it: what can go wrong with a path (another member's path) is what T4 tries.
	const declared = declaredInputs(report);
	const paths = ledgerPathInputs(report);
	for (const h of specData?.hidden ?? []) {
		if (!h?.input) continue;
		if (!unread(report, h.input)) continue;
		if (declared && !declared.has(h.input.replace(/\..*$/, ""))) continue;
		add(
			paths.has(h.input.replace(/\..*$/, "")) ? "note-ledger-path" : "untestable-unread",
			null,
			h.input,
		);
	}
	// A spec range the engine could not use (Codex review C3): it took the value from its name as
	// a high-entropy secret, so the value it hid lay outside the range and trying the range
	// could not find it. A hash of it on chain then reads as not recoverable, which is not a pass.
	for (const u of report.units ?? [])
		for (const i of u.inputs ?? [])
			if (
				i.entropy === "secret" &&
				specRange(specData, i.input) &&
				(i.findings ?? []).some((f) => f.onChain && !f.failure && f.kind === "TAG")
			)
				add("untestable-range", u.circuit, i.input);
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

/** Whether no unit of the report has the input (or a leaf of it). */
/** Whether the spec gives a hidden input (or the witness it belongs to) a numeric range. */
export function specRange(specData, input) {
	const base = input.replace(/\..*$/, "");
	return (specData?.hidden ?? []).some(
		(h) =>
			(h?.input === input || h?.input === base) && /^\s*\d+\s*\.\.\s*\d+\s*$/.test(h.range ?? ""),
	);
}

export function unread(report, input) {
	return !(report.units ?? []).some((u) =>
		(u.inputs ?? []).some((i) => i.input === input || i.input.startsWith(`${input}.`)),
	);
}

/**
 * The inputs the compiled contract declares (`witness:<name>`, `arg:<name>`), read from the
 * build the report names. Null when it cannot be read (a report moved from another machine).
 */
export function declaredInputs(report) {
	try {
		const info = contractInfo(report);
		if (!info) return null;
		return new Set([
			...(info.witnesses ?? []).map((w) => `witness:${w.name}`),
			...(info.circuits ?? []).flatMap((c) => (c.arguments ?? []).map((a) => `arg:${a.name}`)),
		]);
	} catch {
		return null;
	}
}

/** The compiled contract's contract-info.json from the build the report names, or null. */
function contractInfo(report) {
	const file = join(report?.contract ?? "", "compiler", "contract-info.json");
	if (!report?.contract || !existsSync(file)) return null;
	return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * The Merkle path witnesses the engine looks up in the ledger (`witness:<name>`): a witness
 * that takes an argument and returns a MerkleTreePath, the same rule as the engine. Read from
 * the build, or from the setup line the report keeps for each one. Empty when neither says.
 */
export function ledgerPathInputs(report) {
	const out = new Set();
	try {
		for (const w of contractInfo(report)?.witnesses ?? [])
			if (
				w["result type"]?.["type-name"] === "Struct" &&
				w["result type"]?.name === "MerkleTreePath" &&
				(w.arguments ?? []).length >= 1
			)
				out.add(`witness:${w.name}`);
	} catch {}
	for (const line of report?.setup?.witnesses ?? []) {
		const m = /^(\S+) = path of its leaf/.exec(String(line));
		if (m) out.add(`witness:${m[1]}`);
	}
	return out;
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
 * Items sorted: no spec first, then failures, untestable, allowed disclosures and notes; items
 * whose text is the same are printed once, with the count.
 * `hook` keeps what the Stop hook shows: no spec, failures, linking clues on actions the spec
 * calls unlinkable, untestable, a value the spec shares with a verifier that has nothing on
 * chain to check it against (verifier-missing, not tested like an untestable input), allowed
 * disclosures (the spec's words next to what the engine saw), and tags not shown hidden
 * (recovery not tried, or not a hash output): none of these is a pass. A linking clue is read
 * from tags the run found, not from an attack that linked two calls, so the Stop hook says it
 * without blocking on it.
 */
export function guideText(report, { hook = false } = {}) {
	const rank = (row) =>
		row === "no-spec"
			? 0
			: row === null || row.startsWith("fail-") || row === "link-clue"
				? 1
				: row.startsWith("untestable") || row === "verifier-missing"
					? 2
					: row === "public-spec"
						? 3
						: 4;
	const items = classify(report)
		.filter(
			(i) =>
				!hook ||
				i.row === null ||
				/^(no-spec|fail-|link-clue|untestable|verifier-missing|public-spec|note-assumed-entropy|note-tag-direct|note-ledger-path)/.test(
					i.row,
				),
		)
		.sort((a, b) => rank(a.row) - rank(b.row));
	// Two findings that read the same (one input caught at two places in one circuit) are one
	// item with a count, so the same text is never printed twice.
	const count = new Map();
	for (const t of items.map(describe)) count.set(t, (count.get(t) ?? 0) + 1);
	return [...count]
		.map(([t, n]) => (n > 1 ? t.replace(/(\n|$)/, ` (${n} findings)$1`) : t))
		.join("\n");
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
