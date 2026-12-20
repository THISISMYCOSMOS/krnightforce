// Plain-JS SHA-256 and codec agree with node:crypto, so Node and browsers fingerprint states the same. node test/hash.unit.ts
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256hex, stateHash } from '../src/core/hash.ts';
import { encode, decode, canonical } from '../src/core/codec.ts';
const node = (s: string) => createHash('sha256').update(s).digest('hex');
for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), '한글 상태 ✓', JSON.stringify({ x: [1, 2, 3] })]) assert.equal(sha256hex(s), node(s));
console.log('ok sha256 matches node:crypto (padding edges, utf-8)');
const st = { sk: new Uint8Array([0, 1, 254, 255]), n: 2n ** 70n, v: true };
assert.equal(encode(st), '{"sk":{"$u":"0001feff"},"n":{"$b":"1180591620717411303424"},"v":true}');
assert.deepEqual(decode(encode(st)), st);
assert.equal(canonical(st), '{"n":{"$b":"1180591620717411303424"},"sk":{"$u":"0001feff"},"v":true}'); // keys sorted for the hash only
assert.equal(stateHash(st), node(canonical(st))); assert.equal(stateHash({ v: true, n: st.n, sk: st.sk }), stateHash(st));
console.log('ok codec has no Buffer and round-trips bytes/bigint; stateHash = sha256 of the key-sorted canonical text (stable, key order ignored)');
