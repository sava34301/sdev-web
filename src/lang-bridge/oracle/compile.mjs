// SDEV v2 bootstrap compiler — Milestone 3 (functions + call frames).
//
// Compiles a subset of SDEV v2 to bytecode for the stage-0 WAT VM
// (see lang/bootstrap/seed.wat for the opcode table and memory layout).
//
// Bootstrap-only: this file is written in JavaScript so the very first
// stage of the toolchain has *something* to emit bytecode. Once the
// stage-3 self-hosted compiler (lang/compiler/*.sdev) is complete, this
// file is deleted and SDEV compiles SDEV directly.
//
// Supported subset:
//   say <expr>
//   set <name> to <expr>
//   if <cond>  ... [else ...] end
//   while <cond> ... end
//   to <name> [with p1 p2 ...] ... end     (recursive functions)
//   return <expr>
//   integer / string literals, identifiers
//   fn(args) call form, `name with a b` form
//   + - * / %,  is / is not / < > <= >=,  and / or / not

import { tokenize, SdevError } from '../v2-lexer.mjs';
import { setModuleReader, defaultReadModule, prelink } from '../prelink.mjs';
import { prelinkV2 } from '../shapes.mjs';
import { desugarKinds, parse, parseWithKinds, parseProgram } from '../v2-parser.mjs';
import { collectSets as collectSetNames, resolveMethodReturnType } from '../v2-types.mjs';

export { setModuleReader, prelink, desugarKinds, parse, parseWithKinds };

const OP = {
  PUSH_I32: 0x01, PUSH_STR: 0x02, LOAD: 0x03, STORE: 0x04, POP: 0x05, PUSH_I64: 0x06,
  ADD: 0x10, SUB: 0x11, MUL: 0x12, DIV: 0x13, MOD: 0x14,
  EQ: 0x20, NE: 0x21, LT: 0x22, GT: 0x23, LE: 0x24, GE: 0x25,
  NOT: 0x30, JMP: 0x40, JZ: 0x41, SAY_I32: 0x50, SAY_STR: 0x51,
  CALLV: 0xC4,
  CALL: 0x60, RET: 0x61, ENTER: 0x62, LOAD_LOC: 0x63, STORE_LOC: 0x64,
  ALLOC: 0x70, NEWLIST: 0x80, LGET: 0x81, LSET: 0x82, LEN: 0x83,
  SGET: 0x84, I2S: 0x87, CHR: 0x88, LNEW: 0x89, STREQ: 0x90, STRCAT: 0x91,
  // Milestone 5t — tomes (string-keyed dictionaries)
  TNEW: 0x8A, TSET: 0x8B, TGET: 0x8C, THAS: 0x8D, TKEYS: 0x8E, TVALS: 0x8F,
  // Milestone 6 — boxed f64 floats
  PUSH_F64: 0xA0, FADD: 0xA1, FSUB: 0xA2, FMUL: 0xA3, FDIV: 0xA4,
  FLT: 0xA5, FGT: 0xA6, FEQ: 0xA7, I2F: 0xA8, F2I: 0xA9,
  FNEG: 0xAA, FABS: 0xAB, FSQRT: 0xAC, SAY_F64: 0xAD, FMATH: 0xAE,
  FLE: 0xB9, FGE: 0xBA, F2S: 0xBB,
  // Milestone 7 — host-mediated file I/O + networking
  READFILE: 0xB0, WRITEFILE: 0xB1, HTTPGET: 0xB2,
  // Milestone 5q — float bit inspection (used by the self-hosted codegen)
  FBYTE: 0xB4,
  // Milestone 5u — string + numeric standard library
  UPPER: 0x92, LOWER: 0x93, TRIM: 0x94, SUBSTR: 0x95, FIND: 0x96,
  SPLIT: 0x97, JOIN: 0x98, REPLACE: 0x99, S2I: 0x9A,
  IABS: 0x9B, IMIN: 0x9C, IMAX: 0x9D, RANGE: 0x9E, SUM: 0x9F,
  FCEIL: 0xB5, FFLOOR: 0xB6, FROUND: 0xB7, RANDINT: 0xB8,
  // Milestone 5v — error handling + string→float
  TRY: 0xC0, ENDTRY: 0xC1, THROW: 0xC2, S2F: 0xC3,
  // Milestone 5x — closures (lambdas capturing by value)
  CLOSURE: 0xC5,
  HALT: 0xFF,


};

// Transcendental math op codes for the FMATH opcode.
const FMATH_OP = { sin: 0, cos: 1, tan: 2, exp: 3, log: 4, pow: 5 };

// Builtins available as function-call syntax. Each maps to a single opcode
// sequence emitted inline. Arity is checked at compile time.
// `ret` is the compile-time result type used by scope typing.
const BUILTINS = {
  length:  { arity: 1, ret: 'num', emit: (em) => em.emit(OP.LEN) },
  len:     { arity: 1, ret: 'num', emit: (em) => em.emit(OP.LEN) },
  concat:  { arity: 2, ret: 'str', emit: (em) => em.emit(OP.STRCAT) },
  ord:     { arity: 2, ret: 'int', emit: (em) => em.emit(OP.SGET) },
  chr:     { arity: 1, ret: 'str', emit: (em) => em.emit(OP.CHR) },
  str:     { arity: 1, ret: 'str', emit: (em) => em.emit(OP.I2S) },
  text:    { arity: 1, ret: 'str', emit: (em) => em.emit(OP.I2S) },
  mklist:  { arity: 1, ret: 'int', emit: (em) => em.emit(OP.LNEW) },
  // --- Milestone 5t: tomes ---
  // `keys(t)` yields a list of string handles; `values(t)` a list whose
  // element kind is decided at the call site from the tome's value kind.
  keys:    { arity: 1, ret: 'liststr', emit: (em) => em.emit(OP.TKEYS) },
  values:  { arity: 1, ret: 'int',     emit: (em) => em.emit(OP.TVALS) },
  has:     { arity: 2, ret: 'int',     emit: (em) => em.emit(OP.THAS)  },
  // --- Milestone 6: floats ---
  // Explicit int↔float conversion.
  i2f:     { arity: 1, ret: 'float', emit: (em) => em.emit(OP.I2F) },
  f2i:     { arity: 1, ret: 'int',   emit: (em) => em.emit(OP.F2I) },
  // Unary float math.
  fneg:    { arity: 1, ret: 'float', emit: (em) => em.emit(OP.FNEG) },
  fabs:    { arity: 1, ret: 'float', emit: (em) => em.emit(OP.FABS) },
  fsqrt:   { arity: 1, ret: 'float', emit: (em) => em.emit(OP.FSQRT) },
  // Transcendentals via host.
  fsin:    { arity: 1, ret: 'float', emit: (em) => { em.emit(OP.FMATH); em.emit(FMATH_OP.sin); } },
  fcos:    { arity: 1, ret: 'float', emit: (em) => { em.emit(OP.FMATH); em.emit(FMATH_OP.cos); } },
  ftan:    { arity: 1, ret: 'float', emit: (em) => { em.emit(OP.FMATH); em.emit(FMATH_OP.tan); } },
  fexp:    { arity: 1, ret: 'float', emit: (em) => { em.emit(OP.FMATH); em.emit(FMATH_OP.exp); } },
  flog:    { arity: 1, ret: 'float', emit: (em) => { em.emit(OP.FMATH); em.emit(FMATH_OP.log); } },
  fpow:    { arity: 2, ret: 'float', emit: (em) => { em.emit(OP.FMATH); em.emit(FMATH_OP.pow); } },
  // --- Milestone 7: file I/O + networking (host-mediated) ---
  read_file:  { arity: 1, ret: 'str', emit: (em) => em.emit(OP.READFILE)  },
  write_file: { arity: 2, ret: 'int', emit: (em) => em.emit(OP.WRITEFILE) },
  http_get:   { arity: 1, ret: 'str', emit: (em) => em.emit(OP.HTTPGET)   },
  // --- Milestone 5q: float bit inspection ---
  // fbyte(x, i) → the i-th little-endian IEEE-754 byte of the double x.
  // The self-hosted codegen uses it to emit PUSH_F64 operands.
  fbyte:      { arity: 2, ret: 'int', emit: (em) => em.emit(OP.FBYTE)     },
  // --- Milestone 5u: string + numeric standard library ---
  upper:    { arity: 1, ret: 'str',     emit: (em) => em.emit(OP.UPPER)   },
  lower:    { arity: 1, ret: 'str',     emit: (em) => em.emit(OP.LOWER)   },
  trim:     { arity: 1, ret: 'str',     emit: (em) => em.emit(OP.TRIM)    },
  substr:   { arity: 3, ret: 'str',     emit: (em) => em.emit(OP.SUBSTR)  },
  find:     { arity: 2, ret: 'int',     emit: (em) => em.emit(OP.FIND)    },
  contains: { arity: 2, ret: 'int',     emit: (em) => {
                em.emit(OP.FIND); em.emit(OP.PUSH_I32); em.emitI32(0); em.emit(OP.GE); } },
  split:    { arity: 2, ret: 'liststr', emit: (em) => em.emit(OP.SPLIT)   },
  join:     { arity: 2, ret: 'str',     emit: (em) => em.emit(OP.JOIN)    },
  replace:  { arity: 3, ret: 'str',     emit: (em) => em.emit(OP.REPLACE) },
  int:      { arity: 1, ret: 'int',     emit: (em) => em.emit(OP.S2I)     },
  abs:      { arity: 1, ret: 'int',     emit: (em) => em.emit(OP.IABS)    },
  min:      { arity: 2, ret: 'int',     emit: (em) => em.emit(OP.IMIN)    },
  max:      { arity: 2, ret: 'int',     emit: (em) => em.emit(OP.IMAX)    },
  range:    { arity: 1, ret: 'int',     emit: (em) => em.emit(OP.RANGE)   },
  sum:      { arity: 1, ret: 'int',     emit: (em) => em.emit(OP.SUM)     },
  random:   { arity: 1, ret: 'int',     emit: (em) => em.emit(OP.RANDINT) },
  fceil:    { arity: 1, ret: 'float',   emit: (em) => em.emit(OP.FCEIL)   },
  ffloor:   { arity: 1, ret: 'float',   emit: (em) => em.emit(OP.FFLOOR)  },
  fround:   { arity: 1, ret: 'float',   emit: (em) => em.emit(OP.FROUND)  },
  // --- Milestone 5v: string → float ---
  num:      { arity: 1, ret: 'float',   emit: (em) => em.emit(OP.S2F)     },

};


class Emitter {
  constructor() {
    this.bytes = [];
    this.stringPool = new Uint8Array(0x10000);
    this.poolNext = 0;
    this.strings = new Map();
    this.globals = new Map();               // name → global slot
    this.globalTypes = new Map();            // name → 'int' | 'str'
    this.functions = new Map();              // name → { arity, offset, patchSites: [] }
  }
  emit(b) { this.bytes.push(b & 0xff); }
  emitI32(v) { this.emit(v); this.emit(v >> 8); this.emit(v >> 16); this.emit(v >> 24); }
  emitF64(v) {
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, v, true);
    const b = new Uint8Array(buf);
    for (let i = 0; i < 8; i++) this.emit(b[i]);
  }
  emitU16(v) { this.emit(v); this.emit(v >> 8); }
  patchI32(pos, v) {
    this.bytes[pos] = v & 0xff; this.bytes[pos + 1] = (v >> 8) & 0xff;
    this.bytes[pos + 2] = (v >> 16) & 0xff; this.bytes[pos + 3] = (v >> 24) & 0xff;
  }
  // Jump offsets are signed 16-bit and CALL / CLOSURE targets unsigned
  // 16-bit in the seed VM: refuse anything that would wrap instead of
  // emitting a jump to the wrong address.
  patchI16(pos, v) {
    if (v < -0x8000 || v > 0x7fff) throw new SdevError(`program too large for the seed VM: jump of ${v} bytes exceeds the 16-bit range`, 0);
    this.bytes[pos] = v & 0xff; this.bytes[pos + 1] = (v >> 8) & 0xff;
  }
  patchU16(pos, v) {
    if (v < 0 || v > 0xffff) throw new SdevError(`program too large for the seed VM: code offset ${v} is beyond 64 KiB`, 0);
    this.bytes[pos] = v & 0xff; this.bytes[pos + 1] = (v >> 8) & 0xff;
  }
  emitTarget16(v) {
    if (v < 0 || v > 0xffff) throw new SdevError(`program too large for the seed VM: code offset ${v} is beyond 64 KiB`, 0);
    this.emitU16(v);
  }
  placeholder16() { this.emit(0); this.emit(0); return this.bytes.length - 2; }
  here() { return this.bytes.length; }
  globalSlot(name) {
    if (!this.globals.has(name)) {
      if (this.globals.size >= 256) throw new SdevError('too many globals (256 max)', 0);
      this.globals.set(name, this.globals.size);
    }
    return this.globals.get(name);
  }
  intern(str) {
    if (this.strings.has(str)) return this.strings.get(str);
    const utf8 = new TextEncoder().encode(str);
    const off = this.poolNext;
    if (off + 4 + utf8.length > this.stringPool.length) throw new SdevError('string pool overflow', 0);
    new DataView(this.stringPool.buffer).setUint32(off, utf8.length, true);
    this.stringPool.set(utf8, off + 4);
    this.poolNext += 4 + utf8.length;
    this.strings.set(str, off);
    return off;
  }
}

// Definite integers — mirrors the ik_* analysis in lang/compiler/codegen.sdev.
// Kind 'num' is an int the compiler can prove (a number literal, true /
// false / nothing, integer + - * / %, unary minus, len / length); every
// other 'int' may hold a text handle, so `"p" + id` formats `id` with I2S
// only when it is 'num'. A name stays 'num' only when every store to that
// name in the program is 'num'; a parameter is 'num' when every direct call
// passes a 'num' argument there and the function is never used as a value.
// Marks: a name, `f#k` (argument k was something else), `f#r` (used as a
// value, or never called), `f#c` (called), `f#ret` (some return was not
// 'num'). Learning passes repeat until one adds nothing: every mark is forced
// by marks already made, so the result is the least fixed point whatever the
// walk order, and the final emission only reads it.
class IntMarks {
  constructor() { this.gen = new Map(); this.learn = true; this.pass = 1; this.changed = false; }
  marked(key) { return this.gen.has(key); }
  note(key, counts) {
    if (!this.learn || this.gen.has(key)) return;
    this.gen.set(key, this.pass);
    if (counts) this.changed = true;
  }
  // The kind a store of `kind` gives `name`.
  storeKind(name, kind) {
    if (kind === 'num') return this.marked(name) ? 'int' : 'num';
    this.note(name, true);
    return kind;
  }
  // The kind of a call of `name` whose return kind is `kind`.
  retKind(name, kind) {
    return kind === 'int' && !this.marked(`${name}#ret`) ? 'num' : kind;
  }
  call(name, kinds) {
    this.note(`${name}#c`, false);
    kinds.forEach((k, i) => { if (i >= 30 || k !== 'num') this.note(`${name}#${i}`, true); });
  }
}

// Per-scope type tracking. Keyed by the locals Map identity; null → globals.
const _scopeTypes = new WeakMap();
function scopeTypes(locals, em) {
  if (!locals) return em.globalTypes;
  let m = _scopeTypes.get(locals);
  if (!m) { m = new Map(); _scopeTypes.set(locals, m); }
  return m;
}


// ---------------- Two-pass emitter ----------------
// Pass 1: separate function decls from main statements.
// Pass 2: emit a leading JMP to main, then function bodies (recording
//         their offsets), then main, then HALT. Patch all CALL sites and
//         the leading JMP with the recorded offsets.
//
// JMP carries a signed 16-bit offset, so it cannot skip more than 32 KiB of
// function bodies. When the bodies are larger, `compile` emits the program
// again with `em.farMain` set: the entry becomes `CALL <u16 main> 0`, which
// reaches any offset below 64 KiB (HALT ends the program whatever frames are
// open). Programs that fit keep the JMP, so their bytecode never changes.
// The self-hosted driver (lang/compiler/driver.sdev) makes the same choice.
//
// CALL's target is an unsigned 16-bit offset too. A function whose body
// starts at or beyond 64 KiB is "far": calls to it become
// `PUSH_I32 <target>; CALLV <n>`, the same indirect call `ref` uses, and a
// main beyond 64 KiB is entered that way as well. Turning calls far makes
// the code longer, which can push more functions past 64 KiB, so `compile`
// repeats until the far set stops growing. Programs below 64 KiB never take
// this path, so their bytecode never changes.

const JMP_REACH = 0x7fff;
const CALL_REACH = 0xffff;
class FarMain extends Error {}
class FarMainWide extends Error {}
class FarFns extends Error {
  constructor(names) { super('far functions'); this.names = names; }
}

function emit(stmts, em) {
  const funcs = stmts.filter(s => s.k === 'func');
  const main = stmts.filter(s => s.k !== 'func');

  // Register functions (name → arity) up front so recursive calls resolve.
  for (const f of funcs) {
    if (em.functions.has(f.name)) throw new SdevError(`duplicate function ${f.name}`, f.line);
    em.functions.set(f.name, { arity: f.params.length, offset: -1, patchSites: [], refSites: [], retType: 'int' });
  }

  // Infer return, parameter and main-variable kinds by fixed-point iteration
  // BEFORE emitting bodies, so that `say fn()` and `str + fn()` pick SAY_STR /
  // STRCAT correctly even when the callee is defined later or is (mutually)
  // recursive, and floats keep their kind through calls and globals.
  inferKinds(funcs, main, em);

  // Leading JMP to main (patched later) — or CALL when main is out of reach,
  // or PUSH_I32 + CALLV when main starts beyond 64 KiB.
  let jmpToMainPos;
  if (em.farMain === 'wide') {
    em.emit(OP.PUSH_I32);
    jmpToMainPos = em.here();
    em.emitI32(0);
    em.emit(OP.CALLV); em.emit(0);
  } else {
    em.emit(em.farMain ? OP.CALL : OP.JMP);
    jmpToMainPos = em.placeholder16();
    if (em.farMain) em.emit(0);   // CALL's n_args
  }
  const afterJmpToMain = em.here();

  // Emit each function body
  for (const f of funcs) {
    const info = em.functions.get(f.name);
    info.offset = em.here();
    em.curFn = f.name;
    // Local slot table: params first, then locals in declaration order.
    const locals = new Map();
    f.params.forEach((p, i) => locals.set(p, i));
    // Scan for `set` and function params to determine extra locals.
    collectSets(f.body, locals);
    // A parameter every direct call gives a proven int starts as one.
    if (!em.ik.marked(`${f.name}#r`)) {
      f.params.forEach((p, i) => {
        if (!em.ik.marked(`${f.name}#${i}`) && !em.ik.marked(p)) scopeTypes(locals, em).set(p, 'num');
      });
    }
    const extra = locals.size - f.params.length;
    if (extra > 0) { em.emit(OP.ENTER); em.emit(extra); }
    f.params.forEach((p, i) => { if (info.paramKinds[i] !== 'int') scopeTypes(locals, em).set(p, info.paramKinds[i]); });
    for (const s of f.body) emitStmt(s, em, locals);
    // Fallthrough guard: implicit `return 0`.
    em.emit(OP.PUSH_I32); em.emitI32(0); em.emit(OP.RET);
  }

  // Every function that starts beyond 64 KiB must be called indirectly.
  const newlyFar = [];
  for (const [name, info] of em.functions) {
    if (info.offset > CALL_REACH && !em.farFns.has(name)) newlyFar.push(name);
  }
  if (newlyFar.length && !em.ik.learn) throw new FarFns(newlyFar);

  // Patch the leading JMP to point at main (a learning pass only needs kinds)
  if (em.ik.learn) { /* placement is settled by the final emission */ }
  else if (em.farMain === 'wide') em.patchI32(jmpToMainPos, em.here());
  else if (em.farMain) {
    if (em.here() > CALL_REACH) throw new FarMainWide();
    em.patchU16(jmpToMainPos, em.here());
  } else if (em.here() - afterJmpToMain > JMP_REACH) throw new FarMain();
  else em.patchI16(jmpToMainPos, em.here() - afterJmpToMain);

  // Emit main
  em.curFn = null;
  for (const s of main) emitStmt(s, em, null); // null → globals
  em.emit(OP.HALT);

  // Patch all CALL sites now that function offsets are known.
  if (!em.ik.learn) for (const info of em.functions.values()) {
    for (const site of info.patchSites) em.patchU16(site, info.offset);
    for (const site of info.refSites)   em.patchI32(site, info.offset);
  }
  if (em.bytes.length > MAX_CODE && !em.ik.learn) {
    throw new SdevError(`program too large for the seed VM: ${em.bytes.length} bytes of bytecode (max ${MAX_CODE})`, 0);
  }
}

// Code area of the seed VM: CODE_BASE 0x1C000 .. HEAP_BASE 0x100000.
const MAX_CODE = 0x100000 - 0x1C000;

const collectSets = (body, locals) =>
  collectSetNames(body, locals, (s) => [feList(s.d), feIdx(s.d), s.name]);

const feList = (d) => `_fe_l${d}`;
const feIdx  = (d) => `_fe_i${d}`;

function methodRetType(classes, functions, key) {
  return resolveMethodReturnType(classes, (fn) => functions.get(fn)?.retType, key);
}

// The kind of a variable here. Inside a function, a main-program variable
// has the kind it was retyped to earlier, else the kind all its main-program
// assignments agree on (lang/compiler/codegen.sdev reads sym_types, then
// glob_kinds, the same way).
function nameKind(name, em, locals) {
  const t = scopeTypes(locals, em).get(name);
  if (t) return t;
  if (locals && !locals.has(name)) {
    return em.globalTypes.get(name) || (em.globalKinds && em.globalKinds.get(name)) || 'int';
  }
  return 'int';
}

function emitLoadName(name, em, locals) {
  if (locals && locals.has(name)) { em.emit(OP.LOAD_LOC); em.emit(locals.get(name)); }
  else { em.emit(OP.LOAD); em.emit(em.globalSlot(name)); }
}
function emitStoreName(name, em, locals, kind) {
  scopeTypes(locals, em).set(name, em.ik.storeKind(name, kind));
  if (locals && locals.has(name)) { em.emit(OP.STORE_LOC); em.emit(locals.get(name)); }
  else { em.emit(OP.STORE); em.emit(em.globalSlot(name)); }
}


function emitExpr(e, em, locals) {
  switch (e.k) {
    case 'num': {
      // Literals past the i32 range keep all 64 bits (wrapping like the VM's
      // arithmetic): PUSH_I64 with eight little-endian bytes.
      const w = BigInt.asIntN(64, e.big ?? BigInt(e.v));
      if (w >= -0x80000000n && w <= 0x7FFFFFFFn) { em.emit(OP.PUSH_I32); em.emitI32(Number(w)); return 'num'; }
      em.emit(OP.PUSH_I64);
      for (let i = 0n; i < 64n; i += 8n) em.emit(Number((w >> i) & 0xFFn));
      return 'num';
    }
    case 'fnum':  em.emit(OP.PUSH_F64); em.emitF64(e.v); return 'float';
    case 'str':   em.emit(OP.PUSH_STR); { const off = em.intern(e.v); em.emit(off & 0xff); em.emit((off >> 8) & 0xff); } return 'str';
    case 'ident': {
      const t = nameKind(e.name, em, locals);
      if (locals && locals.has(e.name)) { em.emit(OP.LOAD_LOC); em.emit(locals.get(e.name)); return t; }
      em.emit(OP.LOAD); em.emit(em.globalSlot(e.name)); return t;
    }
    case 'un':
      if (e.op === '-') {
        if (dryKind(e.x, em, locals) === 'float') { emitExpr(e.x, em, locals); em.emit(OP.FNEG); return 'float'; }
        em.emit(OP.PUSH_I32); em.emitI32(0); emitExpr(e.x, em, locals); em.emit(OP.SUB); return 'num';
      }
      if (e.op === 'not') { emitExpr(e.x, em, locals); em.emit(OP.NOT); return 'int'; }
      break;
    case 'bin': {
      // Short-circuit and/or: both paths leave exactly one 0/1 value (mirrors lang/compiler/codegen.sdev).
      if (e.op === 'and') { emitExpr(e.l, em, locals); em.emit(OP.JZ); const fx = em.placeholder16(); const b1 = em.here(); emitExpr(e.r, em, locals); em.emit(OP.NOT); em.emit(OP.NOT); em.emit(OP.JMP); const fe = em.placeholder16(); const b2 = em.here(); em.patchI16(fx, em.here() - b1); em.emit(OP.PUSH_I32); em.emitI32(0); em.patchI16(fe, em.here() - b2); return 'int'; }
      if (e.op === 'or')  { emitExpr(e.l, em, locals); em.emit(OP.JZ); const fx = em.placeholder16(); const b1 = em.here(); em.emit(OP.PUSH_I32); em.emitI32(1); em.emit(OP.JMP); const fe = em.placeholder16(); const b2 = em.here(); em.patchI16(fx, em.here() - b1); emitExpr(e.r, em, locals); em.emit(OP.NOT); em.emit(OP.NOT); em.patchI16(fe, em.here() - b2); return 'int'; }
      // `xs + [a, b]` / `[a] + xs` joins lists via list_concat_two
      // (lang/stdlib/v2/list.sdev); mirrors lang/compiler/codegen.sdev.
      if (e.op === '+' && (e.l.k === 'list' || e.r.k === 'list')) {
        if (!em.functions.has('list_concat_two')) throw new SdevError('joining lists with + needs use "lang/stdlib/v2/list.sdev"', e.line ?? 0);
        emitExpr({ k: 'call', name: 'list_concat_two', args: [e.l, e.r] }, em, locals);
        return 'int';
      }
      let lk = emitExpr(e.l, em, locals);
      // float + text: the float (on top of the stack now) becomes its text.
      if (e.op === '+' && lk === 'float' && dryKind(e.r, em, locals) === 'str') { em.emit(OP.F2S); lk = 'str'; }
      let rk = emitExpr(e.r, em, locals);
      if (e.op === '+' && lk === 'str' && rk === 'float') { em.emit(OP.F2S); rk = 'str'; }
      // Promote `+` to STRCAT when either operand is a string. A proven int
      // joins as its decimal digits; the left one sits under the text, so
      // the text waits in the hidden global `#cat` while I2S converts it.
      if (e.op === '+' && (lk === 'str' || rk === 'str')) {
        if (rk === 'num') em.emit(OP.I2S);
        if (lk === 'num') {
          const slot = em.globalSlot('#cat');
          em.emit(OP.STORE); em.emit(slot);
          em.emit(OP.I2S);
          em.emit(OP.LOAD); em.emit(slot);
        }
        em.emit(OP.STRCAT);
        return 'str';
      }
      if ((e.op === 'is' || e.op === 'isnot') && (lk === 'str' || rk === 'str')) {
        em.emit(OP.STREQ);
        if (e.op === 'isnot') em.emit(OP.NOT);
        return 'int';
      }
      // Float arithmetic when BOTH sides are floats. Mixed int/float requires
      // an explicit i2f() — keeps codegen deterministic given emission order.
      if (lk === 'float' && rk === 'float') {
        switch (e.op) {
          case '+': em.emit(OP.FADD); return 'float';
          case '-': em.emit(OP.FSUB); return 'float';
          case '*': em.emit(OP.FMUL); return 'float';
          case '/': em.emit(OP.FDIV); return 'float';
          case '<':  em.emit(OP.FLT); return 'int';
          case '>':  em.emit(OP.FGT); return 'int';
          case '<=': em.emit(OP.FLE); return 'int';
          case '>=': em.emit(OP.FGE); return 'int';
          case 'is': em.emit(OP.FEQ); return 'int';
          case 'isnot': em.emit(OP.FEQ); em.emit(OP.NOT); return 'int';
        }
      }
      switch (e.op) {
        case '+': em.emit(OP.ADD); return 'num';
        case '-': em.emit(OP.SUB); return 'num';
        case '*': em.emit(OP.MUL); return 'num';
        case '/': em.emit(OP.DIV); return 'num';
        case '%': em.emit(OP.MOD); return 'num';
        case 'is':    em.emit(OP.EQ); return 'int';
        case 'isnot': em.emit(OP.NE); return 'int';
        case '<':  em.emit(OP.LT); return 'int';
        case '>':  em.emit(OP.GT); return 'int';
        case '<=': em.emit(OP.LE); return 'int';
        case '>=': em.emit(OP.GE); return 'int';
      }
      break;
    }
    case 'list': {
      if (e.items.length > 0xffff) throw new SdevError('list literal too large', 0);
      let allFloat = e.items.length > 0;
      for (const it of e.items) if (emitExpr(it, em, locals) !== 'float') allFloat = false;
      em.emit(OP.NEWLIST); em.emitU16(e.items.length);
      return allFloat ? 'listfloat' : 'int';
    }
    case 'tome': {
      if (e.pairs.length > 0xffff) throw new SdevError('tome literal too large', 0);
      em.emit(OP.TNEW); em.emitU16(e.pairs.length);
      let vk = 'int';
      for (const pr of e.pairs) {
        emitExpr(pr.key, em, locals);
        const k = emitExpr(pr.val, em, locals);
        if (k === 'str') vk = 'str';
        em.emit(OP.TSET);
      }
      return vk === 'str' ? 'tomestr' : 'tome';
    }
    case 'index': {
      const tk = emitExpr(e.target, em, locals);
      emitExpr(e.idx,    em, locals);
      if (tk === 'tome' || tk === 'tomestr') {
        em.emit(OP.TGET);
        return tk === 'tomestr' ? 'str' : 'int';
      }
      em.emit(OP.LGET);
      return tk === 'liststr' ? 'str' : tk === 'listfloat' ? 'float' : 'int';
    }
    // Milestone 5x: closure — captures are loaded in the *enclosing* scope,
    // the body is emitted inline behind a JMP, then CLOSURE boxes the pair.
    case 'lambda': {
      for (const c of e.caps) emitLoadName(c, em, locals);
      em.emit(OP.JMP); const overPos = em.placeholder16(); const afterOver = em.here();
      const bodyOff = em.here();
      const lLocals = new Map();
      for (const n of e.params) if (!lLocals.has(n)) lLocals.set(n, lLocals.size);
      for (const n of e.caps)   if (!lLocals.has(n)) lLocals.set(n, lLocals.size);
      const fixed = lLocals.size;
      collectSets(e.body, lLocals);
      const extra = lLocals.size - fixed;
      if (extra > 0) { em.emit(OP.ENTER); em.emit(extra); }
      for (const s of e.body) emitStmt(s, em, lLocals);
      em.emit(OP.PUSH_I32); em.emitI32(0); em.emit(OP.RET);
      em.patchI16(overPos, em.here() - afterOver);
      em.emit(OP.CLOSURE); em.emitTarget16(bodyOff); em.emit(e.caps.length);
      return 'int';
    }
    // Milestone 5y: `new NAME` — an object is a tome whose entries are the
    // class's methods, each stored as a function value.
    case 'new': {
      const ms = em.classes ? em.classes.get(e.cls) : null;
      if (!ms) throw new SdevError(`unknown kind ${e.cls}`, e.line);
      em.emit(OP.TNEW); em.emitU16(ms.length);
      for (const mm of ms) {
        em.emit(OP.PUSH_STR);
        const off = em.intern(mm.key);
        em.emit(off & 0xff); em.emit((off >> 8) & 0xff);
        const info = em.functions.get(mm.fn);
        if (!info) throw new SdevError(`kind ${e.cls}: missing method ${mm.key}`, e.line);
        em.ik.note(`${mm.fn}#r`, true);
        em.emit(OP.PUSH_I32);
        const site = em.here();
        em.emitI32(0);
        info.refSites.push(site);
        em.emit(OP.TSET);
      }
      return 'tome';
    }
    case 'field': {
      emitExpr(e.target, em, locals);
      em.emit(OP.PUSH_STR);
      const off = em.intern(e.name);
      em.emit(off & 0xff); em.emit((off >> 8) & 0xff);
      em.emit(OP.TGET);
      return 'int';
    }
    // `obj.method(a, b)` — the receiver is passed as the first argument and
    // the target is read out of the object's tome, then called indirectly.
    case 'mcall': {
      emitLoadName(e.recv, em, locals);
      for (const a of e.args) emitExpr(a, em, locals);
      emitLoadName(e.recv, em, locals);
      em.emit(OP.PUSH_STR);
      const off = em.intern(e.m);
      em.emit(off & 0xff); em.emit((off >> 8) & 0xff);
      em.emit(OP.TGET);
      em.emit(OP.CALLV);
      em.emit(e.args.length + 1);
      return methodRetType(em.classes, em.functions, e.m);
    }
    // Milestone 5w: function value — PUSH_I32 with the callee's code offset.
    case 'ref': {
      em.ik.note(`${e.name}#r`, true);
      const info = em.functions.get(e.name);
      if (!info) throw new SdevError(`unknown function ${e.name}`, 0);
      em.emit(OP.PUSH_I32);
      const site = em.here();
      em.emitI32(0);
      info.refSites.push(site);
      return 'int';
    }
    case 'callv': {
      for (const a of e.args) emitExpr(a, em, locals);
      emitExpr(e.target, em, locals);
      em.emit(OP.CALLV);
      em.emit(e.args.length);
      return 'int';
    }
    case 'call': {
      const bi = BUILTINS[e.name];
      if (bi) {
        if (e.args.length !== bi.arity) throw new SdevError(`${e.name}: expected ${bi.arity} args, got ${e.args.length}`, e.line ?? 0);
        let argKind = 'int';
        for (const a of e.args) argKind = emitExpr(a, em, locals);
        // Strings already carry their text; do not format their numeric address.
        if ((e.name === 'str' || e.name === 'text') && argKind === 'float') em.emit(OP.F2S);
        else if (!((e.name === 'str' || e.name === 'text') && argKind === 'str')) bi.emit(em);
        // `values(t)` mirrors the tome's value kind onto the produced list.
        if (e.name === 'values') return argKind === 'tomestr' ? 'liststr' : 'int';
        return bi.ret;
      }
      const info = em.functions.get(e.name);
      if (!info) throw new SdevError(`unknown function ${e.name}`, e.line ?? 0);
      if (e.args.length !== info.arity) throw new SdevError(`${e.name}: expected ${info.arity} args, got ${e.args.length}`, e.line ?? 0);
      em.ik.call(e.name, e.args.map(a => emitExpr(a, em, locals)));
      if (em.farFns.has(e.name)) {
        // Beyond CALL's 16-bit reach: push the target and call indirectly.
        em.emit(OP.PUSH_I32);
        info.refSites.push(em.here());
        em.emitI32(0);
        em.emit(OP.CALLV);
        em.emit(e.args.length);
        return em.ik.retKind(e.name, info.retType || 'int');
      }
      em.emit(OP.CALL);
      const site = em.here();
      em.emitU16(0);            // target placeholder — patched at end
      em.emit(e.args.length);
      info.patchSites.push(site);
      return em.ik.retKind(e.name, info.retType || 'int');
    }
  }
  throw new SdevError(`bootstrap: cannot compile ${e.k}`, 0);
}

// ---- Kind inference (pre-emit pass) ---------------------------------------
// Mirrors emitExpr's type rules without emitting code, and the self-hosted
// compiler's first pass (lang/compiler/codegen.sdev): a function returns
// 'str' when any return is text, else 'float' when any is a float; parameter
// i is text (or a float) when every call in a round passed text (or floats)
// there — a plain kind adds nothing when a function calls itself or hands on
// its own parameter, and calls inside closures are not counted; a main-program
// variable whose assignments all agree on one kind (text, float, tome, text
// or float list) is read as that kind inside functions. Runs to a fixed point so (mutually) recursive functions
// converge.

function inferKinds(funcs, main, em) {
  const fns = em.functions;
  for (const f of funcs) fns.get(f.name).paramKinds = f.params.map(() => 'int');
  em.globalKinds = new Map();
  const ctx = { fns, globals: em.globalKinds, changed: false, inMain: true, locals: null };
  for (let iter = 0; iter < 40; iter++) {
    ctx.changed = false;
    ctx.inMain = true;
    ctx.locals = null;
    ctx.params = null;
    ctx.fnName = null;
    ctx.globalSeen = new Map();
    for (const f of funcs) fns.get(f.name).seen = f.params.map(() => 0);
    inferBody(main, new Map(), ctx);
    ctx.inMain = false;
    for (const f of funcs) {
      const info = fns.get(f.name);
      const localTypes = new Map();
      f.params.forEach((p, i) => localTypes.set(p, info.paramKinds[i]));
      const names = new Map();
      f.params.forEach((p, i) => names.set(p, i));
      collectSets(f.body, names);
      ctx.locals = names;
      ctx.params = new Set(f.params);
      ctx.fnName = f.name;
      const t = inferBody(f.body, localTypes, ctx);
      if (t !== info.retType) { info.retType = t; ctx.changed = true; }
    }
    // Each parameter's kind from this round's calls (seen: 1 other, 2 text, 4 float).
    for (const f of funcs) {
      const info = fns.get(f.name);
      info.seen.forEach((m, i) => {
        if (i >= 16) return;
        const k = m === 2 ? 'str' : m === 4 ? 'float' : 'int';
        if (k !== info.paramKinds[i]) { info.paramKinds[i] = k; ctx.changed = true; }
      });
    }
    // ...and each main-program variable's kind from its assignments: one
    // kind every time (text, float, tome, text list, float list) or plain.
    for (const [name, m] of ctx.globalSeen) {
      let k = 'int';
      for (const c of [1, 2, 3, 4, 5, 8]) if (m === (1 << c)) k = KIND_NAME[c];
      if (k !== (ctx.globals.get(name) || 'int')) { ctx.changed = true; }
      if (k === 'int') ctx.globals.delete(name); else ctx.globals.set(name, k);
    }
    if (!ctx.changed && iter >= 1) break;
  }
}
const mergeRet = (a, b) => (a === 'str' || b === 'str') ? 'str' : (a === 'float' || b === 'float') ? 'float' : 'int';
// Self-hosted kind numbers, for main-program variables' `seen` masks.
// (6 is a proven int and 7 a joined list there; both are stored as plain.)
const KIND_CODE = { int: 0, str: 1, float: 2, tome: 3, tomestr: 4, liststr: 5, listfloat: 8 };
const KIND_NAME = { 1: 'str', 2: 'float', 3: 'tome', 4: 'tomestr', 5: 'liststr', 8: 'listfloat' };
function inferStore(name, kind, localTypes, ctx) {
  localTypes.set(name, kind);
  if (ctx.inMain) {
    const code = KIND_CODE[kind] ?? 0;
    ctx.globalSeen.set(name, (ctx.globalSeen.get(name) || 0) | (1 << code));
  }
}
function inferBody(body, localTypes, ctx) {
  let ret = 'int';
  for (const s of body) {
    if (s.k === 'set') inferStore(s.name, inferExpr(s.expr, localTypes, ctx), localTypes, ctx);
    else if (s.k === 'return') {
      if (s.expr) ret = mergeRet(ret, inferExpr(s.expr, localTypes, ctx));
    }
    else if (s.k === 'if') {
      inferExpr(s.cond, localTypes, ctx);
      ret = mergeRet(ret, inferBody(s.then_, localTypes, ctx));
      if (s.else_) ret = mergeRet(ret, inferBody(s.else_, localTypes, ctx));
    }
    else if (s.k === 'while') {
      inferExpr(s.cond, localTypes, ctx);
      ret = mergeRet(ret, inferBody(s.body, localTypes, ctx));
    }
    else if (s.k === 'attempt') {
      ret = mergeRet(ret, inferBody(s.body, localTypes, ctx));
      if (s.errName) inferStore(s.errName, 'str', localTypes, ctx);
      ret = mergeRet(ret, inferBody(s.rescue_, localTypes, ctx));
    }
    else if (s.k === 'foreach') {
      const ik = inferExpr(s.iter, localTypes, ctx);
      inferStore(feList(s.d), ik, localTypes, ctx);
      inferStore(feIdx(s.d), 'int', localTypes, ctx);
      inferStore(s.name, ik === 'liststr' ? 'str' : ik === 'listfloat' ? 'float' : 'int', localTypes, ctx);
      ret = mergeRet(ret, inferBody(s.body, localTypes, ctx));
    }
    else {
      if (s.idx) inferExpr(s.idx, localTypes, ctx);
      if (s.expr) inferExpr(s.expr, localTypes, ctx);
    }
  }
  return ret;
}
function inferExpr(e, localTypes, ctx) {
  const fnTypes = ctx.fns;
  switch (e.k) {
    case 'num':   return 'int';
    case 'fnum':  return 'float';
    case 'str':   return 'str';
    case 'ident': {
      const t = localTypes.get(e.name);
      if (t) return t;
      if (!ctx.inMain && ctx.locals && !ctx.locals.has(e.name)) return ctx.globals.get(e.name) || 'int';
      return 'int';
    }
    case 'un': {
      const k = inferExpr(e.x, localTypes, ctx);
      return (e.op === '-' && k === 'float') ? 'float' : 'int';
    }
    case 'bin': {
      const l = inferExpr(e.l, localTypes, ctx);
      const r = inferExpr(e.r, localTypes, ctx);
      if (e.op === '+' && (l === 'str' || r === 'str')) return 'str';
      if (['+', '-', '*', '/'].includes(e.op) && l === 'float' && r === 'float') return 'float';
      return 'int';
    }
    case 'list': {
      let allFloat = e.items.length > 0;
      for (const it of e.items) if (inferExpr(it, localTypes, ctx) !== 'float') allFloat = false;
      return allFloat ? 'listfloat' : 'int';
    }
    case 'new':   return 'tome';
    case 'field': inferExpr(e.target, localTypes, ctx); return 'int';
    case 'mcall':
      for (const a of e.args) inferExpr(a, localTypes, ctx);
      return methodRetType(fnTypes._classes, fnTypes, e.m);
    case 'callv':
      for (const a of e.args) inferExpr(a, localTypes, ctx);
      inferExpr(e.target, localTypes, ctx);
      return 'int';
    case 'tome': {
      let k = 'tome';
      for (const pr of e.pairs) {
        inferExpr(pr.key, localTypes, ctx);
        if (inferExpr(pr.val, localTypes, ctx) === 'str') k = 'tomestr';
      }
      return k;
    }
    case 'index': {
      const tk = inferExpr(e.target, localTypes, ctx);
      inferExpr(e.idx, localTypes, ctx);
      return (tk === 'tomestr' || tk === 'liststr') ? 'str' : tk === 'listfloat' ? 'float' : 'int';
    }
    case 'call': {
      const kinds = e.args.map((a) => inferExpr(a, localTypes, ctx));
      const bi = BUILTINS[e.name];
      if (bi) {
        if (e.name === 'values') return kinds[0] === 'tomestr' ? 'liststr' : 'int';
        return bi.ret;
      }
      const info = fnTypes.get(e.name);
      if (!info) return 'int';
      kinds.forEach((k, i) => {
        if (i >= 16 || !info.seen) return;
        const a = e.args[i];
        if (k === 'int' && a.k === 'ident' && ctx.params && ctx.params.has(a.name)) return;
        if (k === 'int' && ctx.fnName === e.name) return;
        info.seen[i] |= k === 'str' ? 2 : k === 'float' ? 4 : 1;
      });
      return info.retType || 'int';
    }
  }
  return 'int';
}

// The kind an expression would have, found by emitting it and taking the
// code back out (the self-hosted compiler parses it with emission off).
function dryKind(e, em, locals) {
  const n = em.bytes.length;
  const sites = [...em.functions.values()].map((i) => [i, i.patchSites.length, i.refSites.length]);
  const k = emitExpr(e, em, locals);
  em.bytes.length = n;
  for (const [i, a, b] of sites) { i.patchSites.length = a; i.refSites.length = b; }
  return k;
}

function emitStmt(s, em, locals) {
  switch (s.k) {
    case 'say': {
      const kind = emitExpr(s.expr, em, locals);
      em.emit(kind === 'str' ? OP.SAY_STR : kind === 'float' ? OP.SAY_F64 : OP.SAY_I32);
      return;
    }
    case 'set': {
      const kind = emitExpr(s.expr, em, locals);
      scopeTypes(locals, em).set(s.name, em.ik.storeKind(s.name, kind));
      if (locals && locals.has(s.name)) { em.emit(OP.STORE_LOC); em.emit(locals.get(s.name)); }
      else { em.emit(OP.STORE); em.emit(em.globalSlot(s.name)); }
      return;
    }
    case 'setIndex': {
      // push arr, idx, val, then LSET (tomes: TSET, which leaves the tome).
      const tk = nameKind(s.name, em, locals);
      if (locals && locals.has(s.name)) { em.emit(OP.LOAD_LOC); em.emit(locals.get(s.name)); }
      else { em.emit(OP.LOAD); em.emit(em.globalSlot(s.name)); }
      emitExpr(s.idx, em, locals);
      const vk = emitExpr(s.expr, em, locals);
      if (tk === 'tome' || tk === 'tomestr') {
        em.emit(OP.TSET);
        em.emit(OP.POP);
        // A string value promotes the variable's tome kind for later reads.
        // A main-program tome retyped inside a function stays retyped for
        // the code emitted after it, as in the self-hosted compiler.
        if (vk === 'str' && tk === 'tome') {
          const k = em.ik.storeKind(s.name, 'tomestr');
          if (locals && !locals.has(s.name)) em.globalTypes.set(s.name, k);
          else scopeTypes(locals, em).set(s.name, k);
        }
      } else {
        em.emit(OP.LSET);
      }
      return;
    }
    // Milestone 5y: `set obj.field to v`.
    case 'setField': {
      emitLoadName(s.name, em, locals);
      em.emit(OP.PUSH_STR);
      const off = em.intern(s.field);
      em.emit(off & 0xff); em.emit((off >> 8) & 0xff);
      emitExpr(s.expr, em, locals);
      em.emit(OP.TSET);
      em.emit(OP.POP);
      return;
    }
    case 'if': {
      emitExpr(s.cond, em, locals);
      em.emit(OP.JZ); const jzPos = em.placeholder16(); const afterJZ = em.here();
      s.then_.forEach(x => emitStmt(x, em, locals));
      if (s.else_) {
        em.emit(OP.JMP); const jmpPos = em.placeholder16(); const afterJmp = em.here();
        em.patchI16(jzPos, em.here() - afterJZ);
        s.else_.forEach(x => emitStmt(x, em, locals));
        em.patchI16(jmpPos, em.here() - afterJmp);
      } else {
        em.patchI16(jzPos, em.here() - afterJZ);
      }
      return;
    }
    case 'while': {
      const top = em.here();
      emitExpr(s.cond, em, locals);
      em.emit(OP.JZ); const jzPos = em.placeholder16(); const afterJZ = em.here();
      const ctx = { breaks: [], conts: [] };
      (em.loops ||= []).push(ctx);
      s.body.forEach(x => emitStmt(x, em, locals));
      em.loops.pop();
      for (const c of ctx.conts) em.patchI16(c.pos, top - c.after);
      em.emit(OP.JMP); const jmpPos = em.placeholder16(); const afterJmp = em.here();
      em.patchI16(jmpPos, top - afterJmp);
      em.patchI16(jzPos, em.here() - afterJZ);
      for (const b of ctx.breaks) em.patchI16(b.pos, em.here() - b.after);
      return;
    }
    // Milestone 5s: `for each x in xs` → hidden index loop.
    case 'foreach': {
      const ln = feList(s.d), iv = feIdx(s.d);
      const kind = emitExpr(s.iter, em, locals);
      emitStoreName(ln, em, locals, kind);
      em.emit(OP.PUSH_I32); em.emitI32(0);
      emitStoreName(iv, em, locals, 'int');
      const top = em.here();
      emitLoadName(iv, em, locals);
      emitLoadName(ln, em, locals);
      em.emit(OP.LEN);
      em.emit(OP.LT);
      em.emit(OP.JZ); const jzPos = em.placeholder16(); const afterJZ = em.here();
      emitLoadName(ln, em, locals);
      emitLoadName(iv, em, locals);
      em.emit(OP.LGET);
      emitStoreName(s.name, em, locals, kind === 'liststr' ? 'str' : kind === 'listfloat' ? 'float' : 'int');
      const ctx = { breaks: [], conts: [] };
      (em.loops ||= []).push(ctx);
      s.body.forEach(x => emitStmt(x, em, locals));
      em.loops.pop();
      const cont = em.here();
      for (const c of ctx.conts) em.patchI16(c.pos, cont - c.after);
      emitLoadName(iv, em, locals);
      em.emit(OP.PUSH_I32); em.emitI32(1);
      em.emit(OP.ADD);
      emitStoreName(iv, em, locals, 'int');
      em.emit(OP.JMP); const jmpPos = em.placeholder16(); const afterJmp = em.here();
      em.patchI16(jmpPos, top - afterJmp);
      em.patchI16(jzPos, em.here() - afterJZ);
      for (const b of ctx.breaks) em.patchI16(b.pos, em.here() - b.after);
      return;
    }
    // Milestone 5v: attempt / rescue / throw.
    case 'attempt': {
      em.emit(OP.TRY); const tryPos = em.placeholder16(); const afterTry = em.here();
      s.body.forEach(x => emitStmt(x, em, locals));
      em.emit(OP.ENDTRY);
      em.emit(OP.JMP); const overPos = em.placeholder16(); const afterOver = em.here();
      em.patchI16(tryPos, em.here() - afterTry);
      // Handler entry: the thrown message sits on top of the operand stack.
      if (s.errName) emitStoreName(s.errName, em, locals, 'str');
      else em.emit(OP.POP);
      s.rescue_.forEach(x => emitStmt(x, em, locals));
      em.patchI16(overPos, em.here() - afterOver);
      return;
    }
    case 'throw': {
      emitExpr(s.expr, em, locals);
      em.emit(OP.THROW);
      return;
    }
    case 'break':

    case 'continue': {
      const ctx = (em.loops || [])[(em.loops || []).length - 1];
      if (!ctx) throw new SdevError(`${s.k} outside of a loop`, s.line);
      em.emit(OP.JMP); const pos = em.placeholder16(); const after = em.here();
      (s.k === 'break' ? ctx.breaks : ctx.conts).push({ pos, after });
      return;
    }

    case 'return': {
      let kind = 'num';
      if (s.expr) kind = emitExpr(s.expr, em, locals);
      else { em.emit(OP.PUSH_I32); em.emitI32(0); }
      // A function returns a proven int only when every return does.
      if (kind !== 'num' && em.curFn) em.ik.note(`${em.curFn}#ret`, true);
      em.emit(OP.RET);
      return;
    }
    case 'exprStmt': {
      // Discard result.
      emitExpr(s.expr, em, locals);
      em.emit(OP.POP);
      return;
    }
  }
}

export function compile(source, opts = {}) {
  const src = prelinkV2(source, opts.readModule ?? defaultReadModule);
  const tokens = tokenize(src);
  const classes = desugarKinds(tokens);
  const ast = parseProgram(tokens);
  const ik = new IntMarks();
  const run = (farMain, farFns) => {
    const em = new Emitter();
    em.farMain = farMain;
    em.farFns = farFns;
    em.classes = classes;
    em.functions._classes = classes;   // read by the inference pass
    em.ik = ik;
    emit(ast, em);
    return em;
  };
  // Learn the definite-int marks: repeat silent emissions until one adds none.
  for (ik.pass = 1; ; ik.pass++) {
    ik.changed = false;
    const dry = run(false, new Set());
    for (const name of dry.functions.keys()) {
      if (!ik.gen.has(`${name}#c`)) ik.note(`${name}#r`, true);
    }
    if (!ik.changed) break;
  }
  ik.learn = false;
  let em = null;
  let farMain = false;
  const farFns = new Set();
  while (!em) {
    try {
      em = run(farMain, farFns);
    } catch (e) {
      if (e instanceof FarMain) farMain = true;
      else if (e instanceof FarMainWide) farMain = 'wide';
      else if (e instanceof FarFns) for (const n of e.names) farFns.add(n);
      else throw e;
    }
  }
  return {
    bytecode: new Uint8Array(em.bytes),
    stringPool: em.stringPool.slice(0, em.poolNext),
  };
}
