# `lang/stdlib/v2/`

22 pure-SDEV v2 standard library modules compiled directly by the self-hosted v2 compiler: `bits`, `buffer`, `func`, `graphics`, `json`, `list`, `math`, `matrix`, `mem`, `oce`, `pyparity`, `random`, `regex`, `sql`, `test`, `text`, `time`, `tome`, `turtle`, `types`, `ui`, and `web`.

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `alloc.sdev` | SDEV Standard Library: Arenas, Pools & Raw Bytes (v2) — bump arenas with mark/rewind, fixed-size block pools that reject double frees, and byte copy/fill/compare over real addresses; built on shapes and `ram_take`. |
| `atomic.sdev` | SDEV Standard Library: Atomics & Locks (v2) — atomic_load/store/add/swap/cas, lock_acquire/try/release on 32-bit words; simulated on hosted runtimes, exclusive load/store on bare metal. |
| `bits.sdev` | SDEV Standard Library: Bits & Binary Operations (v2) — authored in SDEV. |
| `buffer.sdev` | SDEV Standard Library: Byte Buffers, Hex, Base64 & Hashing |
| `ffi.sdev` | SDEV Standard Library: C functions (v2) — c_fn, c_call, c_export, c_string, c_text; the C calling convention on bare metal (C linked with `--link`), `c_mock` stand-ins over simulated memory on hosted runtimes. |
| `func.sdev` | SDEV Standard Library: Functional Combinators (v2) — authored in SDEV. |
| `graphics.sdev` | SDEV Standard Library: 2D Canvas Graphics Engine (lang/stdlib/v2/graphics.sdev) |
| `hw.sdev` | SDEV Standard Library: Hardware Access (v2) — peek/poke MMIO, barrier, asm, ram_take, bit_and/or/xor/not/shl/shr, sysreg_read/write, link_addr; simulated on hosted runtimes, real instructions on bare metal; `shape` programs link it automatically. |
| `irq.sdev` | SDEV Standard Library: Interrupts & Timer (v2) — on_interrupt handler, GIC enable/trigger, timer; simulated on hosted runtimes, real GICv2 + Arm timer on bare metal. |
| `json.sdev` | SDEV Standard Library: JSON Serialization & Parsing (v2) — authored in SDEV. |
| `list.sdev` | SDEV Standard Library: Lists & Sequences (v2) — authored in SDEV. |
| `math.sdev` | SDEV Standard Library: Mathematics & Numerics (v2) — authored in SDEV. |
| `matrix.sdev` | SDEV Standard Library: Matrix & Linear Algebra (lang/stdlib/v2/matrix.sdev) |
| `mem.sdev` | SDEV Standard Library: Byte Memory, Packed Fields & Ring Buffers (v2) |
| `oce.sdev` | SDEV Standard Library: Ontological Causal Engine (OCE) — authored in SDEV. |
| `pyparity.sdev` | SDEV Standard Library: Python-Parity Builtins, Itertools & Collections |
| `random.sdev` | SDEV Standard Library: Random & Pseudo-RNG (v2) — authored in SDEV. |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `regex.sdev` | SDEV Standard Library: Regular Expression & Glob Engine (lang/stdlib/v2/regex.sdev) |
| `sql.sdev` | SDEV Standard Library: Relational SQL Primitives — authored in pure SDEV. |
| `tasks.sdev` | SDEV Standard Library: Tasks (v2) — task_spawn/yield/join, preemption; run-to-completion on hosted runtimes, real preemptive round-robin on bare metal. |
| `test.sdev` | SDEV Standard Library: Test Runner Harness (v2) — authored in SDEV. |
| `text.sdev` | SDEV Standard Library: Text & Strings (v2) — authored in SDEV. |
| `time.sdev` | SDEV Standard Library: Time & Calendar (v2) — authored in SDEV. |
| `tome.sdev` | SDEV Standard Library: Tomes & Mappings (v2) — authored in SDEV. |
| `turtle.sdev` | SDEV Standard Library: Turtle Vector Graphics Engine (lang/stdlib/v2/turtle.sdev) |
| `types.sdev` | SDEV Standard Library: Types & Coercions (v2) — authored in SDEV. |
| `ui.sdev` | SDEV Standard Library: Declarative UI & Window Toolkit (lang/stdlib/v2/ui.sdev) |
| `web.sdev` | SDEV Standard Library: Website Building Toolkit (lang/stdlib/v2/web.sdev) |

<!-- FOLDER_INVENTORY_END -->
