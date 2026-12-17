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
 * Every word the plugin shows the user, in one table: the plan map page (plan-map.mjs), the
 * map hook's notes (hooks/redraw-map.mjs) and the terms the skills tell Claude to use.
 *
 * English is the default. Korean is opt-in: set PROOFKIT_LANG=ko in the environment Claude
 * Code runs in (for example `"env": { "PROOFKIT_LANG": "ko" }` in .claude/settings.json), and
 * the hooks, the scripts and the engine all draw in Korean. Anything else, or nothing, is
 * English. Messages to Claude (hook reasons, run-attack.sh, next-steps.mjs) stay English in
 * both: Claude answers the user in the user's language and names map labels as the map shows
 * them.
 *
 * Templates use {name} for a value and {name|a|b} for a Korean particle chosen by the value's
 * last sound (josa): "a" after a final consonant, "b" after a vowel. The page script gets the
 * `page` part of the table and the same fmt() and josa().
 *
 * The five map colors (hidden, proof only, public, at risk, not tested) are the same words as
 * the engine's table (packages/proof-kit/src/labels.ts); a test keeps the two in step.
 */

/** The language asked for in PROOFKIT_LANG ("ko" or "en"; anything else is "en"). */
export function lang(env = process.env) {
	return String(env.PROOFKIT_LANG ?? "")
		.trim()
		.toLowerCase()
		.startsWith("ko")
		? "ko"
		: "en";
}

/**
 * The particle after a word: the first form after a final consonant, the second after a
 * vowel ("주체가", "방법이"). Digits read as Korean numbers; anything else gets "이(가)".
 */
export function josa(word, withFinal, withoutFinal) {
	const c = String(word ?? "")
		.trim()
		.slice(-1);
	const k = c.charCodeAt(0);
	if (k >= 0xac00 && k <= 0xd7a3) return (k - 0xac00) % 28 ? withFinal : withoutFinal;
	if (/[0-9]/.test(c)) return "013678".includes(c) ? withFinal : withoutFinal;
	return `${withFinal}(${withoutFinal})`;
}

/** Fills a template: {name} with vars.name, {name|a|b} with the particle for vars.name. */
export function fmt(template, vars = {}) {
	return String(template).replace(/\{(\w+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, k, a, b) =>
		a === undefined ? String(vars[k] ?? "") : josa(vars[k], a, b),
	);
}

const en = {
	html: "en",
	title: "Privacy map",
	optionA: "Option A",
	optionB: "Option B",
	places: { device: "On my device only", fact: "Condition only", public: "Public on chain" },
	pathFact: "only the chosen cell or branch is public; the value stays hidden",
	result: {
		stepFailed: "not tested (a step failed to run)",
		gone: "not in the code",
		ledgerPath: "not tested (path values are not attacked directly)",
		notReadRun: "not tested (not read in this run)",
		differs: "differs from the promise",
		notReadAny: "not tested (not read in any run)",
		untested: "not tested",
		noRecovery: "not tested (no recovery tried)",
		unmasked: "masking not confirmed (recorded without a hash)",
		range: "not tested (the spec's range could not be tried)",
		specPublic: "public, as the spec allows",
		codePublic: "made public directly in the code",
		maskedAllowed: "public was allowed, but only a masked value is recorded",
		masked: "only a masked value is recorded",
		sameRecord: "the same value leaves the same record",
		nothing: "nothing recorded on chain",
		noPlace: "no place yet",
		notRun: "not run yet",
	},
	who: {
		place: { device: "private", fact: "condition only", public: "public" },
		notInPromise: "not in the promise",
		untestedWhy:
			"Proof Kit could not check this value by running it. Whether a private value shows on chain is a privacy item of /audit-compact.",
		auditNext: "Review the contract with midnight-expert's /audit-compact.",
		basisPrivacy: "threat-catalog 9, 10, 16, privacy-review",
		unlinkSub: "actions that must not be linked",
		unlinkClues: "Proof Kit: {n} clue(s), no linking test",
		unlinkNone: "Proof Kit: no linking test",
		unlinkWhy:
			"Proof Kit has no linking attack (A3) yet. Code that ties two actions together, such as a reused salt or the same domain for a commitment and a nullifier, is a review item of /audit-compact.",
		basisLink: 'threat-catalog 10, privacy-review "Same domain for commit + nullifier"',
		vouchSub: "who vouches for the value · {by}",
		vouchBound: "Proof Kit: differs from the promise {n}, no vouching test",
		vouchNone: "Proof Kit: no vouching test",
		vouchHow: "How it is vouched for · {how}. ",
		vouchWhy:
			"If the circuit does not check the vouching, a user can put in a false value. A witness value trusted without a check is a review item of /audit-compact. Neither tool checks whether the voucher is honest in the real world.",
		basisVouch: "threat-catalog 2, witness-trust-boundary",
		authName: "Impersonation and permissions",
		authSub: "who may call each step · every contract",
		authWhy:
			"The Proof Kit engine does not check who the caller is. Whether each step has code that checks who may call it is a review item of /audit-compact. Whether that matches the actor written in the spec is not reviewed.",
		authSteps: " On-chain steps: {n} · {list}",
		noActor: "no actor given",
		basisAuth: "threat-catalog 1, 3, 4, 5, 20",
		acceptedSub: "exposure accepted",
		acceptedWhy: "Neither Proof Kit nor midnight-expert reads this sentence of the spec.",
		acceptedNext:
			"Compare it with the run result of each value, so the real exposure is no wider than this sentence.",
		acceptedBasis: "the Proof Kit engine does not read acceptedLeakage",
		proverName: "Proof server",
		proverSub: "where private values are sent · every contract",
		proverWhy:
			"When a proof is made on an external proof server, the private values are sent to that server. Whether they are protected depends on the server's trusted execution environment (TEE). Proof Kit runs only in the local runtime, and midnight-expert's proof-server is setup and API reference material.",
		proverBasis: "plugins/proof-server (setup and API reference)",
		walletName: "Wallet and fee records",
		walletSub: "whether transactions can be linked · every contract",
		walletWhy:
			"Whether fee addresses, unshielded tokens and network metadata link transactions is outside Proof Kit's scope. midnight-expert's midnight-wallet is SDK reference material and test wallet management.",
		walletBasis: "plugins/midnight-wallet (no transaction-linking check)",
	},
	checkMeaning: "Spec sentence · {says} / actual record · {kind}, {detail}",
	noSentence: "(no sentence)",
	types: {
		"own-fact": {
			label: "fact about one's own value",
			needs: "Someone has to vouch that the value is true.",
			need: "someone to vouch for the value",
		},
		membership: {
			label: "group membership",
			needs:
				"Someone has to register the members. The size of the group sets how anonymous a member is.",
			need: "someone to register the members",
		},
		once: {
			label: "once only",
			needs: "Decide what counts as once, and which secret the user keeps.",
			need: "what counts as once and the secret the user keeps",
		},
		total: {
			label: "total",
			needs: "Either each choice is made public, or one tallier is trusted.",
			need: "public choices or a trusted tallier",
		},
		compare: {
			label: "comparison",
			needs:
				"Each participant calls twice and participants who do not reveal are handled, or a host who sees every value is needed.",
			need: "two calls and handling of participants who do not reveal, or a host who sees every value",
		},
		time: {
			label: "time",
			needs: "Decide where the time comes from. The reference time is public.",
			need: "a source for the time",
		},
		"real-world": {
			label: "real-world fact",
			needs: "Someone has to check and vouch for the fact, apart from the proof.",
			need: "someone to check and vouch for the fact",
		},
		cancel: {
			label: "cancellation",
			needs: "A way to void what was already issued is needed.",
			need: "a way to void what was already issued",
		},
	},
	lifecycle: {
		ends: "ends",
		leaves: "leaves",
		loses: "loses it",
		reissue: "reissue",
		changes: "changes",
		rush: "simultaneous calls",
	},
	notAsked: "not asked yet",
	notHandled: "not handled",
	assumed: "assumed",
	none: "none",
	adopterNotAsked: "the adopter was not asked yet",
	adopterNoGain: "the adopter ({who}) gains nothing",
	extras: {
		knows: "What each participant knows: {n} row(s)",
		confirmed: "confirmed",
		knowsUnconfirmed: "not confirmed yet. Say so if anything is wrong.",
		participant: "Participant",
		sees: "Knows",
		not: "Does not know",
		limits: "Limits of this design: {n}",
		latest: "latest",
		after: "(after {after})",
		assumed: "Set by recommendation: {n}",
		reviewNeeded: "check before building",
		decided: "Decided",
		toResolve: "Conflict to resolve",
		leaks: "What is revealed",
		values: "Values involved",
		decision: "Decision",
	},
	plan: {
		offChain: "off chain",
		undecided: "undecided",
		needs: "Needs",
		decision: "Decision",
		lifecycle: "Lifecycle",
		benefit: "Benefit of privacy",
		adopter: " (adopter)",
		conflicts: "Conflicting promises",
		firstStep: "<b>{step}</b> · the {type} sentence needs {need}, besides a circuit.",
		firstConflict: "· decide which of the two promises to keep.",
		firstKnows: "What each participant knows",
		firstAssumed: "Set by recommendation: {n}",
		firstAssumedState: "built before confirmation",
		notConfirmed: "not confirmed yet",
		decideFirst: "Decide first: {n}",
		steps: "Plan sentences: {n}",
		stepsSub: "with lifecycle and benefit of privacy",
		noPlan:
			"No plan sentences yet. Add a story to privacy-spec.json with /proof-kit:spec and it shows here.",
	},
	page: {
		place: {
			none: "no place yet",
			device: "private",
			fact: "condition only",
			public: "public",
			code: "not in the promise",
		},
		leak: {
			"fail-exposed": "the original value stays on chain as it is",
			"fail-recoverable": "the original value can be recovered from the chain record alone",
			"fail-recoverable-direct": "the original value can be recovered from the chain record alone",
			"fail-partial": "part of the value can be recovered from the chain record",
			"fail-partial-hash": "part of the value can be recovered from the chain record",
			"fail-path": "the ledger cell written gives the value away",
			"fail-split-read": "passes with one value checked and another recorded",
			"fail-foreign-path": "passes with someone else's path",
		},
		plain: {
			"fail-exposed": [
				"The plain {v} value stays on chain.",
				"Hide the {v} value behind a commitment and keep the plain value on the user's device only.",
			],
			"fail-recoverable": [
				"What stays on chain is a hash of {v}. The original value is easy to guess, so trying candidates found it.",
				"Commit each value with a fresh random salt, and keep the salt on the user's device only.",
			],
			"fail-recoverable-direct": [
				"The {v} value can be computed straight from the chain record.",
				"Commit the {v} value with a fresh random salt. Do not leave the record it is computed from on chain.",
			],
			"fail-partial": [
				"Part of the {v} value can be inferred from the chain record.",
				"Commit the whole value with a fresh random salt instead of the masking that leaves part of it visible.",
			],
			"fail-partial-hash": [
				"Comparing hashes of candidates reveals part of the {v} value.",
				"Commit the whole value with a fresh random salt instead of the masking that leaves part of it visible.",
			],
			"fail-path": [
				"The cell or branch chosen by {v} shows on chain, so the value can be inferred.",
				"Write to the same cell whatever the value, or hide the cell name behind a commitment.",
			],
			"fail-split-read": [
				"{v} is read separately, so it passes with one value at the check and another in the record.",
				"Read the secret once, and use that value for both the check and the record.",
			],
			"fail-foreign-path": [
				"The proof passes with someone else's {v} path.",
				"Recompute the path's leaf from your own secret and check it against the root of the group.",
			],
		},
		details: "Details",
		engineMeaning: "Engine says",
		engineNext: "Engine's next step",
		evidence: "Evidence",
		meaning: "Meaning",
		next: "Next step",
		basis: "Source",
		exposed: "exposed, unlike the promise",
		differs: "differs from the promise",
		notRun: "not run yet",
		ran: "run results",
		whoLine:
			"Who checks · Proof Kit {state} {pk} · midnight-expert review area {mx} · no checking tool {none}",
		whoHead: "Who checks each promise",
		pkSummary: "Proof Kit {state} {n}",
		pkBad: "differs from the promise {n}",
		pkRuns: "Run {n} time(s) in the local runtime. ",
		pkScope: "Proof generation and chain submission are not run.",
		mxHead: "midnight-expert review area: {n}",
		mxSub:
			"Areas /audit-compact reviews against its threat list when someone runs it. midnight-expert does not read this spec, and whether it ran and what it found are not on this map.",
		noneHead: "No checking tool: {n}",
		noneSub: "Neither Proof Kit nor midnight-expert checks these against the promise.",
		ops: {
			">=": "at least",
			"<=": "at most",
			"!=": "not",
			"==": "equals",
			">": "more than",
			"<": "less than",
		},
		opEq: "{nm} equals {v}",
		op: "{nm} {op} {v}",
		and: " and ",
		or: " or ",
		factMet: "meets the condition",
		conditionChip: "condition only · {facts}",
		nothingOnChain: "nothing stays on chain",
		noActor: "no actor given",
		offChain: "happens off chain",
		looseStep: "no step yet",
		values: "values",
		count: "{n}",
		askMove:
			"I want to change where “{label}” goes. What are the options, and what changes with each?",
		placeDt: "Place",
		shared: "also shared with {who}",
		whyRec: "Why recommended",
		why: "Why",
		howSet: "How it was set",
		byRec: "by recommendation",
		clash: "Conflict",
		resolving: "being resolved",
		spec: "Spec",
		codeOnly: "This value is only in the code.",
		condition: "Condition",
		runResult: "Run result",
		whoChecks: "Who checks",
		mxArea: "midnight-expert review area (/audit-compact)",
		pkPending: "Proof Kit (not run yet)",
		pkRun: "Proof Kit run",
		codeName: "Name in code",
		askMoveDt: "Ask to move it",
		copy: " (copy)",
		factOnlyNext:
			"Do not write “{label}” to the chain; reveal only whether the promised condition ({facts}) holds. Remove the line that writes the value to the ledger.",
		fixAsk: "The chain record revealed “{label}”. ",
		fixFact: "Fix it so it proves only the condition, as promised.",
		fixHide: "Fix it so it stays hidden, as promised.",
		diffTitle: "{label} · differs from the promise",
		actual: "What happened",
		recovered: " · tried {n} candidates and found the value {v}",
		promise: "Promise",
		fixDt: "Ask for a fix",
		copied: "Copied. Paste it into the Claude conversation.",
		added: "added",
		gone: "{n} value(s) left the map",
		changedOne: "Just changed · ",
		changedMany: "Just changed ({n}) · ",
		more: " and {n} more",
		phases: ["Plan", "Places", "Run results"],
		todoNoPlace: "no place yet {n}",
		todoUndecided: "undecided {n}",
		todoLife: "lifecycle answers missing {n}",
		planning: "Planning · ",
		allPlaced: "All {n} values have a place.",
		differValues: "{n} value(s) handled differently from the promise",
		noDiff: "No value differed from the promise in what was tested.",
		clashes: "{n} conflict(s) to resolve. ",
		leadPending:
			"Not run yet. For each step, see the values that stay on your device and those that cross the blue line onto the chain.",
		leadRun:
			"Run {runs} time(s){untested}. For each step, see the values that stayed on your device and those that crossed the blue line onto the chain.",
		leadUntested: " · not tested {n}",
		versions: "Versions",
		board: "Hidden and public at each step",
		privateN: "Private {n}",
		privateSub: "your device and inside the proof",
		publicN: "Public {n}",
		factsN: " · conditions {n}",
		differN: "differs from the promise {n}",
		publicSub: "chain records anyone can see",
		noValues: "no values",
		footOpen: "The {n} light blue value(s) on the line have no place yet.",
		footUntested: "The {n} dimmed value(s) were not tested.",
		footQuiet: "Steps with no private input · ",
		diffsHead: "Results that differ from the promise",
		noSpec: "Judged without a spec",
		linkClues: "Linking clues {n}",
		linkCluesSub:
			"For reference. Using the same value in actions the spec says must not be linked leaves the same record. Whether the two actions can really be linked was not tested.",
		checksHead: "Disclosures the spec allows {n}",
		checksSub: "Compare what the spec allows with what actually stayed on chain.",
		untestedHead: "What was not tested",
		untestedLine:
			"not tested {u} · no recovery tried {a}{unshown} · spec entries the engine did not check {c}",
		unshown: " · masking not confirmed {n}",
		scope:
			"Results cover only what the {runs} run(s) tested. Tested: A1 exposure, A2 recovery, A5 path, T2 split read, T4 another member's path.",
		planScope: "Plan check items (sentence types {n}, lifecycle) are outside what the runs test.",
		openN: "undecided {n}",
		unhandledN: "not handled {n}",
	},
	hook: {
		notRun: "not run yet",
	},
};

const ko = {
	html: "ko",
	title: "프라이버시 지도",
	optionA: "A안",
	optionB: "B안",
	places: { device: "내 기기에만", fact: "조건만 증명", public: "체인에 공개" },
	pathFact: "선택한 칸이나 갈래만 공개되고, 값은 숨겨짐",
	result: {
		stepFailed: "테스트 안 함 (단계 실행 실패)",
		gone: "코드에 없음",
		ledgerPath: "테스트 안 함 (경로 값은 직접 공격하지 않음)",
		notReadRun: "테스트 안 함 (이번 실행에서 안 읽힘)",
		differs: "약속과 다름",
		notReadAny: "테스트 안 함 (어느 실행에서도 안 읽힘)",
		untested: "테스트 안 함",
		noRecovery: "테스트 안 함 (복원 시도 없음)",
		unmasked: "가려졌는지 미확인 (해시 없이 기록됨)",
		range: "테스트 안 함 (명세 범위로 시험 못 함)",
		specPublic: "명세대로 공개",
		codePublic: "코드에서 직접 공개",
		maskedAllowed: "공개가 허용됐고 실제로는 가린 값만 기록됨",
		masked: "가린 값만 기록됨",
		sameRecord: "같은 값은 같은 기록을 남김",
		nothing: "체인에 기록이 남지 않음",
		noPlace: "위치 미정",
		notRun: "실행 전",
	},
	who: {
		place: { device: "비공개", fact: "조건만 증명", public: "공개" },
		notInPromise: "약속에 없음",
		untestedWhy:
			"Proof Kit이 이 값을 실행으로 확인하지 못했습니다. 비공개 값이 체인에 드러나는지는 /audit-compact의 개인정보 검토 항목입니다.",
		auditNext: "midnight-expert의 /audit-compact로 계약을 검토하세요.",
		basisPrivacy: "threat-catalog 9·10·16번, privacy-review",
		unlinkSub: "서로 연결되면 안 되는 동작",
		unlinkClues: "Proof Kit 단서 {n}건, 연결 시험 없음",
		unlinkNone: "Proof Kit 연결 시험 없음",
		unlinkWhy:
			"Proof Kit의 연결 공격(A3)은 아직 없습니다. 솔트 재사용, 커밋과 nullifier의 같은 도메인처럼 두 동작을 잇는 코드는 /audit-compact의 검토 항목입니다.",
		basisLink: 'threat-catalog 10번, privacy-review "Same domain for commit + nullifier"',
		vouchSub: "값을 보증하는 주체 · {by}",
		vouchBound: "Proof Kit 약속과 다름 {n}건, 보증 확인 시험 없음",
		vouchNone: "Proof Kit 보증 확인 시험 없음",
		vouchHow: "보증 방법 · {how}. ",
		vouchWhy:
			"회로가 보증을 확인하지 않으면 사용자가 거짓 값을 넣을 수 있습니다. 확인 없이 믿은 witness 값은 /audit-compact의 검토 항목입니다. 보증 주체가 현실에서 정직한지는 두 도구 모두 확인하지 않습니다.",
		basisVouch: "threat-catalog 2번, witness-trust-boundary",
		authName: "사칭·권한",
		authSub: "호출 권한 확인 · 모든 계약 공통",
		authWhy:
			"Proof Kit 엔진은 호출자의 신원을 확인하지 않습니다. 단계마다 호출 권한을 확인하는 코드가 있는지는 /audit-compact의 검토 항목입니다. 명세에 적은 수행자와 맞는지는 검토하지 않습니다.",
		authSteps: " 체인에서 실행하는 단계 {n}개 · {list}",
		noActor: "수행자 미지정",
		basisAuth: "threat-catalog 1·3·4·5·20번",
		acceptedSub: "감수하기로 한 노출",
		acceptedWhy: "Proof Kit과 midnight-expert 모두 명세의 이 문장을 읽지 않습니다.",
		acceptedNext: "실제 노출이 이 문장보다 넓지 않은지 값별 실행 결과와 비교하세요.",
		acceptedBasis: "Proof Kit 엔진은 acceptedLeakage를 읽지 않음",
		proverName: "증명 서버",
		proverSub: "비공개 값이 전달되는 곳 · 모든 계약 공통",
		proverWhy:
			"외부 증명 서버에서 증명을 만들면 비공개 값이 그 서버로 전달됩니다. 보호 여부는 서버의 신뢰 실행 환경(TEE)에 달려 있습니다. Proof Kit은 로컬 런타임에서만 실행하고, midnight-expert의 proof-server는 설정·API 참고 자료입니다.",
		proverBasis: "plugins/proof-server (설정·API 참고 자료)",
		walletName: "지갑·수수료 기록",
		walletSub: "거래끼리 이어지는지 · 모든 계약 공통",
		walletWhy:
			"수수료 주소, 비차폐 토큰, 네트워크 메타데이터가 거래를 서로 잇는지는 Proof Kit 범위 밖입니다. midnight-expert의 midnight-wallet은 SDK 참고 자료와 시험용 지갑 관리입니다.",
		walletBasis: "plugins/midnight-wallet (거래 연결 검사 없음)",
	},
	checkMeaning: "명세 문장 · {says} / 실제 기록 · {kind}, {detail}",
	noSentence: "(문장 없음)",
	types: {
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
		},
		compare: {
			label: "비교",
			needs:
				"참여자마다 두 번 호출하고 공개하지 않은 참여자를 처리하거나, 전체 값을 볼 수 있는 주최자가 필요합니다.",
			need: "두 번 호출과 미공개 참여자 처리, 또는 전체 값을 보는 주최자",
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
		},
		cancel: {
			label: "취소",
			needs: "이미 발급한 것을 무효로 만들 방법이 필요합니다.",
			need: "이미 발급한 것을 무효로 만들 방법",
		},
	},
	lifecycle: {
		ends: "종료",
		leaves: "탈퇴",
		loses: "분실",
		reissue: "재발급",
		changes: "변경",
		rush: "동시 호출",
	},
	notAsked: "질문 전",
	notHandled: "미처리",
	assumed: "가정",
	none: "없음",
	adopterNotAsked: "도입 주체에게 질문 전",
	adopterNoGain: "도입 주체({who})가 얻는 이점 없음",
	extras: {
		knows: "참여자별로 아는 정보 {n}줄",
		confirmed: "확인 완료",
		knowsUnconfirmed: "확인 전. 틀린 내용이 있으면 알려 주세요.",
		participant: "참여자",
		sees: "아는 정보",
		not: "모르는 정보",
		limits: "이 설계의 한계 {n}개",
		latest: "최근",
		after: "({after} 뒤)",
		assumed: "추천안을 적용한 항목 {n}개",
		reviewNeeded: "구현 전 확인 필요",
		decided: "결정 완료",
		toResolve: "해결할 충돌",
		leaks: "드러나는 정보",
		values: "관련 값",
		decision: "결정",
	},
	plan: {
		offChain: "체인 밖",
		undecided: "미결정",
		needs: "필요한 것",
		decision: "결정",
		lifecycle: "수명 주기",
		benefit: "비공개의 이점",
		adopter: "(도입 주체)",
		conflicts: "약속 충돌",
		firstStep:
			"<b>{step}</b> 단계의 {type} 문장을 구현하려면 회로 하나에 더해 {need}{need|이|가} 필요합니다.",
		firstConflict: "· 두 약속 중 어느 쪽을 지킬지 정해야 합니다.",
		firstKnows: "참여자별로 아는 정보",
		firstAssumed: "추천안을 적용한 항목 {n}개",
		firstAssumedState: "확인 전 구현됨",
		notConfirmed: "확인 전",
		decideFirst: "먼저 정할 것 {n}건",
		steps: "기획 문장 {n}개",
		stepsSub: "수명 주기와 비공개의 이점 포함",
		noPlan:
			"기획 문장이 없습니다. /proof-kit:spec으로 privacy-spec.json에 story를 추가하면 여기에 표시됩니다.",
	},
	page: {
		place: {
			none: "위치 미정",
			device: "비공개",
			fact: "조건만 증명",
			public: "공개",
			code: "약속에 없음",
		},
		leak: {
			"fail-exposed": "원래 값이 체인에 그대로 남음",
			"fail-recoverable": "체인 기록만으로 원래 값을 복원할 수 있음",
			"fail-recoverable-direct": "체인 기록만으로 원래 값을 복원할 수 있음",
			"fail-partial": "체인 기록으로 값의 일부를 복원할 수 있음",
			"fail-partial-hash": "체인 기록으로 값의 일부를 복원할 수 있음",
			"fail-path": "기록한 장부 칸을 보면 값을 추정할 수 있음",
			"fail-split-read": "검사할 때와 기록할 때 서로 다른 값을 넣어도 통과함",
			"fail-foreign-path": "다른 사람의 경로로도 통과함",
		},
		plain: {
			"fail-exposed": [
				"체인에 {v} 값의 평문이 그대로 남습니다.",
				"{v} 값은 커밋으로 가리고, 평문은 사용자 기기에만 보관하세요.",
			],
			"fail-recoverable": [
				"체인에 남은 건 {v} 값의 해시입니다. 원래 값은 추측하기 쉬워 후보를 대입해 찾았습니다.",
				"값마다 새 난수(솔트)를 섞어 커밋하고, 난수는 사용자 기기에만 보관하세요.",
			],
			"fail-recoverable-direct": [
				"체인 기록만으로 {v} 값을 바로 계산할 수 있습니다.",
				"{v} 값은 새 난수(솔트)와 함께 커밋하세요. 계산에 쓰이는 기록은 체인에 남기지 마세요.",
			],
			"fail-partial": [
				"체인 기록을 보면 {v} 값의 일부를 추정할 수 있습니다.",
				"새 난수와 함께 값 전체를 커밋해 일부가 드러나는 마스킹을 대체하세요.",
			],
			"fail-partial-hash": [
				"후보를 대입해 해시를 비교하면 {v} 값의 일부를 추정할 수 있습니다.",
				"새 난수와 함께 값 전체를 커밋해 일부가 드러나는 마스킹을 대체하세요.",
			],
			"fail-path": [
				"{v}에 따라 선택한 칸이나 갈래가 체인에 드러나 값을 추정할 수 있습니다.",
				"값과 관계없이 같은 칸에 기록하거나, 칸 이름을 커밋으로 가리세요.",
			],
			"fail-split-read": [
				"{v} 값을 따로 읽기 때문에 검사할 때와 기록할 때 서로 다른 값을 넣어도 통과합니다.",
				"비밀 값을 한 번 읽고, 검사와 기록에 그 값을 함께 쓰세요.",
			],
			"fail-foreign-path": [
				"다른 사람의 {v} 경로를 써도 증명이 통과합니다.",
				"내 비밀로 경로의 리프를 다시 계산하고, 묶음의 루트와 대조하세요.",
			],
		},
		details: "자세히",
		engineMeaning: "엔진 설명",
		engineNext: "엔진 조치",
		evidence: "판정 근거",
		meaning: "설명",
		next: "다음 행동",
		basis: "근거",
		exposed: "약속과 다르게 노출됨",
		differs: "약속과 다름",
		notRun: "실행 전",
		ran: "실행 결과",
		whoLine:
			"확인 주체 · Proof Kit {state} {pk}건 · midnight-expert 검토 영역 {mx}건 · 확인 도구 없음 {none}건",
		whoHead: "약속별 확인 주체",
		pkSummary: "Proof Kit {state} {n}건",
		pkBad: "약속과 다름 {n}건",
		pkRuns: "로컬 런타임에서 실행 {n}회. ",
		pkScope: "증명 생성과 체인 제출 단계는 실행하지 않습니다.",
		mxHead: "midnight-expert 검토 영역 {n}건",
		mxSub:
			"/audit-compact를 실행하면 위협 목록에 따라 검토하는 영역입니다. midnight-expert는 이 명세를 읽지 않으며, 실행 여부와 결과는 이 지도에 나오지 않습니다.",
		noneHead: "확인 도구 없음 {n}건",
		noneSub: "Proof Kit과 midnight-expert 모두 이 약속과 대조하지 않는 항목입니다.",
		ops: { ">=": "이상", "<=": "이하", "!=": "아님", "==": "같음", ">": "초과", "<": "미만" },
		opEq: "{nm}, {v}{v|과|와} 같음",
		op: "{nm}, {v} {op}",
		and: " 그리고 ",
		or: " 또는 ",
		factMet: "조건을 충족함",
		conditionChip: "조건만 증명 · {facts}",
		nothingOnChain: "체인에 남는 값 없음",
		noActor: "수행자 미지정",
		offChain: "체인 밖에서 진행",
		looseStep: "단계 미지정",
		values: "값",
		count: "{n}개",
		askMove: "「{label}」의 위치를 바꾸고 싶어. 어떤 선택지가 있고, 각각 뭐가 달라지는지 알려 줘.",
		placeDt: "위치",
		shared: "{who}에게도 공유",
		whyRec: "추천 이유",
		why: "이유",
		howSet: "정한 방식",
		byRec: "추천안 적용",
		clash: "충돌",
		resolving: "충돌 해결 중",
		spec: "명세",
		codeOnly: "코드에만 있는 값입니다.",
		condition: "조건",
		runResult: "실행 결과",
		whoChecks: "확인 주체",
		mxArea: "midnight-expert 검토 영역 (/audit-compact)",
		pkPending: "Proof Kit (실행 전)",
		pkRun: "Proof Kit 실행",
		codeName: "코드 이름",
		askMoveDt: "위치 변경 요청",
		copy: " (복사)",
		factOnlyNext:
			"「{label}」 값은 체인에 쓰지 말고, 약속한 조건({facts})이 맞는지만 공개하세요. 값을 장부에 쓰는 줄을 지우면 됩니다.",
		fixAsk: "체인 기록에서 「{label}」 값이 드러났어. ",
		fixFact: "약속대로 조건만 증명하도록 고쳐 줘.",
		fixHide: "약속대로 숨기도록 고쳐 줘.",
		diffTitle: "{label} · 약속과 다름",
		actual: "실제 결과",
		recovered: " · 후보 {n}개를 대입해 원래 값 {v}{v|을|를} 찾음",
		promise: "약속",
		fixDt: "수정 요청",
		copied: "복사했습니다. Claude 대화에 붙여 넣으세요.",
		added: "추가",
		gone: "지도에서 빠진 값 {n}개",
		changedOne: "방금 변경됨 · ",
		changedMany: "방금 {n}개 변경됨 · ",
		more: " 외 {n}개",
		phases: ["기획 문장", "값 배치", "실행 결과"],
		todoNoPlace: "위치 미정 {n}개",
		todoUndecided: "미결정 사항 {n}건",
		todoLife: "수명 주기 답변 없음 {n}건",
		planning: "기획 중 · ",
		allPlaced: "값 {n}개의 위치를 모두 정했습니다.",
		differValues: "약속과 다르게 처리된 값 {n}개",
		noDiff: "테스트한 범위에서 약속과 다른 값이 없었습니다.",
		clashes: "해결할 충돌 {n}건. ",
		leadPending:
			"아직 실행하지 않았습니다. 단계별로 내 기기에 남는 값과 파란 선을 넘어 체인에 남는 값을 볼 수 있습니다.",
		leadRun:
			"실행 {runs}회{untested}. 단계별로 내 기기에 남은 값과 파란 선을 넘어 체인에 남은 값을 볼 수 있습니다.",
		leadUntested: " · 테스트 안 함 {n}건",
		versions: "버전",
		board: "단계마다 숨김과 공개",
		privateN: "비공개 {n}개",
		privateSub: "내 기기와 증명 내부",
		publicN: "공개 {n}개",
		factsN: " · 조건 {n}개",
		differN: "약속과 다름 {n}개",
		publicSub: "누구나 볼 수 있는 체인 기록",
		noValues: "값 없음",
		footOpen: "선 위의 연한 파란색 값 {n}개는 위치가 아직 정해지지 않았습니다.",
		footUntested: "흐리게 표시된 값 {n}개는 테스트하지 않았습니다.",
		footQuiet: "비공개 입력이 없는 단계 · ",
		diffsHead: "약속과 다른 결과",
		noSpec: "명세 없이 판정",
		linkClues: "동작을 연결할 수 있는 단서 {n}건",
		linkCluesSub:
			"참고 항목입니다. 명세에서 서로 연결되면 안 된다고 정한 동작에 같은 값을 쓰면 같은 기록이 남습니다. 실제로 두 동작을 연결할 수 있는지는 테스트하지 않았습니다.",
		checksHead: "명세가 허용한 공개 {n}건",
		checksSub: "명세에서 허용한 내용과 실제로 체인에 남은 기록을 비교해 보세요.",
		untestedHead: "테스트하지 않은 항목",
		untestedLine:
			"테스트 안 함 {u}건 · 복원 시도 없음 {a}건{unshown} · 엔진에서 확인하지 않은 명세 항목 {c}건",
		unshown: " · 가려졌는지 미확인 {n}건",
		scope:
			"결과는 실행 {runs}회의 테스트 범위에만 해당합니다. 테스트 대상은 A1 노출, A2 복원, A5 경로, T2 나눠 읽기, T4 다른 사람의 경로입니다.",
		planScope: "기획 점검 항목(문장 유형 {n}개, 수명 주기)은 실행 테스트 범위 밖입니다.",
		openN: "미결정 {n}건",
		unhandledN: "미처리 {n}건",
	},
	hook: {
		notRun: "실행 전",
	},
};

/** The five map colors, as the engine names them (packages/proof-kit/src/labels.ts). */
export const CLASS_LABELS = {
	en: {
		hidden: "hidden",
		proof: "proof only",
		public: "public",
		risk: "at risk",
		untested: "not tested",
	},
	ko: { hidden: "숨김", proof: "증명만", public: "공개", risk: "위험", untested: "시험 못 함" },
};

export const LABELS = { en, ko };

/** The table for the language asked for now (read on every call, so tests can switch it). */
export function labels(l = lang()) {
	return LABELS[l];
}
