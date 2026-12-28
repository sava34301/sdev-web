#!/usr/bin/env node
// Regression suite for the bare-metal backends (ARM64 and RISC-V).
//
//   node scripts/test-native-baremetal.mjs                  # aarch64 (default)
//   node scripts/test-native-baremetal.mjs --arch riscv64
//   node scripts/test-native-baremetal.mjs --only atomics-race   # one case
//
// Every case is compiled to a freestanding ELF, booted on QEMU's `virt` board
// (no operating system, no firmware) and its serial output compared with the
// expected text. Cases marked `hosted` also run on the hosted seed VM
// (bin/sdevhost.mjs), which must print the same thing — the hardware
// intrinsics there act on lang/stdlib/v2/hw.sdev's simulated memory. (That
// check does not depend on the architecture, so only the aarch64 run does it.)
//
// A case marked `only: 'aarch64'` uses something the other target lacks
// (interrupts, tasks, ARM instructions); `riscv64: { … }` overrides fields for
// the RISC-V run. On RISC-V the scratch RAM addresses 0x41xx_xxxx/0x44xx_xxxx
// move to 0x81xx_xxxx/0x84xx_xxxx (its RAM starts at 0x8000_0000).
//
// Needs a toolchain for the architecture (LLVM llvm-mc + ld.lld, or GNU
// binutils) and qemu-system-aarch64 / qemu-system-riscv64. Without them the
// suite says what is missing and fails, unless --allow-skip is given.

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAsmAarch64 } from '../src/lang-bridge/native/codegen-aarch64.mjs';
import { generateAsmRiscv64 } from '../src/lang-bridge/native/codegen-riscv64.mjs';
import { linkAarch64, linkRiscv64, findToolchain } from '../src/lang-bridge/native/link-aarch64.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HW = 'use "lang/stdlib/v2/hw.sdev"\n';
const IRQ = 'use "lang/stdlib/v2/irq.sdev"\n';
const TICKS = HW + IRQ + `set ticks to 0x4400_0000

to on_interrupt with id
  if id is timer_irq()
    set n to peek32(ticks) + 1
    set _ to poke32(ticks, n)
    say "tick " + str(n)
    if n < 3
      set _ to timer_start(timer_freq() / 100)
    else
      set _ to timer_stop()
    end
  else
    say "irq " + str(id)
  end
  return 0
end

set _ to poke32(ticks, 0)
set _ to irq_enable(timer_irq())
set _ to irq_enable(5)
set _ to interrupts_on()
set _ to irq_trigger(5)
set t0 to timer_now()
set _ to timer_start(timer_freq() / 100)
while peek32(ticks) < 3
  set _ to wait_for_interrupt()
end
say timer_now() - t0 >= timer_freq() / 100 * 3
say "done"`;

const CASES = [
  { name: 'say-int', src: 'say 42', out: '42\n', hosted: true },
  { name: 'say-neg', src: 'say 0 - 42', out: '-42\n', hosted: true },
  { name: 'say-str', src: 'say "hello, metal"', out: 'hello, metal\n', hosted: true },
  { name: 'str-var', src: 'set s to "hi"\nsay s', out: 'hi\n', hosted: true },
  { name: 'arith', src: 'say 3 * 4 + 5\nsay 17 / 5\nsay 17 % 5\nsay (0 - 17) / 5', out: '17\n3\n2\n-3\n', hosted: true },
  { name: 'compare', src: 'say 3 < 4\nsay 3 > 4\nsay 4 <= 4\nsay 5 >= 6\nsay 2 is 2\nsay 2 is not 2', out: '1\n0\n1\n0\n1\n0\n', hosted: true },
  { name: 'logic', src: 'say 2 and 3\nsay 0 or 0\nsay not 0\nsay not 5', out: '1\n0\n1\n0\n', hosted: true },
  { name: 'hex-literals', src: 'say 0xff\nsay 0b1010\nsay 0o17\nsay 0x0900_0000', out: '255\n10\n15\n150994944\n', hosted: true },
  { name: 'if-else', src: 'set x to 10\nif x > 5\n  say 1\nelse\n  say 0\nend', out: '1\n', hosted: true },
  { name: 'while', src: 'set i to 0\nwhile i < 3\n  say i\n  set i to i + 1\nend', out: '0\n1\n2\n', hosted: true },
  {
    name: 'break-continue',
    src: 'set i to 0\nwhile i < 10\n  set i to i + 1\n  if i % 2 is 0\n    continue\n  end\n  if i > 7\n    break\n  end\n  say i\nend',
    out: '1\n3\n5\n7\n',
    hosted: true,
  },
  { name: 'fib', src: 'to fib with n\n  if n < 2\n    return n\n  end\n  return fib(n - 1) + fib(n - 2)\nend\nsay fib(20)', out: '6765\n', hosted: true },
  {
    name: 'locals-globals',
    src: 'set total to 100\nto add3 with a b c\n  set s to a + b + c\n  return s + total\nend\nsay add3(1, 2, 3)\nsay total',
    out: '106\n100\n',
    hosted: true,
  },
  { name: 'big-ints', src: 'say 0x7fffffff * 4\nsay 0 - 0x1_0000_0000', out: '8589934588\n-4294967296\n' },
  {
    name: 'mmio-ram',
    src: HW + 'set p to 0x4100_0000\nset _ to poke32(p, 0x12345678)\nsay peek8(p)\nsay peek16(p + 2)\nsay peek32(p)\n' +
      'set _ to poke8(p + 1, 0)\nsay peek32(p)\nset _ to poke16(p, 0xbeef)\nsay peek16(p)\nset _ to barrier()\nsay peek8(p + 64)',
    out: '120\n4660\n305419896\n305397880\n48879\n0\n',
    hosted: true,
  },
  {
    name: 'mmio-64',
    src: HW + 'set p to 0x4100_0000\nset _ to poke64(p, 0x1_2345_6789)\nsay peek64(p)\nsay peek32(p + 4)',
    out: '4886718345\n1\n',
  },
  {
    name: 'uart-driver',
    src: HW + 'set uart to 0x0900_0000\nto send with c\n  while peek32(uart + 0x18) % 64 >= 32\n    set _ to 0\n  end\n' +
      '  set _ to poke8(uart, c)\n  return 0\nend\nset _ to send(79)\nset _ to send(75)\nset _ to send(10)',
    out: 'OK\n',
  },
  { name: 'inline-asm', src: HW + 'set _ to asm("nop; nop")\nset _ to asm("isb")\nsay 1', out: '1\n', hosted: true },
  {
    name: 'cpu-exception',
    // An undefined instruction lands in the runtime's exception vectors.
    src: HW + 'say 1\nset _ to asm("udf #0")\nsay 2',
    out: '1\nsdev: cpu exception\n',
    exit: 70,
  },
  { name: 'say-join', src: 'set n to 7\nsay "n=" + str(n) + "!"\nsay str(5)\nsay "a" + "b"', out: 'n=7!\n5\nab\n', hosted: true },
  // The hosted VM mis-handles text + number without str() (a known seed VM bug), so native only.
  { name: 'say-join-numbers', src: 'set n to 7\nsay "n=" + n + "!"\nsay 1 + 2 + "a"\nsay "a" + 1 + 2', out: 'n=7!\n3a\na12\n' },
  {
    name: 'sgi-masked-then-delivered',
    src: IRQ + 'to on_interrupt with id\n  say "irq " + str(id)\n  return 0\nend\n' +
      'set _ to irq_enable(3)\nset _ to irq_enable(4)\nsay "masked"\nset _ to irq_trigger(4)\nset _ to irq_trigger(3)\n' +
      'say "still masked"\nset _ to interrupts_on()\nsay "after"\nset _ to irq_trigger(7)\nsay "end"',
    // Software interrupts are always enabled on GICv2: id 7 arrives without irq_enable.
    out: 'masked\nstill masked\nirq 3\nirq 4\nafter\nirq 7\nend\n',
    hosted: true,
  },
  { name: 'timer-ticks', src: TICKS, out: 'irq 5\ntick 1\ntick 2\ntick 3\n1\ndone\n', hosted: true },
  // Firmware on real boards starts in EL2; the runtime drops to EL1 first.
  { name: 'timer-ticks-from-el2', src: TICKS, out: 'irq 5\ntick 1\ntick 2\ntick 3\n1\ndone\n', machine: 'virt,virtualization=on' },
  {
    name: 'timer-irq-disable',
    // The timer expires while its interrupt is disabled at the GIC: nothing
    // arrives. Enabling it lets the waiting (level) interrupt through once.
    src: IRQ + 'to on_interrupt with id\n  say "tick"\n  set _ to timer_stop()\n  return 0\nend\n' +
      'to spin with ticks\n  set t to timer_now()\n  while timer_now() - t < ticks\n    set _ to 0\n  end\n  return 0\nend\n' +
      'set _ to irq_enable(timer_irq())\nset _ to irq_disable(timer_irq())\nset _ to interrupts_on()\nset _ to timer_start(1000)\n' +
      'set _ to spin(100000)\nsay "quiet"\nset _ to irq_enable(timer_irq())\nset _ to spin(100000)\nsay "done"',
    out: 'quiet\ntick\ndone\n',
  },
  {
    name: 'timer-masked-wfi',
    // wfi wakes on a pending interrupt even while masked; the handler runs once unmasked.
    src: IRQ + 'to on_interrupt with id\n  say "tick"\n  set _ to timer_stop()\n  return 0\nend\n' +
      'set _ to irq_enable(timer_irq())\nset _ to timer_start(1000)\nset _ to wait_for_interrupt()\nsay "woke"\nset _ to interrupts_on()\nsay "done"',
    out: 'woke\ntick\ndone\n',
    hosted: true,
  },
];

const TASKS = 'use "lang/stdlib/v2/tasks.sdev"\n';
CASES.push(
  {
    name: 'tasks-cooperative',
    src: TASKS + "to sum_to with n\n  set total to 0\n  set i to 1\n  while i <= n\n    set total to total + i\n    if i % 10 is 0\n      set _ to task_yield()\n    end\n    set i to i + 1\n  end\n  return total * 10 + task_id()\nend\n\nset a to task_spawn(ref sum_to, 100)\nset b to task_spawn(ref sum_to, 50)\nsay a\nsay b\nsay task_done(a)\nsay task_join(b)\nsay task_join(a)\nsay task_done(a)\nsay task_join(99)\nset f to ref sum_to\nsay call f(4)\n",
    out: '1\n2\n0\n12752\n50501\n1\n-1\n100\n',
    hosted: true,
  },
  {
    name: 'tasks-limit',
    src: TASKS + 'to one with x\n  return x\nend\nset i to 0\nset last to 0\nwhile i < 8\n  set last to task_spawn(ref one, i)\n  set i to i + 1\nend\nsay last\nsay task_join(7)',
    out: '-1\n6\n',
    hosted: true,
  },
  // Two tasks that never yield: only the timer can give the main program the CPU back.
  { name: 'tasks-preempt', src: HW + IRQ + TASKS + "set stop to 0x4400_0000\nset counts to 0x4400_0010\n\n# Never yields: only a timer interrupt can take the CPU away from it.\nto spin with slot\n  set n to 0\n  while peek32(stop) is 0\n    set n to n + 1\n    set _ to poke32(counts + slot * 4, n)\n  end\n  return slot\nend\n\nset _ to poke32(stop, 0)\nset _ to poke32(counts, 0)\nset _ to poke32(counts + 4, 0)\nset _ to tasks_preempt(timer_freq() / 1000)\nset a to task_spawn(ref spin, 0)\nset b to task_spawn(ref spin, 1)\nwhile peek32(counts) is 0 or peek32(counts + 4) is 0\n  set _ to task_yield()\nend\nsay \"both spinners ran, main still runs\"\nset _ to poke32(stop, 1)\nsay task_join(a) + task_join(b)\nset _ to tasks_preempt(0)\nsay \"done\"\n", out: 'both spinners ran, main still runs\n1\ndone\n' },
  { name: 'tasks-preempt-from-el2', src: HW + IRQ + TASKS + "set stop to 0x4400_0000\nset counts to 0x4400_0010\n\n# Never yields: only a timer interrupt can take the CPU away from it.\nto spin with slot\n  set n to 0\n  while peek32(stop) is 0\n    set n to n + 1\n    set _ to poke32(counts + slot * 4, n)\n  end\n  return slot\nend\n\nset _ to poke32(stop, 0)\nset _ to poke32(counts, 0)\nset _ to poke32(counts + 4, 0)\nset _ to tasks_preempt(timer_freq() / 1000)\nset a to task_spawn(ref spin, 0)\nset b to task_spawn(ref spin, 1)\nwhile peek32(counts) is 0 or peek32(counts + 4) is 0\n  set _ to task_yield()\nend\nsay \"both spinners ran, main still runs\"\nset _ to poke32(stop, 1)\nsay task_join(a) + task_join(b)\nset _ to tasks_preempt(0)\nsay \"done\"\n", out: 'both spinners ran, main still runs\n1\ndone\n', machine: 'virt,virtualization=on' },
);

const ATOMIC = 'use "lang/stdlib/v2/atomic.sdev"\n';
CASES.push(
  { name: 'atomics-basic', src: ATOMIC + "set c to 0x4400_0100\nset _ to atomic_store(c, 5)\nsay atomic_add(c, 3)\nsay atomic_swap(c, 20)\nsay atomic_load(c)\nsay atomic_cas(c, 7, 1)\nsay atomic_cas(c, 20, 1)\nsay atomic_load(c)\nset l to 0x4400_0200\nset _ to atomic_store(l, 0)\nsay lock_try(l)\nsay lock_try(l)\nset _ to lock_release(l)\nset _ to lock_acquire(l)\nsay lock_try(l)\nset _ to lock_release(l)\nsay \"ok\"\n", out: '8\n8\n20\n0\n1\n1\n1\n0\n0\nok\n', hosted: true },
  // Two preempted tasks, 20000 rounds each: the atomic and the lock-guarded
  // counters lose no update to the timer. The plain peek/poke counter yields
  // between its read and its write, so it always loses updates, even on a
  // QEMU that follows the wall clock (these suites boot with -icount, so the
  // timer is deterministic too).
  { name: 'atomics-race', src: ATOMIC + IRQ + TASKS + "set racy to 0x4400_0000\nset counted to 0x4400_0010\nset guarded to 0x4400_0020\nset lock to 0x4400_0030\n\nto bump with rounds\n  set i to 0\n  while i < rounds\n    set seen to peek32(racy)\n    # Hand the CPU over inside the window: the other task reads the same\n    # value before this write, so an update is lost whatever the timer does.\n    set _ to task_yield()\n    set _ to poke32(racy, seen + 1)\n    set _ to atomic_add(counted, 1)\n    set _ to lock_acquire(lock)\n    set seen to peek32(guarded)\n    set d to 0\n    while d < 20\n      set d to d + 1\n    end\n    set _ to poke32(guarded, seen + 1)\n    set _ to lock_release(lock)\n    set i to i + 1\n  end\n  return 0\nend\n\nset _ to atomic_store(racy, 0)\nset _ to atomic_store(counted, 0)\nset _ to atomic_store(guarded, 0)\nset _ to atomic_store(lock, 0)\nset _ to tasks_preempt(timer_freq() / 20000)\nset a to task_spawn(ref bump, 20000)\nset b to task_spawn(ref bump, 20000)\nset _ to task_join(a) + task_join(b)\nset _ to tasks_preempt(0)\nsay atomic_load(counted)\nsay atomic_load(guarded)\nsay atomic_load(racy) < 40000\n", out: '40000\n40000\n1\n' },
  {
    name: 'mmu-on',
    // SCTLR_EL1: M (MMU), C (data cache) and I (instruction cache) are set.
    src: HW + 'set _ to asm("mrs x1, sctlr_el1; movz x2, #0x4400, lsl #16; str x1, [x2]")\nset v to peek64(0x4400_0000)\nsay v % 2\nsay (v / 4) % 2\nsay (v / 4096) % 2',
    out: '1\n1\n1\n',
  },
);

// Text and list builtins, checked against the hosted seed VM line by line.
CASES.push(
  { name: 'text-builtins', src: "say substr(\"hello world\", 2, 5)\nsay substr(\"hello\", 3, 10)\nsay substr(\"hello\", 0 - 2, 2)\nsay find(\"hello\", \"ll\")\nsay find(\"hello\", \"z\")\nsay contains(\"hello\", \"ell\")\nsay upper(\"Hi there 9\")\nsay lower(\"Hi THERE\")\nsay \"[\" + trim(\"  a b  \") + \"]\"\nsay replace(\"a-b-c\", \"-\", \"+\")\nsay replace(\"aaa\", \"a\", \"bb\")\nset parts to split(\"a,b,,c\", \",\")\nsay length(parts)\nsay parts[2]\nsay join(parts, \"|\")\nsay join(split(\"abc\", \"\"), \".\")\nsay sum(range(5))\nsay length(range(0))\nsay chr(72) + chr(105)\nsay ord(\"AB\", 1)\nsay str(0 - 123) + \"x\"\nsay int(\"42\") + 1\nsay int(\"-7\") + 1\nsay \"ab\" is \"ab\"\nsay \"ab\" is \"abc\"\nsay \"ab\" is not \"ab\"\nset xs to [1, 2, 3]\nsay length(\"\")\nsay min(3, 9)\nsay max(3, 9)\nsay abs(0 - 4)\n", out: "llo w\nlo\nhe\n2\n-1\n1\nHI THERE 9\nhi there\n[a b]\na+b+c\nbbbbbb\n4\n\na|b||c\na.b.c\n10\n0\nHi\n66\n-123x\n43\n-6\n1\n0\n0\n0\n3\n9\n4\n", hosted: true },
  { name: 'lists', src: "use \"lang/stdlib/v2/list.sdev\"\nset xs to [3, 1, 2]\nset xs to xs + [4]\nsay length(xs)\nsay xs[3]\nset xs[0] to 30\nsay sum(xs)\nset names to [\"ada\", \"bo\"]\nset names to names + [\"cy\"]\nsay join(names, \", \")\nset total to 0\nfor each n in xs\n  if n is 2\n    continue\n  end\n  set total to total + n\nend\nsay total\nfor each w in split(\"x y z\", \" \")\n  say upper(w) + \"!\"\nend\nset grid to [[1, 2], [3, 4]]\nset row to grid[1]\nsay row[0]\nto greet with who\n  return \"hi \" + who\nend\nsay greet(\"sam\")\nset s to \"\"\nset i to 0\nwhile i < 5\n  set s to s + str(i)\n  set i to i + 1\nend\nsay s\nset m to mklist(3)\nset m[2] to 9\nsay m[2] + m[0]\nsay find(\"banana\", \"nan\")\n", out: "4\n4\n37\nada, bo, cy\n35\nX!\nY!\nZ!\n3\nhi sam\n01234\n9\n2\n", hosted: true },
  // The seed VM mis-prints text + number without str() (known bug), so native only.
  // Text parameters: every call passes text, recursion included.
  { name: 'text-params', src: "to show with s\n  say s\n  say s + \"!\"\nend\nto shout with s n\n  if n <= 0\n    return s\n  end\n  return shout(upper(s) + \"!\", n - 1)\nend\nto echo with s\n  if length(s) > 3\n    return s\n  end\n  return echo(s + s)\nend\nset _ to show(\"x\")\nsay shout(\"hi\", 2)\nsay echo(\"ab\")\nset greeting to \"hey\"\nset _ to show(greeting)\nsay length(echo(\"q\"))\n", out: "x\nx!\nHI!!\nabab\nhey\nhey!\n4\n", hosted: true },
  // Main-program text, text lists and floats read inside a function.
  { name: 'text-globals', src: "set name to \"Ada\"\nset parts to split(\"a,b,c\", \",\")\nset rate to 2.5\nto greet\n  say name\n  say \"hi \" + name\n  say parts[1]\n  say rate * 2.0\n  if name is \"Ada\"\n    say \"same\"\n  end\n  return name\nend\nsay greet()\nsay length(greet())\n", out: "Ada\nhi Ada\nb\n5\nsame\nAda\nAda\nhi Ada\nb\n5\nsame\n3\n", hosted: true },
  { name: 'text-plus-number', src: 'set n to 7\nset s to "abc" + n\nsay s\nsay "x" + 1 + 2\nsay 1 + 2 + "x"', out: 'abc7\nx12\n3x\n' },
  {
    name: 'heap-many-allocations',
    // 20000 short texts built and checked in a loop: nothing overlaps.
    src: 'set ok to 1\nset i to 0\nwhile i < 20000\n  set t to "n" + str(i)\n  if t is not "n" + str(i)\n    set ok to 0\n  end\n  set i to i + 1\nend\nsay ok\nsay t',
    out: '1\nn19999\n',
    hosted: true,
  },
  {
    name: 'heap-in-tasks',
    // Four preempted tasks allocate at the same time; the bump is atomic.
    src: IRQ + TASKS + 'to on_interrupt with id\n  return 0\nend\nto build with k\n  set s to ""\n  set i to 0\n  while i < 300\n    set s to s + chr(97 + k)\n    set i to i + 1\n  end\n  return length(s) * 10 + k\nend\n' +
      'set _ to tasks_preempt(timer_freq() / 20000)\nset ids to [task_spawn(ref build, 0), task_spawn(ref build, 1), task_spawn(ref build, 2), task_spawn(ref build, 3)]\n' +
      'set total to 0\nfor each id in ids\n  set total to total + task_join(id)\nend\nset _ to tasks_preempt(0)\nsay total',
    out: '12006\n',
    hosted: true,
  },
  { name: 'index-out-of-range', src: 'set xs to [1, 2, 3]\nsay xs[2]\nsay xs[3]\nsay "never"', out: '3\nsdev: index 3 is out of range\n', exit: 74 },
  { name: 'negative-index', src: 'set xs to [1, 2, 3]\nset xs[0 - 1] to 5', out: 'sdev: index -1 is out of range\n', exit: 74 },
  { name: 'out-of-memory', src: 'set xs to mklist(100000000)\nsay "never"', out: 'sdev: out of memory\n', exit: 75 },
  // Floats: IEEE-754 doubles kept as bits; every runtime prints them as JavaScript does.
  { name: 'floats', src: "set a to 1.5\nset b to 2.0\nsay a + b\nsay a * b\nsay b / a\nsay a - b\nsay 0.1 + 0.2\nsay 0.0 - a\nsay 2.5 < 3.0\nsay 3.0 > 2.5\nsay a is 1.5\nsay a is 2.5\nsay fsqrt(2.0)\nsay fabs(0.0 - 4.25)\nsay fneg(a)\nsay ffloor(2.7)\nsay fceil(2.1)\nsay fround(2.5)\nsay fround(3.5)\nsay fround(0.0 - 2.5)\nsay f2i(3.99)\nsay f2i(0.0 - 3.99)\nsay i2f(7) / 2.0\nsay 1.0 / 0.0\nsay 0.0 - 1.0 / 0.0\nsay num(\"  -2.25xyz\")\nsay num(\"3.7\") * 2.0\nsay \"x = \" + str(f2i(2.0 * 21.0))\nsay 1.0 / 3.0\nsay 100.0 * 1000000.0 * 1000000.0\n", out: "3.5\n3\n1.3333333333333333\n-0.5\n0.30000000000000004\n-1.5\n1\n1\n1\n0\n1.4142135623730951\n4.25\n-1.5\n2\n3\n2\n4\n-2\n3\n-3\n3.5\nInfinity\n-Infinity\n-2.25\n7.4\nx = 42\n0.3333333333333333\n100000000000000\n", hosted: true },
  { name: 'floats-more', src: "set a to 1.5\nsay a <= 1.5\nsay a >= 2.0\nsay a is not 1.5\nset nan to 0.0 / 0.0\nsay nan is nan\nsay nan is not nan\nsay nan < 1.0\nsay nan >= 1.0\nsay \"pi ~ \" + str(3.14159)\nset xs to [0.5, 1.25, 2.0]\nset t to 0.0\nfor each x in xs\n  set t to t + x\nend\nsay t\nsay xs[1]\nsay fsin(1.0)\nsay fcos(1.0)\nsay ftan(0.5)\nsay fexp(1.0)\nsay flog(10.0)\nsay fpow(2.0, 0.5)\nsay fpow(2.0, 10.0)\nsay fsin(1000000000.0)\nsay fbyte(1.0, 7)\nsay 100000000000.0 * 1000000000000.0\n", out: "1\n0\n0\n0\n1\n0\n0\npi ~ 3.14159\n3.75\n1.25\n0.8414709848078965\n0.5403023058681398\n0.5463024898437905\n2.718281828459045\n2.302585092994046\n1.4142135623730951\n1024\n0.5458434494486996\n63\n1e+23\n", hosted: true },
  { name: 'float-functions', src: "to half with x\n  return x / 2.0\nend\nto area with r\n  set p to 3.141592653589793\n  return p * r * r\nend\nsay half(5.0)\nsay area(2.0)\nset s to 0.0\nset i to 0\nwhile i < 10\n  set s to s + 0.1\n  set i to i + 1\nend\nsay s\n", out: "2.5\n12.566370614359172\n0.9999999999999999\n", hosted: true },
  // Tasks preempted mid-float-loop: the trap frame keeps every FP register.
  { name: 'floats-in-tasks', src: IRQ + TASKS + "to accumulate with step\n  set s to 0.0\n  set i to 0\n  while i < 20000\n    set s to s + i2f(step) * 0.125\n    set i to i + 1\n  end\n  return f2i(s)\nend\nset _ to tasks_preempt(timer_freq() / 20000)\nset a to task_spawn(ref accumulate, 1)\nset b to task_spawn(ref accumulate, 3)\nset m to 0.0\nset i to 0\nwhile i < 20000\n  set m to m + 0.5\n  set i to i + 1\nend\nsay task_join(a)\nsay task_join(b)\nsay f2i(m)\nset _ to tasks_preempt(0)\n", out: '2500\n7500\n10000\n' },
);

const ERRORS = [
  { name: 'float-mixed', src: 'set x to 1.5\nsay x + 1', match: /`\+` between a float and an integer \(line 2\): turn the integer into a float with i2f\(\)/ },
  { name: 'float-mixed-compare', src: 'say 2.5 < 3', match: /`<` between a float and an integer/ },
  { name: 'float-arg', src: 'say fsqrt(2)', match: /fsqrt\(\) takes a float/ },
  { name: 'float-mod', src: 'say 2.5 % 1.0', match: /operator % on floats is not supported/ },
  { name: 'no-tomes', src: 'set t to {}', match: /tomes is not supported/ },
  { name: 'say-list', src: 'set xs to [1, 2]\nsay xs', match: /say of a list/ },
  { name: 'index-text', src: 'set s to "ab"\nsay s[0]', match: /indexing text/ },
  { name: 'unknown-name', src: 'say nobody + 1', match: /unknown name nobody/ },
  { name: 'asm-literal', src: 'set c to "nop"\nset _ to asm(c)', match: /asm\(\) needs a text literal/ },
  { name: 'unknown-fn', src: 'say mystery(1)', match: /calling mystery\(\)/ },
  { name: 'handler-arity', src: 'to on_interrupt\n  return 0\nend', match: /on_interrupt must take exactly one parameter/ },
  { name: 'spawn-arity', src: 'to two with a b\n  return a\nend\nset t to task_spawn(ref two, 1)', match: /task_spawn runs two with one argument/ },
  { name: 'no-closures', src: 'set f to make with x\n  return x\nend', match: /closures/ },
  { name: 'atomic-arity', src: 'say atomic_cas(1, 2)', match: /atomic_cas takes 3 argument/ },
];

// ARM system registers and exception levels exist only on ARM64.
for (const c of CASES) {
  if (c.name === 'mmu-on' || c.machine) c.only ??= 'aarch64';
}
const RISCV_OVERRIDES = {
  'uart-driver': {
    // QEMU virt's 16550: LSR (offset 5) bit 5 says the transmitter has room.
    src: HW + 'set uart to 0x1000_0000\nto send with c\n  while peek8(uart + 5) % 64 < 32\n    set _ to 0\n  end\n' +
      '  set _ to poke8(uart, c)\n  return 0\nend\nset _ to send(79)\nset _ to send(75)\nset _ to send(10)',
  },
  'inline-asm': { src: HW + 'set _ to asm("nop; nop")\nset _ to asm("fence.i")\nsay 1' },
  // An illegal instruction traps to the runtime's machine-mode handler.
  'cpu-exception': { src: HW + 'say 1\nset _ to asm("unimp")\nsay 2' },
};
for (const c of CASES) if (RISCV_OVERRIDES[c.name]) c.riscv64 = RISCV_OVERRIDES[c.name];
CASES.push(
  {
    name: 'rv-timer',
    only: 'riscv64',
    // rdtime counts at the linker script's __timer_freq (10 MHz on QEMU virt).
    src: HW + 'say timer_freq()\nset t to timer_now()\nset i to 0\nwhile i < 100000\n  set i to i + 1\nend\nsay timer_now() > t',
    out: '10000000\n1\n',
  },
  {
    name: 'rv-csr',
    only: 'riscv64',
    // Machine mode: mhartid is 0 and mtvec points at the runtime's trap handler.
    src: HW + 'set _ to asm("csrr t0, mhartid; li t1, 0x84000000; sd t0, 0(t1); csrr t0, mtvec; sd t0, 8(t1)")\n' +
      'say peek64(0x8400_0000)\nsay peek64(0x8400_0008) > 0x8000_0000',
    out: '0\n1\n',
  },
  {
    name: 'rv-plic-uart',
    only: 'riscv64',
    // A device interrupt through the PLIC: the 16550 raises "transmitter
    // empty" (source 10, id 42) as soon as IER asks for it; the handler turns
    // it off again at the UART.
    src: HW + IRQ + 'set uart to 0x1000_0000\nto on_interrupt with id\n  say "irq " + str(id)\n  set _ to poke8(uart + 1, 0)\n  return 0\nend\n' +
      'set _ to irq_enable(42)\nset _ to poke8(uart + 1, 2)\nset _ to wait_for_interrupt()\nsay "woke"\nset _ to interrupts_on()\nsay "done"',
    out: 'woke\nirq 42\ndone\n',
  },
  {
    name: 'rv-unhandled-device',
    only: 'riscv64',
    // Without on_interrupt a device interrupt is switched off at the PLIC.
    src: HW + IRQ + 'set _ to irq_enable(42)\nset _ to interrupts_on()\nset _ to poke8(0x1000_0001, 2)\nset i to 0\nwhile i < 1000\n  set i to i + 1\nend\nsay "still running"',
    out: 'still running\n',
  },
  { name: 'div-by-zero', src: 'set z to 0\nsay 17 / z\nsay 17 % z\nsay (0 - 17) / z', out: '0\n17\n0\n' },
);

// C functions through the FFI. Each case's `c` source is compiled with the
// target's C compiler and linked in; the hosted run uses ffi.sdev's c_mock
// stand-ins and must print the same.
const FFI = 'use "lang/stdlib/v2/ffi.sdev"\n';
const FFI_C = "#include \"sdev.h\"\nlong add3(long a, long b, long c) { return a + b + c; }\nlong apply(long (*f)(long), long x) { return f(x) * 2; }\nvoid shout(char *s) { for (; *s; s++) if (*s >= 'a' && *s <= 'z') *s -= 32; }\nconst char *greeting(void) { return \"hello from C\"; }\nextern long twice(long);\nlong call_twice(long x) { return twice(x) + 1; }\n";
CASES.push(
  { name: 'ffi-calls', src: FFI + "use \"lang/stdlib/v2/ffi.sdev\"\nto twice with n\n  return n * 2\nend\nto square with n\n  return n * n\nend\nto fake_add3 with a b c\n  return a + b + c\nend\nto fake_apply with f x\n  return call f(x) * 2\nend\nto fake_shout with p\n  set i to 0\n  while peek8(p + i) is not 0\n    set b to peek8(p + i)\n    if b >= 97 and b <= 122\n      set _ to poke8(p + i, b - 32)\n    end\n    set i to i + 1\n  end\n  return 0\nend\nto fake_greeting\n  return c_string(\"hello from C\")\nend\nto fake_call_twice with x\n  return twice(x) + 1\nend\nset _ to c_mock(\"add3\", ref fake_add3)\nset _ to c_mock(\"apply\", ref fake_apply)\nset _ to c_mock(\"shout\", ref fake_shout)\nset _ to c_mock(\"greeting\", ref fake_greeting)\nset _ to c_mock(\"call_twice\", ref fake_call_twice)\nsay c_call(c_fn(\"add3\"), [1, 2, 3])\nsay c_call(c_fn(\"apply\"), [c_export(ref square), 7])\nset _ to c_export(ref twice)\nsay c_call(c_fn(\"call_twice\"), [20])\nset p to c_string(\"make me loud\")\nset _ to c_call(c_fn(\"shout\"), [p])\nsay c_text(p)\nsay c_text(c_call(c_fn(\"greeting\"), []))\n", c: FFI_C, out: '6\n98\n41\nMAKE ME LOUD\nhello from C\n', hosted: true },
  {
    name: 'ffi-runtime-services',
    // C uses the runtime: the heap, the serial port, memset/memmove/memcmp.
    src: FFI + 'say c_text(c_call(c_fn("fill"), [5]))\nsay c_call(c_fn("mem_check"), [])\nsay c_call(c_fn("eight"), [1, 2, 3, 4, 5, 6, 7, 8])',
    c: '#include "sdev.h"\n' +
      'char *fill(long n) { char *b = sdev_alloc(n + 1); memset(b, 120, n); sdev_putc(91); sdev_print_int(n); sdev_putc(93); sdev_putc(10); return b; }\n' +
      'long mem_check(void) { char b[8] = "abcdef"; memmove(b + 1, b, 5); return memcmp(b, "aabcde", 6) == 0 && memcmp("a", "b", 1) < 0; }\n' +
      'long eight(long a, long b, long c, long d, long e, long f, long g, long h) { return a + 2*b + 3*c + 4*d + 5*e + 6*f + 7*g + 8*h; }\n',
    out: '[5]\nxxxxx\n1\n204\n',
  },
  {
    name: 'ffi-callback-from-c',
    // C calls an exported SDEV function that itself calls C, and keeps its
    // own callee-saved registers across it.
    src: FFI + 'to visit with x\n  return c_call(c_fn("leaf"), [x]) + 1\nend\nset v to c_export(ref visit)\nsay c_call(c_fn("walk"), [v, 10])',
    c: 'long leaf(long x) { return x * 3; }\n' +
      'long walk(long (*f)(long), long n) { long acc = 0; for (long i = 0; i < n; i++) acc += f(i) ^ i; return acc; }\n',
    out: '126\n',
  },
  {
    name: 'ffi-fp-in-tasks',
    only: 'aarch64',
    // Two preempted tasks run floating-point C at the same time: the task
    // switch saves the FP/SIMD registers, so each gets its single-run answer.
    src: FFI + IRQ + TASKS + 'to on_interrupt with id\n  return 0\nend\nto work with seed\n  return c_call(c_fn("fp_work"), [seed])\nend\n' +
      'set a1 to work(1)\nset b1 to work(1000)\nset _ to tasks_preempt(timer_freq() / 20000)\n' +
      'set a to task_spawn(ref work, 1)\nset b to task_spawn(ref work, 1000)\nset ra to task_join(a)\nset rb to task_join(b)\nset _ to tasks_preempt(0)\n' +
      'say ra is a1\nsay rb is b1\nsay a1 is not b1',
    c: 'long fp_work(long seed) { double a = seed, b = 1.0 / (seed + 1); for (int i = 0; i < 300000; i++) { a = a * 1.0000001 + b; b = b * 0.9999999 + 0.25; } return (long)(a * 1000 + b); }\n',
    out: '1\n1\n1\n',
  },
  { name: 'ffi-missing-symbol', src: FFI + 'say c_call(c_fn("nothere"), [1])', linkError: /no C function nothere/ },
);
ERRORS.push(
  { name: 'ffi-args-literal', src: 'set xs to [1]\nsay c_call(c_fn("f"), xs)', match: /c_call\(\) needs its arguments as a list literal/ },
  { name: 'ffi-too-many', src: 'say c_call(c_fn("f"), [1, 2, 3, 4, 5, 6, 7, 8, 9])', match: /at most 8 arguments/ },
  { name: 'ffi-fn-literal', src: 'set n to "f"\nsay c_fn(n)', match: /c_fn\(\) needs the C function's name as a text literal/ },
  { name: 'ffi-text-arg', src: 'say c_call(c_fn("puts"), ["hi"])', match: /pass text to C as c_string/ },
  { name: 'ffi-export-ref', src: 'say c_export(5)', match: /c_export\(\) needs a function of this program/ },
  { name: 'ffi-export-clash', src: 'to sdev_x with a\n  return a\nend\nsay c_export(ref sdev_x)', match: /clash with the runtime/ },
);

// Shapes: sized memory layouts (src/lang-bridge/shapes.mjs) over real memory.
const SHAPES = `shape Point
  x i32
  y i32
end
shape Dev
  ctrl    u8
  status  u16
  pos     Point
  data    [4] u32
  temp    i8 at 0x20
  pts     [3] Point
  wide    u64
end
`;
CASES.push(
  {
    name: 'shape-uart',
    // The PL011 as a shape: DR at 0, FR at 0x18 (bit 5: transmit FIFO full).
    src: 'shape Pl011\n  dr u32\n  fr u32 at 0x18\nend\nset uart to Pl011 at 0x0900_0000\nto send with c\n  while uart.fr % 64 >= 32\n    set _ to 0\n  end\n' +
      '  set uart.dr to c\n  return 0\nend\nset _ to send(79)\nset _ to send(75)\nset _ to send(10)\nsay size_of(Pl011)',
    out: 'OK\n28\n',
  },
  {
    name: 'shape-layout',
    src: SHAPES + 'set d to Dev at 0x4100_0000\nset d.ctrl to 7\nset d.status to 0xbeef\nset d.pos.x to 0 - 5\nset d.pos.y to 9\nset i to 0\nwhile i < 4\n  set d.data[i] to i * 100\n  set i to i + 1\nend\n' +
      'set d.temp to 200\nset d.wide to 77\nsay size_of(Point)\nsay size_of(Dev)\nsay d.ctrl\nsay d.status\nsay d.pos.x + d.pos.y\nsay d.data[3] + d.data[1]\nsay d.temp\nsay d.wide\nsay d.pts - d\nsay peek16(0x4100_0002)\n',
    out: '8\n72\n7\n48879\n4\n400\n-56\n77\n36\n48879\n',
    hosted: true,
  },
  {
    name: 'shape-views-in-functions',
    src: SHAPES + 'set dev to Dev at 0x4100_0100\nto total with p\n  set p to Dev at p\n  set t to 0\n  set i to 0\n  while i < 4\n    set t to t + p.data[i]\n    set i to i + 1\n  end\n  return t\nend\n' +
      'to sum_points with q\n  set q to Dev at q\n  set s to 0\n  set k to 0\n  while k < 3\n    set pt to Point at q.pts[k]\n    set s to s + pt.x * pt.y\n    set k to k + 1\n  end\n  return s\nend\n' +
      'set j to 0\nwhile j < 4\n  set dev.data[j] to j + 1\n  set j to j + 1\nend\nset k to 0\nwhile k < 3\n  set dev.pts[k].x to k + 1\n  set dev.pts[k].y to 0 - 2\n  set k to k + 1\nend\nsay total(dev)\nsay sum_points(dev)\n',
    out: '10\n-12\n',
    hosted: true,
  },
);
ERRORS.push(
  { name: 'shape-unknown-field', src: SHAPES + 'set d to Dev at 0\nsay d.nope', match: /shape Dev has no field nope/ },
  { name: 'shape-not-a-view', src: SHAPES + 'to f with d\n  return d.ctrl\nend\nsay f(0)', match: /d is not a shape view here/ },
  { name: 'sysreg-name-literal', src: 'set r to "daif"\nsay sysreg_read(r)', match: /sysreg_read\(\) needs the register's name as a text literal/ },
  { name: 'link-addr-name-literal', src: 'say link_addr(3)', match: /link_addr\(\) needs the symbol's name as a text literal/ },
  { name: 'shape-bad-type', src: 'shape A\n  x f32\nend', match: /x needs a type/ },
);
// Code generation corners: variables kept in registers, computed indexes,
// operands in every position, conditions compiled to branches.
CASES.push(
  {
    name: 'codegen-registers',
    src: 'to shift_up with xs n\n  set j to n - 1\n  while j >= 0 and xs[j] > 5\n    set xs[j + 1] to xs[j]\n    set j to j - 1\n  end\n  return j\nend\n' +
      'to pick with xs i\n  return xs[i + 1] + xs[i - 1] * 10 + xs[length(xs) - 1 - i] * 100\nend\n' +
      'set xs to [1, 9, 8, 7, 0]\nsay shift_up(xs, 4)\nsay join([str(xs[0]), str(xs[1]), str(xs[2]), str(xs[3]), str(xs[4])], ",")\n' +
      'say pick(xs, 2)\nset a to 7\nset b to 3\nset t to 0\nset k to 0\nwhile k < 20\n  set t to t + a % b - b / a + (a - k) * (k - b)\n' +
      '  if not (k < 5 or k > 15) and k % 2 is 1\n    set t to t + 1000\n  end\n  set k to k + 1\nend\nsay t\nsay min(a, b) * 10 + max(b - 10, 0 - 20)\n' +
      'say 0 - 4611686018427387904 - 4611686018427387904 < 0\nsay 5 - 0 - 70000 > 0 - 70000\nsay 4096 + 4095 - 4096 is 4095\nsay 5 > 0 - 7\nsay a - 10 <= 0 - 3\n',
    out: '0\n1,9,9,8,7\n998\n5030\n23\n1\n1\n1\n1\n1\n',
    hosted: false,
  },
);

// Arenas and pools (lang/stdlib/v2/alloc.sdev): plain SDEV over peek/poke and ram_take.
CASES.push(
  // An arena and a pool in use together, many times over (scripts/bench-native/alloc.sdev).
  { name: 'alloc-churn', src: readFileSync(join(ROOT, 'scripts/bench-native/alloc.sdev'), 'utf8'), out: '236010\n0\n', hosted: true },
  { name: 'alloc-arena-pool', src: "use \"lang/stdlib/v2/alloc.sdev\"\nshape Node\n  value i64\n  next  u64\nend\nset ar to arena_new(256)\nset x to arena_alloc(ar, 10)\nset y to arena_alloc(ar, 3)\nsay y - x\nsay arena_used(ar)\nset m to arena_mark(ar)\nset z to arena_alloc_aligned(ar, 8, 64)\nsay z % 64\nsay arena_alloc(ar, 1000)\nsay arena_rewind(ar, m)\nsay arena_used(ar)\nset _ to arena_reset(ar)\nsay arena_left(ar)\n\nset nodes to pool_new(size_of(Node), 4)\nsay pool_block_size(nodes)\nset head to 0\nset i to 1\nwhile i <= 5\n  set b to pool_alloc(nodes)\n  if b is 0\n    say \"pool full\"\n  else\n    set n to Node at b\n    set n.value to i * 10\n    set n.next to head\n    set head to b\n  end\n  set i to i + 1\nend\nsay pool_used(nodes)\nset total to 0\nset p to head\nwhile p is not 0\n  set q to Node at p\n  set total to total + q.value\n  set p to q.next\nend\nsay total\nsay pool_free(nodes, head)\nsay pool_free(nodes, head)\nsay pool_free(nodes, head + 4)\nsay pool_left(nodes)\nset again to pool_alloc(nodes)\nsay again is head\nset r to Node at again\nsay r.value\n\nset buf to arena_alloc(ar, 16)\nset _ to bytes_fill(buf, 65, 6)\nset _ to bytes_copy(buf + 2, buf, 4)\nsay bytes_equal(buf, buf + 1, 5)\nset _ to poke8(buf + 1, 66)\nset _ to bytes_copy(buf + 2, buf, 4)\nsay peek8(buf + 3)\nsay bytes_equal(buf, buf + 2, 2)\n", out: "16\n24\n0\n0\n1\n24\n256\n16\npool full\n4\n100\n1\n0\n0\n1\n1\n0\n1\n66\n1\n", hosted: true },
  { name: 'alloc-at-and-ram', src: "use \"lang/stdlib/v2/alloc.sdev\"\nshape Pair\n  a u32\n  b u32\nend\nsay arena_at(0x4100_0000, 16)\nset ar to arena_at(0x4100_0000, 64)\nsay ar is 0x4100_0000\nsay arena_left(ar)\nset p to pool_at(0x4100_1000, 200, size_of(Pair))\nsay pool_left(p)\nset q to pool_at(0x4100_2000, 50, 8)\nsay q\nset seen to 0\nset k to pool_alloc(p)\nwhile k is not 0\n  set v to Pair at k\n  set v.a to 3\n  set v.b to 4\n  set seen to seen + v.a * v.b\n  set k to pool_alloc(p)\nend\nsay seen\nset big to ram_take(100000)\nset _ to poke64(big + 99992, 7)\nsay peek64(big + 99992) + peek8(big + 50)\nset r1 to ram_take(5)\nset r2 to ram_take(8)\nsay r2 - r1\n", out: "0\n1\n40\n16\n0\n192\n7\n8\n", hosted: true },
);
// Phase 4 intrinsics: the runtime's own SDEV half is written with these.
CASES.push(
  {
    name: 'interrupts-off',
    // interrupts_off holds a software interrupt back until interrupts_on.
    src: IRQ + 'to on_interrupt with id\n  say "irq " + str(id)\n  return 0\nend\n' +
      'set _ to interrupts_on()\nset _ to irq_trigger(2)\nsay "on"\nset _ to interrupts_off()\nset _ to irq_trigger(3)\nsay "held"\n' +
      'set _ to interrupts_on()\nsay "end"',
    out: 'irq 2\non\nheld\nirq 3\nend\n',
    hosted: true,
  },
  {
    name: 'pool-owns',
    // pool_owns: a block this pool handed out and that is not free.
    src: 'use "lang/stdlib/v2/alloc.sdev"\nset p to pool_new(16, 4)\nset a to pool_alloc(p)\nsay pool_owns(p, a)\nsay pool_owns(p, a + 1)\n' +
      'say pool_owns(p, ram_take(16))\nsay pool_free(p, a)\nsay pool_owns(p, a)\nsay pool_block_size(p)\n',
    out: '1\n0\n0\n1\n0\n16\n',
    hosted: true,
  },
  {
    name: 'bit-ops',
    src: HW + 'say bit_and(0xff0, 0x0ff)\nsay bit_or(0xf00f, 0x0f0f)\nsay bit_xor(0xf0f, 0xfff)\nsay bit_not(5)\nsay bit_shr(0x12340, 4)\n' +
      'say bit_and(0 - 13, 0 - 1)\nsay bit_shl(1, 0)\nsay bit_and(0 - 1, 0 - 8)\nsay bit_shl(3, 4)\nsay bit_shr(0x1234, 4)\n' +
      'say bit_or(0 - 16, 0)\nsay bit_xor(0x1ffff, 0x10000)\nsay bit_shr(0xfffff, 0)\nsay bit_and(100 + 7, 0 - 8) - 12\nsay bit_xor(7, 7)\nsay bit_and(bit_shl(1, 20), bit_shl(3, 19)) > 0\n',
    out: '240\n65295\n240\n-6\n4660\n-13\n1\n-8\n48\n291\n-16\n65535\n1048575\n92\n0\n1\n',
    hosted: true,
  },
  {
    // Small functions inlined (a reassigned parameter, a returned local, `_`,
    // a global read), loops tested at the bottom (continue, break) and
    // peek/poke at base + offset with the zero register.
    name: 'codegen-inline-loops',
    src: HW + "set scale to 3\nto twice with a\n  set a to a * 2\n  return a\nend\nto scaled with v\n  set r to v * scale\n  return r\nend\nto store_pair with p x y\n  set _ to poke32(p + 4, y)\n  set _ to poke32(p, x)\n  return x + y\nend\nto wrap with n\n  set n to twice(n) + 1\n  return n\nend\nset buf to ram_take(64)\nset total to 0\nset i to 0\nwhile i < 10\n  set i to i + 1\n  if i % 3 is 0\n    continue\n  end\n  set t to twice(i)\n  set total to total + t + scaled(i)\n  set _ to store_pair(buf + 8, i, total)\nend\nsay total\nsay peek32(buf + 8) + peek32(buf + 12)\nsay wrap(20)\nset k to 0\nset seen to 0\nwhile k < 5\n  set k to k + 1\n  set seen to seen + scaled(k)\n  if seen > 20\n    break\n  end\nend\nsay seen\nsay k\nset _ to poke16(buf + 2, 0)\nset _ to poke64(buf + 16, 0 - 1)\nsay peek8(buf + 16)\nsay peek16(buf + 2)\n",
    out: '185\n195\n41\n30\n4\n255\n0\n',
    hosted: true,
  },
  { name: 'sysreg-read', only: 'aarch64', src: 'say sysreg_read("cntfrq_el0")\nset _ to sysreg_write("tpidr_el1", 1234)\nsay sysreg_read("tpidr_el1")\n', out: '62500000\n1234\n' },
  { name: 'csr-read', only: 'riscv64', src: 'say sysreg_read("mhartid")\nset _ to sysreg_write("mscratch", 4321)\nsay sysreg_read("mscratch")\n', out: '0\n4321\n' },
  { name: 'link-addr', src: 'say link_addr("__uart_base") is 0x0900_0000\nsay link_addr("SDEV_MAX_TASKS")\n', out: '1\n8\n', riscv64: { src: 'say link_addr("__uart_base") is 0x1000_0000\nsay link_addr("SDEV_MAX_TASKS")\n' } },
);
CASES.find((c) => c.name === 'shape-uart').riscv64 = {
  // The 16550 as a shape: THR at 0, LSR at 5 (bit 5: transmitter has room).
  src: 'shape Ns16550\n  thr u8\n  lsr u8 at 5\nend\nset uart to Ns16550 at 0x1000_0000\nto send with c\n  while uart.lsr % 64 < 32\n    set _ to 0\n  end\n' +
    '  set uart.thr to c\n  return 0\nend\nset _ to send(79)\nset _ to send(75)\nset _ to send(10)\nsay size_of(Ns16550)',
  out: 'OK\n6\n',
};

// Classic (v1) programs: `sdev native` translates them to v2
// (src/lang/tools/classic-to-v2.ts, lang/legacy/v1_frontend.sdev) and boots
// that; the classic runtime itself must print the same text.
const CLASSIC_TICKS = `forge ticks be ram_take(8)

conjure on_interrupt(id) ::
  ponder id == timer_irq() ::
    forge n be peek32(ticks) + 1
    poke32(ticks, n)
    speak("tick " + str(n))
    ponder n < 3 ::
      timer_start(timer_freq() / 100)
    ;; otherwise ::
      timer_stop()
    ;;
  ;; otherwise ::
    speak("irq " + str(id))
  ;;
  yield 0
;;

poke32(ticks, 0)
irq_enable(timer_irq())
irq_enable(5)
interrupts_on()
irq_trigger(5)
forge t0 be timer_now()
timer_start(timer_freq() / 100)
cycle peek32(ticks) < 3 ::
  wait_for_interrupt()
;;
ponder timer_now() - t0 >= timer_freq() / 100 * 3 :: speak("waited") ;;
speak("done")
`;
CASES.push(
  {
    name: 'classic-memory',
    classic: true,
    src: `shape Point ::
  x i32
  y i32
;;
shape Packet ::
  tag   u8
  temp  i16   // signed
  where Point
  data  [4] u8
;;
forge pk be Packet at ram_take(size_of(Packet))
pk.tag be 7
pk.temp be -5
pk.where.x be -100
pk.where.y be 42
forge i be 0
cycle i < 4 ::
  pk.data[i] be i * 10 + 1
  i be i + 1
;;
speak(size_of(Packet))
speak(pk.tag)
speak(pk.temp)
speak(pk.where.x + pk.where.y)
conjure total(p) ::
  p be Packet at p
  forge s be 0
  forge k be 0
  cycle k < 4 ::
    s be s + p.data[k]
    k be k + 1
  ;;
  yield s
;;
speak(total(pk))
speak(bit_and(12, 10))
speak(bit_xor(bit_shl(1, 8), 255))
speak(bit_shr(200, 3))
forge w be ram_take(16)
atomic_store(w, 5)
speak(atomic_add(w, 3))
speak(atomic_cas(w, 8, 1))
speak(lock_try(w + 8))
speak(lock_try(w + 8))
forge ar be arena_new(64)
forge x be arena_alloc(ar, 10)
forge y be arena_alloc(ar, 3)
speak(y - x)
speak(arena_used(ar))
forge pl be pool_new(12, 2)
forge b1 be pool_alloc(pl)
forge b2 be pool_alloc(pl)
speak(pool_alloc(pl))
speak(pool_free(pl, b1))
speak(pool_left(pl))
forge src be ram_take(8)
bytes_fill(src, 9, 4)
speak(peek32(src))
ponder pk.tag > 6 :: speak("big tag") ;; otherwise :: speak("small tag") ;;
speak(f2i(fsqrt(i2f(81))))
speak(fsqrt(2.0))
`,
    out: '16\n7\n-5\n-58\n64\n8\n511\n25\n8\n1\n1\n0\n16\n24\n0\n1\n1\n151587081\nbig tag\n9\n1.4142135623730951\n',
  },
  {
    name: 'classic-tasks',
    classic: true,
    src: `conjure sum_to(n) ::
  forge total be 0
  forge i be 1
  cycle i <= n ::
    total be total + i
    ponder i % 10 == 0 :: task_yield() ;;
    i be i + 1
  ;;
  yield total * 10 + task_id()
;;
forge a be task_spawn(sum_to, 100)
forge b be task_spawn(sum_to, 50)
speak(a)
speak(b)
speak(task_join(b))
speak(task_join(a))
speak(task_done(a))
forge f be sum_to
speak(f(4))
`,
    out: '1\n2\n12752\n50501\n1\n100\n',
  },
  { name: 'classic-timer', classic: true, src: CLASSIC_TICKS, out: 'irq 5\ntick 1\ntick 2\ntick 3\nwaited\ndone\n' },
);

// The virtual clock counts instructions (one per nanosecond) instead of
// following the host's wall clock, and idle time is skipped. Timer interrupts,
// and so preemption, then land at the same instruction in every run, so cases
// such as atomics-race print the same thing however busy the machine is
// (npm run bench:native boots the same way).
const ICOUNT = ['-icount', 'shift=0,sleep=off'];
const ARCHES = {
  aarch64: {
    generate: generateAsmAarch64,
    link: linkAarch64,
    qemu: 'qemu-system-aarch64',
    args: (c, elf) => ['-M', c.machine || 'virt', '-cpu', 'cortex-a53', '-nographic', '-semihosting', '-monitor', 'none', ...ICOUNT, '-kernel', elf],
    hosted: true,
  },
  riscv64: {
    generate: generateAsmRiscv64,
    link: linkRiscv64,
    qemu: 'qemu-system-riscv64',
    args: (c, elf) => ['-M', c.machine || 'virt', '-bios', 'none', '-nographic', '-monitor', 'none', ...ICOUNT, '-kernel', elf],
    hosted: false,
    // RAM starts at 0x8000_0000 instead of 0x4000_0000.
    fix: (src) => src.replace(/0x4([14])([0-9a-f]{2})_/g, '0x8$1$2_'),
  },
};
const archArg = process.argv.indexOf('--arch');
const ARCH_NAME = archArg >= 0 ? process.argv[archArg + 1] : 'aarch64';
const T = ARCHES[ARCH_NAME];
if (!T) {
  console.error(`unknown --arch ${ARCH_NAME} (aarch64 or riscv64)`);
  process.exit(2);
}
// --only NAME runs just that case (and its hosted checks), e.g. to stress it.
const onlyArg = process.argv.indexOf('--only');
const ONLY = onlyArg >= 0 ? process.argv[onlyArg + 1] : null;
const forArch = (c) => (!c.only || c.only === ARCH_NAME) && (!ONLY || c.name === ONLY);
const caseFor = (c) => {
  const o = { ...c, ...(c[ARCH_NAME] || {}) };
  if (T.fix) o.src = T.fix(o.src);
  return o;
};

const allowSkip = process.argv.includes('--allow-skip');
const qemuOk = spawnSync(T.qemu, ['--version'], { stdio: 'ignore' }).status === 0;
const tc = findToolchain({ arch: ARCH_NAME });
const missing = [!tc && `a ${ARCH_NAME} toolchain (llvm-mc + ld.lld, or ${ARCH_NAME} binutils)`, !qemuOk && T.qemu].filter(Boolean);

let pass = 0;
let fail = 0;
const ok = (name) => { pass++; console.log(`ok   ${name}`); };
const bad = (name, why) => { fail++; console.log(`FAIL ${name}\n${why}`); };

for (const c of ERRORS.filter(forArch)) {
  try {
    T.generate(c.src);
    bad(`error:${c.name}`, '  compiled, but should have been rejected');
  } catch (e) {
    if (c.match.test(e.message)) ok(`error:${c.name}`);
    else bad(`error:${c.name}`, `  wrong message: ${e.message}`);
  }
}

if (missing.length) {
  console.log(`\nnative ${ARCH_NAME}: cannot boot programs — missing ${missing.join(' and ')}.`);
  console.log(`${ARCH_NAME}: ${pass} passed, ${fail} failed, ${CASES.filter(forArch).length} not run`);
  process.exit(fail || !allowSkip ? 1 : 0);
}

// Classic cases: translate to v2 (and run on the classic runtime) in one go.
const running = CASES.filter(forArch).map(caseFor);
const classicCases = running.filter((c) => c.classic);
if (classicCases.length) {
  const h = spawnSync(process.execPath, [join(ROOT, 'scripts/run-ts.mjs'), join(ROOT, 'scripts/classic-native-helper.ts')], {
    input: JSON.stringify(classicCases.map((c) => c.src)), encoding: 'utf8', cwd: ROOT, timeout: 120000, maxBuffer: 64 << 20,
  });
  if (h.status !== 0) { console.error(h.stderr); process.exit(1); }
  JSON.parse(h.stdout).forEach((r, i) => {
    const c = classicCases[i];
    if (r.out === c.out) ok(`${c.name} (classic runtime)`);
    else bad(`${c.name} (classic runtime)`, `  classic printed ${JSON.stringify(r.out)}`);
    c.classicSrc = c.src;
    c.src = r.v2;
    c.hosted = T.hosted;
  });
}

const dir = mkdtempSync(join(tmpdir(), `sdev-${ARCH_NAME}-test-`));
try {
  for (const c of running) {
    let asm;
    try {
      asm = T.generate(c.src, { readModule: (p) => readFileSync(resolve(ROOT, p), 'utf8') });
    } catch (e) {
      bad(c.name, `  codegen: ${e.message}`);
      continue;
    }
    const elf = join(dir, `${c.name}.elf`);
    const link = [];
    if (c.c) {
      const cfile = join(dir, `${c.name}.c`);
      writeFileSync(cfile, c.c);
      link.push(cfile);
    }
    try {
      T.link(asm, elf, { link });
    } catch (e) {
      if (c.linkError && c.linkError.test(e.message)) ok(c.name);
      else bad(c.name, `  link: ${e.message}`);
      continue;
    }
    if (c.linkError) { bad(c.name, '  linked, but should have failed'); continue; }
    const r = spawnSync(T.qemu, T.args(c, elf), { encoding: 'utf8', timeout: 20000 });
    const out = (r.stdout || '').replace(/\r\n/g, '\n');
    const wantExit = c.exit ?? 0;
    if (r.error) bad(c.name, `  qemu: ${r.error.message}`);
    else if (out !== c.out || r.status !== wantExit) {
      bad(c.name, `  expected ${JSON.stringify(c.out)} (exit ${wantExit})\n  got      ${JSON.stringify(out)} (exit ${r.status})`);
    } else ok(c.name);

    if (c.hosted && T.hosted) {
      const file = join(dir, `${c.name}.sdev`);
      writeFileSync(file, '#!sdev v2\n' + c.src + '\n');
      const h = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), file], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      if (h.stdout !== c.out) bad(`${c.name} (hosted parity)`, `  seed VM printed ${JSON.stringify(h.stdout)}${h.stderr ? `\n  ${h.stderr.trim()}` : ''}`);
      else ok(`${c.name} (hosted parity)`);
    }
  }
  // These hosted checks do not depend on the target, so the aarch64 run does them.
  if (T.hosted) {
    // The hosted simulation refuses to sleep when nothing could wake it.
    const stuck = join(dir, 'stuck.sdev');
    writeFileSync(stuck, '#!sdev v2\n' + IRQ + 'to on_interrupt with id\n  return 0\nend\nset _ to wait_for_interrupt()\n');
    const h = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), stuck], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    if (/would sleep forever/.test(h.stdout + h.stderr)) ok('hosted wait_for_interrupt with nothing to wake it');
    else bad('hosted wait_for_interrupt with nothing to wake it', `  exit ${h.status}: ${(h.stdout + h.stderr).trim()}`);
    const nomock = join(dir, 'nomock.sdev');
    writeFileSync(nomock, '#!sdev v2\n' + FFI + 'say c_call(c_fn("strlen"), [c_string("x")])\n');
    const hn = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), nomock], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    if (/no C function strlen on this runtime/.test(hn.stdout + hn.stderr)) ok('hosted c_fn without a stand-in');
    else bad('hosted c_fn without a stand-in', `  exit ${hn.status}: ${(hn.stdout + hn.stderr).trim()}`);
    const held = join(dir, 'held.sdev');
    writeFileSync(held, '#!sdev v2\n' + ATOMIC + 'set _ to lock_acquire(0x100)\nset _ to lock_acquire(0x100)\n');
    const hh = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), held], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    if (/already held and nothing else can run/.test(hh.stdout + hh.stderr)) ok('hosted lock_acquire on a held lock');
    else bad('hosted lock_acquire on a held lock', `  exit ${hh.status}: ${(hh.stdout + hh.stderr).trim()}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${ARCH_NAME}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
