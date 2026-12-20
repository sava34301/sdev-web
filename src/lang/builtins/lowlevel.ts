// ============================================================
// sdev v1 / sdev:ai built-ins: low-level SDEV over simulated memory.
// ------------------------------------------------------------
// The versions of SDEV differ in how they are written, not in what they can
// do. These are line-for-line ports of the v2 hosted libraries so classic
// (forge/be) and `!#ai` files call the same functions with the same results:
//
//   lang/stdlib/v2/hw.sdev      peek/poke, barrier, asm, ram_take, bit_*,
//                               sysreg_read/write, link_addr
//   lang/stdlib/v2/irq.sdev     on_interrupt, interrupts_on/off, irq_*,
//                               timer_*, wait_for_interrupt
//   lang/stdlib/v2/tasks.sdev   task_spawn/yield/join/done/id, tasks_preempt
//   lang/stdlib/v2/atomic.sdev  atomic_*, lock_*
//   lang/stdlib/v2/alloc.sdev   arena_*, pool_*, bytes_*
//   lang/stdlib/v2/ffi.sdev     c_mock, c_fn, c_call, c_export, c_string, c_text
//   float intrinsics            i2f, f2i, fneg, fabs, fsqrt, fsin … fpow,
//                               fceil, ffloor, fround
//
// The Python interpreter (public/sdev-interpreter.py) carries the identical
// port; scripts/test-lowlevel-parity.ts checks v2, classic TS and classic
// Python print the same text. Change the v2 library, this file and the
// Python port together.
//
// Each interpreter gets its own memory, interrupt controller and task table
// (createBuiltins builds a fresh set per run). Integers are exact up to 2^53
// here (2^63 in Python); bit_* work on two's-complement integers of any size,
// and bit_shr of a negative number treats it as a 64-bit word.
// ============================================================
import type { SdevFunction } from './utils';
import { stringify } from './utils';
import { SdevError } from '../core/errors';

/** Finds a user-defined global (on_interrupt) at call time. */
export type GlobalLookup = (name: string) => unknown;

const lookups = new WeakMap<Map<string, SdevFunction>, { find: GlobalLookup | null }>();

/** Let the low-level built-ins find user functions such as `on_interrupt`. */
export function attachLowLevelLookup(builtins: Map<string, SdevFunction>, find: GlobalLookup): void {
  const slot = lookups.get(builtins);
  if (slot) slot.find = find;
}

const int = (v: unknown): number => {
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};
const floorDiv = (a: number, b: number): number => Math.floor(a / b);
const floorMod = (a: number, b: number): number => a - Math.floor(a / b) * b;
const WORD_BITS = 64;

function isCallable(v: unknown): v is SdevFunction {
  return !!v && typeof v === 'object' && typeof (v as SdevFunction).call === 'function';
}

export function registerLowLevel(builtins: Map<string, SdevFunction>): void {
  const slot: { find: GlobalLookup | null } = { find: null };
  lookups.set(builtins, slot);

  // ---------------- hw.sdev ----------------
  const memory = new Map<number, number>();
  let ramNext = 0x1000_0000;
  const sysregs = new Map<string, number>();
  const links = new Map<string, number>();

  const byteAt = (addr: number) => memory.get(addr) ?? 0;
  const readUnsigned = (addr: number, count: number) => {
    let v = 0;
    for (let i = count - 1; i >= 0; i--) v = v * 256 + byteAt(addr + i);
    return v;
  };
  const write = (addr: number, v: number, count: number) => {
    let rest = v;
    for (let i = 0; i < count; i++) {
      memory.set(addr + i, floorMod(rest, 256));
      rest = floorDiv(rest, 256);
    }
    return 0;
  };
  const peek = (n: number) => (addr: number) => readUnsigned(addr, n);
  const poke = (n: number) => (addr: number, v: number) => write(addr, v, n);
  const ramTake = (n: number) => {
    const at = ramNext;
    ramNext = at + floorDiv(n + 7, 8) * 8;
    return at;
  };
  const big = (n: number) => BigInt(Math.trunc(n));
  const bitAnd = (a: number, b: number) => Number(big(a) & big(b));
  const bitOr = (a: number, b: number) => Number(big(a) | big(b));
  const bitXor = (a: number, b: number) => Number(big(a) ^ big(b));
  const bitShl = (a: number, n: number) => (n <= 0 ? a : Number(big(a) << BigInt(n)));
  const bitShr = (a: number, n: number) => {
    if (n <= 0) return a;
    const v = big(a) >> BigInt(n);
    if (a >= 0) return Number(v);
    return Number(v & ((1n << BigInt(Math.max(0, WORD_BITS - n))) - 1n));
  };

  // ---------------- irq.sdev ----------------
  const irq = new Map<string, number>();
  const irqGet = (k: string) => irq.get(k) ?? 0;
  const irqPut = (k: string, v: number) => { irq.set(k, v); return 0; };
  const timerDue = () => {
    if (irqGet('armed') === 0) return false;
    if (irqGet('en:30') === 0) return false;
    return irqGet('deadline') <= irqGet('now');
  };
  const runHandler = (id: number, line: number) => {
    const handler = slot.find ? slot.find('on_interrupt') : undefined;
    if (!isCallable(handler)) {
      throw new SdevError('an interrupt arrived but there is no on_interrupt(id) function to handle it', line);
    }
    irqPut('on', 0);
    handler.call([id], line);
    irqPut('on', 1);
    return 0;
  };
  const deliver = (line: number) => {
    let going = true;
    while (going) {
      going = false;
      if (irqGet('on') === 1) {
        for (let id = 0; id < 16; id++) {
          if (irqGet('pend:' + id) === 1) {
            irqPut('pend:' + id, 0);
            runHandler(id, line);
            going = true;
            break;
          }
        }
        if (!going && timerDue()) {
          runHandler(30, line);
          going = true;
        }
      }
    }
    return 0;
  };

  // ---------------- tasks.sdev ----------------
  const tasks = new Map<string, unknown>();
  const taskGet = (k: string) => (tasks.has(k) ? (tasks.get(k) as number) : 0);
  const taskRun = (id: number, line: number) => {
    tasks.set('state:' + id, 3);
    const caller = taskGet('current');
    tasks.set('current', id);
    const fn = tasks.get('fn:' + id) as SdevFunction;
    const result = fn.call([tasks.get('arg:' + id)], line);
    tasks.set('current', caller);
    tasks.set('result:' + id, result);
    tasks.set('state:' + id, 2);
    return 0;
  };

  // ---------------- alloc.sdev ----------------
  // ArenaHead: start, limit, top (u64 each). PoolHead: block, count, marks,
  // data, free, used (u64 each) — the same layout as the v2 shapes.
  const ARENA_HEAD = 24;
  const POOL_HEAD = 48;
  const p64 = peek(8);
  const w64 = poke(8);
  const roundUp = (n: number, align: number) => Math.trunc((n + align - 1) / align) * align;
  const zero = (addr: number, n: number) => { for (let i = 0; i < n; i += 8) w64(addr + i, 0); return 0; };
  const arenaAt = (addr: number, size: number) => {
    const start = roundUp(addr + ARENA_HEAD, 8);
    if (size < start - addr) return 0;
    w64(addr, start); w64(addr + 8, addr + size); w64(addr + 16, start);
    return addr;
  };
  const arenaAllocAligned = (a: number, n: number, align: number) => {
    const at = roundUp(p64(a + 16), align);
    const endAt = roundUp(at + n, 8);
    if (n < 0 || endAt > p64(a + 8)) return 0;
    w64(a + 16, endAt);
    zero(at, endAt - at);
    return at;
  };
  const poolLayout = (addr: number, block: number, count: number) => {
    w64(addr, block); w64(addr + 8, count);
    const marks = addr + POOL_HEAD;
    w64(addr + 16, marks);
    const data = roundUp(marks + count, 8);
    w64(addr + 24, data);
    w64(addr + 40, 0); w64(addr + 32, 0);
    for (let i = count - 1; i >= 0; i--) {
      const b = data + i * block;
      write(marks + i, 0, 1);
      w64(b, p64(addr + 32));
      w64(addr + 32, b);
    }
    return addr;
  };
  const blockSize = (size: number) => Math.max(8, roundUp(size, 8));
  const poolBytesFor = (size: number, count: number) => POOL_HEAD + roundUp(count, 8) + count * blockSize(size);
  const poolOwns = (p: number, addr: number) => {
    const block = p64(p), off = addr - p64(p + 24);
    if (off < 0 || off >= p64(p + 8) * block || off % block !== 0) return 0;
    return byteAt(p64(p + 16) + Math.trunc(off / block));
  };

  // ---------------- ffi.sdev ----------------
  const ffi = new Map<string, unknown>();
  let ffiNext = 0x6000_0000;

  // [name, arity (-1 = any), implementation(args, line)]
  type Impl = (a: unknown[], line: number) => unknown;
  const n = (a: unknown[], i: number) => int(a[i]);
  const f = (a: unknown[], i: number) => Number(a[i] ?? 0);
  const TABLE: [string, number, Impl][] = [
    ['peek8', 1, (a) => peek(1)(n(a, 0))], ['peek16', 1, (a) => peek(2)(n(a, 0))],
    ['peek32', 1, (a) => peek(4)(n(a, 0))], ['peek64', 1, (a) => peek(8)(n(a, 0))],
    ['poke8', 2, (a) => poke(1)(n(a, 0), n(a, 1))], ['poke16', 2, (a) => poke(2)(n(a, 0), n(a, 1))],
    ['poke32', 2, (a) => poke(4)(n(a, 0), n(a, 1))], ['poke64', 2, (a) => poke(8)(n(a, 0), n(a, 1))],
    ['barrier', 0, () => 0], ['asm', 1, () => 0],
    ['ram_take', 1, (a) => ramTake(n(a, 0))],
    ['bit_and', 2, (a) => bitAnd(n(a, 0), n(a, 1))], ['bit_or', 2, (a) => bitOr(n(a, 0), n(a, 1))],
    ['bit_xor', 2, (a) => bitXor(n(a, 0), n(a, 1))], ['bit_not', 1, (a) => -n(a, 0) - 1],
    ['bit_shl', 2, (a) => bitShl(n(a, 0), n(a, 1))], ['bit_shr', 2, (a) => bitShr(n(a, 0), n(a, 1))],
    ['sysreg_read', 1, (a) => sysregs.get(String(a[0])) ?? 0],
    ['sysreg_write', 2, (a) => { sysregs.set(String(a[0]), n(a, 1)); return 0; }],
    ['link_addr', 1, (a) => {
      const name = String(a[0]);
      if (!links.has(name)) links.set(name, ramTake(8));
      return links.get(name);
    }],

    ['interrupts_on', 0, (_a, line) => { irqPut('on', 1); return deliver(line); }],
    ['interrupts_off', 0, () => irqPut('on', 0)],
    ['irq_enable', 1, (a, line) => { irqPut('en:' + n(a, 0), 1); return deliver(line); }],
    ['irq_disable', 1, (a) => irqPut('en:' + n(a, 0), 0)],
    ['irq_trigger', 1, (a, line) => { irqPut('pend:' + (n(a, 0) % 16), 1); return deliver(line); }],
    ['timer_irq', 0, () => 30], ['timer_freq', 0, () => 62500000],
    ['timer_now', 0, () => irqGet('now')],
    ['timer_start', 1, (a) => { irqPut('deadline', irqGet('now') + n(a, 0)); irqPut('armed', 1); return 0; }],
    ['timer_stop', 0, () => irqPut('armed', 0)],
    ['wait_for_interrupt', 0, (_a, line) => {
      deliver(line);
      if (irqGet('armed') === 1 && irqGet('en:30') === 1) {
        if (irqGet('deadline') > irqGet('now')) irqPut('now', irqGet('deadline'));
        return deliver(line);
      }
      throw new SdevError('wait_for_interrupt(): nothing can interrupt (no timer running with irq_enable(timer_irq())), so the core would sleep forever', line);
    }],

    ['task_spawn', 2, (a, line) => {
      if (!isCallable(a[0])) throw new SdevError('task_spawn() needs a function as its first argument', line);
      const id = taskGet('count') + 1;
      if (id > 7) return -1;
      tasks.set('count', id);
      tasks.set('fn:' + id, a[0]);
      tasks.set('arg:' + id, a[1]);
      tasks.set('state:' + id, 1);
      return id;
    }],
    ['task_yield', 0, (_a, line) => {
      for (let id = 1; id <= taskGet('count'); id++) if (taskGet('state:' + id) === 1) taskRun(id, line);
      return 0;
    }],
    ['task_join', 1, (a, line) => {
      const id = n(a, 0);
      if (id < 1 || id > taskGet('count')) return -1;
      if (taskGet('state:' + id) === 1) taskRun(id, line);
      if (taskGet('state:' + id) === 3) {
        throw new SdevError(`task_join(${id}): the task is waiting for itself or for a task that waits for it`, line);
      }
      return tasks.has('result:' + id) ? tasks.get('result:' + id) : 0;
    }],
    ['task_done', 1, (a) => (taskGet('state:' + n(a, 0)) === 2 ? 1 : 0)],
    ['task_id', 0, () => taskGet('current')],
    ['tasks_preempt', 1, () => 0],

    ['atomic_load', 1, (a) => peek(4)(n(a, 0))],
    ['atomic_store', 2, (a) => poke(4)(n(a, 0), n(a, 1))],
    ['atomic_add', 2, (a) => { const addr = n(a, 0); poke(4)(addr, peek(4)(addr) + n(a, 1)); return peek(4)(addr); }],
    ['atomic_swap', 2, (a) => { const addr = n(a, 0); const old = peek(4)(addr); poke(4)(addr, n(a, 1)); return old; }],
    ['atomic_cas', 3, (a) => {
      const addr = n(a, 0);
      if (peek(4)(addr) === n(a, 1)) { poke(4)(addr, n(a, 2)); return 1; }
      return 0;
    }],
    ['lock_try', 1, (a) => { const addr = n(a, 0); if (peek(4)(addr) === 0) { poke(4)(addr, 1); return 1; } return 0; }],
    ['lock_acquire', 1, (a, line) => {
      const addr = n(a, 0);
      if (peek(4)(addr) === 0) { poke(4)(addr, 1); return 0; }
      throw new SdevError(`lock_acquire(${addr}): the lock is already held and nothing else can run to release it`, line);
    }],
    ['lock_release', 1, (a) => poke(4)(n(a, 0), 0)],

    ['arena_at', 2, (a) => arenaAt(n(a, 0), n(a, 1))],
    ['arena_new', 1, (a) => { const size = roundUp(n(a, 0), 8) + ARENA_HEAD; return arenaAt(ramTake(size), size); }],
    ['arena_alloc_aligned', 3, (a) => arenaAllocAligned(n(a, 0), n(a, 1), n(a, 2))],
    ['arena_alloc', 2, (a) => arenaAllocAligned(n(a, 0), n(a, 1), 8)],
    ['arena_mark', 1, (a) => p64(n(a, 0) + 16)],
    ['arena_rewind', 2, (a) => {
      const ar = n(a, 0), mark = n(a, 1);
      if (mark >= p64(ar) && mark <= p64(ar + 16)) { w64(ar + 16, mark); return 1; }
      return 0;
    }],
    ['arena_reset', 1, (a) => { const ar = n(a, 0); w64(ar + 16, p64(ar)); return 0; }],
    ['arena_used', 1, (a) => p64(n(a, 0) + 16) - p64(n(a, 0))],
    ['arena_left', 1, (a) => p64(n(a, 0) + 8) - p64(n(a, 0) + 16)],
    ['pool_new', 2, (a) => {
      const size = n(a, 0), count = n(a, 1);
      return poolLayout(ramTake(poolBytesFor(size, count)), blockSize(size), count);
    }],
    ['pool_at', 3, (a) => {
      const addr = n(a, 0), bytes = n(a, 1), block = blockSize(n(a, 2));
      let count = Math.trunc((bytes - POOL_HEAD - 8) / (block + 1));
      while (count > 0 && poolBytesFor(block, count) > bytes) count--;
      if (count <= 0) return 0;
      return poolLayout(addr, block, count);
    }],
    ['pool_alloc', 1, (a) => {
      const p = n(a, 0), b = p64(p + 32);
      if (b === 0) return 0;
      w64(p + 32, p64(b));
      write(p64(p + 16) + Math.trunc((b - p64(p + 24)) / p64(p)), 1, 1);
      w64(p + 40, p64(p + 40) + 1);
      zero(b, p64(p));
      return b;
    }],
    ['pool_owns', 2, (a) => poolOwns(n(a, 0), n(a, 1))],
    ['pool_free', 2, (a) => {
      const p = n(a, 0), addr = n(a, 1);
      if (poolOwns(p, addr) === 0) return 0;
      write(p64(p + 16) + Math.trunc((addr - p64(p + 24)) / p64(p)), 0, 1);
      w64(addr, p64(p + 32));
      w64(p + 32, addr);
      w64(p + 40, p64(p + 40) - 1);
      return 1;
    }],
    ['pool_used', 1, (a) => p64(n(a, 0) + 40)],
    ['pool_left', 1, (a) => p64(n(a, 0) + 8) - p64(n(a, 0) + 40)],
    ['pool_block_size', 1, (a) => p64(n(a, 0))],
    ['bytes_copy', 3, (a) => {
      const dst = n(a, 0), src = n(a, 1), cnt = n(a, 2);
      if (dst > src && dst < src + cnt) {
        for (let i = cnt - 1; i >= 0; i--) write(dst + i, byteAt(src + i), 1);
      } else {
        for (let i = 0; i < cnt; i++) write(dst + i, byteAt(src + i), 1);
      }
      return dst;
    }],
    ['bytes_fill', 3, (a) => { const dst = n(a, 0); for (let i = 0; i < n(a, 2); i++) write(dst + i, n(a, 1), 1); return dst; }],
    ['bytes_equal', 3, (a) => {
      for (let i = 0; i < n(a, 2); i++) if (byteAt(n(a, 0) + i) !== byteAt(n(a, 1) + i)) return 0;
      return 1;
    }],

    ['c_mock', 2, (a) => { ffi.set('fn:' + String(a[0]), a[1]); return 0; }],
    ['c_fn', 1, (a, line) => {
      const key = 'fn:' + String(a[0]);
      if (ffi.has(key)) return ffi.get(key);
      throw new SdevError(`c_fn: there is no C function ${String(a[0])} on this runtime; register an SDEV stand-in first with c_mock`, line);
    }],
    ['c_call', 2, (a, line) => {
      const fn = a[0], args = a[1];
      if (!isCallable(fn)) throw new SdevError('c_call() needs a function from c_fn as its first argument', line);
      if (!Array.isArray(args)) throw new SdevError('c_call() needs a list of arguments', line);
      if (args.length > 8) throw new SdevError('c_call: C takes at most 8 arguments', line);
      return fn.call(args, line);
    }],
    ['c_export', 1, (a) => a[0]],
    ['c_string', 1, (a) => {
      const s = stringify(a[0]);
      const len = s.length;
      const p = ffiNext;
      ffiNext = p + (len + 1 + 8) - ((len + 1 + 8) % 8);
      for (let i = 0; i < len; i++) write(p + i, s.charCodeAt(i), 1);
      write(p + len, 0, 1);
      return p;
    }],
    ['c_text', 1, (a) => {
      const p = n(a, 0);
      let s = '';
      for (let i = 0; byteAt(p + i) !== 0; i++) s += String.fromCharCode(byteAt(p + i));
      return s;
    }],

    // Signed shape fields (src/lang/core/shapes.ts reads them through these).
    ['__shape_i8', 1, (a) => { const v = n(a, 0); return v >= 128 ? v - 256 : v; }],
    ['__shape_i16', 1, (a) => { const v = n(a, 0); return v >= 32768 ? v - 65536 : v; }],
    ['__shape_i32', 1, (a) => { const v = n(a, 0); return v >= 0x8000_0000 ? v - 0x1_0000_0000 : v; }],
    ['__shape_i64', 1, (a) => { const v = n(a, 0); return v >= 2 ** 63 ? Number(BigInt(v) - (1n << 64n)) : v; }],

    ['i2f', 1, (a) => f(a, 0)],
    ['f2i', 1, (a) => { const x = f(a, 0); return Number.isNaN(x) ? 0 : Math.trunc(x); }],
    ['fneg', 1, (a) => -f(a, 0)],
    ['fabs', 1, (a) => Math.abs(f(a, 0))],
    ['fsqrt', 1, (a) => Math.sqrt(f(a, 0))],
    ['fsin', 1, (a) => Math.sin(f(a, 0))],
    ['fcos', 1, (a) => Math.cos(f(a, 0))],
    ['ftan', 1, (a) => Math.tan(f(a, 0))],
    ['fexp', 1, (a) => Math.exp(f(a, 0))],
    ['flog', 1, (a) => Math.log(f(a, 0))],
    ['fpow', 2, (a) => Math.pow(f(a, 0), f(a, 1))],
    ['fceil', 1, (a) => Math.ceil(f(a, 0))],
    ['ffloor', 1, (a) => Math.floor(f(a, 0))],
    // f64.nearest: halves round to the even neighbour, like the seed VM.
    ['fround', 1, (a) => {
      const x = f(a, 0);
      if (!Number.isFinite(x)) return x;
      const r = Math.round(x);
      return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
    }],
  ];

  for (const [name, arity, impl] of TABLE) {
    builtins.set(name, {
      type: 'builtin',
      call: (args: unknown[], line: number) => {
        if (args.length !== arity) throw new SdevError(`${name}() takes ${arity} argument${arity === 1 ? '' : 's'}, got ${args.length}`, line);
        return impl(args, line);
      },
    } as SdevFunction);
  }
}

/** Every name this module registers (used by the parity test and the IDE). */
export const LOWLEVEL_BUILTIN_NAMES = [
  'peek8', 'peek16', 'peek32', 'peek64', 'poke8', 'poke16', 'poke32', 'poke64', 'barrier', 'asm', 'ram_take',
  'bit_and', 'bit_or', 'bit_xor', 'bit_not', 'bit_shl', 'bit_shr', 'sysreg_read', 'sysreg_write', 'link_addr',
  'interrupts_on', 'interrupts_off', 'irq_enable', 'irq_disable', 'irq_trigger', 'timer_irq', 'timer_freq',
  'timer_now', 'timer_start', 'timer_stop', 'wait_for_interrupt',
  'task_spawn', 'task_yield', 'task_join', 'task_done', 'task_id', 'tasks_preempt',
  'atomic_load', 'atomic_store', 'atomic_add', 'atomic_swap', 'atomic_cas', 'lock_try', 'lock_acquire', 'lock_release',
  'arena_at', 'arena_new', 'arena_alloc_aligned', 'arena_alloc', 'arena_mark', 'arena_rewind', 'arena_reset',
  'arena_used', 'arena_left', 'pool_new', 'pool_at', 'pool_alloc', 'pool_owns', 'pool_free', 'pool_used',
  'pool_left', 'pool_block_size', 'bytes_copy', 'bytes_fill', 'bytes_equal',
  'c_mock', 'c_fn', 'c_call', 'c_export', 'c_string', 'c_text',
  '__shape_i8', '__shape_i16', '__shape_i32', '__shape_i64',
  'i2f', 'f2i', 'fneg', 'fabs', 'fsqrt', 'fsin', 'fcos', 'ftan', 'fexp', 'flog', 'fpow', 'fceil', 'ffloor', 'fround',
];
