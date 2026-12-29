# sdev Cortex — Language Specification (draft 0.1)

> **Status:** draft 0.1. **Phase 1 (the core language) is implemented** in `src/lang/cortex/` and gated by `npm run test:cortex`; §16.1 lists what it settled. The AI constructs (Phase 2) and training (Phase 3) are design only.

Cortex is the version of sdev written **by AI models**, for **building AI**: prompts with checked structured output, agents with declared tools, evals with replayable model calls, and model training. People read and review Cortex; models write it.

It sits beside v1, v2 and `!#ai`. It has its own syntax, and it compiles to **canonical sdev v2**, so it runs everywhere v2 runs (seed VM, native backend, self-hosted path) without a new runtime.

---

## 1. Goals and non-goals

**Goals**

1. **A model writes it correctly the first time.** Use the syntax models have seen most (`let`, `fn`, `if`, `for`, braces), with one canonical layout and a grammar a model can be constrained to while it generates.
2. **Every item can be written alone.** Each top-level item states its whole contract: types, effects and imports. A model can write or replace one item while seeing only the signatures it uses (`sdev sig`).
3. **Mistakes are caught before the code runs.** Made-up names, wrong argument counts, type errors, undeclared side effects and tensor shape mismatches are compile errors, reported as JSON a model can act on.
4. **Edits by name.** Every top-level item has a unique name, and tools edit items by name, never by line number.
5. **AI is part of the language.** `model`, `schema`, `prompt`, `tool`, `agent`, `dataset`, `eval`, `test`, `net` and `train` are language constructs that the checker understands.
6. **Safe and repeatable by default.** Effects are declared and enforced, budgets are hard limits, online models are opt-in, and model calls are recorded and replayed in evals and tests.

**Non-goals**

- Being pleasant to write by hand. Cortex is tuned for reviewing, not for typing.
- Keeping the sdev vocabulary (`forge`, `ponder`, `set … to`). Models make fewer mistakes with familiar keywords.
- A new VM. Cortex is a front end: parser, checker and lowering.

## 2. Settled decisions

| Question | Decision | Why |
|---|---|---|
| Main user | AI models writing code | Shapes every choice below. |
| Syntax | New syntax, not built on `!#ai` or v2 | Uses the keywords models know best. `!#ai` single letters save no tokens in common tokenizers. |
| Types | **Required at the boundaries, inferred inside.** Every `fn`/`prompt`/`tool`/`agent` signature, `schema`, `dataset`, `const` and `net` is fully typed. `let`/`var` inside bodies are inferred. | Gives the checker enough to catch made-up names and type mistakes without types on every line. |
| Failure | `Result[T]` with `?` and `match`; no `throw` for control flow | Failure shows in signatures, so a model handles it. |
| Program shape | Only named items at top level; entry point is `fn main` | Every piece of code is addressable by name. |
| Human role | Reviewer | Doc comments, effects and budgets are visible in signatures for review. |

## 3. Files

- Extension `.sdev`. The **first line** is exactly `#!sdev cortex`.
- UTF-8, `\n` line endings (`\r\n` is accepted and normalized).
- A file is a **module**. Its module path is its path from the project root without `.sdev`, with `/` replaced by `.` (`src/review.sdev` → `src.review`).
- The project root is the nearest folder holding `cortex.json` (or the folder of the file if there is none).

`cortex.json` (optional):

```json
{
  "allow_online": false,
  "replay": "replay",
  "models": { "default_local": "qwen-small" },
  "fs_root": "."
}
```

## 4. Lexical structure

- **Whitespace** is not significant except for newlines, which end statements. A newline right after `(`, `[`, `{`, `,`, or a binary operator does not end a statement, so long calls and lists may wrap.
- **Comments:** `// …` to end of line. **Doc comments:** `/// …` lines directly before an item. They are part of the item: `sdev sig` prints them, and `tool` doc comments become the tool description an agent sees.
- **Identifiers:** `[A-Za-z_][A-Za-z0-9_]*`. Types, schemas and tensor dimension variables start with an upper-case letter; everything else starts with a lower-case letter or `_` (checked, `C0501`).
- **Keywords (reserved):**
  `agent approve as assistant budget break const continue dataset effects else enum eval example expect false fn for from_json human if import in let match model net none on over prompt require retries return schema schema_json stop system temperature test todo tool tools train true user using var weight when while`
  Words that only have meaning in one place (`score` after `require`, the route names `local`/`server`/`online`) are not reserved.
- **Literals:**
  - `int`: `0`, `42`, `1_000`. `num`: `0.5`, `1e-3`, `2.0`.
  - `text`: `"…"` with escapes `\n \t \\ \" \{ \}`. Triple-quoted `"""…"""` text may span lines; the common leading indentation is removed.
  - **Interpolation:** `{name}` or `{name.field.field}` inside any text literal. Only names and field access are allowed inside `{}`, no calls or operators (`C0503`). Write `\{` for a literal brace.
  - `true`, `false`, `none`.
  - Lists `[a, b, c]`, records `{ key: value, other: 1 }`, ranges `a..b` (inclusive, only in `for` and schema limits).

## 5. Grammar

EBNF. `{ x }` is zero or more, `[ x ]` is optional, `NL` is a statement-ending newline. The grammar is LL(1) except at the start of a statement, where a leading identifier is followed by one more token to tell an assignment (`=`, `+=`, `-=`, `*=`, `/=`, `.`, `[`) from an expression. The machine-readable form is `lang/cortex/grammar.gbnf` (also printed by `grammar --gbnf|--json`, section 13.6). It is written by hand next to the parser, and the test suite checks that it accepts every valid example and rejects every syntax error.

```ebnf
file        = "#!sdev cortex" NL { NL } { item { NL } } ;

item        = { doc } ( import | const | fn | schema | enum | model | prompt
                      | tool | agent | dataset | eval | test | net ) ;
doc         = "///" { any } NL ;

import      = "import" modpath [ "@" INT ] [ "as" IDENT ] ;
modpath     = IDENT { "." IDENT } ;

const       = "const" IDENT ":" type "=" expr ;

fn          = "fn" IDENT "(" [ params ] ")" "->" type [ effects ] block ;
params      = param { "," param } [ "," ] ;
param       = IDENT ":" type ;
effects     = "effects" "[" [ effect { "," effect } ] "]" ;
effect      = IDENT { "." IDENT } [ "(" [ expr ] ")" ] ;

schema      = "schema" TYPENAME "{" NL { field NL } "}" ;
field       = IDENT ":" type { limit } ;
limit       = "in" expr ".." expr | "min" expr | "max" expr
            | "oneof" "[" expr { "," expr } "]" | "pattern" STRING ;
enum        = "enum" TYPENAME "{" NL { TYPENAME NL } "}" ;

model       = "model" IDENT "=" call ;

prompt      = "prompt" IDENT "(" [ params ] ")" "->" type "using" IDENT
              "{" NL { prompt_line NL } "}" ;
prompt_line = ( "system" | "user" | "assistant" ) STRING
            | "retries" INT | "temperature" NUM
            | "example" record "->" expr ;

tool        = "tool" IDENT "(" [ params ] ")" "->" type effects
              [ "approve" "human" ] block ;

agent       = "agent" IDENT "(" [ params ] ")" "->" type "using" IDENT
              "{" NL { agent_line NL } "}" ;
agent_line  = "tools" "[" IDENT { "," IDENT } "]"
            | "budget" record
            | "stop" "when" expr
            | "system" STRING ;

dataset     = "dataset" IDENT ":" type "=" expr ;

eval        = "eval" IDENT "over" IDENT "as" IDENT block_eval ;
test        = "test" IDENT block_eval ;
block_eval  = "{" NL { ( stmt | expect | require ) NL } "}" ;
expect      = "expect" expr [ "weight" NUM ] ;
require     = "require" "score" ( ">=" | ">" ) NUM ;

net         = "net" IDENT ":" type "=" expr ;

block       = "{" NL { stmt NL } "}" ;
stmt        = "let" IDENT [ ":" type ] "=" expr
            | "var" IDENT [ ":" type ] "=" expr
            | place ( "=" | "+=" | "-=" | "*=" | "/=" ) expr
            | "if" expr block { "else" "if" expr block } [ "else" block ]
            | "for" IDENT "in" expr block
            | "while" expr block
            | match
            | "return" [ expr ]
            | "break" | "continue"
            | expr ;
place       = IDENT { "." IDENT | "[" expr "]" } ;

match       = "match" expr "{" NL { arm NL } "}" ;
arm         = pattern "=>" ( expr | block ) ;
pattern     = "Ok" "(" IDENT ")" | "Err" "(" IDENT ")" | "none"
            | TYPENAME [ "." TYPENAME ] | literal | "_" ;

expr        = or_expr ;
or_expr     = and_expr { "||" and_expr } ;
and_expr    = cmp_expr { "&&" cmp_expr } ;
cmp_expr    = add_expr [ ( "==" | "!=" | "<" | "<=" | ">" | ">=" ) add_expr ] ;
add_expr    = mul_expr { ( "+" | "-" ) mul_expr } ;
mul_expr    = unary { ( "*" | "/" | "%" | "@" ) unary } ;
unary       = [ "!" | "-" ] postfix ;
postfix     = primary { "." IDENT | "[" expr "]" | "(" [ args ] ")" | "?" } ;
args        = expr { "," expr } [ "," ] ;
primary     = literal | IDENT | TYPENAME [ "." TYPENAME ] [ record ]
            | "(" expr ")" | list | record
            | ( "from_json" | "schema_json" ) "[" type "]"
            | "todo" ":" type
            | "train" IDENT "on" expr record ;

type        = base [ "?" ] ;
base        = "int" | "num" | "bool" | "text" | "none" | "json"
            | ( "list" | "map" | "Result" ) "[" type "]"
            | "tensor" "[" dim { "," dim } "]"
            | "net" "[" type "," type "]"
            | "fn" "(" [ type { "," type } ] ")" "->" type
            | "{" IDENT ":" type { "," IDENT ":" type } [ "," ] "}"
            | TYPENAME | IDENT "." TYPENAME ;
dim         = INT | TYPENAME ;
list        = "[" [ expr { "," expr } [ "," ] ] "]" ;
record      = "{" [ IDENT ":" expr { "," IDENT ":" expr } [ "," ] ] "}" ;
```

Notes:

- Comparison does not chain: `a < b < c` is a syntax error (`C0502`).
- `@` is matrix multiplication (tensors only).
- `?` may not appear in the right operand of `&&` or `||` (`C0207`), because lowering would change when it runs.
- A trailing comma is allowed in lists, records, params and args. The formatter always removes it on one line and always adds it when wrapping.

## 6. Types

| Type | Values | Notes |
|---|---|---|
| `int` | whole numbers | |
| `num` | floating point | `int` widens to `num` automatically; never the other way (use `to_int`). |
| `bool` | `true`, `false` | Conditions must be `bool`; there is no truthiness (`C0203`). |
| `text` | strings | |
| `none` | `none` | The type of functions that return nothing. |
| `list[T]` | `[a, b]` | |
| `map[T]` | text keys → `T` | |
| `{ a: T, b: U }` | records | Structural. A schema name is a named record type. |
| `T?` | `T` or `none` | Must be checked before use: `if x != none { … }` narrows `x` to `T`. |
| `Result[T]` | `Ok(T)` or `Err(Error)` | `Error` is the built-in schema `{ code: text, message: text }`. |
| `fn(T, U) -> R` | function values | Written by naming a function: `let f = add`. No lambdas in 0.1. |
| `tensor[D1, D2, …]` | tensors | Dimensions are `int` literals or upper-case dimension variables (`tensor[B, 64]`). |
| `net[tensor[…], tensor[…]]` | models | Input and output tensor types. |
| enum names | `Color.Red` | |
| `json` | any JSON value | Escape hatch at the edge; must be converted with `from_json[T](x)` → `Result[T]` before use. |

**Inference.** `let x = e` gets the type of `e`. `[]` and `{}` need an annotation (`let xs: list[int] = []`, `C0204`). A `var` keeps the type it was created with.

**Checks.** Calls are checked for arity and argument types; unknown names are errors with the nearest known name suggested (`C0102`); every path of a non-`none` function must `return` (`C0205`); `match` on a `Result`, `T?` or enum must cover every case or have `_` (`C0206`).

**Tensor shapes.** Dimension variables are unified across a signature: `fn f(x: tensor[B, 64]) -> tensor[B, 10]`. `@`, element-wise operators and layers check shapes; a mismatch is `C0401` with both shapes in the message.

## 7. Statements and semantics

- `let` binds once. `var` may be reassigned. Shadowing a name in the same block is an error (`C0103`); in an inner block it is allowed.
- `for x in xs` works over `list[T]`, `map[T]` (keys), and ranges `a..b`.
- Records and lists are values with reference identity, as in v2 tomes and lists. `copy(x)` makes a shallow copy.
- Division `/` on two `int`s gives `num`. `//` is a comment, so integer division is `div(a, b)`.
- `print(x)` writes a line to standard output (effect `io`, see section 11).
- `panic("message")` stops the program. It is for bugs only; expected failures return `Err`.

## 8. Errors

```cortex
fn parse_score(s: text) -> Result[int] {
  if !is_digits(s) {
    return Err(Error { code: "E_PARSE", message: "not a number: {s}" })
  }
  return Ok(to_int(s))
}

fn total(xs: list[text]) -> Result[int] {
  var sum = 0
  for x in xs {
    sum += parse_score(x)?          // on Err, return that Err from total
  }
  return Ok(sum)
}
```

- `e?` needs `e: Result[T]` inside a function returning `Result[U]`. It gives the `T`, or returns the `Err` unchanged.
- `match` reads either case:

```cortex
match total(lines) {
  Ok(n) => print("total {n}")
  Err(e) => print("failed: {e.message}")
}
```

- Runtime error codes all start with `E_` (section 15.3).

## 9. Modules and imports

```cortex
import std.ai@1
import std.ml@1 as ml
import src.review
```

- Nothing is visible unless it is defined in the file, imported, or is a core builtin (section 15.1). Imported items are used as `module.name` (the last path segment, or the `as` name).
- `std.*` imports **must** give a major version (`C0601`). The checker reads the version from the library's header line `// cortex-lib <name>@<major>` and rejects a mismatch (`C0602`).
- Project imports need no version. Import cycles are an error (`C0603`).
- All top-level items are public. An item whose name starts with `_` is private to its module.

## 10. AI constructs

### 10.1 `model`

```cortex
model fast = local("qwen-small")
model strong = online("default")
```

| Route | Resolves to | Needs |
|---|---|---|
| `local(name)` | The in-browser WebGPU model first, then the user's configured model server | nothing |
| `server(url, name)` | A specific OpenAI-compatible server | effect `net` |
| `online(name)` | The website's edge function | `allow_online` (in `cortex.json`, the IDE toggle, or `--online`) |

Calling an `online` model without permission is `E_OFFLINE` at run time, and the checker warns (`W0301`) when `main` can reach one. This keeps everyday use free of workspace credits, as the local brain does today.

### 10.2 `schema` and `enum`

```cortex
enum Severity {
  Low
  High
}

/// A short code review.
schema Review {
  score: int in 1..5
  summary: text max 200
  issues: list[text] max 10
  severity: Severity
  note: text?
}
```

- `max`/`min` limit length on `text` and `list`, and value on numbers. `in a..b` is an inclusive range. `oneof` and `pattern` work on `text`.
- Every schema is exported as JSON Schema (`schema_json[Review]`), used for structured output, tool arguments and dataset rows.
- `from_json[Review](j)` checks a `json` value against the schema and returns `Result[Review]` with `E_SCHEMA` and the failing field path on error.

### 10.3 `prompt`

```cortex
/// Review a piece of code.
prompt review(code: text) -> Review using fast {
  system "You review code. Be terse."
  user """
    Review this code:
    {code}
    """
  example { code: "let x = 1" } -> Review { score: 5, summary: "Fine.", issues: [], severity: Severity.Low, note: none }
  retries 2
  temperature 0.0
}
```

- A prompt is called like a function and returns **`Result[T]`** of its declared type: `let r = review(src)?`.
- Interpolation in messages only accepts the prompt's parameters.
- If `T` is not `text`, the JSON Schema of `T` is sent as the structured-output format, and the reply is parsed and checked with `from_json[T]`. If the check fails, a repair message with the exact errors is sent, up to `retries` times (default `1`). After that the call returns `Err(E_SCHEMA)`.
- If `T` is `text`, the reply is returned as is.
- `temperature` defaults to `0.0`.
- Effect: `model(<route name>)`.

### 10.4 `tool`

```cortex
/// Read a file from the source folder.
tool read_file(path: text) -> Result[text] effects [fs.read("src")] {
  return fs.read_text(path)
}

/// Overwrite a file in the source folder.
tool write_file(path: text, body: text) -> Result[none] effects [fs.write("src")] approve human {
  return fs.write_text(path, body)
}
```

- A tool is a function an agent may call. It can also be called directly.
- The `effects` list is required (it may be `[]`) and is enforced at run time (section 11).
- Parameter types become the tool's JSON argument schema; the doc comment becomes its description. A tool without a doc comment is `W0302`.
- `approve human` asks a person before each call: a dialog in the IDE, a `y/n` prompt in the CLI. Without an interactive person (CI, `--no-input`) the answer is no and the call returns `Err(E_DENIED)`.

### 10.5 `agent`

```cortex
/// Fix the failing test in src/.
agent fixer(task: text) -> Result[text] using strong {
  system "You are a careful engineer. Change as little as possible."
  tools [read_file, write_file, run_tests]
  budget { steps: 20, tokens: 50000, cost: 0.50 }
  stop when tests_pass()
}
```

(`run_tests` is a tool and `tests_pass` a function defined elsewhere in the module.)

Each step of the loop:

1. Send the system text, the task, the history so far and every listed tool's schema to the model.
2. The model answers with either **one tool call** or a **final answer**.
3. A tool call's arguments are checked against the tool's parameter types. Bad arguments go back to the model as an error message and count as a step.
4. The tool runs under the effect guard, and its result is added to the history.
5. After each step, `stop when` is evaluated. If it is `true`, the agent asks the model for its final answer.
6. The final answer is checked against the agent's return type the same way a prompt's is.

- `budget` is required. `steps` (int), `tokens` (int) and `cost` (num, in US dollars; local models cost `0`) are hard limits. Going over returns `Err(E_BUDGET)` with the history in the message.
- The agent's effects are its model's effect plus the effects of its tools and of its `stop when` expression. It can never do anything else.
- An agent can be listed as another agent's tool. Its budget is then counted inside the caller's budget.

### 10.6 `dataset`

```cortex
dataset cases: list[{ code: text, want: Review }] = load("evals/reviews.jsonl")
dataset tiny: list[{ x: num, y: num }] = [{ x: 0.0, y: 1.0 }, { x: 1.0, y: 3.0 }]
```

- `load(path)` reads `.jsonl`, `.json` (an array) or `.csv` (header row; numbers converted from text by column type), chosen by extension. The path is a literal, relative to the project root.
- Every row is checked against the declared element type when the dataset is first used. Bad rows are listed by row number in one `E_DATASET` error, and nothing runs.
- Datasets are read only (effect `fs.read` on the file, implied).

### 10.7 `eval` and `test`

```cortex
eval review_quality over cases as row {
  let got = review(row.code)?
  expect got.score == row.want.score weight 2
  expect len(got.issues) <= 10
  require score >= 0.8
}

test parse_scores {
  expect total(["1", "2"]).unwrap_or(0) == 3
  expect total(["x"]).is_err()
}
```

- An `eval` runs its body once per row. A row's score is the weighted share of its `expect`s that passed (weight defaults to `1`). If the body returns `Err` (through `?`), the row scores `0` and the error is recorded.
- The eval's score is the mean of its row scores. `require score >= x` makes the eval fail below `x`. Without `require` the eval only reports.
- A `test` is an eval with no dataset. It passes only if every `expect` passes.
- Evals and tests have no `effects` clause. The checker computes what each one needs, and `sdev eval` / `sdev test` show that list as the grant, the same way `sdev run` does for `main` (section 11).
- `Review { … }` builds a schema value, and `Error { … }` an error; the checker applies the schema's limits to literal values.
- `sdev eval` and `sdev test` print a JSON report: per row, the score, each failed `expect` with the values on both sides, errors and model usage; plus totals.
- Evals and tests use **replay mode** by default (section 12).

### 10.8 `net` and `train`

```cortex
import std.ml@1 as ml

net mlp: net[tensor[B, 1], tensor[B, 1]] = ml.seq([ml.linear(1, 8), ml.relu(), ml.linear(8, 1)])
net lm: net[tensor[B, 64], tensor[B, 64, 96]] = ml.gpt({ vocab: 96, dim: 64, hidden: 128, layers: 2 })

fn fit_line(pairs: list[{ x: tensor[1], y: tensor[1] }]) -> Result[ml.TrainReport] effects [fs.write("models"), random] {
  return train mlp on pairs {
    epochs: 100,
    lr: 0.05,
    batch: 16,
    loss: ml.mse,
    optimizer: ml.adam,
    seed: 42,
    checkpoint: "models/mlp.ckpt",
    every: 10,
  }
}
```

- A `net` is called like a function: `let y = mlp(x)`. Its input and output shapes are checked.
- `train` updates the net in place and returns `Result[ml.TrainReport]` (`{ final_loss: num, losses: list[num], steps: int }`).
- `seed` is **required** (`C0402`), so every run can be reproduced. `train` has the effect `random`, plus `fs.write` on the checkpoint folder when `checkpoint` is set.
- Each row's fields must match the net's input and output tensor types, without the batch dimension.

## 11. Effects

An effect is something a function does to the world. Pure functions need no `effects` clause.

| Effect | Allows | Argument |
|---|---|---|
| `io` | `print`, reading standard input | — |
| `fs.read(dir)` | reading files under `dir` | folder, relative to the project root |
| `fs.write(dir)` | writing files under `dir` (includes reading) | folder |
| `net(host)` | HTTP to `host` | host name, or empty for any |
| `model(name)` | calling the model route `name` | route name |
| `random` | random numbers | — |
| `clock` | the current time | — |
| `human` | asking a person (`approve human`, `ask_human(text)`) | — |
| `proc` | running other programs (`sys.exec`, `sys.run`) | — |

A folder argument of `"*"` (`fs.read("*")`, `fs.write("*")`) grants every path. It is meant for tools such as compilers and formatters, which take their paths from the command line; a narrower grant cannot hold it.

Rules:

1. **Declared and checked.** The checker computes each function's effects from what it calls. A `fn` that uses an effect it does not declare is `C0301`. Declaring an effect it never uses is `W0303`.
2. **`main` is the grant.** `fn main() -> Result[none] effects [...]` lists everything the program may do. `sdev run` shows that list before it starts the first time a file runs with a new grant, and the user accepts it (in CI: `--grant` with the same list).
3. **Enforced at run time.** Every primitive that touches the world goes through `effect_guard` with the current function's grant, so a bug in the checker cannot widen what runs. A refusal is `E_EFFECT`.
4. **Narrowing only.** A function may only call functions whose effects are within its own. Folder arguments must be inside the caller's folder (`fs.read("src/a")` fits inside `fs.read("src")`).
5. **Paths are confined.** `fs` primitives resolve paths and refuse anything outside the granted folder after following `..` and links.

## 12. Determinism and replay

- Every model call has a **key**: the SHA-256 of the route name, the resolved model ID, the messages, the output schema, `temperature` and the call's index for that key within the run.
- Three modes:
  - **`record`**: make the call and save the reply in `<replay>/<key>.json`.
  - **`replay`**: use the saved reply. A missing reply is `E_REPLAY_MISS`, which names the prompt or agent and its key.
  - **`live`**: make the call and save nothing.
- Defaults: `sdev eval` and `sdev test` use `replay`; `sdev run` uses `live`. Change with `--record`, `--replay` or `--live`.
- Agent runs are recorded step by step, including tool results that came from effects, so a replayed agent reproduces the same path without touching the world.
- `random` is seeded: `sdev run --seed N`, default `0`. `train` requires its own `seed`.
- Replay files are plain JSON. They are meant to be committed, so evals in CI need no model.

## 13. The tooling contract for models

These commands are what a model uses to write, check and change Cortex. Their output formats are stable and versioned (`"format": 1` in every JSON result).

### 13.1 `sdev check --json <file|dir>`

```json
{
  "format": 1,
  "ok": false,
  "diagnostics": [
    {
      "code": "C0102",
      "severity": "error",
      "message": "unknown name 'reed_file'",
      "item": "agent fixer",
      "span": { "file": "src/fix.sdev", "line": 12, "col": 10, "len": 9 },
      "expected": "tool(path: text) -> Result[text]",
      "fix": { "op": "replace_span", "text": "read_file" }
    }
  ]
}
```

- `item` names the top-level item the error is in, so a model can fix it with an item patch.
- `fix` is present only when exactly one fix is clearly right.

Diagnostic code ranges:

| Range | Area |
|---|---|
| `C01xx` | names and scope (unknown name, shadowing, duplicate item) |
| `C02xx` | types (mismatch, arity, empty literal without type, missing return, non-exhaustive match) |
| `C03xx` | effects (undeclared, outside the caller's grant) |
| `C04xx` | tensor shapes and training |
| `C05xx` | syntax and layout |
| `C06xx` | imports and versions |
| `W0xxx` | warnings (same areas) |

### 13.2 `sdev sig <module>`

Prints each public item's doc comment and signature without bodies. Prompts show their return type and model, agents their tools and budget, schemas their fields. This is the context a model should be given about a library instead of its source.

### 13.3 `sdev patch <file> <ops.json>`

```json
[
  { "op": "replace", "item": "fn total", "text": "fn total(xs: list[text]) -> Result[int] {\n  ...\n}" },
  { "op": "add", "after": "schema Review", "text": "enum Severity {\n  Low\n  High\n}" },
  { "op": "delete", "item": "test old_case" },
  { "op": "rename", "item": "fn total", "to": "sum_scores" }
]
```

- Items are named `"<kind> <name>"`. Names are unique across all kinds in a module (`C0104`).
- `rename` also updates every use in the project.
- The patch is applied only if the result passes `sdev check`. Otherwise nothing is written and the diagnostics are returned.

### 13.4 `sdev holes --json <file>`

Lists every `todo: T` with its item, its expected type, and the names in scope with their types. A model fills holes one at a time and re-checks.

### 13.5 `sdev fmt`

One canonical layout: two-space indentation, one space around binary operators, no space before `(` in calls, wrapped lists one element per line with a trailing comma, one blank line between items, imports first and sorted. `fmt` is idempotent, and `sdev check` reports unformatted files as `W0501`.

### 13.6 `sdev grammar --gbnf | --json`

Prints the grammar of section 5 for constrained decoding. The browser model uses it when it writes Cortex, so its output always parses.

## 14. Lowering to v2

The compiler is: parse → check → **lower to canonical v2** → the existing v2 compiler. Types and effects are checked and then removed; the runtime effect guard stays.

| Cortex | v2 |
|---|---|
| `#!sdev cortex` | `#!sdev v2` |
| `// c` | `# c` |
| `const X: T = e` | `set X to e` |
| `let x = e`, `var x = e`, `x = e` | `set x to e` |
| `x += e` | `set x to x + (e)` |
| `fn f(a: T, b: U) -> R { … }` | `to f with a b … end` |
| `f(a, b)` | `f(a, b)` |
| `let g = f` (function value) | `set g to ref f`; `g(x)` → `call g(x)` |
| `if c { } else if d { } else { }` | `if c … else if d … else … end` |
| `for x in xs { }` | `for each x in xs … end` |
| `for i in a..b { }` | `for each i in range(a, b + 1) … end` |
| `while c { }` | `while c … end` |
| `==`, `!=` | `is`, `is not` |
| `&&`, `\|\|`, `!` | `and`, `or`, `not` |
| `true`, `false`, `none` | `true`, `false`, `nothing` |
| `{ a: 1 }` (record) | `{ "a": 1 }` (tome) |
| `r.a` | `r["a"]` |
| `"hi {name}"` | `"hi " + str(name)` |
| `Enum.Case` | `"Enum.Case"` |
| `Ok(v)` | `{ "ok": true, "value": v }` |
| `Err(e)` | `{ "ok": false, "error": e }` |
| `e?` | hoisted: `set _q1 to e` / `if not _q1["ok"]` / `return _q1` / `end`, then `_q1["value"]` |
| `match` | an `if` / `else if` chain on the tag |
| `print(x)` | `say x` |
| `panic(m)` | `throw m` |
| `import std.ai@1` | `use "lang/stdlib/v2/ai.sdev"` |
| `import src.review` | `use "src/review.sdev"` with names prefixed `review__` |
| `prompt`, `tool`, `agent` | a `to` function calling `std.ai` primitives (below) |
| `schema` | a constant tome holding its JSON Schema, plus a checker function |
| `eval`, `test` | functions registered with `testkit.sdev` |
| `train` | a call to `ml.train(net, data, options)` |

Names from other modules are prefixed (`review__score`) because v2 `use` pastes files into one namespace. Generated temporaries start with `_q`/`_c`, which Cortex code cannot use (`_` names are module-private and checked for clashes).

**Example.** This prompt:

```cortex
prompt review(code: text) -> Review using fast {
  system "You review code. Be terse."
  user "Review this:\n{code}"
  retries 2
}
```

lowers to:

```sdev
#!sdev v2
to review with code
  set _m to [{ "role": "system", "content": "You review code. Be terse." }, { "role": "user", "content": "Review this:\n" + str(code) }]
  return ai_prompt("fast", _m, Review__schema, { "retries": 2, "temperature": 0.0 })
end
```

## 15. Runtime

### 15.1 Core builtins

Available without import (Phase 1):

| Builtin | Type |
|---|---|
| `print(x)` | `int`/`num`/`bool`/`text`/enum → `none`; effect `io`; only as a statement |
| `panic(m)` | `text` → never returns; only as a statement |
| `len(x)` | `text`/`list[T]`/`map[T]` → `int` |
| `str(x)` | `int`/`num`/`bool`/`text`/enum → `text` (`num` prints with at least one decimal: `2.0`, `0.333333`) |
| `to_int(x)`, `to_num(x)` | from `text` or the other number type |
| `div(a, b)` | integer division |
| `min`, `max`, `abs` | `int` when every argument is `int`, else `num` |
| `range(n)` | `list[int]` from `0` to `n - 1` |
| `append(xs, x)` | a **new** `list[T]` with `x` at the end (lists do not grow in place) |
| `copy(x)` | shallow copy of a list, map or record |
| `keys(m)`, `values(m)`, `has(m, k)` | maps |
| `join`, `split`, `trim`, `upper`, `lower`, `contains`, `replace`, `is_digits` | text |
| `rand(n)` | `int` in `0..n-1`; effect `random` |
| `fs.read_text(path)` | `Result[text]`; effect `fs.read` |
| `fs.write_text(path, text)` | `Result[none]`; effect `fs.write` |
| `http.get(url)` | `Result[text]`; effect `net` |
| `r.is_ok()`, `r.is_err()`, `r.unwrap_or(d)` | `Result` methods |
| `code_at(s, i)` | `int`: the byte at index `i` of the UTF-8 text `s` (`len` of a text counts bytes too) |
| `from_code(n)` | `text` of the single byte `n` |
| `slice(s, a, b)` | `text`: bytes `a` to `b - 1` of `s` |
| `index_of(s, sub)` | `int`: first index of `sub` in `s`, or `-1` |
| `resize(xs, n, fill)` | a **new** `list[T]` of length `n`: the first `n` items of `xs`, then `fill` |
| `sys.args()` | `list[text]`: the command-line arguments; effect `io` |
| `sys.cwd()` | `text`: the current directory, with `/` separators; effect `io` |
| `sys.err(t)` | write `t` to standard error; effect `io`; only as a statement |
| `sys.set_exit(n)` | set the process exit code; effect `io`; only as a statement |
| `sys.exec(cmd)` | `Result[text]`: run a shell command and return its exit code and combined output (`"<code>\n<output>"`); `Err(E_PROC)` when it cannot start; effect `proc` |
| `sys.run(dir, program)` | `int`: run the sdev v2 `program` text in folder `dir` on the same host, with standard input and output shared, and return its exit code; effect `proc` |

Phase 2 adds `from_json`, `to_json`, `schema_json`, `now` (effect `clock`), `ask_human` (effect `human`), `http.post` and `fs.list`.

### 15.2 New primitives

These are added to the JS builtins **and** `public/sdev-interpreter.py` in the same change, as the project's dual-runtime rule requires, and are tested for identical output:

| Primitive | Purpose |
|---|---|
| `model_call(route, messages, schema, opts)` | One model call through the local/server/online chain, honouring replay mode |
| `schema_check(schema, value)` | Check a value against a JSON Schema; returns a `Result` tome with the failing path |
| `effect_guard(effect, arg)` | Check the current grant; throws `E_EFFECT` when outside it |
| `replay_key(parts)` / `replay_get(key)` / `replay_put(key, value)` | Replay store |
| `budget_open(limits)` / `budget_charge(id, tokens, cost)` / `budget_close(id)` | Agent budgets |
| `ask_human(text)` | Approval prompt (IDE dialog or CLI) |

`lang/stdlib/v2/ai.sdev` builds `ai_prompt`, `ai_agent` and `ai_tool` from these in pure v2, so the AI logic itself is sdev, not host code.

### 15.3 Runtime error codes

| Code | Meaning |
|---|---|
| `E_SCHEMA` | A value did not match its schema after all retries |
| `E_EFFECT` | An effect outside the grant was attempted |
| `E_BUDGET` | An agent went over its budget |
| `E_DENIED` | A person (or no-one, in CI) refused an approval |
| `E_OFFLINE` | An online model was called without permission |
| `E_REPLAY_MISS` | Replay mode found no recording |
| `E_DATASET` | Dataset rows did not match their type |
| `E_MODEL` | The model route could not be reached |
| `E_PARSE` | (library) text could not be parsed |

## 16. Implementation phases

| Phase | Delivers | Done when |
|---|---|---|
| **1. Front end** | Lexer, parser, checker (names, types, effects), lowering of the core language (sections 4–9, 11), `sdev check --json`, `fmt`, `sig`, grammar export | Every example in this spec without AI constructs compiles and runs on the seed VM with the same output as a hand-written v2 version; the grammar accepts every example and rejects a set of known-bad files; `fmt` is idempotent on all examples |
| **2. AI runtime** | Section 15.2 primitives in JS and Python, `std.ai`, `model`, `schema`, `prompt`, `tool`, `agent`, `dataset`, `eval`, `test`, replay | A parity test gives identical output in both runtimes; recorded evals replay with no model; effect and budget refusals are tested |
| **3. Training** | Tensor shape types, `net`, `train`, `std.ml@1` | The ML stdlib (today v1, in `lang/stdlib/ml/`) is ported to v2 or wrapped; a shape mismatch gives `C0401`; `fit_line` reaches the same loss as `nn.sdev`'s `fit` with the same seed |
| **4. Model tooling** | `patch`, `holes`, constrained decoding in the browser model, `rename` | A browser model with the grammar produces only files that parse |
| **5. Self-hosting** | The whole compiler (front end, lowering, `fmt`, `sig`, grammar, command line) written in Cortex, with the TS version as the reference | Same output as the TS compiler on every example and test, a byte-identical fixed point, and running with no JavaScript on the native VM — **done**, see §16.2 |

Where the code goes:

- `src/lang/cortex/` — lexer, parser, checker, lowering, formatter, `sig`, grammar (TS, phases 1–4; the reference).
- `lang/cortex/compiler/` — the same compiler written in Cortex, and its seed `cortexc.v2.sdev` (Phase 5, §16.2).
- `lang/cortex/grammar.gbnf` — the generated grammar (the test suite fails if it is stale).
- `lang/cortex/examples/`, `lang/cortex/bad/` — the Phase 1 examples with expected output, and one file per error code.
- `lang/stdlib/v2/ai.sdev`, `lang/stdlib/v2/ml/` — the libraries.
- The IDE and CLI pick Cortex from the first line, like `#!sdev v2` and `!#ai`.

### 16.1 What Phase 1 settled

Building the front end against the seed VM fixed these points. They are part of the language now.

- **Commands.** `#!sdev cortex` runs directly in the Web IDE, VS Code extension, and `sdev` CLI (`sdev run|check|lint|fmt|sig|holes|lower|grammar|native`), as well as the standalone reference CLI (`npm run cortex -- check|lower|run|fmt|sig|holes|grammar`) and zero-hosted seed (`cortexc.v2.sdev`).
- **Names.** Constants follow the lower-case rule like every other value (`const limit: int = 3`); there is no `ALL_CAPS` form.
- **Layout.** `fmt` puts exactly one blank line between items, imports first and sorted, and keeps at most one blank line between statements. A line over 100 characters has its outermost call, list or record wrapped one element per line.
- **Maps.** A record literal is also the map literal: `let m: map[int] = { a: 1 }`.
- **Equality.** `==` and `!=` work on `int`, `num`, `bool`, `text` and enums, and on optional values against `none`. Lists, maps, records and `Result`s are compared field by field in code, not with `==` (`C0201`).
- **Optional values.** `T?` is available for lists, maps and records. Optional `int`, `num`, `bool` and `text` arrive in Phase 2 (`C0210`), because v2's `nothing` cannot be told apart from `0` and `""`.
- **Function values** carry their effects. A function with effects cannot be passed where a plain `fn(T) -> U` is expected (`C0201`); in 0.1 there is no way to write effects in a function type.
- **`train`** is an expression (`return train mlp on pairs { … }`), not a statement.
- **Runtime guards.** The checks of §11.3 and §11.5 are in Phase 1 already: every `fs` call carries its function's granted folders and every `http.get` its granted hosts, and a path or host outside them returns `Err(E_EFFECT)`. A missing file and an empty file both give `E_IO`.
- **`main` errors.** When `main` returns `Err`, the program stops with `error <code>: <message>` on standard error and exit status 1.

Phase 1 error codes:

| Code | Meaning |
|---|---|
| `C0101` | unknown type |
| `C0102` | unknown name, function or module member (with a suggested fix when one is close) |
| `C0103` | name defined twice in one block |
| `C0104` | duplicate item, field or case |
| `C0105` | item named like a builtin |
| `C0106` | unknown field, enum case or method |
| `C0107` | private (`_name`) item used from another module |
| `C0201` | type mismatch |
| `C0202` | wrong number of arguments |
| `C0203` | condition is not `bool` |
| `C0204` | type needed (`[]`, `none`, `Err(…)` without a known type) |
| `C0205` | missing `return` on some path |
| `C0206` | `match` does not cover every case |
| `C0207` | `?` on the right of `&&` / `\|\|` |
| `C0209` | value inside `{}` in text is not int, num, bool, text or enum |
| `C0210` | optional scalar (Phase 2) |
| `C0211` | wrong `main` signature |
| `C0212` | assignment to a `let`, parameter or loop variable |
| `C0213` | `?` in a function that does not return `Result` |
| `C0214` | `break` / `continue` outside a loop |
| `C0215` | `match` arm after `_` |
| `C0216` | `return` with a missing or extra value |
| `C0217` | builtin or module used as a value |
| `C0218` | record is missing fields |
| `C0219` | `print` or `panic` used as a value |
| `C0301` | effect used but not declared (or not allowed in a `const`) |
| `C0303` | unknown or malformed effect |
| `C0304` | path or folder leaves the project |
| `C0501` | wrong case for a name |
| `C0502` | chained comparison |
| `C0503` | expression inside `{}` in text |
| `C0504` | unexpected token |
| `C0505` | name contains `__` |
| `C0506` | missing `#!sdev cortex` first line |
| `C0508` | unclosed text |
| `C0509` | unknown escape |
| `C0510` | block statements must start on the next line |
| `C0601` | `std` import without a version |
| `C0603` | import cycle |
| `C0604` | module not found or not available yet |
| `C0901` | construct from a later phase |
| `W0101` | `todo` hole |
| `W0102` | ignored `Result` |
| `W0103` | expression statement does nothing |
| `W0303` | declared effect never used |

### 16.2 Self-hosting

The Cortex compiler is written in Cortex, in `lang/cortex/compiler/`:

| File | Part |
|---|---|
| `common.sdev` | syntax-tree, type and diagnostic records; text helpers |
| `lexer.sdev`, `parser.sdev` | tokens and the syntax tree (one `Node` record; its header lists which slot holds what for each kind) |
| `types.sdev`, `checker.sdev`, `front.sdev` | types, the checker, loading imports, and the diagnostic and JSON reports |
| `lower.sdev` | lowering to v2 |
| `fmt.sdev`, `sig.sdev`, `grammar.sdev` | `fmt`, `sig`, `grammar` |
| `cortexc.sdev` | the command line: `check [--json]`, `lower`, `run`, `fmt [--check\|--write]`, `sig`, `holes --json`, `grammar [--json]` |
| `prelude.sdev`, `gbnf.sdev` | tables generated from the TS reference by `scripts/cortex/gen-tables.ts`, so both compilers emit the same v2 helpers and grammar |

`cortexc.v2.sdev` is the **seed**: the compiler lowered to v2 and checked in, as `driver-artifact.mjs` is for the v2 compiler. It runs wherever v2 runs:

```sh
node bin/sdevhost.mjs lang/cortex/compiler/cortexc.v2.sdev check --json app.sdev   # on Node
bin/sdev-vm lang/cortex/compiler/cortexc.v2.sdev run app.sdev                      # no JavaScript at all
```

On the native VM nothing in the chain is JavaScript: `sdev-vm` (C) compiles the seed with the baked self-hosted v2 compiler, the seed compiles the Cortex program, and `sys.run` hands the result back to the same VM.

The seed is a fixed point: compiling `cortexc.sdev` with the seed gives the seed again, byte for byte, and so does the TS compiler. `npm run test:cortex-self` checks that, and that every command gives the same stdout, stderr and exit code as the TS command line on every example, bad file and compiler source (`-- --native` adds the run on `bin/sdev-vm`). After changing the compiler, `npm run cortex:seed` rewrites the seed.

Two v2 limits moved for this: the seed VM's code area now runs from `0x1C000` to `0x100000` (912 KiB, was 80 KiB), and a function that starts beyond `CALL`'s 16-bit reach of 64 KiB is called with `PUSH_I32` + `CALLV`. Both v2 compilers make that choice the same way, and programs under 64 KiB compile to the same bytes as before.

## 17. Open items

1. **Closures.** 0.1 has function values but no lambdas. v2's `make … capture … end` could support `fn(x) => …` later.
2. **Concurrency.** v2 has no async yet, so agents run one tool at a time and evals one row at a time.
3. **Cost table.** `budget.cost` needs per-model prices for `online` routes; where that table lives is not decided.
4. **The understander.** Whether the Code Understander should also turn loose code into Cortex, or only into v1/v2, is not decided.
5. **Streaming.** Prompts return whole replies; streaming text to the IDE is not specified.

## Appendix: a complete program

```cortex
#!sdev cortex
import std.ai@1

model fast = local("qwen-small")

/// A short code review.
schema Review {
  score: int in 1..5
  summary: text max 200
  issues: list[text] max 10
}

/// Review one file.
prompt review(code: text) -> Review using fast {
  system "You review code. Be terse. Score 5 means no problems."
  user "Review this:\n{code}"
  retries 2
}

/// Read a file from the source folder.
tool read_file(path: text) -> Result[text] effects [fs.read("src")] {
  return fs.read_text(path)
}

dataset cases: list[{ code: text, want: int }] = load("evals/reviews.jsonl")

eval review_quality over cases as row {
  let got = review(row.code)?
  expect got.score == row.want weight 2
  expect len(got.summary) > 0
  require score >= 0.8
}

fn main() -> Result[none] effects [io, fs.read("src"), model(fast)] {
  let code = read_file("src/app.sdev")?
  let r = review(code)?
  print("score {r.score}: {r.summary}")
  for issue in r.issues {
    print("- {issue}")
  }
  return Ok(none)
}
```
