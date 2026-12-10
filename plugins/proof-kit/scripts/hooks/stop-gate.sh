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
# @midnight-ntwrk/compact-runtime, which the bundled engine needs; when changed contracts
# are skipped for that reason, it says so to the user (systemMessage) instead of passing
# in silence.
#
# The spec next to a contract is part of what was checked: a changed privacy-spec.json
# re-checks the contracts beside it and shows the user the allowed lines it added, since
# loosening the spec is the easiest way to make a failure disappear. Each result also
# shows when no spec was used and, for every disclosure the spec allows, the spec's words
# next to what the engine saw (the engine does not read the fact sentence). These notices
# never block; they go to the user.
#
# When a contract has a spec beside it, its plan map (privacy-map.html in the same folder)
# is redrawn with the report of this run, so the map made during planning fills in with
# results as soon as the code exists and again after every change.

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
ENGINE=$(pk_engine_cmd "$PROJECT_ROOT") || ENGINE=""
cd "$PROJECT_ROOT" || exit 0

STATE=.proofkit-cache/stop-gate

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

# Changed privacy-spec.json files, one per line, relative to the project root. Deleted
# ones are kept: the contracts beside them are now judged without a spec.
changed_specs() {
	if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
		local entry status
		# NUL-delimited, so a path with spaces or Korean letters is not quoted by git.
		while IFS= read -r -d '' entry; do
			status=${entry:0:2}
			case "$status" in
			R* | C*) IFS= read -r -d '' _ || true ;;
			esac
			printf '%s\n' "${entry:3}"
		done < <(git status --porcelain -z --untracked-files=all -- '*privacy-spec.json')
	elif [ -e "$STATE/last-run" ]; then
		# Without git, a spec edited since the last finished run (a deletion is not seen).
		find . \( -path ./node_modules -o -path ./.proofkit-cache \) -prune -o \
			-name privacy-spec.json -type f -newer "$STATE/last-run" -print | sed 's|^\./||'
	fi
}

# Contracts beside a changed spec: they are judged again under the new (or no) spec.
spec_neighbors() {
	local s c
	while IFS= read -r s; do
		[ -n "$s" ] || continue
		for c in "$(dirname "$s")"/*.compact; do
			if [ -f "$c" ]; then printf '%s\n' "${c#./}"; fi
		done
	done <<<"$(changed_specs)"
}

sha() {
	node -e '
const fs = require("fs");
const h = require("crypto").createHash("sha256");
for (const f of process.argv.slice(1)) if (fs.existsSync(f)) h.update(fs.readFileSync(f));
process.stdout.write(h.digest("hex"));' "$@"
}

# Say why changed contracts were not checked, once per set of contents, without blocking.
skip_notice() {
	local why="$1" contracts key
	contracts=$({ changed_contracts; spec_neighbors; } | grep . | sort -u || true)
	[ -n "$contracts" ] || exit 0
	mkdir -p "$STATE"
	touch "$STATE/checked"
	key="skip $(printf '%s\n' "$contracts" | while IFS= read -r f; do sha "$f" "$(dirname "$f")/privacy-spec.json"; echo " $f"; done | sha /dev/stdin)"
	grep -qxF "$key" "$STATE/checked" && exit 0
	printf '%s\n' "$key" >>"$STATE/checked"
	local n
	n=$(printf '%s\n' "$contracts" | grep -c .)
	node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' \
		"proof-kit: $n changed contract(s) were not checked: $why"
	exit 0
}

if [ -z "$ENGINE" ]; then
	skip_notice "the project has no @midnight-ntwrk/compact-runtime, which the engine needs to run a contract. Run npm install @midnight-ntwrk/compact-runtime in the project, and the check runs at the next stop."
fi

mkdir -p "$STATE/build"
touch "$STATE/checked"

PROBLEMS=""
NOTICES=""
MAPS=""
CONTRACTS=$(changed_contracts)

# A changed spec: list the allowed lines it adds against the committed version, and
# check the contracts beside it again (their key below includes the spec).
SPECS=$(changed_specs)
while IFS= read -r s; do
	[ -n "$s" ] || continue
	# The contracts beside it are queued every time (their own key below includes the spec,
	# so a finished check is not repeated); only the notice is said once per spec content.
	dir=$(dirname "$s")
	for c in "$dir"/*.compact; do
		if [ -f "$c" ]; then CONTRACTS+=$'\n'"${c#./}"; fi
	done
	key="spec $(sha "$s") $s"
	grep -qxF "$key" "$STATE/checked" && continue
	if [ ! -f "$s" ]; then
		NOTICES+="- $s was deleted: the contracts beside it are now judged without a spec."$'\n'
		printf '%s\n' "$key" >>"$STATE/checked"
		continue
	fi
	# shellcheck disable=SC2016 # the template literals are JavaScript, not shell
	added=$(git show "HEAD:./$s" 2>/dev/null | node -e '
const fs = require("fs");
let old = "";
process.stdin.on("data", (d) => (old += d)).on("end", () => {
	const line = (m) => [m.circuit ?? "*", m.input, m.kind ?? "value", m.kind === "fact" ? JSON.stringify(m.fact ?? "") : "", m.why ? `(why: ${m.why})` : ""].filter(Boolean).join(" · ");
	let before = [];
	try { before = (JSON.parse(old).mayReveal ?? []).map(line); } catch {}
	let now = [];
	try { now = (JSON.parse(fs.readFileSync(process.argv[1], "utf8")).mayReveal ?? []).map(line); } catch { process.stdout.write("  (the file is not valid JSON)\n"); return; }
	for (const l of now) if (!before.includes(l)) process.stdout.write(`  + ${l}\n`);
});' "$s" || true)
	if [ -n "$added" ]; then
		NOTICES+="- $s changed and allows more (new mayReveal lines; a spec line can hide a failure, so check each has the user's reason):"$'\n'"$added"$'\n'
	fi
	printf '%s\n' "$key" >>"$STATE/checked"
done <<<"$SPECS"
CONTRACTS=$(printf '%s\n' "$CONTRACTS" | grep . | sort -u || true)
# Without git, last-run marks what was checked; it moves only once every file was, so a
# run cut short leaves the remaining files changed for the next stop.
touch "$STATE/run-start"
while IFS= read -r f; do
	[ -n "$f" ] || continue
	# The contract and the spec beside it: a changed spec makes the contract new again.
	hash=$(sha "$f" "$(dirname "$f")/privacy-spec.json")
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
	0 | 1 | 3)
		guide=$(node "$PK_PLUGIN_ROOT/scripts/next-steps.mjs" "$STATE/report.json" --hook || true)
		# The plan map beside the spec follows the run: the page that showed the plan while
		# it was made now shows this result next to each promise (an open page reloads itself).
		spec_file="$(dirname "$f")/privacy-spec.json"
		if [ -f "$spec_file" ]; then
			map_file="$(dirname "$f")/privacy-map.html"
			if node "$PK_PLUGIN_ROOT/scripts/plan-map.mjs" --spec "$spec_file" "$STATE/report.json" \
				--live --out "$map_file" >/dev/null 2>&1; then
				MAPS+="- ${map_file#./}"$'\n'
			fi
		fi
		;;
	esac
	case "$code" in
	0)
		[ -z "$guide" ] || NOTICES+="- $f: no failure; check these:"$'\n'"$(printf '%s\n' "$guide" | sed 's/^/  /')"$'\n'
		;;
	1 | 3)
		# shellcheck disable=SC2016 # the template literal is JavaScript, not shell
		counts=$(node -e '
const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).summary;
process.stdout.write(`${s.failures} failure(s), ${s.untestable} untestable input(s)`);' "$STATE/report.json")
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

[ -z "$MAPS" ] || MAPS="The plan map was redrawn with these results (an open page reloads by itself):"$'\n'"$MAPS"
if [ -n "$PROBLEMS" ]; then
	[ -z "$NOTICES" ] || PROBLEMS+="Also:"$'\n'"$NOTICES"
	PROBLEMS+="$MAPS"
	REASON="proof-kit: changed contracts are not clean.
${PROBLEMS}Tell the user, in their words, what each item above means for their app and its next step (Means / Next). Fix the failures, or tell the user why they stay. An untestable input was not checked, so it is not a pass; say so instead of calling the contract safe. /proof:attack gives the full report."
	node -e 'process.stdout.write(JSON.stringify({ decision: "block", reason: process.argv[1] }))' "$REASON"
elif [ -n "$NOTICES" ]; then
	node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' \
		"proof-kit: changed contracts have no failure. Read these before relying on that:
${NOTICES}${MAPS}"
fi
exit 0
