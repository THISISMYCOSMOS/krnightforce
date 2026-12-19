// Side check: two transactions from the same wallet spending the same coin (shielded nullifier or DUST nullifier).
// Only one can land; the other is refused by the node with 239 (zswap) or 196 (DUST).
// A small registry shared by every process on this machine records the nullifiers of txs on their way to the node.
// Note: in the midnight-js contract-call path coins are picked at balance time, AFTER the contract proof,
// so this check saves the submit and the confusing rejection, not the contract proof itself.
import { readFileSync, writeFileSync, openSync, closeSync, unlinkSync, statSync } from 'node:fs';

export interface InflightRecord { label: string; pid: number; at: number; ttl: number; zswap: string[]; dust: string[] }
export interface Conflict { other: InflightRecord; zswap: string[]; dust: string[] }

// biome-ignore lint: ledger Transaction is untyped here on purpose (any ledger copy works)
export function nullifiersOf(tx: any): { zswap: string[]; dust: string[] } {
  const offers = [tx.guaranteedOffer, ...[...(tx.fallibleOffer?.values?.() ?? [])]].filter(Boolean);
  const zswap = offers.flatMap((o: any) => o.inputs ?? []).map((i: any) => String(i.nullifier));
  const dust = [...(tx.intents?.values?.() ?? [])].flatMap((i: any) => i.dustActions?.spends?.map((s: any) => s.oldNullifier.toString(16)) ?? []);
  return { zswap, dust };
}

export class InflightRegistry {
  private file: string;
  constructor(file = process.env.CALL_GUARD_INFLIGHT ?? '/tmp/midnight-call-guard-inflight.json') { this.file = file; }
  private read(): InflightRecord[] {
    try { const now = Date.now(); return (JSON.parse(readFileSync(this.file, 'utf8')) as InflightRecord[]).filter((e) => e.ttl > now); }
    catch { return []; }
  }
  private async locked<T>(fn: () => T): Promise<T> {
    const lock = this.file + '.lock'; const t = Date.now();
    for (;;) {
      try { closeSync(openSync(lock, 'wx')); break; }
      catch {
        try { if (Date.now() - statSync(lock).mtimeMs > 30_000) unlinkSync(lock); } catch {}
        if (Date.now() - t > 30_000) throw new Error('in-flight registry lock timeout');
        await new Promise((r) => setTimeout(r, 20));
      }
    }
    try { return fn(); } finally { try { unlinkSync(lock); } catch {} }
  }
  /** Check against other in-flight txs and, if clear, register this one. Atomic across processes. */
  async claim(rec: InflightRecord): Promise<Conflict[]> {
    return this.locked(() => {
      const all = this.read();
      const conflicts = all
        .map((o) => ({ other: o, zswap: rec.zswap.filter((n) => o.zswap.includes(n)), dust: rec.dust.filter((n) => o.dust.includes(n)) }))
        .filter((c) => c.zswap.length || c.dust.length);
      if (!conflicts.length) writeFileSync(this.file, JSON.stringify([...all, rec]));
      return conflicts;
    });
  }
  async release(label: string) {
    await this.locked(() => writeFileSync(this.file, JSON.stringify(this.read().filter((e) => e.label !== label))));
  }
}
