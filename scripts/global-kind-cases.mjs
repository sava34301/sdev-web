// Functions and closures reading program-wide names. A function knows such a
// name as text (or as a decimal) when every top-level assignment gives it
// that kind, so `+`, `is`, `say` and `length` treat it like the top level
// does.
//
// Shared by test-wasm-runtime.mjs (reference and self-hosted compilers, which
// must also agree byte for byte) and test-native.mjs (through
// native-cases.mjs). `out` is one entry per printed line. `vmOnly` marks a
// program native code does not run yet, `noProbes` one that test-inside.ts leaves
// alone, as it reads more items at the top level.

export const GLOBAL_KIND_CASES = [
  {
    name: 'global-text-join',
    src: `set c to "abc"
set f to "de"
to go
  say c + f
  say length(c + f)
  return 0
end
go()`,
    out: ['abcde', '5'],
  },
  {
    // Where the function stands in the file makes no difference.
    name: 'global-text-function-first',
    src: `to go
  say c + "!" + c
  return c
end
set c to "abc"
say go() + go()`,
    out: ['abc!abc', 'abc!abc', 'abcabc'],
  },
  {
    // The two texts are equal but not the same piece of memory.
    name: 'global-text-is',
    src: `set a to "ab" + "c"
set b to "a" + "bc"
set d to "abd"
to same
  if a is b
    say "same"
  end
  if a is not b
    say "wrong"
  end
  if a is not d
    say "other"
  end
  return 0
end
same()`,
    out: ['same', 'other'],
  },
  {
    name: 'global-text-say-str',
    src: `set c to "x"
to go
  say c
  say str(c)
  say text(c) + upper(c)
  return 0
end
go()`,
    out: ['x', 'x', 'xX'],
  },
  {
    name: 'global-decimal',
    src: `set a to 1.5
set b to 2.25
to half with x
  return x / 2.0
end
to go
  say a + b
  say a * b
  if a < b
    say "less"
  end
  if a is not b
    say "differ"
  end
  say half(b)
  return a
end
say go()`,
    out: ['3.75', '3.375', 'less', 'differ', '1.125', '1.5'],
  },
  {
    // A text that comes from functions, through more than one name.
    name: 'global-text-from-functions',
    src: `to last
  return b + b
end
to first
  return a + "-"
end
set a to "s"
set b to first()
set c to last()
to show
  say c + a
  return 0
end
show()`,
    out: ['s-s-s'],
  },
  {
    // The later assignments depend on the function that reads the name.
    name: 'global-text-grows',
    src: `set log to ""
to add with line
  return log + line + ";"
end
set log to add("a")
set log to add("b")
to show
  say log + log
  return 0
end
show()`,
    out: ['a;b;a;b;'],
  },
  {
    name: 'global-decimal-grows',
    src: `set t to 0.5
to twice
  return t * 2.0
end
set t to twice()
set t to twice()
to show
  say t + 0.25
  return 0
end
show()`,
    out: ['2.25'],
  },
  {
    name: 'global-text-loop-and-rescue',
    src: `for each w in split("a,b", ",")
  say w
end
attempt
  throw "boom"
rescue e
  say e
end
to go
  say w + w
  say e + "!" + e
  return 0
end
go()`,
    out: ['a', 'b', 'boom', 'bb', 'boom!boom'],
  },
  {
    name: 'global-text-closures',
    src: `set early to make
  return c + c
end
set c to "ab"
set late to make
  return length(c + c)
end
to inner
  set g to make
    return length(c + "!")
  end
  return call g()
end
say length(call early())
say call late()
say inner()`,
    out: ['4', '4', '3'],
  },
  {
    name: 'global-text-method',
    src: `set c to "x"
kind K
  to m with self
    return c + c
  end
end
set k to new K()
say k.m()`,
    out: ['xx'],
  },
  {
    // Parameters and locals of the same name are not the program-wide text.
    name: 'global-text-shadowed',
    src: `set c to "abc"
to param with c
  return c + c
end
to local
  set c to 4
  return c + c
end
say param(4)
say local()
say c`,
    out: ['8', '8', 'abc'],
  },
  {
    // A number first and a text later: functions add, as they always did.
    name: 'global-mixed-number-then-text',
    src: `set c to 5
to go
  return c + 1
end
say go()
set c to "x"
say length(c)`,
    out: ['6', '1'],
    vmOnly: true,
  },
  {
    // The second name is mixed only because the first one is.
    name: 'global-mixed-through-functions',
    src: `set a to "x"
set a to 5
to one
  return a
end
set b to "y"
set b to one()
to two
  return b
end
say two() + 1`,
    out: ['6'],
    vmOnly: true,
  },
  {
    name: 'global-mixed-list',
    src: `set a to ""
set a to [1, 2]
to size
  return length(a)
end
say size()
say a[1]`,
    out: ['2', '2'],
  },
  // Items of program-wide lists and tomes.
  {
    // A plain list of texts, at the top level and in a function.
    name: 'global-items-text-list',
    src: `set w to ["a", "b"]
say w[0] + w[1]
for each x in w
  say x
end
to go
  say w[1] + w[0]
  for each y in w
    say y + "!"
  end
  if w[0] is "a"
    say "same"
  end
  return w[1]
end
say go()`,
    out: ['ab', 'a', 'b', 'ba', 'a!', 'b!', 'same', 'b'],
  },
  {
    name: 'global-items-split',
    src: `to go
  return w[0] + "-" + w[1]
end
set w to split("a b", " ")
say go()`,
    out: ['a-b'],
  },
  {
    name: 'global-items-text-tome',
    src: `set t to {"a": "x", "b": "y"}
to go
  say t["a"] + t["b"]
  for each k in keys(t)
    say k + t[k]
  end
  for each v in values(t)
    say v + v
  end
  return t["b"]
end
say go()`,
    out: ['xy', 'ax', 'by', 'xx', 'yy', 'y'],
  },
  {
    name: 'global-items-decimals',
    src: `set w to [1.5, 2.5]
set t to {"a": 0.25, "b": 0.5}
to go
  say w[0] + w[1]
  say t["a"] + t["b"]
  return w[1]
end
say go()`,
    out: ['4', '0.75', '2.5'],
  },
  {
    // Filled at the top level and in a function, only ever with texts.
    name: 'global-items-filled',
    src: `set t to {}
set t["a"] to "x"
to put with v
  set t["b"] to v + "!"
  return 0
end
to go
  say t["a"] + t["b"]
  return 0
end
put("q")
go()`,
    out: ['xq!'],
  },
  {
    // Handing it to a function that only reads keeps what is known.
    name: 'global-items-passed-to-reader',
    src: `set w to ["a", "b"]
to count with xs
  return length(xs)
end
to go
  return w[0] + w[1]
end
say count(w)
say go()`,
    out: ['2', 'ab'],
  },
  {
    // Numbers in between: functions keep adding, as they always did.
    name: 'global-items-mixed',
    src: `set t to {"name": "x", "age": 5}
to go
  return t["age"] + 1
end
say go()`,
    out: ['6'],
  },
  {
    name: 'global-items-text-replaced',
    src: `set w to ["a", "b"]
to put
  set w[1] to 7
  return 0
end
to go
  return w[1] + 1
end
put()
say go()`,
    out: ['8'],
    vmOnly: true,
  },
  {
    // Each tome gets a number under another name: as a parameter, as a second
    // name and in a closure.
    name: 'global-items-changed-elsewhere',
    src: `set t to {"a": "x"}
set u to {}
set h to {"a": "x"}
to put with d
  set d["n"] to 5
  return 0
end
to via with d
  return put(d)
end
to go
  return t["n"] + u["n"] + h["n"]
end
via(t)
set other to u
set other["n"] to 6
set u["a"] to "x"
set fill to make
  set h["n"] to 7
  return 0
end
call fill()
say go()`,
    out: ['18'],
  },
  {
    // A missing entry is 0, whatever the others are.
    name: 'global-items-missing',
    src: `set t to {"a": "x"}
to go with k
  if t[k] is 0
    return "none"
  end
  return t[k]
end
say go("a")
say go("zz")`,
    out: ['x', 'none'],
  },
  // Tomes that hold texts and numbers together.
  {
    name: 'mixed-tome-literal',
    src: `set t to {name: "Ana", "age": 5, "height": 1.5}
say t["age"]
set t["age"] to t["age"] + 1
say t["age"]
say t["height"] + 0.5
say "I am " + t["name"]
if t["age"] > 5
  say "older"
end`,
    out: ['5', '6', '2', 'I am Ana', 'older'],
  },
  {
    name: 'mixed-tome-in-function',
    src: `to go with n
  set t to {"name": "x", "age": 5}
  if n is 0
    return t["age"]
  end
  return go(n - 1)
end
say go(2) + 1`,
    out: ['6'],
  },
  {
    // The same key holds a number here and a text there: it stays a text.
    name: 'mixed-tome-key-of-two-kinds',
    src: `set a to {"n": "x", "v": 5}
set b to {"n": "y", "v": "five"}
say b["v"]
say a["n"]`,
    out: ['five', 'x'],
  },
  {
    // A text may land under any key, also through another name.
    name: 'mixed-tome-changing-key',
    src: `to put with d k
  set d[k] to "text"
  return 0
end
set t to {"n": "x", "v": 5}
put(t, "v")
say t["v"]`,
    out: ['text'],
    vmOnly: true,
  },
  {
    // A guess that is withdrawn must not live on in a function that calls
    // itself.
    name: 'withdrawn-guess-in-recursion',
    src: `set g to {"k": "x", "j": 4}
to go with n
  if n is 0
    return g["j"]
  end
  return go(n - 1)
end
say go(2)`,
    out: ['4'],
  },
  {
    // The kinds of "j" and "k" depend on each other and never settle.
    name: 'mixed-tome-guesses-that-flip',
    src: `to work
  set b["k"] to b["j"]
  set a["k"] to "a"
  return a["j"]
end
set a to {"k": "a", "j": 5}
set b to {"k": "aa", "j": "a"}
set c to {"k": "bc", "j": "bc"}
set c["j"] to 2.25
set a["j"] to a["j"] + 7
work()
say c["k"] + c["k"]`,
    out: ['bcbc'],
    vmOnly: true,   // test:inside would read "j", which holds both kinds
  },
  // ---- keys only known at run time -------------------------------------------
  {
    name: 'mixed-tome-every-item',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
for each k in keys(t)
  say t[k]
  say k + ": " + t[k]
end
for each v in values(t)
  say v
end`,
    out: ['Ana', 'name: Ana', '5', 'age: 5', '1.5', 'h: 1.5', 'Ana', '5', '1.5'],
  },
  {
    name: 'mixed-tome-changing-key-uses',
    src: `set t to {"name": "Ana", "age": 5}
set k to "age"
set who to "name"
say t[k] + 1
say 2 + t[k] * 2
say str(t[k]) + "!"
say t[who] + t[k]
say t[k] is 5
say t[who] is "Ana"
say t[who] is t[k]
say t[who] is not "Ana"
say t[k] is 5 or more
say t["gone"] is 0
set none to "gone"
say t[none] is 0
set t[k] to t[k] + 1
say t[k]`,
    out: ['6', '12', '5!', 'Ana5', '1', '1', '0', '0', '1', '1', '1', '6'],
  },
  {
    // A name that holds a number first and such items later.
    name: 'mixed-tome-changing-key-total',
    src: `set t to {"name": "x", "a": 5, "h": 1.5}
set total to 0
for each k in keys(t)
  if k is not "name"
    set total to total + t[k]
  end
end
say total
say "sum " + total
set v to "start"
for each k in ["name", "a"]
  set v to t[k]
  say v
end
set v to 3
say v * 2`,
    out: ['6.5', 'sum 6.5', 'x', '5', '6'],
  },
  {
    // The name `digits` is also used by the functions the compiler adds, and
    // filling a list by number does not put a text under an unknown key.
    name: 'mixed-tome-changing-key-in-function',
    src: `set digits to ["p", "q"]
to show with k
  set t to {"name": "Ana", "age": 5, "h": 2.25}
  set seen to mklist(2)
  set i to 0
  while i < 2
    set seen[i] to k
    set i to i + 1
  end
  set v to t[k]
  say v
  say "is " + v
  for each w in values(t)
    say w
  end
  return 0
end
show("h")
say digits[1]`,
    out: ['2.25', 'is 2.25', 'Ana', '5', '2.25', 'q'],
  },
  {
    // Both sides are worked out from left to right, each once.
    name: 'mixed-tome-changing-key-order',
    src: `set t to {"name": "Ana", "age": 5}
to key with n
  say n
  return "age"
end
to two with n
  say n
  return 2
end
say t[key(1)] + two(2)
say two(3) is t[key(4)]`,
    out: ['1', '2', '7', '3', '4', '0'],
  },
  {
    // Adding a number leaves the kind of an item as it is, whatever its key.
    name: 'mixed-tome-changing-key-bump',
    src: `set t to {"name": "Ana", "age": 5}
set k to "age"
to bump with k
  set t[k] to t[k] + 1
  return 0
end
bump("age")
say t["age"]
say t[k]`,
    out: ['6', '6'],
  },
  {
    // Items with a kind only known at run time, put into a list or tome and read
    // back: the kind is noted when they go in.
    name: 'mixed-items-in-list',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
set w to [t[k], 2, 2.5, "z", t[n]]
for each x in w
  say x
end
say w[0] + w[1]
say w[4] + w[1]`,
    out: ['5', '2', '2.5', 'z', 'Ana', '7', 'Ana2'],
  },
  {
    // The kind an item had, not the one its new key stands for.
    name: 'mixed-items-under-swapped-keys',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
set u to {"age": t[n], "name": t[k]}
say u["age"]
say u["name"]
say t["age"] + 1
say t["name"]
for each v in values(u)
  say v
end
for each v in values(t)
  say v
end`,
    out: ['Ana', '5', '6', 'Ana', 'Ana', '5', 'Ana', '5', '1.5'],
  },
  {
    name: 'mixed-items-set-in-list',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
set w to ["a", "b"]
set w[0] to t[k]
say w[0]
say w[1]
set w[0] to "q"
say w[0]
set w[1] to 8
say w[1]`,
    out: ['5', 'b', 'q', '8'],
  },
  {
    name: 'mixed-tome-copied',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
set u to {}
for each q in keys(t)
  set u[q] to t[q]
end
say u["age"]
say u["name"]
for each q in keys(u)
  say q + u[q]
end
for each v in values(u)
  say v
end
set u[k] to u[k] + 1
say u[k]
say u["age"] * 2`,
    out: ['5', 'Ana', 'nameAna', 'age5', 'h1.5', 'Ana', '5', '1.5', '6', '12'],
  },
  {
    name: 'mixed-tome-copied-under-other-keys',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
set u to {}
set last to "name"
for each q in ["age", "h", "name"]
  set u[last] to t[q]
  set last to q
end
for each q in keys(u)
  say q + "=" + u[q]
end
say u["age"]
say t["age"] + 1`,
    out: ['name=5', 'age=1.5', 'h=Ana', '1.5', '6'],
  },
  {
    name: 'mixed-tome-copied-in-function',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
to work with a
  set s to {"name": "Bo", "age": 7}
  set u to {}
  for each q in keys(s)
    set u[q] to s[q]
  end
  for each q in keys(u)
    say u[q]
  end
  say u["age"] + 1
  set z to {"a": s[a]}
  say z["a"]
  return 0
end
work("age")
work("name")`,
    out: ['Bo', '7', '8', '7', 'Bo', '7', '8', 'Bo'],
  },
  {
    // Built-ins that take texts.
    name: 'mixed-items-as-text-arguments',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
say concat("a", t[k])
say concat(t[n], t[d])
say upper(t[k])
say upper(t[n])
say contains(t[n], "n")
say replace(t[n], "n", t[k])
say int(t[k]) + 1`,
    out: ['a5', 'Ana1.5', '5', 'ANA', '1', 'A5a', '6'],
  },
  {
    name: 'mixed-list-read-in-function',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
to show
  for each x in w
    say x
  end
  say w[0]
  return 0
end
set w to [t[k], t[n]]
show()`,
    out: ['5', 'Ana', '5'],
  },
  {
    // The list itself holds plain values, so other functions can use it.
    name: 'mixed-list-handed-on',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
to first with xs
  return xs[0] + 1
end
set w to [t[k], t[k]]
say first(w)
say w[0]`,
    out: ['6', '5'],
  },
  {
    name: 'mixed-list-item-returned',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
to g
  return w[0]
end
set w to [t[k], 5]
say w[1]
say g()`,
    out: ['5', '5'],
  },
  {
    name: 'mixed-tome-copied-original-unchanged',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
set u to {}
for each q in keys(t)
  set u[q] to t[q]
end
say t["h"] * 2.0
say t["age"] * 2
say u["h"]
say u[k]`,
    out: ['3', '10', '1.5', '5'],
  },
  {
    // What was noted no longer counts once something else is there.
    name: 'mixed-items-replaced',
    src: `set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set d to "h"
to change with xs
  set xs[0] to "new"
  return 0
end
set w to [t[k], t[n]]
say length(w)
set u to {"a": t[k]}
change(w)
set u["a"] to t[n]
say u["a"]`,
    out: ['2', 'Ana'],
  },
  {
    // What a function returns keeps its kind when one of its results is an item with a
    // kind only known at run time, and the kinds of the others are known.
    name: 'mixed-item-returned',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with a
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  return s[a]
end
say g(k)
say g(n)
say g(h)
say g("name") + "!"
say g(k) + 1
say g(n) is "Bo"
say g(k) is 7`,
    out: ['7', 'Bo', '2.5', 'Bo!', '8', '1', '1'],
  },
  {
    name: 'mixed-list-item-returned-by-place',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with i
  return w[i]
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
set w to [t[k], "b", t[h], t[n]]
say g(0)
say g(1)
say g(2)
say g(3)`,
    out: ['5', 'b', '1.5', 'Ana'],
  },
  {
    name: 'mixed-item-returned-or-literal',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with a
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  if a is "x"
    return "none"
  end
  if a is "y"
    return 3
  end
  if a is "z"
    return 0.5
  end
  return s[a]
end
for each q in ["x", "y", "z", "name", "age", "h"]
  say g(q)
end`,
    out: ['none', '3', '0.5', 'Bo', '7', '2.5'],
  },
  {
    name: 'mixed-item-returned-or-nothing',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with a
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  if a is not "x"
    return s[a]
  end
end
say g("x")
say g(n)
say g("x") + 1`,
    out: ['0', 'Bo', '1'],
  },
  {
    name: 'mixed-item-returned-twice',
    src: `set k to "age"
set n to "name"
set h to "h"
to f with a
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  return s[a]
end
to g with a
  return f(a)
end
to m with a
  return g(a) + 1
end
say g(k)
say g(n)
say m(k)
say m(n)`,
    out: ['7', 'Bo', '8', 'Bo1'],
  },
  {
    name: 'mixed-item-returned-by-itself',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with a i
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  if i > 0
    return g(a, i - 1)
  end
  return s[a]
end
say g(k, 3)
say g(n, 2)`,
    out: ['7', 'Bo'],
  },
  {
    name: 'mixed-item-returned-into-name',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with a
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  return s[a]
end
set x to g(k)
set y to g(n)
say x
say y
say x + 1
set x to 4
say x`,
    out: ['7', 'Bo', '8', '4'],
  },
  {
    name: 'mixed-item-returned-into-list',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with a
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  return s[a]
end
set w to [g(k), g(n), g(h)]
for each q in w
  say q
end
set u to {"a": g(k), "b": g(n)}
say u["a"]
say u["b"]
set i to 1
say w[i]`,
    out: ['7', 'Bo', '2.5', '7', 'Bo', 'Bo'],
  },
  {
    name: 'mixed-item-returned-from-attempt',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with a
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  attempt
    if a is "x"
      throw "bad"
    end
    return s[a]
  rescue err
    return err
  end
end
say g(k)
say g(n)
say g("x")`,
    out: ['7', 'Bo', 'bad'],
  },
  {
    // Called through a value, a function hands back plain values.
    name: 'mixed-item-returned-to-function-value',
    src: `set k to "age"
set n to "name"
set h to "h"
to g with a
  set s to {"name": "Bo", "age": 7, "h": 2.5}
  return s[a]
end
set f to ref g
set x to call f("age")
say x
say call f("age") + 1`,
    out: ['7', '8'],
  },
  {
    name: 'tome-item-returned-by-written-key',
    src: `to g
  set s to {"name": "Bo", "age": 7}
  set y to s["name"]
  return y
end
to h
  set s to {"name": "Bo", "age": 7}
  return s["age"]
end
say g()
say h() + 1`,
    out: ['Bo', '8'],
  },
  {
    name: 'tome-item-returned-after-change-elsewhere',
    src: `to change with p
  set p["name"] to 5
  return 0
end
to g
  set s to {"name": 4, "age": 7}
  change(s)
  return s["name"]
end
say g()`,
    out: ['5'],
  },
  {
    // A tome set at the top level that holds texts and other items, read in functions.
    name: 'outside-tome-by-changing-key',
    src: `to g with a
  say t[a]
  say "v" + t[a]
  return 0
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set h to "h"
g(k)
g(n)
g(h)`,
    out: ['5', 'v5', 'Ana', 'vAna', '1.5', 'v1.5'],
  },
  {
    name: 'outside-tome-by-written-key',
    src: `to g
  say t["name"]
  say t["age"] + 1
  say t["h"] * 2.0
  say "a" + t["name"]
  return 0
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
g()`,
    out: ['Ana', '6', '3', 'aAna'],
  },
  {
    name: 'outside-tome-item-returned',
    src: `to g with a
  return t[a]
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
set k to "age"
set n to "name"
set h to "h"
say g(k)
say g(n)
say g(h)
say g(n) + "!"
say g(k) + 1`,
    out: ['5', 'Ana', '1.5', 'Ana!', '6'],
  },
  {
    name: 'outside-tome-for-each',
    src: `to g
  for each q in values(t)
    say q
  end
  for each q in keys(t)
    say t[q]
  end
  return 0
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
g()`,
    out: ['Ana', '5', '1.5', 'Ana', '5', '1.5'],
  },
  {
    name: 'outside-tome-filled-in-function',
    src: `to put with a b
  set t["name"] to "Bo"
  set t["age"] to 9
  return 0
end
to g with a
  return t[a]
end
set t to {}
put(1, 2)
say g("name")
say g("age")`,
    out: ['Bo', '9'],
  },
  {
    name: 'outside-tome-copied-in-function',
    src: `to g
  set u to {}
  for each q in keys(t)
    set u[q] to t[q]
  end
  for each q in keys(u)
    say u[q]
  end
  return 0
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
g()`,
    out: ['Ana', '5', '1.5'],
  },
  {
    name: 'outside-tome-items-moved',
    src: `to g with a b
  set t[b] to t[a]
  return 0
end
to r with a
  return t[a]
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
g("age", "name")
say r("name")
g("h", "age")
say r("age")
say r("h")`,
    out: ['5', '1.5', '1.5'],
  },
  {
    name: 'outside-tome-text-arguments',
    src: `to g with a
  return concat(upper(t["name"]), t[a])
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
say g("age")
say g("name")
say g("h")`,
    out: ['ANA5', 'ANAAna', 'ANA1.5'],
  },
  {
    name: 'outside-tome-handed-to-reader',
    src: `to size with p
  return length(keys(p))
end
to g with a
  return t[a]
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
say size(t)
say g("name")`,
    out: ['3', 'Ana'],
  },
  {
    name: 'outside-tome-searched-for-parameter',
    src: `to g with v
  for each q in values(t)
    if q is v
      return 1
    end
  end
  return 0
end
set t to {"name": "Ana", "age": 5}
say g(5)
say g(7)
say g("Ana")
say g("Bo")`,
    out: ['1', '0', '1', '0'],
  },
  {
    // Only what goes into this very tome counts.
    name: 'outside-tome-key-unsure-elsewhere',
    src: `to id with p
  return p
end
to g with a
  if a is "q"
    return "none"
  end
  return t[a]
end
set t to {"name": "Ana", "age": 5}
set u to {"name": id(1)}
say g("q")
say g("name")
say g("age")`,
    out: ['none', 'Ana', '5'],
  },
  {
    name: 'outside-tome-text-or-number-returned',
    src: `to g with a
  if a is "h"
    return 3
  end
  return t["name"]
end
set t to {"name": "Ana", "age": 5}
say g("h")
say g("x")`,
    out: ['3', 'Ana'],
  },
  {
    name: 'outside-tome-text-or-number-in-name',
    src: `to g with a
  set y to 4
  if a is 1
    set y to t["name"]
  end
  say y
  return 0
end
set t to {"name": "Ana", "age": 5}
g(0)
g(1)`,
    out: ['4', 'Ana'],
  },
  {
    // In doubt the items stay untyped, so what worked goes on working.
    // At the top level a key that held a text and a number is still read as a
    // text, so nothing may be read there.
    name: 'outside-tome-changed-under-other-name',
    noProbes: true,
    src: `to g with a
  return t[a]
end
set t to {"name": "Ana", "age": 5, "h": 1.5}
set u to t
set u["name"] to 4
say g("name")`,
    out: ['4'],
  },
  {
    name: 'outside-tome-number-under-any-key',
    src: `to put with a
  set t[a] to 5
  return 0
end
to g with a
  return t[a]
end
set t to {"name": "Ana", "b": 1}
put("name")
say g("name")
say g("b")`,
    out: ['5', '1'],
  },
  {
    name: 'outside-tome-text-or-parameter-returned',
    src: `to g with a
  if a is 3
    return a
  end
  return t["name"]
end
set t to {"name": "Ana", "age": 5}
say g(3)`,
    out: ['3'],
  },
  {
    name: 'outside-tome-text-or-parameter-in-name',
    src: `to g with a
  set y to a
  if a is 1
    set y to t["name"]
  end
  say y
  return 0
end
set t to {"name": "Ana", "age": 5}
g(7)`,
    out: ['7'],
  },
  {
    name: 'outside-tome-text-put-in-parameter',
    src: `to g with a
  if a is 1
    set a to t["name"]
  end
  say a
  return 0
end
set t to {"name": "Ana", "age": 5}
g(7)`,
    out: ['7'],
  },
  {
    name: 'outside-tome-text-in-closure-name',
    src: `to g with a
  set f to make with b
    if b is 1
      set z to t["name"]
    else
      set z to 4
    end
    say z
    return 0
  end
  call f(a)
  return 0
end
set t to {"name": "Ana", "age": 5}
g(2)`,
    out: ['4'],
  },
  {
    // A function that runs off its end hands back 0, which is no text.
    name: 'outside-tome-text-or-nothing-returned',
    src: `to g with a
  if a is "name"
    return t["name"]
  end
end
set t to {"name": "Ana", "age": 5}
say g("x")
say g("name")`,
    out: ['0', 'Ana'],
  },
  {
    name: 'outside-tome-text-or-bare-return',
    src: `to g with a
  if a is "x"
    return
  end
  return t["name"]
end
set t to {"name": "Ana", "age": 5}
say g("x")
say g("name")`,
    out: ['0', 'Ana'],
  },
  {
    // Functions that hand back a text in one place and a number in another, all written
    // out: the caller learns which.
    name: 'text-or-number-returned',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
say g(1)
say g(2)`,
    out: ['none', '3'],
  },
  {
    name: 'text-or-number-returned-added',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
say g(2) + 1
say g(1) + "!"
say "v" + g(2)
say "v" + g(1)`,
    out: ['4', 'none!', 'v3', 'vnone'],
  },
  {
    name: 'text-or-number-returned-compared',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
say g(2) is 3
say g(1) is "none"
say g(2) is "none"
say g(1) is 3`,
    out: ['1', '1', '0', '0'],
  },
  {
    name: 'text-or-number-returned-into-name',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
set x to g(1)
say x
set x to g(2)
say x
say x + 1`,
    out: ['none', '3', '4'],
  },
  {
    name: 'text-or-number-returned-into-own-name',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
to h with a
  set x to g(a)
  say x
  return x
end
say h(1)
say h(2)`,
    out: ['none', 'none', '3', '3'],
  },
  {
    name: 'text-or-decimal-returned',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 2.5
end
say g(1)
say g(2)
say g(2) + 1.5`,
    out: ['none', '2.5', '4'],
  },
  {
    name: 'text-decimal-or-number-returned',
    src: `to g with a
  if a is 1
    return "none"
  end
  if a is 2
    return 2.5
  end
  return 7
end
say g(1)
say g(2)
say g(3)`,
    out: ['none', '2.5', '7'],
  },
  {
    name: 'text-or-sum-returned',
    src: `to g with a
  if a < 0
    return "bad"
  end
  return a * 2
end
say g(0 - 1)
say g(21)
say g(21) + g(1)`,
    out: ['bad', '42', '44'],
  },
  {
    name: 'text-or-own-number-returned',
    src: `to g with a
  set r to 0
  while r < a
    set r to r + 1
  end
  if r is 2
    return "two"
  end
  return r
end
say g(2)
say g(5)`,
    out: ['two', '5'],
  },
  {
    name: 'text-or-nothing-returned',
    src: `to f with a
  if a is 1
    return "x"
  end
  return nothing
end
if f(2) is nothing
  say "gone"
end
say f(1)
if f(1) is nothing
  say "bad"
end`,
    out: ['gone', 'x'],
  },
  {
    name: 'text-or-end-of-function',
    src: `to f with a
  if a is 1
    return "x"
  end
end
say f(1)
say f(2)`,
    out: ['x', '0'],
  },
  {
    name: 'text-or-bare-return',
    src: `to f with a
  if a is 1
    return "x"
  end
  return
end
say f(1)
say f(2)`,
    out: ['x', '0'],
  },
  {
    name: 'text-or-number-returned-by-itself',
    src: `to f with n
  if n is 0
    return "end"
  end
  if n is 9
    return 9
  end
  return f(n - 1)
end
say f(3)
say f(12)`,
    out: ['end', '9'],
  },
  {
    name: 'text-or-number-handed-on',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
to h with a
  return g(a)
end
say h(1)
say h(2)
say h(2) + 1`,
    out: ['none', '3', '4'],
  },
  {
    name: 'text-or-number-each-other',
    src: `to p with n
  if n is 0
    return "even"
  end
  return q(n - 1)
end
to q with n
  if n is 0
    return 1
  end
  return p(n - 1)
end
say p(4)
say p(5)`,
    out: ['even', '1'],
  },
  {
    name: 'text-or-number-returned-into-list',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
set w to [g(1), g(2)]
for each v in w
  say v
end
say w[1]`,
    out: ['none', '3', '3'],
  },
  {
    name: 'text-or-number-returned-into-tome',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
set t to {"a": g(1), "b": g(2)}
say t["a"]
say t["b"]`,
    out: ['none', '3'],
  },
  {
    name: 'text-or-number-text-arguments',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
say upper(g(1))
say concat(g(1), g(2))
say length(g(1))`,
    out: ['NONE', 'none3', '4'],
  },
  {
    name: 'text-or-number-str',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
say str(g(2)) + str(g(1))`,
    out: ['3none'],
  },
  {
    name: 'text-or-number-from-attempt',
    src: `to g with a
  attempt
    if a is 1
      return "in"
    end
    return 4
  rescue e
    return e
  end
end
say g(1)
say g(2)`,
    out: ['in', '4'],
  },
  {
    // A function that hands back nothing but numbers counts as a number.
    name: 'text-or-number-of-other-function',
    src: `to twice with n
  return n * 2
end
to g with a
  if a < 0
    return "none"
  end
  return twice(a)
end
say g(0 - 1)
say g(4)
set w to [twice(1), "b", twice(2)]
set x to g(3)
say x`,
    out: ['none', '8', '6'],
  },
  {
    name: 'text-or-number-of-counting-function',
    src: `to size with n
  if n < 1
    return 0
  end
  return size(n - 1) + 1
end
to deep with n
  return size(n)
end
to g with a
  if a is 0
    return "none"
  end
  return deep(a)
end
say g(0)
say g(4)`,
    out: ['none', '4'],
  },
  {
    // Texts only: no way leads past the end, and two texts of the function itself are joined.
    name: 'text-returned-on-every-way',
    src: `to g with a
  if a > 1
    return "big"
  else if a is 1
    return "one"
  else
    return "small"
  end
end
say g(1)
say g(0)`,
    out: ['one', 'small'],
  },
  {
    name: 'text-of-itself-joined',
    src: `to rev with n
  if n < 1
    return ""
  end
  if n is 1
    return "a"
  end
  return rev(n - 1) + rev(n - 2)
end
say rev(4)`,
    out: ['aaa'],
  },
  {
    // In doubt, or called through a value, nothing changes.
    name: 'text-or-parameter-returned',
    src: `to g with a b
  if a is 1
    return b
  end
  return "t"
end
say g(2, 5)`,
    out: ['t'],
  },
  {
    name: 'text-or-number-asked-by-ref',
    src: `to g with a
  if a is 1
    return "none"
  end
  return 3
end
set f to ref g
say g(1)`,
    out: ['none'],
  },
  {
    name: 'decimal-or-whole-literal-returned',
    src: `to g with a
  if a is 1
    return 2.5
  end
  return 3
end
say g(1)
say g(2)`,
    out: ['2.5', '3'],
  },
  {
    // The first text of a program must not lie at address 0, where false and `nothing` are.
    name: 'first-text-counts-as-true',
    src: `set q to "x"
if q
  say "if"
end
if not q
  say "not"
end
say q and 1
while q
  say "while"
  set q to 0
end`,
    out: ['if', '1', 'while'],
  },
  {
    name: 'first-text-written-out',
    src: `if "x"
  say "yes"
end`,
    out: ['yes'],
  },
  {
    name: 'first-text-returned',
    src: `to find1 with a
  if a is 1
    return "x"
  end
  return nothing
end
if find1(1)
  say "found"
end
if find1(2)
  say "wrong"
end
say find1(1) is nothing
say find1(2) is nothing`,
    out: ['found', '0', '1'],
  },
  {
    name: 'first-text-is-not-nothing',
    vmOnly: true,
    src: `set q to "x"
say q is nothing
say q`,
    out: ['0', 'x'],
  },
  {
    name: 'zero-is-not-the-first-text',
    vmOnly: true,
    src: `to f with a
  return 0
end
say f(1) is "none"`,
    out: ['0'],
  },
  {
    // Comparing a text with a number says no, and must not take the number for the place of
    // a text.
    name: 'text-is-number-written-out',
    src: `set q to "q"
say q is 7
say 7 is q
say q is not 7
say q is -1
say q is 2000000000
say "7" is 7`,
    out: ['0', '0', '1', '0', '0', '0'],
  },
  {
    name: 'text-is-number-in-name',
    src: `set q to "q"
set n to 7
say q is n
say n is q
say q is not n
say q is n * 700000
say q is length("abc")`,
    out: ['0', '0', '1', '0', '0'],
  },
  {
    name: 'parameter-text-or-number',
    src: `to g with v
  if v is "q"
    return 1
  end
  return 0
end
say g("q")
say g("z")
say g(5)
say g(0)
say g(4200000)`,
    out: ['1', '0', '0', '0', '0'],
  },
  {
    name: 'text-function-is-number',
    src: `to f with a
  return "q"
end
to n with a
  return 5
end
say f(1) is 7
if f(1) is nothing
  say "wrong"
end
say n(1) is "q"
say f(1) is n(1)`,
    out: ['0', '0', '0'],
  },
  {
    name: 'item-text-is-number',
    src: `set w to ["a", "b"]
set t to {"a": "x"}
say w[0] is 5
say w[1] is "b"
say t["a"] is 3
say t["gone"] is nothing`,
    out: ['0', '1', '0', '1'],
  },
  {
    // No number is the place of a text, whatever its size.
    name: 'text-is-any-number',
    src: `to same with v
  return v is "ab12"
end
set i to -300
set hits to 0
while i < 300
  if same("ab" + str(i))
    set hits to hits + 1
  end
  if same(i)
    set hits to 1000
  end
  if same(i * 14000 + 4194304)
    set hits to 1000
  end
  if same(i * 1048576 * 1048576)
    set hits to 1000
  end
  set i to i + 1
end
say hits`,
    out: ['1'],
  },
  {
    name: 'text-is-small-number',
    src: `set a to "abc"
set q to "q"
say a is 4
say q is 11
set n to 4
say a is n
say n is not a`,
    out: ['0', '0', '0', '1'],
  },
  {
    // A number where a text belongs is the text it is written as.
    name: 'text-functions-of-a-number',
    src: `set v to 712
say upper(v)
say lower(v) + trim(v)
say ord(v, 0)
to low with n
  return upper(-n) + lower(n * 2)
end
say low(6)
say upper(7)`,
    out: ['712', '712712', '55', '-612', '7'],
  },
  {
    // … also when only the running program knows that it is a number.
    name: 'texts-that-are-numbers',
    src: `to show with v
  say upper(v) + lower(v) + trim(v) + "|" + v + concat(v, v)
  say length(v)
  say ord(v, 0)
  say contains(v, "1") + contains("a712b", v) * 2 + find(v, "2") * 10
  say join(split(v, "1"), "/") + join(split("a712b", v), "/")
  say replace(v, "7", "x") + replace("a712b", v, "y") + replace("a.b", ".", v)
  say substr(v, 0, 2)
  say int(num(v)) * 2 - int(v)
  say join(["p", v, "q", v], "-") + join(["p", "q"], v)
  return 0
end
show("abc1")
show(712)
show(-5)
show(2000000000)
show(-2147483647)`,
    out: ['ABC1abc1abc1|abc1abc1abc1', '4', '97', '-9', 'abc/a712b', 'abc1a712baabc1b', 'ab', '0', 'p-abc1-q-abc1pabc1q',
      '712712712|712712712', '0', '55', '23', '7/2a/b', 'x12ayba712b', '71', '712', 'p-712-q-712p712q',
      '-5-5-5|-5-5-5', '0', '45', '-10', '-5a712b', '-5a712ba-5b', '-5', '-5', 'p--5-q--5p-5q',
      '200000000020000000002000000000|200000000020000000002000000000', '0', '50', '0', '2000000000a712b',
      '2000000000a712ba2000000000b', '20', '2000000000', 'p-2000000000-q-2000000000p2000000000q',
      '-2147483647-2147483647-2147483647|-2147483647-2147483647-2147483647', '0', '45', '11', '-2/47483647a712b',
      '-214x48364xa712ba-2147483647b', '-2', '-2147483647', 'p--2147483647-q--2147483647p-2147483647q'],
  },
  {
    // A parameter that every call gives a text is a text …
    name: 'text-parameter',
    src: `to show with v
  say v
end
to back with v
  return v
end
to both with a b
  return a + b
end
to same with a b
  return a is b
end
to pass with w
  set x to w
  show(x)
  return x
end
to grow with v n
  if n < 1
    return v
  end
  return grow(v + "x", n - 1)
end
to hold with v n
  if n < 1
    return v + 1
  end
  return hold(v, n - 1)
end
set g to "gg"
show("abc")
show(g)
say back("d")
say both("x", "y")
say same("ab" + "c", "abc")
say pass("p")
say grow("a", 2)
say hold("b", 2)
say str(back("e"))`,
    out: ['abc', 'gg', 'd', 'xy', '1', 'p', 'p', 'axx', 'b1', 'e'],
  },
  {
    // … also when functions hand it round, and whatever one gives that never runs.
    name: 'text-handed-round',
    src: `to there with a n
  if n < 1
    return a + "."
  end
  return back(a, n - 1)
end
to back with b n
  if n < 1
    return b + b
  end
  return there(b, n - 1)
end
to never with c
  return there(c, 1)
end
say there("x", 1)
say there("y", 2)
say back("z", 0)`,
    out: ['xx', 'y.', 'zz'],
  },
  {
    // … also when its own sum or its own result goes back into it.
    name: 'text-in-a-circle',
    src: `to rep with s n
  if n is 0
    return s
  end
  return rep(s + s, n - 1)
end
to twice with s
  return s + s
end
to grow with s n
  set x to s + s
  if n is 0
    return x
  end
  return grow(x, n - 1)
end
to there with a n
  if n < 1
    return a
  end
  return back(a + a, n - 1)
end
to back with b n
  return there(b + b, n - 1)
end
say rep("ab", 2)
say twice(twice("cd"))
set r to twice("e")
set r to twice(r)
say r
say grow("f", 1)
say there("g", 2)
to plus with a b
  return a + b
end
say plus(plus(1, 2), plus(3, 4))`,
    out: ['abababab', 'cdcdcdcd', 'eeee', 'ffff', 'gggg', '10'],
  },
  {
    // What a function that never runs would give does not count (natively it does).
    name: 'text-not-from-unused',
    vmOnly: true,
    src: `to both with a b
  return a + b
end
to never with x
  say both(5, 6)
  return both(x, never(7))
end
to label with n
  return "no. " + n
end
to unused
  return label("x")
end
say both("x", "y")
say label(0)`,
    out: ['xy', 'no. 0'],
  },
  {
    // … and with one that gets texts and numbers the machine looks.
    name: 'text-or-number-parameter',
    src: `to show with v
  say v
  say text(v)
  say "<" + v + ">"
  say upper(v)
  set x to v
  say x
  return v
end
say show("abc")
say show(5)
say show(-12)
to pass with w
  return show(w)
end
say pass(7)
say str(show("q")) + 1`,
    out: ['abc', 'abc', '<abc>', 'ABC', 'abc', 'abc', '5', '5', '<5>', '5', '5', '5', '-12', '-12', '<-12>', '-12', '-12', '-12',
      '7', '7', '<7>', '7', '7', '7', 'q', 'q', '<q>', 'Q', 'q', 'q1'],
  },
  {
    // Natively such a parameter is a text, so 0 is an empty one and + joins.
    name: 'nought-as-parameter',
    vmOnly: true,
    src: `to low with v
  if v is "none"
    return 0
  end
  return v + 1
end
say low("none")
say low(5)
to show with v
  say v
  say text(v)
  say "<" + v + ">"
  say upper(v)
  say length(v)
end
show("ab")
show(0)
show("")`,
    out: ['0', '6', 'ab', 'ab', '<ab>', 'AB', '2', '0', '0', '<0>', '0', '0', '', '', '<>', '', '0'],
  },
  {
    name: 'number-and-text-as-keys',
    vmOnly: true,
    src: `set t to {"q": 5}
set t[4] to 6
set t[-7] to 8
say t["q"]
say length(keys(t))`,
    out: ['5', '3'],
  },
  // Items of lists and tomes that a function is handed (ledger 46).
  {
    name: 'items-of-a-text-list-parameter',
    src: `to show with xs
  say xs[0]
  say xs[0] + xs[1]
  for each x in xs
    say x
  end
  say length(xs[1])
end
show(["a", "bc"])
show(split("d,ef", ","))
set l to ["g", "h"]
show(l)`,
    out: ['a', 'abc', 'a', 'bc', '2', 'd', 'def', 'd', 'ef', '2', 'g', 'gh', 'g', 'h', '1'],
  },
  {
    name: 'items-of-a-number-list-parameter',
    src: `to total with xs
  set t to 0
  for each x in xs
    set t to t + x
  end
  say xs[0] + xs[1]
  say xs[0]
  return t
end
say total([1, 2, 3])
say total([4200000, 4215890])`,
    out: ['3', '1', '6', '8415890', '4200000', '8415890'],
  },
  {
    name: 'one-function-for-text-and-number-lists',
    src: `to show with xs
  for each x in xs
    say x
    say "<" + x + ">"
  end
end
show(["a", ""])
show([0, 7])
show(["b", 5, 70000])`,
    out: ['a', '<a>', '', '<>', '0', '<0>', '7', '<7>', 'b', '<b>', '5', '<5>', '70000', '<70000>'],
  },
  {
    name: 'items-of-a-tome-parameter',
    src: `to card with p
  say p.name
  say p["name"] + " " + p.age
  return p.age + 1
end
say card({name: "Ana", age: 30})
say card({name: "Bo", age: 4215890})
to at with t k
  say t[k]
end
at({"a": "x"}, "a")`,
    out: ['Ana', 'Ana 30', '31', 'Bo', 'Bo 4215890', '4215891', 'x'],
  },
  {
    name: 'keys-and-values-of-a-tome-parameter',
    src: `to both with t
  for each k in keys(t)
    say k + t[k]
  end
  for each v in values(t)
    say v
  end
end
both({"a": "x"})`,
    out: ['ax', 'x'],
  },
  {
    name: 'lists-from-functions-and-in-names',
    src: `to pair with n
  return ["a", "b"]
end
to parts with s
  return split(s, ",")
end
set r to pair(1)
say r[0]
say pair(1)[1]
for each x in parts("c,d")
  say x
end
to own with xs
  set ys to xs
  set z to [ys[0], "!"]
  say ys[0]
  say z[0] + z[1]
end
own(["q"])`,
    out: ['a', 'b', 'c', 'd', 'q', 'q!'],
  },
  {
    name: 'lists-in-lists-given-to-a-function',
    src: `to grid with rows
  say rows[0][1]
  for each r in rows
    for each c in r
      say c
    end
  end
end
grid([["a", "b"], ["c"]])`,
    out: ['b', 'a', 'b', 'c'],
  },
  {
    name: 'a-list-changed-by-a-function',
    src: `to first with xs
  set xs[0] to "z"
  say xs[0]
end
to count with xs
  set xs[0] to 7
  say xs[0] + 1
end
set l to ["a", "b"]
first(l)
say l[0] + l[1]
count(l)
say l[1]`,
    out: ['z', 'zb', '8', 'b'],
  },
  {
    name: 'a-list-passed-on',
    src: `to inner with ys
  say ys[0]
end
to outer with xs
  inner(xs)
end
outer(["a"])
outer(["b", "c"])`,
    out: ['a', 'b'],
  },
  {
    name: 'text-or-number-compared-by-value',
    src: `to same with a b
  return a is b
end
say same("a" + "b", "ab")
say same("a", "b")
say same(5, 5)
say same(5, 6)
say same(0, 0)
say same(7, "7")`,
    out: ['1', '0', '1', '0', '1', '0'],
  },
  {
    name: 'text-or-number-plus-itself',
    src: `to twice with a
  return a + a
end
say twice("x")
say twice(4)
say twice(0)
say twice(-3)
say twice(twice("y"))
to ends with xs
  return xs[0] + xs[1] + xs[0]
end
say ends(["a", "b"])
say ends([1, 2])
say ends(["n", 0])
say ends(["", 70000])`,
    out: ['xx', '8', '0', '-6', 'yyyy', 'aba', '4', 'n0n', '70000'],
  },
  {
    name: 'number-beside-a-decimal-given-to-a-function',
    src: `to one with n
  if n is 1
    return "one"
  end
  return "other " + str(n)
end
to val with v
  return v
end
set r to val({ "a": 1, "b": 2.5 })
say one(r["a"])
to field with t
  return one(t.a)
end
say field({ "a": 1, "b": 2.5 })
say r["a"] + 1`,
    out: ['one', 'one', '2'],
  },
  {
    name: 'number-from-a-list-with-a-text',
    src: `to more_by_one with v
  return v + 1
end
set l to mklist(2)
set l[0] to "a"
set l[1] to 5
say more_by_one(l[1])
say l[0]
say l[1]
to from_list with xs
  say more_by_one(xs[1])
  say xs[0]
end
from_list(l)`,
    out: ['6', 'a', '5', '6', 'a'],
  },
  {
    name: 'number-beside-a-decimal-that-changes',
    src: `to one with n
  if n is 1
    return "one"
  end
  return "other " + str(n)
end
to val with v
  return v
end
set r to val({ "a": 1, "b": 2.5 })
say one(r["a"])
set r["b"] to 3.5
say one(r["a"])
say r["a"] + 1
say r["b"] + 0.25
to own with x
  set t to { "a": x, "b": 0.5 }
  set t["b"] to 1.25
  say one(t.a)
  set t["a"] to t["a"] + 1
  say one(t["a"])
  return t.b
end
say own(1) + 0.5`,
    out: ['one', 'one', '2', '3.75', 'one', 'other 2', '1.75'],
  },
  {
    // The compiler written in sdev goes one level deeper for each, in 16 KiB of calls.
    name: 'a-hundred-and-fifty-else-ifs',
    src: `to pick with x
  if x is 0
    return "first"
${Array.from({ length: 149 }, (_, i) => `  else if x is ${i + 1}\n    return "no. ${i + 1}"`).join('\n')}
  end
  return "none"
end
say pick(0)
say pick(149)
say pick(200)`,
    out: ['first', 'no. 149', 'none'],
  },
  {
    // Numbers that could be places of texts on the virtual machine: nothing puts a text
    // under "most", so nobody looks.
    name: 'large-number-beside-texts-under-other-keys',
    src: `to put with t k v
  set t[k] to v
end
to told with c
  return "at most " + str(c["most"]) + "."
end
set names to {}
put(names, "a" + "b", "text")
say names["ab"]
set wrong to 0
set i to 0
while i < 200
  set n to 14221312 + i * 4
  set limit to { "most": n }
  if told(limit) is not "at most " + str(n) + "."
    set wrong to wrong + 1
  end
  set i to i + 1
end
say wrong`,
    out: ['text', '0'],
  },
  // Texts given to methods and function values (ledger 52).
  {
    name: 'texts-given-to-methods',
    src: `kind Person
  to init with me name
    set me.name to name
  end
  to hi with me v
    say v
    say "<" + v + ">"
    return v
  end
  to each_of with me xs
    for each x in xs
      say x
    end
    return xs[0]
  end
  to same with me a b
    return a is b
  end
end
set p to new Person
p.init("Ana")
say p.name
say p.hi("abc")
say p.hi(5)
say p.hi(0)
say p.each_of(["a", "b"])
say p.each_of([1, 2])
say p.same("a" + "b", "ab")
say p.same(3, 4)`,
    out: ['Ana', 'abc', '<abc>', 'abc', '5', '<5>', '5', '0', '<0>', '0', 'a', 'b', 'a', '1', '2', '1', '1', '0'],
  },
  {
    name: 'methods-of-one-name-in-two-kinds',
    src: `kind Dog
  to talk with me v
    say v
    return "woof"
  end
end
kind Clock
  to talk with me v
    return v + 1
  end
end
set d to new Dog
set c to new Clock
say d.talk("hey")
say c.talk(4)`,
    out: ['hey', 'woof', '5'],
  },
  {
    name: 'texts-given-to-function-values',
    src: `set f to make with v
  say v
  return v
end
say call f("a")
say call f(5)
to run_it with g x
  return call g(x)
end
to loud with v
  return upper(v)
end
say run_it(ref loud, "abc")
say run_it(make with v
  return v * 2
end, 21)
set first to make with xs
  set ys to xs
  set pair to [ys[1], ys[0]]
  return pair[0]
end
say call first(["a", "b"])`,
    out: ['a', 'a', '5', '5', 'ABC', '42', 'b'],
  },
  {
    name: 'texts-caught-by-function-values',
    src: `to adder with a
  return make with v capture a
    say a
    return a + v
  end
end
set p to adder("x")
set q to adder(3)
say call p("y")
say call q(4)
set later to make with n
  return make capture n
    return str(n) + "."
  end
end
set u to call later("u")
set w to call later(7)
say call u()
say call w()`,
    out: ['x', 'xy', '3', '7', 'u.', '7.'],
  },
  {
    name: 'a-function-value-in-a-field',
    src: `set t to {"go": make with me v
  say v
  return v
end}
say t.go("abc")
say t.go(4)
kind Box
  to show with me v
    say v
    return 0
  end
end
set b to new Box
set s to b.show
call s(b, "out")`,
    out: ['abc', 'abc', '4', '4', 'out'],
  },
  {
    name: 'nothing-handed-back-is-a-nought',
    src: `set f to make with v
  if v is "a"
    return "A"
  end
end
say call f("a") + "-"
say call f("b") + "-"
set g to make with v
  return v - 3
end
say "is " + call g(3)
say call g(3) + "-"
set dot to make with xs
  return xs[0] + "."
end
say call dot([0])`,
    out: ['A-', '0-', 'is 0', '0-', '0.'],
  },
  {
    name: 'decimals-given-to-function-values',
    src: `set half to make with x
  return x / 2.0
end
say call half(2.5)
kind Shop
  to price with me x
    say x
    return x + 0.25
  end
end
set shop to new Shop
say shop.price(1.5)`,
    out: ['1.25', '1.5', '1.75'],
  },
  {
    name: 'decimals-beside-whole-numbers-and-texts-in-a-list',
    src: `set xs1 to [2.5, "a", 7]
say xs1[0]
say xs1[1]
say xs1[2]
for each x1 in xs1
  say x1
  say x1 + "!"
end
set m2 to [[1, 2.5], [0.5, 4]]
say m2[0][1]
say m2[1][1]
for each row2 in m2
  say row2[0] + row2[1]
end
set xs3 to [1, 2, 3]
set xs3[1] to 2.5
say xs3[0]
say xs3[1]
set xs3[0] to xs3[1] + xs3[2]
say xs3[0]`,
    out: ['2.5', 'a', '7', '2.5', '2.5!', 'a', 'a!', '7', '7!', '2.5', '4', '3.5', '4.5', '1', '2.5', '5.5'],
  },
  {
    name: 'decimals-and-whole-numbers-for-one-parameter',
    src: `to f1 with v
  say v
  say "<" + v + ">"
  return v
end
say f1(2.5)
set n1 to 3
say f1(n1 + 1)
say f1("a")
to h2 with x
  return x / 2.0
end
say h2(5.0)
say h2(5)
set n2 to 7
say h2(n2 + 0)
to p3 with x n
  if n is 0
    return 1
  end
  return x * p3(x, n - 1)
end
say p3(1.5, 2)
say p3(3, 2)`,
    out: ['2.5', '<2.5>', '2.5', '4', '<4>', '4', 'a', '<a>', 'a', '2.5', '2.5', '3.5', '2.25', '9'],
  },
  {
    name: 'a-name-that-becomes-a-decimal-in-a-loop',
    src: `set xs1 to [1.5, 4.25, 3.5]
set best1 to 0
for each x1 in xs1
  if x1 > best1
    set best1 to x1
  end
end
say best1
to total2 with xs
  set s2 to 0
  for each x2 in xs
    set s2 to s2 + x2
  end
  return s2
end
say total2([1.5, 2])
say total2([1, 2])
say total2([0.5, 0.25])
set r3 to 0
to show_it3 with a
  say r3
  say r3 + a
end
show_it3(1)
set r3 to 2.5
show_it3(1)`,
    out: ['4.25', '3.5', '3', '0.75', '0', '1', '2.5', '3.5'],
  },
  {
    name: 'calculating-with-a-decimal-or-a-whole-number',
    src: `set xs1 to [2.5, 3]
say xs1[0] + 1
say xs1[1] + 1
say xs1[0] * 2
say xs1[1] * 2
say xs1[0] - 1
say xs1[0] / 2
say xs1[1] / 2
say xs1[0] < 3
say xs1[1] < 3
say -xs1[0]
say -xs1[1]
set xs2 to [2.5, 3]
say xs2[0] + 0.5
say xs2[1] + 0.5
say xs2[1] * 1.5
say xs2[1] > 2.5
say 3 + 2.5
set a3 to 3
say a3 * 1.5
say 2.5 < 3
say a3 - 0.5
say a3 / 2.0`,
    out: ['3.5', '4', '5', '6', '1.5', '1.25', '1', '1', '0', '-2.5', '-3', '3', '3.5', '4.5', '1', '5.5', '4.5', '1', '2.5', '1.5'],
  },
  {
    name: 'comparing-a-decimal-or-something-else',
    src: `set xs1 to [2.5, 3, "a"]
say xs1[0] is 2.5
say xs1[1] is 3
say xs1[2] is "a"
say xs1[0] is "a"
say xs1[0] is xs1[0]
say xs1[0] is xs1[1]
say xs1[1] is not 3
set xs2 to [2.5, 3]
say xs2[0] <= 2.5
say xs2[1] >= 4
say xs2[1] >= xs2[0]
say xs2[1] <= 3
set xs3 to [0, 2.5, 1]
for each x3 in xs3
  if x3 > 0
    say x3
  end
end`,
    out: ['1', '1', '1', '0', '1', '0', '0', '1', '0', '1', '1', '2.5', '1'],
  },
  {
    name: 'decimals-beside-others-in-a-tome',
    src: `set t1 to {"a": 2.5, "b": 3}
say t1["a"]
say t1["b"]
set k1 to "a"
say t1[k1]
set k1 to "b"
say t1[k1]
say t1[k1] + 1
to show_it2 with t
  for each k2 in keys(t)
    say k2 + "=" + t[k2]
  end
end
show_it2({"a": 2.5, "b": 3, "c": "x"})
set t3 to {"a": 2.5, "b": 3}
for each v3 in values(t3)
  say v3
end`,
    out: ['2.5', '3', '2.5', '3', '4', 'a=2.5', 'b=3', 'c=x', '2.5', '3'],
  },
  {
    name: 'decimals-and-others-through-methods-and-results',
    src: `kind P1
  to hi1 with me v
    say v
    return v
  end
end
set p1 to new P1
say p1.hi1(2.5)
say p1.hi1(3)
say p1.hi1("a")
kind P2
  to init2 with me x2
    set me.x2 to x2
  end
  to twice2 with me
    return me.x2 * 2
  end
end
set p2 to new P2
p2.init2(2.5)
say p2.twice2()
say p2.x2
set q2 to new P2
q2.init2(3)
say q2.twice2()
say q2.x2
to f3 with v
  if v > 2
    return "big"
  end
  return v
end
say f3(1.5)
say f3(1)
say f3(2.5)
say f3(1.5) + "x"
to f4 with n
  if n > 3
    return 2.5
  end
  return n * 2
end
say f4(1)
say f4(4)`,
    out: ['2.5', '2.5', '3', '3', 'a', 'a', '5', '2.5', '6', '3', '1.5', '1', 'big', '1.5x', '2', '2.5'],
  },
  {
    name: 'text-and-number-functions-given-decimals-or-others',
    src: `set xs1 to [2.5, 3, "a"]
for each x1 in xs1
  say str(x1)
  say length(str(x1))
end
say concat(xs1[0], xs1[1])
say upper(xs1[2])
set xs2 to [2.5, 3]
say int(xs2[0])
say int(xs2[1])
say num(xs2[0])
say num(xs2[1])
say fsqrt(xs2[1] + 1)
say f2i(xs2[0])
say i2f(xs2[1])
set xs3 to [2.5, 3]
say "n=" + xs3[0]
say "n=" + xs3[1]
say xs3[0] + "/" + xs3[1]
say xs3[1] + xs3[0]`,
    out: ['2.5', '3', '3', '1', 'a', '1', '2.53', 'A', '2', '3', '2.5', '3', '2', '2', '3', 'n=2.5', 'n=3', '2.5/3', '5.5'],
  },
  {
    name: 'large-numbers-where-decimals-can-be',
    src: `to f1 with v
  say v
  return 0
end
f1(2.5)
set n1 to 14300000
f1(n1 + 2)
f1(n1 + 0)
set n1 to 1048576
f1(n1 + 2)
set xs2 to [-2.5, -3, 0.0, 0]
for each x2 in xs2
  say x2
end`,
    out: ['2.5', '14300002', '14300000', '1048578', '-2.5', '-3', '0', '0'],
  },
  {
    name: 'a-name-for-decimals-and-then-for-keys',
    src: `to show_all with t
  for each q in values(t)
    say q
  end
  for each q in keys(t)
    say t[q]
    set t[q] to 7
    say t[q]
  end
  set q to 0.5
end
show_all({"n": 2.5, "a": -1.5})`,
    out: ['2.5', '-1.5', '2.5', '7', '-1.5', '7'],
  },
  {
    name: 'names-that-say-what-they-are',
    src: `to f with v
  set v to fneg(fneg(v))
  say v + v
  set xs to [v, v]
  say xs[0]
  set g to make with q capture v
    set v to fneg(fneg(v))
    say v * 2.0
    return q
  end
  say call g("a")
end
to h with v
  say v
end
f(1.5)
h(1.5)
h("a")
set qs to [2.5, 3.5]
set mixed to ["a", 2]
for each q in mixed
  say q
end
for each q in qs
  set q to fneg(fneg(q))
  say q * q
end
set k to make with a b
  set a to _num(a)
  set b to fneg(fneg(b))
  say b
  return a - 1
end
say call k(14300003, 1.25)`,
    out: ['3', '1.5', '3', 'a', '1.5', 'a', 'a', '2', '6.25', '12.25', '1.25', '14300002'],
  },
  {
    name: 'sums-of-decimals',
    src: `say sum([1.5, 2])
set xs1 to [2.5, 3, 4]
say sum(xs1)
say sum([1, 2, 3])
say sum([0.5, 0.25])
set e1 to [0.5]
say sum(e1) + 1
say "s=" + sum(xs1)
to total2 with xs
  return sum(xs)
end
say total2([1.5, 2])
say total2([1, 2])
say total2([1, 2]) / 2
say total2([1.5, 1.5]) / 2
to total3 with xs
  return sum(xs)
end
say total3([1.5, 2.5])
say total3([2.5])
set t3 to {"a": 1.5, "b": 2}
say sum(values(t3))`,
    out: ['3.5', '9.5', '6', '0.75', '1.5', 's=9.5', '3.5', '3', '1', '1.5', '4', '2.5', '3.5'],
  },
  {
    name: 'smallest-largest-and-distance-of-decimals',
    src: `say min(2.5, 3)
say max(2.5, 3)
say max(1, 2)
say min(-0.5, -2)
set xs1 to [2.5, 3]
say max(xs1[0], xs1[1])
say min(xs1[0], xs1[1])
say max(xs1[0], 1)
say min(xs1[1], 9)
say max(xs1[1], 0.5) + 0.5
to biggest2 with xs
  set m2 to 0
  for each x2 in xs
    set m2 to max(m2, x2)
  end
  return m2
end
say biggest2([1.5, 4, 2.25])
say biggest2([1.5, 4.25])
say biggest2([3, 7])
say biggest2([])
say abs(-2.5)
say abs(2.5)
say abs(-3)
set xs3 to [-2.5, -3, 4]
for each x3 in xs3
  say abs(x3)
  say abs(x3) * 2
end
to f3 with v
  return abs(v)
end
say f3(-1.5)
say f3(-7)
set n4 to 7
set d4 to 2.0
say n4 % d4
say max(n4, d4)
say min(n4 * 2, 0.5)
set n4 to n4 + 1
say max(n4 + 0, 2.5)`,
    out: ['2.5', '3', '2', '-2', '3', '2.5', '2.5', '3', '3.5', '4', '4.25', '7', '0', '2.5', '2.5', '3', '2.5', '5', '3', '6', '4', '8', '1.5', '7', '1', '7', '0.5', '8'],
  },
  {
    name: 'what-is-left-over-of-decimals',
    src: `say 7.5 % 2
say -7.5 % 2
say 7 % 2.5
say 7 % 3
set xs1 to [7.5, 7]
say xs1[0] % 2
say xs1[1] % 2
say xs1[1] % 0.75
say 5.5 % 0.5 is 0
to odd1 with n
  return n % 2 is 1
end
say odd1(3)
say odd1(2.0)
say sum([])
set z2 to 0.0
say 1.5 % z2
say 3 % 0
say abs(0 - 2147483647)
set w2 to [1.5]
set w2[0] to 2
say sum(w2)`,
    out: ['1.5', '-1.5', '2', '1', '1.5', '1', '0.25', '1', '1', '0', '0', 'NaN', '0', '2147483647', '2'],
  },
  {
    name: 'lists-written-where-they-are-read',
    src: `for each x in [2.5, 3]
  say x
end
for each x in ["a", 2, 0]
  say x + "."
end
say [2.5, 3][1]
set i to 0
say [2.5, 3][i]
for each r in [[1, 2.5], [0.5, 2]]
  say r[0] + r[1]
end`,
    out: ['2.5', '3', 'a.', '2.', '0.', '3', '2.5', '3.5', '2.5'],
  },
  {
    name: 'decimal-functions-in-closures-and-joined',
    src: `set f1 to make with a b
  return max(a, b) % 4
end
say call f1(9.5, 2)
say call f1(3, 7)
kind P1
  to add with me xs
    set me.t to sum(xs)
    return me.t
  end
end
set p1 to new P1
say p1.add([1.5, 2])
say p1.add([1, 2])
say p1.t
set xs2 to [2.5, 3]
say "m" + max(xs2[0], xs2[1]) + abs(xs2[0]) + (xs2[0] % 2)
say str(min(xs2[0], 9))
say round_2(max(1.4, 1))
to round_2 with x
  return f2i(fround(x))
end`,
    out: ['1.5', '3', '3.5', '3', '3', 'm32.50.5', '2.5', '1'],
  },
];
