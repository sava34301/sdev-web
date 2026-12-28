# Roadmap — replacing JavaScript with SDEV

Goal: every piece of the project that *can* be written in SDEV is written in
SDEV. What stays in JavaScript is only the irreducible host boundary — the
code that browsers, Node and Electron require in order to start SDEV at all.

## Next features (approved 2026-12-16) — spec in [next-features.md](./next-features.md)
- [x] 1. Understander readings become dialect rules — `memory_promote_lines` (memory.sdev) generalises readings into `$slot` line patterns; `DialectSpec.patterns` (`dialect_patterns` in `.sdev` files) applied first by `canonicalize`; promoted only after 2 consistent hits and when the dialect reproduces the reading; Personal panel "Make this part of my dialect"; `sdev agent promote` (`test:promote-lines`)
- [x] 2. View shared programs in your own dialect — Author's / Canonical / My dialect switch on `/g/<slug>` (`useDialectView`); v1 keywords stay untranslated because dialects map canonical v2 words
- [x] 3. "Why?" and "what if?" in the time-travel debugger — the traced run records a scope-aware dependency graph (`src/studio/why.ts`); Why? on any variable or printed line marks the chain in the editor; What if? re-runs with `do(name = value)` and compares output, values and canvas (`test:why`)
- [x] 4. Errors in the user's dialect keywords and site language — one catalogue (`src/lang/diagnostics/messages.ts`, en/bg/es/fr/de) recognises the compilers' and runtimes' messages and gives the linter its ids; keywords rendered through the dialect; IDE console + Problems and `sdev run --dialect` (`--messages`), with the author's line (`test:messages`)
- [x] 5. Concept map and v1 → v2 "level up" panel — `lang/ide/concepts.sdev` (detection, order, next step, examples) fed by parser facts from `src/lang/tools/concepts.ts`; lazy `ConceptMapPanel`; per-user progress; level up through `v1_frontend.sdev` with a run-both check (`test:concepts`)
- [x] 6. `.sdevbook` notebooks + runnable docs: cells run alone, then after earlier cells (`src/lang/tools/book.ts`); docs pages have Run all; `sdev run book.sdevbook`; `test:docs-cells` gate with a reviewed baseline; fixed nested `~ :` ternaries and `toString`-style names being read as keywords
- [x] 7. `# example: expr is expected` comment lines → `sdev test`, IDE hover (`src/lang/tools/examples.ts`, `test:example-lines`)
- [x] 8. Simulator shows "Not simulated" lines, runs general `for` / `else if`; `test:sim-coverage`; fixed the hardware reader adding a stray `}` after C++ `} else {`
- [x] 9. Record and replay board sensor data
- [x] 10. `needs …` permissions for shared programs
- [x] 11. `sdev lock` writes SHA-256-pinned `sdev.lock`; `sdev run` pins and checks it, `--frozen` fails on change (`test:lockfile`)
- [x] 12. `sdev lsp` language server
- [x] 13. ARM64 native backend — the x86-64 codegen's output is translated line by line to AArch64 (`src/lang-bridge/native/arm64.mjs`, and its SDEV twin `lang/native/codegen_arm64.sdev`, byte-identical on the whole suite) and linked against `runtime-arm64.s` (freestanding C port of every runtime helper, raw AArch64 syscalls, no libc); `sdev native --target arm64`; the native suite passes under qemu-aarch64 (`test:native-arm64`). Still open: RISC-V, Mach-O for macOS, and an AArch64 path for the zero-host `sdev-vm native` driver
- [x] 14. Python runtime for `!#ai` files
- [x] 15. One program, every view (text / dialect / visual): lossless block model of canonical v2 with text islands (`src/lang/views/blocks.ts`), dialect edits merged line by line (`sync.ts`), and the **Inside the app** visual design. The Views panel shows the program as boxes, screens, forks, loops and machines, and **Look inside** puts live values from the v2 engine on them (`inside.ts`). Every repo program round-trips text → blocks → text and text → dialect → text byte for byte (`test:views`). The instrumented run prints what the program prints (`test:inside`)

## Dialects, Community Pages, Site Localization & Theme

- [x] **Modular dialect feature toggles (enable/disable features, extensions & libraries):** `DialectSpec` (`src/lang/dialect/spec.ts`), `.dialect.sdev` format (`sdev-format.ts`), `canonicalize()`, and Dialect Studio now support `disabledFeatures`, `enabledFeatures`, `attachedExtensions`, and `attachedLibraries` deterministically with zero AI.
- [x] **Dialect adapters (automatic Dialect A → Dialect B translation):** Added `adaptDialectSource` & `detectSourceDialect` (`src/lang/dialect/canonicalize.ts`) plus **Translate · Преведи** buttons and `Auto-adapt` toggles in `PersonalPanel.tsx`, `LiveClassroomPanel.tsx`, and `/dialects`.
- [x] **Modernize & deepen the Dialects page (`/dialects`):** Upgraded `src/pages/Dialects.tsx` with Paper & Ink explanation cards, deterministic pipeline overview, interactive **Dialect Adapter Playground**, `.sdev` collection import, and the **Features & Bundles** workbench tab.
- [x] **Overhaul the Extensions (`/extensions`) & Libraries (`/libraries`) pages:** Expanded `src/lang/dialect/extensions.ts` to support functions, precedence `1–9` infix/prefix operators, and deterministic block/syntax constructs (`times`, `repeat`, `unless`, `|>`, `??`, `~`, `clamp`); rebuilt `/extensions` with a live **Compiler Addition & Operator Workbench** and `/libraries` with category filters, package inspector modal, and operator-bundle publishing. (Live Supabase deployment not verified.)
- [x] **Top-level humanitarian Donations page (`/donate`):** Added `/donate` (`src/pages/Donate.tsx`) in `SiteNav.tsx` dedicated strictly to directing support to vetted charities helping people in need (`0%` to `sdev`), with cause filters and illustrative impact guide.
- [x] **Full website localization / translation:** Added `SitePreferencesContext.tsx` and `src/lib/site-i18n.ts` supporting `en`, `bg`, `es`, `fr`, and `de` across nav, footer, homepage, `/donate`, and account preferences.
- [x] **Website Light / Dark theme switch:** Added Light (`Paper`) / Dark (`Ink`) toggle in `SiteNav.tsx` and `Account.tsx` (`localStorage.sdev_site_theme`).

## Current task — dialect problems
- [x] Fix Pirate sdev's missing `text` / `len` compiler aliases, preserve text conversions and restore `greet with name` calls; actual installed Studio example runs in signed-in preview (52 dialect checks, 18 diagnostics, 83 native checks and fixed-point pass); live deployment not verified
- [x] Repair deterministic dialect execution, pure .sdev export, branch braces, translation selection and missing/invalid definition errors
- [x] Run dialect regressions (49 checks), preset/loading/parser suites and signed-in editor export/run/error checks; live deployment not verified

## Current task — IDE loading
- [x] Keep homepage and unopened IDE tools out of the startup download
- [x] Verify account loading, editing, program output, persistent terminal state, hardware tools and mobile editor
- [x] Sweep IDE entry links, imports, cloud hydration/saving and all deferred tools; fix offline desktop entry selection and extend regression coverage (installed desktop and live deployment not verified)

## Current task — OCE causal engine in SDEV
- [x] bits / mem / oce v2 libraries, 35-check test, gravity example (VM + native identical)
- [x] Compiler fix: `and` / `or` left the stack unbalanced (self-compiles byte-identical)
- [x] v2 compiler: `xs + [a]` joins lists; unknown function / wrong argument count reported (CLI + website); `kind` usable as a name
- [x] Native backend: `concat`, normalised and/or, text compare of list items, global list writes from functions
- [x] Classic + `!#ai` files: bits/mem/oce built into the browser and Python runtimes (parity gate `scripts/test-oce-parity.ts`)
- [x] Website loads `use "lang/stdlib/..."` files
- [x] Restore v2 compiler loading and mark the lamp and gravity examples for automatic v2 selection
- [x] Python version reading `!#ai` files

## Current task — Arduino remake (completed in Antigravity)
- [x] Every Arduino board in the catalogue (Uno R3/R4 Minima/R4 WiFi/Q, Nano family, Mega, Leonardo, Micro, MKR, Zero, Due, Giga, Portenta, ESP32/ESP8266, Pico)
- [x] Every Arduino core command available in the `board` block (SDEV words + raw C++), `::`/`;;` and `{}` blocks
- [x] Every Library Manager library usable with `use "Name"` (compact index of all libraries)
- [x] Compile on the website with no install (hosted builder for supported boards, own build server for the rest)
- [x] Upload from the browser: STK500v1, STK500v2, AVR109, SAM-BA, DFU (WebUSB), esptool, UF2
- [x] Full hardware documentation generated from the command catalogue (`scripts/gen-hardware-docs.ts` → `docs/07-domains/hardware-and-boards.md`)
- [x] Tests: translator, protocol simulators, real compiles of every example (`scripts/test-transpile.ts`, `src/lang/hardware/board-db.test.ts`)
- [x] Canonical API registry (`src/lang/registry/api-registry.ts`), static linter (`src/lang/linter.ts`), Runtime Explorer panel (`src/components/ide/RuntimeExplorerPanel.tsx`), CLI `doctor`/`explain`/`lint`/`api`, and Studio compiler & cloud persistence wiring

## Previous task

- [x] One version for every tool (`release.json`, `npm run release`); CLI, VS Code extension and desktop app update themselves from `releases.json`
- [x] VS Code extension runs the same CLI as the website (dialects, understander, sdev:ai, v1/v2, native)
- [x] Desktop app opens the live editor (offline: bundled copy) and announces desktop updates
- [x] sdev:ai examples (quiz game, to-do list) open and run in the editor; no false warnings on sdev:ai files
- [x] Block-closing rules written in SDEV (`lang/agent/blocks.sdev`), used first with the TypeScript rules as fallback; sdev:ai auto-closes forgotten `}` and accepts `+=` `-=` `*=` `/=`
- [x] Understander's own full parser and interpreter in SDEV (`lang/agent/parser_eval.sdev`)
- [x] Milestone M15 ML standard library: batched forward passes (`linear_forward_batch`, `sequential_forward_batch`, `gpt_forward_batch`), accelerated `best_matmul` dispatch, and binary checkpoints (`save_checkpoint_bin` / `load_checkpoint_bin`)
- [x] Build the next 3D sequence: exploded code layers, processor assembly and paired runtime targets; verified forward/reverse scroll, tablet framing and reduced motion.
- [x] Research professional 3D scroll sites and replace the flat card stack with a real scroll-controlled 3D compiler scene; verify scene progress, framing, Playground and static mobile/reduced-motion fallbacks.
- [x] Add refined scroll depth, reading progress, selectable code demos and language examples; verified Playground output, mobile overflow and reduced motion in the browser.
- [x] Redesign the homepage as an immersive 3D scroll experience while keeping
      the Playground functional and the IDE immediately accessible.

## The host boundary (stays JavaScript, by necessity)

- `bin/sdevhost.mjs` — the single SDEV kernel: compiles a `.sdev` program with
  the self-hosted compiler, runs it on the seed VM, answers host calls
  (files, shell, args, compiler oracle, exit code).
- `src/lang-bridge/compile-self.mjs` + `src/lang-bridge/driver-artifact.mjs` —
  generated/self-hosted bridge, not hand-written logic.
- `src/lang-bridge/oracle/compile.mjs` — the build-time oracle that keeps byte
  identity honest. Retired only when Milestone J lands.
- `electron/*.cjs`, `postcss.config.js`, `eslint.config.js`, Vite config —
  required by their hosts.

## Sweep 1 — done

- [x] `bin/sdevhost.mjs` host kernel with the `sdev:` host-call protocol.
- [x] `lang/stdlib/testkit.sdev` — assertions, byte-wise string compare,
      shell/args helpers for SDEV-authored scripts.
- [x] `scripts/test-self-toolchain.sdev` (replaces the `.mjs`).
- [x] `scripts/test-driver-artifact.sdev` (replaces the `.mjs`).
- [x] `scripts/probe-self-lexer.sdev` (replaces the `.mjs`).
- [x] npm entries: `test:toolchain`, `test:driver`, `probe:lexer`, `sdev:host`.

## Milestones

- [x] **A. Language gap: `is` on strings** — added `STREQ` (`0x90`) in `seed.wat`, taught `codegen.sdev` and `compile.mjs` to emit `0x90` (`STREQ`) for `is` and `0x90` + `0x30` (`NOT`) for `is not` when either side is string-typed, rebuilt `sdev-seed.wasm` and `driver-artifact.mjs`, and simplified `str_same` in `testkit.sdev`.

- [x] **B. Remaining probes and gates → SDEV** — ported `probe-self-codegen.sdev`, `test-self-lexer.sdev`, `test-self-parser.sdev`, `test-self-codegen.sdev`, and `test-shim-fixed-point.sdev` to SDEV.

**C. WASM + native test suites → SDEV**
`test-wasm-runtime.mjs`, `test-native.mjs`, `scripts/sdev-native.mjs`. Needs a
host call for "run this bytecode and give me its output", plus assembler and
linker invocation through `sdev:exec:`.

**D. Build scripts → SDEV**
`build-seed-wasm.mjs` (needs a `wabt` host call), `build-cli.mjs`,
`build-ultimate-docs.mjs`, `build-driver.mjs`.

**E. TypeScript test scripts → SDEV**
`test-dialect.ts`, `test-translator.ts`, `test-parity.ts`, `test-ml-stdlib.ts`,
`test-bg.ts`. Requires exposing the TS reference runtime to SDEV over a host
call, or reimplementing each fixture set in SDEV.

**F. Native backend → SDEV**
`src/lang-bridge/native/codegen-x64.mjs` and `link.mjs` are pure byte emission — a direct
port to `lang/native/codegen_x64.sdev`, driven by the host kernel.

**G. JS reference runtime → SDEV**
`src/lang-bridge/oracle/v2.js` and `public/sdev-interpreter.js` are hand-written
interpreters. Replace with a compiled SDEV interpreter shipped as bytecode
plus the seed VM.

**H. CLI → SDEV**
`cli/*.ts` and `bin/sdev.mjs` become `cli/*.sdev` run by the host kernel;
`build-cli.mjs` then only bundles the kernel and the baked bytecode.

**I. Website and IDE — Pure SDEV Web Self-Hosting & TypeScript Parity**
Full specification and audit live in [sdev-web-self-hosting-plan.md](./sdev-web-self-hosting-plan.md). Core pure-SDEV compiler, type-checker, interpreter, reactive web stdlib, and bundler modules are implemented and verified (`166/166` checks across 5 pure-SDEV suites); incremental `src/pages/*.tsx` migration (`Phases 3–6`) follows next:
- [x] **Gap 1 — Static Type Checker (`lang/compiler/typecheck.sdev` + `typecheck_cli.sdev`):** Optional type annotations, `shape` interfaces, `component` prop checks, generics (`list<T>`, `tome<V>`, `option<T>`, `result<T, E>`), unions, control-flow narrowing, and line-preserving `tc_strip_types` (`32/32` checks in `scripts/test-typecheck.sdev`, CLI `sdev typecheck`).
- [x] **Gap 2 — AST SDEV → ES Module Compiler (`lang/web/js_codegen.sdev`):** Full lexer + recursive-descent AST compiler emitting ES modules with lexical closures, `async/await`, `attempt/rescue`, `kind` classes, pipes `|>`, `extern js` FFI, `lazy_import()` chunks, and line markers (`36/36` checks in `scripts/test-js-codegen.sdev`).
- [x] **Gap 3 — Signals & Reactive DOM Runtime (`lang/web/reactive.sdev`):** Pure-SDEV signal store + browser runtime (`createSignal`/`createComputed`/`createEffect`/`batch`), `rx_component`, scoped context, delegated `data-sdev-on-*` events, and keyed list reconciliation (`42/42` checks across `scripts/test-web-reactive.sdev`).
- [x] **Gap 4 — WASM UI Driver Protocol (`lang/web/browser.sdev`):** Batched DOM/keyed-list/Canvas command encoder (`wasm_ui_*`) and host driver (`wasm_ui_host_driver_js`) verified against a mock DOM.
- [x] **Gap 5 — SPA Router, Paper & Ink Themes & Site i18n (`router.sdev`, `i18n.sdev`):** History API + `file:` hash routing, `:param`/`*`/`?query` matching, Light/Dark Paper & Ink CSS tokens, and 5-language (`en`/`bg`/`es`/`fr`/`de`) reactive catalog with `en` fallback.
- [x] **Gap 6 (Core Stdlib & FFI) — Browser APIs & `extern js` (`browser.sdev`, `js_codegen.sdev`):** Bindings for `fetch`/SSE/WebSockets/Storage/IndexedDB/WebGPU/Web Serial/WebUSB/WASM Worker + `extern js` ES imports.
- [x] **Gap 7 (Core Bundler) — SDEV Web Module Bundler (`lang/web/bundler.sdev`):** Dependency graph scanner, topological sort, cycle/missing-module detection, FNV-1a content hashing, lazy chunk splitting, CSS utility tree-shaking, budget checks, and HMR/HTML shell emission (`26/26` checks in `scripts/test-web-bundler.sdev`).
- [x] **Gap 8 — Zero-Host Self-Hosted SDEV Interpreter (`lang/runtime/interpreter.sdev` + `interp_cli.sdev`):** Full tree-walking AST interpreter and stateful multi-turn REPL authored 100% in SDEV (covering Prism v2 + Classic v1 OOP/closures/`attempt`–`rescue`/pipes/`use`/step budgets/`--trace`), compiled cleanly by the self-hosted compiler (`30/30` checks in `scripts/test-self-interpreter.sdev`, CLI `sdev interp`).
- [ ] **Phases 3–6 — Incremental `src/` UI Migration & WASM Worker Cutover:** Migrate public, community, and IDE React/TypeScript pages (`src/pages/*.tsx`), wrap CodeMirror 6 / WebLLM / `esptool-js` / Three.js / Supabase via `extern js`, move live IDE linting/REPL into the WASM worker, and switch production web packaging to `lang/web/bundler.sdev`.

**J. Retire the bootstrap**
Once B–D pass without the oracle, delete `src/lang-bridge/oracle/compile.mjs` and
make the self-hosted compiler its own reference.

## Homepage
- [x] Real 3D scroll experience like modern award sites: pinned WebGL camera flight through the compiler, scroll-rotated 3D feature ring, IDE always one click away

- [x] More interactive homepage: cursor glow, magnetic buttons, letter hover, clickable chapter rail, draggable ring, counting numbers, scroll-tilted Playground and zooming final tunnel

- [x] Professional full redesign: Graphite & Blue, Space Grotesk + DM Sans, split hero with live typing demo, sticky how-it-works card stack, bento features, learn/ship rows, get-started paths

## Sharing (done)
- [x] Public /explore page: dialects, extensions, shared programs with search and install
- [x] /my page: own dialects, extensions, files and shared programs
- [x] Ready-made dialect "Сдев" (src/lang/dialect/presets.ts) — runs in the IDE and the CLI
- [x] CLI cloud writes: dialect preset/pull/sync, ext publish/pull/remove, cloud rm/share/shared

## Self-hosted understander
- [x] Text-tooling primitives (lines, regex_capture/replace/find_all, char tests…) in JS + Python
- [x] `lang/agent/understander.sdev` v1: output, calculations, set/add/increase/decrease/becomes; TS fallback when unsure
- [x] Project names option for cross-file references; test:engine suite
- [x] Port ask/input, when/otherwise, side-by-side say, block closing by indentation to sdev
- [x] Port yes/no answers, typed-number conversion, counted loops, placeholders, dialect words to sdev
- [x] Names from the other IDE files fed into the understander
- [x] AI-native dialect (`sdev:ai`, `!#ai`) written in sdev, both directions
- [x] sdev:ai constants (`k`), classes (`c Name : Base {`), `throw`, `finally`; AI prompts updated
- [x] IDE "Open as sdev:ai" (Edit menu, both ways); online AI writes whole programs in sdev:ai; everyday tasks (reverse/upper/sort/dice…) ported to sdev
- [x] Project index (names defined across files) written in sdev: `lang/agent/project.sdev`, cached per file
- [x] Large files read in remembered top-level parts: after a small edit only the changed parts are read again (~6x faster)
- [x] Plain-words requests ("make a window that is a calculator") go straight to the AI, which writes the full program; added evaluate()

## Detach from Lovable (started 2026-10-25)
- [x] AI helpers use our own provider via SDEV_AI_* secrets (legacy gateway only as fallback)
- [x] Removed unused Lovable sign-in helper, dev tagger, old s-dev.lovable.app links
- [ ] AI provider key — waiting on user (SDEV_AI_API_KEY / BASE_URL / MODEL)
- [ ] Email (sign-up / reset / app emails) — needs an email service + sending domain from user
- [ ] Backend (database, accounts, storage, functions) — needs user's own backend project
- [ ] Website hosting for web.sdev.codes — needs user's hosting choice
- [ ] Assistant integration (MCP) — needs decision: rebuild on open MCP SDK or drop
- [ ] Final move-out cleanup: preview sign-in bridge, launch-gate preview hosts, badge CSS, sandbox dev plugins
