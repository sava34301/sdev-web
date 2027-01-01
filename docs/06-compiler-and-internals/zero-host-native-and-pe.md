# SDEV Zero-Host Architecture & Pure-SDEV Distribution

SDEV runs **zero-host** on native OS processes without Node.js, V8, or a WebAssembly runtime, while keeping the React Web IDE, browser WebAssembly runner, and TypeScript language engine intact.

---

## Path A — Standalone Native SDEV VM (`bin/sdev-vm`)

"Our own Node for SDEV."

- **Source:** [src/lang-bridge/native/sdev-vm.c](../../src/lang-bridge/native/sdev-vm.c) + [src/lang-bridge/native/driver-embedded.h](../../src/lang-bridge/native/driver-embedded.h)
- **Binary:** [bin/sdev-vm](../../bin/sdev-vm) (native executable)
- **What it contains:**
  1. Native implementation of the full SDEV v2 Seed VM instruction set (arithmetic, comparisons, control flow, `CALL`/`RET`/`CALLV`, closures, lists, tomes, IEEE-754 floats, `try`/`throw`, string/math builtins, and dynamically growing heap up to 1 GiB).
  2. The baked self-hosted compiler ([lang/compiler/driver.sdev](../../lang/compiler/driver.sdev)) embedded directly in the binary, plus on-demand compilation of the self-hosted v1 compiler ([lang/compiler/v1_driver.sdev](../../lang/compiler/v1_driver.sdev) & [lang/compiler/v1_self.sdev](../../lang/compiler/v1_self.sdev)) and the self-hosted Cortex compiler ([lang/cortex/compiler/cortexc.sdev](../../lang/cortex/compiler/cortexc.sdev) via [lang/cortex/compiler/cortexc.v2.sdev](../../lang/cortex/compiler/cortexc.v2.sdev)).
  3. Native OS host bridge over the `sdev:` virtual path protocol (`sdev:args`, `sdev:cwd`, `sdev:ls:<dir>`, `sdev:run:<dir>\n<prog>`, `sdev:exec:<cmd>`, `sdev:lower:cortex:<path>`, `sdev:compile:self|stage2|boot|v1|v1-self|v1-self-stage2|cortex:<path>`, `sdev:driver:baked|fresh|v1|v1-self|v1-self-stage2|cortex`, `sdev:append:<path>`, `sdev:rm:<path>`, `sdev:err`, `sdev:exit:<code>`, plus direct filesystem I/O).

### Usage

```bash
# Run an SDEV program directly (zero Node, zero JS, zero Wasm)
./bin/sdev-vm program.sdev [args...]
./bin/sdev-vm run program.sdev [args...]

# Compile to an SDEVC5 bytecode container (SDEVC4 files still run) and execute it
./bin/sdev-vm compile program.sdev -o program.sdevc
./bin/sdev-vm run-bc program.sdevc [args...]

# Compile to a standalone native x86-64 ELF binary via pure SDEV
./bin/sdev-vm native program.sdev -o program
```

### Rebuilding `bin/sdev-vm`

```bash
gcc -O2 -Wall -Wextra -o bin/sdev-vm src/lang-bridge/native/sdev-vm.c -lm
```

---

## Path B — Native x86-64 Self-Compiled Toolchain (`lang/native/`)

True C++-style zero-host: SDEV's own compiler and native backend compiled to standalone static Linux x86-64 ELF executables with **zero libc** and direct Linux syscalls.

### Components

1. **Compiler Driver ([lang/compiler/driver.sdev](../../lang/compiler/driver.sdev)):**
   - Compiled to native x86-64 machine code and linked against [bin/runtime.s](../../bin/runtime.s) / [src/lang-bridge/native/runtime.s](../../src/lang-bridge/native/runtime.s).
   - Reads the target source file from `argv[1]` (or `<stdin>`), resolves `use "..."` modules directly via `sys_open`/`sys_read`, and emits the bytecode + string pool stream.
2. **Pure-SDEV Bytecode → x86-64 Codegen ([lang/native/codegen_x64.sdev](../../lang/native/codegen_x64.sdev)):**
   - `x64_compile_bytecode(bc, pool)` translates compiled SDEV v2 bytecode and string pool into standalone System V AMD64 GAS assembly (`sdev_main`).
3. **Pure-SDEV Native Build Driver ([lang/native/build.sdev](../../lang/native/build.sdev)):**
   - Orchestrates compilation (`sdev:compile:self:<path>`), native assembly emission (`x64_compile_bytecode`), and assembling/linking (`as` + `ld`) into a static ELF executable.
4. **Native Runtime ([src/lang-bridge/native/runtime.s](../../src/lang-bridge/native/runtime.s) & [lang/native/runtime_x64.sdev](../../lang/native/runtime_x64.sdev)):**
   - Provides `_start`, `sdev_alloc` (512 MiB `MAP_NORESERVE` `sys_mmap` arena), string/list/tome/float primitives, `attempt`/`rescue`/`throw`, and direct syscall wrappers for `read_file`, `write_file`, `append_file`, `file_exists`, `args`, `env`, `exit`, `now_ms`, `sleep_ms`, and the `sdev:` host protocol (`<stdin>`, `sdev:args`, `sdev:ls:`, `sdev:exec:`, `sdev:err`, `sdev:exit:`, `sdev:append:`).
5. **Pure-SDEV Bytecode VM ([lang/runtime/vm.sdev](../../lang/runtime/vm.sdev)):**
   - Extended with `PUSH_STR`, `LOAD`/`STORE`, `CALL`/`RET`/`ENTER`, `LOAD_LOC`/`STORE_LOC`, `JMP`/`JZ`, comparisons, string ops (`LEN`, `SGET`, `I2S`, `CHR`, `STREQ`, `STRCAT`, `UPPER`, `LOWER`, `TRIM`, `SUBSTR`, `FIND`), host I/O, and `vm_from_driver_stream`.

### Native Fixed-Point Self-Compilation

```bash
# Compile driver.sdev natively using pure SDEV (zero JS/Node)
./bin/sdev-vm native lang/compiler/driver.sdev -o sdev-driver-s2

# Run the natively compiled compiler on its own source
./sdev-driver-s2 lang/compiler/driver.sdev
```

---

## Linux AArch64 (ARM64)

`sdev native prog.sdev --target arm64` builds the same program for ARM64
Linux. The x86-64 codegen's output is translated instruction by instruction
([src/lang-bridge/native/arm64.mjs](../../src/lang-bridge/native/arm64.mjs),
and in SDEV [lang/native/codegen_arm64.sdev](../../lang/native/codegen_arm64.sdev))
and linked against [runtime-arm64.s](../../src/lang-bridge/native/runtime-arm64.s),
built from [runtime-arm64.c](../../src/lang-bridge/native/runtime-arm64.c): the
same helpers, heap layouts, float formatting and `sdev:` host protocol as
`runtime.s`, over raw AArch64 syscalls with no libc. Generated code keeps its
value stack in `x28` and its frame in `x29`; the real `sp` belongs to the
runtime.

```bash
sdev native prog.sdev --target arm64 -o prog      # aarch64-linux-gnu-as/ld on x86-64 hosts
qemu-aarch64 ./prog                               # or run ./prog on the ARM64 machine
npm run test:native-arm64                         # the native suite as ARM64 binaries
```

The zero-host `sdev-vm native` path below still emits x86-64 only.

---

## Path C — Zero-Dependency Windows x86-64 PE32+ (`.exe`) Runtime Native Compiler

On Windows, SDEV compiles programs directly into standalone, runtime-executing 64-bit console executables (`PE32+`) from raw x86-64 machine code without Visual Studio, MSVC, MinGW/GCC, or external linkers:

- **Multi-DLL PE32+ Linker ([src/lang-bridge/native/pe.mjs](../../src/lang-bridge/native/pe.mjs)):**
  - **Mode A (Runtime Engine):** Emits DOS stub, `PE\0\0` signature, COFF AMD64 (`0x8664`), PE32+ Optional Header (`0x020B`, CUI subsystem `3`, 8 MiB stack reserve), dynamically sized `.text` and `.rdata` sections, multi-DLL Import Directory Table + ILT + IAT (`KERNEL32.dll`, `bcrypt.dll`, `ucrtbase.dll`, and `WININET.dll`), and embedded `[poolLen | bcLen | stringPool | bytecode]` `.rdata` payload with two-pass RVA resolution.
  - **Mode B (Static Console Fallback):** Preserves classic 3-import `linkPe(messages, outPath, exitCode)` compatibility.
- **Win64 x86-64 Runtime Engine ([src/lang-bridge/native/codegen-win64.mjs](../../src/lang-bridge/native/codegen-win64.mjs)):**
  - Allocates a 64 MiB zeroed arena via `VirtualAlloc` matching the Seed VM memory map (`TEXT_BASE = 0x100000`, `HSTACK_BASE = 0x110000`, `VSTACK_BASE = 0x190000`, `CSTACK_BASE = 0x590000`, `CODE_BASE = 0x990000`, `HEAP_BASE = 0xD90000`) and `2 mod 4` tagged float boxes.
  - Implements **100% of Seed VM bytecode opcodes (`0x01`–`0xFF`)**: functions, recursion, closures (`CLOSURE` / `CLOSURE_FAR` / `CALLV`), `TRY`/`ENDTRY`/`THROW`/`THROW_AS`, lists, dynamic 24-byte Tomes, strings (`split`, `join`, `replace`, 2-byte UTF-8 case folding for Cyrillic/Greek/Latin-1), SSE2/SSE4.1 `f64` math, exact IEEE-754 shortest round-trip decimal formatting (`fn_f2s` via `ucrtbase!_ecvt_s` + `strtod` verification), `ucrtbase.dll` transcendentals (`FMATH` `sin`/`cos`/`tan`/`exp`/`log`/`pow`) & exact `strtod`-backed `S2F` (`num(text)`), **`0xB2 HTTPGET` (`http_get(url)` streaming arbitrary-size HTTP/HTTPS responses onto the bump heap via `WININET.dll`)**, **`BITS 11` 8-lane vectorized list & tensor operations (`fn_lanes`, matching `seed.wat` `$lanes` pairwise reduction trees bit-for-bit)**, polymorphic `BITS` (`0..11`, `13..25`), and cooperative `TASK` (`0xC6`) coroutine rings & channels.
  - Provides live Win32 host channels at runtime: `sdev:args` (`GetCommandLineA`), `sdev:cwd` (`GetCurrentDirectoryA`), `sdev:time` (`GetSystemTimeAsFileTime`), `sdev:net:k` / `sdev:net:n` / `sdev:net:w` (`GetTickCount64` monotonic clock & `Sleep` task timers), `sdev:stdin` / `sdev:in` (`ReadFile` on `STD_INPUT_HANDLE`), `sdev:random:<n>` & `random()` (`BCryptGenRandom`), `sdev:append:<path>` (`SetFilePointer` `FILE_END`), `sdev:rm:<path>` (`DeleteFileA`), `sdev:err`, `sdev:exit:<code>`, and full disk `read_file` / `write_file` (`CreateFileA` / `GetFileSize` / `ReadFile` / `WriteFile` / `CloseHandle`).
- **Pure-SDEV PE Emitter:** [lang/native/pe_x64.sdev](../../lang/native/pe_x64.sdev) (`pe_build_minimal_exe`, `pe_verify_header`).

```bash
node scripts/sdev-native.mjs program.sdev --target windows -o program.exe
.\program.exe arg1 arg2
```

Verified by `node scripts/run-ts.mjs scripts/test-native-pe.ts` (`35/35` checks), `node scripts/run-ts.mjs scripts/test-tensor-parity.ts` (`11/11` checks), `node scripts/run-ts.mjs scripts/test-autograd-parity.ts` (`9/9` checks), and `npm run test:oce-parity` (`native Windows PE32+ build = v2`).

---

## Path D — Standalone 100% Pure-SDEV Distribution (`sdev-zero/`)

[sdev-zero/](../../sdev-zero/README.md) is the self-contained, zero-host SDEV distribution directory:

- **0 foreign language files** (`0` `.js`, `.mjs`, `.ts`, `.tsx`, `.py`, `.wat`, or `.wasm` files — verified automatically by `./bin/sdev doctor`).
- **Exact 1:1 `.sdev` Mirror of Repository Source & Core `lang/` Modules:** Mirrors every source file across `bin/`, `cli/`, `src/`, `scripts/`, `supabase/functions/`, `remotion-pitch/`, `extension/`, `public/`, `drizzle/`, `tools/`, `AI/`, and config files, alongside pure-SDEV language & CLI modules in `sdev-zero/lang/` and `sdev-zero/cli/`.
- **Zero-host test runner** ([sdev-zero/scripts/test-all.sdev](../../sdev-zero/scripts/test-all.sdev)) executing without Node.js or WebAssembly.

### Commands (`cd sdev-zero`)

```bash
./bin/sdev doctor                         # Audit 0 foreign files & toolchain health
./bin/sdev bootstrap [--v1|--cortex]      # Verify self-hosted & bare-metal fixed points (v2, v1, Cortex)
./bin/sdev test                           # Run all zero-host pure-SDEV test suites
./bin/sdev run program.sdev               # Run an SDEV v2 or #!sdev cortex program
./bin/sdev run --v1 classic.sdev          # Run an SDEV v1 program
./bin/sdev eval [--v1|--cortex] "<code>"  # Evaluate an inline v2/v1/Cortex snippet
./bin/sdev native [--v1|--cortex] p.sdev  # Compile v2, v1, or Cortex to a static Linux x86-64 ELF binary
./bin/sdev-cortexc lower lang/cortex/compiler/cortexc.sdev # Bare-metal zero-libc ELF Cortex compiler
./bin/sdev compile [--v1] p.sdev -o a.sdevc # Compile v2 or v1 to an SDEVC5 bytecode container
./bin/sdev run-bc a.sdevc                 # Execute an SDEVC5 (or SDEVC4) bytecode container
./bin/sdev pe app.exe 0                   # Emit a standalone Windows x86-64 PE32+ (.exe)
./bin/sdev check [--v1] program.sdev      # Validate syntax, arity, and symbols
./bin/sdev disasm [--v1] program.sdev     # Disassemble compiled v2/v1 bytecode
./bin/sdev-v1-driver lang/compiler/v1_self.sdev # Bare-metal pure-v1 ELF compiler driver
./bin/sdev lint program.sdev              # Run pure-SDEV static linter (SDEV001..SDEV015)
./bin/sdev fmt program.sdev -w            # Format SDEV source code
./bin/sdev translate program.sdev         # Translate localized keywords across 26 human languages
./bin/sdev v1 classic.sdev                # Transpile SDEV v1 mystical syntax to canonical v2
./bin/sdev web                            # Build the complete SDEV website in pure SDEV
```
