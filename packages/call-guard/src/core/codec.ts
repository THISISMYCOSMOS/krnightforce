// JSON that keeps bigint and Uint8Array (private states use both). No Buffer: works in Node and browsers alike,
// so a state hashes the same on both (a mismatch would turn every recovery into a 'conflict').
// Reads raw values with this[k]: midnight libraries patch BigInt.prototype.toJSON.
//
// I26: only values this codec carries exactly are journaled or compared by hash (assertJournalable). Anything else
// (Map, Set, Date, class instances, other typed arrays, NaN, ...) would encode to {} / null and be lost or confused
// silently, so the guard refuses it before anything is sent.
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

/** A private state (or part of one) the journal cannot carry exactly (I26). `path` names the first bad value. */
export class JournalValueError extends Error {
  path: string; kind: string;
  constructor(path: string, kind: string) {
    super(`call-guard: private state value at ${path} is ${kind}, which the journal cannot store exactly (I26). Allowed: null, boolean, string, finite number, bigint, Uint8Array, arrays and plain objects of these. Convert Map/Set/Date/class instances to plain objects/arrays (e.g. Map -> [[k, v], ...], Date -> number). Nothing was sent.`);
    this.path = path; this.kind = kind;
  }
}

const kindOf = (x: unknown): string => {
  if (x === undefined) return 'undefined';
  if (typeof x === 'number') return Object.is(x, -0) ? '-0' : String(x);
  if (typeof x !== 'object') return `a ${typeof x}`;
  const name = (Object.getPrototypeOf(x) as any)?.constructor?.name;
  return `a ${typeof name === 'string' && name ? name : 'non-plain object'}`;
};
const prop = (path: string, k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${JSON.stringify(k)}]`);

/**
 * I26: throw JournalValueError unless decode(encode(value)) equals value and stateHash tells it apart from every other
 * allowed value. Allowed: null, boolean, string, finite number (not -0), bigint, Uint8Array (exactly, not Buffer or a
 * subclass), arrays without holes or extra properties, plain objects (prototype Object.prototype or null) whose own
 * properties are all enumerable string-keyed data properties. Refused also: an object whose only key is the codec's
 * tag `$b` or `$u` (decode would turn it into a bigint / bytes), cycles, and undefined anywhere but at the top (the top
 * level may be undefined or null: "no private state yet").
 */
export function assertJournalable(value: unknown, path = 'state'): void {
  if (value === undefined) return;
  walk(value, path, new Set());
}
function walk(x: unknown, path: string, seen: Set<object>): void {
  if (x === null || typeof x === 'boolean' || typeof x === 'string' || typeof x === 'bigint') return;
  if (typeof x === 'number') { if (Number.isFinite(x) && !Object.is(x, -0)) return; throw new JournalValueError(path, kindOf(x)); }
  if (typeof x !== 'object') throw new JournalValueError(path, kindOf(x));
  const proto = Object.getPrototypeOf(x);
  if (x instanceof Uint8Array) { if (proto === Uint8Array.prototype) return; throw new JournalValueError(path, kindOf(x)); }
  if (seen.has(x)) throw new JournalValueError(path, 'a cycle');
  seen.add(x);
  try {
    if (Array.isArray(x)) {
      if (proto !== Array.prototype) throw new JournalValueError(path, kindOf(x));
      const names = Object.getOwnPropertyNames(x);
      if (names.length !== x.length + 1 || Object.getOwnPropertySymbols(x).length) throw new JournalValueError(path, 'an array with holes or extra properties');
      for (let i = 0; i < x.length; i++) {
        const d = Object.getOwnPropertyDescriptor(x, i);
        if (!d || !('value' in d)) throw new JournalValueError(`${path}[${i}]`, 'a hole or an accessor');
        if (d.value === undefined) throw new JournalValueError(`${path}[${i}]`, 'undefined');
        walk(d.value, `${path}[${i}]`, seen);
      }
      return;
    }
    if (proto !== Object.prototype && proto !== null) throw new JournalValueError(path, kindOf(x));
    if (Object.getOwnPropertySymbols(x).length) throw new JournalValueError(path, 'an object with symbol keys');
    const names = Object.getOwnPropertyNames(x);
    if (names.length === 1 && (names[0] === '$b' || names[0] === '$u')) throw new JournalValueError(path, `an object whose only key is the codec tag ${names[0]}`);
    for (const k of names) {
      const d = Object.getOwnPropertyDescriptor(x, k)!;
      if (!d.enumerable || !('value' in d)) throw new JournalValueError(prop(path, k), 'a non-enumerable or accessor property');
      if (d.value === undefined) throw new JournalValueError(prop(path, k), 'undefined (drop the key or use null)');
      walk(d.value, prop(path, k), seen);
    }
  } finally { seen.delete(x); }
}

/**
 * Canonical text of an allowed value for hashing: like encode(), but object keys sorted (code-unit order), so two
 * stores that give the keys back in another order still hash the same (Fable recommendation 5). Not used for the
 * journal itself (its format is unchanged).
 */
export function canonical(x: unknown): string {
  if (x === null || x === undefined) return 'null';
  if (typeof x === 'bigint') return `{"$b":${JSON.stringify(x.toString())}}`;
  if (x instanceof Uint8Array) return `{"$u":"${toHex(x)}"}`;
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canonical((x as any)[k])}`).join(',')}}`;
  return JSON.stringify(x);
}
