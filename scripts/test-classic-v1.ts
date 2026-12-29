/**
 * Classic programs with records, tasks, tests … are compiled, not interpreted
 * (src/lang-bridge/extended/classic*.mjs). Everything of v1 in them has to do what v1's own
 * interpreter does, so this runs the same code both ways and compares.
 *
 *   npm run test:classic                                   (with scripts/test-classic.mjs)
 *   node scripts/run-ts.mjs scripts/test-classic-v1.ts --names    writes scripts/classic/v1-names.txt
 *   node scripts/run-ts.mjs scripts/test-classic-v1.ts --accept   writes scripts/classic/differences.txt
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { Lexer } from '../src/lang/core/lexer';
import { Parser } from '../src/lang/core/parser';
import { Interpreter } from '../src/lang/runtime/interpreter';
import { KEYWORD_TOKEN_BY_WORD } from '../src/lang/core/keywords';
import { MESSAGE_LANGS, localizeError } from '../src/lang/diagnostics/messages';
import '../src/lang/diagnostics/extended-messages';
import { classicExtended } from '../src/lang/tools/classic-extended';
import { checkExtended } from '../src/lang/tools/extended-check';
import { formatSdev } from '../src/lang/tools/formatter';
import { aiToSdev, sdevToAi } from '../src/lang/agent/sdev-engine';
import { runTests, hasTestBlocks } from '../src/lang/tools/tests';
import { pickRuntime } from '../src/lang/runtime/executor';
import { prepare } from '../cli/pipeline';
// @ts-expect-error plain JS module
import { WORDS, usesClassic } from '../src/lang-bridge/extended/classic.mjs';
// @ts-expect-error plain JS module
import { compile } from '../src/lang-bridge/oracle/compile.mjs';
// @ts-expect-error plain JS module
import { applyFmath, writeBlobToMemory, readSliceFromMemory, thrownText } from '../src/lang-bridge/seed-vm.mjs';
// @ts-expect-error plain JS module
import { lettersFor } from '../src/lang-bridge/extended/letters.mjs';
// @ts-expect-error plain JS module
import { ERRORS } from './classic/errors.mjs';

const NAMES = 'scripts/classic/v1-names.txt';
const KNOWN = 'scripts/classic/differences.txt';
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const arg = (flag: string) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);

const v1Names = () => [...(new Interpreter(() => {}).getGlobalEnv() as unknown as { values: Map<string, unknown> }).values.keys()].filter((n) => !n.startsWith('__'));
if (process.argv.includes('--names')) {
  // the browser gives v1 more (drawing, pages …), so what is in the file stays
  const names = [...new Set([...read(NAMES).trimEnd().split('\n'), ...v1Names()])].sort();
  writeFileSync(NAMES, `${names.join('\n')}\n`);
  console.log(`${NAMES}: ${names.length} names`);
  process.exit(0);
}

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail = '') => { if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); } };

const PARTS = 5;
if (arg('--part') === undefined) {
  const runs = await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise<[number | null, string]>((done) => {
    const c = spawn(process.execPath, ['scripts/run-ts.mjs', 'scripts/test-classic-v1.ts', '--part', String(i), ...(process.argv.includes('--accept') ? ['--accept'] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', (code) => done([code, out]));
  })));
  const found: string[] = [];
  runs.forEach(([code, out], i) => {
    const m = /classic v1: (\d+) passed, (\d+) failed/.exec(out);
    if (!m || (code === 0) !== (m[2] === '0')) { failed++; console.log(`part ${i} ended early (exit ${code})\n${out.slice(-600)}`); return; }
    passed += Number(m[1]); failed += Number(m[2]);
    for (const l of out.split('\n')) if (l.startsWith('DIFFERENT ')) found.push(l.slice(10)); else if (l && !l.startsWith('classic v1: ')) console.log(l);
  });
  if (process.argv.includes('--accept')) {
    writeFileSync(KNOWN, `${read(KNOWN).split('\n').filter((l) => l.startsWith('//')).join('\n')}\n${found.sort().join('\n')}\n`);
    console.log(`${KNOWN}: ${found.length} lines`);
  }
  console.log(`\nclassic v1: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
const part = Number(arg('--part'));

// ── both ways to run a program ──────────────────────────────────────────
const seed = await WebAssembly.compile(readFileSync('public/wasm/sdev-seed.wasm'));
async function compiled(source: string): Promise<{ out: string[]; error: string | null }> {
  const { bytecode, stringPool } = compile(source, {}) as { bytecode: Uint8Array; stringPool: Uint8Array };
  const out: string[] = [];
  const text = new TextDecoder();
  type Exports = { memory: WebAssembly.Memory; alloc_str: (n: number) => number; code_base: () => number; set_prog_len: (n: number) => void; run: () => void };
  const inst = await WebAssembly.instantiate(seed, { env: {
    host_say_i64: (n: bigint) => out.push(String(n)),
    host_say_str: (p: number, n: number) => out.push(text.decode(readSliceFromMemory(vm.memory, p, n))),
    host_say_f64: (x: number) => out.push(String(x)),
    host_fmath: applyFmath,
    host_read_file: (p: number, n: number) => writeBlobToMemory(vm.memory, vm.alloc_str, new TextEncoder().encode(lettersFor(new TextDecoder().decode(readSliceFromMemory(vm.memory, p, n))) ?? '')),
    host_write_file: () => -1,
    host_http_get: () => vm.alloc_str(0),
  } });
  const vm = inst.exports as unknown as Exports;
  new Uint8Array(vm.memory.buffer).set(stringPool, 0);
  new Uint8Array(vm.memory.buffer).set(bytecode, vm.code_base());
  vm.set_prog_len(bytecode.length);
  try { vm.run(); return { out, error: null }; } catch (e) { return { out, error: thrownText(vm, stringPool.length) ?? (e as Error).message }; }
}
function interpreted(source: string): { out: string[]; error: string | null } {
  const out: string[] = [];
  try { new Interpreter((m) => out.push(m)).interpret(new Parser(new Lexer(source).tokenize()).parse()); return { out, error: null }; } catch (e) { return { out, error: (e as Error).message }; }
}
const same = (l: string | undefined) => (l ?? '<nothing>').replace(/\[line \d+(?:, col \d+)?\] /g, '');
/** what makes an ordinary v1 program one of these, without changing what it does */
const MARK = '\nrecord Zz_mark :: x: number ;;\n';

// ── 1. documented and example programs of v1 ────────────────────────────
{
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1e9 }).split('\n').filter((f) => /^(?:docs|examples|lang)\/.*\.(?:sdev|md)$/.test(f) && !/^(?:lang\/(?:compiler|agent|native|stdlib)|docs\/(?:09-project|01-overview\/ultimate))/.test(f) && existsSync(f));
  const cells = new Map<string, string>();
  for (const f of files) {
    const text = read(f);
    if (/sdevbook: v2/.test(text)) continue;
    for (const c of f.endsWith('.sdev') ? [text] : [...text.matchAll(/^```sdev(?! v2)[^\n]*\n([\s\S]*?)^```/gm)].map((m) => m[1])) {
      if (!/#!sdev (?:v2|cortex)|#!dialect|!#ai/.test(c) && !usesClassic(c)) cells.set(c, f);
    }
  }
  // numbers that differ from run to run, and waiting
  const CHANGING = /\b(?:random|randint|chaos|pick|shuffle|now|time|date|input|fetch|exit|uuid)\w*\(/;
  let looked = 0;
  let i = 0;
  for (const [c, f] of cells) {
    if (i++ % PARTS !== part || CHANGING.test(c)) continue;
    const want = interpreted(c);
    if (want.error) continue; // a fragment that needs the text around it
    let got: { out: string[]; error: string | null };
    try { got = await compiled(c + MARK); } catch (e) {
      const m = (e as Error).message;
      // what these programs do not have is refused by name, before anything runs
      if (!/is not there in programs with records|do not have yet|unknown function|there is nothing called/.test(m)) check(`${f}: compiles`, false, `${m}\n  ${c.slice(0, 200)}`);
      continue;
    }
    looked++;
    const lines = got.error ? [...got.out, got.error] : got.out;
    const k = want.out.findIndex((w, j) => same(w) !== same(lines[j]));
    check(`${f}: ${c.trim().split('\n')[0]}`, k < 0 && lines.length === want.out.length, `v1 says   ${JSON.stringify(want.out[k < 0 ? want.out.length : k])}\n  this says ${JSON.stringify(lines[k < 0 ? want.out.length : k])}`);
  }
  check('enough documented programs ran', looked >= 15, `${looked}`);
}

// ── 2. every function and operator, with values of every kind ───────────
{
  const V = ['0', '1', '2', '3', '-1', '-7', '10', '255', '1000000', '3000000000', '2.5', '-0.75', '0.1', '1.005', '12345.678', '0.000001', '123456789012', '1e21', '"a"', '"hello world"', '""', '"  hi  "', '"12"', '"3.5"', '"-4x"', '"abcABC123"', '"héllo wörld"', '"a,b,,c"', '"0x1F"', 'yep', 'nope', 'void',
    '[]', '[1, 2, 3]', '[3, 1, 2]', '["b", "a", "C", "c"]', '[1, "a", 2.5, void, yep]', '[[1, 2], [3, 4]]', '[["a", 1], ["b", 2]]', '[1, 1, 2, "1"]', '[0.1, 0.2]', '{ a: 1, b: "x" }', '{}', '{ "2": 1, "1": 2, z: [1] }', '(x -> x)', '((x, y) -> x + y)', '(x -> x > 1)', '((a, b) -> a - b)'];
  const names = new Set(read(NAMES).split('\n'));
  // these print, differ from run to run, or make a thing whose text is not comparable
  const SKIP = new Set(['speak', 'say', 'print', 'println', 'whisper', 'shout', 'chaos', 'random', 'randint', 'pick', 'shuffle', 'now', 'exit', 'assert', 'Set', 'Map', 'Queue', 'Stack', 'LinkedList', 'memoize']);
  // with a huge number these would work for minutes
  const HEAVY = /^(?:repeat|pad|center|sequence|range|times|chunk|toFixed|toPrecision|hex|oct|bin|each|factorial|chr|curry|parseNum)/;
  const SMALL = V.filter((v) => !/^\d{6,}$|e21/.test(v));
  const fns = [...read('lang/stdlib/classic.sdev').matchAll(/^conjure (\w+)\(([^)]*)\)/gm)].filter((m) => names.has(m[1]) && !SKIP.has(m[1])).map((m) => ({ n: m[1], ps: m[2].split(',').filter((x) => x.trim()) }));
  // the values for a function depend on its name only, so a new one changes nothing for the others
  const pickerFor = (name: string) => { let s = 7; for (const c of name) s = (Math.imul(s, 31) + c.charCodeAt(0)) >>> 0; return (n: number) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return Math.floor((s / 4294967296) * n); }; };
  const calls: string[] = [];
  fns.forEach((f, i) => {
    if (i % PARTS !== part) return;
    const rnd = pickerFor(f.n);
    const least = f.ps.filter((q) => !/\bbe\b|\*/.test(q)).length;
    const most = f.ps.some((q) => q.includes('*')) ? least + 2 : f.ps.length;
    const from = HEAVY.test(f.n) ? SMALL : V;
    for (let k = 0; k < 14; k++) calls.push(`${f.n}(${Array.from({ length: least + rnd(most - least + 1) }, () => from[rnd(from.length)]).join(', ')})`);
  });
  ['+', '-', '*', '/', '\\', '%', '^', '<', '>', '<=', '>=', 'equals', 'differs', 'also', 'either', '&', '|', '<<', '>>', 'in', 'is'].forEach((op, i) => {
    if (i % PARTS !== part) return;
    const rnd = pickerFor(op);
    const P = op === '*' ? SMALL : V;
    for (let k = 0; k < 60; k++) calls.push(`${P[rnd(P.length)]} ${op} ${P[rnd(P.length)]}`);
  });
  const rnd = pickerFor(`part ${part}`);
  for (let k = 0; k < 60; k++) calls.push(`(${V[rnd(V.length)]})[${V[rnd(V.length)]}]`, `(${V[18 + rnd(V.length - 18)]})[${['', '0', '1', '-2', '5'][rnd(5)]}:${['', '2', '-1', '9'][rnd(4)]}${['', ':2', ':-1'][rnd(3)]}]`);
  for (let k = 0; k < 40; k++) calls.push(`isnt ${V[rnd(V.length)]}`, `-(${V[rnd(V.length)]})`, `(q -> f"{q}")(${V[rnd(V.length)]})`, `(q -> f"{q:${['>8', '<8', '^9', '05', '.2f', ',', ',.1f', 'x', 'b', 'd', '%', '.3', '+', 'e', '*^9', 'g', '08.3f', '.0f'][rnd(18)]}}")(${V[rnd(33)]})`);

  const known = new Set(read(KNOWN).split('\n').filter((l) => l && !l.startsWith('//')));
  const accept = process.argv.includes('--accept');
  // v1 reads `::` as the start of a block, inside [ ] too
  const all = [...new Set(calls.map((c) => c.replace('::', ': :')))];
  for (let at = 0; at < all.length; at += 60) {
    let cs = all.slice(at, at + 60);
    const text = () => cs.map((c, i) => `conjure t${i}() :: attempt ::\n  forge r be ${c}\n  speak("ok " + f"{[r]}")\n;; rescue e ::\n  speak("err " + e)\n;; ;;\nt${i}()`).join('\n');
    const refused = new Map<string, string>();
    let got: string[] = [];
    for (;;) {
      try { const r = await compiled(text() + MARK); got = r.out; if (r.error) check('the calls run to the end', false, r.error); break; } catch (e) {
        // a mistake seen before the program runs is as good as v1's while it runs
        const m = (e as Error).message;
        const bad = cs[Math.floor((Number(/line (\d+)/.exec(m)?.[1] ?? 0) - 1) / 7)];
        if (!bad) { check('the calls compile', false, m); break; }
        refused.set(bad, 'err');
        cs = cs.filter((c) => c !== bad);
      }
    }
    const mine = new Map(cs.map((c, i) => [c, got[i] ?? '?']));
    cs = all.slice(at, at + 60);
    const want = interpreted(text());
    if (want.error) { check('v1 runs the calls', false, want.error); continue; }
    cs.forEach((c, i) => {
      const w = (want.out[i] ?? '?').startsWith('err') ? 'err' : want.out[i];
      const g = refused.get(c) ?? ((mine.get(c) ?? '?').startsWith('err') ? 'err' : mine.get(c));
      // where v1 makes nothing or not-a-number of nonsense, this stops and says so
      const ok = w === g || (g === 'err' && /^ok \[(?:NaN|void)\]$/.test(w ?? ''));
      if (accept) { if (!ok) console.log(`DIFFERENT ${c}`); return; }
      if (known.has(c)) check(`${c} differs from v1, as ${KNOWN} says`, !ok, 'it is the same now: take the line out');
      else check(c, ok, `v1 says   ${w}\n  this says ${g}`);
    });
  }
}

if (part === 0) {
  // ── 3. the words and names of v1 that this has a copy of ──────────────
  const words = Object.entries(KEYWORD_TOKEN_BY_WORD).map(([w, t]) => `${t} ${w}`).sort();
  const copy = Object.entries(WORDS as Record<string, string[]>).flatMap(([t, ws]) => ws.map((w) => `${t} ${w}`)).sort();
  check('every keyword of v1 is known', words.join('\n') === copy.join('\n'), `missing ${words.filter((w) => !copy.includes(w)).join(', ')}; too many ${copy.filter((w) => !words.includes(w)).join(', ')}`);
  const listed = new Set(read(NAMES).split('\n'));
  const more = v1Names().filter((n) => !listed.has(n));
  check(`${NAMES} is current (--names writes it)`, !more.length, more.join(', '));
}

if (part === 1) {
  // ── 4. `!#ai` programs ────────────────────────────────────────────────
  const manual = [...read('docs/02-language/records-in-v1-and-ai.md').matchAll(/^```sdev\n(!#ai\n[\s\S]*?)^```/gm)].map((m, i) => [`manual ${i + 1}`, m[1]]);
  for (const [f, source] of [...readdirSync('scripts/classic/ai').map((x) => [x, read(`scripts/classic/ai/${x}`)]), ...manual]) {
    const want = source.split('\n').filter((l) => l.startsWith('//= ')).map((l) => l.slice(4));
    const classic = classicExtended(source);
    check(`${f}: is compiled`, classic !== null && pickRuntime(source) === 'v2');
    if (!classic) continue;
    check(`${f}: every line stays where it was written`, classic.split('\n').length === source.split('\n').length, `${classic.split('\n').length} and ${source.split('\n').length}`);
    const got = await compiled(classic);
    check(`${f}: output`, !got.error && got.out.join('\n') === want.join('\n'), `${got.error ?? ''}\n  ${got.out.join('\n  ')}`);
    const back = sdevToAi(aiToSdev(source));
    check(`${f}: to v1's spelling and back`, aiToSdev(back).trimEnd() === aiToSdev(source).trimEnd(), back);
    check(`${f}: formatting keeps it`, formatSdev(source) === source);
    check(`${f}: no mistake`, checkExtended(source).mistake === undefined, JSON.stringify(checkExtended(source).mistake));
  }
  const wrong = checkExtended('!#ai\nrecord P { x: number }\n\nv p = P("a")\n');
  check('a mistake is on the line of the `!#ai` file', wrong.mistake?.line === 4 && wrong.mistake.message === 'P.x should be number, but this is text', JSON.stringify(wrong));

  // ── 5. which engine runs a file ───────────────────────────────────────
  check('plain v1 stays with the interpreter', pickRuntime('speak(1)') === 'v1' && pickRuntime('!#ai\np(1)') === 'v1');
  check('v1 with a record is compiled', pickRuntime('record P :: x: number ;;') === 'v2' && pickRuntime('#!sdev v1\nrecord P :: x: number ;;') === 'v2');

  // the Python interpreter cannot compile, and says where to go
  const python = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['public/sdev-interpreter.py', 'scripts/classic/ai/features.sdev'], { encoding: 'utf8' });
  check('the Python interpreter says to use sdev run', /run it with the sdev command: sdev run/.test(`${python.stdout}${python.stderr}`), `${python.stdout}${python.stderr}`.slice(0, 300));

  // plain `!#ai`: the command line translates it before it asks whether the file is v1 already
  const said = prepare('!#ai\nsay "a"\nsay "b"\n', { brain: 'off' });
  check('a plain `!#ai` file keeps its first statement', interpreted(said.code).out.join() === 'a,b', said.code);
  const late = interpreted(prepare('!#ai\nv x = 1\np(x)\np(nobody_here)\n', { brain: 'off' }).code);
  check('a mistake in it is on the line of the file', /line 4\b/.test(late.error ?? ''), late.error ?? 'none');

  // ── 6. test blocks ────────────────────────────────────────────────────
  const tested = ['conjure total(xs) ::', '  forge t be 0', '  iterate x through xs :: t be t + x ;;', '  yield t', ';;', 'test "adds" ::', '  insist total([1, 2, 3.5]) equals 6.5', ';;', 'test "wrong" ::', '  insist total([1, 2]) equals 4', ';;',
    'test "never negative" given t ::', '  insist total(t.list(10, 0, 100)) >= 0', ';;', 'test "one after the other" in any order ::', '  forge hits be shared(0)', '  together ::', '    start hits.change(n -> n + 1)', '    start hits.change(n -> n + 1)', '  ;;', '  insist hits.get() equals 2', ';;'].join('\n');
  check('test blocks are seen', hasTestBlocks(tested));
  const results = await runTests(tested, { modules: {}, run: async (code: string) => { const r = await compiled(code); return { output: r.out, error: r.error ?? undefined }; } });
  check('tests of a classic program', results.map((r) => `${r.title}: ${r.state}`).join(', ') === 'adds: passed, wrong: failed, never negative: passed, one after the other: passed', JSON.stringify(results));
}

if (part === 2) {
  // ── 7. mistakes in every language of the catalogue ────────────────────
  for (const [name, , english] of ERRORS as [string, string, string][]) {
    const said = MESSAGE_LANGS.map((lang) => localizeError(english, { lang }));
    check(`${name}: has five languages`, new Set(said).size === MESSAGE_LANGS.length, said.join('\n  '));
    check(`${name}: shows v1's spelling`, !said.some((s) => /`(?:set|return|throw|to|end)\b/.test(s)), said.join('\n  '));
  }
}

console.log(`\nclassic v1: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
