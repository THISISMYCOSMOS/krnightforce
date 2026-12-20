// Journal encryption with WebCrypto (globalThis.crypto.subtle: Node 22+ and browsers in a secure context).
// AES-256-GCM, key from PBKDF2-SHA256 (password, 32-byte salt). The key is derived once per store and cached.
// Envelope v3: { v: 3, kdf: 'pbkdf2-sha256', it, iv, data } (data = ciphertext || GCM tag, base64).
// (0.0.2 files were envelope v2 with scrypt; there are no users of it, so no migration.)
import { toHex, fromHex } from './codec.ts';

export const PBKDF2_ITERATIONS = 600_000; // OWASP 2023 figure for PBKDF2-SHA256
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('call-guard: WebCrypto is not available (browsers need https or localhost)');
  return s;
};
const b64 = (u: Uint8Array) => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (t: string) => { const s = atob(t); const u = new Uint8Array(new ArrayBuffer(s.length)); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

export function newSalt(): string { return toHex(globalThis.crypto.getRandomValues(new Uint8Array(32))); }

export async function deriveKey(password: string, saltHex: string, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  if (!password || password.length < 12) throw new Error('journal password must be at least 12 characters');
  const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(key: CryptoKey, plain: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain)));
  return JSON.stringify({ v: 3, kdf: 'pbkdf2-sha256', it: iterations, iv: toHex(iv), data: b64(data) });
}

export async function unseal(key: CryptoKey, box: string): Promise<string> {
  const o = JSON.parse(box);
  if (o?.v !== 3) throw new Error(`unsupported journal envelope v${o?.v}`);
  const plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromHex(o.iv) }, key, unb64(o.data));
  return new TextDecoder().decode(plain);
}
