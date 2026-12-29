import assert from 'node:assert/strict';
import { Lexer } from '../src/lang/core/lexer';
import { Parser } from '../src/lang/core/parser';
import { Compiler } from '../src/lang/runtime/compiler';
import { VM } from '../src/lang/runtime/vm';
import { SdevError } from '../src/lang/core/errors';
import { execute } from '../src/lang';
import { OpCode, type Chunk } from '../src/lang/runtime/bytecode';

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL ${name}: ${(e as Error).message}`);
  }
}

function runVmSource(source: string): string[] {
  const out: string[] = [];
  const tokens = new Lexer(source).tokenize();
  const ast = new Parser(tokens).parse();
  const chunk = new Compiler().compile(ast);
  new VM((line) => out.push(line)).run(chunk);
  return out;
}

console.log('=== SDEV Bytecode VM Test Suite ===');

check('VM executes function call and returns value via ReturnException', () => {
  const out = runVmSource(`
conjure doubleAndAdd(x, y) ::
  yield x * 2 + y
;;
speak(doubleAndAdd(20, 2))
speak("after_call")
`);
  assert.deepEqual(out, ['42', 'after_call']);
});

check('VM restores stack and frames across nested function returns', () => {
  const out = runVmSource(`
conjure addTen(n) ::
  yield n + 10
;;
conjure combine(a, b) ::
  forge x be addTen(a)
  forge y be addTen(b)
  yield x * y
;;
speak(combine(2, 5))
`);
  assert.deepEqual(out, ['180']);
});

check('VM propagates SdevError on invalid opcode and remains reusable', () => {
  const vm = new VM(() => {});
  const badChunk: Chunk = {
    version: 1,
    entry: {
      name: '<main>',
      params: [],
      code: [{ op: 9999 as OpCode, line: 1 }],
      functions: [],
    },
  };
  assert.throws(() => vm.run(badChunk), SdevError);

  const goodTokens = new Lexer('speak("recovered")').tokenize();
  const goodChunk = new Compiler().compile(new Parser(goodTokens).parse());
  const out: string[] = [];
  const vm2 = new VM((line) => out.push(line));
  vm2.run(goodChunk);
  assert.deepEqual(out, ['recovered']);
});

// attempt / rescue / otherwise / ensure and hurl, with yield / yeet / skip out
// of any of them: no error handler may be left behind. The interpreter must
// print the same.
const ATTEMPT_CASES: { name: string; src: string; out: string[] }[] = [
  {
    name: 'yield out of nested attempt',
    src: `
conjure pick(n) ::
  attempt ::
    attempt ::
      yield n * 2
    ;; rescue a ::
      speak("stale a")
    ;;
  ;; rescue b ::
    speak("stale b")
  ;;
  yield 0
;;
attempt ::
  speak(pick(21))
  panic("after")
;; rescue e ::
  speak("outer")
;;
speak("done")`,
    out: ['42', 'outer', 'done'],
  },
  {
    name: 'yield from rescue, and a yielded value that fails',
    src: `
conjure boom() ::
  panic("boom")
  yield 1
;;
conjure caught() ::
  attempt ::
    yield boom()
  ;; rescue e ::
    yield 7
  ;;
  yield 0
;;
attempt ::
  speak(caught())
  speak(caught() + caught())
  panic("after")
;; rescue e ::
  speak("outer")
;;`,
    out: ['7', '14', 'outer'],
  },
  {
    name: 'skip and yeet out of nested attempt in both loops',
    src: `
attempt ::
  forge i be 0
  cycle i < 9 ::
    i be i + 1
    attempt ::
      ponder i equals 2 :: skip ;;
      ponder i equals 4 :: yeet ;;
      speak(i)
    ;; rescue e ::
      speak("stale")
    ;;
  ;;
  panic("after")
;; rescue e ::
  speak("outer while")
;;
attempt ::
  iterate x through [1, 2, 3, 4, 5] ::
    attempt ::
      attempt ::
        ponder x equals 2 :: skip ;;
        ponder x equals 4 :: yeet ;;
        speak(x * 10)
      ;; rescue a ::
        speak("stale a")
      ;;
    ;; rescue b ::
      speak("stale b")
    ;;
  ;;
  panic("after")
;; rescue e ::
  speak("outer each")
;;`,
    out: ['1', '3', 'outer while', '10', '30', 'outer each'],
  },
  {
    name: 'skip and yeet out of rescue, loop inside attempt',
    src: `
conjure scan(xs) ::
  attempt ::
    iterate x through xs ::
      attempt ::
        panic("each")
      ;; rescue e ::
        ponder x equals 1 :: skip ;;
        ponder x equals 3 :: yeet ;;
        speak(x)
      ;;
    ;;
    panic("still caught")
  ;; rescue e ::
    yield "caught"
  ;;
  yield "missed"
;;
speak(scan([1, 2, 3, 4]))`,
    out: ['2', 'caught'],
  },
  {
    name: 'names stay in their block after an early exit',
    src: `
forge x be 1
iterate i through [1, 2] ::
  attempt ::
    forge x be 50
    ponder i equals 1 :: skip ;;
    panic("p")
  ;; rescue e ::
    forge x be 60
    skip
  ;;
;;
speak(x)
conjure make_adder(n) ::
  attempt ::
    forge step be n
    yield (v) -> v + step
  ;; rescue e ::
    yield void
  ;;
;;
speak(make_adder(3)(4))`,
    out: ['1', '7'],
  },
  {
    name: 'hurl text and named errors, first matching rescue wins',
    src: `
attempt ::
  hurl "plain"
;; rescue e ::
  speak(e)
;;
attempt ::
  hurl ValueError("bad")
;; rescue KeyError as k ::
  speak("key")
;; rescue TypeError, ValueError as v ::
  speak(v.name + ": " + v.message)
;; rescue e ::
  speak("any")
;;
attempt ::
  hurl KeyError("k")
;; rescue ValueError as v ::
  speak("value")
;; rescue e ::
  speak("any " + e)
;;`,
    out: ['plain', 'ValueError: bad', 'any k'],
  },
  {
    name: 'rescue by essence, inherited too',
    src: `
essence Oops ::
  conjure init(self, code) ::
    self.code be code
  ;;
;;
essence Worse extends Oops ::
  conjure twice(self) ::
    yield self.code * 2
  ;;
;;
attempt ::
  hurl Worse(4)
;; rescue ValueError as v ::
  speak("value")
;; rescue Oops as o ::
  speak(o.twice())
;;
attempt ::
  hurl Oops(3)
;; rescue Worse as w ::
  speak("worse")
;; rescue Oops as o ::
  speak(o.code)
;;`,
    out: ['8', '3'],
  },
  {
    name: 'an error no rescue takes goes to the outer attempt',
    src: `
attempt ::
  attempt ::
    hurl ValueError("inner")
  ;; rescue KeyError as k ::
    speak("key")
  ;; ensure ::
    speak("cleanup")
  ;;
  speak("unreached")
;; rescue ValueError as v ::
  speak("outer " + v)
;;`,
    out: ['cleanup', 'outer inner'],
  },
  {
    name: 'failures of the language have names',
    src: `
attempt ::
  speak(1 / 0)
;; rescue ZeroDivisionError as z ::
  speak(z.message)
;;
attempt ::
  insist nope, "must hold"
;; rescue AssertionError as a ::
  speak(a.message)
;;
attempt ::
  hurl
;; rescue e ::
  speak(e)
;;`,
    out: ['division by zero', 'must hold', 're-raise outside of a rescue block'],
  },
  {
    name: 'otherwise runs only without an error, ensure always',
    src: `
conjure run(fail) ::
  attempt ::
    ponder fail :: hurl "x" ;;
    speak("body")
  ;; rescue e ::
    speak("rescue " + e)
  ;; otherwise ::
    speak("otherwise")
  ;; ensure ::
    speak("ensure")
  ;;
;;
run(nope)
run(yep)`,
    out: ['body', 'otherwise', 'ensure', 'rescue x', 'ensure'],
  },
  {
    name: 'ensure runs on every early exit, inner first',
    src: `
conjure pick(n) ::
  attempt ::
    attempt ::
      ponder n equals 1 :: yield "one" ;;
      hurl "two"
    ;; rescue e ::
      yield e
    ;; ensure ::
      speak("inner")
    ;;
  ;; ensure ::
    speak("outer")
  ;;
;;
speak(pick(1))
speak(pick(2))
iterate x through [1, 2, 3, 4] ::
  attempt ::
    ponder x equals 2 :: skip ;;
    ponder x equals 3 :: yeet ;;
    speak(x)
  ;; ensure ::
    speak("e" + x)
  ;;
;;`,
    out: ['inner', 'outer', 'one', 'inner', 'outer', 'two', '1', 'e1', 'e2', 'e3'],
  },
  {
    name: 'an exit or error inside ensure replaces the pending one',
    src: `
conjure swap() ::
  attempt ::
    yield 1
  ;; ensure ::
    yield 2
  ;;
;;
speak(swap())
iterate x through [1, 2] ::
  attempt ::
    hurl "dropped"
  ;; ensure ::
    skip
  ;;
;;
attempt ::
  attempt ::
    hurl "first"
  ;; ensure ::
    hurl "second"
  ;;
;; rescue e ::
  speak(e)
;;
conjure keep() ::
  attempt ::
    yield "kept"
  ;; ensure ::
    iterate x through [1, 2] ::
      attempt ::
        yield "discarded"
      ;; ensure ::
        skip
      ;;
    ;;
  ;;
;;
speak(keep())`,
    out: ['2', 'second', 'kept'],
  },
];
for (const c of ATTEMPT_CASES) {
  check(`attempt: ${c.name}`, () => {
    assert.deepEqual(runVmSource(c.src), c.out);
    const interpreted = execute(c.src);
    assert.equal(interpreted.success, true, interpreted.error ?? '');
    assert.deepEqual(interpreted.output, c.out);
  });
}

console.log(`\nVM Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
