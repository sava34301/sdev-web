#!/usr/bin/env node
// Writes scripts/crypto/vectors.txt: what lang/stdlib/v2/crypto.sdev is asked and what
// it must answer. The answers come from Node's crypto (OpenSSL), and for BLAKE3 and
// XChaCha20 from the short references below, written from the papers and checked with
// the published examples at the end. Needs Node 24.7 or later (Argon2) and Python.
//
//   node scripts/crypto/make-vectors.mjs
//
// A line is `<task> <words…> = <answer>`. Bytes are hex, "-" is no bytes, and #n stands
// for n bytes of which number i is (i * 7 + n) % 256.
import * as C from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lines = [];
const m = (n) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 7 + n) % 256));
const word = (x) => (typeof x === 'number' ? String(x) : typeof x === 'string' ? x : x.length ? Buffer.from(x).toString('hex') : '-');
const ask = (task, words, answer) => lines.push(`${task} ${words.map(word).join(' ')} = ${word(answer)}`);
// the same "random" bytes every time
let seed = 0;
const some = (n) => C.createHash('shake256', { outputLength: Math.max(n, 1) }).update(`sdev ${seed++}`).digest().subarray(0, n);
const hex = (s) => Buffer.from(s.replace(/\s/g, ''), 'hex');

// ── references ──
const rotr = (x, n) => (x >>> n) | (x << (32 - n));
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const wordsOf = (b, n) => Array.from({ length: n }, (_, i) => [0, 1, 2, 3].reduce((a, j) => a | ((b[i * 4 + j] ?? 0) << (8 * j)), 0));
const bytesOf = (w) => Buffer.from(w.flatMap((x) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24]));
function compress3(cv, block, count, size, flags) {
  const v = [...cv, ...IV.slice(0, 4), count, 0, size, flags]; let w = [...block];
  const g = (a, b, c, d, x, y) => { v[a] = (v[a] + v[b] + x) | 0; v[d] = rotr(v[d] ^ v[a], 16); v[c] = (v[c] + v[d]) | 0; v[b] = rotr(v[b] ^ v[c], 12); v[a] = (v[a] + v[b] + y) | 0; v[d] = rotr(v[d] ^ v[a], 8); v[c] = (v[c] + v[d]) | 0; v[b] = rotr(v[b] ^ v[c], 7); };
  for (let r = 0; r < 7; r++) {
    g(0, 4, 8, 12, w[0], w[1]); g(1, 5, 9, 13, w[2], w[3]); g(2, 6, 10, 14, w[4], w[5]); g(3, 7, 11, 15, w[6], w[7]);
    g(0, 5, 10, 15, w[8], w[9]); g(1, 6, 11, 12, w[10], w[11]); g(2, 7, 8, 13, w[12], w[13]); g(3, 4, 9, 14, w[14], w[15]);
    w = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8].map((i) => w[i]);
  }
  for (let i = 0; i < 8; i++) { v[i] ^= v[i + 8]; v[i + 8] ^= cv[i]; }
  return v;
}
// the last step of a tree over `t`: what is left to do for its root
function node3(t, key, flags, chunk = 0) {
  if (t.length <= 1024) {
    let cv = key, at = 0;
    for (; at + 64 < t.length; at += 64) cv = compress3(cv, wordsOf(t.subarray(at, at + 64), 16), chunk, 64, flags | (at === 0 ? 1 : 0)).slice(0, 8);
    return [cv, wordsOf(t.subarray(at), 16), chunk, t.length - at, flags | 2 | (at === 0 ? 1 : 0)];
  }
  let left = 1024; while (left * 2 < t.length) left *= 2;
  const half = (p, c) => compress3(...node3(p, key, flags, c)).slice(0, 8);
  return [key, [...half(t.subarray(0, left), chunk), ...half(t.subarray(left), chunk + left / 1024)], 0, 64, flags | 4];
}
function blake3(t, size = 32, key = IV, flags = 0) {
  const [cv, block, , n, f] = node3(t, key, flags); const out = [];
  for (let i = 0; i * 64 < size; i++) out.push(bytesOf(compress3(cv, block, i, n, f | 8)));
  return Buffer.concat(out).subarray(0, size);
}
const derive3 = (purpose, t, size) => blake3(t, size, wordsOf(blake3(Buffer.from(purpose), 32, IV, 32), 8), 64);
function hchacha(key, nonce) {
  const s = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574, ...wordsOf(key, 8), ...wordsOf(nonce, 4)];
  const q = (a, b, c, d) => { for (const n of [16, 8]) { s[a] = (s[a] + s[b]) | 0; s[d] = rotr(s[d] ^ s[a], n === 16 ? 16 : 24); s[c] = (s[c] + s[d]) | 0; s[b] = rotr(s[b] ^ s[c], n === 16 ? 20 : 25); } };
  for (let i = 0; i < 10; i++) { q(0, 4, 8, 12); q(1, 5, 9, 13); q(2, 6, 10, 14); q(3, 7, 11, 15); q(0, 5, 10, 15); q(1, 6, 11, 12); q(2, 7, 8, 13); q(3, 4, 9, 14); }
  return bytesOf([...s.slice(0, 4), ...s.slice(12)]);
}
function sealed(alg, key, nonce, t, about) {
  if (nonce.length === 24) return sealed(alg, hchacha(key, nonce), Buffer.concat([Buffer.alloc(4), nonce.subarray(16)]), t, about);
  const c = C.createCipheriv(alg, key, nonce, { authTagLength: 16 }); c.setAAD(about, { plaintextLength: t.length });
  return Buffer.concat([c.update(t), c.final(), c.getAuthTag()]);
}
const same = (got, want) => { if (Buffer.from(got).toString('hex') !== want.replace(/\s/g, '')) throw new Error(`a reference is wrong: ${Buffer.from(got).toString('hex')}`); };
same(blake3(Buffer.alloc(0)), 'af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262');
same(blake3(Buffer.from('abc')), '6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85');
same(hchacha(hex('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'), hex('000000090000004a0000000031415927')), '82413b4227b27bfed30e42508a877d73a0f9e4d58a74a853c12ec41326d3ecdc');

// ── hashes ──
const HASHES = { md5: 'md5', sha1: 'sha1', sha256: 'sha256', sha384: 'sha384', sha512: 'sha512', sha3_256: 'sha3-256', sha3_384: 'sha3-384', sha3_512: 'sha3-512', blake2b: 'blake2b512', blake2s: 'blake2s256' };
const sizes = [0, 1, 3, 4, 55, 56, 63, 64, 65, 71, 72, 73, 103, 104, 111, 112, 119, 120, 127, 128, 129, 135, 136, 137, 143, 144, 145, 200, 256, 1000];
for (const [name, theirs] of Object.entries(HASHES)) {
  for (const n of sizes) ask('hash', [name, `#${n}`], C.createHash(theirs).update(m(n)).digest());
  const t = some(700); ask('hash', [name, t], C.createHash(theirs).update(t).digest());
}
for (const n of [...sizes, 1023, 1024, 1025, 2047, 2048, 2049, 3072, 3073, 4096, 5120, 5121, 8193, 16385, 31744]) ask('hash', ['blake3', `#${n}`], blake3(m(n)));
for (const [n, size] of [[0, 1], [5, 64], [64, 65], [1024, 131], [1025, 128], [4000, 200]]) {
  ask('blake3_long', [`#${n}`, size], blake3(m(n), size));
  ask('blake3_keyed', ['#32', `#${n}`, size], blake3(m(n), size, wordsOf(m(32), 8), 16));
  ask('blake3_derive', [Buffer.from('sdev test 2026 a key for tests'), `#${n}`, size], derive3('sdev test 2026 a key for tests', m(n), size));
}
for (const [n, size] of [[0, 32], [3, 1], [135, 136], [136, 137], [167, 168], [168, 500], [300, 64]]) for (const bits of [128, 256]) ask(`shake${bits}`, [`#${n}`, size], C.createHash(`shake${bits}`, { outputLength: size }).update(m(n)).digest());

// ── with keys ──
for (const [name, theirs] of Object.entries(HASHES)) for (const [k, n] of [[0, 0], [16, 50], [64, 64], [65, 200], [128, 3], [129, 129], [200, 300]]) ask('hmac', [name, `#${k}`, `#${n}`], C.createHmac(theirs, m(k)).update(m(n)).digest());
for (const name of ['sha1', 'sha256', 'sha384', 'sha512', 'sha3_256']) for (const [k, s, i, size] of [[22, 13, 10, 42], [80, 80, 80, 82], [22, 0, 0, 42], [32, 32, 5, 200]]) ask('hkdf', [name, `#${k}`, `#${s}`, `#${i}`, size], Buffer.from(C.hkdfSync(HASHES[name], m(k), m(s), m(i), size)));
for (const [name, p, s, rounds, size] of [['sha1', 8, 4, 1, 20], ['sha1', 9, 4, 50, 45], ['sha256', 8, 16, 1, 32], ['sha256', 70, 16, 30, 70], ['sha384', 8, 16, 20, 48], ['sha512', 0, 16, 20, 64], ['sha512', 200, 40, 7, 130]]) ask('pbkdf2', [name, `#${p}`, `#${s}`, rounds, size], C.pbkdf2Sync(m(p), m(s), rounds, size, HASHES[name]));
for (const [p, s, cost, width, lanes, size] of [[0, 0, 16, 1, 1, 64], [8, 4, 64, 8, 2, 40], [9, 16, 16, 3, 3, 64], [70, 16, 2, 8, 1, 1], [8, 16, 256, 8, 1, 32]]) ask('scrypt', [`#${p}`, `#${s}`, cost, width, lanes, size], C.scryptSync(m(p), m(s), size, { N: cost, r: width, p: lanes }));
for (const [p, s, kib, passes, lanes, size] of [[8, 16, 8, 1, 1, 32], [8, 16, 33, 3, 1, 64], [0, 8, 64, 2, 2, 24], [20, 16, 200, 2, 3, 100], [70, 30, 700, 2, 1, 65], [8, 16, 32, 1, 4, 4], [3, 8, 150, 4, 4, 32]]) ask('argon2id', [`#${p}`, `#${s}`, kib, passes, lanes, size], C.argon2Sync('argon2id', { message: m(p), nonce: m(s), parallelism: lanes, tagLength: size, memory: kib, passes }));
// from the paper on SipHash, and its first test value for 15 bytes
ask('siphash', [hex('000102030405060708090a0b0c0d0e0f'), hex('000102030405060708090a0b0c0d0e')], hex('e545be4961ca29a1'));
ask('siphash', [hex('000102030405060708090a0b0c0d0e0f'), Buffer.alloc(0)], hex('310e0edd47db6f72'));
// Node has no BLAKE2 with keys; Python has
for (const [k, n, size, name] of [[32, 0, 32, 'blake2b'], [64, 200, 64, 'blake2b'], [0, 129, 20, 'blake2b'], [64, 128, 1, 'blake2b'], [32, 65, 32, 'blake2s'], [5, 64, 10, 'blake2s'], [32, 0, 32, 'blake2s']]) {
  const r = spawnSync('python', ['-c', `import hashlib,sys; print(hashlib.${name}(bytes.fromhex(sys.argv[1]), key=bytes.fromhex(sys.argv[2]), digest_size=${size}).hexdigest())`, m(n).toString('hex'), m(k).toString('hex')], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr); ask(`${name}_keyed`, [`#${k}`, `#${n}`, size], hex(r.stdout));
}

// ── encryption ──
const CIPHERS = [['chacha20', 'chacha20-poly1305', 32, 12], ['chacha20', 'chacha20-poly1305', 32, 24], ['aes_gcm', 'aes-128-gcm', 16, 12], ['aes_gcm', 'aes-192-gcm', 24, 12], ['aes_gcm', 'aes-256-gcm', 32, 12]];
for (const [task, theirs, k, n] of CIPHERS) for (const [size, about] of [[0, 0], [0, 20], [1, 1], [15, 16], [16, 0], [17, 15], [31, 32], [32, 5], [64, 3], [65, 64], [127, 0], [300, 40], [1000, 0]]) {
  const key = some(k), nonce = some(n), t = some(size), a = some(about); ask(`${task}_seal`, [key, nonce, t, a], sealed(theirs, key, nonce, t, a)); ask(`${task}_open`, [key, nonce, sealed(theirs, key, nonce, t, a), a], t.length ? t : 'empty');
}
// every byte of these matters
for (const [task, theirs, k, n] of CIPHERS) {
  const key = some(k), nonce = some(n), t = some(20), a = some(5), good = sealed(theirs, key, nonce, t, a);
  for (let i = 0; i < good.length; i += 3) { const bad = Buffer.from(good); bad[i] ^= 1 << (i % 8); ask(`${task}_open`, [key, nonce, bad, a], '!'); }
  for (const bad of [good.subarray(0, 35), good.subarray(1), good.subarray(0, 16), good.subarray(0, 15), Buffer.alloc(0), Buffer.concat([good, Buffer.alloc(1)])]) ask(`${task}_open`, [key, nonce, bad, a], '!');
  for (const [k2, n2, a2] of [[some(k), nonce, a], [key, some(n), a], [key, nonce, some(5)], [key, nonce, Buffer.alloc(0)], [key, nonce, Buffer.concat([a, Buffer.alloc(1)])]]) ask(`${task}_open`, [k2, n2, good, a2], '!');
}
// numbers at the edge: tags made of ones and zeros carry through every piece of Poly1305
for (const [k, t] of [['ff', 'ff'], ['00', 'ff'], ['ff', '00']]) for (const n of [16, 48, 64]) { const key = Buffer.alloc(32, k, 'hex'), text = Buffer.alloc(n, t, 'hex'); ask('chacha20_seal', [key, '#12', text, '-'], sealed('chacha20-poly1305', key, m(12), text, Buffer.alloc(0))); ask('aes_gcm_seal', [key, '#12', text, '-'], sealed('aes-256-gcm', key, m(12), text, Buffer.alloc(0))); }

// ── x25519 ──
const der = (oid, raw) => C.createPrivateKey({ key: Buffer.concat([hex(`302e020100300506032b65${oid}04220420`), raw]), format: 'der', type: 'pkcs8' });
const spki = (oid, raw) => C.createPublicKey({ key: Buffer.concat([hex(`302a300506032b65${oid}032100`), raw]), format: 'der', type: 'spki' });
const pub = (k) => C.createPublicKey(k).export({ format: 'der', type: 'spki' }).subarray(-32);
const agree = (secret, their) => { try { return C.diffieHellman({ privateKey: der('6e', secret), publicKey: spki('6e', their) }); } catch { return '!'; } };
for (let i = 0; i < 6; i++) { const a = some(32), b = pub(der('6e', some(32))); ask('x25519_public', [a], pub(der('6e', a))); ask('x25519', [a, b], agree(a, b)); }
ask('x25519', [hex('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a'), hex('de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f')], hex('4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742'));
ask('x25519', [hex('a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4'), hex('e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c')], hex('c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552'));
ask('x25519', [hex('4b66e9d4d1b4673c5ad22691957d6af5c11b6421e0ea01d42ca4169e7918ba0d'), hex('e5210f12786811d3f4b7959d0538ae2c31dbe7106fc03c3efc4cd549c715a493')], hex('95cbde9476e8907d7aade45cb4b873f88b595a68799fa152e6f8f7647aac7957'));
const P = 2n ** 255n - 19n, le = (x) => Buffer.from(Array.from({ length: 32 }, (_, i) => Number((x >> BigInt(8 * i)) & 255n)));
const small = [0n, 1n, 325606250916557431795983626356110631294008115727848805560023387167927233504n, 39382357235489614581723060781553021112529911719440698176882885853963445705823n, P - 1n, P, P + 1n];
for (const u of [...small, ...small.map((x) => x + 2n ** 255n), 2n, P + 2n, 2n ** 255n - 1n, 2n ** 256n - 1n, 2n ** 255n + 9n]) { const a = some(32); ask('x25519', [a, le(u % 2n ** 256n)], agree(a, le(u % 2n ** 256n))); }

// ── ed25519 ──
const RFC = [['9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', ''], ['4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb', '72'], ['c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7', 'af82']];
const sign = (secret, t) => C.sign(null, t, der('70', secret));
const good = (p, t, s) => { try { return C.verify(null, t, spki('70', p), s) ? 'yes' : 'no'; } catch { return 'no'; } };
const L = 2n ** 252n + 27742317777372353535851937790883648493n, num = (b) => b.reduceRight((a, x) => a * 256n + BigInt(x), 0n);
for (const [secret, t] of [...RFC.map(([a, b]) => [hex(a), hex(b)]), ...[0, 1, 111, 112, 200, 1023].map((n) => [some(32), some(n)])]) {
  const p = pub(der('70', secret)), s = sign(secret, t); ask('ed25519_public', [secret], p); ask('ed25519_sign', [secret, t], s); ask('ed25519_check', [p, t, s], 'yes'); if (good(p, t, s) !== 'yes') throw new Error('?');
}
{
  const secret = some(32), p = pub(der('70', secret)), t = some(40), s = sign(secret, t);
  const tries = [];
  for (let i = 0; i < 64; i += 5) { const bad = Buffer.from(s); bad[i] ^= 1 << (i % 8); tries.push([p, t, bad]); }
  for (let i = 0; i < 32; i += 6) { const bad = Buffer.from(p); bad[i] ^= 1 << (i % 8); tries.push([bad, t, s]); }
  tries.push([p, some(40), s], [p, t.subarray(1), s], [p, t, s.subarray(1)], [p.subarray(1), t, s], [p, t, Buffer.concat([s, Buffer.alloc(1)])]);
  // S + L says the same to a careless reader; so do S + 2L … as long as it fits
  for (let k = 1n; k < 15n; k += 4n) tries.push([p, t, Buffer.concat([s.subarray(0, 32), le(num(s.subarray(32)) + k * L)])]);
  tries.push([p, t, Buffer.concat([s.subarray(0, 32), le(L)])], [p, t, Buffer.concat([s.subarray(0, 32), le(L - 1n)])], [p, t, Buffer.concat([s.subarray(0, 32), Buffer.alloc(32, 255)])]);
  for (const x of tries) ask('ed25519_check', x, good(...x));
  // points of a small order, and other spellings of the same ones
  const low = [1n, P - 1n, 0n, 0x7a03ac9277fdc74ec6cc392cfa53202a0f67100d760b3cba4fd83d3d706a17c7n, 0x05fc536d880238b13933c6d305acdfd5f098eff289f4c345b027b2c28f95e826n];
  // OpenSSL also takes y above the prime and a sign on x = 0; RFC 8032 (5.1.3) says no
  const proper = (a) => { const y = num(a) % 2n ** 255n; return y < P && !((y === 1n || y === P - 1n) && a[31] > 127); };
  const spell = (y) => [le(y), le(y + 2n ** 255n), ...(y + P < 2n ** 255n ? [le(y + P)] : [])];
  for (const a of low.flatMap(spell)) for (const r of [le(1n), le(P - 1n), le(1n + P)]) for (const text of [some(3), some(4)]) { const sig = Buffer.concat([r, Buffer.alloc(32)]); ask('ed25519_check', [a, text, sig], proper(a) ? good(a, text, sig) : 'no'); }
  for (let y = 2n; y < 9n; y++) ask('ed25519_check', [le(y), t, s], good(le(y), t, s));
}

// ── letters ──
const every = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
for (const t of [every, ...[0, 1, 2, 3, 4, 5, 31, 32, 33].map(some)]) {
  ask('to_hex', [t], Buffer.from(t.toString('hex'))); ask('to_base64', [t], Buffer.from(t.toString('base64'))); ask('to_base64url', [t], Buffer.from(t.toString('base64url')));
  for (const k of ['hex', 'base64', 'base64url']) ask(`from_${k}`, [Buffer.from(t.toString(k))], t.length ? t : 'empty');
}
ask('from_hex', [Buffer.from('ABCDEFabcdef')], hex('abcdefabcdef'));
const WRONG = { hex: ['a', 'abc', 'g0', '0G', ' 00', '0x', '@@', '``', '::', '//', '\xe9\xe9'], base64: ['A', 'AA', 'AAA', 'AB==', 'AAB=', 'A===', '====', '=', 'AA=A', 'AAAA=', 'AA==AAAA', 'AA A', 'AAA\n', 'AA-_', '@AAA', '[AAA', '`AAA', '{AAA', 'AAA.', 'AAA,', 'AAA:', 'AA*A'], base64url: ['A', 'AB', 'AAB', 'AA==', 'AAA=', 'AA+/', 'AAA.', 'AA A', 'AA`A', 'AA^A'] };
for (const [k, all] of Object.entries(WRONG)) for (const s of all) ask(`from_${k}`, [Buffer.from(s, 'latin1')], '!');

writeFileSync(fileURLToPath(new URL('./vectors.txt', import.meta.url)), lines.join('\n') + '\n');
console.log(`${lines.length} answers`);
