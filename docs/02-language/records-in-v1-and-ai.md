# Records, Tests & Tasks in v1 and `!#ai`

Everything from [Records, Tests & Safety](records-tests-and-safety.md) is there in classic
sdev (v1) and in `!#ai` files too: records, choices, `match`, code for any type, traits,
declared failures, services and layers, tests, tasks and channels, models, `once` values,
`todo`, and every v2 library. You keep writing the way v1 or `!#ai` is written. There is no
switch and no first line to add.

The other page explains what each feature does and when to use it. This one shows how it is
spelled here, and what is different.

## In v1

```sdev
// v1: records and choices
record User deriving show, eq ::
  name: text
  age: number be 18
;;

choice Shape ::
  Circle(r: number)
  Box(w: number, h: number)
  Dot
;;

conjure describe(s: Shape) returns text ::
  yield match s ::
    Circle r ponder r > 100 -> "a huge circle"
    Circle r -> "a circle of " + r
    Box w h -> f"{w} by {h}"
    otherwise -> "a dot"
  ;;
;;

forge ana be User("Ana")
speak(ana)                                //= User(name: Ana, age: 18)
speak(User(..ana, age: 30).age)           //= 30
iterate s through [Circle(3), Box(2, 5), Dot] :: speak(describe(s)) ;;
//= a circle of 3
//= 2 by 5
//= a dot
```

| In v2 | In v1 | In `!#ai` |
| :--- | :--- | :--- |
| `record P` … `end` | `record P ::` … `;;` | `record P {` … `}` |
| `x is number or 0` | `x: number be 0` | `x: number = 0` |
| `to f with n: number returns text` | `conjure f(n: number) returns text ::` | `f f(n: number) returns text {` |
| `to first of T with xs: list of T` | `conjure first of T(xs: list of T) ::` | `f first of T(xs: list of T) {` |
| `set n: number to 1` | `forge n: number be 1` | `v n: number = 1` |
| `set r to match x` | `forge r be match x ::` | `v r = match x {` |
| `Circle r if r > 9 -> …` | `Circle r ponder r > 9 -> …` | `Circle r if r > 9 -> …` |
| `else -> …` | `otherwise -> …` | `: -> …` |
| `rescue TooBig size` | `;; rescue TooBig size ::` | `} catch TooBig size {` |
| `together` … `start` | `together ::` … `start ::` | `together {` … `start {` |
| `test "name"` | `test "name" ::` | `test "name" {` |
| `x => x + 1` | `x -> x + 1` | `x -> x + 1` |
| `use "lang/stdlib/v2/zip.sdev"` | the same | the same |

The other words are the same everywhere: `returns`, `needs`, `fails`, `requires`, `ensures`,
`deriving`, `where … can …`, `defer`, `fail`, `provide`, `channel of`, `shared(…)`,
`Some`, `None`, `?`, `??`.

### Failures

```sdev
// v1: a failure that is part of what a function says
record TooBig ::
  size: number
;;

conjure load(n: number) returns text fails TooBig ::
  defer speak(f"done with {n}")
  ponder n > 10 :: fail TooBig(n) ;;
  yield f"loaded {n}"
;;

speak(load(50) ?? "nothing")
//= done with 50
//= nothing
attempt ::
  speak(load(3)? + ", " + load(20)?)
;; rescue TooBig size ::
  speak(f"{size} was too big")
;;
//= done with 3
//= done with 20
//= 20 was too big
```

### Tasks, channels and tests

```sdev
// v1: tasks and tests
conjure total(xs) ::
  forge t be 0
  iterate x through xs :: t be t + x ;;
  yield t
;;

forge lines be channel of text limit 2
together ::
  start ::
    lines.send("hello")
    lines.send("world")
    lines.close()
  ;;
  iterate line through lines :: speak(line) ;;
;;
//= hello
//= world

test "adds" ::
  insist total([1, 2, 3.5]) equals 6.5
;;

test "both are counted" in any order ::
  forge hits be shared(0)
  together ::
    start hits.change(n -> n + 1)
    start hits.change(n -> n + 1)
  ;;
  insist hits.get() equals 2
;;
```

`sdev test file.sdev` runs the tests, with all the options it has for v2.

## In `!#ai`

```sdev
!#ai
choice Shape {
  Circle(r: number)
  Dot
}
trait Named {
  f title(self) returns text
}
record Dog { name: text }
implement Named for Dog {
  f title(self) {
    r "dog " + self.name
  }
}
f describe(s: Shape) returns text {
  r match s {
    Circle r -> "circle " + r
    : -> "dot"
  }
}
p(describe(Circle(3)))
p(Dog("Rex").title())
//= circle 3
//= dog Rex
```

The translation goes both ways and is fixed: no model is asked.

## What stays v1

Values without a type keep v1's rules. `7 / 2` is `3.5`, `yep` and `nope` print as before, a
list may hold anything, `x.upper()` calls `upper(x)`, functions may leave values out, and
essences, slices, `f"{x:.2f}"` and `attempt` work as they always did:

```sdev
// v1: typed and untyped side by side
record Mark ::
  points: number
;;
forge things be [Mark(7), 7 / 2, "seven", [1, void]]
iterate t through things ::
  ponder t is Mark :: speak("mark " + t.points) ;; otherwise :: speak(t) ;;
;;
//= mark 7
//= 3.5
//= seven
//= [1, void]
```

A type is a promise. Where you write one, it is checked: before the program runs when sdev
can see the mistake, otherwise at that moment.

- `number` is a whole number, as in v2. Write `decimal` for `2.5`, or no type at all.
- `list of number` is a v1 list that takes only numbers. `list`, `tome` and `anything` ask
  for nothing.

## What is different

A v1 file with one of these features is compiled, like v2, instead of read by v1's
interpreter. That makes it faster and lets `sdev native` build it, but a few things of v1
are not there yet. sdev says so by name, before the program starts.

- **Functions.** About 270 of v1's functions are there: text, lists, tomes, numbers, JSON,
  `Set`, `Map`, `Stack` and so on. Drawing, web pages, matrices, SQL, statistics and OCE are
  not (`matmul() is one of v1's functions that programs with records, tasks or tests do not
  have yet`). For files, HTTP, windows and pictures use the v2 libraries.
- **Syntax.** `feature`, `enfold`, decorators, generators (`exhale`, `delegate`), sets written
  `{| … |}` and `summon` are refused. Bring in another file with `use "file.sdev"` on a line
  of its own; it may be v1 or v2.
- **Nonsense stops.** `sqrt(nope)` or `bitAnd("a", 3)` stop with a message, where v1 makes a
  number of them.
- **Python.** `sdev-interpreter.py` runs plain v1 and `!#ai`. For a file with these features
  it says to use `sdev run`.
- **Tools that step through v1**, such as time travel in the Studio, do not open these files.

A v1 file that uses none of the features is not touched: v1's interpreter runs it exactly as
before. Names of your own such as `record`, `test` or `match` stay names.
