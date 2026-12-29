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
import { aiToSdev, isAiDialect } from '../src/lang/agent/sdev-engine';
import { readFileSync } from 'node:fs';
import { SNIPPETS } from '../src/ide/starterFiles';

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
  'recorded serial sessions (.sdevrec)': `forge rec be "# sdevrec 1\\n# board uno · 9600 baud\\n0\\ttemp 21.5\\n1003\\ttemp 21.75\\n2010\\tno number\\n3000\\t-4 C\\n"
speak(rec_values(rec))
speak(rec_times(rec))
speak(len(rec_values("")))`,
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

// sdev:ai (`!#ai`) files: Python runs the raw file through its embedded copy of
// lang/agent/ai-dialect.sdev; the browser translates with aiToSdev first.
const AI_PROGRAMS: Record<string, string> = {
  '!#ai sample: todo board': readFileSync('public/samples/todo.ai.sdev', 'utf8'),
  '!#ai sample: OCE gravity': readFileSync('examples/oce/gravity-ai.sdev', 'utf8'),
  '!#ai IDE snippet': SNIPPETS['ai-compact'],
  '!#ai reference: complete example': `!#ai
k MAX = 3
v total = 0
f add(a, b) {
  r a + b
}
each n in [1, 2, 3] {
  total = add(total, n)
}
? total > MAX {
  p("big: " + total)
} : {
  p("small")
}
`,
  '!#ai reference: error handling': `!#ai
f divide(a, b) {
  ? b == 0 {
    throw "cannot divide by zero"
  }
  r a / b
}
try {
  p(divide(10, 0))
} catch e {
  p("caught: " + e)
} finally {
  p("done")
}
`,
  '!#ai else-if, while, brk/next, operators, quoted text': `// a comment before the header
!#ai
f grade(n) {
  ? n > 2 {
    r "high"
  } :? n > 1 {
    r "mid"
  } : {
    r "low"
  }
}
v i = 0
w true {
  i += 1
  ? i == 2 && !(i > 5) {
    next
  }
  ? i > 3 || i == 99 {
    brk
  }
  p(grade(i))
}
v xs = []
each n in [1, 2, 3] {
  ? n != 2 {
    xs = xs + [n * 10]
  }
}
p(xs)
p(null == null)
p("a == b && c")
`,
  '!#ai classes': `!#ai
c Animal {
  f init(self, name) {
    self.name = name
  }
  f speak(self) {
    r self.name + " makes a sound"
  }
}
c Dog : Animal {
  f speak(self) {
    r self.name + " barks"
  }
}
v d = Dog("Rex")
p(d.speak())
p(Animal("Cat").speak())
`,
  '!#ai webgpu & ffi parity': `!#ai
p(wgpu_init())
v a = { data: [1, 2, 3, 4], shape: [2, 2] }
v b = { data: [5, 6, 7, 8], shape: [2, 2] }
v gb = wgpu_upload(b)
v b2 = wgpu_download(gb)
wgpu_free(gb)
v c = wgpu_matmul(a, b2)
p(c.data)
p(wgpu_relu({ data: [-3, 0, 5], shape: [3] }).data)
v buf = ffi_buf(16)
ffi_write_ptr(buf, 0, 4294967301)
p(ffi_read_ptr(buf, 0))
p(ffi_free(buf))
`,
};
for (const [name, source] of Object.entries(AI_PROGRAMS)) {
  if (!isAiDialect(source)) throw new Error(`${name} is not an !#ai file`);
  PROGRAMS[name] = source;
}
const browserSource = (source: string) => (isAiDialect(source) ? aiToSdev(source) : source);

// The Python file carries its own copy of the translator: it must be current.
const embedded = spawnSync(process.execPath, ['scripts/embed-ai-dialect.mjs', '--check'], { encoding: 'utf8' });
if (embedded.status !== 0) {
  console.error(embedded.stderr.trim());
  process.exit(1);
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
  const ts = execute(browserSource(source), { agent: false });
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
