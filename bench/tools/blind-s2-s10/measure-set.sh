#!/usr/bin/env bash
# Measure one S2–S10 blind set (docs/prereg-s2-s10.md, docs/prereg-s2-s10-addendum.md).
# Usage: SETPASS=<passphrase of this set only> bash measure-set.sh open <sN> <out-dir>   (decrypt + hash checks only)
#        bash measure-set.sh run <sN> <out-dir>                                       (no passphrase: compile, runs, seal, answer key)
# Env:
#   REPO        checkout with bench/blind-sN/ and docs/s2-s10-blind-hashes.txt (this branch)
#   ENGINE_REPO checkout of the measurement engine (3f036cb), packages/proof-kit built (npm ci && npm run build)
#   COMPACTC    compactc 0.36.0
#   WORK        scratch dir for plaintext (default /home/claude/blind-work); never inside REPO or /mnt/project-files
#   SEAL_COPY   optional dir to copy RUNS.sha256 to as soon as it is written (before HOLES.md is extracted)
# Order: hashes -> decrypt (HOLES.md excluded) -> compile -> spec name check -> 3 runs + text
#        -> RUNS.sha256 (seal) -> only then extract HOLES.md and check its hashes.
# The passphrase is read from the environment (openssl -pass env:SETPASS), never from argv.
set -euo pipefail
MODE=${1:?open or run}; S=${2:?set id like s2}; OUT=${3:?out dir}
: "${REPO:?}"; : "${ENGINE_REPO:?}"; : "${COMPACTC:?}"
WORK=${WORK:-/home/claude/blind-work}
ENGINE_SRC_WANT=cbe043f288e549fdb7f94311a6f56429d9f27507
ENGINE_BLOB_WANT=0a49e287653268de306cf07848bdac23ab4f0474
PK="$ENGINE_REPO/packages/proof-kit"
HASHES="$REPO/docs/s2-s10-blind-hashes.txt"
TOOLS="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
ts() { date -u +%Y-%m-%dT%H:%M:%S.%3NZ; }
log() { echo "$(ts) $*" | tee -a "$OUT/LOG.txt"; }
die() { log "STOP: $*"; exit 10; }

W="$WORK/$S"
log "set $S $MODE start"
# 0. engine content (checked in both modes)
src=$(git -C "$ENGINE_REPO" rev-parse HEAD:packages/proof-kit/src)
blob=$(git -C "$ENGINE_REPO" rev-parse HEAD:plugins/proof-kit/engine/proofkit.mjs)
head=$(git -C "$ENGINE_REPO" rev-parse HEAD)
dirty=$(git -C "$ENGINE_REPO" status --porcelain -- packages/proof-kit/src plugins/proof-kit/engine | wc -l)
log "engine HEAD $head src $src blob $blob dirty-files $dirty node $(node --version) lock $(sha256sum "$PK/package-lock.json" | cut -c1-64) compactc $("$COMPACTC" --version)"
[ "$src" = "$ENGINE_SRC_WANT" ] && [ "$blob" = "$ENGINE_BLOB_WANT" ] && [ "$dirty" = 0 ] || die "engine content differs from the pre-registered hashes"
[ -f "$PK/dist/cli.js" ] || die "engine not built"

if [ "$MODE" = open ]; then
: "${SETPASS:?}"
# 1. sealed archive hash
enc="$REPO/bench/blind-$S/$S-blind.tar.gz.enc"
want_enc=$(grep -E "^[0-9a-f]{64} \*$S-blind\.tar\.gz\.enc " "$HASHES" | cut -c1-64)
want_tgz=$(grep -E "^[0-9a-f]{64} \*$S-blind\.tar\.gz " "$HASHES" | cut -c1-64)
got_enc=$(sha256sum "$enc" | cut -c1-64)
log "enc sha256 $got_enc (recorded $want_enc)"
[ -n "$want_enc" ] && [ "$got_enc" = "$want_enc" ] || die "enc hash mismatch"

# 2. decrypt, then extract everything except HOLES.md
rm -rf "$W"; mkdir -p "$W/x"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$enc" -pass env:SETPASS -out "$W/$S-blind.tar.gz" || die "decrypt failed"
got_tgz=$(sha256sum "$W/$S-blind.tar.gz" | cut -c1-64)
log "tar.gz sha256 $got_tgz (recorded $want_tgz)"
[ "$got_tgz" = "$want_tgz" ] || log "NOTE: tar.gz hash differs from writer report (file hashes below decide)"
log "set $S decrypted (passphrase no longer needed)"
exit 0
fi

[ "$MODE" = run ] || die "mode must be open or run"
[ -f "$W/$S-blind.tar.gz" ] || die "not opened"
rm -rf "$W/x"; mkdir -p "$W/x"
tar -xzf "$W/$S-blind.tar.gz" -C "$W/x" --exclude='*/HOLES.md'
n_all=$(tar -tzf "$W/$S-blind.tar.gz" | grep -vc '/$')
log "archive files $n_all (HOLES.md not extracted)"
( cd "$W/x" && grep -E " \*$S-blind/" "$HASHES" | grep -v '/HOLES\.md$' | cut -d' ' -f1,2 | sed 's/ \*/  /' | sha256sum -c --quiet ) \
  && log "file hashes OK (all but HOLES.md)" || die "file hash mismatch"

# 3. compile (a failure is recorded as untestable; nothing is edited)
SET="$W/x/$S-blind"
CBASE="$PK/.proofkit-cache/blind-$S"; rm -rf "$CBASE"; mkdir -p "$CBASE"
: > "$OUT/compile.tsv"
pairs=$(cd "$SET" && ls -d */ | tr -d /)
for p in $pairs; do
  for v in holed fixed; do
    srcf=$(ls "$SET/$p/$v/"*.compact | head -1)
    if "$COMPACTC" --skip-zk "$srcf" "$CBASE/$p-$v" > "$OUT/compile-$p-$v.log" 2>&1; then r=ok; else r=fail; fi
    printf '%s\t%s\t%s\n' "$p" "$v" "$r" >> "$OUT/compile.tsv"
  done
done
log "compile: $(cut -f3 "$OUT/compile.tsv" | sort | uniq -c | tr '\n' ' ')"

# 4. spec name check (record only; specs and contracts are never edited)
node "$TOOLS/check-spec.mjs" "$SET" "$CBASE" > "$OUT/spec-check.md" || true
log "spec check written"

# 5. runs: r1 is official; r2, r3 for J6. text/ is the human report (not counted).
mkdir -p "$OUT/r1" "$OUT/r2" "$OUT/r3" "$OUT/text"
printf 'run\tpair\tversion\texit\tms\n' > "$OUT/times.tsv"
for r in 1 2 3; do
  for p in $pairs; do
    for v in holed fixed; do
      srcf=$(ls "$SET/$p/$v/"*.compact | head -1)
      if [ "$(awk -v p="$p" -v v="$v" '$1==p && $2==v {print $3}' "$OUT/compile.tsv")" != ok ]; then
        printf '%s\t%s\t%s\tcompile-fail\t-\n' "$r" "$p" "$v" >> "$OUT/times.tsv"; continue
      fi
      t0=$(date +%s%N); set +e
      node "$PK/dist/cli.js" attack "$CBASE/$p-$v" --source "$srcf" --spec "$SET/$p/privacy-spec.json" --json \
        > "$OUT/r$r/$p-$v.json" 2> "$OUT/r$r/$p-$v.err"
      ec=$?; set -e; t1=$(date +%s%N)
      printf '%s\t%s\t%s\t%s\t%s\n' "$r" "$p" "$v" "$ec" "$(( (t1 - t0) / 1000000 ))" >> "$OUT/times.tsv"
    done
  done
done
for p in $pairs; do
  for v in holed fixed; do
    srcf=$(ls "$SET/$p/$v/"*.compact | head -1)
    [ -d "$CBASE/$p-$v/contract" ] || continue
    node "$PK/dist/cli.js" attack "$CBASE/$p-$v" --source "$srcf" --spec "$SET/$p/privacy-spec.json" > "$OUT/text/$p-$v.txt" 2>&1 || true
  done
done
log "runs done"

# 6. seal before the answer key is opened
( cd "$OUT" && find r1 r2 r3 text -type f | sort | xargs sha256sum; sha256sum times.tsv compile.tsv spec-check.md ) > "$OUT/RUNS.sha256"
log "SEALED RUNS.sha256 $(sha256sum "$OUT/RUNS.sha256" | cut -c1-64) ($(wc -l < "$OUT/RUNS.sha256") files)"
if [ -n "${SEAL_COPY:-}" ]; then mkdir -p "$SEAL_COPY" && cp "$OUT/RUNS.sha256" "$SEAL_COPY/$S-RUNS.sha256" && log "seal copied to $SEAL_COPY"; fi

# 7. answer key
tar -xzf "$W/$S-blind.tar.gz" -C "$W/x" --wildcards '*/HOLES.md'
( cd "$W/x" && grep -E " \*$S-blind/.*/HOLES\.md$" "$HASHES" | cut -d' ' -f1,2 | sed 's/ \*/  /' | sha256sum -c --quiet ) \
  && log "HOLES.md opened, hashes OK" || { rm -f "$W/x"/*/*/HOLES.md; die "HOLES.md hash mismatch (answer key removed; do not analyze this set)"; }
rm -f "$W/$S-blind.tar.gz"
log "set $S run done"
