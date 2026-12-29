#!/usr/bin/env node
// HTTP/2 in lang/stdlib/v2/http2.sdev and http.sdev, against Node's HTTP/2 and against
// peers written by hand that keep to no rules (scripts/http2/raw.mjs).
//
//   node scripts/test-http2.mjs                 with `sdev run`
//   wsl node scripts/test-http2.mjs --native    the same as x86-64 programs
//   wsl node scripts/test-http2.mjs --with /tmp/sdev-vm    the same with that virtual machine
import http2 from 'node:http2'; import http from 'node:http'; import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { SERVERS, VISITORS, badServer, visit } from './http2/raw.mjs';
import { ownNetwork } from './own-network.mjs';

await ownNetwork();
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = mkdtempSync(join(tmpdir(), 'sdev-http2-'));
const native = process.argv.includes('--native'), machine = process.argv.includes('--with') && process.argv[process.argv.indexOf('--with') + 1];
let passed = 0, failed = 0; const running = new Set();
const check = (name, good, more = '') => { if (good) passed++; else if (++failed <= 20) console.log(`✗ ${name} ${String(more).slice(0, 300)}`); };
const text = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

/** Starts a program of scripts/http2/ in a folder of its own. */
async function start(name, files = {}) {
  const at = join(dir, name); mkdirSync(at);
  for (const [f, t] of Object.entries(files)) writeFileSync(join(at, f), t);
  const file = join(root, 'scripts/http2', name + '.sdev'); let run = [process.execPath, join(root, 'bin/sdev.mjs'), 'run', file];
  if (native) {
    const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs'), { link } = await import('../src/lang-bridge/native/link.mjs');
    run = [join(at, 'program')]; link(generateAsm(text(file), { readModule: (p) => text(join(root, p)) }), run[0], { tmpDir: at, target: 'x64' });
  } else if (machine) {
    const { prelink } = await import('../src/lang-bridge/prelink.mjs');
    run = [machine, join(at, 'program.sdev')]; writeFileSync(run[1], prelink(text(file), (p) => text(join(root, p))));
  } else {
    // `use` is looked up from the working folder
    mkdirSync(join(at, 'lang/stdlib/v2'), { recursive: true }); writeFileSync(join(at, 'lang/stdlib/v2/http.sdev'), text(join(root, 'lang/stdlib/v2/http.sdev')));
  }
  const p = spawn(run[0], run.slice(1), { cwd: at }); running.add(p); let out = '', err = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  const late = setTimeout(() => p.kill('SIGKILL'), 80000);
  const ended = new Promise((ok) => p.on('close', (code, signal) => { clearTimeout(late); running.delete(p); ok({ code, signal, out, err }); }));
  return { p, at, ended, said: () => out + err };
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ── the sdev server ──
async function serverSide() {
  const s = await start('server');
  for (let i = 0; i < 300 && !(existsSync(join(s.at, 'port')) && text(join(s.at, 'port'))); i++) await pause(50);
  const port = Number(text(join(s.at, 'port')));
  const c = http2.connect(`http://127.0.0.1:${port}`); c.on('error', (e) => check('the connection holds', false, e.message));
  const ask = (path, { method = 'GET', body, heads = {}, on = c } = {}) => new Promise((ok) => {
    const q = on.request({ ':path': path, ':method': method, ...heads }); let h = {}; const d = [];
    q.on('response', (r) => (h = r)); q.on('data', (x) => d.push(x)); q.on('error', (e) => (h.wrong = e.message));
    q.on('close', () => ok({ status: h[':status'], h, body: Buffer.concat(d).toString(), wrong: h.wrong })); q.end(body);
  });
  let r = await ask('/hi/Ana'); check('GET', r.status === 200 && r.body === 'hi Ana HTTP/2.0', JSON.stringify(r));
  const many = await Promise.all(Array.from({ length: 90 }, (_, i) => ask(`/hi/${i}`))); check('90 at once', many.every((x, i) => x.body === `hi ${i} HTTP/2.0`));
  const t = Date.now(), slow = await Promise.all(Array.from({ length: 50 }, (_, i) => ask(`/slow/${i}`))); check('50 slow ones at the same time', slow.every((x, i) => x.body === `slow ${i}`) && Date.now() - t < 2500, `${Date.now() - t} ms`);
  const digits = '0123456789'.repeat(200000), letters = 'abcdefg'.repeat(300000);
  r = await ask('/big'); check('2 MB down', r.body === digits && r.h['content-length'] === '2000000', r.body.length);
  r = await ask('/echo', { method: 'POST', body: letters }); check('2 MB both ways', r.body === letters, r.body.length);
  const both = await Promise.all([ask('/big'), ask('/echo', { method: 'POST', body: letters }), ask('/hi/x'), ask('/big')]); check('big ones side by side', both[0].body === digits && both[1].body === letters && both[2].body === 'hi x HTTP/2.0' && both[3].body === digits);
  r = await ask('/len', { method: 'POST', body: 'x'.repeat(11e6) }); check('a body that is too long', r.status === 413, r.status);
  const signs = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
  r = await ask('/heads', { heads: { 'x-all': `a${signs}b`, cookie: ['a=1', 'b=2'], 'x-long': 'q'.repeat(9000), authorization: 'secret' } });
  check('every sign in headers', r.body.includes(`x-all=a${signs}b\n`) && r.body.includes('cookie=a=1; b=2') && r.body.includes('q'.repeat(9000)) && r.body.includes('authorization=secret'), r.body.slice(0, 200));
  let same = true; for (let i = 0; i < 60 && same; i++) { const v = crypto.createHash('sha256').update(`${i}`).digest('base64').repeat(1 + (i % 9)); r = await ask('/heads', { heads: { ['x-' + (i % 7)]: v } }); same = r.body.includes(`x-${i % 7}=${v}`); }
  check('a table that fills up', same, r.body);
  r = await ask('/big', { method: 'HEAD' }); check('HEAD', r.status === 200 && r.body === '' && r.h['content-length'] === '2000000', JSON.stringify(r.h));
  r = await ask('/none'); check('204', r.status === 204 && r.body === '', JSON.stringify(r));
  r = await ask('/query?a=b%20c'); check('query', r.body === 'b c', r.body);
  r = await ask('/nowhere'); check('404', r.status === 404); r = await ask('/boom'); check('a handler that throws', r.status === 500, r.status);
  r = await ask('/ticks'); check('events', r.body === [1, 2, 3, 4, 5].map((i) => `data: tick ${i}\n\n`).join(''), JSON.stringify(r.body));
  r = await ask('/torn'); check('an answer that breaks off', /NGHTTP2_INTERNAL_ERROR/.test(r.wrong ?? ''), JSON.stringify(r));
  const t2 = Date.now(); for (let i = 0; i < 3000; i++) { r = await ask('/hi/x'); if (r.status !== 200) break; } check('3000 one after another', r.body === 'hi x HTTP/2.0', JSON.stringify(r)); console.log(`3000 requests one after another: ${Date.now() - t2} ms`);
  const tiny = http2.connect(`http://127.0.0.1:${port}`, { settings: { initialWindowSize: 100, headerTableSize: 0 } }); tiny.on('error', () => {});
  r = await ask('/echo', { method: 'POST', body: 'xyz'.repeat(5000), on: tiny }); check('a small window', r.body === 'xyz'.repeat(5000), r.body.length); tiny.close();
  const old = await fetch(`http://127.0.0.1:${port}/hi/old`); check('HTTP/1.1 at the same door', (await old.text()) === 'hi old HTTP/1.1');
  c.close();
  // half of them at a time: each has its own connection
  for (let i = 0; i < VISITORS.length; i += 12) await Promise.all(VISITORS.slice(i, i + 12).map(async (v) => { const got = await visit(port, v); check(`visitor: ${v[0]}`, got === v[2], `wanted ${v[2]}, got ${got}`); }));
  const after = await fetch(`http://127.0.0.1:${port}/hi/after`).then((x) => x.text(), (e) => e.message); check('it still answers', after === 'hi after HTTP/1.1', after);
  if (native) console.log('memory of the server:', /VmHWM:\s*(.*)/.exec(readFileSync(`/proc/${s.p.pid}/status`, 'utf8'))[1]);
  s.p.kill(); const e = await s.ended; check('it said what went wrong here', (e.out + e.err).trim() === 'GET /boom: broken on purpose\na stream broke off: torn on purpose', e.out + e.err);
}

// ── the sdev client ──
async function clientSide() {
  const complaints = []; let sessions = 0; const sum = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 9);
  const signs = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
  const s = http2.createServer({ settings: { maxConcurrentStreams: 20 } });
  s.on('session', (x) => { x.number = ++sessions; }); s.on('sessionError', (e) => complaints.push(e.message));
  s.on('stream', (st, h) => {
    const p = h[':path'], got = []; st.on('error', () => {}); st.on('data', (d) => got.push(d));
    st.on('end', () => {
      const say = (t, more = {}) => { st.respond({ ':status': 200, ...more }); st.end(t); };
      const how = {
        '/hello': () => say(`${h[':method']} ${h[':scheme']} ${h['x-mine']} ${h.cookie} on ${st.session.number}`), '/sum': () => say(sum(Buffer.concat(got))), '/big': () => say('0123456789'.repeat(30000)),
        '/signs': () => say('', { 'x-all': `a${signs}b` }), '/long': () => say('long', { 'x-long': 'q'.repeat(30000) }), '/204': () => { st.respond({ ':status': 204 }, { endStream: true }); },
        '/head': () => { st.respond({ ':status': 200, 'content-length': '77' }, { endStream: true }); }, '/go': () => { st.respond({ ':status': 302, location: '/hello' }, { endStream: true }); },
        '/trailers': () => { st.respond({ ':status': 200 }, { waitForTrailers: true }); st.on('wantTrailers', () => st.sendTrailers({ 'x-sum': '9' })); st.end('body'); },
        '/early': () => { st.additionalHeaders({ ':status': 103, link: '</a.css>' }); say('late'); }, '/reset': () => st.close(2), '/refused': () => st.close(7), '/kill': () => st.session.destroy(), '/bye': () => { say('bye'); st.session.goaway(0); },
      }[p];
      if (how) how(); else if (p.startsWith('/slow')) setTimeout(() => say(p), 100); else { st.respond({ ':status': 404 }); st.end('no'); }
    });
  });
  const old = http.createServer((q, r) => r.end('old ' + q.httpVersion));
  for (const x of [s, old]) await new Promise((ok) => x.listen(0, '127.0.0.1', ok));
  const at = (p, m = 'GET') => `${m} h2c://127.0.0.1:${s.address().port}${p}`;
  const one = [
    [at('/hello'), 'ok 200 GET http it is k=v on 1 '], [at('/hello', 'DELETE'), 'ok 200 DELETE http it is k=v on 1 '], [at('/sum', 'POST'), `ok 200 ${sum('0123456789'.repeat(200000))} `], [at('/big'), `ok 200 ${'0123456789'.repeat(30000)} `],
    [at('/signs'), `ok 200  x-all=a${signs}b`], [at('/long'), `ok 200 long x-long=${'q'.repeat(30000)}`], [at('/204'), 'ok 204  '], [at('/head', 'HEAD'), 'ok 200  '], [at('/go'), 'ok 200 GET http it is k=v on 1 '], [at('/trailers'), 'ok 200 body '], [at('/early'), 'ok 200 late '],
    [at('/reset'), 'no the other side gave up this request (2)'], [at('/refused'), 'no the other side takes no requests'], [at('/nowhere'), 'ok 404 no '], [at('/hello'), 'ok 200 GET http it is k=v on 1 '], [at('/bye'), 'ok 200 bye '], [at('/hello'), 'ok 200 GET http it is k=v on 2 '],
    [at('/kill', 'POST'), 'no the other side closed'], [at('/hello'), 'ok 200 GET http it is k=v on 3 '], [`GET http://127.0.0.1:${old.address().port}/`, 'ok 200 old 1.1 '], ['GET h2c://127.0.0.1:1/', 'no '],
    ...Array.from({ length: 300 }, () => [at('/hello'), 'ok 200 GET http it is k=v on 3 ']),
  ];
  const all = [...Array.from({ length: 70 }, (_, i) => [at(`/slow${i}`), `ok 200 /slow${i} `]), [at('/hello'), 'ok 200 GET http it is k=v on 3 ']];
  for (const x of SERVERS) all.push([`GET h2c://127.0.0.1:${await badServer(x, (m) => complaints.push(m))}/`, x[2], x[0]]);
  const t = Date.now(), c = await start('client', { 'one-by-one': one.map((x) => x[0]).join('\n'), together: all.map((x) => x[0]).join('\n') });
  const e = await c.ended, got = e.out.split('\n'); s.close(); old.close();
  [...one, ...all].forEach(([q, want, name], i) => check(`client: ${name ?? q}`, (got[i] ?? '').startsWith(want) && (want.length < 9 || want.startsWith('no') || name || got[i] === want), `wanted ${want.slice(0, 90)}, got ${(got[i] ?? '').slice(0, 120)}`));
  check('the client ended well', e.code === 0 && e.err === '', `${e.code} ${e.signal} ${e.err}`); check('the client kept to the rules', complaints.length === 0, complaints.join('; '));
  console.log(`the client: ${Date.now() - t} ms`);
}
try { await Promise.all([serverSide(), clientSide()]); } catch (e) { check('the test itself', false, e.stack); }
for (const p of running) p.kill('SIGKILL');
try { rmSync(dir, { recursive: true, force: true }); } catch { /* a program may still hold its folder on Windows */ }
console.log(`HTTP/2${native ? ' native' : machine ? ' with ' + machine : ''}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
