#!/usr/bin/env node
// Secure connections of native programs (lang/stdlib/v2/tls.sdev), checked against
// Node's own (OpenSSL): ciphers and signatures, chains of certificates, real servers
// for TLS 1.3 and 1.2, and a server that misbehaves on purpose. Needs Linux:
//
//   wsl node scripts/test-tls.mjs            everything
//   wsl node scripts/test-tls.mjs --seed 7   other random values
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as crypto from 'node:crypto';
import http2 from 'node:http2'; import https from 'node:https';
import { generateAsm } from '../src/lang-bridge/native/codegen-x64.mjs';
import { link } from '../src/lang-bridge/native/link.mjs';
import { RUNTIME } from '../src/lang-bridge/extended/runtime.mjs';
import { ownNetwork } from './own-network.mjs';
import { WAYS, badServer } from './tls/bad-server.mjs';

if (process.platform !== 'linux') { console.error('native programs with secure connections run on Linux: wsl node scripts/test-tls.mjs'); process.exit(2); }
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..');
await ownNetwork();
const dir = mkdtempSync(join(tmpdir(), 'sdev-tls-'));
const certs = JSON.parse(readFileSync(join(here, 'tls/certificates.json'), 'utf8'));
let passed = 0, failed = 0;
const check = (name, good, more = '') => { if (good) passed++; else { failed++; console.log(`✗ ${name} ${more}`); } };
const text = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const build = (name, source, opts) => { const at = join(dir, name); link(generateAsm(source, opts), at, { tmpDir: mkdtempSync(join(dir, 'b-')), target: 'x64' }); return at; };
const run = (exe, env, cwd) => new Promise((ok) => {
  const p = spawn(exe, [], { cwd, env: { ...process.env, ...env } }); let out = '', err = '';
  const late = setTimeout(() => p.kill('SIGKILL'), 45000);
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  p.on('close', (code, signal) => { clearTimeout(late); ok({ code, signal, out, err }); });
});
writeFileSync(join(dir, 'root.pem'), '# ours\n' + certs.root);
const env = { SSL_CERT_FILE: join(dir, 'root.pem') };

// ── values ──
let state = Number(process.argv[process.argv.indexOf('--seed') + 1]) || 1;
const R = (n) => { const out = []; while (out.length < n) { out.push(...crypto.createHash('sha256').update(`${state++}`).digest()); } return Buffer.from(out.slice(0, n)); };
const pick = (n) => R(4).readUInt32LE() % n;
const lines = []; const add = (op, ...a) => lines.push([op, ...a.map((x) => (Buffer.isBuffer(x) ? x.toString('hex') || '-' : String(x)))].join(' '));
const NAME = { 32: 'sha256', 48: 'sha384', 64: 'sha512' };
for (const n of [0, 1, 15, 16, 17, 55, 56, 63, 64, 65, 111, 112, 119, 120, 127, 128, 129, 255, 256, 257, ...Array.from({ length: 25 }, () => pick(900))]) {
  const d = n % 7 === 0 ? Buffer.alloc(n, 255) : R(n);
  for (const s of [32, 48, 64]) add('sha', s, d, crypto.createHash(NAME[s]).update(d).digest());
  if (n <= 700) for (const s of [32, 48]) { const k = R(1 + pick(60)); add('hmac', s, k, d, crypto.createHmac(NAME[s], k).update(d).digest()); }
  for (const [kind, size, c] of [[1, 16, 'aes-128-gcm'], [2, 32, 'aes-256-gcm'], [3, 32, 'chacha20-poly1305']]) {
    const k = R(size), iv = R(12), extra = R([5, 13, 16, 20][pick(4)]), e = crypto.createCipheriv(c, k, iv, { authTagLength: 16 }); e.setAAD(extra, { plaintextLength: n });
    add('seal', kind, k, iv, extra, d, Buffer.concat([e.update(d), e.final(), e.getAuthTag()]));
  }
}
const pre = Buffer.from('302e020100300506032b656e04220420', 'hex'), xkey = (b) => crypto.createPrivateKey({ key: Buffer.concat([pre, b]), format: 'der', type: 'pkcs8' });
const xpub = (b) => crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), b]), format: 'der', type: 'spki' });
for (let i = 0; i < 12; i++) { const a = R(32), b = R(32); add('x25519', a, b, crypto.diffieHellman({ privateKey: xkey(a), publicKey: xpub(b) })); }
const LE = (v) => Buffer.from(v.toString(16).padStart(64, '0'), 'hex').reverse(), P = 2n ** 255n - 19n;
for (const v of [0n, 1n, P - 1n, P, P + 1n, 325606250916557431795983626356110631294008115727848805560023387167927233504n]) add('x25519', R(32), LE(v), 0);
for (const [size, curve] of [[32, 'prime256v1'], [48, 'secp384r1']]) {
  const order = BigInt(size === 32 ? '0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551' : '0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973');
  const N = (v) => Buffer.from(v.toString(16).padStart(size * 2, '0'), 'hex'), V = (b) => BigInt('0x' + b.toString('hex'));
  const point = (k) => k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-2 * size);
  for (let i = 0; i < 3; i++) {
    const k = crypto.generateKeyPairSync('ec', { namedCurve: curve }), q = point(k), e = crypto.createECDH(curve); e.generateKeys();
    add('times', size, q, Buffer.concat([Buffer.alloc(size - e.getPrivateKey().length), e.getPrivateKey()]), e.computeSecret(Buffer.concat([Buffer.from([4]), q])));
    for (const h of [32, 48, 64]) {
      const m = R(40), d = crypto.createHash(NAME[h]).update(m).digest(), s = crypto.sign(NAME[h], m, { key: k.privateKey, dsaEncoding: 'ieee-p1363' }), a = s.subarray(0, size), b = s.subarray(size), bad = Buffer.from(d); bad[pick(Math.min(h, size))] ^= 1;
      add('ecdsa', size, q, a, b, d, 1); add('ecdsa', size, q, a, N(order - V(b)), d, 1); add('ecdsa', size, q, a, b, bad, 0); add('ecdsa', size, q, b, a, d, 0);
      for (const [x, y] of [[N(0n), b], [a, N(0n)], [N(order), b], [a, N(order)], [N(0n), N(0n)]]) add('ecdsa', size, q, x, y, d, 0);
    }
    add('point', size, q, 1); const off = Buffer.from(q); off[off.length - 1] ^= 1; add('point', size, off, 0);
  }
  add('point', size, Buffer.alloc(2 * size), 0); add('point', size, Buffer.alloc(2 * size, 255), 0);
}
for (const bits of [2048, 3072]) {
  const k = crypto.generateKeyPairSync('rsa', { modulusLength: bits }), n = Buffer.from(k.publicKey.export({ format: 'jwk' }).n, 'base64url');
  for (const h of [32, 48, 64]) {
    const m = R(40), d = crypto.createHash(NAME[h]).update(m).digest(), PSS = { key: k.privateKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING };
    const s1 = crypto.sign(NAME[h], m, k.privateKey), s3 = crypto.sign(NAME[h], m, { ...PSS, saltLength: h }), other = R(h);
    add('rsa1', n, 65537, s1, d, 1); add('rsa3', n, 65537, s3, d, 1); add('rsa1', n, 65537, s3, d, 0); add('rsa3', n, 65537, s1, d, 0); add('rsa1', n, 65537, s1, other, 0); add('rsa3', n, 65537, s3, other, 0);
    add('rsa3', n, 65537, crypto.sign(NAME[h], m, { ...PSS, saltLength: h - 1 }), d, 0); add('rsa1', n, 65537, n, d, 0);
  }
}
// ── chains of certificates ──
const der = (pem) => new crypto.X509Certificate(pem).raw, now = 1798243200, M = certs.middle; // 26 December 2026
const chain = (why, host, list, when = now) => lines.push(['chain', 'x', host, when, ...list.map((c) => (Buffer.isBuffer(c) ? c : der(c)).toString('hex')), why].join(' '));
for (const k of ['ec', 'ec384', 'rsa']) chain(0, 'localhost', [certs[k].cert, M]);
chain(0, 'localhost', [certs.ec.cert, certs.self.cert, M, certs.root]); chain(0, 'a.wild.test', [certs.ec.cert, M]);
chain(3, 'wild.test', [certs.ec.cert, M]); chain(3, 'a.b.wild.test', [certs.ec.cert, M]); chain(3, 'example.com', [certs.ec.cert, M]); chain(3, '127.0.0.1', [certs.ec.cert, M]);
chain(6, 'a.forbidden.test', [certs.ec.cert, M]); chain(8, 'localhost', [certs.ec.cert]); chain(5, 'localhost', [certs.ec.cert, certs.middleNoCa]); chain(5, 'localhost', [certs.notForServers.cert, M]);
chain(1, 'localhost', [certs.outOfDate.cert, M]); chain(8, 'localhost', [certs.self.cert]); chain(4, 'localhost', [certs.strangeRoot.cert, M]); chain(1, 'localhost', [certs.ec.cert, M], 5000000000); chain(2, 'localhost', [certs.ec.cert, M], 1700000000);
const values = lines.length;
// one byte changed, lost or added anywhere must never be trusted
const leaf = der(certs.ec.cert), broken = [];
for (let i = 0; i < 400; i++) {
  const b = Buffer.from(leaf), at = pick(b.length), c = i % 3 === 0 ? (b[at] ^= 1 << pick(8), b) : i % 3 === 1 ? Buffer.concat([b.subarray(0, at), b.subarray(at + 1)]) : Buffer.concat([b.subarray(0, at), R(1), b.subarray(at)]);
  if (!c.equals(leaf)) broken.push(['chain', 'x', 'localhost', now, c.toString('hex'), der(M).toString('hex'), 0].join(' '));
}
const program = (data, name) => { writeFileSync(join(dir, name), data.join('\n')); return build(name + '.exe', '#!sdev v2\n' + RUNTIME + text(join(here, 'tls/primitives.sdev')).replace('DATA', `read_file(${JSON.stringify(join(dir, name))})`)); };
const [a, b] = await Promise.all([run(program(lines, 'values'), env), run(program(broken, 'broken'), env)]);
check('ciphers, signatures and certificates', a.out.endsWith(`${values} of ${values}\n`), a.out.slice(0, 600) + a.err + (a.signal ?? ''));
check('damaged certificates', b.out.endsWith(`0 of ${broken.length}\n`), b.out.slice(-200) + b.err + (b.signal ?? ''));
console.log(`${values} values and ${broken.length} damaged certificates checked`);

// ── servers ──
const want = []; const urls = [];
const real = (name, expect, cert, opts, path = '/') => new Promise((ok) => {
  const two = opts.http2, s = (two ? http2.createSecureServer : https.createServer)({ key: certs[cert].key, cert: certs[cert].cert + (opts.alone ? '' : M), ...opts }, (q, r) => { let n = 0; q.on('data', (d) => (n += d.length)); q.on('end', () => (q.url === '/big' ? r.end('x'.repeat(300000)) : r.end(q.method === 'PUT' ? String(n) : two ? `good ${q.httpVersion}` : 'good'))); });
  s.on('upgrade', (q, sock) => {
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    sock.once('data', (d) => { const t = Buffer.from(d.subarray(6, 6 + (d[1] & 127))); t.forEach((x, i) => (t[i] = x ^ d[2 + (i % 4)])); sock.write(Buffer.concat([Buffer.from([129, t.length]), t])); });
    sock.on('error', () => {});
  });
  s.on('tlsClientError', () => {}); s.unref();
  s.listen(0, '127.0.0.1', () => { urls.push(`${path === 'wss' ? 'wss' : 'https'}://localhost:${s.address().port}${path === 'wss' ? '/' : path}`); want.push([name, expect]); ok(); });
});
const T3 = { minVersion: 'TLSv1.3' }, T2 = { maxVersion: 'TLSv1.2' };
for (const c of ['ec', 'ec384', 'rsa']) for (const u of ['TLS_CHACHA20_POLY1305_SHA256', 'TLS_AES_128_GCM_SHA256', 'TLS_AES_256_GCM_SHA384']) await real(`1.3 ${c} ${u}`, 'ok good', c, { ...T3, ciphers: u });
for (const [c, l] of [['ec', 'ECDSA'], ['ec384', 'ECDSA'], ['rsa', 'RSA']]) for (const u of ['CHACHA20-POLY1305', 'AES128-GCM-SHA256', 'AES256-GCM-SHA384']) await real(`1.2 ${c} ${u}`, 'ok good', c, { ...T2, ciphers: `ECDHE-${l}-${u}` });
for (const g of ['P-256', 'P-384']) { await real(`1.3 with ${g}`, 'ok good', 'ec', { ...T3, ecdhCurve: g }); await real(`1.2 with ${g}`, 'ok good', 'rsa', { ...T2, ecdhCurve: g }); }
await real('asks for a certificate (1.3)', 'ok good', 'ec', { ...T3, requestCert: true, rejectUnauthorized: false }); await real('asks for a certificate (1.2)', 'ok good', 'ec', { ...T2, requestCert: true, rejectUnauthorized: false });
for (const [v, t] of [['1.3', T3], ['1.2', T2]]) { await real(`much down ${v}`, 'ok ' + 'x'.repeat(300000), 'ec', t, '/big'); await real(`much up ${v}`, 'ok 2000000', 'ec', t, '/upload'); await real(`WebSocket ${v}`, 'ok ping', 'ec', t, 'wss'); }
for (const [v, t] of [['1.3', T3], ['1.2', T2]]) {
  await real(`HTTP/2 ${v}`, 'ok good 2.0', 'ec', { ...t, http2: true }); await real(`HTTP/2 or 1.1 ${v}`, 'ok good 2.0', 'rsa', { ...t, http2: true, allowHTTP1: true }); await real(`HTTP/1.1 only ${v}`, 'ok good', 'ec', { ...t, ALPNProtocols: ['http/1.1'] });
  await real(`much down, HTTP/2 ${v}`, 'ok ' + 'x'.repeat(300000), 'ec', { ...t, http2: true }, '/big'); await real(`much up, HTTP/2 ${v}`, 'ok 2000000', 'ec', { ...t, http2: true }, '/upload');
}
const NO = 'its certificate cannot be trusted (';
await real('another name', NO + 'it belongs to another name)', 'otherName', {}); await real('out of date', NO + 'it is out of date)', 'outOfDate', {}); await real('self-signed', NO + 'nobody this computer trusts vouches for it)', 'self', { alone: true }); await real('no middle', NO + 'nobody this computer trusts vouches for it)', 'ec', { alone: true });
await real('not for servers', NO + 'it is not meant for this)', 'notForServers', {}); await real('another root of that name', NO + 'a signature in it is wrong)', 'strangeRoot', { alone: true });
await real('old ciphers only', 'it knows no cipher that we know', 'rsa', { ...T2, ciphers: 'AES128-SHA' });
const complaints = [];
for (const [kind, ways] of Object.entries(WAYS)) for (const how of ways) { urls.push(`https://localhost:${await badServer(how, certs, (m) => complaints.push(m))}/`); want.push([`bad server: ${how}`, kind === 'good' ? 'ok good' : 'no ']); }
writeFileSync(join(dir, 'urls'), urls.join('\n'));
const client = build('client', text(join(here, 'tls/client.sdev')), { readModule: (p) => text(join(root, p)) });
const c = await run(client, env, dir), got = c.out.split('\n');
want.forEach(([name, expect], i) => { const g = got[i] ?? ''; check(name, expect === 'no ' ? g.startsWith(expect) : expect.startsWith('ok') ? g === expect : g.startsWith('no ') && g.includes(expect), `got: ${g.slice(0, 150)}`); });
check('the client ended well', c.code === 0 && c.err === '', `${c.code} ${c.signal} ${c.err.slice(0, 300)}`);
check('the client kept to the rules', complaints.length === 0, complaints.join('; '));
rmSync(dir, { recursive: true, force: true });
console.log(`secure connections: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
