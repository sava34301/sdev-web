# Personal SDEV — Dialects, Extensions, File Signatures & Library Registry

Personal SDEV lets anyone build their own syntax — their own words, script family, style, operators, and custom functions — **without using the AI code understander** and without modifying or forking the self-hosted compiler. **A dialect is a pure `.sdev` data file, not a compiler fork or an AI prompt** — a deterministic, reversible canonicalizer translates dialect code straight into canonical sdev v2 and feeds it directly into `lexer.sdev` / `parser.sdev` / `codegen.sdev`.

```text
dialect source ──canonicalize (no AI)──▶ canonical sdev v2 ──▶ lexer ▶ parser ▶ codegen ▶ seed VM / native
       ▲                                       │
       └────────────── dialectize ─────────────┘   (lossless reverse)
```

---

## 1. Custom Dialects & Dialect Studio (`/dialects`)

- **Source Modules:** `src/lang/dialect/sdev-format.ts`, `spec.ts`, `catalog.ts`, `canonicalize.ts`, `presets.ts`, `docs.ts`, and pure-SDEV engine `lang/dialect/dialect.sdev`.
- **Web UI:** Open `/dialects` (or the **Personal sdev** sidebar panel in `/ide`) to create, edit, validate, preview, download as `.dialect.sdev`, and publish dialects.
- **Pure `.sdev` Dialect Files (No JSON Required):** Dialects are authored, exported, imported, and run directly as `#!sdev v2` files (`dialect_meta`, `dialect_style`, `dialect_words`, `dialect_synonyms`, `dialect_operators`, plus any custom `to ... end` functions). Use them straight from the CLI (`sdev run app.sdev --dialect my.dialect.sdev`, `sdev dialect export/import`) or in any file header (`#!dialect my.dialect.sdev`). Both the IDE and CLI bypass the AI code understander for dialect files and feed the canonicalized v2 source directly into the v2 compiler.

A `DialectSpec` contains four parts:

| Part | Contents |
| --- | --- |
| `meta` | `slug`, `name`, `version`, `languages`, `visibility` (`private` \| `unlisted` \| `public`), optional `extends` inheritance |
| `names` / `synonyms` | Canonical word → your dialect's word(s) across any script (Latin, Cyrillic, Greek, CJK, Arabic, etc.) |
| `style` | Block style (`word` for `end`, or `braces` for `{` / `}`), comment marker (`#` or `//`), string quote, assignment style (`set-to`, `equals`, `arrow`) |
| `constructs` | Custom sdev helper functions (`preludeSource`) and infix operator mappings (`symbol` → `fn`) |
| `patterns` | Whole-line rules such as `make $a equal $b` → `set $a to $b`, tried before the word mapping (`dialect_patterns` in the `.sdev` file) |

### Readings become dialect rules

When the code understander has to read a line of yours, it learns the reading. For example, `make total equal 0` becomes `set total to 0`. A phrasing it has read the same way at least twice can then become a **line pattern** of your dialect. After that the file runs through the dialect alone, with no understander and no AI.

- **How a pattern is made.** `memory_promote_lines` in `lang/agent/memory.sdev` turns readings into patterns. The parts of your line that come back unchanged in the canonical line become slots: names, numbers, strings, and expressions such as `total + price * 3`. Your own words stay literal. So `make total equal 0` → `set total to 0` becomes `make $a equal $b` → `set $a to $b`.
- **When a pattern is dropped.** A pattern needs at least one word of its own. Readings that disagree drop it: if `tell me $a` was read once as `say $a` and once as something else, it never becomes a rule. A pattern seen fewer than 2 times waits.
- **How it is checked.** `promoteLines` (`src/lang/agent/promote.ts`) checks that every rule gives back each reading it came from. When you promote from a file, it also checks that the dialect turns the whole file into the same canonical sdev as the understander's reading. Nothing can be saved until both checks pass.
- **In the IDE.** Open the **Personal sdev** panel, then **Make this part of my dialect**, then **Read this file**. The panel shows:
  - each rule with how often it was seen and one example;
  - phrasings seen once that are waiting for a second time;
  - rules that were rejected, and why.

  **Add N rules** saves the rules into your active dialect. If the active dialect is a preset, they go into a private copy of it; with no dialect active, they go into a new "My way of writing" dialect.
- **In the CLI.** `sdev agent promote <name> [--min-hits N]` writes learned words and line patterns into a dialect. `sdev run app.sdev --dialect mine.sdev` then reads them from the `.sdev` file.
- **Matching.** Slots match any text, and a slot used twice must hold the same text. Literal words are compared case-insensitively, and spacing around punctuation is free. Indentation and a trailing comment are kept.

`npm run test:promote-lines` checks the whole round trip. A file that needed readings on day 1 does not run through the dialect before promotion. After promotion it gives the same canonical source, and `sdev run --dialect mine.sdev --no-agent` prints the right answer.

### Ready-Made Presets

- **`sdev-bg` ("Сдев"):** Built-in Bulgarian dialect preset (`src/lang/dialect/presets.ts`) mapping keywords word-for-word into Bulgarian (`нека ... на`, `кажи`, `ако`, `докато`, `за всяко ... във`, `върни`, `край`) along with a `сбор` prelude function and runnable Bulgarian sample.

### Errors in your dialect and your language

When a dialect program fails, the error comes back in the dialect's language
and names its keywords the way the dialect spells them. A Сдев file with one
`край` too many:

```sdev norun
ако 1 е 1
  кажи 1
край
край
```

reports `ред 4: излишно „край“ — тук няма отворен блок за затваряне` in the
IDE console and from `sdev run prog.sdev --dialect sdev-bg`, instead of the
compiler's `bootstrap: unexpected KW:end`.

- The messages live in one catalogue, `src/lang/diagnostics/messages.ts`: each
  has an id, its arguments and a text in English, Bulgarian, Spanish, French
  and German. Keywords in a text are written `{kw:end}` and are rendered
  through the dialect's `names`.
- The compilers and runtimes keep reporting plain English. `describeError`
  recognises their messages (unknown function, wrong number of arguments, a
  missing or extra `end`, `else` without `if`, a missing `)`, `break` outside a
  loop, list `+` without the list library, division by zero, a name with no
  value yet). The editor linter builds its messages from the catalogue and
  attaches the id, so the Problems list is translated too. A message the
  catalogue does not know is shown as it is.
- The line is the line in your file: the dialect prelude in front of the
  program is subtracted. When the compiler names no line (unknown functions,
  argument counts), the first line that calls the function is used.
- Language: the dialect's own language when it is one of the five (Сдев →
  Bulgarian), otherwise the site language in the IDE, or `--messages <lang>` /
  `SDEV_LANG` for `sdev run`. Plain English canonical sdev keeps the tools'
  own wording.

`npm run test:messages` checks every translation, the compilers' real
messages and the CLI end to end.

### Validation & Lossless Round-Tripping

- `validateDialect(spec)` detects collisions, duplicate names, illegal operator symbols, and reserved-word clashes; `isPublishable` requires zero validation errors.
- `canonicalize(src, dialect)` masks string literals and comments, maps identifier-position words, desugars infix dialect operators (`a <sym> b` → `fn(a, b)` up to 8 chained passes), normalizes block/assignment styles, and prepends the dialect prelude.
- `dialectize(canonicalSrc, dialect)` runs the pipeline in reverse, and `translateDialect(src, from, to)` translates cleanly between any two dialects.

### Low-Level Words (the "Hardware & memory" group)

The Dialect Studio's **Hardware & memory** group (`group: 'hardware'` in `src/lang/dialect/catalog.ts`) holds the low-level words: the keywords `shape` and `at`, and the functions `size_of`, `ram_take`, `peek8`…`peek64`, `poke8`…`poke64`, the interrupt, timer, task, atomic, lock, arena, pool, C and float functions. A dialect can rename any of them (`shape` → `layout`, `peek32` → `read32`); a word it leaves unnamed keeps its canonical spelling. Because a dialect translates straight into SDEV v2, a low-level program in a dialect runs everywhere a v2 file does, bare metal included (`sdev native --dialect metal.sdev prog.sdev --target aarch64-none`). [Low-level SDEV](low-level-sdev.md#in-your-own-dialect) has a tested example.

### Living Dialect Documentation

The v2 compiler accepts `text(value)` (also `str(value)`) and `len(value)` (also `length(value)`). Renamed dialect spellings use these same functions: for example, Pirate sdev's `свитък(42)` produces `"42"`, and `свитък("ahoy")` keeps the text unchanged. Error messages caught by `rescue` can be passed to `text` without turning them into a numeric address.

`src/lang/dialect/docs.ts` (`generateDialectDocs` / `getOrGenerateDocs`) renders per-dialect reference documentation straight from `CATALOG`, passes the sample program through `dialectize`, and appends the dialect's custom functions and operators. Cached rows in `dialect_docs` track `TEMPLATE_VERSION` and automatically regenerate when stale.

---

## 2. Invisible File Signatures (`#⟨sdev⟩`)

Implemented in `src/lang/dialect/signature.ts` (delegating hashing and parsing to `lang/dialect/dialect.sdev`):

```text
#⟨sdev⟩ <base64url JSON payload>
```

The leading marker line is treated as a standard comment by the lexer and hidden by the IDE editor. Its payload stores:

| Field | Meaning |
| --- | --- |
| `v` | Signature format version (`1`) |
| `rt` | Target runtime (`"v1"` or `"v2"`) |
| `dialect` | Dialect address (e.g. `"@sava/sdev-bg"`), or `null` for canonical SDEV |
| `dialectVersion` | Version string of the dialect used when written |
| `libs` | Pinned library references scraped from `use "@user/lib"` lines |
| `origin` | Original dialect slug if translated |
| `translated` | Cached canonical SDEV translation produced by the understander / human-language translator |
| `sum` | FNV-1a checksum of the file body (`isSignatureStale` / `repairSignature`) |
| `ts` | Last write timestamp (epoch ms) |

### Embedded Translation Persistence

- When a file is understood or translated in the IDE, `IdeFile.understood` and `FileSignature.translated` carry the canonical SDEV translation alongside the author's original file.
- Opening a signed `.sdev` file restores its cached translation automatically, enabling instant preview (**Eye** toggle), **Re-understand**, and downloading either the **User-written version (`.sdev`)** or the **Translated version (`.translated.sdev`)**.
- Inspect signature metadata in the IDE via **FileInfoPopover** or in the terminal via `sdev info <file>` and `sdev sign show|stamp|verify|strip <file>`.

---

## 3. Language Extensions (`/extensions`)

Implemented in `src/lang/dialect/extensions.ts` and `/extensions`:

- Extensions let authors define reusable SDEV functions (`kind: 'function'`) or custom infix operators (`kind: 'operator'`) without modifying core compiler files.
- Enabled extensions are cached in `localStorage` (and `~/.sdev/store.json` on the CLI) for offline execution and injected ahead of user code via `applyExtensions(source)`.
- Authors can submit extensions for inclusion in core SDEV via **Propose for core** (persisted in `core_requests` for review).

---

## 4. Library Registry (`/libraries`)

Implemented in `src/lang/dialect/registry.ts`, `address.ts`, and `/libraries`:

- Import community packages directly in SDEV v2 using `@username/slug` or pinned versions:

```sdev
#!sdev v2
use "@sava/matrixkit@1.2.0"
```

- `resolveLibraries(source)` parses `@user/slug[@version]` addresses, resolves owner handles via `usernames` and version bundles in `library_versions`, caches bundles locally for offline execution, and feeds them into the same module map used by local `use "..."` imports.
- Bundles can be exported and imported offline as `.bundle.json` files (`exportOfflineBundle` / `importOfflineBundle` in the UI, or `sdev lib export` / `sdev lib import` in the CLI).

---

## 5. Community Discovery & Management (`/explore`, `/my`, `/g/:slug`)

| Route | Purpose |
| --- | --- |
| `/explore` | Public shelf of shared dialects, extensions, and public programs (Gists) with search and one-click install/copy. |
| `/my` | Personal dashboard consolidating your dialects, extensions, cloud files, and shared programs. |
| `/g/:slug` | Shareable Gist viewer where anyone can read and run shared SDEV programs in the browser. |
| `/account` | Manage profile username (`@handle`), cloud files, gists, and run history. |
