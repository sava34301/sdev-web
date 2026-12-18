// SDEV → AArch64 (ARM64) assembly for freestanding / bare-metal targets.
//
// Emits a GNU-syntax `.s` file that, assembled together with
// `runtime-aarch64.s` and linked with a linker script (default:
// `aarch64-virt.ld`, QEMU's `virt` board), boots with no operating system
// and no C library. `say` writes to the board's PL011 serial port.
//
// Covered: the integer subset of v2 (numbers, hex/binary literals, + - * / %,
// comparisons, and/or/not, set, if/else, while, break/continue, functions,
// recursion, return) plus `say` of integers and string literals, and the
// hardware intrinsics below. Anything else is a compile error that names the
// construct, never silently different behaviour.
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

import { parseWithKinds } from '../v2-parser.mjs';
import { defaultReadModule } from '../prelink.mjs';
import { collectSets as collectSetNames } from '../v2-types.mjs';

const LOCAL_SLOTS = 32;

export const HW_INTRINSICS = new Set([
  'peek8', 'peek16', 'peek32', 'peek64',
  'poke8', 'poke16', 'poke32', 'poke64',
  'barrier', 'asm',
  'interrupts_on', 'interrupts_off', 'wait_for_interrupt',
  'irq_enable', 'irq_disable', 'irq_trigger',
  'timer_irq', 'timer_start', 'timer_stop', 'timer_now', 'timer_freq',
  'task_spawn', 'task_yield', 'task_join', 'task_done', 'task_id', 'tasks_preempt',
  'atomic_load', 'atomic_store', 'atomic_add', 'atomic_swap', 'atomic_cas',
  'lock_acquire', 'lock_release', 'lock_try',
]);

// Atomic read-modify-write on a 32-bit word: [arity, body]. On entry x1 is
// the address, x2 / x4 the other arguments; `retry` reruns the exclusive pair.
const ATOMIC = {
  atomic_load: [1, () => ['ldar w0, [x1]']],
  atomic_store: [2, () => ['stlr w2, [x1]', 'mov x0, #0']],
  atomic_add: [2, (retry) => [`${retry}:`, 'ldaxr w0, [x1]', 'add w0, w0, w2', 'stlxr w3, w0, [x1]', `cbnz w3, ${retry}`]],
  atomic_swap: [2, (retry) => [`${retry}:`, 'ldaxr w0, [x1]', 'stlxr w3, w2, [x1]', `cbnz w3, ${retry}`]],
  atomic_cas: [3, (retry, fail, done) => [
    `${retry}:`, 'ldaxr w0, [x1]', 'cmp w0, w2', `b.ne ${fail}`, 'stlxr w3, w4, [x1]', `cbnz w3, ${retry}`,
    'mov x0, #1', `b ${done}`, `${fail}:`, 'clrex', 'mov x0, #0', `${done}:`,
  ]],
};

// Intrinsics that are a fixed instruction sequence: [arity, lines].
const FIXED = {
  interrupts_on: [0, ['msr daifclr, #2', 'isb', 'mov x0, #0']],
  interrupts_off: [0, ['msr daifset, #2', 'isb', 'mov x0, #0']],
  wait_for_interrupt: [0, ['wfi', 'mov x0, #0']],
  timer_irq: [0, ['mov x0, #30']],
  timer_start: [1, ['msr cntp_tval_el0, x0', 'mov x0, #1', 'msr cntp_ctl_el0, x0', 'isb', 'mov x0, #0']],
  timer_stop: [0, ['msr cntp_ctl_el0, xzr', 'isb', 'mov x0, #0']],
  timer_now: [0, ['isb', 'mrs x0, cntpct_el0']],
  timer_freq: [0, ['mrs x0, cntfrq_el0']],
  task_yield: [0, ['svc #0', 'mov x0, #0']],
  task_id: [0, ['adrp x1, sdev_task_cur', 'add x1, x1, :lo12:sdev_task_cur', 'ldr x0, [x1]']],
};
// Intrinsics implemented by a runtime routine taking x0.
const RUNTIME_CALL = {
  irq_enable: 'sdev_irq_enable', irq_disable: 'sdev_irq_disable', irq_trigger: 'sdev_irq_trigger',
  task_join: 'sdev_task_join', task_done: 'sdev_task_done', tasks_preempt: 'sdev_tasks_preempt',
  lock_acquire: 'sdev_lock_acquire', lock_release: 'sdev_lock_release', lock_try: 'sdev_lock_try',
};

const HW_LIBRARY = /(^|[\\/])lang[\\/]stdlib[\\/]v2[\\/](hw|irq|tasks|atomic)\.sdev$/;

const LOAD = { peek8: 'ldrb w0', peek16: 'ldrh w0', peek32: 'ldr w0', peek64: 'ldr x0' };
const STORE = { poke8: 'strb w0', poke16: 'strh w0', poke32: 'str w0', poke64: 'str x0' };
const CMP = { is: 'eq', isnot: 'ne', '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge' };

class Unsupported extends Error {}

function unsupported(what, line) {
  const at = line ? ` (line ${line})` : '';
  return new Unsupported(`native aarch64: ${what} is not supported on the bare-metal target yet${at}`);
}

class Emitter {
  constructor() {
    this.lines = [];
    this.strings = new Map();
    this.globals = new Map();
    this.functions = new Map();
    this.n = 0;
  }
  L(s) { this.lines.push(s); }
  gensym(p) { return `.L${p}_${this.n++}`; }
  strLabel(v) {
    if (!this.strings.has(v)) this.strings.set(v, `.Lstr_${this.strings.size}`);
    return this.strings.get(v);
  }
  globalLabel(name) {
    if (!this.globals.has(name)) this.globals.set(name, `sdev_g_${name.replace(/[^A-Za-z0-9_]/g, '_')}`);
    return this.globals.get(name);
  }
  push() { this.L('    str x0, [sp, #-16]!'); }
  pop(reg) { this.L(`    ldr ${reg}, [sp], #16`); }
  // Materialise any 64-bit constant with movz/movk (no literal pools).
  imm(reg, v) {
    let u = BigInt.asUintN(64, BigInt(v));
    if (u === 0n) { this.L(`    mov ${reg}, #0`); return; }
    let first = true;
    for (let sh = 0; sh < 64; sh += 16) {
      const part = Number((u >> BigInt(sh)) & 0xffffn);
      if (part === 0) continue;
      this.L(`    ${first ? 'movz' : 'movk'} ${reg}, #${part}, lsl #${sh}`);
      first = false;
    }
  }
  addr(reg, label) {
    this.L(`    adrp ${reg}, ${label}`);
    this.L(`    add ${reg}, ${reg}, :lo12:${label}`);
  }
}

function isStr(e, tys) {
  if (e.k === 'str') return true;
  if (e.k === 'ident') return tys.get(e.name) === 'str';
  return false;
}

// `"tick " + n + "!"` — text joined with +. Evaluated left to right like the
// hosted runtimes, so `1 + 2 + "a"` is "3a" and `"a" + 1 + 2` is "a12".
function isJoin(e, tys) {
  return e.k === 'bin' && e.op === '+' && (isStr(e.l, tys) || isStr(e.r, tys) || isJoin(e.l, tys) || isJoin(e.r, tys));
}

function joinPieces(e, tys) {
  return isJoin(e, tys) ? [...joinPieces(e.l, tys), ...joinPieces(e.r, tys)] : [e];
}

function slotOff(slot) { return -8 * (slot + 1); }

function emitExpr(e, em, locals, tys) {
  switch (e.k) {
    case 'num':
      if (!Number.isInteger(e.v)) throw unsupported('a fractional number', e.line);
      em.imm('x0', e.v);
      return;
    case 'fnum': throw unsupported('floating point', e.line);
    case 'str':
      em.addr('x0', em.strLabel(e.v));
      return;
    case 'ident':
      if (locals && locals.has(e.name)) {
        em.L(`    ldur x0, [x29, #${slotOff(locals.get(e.name))}]`);
      } else {
        em.addr('x1', em.globalLabel(e.name));
        em.L('    ldr x0, [x1]');
      }
      return;
    case 'un':
      emitExpr(e.x, em, locals, tys);
      if (e.op === '-') { em.L('    neg x0, x0'); return; }
      if (e.op === 'not') { em.L('    cmp x0, #0'); em.L('    cset x0, eq'); return; }
      throw unsupported(`unary ${e.op}`, e.line);
    case 'bin': {
      if (isStr(e.l, tys) || isStr(e.r, tys) || isJoin(e, tys)) {
        throw unsupported('text operations outside `say` (joining text with + works directly in say)', e.line);
      }
      if (e.op === 'and' || e.op === 'or') {
        const short = em.gensym(e.op);
        emitExpr(e.l, em, locals, tys);
        em.L(`    ${e.op === 'and' ? 'cbz' : 'cbnz'} x0, ${short}`);
        emitExpr(e.r, em, locals, tys);
        em.L(`${short}:`);
        em.L('    cmp x0, #0');
        em.L('    cset x0, ne');
        return;
      }
      emitExpr(e.l, em, locals, tys);
      em.push();
      emitExpr(e.r, em, locals, tys);
      em.L('    mov x1, x0');
      em.pop('x0'); // x0 = L, x1 = R
      switch (e.op) {
        case '+': em.L('    add x0, x0, x1'); return;
        case '-': em.L('    sub x0, x0, x1'); return;
        case '*': em.L('    mul x0, x0, x1'); return;
        case '/': em.L('    sdiv x0, x0, x1'); return;
        case '%': em.L('    sdiv x2, x0, x1'); em.L('    msub x0, x2, x1, x0'); return;
      }
      if (CMP[e.op]) { em.L('    cmp x0, x1'); em.L(`    cset x0, ${CMP[e.op]}`); return; }
      throw unsupported(`operator ${e.op}`, e.line);
    }
    case 'call': {
      if (HW_INTRINSICS.has(e.name)) return emitIntrinsic(e, em, locals, tys);
      const info = em.functions.get(e.name);
      if (!info) throw unsupported(`calling ${e.name}() (not a function in this program or a hardware intrinsic)`, e.line);
      if (e.args.length !== info.arity) {
        throw new Error(`native aarch64: ${e.name} takes ${info.arity} argument(s), got ${e.args.length}`);
      }
      for (let i = e.args.length - 1; i >= 0; i--) {
        emitExpr(e.args[i], em, locals, tys);
        em.push();
      }
      em.L(`    bl ${info.label}`);
      if (e.args.length) em.L(`    add sp, sp, #${16 * e.args.length}`);
      return;
    }
    case 'ref': {
      // A function value is the function's code address (no closures yet).
      const info = em.functions.get(e.name);
      if (!info) throw unsupported(`ref ${e.name} (not a function in this program)`, e.line);
      em.addr('x0', info.label);
      return;
    }
    case 'callv': {
      for (let i = e.args.length - 1; i >= 0; i--) {
        emitExpr(e.args[i], em, locals, tys);
        em.push();
      }
      emitExpr(e.target, em, locals, tys);
      em.L('    mov x16, x0');
      em.L('    blr x16');
      if (e.args.length) em.L(`    add sp, sp, #${16 * e.args.length}`);
      return;
    }
    default:
      throw unsupported(describe(e), e.line);
  }
}

function describe(e) {
  return ({
    list: 'lists', tome: 'tomes', index: 'indexing', lambda: 'closures (`make` … `end`)',
    new: 'objects', field: 'fields', mcall: 'method calls',
  })[e.k] || `the expression kind "${e.k}"`;
}

function arity(e, n) {
  if (e.args.length !== n) throw new Error(`native aarch64: ${e.name} takes ${n} argument(s), got ${e.args.length}`);
}

function emitIntrinsic(e, em, locals, tys) {
  if (LOAD[e.name]) {
    arity(e, 1);
    emitExpr(e.args[0], em, locals, tys);
    em.L(`    ${LOAD[e.name]}, [x0]`);
    return;
  }
  if (STORE[e.name]) {
    arity(e, 2);
    emitExpr(e.args[0], em, locals, tys);
    em.push();
    emitExpr(e.args[1], em, locals, tys);
    em.pop('x1');
    em.L(`    ${STORE[e.name]}, [x1]`);
    em.L('    mov x0, #0');
    return;
  }
  if (e.name === 'barrier') {
    arity(e, 0);
    em.L('    dsb sy');
    em.L('    isb');
    em.L('    mov x0, #0');
    return;
  }
  if (e.name === 'asm') {
    arity(e, 1);
    if (e.args[0].k !== 'str') throw new Error('native aarch64: asm() needs a text literal, e.g. asm("wfi")');
    for (const ins of e.args[0].v.split(/[;\n]/)) {
      const t = ins.trim();
      if (t) em.L(`    ${t}`);
    }
    em.L('    mov x0, #0');
    return;
  }
  if (e.name === 'task_spawn') {
    arity(e, 2);
    const fn = e.args[0];
    if (fn.k === 'ref') {
      const info = em.functions.get(fn.name);
      if (info && info.arity !== 1) {
        throw new Error(`native aarch64: task_spawn runs ${fn.name} with one argument, but it takes ${info.arity} (write: to ${fn.name} with arg)`);
      }
    }
    emitExpr(fn, em, locals, tys);
    em.push();
    emitExpr(e.args[1], em, locals, tys);
    em.L('    mov x1, x0');
    em.pop('x0');
    em.L('    bl sdev_task_spawn');
    return;
  }
  if (ATOMIC[e.name]) {
    const [n, body] = ATOMIC[e.name];
    arity(e, n);
    e.args.forEach((a) => { emitExpr(a, em, locals, tys); em.push(); });
    if (n === 3) em.pop('x4');
    if (n >= 2) em.pop('x2');
    em.pop('x1');
    for (const l of body(em.gensym('aretry'), em.gensym('afail'), em.gensym('adone'))) {
      em.L(l.endsWith(':') ? l : `    ${l}`);
    }
    return;
  }
  if (FIXED[e.name]) {
    const [n, lines] = FIXED[e.name];
    arity(e, n);
    if (n) emitExpr(e.args[0], em, locals, tys);
    for (const l of lines) em.L(`    ${l}`);
    return;
  }
  if (RUNTIME_CALL[e.name]) {
    arity(e, 1);
    emitExpr(e.args[0], em, locals, tys);
    em.L(`    bl ${RUNTIME_CALL[e.name]}`);
    return;
  }
  throw new Error(`native aarch64: unknown intrinsic ${e.name}`);
}

function emitStmt(s, em, locals, ctx) {
  const tys = ctx.tys;
  switch (s.k) {
    case 'say':
      if (s.expr.k === 'call' && s.expr.name === 'str' && s.expr.args.length === 1) {
        return emitStmt({ ...s, expr: s.expr.args[0] }, em, locals, ctx);
      }
      if (isJoin(s.expr, tys)) {
        // No heap on bare metal yet: print the pieces one after another.
        for (let piece of joinPieces(s.expr, tys)) {
          // str(n) of a number prints the number.
          if (piece.k === 'call' && piece.name === 'str' && piece.args.length === 1 && !isStr(piece.args[0], tys)) piece = piece.args[0];
          emitExpr(piece, em, locals, tys);
          em.L(`    bl ${isStr(piece, tys) ? 'sdev_print_str' : 'sdev_print_int'}`);
        }
        em.L('    mov x0, #10');
        em.L('    bl sdev_putc');
        return;
      }
      emitExpr(s.expr, em, locals, tys);
      em.L(`    bl ${isStr(s.expr, tys) ? 'sdev_say_str' : 'sdev_say_int'}`);
      return;
    case 'set':
      if (s.expr.k === 'str') tys.set(s.name, 'str');
      else if (isStr(s.expr, tys)) tys.set(s.name, 'str');
      else tys.delete(s.name);
      emitExpr(s.expr, em, locals, tys);
      if (locals && locals.has(s.name)) {
        em.L(`    stur x0, [x29, #${slotOff(locals.get(s.name))}]`);
      } else {
        em.addr('x1', em.globalLabel(s.name));
        em.L('    str x0, [x1]');
      }
      return;
    case 'if': {
      const elseL = em.gensym('else');
      const endL = em.gensym('endif');
      emitExpr(s.cond, em, locals, tys);
      em.L(`    cbz x0, ${elseL}`);
      s.then_.forEach((x) => emitStmt(x, em, locals, ctx));
      em.L(`    b ${endL}`);
      em.L(`${elseL}:`);
      if (s.else_) s.else_.forEach((x) => emitStmt(x, em, locals, ctx));
      em.L(`${endL}:`);
      return;
    }
    case 'while': {
      const top = em.gensym('wtop');
      const end = em.gensym('wend');
      em.L(`${top}:`);
      emitExpr(s.cond, em, locals, tys);
      em.L(`    cbz x0, ${end}`);
      ctx.loops.push({ brk: end, cont: top });
      s.body.forEach((x) => emitStmt(x, em, locals, ctx));
      ctx.loops.pop();
      em.L(`    b ${top}`);
      em.L(`${end}:`);
      return;
    }
    case 'break':
    case 'continue': {
      const loop = ctx.loops[ctx.loops.length - 1];
      if (!loop) throw new Error(`native aarch64: ${s.k} outside of a loop`);
      em.L(`    b ${s.k === 'break' ? loop.brk : loop.cont}`);
      return;
    }
    case 'return':
      if (s.expr) emitExpr(s.expr, em, locals, tys);
      else em.L('    mov x0, #0');
      em.L(`    b ${ctx.epilogue}`);
      return;
    case 'exprStmt':
      emitExpr(s.expr, em, locals, tys);
      return;
    default:
      throw unsupported(({
        foreach: '`for each`', setIndex: 'indexed assignment', setField: 'field assignment',
        attempt: '`attempt`/`rescue`', throw: '`throw`',
      })[s.k] || `the statement "${s.k}"`, s.line);
  }
}

const collectSets = (body, locals) =>
  collectSetNames(body, locals, (s) => [s.name, `@fe_i${s.d}`, `@fe_s${s.d}`]);

function frame(em, slots) {
  const bytes = 8 * slots;
  em.L('    stp x29, x30, [sp, #-16]!');
  em.L('    mov x29, sp');
  em.L(`    sub sp, sp, #${(bytes + 15) & ~15}`);
}

function unframe(em) {
  em.L('    mov sp, x29');
  em.L('    ldp x29, x30, [sp], #16');
  em.L('    ret');
}

/** Compile v2 source to AArch64 assembly for a freestanding target. */
export function generateAsmAarch64(source, opts = {}) {
  // The hosted simulation libraries (lang/stdlib/v2/hw.sdev, irq.sdev)
  // define the intrinsics in sdev over simulated hardware; on bare metal the real
  // instructions replace it, so the module links in as nothing.
  const read = opts.readModule || defaultReadModule;
  const readModule = (p) => (HW_LIBRARY.test(p) ? '' : read(p));
  const { ast } = parseWithKinds(source, readModule);
  const em = new Emitter();
  const funcs = ast.filter((s) => s.k === 'func' && !HW_INTRINSICS.has(s.name));
  const main = ast.filter((s) => s.k !== 'func');
  for (const f of funcs) em.functions.set(f.name, { arity: f.params.length, label: `sdev_fn_${f.name}` });
  const handler = funcs.find((f) => f.name === 'on_interrupt');
  if (handler && handler.params.length !== 1) {
    throw new Error('native aarch64: on_interrupt must take exactly one parameter, the interrupt id (to on_interrupt with id)');
  }

  em.L('// Generated by src/lang-bridge/native/codegen-aarch64.mjs — do not edit by hand.');
  em.L('    .text');
  em.L('    .globl sdev_main');

  for (const f of funcs) {
    const locals = new Map();
    f.params.forEach((p, i) => locals.set(p, i));
    collectSets(f.body, locals);
    // ldur/stur reach 256 bytes below x29, i.e. 32 eight-byte slots.
    if (locals.size > LOCAL_SLOTS) throw unsupported(`more than ${LOCAL_SLOTS} locals in ${f.name}`, f.line);
    const slots = LOCAL_SLOTS;
    em.L(`    .p2align 2`);
    // The runtime's IRQ entry finds the handler through a weak reference.
    if (f.name === 'on_interrupt') em.L(`    .globl ${em.functions.get(f.name).label}`);
    em.L(`${em.functions.get(f.name).label}:`);
    frame(em, slots);
    em.L('    mov x0, #0');
    for (let si = f.params.length; si < locals.size; si++) em.L(`    stur x0, [x29, #${slotOff(si)}]`);
    f.params.forEach((_p, i) => {
      em.L(`    ldr x0, [x29, #${16 + 16 * i}]`);
      em.L(`    stur x0, [x29, #${slotOff(i)}]`);
    });
    const epilogue = em.gensym('ret');
    const ctx = { epilogue, tys: new Map(), loops: [] };
    f.body.forEach((s) => emitStmt(s, em, locals, ctx));
    em.L('    mov x0, #0');
    em.L(`${epilogue}:`);
    unframe(em);
  }

  em.L('    .p2align 2');
  em.L('sdev_main:');
  frame(em, 2);
  const mainCtx = { epilogue: '.Lmain_ret', tys: new Map(), loops: [] };
  main.forEach((s) => emitStmt(s, em, null, mainCtx));
  em.L('.Lmain_ret:');
  em.L('    mov x0, #0');
  unframe(em);

  em.L('    .section .rodata');
  for (const [lit, lbl] of em.strings) {
    const bytes = Buffer.from(lit, 'utf8');
    em.L('    .p2align 3');
    em.L(`${lbl}:`);
    em.L(`    .quad ${bytes.length}`);
    if (bytes.length) em.L(`    .byte ${[...bytes].join(', ')}`);
  }

  em.L('    .bss');
  em.L('    .p2align 3');
  for (const [, lbl] of em.globals) {
    em.L(`${lbl}:`);
    em.L('    .quad 0');
  }
  return em.lines.join('\n') + '\n';
}
