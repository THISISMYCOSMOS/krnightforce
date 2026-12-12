#!/usr/bin/env node
// Spec name check (addendum M10): compares each pair's privacy-spec.json with the compiled
// contract-info.json of both versions. Records only; nothing is edited.
// Usage: node check-spec.mjs <set-dir with <pair>/privacy-spec.json> <compiled base with <pair>-holed, <pair>-fixed>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [setDir, cBase] = process.argv.slice(2);
const KNOWN_TOP = new Set(["contract", "hidden", "mayReveal", "acceptedLeakage", "unlinkable", "vouchedBy"]);
const KNOWN = {
	hidden: new Set(["input", "range", "why"]),
	mayReveal: new Set(["circuit", "input", "kind", "fact", "why"]),
	unlinkable: new Set(["actions", "why"]),
	vouchedBy: new Set(["input", "by", "how"]),
};
// The grammar the measured engine reads (spec.ts parseFact): `name op n` or `n op name op n`.
const FACT = /^\s*(?:-?\d+\s*(?:<=|>=|==|!=|<|>|=)\s*)?[A-Za-z_][\w.]*\s*(?:<=|>=|==|!=|<|>|=)\s*-?\d+\s*$/;

function typeName(t) {
	if (!t) return "?";
	const n = t["type-name"];
	if (n === "Uint") return `Uint<${t.maxval ?? "?"}>`;
	if (n === "Bytes") return `Bytes<${t.length}>`;
	if (n === "Struct") return `Struct ${t.name}`;
	if (n === "Enum") return `Enum ${t.name}`;
	return n;
}

const out = ["# Spec name check (record only)", ""];
for (const pair of readdirSync(setDir).sort()) {
	const specPath = join(setDir, pair, "privacy-spec.json");
	if (!existsSync(specPath)) continue;
	out.push(`## ${pair}`);
	let spec;
	try {
		spec = JSON.parse(readFileSync(specPath, "utf8"));
	} catch (e) {
		out.push(`- spec does not parse: ${e.message}`, "");
		continue;
	}
	for (const k of Object.keys(spec)) if (!KNOWN_TOP.has(k)) out.push(`- unknown top-level key \`${k}\``);
	for (const [sec, keys] of Object.entries(KNOWN))
		for (const [i, e] of (spec[sec] ?? []).entries())
			if (e && typeof e === "object")
				for (const k of Object.keys(e)) if (!keys.has(k)) out.push(`- unknown key \`${sec}[${i}].${k}\``);
	for (const ver of ["holed", "fixed"]) {
		const infoPath = join(cBase, `${pair}-${ver}`, "compiler", "contract-info.json");
		if (!existsSync(infoPath)) {
			out.push(`- ${ver}: not compiled, not checked`);
			continue;
		}
		const info = JSON.parse(readFileSync(infoPath, "utf8"));
		const circuits = new Map(info.circuits.map((c) => [c.name, c]));
		const witnesses = new Map(info.witnesses.map((w) => [w.name, w]));
		const problems = [];
		const inputOk = (input, circuit) => {
			const m = /^(witness|arg):([A-Za-z_][\w]*)(\..*)?$/.exec(input ?? "");
			if (!m) return `input \`${input}\` is not witness:<name> or arg:<name>`;
			if (m[1] === "witness") return witnesses.has(m[2]) ? null : `no witness \`${m[2]}\``;
			const owners = [...circuits.values()].filter((c) => c.arguments.some((a) => a.name === m[2]));
			if (owners.length === 0) return `no circuit has argument \`${m[2]}\``;
			if (circuit && !owners.some((c) => c.name === circuit)) return `\`${circuit}\` has no argument \`${m[2]}\``;
			return null;
		};
		for (const h of spec.hidden ?? []) {
			const p = inputOk(h.input);
			if (p) problems.push(`hidden ${h.input}: ${p}`);
			if (h.range !== undefined && !/^\s*-?\d+\s*\.\.\s*-?\d+\s*$/.test(String(h.range)))
				problems.push(`hidden ${h.input}: range \`${h.range}\` is not lo..hi`);
		}
		for (const m of spec.mayReveal ?? []) {
			if (m.circuit === "constructor" || m.circuit === "<constructor>") {
				problems.push(`(info) mayReveal ${m.circuit}/${m.input}: constructor arguments are not in contract-info.json, not checked`);
				continue;
			}
			if (!circuits.has(m.circuit)) problems.push(`mayReveal ${m.circuit}/${m.input}: no circuit \`${m.circuit}\``);
			const p = inputOk(m.input, circuits.has(m.circuit) ? m.circuit : undefined);
			if (p) problems.push(`mayReveal ${m.circuit}/${m.input}: ${p}`);
			if (!["value", "fact", "path"].includes(m.kind)) problems.push(`mayReveal ${m.circuit}/${m.input}: kind \`${m.kind}\``);
			if (m.kind === "fact") {
				if (!FACT.test(m.fact ?? "")) problems.push(`mayReveal ${m.circuit}/${m.input}: fact \`${m.fact}\` is not in the engine's grammar (unread fact)`);
				const wm = /^witness:([A-Za-z_]\w*)/.exec(m.input ?? "");
				const am = /^arg:([A-Za-z_]\w*)/.exec(m.input ?? "");
				let t;
				if (wm) t = witnesses.get(wm[1])?.["result type"];
				else if (am) t = circuits.get(m.circuit)?.arguments.find((a) => a.name === am[1])?.type;
				const tn = t?.["type-name"];
				if (tn && tn !== "Uint" && tn !== "Field")
					problems.push(`mayReveal ${m.circuit}/${m.input}: fact on a ${typeName(t)} input (not Uint/Field; addendum M2)`);
			}
		}
		for (const u of spec.unlinkable ?? [])
			for (const a of u.actions ?? []) if (!circuits.has(a)) problems.push(`unlinkable: no circuit \`${a}\``);
		for (const v of spec.vouchedBy ?? []) {
			const p = inputOk(v.input);
			if (p) problems.push(`vouchedBy ${v.input}: ${p}`);
		}
		const hiddenNames = new Set((spec.hidden ?? []).map((h) => h.input));
		const unlisted = [...witnesses.keys()].filter((w) => !hiddenNames.has(`witness:${w}`) && !(spec.mayReveal ?? []).some((m) => m.input === `witness:${w}`));
		out.push(`- ${ver}: ${problems.length} problem(s)${problems.length ? "" : ""}`);
		for (const p of problems) out.push(`  - ${p}`);
		if (unlisted.length) out.push(`  - (info) witnesses in neither hidden nor mayReveal: ${unlisted.join(", ")}`);
	}
	out.push("");
}
console.log(out.join("\n"));
