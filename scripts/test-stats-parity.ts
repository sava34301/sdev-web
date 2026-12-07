// Statistics parity gate: the R-style data-science library must print the same
// text in the browser runtime (src/lang/builtins/stats.ts) and the Python
// runtime (public/sdev-interpreter.py).
//   node scripts/run-ts.mjs scripts/test-stats-parity.ts
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { execute } from '../src/lang/index';
import { STATS_BUILTIN_NAMES } from '../src/lang/builtins/stats';
import { lintSdevSource } from '../src/lang/tools/linter';

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name}${detail ? `\n${detail}` : ''}`); }
};
const lines = (s: string) => s.replace(/\r/g, '').split('\n').map((l) => l.trimEnd()).filter((l) => l.length > 0).join('\n');

const pythonBin = (() => {
  for (const bin of ['python', 'python3']) {
    try {
      const v = execFileSync(bin, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      if (/^Python\s+\d/i.test(v)) return bin;
    } catch { /* try next */ }
  }
  return 'python';
})();
const python = (path: string) => {
  try {
    return execFileSync(pythonBin, ['public/sdev-interpreter.py', path], { encoding: 'utf8', timeout: 300_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  } catch (e) {
    return String((e as { stdout?: string }).stdout ?? '') + String(e);
  }
};

const suite = 'scripts/test-stats.sdev';
const src = readFileSync(suite, 'utf8');
const r = execute(src, { agent: false });
const ts = lines((r.success ? '' : `ERROR ${r.error}\n`) + r.output.join('\n'));
const total = (ts.match(/^(ok|FAIL) /gm) ?? []).length;
check(`browser runtime passes all ${total} checks`, r.success && ts.endsWith(`stats: ${total} passed, 0 failed`), ts.slice(-400));
const py = lines(python(suite));
check('Python runtime prints exactly the same text', py === ts, (() => {
  const a = ts.split('\n'), b = py.split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `first difference at line ${i + 1}:\n  browser: ${a[i]}\n  python:  ${b[i]}`;
  return '';
})());

// Every function exists in both runtimes.
const pyNames = execFileSync(pythonBin, ['-c', [
  'import importlib.util, sys',
  "spec = importlib.util.spec_from_file_location('sdev_interp', 'public/sdev-interpreter.py')",
  'm = importlib.util.module_from_spec(spec); sys.modules["sdev_interp"] = m; spec.loader.exec_module(m)',
  "it = m.Interpreter(lambda s: None)",
  "print(' '.join(sorted(n for n in m.STATS_BUILTIN_NAMES)))",
].join('\n')], { encoding: 'utf8' }).trim().split(/\s+/);
const missing = STATS_BUILTIN_NAMES.filter((n) => pyNames.indexOf(n) < 0);
const extra = pyNames.filter((n) => STATS_BUILTIN_NAMES.indexOf(n) < 0);
check(`all ${STATS_BUILTIN_NAMES.length} functions exist in both runtimes`, missing.length === 0 && extra.length === 0, `missing in Python: ${missing.join(', ')}; only in Python: ${extra.join(', ')}`);

// The IDE linter knows every function (no SDEV006 "unknown function").
const lint = lintSdevSource(src).filter((d) => d.severity === 'error');
check('IDE linter reports no errors in the suite', lint.length === 0, JSON.stringify(lint.slice(0, 3)));

// The example program runs and draws.
const demo = execute(readFileSync('examples/stats/student-heights.sdev', 'utf8'), { agent: false });
check('example program runs', demo.success, demo.error ?? '');
check('example prints a model summary', demo.output.join('\n').includes('Coefficients:'));
check('example Python output matches', lines(python('examples/stats/student-heights.sdev')) === lines(demo.output.join('\n')));

console.log(`\nstats parity: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
