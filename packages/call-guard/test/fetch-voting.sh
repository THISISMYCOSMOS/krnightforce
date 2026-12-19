#!/bin/bash
# The voting DApp is third-party code with no licence file, so it is fetched, not committed.
# Tosin-webdev/midnight-voting-DApp @8e85260, contract and witnesses unchanged; compactc 0.37.0.
set -e
cd "$(dirname "$0")/voting"
B=https://raw.githubusercontent.com/Tosin-webdev/midnight-voting-DApp/8e85260/contract/src
curl -sfL -o voting.compact $B/voting.compact
curl -sfL -o witnesses.ts $B/witnesses.ts
${COMPACTC:-compactc} voting.compact managed/voting
