# SDEV Web Self-Hosting & TypeScript-Parity Migration Plan

> **Status:** Core language, compiler, reactive web stdlib, bundler, static type checker & zero-host interpreter **implemented & verified in 100% pure SDEV** (`Phases 1–2` complete, `166/166` assertions passing across 5 Seed VM test suites); `Phases 3–6` UI page migration ready next.
> **Goal:** Make SDEV capable of powering the entire `sdev-web` site and IDE with **zero React/TypeScript application code**, matching TypeScript's static type safety and modern web ergonomics while letting developers author everything in **100% pure SDEV**.

---

## 1. Architectural Reality Check: Can Browsers Run SDEV Directly Without HTML & CSS?

All modern web browsers (Chrome, Edge, Firefox, Safari) only execute **HTML** (document structure), **CSS** (layout & styling), and **JavaScript + WebAssembly** (program logic). No browser ships a native `.sdev` parser — just as browsers cannot run TypeScript, Python, Rust, or C++ directly without compilation.

**How TypeScript actually works:** Browsers cannot run TypeScript either. TypeScript checks types at compile time and then transpiles `.ts`/`.tsx` files down to plain JavaScript, while React turns JSX into DOM nodes and CSS classes.

**How SDEV can achieve complete "100% SDEV-only" websites:**
1. **Author-Facing "Zero HTML/CSS" Programming:** Authors write **only `.sdev`** (using components, signals, layout primitives, and styles in SDEV) and never write raw HTML, CSS, or JavaScript files.
2. **Two Complementary Browser Targets Under the Hood:**
   - **Target A — AST SDEV → ES Module JS + Reactive DOM (`lang/web/`):** Compiles SDEV components and types directly into lightweight browser ES modules and minimal DOM/CSS operations (just like TypeScript/Svelte), preserving full SEO, accessibility, and fast first paint.
   - **Target B — Pure-SDEV WebAssembly UI Runtime (`sdev-seed.wasm` + Thin DOM Driver):** Executes 100% of application logic, state, and routing inside the WebAssembly Seed VM (`sdev-seed.wasm`), using a tiny (~5–10 KB) irreducible browser syscall bridge only to mount/update DOM nodes or Canvas pixels.

---

## 2. Current State Audit (`lang/web/` vs. `src/`)

### What `lang/web/` Already Has Today
Located in `lang/web/` (compiled on the Seed VM and verified by `test:website` and `test:self-web`):
- `html.sdev` — HTML5 & SVG document builder, Emmet tags, safe escaping.
- `css.sdev` — CSS3 declarations, custom properties, nested selectors, `@media`, `@keyframes`.
- `themes.sdev` — Static theme sheets + minimal `$sdev` runtime (`data-bind-text`, `data-bind-value`, `data-bind-show`, hash-only navigation).
- `icons.sdev` — Inline SVG icon helpers.
- `components.sdev` — High-level HTML generators (`navbar`, `hero_section`, `bento_grid`, `tabs_component`, `accordion`, `modal_dialog`, `route_view`).
- `transpiler.sdev` — 245-line line-by-line string-replacement SDEV→JS transpiler (`sdev_to_js`).
- `sdev-website.sdev` — Standalone landing-page showcase compiled on the Seed VM.

### What `src/` Currently Covers (React + TypeScript)
- **22 routed pages** (`src/pages/*.tsx`): Homepage, Web IDE, Prism v2, Syntax-Free, Dialects Studio, Libraries, Extensions, Community Explore, Donate, Docs Reader, Account, Auth, My sdev, Gist, Self-Hosting Guide, Privacy, Terms, Launch, OAuthConsent, Unsubscribe.
- **Global reactive contexts & 9 custom hooks** (`AuthContext`, `DialectsContext`, `SitePreferencesContext`, `useCloudFiles`, `useWorkspaceSync`, `useCodeTranslation`, `useDialects`, `useAuth`, etc.).
- **Complex browser SDK integrations:** CodeMirror 6, Supabase Auth/Postgres/Realtime, `@mlc-ai/web-llm` (WebGPU), `esptool-js` / Web Serial / WebUSB, Three.js, Leaflet, Recharts, Tailwind CSS, and Vite route splitting.

---

## 3. Missing Capabilities Needed to Replace TypeScript (Task Checklist)

### Gap 1 — Static Type Checker & Interfaces (TypeScript Parity)
- [x] Add optional static type annotations (`x: int`, `to fn with a: text -> list<int>`, `shape` structural interfaces, `component` prop contracts, generics `list<T>`/`tome<V>`/`option<T>`/`result<T, E>`, and union types `T1 | T2`) in `lang/compiler/typecheck.sdev` + `lang/compiler/typecheck_cli.sdev` (`32/32` checks in `scripts/test-typecheck.sdev`).
- [x] Support bidirectional type inference, control-flow type narrowing (`if x is not nothing`, early-return guards, `typeof(x) is "text"`), strict mode (`tc_check_strict`), and line-preserving type erasure (`tc_strip_types`) so unannotated Prism v2 and Classic v1 code stay 100% valid; wired to `sdev typecheck`.
- [ ] Wire `typecheck.sdev` directly into browser IDE live diagnostics (`src/lang/linter.ts`) via the WASM worker in Phase 5.

### Gap 2 — AST-Based SDEV → ES Module JS Compiler (`lang/web/js_codegen.sdev`)
- [x] Replace line-by-line string replacement with a full lexer + recursive-descent AST compiler in `lang/web/js_codegen.sdev` (`36/36` checks including Node ESM execution in `scripts/test-js-codegen.sdev`).
- [x] Emit clean ES modules (`import` / `export`) with lexical scope tracking, closures, `async` / `await`, `attempt` / `rescue` / `throw`, `kind` classes (`extends`, `super`), pipes `|>`, Classic v1 + Prism v2 surfaces, `lazy_import()` chunks, and `/*@L<line>*/` source-line markers.

### Gap 3 — Fine-Grained Reactive UI & Component Runtime (`lang/web/reactive.sdev`)
- [x] Build the pure-SDEV Signals store & browser runtime (`rx_signal`, `rx_computed_sum`, glitch-free `rx_batch_begin`/`rx_batch_end`, `reactive_client_runtime_js`) in `lang/web/reactive.sdev` (`scripts/test-web-reactive.sdev`).
- [x] Add `rx_component`, scoped contexts (`rx_provide_context` / `rx_bind_context`), `rx_show_when`, keyed dynamic list reconciliation (`rx_for_each_keyed` / `reconcileKeyed`), and delegated `data-sdev-on-*` event descriptors with zero `window.*` inline handlers.

### Gap 4 — WASM Web UI Driver Option (Zero-HTML/CSS Mode)
- [x] Implement the pure-SDEV WASM UI command protocol (`DOM_CREATE`, `DOM_SET_TEXT`, `DOM_SET_ATTR`, `DOM_PATCH_KEYED`, `DOM_LISTEN`, `CANVAS_CMD` + `wasm_ui_flush`) and minimal host driver (`wasm_ui_host_driver_js`) in `lang/web/browser.sdev`, verified against a mock DOM on Node.js.
- [ ] Mount live IDE/studio panels directly through the WASM UI host bridge during Phase 5.

### Gap 5 — Full SPA Router, Paper & Ink Themes & Site Localization
- [x] Implement `lang/web/router.sdev` with History API routing on `http:`/`https:`, automatic hash routing on `file:` desktop entries (honouring `AGENTS.md`), `:param` and `*` wildcard matching, URL-decoded `?query` parsing, and lazy chunk caching.
- [x] Port Paper & Ink Light/Dark CSS tokens (`web_paper_ink_theme_css`, `web_theme_toggle_js`) and reactive 5-language catalog (`en`, `bg`, `es`, `fr`, `de` with automatic `en` fallback) in `lang/web/i18n.sdev`.

### Gap 6 — Browser Web-API Standard Library & External SDK Interop (`extern js`)
- [x] Create `lang/web/browser.sdev` providing SDEV helpers for `fetch`/POST/SSE/`WebSocket`, `localStorage`/`sessionStorage`/`IndexedDB`/`BroadcastChannel`, file blobs/pickers, keyboard shortcuts, reduced-motion `IntersectionObserver`, `requestAnimationFrame`, `Canvas 2D`, `WebGPU`, `Web Serial`, `WebUSB`, and off-main-thread WASM Web Worker spawning.
- [x] Add `extern js` FFI declarations (named, default, namespace, side-effect ES imports) in `lang/web/js_codegen.sdev`.
- [ ] Wrap CodeMirror 6, `@mlc-ai/web-llm`, `esptool-js`, Three.js, and Supabase (`lang/web/supabase.sdev`) and migrate TypeScript IDE services into the WASM Web Worker during Phases 4–5.

### Gap 7 — SDEV Web Bundler & Dev Server (`lang/web/bundler.sdev`)
- [x] Implement the pure-SDEV dependency graph scanner, topological sorter, circular/missing-module detector, FNV-1a content hasher, lazy chunk splitter, CSS utility tree-shaker, startup budget checker, HMR client emitter, and HTML shell generator in `lang/web/bundler.sdev` (`26/26` checks in `scripts/test-web-bundler.sdev`).
- [ ] Wire `sdev web dev` live file-watcher server and switch production `dist/` packaging in Phase 6.

### Gap 8 — Zero-Host Self-Hosted SDEV Interpreter (`lang/runtime/interpreter.sdev` → `interp_cli.sdev`)
While SDEV already had self-hosted compilers (`lang/compiler/*.sdev`, `v1_self.sdev`) and a C-backed native VM (`bin/sdev-vm`), the tree-walking interpreter and interactive REPL now also exist in 100% pure SDEV:
- [x] Implement the full tree-walking AST interpreter + stateful multi-turn REPL in `lang/runtime/interpreter.sdev` and standalone CLI in `lang/runtime/interp_cli.sdev` (`30/30` checks in `scripts/test-self-interpreter.sdev`, wired to `sdev interp`), covering Prism v2, Classic v1 (`forge`, `conjure`, `essence` OOP, `iterate`), lexical closures, recursion, pipes `|>`, `attempt`/`rescue`/`throw`, multi-file `use`, step-budget loop guards, and line-by-line execution traces (`--trace`).
- [ ] Link standalone native `bin/sdev-interp` / `bin/sdev-interp.exe` release artifacts and swap the browser IDE scratchpad/REPL over to `interpreter.sdev` inside `sdev-seed.wasm` in Phase 5.

---

## 4. Phased Incremental Migration Strategy (6 Phases)

Rather than a risky big-bang rewrite, replace `src/` gradually using a **Strangler Fig** approach alongside the live React shell:

| Phase | Scope | Exit Criteria |
| --- | --- | --- |
| **Phase 1 — Compiler & Signals Core** | `lang/compiler/typecheck.sdev`, `lang/web/js-codegen.sdev`, `lang/web/reactive.sdev` | SDEV type-checks components, compiles AST→ESM, and passes keyed-list + signal DOM tests. |
| **Phase 2 — Router, Browser APIs & Tokens** | `lang/web/router.sdev`, `browser.sdev`, `themes.sdev`, `i18n.sdev` | History/hash SPA routing, Paper & Ink light/dark switching, and 5-language switching work cleanly in pure SDEV. |
| **Phase 3 — Public & Editorial Pages** | `/donate`, `/privacy`, `/terms`, `/launch`, `/docs/*`, `/` (Homepage) | Mounted alongside React via micro-mount shell; all public pages render and interact with zero React code. |
| **Phase 4 — Community & Account Pages** | `/dialects`, `/extensions`, `/libraries`, `/explore`, `/my`, `/account`, `/auth` | `lang/web/supabase.sdev` auth/queries, Dialect Adapter Playground, and Extensions Workbench pass all functional checks. |
| **Phase 5 — Web IDE & WASM Worker** | `/ide` workspace, CodeMirror 6 + WebLLM + Hardware `extern js` bridges | Language/dialect/hardware engines execute inside a WASM Web Worker; `test:ide-loading` passes with zero startup bloat. |
| **Phase 6 — Native Web Build & React Retirement** | `sdev web build` / `sdev web dev`, Electron & dist packaging | `src/pages/*.tsx` and React/Vite page runtime removed; site builds and ships via pure SDEV + minimal `sdev-boot.js` / `sdev-seed.wasm`. |

---

## 5. Irreducible Browser Host Boundary

By browser architecture rules, WebAssembly cannot touch the DOM or browser hardware directly without passing through JavaScript APIs. Even when 100% of the application, UI, compiler, and type checker are written in SDEV, a tiny, stable host boundary remains:
- `index.html` + minimal `sdev-boot.js` loader (instantiates WASM / ES chunks and forwards raw browser syscalls).
- `public/wasm/sdev-seed.wasm` (the audited WebAssembly Seed VM).
- Wrapped third-party browser engines (`CodeMirror 6`, `WebLLM`, `esptool-js`, `Three.js`) imported through `extern js` bindings.
