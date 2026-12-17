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
#   pk_engine_cmd <root>
#                       prints the engine bundled with the plugin (engine/proofkit.mjs, run
#                       with node). Returns 1 when node is missing or the project has no
#                       @midnight-ntwrk/compact-runtime, which the engine loads from there.
#   pk_runtime_version <root>
#                       prints the version of the @midnight-ntwrk/compact-runtime that Node
#                       resolves from <root> (its own node_modules or a parent's, as in a
#                       monorepo), or nothing when there is none.
#   pk_toolchain <compiler|compact-runtime>
#                       prints the version compact-toolchain.txt (plugin root) names, the one
#                       the messages ask for, or nothing when the file is missing.
#   pk_runtime_install  prints the install command and why, for the messages.
#   pk_node_missing_notice <root> <hook> <key> <message>
#                       prints {"systemMessage": <message>} unless the marker
#                       .proofkit-cache/node-missing.<hook> already holds <key>, then stores it:
#                       said once per key (the hooks remove the marker once node is back).
#                       Needs no node: the message is fixed text with no quote or backslash.
#   pk_spec_files_key <root>
#                       prints a checksum of every .compact and *privacy-spec.json file the gate
#                       looks at (names and contents), or nothing when there is no spec. Needs
#                       no node (cksum is POSIX).
#   pk_is_midnight_project <root>
#                       returns 0 when <root> looks like Midnight work, so the hooks stay quiet
#                       (exit 0, nothing written) everywhere else. Ported from compact-core's
#                       compact_is_midnight_project (midnight-expert, scripts/hooks/_compact-check.sh,
#                       the gate of PR #307) so both plugins agree on what a Midnight project is,
#                       without needing compact-core installed: a *.compact file within eight
#                       levels, a package.json within five levels naming an @midnight-ntwrk/* or
#                       @midnightntwrk/* package, or a git remote naming "midnight". Proof Kit adds
#                       one case: a *privacy-spec.json within eight levels, which only this plugin
#                       writes, so a plan made before any contract exists still gets its map.
#                       Empty or missing root, /, and the user's home directory are never projects.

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

# The runtime as the engine finds it: Node's resolution from the project (the compiled contract
# sits in the project's .proofkit-cache, so a parent node_modules counts too).
pk_runtime_version() {
	local root="$1"
	[ -n "$root" ] || return 0
	node -e '
const path = require("path");
const fs = require("fs");
try {
	let d = path.dirname(require.resolve("@midnight-ntwrk/compact-runtime", { paths: [process.argv[1]] }));
	while (!fs.existsSync(path.join(d, "package.json")) && path.dirname(d) !== d) d = path.dirname(d);
	process.stdout.write(String(JSON.parse(fs.readFileSync(path.join(d, "package.json"), "utf8")).version ?? "?"));
} catch {}' "$root" 2>/dev/null || true
}

pk_engine_cmd() {
	local root="$1"
	[ -n "$root" ] || return 1
	command -v node >/dev/null 2>&1 || return 1
	[ -e "$PK_PLUGIN_ROOT/engine/proofkit.mjs" ] || return 1
	[ -n "$(pk_runtime_version "$root")" ] || return 1
	printf '%s\n' "$PK_PLUGIN_ROOT/engine/proofkit.mjs"
}

pk_toolchain() {
	sed -n "s/^$1=//p" "$PK_PLUGIN_ROOT/compact-toolchain.txt" 2>/dev/null | head -n 1 || true
}

pk_runtime_install() {
	local rt cc
	rt=$(pk_toolchain compact-runtime)
	cc=$(pk_toolchain compiler)
	if [ -n "$rt" ] && [ -n "$cc" ]; then
		printf 'npm install @midnight-ntwrk/compact-runtime@%s in the project (the runtime Compact compiler %s output needs; a newer one rejects it)' "$rt" "$cc"
	else
		printf 'npm install @midnight-ntwrk/compact-runtime in the project, at the version your Compact compiler output needs'
	fi
}

pk_node_missing_notice() {
	local root="$1" hook="$2" key="$3" msg="$4" cache="$1/.proofkit-cache"
	if [ -f "$cache/node-missing.$hook" ] && [ "$(cat "$cache/node-missing.$hook")" = "$key" ]; then
		return 0
	fi
	mkdir -p "$cache" 2>/dev/null || return 0
	[ -e "$cache/.gitignore" ] || printf '*\n' >"$cache/.gitignore"
	printf '%s\n' "$key" >"$cache/node-missing.$hook"
	printf '{"systemMessage":"%s"}' "$msg"
}

pk_spec_files_key() {
	local root="$1" files
	files=$(cd "$root" && find . -mindepth 1 -maxdepth 8 \
		\( -type d \( -name '.*' -o -name node_modules -o -name target -o -name dist \
		-o -name build -o -name vendor -o -name Library \) -prune \) \
		-o \( -type f \( -name '*.compact' -o -name '*privacy-spec.json' \) -print \) 2>/dev/null | LC_ALL=C sort || true)
	case "$files" in
	*privacy-spec.json*) ;;
	*) return 0 ;;
	esac
	(cd "$root" && printf '%s\n' "$files" | while IFS= read -r f; do cksum "$f"; done) | cksum
}

pk_is_midnight_project() {
	local root="$1" hit user user_home=""
	[ -n "$root" ] && [ -d "$root" ] || return 1
	case "${root%/}" in
	"") return 1 ;;
	esac
	# The home directory comes from the user database, not $HOME (tests point $HOME elsewhere).
	user=$(id -un 2>/dev/null || true)
	if [ -n "$user" ] && command -v getent >/dev/null 2>&1; then
		user_home=$(getent passwd "$user" 2>/dev/null | cut -d: -f6 || true)
	elif [ -n "$user" ] && command -v dscl >/dev/null 2>&1; then
		user_home=$(dscl . -read "/Users/$user" NFSHomeDirectory 2>/dev/null | awk '{print $2}' || true)
	fi
	if [ -n "$user_home" ] && [ "${root%/}" = "${user_home%/}" ]; then
		return 1
	fi

	hit=$(find "$root" -mindepth 1 -maxdepth 8 \
		\( -type d \( -name '.*' -o -name node_modules -o -name target -o -name dist \
		-o -name build -o -name vendor -o -name Library \) -prune \) \
		-o \( -type f \( -name '*.compact' -o -name '*privacy-spec.json' \) -print -quit \) 2>/dev/null || true)
	[ -n "$hit" ] && return 0

	# One grep over all package.json files (no xargs -r: BSD xargs has no -r and runs nothing on
	# empty input; GNU's single grep on no file finds nothing).
	hit=$(find "$root" -mindepth 1 -maxdepth 5 \
		\( -type d \( -name '.*' -o -name node_modules \) -prune \) \
		-o \( -type f -name package.json -print0 \) 2>/dev/null |
		xargs -0 grep -lE '"@midnight-?ntwrk/' 2>/dev/null | head -n 1 || true)
	[ -n "$hit" ] && return 0

	# Ask git, so worktrees and subdirectories count. grep without -q: -q can close the pipe
	# early and fail under pipefail.
	if git -C "$root" config --get-regexp '^remote\..*\.url' 2>/dev/null | grep -i midnight >/dev/null; then
		return 0
	fi
	return 1
}
