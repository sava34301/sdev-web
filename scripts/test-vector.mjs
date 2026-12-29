#!/usr/bin/env node
// lang/stdlib/v2/vector.sdev: calculating with whole lists. Every answer is worked out here
// with JavaScript's numbers, in the order that sdev_lanes in runtime.s lays down, and must
// come out the same to the last digit.
//
//   node scripts/test-vector.mjs                        under `sdev run`
//   wsl node scripts/test-vector.mjs --native           as a native program (--narrow: as on a processor without AVX2)
//   wsl node scripts/test-vector.mjs --with <sdev-vm>   on that virtual machine
//   node scripts/test-vector.mjs --write <file>         only writes the program, with its answers as `#= …`
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), arg = (n) => process.argv.includes(n) && process.argv[process.argv.indexOf(n) + 1];
const native = process.argv.includes('--native'), machine = arg('--with'), read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const LENGTHS = [1, 2, 3, 4, 5, 7, 8, 9, 11, 15, 16, 17, 23, 24, 31, 32, 40, 100];

const lower = (x, y) => (x < y ? x : y), higher = (x, y) => (x > y ? x : y);
const eights = (n, first, item, join_) => { // see sdev_lanes
  const s = Array(8).fill(0), full = n & ~7; let i = 0;
  if (first && full) for (; i < 8; i++) s[i] = item(i);
  for (; i < full; i++) s[i % 8] = first ? join_(item(i), s[i % 8]) : s[i % 8] + item(i);
  const t = [0, 1, 2, 3].map((j) => join_(s[j], s[j + 4])); let r = join_(join_(t[0], t[2]), join_(t[1], t[3]));
  if (first && !full) { r = item(0); i = 1; }
  for (; i < n; i++) r = first ? join_(item(i), r) : r + item(i);
  return r;
};
const plus = (x, y) => x + y, W = { plus: (x, y) => (x + y) | 0, minus: (x, y) => (x - y) | 0, times: Math.imul, over: (x, y) => (y === 0 ? 0 : (x / y) | 0) };
const KINDS = {
  decimal: {
    a: (i, n) => (((i * 7919 + n * 31) % 1013) - 500) / 7, b: (i, n) => (((i * 104729 + n * 17) % 997) - 400) / 3, k: 1.7,
    make: '  set a[i] to i2f((i * 7919 + n * 31) % 1013 - 500) / 7.0\n    set b[i] to i2f((i * 104729 + n * 17) % 997 - 400) / 3.0',
    two: { plus, minus: (x, y) => x - y, times: (x, y) => x * y, over: (x, y) => x / y, lower, higher }, each: { plus_each: plus, times_each: (x, y) => x * y }, more: (x, y, k) => x + y * k,
    total: (a) => eights(a.length, 0, (i) => a[i], plus), dot: (a, b) => eights(a.length, 0, (i) => a[i] * b[i], plus), lowest: (a) => eights(a.length, 1, (i) => a[i], lower), highest: (a) => eights(a.length, 1, (i) => a[i], higher),
  },
  number: {
    a: (i, n) => ((i * 7919 + n * 31) % 1013) - 500, b: (i, n) => ((i * 104729 + n * 17) % 9) - 4, k: 7,
    make: '  set a[i] to (i * 7919 + n * 31) % 1013 - 500\n    set b[i] to (i * 104729 + n * 17) % 9 - 4',
    two: { ...W, lower, higher }, each: { plus_each: W.plus, times_each: W.times }, more: (x, y, k) => (x + y * k) | 0,
    total: (a) => a.reduce(W.plus, 0), dot: (a, b) => a.reduce((r, x, i) => (r + Math.imul(x, b[i])) | 0, 0), lowest: (a) => a.reduce(lower), highest: (a) => a.reduce(higher),
  },
};
const show = (x) => (Object.is(x, -0) ? '0' : String(x));
let program = '#!sdev v2\nuse "lang/stdlib/v2/vector.sdev"\n';
const want = [];
for (const [kind, K] of Object.entries(KINDS)) {
  const L = `list of ${kind}`, k = K.k;
  program += `to mark_${kind} with xs: ${L}\n  for x in xs\n    say x\n  end\nend\nto try_${kind} with n: number\n  set a: ${L} to mklist(n)\n  set b: ${L} to mklist(n)\n  for i in range(n)\n  ${K.make}\n  end\n`
    + Object.keys(K.two).map((m) => `  mark_${kind}(a.${m}(b))\n`).join('') + Object.keys(K.each).map((m) => `  mark_${kind}(a.${m}(${k}))\n`).join('')
    + ['total', 'lowest', 'highest'].map((m) => `  say a.${m}()\n`).join('') + '  say a.dot(b)\n'
    + `  a.add(b)\n  mark_${kind}(a)\n  a.add_times(b, ${k})\n  mark_${kind}(a)\n  a.scale(${k})\n  mark_${kind}(a)\n  say a.total()\n  a.fill(${k})\n  mark_${kind}(a)\nend\n`;
  for (const n of LENGTHS) {
    program += `try_${kind}(${n})\n`;
    let a = Array.from({ length: n }, (_, i) => K.a(i, n)); const b = a.map((_, i) => K.b(i, n)), out = (xs) => want.push(...xs.map(show));
    for (const f of Object.values(K.two)) out(a.map((x, i) => f(x, b[i]))); for (const f of Object.values(K.each)) out(a.map((x) => f(x, k)));
    out([K.total(a), K.lowest(a), K.highest(a), K.dot(a, b)]);
    a = a.map((x, i) => K.two.plus(x, b[i])); out(a); a = a.map((x, i) => K.more(x, b[i], k)); out(a); a = a.map((x) => K.two.times(x, k)); out(a); out([K.total(a)]); out(a.map(() => k));
  }
}
// special decimals at every place of a group, and lists that are empty or do not go together
program += 'set none to 0.0\nset nan to none / none\nset inf to 1.0 / none\nfor at in range(19)\n  set a: list of decimal to mklist(19)\n  set b: list of decimal to mklist(19)\n  a.fill(1.5)\n  b.fill(-2.0)\n  set b[at] to 3.0\n  set a[at] to nan\n  say a.lowest()\n  say a.highest()\n  say a.lower(b)[at]\n  say b.lower(a)[at]\n  set a[at] to inf\n  say a.highest()\n  say a.total()\n  say a.lowest()\nend\n';
for (let at = 0; at < 19; at++) { const a = Array(19).fill(1.5), D = KINDS.decimal; a[at] = NaN; want.push(show(D.lowest(a)), show(D.highest(a)), show(lower(NaN, 3)), show(lower(3, NaN))); a[at] = Infinity; want.push('Infinity', 'Infinity', '1.5'); }
program += 'set no: list of decimal to []\nsay no.total()\nsay length(no.plus(no))\nattempt\n  say no.lowest()\nrescue why\n  say why\nend\nattempt\n  no.add([1.0])\nrescue why\n  say why\nend\nset same_ to [1, 2, 3]\nsay same_.dot(same_)\nsame_.add(same_)\nsay same_\nsay [7, -7, 5].over([0, -1, 2])\nset fresh: list of decimal to mklist(9)\nsay fresh.total()\nsay fresh.plus_each(0.5).total()\n';
want.push('0', '0', 'an empty list has no lowest or highest item', 'the lists have 0 and 1 items, but need the same number', '14', '[2, 4, 6]', '[0, 7, 2]', '0', '4.5');

if (arg('--write')) { const { prelink } = await import('../src/lang-bridge/prelink.mjs'); writeFileSync(arg('--write'), prelink(program, read) + want.map((w) => `#= ${w}\n`).join('')); process.exit(0); }
const dir = mkdtempSync(join(tmpdir(), 'sdev-vector-')), file = join(dir, 'p.sdev'); writeFileSync(file, program);
let command = [process.execPath, join(root, 'bin/sdev.mjs'), 'run', file];
if (native) {
  const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs'), { link } = await import('../src/lang-bridge/native/link.mjs'); mkdirSync(join(dir, 'm'));
  let asm = generateAsm(program, { readModule: read }); if (process.argv.includes('--narrow')) asm = asm.replace(/^sdev_main:\n/m, 'sdev_main:\n    movl $1, sdev_wide(%rip)\n');
  command = [join(dir, 'p')]; link(asm, command[0], { tmpDir: join(dir, 'm'), target: 'x64' });
} else if (machine) { const { prelink } = await import('../src/lang-bridge/prelink.mjs'); writeFileSync(file, prelink(program, read)); command = [machine, file]; }
const r = spawnSync(command[0], command.slice(1), { encoding: 'utf8', maxBuffer: 1e8, cwd: root }), got = r.stdout.replace(/\r/g, '').split('\n').slice(0, -1).map((x) => x.replace(/^-0$/, '0'));
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
let bad = 0; want.forEach((w, i) => { if (got[i] !== w && bad++ < 8) console.log(`✗ line ${i}: expected ${w}, got ${got[i]}`); }); if (got.length !== want.length || r.status !== 0) { bad++; console.log(`✗ ${got.length} lines instead of ${want.length}, exit ${r.status} ${r.signal} ${r.stderr.slice(0, 300)}`); }
console.log(`whole lists${native ? ` (native${process.argv.includes('--narrow') ? ', two at a time' : ''})` : machine ? ' (sdev-vm)' : ''}: ${want.length - Math.min(bad, want.length)} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
