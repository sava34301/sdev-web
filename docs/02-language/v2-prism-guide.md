# sdev v2 "Prism"

<!-- sdevbook: v2 — code cells on this page are sdev v2 even without a #!sdev v2 line -->

## Complete Documentation, Tutorial & Reference Guide

> Records, choices, `match`, tests, services and ownership have their own page:
> [Records, Tests & Safety](records-tests-and-safety.md).

---

## Table of Contents

1. [Introduction](#introduction)
2. [Getting Started](#getting-started)
3. [Syntax Overview](#syntax-overview)
4. [Variables](#variables)
5. [Data Types](#data-types)
6. [Operators](#operators)
7. [String Operations](#string-operations)
8. [Control Flow](#control-flow)
9. [Functions](#functions)
10. [Lists](#lists)
11. [Tomes (Dictionaries)](#tomes-dictionaries)
12. [Built-in Output Functions](#built-in-output-functions)
13. [Built-in Number & Float Functions](#built-in-number--float-functions)
14. [Built-in String Functions](#built-in-string-functions)
15. [Built-in List Functions](#built-in-list-functions)
16. [Built-in Tome Functions](#built-in-tome-functions)
17. [File I/O](#file-io)
18. [Networking](#networking)
19. [Runtimes & Toolchain](#runtimes--toolchain)
20. [Under the Hood (Self-Hosting)](#under-the-hood-self-hosting)
21. [Opt-in Power (Advanced)](#opt-in-power-advanced)
22. [Examples & Recipes](#examples--recipes)
23. [Error Handling](#error-handling)
24. [Function Values](#function-values)
25. [Modules — `use`](#modules--use)
26. [Not Yet in v2](#not-yet-in-v2)
27. [v1 → v2 Cheat Sheet](#v1--v2-cheat-sheet)
28. [Complete Reference Card](#complete-reference-card)


---

## Introduction

**sdev v2 "Prism"** is the plain-English dialect of sdev. Where v1 uses a
deliberately unique vocabulary (`forge`, `conjure`, `ponder`, `::` / `;;`),
v2 has one guiding rule: **easy to read**. No sigils to memorize, no type
annotations required, English words wherever possible. If a ten-year-old can
guess what a line does, we picked the right word.

v2 supports:

- **English keywords** — `set`, `to`, `if`, `else`, `while`, `for each`,
  `return`, `break`, `continue`, `end`
- **Indentation-friendly blocks** — every block closes with `end`, no braces
- **Integers, floats, text, truth values, lists and tomes** as first-class values
- **A real standard library** — 19 string/number builtins plus a full float
  math family
- **File I/O and HTTP** — `read_file`, `write_file`, `http_get`
- **Pipe operator** — `|>` for clean left-to-right composition
- **Two backends** — a WebAssembly seed VM in the browser, and native
  x86-64 assembly on the desktop
- **Self-hosted** — the v2 lexer, parser and code generator are written in
  sdev itself and verified byte-identical against a reference oracle

v2 runs in the browser IDE (`/ide`), in the Playground (`/`), in the Electron
desktop app, in the VS Code extension, and from the Node CLI.
v1 remains the default — v2 is opt-in per file.

---

## Getting Started

### Opting in to v2

Add a shebang-style version line as the **first line** of your file:

```sdev
#!sdev v2
say "hello, world"
```

Output:
```
hello, world
```

Alternatively, set the runtime to **V2** in IDE **Settings** and every file in
the session compiles as v2. Files that begin with `#!sdev v1` (or no marker at
all) keep using v1 forever.

### Running in the IDE

Open the sdev IDE at `/ide`. Press **Ctrl+Enter** (or the **Run** button) to
execute your program. Output appears in the **OUTPUT** panel at the bottom.

### Running in the Playground

Go to the main Playground at `/`. Type or paste v2 code in the editor, then
click **Run**.

### Running from the command line

```bash
# run on the seed VM
node scripts/sdev-runtime-launcher.ts hello.sdev

# compile to a standalone native binary (Linux / macOS, x86-64)
node scripts/sdev-native.mjs hello.sdev -o hello
./hello
```

### Running in the desktop app

The Electron IDE ships **Build Native** and **Build & Run** buttons that call
the same native pipeline. See `electron/README.md`.

### Running in VS Code

The sdev extension (v1.2.0+) provides:

| Command | Purpose |
|---------|---------|
| `sdev.runV2` | Run the current file on the v2 seed VM |
| `sdev.buildNative` | Compile the current file to a native binary |

### Your First Program

```sdev
#!sdev v2
set name to "Alice"
set age to 30

say "Name: " + name
say "Age: " + str(age)
say "In 10 years: " + str(age + 10)

to greet with person greeting
  return greeting + ", " + person + "!"
end

say greet(name, "Welcome")
```

Output:
```
Name: Alice
Age: 30
In 10 years: 40
Welcome, Alice!
```

---

## Syntax Overview

### Comments

```sdev
# This is a single-line comment
say "hi"    # comments may trail a statement
```

### Blocks

Every block opens with its keyword and closes with `end`. There are no braces
and no `::` / `;;` delimiters:

```sdev
if x > 0
  say "positive"
end

while x > 0
  set x to x - 1
end

to add with a b
  return a + b
end
```

### No Semicolons Required

One statement per line. Semicolons are not part of the language.

### Indentation

Indentation is **style, not syntax** — `end` decides where blocks close. Two
spaces per level is the convention used throughout this guide and in every
sample file.

### The version line

```sdev
#!sdev v2
```

Must be the first line. It is a comment to every other tool, so a v2 file is
still a valid text file everywhere else.

---

## Variables

### Declaring and assigning

One form does both:

```sdev
set name to "Ada"
set age to 30
set age to age + 1     # reassignment uses the same syntax
```

Output of `say age`:
```
31
```

### Scope

A name first assigned at the top level lives for the whole program, and
functions can read it. A name a function `set`s is a **local** of that
function — even when the top level has a variable with the same name — and
disappears when the function returns. Parameters are locals too.

So a function cannot reassign a top-level variable. Return the new value, or
keep shared state in a list and change its item (setting an item changes the
list, not the name):

```sdev
set counter to [0]

to bump
  set counter[0] to counter[0] + 1   # updates the shared list
end

bump()
bump()
say counter[0]                       # 2
```

A function that reads such a name before setting it (`set counter to
counter + 1` with a top-level `counter`) is a compile error, because the
local it reads has no value yet.

### Constants

v2 has no separate constant keyword — a value you never reassign *is* the
constant. Well-known math values are written literally:

```sdev
set PI to 3.141592653589793
set TAU to 6.283185307179586
set E  to 2.718281828459045
```

---

## Data Types

| Type    | Example                     | Notes                                   |
| ------- | --------------------------- | --------------------------------------- |
| number  | `42`, `-7`                  | 64-bit signed integers                  |
| float   | `3.14`, `-0.5`, `2.0`       | IEEE-754 doubles                        |
| text    | `"hello"`, `'hello'`        | byte strings                            |
| truth   | `true`, `false`             | compiled values — storable and passable |
| nothing | `nothing`                   | the empty value                         |
| list    | `[1, 2, 3]`, `["a", "b"]`   | growable, indexed from `0`              |
| tome    | `{ "host": "x", port: 80 }` | string-keyed dictionary                 |

### Numbers

Integers are 64-bit signed, and arithmetic wraps around past
9223372036854775807 as it does on the processor. All of `+ - * / %` work on
them, and `/` is integer division:

```sdev
say 7 / 2        # 3
say 7 % 2        # 1
say -7 + 3       # -4
```

### Floats

A literal with a decimal point or an exponent (`1.5e3`, `2E-7`) is a double. Float math has its own explicit
builtin family (`fsqrt`, `fpow`, …), and the compiler picks float or whole-number
arithmetic from what it can see at compile time:

```sdev
set r to 2.5
say fsqrt(r)
say fround(fpow(r, 2.0))
```

A minus works before a decimal too: `say -r` prints -2.5. Dividing whole numbers by 0 gives 0.

`str(x)` gives the text that `say x` prints, and `+` joins a float to a text
without it:

```sdev
set half to 0.5
say "half = " + half                # half = 0.5
say str(1.0 / 3.0)                  # 0.3333333333333333
```

A whole number beside a float becomes one, for `+ - * / %`, `min` and `max`, and for
comparisons. `abs` and `sum` take floats too:

```sdev
say 3 + 2.5                         # 5.5
say 7 / 2.0                         # 3.5
say 7 / 2                           # 3: two whole numbers give a whole one
say 3 is 3.0                        # 1
say 7.5 % 2                         # 1.5, with the sign of the 7.5
say max(3, 2.5)                     # 3
say abs(-2.5)                       # 2.5
say sum([1.5, 2])                   # 3.5
```

`i2f` makes a float of a whole number yourself, `f2i` cuts off what is behind the point:

```sdev
say f2i(fround(i2f(7) / 2.0))       # 4
```

The compiler also follows floats through your program:

- **Lists and tomes** written with only float items — `[0.5, 0.25]`,
  `{ re: 0.5, im: 1.5 }` — hold floats, so their items (and `for each` over
  them, and `values` of such a tome) are floats.
- A **parameter** is a float when calls pass it floats. A call that passes
  a whole-number literal instead (`fmt(2)`) has it converted for you, as
  if you wrote `i2f`. In the same way one that every call gives a text is a
  text: `a + b` joins two of those, and `say a` prints it.
- A **function** that returns a float is float-typed; `return 0` and other
  whole-number literals it returns are converted too.

```sdev
to fmt with x
  return str(f2i(fround(x * 1000.0)))
end
say fmt(1.5)                        # 1500
say fmt(2)                          # 2000

set xs to [0.5, 0.25]
say xs[0] * xs[1]                   # 0.125

set t to { re: 0.5 }
say t["re"] + 0.25                  # 0.75
```

A list, tome, parameter, name or result can also hold floats next to whole numbers
and texts. Then the running program looks at each value:

```sdev
set xs to [2.5, 3, "a"]
for each x in xs
  say x + "!"                       # 2.5! 3! a!
end

to total with ns
  set sum_ to 0
  for each n in ns
    set sum_ to sum_ + n
  end
  return sum_
end
say total([1.5, 2])                 # 3.5
say total([1, 2])                   # 3
```

Some limits remain:

- Under `sdev run` a whole number above about 14 million can be taken for a float in
  a place where floats turn up as well, and one that is no text for a text. Typed
  programs are not affected.
- Adding a float to a value the compiler cannot follow at all (an item four lists
  deep, an argument of a function value with more than 15) is a compile error, as
  `+` may have to join texts. `x * 1.0 + 0.5` works, as `*` never joins.

### Text (Strings)

```sdev
set greeting to "hello"
set other to 'single quotes work too'
say greeting + ", world"      # hello, world
say length(greeting)          # 5
```

### Truth (Booleans)

```sdev
set ok to true
set bad to false
if ok and not bad
  say "both fine"
end
```

### Nothing

```sdev
set missing to nothing
```

Reading a tome key that does not exist also yields nothing.

### Lists

```sdev
set xs to [10, 20, 30]
say xs[0]            # 10
set xs[1] to 99
say length(xs)       # 3
```

### Tomes

```sdev
set config to { "host": "localhost", port: 8080 }
say config["host"]   # localhost
```

---

## Operators

### Arithmetic Operators

| Operator | Meaning | Example |
|----------|---------|---------|
| `+` | Add (also concatenates text) | `2 + 3` → `5` |
| `-` | Subtract / negate | `5 - 2` → `3`, `-x` |
| `*` | Multiply | `4 * 3` → `12` |
| `/` | Divide | `7 / 2` → `3` (int), `7.0 / 2.0` → `3.5` |
| `%` | Remainder | `7 % 2` → `1` |

### Comparison Operators

| Operator | Meaning | Example |
|----------|---------|---------|
| `is` | Equal | `x is 10` |
| `is not` | Not equal | `x is not 10` |
| `<` | Less than | `x < 10` |
| `>` | Greater than | `x > 10` |
| `<=` | Less than or equal | `x <= 10` |
| `>=` | Greater than or equal | `x >= 10` |
| `is N or more` | Natural `>=` | `age is 18 or more` |
| `is N or less` | Natural `<=` | `age is 12 or less` |

### Logical Operators

| Operator | Meaning | Notes |
|----------|---------|-------|
| `and` | Logical AND | short-circuits |
| `or` | Logical OR | short-circuits |
| `not` | Logical NOT | may be stacked: `not not x` |

```sdev
if age is 18 or more and country is "US"
  say "can vote"
end
```

Short-circuiting means the right-hand side only runs when the result still
depends on it.

### String & List Concatenation

```sdev
say "a" + "b"                # ab
say concat("hello, ", "you") # hello, you
```

A number joins without `str` where sdev can see that it is one:

```sdev
set n to 7
say "n = " + n
say n * 2 + " is twice as much"
to label with number_
  return "no. " + number_
end
say label(n + 1)
```

This prints `n = 7`, `14 is twice as much` and `no. 8`. sdev looks at everything a name, a
parameter, a function or a program-wide list is ever given. When that is numbers only, `+`
writes the number. When there are texts as well, or for an item of a list or tome that a
function was handed, the running program looks at the value: what cannot be a text is written
as a number. The same goes for `say v` with a parameter that gets both, and for everything
that takes a text, such as `upper(v)` or `split(v, ",")`; `length(v)` is 0 for a number. Only a number between 1,048,576 and
1,114,111 or above 14 million can be mistaken for a text there, so write `str(…)` around an item that may be that large.

Two such values can be added and compared as well. `a + b` joins when one of them is a text and
adds otherwise, and `a is b` compares texts by their letters:

```sdev
to ends with xs
  return xs[0] + xs[1]
end
say ends(["a", "b"])    # ab
say ends([1, 2])        # 3
```

With a number written out it is different: `v + 1` adds when `v` is not always a text. Keep
decimals apart, too: a list or parameter that gets decimals as well as other things under
`sdev run` does not print them.

### Pipe Operator `|>`

Feed a value into a function, left to right:

```sdev
set nums to [1, 2, 3, 4, 5]
say nums |> sum              # 15
```

### Operator Precedence (high to low)

1. Grouping `( )`, indexing `x[i]`, calls `f(a, b)`
2. Unary `-`, `not`
3. `*`, `/`, `%`
4. `+`, `-`
5. `<`, `>`, `<=`, `>=`
6. `is`, `is not`
7. `and`
8. `or`
9. `|>`

---

## String Operations

Text is a first-class value with a real library behind it:

```sdev
set s to "  Hello, sdev world  "
say trim(s)                       # Hello, sdev world
say upper(trim(s))                # HELLO, SDEV WORLD
say find(s, "sdev")               # 9
say contains(s, "sdev")           # 1
say replace(trim(s), "world", "v2")
say join(split("a,b,c", ","), "-")  # a-b-c
say substr("hello", 1, 3)         # ell
say int("-42") + 1                # -41
```

Byte-level primitives are there when you need to build text character by
character:

```sdev
# uppercase a string one byte at a time
set s to "abc"
set i to 0
set out to ""
while i < length(s)
  set out to out + chr(ord(s, i) - 32)
  set i to i + 1
end
say out             # ABC
```

Splitting with an empty separator yields the individual bytes:

```sdev
for each c in split("abc", "")
  say c
end
```

Output:
```
a
b
c
```

---

## Control Flow

### If / Else — `if` / `else`

```sdev
if age is 18 or more
  say "adult"
else
  say "kid"
end
```

### Else If

Conditions chain as deeply as you like:

```sdev
if score is 10
  say "perfect"
else if score >= 5
  say "good"
else
  say "keep going"
end
```

### While Loop — `while`

```sdev
set i to 0
while i < 5
  say i
  set i to i + 1
end
```

Output:
```
0
1
2
3
4
```

### For-Each Loop — `for each … in`

Walks any list left to right, binding the loop variable on every turn:

```sdev
for each item in ["a", "b", "c"]
  say item
end

for each n in range(5)
  say n          # 0 1 2 3 4
end
```

Iterate a tome through its keys:

```sdev
set t to { "a": 1, "b": 2 }
for each k in keys(t)
  say k + "=" + str(t[k])
end
```

Output:
```
a=1
b=2
```

### Loop Control — `break` / `continue`

Both loop forms accept `break` (leave the loop now) and `continue` (jump to the
next iteration), at any nesting depth:

```sdev
for each x in [1, 2, 3, 4, 5]
  if x is 2
    continue
  end
  if x is 4
    break
  end
  say x          # 1 3
end
```

### Nested Loops

`break` and `continue` always apply to the innermost enclosing loop:

```sdev
for each i in range(3)
  for each j in range(3)
    if j is 2
      break
    end
    say str(i) + "," + str(j)
  end
end
```

---

## Functions

### Basic Functions — `to`

Define with `to <name>`, receive arguments with `with`:

```sdev
to greet with who
  say "hello, " + who
end

greet with "world"
greet("Ada")            # parens form works too
```

Output:
```
hello, world
hello, Ada
```

### Return Values — `return`

```sdev
to double with n
  return n * 2
end

say double with 21      # 42
say double(21)          # 42
```

A function without `return` yields nothing.

### Multiple Parameters

Parameters are listed after `with`, separated by spaces:

```sdev
to add with a b
  return a + b
end
say add(2, 3)           # 5
```

### Forward References

Functions may be called before they are defined — calls are patched at the end
of compilation:

```sdev
say later(3)

to later with n
  return n * n
end
```

### Recursive Functions

```sdev
to fib with n
  if n < 2
    return n
  end
  return fib(n - 1) + fib(n - 2)
end
say fib(20)             # 6765
```

A function can call itself 100,000 times deep and more, how often depends on how many names
it has. A function that never stops calling itself ends in an error, which `rescue` can catch
like any other:

```sdev
to forever with n
  return forever(n + 1) + 1
end
attempt
  say forever(1)
rescue e
  say e    # too many calls inside each other: a function probably calls itself without end
end
```

### Functions over Lists and Tomes

Values are polymorphic at run time, so an untyped parameter still indexes
correctly:

```sdev
to lookup with t k
  return t[k]
end
say lookup({ "q": 42 }, "q")    # 42
say lookup([9, 8, 7], 1)        # 8
```

### Pipelines

```sdev
set nums to [1, 2, 3, 4, 5]
say nums |> sum         # 15
```

---

## Lists

```sdev
set xs to [10, 20, 30]
say length(xs)      # 3
say xs[0]           # 10
set xs[1] to 99
say xs[1]           # 99
```

Iterate the classic way or with `for each`:

```sdev
set total to 0
set i to 0
while i < length(xs)
  set total to total + xs[i]
  set i to i + 1
end
say total
```

Because `range(n)` builds `[0 … n-1]` and `sum(list)` adds up a list of numbers,
most of that is one line:

```sdev
say sum(range(5))   # 10
```

Lists of text work the same way and pair with `join`:

```sdev
#!sdev v2
set names to ["ada", "alan", "grace"]
say join(names, ", ")
```

Output:
```
ada, alan, grace
```

### Joining and Appending Lists (`+` and `list.sdev`)

When either side of `+` is written as a list literal (`[...]`), the self-hosted, reference, and native compilers compile `a + b` via `list_concat_two` (requiring `use "lang/stdlib/v2/list.sdev"`):

```sdev
#!sdev v2
use "lang/stdlib/v2/list.sdev"
set xs to [1, 2]
set ys to xs + [3]
say ys[2]
```

- Calling `xs + ys` when both sides are variables requires `list_concat_two(xs, ys)`.
- To push one item in place, use `list_append(xs, item)`.
- Using `+` with a list without importing `list.sdev` fails at compile time with a clear diagnostic telling you to add `use "lang/stdlib/v2/list.sdev"`.

---

## Tomes (Dictionaries)

A tome is a string-keyed dictionary. Keys may be string literals or bare
identifiers (the identifier is used as the key text):

```sdev
set config to { "host": "localhost", port: 8080 }
say config["host"]        # localhost
say length(config)        # 2
```

Writing a key that does not exist adds it; a tome grows on demand:

```sdev
set scores to {}
set scores["ada"] to 10
set scores["alan"] to 7
set scores["ada"] to 12       # overwrites
say scores["ada"]             # 12
say scores["nobody"]          # 0 — a missing key reads as nothing
```

`length(t)` reports the entry count, and `keys` / `values` return lists in
insertion order, so tomes iterate exactly like lists:

```sdev
set t to { "a": 1, "b": 2 }
for each v in values(t)
  say v
end
```

Output:
```
1
2
```

Indexing dispatches on the value at run time, so lists and tomes can flow
through the same helper functions.

---

## Built-in Output Functions

| Function | Description |
|----------|-------------|
| `say <expr>` | Print a value followed by a newline (statement form, no parens needed) |
| `say(<expr>)` | Same, parenthesised |
| `print(<expr>)` | Alias of `say` |

```sdev
say "hello"
say 42
say [1, 2, 3]
say { "k": 1 }
```

---

## Built-in Number & Float Functions

### Integer helpers

| Function | Description | Example |
|----------|-------------|---------|
| `abs(n)` | How far it is from 0 | `abs(-5)` → `5` |
| `min(a, b)` | Smaller of two | `min(3, 9)` → `3` |
| `max(a, b)` | Larger of two | `max(3, 9)` → `9` |
| `range(n)` | List `[0 … n-1]` | `range(3)` → `[0,1,2]` |
| `sum(list)` | Total of a list of numbers | `sum([1,2,3])` → `6` |
| `random(n)` | Pseudo-random int in `[0, n)` | `random(6)` |
| `int(x)` | Whole number from a text, or a decimal cut off after the point | `int("-42")` → `-42`, `int(2.9)` → `2` |
| `str(n)` | The text `say` prints for a number or a decimal | `str(-42)` → `"-42"`, `str(2.5)` → `"2.5"` |

`random(n)` uses an in-VM xorshift generator rather than a host call, so the
same program prints the same sequence in the browser, in Node and in the
VS Code extension.

### Conversion

| Function | Description |
|----------|-------------|
| `i2f(n)` | Integer → float |
| `f2i(x)` | Float → integer (truncates) |

### Float math

| Function | Description |
|----------|-------------|
| `fneg(x)` | Negate |
| `fabs(x)` | Absolute value |
| `fsqrt(x)` | Square root |
| `fsin(x)`, `fcos(x)`, `ftan(x)` | Trigonometry |
| `fexp(x)` | e^x |
| `flog(x)` | Natural logarithm |
| `fpow(a, b)` | a^b |
| `fceil(x)` | Round up |
| `ffloor(x)` | Round down |
| `fround(x)` | Round to nearest |
| `fbyte(x, i)` | i-th little-endian IEEE-754 byte of a double |

```sdev
set r to 2.5
say fround(fpow(r, 2.0) * 3.14159)
say fsqrt(2.0)
```

`fbyte` is what the self-hosted compiler itself uses to emit float constants —
the language can describe its own literals.

Arithmetic and comparisons on floats need both sides to be values the
compiler knows are floats — see [Floats](#floats) for which values those are.

---

## Built-in String Functions

| Function | Description | Example |
|----------|-------------|---------|
| `length(s)` | String length in bytes | `length("hello")` → `5` |
| `concat(a, b)` | Concatenate two strings | `concat("a","b")` → `"ab"` |
| `upper(s)` | ASCII uppercase | `upper("hi")` → `"HI"` |
| `lower(s)` | ASCII lowercase | `lower("HI")` → `"hi"` |
| `trim(s)` | Strip surrounding whitespace | `trim("  hi  ")` → `"hi"` |
| `substr(s, start, len)` | Clamped substring | `substr("hello",1,3)` → `"ell"` |
| `find(hay, needle)` | Byte index, `-1` when absent | `find("hello","l")` → `2` |
| `contains(hay, needle)` | `1` / `0` | `contains("hello","ell")` → `1` |
| `split(s, sep)` | Split into a list (empty `sep` → bytes) | `split("a,b",",")` → `["a","b"]` |
| `join(list, sep)` | Join a list of strings | `join(["a","b"],"-")` → `"a-b"` |
| `replace(s, old, new)` | Replace every occurrence | `replace("aaa","a","b")` → `"bbb"` |
| `ord(s, i)` | Byte value at index | `ord("A",0)` → `65` |
| `chr(n)` | 1-character string from byte | `chr(65)` → `"A"` |
| `int(s)` | Parse a whole number | `int("42")` → `42` |
| `str(n)` | The text `say` prints for a number or a decimal | `str(42)` → `"42"` |

---

## Built-in List Functions

| Function | Description | Example |
|----------|-------------|---------|
| `length(list)` | Number of elements | `length([1,2,3])` → `3` |
| `list[i]` | Read element | `[1,2,3][0]` → `1` |
| `set list[i] to v` | Write element | — |
| `range(n)` | Build `[0 … n-1]` | `range(3)` → `[0,1,2]` |
| `sum(list)` | Total of a list of numbers | `sum([1,2,3])` → `6` |
| `join(list, sep)` | Join a list of strings | `join(["a","b"],"+")` → `"a+b"` |
| `split(s, sep)` | Produce a list from text | `split("a b"," ")` → `["a","b"]` |
| `mklist(n)` | Allocate a list of `n` slots | `mklist(4)` |

---

## Built-in Tome Functions

| Function | Description |
|----------|-------------|
| `keys(t)` | List of keys, in insertion order |
| `values(t)` | List of values, in insertion order |
| `has(t, k)` | `1` when the key exists, `0` otherwise |
| `length(t)` | Number of entries |
| `t[k]` | Read a value (missing key → nothing) |
| `set t[k] to v` | Write or insert a value |

```sdev
set a to { "x": 1, "y": 2 }
say has(a, "x")        # 1
say has(a, "z")        # 0
say join(keys(a), ",") # x,y
```

---

## File I/O

| Function | Description |
|----------|-------------|
| `read_file(path)` | File contents as text |
| `write_file(path, s)` | Write text, returns bytes written |

```sdev
write_file("notes.txt", "hello from sdev v2")
say read_file("notes.txt")
say length(read_file("notes.txt"))
```

In Node, the CLI and the desktop IDE these hit the real filesystem. In the
browser they map to the IDE's in-memory virtual filesystem, so the same
program runs everywhere.

---

## Networking

| Function | Description |
|----------|-------------|
| `http_get(url)` | Fetch a URL, return the body as text |

```sdev
set page to http_get("https://example.com")
write_file("page.html", page)
say length(page)
```

In the browser `http_get` uses `fetch`, so it is subject to CORS. On the
desktop and CLI it performs a plain HTTP request.

---

## Runtimes & Toolchain

v2 ships with **two independent backends** — pick the one that fits where your
program runs.

| Runtime | Where it runs | How it executes |
|---------|---------------|-----------------|
| **WASM (web)** | Browser IDE, Playground | A hand-written WebAssembly stack VM (`lang/bootstrap/seed.wat` → `public/wasm/sdev-seed.wasm`) executes bytecode emitted by the self-hosted compiler. Zero TypeScript in the language core. |
| **Native ASM (desktop)** | Linux / macOS CLI, Electron, VS Code | The same AST is emitted as x86-64 GAS assembly (`lang/native/codegen-x64.mjs`), assembled with `as` and linked with `ld` into a standalone static ELF. No libc dependency. |

Both backends share the same front end, so a program compiles on either side as
long as you stay inside the shared subset (integers, strings, lists, `if` /
`while`, functions, recursion, and the core builtins). Tomes, floats and the
newer string library are seed-VM only for now;
`lang/parity/report.json` is the authoritative gap list.

Useful scripts:

```bash
node scripts/sdev-native.mjs hello.sdev -o hello   # native build
node scripts/test-wasm-runtime.mjs                 # runtime regression suite
node scripts/test-shim-fixed-point.mjs             # byte-identity vs the oracle
node scripts/test-parity.ts                        # v1/v2/native feature audit
```

---

## Under the Hood (Self-Hosting)

v2 compiles itself. The pipeline is:

```text
source.sdev
   → lang/compiler/lexer.sdev     (tokens)
   → lang/compiler/parser.sdev    (AST)
   → lang/compiler/codegen.sdev   (seed-VM bytecode)
   → seed VM (WASM)  or  lang/native/codegen-x64.mjs (x86-64 assembly)
```

The compiler is itself compiled by a pre-built artifact
(`lang/compiler/driver-artifact.mjs`), so the JavaScript bootstrap
(`lang/bootstrap/compile.mjs`) is no longer on the runtime path — it survives
only as the **oracle** used in testing.

Two invariants are enforced on every change:

- **Semantic fixed point** — programs compiled by the self-hosted compiler
  behave exactly as when compiled by the oracle.
- **Byte-identity fixed point** — the two compilers emit the *same bytes*,
  currently across 66 cases, alongside 45 runtime regression cases.

Feature coverage across v1, v2 and the native track is declared in
\`lang/parity/features.json\` and audited by the sdev-written agent in
\`lang/parity/agent.sdev\`. Opcode tables, memory layout and the full milestone
log live in [Compiler & VM Internals](../06-compiler-and-internals/compiler-and-vm-internals.md); the parity matrix lives in
[Track Parity Matrix](../06-compiler-and-internals/track-parity-matrix.md).

---

## Opt-in Power (Advanced)

Beginners can ignore this section entirely.

### Pattern matching (functional)

```sdev
match result
  ok x    -> say x
  error e -> say "oops: " + e
end
```

### Systems block (manual memory, pointers, FFI)

```sdev
systems
  set buf to bytes 1024
  buf[0] to 42
end
```

### Data query (SQL-ish over any list or table)

```sdev
set adults to from u in users where u.age >= 18 take u.name
```

### Hardware (`board` block)

```sdev
board "uno"
  pin 13 is output
  forever
    turn 13 on ; wait 500ms
    turn 13 off; wait 500ms
  end
end
```

See [Hardware & Boards](../07-domains/hardware-and-boards.md) for the full board reference, and
[ML & LLM Stdlib](../03-standard-library/ml-and-llm-stdlib.md) for the tensor / transformer / self-evolution stack.

---

## Examples & Recipes

### FizzBuzz

```sdev
#!sdev v2
for each n in range(20)
  set i to n + 1
  if i % 15 is 0
    say "FizzBuzz"
  else if i % 3 is 0
    say "Fizz"
  else if i % 5 is 0
    say "Buzz"
  else
    say i
  end
end
```

### Fibonacci

```sdev
to fib with n
  if n < 2
    return n
  end
  return fib(n - 1) + fib(n - 2)
end

for each n in range(10)
  say fib(n)
end
```

### Word frequency counter

```sdev
set text to "the quick brown fox jumps over the lazy dog the fox"
set counts to {}
for each w in split(text, " ")
  if has(counts, w)
    set counts[w] to counts[w] + 1
  else
    set counts[w] to 1
  end
end
for each k in keys(counts)
  say k + ": " + str(counts[k])
end
```

### Caesar cipher

```sdev
to shift with s n
  set out to ""
  set i to 0
  while i < length(s)
    set c to ord(s, i)
    if c >= 97 and c <= 122
      set c to 97 + (c - 97 + n) % 26
    end
    set out to out + chr(c)
    set i to i + 1
  end
  return out
end

say shift("hello world", 3)
```

### Prime sieve

```sdev
to primes with limit
  set out to []
  set n to 2
  while n <= limit
    set ok to true
    set d to 2
    while d * d <= n
      if n % d is 0
        set ok to false
        break
      end
      set d to d + 1
    end
    if ok
      set out to out + [n]
    end
    set n to n + 1
  end
  return out
end

say join(["primes:", str(length(primes(50)))], " ")
```

### CSV-ish parsing into a tome

```sdev
set parts to split("a=1,b=2,c=3", ",")
set t to {}
for each p in parts
  set kv to split(p, "=")
  set t[kv[0]] to int(kv[1])
end
say join(keys(t), "-")     # a-b-c
say sum(values(t))         # 6
```

### Download a page and save it

```sdev
set page to http_get("https://example.com")
write_file("page.html", page)
say "saved " + str(length(page)) + " bytes"
```

### Circle area (floats)

```sdev
to area with r
  return 3.141592653589793 * fpow(r, 2.0)
end
say fround(area(2.5))
```

---

## Error Handling

Wrap risky work in `attempt … end`. A `throw` inside the block — at any call
depth — jumps to the matching `rescue`, which may bind the message.

```sdev
attempt
  say "working"
  throw "disk is on fire"
  say "never runs"
rescue e
  say "caught: " + e
end
say "carrying on"
```

```
working
caught: disk is on fire
carrying on
```

- `rescue` may omit the binding: `rescue` alone discards the message.
- `attempt` blocks nest; a `throw` inside a `rescue` propagates outward.
- A `throw` with no enclosing `attempt` stops the program as a failure:
  `sdev run` prints `error: disk is on fire` after what the program printed
  before, and exits with 1.
- Messages are ordinary strings, so build them with `+` and `str()`:
  `throw "bad index " + str(i)`.

```sdev
to parse_port with s
  set p to int(s)
  if p < 1
    throw "not a port: " + s
  end
  return p
end

attempt
  say parse_port("8080")
  say parse_port("nope")
rescue why
  say why
end
```

```
8080
not a port: nope
```

### Converting text to numbers

`int(s)` yields an integer, `num(s)` a float. Neither raises — unparseable
text becomes `0` / `0.0`. `num` gives the decimal nearest to the text, however many digits it
has, and also reads `"2.5e3"` (2500) and `"1e-7"`; `int` stops at the first character that
is no digit. When it matters, write `exact(int(s))?`, which fails instead:
see [Numbers that do not fit](records-tests-and-safety.md#numbers-that-do-not-fit).

Both also take numbers: `int(2.9)` is 2, `int(-2.9)` is -2 and `num(5)` is 5.0. A parameter
without a type could hold anything; `int` and `num` take a text or a whole number there. Give
it a type (`with a: number`) when it holds a decimal or a number of a million or more.

```sdev
say int("42") + 1
say num("3.5") + 0.5
say f2i(num("42.9"))
```

```
43
4
42
```

---

## Function Values

`ref NAME` turns a declared function into a value; `call TARGET(args)` runs
one. Function values are ordinary values — store them in variables, lists and
tomes, or pass them to other functions.

```sdev
to twice with n
  return n * 2
end

set f to ref twice
say call f(21)
```

```
42
```

Passing behaviour into a function:

```sdev
to inc with n
  return n + 1
end
to apply_twice with fn v
  return call fn(call fn(v))
end
say apply_twice(ref inc, 5)
```

```
7
```

A dispatch table built from a tome:

```sdev
to add with a b
  return a + b
end
to mul with a b
  return a * b
end

set ops to {"add": ref add, "mul": ref mul}
for each k in keys(ops)
  set op to ops[k]
  say k + " -> " + str(call op(3, 4))
end
```

```
add -> 7
mul -> 12
```

Notes:
- `ref` only names top-level functions. For anonymous functions that remember
  surrounding state, use `make` (below).
- The call target must be a variable holding a function value:
  `set op to ops[k]` first, then `call op(...)`.
- Arity is not checked on indirect calls; pass the number of arguments the
  target declares.

---

## Closures — `make`

`make` builds an anonymous function value inline. It takes an optional
parameter list (`with a b`) and an optional capture list (`capture n k`), a
newline, a body, and `end`. Call it exactly like any other function value,
with `call`.

```sdev
set f to make with a
  return a + 1
end
say call f(41)
```

```
42
```

Captures are listed explicitly and copied **by value** when the closure is
created — later changes to the outer variable do not affect it:

```sdev
set n to 10
set add_n to make with a capture n
  return a + n
end
say call add_n(5)
set n to 99
say call add_n(5)
```

```
15
15
```

Closures are ordinary values, so they can be returned from functions — the
classic factory:

```sdev
to adder with n
  return make with x capture n
    return x + n
  end
end

set a5 to adder(5)
set a9 to adder(9)
say call a5(1)
say call a9(1)
```

```
6
10
```

…and passed straight into higher-order functions:

```sdev
to apply with g v
  return call g(v)
end
set b to 7
say apply(make with x capture b
  return x + b
end, 5)
```

```
12
```

Notes:
- Captures must be named. A bare outer variable used inside a `make` body
  without appearing in `capture` is not in scope.
- Capture is by value at creation time; there is no shared mutable cell.
- A closure body has its own locals; `set` inside the body never touches the
  enclosing scope.
- Nested `make` closures inside functions preserve enclosing local slots cleanly.
- Under the hood a closure is a heap object holding the code offset, the
  capture count and the captured values (opcode `CLOSURE` 0xC5); `call`
  (`CALLV` 0xC4) appends the captures after the arguments as extra locals.

---

## Kinds — objects and methods

A **kind** is v2's class. It groups methods; an instance is a tome whose
entries are those methods, so fields are just tome keys you set at runtime.

```sdev
kind Counter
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
say c.bump()      # 6
say c.bump()      # 7
c.show("count=")  # count=7
say c.n           # 7
```

Rules:
- Only a line that **starts** with `kind Name` declares a class. Elsewhere, `kind` is an ordinary identifier usable as a variable, parameter, or field name (`set kind to "ball"`).
- `kind Name` … `end` declares the kind. Inside it, every method is an
  ordinary `to NAME with …` block whose **first parameter is the receiver**.
  Call it `self` by convention — it is a plain parameter, not a keyword.
- `new Name` (parentheses optional, no constructor arguments) creates an
  instance. Initialise it by calling a method: `c.start(5)`.
- `obj.field` reads a field, `set obj.field to v` writes one. Fields spring
  into existence on first write, exactly like tome keys.
- `obj.method(a, b)` calls a method; the receiver is passed automatically as
  the first argument. The receiver must be a variable, not an expression.
- Methods may call other methods on the same object: `self.area()`.
- Objects are ordinary values: store them in lists and tomes, pass them to
  functions, return them.

Typing note: a method call is treated as returning text when **any** kind
declares a method of that name that returns text; otherwise it is a number.
Field reads are numbers, so print a text field with `say str(obj.f)` only
when it really is a number — a text field prints correctly with
`say obj.f` only if you keep it in a variable typed by a text-returning
method. When in doubt, expose text through a method.

### Inheritance — `extends` and `super`

A kind can extend another kind declared earlier in the file:

```sdev
kind Animal
  to legs with self
    return 4
  end
  to name with self
    return "animal"
  end
  to intro with self
    return "I am a " + self.name()
  end
end

kind Dog extends Animal
  to name with self
    return "dog/" + super.name()
  end
end

set d to new Dog()
say d.legs()     # 4      — inherited unchanged
say d.name()     # dog/animal
say d.intro()    # I am a dog/animal — inherited method, child override
```

Rules:
- `kind Child extends Parent` — the parent must already be declared.
- The child inherits every parent method it does not declare itself.
- Declaring a method with the same name overrides the parent's.
- `super.m(args)` inside a child method calls the **parent's** version, with
  the current receiver passed automatically. `super` is bound to the class
  the method is written in, not to the receiver's class, so a three-level
  chain (`C` → `B` → `A`) walks up one level at a time instead of looping.
- Chains are unlimited in depth; multiple inheritance is not supported.

Under the hood: `kind` is desugared before parsing — the header and closing
`end` disappear and each method becomes a top-level function named
`Kind_method`. `new` emits a `TNEW` sized to the method count plus one
`PUSH_STR` / function value / `TSET` triple per method; `obj.m(a)` reads the
target with `TGET` and calls it with `CALLV`. Inheritance copies the parent's
entries into the child's table, and `super.m()` is rewritten to a call on a
class-qualified hidden key (`super_Child_m`) bound to the parent's function,
which is what makes super resolution static.

---

## Modules — `use`

Split a program across files. A line whose only content is `use "path"`
is replaced by the contents of that file before anything else happens.

`math.sdev`:

```
to triple with n
  return n * 3
end
```

`main.sdev`:

```
use "math.sdev"
say triple(14)      # 42
```

Rules:

- The directive must be the whole line: `use "path"` (double quotes).
- Paths are resolved by the host — the CLI, zero-host VM, and desktop IDE read them from
  disk relative to the working directory; the **browser IDE** lazily loads every standard library
  module under `lang/stdlib/**/*.sdev` (`withStdlib()`), resolves `@user/lib@version` packages
  via the Library Registry, and resolves workspace files.
- Modules may `use` other modules; transitive dependencies and nesting are resolved automatically.
- **Include-once**: a path already pulled in is skipped the second time, so
  diamond dependencies (`a` uses `c`, `b` uses `c`, main uses both) are
  safe and `c` is emitted exactly once.
- There is no namespacing yet: everything a module defines lands in the
  same global scope, so prefix names you intend to export.
- Line numbers stay honest — each directive contributes the module text
  followed by a newline, so errors inside a module point at the module.

Under the hood this is a source→source prelink pass that exists twice, in
lockstep: `prelink()` in the JS bootstrap and `prelink_source` in
`lang/compiler/codegen.sdev`, both producing byte-identical text so the
self-hosted compiler stays a fixed point.

---

## Writing sdev in Your Own Language

sdev is not English-only, and the translator is part of the language, not an
editor add-on. Every entry point that reaches the toolchain — the IDE, the
`sdev` CLI, and `runWasm` — translates the source onto the canonical v2
surface before compiling.

```sdev
#!sdev v2
нека възраст бъде 21
ако възраст е 18 или повече
  кажи("голям")
край
```

```text
голям
```

How it works:

- **Detection** — `translateSource(src, 'auto', { target: 'v2' })` scores the
  source against every keyword table and picks the language, or you pass one
  (`--lang Bulgarian`, or the IDE's language picker).
- **v2 surface** — each table entry is mapped through `V1_TO_V2`
  (`forge → set`, `be → to`, `ponder → if`, `speak → say`, …) and extended with
  v2-only words per language (`end`, `each`, `with`, `has`, `more`, `less`,
  `match`, `call`). Classic v1 output is still available with `target: 'v1'`.
- **Conditions** — languages that use one word for binding and comparison
  (`е`, `es`, `ist`) resolve to `is` inside `if` / `while`, and to `to`
  in `set`.
- **Strings and comments** are never touched.
- **Dialects** — words owned by the active dialect are protected from the
  natural-language pass, then `canonicalize()` maps them to plain v2. So a
  Bulgarian dialect and Bulgarian keywords can be used in the same file.
- **Identifiers** may be written in any script. The self-hosted lexer treats
  every UTF-8 byte as a letter, so `възраст`, `αριθμός`, and `名前` are names.

```ts
import { translateForDialect } from '@/lang';
const { translated } = translateForDialect(src, 'auto', activeDialect, 'v2');
```

---

## Pre-Flight Compiler Diagnostics

Because the self-hosted v2 compiler runs directly on the Seed VM with no runtime error channel of its own, both `bin/sdevhost.mjs` and the browser `runWasm` bridge validate programs with the reference compiler (`src/lang-bridge/oracle/compile.mjs`) before execution and surface exact diagnostics instead of silent wrong results:

| Mistake | Error Reported |
| --- | --- |
| Calling an undeclared function | `unknown function <name>` |
| Wrong argument count | `<fn>: expected <n> args, got <m>` |
| `list + list` without `list.sdev` | Prompts you to add `use "lang/stdlib/v2/list.sdev"` |
| Instantiating an undeclared `kind` | `unknown kind <Name>` |
| `break` outside a loop | `break outside of a loop` |

---

## Low-Level: Memory, Shapes, Interrupts and Tasks

v2 talks to hardware with small libraries written in SDEV. Add the `use` line for what you need:

| `use "lang/stdlib/v2/…"` | Gives you |
| --- | --- |
| `hw.sdev` | `ram_take`, `peek8`…`peek64`, `poke8`…`poke64`, `bit_*`, `barrier`, `asm`, `sysreg_read/write`, `link_addr` |
| `irq.sdev` | `on_interrupt`, `interrupts_on/off`, `irq_enable/disable/trigger`, `wait_for_interrupt`, `timer_*` |
| `tasks.sdev` | `task_spawn(ref f, arg)`, `task_yield`, `task_join`, `task_done`, `task_id`, `tasks_preempt` |
| `atomic.sdev` | `atomic_*`, `lock_*` |
| `alloc.sdev` | `arena_*`, `pool_*`, `bytes_*` |
| `ffi.sdev` | `c_fn`, `c_call`, `c_export(ref f)`, `c_mock`, `c_string`, `c_text` |

A **shape** names the fields of a memory layout. A file with a shape gets `hw.sdev` by itself:

```sdev
shape Counter
  hits u32
  last u16
  flags u8
end

set c to Counter at ram_take(size_of(Counter))
set c.hits to 41
set c.hits to c.hits + 1
set c.last to 0xBEEF
say c.hits
say c.last
say size_of(Counter)
```

This prints `42`, `48879` and `8`. Fields are `u8`–`u64`, `i8`–`i64`, an earlier shape, `[N] type` arrays, and `at OFF` for a fixed offset. Hosted runtimes simulate memory; `sdev native file.sdev --target aarch64-none` or `riscv64-none` makes every `peek`, `poke` and field access a real instruction on a board.

Read [Low-level SDEV](low-level-sdev.md) for the guide, the [low-level function reference](low-level-reference.md) for every function, and the [bare-metal guide](../06-compiler-and-internals/bare-metal-guide.md) for building for boards.

---

## Not Yet in v2

v2 is the newer track; some v1 features have not landed yet. Use v1 (or the
mixed workflow: `#!sdev v1` for those files) until they do. The authoritative,
machine-checked list is `lang/parity/report.json`.

| Feature | v1 | v2 | Notes |
|---------|----|----|-------|
| Classes (`essence` / `new`) | yes | `kind` / `new` | see "Kinds" above |
| Inheritance (`extend`, `super`) | yes | `extends` / `super` | single inheritance chain supported (multiple inheritance in v1 only) |
| Lambdas / closures (`(x) -> x * 2`) | yes | `make … capture … end` | plus `ref` / `call` function values |
| Imports | `summon` (Gist) | `use "path"` & `use "@user/lib"` | works on CLI, native, and website (`lang/stdlib/v2/*` bundled) |
| Async / await / spawn | yes | planned | |
| Ternary `~` | yes | use `if` / `else` | |
| Sets, Maps, Queues, Stacks, LinkedList | yes | build from lists / tomes | |
| Matrix & graphics APIs | yes | `lang/stdlib/v2/matrix.sdev`, `graphics.sdev`, `turtle.sdev` | pure-SDEV v2 modules + SVG emission |


---

## v1 → v2 Cheat Sheet

| v1 | v2 |
|----|----|
| `forge x be 10` | `set x to 10` |
| `speak("hi")` | `say "hi"` |
| `conjure add(a, b) :: … ;;` | `to add with a b … end` |
| `yield x` | `return x` |
| `ponder x > 0 :: … ;;` | `if x > 0 … end` |
| `otherwise :: … ;;` | `else … end` |
| `cycle x < 10 :: … ;;` | `while x < 10 … end` |
| `iterate n through xs :: … ;;` | `for each n in xs … end` |
| `yeet` / `skip` | `break` / `continue` |
| `yep` / `nope` / `void` | `true` / `false` / `nothing` |
| `also` / `either` / `isnt` | `and` / `or` / `not` |
| `equals` / `differs` | `is` / `is not` |
| `measure(x)` | `length(x)` |
| `etch(a, b)` | `concat(a, b)` |
| `shatter(s, sep)` / `weave(l, sep)` | `split(s, sep)` / `join(l, sep)` |
| `locate(s, sub)` | `find(s, sub)` |
| `snatch(s, a, b)` | `substr(s, start, len)` |
| `inscriptions(t)` / `contents(t)` | `keys(t)` / `values(t)` |
| `:: "k": 1 ;;` | `{ "k": 1 }` |
| `attempt :: … ;; rescue e :: … ;;` | `attempt … rescue e … end` |
| `essence Point :: … ;;` | `kind Point … end` |
| `new Point()` / `obj.field` | `new Point` / `obj.field` |
| `throw "msg"` | `throw "msg"` |
| `num("3.5")` | `num("3.5")` |

To port a v1 file, either rewrite it or just add `#!sdev v1` on line 1 and keep
the old syntax working forever.

---

## Complete Reference Card

### Keywords

| Keyword | Purpose |
|---------|---------|
| `set` | Assign (declare or reassign) a variable |
| `to` | Introduce the target of `set`, and declare a function |
| `with` | Introduce function parameters / call arguments |
| `return` | Return a value from a function |
| `if` | Conditional |
| `else` | Else clause (`else if` chains) |
| `while` | While loop |
| `for each` | For-each loop over a list |
| `in` | Used with `for each` |
| `break` | Exit the innermost loop |
| `continue` | Skip to the next iteration |
| `end` | Close any block |
| `and` | Logical AND (short-circuit) |
| `or` | Logical OR (short-circuit) |
| `not` | Logical NOT |
| `is` / `is not` | Equality / inequality |
| `true` / `false` | Boolean values |
| `nothing` | Empty value |
| `say` | Print statement |

### Special Symbols

| Symbol | Purpose |
|--------|---------|
| `#` | Line comment |
| `#!sdev v2` | Version marker (first line) |
| `[ ]` | List literal / indexing |
| `{ }` | Tome literal |
| `( )` | Grouping and call arguments |
| `\|>` | Pipe operator |
| `+ - * / %` | Arithmetic |
| `< > <= >=` | Comparison |
| `"` / `'` | String delimiters |

### All builtins at a glance

- **Output:** `say`, `print`
- **Core:** `length`
- **Text:** `concat`, `ord`, `chr`, `str`, `upper`, `lower`, `trim`, `substr`,
  `find`, `contains`, `split`, `join`, `replace`
- **Numbers:** `int`, `abs`, `min`, `max`, `range`, `sum`, `random`
- **Floats:** `i2f`, `f2i`, `fneg`, `fabs`, `fsqrt`, `fsin`, `fcos`, `ftan`,
  `fexp`, `flog`, `fpow`, `fceil`, `ffloor`, `fround`, `fbyte`
- **Lists:** `mklist`, plus `[…]` literals and `x[i]` indexing
- **Tomes:** `keys`, `values`, `has`, plus `{…}` literals and `t[k]`
- **Host I/O:** `read_file`, `write_file`, `http_get`

### Quick Reference Examples

```sdev
#!sdev v2

# ── Variables ──
set x to 42
set name to "Alice"

# ── Conditionals ──
if x > 40
  say "big"
else if x > 20
  say "medium"
else
  say "small"
end

# ── Loops ──
for each n in range(5)
  if n is 3
    break
  end
  say n
end

set i to 0
while i < 3
  say i
  set i to i + 1
end

# ── Functions ──
to add with a b
  return a + b
end
say add(2, 3)

# ── Lists ──
set xs to [1, 2, 3]
set xs[0] to 9
say sum(xs)

# ── Tomes ──
set t to { "a": 1, b: 2 }
set t["c"] to 3
for each k in keys(t)
  say k + "=" + str(t[k])
end

# ── Text ──
say upper(trim("  sdev  "))
say join(split("a,b,c", ","), "-")

# ── Floats ──
say fround(fsqrt(2.0) * 100.0)

# ── Files & network ──
write_file("out.txt", "hi")
say read_file("out.txt")
```

## The understanding agent

sdev reads intent, not just syntax. Before the lexer, the parser or any code
generation runs, the understanding agent reads the whole file and turns however
you wrote it into canonical sdev:

```
output Hello
out Nothing
name1 will be Twenty
terminal name1
```

becomes

```
say "Hello"
say nothing
set name1 to 20
say name1
```

The agent works in three layers, in this order:

1. **Rules** — a large built-in vocabulary of ways people write output,
   assignment, conditions, loops, functions and comparisons. Offline, instant.
2. **Memory** — every program you run teaches it your own words. The next file
   that uses them needs no thinking at all.
3. **AI brain** — only when lines still make no sense. By default SDEV uses its
   zero-install, free local AI tiers first: the pre-baked **Micro-Brain** (`<50MB` WebGPU/SIMD),
   in-browser **WebLLM** (`Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC`), or a self-hosted local
   model server (**Ollama**, **LM Studio**, **llama.cpp**, **LocalAI** via `SDEV_AGENT_LOCAL_URL`).
   It escalates to the website edge function (`sdev-agent`) when `!#agent:online` is set or enabled
   in Settings. See [Understanding Agent & Local AI](../04-ai-and-causal-engine/understanding-agent-and-local-brain.md).

Directives, written anywhere in the file:

| Directive | Meaning |
| --- | --- |
| `!#agent:off` | Run the file exactly as written |
| `!#agent:on` | Always understand, even if the file already parses |
| `!#agent:auto` | Default: understand only when needed |
| `!#agent:strict` | Rules and memory only — never guess |
| `!#agent:local` | Keep the AI brain on this machine |
| `!#agent:online` | Use the hosted brain |
| `!#agent:learn:off` | Do not learn from this file |

A file the agent's reading cannot run falls back to the file as written, so the
agent can never make a working program stop working. In the IDE, you can also run
without the understander at any time with **Run without Understanding** (`Ctrl+Shift+Enter`),
force a fresh reading with **Re-understand**, or toggle the canonical translation **Preview**.

From the command line:

```
sdev run app.sdev --explain      # show what it understood, line by line
sdev agent status                # what it has learned from you
sdev agent understand app.sdev   # print the canonical sdev
sdev agent promote "My way"      # turn what it learned into a dialect
sdev agent forget                # clear its memory
sdev run app.sdev --no-agent     # off for this run
```

`sdev agent promote` writes a real dialect from your own words, so your way of
writing becomes a first-class dialect you can share — but you never need one:
the agent understands you without it.
