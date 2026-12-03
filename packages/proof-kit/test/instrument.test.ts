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

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { attack, loadCompiled } from "../src/index.js";

const pkg = fileURLToPath(new URL("..", import.meta.url));
const cache = join(pkg, ".proofkit-cache", "instrument-test");
const vault = fileURLToPath(new URL("./fixtures/managed/vault", import.meta.url));

afterAll(() => rmSync(cache, { recursive: true, force: true }));

describe("hash logging unavailable (U5)", () => {
	it("reports hash-dependent inputs as untestable when the runtime import is not recognized", async () => {
		rmSync(cache, { recursive: true, force: true });
		mkdirSync(cache, { recursive: true });
		const dir = join(cache, "vault");
		cpSync(vault, dir, { recursive: true });
		const indexJs = join(dir, "contract", "index.js");
		const src = readFileSync(indexJs, "utf8");
		const single = "import * as __compactRuntime from '@midnight-ntwrk/compact-runtime';";
		expect(src).toContain(single);
		// Same import with double quotes: it still resolves, but the engine's pattern no longer matches.
		writeFileSync(
			indexJs,
			src.replace(single, 'import * as __compactRuntime from "@midnight-ntwrk/compact-runtime";'),
		);

		const r = await attack(await loadCompiled(dir));
		const input = (circuit: string, name: string) =>
			r.units.find((u) => u.circuit === circuit)?.inputs.find((i) => i.input === name);
		const reason = "hash logging unavailable: compiled runtime import not recognized";
		// The vote choice is only reached through its hash: nothing else can be tested.
		const vote = input("vote", "witness:vote_choice");
		expect(vote?.status).toBe("untestable");
		expect(vote?.reason).toContain(reason);
		expect(vote?.findings).toEqual([]);
		// The PIN keeps its hash-independent T2 finding, but A2 must not report a clean pass.
		const pin = input("register", "witness:secret_pin");
		expect(pin?.reason).toContain(reason);
		expect(pin?.findings.some((f) => f.attack === "A2")).toBe(false);
		expect(r.summary.untestable).toBeGreaterThan(0);
	}, 120_000);
});
