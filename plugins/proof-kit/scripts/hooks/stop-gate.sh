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

# Stop hook: attack every changed .compact file that a privacy-spec.json judges, and block the
# stop when one has a failure, an untestable input (exit 3, or a hidden value of the spec that no
# circuit read), or does not compile, since an unchecked contract must not read as a pass.
#
# Opt-in by spec: only a contract that a spec judges (spec-for.mjs: <name>.privacy-spec.json or
# privacy-spec.json beside it, or a spec elsewhere whose "contract" field names it) is ever
# compiled, attacked or reported. A contract with no spec is left alone: no run, no block, no
# notice. A project with no spec at all exits before anything is written. Never looked at:
# hidden folders, node_modules, target, dist, build, vendor, Library, and every path a pattern
# in .proofkit-ignore at the project root matches (spec-for.mjs gives the rules).
# PROOFKIT_STOP_HOOK=off (or 0, false, no) turns the hook off.
#
# Changed means: modified or untracked in git (outside git, newer than the last run; at the
# first run outside git, every contract a spec judges). At most PROOFKIT_STOP_MAX contracts
# (default 3) are compiled and attacked in one stop; the rest wait for the next stop, and the
# message says which.
# Each file content is attacked once: its hash goes to .proofkit-cache/stop-gate/checked,
# so the same result never blocks twice. A reattempt (stop_hook_active: Claude is continuing
# because this hook blocked) is checked too, so the map shows the fix in the same turn, but it
# is never blocked: what is still wrong goes to the user now and to Claude at the next stop.
# Changed contracts are checked one after another, never in parallel, and the compiler and
# the engine run at a lower CPU priority (see low below). Exits 0 without blocking on native
# Windows shells or when the project has no @midnight-ntwrk/compact-runtime (Node's resolution
# from the project root, so a monorepo's parent node_modules counts), which the bundled engine
# needs; when changed contracts are skipped for that reason, it says so to the user
# (systemMessage) instead of passing in silence.
#
# The spec of a contract is part of what was checked (spec-for.mjs finds it: beside the
# contract, or elsewhere with a "contract" field naming it, and the engine is given it with
# --spec): a changed spec re-checks the contracts it judges and shows the user the allowed lines it added, since
# loosening the spec is the easiest way to make a failure disappear. Each result also
# shows, for every disclosure the spec allows, the spec's words next to what the engine saw
# (the engine does not read the fact sentence). These notices never block; they go to the user.
#
# When a contract has a spec, its plan map (privacy-map.html beside the spec) is redrawn with the report of this run, so the map made during planning fills in with
# results as soon as the code exists and again after every change. A spec has one map, so
# when several contracts of one spec are checked, the map shows the one that most needs
# attention (a failure, then one that was not tested, then untestable inputs, then no failure
# but notices to check, then clean), never a clean one over a failure. A contract that does not compile, or that the engine
# cannot run, leaves no result: its map is redrawn from the spec alone (every value "not run yet"),
# so an old result never reads as the current one.
#
# Outside a Midnight project (pk_is_midnight_project, the same test as compact-core's Stop
# hook) it exits 0 before reading anything else or writing .proofkit-cache.
#
# Time: hooks.json gives it 30 s, the most any upstream hook is given. A stop with no changed
# contract takes well under a second; a changed contract takes one compile (about 1 s) and one
# engine run (1 to 9 s for the test scenarios on a 4-core machine), one contract after another.
# Two limits keep a stop inside the timeout: at most PROOFKIT_STOP_MAX (3) contracts per stop,
# and no new contract is started once PROOFKIT_STOP_BUDGET (20) seconds have passed since the
# hook started (the first one always runs). The contracts left over are named in the message
# and taken at the next stop. A run cut short by the timeout loses nothing: each contract is
# recorded only once checked, and the next stop picks up the rest.
#
# Next to compact-core: both Stop hooks run side by side and neither reads the other's state.
# compact-core looks in the transcript for a compile Claude ran; this hook's own compile is not
# in the transcript, so its block reason asks Claude to compile what it changed itself.
#
# Two cases are checked again though git does not list them as changed: the contracts beside
# a map whose contents differ from those the map was drawn from (a contract put back to its
# committed contents), and a contract that was not tested once the project's runtime or the
# compiler changed (the fix the messages ask for changes neither the contract nor the spec).

# shellcheck source=SCRIPTDIR/_common.sh
source "$(dirname "$0")/_common.sh"

INPUT=$(cat)
# The kill switch, before anything else is read.
case "${PROOFKIT_STOP_HOOK:-}" in
off | OFF | 0 | false | no) exit 0 ;;
esac
command -v node >/dev/null 2>&1 || exit 0

# Read one top-level field of the hook input (no jq needed; node is required anyway).
input_field() {
	printf '%s' "$INPUT" | node -e '
let t = "";
process.stdin.on("data", (d) => (t += d)).on("end", () => {
	let v;
	try { v = JSON.parse(t)[process.argv[1]]; } catch {}
	process.stdout.write(v == null ? "" : String(v));
});' -- "$1"
}

# Claude Code sets CLAUDE_PROJECT_DIR for hooks; the input's cwd is read only without it.
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-}"
if [ -z "$PROJECT_ROOT" ]; then PROJECT_ROOT=$(input_field cwd); fi

# Outside a Midnight project there is nothing to check: exit before anything is written or
# scanned (the same test as compact-core's Stop hook; see pk_is_midnight_project).
if ! pk_is_midnight_project "$PROJECT_ROOT"; then
	exit 0
fi
if pk_windows_notice; then
	exit 0
fi
STOP_HOOK_ACTIVE=$(input_field stop_hook_active)

# A reattempt is checked like any stop (the fix Claude just made must reach the map now, not
# at the end of the next turn), but never blocked: see the end of this file.
REATTEMPT=""
if [ "$STOP_HOOK_ACTIVE" = "true" ]; then
	REATTEMPT=1
fi
cd "$PROJECT_ROOT" || exit 0

STATE=.proofkit-cache/stop-gate
# Which spec judges each contract (spec-for.mjs): one line "C<TAB>contract<TAB>spec" per
# contract (spec empty when none), "O<TAB>spec<TAB>contract field" per spec that judges none.
TABLE=$(node "$PK_PLUGIN_ROOT/scripts/hooks/spec-for.mjs" . 2>/dev/null || true)
has_spec() { awk -F'\t' '($1 == "C" && $3 != "") || $1 == "O" { f = 1 } END { exit !f }' "$@"; }
# Opt-in: with no spec in the project now, nor at the last run (a spec just deleted is still
# said), there is nothing to check and nothing is written.
if ! printf '%s\n' "$TABLE" | has_spec && ! has_spec "$STATE/specs.tsv" 2>/dev/null; then
	exit 0
fi
ENGINE=$(pk_engine_cmd "$PROJECT_ROOT") || ENGINE=""

mkdir -p "$STATE"
# The cache is ours, not the user's: keep it out of their git status and commits.
[ -e .proofkit-cache/.gitignore ] || printf '*\n' >.proofkit-cache/.gitignore

# The last run's table is kept, so the contracts a changed or deleted spec judged before are
# checked again too.
if [ -f "$STATE/specs.tsv" ]; then mv "$STATE/specs.tsv" "$STATE/specs.prev"; fi
if [ -n "$TABLE" ]; then printf '%s\n' "$TABLE" >"$STATE/specs.tsv"; else : >"$STATE/specs.tsv"; fi

in_dir() {
	if [ "$1" = . ]; then printf '%s\n' "$2"; else printf '%s/%s\n' "$1" "$2"; fi
}
# The spec that judges a contract (empty when none, or when the contract is in a folder the
# table skips: such a contract is never checked).
spec_of() {
	awk -F'\t' -v c="$1" '$1 == "C" && $2 == c { print $3; exit }' "$STATE/specs.tsv"
}
# Keep only the contracts a spec judges (one per line in, one per line out).
with_spec() {
	local c
	while IFS= read -r c; do
		if [ -n "$c" ] && [ -n "$(spec_of "$c")" ]; then printf '%s\n' "$c"; fi
	done
}
# The contracts a spec judges; with a second argument, also those it judged at the last run.
contracts_of() {
	local files=("$STATE/specs.tsv")
	if [ -n "${2:-}" ] && [ -f "$STATE/specs.prev" ]; then files+=("$STATE/specs.prev"); fi
	awk -F'\t' -v s="$1" '$1 == "C" && $3 == s && !seen[$2]++ { print $2 }' "${files[@]}"
}
# The contracts to check again when a spec changed or was deleted: those it judges or judged,
# and those beside it (judged now without it).
related() {
	local c
	contracts_of "$1" prev
	for c in "$(dirname "$1")"/*.compact; do
		if [ -f "$c" ]; then printf '%s\n' "${c#./}"; fi
	done
}
# The map of a spec: privacy-map.html beside it (pass.privacy-spec.json: pass.privacy-map.html).
map_of() {
	local b
	b=$(basename "$1")
	in_dir "$(dirname "$1")" "${b%privacy-spec.json}privacy-map.html"
}

# Of the given files (one per line, relative to the project root), those that changed: modified,
# added, untracked or deleted in git; outside git, newer than the last run (every one at the
# first run). Only these paths are asked about, so git never lists a contract in node_modules,
# a hidden or build folder, or one .proofkit-ignore names: spec-for.mjs left those out.
changed_of() {
	local files=() f entry status path prefix
	while IFS= read -r f; do
		if [ -n "$f" ]; then files+=("$f"); fi
	done
	[ ${#files[@]} -gt 0 ] || return 0
	if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
		# git prints paths from the top of the work tree; the project may be a folder in it.
		prefix=$(git rev-parse --show-prefix 2>/dev/null || true)
		while IFS= read -r -d '' entry; do
			status=${entry:0:2}
			path=${entry:3}
			# A rename or copy is followed by its old path, which is skipped.
			case "$status" in
			R* | C*) IFS= read -r -d '' _ || true ;;
			esac
			printf '%s\n' "${path#"$prefix"}"
		done < <(git status --porcelain -z --untracked-files=all -- "${files[@]/#/:(literal)}")
	elif [ -e "$STATE/last-run" ]; then
		for f in "${files[@]}"; do
			if [ "$f" -nt "$STATE/last-run" ]; then printf '%s\n' "$f"; fi
		done
	elif [ -n "${2:-}" ]; then
		printf '%s\n' "${files[@]}"
	fi
}
# Changed contracts that a spec judges, one per line, relative to the project root.
changed_contracts() {
	awk -F'\t' '$1 == "C" && $3 != "" { print $2 }' "$STATE/specs.tsv" | changed_of - all |
		while IFS= read -r c; do
			if [ -f "$c" ]; then printf '%s\n' "$c"; fi
		done
}

# The check runs below the user's own work: the compiler and the engine get a lower CPU
# priority (nice 10), so the editor, a browser or a screen recording stay responsive while a
# contract is attacked. On an idle machine this costs no time.
low() {
	if command -v nice >/dev/null 2>&1; then
		nice -n 10 "$@"
	else
		"$@"
	fi
}

compile() {
	local src="$1" out="$2"
	# A contract named like an option (-x.compact) must reach the compiler as a path.
	case "$src" in -*) src="./$src" ;; esac
	mkdir -p "$out"
	if [ -n "${COMPACTC:-}" ]; then
		low "$COMPACTC" --skip-zk "$src" "$out"
	elif command -v compactc >/dev/null 2>&1; then
		low compactc --skip-zk "$src" "$out"
	elif command -v compact >/dev/null 2>&1; then
		low compact compile --skip-zk "$src" "$out"
	else
		echo "no Compact compiler found (set COMPACTC, or put compactc or compact on PATH)" >&2
		return 1
	fi
}

# Changed privacy-spec.json files (of this run's table and the last one), one per line,
# relative to the project root. Deleted ones are kept: the contracts they judged have no spec
# now, which is said. Without git, a spec edited since the last finished run (a deletion is not
# seen, and nothing at the first run: every contract with a spec is checked then anyway).
changed_specs() {
	local tables=("$STATE/specs.tsv")
	if [ -f "$STATE/specs.prev" ]; then tables+=("$STATE/specs.prev"); fi
	awk -F'\t' '$1 == "C" && $3 != "" { print $3 } $1 == "O" { print $2 }' "${tables[@]}" |
		sort -u | changed_of -
}

# Contracts of a changed spec: they are judged again under the new (or no) spec.
spec_neighbors() {
	local s
	while IFS= read -r s; do
		[ -n "$s" ] || continue
		related "$s"
	done <<<"$(changed_specs)"
}

sha() {
	node -e '
const fs = require("fs");
const h = require("crypto").createHash("sha256");
for (const f of process.argv.slice(1)) if (fs.existsSync(f)) h.update(fs.readFileSync(f));
process.stdout.write(h.digest("hex"));' -- "$@"
}
# The hash a result is kept under: the contract, its spec and the engine that judged them, so
# a plugin update that changes the engine never shows a verdict the old engine gave.
# spec-for.mjs (contractHash) hashes the same files in the same order.
ENGINE_FILE="$PK_PLUGIN_ROOT/engine/proofkit.mjs"
chash() {
	sha "$1" "$2" "$ENGINE_FILE"
}

# What a spec's map is drawn from: every contract the spec judges, each with the spec, by
# content. Kept in maps.shown when the map is drawn, compared at the next stop.
shown_key() {
	local spec="$1" c
	while IFS= read -r c; do
		if [ -f "$c" ]; then printf '%s %s\n' "$(chash "$c" "$spec")" "$c"; fi
	done < <(contracts_of "$spec") | sha /dev/stdin
}

# Say why changed contracts were not checked, once per set of contents, without blocking.
skip_notice() {
	local why="$1" contracts key
	contracts=$({ changed_contracts; spec_neighbors; } | with_spec | sort -u || true)
	[ -n "$contracts" ] || exit 0
	mkdir -p "$STATE"
	touch "$STATE/checked"
	key="skip $(printf '%s\n' "$contracts" | while IFS= read -r f; do chash "$f" "$(spec_of "$f")"; echo " $f"; done | sha /dev/stdin)"
	grep -qxF "$key" "$STATE/checked" && exit 0
	printf '%s\n' "$key" >>"$STATE/checked"
	local n
	n=$(printf '%s\n' "$contracts" | grep -c .)
	node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' -- \
		"proof-kit: $n changed contract(s) with a privacy spec were not checked: $why"
	exit 0
}

if [ -z "$ENGINE" ]; then
	skip_notice "the project has no @midnight-ntwrk/compact-runtime, which the engine needs to run a contract. Run $(pk_runtime_install), and the check runs at the next stop."
fi
# Without a compiler every contract would read as "does not compile" and be recorded as
# checked, so it would not be tested once the compiler is installed.
compiler_found() {
	if [ -n "${COMPACTC:-}" ]; then
		command -v "$COMPACTC" >/dev/null 2>&1
	else
		command -v compactc >/dev/null 2>&1 || command -v compact >/dev/null 2>&1
	fi
}

# What the result of a contract that was not tested depends on besides its contents: the
# project's runtime and the compiler. Installing the runtime the compiler needs, or another
# compiler, is the fix the messages ask for, and it changes neither the contract nor the spec.
env_stamp() {
	local rt cc
	rt=$(pk_runtime_version .)
	if [ -n "${COMPACTC:-}" ]; then
		cc=$("$COMPACTC" --version 2>/dev/null | head -n 1 || true)
	elif command -v compactc >/dev/null 2>&1; then
		cc=$(compactc --version 2>/dev/null | head -n 1 || true)
	else
		cc=$(compact compile --version 2>/dev/null | head -n 1 || true)
	fi
	printf 'runtime %s, compiler %s' "$rt" "$cc"
}
# Remember a contract content that was not tested, with what it was tried under.
note_unrun() {
	[ -n "${ENV_STAMP:-}" ] || ENV_STAMP=$(env_stamp)
	printf '%s\t%s\n' "$1" "$ENV_STAMP" >>"$STATE/unrun"
}
# Forget what was remembered for one contract path, except the content given (its current one).
drop_unrun() {
	[ -s "$STATE/unrun" ] || return 0
	awk -F'\t' -v f="$1" -v keep="${2:-}" '{ e = $1; h = e; sub(/ .*/, "", h); p = substr(e, length(h) + 2) } p != f || (keep != "" && h == keep)' \
		"$STATE/unrun" >"$STATE/unrun.new"
	mv "$STATE/unrun.new" "$STATE/unrun"
}
if ! compiler_found; then
	skip_notice "no Compact compiler was found (set COMPACTC, or put compactc or compact on PATH). Install it, and the check runs at the next stop."
fi

mkdir -p "$STATE/build" "$STATE/reports"
touch "$STATE/checked"
# Each contract keeps its result per content (the contract and the spec beside it, as in
# checked): reports/<key>/<hash>.rank (5 failure, 4 not tested, 3 untestable inputs, 2 no
# failure but notices to check, 1 clean) and <hash>.json (none when it was not tested), the
# last 8 contents of each. The map reads the one for the current content, so a contract put
# back to contents checked before shows that result, not the last run's. The specs whose map
# to redraw are listed in maps.specs; the maps are drawn after the loop, one per spec. The list is cleared only once they are drawn, so a run
# cut short still has the next stop draw the folders it had already checked.
# One name per contract path and never the same for two (a/b and a_b differ): each "_" "/"
# and space becomes "_" and a letter, so the build and the kept result are its own.
contract_key() {
	printf '%s' "${1%.compact}" | sed 's/_/_u/g; s#/#_s#g; s/ /_w/g'
}
map_entry() {
	local f="$1" rank="$2" hash="$3" kept old
	kept="$STATE/reports/$(contract_key "$f")"
	mkdir -p "$kept"
	printf '%s\n' "$rank" >"$kept/$hash.rank"
	if [ "$rank" = 4 ]; then
		rm -f "$kept/$hash.json"
	else
		cp "$STATE/report.json" "$kept/$hash.json"
	fi
	# shellcheck disable=SC2012 # the names are hex hashes
	ls -t "$kept"/*.rank | tail -n +9 | while IFS= read -r old; do
		rm -f "$old" "${old%.rank}.json"
	done
	queue_map "$f"
}
# The spec's map is redrawn after the loop (an unchanged page does not reload).
queue_map() {
	local spec
	spec=$(spec_of "$1")
	if [ -n "$spec" ] && [ -f "$spec" ]; then
		printf '%s\n' "$spec" >>"$STATE/maps.specs"
	fi
}

PROBLEMS=""
NOTICES=""
MAPS=""
CONTRACTS=$(changed_contracts)
# What each finished spec or contract adds to the messages is kept in pending/ until the
# messages are shown: it is recorded as checked as soon as it finishes, so after a run cut
# short (hook timeout) the next stop shows it from here instead of passing it in silence.
PEND="$STATE/pending"
mkdir -p "$PEND"
keep_pending() {
	if [ -n "$2" ]; then
		printf '%s' "$2" >"$1"
	else
		rm -f "$1"
	fi
}

# A changed spec: list the allowed lines it adds against the committed version, and
# check the contracts beside it again (their key below includes the spec).
SPECS=$(changed_specs)
while IFS= read -r s; do
	[ -n "$s" ] || continue
	# The contracts it judges are queued every time (their own key below includes the spec,
	# so a finished check is not repeated); only the notice is said once per spec content.
	CONTRACTS+=$'\n'"$(related "$s")"
	key="spec $(sha "$s") $s"
	grep -qxF "$key" "$STATE/checked" && continue
	n0=${#NOTICES}
	if [ ! -f "$s" ]; then
		NOTICES+="- $s was deleted: the contracts it judged have no spec now, so this hook no longer checks them."$'\n'
		keep_pending "$PEND/$(contract_key "$s").spec" "${NOTICES:n0}"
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
});' -- "$s" || true)
	if [ -n "$added" ]; then
		NOTICES+="- $s changed and allows more (new mayReveal lines; a spec line can hide a failure, so check each has the user's reason):"$'\n'"$added"$'\n'
	fi
	# The spec format: one without it is read as version 1 (the engine's rules today), so a
	# later engine can tell which rules the user agreed to. Said once per spec content.
	if node -e 'try { process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version === undefined ? 0 : 1); } catch { process.exit(1); }' -- "$s"; then
		NOTICES+="- $s has no \"version\" field, so it was read as version 1 (this engine's rules). Add \"version\": 1 at its top once the user confirms the spec still says what they want, so a later engine can tell which rules they agreed to."$'\n'
	fi
	keep_pending "$PEND/$(contract_key "$s").spec" "${NOTICES:n0}"
	printf '%s\n' "$key" >>"$STATE/checked"
done <<<"$SPECS"
# A map keeps showing the contents it was drawn from. A contract put back to its committed
# contents (git checkout, or a fix that restores them) is no longer changed in git, so
# without this the map would keep an old failure. When the contents beside a map differ from
# those it was drawn from, its contracts go through the loop again: a content checked before
# only redraws the map from its kept result, one never checked is checked.
if [ -s "$STATE/maps.shown" ]; then
	while IFS=$'\t' read -r spec key; do
		[ -n "$spec" ] && [ -f "$spec" ] || continue
		[ "$(shown_key "$spec")" = "$key" ] && continue
		CONTRACTS+=$'\n'"$(related "$spec")"
	done <"$STATE/maps.shown"
fi
# A map the map hook drew from the spec alone while the spec judges contracts with no result
# kept for these contents (maps.want): they are checked, so the map gets their results though
# git lists nothing as changed (a spec saved again unchanged, a fresh clone).
if [ -s "$STATE/maps.want" ]; then
	while IFS= read -r spec; do
		if [ -n "$spec" ] && [ -f "$spec" ]; then CONTRACTS+=$'\n'"$(contracts_of "$spec")"; fi
	done <"$STATE/maps.want"
fi
# A contract that was not tested (it did not compile, or the engine could not run it) is
# checked again once the runtime or the compiler changed, though its contents did not.
# The entry stays in unrun until that check has finished, so a run cut short (hook timeout)
# tries again at the next stop.
if [ -s "$STATE/unrun" ]; then
	ENV_STAMP=$(env_stamp)
	while IFS=$'\t' read -r entry stamp; do
		[ -n "$entry" ] && [ "$stamp" != "$ENV_STAMP" ] || continue
		f=${entry#* }
		if [ -f "$f" ]; then CONTRACTS+=$'\n'"$f"; fi
		grep -vxF "$entry" "$STATE/checked" >"$STATE/checked.new" || true
		mv "$STATE/checked.new" "$STATE/checked"
	done <"$STATE/unrun"
fi
# A plugin update that changed the engine: every contract checked before, committed or not,
# is checked again, since its kept verdict came from the old engine (new attacks, fixed
# misses). A project checked by a version that kept no engine record counts as changed.
ENGINE_NOW=$(sha "$ENGINE_FILE")
ENGINE_CHANGED=""
if [ -s "$STATE/checked" ] && [ "$(cat "$STATE/engine" 2>/dev/null)" != "$ENGINE_NOW" ]; then
	while IFS= read -r line; do
		h=${line%% *}
		f=${line#* }
		if [ ${#h} -eq 64 ] && [ "$f" != "$line" ] && [ -f "$f" ]; then
			CONTRACTS+=$'\n'"$f"
			ENGINE_CHANGED=1
		fi
	done <"$STATE/checked"
fi
printf '%s\n' "$ENGINE_NOW" >"$STATE/engine.now"
# Only the contracts a spec judges, whatever brought them here.
CONTRACTS=$(printf '%s\n' "$CONTRACTS" | with_spec | sort -u || true)
# At most MAX contracts are compiled and attacked in one stop, so a stop stays short; the rest
# are not recorded, so the next stop takes them (DEFERRED, said in the message).
MAX=${PROOFKIT_STOP_MAX:-3}
case "$MAX" in
'' | *[!0-9]* | 0) MAX=3 ;;
esac
# And no new contract once BUDGET seconds have passed since the hook started (bash's SECONDS),
# so the last one still ends inside the 30 s timeout; the first contract always runs.
BUDGET=${PROOFKIT_STOP_BUDGET:-20}
case "$BUDGET" in
'' | *[!0-9]*) BUDGET=20 ;;
esac
RAN=0
DEFERRED=""
DEFER_CAP=""
DEFER_TIME=""
# Without git, last-run marks what was checked; it moves only once every file was, so a
# run cut short leaves the remaining files changed for the next stop.
touch "$STATE/run-start"
# The end of one contract's check: keep what it adds to the messages and record it, or, for
# a quiet run that only rebuilt a kept result, drop what it added.
finish_item() {
	if [ -n "$quiet" ]; then
		PROBLEMS=${PROBLEMS:0:p0}
		NOTICES=${NOTICES:0:n0}
		return
	fi
	keep_pending "$PEND/$ckey.problems" "${PROBLEMS:p0}"
	keep_pending "$PEND/$ckey.notices" "${NOTICES:n0}"
	# The contents they are about: a contract changed since (put back to contents checked
	# before, which are not checked again) drops them before they are shown.
	printf '%s\t%s\n' "$hash" "$f" >"$PEND/$ckey.hash"
	drop_unrun "$f"
	if [ -n "$unrun_now" ]; then note_unrun "$hash $f"; fi
	printf '%s %s\n' "$hash" "$f" >>"$STATE/checked"
}
while IFS= read -r f; do
	[ -n "$f" ] && [ -f "$f" ] || continue
	# The contract and its spec: a changed spec makes the contract new again.
	spec=$(spec_of "$f")
	hash=$(chash "$f" "$spec")
	ckey=$(contract_key "$f")
	# Checked before: its result is not said again. When the map needs its kept result and
	# that is gone (only the last 8 contents are kept), it is run again quietly to rebuild it.
	quiet=""
	unrun_now=""
	if grep -qxF "$hash $f" "$STATE/checked"; then
		if [ -z "$spec" ] || [ -f "$STATE/reports/$ckey/$hash.rank" ]; then
			# Its map still follows it: put back after a compile failure, the map shows its
			# kept result again instead of the spec alone.
			queue_map "$f"
			# A retry left for an older content of this path is no longer needed.
			drop_unrun "$f" "$hash"
			continue
		fi
		quiet=1
	fi
	if [ "$RAN" -ge "$MAX" ]; then
		DEFERRED+="$f"$'\n'
		DEFER_CAP=1
		continue
	fi
	if [ "$RAN" -gt 0 ] && [ "$SECONDS" -ge "$BUDGET" ]; then
		DEFERRED+="$f"$'\n'
		DEFER_TIME=1
		continue
	fi
	RAN=$((RAN + 1))
	# Recorded only once the check has finished, so a run cut short (hook timeout) is
	# checked again at the next stop instead of passing from then on.
	p0=${#PROBLEMS}
	n0=${#NOTICES}
	out="$STATE/build/$ckey"
	rm -rf "$out"
	if ! compile "$f" "$out" >/dev/null 2>"$STATE/compile.err"; then
		PROBLEMS+="- $f: does not compile, so it was not tested ($(head -n 1 "$STATE/compile.err"))"$'\n'
		PROBLEMS+="  Next: run compact compile --skip-zk $f <out-dir> yourself to see the whole error, fix it, then let the check run again (or run /proof-kit:attack)."$'\n'
		map_entry "$f" 4 "$hash"
		unrun_now=1
		finish_item
		continue
	fi
	set +e
	# One garbage-collector thread: the engine uses about half the CPU and is no slower (it
	# would start itself again with this flag; given here, it starts once).
	low node --single-threaded-gc "$ENGINE" attack "$out" --source "$f" ${spec:+--spec "$spec"} --json --out "$STATE/report.json" 2>"$STATE/attack.err"
	code=$?
	set -e
	case "$code" in
	0 | 1 | 3)
		guide=$(node "$PK_PLUGIN_ROOT/scripts/next-steps.mjs" "$STATE/report.json" --hook || true)
		# A hidden value of the spec that no circuit read was not attacked, though the engine
		# exits 0 for it: it blocks like an untestable input.
		unread=0
		if [ "$code" = 0 ]; then
			unread=$(printf '%s\n' "$guide" | grep -c '^- \[untestable' || true)
		fi
		# The plan map beside the spec follows the run: the page that showed the plan while
		# it was made now shows this result next to each promise (an open page reloads itself).
		# Each contract keeps its own report; the map is drawn after the loop.
		# No failure is not clean while the hook still asks to check something (an input no
		# circuit read, a value not tried): that contract outranks a clean one beside it.
		case "$code" in
		1) map_entry "$f" 5 "$hash" ;;
		3) map_entry "$f" 3 "$hash" ;;
		*)
			if [ "$unread" -gt 0 ]; then
				map_entry "$f" 3 "$hash"
			elif [ -n "$guide" ]; then
				map_entry "$f" 2 "$hash"
			else
				map_entry "$f" 1 "$hash"
			fi
			;;
		esac
		;;
	*)
		map_entry "$f" 4 "$hash"
		unrun_now=1
		;;
	esac
	case "$code" in
	0)
		if [ "$unread" -gt 0 ]; then
			PROBLEMS+="- $f: no failure, but $unread hidden value(s) were not tested"$'\n'
			PROBLEMS+="$(printf '%s\n' "$guide" | sed 's/^/  /')"$'\n'
		elif [ -n "$guide" ]; then
			NOTICES+="- $f: no failure; check these:"$'\n'"$(printf '%s\n' "$guide" | sed 's/^/  /')"$'\n'
		fi
		;;
	1 | 3)
		# shellcheck disable=SC2016 # the template literal is JavaScript, not shell
		counts=$(node -e '
const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).summary;
process.stdout.write(`${s.failures} failure(s), ${s.untestable} untestable input(s)`);' -- "$STATE/report.json")
		PROBLEMS+="- $f: $counts"$'\n'
		[ -z "$guide" ] || PROBLEMS+="$(printf '%s\n' "$guide" | sed 's/^/  /')"$'\n'
		;;
	*)
		PROBLEMS+="- $f: the engine could not run, so it was not tested (exit $code: $(head -n 1 "$STATE/attack.err"))"$'\n'
		# The compiler and the project's runtime must match: each compiler's output loads only
		# under one compact-runtime (compact-toolchain.txt), and a plain npm install may bring
		# a newer one.
		want=$(sed -n 's/.*compiled code expects \([0-9][0-9.a-z-]*\), runtime is \([0-9][0-9.a-z-]*\).*/\1 \2/p' "$STATE/attack.err" | head -n 1)
		if [ -n "$want" ]; then
			PROBLEMS+="  Next: the project's @midnight-ntwrk/compact-runtime is ${want#* } but the compiled contract needs ${want%% *}: run npm install @midnight-ntwrk/compact-runtime@${want%% *} in the project, then let the check run again."$'\n'
		else
			PROBLEMS+="  Next: read the engine error; if @midnight-ntwrk/compact-runtime is missing, run $(pk_runtime_install)."$'\n'
		fi
		;;
	esac
	finish_item
done <<<"$CONTRACTS"
# Recorded only once every contract was checked, so a run cut short, or one that left
# contracts for the next stop, checks the rest next time.
if [ -z "$DEFERRED" ]; then
	mv "$STATE/run-start" "$STATE/last-run"
	mv "$STATE/engine.now" "$STATE/engine"
else
	rm -f "$STATE/run-start" "$STATE/engine.now"
fi

# One map per spec: of the contracts it judges, the latest result of the one that most needs
# attention (highest rank, first on a tie), so a clean contract never covers a failure.
if [ -s "$STATE/maps.specs" ]; then
	while IFS= read -r spec_file; do
		[ -f "$spec_file" ] || continue
		best=0
		pick=""
		pick_kept=""
		names=""
		while IFS= read -r c; do
			[ -n "$c" ] && [ -f "$c" ] || continue
			kept="$STATE/reports/$(contract_key "$c")/$(chash "$c" "$spec_file")"
			[ -f "$kept.rank" ] || continue
			rank=$(head -n 1 "$kept.rank")
			names+="${names:+, }$c"
			if [ "$rank" -gt "$best" ]; then
				best=$rank
				pick=$c
				pick_kept=$kept
			fi
		done < <(contracts_of "$spec_file")
		[ -n "$pick" ] || continue
		map_file=$(map_of "$spec_file")
		rep="$pick_kept.json"
		drawn=""
		# The map's reload stamp (plan-map.mjs --live: .proofkit-cache/<map>.live.js in the map's
		# folder) is a hash of what it shows: a map that came out the same is not listed again.
		live_file="$(dirname "$map_file")/.proofkit-cache/$(basename "$map_file").live.js"
		before=$(cat "$live_file" 2>/dev/null || true)
		if [ ! -f "$rep" ]; then
			if node "$PK_PLUGIN_ROOT/scripts/plan-map.mjs" --spec "$spec_file" --live \
				--out "$map_file" >/dev/null 2>&1; then
				drawn="drawn from the spec alone, every value not run yet: $pick was not tested"
			fi
		elif node "$PK_PLUGIN_ROOT/scripts/plan-map.mjs" --spec "$spec_file" "$rep" --live \
			--out "$map_file" >/dev/null 2>&1; then
			drawn="results of $pick"
		fi
		if [ -n "$drawn" ]; then
			key=$(shown_key "$spec_file")
			{ awk -F'\t' -v d="$spec_file" '$1 != d' "$STATE/maps.shown" 2>/dev/null || true; printf '%s\t%s\n' "$spec_file" "$key"; } >"$STATE/maps.shown.new"
			mv "$STATE/maps.shown.new" "$STATE/maps.shown"
		fi
		if [ -n "$drawn" ] && [ "$(cat "$live_file" 2>/dev/null || true)" != "$before" ]; then
			case "$names" in
			*", "*) drawn+="; one map per spec, showing the contract that most needs attention among $names" ;;
			esac
			MAPS+="- ${map_file#./} ($drawn)"$'\n'
		fi
	done < <(awk '!seen[$0]++' "$STATE/maps.specs")
	rm -f "$STATE/maps.specs"
fi
if [ -z "$DEFERRED" ]; then rm -f "$STATE/maps.want"; fi

# The messages: this run's and those a run cut short or a reattempt left unshown (a spec or
# contract checked again in this run has replaced its own). Those of a contract whose contents
# changed since are dropped: they are about contents that are no longer there.
for m in "$PEND"/*.hash; do
	[ -f "$m" ] || continue
	IFS=$'\t' read -r was path <"$m" || true
	if [ "$(chash "$path" "$(spec_of "$path")")" != "$was" ]; then
		rm -f "${m%.hash}.problems" "${m%.hash}.notices"
	fi
done
PROBLEMS=""
NOTICES=""
for m in "$PEND"/*.spec "$PEND"/*.notices "$PEND"/*.problems; do
	[ -f "$m" ] || continue
	case "$m" in
	*.problems) PROBLEMS+="$(cat "$m")"$'\n' ;;
	*) NOTICES+="$(cat "$m")"$'\n' ;;
	esac
done
if [ -n "$ENGINE_CHANGED" ]; then
	NOTICES+="- The plugin's engine changed since the last check, so every contract checked before is checked again with it; earlier verdicts no longer apply."$'\n'
fi
if [ -n "$DEFERRED" ]; then
	n=$(printf '%s' "$DEFERRED" | grep -c .)
	list=$(printf '%s' "$DEFERRED" | awk '{ if (NR <= 5) printf "%s%s", (NR > 1 ? ", " : ""), $0 } END { if (NR > 5) printf " and %d more", NR - 5 }')
	why=""
	if [ -n "$DEFER_CAP" ]; then why="at most $MAX per stop; PROOFKIT_STOP_MAX sets it"; fi
	if [ -n "$DEFER_TIME" ]; then
		why+="${why:+; }no new contract is started after ${BUDGET} s, so the stop ends inside its 30 s timeout; PROOFKIT_STOP_BUDGET sets it"
	fi
	NOTICES+="- $n more contract(s) with a spec were not checked in this stop ($why): $list. They are checked at the next stop; /proof-kit:attack checks one now."$'\n'
fi
# A spec that judges no contract while contracts have none: the user's promise was not applied
# to them, and this hook checks no contract without a spec. Said to the user (it never blocks:
# those contracts are not this hook's to judge), once per set of those files and their contents
# (a reattempt does not record it). Worked out from the table of this run (not kept pending), so
# it goes once the spec judges a contract or the contracts get a spec.
ORPHAN_KEY=""
bare=$(awk -F'\t' '$1 == "C" && $3 == "" { print $2 }' "$STATE/specs.tsv")
if [ -n "$bare" ] && grep -q '^O' "$STATE/specs.tsv"; then
	ORPHAN_KEY="orphans $({ awk -F'\t' '$1 == "O" { print $2 }' "$STATE/specs.tsv"; printf '%s\n' "$bare"; } | while IFS= read -r p; do printf '%s %s\n' "$(sha "$p")" "$p"; done | sha /dev/stdin)"
	if grep -qxF "$ORPHAN_KEY" "$STATE/checked"; then
		ORPHAN_KEY=""
	else
		list=$(printf '%s\n' "$bare" | awk '{ if (NR <= 5) printf "%s%s", (NR > 1 ? ", " : ""), $0 } END { if (NR > 5) printf " and %d more", NR - 5 }')
		while IFS=$'\t' read -r kind s field; do
			[ "$kind" = O ] || continue
			if [ -n "$field" ]; then why="its contract field: \"$field\""; else why="no contract field"; fi
			NOTICES+="- $s judges no contract ($why), and these contracts have no spec, so this hook does not check them: $list."$'\n'
			NOTICES+="  Next: move the spec beside the contract it is for, or set its \"contract\" field to that contract's path; the check runs at the next stop."$'\n'
		done <"$STATE/specs.tsv"
	fi
fi
[ -z "$MAPS" ] || MAPS="The plan map was redrawn with these results (an open page reloads by itself):"$'\n'"$MAPS"
# A reattempt is never blocked: Claude is already continuing because this hook blocked, and a
# second block could loop. The map already shows this check; the user is told now, and the
# problems stay pending, so the next stop blocks with them unless they were fixed by then.
if [ -n "$REATTEMPT" ]; then
	rm -f "$PEND"/*.spec "$PEND"/*.notices
	if [ -n "$PROBLEMS" ]; then
		[ -z "$NOTICES" ] || PROBLEMS+="Also:"$'\n'"$NOTICES"
		node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' -- \
			"proof-kit: checked again after the fix and still not clean (Claude is told at the next stop):
${PROBLEMS}${MAPS}"
	elif [ -n "$NOTICES" ]; then
		node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' -- \
			"proof-kit: checked again after the fix: no failure. Read these before relying on that:
${NOTICES}${MAPS}"
	fi
	exit 0
fi
if [ -n "$PROBLEMS" ]; then
	[ -z "$NOTICES" ] || PROBLEMS+="Also:"$'\n'"$NOTICES"
	PROBLEMS+="$MAPS"
	REASON="proof-kit: changed contracts are not clean.
${PROBLEMS}Tell the user, in their words, what each item above means for their app and its next step (Means / Next). Fix the failures, or tell the user why they stay. An untestable input was not checked, so it is not a pass; say so instead of calling the contract safe. /proof-kit:attack gives the full report.
After you change a contract, compile it yourself in its own Bash call (compact compile --skip-zk <file> <out-dir>, or compactc) so you see the compiler output: this hook compiles in the background, which does not show in the transcript, and a compile check that reads the transcript (compact-core's Stop hook, when installed) counts only a compile you ran."
	node -e 'process.stdout.write(JSON.stringify({ decision: "block", reason: process.argv[1] }))' -- "$REASON"
elif [ -n "$NOTICES" ]; then
	node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' -- \
		"proof-kit: changed contracts have no failure. Read these before relying on that:
${NOTICES}${MAPS}"
fi
if [ -n "$ORPHAN_KEY" ]; then printf '%s\n' "$ORPHAN_KEY" >>"$STATE/checked"; fi
rm -f "${PEND:?}"/*
exit 0
