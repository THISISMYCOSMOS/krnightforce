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

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The plugin runs the bundled engine, plugins/proof-kit/engine/proofkit.mjs, with node.
 * It must match the sources, and it must run.
 */
const root = new URL("../../../plugins/proof-kit/", import.meta.url);
const fixture = fileURLToPath(new URL("./fixtures/managed/examples/member-holed", import.meta.url));

describe("bundled plugin engine", () => {
	it("is up to date with src (npm run bundle)", async () => {
		// @ts-expect-error: plain .mjs script without types
		const { bundle } = await import("../scripts/bundle-plugin.mjs");
		const committed = readFileSync(new URL("engine/proofkit.mjs", root), "utf8");
		expect(committed === (await bundle()), "run npm run bundle").toBe(true);
	});

	it("runs an attack", () => {
		const r = spawnSync(
			process.execPath,
			[fileURLToPath(new URL("engine/proofkit.mjs", root)), "attack", fixture, "--json"],
			{
				encoding: "utf8",
			},
		);
		expect(r.status, r.stderr).toBe(1);
		expect(JSON.parse(r.stdout).summary.failures).toBe(1);
	}, 120_000);
});
