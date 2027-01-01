#!/usr/bin/env node
// exact(…), clamped(…) and wrapped(…): numbers that do not fit (the _fx_num_ functions in
// lang/stdlib/v2/extended.sdev). The right answers are worked out here with BigInt.
// And num(text), with random numbers, against JavaScript's (--seed N for others).
//
//   node scripts/test-exact.mjs                        under `sdev run`
//   wsl node scripts/test-exact.mjs --native           as a native program
//   wsl node scripts/test-exact.mjs --with <sdev-vm>   on that virtual machine
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { numberTexts, numOf } from './decimal-cases.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = mkdtempSync(join(tmpdir(), 'sdev-exact-'));
const native = process.argv.includes('--native'), machine = process.argv.includes('--with') && process.argv[process.argv.indexOf('--with') + 1];
let passed = 0, failed = 0;
const check = (name, got, want) => { if (got === want) passed++; else if (++failed <= 20) console.log(`✗ ${name}: expected ${want}, got ${got}`); };
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
let count = 0;
async function run(code) {
  const n = ++count, file = join(dir, `p${n}.sdev`); writeFileSync(file, code);
  let command = [process.execPath, join(root, 'bin/sdev.mjs'), 'run', file];
  if (native) {
    const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs'), { link } = await import('../src/lang-bridge/native/link.mjs'), made = join(dir, `m${n}`);
    mkdirSync(made); command = [join(dir, `p${n}`)]; link(generateAsm(code, { readModule: read }), command[0], { tmpDir: made, target: 'x64' });
  } else if (machine) {
    const { prelink } = await import('../src/lang-bridge/prelink.mjs'); writeFileSync(file, prelink(code, read)); command = [machine, file];
  }
  const r = await new Promise((ok) => {
    const p = spawn(command[0], command.slice(1)), out = { stdout: '', stderr: '' };
    for (const s of ['stdout', 'stderr']) p[s].setEncoding('utf8').on('data', (d) => { out[s] += d; });
    p.on('close', (status, signal) => ok({ ...out, status, signal }));
  });
  if (r.status !== 0) check(`program ${n} ran to its end`, `${r.status} ${r.signal} ${r.stderr.slice(0, 300)}`, '0');
  return r.stdout.replace(/\r/g, '').split('\n').slice(0, -1);
}

const MAX = 9223372036854775807n, MIN = -9223372036854775808n, fits = (x) => x >= MIN && x <= MAX, wrap = (x) => BigInt.asIntN(64, x);
const clamp = (x) => (x > MAX ? MAX : x < MIN ? MIN : x);
const OPS = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => (b ? a / b : null), '%': (a, b) => (b ? a % b : null) };
const cut = { exact: (x) => { if (x === null || !fits(x)) throw 0; return x; }, clamped: (x) => clamp(x ?? 0n), wrapped: (x) => wrap(x ?? 0n) };
let seed = 12345; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const say = (x) => (x < 0n ? `(${x})` : String(x));
const lit = (x) => (x === MIN ? '(-9223372036854775807 - 1)' : say(x));

// 1. every operation on numbers around the ends and around what multiplies to them
const edge = [0n, 1n, -1n, 2n, -2n, 3n, 7n, -7n, 10n, 3037000499n, 3037000500n, -3037000499n, -3037000500n, 4294967295n, 4294967296n, -4294967296n, 2147483647n, -2147483648n, 4611686018427387903n, 4611686018427387904n, -4611686018427387904n, -4611686018427387905n, MAX - 1n, MAX, MIN + 1n, MIN];
for (let i = 0; i < 16; i++) edge.push(wrap(BigInt(rnd(65536)) * 2n ** 48n + BigInt(rnd(65536)) * 2n ** 32n + BigInt(rnd(65536)) * 65536n + BigInt(rnd(65536))) >> BigInt(rnd(63)));
const names = Object.entries({ add: '+', sub: '-', mul: '*', div: '/', mod: '%' });
const program = `#!sdev v2
${Object.keys(cut).flatMap((how) => names.map(([n, op]) => `to ${how}_${n} with a: number, b: number returns number${how === 'exact' ? ' fails BadNumber' : ''}\n  return ${how}(a ${op} b)${how === 'exact' ? '?' : ''}\nend`)).join('\n')}
set xs to [${edge.map(lit).join(', ')}]
${names.map(([n, op]) => `for a in xs
  for b in xs
    set e to "!"
    attempt
      set e to str(exact_${n}(a, b)?)
    rescue BadNumber why
      set e to "! " + why
    end
    say e + "|" + str(clamped_${n}(a, b)) + "|" + str(wrapped_${n}(a, b))
  end
end`).join('\n')}
`;
const tables = async () => {
  const got = await run(program); let i = 0;
  for (const [, op] of names) for (const a of edge) for (const b of edge) {
    const x = OPS[op](a, b); let e; try { e = String(cut.exact(x)); } catch { e = x === null ? `! ${a} ${op} 0 has no answer` : `! ${op === '/' ? `0 - ${a}` : `${a} ${op} ${b}`} does not fit into a number`; }
    check(`${a} ${op} ${b}`, got[i++], `${e}|${cut.clamped(x)}|${cut.wrapped(x)}`);
  }
  check('nothing more', got.length, i);
};

// 2. longer calculations, made at random, with variables, literals and minus signs
const formulas = async (rounds) => {
  const lines = ['#!sdev v2'], want = [], vars = {}, calls = [];
  for (let i = 0; i < 12; i++) { vars[`v${i}`] = edge[rnd(edge.length)]; calls.push(lit(vars[`v${i}`])); }
  const make = (d) => {
    if (d === 0 || rnd(6) === 0) { if (rnd(2)) { const n = `v${rnd(12)}`; return { t: n, f: () => vars[n] }; } const v = rnd(3) ? BigInt(rnd(100)) : BigInt(rnd(2147483647)) * BigInt(rnd(2) ? 1 : 4294967296); return { t: String(v), f: () => v }; }
    if (rnd(8) === 0) { const x = make(d - 1); return { t: `(-${x.t})`, f: (c) => c(-x.f(c)) }; }
    if (rnd(10) === 0) { const x = make(d - 1); return { t: `abs(${x.t})`, f: (c) => { const v = x.f(c); return v < 0n ? c(-v) : v; } }; }
    const l = make(d - 1), r = make(d - 1), op = '+-*/%'[rnd(5)]; return { t: `(${l.t} ${op} ${r.t})`, f: (c) => { const a = l.f(c), b = r.f(c); return c(OPS[op](a, b)); } };
  };
  for (let i = 0; i < rounds; i++) {
    let e = make(1 + rnd(4)); while (/^\(?-?\w+\)?$/.test(e.t)) e = make(3);
    let x; try { x = String(e.f(cut.exact)); } catch { x = 'no'; }
    // a function of its own for each: a program has room for 256 program-wide names
    lines.push(`to f${i} with ${Object.keys(vars).map((v) => `${v}: number`).join(', ')}\nattempt\n  say exact(${e.t})?\nrescue BadNumber why\n  say "no"\nend`, `say clamped(${e.t})`, `say wrapped(${e.t})\nend\nf${i}(${calls.join(', ')})`);
    want.push([`exact ${e.t}`, x], [`clamped ${e.t}`, String(e.f(cut.clamped))], [`wrapped ${e.t}`, String(e.f(cut.wrapped))]);
  }
  const got = await run(lines.join('\n') + '\n'); want.forEach(([n, w], i) => check(n, got[i], w)); check('nothing more', got.length, want.length);
};

// 3. numbers from texts and decimals, sums, and where else a calculation can stand
const others = async () => {
  const texts = ['0', '7', '-7', '+7', ' 12 ', '9223372036854775807', '9223372036854775808', '-9223372036854775808', '-9223372036854775809', '99999999999999999999999', '-99999999999999999999999', '922337203685477580', '9223372036854775800', '92233720368547758070', '0000000000005', '', ' ', '-', 'abc', '12abc', '1.5', '1 2', '--1'];
  const q = (t) => JSON.stringify(t), decimals = ['0.0', '1.9', '-1.9', '4294967296.9', '9223372036854774784.0', '9223372036854775808.0', '-9223372036854775808.0', '-9223372036854777856.0', '1000000000000.0', '1.0e300', '-1.0e300'];
  const got = await run(`#!sdev v2
to whole with t: text returns text
  attempt
    return str(exact(int(t))?)
  rescue BadNumber why
    return "! " + why
  end
end
${texts.map((t) => `say whole(${q(t)})\nsay clamped(int(${q(t)}))\nsay wrapped(int(${q(t)}))`).join('\n')}
${decimals.map((d) => `say exact(f2i(${d})) ?? 77\nsay clamped(f2i(${d}))`).join('\n')}
set xs to [8000000000000000000, 8000000000000000000, -8000000000000000000]
say exact(sum(xs)) ?? 77
say clamped(sum(xs))
say wrapped(sum(xs))
say exact(sum([1, 2, 3]))?
to big with n: number returns truth fails BadNumber
  return exact(n * n > 1000)?
end
say str(big(40)?) + str(big(3)?)
say big(10000000000) ?? false
say exact((exact(8000000000000000000 + 8000000000000000000) ?? 5) + 1)?
say wrapped((exact(8000000000000000000 + 8000000000000000000) ?? 9223372036854775807) + 1)
say length([exact(x * 1000000000000000000) ?? 0 for x in [1, 3000]])
say 1.5 + 0.75
to twice of T with x: T returns T where T can calculate
  return clamped(x + x)
end
say twice(8000000000000000000)
say twice(1.75)
set total to 0
for each n in [9223372036854775000, 800, 8]
  set total to exact(total + n) ?? -1
end
say total
say wrapped(3000000000 * 7 + 1)
say wrapped(0xFFFFFFFFFFFFFFFF + 0)
say wrapped(3000000000 / 2)
say wrapped(14695981039346656037 * 1099511628211)
say exact(-9223372036854775808 + 1)?
attempt
  say exact(1 / 0)?
rescue why
  say why
end
set oops to BadNumber("mine")
say oops
`);
  const want = [];
  for (const t of texts) { const m = /^\s*([-+]?)(\d*)/.exec(t), v = BigInt(m[2] || 0) * (m[1] === '-' ? -1n : 1n); want.push(/^\s*[-+]?\d+\s*$/.test(t) ? (fits(v) ? String(v) : `! "${t}" does not fit into a number`) : `! "${t}" is not a whole number`, String(clamp(v)), String(wrap(v))); }
  for (const d of decimals) { const v = BigInt(Math.trunc(Number(d))); want.push(String(fits(v) ? v : 77n), String(clamp(v))); }
  want.push('77', '1223372036854775807', '8000000000000000000', '6', '10', '0', '6', '-9223372036854775808', '2', '2.25', '9223372036854775807', '3.5', '-1', '21000000001', '-1', '1500000000', String(wrap(14695981039346656037n * 1099511628211n)), '-9223372036854775807', 'BadNumber: 1 / 0 has no answer', 'BadNumber(why: mine)');
  want.forEach((w, i) => check(`others ${i}`, got[i], w)); check('nothing more', got.length, want.length);
  if (process.argv.includes("--show")) console.log(got.join("\n"));
};
// 4. texts to decimals: what `say` prints reads back as the same decimal, so the same text is the same number
const decimalsOf = async (count, seed) => {
  const texts = numberTexts(count, seed), file = join(dir, `texts${seed}.txt`).replaceAll('\\', '/'); writeFileSync(file, texts.join('\n'));
  const got = await run(`#!sdev v2\nfor each t in split(read_file("${file}"), "\\n")\n  say num(t)\nend\n`);
  check('every text was read', got.length, count);
  texts.forEach((t, i) => check(`num("${t.length > 60 ? `${t.slice(0, 60)}…` : t}")`, got[i], String(numOf(t))));
};
const from = process.argv.includes('--seed') ? Number(process.argv[process.argv.indexOf('--seed') + 1]) : 2;
try { await Promise.all([tables(), formulas(300), formulas(300), others(), decimalsOf(20000, from)]); } catch (e) { failed++; console.log(`✗ the test itself: ${e.stack}`); }
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`exact numbers${native ? ' (native)' : machine ? ' (sdev-vm)' : ''}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
