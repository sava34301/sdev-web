// Low-level parity gate: every version of SDEV has the same low-level
// features — memory, bits, interrupts and the timer, tasks, atomics and locks,
// arenas and pools, C stand-ins and float intrinsics — and gives the same
// answers. The versions differ in how they are written, not in what they do.
//   node scripts/run-ts.mjs scripts/test-lowlevel-parity.ts
// - SDEV v2 on the self-hosted compiler + seed VM (scripts/test-lowlevel.sdev,
//   over lang/stdlib/v2/{hw,irq,tasks,atomic,alloc,ffi}.sdev)
// - the sdev:ai form (scripts/test-lowlevel-ai.sdev) on the browser runtime
// - a personal dialect that renames the hardware words (canonicalized to v2)
// - classic sdev on the browser runtime and the Python runtime
//   (scripts/test-lowlevel-classic.sdev, src/lang/builtins/lowlevel.ts and
//   public/sdev-interpreter.py's _register_lowlevel)
// - the classic suite translated to v2 the way `sdev native` does it
//   (src/lang/tools/classic-to-v2.ts) on the seed VM and as an x86-64 binary
// - classic shapes (src/lang/core/shapes.ts, desugar_classic_shapes in Python)
//   lay memory out exactly like v2 shapes
// - the same failures stop each runtime with the same message, in every way
//   of writing (classic, v2, !#ai, a dialect)
// - every low-level function exists on every surface: the IDE's docs, the
//   classic and Python runtimes, the v2 suite, the classic and !#ai suites,
//   the bare-metal suites, the dialect catalog, the API registry and the
//   VS Code grammar — and a dialect that renames every one of them still
//   runs the whole suite
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execute, executeAsync } from '../src/lang/index';
import { sdevToAi } from '../src/lang/agent/index';
import { emptyDialect, validateDialect } from '../src/lang/dialect/spec';
import { canonicalize, dialectize } from '../src/lang/dialect/canonicalize';
import { serializeDialectToSdev, parseDialectFromSdev } from '../src/lang/dialect/sdev-format';
import { LOWLEVEL_BUILTIN_NAMES } from '../src/lang/builtins/lowlevel';
import { classicToV2 } from '../src/lang/tools/classic-to-v2';
import { SDEV_BUILTINS } from '../src/lang/registry/builtin-docs';
import { CATALOG } from '../src/lang/dialect/catalog';
import { API_REGISTRY } from '../src/lang/registry/api-registry';

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name}${detail ? `\n${detail}` : ''}`); }
};
const lines = (s: string) => s.split('\n').map((l) => l.trimEnd()).filter((l) => l.length > 0).join('\n');
const run = (cmd: string, args: string[]) => {
  try { return execFileSync(cmd, args, { encoding: 'utf8', timeout: 300_000, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    return String(err.stdout ?? '') + String(err.stderr ?? '') + String(e);
  }
};
const classic = (source: string) => {
  const r = execute(source, {} as never);
  return (r.success ? '' : `ERROR ${r.error}\n`) + (r.output ?? []).join('\n');
};
const pythonBin = (() => {
  for (const bin of ['python', 'python3']) {
    try {
      const v = execFileSync(bin, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      if (/^Python\s+\d/i.test(v)) return bin;
    } catch { /* try next */ }
  }
  return 'python';
})();

const v2 = lines(run('node', ['bin/sdevhost.mjs', 'scripts/test-lowlevel.sdev']));
check('v2 suite runs to the end', v2.endsWith('done'), v2.slice(-300));
const ts = lines(classic(readFileSync('scripts/test-lowlevel-classic.sdev', 'utf8')));
check('classic (browser runtime) = v2', ts === v2, diff(v2, ts));
const py = lines(run(pythonBin, ['public/sdev-interpreter.py', 'scripts/test-lowlevel-classic.sdev']));
check('classic (Python runtime) = v2', py === v2, diff(v2, py));

// The sdev:ai form (scripts/test-lowlevel-ai.sdev), translated by
// lang/agent/ai-dialect.sdev — and that translator's way back from classic.
{
  const aiSrc = readFileSync('scripts/test-lowlevel-ai.sdev', 'utf8');
  const r = await executeAsync(aiSrc, {} as never);
  const ai = lines((r.success ? '' : `ERROR ${r.error}\n`) + (r.output ?? []).join('\n'));
  check('!#ai (browser runtime) = v2', ai === v2, diff(v2, ai));
  const back = sdevToAi(readFileSync('scripts/test-lowlevel-classic.sdev', 'utf8'));
  const body = (t: string) => t.split('\n').filter((l) => l.trim() && !l.trim().startsWith('//')).join('\n');
  check('classic → !#ai gives the !#ai suite', body(back) === body(aiSrc));
}

// A personal dialect (a .sdev dialect file) can rename the hardware words like
// any others: the suite written in it canonicalizes back to v2 and runs the same.
{
  const spec = emptyDialect({ name: 'Metal', slug: 'metal' });
  Object.assign(spec.names, {
    shape: 'layout', at: 'located', size_of: 'bytes_of', say: 'show', end: 'done',
    peek32: 'read32', poke32: 'write32', task_spawn: 'spawn', on_interrupt: 'when_interrupted', ram_take: 'grab',
  });
  const dialect = parseDialectFromSdev(serializeDialectToSdev(spec));
  check('the dialect file is valid', validateDialect(dialect).filter((i) => i.level === 'error').length === 0);
  const written = dialectize(readFileSync('scripts/test-lowlevel.sdev', 'utf8'), dialect);
  check('the suite reads in the dialect', /^layout Packet$/m.test(written) && /located grab\(/.test(written) && written.includes('read32(') && written.includes('to when_interrupted with id'));
  const dir = mkdtempSync(join(tmpdir(), 'lowlevel-dialect-'));
  try {
    const file = join(dir, 'metal.sdev');
    writeFileSync(file, '#!sdev v2\n' + canonicalize(written, dialect).source);
    const out = lines(run('node', ['bin/sdevhost.mjs', file]));
    check('dialect → v2 (seed VM) = v2', out === v2, diff(v2, out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// `sdev native` compiles classic files through v1_to_v2_program: the
// translated suite must print the same on the seed VM and as an x86-64 binary.
{
  const dir = mkdtempSync(join(tmpdir(), 'lowlevel-v2-'));
  try {
    const v2file = join(dir, 'classic.v2.sdev');
    writeFileSync(v2file, '#!sdev v2\n' + classicToV2(readFileSync('scripts/test-lowlevel-classic.sdev', 'utf8')));
    const translated = lines(run('node', ['bin/sdevhost.mjs', v2file]));
    check('classic translated to v2 (seed VM) = v2', translated === v2, diff(v2, translated));
    let hasBinutils = false;
    try { execFileSync('as', ['--version'], { stdio: 'ignore' }); hasBinutils = true; } catch { /* none */ }
    if (hasBinutils) {
      const exe = join(dir, 'classic');
      run('node', ['scripts/sdev-native.mjs', v2file, '-o', exe]);
      // The x86-64 backend prints floats with at most 6 fraction digits (for
      // v2 files too; the bare-metal targets print them exactly), so lines
      // that are numbers are compared to four decimal places.
      const nat = existsSync(exe) ? lines(run(exe, [])) : '(no binary)';
      const fuzz = (t: string) => t.split('\n').map((l) => (/^-?\d+(\.\d+)?$/.test(l) ? Number(l).toFixed(4) : l)).join('\n');
      check('classic translated to v2 (x86-64 binary) = v2', fuzz(nat) === fuzz(v2), diff(fuzz(v2), fuzz(nat)));
    } else {
      console.log('skip x86-64 build (no assembler on this machine)');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The VS Code grammar names words with patterns (`\\b(peek|poke)(8|16|32|64)\\b`), so a
// word is known when one of its `match` patterns matches the whole word.
function grammarKnows(word: string): boolean {
  const patterns: RegExp[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'match' || k === 'begin') && typeof v === 'string') {
        try { patterns.push(new RegExp(v, 'g')); } catch { /* an Oniguruma-only pattern */ }
      } else walk(v);
    }
  };
  walk(JSON.parse(readFileSync('extension/syntaxes/sdev.tmLanguage.json', 'utf8')));
  const line = `x ${word}(1)`;
  return patterns.some((re) => [...line.matchAll(re)].some((m) => m.index === 2 && m[0].replace(/\s*\($/, '') === word));
}

// Every low-level function on every surface. Where a name is missing, the
// versions (or the tools around them) would differ in what they can do.
{
  const names = SDEV_BUILTINS.filter((b) => b.category === 'lowlevel').map((b) => b.name);
  const uses = (text: string) => (n: string) => new RegExp(`(^|[^A-Za-z0-9_])${n}([^A-Za-z0-9_]|$)`, 'm').test(text);
  const classicNames = new Set<string>(LOWLEVEL_BUILTIN_NAMES);
  const catalog = new Set(CATALOG.filter((c) => c.group === 'hardware').map((c) => c.word));
  const registry = new Set(API_REGISTRY.filter((a) => a.module === 'lowlevel').map((a) => a.name));
  const surfaces: [string, (n: string) => boolean][] = [
    // size_of is shape syntax and on_interrupt is written by the program, in every version.
    ['classic and Python runtimes', (n) => classicNames.has(n) || n === 'size_of' || n === 'on_interrupt'],
    ['the v2 suite', uses(readFileSync('scripts/test-lowlevel.sdev', 'utf8'))],
    ['the classic suite', uses(readFileSync('scripts/test-lowlevel-classic.sdev', 'utf8'))],
    ['the !#ai suite', uses(readFileSync('scripts/test-lowlevel-ai.sdev', 'utf8'))],
    // c_mock stands in for C where there is none; bare metal links the real C.
    ['the bare-metal suites', (n) => n === 'c_mock' || uses(readFileSync('scripts/test-native-baremetal.mjs', 'utf8'))(n)],
    ['the dialect catalog', (n) => catalog.has(n)],
    ['the API registry', (n) => registry.has(n)],
    ['the VS Code grammar', grammarKnows],
  ];
  for (const [where, has] of surfaces) {
    const missing = names.filter((n) => !has(n));
    check(`all ${names.length} low-level functions are in ${where}`, missing.length === 0, `  missing: ${missing.join(' ')}`);
  }
  const extra = [...catalog].filter((w) => !names.includes(w) && w !== 'shape' && w !== 'at');
  check('the catalog has no low-level word the docs lack', extra.length === 0, `  extra: ${extra.join(' ')}`);
}

// A dialect that renames every hardware word (and say/set/end) still runs the
// whole v2 suite, and its text holds none of the canonical words.
const metalAll = (() => {
  const spec = emptyDialect({ name: 'Metal All', slug: 'metal-all' });
  const words = CATALOG.filter((c) => c.group === 'hardware').map((c) => c.word);
  const names: Record<string, string> = { say: 'show', set: 'put', end: 'done' };
  for (const w of words) names[w] = w === 'shape' ? 'layout' : w === 'at' ? 'located' : `m_${w}`;
  Object.assign(spec.names, names);
  return { dialect: parseDialectFromSdev(serializeDialectToSdev(spec)), words };
})();
{
  const { dialect, words } = metalAll;
  check('the every-word dialect is valid', validateDialect(dialect).filter((i) => i.level === 'error').length === 0,
    JSON.stringify(validateDialect(dialect).filter((i) => i.level === 'error')).slice(0, 400));
  const original = readFileSync('scripts/test-lowlevel.sdev', 'utf8');
  const written = dialectize(original, dialect);
  // Library paths are text, so `use "lang/stdlib/v2/hw.sdev"` keeps its words.
  const code = written.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/#.*$/gm, '');
  const left = words.filter((w) => w !== 'at' && new RegExp(`(^|[^A-Za-z0-9_])${w}\\(`, 'm').test(code));
  check('the every-word dialect renames every word the suite uses', left.length === 0, `  still canonical: ${left.join(' ')}`);
  const back = canonicalize(written, dialect).source;
  const dir = mkdtempSync(join(tmpdir(), 'lowlevel-dialect-all-'));
  try {
    const file = join(dir, 'metal-all.sdev');
    writeFileSync(file, '#!sdev v2\n' + back);
    const out = lines(run('node', ['bin/sdevhost.mjs', file]));
    check('every-word dialect → v2 (seed VM) = v2', out === v2, diff(v2, out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Known difference, reported rather than hidden: the seed VM (v2 in the IDE
// and `sdev run`) keeps integers in 32-bit cells, while classic and Python go
// to 2^53 and bare metal and x86-64 use 64-bit words. When the seed VM grows
// 64-bit integers this prints "now agrees" and the case belongs in the suites.
{
  const dir = mkdtempSync(join(tmpdir(), 'lowlevel-wide-'));
  try {
    const v2file = join(dir, 'wide.sdev');
    writeFileSync(v2file, '#!sdev v2\nuse "lang/stdlib/v2/hw.sdev"\nset b to ram_take(16)\nset _ to poke64(b, 0x1_0000_0002)\nsay peek64(b)\nsay bit_shl(1, 40)\n');
    const wide = 'forge b be ram_take(16)\npoke64(b, 0x1_0000_0002)\nspeak(peek64(b))\nspeak(bit_shl(1, 40))\n';
    const seed = lines(run('node', ['bin/sdevhost.mjs', v2file]));
    const cl = lines(classic(wide));
    check('classic: integers wider than 32 bits', cl === '4294967298\n1099511627776', cl);
    console.log(seed === cl ? 'note the seed VM now agrees on integers wider than 32 bits: move this case into the suites'
      : `known the seed VM keeps 32-bit integers: v2 printed ${JSON.stringify(seed)} where classic printed ${JSON.stringify(cl)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The Python runtime registers exactly the same names.
const pyNames = run(pythonBin, ['-c', 'import importlib.util,sys\nspec=importlib.util.spec_from_file_location("i","public/sdev-interpreter.py")\nm=importlib.util.module_from_spec(spec)\nsys.modules["i"]=m\nsys.argv=["x"]\nspec.loader.exec_module(m)\nprint(",".join(m.LOWLEVEL_BUILTIN_NAMES))']).trim().split('\n').pop() ?? '';
check('Python registers the same names', pyNames === LOWLEVEL_BUILTIN_NAMES.join(','), pyNames.slice(0, 300));

// Failures: the message after the runtime's own prefix must match.
const dir = mkdtempSync(join(tmpdir(), 'lowlevel-'));
try {
  const failures: [string, string, string, string][] = [
    ['sleeping forever', 'use "lang/stdlib/v2/irq.sdev"\nto on_interrupt with id\n  return 0\nend\nset _ to wait_for_interrupt()\n',
      'conjure on_interrupt(id) ::\n  yield 0\n;;\nwait_for_interrupt()\n',
      'wait_for_interrupt(): nothing can interrupt (no timer running with irq_enable(timer_irq())), so the core would sleep forever'],
    ['a disabled timer', 'use "lang/stdlib/v2/irq.sdev"\nto on_interrupt with id\n  return 0\nend\nset _ to irq_enable(timer_irq())\nset _ to timer_start(10)\nset _ to irq_disable(timer_irq())\nset _ to interrupts_on()\nset _ to wait_for_interrupt()\n',
      'conjure on_interrupt(id) ::\n  yield 0\n;;\nirq_enable(timer_irq())\ntimer_start(10)\nirq_disable(timer_irq())\ninterrupts_on()\nwait_for_interrupt()\n',
      'wait_for_interrupt(): nothing can interrupt (no timer running with irq_enable(timer_irq())), so the core would sleep forever'],
    ['a held lock', 'use "lang/stdlib/v2/atomic.sdev"\nset l to ram_take(8)\nset _ to lock_acquire(l)\nset _ to lock_acquire(l)\n',
      'forge l be ram_take(8)\nlock_acquire(l)\nlock_acquire(l)\n',
      'lock_acquire(268435456): the lock is already held and nothing else can run to release it'],
    ['an unknown C function', 'use "lang/stdlib/v2/ffi.sdev"\nset f to c_fn("puts")\n', 'forge f be c_fn("puts")\n',
      'c_fn: there is no C function puts on this runtime; register an SDEV stand-in first with c_mock'],
    ['a missing shape field', 'shape P\n  x u8\nend\nset p to P at ram_take(8)\nsay p.y\n',
      'shape P ::\n  x u8\n;;\nforge p be P at ram_take(8)\nspeak(p.y)\n', 'shape P has no field y'],
    ['a name used two ways', 'shape P\n  x u8\nend\nset p to P at ram_take(8)\nset p to 3\n',
      'shape P ::\n  x u8\n;;\nforge p be P at ram_take(8)\np be 3\n',
      'p is set both as a P view and as a plain value; use another name'],
    ['a field without a type', 'shape P\n  x\nend\n', 'shape P ::\n  x\n;;\n',
      'shape P: x needs a type (u8 u16 u32 u64 i8 i16 i32 i64 or an earlier shape), got nothing'],
  ];
  for (const [name, v2src, classicSrc, message] of failures) {
    const v2file = join(dir, 'v2.sdev'), cfile = join(dir, 'classic.sdev');
    writeFileSync(v2file, v2src);
    writeFileSync(cfile, classicSrc);
    check(`v2 stops on ${name}`, run('node', ['bin/sdevhost.mjs', v2file]).includes(message));
    check(`classic (browser) stops on ${name}`, classic(classicSrc).includes(message), classic(classicSrc));
    check(`classic (Python) stops on ${name}`, run(pythonBin, ['public/sdev-interpreter.py', cfile]).includes(message));
    const ai = await executeAsync(sdevToAi(classicSrc), {} as never);
    const aiOut = (ai.success ? '' : `ERROR ${ai.error}\n`) + (ai.output ?? []).join('\n');
    check(`!#ai stops on ${name}`, aiOut.includes(message), aiOut.slice(0, 300));
    const mine = join(dir, 'mine.sdev');
    writeFileSync(mine, '#!sdev v2\n' + canonicalize(dialectize(v2src, metalAll.dialect), metalAll.dialect).source);
    const mineOut = run('node', ['bin/sdevhost.mjs', mine]);
    check(`a dialect stops on ${name}`, mineOut.includes(message), mineOut.slice(0, 300));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

function diff(a: string, b: string): string {
  const x = a.split('\n'), y = b.split('\n');
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] !== y[i]) return `first difference at line ${i + 1}: v2 ${JSON.stringify(x[i])} vs ${JSON.stringify(y[i])}`;
  }
  return '';
}

console.log(`\nlowlevel parity: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
