# Web IDE & Debugging Tools

The SDEV Web IDE (`/ide`) pairs a CodeMirror 6 workspace, cloud-synced file tree, and multi-runtime execution engine with built-in debugging, live evaluation, benchmarking, literate notebooks, hardware simulation, and real-time collaboration.

---

## 1. Execution & Understanding Controls

### Run Modes (`src/pages/IDE.tsx`)

| Control | Shortcut | Behaviour |
| --- | --- | --- |
| **Run Program** | `Ctrl+Enter` | Runs through the active runtime (`v1` interpreter/compiler or `v2` self-hosted WASM) with the understanding agent and cached translations enabled. |
| **Run without Understanding** | `Ctrl+Shift+Enter` | Executes the active file directly as written, bypassing cached translations, understander rules, and AI reconsider retries without modifying `understood` metadata. |
| **Re-understand & Run** | Toolbar / Run Menu | Clears stored whole-file and line-level understanding memories (`fresh: true`), re-evaluates the file, and updates the stored canonical translation. |

### Runtime Selector

- **Auto / v1 / v2:** Controlled in **Settings → Language Runtime** (`localStorage.sdev_runtime`) or overridden per file with `#!sdev v1` / `#!sdev v2`.
- **v1 Engine Switch:** Toggle between **Tree-walk Interpreter** (`Interp`) and **Bytecode Compiler** (`Compiler`).

### Translation Preview & Dual Downloads

When the understanding agent or human-language translator rewrites a file:
- A banner above the editor indicates the translation source (`from <Language>`, `via Built-in AI`, `via Website AI`, or `by understander rules`) and whether it came from cache.
- Toggle **Preview** (`Eye` / `EyeOff`) to inspect the canonical SDEV translation read-only without overwriting your original source.
- Open **Save** or **Downloads** to save either the **User-written version (`.sdev`)** or the **Translated version (`.translated.sdev`)** (for one file or all workspace files).

---

## 2. Activity Bar (Side Panels)

| Panel | Shortcut / Trigger | Purpose |
| --- | --- | --- |
| **Explorer** (`IdeFileTree`) | `Ctrl+B` | Nested folders, drag-and-drop file organization, upload, and Supabase cloud workspace sync (`useCloudFiles`). |
| **Search** (`IdeSearchPanel`) | `Ctrl+Shift+F` | Project-wide full-text search across workspace files. |
| **Outline** (`IdeOutline`) | `Ctrl+Shift+O` | Symbol outline of functions, classes, and bindings with click-to-jump. |
| **Problems** (`IdeProblems`) | `Ctrl+Shift+M` | Real-time static linter diagnostics (`SDEV001`–`SDEV015`) with line jump and quick fixes. |
| **AI Doctor** (`IdeAssistantPanel`) | Activity Bar | Automated error diagnosis and repair routing through local LLM servers (`callLocalFix`), website AI (`sdev-fix`), or deterministic SDEV structural rules (`sdevUnderstand`, `sdevCloseBlocks`, `sdevCloseAiBraces`). |
| **Hardware** (`HardwarePanel`) | Activity Bar | Board picker (30 MCUs), Arduino Library Manager search (10,232 libraries), cloud/CLI compile, Web Serial / WebUSB flashing, and **In-Browser Hardware Simulator**. |
| **Runtime & API Explorer** | `F1` on symbol | Searchable browser for all 1149 canonical APIs across 17 modules, target badges (`v1`, `WASM`, `x64`, `WEB`, `CLI`, `MCU`), and `SDEV001`–`SDEV015` diagnostic reference. |
| **Live Classroom & Pair Rooms** | Activity Bar | Real-time collaborative editing and shared execution output (`LiveClassroomPanel`). |
| **Views** (`ProgramViewsPanel`) | Activity Bar | The open program as the parts of an app (**Inside the app**, with live values from **Look inside**) and in your personal dialect; every edit writes canonical sdev v2 back to the editor (see [One program, every view](#one-program-every-view-srclangviews)). |
| **Personal sdev** | Activity Bar | Switch active dialect, install `@user/lib` packages, toggle extensions, and export dialect docs (`PersonalPanel`). |
| **Settings** (`IdeSettingsPanel`) | Activity Bar | Font size/family, tab size, word wrap, auto-save, 5 IDE themes (`Sky Dark`, `Midnight`, `Open Sky`, `Sunset`, `Cloud`), AI Brain settings, and runtime toggle. |

---

## 3. Bottom Workbench Panels

| Panel | Purpose |
| --- | --- |
| **Terminal** (`IdeTerminal`) | Program stdout/stderr, runtime status, and interactive prompts. |
| **Time-Travel Debugger** (`TimeTravelDebugger`) | Step-by-step Chrono execution trace with play/pause, speed slider, step scrubber, line highlight sync, **Variables**, **Live Lens**, and **Prism AST/Token** inspector, plus **Canvas Snapshot** replay, and **Why? / What if?** answers. |
| **Live Scratchpad, Benchmark & Notebook** (`LiveScratchpadPanel`) | Three live-execution tools in one tab (detailed below). |
| **Canvas** (`CanvasPanel`) | Live 2D vector, shape, gradient, sprite, and turtle graphics output. |
| **App Preview** (`AppPreviewPanel`) | Live interactive window/widget renderer (`window` / `endwindow` UI toolkit). |
| **Web Preview** (`WebPreviewPanel`) | Live HTML/CSS/JS preview iframe with reload, `.html` download, and open-in-new-tab. |
| **Problems** | Full workspace diagnostic table. |

---

## 4. Time-Travel Debugger, Scratchpad, Benchmarking & Notebooks

### Time-Travel Debugger (`src/components/ide/TimeTravelDebugger.tsx`, `src/studio/runner.ts`, `src/studio/v2-chrono.ts`)

- Traces **both** classic (`v1`) programs via `runStudioCode` **and** `#!sdev v2`, Extended v2 (`record`, `choice`, `match`), and Classic Extended (`forge` + `record`) programs on the real WebAssembly Seed VM via `traceV2ChronoAsync` (up to 600 Chrono steps).
- Scrubbing backwards or forwards jumps the editor cursor to the executed line, updates variable snapshots (including formatted N-D tensors when `tensor.sdev` is used), displays Live Lens hit counts & Prism AST trees, and restores canvas graphics snapshots at that exact step.

#### "Why?", "What if?", and "OCE Laws" (`src/studio/why.ts`, `src/studio/v2-chrono.ts`)

While the trace runs, the debugger also records which line wrote each value and
which earlier values that line read (scopes are kept apart, so a function's own
`x` is never mistaken for a global `x`). A condition counts as a cause of the
lines it let run, a loop's collection as the cause of its loop variable, and a
function's `return` / `yield` as the cause of the call.

- **Why?** — every row in *Memory* has a **Why?** button, and every printed
  line in *Output Snapshot* can be clicked. The answer names the line that set
  the value at the current step and the lines it came from, and those lines are
  marked in the editor. For example, with

  ```sdev norun
  forge total be 0
  forge xs be [3, 8, 1, 9]
  forge label be "sum"
  iterate n through xs ::
    ponder n > 5 ::
      total be total + n
    ;;
  ;;
  speak(label + " " + str(total))
  ```

  "Why is total 17?" marks lines 1, 2, 4, 5 and 6 — not line 3, because
  `label` has nothing to do with it.
- **What if?** — pick a variable, choose **started as** (initial write) or
  **became (@ step k)** (mid-execution write active at the currently scrubbed
  timeline step), type a value (`5`, `"text"`, `[1, 2]`, `yes`) and press
  **Run both & compare**. Both v1 (`runWhatIf`) and Seed VM v2
  (`runV2WhatIfAsync`) execute the baseline and counterfactual runs and report
  changed output lines, changed final variable values, canvas command deltas,
  and affected downstream line numbers.
- **OCE Laws** — press **OCE Laws** (`discoverTraceLaws`) to feed numeric
  variable trajectories up to the scrubbed step into the 64 KB Ontological
  Causal Engine (`oce.ts`), synthesizing invariant state-transition laws
  (such as `pos += vel`), causal attributions (`oce_why`), and sequence
  generator forecasts (`oce_sequence_rule` / `oce_sequence_next`).

`npm run test:why` and `scripts/test-v2-chrono.ts` verify the causal chains,
mid-loop interventions, and OCE law synthesis across v1, `#!sdev v2`, Extended
v2, and Classic Extended programs.

### Live Interactive Scratchpad (`src/lang/eval-live.ts`)

- Auto-evaluates code as you type with an instruction budget (`maxInstructions`, default `5000` in the panel / `10000` in the engine) that traps runaway `while true` loops safely.
- Reports per-line evaluated values, inferred types (`number`, `string`, `boolean`, `list`, `record`, `function`, `nothing`), and durations.

### High-Precision Micro-Benchmarking (`src/lang/benchmark.ts`, `lang/runtime/notebook.sdev`)

- Configurable warm-up (default `10`) and measurement iterations (default `100`).
- Computes `opsPerSec`, `meanMs`, `minMs`, `maxMs`, and `p50Ms` / `p95Ms` / `p99Ms` percentiles via the SDEV-authored `bench_compute` engine, printing a formatted distribution report.

### Literate Markdown Notebooks (`src/lang/notebook.ts`, `lang/runtime/notebook.sdev`)

- Parses Markdown documents into sequential `markdown` and `code` cells (`nb_parse_cells`).
- Executes fenced SDEV code cells sequentially while preserving accumulated variable and function state across cells and isolating cell errors.

### Concept map and "level up" (`src/components/ide/ConceptMapPanel.tsx`, `lang/ide/concepts.sdev`)

Open it from the graduation-cap button in the activity bar, or from **Open Concept Map** in the command palette. The panel loads only when you open it, and it reads the file again shortly after you stop typing.

- **This file uses** lists the concepts in the file. There are sixteen, in teaching order: output, variables, math, text, conditions, loops, lists, functions, return values, tomes, lambdas, choose-a-value (`~ :`), errors, kinds, pipes and sdev v2. `src/lang/tools/concepts.ts` reads the file with the parser and passes on what it saw: node types, called names, operators and `|>`. The sdev code in `lang/ide/concepts.sdev`, used by `intelligence.sdev`, decides which concepts those facts mean. A v2 file, or a v1 file that does not parse yet, is read line by line. A word in a comment or a string never counts.
- **Your map** lists every concept you have used before and in how many files. It is stored per signed-in user in this browser, under `sdev.concepts:<user>`.
- **Next** is the first concept you have not used yet. It comes with one sentence on why it matters and a short example you can insert or try in a new file.
- **Level up** shows your own v1 file next to the same program in sdev v2, translated by the sdev-written frontend (`lang/legacy/v1_frontend.sdev`). **Run both and compare** runs the two and says whether their output is the same. If it is not, the panel says so instead of hiding it. **Open v2 as a new file** saves the translation.

`npm run test:concepts` checks four things:
- every concept's example is detected and runs;
- comments and strings never count as concepts;
- progress is kept per user;
- the translated v2 programs print exactly what the v1 originals print.

### One program, every view (`src/lang/views/`)

Text, your personal dialect and the block view are three ways to read and
edit **one** program: its canonical sdev v2 text. Open **Views** in the
activity bar (the blocks icon). It loads only when you open it.

- **Inside the app** shows the program as the inside of the app it makes.
  Each statement is a part with editable slots:
  - a `set` is a **box** with the name on its tab and what it holds;
  - a `say` is a **screen**;
  - an `if` is a **fork** with *yes*, *or else, is* and *otherwise* lanes
    (**+ otherwise** adds an `else`);
  - `for each` and `repeat while` are **loops**;
  - a function is a **machine** that *takes* its parameters;
  - a `kind` is a **blueprint** and `attempt … rescue` is a **safety net**;
  - comments are **notes**.

  You can add, remove and move parts. Each edit prints the program again as
  canonical v2 and puts it in the editor. Lines you did not touch stay exactly
  as they were, including their spacing and their `# comments`.
- **Look inside** runs the program once in the v2 engine and puts what
  happened on the parts:
  - the app's screen output, or where it stopped;
  - the values each box held (a list or tome shows its size);
  - the lines each screen showed;
  - how many times each fork lane was taken;
  - each loop's turns and items;
  - how many times each machine was used.

  After you edit, the old values stay faded until you look again. The program
  is not changed: `inside.ts` runs an instrumented copy that adds marker
  `say` lines, and `npm run test:inside` checks that this copy prints exactly
  what the program prints.
- Anything the blocks cannot show stays as a **text island**, editable as text.
  That covers `make … end` lambdas, lines with unusual spacing, unbalanced
  blocks and lines from other editions. A line only becomes a block when
  printing the block gives back that exact line.
- **Your dialect** (the tab is named after it) shows the same program in your
  active personal dialect. **Apply** turns your changes back into canonical
  sdev. Lines whose dialect text you did not change keep their canonical text
  byte for byte. Only new or edited lines are translated.

`readBlocks`/`printBlocks` (`blocks.ts`) and `dialectView`/`fromDialectEdit`
(`sync.ts`) are pure functions that any visual design can build on. The panel
the **Inside the app** look is one design built on them;
`lookInside` (`inside.ts`) adds the live values.

`npm run test:views` is the gate. It reads every `.sdev` file in the
repository and every ```` ```sdev ```` docs cell (more than 2,200 programs).
Each must round-trip text → blocks → text byte for byte. Each v2 program must
also round-trip text → Сдев → text. Edits must change only what they touch,
and edited programs must still parse. More than 99% of the lines in v2
programs show as blocks rather than text islands.

### `.sdevbook` notebooks and runnable docs (`src/lang/tools/book.ts`)

A `.sdevbook` file is markdown whose ```` ```sdev ```` cells run one by one. The docs pages on the website are read the same way.

- **How a cell runs.** It runs on its own first, since most examples are complete programs. If it fails only because a name is undefined, it runs again after the earlier cells of the same page that worked. You then see only its own output, marked "ran after the earlier cells on this page". A chapter can define a function in one cell and use it in the next.
- **Fence info.**
  - ```` ```sdev norun ```` marks an illustration: it shows the label "illustration" and has no Run button.
  - `<!-- sdevbook: v2 -->` on its own line makes the cells after it sdev v2 even without a `#!sdev v2` line.
  - `<!-- sdevbook: norun -->` makes the cells after it illustrations. The Leaflet appendix uses it because that API is planned and not implemented yet.
  - `<!-- sdevbook: v1 -->` goes back to v1.
- **In the IDE.** Create `notes.sdevbook` and press Run. The terminal shows each cell's output under a `── cell N · line L` header.
- **In the CLI.** `sdev run notes.sdevbook` runs the same way. Use `--book` for a `.md` file and `--json` for per-cell results. The exit code is 1 if any cell fails.
- **On the docs site.** Every runnable cell has a Run button, and the page header has **Run all N cells**. It runs every ```` ```sdev ```` cell in order and reports how many failed.
- **Gate.** `npm run test:docs-cells` runs every sdev cell in `docs/` through the docs reader's own runner. Cells that do not run today are listed in `scripts/docs-cells-baseline.json` with the reason. Any other failing cell fails the gate. To deal with one, fix the example, mark it `norun`, or as a last resort re-baseline with `--update` and review the diff.

```sdev norun
// notes.sdevbook (inside a ```sdev fence)
conjure square(n) ::
  yield n * n
;;
// next cell:
speak(square(7))   // 49, after the earlier cell
```

---

## 5. Live Classroom & Pair-Programming Rooms (`src/lang/collab/live-room.ts`)

- **Transport:** Instant `BroadcastChannel` for local browser tabs plus Supabase Realtime broadcast for cross-device classroom sessions identified by a 6-character room code.
- **CRDT State Sync:** Deterministic Lamport-clock `CrdtDocument` snapshots keep concurrent edits conflict-free.
- **Roles & Safety:** Supports `peer`, `teacher` (broadcast lesson snapshots), and `student` roles with ephemeral pseudonyms (no PII required) and sandboxed execution log sharing (`SharedExecutionEntry`) — remote code never auto-executes without explicit user action.

---

## 6. Exporting, Sharing & Keyboard Shortcuts

- **WASI 0.2 Component Export:** Package SDEV functions into `.wasm` + `.wit` + host glue (`Downloads → WASI 0.2 Component`).
- **Windows `.exe` / Electron Desktop App:** Package standalone executables from the **Downloads** dropdown.
- **Push to GitHub (`GitHubPushDialog.tsx`):** Commit and push workspace files directly to a GitHub repository via personal access token, with optional private repo creation.

### Permissions for shared programs (`src/lang/permissions.ts`)

A program you run from someone else's share link (`/g/<slug>`, the cards on
`/explore`, or `sdev run https://sdev.codes/g/<slug>`) runs **sealed** unless its
first lines say what it needs. The header is a comment in the file's own syntax:

```sdev
// needs net, files
speak(http_get("https://example.com"))
```

(`# needs net` in `#!sdev v2` files, which have no `//` comments.)

| Word | Lets the program | Host functions |
| --- | --- | --- |
| `files` | read and write files on your machine or in the browser | `read_file`, `write_file`, `save_html`, `link "file.sdev"` |
| `net` | use the network | `http_get`, `invoke` |
| `serial` | talk to a connected board | `board "…"` blocks |
| `ai` | send the program to an online AI | `!#agent:online` |
| `native` | load native code | `ffi_open`, `ffi_sym`, `ffi_call`, `ffi_close` |

- The share page shows what the program asks for before you press Run.
- A program that calls something it did not declare is refused **before it
  runs**, with the line and the header line its author should add.
- While it runs, the same functions are refused even when called indirectly
  (`forge g be http_get` then `g(url)`), so library code is covered too.
- Without `ai`, the understander never sends a shared program to the online AI.
- In-memory files (`inscribe`, `decipher`) and the simulated kernel's
  `fsRead`/`fsWrite` stay inside the run and need nothing.
- Your own files are never checked. `sdev run --shared <file>` applies the
  rules to a local file so authors can test their header.

### Key Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Enter` | Run Program |
| `Ctrl+Shift+Enter` | Run without Understanding |
| `Ctrl+S` | Save current file (user-written) |
| `Ctrl+P` / `Ctrl+Shift+P` | Command Palette |
| `Ctrl+G` | Go to Line |
| `F1` | Context API Help (Runtime Explorer) or Command Palette |
| `Ctrl+B` | Toggle Explorer |
| `Ctrl+Shift+F` | Toggle Search |
| `Ctrl+Shift+O` | Toggle Outline |
| `Ctrl+Shift+M` | Open Problems |
| `` Ctrl+` `` | Focus Terminal |
| `Ctrl+Alt+Z` | Toggle Zen Mode |
| `F11` | Toggle Fullscreen |
