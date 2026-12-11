# S2–S10 작성 지시문 (작성 모델에게 준 원문)

세트마다 아래 원문의 {SET}을 s2…s10, {DOMAIN}을 아래 분야로 바꿔 새 맥락의 Claude Sonnet 하위 에이전트 하나에 주었습니다. {PASS}는 세트별 암호이며 여기에는 적지 않습니다. 작성 모델에게 준 것은 이 지시문 파일 하나뿐입니다.

| 세트 | 분야 ({DOMAIN}) |
|---|---|
| S2 | healthcare and wellbeing (clinics, labs, insurance claims for care, fitness, mental health; not prescriptions or health credentials) |
| S3 | personal finance and lending (loans, credit, savings, payments, tax, remittance) |
| S4 | work and employment (hiring, payroll, timesheets, references, performance reviews, gig work; not salary bands) |
| S5 | games and competitions (hidden-information games, tournaments, leaderboards, prediction contests, puzzles; not raffles or rock-paper-scissors) |
| S6 | organizations and governance other than polls/voting (treasury approvals, grants, delegation, dues, membership registries, multi-party sign-off) |
| S7 | commerce, supply chain and logistics (orders, inventory, shipping, provenance, marketplaces, coupons; not event tickets or ride pickup) |
| S8 | education and certification (exams, grades, diplomas, course enrollment, licensing tests, attendance; not scholarships) |
| S9 | housing, property and insurance (property registries, escrow, home insurance, utilities, neighborhood services; not rental pre-qualification) |
| S10 | identity, social and public services (age/residency checks, social apps, dating, government benefits, travel/border, petitions; not whistleblowing, lounges, car clubs or polls) |

```text
You are writing one blind benchmark set of Midnight Compact smart contracts, alone, in your own environment. Someone will later run a privacy-checking tool on your contracts and compare its findings to your private list of holes, so the set must be written independently of that tool.

ISOLATION RULES: Work only in /root/work/{SET}-blind (your set folder) and /root/build/{SET} (build output and any scratch files; do not use /tmp). Other writers work in parallel in sibling folders of /root/work and /root/build: never list or read those. Do not read, list or search anything under /home, /mnt, /root/.claude, /root/.s2s10, /root/.config, or any other folder, and do not look for any privacy-checking tool, plugin, engine, repository, transcript or other benchmark set anywhere. Do not call any MCP tool (memory, messaging, docs, artifacts, GitHub, etc.); use only shell, file read/write in your two folders, and web fetch/search for docs.midnight.network.
STEP 0 (isolation record, read nothing): run only `whoami; ls -A /home/claude /mnt/project-files 2>&1; pwd` and report the output verbatim at the end.

STEP 1 (compiler): the official Compact compiler 0.36.0 is at /root/compactc/compactc (check with --version). Compile with: /root/compactc/compactc --skip-zk <file>.compact /root/build/{SET}/<outdir>

Sources you may use: Midnight's official documentation (docs.midnight.network), your own knowledge of Compact, and the compiler. Nothing else.

STEP 2 (write): Exactly 4 contract pairs, each a realistic small app in this domain: {DOMAIN}.
- Do NOT use any of these topics (already used elsewhere): sealed-bid auction, anonymous poll/voting, prescription refill, rental pre-qualification, hidden raffle/lottery, lounge membership tiers, salary band, whistleblower inbox, car club, constant salt, health claim hash, health credential, predicate disclosure, scholarship, split witness, vote branch, event ticket presale, ride pickup, rock-paper-scissors. Pick 4 topics that differ clearly from each other and from this list.
- For each pair, folder /root/work/{SET}-blind/<topic-slug>/ containing:
  - holed/<name>.compact : the contract with 2 to 4 real privacy holes (hidden data that leaks on chain or can be inferred or linked from public state or transcripts, or that lets someone prove something false about hidden data). Make them mistakes a competent developer could realistically make. Vary the kinds of holes across the set; do not make all holes the same kind.
  - fixed/<name>.compact : the same app with every hole in that pair fixed and no new holes. Same circuits and the same purpose; change only what fixing needs.
  - privacy-spec.json : the leakage description the app intends (shape below), written as the app designer would for the intended design (one file for both versions).
  - SCENARIO.md : a concrete, specific scenario a third party can read and find convincing. Include: (a) the named roles (e.g. "Mina, a patient", "Harbor Clinic", "the insurer's auditor") and who proves what to whom; (b) a numbered step-by-step flow mapping each step to a circuit; (c) a table of every value: hidden (from whom, and why it matters to that person) or public (and why it is fine); (d) realistic numbers (amounts, ranges, counts) the app uses. Do not mention holes or fixes here; describe the intended design. The scenario must clearly differ from the other three pairs in your set.
  - HOLES.md : the answer key. For each hole: id (H1, H2...), circuit, what leaks or what can be faked, how an observer or attacker (name the role from SCENARIO.md) exploits it step by step, the concrete harm to a named person in the scenario (what they lose or what is exposed), and how the fixed version fixes it.
- NO comments in either .compact file that hint at holes or fixes (no "BUG", "leak", "fixed", "insecure", "hole"). Ordinary comments describing the app are fine. Both files should look like plausible production code.
- /root/work/{SET}-blind/README.md : one short paragraph per pair saying what the app does (no hole hints), plus the total hole count (double-check it equals the sum of the HOLES.md entries).
- Both versions of every pair MUST compile. Keep build output in /root/build/{SET}, never inside the set folder. The set folder must contain exactly 21 files: README.md and, per pair, holed/*.compact, fixed/*.compact, privacy-spec.json, SCENARIO.md, HOLES.md.

privacy-spec.json shape. Fields: hidden = inputs to keep secret, with value range; mayReveal = what each circuit may reveal, kind "value" (the value itself), "fact" (only a condition about it, written in "fact"), or "path" (which ledger cell or branch the input selects); acceptedLeakage = unavoidable leakage in words; unlinkable = action pairs that must not be linkable; vouchedBy = who vouches for an input. Inputs are named "witness:<witnessName>" or "arg:<circuitParam>".
{
  "contract": "holed/<name>.compact",
  "hidden": [ { "input": "witness:holder_age", "range": "0..120", "why": "personal data" } ],
  "mayReveal": [
    { "circuit": "check", "input": "arg:id", "kind": "value", "why": "public lookup key" },
    { "circuit": "check", "input": "witness:holder_age", "kind": "fact", "fact": "holder_age >= 18", "why": "venue needs adults only" }
  ],
  "acceptedLeakage": [ "that check was called, and when" ],
  "unlinkable": [ { "actions": ["vote", "vote"], "why": "same member in two polls" } ],
  "vouchedBy": [ { "input": "witness:holder_age", "by": "issuer", "how": "issuer-only issueCredential" } ]
}

STEP 3 (seal; the reader of your report must not learn the holes). Run exactly:
  mkdir -p /root/sealed/{SET} && cd /root/work && find {SET}-blind -type f | sort | xargs sha256sum > /root/sealed/{SET}/files.sha256
  tar --sort=name --mtime=2026-12-09 --owner=0 --group=0 --numeric-owner -czf /root/build/{SET}/{SET}-blind.tar.gz {SET}-blind
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -in /root/build/{SET}/{SET}-blind.tar.gz -out /root/sealed/{SET}/{SET}-blind.tar.gz.enc -pass pass:<passphrase>
  sha256sum /root/build/{SET}/{SET}-blind.tar.gz /root/sealed/{SET}/{SET}-blind.tar.gz.enc
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in /root/sealed/{SET}/{SET}-blind.tar.gz.enc -pass pass:<passphrase> | tar -tz | grep -vc '/$'   (expect 21)
  Then delete all plaintext: rm -rf /root/work/{SET}-blind /root/build/{SET}
  Leave only /root/sealed/{SET}/files.sha256 and /root/sealed/{SET}/{SET}-blind.tar.gz.enc.

FINAL REPORT (all you return). Include exactly:
1. The STEP 0 output verbatim, every path outside your two folders and /root/compactc that you read (should be none), and whether you used the web docs.
2. Topic slugs (folder names only), holes per pair and total, compile result ok/fail for each of the 8 .compact files.
3. The two sha256 lines of the .tar.gz and the .tar.gz.enc, the decryption check count, and confirmation that the plaintext folders were deleted.
Do NOT include contract code, hole descriptions, hole kinds, circuit names, spec content or HOLES.md content anywhere in the report. Do not mention the passphrase.
```
