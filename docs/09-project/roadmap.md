# Roadmap — replacing JavaScript with SDEV

Goal: every piece of the project that *can* be written in SDEV is written in
SDEV. What stays in JavaScript is only the irreducible host boundary — the
code that browsers, Node and Electron require in order to start SDEV at all.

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
- [ ] Python version reading `!#ai` files (not started)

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

**I. Website and IDE**
`src/**` is React/TypeScript. Plan: move language logic (`src/lang/**`) into
SDEV modules executed through the WASM bridge, leaving `src/components/**`
and `src/pages/**` as the thin React host. Full replacement of React itself
is out of scope until SDEV has a DOM binding.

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
