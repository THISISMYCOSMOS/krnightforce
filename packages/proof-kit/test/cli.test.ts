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
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cliCommand } from "./cli-command.js";

const example = (name: string) =>
	fileURLToPath(new URL(`./fixtures/managed/examples/${name}`, import.meta.url));

function attackExit(name: string): number | null {
	const [cmd, ...args] = cliCommand();
	return spawnSync(cmd, [...args, "attack", example(name), "--no-spec", "--json"], {
		encoding: "utf8",
	}).status;
}

describe("attack exit code", () => {
	it("is 1 when a failure is found", () => {
		expect(attackExit("member-holed")).toBe(1);
	});

	it("is 0 with no failures and nothing untestable", () => {
		expect(attackExit("member-fixed")).toBe(0);
	});

	it("is 3 with no failures but an untestable input, so a skipped check is never a pass", () => {
		expect(attackExit("issuer-fixed")).toBe(3);
	});
});
