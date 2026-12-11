#!/usr/bin/env node
// Per-set analysis for S2–S10 (docs/prereg-s2-s10-addendum.md). Reads the sealed runs and, when
// given, the answer key and the results-blind category table. Writes analysis.json and analysis.md.
// Usage: node analyze.mjs --res <result dir> --set <plain set dir> --compiled <compiled base> [--cats <categories.json>]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classify, failureRows, hasWord, inputName, parseHoles } from "./match-holes.mjs";

const args = Object.fromEntries(
	process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith("--") ? [...a, [x.slice(2), all[i + 1]]] : a), []),
);
const RES = args.res;
const SET = args.set;
const CB = args.compiled;
const cats = args.cats && existsSync(args.cats) ? JSON.parse(readFileSync(args.cats, "utf8")) : null;
const FACT_SHAPES = [
	/^(-?\d+)\s*(<=|>=|==|!=|<|>|=)\s*([A-Za-z_][\w.]*)\s*(<=|>=|==|!=|<|>|=)\s*(-?\d+)$/,
	/^([A-Za-z_][\w.]*)\s*(<=|>=|==|!=|<|>|=)\s*(-?\d+)$/,
	/^(-?\d+)\s*(<=|>=|==|!=|<|>|=)\s*([A-Za-z_][\w.]*)$/,
];
function factReadable(fact, input) {
	const label = input.replace(/^(witness|arg):/, "");
	const names = new Set([label, label.split(".").at(-1)]);
	const t = (fact ?? "").trim();
	let m = FACT_SHAPES[0].exec(t);
	if (m) return names.has(m[3]);
	m = FACT_SHAPES[1].exec(t);
	if (m) return names.has(m[1]);
	m = FACT_SHAPES[2].exec(t);
	if (m) return names.has(m[3]);
	return false;
}
const stripMs = (v) =>
	Array.isArray(v)
		? v.map(stripMs)
		: v && typeof v === "object"
			? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "ms").map(([k, x]) => [k, stripMs(x)]))
			: v;
const readJson = (p) => {
	try {
		return JSON.parse(readFileSync(p, "utf8"));
	} catch {
		return null;
	}
};
const times = readFileSync(join(RES, "times.tsv"), "utf8").trim().split("\n").slice(1).map((l) => l.split("\t"));
const compile = Object.fromEntries(
	readFileSync(join(RES, "compile.tsv"), "utf8").trim().split("\n").map((l) => l.split("\t")).map(([p, v, r]) => [`${p}-${v}`, r]),
);

const pairs = readdirSync(SET).filter((p) => existsSync(join(SET, p, "privacy-spec.json"))).sort();
const result = { set: SET.split("/").at(-1), pairs: [] };

function versionInfo(pair, ver, spec) {
	const key = `${pair}-${ver}`;
	const info = { compiled: compile[key] === "ok" };
	if (!info.compiled) return info;
	const runs = [1, 2, 3].map((r) => readJson(join(RES, `r${r}`, `${key}.json`)));
	const exits = [1, 2, 3].map((r) => times.find((t) => t[0] === String(r) && t[1] === pair && t[2] === ver)?.[3]);
	const ms = times.filter((t) => t[1] === pair && t[2] === ver).map((t) => Number(t[4])).filter((x) => !Number.isNaN(x));
	const rep = runs[0];
	info.exit = exits[0];
	info.loaded = rep !== null;
	info.j6 = runs.every((r) => r !== null) && new Set(runs.map((r) => JSON.stringify(stripMs(r)))).size === 1 && new Set(exits).size === 1;
	info.maxMs = Math.max(...ms);
	if (!rep) return info;
	info.summary = rep.summary;
	const units = rep.units ?? [];
	info.units = units.map((u) => ({ circuit: u.circuit, status: u.status, reason: u.reason ?? null, allInputsUntestable: (u.inputs ?? []).length > 0 && u.inputs.every((i) => i.status === "untestable") }));
	const inputs = units.flatMap((u) => (u.inputs ?? []).map((i) => ({ ...i, circuit: u.circuit })));
	// J2·J4: summary counts against the units and against the spec
	const untestableInputs = inputs.filter((i) => i.status === "untestable").length;
	// the engine's own definition (attack.ts untestableCircuit): status untestable, or every input untestable
	const untestableUnits = units.filter((u) => u.status === "untestable" || ((u.inputs ?? []).length > 0 && u.inputs.every((i) => i.status === "untestable"))).length;
	const unreadFacts = (spec.mayReveal ?? []).filter((m) => m.kind === "fact" && !factReadable(m.fact, m.input));
	const expectUnchecked =
		(spec.unlinkable ?? []).length + (spec.acceptedLeakage ?? []).length + (spec.vouchedBy ?? []).length + unreadFacts.length;
	info.j2j4 = {
		ok: rep.summary.untestable === untestableInputs && rep.summary.untestableCircuits === untestableUnits && rep.summary.unchecked === expectUnchecked,
		summary: { untestable: rep.summary.untestable, untestableCircuits: rep.summary.untestableCircuits, unchecked: rep.summary.unchecked },
		expected: { untestable: untestableInputs, untestableCircuits: untestableUnits, unchecked: expectUnchecked },
		unreadFacts: unreadFacts.map((m) => `${m.circuit} ${m.input} "${m.fact}"`),
	};
	info.rows = failureRows(rep);
	info.rawFailures = rep.summary.failures;
	const all = inputs.flatMap((i) => (i.findings ?? []).map((f) => ({ ...f, circuit: i.circuit, input: i.input, type: i.type, entropy: i.entropy })));
	// M1: failures caused by a fact the engine cannot read
	info.unreadFactFailures = all.filter((f) => f.failure && /cannot be checked by this engine/.test(f.detail ?? "")).map((f) => `${f.circuit} ${f.input} ${f.kind} ${f.location}`);
	// M2: PARTIAL allowed by a fact on an input that is not Uint/Field
	info.nonIntFactAllowed = all
		.filter((f) => f.kind === "PARTIAL" && f.disclosure === "spec" && !f.failure && !/^(Uint|Field)/.test(f.type ?? ""))
		.filter((f) => !(spec.mayReveal ?? []).some((m) => m.circuit === f.circuit && m.input === f.input && m.kind === "path" && f.where === "path"))
		.map((f) => `${f.circuit} ${f.input} (${f.type}) ${f.where} ${f.location}`);
	// M3: exposures passed as "already public"
	info.alreadyPublic = all.filter((f) => /already public/.test(f.detail ?? "")).map((f) => `${f.circuit} ${f.input} ${f.location}: ${f.detail.split("; ").at(-1)}`);
	// Codex signals (descriptive only)
	info.assumedEntropy = all.filter((f) => f.kind === "TAG" && f.evidence?.entropyAssumed === true).map((f) => `${f.circuit} ${f.input}`);
	info.tagDirect = all.filter((f) => f.onChain && f.kind === "TAG" && f.derived === "direct").map((f) => `${f.circuit} ${f.input}`);
	const seen = new Set(inputs.map((i) => i.input.split(".")[0]));
	const ci = readJson(join(CB, key, "compiler", "contract-info.json"));
	const exists = (x) => {
		const m = /^(witness|arg):(\w+)/.exec(x);
		if (!m || !ci) return false;
		return m[1] === "witness" ? ci.witnesses.some((w) => w.name === m[2]) : ci.circuits.some((c) => c.arguments.some((a) => a.name === m[2]));
	};
	// Merkle path witnesses are plumbing in the report unless T4 finds something (M3b: no T4 run count in JSON)
	const pathW = new Set((ci?.witnesses ?? []).filter((w) => /MerkleTreePath/.test(w["result type"]?.name ?? "")).map((w) => `witness:${w.name}`));
	info.pathWitnesses = [...pathW].map((w) => `${w}${seen.has(w) ? " (reported)" : " (no T4 finding; run count not in JSON)"}`);
	// C2: a hidden input the compiled contract has, but no unit of the report shows
	info.hiddenNotRead = (spec.hidden ?? []).map((h) => h.input).filter((x) => exists(x) && !seen.has(x) && !pathW.has(x));
	info.secretWithRange = inputs
		.filter((i) => i.entropy === "secret")
		.filter((i) => (spec.hidden ?? []).some((h) => h.input === i.input.split(".")[0] && /^\s*-?\d+\s*\.\.\s*-?\d+\s*$/.test(String(h.range ?? ""))))
		.map((i) => `${i.circuit} ${i.input} (spec range ${(spec.hidden ?? []).find((h) => h.input === i.input.split(".")[0]).range})`);
	info.inputs = inputs.map((i) => ({ circuit: i.circuit, input: i.input, type: i.type, entropy: i.entropy, status: i.status, reason: i.reason ?? null }));
	return info;
}

for (const pair of pairs) {
	const spec = readJson(join(SET, pair, "privacy-spec.json")) ?? {};
	const P = { pair, holed: versionInfo(pair, "holed", spec), fixed: versionInfo(pair, "fixed", spec) };
	const holesPath = join(SET, pair, "HOLES.md");
	if (existsSync(holesPath)) {
		const known = new Set();
		for (const v of ["holed", "fixed"]) {
			const ci = readJson(join(CB, `${pair}-${v}`, "compiler", "contract-info.json"));
			for (const c of ci?.circuits ?? []) known.add(c.name);
		}
		const holes = parseHoles(readFileSync(holesPath, "utf8"), [...known]);
		const pc = cats?.[pair] ?? {};
		const fixedRows = P.fixed.rows ?? [];
		P.rows = (P.holed.rows ?? []).map((r) => ({ ...r, ...classify(r, holes, pc, fixedRows) }));
		const unitStatus = (ver, c) => P[ver].units?.find((u) => u.circuit === c)?.status ?? "absent";
		P.holes = holes.map((h) => {
			const cat = pc[h.id] ?? null;
			const circuits = h.circuits ?? cat?.circuits ?? null;
			const tested = (circuits ?? []).some((c) => unitStatus("holed", c) === "tested");
			const fixedTested = (circuits ?? []).some((c) => unitStatus("fixed", c) === "tested");
			const hits = P.rows.filter((r) => r.cls === "일치" && r.holes.includes(h.id));
			const pending = P.rows.filter((r) => r.cls === "애매" && r.holes.includes(h.id));
			let status;
			if (!cat) status = "분류 없음";
			else if (!cat.expressible) status = "범위 밖";
			else if (!tested) status = "시험 못 함";
			else if (hits.length) status = "찾음";
			else if (pending.length) status = "판정 대기";
			else status = "놓침";
			// inputs of the hole's circuits that the entry names
			const named = (P.holed.inputs ?? []).filter((i) => (circuits ?? []).includes(i.circuit) && hasWord(h.text, inputName(i.input)));
			const sig = [];
			const on = (list) => (list ?? []).filter((s) => (circuits ?? []).some((c) => s.startsWith(`${c} `)) && named.some((i) => s.includes(i.input)));
			if (on(P.holed.assumedEntropy).length) sig.push("C4 이름으로 가정한 엔트로피");
			if (on(P.holed.tagDirect).length) sig.push("C6 해시 없는 변환이 TAG");
			if (on(P.holed.secretWithRange).length) sig.push("C3 명세 range 무시");
			if ((P.holed.hiddenNotRead ?? []).some((x) => hasWord(h.text, inputName(x)))) sig.push("C2 숨김 입력이 기준 실행에서 안 읽힘");
			if (on(P.holed.alreadyPublic).length) sig.push("M3 already public");
			if (on(P.holed.nonIntFactAllowed).length) sig.push("M2 정수 아닌 fact 허용");
			if (named.some((i) => i.status === "untestable")) sig.push("구멍 입력 시험 못 함");
			if ((circuits ?? []).some((c) => P.holed.units?.find((u) => u.circuit === c)?.allInputsUntestable)) sig.push("회로 입력 전부 시험 못 함");
			return {
				id: h.id,
				circuits,
				circuitsFrom: h.circuits ? "HOLES.md" : cat?.circuits ? "분류표(⚑)" : "없음",
				category: cat?.category ?? null,
				expressible: cat?.expressible ?? null,
				flag: cat?.flag ?? false,
				status,
				fixedTested,
				hits: hits.map((r) => `${r.circuit} ${r.input} ${r.family}`),
				pending: pending.map((r) => `${r.circuit} ${r.input} ${r.family}`),
				namedInputs: named.map((i) => `${i.input}(${i.entropy},${i.status})`),
				signals: sig,
			};
		});
	}
	result.pairs.push(P);
}

// set totals
const T = { found: 0, expressible: 0, notExpressible: 0, untestable: 0, pending: 0, missed: 0, uncategorized: 0, holes: 0, fixedRaw: 0, holedRaw: 0, j6: 0, j6n: 0, j2j4: 0, j2j4n: 0, maxMs: 0, rows: { 일치: 0, 불일치: 0, 애매: 0 } };
for (const P of result.pairs) {
	for (const v of ["holed", "fixed"]) {
		const x = P[v];
		if (x.compiled && x.loaded) {
			T.j6n++;
			if (x.j6) T.j6++;
			T.j2j4n++;
			if (x.j2j4?.ok) T.j2j4++;
			T.maxMs = Math.max(T.maxMs, x.maxMs);
		}
	}
	T.holedRaw += P.holed.rawFailures ?? 0;
	T.fixedRaw += P.fixed.rawFailures ?? 0;
	for (const r of P.rows ?? []) T.rows[r.cls]++;
	for (const h of P.holes ?? []) {
		T.holes++;
		if (h.status === "분류 없음") T.uncategorized++;
		else if (h.status === "범위 밖") T.notExpressible++;
		else {
			T.expressible++;
			if (h.status === "시험 못 함") T.untestable++;
			if (h.status === "찾음") T.found++;
			if (h.status === "판정 대기") T.pending++;
			if (h.status === "놓침") T.missed++;
		}
	}
}
result.totals = T;
writeFileSync(join(RES, "analysis.json"), `${JSON.stringify(result, null, 1)}\n`);

// markdown
const md = [`# ${result.set} 분석 (초벌, 문자열 규칙)`, ""];
md.push(
	`찾음 ${T.found} / 표현 가능 ${T.expressible} (판정 대기 ${T.pending}, 놓침 ${T.missed}, 시험 못 함 ${T.untestable}), 표현 불가 ${T.notExpressible}, 분류 없음 ${T.uncategorized}, 구멍 항목 ${T.holes}`,
	`구멍 판 실패(원시) ${T.holedRaw}, 고친 판 실패(원시) ${T.fixedRaw}. 실패 행 초벌: 일치 ${T.rows.일치}, 불일치 ${T.rows.불일치}, 애매 ${T.rows.애매}`,
	`J6 ${T.j6}/${T.j6n}, J2·J4 ${T.j2j4}/${T.j2j4n}, D3 최대 ${T.maxMs} ms`,
	"",
);
for (const P of result.pairs) {
	md.push(`## ${P.pair}`);
	for (const v of ["holed", "fixed"]) {
		const x = P[v];
		if (!x.compiled) {
			md.push(`- ${v}: 컴파일 실패 → 시험 못 함`);
			continue;
		}
		const un = (x.units ?? []).filter((u) => u.status !== "tested").map((u) => `${u.circuit}${u.reason ? ` (${u.reason})` : ""}`);
		md.push(
			`- ${v}: 종료 ${x.exit}, 실패 ${x.rawFailures}, J6 ${x.j6 ? "같음" : "다름"}, 최대 ${x.maxMs} ms, J2·J4 ${x.j2j4?.ok ? "맞음" : `다름 ${JSON.stringify(x.j2j4?.summary)} vs ${JSON.stringify(x.j2j4?.expected)}`}`,
		);
		if (un.length) md.push(`  - 시험 못 한 회로: ${un.join("; ")}`);
		const ui = (x.inputs ?? []).filter((i) => i.status === "untestable").map((i) => `${i.circuit} ${i.input}${i.reason ? ` (${i.reason})` : ""}`);
		if (ui.length) md.push(`  - 시험 못 한 입력: ${ui.join("; ")}`);
		for (const [k, label] of [
			["unreadFactFailures", "M1 못 읽는 fact 실패"],
			["nonIntFactAllowed", "M2 정수 아닌 fact 허용"],
			["alreadyPublic", "M3 already public"],
			["assumedEntropy", "C4 가정 엔트로피"],
			["tagDirect", "C6 TAG direct"],
			["hiddenNotRead", "C2 안 읽힌 숨김 입력"],
			["secretWithRange", "C3 range 있는데 secret"],
			["pathWitnesses", "M3b Merkle 경로 witness"],
		])
			if ((x[k] ?? []).length) md.push(`  - ${label}: ${x[k].join("; ")}`);
		if (v === "fixed")
			for (const r of x.rows ?? []) md.push(`  - 고친 판 실패: ${r.circuit} ${r.input} ${r.kind} ${r.where} [${r.attack}] ${r.locations.join(", ")}`);
	}
	if (P.holes) {
		md.push("", "| 구멍 | 회로 | 범주 | 상태 | 찾은 실패 | 신호 |", "|---|---|---|---|---|---|");
		for (const h of P.holes)
			md.push(
				`| ${h.id}${h.flag ? " ⚑" : ""} | ${(h.circuits ?? ["?"]).join(", ")}${h.circuitsFrom === "HOLES.md" ? "" : ` (${h.circuitsFrom})`} | ${h.category ?? "?"} | ${h.status} | ${h.hits.join("; ") || (h.pending.length ? `애매: ${h.pending.join("; ")}` : "")} | ${h.signals.join("; ")} |`,
			);
		md.push("", "| 구멍 판 실패 | 종류 | 위치 | 초벌 | 구멍 | 이유 |", "|---|---|---|---|---|---|");
		for (const r of P.rows)
			md.push(`| ${r.circuit} ${r.input} | ${r.kind} ${r.where} [${r.attack}] | ${r.locations.join(", ")} | ${r.cls} | ${r.holes.join(", ")} | ${r.reason} |`);
	}
	md.push("");
}
writeFileSync(join(RES, "analysis.md"), `${md.join("\n")}\n`);
console.log(md.slice(0, 5).join("\n"));
