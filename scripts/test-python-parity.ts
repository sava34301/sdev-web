/**
 * Dual-runtime parity: every program here must print exactly the same lines
 * in the TypeScript interpreter (`execute`) and in the Python interpreter
 * (`public/sdev-interpreter.py`). Run: npm run test:python-parity
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execute } from '../src/lang';
import { localizeSource } from '../src/lang/tools/translator';

const CORE = `forge total be 0
conjure add(a, b) :: yield a + b ;;
forge items be [1, 2, 3]
iterate n through items ::
  total be add(total, n)
;;
ponder total > 5 ::
  speak("big " + str(total))
;; otherwise ::
  speak("small")
;;
`;

const PROGRAMS: Record<string, string> = {
  'variables, functions, if/otherwise, for-each': CORE,
  'while loop with skip and yeet': `forge i be 0
cycle i < 10 ::
  i be i + 1
  ponder i equals 3 :: skip ;;
  ponder i equals 6 :: yeet ;;
  speak(i)
;;`,
  'for-each: several names, "each", otherwise': `iterate each k, v through [[1, "a"], [2, "b"]] ::
  speak(str(k) + v)
;;
iterate x through [1, 2] ::
  ponder x equals 9 :: yeet ;;
;; otherwise ::
  speak("no nine")
;;`,
  'membership with through': `speak(2 through [1, 2, 3])
speak(5 through [1, 2, 3])
speak("ell" through "hello")`,
  'within loop': `within c be ["x", "y"] ::
  speak(c)
;;`,
  'core builtins shared with the TS runtime': `forge xs be [3, 1, 2]
speak(len(xs))
speak(len("héllo"))
speak(min(xs))
speak(max(4, 9, 2))
speak(abs(-7))
speak(floor(2.7))
speak(ceil(2.1))
speak(round(2.5))
speak(round(-2.5))
speak(sqrt(16))
speak(pow(2, 10))
speak(int("42abc"))
speak(int(-3.9))
speak(num("3.5") + 1)
speak(num("7"))
speak(range(4))
speak(range(10, 0, -3))
speak(typeof(1))
speak(typeof("a"))
speak(typeof([1]))
speak(typeof({ a: 1 }))
speak(typeof(void))
forge t be { a: 1, b: 2 }
speak(keys(t))
speak(values(t))
speak(first(xs))
speak(last("abc"))
speak(startswith("sdev", "sd"))
speak(endswith("sdev", "x"))
speak(repeat("ab", 3))
speak(chr(65))
speak(ord("A"))
speak(ord("abc", 2))
speak(all(xs, x -> x > 0))
speak(any(xs, x -> x > 2))
speak(upper("sdev"))
speak(str(1 + 2) + "!")`,
};
for (const lang of ['Spanish', 'Bulgarian', 'Hindi', 'Japanese', 'Arabic', 'German']) {
  PROGRAMS[`core program written in ${lang}`] = localizeSource(CORE, lang).translated;
}

const python = ['python3', 'python'].find((bin) => spawnSync(bin, ['--version']).status === 0);
if (!python) {
  console.log('python not found — skipping parity check');
  process.exit(0);
}

const dir = mkdtempSync(join(tmpdir(), 'sdev-parity-'));
let passed = 0;
let failed = 0;
for (const [name, source] of Object.entries(PROGRAMS)) {
  const ts = execute(source, { agent: false });
  const file = join(dir, 'p.sdev');
  writeFileSync(file, source);
  const py = spawnSync(python, ['public/sdev-interpreter.py', file], { encoding: 'utf8', timeout: 20000 });
  const tsOut = ts.success ? ts.output.join('\n') : `ERROR ${ts.error}`;
  const pyOut = py.status === 0 ? py.stdout.trimEnd() : `ERROR ${(py.stdout + py.stderr).trim()}`;
  if (ts.success && tsOut === pyOut) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}\n    ts: ${JSON.stringify(tsOut)}\n    py: ${JSON.stringify(pyOut)}`);
  }
}
rmSync(dir, { recursive: true, force: true });
console.log(`\npython parity: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
