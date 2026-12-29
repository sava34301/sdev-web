// The native suite: each program and the exact output it must print on every
// native target. Shared by test-native.mjs (x86-64, and AArch64 with --target arm64).

import { ATTEMPT_EXIT_CASES } from './attempt-exit-cases.mjs';
import { DEEP_CALL_CASES } from './deep-call-cases.mjs';
import { GLOBAL_KIND_CASES } from './global-kind-cases.mjs';
import { DECIMAL_CASES } from './decimal-cases.mjs';
import { WHOLE_NUMBER_CASES } from './whole-number-cases.mjs';
import { JOIN_CASES } from './join-cases.mjs';
import { ORDER_CASES } from './order-cases.mjs';

export const CASES = [
  { name: 'say-int',   src: `say 42`, out: '42\n' },
  { name: 'arith',     src: `say 3 * 4 + 5`, out: '17\n' },
  { name: 'if-else',   src: `set x to 10\nif x > 5\n  say 1\nelse\n  say 0\nend`, out: '1\n' },
  { name: 'while',     src: `set i to 0\nwhile i < 3\n  say i\n  set i to i + 1\nend`, out: '0\n1\n2\n' },
  { name: 'fib10',     src: `to fib with n\n  if n < 2\n    return n\n  end\n  return fib(n - 1) + fib(n - 2)\nend\nsay fib(10)`, out: '55\n' },
  { name: 'say-str',   src: `say "hello"`, out: 'hello\n' },
  // Milestone 6c: strings, lists and builtins on the native track.
  { name: 'concat',    src: `say "a" + "b" + "c"`, out: 'abc\n' },
  { name: 'str-int',   src: `say "n=" + 7`, out: 'n=7\n' },
  { name: 'str-neg',   src: `say str(0 - 42)`, out: '-42\n' },
  { name: 'dialect-text', src: `say text(42)\nsay text("ahoy")\nsay str("ahoy")`, out: '42\nahoy\nahoy\n' },
  { name: 'dialect-len', src: `say len("ahoy")\nsay len([4, 5, 6])`, out: '4\n3\n' },
  { name: 'chr-ord',   src: `say chr(65)\nsay ord("AB", 1)`, out: 'A\n66\n' },
  { name: 'abs',       src: `say abs(0 - 5)\nsay abs(5)`, out: '5\n5\n' },
  { name: 'list-lit',  src: `set xs to [10, 20, 30]\nsay length(xs)\nsay xs[2]`, out: '3\n30\n' },
  { name: 'list-new',  src: `set xs to list_new(3)\nset xs[1] to 7\nsay xs[0]\nsay xs[1]\nsay length(xs)`, out: '0\n7\n3\n' },
  { name: 'str-len',   src: `say length("hello")`, out: '5\n' },
  { name: 'str-var',   src: `set s to "hi"\nset s to s + "!"\nsay s`, out: 'hi!\n' },
  { name: 'str-fn',    src: `to greet with n\n  return "hi " + str(n)\nend\nsay greet(3)`, out: 'hi 3\n' },
  // Milestone 6e: floats and math on the native track.
  { name: 'float-lit',   src: `say 3.5`, out: '3.5\n' },
  { name: 'float-arith', src: `say 1.5 + 2.25\nsay 10.0 / 4.0\nsay 2.5 * 2.0\nsay 1.0 - 2.5`, out: '3.75\n2.5\n5\n-1.5\n' },
  { name: 'float-mix',   src: `say 1 + 0.5\nsay 3.0 * 2`, out: '1.5\n6\n' },
  { name: 'float-cmp',   src: `if 1.5 < 2.0\n  say "lt"\nend\nif 2.5 >= 2.5\n  say "ge"\nend`, out: 'lt\nge\n' },
  { name: 'float-str',   src: `say "pi=" + 3.25`, out: 'pi=3.25\n' },
  { name: 'float-neg',   src: `set x to 2.5\nsay 0.0 - x`, out: '-2.5\n' },
  { name: 'sqrt',        src: `say sqrt(9.0)\nsay sqrt(2.0)`, out: '3\n1.4142135623730951\n' },
  { name: 'floor-ceil',  src: `say floor(2.7)\nsay ceil(2.1)\nsay floor(0.0 - 2.1)\nsay round(2.5)`, out: '2\n3\n-3\n2\n' },
  { name: 'exp-log',     src: `say log(1.0)\nsay exp(0.0)\nsay exp(1.0)`, out: '0\n1\n2.718281828459045\n' },
  { name: 'pow',         src: `say pow(2.0, 10.0)\nsay pow(9.0, 0.5)`, out: '1024\n3\n' },
  { name: 'trig',        src: `say sin(0.0)\nsay cos(0.0)`, out: '0\n1\n' },
  { name: 'num-parse',   src: `say num("3.5") + 1.0\nsay num("-2.25")`, out: '4.5\n-2.25\n' },
  { name: 'float-int',   src: `say int(3.9)\nsay int(0.0 - 3.9)`, out: '3\n-3\n' },
  { name: 'float-fn',    src: `to half with n\n  return n / 2.0\nend\nsay half(7.0)`, out: '3.5\n' },
  { name: 'random-rng',  src: `set r to random()\nif r >= 0.0\n  if r < 1.0\n    say "ok"\n  end\nend`, out: 'ok\n' },
  // Milestone 6d: string library, tomes and for-each on the native track.
  { name: 'upper-lower', src: `say upper("abC")\nsay lower("AbC")`, out: 'ABC\nabc\n' },
  { name: 'trim',        src: `say trim("  hi  ") + "|"`, out: 'hi|\n' },
  { name: 'contains',    src: `say contains("hello", "ell")\nsay contains("hello", "zz")`, out: '1\n0\n' },
  { name: 'index-of',    src: `say index_of("hello", "l")\nsay index_of("hello", "z")`, out: '2\n-1\n' },
  { name: 'substring',   src: `say substring("hello", 1, 3)`, out: 'ell\n' },
  { name: 'replace',     src: `say replace("a-b-c", "-", "+")`, out: 'a+b+c\n' },
  { name: 'split-join',  src: `set parts to split("a,b,c", ",")\nsay length(parts)\nsay parts[1]\nsay join(parts, "-")`, out: '3\nb\na-b-c\n' },
  { name: 'str-eq',      src: `set s to "ab"\nif s is "ab"\n  say 1\nend\nif s is not "ac"\n  say 2\nend`, out: '1\n2\n' },
  { name: 'min-max',     src: `say min(3, 7)\nsay max(3, 7)\nsay min(0 - 2, 5)`, out: '3\n7\n-2\n' },
  { name: 'tome-lit',    src: `set t to { name: "ada", age: 36 }\nsay t["name"]\nsay t["age"]\nsay length(t)`, out: 'ada\n36\n2\n' },
  { name: 'tome-set',    src: `set t to tome_new()\nset t["a"] to 1\nset t["a"] to 2\nsay t["a"]\nsay length(t)\nsay has(t, "a")\nsay has(t, "b")`, out: '2\n1\n1\n0\n' },
  { name: 'tome-keys',   src: `set t to { a: 1, b: 2 }\nsay join(keys(t), ",")\nset vs to values(t)\nsay vs[1]`, out: 'a,b\n2\n' },
  { name: 'foreach',     src: `set total to 0\nfor each x in [1, 2, 3]\n  set total to total + x\nend\nsay total`, out: '6\n' },
  { name: 'split-more',  src: `say join(split("abc", ""), ".")\nsay length(split("", ""))\nsay length(split("", ","))\nsay join(split(",,a,", ","), "-")\nsay join(split("aXYbXXYc", "XY"), "|")\nsay join(split("abaaba", "aba"), "|")\nsay join(split("a", "abc"), "|")\nsay replace("a--b----c", "--", "+")\nsay replace("abc", "", "-")`, out: 'a.b.c\n0\n1\n--a-\na|bX|c\n||\na\na+b++c\nabc\n' },
  { name: 'foreach-str', src: `for each w in split("a b", " ")\n  say w\nend`, out: 'a\nb\n' },
  { name: 'foreach-tome',src: `set t to { a: 1, b: 2 }\nfor each k in t\n  say k\nend`, out: 'a\nb\n' },
  { name: 'list-loop', src: `set xs to [1, 2, 3]\nset i to 0\nset t to 0\nwhile i < length(xs)\n  set t to t + xs[i]\n  set i to i + 1\nend\nsay t`, out: '6\n' },
  // Milestone 6f: function values, closures, kinds, errors, break/continue.
  { name: 'ref-call',    src: `to twice with n\n  return n * 2\nend\nset f to ref twice\nsay call f(21)`, out: '42\n' },
  { name: 'ref-str',     src: `to hi with n\n  return "hi " + str(n)\nend\nset f to ref hi\nsay call f(3)`, out: 'hi 3\n' },
  { name: 'lambda',      src: `set add to make with a b\n  return a + b\nend\nsay call add(2, 3)`, out: '5\n' },
  { name: 'closure',     src: `set n to 10\nset addn to make with x capture n\n  return x + n\nend\nsay call addn(5)`, out: '15\n' },
  { name: 'closure-two', src: `set p to 2\nset q to 3\nset f to make with x capture p q\n  return x * p + q\nend\nsay call f(4)`, out: '11\n' },
  { name: 'kind-basic',  src: `kind Counter\n  to bump with self\n    set self.n to self.n + 1\n    return self.n\n  end\nend\nset c to new Counter\nset c.n to 0\nsay c.bump()\nsay c.bump()`, out: '1\n2\n' },
  { name: 'kind-str',    src: `kind Greeter\n  to greet with self\n    return "hello " + self.who\n  end\nend\nset g to new Greeter\nset g.who to "ada"\nsay g.greet()`, out: 'hello ada\n' },
  { name: 'kind-args',   src: `kind Adder\n  to plus with self a b\n    return a + b\n  end\nend\nset a to new Adder\nsay a.plus(2, 5)`, out: '7\n' },
  { name: 'inherit',     src: `kind Animal\n  to speak with self\n    return "..."\n  end\n  to tag with self\n    return "animal"\n  end\nend\nkind Dog extends Animal\n  to speak with self\n    return "woof"\n  end\nend\nset d to new Dog\nsay d.speak()\nsay d.tag()`, out: 'woof\nanimal\n' },
  { name: 'super',       src: `kind A\n  to name with self\n    return "A"\n  end\nend\nkind B extends A\n  to name with self\n    return "B<" + super.name() + ">"\n  end\nend\nset b to new B\nsay b.name()`, out: 'B<A>\n' },
  { name: 'attempt',     src: `attempt\n  throw "boom"\n  say "unreachable"\nrescue err\n  say "caught " + err\nend\nsay "after"`, out: 'caught boom\nafter\n' },
  { name: 'attempt-ok',  src: `attempt\n  say "body"\nrescue err\n  say "no"\nend\nsay "done"`, out: 'body\ndone\n' },
  { name: 'throw-fn',    src: `to boom with n\n  throw "bad " + str(n)\nend\nattempt\n  say boom(7)\nrescue e\n  say e\nend`, out: 'bad 7\n' },
  { name: 'break',       src: `set i to 0\nwhile i < 10\n  if i is 3\n    break\n  end\n  say i\n  set i to i + 1\nend`, out: '0\n1\n2\n' },
  { name: 'continue',    src: `for each x in [1, 2, 3, 4]\n  if x is 2\n    continue\n  end\n  say x\nend`, out: '1\n3\n4\n' },

  ...DEEP_CALL_CASES.map((c) => ({ name: c.name, src: c.src, out: c.out.join('\n') + '\n' })),
  ...ATTEMPT_EXIT_CASES.map((c) => ({ name: c.name, src: c.src, out: c.out.join('\n') + '\n' })),
  ...GLOBAL_KIND_CASES.filter((c) => !c.vmOnly).map((c) => ({ name: c.name, src: c.src, out: c.out.join('\n') + '\n', noProbes: c.noProbes })),
  ...DECIMAL_CASES.map((c) => ({ name: c.name, src: c.src, out: c.out.join('\n') + '\n' })),

  // Milestone 6g: host file I/O and modules on the native track.
  { name: 'file-io',      src: `say write_file("t.txt", "hello")\nsay read_file("t.txt")\nsay length(read_file("t.txt"))`, out: '1\nhello\n5\n' },
  { name: 'file-missing', src: `say length(read_file("nope.txt"))\nsay file_exists("nope.txt")`, out: '0\n0\n' },
  { name: 'file-exists',  src: `set ok to write_file("a.txt", "x")\nsay file_exists("a.txt")`, out: '1\n' },
  { name: 'file-roundtrip', src: `set body to "line1\\nline2"\nsay write_file("b.txt", body)\nfor each l in split(read_file("b.txt"), "\\n")\n  say l\nend`, out: '1\nline1\nline2\n' },
  { name: 'stdin-input',  src: `set name to input()\nsay "hi " + name`, stdin: 'ada\n', out: 'hi ada\n' },
  // Milestone 6h: process / OS layer on the native track.
  { name: 'args',        src: `set a to args()\nsay length(a)\nfor each x in a\n  say x\nend`, argv: ['one', 'two'], out: '2\none\ntwo\n' },
  { name: 'env-var',     src: `say env("SDEV_TEST_VAR")\nsay length(env("SDEV_NOPE_VAR"))`, env: { SDEV_TEST_VAR: 'hello' }, out: 'hello\n0\n' },
  { name: 'exit-code',   src: `say "bye"\nexit(3)\nsay "never"`, status: 3, out: 'bye\n' },
  { name: 'now-ms',      src: `set t to now_ms()\nif t > 1000000000000\n  say "ok"\nend`, out: 'ok\n' },
  { name: 'sleep-ms',    src: `set a to now_ms()\nsleep_ms(30)\nif now_ms() - a >= 25\n  say "slept"\nend`, out: 'slept\n' },
  { name: 'append-file', src: `say write_file("c.txt", "a")\nsay append_file("c.txt", "b")\nsay read_file("c.txt")`, out: '1\n1\nab\n' },
  { name: 'say-err',     src: `say_err("warn")\nsay "out"`, out: 'out\n', stderr: 'warn\n' },
  { name: 'use-module',   src: `use "m.sdev"\nsay double(21)`, mods: { 'm.sdev': 'to double with n\n  return n * 2\nend\n' }, out: '42\n' },

  // Milestone 6i: sequence + numeric library on the native track.
  { name: 'range',       src: `set r to range(4)\nsay length(r)\nfor each i in r\n  say i\nend`, out: '4\n0\n1\n2\n3\n' },
  { name: 'sum',         src: `say sum(range(5))\nsay sum([3, 4, 5])`, out: '10\n12\n' },
  { name: 'i2f-f2i',     src: `say i2f(7)\nsay f2i(3.9)\nsay f2i(-3.9)`, out: '7\n3\n-3\n' },
  { name: 'fabs-fneg',   src: `say fabs(-2.5)\nsay fneg(2.5)\nsay fabs(2.5)`, out: '2.5\n-2.5\n2.5\n' },
  { name: 'tan',         src: `set t to tan(0.0)\nsay t`, out: '0\n' },
  { name: 'fbyte',       src: `say fbyte(1.0, 7)\nsay fbyte(1.0, 0)`, out: '63\n0\n' },
  // Floats print and compute exactly as on the seed VM: these cases have no
  // `out`; the expected text is what bin/sdevhost.mjs prints for the same v2
  // program (runtime-float.sdev is compiled in, as on bare metal).
  { name: 'float-digits', hosted: true, src: `say fsqrt(2.0)\nsay 0.1 + 0.2\nsay 1.0 / 3.0\nsay 100.0\nsay 0.0 - 2.5\nsay 123456789.125\nsay 0.000001\nsay 0.0000001\nsay 0.00001234` },
  { name: 'float-exponents', hosted: true, src: `say 100000000000000000000.0\nsay 1000000000000000000000.0\nsay 123456789012345680000.0\nsay 1.7976931348623157 * 10000000000000000000000.0\nsay 0.1 * 0.00000000000000000001\nsay 9007199254740993.0` },
  { name: 'float-special', hosted: true, src: `say 1.0 / 0.0\nsay 0.0 - 1.0 / 0.0\nsay 0.0 / 0.0\nsay 0.0 - 0.0\nsay i2f(4294967296)` },
  { name: 'float-text', hosted: true, src: `say str(2.5) + "!"\nsay "x=" + 0.75\nsay str(fsqrt(3.0))\nsay [1.5, 2.0][0]\nset xs to [0.5, 2.25]\nsay xs[1]` },
  { name: 'float-math', hosted: true, src: `say fsin(1.0)\nsay fcos(0.0 - 3.0)\nsay ftan(1.0)\nsay fsin(1000000.0)\nsay fexp(1.0)\nsay fexp(100.0)\nsay flog(10.0)\nsay flog(0.001)\nsay fpow(2.0, 0.5)\nsay fpow(10.0, 0.0 - 7.0)\nsay ftan(1.5707963267948966)` },
  { name: 'float-num', hosted: true, src: `say num("3.25") * 2.0\nsay num("  42")\nsay num("-0.125")\nsay num("7.") + 0.5` },
  { name: 'float-loop', hosted: true, src: `set acc to 1.0\nset i to 0\nwhile i < 40\n  set acc to acc * 7.3\n  say acc\n  set acc to acc / 2.9\n  say fsin(acc)\n  set i to i + 1\nend` },

  // Backend-neutral checks the AArch64 translation leans on: far frame
  // offsets, 64-bit constants, signed division and the runtime's own maths.
  { name: 'div-mod',     src: `say 17 / 5\nsay 17 % 5\nsay (0 - 17) / 5\nsay (0 - 17) % 5`, out: '3\n2\n-3\n-2\n' },
  { name: 'big-int',     src: `say 9000000000 + 1\nsay 0 - 70000`, out: '9000000001\n-70000\n' },
  { name: 'many-locals', src: `to many with a\n  set v0 to a + 0\n  set v1 to a + 1\n  set v2 to a + 2\n  set v3 to a + 3\n  set v4 to a + 4\n  set v5 to a + 5\n  set v6 to a + 6\n  set v7 to a + 7\n  set v8 to a + 8\n  set v9 to a + 9\n  set v10 to a + 10\n  set v11 to a + 11\n  set v12 to a + 12\n  set v13 to a + 13\n  set v14 to a + 14\n  set v15 to a + 15\n  set v16 to a + 16\n  set v17 to a + 17\n  set v18 to a + 18\n  set v19 to a + 19\n  set v20 to a + 20\n  set v21 to a + 21\n  set v22 to a + 22\n  set v23 to a + 23\n  set v24 to a + 24\n  set v25 to a + 25\n  set v26 to a + 26\n  set v27 to a + 27\n  set v28 to a + 28\n  set v29 to a + 29\n  set v30 to a + 30\n  set v31 to a + 31\n  set v32 to a + 32\n  set v33 to a + 33\n  set v34 to a + 34\n  set v35 to a + 35\n  set v36 to a + 36\n  set v37 to a + 37\n  set v38 to a + 38\n  set v39 to a + 39\n  return v0 + v39\nend\nsay many(1)`, out: '41\n' },
  { name: 'deep-rec',    src: `to fib with n\n  if n < 2\n    return n\n  end\n  return fib(n - 1) + fib(n - 2)\nend\nsay fib(22)`, out: '17711\n' },
  { name: 'float-lib',   hosted: true, src: `say fsin(1.0)\nsay fcos(2.0)\nsay ftan(1.0)\nsay fexp(2.5)\nsay flog(10.0)\nsay fpow(2.0, 0.5)\nsay fpow(1.5, 3.0)\nsay fsqrt(10.0)` },
  // the names that only native programs know
  { name: 'float-math',  src: `say floor(sin(1.0) * 1000000.0)\nsay floor(cos(2.0) * 1000000.0)\nsay floor(tan(1.0) * 1000000.0)\nsay floor(exp(2.5) * 1000000.0)\nsay floor(log(10.0) * 1000000.0)\nsay pow(2.0, 0.5)\nsay pow(1.5, 3.0)\nsay sqrt(10.0)`, out: '841470\n-416147\n1557407\n12182493\n2302585\n1.4142135623730951\n3.375\n3.1622776601683795\n' },
  { name: 'hash-in-str', src: `say "a # b"\nsay "#" + "x"`, out: 'a # b\n#x\n' },
  { name: 'float-big',   src: `say 123456.789 * 1000.0\nsay 0.000001 + 0.0`, out: '123456789\n0.000001\n' },
  // a function's own list is not the program-wide list of the same name
  { name: 'own-list-name', src: `set known to [0, 0]\nto keep with h\n  set box to mklist(3)\n  set box[1] to h\n  set known[0] to box\n  return 1\nend\nto kept with n\n  set box to known[0]\n  return box[n]\nend\nto same with x\n  return x\nend\nset box to [same({"id": 3}), same({"id": 4})]\nset box[1] to same({"id": 1})\nsay keep([5, 6])\nset l to kept(1)\nsay l[1]`, out: '1\n6\n' },
  { name: 'own-text-name', src: `set names to ["a", "b"]\nset out to "x"\nto total with n\n  set names to mklist(3)\n  set names[1] to n\n  set out to names[1] + 1\n  return out\nend\nsay total(4)\nsay names[1] + out`, out: '5\nbx\n' },
  ...WHOLE_NUMBER_CASES.map((c) => ({ name: c.name, src: c.src, out: c.out.join('\n') + '\n' })),
  ...JOIN_CASES.filter((c) => !c.vmOnly).map((c) => ({ name: c.name, src: c.src, out: c.out.join('\n') + '\n' })),
  // everything inside a line happens from left to right
  ...ORDER_CASES.map((c) => ({ name: c.name, src: c.src, out: c.out.join('\n') + '\n' })),
  // What a function takes for a text may be a number when it runs: then it is the
  // text that number is written as, and has the length 0.
  { name: 'text-functions-given-numbers', src: `to show with v
  say v
  say upper(v) + lower(v) + trim(v) + "|" + v + concat(v, v)
  say length(v)
  say ord(v, 0)
  say contains(v, "1") + index_of(v, "2") * 10
  say contains("a712b", v)
  say join(split(v, "1"), "/") + join(split("a712b", v), "/")
  say replace(v, "7", "x") + replace("a712b", v, "y") + replace("a.b", ".", v)
  say substring(v, 0, 2)
  say int(v) + int(num(v))
  say join(["p", v, "q", v], "-") + join(["p", "q"], v)
  say text(v) is "712"
  say has({"712": 1}, v)
  say file_exists(v)
  return 0
end
show("abc1")
show(712)
show(-5)
show("")
show(4200000)
show(2000000000)`, out: 'abc1\nABC1abc1abc1|abc1abc1abc1\n4\n97\n-9\n0\nabc/a712b\nabc1a712baabc1b\nab\n0\np-abc1-q-abc1pabc1q\n0\n0\n0\n'
    + '712\n712712712|712712712\n0\n55\n21\n1\n7/2a/b\nx12ayba712b\n71\n1424\np-712-q-712p712q\n1\n1\n0\n'
    + '-5\n-5-5-5|-5-5-5\n0\n45\n-10\n0\n-5a712b\n-5a712ba-5b\n-5\n-10\np--5-q--5p-5q\n0\n0\n0\n'
    + '\n|\n0\n0\n-10\n1\na/7/1/2/b\na712bab\n\n0\np--q-pq\n0\n0\n0\n'
    + '4200000\n420000042000004200000|420000042000004200000\n0\n52\n10\n0\n4200000a712b\n4200000a712ba4200000b\n42\n8400000\np-4200000-q-4200000p4200000q\n0\n0\n0\n'
    + '2000000000\n200000000020000000002000000000|200000000020000000002000000000\n0\n50\n0\n0\n2000000000a712b\n2000000000a712ba2000000000b\n20\n4000000000\np-2000000000-q-2000000000p2000000000q\n0\n0\n0\n' },
  { name: 'own-texts-are-no-numbers', src: `to sizes with v
  return length(v) * 10 + ord(v, 0) - ord("0", 0)
end
say sizes("1")
say sizes("12345678901234567890")
say sizes(4194304 + 4096)
set i to 4194000
set wrong to 0
while i < 4300000
  if upper(sizes_of(i)) is not str(i)
    set wrong to wrong + 1
  end
  set i to i + 1
end
say wrong < 100
to sizes_of with v
  return trim(v)
end
say sizes_of(" x ")`, out: '11\n201\n4\n1\nx\n' },
  // words: only the low 32 bits count, and shifts by a changing number
  { name: 'bits-words', src: `to turn with x n\n  return _low(_or(_shl(x, n), _shr(_low(x), 32 - n)))\nend\nsay _and(turn(305419896, 8), 65535)\nsay _and(_rot(305419896, 8), 65535)\nsay _shr(_xor(305419896, 65535), 16)\nsay _and(_high(2000000000, 2000000000), 65535)\nsay _word("abcdefgh", 2)\nsay _bytes([1684234849], 4)`, out: '30738\n30738\n4660\n56014\n1717920867\nabcd\n' },
  // bytes: copying what overlaps repeats it; how far two places agree
  { name: 'bytes-move', src: `set l to mklist(16)\nset job to [0, 0, 3, "abcdefghijklmnopqrstuvw", 1, 8]\n_move(l, job)\nset job[3] to l\nset job[4] to 4\nset job[0] to 3\nset job[2] to 7\nset job[5] to 3\n_move(l, job)\nset job[0] to 10\nset job[1] to 0\nset job[2] to 10\nset job[5] to 8\n_move(l, job)\nset t to _bytes(l, 20)\nsay t\nsay _same("one two three one two there padding", [0, 14, 12])\nsay _same("aaaaaaaaaaaaaaaaaaaaaaaaaaaa", [0, 1, 20])\nsay _same("ab ac padding", [0, 3, 3])`, out: 'abcabcabcaabcabcabca\n10\n20\n1\n' },
];
