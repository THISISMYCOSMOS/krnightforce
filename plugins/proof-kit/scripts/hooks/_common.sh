#!/usr/bin/env bash
# This file is part of krnightforce.
# Copyright (C) 2026 krnightforce contributors
# SPDX-License-Identifier: Apache-2.0
# Licensed under the Apache License, Version 2.0 (the "License");
# You may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#	https://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

# Sourced helper for proof-kit hooks.
#   pk_windows_notice   prints a WSL notice and returns 0 on native Windows shells.
#   pk_engine_cmd       prints the engine bundled with the plugin (engine/proofkit.mjs, run
#                       with node). Returns 1 when node is missing or the project has no
#                       @midnight-ntwrk/compact-runtime, which the engine loads from there.
#   pk_engine_available returns 0 when pk_engine_cmd finds the engine.

pk_windows_notice() {
	case "$(uname -s 2>/dev/null)" in
	MINGW* | MSYS* | CYGWIN*)
		echo "proof-kit: native Windows is not supported; run Claude Code inside WSL." >&2
		return 0
		;;
	esac
	return 1
}

PK_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"

pk_engine_cmd() {
	local root="$1"
	[ -n "$root" ] || return 1
	command -v node >/dev/null 2>&1 || return 1
	[ -e "$PK_PLUGIN_ROOT/engine/proofkit.mjs" ] || return 1
	[ -d "$root/node_modules/@midnight-ntwrk/compact-runtime" ] || return 1
	printf '%s\n' "$PK_PLUGIN_ROOT/engine/proofkit.mjs"
}

pk_engine_available() {
	pk_engine_cmd "$1" >/dev/null
}
