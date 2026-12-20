// Coin nullifiers of a finalized ledger tx (side check). Pure.
// biome-ignore lint: ledger Transaction is untyped here on purpose (any ledger copy works)
export function nullifiersOf(tx: any): { zswap: string[]; dust: string[] } {
  const offers = [tx.guaranteedOffer, ...[...(tx.fallibleOffer?.values?.() ?? [])]].filter(Boolean);
  const zswap = offers.flatMap((o: any) => o.inputs ?? []).map((i: any) => String(i.nullifier));
  const dust = [...(tx.intents?.values?.() ?? [])].flatMap((i: any) => i.dustActions?.spends?.map((s: any) => s.oldNullifier.toString(16)) ?? []);
  return { zswap, dust };
}

