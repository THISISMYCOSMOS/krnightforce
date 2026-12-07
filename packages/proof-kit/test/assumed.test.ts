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

import { describe, expect, it } from "vitest";
import type { Finding, InputReport, Report } from "../src/attack.js";
import { formatText } from "../src/format.js";
import { classify } from "../src/map.js";
import { entropyAssumed } from "../src/values.js";

/**
 * A `Bytes` or `Field` input is taken as a high-entropy secret unless its name says
 * otherwise, and recovery is not tried on it. When the name does not say it is a secret
 * either (`plate`, `email`), a tag of it was not attacked: it must not read as proof-only.
 */
const bytes32 = { path: [], type: { kind: "bytes" as const, length: 32 } };

function tag(assumed: boolean): Finding {
	return {
		kind: "TAG",
		where: "value",
		location: "op 1",
		attack: "A1",
		onChain: true,
		failure: false,
		detail: "",
		evidence: assumed ? { entropyAssumed: true } : {},
		derived: "hash",
		disclosure: null,
		criteria: [],
	};
}

function input(findings: Finding[]): InputReport {
	return {
		input: "witness:plate",
		type: "Bytes<32>",
		entropy: "secret",
		status: "tested",
		samples: 8,
		findings,
	};
}

describe("entropy assumed from the name", () => {
	it("is assumed for a Bytes or Field whose name says nothing", () => {
		expect(entropyAssumed(bytes32, "plate")).toBe(true);
		expect(entropyAssumed(bytes32, "email")).toBe(true);
		expect(entropyAssumed({ path: [], type: { kind: "field" } }, "id")).toBe(true);
		expect(entropyAssumed({ path: ["plate"], type: bytes32.type }, "car")).toBe(true);
	});
	it("is not assumed when the name says it is a secret, key, salt or nonce", () => {
		for (const n of ["owner_secret", "pass_secret", "adminKey", "car_nonce", "pin_salt", "sk"])
			expect(entropyAssumed(bytes32, n)).toBe(false);
	});
	it("does not apply to values the engine does try (guessable, enumerable)", () => {
		expect(entropyAssumed(bytes32, "secret_pin")).toBe(false);
		expect(entropyAssumed({ path: [], type: { kind: "uint", max: 65535n } }, "plate")).toBe(false);
	});
});

describe("a tag of an assumed-entropy value in the map and the report", () => {
	it("is gray (not tried) on the map, not proof-only", () => {
		expect(classify(input([tag(true)])).cls).toBe("untested");
		expect(classify(input([tag(false)])).cls).toBe("proof");
	});
	it("stays risk when the input also has a failure", () => {
		const fail: Finding = { ...tag(false), kind: "UNBOUND", attack: "T2", failure: true };
		expect(classify(input([tag(true), fail])).cls).toBe("risk");
	});
	it("is labelled and counted in the text report", () => {
		const r = {
			tool: "proof-kit",
			version: "0.0.1",
			contract: "x",
			source: null,
			compilerVersion: "0.36.0",
			runtimeVersion: "0.21.0",
			options: { budget: 12000, seed: 1, circuits: [] },
			spec: null,
			setup: {
				constructor: "defaults",
				prefixes: {},
				times: {},
				witnesses: [],
				args: {},
				searchRuns: 0,
			},
			units: [
				{ circuit: "register", status: "tested", inputs: [input([tag(true)])], runs: 9, ms: 1 },
			],
			pureCircuits: [],
			verifierChecks: [],
			uncheckedSpec: [],
			summary: {
				failures: 0,
				tested: 1,
				untestable: 0,
				untestableCircuits: 0,
				assumed: 1,
				unchecked: 0,
				verifierMissing: 0,
				runs: 9,
				ms: 1,
			},
		} as Report;
		const text = formatText(r);
		expect(text).toContain("tag (entropy assumed from the name: not tried)");
		expect(text).toContain("1 input(s) with a tag of a value assumed high-entropy from its name");
	});
});
