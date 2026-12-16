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

# The /proof-kit:attack steps in one script, so the skill does not have to spell them out.
#   run-attack.sh <contract.compact> [--spec <privacy-spec.json>] [--out-dir <dir>]
# 1. compiles with --skip-zk (COMPACTC, compactc or `compact compile`)
# 2. checks that the project has @midnight-ntwrk/compact-runtime
# 3. runs the bundled engine: attack --json --out <out-dir>/report.json
# 4. prints whether a spec was used, first
# 5. when there are failures, writes the replay test next to the contract (export)
# 6. prints the meaning and next action per item (next-steps.mjs)
# It adds nothing to the engine: every verdict is the engine's.
# Exit (the engine's attack codes): 0 no failures and every input tested, 1 failures,
# 3 no failures but some inputs untestable (not a pass), 2 a step could not run (compiler, runtime, engine).

set -u

ROOT="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
ENGINE="$ROOT/engine/proofkit.mjs"
# pk_runtime_install: the runtime the messages ask for (compact-toolchain.txt).
# shellcheck source=SCRIPTDIR/hooks/_common.sh
source "$(dirname "${BASH_SOURCE[0]}")/hooks/_common.sh"

src=""
spec=""
out=""
while [ $# -gt 0 ]; do
	case "$1" in
	--spec)
		if [ $# -lt 2 ] || [ -z "$2" ]; then
			echo "--spec needs a value" >&2
			exit 2
		fi
		spec="$2"
		shift 2
		;;
	--out-dir)
		if [ $# -lt 2 ] || [ -z "$2" ]; then
			echo "--out-dir needs a value" >&2
			exit 2
		fi
		out="$2"
		shift 2
		;;
	-*)
		echo "unknown option: $1" >&2
		exit 2
		;;
	*)
		src="$1"
		shift
		;;
	esac
done

if [ -z "$src" ] || [ ! -f "$src" ]; then
	echo "usage: run-attack.sh <contract.compact> [--spec <privacy-spec.json>] [--out-dir <dir>]" >&2
	exit 2
fi
case "$(uname -s 2>/dev/null)" in
MINGW* | MSYS* | CYGWIN*)
	echo "STOP: native Windows is not supported; run Claude Code inside WSL."
	exit 2
	;;
esac
command -v node >/dev/null 2>&1 || {
	echo "STOP: node is not installed, so the engine cannot run. No verdict."
	exit 2
}

# compactc 0.36.1 writes the contract's file name, unescaped, into single-quoted strings of the
# compiled JavaScript, so a name with a quote compiles into code that does not load (or worse).
case "$(basename -- "$src")" in
*"'"*)
	echo "STOP: cannot test: the contract's file name contains a quote ('), which the Compact compiler writes unescaped into the compiled JavaScript. Rename the file without the quote, then run this again. No verdict."
	exit 2
	;;
esac

dir="$(cd -- "$(dirname -- "$src")" && pwd)"
name="$(basename -- "$src" .compact)"
[ -n "$out" ] || out="$dir/managed/$name"

# 1. Compile.
if [ -n "${COMPACTC:-}" ]; then
	compile=("$COMPACTC" --skip-zk "$src" "$out")
elif command -v compactc >/dev/null 2>&1; then
	compile=(compactc --skip-zk "$src" "$out")
elif command -v compact >/dev/null 2>&1; then
	compile=(compact compile --skip-zk "$src" "$out")
else
	echo "STOP: no Compact compiler found (set COMPACTC, or put compactc or compact on PATH). Nothing was run, so there is no verdict."
	exit 2
fi
mkdir -p "$out"
if ! "${compile[@]}"; then
	echo "STOP: the compile failed (error above). Fix the compile first; there is no verdict."
	exit 2
fi

# 2. Runtime, loaded by the engine from the project.
if ! node -e "require.resolve('@midnight-ntwrk/compact-runtime',{paths:[process.argv[1]]})" "$out" >/dev/null 2>&1; then
	echo "STOP: the project has no @midnight-ntwrk/compact-runtime. Run: $(pk_runtime_install), then run this again. No verdict."
	exit 2
fi

# 3. Attack. Without --spec, use the spec the Stop hook would use (spec-for.mjs: a spec whose
# "contract" field names it, else <name>.privacy-spec.json or privacy-spec.json beside the contract),
# so /proof-kit:attack and the hook judge a contract against the same promise.
if [ -z "$spec" ] && [ -e "$ROOT/scripts/hooks/spec-for.mjs" ]; then
	rel="$(node -e 'console.log(require("path").relative(process.cwd(), require("path").resolve(process.argv[1])).split(require("path").sep).join("/"))' "$src")"
	found="$(node "$ROOT/scripts/hooks/spec-for.mjs" . 2>/dev/null | c="$rel" awk -F '\t' '$1 == "C" && $2 == ENVIRON["c"] { print $3; exit }')"
	[ -n "$found" ] && spec="$found"
fi
# A spec named like an option (-lead.privacy-spec.json, as spec-for.mjs prints a root-level
# one) must reach the engine as a path.
case "$spec" in -*) spec="./$spec" ;; esac
args=(attack "$out" --source "$src" --json --out "$out/report.json")
[ -n "$spec" ] && args+=(--spec "$spec")
# One garbage-collector thread: about half the CPU, no slower (the engine would start itself
# again with this flag; given here, it starts once).
err="$(node --single-threaded-gc "$ENGINE" "${args[@]}" 2>&1 >/dev/null)"
code=$?
if [ "$code" -eq 2 ] || [ "$code" -gt 3 ] || [ ! -s "$out/report.json" ]; then
	printf '%s\n' "$err" | tail -n 5
	want="$(printf '%s' "$err" | sed -n 's/.*Version mismatch: compiled code expects \([0-9][0-9.]*\).*/\1/p' | head -n 1)"
	if [ -n "$want" ]; then
		echo "STOP: runtime version mismatch. Run: npm install @midnight-ntwrk/compact-runtime@$want, then run this again. No verdict."
	else
		echo "STOP: the engine did not finish (exit $code). Report its error above; there is no verdict."
	fi
	exit 2
fi

# 4. Spec first, then the counts.
# shellcheck disable=SC2016 # JavaScript template literals, not shell expansions
node -e '
const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const s = r.summary || {};
console.log(r.spec
  ? `spec: ${r.spec}`
  : "spec: NONE. This run was judged without the promise of the user: every direct disclosure passes as declared. Say this first.");
console.log(`report: ${process.argv[1]}`);
console.log(`failures ${s.failures} · untestable ${s.untestable} (circuits ${s.untestableCircuits}) · assumed ${s.assumed} · unchecked spec entries ${s.unchecked} · verifier missing ${s.verifierMissing}`);
' "$out/report.json"

# 5. Replay test, only when the project can run it.
has_vitest() {
	node -e 'const p=require(require("path").resolve("package.json"));const d={...p.dependencies,...p.devDependencies};process.exit(d.vitest?0:1)' 2>/dev/null
}
if [ "$code" -eq 1 ] && ! has_vitest; then
	echo "replay test: not written, the project has no vitest (npm install -D vitest, then run again to get proof-attack.test.ts)."
elif [ "$code" -eq 1 ]; then
	exp=(export "$out" --source "$src" --out "$dir/proof-attack.test.ts")
	[ -n "$spec" ] && exp+=(--spec "$spec")
	if exp_out="$(node "$ENGINE" "${exp[@]}" 2>&1)"; then
		echo "written: $dir/proof-attack.test.ts"
	else
		echo "export: some failures could not be written as a test; tell the user which, with the reason:"
		printf '%s\n' "$exp_out" | grep -i 'not written' || printf '%s\n' "$exp_out" | tail -n 5
	fi
fi

# 6. Meaning and next action per item.
echo
node "$ROOT/scripts/next-steps.mjs" "$out/report.json"
exit "$code"
