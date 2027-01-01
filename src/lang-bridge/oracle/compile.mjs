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
import { MIXED_ITEMS_SRC, MIXED_NOTES_SRC, MIXED_NOTES_START, mixedInsideSource, mixedKindSource } from '../mixed-items.mjs';
import { collectSets as collectSetNames, namesChangedElsewhere, resolveMethodReturnType } from '../v2-types.mjs';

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
  FNEG: 0xAA, FABS: 0xAB, FSQRT: 0xAC, SAY_F64: 0xAD, FMATH: 0xAE, F2S: 0xAF,
  FLE: 0xB9, FGE: 0xBA,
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
  TASK: 0xC6,
  CLOSURE_FAR: 0xC7,
  BITS: 0xC8,
  THROW_AS: 0xC9,
  HALT: 0xFF,


};

// Transcendental math op codes for the FMATH opcode.
const FMATH_OP = { sin: 0, cos: 1, tan: 2, exp: 3, log: 4, pow: 5 };

// Builtins available as function-call syntax. Each maps to a single opcode
// sequence emitted inline. Arity is checked at compile time.
// `ret` is the compile-time result type used by scope typing.
const BUILTINS = {
  length:  { arity: 1, ret: 'int', emit: (em) => em.emit(OP.LEN) },
  len:     { arity: 1, ret: 'int', emit: (em) => em.emit(OP.LEN) },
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
  // --- tasks: _task(what, value), used only by the library in extended.sdev ---
  _task:    { arity: 2, ret: 'int',     emit: (em) => em.emit(OP.TASK)    },
  // --- bits, used only by lang/stdlib/v2/crypt.sdev and pack.sdev (their heads explain them) ---
  ...Object.fromEntries(['_and', '_or', '_xor', '_shl', '_shr', '_rot', '_high', '_word', '_bytes', '_move', '_same', '_lanes', '_paint'].map((name, what) => [name,
    { arity: 2, ret: name === '_bytes' ? 'str' : 'int', emit: (em) => { em.emit(OP.BITS); em.emit(what); } }])),
  // the low 32 bits: numbers have 64, as in native programs
  _low:     { arity: 1, ret: 'int',     emit: (em) => { emitWhole(0xFFFFFFFFn, em); em.emit(OP.BITS); em.emit(0); } },
  // Says that a value is a whole number, where that cannot be seen; written by ../extended/lower.mjs.
  _num:     { arity: 1, ret: 'int',     emit: () => {} },

};

// Which arguments of these are texts: an item of kind 'mix' or a decimal becomes
// one there (`int` and `num` read a decimal as it is).
export const TEXT_ARGS = {
  __proto__: null, concat: [0, 1], ord: [0], num: [0], int: [0], upper: [0], lower: [0], trim: [0], substr: [0],
  find: [0, 1], contains: [0, 1], split: [0, 1], join: [1], replace: [0, 1, 2],
  read_file: [0], write_file: [0, 1], http_get: [0],
};

// How many arguments of these, from the first one on, are decimals: a whole number
// becomes one there.
const DECIMAL_ARGS = { __proto__: null, f2i: 1, fneg: 1, fabs: 1, fsqrt: 1, fsin: 1, fcos: 1, ftan: 1, fexp: 1, flog: 1, fpow: 2, fceil: 1, ffloor: 1, fround: 1, fbyte: 1 };
// The decimals among the two values on top become the texts `say` prints.
function decimalsToText(em, lk, rk) {
  if (lk === 'float') { em.emit(OP.F2S); em.emit(1); }
  if (rk === 'float') { em.emit(OP.F2S); em.emit(0); }
}
// A text stays, a number or decimal is spelled out: see mayBe.
function eitherToText(em, what, below = 0) { em.emit(OP.F2S); em.emit((what & BIT.TEXT ? 4 : 0) | (what & BIT.FLOAT ? 8 : 0) | below); }
// A whole number (`what` 0), or what may be one, becomes a decimal.
function toDecimal(em, what, below = 0) { em.emit(OP.F2S); em.emit((what & BIT.FLOAT ? 24 : 18) | below); }
// The two sides of a `+` that joins texts: decimals and numbers become texts.
function sidesToText(em, e, lk, rk, locals) {
  const isNumber = (x, k) => k === 'int' && isSureNumber(x, (n) => em.keyOf(n, locals), em.functions._keyFacts);
  // Where no text was found the machine looks too: a plain join would take 0 for a missing text.
  const isOther = (x) => !(em.curFn && seesItself(em.curFn)) && itemHere(x, 0, em, locals) === 'other';
  const either = (x, k) => (k !== 'int' ? 0 : mayBe(x, anyHere(em, locals), em.functions) || (isOther(x) ? BIT.TEXT : 0));
  decimalsToText(em, lk, null);
  if (isNumber(e.l, lk)) { em.emit(OP.F2S); em.emit(3); }
  else if (either(e.l, lk)) eitherToText(em, either(e.l, lk), 1);
  decimalsToText(em, null, rk);
  if (isNumber(e.r, rk)) em.emit(OP.I2S);
  else if (either(e.r, rk)) eitherToText(em, either(e.r, rk));
}

class Emitter {
  constructor() {
    this.bytes = [];
    this.stringPool = new Uint8Array(0x10000);
    this.poolNext = 0;
    this.strings = new Map();
    this.globals = new Map();               // name → global slot
    this.globalTypes = new Map();            // name → kind at this point of main
    this.globalKinds = new Map();            // name → the one kind it always has
    this.functions = new Map();              // name → { arity, offset, patchSites: [] }
    this.scopes = new WeakMap();             // a function's locals → its name (none for a closure)
    this.caught = new WeakMap();             // a closure's locals → the keys of what it caught, see nameKeyAt
    this.marks = new Map();                  // see mixedMarks
    this.plainKind = 'int';                  // of the last expression of kind 'mix'
  }
  keyOf(name, locals) { return boxKey(name, locals && locals.has(name) ? this.scopes.get(locals) : ''); }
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
  // Jump offsets are signed 16-bit and CALL targets unsigned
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
    // The first text starts at 4: at 0 it would count as false, and as `nothing`.
    const off = this.poolNext || 4;
    if (off + 4 + utf8.length > this.stringPool.length) throw new SdevError('string pool overflow', 0);
    new DataView(this.stringPool.buffer).setUint32(off, utf8.length, true);
    this.stringPool.set(utf8, off + 4);
    this.poolNext = off + 4 + utf8.length;
    this.strings.set(str, off);
    return off;
  }
}

// Functions the program can run: those named (called or taken with `ref`)
// from main or from another reachable function, plus every class method.
// Library code a program pulls in with `use` but never calls is not checked
// for untyped float arithmetic, so a module that other hosts call with
// dynamically typed values stays usable.
function reachableFunctions(funcs, main, classes) {
  const byName = new Map(funcs.map(f => [f.name, f]));
  const seen = new Set();
  const queue = [];
  const mark = (n) => { if (byName.has(n) && !seen.has(n)) { seen.add(n); queue.push(n); } };
  if (classes) for (const ms of classes.values()) for (const mm of ms) mark(mm.fn);
  const walk = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (const y of x) walk(y); return; }
    if ((x.k === 'call' || x.k === 'ref') && typeof x.name === 'string') mark(x.name);
    for (const [key, v] of Object.entries(x)) if (key !== 'k' && v && typeof v === 'object') walk(v);
  };
  walk(main);
  while (queue.length) walk(byName.get(queue.pop()).body);
  return seen;
}

// Names that currently hold a value of unknown kind, per scope (null → globals).
const _untypedOrigins = new WeakMap();
const _untypedGlobals = new WeakMap();
function untypedOrigins(locals, em) {
  const store = locals ? _untypedOrigins : _untypedGlobals;
  const key = locals || em;
  let m = store.get(key);
  if (!m) { m = new Map(); store.set(key, m); }
  return m;
}

// Describe `e` when its kind is invisible to the compiler (it may hold a
// float box that int opcodes would misread), else return null.
function untypedValue(e, em, locals) {
  switch (e.k) {
    case 'ident': {
      if (locals && em.curParams && em.curParams.has(e.name) && !scopeTypes(locals, em).has(e.name)) return `parameter ${e.name}`;
      const held = untypedOrigins(locals && locals.has(e.name) ? locals : null, em).get(e.name);
      return held ? `${e.name} (set from ${held})` : null;
    }
    case 'index': return 'a list or tome item';
    case 'bin': return ['+', '-', '*', '/', '%'].includes(e.op) ? (untypedValue(e.l, em, locals) || untypedValue(e.r, em, locals)) : null;
    case 'field': return 'an object field';
    case 'mcall': return `the result of method ${e.m}`;
    case 'callv': return 'the result of a function value';
    case 'call': return BUILTINS[e.name] ? null : `the result of function ${e.name}`;
  }
  return null;
}

// Kinds: 'int', 'str', 'float', 'liststr' / 'listfloat' (lists whose items
// are strings / floats), 'tome' / 'tomestr' / 'tomefloat' (likewise), and
// 'listtxt' for a list literal of strings: its items read as text straight
// from the literal, or from a program-wide name shown to hold only texts.
// 'listmix': the same with items of kind 'mix' in it (tomeItemKind);
// 'listany': with numbers too, so that a plain item is no text for sure.
const isMixList = (k) => k === 'listmix' || k === 'listany';
const isTomeKind = (k) => k === 'tome' || k === 'tomestr' || k === 'tomefloat' || k === 'tomeany';

// Per-scope type tracking. Keyed by the locals Map identity; null → globals.
const _scopeTypes = new WeakMap();
function scopeTypes(locals, em) {
  if (!locals) return em.globalTypes;
  let m = _scopeTypes.get(locals);
  if (!m) { m = new Map(); _scopeTypes.set(locals, m); }
  return m;
}

// The scope that owns `name`: a function's or closure's own locals, or the
// top level for everything else.
const ownerScope = (name, locals) => (locals && locals.has(name) ? locals : null);

// The kind of `name` where it is read. The top level knows the kind of the
// latest `set` above. A function runs at any time, so there a program-wide
// name has a kind only when every top-level assignment gives it that same one
// (`em.globalKinds`). A closure made at the top level starts from what the
// top level knows at that point. lang/compiler/codegen.sdev follows the same
// rule in `emit_load_ident`.
function kindOfName(name, em, locals) {
  const owner = ownerScope(name, locals);
  const kind = scopeTypes(owner, em).get(name) || 'int';
  if (decimalOrElse(kind, nameKeyAt(em, locals)(name), em.keyOf(name, locals), em.functions._keyFacts)) return 'int';
  return owner ? kind : programWideKind(kind, em.globalKinds.get(name), !!locals);
}
// `kind`: what the top level knows here. `settled`: the one kind the name
// always has, if any.
function programWideKind(kind, settled, inFunction) {
  if (kind === 'listtxt' || isMixList(kind)) return settled === 'liststr' || isMixList(settled) ? settled : 'int';
  if (kind === 'liststr' && isMixList(settled)) return 'listmix';
  if (settled === 'tomemix') settled = 'tomestr';
  if (kind === 'tome' && (settled === 'tomestr' || settled === 'tomefloat')) return settled;
  if (kind !== 'int' || !inFunction) return kind;
  // 'tomeany': a tome with items of several kinds, texts among them. Only a
  // function sees it so; see tomeItemKind.
  return settled || 'int';
}
// A local list may be changed in ways nobody follows, so it stays untyped.
const localKind = (kind) => (kind === 'listtxt' || isMixList(kind) ? 'int' : kind);
const itemKind = (k) => (k === 'liststr' || k === 'listtxt' || k === 'listmix' ? 'str' : k === 'listfloat' ? 'float' : 'int');

// What is known about a program-wide name in one inference round, as bits
// (the same numbers as gk_seen in lang/compiler/codegen.sdev).
const SAW = {
  STR: 1, FLOAT: 2, OTHER: 4, LIST: 8, TOME: 16, STR_ITEM: 32, FLOAT_ITEM: 64, OTHER_ITEM: 128,
  NUMBER_ITEM: 256,  // fine in a list next to MIX_ITEM, else as good as OTHER_ITEM
  UNSURE: 512,       // given a value nobody can vouch for (see isNoText)
  TEXT_ANYWHERE: 1024, // may get a text under a key only known at run time
  MIX_ITEM: 2048,    // an item of kind 'mix'
  MIX_ANYWHERE: 4096, // may get such an item under a key only known at run time
  OTHER_ANYWHERE: 8192, // may get anything else but a text under one
};
const itemBit = (kind, noText) => (kind === 'mix' ? SAW.MIX_ITEM : kind === 'str' ? SAW.STR_ITEM : kind === 'float' ? SAW.FLOAT_ITEM
  : kind !== 'int' || noText ? SAW.NUMBER_ITEM : SAW.OTHER_ITEM);
const plainItems = (saw) => (saw & SAW.NUMBER_ITEM && (saw & (SAW.LIST | SAW.TOME | SAW.MIX_ITEM)) !== (SAW.LIST | SAW.MIX_ITEM) ? saw | SAW.OTHER_ITEM : saw);
// A tome that holds a text somewhere is read as texts, which is wrong for its
// numbers: `{ name: "Ana", age: 5 }["age"]` would take 5 for the place of a
// text. So a literal key is read as a number or a float where nothing else is
// ever put under that key, in any tome of the program. In doubt the item
// stays a text. What was put under a key is kept as bits too (kk_seen in
// lang/compiler/codegen.sdev).
// MIX: an item of kind 'mix', whose kind is noted (src/lang-bridge/mixed-items.mjs).
const PUT = { TEXT: 1, FLOAT: 2, NUMBER: 4, UNSURE: 8, MIX: 16 };
const putBit = (kind, noText) => (kind === 'str' ? PUT.TEXT : kind === 'float' ? PUT.FLOAT : kind !== 'int' || noText ? PUT.NUMBER : PUT.UNSURE);
const newKeyFacts = () => ({
  read: new Set(),        // keys read from a tome of texts: only these matter …
  anyRead: false,         // … or all, when one is read by a key like `t[k]`
  isRead(key) { return this.anyRead || this.read.has(key); },
  on: false,              // any key read so before this round
  mixed: false,           // this round met an item of kind 'mix'
  several: new Set(),     // returnKeys of functions that hand back several kinds
  pairs: new Set(),       // names that hold them as pairs (likewise)
  mixKeys: new Set(),     // keys such an item may be put under …
  mixIn: new Set(),       // … or any key, in the tome of these names
  mixAnywhere: false,     // … or in any tome
  get mixAny() { return this.mixAnywhere || this.mixIn.size > 0; },
  held: false,            // this round read an item that may have a note
  notes: false,           // the last one did: items put away are noted
  how: '',                // of the last item of kind 'mix': 'item' | 'held' | 'slot'
  plainKind: 'str',       // and its kind without pairs
  items: new Map(),       // see Texts.kinds
  turns: new Map(),       // how often each of those changed
  marks: new Map(),       // see marksOf, under the same keys
  fieldKeys: new Set(), moreFields: false, either: new WeakMap(),  // expressions that may be of several kinds: see mayBe
  inside: new Set(),      // names of the 'tomeany' this round met such an item of
  insideRead: false,      // any item of a 'tomeany' was read so far
  tomeKeys: new Map(),    // program-wide name → key → PUT bits of its own items
  doubts: new Set(),      // "name key" whose items are not all of one kind, and
                          // names whose tome may get a text under any key
  soft: new Set(),        // see softKind
  kinds: new Map(),       // key → 'float' | 'int', or null: settled as unknown
  anywhere: false,        // some tome may get a text under any key …
  anywhereIn: new Set(),  // … or only the tome of these program-wide names
  own: new Set(),         // program-wide names whose tome has no other name
  noText: new Set(),      // names that never hold a text (see boxKey)
  numbers: new Set(),     // what only ever holds numbers, see isSureNumber
  trusted: new Set(),     // returnKeys of functions that hand back texts and values
                          // that only facts.numbers knows to be numbers
});
// Where a name's pairs are noted: under the name itself at the top level and
// under "function name" inside a function; never inside a closure (scope
// undefined).
const boxKey = (name, scope) => (scope === '' ? name : scope === undefined ? undefined : scope + ' ' + name);
// Whether a function hands back pairs is noted under this, like for a name (no
// name has a space). It does when one of its results is an item of kind 'mix'
// and the kind of every other is known. Not when it may be called through a
// value (`ref`, a method): such a call cannot know.
const returnKey = (fn) => fn + ' return';
const isReturnKey = (key) => key.endsWith(' return');
// The same when its results are texts and something else, all written out.
const handsBackSeveral = (key, kinds) => isReturnKey(key) && kinds.size > 1 && kinds.has('str');
// True when `e` is `values(t)` of a tome whose items are of kind 'mix'.
// `look(t)` tells the kind of `t`, the settled kinds and what is local.
function mixedValues(e, look, facts) {
  if (e.k !== 'call' || e.name !== 'values' || e.args.length !== 1) return false;
  const [target] = e.args;
  const [tk, settled, isLocal] = look(target);
  const base = target.k === 'ident' && !isLocal(target.name) ? target.name : null;
  return tomeItemKind({ idx: { k: 'any' } }, tk, base, facts, settled?.get(base), () => false) === 'mix';
}
// The kind of item `e` of a tome of kind `tk`. `base`: the program-wide name
// the tome is read from, if any.
//
// 'mix': the key is only known at run time and the tome may hold numbers or
// decimals too, or it may be such an item itself, put there earlier. It is
// pushed as a pair (src/lang-bridge/mixed-items.mjs).
// `numberKey` says that the key is a number, `settled` is the settled kind of
// `base`.
//
// 'tomeany' is what a function sees in a program-wide tome that holds texts and
// other items, when nobody can change it under another name. There an item has a
// kind only when all that is ever put under its key in this tome is of that one;
// in doubt it stays untyped, as what the program does with it may well suit that.
function tomeItemKind(e, tk, base, facts, settled, numberKey) {
  if (tk === 'tomeany') return insideItemKind(e, base, facts, numberKey);
  if (tk !== 'tomestr') return tk === 'tomefloat' ? 'float' : 'int';
  const unsafe = facts.anywhereIn.has(base) || (facts.anywhere && !facts.own.has(base));
  const mixed = facts.mixIn.has(base) || (facts.mixAnywhere && !facts.own.has(base));
  if (e.idx.k !== 'str') {
    if (settled === 'tomestr' || numberKey()) return 'str';
    facts.anyRead = true;
    const noted = mixed || facts.mixKeys.size > 0;
    if (!noted && (unsafe || ![...facts.kinds.values()].some(Boolean))) return 'str';
    return mixItem(facts, !noted ? 'item' : unsafe ? 'slot' : 'held');
  }
  facts.read.add(e.idx.v);
  const kind = unsafe ? null : facts.kinds.get(e.idx.v);
  if (mixed || facts.mixKeys.has(e.idx.v)) return mixItem(facts, kind ? 'held' : 'slot');
  return kind || 'str';
}
function insideItemKind(e, base, facts, numberKey) {
  const keys = facts.tomeKeys.get(base) ?? new Map();
  const literal = e.idx.k === 'str';
  if (!literal && numberKey()) return 'int';
  facts.insideRead = true;
  facts.anyRead = true;      // so that the kinds of all keys are checked
  const mixAnywhere = facts.mixIn.has(base);
  if (literal) {
    const bits = keys.get(e.idx.v) || 0;
    if (!bits || facts.doubts.has(base + ' ' + e.idx.v)) return 'int';
    if (!mixAnywhere && !(bits & PUT.MIX)) {
      const plain = bits & ~PUT.UNSURE;
      return plain === PUT.TEXT ? 'str' : plain === PUT.FLOAT ? 'float' : 'int';
    }
  } else if (facts.doubts.has(base) || [...keys.keys()].some((key) => facts.doubts.has(base + ' ' + key))) return 'int';
  if (mixAnywhere || [...keys.values()].some((bits) => bits & PUT.MIX)) facts.held = true;
  facts.inside.add(base);
  facts.mixed = true;
  facts.how = 'inside';
  facts.insideOf = base;
  facts.plainKind = 'int';
  return 'mix';
}
// Whether the items under `key` are of one kind, once everything has settled. A
// note is missing where _mix_keep takes an item for a text.
function isCertain(base, key, bits, facts) {
  const plain = bits & ~PUT.MIX;
  if (plain === 0 || plain === PUT.TEXT) return true;
  return (plain === PUT.FLOAT || plain === PUT.NUMBER) && (!(facts.mixIn.has(base) || bits & PUT.MIX) || !!facts.kinds.get(key));
}
// A text or decimal read so by a written-out key, all of `e`. Handed back or put
// into a name it counts as one only when all other values there are known, or
// they would be taken for the same (facts.soft: they are not known).
const softKind = (e, tk) => e.k === 'index' && e.idx.k === 'str' && e.target.k === 'ident' && tk(e.target) === 'tomeany';
function mixItem(facts, how, plainKind = 'str') {
  facts.mixed = true;
  if (how !== 'item') facts.held = true;
  facts.how = how;
  facts.plainKind = plainKind;
  return 'mix';
}
// True when a value of kind 'int' is certainly not a text the compiler lost
// track of (an item, a parameter, what a function returned …).
// `keyOf(name)` is the name's boxKey, if it has one.
function isNoText(e, keyOf, facts) {
  if (facts.either.get(e) & BIT.FLOAT) return false;    // not known to be a number either
  switch (e.k) {
    case 'ident': return facts.noText.has(keyOf(e.name));
    case 'index': case 'field': case 'mcall': case 'callv': return false;
    // … or a function that hands back nothing but numbers
    case 'call': return (!!BUILTINS[e.name] && e.name !== '_task') || facts.noText.has(returnKey(e.name));
  }
  return true;
}

// `"n = " + n` joins the digits of a number, so there it matters whether a
// value of kind 'int' is one. This knows more than isNoText: a name, a parameter
// and what a function returns are numbers when nothing else is ever put there.
// In facts.numbers they are under their boxKey, a function's result under its
// returnKey, and a program-wide list or tome that holds only numbers under its
// itemsKey. Not in there are the parameters of
// a function that may be called through a value. In doubt a value is a text, as
// before. lang/compiler/codegen.sdev has the same in `sure_number`.
const itemsKey = (name) => '[] ' + name;
function isSureNumber(e, keyOf, facts) {
  if (facts.either.get(e) & BIT.FLOAT) return false;
  if (e.k === 'ident') return facts.numbers.has(keyOf(e.name));
  if (e.k === 'call' && !BUILTINS[e.name]) return facts.numbers.has(returnKey(e.name));
  if (e.k === 'index') return holdsNumbers(e.target, keyOf, facts);
  // the addresses of two texts could be added too
  if (e.k === 'bin' && e.op === '+') return isSureNumber(e.l, keyOf, facts) && isSureNumber(e.r, keyOf, facts);
  return isNoText(e, keyOf, facts);
}
// What a value of kind 'int' may be besides a whole number, as BIT.TEXT and BIT.FLOAT,
// or 0: a parameter that some calls give a text and others something else, a name set
// from one, or what a function with `return` of one hands back. Then the machine looks
// when it is said or made a text (F2S 4 and 8): only a number from about a million up can
// be taken for a text there, and one above 14 million for a decimal. `names` are those of
// this scope. For the rest facts.either has it, since the kind of `e` was looked up.
const mayBe = (e, names, functions) => (e.k === 'ident' ? functions._keyFacts.either.get(e) || names.get(e.name) || 0
  : e.k === 'call' && DECIMAL_CALLS[e.name] ? functions._keyFacts.either.get(e) || 0
  : e.k === 'call' ? (!BUILTINS[e.name] && !functions._keyFacts.pairs.has(returnKey(e.name)) && functions.get(e.name)?.retAny) || 0
  : functions._keyFacts.either.get(e) || 0);
const noteEither = (e, what, facts) => { if (what) facts.either.set(e, what); else facts.either.delete(e); };
// The names in it, with what they may be. A function sees a program-wide name as it always
// is, so there none is, except for decimals: see decimalOrElse.
const _anyNames = new WeakMap();
function anyNames(scope) {
  if (!_anyNames.has(scope)) _anyNames.set(scope, new Map());
  return _anyNames.get(scope);
}
// The kinds of Texts.kinds that are several: what mayBe says of such a value.
const SEVERAL = { __proto__: null, any: 1, dec: 4, all: 5 };
// A name that holds a decimal here and something else there (`set best to 0`, and in a
// loop `set best to x`) counts as both wherever it is read, as nobody knows which
// `set` ran last. `kind` is what the latest one above gave it.
function decimalOrElse(kind, nameKey, box, facts) {
  if (!nameKey || (kind !== 'int' && kind !== 'float' && kind !== 'str')) return 0;
  const what = SEVERAL[facts.items.get(nameKey + '#0')];
  return what & BIT.FLOAT && !facts.pairs.has(box) ? what : 0;
}
// The kind of `l + r` and the like, given the kinds of both sides and what they may be
// (mayBe). A whole number beside a decimal becomes one.
const ARITHMETIC = new Set(['+', '-', '*', '/', '%']);
// What BITS does for these where a decimal can be.
const DECIMAL_OPS = { __proto__: null, '+': 14, '-': 15, '*': 16, '/': 17, '<': 18, '>': 19, is: 20, isnot: 20, '<=': 26, '>=': 27, '%': 21 };
const DECIMAL_CALLS = { __proto__: null, min: 22, max: 23, abs: 24, sum: 25 };
function calcKind(e, l, r, lm, rm, facts) {
  const some = lm | rm, text = e.op === '+' ? some & BIT.TEXT : 0;
  const plain = (k) => k === 'int' || k === 'float';
  let what = 0, kind = 'int';
  if (e.op === '+' && (l === 'str' || r === 'str')) kind = 'str';
  else if (ARITHMETIC.has(e.op) && plain(l) && plain(r)) {
    if (l === 'float' || r === 'float') { if (text) what = text | BIT.FLOAT; else kind = 'float'; }
    else if (some & BIT.FLOAT) what = text | BIT.FLOAT;
    else if (text && lm && rm) what = BIT.TEXT;
  }
  noteEither(e, what, facts);
  return kind;
}
// The same for `min(a, b)`, `max(a, b)`, `abs(a)` and `sum(xs)`; `items`: what Texts found of those of xs.
function callKind(e, kinds, mays, items, facts) {
  const isSum = e.name === 'sum', plain = kinds.every((k) => k === 'int' || k === 'float');
  const several = isSum ? SEVERAL[items] & BIT.FLOAT : plain ? mays.reduce((a, b) => a | b, 0) & BIT.FLOAT : 0;
  const isDecimal = isSum ? !several && (kinds[0] === 'listfloat' || items === 'float') : plain && kinds.includes('float');
  noteEither(e, isDecimal ? 0 : several, facts);
  return isDecimal ? 'float' : 'int';
}
// What a parameter or a result can be, worked out anew in every round, as bits. Each
// is a node, and so is a sum of two; what goes from one to another is settled at the
// end of the round. So `rep(s + s, n - 1)` in rep and `twice(twice("ab"))` do not
// wait for each other.
// Lists and tomes: `kid` of a node is the node of the items of its value. Two names
// may be the same list, so where a list goes from one node to another both get the
// same one (`link`): what is put in under one name is seen under all. Only a list
// handed to a function keeps its own, unless items are put into it there (`lend`): one
// that prints texts and numbers says nothing about the lists of its callers. Then
// `say xs[0]` and `for each x in xs` know what xs holds. Items of tomes under a
// written-out key count for that key wherever it is used: `p.name` is a text and
// `p.age` a number.
// The nodes: 'p:f i' parameter i of f, 'r:f' its result, 'n:f x' its name x, 'n: x'
// the program-wide x, 'o:i x' the name x that closure i has of its own, 'k:x' what
// is put under the key x, 'd:' under keys only known at run time.
const BIT = { TEXT: 1, OTHER: 2, FLOAT: 4, UNSET: 8, UNSEEN: 16 };     // UNSEEN: nobody knows, OTHER is a guess
const TEXT = { b: BIT.TEXT }, OTHER = { b: BIT.OTHER }, FLOAT = { b: BIT.FLOAT }, EITHER = { b: BIT.TEXT | BIT.OTHER };
const NO_ITEMS = { b: 0 }, UNKNOWN = { b: BIT.OTHER | BIT.UNSEEN };      // for `kid`: it has none; nobody knows
const DECIMAL_OR = { b: BIT.FLOAT | BIT.OTHER }, ANYTHING = { b: BIT.TEXT | BIT.FLOAT | BIT.OTHER };
for (const node of [TEXT, OTHER, FLOAT, EITHER, DECIMAL_OR, ANYTHING, NO_ITEMS, UNKNOWN]) Object.assign(node, { first: node.b, fixed: true });
const isOpenNode = (node) => !node.fixed;
// `same`: it is one with that node; `unknown`: anybody may put anything there;
// `changed`: something is put there after the list was made; `first`: the bits it has
// before anything goes from one to another; l, r: a sum, `adds` when it is no text;
// `math`: what `-`, `*` and `/` make of them
const newNode = (b = 0, unknown = false, l = null, r = null) => ({ b, first: b, fixed: false, kid: null, same: null, unknown, changed: unknown, l, r, adds: false, math: false });
// `set n to _num(n)`, `set x to fneg(fneg(x))` and `set s to _fx_text(s)` say what a name is,
// whatever it was given: it has no node of its own but one of those that stay as they are.
// name → that node, for the names in `body` (not in closures) that have such a statement.
const markOf = (s) => {
  const e = s.expr, isIt = (x) => x?.k === 'ident' && x.name === s.name;
  if (e.k !== 'call') return 0;
  if (e.name === '_num') return isIt(e.args[0]) ? BIT.OTHER : 0;
  if (e.name === '_fx_text') return isIt(e.args[0]) ? BIT.TEXT : 0;
  return e.name === 'fneg' && e.args[0]?.k === 'call' && e.args[0].name === 'fneg' && isIt(e.args[0].args[0]) ? BIT.FLOAT : 0;
};
function marksOf(body, isTop) {
  const marks = new Map();
  const walk = (ss) => { for (const s of ss) {
    const bits = s.k === 'set' ? markOf(s) : 0;
    if (bits && !(isTop && bits === BIT.OTHER)) marks.set(s.name, (marks.get(s.name) || 0) | bits);
    for (const x of [s.then_, s.else_, s.body, s.rescue_]) if (Array.isArray(x)) walk(x);
  } };
  walk(body);
  const nodes = [null, TEXT, OTHER, EITHER, FLOAT, ANYTHING, DECIMAL_OR, ANYTHING];
  return new Map([...marks].map(([name, bits]) => [name, nodes[bits]]));
}
class Texts {
  constructor(marks) { this.marks = marks; this.nodes = new Map(); this.sums = []; this.gifts = []; this.lent = []; this.written = new Map(); this.usesSome = false; this.named = new Set(); }
  at(key) {
    if (this.marks.has(key)) return this.marks.get(key);
    let node = this.nodes.get(key);
    if (!node) this.nodes.set(key, node = newNode());
    return node;
  }
  param(fn, i) { return this.at(`p:${fn} ${i}`); }
  result(fn) { return this.at('r:' + fn); }
  find(node) { while (node.same) node = node.same; return node; }
  bits(node) { return this.find(node).b; }
  start(node, bits) { node = this.find(node); node.b |= bits; node.first |= bits; }
  kid(node) {
    if (node === UNKNOWN || node === OTHER || node === EITHER || node === DECIMAL_OR || node === ANYTHING) return UNKNOWN;
    if (!isOpenNode(node)) return NO_ITEMS;
    node = this.find(node);
    node.kid ||= newNode(node.unknown ? UNKNOWN.b : 0, node.unknown);
    return this.find(node.kid);
  }
  /** Anybody may put anything into the list with these items. */
  spoil(items) {
    for (let node = this.find(items); isOpenNode(node) && !node.unknown; node = this.find(node.kid)) {
      node.unknown = node.changed = true;
      this.start(node, UNKNOWN.b);
      if (!node.kid) return;
    }
  }
  /** The items of one list are those of the other too. */
  link(a, b) {
    if (a === NO_ITEMS || b === NO_ITEMS) return;
    if (a === UNKNOWN || b === UNKNOWN) { this.spoil(a === UNKNOWN ? b : a); return; }
    a = this.find(a); b = this.find(b);
    if (a === b) return;
    const kids = [a.kid, b.kid], unknown = a.unknown || b.unknown;
    b.same = a;
    a.b |= b.b;
    a.first |= b.first;
    a.changed ||= b.changed;
    a.kid ||= b.kid;
    if (unknown) { a.unknown = false; this.spoil(a); }
    if (kids[0] && kids[1]) this.link(kids[0], kids[1]);
  }
  /** A list with these items is handed to a function whose parameter has the items `to`. */
  lend(items, to) { if (items !== NO_ITEMS) this.lent.push([items, to]); }
  /** What that says so far; true when it says something new. */
  borrow(items, to, deep) {
    if (items === NO_ITEMS) return false;
    items = this.find(items); to = this.find(to);
    if (items === to) return false;
    if (to.changed || deep > 2) {
      if (items === UNKNOWN && to.unknown) return false;
      this.link(items, to);
      return true;
    }
    const news = !!(items.b & ~to.b);
    to.b |= items.b;
    const deeper = items === UNKNOWN ? (deep < 2 ? UNKNOWN : null) : items.unknown ? this.kid(items) : items.kid;
    return (deeper && this.borrow(deeper, this.kid(to), deep + 1)) || news;
  }
  /** `from` is put where `to` is; with `when`, only if that may be a text. */
  give(from, to, items = null, when = null) {
    if (from.fixed && !when) this.start(to, from.b);
    else this.gifts.push({ from, to, items, when });
  }
  sum(l, r, math = false) { const node = newNode(0, false, l, r); node.math = math; this.sums.push(node); return node; }
  settle() {
    // `x + 1` joins when x is a text and adds when it may be anything else as well, as
    // then the compiler does not know. (The machine looks when both may be a text or one
    // may be a decimal.) So a sum that was taken for a text in vain gives
    // a number after all, and all is worked out again.
    for (let again = true; again;) {
      this.spread();
      again = false;
      const sureText = (b) => (b & BIT.TEXT) && !(b & (BIT.OTHER | BIT.FLOAT));
      for (const s of this.sums) {
        const l = this.bits(s.l), r = this.bits(s.r);
        if (s.adds || s.math || (l | r) & BIT.FLOAT || !((l | r) & BIT.TEXT) || sureText(l) || sureText(r) || l & r & BIT.TEXT) continue;
        s.adds = again = true;
      }
      if (!again) return;
      const seen = new Set();
      const reset = (node) => {
        for (let at = node && this.find(node); at && !seen.has(at); at = at.kid && this.find(at.kid)) { seen.add(at); at.b = at.first; }
      };
      for (const node of this.nodes.values()) reset(node);
      for (const node of this.written.values()) reset(node);
      for (const s of this.sums) { reset(s); reset(s.l); reset(s.r); }
      for (const g of this.gifts) { reset(g.from); reset(g.to); reset(g.items); reset(g.when); }
      for (const [items] of this.lent) reset(items);
    }
  }
  spread() {
    const put = (to, b) => { to = this.find(to); if (b & ~to.b) { to.b |= b; return true; } return false; };
    const some = this.at('d:');
    for (let more = true; more;) {
      more = false;
      // a text when one side is, something else when neither is
      for (const s of this.sums) {
        const l = this.bits(s.l), r = this.bits(s.r), other = BIT.OTHER | BIT.FLOAT;
        const whole = BIT.OTHER | ((l | r) & BIT.FLOAT ? BIT.UNSET : 0);     // what nobody filled is 0
        const sum = (s.math ? 0 : (l | r) & BIT.TEXT) | ((l & BIT.FLOAT && r & (other | whole)) || (r & BIT.FLOAT && l & (other | whole)) ? BIT.FLOAT : 0)
          | (l & whole && r & whole ? BIT.OTHER : 0);
        if (put(s, (s.adds ? BIT.OTHER : sum) | ((l | r) & BIT.UNSEEN))) more = true;
      }
      for (const gift of this.gifts) {
        if (gift.when) {
          if (!(this.bits(gift.when) & BIT.TEXT)) continue;
          gift.when = null;
          this.usesSome = more = true;
          this.link(gift.items, this.kid(gift.to));
        }
        if (put(gift.to, this.bits(gift.from))) more = true;
      }
      for (const [items, to] of this.lent) if (this.borrow(items, to, 1)) more = true;
      if (this.usesSome) for (const [key, node] of this.nodes) {
        if (!key.startsWith('k:')) continue;
        if (put(node, this.named.has(key) ? some.b & ~BIT.TEXT : some.b)) more = true;
        this.link(this.kid(some), this.kid(node));
      }
    }
  }
  /** key + how deep → what the items there are: 'str', 'float', 'any' (a text or something else), 'dec' (a
      decimal or something else that is no text), 'all' (any of these) or 'other'. Of names only 'dec' and 'all'.
      'doubt': under this key no text is put anywhere, but there are texts under keys known only at run time. */
  kinds(wanted) {
    const kinds = new Map(), someText = this.usesSome && this.bits(this.at('d:')) & BIT.TEXT;
    this.whole = new Set();   // where no text and no decimal can be
    this.unseen = new Set();  // where something is unknown
    // what closures caught that says itself what it is
    for (const key of wanted) if (this.marks.has(key)) kinds.set(key + '#0', [, 'str', 'other', 'any', 'float', , 'dec', 'all'][this.marks.get(key).b]);
    for (const [key, node] of [...this.nodes, ...[...this.written].filter(([e]) => e.k === 'list').map(([e, node]) => [literalKey(e), node])]) {
      if ('pd'.includes(key[0])) continue;
      for (let at = node, deep = key[0] === 'l' ? 1 : 0; at && deep < 3; at = at.kid, deep++) {
        at = this.find(at);
        const b = at.b & ~BIT.UNSEEN;
        const several = b & BIT.FLOAT && b !== BIT.FLOAT;
        if (at.b & (BIT.UNSEEN | BIT.TEXT) || at.unknown) this.unseen.add(key + '#' + (at.unknown && !at.kid ? 'all' : deep));
        if (deep === 0 && !several && !'kvw'.includes(key[0]) && !wanted.has(key)) continue;
        const doubt = deep === 0 && b && !(b & BIT.TEXT) && someText && this.named.has(key);
        const kind = several || (doubt && b & BIT.FLOAT) ? (b & BIT.TEXT || doubt ? 'all' : 'dec')
          : doubt ? 'doubt' : b & BIT.TEXT ? (b & BIT.OTHER ? 'any' : 'str') : b === BIT.FLOAT ? 'float' : b ? 'other' : undefined;
        if (kind) kinds.set(key + '#' + deep, kind);
        if (b && !doubt && !(b & (BIT.TEXT | BIT.FLOAT))) this.whole.add(key + '#' + deep);
      }
    }
    return kinds;
  }
}
// Function values: nobody knows which one a call reaches, so all calls with the same
// number of arguments put them into one pool, `v:n i` for each place, and every closure
// and every function taken with `ref` that has as many parameters gets them from there.
// `w:n` is what those hand back. More than 15 arguments are not followed.
const POOL = 15;
const poolArg = (n, i) => `v:${n} ${i}`;
const poolResult = (n) => `w:${n}`;
// The methods `m` of all kinds. A call `x.m(…)` can reach each of them; their results are
// one node (see the start of a round). facts.fieldKeys has the keys under which something
// else is put: then it can be a function value as well.
const methodsOf = (m, functions) => [...(functions._classes?.values() ?? [])].flat().filter((x) => x.key === m && functions.has(x.fn));
// Where in Texts.kinds the value of `e` is; undefined when nobody follows it.
let literals = 0;
const literalKey = (e) => `l:${e.literal ??= ++literals}`;
function placeOf(e, nameKey, functions) {
  switch (e.k) {
    case 'list': return [literalKey(e), 0];      // one written out here
    case 'ident': { const key = nameKey(e.name); return key && [key, 0]; }
    case 'field': return ['k:' + e.name, 0];
    case 'index': {
      if (e.idx.k === 'str') return ['k:' + e.idx.v, 0];
      const at = placeOf(e.target, nameKey, functions);
      return at && [at[0], at[1] + 1];
    }
    case 'call':
      if (e.name === 'values' && e.args.length === 1) return placeOf(e.args[0], nameKey, functions);
      return !BUILTINS[e.name] && functions.has(e.name) ? ['r:' + e.name, 0] : undefined;
    case 'callv': return e.args.length <= POOL ? [poolResult(e.args.length), 0] : undefined;
    case 'mcall': {
      const [first] = methodsOf(e.m, functions);
      return first ? ['r:' + first.fn, 0] : e.args.length < POOL ? [poolResult(e.args.length + 1), 0] : undefined;
    }
  }
  return undefined;
}
// The keys of a closure's names: `of` is for all but its parameters and what it caught. One
// it caught that is nowhere set outside is its own.
let closures = 0;
function caughtKeys(e, outside, functions) {
  const own = `o:${e.closure ??= ++closures} `, marks = marksOf(e.body, false);
  for (const [name, node] of marks) functions._keyFacts.marks.set(own + name, node);
  const keys = caughtNames(e, outside, functions, own);
  for (const name of marks.keys()) keys.delete(name);
  return { keys, own, of: (name) => keys.get(name) ?? own + name };
}
const caughtNames = (e, outside, functions, own) => new Map([...e.caps.filter((n) => !e.params.includes(n))
  .map((n) => [n, outside(n) === 'n: ' + n && !functions._topNames.has(n) ? own + n : outside(n)]),
...(e.params.length <= POOL ? e.params.map((p, i) => [p, poolArg(e.params.length, i)]) : [])]);
// What the last round found of those names goes into the closure's scope.
function closureKinds(caught, functions, kinds, any) {
  for (const [name, key] of caught.keys) {
    if (!key || key.startsWith(caught.own)) continue;
    functions._onCaught?.(key);
    const kind = functions._keyFacts.items.get(key + '#0');
    if (kind === 'str' || kind === 'float') kinds.set(name, kind);
    if (SEVERAL[kind]) any.set(name, SEVERAL[kind]);
  }
}
// What a call of a function value or method hands back.
function calledKind(e, look, functions) {
  const known = look();
  if (known) return readItem(e, known, functions);
  functions._keyFacts.either.delete(e);
  return e.k === 'mcall' ? methodRetType(functions._classes, functions, e.m) : 'int';
}
// The kind of an item: of `e` itself, or of those in the list `e` (`deeper` 1).
function itemKindAt(e, deeper, nameKey, functions) {
  const at = placeOf(e, nameKey, functions);
  return at && functions._keyFacts.items.get(at[0] + '#' + (at[1] + deeper));
}
// The functions of ../extended/runtime.mjs and ../mixed-items.mjs see to that themselves.
const seesItself = (fn) => fn.startsWith('_fx_') || fn.startsWith('_mix_');

// True when `e` names a program-wide list or tome of numbers.
const holdsNumbers = (e, keyOf, facts) => e.k === 'ident' && keyOf(e.name) === e.name && facts.numbers.has(itemsKey(e.name));
// The same for every item of `e`, a list or tome. `isNumber` tells it of a value.
function areNumbers(e, isNumber, keyOf, facts) {
  if (e.k === 'list') return e.items.every(isNumber);
  if (e.k === 'tome') return e.pairs.every((p) => isNumber(p.val));
  if (e.k === 'call' && (e.name === 'range' || e.name === 'mklist')) return true;
  if (e.k === 'call' && e.name === 'values' && e.args.length === 1) return holdsNumbers(e.args[0], keyOf, facts);
  return holdsNumbers(e, keyOf, facts);
}

// The kind those bits allow while things are still settling: OTHER and
// OTHER_ITEM may yet turn out to be what the rest is.
// `several`: that is over, and it holds items of several kinds.
function kindSeen(saw, changedElsewhere, several) {
  const plain = saw & (SAW.STR | SAW.FLOAT);
  const shape = saw & (SAW.LIST | SAW.TOME);
  if (shape === SAW.TOME && (several || (saw & (SAW.STR_ITEM | SAW.MIX_ITEM) && saw & SAW.FLOAT_ITEM) || (saw & SAW.MIX_ITEM && saw & SAW.NUMBER_ITEM))) {
    return !plain && !changedElsewhere && !(saw & (SAW.OTHER | SAW.UNSURE)) && saw & (SAW.STR_ITEM | SAW.MIX_ITEM) ? 'tomeany' : undefined;
  }
  if (!shape) return plain === SAW.STR ? 'str' : plain === SAW.FLOAT ? 'float' : undefined;
  if (plain || changedElsewhere || shape === (SAW.LIST | SAW.TOME)) return undefined;
  if (saw & SAW.MIX_ITEM) {
    if (shape === SAW.LIST) return saw & (SAW.FLOAT_ITEM | SAW.NUMBER_ITEM) ? 'listany' : 'listmix';
    return saw & (SAW.FLOAT_ITEM | SAW.NUMBER_ITEM) ? undefined : 'tomemix';
  }
  const items = saw & (SAW.STR_ITEM | SAW.FLOAT_ITEM);
  const of = items === SAW.STR_ITEM ? 'str' : items === SAW.FLOAT_ITEM ? 'float' : null;
  return of ? (shape === SAW.LIST ? 'list' : 'tome') + of : undefined;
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
// Compile again with src/lang-bridge/mixed-items.mjs.
class NeedsMixed extends Error {
  constructor(facts) {
    super('mixed items');
    this.source = mixedKindSource(new Map([...facts.kinds].filter(([key]) => facts.isRead(key)))) + MIXED_ITEMS_SRC + (facts.notes ? MIXED_NOTES_SRC : '')
      + [...facts.inside].sort((a, b) => (a < b ? -1 : 1)).map((name) => {
        const codes = [...(facts.tomeKeys.get(name) ?? [])].map(([key, bits]) => [key, bits & ~PUT.MIX]).filter(([, bits]) => bits & (PUT.FLOAT | PUT.NUMBER));
        return mixedInsideSource(name, new Map(codes.map(([key, bits]) => [key, bits === PUT.FLOAT ? 2 : 0])), facts.notes);
      }).join('');
    this.start = facts.notes ? MIXED_NOTES_START : '';
  }
}
class FarFns extends Error {
  constructor(names) { super('far functions'); this.names = names; }
}

function emit(stmts, em) {
  const funcs = stmts.filter(s => s.k === 'func');
  const main = stmts.filter(s => s.k !== 'func');

  checkShadowedGlobalReads(funcs, main);
  const topNames = new Map();
  collectSets(main, topNames);
  em.functions._topNames = topNames;
  em.functions._reachable = em.reachable = reachableFunctions(funcs, main, em.classes);

  // Register functions (name → arity) up front so recursive calls resolve.
  for (const f of funcs) {
    if (em.functions.has(f.name)) throw new SdevError(`duplicate function ${f.name}`, f.line);
    em.functions.set(f.name, { arity: f.params.length, offset: -1, patchSites: [], refSites: [], retType: 'int', params: f.params, paramKinds: f.params.map(() => 'int'), paramAny: f.params.map(() => 0), turns: f.params.map(() => 0), paramText: f.params.map(() => ''), paramFloat: f.params.map(() => false), retAny: 0 });
  }

  // Infer return types, float parameters and the kinds of program-wide names
  // by fixed-point iteration BEFORE
  // emitting bodies, so that `say fn()` and `str + fn()` pick SAY_STR /
  // STRCAT (and float results FMUL / SAY_F64) correctly even when the callee
  // is defined later or is (mutually) recursive.
  //
  // Floats: a parameter is float when some call passes it a float and every
  // other call passes a float or a whole-number literal (converted with I2F
  // at the call). A function is float when it returns a float, never a
  // string, and otherwise only whole-number literals (converted with I2F).
  // Anything else stays untyped — helpers that are handed lists, strings or
  // other values on some calls must not have them converted.
  //
  // Texts: a parameter is text when every call passes it a text; one that some
  // calls pass a text is noted (paramAny, see mayBe). A function called
  // through a value gets who knows what, and calls that never run do not count.
  //
  // Program-wide names: functions see one as text (or float) when all of its
  // top-level assignments are text (or float). Any other name stays untyped
  // there, as it holds different kinds at different times. A name with one
  // text assignment is taken for text until everything has settled, because
  // the others may come from functions that read it (`set s to add("x")`
  // with `return s + line`); one that then still gets anything else is
  // untyped for good, and the rounds go on without it. A list or tome counts
  // as one of texts (or floats) in the same way, from its literals and from
  // everything put into it; not when it may be changed under another name.
  // The keys of tomes that mix texts and numbers settle the same way, before
  // the names do. Each round
  // reads the previous round's kinds; the self-hosted driver
  // (lang/compiler/driver.sdev) repeats its collect pass to the same fixed
  // point.
  let changed = true;
  let guard = 0;
  let names = 0;
  const facts = em.functions._keyFacts = em.known?.functions._keyFacts ?? newKeyFacts();
  for (const f of [{ name: '', body: main }, ...funcs]) for (const [name, node] of marksOf(f.body, !f.name)) facts.marks.set(`n:${f.name} ${name}`, node);
  let since = 0;                                // rounds since the last restart
  let lookForNumbers = true;                    // see facts.numbers
  const misjudged = new Set();                  // facts.trusted took them for numbers in vain
  let onlyNumbers = false;                      // the last round changed nothing else; each such round takes one out
  // What parameters, results and items get (Texts) is worked out in every round until
  // one changes nothing; the rounds for the numbers do without.
  let textsDone = false;
  const untyped = new Set();                    // program-wide names of several kinds
  const several = new Set();                    // … and those that are tomes with items of several kinds
  em.functions._globalKinds = em.globalKinds;   // read by the inference pass
  const changedElsewhere = namesChangedElsewhere(funcs, main, (n) => !BUILTINS[n] && em.functions.has(n));
  if (em.known) {
    // The same program is laid out once more (see compileParsed): nothing new to find.
    changed = false;
    for (const f of funcs) {
      const { retType, retAny, paramKinds, paramAny, byValue } = em.known.functions.get(f.name);
      Object.assign(em.functions.get(f.name), { retType, retAny, paramKinds, paramAny, byValue });
    }
    em.functions._globalKinds = em.globalKinds = em.known.globalKinds;
  }
  while (changed && (onlyNumbers || guard++ < 4 * (funcs.length + names + facts.kinds.size + facts.read.size) + 8)) {
    changed = false;
    const seen = new Map();   // function name → { pf: [], po: [] } per parameter
    const sink = (name, args, kinds) => {
      let o = seen.get(name);
      if (!o) { o = { pf: [], po: [] }; seen.set(name, o); }
      kinds.forEach((k, i) => {
        if (k === 'float') o.pf[i] = true;
        else if (!isIntLiteral(args[i])) o.po[i] = true;
      });
    };
    const texts = em.functions._texts = textsDone ? null : new Texts(facts.marks);
    const unknownCalls = (name) => texts && em.functions.get(name)?.params.forEach((_, i) => {
      texts.start(texts.param(name, i), UNKNOWN.b);
      texts.spoil(texts.kid(texts.param(name, i)));
    });
    // Reached through a value: what calls of those put in, and what it hands back.
    const byValue = new Set();
    em.functions._onRef = (name) => {
      const n = em.functions.get(name)?.params.length;
      byValue.add(name);
      if (!texts || n === undefined) return;
      if (n > POOL) { unknownCalls(name); return; }
      for (let i = 0; i < n; i++) {
        const from = texts.at(poolArg(n, i)), to = texts.param(name, i);
        texts.give(from, to);
        texts.lend(texts.kid(from), texts.kid(to));
      }
      texts.give(texts.result(name), texts.at(poolResult(n)));
      texts.link(texts.kid(texts.result(name)), texts.kid(texts.at(poolResult(n))));
    };
    const wanted = new Set();     // the results of methods, and what closures caught: looked up themselves
    em.functions._onCaught = (key) => wanted.add(key);
    for (const m of [...(em.classes?.values() ?? [])].flat()) {
      if (!em.functions.has(m.fn)) continue;
      byValue.add(m.fn);
      const [first] = methodsOf(m.key, em.functions);
      wanted.add('r:' + first.fn);
      if (texts) {
        if (em.functions.get(m.fn).params.length) texts.start(texts.param(m.fn, 0), BIT.OTHER);
        const all = texts.result(first.fn), own = texts.result(m.fn);
        if (texts.find(own) !== texts.find(all)) texts.find(own).same = texts.find(all);
      }
      if (texts) { texts.start(texts.at('k:' + m.key), BIT.OTHER); texts.named.add('k:' + m.key); }
    }
    const assigned = new Map();   // program-wide name → SAW bits
    const note = (name, bits) => assigned.set(name, (assigned.get(name) || 0) | bits);
    em.functions._onPut = (name, kind, noText) => note(name, itemBit(kind, noText));
    facts.mixed = facts.held = false;
    facts.inside.clear();
    const tomeKeys = new Map();
    const textAnywhere = new Set();
    // An item goes under `key` into the tome of the program-wide name `base`.
    em.functions._onItem = (base, key, bit) => {
      if (key.k !== 'str') { note(base, SAW.OTHER_ANYWHERE); return; }
      if (!tomeKeys.has(base)) tomeKeys.set(base, new Map());
      const keys = tomeKeys.get(base);
      keys.set(key.v, (keys.get(key.v) || 0) | bit);
    };
    // name → whether it can hold pairs, whether it does, and whether a
    // function's own name never holds a text
    const boxes = new Map();
    em.functions._onBox = (key, mix, ok, noText, kind = 'mix', soft = false) => {
      if (!facts.on && !isReturnKey(key)) return;
      const was = boxes.get(key) || { mix: false, ok: true, noText: true, soft: false, kinds: new Set() };
      if (kind !== 'mix') was.kinds.add(kind);
      boxes.set(key, { mix: mix || was.mix, ok: ok && was.ok, noText: noText && was.noText, soft: soft || was.soft, kinds: was.kinds });
    };
    // returnKey → whether all results that isNoText does not know are numbers
    const unknown = new Map();
    em.functions._onUnknown = (key, isNumber) => unknown.set(key, isNumber && (unknown.get(key) ?? true));
    // key as in facts.numbers → whether all it was given are numbers. The functions
    // of ../mixed-items.mjs get their arguments where nobody looks.
    const numbers = new Map();
    em.functions._onNumber = (key, isNumber) => {
      if (key !== undefined) numbers.set(key, isNumber && !key.startsWith('_mix_') && (numbers.get(key) ?? true));
    };
    // What nobody calls never runs, so it must not spoil what is known of others.
    for (const f of funcs) for (const p of f.params) em.functions._onNumber(boxKey(p, f.name), true);
    for (const m of [...(em.classes?.values() ?? [])].flat()) for (const p of em.functions.get(m.fn)?.params ?? []) em.functions._onNumber(boxKey(p, m.fn), false);
    const put = new Map();        // key → PUT bits
    let anywhere = false;
    let mixAnywhere = false;
    // A value goes into a tome (or a list): `base` is the program-wide name
    // it is reached by, if any, `keyNoText` says that the key is a number.
    em.functions._onKey = (key, keyNoText, kind, noText, base) => {
      const bit = kind === 'mix' ? PUT.MIX : putBit(kind, noText);
      if (key.k === 'str') {
        put.set(key.v, (put.get(key.v) || 0) | bit);
        if (base) em.functions._onItem(base, key, bit);
      } else if (keyNoText) return;
      else if (base && bit !== PUT.MIX && bit !== PUT.TEXT) note(base, SAW.OTHER_ANYWHERE);
      if (key.k === 'str') return;
      if (bit === PUT.MIX) { if (base) mixIn.add(base); else mixAnywhere = true; }
      else if (!(bit & (PUT.TEXT | PUT.UNSURE))) return;
      else if (base) { anywhereIn.add(base); textAnywhere.add(base); }
      else anywhere = true;
    };
    const anywhereIn = new Set(), mixIn = new Set();
    for (const methods of em.classes?.values() ?? []) for (const m of methods) { em.functions._onBox(returnKey(m.fn), false, false, false); em.functions._onUnknown(returnKey(m.fn), false); }
    const rets = funcs.map(f => inferReturnTypeOf(f, em.functions, sink));
    const top = new Map();
    top.nodes = new Map();
    top.onSet = (name, kind, items, noText) => {
      if (!noText) note(name, SAW.UNSURE);
      note(name, kind === 'str' ? SAW.STR : kind === 'float' ? SAW.FLOAT
        : kind.startsWith('list') ? SAW.LIST | items : isTomeKind(kind) ? SAW.TOME | items : SAW.OTHER);
    };
    inferBody(main, top, em.functions, sink, {});
    texts?.settle();
    const items = texts?.kinds(wanted) ?? facts.items;
    if (facts.moreFields) { facts.moreFields = false; changed = true; }
    if (texts) { facts.whole = texts.whole; facts.unseen = texts.unseen; }
    if (texts) for (const key of new Set([...items.keys(), ...facts.items.keys()])) {
      const was = facts.items.get(key);
      let is = items.get(key);
      const turns = facts.turns.get(key) || 0;
      if (turns > 3 && (is === 'str' || (turns > 6 && is === 'other'))) is = 'any';     // it depends on itself
      if (turns > 3 && (is === 'float' || (turns > 6 && SEVERAL[is ?? was]))) is = turns > 6 ? 'all' : 'dec';
      if (was === is) continue;
      if (was) facts.turns.set(key, turns + 1);
      if (is) facts.items.set(key, is); else facts.items.delete(key);
      changed = true;
    }
    funcs.forEach((f, fi) => {
      const info = em.functions.get(f.name);
      const r = rets[fi];
      let t = r.str ? 'str' : r.fl && !r.other ? 'float' : 'int';
      const several = seesItself(f.name) ? 0 : decimalOrElse(t === 'float' ? '' : t, 'r:' + f.name, returnKey(f.name), facts);
      if (several) t = 'int';
      if (t !== info.retType) { info.retType = t; changed = true; }
      const any = several || (t === 'int' && r.any) || 0;
      if (any !== info.retAny) { info.retAny = any; changed = true; }
      const o = seen.get(f.name);
      info.byValue = byValue.has(f.name);
      info.paramKinds.forEach((k, i) => {
        if (texts) {
          // Whether it is one can depend on itself through what travels as pairs:
          // the third time it stays both.
          const b = texts.param(f.name, i).b & ~BIT.UNSEEN, was = info.paramText[i];
          const several = (b & BIT.TEXT && (b & (BIT.OTHER | BIT.FLOAT) || info.turns[i] > 2) ? BIT.TEXT : 0) | (b & BIT.FLOAT && b !== BIT.FLOAT ? BIT.FLOAT : 0);
          info.paramText[i] = seesItself(f.name) ? '' : several || (b & BIT.TEXT ? 'str' : '');
          if (several && was === 'str') info.turns[i]++;
          info.paramFloat[i] = b === BIT.FLOAT && byValue.has(f.name) && !seesItself(f.name);
        }
        const nk = (o?.pf[i] || info.paramFloat[i]) && !o?.po[i] ? 'float' : info.paramText[i] === 'str' ? 'str' : 'int';
        const na = nk === 'int' ? +info.paramText[i] : 0;
        if (nk !== k || na !== info.paramAny[i]) { info.paramKinds[i] = nk; info.paramAny[i] = na; changed = true; }
      });
    });
    names = assigned.size;
    for (const [name, saw] of assigned) {
      const nk = untyped.has(name) ? undefined : kindSeen(saw, changedElsewhere.has(name), several.has(name));
      if (em.globalKinds.get(name) === nk) continue;
      if (nk) em.globalKinds.set(name, nk); else em.globalKinds.delete(name);
      changed = true;
    }
    for (const base of anywhereIn) {
      if (top.has(base)) note(base, SAW.TEXT_ANYWHERE);
      else anywhere = true;     // never set at the top level
    }
    // What was worked out from a guess that is gone must go too: a function
    // that returns its own result would keep the guess alive.
    let restart = false;
    for (const [key, saw] of put) {
      const known = facts.kinds.get(key);
      const kind = saw & PUT.FLOAT ? 'float' : saw & PUT.NUMBER ? 'int' : undefined;
      if (!kind || known === kind || known === null || known === 'float') continue;
      facts.kinds.set(key, kind);
      if (facts.isRead(key)) restart = true;
    }
    const setFact = (set, name, on) => {
      if (set.has(name) === on) return;
      if (on) set.add(name); else set.delete(name);
      if (facts.on || facts.anyRead || facts.read.size || facts.insideRead) changed = true;
    };
    if (!facts.on && (facts.anyRead || facts.read.size || facts.insideRead)) facts.on = changed = true;
    // Where items of kind 'mix' are put can depend on itself through what the
    // names hold. A mark too many does no harm, so after a few rounds they stay.
    const lasting = since >= 4;
    for (const [key, saw] of put) {
      if (!!(saw & PUT.MIX) === facts.mixKeys.has(key)) continue;
      if (saw & PUT.MIX) facts.mixKeys.add(key);
      else if (lasting) continue;
      else facts.mixKeys.delete(key);
      changed = true;
    }
    const sameKeys = (a, b) => a.size === (b?.size ?? 0) && [...a].every(([key, bits]) => b.get(key) === bits);
    if (facts.insideRead && [...new Set([...tomeKeys.keys(), ...facts.tomeKeys.keys()])].some((name) => !sameKeys(tomeKeys.get(name) ?? new Map(), facts.tomeKeys.get(name)))) changed = true;
    facts.tomeKeys = tomeKeys;
    if (facts.notes !== facts.held && !(facts.notes && lasting)) { facts.notes = facts.held; changed = true; }
    if (facts.on) for (const [key, { mix, ok, soft, kinds }] of boxes) {
      for (const [set, on] of [[facts.pairs, ok && (mix || (soft && kinds.size > 1) || facts.several.has(key))], [facts.soft, soft && !ok]]) {
        if (on === set.has(key)) continue;
        if (on) set.add(key); else set.delete(key);
        changed = true;
      }
    }
    for (const [key, { noText }] of boxes) if (key.includes(' ')) setFact(facts.noText, key, noText);
    for (const [name, saw] of assigned) {
      if (!top.has(name)) continue;
      setFact(facts.own, name, !(saw & SAW.UNSURE) && !changedElsewhere.has(name));
      setFact(facts.noText, name, (saw & (255 | SAW.NUMBER_ITEM | SAW.MIX_ITEM | SAW.UNSURE)) === SAW.OTHER);
    }
    for (const base of mixIn) if (!facts.own.has(base)) { mixIn.delete(base); mixAnywhere = true; }
    if (facts.mixAnywhere !== mixAnywhere && !(facts.mixAnywhere && lasting)) { facts.mixAnywhere = mixAnywhere; changed = true; }
    for (const base of new Set([...mixIn, ...facts.mixIn])) {
      if (mixIn.has(base) === facts.mixIn.has(base)) continue;
      if (mixIn.has(base)) facts.mixIn.add(base);
      else if (lasting) continue;
      else facts.mixIn.delete(base);
      changed = true;
    }
    // Two guesses can keep changing each other: do not wait for that to end.
    textsDone = !changed && !restart;
    const settled = !changed || ++since >= 8;
    if (settled && !restart) {
      for (const [key, saw] of put) {
        const kind = facts.kinds.get(key);
        if (!kind || !facts.isRead(key) || (saw & ~PUT.MIX) === (kind === 'float' ? PUT.FLOAT : PUT.NUMBER)) continue;
        facts.kinds.set(key, null);
        restart = true;
      }
    }
    if (settled && !restart && [...facts.kinds].some(([key, kind]) => kind && facts.isRead(key))) {
      for (const [name, saw] of assigned) {
        if (!(saw & SAW.TEXT_ANYWHERE)) continue;
        if (!facts.own.has(name)) anywhere = true;
        else if (!facts.anywhereIn.has(name)) { facts.anywhereIn.add(name); restart = true; }
      }
      if (anywhere && !facts.anywhere) facts.anywhere = restart = true;
    }
    if (!changed && !restart && facts.insideRead) {
      for (const [name, kind] of em.globalKinds) {
        if (kind !== 'tomeany') continue;
        const doubts = [...(tomeKeys.get(name) ?? [])].filter(([key, bits]) => !isCertain(name, key, bits, facts)).map(([key]) => name + ' ' + key);
        if (textAnywhere.has(name)) doubts.push(name);
        for (const doubt of doubts) if (!facts.doubts.has(doubt)) { facts.doubts.add(doubt); restart = true; }
      }
    }
    if (!changed && !restart) {
      for (const [name, saw] of assigned) {
        const inside = em.globalKinds.get(name) === 'tomeany';
        if (!(inside ? saw & SAW.OTHER_ANYWHERE : plainItems(saw) & (SAW.OTHER | SAW.OTHER_ITEM)) || !em.globalKinds.delete(name)) continue;
        (!inside && (saw & (SAW.STR | SAW.FLOAT | SAW.OTHER | SAW.LIST | SAW.TOME)) === SAW.TOME ? several : untyped).add(name);
        restart = true;
      }
    }
    // Last of all, which functions hand back several kinds: `f(x) + f(y)` is
    // taken for a number until the kind of f is known.
    if (!changed && !restart) {
      for (const [key, { ok, kinds }] of boxes) {
        if (!handsBackSeveral(key, kinds) || (facts.on && (!ok || facts.several.has(key)))) continue;
        if (facts.on) facts.several.add(key);
        changed = true;
      }
      if (changed) { facts.on = true; since = 0; }
    }
    // Nothing above depends on the numbers, so they come last: first everything
    // counts as one, then each round takes out what was given something else.
    onlyNumbers = !changed && !restart;
    if (!onlyNumbers) {
      facts.numbers.clear();
      lookForNumbers = true;
    } else if (lookForNumbers) {
      for (const key of numbers.keys()) facts.numbers.add(key);
      lookForNumbers = false;
      changed = true;
    } else {
      for (const key of facts.numbers) {
        if (numbers.get(key) && !(key.startsWith('[] ') && changedElsewhere.has(key.slice(3)))) continue;
        facts.numbers.delete(key);
        changed = true;
      }
      // `return "none"` … `return n`: with what is known now, such a function hands
      // back several kinds as well. That changes what others get, so all settles
      // again; when a result is no sure number any more, it is not tried twice.
      if (!changed) {
        for (const [key, { mix, kinds }] of boxes) {
          const sure = unknown.get(key) === true && em.reachable.has(key.slice(0, -returnKey('').length));
          if (facts.trusted.has(key)) {
            if (sure || !unknown.has(key)) continue;
            misjudged.add(key);
            restart = true;
          } else if (sure && (mix || handsBackSeveral(key, kinds)) && !misjudged.has(key)) {
            facts.trusted.add(key);
            changed = true;
            since = 0;
          }
        }
      }
    }
    if (restart) {
      changed = true;
      textsDone = false;
      since = 0;
      em.globalKinds.clear();
      facts.items.clear();
      facts.pairs.clear();
      facts.several.clear();
      facts.trusted.clear();
      facts.soft.clear();
      facts.mixKeys.clear();
      facts.mixIn.clear();
      facts.mixAnywhere = facts.notes = false;
      for (const f of funcs) {
        const info = em.functions.get(f.name);
        info.retType = 'int';
        info.retAny = 0;
        info.paramKinds.fill('int');
        info.paramAny.fill(0);
        info.paramText.fill('');
      }
    }
  }

  if (changed) facts.numbers.clear();           // no time to find out
  em.settled = true;
  // Nothing is known of what goes into a function that never runs.
  for (const key of facts.numbers) {
    const at = key.indexOf(' ');
    if (at > 0 && !key.startsWith('[] ') && !em.reachable.has(key.slice(0, at))) facts.numbers.delete(key);
  }

  if ((facts.mixed || facts.pairs.size) && !em.functions.has(facts.notes ? '_mix_keep' : '_mix_item')) throw new NeedsMixed(facts);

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
    // Local slot table: params first, then locals in declaration order.
    const locals = new Map();
    f.params.forEach((p, i) => locals.set(p, i));
    // Scan for `set` and function params to determine extra locals.
    collectSets(f.body, locals);
    em.scopes.set(locals, f.name);
    const extra = locals.size - f.params.length;
    if (extra > 0) { em.emit(OP.ENTER); em.emit(extra); }
    em.curFn = f.name;
    em.curParams = new Set(f.params);
    em.curRet = info.retType;
    em.curPairs = facts.pairs.has(returnKey(f.name));
    em.checkFloats = em.reachable.has(f.name);
    // Parameters that only get floats or only get texts have that kind.
    f.params.forEach((p, i) => {
      if (info.paramKinds[i] !== 'int') scopeTypes(locals, em).set(p, info.paramKinds[i]);
      if (info.paramAny[i]) anyNames(locals).set(p, info.paramAny[i]);
    });
    for (const s of f.body) emitStmt(s, em, locals);
    em.curFn = null;
    em.curParams = null;
    em.curRet = null;
    em.curPairs = false;
    // Fallthrough guard: implicit `return 0`.
    em.emit(OP.PUSH_I32); em.emitI32(0);
    if (info.retType === 'float' && !seesItself(f.name) && !endsAlways(f.body)) em.emit(OP.I2F);
    em.emit(OP.RET);
  }

  // Every function that starts beyond 64 KiB must be called indirectly.
  const newlyFar = [];
  for (const [name, info] of em.functions) {
    if (info.offset > CALL_REACH && !em.farFns.has(name)) newlyFar.push(name);
  }
  if (newlyFar.length) throw new FarFns(newlyFar);

  // Patch the leading JMP to point at main
  if (em.farMain === 'wide') em.patchI32(jmpToMainPos, em.here());
  else if (em.farMain) {
    if (em.here() > CALL_REACH) throw new FarMainWide();
    em.patchU16(jmpToMainPos, em.here());
  } else if (em.here() - afterJmpToMain > JMP_REACH) throw new FarMain();
  else em.patchI16(jmpToMainPos, em.here() - afterJmpToMain);

  // Emit main
  em.checkFloats = true;
  for (const s of main) emitStmt(s, em, null); // null → globals
  em.emit(OP.HALT);

  // Patch all CALL sites now that function offsets are known.
  for (const info of em.functions.values()) {
    for (const site of info.patchSites) em.patchU16(site, info.offset);
    for (const site of info.refSites)   em.patchI32(site, info.offset);
  }
  if (em.bytes.length > MAX_CODE) {
    throw new SdevError(`program too large for the seed VM: ${em.bytes.length} bytes of bytecode (max ${MAX_CODE})`, 0);
  }
}

// Code area of the seed VM: CODE_BASE 0x1C000 .. HEAP_BASE 0x100000.
const MAX_CODE = 0x100000 - 0x1C000;

const collectSets = (body, locals) =>
  collectSetNames(body, locals, (s) => [feList(s.d), feIdx(s.d), s.name]);

// Every name a function `set`s is a local of that function, even when the
// top level has a variable of the same name. A function that reads such a
// name before its first `set` (in source order) is reading an unset local —
// almost always an attempt to update the top-level variable, which v2 does
// not allow. Reject it instead of letting it read garbage.
function checkShadowedGlobalReads(funcs, main) {
  const globals = new Map();
  collectSets(main, globals);
  if (globals.size === 0) return;
  for (const f of funcs) {
    const locals = new Map();
    f.params.forEach((p, i) => locals.set(p, i));
    collectSets(f.body, locals);
    const watched = new Set();
    for (const n of locals.keys()) if (!f.params.includes(n) && globals.has(n)) watched.add(n);
    if (watched.size === 0) continue;
    const assigned = new Set();
    const read = (name, line) => {
      if (watched.has(name) && !assigned.has(name)) {
        throw new SdevError(`${name} is read before it is set inside ${f.name}; setting it there makes it a local, so the top-level ${name} is never changed`, line ?? f.line ?? 0);
      }
    };
    const expr = (e, line) => {
      if (!e || typeof e !== 'object') return;
      if (Array.isArray(e)) { for (const x of e) expr(x, line); return; }
      const ln = e.line ?? line;
      if (e.k === 'ident') { read(e.name, ln); return; }
      if (e.k === 'lambda') { for (const c of e.caps) read(c, ln); return; }
      if (e.k === 'mcall' && typeof e.recv === 'string') read(e.recv, ln);
      for (const [key, v] of Object.entries(e)) if (key !== 'k' && v && typeof v === 'object') expr(v, ln);
    };
    const block = (body) => { for (const s of body) stmt(s); };
    const stmt = (s) => {
      const ln = s.line;
      switch (s.k) {
        case 'set': expr(s.expr, ln); assigned.add(s.name); return;
        case 'setIndex': case 'setField': read(s.name, ln); expr(s.idx, ln); expr(s.expr, ln); return;
        case 'if': expr(s.cond, ln); block(s.then_); if (s.else_) block(s.else_); return;
        case 'while': expr(s.cond, ln); block(s.body); return;
        case 'foreach': expr(s.iter, ln); assigned.add(s.name); block(s.body); return;
        case 'attempt': block(s.body); if (s.errName) assigned.add(s.errName); block(s.rescue_); return;
        default: expr(s, ln);
      }
    };
    block(f.body);
  }
}

const feList = (d) => `_fe_l${d}`;
const feIdx  = (d) => `_fe_i${d}`;

function methodRetType(classes, functions, key) {
  return resolveMethodReturnType(classes, (fn) => functions.get(fn)?.retType, key);
}

function emitLoadName(name, em, locals) {
  if (locals && locals.has(name)) { em.emit(OP.LOAD_LOC); em.emit(locals.get(name)); }
  else { em.emit(OP.LOAD); em.emit(em.globalSlot(name)); }
}
const anyHere = (em, locals) => anyNames(locals || em);
// The key in Texts of a name where it stands; that of a closure's own is not followed.
function nameKeyAt(em, locals) {
  if (em.curFn && seesItself(em.curFn)) return () => undefined;
  if (!locals) return (name) => 'n: ' + name;
  const fn = em.scopes.get(locals), caught = em.caught.get(locals);
  return (name) => (!locals.has(name) ? 'n: ' + name : caught ? caught.of(name) : `n:${fn} ${name}`);
}
const itemHere = (e, deeper, em, locals) => (em.curFn && seesItself(em.curFn) ? undefined : itemKindAt(e, deeper, nameKeyAt(em, locals), em.functions));
// Calculates or compares where a decimal may be: `at` says it as BITS does, x and y are the sides
// just pushed, each with its kind. 0: these are whole numbers, or nobody knows better; 1: both are
// decimals now; 2: the machine looked and did it. `check` is told of a side nothing is known of.
function decimalSides(em, at, [x, kx], [y, ky], locals, check = () => {}) {
  if ([kx, ky].some((k) => k !== 'int' && k !== 'float')) return 0;
  if (kx === 'float' && ky === 'float') return 1;
  const may = (e, k) => (k === 'int' ? mayBe(e, anyHere(em, locals), em.functions) : 0), some = may(x, kx) | may(y, ky);
  const looks = () => { em.emit(OP.BITS); em.emit(at); return 2; };
  if (kx === 'int' && ky === 'int') return some & BIT.FLOAT ? looks() : 0;
  // One is a decimal: the other becomes one, unless there may be texts to join or compare.
  const other = kx === 'float' ? y : x, sure = !some && isSureNumber(other, (n) => em.keyOf(n, locals), em.functions._keyFacts);
  if (!some && !sure) check(other);
  if (em.tells && !sure) other.look = true;
  if ((at === 14 && some & BIT.TEXT) || (at === 20 && (some & BIT.TEXT || (!some && !sure)))) return looks();
  toDecimal(em, sure ? 0 : BIT.FLOAT, kx === 'float' ? 0 : 1);
  return 1;
}
// The same for an item of a tome: `kind` is what tomeItemKind says. In a tome that has
// no program-wide name that is a text in doubt, and here more is known. A tome of kind
// 'tome' has no texts for sure, but what may be one.
function inOwnTome(e, tk, base, kind, look, functions) {
  const found = kind === 'mix' ? undefined : look();
  const known = tk === 'tome' || (tk === 'tomestr' && kind === 'str' && base === null) || SEVERAL[found] & BIT.FLOAT || (kind === 'str' && found === 'float') ? found : undefined;
  if (known) return readItem(e, known === 'doubt' && tk === 'tomestr' ? 'any' : known, functions);
  functions._keyFacts.either.delete(e);
  return kind;
}
// The kind of the items of a list of kind `tk`, of which Texts found `known`.
const listItem = (tk, known) => (itemKind(tk) === 'int' || SEVERAL[known] & BIT.FLOAT ? known : itemKind(tk));
// An item was read by `e`: its kind, 'int' with a note when it may be of several.
function readItem(e, kind, functions) {
  noteEither(e, SEVERAL[kind], functions._keyFacts);
  return kind === 'str' || kind === 'float' ? kind : 'int';
}
function emitStoreName(name, em, locals, kind) {
  anyHere(em, locals).delete(name);
  scopeTypes(locals, em).set(name, locals ? localKind(kind) : kind);
  if (locals && locals.has(name)) { em.emit(OP.STORE_LOC); em.emit(locals.get(name)); }
  else { em.emit(OP.STORE); em.emit(em.globalSlot(name)); }
}


// Push `e` and return its kind. An item of kind 'mix' (tomeItemKind) is pushed
// as its plain value, with the kind it would have had without the pairs,
// unless the caller asks for the pair (emitMixed).
// A whole number written in the program. Past the i32 range all 64 bits are kept
// (wrapping like the VM's arithmetic): PUSH_I64 with eight little-endian bytes.
function emitWhole(v, em) {
  const w = BigInt.asIntN(64, v);
  if (w >= -0x80000000n && w <= 0x7FFFFFFFn) { em.emit(OP.PUSH_I32); em.emitI32(Number(w)); return; }
  em.emit(OP.PUSH_I64);
  for (let i = 0n; i < 64n; i += 8n) em.emit(Number((w >> i) & 0xFFn));
}

function emitExpr(e, em, locals) {
  const kind = emitMixed(e, em, locals);
  if (kind !== 'mix') return kind;
  const plain = em.plainKind;
  mark(em, e, { raw: true });
  emitHelper('_mix_raw', 1, em);
  return plain;
}
const mark = (em, node, what) => em.marks.set(node, { ...em.marks.get(node), ...what });
// Push `e` for a name that holds pairs: `box` turns any other value into one.
function emitBoxed(node, kind, em) {
  if (kind === 'mix') return em.plainKind;
  const code = mixCode(kind, true);
  mark(em, node, { box: code });
  em.emit(OP.PUSH_I32); em.emitI32(code);
  em.emit(OP.PUSH_I32); em.emitI32(0);
  emitHelper('_mix_pair', 3, em);
  return kind;
}
const emitCode = (n, em) => { em.emit(OP.PUSH_I32); em.emitI32(n); };
const codeOf = (e, kind, em, locals) => mixCode(kind, isNoText(e, (n) => em.keyOf(n, locals), em.functions._keyFacts));
// Push `e`, about to be put into a list or tome: as a pair only when the kinds
// of what is put away are noted.
function emitToKeep(e, em, locals) {
  const kind = emitMixed(e, em, locals);
  if (kind !== 'mix' || em.functions._keyFacts.notes) return kind;
  mark(em, e, { raw: true });
  emitHelper('_mix_raw', 1, em);
  return kind;
}
// A tome and a key are pushed: make the item, of kind 'mix', of them.
function emitItem(e, facts, em) {
  const { how, plainKind } = facts;
  if (how === 'inside') {
    mark(em, e, { op: 'inside', name: facts.insideOf });
    emitHelper('_mix_inside_' + facts.insideOf, 2, em);
    em.plainKind = plainKind;
    return;
  }
  mark(em, e, { op: how === 'item' ? 'item' : 'held', how: how === 'held' ? 1 : 0 });
  if (how === 'item') emitHelper('_mix_item', 2, em);
  else { emitCode(how === 'held' ? 1 : 0, em); emitHelper('_mix_held', 3, em); }
  em.plainKind = plainKind;
}
// `set name[key] to value` or `set name.key to value` (`key` null: only known at
// run time): note the kind of what goes in? `isTome`: it certainly is one.
function keepsNote(key, isTome, kind, grows, facts) {
  if (!facts.notes || !(isTome || key !== null)) return false;
  return facts.mixAny || (key === null ? facts.mixKeys.size > 0 : facts.mixKeys.has(key)) || (kind === 'mix' && !grows);
}
// `set n to _num(n)`: only says what a parameter is, so nothing is written for it.
const isNumberMark = (s) => s.expr.k === 'call' && s.expr.name === '_num' && s.expr.args[0]?.k === 'ident' && s.expr.args[0].name === s.name;
const holdsPairs = (name, em, locals) => em.functions._keyFacts.pairs.has(em.keyOf(name, locals));
const emitHelper = (name, n, em) => emitUserCall(name, n, em.functions.get(name), em);
function emitUserCall(name, n, info, em) {
  if (em.farFns.has(name)) {
    // Beyond CALL's 16-bit reach: push the target and call indirectly.
    em.emit(OP.PUSH_I32);
    info.refSites.push(em.here());
    em.emitI32(0);
    em.emit(OP.CALLV);
    em.emit(n);
    return;
  }
  em.emit(OP.CALL);
  info.patchSites.push(em.here());
  em.emitU16(0);            // target placeholder — patched at end
  em.emit(n);
}
// What the helpers are told about a side of `+` or `is`.
const mixCode = (kind, noText) => (kind === 'mix' ? 3 : kind === 'str' ? 1 : kind === 'float' ? 2 : kind !== 'int' || noText ? 0 : 4);
const plainSum = (l, r) => (l === 'str' || r === 'str' ? 'str' : l === 'float' && r === 'float' ? 'float' : 'int');
const usesMix = (op) => op === '+' || op === 'is' || op === 'isnot';

function emitMixed(e, em, locals) {
  const kind = emitAny(e, em, locals);
  if (em.tells) tellKind(e, kind, em, locals);
  return kind;
}
// For the native generator, which reads the same tree: what was found here about a
// name, an item or a result goes into its node as `found`, 'str', 'float', 'any' (a text
// or something else), 'dec' (a decimal or something else that is no text), 'all' (any of
// these), 'int' (a parameter that gets no text) or 'whole' (an item that is
// no text and no decimal, whatever else is in the same tome). The library's own
// functions see to that themselves. `look`: a decimal is needed, and nobody knows whether it
// is one; `asDecimal`: this whole number becomes one.
function tellKind(e, kind, em, locals) {
  if (!['ident', 'index', 'field', 'call', 'callv', 'mcall', 'bin', 'un'].includes(e.k)) return;
  delete e.found;
  if (em.curFn && seesItself(em.curFn)) return;
  const item = ['index', 'field', 'callv', 'mcall'].includes(e.k);
  if (e.k === 'call' && DECIMAL_CALLS[e.name] && kind === 'float') { e.found = 'float'; return; }
  const several = kind === 'int' && mayBe(e, anyHere(em, locals), em.functions);
  if (several) e.found = several === BIT.TEXT ? 'any' : several & BIT.TEXT ? 'all' : 'dec';
  else if (item && isWhole(e, em, locals)) e.found = 'whole';   // before 'str', which can be a guess
  // (for the parameters of a function that is called by its name the native generator has its own way)
  else if ((item || (e.k === 'ident' && locals && (em.caught.get(locals)?.keys.has(e.name) || (em.functions.get(em.scopes.get(locals))?.byValue && em.curParams?.has(e.name))))) && (kind === 'str' || kind === 'float')) e.found = kind;
  else if (e.k === 'ident' && kind === 'int' && locals && em.scopes.get(locals) && em.curParams?.has(e.name)) e.found = 'int';
}
// Whether all that can ever be there is known, if only that nothing is.
function isFollowed(e, em, locals) {
  if (e.k === 'bin' && (ARITHMETIC.has(e.op) || e.op === '%')) return [e.l, e.r].every((x) => isFollowed(x, em, locals) || !untypedValue(x, em, locals));
  const at = placeOf(e, nameKeyAt(em, locals), em.functions), unseen = em.functions._keyFacts.unseen;
  return !!at && !!unseen && at[1] < 3 && !unseen.has(at.join('#')) && !unseen.has(at[0] + '#all');
}
function isWhole(e, em, locals) {
  const at = placeOf(e, nameKeyAt(em, locals), em.functions);
  return !!at && !!em.functions._keyFacts.whole?.has(at.join('#'));
}
function emitAny(e, em, locals) {
  switch (e.k) {
    case 'num':   emitWhole(e.big ?? BigInt(e.v), em); return 'int';
    case 'fnum':  em.emit(OP.PUSH_F64); em.emitF64(e.v); return 'float';
    case 'str':   em.emit(OP.PUSH_STR); { const off = em.intern(e.v); em.emit(off & 0xff); em.emit((off >> 8) & 0xff); } return 'str';
    case 'ident': {
      const t = kindOfName(e.name, em, locals);
      emitLoadName(e.name, em, locals);
      noteEither(e, decimalOrElse(t, nameKeyAt(em, locals)(e.name), em.keyOf(e.name, locals), em.functions._keyFacts), em.functions._keyFacts);
      if (!holdsPairs(e.name, em, locals)) return t;
      em.plainKind = t;
      return 'mix';
    }
    case 'un':
      if (e.op === '-') {
        em.emit(OP.PUSH_I32); em.emitI32(0);
        // A decimal is negated itself; adding the 0 below, which is there before
        // the kind of what follows is known, then leaves it as it is.
        const kind = emitExpr(e.x, em, locals), what = kind === 'int' ? mayBe(e.x, anyHere(em, locals), em.functions) & BIT.FLOAT : 0;
        noteEither(e, what, em.functions._keyFacts);
        if (kind === 'float') { em.emit(OP.FNEG); em.emit(OP.ADD); return 'float'; }
        if (what) { em.emit(OP.BITS); em.emit(15); return 'int'; }
        em.emit(OP.SUB);
        return 'int';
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
        noteEither(e, 0, em.functions._keyFacts);
        if (!em.functions.has('list_concat_two')) throw new SdevError('joining lists with + needs use "lang/stdlib/v2/list.sdev"', e.line ?? 0);
        emitExpr({ k: 'call', name: 'list_concat_two', args: [e.l, e.r], noCoerce: true }, em, locals);
        return 'int';
      }
      const side = usesMix(e.op) ? emitMixed : emitExpr;
      const lk = side(e.l, em, locals);
      const lp = lk === 'mix' ? em.plainKind : lk;
      const rk = side(e.r, em, locals);
      const rp = rk === 'mix' ? em.plainKind : rk;
      if (lk === 'mix' || rk === 'mix') {
        const [ka, kb] = [[e.l, lk], [e.r, rk]].map(([x, k]) =>
          mixCode(k, isNoText(x, (n) => em.keyOf(n, locals), em.functions._keyFacts)));
        for (const code of [ka, kb]) { em.emit(OP.PUSH_I32); em.emitI32(code); }
        const text = e.op === '+' && (lk === 'str' || rk === 'str');
        mark(em, e, { op: e.op === '+' ? 'add' : 'is', ka, kb, not: e.op === 'isnot', text });
        emitHelper(e.op === '+' ? '_mix_add' : '_mix_is', 4, em);
        noteEither(e, 0, em.functions._keyFacts);
        if (e.op === 'isnot') em.emit(OP.NOT);
        if (e.op !== '+') return 'int';
        if (text) { emitHelper('_mix_text', 1, em); return 'str'; }
        em.plainKind = plainSum(lp, rp);
        return 'mix';
      }
      const [lm, rm] = [[e.l, lk], [e.r, rk]].map(([x, k]) => (k === 'int' ? mayBe(x, anyHere(em, locals), em.functions) : 0));
      const calc = calcKind(e, lk, rk, lm, rm, em.functions._keyFacts);
      // Promote `+` to STRCAT when either operand is a string literal.
      if (e.op === '+' && (lk === 'str' || rk === 'str')) { sidesToText(em, e, lk, rk, locals); em.emit(OP.STRCAT); return 'str'; }
      // Against a whole number (`t["gone"] is 0`) there is no text to compare.
      const either = lk === 'int' && rk === 'int' && lm | rm && !((lm | rm) & BIT.FLOAT);
      if ((e.op === 'is' || e.op === 'isnot') && (lk === 'str' || rk === 'str' || either) && !isIntLiteral(e.l) && !isIntLiteral(e.r)) {
        decimalsToText(em, lk, rk);
        em.emit(OP.STREQ);
        if (e.op === 'isnot') em.emit(OP.NOT);
        return 'int';
      }
      // Float arithmetic on a value whose kind the compiler cannot see (a
      // parameter, a list or tome item, a function's result) would run the
      // int opcode on a float box: reject it instead of computing garbage.
      const at = DECIMAL_OPS[e.op];
      const how = at ? decimalSides(em, at, [e.l, lk], [e.r, rk], locals, (other) => {
        // What nobody knows is looked at when the program runs. But `+` may have to join texts.
        const what = e.op === '+' && em.checkFloats && !isFollowed(other, em, locals) && untypedValue(other, em, locals);
        if (what) throw new SdevError(`float arithmetic on ${what}: the compiler only knows a value is a float when it comes from a float literal or a float builtin such as i2f`, e.line ?? em.curLine ?? 0);
      }) : 0;
      if (how) {
        if (how === 1) { if (at === 21) { em.emit(OP.BITS); em.emit(at); } else em.emit({ 14: OP.FADD, 15: OP.FSUB, 16: OP.FMUL, 17: OP.FDIV, 18: OP.FLT, 19: OP.FGT, 20: OP.FEQ, 26: OP.FLE, 27: OP.FGE }[at]); }
        if (e.op === 'isnot') em.emit(OP.NOT);
        return calc;
      }
      // Both may be a text: the machine joins or adds.
      if (e.op === '+' && lk === 'int' && rk === 'int' && lm && rm) {
        em.emit(OP.BITS); em.emit(13);
        return 'int';
      }
      switch (e.op) {
        case '+': em.emit(OP.ADD); return calc;
        case '-': em.emit(OP.SUB); return calc;
        case '*': em.emit(OP.MUL); return calc;
        case '/': em.emit(OP.DIV); return calc;
        case '%': em.emit(OP.MOD); return calc;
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
      // A literal whose items are all floats is a float list, so its items
      // read back as floats, and likewise for strings (mirrors
      // lang/compiler/codegen.sdev).
      let allFloat = e.items.length > 0, allStr = allFloat;
      const codes = [];
      for (const it of e.items) {
        let k = emitToKeep(it, em, locals);
        codes.push(codeOf(it, k, em, locals));
        if (k === 'mix') k = em.plainKind;
        if (k !== 'float') allFloat = false;
        if (k !== 'str') allStr = false;
      }
      em.emit(OP.NEWLIST); em.emitU16(e.items.length);
      if (!codes.includes(3)) return allFloat ? 'listfloat' : allStr ? 'listtxt' : 'int';
      const known = !codes.includes(4);
      if (em.functions._keyFacts.notes) {
        const settle = [];
        codes.forEach((code, i) => {
          if (code !== 3 && (!known || code === 1)) return;
          settle.push([i, code]);
          emitCode(i, em); emitCode(code, em);
          emitHelper('_mix_settle', 3, em);
        });
        mark(em, e, { op: 'list', settle });
      }
      return !known ? 'int' : codes.some((code) => code === 0 || code === 2) ? 'listany' : 'listmix';
    }
    case 'tome': {
      if (e.pairs.length > 0xffff) throw new SdevError('tome literal too large', 0);
      em.emit(OP.TNEW); em.emitU16(e.pairs.length);
      let vk = 'int';
      const keep = new Set(), codes = [];
      let allFloat = e.pairs.length > 0;
      for (const pr of e.pairs) {
        emitExpr(pr.key, em, locals);
        const k = emitToKeep(pr.val, em, locals);
        if (k === 'str' || k === 'mix') vk = 'str';
        if (k !== 'float') allFloat = false;
        const code = codeOf(pr.val, k, em, locals);
        codes.push(code);
        const facts = em.functions._keyFacts;
        if (facts.notes && (k === 'mix' || (pr.key.k === 'str' && facts.mixKeys.has(pr.key.v)))) {
          keep.add(pr);
          emitCode(code, em);
          emitHelper('_mix_keep', 4, em);
        } else em.emit(OP.TSET);
      }
      if (keep.size) mark(em, e, { op: 'tome', keep, codes });
      return vk === 'str' ? 'tomestr' : allFloat ? 'tomefloat' : 'tome';
    }
    case 'index': {
      const tk = emitExpr(e.target, em, locals);
      const ik = emitExpr(e.idx, em, locals);
      if (isTomeKind(tk)) {
        const base = e.target.k === 'ident' && !ownerScope(e.target.name, locals) ? e.target.name : null;
        const facts = em.functions._keyFacts;
        const kind = inOwnTome(e, tk, base, tomeItemKind(e, tk, base, facts, em.globalKinds.get(base),
          () => ik === 'int' && isNoText(e.idx, (n) => em.keyOf(n, locals), facts)), () => itemHere(e, 0, em, locals), em.functions);
        if (kind === 'mix') {
          emitItem(e, facts, em);
          return kind;
        }
        em.emit(OP.TGET);
        if (tk === 'tomeany' && kind !== 'int') mark(em, e, { kind });
        return kind;
      }
      if (isMixList(tk)) {
        mark(em, e, { op: 'slot' });
        emitHelper('_mix_slot', 2, em);
        em.plainKind = itemKind(tk);
        return 'mix';
      }
      em.emit(OP.LGET);
      return readItem(e, listItem(tk, itemHere(e, 0, em, locals)), em.functions);
    }
    // Milestone 5x: closure — captures are loaded in the *enclosing* scope,
    // the body is emitted inline behind a JMP, then CLOSURE boxes the pair.
    case 'lambda': {
      for (const c of e.caps) emitLoadName(c, em, locals);
      em.emit(OP.JMP); const overPos = em.placeholder16(); const afterOver = em.here();
      const bodyOff = em.here();
      const lLocals = new Map(), outside = nameKeyAt(em, locals);
      em.caught.set(lLocals, caughtKeys(e, outside, em.functions));
      for (const n of e.params) if (!lLocals.has(n)) lLocals.set(n, lLocals.size);
      for (const n of e.caps)   if (!lLocals.has(n)) lLocals.set(n, lLocals.size);
      const fixed = lLocals.size;
      collectSets(e.body, lLocals);
      if (!em.curFn || !seesItself(em.curFn)) closureKinds(em.caught.get(lLocals), em.functions, scopeTypes(lLocals, em), anyNames(lLocals));
      const extra = lLocals.size - fixed;
      if (extra > 0) { em.emit(OP.ENTER); em.emit(extra); }
      const savedParams = em.curParams;
      const savedRet = em.curRet, savedPairs = em.curPairs;
      em.curParams = new Set(e.params);
      em.curRet = null;
      em.curPairs = false;
      const savedTries = em.tries;
      em.tries = 0;
      for (const s of e.body) emitStmt(s, em, lLocals);
      em.tries = savedTries;
      em.curParams = savedParams;
      em.curRet = savedRet;
      em.curPairs = savedPairs;
      em.emit(OP.PUSH_I32); em.emitI32(0); em.emit(OP.RET);
      em.patchI16(overPos, em.here() - afterOver);
      if (bodyOff > CALL_REACH) { em.emit(OP.CLOSURE_FAR); em.emitI32(bodyOff); } else { em.emit(OP.CLOSURE); em.emitU16(bodyOff); }
      em.emit(e.caps.length);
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
      return readItem(e, itemHere(e, 0, em, locals), em.functions);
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
      return calledKind(e, () => (em.curFn && seesItself(em.curFn) ? undefined : itemHere(e, 0, em, locals)), em.functions);
    }
    // Milestone 5w: function value — PUSH_I32 with the callee's code offset.
    case 'ref': {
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
      return calledKind(e, () => (em.curFn && seesItself(em.curFn) ? undefined : itemHere(e, 0, em, locals)), em.functions);
    }
    case 'call': {
      const bi = BUILTINS[e.name];
      if (bi) {
        if (e.args.length !== bi.arity) throw new SdevError(`${e.name}: expected ${bi.arity} args, got ${e.args.length}`, e.line ?? 0);
        let argKind = 'int';
        const at = DECIMAL_CALLS[e.name], kinds = [];
        const isText = e.name === 'str' || e.name === 'text';
        if (e.name === 'fneg' && e.args[0].k === 'call' && e.args[0].name === 'fneg') e.args[0].twice = true;
        e.args.forEach((a, i) => {
          argKind = (isText || TEXT_ARGS[e.name]?.includes(i) ? emitMixed : emitExpr)(a, em, locals);
          kinds.push(argKind);
          if (argKind === 'float' && (isText || (TEXT_ARGS[e.name]?.includes(i) && bi.ret !== 'float' && e.name !== 'int'))) {
            decimalsToText(em, null, argKind);
            argKind = 'str';
          }
          if (argKind === 'int' && TEXT_ARGS[e.name]?.includes(i) && e.name !== 'int' && e.name !== 'num'
            && isSureNumber(a, (n) => em.keyOf(n, locals), em.functions._keyFacts)) {
            em.emit(OP.I2S);
            argKind = 'str';
          }
          const several = argKind === 'int' ? mayBe(a, anyHere(em, locals), em.functions) : 0;
          if (several && (isText || (TEXT_ARGS[e.name]?.includes(i) && ((e.name !== 'int' && e.name !== 'num') || several === (BIT.TEXT | BIT.FLOAT))))) {
            eitherToText(em, several);
            argKind = 'str';
          } else if (argKind === 'int' && ((DECIMAL_ARGS[e.name] > i && !(em.curFn && seesItself(em.curFn))) || ((e.name === 'num' || e.name === 'int' || e.name === 'i2f') && several & BIT.FLOAT))) {
            // `fneg(fneg(x))` says that x is a decimal, whatever is known of it; else the machine looks
            if (!e.twice) {
              toDecimal(em, isIntLiteral(a) ? 0 : BIT.FLOAT);
              if (em.tells) a.look = true;
            }
            argKind = 'float';
          }
          if (argKind !== 'mix' || isText) return;
          mark(em, a, { asText: true });
          emitHelper('_mix_text', 1, em);
          argKind = 'str';
        });
        if (at) {
          const items = at === 25 ? itemHere(e.args[0], 1, em, locals) : undefined;
          const mays = e.args.map((a, i) => (kinds[i] === 'int' ? mayBe(a, anyHere(em, locals), em.functions) : 0));
          const kind = callKind(e, kinds, mays, items, em.functions._keyFacts);
          const how = at < 24 ? decimalSides(em, at, [e.args[0], kinds[0]], [e.args[1], kinds[1]], locals)
            : kind === 'float' ? 1 : em.functions._keyFacts.either.has(e) ? 2 : 0;
          if (!how) bi.emit(em);
          else if (at === 24 && how === 1) em.emit(OP.FABS);
          else if (at < 24) { if (how === 1) { em.emit(OP.BITS); em.emit(at); } }
          else {
            em.emit(OP.PUSH_I32); em.emitI32(0);
            em.emit(OP.BITS); em.emit(at);
            if (how === 1) toDecimal(em, BIT.FLOAT);     // an empty list has the sum 0
          }
          return kind;
        }
        if (argKind === 'mix') { mark(em, e, { op: 'text' }); emitHelper('_mix_text', 1, em); return 'str'; }
        // `int` and `num` read a text. What is a number or decimal already must
        // not be taken for the place of one; codegen.sdev's emit_call does the same.
        if (e.name === 'int' || e.name === 'num') {
          if (argKind === 'float') { if (e.name === 'int') em.emit(OP.F2I); return bi.ret; }
          if (argKind === 'int' && isNoText(e.args[0], (n) => em.keyOf(n, locals), em.functions._keyFacts)) {
            if (e.name === 'num') em.emit(OP.I2F);
            return bi.ret;
          }
        }
        if (e.name === 'i2f' && argKind === 'float') return bi.ret;
        // Strings already carry their text; do not format their numeric address.
        if (!(isText && argKind === 'str')) bi.emit(em);
        // `values(t)` mirrors the tome's value kind onto the produced list.
        if (e.name === 'values') return argKind === 'tomestr' ? 'liststr' : argKind === 'tomefloat' ? 'listfloat' : 'int';
        return bi.ret;
      }
      const info = em.functions.get(e.name);
      if (!info && em.functions._foreign(e.name)) {
        for (const a of e.args) emitExpr(a, em, locals);
        return em.functions._foreign(e.name);
      }
      if (!info) throw new SdevError(`unknown function ${e.name}`, e.line ?? 0);
      if (e.args.length !== info.arity) throw new SdevError(`${e.name}: expected ${info.arity} args, got ${e.args.length}`, e.line ?? 0);
      e.args.forEach((a, i) => {
        const k = emitExpr(a, em, locals);
        // A whole number passed to a float parameter becomes a float here.
        const asDecimal = !e.noCoerce && k === 'int' && info.paramKinds[i] === 'float';
        if (asDecimal) em.emit(OP.I2F);
        if (em.tells) a.asDecimal = asDecimal;
      });
      emitUserCall(e.name, e.args.length, info, em);
      if (!em.functions._keyFacts.pairs.has(returnKey(e.name))) return info.retType || 'int';
      em.plainKind = info.retType || 'int';
      return 'mix';
    }
  }
  throw new SdevError(`bootstrap: cannot compile ${e.k}`, 0);
}

// ---- Return-type inference (pre-emit pass) --------------------------------
// Mirrors emitExpr's type rules without emitting code. Runs to fixed point
// so mutually-recursive string-returning functions converge.

// A whole-number literal, possibly negated (`true` / `false` / `nothing`
// parse as literals too). The self-hosted codegen's `span_is_int` reads
// the same shape off the tokens.
function isIntLiteral(e) {
  if (!e) return true;
  if (e.k === 'num') return true;
  return e.k === 'un' && e.op === '-' && isIntLiteral(e.x);
}

// Whether nothing runs past the end of `body`.
function endsAlways(body) {
  const s = body.at(-1);
  if (s?.k === 'if') return !!s.else_ && endsAlways(s.then_) && endsAlways(s.else_);
  if (s?.k === 'attempt') return endsAlways(s.body) && endsAlways(s.rescue_);
  return s?.k === 'return' || s?.k === 'throw';
}

// What a function's returns look like: `str` (some return is a string),
// `fl` (some return is a float), `other` (some return is neither a float
// nor a whole-number literal).
function inferReturnTypeOf(func, fnTypes, sink) {
  const localTypes = new Map();
  const pk = fnTypes.get(func.name)?.paramKinds;
  declareLocals(func.body, localTypes);
  localTypes.scope = func.name;
  localTypes.params = new Set(func.params);
  func.params.forEach((p, i) => {
    localTypes.set(p, pk?.[i] ?? 'int');
    if (fnTypes.get(func.name)?.paramAny[i]) anyNames(localTypes).set(p, fnTypes.get(func.name).paramAny[i]);
  });
  localTypes.by = func.name;
  localTypes.nodes = new Map(func.params.map((p, i) => [p, fnTypes._texts?.param(func.name, i)]));
  func.params.forEach((p, i) => {
    const from = fnTypes._texts?.param(func.name, i);
    if (from) giveTo(nameNode(p, localTypes, fnTypes), from, fnTypes._texts.kid(from), localTypes, fnTypes);
  });
  const acc = {};
  // One that only runs off its end hands back 0.
  fnTypes._onNumber?.(returnKey(func.name), true);
  inferBody(func.body, localTypes, fnTypes, sink, acc);
  // Running off the end hands back 0.
  if (!endsAlways(func.body)) {
    fnTypes._onBox?.(returnKey(func.name), false, true, true, 'int');
    if (fnTypes._texts) giveTo(fnTypes._texts.result(func.name), OTHER, NO_ITEMS, localTypes, fnTypes);
  }
  return acc;
}

// Inference scopes map a name to its kind. The top level's has `onSet`; a
// function's or closure's lists all of its locals from the start, so any
// other name in it is program-wide, and `outer` is the top level's when the
// closure is made there. The lookup mirrors `kindOfName`.
function declareLocals(body, localTypes) {
  const names = new Map();
  collectSets(body, names);
  for (const n of names.keys()) if (!localTypes.has(n)) localTypes.set(n, 'int');
}
function inferName(name, localTypes, fnTypes) {
  const own = localTypes.has(name) && !localTypes.onSet, top = localTypes.onSet ? localTypes : localTypes.outer;
  const kind = own ? localTypes.get(name) : programWideKind(top?.get(name) || 'int', fnTypes._globalKinds?.get(name), !localTypes.onSet);
  return severalIn(name, kind, localTypes, fnTypes) ? 'int' : kind;
}
const severalIn = (name, kind, localTypes, fnTypes) => (localTypes.by !== undefined && seesItself(localTypes.by) ? 0
  : decimalOrElse(kind, nameKeyIn(localTypes)(name), keyIn(localTypes)(name), fnTypes._keyFacts));
// `name` gets a value: may it hold pairs, and is this one an item of kind
// 'mix'? Not when anything is done with it but reading it whole.
function noteBox(name, mix, ok, localTypes, fnTypes, noText = false, kind = 'mix', soft = false) {
  const isLocal = isLocalIn(localTypes)(name);
  if (!fnTypes._onBox || (isLocal && (localTypes.scope === undefined || localTypes.params.has(name)))) return;
  fnTypes._onBox(keyIn(localTypes)(name), mix, ok, noText, kind, soft);
}
// The plain value of a soft kind stays untyped where pairs are kept or not all
// is known (`key` undefined: nobody looked).
const staysOpen = (key, facts) => key === undefined || facts.soft.has(key) || facts.pairs.has(key);
const knownKind = (kind, noText) => kind === 'str' || kind === 'float' || (kind === 'int' && noText);
function inferSet(name, kind, localTypes, items = 0, noText = false) {
  anyNames(localTypes).delete(name);
  localTypes.nodes?.delete(name);
  localTypes.set(name, localTypes.onSet ? kind : localKind(kind));
  localTypes.onSet?.(name, kind, items, noText);
}
// True when the value of `e` is certainly a number (or at least no text or
// decimal): see isSureNumber.
function isNumberValue(e, localTypes, fnTypes) {
  const kind = inferMixed(e, localTypes, fnTypes);
  if (kind === 'mix' || kind === 'str' || kind === 'float') return false;
  return kind !== 'int' || isSureNumber(e, keyIn(localTypes), fnTypes._keyFacts);
}
const haveNumbers = (e, localTypes, fnTypes) => areNumbers(e, (x) => isNumberValue(x, localTypes, fnTypes), keyIn(localTypes), fnTypes._keyFacts);
// `name` gets a value; one of a closure is not followed.
const noteNumber = (name, isNumber, localTypes, fnTypes) => fnTypes._onNumber?.(keyIn(localTypes)(name), isNumber);
const isLocalIn = (localTypes) => (name) => !localTypes.onSet && localTypes.has(name);
const keyIn = (localTypes) => (name) => boxKey(name, isLocalIn(localTypes)(name) ? localTypes.scope : '');
// `value` is put into a list or tome under `key`; see em.functions._onKey.
function inferPut(key, value, base, localTypes, fnTypes) {
  // `set t[k] to t[k] + 1` leaves the kind of the item as it is.
  if (base && key.k === 'ident' && growsItem(value, base, key.name)) return;
  if (localTypes.scope?.startsWith('_mix_')) return;   // they see to it themselves
  const isLocal = isLocalIn(localTypes);
  const noText = (e) => isNoText(e, keyIn(localTypes), fnTypes._keyFacts);
  const isNumber = key.k !== 'str' && inferExpr(key, localTypes, fnTypes) === 'int' && noText(key);
  const mix = (!base || key.k === 'str' || isTomeKind(inferName(base, localTypes, fnTypes))) && inferMixed(value, localTypes, fnTypes) === 'mix';
  fnTypes._onKey?.(key, isNumber, mix ? 'mix' : putKind(value, localTypes, fnTypes), noText(value), base && !isLocal(base) ? base : null);
}
// The kind of a value put away without a note.
const putKind = (value, localTypes, fnTypes) => (inferMixed(value, localTypes, fnTypes) === 'mix' ? 'str' : inferExpr(value, localTypes, fnTypes));
// `e` is `base[key]` with numbers added.
function growsItem(e, base, key) {
  const onlyNumbers = (x) => x.k === 'num' || (x.k === 'bin' && x.op === '+' && onlyNumbers(x.l) && onlyNumbers(x.r));
  if (e.k === 'bin') return e.op === '+' && growsItem(e.l, base, key) && onlyNumbers(e.r);
  return e.k === 'index' && e.target.k === 'ident' && e.target.name === base && e.idx.k === 'ident' && e.idx.name === key;
}
// What a list or tome expression holds, as SAW bits (0 = nothing yet). The
// self-hosted compiler keeps the same in `expr_items`.
function inferItems(e, localTypes, fnTypes) {
  const all = (xs) => xs.reduce((bits, x) => bits | itemBit(inferMixed(x, localTypes, fnTypes), isNoText(x, keyIn(localTypes), fnTypes._keyFacts)), 0);
  if (e.k === 'list') return all(e.items);
  if (e.k === 'tome') return all(e.pairs.map(p => p.val));
  if (e.k === 'call' && (e.name === 'split' || e.name === 'keys')) return SAW.STR_ITEM;
  if (e.k === 'call' && e.name === 'values' && e.args[0]) return inferItems(e.args[0], localTypes, fnTypes);
  if (e.k === 'ident' && (localTypes.onSet || !localTypes.has(e.name))) {
    const k = fnTypes._globalKinds?.get(e.name);
    if (k === 'listany') return SAW.MIX_ITEM | SAW.NUMBER_ITEM;
    if (k === 'listmix' || k === 'tomemix') return SAW.MIX_ITEM;
    if (k === 'liststr' || k === 'tomestr') return SAW.STR_ITEM;
    if (k === 'listfloat' || k === 'tomefloat') return SAW.FLOAT_ITEM;
  }
  return SAW.OTHER_ITEM;
}

// The node of the value `e` of kind `kind`, or what it is if that is known.
// `localTypes.nodes` has those of names set from one (not in a closure).
function textNode(e, kind, localTypes, fnTypes) {
  const texts = fnTypes._texts;
  if (kind === 'mix') {
    // it may be a decimal as well, if one is ever put there
    const node = newNode(EITHER.b);
    texts.give(textNode(e, 'int', localTypes, fnTypes), node);
    return node;
  }
  if (kind === 'str') return TEXT;
  if (kind === 'float') return FLOAT;
  if (kind !== 'int') return OTHER;
  if (e.k === 'ident' && localTypes.nodes?.has(e.name)) return localTypes.nodes.get(e.name);
  if (e.k === 'call' && !BUILTINS[e.name] && fnTypes.has(e.name)) return texts.result(e.name);
  if (e.k === 'callv' || e.k === 'mcall') { const at = placeOf(e, undefined, fnTypes); return at ? texts.at(at[0]) : UNKNOWN; }
  if (e.k === 'ident' && severalIn(e.name, kind, localTypes, fnTypes)) return nameNode(e.name, localTypes, fnTypes);
  if (e.k === 'bin' && ARITHMETIC.has(e.op)) {
    const side = (x) => { const k = inferMixed(x, localTypes, fnTypes); return textNode(x, k === 'float' ? k : 'int', localTypes, fnTypes); };
    return texts.sum(side(e.l), side(e.r), e.op !== '+');
  }
  if (e.k === 'un' && e.op === '-') return texts.sum(textNode(e.x, 'int', localTypes, fnTypes), OTHER, true);
  if (e.k === 'call' && DECIMAL_CALLS[e.name] && e.args.length === BUILTINS[e.name].arity) {
    const side = (x) => { const k = inferExpr(x, localTypes, fnTypes); return textNode(x, k === 'float' ? k : 'int', localTypes, fnTypes); };
    if (e.name !== 'sum') return texts.sum(side(e.args[0]), e.args[1] ? side(e.args[1]) : OTHER, true);
    const items = itemsNode(e.args[0], localTypes, fnTypes);
    return items === NO_ITEMS ? OTHER : texts.sum(items, OTHER, true);
  }
  if (e.k === 'field' || (e.k === 'index' && e.idx.k === 'str')) return texts.at('k:' + (e.k === 'field' ? e.name : e.idx.v));
  if (e.k === 'index') {
    const items = itemsNode(e.target, localTypes, fnTypes);
    return items === NO_ITEMS ? OTHER : items;
  }
  const what = mayBe(e, anyNames(localTypes), fnTypes);
  if (what & BIT.FLOAT) return newNode(what | BIT.OTHER);
  return what ? EITHER : e.k === 'call' && (e.name === '_task' || !BUILTINS[e.name]) ? UNKNOWN : OTHER;
}
// The node of all values `name` ever holds.
function nameNode(name, localTypes, fnTypes) {
  const key = nameKeyIn(localTypes)(name);
  return key.startsWith('n: ') && !fnTypes._topNames.has(name) ? NO_ITEMS : fnTypes._texts.at(key);   // nowhere set
}
const nameKeyIn = (localTypes) => (name) => (localTypes.onSet || !localTypes.has(name) ? 'n: ' + name
  : localTypes.scope !== undefined ? `n:${localTypes.scope} ${name}` : localTypes.caught.of(name));
// The node of the items of the list or tome `e`.
function itemsNode(e, localTypes, fnTypes) {
  const texts = fnTypes._texts;
  switch (e.k) {
    case 'ident': { const node = nameNode(e.name, localTypes, fnTypes); return isOpenNode(node) || node === UNKNOWN ? texts.kid(node) : NO_ITEMS; }
    case 'field': return texts.kid(texts.at('k:' + e.name));
    case 'index': return texts.kid(e.idx.k === 'str' ? texts.at('k:' + e.idx.v) : itemsNode(e.target, localTypes, fnTypes));
    case 'list': case 'tome': {
      let node = texts.written.get(e);
      if (!node) texts.written.set(e, node = newNode());
      return texts.find(node);
    }
    case 'bin': {
      if (e.op !== '+' || (e.l.k !== 'list' && e.r.k !== 'list')) return NO_ITEMS;
      const l = itemsNode(e.l, localTypes, fnTypes), r = itemsNode(e.r, localTypes, fnTypes);
      texts.link(l, r);
      return isOpenNode(l) ? texts.find(l) : isOpenNode(r) ? texts.find(r) : l;
    }
    case 'call': {
      if (e.name === 'split' || e.name === 'keys') return newNode(BIT.TEXT);
      if (e.name === 'values' && e.args.length === 1) return itemsNode(e.args[0], localTypes, fnTypes);
      if (e.name === 'mklist') return newNode(BIT.UNSET);
      if (e.name === 'range') return newNode(BIT.OTHER);
      if (BUILTINS[e.name]) return e.name === '_task' ? UNKNOWN : NO_ITEMS;
      return fnTypes.has(e.name) ? texts.kid(texts.result(e.name)) : UNKNOWN;
    }
    case 'callv': case 'mcall': { const at = placeOf(e, undefined, fnTypes); return at ? texts.kid(texts.at(at[0])) : UNKNOWN; }
    case 'num': case 'fnum': case 'str': case 'un': case 'lambda': case 'ref': return NO_ITEMS;
  }
  return UNKNOWN;
}
// What goes into a list: there a name counts with all it ever holds.
function itemNode(e, localTypes, fnTypes) {
  if (e.k === 'ident') return nameNode(e.name, localTypes, fnTypes);
  return textNode(e, inferMixed(e, localTypes, fnTypes), localTypes, fnTypes);
}
// A call in a function that never runs gives nothing.
const everRuns = (localTypes, fnTypes) => localTypes.by === undefined || fnTypes._reachable.has(localTypes.by);
const giveValue = (to, e, localTypes, fnTypes) => giveTo(to, textNode(e, inferMixed(e, localTypes, fnTypes), localTypes, fnTypes), itemsOf(e, localTypes, fnTypes), localTypes, fnTypes);
// The same as itemsNode, for any value: a text or decimal has no items.
const itemsOf = (e, localTypes, fnTypes) => (['str', 'float'].includes(inferExpr(e, localTypes, fnTypes)) ? NO_ITEMS : itemsNode(e, localTypes, fnTypes));
function giveTo(to, from, items, localTypes, fnTypes) {
  if (!isOpenNode(to) || !everRuns(localTypes, fnTypes)) return;
  fnTypes._texts.give(from, to);
  fnTypes._texts.link(items, fnTypes._texts.kid(to));
}
// `e` goes into the list or tome with the items `into` under `key`; `written`: it is
// written there when that is made.
function putItem(e, into, key, localTypes, fnTypes, written = false) {
  if (!everRuns(localTypes, fnTypes)) return;
  const texts = fnTypes._texts, from = itemNode(e, localTypes, fnTypes), items = itemsOf(e, localTypes, fnTypes);
  if (isOpenNode(into)) {
    texts.give(from, into);
    texts.link(items, texts.kid(into));
    if (!written) texts.find(into).changed = true;
  }
  if (!key) return;
  if (key.k === 'str') {
    const facts = fnTypes._keyFacts;
    if (!facts.fieldKeys.has(key.v)) { facts.fieldKeys.add(key.v); facts.moreFields = true; }
    texts.named.add('k:' + key.v); giveTo(texts.at('k:' + key.v), from, items, localTypes, fnTypes); }
  else {
    const when = textNode(key, inferMixed(key, localTypes, fnTypes), localTypes, fnTypes);
    if (isOpenNode(when) || when.b & BIT.TEXT) texts.give(from, texts.at('d:'), items, when);
  }
}

// The value of `a` is handed on to `to`, a parameter; `asDecimal`: one that is always a decimal.
function giveArg(a, to, localTypes, fnTypes, asDecimal = false) {
  fnTypes._texts.give(asDecimal && isIntLiteral(a) ? FLOAT : textNode(a, inferMixed(a, localTypes, fnTypes), localTypes, fnTypes), to);
  fnTypes._texts.lend(itemsOf(a, localTypes, fnTypes), fnTypes._texts.kid(to));
}
// A function value or method is called: see POOL. False when nobody follows it.
function callsValue(e, localTypes, fnTypes) {
  const texts = fnTypes._texts, n = e.args.length + (e.k === 'mcall' ? 1 : 0);
  const args = e.k === 'mcall' ? [null, ...e.args] : e.args;
  const hand = (a, to) => {
    if (a) { giveArg(a, to, localTypes, fnTypes); return; }
    texts.give(OTHER, to);        // the object itself
    texts.lend(itemsNode({ k: 'ident', name: e.recv }, localTypes, fnTypes), texts.kid(to));
  };
  const methods = e.k === 'mcall' ? methodsOf(e.m, fnTypes) : [];
  for (const m of methods) args.forEach((a, i) => { if (i < fnTypes.get(m.fn).params.length) hand(a, texts.param(m.fn, i)); });
  if (methods.length && !fnTypes._keyFacts.fieldKeys.has(e.m)) return true;
  if (n > POOL || (e.k === 'mcall' && typeof e.recv !== 'string')) return false;
  args.forEach((a, i) => hand(a, texts.at(poolArg(n, i))));
  if (methods.length) {
    const from = texts.at(poolResult(n)), to = texts.result(methods[0].fn);
    texts.give(from, to);
    texts.link(texts.kid(from), texts.kid(to));
  }
  return true;
}

// Report every user-function call in `e` to `sink` with its argument kinds.
// Lambda bodies are scanned in their own scope (parameters and captures
// untyped), like the emitter compiles them.
function scanCalls(e, localTypes, fnTypes, sink) {
  if (!sink || !e || typeof e !== 'object') return;
  if (Array.isArray(e)) { for (const x of e) scanCalls(x, localTypes, fnTypes, sink); return; }
  if (e.k === 'mcall' && typeof e.recv === 'string') noteBox(e.recv, false, false, localTypes, fnTypes);
  // What nobody follows from here on may be changed in any way.
  if (fnTypes._texts && everRuns(localTypes, fnTypes) && (((e.k === 'mcall' || e.k === 'callv') && !callsValue(e, localTypes, fnTypes)) || (e.k === 'call' && (/^_(task|bytes|move|same|word)$/.test(e.name) || !(BUILTINS[e.name] || fnTypes.has(e.name)))))) {
    for (const a of e.args) fnTypes._texts.spoil(itemsNode(a, localTypes, fnTypes));
    if (typeof e.recv === 'string') fnTypes._texts.spoil(itemsNode({ k: 'ident', name: e.recv }, localTypes, fnTypes));
  }
  if (e.k === 'ref') {
    fnTypes._onBox?.(returnKey(e.name), false, false, false);
    fnTypes._onUnknown?.(returnKey(e.name), false);
    for (const p of fnTypes.get(e.name)?.params ?? []) fnTypes._onNumber?.(boxKey(p, e.name), false);
    fnTypes._onRef?.(e.name);
  }
  if (e.k === 'lambda') {
    for (const c of e.caps) noteBox(c, false, false, localTypes, fnTypes);
    const lt = new Map();
    for (const n of [...e.params, ...e.caps]) lt.set(n, 'int');
    declareLocals(e.body, lt);
    lt.outer = localTypes.onSet ? localTypes : localTypes.outer;
    lt.by = localTypes.by;
    lt.caught = caughtKeys(e, nameKeyIn(localTypes), fnTypes);
    if (!(localTypes.by !== undefined && seesItself(localTypes.by))) closureKinds(lt.caught, fnTypes, lt, anyNames(lt));
    if (fnTypes._texts) lt.nodes = new Map([...lt.caught.keys].filter(([, key]) => key && !key.startsWith(lt.caught.own)).map(([name, key]) => [name, fnTypes._texts.at(key)]));
    if (fnTypes._texts && e.params.length <= POOL) {
      lt.result = fnTypes._texts.at(poolResult(e.params.length));
      if (!endsAlways(e.body)) giveTo(lt.result, OTHER, NO_ITEMS, localTypes, fnTypes);
    } else if (fnTypes._texts && everRuns(localTypes, fnTypes)) {
      for (const p of e.params) {
        const own = fnTypes._texts.at(lt.caught.of(p));
        fnTypes._texts.start(own, UNKNOWN.b);
        fnTypes._texts.spoil(fnTypes._texts.kid(own));
      }
    }
    inferBody(e.body, lt, fnTypes, sink, {});
    return;
  }
  for (const [key, v] of Object.entries(e)) if (key !== 'k' && v && typeof v === 'object') scanCalls(v, localTypes, fnTypes, sink);
  if (e.k === 'index') inferExpr(e, localTypes, fnTypes);   // notes the key it reads
  // a method that is read without being called can go anywhere
  const read = e.k === 'field' ? e.name : e.k === 'index' && e.idx.k === 'str' ? e.idx.v : undefined;
  if (read !== undefined) {
    fnTypes._texts?.at('k:' + read);
    if (everRuns(localTypes, fnTypes)) for (const m of methodsOf(read, fnTypes)) fnTypes._onRef?.(m.fn);
  }
  if (e.k === 'tome') for (const pr of e.pairs) inferPut(pr.key, pr.val, null, localTypes, fnTypes);
  if (fnTypes._texts && e.k === 'list') for (const x of e.items) putItem(x, itemsNode(e, localTypes, fnTypes), null, localTypes, fnTypes, true);
  if (fnTypes._texts && e.k === 'tome') for (const pr of e.pairs) putItem(pr.val, itemsNode(e, localTypes, fnTypes), pr.key, localTypes, fnTypes, true);
  if (e.k === 'call' && !BUILTINS[e.name] && fnTypes.has(e.name)) {
    sink(e.name, e.args, e.args.map(a => inferExpr(a, localTypes, fnTypes)));
    if (fnTypes._texts && everRuns(localTypes, fnTypes)) e.args.forEach((a, i) => {
      giveArg(a, fnTypes._texts.param(e.name, i), localTypes, fnTypes, fnTypes.get(e.name).paramKinds[i] === 'float' && !e.noCoerce);
    });
    fnTypes.get(e.name).params.forEach((p, i) => {
      if (e.args[i] && everRuns(localTypes, fnTypes)) fnTypes._onNumber?.(boxKey(p, e.name), isNumberValue(e.args[i], localTypes, fnTypes));
    });
  }
}

function inferBody(body, localTypes, fnTypes, sink, acc) {
  const scan = (x) => scanCalls(x, localTypes, fnTypes, sink);
  const sub = (b) => inferBody(b, localTypes, fnTypes, sink, acc);
  for (const s of body) {
    if (s.k === 'set' && isLocalIn(localTypes)(s.name) && isNumberMark(s) && !fnTypes._keyFacts.pairs.has(keyIn(localTypes)(s.name))) inferSet(s.name, 'int', localTypes);
    else if (s.k === 'set') { scan(s.expr); {
      const kind = inferExpr(s.expr, localTypes, fnTypes);
      const noText = isNoText(s.expr, keyIn(localTypes), fnTypes._keyFacts);
      const mix = inferMixed(s.expr, localTypes, fnTypes) === 'mix';
      const any = kind === 'int' && !mix ? mayBe(s.expr, anyNames(localTypes), fnTypes) : 0;
      const node = fnTypes._texts && textNode(s.expr, mix ? 'mix' : kind, localTypes, fnTypes);
      if (node) giveTo(nameNode(s.name, localTypes, fnTypes), node, itemsOf(s.expr, localTypes, fnTypes), localTypes, fnTypes);
      const soft = softKind(s.expr, (x) => inferExpr(x, localTypes, fnTypes)) && (kind === 'str' || kind === 'float');
      noteBox(s.name, mix, mix || knownKind(kind, noText), localTypes, fnTypes, kind === 'int' && noText, mix ? 'mix' : kind, soft);
      noteNumber(s.name, isNumberValue(s.expr, localTypes, fnTypes), localTypes, fnTypes);
      if (localTypes.onSet) fnTypes._onNumber?.(itemsKey(s.name), haveNumbers(s.expr, localTypes, fnTypes));
      if (localTypes.onSet && s.expr.k === 'tome') {
        for (const pr of s.expr.pairs) {
          const mixed = inferMixed(pr.val, localTypes, fnTypes) === 'mix';
          fnTypes._onItem?.(s.name, pr.key, mixed ? PUT.MIX : putBit(putKind(pr.val, localTypes, fnTypes), isNoText(pr.val, keyIn(localTypes), fnTypes._keyFacts)));
        }
      }
      inferSet(s.name, soft && staysOpen(isLocalIn(localTypes)(s.name) && localTypes.params?.has(s.name) ? undefined : keyIn(localTypes)(s.name), fnTypes._keyFacts) ? 'int' : kind, localTypes, inferItems(s.expr, localTypes, fnTypes), noText);
      if (any) anyNames(localTypes).set(s.name, any);
      if (node && isOpenNode(node)) localTypes.nodes?.set(s.name, node);
    } }
    else if (s.k === 'return') {
      if (s.expr) scan(s.expr);
      const own = s.expr ? inferExpr(s.expr, localTypes, fnTypes) : 'int';
      const soft = !!s.expr && softKind(s.expr, (x) => inferExpr(x, localTypes, fnTypes)) && (own === 'str' || own === 'float');
      const k = soft && staysOpen(localTypes.scope === undefined ? undefined : returnKey(localTypes.scope), fnTypes._keyFacts) ? 'int' : own;
      if (k === 'str') acc.str = true;
      else if (k === 'float') acc.fl = true;
      else if (!isIntLiteral(s.expr)) acc.other = true;
      if (k === 'int' && s.expr) acc.any |= mayBe(s.expr, anyNames(localTypes), fnTypes);
      if (localTypes.scope !== undefined && s.expr) fnTypes._onNumber?.(returnKey(localTypes.scope), isNumberValue(s.expr, localTypes, fnTypes));
      if ((localTypes.scope !== undefined || localTypes.result) && fnTypes._texts) {
        const result = localTypes.result ?? fnTypes._texts.result(localTypes.scope);
        const asDecimal = localTypes.scope !== undefined && fnTypes.get(localTypes.scope).retType === 'float';
        if (asDecimal && isIntLiteral(s.expr)) giveTo(result, FLOAT, NO_ITEMS, localTypes, fnTypes);
        else if (s.expr) giveValue(result, s.expr, localTypes, fnTypes); else giveTo(result, OTHER, NO_ITEMS, localTypes, fnTypes);
      }
      if (!s.expr && localTypes.scope !== undefined) fnTypes._onBox?.(returnKey(localTypes.scope), false, true, true, 'int');
      if (s.expr && localTypes.scope !== undefined) {
        const mix = inferMixed(s.expr, localTypes, fnTypes) === 'mix';
        const itself = s.expr.k === 'call' && s.expr.name === localTypes.scope;
        const noText = isNoText(s.expr, keyIn(localTypes), fnTypes._keyFacts);
        const isKnown = mix || itself || knownKind(own, noText);
        const key = returnKey(localTypes.scope);
        if (!isKnown) fnTypes._onUnknown?.(key, own === 'int' && isSureNumber(s.expr, keyIn(localTypes), fnTypes._keyFacts));
        fnTypes._onBox?.(key, mix, isKnown || (own === 'int' && fnTypes._keyFacts.trusted.has(key)), !mix && (itself || (own === 'int' && noText)), mix || itself ? 'mix' : own === 'str' || own === 'float' ? own : 'int', soft);
      }
    }
    else if (s.k === 'if') {
      scan(s.cond);
      sub(s.then_);
      if (s.else_) sub(s.else_);
    }
    else if (s.k === 'while') {
      scan(s.cond);
      sub(s.body);
    }
    else if (s.k === 'attempt') {
      sub(s.body);
      if (s.errName && fnTypes._texts) giveTo(nameNode(s.errName, localTypes, fnTypes), TEXT, NO_ITEMS, localTypes, fnTypes);
      if (s.errName) { noteNumber(s.errName, false, localTypes, fnTypes); noteBox(s.errName, false, true, localTypes, fnTypes, false, 'str'); inferSet(s.errName, 'str', localTypes); }
      sub(s.rescue_);
    }

    else if (s.k === 'foreach') {
      scan(s.iter);
      const ik = inferExpr(s.iter, localTypes, fnTypes);
      const mix = isMixList(ik) ? !!mixItem(fnTypes._keyFacts, 'slot')
        : mixedValues(s.iter, (x) => [inferExpr(x, localTypes, fnTypes), fnTypes._globalKinds, isLocalIn(localTypes)], fnTypes._keyFacts);
      let known = mix ? undefined : itemIn(s.iter, 1, localTypes, fnTypes);
      if (ik !== 'int' && !(SEVERAL[known] & BIT.FLOAT)) known = undefined;
      const own = known === 'str' || known === 'float' ? known : SEVERAL[known] ? 'int' : itemKind(ik);
      noteBox(s.name, mix, mix || knownKind(own, false), localTypes, fnTypes, false, mix ? 'mix' : own);
      noteNumber(s.name, haveNumbers(s.iter, localTypes, fnTypes), localTypes, fnTypes);
      inferSet(s.name, own, localTypes);
      if (SEVERAL[known]) anyNames(localTypes).set(s.name, SEVERAL[known]);
      if (fnTypes._texts) {
        const items = itemsNode(s.iter, localTypes, fnTypes), node = isOpenNode(items) || items === UNKNOWN ? items : OTHER;
        giveTo(nameNode(s.name, localTypes, fnTypes), node, fnTypes._texts.kid(items), localTypes, fnTypes);
        if (isOpenNode(node) && own === 'int') localTypes.nodes?.set(s.name, node);
      }
      sub(s.body);
    }
    else if (s.k === 'setIndex') {
      scan(s.idx); scan(s.expr);
      noteBox(s.name, false, false, localTypes, fnTypes);
      if (fnTypes._texts) putItem(s.expr, itemsNode({ k: 'ident', name: s.name }, localTypes, fnTypes), s.idx, localTypes, fnTypes);
      inferPut(s.idx, s.expr, s.name, localTypes, fnTypes);
      if (localTypes.onSet || !localTypes.has(s.name)) fnTypes._onNumber?.(itemsKey(s.name), isNumberValue(s.expr, localTypes, fnTypes));
      const vk = inferMixed(s.expr, localTypes, fnTypes);
      if (localTypes.onSet || !localTypes.has(s.name)) fnTypes._onPut?.(s.name, vk, isNoText(s.expr, keyIn(localTypes), fnTypes._keyFacts));
      // Text put into a tome makes later reads text, as in emitStmt.
      if (inferName(s.name, localTypes, fnTypes) === 'tome' && (vk === 'str' || vk === 'mix')) {
        (localTypes.has(s.name) || !localTypes.outer ? localTypes : localTypes.outer).set(s.name, 'tomestr');
      }
    }
    else if (s.k === 'setField') {
      scan(s.expr);
      noteBox(s.name, false, false, localTypes, fnTypes);
      if (fnTypes._texts) putItem(s.expr, itemsNode({ k: 'ident', name: s.name }, localTypes, fnTypes), { k: 'str', v: s.field }, localTypes, fnTypes);
      inferPut({ k: 'str', v: s.field }, s.expr, s.name, localTypes, fnTypes);
      if (localTypes.onSet || !localTypes.has(s.name)) fnTypes._onNumber?.(itemsKey(s.name), isNumberValue(s.expr, localTypes, fnTypes));
      if (localTypes.onSet || !localTypes.has(s.name)) fnTypes._onPut?.(s.name, inferMixed(s.expr, localTypes, fnTypes), isNoText(s.expr, keyIn(localTypes), fnTypes._keyFacts));
    }
    else if (s.k === 'say' || s.k === 'throw' || s.k === 'exprStmt') scan(s.expr);

  }
}
// Of an item read by `e`, or of those in `e` (`deeper` 1): what the last round found.
const itemIn = (e, deeper, localTypes, fnTypes) => (localTypes.by !== undefined && seesItself(localTypes.by) ? undefined
  : itemKindAt(e, deeper, nameKeyIn(localTypes), fnTypes));
// The kind of `e` as plain values go. inferMixed also tells the items of kind
// 'mix' and what they make apart from texts.
function inferExpr(e, localTypes, fnTypes) {
  if (e.k === 'ident') return inferName(e.name, localTypes, fnTypes);
  if (e.k === 'call' && !BUILTINS[e.name] && fnTypes.has(e.name)) return fnTypes.get(e.name).retType || 'int';
  const kind = inferMixed(e, localTypes, fnTypes);
  if (kind === 'mix' && e.k === 'bin' && e.op === '+') return plainSum(inferExpr(e.l, localTypes, fnTypes), inferExpr(e.r, localTypes, fnTypes));
  return kind === 'mix' ? fnTypes._keyFacts.plainKind : kind;
}
function inferMixed(e, localTypes, fnTypes) {
  switch (e.k) {
    case 'num':   return 'int';
    case 'fnum':  return 'float';
    case 'str':   return 'str';
    case 'ident': {
      const kind = inferName(e.name, localTypes, fnTypes);
      noteEither(e, severalIn(e.name, kind, localTypes, fnTypes), fnTypes._keyFacts);
      return fnTypes._keyFacts.pairs.has(keyIn(localTypes)(e.name)) ? 'mix' : kind;
    }
    case 'un': {
      const kind = e.op === '-' ? inferExpr(e.x, localTypes, fnTypes) : 'int';
      noteEither(e, e.op === '-' && kind === 'int' ? mayBe(e.x, anyNames(localTypes), fnTypes) & BIT.FLOAT : 0, fnTypes._keyFacts);
      return kind === 'float' ? 'float' : 'int';
    }
    case 'bin': {
      const side = usesMix(e.op) && e.l.k !== 'list' && e.r.k !== 'list' ? inferMixed : inferExpr;
      const l = side(e.l, localTypes, fnTypes);
      const r = side(e.r, localTypes, fnTypes);
      if (l === 'mix' || r === 'mix' || (e.op === '+' && (e.l.k === 'list' || e.r.k === 'list'))) noteEither(e, 0, fnTypes._keyFacts);
      if (l === 'mix' || r === 'mix') return e.op !== '+' ? 'int' : l === 'str' || r === 'str' ? 'str' : 'mix';
      if (e.op === '+' && (e.l.k === 'list' || e.r.k === 'list')) return 'int';
      const what = (x, k) => (k === 'int' ? mayBe(x, anyNames(localTypes), fnTypes) : 0);
      return calcKind(e, l, r, what(e.l, l), what(e.r, r), fnTypes._keyFacts);
    }
    case 'list': {
      const kinds = e.items.map(it => inferMixed(it, localTypes, fnTypes));
      if (!kinds.length) return 'int';
      if (kinds.includes('mix')) {
        const codes = kinds.map((k, i) => mixCode(k, isNoText(e.items[i], keyIn(localTypes), fnTypes._keyFacts)));
        return codes.includes(4) ? 'int' : codes.some((code) => code === 0 || code === 2) ? 'listany' : 'listmix';
      }
      return kinds.every(k => k === 'float') ? 'listfloat' : kinds.every(k => k === 'str') ? 'listtxt' : 'int';
    }
    case 'new':   return 'tome';
    case 'field': return readItem(e, itemIn(e, 0, localTypes, fnTypes), fnTypes);
    case 'mcall': case 'callv': return calledKind(e, () => itemIn(e, 0, localTypes, fnTypes), fnTypes);
    case 'tome': {
      let allFloat = e.pairs.length > 0;
      for (const pr of e.pairs) {
        const k = inferMixed(pr.val, localTypes, fnTypes);
        if (k === 'str' || k === 'mix') return 'tomestr';
        if (k !== 'float') allFloat = false;
      }
      return allFloat ? 'tomefloat' : 'tome';
    }
    case 'index': {
      const tk = inferExpr(e.target, localTypes, fnTypes);
      if (isMixList(tk)) return mixItem(fnTypes._keyFacts, 'slot', itemKind(tk));
      if (!isTomeKind(tk)) return readItem(e, listItem(tk, itemIn(e, 0, localTypes, fnTypes)), fnTypes);
      const isLocal = isLocalIn(localTypes);
      const base = e.target.k === 'ident' && !isLocal(e.target.name) ? e.target.name : null;
      const facts = fnTypes._keyFacts;
      const kind = tomeItemKind(e, tk, base, facts, fnTypes._globalKinds?.get(base),
        () => inferExpr(e.idx, localTypes, fnTypes) === 'int' && isNoText(e.idx, keyIn(localTypes), facts));
      return inOwnTome(e, tk, base, kind, () => itemIn(e, 0, localTypes, fnTypes), fnTypes);
    }
    case 'call': {
      const bi = BUILTINS[e.name];
      if (bi) {
        if (e.name === 'values') {
          const ak = inferExpr(e.args[0], localTypes, fnTypes);
          return ak === 'tomestr' ? 'liststr' : ak === 'tomefloat' ? 'listfloat' : 'int';
        }
        if (DECIMAL_CALLS[e.name] && e.args.length === bi.arity) {
          const kinds = e.args.map((a) => inferExpr(a, localTypes, fnTypes));
          return callKind(e, kinds, e.args.map((a, i) => (kinds[i] === 'int' ? mayBe(a, anyNames(localTypes), fnTypes) : 0)), e.name === 'sum' ? itemIn(e.args[0], 1, localTypes, fnTypes) : undefined, fnTypes._keyFacts);
        }
        return bi.ret;
      }
      const info = fnTypes.get(e.name);
      if (info && fnTypes._keyFacts.pairs.has(returnKey(e.name))) return 'mix';
      return info ? (info.retType || 'int') : fnTypes._foreign(e.name) || 'int';
    }
  }
  return 'int';
}

// `em.tries` counts the `attempt` bodies open around the current statement
// (per function or closure). A jump out of them — `return`, `break`,
// `continue` — must first pop their handler records, or a later `throw`
// would land in a block that has already ended. The self-hosted compiler
// keeps the same count in `try_depth`.
function emitLeaveAttempts(em, downTo) {
  for (let k = em.tries || 0; k > downTo; k--) em.emit(OP.ENDTRY);
}

function emitStmt(s, em, locals) {
  if (s.line) em.curLine = s.line;
  switch (s.k) {
    case 'say': {
      const kind = emitMixed(s.expr, em, locals);
      if (kind === 'mix') { mark(em, s, { op: 'say' }); emitHelper('_mix_say', 1, em); em.emit(OP.POP); return; }
      const either = kind === 'int' && mayBe(s.expr, anyHere(em, locals), em.functions);
      if (either) eitherToText(em, either);
      em.emit(either || kind === 'str' ? OP.SAY_STR : kind === 'float' ? OP.SAY_F64 : OP.SAY_I32);
      return;
    }
    case 'set': {
      const pairs = holdsPairs(s.name, em, locals);
      if (!pairs && locals?.has(s.name) && isNumberMark(s)) {
        scopeTypes(locals, em).set(s.name, 'int');
        anyHere(em, locals).delete(s.name);
        untypedOrigins(locals, em).delete(s.name);
        return;
      }
      let kind = (pairs ? emitMixed : emitExpr)(s.expr, em, locals);
      const soft = (kind === 'str' || kind === 'float') && softKind(s.expr, (x) => kindOfName(x.name, em, locals));
      if (pairs) kind = emitBoxed(s, kind, em);
      if (soft && staysOpen(em.curParams?.has(s.name) ? undefined : em.keyOf(s.name, locals), em.functions._keyFacts)) { kind = 'int'; mark(em, s.expr, { kind: undefined }); }
      scopeTypes(locals, em).set(s.name, locals ? localKind(kind) : kind);
      const any = kind === 'int' && mayBe(s.expr, anyHere(em, locals), em.functions);
      if (any) anyHere(em, locals).set(s.name, any); else anyHere(em, locals).delete(s.name);
      // Remember names that hold a value the compiler cannot type, so
      // `set v to xs[0]` followed by `v * 2.0` is caught as well.
      const held = untypedOrigins(locals, em);
      if (kind !== 'float' && kind !== 'str' && untypedValue(s.expr, em, locals)) held.set(s.name, untypedValue(s.expr, em, locals));
      else held.delete(s.name);
      if (locals && locals.has(s.name)) { em.emit(OP.STORE_LOC); em.emit(locals.get(s.name)); }
      else { em.emit(OP.STORE); em.emit(em.globalSlot(s.name)); }
      return;
    }
    case 'setIndex': {
      // push arr, idx, val, then LSET (tomes: TSET, which leaves the tome).
      const tk = kindOfName(s.name, em, locals);
      if (locals && locals.has(s.name)) { em.emit(OP.LOAD_LOC); em.emit(locals.get(s.name)); }
      else { em.emit(OP.LOAD); em.emit(em.globalSlot(s.name)); }
      emitExpr(s.idx, em, locals);
      const facts = em.functions._keyFacts;
      const vk = emitToKeep(s.expr, em, locals);
      const grows = s.idx.k === 'ident' && growsItem(s.expr, s.name, s.idx.name);
      const fill = isMixList(tk) && facts.notes;
      if (fill || keepsNote(s.idx.k === 'str' ? s.idx.v : null, isTomeKind(tk), vk, grows, facts)) {
        const code = codeOf(s.expr, vk, em, locals);
        mark(em, s, { op: fill ? 'fill' : 'keep', code });
        emitCode(code, em);
        emitHelper(fill ? '_mix_fill' : '_mix_keep', 4, em);
        em.emit(OP.POP);
        if ((vk === 'str' || vk === 'mix') && tk === 'tome') scopeTypes(ownerScope(s.name, locals), em).set(s.name, 'tomestr');
        return;
      }
      if (vk === 'mix' && facts.notes) { mark(em, s.expr, { raw: true }); emitHelper('_mix_raw', 1, em); }
      if (isTomeKind(tk)) {
        em.emit(OP.TSET);
        em.emit(OP.POP);
        // A string value promotes the variable's tome kind for later reads.
        if ((vk === 'str' || vk === 'mix') && tk === 'tome') scopeTypes(ownerScope(s.name, locals), em).set(s.name, 'tomestr');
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
      const vk = emitToKeep(s.expr, em, locals);
      if (keepsNote(s.field, true, vk, false, em.functions._keyFacts)) {
        const code = codeOf(s.expr, vk, em, locals);
        mark(em, s, { op: 'keep', code });
        emitCode(code, em);
        emitHelper('_mix_keep', 4, em);
      } else em.emit(OP.TSET);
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
      const ctx = { breaks: [], conts: [], tries: em.tries || 0 };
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
      const pairs = holdsPairs(s.name, em, locals);
      let kind, items;
      const isMix = mixedValues(s.iter, (x) => {
        kind = emitExpr(x, em, locals);
        return [kind, em.globalKinds, (n) => !!ownerScope(n, locals)];
      }, em.functions._keyFacts), mixed = pairs && isMix;
      let slots = false;
      if (mixed) {
        const { how, insideOf } = em.functions._keyFacts;
        kind = how === 'inside' ? 'int' : 'liststr';
        mark(em, s, { op: 'values', how, name: insideOf });
        if (how === 'inside') emitHelper('_mix_all_' + insideOf, 1, em);
        else if (how === 'item') emitHelper('_mix_values', 1, em);
        else { emitCode(how === 'held' ? 1 : 0, em); emitHelper('_mix_all', 2, em); }
      } else if (kind) {
        em.emit(OP.TVALS);
        kind = kind === 'tomestr' ? 'liststr' : kind === 'tomefloat' ? 'listfloat' : 'int';
        if (!isMix) items = itemHere(s.iter, 1, em, locals);
        if (kind !== 'int' && !(SEVERAL[items] & BIT.FLOAT)) items = undefined;
      } else {
        kind = emitExpr(s.iter, em, locals);
        items = itemHere(s.iter, 1, em, locals);
        if (kind !== 'int' && (isMixList(kind) || !(SEVERAL[items] & BIT.FLOAT))) items = undefined;
        slots = pairs && isMixList(kind);
        if (slots) { mark(em, s, { op: 'values', how: 'slots' }); emitHelper('_mix_slots', 1, em); }
      }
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
      const own = items === 'str' || items === 'float' ? items : SEVERAL[items] ? 'int' : itemKind(kind);
      if (pairs && !mixed && !slots) emitBoxed(s, own, em);
      emitStoreName(s.name, em, locals, own);
      if (SEVERAL[items]) anyHere(em, locals).set(s.name, SEVERAL[items]);
      if (em.tells) { delete s.found; if (items && items !== 'other' && items !== 'doubt') s.found = items; }
      const ctx = { breaks: [], conts: [], tries: em.tries || 0 };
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
      em.tries = (em.tries || 0) + 1;
      s.body.forEach(x => emitStmt(x, em, locals));
      em.tries--;
      em.emit(OP.ENDTRY);
      em.emit(OP.JMP); const overPos = em.placeholder16(); const afterOver = em.here();
      em.patchI16(tryPos, em.here() - afterTry);
      // Handler entry: the thrown message sits on top of the operand stack.
      if (s.errName) {
        if (holdsPairs(s.errName, em, locals)) emitBoxed(s, 'str', em);
        emitStoreName(s.errName, em, locals, 'str');
      }
      else em.emit(OP.POP);
      s.rescue_.forEach(x => emitStmt(x, em, locals));
      em.patchI16(overPos, em.here() - afterOver);
      return;
    }
    case 'throw': {
      // Nothing marks a value at run time, so a value that is no text says so,
      // for the message when nothing rescues it. Mirrored in codegen.sdev.
      const kind = emitExpr(s.expr, em, locals);
      const as = kind === 'float' ? 2
        : kind.startsWith('list') || (kind === 'int' && s.expr.k === 'list') ? 3
          : kind === 'int' && isNoText(s.expr, (n) => em.keyOf(n, locals), em.functions._keyFacts) ? 1 : 0;
      if (as) { em.emit(OP.THROW_AS); em.emit(as); } else em.emit(OP.THROW);
      return;
    }
    case 'break':

    case 'continue': {
      const ctx = (em.loops || [])[(em.loops || []).length - 1];
      if (!ctx) throw new SdevError(`${s.k} outside of a loop`, s.line);
      emitLeaveAttempts(em, ctx.tries);
      em.emit(OP.JMP); const pos = em.placeholder16(); const after = em.here();
      (s.k === 'break' ? ctx.breaks : ctx.conts).push({ pos, after });
      return;
    }

    case 'return': {
      let kind = 'int';
      if (s.expr) kind = (em.curPairs ? emitMixed : emitExpr)(s.expr, em, locals);
      else { em.emit(OP.PUSH_I32); em.emitI32(0); }
      if (kind !== 'int' && s.expr && softKind(s.expr, (x) => kindOfName(x.name, em, locals)) && staysOpen(em.curRet === null ? undefined : returnKey(em.curFn), em.functions._keyFacts)) mark(em, s.expr, { kind: undefined });
      // A float-returning function hands back whole numbers as floats too.
      if (em.tells && s.expr && em.curFn) s.asDecimal = em.curRet === 'float' && kind === 'int';
      if (em.curRet === 'float' && kind === 'int') { em.emit(OP.I2F); kind = 'float'; }
      if (em.curPairs && s.expr) emitBoxed(s, kind, em);
      // The value is computed while the handlers are still in place.
      emitLeaveAttempts(em, 0);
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
  return compileParsed(ast, classes);
}
// What the native code generator needs to know to treat items of mixed tomes
// alike: the program with the functions for them, and what was done where.
// Null when it has no such items or is not for the VM.
// `foreign(name)`: the kind of what a built-in of the native runtime returns.
export function mixedMarks(ast, classes, foreign) {
  try {
    const { marks, program } = compileParsed(ast, classes, foreign, true);
    return marks.size ? { marks, program } : null;
  } catch (e) {
    if (e instanceof SdevError) return null;
    throw e;
  }
}
function compileParsed(ast, classes, foreign = () => undefined, tells = false) {
  let program = ast;
  let known = null;
  const run = (farMain, farFns) => {
    const em = new Emitter();
    em.known = known?.settled ? known : null;
    known = em;
    em.farMain = farMain;
    em.tells = tells;
    em.farFns = farFns;
    em.classes = classes;
    em.functions._classes = classes;   // read by the inference pass
    em.functions._foreign = foreign;
    emit(program, em);
    return em;
  };
  let em = null;
  let farMain = false;
  const farFns = new Set();
  while (!em) {
    try {
      em = run(farMain, farFns);
    } catch (e) {
      if (e instanceof FarMain) farMain = true;
      else if (e instanceof FarMainWide) farMain = 'wide';
      else if (e instanceof NeedsMixed) known = null, program = [...parseProgram(tokenize(e.start)), ...ast, ...parseProgram(tokenize(e.source))];
      else if (e instanceof FarFns) for (const n of e.names) farFns.add(n);
      else throw e;
    }
  }
  return {
    bytecode: new Uint8Array(em.bytes),
    stringPool: em.stringPool.slice(0, em.poolNext),
    marks: em.marks,
    program,
  };
}
