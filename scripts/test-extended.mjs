#!/usr/bin/env node
// Extended sdev v2 (src/lang-bridge/extended/): records, choices, match,
// failures, layers, refinement types, ownership, tasks and models.
//
// Every program in scripts/extended/ says what it prints in `#= a | b` comments.
// It runs through the reference compiler and through the self-hosted compiler.
//
//   node scripts/test-extended.mjs                 both compilers, messages, detection (in four parts at the same time)
//   wsl node scripts/test-extended.mjs --native    the same programs as x86-64 binaries

import { readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile as selfCompile } from '../src/lang-bridge/compile-self.mjs';
import { compile as oracleCompile } from '../src/lang-bridge/oracle/compile.mjs';
import { prelink, expandModules } from '../src/lang-bridge/prelink.mjs';
import { isExtended, lowerExtended } from '../src/lang-bridge/extended/index.mjs';
import { applyFmath, writeBlobToMemory, readSliceFromMemory } from '../src/lang-bridge/seed-vm.mjs';
import { createNet, netRequest, withMemory } from '../src/lang-bridge/net-host.mjs';
import { lettersFor } from '../src/lang-bridge/extended/letters.mjs';
import { ERRORS, GAPS, MISSING_TYPES } from './extended/errors.mjs';

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); } };

const dir = 'scripts/extended';
const programs = readdirSync(dir).filter((f) => f.endsWith('.sdev')).map((f) => {
  const source = readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n');
  const want = source.split('\n').flatMap((l) => { const at = l.indexOf('#= '); return at < 0 ? [] : l.slice(at + 3).trim().split(' | '); });
  return { name: f, source, want };
});
/** the first place two outputs differ */
const differs = (got, want) => {
  const i = want.findIndex((w, k) => w !== got[k]);
  const at = i < 0 ? want.length : i;
  return `output line ${at + 1}: expected ${JSON.stringify(want[at])}, got ${JSON.stringify(got[at])}\n  after ${JSON.stringify(got.slice(Math.max(0, at - 3), at))}`;
};

if (process.argv.includes('--native')) {
  const { ownNetwork } = await import('./own-network.mjs');
  await ownNetwork();
  const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs');
  const { link } = await import('../src/lang-bridge/native/link.mjs');
  const tmp = mkdtempSync(join(tmpdir(), 'sdev-extended-'));
  const only = process.argv[process.argv.indexOf('--native') + 1];
  if (!only) {
    // one process per program, at the same time
    const { spawn } = await import('node:child_process');
    const runs = await Promise.all(programs.map((p) => new Promise((done) => {
      const c = spawn(process.execPath, [process.argv[1], '--native', p.name], { stdio: ['ignore', 'pipe', 'inherit'] });
      let out = '';
      c.stdout.on('data', (d) => { out += d; });
      c.on('close', (code) => { process.stdout.write(out); done(code); });
    })));
    rmSync(tmp, { recursive: true, force: true });
    process.exit(runs.some(Boolean) ? 1 : 0);
  }
  if (!programs.some((x) => x.name === only)) { console.log(`there is no ${only} in scripts/extended`); process.exit(1); }
  for (const p of programs.filter((x) => x.name === only)) {
    try {
      const bin = join(tmp, p.name.replace('.sdev', ''));
      link(generateAsm(p.source, {}), bin, { tmpDir: tmp, target: 'x64' });
      const r = spawnSync(bin, [], { encoding: 'utf8' });
      const got = r.stdout.split('\n').slice(0, -1);
      check(`${p.name}: native`, r.status === 0 && got.join('\n') === p.want.join('\n'), `exit ${r.status} ${r.stderr}\n  ${differs(got, p.want)}`);
    } catch (e) { check(`${p.name}: native`, false, e.message); }
  }
  rmSync(tmp, { recursive: true, force: true });
  if (!failed) console.log(`${only}: native ok`);
  process.exit(failed ? 1 : 0);
}

// Four parts at the same time: each takes every fourth program, the first also everything else.
const PARTS = 4;
const part = process.argv.includes('--part') ? Number(process.argv[process.argv.indexOf('--part') + 1]) : null;
if (part === null) {
  const { spawn } = await import('node:child_process');
  const runs = await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((done) => {
    const c = spawn(process.execPath, [process.argv[1], '--part', String(i)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', (code) => {
      const m = /extended v2: (\d+) passed, (\d+) failed/.exec(out);
      process.stdout.write(out.replace(/\nextended v2: .*\n/, ''));
      done(m && (code === 0) === (m[2] === '0') ? [Number(m[1]), Number(m[2])] : [0, 1, console.log(`part ${i} ended early (exit ${code})`)]);
    });
  })));
  const [good, bad] = [0, 1].map((k) => runs.reduce((n, r) => n + r[k], 0));
  console.log(`\nextended v2: ${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

const seed = await WebAssembly.compile(readFileSync('public/wasm/sdev-seed.wasm'));
async function execute({ bytecode, stringPool }) {
  const out = [];
  const text = new TextDecoder();
  let mem;
  let alloc;
  const net = createNet();
  const vm = await WebAssembly.instantiate(seed, { env: {
    host_say_i64: (n) => out.push(String(n)),
    host_say_str: (p, n) => out.push(text.decode(readSliceFromMemory(mem, p, n))),
    host_say_f64: (x) => out.push(String(x)),
    host_fmath: applyFmath,
    host_read_file: (p, n) => {
      const request = netRequest(readSliceFromMemory(mem, p, n));
      const bytes = readSliceFromMemory(mem, p, n);
      return writeBlobToMemory(mem, alloc, request ? net.ask(withMemory(request, mem)) : new TextEncoder().encode(lettersFor(new TextDecoder().decode(bytes)) ?? ''));
    },
    host_write_file: () => -1,
    host_http_get: () => alloc(0),
  } });
  mem = vm.exports.memory;
  alloc = vm.exports.alloc_str;
  new Uint8Array(mem.buffer).set(stringPool, 0);
  new Uint8Array(mem.buffer).set(bytecode, vm.exports.code_base());
  vm.exports.set_prog_len(bytecode.length);
  try { vm.exports.run(); } catch (e) { out.push(`stopped: ${e.message}`); } finally { net.close(); }
  return out;
}

// 1. Programs print what they say, whichever compiler built them.
for (const p of programs.filter((_, i) => i % PARTS === part)) {
  check(`${p.name} is recognised`, isExtended(p.source));
  for (const [way, build] of [['reference', () => oracleCompile(p.source, {})], ['self-hosted', () => selfCompile(p.source)]]) {
    try {
      const got = await execute(await build());
      check(`${p.name}: ${way}`, got.join('\n') === p.want.join('\n'), differs(got, p.want));
    } catch (e) { check(`${p.name}: ${way}`, false, e.message); }
  }
  // what comes out is canonical v2: lowering it again changes nothing
  try { const out = lowerExtended(expandModules(p.source, (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n'))).source; check(`${p.name}: lowered text is canonical`, !isExtended(out)); } catch { /* reported above */ }
}
const finish = () => { console.log(`\nextended v2: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0); };
if (part > 0) finish();

// 2. Mistakes are found before the program runs, on the line that made them.
for (const [name, source, want] of ERRORS) {
  let got = 'compiled';
  try { oracleCompile(`#!sdev v2\n${source}\n`, {}); lowerExtended(`#!sdev v2\n${source}\n`, { mode: 'test' }); } catch (e) { got = e.message.replace('[sdev v2] ', ''); }
  check(`message: ${name}`, got === want, `expected ${JSON.stringify(want)}\n  got      ${JSON.stringify(got)}`);
}

// 2b. Gaps (`todo`) say what belongs there, and are no mistakes.
for (const [name, source, want] of GAPS) {
  const found = new Map(); let mistake = null;
  const add = (gaps = []) => gaps.forEach((g) => { if (!found.has(g.id) || (!found.get(g.id).type && g.type)) found.set(g.id, g); });
  for (const mode of ['run', 'test']) try { add(lowerExtended(`#!sdev v2\n${source}\n`, { mode }).gaps); } catch (e) { add(e.gaps); mistake ??= e.message.replace(/^\[sdev v2\] line /, '!'); }
  const got = [...[...found.values()].sort((a, b) => a.line - b.line).map((g) => `${g.line}: ${g.message.replace(/^still to do: /, '')}`), ...(mistake ? [mistake] : [])];
  check(`gap: ${name}`, got.join('\n') === want.join('\n'), `expected ${JSON.stringify(want)}\n  got      ${JSON.stringify(got)}`);
}

// 2c. A type that is still missing (`x: todo`) is found, and the program is then the very
// same as with the type written there.
for (const [name, source, types] of MISSING_TYPES) {
  let k = 0;
  const filled = source.replace(/\btodo\b/g, () => types[k++]);
  let got = '';
  try {
    const [a, b] = [source, filled].map((s) => lowerExtended(`#!sdev v2\n${s}\n`));
    const found = [...a.gaps].sort((x, y) => x.line - y.line).map((g) => g.type);
    got = found.join() !== types.join() ? `found ${found.join()}` : a.source !== b.source ? 'another program' : b.gaps.length ? 'gaps when filled' : '';
  } catch (e) { got = e.message; }
  check(`missing type: ${name}`, got === '', `expected ${types.join()}\n  got      ${got}`);
}

// 3. A mistake below a `use` keeps the author's line, and modules can hold the new syntax.
{
  const modules = { 'shapes.sdev': 'record P deriving show\n  x is number\nend\nto far with p: P returns number\n  return p.x * 2\nend\n' };
  const readModule = (p) => modules[p];
  let got = '';
  try { oracleCompile('#!sdev v2\nuse "shapes.sdev"\nsay far(P(2))\nsay P(1).y\n', { readModule }); } catch (e) { got = e.message; }
  check('line after use', got === '[sdev v2] line 4: P has no field called y', got);
  check('module with records', (await execute(await selfCompile('#!sdev v2\nuse "shapes.sdev"\nsay far(P(2))\n', modules))).join() === '4');
  let plain = '';
  try { oracleCompile('#!sdev v2\nsay 1\nend\n', {}); } catch (e) { plain = e.message; }
  check('an ordinary program reports its own lines afterwards', plain.includes('line 3'), plain);
}

// 4. Every other v2 program in the repository is left exactly as it is. These use the syntax:
const USES = /^(?:examples\/windows|scripts\/(?:extended|classic|compress|crypto|grpc|http2|tls))\/|^lang\/stdlib\/v2\/(?:extended|brotli|compress|crypto|grpc|http|http_compress|jwt|merkle|picture|protobuf|services|tar|vector|websocket|window|zip)\.sdev$/;
const tracked = execFileSync('git', ['ls-files', '*.sdev'], { encoding: 'utf8' }).split('\n').filter(Boolean);
let left = 0;
for (const f of tracked) {
  if (USES.test(f) || /\/v1_[^/]*$/.test(f)) continue;
  const source = readFileSync(f, 'utf8');
  if (!/^#!sdev v2/m.test(source.slice(0, 400)) && !f.includes('/v2/') && !f.startsWith('lang/compiler/')) continue;
  left++;
  if (isExtended(source)) check(`${f} is left alone`, false, 'it was taken for an extended program');
  else check(`${f} is left alone`, prelink(source, () => '') === expandModules(source, () => ''));
}
check('there were programs to leave alone', left > 20, `${left}`);
// a program's own names win over the new words
for (const own of ['set todo to ["milk"]\nsay length(todo)', 'to f with todo\n  return todo\nend\nsay f(1)', 'to todo\n  return 1\nend\nsay todo()', 'for each todo in [1]\n  say todo\nend', 'set t to { todo: 1 }\nsay t.todo', 'to test with a\n  return a\nend\nsay test("x")', 'set all to [1]\nset x to all\nsay length(x)', 'to f with race\n  return race\nend\nsay f(1)', 'set match to 1', 'to exact with a\n  return a\nend\nsay exact(1)', 'set wrapped to make with x\n  return x\nend\nsay call wrapped(4)', 'to fail with x\n  return x\nend\nsay fail(3)', 'set f to 1\nsay f', 'to pick with view\n  return view\nend\nsay pick(4)']) {
  check(`own names: ${JSON.stringify(own)}`, !isExtended(own));
}

// 5. The network's answers stay with their questions when a wake-up comes too early. That happens
// by itself once in millions of questions; here every other wait ends at once.
{
  const net = createNet(), wait = Atomics.wait, wrong = [];
  let waits = 0;
  Atomics.wait = (...a) => (waits++ % 2 ? 'ok' : wait(...a));
  try {
    for (let port = 70000; port < 70200; port++) {
      const got = new TextDecoder().decode(net.ask(new TextEncoder().encode(`c${port} 0 x`)));
      if (got !== `!there is no port ${port}`) wrong.push(`${port}: ${JSON.stringify(got)}`);
    }
  } finally { Atomics.wait = wait; net.close(); }
  check('answers of the network stay with their questions', wrong.length === 0, `${wrong.length} of 200, first ${wrong[0]}`);
}

// 6. The embedded helpers are the ones in lang/stdlib/v2/extended.sdev.
check('embedded helpers are up to date', spawnSync(process.execPath, ['scripts/embed-extended.mjs', '--check']).status === 0, 'run node scripts/embed-extended.mjs');

finish();
