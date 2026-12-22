# `src/lang-bridge/native/`

Native executable backends: bare-metal AArch64 and RISC-V codegen sharing one frontend (`codegen-baremetal.mjs`; `codegen-aarch64.mjs` + `runtime-aarch64.s`/`.sdev` + `aarch64-virt.ld`, `codegen-riscv64.mjs` + `runtime-riscv64.s`/`.sdev` + `riscv64-virt.ld`, with `runtime-common.sdev` and `runtime-float.sdev` shared, both linked by `link-aarch64.mjs`; `sdev native --target aarch64-none|riscv64-none`, tested on QEMU `virt` by `npm run test:native-aarch64` / `test:native-riscv64`), x86-64 GAS assembly codegen (`codegen-x64.mjs`), System V AMD64 syscall runtime (`runtime.s`), binutils ELF linker (`link.mjs`), zero-dependency Windows PE32+ `.exe` generator (`pe.mjs`), standalone C Seed VM (`sdev-vm.c`), and baked C driver header (`driver-embedded.h`).

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `aarch64-virt.ld` | Default bare-metal memory map (QEMU virt: RAM 0x40000000, PL011 0x09000000, GICv2 0x08000000/0x08010000); copy it for other boards. |
| `codegen-aarch64.mjs` | The ARM64 machine for `codegen-baremetal.mjs`: registers, instructions, and the peek/poke/barrier/asm, interrupt, timer, task, atomic and lock intrinsics. |
| `codegen-baremetal.mjs` | Architecture-neutral bare-metal lowering (integers, text and lists with bounds checks, functions, function values, loops, the SDEV prelude) over a per-architecture machine object. |
| `codegen-riscv64.mjs` | The RISC-V (RV64IMA, machine mode) machine for `codegen-baremetal.mjs`: peek/poke/barrier/asm, `rdtime` timer, CLINT/PLIC interrupts with the ARM64 ids, tasks, AMO and lr/sc atomics and locks. |
| `codegen-x64.mjs` | SDEV → x86-64 GAS assembly (AT&T syntax, Linux SysV ABI); floats print and compute as on the seed VM by compiling the `runtime-float.sdev` functions a program reaches. |
| `driver-embedded.h` | Auto-generated from driver-artifact.mjs. |
| `link.mjs` | Assemble + link a generated .s into a Linux x86-64 static ELF. |
| `prelude-aarch64.sdev` | Text and list builtins for both bare-metal targets, written in SDEV and compiled with every program (matches the hosted seed VM). |
| `link-aarch64.mjs` | Assemble + link AArch64 (`linkAarch64`) or RISC-V (`linkRiscv64`) with LLVM (llvm-mc, ld.lld) or GNU binutils; optional flat binary. |
| `native-files.mjs` | The text files the native backends read (SDEV runtimes and prelude, bare-metal `.s` runtimes, linker scripts, `sdev.h`): from this folder in the repository, from `__SDEV_NATIVE_FILES__` in the bundled CLI, so a downloaded `sdev.mjs` builds every target alone. |
| `pe.mjs` | SDEV Native Windows PE/COFF (.exe) Generator. |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `runtime.s` | SDEV native runtime — hand-written x86-64 assembly (Linux SysV); `ffloor`/`fceil`/`fround` match WebAssembly's `f64.floor`/`ceil`/`nearest`. |
| `runtime-aarch64.s` | Bare-metal AArch64 runtime, the assembly half: boot (EL2→EL1 drop, MMU + caches on), stack, .bss, exception vectors, GICv2 IRQ entry calling `on_interrupt`, the task switch, semihosting halt, weak mem*, and the runtime's tables. |
| `runtime-aarch64.sdev` | Bare-metal AArch64 runtime, the SDEV half: PL011 output, interrupt masking, GICv2 enable/disable/trigger, preemption on the Arm timer, a new task's register frame. |
| `runtime-common.sdev` | Bare-metal runtime services in SDEV for both targets: the zeroed bump heap (`sdev_alloc`), number and text printing, yielding spin locks, task spawn/finish/join/done. |
| `runtime-float.sdev` | Floats in SDEV for both bare-metal targets and x86-64 Linux: printing (`__rt_print_float`/`__rt_str_float`, JavaScript's shortest round-trip `Number.toString` rules via Burger–Dybvig over small bignums in `sdev_fscratch`), `num(text)` (a port of the seed VM's `$s2f`) and `fsin`/`fcos`/`ftan`/`fexp`/`flog`/`fpow` (a line-for-line port of the fdlibm code V8 uses, so results are bit-identical to the hosted VM). |
| `riscv64-virt.ld` | Default RISC-V memory map (QEMU virt with `-bios none`: RAM 0x80000000, 16550 UART 0x10000000, SiFive test device 0x100000, 10 MHz timer); copy it for other boards. |
| `runtime-riscv64.s` | Bare-metal RISC-V runtime (machine mode), the assembly half: boot on hart 0, stack, .bss, trap entry calling `on_interrupt` (CLINT software/timer, PLIC devices), the task switch on `ecall`/timer, exit through the SiFive test device, weak mem*, and the runtime's tables. |
| `runtime-riscv64.sdev` | Bare-metal RISC-V runtime, the SDEV half: 16550 output, interrupt masking, CLINT/PLIC enable/disable/trigger, the CLINT timer, preemption, a new task's register frame. |
| `sdev.h` | C header for code linked into bare-metal programs with `--link`: sdev_putc, sdev_print_int, sdev_alloc, sdev_halt, mem* functions. |
| `sdev-vm.c` | sdev-vm — Standalone Zero-Host Native SDEV Virtual Machine & Compiler Host. |

<!-- FOLDER_INVENTORY_END -->
