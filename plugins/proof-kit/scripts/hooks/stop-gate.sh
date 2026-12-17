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
# stop when one has a failure, an untestable input (exit 3, a hidden value of the spec that no
# circuit read, or a value shared with a verifier that has nothing on chain to check it
# against), does not compile, or could not be checked in time, since an unchecked contract must
# not read as a pass.
#
# Opt-in by spec: only a contract that a spec judges (spec-for.mjs: a spec whose "contract"
# field names it, else <name>.privacy-spec.json or privacy-spec.json beside it) is ever
# compiled, attacked or reported. A contract with no spec is left alone: no run, no block, no
# notice. A project with no spec at all exits before anything is written. Never looked at:
# hidden folders, node_modules, target, dist, build, vendor, Library, and every path a pattern
# in .proofkit-ignore at the project root matches (spec-for.mjs gives the rules).
# PROOFKIT_STOP_HOOK=off (or 0, false, no, in any letter case) turns the hook off.
#
# Changed means: the contents were never checked. Each judged contract is hashed with its spec
# and the plugin's engine at every stop (spec-for.mjs --hash, one node process), and a hash
# that .proofkit-cache/stop-gate/checked does not hold is checked, whatever git says: a
# contract committed in the same turn, one in a git-ignored folder, or one outside git is
# checked like a modified one. At the first stop with a spec, every contract it judges is new.
# The first run after the plugin was installed in the project, or after its engine changed, is
# a baseline: a contract that neither it nor its spec was written since the session began (the
# first timestamp of the session's transcript) has its problems said to the user once instead of
# blocking, so a turn that touched no contract is not blocked (see BASELINE below).
# At most PROOFKIT_STOP_MAX contracts (default 3) are compiled and attacked in one stop; the
# rest wait for the next stop, and the message says which.
# Each content is attacked once: its hash goes to checked (the last 8 per path are kept), so
# the same result never blocks twice. A reattempt (stop_hook_active, when this hook's own block
# at the last stop of this session is why Claude is continuing) is checked too, so the map shows
# the fix in the same turn, but it is never blocked: what is still wrong goes to the user now
# and to Claude at the next stop. A stop_hook_active that another plugin's block caused is
# checked and blocked like any stop.
# Changed contracts are checked one after another, never in parallel, and the compiler and
# the engine run at a lower CPU priority (see low below). One run at a time per project: a
# second session's stop that finds the run lock taken exits at once and tells its user that
# another run is checking (its changes are new hashes, so its next stop checks them). Exits 0 without blocking on native
# Windows shells or when the project has no @midnight-ntwrk/compact-runtime (Node's resolution
# from the project root, so a monorepo's parent node_modules counts), which the bundled engine
# needs; when changed contracts are skipped for that reason, it says so to the user
# (systemMessage) instead of passing in silence. Without node it cannot hash or run anything:
# it says that to the user once per set of contract and spec contents.
#
# The spec of a contract is part of what was checked (its hash is in the key, and the engine
# is given it with --spec): a changed spec re-checks the contracts it judges and shows the user
# the allowed lines it added since the last stop (or since HEAD, for a spec seen the first
# time), since loosening the spec is the easiest way to make a failure disappear. Each result
# also shows, for every disclosure the spec allows, the spec's words next to what the engine
# saw (the engine does not read the fact sentence). These notices never block; they go to the
# user. So does a spec that judges no contract, or one that names a contract another spec
# judges: a promise of the user's that is applied to nothing.
#
# When a contract has a spec, its plan map (privacy-map.html beside the spec) is redrawn with
# the report of this run, so the map made during planning fills in with results as soon as the
# code exists and again after every change. A spec has one map, so when several contracts of
# one spec are checked, the map shows the one that most needs attention (a failure, then one
# that was not tested, then untestable inputs, then no failure but notices to check, then
# clean), never a clean one over a failure. A contract that does not compile, that the engine
# cannot run, or that ran out of time leaves no result: its map is redrawn from the spec alone
# (every value "not run yet"), so an old result never reads as the current one.
#
# Outside a Midnight project (pk_is_midnight_project, the same test as compact-core's Stop
# hook) it exits 0 before reading anything else or writing .proofkit-cache.
#
# Time: hooks.json gives it 30 s, the most any upstream hook is given. A stop with no changed
# contract takes well under a second; a changed contract takes one compile (about 1 s) and one
# engine run (1 to 9 s for the test scenarios on a 4-core machine), one contract after another.
# Three limits keep a stop inside the timeout: at most PROOFKIT_STOP_MAX (3) contracts per
# stop; no new contract once PROOFKIT_STOP_BUDGET (20) seconds have passed since the hook
# started (the first one always runs); and the compile and the engine run of each contract are
# stopped (with every process they started) at BUDGET + 4 seconds, 6 s before the host's timeout.
# A contract stopped that way is recorded once as not tested ("ran out of time; run
# /proof-kit:attack", which has no limit) when it was the first of the stop, so it had the
# whole time; a later one is left for the next stop, where it runs first. The contracts left
# over are named in the message. A run killed from outside (the host's timeout, Ctrl-C) stops
# its compiler and engine too, and loses nothing: each contract is recorded only once its
# result is saved, and the next stop picks up the rest. Known limitation: SIGKILL runs no trap,
# so a hook killed that way leaves the compiler or engine running until it ends by itself (the
# watchdog sees the hook gone and quits); the next stop takes over the stale lock.
#
# Next to compact-core: both Stop hooks run side by side and neither reads the other's state.
# compact-core looks in the transcript for a compile Claude ran; this hook's own compile is not
# in the transcript, so its block reason asks Claude to compile what it changed itself.
#
# Two cases are checked again though their contents were checked: the contracts beside a map
# whose contents differ from those the map was drawn from (a contract put back to contents
# checked before: its map shows that result again), and a contract that was not tested once
# the project's runtime or the compiler changed (the fix the messages ask for changes neither
# the contract nor the spec).

# shellcheck source=SCRIPTDIR/_common.sh
source "$(dirname "$0")/_common.sh"

INPUT=$(cat)
# The kill switch, before anything else is read, in any letter case (Off, FALSE, No). tr, not
# ${var,,}: macOS ships bash 3.2.
case "$(printf '%s' "${PROOFKIT_STOP_HOOK:-}" | tr '[:upper:]' '[:lower:]')" in
off | 0 | false | no) exit 0 ;;
esac

# Without node nothing can be hashed or run. In a Midnight project with a spec that is said to
# the user, once per set of contract and spec contents, with a fixed message (no node needed).
if ! command -v node >/dev/null 2>&1; then
	ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
	if pk_is_midnight_project "$ROOT" && ! pk_windows_notice; then
		KEY=$(pk_spec_files_key "$ROOT")
		if [ -n "$KEY" ]; then
			pk_node_missing_notice "$ROOT" stop "$KEY" "proof-kit: node is not installed, so the privacy check of contracts with a privacy spec did not run, and a changed contract was not tested. Install Node.js 22 or later."
		fi
	fi
	exit 0
fi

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
SESSION_ID=$(input_field session_id)
TRANSCRIPT=$(input_field transcript_path)
cd "$PROJECT_ROOT" || exit 0
# Node is back: a later node-missing notice is said again.
rm -f .proofkit-cache/node-missing.stop

STATE=.proofkit-cache/stop-gate
# Which spec judges each contract (spec-for.mjs): one line "C<TAB>contract<TAB>spec<TAB>hash"
# per contract (spec and hash empty when none), "O<TAB>spec<TAB>contract field" per spec that
# judges none, "A<TAB>contract<TAB>spec<TAB>other spec" per spec that names a contract another
# spec judges.
TABLE=$(node "$PK_PLUGIN_ROOT/scripts/hooks/spec-for.mjs" . --hash 2>/dev/null || true)
has_spec() { awk -F'\t' '($1 == "C" && $3 != "") || $1 == "O" { f = 1 } END { exit !f }' "$@"; }
# Opt-in: with no spec in the project now, nor at the last run (a spec just deleted is still
# said), there is nothing to check and nothing is written.
if ! printf '%s\n' "$TABLE" | has_spec && ! has_spec "$STATE/specs.tsv" 2>/dev/null; then
	exit 0
fi
ENGINE=$(pk_engine_cmd "$PROJECT_ROOT") || ENGINE=""

# Two stops at once both create it: a mkdir -p that loses that race can fail (some coreutils
# report the folder the other run just made), so a second try settles it.
mkdir -p "$STATE" 2>/dev/null || mkdir -p "$STATE"
# The cache is ours, not the user's: keep it out of their git status and commits.
[ -e .proofkit-cache/.gitignore ] || printf '*\n' >.proofkit-cache/.gitignore

# One run at a time per project (two sessions in one folder, or a stop that overlaps a run the
# host gave up on): a lock folder holding the owner's pid. A lock whose owner is gone, or that
# is older than two minutes (four times the hook timeout), is stale and taken over; a live one
# means another run is checking this project now, so this stop exits at once, and tells its
# user so (that run's result goes to the session it belongs to, so without this notice the
# user of this one would hear nothing about contents the other run checked).
# The claim itself is the pid file, created by bash with noclobber (open with O_EXCL), so only
# one run can make it: mkdir is not relied on to be atomic, since some coreutils (the Rust
# uutils that newer Ubuntu ships) check that a folder is missing and then create it, and two
# runs at once can both succeed.
LOCK="$STATE/lock"
take_lock() {
	mkdir -p "$LOCK" 2>/dev/null || mkdir -p "$LOCK" 2>/dev/null || return 1
	(
		set -C
		printf '%s\n' "$$" >"$LOCK/pid"
	) 2>/dev/null
}
busy() {
	node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' -- \
		"proof-kit: another proof-kit run (another session in this project, or an earlier stop) is checking this project's contracts now, so this stop checked nothing. Its result goes to the session that started it; contents it did not cover are checked at this session's next stop, and /proof-kit:attack checks one now."
	exit 0
}
if ! take_lock; then
	owner=$(cat "$LOCK/pid" 2>/dev/null || true)
	if { [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; } ||
		[ -n "$(find "$STATE" -maxdepth 1 -name lock -mmin +2 2>/dev/null)" ]; then
		rm -rf "${LOCK:?}"
		take_lock || busy
	else
		busy
	fi
fi
# This run's own working files (reports, error output), never shared with another run.
RUN=$(mktemp -d "$STATE/run.XXXXXX")
# The processes a limited step started (their process group) and its watchdog.
HOOK_PID=$$
CHILD=""
DOG=""
# shellcheck disable=SC2329 # called through trap or limited
stop_children() {
	if [ -n "$CHILD" ]; then kill -TERM -- "-$CHILD" 2>/dev/null || true; fi
	if [ -n "$DOG" ]; then kill -TERM -- "-$DOG" 2>/dev/null || true; fi
}
# shellcheck disable=SC2329 # called through trap or limited
release() {
	rm -rf "${RUN:?}"
	# The pid file first, then the folder only if it is empty: a run that claimed the lock in
	# between keeps its claim (rmdir fails on a folder holding its pid file).
	if [ "$(cat "$LOCK/pid" 2>/dev/null || true)" = "$$" ]; then
		rm -f "$LOCK/pid"
		rmdir "$LOCK" 2>/dev/null || true
	fi
}
# Stopped from outside (the host's timeout, Ctrl-C, a closed terminal): stop the compiler or
# engine running now with everything it started, and leave the state as a run cut short leaves
# it (nothing recorded for the contract that did not finish).
# shellcheck disable=SC2329 # called through trap or limited
on_signal() {
	trap - TERM INT HUP
	stop_children
	release
	exit 143
}
trap on_signal TERM INT HUP
trap release EXIT
# Working folders of runs that were killed without a chance to clean up.
find "$STATE" -maxdepth 1 -name 'run.*' ! -path "$RUN" -exec rm -rf {} + 2>/dev/null || true

# A reattempt is checked like any stop (the fix Claude just made must reach the map now, not
# at the end of the next turn), but never blocked: see the end of this file. It is a reattempt
# only when this hook blocked the last stop of this session; stop_hook_active alone is also
# true when another plugin's Stop hook blocked, and then problems found now still block.
REATTEMPT=""
if [ "$STOP_HOOK_ACTIVE" = "true" ] && [ -f "$STATE/blocked" ] &&
	[ "$(cat "$STATE/blocked")" = "$SESSION_ID" ]; then
	REATTEMPT=1
fi
rm -f "$STATE/blocked"

# The last run's table is kept, so the contracts a changed or deleted spec judged before are
# checked again too.
if [ -f "$STATE/specs.tsv" ]; then mv "$STATE/specs.tsv" "$STATE/specs.prev"; fi
if [ -n "$TABLE" ]; then printf '%s\n' "$TABLE" >"$STATE/specs.tsv"; else : >"$STATE/specs.tsv"; fi
touch "$STATE/checked"

in_dir() {
	if [ "$1" = . ]; then printf '%s\n' "$2"; else printf '%s/%s\n' "$1" "$2"; fi
}
# Paths are relative to the project root with no "./", so a root-level file can start with "-"
# (-lead.compact, -lead.privacy-spec.json). Every command below that takes a path is given
# "--" before it, and a path handed to a program with options of its own (the compiler, the
# engine, plan-map.mjs) goes through as_arg, which puts "./" before such a name.
as_arg() {
	case "$1" in -*) printf './%s' "$1" ;; *) printf '%s' "$1" ;; esac
}
# Paths reach awk through ENVIRON, never -v (which would read a backslash as an escape).
# The spec that judges a contract (empty when none, or when the contract is in a folder the
# table skips: such a contract is never checked).
spec_of() {
	c="$1" awk -F'\t' '$1 == "C" && $2 == ENVIRON["c"] { print $3; exit }' "$STATE/specs.tsv"
}
# The hash of a contract with its spec and the engine, as spec-for.mjs gave it for this run.
hash_of() {
	c="$1" awk -F'\t' '$1 == "C" && $2 == ENVIRON["c"] { print $4; exit }' "$STATE/specs.tsv"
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
	s="$1" awk -F'\t' '$1 == "C" && $3 == ENVIRON["s"] && !seen[$2]++ { print $2 }' "${files[@]}"
}
# The contracts to check again when a spec changed or was deleted: those it judges or judged,
# and those beside it (judged now without it).
related() {
	local c
	contracts_of "$1" prev
	for c in "$(dirname -- "$1")"/*.compact; do
		if [ -f "$c" ]; then printf '%s\n' "${c#./}"; fi
	done
}
# The map of a spec: privacy-map.html beside it (pass.privacy-spec.json: pass.privacy-map.html).
map_of() {
	local b
	b=$(basename -- "$1")
	in_dir "$(dirname -- "$1")" "${b%privacy-spec.json}privacy-map.html"
}

# Contracts a spec judges whose contents (with the spec and the engine) were never checked,
# one per line, relative to the project root. Git is not asked: a commit does not make a
# content checked.
changed_contracts() {
	ck="$STATE/checked" awk -F'\t' '
		FILENAME == ENVIRON["ck"] { seen[$0] = 1; next }
		$1 == "C" && $3 != "" && $4 != "" && !(($4 " " $2) in seen) { print $2 }' \
		"$STATE/checked" "$STATE/specs.tsv"
}

# The check runs below the user's own work: the compiler and the engine get a lower CPU
# priority (nice 10), so the editor, a browser or a screen recording stay responsive while a
# contract is attacked. On an idle machine this costs no time.
# shellcheck disable=SC2329 # called through trap or limited
low() {
	if command -v nice >/dev/null 2>&1; then
		nice -n 10 "$@"
	else
		"$@"
	fi
}

# limited <seconds> <command...>: runs the command in a process group of its own and stops the
# whole group (the compiler or node, and anything they started) once the seconds are up. Its
# exit status, or 124 when it was stopped for time. Plain bash, so it works where timeout(1) is
# missing (macOS without coreutils). Waiting with the wait builtin lets a TERM sent to this
# hook run on_signal at once instead of after the step.
limited() {
	local secs="$1" rc=0
	shift
	rm -f "$RUN/timed-out"
	set -m
	"$@" &
	CHILD=$!
	# The watchdog sleeps a second at a time and goes as soon as this hook is gone (killed with
	# SIGKILL, so no trap ran), so it never outlives the hook to signal a group id reused since.
	(
		trap - TERM INT HUP EXIT
		n=0
		while [ "$n" -lt "$secs" ]; do
			sleep 1
			kill -0 "$HOOK_PID" 2>/dev/null || exit 0
			n=$((n + 1))
		done
		: >"$RUN/timed-out"
		kill -TERM -- "-$CHILD" 2>/dev/null || exit 0
		sleep 2
		kill -KILL -- "-$CHILD" 2>/dev/null || true
	) </dev/null >/dev/null 2>&1 &
	DOG=$!
	set +m
	wait "$CHILD" || rc=$?
	# wait returns when the direct child is gone, which TERM can do while something it started
	# (a compiler or node that ignores TERM) still runs. On a time-out the watchdog's KILL must
	# still happen, and in every case nothing of the group may outlive the step.
	if [ -f "$RUN/timed-out" ]; then
		wait "$DOG" 2>/dev/null || true
	else
		kill -TERM -- "-$DOG" 2>/dev/null || true
		wait "$DOG" 2>/dev/null || true
	fi
	kill -KILL -- "-$CHILD" 2>/dev/null || true
	CHILD=""
	DOG=""
	if [ -f "$RUN/timed-out" ]; then return 124; fi
	return "$rc"
}

# shellcheck disable=SC2329 # called through trap or limited
compile() {
	local src="$1" out="$2"
	# A contract named like an option (-x.compact) must reach the compiler as a path.
	src=$(as_arg "$src")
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

# sha <file...>: one hash over the files (a missing one adds nothing).
sha() {
	node -e '
const fs = require("fs");
const h = require("crypto").createHash("sha256");
for (const f of process.argv.slice(1)) if (fs.existsSync(f)) h.update(fs.readFileSync(f));
process.stdout.write(h.digest("hex"));' -- "$@"
}
# sha_each <file...>: "hash<TAB>file" per file, in one node process.
sha_each() {
	[ $# -gt 0 ] || return 0
	# shellcheck disable=SC2016 # the template literal is JavaScript, not shell
	node -e '
const fs = require("fs");
const c = require("crypto");
for (const f of process.argv.slice(1)) {
	const h = c.createHash("sha256");
	if (fs.existsSync(f)) h.update(fs.readFileSync(f));
	process.stdout.write(`${h.digest("hex")}\t${f}\n`);
}' -- "$@"
}
# The hash a result is kept under: the contract, its spec and the engine that judged them, so
# a plugin update that changes the engine never shows a verdict the old engine gave.
# spec-for.mjs (contractHash) hashes the same files in the same order; this is used only for
# a contract whose contents may have changed since the table was made.
ENGINE_FILE="$PK_PLUGIN_ROOT/engine/proofkit.mjs"
chash() {
	sha "$1" "$2" "$ENGINE_FILE"
}

# Every spec of this run's table and the last one, once each, with its content hash:
# "hash<TAB>spec" (a deleted spec has the hash of nothing).
spec_files() {
	awk -F'\t' '$1 == "C" && $3 != "" { print $3 } $1 == "O" { print $2 }' "$STATE/specs.tsv"
	if [ -f "$STATE/specs.prev" ]; then
		awk -F'\t' '$1 == "C" && $3 != "" { print $3 } $1 == "O" { print $2 }' "$STATE/specs.prev"
	fi
}
SPEC_LIST=()
while IFS= read -r s; do
	if [ -n "$s" ]; then SPEC_LIST+=("$s"); fi
done < <(spec_files | LC_ALL=C sort -u)
SPEC_HASHES=$(sha_each ${SPEC_LIST[@]+"${SPEC_LIST[@]}"})
# Specs whose contents were never checked (deleted ones included), one per line.
changed_specs() {
	[ -n "$SPEC_HASHES" ] || return 0
	printf '%s\n' "$SPEC_HASHES" | ck="$STATE/checked" awk -F'\t' '
		BEGIN { while ((getline l < ENVIRON["ck"]) > 0) seen[l] = 1 }
		!(("spec " $1 " " $2) in seen) { print $2 }'
}

# Contracts of a changed spec: they are judged again under the new (or no) spec.
spec_neighbors() {
	local s
	while IFS= read -r s; do
		[ -n "$s" ] || continue
		related "$s"
	done <<<"$(changed_specs)"
}

# What a spec's map is drawn from: every contract the spec judges, each with the spec, by
# content. Kept in maps.shown when the map is drawn, compared at the next stop.
shown_key() {
	s="$1" awk -F'\t' '$1 == "C" && $3 == ENVIRON["s"] { print $4 " " $2 }' "$STATE/specs.tsv" |
		sha /dev/stdin
}

# Say why changed contracts were not checked, once per set of contents, without blocking.
skip_notice() {
	local why="$1" contracts key
	contracts=$({ changed_contracts; spec_neighbors; } | with_spec | sort -u || true)
	[ -n "$contracts" ] || exit 0
	key="skip $(printf '%s\n' "$contracts" | while IFS= read -r f; do printf '%s %s\n' "$(hash_of "$f")" "$f"; done | sha /dev/stdin)"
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
	f="$1" keep="${2:-}" awk -F'\t' '{ e = $1; h = e; sub(/ .*/, "", h); p = substr(e, length(h) + 2) } p != ENVIRON["f"] || (ENVIRON["keep"] != "" && h == ENVIRON["keep"])' \
		"$STATE/unrun" >"$RUN/unrun.new"
	mv "$RUN/unrun.new" "$STATE/unrun"
}
if ! compiler_found; then
	skip_notice "no Compact compiler was found (set COMPACTC, or put compactc or compact on PATH). Install it, and the check runs at the next stop."
fi

mkdir -p "$STATE/build" "$STATE/reports"
# Each contract keeps its result per content (the contract and the spec beside it, as in
# checked): reports/<key>/<hash>.rank (5 failure, 4 not tested, 3 untestable inputs, 2 no
# failure but notices to check, 1 clean) and <hash>.json (none when it was not tested), the
# last 8 contents of each. The map reads the one for the current content, so a contract put
# back to contents checked before shows that result, not the last run's. The specs whose map
# to redraw are listed in maps.specs; the maps are drawn after the loop, one per spec. The list
# is cleared only once they are drawn, so a run cut short still has the next stop draw the
# folders it had already checked.
# One name per contract path and never the same for two (a/b and a_b differ): each "_" "/"
# and space becomes "_" and a letter, so the build and the kept result are its own.
contract_key() {
	printf '%s' "${1%.compact}" | sed 's/_/_u/g; s#/#_s#g; s/ /_w/g'
}
map_entry() {
	local f="$1" rank="$2" hash="$3" kept old
	kept="$STATE/reports/$(contract_key "$f")"
	mkdir -p "$kept"
	# The report first, then the rank that points the map at it: a run stopped in between
	# leaves no rank, so the map never reads a result that was not saved.
	if [ "$rank" = 4 ]; then
		rm -f "${kept:?}/${hash:?}.json"
	else
		cp "$RUN/report.json" "$kept/$hash.json.new"
		mv "$kept/$hash.json.new" "$kept/$hash.json"
	fi
	printf '%s\n' "$rank" >"$kept/$hash.rank"
	# shellcheck disable=SC2012 # the names are hex hashes
	ls -t "$kept"/*.rank | tail -n +9 | while IFS= read -r old; do
		rm -f "${old:?}" "${old%.rank}.json"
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
		printf '%s' "$2" >"$1.new"
		mv "$1.new" "$1"
	else
		rm -f "${1:?}"
	fi
}

# A changed spec: list the allowed lines it adds against the version seen at the last stop
# (seen/), or HEAD for a spec seen the first time, and check the contracts beside it again
# (their key includes the spec). Outside git, a spec seen the first time has nothing to compare.
SEEN="$STATE/seen"
mkdir -p "$SEEN"
IN_GIT=""
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then IN_GIT=1; fi
SPECS=$(changed_specs)
while IFS= read -r s; do
	[ -n "$s" ] || continue
	# The contracts it judges are queued every time (their own key includes the spec, so a
	# finished check is not repeated); only the notice is said once per spec content.
	CONTRACTS+=$'\n'"$(related "$s")"
	key="spec $(printf '%s\n' "$SPEC_HASHES" | s="$s" awk -F'\t' '$2 == ENVIRON["s"] { print $1; exit }') $s"
	n0=${#NOTICES}
	seen="$SEEN/$(contract_key "$s").json"
	if [ ! -f "$s" ]; then
		NOTICES+="- $s was deleted: the contracts it judged have no spec now, so this hook no longer checks them."$'\n'
		keep_pending "$PEND/$(contract_key "$s").spec" "${NOTICES:n0}"
		rm -f "${seen:?}"
		printf '%s\n' "$key" >>"$STATE/checked"
		continue
	fi
	if [ -f "$seen" ]; then
		before=$(cat "$seen")
	elif [ -n "$IN_GIT" ]; then
		before=$(git show "HEAD:./$s" 2>/dev/null || true)
	else
		before=$(cat -- "$s")
	fi
	# shellcheck disable=SC2016 # the template literals are JavaScript, not shell
	added=$(printf '%s' "$before" | node -e '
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
	cp -- "$s" "$seen.new"
	mv "$seen.new" "$seen"
	printf '%s\n' "$key" >>"$STATE/checked"
done <<<"$SPECS"
# A map keeps showing the contents it was drawn from. A contract put back to contents checked
# before is not changed (its hash is in checked), so without this the map would keep the
# result of the contents in between. When the contents beside a map differ from those it was
# drawn from, its contracts go through the loop again: a content checked before only redraws
# the map from its kept result, one never checked is checked.
if [ -s "$STATE/maps.shown" ]; then
	while IFS=$'\t' read -r spec key; do
		[ -n "$spec" ] && [ -f "$spec" ] || continue
		[ "$(shown_key "$spec")" = "$key" ] && continue
		CONTRACTS+=$'\n'"$(related "$spec")"
	done <"$STATE/maps.shown"
fi
# A map the map hook drew from the spec alone while the spec judges contracts with no result
# kept for these contents (maps.want): they go through the loop, so the map gets their results
# (a content checked before only redraws it from its kept result, or rebuilds a lost one).
if [ -s "$STATE/maps.want" ]; then
	while IFS= read -r spec; do
		if [ -n "$spec" ] && [ -f "$spec" ]; then CONTRACTS+=$'\n'"$(contracts_of "$spec")"; fi
	done < <(awk '!seen[$0]++' "$STATE/maps.want")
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
		grep -vxF "$entry" "$STATE/checked" >"$RUN/checked.new" || true
		mv "$RUN/checked.new" "$STATE/checked"
	done <"$STATE/unrun"
fi
# A plugin update that changed the engine: every contract's hash includes the engine, so all of
# them are new and checked again; the message says why.
ENGINE_NOW=$(sha "$ENGINE_FILE")
ENGINE_CHANGED=""
if [ "$(cat "$STATE/engine" 2>/dev/null)" != "$ENGINE_NOW" ] &&
	grep -qE '^[0-9a-f]{64} ' "$STATE/checked" && [ -n "$CONTRACTS" ]; then
	ENGINE_CHANGED=1
fi
# The first run after proof-kit was installed in this project, or after its engine changed (a
# plugin update), checks every contract a spec judges, though the user may have touched none of
# them in this session. Such a run records each result as the baseline: a contract that was not
# changed in this session (neither it nor its spec was written since the session began) has its
# problems said to the user once, as a notice, instead of blocking a turn that never touched it.
# A contract or spec written in this session is judged as at any stop. When the start of the
# session is not known (no transcript), every contract counts as changed, as before.
BASELINE=""
SESSION_T0=""
if [ "$(cat "$STATE/engine" 2>/dev/null)" != "$ENGINE_NOW" ]; then
	BASELINE=1
	# The session began at the first timestamp of its transcript (milliseconds since 1970).
	if [ -n "$TRANSCRIPT" ] && [ -f "$TRANSCRIPT" ]; then
		SESSION_T0=$(node -e '
const lines = require("fs").readFileSync(process.argv[1], "utf8").split("\n");
for (const l of lines.slice(0, 200)) {
	try {
		const t = Date.parse(JSON.parse(l).timestamp);
		if (Number.isFinite(t)) { process.stdout.write(String(t)); break; }
	} catch {}
}' -- "$TRANSCRIPT" 2>/dev/null || true)
	fi
fi
# untouched <contract> <spec>: true when neither file was written since the session began.
untouched() {
	[ -n "$SESSION_T0" ] || return 1
	node -e '
const fs = require("fs");
const t0 = Number(process.argv[1]);
for (const f of process.argv.slice(2)) {
	try { if (fs.statSync(f).mtimeMs >= t0) process.exit(1); } catch {}
}' -- "$SESSION_T0" "$1" ${2:+"$2"} 2>/dev/null
}
# Only the contracts a spec judges, whatever brought them here.
CONTRACTS=$(printf '%s\n' "$CONTRACTS" | with_spec | sort -u || true)
# At most MAX contracts are compiled and attacked in one stop, so a stop stays short; the rest
# are not recorded, so the next stop takes them (DEFERRED, said in the message).
MAX=${PROOFKIT_STOP_MAX:-3}
case "$MAX" in
'' | *[!0-9]* | 0) MAX=3 ;;
esac
# And no new contract once BUDGET seconds have passed since the hook started (bash's SECONDS),
# so the last one still ends inside the 30 s timeout; the first contract always runs. The
# compile and the engine run each get the time left until DEADLINE, BUDGET + 4 (24 s by
# default). That leaves 6 s before the host's timeout: up to 2 s for a stopped step to end
# (TERM, then KILL), and the rest for the record, the maps and the message, with room for a
# slower or loaded machine, so the out-of-time result is saved before the host kills the hook.
BUDGET=${PROOFKIT_STOP_BUDGET:-20}
case "$BUDGET" in
'' | *[!0-9]*) BUDGET=20 ;;
esac
DEADLINE=$((BUDGET + 4))
time_left() {
	local left=$((DEADLINE - SECONDS))
	if [ "$left" -lt 1 ]; then left=1; fi
	printf '%s' "$left"
}
RAN=0
DEFERRED=""
DEFER_CAP=""
DEFER_TIME=""
# The end of one contract's check: keep what it adds to the messages and record it, or, for
# a quiet run that only rebuilt a kept result, drop what it added. Recorded last, after its
# result and messages are saved.
finish_item() {
	if [ -n "$quiet" ]; then
		PROBLEMS=${PROBLEMS:0:p0}
		NOTICES=${NOTICES:0:n0}
		return
	fi
	# A baseline: what would have blocked is said once to the user instead (see BASELINE).
	local base_text=""
	if [ -n "$base" ] && [ -n "${PROBLEMS:p0}" ]; then
		base_text="${PROBLEMS:p0}"
		PROBLEMS=${PROBLEMS:0:p0}
	fi
	keep_pending "$PEND/$ckey.baseline" "$base_text"
	keep_pending "$PEND/$ckey.problems" "${PROBLEMS:p0}"
	keep_pending "$PEND/$ckey.notices" "${NOTICES:n0}"
	# The contents they are about: a contract changed since (put back to contents checked
	# before, which are not checked again) drops them before they are shown.
	printf '%s\t%s\n' "$hash" "$f" >"$PEND/$ckey.hash"
	drop_unrun "$f"
	if [ -n "$unrun_now" ]; then note_unrun "$hash $f"; fi
	printf '%s %s\n' "$hash" "$f" >>"$STATE/checked"
}
# A step stopped for time: recorded once as not tested when the contract was the first of
# this stop (it had all the time there is); a later one waits for the next stop, where it
# runs first. Returns 1 when it was left for later.
timed_out() {
	if [ "$RAN" -gt 1 ]; then
		DEFERRED+="$f"$'\n'
		DEFER_TIME=1
		PROBLEMS=${PROBLEMS:0:p0}
		NOTICES=${NOTICES:0:n0}
		return 1
	fi
	PROBLEMS+="- $f: not tested: the $1 ran out of time (stopped after $((SECONDS - t0)) s, at ${DEADLINE} s into this stop), so nothing about it is known. This hook does not try these contents again."$'\n'
	PROBLEMS+="  Next: run /proof-kit:attack on it (it has no time limit); changing the contract or its spec checks it again at the next stop."$'\n'
	map_entry "$f" 4 "$hash"
	return 0
}
# The failing and untestable findings of a report as plain lines, for when next-steps.mjs
# could not explain them (the raw finding is still said).
raw_findings() {
	# shellcheck disable=SC2016 # the template literals are JavaScript, not shell
	node -e '
try {
	const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
	for (const u of r.units ?? [])
		for (const i of u.inputs ?? []) {
			for (const f of i.findings ?? [])
				if (f.failure) process.stdout.write(`  - [${f.kind}${f.attack ? ` ${f.attack}` : ""}] ${u.circuit} · ${i.input}\n`);
			if (i.status === "untestable") process.stdout.write(`  - [untestable] ${u.circuit} · ${i.input}${i.reason ? `: ${i.reason}` : ""}\n`);
		}
} catch {}' -- "$1" 2>/dev/null || true
}
while IFS= read -r f; do
	[ -n "$f" ] && [ -f "$f" ] || continue
	# The contract and its spec: a changed spec makes the contract new again.
	spec=$(spec_of "$f")
	hash=$(hash_of "$f")
	[ -n "$hash" ] || hash=$(chash "$f" "$spec")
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
	t0=$SECONDS
	base=""
	if [ -n "$BASELINE" ] && untouched "$f" "$spec"; then base=1; fi
	# Recorded only once the check has finished, so a run cut short (hook timeout) is
	# checked again at the next stop instead of passing from then on.
	p0=${#PROBLEMS}
	n0=${#NOTICES}
	# compactc 0.36.1 writes the contract's file name, unescaped, into single-quoted strings of
	# the compiled JavaScript, which then does not load (and a crafted name lands in it as code):
	# such a contract is never compiled or run, and the message says why instead of pointing at
	# the runtime.
	case "${f##*/}" in
	*"'"*)
		PROBLEMS+="- $f: cannot test: path contains a quote ('). The Compact compiler writes the file name unescaped into the compiled JavaScript, so this contract cannot be compiled and run safely; nothing about it is known."$'\n'
		PROBLEMS+="  Next: rename the file without the quote (and update the spec's \"contract\" field if it names it); the check runs at the next stop."$'\n'
		map_entry "$f" 4 "$hash"
		finish_item
		continue
		;;
	esac
	out="$STATE/build/$ckey"
	rm -rf "${out:?}"
	code=0
	limited "$(time_left)" compile "$f" "$out" >/dev/null 2>"$RUN/compile.err" || code=$?
	if [ "$code" = 124 ]; then
		timed_out compiler || continue
		finish_item
		continue
	fi
	if [ "$code" != 0 ]; then
		PROBLEMS+="- $f: does not compile, so it was not tested ($(head -n 1 "$RUN/compile.err"))"$'\n'
		PROBLEMS+="  Next: run compact compile --skip-zk $f <out-dir> yourself to see the whole error, fix it, then let the check run again (or run /proof-kit:attack)."$'\n'
		map_entry "$f" 4 "$hash"
		unrun_now=1
		finish_item
		continue
	fi
	# One garbage-collector thread: the engine uses about half the CPU and is no slower (it
	# would start itself again with this flag; given here, it starts once). Its stdout goes
	# nowhere: this hook's stdout is the JSON Claude Code reads.
	code=0
	limited "$(time_left)" low node --single-threaded-gc "$ENGINE" attack "$out" --source "$(as_arg "$f")" ${spec:+--spec "$(as_arg "$spec")"} --json --out "$RUN/report.json" >/dev/null 2>"$RUN/attack.err" || code=$?
	if [ "$code" = 124 ]; then
		timed_out engine || continue
		finish_item
		continue
	fi
	# A verdict with no report to read is no verdict.
	if [ ! -s "$RUN/report.json" ] && [ "$code" -le 3 ]; then code=2; fi
	case "$code" in
	0 | 1 | 3)
		# The guide; when it cannot be made (exit other than 0, or 4 for an item with no guide
		# row), the result is said raw and never read as clean.
		gcode=0
		guide=$(node "$PK_PLUGIN_ROOT/scripts/next-steps.mjs" "$RUN/report.json" --hook 2>"$RUN/guide.err") || gcode=$?
		explained=1
		if [ "$gcode" != 0 ] && [ "$gcode" != 4 ]; then
			explained=""
			guide=""
		fi
		# A hidden value of the spec that no circuit read, or a value the spec shares with a
		# verifier that has nothing on chain to check it against, was not tested, though the
		# engine exits 0 for it: it blocks like an untestable input.
		unread=0
		if [ "$code" = 0 ]; then
			unread=$(printf '%s\n' "$guide" | grep -c -E '^- \[(untestable|verifier-missing)' || true)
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
			if [ "$unread" -gt 0 ] || [ -z "$explained" ]; then
				map_entry "$f" 3 "$hash"
			elif [ -n "$guide" ]; then
				map_entry "$f" 2 "$hash"
			else
				map_entry "$f" 1 "$hash"
			fi
			;;
		esac
		why_raw="next-steps.mjs exit $gcode: $(head -n 1 "$RUN/guide.err" 2>/dev/null || true)"
		case "$code" in
		0)
			if [ -z "$explained" ]; then
				PROBLEMS+="- $f: no failure reported, but the result could not be explained ($why_raw), so hidden values no circuit read and the notices to check are unknown. This is not a pass."$'\n'
				PROBLEMS+="  Next: run /proof-kit:attack on it for the full report."$'\n'
			elif [ "$unread" -gt 0 ]; then
				PROBLEMS+="- $f: no failure, but $unread value(s) were not tested"$'\n'
				PROBLEMS+="$(printf '%s\n' "$guide" | sed 's/^/  /')"$'\n'
			elif [ -n "$guide" ]; then
				NOTICES+="- $f: no failure; check these:"$'\n'"$(printf '%s\n' "$guide" | sed 's/^/  /')"$'\n'
			fi
			;;
		1 | 3)
			# shellcheck disable=SC2016 # the template literal is JavaScript, not shell
			counts=$(node -e '
const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).summary;
process.stdout.write(`${s.failures} failure(s), ${s.untestable} untestable input(s)`);' -- "$RUN/report.json" 2>/dev/null) ||
				counts="the engine exited $code (1: a failure, 3: an untestable input), and the report's summary could not be read"
			PROBLEMS+="- $f: $counts"$'\n'
			if [ -z "$explained" ]; then
				PROBLEMS+="  These findings could not be explained ($why_raw); as the engine reported them:"$'\n'
				PROBLEMS+="$(raw_findings "$RUN/report.json")"$'\n'
				PROBLEMS+="  Next: run /proof-kit:attack on it for the full report."$'\n'
			elif [ -n "$guide" ]; then
				PROBLEMS+="$(printf '%s\n' "$guide" | sed 's/^/  /')"$'\n'
			fi
			;;
		esac
		;;
	*)
		map_entry "$f" 4 "$hash"
		unrun_now=1
		PROBLEMS+="- $f: the engine could not run, so it was not tested (exit $code: $(head -n 1 "$RUN/attack.err"))"$'\n'
		# The compiler and the project's runtime must match: each compiler's output loads only
		# under one compact-runtime (compact-toolchain.txt), and a plain npm install may bring
		# a newer one.
		want=$(sed -n 's/.*compiled code expects \([0-9][0-9.a-z-]*\), runtime is \([0-9][0-9.a-z-]*\).*/\1 \2/p' "$RUN/attack.err" | head -n 1)
		if [ -n "$want" ]; then
			PROBLEMS+="  Next: the project's @midnight-ntwrk/compact-runtime is ${want#* } but the compiled contract needs ${want%% *}: run npm install @midnight-ntwrk/compact-runtime@${want%% *} in the project, then let the check run again."$'\n'
		else
			PROBLEMS+="  Next: read the engine error; if @midnight-ntwrk/compact-runtime is missing, run $(pk_runtime_install)."$'\n'
		fi
		;;
	esac
	rm -f "$RUN/report.json"
	finish_item
done <<<"$CONTRACTS"
# Recorded only once every contract was checked, so a run that left contracts for the next
# stop says the engine changed again then.
if [ -z "$DEFERRED" ]; then
	printf '%s\n' "$ENGINE_NOW" >"$STATE/engine"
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
			kept="$STATE/reports/$(contract_key "$c")/$(hash_of "$c")"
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
		live_file="$(dirname -- "$map_file")/.proofkit-cache/$(basename -- "$map_file").live.js"
		before=$(cat "$live_file" 2>/dev/null || true)
		if [ ! -f "$rep" ]; then
			if node "$PK_PLUGIN_ROOT/scripts/plan-map.mjs" --spec "$(as_arg "$spec_file")" --live \
				--out "$(as_arg "$map_file")" >/dev/null 2>&1; then
				drawn="drawn from the spec alone, every value not run yet: $pick was not tested"
			fi
		elif node "$PK_PLUGIN_ROOT/scripts/plan-map.mjs" --spec "$(as_arg "$spec_file")" "$rep" --live \
			--out "$(as_arg "$map_file")" >/dev/null 2>&1; then
			drawn="results of $pick"
		fi
		if [ -n "$drawn" ]; then
			key=$(shown_key "$spec_file")
			{ d="$spec_file" awk -F'\t' '$1 != ENVIRON["d"]' "$STATE/maps.shown" 2>/dev/null || true; printf '%s\t%s\n' "$spec_file" "$key"; } >"$RUN/maps.shown.new"
			mv "$RUN/maps.shown.new" "$STATE/maps.shown"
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
		rm -f "${m%.hash}.problems" "${m%.hash}.notices" "${m%.hash}.baseline"
	fi
done
PROBLEMS=""
NOTICES=""
BASE=""
for m in "$PEND"/*.spec "$PEND"/*.notices "$PEND"/*.problems "$PEND"/*.baseline; do
	[ -f "$m" ] || continue
	case "$m" in
	*.problems) PROBLEMS+="$(cat "$m")"$'\n' ;;
	*.baseline) BASE+="$(cat "$m")"$'\n' ;;
	*) NOTICES+="$(cat "$m")"$'\n' ;;
	esac
done
# The baseline results, for the user: said once, never a block.
if [ -n "$BASE" ]; then
	BASE="First check since proof-kit was installed in this project or its engine changed: these contracts were not changed in this session, so their results are recorded as the baseline and said here once instead of blocking. A change to one of them, or to its spec, is checked and blocks as usual; /proof-kit:attack gives the full report."$'\n'"$BASE"
fi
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
# A promise of the user's that is applied to nothing: a spec that judges no contract, or one
# that names a contract another spec judges. Said to the user (it never blocks: the contracts
# are judged by the spec the table gives them, or have none and are not this hook's to judge),
# once per set of those files and their contents (a reattempt does not record it). Worked out
# from the table of this run (not kept pending), so it goes once the specs are sorted out.
ORPHAN_KEY=""
if grep -qE '^(O|A)	' "$STATE/specs.tsv"; then
	bare=$(awk -F'\t' '$1 == "C" && $3 == "" { print $2 }' "$STATE/specs.tsv")
	files=()
	while IFS= read -r p; do
		if [ -n "$p" ]; then files+=("$p"); fi
	done < <({
		awk -F'\t' '$1 == "O" { print $2 } $1 == "A" { print $2; print $3; print $4 }' "$STATE/specs.tsv"
		printf '%s\n' "$bare"
	} | LC_ALL=C sort -u)
	ORPHAN_KEY="orphans $({
		sha_each ${files[@]+"${files[@]}"}
		grep -E '^(O|A)	' "$STATE/specs.tsv"
	} | sha /dev/stdin)"
	if grep -qxF "$ORPHAN_KEY" "$STATE/checked"; then
		ORPHAN_KEY=""
	else
		list=$(printf '%s\n' "$bare" | awk 'NF { if (++n <= 5) printf "%s%s", (n > 1 ? ", " : ""), $0 } END { if (n > 5) printf " and %d more", n - 5 }')
		pairs=$(grep -E '^(O|A)	' "$STATE/specs.tsv")
		while IFS=$'\t' read -r kind a b c; do
			case "$kind" in
			A)
				NOTICES+="- $c names $a, but $b judges it (a \"contract\" field comes before a spec beside the contract, and of two that name it the first path in sort order wins), so $c is not applied to $a."$'\n'
				NOTICES+="  Next: keep one spec per contract: merge the two, or change the \"contract\" field of one of them; the check runs at the next stop."$'\n'
				;;
			O)
				# A spec that lost a conflict is said there.
				if printf '%s\n' "$pairs" | s="$a" awk -F'\t' '$1 == "A" && $4 == ENVIRON["s"] { f = 1 } END { exit !f }'; then continue; fi
				if [ -n "$b" ]; then why="its contract field: \"$b\""; else why="no contract field"; fi
				if [ -n "$bare" ]; then
					NOTICES+="- $a judges no contract ($why), and these contracts have no spec, so this hook does not check them: $list."$'\n'
				else
					NOTICES+="- $a judges no contract ($why), so the promises in it are applied to nothing."$'\n'
				fi
				NOTICES+="  Next: move the spec beside the contract it is for, or set its \"contract\" field to that contract's path (from the spec's own folder, as ../contracts/x.compact); the check runs at the next stop."$'\n'
				;;
			esac
		done <<<"$pairs"
	fi
fi
[ -z "$MAPS" ] || MAPS="The plan map was redrawn with these results (an open page reloads by itself):"$'\n'"$MAPS"

# checked stays small: the last 8 contents per contract path and per spec, and the last 8 of
# each kind of notice key, are enough to never say a result twice in a row.
prune_checked() {
	awk '{ l[NR] = $0 } END {
		for (i = NR; i > 0; i--) {
			x = l[i]
			if (x == "" || (x in dup)) continue
			dup[x] = 1
			if (x ~ /^(skip|orphans) /) k = substr(x, 1, index(x, " "))
			else if (x ~ /^spec /) { r = substr(x, 6); k = "spec " substr(r, index(r, " ") + 1) }
			else k = substr(x, index(x, " ") + 1)
			if (++n[k] <= 8) keep[i] = 1
		}
		for (i = 1; i <= NR; i++) if (i in keep) print l[i]
	}' "$STATE/checked" >"$RUN/checked.pruned"
	mv "$RUN/checked.pruned" "$STATE/checked"
}

# A reattempt is never blocked: Claude is already continuing because this hook blocked, and a
# second block could loop. The map already shows this check; the user is told now, and the
# problems stay pending, so the next stop blocks with them unless they were fixed by then.
if [ -n "$REATTEMPT" ]; then
	rm -f "$PEND"/*.spec "$PEND"/*.notices "$PEND"/*.baseline
	NOTICES="$BASE$NOTICES"
	prune_checked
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
	[ -z "$BASE" ] || PROBLEMS+="Also, not blocking: $BASE"
	PROBLEMS+="$MAPS"
	REASON="proof-kit: changed contracts are not clean.
${PROBLEMS}Tell the user, in their words, what each item above means for their app and its next step (Means / Next). Fix the failures, or tell the user why they stay. An untestable input was not checked, so it is not a pass; say so instead of calling the contract safe. /proof-kit:attack gives the full report.
After you change a contract, compile it yourself in its own Bash call (compact compile --skip-zk <file> <out-dir>, or compactc) so you see the compiler output: this hook compiles in the background, which does not show in the transcript, and a compile check that reads the transcript (compact-core's Stop hook, when installed) counts only a compile you ran."
	# The next stop of this session with stop_hook_active is this block's reattempt.
	printf '%s' "$SESSION_ID" >"$STATE/blocked"
	node -e 'process.stdout.write(JSON.stringify({ decision: "block", reason: process.argv[1] }))' -- "$REASON"
elif [ -n "$BASE" ]; then
	[ -z "$NOTICES" ] || BASE+="Also:"$'\n'"$NOTICES"
	node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' -- \
		"proof-kit: ${BASE}${MAPS}"
elif [ -n "$NOTICES" ]; then
	node -e 'process.stdout.write(JSON.stringify({ systemMessage: process.argv[1] }))' -- \
		"proof-kit: changed contracts have no failure. Read these before relying on that:
${NOTICES}${MAPS}"
fi
if [ -n "$ORPHAN_KEY" ]; then printf '%s\n' "$ORPHAN_KEY" >>"$STATE/checked"; fi
prune_checked
rm -f "${PEND:?}"/*
exit 0
