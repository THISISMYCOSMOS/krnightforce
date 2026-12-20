import fs from 'node:fs';
import path from 'node:path';
import { submitCallTxAsync } from '@midnightntwrk/midnight-js-contracts';

const enc = (v: unknown) => JSON.stringify(v, (_k, x) => typeof x === 'bigint' ? { $big: String(x) } : x instanceof Uint8Array ? { $u8: Buffer.from(x).toString('hex') } : x);
const dec = (s: string) => JSON.parse(s, (_k, x) => x?.$big !== undefined ? BigInt(x.$big) : x?.$u8 !== undefined ? new Uint8Array(Buffer.from(x.$u8, 'hex')) : x);
const view = (p: any, a: string) => p.privateStateProvider.forContract ? p.privateStateProvider.forContract(a) : p.privateStateProvider;
const file = (dir: string, a: string, id: string) => path.join(dir, `journal-${a}-${id}.json`.replace(/[^\w.-]/g, '_'));

// Submit, write the next private state + txId to disk, then wait for the block and only then save it to the provider.
export async function journaledCall(providers: any, options: any, dir: string): Promise<void> {
  const f = file(dir, options.contractAddress, options.privateStateId);
  if (fs.existsSync(f)) throw new Error('earlier call still unresolved; run recover() first');
  const { txId, callTxData } = await submitCallTxAsync(providers, options);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f + '.tmp', enc({ txId, next: callTxData.private.nextPrivateState }));
  fs.renameSync(f + '.tmp', f);
  const rec: any = await providers.publicDataProvider.watchForTxData(txId);
  if (rec.status === 'SucceedEntirely') await view(providers, options.contractAddress).set(options.privateStateId, callTxData.private.nextPrivateState);
  fs.unlinkSync(f);
  if (rec.status !== 'SucceedEntirely') throw new Error('tx failed: ' + rec.status);
}

// On startup: if a journal is left, ask the indexer about its tx; if it landed, store the saved private state.
export async function recover(providers: any, contractAddress: string, privateStateId: string, dir: string): Promise<string> {
  const f = file(dir, contractAddress, privateStateId);
  if (!fs.existsSync(f)) return 'nothing to recover';
  const { txId, next } = dec(fs.readFileSync(f, 'utf8'));
  let rec: any;
  try { rec = await providers.publicDataProvider.watchForTxData(txId, { maxWaitMs: 30_000 }); }
  catch { return `tx ${txId} not seen on chain yet; journal kept, retry later`; }
  if (rec.status === 'SucceedEntirely') await view(providers, contractAddress).set(privateStateId, next);
  fs.unlinkSync(f);
  return rec.status === 'SucceedEntirely' ? `tx ${txId} landed; private state restored` : `tx ${txId} failed (${rec.status}); old state kept`;
}
