# `src/lang-bridge/native/`

Native executable backends: bare-metal AArch64 codegen (`codegen-aarch64.mjs` + `runtime-aarch64.s` + `aarch64-virt.ld`, linked by `link-aarch64.mjs`; `sdev native --target aarch64-none`, tested on QEMU `virt` by `npm run test:native-aarch64`), x86-64 GAS assembly codegen (`codegen-x64.mjs`), System V AMD64 syscall runtime (`runtime.s`), binutils ELF linker (`link.mjs`), zero-dependency Windows PE32+ `.exe` generator (`pe.mjs`), standalone C Seed VM (`sdev-vm.c`), and baked C driver header (`driver-embedded.h`).

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `aarch64-virt.ld` | Default bare-metal memory map (QEMU virt: RAM 0x40000000, PL011 0x09000000, GICv2 0x08000000/0x08010000); copy it for other boards. |
| `codegen-aarch64.mjs` | SDEV → AArch64 assembly for freestanding targets: integers, text and lists (bounds-checked), peek/poke/barrier/asm, interrupt, timer, task, atomic and lock intrinsics, function values (`ref`/`call`). |
| `codegen-x64.mjs` | SDEV → x86-64 GAS assembly (AT&T syntax, Linux SysV ABI). |
| `driver-embedded.h` | Auto-generated from driver-artifact.mjs. |
| `link.mjs` | Assemble + link a generated .s into a Linux x86-64 static ELF. |
| `prelude-aarch64.sdev` | Text and list builtins for the bare-metal target, written in SDEV and compiled with every program (matches the hosted seed VM). |
| `link-aarch64.mjs` | Assemble + link AArch64 with LLVM (llvm-mc, ld.lld) or aarch64 binutils; optional flat binary. |
| `pe.mjs` | SDEV Native Windows PE/COFF (.exe) Generator. |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `runtime.s` | SDEV native runtime — hand-written x86-64 assembly (Linux SysV). |
| `runtime-aarch64.s` | Bare-metal AArch64 runtime: boot (EL2→EL1 drop, MMU + caches on), stack, .bss, exception vectors, GICv2 IRQ entry calling `on_interrupt`, preemptive round-robin task scheduler, yielding spin locks, zeroed bump heap, PL011 `say`, semihosting halt. |
| `sdev-vm.c` | sdev-vm — Standalone Zero-Host Native SDEV Virtual Machine & Compiler Host. |

<!-- FOLDER_INVENTORY_END -->
