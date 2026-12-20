// Low-level parity gate: every version of SDEV has the same low-level
// features — memory, bits, interrupts and the timer, tasks, atomics and locks,
// arenas and pools, C stand-ins and float intrinsics — and gives the same
// answers. The versions differ in how they are written, not in what they do.
//   node scripts/run-ts.mjs scripts/test-lowlevel-parity.ts
// - SDEV v2 on the self-hosted compiler + seed VM (scripts/test-lowlevel.sdev,
//   over lang/stdlib/v2/{hw,irq,tasks,atomic,alloc,ffi}.sdev)
// - classic sdev on the browser runtime and the Python runtime
//   (scripts/test-lowlevel-classic.sdev, src/lang/builtins/lowlevel.ts and
//   public/sdev-interpreter.py's _register_lowlevel)
// - classic shapes (src/lang/core/shapes.ts, desugar_classic_shapes in Python)
//   lay memory out exactly like v2 shapes
// - the same failures stop each runtime with the same message
// - the native x86-64 binary (codegen-x64.mjs + runtime.s, over the same v2
//   libraries) prints exactly what the seed VM prints, every line, floats
//   included (runtime-float.sdev prints and computes them as the seed does)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execute } from '../src/lang/index';
import { LOWLEVEL_BUILTIN_NAMES } from '../src/lang/builtins/lowlevel';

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

// Native x86-64: needs binutils (as, ld), like scripts/test-native.mjs.
const hasBinutils = ['as', 'ld'].every((t) => {
  try { execFileSync('which', [t], { stdio: 'ignore' }); return true; } catch { return false; }
});
if (hasBinutils) {
  const nativeDir = mkdtempSync(join(tmpdir(), 'lowlevel-x64-'));
  try {
    const bin = join(nativeDir, 'lowlevel');
    const built = run('node', ['scripts/sdev-native.mjs', 'scripts/test-lowlevel.sdev', '-o', bin]);
    const x64 = built.includes('Linux static ELF') ? lines(run(bin, [])) : built;
    check('native x86-64 = v2, every line', x64 === v2, diff(v2, x64));
  } finally {
    rmSync(nativeDir, { recursive: true, force: true });
  }
} else {
  console.log('skip native x86-64 = v2 (as/ld not on PATH)');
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
