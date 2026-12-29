#!/usr/bin/env node
// gRPC in lang/stdlib/v2/grpc.sdev and protobuf.sdev, and `sdev proto`. The messages are
// compared with Google's protobuf (scripts/grpc/vectors.txt), the calls are made with
// Node's HTTP/2 on the other side, and with peers that keep to no rules.
//
//   node scripts/test-grpc.mjs                 with `sdev run`
//   node scripts/test-grpc.mjs --only client   one part: messages, mistakes, server, client
//   wsl node scripts/test-grpc.mjs --native    the same as x86-64 programs
//   wsl node scripts/test-grpc.mjs --with /tmp/sdev-vm    the same with that virtual machine
import http2 from 'node:http2';
import { deflateSync, gunzipSync, gzipSync } from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { badServer, cat, flood, frame, list, num } from './http2/raw.mjs';
import { ownNetwork } from './own-network.mjs';

await ownNetwork();
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = mkdtempSync(join(tmpdir(), 'sdev-grpc-'));
const native = process.argv.includes('--native'), machine = process.argv.includes('--with') && process.argv[process.argv.indexOf('--with') + 1];
let passed = 0, failed = 0; const running = new Set();
const check = (name, good, more = '') => { if (good) passed++; else if (++failed <= 25) console.log(`✗ ${name} ${String(typeof more === 'string' ? more : JSON.stringify(more)).slice(0, 400)}`); };
const text = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ── the code `sdev proto` makes ──
const sdev = join(root, 'bin/sdev.mjs');
const protos = (...names) => names.map((n) => [n + '.sdev', (() => { const r = spawnSync(process.execPath, [sdev, 'proto', `scripts/grpc/${n}.proto`], { cwd: root, encoding: 'utf8' }); check(`sdev proto ${n}.proto`, r.status === 0 && r.stderr === '', r.stderr); return r.stdout; })()]);

/** Starts a program of scripts/grpc/ in a folder of its own. */
async function start(name, files = {}) {
  const at = join(dir, name); mkdirSync(at);
  for (const [f, t] of Object.entries(files)) writeFileSync(join(at, f), t);
  const file = join(at, name + '.sdev'), read = (p) => text(p.startsWith('lang/') ? join(root, p) : join(at, p));
  writeFileSync(file, text(join(root, 'scripts/grpc', name + '.sdev')));
  let run = [process.execPath, sdev, 'run', file];
  if (native) {
    const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs'), { link } = await import('../src/lang-bridge/native/link.mjs');
    run = [join(at, 'program')]; link(generateAsm(text(file), { readModule: read }), run[0], { tmpDir: at, target: 'x64' });
  } else if (machine) {
    const { prelink } = await import('../src/lang-bridge/prelink.mjs');
    run = [machine, join(at, 'program.sdev')]; writeFileSync(run[1], prelink(text(file), read));
  }
  const p = spawn(run[0], run.slice(1), { cwd: at, env: { ...process.env, SSL_CERT_FILE: join(dir, 'root.pem'), NODE_EXTRA_CA_CERTS: join(dir, 'root.pem') } }); running.add(p); let out = '', err = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  const late = setTimeout(() => p.kill('SIGKILL'), 80000);
  const ended = new Promise((ok) => p.on('close', (code, signal) => { clearTimeout(late); running.delete(p); ok({ code, signal, out, err }); }));
  return { p, at, ended };
}

// ── messages ──
async function messages(made) {
  const s = await start('vectors', { ...Object.fromEntries(made), 'vectors.txt': text(join(root, 'scripts/grpc/vectors.txt')) });
  const e = await s.ended, got = e.out.trimEnd().split('\n'), want = text(join(root, 'scripts/grpc/vectors.txt')).trim().split('\n');
  check('the messages were read', e.code === 0 && got.length === want.length, `${e.code} ${e.signal} ${got.length} ${e.err}`);
  want.forEach((w, i) => { const [name, bytes, again] = w.split(' '); check(`message ${i}: ${name} ${bytes.slice(0, 60)}`, again === '-' ? got[i]?.startsWith('- ') : got[i] === again, `wanted ${again.slice(0, 120)}, got ${got[i]?.slice(0, 120)}`); });
}
/** .proto files with mistakes: [what, the file, what `sdev proto` must say] */
const MISTAKES = [
  ['syntax = "proto3"; message A { int32 x = 1; int32 y = 1; }', 'x.proto:1: y and x have the same number 1'],
  ['syntax = "proto3";\nmessage A { Nope x = 1; }', 'x.proto:2: there is no type called Nope'],
  ['syntax = "proto3"; message A { int32 x = 0; }', 'x has the number 0'], ['syntax = "proto3"; message A { int32 x = 19500; }', 'not from 19000 to 19999'],
  ['syntax = "proto3"; message A { required int32 x = 1; }', 'required does not exist in proto3'], ['syntax = "proto4";', 'is not known'],
  ['syntax = "proto2"; message A { optional group G = 1 { } }', 'groups'], ['syntax = "proto3"; message A { map<double, int32> x = 1; }', 'cannot be double'],
  ['syntax = "proto3"; enum E { A = 1; }', 'must be 0'], ['syntax = "proto3"; enum E { A = 0; B = 0; }', 'have the number 0'], ['syntax = "proto3"; message A {', 'never closed'],
  ['syntax = "proto3"; message A { oneof b { repeated int32 x = 1; } }', 'cannot be repeated'], ['syntax = "proto3"; import "no.proto";', 'no.proto cannot be found'],
  ['syntax = "proto3"; message A {} message A {}', 'already declared'], ['syntax = "proto3"; enum E { A = 0; } service S { rpc X (E) returns (E); }', 'only messages'],
  ['syntax = "proto3"; /* message', 'never ends'], ['syntax = "proto3"; message A { int32 x = 1 }', 'expected ";"'], ['syntax = "proto3"; message A { int32 x = 1; int32 x = 2; }', 'two fields called x'],
];
async function mistakes() {
  await Promise.all(MISTAKES.map(async ([source, want], i) => {
    const at = join(dir, `m${i}`); mkdirSync(at); writeFileSync(join(at, 'x.proto'), source);
    const p = spawn(process.execPath, [sdev, 'proto', 'x.proto'], { cwd: at }); let err = ''; p.stderr.on('data', (d) => (err += d));
    const code = await new Promise((ok) => p.on('close', ok)); check(`mistake: ${want}`, code === 1 && err.includes(want) && !err.includes('    at '), err);
  }));
}

// ── just enough protobuf ──
const varint = (n) => { const o = []; let v = BigInt.asUintN(64, BigInt(n)); while (v > 127n) { o.push(Number(v & 127n) + 128); v >>= 7n; } o.push(Number(v)); return Buffer.from(o); };
const words = (t) => { const b = Buffer.from(t); return b.length ? cat([10], varint(b.length), b) : b; };
const count = (n) => (n ? cat([8], varint(n)) : Buffer.alloc(0));
const unvarint = (b, i = 0) => { let v = 0n, s = 0n; for (;; i++) { v |= BigInt(b[i] & 127) << s; s += 7n; if (!(b[i] > 127)) return [Number(BigInt.asIntN(64, v)), i + 1]; } };
const unwords = (b) => { if (!b.length) return ''; const [n, i] = unvarint(b, 1); return b.subarray(i, i + n).toString(); };
const uncount = (b) => (b.length ? unvarint(b, 1)[0] : 0);
const pack = (m, sign = 0) => cat([sign], num(m.length, 4), m);
/** Cuts what arrives into messages. */
const cutter = (give) => { let b = Buffer.alloc(0); return (d) => { b = Buffer.concat([b, d]); while (b.length >= 5 && b.length >= 5 + b.readUInt32BE(1)) { const n = b.readUInt32BE(1); give(b.subarray(5, 5 + n), b[0]); b = b.subarray(5 + n); } }; };

// ── the sdev server ──
async function serverSide(made, stress = false) {
  const s = await start('server', Object.fromEntries(made));
  for (let i = 0; i < 400 && !(existsSync(join(s.at, 'port')) && text(join(s.at, 'port'))); i++) await pause(50);
  const port = Number(text(join(s.at, 'port')));
  const c = http2.connect(`http://127.0.0.1:${port}`); c.on('error', (e) => check('the connection holds', false, e.message));
  /** One call. `body` is sent as it is; `live(q, message)` may go on talking. */
  const call = (name, body, { heads = {}, live, on = c, service = 'test.v1.Greeter', type = 'application/grpc', end = true } = {}) => new Promise((ok) => {
    const q = on.request({ ':method': 'POST', ':path': `/${service}/${name}`, te: 'trailers', 'content-type': type, ...heads }, { endStream: false });
    const r = { heads: {}, trailers: {}, got: [], wrong: '', bytes: 0 };
    q.on('response', (h) => (r.heads = h)); q.on('trailers', (h) => (r.trailers = h)); q.on('error', (e) => (r.wrong = e.message));
    const cut = cutter((m, sign) => { r.got.push(m); live?.(q, m, r, sign); });
    q.on('data', (d) => { r.bytes += d.length; cut(d); });
    q.on('close', () => { const t = r.trailers['grpc-status'] !== undefined ? r.trailers : r.heads; r.status = t['grpc-status']; r.why = decodeURIComponent(t['grpc-message'] ?? ''); ok(r); });
    if (body) q.write(body); if (end) q.end();
    live?.(q, null, r);
  });
  const hello = (name, more) => call('SayHello', pack(words(name)), more);
  const is = (name, r, status, why, ...got) => check(name, r.status === String(status) && r.why === why && got.every((g, i) => r.got[i] !== undefined && unwords(r.got[i]) === g) && r.got.length === got.length, { status: r.status, why: r.why, got: r.got.slice(0, 3).map(unwords), wrong: r.wrong, http: r.heads[':status'] });

  if (stress) { // calls and talks for a minute: a connection must never freeze
    const t0 = Date.now(); let calls = 0, good = true;
    while (good && Date.now() - t0 < 50000) {
      const x = await call('Chat', null, { end: false, live: (q, m, x) => { const i = x.got.length; if (i < 500) q.write(pack(words(String(i + 1)))); else if (i === 500) q.end(); } }); good = x.status === '0'; check('a talk', good, `stopped after ${x.got.length} of 500, ${Date.now() - t0} ms and ${calls} calls`);
      for (let i = 0; good && i < 300; i++, calls++) { good = (await hello('x')).status === '0'; check('a call', good, `call ${calls} after ${Date.now() - t0} ms`); }
    }
    console.log(`${calls} calls between talks`); c.destroy(); return;
  }
  let r = await hello('Ana é', { heads: { 'x-me': 'me', 'x-raw-bin': Buffer.from([0, 255, 97]).toString('base64').replace(/=/g, '') } });
  is('one there, one back', r, 0, '', 'Hello, Ana é! me 0,255,97');
  check('what goes along', r.trailers['x-n'] === '5' && r.trailers['x-raw-bin'] === 'AP9h' && r.heads['content-type'] === 'application/grpc' && r.heads[':status'] === 200, r);
  is('nothing in the message', await hello(''), 0, '', 'Hello, ! - ');
  r = await hello('nobody'); is('an error of its own', r, 5, 'nobody é 100%\n'); check('what goes along with an error', r.trailers['x-more'] === '1', r.trailers);
  is('a handler that breaks', await hello('boom'), 2, 'Something went wrong here.');
  is('no such call', await call('Nope', pack(words('x'))), 12, 'Not Found'); is('no such service', await call('SayHello', pack(words('x')), { service: 'test.v2.Greeter' }), 12, 'Not Found');
  for (const type of ['application/grpc+proto', 'application/grpc;charset=x']) is(type, await hello('x', { type }), 0, '', 'Hello, x! - ');
  r = await hello('x', { type: 'application/json' }); check('another kind of body', r.heads[':status'] === 415, r.heads);
  const page = await fetch(`http://127.0.0.1:${port}/`); check('a page at the same door', (await page.text()) === 'a page');
  const old = await fetch(`http://127.0.0.1:${port}/test.v1.Greeter/SayHello`, { method: 'POST', body: 'x', headers: { 'content-type': 'application/grpc' } }); check('HTTP/1.1', old.status === 505, old.status);

  // messages that are not what they should be
  is('no message', await call('SayHello', null), 13, 'there is no message where one was expected');
  is('two messages', await call('SayHello', cat(pack(words('a')), pack(words('b')))), 13, 'there is more than one message where one was expected');
  is('a compressed one that does not say how', await call('SayHello', pack(words('a'), 1)), 12, 'a message is packed in a way that sdev does not know');
  is('packed as nobody knows', await call('SayHello', pack(words('a'), 1), { heads: { 'grpc-encoding': 'nope' } }), 12, 'a message is packed in a way that sdev does not know');
  // packed ones
  const long = 'one two '.repeat(500), zip = { heads: { 'grpc-encoding': 'gzip', 'grpc-accept-encoding': 'identity, gzip' } };
  is('packed with gzip', await call('SayHello', pack(gzipSync(words('Ana')), 1), { heads: { 'grpc-encoding': 'gzip' } }), 0, '', 'Hello, Ana! - '); is('packed with deflate', await call('SayHello', pack(deflateSync(words('Ana')), 1), { heads: { 'grpc-encoding': 'deflate' } }), 0, '', 'Hello, Ana! - ');
  is('damaged packing', await call('SayHello', pack(gzipSync(words('Ana')).subarray(0, 20), 1), zip), 13, 'a message is packed, but damaged');
  is('one that unpacks to too much', await call('SayHello', pack(gzipSync(Buffer.alloc(5000000)), 1), zip), 8, 'a message is too large: at most 4194304 bytes are allowed');
  const signs = []; r = await call('SayHello', pack(gzipSync(words(long)), 1), { ...zip, live: (q, m, x, sign) => m && signs.push(sign) });
  check('the answer is packed too', r.status === '0' && signs.join() === '1' && r.heads['grpc-encoding'] === 'gzip' && r.bytes < 200 && unwords(gunzipSync(r.got[0])) === `Hello, ${long}! - `, { ...r, got: signs });
  signs.length = 0; r = await call('SayHello', pack(gzipSync(words(long)), 1), { heads: { 'grpc-encoding': 'gzip' }, live: (q, m, x, sign) => m && signs.push(sign) }); check('but only for whoever can read it', signs.join() === '0' && !r.heads['grpc-encoding'], signs);
  is('half a message', await call('SayHello', pack(words('abcdef')).subarray(0, 9)), 13, 'a message breaks off'); is('half a length', await call('SayHello', Buffer.from([0, 0, 0])), 13, 'a message breaks off');
  is('4 GB announced', await call('SayHello', Buffer.from([0, 255, 255, 255, 255, 1]), { end: false }), 8, 'a message is too large: more than 1000000000 bytes, and at most 4194304 are allowed');
  r = await call('SayHello', pack(Buffer.from([10, 200, 1, 97]))); check('broken protobuf', r.status === '13' && r.why.startsWith('a message cannot be read: '), r);
  r = await call('SayHello', pack(Buffer.from([10, 1, 255]))); check('a text that is none', r.status === '13' && r.why.startsWith('a message cannot be read: '), r);
  const slowly = pack(words('bit by bit')); r = await call('SayHello', null, { end: false, live: async (q, m) => { if (m) return; for (const b of slowly) { q.write(Buffer.from([b])); await pause(2); } q.end(); } }); is('byte by byte', r, 0, '', 'Hello, bit by bit! - ');
  const big = Buffer.alloc(4194304 - 5, 7), blob = cat([10], varint(big.length), big); r = await call('Echo', pack(blob.subarray(0, blob.length))); check('4 MB there and back', r.status === '0' && r.got[0]?.length >= big.length && r.got[0].includes(big), { status: r.status, why: r.why, n: r.got[0]?.length });
  r = await call('Echo', pack(Buffer.alloc(4194305))); check('more than 4 MB', r.status === '8', r.status);

  // time
  let t = Date.now(); r = await hello('wait', { heads: { 'grpc-timeout': '150m' } }); const took = Date.now() - t; is('a deadline', r, 4, 'it took too long', ...r.got.map(unwords)); check('it ends in time', took > 100 && took < 1500, took); check('the handler saw it', text(join(s.at, 'gone')) === 'late', text(join(s.at, 'gone')));
  for (const [w, most, least] of [['2S', 2000, 1000], ['1M', 60000, 59000], ['1H', 3600000, 3590000], ['1500000u', 1500, 500], ['90000000n', 90, 1], ['99999999H', 1e9, 9e8], ['5x', 1e9, 9e8], ['m', 1e9, 9e8], ['-5m', 1e9, 9e8], ['123456789m', 1e9, 9e8]]) { r = await hello('left', { heads: { 'grpc-timeout': w } }); const n = Number(unwords(r.got[0] ?? Buffer.from([10, 1, 48]))); check(`grpc-timeout: ${w}`, n <= most && n >= least, n); }
  rmSync(join(s.at, 'gone')); await call('SayHello', pack(words('wait')), { live: (q, m) => { if (!m) setTimeout(() => q.close(8), 100); } });
  for (let i = 0; i < 40 && !existsSync(join(s.at, 'gone')); i++) await pause(25); await pause(20); check('given up by the caller', existsSync(join(s.at, 'gone')) && text(join(s.at, 'gone')) === 'cancelled');

  // many messages
  const numbers = (x) => x.got.map(uncount);
  r = await call('CountTo', pack(count(5))); check('many back', r.status === '0' && numbers(r).join() === '1,2,3,4,5', r); r = await call('CountTo', pack(count(-3))); check('many and then an error', r.status === '10' && r.why === 'enough' && numbers(r).join() === '1,2,3', r);
  t = Date.now(); r = await call('CountTo', pack(count(20000))); check('20000 back', r.status === '0' && r.got.length === 20000 && uncount(r.got[19999]) === 20000, r.got.length); console.log(`20000 messages down: ${Date.now() - t} ms`);
  t = Date.now(); r = await call('AddUp', cat(...Array.from({ length: 20000 }, (_, i) => pack(count(i + 1))))); check('20000 there', r.status === '0' && uncount(r.got[0]) === 200010000, r); console.log(`20000 messages up: ${Date.now() - t} ms`);
  r = await call('AddUp', null); check('none there', r.status === '0' && uncount(r.got[0]) === 0, r);
  r = await call('AddUp', cat(pack(count(5)), pack(count(-1))), { end: false }); check('an answer before the end', r.status === '0' && uncount(r.got[0]) === -1, r);
  const talk = (n, more = {}) => call('Chat', null, { end: false, live: (q, m, x) => { const i = x.got.length; if (m && i <= n && unwords(m) !== `you said ${i}`) x.bad = unwords(m); if (i < n) q.write(pack(words(String(i + 1)))); else if (i === n) q.end(); }, ...more });
  t = Date.now(); r = await talk(500); check('there and back 500 times', r.status === '0' && !r.bad && r.got.length === 501 && unwords(r.got[500]) === 'bye', { ...r, got: r.got.length }); console.log(`500 times there and back: ${Date.now() - t} ms`);
  const talks = await Promise.all(Array.from({ length: 60 }, () => talk(30))); check('60 talks at once', talks.every((x) => x.status === '0' && !x.bad && x.got.length === 31));
  r = await call('Chat', cat(pack(words('a')), pack(words('stop')), pack(words('b'))), { end: false }); is('an error in the middle', r, 11, 'stopped', 'you said a');
  t = Date.now(); const slow = await Promise.all(Array.from({ length: 80 }, () => hello('slow'))); check('80 slow ones at once', slow.every((x) => x.status === '0') && Date.now() - t < 2500, Date.now() - t);
  t = Date.now(); let fine = true; for (let i = 0; i < 1500 && fine; i++) fine = (await hello('x')).status === '0'; check('1500 one after another', fine); console.log(`1500 calls one after another: ${Date.now() - t} ms`);

  // somebody who does not read: the server waits and does not pile it up
  rmSync(join(s.at, 'counted'), { force: true }); const lazy = http2.connect(`http://127.0.0.1:${port}`); lazy.on('error', () => {});
  const q = lazy.request({ ':method': 'POST', ':path': '/test.v1.Greeter/CountTo', te: 'trailers', 'content-type': 'application/grpc' }); q.on('error', () => {}); q.pause(); q.end(pack(count(1000000)));
  await pause(400); check('it waits for a reader', !existsSync(join(s.at, 'counted'))); is('and answers others meanwhile', await hello('y'), 0, '', 'Hello, y! - ');
  q.close(8); for (let i = 0; i < 80 && !existsSync(join(s.at, 'counted')); i++) await pause(25); check('and stops when the reader leaves', existsSync(join(s.at, 'counted'))); lazy.destroy();
  // somebody who sends without end to a handler that does not read
  const gone = http2.connect(`http://127.0.0.1:${port}`); gone.on('error', () => {}); const w = gone.request({ ':method': 'POST', ':path': '/test.v1.Greeter/AddUp', te: 'trailers', 'content-type': 'application/grpc' }); w.on('error', () => {}); w.write(pack(count(1))); await pause(50); gone.destroy(); await pause(50);
  is('after a visitor who vanished', await hello('z'), 0, '', 'Hello, z! - ');
  c.close(); if (native) console.log('memory of the server:', /VmHWM:\s*(.*)/.exec(readFileSync(`/proc/${s.p.pid}/status`, 'utf8'))[1]);
  s.p.kill(); const e = await s.ended; check('it said what went wrong here', (e.out + e.err).trim() === 'gRPC /test.v1.Greeter/SayHello: broken on purpose', e.out + e.err);
}

// ── the sdev client ──
const H = (id, ...h) => frame(1, 4, id, list([':status', '200'], ['content-type', 'application/grpc'], ...h)), only = (id, ...h) => frame(1, 5, id, list([':status', '200'], ['content-type', 'application/grpc'], ...h)), T = (id, ...h) => frame(1, 5, id, list(...h));
const D = (id, ...b) => frame(0, 0, id, cat(...b)), hey = pack(words('hey')), fine = ['grpc-status', '0'], good = (id) => cat(H(id), D(id, hey), T(id, fine));
const SERVERS = [
  ['a good answer', good, 'ok hey'], ['in crumbs', (id) => cat(H(id), ...[...hey].map((b) => D(id, [b])), T(id, fine)), 'ok hey'],
  ['an empty message', (id) => cat(H(id), D(id, pack(Buffer.alloc(0))), T(id, fine)), 'ok '], ['unknown fields', (id) => cat(H(id), D(id, pack(cat([24, 1], words('hey'), [34, 1, 0]))), T(id, fine)), 'ok hey'],
  ['an error', (id) => cat(H(id), T(id, ['grpc-status', '5'], ['grpc-message', 'not%20here %C3%A9'], ['x-more', 'm'])), 'no GrpcNotFound not here é m'],
  ['an error at once', (id) => only(id, ['grpc-status', '16'], ['grpc-message', 'who%3F'], ['x-more', 'm']), 'no GrpcUnauthenticated who? m'],
  ['an error after the answer', (id) => cat(H(id), D(id, hey), T(id, ['grpc-status', '10'])), 'no GrpcAborted '],
  ['words that are badly written', (id) => only(id, ['grpc-status', '3'], ['grpc-message', '100% %zz%4']), 'no GrpcInvalidArgument 100% %zz%4'],
  ['a status that is not known', (id) => only(id, ['grpc-status', '99']), 'no GrpcUnknown '], ['a status that is no number', (id) => only(id, ['grpc-status', 'x']), 'no GrpcUnknown '], ['an empty status', (id) => only(id, ['grpc-status', '']), 'no GrpcUnknown '],
  ['a status like 0', (id) => cat(H(id), D(id, hey), T(id, ['grpc-status', '00'])), 'no GrpcUnknown '],
  ['no status', (id) => cat(H(id), D(id, hey), T(id, ['x', 'y'])), 'no GrpcUnknown the answer ended without'], ['no trailers', (id) => cat(H(id), frame(0, 1, id, hey)), 'no GrpcUnknown the answer ended without'],
  ['fine, but no message', (id) => cat(H(id), T(id, fine)), 'no GrpcInternal there is no message'], ['fine at once, but no message', (id) => only(id, fine), 'no GrpcInternal there is no message'],
  ['two messages', (id) => cat(H(id), D(id, hey, hey), T(id, fine)), 'no GrpcInternal there is more than one'],
  ['a compressed one', (id) => cat(H(id), D(id, pack(words('hey'), 1)), T(id, fine)), 'no GrpcInternal a message is packed in a way'], ['a sign that does not exist', (id) => cat(H(id), D(id, pack(words('hey'), 77)), T(id, fine)), 'no GrpcInternal a message is packed in a way'],
  ['one packed with gzip', (id) => cat(H(id, ['grpc-encoding', 'gzip']), D(id, pack(gzipSync(words('hey')), 1)), T(id, fine)), 'ok hey'], ['one packed with gzip, damaged', (id) => cat(H(id, ['grpc-encoding', 'gzip']), D(id, pack(gzipSync(words('hey')).subarray(1), 1)), T(id, fine)), 'no GrpcInternal a message is packed, but damaged'],
  ['one that unpacks to too much', (id) => cat(H(id, ['grpc-encoding', 'gzip']), D(id, pack(gzipSync(Buffer.alloc(5000000)), 1)), T(id, fine)), 'no GrpcResourceExhausted a message is too large: at most'],
  ['4 GB', (id) => cat(H(id), D(id, [0, 255, 255, 255, 255], 'x')), 'no GrpcResourceExhausted a message is too large: more than'], ['just too much', (id) => cat(H(id), D(id, [0, 0, 64, 0, 1], 'x')), 'no GrpcResourceExhausted a message is too large: 4194305'],
  ['half a message', (id) => cat(H(id), D(id, hey.subarray(0, 7)), T(id, fine)), 'no GrpcInternal a message breaks off'], ['half a message and gone', (id) => cat(H(id), D(id, hey.subarray(0, 7))), 'no GrpcUnavailable ', { end: true }],
  ['broken protobuf', (id) => cat(H(id), D(id, pack(Buffer.from([10, 9, 97]))), T(id, fine)), 'no GrpcInternal a message cannot be read'],
  ['a web page', (id) => cat(frame(1, 4, id, list([':status', '200'], ['content-type', 'text/html'])), frame(0, 1, id, '<p>')), 'no GrpcUnknown the other side does not answer with gRPC, but with status 200'],
  ['503', (id) => frame(1, 5, id, list([':status', '503'])), 'no GrpcUnavailable the other side does not'], ['404', (id) => frame(1, 5, id, list([':status', '404'])), 'no GrpcUnimplemented '], ['403', (id) => frame(1, 5, id, list([':status', '403'])), 'no GrpcPermissionDenied '],
  ['wait first', (id) => cat(frame(1, 4, id, list([':status', '100'])), good(id)), 'ok hey'], ['enough', (id) => cat(good(id), frame(3, 0, id, num(0, 4))), 'ok hey'],
  ...[[8, 'GrpcCancelled'], [2, 'GrpcInternal'], [7, 'GrpcUnavailable'], [11, 'GrpcResourceExhausted'], [12, 'GrpcPermissionDenied']].map(([n, w]) => [`gives up with ${n}`, (id) => frame(3, 0, id, num(n, 4)), `no ${w} `]),
  ['goodbye before every answer', () => frame(7, 0, 0, cat(num(0, 4), num(0, 4))), 'no GrpcUnavailable '], ['leaves at once', () => null, 'no GrpcUnavailable '], ['speaks HTTP/1.1', () => 'HTTP/1.1 400 Bad Request\r\n\r\n', 'no GrpcUnavailable ', { bare: true }],
  ['trailers that do not end', (id) => cat(H(id), D(id, hey), frame(1, 4, id, list(fine))), 'no Grpc'], ['pings without end', () => flood(frame(6, 0, 0, '12345678'), 5000), 'no Grpc'], ['nothing without end', (id) => cat(H(id), flood(frame(0, 0, id), 5000)), 'no Grpc'],
  ['trailers without end', (id) => cat(H(id), frame(1, 1, id, list(fine)), flood(frame(9, 0, id, Buffer.alloc(16000)), 40)), 'no Grpc'],
];
async function clientSide(made) {
  const complaints = [], s = http2.createServer({ settings: { maxConcurrentStreams: 30 } }); let refusals = 2, sawClose = 0, packed = 0;
  // the same with a certificate (the C machine has no secure connections)
  const certs = JSON.parse(text(join(root, 'scripts/tls/certificates.json'))), m = certs.middle;
  // Node trusts one that signed itself; it refuses the others for a second name in them
  const safe = http2.createSecureServer(native ? { key: certs.ec.key, cert: certs.ec.cert + m } : certs.self); writeFileSync(join(dir, 'root.pem'), native ? certs.root : certs.self.cert);
  s.on('sessionError', (e) => { if (!e.message.includes('client magic')) complaints.push(e.message); }); safe.on('sessionError', () => {});
  for (const x of [s, safe]) x.on('stream', (st, h) => {
    const what = h[':path'].split('/').pop(); st.on('error', () => {});
    if (h[':method'] !== 'POST' || h.te !== 'trailers' || h['content-type'] !== 'application/grpc' || h['x-me'] !== 'it' || h['x-raw-bin'] !== 'AP9h' || h['grpc-status'] || !h[':path'].startsWith('/test.v1.Greeter/')) complaints.push(JSON.stringify(h));
    const open = () => { if (!st.headersSent) st.respond({ ':status': 200, 'content-type': 'application/grpc' }, { waitForTrailers: true }); };
    let end = { 'grpc-status': '0', 'x-sum': 'all' }; st.on('wantTrailers', () => st.sendTrailers(end));
    const give = (...m) => { open(); for (const x of m) st.write(pack(x)); }, done = (...m) => { give(...m); st.end(); }, got = [];
    const each = cutter((m, sign) => { if (sign && h['grpc-encoding'] !== 'gzip') complaints.push('a sign'); if (sign) { m = gunzipSync(m); packed++; } got.push(m); if (what === 'Chat') give(words('you said ' + unwords(m))); }); st.on('data', each); const closed = new Promise((ok) => st.once('close', ok));
    if (what === 'AddUp' && h['grpc-timeout']) { end = { 'grpc-status': '8', 'grpc-message': 'no more' }; st.respond({ ':status': 200, 'content-type': 'application/grpc', ...end }, { endStream: true }); return; }
    st.on('end', async () => {
      if (what === 'SayHello') {
        const name = unwords(got[0]); if (got.length !== 1) complaints.push(`${got.length} messages`);
        if (name === 'refused' && refusals-- > 0) return st.close(7);
        if (name === 'never') return st.on('close', () => sawClose++);
        if (name === 'late') await pause(100);
        if (name === 'clock') return done(words(h['grpc-timeout'] ?? 'none'));
        done(words('Hello, ' + name));
      } else if (what === 'CountTo') { const n = uncount(got[0]); open(); st.on('close', () => { if (st.rstCode === 8) sawClose++; }); for (let i = 1; i <= n && !st.destroyed; i++) if (!st.write(pack(count(i)))) await Promise.race([new Promise((ok) => st.once('drain', ok)), closed]); if (!st.destroyed) st.end(); }
      else if (what === 'AddUp') done(count(got.reduce((a, m) => a + uncount(m), 0))); else if (what === 'Chat') done(words('bye'));
      else if (!got[0].length) done(Buffer.alloc(0)); else { const [n, i] = unvarint(got[0], 1); done(cat(got[0].subarray(0, i + n), [16], varint(n))); }
    });
  });
  for (const x of [s, safe]) await new Promise((ok) => x.listen(0, '127.0.0.1', ok)); const at = `127.0.0.1:${s.address().port}`;
  const to = (n) => Array.from({ length: n }, (_, i) => i + 1).join();
  const one = [
    [`hello http://${at} Ana`, 'ok Hello, Ana'], [`hello ${at} é`, 'ok Hello, é'], [`hello h2c://${at} x`, 'ok Hello, x'], [`count ${at} 3`, 'ok 3 1,2,3'], [`count ${at} 0`, 'ok 0 '], [`count ${at} 5000`, `ok 5000 ${to(5000)}`], [`first ${at} 1000000`, 'ok 1 2 None'],
    [`add ${at} 5000`, 'ok 12502500'], [`add ${at} 0`, 'ok 0'], [`chat ${at} a,b,c`, 'ok you said a;you said b;you said c;bye all'], [`both ${at} 3000`, 'ok 3001 bye'], [`echo ${at} 0`, 'ok 0 true 0'], [`echo ${at} 1000`, 'ok 1000 true 1000'], [`echo ${at} 300000`, 'ok 300000 true 300000'], [`packed ${at} 300000`, 'ok 300000 true 300000'], [`packed ${at} 3`, 'ok 3 true 3'],
    ...(machine ? [] : [[`hello https://localhost:${safe.address().port} Ana`, 'ok Hello, Ana'], [`both https://localhost:${safe.address().port} 500`, 'ok 501 bye'], [`echo https://localhost:${safe.address().port} 100000`, 'ok 100000 true 100000'], [`hello localhost:${safe.address().port} x`, 'no GrpcUnavailable '], [`hello https://127.0.0.1:${s.address().port} x`, 'no GrpcUnavailable ']]),
    [`hello ${at} never 200`, 'no GrpcDeadlineExceeded it took too long '], [`hello ${at} refused`, 'ok Hello, refused'], [`hello ${at} clock 5000`, /^ok (4\d\d\d|5000)m$/], [`add ${at} 100000 60000`, 'no GrpcResourceExhausted no more'], ['hello 127.0.0.1:1 x', 'no GrpcUnavailable '], ['hello ftp://a x', 'no GrpcInvalidArgument '], ...Array.from({ length: 300 }, () => [`hello ${at} x`, 'ok Hello, x']),
  ];
  const all = Array.from({ length: 60 }, (_, i) => [`hello ${at} late`, 'ok Hello, late']); all.push(...Array.from({ length: 10 }, () => [`chat ${at} a,b`, 'ok you said a;you said b;bye all']));
  for (const x of SERVERS) all.push([`hello 127.0.0.1:${await badServer(x, (m) => complaints.push(m))} x 8000`, x[2], x[0]]);
  const t = Date.now(), c = await start('client', { ...Object.fromEntries(made), 'one-by-one': one.map((x) => x[0]).join('\n'), together: all.map((x) => x[0]).join('\n') });
  const e = await c.ended, got = e.out.split('\n'); await pause(100); s.close(); safe.close();
  check('the client ended well', e.code === 0 && e.err === '', `${e.code} ${e.signal} ${e.err}`);
  [...one, ...all].forEach(([q, want, name], i) => check(`client: ${name ?? q}`, want instanceof RegExp ? want.test(got[i]) : want.startsWith('no') ? (got[i] ?? '').startsWith(want) && (/never/.test(q) || !/Deadline/.test(got[i])) : got[i] === want, `wanted ${String(want).slice(0, 90)}, got ${(got[i] ?? '').slice(0, 160)}`));
check('the client kept to the rules', complaints.length === 0, complaints.join('; ')); check('it says when it is done with a call', sawClose === 2, sawClose); check('it packs what gets smaller', packed === 1, packed);
  console.log(`the client: ${Date.now() - t} ms`);
}
const only_ = process.argv.includes('--only') && process.argv[process.argv.indexOf('--only') + 1], part = (name, run, with_) => (!only_ || only_ === name ? run(with_) : 0);
const made = protos('greeter', 'kinds', 'old');
try { await Promise.all([part('messages', messages, made.slice(1)), part('mistakes', native || machine ? () => 0 : mistakes), part('server', serverSide, made.slice(0, 1)), only_ === 'stress' && serverSide(made.slice(0, 1), true), part('client', clientSide, made.slice(0, 1))]); } catch (e) { check('the test itself', false, e.stack); }
for (const p of running) p.kill('SIGKILL');
try { rmSync(dir, { recursive: true, force: true }); } catch { /* a program may still hold its folder on Windows */ }
// leaves when that is written: on Windows a pipe may still be on its way
process.stdout.write(`gRPC${native ? ' native' : machine ? ' with ' + machine : ''}: ${passed} passed, ${failed} failed\n`, () => process.exit(failed ? 1 : 0));
