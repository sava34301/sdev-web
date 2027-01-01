# Bare-metal SDEV

## Building SDEV programs for ARM64 and RISC-V boards with no operating system

---

`sdev native --target aarch64-none` and `--target riscv64-none` turn an SDEV program into a bare-metal ELF: no operating system and no C library, just your program, a small runtime and the hardware. It boots on QEMU's `virt` board, or on a real board once you give it the board's memory map.

The language is the same everywhere. A program that runs in the IDE runs on the board, and prints the same thing. This page covers what is different: building, booting, the hardware underneath, and linking C. For the language itself (shapes, interrupts, tasks, atomics, allocators, floats) read [Low-level SDEV](../02-language/low-level-sdev.md) first.

> Every example on this page is tested. `npm run test:lowlevel-docs` boots each one on QEMU for every architecture it names, and runs it on the hosted runtimes too unless it touches real devices.

## Table of Contents

1. [What you need](#what-you-need)
2. [Your first program](#your-first-program)
3. [The boards](#the-boards)
4. [Talking to devices](#talking-to-devices)
5. [Interrupts and the timer](#interrupts-and-the-timer)
6. [Tasks, atomics and memory](#tasks-atomics-and-memory)
7. [Floats](#floats)
8. [Talking to C](#talking-to-c)
9. [Classic and `sdev:ai` files](#classic-and-sdevai-files)
10. [Real boards](#real-boards)
11. [What bare metal does not do](#what-bare-metal-does-not-do)
12. [How the runtime is built](#how-the-runtime-is-built)
13. [Speed](#speed)
14. [Testing](#testing)

---

## What you need

| Tool | For | Install (Debian/Ubuntu) |
| --- | --- | --- |
| An assembler and linker | every build | `llvm` and `lld` (`llvm-mc`, `ld.lld`: both architectures), or `binutils-aarch64-linux-gnu` / `binutils-riscv64-linux-gnu` |
| `objcopy` | `--bin` flat binaries | comes with either of the above (`llvm-objcopy`) |
| A C compiler | `--link file.c` | `clang` (both architectures), or `gcc-aarch64-linux-gnu` / `gcc-riscv64-linux-gnu` |
| QEMU | running without a board | `qemu-system-arm` (gives `qemu-system-aarch64`) and `qemu-system-misc` (gives `qemu-system-riscv64`) |

`sdev doctor` lists the cross toolchains it finds. The runtimes, linker scripts and `sdev.h` ship inside the CLI (and the VS Code extension's copy of it), so nothing else is needed.

---

## Your first program

```sdev v2 aarch64 riscv64
say "hello from the board"
set total to 0
for i in range(11)
  set total to total + i
end
say "1 + 2 + ... + 10 = " + str(total)
```

```text output
hello from the board
1 + 2 + ... + 10 = 55
```

Build it and boot it:

```bash
# ARM64
sdev native hello.sdev --target aarch64-none -o hello.elf
qemu-system-aarch64 -M virt -cpu cortex-a53 -nographic -semihosting -monitor none -kernel hello.elf

# RISC-V
sdev native hello.sdev --target riscv64-none -o hello.elf
qemu-system-riscv64 -M virt -bios none -nographic -monitor none -kernel hello.elf
```

`say` writes to the board's serial port, which QEMU shows in your terminal. When the program ends, QEMU exits: through semihosting on ARM64, through the `virt` board's test device on RISC-V. The exit code is the program's (0, or one of the [error codes](#what-bare-metal-does-not-do)).

In VS Code, **sdev: Build Native Executable for…** asks for the target (or uses `sdev.native.target`).

---

## The boards

The default memory maps are QEMU's `virt` boards:

| | ARM64 (`aarch64-none`) | RISC-V (`riscv64-none`) |
| --- | --- | --- |
| CPU mode | EL1 (dropped from EL2 if started there), MMU and caches on | machine mode, no firmware (`-bios none`) |
| RAM | `0x4000_0000`, 128 MiB | `0x8000_0000`, 128 MiB |
| Serial port | PL011 at `0x0900_0000` | 16550 at `0x1000_0000` |
| Interrupt controller | GICv2: distributor `0x0800_0000`, CPU interface `0x0801_0000` | CLINT `0x0200_0000` (timer, software), PLIC `0x0c00_0000` (devices) |
| Timer | Arm generic timer, 62.5 MHz on QEMU | CLINT `mtime`, 10 MHz |
| Ending the program | semihosting | SiFive test device at `0x0010_0000` |
| Linker script | `aarch64-virt.ld` | `riscv64-virt.ld` |

Your program can ask for any of these with `link_addr("name")`, so code does not hard-wire them:

```sdev v2 aarch64 nohost
say link_addr("__uart_base") is 0x0900_0000
say link_addr("SDEV_MAX_TASKS")
say sysreg_read("cntfrq_el0")
```

```text output
1
8
62500000
```

`link_addr` takes the name of any symbol the linker script or runtime defines (`__ram_start`, `__ram_end`, `__heap_start`, `__uart_base`, `__gicd_base`, `__clint_base`, `__plic_base`, `SDEV_MAX_TASKS`, …). `sysreg_read("name")` and `sysreg_write("name", v)` are `mrs`/`msr` on ARM64 and `csrr`/`csrw` on RISC-V. Both need the name written as a literal, because it becomes part of the instruction:

```sdev v2 riscv64 nohost
say sysreg_read("mhartid")
set _ to sysreg_write("mscratch", 4321)
say sysreg_read("mscratch")
```

```text output
0
4321
```

---

## Talking to devices

A device is memory at a fixed address, so a [shape](../02-language/low-level-sdev.md#shapes-memory-layouts) describes it. This is a driver for the ARM board's PL011 serial port: `dr` is the data register, and bit 5 of `fr` (at offset `0x18`) says the transmit queue is full.

```sdev v2 aarch64 nohost
shape Pl011
  dr u32
  fr u32 at 0x18
end

set uart to Pl011 at link_addr("__uart_base")
to send with c
  while bit_and(uart.fr, 32) is not 0
    set _ to 0
  end
  set uart.dr to c
  return 0
end

set _ to send(79)
set _ to send(75)
set _ to send(10)
```

```text output
OK
```

The RISC-V board's 16550 is laid out differently: one byte per register, and bit 5 of the line status register (offset 5) says the transmitter can take a byte.

```sdev v2 riscv64 nohost
shape Ns16550
  thr u8
  lsr u8 at 5
end

set uart to Ns16550 at link_addr("__uart_base")
to send with c
  while bit_and(uart.lsr, 32) is 0
    set _ to 0
  end
  set uart.thr to c
  return 0
end

set _ to send(79)
set _ to send(75)
set _ to send(10)
```

```text output
OK
```

Each field access is one load or store of the field's width. Device memory is mapped uncached, so every read really reaches the device. Use `barrier()` when the order of two accesses matters to a device that watches both.

Hosted, the same driver runs over simulated memory: the IDE can check its logic, though nothing appears on a serial port.

---

## Interrupts and the timer

Interrupt ids are the same on both architectures:

| Id | ARM64 | RISC-V |
| --- | --- | --- |
| 0–15 | GIC software-generated interrupts | software interrupts (a pending mask over the CLINT's) |
| 30 | the Arm generic timer | the CLINT timer (`mtimecmp`) |
| 32 + n | GIC shared interrupt n (the PL011 is 33) | PLIC source n (the 16550 is source 10, id 42) |

`timer_irq()` is 30 and `timer_freq()` is the board's timer frequency, so the [interrupt examples in the language guide](../02-language/low-level-sdev.md#interrupts-and-the-timer) run unchanged on both. A device interrupt works the same way. Here the RISC-V serial port raises "transmitter empty" as soon as its interrupt-enable register asks for it, and the handler turns it off again:

```sdev v2 riscv64 nohost
set uart to 0x1000_0000
to on_interrupt with id
  say "irq " + str(id)
  set _ to poke8(uart + 1, 0)
  return 0
end

set _ to irq_enable(42)
set _ to poke8(uart + 1, 2)
set _ to wait_for_interrupt()
say "woke"
set _ to interrupts_on()
say "done"
```

```text output
woke
irq 42
done
```

`wait_for_interrupt()` wakes on a pending interrupt even while interrupts are off, the way the hardware does; the handler runs only once `interrupts_on()` lets it.

- The handler runs with interrupts masked, on the interrupted task's stack.
- A device interrupt with no `on_interrupt` in the program is switched off at the controller, so it cannot storm.
- The timer fires once per `timer_start(ticks)`. A handler that does not restart or stop it is called again as soon as it returns, which is what the hardware does.

---

## Tasks, atomics and memory

- **Tasks:** up to `SDEV_MAX_TASKS` (8) at once, the main program included, each with a 16 KiB stack. `task_yield()` switches with a supervisor call (`svc #0` / `ecall`). `tasks_preempt(ticks)` also switches every `ticks` timer counts. A switch saves the whole register file, floating-point registers included, so C code running in a task is safe.
- **Atomics** are `ldaxr`/`stlxr` (ARM64) and `amo*`/`lr.w`/`sc.w` (RISC-V) on 32-bit words. Locks spin by yielding to the next task. The ARM64 runtime turns the MMU on before your program starts, because exclusive loads and stores are only dependable on normal, cached memory.
- **Memory:** `ram_take(n)` and the runtime's own text and lists come from one zeroed bump heap between the end of your program and the end of RAM. It is never freed, so build an [arena or pool](../02-language/low-level-sdev.md#arenas-and-pools) on it for memory you give back. Running out stops the program with `sdev: out of memory`.

---

## Floats

Floats are IEEE-754 doubles, computed with the processor's floating-point instructions: ARM64's `fadd`…`fsqrt`/`frint*`, and RISC-V's D extension (the runtime turns the FPU on at boot). Printing, `num()` and `fsin`/`fcos`/`ftan`/`fexp`/`flog`/`fpow` are written in SDEV, ported from the code the hosted VM uses, so results are bit-identical to the IDE's.

One rule is stricter than hosted: an operator cannot mix a float and an integer. Convert explicitly:

```sdev v2 aarch64 riscv64 nohost
set x to 1.5
say x + 1
```

```text error
`+` between a float and an integer (line 2): turn the integer into a float with i2f()
```

`%`, `and`/`or` and `abs`/`min`/`max` do not take floats on bare metal; use `fabs` and comparisons.

---

## Talking to C

C files given with `--link` (repeatable; `.c`, `.S`, `.s`, `.o` and `.a`) are compiled for the target and linked in. SDEV calls them with `c_fn("name")` and `c_call(f, [args])`, and gives C its own functions with `c_export(ref f)`, which returns a pointer C can call and also exports `f` under its plain name.

```c
#include "sdev.h"

long add3(long a, long b, long c) { return a + b + c; }

void shout(char *s) {
  for (; *s; s++) if (*s >= 'a' && *s <= 'z') *s -= 32;
}

long apply(long (*f)(long), long x) { return f(x) * 2; }

char *stars(long n) {
  char *b = sdev_alloc(n + 1);
  memset(b, '*', n);
  return b;
}
```

```sdev v2 aarch64 riscv64 nohost link
use "lang/stdlib/v2/ffi.sdev"

to square with n
  return n * n
end

say c_call(c_fn("add3"), [1, 2, 3])
set p to c_string("make me loud")
set _ to c_call(c_fn("shout"), [p])
say c_text(p)
say c_call(c_fn("apply"), [c_export(ref square), 7])
say c_text(c_call(c_fn("stars"), [5]))
```

```text output
6
MAKE ME LOUD
98
*****
```

```bash
sdev native shout.sdev --target aarch64-none --link shout.c -o shout.elf
```

- Arguments and results are 64-bit integers or pointers, at most eight per call, written as a list literal. Floating-point arguments are not supported.
- `sdev.h` gives C the runtime's services: `sdev_putc`, `sdev_print_int`, `sdev_say_int`, `sdev_alloc` (zeroed, from the same heap) and `sdev_halt`, plus `memcpy`, `memmove`, `memset` and `memcmp`.
- C may use floating point, and SIMD on ARM64. RISC-V C is built for the `lp64` ABI (doubles passed in integer registers); a few operations may want the compiler's runtime helpers, which you link with `--link`.
- `--cc` picks the C compiler (clang by default, else the cross gcc).

Hosted there is no C, so the same program uses `c_mock("add3", ref fake_add3)` to put SDEV stand-ins in place: see [Talking to C](../02-language/low-level-sdev.md#talking-to-c) in the language guide.

---

## Classic and `sdev:ai` files

`sdev native` builds classic and `sdev:ai` files too. It translates them to v2 first (the SDEV-written `v1_to_v2_program` in `lang/legacy/v1_frontend.sdev`), adding the `use` lines for the libraries the program calls, so the result is the same machine code a v2 author would get:

```sdev classic aarch64 riscv64
shape Pl011 ::
  dr u32
  fr u32 at 0x18
;;

conjure blink(times) ::
  forge n be 0
  cycle n < times ::
    n be n + 1
    task_yield()
  ;;
  yield n
;;

forge t be task_spawn(blink, 4)
speak(task_join(t))
speak(size_of(Pl011))
```

```text output
4
28
```

`sdev native prog.sdev --emit-v2` writes the translation so you can read it. A classic construct no native build supports is named in the error (essences, for example), never silently dropped.

---

## Real boards

1. **Copy the linker script** (the defaults are `aarch64-virt.ld` and `riscv64-virt.ld` in `src/lang-bridge/native/` of the SDEV repository). Change the RAM origin and length and the device addresses to your board's. Keep every symbol the comment at the top lists.
2. **Build with it:** `sdev native prog.sdev --target aarch64-none --linker-script myboard.ld --no-semihost --bin prog.bin`.
   - `--no-semihost`: when the program ends, the core sleeps instead of asking a debugger or emulator to exit.
   - `--bin`: also writes a flat binary for boot loaders that load raw images (U-Boot `go`, a Raspberry Pi `kernel8.img`, an SPI flash).
3. **ARM64 boards** start the program at EL2 or EL1; the runtime drops to EL1 and sets up the MMU from `__ram_start`/`__ram_end` (the 1 GiB blocks that hold RAM are cached, everything else is device memory). Set `__mmu = 0` in the script to leave the MMU off. The GIC must be a GICv2 at `__gicd_base`/`__gicc_base`.
4. **RISC-V boards** must start the program in machine mode on hart 0 (other harts park). Set `__timer_freq` to the board's `mtime` rate and `__clint_base`/`__plic_base` to its controllers.
5. The serial port must be a PL011 (ARM64) or a 16550 (RISC-V) at `__uart_base`. For another port, write its driver as a shape and print through it.

---

## What bare metal does not do

These are compile errors that name the construct, never silent differences:

| Not supported | Instead |
| --- | --- |
| tomes (`{}` maps) | lists, or a shape over memory |
| closures (a function defined inside an expression) | a named function and `ref f` |
| `say` of a whole list | print each item |
| indexing text (`s[0]`) | `ord(s, i)` or `substr(s, i, 1)` |
| `throw` / `try` | return a value that means failure (as the allocators do) |
| a float and an integer in one operator | `i2f` / `f2i` |
| `asm`, `sysreg_*`, `link_addr` with a computed argument | a text literal |

Mistakes found while the program runs stop it with a message on the serial port and an exit code:

```sdev v2 aarch64 riscv64 nohost
set xs to [1, 2, 3]
say xs[2]
say xs[3]
say "never"
```

```text error
sdev: index 3 is out of range
```

| Exit code | Meaning |
| --- | --- |
| 70 | a CPU exception (an undefined instruction, a bad address) |
| 74 | a list index out of range |
| 75 | out of memory |

---

## How the runtime is built

Most of the runtime is SDEV, compiled with every program. Only what SDEV cannot say is assembly.

| File | What it holds |
| --- | --- |
| `runtime-common.sdev` | the heap (`sdev_alloc`), printing numbers and text, yielding spin locks, task spawn/finish/join |
| `runtime-aarch64.sdev`, `runtime-riscv64.sdev` | the serial port, interrupt masking, the interrupt controller, the timer, preemption, a new task's register frame |
| `runtime-float.sdev` | printing floats exactly like JavaScript, `num()`, and the fdlibm functions |
| `prelude-aarch64.sdev` | text and list built-ins for both targets, printing exactly what the hosted seed VM prints |
| `runtime-aarch64.s`, `runtime-riscv64.s` | boot before there is a stack, the MMU, exception vectors, saving the whole register file, the task switch, halting, weak `mem*` |
| `aarch64-virt.ld`, `riscv64-virt.ld` | the default memory maps |
| `sdev.h` | the C side of the runtime |

The code generator is one shared lowering (`codegen-baremetal.mjs`) over a small machine description per architecture (`codegen-aarch64.mjs`, `codegen-riscv64.mjs`). That is why both targets compile exactly the same programs. Value kinds (integer, float, text, list) come from the same type rules as the x86-64 backend.

---

## Speed

The shared lowering folds constant arithmetic, inlines small functions, keeps busy variables in callee-saved registers, gives `peek`/`poke` base+offset addressing and turns conditions into compare-and-branch. `npm run bench:native` boots the programs in `scripts/bench-native/` with `-icount shift=0`, so `timer_now()` deltas are exact instruction counts, and `--check` fails on a slowdown of more than 2% against `baseline.json`.

---

## Testing

| Command | What it checks |
| --- | --- |
| `npm run test:native-aarch64`, `npm run test:native-riscv64` | every bare-metal case boots on QEMU, and the hosted runtimes print the same |
| `npm run test:lowlevel-docs` | every example on this page and in [Low-level SDEV](../02-language/low-level-sdev.md) |
| `npm run test:lowlevel-parity` | classic, Python and the v2 libraries agree, error messages included |
| `npm run test:shapes` | the two shape passes produce identical text |
| `npm run bench:native -- --check` | no code-generation slowdown |
