#!/usr/bin/env node
// lang/stdlib/v2/crypto.sdev, jwt.sdev and merkle.sdev: the answers in
// scripts/crypto/vectors.txt (from OpenSSL, Python and the papers; make-vectors.mjs
// writes them), what tokens and stored passwords from elsewhere are worth, and whether
// what is made here is understood there.
//
//   node scripts/test-crypto.mjs                 with `sdev run`
//   node scripts/test-crypto.mjs --only uses     one part: answers, uses, stops
//   wsl node scripts/test-crypto.mjs --native    the same as x86-64 programs
//   wsl node scripts/test-crypto.mjs --with /tmp/sdev-vm    the same with that virtual machine
import * as C from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = mkdtempSync(join(tmpdir(), 'sdev-crypto-'));
const native = process.argv.includes('--native'), machine = process.argv.includes('--with') && process.argv[process.argv.indexOf('--with') + 1];
const only = process.argv.includes('--only') && process.argv[process.argv.indexOf('--only') + 1];
let passed = 0, failed = 0;
const check = (name, good, more = '') => { if (good) passed++; else if (++failed <= 25) console.log(`✗ ${name} ${String(typeof more === 'string' ? more : JSON.stringify(more)).slice(0, 400)}`); };
const text = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const hex = (s) => Buffer.from(s, 'hex');

/** Builds a program of scripts/crypto/ once; the result runs it in a folder with these files. */
async function build(name, code = text(join(root, 'scripts/crypto', name + '.sdev'))) {
  const file = join(dir, name + '.sdev'), read = (p) => text(join(root, p));
  writeFileSync(file, code);
  let run = [process.execPath, join(root, 'bin/sdev.mjs'), 'run', file];
  if (native) {
    const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs'), { link } = await import('../src/lang-bridge/native/link.mjs');
    const at = join(dir, name); mkdirSync(at); run = [join(at, 'program')]; link(generateAsm(code, { readModule: read }), run[0], { tmpDir: at, target: 'x64' });
  } else if (machine) {
    const { prelink } = await import('../src/lang-bridge/prelink.mjs');
    run = [machine, join(dir, name + '.flat.sdev')]; writeFileSync(run[1], prelink(code, read));
  }
  return (files = {}) => new Promise((ok) => {
    const at = mkdtempSync(join(dir, 'run-')); for (const [f, t] of Object.entries(files)) writeFileSync(join(at, f), t);
    const p = spawn(run[0], run.slice(1), { cwd: at }), out = [], err = [];
    p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => err.push(d));
    const late = setTimeout(() => p.kill('SIGKILL'), 150000);
    p.on('close', (code, signal) => { clearTimeout(late); ok({ code, signal, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }); });
  });
}

// ── the answers ──
async function answers() {
  const all = text(join(root, 'scripts/crypto/vectors.txt')).trim().split('\n').map((l) => l.split(' = '));
  const bytes = (w) => (/^#\d+$/.test(w) ? Buffer.from(Array.from({ length: +w.slice(1) }, (_, i) => (i * 7 + +w.slice(1)) % 256)).toString('hex') || '-' : w);
  const run = await build('answers'), parts = 4;
  await Promise.all(Array.from({ length: parts }, async (_, k) => {
    const mine = all.filter((_, i) => i % parts === k);
    const r = await run({ 'tasks.txt': mine.map(([t]) => t.split(' ').map(bytes).join(' ')).join('\n') + '\n' }), got = r.out.trimEnd().split('\n');
    check(`part ${k} ran to its end`, r.code === 0 && got.length === mine.length, `${r.code} ${r.signal} ${got.length} of ${mine.length} ${r.err}`);
    mine.forEach(([t, want], i) => check(t.slice(0, 90), got[i] === want, `wanted ${want.slice(0, 80)}, got ${got[i]?.slice(0, 80)}`));
  }));
}

// ── tokens, passwords, trees … ──
const b64 = (x) => Buffer.from(x).toString('base64url');
const der = (oid, raw) => C.createPrivateKey({ key: Buffer.concat([hex(`302e020100300506032b65${oid}04220420`), raw]), format: 'der', type: 'pkcs8' });
const spki = (raw) => C.createPublicKey({ key: Buffer.concat([hex('302a300506032b6570032100'), raw]), format: 'der', type: 'spki' });
const publicOf = (k) => C.createPublicKey(k).export({ format: 'der', type: 'spki' }).subarray(-32);
const BITS = { HS256: 'sha256', HS384: 'sha384', HS512: 'sha512' };
const proof = (alg, key, said) => (alg === 'EdDSA' ? C.sign(null, Buffer.from(said), der('70', key)) : C.createHmac(BITS[alg], key).update(said).digest());
function token(alg, key, claims, head = { alg, typ: 'JWT' }) { const said = `${b64(typeof head === 'string' ? head : JSON.stringify(head))}.${b64(typeof claims === 'string' ? claims : JSON.stringify(claims))}`; return `${said}.${b64(proof(alg, key, said))}`; }

function tokens() {
  const now = Math.floor(Date.now() / 1000), key = C.randomBytes(64), k32 = key.subarray(0, 32), pub = publicOf(der('70', k32));
  const list = [], add = (alg, k, t, want, rules = ',,0,') => list.push([`${alg}|${k.toString('hex')}|${rules}|${t}`, want]);
  const good = { sub: '7', exp: now + 500 }, said = JSON.stringify(good);
  for (const alg of Object.keys(BITS)) add(alg, key, token(alg, key, good), said);
  add('EdDSA', k32, token('EdDSA', k32, good), said); add('public', pub, token('EdDSA', k32, good), said);
  const t = token('HS256', key, good), [h, c, s] = t.split('.'), WRONG = '! the signature', FORM = '! this is not a signed token';
  add('HS256', C.randomBytes(64), t, WRONG); add('HS384', key, t, WRONG); add('HS256', key, `${h}.${b64('{"sub":"8"}')}.${s}`, WRONG);
  add('HS256', key, `${b64('{"alg":"none"}')}.${c}.`, WRONG); add('HS256', key, `${h}.${c}.${s.slice(0, -3)}`, WRONG); add('HS256', key, `${h}.${c}`, FORM); add('HS256', key, `${t}.`, FORM); add('HS256', key, '', FORM);
  add('HS256', key, `${h}.${c}.${s}=`, FORM); add('HS256', key, `${h}.${c}.${s.slice(0, -1)}${s.endsWith('A') ? 'B' : String.fromCharCode(s.charCodeAt(s.length - 1) + 1)}`, '! ');
  // signed with the public key as if it were a shared secret, and other lies in the head
  add('public', pub, token('HS256', pub, good), WRONG); add('HS256', key, token('HS256', key, good, { alg: 'none' }), '! the token says'); add('HS256', key, token('HS256', key, good, { alg: 'EdDSA' }), '! the token says');
  add('HS256', key, token('HS256', key, good, { alg: 'HS256', crit: ['x'], x: 1 }), '! the token asks'); add('HS256', key, token('HS256', key, good, { alg: 'HS256', crit: 1 }), '! the head'); add('HS256', key, token('HS256', key, good, '{'), '! the head'); add('HS256', key, token('HS256', key, good, {}), '! the head');
  // from when and until when
  add('HS256', key, token('HS256', key, { exp: now - 5 }), '! the token has expired'); add('HS256', key, token('HS256', key, { exp: now - 5 }), `{"exp":${now - 5}}`, ',,100,'); add('HS256', key, token('HS256', key, { exp: 'soon' }), '! the claims'); add('HS256', key, token('HS256', key, '[]'), '! the claims');
  add('HS256', key, token('HS256', key, { nbf: now + 400 }), '! the token is not good yet'); add('HS256', key, token('HS256', key, { nbf: now + 400 }), `{"nbf":${now + 400}}`, ',,500,'); add('HS256', key, token('HS256', key, { nbf: now - 5 }), `{"nbf":${now - 5}}`);
  add('HS256', key, token('HS256', key, { a: 1 }), '{"a":1}'); add('HS256', key, token('HS256', key, { a: 1 }), '! the token does not say until when', ',,0,end');
  // from whom and for whom
  for (const [claims, rules, want] of [[{ iss: 'me' }, 'me,,0,', 0], [{ iss: 'you' }, 'me,,0,', '! the token is from'], [{}, 'me,,0,', '! the token is from'], [{ aud: 'a' }, ',a,0,', 0], [{ aud: ['b', 'a'] }, ',a,0,', 0], [{ aud: ['b'] }, ',a,0,', '! the token is meant'], [{ aud: 'ab' }, ',a,0,', '! the token is meant'], [{ aud: [] }, ',a,0,', '! the token is meant'], [{ aud: 5 }, ',a,0,', '! the token is meant'], [{}, ',a,0,', '! the token is meant']]) add('HS256', key, token('HS256', key, claims), want || JSON.stringify(claims), rules);
  return list;
}
// "$argon2id$…" of "pass word", as other programs write it; made with Node's argon2Sync
const STORED = [
  ['$argon2id$v=19$m=64,t=2,p=1$c29tZXNhbHQxMjM0$BsM1oTRYK/umi8k4BuwmObjeQBveti8Ly1r7BJjDLyM', 'yes yes'], ['$argon2id$v=19$m=256,t=1,p=2$c29tZXNhbHQ$8kPiwBLkRbalyGqLQFLA8By1rbu8P/mT1fvvY/VuE2E', 'yes yes'],
  ...['$', 'pass word', '$argon2i$v=19$m=64,t=2,p=1$c29tZXNhbHQxMjM0$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '$argon2id$v=16$m=64,t=2,p=1$c29tZXNhbHQxMjM0$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$argon2id$v=19$m=4194304,t=2,p=1$c29tZXNhbHQxMjM0$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '$argon2id$v=19$m=64,t=99999,p=1$c29tZXNhbHQxMjM0$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '$argon2id$v=19$m=64,t=2,p=1$c29tZXNhbHQxMjM0$', '$argon2id$v=19$m=64,t=2,p=1$c29tZXNhbHQxMjM0$AA',
    '$argon2id$v=19$m=64,t=2$c29tZXNhbHQxMjM0$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '$argon2id$v=19$m=-64,t=2,p=1$c29tZXNhbHQxMjM0$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '$argon2id$v=19$m=64,t=2,p=1$c29tZX!hbHQxMjM0$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '$argon2id$v=19$m=64,t=2,p=1$c29t$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$argon2id$v=19$m=4294967360,t=2,p=1$c29tZXNhbHQxMjM0$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'].map((s) => [s, 'no yes']),
];
/** RFC 9162, 2.1.1, word for word */
const sha = (...b) => C.createHash('sha256').update(Buffer.concat(b)).digest();
const cut = (n) => { let k = 1; while (k * 2 < n) k *= 2; return k; };
const tree = (d) => (d.length === 0 ? sha() : d.length === 1 ? sha(Buffer.from([0]), d[0]) : sha(Buffer.from([1]), tree(d.slice(0, cut(d.length))), tree(d.slice(cut(d.length)))));
const path = (m, d) => { if (d.length === 1) return []; const k = cut(d.length); return m < k ? [...path(m, d.slice(0, k)), tree(d.slice(k))] : [...path(m - k, d.slice(k)), tree(d.slice(0, k))]; };

async function uses() {
  const run = await build('uses'), asked = tokens();
  const r = await run({ 'tokens.txt': asked.map(([l]) => l).join('\n') + '\n', 'stored.txt': STORED.map(([l]) => l).join('\n') + '\n' });
  check('the program ran to its end', r.code === 0, `${r.code} ${r.signal} ${r.err} ${r.out.slice(-200)}`);
  const said = (name) => r.out.split('\n').filter((l) => l.startsWith(name + ' ')).map((l) => l.slice(name.length + 1)), one = (name) => said(name)[0] ?? '';
  // random
  const random = said('random'); check('as many bytes as asked for', random.map((x) => x.length / 2).join() === '20,40,60,70000', random.map((x) => x.length));
  const seen = Array(256).fill(0); for (const b of hex(random[3] ?? '')) seen[b]++;
  const far = seen.reduce((a, n) => a + (n - 70000 / 256) ** 2 / (70000 / 256), 0); check('every byte comes about as often', far > 150 && far < 400, `chi-square ${far}`);
  check('the numbers are not the same twice', new Set([...random.slice(0, 3).map((x) => x.slice(0, 40)), ...said('token'), one('key')]).size === 6); check('a token', said('token').every((t) => /^[\w-]{43}$/.test(t)));
  const dice = [...one('below')]; check('a die has six sides', dice.length === 600 && [0, 1, 2, 3, 4, 5].every((n) => { const k = dice.filter((d) => d === String(n)).length; return k > 50 && k < 155; }) && !/[6-9-]/.test(one('below')), one('below')); check('below 1', one('below1') === '00');
  // passwords
  check('a stored password', /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[\w+/]{22}\$[\w+/]{43}$/.test(one('stored')), one('stored')); check('is checked', one('check') === 'yesnono', one('check'));
  if (C.argon2Sync) { const [, , , , salt, made] = one('stored').split('$'); check('others read it', C.argon2Sync('argon2id', { message: 'Grüße, 世界', nonce: Buffer.from(salt ?? '', 'base64'), parallelism: 1, tagLength: 32, memory: 19456, passes: 2 }).equals(Buffer.from(made ?? '', 'base64'))); }
  STORED.forEach(([s, want], i) => check(`stored by others: ${s}`, said('other')[i] === want, said('other')[i]));
  // sealed texts
  check('sealing the same text twice', one('sealed') === '53no', one('sealed')); check('is opened', one('opened') === 'the same text|the same text', one('opened')); check('only with the right words', one('about') === 'for Ana|refused|refused|refused|refused|refused', one('about'));
  check('many hashes at once', one('many') === '120', one('many')); check('a secret is not shown', one('secret') === '(secret) (secret) hunter2', one('secret'));
  const MISTAKES = ['seal: a key for seal has 32 bytes, this one has 5', 'nonce: the nonce of aes_gcm has 12 bytes, this one has 5', 'aes: the key of aes has 16, 24 or 32 bytes, this one has 5', 'chacha: the nonce of chacha20 has 12 or 24 bytes, this one has 1', 'argon: the salt of argon2id must be from 8 to 1000000, not 5', 'scrypt: the cost of scrypt must be a power of two', 'pbkdf2: pbkdf2 works with Sha1, Sha256, Sha384 and Sha512', 'below: random_below needs a number above 0', 'sign: a secret for ed25519 has 32 bytes, this one has 1', 'jwt: the secret of this token has at least 32 bytes, this one has 5', 'jwt: the secret of this token has at least 64 bytes, this one has 32', 'jwt: a public key only reads tokens; signing takes EdDsa(secret)', 'finished: this hash is already finished'];
  MISTAKES.forEach((want, i) => check(`mistake ${want}`, said('mistake')[i] === want, said('mistake')[i]));
  // tokens
  const read = said('read'); asked.forEach(([l, want], i) => check(`token ${i}: ${want}`, want.startsWith('!') ? read[i]?.startsWith(want) : read[i] === want, `${read[i]} for ${l.slice(-200)}`));
  check('the time', Math.abs(Number(one('time')) - Date.now() / 1000) < 100, one('time')); check('four tokens were signed', said('signed').length === 4);
  for (const l of said('signed')) { const [alg, k, t] = l.split(' '), [h, c, s] = t.split('.'); check(`${alg}: others believe it`, (alg === 'EdDSA' ? C.verify(null, Buffer.from(`${h}.${c}`), spki(publicOf(der('70', hex(k)))), Buffer.from(s, 'base64url')) : proof(alg, hex(k), `${h}.${c}`).toString('base64url') === s) && JSON.parse(Buffer.from(h, 'base64url')).alg === alg && JSON.parse(Buffer.from(c, 'base64url')).sub === 'ü7', l); }
  // trees
  const items = (n) => Array.from({ length: n }, (_, i) => Buffer.from(`item ${i}`)), proofs = r.out.split('\n').filter((l) => /^proof( |$)/.test(l)).map((l) => l.slice(6)); let at = 0;
  for (let n = 0; n < 10; n++) { check(`the root of ${n}`, said('root')[n] === tree(items(n)).toString('hex'), said('root')[n]); check(`proofs in a tree of ${n}`, said('fine')[n] === String(n), said('fine')[n]); for (let i = 0; i < n; i++) check(`proof ${i} of ${n}`, proofs[at++] === path(i, items(n)).map((p) => p.toString('hex')).join(','), proofs[at - 1]); }
}

// ── programs that must stop ──
async function stops() {
  const run = await build('stops', '#!sdev v2\nuse "lang/stdlib/v2/crypto.sdev"\nset s to Secret("hunter2")\nsay "before"\nsay seal("x", s.reveal())\nsay "after"\n');
  const r = await run(); check('a wrong key stops the program', /^before\n/.test(r.out) && !/^after$/m.test(r.out) && /a key for seal has 32 bytes, this one has 1/.test(r.err + r.out) && !/hunter2/.test(r.err + r.out), `${r.code} ${r.out} ${r.err}`);
}
const parts = { answers, uses, stops };
await Promise.all(Object.entries(parts).filter(([n]) => !only || n === only).map(([, f]) => f()));
rmSync(dir, { recursive: true, force: true });
console.log(`crypto${native ? ' (native)' : machine ? ' (sdev-vm)' : ''}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
