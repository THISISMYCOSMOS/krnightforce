// First-pass matching of holed-version failures to HOLES.md entries (prereg-s2-s10.md section 5
// as amended by docs/prereg-s2-s10-addendum.md section 5). String rules only; no LLM.
// Exports pure functions; test: node --test match-holes.test.mjs

/** Escape for RegExp. */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-identifier, case-sensitive occurrence of `name` in `text` (rule 4). */
export function hasWord(text, name) {
	if (!name) return false;
	return new RegExp(`(?<![A-Za-z0-9_])${esc(name)}(?![A-Za-z0-9_])`).test(text);
}

const HOLE_HEAD = /^\s*(#{1,6}\s*|[-*]\s+)?(?:\*\*|__)?\s*(?:Hole\s+)?(H\d+)\b/;
const ANY_HEAD = /^\s*(#{1,6})\s/;
const LABEL = /^\s*(?:\|\s*)?(?:[-*]\s*)?(?:#{1,6}\s*)?(?:\*\*|__)?\s*(?:affected\s+)?circuits?(?:\s*\(s\))?\s*(?:\*\*|__)?\s*(?::|—|-|\||$)/i;

function circuitsIn(line, known) {
	return known.filter((c) => hasWord(line, c));
}

/**
 * Split HOLES.md into hole entries. Each entry: { id, text, circuits } where circuits is the
 * list of known circuit names on the entry's circuit field, or null when none could be read.
 * An entry starts at a line beginning with H<n> (heading, bullet or bold) and ends at the next
 * entry or at a heading of the same or higher level (any heading if the entry is not a heading).
 */
export function parseHoles(md, knownCircuits) {
	const lines = md.split(/\r?\n/);
	const known = [...new Set(knownCircuits)];
	const holes = [];
	let cur = null;
	for (const line of lines) {
		const isTableRow = /^\s*\|/.test(line);
		const m = isTableRow ? null : HOLE_HEAD.exec(line);
		if (m && !holes.some((h) => h.id === m[2])) {
			const lvl = m[1] && m[1].trim().startsWith("#") ? m[1].trim().length : 0;
			cur = { id: m[2], lines: [line], lvl };
			holes.push(cur);
			continue;
		}
		const hm = ANY_HEAD.exec(line);
		if (cur && hm && (cur.lvl === 0 || hm[1].length <= cur.lvl)) {
			cur = null;
			continue;
		}
		if (cur) cur.lines.push(line);
	}
	if (holes.length > 0) {
		return holes.map((h) => {
			const text = h.lines.join("\n");
			let circuits = null;
			for (let k = 0; k < h.lines.length && !circuits; k++) {
				if (!LABEL.test(h.lines[k])) continue;
				let c = circuitsIn(h.lines[k], known);
				if (!c.length) {
					const next = h.lines.slice(k + 1).find((x) => x.trim() !== "");
					if (next) c = circuitsIn(next, known);
				}
				if (c.length) circuits = c;
			}
			if (!circuits) {
				const c = circuitsIn(h.lines[0], known);
				if (c.length) circuits = c;
			}
			if (!circuits) {
				const l = h.lines.find((x) => /circuit/i.test(x) && circuitsIn(x, known).length > 0);
				if (l) circuits = circuitsIn(l, known);
			}
			return { id: h.id, text, circuits };
		});
	}
	// Fallback: a markdown table whose rows start with H<n>.
	const rows = lines.filter((l) => /^\s*\|/.test(l));
	const header = rows.find((l) => /circuit/i.test(l) && !/^\s*\|\s*H\d+\s*\|/.test(l));
	const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((s) => s.trim());
	const ci = header ? cells(header).findIndex((c) => /circuit/i.test(c)) : -1;
	const out = [];
	for (const l of rows) {
		const c = cells(l);
		const m = /^(?:\*\*)?(H\d+)(?:\*\*)?$/.exec(c[0] ?? "");
		if (!m || out.some((h) => h.id === m[1])) continue;
		const field = ci >= 0 ? (c[ci] ?? "") : "";
		const cs = circuitsIn(field, known);
		out.push({ id: m[1], text: l, circuits: cs.length ? cs : null });
	}
	return out;
}

/** Failure family as a hole category (addendum 5, rule 1 table). */
export function family(f) {
	if (f.kind === "UNBOUND") return f.attack; // T2 or T4
	if (f.where === "path") return "A5";
	if (f.kind === "EXPOSED") return "A1";
	if (f.kind === "RECOVERABLE") return "A2";
	if (f.kind === "PARTIAL") return f.derived === "hash" ? "A2" : "A1";
	return "?";
}

/** Which failure families correspond to a hole category (rule 1). */
export const CORRESPONDS = {
	A1: ["A1", "A2", "A5"],
	A2: ["A2"],
	A5: ["A5"],
	T2: ["T2"],
	T4: ["T4"],
};

/** Group failing findings into rows (circuit, input, kind, where, attack). */
export function failureRows(report) {
	const rows = new Map();
	for (const u of report?.units ?? []) {
		for (const i of u.inputs ?? []) {
			for (const f of i.findings ?? []) {
				if (!f.failure) continue;
				const fam = family(f);
				const key = [u.circuit, i.input, f.kind, f.where, f.attack].join("|");
				if (!rows.has(key))
					rows.set(key, {
						circuit: u.circuit,
						input: i.input,
						type: i.type,
						kind: f.kind,
						where: f.where,
						attack: f.attack,
						family: fam,
						derived: f.derived,
						locations: [],
						details: [],
					});
				const r = rows.get(key);
				r.locations.push(f.location);
				if (!r.details.includes(f.detail)) r.details.push(f.detail);
			}
		}
	}
	return [...rows.values()];
}

const sameRow = (a, b) =>
	a.circuit === b.circuit && a.input === b.input && a.kind === b.kind && a.where === b.where && a.attack === b.attack;

export function inputName(input) {
	return input.replace(/^(witness|arg):/, "").split(".")[0];
}

/**
 * Classify one holed-version failure row.
 * holes: parseHoles output; categories: { H1: { category: "A1".."T4"|"X", expressible: bool } }
 * fixedRows: failureRows of the fixed version.
 * Returns { cls: "일치"|"불일치"|"애매", holes: [ids], reason }.
 */
export function classify(row, holes, categories, fixedRows) {
	if (holes.length === 0) return { cls: "애매", holes: [], reason: "HOLES.md could not be split into entries (rule 5)" };
	const unparsed = holes.filter((h) => h.circuits === null).map((h) => h.id);
	const onCircuit = holes.filter((h) => h.circuits?.includes(row.circuit));
	if (onCircuit.length === 0) {
		if (unparsed.length > 0)
			return { cls: "애매", holes: unparsed, reason: `no entry names ${row.circuit}; circuit field unreadable for ${unparsed.join(", ")} (rule 5)` };
		return { cls: "불일치", holes: [], reason: `no entry's circuit field names ${row.circuit}` };
	}
	const name = inputName(row.input);
	const named = onCircuit.filter((h) => hasWord(h.text, name) || hasWord(h.text, row.input.replace(/^(witness|arg):/, "")));
	if (named.length === 0)
		return { cls: "애매", holes: onCircuit.map((h) => h.id), reason: `entries on ${row.circuit} do not name ${name}` };
	if (named.length > 1)
		return { cls: "애매", holes: named.map((h) => h.id), reason: `matches ${named.length} entries (rule 3)` };
	const h = named[0];
	if (fixedRows.some((r) => sameRow(r, row)))
		return { cls: "애매", holes: [h.id], reason: "the same failure is also in the fixed version (rule 2)" };
	const cat = categories?.[h.id];
	if (!cat) return { cls: "애매", holes: [h.id], reason: `no category for ${h.id}` };
	if (!cat.expressible)
		return { cls: "애매", holes: [h.id], reason: `${h.id} is classified not expressible (${cat.category}) (rule 1)` };
	if (!(CORRESPONDS[cat.category] ?? []).includes(row.family))
		return { cls: "애매", holes: [h.id], reason: `failure family ${row.family} does not correspond to ${h.id} category ${cat.category} (rule 1)` };
	return { cls: "일치", holes: [h.id], reason: `${row.circuit}, ${name}, ${row.family} ~ ${cat.category}` };
}
