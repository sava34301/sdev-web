// ============================================================
// sdev v1 / sdev:ai built-ins: statistics & data science (R-style).
// ------------------------------------------------------------
//   * missing values (void = NA, NaN, Inf) that propagate through arithmetic
//   * vectorized arithmetic with recycling (v_add, v_mul, ...)
//   * factor, data_frame, matrix and n-dimensional array values
//   * a column-expression language for data-frame verbs ("age > 30")
//   * formula models: lm("y ~ x1 + x2 + x1:x2", df), predict, summary
//   * S3-style generics, S4-style validated classes and R6-style objects
//   * a grammar of graphics (ggplot, aes, geom_*) that renders SVG
//   * knit() for literate documents and interactive_app() for slider apps
//   * starter domain packages: survival, clinical, econometrics, spatial, bioinfo
//
// The Python interpreter (public/sdev-interpreter.py) carries a line-for-line
// port of this file. scripts/test-stats-parity.ts checks that both print the
// same text — change the two together. Printed numbers always go through
// fmt_num(), which rounds identically in both languages.
//
// The SDEV v2 Seed VM is integer-only, so this library is available to
// classic (v1) and `!#ai` programs, which run on these two runtimes.
// ============================================================
import type { SdevFunction } from './utils';
import { SdevError } from '../core/errors';

type Vec = unknown[];
type Dict = Record<string, unknown>;
type Fn = SdevFunction;
type DataFrame = { class: string; names: string[]; columns: Record<string, Vec>; groups?: string[] };

/** Runs sdev source and returns its printed lines; set by the executor (avoids an import cycle). */
let sourceRunner: ((source: string) => { ok: boolean; lines: string[]; error: string }) | null = null;
export function setStatsSourceRunner(fn: typeof sourceRunner): void { sourceRunner = fn; }

// ---------------- missing values & numbers ----------------
export const isNA = (v: unknown): boolean => v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v));
const isNum = (v: unknown): v is number => typeof v === 'number';
const isFn = (v: unknown): v is Fn => !!v && typeof v === 'object' && typeof (v as Fn).call === 'function' && ['builtin', 'user', 'lambda'].includes((v as Fn).type);
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v) && !isFn(v);
const classAttr = (v: unknown): string[] => {
  if (!isDict(v)) return [];
  const c = v['class'];
  if (typeof c === 'string') return [c];
  if (Array.isArray(c)) return c.map(String);
  return [];
};
const fail = (msg: string): never => { throw new Error(msg); };

function numDiv(a: number, b: number): number {
  if (b === 0) { if (a > 0) return Infinity; if (a < 0) return -Infinity; return NaN; }
  return a / b;
}
function numPow(a: number, b: number): number {
  if (a < 0 && Math.floor(b) !== b) return NaN;
  if (a === 0 && b < 0) return Infinity;
  return Math.pow(a, b);
}
function numMod(a: number, b: number): number {
  if (b === 0) return NaN;
  const r = a - Math.floor(a / b) * b;
  return r;
}

/** Rounds to `digits` decimals and prints without trailing zeros: the same text in every runtime. */
export function fmt_num(x: unknown, digits = 4): string {
  if (x === null || x === undefined) return 'NA';
  if (typeof x === 'boolean') return x ? 'TRUE' : 'FALSE';
  if (typeof x !== 'number') return String(x);
  if (Number.isNaN(x)) return 'NaN';
  if (x === Infinity) return 'Inf';
  if (x === -Infinity) return '-Inf';
  const p = 10 ** digits;
  const r = Math.floor(x * p + 0.5) / p;
  let s = r.toFixed(digits);
  if (s.indexOf('.') >= 0) {
    while (s.endsWith('0')) s = s.slice(0, -1);
    if (s.endsWith('.')) s = s.slice(0, -1);
  }
  if (s === '-0') s = '0';
  return s;
}

/** p-values: tiny ones print as "<0.0001" instead of rounding to 0. */
export function fmt_p(p: unknown, digits: number): string {
  if (isNum(p) && !Number.isNaN(p) && p < 10 ** -digits) return '<' + fmt_num(10 ** -digits, digits);
  return fmt_num(p, digits);
}

const asVec = (v: unknown): Vec => {
  if (Array.isArray(v)) return v;
  if (isFactor(v)) return factorValues(v as Dict);
  return [v];
};

function numsOf(v: Vec, naRm: boolean): number[] | null {
  const out: number[] = [];
  for (const x of v) {
    if (isNA(x)) { if (naRm) continue; return null; }
    if (typeof x === 'boolean') { out.push(x ? 1 : 0); continue; }
    if (!isNum(x)) fail('expected numbers, got ' + typeName(x));
    out.push(x as number);
  }
  return out;
}

function typeName(x: unknown): string {
  if (x === null || x === undefined) return 'NA';
  if (typeof x === 'number') return 'number';
  if (typeof x === 'string') return 'text';
  if (typeof x === 'boolean') return 'logical';
  if (Array.isArray(x)) return 'list';
  return 'tome';
}

// ---------------- vectorized arithmetic with recycling ----------------
function recycle(a: unknown, b: unknown, f: (x: unknown, y: unknown) => unknown): unknown {
  const av = Array.isArray(a), bv = Array.isArray(b);
  if (!av && !bv) return f(a, b);
  const A = asVec(a), B = asVec(b);
  if (A.length === 0 || B.length === 0) return [];
  const n = Math.max(A.length, B.length);
  const out: Vec = [];
  for (let i = 0; i < n; i++) out.push(f(A[i % A.length], B[i % B.length]));
  return out;
}

function arith(op: string, x: unknown, y: unknown): unknown {
  if (isNA(x) || isNA(y)) {
    if (isNum(x) && Number.isNaN(x)) return NaN;
    if (isNum(y) && Number.isNaN(y)) return NaN;
    return null;
  }
  const a = typeof x === 'boolean' ? (x ? 1 : 0) : x;
  const b = typeof y === 'boolean' ? (y ? 1 : 0) : y;
  if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return String(a) + String(b);
  if (!isNum(a) || !isNum(b)) fail(`cannot use ${op} on ${typeName(a)} and ${typeName(b)}`);
  const p = a as number, q = b as number;
  if (op === '+') return p + q;
  if (op === '-') return p - q;
  if (op === '*') return p * q;
  if (op === '/') return numDiv(p, q);
  if (op === '^') return numPow(p, q);
  if (op === '%') return numMod(p, q);
  return fail('unknown operator ' + op);
}

function compare(op: string, x: unknown, y: unknown): unknown {
  if (isNA(x) || isNA(y)) return null;
  if (op === '==') return x === y;
  if (op === '!=') return x !== y;
  const sx = typeof x === 'string', sy = typeof y === 'string';
  if (sx !== sy) fail(`cannot compare ${typeName(x)} with ${typeName(y)}`);
  if (op === '<') return (x as number) < (y as number);
  if (op === '<=') return (x as number) <= (y as number);
  if (op === '>') return (x as number) > (y as number);
  if (op === '>=') return (x as number) >= (y as number);
  return fail('unknown comparison ' + op);
}

function logic(op: string, x: unknown, y: unknown): unknown {
  const tx = isNA(x) ? null : !!x;
  const ty = isNA(y) ? null : !!y;
  if (op === 'and') {
    if (tx === false || ty === false) return false;
    if (tx === null || ty === null) return null;
    return true;
  }
  if (tx === true || ty === true) return true;
  if (tx === null || ty === null) return null;
  return false;
}

const MATH1: Record<string, (x: number) => number> = {
  abs: Math.abs, sqrt: (x) => (x < 0 ? NaN : Math.sqrt(x)), exp: Math.exp,
  log: (x) => (x < 0 ? NaN : x === 0 ? -Infinity : Math.log(x)),
  log10: (x) => (x < 0 ? NaN : x === 0 ? -Infinity : Math.log10(x)),
  floor: Math.floor, ceiling: Math.ceil, sin: Math.sin, cos: Math.cos, tan: Math.tan,
};

function applyMath(name: string, v: unknown): unknown {
  const f = MATH1[name];
  if (!f) fail('unknown math function ' + name);
  const one = (x: unknown): unknown => {
    if (isNA(x)) return isNum(x) ? NaN : null;
    if (!isNum(x)) fail(`${name}() needs numbers, got ${typeName(x)}`);
    return f(x as number);
  };
  return Array.isArray(v) ? v.map(one) : one(v);
}

function roundTo(x: unknown, d: number): unknown {
  if (isNA(x)) return x;
  if (!isNum(x)) fail('round needs numbers');
  const p = 10 ** d;
  return Math.floor((x as number) * p + 0.5) / p;
}

// ---------------- basic statistics ----------------
function sortedNums(v: number[]): number[] { return v.slice().sort((a, b) => a - b); }

export function stat_sum(v: Vec, naRm: boolean): number | null {
  const xs = numsOf(v, naRm); if (xs === null) return null;
  let s = 0; for (const x of xs) s += x; return s;
}
export function stat_mean(v: Vec, naRm: boolean): number | null {
  const xs = numsOf(v, naRm); if (xs === null) return null;
  if (xs.length === 0) return NaN;
  let s = 0; for (const x of xs) s += x; return s / xs.length;
}
export function stat_var(v: Vec, naRm: boolean): number | null {
  const xs = numsOf(v, naRm); if (xs === null) return null;
  if (xs.length < 2) return null;
  let m = 0; for (const x of xs) m += x; m /= xs.length;
  let ss = 0; for (const x of xs) ss += (x - m) * (x - m);
  return ss / (xs.length - 1);
}
export function stat_sd(v: Vec, naRm: boolean): number | null {
  const s = stat_var(v, naRm); return s === null ? null : Math.sqrt(s);
}
export function stat_quantile(v: Vec, p: number, naRm: boolean): number | null {
  const xs0 = numsOf(v, naRm); if (xs0 === null) return null;
  if (xs0.length === 0) return null;
  if (p < 0 || p > 1) fail('quantile probability must be between 0 and 1');
  const xs = sortedNums(xs0);
  const h = (xs.length - 1) * p;
  const lo = Math.floor(h);
  if (lo + 1 >= xs.length) return xs[xs.length - 1];
  return xs[lo] + (h - lo) * (xs[lo + 1] - xs[lo]);
}
export function stat_median(v: Vec, naRm: boolean): number | null { return stat_quantile(v, 0.5, naRm); }
function stat_min(v: Vec, naRm: boolean): number | null {
  const xs = numsOf(v, naRm); if (xs === null || xs.length === 0) return null;
  let m = xs[0]; for (const x of xs) if (x < m) m = x; return m;
}
function stat_max(v: Vec, naRm: boolean): number | null {
  const xs = numsOf(v, naRm); if (xs === null || xs.length === 0) return null;
  let m = xs[0]; for (const x of xs) if (x > m) m = x; return m;
}
export function stat_cor(x: Vec, y: Vec): number | null {
  if (x.length !== y.length) fail('cor() needs two lists of the same length');
  const a: number[] = [], b: number[] = [];
  for (let i = 0; i < x.length; i++) {
    if (isNA(x[i]) || isNA(y[i])) return null;
    a.push(x[i] as number); b.push(y[i] as number);
  }
  const ma = stat_mean(a, false) as number, mb = stat_mean(b, false) as number;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return sab / Math.sqrt(saa * sbb);
}

function cumsum(v: Vec): Vec {
  const out: Vec = []; let s: number | null = 0;
  for (const x of v) {
    if (s === null || isNA(x)) { s = null; out.push(null); continue; }
    s += x as number; out.push(s);
  }
  return out;
}

function seqBy(from: number, to: number, by: number): number[] {
  if (by === 0) fail('seq_by() step cannot be 0');
  if ((to - from) * by < 0) return [];
  const n = Math.floor((to - from) / by + 1e-10);
  const out: number[] = [];
  for (let i = 0; i <= n; i++) out.push(from + i * by);
  return out;
}

function rep(x: unknown, times: number): Vec {
  const src = asVec(x); const out: Vec = [];
  for (let t = 0; t < times; t++) for (const v of src) out.push(v);
  return out;
}

// ---------------- sorting ----------------
function cmpValues(a: unknown, b: unknown): number {
  const na = isNA(a), nb = isNA(b);
  if (na && nb) return 0;
  if (na) return 1;
  if (nb) return -1;
  const sa = typeof a === 'string', sb = typeof b === 'string';
  if (sa && !sb) return 1;
  if (!sa && sb) return -1;
  if (sa) return (a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0;
  const x = typeof a === 'boolean' ? (a ? 1 : 0) : (a as number);
  const y = typeof b === 'boolean' ? (b ? 1 : 0) : (b as number);
  return x < y ? -1 : x > y ? 1 : 0;
}

function orderOf(v: Vec, desc: boolean): number[] {
  const idx = v.map((_, i) => i);
  // insertion sort: stable and identical in every runtime
  for (let i = 1; i < idx.length; i++) {
    const cur = idx[i]; let j = i - 1;
    while (j >= 0) {
      let c = cmpValues(v[idx[j]], v[cur]);
      if (desc && !isNA(v[idx[j]]) && !isNA(v[cur])) c = -c;
      if (c <= 0) break;
      idx[j + 1] = idx[j]; j--;
    }
    idx[j + 1] = cur;
  }
  return idx;
}

function uniqueSorted(v: Vec): Vec {
  const seen: Vec = [];
  for (const x of v) {
    if (isNA(x)) continue;
    let found = false;
    for (const s of seen) if (s === x) { found = true; break; }
    if (!found) seen.push(x);
  }
  return orderOf(seen, false).map((i) => seen[i]);
}

// ---------------- factor ----------------
function isFactor(v: unknown): boolean { return classAttr(v)[0] === 'factor'; }

export function factor(values: Vec, levels: Vec | null): Dict {
  const lv = levels === null ? uniqueSorted(values) : levels.slice();
  const codes: Vec = values.map((x) => {
    if (isNA(x)) return null;
    for (let i = 0; i < lv.length; i++) if (lv[i] === x) return i + 1;
    return null;
  });
  return { class: 'factor', levels: lv, codes };
}
function factorValues(f: Dict): Vec {
  const lv = f.levels as Vec;
  return (f.codes as Vec).map((c) => (c === null ? null : lv[(c as number) - 1]));
}

// ---------------- data frame ----------------
function isDF(v: unknown): v is DataFrame { return classAttr(v)[0] === 'data.frame'; }
function needDF(v: unknown, who: string): DataFrame {
  if (!isDF(v)) fail(`${who}() needs a data frame (make one with data_frame)`);
  return v as DataFrame;
}
function nrowOf(df: DataFrame): number { return df.names.length ? df.columns[df.names[0]].length : 0; }

export function data_frame(cols: unknown): DataFrame {
  if (!isDict(cols)) fail('data_frame() takes a tome of columns, e.g. :: "x": [1, 2], "y": ["a", "b"] ;;');
  const names = Object.keys(cols as Dict);
  const columns: Record<string, Vec> = {};
  let n = -1;
  for (const k of names) { const v = asVec((cols as Dict)[k]); if (v.length > n) n = v.length; }
  for (const k of names) {
    const v = asVec((cols as Dict)[k]);
    if (v.length !== n && v.length !== 1) fail(`column "${k}" has ${v.length} values but others have ${n}`);
    columns[k] = v.length === n ? v.slice() : rep(v, n);
  }
  return { class: 'data.frame', names, columns };
}
function makeDF(names: string[], columns: Record<string, Vec>, groups?: string[]): DataFrame {
  const df: DataFrame = { class: 'data.frame', names: names.slice(), columns };
  if (groups && groups.length) df.groups = groups.slice();
  return df;
}
function dfColumn(df: DataFrame, name: string): Vec {
  if (!(df.names.indexOf(name) >= 0)) fail(`no column named "${name}" (columns: ${df.names.join(', ')})`);
  return df.columns[name];
}
function dfTake(df: DataFrame, rows: number[]): DataFrame {
  const cols: Record<string, Vec> = {};
  for (const k of df.names) cols[k] = rows.map((i) => df.columns[k][i]);
  return makeDF(df.names, cols, df.groups);
}
function dfRow(df: DataFrame, i: number): Dict {
  const row: Dict = {};
  for (const k of df.names) row[k] = df.columns[k][i];
  return row;
}

export function read_csv_text(text: string): DataFrame {
  const rows: string[][] = [];
  let field = '', row: string[] = [], q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c;
      continue;
    }
    if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (!(row.length === 1 && row[0] === '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (!(row.length === 1 && row[0] === '')) rows.push(row);
  if (rows.length === 0) fail('read_csv_text(): no header row');
  const names = rows[0].map((s) => s.trim());
  const cols: Record<string, Vec> = {};
  names.forEach((nm, j) => {
    const raw = rows.slice(1).map((r) => (j < r.length ? r[j].trim() : ''));
    const allNum = raw.every((s) => s === '' || s === 'NA' || /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s));
    cols[nm] = raw.map((s) => (s === '' || s === 'NA' ? null : allNum ? Number(s) : s));
  });
  return makeDF(names, cols);
}

function cellText(v: unknown): string {
  if (isNA(v)) return isNum(v) ? 'NaN' : 'NA';
  if (isNum(v)) return fmt_num(v, 4);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}
const padL = (s: string, w: number) => ' '.repeat(Math.max(0, w - s.length)) + s;
const padR = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - s.length));

export function df_to_text(df: DataFrame, maxRows: number): string {
  const n = nrowOf(df);
  const shown = Math.min(n, maxRows);
  const idxW = String(shown).length;
  const cols = df.names.map((k) => {
    const cells = [];
    for (let i = 0; i < shown; i++) cells.push(cellText(df.columns[k][i]));
    let w = k.length; for (const c of cells) if (c.length > w) w = c.length;
    return { k, cells, w, num: df.columns[k].every((v) => isNA(v) || isNum(v)) };
  });
  const lines: string[] = [];
  lines.push(' '.repeat(idxW) + cols.map((c) => ' ' + (c.num ? padL(c.k, c.w) : padR(c.k, c.w))).join(''));
  for (let i = 0; i < shown; i++) {
    lines.push(padL(String(i + 1), idxW) + cols.map((c) => ' ' + (c.num ? padL(c.cells[i], c.w) : padR(c.cells[i], c.w))).join(''));
  }
  if (n > shown) lines.push(`... ${n - shown} more rows`);
  return lines.map((l) => l.replace(/\s+$/, '')).join('\n');
}

// ---------------- column expressions (data masking) ----------------
type Tok = { t: string; v: string };
type Node = { k: string; v?: unknown; op?: string; a?: Node; b?: Node; args?: Node[]; name?: string };

function lexExpr(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n') { i++; continue; }
    if ((c >= '0' && c <= '9') || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      let j = i; while (j < src.length && ((src[j] >= '0' && src[j] <= '9') || src[j] === '.')) j++;
      if (src[j] === 'e' || src[j] === 'E') { j++; if (src[j] === '-' || src[j] === '+') j++; while (j < src.length && src[j] >= '0' && src[j] <= '9') j++; }
      out.push({ t: 'num', v: src.slice(i, j) }); i = j; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) { if (src[j] === '\\' && j + 1 < src.length) { s += src[j + 1]; j += 2; continue; } s += src[j]; j++; }
      if (j >= src.length) fail('unclosed text in expression: ' + src);
      out.push({ t: 'str', v: s }); i = j + 1; continue;
    }
    if (c === '`') {
      const j = src.indexOf('`', i + 1); if (j < 0) fail('unclosed `name` in expression');
      out.push({ t: 'id', v: src.slice(i + 1, j) }); i = j + 1; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i; while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++;
      const w = src.slice(i, j);
      if (w === 'and' || w === 'or' || w === 'not') out.push({ t: 'op', v: w });
      else if (w === 'TRUE' || w === 'yep') out.push({ t: 'bool', v: '1' });
      else if (w === 'FALSE' || w === 'nope') out.push({ t: 'bool', v: '0' });
      else if (w === 'NA' || w === 'void') out.push({ t: 'na', v: '' });
      else out.push({ t: 'id', v: w });
      i = j; continue;
    }
    const two = src.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||'].indexOf(two) >= 0) {
      out.push({ t: 'op', v: two === '&&' ? 'and' : two === '||' ? 'or' : two }); i += 2; continue;
    }
    if ('+-*/^%<>!&|(),~:'.indexOf(c) >= 0) {
      const v = c === '&' ? 'and' : c === '|' ? 'or' : c === '!' ? 'not' : c;
      out.push({ t: 'op', v }); i++; continue;
    }
    fail(`unexpected "${c}" in expression: ${src}`);
  }
  return out;
}

function parseExpr(src: string): Node {
  const toks = lexExpr(src);
  let p = 0;
  const peek = (v: string) => p < toks.length && toks[p].t === 'op' && toks[p].v === v;
  const take = (v: string) => { if (!peek(v)) fail(`expected "${v}" in expression: ${src}`); p++; };
  const orE = (): Node => { let a = andE(); while (peek('or')) { p++; a = { k: 'logic', op: 'or', a, b: andE() }; } return a; };
  const andE = (): Node => { let a = notE(); while (peek('and')) { p++; a = { k: 'logic', op: 'and', a, b: notE() }; } return a; };
  const notE = (): Node => { if (peek('not')) { p++; return { k: 'not', a: notE() }; } return cmpE(); };
  const cmpE = (): Node => {
    const a = addE();
    for (const op of ['==', '!=', '<=', '>=', '<', '>']) if (peek(op)) { p++; return { k: 'cmp', op, a, b: addE() }; }
    return a;
  };
  const addE = (): Node => {
    let a = mulE();
    while (peek('+') || peek('-')) { const op = toks[p].v; p++; a = { k: 'arith', op, a, b: mulE() }; }
    return a;
  };
  const mulE = (): Node => {
    let a = unE();
    while (peek('*') || peek('/') || peek('%')) { const op = toks[p].v; p++; a = { k: 'arith', op, a, b: unE() }; }
    return a;
  };
  const unE = (): Node => { if (peek('-')) { p++; return { k: 'neg', a: unE() }; } return powE(); };
  const powE = (): Node => { const a = prim(); if (peek('^')) { p++; return { k: 'arith', op: '^', a, b: unE() }; } return a; };
  const prim = (): Node => {
    if (p >= toks.length) fail('expression ends too early: ' + src);
    const t = toks[p++];
    if (t.t === 'num') return { k: 'lit', v: Number(t.v) };
    if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'bool') return { k: 'lit', v: t.v === '1' };
    if (t.t === 'na') return { k: 'lit', v: null };
    if (t.t === 'op' && t.v === '(') { const e = orE(); take(')'); return e; }
    if (t.t === 'id') {
      if (peek('(')) {
        p++;
        const args: Node[] = [];
        if (!peek(')')) { args.push(orE()); while (peek(',')) { p++; args.push(orE()); } }
        take(')');
        return { k: 'call', name: t.v, args };
      }
      return { k: 'col', name: t.v };
    }
    return fail(`unexpected "${t.v}" in expression: ${src}`);
  };
  const e = orE();
  if (p < toks.length) fail(`unexpected "${toks[p].v}" in expression: ${src}`);
  return e;
}

type Scope = { df: DataFrame; env: Dict | null; n: number };

function evalCall(name: string, args: Node[], sc: Scope): unknown {
  const ev = (i: number) => evalNode(args[i], sc);
  const need = (k: number) => { if (args.length !== k) fail(`${name}() takes ${k} argument${k === 1 ? '' : 's'} in an expression`); };
  if (name === 'n') { need(0); return sc.n; }
  if (name === 'I' || name === 'c') { need(1); return ev(0); }
  if (MATH1[name]) { need(1); return applyMath(name, ev(0)); }
  if (name === 'round') { const v = ev(0); const d = args.length > 1 ? (ev(1) as number) : 0; return Array.isArray(v) ? v.map((x) => roundTo(x, d)) : roundTo(v, d); }
  if (name === 'is_na') { need(1); const v = ev(0); return Array.isArray(v) ? v.map(isNA) : isNA(v); }
  if (name === 'ifelse') {
    need(3);
    const c = ev(0), a = ev(1), b = ev(2);
    if (!Array.isArray(c)) return isNA(c) ? null : c ? a : b;
    return c.map((ci, i) => (isNA(ci) ? null : ci ? asVec(a)[i % asVec(a).length] : asVec(b)[i % asVec(b).length]));
  }
  const aggs: Record<string, (v: Vec, r: boolean) => unknown> = {
    mean: stat_mean, sum: stat_sum, sd: stat_sd, var: stat_var, median: stat_median, min: stat_min, max: stat_max,
  };
  if (aggs[name]) {
    const v = asVec(ev(0));
    const naRm = args.length > 1 ? !!ev(1) : false;
    return aggs[name](v, naRm);
  }
  if (name === 'length') { need(1); return asVec(ev(0)).length; }
  if (name === 'n_distinct') { need(1); return uniqueSorted(asVec(ev(0))).length; }
  return fail(`unknown function ${name}() in expression`);
}

function evalNode(nd: Node, sc: Scope): unknown {
  switch (nd.k) {
    case 'lit': return nd.v;
    case 'col': {
      if (sc.df.names.indexOf(nd.name as string) >= 0) return sc.df.columns[nd.name as string];
      if (sc.env && Object.prototype.hasOwnProperty.call(sc.env, nd.name as string)) return sc.env[nd.name as string];
      return fail(`unknown column "${nd.name}" (columns: ${sc.df.names.join(', ')})`);
    }
    case 'neg': return recycle(evalNode(nd.a as Node, sc), -1, (x, y) => arith('*', x, y));
    case 'not': {
      const v = evalNode(nd.a as Node, sc);
      const one = (x: unknown) => (isNA(x) ? null : !x);
      return Array.isArray(v) ? v.map(one) : one(v);
    }
    case 'arith': return recycle(evalNode(nd.a as Node, sc), evalNode(nd.b as Node, sc), (x, y) => arith(nd.op as string, x, y));
    case 'cmp': return recycle(evalNode(nd.a as Node, sc), evalNode(nd.b as Node, sc), (x, y) => compare(nd.op as string, x, y));
    case 'logic': return recycle(evalNode(nd.a as Node, sc), evalNode(nd.b as Node, sc), (x, y) => logic(nd.op as string, x, y));
    case 'call': return evalCall(nd.name as string, nd.args as Node[], sc);
  }
  return fail('bad expression');
}

function evalIn(df: DataFrame, expr: string, env: Dict | null): unknown {
  return evalNode(parseExpr(expr), { df, env, n: nrowOf(df) });
}
function fullColumn(v: unknown, n: number): Vec {
  const vv = asVec(v);
  if (vv.length === n) return vv.slice();
  if (vv.length === 1) return rep(vv, n);
  return fail(`expression gave ${vv.length} values for ${n} rows`);
}

// ---------------- data frame verbs ----------------
type Caller = (fn: Fn, args: unknown[]) => unknown;

function rowMask(df: DataFrame, cond: unknown, call: Caller, env: Dict | null): unknown[] {
  const n = nrowOf(df);
  if (isFn(cond)) { const out: unknown[] = []; for (let i = 0; i < n; i++) out.push(call(cond, [dfRow(df, i)])); return out; }
  if (typeof cond !== 'string') fail('give a condition as text, e.g. "age > 30", or as a function row -> ...');
  return fullColumn(evalIn(df, cond as string, env), n);
}

function groupKeys(df: DataFrame): { keys: string[]; groups: number[][]; vals: Vec[] } {
  const by = df.groups ?? [];
  const n = nrowOf(df);
  const keys: string[] = []; const groups: number[][] = []; const vals: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const vs = by.map((g) => df.columns[g][i]);
    const key = vs.map((v) => cellText(v)).join('\u0001');
    let gi = keys.indexOf(key);
    if (gi < 0) { keys.push(key); groups.push([]); vals.push(vs); gi = keys.length - 1; }
    groups[gi].push(i);
  }
  // order groups by their key values, like dplyr
  const order = vals.map((_, i) => i);
  for (let i = 1; i < order.length; i++) {
    const cur = order[i]; let j = i - 1;
    while (j >= 0) {
      let c = 0;
      for (let g = 0; g < by.length && c === 0; g++) c = cmpValues(vals[order[j]][g], vals[cur][g]);
      if (c <= 0) break;
      order[j + 1] = order[j]; j--;
    }
    order[j + 1] = cur;
  }
  return { keys: order.map((i) => keys[i]), groups: order.map((i) => groups[i]), vals: order.map((i) => vals[i]) };
}

function dfSummarise(df: DataFrame, specs: Dict, env: Dict | null, call: Caller): DataFrame {
  const by = df.groups ?? [];
  const g = by.length ? groupKeys(df) : { groups: [Array.from({ length: nrowOf(df) }, (_, i) => i)], vals: [[]] as Vec[] };
  const names = by.slice();
  const cols: Record<string, Vec> = {};
  by.forEach((b, bi) => { cols[b] = g.vals.map((v) => v[bi]); });
  for (const name of Object.keys(specs)) {
    names.push(name);
    cols[name] = g.groups.map((rows) => {
      const sub = dfTake(df, rows);
      const spec = specs[name];
      const v = isFn(spec) ? call(spec, [sub]) : evalIn(sub, String(spec), env);
      if (Array.isArray(v)) { if (v.length !== 1) fail(`summary "${name}" must give one value per group`); return v[0]; }
      return v;
    });
  }
  return makeDF(names, cols);
}

function tabulate(v: unknown): DataFrame {
  const vals = asVec(v);
  const lv = isFactor(v) ? ((v as Dict).levels as Vec) : uniqueSorted(vals);
  const counts = lv.map((l) => vals.filter((x) => x === l).length);
  const names = ['value', 'n'];
  const cols: Record<string, Vec> = { value: lv.slice(), n: counts };
  const nas = vals.filter(isNA).length;
  if (nas > 0) { cols.value.push(null); cols.n.push(nas); }
  return makeDF(names, cols);
}

// ---------------- matrices & arrays ----------------
type Mat = number[][];
function mat_new(data: Vec, nrow: number, ncol: number, byrow: boolean): Mat {
  if (data.length === 0) fail('mat_new() needs data');
  const m: Mat = [];
  for (let i = 0; i < nrow; i++) {
    const row: number[] = [];
    for (let j = 0; j < ncol; j++) row.push(data[(byrow ? i * ncol + j : j * nrow + i) % data.length] as number);
    m.push(row);
  }
  return m;
}
function needMat(v: unknown, who: string): Mat {
  if (!Array.isArray(v) || v.length === 0 || !v.every((r) => Array.isArray(r))) fail(`${who}() needs a matrix (a list of rows)`);
  const w = (v as Mat)[0].length;
  if (!(v as Mat).every((r) => r.length === w)) fail(`${who}(): all rows must have the same length`);
  return v as Mat;
}
function mat_t(a: Mat): Mat {
  const out: Mat = [];
  for (let j = 0; j < a[0].length; j++) { const r: number[] = []; for (let i = 0; i < a.length; i++) r.push(a[i][j]); out.push(r); }
  return out;
}
function mat_mul(a: Mat, b: Mat): Mat {
  if (a[0].length !== b.length) fail(`mat_mul(): ${a.length}x${a[0].length} times ${b.length}x${b[0].length} does not fit`);
  const out: Mat = [];
  for (let i = 0; i < a.length; i++) {
    const r: number[] = [];
    for (let j = 0; j < b[0].length; j++) { let s = 0; for (let k = 0; k < b.length; k++) s += a[i][k] * b[k][j]; r.push(s); }
    out.push(r);
  }
  return out;
}
function mat_inv(a0: Mat): Mat {
  const n = a0.length;
  if (a0[0].length !== n) fail('mat_inv() needs a square matrix');
  const a = a0.map((r) => r.slice());
  const inv: Mat = a.map((_, i) => a.map((__, j) => (i === j ? 1 : 0)));
  let scale = 0;
  for (const r of a) for (const x of r) if (Math.abs(x) > scale) scale = Math.abs(x);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
    if (Math.abs(a[piv][c]) <= 1e-10 * (scale || 1)) fail('matrix is singular (columns depend on each other)');
    if (piv !== c) { const t = a[c]; a[c] = a[piv]; a[piv] = t; const u = inv[c]; inv[c] = inv[piv]; inv[piv] = u; }
    const d = a[c][c];
    for (let j = 0; j < n; j++) { a[c][j] /= d; inv[c][j] /= d; }
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      if (f === 0) continue;
      for (let j = 0; j < n; j++) { a[r][j] -= f * a[c][j]; inv[r][j] -= f * inv[c][j]; }
    }
  }
  return inv;
}

function array_new(data: Vec, dims: number[]): Dict {
  let total = 1; for (const d of dims) total *= d;
  const out: Vec = [];
  for (let i = 0; i < total; i++) out.push(data.length ? data[i % data.length] : null);
  return { class: 'array', dim: dims.slice(), data: out };
}
function arrayIndex(a: Dict, idx: number[]): number {
  const dims = a.dim as number[];
  if (idx.length !== dims.length) fail(`array has ${dims.length} dimensions, got ${idx.length} indexes`);
  let off = 0, mul = 1;
  for (let k = 0; k < dims.length; k++) {
    if (idx[k] < 1 || idx[k] > dims[k]) fail(`index ${idx[k]} is outside 1..${dims[k]}`);
    off += (idx[k] - 1) * mul; mul *= dims[k];
  }
  return off;
}

// ---------------- distributions ----------------
function lgamma(x: number): number {
  const g = [76.18009172947146, -86.50532032941678, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  let y = x; const tmp0 = x + 5.5; const tmp = tmp0 - (x + 0.5) * Math.log(tmp0);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) { y += 1; ser += g[j] / y; }
  return -tmp + Math.log(2.5066282746310007 * ser / x);
}
function betacf(a: number, b: number, x: number): number {
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < 1e-300) d = 1e-300;
  d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return h;
}
function ibeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return bt * betacf(a, b, x) / a;
  return 1 - bt * betacf(b, a, 1 - x) / b;
}
/** Two-sided p-value of a t statistic. */
export function pt2(t: number, df: number): number {
  if (!Number.isFinite(t)) return 0;
  return ibeta(df / 2, 0.5, df / (df + t * t));
}
/** Upper-tail p-value of an F statistic. */
function pf(f: number, d1: number, d2: number): number {
  if (f <= 0) return 1;
  return ibeta(d2 / 2, d1 / 2, d2 / (d2 + d1 * f));
}
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) {
    let sum = 1 / a, del = sum, ap = a;
    for (let n = 0; n < 500; n++) { ap += 1; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 3e-14) break; }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i <= 500; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}
function pchisq_upper(x: number, df: number): number { return gammaQ(df / 2, x / 2); }

// ---------------- formulas & linear models ----------------
function splitTop(s: string, seps: string): { parts: string[]; signs: string[] } {
  const parts: string[] = []; const signs: string[] = [];
  let depth = 0, cur = '', sign = '+';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (depth === 0 && seps.indexOf(c) >= 0) {
      if (cur.trim() !== '' || parts.length > 0) { parts.push(cur.trim()); signs.push(sign); }
      sign = c; cur = '';
      continue;
    }
    cur += c;
  }
  parts.push(cur.trim()); signs.push(sign);
  return { parts, signs };
}

/** Expands the right side of a formula into term labels ("x1", "x1:x2") and the intercept flag. */
export function formula_terms(rhs: string, df: DataFrame, response: string): { terms: string[]; intercept: boolean } {
  const { parts, signs } = splitTop(rhs, '+-');
  let intercept = true;
  const terms: string[] = [];
  const add = (t: string) => { if (terms.indexOf(t) < 0) terms.push(t); };
  const drop: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p === '') continue;
    if (p === '1') { intercept = signs[i] === '+' ? intercept : false; continue; }
    if (p === '0') { intercept = false; continue; }
    const expanded: string[] = [];
    if (p === '.') { for (const k of df.names) if (k !== response) expanded.push(k); }
    else {
      const star = splitTop(p, '*').parts;
      if (star.length > 1) {
        const n = star.length;
        for (let mask = 1; mask < (1 << n); mask++) {
          const chosen: string[] = [];
          for (let b = 0; b < n; b++) if (mask & (1 << b)) chosen.push(star[b]);
          expanded.push(chosen.join(':'));
        }
      } else expanded.push(splitTop(p, ':').parts.join(':'));
    }
    for (const t of expanded) { if (signs[i] === '-') drop.push(t); else add(t); }
  }
  const kept = terms.filter((t) => drop.indexOf(t) < 0);
  // main effects first, then two-way interactions, then higher (like R)
  const order = (t: string) => splitTop(t, ':').parts.length;
  const sorted: string[] = [];
  for (let k = 1; k <= 8; k++) for (const t of kept) if (order(t) === k) sorted.push(t);
  return { terms: sorted, intercept };
}

type Design = { X: number[][]; names: string[]; rows: number[]; y: number[] | null; yName: string; terms: string[]; intercept: boolean; xlev: Record<string, Vec> };

function termColumns(df: DataFrame, factorPart: string, xlev: Record<string, Vec>, rows: number[]): { names: string[]; cols: number[][] } {
  const v = fullColumn(evalIn(df, factorPart, null), nrowOf(df));
  const vals = rows.map((i) => v[i]);
  const categorical = isFactor(v) || vals.some((x) => typeof x === 'string') || vals.some((x) => typeof x === 'boolean');
  if (!categorical) return { names: [factorPart], cols: [vals.map((x) => x as number)] };
  if (!xlev[factorPart]) xlev[factorPart] = uniqueSorted(vals.map((x) => (typeof x === 'boolean' ? (x ? 'TRUE' : 'FALSE') : x)));
  const lv = xlev[factorPart];
  const names: string[] = []; const cols: number[][] = [];
  for (let k = 1; k < lv.length; k++) {
    names.push(factorPart + String(lv[k]));
    cols.push(vals.map((x) => ((typeof x === 'boolean' ? (x ? 'TRUE' : 'FALSE') : x) === lv[k] ? 1 : 0)));
  }
  return { names, cols };
}

function buildDesign(formula: string, df: DataFrame, xlevIn: Record<string, Vec> | null, withResponse: boolean, termsIn?: { terms: string[]; intercept: boolean }): Design {
  const tilde = formula.indexOf('~');
  if (tilde < 0) fail('a formula needs "~", e.g. "y ~ x1 + x2"');
  const yName = formula.slice(0, tilde).trim();
  const rhs = formula.slice(tilde + 1).trim();
  const { terms, intercept } = termsIn ?? formula_terms(rhs, df, yName);
  const n = nrowOf(df);
  // rows with any missing value in the variables used are dropped (na.omit)
  const used: Vec[] = [];
  if (withResponse) used.push(fullColumn(evalIn(df, yName, null), n));
  const parts: string[] = [];
  for (const t of terms) for (const f of splitTop(t, ':').parts) if (parts.indexOf(f) < 0) parts.push(f);
  for (const f of parts) used.push(fullColumn(evalIn(df, f, null), n));
  const rows: number[] = [];
  for (let i = 0; i < n; i++) if (used.every((c) => !isNA(c[i]))) rows.push(i);
  const xlev: Record<string, Vec> = xlevIn ? { ...xlevIn } : {};
  const names: string[] = []; const cols: number[][] = [];
  if (intercept) { names.push('(Intercept)'); cols.push(rows.map(() => 1)); }
  for (const t of terms) {
    const fs = splitTop(t, ':').parts;
    let acc: { names: string[]; cols: number[][] } = { names: [''], cols: [rows.map(() => 1)] };
    for (const f of fs) {
      const tc = termColumns(df, f, xlev, rows);
      const next: { names: string[]; cols: number[][] } = { names: [], cols: [] };
      for (let a = 0; a < acc.names.length; a++) for (let b = 0; b < tc.names.length; b++) {
        next.names.push(acc.names[a] === '' ? tc.names[b] : acc.names[a] + ':' + tc.names[b]);
        next.cols.push(acc.cols[a].map((x, i) => x * tc.cols[b][i]));
      }
      acc = next;
    }
    for (let k = 0; k < acc.names.length; k++) { names.push(acc.names[k]); cols.push(acc.cols[k]); }
  }
  const X = rows.map((_, i) => cols.map((c) => c[i]));
  let y: number[] | null = null;
  if (withResponse) {
    const yc = used[0];
    y = rows.map((i) => yc[i] as number);
    if (y.some((v) => !isNum(v))) fail(`the response "${yName}" must be numeric`);
  }
  return { X, names, rows, y, yName, terms, intercept, xlev };
}

export function lm(formula: string, df: DataFrame): Dict {
  const d = buildDesign(formula, df, null, true);
  const n = d.X.length, p = d.names.length;
  if (p === 0) fail('the model has no terms');
  if (n <= p) fail(`not enough complete rows (${n}) for ${p} coefficients`);
  const Xt = mat_t(d.X);
  const XtXi = mat_inv(mat_mul(Xt, d.X));
  const Xty = mat_mul(Xt, (d.y as number[]).map((v) => [v]));
  const beta = mat_mul(XtXi, Xty).map((r) => r[0]);
  const fitted = d.X.map((row) => { let s = 0; for (let j = 0; j < p; j++) s += row[j] * beta[j]; return s; });
  const resid = (d.y as number[]).map((v, i) => v - fitted[i]);
  let rss = 0; for (const r of resid) rss += r * r;
  const dfRes = n - p;
  const sigma2 = rss / dfRes;
  const ym = stat_mean(d.y as number[], false) as number;
  let tss = 0;
  for (const v of d.y as number[]) tss += d.intercept ? (v - ym) * (v - ym) : v * v;
  const r2 = tss === 0 ? 0 : 1 - rss / tss;
  const dfModel = d.intercept ? p - 1 : p;
  const adj = 1 - (1 - r2) * ((n - (d.intercept ? 1 : 0)) / dfRes);
  const se = beta.map((_, j) => Math.sqrt(sigma2 * XtXi[j][j]));
  const tv = beta.map((b, j) => b / se[j]);
  const pv = tv.map((t) => pt2(t, dfRes));
  const fstat = dfModel > 0 ? ((tss - rss) / dfModel) / sigma2 : null;
  return {
    class: 'lm', formula, response: d.yName, terms: d.terms, intercept: d.intercept, xlevels: d.xlev,
    coef_names: d.names, coefficients: beta, std_errors: se, t_values: tv, p_values: pv,
    fitted, residuals: resid, rows: d.rows.map((i) => i + 1), sigma: Math.sqrt(sigma2), df_residual: dfRes,
    r_squared: r2, adj_r_squared: adj, f_statistic: fstat, f_df: [dfModel, dfRes],
    f_p_value: fstat === null ? null : pf(fstat, dfModel, dfRes), n,
  };
}

function needModel(m: unknown, who: string): Dict {
  if (classAttr(m).indexOf('lm') < 0) fail(`${who}() needs a model made with lm()`);
  return m as Dict;
}

export function predict(m: Dict, df: DataFrame): Vec {
  const formula = String(m.formula);
  const tilde = formula.indexOf('~');
  const rhsOnly = '~' + formula.slice(tilde + 1);
  const d = buildDesign(rhsOnly, df, m.xlevels as Record<string, Vec>, false, { terms: m.terms as string[], intercept: !!m.intercept });
  const names = m.coef_names as string[];
  const beta = m.coefficients as number[];
  const out: Vec = [];
  for (let i = 0; i < nrowOf(df); i++) out.push(null);
  d.rows.forEach((ri, k) => {
    let s = 0;
    for (let j = 0; j < names.length; j++) {
      const col = d.names.indexOf(names[j]);
      s += (col >= 0 ? d.X[k][col] : 0) * beta[j];
    }
    out[ri] = s;
  });
  return out;
}

function stars(p: number): string {
  if (p < 0.001) return '***'; if (p < 0.01) return '**'; if (p < 0.05) return '*'; if (p < 0.1) return '.'; return '';
}

function lmSummary(m: Dict): string {
  const names = m.coef_names as string[];
  const rows = names.map((nm, j) => [nm, fmt_num((m.coefficients as number[])[j], 4), fmt_num((m.std_errors as number[])[j], 4),
    fmt_num((m.t_values as number[])[j], 3), fmt_p((m.p_values as number[])[j], 4) + ' ' + stars((m.p_values as number[])[j])]);
  const head = ['', 'Estimate', 'Std. Error', 't value', 'Pr(>|t|)'];
  const w = head.map((h, k) => Math.max(h.length, ...rows.map((r) => r[k].length)));
  const line = (r: string[]) => r.map((c, k) => (k === 0 ? padR(c, w[k]) : padL(c, w[k]))).join('  ').replace(/\s+$/, '');
  const resid = m.residuals as number[];
  const out = [
    `Call: lm(${m.formula})`, '',
    'Residuals:',
    `  Min ${fmt_num(stat_min(resid, false), 4)}  1Q ${fmt_num(stat_quantile(resid, 0.25, false), 4)}  Median ${fmt_num(stat_median(resid, false), 4)}  3Q ${fmt_num(stat_quantile(resid, 0.75, false), 4)}  Max ${fmt_num(stat_max(resid, false), 4)}`,
    '', 'Coefficients:', line(head), ...rows.map(line),
    "Signif. codes: 0 '***' 0.001 '**' 0.01 '*' 0.05 '.' 0.1",
    '',
    `Residual standard error: ${fmt_num(m.sigma, 4)} on ${m.df_residual} degrees of freedom`,
    `Multiple R-squared: ${fmt_num(m.r_squared, 4)}, Adjusted R-squared: ${fmt_num(m.adj_r_squared, 4)}`,
  ];
  if (m.f_statistic !== null) {
    const fd = m.f_df as number[];
    out.push(`F-statistic: ${fmt_num(m.f_statistic, 3)} on ${fd[0]} and ${fd[1]} DF, p-value: ${fmt_p(m.f_p_value, 6)}`);
  }
  return out.join('\n');
}

function numericSummary(v: Vec): string {
  const xs = v.filter((x) => !isNA(x));
  const nas = v.length - xs.length;
  const parts = [
    ['Min.', stat_min(xs, false)], ['1st Qu.', stat_quantile(xs, 0.25, false)], ['Median', stat_median(xs, false)],
    ['Mean', stat_mean(xs, false)], ['3rd Qu.', stat_quantile(xs, 0.75, false)], ['Max.', stat_max(xs, false)],
  ] as [string, unknown][];
  if (nas > 0) parts.push(["NA's", nas]);
  const cells = parts.map(([k, v2]) => { const s = fmt_num(v2, 4); const w = Math.max(k.length, s.length); return [padL(k, w), padL(s, w)]; });
  return cells.map((c) => c[0]).join('  ') + '\n' + cells.map((c) => c[1]).join('  ');
}

function factorSummary(f: Dict): string {
  const t = tabulate(f);
  return (t.columns.value as Vec).map((l, i) => `${cellText(l)}: ${t.columns.n[i]}`).join('\n');
}

function dfSummary(df: DataFrame): string {
  const blocks: string[] = [];
  for (const k of df.names) {
    const col = df.columns[k];
    let body: string;
    if (col.every((x) => isNA(x) || isNum(x))) body = numericSummary(col);
    else {
      const t = tabulate(col);
      const parts = (t.columns.value as Vec).map((l, i) => `${cellText(l)}: ${t.columns.n[i]}`);
      body = parts.slice(0, 6).join('  ') + (parts.length > 6 ? `  (+${parts.length - 6} more)` : '');
    }
    blocks.push(`${k}\n${body}`);
  }
  return `data frame: ${nrowOf(df)} rows x ${df.names.length} columns\n\n` + blocks.join('\n\n');
}

// ---------------- hypothesis tests & domain packages ----------------
function t_test(x: Vec, y: Vec | null, mu: number): Dict {
  const a = numsOf(x, true) as number[];
  if (a.length < 2) fail('t_test() needs at least 2 values');
  if (y === null) {
    const m = stat_mean(a, false) as number, s = stat_sd(a, false) as number;
    const t = (m - mu) / (s / Math.sqrt(a.length));
    const df = a.length - 1;
    return { class: 'htest', method: 'One Sample t-test', statistic: t, df, p_value: pt2(t, df), estimate: m };
  }
  const b = numsOf(y, true) as number[];
  if (b.length < 2) fail('t_test() needs at least 2 values in each group');
  const ma = stat_mean(a, false) as number, mb = stat_mean(b, false) as number;
  const va = (stat_var(a, false) as number) / a.length, vb = (stat_var(b, false) as number) / b.length;
  const t = (ma - mb - mu) / Math.sqrt(va + vb);
  const df = (va + vb) * (va + vb) / (va * va / (a.length - 1) + vb * vb / (b.length - 1));
  return { class: 'htest', method: "Welch Two Sample t-test", statistic: t, df, p_value: pt2(t, df), estimate: [ma, mb] };
}

function chisq_test(table: unknown): Dict {
  const m = needMat(table, 'chisq_test');
  const R = m.length, C = m[0].length;
  const rs = m.map((r) => r.reduce((s, x) => s + x, 0));
  const cs: number[] = [];
  for (let j = 0; j < C; j++) { let s = 0; for (let i = 0; i < R; i++) s += m[i][j]; cs.push(s); }
  let tot = 0; for (const s of rs) tot += s;
  let x2 = 0;
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { const e = rs[i] * cs[j] / tot; if (e === 0) fail('chisq_test(): a row or column is all zero'); x2 += (m[i][j] - e) ** 2 / e; }
  const df = (R - 1) * (C - 1);
  return { class: 'htest', method: "Pearson's Chi-squared test", statistic: x2, df, p_value: pchisq_upper(x2, df) };
}

function htestText(h: Dict): string {
  const out = [String(h.method), `t = ${fmt_num(h.statistic, 4)}, df = ${fmt_num(h.df, 4)}, p-value = ${fmt_p(h.p_value, 6)}`];
  if (String(h.method).indexOf('Chi') >= 0) out[1] = `X-squared = ${fmt_num(h.statistic, 4)}, df = ${fmt_num(h.df, 4)}, p-value = ${fmt_p(h.p_value, 6)}`;
  const est = h.estimate;
  if (Array.isArray(est)) out.push(`means: ${est.map((e) => fmt_num(e, 4)).join(' ')}`);
  else if (est !== undefined) out.push(`mean: ${fmt_num(est, 4)}`);
  return out.join('\n');
}

function km_fit(times: Vec, events: Vec): DataFrame {
  const t = numsOf(times, false), e = numsOf(events, false);
  if (t === null || e === null) fail('km_fit(): times and events cannot have missing values');
  if ((t as number[]).length !== (e as number[]).length) fail('km_fit(): times and events must have the same length');
  const uniq = uniqueSorted(t as number[]) as number[];
  const outT: Vec = [], risk: Vec = [], ev: Vec = [], surv: Vec = [];
  let s = 1;
  for (const u of uniq) {
    let atRisk = 0, d = 0;
    for (let i = 0; i < (t as number[]).length; i++) {
      if ((t as number[])[i] >= u) atRisk++;
      if ((t as number[])[i] === u && (e as number[])[i] === 1) d++;
    }
    if (d === 0) continue;
    s = s * (1 - d / atRisk);
    outT.push(u); risk.push(atRisk); ev.push(d); surv.push(s);
  }
  return makeDF(['time', 'n_risk', 'n_event', 'survival'], { time: outT, n_risk: risk, n_event: ev, survival: surv });
}

function haversine_km(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function gc_content(seq: string): number {
  const s = seq.toUpperCase(); let gc = 0, n = 0;
  for (const c of s) { if ('ACGTU'.indexOf(c) < 0) continue; n++; if (c === 'G' || c === 'C') gc++; }
  return n === 0 ? NaN : gc / n;
}
function reverse_complement(seq: string): string {
  const map: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G', a: 't', t: 'a', g: 'c', c: 'g', N: 'N', n: 'n' };
  let out = '';
  for (let i = seq.length - 1; i >= 0; i--) out += map[seq[i]] ?? seq[i];
  return out;
}
function durbin_watson(m: Dict): number {
  const r = needModel(m, 'durbin_watson').residuals as number[];
  let num = 0, den = 0;
  for (let i = 0; i < r.length; i++) { den += r[i] * r[i]; if (i > 0) num += (r[i] - r[i - 1]) ** 2; }
  return num / den;
}
function lagVec(v: Vec, k: number): Vec {
  const out: Vec = [];
  for (let i = 0; i < v.length; i++) out.push(i - k >= 0 && i - k < v.length ? v[i - k] : null);
  return out;
}

export const PACKAGES: Record<string, string[]> = {
  stats: ['mean_of', 'median', 'sd', 'variance', 'quantile', 'cor', 'lm', 'predict', 'coef', 'residuals', 't_test', 'chisq_test'],
  survival: ['km_fit'],
  clinical: ['t_test', 'chisq_test', 'km_fit'],
  econometrics: ['lm', 'durbin_watson', 'lag'],
  spatial: ['haversine_km'],
  bioinfo: ['gc_content', 'reverse_complement'],
  graphics: ['ggplot', 'aes', 'geom_point', 'geom_line', 'geom_col', 'geom_bar', 'geom_histogram', 'geom_smooth', 'labs', 'facet_wrap', 'gg_render', 'autoplot'],
  reports: ['knit', 'interactive_app', 'app_slider', 'app_select'],
};

// ---------------- grammar of graphics ----------------
const PALETTE = ['#1b9e77', '#d95f02', '#7570b3', '#e7298a', '#66a61e', '#e6ab02', '#a6761d', '#666666'];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f2 = (x: number) => fmt_num(x, 2);

function niceTicks(lo: number, hi: number): number[] {
  let span = hi - lo;
  if (span <= 0) span = Math.abs(hi) > 0 ? Math.abs(hi) : 1;
  const raw = span / 5;
  let mag = 1;
  while (mag * 10 <= raw) mag *= 10;
  while (mag > raw) mag /= 10;
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const ticks: number[] = [];
  let k = Math.ceil(lo / step - 1e-9);
  while (k * step <= hi + step * 1e-9 && ticks.length < 50) { ticks.push(roundTo(k * step, 10) as number); k++; }
  return ticks;
}

function cloneSpec(p: unknown): Dict {
  if (classAttr(p)[0] !== 'ggplot') fail('this needs a plot made with ggplot(df, aes(...))');
  const s = p as Dict;
  return { class: 'ggplot', data: s.data, aes: s.aes, layers: (s.layers as Vec).slice(), labels: { ...(s.labels as Dict) }, facet: s.facet };
}

function aesFrom(args: unknown[]): Dict {
  if (args.length === 1 && isDict(args[0])) return { ...(args[0] as Dict) };
  const keys = ['x', 'y', 'color', 'size'];
  const out: Dict = {};
  args.forEach((a, i) => { if (i < keys.length && !isNA(a)) out[keys[i]] = String(a); });
  return out;
}

type Panel = { title: string; rows: number[] };

function gg_render(spec: Dict, width: number, height: number): string {
  const df = spec.data as DataFrame;
  const aes = spec.aes as Dict;
  const layers = spec.layers as Dict[];
  if (layers.length === 0) fail('add a layer first, e.g. |> geom_point()');
  const n = nrowOf(df);
  const col = (k: string): Vec | null => (aes[k] ? fullColumn(evalIn(df, String(aes[k]), null), n) : null);
  const xv = col('x');
  if (!xv) fail('aes() needs an x column');
  const yv = col('y');
  const cv = col('color');
  const discreteX = (xv as Vec).some((v) => typeof v === 'string' || typeof v === 'boolean');
  const xLevels = discreteX ? uniqueSorted(xv as Vec) : [];
  const cLevels = cv ? uniqueSorted(cv) : [];
  const colorOf = (i: number) => (cv ? PALETTE[Math.max(0, cLevels.indexOf(cv[i])) % PALETTE.length] : PALETTE[0]);

  // statistics per layer -> drawable marks in data units
  type Mark = { kind: string; pts: { x: number; y: number; i: number; c: string; w?: number }[]; panelRows: number[] };
  const panels: Panel[] = [];
  if (spec.facet) {
    const fv = fullColumn(evalIn(df, String(spec.facet), null), n);
    for (const lv of uniqueSorted(fv)) {
      const rows: number[] = []; for (let i = 0; i < n; i++) if (fv[i] === lv) rows.push(i);
      panels.push({ title: `${spec.facet} = ${cellText(lv)}`, rows });
    }
  } else panels.push({ title: '', rows: Array.from({ length: n }, (_, i) => i) });

  const xNum = (i: number): number => (discreteX ? xLevels.indexOf((xv as Vec)[i]) + 1 : ((xv as Vec)[i] as number));
  const marksFor = (rows: number[]): Mark[] => {
    const marks: Mark[] = [];
    for (const L of layers) {
      const g = String(L.geom);
      const ok = rows.filter((i) => !isNA((xv as Vec)[i]) && (g === 'bar' || g === 'histogram' || (yv && !isNA(yv[i]))));
      if (g === 'point' || g === 'line') {
        const groups = cv ? cLevels.map((lv) => ok.filter((i) => cv[i] === lv)) : [ok];
        for (const grp of groups) {
          const pts = grp.map((i) => ({ x: xNum(i), y: (yv as Vec)[i] as number, i, c: colorOf(i) }));
          if (g === 'line') pts.sort((a, b) => a.x - b.x);
          marks.push({ kind: g, pts, panelRows: rows });
        }
      } else if (g === 'col' || g === 'bar') {
        const lvls = discreteX ? xLevels : uniqueSorted(ok.map((i) => (xv as Vec)[i]));
        const pts = lvls.map((lv) => {
          const sel = ok.filter((i) => (xv as Vec)[i] === lv);
          let h = sel.length;
          if (g === 'col') { h = 0; for (const i of sel) h += (yv as Vec)[i] as number; }
          return { x: discreteX ? xLevels.indexOf(lv) + 1 : (lv as number), y: h, i: sel[0] ?? 0, c: PALETTE[0], w: 0.8 };
        });
        marks.push({ kind: 'rect', pts, panelRows: rows });
      } else if (g === 'histogram') {
        if (discreteX) fail('geom_histogram() needs a numeric x');
        const vals = ok.map((i) => (xv as Vec)[i] as number);
        const bins = Math.max(1, Math.floor(L.bins as number));
        const lo = stat_min(vals, false) as number, hi = stat_max(vals, false) as number;
        const bw = hi > lo ? (hi - lo) / bins : 1;
        const counts = new Array(bins).fill(0);
        for (const v of vals) { let b = Math.floor((v - lo) / bw); if (b >= bins) b = bins - 1; counts[b]++; }
        marks.push({ kind: 'rect', pts: counts.map((c, b) => ({ x: lo + (b + 0.5) * bw, y: c, i: 0, c: PALETTE[0], w: bw })), panelRows: rows });
      } else if (g === 'smooth') {
        if (discreteX || !yv) fail('geom_smooth() needs numeric x and y');
        const sub = makeDF(['x', 'y'], { x: ok.map((i) => (xv as Vec)[i]), y: ok.map((i) => (yv as Vec)[i]) });
        if (ok.length < 3) continue;
        const m = lm('y ~ x', sub);
        const xs = ok.map((i) => (xv as Vec)[i] as number);
        const lo = stat_min(xs, false) as number, hi = stat_max(xs, false) as number;
        const b = m.coefficients as number[];
        marks.push({ kind: 'smooth', pts: [{ x: lo, y: b[0] + b[1] * lo, i: 0, c: '#3366ff' }, { x: hi, y: b[0] + b[1] * hi, i: 0, c: '#3366ff' }], panelRows: rows });
      } else fail('unknown geom ' + g);
    }
    return marks;
  };
  const allMarks = panels.map((p) => marksFor(p.rows));

  // shared scales
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const ms of allMarks) for (const m of ms) for (const p of m.pts) {
    const hw = m.kind === 'rect' ? (p.w ?? 0.8) / 2 : 0;
    if (p.x - hw < xmin) xmin = p.x - hw; if (p.x + hw > xmax) xmax = p.x + hw;
    if (p.y < ymin) ymin = p.y; if (p.y > ymax) ymax = p.y;
    if (m.kind === 'rect' && 0 < ymin) ymin = 0;
  }
  if (!Number.isFinite(xmin)) { xmin = 0; xmax = 1; ymin = 0; ymax = 1; }
  if (discreteX) { xmin = 0.4; xmax = xLevels.length + 0.6; }
  const yt = niceTicks(ymin, ymax);
  if (yt.length) { if (yt[0] < ymin) ymin = yt[0]; if (yt[yt.length - 1] > ymax) ymax = yt[yt.length - 1]; }
  if (ymax === ymin) { ymax = ymin + 1; }
  const xt = discreteX ? [] : niceTicks(xmin, xmax);

  const labels = spec.labels as Dict;
  const legendW = cv ? 120 : 0;
  const top = labels.title ? 40 : 16;
  const cols = Math.min(panels.length, 3);
  const prow = Math.ceil(panels.length / cols);
  const left = 56, bottom = 46;
  const pw = (width - left - 16 - legendW) / cols, ph = (height - top - bottom) / prow;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${f2(width)}" height="${f2(height)}" viewBox="0 0 ${f2(width)} ${f2(height)}" font-family="sans-serif" font-size="11">`);
  out.push(`<rect width="${f2(width)}" height="${f2(height)}" fill="#ffffff"/>`);
  if (labels.title) out.push(`<text x="${left}" y="24" font-size="15" font-weight="bold">${esc(String(labels.title))}</text>`);
  panels.forEach((panel, pi) => {
    const ox = left + (pi % cols) * pw, oy = top + Math.floor(pi / cols) * ph;
    const iw = pw - 10, ih = ph - (panel.title ? 22 : 8);
    const py0 = oy + (panel.title ? 18 : 4);
    const sx = (x: number) => ox + ((x - xmin) / (xmax - xmin)) * iw;
    const sy = (y: number) => py0 + ih - ((y - ymin) / (ymax - ymin)) * ih;
    out.push(`<rect x="${f2(ox)}" y="${f2(py0)}" width="${f2(iw)}" height="${f2(ih)}" fill="#ebebeb"/>`);
    if (panel.title) out.push(`<text x="${f2(ox + iw / 2)}" y="${f2(oy + 13)}" text-anchor="middle">${esc(panel.title)}</text>`);
    for (const t of yt) out.push(`<line x1="${f2(ox)}" x2="${f2(ox + iw)}" y1="${f2(sy(t))}" y2="${f2(sy(t))}" stroke="#ffffff"/>`);
    for (const t of xt) out.push(`<line x1="${f2(sx(t))}" x2="${f2(sx(t))}" y1="${f2(py0)}" y2="${f2(py0 + ih)}" stroke="#ffffff"/>`);
    if (pi % cols === 0) for (const t of yt) out.push(`<text x="${f2(ox - 4)}" y="${f2(sy(t) + 4)}" text-anchor="end">${esc(fmt_num(t, 4))}</text>`);
    if (Math.floor(pi / cols) === prow - 1 || pi + cols >= panels.length) {
      if (discreteX) xLevels.forEach((lv, k) => out.push(`<text x="${f2(sx(k + 1))}" y="${f2(py0 + ih + 14)}" text-anchor="middle">${esc(cellText(lv))}</text>`));
      else for (const t of xt) out.push(`<text x="${f2(sx(t))}" y="${f2(py0 + ih + 14)}" text-anchor="middle">${esc(fmt_num(t, 4))}</text>`);
    }
    for (const m of allMarks[pi]) {
      if (m.kind === 'point') for (const p of m.pts) out.push(`<circle cx="${f2(sx(p.x))}" cy="${f2(sy(p.y))}" r="3" fill="${p.c}"/>`);
      else if (m.kind === 'line' || m.kind === 'smooth') {
        if (m.pts.length < 2) continue;
        const d = m.pts.map((p, k) => `${k ? 'L' : 'M'}${f2(sx(p.x))},${f2(sy(p.y))}`).join(' ');
        out.push(`<path d="${d}" fill="none" stroke="${m.pts[0].c}" stroke-width="${m.kind === 'smooth' ? 2 : 1.5}"/>`);
      } else if (m.kind === 'rect') for (const p of m.pts) {
        const w = p.w ?? 0.8;
        const x0 = sx(p.x - w / 2), x1 = sx(p.x + w / 2), y0 = sy(Math.max(p.y, 0)), y1 = sy(Math.min(p.y, 0));
        out.push(`<rect x="${f2(x0)}" y="${f2(y0)}" width="${f2(x1 - x0)}" height="${f2(y1 - y0)}" fill="${p.c}" stroke="#ffffff"/>`);
      }
    }
  });
  const xl = labels.x ?? aes.x, yl = labels.y ?? (aes.y ?? 'count');
  out.push(`<text x="${f2(left + (width - left - legendW) / 2)}" y="${f2(height - 8)}" text-anchor="middle">${esc(String(xl))}</text>`);
  out.push(`<text transform="translate(14,${f2(top + (height - top - bottom) / 2)}) rotate(-90)" text-anchor="middle">${esc(String(yl))}</text>`);
  if (cv) {
    const lx = width - legendW + 10;
    out.push(`<text x="${f2(lx)}" y="${f2(top + 10)}" font-weight="bold">${esc(String(labels.color ?? aes.color))}</text>`);
    cLevels.forEach((lv, k) => {
      out.push(`<rect x="${f2(lx)}" y="${f2(top + 18 + k * 16)}" width="10" height="10" fill="${PALETTE[k % PALETTE.length]}"/>`);
      out.push(`<text x="${f2(lx + 16)}" y="${f2(top + 27 + k * 16)}">${esc(cellText(lv))}</text>`);
    });
  }
  out.push('</svg>');
  return out.join('\n');
}

// ---------------- literate programming & interactive apps ----------------
function inlineMd(s: string): string {
  let t = esc(s);
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  t = t.replace(/\$([^$]+)\$/g, '<span class="math">$1</span>');
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  return t;
}

export function knit(md: string): string {
  if (!sourceRunner) fail('knit() is not available in this runtime');
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = ['<article class="sdev-knit">'];
  let code = '';
  let printed = 0;
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) { html.push('<p>' + para.map(inlineEval).join(' ') + '</p>'); para = []; }
    if (list.length) { html.push('<ul>' + list.map((l) => '<li>' + inlineEval(l) + '</li>').join('') + '</ul>'); list = []; }
  };
  const run = (src: string) => { const r = (sourceRunner as NonNullable<typeof sourceRunner>)(src); return r; };
  function inlineEval(text: string): string {
    const parts = text.split(/`sdev ([^`]+)`/);
    let out = '';
    for (let k = 0; k < parts.length; k++) {
      if (k % 2 === 0) { out += inlineMd(parts[k]); continue; }
      const r = run(code + '\nspeak(' + parts[k] + ')');
      out += '<code class="value">' + esc(r.ok ? (r.lines[r.lines.length - 1] ?? '') : 'error: ' + r.error) + '</code>';
    }
    return out;
  }
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^```\s*sdev\s*$/.test(ln.trim())) {
      flush();
      const chunk: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '```') { chunk.push(lines[i]); i++; }
      const src = chunk.join('\n');
      html.push('<pre class="code"><code>' + esc(src) + '</code></pre>');
      const r = run(code + '\n' + src);
      const fresh = r.lines.slice(printed);
      if (r.ok) { code += '\n' + src; printed = r.lines.length; }
      const text: string[] = []; const flushText = () => { if (text.length) { html.push('<pre class="output">' + esc(text.join('\n')) + '</pre>'); text.length = 0; } };
      let k = 0;
      while (k < fresh.length) {
        if (fresh[k].startsWith('<svg')) {
          flushText();
          const svg: string[] = [];
          while (k < fresh.length) { svg.push(fresh[k]); if (fresh[k].startsWith('</svg>')) { k++; break; } k++; }
          html.push('<figure>' + svg.join('\n') + '</figure>');
          continue;
        }
        text.push(fresh[k]); k++;
      }
      flushText();
      if (!r.ok) html.push('<pre class="error">' + esc(r.error) + '</pre>');
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(ln);
    if (h) { flush(); html.push(`<h${h[1].length}>${inlineEval(h[2])}</h${h[1].length}>`); continue; }
    const li = /^\s*[-*]\s+(.*)$/.exec(ln);
    if (li) { if (para.length) { const p = para; para = []; html.push('<p>' + p.map(inlineEval).join(' ') + '</p>'); } list.push(li[1]); continue; }
    if (/^\$\$.*\$\$$/.test(ln.trim())) { flush(); html.push('<div class="math display">' + esc(ln.trim().slice(2, -2)) + '</div>'); continue; }
    if (ln.trim() === '') { flush(); continue; }
    if (list.length) flush();
    para.push(ln.trim());
  }
  flush();
  html.push('</article>');
  return html.join('\n');
}

function app_slider(label: string, min: number, max: number, step: number): Dict {
  if (step <= 0) fail('app_slider() step must be positive');
  const values = seqBy(min, max, step).map((v) => roundTo(v, 10));
  if (values.length > 201) fail('app_slider() allows at most 201 positions');
  return { class: 'app_input', kind: 'slider', label, values };
}
function app_select(label: string, options: Vec): Dict {
  if (options.length === 0 || options.length > 201) fail('app_select() needs 1 to 201 options');
  return { class: 'app_input', kind: 'select', label, values: options.slice() };
}
function interactive_app(title: string, input: Dict, render: Fn, call: Caller): string {
  if (classAttr(input)[0] !== 'app_input') fail('interactive_app() needs an input from app_slider() or app_select()');
  const values = input.values as Vec;
  const views = values.map((v) => { const r = call(render, [v]); return typeof r === 'string' ? r : cellText(r); });
  const out: string[] = [];
  out.push('<!DOCTYPE html>', '<html><head><meta charset="utf-8"><title>' + esc(title) + '</title>',
    '<style>body{font-family:sans-serif;margin:24px}label{display:block;margin:12px 0}.view{display:none}.view.on{display:block}</style></head><body>',
    '<h1>' + esc(title) + '</h1>');
  const mid = Math.floor((values.length - 1) / 2);
  if (input.kind === 'slider') {
    out.push(`<label>${esc(String(input.label))}: <output id="val">${esc(cellText(values[mid]))}</output><br><input id="ctl" type="range" min="0" max="${values.length - 1}" step="1" value="${mid}"></label>`);
  } else {
    out.push(`<label>${esc(String(input.label))} <select id="ctl">` + values.map((v, k) => `<option value="${k}"${k === mid ? ' selected' : ''}>${esc(cellText(v))}</option>`).join('') + '</select></label>');
  }
  views.forEach((v, k) => out.push(`<div class="view${k === mid ? ' on' : ''}" data-k="${k}">${v.startsWith('<') ? v : '<pre>' + esc(v) + '</pre>'}</div>`));
  out.push('<script>(function(){var c=document.getElementById("ctl"),o=document.getElementById("val"),vs=document.querySelectorAll(".view"),labels=' +
    JSON.stringify(values.map(cellText)) + ';function show(){var k=+c.value;for(var i=0;i<vs.length;i++)vs[i].className="view"+(i===k?" on":"");if(o)o.textContent=labels[k];}c.addEventListener("input",show);c.addEventListener("change",show);})();</script>',
    '</body></html>');
  return out.join('\n');
}

// ---------------- object systems ----------------
const BASE_TYPES = ['numeric', 'character', 'logical', 'list', 'tome', 'function', 'NULL', 'any'];

function class_of(x: unknown): string[] {
  const c = classAttr(x);
  if (c.length) return c;
  if (isNA(x)) return isNum(x) ? ['numeric'] : ['NULL'];
  if (typeof x === 'number') return ['numeric'];
  if (typeof x === 'string') return ['character'];
  if (typeof x === 'boolean') return ['logical'];
  if (isFn(x)) return ['function'];
  if (Array.isArray(x)) {
    const vals = x.filter((v) => !isNA(v));
    if (vals.length && vals.every(isNum)) return ['numeric'];
    if (vals.length && vals.every((v) => typeof v === 'string')) return ['character'];
    if (vals.length && vals.every((v) => typeof v === 'boolean')) return ['logical'];
    return ['list'];
  }
  return ['tome'];
}

function typeMatches(t: string, v: unknown): boolean {
  if (t === 'any') return true;
  if (isNA(v)) return true;
  const c = class_of(v);
  if (t === 'numeric') return isNum(v) || c[0] === 'numeric';
  if (t === 'character') return typeof v === 'string' || c[0] === 'character';
  if (t === 'logical') return typeof v === 'boolean' || c[0] === 'logical';
  if (t === 'list') return Array.isArray(v);
  return c.indexOf(t) >= 0;
}

// ---------------- registration ----------------
export const STATS_BUILTIN_NAMES: string[] = [];

export function registerStats(builtins: Map<string, SdevFunction>): void {
  const methods: Record<string, Record<string, Fn>> = {};
  const classDefs: Record<string, Dict> = {};
  const callFn: Caller = (fn, args) => fn.call(args, 0);

  const def = (name: string, min: number, max: number, impl: (a: unknown[], line: number) => unknown) => {
    if (STATS_BUILTIN_NAMES.indexOf(name) < 0) STATS_BUILTIN_NAMES.push(name);
    builtins.set(name, {
      type: 'builtin',
      call: (args: unknown[], line: number) => {
        if (args.length < min || (max >= 0 && args.length > max)) {
          const want = min === max ? `${min}` : max < 0 ? `at least ${min}` : `${min} to ${max}`;
          throw new SdevError(`${name}() takes ${want} argument${want === '1' ? '' : 's'}, got ${args.length}`, line);
        }
        try {
          return impl(args, line);
        } catch (e) {
          if (e instanceof SdevError) throw e;
          throw new SdevError(`${name}(): ${(e as Error).message}`, line);
        }
      },
    } as SdevFunction);
  };
  const str = (v: unknown, who: string): string => { if (typeof v !== 'string') fail(`${who} must be text`); return v as string; };
  const num = (v: unknown, who: string): number => { if (!isNum(v)) fail(`${who} must be a number`); return v as number; };
  const list = (v: unknown, who: string): Vec => { if (!Array.isArray(v) && !isFactor(v)) fail(`${who} must be a list`); return asVec(v); };
  const env = (v: unknown): Dict | null => (isDict(v) ? (v as Dict) : null);
  const naRm = (a: unknown[], k: number) => a.length > k && !!a[k];

  // missing values
  def('na', 0, 0, () => null);
  def('nan', 0, 0, () => NaN);
  def('inf', 0, 0, () => Infinity);
  def('is_na', 1, 1, (a) => (Array.isArray(a[0]) ? a[0].map(isNA) : isNA(a[0])));
  def('is_nan', 1, 1, (a) => { const f = (x: unknown) => isNum(x) && Number.isNaN(x); return Array.isArray(a[0]) ? a[0].map(f) : f(a[0]); });
  def('is_inf', 1, 1, (a) => { const f = (x: unknown) => x === Infinity || x === -Infinity; return Array.isArray(a[0]) ? a[0].map(f) : f(a[0]); });
  def('na_omit', 1, 1, (a) => list(a[0], 'na_omit()').filter((x) => !isNA(x)));
  def('fmt_num', 1, 2, (a) => fmt_num(a[0], a.length > 1 ? num(a[1], 'digits') : 4));

  // vectorized arithmetic with recycling
  for (const [name, op] of [['v_add', '+'], ['v_sub', '-'], ['v_mul', '*'], ['v_div', '/'], ['v_pow', '^'], ['v_mod', '%']]) {
    def(name, 2, 2, (a) => recycle(a[0], a[1], (x, y) => arith(op, x, y)));
  }
  def('v_cmp', 3, 3, (a) => recycle(a[0], a[2], (x, y) => compare(str(a[1], 'the operator'), x, y)));
  def('v_and', 2, 2, (a) => recycle(a[0], a[1], (x, y) => logic('and', x, y)));
  def('v_or', 2, 2, (a) => recycle(a[0], a[1], (x, y) => logic('or', x, y)));
  def('v_math', 2, 2, (a) => applyMath(str(a[0], 'the function name'), a[1]));
  def('v_round', 1, 2, (a) => { const d = a.length > 1 ? num(a[1], 'digits') : 0; return Array.isArray(a[0]) ? a[0].map((x) => roundTo(x, d)) : roundTo(a[0], d); });
  def('v_map', 2, 2, (a) => { const f = a[1]; if (!isFn(f)) fail('v_map() needs a function'); return list(a[0], 'v_map()').map((x) => (isNA(x) ? null : callFn(f as Fn, [x]))); });
  def('v_eval', 2, 3, (a) => {
    // vector expression over named lists: v_eval("a * 2 + b", :: "a": [...], "b": [...] ;;)
    const vars = a[1];
    if (!isDict(vars)) fail('v_eval() needs a tome of named values');
    const names = Object.keys(vars as Dict);
    const empty = makeDF([], {});
    return evalNode(parseExpr(str(a[0], 'the expression')), { df: empty, env: vars as Dict, n: names.length ? asVec((vars as Dict)[names[0]]).length : 1 });
  });
  def('rep', 2, 2, (a) => rep(a[0], num(a[1], 'times')));
  def('seq_by', 3, 3, (a) => seqBy(num(a[0], 'from'), num(a[1], 'to'), num(a[2], 'by')));
  def('cumsum', 1, 1, (a) => cumsum(list(a[0], 'cumsum()')));
  def('which', 1, 1, (a) => { const out: number[] = []; list(a[0], 'which()').forEach((x, i) => { if (x === true) out.push(i + 1); }); return out; });
  def('order_of', 1, 2, (a) => orderOf(list(a[0], 'order_of()'), naRm(a, 1)).map((i) => i + 1));

  // summary statistics
  def('mean_of', 1, 2, (a) => stat_mean(list(a[0], 'mean_of()'), naRm(a, 1)));
  def('sum_of', 1, 2, (a) => stat_sum(list(a[0], 'sum_of()'), naRm(a, 1)));
  def('median', 1, 2, (a) => stat_median(list(a[0], 'median()'), naRm(a, 1)));
  def('variance', 1, 2, (a) => stat_var(list(a[0], 'variance()'), naRm(a, 1)));
  def('sd', 1, 2, (a) => stat_sd(list(a[0], 'sd()'), naRm(a, 1)));
  def('quantile', 2, 3, (a) => {
    const v = list(a[0], 'quantile()');
    return Array.isArray(a[1]) ? a[1].map((p) => stat_quantile(v, num(p, 'probability'), naRm(a, 2))) : stat_quantile(v, num(a[1], 'probability'), naRm(a, 2));
  });
  def('cor', 2, 2, (a) => stat_cor(list(a[0], 'cor()'), list(a[1], 'cor()')));
  def('tabulate', 1, 1, (a) => tabulate(Array.isArray(a[0]) || isFactor(a[0]) ? a[0] : fail('tabulate() needs a list or factor')));

  // factor
  def('factor', 1, 2, (a) => factor(list(a[0], 'factor()'), a.length > 1 ? list(a[1], 'levels') : null));
  def('levels', 1, 1, (a) => { if (!isFactor(a[0])) fail('levels() needs a factor'); return ((a[0] as Dict).levels as Vec).slice(); });
  def('as_values', 1, 1, (a) => (isFactor(a[0]) ? factorValues(a[0] as Dict) : list(a[0], 'as_values()').slice()));

  // data frames
  def('data_frame', 1, 1, (a) => data_frame(a[0]));
  def('read_csv_text', 1, 1, (a) => read_csv_text(str(a[0], 'the CSV')));
  def('nrow', 1, 1, (a) => (isDF(a[0]) ? nrowOf(a[0]) : Array.isArray(a[0]) ? a[0].length : fail('nrow() needs a data frame or matrix')));
  def('ncol', 1, 1, (a) => (isDF(a[0]) ? (a[0] as DataFrame).names.length : needMat(a[0], 'ncol')[0].length));
  def('col_names', 1, 1, (a) => needDF(a[0], 'col_names').names.slice());
  def('col', 2, 2, (a) => dfColumn(needDF(a[0], 'col'), str(a[1], 'the column name')).slice());
  def('row_at', 2, 2, (a) => { const df = needDF(a[0], 'row_at'); const i = num(a[1], 'row'); if (i < 1 || i > nrowOf(df)) fail(`row ${i} is outside 1..${nrowOf(df)}`); return dfRow(df, i - 1); });
  def('df_rows', 1, 1, (a) => { const df = needDF(a[0], 'df_rows'); const out: Dict[] = []; for (let i = 0; i < nrowOf(df); i++) out.push(dfRow(df, i)); return out; });
  def('df_head', 1, 2, (a) => { const df = needDF(a[0], 'df_head'); const k = a.length > 1 ? num(a[1], 'n') : 6; return dfTake(df, Array.from({ length: Math.min(k, nrowOf(df)) }, (_, i) => i)); });
  def('df_text', 1, 2, (a) => df_to_text(needDF(a[0], 'df_text'), a.length > 1 ? num(a[1], 'max rows') : 20));
  def('df_filter', 2, 3, (a) => {
    const df = needDF(a[0], 'df_filter');
    const mask = rowMask(df, a[1], callFn, env(a[2]));
    const rows: number[] = []; mask.forEach((m, i) => { if (m === true) rows.push(i); });
    return dfTake(df, rows);
  });
  def('df_select', 2, 2, (a) => {
    const df = needDF(a[0], 'df_select');
    const want = Array.isArray(a[1]) ? a[1].map(String) : str(a[1], 'the columns').split(',').map((s) => s.trim()).filter((s) => s);
    const drop = want.filter((w) => w.startsWith('-')).map((w) => w.slice(1));
    const keep = drop.length ? df.names.filter((k) => drop.indexOf(k) < 0) : want;
    const cols: Record<string, Vec> = {};
    for (const k of keep) cols[k] = dfColumn(df, k).slice();
    return makeDF(keep, cols);
  });
  def('df_mutate', 3, 4, (a) => {
    const df = needDF(a[0], 'df_mutate');
    const name = str(a[1], 'the new column name');
    const n = nrowOf(df);
    let v: Vec;
    if (isFn(a[2])) { v = []; for (let i = 0; i < n; i++) v.push(callFn(a[2] as Fn, [dfRow(df, i)])); }
    else if (typeof a[2] === 'string') {
      if (df.groups && df.groups.length) {
        v = new Array(n).fill(null);
        for (const rows of groupKeys(df).groups) {
          const sub = dfTake(df, rows);
          const gv = fullColumn(evalIn(sub, a[2] as string, env(a[3])), rows.length);
          rows.forEach((r, k) => { v[r] = gv[k]; });
        }
      } else v = fullColumn(evalIn(df, a[2] as string, env(a[3])), n);
    } else v = fullColumn(a[2], n);
    const names = df.names.indexOf(name) >= 0 ? df.names.slice() : df.names.concat([name]);
    const cols: Record<string, Vec> = { ...df.columns }; cols[name] = v;
    return makeDF(names, cols, df.groups);
  });
  def('df_arrange', 2, 3, (a) => {
    const df = needDF(a[0], 'df_arrange');
    const key = str(a[1], 'the column');
    const desc = key.startsWith('-') || naRm(a, 2);
    const v = fullColumn(evalIn(df, key.startsWith('-') ? key.slice(1) : key, null), nrowOf(df));
    return dfTake(df, orderOf(v, desc));
  });
  def('df_group_by', 2, 2, (a) => {
    const df = needDF(a[0], 'df_group_by');
    const by = Array.isArray(a[1]) ? a[1].map(String) : str(a[1], 'the columns').split(',').map((s) => s.trim()).filter((s) => s);
    for (const b of by) dfColumn(df, b);
    return makeDF(df.names, { ...df.columns }, by);
  });
  def('df_ungroup', 1, 1, (a) => { const df = needDF(a[0], 'df_ungroup'); return makeDF(df.names, { ...df.columns }); });
  def('df_summarise', 2, 3, (a) => { if (!isDict(a[1])) fail('df_summarise() needs a tome like :: "avg": "mean(x)" ;;'); return dfSummarise(needDF(a[0], 'df_summarise'), a[1] as Dict, env(a[2]), callFn); });
  def('with_df', 2, 3, (a) => evalIn(needDF(a[0], 'with_df'), str(a[1], 'the expression'), env(a[2])));
  def('df_bind_rows', 2, 2, (a) => {
    const x = needDF(a[0], 'df_bind_rows'), y = needDF(a[1], 'df_bind_rows');
    const names = x.names.slice(); for (const k of y.names) if (names.indexOf(k) < 0) names.push(k);
    const cols: Record<string, Vec> = {};
    for (const k of names) {
      const cx = x.names.indexOf(k) >= 0 ? x.columns[k] : rep([null], nrowOf(x));
      const cy = y.names.indexOf(k) >= 0 ? y.columns[k] : rep([null], nrowOf(y));
      cols[k] = cx.concat(cy);
    }
    return makeDF(names, cols);
  });

  // matrices & arrays
  def('mat_new', 3, 4, (a) => mat_new(list(a[0], 'mat_new() data'), num(a[1], 'nrow'), num(a[2], 'ncol'), naRm(a, 3)));
  def('mat_mul', 2, 2, (a) => mat_mul(needMat(a[0], 'mat_mul'), needMat(a[1], 'mat_mul')));
  def('mat_t', 1, 1, (a) => mat_t(needMat(a[0], 'mat_t')));
  def('mat_inv', 1, 1, (a) => mat_inv(needMat(a[0], 'mat_inv')));
  def('mat_solve', 2, 2, (a) => mat_mul(mat_inv(needMat(a[0], 'mat_solve')), list(a[1], 'mat_solve() right side').map((v) => [v as number])).map((r) => r[0]));
  def('array_new', 2, 2, (a) => array_new(list(a[0], 'array_new() data'), list(a[1], 'dims').map((d) => num(d, 'a dimension'))));
  def('array_get', 2, 2, (a) => { const arr = a[0] as Dict; if (classAttr(arr)[0] !== 'array') fail('array_get() needs an array'); return (arr.data as Vec)[arrayIndex(arr, list(a[1], 'index').map((i) => num(i, 'an index')))]; });
  def('array_set', 3, 3, (a) => { const arr = a[0] as Dict; if (classAttr(arr)[0] !== 'array') fail('array_set() needs an array'); (arr.data as Vec)[arrayIndex(arr, list(a[1], 'index').map((i) => num(i, 'an index')))] = a[2]; return arr; });
  def('array_dim', 1, 1, (a) => { const arr = a[0] as Dict; if (classAttr(arr)[0] !== 'array') fail('array_dim() needs an array'); return (arr.dim as Vec).slice(); });

  // models
  def('lm', 2, 2, (a) => lm(str(a[0], 'the formula'), needDF(a[1], 'lm')));
  def('model_matrix', 2, 2, (a) => {
    const d = buildDesign(str(a[0], 'the formula'), needDF(a[1], 'model_matrix'), null, false);
    const cols: Record<string, Vec> = {};
    d.names.forEach((nm, j) => { cols[nm] = d.X.map((r) => r[j]); });
    return makeDF(d.names, cols);
  });
  def('formula_terms', 1, 2, (a) => {
    const f = str(a[0], 'the formula'); const t = f.indexOf('~');
    const df = a.length > 1 ? needDF(a[1], 'formula_terms') : makeDF([], {});
    const r = formula_terms(t >= 0 ? f.slice(t + 1) : f, df, t >= 0 ? f.slice(0, t).trim() : '');
    return { response: t >= 0 ? f.slice(0, t).trim() : null, terms: r.terms, intercept: r.intercept };
  });
  def('predict', 2, 2, (a) => predict(needModel(a[0], 'predict'), needDF(a[1], 'predict')));
  def('coef', 1, 1, (a) => { const m = needModel(a[0], 'coef'); const out: Dict = {}; (m.coef_names as string[]).forEach((nm, j) => { out[nm] = (m.coefficients as number[])[j]; }); return out; });
  def('residuals', 1, 1, (a) => (needModel(a[0], 'residuals').residuals as Vec).slice());
  def('fitted_values', 1, 1, (a) => (needModel(a[0], 'fitted_values').fitted as Vec).slice());
  def('t_test', 1, 3, (a) => t_test(list(a[0], 't_test()'), a.length > 1 && !isNA(a[1]) ? list(a[1], 't_test()') : null, a.length > 2 ? num(a[2], 'mu') : 0));
  def('chisq_test', 1, 1, (a) => chisq_test(a[0]));

  // domain packages
  def('km_fit', 2, 2, (a) => km_fit(list(a[0], 'times'), list(a[1], 'events')));
  def('haversine_km', 4, 4, (a) => haversine_km(num(a[0], 'lat1'), num(a[1], 'lon1'), num(a[2], 'lat2'), num(a[3], 'lon2')));
  def('gc_content', 1, 1, (a) => gc_content(str(a[0], 'the sequence')));
  def('reverse_complement', 1, 1, (a) => reverse_complement(str(a[0], 'the sequence')));
  def('durbin_watson', 1, 1, (a) => durbin_watson(a[0] as Dict));
  def('lag', 1, 2, (a) => lagVec(list(a[0], 'lag()'), a.length > 1 ? num(a[1], 'k') : 1));
  def('library', 1, 1, (a) => {
    const name = str(a[0], 'the package name');
    if (!PACKAGES[name]) fail(`no package "${name}". Built-in packages: ${Object.keys(PACKAGES).join(', ')}. CRAN packages cannot be installed; share your own with @user/lib.`);
    return PACKAGES[name].slice();
  });
  def('installed_packages', 0, 0, () => Object.keys(PACKAGES));

  // S3 generics
  def('class_of', 1, 1, (a) => { const c = class_of(a[0]); return c.length === 1 ? c[0] : c; });
  def('set_class', 2, 2, (a) => {
    if (!isDict(a[0])) fail('set_class() needs a tome');
    const c = Array.isArray(a[1]) ? a[1].map(String) : str(a[1], 'the class');
    const out: Dict = { ...(a[0] as Dict) }; out['class'] = c; return out;
  });
  def('inherits', 2, 2, (a) => class_of(a[0]).indexOf(str(a[1], 'the class')) >= 0);
  def('def_method', 3, 3, (a) => {
    const g = str(a[0], 'the generic'), c = str(a[1], 'the class');
    if (!isFn(a[2])) fail('def_method() needs a function');
    (methods[g] = methods[g] ?? {})[c] = a[2] as Fn;
    return null;
  });
  const builtinSummary = (x: unknown): unknown => {
    const c = class_of(x)[0];
    if (c === 'lm') return lmSummary(x as Dict);
    if (c === 'data.frame') return dfSummary(x as DataFrame);
    if (c === 'factor') return factorSummary(x as Dict);
    if (c === 'htest') return htestText(x as Dict);
    if (c === 'numeric' || c === 'logical') return numericSummary(asVec(x));
    if (c === 'character') return dfSummary(makeDF(['value'], { value: asVec(x) }));
    return fail(`no summary() method for class "${c}" (add one with def_method("summary", "${c}", fn))`);
  };
  const dispatch = (generic: string, args: unknown[], fallback: ((x: unknown, rest: unknown[]) => unknown) | null): unknown => {
    const table = methods[generic] ?? {};
    for (const c of class_of(args[0]).concat(['default'])) if (table[c]) return callFn(table[c], args);
    if (fallback) return fallback(args[0], args.slice(1));
    return fail(`no method for ${generic}() on class "${class_of(args[0]).join('/')}"`);
  };
  def('use_method', 2, -1, (a) => dispatch(str(a[0], 'the generic'), a.slice(1), null));
  def('summary', 1, -1, (a) => dispatch('summary', a, (x) => builtinSummary(x)));
  def('describe', 1, -1, (a) => dispatch('describe', a, (x) => {
    const c = class_of(x)[0];
    if (c === 'data.frame') return df_to_text(x as DataFrame, 20);
    if (c === 'factor') return 'factor: ' + factorValues(x as Dict).map(cellText).join(' ') + '\nlevels: ' + ((x as Dict).levels as Vec).map(cellText).join(' ');
    if (c === 'lm') return `lm(${(x as Dict).formula})\n` + (x as Dict).coef_names + '\n' + ((x as Dict).coefficients as number[]).map((v) => fmt_num(v, 4)).join(' ');
    if (c === 'htest') return htestText(x as Dict);
    if (Array.isArray(x)) return x.map(cellText).join(' ');
    return cellText(x);
  }));

  // S4-style formal classes
  def('set_class_def', 2, 3, (a) => {
    const name = str(a[0], 'the class name');
    if (!isDict(a[1])) fail('set_class_def() needs a tome of slots, e.g. :: "name": "character", "age": "numeric" ;;');
    for (const k of Object.keys(a[1] as Dict)) {
      const t = String((a[1] as Dict)[k]);
      if (BASE_TYPES.indexOf(t) < 0 && !classDefs[t]) fail(`slot "${k}" has unknown type "${t}"`);
    }
    if (a.length > 2 && !isFn(a[2])) fail('the validity check must be a function');
    classDefs[name] = { slots: a[1], validity: a.length > 2 ? a[2] : null };
    return name;
  });
  def('new_object', 2, 2, (a) => {
    const name = str(a[0], 'the class name');
    const d = classDefs[name];
    if (!d) fail(`no class "${name}" (define it with set_class_def)`);
    if (!isDict(a[1])) fail('new_object() needs a tome of slot values');
    const slots = d.slots as Dict;
    const obj: Dict = { class: name };
    for (const k of Object.keys(a[1] as Dict)) if (!Object.prototype.hasOwnProperty.call(slots, k)) fail(`class "${name}" has no slot "${k}"`);
    for (const k of Object.keys(slots)) {
      const t = String(slots[k]);
      const v = Object.prototype.hasOwnProperty.call(a[1] as Dict, k) ? (a[1] as Dict)[k] : null;
      if (!typeMatches(t, v)) fail(`slot "${k}" must be ${t}, got ${class_of(v).join('/')}`);
      obj[k] = v;
    }
    if (d.validity) {
      const r = callFn(d.validity as Fn, [obj]);
      if (r !== true && r !== null) fail(`invalid ${name}: ${typeof r === 'string' ? r : 'validity check failed'}`);
    }
    return obj;
  });
  def('validate_object', 1, 1, (a) => {
    const c = classAttr(a[0])[0];
    const d = c ? classDefs[c] : null;
    if (!d) fail('validate_object() needs an object made with new_object');
    for (const k of Object.keys(d.slots as Dict)) if (!typeMatches(String((d.slots as Dict)[k]), (a[0] as Dict)[k])) return `slot "${k}" must be ${(d.slots as Dict)[k]}`;
    if (d.validity) { const r = callFn(d.validity as Fn, [a[0]]); if (r !== true && r !== null) return typeof r === 'string' ? r : 'validity check failed'; }
    return true;
  });

  // R6-style reference classes
  def('r6_class', 3, 3, (a) => {
    const name = str(a[0], 'the class name');
    if (!isDict(a[1]) || !isDict(a[2])) fail('r6_class(name, fields, methods) needs two tomes');
    for (const k of Object.keys(a[2] as Dict)) if (!isFn((a[2] as Dict)[k])) fail(`method "${k}" must be a function`);
    return { class: 'R6ClassGenerator', name, fields: a[1], methods: a[2] };
  });
  def('r6_new', 1, -1, (a) => {
    const g = a[0] as Dict;
    if (classAttr(g)[0] !== 'R6ClassGenerator') fail('r6_new() needs a generator made with r6_class');
    const obj: Dict = { class: [String(g.name), 'R6'] };
    const copy = (v: unknown): unknown => (Array.isArray(v) ? v.map(copy) : isDict(v) ? { ...(v as Dict) } : v);
    for (const k of Object.keys(g.fields as Dict)) obj[k] = copy((g.fields as Dict)[k]);
    for (const k of Object.keys(g.methods as Dict)) {
      const m = (g.methods as Dict)[k] as Fn;
      obj[k] = { type: 'builtin', call: (args: unknown[], line: number) => m.call([obj, ...args], line) } as SdevFunction;
    }
    if (obj.initialize) (obj.initialize as Fn).call(a.slice(1), 0);
    return obj;
  });

  // grammar of graphics
  def('aes', 1, 4, (a) => aesFrom(a));
  def('ggplot', 2, 2, (a) => ({ class: 'ggplot', data: needDF(a[0], 'ggplot'), aes: isDict(a[1]) ? { ...(a[1] as Dict) } : fail('ggplot() needs aes(...)'), layers: [], labels: {}, facet: null }));
  const layer = (name: string, extra: (a: unknown[]) => Dict) => def(name, 1, 3, (a) => { const s = cloneSpec(a[0]); (s.layers as Vec).push({ ...extra(a), geom: name.slice(5) }); return s; });
  layer('geom_point', () => ({}));
  layer('geom_line', () => ({}));
  layer('geom_col', () => ({}));
  layer('geom_bar', () => ({}));
  layer('geom_histogram', (a) => ({ bins: a.length > 1 ? num(a[1], 'bins') : 10 }));
  layer('geom_smooth', () => ({}));
  def('labs', 2, 4, (a) => { const s = cloneSpec(a[0]); const l = s.labels as Dict; if (!isNA(a[1])) l.title = a[1]; if (a.length > 2 && !isNA(a[2])) l.x = a[2]; if (a.length > 3 && !isNA(a[3])) l.y = a[3]; return s; });
  def('facet_wrap', 2, 2, (a) => { const s = cloneSpec(a[0]); s.facet = str(a[1], 'the facet column'); return s; });
  def('gg_render', 1, 3, (a) => gg_render(cloneSpec(a[0]), a.length > 1 ? num(a[1], 'width') : 640, a.length > 2 ? num(a[2], 'height') : 400));
  def('autoplot', 1, -1, (a) => dispatch('autoplot', a, (x) => {
    const c = class_of(x)[0];
    if (c === 'lm') {
      const m = x as Dict;
      const df = makeDF(['fitted', 'residuals'], { fitted: (m.fitted as Vec).slice(), residuals: (m.residuals as Vec).slice() });
      return gg_render({ class: 'ggplot', data: df, aes: { x: 'fitted', y: 'residuals' }, layers: [{ geom: 'point' }], labels: { title: 'Residuals vs Fitted' }, facet: null }, 640, 400);
    }
    if (c === 'numeric') {
      const df = makeDF(['x'], { x: asVec(x) });
      return gg_render({ class: 'ggplot', data: df, aes: { x: 'x' }, layers: [{ geom: 'histogram', bins: 10 }], labels: {}, facet: null }, 640, 400);
    }
    if (c === 'data.frame') {
      const df = x as DataFrame;
      const nums = df.names.filter((k) => df.columns[k].every((v) => isNA(v) || isNum(v)));
      if (nums.length < 2) fail('autoplot() needs two numeric columns');
      return gg_render({ class: 'ggplot', data: df, aes: { x: nums[0], y: nums[1] }, layers: [{ geom: 'point' }], labels: {}, facet: null }, 640, 400);
    }
    return fail(`no autoplot() for class "${c}"`);
  }));

  // literate programming & interactive apps
  def('knit', 1, 1, (a) => knit(str(a[0], 'the document')));
  def('app_slider', 4, 4, (a) => app_slider(str(a[0], 'the label'), num(a[1], 'min'), num(a[2], 'max'), num(a[3], 'step')));
  def('app_select', 2, 2, (a) => app_select(str(a[0], 'the label'), list(a[1], 'the options')));
  def('interactive_app', 3, 3, (a) => { if (!isFn(a[2])) fail('interactive_app() needs a render function'); return interactive_app(str(a[0], 'the title'), a[1] as Dict, a[2] as Fn, callFn); });
}
