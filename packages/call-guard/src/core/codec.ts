// JSON that keeps bigint and Uint8Array (private states use both). No Buffer: works in Node and browsers alike,
// so a state hashes the same on both (a mismatch would turn every recovery into a 'conflict').
// Reads raw values with this[k]: midnight libraries patch BigInt.prototype.toJSON.
export const toHex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
export function fromHex(h: string): Uint8Array<ArrayBuffer> {
  if (h.length % 2 || /[^0-9a-fA-F]/.test(h)) throw new Error('codec: bad hex');
  const u = new Uint8Array(new ArrayBuffer(h.length / 2));
  for (let i = 0; i < u.length; i++) u[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return u;
}
export function encode(value: unknown): string {
  return JSON.stringify(value, function (this: Record<string, unknown>, k: string) {
    const x = this[k];
    if (typeof x === 'bigint') return { $b: x.toString() };
    if (x instanceof Uint8Array) return { $u: toHex(x) };
    return x;
  });
}
export function decode<T = unknown>(text: string): T {
  return JSON.parse(text, (_k, x) => {
    if (x && typeof x === 'object' && typeof x.$b === 'string' && Object.keys(x).length === 1) return BigInt(x.$b);
    if (x && typeof x === 'object' && typeof x.$u === 'string' && Object.keys(x).length === 1) return fromHex(x.$u);
    return x;
  }) as T;
}
