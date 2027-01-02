# Multi-Agent Engineering Coordination Ledger (`Antigravity` ↔ `Claude`)

> **Purpose:** Single shared source of truth inside the repository so **Claude** and **Antigravity** always know what the other agent has built, what files are modified in the working tree, what invariants changed, and what is queued next.
> **Protocol:** Before starting a new task, read the latest entry below and run `git status --short`. After completing a task, append a dated entry recording exact files touched, behavioral changes, rebuilt artifacts, and test results.

---

## Active Working-Tree Map (2026-12-25)

### 1. Claude's Active Subsystems in Working Tree (Preserved 100% Intact)
Antigravity audited the working tree before making any edits and preserved all of Claude's uncommitted work untouched:

- **Extended `sdev` v2 Frontend & Runtime (`src/lang-bridge/extended/*`, `lang/stdlib/v2/extended.sdev`, `scripts/embed-extended.mjs`, `scripts/test-extended.mjs`, `scripts/extended/*`, `src/lang/tools/extended-check.ts`, `src/lang/tools/tests.ts`, `src/lang/diagnostics/extended-messages.ts`)**:
  - Adds compile-time checked `record`, `choice` (ADTs with `Some`/`None`, `Ok`/`Err`), exhaustive `match`, `needs`/`fails` service & `layer`/`bundle` dependency injection, refinement `type`s, affine `once` ownership checking (`ownership.mjs`), `model` schemas, deterministic `test` tapes, and lowers everything cleanly to canonical `#!sdev v2`!
  - *Roadmap note:* Directly addresses algebraic types, exhaustive pattern matching, refinement constraints, and service effects on top of v2 without changing the Seed VM wire format.
- **Mixed-Version Cortex Harmonization (`src/lang/cortex/mixed.ts`, `scripts/test-cortex-fixes.ts`)**:
  - Bridges mixed Cortex / normal `sdev` constructs in `executor.ts` and `lintSdev.ts`.
- **AArch64 Freestanding / Bare-Metal Target (`src/lang-bridge/native/codegen-aarch64.mjs`, `src/lang-bridge/native/link-aarch64.mjs`, `src/lang-bridge/native/runtime-aarch64.s`, `src/lang-bridge/native/aarch64-virt.ld`, `bin/runtime-aarch64.s`, `bin/aarch64-virt.ld`)**:
  - Compiles the integer + hardware-intrinsic (`peek8..64`, `poke8..64`, `barrier`, `asm`) subset of v2 to freestanding AArch64 assembly booting on QEMU `virt` PL011 UART with zero OS/libc.
- **Compiler, Diagnostics, CLI & IDE Enhancements (`lang/compiler/codegen.sdev`, `lang/compiler/driver.sdev`, `src/lang-bridge/oracle/compile.mjs`, `src/lang-bridge/prelink.mjs`, `src/lang/diagnostics/messages.ts`, `cli/*`, `src/pages/IDE.tsx`, `src/components/CompilerPanel.tsx`)**:
  - Float inference fixed-point passes (`fn_pkinds` / `settle_types`), line-preserving `expandWithLines` prelinking, localized diagnostics, and extended check integration.

---

### 2. Antigravity Wave 1 — Full Language Audit & Phase-0 Runtime Hardening (2026-12-25)

#### A. Comprehensive Audit & 70-Language Comparative Report
- Created [`docs/09-project/language-audit-and-master-roadmap.md`](./language-audit-and-master-roadmap.md):
  - Evaluates `sdev` (`v5.1.0`) against **70 programming languages across 14 engineering domains**, explaining exact type-system, memory-model, GC, data-structure, concurrency, Unicode, dialect-hygiene, native-codegen, WASI, embedded, and causal/AI tradeoffs.
  - Documents every `P0`–`P4` forensic finding in the repository with exact file and line citations.
  - Defines the **Phase 0 → Phase 4 Master Engineering Roadmap** (Seed VM v3 64-bit NaN-boxed `Value64` + Mark-Sweep GC + $O(1)$ Robin-Hood Tomes + capacity Lists; Unified Core IR merging Prism v2 + Extended v2 + `typecheck.sdev` + Cortex; Real Win64 ABI PE/Mach-O/WASI 0.2 Canonical ABI backends; JSPI/native async + actor concurrency; grammar-aware SOV/SVO AST dialects; `sdev-nano` on-chip MCU VM; OCE 2.0).
- Created [`CLAUDE.md`](../../CLAUDE.md) at repo root so Claude Code loads project rules, rebuild order, and this coordination ledger automatically.

#### B. Phase-0 Code Fixes Landed (Zero File Overlap With Claude's Modified Files)

1. **Seed VM & Zero-Host C VM Memory Safety, Non-Trapping Arithmetic & UTF-8 Multilingual Case Folding**
   - **Files Modified**:
     - [`src/lang-bridge/seed/seed.wat`](../../src/lang-bridge/seed/seed.wat)
     - [`src/lang-bridge/native/sdev-vm.c`](../../src/lang-bridge/native/sdev-vm.c)
     - [`scripts/test-wasm-runtime.mjs`](../../scripts/test-wasm-runtime.mjs)
   - **Rebuilt Artifacts**:
     - `public/wasm/sdev-seed.wasm` (via `node scripts/build-seed-wasm.mjs`, 8,697 bytes)
     - `bin/sdev-seed.wasm` & `bin/sdev.mjs` (via `node scripts/build-cli.mjs`)
   - **What Changed**:
     - **`$is_tome` / `vm_is_tome` Heap Range Guard**: Previously `$is_tome` in `seed.wat` executed `i32.load` on any integer `$p` without checking `HEAP_BASE <= p` and `p + 16 <= hp`, and `vm_is_tome` in `sdev-vm.c` allowed reading non-heap addresses `< HEAP_BASE`. Both now strictly require `p >= HEAP_BASE && p + 16 <= hp` (matching `$is_closure`).
     - **Bounds-Checked `LGET` (`0x81`), `LSET` (`0x82`), and `SGET` (`0x84`)**: Previously `LGET`/`LSET` performed unchecked `arr + 4 + idx * 4` loads/stores—allowing negative or out-of-range indices to overwrite VM globals (`0x10000`), exception handlers (`0x13000`), call frames (`0x18000`), bytecode (`0x1C000`), or host C heap memory outside `vm->mem`! Both VMs now verify valid heap/string-pool base pointers and `(uint32_t)idx < len`: out-of-bounds reads return `0` and out-of-bounds writes are safely dropped.
     - **Trap-Free `DIV` (`0x13`), `MOD` (`0x14`), `IABS` (`0x9B`), and `F2I` (`0xA9`)**:
       - `DIV`/`MOD` in `seed.wat` previously trapped the entire WebAssembly instance on `b == 0` or `INT32_MIN / -1` (diverging from `sdev-vm.c`, which returned `0` on `b == 0` but had C signed-overflow UB on `INT32_MIN / -1` and signed `ADD`/`SUB`/`MUL`). Both VMs now return `0` on division/modulo by zero, handle `INT32_MIN / -1` without trapping or UB, wrap `ADD`/`SUB`/`MUL` via defined unsigned cast in C, saturate `abs(INT32_MIN)` to `2147483647` (instead of returning negative `-2147483648`), and clamp `F2I` on `NaN` (`0`) and `>= 2^31-1` / `<= -2^31` without WASM traps.
     - **UTF-8 Multilingual Case Folding (`UPPER` `0x92` / `LOWER` `0x93`)**:
       - Upgraded `$case_fold` (`seed.wat`) and `vm_case_fold` (`sdev-vm.c`) from ASCII-only to decode and fold 2-byte UTF-8 codepoints in-place (preserving byte length, zero extra cost for ASCII): **Cyrillic** (`А..Я` ↔ `а..я`, `Ѐ..Џ` ↔ `ѐ..џ` — full Bulgarian/Slavic support!), **Greek** (`Α..Ω` ↔ `α..ω`, final `ς` → `Σ`, plus modern Greek tonos vowels `Ά/ά`, `Έ/έ`, `Ή/ή`, `Ί/ί`, `Ό/ό`, `Ύ/ύ`, `Ώ/ώ`), and **Latin-1 Supplement** (`À..Ö` ↔ `à..ö`, `Ø..Þ` ↔ `ø..þ` — German, French, Spanish, Portuguese, Nordic).

2. **64-Bit FFI Pointer Safety, `ffi_free` Buffer Reclamation & CUDA Truncation Fix (JS + Python Parity)**
   - **Files Modified**:
     - [`src/lang/builtins/host.ts`](../../src/lang/builtins/host.ts)
     - [`public/sdev-interpreter.py`](../../public/sdev-interpreter.py)
     - [`lang/stdlib/ffi.sdev`](../../lang/stdlib/ffi.sdev)
     - [`lang/stdlib/ml/cuda.sdev`](../../lang/stdlib/ml/cuda.sdev)
   - **What Changed**:
     - Added `ffi_free`, `ffi_read_i64`, `ffi_write_i64`, `ffi_read_ptr`, and `ffi_write_ptr` to `src/lang/builtins/host.ts` and mirrored the full `ffi_buf` / `ffi_free` / `ffi_read_*` / `ffi_write_*` family in `public/sdev-interpreter.py` for dual-runtime parity.
     - Fixed `cuda.sdev` (`cuda_device` and `cuda_alloc`) reading 64-bit `cublasHandle_t` and `cudaMalloc` GPU `void*` device pointers via `ffi_read_ptr` instead of truncating the upper 32 bits with `ffi_read_i32`.
     - Added `buf_free` / `ffi_free` cleanup in `blas_matmul` (`ffi.sdev`) and `cuda_device` / `cuda_alloc` / `cuda_upload` / `cuda_download` / `cuda_matmul` (`cuda.sdev`) so temporary host buffers no longer leak on every matrix multiply.

3. **Shared-Program Permission Hardening (`needs` Header)**
   - **Files Modified**:
     - [`src/lang/permissions.ts`](../../src/lang/permissions.ts)
     - [`scripts/test-permissions.ts`](../../scripts/test-permissions.ts)
   - **What Changed**:
     - Expanded `PERMISSION_FUNCTIONS` to classify `append_file`, `file_exists`, `listDir` (`files`); `crawl`, `crawl_many` (`net`); and `teacher_query`, `distill_batch`, `evolve_weights`, `evolve_tick`, `evolve_forever` (`ai`).
     - Taught `scanUses()` to flag v2 `use "<local-file.sdev>"` directives under `files` (just like v1 `link "..."`), while exempting shipped `lang/stdlib/*`, `lang/web/*`, `lang/compiler/*`, `lang/runtime/*`, and `@user/lib` registry imports.

4. **Unicode Identifier Support in `sdev lsp`**
   - **Files Modified**:
     - [`src/lang/tools/lsp.ts`](../../src/lang/tools/lsp.ts)
     - [`scripts/test-lsp.ts`](../../scripts/test-lsp.ts)
   - **What Changed**:
     - Replaced ASCII-only `/\w/` in `wordAt()` with Unicode `/[\p{L}\p{N}_]/u` so LSP hover and go-to-definition work on Cyrillic (`удвои`, `число`), Greek, CJK, and accented identifiers.

5. **Dynamic Section Scaling & Compile-Time Seed VM Evaluation in Windows PE32+ Generator**
   - **Files Modified**:
     - [`src/lang-bridge/native/pe.mjs`](../../src/lang-bridge/native/pe.mjs)
     - [`scripts/sdev-native.mjs`](../../scripts/sdev-native.mjs)
     - [`scripts/test-native-pe.ts`](../../scripts/test-native-pe.ts)
   - **What Changed**:
     - Replaced hardcoded `0x200` `.text` and `0x400` `.rdata` buffer allocations in `pe.mjs` with dynamic `FILE_ALIGN` (`0x200`) / `SECT_ALIGN` (`0x1000`) section sizing (keeping small binaries byte-identical at `0x800` bytes while scaling cleanly to arbitrary line counts and payload sizes without `RangeError` overflow) and wired `opts.textBytes` for custom Win64 machine code.
     - Updated `scripts/sdev-native.mjs` (`--target windows`) to evaluate v2 programs through `selfCompile` + `sdev-seed.wasm` at build time rather than scraping un-evaluated `say 2 + 2` source strings (note: full runtime Win64 ABI machine-code generation for interactive/file/argv programs remains tracked under **Phase 3** in [`language-audit-and-master-roadmap.md`](./language-audit-and-master-roadmap.md)).

---

### 3. Claude — `attempt` Handler Leak on Early Exit (2026-12-26)

- **Bug**: in v2, `return` / `break` / `continue` inside `attempt` left the handler record installed, so a later `throw` jumped into a block that had already ended.
- **Files**: `src/lang-bridge/oracle/compile.mjs`, `lang/compiler/codegen.sdev`, `lang/compiler/driver.sdev`, `src/lang-bridge/native/codegen-x64.mjs`, `scripts/attempt-exit-cases.mjs` (new), `scripts/test-wasm-runtime.mjs`, `scripts/native-cases.mjs`, `scripts/test-shim-fixed-point.sdev`, `scripts/test-self-codegen.sdev`.
- **What changed**: an early exit now emits one `ENDTRY` (x86-64: `sdev_try_pop`) per `attempt` body it leaves. A returned expression is still evaluated under the handlers; closures count their own. No VM opcode changed. Programs that `use "lang/compiler/codegen.sdev"` directly must declare the new global `try_depth` (`mklist(2)`), as `driver.sdev` does.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, `extension/interpreter/sdev-cli.mjs`.
- **Gates**: `test:fixed-point`, `test:wasm-runtime`, `test:parity`, `test:extended`, `test:extended-native`, `test:native`, `test:toolchain`, `test:driver`, `test:self-codegen` pass. ARM64 output assembles and links but was not run (no `qemu-aarch64`).
- **v1 as well**: `lang/compiler/v1_codegen.sdev` and its line-for-line port `v1_self.sdev` had the same leak and got the same fix (`cg_leave_attempts`, `cg_try_depth`); cases added to `scripts/test-self-v1-compiler.sdev`, and `test:self-v1` still reaches its fixed point.
- **TypeScript v1 bytecode VM as well**: `attempt` / `rescue` bodies now run in the surrounding function's frame (`src/lang/runtime/compiler.ts`, `vm.ts`; new opcodes `TRY_BEGIN`, `BLOCK_BEGIN`, `BLOCK_END` in `bytecode.ts`) instead of as hidden functions, so `yield`, `yeet` and `skip` work inside them. Cases in `scripts/test-vm.ts` run on the VM and the interpreter. The `__tryCatch` builtin is no longer emitted; it stays for bytecode saved earlier.
- **That VM now also has** `hurl`, a chain of `rescue` blocks by error or essence name, `otherwise` and `ensure`, with the interpreter's rules. The named error constructors moved from `pyparity.ts` to `src/lang/builtins/errors.ts`, shared by both. `rescue e` binds the error value (as in the interpreter), no longer its message string; `1 / 0` and `insist` raise `ZeroDivisionError` / `AssertionError`. New opcodes: `RAISE`, `LOAD_ERROR`, `MATCH_ERROR`, `RERAISE`, `TAG_CLASS`.
- **Open**: a bare `hurl` inside `rescue` never re-raises the caught error in the TypeScript and Python interpreters (always "re-raise outside of a rescue block"); the VM matches them.

---

### 4. Claude — Generics & Traits in the Extended v2 Front End (2026-12-26)

- **What**: type parameters on functions, records and choices (`to biggest of T … where T can order`), function types, typed variables (`set xs: list of text to []`), `trait` / `implement` (default methods, traits building on traits, methods without `self`, types of their own, implementations for families of types), and `any Trait` values.
- **How**: `src/lang-bridge/extended/lower.mjs` checks each generic body on its own against its `where` promises, then prints one copy per set of concrete types, because v2 fixes value kinds at compile time. `any Trait` is the value plus a table of function references. Output is still canonical v2; no compiler, VM or stdlib file changed.
- **Files**: `src/lang-bridge/extended/{parser,lower,ownership,index}.mjs`, `src/lang/diagnostics/extended-messages.ts`, `src/components/ide/{CodeMirrorEditor.tsx,lintSdev.ts}`, `extension/syntaxes/sdev.tmLanguage.json`, `scripts/extended/{generics,traits,together,shown}.sdev` (new), `scripts/extended/errors.mjs`, `docs/02-language/records-tests-and-safety.md`, `AGENTS.md`, regenerated `docs/01-overview/ultimate-reference.md`.
- **Rebuilt**: `bin/sdev.mjs`, `extension/interpreter/sdev-cli.mjs`.
- **Gates**: `test:extended`, `test:extended-native`.
- **Seen, not touched**: `test:python-parity` reports a stale embedded `!#ai` translator; `test:lsp` fails its Cyrillic go-to-definition case; `test:docs-cells` rejects the `enum Shape` cell in `language-audit-and-master-roadmap.md` (needs `norun`).

---

### 5. Antigravity Wave 2 — Closing All Remaining Gates & Claude Follow-Ups (2026-12-26)

- **Closed every item noted in Section 4 ("Seen, not touched") plus TypeScript `typecheck`**:
  1. **Unicode & Extended v2 Symbol Extraction (`src/lang/tools/symbols.ts`)**: Upgraded `extractSymbols()` from ASCII `[A-Za-z_]\w*` to Unicode `[\p{L}_][\p{L}\p{N}_]*` and added recognition for Extended v2 declarations (`record`, `choice`, `trait`, `service`, `layer`, and generic `to name of T with …`), turning `test:lsp` Cyrillic go-to-definition green (`18/18`).
  2. **Re-embedded `!#ai` Translator (`public/sdev-interpreter.py`)**: Ran `node scripts/embed-ai-dialect.mjs` after the FFI parity builtins addition so `test:python-parity` passes (`20/20`).
  3. **Docs Cell Gate (`docs/09-project/language-audit-and-master-roadmap.md`)**: Marked the illustrative future `enum Shape` roadmap snippet `sdev norun` so `test:docs-cells` passes (`0 newly broken`).
  4. **TypeScript `typecheck` Fix (`src/lang/runtime/executor.ts`)**: Aligned `lastAgentRun` in `executeCortex()` with `UnderstandResult` / `AgentNote` (`from`/`to`/`why`/`source`, `cached`, `learned`, `unresolved`) and `compiled.harmonizedSource` from `compileCortexFlexible()`, bringing `npm run typecheck` to `0` errors across both `tsconfig.app.json` and `tsconfig.cli.json`.
- **Rebuilt**: `public/sdev-interpreter.py`, `bin/sdev.mjs`, `extension/interpreter/sdev-cli.mjs`.
- **All 12 Gates Verified Green**: `typecheck` (`0` errors), `test:lsp` (`18/18`), `test:python-parity` (`20/20`), `test:docs-cells` (`ok`), `test-wasm-runtime.mjs` (all cases incl. `attempt-exit-*`, bounds safety & UTF-8 case folding), `test-extended.mjs` (`259/259`), `test:toolchain` (`3/3`), `test:fixed-point` (`89/89`), `test:permissions` (`42/42`), `test-native-pe.ts` (`12/12`), `test:ml` (`20/20`), and `test:oce-parity` (`9/9`).

---

### 6. Antigravity Wave 3 — Phase-1 $O(1)$ Hash Tomes, Multi-Statement v1/v2 WASI 0.2 Compiler & Prism v2 WebGPU Stdlib (2026-12-26)

1. **$O(1)$ Open-Addressed FNV-1a Hash Tomes in Seed VM & Zero-Host C VM (Phase 1)**
   - **Files Modified**:
     - [`src/lang-bridge/seed/seed.wat`](../../src/lang-bridge/seed/seed.wat)
     - [`src/lang-bridge/native/sdev-vm.c`](../../src/lang-bridge/native/sdev-vm.c)
     - [`scripts/test-wasm-runtime.mjs`](../../scripts/test-wasm-runtime.mjs)
   - **Rebuilt Artifacts**:
     - `public/wasm/sdev-seed.wasm` (`9,182 bytes` via `node scripts/build-seed-wasm.mjs`)
     - `bin/sdev-seed.wasm`, `bin/sdev.mjs`, `extension/interpreter/sdev-cli.mjs` (via `node scripts/build-cli.mjs`)
   - **Binary Layout Invariant (Important for VM / Native Contributors)**:
     - Upgraded Tome headers from 16 bytes (`[MAGIC | count | cap | entriesPtr]`) to **24 bytes**:
       `[0: TOME_MAGIC | 4: count | 8: cap | 12: entriesPtr | 16: bucketsPtr | 20: bmask]`.
     - `entriesPtr` at offset `12` still points to the dense `0..count-1` `(keyPtr, val)` array in exact insertion order, so `TKEYS` (`0x8E`), `TVALS` (`0x8F`), and `LEN` (`0x83`) remain 100% unchanged and deterministic.
     - `bucketsPtr` holds power-of-two open-addressed 1-based entry slots (`entry_idx + 1`, `0` = empty) hashed with 32-bit FNV-1a (`$strhash` / `vm_strhash`) at $\le 50\%$ load factor, turning `TGET` (`0x8C`), `THAS` (`0x8D`), and `TSET` (`0x8B`) from $O(N)$ linear scans into **$O(1)$ hash lookups** while rehashing seamlessly on growth.

2. **Multi-Statement v1 & `#!sdev v2` WASI 0.2 WebAssembly Compiler (Phase 3)**
   - **Files Modified**:
     - [`src/lang/runtime/wasi-component.ts`](../../src/lang/runtime/wasi-component.ts)
     - [`scripts/test-expansion-features.ts`](../../scripts/test-expansion-features.ts)
   - **What Changed**:
     - Upgraded `extractWasiExports` to parse **both** `#!sdev v2` Prism / Extended v2 (`parseWithKinds`) and `v1` Classic / syntax-free `sdev`, lowering both into a unified `WasiIr` representation with usage-driven parameter/return type inference (replacing the old `p.includes('name')` heuristic).
     - Upgraded `emitWasiComponentWasm` from single-expression `ReturnStatement` `f64` codegen into a full structured WASM bytecode compiler supporting mutable local declarations, `if`/`else`, ternary expressions, `while` and `for`/`range` loops (with `continue`-safe step blocks and `break`), early `return`, inter-function calls and recursion (`fib(10) === 55`), hardware `f64` math intrinsics (`abs`/`sqrt`/`ceil`/`floor`/`round`/`min`/`max`/`clamp`), an exported `cabi_realloc` aligned bump allocator in linear memory, WASM Data Sections (`0x0b`), and Canonical ABI `[ptr, len]` UTF-8 string concatenation (`writeWasiString` / `readWasiString`).

3. **Valid `#!sdev v2` WebGPU Stdlib & Dual-Runtime Host Builtins (Phase 3)**
   - **Files Modified**:
     - [`lang/stdlib/webgpu.sdev`](../../lang/stdlib/webgpu.sdev)
     - [`src/lang-bridge/wasm-runtime.ts`](../../src/lang-bridge/wasm-runtime.ts)
     - [`src/lang/builtins/host.ts`](../../src/lang/builtins/host.ts)
     - [`public/sdev-interpreter.py`](../../public/sdev-interpreter.py) (re-embedded via `node scripts/embed-ai-dialect.mjs`)
     - [`src/lang/registry/api-registry.ts`](../../src/lang/registry/api-registry.ts)
     - [`scripts/test-wasm-runtime.mjs`](../../scripts/test-wasm-runtime.mjs)
     - [`scripts/test-python-parity.ts`](../../scripts/test-python-parity.ts)
   - **What Changed**:
     - Rewrote `lang/stdlib/webgpu.sdev` from invalid hybrid Lua/Ruby pseudocode (`let`/`be`/`then`/`do`/`;`) into 100% valid `#!sdev v2` Prism syntax (`wgpu_is_available`/`is_available`, `wgpu_init`/`gpu_init`/`init`, `wgpu_device_info`/`device_info`, `wgpu_upload`/`upload`, `wgpu_download`/`download`, `wgpu_free`/`free`, `wgpu_matmul`/`gpu_matmul`/`matmul`, `wgpu_add`/`gpu_add`/`add`, `wgpu_relu`/`gpu_relu`/`relu`, `wgpu_kernel`/`kernel`, `wgpu_run`/`run`, `wgpu_heartbeat`/`heartbeat`, `wgpu_tensor`, `wgpu_at`) compiling and running on the self-hosted Seed VM via virtual `sdev:wgpu:*` channels in `wasm-runtime.ts`.
     - Added full dual-runtime JS (`host.ts` with `Float64Array` kernels) and Python (`public/sdev-interpreter.py`) parity for all `wgpu_*`, `gpu_*`, and `__wgpu_*` builtins, and promoted the `'webgpu'` module entries in `api-registry.ts` from `'partial'` to `'implemented'`.

### 7. Claude — Threads, Channels & Shared Values in Extended v2 (2026-12-26)

- **What**: `together [limit n]`, `start`, `channel of T [limit n]`, `shared(value)`, `map_together`, `cores()`; `race` / `all` / `within` now run on the same tasks. The checker refuses lost changes and data that tasks would share by accident.
- **How**: one new built-in `_task(what, value)` = seed opcode `TASK` (`0xC6`). Scheduling, channels and task time are sdev code in `lang/stdlib/v2/extended.sdev`. Linux x86-64 programs use one system thread per task; the VMs and arm64 take turns. Details: `docs/06-compiler-and-internals/compiler-and-vm-internals.md`.
- **Rule for `runtime.s`**: whatever a helper keeps between calls (heap area, handlers, random state) lives in the `%fs` block of the running task, not in `.data`.
- **Fix in wave 3's hash tomes**: `$tfind` / `$tset` (and `vm_tfind` / `vm_tset`) searched forever when a field was read or written on something that is no tome, which also made `test:docs-cells` hang on `v2-prism-guide.md`. Both now check `is_tome` first; regression case in `test-wasm-runtime.mjs`. A `test-docs-cells` process started before this fix will never finish.
- **Fix in `build-cli.mjs`**: it now also ships `bin/runtime-arm64.s`, which had gone stale.
- **Files**: `src/lang-bridge/seed/seed.wat`, `src/lang-bridge/native/{sdev-vm.c,runtime.s,runtime-arm64.c,runtime-arm64.s,codegen-x64.mjs}`, `src/lang-bridge/oracle/compile.mjs`, `lang/compiler/codegen.sdev`, `lang/stdlib/v2/extended.sdev`, `src/lang-bridge/extended/*`, `src/lang/diagnostics/extended-messages.ts`, editor highlighting and checks, `scripts/extended/{channels,threads,crowd}.sdev` (new), `scripts/extended/errors.mjs`, docs.
- **Rebuilt**: `sdev-seed.wasm` (both), driver artifact, embedded extended runtime, `bin/sdev.mjs`, `bin/runtime.s`, `bin/runtime-arm64.s`, extension copy, ultimate reference.
- **Open**: `runtime-arm64.s` was extended by hand next to `runtime-arm64.c` (no arm64 gcc here): run `node scripts/build-runtime-arm64.mjs --check` where there is one. `scripts/docs-cells-baseline.json` lists some cells that run now (`--update` removes them).

### 8. Claude — HTTP & WebSockets for Extended v2 (2026-12-26)

- **What**: `lang/stdlib/v2/http.sdev` (server, routes, client, events, `Http.pretend` for tests) and `lang/stdlib/v2/websocket.sdev`. Guide: `docs/02-language/http-and-websockets.md`. HTTP/1.1; `https` under `sdev run` and in a page.
- **How**: sockets, waiting and DNS are sdev code (`_fx_net_*` in `extended.sdev`). Native: `_task(9, 0)` names the processor and `_task(10, list)` makes a system call. Virtual machines: `read_file("sdev:net:…")`, answered by `src/lang-bridge/net-host.mjs` (Node worker, or the browser's own requests) and `net_request` in `sdev-vm.c`.
- **`runWasm`** has new options `net`, `onLine`, `onWait`: `sdev run` prints lines while a v2 program runs. `http_get` now works in v2 under `sdev run` and in a page.
- **Permissions**: `use` of the two libraries and `_fx_net_*` need `net`; the host refuses `sdev:net:` without it.
- **Fixes on the way**: a text kept in a program-wide name joined to nothing inside extended functions (`lower.mjs`); function names as values; layers can call a function they were given; `sdev check` / `sdev test` know the type of program-wide values that call something; canonical code with two `make` in one call inside a loop was taken for extended (`hasForElse`); the block view kept the rest of a file as text after `end)` (`blocks.ts`); a record field called `method` was rewritten (`sense.ts`); native `join` copied everything once per piece (`runtime.s`, `runtime-arm64.c/.s`); the seed VM started again at address 0 after 4 GiB (`seed.wat`).
- **Known, not fixed**: ordinary v2 has the first of these too: `set a to "x"` at the top and `a + a` inside a function adds numbers, in both compilers.
- **Rebuilt**: `sdev-seed.wasm` (both), embedded extended runtime, `bin/sdev.mjs`, `bin/runtime.s`, `bin/runtime-arm64.s`, extension copy, ultimate reference.
- **Open**: networking on arm64 hardware is untested (its waiting code was run on x86-64); `runtime-arm64.s` was again extended by hand. Memory: 7 to 17 KB per request are never given back until the VM has a garbage collector. HTTP/2 is missing (native TLS: section 11).

### 9. Claude — `build-cli.mjs` Keeps the Extension Runtimes in Step (2026-12-26)

- **What**: `node scripts/build-cli.mjs` now copies `sdev-seed.wasm`, `runtime.s`, `runtime-arm64.s` and `public/sdev-interpreter.py` to `extension/interpreter/` with the CLI. Before, only `release.mjs` did, so between releases the extension ran today's CLI on a seed from 20 December and `together` programs printed nothing.
- **Guard**: `scripts/test-cortex-integration.ts` compares all four with their sources. After changing `public/sdev-interpreter.py`, run `node scripts/build-cli.mjs`.

### 10. Claude — Functions Know the Kind of Program-Wide Names (2026-12-26)

- **Bug** (the "known, not fixed" of section 8): in canonical v2, `set c to "abc"` at the top and `c + f`, `c is d`, `say c` or `length(c + f)` in a function worked on numbers. Decimals too. In closures made at the top level the two compilers gave different bytecode.
- **Rule now, in both compilers**: a function sees a program-wide name as text (or float) when every top-level assignment (`set`, `for each`, `rescue`) gives it that kind. Any other name stays untyped there, as before. A closure made at the top level starts from what the top level knows at that point. An assignment that depends on the name itself (`set log to add("x")`, where `add` returns `log + …`) counts as text unless something contradicts it.
- **Where**: `kindOfName` / `inferName` and the inference loop in `src/lang-bridge/oracle/compile.mjs`; `global_kind_at`, `note_global_kind` and `settle_types` in `lang/compiler/codegen.sdev`. Change both together. A function's text return is now settled per pass like the float one, so whoever drives `codegen.sdev` must repeat the collect pass while `inf_changed` is set, as `driver.sdev` and the two in-process suites do.
- **Also aligned**: the reference compiler now knows, as the self-hosted one did, that putting text into a tome makes later reads text when it works out return kinds.
- **Native x86-64** was right for the plain case; fixed there: top-level `for each` and `rescue` names read in functions, and a crash when a parameter shared its name with a program-wide text.
- **Tests**: `scripts/global-kind-cases.mjs` (new), run by `test-wasm-runtime.mjs` (both compilers, output and identical bytecode) and `native-cases.mjs`; cases in `test-shim-fixed-point.sdev` and `test-self-codegen.sdev`. No existing program in the repository changed its bytecode.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy.
- **Open** (items of program-wide lists and tomes: done, section 13): native code crashes when a function treats a name that held a number first and a text later as a number. A function that reads a program-wide text before it is first set gets a meaningless text instead of `0` (native code crashes there, as before).

### 11. Claude — Native `https` and `wss` (2026-12-26)

- **What**: native Linux programs open `https://` and `wss://` addresses. `lang/stdlib/v2/tls.sdev` is a TLS 1.3 / 1.2 client in sdev: AES-GCM, ChaCha20-Poly1305, SHA-2, X25519, P-256, P-384, RSA, chains of certificates (names, dates, purposes, constraints) against the system's list or `SSL_CERT_FILE`. Guide: `docs/02-language/http-and-websockets.md`; how it is put together: `compiler-and-vm-internals.md`.
- **Native only**: `withTls` in `codegen-x64.mjs` swaps the four `_fx_tls_*` stubs of `extended.sdev` for it. New native builtins `_and _or _xor _shl _shr`; functions called `_tls_…` get quicker code. `arm64.mjs` and `codegen_arm64.sdev` learned the same instructions.
- **Rule for `tls.sdev`**: no branch and no index may depend on a secret. Number literals are 32 bits.
- **Tests**: `npm run test:tls` (WSL): over 600 values and 400 damaged certificates compared with OpenSSL, 37 server set-ups, a server that cheats in 52 ways and behaves oddly in 7. `scripts/tls/certificates.json` holds keys made for tests only.
- **Fixed on the way**: native programs and `sdev-vm` held small messages back for up to 40 ms (`TCP_NODELAY` now); masking a WebSocket message took about 150 bytes of memory per byte.
- **Rebuilt**: embedded runtime, `tls.mjs`, `bin/sdev.mjs`, extension copy, ultimate reference.
- **Open**: no revocation checks, resumed sessions, https servers, Ed25519 or P-521 certificates; not reviewed by anyone outside; on arm64 only the ciphers and signatures ran, in an emulator. In v2, reading a field of a value that has none (`why.why` after `rescue HttpError why`) passes `sdev check` and crashes.

### 12. Claude — `test:examples` Knows Cortex (2026-12-26)

- **Bug**: `npm run test:examples` stopped at the starter file `cortex-audit.sdev` with `Unexpected character: '?'`: the test had no branch for Cortex and gave the program to the v1 lexer.
- **Now**: `verifyExample` in `scripts/test-examples.ts` recognises Cortex with `hasCortexShebang`, as the IDE and CLI do, compiles it with `compileCortexSelf` and runs the result on the seed VM. It has no mixed-version fallback on purpose: a bundled example must be plain Cortex.
- **Result**: all 80 examples pass. No example needed a change, and nothing was rebuilt.

### 13. Claude — Functions Know the Items of Program-Wide Lists and Tomes (2026-12-26)

- **Bug** (left open in section 10): with `set words to split("a b", " ")` at the top, `words[0] + words[1]` in a function added two addresses. Same for tomes of texts and for decimals. A list literal of texts (`["a", "b"]`) printed numbers even at the top level.
- **Rule now, in both compilers**: a function sees the items of a program-wide list or tome as text (or float) when every assignment to the name gives one of that shape, everything put into it anywhere has that one kind, and it cannot be changed under another name. Otherwise items stay untyped in functions, as before. "Under another name" means: kept in a second name, returned, captured, put into another value, or handed to a function that changes that parameter. Reading items, `for each`, built-ins and functions that only read the parameter are harmless.
- **Where**: `namesChangedElsewhere` in `src/lang-bridge/v2-types.mjs` (used by the reference compiler and native), `kindSeen` / `inferItems` / `programWideKind` in `oracle/compile.mjs`; `note_escape`, `note_arg`, `note_item`, `kind_seen` in `lang/compiler/codegen.sdev`. Change them together. `gk_seen` is a sum of bits now, explained at its declaration.
- **Also changed**: comparing a text with a whole-number literal compares numbers, so `if t["gone"] is 0` keeps finding missing entries.
- **Native x86-64**: items of program-wide tomes read by a changing key or through `values(t)` were addresses; now they are texts or decimals under the same rule.
- **Tests**: 10 new cases in `scripts/global-kind-cases.mjs`, more in `test-shim-fixed-point.sdev` and `test-self-codegen.sdev`. Of the 733 v2 programs in the repository, 4 test programs changed bytecode and print the same.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy.
- **Open**: items of lists and tomes that arrive as a parameter, and of text list literals in a local name, are still untyped on the VMs. Tomes that mix texts and numbers: section 17. Two kinds of broken program get different bytecode from the two compilers: some that walk over a name that is never set, and `rescue` without `attempt`. All of these are older than this change. `test:cortex-self` fails 3 checks on a Windows checkout with CRLF line endings.

### 14. Claude — No Field Reads or Writes on Values Without Fields (2026-12-26)

- **Bug** (open point of section 11): in extended v2, `why.why` after `rescue HttpError why`, or any field read on a text, number, truth or list, passed `sdev check` and then crashed on the seed VM and in native programs.
- **Now**: `line 11: `why` is already the text; use it as it is`, from `sdev check`, `sdev run` and the editor. Five languages, in `extended-messages.ts`.
- **Writes too**: `set n.a to 3` where `n` is a number did nothing on the seed VM; now `line 3: `n` is a number, so it has no fields to set`.
- **Items of written lists**: `[1, 2][0].a` is refused too, and so are items of a named list when nothing in the program can change that list (`staysAsMade`). A list that is changed, returned, kept in a second name or handed to something that may change it keeps items of unknown kind. Item types known only this way carry `made`.
- **Only when certain**: a type that was worked out can be wrong (`set best to 0`, then a tome later in the loop; `f() ?? 0`; `[0, 0]` filled later). Such types carry `guess` in `lower.mjs` (`unsure`, `either`, `amongGiven`, `afterBlock`) and never cause a refusal. `guess` does not change what is printed: the 242 lowerings of extended programs in the repository came out identical with and without it. When you add a rule that joins two types, use `either`.
- **Tests**: 21 cases in `scripts/extended/errors.mjs`; `scripts/extended/fields.sdev` holds the reads and writes that must keep working. `test:extended`, `test:extended-native`, `test:messages`, `typecheck` pass.
- **Rebuilt**: `bin/sdev.mjs`, extension copy.
- **Open**: items of an inner list (`[[1, 2]][0][0].a`) are not refused. In an extended program a tome put into a list of texts is printed as text, so reading it back fails, as before. Plain v2 programs without extended syntax are not checked. The Windows exit crash that failed one `test:messages` check is fixed in section 15.

### 15. Claude — A failing `sdev` command ends cleanly on Windows (2026-12-26)

- **Problem**: `sdev run` with an error printed the message, then `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)`, and exited with 127 instead of 1 (9 of 10 runs, Node 25.2.1).
- **Cause**: V8 optimises the seed VM's functions on background threads. `process.exit` in `die` closed Node's task handle while one was reporting back. It never happened with `--liftoff-only`, or when Node ended by itself.
- **Fix**: `die` (`cli/args.ts`) prints the message and throws `Exit`; `main().catch` in `cli/index.ts` calls `finish(code)`, which sets `process.exitCode` and lets Node end by itself. If something else keeps the process alive (a slow update check, a socket), it exits after half a second.
- **When you edit the CLI**: do not call `process.exit` after a program has run; use `die` or `finish`. A `catch` around code that can call `die` must rethrow `Exit` (see `cmdWatch` in `cli/commands/run.ts`).
- **Tests**: the failing program 20 of 20 with exit code 1 and only the error line; `test:messages` 5 of 5; `test:extended`, `typecheck` pass.
- **Rebuilt**: `bin/sdev.mjs`, extension copy. The build also contains the `src/` edits that were in the working tree at that moment.
- **Open**: the direct `process.exit` calls in `lsp`, `repl`, `cli/commands/cortex.ts` and the closed-pipe case are unchanged; those tried (`lsp`, `repl`, closed pipe, Cortex `check`, `lint`, `lower`) exited correctly 10 of 10 times. `sdev watch` still stops at the first program that fails, as it did before.

### 16. Claude — HTTP/2 for Extended v2 (2026-12-26)

- **What**: `lang/stdlib/v2/http.sdev` speaks HTTP/2 as client and server, without changes to programs. `https://` offers it (ALPN, in `net-host.mjs` and `tls.sdev`), `h2c://` asks for it without https, `serve` answers both versions at one door.
- **Where**: `lang/stdlib/v2/http2.sdev` (new; `scripts/embed-extended.mjs` embeds it with `extended.sdev`; not for `use`). Its header explains the connection and stream lists.
- **Fixed on the way** (`extended.sdev`, `_fx_net_wait`): with several tasks waiting for the network, the nearest deadline of all of them now counts, and a task that is told to stop is looked at at once. Before, both could take as long as the longest wait.
- **`substr` of a whole text gives back the same text** in `seed.wat`, `sdev-vm.c` and `runtime.s` (every text field of a record goes through it): the HTTP/2 test server needs 144 MB instead of 1.3 GB. A text used as a buffer for system calls must therefore be longer than what is read into it. **`runtime-arm64.c`/`.s` still copy** (no arm64 compiler here); only memory differs.
- **Tests**: `test:http2`, `test:http2-native`, `node scripts/test-http2.mjs --with <sdev-vm>` (556 checks each, with peers written by hand in `scripts/http2/raw.mjs`), `scripts/extended/http2.sdev`, HTTP/2 cases in `test:tls`.
- **Rebuilt**: `runtime.mjs`, `tls.mjs`, `sdev-seed.wasm`, `bin/`, extension copy.
- **Open**: a program that uses `http.sdev` takes about 3 s to compile: five collect passes of about 400 ms and 1 s for the last, spread evenly over all functions. No push, `Upgrade: h2c`, WebSocket over HTTP/2 or https for servers.

### 17. Claude — Numbers in Tomes That Also Hold Texts (2026-12-26)

- **Bug**: `set t to {name: "Ana", age: 5}` and `say t["age"]` stopped the program on the VMs (every item of such a tome was read as a text). Decimals too. Native code was right.
- **Rule now, in both compilers**: a key written out in the program (`t["age"]`) is read as a number, or as a decimal, when nothing else is ever put under that key in any tome of the program, and no text can land there through a key only known at run time. In doubt the item stays a text, as before.
- **Where**: `tomeItemKind`, `isNoText` and `_keyFacts` in `src/lang-bridge/oracle/compile.mjs`; `key_kind`, `note_put`, `is_no_text` and the `kk_` lists in `lang/compiler/codegen.sdev`. Change both together. Whoever drives `codegen.sdev` counts `kk_count[0]` in its limit of collect passes, as `driver.sdev` does.
- **Also fixed** (from sections 10 and 13): a provisional "this is text" could survive in a function that calls itself after it was withdrawn. The compilers now forget everything derived from a guess when they drop it (`start_over`).
- **Two guesses can flip each other for ever**: after 8 passes without a fresh start, contradicted keys are dropped anyway (`since` / `kk_since`). Names have no such rule yet; they stop at the limit of passes.
- **Tests**: 6 cases in `scripts/global-kind-cases.mjs`, 3 in `test-shim-fixed-point.sdev`. No program in the repository changed its bytecode. Compiling takes about 10% longer.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy.
- **Open** (`t[k]` with a changing `k` and `values(t)`: see section 19): in functions, texts and decimals of a program-wide mixed tome are still untyped. A closure inside a closure in a function that captures a program-wide name gets different bytecode from the two compilers (older).

### 18. Claude — The Self-Hosted Compiler Looks Names Up in Tomes (2026-12-26)

- **What**: `find_fn`, `find_global_kind`, `intern_name` and `intern_str` in `lang/compiler/codegen.sdev` ask a tome (`fn_index`, `gk_index`, `sym_index`, `pool_index`) instead of walking their list. A made-up program of 360 functions compiles in 0.56 s instead of 1.9 s, `driver.sdev` in 0.57 s instead of 0.85 s. The bytecode is the same.
- **Rule**: whoever adds to `fn_names`, `gk_names`, `sym_names` or `pool_keys` must fill the index too. Emptying or cutting those lists by their length needs nothing: `place_of` checks what the index says.
- **Also**: `desugar_kinds` now forgets what an earlier program in the same run put under its tome keys.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy.

### 19. Claude — Mixed Tomes Read by a Changing Key (2026-12-26)

- **Bug** (open point of section 17): with `{name: "Ana", age: 5}`, `say t[k]` in a loop and `for each v in values(t)` stopped at the first number on the VMs. Native code printed addresses for the texts.
- **Now**: such an item travels as a pair `[kind, value]`; the kind comes from the key, by the rule of section 17. `say`, `+`, `is`, `str`/`text` use the pair. A name holds pairs when one of its values is one and the kind of every other is known (`set total to 0`, then `total + t[k]`). Everything else gets the plain value, as before.
- **Where**: the functions for pairs are sdev source in `src/lang-bridge/mixed-items.mjs` and, word for word, `mixed_source` in `lang/compiler/codegen.sdev`: change both together. They are compiled in only when a program needs them. Whoever drives `codegen.sdev` calls `link_mixed` when `kk_link[0]` is 1 after the passes (see `driver.sdev`).
- **When you edit `codegen.sdev`**: `parse_expr` may leave a pair on the stack (`mix_now[0]` is 1). Use `parse_plain`, or call `plain()`, wherever the value itself is needed.
- **Native** takes what the bytecode compiler decided (`mixedMarks`) and gets the program with those calls written out (`spellOutMixed`).
- **Also**: a function's own names that only hold numbers are known not to be text, and `set t[k] to t[k] + 1` no longer counts as a text under an unknown key. Both keep more keys readable.
- **Tests**: 6 cases in `scripts/global-kind-cases.mjs` (both VM compilers and native), 2 in `test-shim-fixed-point.sdev`. No program in the repository changed its bytecode. Compiling takes about 2% longer; a program that needs pairs about 13 ms more. A tight loop that only reads such items runs about 5 times slower than one reading plain texts.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy. The build also contains the edits other sessions had in the tree.
- **Was worse than before, fixed in section 24**: a number read by a changing key and put into a list or tome, or given to `concat`/`upper`, printed memory as text more often than it had.
- **Open**, not handled before either: a key that holds several kinds somewhere in the program, a number put only under a changing key, and any tome that may get a text under one, are still read as text. What a function returns (`return t[k]`) and a parameter lose the kind. In functions, the texts of a program-wide mixed tome are still untyped.

### 20. Claude — gRPC, Protocol Buffers and `sdev proto` (2026-12-26)

- **What**: `sdev proto greeter.proto` makes Extended v2 code from `.proto` files: records and choices for the messages, a client and server for each service, with all four kinds of calls. Guide: `docs/02-language/grpc.md`.
- **Where**: `src/lang/tools/proto.ts` (parser and generator), `lang/stdlib/v2/protobuf.sdev` (numbers, texts and fields as bytes), `lang/stdlib/v2/grpc.sdev` (calls, statuses, trailers, deadlines). They fit together: change one, look at the others. `http2.sdev` hands out a request with `content-type: application/grpc…` before its body is whole (`_fx_h2_message`, `_fx_h2_send`, `_fx_h2_told`), and gives credit back only for what was read.
- **New opcode** `CLOSURE_FAR` (`0xC7`): function values whose body lies past 64 KiB. In `seed.wat`, `sdev-vm.c`, `oracle/compile.mjs` and `codegen.sdev`.
- **Standard-library functions that a program does not use are left out** (`withoutUnused` in `extended/index.mjs`; `expandWithLines` tells which names are the library's). Only Extended v2 programs, only files under `lang/stdlib/`.
- **`use "lang/stdlib/…"` works from any folder** in the CLI: it also looks next to the installed `sdev` (`cli/pipeline.ts`).
- **Fixed on the way**: `split(text, "")` gave the whole text natively instead of its letters, and native `split`/`replace` copied the rest for every piece; a decimal captured by a function value lost its kind and could crash; `for each c in text` with a variable went wrong; a variable called `from`, `start`, `take` … broke every library that uses those words (names now count per file, `parser.mjs`); a variable that gets another kind of record in each branch lost its type.
- **HTTP/2 goodbye**: a server that ends a connection because of a mistake now reads and drops what is still on its way for up to a second (`_fx_h2_leave`). Before, the system could reset the connection and the reason was lost.
- **`runtime-arm64.s`** was again changed by hand next to `runtime-arm64.c` (`split`, `replace`); 11 cases ran in an emulator.
- **Tests**: `test:grpc` (1149 checks), `test:grpc-native`, `node scripts/test-grpc.mjs --with <sdev-vm>`, `scripts/extended/names.sdev`, `split-more` in `native-cases.mjs`. `scripts/grpc/vectors.txt` comes from Google's protobuf (`make-vectors.py`).
- **Rebuilt**: `sdev-seed.wasm`, `driver-artifact.mjs`, `driver-embedded.h`, `runtime.mjs`, `bin/`, extension copy, ultimate reference.
- **Failing, not from this work**: `test:why`, `test:tdd-features` and `test:parser-literals` (they pass at the last commit). `src/studio/runner.ts` calls `understand` with `translateCortex: true`, and `src/lang/cortex/mixed.ts` then rewrites plain v1 programs and empties their texts. Also `test:cortex-self` (3 cases; `lang/cortex/compiler/*.sdev` have CRLF in a Windows checkout) and 3 `npm run lint` errors in committed files.
- **Open**: never met another gRPC library. No compression, headers before the first answer, reflection or https for servers. A gRPC program takes 3 to 4 s to compile on the VM.

---

### 21. Claude — Crypto library (2026-12-26)

- **What**: hashes, HMAC, key derivation, password hashing, encryption, X25519, Ed25519, random numbers, JSON Web Tokens and Merkle trees for v2 programs. Guide: `docs/02-language/crypto.md`.
- **Where**: `lang/stdlib/v2/crypt.sdev` does the work (plain v2, `_fx_cr_…`, embedded in `runtime.mjs`: after a change run `embed-extended.mjs`, then `build-cli.mjs`). `crypto.sdev`, `jwt.sdev` and `merkle.sdev` are what programs use. `src/lang-bridge/crypto-host.mjs` and `sdev-vm.c` answer `sdev:random:`, `sdev:time` and (Node only) `sdev:slow:`.
- **New opcode** `BITS` (`0xC8 <u8 what>`) for `_and _or _xor _shl _shr _rot _high _word _bytes`; `_low` emits nothing on the VM. In `seed.wat`, `sdev-vm.c`, `oracle/compile.mjs`, `codegen.sdev`, `codegen-x64.mjs`, `arm64.mjs` and `codegen_arm64.sdev`.
- **Rules**: no branch or index depends on a secret, except in Argon2id and scrypt. Random numbers never fall back to something weaker. A Windows `.exe` that needs them is refused (`NoRandom` in `scripts/sdev-native.mjs`), because it holds the output of build time.
- **Changed for all Extended v2 programs**: a name that nothing sets is now an error (`checkNames` in `extended/lower.mjs`, messages in five languages). Before, it read as 0. `x is Some(n)` with an unknown `n` points to `x is Some n`.
- **Fixed on the way**, in `codegen-x64.mjs`: a function's own list or text with the same name as a program-wide one of another kind was treated as that kind and could crash (`hideOwn`); library helpers no longer see kinds of the program's own names (`knownOutside`).
- **Tests**: `test:crypto` (1202 checks), `test:crypto-native`, `node scripts/test-crypto.mjs --with <sdev-vm>`, `scripts/extended/crypto.sdev`, cases in `test-wasm-runtime.mjs`, `native-cases.mjs` and `scripts/extended/errors.mjs`. `scripts/crypto/vectors.txt` comes from `make-vectors.mjs` (Node 24.7 or later, and Python).
- **Rebuilt**: `sdev-seed.wasm`, `driver-artifact.mjs`, `driver-embedded.h`, `runtime.mjs`, `bin/`, extension copy, ultimate reference.
- **Open**: nobody outside examined the code, and timing was not measured. No RSA, P-256, X.509, secp256k1 or BLS. Argon2id takes about 12 s in a web page (tried there: the known answers, random keys, tokens, all examples of the guide's first version that were whole programs). Not tried in the IDE itself. No random numbers in a Windows `.exe`, no crypto on bare metal.

---

### 22. Claude — A Function That Promises a Value Must Give One (2026-12-26)

- **Bug** (found in section 21): in extended v2, `to f with n: number returns text` that could end without `return` passed `sdev check`, printed something wrong on the VM and crashed with SIGSEGV natively.
- **Now**: `line 3: f returns text, but it can get past this block and end without a value — add a \`return\` after the \`end\` of the block, or \`throw\` when there is no answer`. The line is the place it gets past, not the head of the function. A bare `return` in such a function is refused too.
- **Where**: `reachesEnd` / `goesOn` / `mustReturn` in `src/lang-bridge/extended/lower.mjs`, called from `func` (functions, generics, traits, layers, kinds) and `closure` (function values whose type says what they return). Messages in `extended-messages.ts`, five languages. **When you add a statement that holds other statements, add it to `goesOn`**, or it counts as something that can be got past.
- **Rules**: `match` always has an arm that runs (`checkCover`); `while` with a condition that is always true ends only by its own `break`; `for each … else` runs one of the two; `attempt` without `rescue` passes over errors, so it never counts. Calling a function that always fails does not count. `returns anything` is a promise like any other. A return type that was only guessed for a function value (`guess`) is not.
- **Windows `.exe`** (`scripts/sdev-native.mjs --target windows`): a mistake the checker finds is now reported. Before, the builder wrote an `.exe` that printed the source text after each `say`.
- **Library, tests, `sdev proto` output, docs**: nothing in them broke the rule (316 extended programs lowered, with nothing left out).
- **Tests**: 17 cases in `scripts/extended/errors.mjs`, `scripts/extended/endings.sdev` (what must stay accepted; both VM compilers and native), one in `test-native-pe.ts`.
- **Rebuilt**: `bin/sdev.mjs`, extension copy, ultimate reference.
- **Open**: programs without extended syntax are not checked; they have no `returns`. For any other compile error the Windows `.exe` builder still falls back to copying the text after `say`.

---

### 23. Claude — An Uncaught `throw` in v2 Is an Error (2026-12-26)

- **Bug** (noticed in section 21): a v2 program that ended in a `throw` nothing rescued printed the message on stdout and exited with 0. A thrown number or decimal printed an empty line, a thrown tome crashed the host.
- **Now**: `sdev run`, `bin/sdevhost.mjs` and `sdev-vm` keep what was printed, write `error: bad` on stderr and exit with 1. The web page shows it as an error (tried in the IDE). A Windows `.exe` prints `uncaught: bad` and exits with 1, as Linux programs already did. What `rescue` gets is unchanged.
- **How**: with no handler the seed VM traps, so no host can take it for a normal end. A host that runs the seed VM catches that and calls `thrownText(exports, poolLength)` from `src/lang-bridge/seed-vm.mjs`; `thrown_text` in `sdev-vm.c` is its twin, change both together. The self-hosted compilers report their own errors with `throw`, so `compile-self.mjs` needs it too.
- **New opcode** `THROW_AS` (`0xC9 <u8 kind>`): `throw` of a value that is certainly not a text (1 whole number, 2 decimal, 3 list). In `seed.wat`, `sdev-vm.c`, `oracle/compile.mjs`, `codegen.sdev` (`emit_throw`) and `lang/native/codegen_x64.sdev`.
- **Messages**: a thrown list, tome, function or empty text has nothing to print, so it says `the program threw a list` and so on, in five languages.
- **Cortex**: a `main` that fails printed `error CODE: message` on stdout, and `sdev run` repeated it on stderr. Now it is on stderr only. `test:cortex-self` compares stdout and stderr together there.
- **Tests**: `npm run test:throw` (87 checks), `npm run test:throw-native` (52: `sdev-vm` built with gcc, native programs from both x86-64 backends).
- **Rebuilt**: `sdev-seed.wasm`, `driver-artifact.mjs`, `driver-embedded.h`, `bin/`, extension copy, ultimate reference. Not rebuilt: the committed `bin/sdev-vm` (from 20 December, so it still has the old behaviour).
- **Open**: a value the compiler cannot follow (`throw x` with a parameter `x`) is told apart by its place in memory, so a small whole number can be shown as one of the program's texts. Native programs still say `uncaught: …` on stdout, and an address for a thrown list or tome.
- **Failing, not from this work**: `test:inside` (2 examples of `docs/02-language/crypto.md`: its probes show values of records that do not derive `show`), and the 3 known cases of `test:cortex-self`.

---

### 24. Claude — Items of Mixed Tomes Put Into Lists and Tomes (2026-12-27)

- **Bug** (open point of section 19): `[t[k], t[k]]`, `{"a": t[k]}`, `set w[0] to t[k]`, `set u[k] to t[k]`, and `concat(t[k], …)`, `upper(t[k])` and the other built-ins that take texts, took a number or decimal for a text address.
- **Now**: they come out right in both VM compilers and in native code. Lists and tomes still hold plain values, so everything else can use them as before. When such an item goes in, its kind is noted aside (`_mix_notes`); a read that would take it for a text looks there first. A note counts only while the same value is still in that place.
- **Where**: `MIXED_NOTES_SRC` in `src/lang-bridge/mixed-items.mjs` and, word for word, `notes_source` in `lang/compiler/codegen.sdev`: change both together. Compiled in only when a program reads such an item back. Kinds: `listmix` (self-hosted 11), `listany` (13, has numbers too), `tomemix` (12). `TEXT_ARGS` / `text_arg` list the text arguments of the built-ins: add new ones to both.
- **Native**: where something is put in, the node stays as it was, so the native typing still sees what is in there, and `spelled` is what to run (`spellOutMixed`).
- **Inference**: where such items are put can depend on itself and went round in circles; after 4 rounds a mark stays (`lasting`).
- **Checked**: no program in the repository changed its bytecode, and no `.sdev` file its native assembly. Random programs with known answers, aimed at this and at the limits around it: on the VM 38 of 219 are right (8 before), none got worse, the rest run into the open points below. Of 130 that are right on the VM, native code gets 116 right (22 before), none got worse.
- **Also** (asked for by the compression work): `slice` in `codegen.sdev` and `lexer.sdev` uses `substr` instead of joining letter by letter, which cost n²/2 bytes of memory for a text literal or line of n bytes. The compiled output is the same for 923 sources.
- **Tests**: 12 cases in `scripts/global-kind-cases.mjs`, 4 in `test-shim-fixed-point.sdev`.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy. The build also contains the edits other sessions had in the tree.
- **Suites**: all compiler, VM, native, extended, crypto, HTTP/2 and gRPC suites pass. Failing as before: `test:inside` (section 23), `test:tdd-features` (section 20), `test:cortex-self` (3 known cases). `test:grpc` can fail two time limits when other suites run next to it. No ARM program was run.
- **Open**, as before this change: parameters lose the kind (`return t[k]` did too: section 29). A key that holds several written-out kinds anywhere in the program (`age: 5` here, `age: 2.25` there), or a text put under a changing key, makes its items count as texts. Lists that are a function's own, and program-wide mixed tomes read in a function, stay untyped. `set vs to values(t)` followed by `vs[1]`, and a number written out under a changing key (`set t[k] to 5`), are read as text.

---

### 25. Claude — Compression and archives (2026-12-27)

- **What**: gzip, zlib, Deflate, Zstandard (dictionaries, streaming), LZ4, Snappy and XZ both ways, Brotli reading, checksums, ZIP and tar, packed HTTP and gRPC for v2 programs. Guide: `docs/02-language/compression.md`.
- **Where**: `lang/stdlib/v2/pack.sdev` does the work (plain v2, `_fx_pk_…`, embedded in `runtime.mjs`: after a change run `embed-extended.mjs`, then `build-cli.mjs`); its head has the rules. `compress.sdev`, `brotli.sdev`, `zip.sdev`, `tar.sdev`, `http_compress.sdev` are what programs use; `grpc.sdev` calls `_fx_pk_…` directly. Helpers called from Extended v2 are listed in `BUILTIN_TYPES` (`extended/lower.mjs`). Brotli's dictionary comes from `scripts/build-brotli-words.mjs`.
- **New sub-operations of `BITS`**: 9 `_move`, 10 `_same` (section "Words" of `compiler-and-vm-internals.md`), in `seed.wat`, `sdev-vm.c`, `oracle/compile.mjs`, `codegen.sdev`, `codegen-x64.mjs`.
- **Files are bytes now**: `read_file` and `write_file` changed bytes that were no UTF-8 under `sdev run` and in web pages (`src/lang-bridge/file-bytes.mjs`, `wasm-runtime.ts`, `cli/env.ts`, `sdevhost.mjs`).
- **Fixed on the way**: `substr` of a whole text copied it on arm64 (`runtime-arm64.c`, and `runtime-arm64.s` by hand again: run `node scripts/build-runtime-arm64.mjs --check` where there is a compiler); a program's own function called like another word for `say` (`show`, `tell`) was rewritten (`src/lang/agent/sense.ts`).
- **Long text literals** (goes on from section 24): the scanner in `lang/compiler/driver.sdev` also built them letter by letter; it now takes everything up to the next quote or backslash at once. A program with a 47 KB text needed over 1 GB on `sdev-vm` and stopped, now 14 MB. Same output for 924 sources.
- **Tests**: `test:compress` (parts: unpack, pack, boxes, broken, web), `test:compress-native`, `--with <sdev-vm>`, `scripts/extended/compress.sdev`, cases in `test-wasm-runtime.mjs`, `native-cases.mjs`, `test-agent.ts` and `test-grpc.mjs`. `vectors.json` comes from `scripts/compress/make-vectors.py`. Native test programs get at most 2.5 GB: they never give memory back, and too many at once stopped WSL.
- **Open**: HTTP/2 connections freeze very rarely (30 s without an answer, then closed): `node scripts/test-grpc.mjs --only stress`, six at a time, shows it in about 2 of 6 runs, before this work as well. A program that uses everything here takes 7 s to compile under `sdev run` (one of them: about 1 s, Brotli 2.5 s). No Brotli packing, no XZ filters for programs, no ZIP64 writing.

---

### 26. Claude — Arithmetic that reports what does not fit (2026-12-27)

- **What**: `exact(…)` (fails with the new built-in `BadNumber`), `clamped(…)` and `wrapped(…)` in Extended v2, the same on every engine. Guide: "Numbers that do not fit" in `docs/02-language/records-tests-and-safety.md`.
- **Where**: `wholeSum`, `modular` and `numberCall` in `src/lang-bridge/extended/lower.mjs`; the `_fx_num_…` functions at the end of `lang/stdlib/v2/extended.sdev`; detection in `extended/index.mjs`. No new opcodes.
- **Fixed on the way**: `emit_i32` in `lang/compiler/codegen.sdev` wrote literals from 2147483648 up wrongly (`say 0xFFFFFFFF` gave 255 under `sdev run`; the reference compiler was right).
- **Tests**: `test:exact`, `test:exact-native`, `--with <sdev-vm>` (9906 answers compared with BigInt), `scripts/extended/exact.sdev`, 7 messages in `scripts/extended/errors.mjs`, literals in `test-wasm-runtime.mjs`.
- `test:http2` misses time limits when other suites run beside it; alone it passes.
- Older bugs found here are fixed in section 31.

---

### 27. Claude — Texts Lost in the Studio and in Mixed Cortex Programs (2026-12-27)

- **Bug**: in the Studio `speak("x")` printed an empty line and `speak("d = " + str(d))` printed `15`. Programs that mix Cortex with v1 or v2 lost their texts under `execute` and `sdev run` too.
- **Two causes**: `understand(…, { translateCortex: true })` translated every program, Cortex or not. And `harmonizeMixedCortex` built its new lines from `bareCodeLine`, which empties texts and is only meant for looking at a line.
- **Now**: only a program with Cortex in it is translated (`hasCortexSyntax`, in `runRules` of `src/lang/agent/index.ts`); any other goes to the ordinary rules, which keep working code as written. `translateCortex` still lets pure `#!sdev cortex` modules through.
- **Texts are set aside** (`src/lang/cortex/texts.ts`, new): both translations in `mixed.ts` swap each text and `/* */` comment for a mark first and put it back last, so a rule can no longer change words inside a text (`"todo: milk"`, `"div(4)"`, `"""` over several lines). New rules there need not care about texts.
- **`{name}` in a mixed program**: on a classic line (`forge`, `speak`, `yield`, `x be …`, a line ending in `::`) it stays as written, as in v1; on Cortex, v2 and `sdev:ai` lines it is the value.
- **Finding Cortex** looks at code only: Cortex shown in a text or `/* */` comment no longer makes a v1 program Cortex, and `# Title` inside a `"""` text no longer makes a pure module mixed.
- **Also** (`test:parser-literals`): `conjure f(x)` without `::`, closed by `;;`, was read as `to f with x` and its `;;` kept, which does not parse. `pairClosers` in `src/lang/agent/repair.ts` gives each block the closer that fits, only when the file parses with it and not without.
- **Also** (`src/lang/agent/memory.ts`): the understander could learn `speak` as somebody's own word (seen in a real `~/.sdev/store.json`). Every v1 program with it was then read again, and `f"q{n}"` became `f("q" + str(n))`, which stopped in the Studio. `speak` is no longer learned, and one that is already stored is ignored.
- **Cortex built-ins in the Studio** (added later the same day): `join` and `split` stopped with "Undefined variable", and in programs translated line by line `append`, `copy` and `resize` too. v1 has them under other names (`weave`, `shatter`, `clone`) or not at all. `V1_NAME` in `mixed.ts` lists what stands for what: a new Cortex built-in needs an entry there. v1 itself got no new built-in, so the Python interpreter is unchanged.
- **Own names win**: a program's own `join`, `weave`, `snatch` … keeps its meaning. Where the translation needs the built-in behind such a name, it binds it before the program starts (`forge cx__v1_weave be (weave)`; class `Helpers`). A method call such as `d.split()` is never taken for the built-in.
- **Constants** (later the same day): the understander did not know names made with `fixed` or `const`. When another line of the file needed a reading, `conjure f() :: yield limit ;;` became `yield "limit"`, and `const base = 10` became `set base to 10`, which can be changed. Both now count as declarations, in the shape the parser takes (`sense.ts`, `repair.ts`, `lang/agent/project.sdev`), and `forge a, b be [1, 2]` declares both names (it had become the text `"b be [1, 2]"`).
- **Order of constants**: a Cortex constant may use one declared further down. In the line-by-line translation that stopped with "Undefined variable"; `constantsInOrder` in `mixed.ts` moves such a constant below the ones it uses.
- **Tests**: section 8 of `test:cortex-integration` (Studio and `execute`, both translations), section 9 (every built-in against the VM, own names), seven in `test:agent`, more names in `test:engine`. Passing: `why`, `tdd-features`, `parser-literals`, `cortex`, `cortex-integration`, `agent`, `engine`, `messages`, `views`, `understander-docs`, `registry`, `expansion`, `typecheck`.
- **Rebuilt**: nothing. Another session built `bin/sdev.mjs` and the extension copy at 18:34; they contain this work except the two points on constants, so run `node scripts/build-cli.mjs`.
- **Failing, not from this work**: `test:inside` (the 2 examples of section 23). `scripts/test-cortex-fixes.ts` (no npm script): 1 failure, 4 before. It expects an enum to print as `Gold`, but `sdev run` prints `Tier.Gold` too, so the test is wrong, not the program. Two others looked for the word "Ada", which `cortex-tour.sdev` never had; they now compare with what the VM prints.
- **Open**, Studio against `sdev run` for Cortex: `to_int` and `to_num` of a text that is no number, and `div(1, 0)`, stop the Studio (the VM gives 0); `len` and `code_at` count letters, the VM bytes; a long decimal prints all its digits; `http.get`, `sys.err`, `sys.set_exit`, `sys.exec` and `sys.run` have no v1 form; imports find no files; a v1 word as a name (`same`) does not parse. `rand` in a program translated line by line is v1's own `rand`, and `print` of a truth value there prints `yep`.
- **Open**, v1: a line inside a `"""` text can be read as a statement (`speak` of it prints nothing).

---

### 29. Claude — Items of Mixed Tomes Returned by Functions (2026-12-27)

- **Bug** (open point of section 24): `return t[k]` and `return w[0]` lost the kind. The VM printed the texts right and numbers as rubbish, native code the other way round.
- **Now**: a function hands back pairs when one of its results is such an item and the kind of every other is known. The caller treats the call like any item of a mixed tome: `say`, `+`, `is`, names, lists and tomes, text arguments.
- **Not when it may be called through a value** (`ref f`, a method of a `kind`): such a call cannot know, so it gets the plain value, as before.
- **Where**: `returnKey` and `curPairs` in `oracle/compile.mjs`; `fr_box`, `fr_pair`, `note_return`, `is_call_of` and `box_when` in `codegen.sdev`. A call of the function itself says nothing about the kind (`is_call_of`).
- **Native**, fixed on the way: a text or decimal under a written-out key of the function's own tome (`return s["name"]`) came back as an address. `inferFnTypes` now knows it when all results agree, the function ends in `return`, and nothing else can change the tome.
- **Checked**: no program in the repository changed its bytecode, and none its native code through this. Of 47 random programs aimed at this, 31 are right on the VM (4 before); of 41 that are right there, native code gets all right (3 before). Nothing got worse.
- **Tests**: 12 cases in `scripts/global-kind-cases.mjs`, 4 in `test-shim-fixed-point.sdev`.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy, with what other sessions had in the tree.
- **Suites**: `test:inside` fails as in section 23, `test:cortex-self` has its 3 known cases. Next to other suites, `test:http2` and one timing check in `test:extended` ran into time limits; alone both pass. No ARM program was run.
- **Open**: (A text in one place and a number in another, all written out: section 34.) (Texts of a program-wide mixed tome read in a function: section 32.) Methods, and calls through `ref`, lose the kind.

---

### 30. Claude — Decimals in Native Programs: NaN and Printing (2026-12-27)

- **Bugs**: natively `nan is nan`, `nan < 1.5` and `1.5 < nan` said yes, `nan is not 1.5` and `nan >= 1.5` said no. `say` gave `-9223372036854775808.775808` for NaN, infinity and everything from 2^63 up, and `0.0` below 0.0000005.
- **Now**: all six comparisons answer as the VM does, and `say` prints exactly what `sdev run` prints for every decimal.
- **What users will notice**: ordinary decimals change too. Native programs print `3` instead of `3.0` and `0.3333333333333333` instead of `0.333333`; the same in texts (`"x = " + d`, `str(d)`) and in `uncaught: …`. `show` of Extended v2 and `str` of Cortex do their own printing and stay as they were.
- **Comparisons**: `FCMP` in `codegen-x64.mjs`, `FLOAT_COND` in `arm64.mjs` and `a64_float_conds` in `codegen_arm64.sdev` (change the last two together), opcodes 165 and 167 in `lang/native/codegen_x64.sdev`.
- **Printing**: `sdev_str_float` in `runtime-arm64.c`, which has the explanations, and by hand in `runtime.s` and `runtime-arm64.s`. Exact arithmetic on whole numbers of up to 18 words; about 5 microseconds for a double of random size, less for everyday ones.
- **Tests**: `scripts/decimal-cases.mjs` (9 cases, about 3400 printed decimals from 5e-324 to 1.8e308) runs in `test:native` and, with both compilers, in `test:wasm-runtime`. `nativeOut` in `global-kind-cases.mjs` is gone, as native code no longer spells decimals differently. `exp-log` and `float-math` round to whole millionths, because the last digits of `sin`, `exp`, `log` … differ between x86-64 and ARM64. Besides, 2.4 million doubles on x86-64 and 1 million on ARM64 gave the same text as JavaScript.
- **ARM64**: there is no compiler and no `qemu-aarch64` here, so `test:native-arm64` and `build-runtime-arm64.mjs --check` were not run: do that where there is a compiler. Instead the programs ran on `qemu-system-aarch64` with a small kernel of my own (not in the repository): 162 of 170 cases pass; the other 8 need files, arguments, the environment, input or sleeping, which it does not have. Nothing ran on a real ARM64 Linux.
- **Rebuilt**: `bin/`, extension copy, ultimate reference (with the edits other sessions had in the tree).
- **Suites**: `test:native`, `test-native-arm64-sdev.mjs`, extended, gRPC, HTTP/2, crypto, compress, exact and throw natively, `test:wasm-runtime`, `test:toolchain`, `test:cortex-integration`, `test:docs-cells`, typecheck.
- **Open**, all older. On the VM (`-1.5` and `str(d)`: see sections 31 and 33): `nan <= x` and `nan >= x` say yes, where IEEE 754 says no; `num("0.09077")` gives 0.09077000000000003 (native is right), and the self-hosted compiler reads some long literals a little off (`9007199254740991.0`). Natively: `ffloor`, `fceil` and `fround` go wrong from 2^63 up, and `fround(2.5)` is 3 (2 on the VM). Some Cortex programs print addresses for texts natively (`lang/cortex/examples/records.sdev`).

---

### 31. Claude — `int` of Numbers, a Minus Before Decimals, Dividing by 0 (2026-12-27)

- **`int(2.9)` gave 33 on the VM**, `int(7)` anything, and `num(5)` 0: both took every value for the place of a text. Now a decimal is cut off (`F2I`) and a number stays as it is (`num`: `I2F`), where `isNoText` / `is_no_text` says that it is no text. An untyped parameter or list item is still read as a text. Extended v2 decides by the types (`call` in `lower.mjs`).
- **`say -2.9` gave -1048584 on the VM** in plain v2. The 0 that a minus pushes comes before the kind of the operand is known, so a decimal becomes `PUSH 0, x, FNEG, ADD`: adding 0 to it changes nothing. Whole numbers keep `PUSH 0, x, SUB`.
- **Native `a / 0` and `a % 0`** give 0 as on the VM; before, the processor stopped the program (on arm64 `sdev_div_zero` did, which nothing reaches any more). Dividing the smallest 64-bit number by -1 no longer stops it either. A written divisor other than 0 and -1 keeps the short code. `emitDivide` in `codegen-x64.mjs`, `x64_divide` in `codegen_x64.sdev`.
- **Native `-2147483648`** came out positive, because a literal is cut to 32 bits before the minus.
- **Native items of a list written out on the spot** (`["a", "b"][1]`, `split(…)[1]`) were taken for numbers.
- **Tests**: `scripts/whole-number-cases.mjs`, shared by `test-wasm-runtime.mjs`, `test-native.mjs` and `test-native-arm64-sdev.mjs`; run by hand on `sdev-vm` and as ARM64 programs in an emulator.
- **Final checks of sections 26 to 33 together** (2026-12-27, after a full rebuild that changed no file): 65 `npm` suites, the native ones, `sdev-vm` and ten programs as ARM64 in an emulator. Only `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 known cases) fail. The rule for items of written-out lists first trusted `typeOf` for names and calls, which crashed programs with HTTP and archives; now only written texts and decimals count.
- **Open**: natively `int(" 5")` and `int("5 apples")` give 0, on the VM 5.

---

### 32. Claude — Mixed Tomes Set Outside and Read in Functions (2026-12-27)

- **Bug** (open point of sections 17, 19 and 29): with `set t to {"name": "Ana", "age": 5, "h": 1.5}` at the top level, a function saw every item of `t` as a number. Texts and decimals printed as an address, and `t["h"] * 2.0` was refused.
- **Now**: `t["name"]`, `t[k]` and `for each v in values(t)` in a function give the right kind, also when returned, copied, joined or put into a name.
- **How**: a program-wide tome that holds texts and other items is of kind `tomeany` (self-hosted 14) in functions. What goes under each key is kept per tome (`facts.tomeKeys`; `it_…` in `codegen.sdev`), not for the whole program as for the top level.
- **In doubt nothing changes**: the tome may be changed under another name; a key holds several kinds or a value nobody can vouch for; a text or number is put under a changing key. Then the items stay untyped, as before.
- **`softKind`** (`is_soft`): `return t["name"]` or `set y to t["name"]` next to other values. All of one kind: that kind. Several known kinds: pairs. One unknown: untyped, as before. Running off the end of a function counts as handing back a number.
- **Added functions**: `_mix_known_NAME`, `_mix_inside_NAME` and `_mix_all_NAME` per tome (`mixedInsideSource`, word for word `inside_source`): change both together.
- **Native**: `_mix_as_text` in `MIXED_KINDS` tells the typing what the item is. A value nobody knows that is compared with or added to a pair counts as a number when it is below 4 MB (`_mix_pair`, changed in `spellOutMixed`); before, `if q is v` with a number `v` could crash.
- **Checked**: no program in the repository changed its bytecode or native code through this. Of 174 random programs aimed at this, 69 are right on the VM (10 before), the rest run into the open points here and in section 29; of 66 that are right there, native code gets 65 right (12 before). None got worse.
- **Tests**: 21 cases in `scripts/global-kind-cases.mjs`, 7 in `test-shim-fixed-point.sdev`. `noProbes` marks a case that `test:inside` leaves alone.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy, with what other sessions had in the tree.
- **Suites**: all compiler, VM, native, extended, crypto, HTTP/2 and gRPC suites pass. `test:inside` fails as in section 23, `test:cortex-self` has its 3 known cases. `test:http2` still runs into time limits next to other suites. No ARM program was run.
- **Cost**: `t[k]` read so makes a pair, which is never given back; a written-out key costs nothing extra.
- **Open**: lists set outside with written-out items of several kinds (`["q", 5]`) are still untyped in functions, and so are lists that are a function's own. A tome handed to a function as a parameter is untyped there.

---

### 33. Claude — Decimals as Texts on the VM (2026-12-27)

- **Bug**: `str(2.5)` gave an address and `"d = " + 2.5` an empty text under `sdev run`; so did decimals as text arguments (`upper`, `concat`, `split` …) and `2.5 is "2.5"`.
- **Now**: a decimal becomes the text that `say` prints, in both compilers. Native code already did so for `str`, `+`, `concat` and `is`; the other text arguments crashed there and are right now as well.
- **New opcode** `F2S` (`0xAF <u8 depth>`): the decimal on top (0) or the one below it (1) becomes its text. The digits are worked out in the VM, exactly: `$f2s` in `seed.wat`, `float_text` in `sdev-vm.c`; `sdev_str_float` in the native runtimes is the same. Change them together. No host import was added.
- **Where**: `decimalsToText` in `oracle/compile.mjs`, `decimals_to_text` in `codegen.sdev`, opcode 175 in `lang/native/codegen_x64.sdev`. `TEXT_ARGS` is exported and `codegen-x64.mjs` uses it; `text_arg` in `codegen.sdev` is its twin.
- **`_mix_dec`** (items of mixed tomes) is only `str(fneg(fneg(x)))` now, so they show all digits, not six.
- **`sdev-vm`** prints decimals as `sdev run` does, not with 15 digits. The committed `bin/sdev-vm` was not rebuilt.
- **Tests**: `decimal-in-text` and `decimal-in-text-all-sizes` in `scripts/decimal-cases.mjs`; the 17 mixed cases of `test-shim-fixed-point.sdev` have new fingerprints, as `_mix_dec` is shorter. 1.5 million doubles gave JavaScript's text on the seed VM and 1 million in `sdev-vm.c` (with sanitizers).
- **Rebuilt**: `sdev-seed.wasm`, `driver-artifact.mjs`, `driver-embedded.h`, `bin/`, extension copy, ultimate reference.
- **Suites**: all compiler, VM, native, extended, exact, throw, gRPC, crypto, compression, Cortex and docs suites pass; `sdev-vm` and its own native generator pass the decimal cases by hand, ARM64 programs 191 of 199 in the emulator of section 30 (the other 8 need files or input). Failing as before: `test:inside` (2 examples of `crypto.md`), `test:cortex-self` (3 known cases).
- **Open**: a decimal the compiler does not know to be one (a parameter that gets decimals in one call and something else in another) is still taken for a whole number. (A whole number joined to a text without `str`: fixed in section 35.) `show` of Extended v2 and `str` of Cortex keep their own way of printing (`2.0`, six digits).

---

### 34. Claude — Functions That Return a Text or a Number (2026-12-27)

- **Bug** (open point of section 29): a function with `return "none"` in one place and `return 3` in another counted as one that returns texts. Printing, adding or joining the 3 gave rubbish or stopped the program on the VM, and crashed native programs.
- **Now**: when some results are texts, others are not, and the kind of each is known, the function hands back kind and value together (the pairs of section 29). `say`, `+`, `is`, names, lists, tomes and text arguments then get it right. `return nothing`, a bare `return` and running off the end count as the number 0.
- **In doubt nothing changes**: a result of unknown kind (what `split` gives; a parameter, but see section 36), `ref f`, methods.
- **`handsBackSeveral`** (`hands_back_several`, `find_several`) decides only once everything else has settled: `f(x) + f(y)` looks like a number until the kind of `f` is known.
- **Also new**: a function that hands back nothing but numbers counts as a number where it is called (`fr_num`). `endsAlways` (`ends`, set by `parse_block`) knows that `if … return … else … return … end` never runs off the end. The table in `_mix_kind` leaves out keys that nobody reads, as their kinds are not checked.
- **Extended v2**: `func` in `extended/lower.mjs` ends a function that `returns text` with `return ""` where the translation leaves the end open. It is never reached (`mustReturn`), but without it library functions would carry kinds for nothing.
- **Native**: comes with the pairs. Fixed on the way: `return 3` in a function of decimals gave the bits of the whole number.
- **Checked**: of the repository's programs only `http_compress.sdev` (`unpack_as_`) and the one that uses it changed on the VM, besides the `return ""` above; no plain program changed natively. Of 125 random programs aimed at this, 62 are right on the VM (0 before), the rest run into the open points here; of 120 that are right there, native code gets 111 right (21 before). None got worse.
- **Tests**: 27 cases in `scripts/global-kind-cases.mjs`, 6 in `test-shim-fixed-point.sdev` (case 115 has a new fingerprint: it needs no pairs any more).
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, extension copy.
- **Suites**: all pass but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases). No ARM program was run.
- **Cost**: such a function makes a pair for each result, and that memory is never given back.
- **Open**, all older: a decimal in one place and a whole number that is worked out in another, without a text (`return 2.5` … `return n * 2`), prints the decimal as an address on the VM (`math_mean([])` too). Arithmetic other than `+` takes such a result for a whole number. (The first text of a program counting as false on the VM: section 37.) (Comparing a text with a number natively: section 38.)

---

### 35. Claude — Joining Whole Numbers to Texts Without `str` (2026-12-27)

- **Bug** (open point of section 33): `"n = " + 7` took the 7 for the place of a text on the VM and joined blanks or rubbish. Now the number is written, also for the text arguments of built-ins (`concat("n = ", n)`), but not for `int` and `num`. Native code already did so.
- **When**: only where the value is certainly a number. Names, parameters, function results and the items of program-wide lists and tomes count when nothing else is ever put there (`isSureNumber`, `facts.numbers`; `sure_number`, `nm_ok`). A sum counts when both sides do. In doubt it is a text, as before.
- **How**: nothing else depends on it, so it settles last, starting from "all are numbers". The reference compiler goes in rounds. The self-hosted one notes in a single extra pass what depends on what (`num_link`) and follows that (`settle_numbers`); only programs with such a join pay for the pass (about a quarter more compile time for large ones). Whoever drives the passes must repeat while `nm[2]` is 1: `driver.sdev`, `test-self-codegen.sdev`, `test-shim-fixed-point.sdev`.
- **Functions that never run** keep their bytes (`num_unreached`, `em.reachable`).
- **Opcode**: `F2S` with depth 2 or 3 takes a whole number (`seed.wat`, `sdev-vm.c`, `codegen_x64.sdev`), needed for `7 + " = n"`. On top it is `I2S`.
- **Checked**: no program of the repository changed its bytecode, apart from the compilers themselves and two test cases that join numbers. 15,558 random programs with known answers on the final version: none wrong, and the two compilers agree byte for byte.
- **Tests**: `scripts/join-cases.mjs` for both VM compilers, native and arm64; by hand on `sdev-vm`, with the generator in sdev and as ARM64 programs in an emulator.
- **Rebuilt**: everything, in order. **Suites**: all pass but `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 known cases). `test:compress` can miss time limits next to other suites.
- **Open**: a name or parameter that holds a text at one time and a number at another (`f("x")` and `f(5)`), and items of a list or tome that a function is handed, need `str`. Natively such an item is taken for a number, so there a text comes out as an address.

---

### 36. Claude — A Text Here, a Parameter There: `return n` (2026-12-27)

- **Bug** (open point of section 34): `return "many"` in one place and `return n` in another stopped the program on the VM when `n` came back, because nobody could vouch for a parameter. The same for items (`return ages[who]`) and for passing on another function's mixed result next to an own number.
- **Now**: such a function hands back kind and value together (section 34) when the facts of section 35 say that what is unknown there is always a number.
- **How**: those facts settle last, so the function is marked then (`facts.trusted`, `fr_trust`) and everything settles once more. If a result is no sure number any more after that, because the function's own mixed result reached it, the mark is withdrawn, not tried again, and all starts over (`misjudged`, `fr_trust` 2).
- **Where**: the end of the rounds and `return` in `inferBody` (`oracle/compile.mjs`); `trust_returns`, `may_trust` and `return` in `codegen.sdev`.
- **Checked**: no program of the repository changed, only test cases about this. Random programs with known answers: 1,732 where results are only printed, joined, compared and kept, none wrong; of 1,186 checked against the compiler before, 367 are right now that were wrong, none the other way round. The two compilers agree byte for byte.
- **Tests**: `text-or-parameter` in `scripts/join-cases.mjs`.
- **Open**: a mixed result handed to a parameter (`size(size(3))`): the parameter then holds texts as well, so what is done with it needs `str`.

---

### 37. Claude — The First Text of a Program Counted as False (2026-12-27)

- **Bug** (open point of section 34): the first text of a program lay at address 0 on the VM, the value of 0, false and `nothing`. So `if "x"`, `while`, `and` and `not` took it for false, `x is nothing` said yes, and `f(1) is "none"` said yes when f returned 0. It was right for every other text, and natively.
- **Now**: the first text starts at 4 (`intern` in `oracle/compile.mjs`, `intern_str` in `codegen.sdev`, `cg_intern_str` in `v1_codegen.sdev` and `v1_self.sdev`; change all four together). The first four bytes stay 0, so address 0 reads as an empty text. Programs without texts keep their bytes. The VMs are unchanged. (It still collides with a number, now 4 instead of 0: section 38.)
- **Every program with a text has new bytes**: its `PUSH_STR` places are 4 higher and its pool is 4 bytes longer.
- **Checked** with this change alone: all 697 `.sdev` files that compile are the old program with exactly that difference (108,921 places). The old compiler gave all 177 old fingerprints again before the new ones were written.
- **Side effect**: an empty text that was the first one used to count as false. Now `if ""` is always true on the VM, as it already was natively and for every later text.
- **Tests**: 5 cases in `scripts/global-kind-cases.mjs`, one in `test-self-v1-compiler.sdev`; new fingerprints in `test-shim-fixed-point.sdev` (122) and `test-self-codegen.sdev` (55).
- **Suites**: all pass, with section 36 in the tree, but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases). No ARM program was run.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/sdev.mjs`, together with section 36.
- **Final checks of sections 26 to 37 together** (2026-12-28, after a full rebuild that changed no file): all `npm` suites, the native ones and those with `sdev-vm`, and 137 programs as ARM64 in an emulator. Only the known failures of `test:inside` and `test:cortex-self`.
- **Take care**: `test:self-v1` writes `.tmp_v1_float.sdev` in the project folder, so two runs at once fail in changing places.

---

### 38. Claude — Comparing a Text With a Number Natively (2026-12-28)

- **Bug** (open point of section 34, wider than it said): natively `is` and `is not` took a number next to a text for the place of a text and crashed: `"q" is 7`, `q is n`, `f(1) is 7`, `if v is "q"` when v was handed a number.
- **Now**: a number is no text, whatever its value.
- **How**: against a number that is written out the generator compares the values themselves, as on the VM (`isWholeLiteral` in `codegen-x64.mjs`). Everything else calls `sdev_text_is`: a value counts as the place of a text only if it lies in the program itself (`__executable_start` to `_end`) or in memory from `sdev_alloc`, which now keeps the lowest and highest place it ever got (`sdev_heap_low`, `sdev_heap_high`). Then `sdev_str_eq` compares as before; tome keys still call that directly.
- **Where**: `runtime.s`, `runtime-arm64.c` and, by hand, `runtime-arm64.s` (no ARM compiler here: let `build-runtime-arm64.mjs` make it again where there is one); opcode 0x90 in `lang/native/codegen_x64.sdev`.
- **Checked**: 1800 comparisons with numbers of every size, also ones that look like places in memory: all right, before a crash in each of the 12 programs. In the repository's programs only the comparisons changed. On ARM64 (the emulator of section 30) 236 of 244 cases pass; the other 8 need files, the environment or sleeping, as before.
- **Cost**: about 3 nanoseconds per comparison of texts.
- **Tests**: 5 cases in `scripts/global-kind-cases.mjs`, and `text-is-any-number` in `native-cases.mjs`.
- **Rebuilt**: `bin/`, extension copy. **Suites**: all pass but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases); also `test-native-pe.ts` and `test-native-arm64-sdev.mjs`, and one program by hand through `sdev-vm lang/native/build.sdev`.
- **Checked again** afterwards from section 26's session: all native suites, TLS, those with `sdev-vm`, and 143 programs as ARM64 in an emulator, with the runtime assembled anew. All pass.
- **Open, on the VM**: the same mix-up there: section 39.
- **Open, natively**: a number that happens to be a place in the memory the program holds is still looked at as a text there. That gives no, unless the bytes there are the same. Other text functions (`upper(v)`, `length(v)`): section 41.

---

### 39. Claude — Numbers Taken for Texts on the VM (2026-12-28)

- **Bug** (found in section 38): on the VM a text lay at a small number, its place in the pool, and `is` took that number for the text. `"q" is 4` said yes when "q" was the first text, `if v is "q"` too when v was 4, and with a negative v the program stopped ("memory access out of bounds").
- **Now**: a number is no text. When `run` starts, the VM copies the pool to a block of its own at 0x100000 (`TEXT_BASE`), `PUSH_STR` adds that place, and the heap starts at 0x110000. No bytecode changes, and hosts still put the pool at 0.
- **Comparing**: `$textlen` (`vm_textlen`) says whether there can be a text at a place at all; `$streq` and `$strhash` ask it, so numbers as keys of a tome are safe too.
- **Where**: `seed.wat` and `sdev-vm.c` (change them together), `thrownText` in `seed-vm.mjs` with `thrown_text` in `sdev-vm.c`.
- **What users can notice**: where a program wrongly prints the place of a text or list, that number is another one now (from 1048576 up instead of 4 up).
- **Checked**: about 12,500 random programs and all shared cases on the old and the new VM: the same output, apart from such places. Of 10,367 with known answers none got worse.
- **Cost**: loops full of text comparisons take up to a tenth longer; copying 64 KiB at the start is not noticeable.
- **Tests**: `text-is-any-number`, `text-is-small-number` and `number-and-text-as-keys` in `scripts/global-kind-cases.mjs`; by hand on `sdev-vm`.
- **Rebuilt**: `sdev-seed.wasm`, `bin/`, extension copy, ultimate reference. The committed `bin/sdev-vm` was not rebuilt.
- **Suites**: all pass but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases). On `sdev-vm`: exact, crypto, compress and gRPC with `--with`, and 121 of the 122 shared cases. `mixed-tome-guesses-that-flip` runs out of its 1 GiB. Not while compiling, as it turned out (the compiler needs 20 MB, and both machines get the same bytes): the kinds of its keys never settle, so `a["j"] + 7` with a 5 in `a["j"]` is compiled as joining texts, and `STRCAT` reads a length of 1.8 GB at place 5. The browser's machine has room for that and goes on.
- **Checked again** from section 26's session after a full rebuild that changed no file: all `npm`, native and `sdev-vm` suites, and all shared cases in the browser. Text comparisons 6 % slower, tome lookups 4 %, the rest the same.
- **Open**: a number from 1048576 up that is the place of a text with the same letters still counts as that text. Values carry no kind on the VM, so only the compilers could rule that out.

---

### 40. Claude — `wait for first`: Several Channels at Once (2026-12-28)

- **What**: `wait for first … end` waits until one of its arms can go on: `x from ch`, `x from chs` (a list of channels), `send v to ch`, `after ms`, `closed`, `else`. Gives a value after `set … to` and `return`. Guide: "Several channels at once" in `docs/02-language/records-tests-and-safety.md`.
- **Order**: the value sent earliest goes first (`_fx_par[5]` counts what is sent, `c[5]` and `c[6]` of a channel say when); a `send` arm counts from when somebody last sent there. So results repeat, and no arm is kept out.
- **How**: the parser makes a `match` whose subject is `{ k: 'first', waits }` and whose patterns only name the value, so ownership, `mustReturn`, names and values in arms need nothing of their own. `firstOf` in `lower.mjs` writes it, `_fx_first_of`, `_fx_turn` and `_fx_arm` in `extended.sdev` do it. No new opcodes; it waits with `_fx_block` like everything else, so cancelling and task time work.
- **Closed channels** drop out; with none left and no `closed` arm it fails instead of waiting forever.
- **Tests**: `scripts/extended/first.sdev` (every arm), `first-crowd.sdev` (6 channels, 12 tasks: nothing lost or doubled), 11 mistakes in `errors.mjs`. On threads 4,947 and 117 runs in a row, none wrong.
- **Not there**: a condition on an arm, `move` in a `send` arm, and waiting for a task to end next to channels (let it send its result).

---

### 41. Claude — Text Functions Given a Number Natively (2026-12-28)

- **Bug** (open point of section 38): native programs crashed when a text function got a number: `upper(7)`, `say v`, `v + "z"`, `length(v)`, `join([7, "q"], "-")`, with 7 in v.
- **Now**: the number is the text it is written as: `upper(v)` gives 7, `v + "z"` gives 7z, as the VM does where the compiler knows it for a number. `length(v)` gives 0. A decimal is written as `say` writes it.
- **How**: each function of the runtime that takes a text starts with `TEXT`, which looks whether the value can be the place of a text: in memory from `sdev_alloc`, or among the texts of the program, which now end at `sdev_texts_end`. New: `sdev_as_text`, `sdev_len`, `sdev_ord`. The keys of `t[v]` and `has(t, v)` go the same way.
- **Where**: `runtime.s`, `runtime-arm64.c` and, by hand, `runtime-arm64.s`; `length`, `ord` and `text` in `codegen-x64.mjs`; opcodes 0x83 and 0x84 and the label in `lang/native/codegen_x64.sdev`. **An own generator for `runtime.s` must write `sdev_texts_end` too.** Library functions that never meet such values (`em.quick`: TLS, crypto, compression) keep the short code for `length` and `ord`.
- **Checked**: 750 random programs whose functions get texts and numbers, each against the right answer worked out separately: none wrong. Such numbers stopped the old version. 360 older random programs: none worse. All cases also as ARM64 programs in the emulator of section 30, but the 8 that need files, the environment or sleeping.
- **Cost**: most text functions 0 to 14 % in loops that do nothing else, looking up in a tome 21 % (2 nanoseconds), `length` 1 nanosecond.
- **Rebuilt**: `bin/`, extension copy, ultimate reference. **Suites**: all pass but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases); also `test-native-pe.ts`, `test-native-arm64-sdev.mjs`, and one program by hand through `sdev-vm lang/native/build.sdev`.
- **Tests**: `text-functions-given-numbers` and `own-texts-are-no-numbers` in `native-cases.mjs`, `text-functions-of-a-number` in `global-kind-cases.mjs`.
- **Checked again** from section 40's session: all native suites, TLS, those with `sdev-vm`, 5,200 runs of the `wait for first` tests on threads, and 151 programs as ARM64 in an emulator. All pass.
- **Open, natively**: about 30 numbers around 4.2 million that lie among the program's own texts can still be read as one (28 of 205,000 tried in one program). `v[0]`, `for each` through a tome, `keys`, `values`, `sum` and `has(v, …)` still crash when v is a number instead of a list or tome.
- **Open, on the VM**: the same there: section 43.

---

### 42. Claude — Typed Holes: `todo` (2026-12-28)

- **What**: `todo`, with a note if you like (`todo "less for many"`), stands for any value or a whole step that is still missing. The program runs until it reaches one. `sdev check`, `sdev holes [--json]`, `sdev lint`, the editor and the language server say what type belongs there, what you have that fits (names, fields, functions; the closest first) and how to make a record or choice. Guide: "Gaps" in `docs/02-language/records-tests-and-safety.md`.
- **How**: the parser makes a `hole` node. `X` gives it the type its place wants; `hintIn` and `hintAt` in `lower.mjs` work it out where nothing hands one down (next to an operator, in a condition, as an index, in a built-in function: `GAP_ARGS`). `gap` collects what fits. `lowerExtended` returns `gaps`, and an error carries them too, so the editor shows both. `_fx_gap` in `extended.sdev` stops the program.
- **A gap ends its path**, like `throw`: `goesOn`, `leaky` and the ownership check know that.
- **No mistake**: `sdev check` says OK with the number of gaps, `lint` and the editors show them as information.
- **Own names win**: a program that has its own `todo` is left alone (`isExtended`, tests in `test-extended.mjs`).
- **Tests**: `scripts/extended/gaps.sdev`, 15 programs with every message in `GAPS` (`errors.mjs`), one in `test-lsp.ts`.
- **Not there**: a gap for a type (`with x: todo`), and in v1 and `!#ai`. Cortex has its own `todo: T` and `sdev holes`, unchanged.

---

### 43. Claude — Text Functions Given a Number on the VM (2026-12-28)

- **Bug** (open point of section 41): under `sdev run`, a function that was given texts and numbers read the number as the place of a text: `upper(v)`, `v + "z"`, `join([v, "q"], "-")`, `length(v)` with 7 in v gave nonsense or stopped the program.
- **Now**: as natively, the number is the text it is written as, and `length(v)` is 0. No bytecode changes.
- **How**: every instruction that takes a text puts it through `$astext` (`vm_astext`), which asks `$textlen` and calls `$i2s` for what cannot be a text. `$textlen` also refuses places in the heap that are no multiple of 4, and `$is_tome` numbers just below 0, which used to stop the program.
- **Where**: `seed.wat` and `sdev-vm.c` (change them together).
- **Checked**: 3,000 random programs whose functions get texts and numbers, each against the right answer worked out separately: all right, none before. Of 6,871 older random programs with known answers none got worse, 137 better.
- **Cost**: `join` a quarter more in a loop that does nothing else; everything else within 5 %.
- **`mixed-tome-guesses-that-flip`** (section 39) no longer runs out of memory on `sdev-vm`: all 124 shared cases pass there.
- **Rebuilt**: `sdev-seed.wasm`, `bin/`, extension copy, ultimate reference. The committed `bin/sdev-vm` was not rebuilt.
- **Suites**: all pass but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases). On `sdev-vm`: exact, crypto, compress and gRPC with `--with`.
- **Not explained**: the part "web" of `test:compress` failed three times in a row within three minutes: the sdev client ended without a word and never asked the server. Two sessions were running all their suites at once in those minutes, so the computer may have been short of memory; that is a guess. After that it passed every time, 8 times on this VM and 6 times on the one before, also beside the same suites.
- **Tests**: `texts-that-are-numbers` in `scripts/global-kind-cases.mjs`, which also runs natively.
- **Open**: `say v` and `text(v)` with a text in a parameter: section 44.
- **Open**: a number from 1048576 up that is a multiple of 4 and lies in the memory the program uses can still be read as a text. A decimal in such a parameter is read as a text too, mostly an empty one. `v[0]`, `keys(v)`, `values(v)` and `sum(v)` still stop the program when v is a negative number.

---

### 44. Claude — Texts as Parameters on the VM (2026-12-28)

- **Bug** (open point of section 43): the v2 compilers knew nothing of a text that came in as a parameter. `say v`, `text(v)` and `say f("abc")` with `return v` printed its place (1048580), `a + b` added two places, and `a is b` compared them. Natively all that was right.
- **Now**: a parameter that every call gives a text is of kind text, like one that only gets decimals is a decimal. One that some calls give a text and others something else stays untyped but is marked, also through `set x to v` and `return v`: `say`, `str`, `+` with a text and the text functions then look at the value when the program runs. `v + 1` still adds there.
- **How**: `paramKinds` 'str', `paramAny`, `retAny`, `mayBeText`, `textNode` in `oracle/compile.mjs`; kind 15, `maybe_text`, `text_node`, `settle_texts`, `fr_any` in `codegen.sdev`. A parameter that keeps changing between a text and either stays either the third time. What parameters and results get is a graph (`Texts`, `text_node`: a parameter, a result, or a sum of two) that is settled in one go at the end of every pass. So `rep(s + s, n - 1)` inside `rep` and `twice(twice("ab"))` work, functions that call each other too, and long chains cost no extra passes. Calls in functions that never run do not count, neither here nor for the numbers of section 35. Functions reached through `ref` or as methods count as given anything. The library's own functions (`_fx_`, `_mix_`) are left as they were.
- **New depth for `F2S`**: 4 (5 below the top): a text stays, a whole number becomes its digits, and 0 is "0" and no missing text. In `seed.wat`, `sdev-vm.c` and `lang/native/codegen_x64.sdev`.
- **Checked**: 14,062 random programs with parameters of every mixture, sums and results that go back in, against answers worked out separately: none worse than before. Both compilers give the same bytes, but for programs that read a name of their own before setting it (older). Of the repository's programs 60 have new bytes (texts checked where they are joined, text comparisons, tome keys); in none does a `+` that added join now.
- **Cost**: the self-hosted compiler takes 5 to 8 % longer, for `cortexc.v2.sdev` a third longer (more passes).
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `sdev-seed.wasm`, `bin/`, extension copy, ultimate reference. **Suites**: all pass but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases); on `sdev-vm` exact, crypto, compress, gRPC and all shared cases.
- **Tests**: `text-parameter`, `text-handed-round`, `text-in-a-circle`, `text-not-from-unused`, `text-or-number-parameter` and `nought-as-parameter` in `scripts/global-kind-cases.mjs`. The fingerprints of the byte suites did not change.
- **Open**: decimals in a parameter that also gets something else still print a place. (Items of lists and tomes: done in 46; methods and function values: done in 52.)
- **Open**: a name that holds the number 0 now and a text elsewhere joins as an empty text: `set r to 0`, `say r + "?"`, `set r to "x"` prints `?` (as before).
- Natively a parameter that gets texts and numbers was a text; done in 46.

---

### 45. Claude — Calculating With Whole Lists, SIMD (2026-12-28)

- **What**: `lang/stdlib/v2/vector.sdev`: trait `Vector` for `list of decimal` and `list of number` (`plus`, `minus`, `times`, `over`, `lower`, `higher`, `plus_each`, `times_each`, `total`, `dot`, `lowest`, `highest`; in place `add`, `add_times`, `scale`, `fill`). Guide: `docs/02-language/whole-lists.md`.
- **How**: `BITS` (0xC8) sub-operation 11, `_lanes(what, job)`. The comment at `sdev_lanes` in `runtime.s` says what `what` and the eight cells of `job` mean. Written five times, and they must stay the same: `runtime.s` (AVX2 if cpuid says so, else SSE2), `runtime-arm64.s` (NEON, by hand) with its C twin `runtime-arm64.c`, `$lanes` in `seed.wat`, `vm_lanes` in `sdev-vm.c`.
- **The order of adding decimals is part of the language**: eight sums side by side, then `(t0+t2)+(t1+t3)`, then what is left over. Do not change it in one engine only, and use no fused multiply-add: the last digits would differ.
- **Places are checked on the virtual machines only** (-1). Natively `vector.sdev` compares the lengths first; do not call `_lanes` from elsewhere without doing so.
- **No wasm SIMD**: the module must load in older browsers. The gain there is one loop inside the machine.
- **Speed** against a loop, x86-64 with AVX2: decimals about 9 to 45 times, whole numbers 10 to 15; `sdev run` 17 to 81 times (measured three times, on a busy PC). Natively a loop is faster for lists below about 12 items.
- **Tests**: `scripts/test-vector.mjs` (`npm run test:vector`, `test:vector-native`; `--narrow` for SSE2, `--with <sdev-vm>`), 8,674 answers worked out in JavaScript; ARM64 through `--write` and qemu; `scripts/extended/vector.sdev`.
- **Not there**: `sdev`'s own native compiler (`codegen_x64.sdev`) knows no `BITS`, so none of this; v1 and `!#ai`; 32-bit decimals; GPUs (see `webgpu.sdev`).

---

### 46. Claude — Items of Lists and Tomes Passed to Functions (2026-12-28)

- **Bug** (open point of section 44): in a function `say xs[0]`, `for each x in xs`, `t["a"]` and `p.name` printed a place (1048580) instead of the text, under `sdev run` and natively. The same with a list a function returned, and with a copy of a parameter in a name of its own.
- **Now**: both compilers know what the items are. If a function gets a list of texts here and one of numbers there, or a list with both, the running program looks at each value. `a + b` and `a is b` do so too when both sides can be either.
- **How**: class `Texts` in `oracle/compile.mjs`; the tables `tn_…`, `ts_…`, `tg_…`, `lt_…`, `px_…`, `tx_…` in `codegen.sdev`. The internals document says how it works ("What lists and tomes hold").
- **New `BITS` 13**: joins two values when one is a text, adds them otherwise. In `seed.wat` (`$plus`), `sdev-vm.c`, `runtime.s` and `runtime-arm64.s` with its C twin (`sdev_plus`), and `lang/native/codegen_x64.sdev`, which knows this one `BITS` only.
- **Natively** `codegen-x64.mjs` reads what the reference compiler found from the nodes of the tree (`found`, `tellKind`). A parameter that gets texts and numbers is no longer simply a text there: 0 prints as 0, and `v + 1` adds. An item that can hold no text and no decimal is marked too (`whole`), so a number stays one beside a decimal in the same tome or record, also when that decimal is assigned later.
- **Large numbers that look like texts**: on the virtual machines a number above about 1.1 million can be the place of a text, so looking is a risk wherever a value can be either. Two rules keep it small. A key that never gets a text where it is written out is not in doubt because of texts under keys known only at run time (`kk_put`, `named`, kind `doubt`). And typed programs say what they know: `typed()` in `extended/lower.mjs` writes `_num(x)` around whole numbers, a built-in that emits nothing. `test:grpc` found both (`4194304`, `12502500`).
- **The library's own functions** (`_fx_`, `_mix_`) kept their bytes: extended, crypt, pack, paint, screen and interface compared.
- **Checked**: about 11,000 random programs with lists, tomes and parameters on the VM against answers worked out separately, none worse than before, and the same bytes from both compilers wherever both compile. Natively 840 more: 744 are right, 511 of them were wrong before; 3 got worse (all mix decimals with other values in one name). The programs of the repository: the same bytes from both compilers; 78 have other bytes than before.
- **Cost**: the self-hosted compiler takes about 1.5 times as long for `driver.sdev` and 1.6 times for `cortexc.v2.sdev`; for some large typed programs it is faster (the web program of `test:compress`: 10 instead of 19 seconds). The reference compiler is about as fast as before.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `sdev-seed.wasm`, `bin/`, extension copy, ultimate reference. **Suites**: all pass but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases). All 146 shared cases on `sdev-vm`; the native cases on emulated ARM64 (8 need files, arguments or sleep, which are not there).
- **Room for calls**: the virtual machines give calls 16 KiB (`CALL_BASE` to `CODE_BASE`) and write over the program behind it when that is not enough; the compiler written in sdev then ends without a word. My extra names in `parse_stmt` were enough to break `test:grpc` (56 `else if` in one chain). `set`, `return`, `for`, `to`, tomes and decimals now have functions of their own (`parse_set` …): 247 `else if` in a chain (65 before), 180 nested `if` (59). A new name in `parse_stmt`, `parse_atom` or `parse_postfix` costs depth.
- **`v1_driver.sdev`** says its bytes with `+ 0` as `driver.sdev` does: hosts take only numbers.
- **Tests**: the last sixteen cases in `scripts/global-kind-cases.mjs`, the end of `scripts/extended/records.sdev`. The fingerprints of the byte suites did not change.
- **Open**: `v + 1` with a `v` that is a text only sometimes still adds, also when it is a text. Decimals together with other things in one list or parameter print an empty line or a place under `sdev run`. `for each k in t` over a tome that is a parameter does not work (use `keys(t)`). (Parameters of closures and methods: done in 52.)
- **Open**: in a tome with texts, decimals and numbers whose key is also set in a function (`set t["a"] to x`), `t["a"] + 1` joins under `sdev run` (as before).
- A program that calls too deep under `sdev run` ended without a message; done in 48.
- **Open**: in programs without types, a number between 1,048,576 and 1,114,111 or above 14 million (since section 48; before, all above 1.1 million) that comes out of a parameter, list or key that also gets texts can still print as a text that lies there.
- **Open, natively**: `set s["b"] to s["b"] + 0.5` with `s` a tome of numbers and decimals is refused by `sdev run` ("float arithmetic on a list or tome item"). The native generator takes it, but learns nothing of the program then, so `s["a"]` can arrive in a function as a decimal. Typed programs are not affected.
- **Open, natively**: a whole number that is exactly the place of a text of the program (about 4.2 million) prints as that text, where a value can be either.

---

### 47. Claude — Windows and Pictures (2026-12-28)

- **What**: `lang/stdlib/v2/window.sdev` (windows with controls, menus, dialogs, lists, drawings; `pretend_window` for tests) and `picture.sdev` (shapes, letters, colours, PNG). Guide: `docs/02-language/windows-and-pictures.md`; examples in `examples/windows/`.
- **How it is split**: the libraries are thin and typed. The work is in three embedded parts, like `pack.sdev`: `paint.sdev` (`_fx_pt_…`: shapes, letters, PNG), `screen.sdev` (`_fx_sc_…`: the X11 protocol in sdev, and the messages to the helper on Windows), `interface.sdev` (`_fx_ui_…`: nodes, layout, events, controls, painting what changed). After a change: `node scripts/embed-extended.mjs`.
- **`_K_NAME`** in these parts: a number with a name. The embedding script writes the number where the name is used, so they take none of the 256 variables.
- **New built-in `_paint(what, job)`** (`BITS` 12): everything that touches many pixels. The comment at `sdev_paint` in `runtime.s` says how. Written five times (`runtime.s`, `runtime-arm64.s` and its C twin, `seed.wat`, `sdev-vm.c`) and exact to the bit in all: change all or none.
- **Every engine draws the same pixels.** Only whole numbers in shapes and letters; marks of whole pictures are in `scripts/extended/picture.sdev`.
- **Letters** are not in a program's texts (they may take 64 KiB there): `read_file("sdev:letters:<0-2>")` asks the engine, native programs get them built in (`withLetters` in `codegen-x64.mjs`). `scripts/build-letters.mjs` makes `extended/letters.mjs` and `native/letters-embedded.h` from the DejaVu fonts. The licence at their heads must stay.
- **Lists that hold numbers and texts**: write texts with `_fx_keep_text(list, place, text)`, never with `set`. Natively one `set list[i] to "…"` makes the compiler take everything in that list for texts, and `+` then joins numbers.
- **The network host** (`net-host.mjs`, `sdev-vm.c`): `c` also takes a path (a Unix socket) and, on Windows, `window:` (starts `window-helper.mjs` through PowerShell); `m` sends straight from the program's memory.
- **`cli/compiled.ts`**: `sdev run` keeps compiled v2 programs in `~/.sdev/compiled`, known by the hash of program, modules and this build; the second start takes 0.4 instead of 3.3 seconds. `SDEV_NO_CACHE=1` turns it off.
- **Tests**: `scripts/extended/window.sdev` and `picture.sdev`; `scripts/test-window.mjs` (on Linux an X server of its own, on Windows the real helper with its window off the screen: `SDEV_WINDOW_HIDDEN=1`), `test-picture.mjs`, `test-compiled.mjs`.
- **Not there**: windows in the Studio (programs run on the page's own thread and cannot wait), macOS without an X server, a native `.exe` with windows, input methods and screen readers on Linux, text from right to left, JPEG.

---

### 48. Claude — Many Calls Inside Each Other (2026-12-28)

- **Bug** (open point of section 46): under `sdev run` a function that called itself more than about 1,360 times deep ended the program without a word and with exit code 0. The three stacks of the virtual machines had 36 KiB together, nobody looked whether they were full, and calls wrote over the program behind them. Natively the program crashed (`SIGSEGV`) after some ten thousand calls, and of more than 512 nested attempts (64 on ARM) the inner ones were dropped silently.
- **Now**: 100,000 calls inside each other have room on every engine, also in tasks. More than fits is an error like any other: `too many calls inside each other: a function probably calls itself without end`. `rescue` catches it, and uncaught it ends the program with exit code 1.
- **Virtual machines**: the stacks lie between the program's texts and the heap now: handlers `0x110000`, values `0x190000`, calls `0x590000`, heap `0xD90000`. `seed.wat`, `sdev-vm.c` and `HEAP_BASE` in `seed-vm.mjs` must agree. `CALL`, `CALLV` and `TRY` look for room (`$too_deep`, `vm_too_deep`); `$unwind` is what `THROW` did.
- **Natively**: functions that call others begin with a comparison against the end of the task's stack (`checkRoom` in `codegen-x64.mjs`, `%fs:72`; `arm64.mjs` and `codegen_arm64.sdev` make `sdev_stack_low` of it). The program runs on a stack of its own (128 MiB), a task has 32 MiB; both are only taken when used. Handlers have a place of their own (`%fs:80`), 32,768 of them. `codegen_x64.sdev` looks at its own stacks (102,400 calls).
- **Also better for it**: numbers from 1.1 to 14.2 million can no longer be mistaken for texts on the virtual machines, as nothing but the stacks lies there.
- **The compiler written in sdev** takes programs nested several hundred levels deep now (400 `if` or `else if` tried). That showed a slow spot of section 46: long sums in brackets, as typed programs have them, took 0.5 seconds for 50 parts and 22 for 200. `parse_add` now remembers the answer (`sum_end`, `sum_is`): 0.03 seconds.
- **Messages**: `too-deep` in `messages.ts`, in all five languages; what JavaScript says about the same (`Maximum call stack size exceeded`, v1 programs) is translated with it.
- **Cost**: none that could be measured (`fib` on the virtual machine and natively).
- **Tests**: `scripts/deep-call-cases.mjs` on every engine, `scripts/extended/deep.sdev` for tasks. ARM64 on the emulator.
- **Rebuilt**: everything. **Suites**: all pass but the known ones: `test:inside` (2 examples of `crypto.md`) and `test:cortex-self` (3 cases); `test:compress` once missed its limit of a minute for starting a server on a busy computer and passes alone. The native suites, `test:wasm-runtime`, the ARM emulator (8 cases need files, arguments or sleep, which it has not) and `sdev-vm` were run again together with section 49.
- **Open**: v1 programs run on JavaScript or Python and reach their limits after some thousand calls, with their own message there (Python with its traceback). Bare-metal programs (`--target aarch64-none`) do not look for room.

---

### 49. Claude — Native Programs Work From Left to Right (2026-12-28)

- **Bug**: native programs worked out the arguments of a call from right to left, `sdev run` from left to right. `show(next(), next())` with a counting `next` gave 21 instead of 12. The same with function values, methods, `[a] + [b]` and which of two arguments throws first; `_task` too. List and tome literals, operators and all other built-ins were right already.
- **Now** `emitArgs` in `codegen-x64.mjs` does it for functions, function values and methods. The first argument still lies lowest on the stack: the callee has not changed. Room is made first and each value put into its place.
- **Pushing from the right is shorter** and stays where nobody can tell: when no argument acts, or only one does and the others are numbers, texts or names (no expression sets a name). `doingOf` decides. **A new built-in that does something, or whose answer the outside can change, belongs in `BUSY_BUILTINS`.**
- **Bare metal** (`codegen-aarch64.mjs`) had the same bug and works from left to right too.
- **Unchanged**: `arm64.mjs` and `codegen_arm64.sdev` translate the new lines already; `codegen_x64.sdev` starts from bytecode, which has the right order. The mark `ordered` in `mixed-items.mjs` is gone: every call is like that now.
- **Cost**: 0.15 % more machine code over 31 programs (`scripts/extended`, `driver.sdev`; at most 0.31 %). `fib` and `tak` as fast as before, programs that do nothing but calls with two calls as arguments 3 % slower.
- **Tests**: `scripts/order-cases.mjs`, 13 cases for all forms, for both bytecode compilers (`test-wasm-runtime.mjs`) and natively (`native-cases.mjs`); the old generator fails 11 of them. `left-to-right` in `test-native-aarch64.mjs`. 1,000 random programs with effects in every place: the same on the VM and on x86-64, 87 of them also on emulated ARM64 (of 60 tried, 12 were right with the old generator).
- **Suites**: all native ones, `test:fixed-point`, `test:toolchain` and `test-wasm-runtime.mjs` pass. ARM64: 281 of 289 cases on QEMU `virt`; the 8 others need files, arguments, input or sleep, which are not there.
- **`test-native-aarch64.mjs`** starts QEMU with `-nic none`: without it nothing boots where QEMU has no ROM for its network card (as in this WSL). All 40 checks pass.

---

### 50. Claude — Missing Types: `x: todo` (2026-12-28)

- **What**: `todo` may stand wherever a type is written, also inside another one, with a note if you like. `sdev check`, `holes`, `lint`, the editor and the language server name the type that belongs there, from what is handed over or, without that, from how it is used. Guide: `docs/02-language/records-tests-and-safety.md`.
- **How**: the parser gives `{ t: 'any', gap: id }`. While `lower.mjs` works the program out, `meet(want, have)` notes the types that come together at a gap, `usedAs` what stands next to one, and `typesMissing` makes one type of them. `lowerWithTypes` in `extended/index.mjs` then lowers the program again with these types, all at once and, if that fails, one by one, until nothing new is learned. One that does not fit elsewhere stays `anything`.
- **Collecting** (`opts.collect`): when the program cannot be checked without the type (`deriving json`, choosing a method), one more pass skips what fails, only to learn types.
- **The promise tests hold it to**: finished with the types it found, a program is letter for letter the one with the types written by hand (`MISSING_TYPES` in `scripts/extended/errors.mjs`).
- **Not there**: `todo` after `type X is`, `implement … for` and `where`; generic definitions often allow several types, and then all are named; v1 and `!#ai`.

---

### 51. Antigravity Wave 4 — Closing `test:inside` & `test:cortex-self`, WASI 0.2 Component Envelope + `list<f64>` Arrays & Real Micro-Brain Tensor Weights (2026-12-28)

- **Closed both long-standing failing repository gates (`test:inside` & `test:cortex-self`) with zero overlap on active v2 compiler files**:
  1. **"Inside the App" Probe Safety & Extended v2 Non-`show` Records (`src/lang/views/inside.ts`)**:
     - Fixed two probe bugs in `inside.ts`:
       1. Side-effecting assignment targets containing calls (`set t[str(next())] to next()`, `set ys[next() - 12] to next()` in `order-lists-and-tomes`) were previously re-evaluated by `showValue(b.target)`, calling `next()` a second time and shifting program output. Targets containing `(` now emit an `'opaque'` marker-only probe (`count` incremented, value shown as `'value'`, zero double evaluation).
       2. Extended v2 programs holding `record`/`choice` values without `deriving show` (`Digest`, `JwtKey`, `Visitor` in `docs/02-language/crypto.md`) or affine `once` values previously failed `lookInside()` when `say <target>` was rejected by `extended/lower.mjs`. `lookInside()` now maps `r.errorLine` back to the preceding `@@sdev-inside@@<id>` marker, downgrades only the non-printable probe(s) to `'opaque'` while keeping live probes on every other variable/branch/loop/screen, and retries cleanly.
     - **Gate**: `npm run test:inside` now passes **`17/17`** (`294/294` native & documentation parity programs, `0` failures); `test:views` (`94/94`) and `test:ide-loading` (`PASS`) remain green.
  2. **Cortex Self-Hosting Gate on Windows (`scripts/cortex/gen-tables.ts`, `scripts/test-cortex-self.ts`)**:
     - Normalized Windows `\r\n` checkouts (`core.autocrlf=true`) to `\n` when comparing `prelude.sdev` / `gbnf.sdev` in `gen-tables.ts --check` and when reading `.sdev` files into the in-process Seed VM host in `test-cortex-self.ts`.
     - **Gate**: `npm run test:cortex-self` now passes **`529/529`** (`516/516` CLI commands over `73` files + fixed-point reproduction + all `.out` examples, `0` failures).
  3. **WASI 0.2 Component Binary Container (`\0asm\x0d\x00\x01\x00`) & `list<f64>` Array Compilation (`src/lang/runtime/wasi-component.ts`, `scripts/test-expansion-features.ts`)**:
     - Added `emitWasiComponentEnvelope(coreWasmBytes, witSpec)` emitting a WASI 0.2 Component Model binary container (`\0asm\x0d\x00\x01\x00` header + Core Module Section `0x01` + Core Instance Section `0x02` + `component-type:sdev-wit` Custom Section `0x00`) on `bundle.componentBytes` alongside instantiable Core WASM `bundle.wasmBytes`.
     - Added full `list<f64>` Canonical ABI `[ptr: i32, len: i32]` 8-byte-aligned array compilation in WASM linear memory via `cabi_realloc`: list literals `[a, b, c]`, bounds-checked `xs[i]` indexing (`f64.load`/`f64.store`), `for each x in xs` dynamic slice iteration, `length(xs)`/`measure(xs)`, inline `sum(xs)`, usage-driven `list<f64>` WIT type inference, and `writeWasiF64List` / `readWasiF64List` host helpers.
     - **Gate**: `npm run test:expansion` passes **`54/54`**.
  4. **Real `12 × 64` Micro-Brain Prototype Tensor & `sdev-zero` Honesty (`src/lang/agent/sdev-engine.ts`, `src/lang/agent/micro-brain.ts`, `sdev-zero/README.md`)**:
     - Replaced the placeholder `new Float32Array(12 * 64)` zero-buffer in `initMicroBrainCache()` with `sdevGetMicroBrainWeights()` / `getMicroBrainWeights()`, exporting and caching the real 3,072-byte L2-normalized `12 × 64` `f32` intent prototype matrix (`||w_0||^2 = 1.0000`) computed by `BR_INTENT_ROWS` in `lang/agent/brain.sdev`.
     - Updated `sdev-zero/README.md` to explicitly distinguish the 112 real self-hosted core/compiler/runtime `.sdev` modules (`lang/*`, `cli/*`, `bin/*`) from the 1:1 structural path-parity mirror stubs (`src/*`, `supabase/functions/*`).
     - **Gates**: `test:brain-benchmarks` (`12/12`), `test-brain-sanitizer` (`PASS`), `typecheck` (`0` errors).

### 52. Claude — Texts Given to Methods and Function Values (2026-12-28)

- **Bug** (open point of sections 44 and 46): a text that reached a method (`p.hi("abc")`), a closure (`call f("abc")`) or a function taken with `ref` printed its place (1048580) in there, as did what those handed back, texts a closure caught from outside, and items of lists given to them. Decimals the same. Under `sdev run` and natively.
- **Now** both compilers follow them. All calls through function values with the same number of arguments share one pool (`v:n i` for each place, `w:n` for the results), which every closure and every `ref`'d function with as many parameters reads from. `x.m(…)` gives to the methods `m` of all kinds; when something else is put under the key `m` as well, to the pool too. Closures have nodes for names of their own. More than 15 arguments are not followed.
- **Where**: `POOL`, `methodsOf`, `callsValue`, `caughtKeys`, `calledKind` in `oracle/compile.mjs`; `pool_node`, `value_taken`, `value_called`, `method_read`, `closure_kinds` in `codegen.sdev`. Native programs get it through `found` (`tellKind`).
- **A 0 stays a 0**: `"n: " + call f(x)` and `xs[0] + "."` printed nothing for 0 where no text was ever put; `sidesToText` now lets the machine look there as well.
- **Typed programs**: `rebind()` in `extended/lower.mjs` writes `set n to _num(n)` for number parameters and caught numbers in functions and closures. All three generators write nothing for that line; it keeps large numbers from being taken for texts.
- **The library's own functions** (`_fx_`) kept their bytes.
- **Checked**: 2,606 random programs with methods, closures, `ref`, closures in closures, lists and tomes under `sdev run`: 1,662 that were wrong are right, none got worse; natively 280, of which 233 that were wrong are right, none worse. Both compilers give the same bytes for those, the programs of the repository and all 31 of `scripts/extended`.
- **Cost**: compile time the same within what could be measured (`driver.sdev`, `cortexc.v2.sdev` 4 % more).
- **Tests**: seven cases at the end of `scripts/global-kind-cases.mjs`, the end of `scripts/extended/records.sdev`.
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `bin/`, extension copy, ultimate reference. **Suites**: all pass, `test:inside` and `test:cortex-self` too. The web part of `test:compress` misses its limit of a minute for starting a server when two rounds run at once, and passes alone.
- **Also open**: function values with the same number of parameters are not told apart: when one gets texts and another numbers, both look at the value when the program runs. `v + 1` with a `v` that is a text only sometimes adds, and decimals together with other things print wrongly, as in functions (section 46). A 0 in a loop variable (`for each x in xs`, `x + "."`) still joins as nothing under `sdev run`.

---

### 53. Claude — Parallel Programs That Cannot Get Stuck (2026-12-28)

- **What**: `test "…" in any order` runs a test in every order of its tasks that can make a difference, and finds tasks that all wait for each other, an `assert` that fails in one order only, and loops that never end; `one_by_one(value)` finds changes that get lost. The failing order is told step by step and can be repeated with `--replay`. Models can say `ends when …` and `eventually "…" … whenever …`, with `maybe action` for what nobody may count on. Guide: `docs/02-language/records-tests-and-safety.md`.
- **How**: `lang/stdlib/v2/orders.sdev` (embedded; run `embed-extended.mjs`). In `extended.sdev` the lock is taken with `_fx_touch(what, doing)`. `runtime()` in `extended/index.mjs` turns that into the plain `_task(3, 0)` for every program without such a test, so those stay letter for letter the same; otherwise the scheduler sits there and `_fx_x_NAME` stands in for `_fx_NAME`.
- **Which orders**: dynamic partial-order reduction with source sets and sleep sets. A task that has to wait is not a choice. Whether a task was asked to stop counts as something it looks at in every step; with `wait for first`, sends on different channels are not independent; when the clock moves on, steps that are held up are compared as at the end of a run.
- **Checked by** `scripts/test-orders.mjs` (`npm run test:orders`): random programs in really all orders, or 150 by chance, against the chosen ones, and random models against a second method. It found five mistakes that no hand-written test showed. After a change run it for some minutes with several seeds.
- **Not there**: the network and `given` in such a test; what tasks print is not compared; v1 and `!#ai`.

---

### 54. Claude — Decimals Beside Other Values (2026-12-29)

- **Bug** (open point of sections 34, 46 and 52): a decimal in a list, tome, parameter, name or result that also held whole numbers or texts printed its place (14221312) or nothing under `sdev run`, and its bits natively. Calculating with one gave rubbish, and so did a plain `3 + 2.5`, `set s to 0` … `set s to s + x`, and `set best to 0` … `if x > best`.
- **Now** all of these are right on the virtual machines and natively (x86-64, ARM64, and `lang/native/build.sdev`). A whole number beside a decimal becomes one, for `+ - * /` and comparisons. Two whole numbers still give a whole number, so `3 / 2` is 1.
- **How a decimal is known**: on the virtual machines by its place. `$alloc_f` (`vm_alloc_f`) puts boxes 2 behind a multiple of 4, where nothing else begins; they still take 8 bytes. Whoever makes a box, a host too, must do it that way. Natively by its bits: as whole numbers they are above 4.5e15 or below -4.5e15. The compilers only ask where a decimal can be. See "Decimals beside other values" in the internals document.
- **New instructions**: `F2S` 8 and 12 (with 8 it may be a decimal), 18 and 24 (it becomes one); `BITS` 14 to 20 (`+ - * / < > is`). Runtimes: `sdev_either`, `sdev_to_dec`, `sdev_spell`.
- **Compilers**: `mayBe`, `calcKind`, `decimalOrElse` in `oracle/compile.mjs`; `may_be`, `calculated`, `calculate`, `compare`, `decimal_sides`, `note_op`, `decimal_or_else` in `codegen.sdev`. Parameters and results have the kinds 18 (a decimal or a number) and 19 (or a text) besides 15; for native programs `found` can be `dec` or `all`, and `look` and `asDecimal` mark single values.
- **Typed programs** say what a name is with `set x to fneg(fneg(x))`, `set n to _num(n)` and `set s to _fx_text(s)`. A name with such a statement is taken at its word (`marksOf`, `gk_mark` / `lx_mark`), and `fneg(fneg(…))` never asks. Without that, 5e-324 read as 1 natively (`test:grpc-native`), and a large whole number as a decimal under `sdev run` (`test:grpc`).
- **"float arithmetic on …"** is now an error only for `+` with a value nobody can follow (an item four lists deep, more than 15 arguments), as it may have to join texts. The tests for it in `test-v2-diagnostics.mjs` and `test-messages.ts` changed with that.
- **Also fixed**: `fsqrt(4)` and the other functions for decimals take whole numbers under `sdev run`; a function of decimals that runs off its end hands back 0.0; natively `t[k]` looks whether t is a tome when k is a name that held other things too.
- **Checked** with random programs that mix decimals, numbers and texts in lists, tomes, methods and closures. 7,754 under `sdev run`: 7,148 are right (764 before), none got worse; both compilers gave the same bytes for all 5,204 compared. Natively 1,900: 1,195 that were wrong are right, 35 are still wrong, none got worse. The programs of the repository and all 31 of `scripts/extended`: the same bytes from both compilers; 11 have other bytes than before.
- **Cost**: programs run as fast as before, and the compiler written in sdev takes no longer (`driver.sdev` 3.8 s, `interp_cli.sdev` 1.4 instead of 1.7 s).
- **Tests**: eleven cases at the end of `scripts/global-kind-cases.mjs` (164 now); case 102 in `test-shim-fixed-point.sdev` has a new fingerprint (three bytes more, the same output).
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `sdev-seed.wasm`, `bin/`, extension copies, ultimate reference. **Suites**: all pass. Two misses in the round came from `public/sdev-interpreter.py`, which another session saved meanwhile (`test:python-parity` passes since; the copy in `extension/` is the same again, the only thing `test:cortex-integration` missed). ARM64 under QEMU: 299 of 307 native cases, the other 8 need files, arguments or sleep.
- **Open**: `sum`, `min`, `max`, `abs` and `%` take whole numbers only (done in 56). Under `sdev run` a whole number above 14.2 million that points into the heap can be taken for a decimal where decimals turn up as well (one in four of those). Natively 0.0 in such a place counts as the number 0, so `(0.0 + 1) / 2` can give 0, and a decimal below 2.3e-308 counts as a whole number. Still as before: `v + 1` adds when `v` is a text only sometimes (but joins where `v` can be a decimal too), and a 0 joins as nothing in `concat` and for a loop variable. `x => …` compiles only with the reference compiler, not in `sdev-vm`.

---

### 55. Claude — Records, Tests and Tasks in v1 and `!#ai` (2026-12-29)

- **What**: everything sections 1 to 53 added to v2 works in classic and `!#ai` files, in their own spelling: records, choices, `match`, generics, traits, failures, layers, tests (also `in any order`), tasks and channels, models, `once`, `todo`, and all v2 libraries. No header, no switch. Guide: `docs/02-language/records-in-v1-and-ai.md`.
- **How**: such a file is compiled, not interpreted; `src/lang/tools/classic-extended.ts` decides. v1 files without the features are never touched. New: `extended/classic.mjs` (recognising and reading), `classic-names.mjs`, `classic-lower.mjs`, `classic-words.mjs`, `classic-library.mjs` (generated), `lang/stdlib/v2/classic.sdev` (v1's values), `lang/stdlib/classic.sdev` (about 270 of v1's functions). See the internals document.
- **`!#ai`**: `ai-dialect.sdev` knows the new lines in both directions; a program stays the same line for line.
- **Also fixed**: decimals read from JSON were off in the last digit and lost their exponent (`2.5e3` was 2.5); v1's `sorted(xs)` sorted backwards in TypeScript; the formatter took all indentation away from `!#ai` files.
- **Not there**: drawing, web pages, matrices, SQL, statistics and OCE of v1, `feature`, generators, decorators, `enfold`; each is refused by name before the program starts. The Python interpreter says to use `sdev run`. Time travel does not open such files.
- **Tests**: `npm run test:classic` (about 5,900 checks in half a minute) and `test:classic-native`.
- **Then open, now done**: `num("2.5e3")` on the virtual machine gave 2.5 (section 57).

---

### 56. Claude — `sum`, `min`, `max`, `abs` and `%` With Decimals (2026-12-29)

- **Bug** (open point of section 54): `sum([1.5, 2])`, `max(2.5, 3)`, `abs(-2.5)` and `7.5 % 2` calculated with the place of the decimal (or natively with its bits) and printed rubbish.
- **Now** they take decimals, whole numbers and both together, on the virtual machines and natively (x86-64, ARM64, `lang/native/build.sdev`). A whole number beside a decimal becomes one; only whole numbers give a whole number, and `sum([])` is 0. `%` leaves exactly what JavaScript leaves, with the sign of the left side; by 0.0 it gives NaN, whole numbers by 0 still give 0.
- **Lists written where they are read** (`for each x in [2.5, "a"]`, `[2.5, 3][i]`, `sum([1.5, 2])`) are followed now like lists in names. Before, such a loop printed places for texts as well.
- **How**: `BITS` 21 to 25 (`$fmod`, `$total` in `seed.wat`; `sdev_either`, `sdev_decimals`, `sdev_sum_dec` natively). `decimalSides` and `callKind` in `oracle/compile.mjs`; `calc_call`, `emit_calc`, `note_literal`, `found_literals` in `codegen.sdev`.
- **Checked**: `%`, `min` and `max` of 60,000 random pairs with the most extreme decimals against JavaScript on the virtual machine, and 1,500 pairs each on x86-64 and ARM64: no difference. Random programs under `sdev run`: of 1,284, 1,223 are right (934 before), none got worse. Natively: of 660, 137 that were wrong are right, 18 are still wrong, none got worse. Both compilers give the same bytes for those, the programs of the repository and all 31 of `scripts/extended`; three programs of the repository have other bytes than before.
- **Cost**: programs and compiling are as fast as before.
- **Tests**: five cases at the end of `scripts/global-kind-cases.mjs` (169 now).
- **Rebuilt**: `driver-artifact.mjs`, `driver-embedded.h`, `sdev-seed.wasm`, `bin/`, extension copies, ultimate reference. **Suites**: all pass; the 169 shared cases on `sdev-vm` too. ARM64 under QEMU: 306 of 314 native cases, the other 8 need files, arguments or sleep. The web part of `test:compress` misses its limit of a minute when other suites run beside it, and passes alone.
- **Open**: a whole number 0 in a program-wide tome that also holds texts can print as nothing under `sdev run` (as before). (Written numbers with an exponent: done in section 58.)

---

### 57. Claude — `num(text)` Is Exact (2026-12-29)

- **Bug** (open point of section 55): `num("2.5e3")` was 2.5, `num("-0.75")` -0.7500000000000001, `num("0.3") is 0.3` false, on the virtual machines and natively.
- **Now** `num` gives the double nearest to the text (half way: the even one) for any number of digits, with `e` or `E` and an exponent, the same bits on every engine. Spaces in front and a `+` are skipped natively too, as the virtual machines did. Text that is no number still gives 0, and what follows a number is still ignored (`"3.5 kg"` is 3.5).
- **How**: not in decimals but with one whole number of up to 200 words, multiplied or divided by the power of ten; its top 64 bits are rounded. `vm_s2f` in `sdev-vm.c` has the explanations; `$s2f` in `seed.wat` and `sdev_num` in `runtime.s`, `runtime-arm64.c` / `.s` are the same. Change them together. The ARM assembly is written by hand (no compiler for it here).
- **`int(text)` natively** went through `num` and would have read `"2.5e3"` as 2500 while the virtual machine says 2. It has `sdev_int` now (both generators, `sdev:exit:` too), which stops at a point or an `e` and skips spaces in front.
- **Shorter for it**: `_fx_decimal_of` in `extended.sdev` is `num`; its 170 lines that calculated with two decimals are gone. `num` in `lang/runtime/interpreter.sdev` too.
- **Unchanged**: `runtime-aarch64.s` (bare metal has no decimals), `pe.mjs`, `lang/native/build.sdev` (links `runtime.s`), the compilers.
- **Checked** against JavaScript's `Number(text)`, also half way between two doubles and right beside it, at both ends and with up to 5,000 digits: 1.6 million texts on the seed VM, in C and on x86-64, 120,000 on `sdev-vm` and on emulated ARM64. No difference.
- **Tests**: `decimal-of-text` and `decimal-of-random-text` in `scripts/decimal-cases.mjs` (both compilers, x86-64, ARM64); 20,000 random texts in `scripts/test-exact.mjs` (`--native`, `--with <sdev-vm>`, `--seed N`).
- **Rebuilt**: `sdev-seed.wasm`, `extended/runtime.mjs`, `bin/`, extension copies, ultimate reference. The compilers have not changed for it. **Suites**, run together with the work on `sum`, `min`, `max`, `abs` and `%` for decimals (section 56, another session): `test:wasm-runtime`, `test:toolchain`, `test:fixed-point`, `test:extended`, `test:classic`, `test:exact` and `test:native` pass; ARM64 on QEMU 306 of 314 cases, the 8 others need files, arguments, input or sleep, which are not there. Before that also `test:self-interp`, `test:python-parity`, `test:docs-cells`, `test:examples`, `test:http2`, `test:grpc` (once its server did not start in time while six suites ran), `test:cortex-integration` and the native ones of extended, classic, exact and gRPC.
- **Open**: `bin/sdev-vm`, `bin/sdev-cortexc` and `sdev-zero/` are older builds and have the old `num`.

---

### 58. Claude — Written Numbers With an Exponent (2026-12-29)

- **Bug** (open point of section 56): `say 1.5e3` printed 1.5 in v2; the lexers stopped before the `e`, and `e3` was read as a name.
- **Now** `1.5e3`, `2E3` and `1.5e-7` are decimals wherever a number can be written. An `e` without digits behind it is still a name. v1's interpreters already read them.
- **Where**: `v2-lexer.mjs`, `extended/lexer.mjs`, `driver.sdev`, `typecheck.sdev`, `js_codegen.sdev`, `interpreter.sdev`, `parser_eval.sdev`, and v1's compilers written in sdev (`v1_lexer.sdev`, `v1_codegen.sdev`, `v1_self.sdev`). Change them together.
- **Simpler for it**: `codegen.sdev`, `interpreter.sdev` and v1's compilers turn a written decimal into its bytes with `num(text)`, which is exact since section 57. Numbers with more than 15 digits now get the same bytes from the self-hosted compiler as from the reference one.
- **Also fixed**: records, lists and `f"…"` in typed programs showed `1e23` as `2147483647e6` and `1e-7` as `0.0` (`_fx_show_float`). They still round to six places in between (`0.1234567` shows as `0.123457`), while `say` alone shows everything.
- **Another one**: `sdev run` lost the first statement of a plain `!#ai` file when the rest could be read as v1 (`!#ai`, then `say "a"`): `!` is "not" there and `#ai` a comment. The command line now translates `!#ai` first (`aiInPlace` in `classic-extended.ts`), and its mistakes name the right line. Found by the session of section 56.
- **Tests**: `decimal-written-with-exponent` in `scripts/decimal-cases.mjs` (120 random numbers; both compilers, x86-64, ARM64), one case each in the suites of the interpreter, the type checker, the JS generator and v1's compilers, and `scripts/extended/decimals.sdev`.

---

### 59. Antigravity — Wave 5: True Win64 x86-64 Runtime PE32+ Native Engine & OCE 2.0 Causal Tolerance / Attribution (2026-12-29)

- **True Runtime Win64 x86-64 PE32+ (`.exe`) Native Compiler (`src/lang-bridge/native/pe.mjs`, `src/lang-bridge/native/codegen-win64.mjs`, `scripts/sdev-native.mjs`)**:
  - Extended `buildPeExecutable()` in `src/lang-bridge/native/pe.mjs` with **Mode A** multi-DLL Import Directory Table + ILT + IAT resolution (`KERNEL32.dll` + `bcrypt.dll`), arbitrary `.rdata` program payload embedding, and two-pass RVA code emission while preserving 100% backwards compatibility for classic static `linkPe()` callers.
  - Built `src/lang-bridge/native/codegen-win64.mjs` (zero external assembler/linker required): allocates a 64 MiB `VirtualAlloc` arena matching Seed VM offsets (`TEXT_BASE = 0x100000`, `HSTACK_BASE = 0x110000`, `VSTACK_BASE = 0x190000`, `CSTACK_BASE = 0x590000`, `CODE_BASE = 0x990000`, `HEAP_BASE = 0xD90000`) and Section 54's `2 mod 4` float-box tagging invariant, executing functions, recursion, closures, `TRY`/`ENDTRY`/`THROW`, lists, dynamic 24-byte Tomes, strings (`split`, `join`, `replace`, 2-byte UTF-8 case folding), SSE2/SSE4.1 `f64` math, polymorphic `BITS` (`0..10`, `13..25`), runtime CLI arguments (`sdev:args` via `GetCommandLineA`), working directory (`sdev:cwd`), Unix time (`sdev:time`), real disk file I/O (`CreateFileA`/`GetFileSize`/`ReadFile`/`WriteFile`/`CloseHandle`), custom exit codes (`sdev:exit:`), stderr (`sdev:err`), and live OS CSPRNG (`sdev:random:<n>` and `random()` via `BCryptGenRandom`).
  - Wired `canCompileWin64` + `linkWin64VmPe` into `scripts/sdev-native.mjs` (`--target windows`), keeping graceful fallback to `evaluateWindowsPeMessages` for opcodes outside `canCompileWin64` (such as `FMATH` trig or `TASK`) and still refusing `sdev:net:` with `NoNetwork`.
- **OCE 2.0 Noisy Causal Tolerance, `oce_why` & `oce_counterfactual_delta` (`lang/stdlib/v2/oce.sdev`, `src/lang/builtins/oce.ts`, `public/sdev-interpreter.py`, `scripts/classic/v1-names.txt`)**:
  - Added bounded sensor-noise tolerance (`oce_set_tolerance(m, tol)`, `oce_tolerance(m)`, stored in core arena header `u16` at byte `22`, default `0` so exact mode is unchanged) across contradiction detection, Case-A law consolidation, candidate synthesis, and entity splitting.
  - Added `oce_why(m, e, p, names)` returning human-readable causal attribution for `(e, p)` (including `unless` exception overrides and resting inertia) and `oce_counterfactual_delta(m, e, p, v, target_e, target_p, ticks)` computing Pearl's Individual Treatment Effect ($Y_{t+k}(\text{do}(e.p=v)) - Y_{t+k}(\text{factual})$) inside Sandbox Slots 1–3 without mutating OSG.
  - Re-embedded `public/sdev-interpreter.py` (`embed-ai-dialect.mjs`), `src/lang-bridge/extended/classic-library.mjs` (`embed-extended.mjs`), and rebuilt `bin/sdev.mjs` + `extension/interpreter/*` (`build-cli.mjs`).
- **Tests & Gates Verified**:
  - `scripts/test-native-pe.ts`: **`24/24` passed** (including recursive `fib(20) === 6765`, SSE2 `fsqrt`, Tome fields, Cyrillic UTF-8 case folding, live post-compile `GetCommandLineA` args, post-compile `CreateFileA` disk read/write, and fresh `BCryptGenRandom` CSPRNG across runs).
  - `npm run test:oce-parity`: **`10/10` passed** (`41/41` checks identical across v2 Seed VM, Browser TS v1, `!#ai`, Python, **and native Windows PE32+ `.exe`**).
  - `npm run test:python-parity` (**`21/21`**), `npm run typecheck` (**`0` errors**), `npm run test:cortex-integration` (**`161/161`**), `npm run test:classic` (**`164/164` + `5785/5785`**), `npm run test:inside` (**`17/17`**, `323` programs), `npm run test:expansion` (**`54/54`**), `npm run test:docs-cells` (**`0` newly broken**).

---

### 60. Antigravity — Wave 6: Complete Win64 PE32+ Opcode Parity (`FMATH`, `S2F`, `TASK`), Time-Travel OCE Law Synthesis & Reference Docs (2026-12-29)

- **Complete Non-Network Seed VM Opcode Coverage in Win64 PE32+ (`src/lang-bridge/native/codegen-win64.mjs`, `scripts/test-native-pe.ts`)**:
  - Imported Windows OS `ucrtbase.dll` (`sin`, `cos`, `tan`, `exp`, `log`, `pow`, `strtod`) and `KERNEL32.dll` (`DeleteFileA`, `SetFilePointer`) in `WIN64_DLL_IMPORTS`.
  - Implemented **`0xAE FMATH`** (`fsin`, `fcos`, `ftan`, `fexp`, `flog`, and `fpow` with JavaScript `Math.pow` `NaN`/`±Inf` parity), **`0xC3 S2F`** (`num(text)` sanitizing strictly valid `[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?` prefixes before `ucrtbase!strtod` so `"0x10"` and `"inf"` yield `0.0` while `"2.5e3"` and `"-0.75"` round identically to Section 57's `vm_s2f`), and **`0xC6 TASK`** (40-byte circular doubly-linked coroutine ring saving/restoring `VSTACK`, `CSTACK`, `HSTACK`, `ip`, `sp`, `fp`, `csp`, `hsp`, and task-local storage, enabling Extended v2 `record`/`choice`/`together`/`start`/`channel` programs to compile directly into standalone `.exe` binaries).
  - Added live `sdev:stdin` / `sdev:in` (`ReadFile` line reader on `STD_INPUT_HANDLE`), `sdev:append:<path>` (`OPEN_ALWAYS` + `SetFilePointer(..., FILE_END)`), and `sdev:rm:<path>` (`DeleteFileA`).
- **Time-Travel Debugger OCE Causal Law Synthesis & Mid-Step Interventions (`src/studio/why.ts`, `src/studio/runner.ts`, `src/components/ide/TimeTravelDebugger.tsx`, `scripts/test-why.ts`)**:
  - Added `discoverTraceLaws(steps, tolerance)` in `src/studio/why.ts`, feeding deduplicated numeric variable trajectories from Chrono traces through the 64 KB Ontological Causal Engine (`oce.ts`) to synthesize multi-variable transition laws (`oce_describe`), causal explanations (`oce_why`), and sequence generator forecasts (`oce_sequence_rule` / `oce_sequence_next`), surfaced via the new **OCE Laws** button in `TimeTravelDebugger.tsx`.
  - Extended `Intervention` (`afterEventCount?: number`) and `runWhatIf(..., { atEventCount })` so users can intervene either on a variable's initial value (`started as`) or mid-execution at the currently scrubbed Time-Travel step (`became @ step k`).
- **Language Reference & Internals Documentation (`docs/04-ai-and-causal-engine/oce-library-reference.md`, `docs/06-compiler-and-internals/zero-host-native-and-pe.md`, `docs/06-compiler-and-internals/compiler-and-vm-internals.md`)**:
  - Added a self-contained runnable Scenario 3 `sdev` cell and function reference for `oce_set_tolerance`, `oce_tolerance`, `oce_why`, and `oce_counterfactual_delta` in `oce-library-reference.md`, and documented the multi-DLL Win64 PE32+ runtime VM architecture in `zero-host-native-and-pe.md` and `compiler-and-vm-internals.md`.
- **Tests & Gates Verified**:
  - `scripts/test-native-pe.ts`: **`30/30` passed**
  - `scripts/test-why.ts`: **`34/34` passed**
  - `npm run test:ide-loading`: **`PASS`** (editor initial bundle excludes engines and optional tools)
  - `npm run test:oce-parity`: **`10/10` passed** (`41/41` checks identical across v2 Seed VM, Browser TS v1, `!#ai`, Python, and standalone Win64 PE32+ `.exe`)
  - `npm run typecheck`: **`0` errors**
  - `npm run test:docs-cells`: **`0` newly broken** (`884/1050` runnable, including the new OCE 2.0 Scenario 3 cell)

---

### 61. Antigravity — Wave 7: Win64 PE32+ SIMD Vector Lanes (`BITS 11`), 5-Runtime Strided N-D Tensor Engine & Seed VM Time-Travel Debugger (2027-01-01)

- **Win64 PE32+ `BITS 11` 8-Lane Vector Engine & Shortest Round-Trip Float Formatting (`src/lang-bridge/native/codegen-win64.mjs`, `scripts/test-native-pe.ts`)**:
  - Implemented `BITS 11` (`fn_lanes`, `fn_lane_at`, `fn_lane_f`, `fn_lane_two_f`, `fn_lane_int`, `fn_lane_x`) in `codegen-win64.mjs` supporting all elementwise vector ops (`+`, `-`, `*`, `/`, `min`, `max`, `+k`, `*k`, `a + b*k`, `fill`) and 8-lane pairwise `f64` reduction trees (`sum`, `dot`, `min`, `max`) matching `seed.wat` `$lanes` bit-for-bit (`1000 × 0.1 === 99.99999999999977`).
  - Upgraded `fn_f2s` in `codegen-win64.mjs` to exact IEEE-754 shortest round-trip ECMAScript decimal formatting via `ucrtbase!_ecvt_s` (`prec = 1..17`) verified with `ucrtbase!strtod`, matching `sdev-vm.c` `float_text` across normal, scientific (`point > 21 || point < -5`), and subnormal doubles.
- **33-Function Strided N-D Tensor Engine Across All 5 Runtimes (`lang/stdlib/v2/tensor.sdev`, `lang/stdlib/v2/ml.sdev`, `src/lang/builtins/tensor.ts`, `src/lang/builtins/core.ts`, `public/sdev-interpreter.py`, `scripts/classic/v1-names.txt`)**:
  - Authored `lang/stdlib/v2/tensor.sdev` in pure `#!sdev v2` (`[shape, strides, offset, data, is_contig]`) with `_lanes` (`BITS 11`) hardware acceleration on contiguous fast paths, zero-copy strided views (`tensor_transpose`, `tensor_slice_axis`, contiguous `tensor_reshape` with `-1` inference), NumPy right-aligned broadcasting (`tensor_add`, `tensor_sub`, `tensor_mul`, `tensor_div`), 8-lane pairwise reductions (`tensor_sum`, `tensor_mean`, `tensor_min`, `tensor_max`, `tensor_dot`), and 2-D / 1-D / batched N-D `tensor_matmul` with batch broadcasting.
  - Added `lang/stdlib/v2/ml.sdev` (`tensor`, `zeros`, `ones`, `matmul`, `relu`, `sigmoid`, `softmax`, `mse`, `cross_entropy`) for `#!sdev v2` Seed VM & Win64 `.exe`, while preserving `lang/stdlib/ml/*.sdev` 100% compatible with the v1 ML stdlib harness (`scripts/test-ml-stdlib.ts`: `20/20` green).
  - Ported all 33 `tensor_*` functions as contiguous `Float64Array`-backed host built-ins in `src/lang/builtins/tensor.ts` (with `SDEV_TEXT_HOOK` formatting) and `public/sdev-interpreter.py`, registered in `scripts/classic/v1-names.txt`, and re-embedded `sdev-interpreter.py`, `classic-library.mjs`, and `bin/sdev.mjs`.
- **Seed VM Time-Travel Debugger, `"Why?"`, `"What If?"` & `"OCE Laws"` for `#!sdev v2` Programs (`src/studio/v2-chrono.ts`, `src/components/ide/TimeTravelDebugger.tsx`, `scripts/test-v2-chrono.ts`)**:
  - Created `src/studio/v2-chrono.ts` (`traceV2ChronoAsync`, `runV2WhatIfAsync`), instrumenting `#!sdev v2`, Extended `#!sdev v2` (`record`, `choice`, `match`), and Classic Extended (`forge` + `record`) programs for real execution on the WebAssembly Seed VM (`runWasm`), with automatic `opaqueIds` probe downgrade for non-`show` records and live `tensor_format` Memory Inspector previews.
  - Wired `TimeTravelDebugger.tsx` via lazy `import('@/studio/v2-chrono')` (removing the disabled `#!sdev v2` warning banner while keeping `test:ide-loading` green), unlocking step scrubbing, Call Stack, Live Lens, Prism AST, `"Why?"` lineage, initial & mid-loop `"What If?"` overrides, and `"OCE Laws"` synthesis for v2 files.
- **Reference Documentation (`docs/04-ai-and-causal-engine/tensor-library-reference.md`, `docs/05-ide-and-tooling/ide-and-debugging-tools.md`, `docs/06-compiler-and-internals/zero-host-native-and-pe.md`)**:
  - Added `tensor-library-reference.md` with runnable `#!sdev v2` and classic `sdev` notebook cells, and updated `ide-and-debugging-tools.md` and `zero-host-native-and-pe.md`.
- **Tests & Gates Verified**:
  - `scripts/test-native-pe.ts`: **`32/32` passed**
  - `scripts/test-tensor-parity.ts`: **`11/11` passed** (byte-for-byte identical across v2 Seed VM, Browser TS `Float64Array`, `!#ai` TS, `!#ai` Python, Standalone Python, and Win64 PE32+ `.exe`, plus `ml/tensor.sdev` on Seed VM & Win64 `.exe`)
  - `scripts/test-v2-chrono.ts`: **`15/15` passed**
  - `scripts/test-why.ts`: **`34/34` passed**
  - `npm run test:ide-loading`: **`PASS`**
  - `npm run test:oce-parity`: **`10/10` passed**
  - `npm run test:python-parity`: **`21/21` passed**
  - `npm run test:inside`: **`17/17` passed** (`323` programs)
  - `npm run test:classic`: **`164/164` + `5785/5785` passed**
  - `scripts/test-extended-tests.ts` & `embed-extended.mjs --check`: **`45/45` passed**
  - `npm run test:expansion`: **`54/54` passed**
  - `npm run typecheck`: **`0` errors**
  - `npm run test:docs-cells`: **`0` newly broken** (`886/1052` runnable, including the 2 new runnable cells in `tensor-library-reference.md`)

---

### 62. Antigravity — Wave 8: 100% Seed VM Opcode Coverage in Win64 PE32+ (`0xB2 HTTPGET` via `WININET.dll`) & 5-Runtime Reverse-Mode Autograd / Adam Engine (2027-01-01)

- **100% Seed VM Bytecode Opcode Coverage in Win64 PE32+ (`src/lang-bridge/native/codegen-win64.mjs`, `scripts/sdev-native.mjs`, `scripts/test-native-pe.ts`)**:
  - Imported `WININET.dll` (`InternetOpenA`, `InternetOpenUrlA`, `InternetReadFile`, `InternetCloseHandle`) and `KERNEL32.dll` (`Sleep`, `GetTickCount64`) into `codegen-win64.mjs`.
  - Implemented **`0xB2 HTTPGET`** (`op_http_get` / `fn_http_get`), streaming arbitrary-size `http://` and `https://` responses directly onto the 4-byte-aligned 64 MiB bump heap without fixed buffer caps — completing **100% of all Seed VM bytecode opcodes (`0x01`–`0xFF`)** in the zero-dependency Win64 x86-64 native runtime compiler.
  - Added `sdev:net:k` (`"h"`), `sdev:net:n` (`GetTickCount64` monotonic elapsed ms), and `sdev:net:w<ms>` (`Sleep(ms)`) so task timers work natively in `.exe`, while keeping `NoNetwork` only for raw non-blocking POSIX TCP/TLS socket virtual paths (`sdev:net:c`, `sdev:net:l`, `sdev:net:f`).
- **22-Function Reverse-Mode Autograd & Adam Optimizer Across All 5 Runtimes (`lang/stdlib/v2/autograd.sdev`, `src/lang/builtins/autograd.ts`, `src/lang/builtins/core.ts`, `public/sdev-interpreter.py`, `scripts/classic/v1-names.txt`)**:
  - Authored `lang/stdlib/v2/autograd.sdev` in pure `#!sdev v2` over `lang/stdlib/v2/tensor.sdev` (`BITS 11` SIMD tensors) with an amortized capacity-doubling operation tape (`ag_reset`, `ag_param`, `ag_const`, `ag_value`, `ag_grad`, `ag_zero_grad`, `ag_backward`), NumPy broadcast gradient un-reduction (`ag_add`, `ag_sub`, `ag_mul`, `ag_scale`), 2-D SIMD matrix-multiply backprop (`ag_matmul`: `dA = dOut @ B^T`, `dB = A^T @ dOut`), overflow-safe activations (`ag_relu`, `ag_sigmoid`, `ag_tanh`), losses (`ag_sum`, `ag_mean`, `ag_mse`, `ag_softmax_ce`), and stateful `ag_sgd_step` / `ag_adam_init` / `ag_adam_step` optimizers.
  - Mirrored all 22 `ag_*` functions as `Float64Array`-backed host built-ins in `src/lang/builtins/autograd.ts` and `public/sdev-interpreter.py`, registered in `scripts/classic/v1-names.txt`, and re-embedded `sdev-interpreter.py`, `classic-library.mjs`, and `bin/sdev.mjs`.
- **Reference Documentation (`docs/04-ai-and-causal-engine/tensor-library-reference.md`, `docs/06-compiler-and-internals/zero-host-native-and-pe.md`)**:
  - Documented the 22-function Autograd & Adam API with a runnable `#!sdev v2` notebook cell in `tensor-library-reference.md` and updated `zero-host-native-and-pe.md`.
- **Tests & Gates Verified**:
  - `scripts/test-native-pe.ts`: **`35/35` passed** (including live runtime `http_get` against a local Node HTTP server via `WININET.dll` + `Sleep`/`GetTickCount64` verification)
  - `scripts/test-autograd-parity.ts`: **`9/9` passed** (byte-for-byte identical gradients, broadcast un-reduction, softmax cross-entropy, and 180-step 2-layer XOR MLP Adam training across v2 Seed VM, Browser TS `Float64Array`, `!#ai` TS, `!#ai` Python, Standalone Python, and standalone Win64 PE32+ `.exe`)
  - `scripts/test-tensor-parity.ts`: **`11/11` passed**
  - `scripts/test-ml-stdlib.ts`: **`20/20` passed**
  - `scripts/test-v2-chrono.ts`: **`15/15` passed**
  - `npm run test:ide-loading`: **`PASS`**
  - `npm run test:python-parity`: **`21/21` passed**
  - `npm run test:classic`: **`164/164` + `5785/5785` passed**
  - `npm run typecheck`: **`0` errors**
  - `npm run test:docs-cells`: **`0` newly broken** (`887/1053` runnable, including the new Autograd cell)
### 63. Claude — `main` (5.3.1) Merge Reconciliation Note (recorded 2026-12-29)

- **What met**: `main` had made every value of the virtual machines 64 bits wide (cells of 8 bytes, tome entries of 16, `PUSH_I64`, `host_say_i64`), and had brought shapes, new bare-metal backends (ARM64 and RISC-V), low-level built-ins and `sin`, `exp`, `pow` … to the last digit natively. This branch had built everything of sections 29 to 58 on 32-bit cells.
- **Rule of the merge**: `main`'s layout, this branch's features in it. `seed.wat`, `sdev-vm.c`, `oracle/compile.mjs`, `codegen.sdev`, `codegen-x64.mjs`, the native runtimes and both ARM translators hold both sides now. Where both had written the same thing (which values are texts or decimals, the text of a decimal, `num`), this branch's version stayed, because it covers more.
- **Memory of the seed VM**: texts at `0x100000`, handlers `0x110000`, values `0x190000`, calls `0x990000`, heap `0x1990000`. A place is 32 bits, extended with its sign; `$place` / `vm_place` says whether a cell can be one.
- **`<=` and `>=` of decimals** are false when a side is no number, as in JavaScript (`main`'s rule): `FLE`, `FGE`, and `BITS` 26 and 27 where the type is not known, on every engine.
- **`exact`, `clamped` and `wrapped`** stop at 64 bits, where a number now ends. `wrapped` is a plain calculation. v1 calculates past 2^53 with decimals, as it always did.
- **Lists of words** (`_bytes`, `_move`, `_lanes`, `_paint`) have 64 bits in each item on the virtual machines too, so the libraries take the same way everywhere (`_low(0 - 1) > 0` is true on every engine).
- **Bare metal** works out arguments from left to right, as the other engines do (`inOrder` in `codegen-baremetal.mjs`; the case `left-to-right`).
- **`codegen_x64.sdev`** knows `PUSH_I64`.
- **Shapes with types**: a program with records, tasks … can use shapes and the libraries `alloc.sdev` and `irq.sdev`. `linkTyped` in `prelink.mjs` turns shapes into `peek` and `poke` before the types are looked at; use it instead of `expandWithLines` in front of `lowerExtended`. v1 programs with records have no shapes and no low-level functions yet, and say so.
- **Tests from `main` changed**: `float-lib` calls `fsin` … (`sin` is a name of native programs only, so it failed there too); the QEMU calls have `-nic none`; `test-classic-v1.ts` leaves out the cells marked `sdev v2`. `test:cortex` needs a folder `lang/cortex/examples/scratch`.
- **`F2S`** is `0xAF` with an operand. `0xBB`, which 5.2 and 5.3 wrote, still runs.
- **Rebuilt**: the seed VM, the driver, `extended/runtime.mjs`, `bin/` with `sdev-vm`, `sdev-zero/bin/sdev`, the extension's copies, the ultimate reference. `public/downloads/` is still 5.3.1: it changes with the next `node scripts/release.mjs`.
- **By hand**: `runtime-arm64.s` was changed next to its C source without a compiler (as in section 56), so `node scripts/build-runtime-arm64.mjs --check` calls it stale where an ARM64 GCC is installed.

### 64. Copilot — Merge Conflict Resolution (2027-01-01)

- **Resolved**: preserved both tensor/autograd and low-level builtin registration in `src/lang/builtins/core.ts` and the Python runtime; regenerated `classic-library.mjs`, `bin/sdev.mjs`, and the extension copies from their source files. Kept both branches' coordination entries.
- **Test portability**: normalized CRLF before comparing the classic-to-`!#ai` translation in `test-lowlevel-parity.ts`; the fixtures are CRLF on Windows.
- **Gates**: low-level parity **57/57**, Python parity **21/21**, tensor parity **11/11**, autograd parity **9/9**; generated artifact checks and Node/Python syntax checks pass.
- **Still failing outside these conflicts**: `npm run typecheck` reports `chronoTruncated` missing from `StudioRunResult` at `src/studio/v2-chrono.ts:898` and `:1231`.

---

## Recommended Next Tasks Queue (For Claude & Antigravity)

1. **Unify `src/lang-bridge/extended/` + `lang/compiler/typecheck.sdev` + `Cortex`**:
   - Claude's `extended/` already delivers `record`, `choice`, exhaustive `match`, `needs`/`fails`, `layer`, refinement `type`s, and `once` ownership lowering to canonical v2! Next, document `extended/` in `docs/02-language/v2-prism-guide.md`, port `extended/`'s lowering pass to pure `.sdev` (so `sdev-vm` zero-host runs Extended v2 without Node!), and reconcile `typecheck.sdev` annotations (`set x: number to 1`) with `extended/parser.mjs` so there is one unified typed v2 grammar.
2. **Phase 1 — Seed VM v3 (`Value64` NaN-Boxing + Mark-Sweep GC + $O(1)$ Robin-Hood Tomes + Capacity Lists + Wide 32-Bit Jump/Slot Opcodes)**:
   - Eliminates heap float-boxing leaks, removes the 256-global / ±32 KiB jump / 64 KiB `CLOSURE` ceilings, upgrades Tomes from $O(N)$ linear scan to $O(1)$ hash lookup, upgrades Lists to $O(1)$ amortized append, and unifies 64-bit numeric parity across WASM, C VM, x86-64, and ARM64.
3. **Phase 3 — True Runtime Win64 ABI Native Codegen, Mach-O/RISC-V, Real WASI 0.2 Canonical ABI & Real WebGPU/FFI**:
   - Emit full Win64 ABI machine code (`rcx, rdx, r8, r9` + shadow space + `KERNEL32.dll` runtime helpers) into `pe.mjs`'s `opts.textBytes` so interactive `input()`, `args()`, `read_file()`, and `write_file()` run natively at runtime in `.exe` binaries.
   - Rewrite `lang/stdlib/webgpu.sdev` from invalid pseudocode into valid Prism v2 and wire `__wgpu_*` in `wasm-runtime.ts`.
   - Replace `src/lang/runtime/wasi-component.ts`'s single-expression `f64` stub with a standards-compliant WASI 0.2 Component (`\0asm\x0d\x00\x01\x00` + Canonical ABI).


## Website tools wave — 2026-12-31 (Lovable)

- Added lazy global Spotlight (`src/components/search/Spotlight.tsx`, `search-data.ts`) and site-wide assistant mounting (`src/components/site/SiteTools.tsx`, `src/lib/site-tools.ts`, `src/App.tsx`). Search covers pages, docs, starters, live community work, theme/language actions and active IDE commands; Ctrl/Cmd+K does not replace Ctrl/Cmd+P.
- Reworked `SdevChatbot.tsx`: contextual prompts, Markdown, Stop/Regenerate/New chat/session history, opt-in file attachment, explicit snippet actions and an isolated disposable worker (12-second limit, agent disabled, no host permissions). Provider/model configuration stays unchanged. Fixed `sdev-chat` validation to accept bounded user/assistant history and reject system messages; deployed this function.
- Added four verified extended-v2 showcase programs and a homepage feature library (`src/data/language-showcase.ts`, `NewLanguageFeatures.tsx`). Docs has session bookmarks and Ask about this guide; existing filters now use URL parameters. Explore adds sorting/copy actions and uses paginated server-filtered community queries. IDE has global search/assistant triggers, contextual command/import events and searchable templates.
- Saving across reloads remains BLOCKED: `lov_database--migration` fails before SQL because Drizzle parses the auto-generated `drizzle/migrations/meta/README.md` as JSON. The protected-file layer refused moving this README. No database changes applied and no journal/snapshots altered. Preferences, recents and chat history are explicitly session-only; no new browser persistence workaround.
- Fixed an existing typed-array BlobPart compile error in `CompilerPanel.tsx` by copying the bytecode into an ArrayBuffer-backed Uint8Array. No compiler/runtime source or generated artifacts changed; release version unchanged.
- Checks passed: `test:site-tools`, `test:language-showcase` (all four outputs), `test:ide-loading`, Deno sdev-chat check/request test, current application build. Python Playwright: eight full desktop/mobile checks; four Stop/Regenerate/history/terminal-error checks; real deployed assistant reply. AI recovery checks used stubbed responses; the live reply did not.

## IDE layout repair — 2026-12-31 (Lovable)

- `src/components/ide/IdeTitleBar.tsx`: separate menu/command and action rows below wide-desktop size; wrap action groups without shrinking controls; keep language, runtime and dock controls available on phones. Wide desktops retain a compact single row.
- `src/components/site/SiteTools.tsx`: omit the redundant floating search/assistant pill inside `/ide`; existing header triggers and keyboard shortcut remain available, leaving the console and status bar unobstructed.
- `src/pages/IDE.tsx`: contain the mobile workspace drawer within the workspace below the header and add an explicit close button; no execution or language logic changes.
- Checks: Python Playwright at 1334×901, 1130×768, 1280×1800, 1536×960 and 390×844 verifies toolbar bounds, hit targets, no overlaps, mobile drawer dismissal, export menu and assistant opening. Screenshots reviewed at 1130 and 390 widths. `test:ide-loading`, `test:site-tools` and current application build pass. No language artifacts rebuilt.

## Worker build repair — 2026-12-31 (Lovable)

- `vite.config.ts` now emits ES module workers. Vite's default IIFE worker output cannot bundle the assistant code-testing worker's dynamically imported execution engines and failed before generating the app.
- Checked both actual worker creation paths: assistant code testing (`test-code.ts` / `assistant-test.worker.ts`) and local AI (`browser-brain.ts` / `browser-brain.worker.ts`); both request module workers and share this build configuration. Desktop builds also use this configuration. The Worker text in `featured.ts` is example code, not an application worker.
- `bun run build:dev` passes after the fix (previously reproduced the IIFE/code-splitting error). No provider settings, permissions or language execution behavior changed.

## Google sign-in and No-Syntax repair — 2027-01-01 (Lovable)

- Self-hosted `sdev.codes` / `www.sdev.codes` use the existing client's direct Google OAuth only when its configured API origin is `https://api.sdev.codes`. Managed Cloud/preview sign-in stays on the Lovable helper. Return stays on public `/auth?next=…`; authenticated navigation comes from AuthContext, not an unconditional redirect. Owner must rebuild/redeploy the separate frontend against their own public API settings; no server credentials changed.
- Added a visible No-Syntax reread-and-run action without changing the selected engine. v2 and self-hosted interpreter no longer skip non-English intent; personal dialects still bypass AI. Understanding receives the selected v1/v2 target. Known multilingual words use offline rules; unknown sentence heads stay unresolved for AI, not silent bare expressions. Suspicious drafts cannot win AI scoring simply because they parse or be stored as successful readings. Bumped understander cache version to u10.
- Website AI remains opt-in and checks the existing session before invoking the protected function; missing sign-in gets a catalogued message in all five languages and stops before misleading compiler errors. No endpoint/model/permissions changes.
- Added `test:login-understander`. Passed agent (68), documented understander programs, messages (3686), IDE loading, and Python Playwright No-Syntax runs on v1, VM, v2, Self·Int and Self·v1; normal v2 foreign intent reaches sign-in guidance. Controls stay visible/clickable at 1280, 1536 and 390 widths, and managed Google initiation remains intact. Full Google account completion and a live AI reading of the screenshot remain unverified; no release artifacts rebuilt.

## IDE follow-up and self-hosted login diagnosis — 2027-01-01 (Lovable)

- Confirmed the deployed `sdev.codes` bundle includes the new login branch but embeds Cloud API settings, so it still invokes the managed broker. The owner's `api.sdev.codes/auth/v1/authorize` returns HTTP 530 / Cloudflare 1033. Added a self-hosted configuration guard instead of falling through to `/~oauth`; restore the tunnel and rebuild the separate copy with its public API settings. No credentials or provider settings changed.
- Toolbar buttons now show the selected default, synchronized with Settings; Settings and the status bar explain the active-file runtime override. A file header or compiled classic features still choose the required compiler. No syntax headers are silently rewritten.
- No-Syntax shows progress and catches reader failures; unresolved readings stop before compilation, file caching and success toasts. Fixed the missing-session boolean precedence. Added a five-language incomplete-reading diagnostic.
- Browser AI switches expose checked state and start preparation when enabled; unsupported adapters can be retried without reusing a resolved-null promise. Explicit hardware guidance distinguishes an enabled preference from a usable GPU. Micro-brain cache is labeled rules rather than a ready generative model.
- Fixed pre-existing `StudioRunResult` mismatches: optional trace-truncation flag, v2 runtime tag and empty UI/web states in the v2 Chrono results. Chrono suite passes 15/15.
- Python Playwright verifies changed selections, runtime overrides, browser AI switches/retry guidance, Bulgarian No-Syntax on v2, screenshot prose failure without a successful cache, phone/desktop controls, and the misconfigured self-hosted login guard. Real signed-in `sdev-agent` calls and `understandAsync` translated the screenshot guessing game with no unresolved lines. Interactive guessing-game execution, full Google account completion and GPU model inference remain unchecked.
- No language release artifacts or MCP source changed. The pre-existing generator-owned MCP diff was left out of this request's commit.

## Shared Cloud Google sign-in correction — 2027-01-01 (Lovable)

- Owner confirmed `sdev.codes` must keep the existing Lovable Cloud backend/accounts, not move to the separate API server. Removed the guard's incorrect rejection of that configuration.
- The installed Cloud Auth SDK supports `oauthBrokerUrl`; external `sdev.codes` / `www.sdev.codes` with this project's Cloud origin now use `https://web.sdev.codes/~oauth/initiate`, preserving SDK state checks and a public same-origin `/auth?next=…` return. Hosted/preview entries still call the generated Lovable helper. The existing direct OAuth branch is restricted to the explicitly configured own `api.sdev.codes` server; no direct Cloud OAuth call was added.
- Google was already enabled; social-auth configuration confirmed it and made no repository changes. Read-only auth settings show neither external domain on the return allow-list. The real hosted broker responds `redirect_uri is not allowed` for `sdev.codes`. Owner must add `https://sdev.codes/**` (and `https://www.sdev.codes/**` if used) in Users → Settings → Advanced → Redirect URLs, then redeploy the external frontend. No tool can edit this list, and no API keys or account data were changed.
- `test:login-understander` passes including Cloud selection, own-server isolation, invalid origins and safe return paths; current application build is OK. Python Playwright clicked Google under both external hostnames (serving the actual preview app) and localhost, verified hosted/local handler selection, original return path and SDK state. Handler responses were stubbed to stop before Google; full account completion is still blocked by the return allow-list and external redeployment.

## Linux Google login — 2027-01-02 (Lovable)

- Owner requested api.sdev.codes for the Linux site. Added server.sdev.codes to direct own-server OAuth selection when configured with that exact HTTPS API origin; excluded this Linux hostname from the shared Cloud broker. Existing sdev.codes/web.sdev.codes Cloud behavior stays unchanged. No account data, credentials or hosted provider configuration changed.
- Updated deployment comments and login regression tests for Linux origin isolation and public same-origin return. The separate Linux build must keep its own API URL/public key and be redeployed by its owner.
- Checks: test:login-understander and current build pass. Python Playwright checks the running Auth page and browser-loaded helper; the real api.sdev.codes authorize endpoint returns 302 to Google with api.sdev.codes/auth/v1/callback and server.sdev.codes/auth as the requested return. Full Google account completion and external redeployment remain unverified.

## Linux Google login confirmed working — 2027-01-02 (Lovable)

- Owner confirmed Google sign-in now completes on the deployed Linux site (server.sdev.codes) using api.sdev.codes as the login server. No repository, credential or provider configuration changed in this step.
- Remaining Linux hosting work: local file/object storage off Lovable Cloud, and moving the assistant/understander AI functions onto the own server with the owner's AI key. The `authenticator` role clean-up and the `GOTRUE_JWT_DEFAULT_GROUP_NAME` setting are already in place.
