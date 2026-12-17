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

import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		testTimeout: 60_000,
		// Output is checked in English, the default; tests that cover Korean set PROOFKIT_LANG
		// themselves. An empty value overrides one set in the developer's shell.
		env: { PROOFKIT_LANG: "" },
		hookTimeout: 120_000,
		// On CI, run one test file at a time. The attack and bench files are CPU-bound; run
		// side by side on a small runner they slow each other until one synchronous stretch
		// passes 60 s, and vitest then fails the run with 'Timeout calling "onTaskUpdate"' even
		// though every test passed. One at a time takes about as long in total.
		fileParallelism: !process.env.CI,
		// Files written by export.test.ts are run by that test in a vitest of their own.
		exclude: [...configDefaults.exclude, "**/.proofkit-cache/**"],
	},
});
