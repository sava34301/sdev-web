#!/usr/bin/env node
// Classic (v1) programs that use records, choices, match, tasks, tests and the rest of the
// extended syntax (src/lang-bridge/extended/classic*.mjs).
//
// 1. scripts/classic/programs/*.sdev say what they print in `//= …` lines.
// 2. The programs of scripts/extended/ are written again in v1's spelling (scripts/classic/respell.mjs)
//    and have to print the same.
// Each runs through the reference compiler and through the self-hosted one.
// How v1's own functions and operators behave is compared with v1 in test-classic-v1.ts.
//
//   node scripts/test-classic.mjs                 both compilers, mistakes, recognition (in parts at the same time)
//   wsl node scripts/test-classic.mjs --native    the same programs as x86-64 binaries

import { readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile as selfCompile } from '../src/lang-bridge/compile-self.mjs';
import { compile as oracleCompile } from '../src/lang-bridge/oracle/compile.mjs';
import { usesClassic } from '../src/lang-bridge/extended/index.mjs';
import { applyFmath, writeBlobToMemory, readSliceFromMemory, thrownText } from '../src/lang-bridge/seed-vm.mjs';
import { lettersFor } from '../src/lang-bridge/extended/letters.mjs';
import { respell, HELPERS } from './classic/respell.mjs';
import { CHANGES } from './classic/changes.mjs';
import { ERRORS, CLASSIC, PLAIN } from './classic/errors.mjs';

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); } };
const read = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
/** what a program says it prints: `//= …` */
const said = (source) => source.split('\n').flatMap((l) => { const at = l.indexOf('//= '); return at < 0 ? [] : [l.slice(at + 4)]; });
const own = 'scripts/classic/programs';
const shared = 'scripts/extended';

const programs = [
  ...readdirSync(own).filter((f) => f.endsWith('.sdev')).map((f) => {
    const source = read(join(own, f));
    return { name: f, source, want: said(source) };
  }),
  // the examples of the manual
  ...[...read('docs/02-language/records-in-v1-and-ai.md').matchAll(/^```sdev\n(\/\/ v1: (.*)\n[\s\S]*?)^```/gm)].map(([, source, title]) => ({ name: `manual: ${title}`, source, want: said(source) })),
  // http and websocket programs talk to a server the extended test starts for them, and v1 programs with records have no shapes
  ...readdirSync(shared).filter((f) => f.endsWith('.sdev') && !/^(?:http|http2|websocket|shapes)\./.test(f)).map((f) => {
    const text = read(join(shared, f));
    const want = text.split('\n').flatMap((l) => { const at = l.indexOf('#= '); return at < 0 ? [] : l.slice(at + 3).trim().split(' | '); });
    for (const [i, line] of Object.entries(CHANGES[f]?.want ?? {})) want[i - 1] = line;
    return { name: `respelled ${f}`, text, change: CHANGES[f]?.source, want, loose: true };
  }),
];
/** the program of scripts/extended/ in v1's spelling */
function classic(p) {
  if (p.source) return p.source;
  const uses = p.text.split('\n').filter((l) => l.startsWith('use "'));
  let out = `${uses.join('\n')}\n${HELPERS}${respell(p.text.split('\n').map((l) => (l.startsWith('use "') ? '' : l)).join('\n'))}`;
  for (const [a, b] of p.change ?? []) { if (!out.includes(a)) throw new Error(`changes.mjs: there is no "${a}" in ${p.name}`); out = out.replace(a, b); }
  return out;
}
/** what differs between the two spellings on purpose: `yep` for `true`, 2 for 2.0, and the line numbers */
const same = (l) => (l ?? '<nothing>').replace(/\bline \d+/g, 'line N').replace(/\byep\b/g, 'true').replace(/\bnope\b/g, 'false').replace(/(\d)\.0\b/g, '$1');
function matches(got, p) {
  if (!p.loose) return got.join('\n') === p.want.join('\n');
  return got.length === p.want.length && got.every((l, i) => same(l) === same(p.want[i]) || (p.want[i] === '1' && l === 'yep') || (p.want[i] === '0' && l === 'nope'));
}
const differs = (got, p) => {
  const i = p.want.findIndex((w, k) => (p.loose ? same(w) !== same(got[k]) && !(w === '1' && got[k] === 'yep') && !(w === '0' && got[k] === 'nope') : w !== got[k]));
  const at = i < 0 ? p.want.length : i;
  return `output line ${at + 1}: expected ${JSON.stringify(p.want[at])}, got ${JSON.stringify(got[at])}\n  after ${JSON.stringify(got.slice(Math.max(0, at - 3), at))}`;
};
/** runs this file once for each of the arguments, a few at the same time */
async function spread(list, atOnce) {
  const codes = [];
  const waiting = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (waiting.length) {
      const args = waiting.shift();
      codes.push(await new Promise((done) => {
        const c = spawn(process.execPath, [process.argv[1], ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
        let out = '';
        c.stdout.on('data', (d) => { out += d; });
        c.on('close', (code) => done([code, out]));
      }));
    }
  }));
  return codes;
}
const after = (flag) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);

if (process.argv.includes('--native')) {
  const only = after('--native');
  if (!only) {
    const runs = await spread(programs.map((p) => ['--native', p.name]), 6);
    runs.forEach(([, out]) => process.stdout.write(out));
    const bad = runs.filter(([code]) => code).length;
    console.log(`\nclassic native: ${runs.length - bad} passed, ${bad} failed`);
    process.exit(bad ? 1 : 0);
  }
  const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs');
  const { link } = await import('../src/lang-bridge/native/link.mjs');
  const tmp = mkdtempSync(join(tmpdir(), 'sdev-classic-'));
  const p = programs.find((x) => x.name === only);
  try {
    const bin = join(tmp, 'program');
    link(generateAsm(classic(p), {}), bin, { tmpDir: tmp, target: 'x64' });
    const r = spawnSync(bin, [], { encoding: 'utf8' });
    const got = r.stdout.split('\n').slice(0, -1);
    check(`${p.name}: native`, r.status === 0 && matches(got, p), `exit ${r.status} ${r.stderr}\n  ${differs(got, p)}`);
  } catch (e) { check(`${only}: native`, false, e.message); }
  rmSync(tmp, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

const PARTS = 5;
if (after('--part') === undefined) {
  const runs = await spread(Array.from({ length: PARTS }, (_, i) => ['--part', String(i)]), PARTS);
  let [good, bad] = [0, 0];
  runs.forEach(([code, out], i) => {
    const m = /classic: (\d+) passed, (\d+) failed/.exec(out);
    process.stdout.write(out.replace(/\nclassic: .*\n/, ''));
    if (!m || (code === 0) !== (m[2] === '0')) { bad++; console.log(`part ${i} ended early (exit ${code})`); return; }
    good += Number(m[1]); bad += Number(m[2]);
  });
  console.log(`\nclassic: ${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}
const part = Number(after('--part'));

const seed = await WebAssembly.compile(readFileSync('public/wasm/sdev-seed.wasm'));
async function execute({ bytecode, stringPool }) {
  const out = [];
  const text = new TextDecoder();
  let mem;
  let alloc;
  const vm = await WebAssembly.instantiate(seed, { env: {
    host_say_i64: (n) => out.push(String(n)),
    host_say_str: (p, n) => out.push(text.decode(readSliceFromMemory(mem, p, n))),
    host_say_f64: (x) => out.push(String(x)),
    host_fmath: applyFmath,
    host_read_file: (p, n) => writeBlobToMemory(mem, alloc, new TextEncoder().encode(lettersFor(new TextDecoder().decode(readSliceFromMemory(mem, p, n))) ?? '')),
    host_write_file: () => -1,
    host_http_get: () => alloc(0),
  } });
  mem = vm.exports.memory;
  alloc = vm.exports.alloc_str;
  new Uint8Array(mem.buffer).set(stringPool, 0);
  new Uint8Array(mem.buffer).set(bytecode, vm.exports.code_base());
  vm.exports.set_prog_len(bytecode.length);
  try { vm.exports.run(); } catch (e) { out.push(`stopped: ${thrownText(vm.exports, stringPool.length) ?? e.message}`); }
  return out;
}

for (const p of programs.filter((_, i) => i % PARTS === part)) {
  let source;
  try { source = classic(p); } catch (e) { check(`${p.name}: written in v1's spelling`, false, e.message); continue; }
  check(`${p.name} is recognised`, usesClassic(source));
  for (const [way, build] of [['reference', () => oracleCompile(source, {})], ['self-hosted', () => selfCompile(source)]]) {
    try {
      const got = await execute(await build());
      check(`${p.name}: ${way}`, matches(got, p), differs(got, p));
    } catch (e) { check(`${p.name}: ${way}`, false, e.message); }
  }
}

if (part === 0) {
  // mistakes are found before the program runs, on the line that made them
  for (const [name, source, want] of ERRORS) {
    let got = 'no mistake was found';
    try { oracleCompile(source, {}); } catch (e) { got = e.message.replace(/^\[sdev v2\] /, ''); }
    check(`mistake: ${name}`, got === want, `expected ${want}\n  got      ${got}`);
  }
  // what counts as such a program, and what stays with v1's interpreter
  for (const [i, source] of CLASSIC.entries()) check(`compiled: ${i + 1}`, usesClassic(source), source);
  for (const [i, source] of PLAIN.entries()) check(`left to v1: ${i + 1}`, !usesClassic(source), source);
}
if (part === 1) {
  // no program or documented example that v1 runs today is taken over
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1e9 }).split('\n').filter((f) => /\.(?:sdev|md)$/.test(f) && !/^(?:scripts\/classic|lang\/stdlib\/classic|scratch|ads)\b/.test(f));
  // its text goes over several lines without the quotes for that, so v1 cannot read it either
  const broken = 'docs/03-standard-library/webgpu-acceleration.md';
  const taken = [];
  let looked = 0;
  for (const f of files) {
    let text;
    try { text = read(f); } catch { continue; }
    const v2 = /sdevbook: v2/.test(text) ? '#!sdev v2\n' : '';
    // the manual shows these programs too, and says so in their first line
    const cells = f.endsWith('.sdev') ? [text] : [...text.matchAll(/^```sdev[^\n]*\n([\s\S]*?)^```/gm)].map((m) => v2 + m[1]).filter((c) => !/^\/\/ (?:v1|classic)\b/.test(c));
    for (const c of cells) { looked++; if (usesClassic(c) && f !== broken) taken.push(`${f}: ${c.trim().split('\n')[0]}`); }
  }
  check(`programs of the repository (${looked})`, looked > 500 && !taken.length, taken.join('\n  '));
}
console.log(`\nclassic: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
