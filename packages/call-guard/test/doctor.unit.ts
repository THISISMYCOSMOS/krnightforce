// doctor (C-U4): one line per entry for pending / other network / unreadable / never sent / empty folder,
// never prints nextPrivateState, friendly errors, and the journal folder is byte-for-byte and mtime-for-mtime unchanged.
// node test/doctor.unit.ts
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileJournalStore, keyOf } from '../src/journal.ts';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'call-guard.ts');
const PW = 'correct horse battery';
const MARK = 'PRIVATE-MARKER-7f3a';
const G1 = 'aa'.repeat(32), G2 = 'bb'.repeat(32);
const tx = (c: string) => c.repeat(64);

let runs = 0;
function run(args: string[], env: Record<string, string | undefined> = { CALL_GUARD_PASSWORD: PW }) {
  runs++;
  return new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const e: NodeJS.ProcessEnv = { ...process.env }; delete e.CALL_GUARD_PASSWORD;
    for (const [k, v] of Object.entries(env)) if (v !== undefined) e[k] = v;
    const p = spawn(process.execPath, [BIN, ...args], { env: e });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ code, out, err }));
  });
}

/** Every path under dir (dir itself included) with mtime, size, mode and sha256 of the bytes. */
function snapshot(dir: string): string[] {
  const out: string[] = [];
  const walk = (p: string) => {
    const s = statSync(p);
    if (s.isDirectory()) { out.push(`${path.relative(dir, p) || '.'} dir mtime=${s.mtimeMs} mode=${s.mode}`); for (const f of readdirSync(p).sort()) walk(path.join(p, f)); }
    else out.push(`${path.relative(dir, p)} size=${s.size} mtime=${s.mtimeMs} mode=${s.mode} sha256=${createHash('sha256').update(readFileSync(p)).digest('hex')}`);
  };
  walk(dir);
  return out;
}

const base = (over: Record<string, unknown>) => ({
  contractAddress: 'c0ffee'.repeat(10), circuitId: 'voteCommit', owner: { pid: 4242, host: 'h', run: 'r' },
  prevHash: 'p', nextHash: 'n', nextPrivateState: { secret: MARK, n: 5n, bytes: new Uint8Array([1, 2, 3]) },
  createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z', ...over,
});

// --- prepared journal: pending (same network), other network, never sent, unreadable (other password), empty leftover
const root = mkdtempSync(path.join(tmpdir(), 'cg-doctor-'));
const full = path.join(root, 'full'); mkdirSync(full);
const ttl = new Date(Date.now() + 3600_000).toISOString();
const s = new FileJournalStore(full, PW);
const entry = (psid: string, over: Record<string, unknown>) => ({ ...base(over), key: keyOf('c', psid), privateStateId: psid } as any);
assert.ok(await s.create(entry('pending', { id: 'pend0001', phase: 'submitted', txIds: [tx('1')], ttl, network: G1, createdAt: '2026-12-20T00:00:01.000Z' })));
assert.ok(await s.create(entry('foreign', { id: 'frgn0001', phase: 'submitted', txIds: [tx('2')], ttl, network: G2, createdAt: '2026-12-20T00:00:02.000Z' })));
assert.ok(await s.create(entry('built', { id: 'bilt0001', phase: 'built', createdAt: '2026-12-20T00:00:03.000Z' })));
assert.ok(await new FileJournalStore(full, 'another password 123').create(entry('other-pw', { id: 'unrd0001', phase: 'submitted', txIds: [tx('3')], ttl, network: G1 })));
writeFileSync(path.join(full, `${keyOf('c', 'leftover')}.entry`), '');
const empty = path.join(root, 'empty'); mkdirSync(empty);
const nosalt = path.join(root, 'nosalt'); mkdirSync(nosalt);
writeFileSync(path.join(nosalt, `${keyOf('c', 'x')}.entry`), 'not-a-box');

// --- fake indexer on 127.0.0.1: network G1, head block 10, none of the ids found
const queries: string[] = [];
const srv = createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; });
  req.on('end', () => {
    const { query } = JSON.parse(body); queries.push(query);
    let data: any;
    if (query.includes('height: 0') && !query.includes('head:')) data = { block: { hash: G1 } };
    else if (!query.includes('head:')) data = { block: { height: 10, timestamp: Date.now(), hash: 'cc'.repeat(32) } };
    else { data = { head: { height: 10 }, at: { hash: 'cc'.repeat(32) }, g: { hash: G1 } }; for (const m of query.matchAll(/(t\d+):/g)) data[m[1]] = []; }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data }));
  });
});
await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
const indexer = `http://127.0.0.1:${(srv.address() as any).port}/api/v4/graphql`;

// --- stuck entries (damaged file / another writer, I21): broken TTL, no tx ids
const stuckDir = path.join(root, 'stuck'); mkdirSync(stuckDir);
const s2 = new FileJournalStore(stuckDir, PW);
assert.ok(await s2.create(entry('bad-ttl', { id: 'sttl0001', phase: 'submitted', txIds: [tx('4')], ttl: 'not-a-date', network: G1 })));
assert.ok(await s2.create(entry('no-ids', { id: 'snid0001', phase: 'submitted', ttl, network: G1 })));

const dirs = [full, empty, nosalt, stuckDir];
const before = dirs.map(snapshot);
const noLeak = (r: { out: string; err: string }, what: string) => {
  for (const needle of [MARK, 'nextPrivateState', 'secret', '5n']) assert.ok(!(r.out + r.err).includes(needle), `${what}: printed ${needle}`);
};
const entryLines = (out: string) => out.split('\n').filter((l) => l.startsWith('- '));

try {
  // 1. with --indexer: every entry gets exactly one line with its verdict
  {
    const r = await run(['doctor', '--journal', full, '--indexer', indexer]);
    assert.equal(r.code, 0, r.err); assert.equal(r.err, ''); noLeak(r, 'indexer run');
    const lines = entryLines(r.out);
    assert.equal(lines.length, 4, r.out);
    const one = (re: RegExp) => { const m = lines.filter((l) => re.test(l)); assert.equal(m.length, 1, `${re}: ${r.out}`); return m[0]; };
    one(/^- unreadable [0-9a-f]{12}…: .*cannot be read/);
    assert.match(one(/^- not on chain: voteCommit .*journal pend0001, submitted/), /indexer has none of its ids.*TTL /);
    assert.match(one(/^- other network: voteCommit .*journal frgn0001/), new RegExp(`network ${G2.slice(0, 12)}….*indexer is on genesis ${G1.slice(0, 12)}…; kept`));
    assert.match(one(/^- never sent: voteCommit .*journal bilt0001, built/), /owner pid 4242/);
    assert.match(r.out, /: 3 entries, 1 unreadable \(read-only\)/);
    assert.ok(queries.length >= 3, 'the indexer was asked');
    console.log('ok doctor --indexer: one line each for pending, other network, never sent, unreadable');
  }
  // 2. without --indexer: still one line each; network shown on every readable entry
  {
    const r = await run(['doctor', '--journal', full]);
    assert.equal(r.code, 0, r.err); noLeak(r, 'offline run');
    const lines = entryLines(r.out);
    assert.equal(lines.length, 4, r.out);
    assert.equal(lines.filter((l) => l.startsWith('- not checked: ')).length, 2, r.out);
    assert.ok(lines.some((l) => l.includes(`journal frgn0001`) && l.includes(`network ${G2.slice(0, 12)}…`)), r.out);
    console.log('ok doctor without --indexer: one line each, network of each entry shown, marked not checked');
  }
  // 3. unreachable indexer: no answer per entry, exit 0, no stack
  {
    const r = await run(['doctor', '--journal', full, '--indexer', 'http://127.0.0.1:1/graphql']);
    assert.equal(r.code, 0, r.err); noLeak(r, 'unreachable run');
    assert.match(r.out, /indexer network: unknown/);
    assert.equal(entryLines(r.out).filter((l) => l.startsWith('- no answer: ')).length, 2, r.out);
    console.log('ok doctor with an unreachable indexer: "no answer" per sent entry, exit 0');
  }
  // 4. empty folder: one line, no salt file created
  {
    const r = await run(['doctor', '--journal', empty]);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(entryLines(r.out), ['- nothing journaled: no unsettled calls. Private state and chain agree as far as this journal knows.']);
    assert.ok(!existsSync(path.join(empty, 'salt')), 'doctor wrote a salt file');
    console.log('ok doctor on an empty folder: one "nothing journaled" line, no salt written');
  }
  // 5. folder with entries but no salt: unreadable, salt not created
  {
    const r = await run(['doctor', '--journal', nosalt]);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(entryLines(r.out).map((l) => l.replace(/[0-9a-f]{12}…/, 'K')), ['- unreadable K: the folder has no salt file, so it cannot be decrypted']);
    assert.ok(!existsSync(path.join(nosalt, 'salt')));
    console.log('ok doctor on entries without a salt file: unreadable, no salt written');
  }
  // 6. friendly errors, nonzero exit, no stack trace
  {
    const noStack = (r: { out: string; err: string }) => assert.ok(!/\n\s+at |Error:/.test(r.err + r.out), `stack trace: ${r.err}`);
    let r = await run(['doctor', '--journal', full], { CALL_GUARD_PASSWORD: 'short' });
    assert.equal(r.code, 2); noStack(r); assert.match(r.err, /CALL_GUARD_PASSWORD is 5 characters; journal passwords are at least 12/);
    r = await run(['doctor', '--journal', full], {});
    assert.equal(r.code, 2); noStack(r); assert.match(r.err, /set CALL_GUARD_PASSWORD/);
    r = await run(['doctor']);
    assert.equal(r.code, 2); noStack(r); assert.match(r.err, /usage: CALL_GUARD_PASSWORD=.* npx call-guard doctor --journal <dir>/);
    r = await run(['doctor', '--journal', '--indexer', indexer]);
    assert.equal(r.code, 2); assert.match(r.err, /usage:/);
    r = await run(['--help']);
    assert.equal(r.code, 0); assert.match(r.out, /npx call-guard doctor/);
    const missing = path.join(root, 'missing');
    r = await run(['doctor', '--journal', missing]);
    assert.equal(r.code, 2); noStack(r); assert.match(r.err, /no journal folder at .*nothing was created/);
    assert.ok(!existsSync(missing), 'doctor created the folder');
    r = await run(['doctor', '--journal', full], { CALL_GUARD_PASSWORD: 'wrong password but long' });
    assert.equal(r.code, 0); noLeak(r, 'wrong password run');
    assert.equal(entryLines(r.out).filter((l) => l.startsWith('- unreadable ')).length, 4, r.out);
    console.log('ok short/missing password, bad usage, missing folder: friendly message, exit 2, no stack; wrong password: all unreadable');
  }
  // 6b. stuck entries: one line each naming why, with the discard(key, { force: true, reason }) hint and the key
  {
    const r = await run(['doctor', '--journal', stuckDir, '--indexer', indexer]);
    assert.equal(r.code, 0, r.err); noLeak(r, 'stuck run');
    const lines = entryLines(r.out);
    assert.equal(lines.length, 2, r.out);
    assert.match(lines.find((l) => l.includes('sttl0001'))!, new RegExp(`^- stuck: .*unparseable TTL.*guard\\.discard\\('${keyOf('c', 'bad-ttl')}', \\{ force: true, reason: '<why>' \\}\\)`));
    assert.match(lines.find((l) => l.includes('snid0001'))!, new RegExp(`^- stuck: .*without tx ids.*guard\\.discard\\('${keyOf('c', 'no-ids')}', \\{ force: true`));
    console.log('ok doctor on stuck entries (broken TTL, no tx ids): one line each with the reason and the discard(key, { force: true, reason }) hint');
  }
  // 7. read-only: every file and folder under each journal has the same bytes, size, mode and mtime as before
  {
    const after = dirs.map(snapshot);
    for (let i = 0; i < dirs.length; i++) assert.deepEqual(after[i], before[i], `${dirs[i]} changed`);
    const n = before.reduce((a, b) => a + b.length, 0);
    console.log(`ok read-only: ${n} paths in 4 journal folders unchanged (sha256, size, mode, mtime) after ${runs} doctor runs`);
  }
} finally { srv.close(); }
