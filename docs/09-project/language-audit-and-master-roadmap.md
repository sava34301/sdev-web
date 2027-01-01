# Exhaustive Technical Evaluation of `sdev` (`v5.1.0`): Comparative Language Analysis, Forensic Audit & Master Roadmap

This report provides an unfiltered, code-verified architectural evaluation of the **`sdev` programming language (`v5.1.0`)** across its entire repository: its six surface syntaxes, five execution runtimes, self-hosted compiler fixed points, native binary emitters, WASI exporter, personal dialect engine, AI code understander, hardware transpiler, ML/GPU stack, and Ontological Causal Engine (OCE).

Every claim below is grounded directly in the actual implementation files of this workspace rather than marketing summaries.

---

## 1. Baseline Architecture: What `sdev` Actually Is Today (and Where It Genuinely Excels)

Before examining where other programming languages surpass `sdev` and what must be fixed, an accurate engineering assessment must separate **`sdev`'s genuine technical achievements** from its current bottlenecks and unfinished subsystems.

### 1.1 The Six Surface Syntaxes & Five Execution Tracks

Today, `sdev` is not a single grammar with a single compiler; it is a multi-surface language family feeding multiple execution engines ([executor.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/executor.ts#L69-L220), [compiler-and-vm-internals.md](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/06-compiler-and-internals/compiler-and-vm-internals.md#L6-L22)):

```mermaid
flowchart TD
    subgraph Surfaces["6 Surface Syntaxes"]
        S1["v1 Classic / Mystic (forge, conjure, :: / ;;)"]
        S2["v2 Prism (#!sdev v2: set, to, if/end, say)"]
        S3["Cortex 0.1 (#!sdev cortex: fn, let/var, Result, effects)"]
        S4["Personal Dialects (#!dialect: .sdev word/style specs)"]
        S5["Syntax-Free Understander (rules -> memory -> local/online AI)"]
        S6["sdev:ai (!#ai compact brace dialect) & board Hardware DSL"]
    end

    subgraph Frontends["Translation & Pre-Flight Layer"]
        F1["Dialect Canonicalizer (canonicalize.ts / dialect.sdev)"]
        F2["26-Language Keyword Translator (translator.sdev)"]
        F3["Understanding Agent (understander.sdev + brain.sdev)"]
        F4["Cortex Type/Effect Checker & v2 Lowering (src/lang/cortex/)"]
        F5["Hardware Transpiler (transpile.ts -> Arduino .ino C++)"]
    end

    subgraph Runtimes["5 Execution Runtimes & Native Backends"]
        R1["v1 TS Tree-Walk & Bytecode VM (interpreter-core.ts / vm.ts)"]
        R2["Standalone Python v1 Interpreter (sdev-interpreter.py)"]
        R3["Self-Hosted v2 Compiler (codegen.sdev) on 32-bit Seed VM (seed.wat / sdev-vm.c)"]
        R4["Native Assembly Backends (codegen-x64.mjs / arm64.mjs / codegen-aarch64.mjs)"]
        R5["Windows PE & WASI Exporters (pe.mjs / wasi-component.ts - currently stubs)"]
    end

    S4 --> F1 --> S2
    S5 --> F3 --> S2
    S6 --> F3
    S6 --> F5
    S3 --> F4 --> S2
    S1 --> F2 --> R1
    S1 --> R2
    S2 --> F2 --> R3
    S2 --> R4
    S2 --> R5
```

### 1.2 Where `sdev` Genuinely Innovates

There are five areas where `sdev` implements ideas that most mainstream languages do not offer out of the box:

1. **Verified Self-Hosting Byte-Identical Fixed Points**:
   - The v2 compiler ([codegen.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/compiler/codegen.sdev)), the v1 compiler ([v1_self.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/compiler/v1_self.sdev)), and the Cortex Phase-1 compiler ([cortexc.v2.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/cortex/compiler/cortexc.v2.sdev)) are written in `sdev` and verified to self-compile to byte-identical Stage-1/Stage-2/Stage-3 outputs on a tiny, auditable 1,680-line WebAssembly Text stack VM ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat)) and a 2,064-line zero-Node C VM ([sdev-vm.c](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/sdev-vm.c)).
2. **Bidirectional Personal Dialects & Lossless Multi-View Editing**:
   - Users can remap keywords, block delimiters, assignment styles, and custom operators via data-only `.sdev` dialect specs ([canonicalize.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/dialect/canonicalize.ts)) with `#⟨sdev⟩` FNV-1a file signatures, while [blocks.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/views/blocks.ts) and [inside.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/views/inside.ts) round-trip 2,200+ repository files byte-for-byte between text, dialect, and live visual "Inside the app" views.
3. **Local-First Syntax-Free Intent Understanding (`asWritten()` Guarantee)**:
   - Valid `sdev` bypasses AI completely; non-canonical beginner pseudocode passes through deterministic rules and learned user vocabulary first, escalating to in-browser WebLLM or local Ollama before any optional cloud model ([executor.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/executor.ts#L201-L220)).
4. **Capability-Declared Sharing (`needs` Header)**:
   - Shared programs declare `// needs net, files` in comments and are gated both statically and at runtime before host calls execute ([permissions.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/permissions.ts)).
5. **Integrated Browser-to-Bare-Metal Learning Environment**:
   - Combining notebooks (`.sdevbook`), a Time-Travel Debugger, a 30-board Arduino simulator, a `libc`-free Linux x86-64/ARM64 ELF backend, an AArch64 bare-metal QEMU `virt` backend ([codegen-aarch64.mjs](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/codegen-aarch64.mjs)), and the 64 KB weightless Ontological Causal Engine ([oce.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/stdlib/v2/oce.sdev)) in one zero-install web app is a genuinely ambitious vertical integration.

> [!IMPORTANT]
> **Why Other Languages Still Outperform `sdev` Today:** A programming language is ultimately judged by its **semantic soundness, memory model, type guarantees, runtime performance, asymptotic data-structure complexity, concurrency model, Unicode correctness, module hygiene, native ABI fidelity, and ecosystem reliability**. Across those core dimensions, `sdev` currently carries bootstrap-era shortcuts (no garbage collector, $O(N)$ linear-scan dictionaries, $O(N)$ copy-on-append lists, untagged 32-bit stack slots with zero bounds checks, four incompatible integer widths across tracks, ASCII-only case folding, source-paste flat global imports, synchronous fake `async`/`spawn`, and stubbed Windows PE / WASI / WebGPU / FFI layers).

---

## 2. Programming Languages Better Than `sdev` — Exhaustive Domain-by-Domain Analysis (70 Languages)

Below is an unrestricted, technically detailed evaluation of **70 programming languages across 14 domains**, detailing the exact compiler, type-system, runtime, memory, concurrency, and ergonomic mechanisms by which each surpasses `sdev` today.

---

### Category 1: Systems, Bare-Metal & Memory-Safe Native Languages

#### 1. Rust
- **Why it is better than `sdev`**:
  - **Memory Management Without GC or Leaks**: `sdev`'s v2 Seed VM ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L172-L188)), C VM ([sdev-vm.c](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/sdev-vm.c#L110-L130)), and x86-64 native runtime ([runtime.s](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/runtime.s#L103-L139)) use a **leak-only bump allocator** with zero deallocation or garbage collection. Rust achieves deterministic memory reclamation at compile time via **affine ownership, borrowing (`&T`, `&mut T`), and lifetime region inference** with zero runtime GC overhead and zero memory leaks.
  - **Memory & Bounds Safety**: `sdev`'s `LGET`/`LSET` opcodes perform unchecked pointer arithmetic (`arr + 4 + idx * 4`), allowing out-of-bounds indices to corrupt VM call frames or process memory. Safe Rust guarantees **zero buffer overflows, zero use-after-free, zero null-pointer dereferences, and zero data races** (`Send`/`Sync` marker traits).
  - **True Optimizing Codegen**: Rust lowers MIR through LLVM (or Cranelift) with monomorphized zero-cost generics, auto-vectorization (AVX-512/NEON), loop unrolling, inlining, and link-time optimization (LTO), producing binaries 50x–500x faster than `sdev`'s unoptimized stack-machine assembly or boxed-`f64` Seed VM.
  - **Algebraic Types & Trait System**: Sums (`enum`), exhaustive pattern matching, trait coherence, associated types, `Result<T, E>` + `?`, Cargo workspaces, SemVer dependency resolution, and real `no_std` embedded HALs (`embassy`) vastly outclass both Prism v2 and Cortex 0.1.

#### 2. C (ISO C11 / C17 / C23)
- **Why it is better than `sdev`**:
  - **Universal ABI & Zero Hidden Overhead**: Every OS kernel, driver, shared library, and language FFI speaks the C ABI. Indeed, `sdev`'s own zero-host VM ([sdev-vm.c](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/sdev-vm.c)) and ARM64 runtime ([runtime-arm64.c](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/runtime-arm64.c)) had to be written in C!
  - **Exact Data Layout & Unboxed Arithmetic**: C structs, unions, bitfields, fixed-width integers (`int8_t`..`uint64_t`), and unboxed IEEE-754 `float`/`double` arrays execute directly in CPU/FPU registers without allocating an 8-byte heap cell on every single floating-point addition like `sdev`'s `$box_f` ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L208-L211)).
  - **Real Cross-Platform Native Toolchains**: GCC, Clang, and MSVC emit real optimized ELF, Mach-O, and Windows PE32+ binaries across dozens of ISAs, whereas `sdev`'s Windows PE target only scrapes static `say` strings.

#### 3. C++ (C++20 / C++23 / C++26)
- **Why it is better than `sdev`**:
  - **RAII & Deterministic Destructors**: File handles, sockets, locks, and GPU buffers clean up deterministically on scope exit (including stack unwinding); `sdev` v2 lacks even a `finally`/`defer` block in `attempt ... rescue ... end`.
  - **Compile-Time Evaluation & Zero-Cost Generics**: `constexpr`/`consteval`, templates, C++20 `concepts`, `std::span`, move semantics, and SIMD intrinsics let C++ power the real CUDA/cuBLAS/Arduino C++ ecosystems that `sdev`'s `cuda.sdev` and `board` blocks merely wrap or transpile into.

#### 4. Zig
- **Why it is better than `sdev`**:
  - **Explicit Allocator Architecture**: Where `sdev` hardcodes a non-freeing bump pointer, Zig passes `std.mem.Allocator` explicitly—letting any data structure switch seamlessly between `ArenaAllocator`, `GeneralPurposeAllocator` (with leak detection), `FixedBufferAllocator` (for bare metal), or `c_allocator`.
  - **`comptime` Metaprogramming**: Zig replaces generics, macros, and conditional compilation with ordinary Zig code executed at compile time over `type` values—far cleaner and safer than `sdev`'s regex-based dialect/extension string preprocessors.
  - **Built-in Hermetic Cross-Compiler**: `zig build` cross-compiles Zig, C, and C++ out of the box to Windows PE, Linux ELF (musl/glibc), macOS Mach-O, WebAssembly, and freestanding ARM/RISC-V without external binutils or WSL.

#### 5. Ada / SPARK
- **Why it is better than `sdev`**:
  - **Subrange Types & Formal Proof**: Ada allows constrained scalar types (`type Pin_Number is range 0 .. 53;`) checked statically and dynamically, plus SPARK's SMT-backed formal verification proving absence of runtime errors (overflow, division by zero, array out-of-bounds). `sdev`'s hardware DSL (`board`) and AArch64 bare-metal backend lack subrange invariants, interrupt-safe Ravenscar tasking, and fixed-point representation clauses.

#### 6. D
- **Why it is better than `sdev`**:
  - **Tunable Memory Profiles**: Combines ergonomic garbage-collected application programming with opt-in `@nogc`, `@safe`, `scope` lifetimes (DIP1000), and BetterC mode, alongside compile-time function execution (CTFE) and native slice bounds checking—bridging the exact beginner-to-systems spectrum `sdev` aims for, without leaking memory or sacrificing native LLVM/GCC speed.

#### 7. Nim
- **Why it is better than `sdev`**:
  - **Pythonic Readability + Native Speed + ORC/ARC Memory**: Nim proves that an indentation/English-friendly language (very close to `sdev` v2 Prism's readability goal!) can compile to ultra-fast C, C++, Objective-C, and JavaScript with **deterministic ARC/ORC reference counting** (sub-microsecond latency, cycle collection, zero stop-the-world pauses) and **typed hygienic AST macros** (`macro`/`template`) that manipulate typed syntax trees rather than raw line strings like `sdev` dialects.

#### 8. Odin
- **Why it is better than `sdev`**:
  - **Built-in Data-Oriented & Graphics Primitives**: Odin ships native fixed-size vector/matrix math types, swizzling (`v.xyz`), Structure-of-Arrays (`#soa`) slices, endian-specific integers (`i32le`, `u16be`—eliminating manual byte shifting like `sdev`'s `pe_put_u32` and `mem_put_u16`!), and an implicit `context` pointer carrying the active allocator and temp-allocator.

---

### Category 2: Compiled Cloud, Backend & Concurrency-First Languages

#### 9. Go
- **Why it is better than `sdev`**:
  - **Real $M:N$ Preemptive Concurrency**: `sdev` v1's `spawn(fn)` ([misc.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/builtins/misc.ts#L681-L689)) executes synchronously on the caller's thread and v2 has zero concurrency. Go's runtime multiplexes millions of 2 KB growable-stack goroutines across OS threads with asynchronous preemption, typed channels, `select`, and non-blocking netpoll I/O.
  - **Sub-Millisecond Concurrent GC & Hermetic Toolchain**: Go's concurrent tri-color mark-sweep collector reclaims heap memory with <0.5 ms pauses, and `GOOS=windows GOARCH=amd64 go build` produces real, production-grade standalone Windows `.exe`, Linux ELF, and macOS Mach-O binaries in milliseconds—with built-in race detector (`-race`), fuzzing (`go test -fuzz`), CPU/heap profiler (`pprof`), and cryptographic module checksums (`go.sum`).

#### 10. Erlang
- **Why it is better than `sdev`**:
  - **Fault-Tolerant Actor Isolation**: Each BEAM process has its own isolated private heap (garbage-collected independently with zero global stop-the-world pause), communicates solely via immutable message copying, is preemptively scheduled by reduction count (preventing any infinite loop from starving other tasks, unlike `sdev` v1's 1,000,000-iteration hard crash or v2's infinite hang), and supports OTP supervision trees and live hot-code upgrades.
  - **Bit Syntax (`<<Version:4, IHL:4, Payload/binary>>`)**: Declaratively parses and constructs binary protocols and headers in lines where `sdev`'s `bits.sdev` / `mem.sdev` / `pe_x64.sdev` require dozens of manual `% 256` arithmetic calls.

#### 11. Elixir
- **Why it is better than `sdev`**:
  - **Clean `do ... end` + `|>` Syntax Done Right**: Elixir shares `sdev` v2 Prism's love for `end`-delimited blocks and the `|>` pipe operator, but backs them with immutable persistent data structures, multi-clause pattern matching, hygienic AST macros (`quote`/`unquote`), protocols, Livebook collaborative notebooks, and `Nx`/XLA GPU tensor compilation.

#### 12. Gleam
- **Why it is better than `sdev`**:
  - **Small, Learnable Grammar + Full Hindley–Milner Soundness**: Gleam keeps its keyword count smaller than `sdev` v2 Prism while delivering complete static type inference, exhaustive algebraic pattern matching, zero `null`/`nothing` crashes, and dual compilation to both Erlang BEAM and JavaScript.

#### 13. Crystal
- **Why it is better than `sdev`**:
  - **English/`end` Syntax With LLVM Native Performance**: Crystal reads almost as naturally as `sdev` v2 Prism (`def`, `if ... end`), yet performs global union type inference (`Int32 | String | Nil`) that statically forces nil-checks and compiles via LLVM to native machine code without `sdev` v2's fragile `@field:name` / `expr_type[0]` type-guessing bugs.

---

### Category 3: Managed Enterprise & Cross-Platform VM Languages

#### 14. Java (JDK 21 / JDK 25)
- **Why it is better than `sdev`**:
  - **World-Class Adaptive JIT & Generational ZGC**: HotSpot profiles live branch/type frequencies, devirtualizes polymorphic calls, performs scalar replacement (escape analysis eliminating heap boxing!), and reclaims terabyte heaps with sub-millisecond pauses—whereas `sdev`'s `seed.wat` is a giant `if (op == 0x...)` switch loop allocating boxed floats forever.
  - **Virtual Threads (Project Loom) & Panama FFM**: Millions of lightweight blocking-style threads and type-safe 64-bit C ABI `MemorySegment`/`Linker` FFI without JNI glue.

#### 15. Kotlin
- **Why it is better than `sdev`**:
  - **Null-Safety, Smart Casts & Multiplatform Reach**: Nullability (`String?` vs `String`) and flow-sensitive smart casts are enforced across the entire language (something `sdev` only partially prototypes in Cortex and the disconnected `typecheck.sdev`), alongside structured concurrency (`CoroutineScope`) and type-safe receiver DSLs (`html { body { ... } }`—cleaner and safer than `sdev`'s global-state HTML tag builtins in `src/lang/stdlib/web.ts`).

#### 16. C# (.NET 9 / .NET 10)
- **Why it is better than `sdev`**:
  - **Reified Value-Type Generics & `Span<T>`**: Unlike `sdev`'s boxed lists where `[1.0, 2.0]` stores 32-bit pointers to 8-byte heap cells, C# `List<double>` and `Span<double>` store contiguous unboxed `f64` arrays in memory with hardware SIMD (`Vector256<double>`), async/await state-machine lowering, LINQ expression trees, and true NativeAOT compilation to Windows PE, Linux ELF, and macOS Mach-O.

#### 17. Scala 3
- **Why it is better than `sdev`**:
  - **Principled Multi-Paradigm Unification**: `sdev` bolts OOP (`essence`/`kind`), FP combinators (`juxt`/`lens_path`), and FOP (`feature`/`refine`) onto separate untyped runtime dictionaries. Scala 3 unifies OOP and FP on a formally proven foundation (Dependent Object Types, `opaque type` zero-cost abstractions, `given`/`using` context parameters, union/intersection types, and direct-style algebraic effects/capabilities).

#### 18. Swift
- **Why it is better than `sdev`**:
  - **Value Semantics + ARC + Compile-Time Actor Data-Race Safety**: Swift's `Array`, `String`, and `Dictionary` are copy-on-write value types (preventing accidental aliasing bugs common in `sdev`'s reference lists/tomes), `String.Character` indexes **real Unicode Extended Grapheme Clusters** (so emoji and Cyrillic never slice mid-byte like `sdev` v2's `substr`), and Swift 6 statically rejects concurrent data races via `actor` and `Sendable`.

---

### Category 4: Web, Scripting & Embeddable Dynamic Languages

#### 19. TypeScript
- **Why it is better than `sdev`**:
  - **Industrial Structural Type System & Tooling**: `sdev`'s entire Web IDE, v1 interpreter, Cortex reference compiler, dialect engine, and CLI are written in TypeScript for good reason: discriminated unions, mapped/conditional/template-literal types, control-flow narrowing, instant incremental LSP rename/find-references/code-actions, and source maps far exceed `sdev`'s 5-capability `sdev lsp` ([lsp.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/tools/lsp.ts#L162-L168)) and disconnected `typecheck.sdev`.

#### 20. JavaScript (ES2026 on V8 / SpiderMonkey / JavaScriptCore)
- **Why it is better than `sdev`**:
  - **Speculative Multi-Tier JITs & Non-Blocking Event Loop**: V8 compiles dynamic code via Sparkplug → Maglev → TurboFan using hidden classes (Shapes) for $O(1)$ property access—whereas `sdev` v2 object field reads (`obj.field`) do an **$O(N)$ byte-by-byte linear string scan** through a tome's entries array on every single field access! JavaScript also provides real non-blocking Promises, `async`/`await`, `fetch`, Streams, Web Workers, and `TypedArray`s.

#### 21. Python
- **Why it is better than `sdev`**:
  - **Consistent Semantics, Unicode Correctness & Ecosystem Depth**: `sdev` includes a large `pyparity` compatibility shim (`py_*` in [track-parity-matrix.md](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/06-compiler-and-internals/track-parity-matrix.md#L117-L246)), yet `pyparity` only works on the v1 track (all `—` gaps on v2 and native!). Real Python provides arbitrary-precision integers everywhere, full Unicode codepoint strings (`"здравей".upper() == "ЗДРАВЕЙ"` and `len("здравей") == 7`), $O(1)$ compact hash dicts, cyclic GC + reference counting, real `asyncio`, C-API buffer protocol (NumPy/PyTorch/SciPy), `pytest`, and 500,000+ PyPI packages.

#### 22. Lua / LuaJIT
- **Why it is better than `sdev`**:
  - **How a Minimal `end`-Delimited VM *Should* Be Engineered**: Lua's entire VM + compiler + generational/incremental GC fits in ~30,000 lines of portable ANSI C (~200 KB binary—smaller than `sdev-vm`), uses a **register-based bytecode VM** (fewer dispatches than `seed.wat`'s stack machine), **tagged values / NaN-boxing** (zero heap allocation for floats!), **$O(1)$ hybrid array+hash tables**, **first-class stackful coroutines**, and in **LuaJIT**, a trace JIT + zero-glue C parser FFI (`ffi.cdef`) that approaches C speed.

#### 23. Ruby (with YJIT)
- **Why it is better than `sdev`**:
  - **Expressive Human Syntax Without Semantic Compromises**: Ruby pioneered joyful, readable `end`-block syntax (`5.times { ... }`, blocks, `Enumerable`), backed by real generational GC, full encoding-aware Unicode strings, YJIT basic-block versioning native compilation, and RubyGems/Bundler lockfile maturity.

#### 24. PHP (8.3 / 8.4)
- **Why it is better than `sdev`**:
  - **Web Generation & Server Maturity**: Compared to `sdev`'s pure-SDEV website toolkit (`lang/web/`), PHP 8.4 provides a tracing JIT, copy-on-write packed hash arrays, Fibers, PDO parameterized database drivers (preventing SQL injection), battle-tested HTTP/TLS/JSON/crypto C extensions, and Composer package management.

#### 25. Wren
- **Why it is better than `sdev`**:
  - **Direct Blueprint for Fixing `seed.wat`**: Wren's single-pass bytecode compiler and VM fit in <4,000 semicolons of C—roughly the same footprint as `sdev-vm.c` + `codegen.sdev`—yet Wren uses **IEEE-754 NaN-tagging** (storing `f64`, booleans, `null`, and object pointers in a single unboxed 64-bit word), real mark-sweep GC, $O(1)$ method dispatch by symbol index (not $O(N)$ string scan!), and lightweight cooperative fibers.

#### 26. Berry / Squirrel
- **Why it is better than `sdev`**:
  - **True On-MCU Execution**: Berry runs a complete class-based bytecode compiler, interpreter, and mark-sweep GC directly on an ESP32 microcontroller in <40 KB RAM (powering Tasmota smart-home firmware), whereas `sdev` cannot run `.sdev` or `.sdevc` on microcontrollers at all—it only transpiles `board` blocks to C++.

---

### Category 5: Pure, Algebraic & Effect-Typed Functional Languages

#### 27. Haskell (GHC)
- **Why it is better than `sdev`**:
  - **Type Soundness, Purity & Green-Thread Runtime**: GHC's Core IR, typeclasses, higher-kinded types, GADTs, Software Transactional Memory (STM), and multi-core lightweight green-thread scheduler with generational parallel GC provide mathematical refactoring guarantees and fearless concurrency that `sdev`'s untyped FP helpers (`src/lang/builtins/functional.ts`) cannot enforce.

#### 28. OCaml (OCaml 5)
- **Why it is better than `sdev`**:
  - **Compiler-Engineering Gold Standard + Algebraic Effects**: OCaml compiles tens of thousands of lines per second to fast native machine code (x86-64, ARM64, RISC-V, PowerPC, s390x) with unboxed integers (63-bit tagged), float-array unboxing, parameterized module functors, Hindley–Milner inference, and OCaml 5's native **first-class effect handlers** and multicore domains.

#### 29. F#
- **Why it is better than `sdev`**:
  - **Real Units of Measure vs `sdev`'s Broken Unit Suffixes**: Look at [canonicalize.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/dialect/canonicalize.ts#L246-L250): `sdev`'s `unit-suffixes` dialect feature literally runs a regex replacing `10km` with `10` and `500m` with `500` (`10km + 500m == 510`, silently adding kilometers to meters and seconds to kilograms!). F# implements **compile-time dimensional analysis** (`[<Measure>] type m; [<Measure>] type s; float<m/s>`), rejecting `10.0<km> + 500.0<m>` at compile time and erasing units to zero runtime cost!

#### 30. Standard ML (MLton / SML/NJ)
- **Why it is better than `sdev`**:
  - **Formal Mathematical Definition & Whole-Program Monomorphization**: SML has a complete mathematically proven operational and static semantics (*The Definition of Standard ML*), and MLton performs whole-program defunctionalization and monomorphization, eliminating closure heap allocations and dynamic dispatch completely.

#### 31. Clojure
- **Why it is better than `sdev`**:
  - **Persistent Immutable Data Structures (HAMTs)**: `sdev` v1 copies Clojure's vocabulary (`juxt`, `transduce`, `xf_map`, `xf_filter`, lenses), but runs them over **mutable JS arrays/dicts or $O(N)$-copied v2 lists**. Clojure backs functional programming with Bit-Partitioned Vector Tries and Hash Array Mapped Tries ($O(\log_{32} N) \approx O(1)$ immutable updates with structural sharing), STM `ref`s, and true Lisp macros.

#### 32. Racket (and Scheme R6RS/R7RS)
- **Why it is better than `sdev`**:
  - **The Definitive `#lang` Architecture That `sdev` Dialects Try to Emulate**: Racket is the world leader in **Language-Oriented Programming**. Where `sdev`'s `#!dialect` ([canonicalize.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/dialect/canonicalize.ts#L58-L98)) performs fragile line-by-line regex and token-word substitution (breaking on nested operator expressions, shadowing, and non-SVO grammars), Racket's `#lang` supplies a custom **reader** producing source-location-preserving **syntax objects** expanded by **hygienic macros (`syntax-parse`)** with lexical scope sets, contract boundaries, and DrRacket source-mapped arrows pointing directly back to the user's custom DSL syntax!

#### 33. Common Lisp (SBCL)
- **Why it is better than `sdev`**:
  - **Condition/Restart System & Live Native Image**: When an error occurs deep on the call stack, `sdev`'s `THROW` ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L1565-L1585)) immediately destroys every stack frame back to `TRY`. Common Lisp's **Condition & Restart system** runs handlers *before* unwinding the stack, allowing interactive or programmatic recovery (e.g., `use-value`, `retry`) in place, alongside CLOS multi-methods and SBCL's incremental native machine-code compiler.

#### 34. Koka
- **Why it is better than `sdev`**:
  - **Row-Polymorphic Effect Types & Perceus Memory Reuse**: `sdev Cortex` ([cortex-spec.md](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/02-language/cortex-spec.md#L430-L450)) introduces a flat, monomorphic `effects [io, fs.read("src")]` clause and even **forbids higher-order effectful function values** (`lang/cortex/bad/effectful-fn-value.sdev`!). Koka solves this cleanly via **effect-row polymorphism** (`fun map(xs: list<a>, f: (a) -> e b) : e list<b>`), automatically propagating any callback's effects `e`, while compiling with **Perceus reference counting** (in-place memory reuse without a tracing GC!).

#### 35. Unison
- **Why it is better than `sdev`**:
  - **Content-Addressed AST Hashing vs Text Signatures**: `sdev` wants users to view and edit anyone's code in their own personal dialect or spoken language, relying on reverse-canonicalizing text and stamping `#⟨sdev⟩` FNV-1a text hashes ([signature.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/dialect/signature.ts)). Unison identifies every function and type by the **SHA3-512 hash of its normalized syntax tree**: names are merely separate metadata mappings! Two users in Bulgarian and English can rename every keyword and identifier at zero risk of hash staleness, dependency conflict, or broken builds.

---

### Category 6: Dependent Types, Proof Assistants & Formally Verified Languages

#### 36. Lean 4
- **Why it is better than `sdev`**:
  - **Self-Hosted Compiler + Dependent Proofs + Extensible Grammar**: Like `sdev`, Lean 4 is self-hosted, but Lean 4 compiles to fast native C/LLVM code using **FBIP (Functional But In-Place)** reference counting, allows arbitrary user-defined extensible mixfix/Pratt parser notations (`notation`, `syntax`, `macro_rules`) with full type-directed elaboration, and mathematically proves algorithm correctness and compiler passes in the same language.

#### 37. Idris 2
- **Why it is better than `sdev`**:
  - **First-Class Type-Level Shapes & Quantitative Type Theory (QTT)**: `sdev Cortex` plans special-cased compiler rules (`C0401`) for tensor dimension variables (`tensor[B, 64]`). Idris 2 expresses `Tensor : Shape -> Type` natively in the core language via dependent types—catching arbitrary reshape, concat, broadcast, and protocol state-machine bugs at compile time—with `0` (compile-time erased) and `1` (linear single-use resource) multiplicities.

#### 38. Rocq (formerly Coq)
- **Why it is better than `sdev`**:
  - **Certified Compilation**: Powers **CompCert** (a formally verified optimizing C compiler proven to introduce zero miscompilation bugs), whereas `sdev` relies solely on finite empirical test suites (50–90 test cases) to check fixed-point equivalence between `compile.mjs`, `codegen.sdev`, `codegen-x64.mjs`, and `arm64.mjs`.

#### 39. Agda
- **Why it is better than `sdev`**:
  - **Unicode Mixfix Operators & Interactive Hole-Driven Development**: `sdev Cortex` has `todo: Type` holes (`sdev holes --json`), which Agda pioneered decades earlier with interactive type-context inspection, automatic proof/term search (`Agda-auto`), and arbitrarily expressive Unicode mixfix identifiers.

#### 40. Dafny (and F\*)
- **Why it is better than `sdev`**:
  - **Automated Z3 Verification of Contracts**: Cortex schemas (`score: int in 1..5`) only check literal constants at compile time or JSON boundaries at runtime. Dafny verifies `requires`, `ensures`, `invariant`, and termination `decreases` clauses statically across all control-flow paths via an SMT solver before emitting C#, Go, Python, Java, or JS.

---

### Category 7: Scientific Computing, ML, Array & Differentiable Languages

#### 41. Julia
- **Why it is better than `sdev`**:
  - **Multiple Dispatch + Unboxed N-D Arrays + Native GPU Kernels**: Compare Julia with `sdev`'s ML stdlib ([tensor.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/01-overview/language-overview.md#L300-L320), [autograd.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/stdlib/ml/autograd.sdev)):
    - An `sdev` tensor is a dictionary `{ data: [f64...], shape: [int...], grad: [...] }` where `data` is a dynamically boxed list of heap pointers, `matmul` is a triple-nested interpreted `cycle` loop, there is **no N-dimensional strided view or broadcasting**, and `autograd.sdev` pushes dictionary records onto a global mutable `TAPE` list!
    - Julia represents `Array{Float64, N}` as contiguous unboxed memory, specializes functions via **multiple dispatch + LLVM JIT** to SIMD native machine code matching C/Fortran, differentiates arbitrary Julia code via Enzyme/Zygote at the LLVM/SSA level, and compiles native Julia functions directly to NVIDIA PTX (`CUDA.jl`), AMD ROCm, Apple Metal, and oneAPI!

#### 42. Mojo
- **Why it is better than `sdev`**:
  - **Readable Syntax + MLIR Hardware Control**: Mojo pairs Python-clean readability with direct MLIR compilation, compile-time parameterization, Rust-style ownership, first-class SIMD vector types, and direct GPU kernel authoring—achieving real multi-TFLOP matrix multiplication natively without `sdev`'s unimplemented FFI/cuBLAS bridge.

#### 43. R
- **Why it is better than `sdev`**:
  - **Statistical Rigor & Vectorized `NA` Semantics**: `sdev` ships an R-inspired statistics module ([stats.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/builtins/stats.ts)), but R provides first-class missing-value propagation (`NA` vs `NaN` vs `NULL`), lazy promises for non-standard evaluation (`dplyr`/`ggplot2` formula syntax `y ~ x1 + x2`), vectorized C/Fortran BLAS primitives, and 20,000+ peer-reviewed CRAN statistical/biostatistics packages.

#### 44. MATLAB
- **Why it is better than `sdev`**:
  - **Industrial Matrix Semantics & Hardware Control**: Every scalar/array is a high-performance BLAS/LAPACK/SuiteSparse-backed tensor with slicing, broadcasting, ODE solvers, signal processing, and certified Simulink embedded C/HDL code generation for real-time motor/flight controllers.

#### 45. Modern Fortran (Fortran 2018 / 2023)
- **Why it is better than `sdev`**:
  - **Strict Non-Aliasing Multidimensional Arrays**: Fortran's pointer-aliasing rules allow compilers to vectorize and parallelize (`do concurrent` → GPU offload) multi-dimensional stencil and linear-algebra loops automatically at hardware peak FLOPS.

#### 46. APL / BQN / J
- **Why it is better than `sdev`**:
  - **Rank-Polymorphic Tacit Combinators**: `sdev` v1 includes BQN/APL-inspired combinators (`juxt`, `converge`, `flip`, `>>`), but without **leading-axis rank polymorphism** or SIMD array-loop fusion, they remain slow higher-order JS/Python wrapper closures over 1-D lists.

---

### Category 8: Probabilistic, Causal & Symbolic Logic Languages (vs `oce.sdev`)

#### 47. Stan
- **Why it is better than `sdev` (`oce.sdev`)**:
  - `sdev`'s Ontological Causal Engine ([oce.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/stdlib/v2/oce.sdev#L13-L38)) is an intriguing 64 KB deterministic finite-state transition learner, but it is hard-capped at **32 entities × 16 `int16` properties**, 2,730 12-byte rules, and deterministic integer deltas (`PROP_EQ/GT/LT`, `MUTATE_ADD/SET`). Stan models **continuous, hierarchical, noisy real-world causal systems** with automatic reverse-mode differentiation and Hamiltonian Monte Carlo (NUTS) Bayesian posterior inference.

#### 48. Pyro / Gen (Julia)
- **Why it is better than `sdev` (`oce.sdev`)**:
  - Supports **Judea Pearl's full `do`-calculus interventions (`pyro.do`)**, counterfactual abduction-action-prediction over arbitrary stochastic programs and neural networks, particle filtering, and variational inference—whereas `oce.sdev` cannot handle observation noise, continuous distributions, or structural causal graphs beyond pairwise `int16` property comparisons.

#### 49. Prolog (SWI-Prolog) / Answer Set Programming (Clingo) / Soufflé Datalog
- **Why it is better than `sdev` (`oce.sdev`)**:
  - For symbolic ontological reasoning, hypothesis induction, and contradiction resolution, Prolog/Clingo/Soufflé provide **full first-order unification, non-monotonic negation-as-failure, constraint solving (CLP(FD)), and compiled parallel relational joins** scaling to tens of millions of facts—compared to `oce.sdev`'s 64 KB fixed arena.

---

### Category 9: AI-Native, Prompt & Agent Orchestration Languages (vs `sdev Cortex`)

#### 50. BAML (BoundaryML)
- **Why it is better than `sdev Cortex`**:
  - `sdev Cortex`'s AI constructs (`model`, `prompt`, `tool`, `agent`, `eval`) in [cortex-spec.md](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/02-language/cortex-spec.md#L3) are **still unimplemented Phase-2 draft specifications** (`Cortex` Phase 1 only implements basic structs/functions/Results!). **BAML** is live in production today: it compiles typed `class`/`enum`/`function` LLM prompts with Schema-Aligned Parsing (healing malformed/streaming JSON without wasting retry calls), live VS Code playground testing, multi-model fallback routers, and native client codegen for Python, TypeScript, Ruby, Go, and Rust.

#### 51. LMQL / Guidance
- **Why it is better than `sdev Cortex`**:
  - `sdev Cortex` only exports a static module-level `grammar.gbnf` for writing Cortex code itself. **Guidance** and **LMQL** interleave host deterministic code and token-healed CFGs/regex logit masks *mid-generation* inside a single LLM forward pass, cutting latency and token usage by 50%–80% while guaranteeing 100% schema validity on token 1.

#### 52. DSPy
- **Why it is better than `sdev` (`auto_evolve.sdev` & `Cortex`)**:
  - Compare DSPy to `sdev`'s [auto_evolve.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/01-overview/language-overview.md#L429-L453): `auto_evolve.sdev` routes string prefixes (`parse*` → `parser.sdev`, everything else → `nn.sdev`) to overwrite source files via prompt text. **DSPy** treats multi-stage LM pipelines as parameterized computation graphs and optimizes instructions, few-shot demonstrations, and fine-tuned weights mathematically against validation metrics (`MIPROv2`, `BootstrapFinetune`).

---

### Category 10: Educational, Multilingual, Natural-Language & Visual Languages (vs Prism v2, Dialects & Translator)

#### 53. Hedy
- **Why it is better than `sdev` for multilingual beginners**:
  - Hedy was specifically created for gradual novice programming across **47+ spoken languages** (including Arabic/Hebrew RTL, Chinese, Hindi, Bulgarian, Spanish). Crucially, Hedy localizes **sentence grammar and word order** (handling SOV vs SVO languages!), localizes numbers/punctuation, and provides 18 pedagogical syntax levels transitioning smoothly into real Python—whereas `sdev`'s 26-language translator ([translator.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/tools/translator.ts)) performs **1-to-1 English SVO keyword replacement**, forcing non-English learners to write broken pidgin word order in SOV languages (Japanese, Korean, Turkish, Hindi)!

#### 54. Snap! (and Scratch)
- **Why it is better than `sdev`'s Visual View**:
  - `sdev`'s "Inside the app" visual view ([blocks.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/views/blocks.ts)) is a clean lossless projection of v2 lines, falling back to text islands for unsupported expressions. **Snap!** provides full visual AST blocks with **first-class lambdas (grey rings), first-class continuations, lexical closures, hyperblocks (APL-style array broadcasting!), and live concurrent actor sprites** where syntax errors are structurally impossible.

#### 55. Pyret
- **Why it is better than `sdev` v2 Prism**:
  - Built by Brown University's PLT research group specifically to fix Python/JS pitfalls in education: Pyret has **built-in `examples:` / `where:` unit-test blocks attached directly to functions** (still an unbuilt wishlist item #7 in `sdev`'s [next-features.md](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/09-project/next-features.md#L94-L100)!), algebraic data types (`data`), first-class tabular data (`table:`), explicit refusal of implicit float equality pitfalls, and empirically tested student error diagnostics.

#### 56. Quorum
- **Why it is better than `sdev` v2 Prism**:
  - Every single keyword and syntax rule in **Quorum** was selected through **peer-reviewed, randomized controlled human-factors experiments** measuring novice comprehension and bug rates (rather than author intuition, e.g., `sdev` v1's mystical `forge`/`conjure`/`yeet` or v2's `to add with a b`), and Quorum's compiler + UI toolkit is engineered from the ground up for **blind and visually impaired programmers (WCAG / screen-reader accessibility)**.

#### 57. Logo / NetLogo
- **Why it is better than `sdev`'s `turtle.sdev`**:
  - `sdev` v2 borrowed Logo's `to name ... end` function header and `turtle.sdev` SVG emitter, but **NetLogo** scales that same accessible syntax to **tens of thousands of concurrent autonomous agents** (`turtles`, `patches`, `links`) with reactive UI sliders/plots for complex systems and scientific modeling.

#### 58. LiveCode / HyperTalk
- **Why it is better than `sdev`'s Understander for deterministic English**:
  - HyperTalk/LiveCode features a **deterministic, formally specified English-phrase grammar** (`add 1 to counter`, `put word 2 of line 1 of tText into x`) that parses unambiguously in microseconds *without* ever needing a 1.5B WebLLM model or risking non-deterministic AI hallucinations.

#### 59. Wenyan (文言) & 1C:Enterprise
- **Why they outperform `sdev`'s keyword-table localization**:
  - **1C:Enterprise** ships a production enterprise runtime where every builtin, property, method, and error exists natively and bidirectionally in Cyrillic (Russian) and English (`sdev` only translates ~45 keywords, leaving 800+ stdlib functions like `list_concat_two` or `tome_keys` in English!). **Wenyan** demonstrates true non-Western grammatical structure (Classical Chinese anaphora and post-positional syntax) rather than English syntax wearing translated keyword labels.

---

### Category 11: Hardware, Embedded, Microcontroller & HDL Languages (vs `board "<id>"` & `aarch64-none`)

#### 60. MicroPython / CircuitPython
- **Why it is better than `sdev`'s `board "<id>"`**:
  - `sdev` **does not run on any of the 30 Arduino boards it advertises**! Instead, [transpile.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/hardware/transpile.ts) strips `board "<id>"` blocks out of `.sdev` files and regex-translates a tiny subset into Arduino `.ino` C++, which then requires an external `arduino-cli` / cloud C++ build server to compile! You cannot use `oce.sdev`, v2 closures, or tomes inside a `board` block on an Arduino Uno. **MicroPython** and **CircuitPython** run the *actual language VM + garbage collector + live interactive USB REPL + filesystem* directly on bare-metal RP2040, ESP32, and STM32 microcontrollers with zero external C++ compiler needed!

#### 61. TinyGo
- **Why it is better than `sdev`'s hardware & WASI targets**:
  - Compiles real, unmodified Go code (with goroutines, channels, interfaces, and packages) via LLVM directly into tiny firmware binaries for **90+ microcontrollers** (including 8-bit AVR Arduino Uno, RP2040, nRF52, ESP32) *and* real WASI 0.2 components.

#### 62. Forth (Mecrisp-Stellaris / FlashForth)
- **Why it is better than `sdev`'s bare-metal story**:
  - If the goal is a tiny self-hosted compiler/OS with zero host dependencies, Forth puts a **complete self-hosting native-code compiler, assembler, multitasking loop, and interactive serial REPL inside 16 KB of flash** directly on a \$1 microcontroller—whereas `sdev`'s `aarch64-none` backend ([codegen-aarch64.mjs](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/codegen-aarch64.mjs#L97-L172)) requires a host Node.js + GNU `aarch64-none-elf-as`/`ld` cross-toolchain and only supports bare integers and static string literals (throwing `Unsupported` on floats, string concat, lists, tomes, closures, and objects!).

#### 63. Chisel / SpinalHDL / SystemVerilog
- **Why it is better than `sdev` for hardware**:
  - Generates cycle-accurate, synthesizable RTL (Verilog/FPGA bitstreams/ASICs) with static bit-width checking and clock-domain crossing verification.

---

### Category 12: WebAssembly-Native & Component-Model Languages (vs `seed.wat` & `wasi-component.ts`)

#### 64. Grain
- **Why it is better than `sdev` on WebAssembly**:
  - `sdev` runs on WebAssembly by **interpreting custom bytecode inside a WAT `loop $dispatch`** ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat)), paying 10x–30x interpreter-dispatch overhead on top of WASM. **Grain** compiles algebraic types, pattern matching, closures, and modules **directly to native WebAssembly instructions** with reference-counted GC and real WASI support.

#### 65. MoonBit & AssemblyScript
- **Why they are better than `sdev`'s `wasi-component.ts`**:
  - **MoonBit** compiles ML/Rust-inspired algebraic code directly to ultra-compact **WasmGC** and native backends with sub-second incremental compilation and real **WASI 0.2 Component Model Canonical ABI** support—whereas `sdev`'s [wasi-component.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/wasi-component.ts#L187-L343) only emits single-expression `f64` stubs inside a Core WASM v1 module.

---

### Category 13: Data Query, Schema & Policy Languages (vs `sql.sdev` & Cortex `schema`)

#### 66. SQL (DuckDB / SQLite / PostgreSQL)
- **Why it is better than `sdev`'s `sql.sdev` / `sql.ts`**:
  - `sdev`'s embedded SQL module performs naive unindexed in-memory linear row filtering. **DuckDB** and **SQLite** provide cost-based join reordering, vectorized SIMD columnar execution, window functions, B-Tree/ART indexes, out-of-core disk spilling, and ACID durability.

#### 67. CUE
- **Why it is better than Cortex `schema`**:
  - Unifies types, values, validation constraints, and templates into a **commutative, idempotent lattice**, guaranteeing order-independent schema composition and JSON/YAML/OpenAPI generation far more powerful than Cortex's five hardcoded field modifiers (`in`, `min`, `max`, `oneof`, `pattern`).

---

### Category 14: Feature-Oriented, Scripting Shell & Domain Benchmark Languages

#### 68. FeatureHouse / AspectJ
- **Why it is better than `sdev` v1 FOP (`src/lang/builtins/fop.ts`)**:
  - `sdev` v1's `feature` / `refine` / `proceed` wraps dynamic function closures in a mutable runtime `FopRegistry`, meaning composition errors and missing `proceed` signatures are only discovered when a specific dynamic `with_features([...])` path executes. **FeatureHouse** and **AspectJ** compose feature superimpositions statically at compile time with full type checking across the entire Software Product Line.

#### 69. Nushell
- **Why it is better than `sdev` for CLI/Data Pipelines (`|>` & `cli/`)**:
  - Turns every CLI command and pipeline `|>` into a **statically checked structured table/record stream** with rich terminal error spans, completions, and streaming lazy evaluation.

#### 70. Typst
- **Why it is better than `sdev`'s `.sdevbook` & PDF book pipeline**:
  - Compiles programmable markup + math + diagrams incrementally in **milliseconds** to publication-grade PDFs and SVGs inside a pure, deterministic, sandboxed functional scripting language.

---

## 3. Forensic Codebase Audit: Everything Broken, Unsafe, Limited, or Misleading to Fix in `sdev`

This section documents **every single concrete bug, stub, security flaw, and architectural bottleneck** discovered during our direct source audit of `sdev-web`, organized from **`P0` (Critical / Broken)** to **`P4` (Tooling & Repo Hygiene)**.

---

### 3.1 `P0` Critical Broken Subsystems & Stubs Masquerading as Compilers

> [!CAUTION]
> Several headline features advertised in `README.md` and `docs/` (**Windows PE `.exe` native compilation**, **WASI 0.2 Component compilation**, **WebGPU tensor compute**, **Native FFI / CUDA**, and **v1 `async`/`spawn`**) are currently incomplete stubs or contain critical architectural bugs that prevent real programs from executing.

#### 1. Windows PE `.exe` Native Target Does Not Compile Programs (`scripts/sdev-native.mjs` + `pe.mjs` + `pe_x64.sdev`)
- **Exact Evidence**:
  - In [sdev-native.mjs](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/scripts/sdev-native.mjs#L26-L41) and [#L102-L105](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/scripts/sdev-native.mjs#L102-L105), when `target === 'windows'`, the CLI **never invokes the parser or x86-64 code generator**. Instead, it calls `extractSayMessages(source)`, which splits the raw `.sdev` file by newline, looks for lines starting with `say `, strips quotes if present, or **literally copies the raw un-evaluated expression text**:
    - Compiling `say 2 + 2` to `prog.exe` produces an executable that prints the literal string `"2 + 2"`!
    - Loops (`while`, `for each`), `if`/`else`, variables, functions, recursion, user input, and file I/O are **100% ignored**! If a program prints inside a helper function or has no top-level `say `, `prog.exe` prints `"[sdev program executed]"`.
  - In [pe.mjs](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/pe.mjs#L20-L53) and [#L136](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/pe.mjs#L136):
    - `opts.textBytes` is declared in JSDoc (`@param {Uint8Array} opts.textBytes`) and **completely ignored**.
    - `.text` is hardcoded to `Buffer.alloc(0x200)` (512 bytes) and `.rdata` to `Buffer.alloc(0x400)` (1,024 bytes, with messages starting at `0xC0`, leaving only **832 bytes**). Passing >12 `say` lines or >832 bytes of message text overflows the fixed buffers (`RangeError` or corrupted PE sections).
    - `.rdata` is marked `0xC0000040` (`IMAGE_SCN_MEM_WRITE`, making read-only import tables writable!), and `DllCharacteristics = 0x8160` sets `IMAGE_DLLCHARACTERISTICS_DYNAMIC_BASE` (ASLR) without emitting a `.reloc` section or `.pdata`/`.xdata` Win64 unwind info.
  - In [pe_x64.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/native/pe_x64.sdev#L140-L230), `pe_build_console_exe` similarly builds a fixed 2,048-byte single-string banner printer that silently truncates `msg_text` at 800 bytes (`if mlen > 800 set mlen to 800 end`).

#### 2. WASI 0.2 Component Model Exporter Emits Invalid Stubs (`src/lang/runtime/wasi-component.ts`)
- **Exact Evidence**:
  - **Parameter Type Guessing by Variable Name**: [wasi-component.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/wasi-component.ts#L105-L108) infers parameter types via:
    `type: (returnsString && p.toLowerCase().includes('name') ? 'string' : 'f64')` — if a string parameter is called `text`, `msg`, or `user`, it is typed as `f64`!
  - **WIT vs WASM Binary Signature Mismatch**: Even when `inferFunctionTypes` sets `returnType = 'string'` or `'bool'` in the generated `.wit` file, `emitWasiComponentWasm` ([wasi-component.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/wasi-component.ts#L291-L297)) hardcodes **every parameter and return value in the WASM Type Section (`0x01`) to `0x7c` (`f64`)**!
  - **Not a WASI 0.2 Component Binary**: It emits a Core WebAssembly 1.0 module (`\0asm\x01\x00\x00\x00`) with an arbitrary custom section `"component-type:sdev-wit"`, **not** a WASI 0.2 Component binary (`\0asm\x0d\x00\x01\x00`) and implements **zero Canonical ABI string/list lifting, lowering, or `cabi_realloc`**.
  - **Toy Single-Expression Codegen**: `compileFunctionBodyToWasm` ([wasi-component.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/wasi-component.ts#L187-L264)) ignores all statements except the first `ReturnStatement` (or last `ExpressionStatement`); compiles local variables to `0.0`; compiles function calls, `if`, loops, strings, and lists to `1.0`; and compiles any binary operator other than `+ - * / == < >` (such as `!=`, `<=`, `>=`, `%`) to **`f64.add` (`0xa0`)**! Furthermore, `extractWasiExports` uses the **v1** parser ([wasi-component.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/wasi-component.ts#L121-L125)), failing on canonical `#!sdev v2` `to fn with a b` functions if the understander is off.

#### 3. `lang/stdlib/webgpu.sdev` Cannot Parse in Any `sdev` Compiler & Has Zero Host Wiring
- **Exact Evidence**:
  - Look at [webgpu.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/stdlib/webgpu.sdev#L15-L97): it is written in a non-existent Lua/Ruby hybrid syntax (`use "lang/stdlib/ml/tensor.sdev" as T`, `let _device = 0`, `be is_available()`, `if ... then`, `while ... do`, `free(ga); free(gb); free(gc)`). **Neither** the v1 compiler (`forge`/`conjure`/`::`/`;;`), **nor** the v2 compiler (`set`/`to`/exact-line `use "path"` without `as T`), **nor** Cortex (`fn`/braces) can parse this file!
  - None of the 10 required host intrinsics (`__wgpu_probe`, `__wgpu_request_device`, `__wgpu_buffer_create`, `__wgpu_dispatch`, etc.) are implemented anywhere in `src/`, `cli/`, or `electron/`.
  - Meanwhile, [micro-brain.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/agent/micro-brain.ts#L28-L59) writes an **all-zero `new Float32Array(12 * 64)`** buffer into browser `CacheStorage` (`/__sdev_micro_brain_weights.bin`), sets `webgpuAccelerated = true` merely if `navigator.gpu.requestAdapter()` resolves, and runs a pure-CPU regex/heuristic scorer in [brain.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/agent/brain.sdev).

#### 4. Native FFI & CUDA Have Zero Host Implementation, Memory Leaks & a 64-bit Pointer Truncation Crash Bug
- **Exact Evidence**:
  - `__sdevHost.ffi` ([host.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/builtins/host.ts#L84-L158)) is never wired to `dlopen`/`LoadLibrary` or `libffi`/`koffi` in `cli/`, `bin/sdev.mjs`, `electron/`, or `sdev-vm.c` (only mocked in `scripts/test-ml-stdlib.ts`).
  - `ffi_buf` stores `DataView`s in an unbounded `Map<number, DataView>` (`nextBufAddr++`) with **no `ffi_free` builtin**—every call to `blas_matmul` or `cuda_matmul` permanently leaks 3 to 5 buffers!
  - **64-bit Pointer Truncation Bug in `cuda.sdev`**: In [cuda.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/stdlib/ml/cuda.sdev#L28-L31) and [#L51-L55](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/stdlib/ml/cuda.sdev#L51-L55), `cublasCreate_v2` writes a 64-bit `cublasHandle_t` pointer and `cudaMalloc` writes a 64-bit GPU `void*` device address into `pbuf` (`ffi_buf(8)`), and then `cuda.sdev` reads only the low 32 bits via `ffi_read_i32(pbuf, 0)`! On any real 64-bit Linux/Windows CUDA host, GPU virtual addresses live above `4 GiB` (`0x7f...`), so truncating to signed `i32` guarantees an immediate `SIGSEGV` / `CUDA_ERROR_INVALID_VALUE`.

#### 5. Fake Synchronous Concurrency (`async` / `await` / `spawn`) & UI-Freezing Sync XHR
- **Exact Evidence**:
  - In v1 [interpreter-core.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/interpreter-core.ts#L1832-L1847) and [#L1955-L1969](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/interpreter-core.ts#L1955-L1969), `isAsync` is a dead metadata flag: calling an `async` function runs synchronously to completion, and `await` merely drains a synchronous generator or returns its operand unchanged.
  - In [misc.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/builtins/misc.ts#L675-L689), `spawn(fn)` literally calls `fn.call([], line)` synchronously and returns `null`, and `listDir()` unconditionally returns `[]`.
  - In [host.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/builtins/host.ts#L71-L75), browser `http_get(url)` executes `xhr.open('GET', url, false)`—a deprecated synchronous main-thread XHR that freezes the entire browser UI tab until network timeout.

#### 6. Disconnected `typecheck.sdev` & Unimplemented Cortex Phase 2/3
- **Exact Evidence**:
  - [typecheck.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/compiler/typecheck.sdev) (`TC001`–`TC008`) is showcased on the homepage and Prism v2 page, **but is not wired into `compile-self.mjs`, `wasm-runtime.ts`, `sdev-vm.c`, `lintSdev.ts`, or `sdev lsp`**! Writing `set count: num to 42` directly in a `#!sdev v2` program fails to compile because `codegen.sdev` has no type-annotation erasure pass.
  - Cortex's defining AI features (`model`, `prompt`, `tool`, `agent`, `dataset`, `eval`, `net`, `train`, and tensor shape checking) in [cortex-spec.md](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/02-language/cortex-spec.md#L3) are Phase 2/3 design drafts not yet implemented in `src/lang/cortex/` or `lang/cortex/compiler/`.

---

### 3.2 `P1` Severe VM, Memory Safety & Scalability Flaws (`seed.wat`, `sdev-vm.c`, `runtime.s`, `codegen.sdev`)

#### 1. Zero Memory Safety / Out-of-Bounds Arbitrary Memory Read & Write in Seed VM and C VM
- **Exact Evidence**:
  - Inspect `LGET` (`0x81`), `LSET` (`0x82`), and `SGET` (`0x84`) in [seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L936-L978) and [#L1039-L1050](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L1039-L1050), plus the identical dispatch in [sdev-vm.c](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/sdev-vm.c):
    - **Neither `LGET` nor `LSET` checks `idx >= 0` or `idx < length`!**
    - **Neither checks that `arr` is actually a valid list/tome pointer (`>= HEAP_BASE`)!** Look at `$is_tome` ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L253-L254)): it executes `(i32.load (local.get $p))` directly on whatever integer `a` was on the stack!
    - Consequence in WASM: `set xs to [1]; set xs[-20000] to 1234` overwrites VM globals (`0x10000`), exception handler return IPs (`0x13000`), call-stack return addresses (`0x18000`), or live bytecode (`0x1C000`)!
    - Consequence in native `bin/sdev-vm` (`sdev-vm.c`): out-of-bounds `LGET`/`LSET` reads or writes **outside `vm->mem`** in the host C process heap (a classic native C memory-corruption / arbitrary-code-execution vulnerability when running untrusted `.sdev` or `.sdevc` files!).

#### 2. Complete Absence of Garbage Collection + Boxed Float Allocation Storm
- **Exact Evidence**:
  - `seed.wat` (`$alloc`), `sdev-vm.c` (`vm_alloc`), and `runtime.s` (`sdev_alloc`) never free a single byte.
  - Because every float operation in `seed.wat` (`PUSH_F64`, `FADD`, `FSUB`, `FMUL`, `FDIV`, `I2F`, `FNEG`, `FABS`, `FSQRT`, `FMATH`, `FCEIL`, `FFLOOR`, `FROUND`) calls `$box_f` to bump-allocate 8 bytes ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L1207-L1313)), a simple inner loop doing 10 million float multiply-adds allocates **160+ MiB of dead heap memory** in seconds and crashes at the 1 GiB / WASM memory limit.

#### 3. Four Incompatible Integer Representations Across `sdev`'s Four Runtimes
- **Exact Evidence** (violating Design Principle #2: *"Two runtimes, strict parity"*):
  1. **Seed VM (`seed.wat` & `sdev-vm.c`)**: **32-bit signed two's-complement `i32`** (`-2,147,483,648` to `2,147,483,647`). `2000000000 + 2000000000` silently wraps to `-294967296`! Furthermore, `abs(-2147483648)` (`IABS` `0x9B` at [seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L1461-L1470)) overflows `0 - (-2147483648)` and **returns negative `-2147483648`**!
  2. **Native x86-64 & ARM64 (`codegen-x64.mjs`, `runtime.s`, `codegen-aarch64.mjs`)**: **64-bit signed `i64`**. The exact same program prints `4000000000` natively and `-294967296` in the Web IDE!
  3. **v1 TypeScript (`interpreter-core.ts`, `vm.ts`)**: **IEEE-754 `f64` double** (`7 / 2` is `3.5` in v1, whereas `7 / 2` is `3` in v2, and integers lose precision past $2^{53} - 1$).
  4. **Python Interpreter (`public/sdev-interpreter.py`)**: **Arbitrary-precision BigInt** (never overflows).

#### 4. Uncatchable VM Traps on Division by Zero & Float-to-Int Overflow
- **Exact Evidence**:
  - In `seed.wat`, `DIV` (`i32.div_s`), `MOD` (`i32.rem_s`), and `F2I` (`i32.trunc_f64_s`, [seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L1265)) execute raw WASM trap instructions without checking for `divisor == 0`, `INT32_MIN / -1`, `NaN`, or `|f| >= 2^31`. Instead of unwinding to `attempt ... rescue err ... end`, **the entire WebAssembly instance crashes with an uncatchable host `RuntimeError` trap** (and native x86-64 crashes with `SIGFPE`!).

#### 5. Hard Architectural Ceilings Baked Into Bytecode & Stack Regions
- **Exact Evidence** ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L14-L96), [codegen-x64.mjs](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/codegen-x64.mjs#L19)):

| Resource | Hard Limit Today | Failure Mode When Exceeded |
| :--- | :--- | :--- |
| Global variables (`LOAD`/`STORE <u8>`) | **256 globals total** (across app + all `use`d stdlib files!) | `u8` slot wraps (`slot % 256`), silently overwriting variable `0`! |
| Local variables (`LOAD_LOC <u8>`) | **256** on Seed VM; **32 (`LOCAL_SLOTS`)** on x86-64 & AArch64 native | Silent slot wrap on Seed VM; **stack frame buffer overflow** on native! |
| Jump / Branch / Try offset (`JMP`/`JZ`/`TRY <i16>`) | **±32,767 bytes** | Signed 16-bit truncation jumps into arbitrary mid-instruction bytes! |
| Direct `CALL <u16>` & `CLOSURE <u16>` target | **65,535 bytes (64 KiB)** | `CLOSURE` has no 32-bit fallback; lambdas past 64 KiB wrap code offset! |
| String literal pool (`PUSH_STR <u16>`) | **65,535 bytes (64 KiB)** | Large apps / bundled HTML / multi-module projects overflow pool! |
| Operand stack (`0x14000..0x17FFF`) | **16 KiB (4,096 slots, unchecked)** | Deep expressions silently overwrite `CALL_BASE` at `0x18000`! |
| Call frame stack (`0x18000..0x1BFFF`) | **16 KiB (~500–1,500 frames, unchecked)** | Deep recursion silently overwrites live bytecode at `0x1C000`! |
| Try handler stack (`0x13000..0x13FFF`) | **256 nested handlers (unchecked)** | Nested `attempt`s overwrite `STACK_BASE` at `0x14000`! |

#### 6. Quadratic $O(N^2)$ Data Structures Across the Board
- **Tomes (Dicts) Are $O(N)$ Linear Scans**: `$tfind` ([seed.wat](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/seed/seed.wat#L268-L281)), `vm_tfind` ([sdev-vm.c](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/sdev-vm.c#L173-L181)), and `sdev_tfind` (`runtime.s`) have **zero hashing**: every dictionary lookup or object method call (`obj.m()`) linearly scans every entry and compares string bytes one by one! Inserting 10,000 keys takes ~50,000,000 string comparisons. Worse, in `runtime.s`, tomes have a fixed capacity of 64 entries! And missing keys return `0`, making `t["missing"]` indistinguishable from `t["zero_val"]` when `zero_val` is `0` or string-pool offset `0`!
- **Lists Lack Capacity Headers ($O(N)$ Append)**: Heap lists are `[u32 len | len × u32]` with no `cap` field. `list_append` ([typecheck.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/compiler/typecheck.sdev#L61-L71)) allocates `n + 1` elements and copies all `n` elements on every push—turning an $N$-element loop into $O(N^2)$ time and $O(N^2)$ leaked heap bytes!
- **Quadratic String Slicing & Concatenation**: Lexers and helpers like `slice` ([codegen.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/compiler/codegen.sdev#L73-L80)) do `set out to out + chr(ord(src, i))` inside `while` loops, allocating and copying $1 + 2 + \dots + K = O(K^2)$ bytes.

---

### 3.3 `P2` Language Semantics, Type Inference, Unicode & Dialect Bugs

#### 1. Broken Unicode & Non-ASCII Text Handling in a Flagship "26-Language" Ecosystem
- **Exact Evidence**:
  - In `seed.wat` and [sdev-vm.c](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/sdev-vm.c#L238-L249), `upper()` (`0x92`) and `lower()` (`0x93`) only check `c >= 'a' && c <= 'z'` and `c >= 'A' && c <= 'Z'`! Calling `upper("здравей")` in Bulgarian, `upper("ελλάδα")` in Greek, or `upper("über")` in German **silently fails to uppercase any non-ASCII letter**!
  - `length(s)`, `substr(s, start, len)`, `ord(s, i)`, and `split(s, "")` operate on **raw UTF-8 bytes**, not Unicode codepoints or grapheme clusters: `length("здравей")` returns `14` instead of `7` (while v1 TypeScript returns UTF-16 code units `7`, breaking v1/v2 parity on every non-ASCII string!), and `substr("здравей", 0, 3)` slices a 2-byte Cyrillic codepoint in half, emitting corrupted UTF-8 (`\uFFFD`).

#### 2. Unsound Compile-Time Type Guessing in v2 (`codegen.sdev` & `codegen-x64.mjs`)
- Because v2 stack slots carry no runtime type tags, the compiler tries to guess whether an expression is `int` (`0`), `str` (`1`), or `float` (`2`) to choose between `ADD`/`STRCAT`/`FADD` and `SAY_I32`/`SAY_STR`/`SAY_F64`. This breaks in completely ordinary programs:
  - **Global Method-Name Collision**: `methodRetType` ([codegen-x64.mjs](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/native/codegen-x64.mjs#L101-L107) and `codegen.sdev`) types `obj.m()` by **method name alone across all classes**! If `kind Person` has `to value with self return "Ada" end` and `kind Score` has `to value with self return 42 end`, then `say score.value()` emits `SAY_STR` on integer `42`, reading memory address `42` in the string pool and printing garbage or crashing!
  - **Global Field-Name Pollution & Text Field Pointer Leak**: Reading `say obj.title` in v2 Seed VM prints an integer memory address (documented as a workaround in [v2-prism-guide.md](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/docs/02-language/v2-prism-guide.md#L1489-L1495)!), while `codegen-x64.mjs` records `@field:title` globally across the whole program—if *one* object assigns a string to `.val` and *another* assigns an int to `.val`, native `say` dereferences the int as a pointer and **segfaults (`SIGSEGV`)**!
  - **Polymorphic Identity / Higher-Order Containers Break**: `to id with x return x end` cannot work for both `say id(5)` and `say id("hi")`; storing floats dynamically via `set xs[0] to 0.5` on `mklist(4)` loses float type tracking.

#### 3. Module System Pollution (`use "path"`)
- `prelink` ([codegen.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/compiler/codegen.sdev#L294-L300), [wasm-runtime.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang-bridge/wasm-runtime.ts#L82)) is a literal line-paste C-#include without namespaces, visibility modifiers, or hygiene:
  - Every helper function and top-level variable in every transitively imported stdlib file lands in one shared global namespace (consuming the 256-global-slot budget!).
  - Trailing comments on an import line (`use "math.sdev" # helpers`) break `USE_RE` (`^[ \t]*use "([^"]+)"[ \t]*$`), silently failing to load the stdlib module in the browser!
  - Relative path normalization can include the same file twice if imported via `"./util.sdev"` and `"util.sdev"`.

#### 4. Scoping, OOP, Closure & Error-Handling Gaps in Prism v2
- **Implicit Function-Local Shadowing Trap**: `set x to 1` inside a `to` function *always* creates a local `x`, making it impossible to assign to module/global state without wrapping state in single-element `[0]` dummy lists, while reading `x` before a later `set x` in the same function fails rather than reading outer `x`.
- **Clumsy Non-Lexical Closures**: `make with x capture a b ... end` requires manually listing every captured variable, captures **by snapshot value only** (cannot mutate outer locals), and requires `ref fn` + `call f(x)` instead of unified `f(x)` call syntax.
- **Incomplete `kind` Objects**: No constructor parameters (`new Point(3, 4)` is unsupported; requires `set p to new Point(); p.init(3, 4)`), and method calls `expr.method()` fail unless `expr` is a bare variable identifier (`get_point().move(1, 2)` and `points[0].move(1, 2)` fail to desugar!).
- **String-Only Exceptions & No `finally` / `defer`**: `throw` only throws a raw string (no error codes, stack trace frames, or source line numbers), and `attempt ... rescue ... end` has no `finally`/`ensure` block.

#### 5. Fragile Regex Rewriting in Personal Dialects (`canonicalize.ts`)
- `desugarOperators` ([canonicalize.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/dialect/canonicalize.ts#L58-L71)) matches operands with `atom = (?:[\p{L}\p{N}_]+(?:\([^()]*\))?|"[^"]*")`:
  - Breaks on nested calls `f(g(1)) ** h(2)`, list indexing `a[0] ** b[1]`, parenthesized math `(x + 1) ** 2`, and multi-line expressions.
- `unit-suffixes` ([canonicalize.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/dialect/canonicalize.ts#L246-L250)) blindly deletes `ms|px|rem|em|deg|rad|hz|kg|km|cm|mm|mb|kb` without scaling (`1km` → `1`, `1mm` → `1`, `1km == 1mm` evaluates to `true`!).

#### 6. Severe Syntax Fragmentation Across Stdlib
- `lang/stdlib/ml/*.sdev` and `lang/stdlib/ffi.sdev` are written in **v1 Mystic syntax** (`forge`/`conjure`/`link`), while `lang/stdlib/v2/*.sdev` and `lang/web/*.sdev` are written in **v2 Prism syntax** (`set`/`to`/`use`), while `lang/cortex/` is written in **Cortex syntax**, while `webgpu.sdev` is written in broken pseudocode! A user writing in the recommended default **Prism v2** **cannot `use "lang/stdlib/ml/tensor.sdev"`**!

---

### 3.4 `P3` Security & Sandboxing Bypass Vectors (`src/lang/permissions.ts`)

- **Incomplete `PERMISSION_FUNCTIONS` Registry**:
  - Look at [permissions.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/permissions.ts#L42-L48):
    - `files` lists `['read_file', 'write_file', 'save_html']`, **omitting** `append_file`, `file_exists`, Cortex `fs.read_text` / `fs.write_text` / `fs.list_dir`, and **omitting v2 `use "relative/local/file.sdev"`** in `scanUses` (line 134 checks v1 `link "..."`, but forgets v2 `use "..."`, allowing a shared v2 script run via `sdev run <link>` on CLI to splice local files via prelink if path traversal isn't blocked!).
    - Process/OS leakage builtins (`env`, `args`, `exit`) are not gated under an `os`/`env` permission (so a shared native/VM program could read `env("OPENAI_API_KEY")` or `env("AWS_SECRET_ACCESS_KEY")` without declaring any `needs`!).
    - `serial: []` and `ai: []` have zero function entries in `PERMISSION_FUNCTIONS` (missing `teacher_query`, `distill_batch`, `evolve_forever`, WebSerial calls).
    - In v1, dynamic reflection builtins (`py_getattr`, `globals`/`vars`) must also be audited so guarded functions cannot be reached via indirect lookup if any unguarded alias remains.

---

### 3.5 `P4` Tooling, LSP & `sdev-zero/` Repository Hygiene Issues

1. **`sdev-zero/` Dummy Mirror Bloat (`lang/tools/mirror_1to1.sdev`)**:
   - Inspect [vite.config.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/sdev-zero/vite.config.sdev#L1-L87) and [mirror_1to1.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/tools/mirror_1to1.sdev#L35-L68): hundreds of files under `sdev-zero/src/`, `sdev-zero/remotion-pitch/`, `sdev-zero/supabase/`, and `sdev-zero/*.config.sdev` are **not** real implementations—they are generated placeholder stubs (`to mimeFor return "mimeFor" end`) created just to claim "1:1 `.sdev` counterparts for all 247 files in `src/`". This obscures the *genuinely impressive* real self-hosted compiler/VM files in `lang/` and hurts technical credibility with systems engineers reviewing the repository.
2. **Minimal LSP (`src/lang/tools/lsp.ts`)**:
   - Supports only full-document sync (`change: 1`, re-sending the entire file on every keystroke), single-word regex `wordAt` (`/\w/`—which **breaks on Cyrillic/Unicode identifiers** like `възраст` because JS `/\w/` only matches ASCII `[A-Za-z0-9_]`!), and lacks **completion (`textDocument/completion`)**, **rename (`textDocument/rename`)**, **find references**, **signature help**, **semantic tokens**, **code actions/quick-fixes**, and **cross-file `use` workspace indexing** for v1/v2.
3. **No Debug Symbols / Source Maps Across Lowering Passes**:
   - When code passes through `spoken language → dialect → understander → Cortex lowering → prelink → kind desugaring → Seed VM / x86-64`, runtime errors or native crashes lose exact `(original_file, original_line, original_column)` stack traces mapped back to the author's dialect.

---

## 4. Everything to Add to `sdev` — Complete Architectural & Feature Blueprint

To transform `sdev` from an ambitious self-hosted educational/experimental platform into a **genuinely world-class programming language** that keeps its unique strengths (zero-install browser-to-native reach, self-hosting simplicity, personal dialects, multilingual accessibility, local-first intent understanding, causal AI, and Cortex safety) while eliminating every flaw listed in Section 3, `sdev` needs the following architectural upgrades.

```mermaid
flowchart LR
    subgraph Frontends["Unified AST Frontends"]
        A1["Prism v2 + Gradual Types"]
        A2["Cortex (Typed AI + Effects)"]
        A3["Grammar-Aware AST Dialects & 40+ Spoken Languages"]
        A4["Legacy v1 & !#ai Adapters"]
    end

    subgraph CoreIR["Single Typed SDEV Core IR (SIR)"]
        IR1["Bidirectional Type & Effect Checker"]
        IR2["Source-Map Span Table (File, Line, Col, Dialect)"]
        IR3["SSA / Bytecode Optimizer & Monomorphizer"]
    end

    subgraph Targets["Production Backends"]
        T1["Seed VM v3 (64-bit NaN-Boxed + Generational GC + Bounds-Safe)"]
        T2["Direct Native Codegen (Linux ELF, Real Win64 PE32+, macOS Mach-O, x64/ARM64/RISC-V)"]
        T3["Real WASI 0.2 Component Emitter (Canonical ABI + WasmGC / Direct WASM)"]
        T4["sdev-nano (24 KB Bare-Metal MCU VM for ESP32 / RP2040 / STM32)"]
    end

    A1 --> IR1
    A2 --> IR1
    A3 --> IR1
    A4 --> IR1
    IR1 --> IR2 --> IR3
    IR3 --> T1
    IR3 --> T2
    IR3 --> T3
    IR3 --> T4
```

---

### 4.1 Runtime & VM v3: 64-Bit NaN-Boxed Values, Real Garbage Collection & Memory Safety

1. **Unified 64-Bit NaN-Boxed Value Representation (`Value64`)**:
   - Replace untagged 32-bit stack cells and heap-boxed floats (`$box_f`) in `seed.wat` and `sdev-vm.c` with a 64-bit IEEE-754 NaN-boxed word (as proven in LuaJIT, Wren, JavaScriptCore, and SpiderMonkey):
     - **Any non-NaN 64-bit pattern**: unboxed IEEE-754 `f64` double (**zero heap allocation** for all float math!).
     - **Quiet-NaN tag bits (`0x7FFC_0000_0000_0000`..`0xFFFF_...`)**:
       - Tag `001`: signed 48-bit inline integer (`i48`, with seamless overflow promotion to heap `BigInt`—giving identical exact integer arithmetic across Browser WASM, C VM, Native x86-64/ARM64, and Python!).
       - Tag `010`: `nothing` (`0`), `false` (`2`), `true` (`3`).
       - Tag `011`: 48-bit heap object pointer (`ObjHeader*` with 8-bit `ObjKind`: `STRING`, `LIST`, `TOME`, `CLOSURE`, `UPVALUE`, `INSTANCE`, `TENSOR`, `BUFFER`, `ERROR`, `COROUTINE`).
   - **Immediate Payoff**: `say x`, `a + b`, `x == y`, polymorphic functions (`to id with x return x end`), mixed lists `[1, "two", 3.0]`, and object fields (`say obj.title`) work **100% soundly at runtime** without fragile compile-time `@field:name` guessing or raw pointer leaks!

2. **Two-Mode Memory Management: Precise Tracing GC + Explicit `arena` Regions**:
   - **Default Mode (Mark-Sweep / Generational Incremental GC)**:
     - Every heap object gets an 8-byte GC header (`mark_bit | obj_kind | size_class | next_gc_obj`).
     - Roots: VM globals, active operand stack (`STACK_BASE..sp`), active call frames & open upvalues (`CALL_BASE..csp`), and FFI pinned handles.
     - Trigger sweep automatically when `allocated_bytes > next_gc_threshold` (growing 2x after live mark), reclaiming dead strings, temporary lists, and closures deterministically in <1 ms.
   - **Systems / Real-Time Mode (`with arena(65536) as mem ... end` or `@nogc`)**:
     - Allow low-level `oce.sdev`, games, audio, and bare-metal drivers to allocate inside scoped arenas freed in $O(1)$ at block exit.

3. **Mandatory Bounds, Type, Overflow & Stack-Limit Checks (Zero Memory Corruption)**:
   - Every `LGET`, `LSET`, and `SGET` checks `is_obj(target)` and `0 <= idx < len` (plus Python-style negative indexing `xs[-1]` → `xs[len - 1]`), throwing a catchable `IndexError` with line/column stack trace instead of corrupting WASM/C memory.
   - Dynamic growable operand stack, call-frame stack, and handler stack with a configurable recursion limit (raising catchable `RecursionError`).
   - Guard `DIV`/`MOD` against `divisor == 0` (`DivisionByZeroError`) and use saturating/checked `F2I` (`ValueError` on `NaN`/`Infinity`) instead of raw WASM traps or `SIGFPE`.

4. **Wide 32-Bit Bytecode Encoding (`SDEVC5`)**:
   - Upgrade variable-width or wide opcodes: `LOAD16`/`STORE16` (65,536 globals per module—or module-indexed globals), `LOAD_LOC16` (65,536 locals, dynamically sized stack frames in native x86-64/ARM64 instead of `LOCAL_SLOTS = 32`), `JMP32`/`JZ32`/`TRY32` (±2 GiB branch range), `CALL32`/`CLOSURE32` (4 GiB code range), and `PUSH_STR32` (4 GiB string pool).

5. **$O(1)$ Data Structures (Hash Tomes, Dynamic Arrays, String Builders)**:
   - **Tomes (`ObjTome`)**: Replace $O(N)$ linear scan with an **open-addressed Robin-Hood / Python-compact-dict hash table** storing precomputed 32-bit FNV-1a / WyHash on `ObjString` headers: $O(1)$ lookup/insert while preserving deterministic insertion order for `keys(t)` and `values(t)`! Return tagged `nothing` (not `0`!) on missing key lookup, or provide `t.get(k, default)`.
   - **Lists (`ObjList`)**: Store `[header | len | cap | elements_ptr]` with $1.5\times$ or $2\times$ geometric growth so `push(xs, item)` and `pop(xs)` are **$O(1)$ amortized** instead of $O(N)$ full copies! Add slices `xs[start..end]` with copy-on-write or view semantics.
   - **Strings (`ObjString`)**: Cache `[header | byte_len | char_len | hash32 | is_ascii_flag | utf8_bytes]`. When `is_ascii_flag == 1`, `length(s)` and `s[i]` are $O(1)$; when UTF-8 multibyte characters are present, index cleanly by Unicode codepoint (or UTF-8 byte index via explicit `s.bytes[i]`), and add an internal rope / `StringBuilder` buffer so loop concatenation `s = s + chunk` runs in **$O(N)$** instead of $O(N^2)$!

---

### 4.2 Full Unicode & True Multilingual Grammar Support

1. **Unicode-Complete Text Builtins Across All Runtimes**:
   - Embed compact Unicode Case-Folding & Category tables (~12 KB compressed range table covering Latin, Cyrillic, Greek, Arabic, Hebrew, Armenian, Georgian) in `seed.wat`, `sdev-vm.c`, and `runtime.s` so `upper("здравей")` → `"ЗДРАВЕЙ"` and `lower("БЪЛГАРИЯ")` → `"българия"` work identically in Browser WASM, Zero-Host Native, and Python!
   - Separate character vs byte APIs clearly:
     - `length(s)`, `substr(s, start, count)`, `chars(s)`, `codepoints(s)` → **Unicode scalar values / grapheme-safe** (never slicing mid-UTF-8 sequence!).
     - `byte_length(s)`, `byte_at(s, i)`, `bytes(s)`, `from_utf8(buf)` → **explicit raw byte operations** for lexers, network protocols, and binary formats.
   - Fix `wordAt` in [lsp.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/tools/lsp.ts#L49-L55) to use Unicode property escapes `/[\p{L}\p{N}_]/u` instead of ASCII `/\w/` so hover and go-to-definition work on Bulgarian, Greek, Arabic, and CJK identifiers!

2. **Phrase-Template AST Dialects & SOV/Inflected Spoken-Language Support**:
   - Upgrade Personal Dialects ([canonicalize.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/dialect/canonicalize.ts)) and the 26-language translator ([translator.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/translator/translator.sdev)) from 1-to-1 English SVO word replacement to **AST-level phrase/mixfix pattern rules** with precedence & hygiene:
     - Allow non-SVO templates such as `{target} に {value} を 設定する` (Japanese) or `{hedef} değerini {değer} yap` (Turkish) to parse directly into `AssignStmt(target, value)`.
     - Replace regex `desugarOperators` with a table-driven **Pratt operator-precedence parser** supporting custom prefix, infix (left/right-associative with numeric precedence), and postfix operators over arbitrarily nested expressions `(a[i] + 1) ** f(g(x))`.
     - Replace unit-stripping regexes with **F#-style dimensional unit checking & SI normalization** (`1km + 500m` → `1500<m>`, while `1km + 5s` is a compile-time `DimensionError`!).
     - Add localized stdlib alias tables so non-English learners can optionally call core builtins (`length`, `keys`, `read_file`, `range`, `sum`) in their native language alongside canonical names.

---

### 4.3 Unified Language Semantics, Gradual Static Types & Module Hygiene

1. **Unify `v2 Prism`, `typecheck.sdev`, and `Cortex` Into One Cohesive Language**:
   - Stop splitting energy across disconnected compilers:
     - Integrate [typecheck.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/compiler/typecheck.sdev) directly into the main v2 compilation pipeline (`lexer → parser → bidirectional type/effect checker → type erasure / specialization → codegen`), `lintSdev.ts`, and `sdev lsp`!
     - Any valid untyped `#!sdev v2` program continues to run with zero annotations (gradual typing: unannotated parameters default to `any` / inferred local types).
     - Annotated programs (`to parse_port with raw: text -> Result[int] effects [io]`) gain **100% of Cortex's static guarantees** (exhaustiveness checking, `T?` nil-narrowing, `Result[T]` + `?` error propagation, effect checking, and unboxed fast-path codegen when types are statically `int` or `float`) without forcing users into a completely separate syntax world!
   - Keep `v1` (`forge`/`conjure`), `!#ai`, and `#!sdev cortex` brace syntax strictly as **lossless AST frontends** lowering into this single Core IR (`SIR`), and port `lang/stdlib/ml/*.sdev` + `ffi.sdev` to v2/SIR so **every stdlib module works from every surface syntax**.

2. **Real Lexical Module System & Package Manager (`sdev.toml` + `sdev.lock`)**:
   - Replace `prelink` source-pasting with lexical module compilation:
     - Each file has its own **isolated module scope** (top-level `let`/`set` and helper functions starting with `_` or without `export` stay private to the module!).
     - Support `use "math.sdev" as math` (`math.sin(x)`), selective imports `use { sin, cos } from "math.sdev"`, re-exports `export use ...`, and `@user/pkg@^1.2.0` registry imports.
     - Detect circular imports with a clear dependency chain error (`A.sdev -> B.sdev -> A.sdev`).
     - Ship `sdev.toml` project manifests and cryptographic **SHA-256 `sdev.lock`** lockfiles (`sdev lock`, `sdev run --frozen`) to guarantee reproducible offline and CI builds.

3. **Modern Language Ergonomics to Add to Prism v2**:
   - **Algebraic Data Types (Tagged Unions / Enums) & Exhaustive Pattern Matching**:
     ```sdev norun
     enum Shape
       Circle(radius: float)
       Rect(w: float, h: float)
     end

     match s
       when Circle(r) -> 3.14159 * r * r
       when Rect(w, h) -> w * h
     end
     ```
   - **Destructuring & String Interpolation**:
     - List/record destructuring: `set [first, ...rest] to items`, `set { host, port } to config`.
     - Safe string interpolation: `"Hello, {name}! Score: {score + 1}"` (auto-converting any value to text without manual `+ str(...)` clutter).
   - **Lexical Closures With Mutable Upvalues & First-Class Functions**:
     - Allow `(x, y) => x + y + offset` (or `fn with x y ... end`) to **automatically capture enclosing variables lexically** via heap-promoted upvalue cells (Lua-style open/closed upvalues), and call any function variable directly as `f(10)` without `ref` or `call` ceremony!
   - **Explicit `let` / `var` / `const` Alongside Beginner `set`**:
     - Support `const MAX = 100` (immutable), `let x = 1` (local binding), and allow outer/module variable mutation explicitly (`set outer_x to 2` mutates an existing visible binding if declared in enclosing scope, or provide `global`/`outer` clarity so functions don't silently shadow module state).
   - **Complete `kind` / Class & Interface (`trait` / `shape`) System**:
     - Real constructors: `to init with self x y` invoked by `new Point(3, 4)`.
     - Arbitrary receiver expressions: `make_point().move(1, 2).scale(3)`.
     - Structural or nominal `trait` / `protocol` interfaces (`Printable`, `Iterable`, `Comparable`, operator overloading `on_add`, `on_eq` in v2 just like v1!).
   - **Structured Errors, Stack Traces & Deterministic Cleanup (`ensure` / `defer`)**:
     - `attempt ... rescue err ... ensure ... end` + Go/Zig-style `defer close(f)` guaranteed to run on normal return or exception unwind.
     - Rich `Error { kind, message, stack: [{ file, fn, line, col }] }` objects instead of raw strings.
   - **First-Class Inline Doctests / Function Examples**:
     - Support `example add(2, 3) is 5` directly on functions: displayed in IDE hover/docs, verified by `sdev test` with property-based fuzzing (`check forall x: int ...`), and zero-cost erased in production builds.

---

### 4.4 Real Native Backends, Real WASI 0.2, Real Concurrency & GPU/FFI

1. **Real Windows PE32+ Native Compiler (Delete `extractSayMessages`!)**:
   - Extend `codegen-x64.mjs` and `lang/native/codegen_x64.sdev` with a **Win64 ABI target mode** (`rcx, rdx, r8, r9` register args + 32-byte shadow space + 16-byte aligned stack + `.pdata`/`.xdata` unwind tables).
   - Write a `libc`-free Windows native runtime (`runtime-win64.s` / machine-code emitter) importing `KERNEL32.dll` (`GetStdHandle`, `ReadFile`, `WriteFile`, `CreateFileW`, `CloseHandle`, `VirtualAlloc`, `VirtualFree`, `GetCommandLineW`, `GetEnvironmentStringsW`, `QueryPerformanceCounter`, `Sleep`, `ExitProcess`).
   - Emit **dynamically sized** `.text`, `.rdata`, `.data`/`.bss`, and `.reloc` sections in `pe.mjs` and `pe_x64.sdev`—so Windows `.exe` binaries execute **100% of `sdev` (functions, recursion, loops, lists, tomes, floats, closures, classes, file I/O, CLI args)** natively!
   - Add **macOS ARM64 Mach-O (`arm64-apple-darwin`)** and **Linux/Bare-Metal RISC-V (`riscv64`)** backends sharing the same `SIR` middle-end, and consider an optional **Cranelift / LLVM / C emission (`--emit-c`) backend** for `-O3` auto-vectorized production builds!

2. **Real WASI 0.2 Component Model Compiler (`wasi-component.ts`)**:
   - Replace the single-expression `f64` stub in [wasi-component.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/runtime/wasi-component.ts) with a complete compiler that either:
     1. Compiles `SIR` functions directly to Core WebAssembly instructions (with linear-memory GC + `cabi_realloc` + Canonical ABI UTF-8 string/list/record/variant lifting & lowering) wrapped in a valid **WASI 0.2 Component binary (`\0asm\x0d\x00\x01\x00`)** targeting `wasi:cli/command@0.2.0` and `wasi:http/proxy@0.2.0`, OR
     2. Bundles the Seed VM v3 WASM core + compiled `.sdevc` module + generated Canonical ABI export trampolines into a standards-compliant component verified against `wasm-tools validate --features component-model` and `wasmtime` in CI!

3. **Real Non-Blocking `async`/`await`, Structured Concurrency & Parallel Workers**:
   - **Cooperative Event Loop & Async I/O**:
     - Replace browser sync XHR (`xhr.open('GET', url, false)`) with real async `fetch` + **WebAssembly JSPI (JavaScript Promise Integration)** or stackful VM coroutines (`CORO_NEW`, `CORO_RESUME`, `CORO_YIELD`), and `epoll`/`kqueue`/`IOCP` in `sdev-vm.c`!
   - **Structured Task Concurrency & True Parallelism**:
     - `async to fetch_all with urls` + `await task_group([ ... ])` with automatic cancellation propagation and timeouts.
     - True multi-core parallelism via **isolated Actor Workers** (Web Workers in browser, `pthread`s in `sdev-vm.c`/native) communicating over typed message channels (`chan[T]`) or zero-copy `Tensor`/`Buffer` transfers—guaranteeing **zero shared-memory data races by construction**!

4. **Real 64-Bit Native FFI, Contiguous Strided N-D Tensors & Working WebGPU**:
   - **Fix & Wire Native FFI**:
     - Implement `dlopen`/`dlsym` (POSIX) + `LoadLibraryW`/`GetProcAddress` (Windows) + `libffi` directly inside `sdev-vm.c` (and `koffi` in Node/Electron CLI).
     - Add **`ffi_free(buf)`**, **`ffi_read_ptr` / `ffi_write_ptr`**, and **`ffi_read_i64` / `ffi_write_i64`**—immediately fixing the 32-bit pointer truncation crash in [cuda.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/stdlib/ml/cuda.sdev#L28-L55)!
   - **First-Class Unboxed Strided `Tensor` VM Object**:
     - Add a native `ObjTensor` backed by contiguous `f32` / `f64` / `i32` memory (`Float32Array` / `Float64Array` in JS/WASM, 64-byte SIMD-aligned slab in C/native) with `(data_ptr, offset, shape, strides, dtype)`, zero-copy `transpose`/`reshape`/`slice` views, NumPy broadcasting rules, and SIMD-accelerated (`wasm simd128`, AVX2, ARM NEON) `TENSOR_MATMUL` / `TENSOR_ELEMWISE` opcodes—speeding up `lang/stdlib/ml/` by **100x–1,000x** even on pure CPU!
   - **Rewrite `lang/stdlib/webgpu.sdev` in Valid Prism v2 & Wire `navigator.gpu`**:
     - Rewrite `webgpu.sdev` in real, tested v2 syntax, implement the `__wgpu_*` host bridge over `navigator.gpu` in `src/lang-bridge/wasm-runtime.ts` (using async JSPI or batched command-graph submission so GPU buffer readbacks don't stall), and either ship real trained int8/fp16 weights for Micro-Brain or rename `micro-brain.ts` honestly to `rule-brain.ts` (removing the dummy all-zero `Float32Array(768)` cache).

---

### 4.5 Pushing `sdev`'s Unique Differentiators Beyond Every Existing Language

Once the core runtime, type system, and backends are rock-solid, `sdev` can take the lead in four areas where mainstream languages lag:

1. **Finish & Ship `sdev Cortex` Phases 2 & 3 (`prompt`, `tool`, `agent`, `dataset`, `eval`, `train`)**:
   - Implement the Phase-2/3 constructs in `src/lang/cortex/` and `lang/cortex/compiler/`:
     - Compile `schema` directly to both **JSON Schema** (for cloud APIs) and **GBNF / regex logit masks** (for in-browser WebLLM & local `llama.cpp`/Ollama), with BAML-style fuzzy streaming repair.
     - Implement deterministic **cassette recording & replay** (`.cortex-lock.jsonl`) so `sdev test` and `sdev eval` run offline in CI in milliseconds with exact token/cost/score regression gates.
     - Enforce runtime capability sandboxes on every `tool` (`fs.read("src")` canonicalizing `realpath` to block symlink/`..` escapes, plus interactive `approve human` prompts).

2. **`sdev-nano`: True On-Chip Microcontroller VM + Live Hardware Hot-Reload**:
   - Compile a stripped 32-bit `sdev-vm-nano.c` (~24 KB Flash, ~8 KB RAM with mark-sweep GC + `peek`/`poke`/GPIO/PWM/I2C/SPI/UART/ADC opcodes) into prebuilt firmware images for **ESP32, RP2040/RP2350, and STM32**.
   - Instead of only regex-transpiling `board "<id>"` to Arduino C++ and waiting 20 seconds for `arduino-cli`, stream `.sdevc` bytecode directly over **WebSerial / WebUSB** in **<50 milliseconds** with live REPL inspection and real-time sensor plotting into `oce.sdev`! (Keep `.ino` C++ export for 2 KB RAM 8-bit AVR ATmega328P boards.)

3. **OCE 2.0: Continuous/Noisy Causal Discovery + Time-Travel "Why / Counterfactual" Debugger**:
   - Upgrade [oce.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/stdlib/v2/oce.sdev) beyond 32 entities × 16 `int16` slots: support configurable arena sizes, fixed-point/float noisy observations (MDL scoring with Gaussian/Laplace residual tolerance instead of brittle exact integer equality), relational multi-entity interactions (`distance(e1, e2) < r`), and wire OCE directly into `TimeTravelDebugger.tsx` so clicking any variable on any step answers **"Why did `x` become `42`?"** (dynamic program slice + causal chain) and **"What if `gravity` had been `5`?"** (instant sandbox fork & trace diff).

4. **Harden Permissions & Clean Up `sdev-zero/`**:
   - Audit every host-reaching builtin in `api-registry.ts` (`append_file`, `file_exists`, `listDir`, `env`, `args`, `exit`, `fs.*`, `sys.*`, `use` local paths, WebSerial, AI calls) into [permissions.ts](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/src/lang/permissions.ts) with path-jailed VFS isolation by default.
   - Delete the auto-generated dummy export-name stubs created by [mirror_1to1.sdev](file:///c:/Users/User/Documents/sdev-web-anti/sdev-web/lang/tools/mirror_1to1.sdev) from `sdev-zero/`, keeping `sdev-zero/` 100% honest: containing only real, executable, self-hosted `.sdev` compiler, VM, stdlib, and CLI code.

---

## 5. Prioritized Engineering Execution Roadmap

| Phase | Priority | Concrete Deliverables | Verification Gate |
| :--- | :---: | :--- | :--- |
| **Phase 0: Honesty, Security & Memory-Safety Hotfixes** | **Immediate (`P0`/`P3`)** | 1. Add bounds & pointer-tag checks to `LGET`/`LSET`/`SGET` and stack-overflow checks (`sp`, `csp`, `hsp`) in `seed.wat` & `sdev-vm.c`.<br>2. Guard `DIV`/`MOD` by zero, `IABS(INT_MIN)`, and `F2I` overflow with catchable VM exceptions.<br>3. Complete `PERMISSION_FUNCTIONS` (`append_file`, `file_exists`, `env`, `args`, `exit`, `use`, `fs.*`, `ai`, `serial`).<br>4. Remove `sdev-zero/` dummy `mirror_1to1.sdev` stubs and remove dummy zero-weight cache from `micro-brain.ts`. | Fuzz suite of 10,000 malformed/out-of-bounds `.sdev` & `.sdevc` inputs achieves **0 native segfaults, 0 WASM uncatchable traps, and 0 sandbox escapes**. |
| **Phase 1: Seed VM v3 (`Value64` + GC + $O(1)$ Containers + Unicode)** | **High (`P1`)** | 1. 64-bit NaN-boxed `Value64` across `seed.wat`, `sdev-vm.c`, x86-64, and ARM64 (unboxed `f64`, unified `i48`+BigInt integers, runtime type tags).<br>2. Mark-Sweep / Generational GC + scoped `arena` blocks.<br>3. Wide 32-bit jump/call/pool/slot bytecode (`SDEVC5`).<br>4. $O(1)$ Robin-Hood hash Tomes, $O(1)$ amortized capacity Lists, $O(N)$ StringBuilder, and full Unicode UTF-8 case-folding & codepoint indexing. | 100M-iteration float/string/tome stress benchmark runs in **constant `<32 MiB` RAM**; 100,000-key tome benchmark completes in `<50 ms`; Cyrillic/Greek/Arabic/CJK string suite passes identically across all 4 runtimes. |
| **Phase 2: Unified Core IR, Gradual Types & Lexical Modules** | **High (`P2`)** | 1. Wire `typecheck.sdev` + Cortex's `Result[T]`/`?`/`match`/`effects` directly into the main v2 compiler, `lintSdev.ts`, and `sdev lsp`.<br>2. Lexical isolated modules (`use ... as ns`, `export`), `sdev.toml` + SHA-256 `sdev.lock`.<br>3. Lexical closures with mutable upvalues, `kind` constructors (`init`), chained method calls, `enum`/ADTs, destructuring, `{expr}` string interpolation, `ensure`/`defer`, structured `Error` stack traces, and `example` doctests.<br>4. Port `lang/stdlib/ml/*.sdev` & `ffi.sdev` to unified v2/SIR. | Fixed-point self-compilation (`Stage 1 == Stage 2 == Stage 3`) holds for the unified typed compiler; full LSP (Unicode hover, completion, rename, references, source-mapped diagnostics) passes in VS Code, Neovim, and Web IDE. |
| **Phase 3: Real Native Win64 PE / Mach-O, Real WASI 0.2, Async & GPU/FFI** | **Medium-High (`P0`/`P1`)** | 1. Real Win64 ABI x86-64/ARM64 machine-code & dynamic PE32+ linker (replacing `extractSayMessages`), plus macOS `arm64` Mach-O and `riscv64`.<br>2. Standards-compliant WASI 0.2 Component compiler (`\0asm\x0d...` + Canonical ABI) validated by `wasmtime`.<br>3. Real non-blocking `async`/`await` (JSPI + native `epoll`/`IOCP`/`kqueue`) + parallel actor workers with `chan[T]`.<br>4. Native 64-bit `libffi` host (`ffi_free`, `ffi_read_ptr` fixing `cuda.sdev`), contiguous SIMD `ObjTensor` with broadcasting, and valid v2 `webgpu.sdev` wired to `navigator.gpu`. | All 90+ native compiler tests pass identically on native Windows `.exe`, Linux ELF, and macOS Mach-O; `wasm-tools validate` passes on WASI exports; real 1024×1024 `matmul` hits WebGPU / BLAS / SIMD fast paths. |
| **Phase 4: Grammar-Aware Dialects, Cortex Phase 2/3, `sdev-nano` MCU & OCE 2.0** | **Strategic Differentiators** | 1. Pratt-parsed operators, dimensional SI units, and SOV/inflected phrase-pattern dialects across 40+ spoken languages.<br>2. Cortex Phase 2/3 (`model`, `prompt`, `tool`, `agent`, `dataset`, `eval`, `train`) with GBNF constrained decoding & deterministic replay cassettes.<br>3. `sdev-nano` 24 KB bare-metal VM firmware for ESP32/RP2040/STM32 with `<50 ms` WebSerial bytecode hot-reload.<br>4. OCE 2.0 noisy/continuous causal discovery integrated with Time-Travel "Why / What-If" debugging. | End-to-end Cortex agent eval replays deterministically in CI; `sdev-nano` hot-reloads bytecode onto QEMU/ESP32/RP2040; SOV Japanese/Turkish + SVO Bulgarian/English round-trip ASTs losslessly. |


---

## 6. Active Multi-Agent Status & Phase-0 Fixes Shipped (2026-12-25)

> [!NOTE]
> For live handoff notes between **Claude** and **Antigravity**, see [`AGENT_COORDINATION.md`](./AGENT_COORDINATION.md) and root [`CLAUDE.md`](../../CLAUDE.md).

### 6.1 Integration Note on Claude's Extended v2 (`src/lang-bridge/extended/` & `lang/stdlib/v2/extended.sdev`)
In the active working tree, Claude has built **Extended `sdev` v2** (`record`, `choice` algebraic sum types with `Some`/`None` & `Ok`/`Err`, exhaustive `match`, `needs`/`fails` typed effect services & `layer`/`bundle` dependency injection, refinement `type`s, `once` affine ownership checking, `model` schemas, and replayable `test` tapes) lowering deterministically to canonical `#!sdev v2`, plus mixed-version Cortex harmonization (`src/lang/cortex/mixed.ts`) and freestanding AArch64 bare-metal codegen (`src/lang-bridge/native/codegen-aarch64.mjs`).

This directly advances **Phase 2** of the roadmap above. The natural next consolidation step is porting `src/lang-bridge/extended/` to pure `.sdev` (for `bin/sdev-vm` zero-host parity) and aligning its type syntax with `lang/compiler/typecheck.sdev`.

### 6.2 Phase-0 Fixes Already Landed (2026-12-25)
- **Seed VM (`seed.wat` → `sdev-seed.wasm`) & Zero-Host C VM (`sdev-vm.c`)**:
  - Added heap-range guards (`HEAP_BASE <= p && p + 16 <= hp`) to `$is_tome` / `vm_is_tome`.
  - Added bounds & pointer-region checks to `LGET` (`0x81`), `LSET` (`0x82`), and `SGET` (`0x84`)—preventing out-of-bounds memory corruption in both WASM linear memory and native C process heap.
  - Made `DIV` (`0x13`), `MOD` (`0x14`), `IABS` (`0x9B`), and `F2I` (`0xA9`) non-trapping and C-UB-free on `0`, `INT32_MIN / -1`, `NaN`, and float overflow across both VMs.
  - Upgraded `UPPER` (`0x92`) and `LOWER` (`0x93`) from ASCII-only to full 2-byte UTF-8 case folding covering **Cyrillic** (Bulgarian/Slavic `А..Я`, `Ѐ..Џ`), **Greek** (including final `ς` and accented tonos vowels `Ά..Ώ`), and **Latin-1 Supplement** (German, French, Spanish, Portuguese, Nordic).
- **64-Bit FFI & CUDA Buffer Safety (`host.ts`, `public/sdev-interpreter.py`, `ffi.sdev`, `cuda.sdev`)**:
  - Added `ffi_free`, `ffi_read_i64`, `ffi_write_i64`, `ffi_read_ptr`, and `ffi_write_ptr` in both TypeScript and Python runtimes; fixed 32-bit pointer truncation in `cuda.sdev` (`cublasHandle_t` & `cudaMalloc`) and freed temporary host buffers in `blas_matmul` / `cuda_matmul`.
- **Shared-Program Permissions (`permissions.ts`)**:
  - Classified `append_file`, `file_exists`, `listDir` (`files`), `crawl`, `crawl_many` (`net`), and `teacher_query`, `distill_batch`, `evolve_*` (`ai`); taught `scanUses` to require `files` on local non-stdlib/non-registry v2 `use "..."` directives.
- **Unicode LSP & Extended v2 Symbols (`src/lang/tools/lsp.ts`, `src/lang/tools/symbols.ts`)**:
  - Upgraded `wordAt()` and `extractSymbols()` to Unicode `/[\p{L}\p{N}_]/u` plus Extended v2 `record`/`choice`/`trait`/`service`/`layer`/generic `to name of T` recognition so hover and go-to-definition work across Cyrillic, Greek, CJK, and Extended v2 declarations.
- **Dynamic Windows PE32+ Sections (`pe.mjs`, `scripts/sdev-native.mjs`)**:
  - Replaced fixed `0x200` / `0x400` buffers in `pe.mjs` with dynamically aligned section sizing + `opts.textBytes` support, and wired `sdev-native.mjs` (`--target windows`) to evaluate deterministic v2 programs via `selfCompile` + `sdev-seed.wasm` instead of printing raw un-evaluated `say` expression strings (full runtime Win64 ABI codegen remains scheduled for Phase 3).
- **Phase-1 $O(1)$ Open-Addressed Hash Tomes (`seed.wat`, `sdev-vm.c`)**:
  - Upgraded Tomes in both the WASM Seed VM and Zero-Host C VM from $O(N)$ linear scans to 24-byte FNV-1a open-addressed hash tables (`<= 50%` load factor) while preserving dense insertion-ordered `entriesPtr` for deterministic `keys()`/`values()`.
- **Phase-3 Multi-Statement v1/v2 WASI 0.2 WebAssembly Compiler (`src/lang/runtime/wasi-component.ts`)**:
  - Upgraded `wasi-component.ts` to compile both `#!sdev v2` Prism and `v1` Classic multi-statement functions with mutable locals, `if`/`else`, `while`/`for` range loops (`break`/`continue`), inter-function recursion, hardware math intrinsics, exported `cabi_realloc`, and Canonical ABI `[ptr, len]` UTF-8 string descriptors.
- **Phase-3 Valid Prism v2 WebGPU Stdlib & Dual-Runtime Parity (`lang/stdlib/webgpu.sdev`, `host.ts`, `public/sdev-interpreter.py`, `wasm-runtime.ts`, `api-registry.ts`)**:
  - Rewrote `lang/stdlib/webgpu.sdev` in 100% valid `#!sdev v2` Prism syntax (verified on the self-hosted Seed VM), wired `sdev:wgpu:*` host probing in `wasm-runtime.ts`, added full TypeScript + Python `wgpu_*` / `gpu_*` / `__wgpu_*` parity builtins, and promoted the `'webgpu'` registry APIs to `'implemented'`.
- **Wave-4 Gate Closures & Phase-0/3 Upgrades (`inside.ts`, `test-cortex-self.ts`, `wasi-component.ts`, `micro-brain.ts`, `sdev-zero/README.md`)**:
  - Fixed side-effecting subscript target re-evaluation and non-`show` Extended v2 record/choice probes in `src/lang/views/inside.ts` (`test:inside`: `17/17`, `294/294` programs).
  - Fixed Windows CRLF handling in `scripts/cortex/gen-tables.ts` and `scripts/test-cortex-self.ts` (`test:cortex-self`: `529/529`).
  - Added WASI 0.2 Component Model binary container (`\0asm\x0d\x00\x01\x00` on `bundle.componentBytes`) and full `list<f64>` Canonical ABI WASM array compilation (`xs[i]`, `for each x in xs`, `sum(xs)`, `[a, b, c]`) in `src/lang/runtime/wasi-component.ts` (`test:expansion`: `54/54`).
  - Exported the real 3,072-byte L2-normalized `12 × 64` `Float32Array` intent prototype tensor from `lang/agent/brain.sdev` into `micro-brain.ts` (replacing the dummy zero buffer) and clarified 1:1 structural parity stubs vs. self-hosted modules in `sdev-zero/README.md`.
- **Wave-5 True Runtime Win64 PE32+ Native Engine & OCE 2.0 Causal Tolerance / Attribution (`pe.mjs`, `codegen-win64.mjs`, `sdev-native.mjs`, `oce.sdev`, `oce.ts`, `public/sdev-interpreter.py`)**:
  - Extended `src/lang-bridge/native/pe.mjs` with multi-DLL PE32+ imports (`KERNEL32.dll` + `bcrypt.dll`) and `.rdata` payload embedding, and built `src/lang-bridge/native/codegen-win64.mjs` to emit zero-dependency runtime-executing Win64 x86-64 `.exe` binaries supporting recursion, closures, exceptions, lists, Tomes, SSE2 floats, 2-byte UTF-8 case folding, runtime `GetCommandLineA` CLI args, `CreateFileA` disk I/O, and `BCryptGenRandom` OS CSPRNG (`test-native-pe.ts`: `24/24`).
  - Upgraded OCE to 2.0 across `lang/stdlib/v2/oce.sdev`, `src/lang/builtins/oce.ts`, and `public/sdev-interpreter.py` with bounded sensor-noise tolerance (`oce_set_tolerance`, `oce_tolerance`), human-readable causal attribution (`oce_why`), and Pearl Individual Treatment Effect (`oce_counterfactual_delta`), verified across v2 Seed VM, Browser TS v1, `!#ai`, Python, and native Win64 PE32+ `.exe` (`test:oce-parity`: `10/10`, `41/41` checks).
- **Wave-6 Complete Win64 PE32+ Opcode Parity, Time-Travel OCE Law Discovery & Reference Docs (`codegen-win64.mjs`, `src/studio/why.ts`, `src/studio/runner.ts`, `TimeTravelDebugger.tsx`, `oce-library-reference.md`, `zero-host-native-and-pe.md`, `compiler-and-vm-internals.md`)**:
  - Completed 100% of non-network Seed VM opcodes in `src/lang-bridge/native/codegen-win64.mjs` via `ucrtbase.dll` (`0xAE FMATH` `sin`/`cos`/`tan`/`exp`/`log`/`pow` and `0xC3 S2F` `num(text)` via `strtod`), cooperative `0xC6 TASK` coroutine rings (running Extended v2 `record`/`together`/`start`/`channel` natively in `.exe`), and `sdev:stdin` / `sdev:append:` / `sdev:rm:` (`test-native-pe.ts`: `30/30`).
  - Wired OCE 2.0 into the Time-Travel Debugger (`discoverTraceLaws` synthesizing invariant transition laws and sequence predictions over Chrono timelines, plus step-scoped `atEventCount` mid-execution interventions in `runWhatIf`; `test-why.ts`: `34/34`, `test:ide-loading`: `PASS`).
  - Documented OCE 2.0 with runnable notebook cells in `docs/04-ai-and-causal-engine/oce-library-reference.md` and Win64 PE32+ runtime internals in `docs/06-compiler-and-internals/zero-host-native-and-pe.md` & `compiler-and-vm-internals.md` (`test:docs-cells`: `0` newly broken).
- **Wave-7 Win64 SIMD Vector Lanes (`BITS 11`), 5-Runtime Strided N-D Tensor Engine & Seed VM Time-Travel Debugger (`codegen-win64.mjs`, `lang/stdlib/v2/tensor.sdev`, `lang/stdlib/v2/ml.sdev`, `src/lang/builtins/tensor.ts`, `public/sdev-interpreter.py`, `src/studio/v2-chrono.ts`, `TimeTravelDebugger.tsx`)**:
  - Implemented `BITS 11` (`fn_lanes`, 8-lane vectorized list & pairwise reduction engine) and exact IEEE-754 shortest round-trip float formatting (`ucrtbase!_ecvt_s` + `strtod`) in `src/lang-bridge/native/codegen-win64.mjs` (`test-native-pe.ts`: `32/32`).
  - Shipped the 33-function strided N-D Tensor standard library (`lang/stdlib/v2/tensor.sdev`, zero-copy `tensor_transpose` / `tensor_slice_axis` / contiguous `tensor_reshape`, NumPy right-aligned broadcasting, 8-lane pairwise reductions, batched N-D `tensor_matmul`), added `#!sdev v2` ML activations/losses in `lang/stdlib/v2/ml.sdev` (`relu`, `sigmoid`, `softmax`, `mse`, `cross_entropy`, preserving `lang/stdlib/ml/*.sdev` `20/20` in `test-ml-stdlib.ts`), and added contiguous `Float64Array`-backed host built-ins in `src/lang/builtins/tensor.ts` and `public/sdev-interpreter.py` (`test-tensor-parity.ts`: `11/11` across Seed VM, Win64 `.exe`, Browser TS, `!#ai`, and Python).
  - Built Seed VM Time-Travel Debugging, `"Why?"` causal lineage, initial & mid-loop `"What If?"` interventions, and `"OCE Laws"` synthesis for `#!sdev v2`, Extended v2, and Classic Extended programs in `src/studio/v2-chrono.ts` & `TimeTravelDebugger.tsx` (`test-v2-chrono.ts`: `15/15`, `test:ide-loading`: `PASS`), documented in `docs/04-ai-and-causal-engine/tensor-library-reference.md` (`test:docs-cells`: `0` newly broken, `886/1052` runnable).
- **Wave-8 100% Win64 PE32+ Seed VM Opcode Coverage (`0xB2 HTTPGET` via `WININET.dll`) & 5-Runtime Reverse-Mode Autograd / Adam Engine (`codegen-win64.mjs`, `sdev-native.mjs`, `lang/stdlib/v2/autograd.sdev`, `src/lang/builtins/autograd.ts`, `public/sdev-interpreter.py`)**:
  - Added `WININET.dll` (`0xB2 HTTPGET` bump-heap HTTP/HTTPS streaming) and `KERNEL32.dll` (`Sleep` / `GetTickCount64` task timer channels `sdev:net:k`/`n`/`w`) to `src/lang-bridge/native/codegen-win64.mjs`, completing **100% of Seed VM bytecode opcodes (`0x01`–`0xFF`)** in standalone Windows PE32+ `.exe` binaries (`test-native-pe.ts`: `35/35`).
  - Shipped the 22-function reverse-mode Autograd & Adam optimizer engine (`lang/stdlib/v2/autograd.sdev`, `Float64Array`-backed `src/lang/builtins/autograd.ts`, and `public/sdev-interpreter.py`) with NumPy broadcast gradient un-reduction, 2-D SIMD matrix-multiply backprop, `ag_softmax_ce`, and bias-corrected `ag_adam_step`, verified via 180-step 2-layer XOR MLP training byte-for-byte across all 5 runtimes (`test-autograd-parity.ts`: `9/9`, `test:docs-cells`: `0` newly broken, `887/1053` runnable).
