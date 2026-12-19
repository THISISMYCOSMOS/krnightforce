// JSON that keeps bigint and Uint8Array (private states use both).
// Reads raw values with this[k]: midnight libraries patch BigInt.prototype.toJSON.
export function encode(value: unknown): string {
  return JSON.stringify(value, function (this: Record<string, unknown>, k: string) {
    const x = this[k];
    if (typeof x === 'bigint') return { $b: x.toString() };
    if (x instanceof Uint8Array) return { $u: Buffer.from(x).toString('hex') };
    return x;
  });
}
export function decode<T = unknown>(text: string): T {
  return JSON.parse(text, (_k, x) => {
    if (x && typeof x === 'object' && typeof x.$b === 'string' && Object.keys(x).length === 1) return BigInt(x.$b);
    if (x && typeof x === 'object' && typeof x.$u === 'string' && Object.keys(x).length === 1) return new Uint8Array(Buffer.from(x.$u, 'hex'));
    return x;
  }) as T;
}
