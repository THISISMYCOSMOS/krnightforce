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

import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

/** `proofkit` from source: node with the tsx loader on src/cli.ts. */
export const cliCommand = (): string[] => [
	process.execPath,
	"--import",
	pathToFileURL(createRequire(import.meta.url).resolve("tsx/esm")).href,
	fileURLToPath(new URL("../src/cli.ts", import.meta.url)),
];
