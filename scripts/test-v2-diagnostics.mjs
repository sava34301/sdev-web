// SDEV v2 compiler rules added for the OCE work.
//   node scripts/test-v2-diagnostics.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile as selfCompile } from '../src/lang-bridge/compile-self.mjs';

const dir = mkdtempSync(join(tmpdir(), 'sdev-v2-'));
let pass = 0, fail = 0;
function runSrc(name, src) {
  const f = join(dir, name + '.sdev');
  writeFileSync(f, src);
  try {
    return { code: 0, out: execFileSync('node', ['bin/sdevhost.mjs', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    return { code: e.status ?? 1, out: String(e.stdout ?? ''), err: String(e.stderr ?? '') };
  }
}
function check(name, ok, info) {
  if (ok) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name}`, info ?? ''); }
}

let r = runSrc('concat', 'use "lang/stdlib/v2/list.sdev"\nset xs to [1, 2]\nset xs to xs + [3]\nset ys to [0] + xs\nsay length(ys)\nsay ys[3]\n');
check('list + [items] joins lists', r.out === '4\n3\n', r);
r = runSrc('concat-nolib', 'set xs to [1] + [2]\nsay 1\n');
check('list + without list library is a clear error', r.code !== 0 && /joining lists with \+ needs use/.test(r.err), r);
r = runSrc('kindparam', 'to f with kind\n  return kind * 2\nend\nsay f(4)\nset kind to 3\nsay kind\n');
check('`kind` works as a parameter and variable name', r.out === '8\n3\n', r);
r = runSrc('kindclass', 'kind Dot\n  to show with self\n    return 7\n  end\nend\nset d to new Dot\nsay d.show()\n');
check('`kind Name` still declares a class', r.out === '7\n', r);
r = runSrc('arity', 'to g with a b\n  return a\nend\nsay g(1)\n');
check('wrong argument count is reported', r.code !== 0 && /g: expected 2 args, got 1/.test(r.err), r);
r = runSrc('unknown', 'say zzz(1)\n');
check('unknown function is reported', r.code !== 0 && /unknown function zzz/.test(r.err), r);
r = runSrc('dialect-text', 'say text(42)\nsay text("ahoy")\nsay str("ahoy")\nattempt\n  throw "boom"\nrescue e\n  say "caught " + text(e)\nend\n');
check('dialect text alias converts integers and preserves strings and rescued errors', r.out === '42\nahoy\nahoy\ncaught boom\n', r);
r = runSrc('dialect-len', 'say len("ahoy")\nsay len([4, 5, 6])\n');
check('dialect len alias counts strings and lists', r.out === '4\n3\n', r);
r = runSrc('text-arity', 'say text(1, 2)\n');
check('text alias checks argument count', r.code !== 0 && /text: expected 1 args, got 2/.test(r.err), r);
r = runSrc('andor', 'say 2 and 3\nsay 0 or 5\nsay 0 and 1\nsay 0 or 0\nsay 2 or 0\n');
check('and / or give 0 or 1', r.out === '1\n1\n0\n0\n1\n', r);
r = runSrc('short-circuit', 'to rhs\n  say "right side"\n  return 2\nend\nsay 0 and rhs()\nsay 1 or rhs()\nsay 1 and rhs()\nsay 0 or rhs()\n');
check('and / or evaluate the right side only when needed', r.out === '0\n1\nright side\n1\nright side\n1\n', r);

// Nested `make` closures inside a function must not clobber enclosing local slots
r = runSrc('nested-make', [
  'to outer_fn with x y',
  '  set f to make with a capture x',
  '    set g to make with b capture a',
  '      return a + b + 1',
  '    end',
  '    return x + call g(10)',
  '  end',
  '  return y + call f(5)',
  'end',
  'say outer_fn(100, 2000)',
].join('\n'));
check('nested make closures preserve enclosing local slots', r.out === '2116\n', r);

// Direct self-hosted compiler error channel (without oracle/compile.mjs)
async function selfCompileErr(src) {
  try {
    await selfCompile(src);
    return null;
  } catch (e) {
    return String(e?.message ?? e);
  }
}

check('self-hosted compiler error channel: unknown function', /unknown function zzz/.test((await selfCompileErr('say zzz(1)\n')) ?? ''));
check('self-hosted compiler error channel: wrong arity', /g: expected 2 args, got 1/.test((await selfCompileErr('to g with a b\n  return a\nend\nsay g(1)\n')) ?? ''));
check('self-hosted compiler error channel: builtin arity', /length: expected 1 args, got 2/.test((await selfCompileErr('say length("a", "b")\n')) ?? ''));
check('self-hosted compiler error channel: list + without list.sdev', /joining lists with \+ needs use/.test((await selfCompileErr('set xs to [1] + [2]\n')) ?? ''));
check('self-hosted compiler error channel: unknown kind', /unknown kind Ghost/.test((await selfCompileErr('set g to new Ghost()\n')) ?? ''));
check('self-hosted compiler error channel: break outside loop', /break outside of a loop/.test((await selfCompileErr('break\n')) ?? ''));

// Float literals with more than nine significant digits: the self-hosted lexer
// kept the mantissa in an i32, so 0.7853981633974483 became a wrong double.
r = runSrc('float-long-literal', [
  'set a to fcos(0.7853981633974483)',
  'say str(f2i(fround(a * 8192.0)))',
  'set k to 1',
  'set b to 6.283185307179586 * i2f(k)',
  'say str(f2i(fround(b * 1000.0)))',
  'say str(f2i(fround(0.1234567891 * 10000000000.0)))',
].join('\n'));
check('long float literals encode the same double as JavaScript', r.out === '5793\n6283\n1234567891\n', r);

// A name a function sets is local there; reading it first used to read an
// unset local silently instead of the top-level variable.
r = runSrc('local-shadow', 'set rng_state to 12345\nto next_r\n  set rng_state to (rng_state * 1103 + 12345) % 1048576\n  return rng_state\nend\nsay next_r()\n');
check('reading a top-level name a function also sets is a compile error', r.code !== 0 && /rng_state is read before it is set inside next_r/.test(r.err), r);
r = runSrc('local-shadow-ok', 'set i to 5\nto count3\n  set i to 0\n  while i < 3\n    set i to i + 1\n  end\n  return i\nend\nsay count3()\nsay i\n');
check('a function local that is set before it is read may share a top-level name', r.out === '3\n5\n', r);
r = runSrc('shared-list-state', 'set state to [12345]\nto next_r\n  set state[0] to (state[0] * 1103 + 12345) % 1048576\n  return state[0]\nend\nsay next_r()\nsay next_r()\nsay state[0]\n');
check('shared state in a list is updated by functions', r.out === '1045968\n281449\n281449\n', r);

// The compilers infer which values are floats: float list and tome literals,
// parameters a caller passes a float to (whole-number arguments get i2f) and
// functions that return a float. A whole number beside a float becomes one, and
// where a value can be either the machine looks. Only `+` with a value nobody can
// follow is a compile error, as it may have to join texts.
const floatErr = /float arithmetic on (.+?): the compiler only knows/;
r = runSrc('float-param', 'to fmt with x\n  return str(f2i(fround(x * 1000.0)))\nend\nsay fmt(1.5)\n');
check('a parameter a caller passes a float to is a float', r.out === '1500\n', r);
r = runSrc('float-param-int-caller', 'to scale with x\n  return x * 10.0\nend\nsay f2i(scale(1.5))\nsay f2i(scale(4))\n');
check('a whole number passed to a float parameter is converted', r.out === '15\n40\n', r);
r = runSrc('float-param-chain', 'to a with x\n  return b(x)\nend\nto b with y\n  return c(y)\nend\nto c with z\n  return z * 2.0\nend\nsay f2i(a(1.25) * 100.0)\n');
check('float parameters are inferred through a chain of calls', r.out === '250\n', r);
r = runSrc('float-param-mixed', 'to first with v\n  return v\nend\nset xs to [7, 8]\nset n to 5\nset _ to first(2.5)\nsay first(xs)[1]\nsay first(n)\n');
check('a parameter some call passes a non-float value to is left untyped', r.out === '8\n5\n', r);
r = runSrc('float-return-mixed-other', 'to pick with f\n  if f\n    return 0.5\n  end\n  return [1, 2]\nend\nsay pick(0)[1]\n');
check('a function returning a float on one path and a list on another is left untyped', r.out === '2\n', r);
r = runSrc('float-param-untyped', 'to half with x\n  return x * 0.5\nend\nsay half(3)\n');
check('a parameter that gets whole numbers takes part in float arithmetic', r.out === '1.5\n', r);
r = runSrc('float-list', 'set xs to [0.5, 0.25]\nsay str(f2i(fround(xs[0] * xs[1] * 1000.0)))\n');
check('items of a float list literal are floats', r.out === '125\n', r);
r = runSrc('float-tome', 'set t to { re: 0.5 }\nsay t["re"] + 0.25\n');
check('values of a float tome literal are floats', r.out === '0.75\n', r);
r = runSrc('float-held', 'set xs to [0.5]\nset v to xs[0]\nsay f2i(v * 2.0)\nfor each w in xs\n  say w * 4.0\nend\n');
check('variables set from float list items are floats', r.out === '1\n2\n', r);
r = runSrc('float-list-untyped', 'set xs to mklist(1)\nset xs[0] to 0.5\nsay f2i(xs[0] * 2.0)\n');
check('items of a list built item by item are floats', r.out === '1\n', r);
r = runSrc('float-untold', 'set m to [[[[0.5]]]]\nsay m[0][0][0][0] * 2.0\nsay m[0][0][0][0] + 1.5\n');
check('adding a float to a value nobody can follow is a compile error', r.code !== 0 && floatErr.exec(r.err)?.[1] === 'a list or tome item', r);
r = runSrc('float-looked-at', 'set m to [[[[0.5]]]]\nsay m[0][0][0][0] * 2.0\nset n to [[[[3]]]]\nsay n[0][0][0][0] * 1.5\nsay n[0][0][0][0] is 3.0\n');
check('any other float arithmetic looks at such a value', r.out === '1\n4.5\n1\n', r);
r = runSrc('float-return', 'to half\n  return 0.5\nend\nsay f2i(half() * 4.0)\nsay half()\n');
check('a function that returns a float is float-typed', r.out === '2\n0.5\n', r);
r = runSrc('float-return-mixed', 'to clamp with x\n  if x < 0.0\n    return 0\n  end\n  return x\nend\nsay clamp(0.0 - 2.5) + 1.0\nsay clamp(2.5)\n');
check('whole-number returns of a float function are converted', r.out === '1\n2.5\n', r);
r = runSrc('float-return-int', 'to two\n  return 2\nend\nsay f2i(two() * 4.0)\n');
check('a whole-number function result takes part in float arithmetic', r.out === '8\n', r);
r = runSrc('float-unused-lib', 'to unused with x\n  return x * 2.0\nend\nsay 1\n');
check('functions the program never calls are not checked', r.out === '1\n', r);
r = runSrc('float-ok', [
  'set a to 1.5',
  'set b to i2f(3) * a',
  'set xs to [0.5, 0.25]',
  'to area with r',
  '  return 3.141592653589793 * fpow(r, 2.0)',
  'end',
  'say f2i(fround(b * 10.0))',
  'say f2i(fround(fsqrt(xs[1]) * 10.0))',
  'say f2i(fround(area(2.0)))',
].join('\n'));
check('typed float arithmetic and float builtins on untyped values still compile', r.out === '45\n5\n13\n', r);
r = runSrc('float-cmp', 'say 3.0 <= 0.0\nsay 3.0 >= 5.0\nsay 3.0 <= 3.0\nsay 3.0 >= 3.0\nsay 2.0 is not 2.0\nsay 2.0 is not 1.5\n');
check('float <=, >= and is not compare values, not box addresses', r.out === '0\n0\n1\n1\n0\n1\n', r);

rmSync(dir, { recursive: true, force: true });
console.log(`\nv2 diagnostics: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
