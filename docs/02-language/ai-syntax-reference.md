# sdev:ai — The AI Syntax Reference

The AI syntax is a compact way to write sdev, designed for how AI models generate code: every statement says what it is in its first token, blocks always use `{ … }`, and the operators are the familiar `== != && || !`. Fewer tokens means faster, cheaper generation — and it is just as easy for people to read.

A file that uses it starts with `!#ai` as its first code line. Before the program runs, it is translated to canonical sdev, so everything normal sdev can do works here too. The reverse direction also exists: any canonical program can be shown in the AI form with **Edit → Open as sdev:ai** in the IDE.

## The two rules

1. **The first code line is `!#ai`.** This tells sdev to read the file in the AI syntax.
2. **One statement per line, blocks in `{ }`.** There are no indentation rules and no guessed closings — every block opens with `{` and closes with `}`.

Comments use `//`, exactly like canonical sdev, and blank lines are kept as they are.

## Statements

| AI form | Becomes | What it does |
| --- | --- | --- |
| `v x = 5` | `forge x be 5` | Create a variable |
| `k MAX = 3` | `fixed MAX be 3` | Create a constant that cannot change |
| `x = x + 1` | `x be x + 1` | Change a variable, list slot, or field |
| `x += 2` | `x be x + (2)` | Add to a variable (`-=`, `*=`, `/=` work too) |
| `p(x)` | `speak(x)` | Print a value |
| `f add(a, b) {` | `conjure add(a, b) ::` | Start a function |
| `r a + b` | `yield a + b` | Return a value (`r` alone returns nothing) |
| `? x > 3 {` | `ponder x > 3 ::` | If |
| `} :? x > 1 {` | `;; otherwise ponder x > 1 ::` | Else if |
| `} : {` | `;; otherwise ::` | Else |
| `w i < 3 {` | `cycle i < 3 ::` | While loop |
| `each n in xs {` | `iterate n through xs ::` | Loop over a list |
| `brk` | `yeet` | Leave the loop |
| `next` | `skip` | Jump to the next loop round |
| `c Dog {` | `essence Dog ::` | Start a class |
| `c Dog : Animal {` | `essence Dog extend Animal ::` | A class that builds on another class |
| `s Reg {` | `shape Reg ::` | Start a shape: a memory layout, one `name type` field per line |
| `v r = Reg at addr` | `forge r be Reg at addr` | View the memory at `addr` as a `Reg` |
| `throw "message"` | `hurl "message"` | Raise an error |
| `try {` | `attempt ::` | Start a protected block |
| `} catch e {` | `;; rescue e ::` | Handle an error |
| `} finally {` | `;; ensure ::` | Always run this, error or not |
| `}` | `;;` | Close any block |

Anything that is not one of these forms — a call to a built-in command, for example — is passed through as normal sdev, so the whole standard library is available.

## Operators and values

The AI syntax uses the operators AI models already know. They are translated to the canonical words before the program runs:

| AI form | Becomes |
| --- | --- |
| `==` | `equals` |
| `!=` | `differs` |
| `&&` | `also` |
| `\|\|` | `either` |
| `!` | `isnt` |
| `true` / `false` | `yep` / `nope` |
| `null` | `void` |

Text inside quotes is never touched, so `p("a == b")` prints exactly `a == b`.

## A complete example

```sdev
!#ai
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
```

This prints `big: 6`. Save it as a `.sdev` file and run it — the first line does all the work.

## Error handling example

```sdev
!#ai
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
```

This prints `caught: cannot divide by zero` and then `done`.

## Records, tests, tasks and the rest

`record`, `choice`, `match`, traits, declared failures, layers, `test` blocks, `together`, channels
and models are there too, with `{ }` for their blocks:

```sdev
!#ai
record Point { x: number }
f far(p: Point) returns truth {
  r p.x > 100
}
p(far(Point(5)))
```

See [Records, Tests & Tasks in v1 and `!#ai`](records-in-v1-and-ai.md). Such a file is compiled, so
it runs with `sdev run` and in the browser, but not in `sdev-interpreter.py`.

## Common mistakes

- **Forgetting `!#ai`.** Without the first line the file is read as canonical sdev, and `v x = 5` will not mean anything.
- **Indentation-only blocks.** The AI syntax always needs `{ }` — a line like `? x > 3` with an indented line under it is not a block. (Note: `sdevCloseAiBraces` automatically closes missing trailing `}` blocks when repairing LLM outputs.)
- **Splitting a statement across lines.** Each statement lives on one line; only blocks span lines.
- **Using canonical words inside conditions.** Write `x == 3 && y != 4`, not `x equals 3 also y differs 4` — the translator adds the canonical words for you.

## Built-in Causal Engine & Tooling Integration

- On the website, `!#ai` files have all OCE (`oce_*`), `bits_*`, and `mem_*` functions built in (see `examples/oce/gravity-ai.sdev`). The standalone Python interpreter (`sdev-interpreter.py`) runs `!#ai` files too: it carries the same `lang/agent/ai-dialect.sdev` translator and runs it itself, so a file prints the same output there as in the browser (`npm run test:python-parity`). `--translate-only` prints the canonical form.
- Plain-language requests in the IDE (such as `"make a window that is a calculator"`) are routed directly through the Understanding Agent (`lang/agent/ai-dialect.sdev` & `brain.sdev`) and converted into canonical SDEV.
- Use **Edit → Open as sdev:ai** / **Open as plain sdev** in the Web IDE to convert files cleanly in either direction. See [Understanding Agent & Local AI Brain](../04-ai-and-causal-engine/understanding-agent-and-local-brain.md).

## Low-level code

`sdev:ai` has every low-level function of classic sdev built in (`ram_take`, `peek`/`poke`, interrupts, tasks, atomics, arenas, C calls, floats), and writes shapes as `s Name { … }`:

```sdev
!#ai
s Counter {
  hits u32
  last u16
  flags u8
}

v c = Counter at ram_take(size_of(Counter))
c.hits = 41
c.hits = c.hits + 1
p(c.hits)
p(size_of(Counter))
```

This prints `42` and `8`. **Edit → Open as sdev:ai** turns a classic file with shapes into this form, and back. See [Low-level SDEV](low-level-sdev.md), where every example is also written in `sdev:ai`.
