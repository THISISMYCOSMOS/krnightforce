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

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** The leakage description (docs/design-guide.md chapter 2): what a contract may reveal. */
export interface PrivacySpec {
	/**
	 * The spec format, so a later engine can tell which rules a spec was written for. A
	 * spec without it is read as version 1, the only one so far (`SPEC_VERSION`).
	 */
	version?: number;
	contract?: string;
	/**
	 * `shareWith`: the one party (an insurer, an office) that gets the opening (value +
	 * nonce) off chain and checks it against an on-chain commitment. On the public
	 * ledger the value stays hidden; the engine checks the commitment exists.
	 */
	hidden?: { input: string; range?: string; why?: string; shareWith?: string }[];
	mayReveal?: {
		circuit: string;
		input: string;
		kind: "value" | "fact" | "path";
		fact?: string;
		why?: string;
	}[];
	acceptedLeakage?: string[];
	unlinkable?: { actions: string[]; why?: string }[];
	vouchedBy?: { input: string; by: string; how?: string }[];
}

/** The spec format this engine reads. */
export const SPEC_VERSION = 1;

export interface LoadedSpec {
	path: string;
	spec: PrivacySpec;
	/** The spec's `version`, or `SPEC_VERSION` when it has none (`versionAssumed`). */
	version?: number;
	versionAssumed?: boolean;
	/** Inclusive numeric ranges from `hidden[].range`, by input id. */
	ranges: Map<string, [bigint, bigint]>;
}

export function loadSpec(path: string): LoadedSpec {
	const abs = resolve(path);
	const spec = JSON.parse(readFileSync(abs, "utf8")) as PrivacySpec;
	const versionAssumed = spec.version === undefined;
	const version = versionAssumed ? SPEC_VERSION : spec.version;
	if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
		throw new Error(
			`${abs}: version must be a whole number from 1 (got ${JSON.stringify(spec.version)})`,
		);
	}
	if (version > SPEC_VERSION) {
		throw new Error(
			`${abs}: spec version ${version} is newer than this engine reads (${SPEC_VERSION}); update the proof-kit plugin`,
		);
	}
	for (const m of spec.mayReveal ?? []) {
		if (!["value", "fact", "path"].includes(m.kind)) {
			throw new Error(`${abs}: mayReveal kind must be value, fact or path (got ${m.kind})`);
		}
	}
	const ranges = new Map<string, [bigint, bigint]>();
	for (const h of spec.hidden ?? []) {
		if (h.shareWith !== undefined && (typeof h.shareWith !== "string" || h.shareWith === "")) {
			throw new Error(`${abs}: hidden[].shareWith must be a non-empty string (input ${h.input})`);
		}
		const m = /^\s*(\d+)\s*\.\.\s*(\d+)\s*$/.exec(h.range ?? "");
		if (m) ranges.set(h.input, [BigInt(m[1]), BigInt(m[2])]);
	}
	return { path: abs, spec, version, versionAssumed, ranges };
}

/** `privacy-spec.json` next to the contract source, if there is one. */
export function findSpec(sourceFile: string | null): string | null {
	if (!sourceFile) return null;
	const p = join(dirname(sourceFile), "privacy-spec.json");
	return existsSync(p) ? p : null;
}

/**
 * A `mayReveal` fact the engine can check: one comparison of the input with an integer,
 * `<name> <op> <n>` or `<n> <op> <name>`, or a range `<n> <op> <name> <op> <n>`, with
 * <, <=, >, >=, == (or =), !=. `<name>` is the input without `witness:`/`arg:`, or its
 * last field. Anything else (a sentence, another variable) gives null: the engine cannot
 * check that fact, so the entry allows nothing and is listed as unchecked.
 */
export function parseFact(
	fact: string | undefined,
	input: string,
): ((v: bigint) => boolean) | null {
	if (!fact) return null;
	const label = input.replace(/^(witness|arg):/, "");
	const names = new Set([label, label.split(".").at(-1) as string]);
	const num = String.raw`(-?\d+)`;
	const op = String.raw`(<=|>=|==|!=|<|>|=)`;
	const id = String.raw`([A-Za-z_][\w.]*)`;
	const ops: Record<string, (a: bigint, b: bigint) => boolean> = {
		"<": (a, b) => a < b,
		"<=": (a, b) => a <= b,
		">": (a, b) => a > b,
		">=": (a, b) => a >= b,
		"==": (a, b) => a === b,
		"=": (a, b) => a === b,
		"!=": (a, b) => a !== b,
	};
	const cmp = (a: bigint, o: string, b: bigint): boolean => ops[o](a, b);
	const t = fact.trim();
	let m = new RegExp(String.raw`^${num}\s*${op}\s*${id}\s*${op}\s*${num}$`).exec(t);
	if (m && names.has(m[3])) {
		const [lo, o1, o2, hi] = [BigInt(m[1]), m[2], m[4], BigInt(m[5])];
		return (v) => cmp(lo, o1, v) && cmp(v, o2, hi);
	}
	m = new RegExp(String.raw`^${id}\s*${op}\s*${num}$`).exec(t);
	if (m && names.has(m[1])) {
		const [o, n] = [m[2], BigInt(m[3])];
		return (v) => cmp(v, o, n);
	}
	m = new RegExp(String.raw`^${num}\s*${op}\s*${id}$`).exec(t);
	if (m && names.has(m[3])) {
		const [n, o] = [BigInt(m[1]), m[2]];
		return (v) => cmp(n, o, v);
	}
	return null;
}

/** A sample as the integer a fact compares: a Boolean is 0 or 1 (as Compact casts it). */
function factValue(v: unknown): bigint | null {
	if (typeof v === "bigint") return v;
	if (typeof v === "boolean") return v ? 1n : 0n;
	if (typeof v === "number" && Number.isSafeInteger(v)) return BigInt(v);
	return null;
}

/**
 * Whether a PARTIAL observation reveals no more than a checkable fact: every two
 * sampled values on the same side of the fact gave the same observation. `samples` are
 * the (value, observation) pairs behind the finding. A Boolean counts as 0 or 1. Any other
 * value that is not an integer (bytes, a struct) cannot be checked against the fact, so the
 * fact allows nothing, the same rule as a fact the engine cannot read (`unreadFacts`).
 */
export function factHolds(
	pred: (v: bigint) => boolean,
	samples: { v: unknown; k: string }[],
): boolean {
	const seen = new Map<boolean, string>();
	for (const { v: raw, k } of samples) {
		const v = factValue(raw);
		if (v === null) return false;
		const side = pred(v);
		const prev = seen.get(side);
		if (prev === undefined) seen.set(side, k);
		else if (prev !== k) return false;
	}
	return true;
}

/**
 * Whether `mayReveal` allows this finding. A struct field is covered by its parent input.
 * A `fact` entry allows a PARTIAL finding only when the fact can be checked (`parseFact`),
 * the finding's samples are given, and the observation tells no more than the fact
 * (`factHolds`). A fact the engine cannot read allows nothing (see `unreadFacts`).
 */
export function covers(
	spec: PrivacySpec,
	circuit: string,
	input: string,
	f: { kind: string; where: string },
	samples?: { v: unknown; k: string }[],
): boolean {
	return (spec.mayReveal ?? []).some((m) => {
		if (m.circuit !== circuit) return false;
		if (m.input !== input && !input.startsWith(`${m.input}.`)) return false;
		if (m.kind === "value") return f.kind === "EXPOSED" || f.kind === "RECOVERABLE";
		if (m.kind === "fact") {
			if (f.kind !== "PARTIAL") return false;
			const pred = parseFact(m.fact, input);
			return pred !== null && samples !== undefined && factHolds(pred, samples);
		}
		return f.where === "path";
	});
}

/** Facts in `mayReveal` for this circuit and input that `parseFact` cannot read. */
export function unreadFacts(spec: PrivacySpec, circuit: string, input: string): string[] {
	return (spec.mayReveal ?? [])
		.filter(
			(m) =>
				m.kind === "fact" &&
				m.circuit === circuit &&
				(m.input === input || input.startsWith(`${m.input}.`)) &&
				parseFact(m.fact, input) === null,
		)
		.map((m) => m.fact ?? "");
}
