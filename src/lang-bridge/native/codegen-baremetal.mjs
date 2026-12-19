// The architecture-neutral half of SDEV's bare-metal backends.
//
// Lowers a v2 program, plus the text/list prelude written in SDEV
// (prelude-aarch64.sdev, which uses only intrinsics and so serves every
// architecture), to assembly for one machine. The machine itself is an
// "arch" object: codegen-aarch64.mjs (ARM64) and codegen-riscv64.mjs
// (RV64IMA) each supply one. It has a handful of registers R[0..5], an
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

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseWithKinds } from '../v2-parser.mjs';
import { defaultReadModule } from '../prelink.mjs';
import { collectSets as collectSetNames } from '../v2-types.mjs';
import { typeOf, elemTypeOf, inferFnTypes } from './codegen-x64.mjs';

const PRELUDE_PATH = join(dirname(fileURLToPath(import.meta.url)), 'prelude-aarch64.sdev');
let preludeAst = null;
function prelude() {
  if (!preludeAst) preludeAst = parseWithKinds(readFileSync(PRELUDE_PATH, 'utf8')).ast;
  return preludeAst;
}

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
  http_get: 'networking', random: 'random numbers', num: 'floating point',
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

const LOCAL_SLOTS = 32;

// Per-compile state: the static function kinds and the target machine.
let FN_TYPES = new Map();
let A = null;
const kind = (e, tys) => typeOf(e, tys, FN_TYPES);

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
function emitCallWith(em, label, argEmitters) {
  for (let i = argEmitters.length - 1; i >= 0; i--) {
    argEmitters[i]();
    em.push();
  }
  em.call(label);
  if (argEmitters.length) A.drop(em, argEmitters.length);
}

function rtLabel(em, name) {
  return em.functions.get(name).label;
}

// Evaluate e as text: numbers become their decimal text, as with str().
function emitStrExpr(e, em, locals, tys) {
  const k = kind(e, tys);
  if (k === 'list') throw unsupported('turning a list into text (use join)', e.line);
  if (k === 'float' || k === 'tome') throw unsupported(k === 'float' ? 'floating point' : 'tomes', e.line);
  emitExpr(e, em, locals, tys);
  if (k !== 'str') emitCallWith(em, rtLabel(em, '__rt_str_int'), [() => {}]);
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
      else emitExpr(a[0], em, locals, tys);
      return true;
    case 'abs':
      need(1);
      emitExpr(a[0], em, locals, tys);
      A.abs(em);
      return true;
    case 'min': case 'max':
      need(2);
      emitExpr(a[0], em, locals, tys);
      em.push();
      emitExpr(a[1], em, locals, tys);
      em.pop(1);
      A.minmax(em, n === 'min');       // R0 = min/max(R1, R0)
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

function emitExpr(e, em, locals, tys) {
  switch (e.k) {
    case 'num':
      if (!Number.isInteger(e.v)) throw unsupported('a fractional number', e.line);
      em.imm(e.v);
      return;
    case 'fnum': throw unsupported('floating point', e.line);
    case 'str':
      A.addr(em, 0, em.strLabel(e.v));
      return;
    case 'ident':
      if (locals && locals.has(e.name)) {
        A.loadLocal(em, locals.get(e.name));
      } else {
        if (!em.knownGlobals.has(e.name)) {
          throw fail(`unknown name ${e.name}${e.line ? ` (line ${e.line})` : ''} — it is never set`);
        }
        A.loadGlobal(em, em.globalLabel(e.name));
      }
      return;
    case 'un':
      emitExpr(e.x, em, locals, tys);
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
      for (const side of [e.l, e.r]) {
        const k = kind(side, tys);
        if (k === 'float') throw unsupported('floating point', e.line);
        if (k === 'list' && e.op !== 'is' && e.op !== 'isnot') throw unsupported(`operator ${e.op} on lists`, e.line);
      }
      if (e.op === 'and' || e.op === 'or') {
        const short = em.gensym(e.op);
        emitExpr(e.l, em, locals, tys);
        (e.op === 'and' ? A.beqz : A.bnez)(em, short);
        emitExpr(e.r, em, locals, tys);
        em.label(short);
        A.bool(em);
        return;
      }
      emitExpr(e.l, em, locals, tys);
      em.push();
      emitExpr(e.r, em, locals, tys);
      A.mov(em, 1, 0);
      em.pop(0); // R0 = L, R1 = R
      if (!A.binop(em, e.op)) throw unsupported(`operator ${e.op}`, e.line);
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
      emitExpr(e.target, em, locals, tys);
      em.push();
      emitExpr(e.idx, em, locals, tys);
      A.mov(em, 1, 0);
      em.pop(0);
      emitElementAddr(em);
      A.load(em);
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
      emitCallWith(em, info.label, e.args.map((a) => () => emitExpr(a, em, locals, tys)));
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
      for (let i = e.args.length - 1; i >= 0; i--) {
        emitExpr(e.args[i], em, locals, tys);
        em.push();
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
  if (e.name === 'asm') {
    if (e.args[0].k !== 'str') throw fail(`asm() needs a text literal, e.g. asm("${A.asmExample}")`);
    for (const ins of e.args[0].v.split(/[;\n]/)) {
      const t = ins.trim();
      if (t) em.I(t);
    }
    em.imm(0);
    return;
  }
  if (e.name === 'task_spawn') {
    const fn = e.args[0];
    if (fn.k === 'ref') {
      const info = em.functions.get(fn.name);
      if (info && info.arity !== 1) {
        throw fail(`task_spawn runs ${fn.name} with one argument, but it takes ${info.arity} (write: to ${fn.name} with arg)`);
      }
    }
  }
  if (n === 1) emitExpr(e.args[0], em, locals, tys);
  else if (n > 1) {
    e.args.forEach((a) => { emitExpr(a, em, locals, tys); em.push(); });
    for (let r = n; r >= 1; r--) em.pop(r);
  }
  A.intrinsic(em, e.name);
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
  if (locals && locals.has(name)) A.storeLocal(em, locals.get(name));
  else A.storeGlobal(em, em.globalLabel(name));
}

function emitStmt(s, em, locals, ctx) {
  const tys = ctx.tys;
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
          em.call(isStr(piece, tys) ? 'sdev_print_str' : 'sdev_print_int');
        }
        em.imm(10);
        em.call('sdev_putc');
        return;
      }
      if (kind(s.expr, tys) === 'float') throw unsupported('floating point', s.line);
      emitExpr(s.expr, em, locals, tys);
      em.call(isStr(s.expr, tys) ? 'sdev_say_str' : 'sdev_say_int');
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
      emitExpr(target, em, locals, tys);
      em.push();
      emitExpr(s.idx, em, locals, tys);
      em.push();
      emitExpr(s.expr, em, locals, tys);
      A.mov(em, 3, 0);
      em.pop(1);
      em.pop(0);
      em.push(3);                        // keep the value across the check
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
      emitExpr({ k: 'bin', op: '<', l: { k: 'ident', name: idxName },
        r: { k: 'call', name: 'length', args: [{ k: 'ident', name: seqName }] } }, em, locals, tys);
      A.beqz(em, end);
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
      emitExpr(s.cond, em, locals, tys);
      A.beqz(em, elseL);
      s.then_.forEach((x) => emitStmt(x, em, locals, ctx));
      A.jump(em, endL);
      em.label(elseL);
      if (s.else_) s.else_.forEach((x) => emitStmt(x, em, locals, ctx));
      em.label(endL);
      return;
    }
    case 'while': {
      const top = em.gensym('wtop');
      const end = em.gensym('wend');
      em.label(top);
      emitExpr(s.cond, em, locals, tys);
      A.beqz(em, end);
      ctx.loops.push({ brk: end, cont: top });
      s.body.forEach((x) => emitStmt(x, em, locals, ctx));
      ctx.loops.pop();
      A.jump(em, top);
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

const collectSets = (body, locals) =>
  collectSetNames(body, locals, (s) => [s.name, `@fe_i${s.d}`, `@fe_s${s.d}`]);

/** Compile v2 source to assembly for the bare-metal machine `arch`. */
export function generateAsmBaremetal(source, arch, opts = {}) {
  A = arch;
  const read = opts.readModule || defaultReadModule;
  const readModule = (p) => (HW_LIBRARY.test(p) ? '' : read(p));
  const { ast, classes } = parseWithKinds(source, readModule);
  const em = new Emitter();
  const userFuncs = ast.filter((s) => s.k === 'func' && !HW_INTRINSICS.has(s.name));
  const main = ast.filter((s) => s.k !== 'func');
  if (classes && classes.size) throw unsupported('objects (`kind`)', null);
  FN_TYPES = inferFnTypes(userFuncs, main, classes);
  FN_TYPES.set('c_text', 'str');         // a C string read back as text
  em.externs = new Set();
  em.exports = new Map();
  em.knownGlobals = new Map();
  collectSets(main, em.knownGlobals);
  const funcs = [...userFuncs, ...prelude()];
  for (const f of funcs) em.functions.set(f.name, { arity: f.params.length, label: `sdev_fn_${f.name}` });
  const handler = funcs.find((f) => f.name === 'on_interrupt');
  if (handler && handler.params.length !== 1) {
    throw fail('on_interrupt must take exactly one parameter, the interrupt id (to on_interrupt with id)');
  }

  em.L(`${A.comment} Generated by src/lang-bridge/native/codegen-${A.name}.mjs — do not edit by hand.`);
  em.I('.text');
  em.I('.globl sdev_main');

  for (const f of funcs) {
    const locals = new Map();
    f.params.forEach((p, i) => locals.set(p, i));
    collectSets(f.body, locals);
    if (locals.size > LOCAL_SLOTS) throw unsupported(`more than ${LOCAL_SLOTS} locals in ${f.name}`, f.line);
    em.I(A.align);
    // The runtime's interrupt entry finds the handler through a weak reference.
    if (f.name === 'on_interrupt') em.I(`.globl ${em.functions.get(f.name).label}`);
    em.label(em.functions.get(f.name).label);
    A.frame(em, LOCAL_SLOTS);
    em.imm(0);
    for (let si = f.params.length; si < locals.size; si++) A.storeLocal(em, si);
    f.params.forEach((_p, i) => {
      A.loadArg(em, i);
      A.storeLocal(em, i);
    });
    // Parameter kinds come from the call sites, as in the x86-64 backend.
    // (The prelude is all numbers and addresses: it never sees the program's
    // global kinds.)
    const ptys = new Map(f.name.startsWith('__rt_') ? [] : (FN_TYPES._globals || []));
    f.params.forEach((p, i) => {
      const t = FN_TYPES.get(`@param:${f.name}:${i}`);
      if (t) ptys.set(p, t); else ptys.delete(p);
    });
    // A text local read before it is set is the empty text, not address 0.
    for (const [lname, slot] of locals) {
      if (slot >= f.params.length && ptys.get(lname) === 'str') {
        A.addr(em, 0, em.strLabel(''));
        A.storeLocal(em, slot);
      }
    }
    const epilogue = em.gensym('ret');
    const ctx = { epilogue, tys: ptys, loops: [] };
    f.body.forEach((s) => emitStmt(s, em, locals, ctx));
    em.imm(0);
    em.label(epilogue);
    A.unframe(em);
  }

  em.I(A.align);
  em.label('sdev_main');
  A.frame(em, 2);
  const mainCtx = { epilogue: '.Lmain_ret', tys: new Map(FN_TYPES._globals || []), loops: [] };
  main.forEach((s) => emitStmt(s, em, null, mainCtx));
  em.label('.Lmain_ret');
  em.imm(0);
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
