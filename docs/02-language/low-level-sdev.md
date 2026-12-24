# Low-level SDEV

## Memory, shapes, interrupts, tasks, atomics, allocators, C and floats — in every version of SDEV

---

SDEV can talk to hardware. You can read and write memory byte by byte, lay out a device's registers as a **shape**, handle interrupts, run tasks side by side, guard shared data with atomics and locks, manage memory with arenas and pools, call C, and do exact floating-point maths.

All of it works **the same in every version of SDEV**. Classic sdev, SDEV v2 "Prism", `sdev:ai` and your own personal dialect differ in how they are *written*, never in what they can *do*. Each example below is written in v2, classic and `sdev:ai`, and all three print the same output.

> Every example on this page is tested. `npm run test:lowlevel-docs` runs each one on every runtime its version has (the seed VM for v2; the browser and Python runtimes for classic, plus the v2 that `sdev native` makes of it; the browser runtime for `sdev:ai`) and boots the ones marked for bare metal on QEMU. The output shown is what all of them print.

## Table of Contents

1. [Where it runs](#where-it-runs)
2. [A first look](#a-first-look)
3. [Memory and bits](#memory-and-bits)
4. [Shapes: memory layouts](#shapes-memory-layouts)
5. [Interrupts and the timer](#interrupts-and-the-timer)
6. [Tasks](#tasks)
7. [Atomics and locks](#atomics-and-locks)
8. [Arenas and pools](#arenas-and-pools)
9. [Talking to C](#talking-to-c)
10. [Floats](#floats)
11. [In your own dialect](#in-your-own-dialect)
12. [When the understander reads your file](#when-the-understander-reads-your-file)
13. [Running it](#running-it)
14. [How each version writes it](#how-each-version-writes-it)
15. [Mistakes and their messages](#mistakes-and-their-messages)
16. [See also](#see-also)

---

## Where it runs

The same program runs in two kinds of place:

| Where | What memory is | How |
| --- | --- | --- |
| **Hosted** — the web IDE, `sdev run`, the VS Code extension, the Python runtime, an x86-64 binary from `sdev native` | **Simulated.** `peek`/`poke` read and write a private memory map; interrupts, the timer and tasks are simulated too. | Classic and `sdev:ai` have every low-level function built in. v2 gets them from small libraries written in SDEV (`use "lang/stdlib/v2/hw.sdev"` and friends). |
| **Bare metal** — `sdev native --target aarch64-none` or `riscv64-none` | **Real.** `peek32(addr)` is one load instruction; interrupts come from the real controller and timer; tasks are switched by the timer. | The compiler turns each function into machine instructions. Runs on QEMU's `virt` board or a real board. See the [bare-metal guide](../06-compiler-and-internals/bare-metal-guide.md). |

Hosted simulation follows the hardware's rules, so a driver tested in the IDE behaves the same on the board.

**v2 needs `use` lines; classic and `sdev:ai` do not.** In v2, each family of functions comes from a library:

| Library | Gives you |
| --- | --- |
| `lang/stdlib/v2/hw.sdev` | `ram_take`, `peek8`…`peek64`, `poke8`…`poke64`, `bit_*`, `barrier`, `asm`, `sysreg_read/write`, `link_addr` |
| `lang/stdlib/v2/irq.sdev` | `on_interrupt`, `interrupts_on/off`, `irq_enable/disable/trigger`, `wait_for_interrupt`, `timer_*` |
| `lang/stdlib/v2/tasks.sdev` | `task_spawn`, `task_yield`, `task_join`, `task_done`, `task_id`, `tasks_preempt` |
| `lang/stdlib/v2/atomic.sdev` | `atomic_*`, `lock_*` (brings `hw.sdev` with it) |
| `lang/stdlib/v2/alloc.sdev` | `arena_*`, `pool_*`, `bytes_*` (brings `hw.sdev` with it) |
| `lang/stdlib/v2/ffi.sdev` | `c_fn`, `c_call`, `c_export`, `c_mock`, `c_string`, `c_text` (brings `hw.sdev` with it) |

A v2 file with a `shape` gets `hw.sdev` automatically. The float functions (`i2f`, `fsqrt`, …) need no `use` at all.

---

## A first look

A tiny "device" with three registers, laid out as a shape, written and read back:

**SDEV v2**

```sdev v2 aarch64 riscv64
shape Counter
  hits u32
  last u16
  flags u8
end

set ctr to Counter at ram_take(size_of(Counter))
set ctr.hits to 41
set ctr.hits to ctr.hits + 1
set ctr.last to 0xBEEF
say ctr.hits
say ctr.last
say size_of(Counter)
```

**Classic**

```sdev classic aarch64 riscv64
shape Counter ::
  hits u32
  last u16
  flags u8
;;

forge ctr be Counter at ram_take(size_of(Counter))
ctr.hits be 41
ctr.hits be ctr.hits + 1
ctr.last be 0xBEEF
speak(ctr.hits)
speak(ctr.last)
speak(size_of(Counter))
```

**`sdev:ai`**

```sdev ai
!#ai
s Counter {
  hits u32
  last u16
  flags u8
}

v ctr = Counter at ram_take(size_of(Counter))
ctr.hits = 41
ctr.hits = ctr.hits + 1
ctr.last = 0xBEEF
p(ctr.hits)
p(ctr.last)
p(size_of(Counter))
```

All three print:

```text output
42
48879
8
```

`Counter at ram_take(size_of(Counter))` makes `ctr` a **view**: `ctr.hits` reads the 4 bytes at the start of that memory, `ctr.last` the 2 after them. `size_of(Counter)` is 8 because the layout is padded to its widest field, exactly as a C compiler would pad the same struct.

---

## Memory and bits

`ram_take(n)` gives you `n` zeroed bytes and returns their address. `peekN(addr)` reads an `N`-bit unsigned value at an address; `pokeN(addr, v)` writes the low `N` bits of `v`. Memory is little-endian: the lowest byte comes first.

**SDEV v2**

```sdev v2 aarch64 riscv64
use "lang/stdlib/v2/hw.sdev"

set buf to ram_take(16)
set _ to poke32(buf, 0x12345678)
say peek8(buf)
say peek16(buf + 2)
set _ to poke8(buf + 4, 300)
say peek8(buf + 4)
say bit_and(0xF0, 0x3C)
say bit_shl(1, 10)
say bit_shr(1024, 3)
```

**Classic**

```sdev classic aarch64 riscv64
forge buf be ram_take(16)
poke32(buf, 0x12345678)
speak(peek8(buf))
speak(peek16(buf + 2))
poke8(buf + 4, 300)
speak(peek8(buf + 4))
speak(bit_and(0xF0, 0x3C))
speak(bit_shl(1, 10))
speak(bit_shr(1024, 3))
```

**`sdev:ai`**

```sdev ai
!#ai
v buf = ram_take(16)
poke32(buf, 0x12345678)
p(peek8(buf))
p(peek16(buf + 2))
poke8(buf + 4, 300)
p(peek8(buf + 4))
p(bit_and(0xF0, 0x3C))
p(bit_shl(1, 10))
p(bit_shr(1024, 3))
```

All three print:

```text output
120
4660
44
48
1024
128
```

- `poke8(buf + 4, 300)` keeps only the low 8 bits, so 44 is stored.
- `bit_and`, `bit_or`, `bit_xor`, `bit_not`, `bit_shl` and `bit_shr` work on whole words.
- **How big a number can be depends on where it runs**, not on the version: every v2 runtime — the seed VM that runs v2 in the IDE and in `sdev run`, `bin/sdev-vm`, x86-64 programs and bare metal — uses 64-bit integers that wrap around, while the browser and Python runtimes (classic and `sdev:ai`) are exact up to 2^53. A program whose values, addresses and `poke64` data stay within 2^53 prints the same everywhere; `npm run test:int64` checks that the 64-bit runtimes wrap identically.
- `ram_take` memory is never freed. For memory you give back, build an [arena or pool](#arenas-and-pools) on top of it.
- On bare metal, an address is a real address: `peek32(0x0900_0018)` reads the UART's flag register on QEMU's `virt` board. Hosted, any address works and starts as zero.
- `barrier()` makes earlier reads and writes finish before later ones. `asm("…")`, `sysreg_read("name")`, `sysreg_write("name", v)` and `link_addr("symbol")` reach the processor directly; hosted runtimes simulate them so the same code runs (see the [reference](low-level-reference.md)).

---

## Shapes: memory layouts

A **shape** names the fields at an address, so you write `uart.data` instead of `peek32(uart + 0)`. A shape is a layout, not a value: making a view costs nothing, and every field read or write becomes one `peek` or `poke`.

Fields can be:

| Field | Meaning |
| --- | --- |
| `name u8` … `name u64` | an unsigned number of 1, 2, 4 or 8 bytes |
| `name i8` … `name i64` | a signed number (reads come back negative when the top bit is set) |
| `name Point` | an earlier shape, nested inside |
| `name [4] u8` | an array of 4 elements |
| `… at 8` | at byte offset 8 exactly (registers at fixed offsets); otherwise fields follow C struct alignment |

**SDEV v2**

```sdev v2 aarch64 riscv64
shape Point
  x i16
  y i16
end

shape Packet
  tag   u8
  where Point
  data  [4] u8 at 8
  temp  i16
end

set pk to Packet at ram_take(size_of(Packet))
set pk.tag to 7
set pk.where.x to 0 - 3
set pk.data[2] to 99
set pk.temp to 0 - 40
say pk.where.x
say pk.data[2]
say pk.temp
say size_of(Packet)

to total with q
  set q to Packet at q
  return q.tag + q.data[2]
end
say total(pk)
```

**Classic**

```sdev classic aarch64 riscv64
shape Point ::
  x i16
  y i16
;;

shape Packet ::
  tag   u8
  where Point
  data  [4] u8 at 8
  temp  i16
;;

forge pk be Packet at ram_take(size_of(Packet))
pk.tag be 7
pk.where.x be -3
pk.data[2] be 99
pk.temp be -40
speak(pk.where.x)
speak(pk.data[2])
speak(pk.temp)
speak(size_of(Packet))

conjure total(q) ::
  q be Packet at q
  yield q.tag + q.data[2]
;;
speak(total(pk))
```

**`sdev:ai`**

```sdev ai
!#ai
s Point {
  x i16
  y i16
}

s Packet {
  tag   u8
  where Point
  data  [4] u8 at 8
  temp  i16
}

v pk = Packet at ram_take(size_of(Packet))
pk.tag = 7
pk.where.x = -3
pk.data[2] = 99
pk.temp = -40
p(pk.where.x)
p(pk.data[2])
p(pk.temp)
p(size_of(Packet))

f total(q) {
  q = Packet at q
  r q.tag + q.data[2]
}
p(total(pk))
```

All three print:

```text output
-3
99
-40
14
106
```

- `pk.where.x` walks into the nested shape; `pk.data[2]` indexes the array.
- Signed fields read back negative: `pk.temp` is −40.
- Inside a function, make a parameter a view with `q be Packet at q` (classic) or `set q to Packet at q` (v2).
- `size_of(Packet)` is a constant: 14 here (`tag` at 0, `where` at 2, `data` at 8, `temp` at 12).
- `!#ai` writes a shape as `s Name { … }`.

---

## Interrupts and the timer

Define a function called `on_interrupt` that takes the interrupt id. Then enable the interrupts you want, turn interrupts on, and sleep in `wait_for_interrupt()` until something happens.

**SDEV v2**

```sdev v2 aarch64 riscv64
use "lang/stdlib/v2/irq.sdev"

set ticks to [0]
to on_interrupt with id
  if id is timer_irq()
    set ticks[0] to ticks[0] + 1
    if ticks[0] < 3
      set _ to timer_start(timer_freq() / 100)
    else
      set _ to timer_stop()
    end
  else
    say "software interrupt " + str(id)
  end
  return 0
end

set _ to irq_enable(timer_irq())
set _ to interrupts_on()
set _ to irq_trigger(5)
set _ to timer_start(timer_freq() / 100)
while ticks[0] < 3
  set _ to wait_for_interrupt()
end
say "ticks: " + str(ticks[0])
```

**Classic**

```sdev classic aarch64 riscv64
forge ticks be [0]
conjure on_interrupt(id) ::
  ponder id == timer_irq() ::
    ticks[0] be ticks[0] + 1
    ponder ticks[0] < 3 ::
      timer_start(timer_freq() / 100)
    ;; otherwise ::
      timer_stop()
    ;;
  ;; otherwise ::
    speak("software interrupt " + str(id))
  ;;
  yield 0
;;

irq_enable(timer_irq())
interrupts_on()
irq_trigger(5)
timer_start(timer_freq() / 100)
cycle ticks[0] < 3 ::
  wait_for_interrupt()
;;
speak("ticks: " + str(ticks[0]))
```

**`sdev:ai`**

```sdev ai
!#ai
v ticks = [0]
f on_interrupt(id) {
  ? id == timer_irq() {
    ticks[0] = ticks[0] + 1
    ? ticks[0] < 3 {
      timer_start(timer_freq() / 100)
    } : {
      timer_stop()
    }
  } : {
    p("software interrupt " + str(id))
  }
  r 0
}

irq_enable(timer_irq())
interrupts_on()
irq_trigger(5)
timer_start(timer_freq() / 100)
w ticks[0] < 3 {
  wait_for_interrupt()
}
p("ticks: " + str(ticks[0]))
```

All three print:

```text output
software interrupt 5
ticks: 3
```

The rules are the hardware's, on the board and in the simulation alike:

- **The timer is interrupt 30** (`timer_irq()`). `timer_start(ticks)` fires it once after `ticks` timer counts; `timer_freq()` counts make a second.
- **A timer keeps interrupting until the handler restarts it or stops it.** Here the handler restarts it twice, then calls `timer_stop()`. Forget that, and the board (and the simulation) is stuck in the handler forever.
- **Software interrupts 0–15** (`irq_trigger(id)`) are always enabled; other ids need `irq_enable(id)`.
- **The handler runs with interrupts held back**; pending ones are delivered lowest id first once it returns.
- **Hosted, time only moves while the program sleeps** in `wait_for_interrupt()`, which jumps straight to the timer's deadline, so tests are fast and repeatable. Sleeping when nothing could ever wake you is an error hosted (a board would hang).
- **`on_interrupt` is optional.** A program that uses the timer only to measure time, or to switch [tasks](#tasks), needs no handler: one that does nothing is supplied, as on bare metal.

---

## Tasks

`task_spawn(f, arg)` starts a task running `f(arg)` and returns its id. `task_join(id)` waits for it and gives back what `f` returned. In v2 a function used as a value is written `ref f`; classic and `sdev:ai` pass `f` itself.

**SDEV v2**

```sdev v2 aarch64 riscv64
use "lang/stdlib/v2/tasks.sdev"

to work with n
  set total to 0
  set i to 1
  while i <= n
    set total to total + i
    set _ to task_yield()
    set i to i + 1
  end
  return total
end

set a to task_spawn(ref work, 10)
set b to task_spawn(ref work, 100)
say task_join(a)
say task_join(b)
say task_id()
```

**Classic**

```sdev classic aarch64 riscv64
conjure work(n) ::
  forge total be 0
  forge i be 1
  cycle i <= n ::
    total be total + i
    task_yield()
    i be i + 1
  ;;
  yield total
;;

forge a be task_spawn(work, 10)
forge b be task_spawn(work, 100)
speak(task_join(a))
speak(task_join(b))
speak(task_id())
```

**`sdev:ai`**

```sdev ai
!#ai
f work(n) {
  v total = 0
  v i = 1
  w i <= n {
    total = total + i
    task_yield()
    i = i + 1
  }
  r total
}

v a = task_spawn(work, 10)
v b = task_spawn(work, 100)
p(task_join(a))
p(task_join(b))
p(task_id())
```

All three print:

```text output
55
5050
0
```

- `task_yield()` lets the next task run. `task_done(id)` says whether a task has finished; `task_id()` is the running task's id (0 for the main program).
- On bare metal, tasks really take turns: `task_yield` switches, and `tasks_preempt(ticks)` makes the timer switch them every `ticks` counts. Hosted, a task runs to completion when it is spawned. Both give the same answers for programs that do not race; programs that share data guard it with [atomics and locks](#atomics-and-locks).

---

## Atomics and locks

`atomic_add`, `atomic_swap`, `atomic_cas`, `atomic_load` and `atomic_store` work on 32-bit words that several tasks (or a task and an interrupt handler) share. A **lock** is a 32-bit word too: `lock_acquire` waits for it (yielding to other tasks), `lock_release` frees it, `lock_try` takes it only if it is free.

**SDEV v2**

```sdev v2 aarch64 riscv64
use "lang/stdlib/v2/irq.sdev"
use "lang/stdlib/v2/tasks.sdev"
use "lang/stdlib/v2/atomic.sdev"

set counter to ram_take(8)
set lock to ram_take(8)
set shared to ram_take(8)

to bump with rounds
  set i to 0
  while i < rounds
    set _ to atomic_add(counter, 1)
    set _ to lock_acquire(lock)
    set _ to poke32(shared, peek32(shared) + 1)
    set _ to lock_release(lock)
    set i to i + 1
  end
  return 0
end

set _ to tasks_preempt(timer_freq() / 10000)
set a to task_spawn(ref bump, 1000)
set b to task_spawn(ref bump, 1000)
set _ to task_join(a) + task_join(b)
set _ to tasks_preempt(0)
say atomic_load(counter)
say peek32(shared)
if atomic_cas(counter, 2000, 0)
  say "reset"
end
say atomic_load(counter)
```

**Classic**

```sdev classic aarch64 riscv64
forge counter be ram_take(8)
forge lock be ram_take(8)
forge shared be ram_take(8)

conjure bump(rounds) ::
  forge i be 0
  cycle i < rounds ::
    atomic_add(counter, 1)
    lock_acquire(lock)
    poke32(shared, peek32(shared) + 1)
    lock_release(lock)
    i be i + 1
  ;;
  yield 0
;;

tasks_preempt(timer_freq() / 10000)
forge a be task_spawn(bump, 1000)
forge b be task_spawn(bump, 1000)
task_join(a)
task_join(b)
tasks_preempt(0)
speak(atomic_load(counter))
speak(peek32(shared))
ponder atomic_cas(counter, 2000, 0) ::
  speak("reset")
;;
speak(atomic_load(counter))
```

**`sdev:ai`**

```sdev ai
!#ai
v counter = ram_take(8)
v lock = ram_take(8)
v shared = ram_take(8)

f bump(rounds) {
  v i = 0
  w i < rounds {
    atomic_add(counter, 1)
    lock_acquire(lock)
    poke32(shared, peek32(shared) + 1)
    lock_release(lock)
    i = i + 1
  }
  r 0
}

tasks_preempt(timer_freq() / 10000)
v a = task_spawn(bump, 1000)
v b = task_spawn(bump, 1000)
task_join(a)
task_join(b)
tasks_preempt(0)
p(atomic_load(counter))
p(peek32(shared))
? atomic_cas(counter, 2000, 0) {
  p("reset")
}
p(atomic_load(counter))
```

All three print:

```text output
2000
2000
reset
0
```

Two tasks bump each counter 1000 times while the timer switches between them 10,000 times a second. The atomic counter and the locked one both end at exactly 2000. A plain `poke32(x, peek32(x) + 1)` without the lock would lose updates on the board. `atomic_cas(counter, 2000, 0)` swaps in 0 only if the value is still 2000, and says whether it did.

---

## Arenas and pools

**Arenas** hand out memory by moving a pointer forward, and free everything at once (or back to a mark). **Pools** hand out fixed-size blocks and take them back one by one. Both are plain SDEV over `ram_take` and `peek`/`poke`, so they run everywhere, bare metal included.

**SDEV v2**

```sdev v2 aarch64 riscv64
use "lang/stdlib/v2/alloc.sdev"

set a to arena_new(64)
set first to arena_alloc(a, 10)
set second to arena_alloc(a, 10)
say second - first
say arena_used(a)
set mark to arena_mark(a)
set _ to arena_alloc(a, 30)
say arena_left(a)
set _ to arena_rewind(a, mark)
say arena_used(a)
say arena_alloc(a, 1000)

set pool to pool_new(16, 2)
set x to pool_alloc(pool)
set y to pool_alloc(pool)
say pool_alloc(pool)
set _ to pool_free(pool, x)
say pool_left(pool)
if pool_alloc(pool) is x
  say "the freed block comes back"
end
```

**Classic**

```sdev classic aarch64 riscv64
forge a be arena_new(64)
forge first be arena_alloc(a, 10)
forge second be arena_alloc(a, 10)
speak(second - first)
speak(arena_used(a))
forge mark be arena_mark(a)
arena_alloc(a, 30)
speak(arena_left(a))
arena_rewind(a, mark)
speak(arena_used(a))
speak(arena_alloc(a, 1000))

forge pool be pool_new(16, 2)
forge x be pool_alloc(pool)
forge y be pool_alloc(pool)
speak(pool_alloc(pool))
pool_free(pool, x)
speak(pool_left(pool))
ponder pool_alloc(pool) == x ::
  speak("the freed block comes back")
;;
```

**`sdev:ai`**

```sdev ai
!#ai
v a = arena_new(64)
v first = arena_alloc(a, 10)
v second = arena_alloc(a, 10)
p(second - first)
p(arena_used(a))
v mark = arena_mark(a)
arena_alloc(a, 30)
p(arena_left(a))
arena_rewind(a, mark)
p(arena_used(a))
p(arena_alloc(a, 1000))

v pool = pool_new(16, 2)
v x = pool_alloc(pool)
v y = pool_alloc(pool)
p(pool_alloc(pool))
pool_free(pool, x)
p(pool_left(pool))
? pool_alloc(pool) == x {
  p("the freed block comes back")
}
```

All three print:

```text output
16
32
0
32
0
0
1
the freed block comes back
```

- Arena allocations are 8-byte aligned (`arena_alloc_aligned(a, n, align)` for more), so two 10-byte allocations are 16 bytes apart.
- **Running out is a return value, not a crash**: `arena_alloc` and `pool_alloc` give 0 when they are full, and `pool_free` gives 0 for a block that is not the pool's or is already free.
- `arena_at(addr, size)` and `pool_at(addr, bytes, size)` build them in memory you already have.
- They are not task-safe on their own: guard a shared one with a lock.

---

## Talking to C

`c_fn("name")` names a C function, and `c_call(f, [args])` calls it with up to eight integer or pointer arguments. `c_string(text)` copies text into memory as a C string, and `c_text(addr)` reads one back.

On bare metal the C is real: compile your `.c` files in with `sdev native --target aarch64-none --link file.c` (see the [bare-metal guide](../06-compiler-and-internals/bare-metal-guide.md#talking-to-c)). Hosted there is no C to call, so `c_mock("name", f)` puts an SDEV function in its place. The rest of the program does not change, so you can test it anywhere.

**SDEV v2**

```sdev v2
use "lang/stdlib/v2/ffi.sdev"

to fake_add3 with a b c
  return a + b + c
end
set _ to c_mock("add3", ref fake_add3)

set add3 to c_fn("add3")
say c_call(add3, [1, 2, 39])
set s to c_string("hi")
say peek8(s)
say c_text(s)
```

**Classic**

```sdev classic
conjure fake_add3(a, b, c) ::
  yield a + b + c
;;
c_mock("add3", fake_add3)

forge add3 be c_fn("add3")
speak(c_call(add3, [1, 2, 39]))
forge s be c_string("hi")
speak(peek8(s))
speak(c_text(s))
```

**`sdev:ai`**

```sdev ai
!#ai
f fake_add3(a, b, c) {
  r a + b + c
}
c_mock("add3", fake_add3)

v add3 = c_fn("add3")
p(c_call(add3, [1, 2, 39]))
v s = c_string("hi")
p(peek8(s))
p(c_text(s))
```

All three print:

```text output
42
104
hi
```

`c_export(f)` (`c_export(ref f)` in v2) gives C an entry point that calls back into SDEV.

---

## Floats

Floating-point numbers are IEEE-754 doubles everywhere, and every runtime prints them the same way. `i2f` and `f2i` convert between integers and floats; `fsqrt`, `fsin`, `fcos`, `ftan`, `fexp`, `flog`, `fpow`, `fabs`, `fceil`, `ffloor` and `fround` give bit-identical results on every runtime, bare metal included.

**SDEV v2**

```sdev v2 aarch64 riscv64
say i2f(7) / 2.0
say f2i(7.9)
say fsqrt(2.0)
say fround(2.5)
say fround(3.5)
say fpow(2.0, 10.0)
```

**Classic**

```sdev classic aarch64 riscv64
speak(i2f(7) / 2.0)
speak(f2i(7.9))
speak(fsqrt(2.0))
speak(fround(2.5))
speak(fround(3.5))
speak(fpow(2.0, 10.0))
```

**`sdev:ai`**

```sdev ai
!#ai
p(i2f(7) / 2.0)
p(f2i(7.9))
p(fsqrt(2.0))
p(fround(2.5))
p(fround(3.5))
p(fpow(2.0, 10.0))
```

All three print:

```text output
3.5
7
1.4142135623730951
2
4
1024
```

`fround` rounds halves to even (2.5 → 2, 3.5 → 4), like the hardware. On bare metal, mixing a float and an integer in one operator is a compile error that suggests `i2f` or `f2i`.

---

## In your own dialect

A [personal dialect](personal-dialects-and-libraries.md) can rename the low-level words like any other: they are in the Dialect Studio's **Hardware & memory** group. Here is a dialect file (the `.sdev` form you can use with `--dialect metal.sdev`) that renames `shape` to `layout`, `at` to `located`, `set` to `put`, `say` to `show` and a few functions:

```sdev dialect
#!sdev v2
# Personal SDEV Dialect: Metal (metal)
# Pure .sdev dialect definition — feeds directly into the sdev v2 compiler.

to dialect_meta
  return ["Metal", "metal", "1.0.0", "en", "private", "", ""]
end

to dialect_style
  return ["word", "#", "\"", "set-to", "space"]
end

to dialect_words
  return [
    ["say", "show"],
    ["set", "put"],
    ["end", "done"],
    ["shape", "layout"],
    ["at", "located"],
    ["size_of", "bytes_of"],
    ["peek32", "read32"],
    ["poke32", "write32"],
    ["ram_take", "grab"]
  ]
end

to dialect_synonyms
  return []
end

to dialect_operators
  return []
end
```

A program in it:

```sdev mine
layout Counter
  hits u32
  last u16
done

put c to Counter located grab(bytes_of(Counter))
put c.hits to 41
put _ to write32(c, read32(c) + 1)
show c.hits
show bytes_of(Counter)
```

```text output
42
8
```

A dialect translates straight into v2 without the understander, so it runs and builds natively like any v2 file: `sdev run --dialect metal.sdev prog.sdev`, `sdev native --dialect metal.sdev prog.sdev --target aarch64-none`. Words a dialect does not rename keep their usual spelling.

---

## When the understander reads your file

The [code understander](../04-ai-and-causal-engine/understanding-agent-and-local-brain.md) turns loosely written lines into canonical SDEV. It never touches a memory layout: shape blocks are set aside while the rest of the file is read, the same way `board` blocks are. A view like `Reg at base` is kept, and the blocks come back exactly as written.

```sdev
shape Reg ::
  ctrl u32
;;
forge r be Reg at ram_take(8)
set r.ctrl to 7
print r.ctrl
```

The two loose lines are read as `r.ctrl be 7` and `say r.ctrl`; the shape and the view stay as written. A file that runs as written is never changed. If its shapes are wrong (a bad field type, a field that does not exist), it is left as written so you see the shape's own message.

---

## Running it

| You want to | Command |
| --- | --- |
| Run in the browser | Open the file in the [IDE](/ide) and press Run. Completion, hover help and live shape errors cover every function on this page. |
| Run from the terminal | `sdev run prog.sdev` (any version) |
| Check without running | `sdev check prog.sdev` (reports shape mistakes in classic and v2 files) |
| Build an x86-64 program | `sdev native prog.sdev` |
| Build for bare metal | `sdev native prog.sdev --target aarch64-none` or `--target riscv64-none`, then boot it on QEMU or a board ([guide](../06-compiler-and-internals/bare-metal-guide.md)) |
| See the v2 a classic file becomes | `sdev native prog.sdev --emit-v2` |
| Look a function up | `sdev api --module lowlevel`, `sdev explain task_spawn`, or [the reference](low-level-reference.md) |
| Check your toolchain | `sdev doctor` (lists the cross toolchains it found) |

In VS Code, **sdev: Build Native Executable for…** builds for x86-64, ARM64 or RISC-V (`sdev.native.target`), and `sdev.native.link` lists C files to link.

---

## How each version writes it

| | Classic | SDEV v2 | `sdev:ai` |
| --- | --- | --- | --- |
| Library | built in | `use "lang/stdlib/v2/hw.sdev"` (and the others) | built in |
| Shape | `shape Reg ::` … `;;` | `shape Reg` … `end` | `s Reg {` … `}` |
| View | `forge r be Reg at addr` | `set r to Reg at addr` | `v r = Reg at addr` |
| Field write | `r.ctrl be 7` | `set r.ctrl to 7` | `r.ctrl = 7` |
| Call for its effect | `poke32(a, 1)` | `set _ to poke32(a, 1)` | `poke32(a, 1)` |
| Handler | `conjure on_interrupt(id) ::` | `to on_interrupt with id` | `f on_interrupt(id) {` |
| Function as a value | `task_spawn(work, 10)` | `task_spawn(ref work, 10)` | `task_spawn(work, 10)` |
| Negative literal | `-3` | `0 - 3` | `-3` |

---

## Mistakes and their messages

Shape mistakes are found before anything runs, by the same pass that compiles the file, and the IDE shows them as you type:

```sdev classic
shape Reg ::
  ctrl u99
;;
forge r be Reg at ram_take(8)
speak(r.ctrl)
```

```text error
shape Reg: ctrl needs a type (u8 u16 u32 u64 i8 i16 i32 i64 or an earlier shape), got u99
```

```sdev v2
shape Reg
  ctrl u32
end
set r to Reg at ram_take(8)
say r.mode
```

```text error
shape Reg has no field mode
```

Hosted, sleeping with nothing that could ever wake you is an error rather than a hang:

```sdev v2
use "lang/stdlib/v2/irq.sdev"
set _ to interrupts_on()
set _ to wait_for_interrupt()
```

```text error
nothing can interrupt
```

Calling C with no C (and no stand-in) says so:

```sdev v2
use "lang/stdlib/v2/ffi.sdev"
say c_call(c_fn("strlen"), [c_string("hi")])
```

```text error
there is no C function strlen on this runtime
```

---

## See also

- [Low-level function reference](low-level-reference.md) — every function, its arguments and what it returns.
- [Bare-metal guide](../06-compiler-and-internals/bare-metal-guide.md) — building, booting, real boards, C, and how the runtime works.
- [SDEV v2 "Prism" Guide](v2-prism-guide.md), [Classic reference](v1-reference.md), [`sdev:ai` reference](ai-syntax-reference.md), [Personal dialects](personal-dialects-and-libraries.md).
