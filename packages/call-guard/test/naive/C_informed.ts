// Variant C: a developer who already knows call-guard's one key idea (write the journal BEFORE the tx is handed over,
// with the tx id computed from the bytes) but none of its other rules. Written by Opus as the strongest short journal.
import fs from 'node:fs'; import path from 'node:path';
import { createUnprovenCallTx, submitTx } from '@midnightntwrk/midnight-js-contracts';
import { Transaction } from '@midnightntwrk/ledger-v9';
const enc = (v: unknown) => JSON.stringify(v, (_k, x) => typeof x === 'bigint' ? { $big: String(x) } : x instanceof Uint8Array ? { $u8: Buffer.from(x).toString('hex') } : x);
const dec = (s: string) => JSON.parse(s, (_k, x) => x?.$big !== undefined ? BigInt(x.$big) : x?.$u8 !== undefined ? new Uint8Array(Buffer.from(x.$u8, 'hex')) : x);
const view = (p: any, a: string) => p.privateStateProvider.forContract ? p.privateStateProvider.forContract(a) : p.privateStateProvider;
const file = (dir: string, a: string, id: string) => path.join(dir, `j-${a}-${id}.json`.replace(/[^\w.-]/g, '_'));

export async function journaledCall(providers: any, options: any, dir: string): Promise<void> {
  const f = file(dir, options.contractAddress, options.privateStateId);
  if (fs.existsSync(f)) throw new Error('earlier call still unresolved; run recover() first');
  fs.mkdirSync(dir, { recursive: true });
  const u = await createUnprovenCallTx(providers, options);
  const inner = providers.midnightProvider; const mp = Object.create(inner);
  mp.submitTx = async (fin: any) => { // journal the tx ids before the bytes leave
    const txIds = [...fin.deserialize({ v9: Transaction }).identifiers()].map(String);
    fs.writeFileSync(f + '.tmp', enc({ txIds, next: u.private.nextPrivateState })); fs.renameSync(f + '.tmp', f);
    return inner.submitTx.call(inner, fin);
  };
  const rec: any = await submitTx({ ...providers, midnightProvider: mp }, { unprovenTx: u.private.unprovenTx, circuitId: options.circuitId });
  if (rec.status === 'SucceedEntirely') await view(providers, options.contractAddress).set(options.privateStateId, u.private.nextPrivateState);
  fs.rmSync(f, { force: true });
}

export async function recover(providers: any, contractAddress: string, privateStateId: string, dir: string): Promise<string> {
  const f = file(dir, contractAddress, privateStateId);
  if (!fs.existsSync(f)) return 'nothing to recover';
  const { txIds, next } = dec(fs.readFileSync(f, 'utf8'));
  for (const id of txIds) {
    const rec: any = await Promise.race([providers.publicDataProvider.watchForTxData(id), new Promise((r) => setTimeout(() => r(null), 15_000))]).catch(() => null);
    if (!rec) continue;
    if (rec.status === 'SucceedEntirely') await view(providers, contractAddress).set(privateStateId, next);
    fs.rmSync(f); return `landed (${rec.status}); ${rec.status === 'SucceedEntirely' ? 'saved' : 'old state kept'}`;
  }
  return 'not seen on chain; journal kept, retry later';
}
