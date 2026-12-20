// T9 demo page. Adapted copy of test/browser-devnet/page.ts (B4, 11/11 PASS): the same real midnight-js 6 providers,
// the same voting contract and the same call-guard browser entry, plus a large on-screen panel for the recording.
// Differences from the B4 page (B4 files are not changed):
//   - wallet URL from ?wallet= (the demo runs its own wallet daemon with its own seed, rule 6 of WORK-TRACKS.md)
//   - ?side=plain|guard picks the label/colour; the panel shows the real local private state, the real journal and
//     every call-guard event as it happens. Nothing on the panel is typed in by the driver except the caption line.
import { createCallGuard, IndexedDbJournalStore, PendingCallError, CallNotStoredError } from '../src/browser.ts';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { ZKConfigProvider, createProverKey, createVerifierKey, createZKIR, LedgerTransaction } from '@midnightntwrk/midnight-js-types';
import { deployContract, submitCallTx } from '@midnightntwrk/midnight-js-contracts';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { ContractState } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import * as RT from '@midnight-ntwrk/compact-runtime';
import * as V from '../test/voting/managed/voting/contract/index.js';
import { witnesses, createVotingPrivateState, votingPrivateStateKey as PSID } from '../test/voting/witnesses.ts';
import { idbPrivateStateProvider } from '../test/browser-devnet/idb-private-state.ts';

const T0 = performance.now();
const q = new URLSearchParams(location.search);
const device = q.get('device') ?? 'dev';
const side = q.get('side') ?? 'guard'; // 'plain' | 'guard' | 'org'
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
const INDEXER = 'http://localhost:8088/api/v4/graphql';

// ---------- on-screen panel ----------
const TITLE: Record<string, [string, string, string]> = {
  plain: ['기본 SDK', 'midnight-js submitCallTx 그대로', '#b3261e'],
  guard: ['call-guard', 'guard.callTx (일지 + reconcile)', '#1b6e3a'],
  org: ['주최자', '배포 · 투표자 등록', '#444'],
};
const [title, sub, color] = TITLE[side] ?? TITLE.guard;
document.title = `${title} — ${device}`;
document.body.innerHTML = `
<style>
  body { margin: 0; font: 22px/1.35 system-ui, "Noto Sans KR", sans-serif; background: #fafafa; color: #111; }
  header { background: ${color}; color: #fff; padding: 14px 22px; }
  header h1 { margin: 0; font-size: 40px; } header p { margin: 2px 0 0; opacity: .9; font-size: 20px; }
  #caption { background: #222; color: #ffd54f; padding: 10px 22px; min-height: 104px; font-size: 25px; line-height: 1.3; font-weight: 600; white-space: pre-line; } #caption::first-line { color: #fff; font-size: 27px; }
  table { border-collapse: collapse; margin: 14px 22px; width: calc(100% - 44px); }
  td { padding: 6px 8px; border-bottom: 1px solid #ddd; vertical-align: top; } td:first-child { width: 34%; color: #555; }
  #log { margin: 0 22px; font: 18px/1.4 ui-monospace, monospace; white-space: pre-wrap; }
  .ok { color: #1b6e3a; font-weight: 700; } .bad { color: #b3261e; font-weight: 700; } .dim { color: #777; }
</style>
<header><h1>${title}</h1><p>${sub} · 기기 ${device}</p></header>
<div id="caption"></div>
<table>
  <tr><td>내 표 (이 기기의 비공개 상태)</td><td id="local">…</td></tr>
  <tr><td>call-guard 일지</td><td id="journal">${side === 'guard' ? '…' : '<span class="dim">없음 (기본 SDK)</span>'}</td></tr>
  <tr><td>체인 (공개 상태)</td><td id="ledger">…</td></tr>
</table>
<div id="log"></div>`;
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
const t = () => ((performance.now() - T0) / 1000).toFixed(2) + 's';
function log(...a: unknown[]) { console.log('[page]', t(), ...a); }
function show(text: string, cls = '') {
  const line = document.createElement('div'); if (cls) line.className = cls;
  line.textContent = `${new Date().toLocaleTimeString('ko-KR', { hour12: false })}  ${text}`;
  $('log').prepend(line);
}

class FetchZkConfigProvider extends ZKConfigProvider<string> {
  constructor(private base: string) { super(); }
  private async get_(p: string) { const r = await fetch(`${this.base}/${p}`); if (!r.ok) throw new Error(`zk fetch ${p}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); }
  async getZKIR(c: string) { return createZKIR(await this.get_(`zkir/${c}.bzkir`)); }
  async getProverKey(c: string) { return createProverKey(await this.get_(`keys/${c}.prover`)); }
  async getVerifierKey(c: string) { return createVerifierKey(await this.get_(`keys/${c}.verifier`)); }
  async getArtifactRuntimeVersion() { return (await (await fetch(`${this.base}/compiler/contract-info.json`)).json())['runtime-version']; }
}

async function remoteWallet(url: string) {
  const call = async (p: string, b?: unknown) => { const r = await fetch(url + p, { method: b ? 'POST' : 'GET', body: b ? JSON.stringify(b) : undefined }); const j = await r.json(); if (!r.ok) throw new Error('wallet: ' + j.error); return j; };
  const k = await call('/keys');
  return { supportedEras: ['v9'], getCoinPublicKey: () => k.coin, getEncryptionPublicKey: () => k.enc,
    balanceTx: async (tx: any, ttl?: Date) => { const j = await call('/balance', { era: tx.era, hex: toHex(tx.serialize()), ttl: ttl?.toISOString() }); return LedgerTransaction.fromBytes(j.era, 'Finalized', fromHex(j.hex)); },
    submitTx: async (tx: any) => (await call('/submit', { era: tx.era, hex: toHex(tx.serialize()) })).txId };
}

const wallet: any = await remoteWallet(q.get('wallet') ?? 'http://localhost:7787');
const zk = new FetchZkConfigProvider(location.origin + '/zk');
const providers: any = {
  privateStateProvider: idbPrivateStateProvider('ps-' + device),
  publicDataProvider: indexerPublicDataProvider(INDEXER, 'ws://localhost:8088/api/v4/graphql/ws'),
  zkConfigProvider: zk, proofProvider: httpClientProofProvider('http://localhost:6300', zk),
  walletProvider: wallet, midnightProvider: wallet, config: { networkId: 'undeployed', ttlSeconds: 3600 },
};
const compiled = CompiledContract.make('Voting', V.Contract).pipe(CompiledContract.withWitnesses(witnesses), CompiledContract.withCompiledFileAssets('/zk')) as any;
const pkOf = (sk: Uint8Array) => RT.persistentCommit(new RT.CompactTypeBytes(12), new TextEncoder().encode('vote:udao:pk'), sk);
const short = (e: unknown) => String((e as any)?.message ?? e).split('\n')[0].slice(0, 300);

// Phase names shown on screen. 'submitting' is deliberately never a cut point in the demo (SPEC 18).
const guard = createCallGuard(providers, {
  journal: new IndexedDbJournalStore('cg-journal-' + device, 'Device-Journal-Pass#2026!'), indexerUri: INDEXER,
  onEvent: (e) => {
    if (e.kind === 'journal') { log(`event journal ${e.entry.id.slice(0, 8)} (${e.entry.circuitId})`); show(`일지에 적음 (${e.entry.circuitId}, 증명 전)`); }
    else if (e.kind === 'submitted') { log(`event submitted ${e.entry.txIds?.[0]?.slice(0, 16)}`); show(`노드에 제출됨 · 거래 ${e.entry.txIds?.[0]?.slice(0, 12)}…`); }
    else if (e.kind === 'settled') { log(`event settled ${e.outcome} — ${e.detail} (${(e.ms / 1000).toFixed(2)} s)`); show(`결과: ${e.outcome} — ${e.detail}`, e.outcome === 'stored' ? 'ok' : e.outcome === 'dropped' ? '' : 'bad'); }
    else { log('event', e.kind); show(`사건: ${e.kind}`); }
    // Journal cell from the event itself (no pending() read while a call is running); full refresh happens when idle.
    if (e.kind === 'journal' || e.kind === 'submitted') $('journal').textContent = `${e.entry.circuitId}:${e.kind === 'journal' ? e.entry.phase : 'submitted'}`;
  },
});
let addr = '';
const local = () => providers.privateStateProvider.forContract(addr).get(PSID);
const states = ['initial', 'committed', 'revealed'];
const KO: Record<string, string> = { initial: '아직 안 냄 (initial)', committed: '커밋함 (committed)', revealed: '공개함 (revealed)' };

async function localText() { const p = await local(); return p ? `${states[p.voterState]} vote=${p.vote}` : 'NONE'; }
async function pendingText() { return (await guard.pending()).entries.map((e: any) => `${e.circuitId}:${e.phase}`).join(','); }
async function ledgerText() {
  const l: any = V.ledger((await providers.publicDataProvider.queryContractState(addr)).contractState.deserialize({ v9: ContractState }).data);
  return `state=${['setup', 'commit', 'reveal', 'final'][l.state]} yes=${l.yes} no=${l.no}`;
}
async function refresh() {
  if (!addr) return;
  try { const s = await localText(); const k = s.split(' ')[0]; $('local').innerHTML = esc(KO[k] ?? s) + ` <span class="dim">${esc(s)}</span>`; } catch (e) { $('local').textContent = 'ERR ' + short(e); }
  if (side === 'guard') try { const p = await pendingText(); $('journal').innerHTML = p ? esc(p) : '<span class="dim">비어 있음</span>'; } catch (e) { $('journal').textContent = 'ERR ' + short(e); }
  try { $('ledger').textContent = await ledgerText(); } catch { $('ledger').textContent = '(읽는 중)'; }
}

(window as any).cg = {
  setAddr: async (a: string) => { addr = a; await refresh(); },
  caption: (s: string) => { $('caption').textContent = s; },
  refresh,
  deploy: async () => {
    const sk = crypto.getRandomValues(new Uint8Array(32));
    const d = await deployContract(providers, { compiledContract: compiled, privateStateId: PSID, initialPrivateState: createVotingPrivateState(sk) } as any);
    addr = d.deployTxData.public.contractAddress; log('deployed', addr); show(`배포함 ${addr.slice(0, 16)}…`); return addr;
  },
  /** Plain SDK call. cut='after-submit' logs a marker right after the wallet's submitTx returned (the cut point). */
  plain: async (circuitId: string, args: any[] = [], cut = '') => {
    const t0 = performance.now();
    let p = providers;
    if (cut === 'after-submit') {
      const mp = Object.create(wallet); mp.submitTx = async (tx: any) => { const id = await wallet.submitTx(tx); log(`plain submitted ${String(id).slice(0, 16)}`); show(`노드에 제출됨 · 거래 ${String(id).slice(0, 12)}…`); return id; };
      p = { ...providers, midnightProvider: mp };
    }
    if (side !== 'org') show(`${circuitId} 시작 (증명 중…)`);
    try { const r = await submitCallTx(p, { compiledContract: compiled, contractAddress: addr, circuitId, privateStateId: PSID, args: revive(args) } as any); log(`${circuitId} OK ${r.public.status} ${((performance.now() - t0) / 1000).toFixed(2)} s (plain)`); show(`${circuitId} 성공 ${r.public.status}`, 'ok'); void refresh(); return 'ok:' + r.public.status; }
    catch (e) { log(`${circuitId} ERR ${short(e)}`); show(`${circuitId} 실패: ${short(e)}`, 'bad'); void refresh(); return 'error:' + short(e); }
  },
  pk: async () => {
    let p = await local(); if (!p) { p = createVotingPrivateState(crypto.getRandomValues(new Uint8Array(32))); await providers.privateStateProvider.forContract(addr).set(PSID, p); }
    return toHex(pkOf(p.secretKey));
  },
  call: async (circuitId: string, args: any[] = []) => {
    const t0 = performance.now();
    show(`${circuitId} 시작`);
    try { const r = await guard.callTx({ compiledContract: compiled, contractAddress: addr, circuitId, privateStateId: PSID, args: revive(args) }); log(`${circuitId} OK ${r.status} ${((performance.now() - t0) / 1000).toFixed(2)} s (guarded)`); void refresh(); return 'stored:' + r.status; }
    catch (e) {
      const s = e instanceof PendingCallError ? 'busy:' + short(e) : e instanceof CallNotStoredError ? 'notstored:' + e.outcome : 'error:' + short(e);
      log(`${circuitId} ${s}`); show(e instanceof PendingCallError ? `새 호출 막힘: 앞선 호출이 제출됐고 아직 정리 전 → reconcile() 필요` : `${circuitId} ${s}`, 'bad'); void refresh(); return s;
    }
  },
  reconcile: async () => { show('reconcile() 실행'); const r = (await guard.reconcile()).map((x: any) => `${x.outcome}${x.detail ? ' — ' + x.detail : ''}`).join(' | '); void refresh(); return r; },
  pending: pendingText,
  local: localText,
  ledger: ledgerText,
  note: (s: string, cls = '') => show(s, cls),
};
function revive(a: any): any { return Array.isArray(a) ? a.map(revive) : a && typeof a === 'object' ? ('$b' in a ? BigInt(a.$b) : '$u' in a ? fromHex(a.$u) : a) : a; }
log('ready', device);
