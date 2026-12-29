/**
 * "Inside the app" (`src/lang/views/inside.ts`): the visual view's live values
 * come from the real v2 engine running a copy of the program with probes.
 * Run with: npm run test:inside
 *
 * Gate: with the probes taken out, the program prints exactly what it prints
 * on its own, for every v2 program of the native suite and the docs; and the
 * values each block reports are the ones the program really had.
 */
import fs from 'node:fs';
import path from 'node:path';
import { runWasm } from '@/lang-bridge/wasm-runtime';
import { readBlocks, printBlocks } from '../src/lang/views/blocks';
import { instrument, lookInside, seenAt, PROBE_MARK } from '../src/lang/views/inside';
import { CASES } from './native-cases.mjs';

const wasmBuf = fs.readFileSync(path.resolve('public/wasm/sdev-seed.wasm'));
const wasmArrayBuffer = wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength);
globalThis.fetch = (async (url: string | URL | Request) => {
  if (String(url).endsWith('/wasm/sdev-seed.wasm')) return { ok: true, status: 200, arrayBuffer: async () => wasmArrayBuffer } as Response;
  throw new Error(`Unexpected fetch in test: ${String(url)}`);
}) as typeof fetch;

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); }
};
const run = async (src: string) => {
  try { return await runWasm(src); } catch (e) { return { success: false, output: [] as string[], error: String(e) }; }
};

// 1. The sample program: what each part of the app held
const program = [
  '#!sdev v2',
  'to greet with name',
  '  return "hi " + name   # friendly',
  'end',
  'set people to ["ada", "linus", "grace"]',
  'set n to 0',
  'set f to ref greet',
  'for each p in people',
  '  set n to n + 1',
  '  if p is "ada"',
  '    say greet(p)',
  '  else if p is "grace"',
  '    say "hello grace"',
  '  else',
  '    say "who?"',
  '  end',
  'end',
  'set i to 0',
  'while i < 3',
  '  set i to i + 1',
  'end',
  'set t to { a: 1, b: 2 }',
  'say "done " + str(i)',
  '',
].join('\n');
const doc = readBlocks(program);
const inst = instrument(doc);
check('instrumenting leaves the program as written', printBlocks(doc) === program);
check('the probed copy compiles and runs', (await run(inst.source)).success, inst.source);
const report = await lookInside(doc, run);
const plain = await run(program);
check('output without probes is the program\'s own output', JSON.stringify(report.output) === JSON.stringify(plain.output), JSON.stringify([report.output, plain.output]));
check('no probe marker leaks into the output', report.output.every((l) => !l.includes(PROBE_MARK)));
const at = (p: (number | string)[]) => seenAt(report, p);
check('a box holding a list shows its size', at([2])?.values.join() === 'list · 3 items', JSON.stringify(at([2])));
check('a box shows every value it held', at([5, 'body', 0])?.values.join() === '1,2,3' && at([5, 'body', 0])?.count === 3, JSON.stringify(at([5, 'body', 0])));
check('a box holding a function says so', at([4])?.values.join() === 'function', JSON.stringify(at([4])));
check('a loop shows its items', at([5])?.values.join() === 'ada,linus,grace' && at([5])?.count === 3, JSON.stringify(at([5])));
check('a fork counts each way', JSON.stringify(at([5, 'body', 1])?.branches) === JSON.stringify({ 0: 1, 1: 1, '-1': 1 }), JSON.stringify(at([5, 'body', 1])));
check('a screen shows its lines', at([5, 'body', 1, 'then', 0])?.values.join() === 'hi ada', JSON.stringify(at([5, 'body', 1, 'then', 0])));
check('a screen inside the else shows its line', at([5, 'body', 1, 'else', 0])?.values.join() === 'who?');
check('a machine counts its calls', at([1])?.count === 1, JSON.stringify(at([1])));
check('a while loop counts its turns', at([7])?.count === 3, JSON.stringify(at([7])));
check('a tome shows its keys', at([8])?.values.join() === 'tome · 2 keys', JSON.stringify(at([8])));
check('the last screen', at([9])?.values.join() === 'done 3');

// 2. A failing program still reports what happened before the error
{
  const bad = readBlocks('#!sdev v2\nset x to 5\nsay x\nsay 10 / (x - 5)\n');
  const r = await lookInside(bad, run);
  check('a run that fails keeps the values seen so far', seenAt(r, [1])?.values.join() === '5' && seenAt(r, [2])?.values.join() === '5', JSON.stringify(r));
}

// 3. Parity: every v2 program of the native suite and the docs prints the same with probes taken out
// A native case counts only when the seed VM runs it right on its own (its
// output matches the suite's, whole floats aside): a program the VM already
// misreads (e.g. `"n=" + 7`) prints garbage that moves with the heap layout.
const programs: { name: string; src: string; want?: string }[] = [];
for (const c of CASES as { name: string; src: string; out: string; mods?: unknown; stdin?: string; argv?: string[]; env?: unknown; noProbes?: boolean }[]) {
  if (c.mods || c.stdin || c.argv || c.env || /file|exit|now_ms|sleep|random|say_err|input|env\(|args\(/.test(c.src)) continue;
  if (c.noProbes) continue;
  programs.push({ name: `native:${c.name}`, src: `#!sdev v2\n${c.src}\n`, want: c.out });
}
const norm = (lines: string[]) => lines.map((l) => l.replace(/^(-?\d+)\.0$/, '$1')).join('\n');
const walk = (dir: string, out: string[]) => {
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) walk(p, out); else if (p.endsWith('.md')) out.push(p);
  }
  return out;
};
for (const f of walk('docs', [])) {
  if (f.includes('ultimate-reference') || f.includes('sdev-book')) continue; // copies of other pages
  let k = 0;
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/```sdev\n(#!sdev v2\n[\s\S]*?)```/g)) {
    if (/read_file|write_file|http_get|input\(|random|now_ms|sleep|sdev:/.test(m[1])) continue;
    programs.push({ name: `${f}#${++k}`, src: m[1] });
  }
}
let same = 0, differ = 0, skipped = 0;
for (const p of programs) {
  const own = await run(p.src);
  if (!own.success || (p.want !== undefined && norm(own.output) + '\n' !== norm(p.want.replace(/\n$/, '').split('\n')) + '\n')) { skipped++; continue; }
  const r = await lookInside(readBlocks(p.src), run);
  if (JSON.stringify(r.output) === JSON.stringify(own.output) && !r.error) same++;
  else {
    differ++;
    if (differ <= 5) console.log(`FAIL parity ${p.name}\n  own:    ${JSON.stringify(own.output).slice(0, 200)}\n  inside: ${JSON.stringify(r.output).slice(0, 200)} ${r.error ?? ''}`);
  }
}
console.log(`  parity: ${same} programs print the same inside and out (${skipped} that do not run on their own skipped)`);
check(`probes never change what a program prints (${programs.length - skipped} programs)`, differ === 0 && same > 50, `${differ} differ`);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
