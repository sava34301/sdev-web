# Next features — approved list (2026-12-16)

Fifteen features approved for sdev. Each entry says what already exists in the
repo, what is missing, where the work goes and when it counts as done. Several
ideas turned out to be partly built already; those entries only cover the gap.

Rules from `AGENTS.md` that apply to all of them:

- Everything compiles to canonical sdev v2 — no new runtime semantics without
  JS + Python parity in the same change.
- Dialect output never falls through to AI.
- New IDE panels load lazily with panel-local Suspense (`test:ide-loading`).
- Logic that can be written in sdev is written in sdev, with a TS fallback only
  where the host requires it (see `roadmap.md`).

Size: **S** ≈ a day, **M** ≈ a few days, **L** ≈ a week or more.

---

## A. Dialects and the understander

### 1. Readings become dialect rules — M
**Exists:** `sdev agent promote <name>` (`cli/commands/agent.ts`) calls
`promoteToDialect` (`src/lang/agent/promote.ts`), which turns learned *words*
(`memory.words`) into dialect synonyms via `memory_promote_words` in
`lang/agent/memory.sdev`.
**Missing:**
- Whole-line patterns: `memory.lines` holds AI line rewrites but they are never
  promoted. Generalise repeated rewrites into `.sdev` dialect patterns (literal
  slots → placeholders) in `lang/agent/memory.sdev`.
- IDE flow: after the understander reads a file, offer "Make this part of my
  dialect" in `PersonalPanel.tsx`, showing the exact rules before saving.
- Rules are only promoted after N consistent hits, and only if the resulting
  dialect canonicalizes the original file to the same canonical source.
**Done when:** a file that needed AI on day 1 runs through the dialect alone
(no AI call) after promotion; a test in `scripts/` proves the round-trip.

### 2. Read anyone's code in your dialect — S
**Exists:** `adaptDialectSource` / `detectSourceDialect`
(`src/lang/dialect/canonicalize.ts`), used by `PersonalPanel`,
`LiveClassroomPanel` and `/dialects`.
**Missing:** a "View in my dialect / canonical / author's" switch on
`/explore` program pages (`src/pages/Explore.tsx`, `Gist.tsx`) and when opening
a shared program in the IDE. The view is read-only translation; saving keeps
the author's file unless the user forks it.
**Done when:** a program written in Pirate sdev opens in Сдев for a user whose
default dialect is Сдев, and runs identically in all three views.

### 3. "Why?" questions in the time-travel debugger — M
**Exists:** `TimeTravelDebugger.tsx` with `ChronoStep` recording from
`src/studio/runner`; OCE libraries (`lang/stdlib/v2/oce.sdev`,
`src/lang/builtins/oce.ts`).
**Missing:**
- Per-step variable write records (which line wrote which value, reading which
  variables) → a dependency graph over the trace.
- "Why is `x` = 7?": walk the graph back and show the chain of lines.
- "What if `x` started at 5?": re-run with the override and diff the traces,
  using OCE intervention functions for the explanation text.
**Done when:** on the gravity and quiz examples, "why" highlights the correct
lines and "what if" shows the changed output.

### 4. Errors in your dialect and language — M
**Exists:** site i18n (`src/lib/site-i18n.ts`: en, bg, es, fr, de); dialect
specs with keyword synonyms.
**Missing:** a diagnostic catalogue (message id + arguments) shared by
`lintSdev.ts`, the CLI and the compilers' error reporting, translated into the
five site languages; keywords in messages rendered back through the active
dialect (reverse map from `DialectSpec`).
**Done when:** an error in a Сдев file appears in Bulgarian using Сдев
keywords in both the IDE and `sdev run --dialect`.

## B. Learning

### 5. Concept map and "level up" — M
**Missing:** detect concepts used per file (loops, lists, functions, kinds,
pipes, attempt/rescue…) from the parser AST; store per user; suggest the next
concept with a short example. "Level up" view shows the user's own v1 file next
to its v2 translation.
**Where:** new lazy IDE panel; detection in sdev (`lang/ide/intelligence.sdev`
is the natural home).
**Done when:** the panel updates as the user writes and never blocks editor
startup.

### 6. Live notebooks (`.sdevbook`) — M
**Exists:** notebook engine in sdev (`lang/runtime/notebook.sdev`), TS bridge
(`src/lang/tools/notebook.ts`), `LiveScratchpadPanel.tsx`.
**Missing:** a `.sdevbook` file type in the IDE file tree and CLI
(`sdev run book.sdevbook`); rendering docs pages (`DocsReader.tsx`) as runnable
notebooks; a gate that runs every docs code cell, alongside
`test:understander-docs`.
**Done when:** the sdev book chapters run cell by cell on the website and the
gate fails on a broken docs example.

### 7. Examples that are tests — S
**Missing:** `example add(2, 3) is 5` lines next to functions: shown in hover
docs and the outline, run by `sdev test` through `lang/stdlib/v2/test.sdev`,
stripped from normal runs. Needs grammar support in the v2 compilers (reference,
self-hosted, native) together.
**Done when:** `sdev test file.sdev` reports pass/fail per example and the IDE
shows failing examples as problems.

## C. Hardware

### 8. Board simulator — finish — S
**Exists:** `src/lang/hardware/simulator.ts` (pins, PWM, servo, tone,
NeoPixel, serial log) and `HardwareSimulatorCanvas.tsx`.
**Missing:** a coverage check — run every hardware example through the
simulator and list commands it doesn't support; add a "Simulate" button
wherever "Upload" appears, so people without a board always have a path.
**Done when:** every catalogue example either simulates or shows a clear
"not simulated: <command>" message.

### 9. Record and replay sensor data — S
**Exists:** `web-serial.ts`; the simulator's `serialRxQueue`.
**Missing:** record timestamped serial lines from a real board to a
`.sdevrec` file; replay them into the simulator's input queue, and expose them
as a list to OCE functions for modelling.
**Done when:** a recorded session replays into the simulator with the same
timing and output.

## D. Trust and sharing

### 10. Permissions for shared programs — M
**Missing:** a header line `needs files, net, serial, ai` and a static check
that the program only calls host functions in those groups (classify functions
in `src/lang/registry/api-registry.ts`). `/explore` shows the permissions before
running, and the runtime refuses undeclared host calls. Programs without a
header get the safe default (no files, no net).
**Done when:** a shared program that calls `fetch` without `needs net` is
rejected before it runs, in the browser and in the CLI.

### 11. Lockfile for `use` — S
**Missing:** `sdev.lock` listing every `use`d library and dialect with a
content hash (reuse FNV-1a from `lang/web/bundler.sdev`); `sdev lock` writes
it, runs warn on mismatch, `--frozen` fails.
**Done when:** changing a published library changes the hash and the CLI
reports it.

## E. Tooling and reach

### 12. Language server (LSP) from the CLI — M
**Missing:** `sdev lsp` (stdio) serving diagnostics from `lintEditorSource`
(`src/components/ide/lintSdev.ts`), hover from `builtin-docs.ts`, outline,
go-to-definition and formatting. Ship it in the CLI so `release.mjs` carries it
everywhere; the VS Code extension can switch to it later.
**Done when:** Neovim shows the same diagnostics as the IDE for the same file.

### 13. More native targets — L
**Exists:** x64 codegen and PE/ELF output in `lang/native/`.
**Missing:** `codegen_arm64.sdev` (Apple Silicon, Raspberry Pi) first, RISC-V
after; Mach-O output for macOS. Same gate as x64: native output equals VM
output on the native test suite.
**Done when:** the native suite passes on an ARM64 Linux machine.
**Status (2026-12-18):** ARM64 done. `src/lang-bridge/native/arm64.mjs`
translates the x64 codegen's output (one code generator, two machines);
`lang/native/codegen_arm64.sdev` is the same translator written in SDEV and
prints the same bytes for every suite program; `runtime-arm64.s` is built from
`runtime-arm64.c`. The suite (90 programs) passes under qemu-aarch64:
`npm run test:native-arm64`. Not done yet: RISC-V, Mach-O, and the zero-host
`sdev-vm native` driver, whose bytecode-threaded codegen (`codegen_x64.sdev`)
uses shapes the translator does not cover.

### 14. Python runtime for `!#ai` files — M
Already on the roadmap. `public/sdev-interpreter.py` gains the
`lang/agent/ai-dialect.sdev` translation (run the sdev translator, or a line for
line port gated against it).
**Done when:** the sdev:ai examples print the same output in Python and the
browser.

## F. Visual edition

### 15. One program, every view — L (after the visual design is chosen)
Text, personal dialect and the chosen visual view (Inside the app / Comic) all
read and write the same canonical v2. An edit in any view updates the others;
anything the visual view can't show stays as an editable text island.
**Done when:** a program round-trips text → visual → text byte-identically
when nothing was changed.
**Status (2026-12-18):** the design-independent part is done.
`src/lang/views/blocks.ts` is a lossless block model of canonical v2. Anything
it cannot print back exactly stays a text island. `sync.ts` merges dialect
edits line by line. The IDE's **Views** panel edits one program as blocks or
in your dialect. `npm run test:views` round-trips every repository program
(2,200+) text → blocks → text and text → Сдев → text byte for byte. More than
99% of v2 lines show as blocks. The visual design is **Inside the app**:
`ProgramViewsPanel` shows boxes, screens, forks, loops and machines, and
**Look inside** (`src/lang/views/inside.ts`) runs an instrumented copy in the v2
engine to put live values, outputs, lane counts and turns on each part.
`npm run test:inside` checks that the copy prints what the program prints.

---

## Suggested order

1. Quick gaps that finish existing work: **2, 8, 7, 11**.
2. Core differentiators: **1, 3, 4**.
3. Reach: **12, 14, 10, 6, 9, 5**.
4. Long: **13**, then **15** once the visual direction is settled.
