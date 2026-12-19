# `src/lang-bridge/native/`

Native executable backends: bare-metal AArch64 and RISC-V codegen sharing one frontend (`codegen-baremetal.mjs`; `codegen-aarch64.mjs` + `runtime-aarch64.s` + `aarch64-virt.ld`, `codegen-riscv64.mjs` + `runtime-riscv64.s` + `riscv64-virt.ld`, both linked by `link-aarch64.mjs`; `sdev native --target aarch64-none|riscv64-none`, tested on QEMU `virt` by `npm run test:native-aarch64` / `test:native-riscv64`), x86-64 GAS assembly codegen (`codegen-x64.mjs`), System V AMD64 syscall runtime (`runtime.s`), binutils ELF linker (`link.mjs`), zero-dependency Windows PE32+ `.exe` generator (`pe.mjs`), standalone C Seed VM (`sdev-vm.c`), and baked C driver header (`driver-embedded.h`).

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `aarch64-virt.ld` | Default bare-metal memory map (QEMU virt: RAM 0x40000000, PL011 0x09000000, GICv2 0x08000000/0x08010000); copy it for other boards. |
| `codegen-aarch64.mjs` | The ARM64 machine for `codegen-baremetal.mjs`: registers, instructions, and the peek/poke/barrier/asm, interrupt, timer, task, atomic and lock intrinsics. |
| `codegen-baremetal.mjs` | Architecture-neutral bare-metal lowering (integers, text and lists with bounds checks, functions, function values, loops, the SDEV prelude) over a per-architecture machine object. |
| `codegen-riscv64.mjs` | The RISC-V (RV64IMA, machine mode) machine for `codegen-baremetal.mjs`: peek/poke/barrier/asm, `rdtime` timer, CLINT/PLIC interrupts with the ARM64 ids, tasks, AMO and lr/sc atomics and locks. |
| `codegen-x64.mjs` | SDEV → x86-64 GAS assembly (AT&T syntax, Linux SysV ABI). |
| `driver-embedded.h` | Auto-generated from driver-artifact.mjs. |
| `link.mjs` | Assemble + link a generated .s into a Linux x86-64 static ELF. |
| `prelude-aarch64.sdev` | Text and list builtins for both bare-metal targets, written in SDEV and compiled with every program (matches the hosted seed VM). |
| `link-aarch64.mjs` | Assemble + link AArch64 (`linkAarch64`) or RISC-V (`linkRiscv64`) with LLVM (llvm-mc, ld.lld) or GNU binutils; optional flat binary. |
| `pe.mjs` | SDEV Native Windows PE/COFF (.exe) Generator. |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `runtime.s` | SDEV native runtime — hand-written x86-64 assembly (Linux SysV). |
| `runtime-aarch64.s` | Bare-metal AArch64 runtime: boot (EL2→EL1 drop, MMU + caches on), stack, .bss, exception vectors, GICv2 IRQ entry calling `on_interrupt`, preemptive round-robin task scheduler, yielding spin locks, zeroed bump heap, PL011 `say`, semihosting halt. |
| `riscv64-virt.ld` | Default RISC-V memory map (QEMU virt with `-bios none`: RAM 0x80000000, 16550 UART 0x10000000, SiFive test device 0x100000, 10 MHz timer); copy it for other boards. |
| `runtime-riscv64.s` | Bare-metal RISC-V runtime (machine mode): boot on hart 0, stack, .bss, trap entry calling `on_interrupt` (CLINT software/timer, PLIC devices), round-robin task scheduler on `ecall`/timer, yielding spin locks, zeroed bump heap, 16550 `say`, exit through the SiFive test device. |
| `sdev.h` | C header for code linked into bare-metal programs with `--link`: sdev_putc, sdev_print_int, sdev_alloc, sdev_halt, mem* functions. |
| `sdev-vm.c` | sdev-vm — Standalone Zero-Host Native SDEV Virtual Machine & Compiler Host. |

<!-- FOLDER_INVENTORY_END -->
