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
set -euo pipefail

# PostToolUse hook (Write|Edit): the cheap gate in front of redraw-map.mjs.
# Every Write and Edit of the session comes through here, so it does the least it can:
#   1. a plain string test on the hook input, so anything but a *privacy-spec.json write
#      exits at once, without starting node;
#   2. the Midnight project test (pk_is_midnight_project, the same as compact-core's gate),
#      so nothing is drawn or written outside one;
#   3. on a native Windows shell (Git Bash/MSYS2, Cygwin), a one-line WSL notice and exit;
#   4. only then node, with the same input, to redraw the plan map beside the spec.
# Without node, a spec write in a Midnight project gets one notice (once per project) instead.
# Never blocks: every path exits 0.

INPUT=$(cat)
case "$INPUT" in
*privacy-spec.json*) ;;
*) exit 0 ;;
esac

# shellcheck source=SCRIPTDIR/_common.sh
source "$(dirname "$0")/_common.sh"

# Without node the map cannot be drawn. In a Midnight project that is said once (a marker in
# .proofkit-cache), with a fixed message that needs no node to print, instead of a map that
# silently stops following the spec.
if ! command -v node >/dev/null 2>&1; then
	ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
	if pk_is_midnight_project "$ROOT" && ! pk_windows_notice; then
		pk_node_missing_notice "$ROOT" map once "proof-kit: node is not installed, so the plan map beside privacy-spec.json was not redrawn. Install Node.js 22 or later."
	fi
	exit 0
fi

# Node is back: a later node-missing notice is said again.
rm -f "${CLAUDE_PROJECT_DIR:-$PWD}/.proofkit-cache/node-missing.map"

# The written path must itself be a spec (the string above may sit in the file's contents).
# shellcheck disable=SC2016 # the template literal is JavaScript, not shell
FILE=$(printf '%s' "$INPUT" | node -e '
let t = "";
process.stdin.on("data", (d) => (t += d)).on("end", () => {
	let i = {};
	try { i = JSON.parse(t); } catch {}
	const f = i?.tool_input?.file_path;
	process.stdout.write(typeof f === "string" && f.endsWith("privacy-spec.json") ? `${i.cwd ?? ""}\n${f}` : "");
});' 2>/dev/null || true)
[ -n "$FILE" ] || exit 0
CWD=${FILE%%$'\n'*}
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$CWD}"
if ! pk_is_midnight_project "$PROJECT_ROOT"; then
	exit 0
fi
# Native Windows shells are not supported (WSL is): a one-line notice, then nothing.
if pk_windows_notice; then
	exit 0
fi
printf '%s' "$INPUT" | node "$PK_PLUGIN_ROOT/scripts/hooks/redraw-map.mjs" || true
exit 0
