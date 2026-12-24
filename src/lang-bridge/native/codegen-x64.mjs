// SDEV → x86-64 GAS assembly (AT&T syntax, Linux SysV ABI).
//
// Emits a *.s* file that, when assembled with `as` and linked with `ld`
// against lang/native/runtime.s, produces a static ELF that runs the
// bootstrap subset of SDEV (integers, if/while, functions, recursion, say).
//
// This is the "desktop / out-of-browser" backend. The browser IDE keeps
// using the WASM seed VM. Both backends share the SAME parser
// (lang/bootstrap/compile.mjs → parse), so a program that runs in the
// browser under V2-WASM will produce the same output as a native ELF.
//
// Calling convention: params passed on the stack (right→left), caller
// cleans up. Return value in %rax. All values are 64-bit signed integers.
// Local slot N lives at -8*(N+1)(%rbp). We reserve up to 16 locals per fn.

import { parseWithKinds } from '../v2-parser.mjs';
import { nativeText } from './native-files.mjs';
import { collectSets as collectSetNames, resolveMethodReturnType } from '../v2-types.mjs';

const LOCAL_SLOTS = 32;


// ---------------------------------------------------------------------------
// Milestone 6c — static value kinds.
//
// Native values are all 64-bit words. A word is either an integer, a pointer
// to a heap string ([i64 len][bytes]) or a pointer to a heap list
// ([i64 count][words]). Which one it is has to be decided at compile time,
// exactly like the WASM codegen does, so `say` can pick say_str vs say_int
// and `+` can pick addq vs sdev_concat.
// ---------------------------------------------------------------------------

const STR_BUILTINS = new Set(['concat', 'chr', 'str', 'text', 'upper', 'lower', 'trim', 'replace', 'substring', 'substr', 'join',
  // Milestone 6g — host I/O
  'read_file', 'input', 'env', 'http_get']);
const INT_BUILTINS = new Set(['length', 'len', 'ord', 'abs', 'contains', 'index_of', 'find', 'has', 'min', 'max', 'int',
  'write_file', 'file_exists', 'append_file', 'now_ms',
  // Milestone 6i — sequence + numeric library
  'sum', 'f2i', 'fbyte']);
const LIST_BUILTINS = new Set(['list_new', 'mklist', 'split', 'keys', 'values', 'args', 'range']);
const TOME_BUILTINS = new Set(['tome_new', 'tset']);
// Milestone 6e — builtins that yield an IEEE-754 double (raw bits in a word).
const FLOAT_BUILTINS = new Set(['sqrt', 'fsqrt', 'floor', 'ffloor', 'ceil', 'fceil', 'round', 'fround',
  'sin', 'fsin', 'cos', 'fcos', 'exp', 'fexp', 'log', 'flog', 'pow', 'fpow', 'random', 'num',
  // Milestone 6i
  'tan', 'ftan', 'fabs', 'fneg', 'i2f']);


// The 64-bit pattern of a double, as an unsigned decimal for `movabsq`.
function f64bits(v) {
  const b = new DataView(new ArrayBuffer(8));
  b.setFloat64(0, v, true);
  return b.getBigUint64(0, true).toString();
}

export function typeOf(e, tys, fnTypes) {
  switch (e.k) {
    case 'fnum': return 'float';
    case 'str': return 'str';
    case 'list': return 'list';
    case 'tome': return 'tome';
    // Milestone 6f: an object is a tome; a function value is an opaque word.
    case 'new': return 'tome';
    case 'ref': case 'lambda': return 'int';
    case 'callv':
      return (e.target.k === 'ident' && tys.get(`@fnval:${e.target.name}`)) || 'int';

    case 'field': return (fnTypes && fnTypes.get(`@field:${e.name}`)) || 'int';
    case 'mcall': return methodRetType(fnTypes, e.m);
    case 'ident': return tys.get(e.name) || 'int';
    case 'index': {
      // Milestone 6d: a tome read yields the kind stored under that key; a
      // list read yields the list's recorded element kind.
      const tt = typeOf(e.target, tys, fnTypes);
      if (tt === 'tome') return tys.get(tomeValKey(e)) || 'int';
      if (e.target.k === 'list') return elemTypeOf(e.target, tys, fnTypes);
      const base = e.target.k === 'ident' ? e.target.name : null;
      if (base && e.idx && e.idx.k === 'num' && e.idx.v === 0 && tys.has(`@elem0:${base}`)) {
        return tys.get(`@elem0:${base}`);
      }
      return (base && tys.get(`@elem:${base}`)) || 'int';
    }
    case 'un': return e.op === '-' ? typeOf(e.x, tys, fnTypes) : 'int';
    case 'bin':
      if (e.op === '+') {
        if (typeOf(e.l, tys, fnTypes) === 'str' || typeOf(e.r, tys, fnTypes) === 'str') return 'str';
      }
      if ('+-*/'.includes(e.op) && e.op.length === 1 &&
          (typeOf(e.l, tys, fnTypes) === 'float' || typeOf(e.r, tys, fnTypes) === 'float')) return 'float';
      return 'int';
    case 'call':
      if (e.name === 'random' && e.args && e.args.length === 1) return 'int';
      if (FLOAT_BUILTINS.has(e.name)) return 'float';
      if (STR_BUILTINS.has(e.name)) return 'str';
      if (LIST_BUILTINS.has(e.name)) return 'list';
      if (TOME_BUILTINS.has(e.name)) return 'tome';
      if (INT_BUILTINS.has(e.name)) return 'int';
      return (fnTypes && fnTypes.get(e.name)) || 'int';
    default: return 'int';
  }
}

// Milestone 6f — a method call is typed by name, exactly like the WASM
// backend: the receiver's class is not tracked statically, so any declared
// method of that name that returns text makes the call string-typed.
function methodRetType(fnTypes, key) {
  if (!fnTypes) return 'int';
  return resolveMethodReturnType(fnTypes._classes, (fn) => fnTypes.get(fn), key);
}


// The kind of the elements a list-valued expression holds, as far as the
// compiler can tell statically.
export function elemTypeOf(e, tys, fnTypes) {
  if (e.k === 'list') return e.items.length ? typeOf(e.items[0], tys, fnTypes) : 'int';
  if (e.k === 'call' && (e.name === 'split' || e.name === 'keys' || e.name === 'args')) return 'str';
  if (e.k === 'ident') return tys.get(`@elem:${e.name}`) || 'int';
  return 'int';
}

// Key under which the value kind of `t["k"]` is remembered, so
// `set t["name"] to "ada"` followed by `say t["name"]` prints text.
export function tomeValKey(e) {
  const base = e.target.k === 'ident' ? e.target.name : '?';
  const k = e.idx && e.idx.k === 'str' ? e.idx.v : '?';
  return `@tome:${base}:${k}`;
}


// Return type of each user function: the join of its `return` expressions,
// evaluated with the types known for its own assignments. Params are ints.
export function inferFnTypes(funcs, mainBody = [], classes = null) {
  const fnTypes = new Map();
  const globalTys = new Map();
  fnTypes._classes = classes;
  fnTypes._globals = globalTys;
  const byName = new Map(funcs.map(f => [f.name, f]));

  // Milestone 6e: parameter kinds are inferred from call sites, so a function
  // that is only ever called with floats treats its parameter as a float.
  const noteCalls = (e, tys) => {
    if (!e || typeof e !== 'object') return;
    if (e.k === 'call') {
      const f = byName.get(e.name);
      if (f) {
        e.args.forEach((arg, i) => {
          const t = typeOf(arg, tys, fnTypes);
          const key = `@param:${e.name}:${i}`;
          if (t !== 'int' && !fnTypes.has(key)) fnTypes.set(key, t);
        });
      }
      (e.args || []).forEach(a => noteCalls(a, tys));
      return;
    }
    for (const v of Object.values(e)) {
      if (Array.isArray(v)) v.forEach(x => noteCalls(x, tys));
      else if (v && typeof v === 'object') noteCalls(v, tys);
    }
  };
  for (let pass = 0; pass < 20; pass++) {
    const beforeFn = fnTypes.size;
    const beforeGlob = globalTys.size;
    for (const f of [{ name: null, params: [], body: mainBody }, ...funcs]) {
      const tys = new Map(globalTys);
      const localNames = new Set(f.params || []);
      if (f.name) {
        const tmpLoc = new Map();
        (f.params || []).forEach((p, i) => tmpLoc.set(p, i));
        collectSets(f.body, tmpLoc);
        for (const k of tmpLoc.keys()) localNames.add(k);
      }
      for (const [i, p] of (f.params || []).entries()) {
        const t = f.name && fnTypes.get(`@param:${f.name}:${i}`);
        if (t) tys.set(p, t);
      }
      let t = (f.name && fnTypes.get(f.name)) || 'int';
      const walk = (body) => {
        for (const s of body) {
          noteCalls(s, tys);
          if (s.k === 'set') {
            const vt = typeOf(s.expr, tys, fnTypes);
            tys.set(s.name, vt);
            if (!f.name || !localNames.has(s.name)) {
              if (vt !== 'int') globalTys.set(s.name, vt);
            }
            if (vt === 'list') {
              const et = elemTypeOf(s.expr, tys, fnTypes);
              if (et !== 'int') {
                tys.set(`@elem:${s.name}`, et);
                if (!f.name || !localNames.has(s.name)) globalTys.set(`@elem:${s.name}`, et);
              }
            }
          }
          if (s.k === 'setIndex') {
            const target = { k: 'ident', name: s.name };
            const isTome = typeOf(target, tys, fnTypes) === 'tome';
            const vt = typeOf(s.expr, tys, fnTypes);
            if (isTome) {
              if (vt !== 'int') {
                const tk = tomeValKey({ target, idx: s.idx });
                tys.set(tk, vt);
                if (!f.name || !localNames.has(s.name)) globalTys.set(tk, vt);
              }
            } else if (s.idx && s.idx.k === 'num' && s.idx.v === 0) {
              tys.set(`@elem0:${s.name}`, vt);
              if (!f.name || !localNames.has(s.name)) globalTys.set(`@elem0:${s.name}`, vt);
              if (vt !== 'int' && !tys.has(`@elem:${s.name}`)) {
                tys.set(`@elem:${s.name}`, vt);
                if (!f.name || !localNames.has(s.name)) globalTys.set(`@elem:${s.name}`, vt);
              }
            } else if (vt !== 'int') {
              tys.set(`@elem:${s.name}`, vt);
              if (!f.name || !localNames.has(s.name)) globalTys.set(`@elem:${s.name}`, vt);
            }
          }
          // Milestone 6f: remember the kind written into each field name, so
          // `say p.name` picks say_str.
          if (s.k === 'setField') {
            const ft = typeOf(s.expr, tys, fnTypes);
            if (ft !== 'int') fnTypes.set(`@field:${s.field}`, ft);
          }
          if (s.k === 'if') { walk(s.then_); if (s.else_) walk(s.else_); }
          if (s.k === 'while') walk(s.body);
          if (s.k === 'foreach') walk(s.body);
          if (s.k === 'attempt') {
            walk(s.body);
            if (s.errName) tys.set(s.errName, 'str');
            walk(s.rescue_);
          }
          if (s.k === 'return' && s.expr) {
            const rt = typeOf(s.expr, tys, fnTypes);
            if (rt !== 'int') t = rt;
          }
        }
      };

      walk(f.body);
      if (f.name && t !== 'int') fnTypes.set(f.name, t);
    }
    if (fnTypes.size === beforeFn && globalTys.size === beforeGlob && pass >= 2) break;
  }
  return fnTypes;
}

class NativeEmitter {
  constructor() {
    this.lines = [];
    this.strings = new Map();   // literal → label
    this.globals = new Map();   // name → .bss label
    this.functions = new Map(); // name → { arity, label }
    this.classes = new Map();   // Milestone 6f: kind name → methods
    this.lambdas = [];          // Milestone 6f: pending closure bodies
    this.labelSeq = 0;
  }

  L(s = '') { this.lines.push(s); }
  gensym(prefix) { return `.L${prefix}${this.labelSeq++}`; }
  strLabel(s) {
    if (this.strings.has(s)) return this.strings.get(s);
    const lbl = `.LC${this.strings.size}`;
    this.strings.set(s, lbl);
    return lbl;
  }
  globalLabel(name) {
    if (!this.globals.has(name)) {
      // Hidden loop variables use '@' in their names; asm labels cannot.
      this.globals.set(name, `sdev_g_${name.replace(/[^A-Za-z0-9_]/g, '_')}`);
    }
    return this.globals.get(name);
  }
}

function emitExpr(e, em, locals, tys = new Map(), fnTypes = new Map()) {
  // Every expression leaves its value in %rax.
  switch (e.k) {
    case 'num':
      // Words are 64 bits: literals past 32 bits (0x8000_0000) need movabsq.
      if (e.v === (e.v | 0)) em.L(`    movq $${e.v}, %rax`);
      else em.L(`    movabsq $${BigInt.asIntN(64, e.big ?? BigInt(Math.trunc(e.v)))}, %rax`);
      return;
    case 'fnum':
      em.L(`    movabsq $${f64bits(e.v)}, %rax`);
      return;
    case 'str': {
      const lbl = em.strLabel(e.v);
      em.L(`    leaq ${lbl}(%rip), %rax`);
      return;
    }
    case 'ident':
      if (locals && locals.has(e.name)) {
        const slot = locals.get(e.name);
        em.L(`    movq -${8 * (slot + 1)}(%rbp), %rax`);
      } else {
        em.L(`    movq ${em.globalLabel(e.name)}(%rip), %rax`);
      }
      return;
    case 'un':
      if (e.op === '-') {
        emitExpr(e.x, em, locals, tys, fnTypes);
        if (typeOf(e.x, tys, fnTypes) === 'float') {
          // Flip the IEEE-754 sign bit.
          em.L('    movabsq $-9223372036854775808, %rcx');
          em.L('    xorq %rcx, %rax');
        } else {
          em.L('    negq %rax');
        }
        return;
      }
      if (e.op === 'not') {
        emitExpr(e.x, em, locals, tys, fnTypes);
        em.L('    testq %rax, %rax');
        em.L('    sete %al');
        em.L('    movzbq %al, %rax');
        return;
      }
      break;
    case 'list': {
      // list_literal: [a, b, c] → alloc(8 + 8n), store count, then fill.
      em.L(`    movq $${8 + 8 * e.items.length}, %rdi`);
      em.L('    call sdev_alloc');
      em.L(`    movq $${e.items.length}, (%rax)`);
      em.L('    pushq %rax');
      e.items.forEach((it, i) => {
        emitExpr(it, em, locals, tys, fnTypes);
        em.L('    movq (%rsp), %rcx');
        em.L(`    movq %rax, ${8 + 8 * i}(%rcx)`);
      });
      em.L('    popq %rax');
      return;
    }
    case 'tome': {
      // Milestone 6d: { k: v, ... } → tnew + one tset per pair.
      em.L('    call sdev_tnew');
      em.L('    pushq %rax');
      for (const pr of e.pairs) {
        emitExpr(pr.key, em, locals, tys, fnTypes);
        em.L('    pushq %rax');
        emitExpr(pr.val, em, locals, tys, fnTypes);
        em.L('    movq %rax, %rdx');
        em.L('    popq %rsi');
        em.L('    movq (%rsp), %rdi');
        em.L('    call sdev_tset');
      }
      em.L('    popq %rax');
      return;
    }
    case 'index': {
      const isTome = typeOf(e.target, tys, fnTypes) === 'tome';
      emitExpr(e.target, em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(e.idx, em, locals, tys, fnTypes);
      em.L('    popq %rcx');
      if (isTome) {
        // tome_get: string key lookup.
        em.L('    movq %rcx, %rdi');
        em.L('    movq %rax, %rsi');
        em.L('    call sdev_tget');
      } else {
        // list_get: load the i-th word past the count header.
        em.L('    movq 8(%rcx,%rax,8), %rax');
      }
      return;
    }
    case 'bin': {
      // `xs + [a]` / `[a] + xs` joins lists via list_concat_two, exactly as
      // the bytecode compilers do (lang/compiler/codegen.sdev).
      if (e.op === '+' && (e.l.k === 'list' || e.r.k === 'list')) {
        return emitExpr({ k: 'call', name: 'list_concat_two', args: [e.l, e.r] }, em, locals, tys, fnTypes);
      }
      if (e.op === '+' && typeOf(e, tys, fnTypes) === 'str') {
        emitStrExpr(e.l, em, locals, tys, fnTypes);
        em.L('    pushq %rax');
        emitStrExpr(e.r, em, locals, tys, fnTypes);
        em.L('    movq %rax, %rsi');
        em.L('    popq %rdi');
        em.L('    call sdev_concat');
        return;
      }
      if ((e.op === 'is' || e.op === 'isnot') &&
          (typeOf(e.l, tys, fnTypes) === 'str' || typeOf(e.r, tys, fnTypes) === 'str')) {
        // Milestone 6d: text compares by value, not by pointer. An untyped
        // side (a list item, a parameter) already holds a text pointer, as in
        // the VM's STREQ — it must not be converted with str().
        const asText = (x) => (typeOf(x, tys, fnTypes) === 'int'
          ? emitExpr(x, em, locals, tys, fnTypes)
          : emitStrExpr(x, em, locals, tys, fnTypes));
        asText(e.l);
        em.L('    pushq %rax');
        asText(e.r);
        em.L('    movq %rax, %rsi');
        em.L('    popq %rdi');
        em.L('    call sdev_str_eq');
        if (e.op === 'isnot') {
          em.L('    testq %rax, %rax');
          em.L('    sete %al');
          em.L('    movzbq %al, %rax');
        }
        return;
      }
      {
        const lf = typeOf(e.l, tys, fnTypes) === 'float';
        const rf = typeOf(e.r, tys, fnTypes) === 'float';
        const FOPS = { '+': 'addsd', '-': 'subsd', '*': 'mulsd', '/': 'divsd' };
        const FCMP = { 'is': 'sete', 'isnot': 'setne', '<': 'setb', '>': 'seta', '<=': 'setbe', '>=': 'setae' };
        if ((lf || rf) && (FOPS[e.op] || FCMP[e.op])) {
          emitFloatExpr(e.l, em, locals, tys, fnTypes);
          em.L('    pushq %rax');
          emitFloatExpr(e.r, em, locals, tys, fnTypes);
          em.L('    movq %rax, %xmm1');
          em.L('    popq %rax');
          em.L('    movq %rax, %xmm0');
          if (FOPS[e.op]) {
            em.L(`    ${FOPS[e.op]} %xmm1, %xmm0`);
            em.L('    movq %xmm0, %rax');
          } else {
            em.L('    ucomisd %xmm1, %xmm0');
            em.L(`    ${FCMP[e.op]} %al`);
            em.L('    movzbq %al, %rax');
          }
          return;
        }
      }
      if (e.op === 'and' || e.op === 'or') {
        const short = em.gensym(e.op);
        emitExpr(e.l, em, locals, tys, fnTypes);
        em.L('    testq %rax, %rax');
        em.L(`    ${e.op === 'and' ? 'jz' : 'jnz'} ${short}`);
        emitExpr(e.r, em, locals, tys, fnTypes);
        em.L(`${short}:`);
        // Normalise to 0/1 like the VM (`2 and 3` is 1).
        em.L('    testq %rax, %rax');
        em.L('    setne %al');
        em.L('    movzbq %al, %rax');
        return;
      }
      emitExpr(e.l, em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(e.r, em, locals, tys, fnTypes);
      em.L('    movq %rax, %rcx');
      em.L('    popq %rax');            // %rax = L, %rcx = R
      switch (e.op) {
        case '+': em.L('    addq %rcx, %rax'); return;
        case '-': em.L('    subq %rcx, %rax'); return;
        case '*': em.L('    imulq %rcx, %rax'); return;
        case '/': em.L('    cqto'); em.L('    idivq %rcx'); return;
        case '%': em.L('    cqto'); em.L('    idivq %rcx'); em.L('    movq %rdx, %rax'); return;
        case 'is':    return emitCmp(em, 'sete');
        case 'isnot': return emitCmp(em, 'setne');
        case '<':     return emitCmp(em, 'setl');
        case '>':     return emitCmp(em, 'setg');
        case '<=':    return emitCmp(em, 'setle');
        case '>=':    return emitCmp(em, 'setge');
      }
      break;
    }
    case 'call': {
      if (emitBuiltin(e, em, locals, tys, fnTypes)) return;
      const info = em.functions.get(e.name);
      if (!info) throw new Error(`native: unknown function ${e.name}`);
      if (e.args.length !== info.arity) throw new Error(`native: ${e.name} arity`);
      // Push args right-to-left (SysV-ish, but our own convention).
      for (let i = e.args.length - 1; i >= 0; i--) {
        emitExpr(e.args[i], em, locals, tys, fnTypes);
        em.L('    pushq %rax');
      }
      em.L(`    call ${info.label}`);
      if (e.args.length > 0) em.L(`    addq $${e.args.length * 8}, %rsp`);
      return;
    }
    // ---- Milestone 6f: first-class functions, closures, objects ----
    //
    // A function value is a heap closure: [i64 code ptr][i64 ncaps][caps...].
    // Calls through a value put the closure pointer in %r10; a lambda body
    // copies its captures out of %r10 in its prologue, so the argument
    // convention (args pushed right-to-left) is unchanged.
    case 'ref': {
      const info = em.functions.get(e.name);
      if (!info) throw new Error(`native: unknown function ${e.name}`);
      em.L('    movq $16, %rdi');
      em.L('    call sdev_alloc');
      em.L(`    leaq ${info.label}(%rip), %rcx`);
      em.L('    movq %rcx, (%rax)');
      em.L('    movq $0, 8(%rax)');
      return;
    }
    case 'lambda': {
      const label = `sdev_lam_${em.lambdas.length}`;
      em.lambdas.push({ label, params: e.params, caps: e.caps, body: e.body, tys: new Map(tys) });
      em.L(`    movq $${16 + 8 * e.caps.length}, %rdi`);
      em.L('    call sdev_alloc');
      em.L(`    leaq ${label}(%rip), %rcx`);
      em.L('    movq %rcx, (%rax)');
      em.L(`    movq $${e.caps.length}, 8(%rax)`);
      em.L('    pushq %rax');
      e.caps.forEach((c, i) => {
        emitExpr({ k: 'ident', name: c }, em, locals, tys, fnTypes);
        em.L('    movq (%rsp), %rcx');
        em.L(`    movq %rax, ${16 + 8 * i}(%rcx)`);
      });
      em.L('    popq %rax');
      return;
    }
    case 'callv': {
      for (let i = e.args.length - 1; i >= 0; i--) {
        emitExpr(e.args[i], em, locals, tys, fnTypes);
        em.L('    pushq %rax');
      }
      emitExpr(e.target, em, locals, tys, fnTypes);
      em.L('    movq %rax, %r10');
      em.L('    movq (%r10), %rax');
      em.L('    call *%rax');
      if (e.args.length > 0) em.L(`    addq $${e.args.length * 8}, %rsp`);
      return;
    }
    case 'new': {
      const ms = em.classes.get(e.cls);
      if (!ms) throw new Error(`native: unknown kind ${e.cls}`);
      em.L('    call sdev_tnew');
      em.L('    pushq %rax');
      for (const mm of ms) {
        const info = em.functions.get(mm.fn);
        if (!info) throw new Error(`native: kind ${e.cls} missing method ${mm.key}`);
        em.L('    movq $16, %rdi');
        em.L('    call sdev_alloc');
        em.L(`    leaq ${info.label}(%rip), %rcx`);
        em.L('    movq %rcx, (%rax)');
        em.L('    movq $0, 8(%rax)');
        em.L('    movq %rax, %rdx');
        em.L(`    leaq ${em.strLabel(mm.key)}(%rip), %rsi`);
        em.L('    movq (%rsp), %rdi');
        em.L('    call sdev_tset');
      }
      em.L('    popq %rax');
      return;
    }
    case 'field': {
      emitExpr(e.target, em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L(`    leaq ${em.strLabel(e.name)}(%rip), %rsi`);
      em.L('    call sdev_tget');
      return;
    }
    case 'mcall': {
      // Push args right-to-left, then the receiver, so `self` is arg 0.
      for (let i = e.args.length - 1; i >= 0; i--) {
        emitExpr(e.args[i], em, locals, tys, fnTypes);
        em.L('    pushq %rax');
      }
      emitExpr({ k: 'ident', name: e.recv }, em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr({ k: 'ident', name: e.recv }, em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L(`    leaq ${em.strLabel(e.m)}(%rip), %rsi`);
      em.L('    call sdev_tget');
      em.L('    movq %rax, %r10');
      em.L('    movq (%r10), %rax');
      em.L('    call *%rax');
      em.L(`    addq $${(e.args.length + 1) * 8}, %rsp`);
      return;
    }
  }
  throw new Error(`native: cannot compile ${e.k}`);
}


// Evaluate `e` and leave a *string pointer* in %rax, converting ints on the
// fly. This is what makes `"n=" + 3` work natively.
function emitStrExpr(e, em, locals, tys, fnTypes) {
  emitExpr(e, em, locals, tys, fnTypes);
  const t = typeOf(e, tys, fnTypes);
  if (t === 'float') {
    em.L('    pushq %rax');
    callSdevFn(em, '__rt_str_float', 1);
  } else if (t !== 'str') {
    em.L('    movq %rax, %rdi');
    em.L('    call sdev_str_int');
  }
}

// Evaluate `e` and leave *double bits* in %rax, widening integers on the fly.
function emitFloatExpr(e, em, locals, tys, fnTypes) {
  emitExpr(e, em, locals, tys, fnTypes);
  if (typeOf(e, tys, fnTypes) !== 'float') {
    em.L('    cvtsi2sdq %rax, %xmm0');
    em.L('    movq %xmm0, %rax');
  }
}

// ---------------------------------------------------------------------------
// Floats as the hosted runtimes print and compute them. runtime-float.sdev is
// the bare-metal targets' float runtime, written in SDEV: shortest round-trip
// printing (JavaScript's Number::toString), num(text) with the seed VM's
// arithmetic, and V8's fdlibm for the math functions. x86-64 compiles the
// same file with every program that has floats, so all native targets print
// and compute exactly what the seed VM does. Its low-level words are renamed
// to __x_* intrinsics, so a program's own `peek8` or `bit_and` (the
// simulated ones in lang/stdlib/v2/hw.sdev) never meet the runtime's.
// ---------------------------------------------------------------------------
const FLOAT_RT_WORDS = /\b(peek8|peek16|peek32|peek64|poke8|poke16|poke32|poke64|bit_and|bit_or|bit_xor|bit_not|bit_shl|bit_shr|link_addr|__as_bits|__as_float|__f64)\(/g;
// Builtins served by the runtime: v2 name → [runtime function, arity].
const FLOAT_RT_CALLS = {
  sin: '__rt_fsin', fsin: '__rt_fsin', cos: '__rt_fcos', fcos: '__rt_fcos',
  tan: '__rt_ftan', ftan: '__rt_ftan', exp: '__rt_fexp', fexp: '__rt_fexp',
  log: '__rt_flog', flog: '__rt_flog', pow: '__rt_fpow', fpow: '__rt_fpow',
  num: '__rt_num',
};
let floatRuntimeAst = null;
function floatRuntime() {
  if (!floatRuntimeAst) {
    const src = nativeText('runtime-float.sdev').replace(FLOAT_RT_WORDS, '__x_$1(');
    floatRuntimeAst = parseWithKinds(src).ast.filter((s) => s.k === 'func');
  }
  return floatRuntimeAst;
}
// Every name a subtree calls, and whether it makes a float.
function scanCalls(node, names, flags) {
  if (Array.isArray(node)) { for (const x of node) scanCalls(x, names, flags); return; }
  if (!node || typeof node !== 'object') return;
  if (node.k === 'fnum') flags.float = true;
  if (node.k === 'call' && typeof node.name === 'string') {
    names.add(node.name);
    if (FLOAT_BUILTINS.has(node.name)) flags.float = true;
  }
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (v && typeof v === 'object') scanCalls(v, names, flags);
  }
}
// The runtime functions a program needs: text of floats once it has any
// float, the math functions it calls, and everything those call in turn.
function floatRuntimeFor(ast) {
  const names = new Set();
  const flags = { float: false };
  scanCalls(ast, names, flags);
  if (!flags.float) return [];
  const rt = floatRuntime();
  const byName = new Map(rt.map((f) => [f.name, f]));
  const want = ['__rt_str_float'];
  for (const n of names) if (FLOAT_RT_CALLS[n]) want.push(FLOAT_RT_CALLS[n]);
  const keep = new Set();
  while (want.length) {
    const n = want.pop();
    if (keep.has(n) || !byName.has(n)) continue;
    keep.add(n);
    const inner = new Set();
    scanCalls(byName.get(n).body, inner, {});
    for (const c of inner) if (byName.has(c)) want.push(c);
  }
  return structuredClone(rt.filter((f) => keep.has(f.name)));
}
// Call an SDEV function with arguments already pushed (right to left).
function callSdevFn(em, name, nargs) {
  const info = em.functions.get(name);
  if (!info) throw new Error(`native: the float runtime has no ${name}`);
  em.L(`    call ${info.label}`);
  if (nargs) em.L(`    addq $${nargs * 8}, %rsp`);
}

// Milestone 6c builtins. Returns true when it handled the call.
function emitBuiltin(e, em, locals, tys, fnTypes) {
  const n = e.name;
  const a = e.args;
  const one = () => emitExpr(a[0], em, locals, tys, fnTypes);
  // Two operands: the first in %rax, the second in %rcx.
  const two = () => {
    emitExpr(a[0], em, locals, tys, fnTypes);
    em.L('    pushq %rax');
    emitExpr(a[1], em, locals, tys, fnTypes);
    em.L('    movq %rax, %rcx');
    em.L('    popq %rax');
  };
  if (em.functions.has(FLOAT_RT_CALLS[n])) {
    // The math functions and num(): the float runtime, as on bare metal.
    for (let i = a.length - 1; i >= 0; i--) {
      if (n === 'num') emitStrExpr(a[i], em, locals, tys, fnTypes);
      else emitFloatExpr(a[i], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
    }
    callSdevFn(em, FLOAT_RT_CALLS[n], a.length);
    return true;
  }
  switch (n) {
    // ---- the float runtime's machine words (runtime-float.sdev) ----
    case '__x_peek8': one(); em.L('    movzbq (%rax), %rax'); return true;
    case '__x_peek16': one(); em.L('    movzwq (%rax), %rax'); return true;
    case '__x_peek32': one(); em.L('    movl (%rax), %eax'); return true;
    case '__x_peek64': one(); em.L('    movq (%rax), %rax'); return true;
    case '__x_poke8': two(); em.L('    movb %cl, (%rax)'); em.L('    xorl %eax, %eax'); return true;
    case '__x_poke16': two(); em.L('    movw %cx, (%rax)'); em.L('    xorl %eax, %eax'); return true;
    case '__x_poke32': two(); em.L('    movl %ecx, (%rax)'); em.L('    xorl %eax, %eax'); return true;
    case '__x_poke64': two(); em.L('    movq %rcx, (%rax)'); em.L('    xorl %eax, %eax'); return true;
    case '__x_bit_and': two(); em.L('    andq %rcx, %rax'); return true;
    case '__x_bit_or': two(); em.L('    orq %rcx, %rax'); return true;
    case '__x_bit_xor': two(); em.L('    xorq %rcx, %rax'); return true;
    case '__x_bit_not': one(); em.L('    notq %rax'); return true;
    case '__x_bit_shl': two(); em.L('    shlq %cl, %rax'); return true;
    case '__x_bit_shr': two(); em.L('    shrq %cl, %rax'); return true;   // logical, as lsr/srl
    case '__x_link_addr':
      if (!a[0] || a[0].k !== 'str') throw new Error('native: link_addr() takes a symbol name');
      em.L(`    leaq ${a[0].v}(%rip), %rax`);
      return true;
    case '__x___as_bits':          // the same word, read as a float or not
    case '__x___as_float':
      one();
      return true;
    case '__x___f64': {            // a double from its two IEEE words
      if (a.length !== 2 || a[0].k !== 'num' || a[1].k !== 'num') throw new Error('native: __f64() takes two whole-number literals');
      em.L(`    movabsq $${(BigInt(a[0].v) << 32n) | BigInt(a[1].v)}, %rax`);
      return true;
    }
    case '__rt_alloc':
      one();
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_alloc');
      return true;
    case '__rt_irq_save':          // one thread, no interrupts: nothing to mask
    case '__rt_irq_restore':
      if (a.length) one();
      em.L('    xorl %eax, %eax');
      return true;
    case 'len':
    case 'length':            // length(x) — strings and lists share the header
      one();
      em.L('    movq (%rax), %rax');
      return true;
    case 'abs':
      one();
      em.L('    movq %rax, %rcx');
      em.L('    sarq $63, %rcx');
      em.L('    xorq %rcx, %rax');
      em.L('    subq %rcx, %rax');
      return true;
    case 'ord':               // ord(s, i) — byte at index i
      one();
      em.L('    pushq %rax');
      emitExpr(a[1], em, locals, tys, fnTypes);
      em.L('    popq %rcx');
      em.L('    movzbq 8(%rcx,%rax,1), %rax');
      return true;
    case 'concat':            // concat(a, b) — text join, same as `+` on text
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitStrExpr(a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_concat');
      return true;
    case 'chr':
      one();
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_chr');
      return true;
    case 'text':
    case 'str':
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      return true;
    // ---- Milestone 6e: floats ----
    case 'sqrt': case 'floor': case 'ceil': case 'round':
    case 'sin': case 'cos': case 'exp': case 'log':
    case 'fsqrt': case 'ffloor': case 'fceil': case 'fround':
    case 'fsin': case 'fcos': case 'fexp': case 'flog': {
      emitFloatExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L(`    call sdev_${n.startsWith('f') && n !== 'floor' ? n : 'f' + n}`);
      return true;
    }
    case 'pow':
    case 'fpow': {
      emitFloatExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitFloatExpr(a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_fpow');
      return true;
    }
    case 'random':
      if (a.length === 1) {
        emitExpr(a[0], em, locals, tys, fnTypes);
        em.L('    pushq %rax');
        em.L('    call sdev_random');
        em.L('    movq %rax, %xmm0');
        em.L('    popq %rcx');
        em.L('    cvtsi2sdq %rcx, %xmm1');
        em.L('    mulsd %xmm1, %xmm0');
        em.L('    cvttsd2siq %xmm0, %rax');
        return true;
      }
      em.L('    call sdev_random');
      return true;
    // ---- Milestone 6i: sequence + numeric library ----
    case 'range':             // range(n) -> [0 .. n-1]
    case 'sum':               // sum(list) -> int
    case 'f2i':
      one();
      em.L('    movq %rax, %rdi');
      em.L(`    call sdev_${n}`);
      return true;
    case 'i2f':
      one();
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_i2f');
      return true;
    case 'tan':
    case 'ftan':
    case 'fabs':
    case 'fneg':
      emitFloatExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L(`    call sdev_${n === 'tan' ? 'ftan' : n}`);
      return true;
    case 'fbyte': {           // fbyte(x, i) -> i-th little-endian byte of x
      emitFloatExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_fbyte');
      return true;
    }

    case 'num':
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_num');
      return true;
    case 'int': {                   // int(f) or int(s) — truncate toward zero
      if (typeOf(a[0], tys, fnTypes) === 'str') {
        emitStrExpr(a[0], em, locals, tys, fnTypes);
        em.L('    movq %rax, %rdi');
        em.L('    call sdev_num');
        em.L('    movq %rax, %xmm0');
        em.L('    cvttsd2siq %xmm0, %rax');
        return true;
      }
      emitFloatExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %xmm0');
      em.L('    cvttsd2si %xmm0, %rax');
      return true;
    }
    case 'list_new':
    case 'mklist': {          // list_new(n) — n zeroed slots
      one();
      em.L('    pushq %rax');
      em.L('    leaq 8(,%rax,8), %rdi');
      em.L('    call sdev_alloc');
      em.L('    popq %rcx');
      em.L('    movq %rcx, (%rax)');
      return true;
    }
    // ---- Milestone 6d: strings ----
    case 'upper':
    case 'lower':
    case 'trim':
      one();
      em.L('    movq %rax, %rdi');
      em.L(`    call sdev_${n}`);
      return true;
    case 'contains':
    case 'index_of':
    case 'find':
    case 'split': {
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitStrExpr(a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L(`    call sdev_${n === 'index_of' || n === 'find' ? 'index_of' : n}`);
      return true;
    }
    case 'join': {
      emitExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitStrExpr(a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_join');
      return true;
    }
    case 'replace': {
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitStrExpr(a[1], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitStrExpr(a[2], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdx');
      em.L('    popq %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_replace');
      return true;
    }
    case 'substring':
    case 'substr': {
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(a[1], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(a[2], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdx');
      em.L('    popq %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_substr');
      return true;
    }
    case 'http_get': {
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    call sdev_empty');
      return true;
    }
    // ---- Milestone 6d: integer math ----
    case 'min':
    case 'max': {
      emitExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(a[1], em, locals, tys, fnTypes);
      em.L('    popq %rcx');
      em.L('    cmpq %rax, %rcx');
      em.L(`    ${n === 'min' ? 'cmovlq' : 'cmovgq'} %rcx, %rax`);
      return true;
    }
    // ---- Milestone 6d: tomes ----
    case 'tome_new':
      em.L('    call sdev_tnew');
      return true;
    case 'keys':
    case 'values':
      one();
      em.L('    movq %rax, %rdi');
      em.L(`    call sdev_t${n === 'keys' ? 'keys' : 'vals'}`);
      return true;
    // ---- Milestone 6g: host file I/O ----
    case 'read_file':
    case 'file_exists':
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L(`    call sdev_${n}`);
      return true;
    case 'write_file': {
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitStrExpr(a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_write_file');
      return true;
    }
    case 'input':
      em.L('    call sdev_input');
      return true;
    // ---- Milestone 6h: process / OS layer ----
    case 'args':
      em.L('    call sdev_args');
      return true;
    case 'now_ms':
      em.L('    call sdev_now_ms');
      return true;
    case 'env':
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_env');
      return true;
    case 'exit':
    case 'sleep_ms':
      emitExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L(`    call sdev_${n === 'exit' ? 'exit' : 'sleep_ms'}`);
      return true;
    case 'say_err':
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_say_err');
      return true;
    case 'append_file': {
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitStrExpr(a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_append_file');
      return true;
    }
    case 'has': {
      emitExpr(a[0], em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitStrExpr(a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_thas');
      return true;
    }
    default:
      return false;
  }
}

function emitCmp(em, setInstr) {
  em.L('    cmpq %rcx, %rax');
  em.L(`    ${setInstr} %al`);
  em.L('    movzbq %al, %rax');
}

function emitStmt(s, em, locals, ctx) {
  const tys = ctx.tys;
  const fnTypes = ctx.fnTypes;
  switch (s.k) {
    case 'say': {
      // Milestone 6c: pick say_str vs say_int from the inferred value kind,
      // not just from "is this a literal".
      const st = typeOf(s.expr, tys, fnTypes);
      if (st === 'float') {
        emitStrExpr(s.expr, em, locals, tys, fnTypes);
        em.L('    movq %rax, %rdi');
        em.L('    call sdev_say_str');
        return;
      }
      emitExpr(s.expr, em, locals, tys, fnTypes);
      em.L(`    movq %rax, %rdi`);
      em.L(`    call ${st === 'str' ? 'sdev_say_str' : 'sdev_say_int'}`);
      return;
    }
    case 'setIndex': {
      const target = { k: 'ident', name: s.name };
      const isTome = typeOf(target, tys, fnTypes) === 'tome';
      const valTy = typeOf(s.expr, tys, fnTypes);
      if (isTome) {
        tys.set(tomeValKey({ target, idx: s.idx }), valTy);
      } else if (s.idx && s.idx.k === 'num' && s.idx.v === 0) {
        tys.set(`@elem0:${s.name}`, valTy);
      } else if (valTy !== 'int') {
        tys.set(`@elem:${s.name}`, valTy);
      }
      emitExpr(target, em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(s.idx, em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(s.expr, em, locals, tys, fnTypes);
      if (isTome) {
        em.L('    movq %rax, %rdx');    // value
        em.L('    popq %rsi');          // key
        em.L('    popq %rdi');          // tome
        em.L('    call sdev_tset');
      } else {
        em.L('    popq %rdx');          // index
        em.L('    popq %rcx');          // list
        em.L('    movq %rax, 8(%rcx,%rdx,8)');
      }
      return;
    }
    case 'foreach': {
      // Milestone 6d: `for each x in xs ... end` over a list (or a tome's
      // keys), lowered to a counted index loop over two hidden slots.
      const iterTy = typeOf(s.iter, tys, fnTypes);
      const idxName = `@fe_i${s.d}`;
      const seqName = `@fe_s${s.d}`;
      const seqExpr = iterTy === 'tome'
        ? { k: 'call', name: 'keys', args: [s.iter] }
        : s.iter;
      emitStmt({ k: 'set', name: seqName, expr: seqExpr }, em, locals, ctx);
      emitStmt({ k: 'set', name: idxName, expr: { k: 'num', v: 0 } }, em, locals, ctx);
      const top = em.gensym('fetop');
      const end = em.gensym('feend');
      em.L(`${top}:`);
      emitExpr({ k: 'ident', name: idxName }, em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr({ k: 'call', name: 'length', args: [{ k: 'ident', name: seqName }] }, em, locals, tys, fnTypes);
      em.L('    movq %rax, %rcx');
      em.L('    popq %rax');
      em.L('    cmpq %rcx, %rax');
      em.L(`    jge ${end}`);
      emitStmt({
        k: 'set',
        name: s.name,
        expr: { k: 'index', target: { k: 'ident', name: seqName }, idx: { k: 'ident', name: idxName } },
      }, em, locals, ctx);
      if (iterTy === 'tome') tys.set(s.name, 'str');
      const cont = em.gensym('fecont');
      (ctx.loops ||= []).push({ brk: end, cont });
      s.body.forEach(x => emitStmt(x, em, locals, ctx));
      ctx.loops.pop();
      em.L(`${cont}:`);
      emitStmt({
        k: 'set',
        name: idxName,
        expr: { k: 'bin', op: '+', l: { k: 'ident', name: idxName }, r: { k: 'num', v: 1 } },
      }, em, locals, ctx);
      em.L(`    jmp ${top}`);
      em.L(`${end}:`);
      return;
    }

    case 'set': {
      // Milestone 6f: remember what a function value returns so `call f(...)`
      // can pick the right printer.
      if (s.expr.k === 'ref') {
        tys.set(`@fnval:${s.name}`, fnTypes.get(s.expr.name) || 'int');
      } else if (s.expr.k === 'lambda') {
        let rt = 'int';
        for (const st of s.expr.body) {
          if (st.k === 'return' && st.expr) { rt = typeOf(st.expr, tys, fnTypes); break; }
        }
        tys.set(`@fnval:${s.name}`, rt);
      }
      tys.set(s.name, typeOf(s.expr, tys, fnTypes));

      if (typeOf(s.expr, tys, fnTypes) === 'list') {
        tys.set(`@elem:${s.name}`, elemTypeOf(s.expr, tys, fnTypes));
      }
      if (s.expr.k === 'tome') {
        // Remember the kind of every literal entry so `say t["name"]` can
        // pick say_str vs say_int.
        for (const pr of s.expr.pairs) {
          if (pr.key.k === 'str') {
            tys.set(`@tome:${s.name}:${pr.key.v}`, typeOf(pr.val, tys, fnTypes));
          }
        }
      }
      emitExpr(s.expr, em, locals, tys, fnTypes);
      if (locals && locals.has(s.name)) {
        const slot = locals.get(s.name);
        em.L(`    movq %rax, -${8 * (slot + 1)}(%rbp)`);
      } else {
        em.L(`    movq %rax, ${em.globalLabel(s.name)}(%rip)`);
      }
      return;
    }
    case 'if': {
      const elseL = em.gensym('else');
      const endL = em.gensym('endif');
      emitExpr(s.cond, em, locals, tys, fnTypes);
      em.L('    testq %rax, %rax');
      em.L(`    jz ${elseL}`);
      s.then_.forEach(x => emitStmt(x, em, locals, ctx));
      em.L(`    jmp ${endL}`);
      em.L(`${elseL}:`);
      if (s.else_) s.else_.forEach(x => emitStmt(x, em, locals, ctx));
      em.L(`${endL}:`);
      return;
    }
    case 'while': {
      const top = em.gensym('wtop');
      const end = em.gensym('wend');
      em.L(`${top}:`);
      emitExpr(s.cond, em, locals, tys, fnTypes);
      em.L('    testq %rax, %rax');
      em.L(`    jz ${end}`);
      (ctx.loops ||= []).push({ brk: end, cont: top });
      s.body.forEach(x => emitStmt(x, em, locals, ctx));
      ctx.loops.pop();
      em.L(`    jmp ${top}`);
      em.L(`${end}:`);
      return;
    }
    // ---- Milestone 6f ----
    case 'break':
    case 'continue': {
      const loop = (ctx.loops || [])[(ctx.loops || []).length - 1];
      if (!loop) throw new Error(`native: ${s.k} outside of a loop`);
      em.L(`    jmp ${s.k === 'break' ? loop.brk : loop.cont}`);
      return;
    }
    case 'setField': {
      const ft = typeOf(s.expr, tys, fnTypes);
      if (ft !== 'int') fnTypes.set(`@field:${s.field}`, ft);
      emitExpr({ k: 'ident', name: s.name }, em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(s.expr, em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdx');
      em.L(`    leaq ${em.strLabel(s.field)}(%rip), %rsi`);
      em.L('    popq %rdi');
      em.L('    call sdev_tset');
      return;
    }
    // `attempt … rescue err … end` — the handler stack lives in the runtime;
    // a throw restores the saved %rsp/%rbp and jumps straight to the handler
    // with the message in %rax.
    case 'attempt': {
      const handler = em.gensym('rescue');
      const over = em.gensym('endtry');
      em.L(`    leaq ${handler}(%rip), %rdi`);
      em.L('    movq %rsp, %rsi');
      em.L('    movq %rbp, %rdx');
      em.L('    call sdev_try_push');
      s.body.forEach(x => emitStmt(x, em, locals, ctx));
      em.L('    call sdev_try_pop');
      em.L(`    jmp ${over}`);
      em.L(`${handler}:`);
      if (s.errName) {
        tys.set(s.errName, 'str');
        if (locals && locals.has(s.errName)) {
          em.L(`    movq %rax, -${8 * (locals.get(s.errName) + 1)}(%rbp)`);
        } else {
          em.L(`    movq %rax, ${em.globalLabel(s.errName)}(%rip)`);
        }
      }
      s.rescue_.forEach(x => emitStmt(x, em, locals, ctx));
      em.L(`${over}:`);
      return;
    }
    case 'throw': {
      emitStrExpr(s.expr, em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_throw');
      return;
    }
    case 'return': {
      if (s.expr) emitExpr(s.expr, em, locals, tys, fnTypes);
      else em.L('    xorq %rax, %rax');
      em.L(`    jmp ${ctx.epilogue}`);
      return;
    }
    case 'exprStmt': {
      emitExpr(s.expr, em, locals, tys, fnTypes);
      return;
    }
  }
}

const collectSets = (body, locals) =>
  collectSetNames(body, locals, (s) => [s.name, `@fe_i${s.d}`, `@fe_s${s.d}`]);

export function generateAsm(source, opts = {}) {
  // Milestone 6g: modules (`use "path"`) are prelinked by the shared pass;
  // a host may supply its own resolver (the CLI resolves relative to the
  // source file's directory).
  const { ast, classes } = opts.readModule
    ? parseWithKinds(source, opts.readModule)
    : parseWithKinds(source);
  const em = new NativeEmitter();
  em.classes = classes;

  const userFuncs = ast.filter(s => s.k === 'func');
  const main  = ast.filter(s => s.k !== 'func');
  // The float runtime's functions take plain words, so they stay out of the
  // parameter-kind inference, as on bare metal.
  const rtFuncs = floatRuntimeFor(ast).filter((f) => !userFuncs.some((u) => u.name === f.name));
  const funcs = [...userFuncs, ...rtFuncs];

  for (const f of funcs) {
    em.functions.set(f.name, { arity: f.params.length, label: `sdev_fn_${f.name}` });
  }
  em.fnTypes = inferFnTypes(userFuncs, main, classes);
  if (rtFuncs.length) {
    em.fnTypes.set('__x___as_float', 'float');
    em.fnTypes.set('__x___f64', 'float');
    em.fnTypes.set('__rt_num', 'float');
    em.fnTypes.set('__rt_str_float', 'str');
    for (const f of rtFuncs) if (f.name.startsWith('__rtf_')) em.fnTypes.set(f.name, 'float');
  }


  em.L('# Generated by lang/native/codegen-x64.mjs — do not edit by hand.');
  em.L('    .text');
  em.L('    .globl sdev_main');

  // Function bodies
  for (const f of funcs) {
    const info = em.functions.get(f.name);
    const locals = new Map();
    f.params.forEach((p, i) => locals.set(p, i));
    collectSets(f.body, locals);
    const frameSlots = Math.max(LOCAL_SLOTS, ((locals.size + 1) & ~1));
    em.L(`${info.label}:`);
    em.L('    pushq %rbp');
    em.L('    movq %rsp, %rbp');
    em.L(`    subq $${8 * frameSlots}, %rsp`);
    // Zero-initialize all local slots so any read-before-write local is 0,
    // and initialize string-typed non-param locals to an empty string literal.
    const emptyLbl = em.strLabel('');
    em.L('    xorq %rax, %rax');
    for (let si = f.params.length; si < locals.size; si++) {
      em.L(`    movq %rax, -${8 * (si + 1)}(%rbp)`);
    }
    // Params: caller pushed right→left, then `call` pushed return addr.
    // So arg[0] is at 16(%rbp), arg[1] at 24(%rbp), ...
    // Copy params from stack into local slots.
    f.params.forEach((_p, i) => {
      em.L(`    movq ${16 + 8 * i}(%rbp), %rax`);
      em.L(`    movq %rax, -${8 * (i + 1)}(%rbp)`);
    });
    const epilogue = em.gensym('ret');
    const ptys = new Map(em.fnTypes._globals || []);
    f.params.forEach((p, i) => {
      const t = em.fnTypes.get(`@param:${f.name}:${i}`);
      if (t) ptys.set(p, t);
      else ptys.delete(p);
    });
    for (const [lname, slot] of locals.entries()) {
      if (slot >= f.params.length && ptys.get(lname) === 'str') {
        em.L(`    leaq ${emptyLbl}(%rip), %rax`);
        em.L(`    movq %rax, -${8 * (slot + 1)}(%rbp)`);
      }
    }
    const ctx = { epilogue, tys: ptys, fnTypes: em.fnTypes };
    f.body.forEach(s => emitStmt(s, em, locals, ctx));
    // Implicit return 0
    em.L('    xorq %rax, %rax');
    em.L(`${epilogue}:`);
    em.L('    movq %rbp, %rsp');
    em.L('    popq %rbp');
    em.L('    ret');
  }

  // sdev_main — entry point called by _start in runtime.s
  em.L('sdev_main:');
  em.L('    pushq %rbp');
  em.L('    movq %rsp, %rbp');
  em.L(`    subq $${8 * LOCAL_SLOTS}, %rsp`);
  const mainLocals = null; // globals only
  const mainCtx = { epilogue: '.Lmain_ret', tys: new Map(em.fnTypes._globals || []), fnTypes: em.fnTypes };
  main.forEach(s => emitStmt(s, em, mainLocals, mainCtx));
  em.L('.Lmain_ret:');
  em.L('    xorq %rax, %rax');
  em.L('    movq %rbp, %rsp');
  em.L('    popq %rbp');
  em.L('    ret');

  // Milestone 6f — closure bodies. Params arrive on the stack like any other
  // function; captures are copied out of the closure pointer in %r10, which
  // the call site loaded just before `call *code`.
  for (let li = 0; li < em.lambdas.length; li++) {
    const lam = em.lambdas[li];
    const locals = new Map();
    lam.params.forEach((p, i) => locals.set(p, i));
    lam.caps.forEach((c) => { if (!locals.has(c)) locals.set(c, locals.size); });
    collectSets(lam.body, locals);
    const frameSlots = Math.max(LOCAL_SLOTS, ((locals.size + 1) & ~1));
    em.L(`${lam.label}:`);
    em.L('    pushq %rbp');
    em.L('    movq %rsp, %rbp');
    em.L(`    subq $${8 * frameSlots}, %rsp`);
    lam.params.forEach((_p, i) => {
      em.L(`    movq ${16 + 8 * i}(%rbp), %rax`);
      em.L(`    movq %rax, -${8 * (i + 1)}(%rbp)`);
    });
    lam.caps.forEach((c, i) => {
      em.L(`    movq ${16 + 8 * i}(%r10), %rax`);
      em.L(`    movq %rax, -${8 * (locals.get(c) + 1)}(%rbp)`);
    });
    const epilogue = em.gensym('lamret');
    const ltys = new Map(lam.tys);
    const ctx = { epilogue, tys: ltys, fnTypes: em.fnTypes };
    lam.body.forEach(s => emitStmt(s, em, locals, ctx));
    em.L('    xorq %rax, %rax');
    em.L(`${epilogue}:`);
    em.L('    movq %rbp, %rsp');
    em.L('    popq %rbp');
    em.L('    ret');
  }



  // .rodata for string literals
  em.L('    .section .rodata');
  for (const [lit, lbl] of em.strings) {
    const utf8 = Buffer.from(lit, 'utf8');
    em.L(`${lbl}:`);
    em.L(`    .quad ${utf8.length}`);
    em.L(`    .ascii "${lit.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`);
    em.L('    .byte 0');
  }

  // .bss for globals
  em.L('    .bss');
  em.L('    .align 8');
  for (const [, lbl] of em.globals) {
    em.L(`${lbl}:`);
    em.L('    .quad 0');
  }

  return em.lines.join('\n') + '\n';
}
