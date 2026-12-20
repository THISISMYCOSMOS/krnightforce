// Mutation check (C-A3): apply each sabotage listed in docs/INVARIANTS.md ("무작위 시나리오" section) to a TEMPORARY
// COPY of src/ + test/, run the test suite in the copy, and count how many are caught (some test fails).
// The real src/ is never touched.
//
//   node test/mutants.ts                 # copy the working tree
//   node test/mutants.ts --ref HEAD      # copy src/ + test/ as committed at a git ref (reproducible while src/ is being edited)
//   node test/mutants.ts --log test/logs/mutants.txt   # also write the report there
//   node test/mutants.ts --only M3,M7    # run a subset
//
// Rules:
//  - Each mutation is a list of exact text replacements. A replacement whose text is not found EXACTLY ONCE is an ERROR
//    (the mutation is not counted as caught), so a moved line can never pass as "caught".
//  - As in INVARIANTS.md, the runtime decision check is switched off for every mutation (its CALL in guard.ts is removed;
//    checkDecision itself stays, so its own prop test still passes). Otherwise the runtime check, not the tests, would
//    stop most of these. Other runtime checks stay unless the mutation itself removes them (noted per mutation).
//  - The unmutated copy must pass first (baseline); otherwise the run stops with an error.
//  - A test that times out counts as a failure (caught), and is marked "timeout".
//  - M1–M12 are the twelve named in INVARIANTS.md; C-A3 counts only those. X1–X21 are extra probes (reported apart).
import { mkdtempSync, cpSync, readFileSync, writeFileSync, symlinkSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const REF = opt('--ref');
const LOG = opt('--log');
const ONLY = opt('--only')?.split(',').map((s) => s.trim());
const TIMEOUT_MS = Number(opt('--timeout') ?? 180_000);

// The behavioural part of `npm test` (browser-bundle.check and tsc check bundling/types, not behaviour).
const TESTS = ['test/hash.unit.ts', 'test/journalable.unit.ts', 'test/settle.unit.ts', 'test/journal.unit.ts', 'test/journal-xproc.unit.ts', 'test/twoproc/repro-empty-create.ts', 'test/twoproc/repro-stale-remove.ts', 'test/idb.unit.ts', 'test/calltx.unit.ts', 'test/invariants.prop.ts'];

interface Patch { file: string; from: string; to: string }
// alt: other patch sets for the SAME sabotage when the code around it changed (tried in order if `patches` does not fit).
interface Mutation { id: string; name: string; inv: string; patches: Patch[]; alt?: Patch[][]; note?: string }

const G = 'src/guard.ts', D = 'src/core/decide.ts';
const NO_CHECK_DECISION: Patch = { file: G, from: '    checkDecision(e, o, d, margin, fastDrop);\n', to: '' };

const MUTATIONS: Mutation[] = [
  { id: 'M1', name: 'TTL 전에 버리기 (빈 답이면 시간과 상관없이 버림)', inv: 'I1', patches: [
    { file: D, from: '  if (late) {\n    return { outcome: \'dropped\'', to: '  if (true) {\n    return { outcome: \'dropped\'' }] },
  { id: 'M2', name: '여유 0 (TTL + 0으로 판정)', inv: 'I1', patches: [
    { file: D, from: 'const deadline = new Date(e.ttl).getTime() + marginMs;', to: 'const deadline = new Date(e.ttl).getTime() + 0;' }] },
  { id: 'M3', name: '덮어쓰기 (저장 상태가 바뀌었어도 conflict 없이 저장)', inv: 'I2', patches: [
    { file: D, from: 'if (o.storedHash !== e.prevHash) return { outcome: \'conflict\'', to: 'if (false) return { outcome: \'conflict\'' }] },
  { id: 'M4', name: '답 없을 때 버리기 (체인 무응답 = dropped)', inv: 'I7', patches: [
    { file: D, from: 'if (!o.chain.ok) return { outcome: \'offline\', action: \'none\',', to: 'if (!o.chain.ok) return { outcome: \'dropped\', action: \'delete\',' }] },
  { id: 'M5', name: 'FailFallible·FailEntirely 저장', inv: 'I8', patches: [
    { file: D, from: 'if (found.status === \'FailEntirely\') {', to: 'if (found.status === \'FailEntirely\' && false) {' },
    { file: D, from: 'if (found.status === \'FailFallible\') return { outcome: \'undecidable\', action: \'none\',', to: 'if (found.status === \'FailFallible\' && false) return { outcome: \'undecidable\', action: \'none\',' },
    // storedHash is read only for SucceedEntirely; read it for every found status so the save path is reached as written
    { file: G, from: "storedHash: c.ok && c.answer.found?.status === 'SucceedEntirely' ?", to: 'storedHash: c.ok && c.answer.found ?' }],
    // F2 (I26): the stored state is read in a block that first checks the journalable range
    alt: [[
      { file: D, from: 'if (found.status === \'FailEntirely\') {', to: 'if (found.status === \'FailEntirely\' && false) {' },
      { file: D, from: 'if (found.status === \'FailFallible\') return { outcome: \'undecidable\', action: \'none\',', to: 'if (found.status === \'FailFallible\' && false) return { outcome: \'undecidable\', action: \'none\',' },
      { file: G, from: "if (c.ok && c.answer.found?.status === 'SucceedEntirely') {", to: 'if (c.ok && c.answer.found) {' }]],
    note: 'FailEntirely·FailFallible이 SucceedEntirely와 같은 길(저장)로 감' },
  { id: 'M6', name: '다른 망 버리기 (망 비교 없앰)', inv: 'I14', patches: [
    { file: D, from: 'if (e.network && o.chain.network && e.network !== o.chain.network) {', to: 'if (false) {' }] },
  { id: 'M7', name: '저장 전 삭제 (일지 지운 뒤 저장)', inv: 'I5', patches: [
    { file: G,
      from: "    if (d.action === 'save') {\n      await ps(e.contractAddress).set(e.privateStateId, e.nextPrivateState);\n      invariant(stateHash(await ps(e.contractAddress).get(e.privateStateId)) === e.nextHash, 'I5', 'private state not saved, journal entry kept');\n    }\n    if (d.action !== 'none') await journal.remove(e.key, e.id);\n",
      to: "    if (d.action !== 'none') await journal.remove(e.key, e.id);\n    if (d.action === 'save') {\n      await ps(e.contractAddress).set(e.privateStateId, e.nextPrivateState);\n      invariant(stateHash(await ps(e.contractAddress).get(e.privateStateId)) === e.nextHash, 'I5', 'private state not saved, journal entry kept');\n    }\n" }] },
  { id: 'M8', name: 'submitting 쓰기 빼기 (메모리만 바꾸고 노드로 보냄)', inv: 'I3', patches: [
    { file: G,
      from: "        await update(entry, { phase: 'submitting', txIds: info.txIds, ttl });\n        checkSubmittable(await journal.get(key), entry.id, info.txIds, ttl);\n",
      to: "        Object.assign(entry, { phase: 'submitting', txIds: info.txIds, ttl });\n" }],
    note: '제출 직전 runtime 검사(checkSubmittable) 호출도 같이 뺌' },
  { id: 'M9', name: '전송 오류 뒤 버리기 (제출 호출이 던지면 바로 지움)', inv: 'I1', patches: [
    { file: G, from: 'if (isPreSubmit(entry) || (rejected && fastDrop)) {', to: 'if (true) {' }] },
  { id: 'M10', name: 'update 순서 되돌리기 (메모리 먼저, 일지 쓰기 나중)', inv: 'I19', patches: [
    { file: G, from: '    await journal.put(next);\n    Object.assign(e, next);\n', to: '    Object.assign(e, next);\n    await journal.put(next);\n' }] },
  { id: 'M11', name: '착지 안 한 resolve (체인 상태 검사 없앰)', inv: 'I11', patches: [
    { file: G, from: "if (s !== 'SucceedEntirely' && s !== 'FailFallible') throw", to: 'if (false) throw' }] },
  { id: 'M12', name: '같은 망 discard (망 검사 없앰)', inv: 'I14', patches: [
    { file: G, from: 'if (!e.network || e.network === here) throw', to: 'if (false) throw' }],
    // after discard(key, { force }) was added (T10): the foreign-network branch is taken for every readable entry
    alt: [[{ file: G, from: '    if (e.network && e.network !== here) {\n      await journal.remove(key, e.id);', to: '    if (true) {\n      await journal.remove(key, e.id);' }]] },

  // Extra probes (not part of the 12).
  { id: 'X1', name: 'id 조건 없는 remove (MemoryJournalStore가 남의 항목도 지움)', inv: 'I9', patches: [
    { file: 'src/journal/memory.ts', from: 'if (id !== undefined) {', to: 'if (false) {' }] },
  { id: 'X2', name: '16진수 아닌 거래 번호 받기', inv: 'I21', patches: [
    { file: G, from: 'const txIds = (info.txIds ?? []).map(normTxId);', to: 'const txIds = (info.txIds ?? []).map((t: any) => (t == null ? null : String(t)));' },
    { file: 'src/core/invariants.ts', from: "  invariant(txIds.every((t) => normTxId(t) === t), 'I21',", to: "  invariant(true, 'I21'," }],
    note: 'runtime I21 검사도 같이 끔' },
  { id: 'X3', name: '사건·오류에 nextPrivateState 흘림', inv: 'I25', patches: [
    { file: 'src/core/types.ts', from: "'createdAt', 'updatedAt'] as const", to: "'createdAt', 'updatedAt', 'nextPrivateState'] as const" }] },
  { id: 'X4', name: 'resolve 저장 뒤 다시 읽기 빼기', inv: 'I5', patches: [
    { file: G, from: "      invariant(stateHash(await ps(e.contractAddress).get(e.privateStateId)) === want, 'I5', 'resolve: private state not saved, journal entry kept');\n", to: '' }] },
  { id: 'X5', name: '답에 망이 없어도 받기 (look의 망 검사 없앰)', inv: 'I14', patches: [
    { file: G, from: "      if (e.network && !answer.network) return { ok: false, why: 'the chain reader gave no network (genesis hash) with its answer' };\n", to: '' }] },
  { id: 'X6', name: '한 키에 두 정리자 (Node 프로세스 안 잠금 없앰)', inv: 'I18', patches: [
    { file: 'src/lock/owner.ts', from: '      if (HELD.has(key)) return BUSY;\n', to: '' }] },
  { id: 'X7', name: 'H2 ≥ H1 무시', inv: 'I1', patches: [
    { file: 'src/chain/indexer.ts', from: 'if (!Number.isSafeInteger(h2) || h2 < h1) throw', to: 'if (false) throw' }] },
  { id: 'X8', name: 'H1 블록 해시 비교 무시', inv: 'I1/I14', patches: [
    { file: 'src/chain/indexer.ts', from: 'if (hashOf(d.at, `block ${h1}`) !== hash1) throw', to: 'if (false) throw' }] },
  { id: 'X9', name: '시간을 R2(조회와 같은 요청) 뒤에 읽기', inv: 'I1', patches: [
    // re-read R1 after R2, so the time comes from a head at least as new as the lookups' (the old single-request bug)
    { file: 'src/chain/indexer.ts', from: '      return { time, found, network };', to: "      const d3 = await post('{ block { height timestamp hash } }'); const ts3 = d3?.block?.timestamp;\n      return { time: typeof ts3 === 'number' ? new Date(ts3 < 1e12 ? ts3 * 1000 : ts3) : time, found, network };" }] },
  // T10 round 2: the cross-process file journal (T3 bugs 1 and 2) and the guard's cross-process hold (I18).
  { id: 'X10', name: 'callTx가 빈 일지 파일을 id 없이 지움 (T3 버그 1의 guard 쪽)', inv: 'I6/I9', patches: [
    { file: G, from: 'if (!other) { if (attempt < 3) continue; throw', to: 'if (!other) { await journal.remove(key); continue; } if (!other) { throw' }] },
  { id: 'X11', name: 'remove의 잠금 안 id 재확인 없앰 (T3 버그 2)', inv: 'I9', patches: [
    { file: 'src/journal/file.ts', from: '      if (id !== undefined) { const cur = await this.read(key).catch(() => undefined); if (cur && cur.id !== id) return; }\n', to: '' }] },
  { id: 'X12', name: 'create를 O_EXCL 열기 + 쓰기로 되돌림 (빈 파일이 보임, T3 버그 1의 저장소 쪽)', inv: 'I6', patches: [
    { file: 'src/journal/file.ts', from: '      if (linkNew(this.file(e.key), box, true)) { syncDir(this.dir); return true; }', to: "      { let fd = -1; try { fd = openSync(this.file(e.key), 'wx'); } catch (err: any) { if (err?.code !== 'EEXIST') throw err; } if (fd >= 0) { try { writeSync(fd, box); fsyncSync(fd); } finally { closeSync(fd); } syncDir(this.dir); return true; } }" }] },
  { id: 'X13', name: 'guard가 일지의 프로세스 간 잠금(hold)을 잡지 않음', inv: 'I18', patches: [
    { file: G, from: '    const release = journal.hold ? await journal.hold(key) : null;\n    if (journal.hold && !release) return BUSY;\n', to: '    const release = null as (null | (() => Promise<void>));\n' }] },
  // F2: I26 (Fable F must-fix 1): values the journal cannot carry exactly (Map, Set, Date, class instances, ...).
  { id: 'X14', name: 'callTx가 값 범위 검사를 하지 않음 (Map·Set·Date가 든 상태를 일지에 적고 보냄)', inv: 'I26', patches: [
    { file: G, from: "      assertJournalable(prev, 'stored private state');\n", to: '' },
    { file: G, from: "      assertJournalable(next, 'nextPrivateState');\n", to: '' }] },
  { id: 'X15', name: 'settle이 범위 밖 저장 상태도 해시로 판정 (Map이 든 저장 상태를 {}로 비교)', inv: 'I26/I2', patches: [
    { file: G, from: "        try { assertJournalable(stored, 'stored private state'); storedHash = stateHash(stored); }", to: "        try { storedHash = stateHash(stored); }" }] },
  // rc3 (Fable F2 recommendations 1 and 3).
  { id: 'X16', name: "resolve('store')가 일지의 nextHash와 비교 (rc1 항목에서 저장 뒤 거짓 I5)", inv: 'I5', patches: [
    { file: G, from: '      const want = stateHash(value);\n', to: "      const want = action === 'store' ? e.nextHash ?? stateHash(value) : stateHash(value);\n" }] },
  { id: 'X17', name: '빼앗긴 hold를 제출 직전에 보지 않음 (다른 프로세스가 잡은 뒤에도 보냄)', inv: 'I18', patches: [
    { file: G, from: "        if (!held()) throw new PendingCallError(", to: "        if (false) throw new PendingCallError(" }] },
  // rc4 (Fable triage A11): account scope.
  { id: 'X18', name: '계정 범위 검사 빼기 (다른 계정 항목도 판정해 이 계정 저장소에 저장·삭제)', inv: 'I27', patches: [
    { file: D, from: "    if (o.pre !== true) throw new Error('decide: pre-submit entry needs an owner observation');\n    if (otherScope(e, o.scope)) return foreignScope(e, o);\n", to: "    if (o.pre !== true) throw new Error('decide: pre-submit entry needs an owner observation');\n" },
    { file: D, from: "  if (o.pre !== false) throw new Error('decide: submitted entry needs a chain observation');\n  if (otherScope(e, o.scope)) return foreignScope(e, o);\n", to: "  if (o.pre !== false) throw new Error('decide: submitted entry needs a chain observation');\n" },
    { file: G, from: "      const c = other ? { ok: false as const, why: 'entry of another account' } :", to: "      const c = false ? { ok: false as const, why: 'entry of another account' } :" }],
    note: 'decide의 두 범위 검사와 settle의 다른 계정 조회 생략을 같이 뺌(resolve·discard 거부는 그대로)' },
  // rc5 (Fable F4 must-fix 1, recommendations 2 and 3).
  { id: 'X19', name: '올림 검사가 옛 항목 읽기 실패를 "없음"으로 삼킴 (rc4의 .catch(() => null))', inv: 'I6/I27', patches: [
    { file: G, from: '      const legacy = await journal.get(keyOf(contractAddress, privateStateId)); // throws: blocked until fixed or discarded', to: '      const legacy = await journal.get(keyOf(contractAddress, privateStateId)).catch(() => null);' }] },
  { id: 'X20', name: 'callInfo가 깨진 세부 정보에서 던짐 (rc4 꼴: 저장됐는데 offline으로 알림)', inv: 'I19', patches: [
    { file: G, from: '    } catch { return \'\'; }\n  }\n', to: '    } catch (err) { throw err; }\n  }\n' },
    { file: G, from: "      const segs = Array.isArray(f.segments) ? f.segments.filter((g: any) => g && typeof g === 'object' && (typeof g.id === 'number' || typeof g.id === 'string') && typeof g.success === 'boolean') : [];", to: "      const segs: any[] = (f.segments as any) ?? [];" },
    { file: G, from: "      const cls = Array.isArray(f.calls) ? f.calls.filter((c: any) => c && typeof c === 'object' && typeof c.address === 'string' && c.address) : [];", to: "      const cls: any[] = (f.calls as any) ?? [];" }] },
  { id: 'X21', name: 'force만으로 다른 계정 항목을 지움 (allowOtherScope 확인 빼기)', inv: 'I27', patches: [
    { file: G, from: '    if (otherScope(e, scope) && !(opts?.force && opts.allowOtherScope === true)) throw', to: '    if (otherScope(e, scope) && !opts?.force) throw' }] },
];

// ---------------------------------------------------------------------------------------------------------------

const out: string[] = [];
const say = (s = '') => { out.push(s); console.log(s); };

function git(...a: string[]) { return execFileSync('git', a, { cwd: PKG, encoding: 'utf8' }).trim(); }

function makeCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'call-guard-mutants-'));
  if (REF) {
    // git archive of src/ and test/ at REF (paths relative to the package dir)
    const tar = execFileSync('git', ['archive', '--format=tar', REF, '--', 'src', 'test'], { cwd: PKG, maxBuffer: 1 << 30 });
    execFileSync('tar', ['-x', '--exclude=test/devnet', '--exclude=test/voting', '--exclude=test/logs', '-C', dir], { input: tar });
  } else {
    cpSync(join(PKG, 'src'), join(dir, 'src'), { recursive: true });
    cpSync(join(PKG, 'test'), join(dir, 'test'), { recursive: true, filter: (p) => !/\/test\/(devnet|voting|logs)(\/|$)|node_modules/.test(p) });
  }
  for (const f of ['package.json', 'tsconfig.core.json']) if (existsSync(join(PKG, f))) cpSync(join(PKG, f), join(dir, f));
  symlinkSync(join(PKG, 'node_modules'), join(dir, 'node_modules'), 'dir');
  return dir;
}

interface Run { file: string; ok: boolean; timeout: boolean; ms: number; first: string }

function runOne(dir: string, file: string): Promise<Run> {
  return new Promise((res) => {
    const t = performance.now();
    const p = spawn(process.execPath, [file], { cwd: dir, env: { ...process.env, FORCE_COLOR: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    p.stdout.on('data', (d) => { buf += d; }); p.stderr.on('data', (d) => { buf += d; });
    let timeout = false;
    const timer = setTimeout(() => { timeout = true; p.kill('SIGKILL'); }, TIMEOUT_MS);
    p.on('close', (code) => {
      clearTimeout(timer);
      const ok = code === 0 && !timeout;
      const lines = buf.split('\n').map((l) => l.trim()).filter(Boolean);
      // the first line that tells why: "not ok", an Error, an invariant name; else the last line
      // ("ok ..." lines are passing tests, even when their title contains a word like "failed")
      const bad = lines.filter((l) => !/^ok\b/.test(l) && !/^seen:|^at |^\^|^node:internal/.test(l));
      const first = ok ? '' : (bad.find((l) => /^not ok|^FAIL|Error\b|violated|counterexample|Property failed/i.test(l)) ?? bad.at(-1) ?? lines.at(-1) ?? `exit ${code}`);
      const idx = lines.indexOf(first), lastOk = lines.slice(0, idx < 0 ? lines.length : idx).filter((l) => /^ok\b/.test(l)).at(-1);
      const why = `${first.slice(0, 200)}${lastOk ? `  [last passing: ${lastOk.slice(0, 90)}]` : ''}`;
      res({ file, ok, timeout, ms: performance.now() - t, first: timeout ? `timeout after ${TIMEOUT_MS} ms` : why });
    });
  });
}

async function runSuite(dir: string) { const r: Run[] = []; for (const f of TESTS) r.push(await runOne(dir, f)); return r; }

function apply(dir: string, m: Mutation): { restore: () => void; error?: string; variant?: number } {
  const sets = [m.patches, ...(m.alt ?? [])];
  let first: { restore: () => void; error?: string } | undefined;
  for (let i = 0; i < sets.length; i++) {
    const r = applySet(dir, sets[i]);
    if (!r.error) return { ...r, variant: i };
    first ??= r;
  }
  return first!;
}

function applySet(dir: string, patches: Patch[]): { restore: () => void; error?: string } {
  const orig = new Map<string, string>();
  const restore = () => { for (const [f, s] of orig) writeFileSync(join(dir, f), s); };
  for (const p of [NO_CHECK_DECISION, ...patches]) {
    const path = join(dir, p.file);
    if (!orig.has(p.file)) orig.set(p.file, readFileSync(path, 'utf8'));
    const cur = readFileSync(path, 'utf8');
    const n = cur.split(p.from).length - 1;
    if (n !== 1) { restore(); return { restore, error: `patch site found ${n} times in ${p.file}: ${JSON.stringify(p.from.slice(0, 80))}` }; }
    writeFileSync(path, cur.replace(p.from, () => p.to));
  }
  return { restore };
}

async function main() {
  const head = git('rev-parse', '--short', 'HEAD');
  const src = REF ? `git ${REF} (${git('rev-parse', '--short', REF)})` : `working tree at ${head}${git('status', '--porcelain', '--', 'src', 'test').length ? ' (uncommitted changes in src/ or test/)' : ' (clean)'}`;
  say(`call-guard mutation check (C-A3), ${new Date().toISOString()}`);
  say(`source: ${src}; node ${process.version}; tests: ${TESTS.map((t) => t.replace('test/', '')).join(', ')}`);
  say(`every mutation also removes the checkDecision(...) call in src/guard.ts (runtime check off, as in INVARIANTS.md)`);
  const dir = makeCopy();
  say(`copy: ${dir} (real src/ untouched)`);
  say();
  let exitCode = 0;
  try {
    const base = await runSuite(dir);
    say(`baseline (unmutated copy): ${base.map((r) => `${r.file.replace('test/', '')} ${r.ok ? 'ok' : 'FAIL'} ${(r.ms / 1000).toFixed(1)}s`).join(', ')}`);
    if (base.some((r) => !r.ok)) {
      for (const r of base.filter((r) => !r.ok)) say(`  baseline failure ${r.file}: ${r.first}`);
      say('ERROR: the unmutated copy does not pass; no mutation result would mean anything.');
      exitCode = 2; return;
    }
    say();
    const res: { m: Mutation; status: 'caught' | 'SURVIVED' | 'ERROR'; runs?: Run[]; error?: string }[] = [];
    for (const m of MUTATIONS.filter((m) => !ONLY || ONLY.includes(m.id))) {
      const a = apply(dir, m);
      if (a.error) { res.push({ m, status: 'ERROR', error: a.error }); say(`${m.id} [${m.inv}] ${m.name}: ERROR ${a.error}`); continue; }
      let runs: Run[];
      try { runs = await runSuite(dir); } finally { a.restore(); }
      const failed = runs.filter((r) => !r.ok);
      const status = failed.length ? 'caught' : 'SURVIVED';
      res.push({ m, status, runs });
      say(`${m.id} [${m.inv}] ${m.name}${a.variant ? ` (patch site: alt ${a.variant})` : ''}: ${status}${failed.length ? ` by ${failed.map((r) => r.file.replace('test/', '') + (r.timeout ? '(timeout)' : '')).join(', ')}` : ''}${m.note ? `  (${m.note})` : ''}`);
      for (const r of failed) say(`    ${r.file.replace('test/', '')}: ${r.first}`);
    }
    // the copy must be back to the baseline after all patches were undone
    const after = await runSuite(dir);
    say();
    say(`after restoring the copy: ${after.every((r) => r.ok) ? 'all pass' : 'FAIL ' + after.filter((r) => !r.ok).map((r) => r.file).join(', ')}`);
    const named = res.filter((r) => r.m.id.startsWith('M')), extra = res.filter((r) => r.m.id.startsWith('X'));
    const count = (l: typeof res) => `${l.filter((r) => r.status === 'caught').length}/${l.length} caught` + (l.some((r) => r.status !== 'caught') ? ` (not caught: ${l.filter((r) => r.status !== 'caught').map((r) => `${r.m.id} ${r.status}`).join(', ')})` : '');
    say(`RESULT named (INVARIANTS.md, 12): ${count(named)}`);
    if (extra.length) say(`RESULT extra probes: ${count(extra)}`);
    if (res.some((r) => r.status !== 'caught') || !after.every((r) => r.ok)) exitCode = 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (LOG) { mkdirSync(dirname(resolve(PKG, LOG)), { recursive: true }); writeFileSync(resolve(PKG, LOG), out.join('\n') + '\n'); }
    process.exitCode = exitCode;
  }
}

await main();
