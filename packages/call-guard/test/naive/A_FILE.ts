import fs from 'node:fs';
import path from 'node:path';
import { submitCallTxAsync } from '@midnightntwrk/midnight-js-contracts';

// Private state holds bigints / Uint8Arrays, which plain JSON can't carry.
const enc = (v: unknown) => JSON.stringify(v, (_k, x) => typeof x === 'bigint' ? { $big: String(x) } : x instanceof Uint8Array ? { $u8: Buffer.from(x).toString('hex') } : x);
const dec = (s: string) => JSON.parse(s, (_k, x) => x?.$big !== undefined ? BigInt(x.$big) : x?.$u8 !== undefined ? new Uint8Array(Buffer.from(x.$u8, 'hex')) : x);
const store = (p: any, addr: string) => p.privateStateProvider.forContract ? p.privateStateProvider.forContract(addr) : p.privateStateProvider;
const file = (dir: string, addr: string, id: string) => path.join(dir, `pending-${addr}-${id}.json`);
const ok = (rec: any) => String(rec?.status) === 'SucceedEntirely';

// Drop-in for submitCallTx: submit, journal {txId, nextPrivateState} to disk, wait for the block, then save.
export async function journaledCall(providers: any, options: any, dir: string): Promise<void> {
  fs.mkdirSync(dir, { recursive: true });
  const { txId, callTxData } = await submitCallTxAsync(providers, options);
  const f = file(dir, options.contractAddress, options.privateStateId);
  fs.writeFileSync(f + '.tmp', enc({ txId, next: callTxData.private.nextPrivateState }));
  fs.renameSync(f + '.tmp', f);
  const rec = await providers.publicDataProvider.watchForTxData(txId);
  if (ok(rec)) await store(providers, options.contractAddress).set(options.privateStateId, callTxData.private.nextPrivateState);
  fs.rmSync(f); // landed (saved) or failed on chain (old state is right)
}

// Run once at startup: finish any call that was submitted but never saved.
export async function recover(providers: any, contractAddress: string, privateStateId: string, dir: string): Promise<string> {
  const f = file(dir, contractAddress, privateStateId);
  if (!fs.existsSync(f)) return 'nothing pending';
  const { txId, next } = dec(fs.readFileSync(f, 'utf8'));
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 30_000));
  const rec: any = await Promise.race([providers.publicDataProvider.watchForTxData(txId), timeout]).catch(() => null);
  if (!rec) return `tx ${txId} not found yet; journal kept, retry recover later`;
  if (ok(rec)) await store(providers, contractAddress).set(privateStateId, next);
  fs.rmSync(f);
  return ok(rec) ? `tx ${txId} landed; saved its private state` : `tx ${txId} failed on chain; kept old private state`;
}
