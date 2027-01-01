// SDEV → RISC-V (RV64IMAFD) assembly for freestanding / bare-metal targets.
//
// Emits a GNU-syntax `.s` file that, assembled together with
// `runtime-riscv64.s` and linked with a linker script (default:
// `riscv64-virt.ld`, QEMU's `virt` board), boots in machine mode with no
// firmware, no operating system and no C library. `say` writes to the
// board's 16550 serial port.
//
// The language covered is the ARM64 backend's (the lowering is shared:
// codegen-baremetal.mjs): integers, text, lists, functions, recursion,
// function values, loops, and the bounds-checked heap the SDEV prelude
// (prelude-aarch64.sdev) builds text and lists on.
//
// Hardware intrinsics (same names as lang/stdlib/v2/hw.sdev and atomic.sdev):
//   peek8/16/32/64(addr)        volatile load (lbu/lhu/lwu/ld)
//   poke8/16/32/64(addr, v)     volatile store (sb/sh/sw/sd)
//   barrier()                   fence iorw, iorw
//   asm("instr; instr")         instructions copied verbatim
//   timer_now() / timer_freq()  the `time` counter (rdtime) and its rate
//   atomic_load/store/add/swap/cas, lock_acquire/try/release  on 32-bit
//                               words: AMOs and lr.w/sc.w, results zero-extended
//
// Interrupts and the timer (same names and ids as the ARM64 target and
// lang/stdlib/v2/irq.sdev; see runtime-riscv64.s):
//   interrupts_on() / interrupts_off()   mstatus.MIE
//   wait_for_interrupt()        wfi
//   irq_enable(id) / irq_disable(id)     0..15 always on, 30 the timer (mie.MTIE),
//                               32 + n PLIC source n
//   irq_trigger(id)             software interrupt id 0..15
//   timer_irq() → 30, timer_start(ticks), timer_stop()   CLINT mtimecmp
// A program receives them by defining `to on_interrupt with id`.
//
// Tasks (same names as lang/stdlib/v2/tasks.sdev): task_spawn, task_yield
// (ecall), task_join, task_done, task_id, tasks_preempt — the runtime's
// round-robin scheduler, up to 7 tasks besides the main program.
//
// Registers: a0 is the accumulator, a1..a5 and t0..t2 scratch, s0 the frame
// pointer, ra the return address (saved in every frame). Arguments, locals
// and results follow the shared convention described in codegen-baremetal.mjs.

import { generateAsmBaremetal } from './codegen-baremetal.mjs';

const R = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'];
const fits12 = (n) => n >= -2048 && n <= 2047;

const LOAD = { peek8: 'lbu', peek16: 'lhu', peek32: 'lwu', peek64: 'ld' };
const FOP = { '+': 'fadd.d', '-': 'fsub.d', '*': 'fmul.d', '/': 'fdiv.d' };
const FCMP = {
  '<': ['flt.d', 'ft0', 'ft1'], '>': ['flt.d', 'ft1', 'ft0'], '<=': ['fle.d', 'ft0', 'ft1'],
  '>=': ['fle.d', 'ft1', 'ft0'], is: ['feq.d', 'ft0', 'ft1'], isnot: ['feq.d', 'ft0', 'ft1'],
};
const FUN = { fneg: 'fneg.d', fabs: 'fabs.d', fsqrt: 'fsqrt.d' };
const ROUND = { ffloor: 'rdn', fceil: 'rup', fround: 'rne' };
const STORE = { poke8: 'sb', poke16: 'sh', poke32: 'sw', poke64: 'sd' };
const ZEXT32 = ['slli a0, a0, 32', 'srli a0, a0, 32'];
// Intrinsic bodies. Arguments arrive as the frontend places them: one in a0,
// several in a1, a2, a3. Each body leaves the result in a0.
const BODY = {
  barrier: () => ['fence iorw, iorw', 'li a0, 0'],
  timer_now: () => ['rdtime a0'],
  timer_freq: () => ['lla a0, sdev_timer_hz', 'ld a0, 0(a0)'],
  atomic_load: () => ['fence rw, rw', 'lwu a0, 0(a0)', 'fence r, rw'],
  atomic_store: () => ['fence rw, w', 'sw a2, 0(a1)', 'li a0, 0'],
  atomic_add: () => ['amoadd.w.aqrl a0, a2, (a1)', 'addw a0, a0, a2', ...ZEXT32],
  atomic_swap: () => ['amoswap.w.aqrl a0, a2, (a1)', ...ZEXT32],
  // lr.w sign-extends what it reads, so compare against the sign-extended
  // low word of `expected` (the ARM64 backend compares w registers).
  atomic_cas: (retry, fail, done) => [
    'sext.w a2, a2', `${retry}:`, 'lr.w.aqrl a0, (a1)', `bne a0, a2, ${fail}`,
    'sc.w.aqrl a4, a3, (a1)', `bnez a4, ${retry}`, 'li a0, 1', `j ${done}`,
    `${fail}:`, 'li a0, 0', `${done}:`,
  ],
};
// Two's-complement bit operations on the 64-bit value (shift counts 0..63).
BODY.bit_and = () => ['and a0, a1, a2'];
BODY.bit_or = () => ['or a0, a1, a2'];
BODY.bit_xor = () => ['xor a0, a1, a2'];
BODY.bit_not = () => ['not a0, a0'];
BODY.bit_shl = () => ['sll a0, a1, a2'];
BODY.bit_shr = () => ['srl a0, a1, a2'];
BODY.interrupts_on = () => ['csrsi mstatus, 8', 'li a0, 0'];
BODY.interrupts_off = () => ['csrci mstatus, 8', 'li a0, 0'];
BODY.wait_for_interrupt = () => ['wfi', 'li a0, 0'];
BODY.timer_irq = () => ['li a0, 30'];
BODY.task_yield = () => ['ecall', 'li a0, 0'];
BODY.task_id = () => ['lla a1, sdev_task_cur', 'ld a0, 0(a1)'];

// Intrinsics implemented by a runtime routine taking a0.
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
  timer_start: '__rt_timer_start', timer_stop: '__rt_timer_stop',
  task_spawn: '__rt_task_spawn', task_join: '__rt_task_join', task_done: '__rt_task_done',
  tasks_preempt: '__rt_tasks_preempt',
  lock_acquire: '__rt_lock_acquire', lock_release: '__rt_lock_release', lock_try: '__rt_lock_try',
  ram_take: '__rt_alloc', __alloc: '__rt_alloc',
};

// Memory access at base + off, for offsets beyond the 12-bit immediate too.
function mem(em, op, reg, off, base) {
  if (fits12(off)) { em.I(`${op} ${reg}, ${off}(${base})`); return; }
  em.I(`li t0, ${off}`);
  em.I(`add t0, t0, ${base}`);
  em.I(`${op} ${reg}, 0(t0)`);
}

// op → the branch taken when it holds: [instruction, first, second] with 0 = a0
// and 1 = the other operand.
const BRANCH = {
  is: ['beq', 0, 1], isnot: ['bne', 0, 1], '<': ['blt', 0, 1], '>=': ['bge', 0, 1],
  '>': ['blt', 1, 0], '<=': ['bge', 1, 0],
};
const INV_OP = { is: 'isnot', isnot: 'is', '<': '>=', '>=': '<', '>': '<=', '<=': '>' };

export const RISCV64 = {
  name: 'riscv64',
  comment: '#',
  align: '.p2align 2',
  asmExample: 'wfi',
  sysregExample: 'mstatus',
  INTRINSICS,
  SDEV_CALL,
  RUNTIME_SDEV: 'runtime-riscv64.sdev',
  // The trap entry restarts the timer for the next time slice.
  RUNTIME_EXPORTS: { sdev_timer_start: '__rt_timer_start' },
  sysregRead(em, name) { em.I(`csrr a0, ${name}`); },
  sysregWrite(em, name) { em.I(`csrw ${name}, a0`); em.I('li a0, 0'); },
  linkAddr(em, label) { em.I(`lla a0, ${label}`); em.I('ld a0, 0(a0)'); },
  push(em, r) { em.I('addi sp, sp, -16'); em.I(`sd ${R[r]}, 0(sp)`); },
  pop(em, r) { em.I(`ld ${R[r]}, 0(sp)`); em.I('addi sp, sp, 16'); },
  mov(em, d, s) { em.I(`mv ${R[d]}, ${R[s]}`); },
  // ---- floats: double bits in x registers, ft0..ft2 for one operation ----
  fbinop(em, op, a, b) {
    em.I(`fmv.d.x ft0, ${a}`);
    em.I(`fmv.d.x ft1, ${b}`);
    em.I(`${FOP[op]} ft0, ft0, ft1`);
    em.I('fmv.x.d a0, ft0');
  },
  // t0 = (a op b), false for NaN; `is not` comes back as feq, to invert.
  fcmpTo(em, op, a, b) {
    em.I(`fmv.d.x ft0, ${a}`);
    em.I(`fmv.d.x ft1, ${b}`);
    const [ins, x, y] = FCMP[op];
    em.I(`${ins} t0, ${x}, ${y}`);
  },
  fcompare(em, op, a, b) {
    this.fcmpTo(em, op, a, b);
    em.I(op === 'isnot' ? 'xori a0, t0, 1' : 'mv a0, t0');
  },
  fbranch(em, op, label, ifTrue, a, b) {
    this.fcmpTo(em, op, a, b);
    em.I(`${ifTrue !== (op === 'isnot') ? 'bnez' : 'beqz'} t0, ${label}`);
  },
  // R0 = f(R0). f2i truncates toward zero and saturates, NaN gives 0 (as on
  // ARM64). Without Zfa there is no round-to-integral: values below 2^52
  // convert through an integer in the wanted rounding mode and keep their
  // sign; larger ones, infinities and NaN are already whole.
  fUnary(em, name) {
    if (name === 'i2f') { em.I('fcvt.d.l ft0, a0'); em.I('fmv.x.d a0, ft0'); return; }
    em.I('fmv.d.x ft0, a0');
    if (name === 'f2i') {
      em.I('fcvt.l.d a0, ft0, rtz');
      em.I('feq.d t0, ft0, ft0');
      em.I('neg t0, t0');
      em.I('and a0, a0, t0');
      return;
    }
    if (ROUND[name]) {
      const skip = em.gensym('fround');
      em.I('fabs.d ft1, ft0');
      em.I('li t0, 0x4330000000000000');
      em.I('fmv.d.x ft2, t0');
      em.I('flt.d t0, ft1, ft2');
      em.I(`beqz t0, ${skip}`);
      em.I(`fcvt.l.d t0, ft0, ${ROUND[name]}`);
      em.I('fcvt.d.l ft1, t0');
      em.I('fsgnj.d ft0, ft1, ft0');
      em.label(skip);
    } else {
      em.I(`${FUN[name]} ft0, ft0`);
    }
    em.I('fmv.x.d a0, ft0');
  },
  fbyte(em) {                        // R0 = byte R1 of R0
    em.I('slli a1, a1, 3');
    em.I('srl a0, a0, a1');
    em.I('andi a0, a0, 255');
  },
  ZERO: 'zero',
  ZERO_RESULT: 'li a0, 0',
  // Loads and stores take a signed 12-bit offset.
  memOffsetOk(name, off) { return off >= -2048 && off < 2048; },
  loadAt(em, name, base, off) { em.I(`${LOAD[name]} a0, ${off}(${base})`); },
  storeAt(em, name, base, off, val) { em.I(`${STORE[name]} ${val}, ${off}(${base})`); },
  imm(em, v, r = 0) { em.I(`li ${R[r]}, ${BigInt.asIntN(64, BigInt(v))}`); },
  addr(em, r, label) { em.I(`lla ${R[r]}, ${label}`); },
  // Locals and arguments live at s0 + off (the frontend picks off).
  // A variable's home is a frame offset or a callee-saved register.
  R,
  CALLEE_SAVED: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11'],
  loadLocal(em, home, r = 0) {
    if (typeof home === 'string') { if (home !== R[r]) em.I(`mv ${R[r]}, ${home}`); return; }
    mem(em, 'ld', R[r], home, 's0');
  },
  storeLocal(em, home, r = 0) {
    if (typeof home === 'string') { if (home !== R[r]) em.I(`mv ${home}, ${R[r]}`); return; }
    mem(em, 'sd', R[r], home, 's0');
  },
  zero(em, home) {
    if (typeof home === 'string') em.I(`li ${home}, 0`);
    else mem(em, 'sd', 'zero', home, 's0');
  },
  // Make the last instruction, if it only computes a0, compute `reg` instead.
  retarget(em, reg) {
    const last = em.lines[em.lines.length - 1];
    if (!/^    (add|addi|sub|mul|div|rem|and|xori|slt|slti|seqz|snez|neg|ld|lbu|lhu|lwu|li|mv|lla) a0, /.test(last)) return false;
    em.lines[em.lines.length - 1] = last.replace(' a0, ', ` ${reg}, `);
    return true;
  },
  saveReg(em, reg, off) { mem(em, 'sd', reg, off, 's0'); },
  restoreReg(em, reg, off) { mem(em, 'ld', reg, off, 's0'); },
  loadGlobal(em, label, r = 0) { em.I(`lla ${R[r]}, ${label}`); em.I(`ld ${R[r]}, 0(${R[r]})`); },
  storeGlobal(em, label) { em.I(`lla a1, ${label}`); em.I('sd a0, 0(a1)'); },
  load(em) { em.I('ld a0, 0(a0)'); },
  storeTo(em, v, a) { em.I(`sd ${R[v]}, 0(${R[a]})`); },
  storeListItem(em, i) {
    em.I('ld a1, 0(sp)');
    mem(em, 'sd', 'a0', 8 + 8 * i, 'a1');
  },
  call(em, label) { em.I(`call ${label}`); },
  callR0(em) { em.I('mv t1, a0'); em.I('jalr t1'); },
  reserve(em, n) { em.I(`addi sp, sp, -${16 * n}`); },
  storeArg(em, reg, i) { em.I(`sd ${reg}, ${16 * i}(sp)`); },
  drop(em, n) {
    if (fits12(16 * n)) em.I(`addi sp, sp, ${16 * n}`);
    else { em.I(`li t0, ${16 * n}`); em.I('add sp, sp, t0'); }
  },
  jump(em, l) { em.I(`j ${l}`); },
  // Conditional branches reach only ±4 KiB: hop over an unconditional jump.
  beqz(em, l) { const s = em.gensym('nz'); em.I(`bnez a0, ${s}`); em.I(`j ${l}`); em.label(s); },
  bnez(em, l) { const s = em.gensym('z'); em.I(`beqz a0, ${s}`); em.I(`j ${l}`); em.label(s); },
  neg(em) { em.I('neg a0, a0'); },
  not(em) { em.I('seqz a0, a0'); },
  bool(em) { em.I('snez a0, a0'); },
  xor1(em) { em.I('xori a0, a0, 1'); },
  abs(em) { em.I('srai t0, a0, 63'); em.I('xor a0, a0, t0'); em.I('sub a0, a0, t0'); },
  minmax(em, isMin) {
    const s = em.gensym('mm');
    em.I(isMin ? `bge a1, a0, ${s}` : `bge a0, a1, ${s}`);
    em.I('mv a0, a1');
    em.label(s);
  },
  // R0 = R0 op v without loading v, when the instruction can hold it.
  immOk(op, v) {
    switch (op) {
      case '+': case '<': return fits12(v);
      case '-': case 'is': case 'isnot': return fits12(-v);
      case '>': case '<=': case '>=': return fits12(v + 1) && fits12(v);
    }
    return false;
  },
  binopImm(em, op, v, a = 'a0') {
    switch (op) {
      case '+': em.I(`addi a0, ${a}, ${v}`); return;
      case '-': em.I(`addi a0, ${a}, ${-v}`); return;
      case 'is': em.I(`addi a0, ${a}, ${-v}`); em.I('seqz a0, a0'); return;
      case 'isnot': em.I(`addi a0, ${a}, ${-v}`); em.I('snez a0, a0'); return;
      case '<': em.I(`slti a0, ${a}, ${v}`); return;
      case '>=': em.I(`slti a0, ${a}, ${v}`); em.I('xori a0, a0, 1'); return;
      case '<=': em.I(`slti a0, ${a}, ${v + 1}`); return;
      case '>': em.I(`slti a0, ${a}, ${v + 1}`); em.I('xori a0, a0, 1'); return;
    }
  },
  // Jump to `label` when (R0 op R1) — or (R0 op 0) — is `ifTrue`.
  branchImmOk(op, v) { return v === 0; },
  branch(em, op, label, ifTrue, v, a = 'a0', b = 'a1') {
    if (v !== undefined) b = 'zero';
    // A direct branch: the assembler (LLVM and GNU alike) turns one that
    // cannot reach into the inverted branch over a `j` by itself.
    const [ins, x, y] = BRANCH[ifTrue ? op : INV_OP[op]];
    em.I(`${ins} ${x === 0 ? a : b}, ${y === 0 ? a : b}, ${label}`);
  },
  // R0 = a op b (a and b default to R0 and R1).
  binop(em, op, a = 'a0', b = 'a1') {
    switch (op) {
      case '+': em.I(`add a0, ${a}, ${b}`); return true;
      case '-': em.I(`sub a0, ${a}, ${b}`); return true;
      case '*': em.I(`mul a0, ${a}, ${b}`); return true;
      // x / 0 is 0 as on ARM64 (RISC-V's div gives -1); x % 0 is x on both.
      case '/': em.I(`seqz t0, ${b}`); em.I(`div a0, ${a}, ${b}`); em.I('addi t0, t0, -1'); em.I('and a0, a0, t0'); return true;
      case '%': em.I(`rem a0, ${a}, ${b}`); return true;
      case 'is': em.I(`sub a0, ${a}, ${b}`); em.I('seqz a0, a0'); return true;
      case 'isnot': em.I(`sub a0, ${a}, ${b}`); em.I('snez a0, a0'); return true;
      case '<': em.I(`slt a0, ${a}, ${b}`); return true;
      case '>': em.I(`slt a0, ${b}, ${a}`); return true;
      case '<=': em.I(`slt a0, ${b}, ${a}`); em.I('xori a0, a0, 1'); return true;
      case '>=': em.I(`slt a0, ${a}, ${b}`); em.I('xori a0, a0, 1'); return true;
    }
    return false;
  },
  // List a, index b (registers; default R0, R1): bounds check, then R0 = the
  // element's address (elementAddr) or its value (loadElement).
  boundsCheck(em, faultLabel, a, b) {
    const ok = em.gensym('inrange');
    em.I(`ld a2, 0(${a})`);
    em.I(`bltu ${b}, a2, ${ok}`);       // unsigned: negative indexes fail too
    em.I('addi sp, sp, -16');
    em.I(`sd ${b}, 0(sp)`);
    em.I(`call ${faultLabel}`);
    em.label(ok);
  },
  elementAddr(em, faultLabel, a = 'a0', b = 'a1') {
    this.boundsCheck(em, faultLabel, a, b);
    em.I(`slli t0, ${b}, 3`);
    em.I(`add a0, ${a}, t0`);
    em.I('addi a0, a0, 8');
  },
  loadElement(em, faultLabel, a = 'a0', b = 'a1') {
    this.boundsCheck(em, faultLabel, a, b);
    em.I(`slli t0, ${b}, 3`);
    em.I(`add a0, ${a}, t0`);
    em.I('ld a0, 8(a0)');
  },
  pushReg(em, reg) { em.I('addi sp, sp, -16'); em.I(`sd ${reg}, 0(sp)`); },
  frame(em, slots) {
    em.I('addi sp, sp, -16');
    em.I('sd ra, 8(sp)');
    em.I('sd s0, 0(sp)');
    em.I('mv s0, sp');
    em.I(`addi sp, sp, -${(8 * slots + 15) & ~15}`);
  },
  unframe(em) {
    em.I('mv sp, s0');
    em.I('ld s0, 0(sp)');
    em.I('ld ra, 8(sp)');
    em.I('addi sp, sp, 16');
    em.I('ret');
  },
  // C call (LP64): arguments in a0..a7, result in a0. The C code keeps
  // s0..s11 and sp; our values all live on the stack, so nothing else to save.
  cCall(em, n) {
    for (let i = n - 1; i >= 0; i--) { em.I(`ld a${i}, 0(sp)`); em.I('addi sp, sp, 16'); }
    em.I('ld t1, 0(sp)');
    em.I('addi sp, sp, 16');
    em.I('jalr t1');
  },
  // C entry: take a0..a7 and call the SDEV function with them on the stack.
  cEntry(em, target, n) {
    this.frame(em, 0);
    for (let i = n - 1; i >= 0; i--) { em.I('addi sp, sp, -16'); em.I(`sd a${i}, 0(sp)`); }
    em.I(`call ${target}`);
    this.unframe(em);
  },
  intrinsic(em, name) {
    if (LOAD[name]) { em.I(`${LOAD[name]} a0, 0(a0)`); return; }
    if (STORE[name]) { em.I(`${STORE[name]} a2, 0(a1)`); em.I('li a0, 0'); return; }
    if (RUNTIME_CALL[name]) { em.I(`call ${RUNTIME_CALL[name]}`); return; }
    const body = BODY[name];
    if (!body) throw new Error(`native riscv64: unknown intrinsic ${name}`);
    for (const l of body(em.gensym('aretry'), em.gensym('afail'), em.gensym('adone'))) {
      if (l.endsWith(':')) em.L(l); else em.I(l);
    }
  },
};

/** Compile v2 source to RISC-V (RV64IMAFD) assembly for a freestanding target. */
export function generateAsmRiscv64(source, opts = {}) {
  return generateAsmBaremetal(source, RISCV64, opts);
}
