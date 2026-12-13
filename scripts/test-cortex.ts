// Phase 1 gate for sdev Cortex (docs/02-language/cortex-spec.md §16).
//
//   npm run test:cortex
//
// 1. Every example in lang/cortex/examples compiles, runs on the seed VM
//    (bin/sdevhost.mjs) and prints exactly its .out file.
// 2. The hand-written v2 twins (*.v2.sdev) print the same as their Cortex
//    versions.
// 3. Every file in lang/cortex/bad gives the error code it names.
// 4. fmt is idempotent and every example is already canonical.
// 5. The published GBNF grammar accepts every valid file and rejects the
//    syntax errors; spec examples parse, format stably and fit the grammar.
// 6. Diagnostics carry the JSON fields the spec promises; sig hides bodies
//    and private items.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compile, format, isCortex, parse, signatures } from '../src/lang/cortex/index';
import { GBNF } from '../src/lang/cortex/grammar';
import { parseGbnf, recognize } from '../src/lang/cortex/gbnf';

const ROOT = process.cwd();
const EX = path.join(ROOT, 'lang/cortex/examples');
const BAD = path.join(ROOT, 'lang/cortex/bad');
const HOST = path.join(ROOT, 'bin/sdevhost.mjs');

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) pass++;
  else {
    fail++;
    console.log(`FAIL ${name}${detail ? `\n     ${detail.replace(/\n/g, '\n     ')}` : ''}`);
  }
}

const read = (p: string) => fs.readFileSync(p, 'utf8').replace(/\r\n?/g, '\n');
const reader = (root: string) => (rel: string) => {
  try {
    return read(path.join(root, rel));
  } catch {
    return null;
  }
};

function runV2(v2: string, cwd: string): string {
  const tmp = path.join(os.tmpdir(), `cortex-test-${process.pid}-${Math.random().toString(36).slice(2)}.sdev`);
  fs.writeFileSync(tmp, v2);
  try {
    const r = spawnSync(process.execPath, [HOST, tmp.replace(/\\/g, '/')], { cwd, encoding: 'utf8' });
    return (r.stdout ?? '') + (r.stderr ?? '');
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

const grammar = parseGbnf(GBNF);
const fits = (text: string) => recognize(grammar, text.endsWith('\n') ? text : text + '\n');

// ── 1, 4, 5: examples ────────────────────────────────────────────────────

const examples = fs.readdirSync(EX).filter((f) => f.endsWith('.sdev') && !f.endsWith('.v2.sdev'));
for (const f of examples) {
  const src = read(path.join(EX, f));
  if (!isCortex(src)) continue;
  const r = compile({ file: f, source: src, readFile: reader(EX) });
  check(`${f}: compiles`, r.ok, r.diagnostics.map((d) => `${d.code} ${d.span.line}:${d.span.col} ${d.message}`).join('\n'));
  const outFile = path.join(EX, f.replace(/\.sdev$/, '.out'));
  if (r.ok && fs.existsSync(outFile)) {
    const got = runV2(r.v2!, EX);
    const want = read(outFile);
    check(`${f}: output`, got === want, `want:\n${want}\ngot:\n${got}`);
  }
  const fm = format(src, f);
  check(`${f}: canonical (fmt changes nothing)`, fm.ok && fm.text === src,
    fm.ok ? firstDiff(src, fm.text!) : 'fmt failed');
  const at = fits(src);
  check(`${f}: fits the grammar`, at === -1, `stopped at ${where(src, at)}`);
}
fs.rmSync(path.join(EX, 'scratch/note.txt'), { force: true });

for (const sub of ['util']) {
  for (const f of fs.readdirSync(path.join(EX, sub)).filter((x) => x.endsWith('.sdev'))) {
    const src = read(path.join(EX, sub, f));
    check(`${sub}/${f}: fits the grammar`, fits(src) === -1);
    check(`${sub}/${f}: canonical`, format(src).text === src);
  }
}

// ── 2: hand-written v2 twins ─────────────────────────────────────────────

const twins = fs.readdirSync(EX).filter((f) => f.endsWith('.v2.sdev'));
check('at least two v2 twins exist', twins.length >= 2);
for (const f of twins) {
  const want = read(path.join(EX, f.replace(/\.v2\.sdev$/, '.out')));
  const got = runV2(read(path.join(EX, f)), EX);
  check(`${f}: same output as the Cortex version`, got === want, `want:\n${want}\ngot:\n${got}`);
}

// ── 3, 5: known-bad files ────────────────────────────────────────────────

const bads = fs.readdirSync(BAD).filter((f) => f.endsWith('.sdev'));
check('at least 40 bad files', bads.length >= 40);
const seenCodes = new Set<string>();
for (const f of bads) {
  const src = read(path.join(BAD, f));
  const m = /\/\/ expect: (C\d{4})/.exec(src);
  if (!m) {
    check(`${f}: has an expect line`, false);
    continue;
  }
  const want = m[1];
  seenCodes.add(want);
  const r = compile({ file: f, source: src, readFile: reader(BAD) });
  const errors = r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
  check(`${f}: reports ${want}`, !r.ok && errors.includes(want), `got: ${errors.join(', ') || 'no errors'}`);
  const unexpected = [...new Set(errors.filter((c) => c !== want))];
  check(`${f}: no other errors`, unexpected.length === 0, `also got: ${unexpected.join(', ')}`);
  // Syntax errors must also be outside the grammar; everything else inside it.
  const syntax = want.startsWith('C05') && want !== 'C0505';
  const at = fits(src);
  if (syntax) check(`${f}: grammar rejects it`, at !== -1);
  else check(`${f}: grammar accepts it`, at === -1, `stopped at ${where(src, at)}`);
}

// ── 5: examples in the spec ──────────────────────────────────────────────

const spec = read(path.join(ROOT, 'docs/02-language/cortex-spec.md'));
const blocks = [...spec.matchAll(/```cortex\n([\s\S]*?)```/g)].map((b) => b[1]);
check('spec has cortex examples', blocks.length >= 10);
let specChecked = 0;
for (const [i, b] of blocks.entries()) {
  const full = b.startsWith('#!sdev cortex') ? b : `#!sdev cortex\n\n${b}`;
  const p = parse(full, `spec-${i}.sdev`);
  const isItems = b.startsWith('#!sdev cortex') || /^(\/\/\/|fn |const |schema |enum |model |prompt |tool |agent |dataset |eval |test |net |import )/m.test(b.split('\n')[0]);
  if (!isItems) continue;
  specChecked++;
  check(`spec example ${i + 1}: parses`, p.ast !== null, p.diags.list.map((d) => `${d.code} ${d.span.line}:${d.span.col} ${d.message}`).join('\n'));
  if (!p.ast) continue;
  const once = format(full).text!;
  const twice = format(once).text;
  check(`spec example ${i + 1}: fmt is idempotent`, once === twice, firstDiff(once, twice ?? ''));
  const at = fits(full);
  check(`spec example ${i + 1}: fits the grammar`, at === -1, `stopped at ${where(full, at)}`);
}
check('spec item examples were checked', specChecked >= 10, `only ${specChecked}`);

// ── 6: diagnostics and sig ───────────────────────────────────────────────

check('lang/cortex/grammar.gbnf is up to date (npm run cortex -- grammar > lang/cortex/grammar.gbnf)',
  read(path.join(ROOT, 'lang/cortex/grammar.gbnf')) === GBNF);

{
  const src = read(path.join(BAD, 'unknown-name.sdev'));
  const d = compile({ file: 'unknown-name.sdev', source: src }).diagnostics.find((x) => x.code === 'C0102')!;
  check('diagnostic has item, span, fix', !!d && d.item === 'fn main' && d.span.line === 5 && d.span.col === 9 &&
    d.fix?.text === 'count', JSON.stringify(d));
  const effect = compile({ file: 'x.sdev', source: read(path.join(BAD, 'undeclared-effect.sdev')) }).diagnostics[0];
  check('effect diagnostic names the effect', effect.code === 'C0301' && effect.expected === 'io', JSON.stringify(effect));
}
{
  const s = signatures(read(path.join(EX, 'util/mathx.sdev')), 'util/mathx.sdev').text ?? '';
  check('sig shows signatures with docs', s.includes('/// The square of n.\nfn square(n: int) -> int\n'), s);
  check('sig hides bodies', !s.includes('return'), s);
  check('sig hides private items', !s.includes('_secret'), s);
}
{
  // Holes compile to code that stops with a clear message.
  const src = '#!sdev cortex\n\nfn main() -> none effects [io] {\n  let n: int = todo: int\n  print(n)\n}\n';
  const r = compile({ file: 'hole.sdev', source: src });
  check('a todo hole is a warning, not an error', r.ok && r.holes.length === 1 && r.holes[0].expected === 'int');
  if (r.ok) check('a reached hole stops the program', runV2(r.v2!, ROOT).includes('a todo hole was reached: int'));
}

console.log(`\ncortex: ${pass} passed, ${fail} failed (${examples.length} examples, ${bads.length} bad files, ${specChecked} spec examples)`);
process.exitCode = fail ? 1 : 0;

// ── helpers ──────────────────────────────────────────────────────────────

function where(text: string, at: number): string {
  if (at < 0) return 'end';
  const before = text.slice(0, at);
  const line = before.split('\n').length;
  const col = at - before.lastIndexOf('\n');
  return `${line}:${col} near ${JSON.stringify(text.slice(Math.max(0, at - 20), at + 20))}`;
}

function firstDiff(a: string, b: string): string {
  const la = a.split('\n');
  const lb = b.split('\n');
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) return `line ${i + 1}:\n  source: ${JSON.stringify(la[i])}\n  fmt:    ${JSON.stringify(lb[i])}`;
  }
  return '';
}
