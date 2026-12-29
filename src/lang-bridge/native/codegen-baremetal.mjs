// The architecture-neutral half of SDEV's bare-metal backends.
//
// Lowers a v2 program, plus the text/list prelude written in SDEV
// (prelude-aarch64.sdev, which uses only intrinsics and so serves every
// architecture) and the runtime's services written in SDEV
// (runtime-common.sdev and the machine's runtime-<arch>.sdev), to assembly
// for one machine. The machine itself is an
// "arch" object: codegen-aarch64.mjs (ARM64) and codegen-riscv64.mjs
// (RV64IMAFD) each supply one. It has a handful of registers R[0..5], an
// accumulator R[0] that every expression leaves its value in, and small emit
// helpers (push/pop, loads and stores, compare, branch, call, frame).
//
// Both machines share one calling convention: arguments are pushed
// right→left in 16-byte slots, so argument i lives 16+16*i bytes above the
// frame pointer once the callee has saved the frame pointer and return
// address; locals sit at 8*(slot+1) bytes below it. The result comes back in
// R[0] and the caller pops the arguments. The stack stays 16-byte aligned.
//
// Value kinds (text, list, number) are decided statically exactly as in the
// x86-64 backend (typeOf in codegen-x64.mjs), so every native backend types a
// program the same way. A construct a target cannot run is a compile error
// that names it, never a silent difference.

import { nativeText } from './native-files.mjs';
import { parseWithKinds } from '../v2-parser.mjs';
import { defaultReadModule } from '../prelink.mjs';
import { collectSets as collectSetNames } from '../v2-types.mjs';
import { typeOf, elemTypeOf, inferFnTypes } from './codegen-x64.mjs';

const preludeAsts = new Map();
// The functions compiled with every program for this machine: the text/list
// prelude, the shared runtime and the machine's runtime.
function prelude() {
  if (!preludeAsts.has(A.name)) {
    const files = ['prelude-aarch64.sdev', 'runtime-common.sdev', 'runtime-float.sdev', A.RUNTIME_SDEV];
    const asts = files.flatMap((f) => parseWithKinds(nativeText(f)).ast);
    foldConstants(asts);
    preludeAsts.set(A.name, asts);
  }
  return preludeAsts.get(A.name);
}

// Runtime functions written in SDEV that assembly and C code call under the
// runtime's C names (sdev.h): each gets a C-ABI entry, as c_export makes.
const RUNTIME_EXPORTS = {
  sdev_putc: '__rt_putc', sdev_print_int: '__rt_print_int', sdev_say_int: '__rt_say_int',
  sdev_print_str: '__rt_print_str', sdev_say_str: '__rt_say_str', sdev_alloc: '__rt_alloc',
  sdev_irq_disable: '__rt_irq_disable', sdev_task_finish: '__rt_task_finish',
};

// v2 builtins on the heap: name → [arity, prelude function, argument kinds]
// ('s' converts the argument to text first, as the hosted VM does; 'v' passes
// the value as it is).
const RT_BUILTINS = {
  concat: [2, '__rt_concat', 'ss'],
  ord: [2, '__rt_ord', 'sv'],
  chr: [1, '__rt_chr', 'v'],
  mklist: [1, '__rt_mklist', 'v'],
  upper: [1, '__rt_upper', 's'],
  lower: [1, '__rt_lower', 's'],
  trim: [1, '__rt_trim', 's'],
  substr: [3, '__rt_substr', 'svv'],
  find: [2, '__rt_find', 'ss'],
  contains: [2, '__rt_contains', 'ss'],
  split: [2, '__rt_split', 'ss'],
  join: [2, '__rt_join', 'vs'],
  replace: [3, '__rt_replace', 'sss'],
  range: [1, '__rt_range', 'v'],
  sum: [1, '__rt_sum', 'v'],
};
// Builtins the bare-metal targets have no meaning for (yet).
const NO_BUILTIN = {
  keys: 'tomes', values: 'tomes', has: 'tomes', read_file: 'files', write_file: 'files',
  http_get: 'networking', random: 'random numbers',
};

/** Every hardware intrinsic name; each arch implements some of them. */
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
  'c_fn', 'c_call', 'c_export', 'c_mock', 'c_string', 'c_text',
  'ram_take', '__alloc', '__halt',
  'bit_and', 'bit_or', 'bit_xor', 'bit_not', 'bit_shl', 'bit_shr',
  'sysreg_read', 'sysreg_write', 'link_addr',
]);

// C functions (same names as lang/stdlib/v2/ffi.sdev, which stands in for C
// on hosted runtimes). Handled here, for every architecture, through the
// arch's cCall/cEntry: both machines' C ABIs pass up to 8 integer or pointer
// arguments in registers and return one in the first.
const C_FFI = new Set(['c_fn', 'c_call', 'c_export', 'c_mock', 'c_string', 'c_text']);
const C_MAX_ARGS = 8;
const C_SYMBOL = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The hosted simulation libraries define the intrinsics in SDEV over
// simulated hardware; natively the real instructions replace them, so these
// modules link in as nothing.
const HW_LIBRARY = /(^|[\\/])lang[\\/]stdlib[\\/]v2[\\/](hw|irq|tasks|atomic|ffi)\.sdev$/;

// A function's frame holds what it needs, up to LOCAL_SLOTS slots; the main
// program keeps the first MAIN_SLOTS of its variables in its frame.
const LOCAL_SLOTS = 64;
const MAIN_SLOTS = 32;

// Per-compile state: the static function kinds and the target machine.
let FN_TYPES = new Map();
let A = null;
const kind = (e, tys) => typeOf(e, tys, FN_TYPES);

// ---- floats -----------------------------------------------------------------
// A float is its IEEE-754 double bits in an ordinary 64-bit word, so variables,
// parameters, lists and registers hold it like any number; each float
// operation moves its operands into FP registers just for that instruction.
// As in the v2 language, float arithmetic needs both sides to be floats:
// mixing in an integer takes i2f().
const FLOAT_UNARY = new Set(['fneg', 'fabs', 'fsqrt', 'ffloor', 'fceil', 'fround']);
const FLOAT_CALLS = {                    // written in SDEV (runtime-float.sdev)
  fsin: [1, '__rt_fsin'], fcos: [1, '__rt_fcos'], ftan: [1, '__rt_ftan'],
  fexp: [1, '__rt_fexp'], flog: [1, '__rt_flog'], fpow: [2, '__rt_fpow'],
};
const F64 = new DataView(new ArrayBuffer(8));
function f64bits(v) {
  F64.setFloat64(0, v, true);
  return F64.getBigUint64(0, true);
}
function noFloat(e, tys, what, line) {
  if (kind(e, tys) === 'float') throw unsupported(what, line);
}
function emitFloatArg(e, em, locals, tys, fn) {
  if (kind(e, tys) !== 'float') {
    throw fail(`${fn}() takes a float${e.line ? ` (line ${e.line})` : ''}; turn an integer into one with i2f()`);
  }
  emitExpr(e, em, locals, tys);
}
// Both sides of an operator: floats together, or neither.
function floatOperands(e, tys, em) {
  const lf = kind(e.l, tys) === 'float';
  const rf = kind(e.r, tys) === 'float';
  if (lf !== rf) {
    const line = e.line || em.line;
    throw fail(`\`${e.op === 'isnot' ? 'is not' : e.op}\` between a float and an integer${line ? ` (line ${line})` : ''}: ` +
      'turn the integer into a float with i2f() (or the float into an integer with f2i())');
  }
  if (lf && (e.op === '%' || e.op === 'and' || e.op === 'or')) throw unsupported(`operator ${e.op} on floats`, e.line);
  return lf;
}
const FLOAT_OPS = new Set(['+', '-', '*', '/']);

class Unsupported extends Error {}

function unsupported(what, line) {
  const at = line ? ` (line ${line})` : '';
  return new Unsupported(`native ${A.name}: ${what} is not supported on the bare-metal target yet${at}`);
}

function fail(msg) {
  return new Error(`native ${A.name}: ${msg}`);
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
  I(s) { this.lines.push(`    ${s}`); }
  label(l) { this.lines.push(`${l}:`); }
  gensym(p) { return `.L${p}_${this.n++}`; }
  strLabel(v) {
    if (!this.strings.has(v)) this.strings.set(v, `.Lstr_${this.strings.size}`);
    return this.strings.get(v);
  }
  globalLabel(name) {
    if (!this.globals.has(name)) this.globals.set(name, `sdev_g_${name.replace(/[^A-Za-z0-9_]/g, '_')}`);
    return this.globals.get(name);
  }
  // Shorthands for the arch's emit helpers.
  push(r = 0) { A.push(this, r); }
  pop(r) { A.pop(this, r); }
  imm(v) { A.imm(this, v); }
  call(label) { A.call(this, label); }
}

function isStr(e, tys) {
  return kind(e, tys) === 'str';
}

// `"tick " + n + "!"` — text joined with +. Evaluated left to right like the
// hosted runtimes, so `1 + 2 + "a"` is "3a" and `"a" + 1 + 2` is "a12".
function isJoin(e, tys) {
  return e.k === 'bin' && e.op === '+' && (isStr(e.l, tys) || isStr(e.r, tys) || isJoin(e.l, tys) || isJoin(e.r, tys));
}

function joinPieces(e, tys) {
  return isJoin(e, tys) ? [...joinPieces(e.l, tys), ...joinPieces(e.r, tys)] : [e];
}

// Call a function compiled from SDEV (user or prelude) with already-built
// argument emitters, pushed right to left like every other call.
// An emitter that returns a register name has nothing to compute: that
// register is pushed as it is. When two or more arguments (`inOrder`) are worked
// out, that happens from left to right, as everywhere: into slots kept for them.
function emitCallWith(em, label, argEmitters, inOrder = false) {
  if (inOrder) {
    A.reserve(em, argEmitters.length);
    argEmitters.forEach((arg, i) => {
      const reg = arg();
      A.storeArg(em, typeof reg === 'string' ? reg : A.R[0], i);
    });
    em.call(label);
    A.drop(em, argEmitters.length);
    return;
  }
  for (let i = argEmitters.length - 1; i >= 0; i--) {
    const reg = argEmitters[i]();
    if (typeof reg === 'string') A.pushReg(em, reg);
    else em.push();
  }
  em.call(label);
  if (argEmitters.length) A.drop(em, argEmitters.length);
}

// Do two or more of these arguments have to be worked out (one by one, so the order shows)?
const inOrder = (args, locals) => args.filter((a) => a.k !== 'num' && a.k !== 'fnum' && a.k !== 'str' && !regHome(a, locals)).length > 1;

function rtLabel(em, name) {
  return em.functions.get(name).label;
}

// Call a one-argument runtime function with the value already in R0.
function callRuntime(em, name) {
  emitCallWith(em, rtLabel(em, name), [() => {}]);
}

// Evaluate e as text: numbers become their decimal text, as with str().
function emitStrExpr(e, em, locals, tys) {
  const k = kind(e, tys);
  if (k === 'list') throw unsupported('turning a list into text (use join)', e.line);
  if (k === 'tome') throw unsupported('tomes', e.line);
  emitExpr(e, em, locals, tys);
  if (k === 'float') callRuntime(em, '__rt_str_float');
  else if (k !== 'str') emitCallWith(em, rtLabel(em, '__rt_str_int'), [() => {}]);
}

function checkIndexable(target, tys, line) {
  const k = kind(target, tys);
  if (k === 'tome') throw unsupported('tomes', line);
  if (k === 'str') throw unsupported('indexing text (use ord(s, i) or substr(s, i, 1))', line);
}

function emitBuiltin(e, em, locals, tys) {
  const a = e.args;
  const n = e.name;
  if (NO_BUILTIN[n]) throw unsupported(NO_BUILTIN[n], e.line);
  const need = (k) => { if (a.length !== k) throw fail(`${n} takes ${k} argument(s), got ${a.length}`); };
  switch (n) {
    case 'length': case 'len':
      need(1);
      if (kind(a[0], tys) === 'tome') throw unsupported('tomes', e.line);
      emitExpr(a[0], em, locals, tys);
      A.load(em);
      return true;
    case 'str': case 'text':
      need(1);
      emitStrExpr(a[0], em, locals, tys);
      return true;
    case 'int':
      need(1);
      if (kind(a[0], tys) === 'str') emitCallWith(em, rtLabel(em, '__rt_int'), [() => emitExpr(a[0], em, locals, tys)]);
      else {
        emitExpr(a[0], em, locals, tys);
        if (kind(a[0], tys) === 'float') A.fUnary(em, 'f2i');
      }
      return true;
    case 'abs':
      need(1);
      noFloat(a[0], tys, 'abs() of a float (use fabs)', e.line);
      emitExpr(a[0], em, locals, tys);
      A.abs(em);
      return true;
    case 'min': case 'max':
      need(2);
      for (const x of a) noFloat(x, tys, `${n}() of floats`, e.line);
      emitPair(a[0], a[1], em, locals, tys);
      A.minmax(em, n === 'min');       // R0 = min/max of R0 and R1 (either order)
      return true;
  }
  if (FLOAT_UNARY.has(n)) {
    need(1);
    emitFloatArg(a[0], em, locals, tys, n);
    A.fUnary(em, n);
    return true;
  }
  if (FLOAT_CALLS[n]) {
    const [k, fn] = FLOAT_CALLS[n];
    need(k);
    emitCallWith(em, rtLabel(em, fn), a.map((arg) => () => emitFloatArg(arg, em, locals, tys, n)));
    return true;
  }
  switch (n) {
    case '__f64':                       // a double from its two IEEE words, at compile time
      need(2);
      if (!wholeNumber(a[0]) || !wholeNumber(a[1])) throw fail('__f64() takes two whole-number literals');
      em.imm((BigInt(a[0].v) << 32n) | BigInt(a[1].v));
      return true;
    case '__as_float':                  // the same word, read as a float or not
    case '__as_bits':
      need(1);
      emitExpr(a[0], em, locals, tys);
      return true;
    case 'i2f':
      need(1);
      if (kind(a[0], tys) === 'float') throw fail(`i2f() takes an integer, got a float${e.line ? ` (line ${e.line})` : ''}`);
      emitExpr(a[0], em, locals, tys);
      A.fUnary(em, 'i2f');
      return true;
    case 'f2i':
      need(1);
      emitFloatArg(a[0], em, locals, tys, n);
      A.fUnary(em, 'f2i');
      return true;
    case 'fbyte':                       // i-th little-endian byte of the bits
      need(2);
      if (kind(a[0], tys) !== 'float') emitFloatArg(a[0], em, locals, tys, n);
      emitPair(a[0], a[1], em, locals, tys);
      A.fbyte(em);
      return true;
    case 'num':
      need(1);
      emitCallWith(em, rtLabel(em, '__rt_num'), [() => emitStrExpr(a[0], em, locals, tys)]);
      return true;
  }
  const rt = RT_BUILTINS[n];
  if (!rt) return false;
  const [k, fn, kinds] = rt;
  need(k);
  emitCallWith(em, rtLabel(em, fn), a.map((arg, i) => () =>
    (kinds[i] === 's' ? emitStrExpr(arg, em, locals, tys) : emitExpr(arg, em, locals, tys))));
  return true;
}

// R0 = list, R1 = index → bounds check, R0 = address of the element.
function emitElementAddr(em) {
  A.elementAddr(em, rtLabel(em, '__rt_index_fault'));
}

// ---- operand placement ------------------------------------------------------
// A simple operand (a whole number, a text literal or a variable) can be loaded
// straight into any register; anything else is computed into R0.
function isSimple(e, em, locals) {
  if (e.k === 'num') return Number.isInteger(e.v);
  if (e.k === 'fnum' || e.k === 'str') return true;
  return e.k === 'ident' && ((locals && locals.has(e.name)) || em.knownGlobals.has(e.name));
}

function emitSimple(e, r, em, locals) {
  if (e.k === 'num') A.imm(em, e.v, r);
  else if (e.k === 'fnum') A.imm(em, f64bits(e.v), r);
  else if (e.k === 'str') A.addr(em, r, em.strLabel(e.v));
  else if (locals && locals.has(e.name)) A.loadLocal(em, locals.get(e.name), r);
  else A.loadGlobal(em, em.globalLabel(e.name), r);
}

// R0 = l, R1 = r, evaluated left to right; through the stack only when both
// sides are computed.
function emitPair(l, r, em, locals, tys) {
  if (isSimple(r, em, locals)) {
    emitExpr(l, em, locals, tys);
    emitSimple(r, 1, em, locals);
  } else if (isSimple(l, em, locals)) {
    emitExpr(r, em, locals, tys);
    A.mov(em, 1, 0);
    emitSimple(l, 0, em, locals);
  } else {
    emitExpr(l, em, locals, tys);
    em.push();
    emitExpr(r, em, locals, tys);
    A.mov(em, 1, 0);
    em.pop(0);
  }
}

// A variable kept in a register: its register name, else null.
function regHome(e, locals) {
  if (e.k !== 'ident' || !locals || !locals.has(e.name)) return null;
  const home = locals.get(e.name);
  return typeof home === 'string' ? home : null;
}

// The two operands of an operator, left to right, in registers: a variable kept
// in a register is used where it is; otherwise as emitPair (R0 and R1).
function emitOperands(l, r, em, locals, tys) {
  const lr = regHome(l, locals);
  const rr = regHome(r, locals);
  if (rr) {
    if (!lr) emitExpr(l, em, locals, tys);
    return [lr || A.R[0], rr];
  }
  if (lr) {
    if (isSimple(r, em, locals)) emitSimple(r, 1, em, locals);
    else emitExpr(r, em, locals, tys);
    return [lr, isSimple(r, em, locals) ? A.R[1] : A.R[0]];
  }
  emitPair(l, r, em, locals, tys);
  return [A.R[0], A.R[1]];
}

const CMP_OPS = new Set(['is', 'isnot', '<', '>', '<=', '>=']);
const wholeNumber = (e) => e.k === 'num' && Number.isInteger(e.v);

// The checks every integer operator makes on its operands.
function checkNumeric(e, tys) {
  for (const side of [e.l, e.r]) {
    const k = kind(side, tys);
    if (k === 'list' && e.op !== 'is' && e.op !== 'isnot') throw unsupported(`operator ${e.op} on lists`, e.line);
  }
}

// A comparison of numbers (or addresses): not text, which compares by content.
function isPlainCompare(e, tys) {
  return e.k === 'bin' && CMP_OPS.has(e.op) && !isStr(e.l, tys) && !isStr(e.r, tys);
}

// Jump to `label` when the condition's truth is `ifTrue`, without building a
// 0/1 value where the machine can compare and branch directly.
function emitCondJump(e, label, ifTrue, em, locals, tys) {
  if (e.k === 'un' && e.op === 'not') return emitCondJump(e.x, label, !ifTrue, em, locals, tys);
  if (e.k === 'bin' && (e.op === 'and' || e.op === 'or')) {
    if ((e.op === 'and') !== ifTrue) {
      // `and` jumping when false, `or` jumping when true: either side decides.
      emitCondJump(e.l, label, ifTrue, em, locals, tys);
      emitCondJump(e.r, label, ifTrue, em, locals, tys);
    } else {
      const skip = em.gensym('cond');
      emitCondJump(e.l, skip, !ifTrue, em, locals, tys);
      emitCondJump(e.r, label, ifTrue, em, locals, tys);
      em.label(skip);
    }
    return;
  }
  if (isPlainCompare(e, tys) && floatOperands(e, tys, em)) {
    const [a, b] = emitOperands(e.l, e.r, em, locals, tys);
    A.fbranch(em, e.op, label, ifTrue, a, b);
    return;
  }
  if (isPlainCompare(e, tys)) {
    checkNumeric(e, tys);
    if (wholeNumber(e.r) && A.branchImmOk(e.op, e.r.v)) {
      const lr = regHome(e.l, locals);
      if (!lr) emitExpr(e.l, em, locals, tys);
      A.branch(em, e.op, label, ifTrue, e.r.v, lr || A.R[0]);
    } else {
      const [a, b] = emitOperands(e.l, e.r, em, locals, tys);
      A.branch(em, e.op, label, ifTrue, undefined, a, b);
    }
    return;
  }
  emitExpr(e, em, locals, tys);
  (ifTrue ? A.bnez : A.beqz)(em, label);
}

function emitExpr(e, em, locals, tys) {
  switch (e.k) {
    case 'num':
      if (!Number.isInteger(e.v)) throw unsupported('a fractional number', e.line);
      // Past 2^53 a JS number has lost digits: use the lexer's exact value.
      em.imm(e.big !== undefined && !Number.isSafeInteger(e.v) ? e.big : e.v);
      return;
    case 'fnum':
      em.imm(f64bits(e.v));
      return;
    case 'str':
      A.addr(em, 0, em.strLabel(e.v));
      return;
    case 'ident':
      if (locals && locals.has(e.name)) {
        A.loadLocal(em, locals.get(e.name), 0);
      } else {
        if (!em.knownGlobals.has(e.name)) {
          throw fail(`unknown name ${e.name}${e.line ? ` (line ${e.line})` : ''} — it is never set`);
        }
        A.loadGlobal(em, em.globalLabel(e.name));
      }
      return;
    case 'un':
      emitExpr(e.x, em, locals, tys);
      if (e.op === '-' && kind(e.x, tys) === 'float') { A.fUnary(em, 'fneg'); return; }
      if (e.op === '-') { A.neg(em); return; }
      if (e.op === 'not') { A.not(em); return; }
      throw unsupported(`unary ${e.op}`, e.line);
    case 'bin': {
      // `xs + [a]` joins lists via the list library's list_concat_two, exactly
      // as the other compilers do.
      if (e.op === '+' && (e.l.k === 'list' || e.r.k === 'list')) {
        return emitExpr({ k: 'call', name: 'list_concat_two', args: [e.l, e.r], line: e.line }, em, locals, tys);
      }
      if (e.op === '+' && kind(e, tys) === 'str') {
        emitCallWith(em, rtLabel(em, '__rt_concat'), [
          () => emitStrExpr(e.l, em, locals, tys), () => emitStrExpr(e.r, em, locals, tys)]);
        return;
      }
      if ((e.op === 'is' || e.op === 'isnot') && (isStr(e.l, tys) || isStr(e.r, tys))) {
        // Text compares by content. An untyped side already holds text.
        const asText = (x) => () => (kind(x, tys) === 'int' ? emitExpr(x, em, locals, tys) : emitStrExpr(x, em, locals, tys));
        emitCallWith(em, rtLabel(em, '__rt_str_eq'), [asText(e.l), asText(e.r)]);
        if (e.op === 'isnot') A.xor1(em);
        return;
      }
      if (floatOperands(e, tys, em)) {
        const [a, b] = emitOperands(e.l, e.r, em, locals, tys);
        if (FLOAT_OPS.has(e.op)) A.fbinop(em, e.op, a, b);
        else if (CMP_OPS.has(e.op)) A.fcompare(em, e.op, a, b);
        else throw unsupported(`operator ${e.op} on floats`, e.line);
        return;
      }
      checkNumeric(e, tys);
      if (e.op === 'and' || e.op === 'or') {
        const short = em.gensym(e.op);
        emitExpr(e.l, em, locals, tys);
        (e.op === 'and' ? A.beqz : A.bnez)(em, short);
        emitExpr(e.r, em, locals, tys);
        em.label(short);
        A.bool(em);
        return;
      }
      if (wholeNumber(e.r) && A.immOk(e.op, e.r.v)) {
        const lr = regHome(e.l, locals);
        if (!lr) emitExpr(e.l, em, locals, tys);
        A.binopImm(em, e.op, e.r.v, lr || A.R[0]);
        return;
      }
      const [a, b] = emitOperands(e.l, e.r, em, locals, tys);
      if (!A.binop(em, e.op, a, b)) throw unsupported(`operator ${e.op}`, e.line);
      return;
    }
    case 'list': {
      emitCallWith(em, rtLabel(em, '__rt_list'), [() => em.imm(e.items.length)]);
      em.push();
      e.items.forEach((it, i) => {
        emitExpr(it, em, locals, tys);
        A.storeListItem(em, i);          // [top of stack] + 8 + 8*i = R0
      });
      em.pop(0);
      return;
    }
    case 'index': {
      checkIndexable(e.target, tys, e.line);
      const [a, b] = emitOperands(e.target, e.idx, em, locals, tys);
      A.loadElement(em, rtLabel(em, '__rt_index_fault'), a, b);
      return;
    }
    case 'call': {
      if (HW_INTRINSICS.has(e.name)) return emitIntrinsic(e, em, locals, tys);
      if (emitBuiltin(e, em, locals, tys)) return;
      const info = em.functions.get(e.name);
      if (!info) throw unsupported(`calling ${e.name}() (not a function in this program or a hardware intrinsic)`, e.line);
      if (e.args.length !== info.arity) {
        throw fail(`${e.name} takes ${info.arity} argument(s), got ${e.args.length}`);
      }
      emitCallWith(em, info.label, e.args.map((a) => () => regHome(a, locals) || emitExpr(a, em, locals, tys)), inOrder(e.args, locals));
      return;
    }
    case 'ref': {
      // A function value is the function's code address (no closures yet).
      const info = em.functions.get(e.name);
      if (!info) throw unsupported(`ref ${e.name} (not a function in this program)`, e.line);
      A.addr(em, 0, info.label);
      return;
    }
    case 'callv': {
      if (inOrder(e.args, locals)) {
        A.reserve(em, e.args.length);
        e.args.forEach((a, i) => { emitExpr(a, em, locals, tys); A.storeArg(em, A.R[0], i); });
      } else {
        for (let i = e.args.length - 1; i >= 0; i--) {
          emitExpr(e.args[i], em, locals, tys);
          em.push();
        }
      }
      emitExpr(e.target, em, locals, tys);
      A.callR0(em);
      if (e.args.length) A.drop(em, e.args.length);
      return;
    }
    default:
      throw unsupported(describe(e), e.line);
  }
}

function describe(e) {
  return ({
    tome: 'tomes', lambda: 'closures (`make` … `end`)',
    new: 'objects', field: 'fields', mcall: 'method calls',
  })[e.k] || `the expression kind "${e.k}"`;
}

function arity(e, n) {
  if (e.args.length !== n) throw fail(`${e.name} takes ${n} argument(s), got ${e.args.length}`);
}

// Intrinsic arguments are placed for the arch: one argument in R0, several in
// R1, R2, R3 (left to right). The arch's `intrinsic` emits the rest.
function emitIntrinsic(e, em, locals, tys) {
  const n = A.INTRINSICS[e.name];
  if (C_FFI.has(e.name)) return emitCFfi(e, em, locals, tys);
  if (n === undefined) {
    const why = A.MISSING && A.MISSING[e.name];
    throw new Unsupported(`native ${A.name}: ${e.name}() is not supported on the ${A.name} target yet` +
      `${why ? ` (${why})` : ''}${e.line ? ` (line ${e.line})` : ''}`);
  }
  arity(e, n);
  if (e.name === 'task_spawn') {
    const fn = e.args[0];
    if (fn.k === 'ref') {
      const info = em.functions.get(fn.name);
      if (info && info.arity !== 1) {
        throw fail(`task_spawn runs ${fn.name} with one argument, but it takes ${info.arity} (write: to ${fn.name} with arg)`);
      }
    }
  }
  // System registers (ARM64) / CSRs (RISC-V) and linker-script symbols are
  // named by a text literal, written into the instruction.
  if (e.name === 'sysreg_read' || e.name === 'sysreg_write' || e.name === 'link_addr') {
    const lit = e.args[0];
    const what = e.name === 'link_addr' ? 'symbol' : 'register';
    if (lit.k !== 'str' || !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(lit.v)) {
      throw fail(`${e.name}() needs the ${what}'s name as a text literal, e.g. ${e.name}("${e.name === 'link_addr' ? '__uart_base' : A.sysregExample}"${e.name === 'sysreg_write' ? ', v' : ''})`);
    }
    if (e.name === 'link_addr') {
      if (!em.symbols.has(lit.v)) em.symbols.set(lit.v, `.Lsym_${em.symbols.size}`);
      A.linkAddr(em, em.symbols.get(lit.v));
    } else if (e.name === 'sysreg_read') A.sysregRead(em, lit.v);
    else {
      emitExpr(e.args[1], em, locals, tys);
      A.sysregWrite(em, lit.v);
    }
    return;
  }
  // Runtime services written in SDEV (runtime-common.sdev and the arch's
  // runtime-<arch>.sdev), called like any SDEV function.
  if (A.SDEV_CALL[e.name]) {
    emitCallWith(em, rtLabel(em, A.SDEV_CALL[e.name]), e.args.map((a) => () => regHome(a, locals) || emitExpr(a, em, locals, tys)));
    return;
  }
  if (e.name === 'asm') {
    if (e.args[0].k !== 'str') throw fail(`asm() needs a text literal, e.g. asm("${A.asmExample}")`);
    for (const ins of e.args[0].v.split(/[;\n]/)) {
      const t = ins.trim();
      if (t) em.I(t);
    }
    em.imm(0);
    return;
  }
  if (MEMORY_OPS.has(e.name)) return emitMemory(e, em, locals, tys);
  if (n === 1) emitExpr(e.args[0], em, locals, tys);
  else if (n > 1) {
    // Computed arguments first (left to right, through the stack when there
    // are several), then the simple ones straight into their registers.
    const computed = e.args.map((a, i) => i).filter((i) => !isSimple(e.args[i], em, locals));
    if (computed.length === 1) {
      emitExpr(e.args[computed[0]], em, locals, tys);
      A.mov(em, computed[0] + 1, 0);
    } else {
      computed.forEach((i) => { emitExpr(e.args[i], em, locals, tys); em.push(); });
      for (let k = computed.length - 1; k >= 0; k--) em.pop(computed[k] + 1);
    }
    e.args.forEach((a, i) => { if (!computed.includes(i)) emitSimple(a, i + 1, em, locals); });
  }
  A.intrinsic(em, e.name);
}

// peek/poke: an address `base + constant` uses the instruction's offset,
// variables kept in registers are used where they are, and poke(…, 0) stores
// the zero register.
const MEMORY_OPS = new Set(['peek8', 'peek16', 'peek32', 'peek64', 'poke8', 'poke16', 'poke32', 'poke64']);
function emitMemory(e, em, locals, tys) {
  const store = e.name.startsWith('poke');
  let base = e.args[0];
  let off = 0;
  if (base.k === 'bin' && (base.op === '+' || base.op === '-') && wholeNumber(base.r)) {
    const o = base.op === '+' ? base.r.v : -base.r.v;
    if (A.memOffsetOk(e.name, o)) { off = o; base = base.l; }
  }
  if (!store) {
    const br = regHome(base, locals);
    if (!br) emitExpr(base, em, locals, tys);
    A.loadAt(em, e.name, br || A.R[0], off);
    return;
  }
  const val = e.args[1];
  let br = regHome(base, locals);
  let vr = val.k === 'num' && val.v === 0 ? A.ZERO : regHome(val, locals);
  if (br && !vr) { emitExpr(val, em, locals, tys); vr = A.R[0]; }
  else if (!br && vr) { emitExpr(base, em, locals, tys); br = A.R[0]; }
  else if (!br && !vr) { emitPair(base, val, em, locals, tys); br = A.R[0]; vr = A.R[1]; }
  A.storeAt(em, e.name, br, off, vr);
  em.imm(0);
}

function emitCFfi(e, em, locals, tys) {
  const a = e.args;
  const line = e.line ? ` (line ${e.line})` : '';
  switch (e.name) {
    case 'c_fn': {
      arity(e, 1);
      if (a[0].k !== 'str' || !C_SYMBOL.test(a[0].v)) {
        throw fail(`c_fn() needs the C function's name as a text literal, e.g. c_fn("strlen")${line}`);
      }
      em.externs.add(a[0].v);
      A.addr(em, 0, a[0].v);
      return;
    }
    case 'c_mock':
      // The real C function is linked in; the hosted stand-in is not needed.
      arity(e, 2);
      em.imm(0);
      return;
    case 'c_call': {
      arity(e, 2);
      if (a[1].k !== 'list') throw fail(`c_call() needs its arguments as a list literal, e.g. c_call(f, [a, b])${line}`);
      const items = a[1].items;
      if (items.length > C_MAX_ARGS) throw fail(`c_call() passes at most ${C_MAX_ARGS} arguments to C, got ${items.length}${line}`);
      for (const it of items) {
        const k = kind(it, tys);
        if (k === 'str') throw fail(`c_call(): pass text to C as c_string(s), a NUL-terminated copy${line}`);
        if (k === 'float') throw unsupported('floating point', e.line);
      }
      emitExpr(a[0], em, locals, tys);
      em.push();
      for (const it of items) { emitExpr(it, em, locals, tys); em.push(); }
      A.cCall(em, items.length);         // pops the arguments, then the function
      return;
    }
    case 'c_export': {
      arity(e, 1);
      const f = a[0];
      const info = f.k === 'ref' && em.functions.get(f.name);
      if (!info || f.name.startsWith('__rt_')) {
        throw fail(`c_export() needs a function of this program, e.g. c_export(ref on_event)${line}`);
      }
      if (info.arity > C_MAX_ARGS) throw fail(`c_export(): C passes at most ${C_MAX_ARGS} arguments, but ${f.name} takes ${info.arity}${line}`);
      if (/^(sdev_|_start$|__)/.test(f.name)) throw fail(`c_export(): ${f.name} would clash with the runtime's own symbols; rename it${line}`);
      em.exports.set(f.name, info);
      A.addr(em, 0, f.name);
      return;
    }
    case 'c_string':
      arity(e, 1);
      emitCallWith(em, rtLabel(em, '__rt_c_string'), [() => emitStrExpr(a[0], em, locals, tys)]);
      return;
    case 'c_text':
      arity(e, 1);
      emitCallWith(em, rtLabel(em, '__rt_c_text'), [() => emitExpr(a[0], em, locals, tys)]);
      return;
  }
}

function emitStore(em, locals, name) {
  if (name === '_' && !em.reads.has('_')) {         // `set _ to …` keeps nothing
    // …so a bare `R0 = 0` result (poke, barrier, …) need not be made either.
    if (em.lines[em.lines.length - 1] === `    ${A.ZERO_RESULT}`) em.lines.pop();
    return;
  }
  if (locals && locals.has(name)) {
    const home = locals.get(name);
    // A value just computed into R0 goes straight into its register instead.
    if (typeof home === 'string' && A.retarget(em, home)) return;
    A.storeLocal(em, home, 0);
  }
  else A.storeGlobal(em, em.globalLabel(name));
}

function emitStmt(s, em, locals, ctx) {
  const tys = ctx.tys;
  if (s.line) em.line = s.line;           // for errors in expressions without one
  switch (s.k) {
    case 'say':
      if (s.expr.k === 'call' && s.expr.name === 'str' && s.expr.args.length === 1) {
        return emitStmt({ ...s, expr: s.expr.args[0] }, em, locals, ctx);
      }
      if (kind(s.expr, tys) === 'list') throw unsupported('say of a list (say join(xs, ", ") instead)', s.line);
      if (isJoin(s.expr, tys)) {
        // Print the pieces one after another instead of building the joined
        // text: nothing is freed on the heap, so a loop of says must not leak.
        for (let piece of joinPieces(s.expr, tys)) {
          // str(n) of a number prints the number.
          if (piece.k === 'call' && piece.name === 'str' && piece.args.length === 1 && !isStr(piece.args[0], tys)) piece = piece.args[0];
          emitExpr(piece, em, locals, tys);
          const pk = kind(piece, tys);
          callRuntime(em, pk === 'str' ? '__rt_print_str' : pk === 'float' ? '__rt_print_float' : '__rt_print_int');
        }
        em.imm(10);
        callRuntime(em, '__rt_putc');
        return;
      }
      emitExpr(s.expr, em, locals, tys);
      {
        const sk = kind(s.expr, tys);
        callRuntime(em, sk === 'str' ? '__rt_say_str' : sk === 'float' ? '__rt_say_float' : '__rt_say_int');
      }
      return;
    case 'set': {
      // Remember the value's kind (and a list's element kind) the way the
      // x86-64 backend does, so later uses pick text or number operations.
      if (s.expr.k === 'ref') tys.set(`@fnval:${s.name}`, FN_TYPES.get(s.expr.name) || 'int');
      const k = kind(s.expr, tys);
      tys.set(s.name, k);
      if (k === 'list') tys.set(`@elem:${s.name}`, elemTypeOf(s.expr, tys, FN_TYPES));
      emitExpr(s.expr, em, locals, tys);
      emitStore(em, locals, s.name);
      return;
    }
    case 'setIndex': {
      const target = { k: 'ident', name: s.name };
      checkIndexable(target, tys, s.line);
      const vt = kind(s.expr, tys);
      if (s.idx && s.idx.k === 'num' && s.idx.v === 0) tys.set(`@elem0:${s.name}`, vt);
      else if (vt !== 'int') tys.set(`@elem:${s.name}`, vt);
      if (isSimple(target, em, locals) && isSimple(s.idx, em, locals)) {
        // The value first, kept in R3 (the bounds check uses only R0..R2),
        // then the list and index, in place if they live in registers.
        emitExpr(s.expr, em, locals, tys);
        A.mov(em, 3, 0);
        const a = regHome(target, locals) || (emitSimple(target, 0, em, locals), A.R[0]);
        const b = regHome(s.idx, locals) || (emitSimple(s.idx, 1, em, locals), A.R[1]);
        A.elementAddr(em, rtLabel(em, '__rt_index_fault'), a, b);
        A.storeTo(em, 3, 0);             // [R0] = R3
        return;
      } else {
        emitExpr(target, em, locals, tys);
        em.push();
        emitExpr(s.idx, em, locals, tys);
        em.push();
        emitExpr(s.expr, em, locals, tys);
        A.mov(em, 3, 0);
        em.pop(1);
        em.pop(0);
        em.push(3);                      // keep the value across the check
      }
      emitElementAddr(em);
      em.pop(3);
      A.storeTo(em, 3, 0);               // [R0] = R3
      return;
    }
    case 'foreach': {
      // `for each x in xs … end`: a counted loop over two hidden slots, as in
      // the x86-64 backend.
      const it = kind(s.iter, tys);
      if (it === 'tome') throw unsupported('tomes', s.line);
      if (it === 'str') throw unsupported('`for each` over text (use split(s, "") first)', s.line);
      const idxName = `@fe_i${s.d}`;
      const seqName = `@fe_s${s.d}`;
      emitStmt({ k: 'set', name: seqName, expr: s.iter }, em, locals, ctx);
      emitStmt({ k: 'set', name: idxName, expr: { k: 'num', v: 0 } }, em, locals, ctx);
      const top = em.gensym('fetop');
      const cont = em.gensym('fecont');
      const end = em.gensym('feend');
      em.label(top);
      emitCondJump({ k: 'bin', op: '<', l: { k: 'ident', name: idxName },
        r: { k: 'call', name: 'length', args: [{ k: 'ident', name: seqName }] } }, end, false, em, locals, tys);
      emitStmt({ k: 'set', name: s.name,
        expr: { k: 'index', target: { k: 'ident', name: seqName }, idx: { k: 'ident', name: idxName } } }, em, locals, ctx);
      ctx.loops.push({ brk: end, cont });
      s.body.forEach((x) => emitStmt(x, em, locals, ctx));
      ctx.loops.pop();
      em.label(cont);
      emitStmt({ k: 'set', name: idxName,
        expr: { k: 'bin', op: '+', l: { k: 'ident', name: idxName }, r: { k: 'num', v: 1 } } }, em, locals, ctx);
      A.jump(em, top);
      em.label(end);
      return;
    }
    case 'if': {
      const elseL = em.gensym('else');
      const endL = em.gensym('endif');
      emitCondJump(s.cond, elseL, false, em, locals, tys);
      s.then_.forEach((x) => emitStmt(x, em, locals, ctx));
      if (s.else_ && s.else_.length) {
        A.jump(em, endL);
        em.label(elseL);
        s.else_.forEach((x) => emitStmt(x, em, locals, ctx));
        em.label(endL);
      } else em.label(elseL);
      return;
    }
    case 'while': {
      // Tested once on the way in, then at the bottom: one branch a round.
      const top = em.gensym('wtop');
      const test = em.gensym('wtest');
      const end = em.gensym('wend');
      emitCondJump(s.cond, end, false, em, locals, tys);
      em.label(top);
      ctx.loops.push({ brk: end, cont: test });
      s.body.forEach((x) => emitStmt(x, em, locals, ctx));
      ctx.loops.pop();
      em.label(test);
      emitCondJump(s.cond, top, true, em, locals, tys);
      em.label(end);
      return;
    }
    case 'break':
    case 'continue': {
      const loop = ctx.loops[ctx.loops.length - 1];
      if (!loop) throw fail(`${s.k} outside of a loop`);
      A.jump(em, s.k === 'break' ? loop.brk : loop.cont);
      return;
    }
    case 'return':
      if (s.expr) emitExpr(s.expr, em, locals, tys);
      else em.imm(0);
      A.jump(em, ctx.epilogue);
      return;
    case 'exprStmt':
      emitExpr(s.expr, em, locals, tys);
      return;
    default:
      throw unsupported(({
        setField: 'field assignment',
        attempt: '`attempt`/`rescue`', throw: '`throw`',
      })[s.k] || `the statement "${s.k}"`, s.line);
  }
}

// Frame offsets from the frame pointer: argument i (pushed by the caller in a
// 16-byte slot above the saved frame record) and local slot n.
const argOffset = (i) => 16 + 16 * i;
const localOffset = (slot) => -8 * (slot + 1);

// Where each variable of a function (or, with f null, of the main program)
// lives. The busiest — used more than once — get callee-saved registers, which
// the frame saves first; the rest get frame slots, and parameters not in a
// register stay where the caller pushed them. Main's variables that do not fit
// in the frame stay globals (left out of the homes). `_` that nothing reads
// needs no home: its stores are dropped.
function placeVariables(vars, weight, em, f) {
  vars = vars.filter((v) => v.name !== '_' || em.reads.has('_'));
  const w = (v) => weight.get(v.name) || 0;
  // A register costs a save and a restore (and a load for a parameter): worth
  // it for a variable used in a loop or more than four times.
  let inRegs = [...vars].sort((a, b) => w(b) - w(a)).filter((v) => w(v) > 4).slice(0, A.CALLEE_SAVED.length);
  const memCount = () => inRegs.length + vars.filter((v) => v.arg === undefined && !inRegs.includes(v)).length;
  // Register-kept parameters cost a save slot each: give them up if needed.
  while (f && memCount() > LOCAL_SLOTS && inRegs.some((v) => v.arg !== undefined)) {
    const i = inRegs.map((v) => v.arg !== undefined).lastIndexOf(true);
    inRegs.splice(i, 1);
  }
  if (f && memCount() > LOCAL_SLOTS) throw unsupported(`more than ${LOCAL_SLOTS} locals in ${f.name}`, f.line);
  const homes = new Map();
  const saved = [];
  const argLoads = [];
  const zeroed = [];
  inRegs.forEach((v, i) => {
    const reg = A.CALLEE_SAVED[i];
    saved.push([reg, localOffset(i)]);
    homes.set(v.name, reg);
    if (v.arg !== undefined) argLoads.push([reg, argOffset(v.arg)]);
    else zeroed.push(reg);
  });
  let next = inRegs.length;
  for (const v of vars) {
    if (homes.has(v.name)) continue;
    if (v.arg !== undefined) { homes.set(v.name, argOffset(v.arg)); continue; }
    if (!f && next >= MAIN_SLOTS) continue;   // (main only) stays a global
    homes.set(v.name, localOffset(next++));
    zeroed.push(homes.get(v.name));
  }
  return { homes, saved, argLoads, zeroed, frameSlots: next };
}

function enterFrame(em, place) {
  for (const [reg, off] of place.saved) A.saveReg(em, reg, off);
  for (const [reg, off] of place.argLoads) A.restoreReg(em, reg, off);
  for (const home of place.zeroed) A.zero(em, home);
}

function leaveFrame(em, place) {
  for (const [reg, off] of place.saved) A.restoreReg(em, reg, off);
}

// Every variable name an AST reads (identifiers, and lists stored into).
function readNames(node, out = new Set()) {
  if (Array.isArray(node)) { node.forEach((x) => readNames(x, out)); return out; }
  if (!node || typeof node !== 'object') return out;
  if (node.k === 'ident') out.add(node.name);
  if (node.k === 'setIndex') out.add(node.name);
  if (node.k === 'foreach') { out.add(`@fe_i${node.d}`); out.add(`@fe_s${node.d}`); }
  for (const v of Object.values(node)) if (v && typeof v === 'object') readNames(v, out);
  return out;
}

// How busy each variable is: uses, counted 8 times over per enclosing loop.
function useWeights(node, depth = 0, out = new Map()) {
  if (Array.isArray(node)) { node.forEach((x) => useWeights(x, depth, out)); return out; }
  if (!node || typeof node !== 'object') return out;
  const add = (n) => out.set(n, (out.get(n) || 0) + 8 ** Math.min(depth, 6));
  if (node.k === 'ident' || node.k === 'set' || node.k === 'setIndex') add(node.name);
  const inner = node.k === 'while' || node.k === 'foreach' ? depth + 1 : depth;
  if (node.k === 'foreach') { add(`@fe_i${node.d}`); add(`@fe_s${node.d}`); add(node.name); }
  for (const v of Object.values(node)) if (v && typeof v === 'object') useWeights(v, inner, out);
  return out;
}

const collectSets = (body, locals) =>
  collectSetNames(body, locals, (s) => [s.name, `@fe_i${s.d}`, `@fe_s${s.d}`]);

/** Compile v2 source to assembly for the bare-metal machine `arch`. */
// Whole-number literal arithmetic (`0 - 8`, `4 * 1024`) becomes one literal, so
// it can be an immediate. Only + - * on exact integers: nothing that rounds or
// traps, and nothing whose result a JS number could not hold exactly.
const FOLD = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b };
function foldConstants(node) {
  if (Array.isArray(node)) { node.forEach(foldConstants); return; }
  if (!node || typeof node !== 'object') return;
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (v && typeof v === 'object') foldConstants(v);
  }
  if (node.k === 'bin' && FOLD[node.op] && wholeNumber(node.l) && wholeNumber(node.r)) {
    const v = FOLD[node.op](node.l.v, node.r.v);
    if (Number.isSafeInteger(v)) {
      for (const key of ['l', 'r', 'op']) delete node[key];
      node.k = 'num';
      node.v = v;
    }
  }
}

// Small straight-line functions (`set` statements and a final `return`, calling
// no SDEV function) are inlined where a call is the whole value of a `set` or
// a `return`: their variables are renamed apart and parameters given plain
// arguments directly. The definitions stay, for `ref`, exports and handlers.
const INLINE_MAX_STATEMENTS = 4;
const INLINE_MAX_NODES = 40;
const INLINE_MAX_CALLER_LOCALS = 24;
function countNodes(node) {
  if (Array.isArray(node)) return node.reduce((n, x) => n + countNodes(x), 0);
  if (!node || typeof node !== 'object') return 0;
  return 1 + Object.values(node).reduce((n, v) => n + (v && typeof v === 'object' ? countNodes(v) : 0), 0);
}
function callsIn(node, out = new Set()) {
  if (Array.isArray(node)) { node.forEach((x) => callsIn(x, out)); return out; }
  if (!node || typeof node !== 'object') return out;
  if (node.k === 'call' || node.k === 'ref' || node.k === 'callv') out.add(node.name || '?');
  for (const v of Object.values(node)) if (v && typeof v === 'object') callsIn(v, out);
  return out;
}
function inlinable(f, names) {
  const body = f.body;
  if (!body.length || body.length > INLINE_MAX_STATEMENTS || countNodes(body) > INLINE_MAX_NODES) return false;
  if (body.some((st, i) => (i === body.length - 1 ? st.k !== 'return' || !st.expr : st.k !== 'set'))) return false;
  for (const c of callsIn(body)) if (names.has(c) || c === '?') return false;
  // Every variable is a parameter or set before it is read.
  const known = new Set(f.params);
  const sets = new Set(f.params);
  body.forEach((st) => { if (st.k === 'set') sets.add(st.name); });
  for (const st of body) {
    for (const r of readNames(st.expr)) if (sets.has(r) && !known.has(r)) return false;
    if (st.k === 'set') known.add(st.name);
  }
  return true;
}
function renameIdents(node, map) {
  if (Array.isArray(node)) return node.map((x) => renameIdents(x, map));
  if (!node || typeof node !== 'object') return node;
  if (node.k === 'ident' && map.has(node.name)) return structuredClone(map.get(node.name));
  const out = {};
  for (const [key, v] of Object.entries(node)) out[key] = v && typeof v === 'object' ? renameIdents(v, map) : v;
  return out;
}
function inlineSmallFunctions(funcs, main) {
  const names = new Set(funcs.map((f) => f.name));
  const small = new Map(funcs.filter((f) => inlinable(f, names)).map((f) => [f.name, f]));
  if (!small.size) return;
  const underscoreRead = readNames(funcs.map((f) => f.body)).has('_') || readNames(main).has('_');
  let n = 0;
  const expand = (stmts, caller) => {
    const out = [];
    for (const st of stmts) {
      for (const key of ['body', 'then_', 'else_']) if (Array.isArray(st[key])) st[key] = expand(st[key], caller);
      const call = st.expr;
      const f = (st.k === 'set' || st.k === 'return' || st.k === 'exprStmt') && call && call.k === 'call' && small.get(call.name);
      if (!f || f === caller.f || call.args.length !== f.params.length || callsIn(call.args).size) { out.push(st); continue; }
      const sets = new Set();
      f.body.forEach((b) => { if (b.k === 'set') sets.add(b.name); });
      if (caller.f && caller.count + f.params.length + sets.size > INLINE_MAX_CALLER_LOCALS) { out.push(st); continue; }
      const id = n++;
      const map = new Map();
      const head = [];
      f.params.forEach((p, i) => {
        const a = call.args[i];
        if (!sets.has(p) && (a.k === 'num' || a.k === 'str' || a.k === 'ident')) map.set(p, a);
        else {
          map.set(p, { k: 'ident', name: `__inl${id}_${p}` });
          head.push({ k: 'set', name: `__inl${id}_${p}`, expr: a, line: st.line });
        }
      });
      // `return v` of a local set once: v is the caller's own variable.
      const ret = f.body[f.body.length - 1].expr;
      const into = st.k === 'set' && st.name !== '_' && ret.k === 'ident' && sets.has(ret.name) && ret.name !== '_' &&
        !f.params.includes(ret.name) && f.body.filter((b) => b.k === 'set' && b.name === ret.name).length === 1 &&
        !readNames(f.body).has(st.name) && !readNames(call.args).has(st.name) ? ret.name : null;
      for (const v of sets) {
        if (v === '_' && !underscoreRead) continue;   // discarded, as in the callee
        if (v === into) map.set(v, { k: 'ident', name: st.name });
        else if (!map.has(v) || f.params.includes(v)) map.set(v, { k: 'ident', name: `__inl${id}_${v}` });
      }
      const body = f.body.map((b) => {
        const r = renameIdents(b, map);
        if (r.k === 'set' && map.has(b.name)) r.name = map.get(b.name).name;
        r.line = st.line;
        return r;
      });
      const last = body.pop();
      if (caller.f) caller.count += head.length + sets.size;
      out.push(...head, ...body);
      if (!into) out.push({ ...st, expr: last.expr });
    }
    return out;
  };
  for (const f of funcs) {
    const slots = new Map();
    f.params.forEach((p, i) => slots.set(p, i));
    collectSets(f.body, slots);
    f.body = expand(f.body, { f, count: slots.size });
  }
  const top = expand(main, { f: null, count: 0 });
  main.splice(0, main.length, ...top);
}

export function generateAsmBaremetal(source, arch, opts = {}) {
  A = arch;
  const read = opts.readModule || defaultReadModule;
  const readModule = (p) => (HW_LIBRARY.test(p) ? '' : read(p));
  const { ast, classes } = parseWithKinds(source, readModule);
  foldConstants(ast);
  const em = new Emitter();
  const userFuncs = ast.filter((s) => s.k === 'func' && !HW_INTRINSICS.has(s.name));
  const main = ast.filter((s) => s.k !== 'func');
  if (classes && classes.size) throw unsupported('objects (`kind`)', null);
  const preludeFuncs = structuredClone(prelude());
  inlineSmallFunctions([...userFuncs, ...preludeFuncs], main);
  FN_TYPES = inferFnTypes(userFuncs, main, classes);
  FN_TYPES.set('c_text', 'str');         // a C string read back as text
  FN_TYPES.set('__as_float', 'float');   // runtime-float.sdev: a word read as a float
  FN_TYPES.set('__f64', 'float');
  for (const f of preludeFuncs) if (f.name.startsWith('__rtf_')) FN_TYPES.set(f.name, 'float');
  em.externs = new Set();
  em.symbols = new Map();
  em.exports = new Map();
  em.knownGlobals = new Map();
  collectSets(main, em.knownGlobals);
  const funcs = [...userFuncs, ...preludeFuncs];
  for (const f of funcs) em.functions.set(f.name, { arity: f.params.length, label: `sdev_fn_${f.name}` });
  for (const [sym, fn] of Object.entries({ ...RUNTIME_EXPORTS, ...(A.RUNTIME_EXPORTS || {}) })) {
    em.exports.set(sym, em.functions.get(fn));
  }
  const handler = funcs.find((f) => f.name === 'on_interrupt');
  if (handler && handler.params.length !== 1) {
    throw fail('on_interrupt must take exactly one parameter, the interrupt id (to on_interrupt with id)');
  }

  em.L(`${A.comment} Generated by src/lang-bridge/native/codegen-${A.name}.mjs — do not edit by hand.`);
  em.I('.text');
  em.I('.globl sdev_main');

  // Names a function reads that are not its own: they must stay globals.
  // Every other variable of the main program lives in main's frame.
  const sharedNames = new Set();
  em.reads = new Set();
  const funcLocals = new Map();
  for (const f of funcs) {
    const slots = new Map();
    f.params.forEach((p, i) => slots.set(p, i));
    collectSets(f.body, slots);
    funcLocals.set(f, slots);
    for (const name of readNames(f.body)) {
      em.reads.add(name);
      if (!slots.has(name)) sharedNames.add(name);
    }
  }
  for (const name of readNames(main)) em.reads.add(name);

  for (const f of funcs) {
    const slots = funcLocals.get(f);
    const vars = [...slots].map(([name, slot]) => ({ name, arg: slot < f.params.length ? slot : undefined }));
    const place = placeVariables(vars, useWeights(f.body), em, f);
    const locals = place.homes;
    em.I(A.align);
    // The runtime's interrupt entry finds the handler through a weak reference.
    if (f.name === 'on_interrupt') em.I(`.globl ${em.functions.get(f.name).label}`);
    em.label(em.functions.get(f.name).label);
    A.frame(em, Math.max(2, place.frameSlots));
    enterFrame(em, place);
    // Parameter kinds come from the call sites, as in the x86-64 backend.
    // (The prelude is all numbers and addresses: it never sees the program's
    // global kinds.)
    const ptys = new Map(f.name.startsWith('__rt_') ? [] : (FN_TYPES._globals || []));
    f.params.forEach((p, i) => {
      const t = FN_TYPES.get(`@param:${f.name}:${i}`);
      if (t) ptys.set(p, t); else ptys.delete(p);
    });
    // A text local read before it is set is the empty text, not address 0.
    for (const [lname, slot] of slots) {
      if (slot >= f.params.length && locals.has(lname) && ptys.get(lname) === 'str') {
        A.addr(em, 0, em.strLabel(''));
        A.storeLocal(em, locals.get(lname), 0);
      }
    }
    const epilogue = em.gensym('ret');
    const ctx = { epilogue, tys: ptys, loops: [] };
    f.body.forEach((s) => emitStmt(s, em, locals, ctx));
    em.imm(0);
    em.label(epilogue);
    leaveFrame(em, place);
    A.unframe(em);
  }

  // The main program's variables that no function reads live in main's frame
  // or registers (zeroed, as globals are); the rest stay global memory.
  const weight = useWeights(main);
  const mainVars = [...em.knownGlobals.keys()].filter((n) => !sharedNames.has(n))
    .sort((a, b) => (weight.get(b) || 0) - (weight.get(a) || 0)).map((name) => ({ name }));
  const mainPlace = placeVariables(mainVars, weight, em, null);
  em.I(A.align);
  em.label('sdev_main');
  A.frame(em, Math.max(2, mainPlace.frameSlots));
  enterFrame(em, mainPlace);
  const mainCtx = { epilogue: '.Lmain_ret', tys: new Map(FN_TYPES._globals || []), loops: [] };
  main.forEach((s) => emitStmt(s, em, mainPlace.homes, mainCtx));
  em.label('.Lmain_ret');
  em.imm(0);
  leaveFrame(em, mainPlace);
  A.unframe(em);

  // C entry points: `to f with a b` exported by c_export(ref f) is callable
  // from C as `long f(long a, long b)` under the plain name f.
  for (const [name, info] of em.exports) {
    // (emitted after main: c_export calls are found while compiling it)
    em.I(`.globl ${name}`);
    em.I(A.align);
    em.label(name);
    A.cEntry(em, info.label, info.arity);
  }

  em.I('.section .rodata');
  // link_addr: each symbol's address, so it can lie anywhere in 64 bits.
  em.I('.p2align 3');
  for (const [sym, lbl] of em.symbols) {
    em.label(lbl);
    em.I(`.quad ${sym}`);
  }
  for (const [lit, lbl] of em.strings) {
    const bytes = Buffer.from(lit, 'utf8');
    em.I('.p2align 3');
    em.label(lbl);
    em.I(`.quad ${bytes.length}`);
    if (bytes.length) em.I(`.byte ${[...bytes].join(', ')}`);
  }

  em.I('.bss');
  em.I('.p2align 3');
  for (const [, lbl] of em.globals) {
    em.label(lbl);
    em.I('.quad 0');
  }
  return em.lines.join('\n') + '\n';
}
