// SDEV → AArch64 (ARM64) assembly for freestanding / bare-metal targets.
//
// Emits a GNU-syntax `.s` file that, assembled together with
// `runtime-aarch64.s` and linked with a linker script (default:
// `aarch64-virt.ld`, QEMU's `virt` board), boots with no operating system
// and no C library. `say` writes to the board's PL011 serial port.
//
// Covered: integers (decimal, hex, binary), + - * / %, comparisons,
// and/or/not, set, if/else, while, for each, break/continue, functions,
// recursion, function values, text and lists, and the intrinsics below.
// Floats, tomes, objects, closures and attempt/throw are compile errors that
// name the construct, never silently different behaviour.
//
// Text and lists live on a heap (the runtime's zeroed bump allocator; nothing
// is ever freed). Their builtins — concat, str, chr, ord, length, substr,
// find, contains, upper, lower, trim, replace, split, join, int, range, sum,
// mklist — are written in SDEV in prelude-aarch64.sdev, compiled with every
// program. List indexing is bounds-checked: a bad index stops the machine
// with "sdev: index N is out of range". Value kinds (text, list, number) are
// decided statically exactly as in the x86-64 backend (typeOf in
// codegen-x64.mjs).
//
// Hardware intrinsics (same names as lang/stdlib/v2/hw.sdev, which simulates
// them on every hosted runtime; here they become real instructions):
//   peek8/16/32/64(addr)        volatile load (ldrb/ldrh/ldr w/ldr x)
//   poke8/16/32/64(addr, v)     volatile store
//   barrier()                   dsb sy + isb
//   asm("instr; instr")         instructions copied verbatim
//
// Interrupts and the timer (same names as lang/stdlib/v2/irq.sdev):
//   interrupts_on() / interrupts_off()   unmask / mask IRQs on this core
//   wait_for_interrupt()        sleep until an interrupt arrives (wfi)
//   irq_enable(id) / irq_disable(id)     GIC: route an interrupt to us or not
//   irq_trigger(id)             raise software interrupt id (0..15; always enabled on GICv2)
//   timer_irq()                 interrupt id of the core's timer (30)
//   timer_start(ticks)          fire the timer interrupt in `ticks` counts
//   timer_stop()                stop it (and clear a pending tick)
//   timer_now()                 counter value; timer_freq(): counts per second
//
// Tasks (same names as lang/stdlib/v2/tasks.sdev):
//   task_spawn(ref worker, arg) start `to worker with arg` as a task → id
//   task_yield()                let another ready task run
//   task_join(id)               wait for a task to finish → its result
//   task_done(id)               1 once it has finished; task_id(): who am I
//   tasks_preempt(ticks)        switch tasks every `ticks` timer counts
//                               (0: only when they yield); the scheduler then
//                               owns the timer interrupt
// Up to 7 tasks besides the main program, 16 KiB of stack each.
//
// Atomics and locks on 32-bit words (same names as lang/stdlib/v2/atomic.sdev):
//   atomic_load(addr)  atomic_store(addr, v)      acquire / release ordering
//   atomic_add(addr, n) → the new value   atomic_swap(addr, v) → the old value
//   atomic_cas(addr, expected, new) → 1 if it was `expected` and is now `new`
//   lock_acquire(addr) (yields while held)  lock_try(addr) → 1/0  lock_release(addr)
// Values read back are zero-extended, like peek32.
//
// A program receives interrupts by defining `to on_interrupt with id`; the
// runtime acknowledges each one at the GIC, calls it, then returns to the
// interrupted code. A timer keeps interrupting until the handler restarts or
// stops it, as on the hardware. A program without on_interrupt has each
// interrupt that arrives switched off at the GIC instead.
//
// Function values: `ref f` is f's code address and `call v(args)` calls it.
//
// Calling convention (our own, mirrors the x86-64 backend): arguments are
// pushed right→left in 16-byte slots, so argument i lives at [x29, #16+16*i]
// once the callee has pushed its frame record. The result is returned in x0.
// The caller pops the arguments. sp stays 16-byte aligned at all times.
// A callee reads and writes its parameters in those slots; its busiest
// variables (and the main program's, when no function reads them) live in
// x19..x28, which it saves in its frame like C code does, so calls, C code and
// task switches all keep them. scripts/bench-native-baremetal.mjs measures the
// result.

//
// The lowering itself is shared with the RISC-V backend (codegen-baremetal.mjs);
// this file is the ARM64 machine: registers, instructions and intrinsics.

import { generateAsmBaremetal, HW_INTRINSICS } from './codegen-baremetal.mjs';

export { HW_INTRINSICS };

const R = ['x0', 'x1', 'x2', 'x3', 'x4', 'x5'];
const CMP = { is: 'eq', isnot: 'ne', '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge' };
const INV = { eq: 'ne', ne: 'eq', lt: 'ge', ge: 'lt', gt: 'le', le: 'gt' };
// After fcmp: true conditions, and their inverses, that treat an unordered
// (NaN) comparison as false — except `is not`, which it makes true.
const FCC = { '<': 'mi', '>': 'gt', '<=': 'ls', '>=': 'ge', is: 'eq', isnot: 'ne' };
const FINV = { '<': 'pl', '>': 'le', '<=': 'hi', '>=': 'lt', is: 'ne', isnot: 'eq' };
const FOP = { '+': 'fadd', '-': 'fsub', '*': 'fmul', '/': 'fdiv' };
const FUN = { fneg: 'fneg', fabs: 'fabs', fsqrt: 'fsqrt', ffloor: 'frintm', fceil: 'frintp', fround: 'frintn' };
// add/sub/cmp/cmn take a 12-bit unsigned immediate.
const imm12 = (v) => Number.isInteger(v) && v > -4096 && v < 4096;

// A frame slot at x29 + off: ldur/stur reach -256..255, ldr/str (scaled)
// positive multiples of 8 up to 32760 — far enough for any argument.
function frameMem(em, op, reg, off) {
  if (off >= -256 && off < 256) em.I(`${op === 'ldr' ? 'ldur' : 'stur'} ${reg}, [x29, #${off}]`);
  else if (off > 0) em.I(`${op} ${reg}, [x29, #${off}]`);
  else {                               // a deep local: through the scratch x17
    em.I(`sub x17, x29, #${-off}`);
    em.I(`${op} ${reg}, [x17]`);
  }
}

// Intrinsic bodies. Arguments arrive as the frontend places them: one in x0,
// several in x1, x2, x3. Each body leaves the result in x0.
const LOAD = { peek8: 'ldrb', peek16: 'ldrh', peek32: 'ldr', peek64: 'ldr' };
const MEM_SIZE = { 8: 1, 16: 2, 32: 4, 64: 8 };
const STORE = { poke8: 'strb', poke16: 'strh', poke32: 'str', poke64: 'str' };
const BODY = {
  barrier: () => ['dsb sy', 'isb', 'mov x0, #0'],
  // Atomic read-modify-write on a 32-bit word; `retry` reruns the exclusive pair.
  atomic_load: () => ['ldar w0, [x0]'],
  atomic_store: () => ['stlr w2, [x1]', 'mov x0, #0'],
  atomic_add: (retry) => [`${retry}:`, 'ldaxr w0, [x1]', 'add w0, w0, w2', 'stlxr w3, w0, [x1]', `cbnz w3, ${retry}`],
  atomic_swap: (retry) => [`${retry}:`, 'ldaxr w0, [x1]', 'stlxr w3, w2, [x1]', `cbnz w3, ${retry}`],
  atomic_cas: (retry, fail, done) => [
    `${retry}:`, 'ldaxr w0, [x1]', 'cmp w0, w2', `b.ne ${fail}`, 'stlxr w5, w3, [x1]', `cbnz w5, ${retry}`,
    'mov x0, #1', `b ${done}`, `${fail}:`, 'clrex', 'mov x0, #0', `${done}:`,
  ],
  interrupts_on: () => ['msr daifclr, #2', 'isb', 'mov x0, #0'],
  interrupts_off: () => ['msr daifset, #2', 'isb', 'mov x0, #0'],
  wait_for_interrupt: () => ['wfi', 'mov x0, #0'],
  timer_irq: () => ['mov x0, #30'],
  timer_start: () => ['msr cntp_tval_el0, x0', 'mov x0, #1', 'msr cntp_ctl_el0, x0', 'isb', 'mov x0, #0'],
  timer_stop: () => ['msr cntp_ctl_el0, xzr', 'isb', 'mov x0, #0'],
  timer_now: () => ['isb', 'mrs x0, cntpct_el0'],
  timer_freq: () => ['mrs x0, cntfrq_el0'],
  // Two's-complement bit operations on the 64-bit value (shift counts 0..63).
  bit_and: () => ['and x0, x1, x2'],
  bit_or: () => ['orr x0, x1, x2'],
  bit_xor: () => ['eor x0, x1, x2'],
  bit_not: () => ['mvn x0, x0'],
  bit_shl: () => ['lsl x0, x1, x2'],
  bit_shr: () => ['lsr x0, x1, x2'],
  task_yield: () => ['svc #0', 'mov x0, #0'],
  task_id: () => ['adrp x1, sdev_task_cur', 'add x1, x1, :lo12:sdev_task_cur', 'ldr x0, [x1]'],
};
// Intrinsics implemented by a runtime routine taking x0.
const RUNTIME_CALL = { __halt: 'sdev_halt' };

const INTRINSICS = {
  peek8: 1, peek16: 1, peek32: 1, peek64: 1, poke8: 2, poke16: 2, poke32: 2, poke64: 2,
  barrier: 0, asm: 1,
  interrupts_on: 0, interrupts_off: 0, wait_for_interrupt: 0,
  irq_enable: 1, irq_disable: 1, irq_trigger: 1,
  timer_irq: 0, timer_start: 1, timer_stop: 0, timer_now: 0, timer_freq: 0,
  task_spawn: 2, task_yield: 0, task_join: 1, task_done: 1, task_id: 0, tasks_preempt: 1,
  atomic_load: 1, atomic_store: 2, atomic_add: 2, atomic_swap: 2, atomic_cas: 3,
  lock_acquire: 1, lock_release: 1, lock_try: 1,
  ram_take: 1, __alloc: 1, __halt: 1,
  bit_and: 2, bit_or: 2, bit_xor: 2, bit_not: 1, bit_shl: 2, bit_shr: 2,
  sysreg_read: 1, sysreg_write: 2, link_addr: 1,
};

// Intrinsics served by the runtime written in SDEV: name → its function.
const SDEV_CALL = {
  irq_enable: '__rt_irq_enable', irq_disable: '__rt_irq_disable', irq_trigger: '__rt_irq_trigger',
  task_spawn: '__rt_task_spawn', task_join: '__rt_task_join', task_done: '__rt_task_done',
  tasks_preempt: '__rt_tasks_preempt',
  lock_acquire: '__rt_lock_acquire', lock_release: '__rt_lock_release', lock_try: '__rt_lock_try',
  ram_take: '__rt_alloc', __alloc: '__rt_alloc',
};

export const AARCH64 = {
  name: 'aarch64',
  comment: '//',
  align: '.p2align 2',
  asmExample: 'wfi',
  sysregExample: 'cntfrq_el0',
  INTRINSICS,
  SDEV_CALL,
  RUNTIME_SDEV: 'runtime-aarch64.sdev',
  sysregRead(em, name) { em.I(`mrs x0, ${name}`); },
  sysregWrite(em, name) { em.I(`msr ${name}, x0`); em.I('isb'); em.I('mov x0, #0'); },
  linkAddr(em, label) { em.I(`adrp x0, ${label}`); em.I(`ldr x0, [x0, :lo12:${label}]`); },
  push(em, r) { em.I(`str ${R[r]}, [sp, #-16]!`); },
  pop(em, r) { em.I(`ldr ${R[r]}, [sp], #16`); },
  mov(em, d, s) { em.I(`mov ${R[d]}, ${R[s]}`); },
  // Any 64-bit constant with movz/movk (no literal pools).
  imm(em, v, r = 0) {
    const u = BigInt.asUintN(64, BigInt(v));
    if (u === 0n) { em.I(`mov ${R[r]}, #0`); return; }
    if (u >= 0xffff_ffff_ffff_0000n) { em.I(`movn ${R[r]}, #${Number(~u & 0xffffn)}`); return; }
    let first = true;
    for (let sh = 0; sh < 64; sh += 16) {
      const part = Number((u >> BigInt(sh)) & 0xffffn);
      if (part === 0) continue;
      em.I(`${first ? 'movz' : 'movk'} ${R[r]}, #${part}, lsl #${sh}`);
      first = false;
    }
  },
  addr(em, r, label) {
    em.I(`adrp ${R[r]}, ${label}`);
    em.I(`add ${R[r]}, ${R[r]}, :lo12:${label}`);
  },
  // Locals and arguments live at x29 + off (the frontend picks off).
  // A variable's home is a frame offset or a callee-saved register.
  R,
  CALLEE_SAVED: ['x19', 'x20', 'x21', 'x22', 'x23', 'x24', 'x25', 'x26', 'x27', 'x28'],
  loadLocal(em, home, r = 0) {
    if (typeof home === 'string') { if (home !== R[r]) em.I(`mov ${R[r]}, ${home}`); return; }
    frameMem(em, 'ldr', R[r], home);
  },
  storeLocal(em, home, r = 0) {
    if (typeof home === 'string') { if (home !== R[r]) em.I(`mov ${home}, ${R[r]}`); return; }
    frameMem(em, 'str', R[r], home);
  },
  zero(em, home) {
    if (typeof home === 'string') em.I(`mov ${home}, #0`);
    else frameMem(em, 'str', 'xzr', home);
  },
  // Make the last instruction, if it only computes x0, compute `reg` instead.
  retarget(em, reg) {
    const last = em.lines[em.lines.length - 1];
    const m = /^    (add|sub|mul|sdiv|msub|neg|cset|csel|cneg|eor|ldr|ldur|ldrb|ldrh|mov|movz|movn) ([xw])0, /.exec(last);
    if (!m) return false;
    if (m[1] === 'movz' && /^    movz x0, /.test(em.lines[em.lines.length - 2] || '')) return false;
    em.lines[em.lines.length - 1] = last.replace(`${m[2]}0, `, `${m[2]}${reg.slice(1)}, `);
    return true;
  },
  saveReg(em, reg, off) { frameMem(em, 'str', reg, off); },
  restoreReg(em, reg, off) { frameMem(em, 'ldr', reg, off); },
  loadGlobal(em, label, r = 0) { this.addr(em, r, label); em.I(`ldr ${R[r]}, [${R[r]}]`); },
  storeGlobal(em, label) { this.addr(em, 1, label); em.I('str x0, [x1]'); },
  load(em) { em.I('ldr x0, [x0]'); },
  storeTo(em, v, a) { em.I(`str ${R[v]}, [${R[a]}]`); },
  storeListItem(em, i) {
    em.I('ldr x1, [sp]');
    em.I(`str x0, [x1, #${8 + 8 * i}]`);
  },
  call(em, label) { em.I(`bl ${label}`); },
  callR0(em) { em.I('mov x16, x0'); em.I('blr x16'); },
  drop(em, n) { em.I(`add sp, sp, #${16 * n}`); },
  reserve(em, n) { em.I(`sub sp, sp, #${16 * n}`); },
  storeArg(em, reg, i) { em.I(`str ${reg}, [sp, #${16 * i}]`); },
  jump(em, l) { em.I(`b ${l}`); },
  beqz(em, l) { em.I(`cbz x0, ${l}`); },
  bnez(em, l) { em.I(`cbnz x0, ${l}`); },
  neg(em) { em.I('neg x0, x0'); },
  not(em) { em.I('cmp x0, #0'); em.I('cset x0, eq'); },
  bool(em) { em.I('cmp x0, #0'); em.I('cset x0, ne'); },
  xor1(em) { em.I('eor x0, x0, #1'); },
  abs(em) { em.I('cmp x0, #0'); em.I('cneg x0, x0, lt'); },
  minmax(em, isMin) { em.I('cmp x1, x0'); em.I(`csel x0, x1, x0, ${isMin ? 'lt' : 'gt'}`); },
  // R0 = R0 op v without loading v, when the instruction can hold it.
  immOk(op, v) {
    return imm12(v) && (op === '+' || op === '-' || CMP[op] !== undefined);
  },
  binopImm(em, op, v, a = 'x0') {
    if (op === '+' || op === '-') {
      const add = (op === '+') === (v >= 0);
      em.I(`${add ? 'add' : 'sub'} x0, ${a}, #${Math.abs(v)}`);
      return;
    }
    em.I(v >= 0 ? `cmp ${a}, #${v}` : `cmn ${a}, #${-v}`);
    em.I(`cset x0, ${CMP[op]}`);
  },
  // Jump to `label` when (R0 op R1) — or (R0 op v) — is `ifTrue`.
  branchImmOk(op, v) { return imm12(v); },
  branch(em, op, label, ifTrue, v, a = 'x0', b = 'x1') {
    if (v === undefined) em.I(`cmp ${a}, ${b}`);
    else em.I(v >= 0 ? `cmp ${a}, #${v}` : `cmn ${a}, #${-v}`);
    em.I(`b.${ifTrue ? CMP[op] : INV[CMP[op]]} ${label}`);
  },
  // R0 = a op b (a and b default to R0 and R1).
  binop(em, op, a = 'x0', b = 'x1') {
    switch (op) {
      case '+': em.I(`add x0, ${a}, ${b}`); return true;
      case '-': em.I(`sub x0, ${a}, ${b}`); return true;
      case '*': em.I(`mul x0, ${a}, ${b}`); return true;
      case '/': em.I(`sdiv x0, ${a}, ${b}`); return true;
      case '%': em.I(`sdiv x2, ${a}, ${b}`); em.I(`msub x0, x2, ${b}, ${a}`); return true;
    }
    if (!CMP[op]) return false;
    em.I(`cmp ${a}, ${b}`);
    em.I(`cset x0, ${CMP[op]}`);
    return true;
  },
  // List a, index b (registers; default R0, R1): bounds check, then R0 = the
  // element's address (elementAddr) or its value (loadElement).
  boundsCheck(em, faultLabel, a, b) {
    const ok = em.gensym('inrange');
    em.I(`ldr x2, [${a}]`);
    em.I(`cmp ${b}, x2`);
    em.I(`b.lo ${ok}`);                 // unsigned: negative indexes fail too
    em.I(`str ${b}, [sp, #-16]!`);
    em.I(`bl ${faultLabel}`);
    em.label(ok);
  },
  elementAddr(em, faultLabel, a = 'x0', b = 'x1') {
    this.boundsCheck(em, faultLabel, a, b);
    em.I(`add x2, ${a}, #8`);           // (b may be x0)
    em.I(`add x0, x2, ${b}, lsl #3`);
  },
  loadElement(em, faultLabel, a = 'x0', b = 'x1') {
    this.boundsCheck(em, faultLabel, a, b);
    em.I(`add x2, ${a}, #8`);           // (b may be x0)
    em.I(`ldr x0, [x2, ${b}, lsl #3]`);
  },
  pushReg(em, reg) { em.I(`str ${reg}, [sp, #-16]!`); },
  frame(em, slots) {
    em.I('stp x29, x30, [sp, #-16]!');
    em.I('mov x29, sp');
    em.I(`sub sp, sp, #${(8 * slots + 15) & ~15}`);
  },
  unframe(em) {
    em.I('mov sp, x29');
    em.I('ldp x29, x30, [sp], #16');
    em.I('ret');
  },
  // C call (AAPCS64): arguments in x0..x7, result in x0. The C code keeps
  // x19..x29 and sp; our values all live on the stack, so nothing else to save.
  cCall(em, n) {
    for (let i = n - 1; i >= 0; i--) em.I(`ldr x${i}, [sp], #16`);
    em.I('ldr x9, [sp], #16');
    em.I('blr x9');
  },
  // C entry: take x0..x7 and call the SDEV function with them on the stack.
  cEntry(em, target, n) {
    em.I('stp x29, x30, [sp, #-16]!');
    em.I('mov x29, sp');
    for (let i = n - 1; i >= 0; i--) em.I(`str x${i}, [sp, #-16]!`);
    em.I(`bl ${target}`);
    em.I('mov sp, x29');
    em.I('ldp x29, x30, [sp], #16');
    em.I('ret');
  },
  // ---- floats: double bits in x registers, d0/d1 for one instruction ----
  fbinop(em, op, a, b) {
    em.I(`fmov d0, ${a}`);
    em.I(`fmov d1, ${b}`);
    em.I(`${FOP[op]} d0, d0, d1`);
    em.I('fmov x0, d0');
  },
  fcompare(em, op, a, b) {
    em.I(`fmov d0, ${a}`);
    em.I(`fmov d1, ${b}`);
    em.I('fcmp d0, d1');
    em.I(`cset x0, ${FCC[op]}`);
  },
  fbranch(em, op, label, ifTrue, a, b) {
    em.I(`fmov d0, ${a}`);
    em.I(`fmov d1, ${b}`);
    em.I('fcmp d0, d1');
    em.I(`b.${(ifTrue ? FCC : FINV)[op]} ${label}`);
  },
  // R0 = f(R0): the float builtins that are one instruction, and conversions
  // (f2i truncates toward zero and saturates; NaN gives 0).
  fUnary(em, name) {
    if (name === 'i2f') { em.I('scvtf d0, x0'); em.I('fmov x0, d0'); return; }
    em.I('fmov d0, x0');
    if (name === 'f2i') { em.I('fcvtzs x0, d0'); return; }
    em.I(`${FUN[name]} d0, d0`);
    em.I('fmov x0, d0');
  },
  fbyte(em) {                        // R0 = byte R1 of R0
    em.I('lsl x1, x1, #3');
    em.I('lsr x0, x0, x1');
    em.I('and x0, x0, #255');
  },
  ZERO: 'xzr',
  ZERO_RESULT: 'mov x0, #0',
  // ldr/str take an unsigned offset scaled by the access size.
  memOffsetOk(name, off) {
    const size = MEM_SIZE[name.slice(4)];
    return off >= 0 && off % size === 0 && off / size < 4096;
  },
  loadAt(em, name, base, off) {
    em.I(`${LOAD[name]} ${name === 'peek64' ? 'x0' : 'w0'}, [${base}${off ? `, #${off}` : ''}]`);
  },
  storeAt(em, name, base, off, val) {
    const v = name === 'poke64' ? val : val.replace(/^x/, 'w');
    em.I(`${STORE[name]} ${v}, [${base}${off ? `, #${off}` : ''}]`);
  },
  intrinsic(em, name) {
    if (LOAD[name]) {
      em.I(`${LOAD[name]} ${name === 'peek64' ? 'x0' : 'w0'}, [x0]`);
      return;
    }
    if (STORE[name]) {
      em.I(`${STORE[name]} ${name === 'poke64' ? 'x2' : 'w2'}, [x1]`);
      em.I('mov x0, #0');
      return;
    }
    if (RUNTIME_CALL[name]) { em.I(`bl ${RUNTIME_CALL[name]}`); return; }
    const body = BODY[name];
    if (!body) throw new Error(`native aarch64: unknown intrinsic ${name}`);
    for (const l of body(em.gensym('aretry'), em.gensym('afail'), em.gensym('adone'))) {
      if (l.endsWith(':')) em.L(l); else em.I(l);
    }
  },
};

/** Compile v2 source to AArch64 assembly for a freestanding target. */
export function generateAsmAarch64(source, opts = {}) {
  return generateAsmBaremetal(source, AARCH64, opts);
}
