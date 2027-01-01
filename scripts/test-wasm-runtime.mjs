// Standalone Node harness: compile + run via the seed WASM. No browser.
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compile as selfCompile } from '../src/lang-bridge/compile-self.mjs';
import { compile as bootstrapCompile } from '../src/lang-bridge/oracle/compile.mjs';
import { ATTEMPT_EXIT_CASES } from './attempt-exit-cases.mjs';
import { DEEP_CALL_CASES } from './deep-call-cases.mjs';
import { GLOBAL_KIND_CASES } from './global-kind-cases.mjs';
import { DECIMAL_CASES } from './decimal-cases.mjs';
import { WHOLE_NUMBER_CASES } from './whole-number-cases.mjs';
import { JOIN_CASES } from './join-cases.mjs';
import { ORDER_CASES } from './order-cases.mjs';
import { applyFmath, writeBlobToMemory, readSliceFromMemory } from '../src/lang-bridge/seed-vm.mjs';

const wasmBytes = await readFile('./public/wasm/sdev-seed.wasm');
const module = await WebAssembly.compile(wasmBytes);

const decoder = new TextDecoder();

async function runProgram(src, which = 'self') {
  const { bytecode, stringPool } =
    which === 'bootstrap' ? bootstrapCompile(src) : await selfCompile(src);
  const output = [];
  let mem;
  let alloc_str;

  const host_read_file = (ptr, len) => {
    try {
      const p = decoder.decode(readSliceFromMemory(mem, ptr, len));
      const buf = readFileSync(p);
      return writeBlobToMemory(mem, alloc_str, buf);
    } catch {
      return alloc_str(0);
    }
  };
  const host_write_file = (pPtr, pLen, dPtr, dLen) => {
    try {
      const p = decoder.decode(readSliceFromMemory(mem, pPtr, pLen));
      const data = readSliceFromMemory(mem, dPtr, dLen).slice();
      writeFileSync(p, data);
      return 0;
    } catch { return -1; }
  };
  const host_http_get = (ptr, len) => {
    try {
      const url = decoder.decode(readSliceFromMemory(mem, ptr, len));
      const out = execFileSync('curl', ['-sSL', '--max-time', '10', url], { maxBuffer: 8 * 1024 * 1024 });
      return writeBlobToMemory(mem, alloc_str, out);
    } catch { return 0; }
  };

  const inst = await WebAssembly.instantiate(module, {
    env: {
      host_say_i64: (n) => output.push(String(n)),
      host_say_str: (ptr, len) => output.push(decoder.decode(readSliceFromMemory(mem, ptr, len))),
      host_say_f64: (x) => output.push(String(x)),
      host_fmath: (op, a, b) => applyFmath(op, a, b),
      host_read_file, host_write_file, host_http_get,
    },
  });
  mem = inst.exports.memory;
  alloc_str = inst.exports.alloc_str;
  const memU8 = new Uint8Array(mem.buffer);
  memU8.set(stringPool, 0);
  const codeBase = inst.exports.code_base();
  memU8.set(bytecode, codeBase);
  inst.exports.set_prog_len(bytecode.length);
  inst.exports.run();
  return output;
}

// Module fixtures for the Milestone 5z `use` tests.
const tmpDir = os.tmpdir();
const MOD_A = path.join(tmpDir, `sdev-mod-a-${process.pid}.sdev`).replace(/\\/g, '/');
const MOD_B = path.join(tmpDir, `sdev-mod-b-${process.pid}.sdev`).replace(/\\/g, '/');
const TMP_M7 = path.join(tmpDir, `sdev-m7-${process.pid}.txt`).replace(/\\/g, '/');
writeFileSync(MOD_A, 'to triple with n\n  return n * 3\nend\n');
writeFileSync(MOD_B, `use "${MOD_A}"\nto bump with n\n  return triple(n) - 1\nend\n`);

const cases = [
  {
    name: 'basic + strings',
    src: `say "hello"\nsay 6 * 7`,
    expect: ['hello', '42'],
  },
  {
    name: 'natural comparators: is N or more / or less',
    src: `set age to 21\nif age is 18 or more\nsay "adult"\nend\nif age is 30 or less\nsay "young"\nend\nif age is 40 or more\nsay "nope"\nend`,
    expect: ['adult', 'young'],
  },
  {
    name: 'if/else + while',
    src: `set x to 3\nif x is 3\nsay "three"\nelse\nsay "no"\nend\nset i to 0\nwhile i < 3\nsay i\nset i to i + 1\nend`,
    expect: ['three', '0', '1', '2'],
  },
  {
    name: 'function + recursion (fib 10)',
    src: `to fib with n\nif n < 2\nreturn n\nend\nreturn fib(n - 1) + fib(n - 2)\nend\nsay fib(10)`,
    expect: ['55'],
  },
  {
    name: 'mutual recursion (even/odd)',
    src: `to is_even with n\nif n is 0\nreturn 1\nend\nreturn is_odd(n - 1)\nend\nto is_odd with n\nif n is 0\nreturn 0\nend\nreturn is_even(n - 1)\nend\nsay is_even(10)\nsay is_odd(10)`,
    expect: ['1', '0'],
  },
  {
    name: 'locals & params (factorial 6)',
    src: `to fact with n\nif n <= 1\nreturn 1\nend\nreturn n * fact(n - 1)\nend\nsay fact(6)`,
    expect: ['720'],
  },
  // ---- Milestone 4: heap, lists, strings ----
  {
    name: 'list literal + indexing + length',
    src: `set xs to [10, 20, 30]\nsay length(xs)\nsay xs[0]\nsay xs[2]`,
    expect: ['3', '10', '30'],
  },
  {
    name: 'list mutation (set xs[i] to v)',
    src: `set xs to [1, 2, 3]\nset xs[1] to 99\nsay xs[0]\nsay xs[1]\nsay xs[2]`,
    expect: ['1', '99', '3'],
  },
  {
    name: 'list sum loop',
    src: `set xs to [4, 5, 6, 7]\nset i to 0\nset total to 0\nwhile i < length(xs)\nset total to total + xs[i]\nset i to i + 1\nend\nsay total`,
    expect: ['22'],
  },
  {
    name: 'string concat + length',
    src: `set g to concat("hello, ", "world")\nsay g\nsay length(g)`,
    expect: ['hello, world', '12'],
  },
  {
    name: 'string concat via +',
    src: `set n to "sdev"\nsay "hi " + n + "!"`,
    expect: ['hi sdev!'],
  },
  // ---- Milestone 5a: byte-level string primitives ----
  {
    name: 'ord + chr roundtrip',
    src: `set s to "ABC"\nsay ord(s, 0)\nsay ord(s, 2)\nsay chr(65) + chr(66) + chr(67)`,
    expect: ['65', '67', 'ABC'],
  },
  {
    name: 'int to string (positive, zero, negative)',
    src: `say str(0)\nsay str(1234)\nsay str(0 - 42)\nsay "n=" + str(7)`,
    expect: ['0', '1234', '-42', 'n=7'],
  },
  {
    name: 'byte-level string build (uppercase via chr/ord)',
    src: `set s to "abc"\nset i to 0\nset out to ""\nwhile i < length(s)\nset out to out + chr(ord(s, i) - 32)\nset i to i + 1\nend\nsay out`,
    expect: ['ABC'],
  },
  // ---- Milestone 6: floats ----
  {
    name: 'float literal + arithmetic',
    // Milestone 5q: floats + host I/O now compile through the self-hosted path.
    src: `say 0.5 + 0.25\nsay 3.0 * 2.5\nsay 10.0 / 4.0\nsay 1.0 - 0.5`,
    expect: ['0.75', '7.5', '2.5', '0.5'],
  },
  {
    name: 'float builtins: fsqrt, fabs, fneg',
    src: `say fsqrt(16.0)\nsay fabs(0.0 - 3.5)\nsay fneg(2.5)`,
    expect: ['4', '3.5', '-2.5'],
  },
  {
    name: 'i2f / f2i round-trip',
    src: `set x to i2f(7)\nsay x + 0.5\nsay f2i(x + 0.9)`,
    expect: ['7.5', '7'],
  },
  {
    name: 'float comparisons',
    src: `if 0.5 < 1.0\nsay "lt"\nend\nif 2.0 > 1.5\nsay "gt"\nend\nif 1.0 is 1.0\nsay "eq"\nend`,
    expect: ['lt', 'gt', 'eq'],
  },
  {
    name: 'transcendentals: sin/cos/exp/log/pow',
    src: `say fpow(2.0, 10.0)\nsay flog(fexp(1.0))\nsay fcos(0.0)\nsay fsin(0.0)`,
    expect: ['1024', '1', '1', '0'],
  },
  // ---- Milestone 7: file I/O ----
  {
    name: 'write_file + read_file round-trip',
    src: `set path to \"${TMP_M7}\"\nset status to write_file(path, "hello sdev")\nsay status\nsay read_file(path)`,
    expect: ['0', 'hello sdev'],
  },
  {
    name: 'read_file of missing path returns empty handle-safe path',
    src: `set s to read_file("/tmp/does-not-exist-sdev.xxx")\nsay length(s)`,
    expect: ['0'],
  },
  {
    name: 'Milestone 5r: and / or / not short-circuit',
    src: `set a to 1\nset b to 0\nif a and not b\n  say 11\nend\nif b or a\n  say 22\nend\nif not a\n  say 99\nend\nsay 5 > 1 and 5 < 10`,
    expect: ['11', '22', '1'],
  },
  {
    name: 'Milestone 5r: unary minus',
    src: `set x to 7\nsay -x\nsay 0 - -7\nsay -(2 * 3)\nsay -3 + 10`,
    expect: ['-7', '7', '-6', '7'],
  },
  {
    name: 'Milestone 5r: true / false / nothing literals',
    src: `set t to true\nset f to false\nset n to nothing\nsay t\nsay f\nsay n\nif t\n  say 1\nend\nif f\n  say 0\nend`,
    expect: ['1', '0', '0', '1'],
  },
  // ---- Milestone 5s: for each / break / continue / else if ----
  {
    name: 'Milestone 5s: for each over a list literal',
    src: `for each x in [10, 20, 30]\n  say x\nend`,
    expect: ['10', '20', '30'],
  },
  {
    name: 'Milestone 5s: for each with break and continue',
    src: `set xs to [1, 2, 3, 4, 5]\nfor each x in xs\n  if x is 2\n    continue\n  end\n  if x is 4\n    break\n  end\n  say x\nend\nsay 99`,
    expect: ['1', '3', '99'],
  },
  {
    name: 'Milestone 5s: nested for each',
    src: `for each a in [1, 2]\n  for each b in [10, 20]\n    say a * b\n  end\nend`,
    expect: ['10', '20', '20', '40'],
  },
  {
    name: 'Milestone 5s: break / continue inside while',
    src: `set i to 0\nwhile i < 10\n  set i to i + 1\n  if i is 3\n    continue\n  end\n  if i > 5\n    break\n  end\n  say i\nend`,
    expect: ['1', '2', '4', '5'],
  },
  {
    name: 'Milestone 5s: else if chain',
    src: `set a to 5\nif a is 1\n  say 100\nelse if a is 5\n  say 55\nelse\n  say 0\nend\nsay 7`,
    expect: ['55', '7'],
  },
  {
    name: 'Milestone 5s: for each inside a function',
    src: `to total with xs\n  set t to 0\n  for each v in xs\n    set t to t + v\n  end\n  return t\nend\nsay total([1, 2, 3, 4])`,
    expect: ['10'],
  },
  // ---- Milestone 5t: tomes ----
  {
    name: 'Milestone 5t: tome literal + string-key lookup',
    src: `set t to {"a": 1, "b": 2}\nsay t["a"]\nsay t["b"]\nsay length(t)`,
    expect: ['1', '2', '2'],
  },
  {
    name: 'Milestone 5t: bare identifier keys + string values',
    src: `set t to {name: "sdev", kind: "lang"}\nsay t["name"]\nsay t["kind"]`,
    expect: ['sdev', 'lang'],
  },
  {
    name: 'Milestone 5t: insert into an empty tome',
    src: `set t to {}\nset t["x"] to 9\nsay t["x"]\nsay length(t)`,
    expect: ['9', '1'],
  },
  {
    name: 'Milestone 5t: overwrite an existing key',
    src: `set t to {"a": 1}\nset t["a"] to 5\nsay t["a"]\nsay length(t)`,
    expect: ['5', '1'],
  },
  {
    name: 'Milestone 5t: keys() iteration',
    src: `set t to {"a": 1, "b": 2}\nfor each k in keys(t)\n  say k + "=" + str(t[k])\nend`,
    expect: ['a=1', 'b=2'],
  },
  {
    name: 'Milestone 5t: values() of a string-valued tome',
    src: `set t to {"a": "x", "b": "y"}\nfor each v in values(t)\n  say v\nend`,
    expect: ['x', 'y'],
  },
  {
    name: 'Milestone 5t: has() membership',
    src: `set t to {"a": 1}\nsay has(t, "a")\nsay has(t, "z")\nsay t["z"]`,
    expect: ['1', '0', '0'],
  },
  {
    name: 'Milestone 5t: tome passed through a function',
    src: `to lookup with t k\n  return t[k]\nend\nset t to {"q": 42}\nsay lookup(t, "q")`,
    expect: ['42'],
  },
  {
    name: 'Milestone 5t: growth past the initial capacity',
    src: `set t to {}\nset i to 0\nwhile i < 12\n  set t[str(i)] to i * i\n  set i to i + 1\nend\nsay length(t)\nsay t["11"]\nsay t["7"]`,
    expect: ['12', '121', '49'],
  },
  // ---- Milestone 5u: string + numeric standard library ----
  {
    name: 'Milestone 5u: upper / lower / trim',
    src: `say upper("abC")\nsay lower("AbC")\nsay trim("  hi  ") + "|"`,
    expect: ['ABC', 'abc', 'hi|'],
  },
  {
    name: 'Milestone 5u: substr / find / contains',
    src: `say substr("hello world", 6, 5)\nsay find("hello", "ll")\nsay find("hello", "z")\nsay contains("hello", "ell")`,
    expect: ['world', '2', '-1', '1'],
  },
  {
    name: 'Milestone 5u: split / join',
    src: `for each p in split("a,b,c", ",")\n  say p\nend\nsay join(split("a,b,c", ","), "-")`,
    expect: ['a', 'b', 'c', 'a-b-c'],
  },
  {
    name: 'Milestone 5u: replace / int',
    src: `say replace("a-b-a", "a", "X")\nsay int("42") + 1\nsay int("-7")`,
    expect: ['X-b-X', '43', '-7'],
  },
  {
    name: 'Milestone 5u: abs / min / max / sum / range',
    src: `say abs(0 - 5)\nsay min(3, 9)\nsay max(3, 9)\nsay sum(range(5))\nsay length(range(4))`,
    expect: ['5', '3', '9', '10', '4'],
  },
  {
    name: 'Milestone 5u: fceil / ffloor / fround / random',
    src: `say fceil(1.2)\nsay ffloor(1.8)\nsay fround(1.5)\nset r to random(10)\nif r < 10\n  say "ok"\nend`,
    expect: ['2', '1', '2', 'ok'],
  },
  {
    name: 'Milestone 5u: split pieces feed a tome',
    src: `set t to {}\nfor each p in split("a=1,b=2", ",")\n  set t[substr(p, 0, 1)] to int(substr(p, 2, 1))\nend\nsay t["a"]\nsay t["b"]`,
    expect: ['1', '2'],
  },
  // ---- Milestone 5v: error handling + num() ----
  {
    name: 'Milestone 5v: attempt / rescue catches a throw',
    src: `attempt\n  say "before"\n  throw "boom"\n  say "unreached"\nrescue e\n  say "caught: " + e\nend\nsay "after"`,
    expect: ['before', 'caught: boom', 'after'],
  },
  {
    name: 'Milestone 5v: attempt with no throw skips the rescue',
    src: `attempt\n  say 1\nrescue e\n  say 99\nend\nsay 2`,
    expect: ['1', '2'],
  },
  {
    name: 'Milestone 5v: throw unwinds out of nested calls',
    src: `to inner\n  throw "deep"\n  return 0\nend\nto outer\n  return inner()\nend\nattempt\n  say outer()\nrescue e\n  say e\nend\nsay "done"`,
    expect: ['deep', 'done'],
  },
  {
    name: 'Milestone 5v: rescue without a binding',
    src: `attempt\n  throw "x"\nrescue\n  say "handled"\nend`,
    expect: ['handled'],
  },
  {
    name: 'Milestone 5v: nested attempt blocks',
    src: `attempt\n  attempt\n    throw "inner"\n  rescue a\n    say "in:" + a\n    throw "outer"\n  end\nrescue b\n  say "out:" + b\nend`,
    expect: ['in:inner', 'out:outer'],
  },
  {
    name: 'Milestone 5v: num() string → float',
    src: `say num("3.5") + 0.5\nsay num("-2.25")\nsay num("7")\nsay f2i(num("42.9"))`,
    expect: ['4', '-2.25', '7', '42'],
  },
  // ---- Milestone 5w: first-class function values ----
  {
    name: 'Milestone 5w: ref + call through a variable',
    src: `to twice with n
  return n * 2
end
set f to ref twice
say call f(21)`,
    expect: ['42'],
  },
  {
    name: 'Milestone 5w: function value passed as an argument',
    src: `to inc with n
  return n + 1
end
to apply2 with fn v
  return call fn(call fn(v))
end
say apply2(ref inc, 5)`,
    expect: ['7'],
  },
  {
    name: 'Milestone 5w: dispatch table of function values',
    src: `to add with a b
  return a + b
end
to mul with a b
  return a * b
end
set ops to {"add": ref add, "mul": ref mul}
for each k in keys(ops)
  set fn to ops[k]
  say call fn(3, 4)
end`,
    expect: ['7', '12'],
  },
  {
    name: 'Milestone 5w: recursion through a function value',
    src: `to fact with n
  if n <= 1
    return 1
  end
  set f to ref fact
  return n * call f(n - 1)
end
say fact(5)`,
    expect: ['120'],
  },

  // ---- Milestone 5x: closures ----
  {
    name: 'Milestone 5x: closure with no captures',
    src: `set f to make with a
  return a + 1
end
say call f(41)`,
    expect: ['42'],
  },
  {
    name: 'Milestone 5x: capture by value',
    src: `set n to 10
set add to make with a capture n
  return a + n
end
say call add(5)
set n to 99
say call add(5)`,
    expect: ['15', '15'],
  },
  {
    name: 'Milestone 5x: closure with its own locals',
    src: `set k to 3
set f to make with x capture k
  set t to x * k
  return t + 1
end
say call f(4)`,
    expect: ['13'],
  },
  {
    name: 'Milestone 5x: closure passed to a function',
    src: `to ap with g v
  return call g(v)
end
set b to 7
say ap(make with x capture b
  return x + b
end, 5)`,
    expect: ['12'],
  },
  {
    name: 'Milestone 5x: closure factory',
    src: `to adder with n
  return make with x capture n
    return x + n
  end
end
set a5 to adder(5)
set a9 to adder(9)
say call a5(1)
say call a9(1)`,
    expect: ['6', '10'],
  },
  // ---- Milestone 5y: kinds (classes) ----
  {
    name: 'Milestone 5y: kind with state and methods',
    src: `kind Counter
  to start with self n
    set self.n to n
    return 0
  end
  to bump with self
    set self.n to self.n + 1
    return self.n
  end
  to show with self label
    say label + str(self.n)
    return 0
  end
end
set c to new Counter()
c.start(5)
say c.bump()
say c.bump()
c.show("count=")
say c.n`,
    expect: ['6', '7', 'count=7', '7'],
  },
  {
    name: 'Milestone 5y: two kinds, independent instances',
    src: `kind Dog
  to speak with self
    return "woof"
  end
end
kind Cat
  to speak with self
    return "meow"
  end
end
set d to new Dog
set k to new Cat
say d.speak()
say k.speak()`,
    expect: ['woof', 'meow'],
  },
  {
    name: 'Milestone 5y: methods calling methods on self',
    src: `kind Rect
  to size with self w h
    set self.w to w
    set self.h to h
    return 0
  end
  to area with self
    return self.w * self.h
  end
  to describe with self
    return "area=" + str(self.area())
  end
end
set r to new Rect()
r.size(4, 5)
say r.area()
say r.describe()`,
    expect: ['20', 'area=20'],
  },
  {
    name: 'Milestone 5y: objects in a list',
    src: `kind Item
  to init with self v
    set self.v to v
    return 0
  end
  to value with self
    return self.v
  end
end
set a to new Item()
a.init(2)
set b to new Item()
b.init(40)
set xs to [a, b]
set total to 0
for each it in xs
  set total to total + it.v
end
say total
say a.value()`,
    expect: ['42', '2'],
  },
  // --- Milestone 5z: modules (`use "path"`) ---
  {
    name: 'Milestone 5z: use pulls in a module',
    src: `use "${MOD_A}"
say triple(14)`,
    expect: ['42'],
  },
  {
    name: 'Milestone 5z: nested + duplicate use included once',
    src: `use "${MOD_B}"
use "${MOD_A}"
say triple(1) + bump(1)`,
    expect: ['5'],
  },
  // --- Milestone 6b: inheritance (`extends` + `super`) ---
  {
    name: 'Milestone 6b: child inherits parent methods',
    src: `kind Animal
  to legs with self
    return 4
  end
  to name with self
    return "animal"
  end
end
kind Dog extends Animal
  to name with self
    return "dog"
  end
end
set d to new Dog()
say d.legs()
say d.name()`,
    expect: ['4', 'dog'],
  },
  {
    name: 'Milestone 6b: super reaches the overridden method',
    src: `kind Animal
  to name with self
    return "animal"
  end
end
kind Dog extends Animal
  to name with self
    return "dog/" + super.name()
  end
end
set d to new Dog()
say d.name()`,
    expect: ['dog/animal'],
  },
  {
    name: 'Milestone 6b: inherited method sees the child override',
    src: `kind Animal
  to name with self
    return "animal"
  end
  to intro with self
    return "I am a " + self.name()
  end
end
kind Dog extends Animal
  to name with self
    return "dog"
  end
end
set a to new Animal()
set d to new Dog()
say a.intro()
say d.intro()`,
    expect: ['I am a animal', 'I am a dog'],
  },
  {
    name: 'Milestone 6b: three-level chain',
    src: `kind A
  to tag with self
    return "A"
  end
end
kind B extends A
  to tag with self
    return "B" + super.tag()
  end
end
kind C extends B
  to tag with self
    return "C" + super.tag()
  end
end
set c to new C()
say c.tag()`,
    expect: ['CBA'],
  },
  {
    // Identifiers are not English-only: any UTF-8 script is a valid name,
    // which is what the translator relies on when it keeps foreign variables.
    name: 'unicode identifiers (Cyrillic)',
    src: `set възраст to 21
if възраст is 18 or more
  say "adult"
end
say възраст`,
    expect: ['adult', '21'],
  },
  {
    name: 'unicode identifiers (Greek + CJK)',
    src: `set αριθμός to 4
set 名前 to "sdev"
say 名前
say αριθμός * 2`,
    expect: ['sdev', '8'],
  },
  {
    name: 'floats: compares, negation, text, lists, parameters, globals, long literals',
    src: "set a to 1.5\nsay a <= 1.5\nsay a >= 2.0\nsay a is not 1.5\nset nan to 0.0 / 0.0\nsay nan >= nan\nsay -a\nsay str(a) + \"!\"\nsay a + \" m\"\nsay \"pi ~ \" + 3.14159\nset xs to [0.5, 1.25]\nsay xs[1]\nset t to 0.0\nfor each x in xs\n  set t to t + x\nend\nsay t\nset rate to 2.5\nto scale with v\n  return v * rate\nend\nsay scale(4.0)\nsay 3.14159265358979323846\nsay 123456789012.5\nsay f2i(3000000000.0)\nsay 0.1 + 0.2",
    expect: ["1", "0", "0", "0", "-1.5", "1.5!", "1.5 m", "pi ~ 3.14159", "1.25", "1.75", "10", "3.141592653589793", "123456789012.5", "3000000000", "0.30000000000000004"],
  },
  {
    name: 'floats: compares, negation, text, lists, parameters, globals, long literals',
    compiler: 'bootstrap',
    src: "set a to 1.5\nsay a <= 1.5\nsay a >= 2.0\nsay a is not 1.5\nset nan to 0.0 / 0.0\nsay nan >= nan\nsay -a\nsay str(a) + \"!\"\nsay a + \" m\"\nsay \"pi ~ \" + 3.14159\nset xs to [0.5, 1.25]\nsay xs[1]\nset t to 0.0\nfor each x in xs\n  set t to t + x\nend\nsay t\nset rate to 2.5\nto scale with v\n  return v * rate\nend\nsay scale(4.0)\nsay 3.14159265358979323846\nsay 123456789012.5\nsay f2i(3000000000.0)\nsay 0.1 + 0.2",
    expect: ["1", "0", "0", "0", "-1.5", "1.5!", "1.5 m", "pi ~ 3.14159", "1.25", "1.75", "10", "3.141592653589793", "123456789012.5", "3000000000", "0.30000000000000004"],
  },
  {
    name: 'text parameters: every call passes text (recursion included)',
    src: "to show with s\n  say s\n  say s + \"!\"\nend\nto shout with s n\n  if n <= 0\n    return s\n  end\n  return shout(upper(s) + \"!\", n - 1)\nend\nto echo with s\n  if length(s) > 3\n    return s\n  end\n  return echo(s + s)\nend\nset _ to show(\"x\")\nsay shout(\"hi\", 2)\nsay echo(\"ab\")\nset greeting to \"hey\"\nset _ to show(greeting)\nsay length(echo(\"q\"))\nto any with x\n  return 1\nend\nset _ to any(5)\nset _ to any(\"text\")\n",
    expect: ["x", "x!", "HI!!", "abab", "hey", "hey!", "4"],
  },
  {
    name: 'text parameters: every call passes text (recursion included)',
    compiler: 'bootstrap',
    src: "to show with s\n  say s\n  say s + \"!\"\nend\nto shout with s n\n  if n <= 0\n    return s\n  end\n  return shout(upper(s) + \"!\", n - 1)\nend\nto echo with s\n  if length(s) > 3\n    return s\n  end\n  return echo(s + s)\nend\nset _ to show(\"x\")\nsay shout(\"hi\", 2)\nsay echo(\"ab\")\nset greeting to \"hey\"\nset _ to show(greeting)\nsay length(echo(\"q\"))\nto any with x\n  return 1\nend\nset _ to any(5)\nset _ to any(\"text\")\n",
    expect: ["x", "x!", "HI!!", "abab", "hey", "hey!", "4"],
  },
  {
    name: 'main-program text, lists and tomes read inside functions',
    src: "set name to \"Ada\"\nset parts to split(\"a,b,c\", \",\")\nset rate to 2.5\nto greet\n  say name\n  say \"hi \" + name\n  say parts[1]\n  say rate * 2.0\n  if name is \"Ada\"\n    say \"same\"\n  end\n  return name\nend\nsay greet()\nsay length(greet())\nset mixed to 0\nset mixed to \"text\"\nto peek\n  return mixed + 1\nend\nset _ to peek()\nset conf to {\"mode\": \"fast\"}\nto mode\n  return conf[\"mode\"]\nend\nsay mode()\n",
    expect: ["Ada", "hi Ada", "b", "5", "same", "Ada", "Ada", "hi Ada", "b", "5", "same", "3", "fast"],
  },
  {
    name: 'main-program text, lists and tomes read inside functions',
    compiler: 'bootstrap',
    src: "set name to \"Ada\"\nset parts to split(\"a,b,c\", \",\")\nset rate to 2.5\nto greet\n  say name\n  say \"hi \" + name\n  say parts[1]\n  say rate * 2.0\n  if name is \"Ada\"\n    say \"same\"\n  end\n  return name\nend\nsay greet()\nsay length(greet())\nset mixed to 0\nset mixed to \"text\"\nto peek\n  return mixed + 1\nend\nset _ to peek()\nset conf to {\"mode\": \"fast\"}\nto mode\n  return conf[\"mode\"]\nend\nsay mode()\n",
    expect: ["Ada", "hi Ada", "b", "5", "same", "Ada", "Ada", "hi Ada", "b", "5", "same", "3", "fast"],
  },
];

// ---- Oversized programs: functions past the seed VM's 32 KiB jump reach ----
// The leading `JMP main` has a signed 16-bit offset. When the function
// bodies outgrow it, both compilers switch the entry to `CALL <u16 main> 0`;
// smaller programs keep the JMP byte for byte.
function oversizedSource(nFuncs) {
  const lines = [];
  for (let i = 0; i < nFuncs; i++) {
    lines.push(`to pad_${i} with x`, '  set acc to x');
    for (let j = 0; j < 6; j++) {
      lines.push(`  if acc > ${j * 7}`, `    set acc to acc - ${j + 1}`, '  else',
        `    set acc to acc + ${(i % 13) + j}`, '  end');
    }
    lines.push(`  set tag to "p${i}"`, '  return acc', 'end');
  }
  lines.push('to last_one with a b', '  return pad_0(a) + pad_' + (nFuncs - 1) + '(b)', 'end');
  lines.push('set total to 0');
  for (let i = 0; i < nFuncs; i += 37) lines.push(`set total to total + pad_${i}(${i})`);
  lines.push('say total', 'say last_one(3, 4)', 'set f to ref pad_1', 'say call f(9)', 'say "big ok"');
  return lines.join('\n');
}
function oversizedExpect(nFuncs) {
  const pad = (i, x) => { let acc = x; for (let j = 0; j < 6; j++) { if (acc > j * 7) acc -= j + 1; else acc += (i % 13) + j; } return acc; };
  let total = 0;
  for (let i = 0; i < nFuncs; i += 37) total += pad(i, i);
  return [String(total), String(pad(0, 3) + pad(nFuncs - 1, 4)), String(pad(1, 9)), 'big ok'];
}
const BIG_N = 200;   // ~45 KiB of function bodies
const bigSrc = oversizedSource(BIG_N);
cases.push(
  { name: 'oversized program (>32 KiB of functions) runs', src: bigSrc, expect: oversizedExpect(BIG_N) },
  { name: 'oversized program (>32 KiB of functions) runs', src: bigSrc, expect: oversizedExpect(BIG_N), compiler: 'bootstrap' },
);

// return / break / continue out of attempt, and functions reading program-wide
// names, on both compilers.
for (const c of [...ATTEMPT_EXIT_CASES, ...DEEP_CALL_CASES, ...GLOBAL_KIND_CASES, ...DECIMAL_CASES, ...WHOLE_NUMBER_CASES, ...JOIN_CASES, ...ORDER_CASES]) {
  cases.push(
    { name: c.name, src: c.src, expect: c.out },
    { name: c.name, src: c.src, expect: c.out, compiler: 'bootstrap' },
  );
}

let failed = 0;
const layoutCheck = (name, ok, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) { failed++; if (detail) console.log('   ' + detail); }
};
for (const c of [...ATTEMPT_EXIT_CASES, ...DEEP_CALL_CASES, ...GLOBAL_KIND_CASES, ...DECIMAL_CASES, ...WHOLE_NUMBER_CASES, ...JOIN_CASES, ...ORDER_CASES]) {
  const boot = bootstrapCompile(c.src);
  const self = await selfCompile(c.src);
  layoutCheck(`${c.name}: self-hosted and reference bytecode identical`,
    Buffer.compare(Buffer.from(boot.bytecode), Buffer.from(self.bytecode)) === 0
      && Buffer.compare(Buffer.from(boot.stringPool), Buffer.from(self.stringPool)) === 0);
}
{
  const boot = bootstrapCompile(bigSrc);
  const self = await selfCompile(bigSrc);
  const fnRegion = boot.bytecode[1] | (boot.bytecode[2] << 8);
  layoutCheck('oversized program enters main through CALL', boot.bytecode[0] === 0x60 && boot.bytecode[3] === 0 && fnRegion > 32767,
    `entry op 0x${boot.bytecode[0].toString(16)}, main at ${fnRegion}`);
  layoutCheck('oversized program: self-hosted and reference bytecode identical',
    Buffer.compare(Buffer.from(boot.bytecode), Buffer.from(self.bytecode)) === 0
      && Buffer.compare(Buffer.from(boot.stringPool), Buffer.from(self.stringPool)) === 0);
  const small = bootstrapCompile(oversizedSource(20));
  layoutCheck('program that fits keeps the leading JMP', small.bytecode[0] === 0x40);
  // Past CALL's 64 KiB reach, functions are called with PUSH_I32 + CALLV
  // and main is entered the same way; both compilers agree and it runs.
  const hugeSrc = oversizedSource(330);
  const hugeBoot = bootstrapCompile(hugeSrc);
  const hugeSelf = await selfCompile(hugeSrc);
  layoutCheck('program past 64 KiB of functions enters main through PUSH_I32 + CALLV',
    hugeBoot.bytecode.length > 0xffff && hugeBoot.bytecode[0] === 0x01 && hugeBoot.bytecode[5] === 0xc4,
    `entry op 0x${hugeBoot.bytecode[0].toString(16)}, ${hugeBoot.bytecode.length} bytes`);
  layoutCheck('program past 64 KiB: self-hosted and reference bytecode identical',
    Buffer.compare(Buffer.from(hugeBoot.bytecode), Buffer.from(hugeSelf.bytecode)) === 0
      && Buffer.compare(Buffer.from(hugeBoot.stringPool), Buffer.from(hugeSelf.stringPool)) === 0);
  cases.push({ name: 'program past 64 KiB of functions runs', src: hugeSrc, expect: oversizedExpect(330) });
  // A function value whose body lies out there needs CLOSURE_FAR.
  const farClosure = hugeSrc + '\nset k to 5\nset g to make with x capture k\n  set y to x * 2\n  return y + k\nend\nsay call g(4)\n'
    + 'set h to make with x capture g k\n  return call g(x) + k\nend\nsay call h(1)';
  const farBoot = bootstrapCompile(farClosure);
  const farSelf = await selfCompile(farClosure);
  layoutCheck('function values past 64 KiB: self-hosted and reference bytecode identical',
    farBoot.bytecode.includes(0xc7) && Buffer.compare(Buffer.from(farBoot.bytecode), Buffer.from(farSelf.bytecode)) === 0);
  cases.push(
    { name: 'function values past 64 KiB run', src: farClosure, expect: [...oversizedExpect(330), '13', '12'] },
    { name: 'function values past 64 KiB run', src: farClosure, expect: [...oversizedExpect(330), '13', '12'], compiler: 'bootstrap' },
  );
  // literals past 32 bits, from both compilers
  for (const compiler of ['self', 'bootstrap']) cases.push({ name: 'literals from 2147483648 on', src: '#!sdev v2\nsay 3000000000\nsay 0xFFFFFFFF\nsay 0x80000001\nsay 2147483648\nsay -4294967295\n', expect: ['3000000000', '4294967295', '2147483649', '2147483648', '-4294967295'], ...(compiler === 'bootstrap' ? { compiler } : {}) });
  // BITS (0xC8): words, for lang/stdlib/v2/crypt.sdev
  const wordsSrc = '#!sdev v2\nset x to 0 - 1\nset l to [1684234849, 26213]\nsay _and(x, 61680)\nsay _or(61680, 3855)\nsay _xor(x, 5)\nsay _shl(3, 31)\nsay _shl(3, 32)\nsay _shr(x, 28)\nsay _shr(x, 32)\nsay _rot(305419896, 8)\nsay _rot(305419896, 0)\n'
    + 'say _high(x, x)\nsay _high(65536, 65537)\nsay _word("abcdefgh", 3)\nsay _bytes(l, 6)\nsay length(_bytes(l, 0))\nsay _low(x)\n';
  const wordsBoot = bootstrapCompile(wordsSrc);
  const wordsSelf = await selfCompile(wordsSrc);
  layoutCheck('words: self-hosted and reference bytecode identical',
    wordsBoot.bytecode.includes(0xc8) && Buffer.compare(Buffer.from(wordsBoot.bytecode), Buffer.from(wordsSelf.bytecode)) === 0);
  const wordsWant = ['61680', '65535', '-6', '6442450944', '12884901888', '68719476735', '4294967295', '878082066', '305419896', '4294967294', '1', '1734763876', 'abcd\0\0', '0', '4294967295'];
  for (const compiler of ['self', 'bootstrap']) cases.push({ name: 'words: bits, turns, products and bytes', src: wordsSrc, expect: wordsWant, ...(compiler === 'bootstrap' ? { compiler } : {}) });
  // files that are no text, where only text is kept (src/lang-bridge/file-bytes.mjs)
  const { textOf, bytesOf } = await import('../src/lang-bridge/file-bytes.mjs');
  const same = (b) => Buffer.from(bytesOf(textOf(b))).equals(Buffer.from(b));
  layoutCheck('files kept as text come back byte for byte', [Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * 7) & 255)), Buffer.from([31, 139, 8, 0]), Buffer.alloc(0), Buffer.from([239, 187, 191, 65]), Buffer.from('sdev:bytes;base64,AAAA'), Buffer.from('é世')].every(same) && textOf(Buffer.from('é世')) === 'é世' && Buffer.from(bytesOf('sdev:bytes;base64,?')).toString() === 'sdev:bytes;base64,?');
  // sub-operations 9 and 10: many bytes at once, for lang/stdlib/v2/pack.sdev. What would leave the list or the text does nothing.
  const moveSrc = '#!sdev v2\nset l to mklist(8)\n_move(l, [0, 0, 3, "abcdefghijkl", 1, 8])\n_move(l, [3, 0, 9, l, 4, 1])\nsay _bytes(l, 12)\nsay _same("abcabcabcabcabcabcabc", [0, 3, 9])\nsay _same("one two three one two there", [0, 14, 12])\n'
    + 'for each j in [[0, 0, 40], [0 - 1, 0, 1], [30, 0, 5], [0, 0 - 4, 2], [0, 0, 0 - 1], [0, 2147483647, 2], [2147483647, 0, 2]]\n  _move(l, [j[0], j[1], j[2], "xyz", 1, 1])\nend\nsay _bytes(l, 12)\nsay _same("abc", [0, 1, 0 - 5])\n';
  layoutCheck('moving bytes: self-hosted and reference bytecode identical', Buffer.compare(Buffer.from(bootstrapCompile(moveSrc).bytecode), Buffer.from((await selfCompile(moveSrc)).bytecode)) === 0);
  for (const compiler of ['self', 'bootstrap']) cases.push({ name: 'words: moving and comparing bytes', src: moveSrc, expect: ['abcabcabcabc', '9', '10', 'abcabcabcabc', '-1'], ...(compiler === 'bootstrap' ? { compiler } : {}) });
  let tooBig = '';
  try { bootstrapCompile(oversizedSource(4500)); } catch (e) { tooBig = String(e.message); }
  layoutCheck('program past the 912 KiB code area fails loudly', /too large for the seed VM/.test(tooBig), `got: ${tooBig || 'no error'}`);
  const bigPath = path.join(tmpDir, 'sdev-oversized.sdev');
  writeFileSync(bigPath, bigSrc);
  let hostOut = '';
  try { hostOut = execFileSync(process.execPath, ['bin/sdevhost.mjs', bigPath], { encoding: 'utf8' }); } catch (e) { hostOut = `threw: ${e.message}`; }
  try { unlinkSync(bigPath); } catch { /* ignore */ }
  layoutCheck('oversized program runs via bin/sdevhost.mjs',
    JSON.stringify(hostOut.trim().split('\n')) === JSON.stringify(oversizedExpect(BIG_N)), `got: ${hostOut}`);

  cases.push({
    name: 'Phase-0 VM safety: bounds-checked LGET/LSET/SGET + safe DIV/MOD/IABS/F2I',
    src: [
      'set xs to [10, 20]',
      'say xs[0]',
      'say xs[5]',
      'say xs[0 - 1]',
      'set xs[99] to 777',
      'set xs[0 - 5] to 888',
      'say xs[0] + xs[1]',
      'say ord("ab", 1)',
      'say ord("ab", 9)',
      'say ord("ab", 0 - 1)',
      'set z to 0',
      'say 42 / z',
      'say 42 % z',
      'say abs(0 - 2147483647 - 1)',
      'say f2i(999999999999.0)',
      'say f2i(0.0 - 999999999999.0)',
      'say f2i(1.0e300)',
      'say f2i(-1.0e300)',
    ].join('\n'),
    expect: ['10', '0', '0', '30', '98', '0', '0', '0', '0', '2147483648', '999999999999', '-999999999999', '9223372036854775807', '-9223372036854775808'],
  });
  cases.push({
    name: 'Phase-0 Unicode UTF-8 case folding: Cyrillic, Greek (incl. tonos), Latin-1',
    src: [
      'say upper("Здравей, Свят!")',
      'say lower("БЪЛГАРИЯ")',
      'say upper("Ελλάδα")',
      'say lower("ΕΛΛΆΔΑ")',
      'say upper("über niño")',
      'say lower("ÜBER NIÑO")',
    ].join('\n'),
    expect: ['ЗДРАВЕЙ, СВЯТ!', 'българия', 'ΕΛΛΆΔΑ', 'ελλάδα', 'ÜBER NIÑO', 'über niño'],
  });
  cases.push({
    name: 'Phase-1 O(1) compact hash Tome: 3,000 dynamic keys, overwrites & insertion order',
    src: [
      'set t to {}',
      'set i to 0',
      'while i < 3000',
      '  set t["k_" + str(i)] to i * 2',
      '  set i to i + 1',
      'end',
      'set t["k_42"] to 99999',
      'set ks to keys(t)',
      'say length(t)',
      'say ks[0]',
      'say ks[2999]',
      'say t["k_42"]',
      'say t["k_2999"]',
      'say has(t, "k_1500")',
      'say has(t, "missing")',
    ].join('\n'),
    expect: ['3000', 'k_0', 'k_2999', '99999', '5998', '1', '0'],
  });
  cases.push({
    name: 'a field read or write on something that is no tome ends (it used to search forever)',
    src: ['set xs to [1, 2]', 'set n to 0', 'set n.age to 3', 'set xs.age to 3', 'say has(xs, "age")', 'say length(xs)'].join('\n'),
    expect: ['0', '2'],
  });
  cases.push({
    name: 'WebGPU Prism v2 stdlib (lang/stdlib/webgpu.sdev): upload/download, matmul, add & relu',
    src: [
      'use "lang/stdlib/webgpu.sdev"',
      'say wgpu_init()',
      'set a to wgpu_tensor([1.0, 2.0, 3.0, 4.0], [2, 2])',
      'set b to wgpu_tensor([5.0, 6.0, 7.0, 8.0], [2, 2])',
      'set gb to wgpu_upload(b)',
      'set b2 to wgpu_download(gb)',
      'set _ to wgpu_free(gb)',
      'set c to wgpu_matmul(a, b2)',
      'say f2i(wgpu_at(c, 0))',
      'say f2i(wgpu_at(c, 1))',
      'say f2i(wgpu_at(c, 2))',
      'say f2i(wgpu_at(c, 3))',
      'set r to wgpu_relu(wgpu_tensor([0.0 - 3.5, 4.0], [2]))',
      'say f2i(wgpu_at(r, 0))',
      'say f2i(wgpu_at(r, 1))',
    ].join('\n'),
    expect: ['0', '19', '22', '43', '50', '0', '4'],
  });
}

for (const c of cases) {
  try {
    const out = await runProgram(c.src, c.compiler);
    const ok = JSON.stringify(out) === JSON.stringify(c.expect);
    console.log(`${ok ? '✓' : '✗'} ${c.name}${c.compiler === 'bootstrap' ? '  [bootstrap]' : ''}`);
    if (!ok) { failed++; console.log('   expected:', c.expect); console.log('   got:     ', out); }
  } catch (e) {
    failed++;
    console.log(`✗ ${c.name} — threw: ${e.message}`);
  }
}
// Asking for more than 4 GiB stops the program; it must not start again at address 0.
{
  const module = await WebAssembly.compile(readFileSync(new URL('../public/wasm/sdev-seed.wasm', import.meta.url)));
  const none = () => 0;
  const vm = await WebAssembly.instantiate(module, { env: { host_say_i64: none, host_say_str: none, host_say_f64: none, host_fmath: none, host_read_file: none, host_write_file: none, host_http_get: none } });
  let stopped = false;
  try { vm.exports.alloc_str(-64); } catch { stopped = true; }
  console.log(`${stopped ? '✓' : '✗'} memory past 4 GiB stops the program`);
  if (!stopped) failed++;
}
for (const f of [MOD_A, MOD_B, TMP_M7]) {
  if (existsSync(f)) {
    try { unlinkSync(f); } catch { /* ignore */ }
  }
}
process.exit(failed);
