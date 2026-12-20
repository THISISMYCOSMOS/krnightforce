# README.en.md "Try it without the SDK" — author verification (2026-12-20)

**This is author verification, not an independent virtual user.** The agent that wrote `README.en.md` ran it. It does not satisfy the "fresh-context Sonnet, zero help" check of NEXT-STEPS 3b; that run is still open.

- Base: branch `claude/project-thread-m2hx9r`, HEAD `8633d48` (0.1.0) + uncommitted `README.en.md`. Node v22.23.5.
- Code check: the `js` block in `README.en.md` and the one in `README.md` were compared after removing `//` comments and `'…'` string literals: 64 lines each, 0 differing lines. Only comments and printed labels were translated (e.g. `'비공개 상태:'` → `'private state:'`).

## Build and install

```text
$ cp -r packages/call-guard /tmp/en-build
$ cd /tmp/en-build && node test/pack/build.mjs && npm pack --pack-destination /tmp/en-pack
built dist/
npm notice filename: proof-kit-call-guard-0.1.0.tgz
npm notice total files: 57
$ sha256sum /tmp/en-pack/proof-kit-call-guard-0.1.0.tgz
6e81b90fdee40a9ac5981628771c29ff6e9a7008e781b66cd4141de63806d0a9
$ mkdir /tmp/en-app && cd /tmp/en-app && npm init -y && npm install /tmp/en-pack/proof-kit-call-guard-0.1.0.tgz
found 0 vulnerabilities
$ npm ls --depth=0
`-- @proof-kit/call-guard@0.1.0
```

- 57 files = the 56 of `test/logs/pack-0.1.0.txt` + `README.en.md`. npm always includes `README*` files, so `README.en.md` ships even though `package.json` `files` lists only `README.md`.
- The snippet was written to `/tmp/en-app/try-call-guard.mjs` by extracting the single ```` ```js ```` block from `README.en.md` with a script (no hand edits).

## Run (2026-12-20T15:27Z)

```text
$ node try-call-guard.mjs cut
reconcile: []
node accepted the tx → cutting the process here
exit=1
$ node try-call-guard.mjs
reconcile: [ 'stored (landed in block 1; saved)' ]
private state: { votes: 1 } / journal: 0 entries
exit=0
$ node try-call-guard.mjs call
reconcile: []
callTx: {
  txId: 'e9e1395c213bc19c4c42810a82b3f6b647f421c2afcb572a921d8c1863b34212',
  status: 'SucceedEntirely',
  blockHeight: 2
}
private state: { votes: 2 } / journal: 0 entries
exit=0
```

Result: cut → rerun → `stored` as documented; the plain call also works. Matches the output block in `README.en.md` (the `callTx:` line is shown there on one line).

Note: after packing, two prose lines of `README.en.md` were edited (output caption, last link line). The code block was not touched, so the run above still covers it.
