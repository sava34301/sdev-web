# lang/native — SDEV native x86-64 assembly backend

The **browser IDE** runs SDEV on WebAssembly (see `lang/bootstrap/seed_vm.sdev` and `src/lang-bridge/seed/`).
This directory is the **desktop / native** backend: it compiles SDEV to real x86-64 assembly (GAS/AT&T syntax) linked into a static Linux ELF without libc, or directly into standalone Windows PE/COFF (`.exe`) executables. The same programs also build for **Linux AArch64** (ARM64: Raspberry Pi, ARM servers, Apple Silicon running Linux) — see below.

## Files

- `codegen_x64.sdev` — SDEV-authored x86-64 GAS assembly codegen (`x64_compile_bytecode`) and feature catalogue.
- `runtime_x64.sdev` — SDEV-authored System V AMD64 assembly runtime generator (`_start`, `sdev_say_int`, `sdev_say_str`, syscalls).
- `link.sdev` — SDEV-authored native ELF assembler and linker driver.
- `build.sdev` — SDEV-authored standalone native build driver (`sdev-vm native <prog.sdev> -o <out>`).
- `pe_x64.sdev` — SDEV-authored Windows PE/COFF (`.exe`) emitter.
- `codegen_arm64.sdev` — SDEV-authored AArch64 codegen (`arm64_translate`): turns the x86-64 output into AArch64 assembly, line by line; the twin of `src/lang-bridge/native/arm64.mjs`.

The host bridge, zero-host VM (`sdev-vm.c`), and pre-built asm runtime live under `src/lang-bridge/native/` and `bin/runtime.s` (with `pe.mjs` for Node-hosted PE generation). See [`docs/06-compiler-and-internals/zero-host-native-and-pe.md`](../../docs/06-compiler-and-internals/zero-host-native-and-pe.md) for the full zero-host and Windows PE architecture.

## Usage (Zero-Host CLI)

```bash
./bin/sdev-vm native prog.sdev -o prog
./prog
```

## Usage (Node.js Bridge)

```bash
node scripts/sdev-native.mjs prog.sdev -o prog
./prog
```

The compiler will:
1. Parse `prog.sdev`,
2. Emit `prog.s` next to `prog`,
3. Assemble + link into `prog` (static ELF, no libc, ~1 KB).

## ARM64 (AArch64)

```bash
sdev native prog.sdev --target arm64 -o prog   # on any machine with the aarch64 binutils
./prog                                         # on an ARM64 Linux machine (or qemu-aarch64 ./prog)
```

One code generator serves both machines: the x86-64 output is a small, fixed
set of instruction shapes, and `arm64.mjs` / `codegen_arm64.sdev` translate
each one (`rax`→`x9` accumulator, `rsp`→`x28` value stack, `rbp`→`x29`,
argument registers → `x0..x5`). `src/lang-bridge/native/runtime-arm64.s` is
the runtime, compiled once from `runtime-arm64.c` (a freestanding port of every
`runtime.s` helper with the same layouts and output formatting, raw syscalls,
its own `sin`/`cos`/`exp`/`log`/`pow`) by `node scripts/build-runtime-arm64.mjs`,
so building needs only `as` and `ld`. On an x86-64 machine `link.mjs` uses the
`aarch64-linux-gnu-` binutils.

`npm run test:native-arm64` runs the whole native suite as ARM64 binaries
(natively on ARM64 Linux, under `qemu-aarch64` elsewhere), checks that
`codegen_arm64.sdev` prints the same assembly as `arm64.mjs` for every program,
and that `runtime-arm64.s` matches its C source. The zero-host
`sdev-vm native` driver still builds x86-64 only.

---

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `build.sdev` | SDEV native build driver — 100% SDEV, runs on the zero-host VM. |
| `codegen_arm64.sdev` | SDEV AArch64 (ARM64) native codegen — authored in SDEV. |
| `codegen_x64.sdev` | SDEV x86-64 Native Assembly Codegen — authored in SDEV. |
| `link.sdev` | SDEV Native ELF Linker Driver — authored in SDEV. |
| `pe_x64.sdev` | SDEV Native Backend: Windows x86-64 PE/COFF (.exe) Emitter |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `runtime_x64.sdev` | SDEV Linux x86-64 Runtime Generator — authored in SDEV. |

<!-- FOLDER_INVENTORY_END -->
