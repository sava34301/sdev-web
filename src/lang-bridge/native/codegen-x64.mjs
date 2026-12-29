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
// Calling convention: params passed on the stack, the first one lowest; caller
// cleans up. They are worked out from left to right, as on the VM (emitArgs).
// Return value in %rax. All values are 64-bit signed integers.
// Local slot N lives at -8*(N+1)(%rbp). We reserve up to 16 locals per fn.

import { parse, parseWithKinds } from '../v2-parser.mjs';
import { nativeText } from './native-files.mjs';
import { mixedMarks, TEXT_ARGS } from '../oracle/compile.mjs';
import { spellOutMixed } from '../mixed-items.mjs';
import { TLS } from './tls.mjs';
import { LETTERS } from '../extended/letters.mjs';
import { collectSets as collectSetNames, namesChangedElsewhere, resolveMethodReturnType } from '../v2-types.mjs';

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
  'read_file', 'input', 'env', 'http_get', '_bytes']);
const INT_BUILTINS = new Set(['length', 'len', 'ord', 'abs', 'contains', 'index_of', 'find', 'has', 'min', 'max', 'int',
  'write_file', 'file_exists', 'append_file', 'now_ms',
  // Milestone 6i — sequence + numeric library
  'sum', 'f2i', 'fbyte',
  // tasks — only the library in extended.sdev uses it
  '_task',
  // bits of a 64-bit word — only lang/stdlib/v2/tls.sdev and crypt.sdev use them
  '_and', '_or', '_xor', '_shr', '_shl',
  // bits of a 32-bit word — only crypt.sdev and pack.sdev
  '_low', '_rot', '_high', '_word', '_move', '_same', '_lanes', '_paint',
  // says that a value is a whole number; sayNumbers takes it out again
  '_num']);

/** a number or a name: it can go straight into a register, without the stack */
const isSimple = (e) => e.k === 'num' || e.k === 'ident';
function emitInto(register, e, em, locals) {
  if (e.k === 'num') loadNumber(e, register, em);
  else if (locals && locals.has(e.name)) em.L(`    movq -${8 * (locals.get(e.name) + 1)}(%rbp), ${register}`);
  else em.L(`    movq ${em.globalLabel(e.name)}(%rip), ${register}`);
}
/** left value in %rax, right one in %rcx */
function emitPair(l, r, em, locals, tys, fnTypes) {
  emitExpr(l, em, locals, tys, fnTypes);
  if (isSimple(r)) { emitInto('%rcx', r, em, locals); return; }
  em.L('    pushq %rax');
  emitExpr(r, em, locals, tys, fnTypes);
  em.L('    movq %rax, %rcx');
  em.L('    popq %rax');
}
// Built-ins that do something, or whose answer another program or the clock can change.
// All others only read.
const BUSY_BUILTINS = new Set(['read_file', 'write_file', 'append_file', 'file_exists', 'input', 'http_get', 'now_ms', 'sleep_ms',
  'exit', 'say_err', 'random', '_task', '_bytes', '_move', '_paint', '_lanes']);
const FIXED = 0, READS = 1, ACTS = 2;
/**
 * FIXED: the value is the same whenever it is worked out (no expression sets a name);
 * READS: it may come from a list or tome that can change; ACTS: it may change one,
 * print, throw and so on.
 */
function doingOf(e, functions) {
  const most = (xs, least) => xs.reduce((d, x) => Math.max(d, doingOf(x, functions)), least);
  switch (e.k) {
    case 'num': case 'fnum': case 'str': case 'ident': case 'ref': case 'lambda': case 'new': return FIXED;
    case 'un': return doingOf(e.x, functions);
    case 'bin': return e.op === '+' && (e.l.k === 'list' || e.r.k === 'list') ? ACTS : most([e.l, e.r], FIXED);
    case 'index': return most([e.target, e.idx], READS);
    case 'field': return doingOf(e.target, functions) || READS;
    case 'list': return e.spelled ? ACTS : most(e.items, FIXED);
    case 'tome': return e.spelled ? ACTS : most(e.pairs.flatMap((p) => [p.key, p.val]), FIXED);
    case 'call':
      if (e.name in MIXED_KINDS) return doingOf(e.args[0], functions);
      return BUSY_BUILTINS.has(e.name) || functions.has(e.name) ? ACTS : most(e.args, READS);
    default: return ACTS;
  }
}
/**
 * Works the arguments of a call out from left to right and leaves them on the stack, the
 * first one lowest. Pushing them goes the other way round, but is shorter; it is right
 * for all whose turn nobody can tell.
 */
function emitArgs(args, em, locals, tys, fnTypes) {
  const doing = args.map((a) => doingOf(a, em.functions));
  // a whole number for a parameter that is always a decimal becomes one
  const emitArg = (x) => (x.asDecimal && isWholeLiteral(x) ? emitFloatExpr : emitExpr)(x, em, locals, tys, fnTypes);
  const push = (from, to) => {
    for (let i = to - 1; i >= from; i--) {
      emitArg(args[i]);
      em.L('    pushq %rax');
    }
  };
  let from = 0, to = args.length;
  if (doing.includes(ACTS)) {
    while (doing[to - 1] === FIXED) to--;
    while (doing[from] === FIXED) from++;
  }
  push(to, args.length);
  if (to - from > 1 && doing.includes(ACTS)) {
    em.L(`    subq $${(to - from) * 8}, %rsp`);
    for (let i = from; i < to; i++) {
      emitArg(args[i]);
      em.L(`    movq %rax, ${(i - from) * 8}(%rsp)`);
    }
  } else push(from, to);
  push(0, from);
}
const LIST_BUILTINS = new Set(['list_new', 'mklist', 'split', 'keys', 'values', 'args', 'range']);
const TOME_BUILTINS = new Set(['tome_new', 'tset']);
// Milestone 6e — builtins that yield an IEEE-754 double (raw bits in a word).
const FLOAT_BUILTINS = new Set(['sqrt', 'fsqrt', 'floor', 'ffloor', 'ceil', 'fceil', 'round', 'fround',
  'sin', 'fsin', 'cos', 'fcos', 'exp', 'fexp', 'log', 'flog', 'pow', 'fpow', 'random', 'num',
  // Milestone 6i
  'tan', 'ftan', 'fabs', 'fneg', 'i2f']);

// For items of tomes that mix texts and numbers (../mixed-items.mjs): a value
// as it is, called a number, a decimal, or a decimal made into a text.
const MIXED_KINDS = { __proto__: null, _mix_bits: 'int', _mix_as_float: 'float', _mix_as_text: 'str', _mix_dec: 'str' };
const builtinKind = (name) => (FLOAT_BUILTINS.has(name) ? 'float' : STR_BUILTINS.has(name) ? 'str'
  : INT_BUILTINS.has(name) || LIST_BUILTINS.has(name) || TOME_BUILTINS.has(name) ? 'int' : undefined);

// The 64-bit pattern of a double, as an unsigned decimal for `movabsq`.
function f64bits(v) {
  const b = new DataView(new ArrayBuffer(8));
  b.setFloat64(0, v, true);
  return b.getBigUint64(0, true).toString();
}

/** `_num(x)` becomes x, marked as a whole number. */
function sayNumbers(e) {
  for (const key of Object.keys(e)) {
    let x = e[key];
    if (!x || typeof x !== 'object') continue;
    while (x.k === 'call' && x.name === '_num' && x.args.length === 1) { x = x.args[0]; x.found = 'whole'; e[key] = x; }
    sayNumbers(x);
  }
}
// What the bytecode compiler found about a name, an item or a result (`found`, see
// tellKind in ../oracle/compile.mjs) counts more than what is worked out here.
export function typeOf(e, tys, fnTypes) {
  if (e.found === 'whole' || e.found === 'dec' || e.found === 'all') return 'int';
  // (what is known here of a function value can come from another name of the same spelling)
  if (e.k === 'callv' && (e.found === 'str' || e.found === 'float')) return e.found;
  const kind = kindFrom(e, tys, fnTypes);
  if (e.found === 'any' || e.found === 'int') return kind === 'float' ? kind : 'int';
  return kind === 'int' && e.found ? e.found : kind;
}
/** What the value may be besides a whole number: 1 a text, 4 a decimal, 5 both, 0 neither. Only the running program knows. */
const isEither = (e, tys, fnTypes) => (typeOf(e, tys, fnTypes) === 'int' && { __proto__: null, any: 1, dec: 4, all: 5 }[e.found]) || 0;
/** … it is in %rax; there it becomes a text. 0 is a number here, and no missing text. */
function eitherToText(em, may) {
  if (may !== 1) {
    em.L('    movq %rax, %rdi');
    em.L(`    movq $${may}, %rsi`);
    em.L('    call sdev_spell');
    return;
  }
  const none = em.gensym('nought'), done = em.gensym('text');
  em.L('    movq %rax, %rdi');
  em.L('    testq %rdi, %rdi');
  em.L(`    jz ${none}`);
  em.L('    call sdev_as_text');
  em.L(`    jmp ${done}`);
  em.L(`${none}:`);
  em.L('    call sdev_str_int');
  em.L(`${done}:`);
}
function kindFrom(e, tys, fnTypes) {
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
      if (tt === 'tome') return tys.get(tomeValKey(e)) || (e.target.k === 'ident' && tys.get(tomeItemsKey(e.target.name))) || 'int';
      // A list written out right here, or one that only ever holds texts. Only items that are
      // texts or decimals to look at count: what typeOf says of names and calls can be a guess,
      // and taking a number for the place of a text ends the program.
      if (e.target.k === 'list') {
        const written = (x) => (x.k === 'str' ? 'str' : x.k === 'fnum' || (x.k === 'un' && x.op === '-' && x.x.k === 'fnum') ? 'float' : 'int');
        const kind = e.target.items.length ? written(e.target.items[0]) : 'int';
        return e.target.items.every((x) => written(x) === kind) ? kind : 'int';
      }
      if (e.target.k === 'call' && (e.target.name === 'split' || e.target.name === 'keys')) return 'str';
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
      if ('+-*/%'.includes(e.op) && e.op.length === 1 &&
          (typeOf(e.l, tys, fnTypes) === 'float' || typeOf(e.r, tys, fnTypes) === 'float')) return 'float';
      return 'int';
    case 'call':
      if (e.name in MIXED_KINDS) return MIXED_KINDS[e.name];
      if (e.typedAs) return typeOf(e.typedAs, tys, fnTypes);   // see spellOutMixed
      if (e.name === 'random' && e.args && e.args.length === 1) return 'int';
      if (e.name === 'min' || e.name === 'max' || e.name === 'abs') return e.args.some((x) => typeOf(x, tys, fnTypes) === 'float') ? 'float' : 'int';
      if (e.name === 'sum') return elemTypeOf(e.args[0], tys, fnTypes) === 'float' ? 'float' : 'int';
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
  if (e.k === 'call' && e.name === 'values' && e.args[0]?.k === 'ident') return tys.get(tomeItemsKey(e.args[0].name)) || 'int';
  return 'int';
}

// Key under which a program-wide tome that only ever holds texts (or only
// floats) is remembered, whatever name an item is read by.
// The functions of ../mixed-items.mjs use no program-wide names: what their own
// names stand for elsewhere must not type them.
// The helpers of ../extended/runtime.mjs know only the program-wide names of their own.
const knownOutside = (fn, kinds) => (fn && fn.startsWith('_mix_') ? []
  : fn && fn.startsWith('_fx_') ? [...kinds].filter(([key]) => /^(?:@\w+:)?_fx_/.test(key)) : kinds);
const tomeItemsKey = (name) => `@tome:${name}:*`;
// In a scope where `names` are its own, they are not the program-wide tomes.
const hideTomes = (tys, names) => { for (const n of names) tys.delete(tomeItemsKey(n)); };
// Nothing at all is known at first about a function's own names, whatever program-wide
// ones are called. (Parameters keep the guess; see inferFnTypes.)
const hideOwn = (tys, names, params) => {
  const own = new Set([...names].filter((n) => !params.includes(n)));
  for (const key of [...tys.keys()]) if (own.has(/^@(?:elem0?|tome|fnval):([^:]*)/.exec(key)?.[1] ?? key)) tys.delete(key);
};

// Key under which the value kind of `t["k"]` is remembered, so
// `set t["name"] to "ada"` followed by `say t["name"]` prints text.
function tomeValKey(e) {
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
  const called = new Set();   // functions some `name(...)` calls directly
  const findCalls = (e) => {
    if (!e || typeof e !== 'object') return;
    if (e.k === 'call') called.add(e.name);
    for (const v of Object.values(e)) findCalls(v);
  };
  findCalls(mainBody);
  findCalls(funcs);
  // Program-wide tomes whose items cannot be told from the assignments and
  // `set name[…]` seen below: changed under another name, or in a closure
  // (closure bodies are not walked here).
  const unknownItems = namesChangedElsewhere(funcs, mainBody, (n) => byName.has(n));
  const findPuts = (e, inClosure) => {
    if (!e || typeof e !== 'object') return;
    if (inClosure && (e.k === 'setIndex' || e.k === 'setField')) unknownItems.add(e.name);
    for (const v of Object.values(e)) findPuts(v, inClosure || e.k === 'lambda');
  };
  findPuts(mainBody, false);
  findPuts(funcs, false);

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
    const items = new Map();   // program-wide name → kinds put into its tome
    const noteItem = (name, kind) => {
      if (!items.has(name)) items.set(name, new Set());
      items.get(name).add(kind);
    };
    let itemsChanged = false;
    for (const f of [{ name: null, params: [], body: mainBody }, ...funcs]) {
      const tys = new Map(knownOutside(f.name, globalTys));
      const localNames = new Set(f.params || []);
      if (f.name) {
        const tmpLoc = new Map();
        (f.params || []).forEach((p, i) => tmpLoc.set(p, i));
        collectSets(f.body, tmpLoc);
        for (const k of tmpLoc.keys()) localNames.add(k);
      }
      hideTomes(tys, localNames);
      hideOwn(tys, localNames, f.params || []);
      for (const [i, p] of (f.params || []).entries()) {
        const t = f.name && fnTypes.get(`@param:${f.name}:${i}`);
        if (t) tys.set(p, t);
        // Its calls say it is no text: a program-wide text of the same name
        // is another value. (Only reached through a function value or a
        // method, the parameter keeps that name's kind as the best guess.)
        else if (called.has(f.name)) tys.delete(p);
      }
      let t = (f.name && fnTypes.get(f.name)) || 'int';
      // The same with the items of the function's own tome literals known
      // (`return x["name"]`). It counts only when all results agree.
      const own = new Map(tys);
      const results = new Set();
      const isOwn = (name) => f.name && localNames.has(name) && !handedOn.has(name);
      const handedOn = new Set();   // names whose tome may be changed under another name
      const findHandedOn = (e) => {
        if (!e || typeof e !== 'object') return;
        if (Array.isArray(e)) { e.forEach(findHandedOn); return; }
        if (e.k === 'ident') { handedOn.add(e.name); return; }
        if (e.k === 'lambda') { e.caps.forEach((c) => handedOn.add(c)); return; }
        if (e.k === 'mcall' && typeof e.recv === 'string') handedOn.add(e.recv);
        const reads = e.k === 'index' || e.k === 'field' ? [e.target] : e.k === 'call' && (e.name.startsWith('_mix_') || !byName.has(e.name)) ? e.args : [];
        for (const v of Object.values(e).flat()) if (!(reads.includes(v) && v.k === 'ident')) findHandedOn(v);
      };
      if (f.name) findHandedOn(f.body);
      const walk = (body) => {
        for (const s of body) {
          noteCalls(s, tys);
          if (s.k === 'set') {
            const vt = typeOf(s.expr, tys, fnTypes);
            if (f.name && localNames.has(s.name)) {
              own.set(s.name, typeOf(s.expr, own, fnTypes));
              if (s.expr.k === 'tome' && isOwn(s.name)) for (const pr of s.expr.pairs) if (pr.key.k === 'str') own.set(`@tome:${s.name}:${pr.key.v}`, typeOf(pr.val, own, fnTypes));
            }
            if (!f.name) {
              if (s.expr.k === 'tome') for (const pr of s.expr.pairs) noteItem(s.name, typeOf(pr.val, tys, fnTypes));
              else noteItem(s.name, 'other');
            }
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
          if ((s.k === 'setIndex' || s.k === 'setField') && !localNames.has(s.name)) noteItem(s.name, typeOf(s.expr, tys, fnTypes));
          if (s.k === 'setIndex') {
            const target = { k: 'ident', name: s.name };
            const isTome = typeOf(target, tys, fnTypes) === 'tome';
            const vt = typeOf(s.expr, tys, fnTypes);
            if (isTome && isOwn(s.name)) {
              if (s.idx.k === 'str') own.set(tomeValKey({ target, idx: s.idx }), typeOf(s.expr, own, fnTypes));
              else for (const key of [...own.keys()]) if (key.startsWith(`@tome:${s.name}:`)) own.delete(key);
            }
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
            if (isOwn(s.name)) own.set(`@tome:${s.name}:${s.field}`, typeOf(s.expr, own, fnTypes));
          }
          if (s.k === 'if') { walk(s.then_); if (s.else_) walk(s.else_); }
          if (s.k === 'while') walk(s.body);
          if (s.k === 'foreach') {
            const isTome = typeOf(s.iter, tys, fnTypes) === 'tome', known = isTome ? 'str' : elemTypeOf(s.iter, tys, fnTypes);
            const et = isTome || !s.found ? known : ['any', 'dec', 'all'].includes(s.found) ? 'int' : known === 'int' ? s.found : known;
            tys.set(s.name, et);
            own.set(s.name, et);
            if (!f.name && et !== 'int') globalTys.set(s.name, et);
            walk(s.body);
          }
          if (s.k === 'attempt') {
            walk(s.body);
            if (s.errName) {
              tys.set(s.errName, 'str');
              own.set(s.errName, 'str');
              if (!f.name) globalTys.set(s.errName, 'str');
            }
            walk(s.rescue_);
          }
          if (s.k === 'return' && s.expr) {
            const rt = typeOf(s.expr, tys, fnTypes);
            if (rt !== 'int') t = rt;
          }
          if (s.k === 'return' && !(s.expr?.k === 'call' && s.expr.name === f.name)) results.add(s.expr ? typeOf(s.expr, own, fnTypes) : 'int');
        }
      };

      walk(f.body);
      if (t === 'int' && results.size === 1 && f.body.at(-1)?.k === 'return') {
        const [kind] = results;
        if (kind === 'str' || kind === 'float') t = kind;
      }
      if (f.name && t !== 'int') fnTypes.set(f.name, t);
    }
    for (const [name, kinds] of items) {
      const [kind] = kinds;
      const known = kinds.size === 1 && (kind === 'str' || kind === 'float') && !unknownItems.has(name) ? kind : undefined;
      const key = tomeItemsKey(name);
      if (globalTys.get(key) === known) continue;
      if (known) globalTys.set(key, known); else globalTys.delete(key);
      itemsChanged = true;
    }
    if (fnTypes.size === beforeFn && globalTys.size === beforeGlob && !itemsChanged && pass >= 2) break;
  }
  return fnTypes;
}

/** Does this code call a function of the program? Such functions look for room on the stack. */
function callsOthers(e, functions) {
  if (!e || typeof e !== 'object') return false;
  if (Array.isArray(e)) return e.some((x) => callsOthers(x, functions));
  if (e.k === 'callv' || e.k === 'mcall' || (e.k === 'call' && functions.has(e.name))) return true;
  return e.k !== 'lambda' && Object.values(e).some((x) => callsOthers(x, functions));
}
/** Puts that check at the start of a function; what is returned goes behind its end. */
function checkRoom(body, em) {
  if (!callsOthers(body, em.functions)) return () => {};
  const deep = em.gensym('deep');
  em.L('    cmpq %fs:72, %rsp');
  em.L(`    jb ${deep}`);
  return () => { em.L(`${deep}:`); em.L('    call sdev_too_deep'); };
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

// %rax by %rcx. The processor stops the program when it divides by 0, and when it divides
// the smallest number by -1, so these go round `idivq`: anything by 0 is 0, as on the VM.
// `by` is the divisor where the program says it, or 0.
function emitDivide(op, by, em) {
  const divide = () => { em.L('    cqto'); em.L('    idivq %rcx'); if (op === '%') em.L('    movq %rdx, %rax'); };
  if (by !== 0 && by !== -1) { divide(); return; }
  const zero = em.gensym('divzero'), one = em.gensym('divone'), done = em.gensym('divdone');
  em.L('    testq %rcx, %rcx');
  em.L(`    jz ${zero}`);
  em.L('    movq %rcx, %rdx');
  em.L('    addq $1, %rdx');
  em.L('    testq %rdx, %rdx');
  em.L(`    jz ${op === '%' ? zero : one}`);
  divide();
  em.L(`    jmp ${done}`);
  if (op === '/') { em.L(`${one}:`); em.L('    negq %rax'); em.L(`    jmp ${done}`); }
  em.L(`${zero}:`);
  em.L('    movq $0, %rax');
  em.L(`${done}:`);
}

/**
 * + - * / < > <= >= is, where a decimal may be on one side or both and only the running
 * program knows (sdev_either). False when that is not so: then nothing was written.
 */
function emitLooking(e, em, locals, tys, fnTypes) {
  const what = { __proto__: null, '+': 14, '-': 15, '*': 16, '/': 17, '<': 18, '>': 19, is: 20, isnot: 20, '<=': 26, '>=': 27, '%': 21 }[e.op];
  const kinds = [e.l, e.r].map((x) => typeOf(x, tys, fnTypes));
  if (!what || !kinds.every((k) => k === 'int' || k === 'float')) return false;
  const some = isEither(e.l, tys, fnTypes) | isEither(e.r, tys, fnTypes);
  if (kinds.includes('float')) {
    // the other side becomes a decimal, unless there may be texts to join or compare
    const texts = e.op === '+' ? some & 1 : what === 20 && (some & 1 || e.l.look || e.r.look);
    if (kinds[0] === kinds[1] || !texts) return false;
  } else if (!(some & 4)) return false;
  emitExpr(e.l, em, locals, tys, fnTypes);
  em.L('    pushq %rax');
  emitExpr(e.r, em, locals, tys, fnTypes);
  em.L('    movq %rax, %rsi');
  em.L('    popq %rdi');
  em.L(`    movq $${what}, %rdx`);
  em.L('    call sdev_either');
  if (e.op === 'isnot') {
    em.L('    testq %rax, %rax');
    em.L('    sete %al');
    em.L('    movzbq %al, %rax');
  }
  return true;
}

/** A number written in the program. Words are 64 bits: past 32 bits it takes movabsq. */
function loadNumber(e, register, em) {
  if (e.v === (e.v | 0)) em.L(`    movq $${e.v}, ${register}`);
  else em.L(`    movabsq $${BigInt.asIntN(64, e.big ?? BigInt(Math.trunc(e.v)))}, ${register}`);
}

function emitExpr(e, em, locals, tys = new Map(), fnTypes = new Map()) {
  // Every expression leaves its value in %rax.
  switch (e.k) {
    case 'num':
      loadNumber(e, '%rax', em);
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
        // a literal has 32 bits, also after the minus: -2147483648 is below zero
        if (e.x.k === 'num' && Math.abs(e.x.v) < 2 ** 31) { em.L(`    movq $${-e.x.v | 0}, %rax`); return; }
        emitExpr(e.x, em, locals, tys, fnTypes);
        if (typeOf(e.x, tys, fnTypes) === 'float') {
          // Flip the IEEE-754 sign bit.
          em.L('    movabsq $-9223372036854775808, %rcx');
          em.L('    xorq %rcx, %rax');
        } else if (isEither(e.x, tys, fnTypes) & 4) {
          em.L('    movq %rax, %rsi');
          em.L('    movq $0, %rdi');
          em.L('    movq $15, %rdx');
          em.L('    call sdev_either');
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
      if (e.spelled) { emitExpr(e.spelled, em, locals, tys, fnTypes); return; }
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
      if (e.spelled) { emitExpr(e.spelled, em, locals, tys, fnTypes); return; }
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
      const isTome = e.byName || readsByName(e.target, e.idx, tys, fnTypes);
      if (em.quick && !isTome && isSimple(e.target)) {
        emitExpr(e.idx, em, locals, tys, fnTypes);
        emitInto('%rcx', e.target, em, locals);
        em.L('    movq 8(%rcx,%rax,8), %rax');
        return;
      }
      emitExpr(e.target, em, locals, tys, fnTypes);
      em.L('    pushq %rax');
      emitExpr(e.idx, em, locals, tys, fnTypes);
      em.L('    popq %rcx');
      const get = () => {
        // tome_get: string key lookup.
        em.L('    movq %rcx, %rdi');
        em.L('    movq %rax, %rsi');
        em.L('    call sdev_tget');
      };
      if (isTome) get();
      else if (isEither(e.idx, tys, fnTypes) & 1) {
        const tome = emitIsTome(em), done = em.gensym('got');
        em.L('    movq 8(%rcx,%rax,8), %rax');
        em.L(`    jmp ${done}`);
        em.L(`${tome}:`);
        get();
        em.L(`${done}:`);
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
      if (emitLooking(e, em, locals, tys, fnTypes)) return;
      if (e.op === '+' && isEither(e, tys, fnTypes)) {
        emitExpr(e.l, em, locals, tys, fnTypes);
        em.L('    pushq %rax');
        emitExpr(e.r, em, locals, tys, fnTypes);
        em.L('    movq %rax, %rsi');
        em.L('    popq %rdi');
        em.L('    call sdev_plus');
        return;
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
      const either = typeOf(e.l, tys, fnTypes) === 'int' && typeOf(e.r, tys, fnTypes) === 'int'
        && (isEither(e.l, tys, fnTypes) || isEither(e.r, tys, fnTypes));
      if ((e.op === 'is' || e.op === 'isnot') &&
          (either || typeOf(e.l, tys, fnTypes) === 'str' || typeOf(e.r, tys, fnTypes) === 'str') &&
          // against a number that is written out there is no text to compare, as on the VM
          !isWholeLiteral(e.l) && !isWholeLiteral(e.r)) {
        // Milestone 6d: text compares by value, not by pointer. An untyped
        // side (a list item, a parameter) already holds a text pointer, as in
        // the VM's STREQ — it must not be converted with str(). It may hold a
        // number as well, and sdev_text_is copes with that.
        const asText = (x) => (typeOf(x, tys, fnTypes) === 'int'
          ? emitExpr(x, em, locals, tys, fnTypes)
          : emitStrExpr(x, em, locals, tys, fnTypes));
        asText(e.l);
        em.L('    pushq %rax');
        asText(e.r);
        em.L('    movq %rax, %rsi');
        em.L('    popq %rdi');
        if (either) {
          // two numbers can be the same as well
          const same = em.gensym('same'), done = em.gensym('compared');
          em.L('    cmpq %rsi, %rdi');
          em.L(`    je ${same}`);
          em.L('    call sdev_text_is');
          em.L(`    jmp ${done}`);
          em.L(`${same}:`);
          em.L('    movq $1, %rax');
          em.L(`${done}:`);
        } else em.L('    call sdev_text_is');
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
        // `ucomisd` calls two decimals below, above and equal at once when one of
        // them is NaN. These answer as the VM does: `is`, `<` and `>` say no, and
        // `is not`, `>=` and `<=` are their opposites. (`<` asks whether r > l.)
        const FCMP = {
          'is': ['sete', 'setnp %cl', 'andb %cl, %al'], 'isnot': ['setne', 'setp %cl', 'orb %cl, %al'],
          '<': ['seta'], '>=': ['setae'], '>': ['seta'], '<=': ['setae'],
        };
        if ((lf || rf) && e.op === '%') { emitDecimals(e.l, e.r, 21, em, locals, tys, fnTypes); return; }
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
            em.L(e.op === '<' || e.op === '<=' ? '    ucomisd %xmm0, %xmm1' : '    ucomisd %xmm1, %xmm0');
            const [set, ...parity] = FCMP[e.op];
            em.L(`    ${set} %al`);
            for (const line of parity) em.L(`    ${line}`);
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
      if (em.quick) emitPair(e.l, e.r, em, locals, tys, fnTypes);
      else {
        emitExpr(e.l, em, locals, tys, fnTypes);
        em.L('    pushq %rax');
        emitExpr(e.r, em, locals, tys, fnTypes);
        em.L('    movq %rax, %rcx');
        em.L('    popq %rax');            // %rax = L, %rcx = R
      }
      switch (e.op) {
        case '+': em.L('    addq %rcx, %rax'); return;
        case '-': em.L('    subq %rcx, %rax'); return;
        case '*': em.L('    imulq %rcx, %rax'); return;
        case '/': case '%': return emitDivide(e.op, e.r.k === 'num' && e.r.v < 2 ** 31 ? e.r.v : 0, em);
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
      if (e.name in MIXED_KINDS) {
        emitExpr(e.args[0], em, locals, tys, fnTypes);
        if (e.name === '_mix_dec') {
          em.L('    movq %rax, %rdi');
          em.L('    call sdev_str_float');
        }
        return;
      }
      if (emitBuiltin(e, em, locals, tys, fnTypes)) return;
      const info = em.functions.get(e.name);
      if (!info) throw new Error(`native: unknown function ${e.name}`);
      if (e.args.length !== info.arity) throw new Error(`native: ${e.name} arity`);
      emitArgs(e.args, em, locals, tys, fnTypes);
      em.L(`    call ${info.label}`);
      if (e.args.length > 0) em.L(`    addq $${e.args.length * 8}, %rsp`);
      return;
    }
    // ---- Milestone 6f: first-class functions, closures, objects ----
    //
    // A function value is a heap closure: [i64 code ptr][i64 ncaps][caps...].
    // Calls through a value put the closure pointer in %r10; a lambda body
    // copies its captures out of %r10 in its prologue, so the argument
    // convention is unchanged.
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
      emitArgs(e.args, em, locals, tys, fnTypes);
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
      emitArgs([{ k: 'ident', name: e.recv }, ...e.args], em, locals, tys, fnTypes);   // `self` is the first one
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
// `x["name"]` is a tome read even when x arrived untyped (through a list, a
// parameter or a function value): lists are only ever indexed by number.
function readsByName(target, idx, tys, fnTypes) {
  return typeOf(target, tys, fnTypes) === 'tome' || typeOf(idx, tys, fnTypes) === 'str';
}

/**
 * The list or tome is in %rcx, and what it is read by may be a text or a number: goes to the
 * label that is returned when it is a tome. (The word behind the count tells: MAGIC_TOME.)
 */
function emitIsTome(em) {
  const tome = em.gensym('bykey');
  em.L('    movq 8(%rcx), %r8');
  em.L('    movabsq $5999996840648330565, %r9');
  em.L('    cmpq %r9, %r8');
  em.L(`    je ${tome}`);
  return tome;
}

function emitStrExpr(e, em, locals, tys, fnTypes) {
  emitExpr(e, em, locals, tys, fnTypes);
  const may = isEither(e, tys, fnTypes);
  if (may) { eitherToText(em, may); return; }
  const t = typeOf(e, tys, fnTypes);
  if (t !== 'str') {
    em.L('    movq %rax, %rdi');
    em.L(`    call ${t === 'float' ? 'sdev_str_float' : 'sdev_str_int'}`);
  }
}

// May a value the program uses as a text or list be a number all the same?
// The functions of runtime.s that take texts look for themselves.
const mayBeNumber = (e, tys, fnTypes) => !(e.k === 'str' || e.k === 'list' || e.k === 'tome'
  || (e.k === 'bin' && e.op === '+' && typeOf(e, tys, fnTypes) === 'str')
  || (e.k === 'call' && (STR_BUILTINS.has(e.name) || LIST_BUILTINS.has(e.name) || TOME_BUILTINS.has(e.name))));

const isWholeLiteral = (e) => e.k === 'num' || (e.k === 'un' && e.op === '-' && isWholeLiteral(e.x));

// Evaluate `e` and leave *double bits* in %rax, widening integers on the fly.
function emitFloatExpr(e, em, locals, tys, fnTypes) {
  emitExpr(e, em, locals, tys, fnTypes);
  if (e.look || isEither(e, tys, fnTypes) & 4) {
    // nobody knows whether it is one already
    if (typeOf(e, tys, fnTypes) === 'float') return;
    em.L('    movq %rax, %rdi');
    em.L('    call sdev_to_dec');
  } else if (typeOf(e, tys, fnTypes) !== 'float') {
    em.L('    cvtsi2sdq %rax, %xmm0');
    em.L('    movq %xmm0, %rax');
  }
}

// ---------------------------------------------------------------------------
// sin, exp, pow and the like to the last digit. runtime-float.sdev is the
// bare-metal targets' float runtime, written in SDEV, with V8's fdlibm for
// these. Programs that use one get its functions compiled along, so all native
// targets compute exactly what the seed VM does. (Its printing and num(text)
// stay with the bare metal: runtime.s and runtime-arm64.c have their own.) Its low-level words are renamed
// to __x_* intrinsics, so a program's own `peek8` or `bit_and` (the
// simulated ones in lang/stdlib/v2/hw.sdev) never meet the runtime's.
// ---------------------------------------------------------------------------
const FLOAT_RT_WORDS = /\b(peek8|peek16|peek32|peek64|poke8|poke16|poke32|poke64|bit_and|bit_or|bit_xor|bit_not|bit_shl|bit_shr|link_addr|__as_bits|__as_float|__f64)\(/g;
// Builtins served by the runtime: v2 name → [runtime function, arity].
const FLOAT_RT_CALLS = {
  sin: '__rt_fsin', fsin: '__rt_fsin', cos: '__rt_fcos', fcos: '__rt_fcos',
  tan: '__rt_ftan', ftan: '__rt_ftan', exp: '__rt_fexp', fexp: '__rt_fexp',
  log: '__rt_flog', flog: '__rt_flog', pow: '__rt_fpow', fpow: '__rt_fpow',
};
let floatRuntimeAst = null;
function floatRuntime() {
  if (!floatRuntimeAst) {
    const src = nativeText('runtime-float.sdev').replace(FLOAT_RT_WORDS, '__x_$1(');
    floatRuntimeAst = parseWithKinds(src).ast.filter((s) => s.k === 'func');
  }
  return floatRuntimeAst;
}
// Every name a subtree calls.
function scanCalls(node, names) {
  if (Array.isArray(node)) { for (const x of node) scanCalls(x, names); return; }
  if (!node || typeof node !== 'object') return;
  if (node.k === 'call' && typeof node.name === 'string') names.add(node.name);
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (v && typeof v === 'object') scanCalls(v, names);
  }
}
// The runtime functions a program needs: the math functions it calls, and
// everything those call in turn.
function floatRuntimeFor(ast) {
  const names = new Set();
  scanCalls(ast, names);
  if (![...names].some((n) => Object.hasOwn(FLOAT_RT_CALLS, n))) return [];
  const rt = floatRuntime();
  const byName = new Map(rt.map((f) => [f.name, f]));
  const want = [];
  for (const n of names) if (Object.hasOwn(FLOAT_RT_CALLS, n)) want.push(FLOAT_RT_CALLS[n]);
  const keep = new Set();
  while (want.length) {
    const n = want.pop();
    if (keep.has(n) || !byName.has(n)) continue;
    keep.add(n);
    const inner = new Set();
    scanCalls(byName.get(n).body, inner);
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

// What sdev_decimals does with two values, as decimals.
function emitDecimals(a, b, what, em, locals, tys, fnTypes) {
  emitFloatExpr(a, em, locals, tys, fnTypes);
  em.L('    pushq %rax');
  emitFloatExpr(b, em, locals, tys, fnTypes);
  em.L('    movq %rax, %rsi');
  em.L('    popq %rdi');
  em.L(`    movq $${what}, %rdx`);
  em.L('    call sdev_decimals');
}

// Milestone 6c builtins. Returns true when it handled the call.
function emitBuiltin(e, em, locals, tys, fnTypes) {
  const n = e.name;
  // a decimal where a text belongs becomes one, as on the VM
  const texts = n === 'int' || n === 'num' ? [] : TEXT_ARGS[n] ?? [];
  const a = e.args.map((x, i) => (
    texts.includes(i) && typeOf(x, tys, fnTypes) === 'float' ? { k: 'call', name: 'str', args: [x] } : x));
  const one = () => {
    emitExpr(a[0], em, locals, tys, fnTypes);
    if (texts.includes(0) && isEither(a[0], tys, fnTypes)) eitherToText(em, isEither(a[0], tys, fnTypes));
  };
  // Two operands: the first in %rax, the second in %rcx.
  const two = () => emitPair(a[0], a[1], em, locals, tys, fnTypes);
  if (Object.hasOwn(FLOAT_RT_CALLS, n) && em.functions.has(FLOAT_RT_CALLS[n])) {
    // worked out from left to right, the first one lowest
    if (a.length === 2) em.L('    subq $16, %rsp');
    a.forEach((x, k) => {
      emitFloatExpr(x, em, locals, tys, fnTypes);
      em.L(a.length === 2 ? `    movq %rax, ${8 * k}(%rsp)` : '    pushq %rax');
    });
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
      if (em.quick || !mayBeNumber(a[0], tys, fnTypes)) { em.L('    movq (%rax), %rax'); return true; }
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_len');
      return true;
    case 'abs':
      if (typeOf(a[0], tys, fnTypes) === 'float') {
        emitExpr(a[0], em, locals, tys, fnTypes);
        em.L('    movq %rax, %rdi');
        em.L('    call sdev_fabs');
        return true;
      }
      one();
      if (isEither(a[0], tys, fnTypes) & 4) {
        em.L('    movq %rax, %rdi');
        em.L('    movq $0, %rsi');
        em.L('    movq $24, %rdx');
        em.L('    call sdev_either');
        return true;
      }
      em.L('    movq %rax, %rcx');
      em.L('    sarq $63, %rcx');
      em.L('    xorq %rcx, %rax');
      em.L('    subq %rcx, %rax');
      return true;
    case 'ord':               // ord(s, i) — byte at index i
      one();
      em.L('    pushq %rax');
      emitExpr(a[1], em, locals, tys, fnTypes);
      if (em.quick || !mayBeNumber(a[0], tys, fnTypes)) {
        em.L('    popq %rcx');
        em.L('    movzbq 8(%rcx,%rax,1), %rax');
        return true;
      }
      em.L('    movq %rax, %rsi');
      em.L('    popq %rdi');
      em.L('    call sdev_ord');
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
      if (typeOf(a[0], tys, fnTypes) === 'str' && mayBeNumber(a[0], tys, fnTypes)) {
        em.L('    movq %rax, %rdi');
        em.L('    call sdev_as_text');
      }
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
    case '_and': case '_or': case '_xor':
      emitPair(a[0], a[1], em, locals, tys, fnTypes);
      em.L(`    ${n.slice(1)}q %rcx, %rax`);
      return true;
    case '_shr': case '_shl': // `_shr` fills with zeros
      if (a[1].k !== 'num') {
        emitPair(a[0], a[1], em, locals, tys, fnTypes);
        em.L(`    ${n.slice(1)}q %cl, %rax`);
        return true;
      }
      if (a[1].v < 0 || a[1].v > 63) throw new Error(`native: ${n} takes 0 to 63 bits`);
      emitExpr(a[0], em, locals, tys, fnTypes);
      em.L(`    ${n.slice(1)}q $${a[1].v}, %rax`);
      return true;
    case '_low': // the low 32 bits
      emitExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movl %eax, %eax');
      return true;
    case '_rot': // the low 32 bits turned left by a written number
      if (a[1].k !== 'num' || a[1].v < 1 || a[1].v > 31) throw new Error('native: _rot needs a written number of bits');
      emitExpr(a[0], em, locals, tys, fnTypes);
      em.L(`    roll $${a[1].v}, %eax`);
      return true;
    case '_high': // the high half of the product of two 32-bit numbers
      emitPair(a[0], a[1], em, locals, tys, fnTypes);
      em.L('    movl %eax, %eax');
      em.L('    movl %ecx, %ecx');
      em.L('    imulq %rcx, %rax');
      em.L('    shrq $32, %rax');
      return true;
    case '_word': // the 32-bit word at a byte of a text; nobody checks the place
      emitPair(a[0], a[1], em, locals, tys, fnTypes);
      em.L('    movq 8(%rax,%rcx,1), %rax');
      em.L('    movl %eax, %eax');
      return true;
    case '_bytes': // the list itself becomes a text of so many bytes (see _fx_cr_text)
      emitPair(a[0], a[1], em, locals, tys, fnTypes);
      em.L('    movq %rcx, (%rax)');
      return true;
    case '_move': { // copies bytes into a list, eight at a time (see pack.sdev); nobody checks the places
      const next = em.gensym('move'), done = em.gensym('moved');
      emitPair(a[0], a[1], em, locals, tys, fnTypes);
      em.L('    movq 8(%rcx), %rdx');
      em.L('    addq %rax, %rdx');
      em.L('    movq 32(%rcx), %rsi');
      em.L('    movq 16(%rcx), %rax');
      em.L('    addq %rax, %rsi');
      em.L('    movq 24(%rcx), %rdi');
      em.L('    addq %rdx, %rdi');
      em.L('    movq 48(%rcx), %r8');
      em.L(`${next}:`);
      em.L('    cmpq %rdi, %rdx');
      em.L(`    jge ${done}`);
      em.L('    movq 8(%rsi), %rax');
      em.L('    movq %rax, 8(%rdx)');
      em.L('    addq %r8, %rdx');
      em.L('    addq %r8, %rsi');
      em.L(`    jmp ${next}`);
      em.L(`${done}:`);
      em.L('    xorq %rax, %rax');
      return true;
    }
    case '_paint': // paints into a picture (picture.sdev; sdev_paint in runtime.s says how)
    case '_lanes': // calculates with whole lists (vector.sdev; sdev_lanes in runtime.s says how)
      emitPair(a[0], a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L('    movq %rcx, %rsi');
      em.L(`    call sdev${n}`);
      return true;
    case '_same': { // how many bytes of a text agree at two places
      const next = em.gensym('same'), few = em.gensym('few'), done = em.gensym('sames');
      emitPair(a[0], a[1], em, locals, tys, fnTypes);
      em.L('    movq 8(%rcx), %rdx');
      em.L('    addq %rax, %rdx');
      em.L('    movq 16(%rcx), %rsi');
      em.L('    addq %rax, %rsi');
      em.L('    movq 24(%rcx), %rdi');
      em.L('    xorq %r8, %r8');
      em.L(`${next}:`);
      em.L('    movq %r8, %rcx');
      em.L('    addq $8, %rcx');
      em.L('    cmpq %rdi, %rcx');
      em.L(`    jg ${few}`);
      em.L('    movq 8(%rdx,%r8,1), %rax');
      em.L('    movq 8(%rsi,%r8,1), %rcx');
      em.L('    cmpq %rcx, %rax');
      em.L(`    jne ${few}`);
      em.L('    addq $8, %r8');
      em.L(`    jmp ${next}`);
      em.L(`${few}:`);
      em.L('    cmpq %rdi, %r8');
      em.L(`    jge ${done}`);
      em.L('    movzbq 8(%rdx,%r8,1), %rax');
      em.L('    movzbq 8(%rsi,%r8,1), %rcx');
      em.L('    cmpq %rcx, %rax');
      em.L(`    jne ${done}`);
      em.L('    addq $1, %r8');
      em.L(`    jmp ${few}`);
      em.L(`${done}:`);
      em.L('    movq %r8, %rax');
      return true;
    }
    case '_task':
      emitPair(a[0], a[1], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L('    movq %rcx, %rsi');
      em.L('    call sdev_task');
      return true;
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
      if (n === 'f2i' && (a[0].look || isWholeLiteral(a[0]))) emitFloatExpr(a[0], em, locals, tys, fnTypes);
      else one();
      em.L('    movq %rax, %rdi');
      if (n === 'sum' && isEither(e, tys, fnTypes)) {
        em.L('    movq $25, %rdx');
        em.L('    call sdev_either');
      } else em.L(`    call sdev_${n === 'sum' && typeOf(e, tys, fnTypes) === 'float' ? 'sum_dec' : n}`);
      return true;
    case 'i2f':
      if (typeOf(a[0], tys, fnTypes) === 'float' || isEither(a[0], tys, fnTypes) & 4) { emitFloatExpr(a[0], em, locals, tys, fnTypes); return true; }
      one();
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_i2f');
      return true;
    case 'tan':
    case 'ftan':
    case 'fabs':
    case 'fneg':
      // `fneg(fneg(x))` on an untyped x says "these bits are a float", as it does
      // in the VM; widening them like a whole number would change the value.
      if (n === 'fneg' && a[0].k === 'call' && a[0].name === 'fneg' && a[0].args[0].k !== 'num' && typeOf(a[0].args[0], tys, fnTypes) === 'int') {
        (a[0].args[0].look ? emitFloatExpr : emitExpr)(a[0].args[0], em, locals, tys, fnTypes);
        return true;
      }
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
      if (isEither(a[0], tys, fnTypes) === 4) { emitFloatExpr(a[0], em, locals, tys, fnTypes); return true; }
      emitStrExpr(a[0], em, locals, tys, fnTypes);
      em.L('    movq %rax, %rdi');
      em.L('    call sdev_num');
      return true;
    case 'int': {                   // int(f) or int(s) — truncate toward zero
      if (typeOf(a[0], tys, fnTypes) === 'str' || isEither(a[0], tys, fnTypes) % 2) {
        emitStrExpr(a[0], em, locals, tys, fnTypes);
        em.L('    movq %rax, %rdi');
        em.L('    call sdev_int');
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
      const what = n === 'min' ? 22 : 23;
      if (a.some((x) => typeOf(x, tys, fnTypes) === 'float')) { emitDecimals(a[0], a[1], what, em, locals, tys, fnTypes); return true; }
      if (a.some((x) => isEither(x, tys, fnTypes) & 4)) {
        emitExpr(a[0], em, locals, tys, fnTypes);
        em.L('    pushq %rax');
        emitExpr(a[1], em, locals, tys, fnTypes);
        em.L('    movq %rax, %rsi');
        em.L('    popq %rdi');
        em.L(`    movq $${what}, %rdx`);
        em.L('    call sdev_either');
        return true;
      }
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
      const either = isEither(s.expr, tys, fnTypes);
      const st = either ? 'str' : typeOf(s.expr, tys, fnTypes);
      emitExpr(s.expr, em, locals, tys, fnTypes);
      if (either) eitherToText(em, either);
      em.L(`    movq %rax, %rdi`);
      em.L(`    call ${st === 'str' ? 'sdev_say_str' : st === 'float' ? 'sdev_say_float' : 'sdev_say_int'}`);
      return;
    }
    case 'setIndex': {
      const target = { k: 'ident', name: s.name };
      const isTome = s.byName || readsByName(target, s.idx, tys, fnTypes);
      const valTy = typeOf(s.expr, tys, fnTypes);
      if (isTome) {
        tys.set(tomeValKey({ target, idx: s.idx }), valTy);
      } else if (s.idx && s.idx.k === 'num' && s.idx.v === 0) {
        tys.set(`@elem0:${s.name}`, valTy);
      } else if (valTy !== 'int') {
        tys.set(`@elem:${s.name}`, valTy);
      }
      if (s.spelled) { emitStmt(s.spelled, em, locals, ctx); return; }
      if (em.quick && !isTome && isSimple(s.idx)) {
        emitExpr(s.expr, em, locals, tys, fnTypes);
        emitInto('%rdx', s.idx, em, locals);
        emitInto('%rcx', target, em, locals);
        em.L('    movq %rax, 8(%rcx,%rdx,8)');
        return;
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
      } else if (isEither(s.idx, tys, fnTypes) & 1) {
        em.L('    popq %rdx');
        em.L('    popq %rcx');
        const tome = emitIsTome(em), done = em.gensym('put');
        em.L('    movq %rax, 8(%rcx,%rdx,8)');
        em.L(`    jmp ${done}`);
        em.L(`${tome}:`);
        em.L('    movq %rcx, %rdi');
        em.L('    movq %rdx, %rsi');
        em.L('    movq %rax, %rdx');
        em.L('    call sdev_tset');
        em.L(`${done}:`);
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
        expr: { k: 'index', target: { k: 'ident', name: seqName }, idx: { k: 'ident', name: idxName }, ...(iterTy !== 'tome' && s.found && { found: s.found }) },
      }, em, locals, ctx);
      if (iterTy === 'tome') tys.set(s.name, 'str');
      const cont = em.gensym('fecont');
      (ctx.loops ||= []).push({ brk: end, cont, tries: ctx.tries || 0 });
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
      // `set n to _num(n)` only says what a parameter is (sayNumbers)
      if (s.expr.k === 'ident' && s.expr.name === s.name && s.expr.found === 'whole') { tys.set(s.name, 'int'); return; }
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
      (ctx.loops ||= []).push({ brk: end, cont: top, tries: ctx.tries || 0 });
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
      // Leaving `attempt` bodies drops their handlers first.
      for (let k = ctx.tries || 0; k > loop.tries; k--) em.L('    call sdev_try_pop');
      em.L(`    jmp ${s.k === 'break' ? loop.brk : loop.cont}`);
      return;
    }
    case 'setField': {
      const ft = typeOf(s.expr, tys, fnTypes);
      if (ft !== 'int') fnTypes.set(`@field:${s.field}`, ft);
      if (s.spelled) { emitStmt(s.spelled, em, locals, ctx); return; }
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
      ctx.tries = (ctx.tries || 0) + 1;
      s.body.forEach(x => emitStmt(x, em, locals, ctx));
      ctx.tries--;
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
      // A function of decimals hands a whole number that is written out back as one.
      if (s.expr) ((s.asDecimal ?? ctx.ret === 'float') && isWholeLiteral(s.expr) ? emitFloatExpr : emitExpr)(s.expr, em, locals, tys, fnTypes);
      else em.L('    xorq %rax, %rax');
      if (ctx.tries) {
        // The value is computed under the handlers, then they are dropped
        // (sdev_try_pop overwrites %rax).
        em.L('    pushq %rax');
        for (let k = ctx.tries; k > 0; k--) em.L('    call sdev_try_pop');
        em.L('    popq %rax');
      }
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

/**
 * A program that opens connections gets secure ones here: the functions of
 * lang/stdlib/v2/tls.sdev take the place of the `_fx_tls_*` ones in
 * extended.sdev that only say they are missing. Virtual machines leave this to
 * the program that runs them, so their programs stay small.
 */
function withTls(ast) {
  if (!ast.some((s) => s.k === 'func' && s.name === '_fx_tls_open')) return ast;
  const tls = parse(TLS);
  const has = new Set(tls.filter((s) => s.k === 'func').map((s) => s.name));
  return [...tls.filter((s) => s.k !== 'func'), ...ast.filter((s) => s.k !== 'func' || !has.has(s.name)), ...tls.filter((s) => s.k === 'func')];
}

/** The letters of picture.sdev, which a virtual machine asks its host for, become part of the program. */
function withLetters(ast) {
  if (!ast.some((s) => s.k === 'func' && s.name === '_fx_pt_letters')) return ast;
  const own = parse(`#!sdev v2\nto _fx_pt_letters with which\n  if which is 1\n    return ${JSON.stringify(LETTERS.bold)}\n  end\n  if which is 2\n    return ${JSON.stringify(LETTERS.mono)}\n  end\n  return ${JSON.stringify(LETTERS.regular)}\nend\n`);
  return ast.map((s) => (s.k === 'func' && s.name === '_fx_pt_letters' ? own.find((f) => f.k === 'func') : s));
}

export function generateAsm(source, opts = {}) {
  // Milestone 6g: modules (`use "path"`) are prelinked by the shared pass;
  // a host may supply its own resolver (the CLI resolves relative to the
  // source file's directory).
  const parsed = opts.readModule
    ? parseWithKinds(source, opts.readModule)
    : parseWithKinds(source);
  const { classes } = parsed;
  const mixed = mixedMarks(parsed.ast, classes, builtinKind);
  const ast = withLetters(withTls(mixed ? spellOutMixed(mixed.program, mixed.marks) : parsed.ast));
  sayNumbers(ast);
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
    em.quick = f.name.startsWith('_tls_') || f.name.startsWith('_fx_cr_') || f.name.startsWith('_fx_pk_');
    em.L(`${info.label}:`);
    em.L('    pushq %rbp');
    em.L('    movq %rsp, %rbp');
    em.L(`    subq $${8 * frameSlots}, %rsp`);
    const noRoom = checkRoom(f.body, em);
    // Zero-initialize all local slots so any read-before-write local is 0,
    // and initialize string-typed non-param locals to an empty string literal.
    const emptyLbl = em.strLabel('');
    em.L('    xorq %rax, %rax');
    for (let si = f.params.length; si < locals.size; si++) {
      em.L(`    movq %rax, -${8 * (si + 1)}(%rbp)`);
    }
    // Params: the caller put the first one lowest, then `call` pushed the return address.
    // So arg[0] is at 16(%rbp), arg[1] at 24(%rbp), ...
    // Copy params from stack into local slots.
    f.params.forEach((_p, i) => {
      em.L(`    movq ${16 + 8 * i}(%rbp), %rax`);
      em.L(`    movq %rax, -${8 * (i + 1)}(%rbp)`);
    });
    const epilogue = em.gensym('ret');
    const ptys = new Map(knownOutside(f.name, em.fnTypes._globals || []));
    hideTomes(ptys, locals.keys());
    hideOwn(ptys, locals.keys(), f.params);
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
    const ctx = { epilogue, tys: ptys, fnTypes: em.fnTypes, ret: em.fnTypes.get(f.name) };
    f.body.forEach(s => emitStmt(s, em, locals, ctx));
    // Implicit return 0
    em.L('    xorq %rax, %rax');
    em.L(`${epilogue}:`);
    em.L('    movq %rbp, %rsp');
    em.L('    popq %rbp');
    em.L('    ret');
    noRoom();
  }

  em.quick = false;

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
    const noRoom = checkRoom(lam.body, em);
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
    hideTomes(ltys, locals.keys());
    const ctx = { epilogue, tys: ltys, fnTypes: em.fnTypes };
    lam.body.forEach(s => emitStmt(s, em, locals, ctx));
    em.L('    xorq %rax, %rax');
    em.L(`${epilogue}:`);
    em.L('    movq %rbp, %rsp');
    em.L('    popq %rbp');
    em.L('    ret');
    noRoom();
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
  em.L('    .globl sdev_texts_end');   // see .Lown_text in runtime.s
  em.L('sdev_texts_end:');

  // .bss for globals
  em.L('    .bss');
  em.L('    .align 8');
  for (const [, lbl] of em.globals) {
    em.L(`${lbl}:`);
    em.L('    .quad 0');
  }

  return em.lines.join('\n') + '\n';
}
