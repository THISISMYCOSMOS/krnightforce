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

# Stop hook: attack every changed .compact file and block the stop when one has a
# failure, an untestable input (exit 3), or does not compile, since an unchecked
# contract must not read as a pass.
#
# Changed means: modified or untracked in git (outside git, newer than the last run).
# Each file content is attacked once: its hash goes to .proofkit-cache/stop-gate/checked,
# so the same result never blocks twice and a reattempt (stop_hook_active) is never
# blocked. Exits 0 without blocking on native Windows shells or when the project has no
# @midnight-ntwrk/compact-runtime (not a Midnight project), which the bundled engine needs.

# shellcheck source=SCRIPTDIR/_common.sh
source "$(dirname "$0")/_common.sh"

INPUT=$(cat)
if pk_windows_notice; then
	exit 0
fi
command -v node >/dev/null 2>&1 || exit 0

# Read one top-level field of the hook input (no jq needed; node is required anyway).
input_field() {
	printf '%s' "$INPUT" | node -e '
let t = "";
process.stdin.on("data", (d) => (t += d)).on("end", () => {
	let v;
	try { v = JSON.parse(t)[process.argv[1]]; } catch {}
	process.stdout.write(v == null ? "" : String(v));
});' "$1"
}

STOP_HOOK_ACTIVE=$(input_field stop_hook_active)
CWD=$(input_field cwd)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$CWD}"

# Never block a reattempt.
if [ "$STOP_HOOK_ACTIVE" = "true" ]; then
	exit 0
fi
ENGINE=$(pk_engine_cmd "$PROJECT_ROOT") || exit 0
cd "$PROJECT_ROOT"

STATE=.proofkit-cache/stop-gate
mkdir -p "$STATE/build"
touch "$STATE/checked"

# Changed .compact files, one per line, relative to the project root.
changed_contracts() {
	if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
		local entry status path
		while IFS= read -r -d '' entry; do
			status=${entry:0:2}
			path=${entry:3}
			# A rename or copy is followed by its old path, which is skipped.
			case "$status" in
			R* | C*) IFS= read -r -d '' _ || true ;;
			esac
			case "$status" in
			*D*) continue ;;
			esac
			printf '%s\n' "$path"
		done < <(git status --porcelain -z --untracked-files=all -- '*.compact')
	elif [ -e "$STATE/last-run" ]; then
		find . \( -path ./node_modules -o -path ./.proofkit-cache \) -prune -o \
			-name '*.compact' -type f -newer "$STATE/last-run" -print | sed 's|^\./||'
	else
		find . \( -path ./node_modules -o -path ./.proofkit-cache \) -prune -o \
			-name '*.compact' -type f -print | sed 's|^\./||'
	fi
}

compile() {
	local src="$1" out="$2"
	mkdir -p "$out"
	if [ -n "${COMPACTC:-}" ]; then
		"$COMPACTC" --skip-zk "$src" "$out"
	elif command -v compactc >/dev/null 2>&1; then
		compactc --skip-zk "$src" "$out"
	elif command -v compact >/dev/null 2>&1; then
		compact compile --skip-zk "$src" "$out"
	else
		echo "no Compact compiler found (set COMPACTC, or put compactc or compact on PATH)"
		return 1
	fi
}

PROBLEMS=""
CONTRACTS=$(changed_contracts)
# Without git, last-run marks what was checked; it moves only once every file was, so a
# run cut short leaves the remaining files changed for the next stop.
touch "$STATE/run-start"
while IFS= read -r f; do
	[ -n "$f" ] || continue
	hash=$(node -e 'process.stdout.write(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"))' "$f")
	if grep -qxF "$hash $f" "$STATE/checked"; then
		continue
	fi
	# Recorded only once the check has finished, so a run cut short (hook timeout) is
	# checked again at the next stop instead of passing from then on.
	out="$STATE/build/$(printf '%s' "${f%.compact}" | tr '/ ' '__')"
	rm -rf "$out"
	if ! compile "$f" "$out" >/dev/null 2>"$STATE/compile.err"; then
		PROBLEMS+="- $f: does not compile, so it was not tested ($(head -n 1 "$STATE/compile.err"))"$'\n'
		PROBLEMS+="  Next: fix the compile error, then let the check run again (or run /proof:attack)."$'\n'
		printf '%s %s\n' "$hash" "$f" >>"$STATE/checked"
		continue
	fi
	set +e
	node "$ENGINE" attack "$out" --source "$f" --json --out "$STATE/report.json" 2>"$STATE/attack.err"
	code=$?
	set -e
	case "$code" in
	0) ;;
	1 | 3)
		# shellcheck disable=SC2016 # the template literal is JavaScript, not shell
		counts=$(node -e '
const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).summary;
process.stdout.write(`${s.failures} failure(s), ${s.untestable} untestable input(s)`);' "$STATE/report.json")
		guide=$(node "$PK_PLUGIN_ROOT/scripts/next-steps.mjs" "$STATE/report.json" --failures-only || true)
		PROBLEMS+="- $f: $counts"$'\n'
		[ -z "$guide" ] || PROBLEMS+="$(printf '%s\n' "$guide" | sed 's/^/  /')"$'\n'
		;;
	*)
		PROBLEMS+="- $f: the engine could not run, so it was not tested (exit $code: $(head -n 1 "$STATE/attack.err"))"$'\n'
		PROBLEMS+="  Next: read the engine error; if @midnight-ntwrk/compact-runtime is missing, run npm install @midnight-ntwrk/compact-runtime in the project."$'\n'
		;;
	esac
	printf '%s %s\n' "$hash" "$f" >>"$STATE/checked"
done <<<"$CONTRACTS"
mv "$STATE/run-start" "$STATE/last-run"

if [ -n "$PROBLEMS" ]; then
	REASON="proof-kit: changed contracts are not clean.
${PROBLEMS}Tell the user, in their words, what each item above means for their app and its next step (Means / Next). Fix the failures, or tell the user why they stay. An untestable input was not checked, so it is not a pass; say so instead of calling the contract safe. /proof:attack gives the full report."
	node -e 'process.stdout.write(JSON.stringify({ decision: "block", reason: process.argv[1] }))' "$REASON"
fi
exit 0
