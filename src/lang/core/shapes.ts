// Classic sdev shapes: sized memory layouts, desugared to peek/poke.
//
//   shape Uart ::
//     dr    u32 at 0x00
//     fr    u32 at 0x18
//     buf   [16] u8
//   ;;
//
//   forge uart be Uart at 0x0900_0000
//   speak(uart.fr)               → speak(peek32(uart + 24))
//   uart.dr be 65                → poke32(uart + 0, 65)
//   speak(size_of(Uart))         → speak(44)
//
// The classic form of SDEV v2's shapes (src/lang-bridge/shapes.mjs): the same
// field types, layout rules and error messages, written the classic way
// (`::` … `;;`, `forge x be Shape at addr`, `x.f be v`). It runs in the
// lexer, before anything else reads the source, so every classic entry point
// (the runtime, the IDE, the linter, the understander) sees plain classic
// with peek/poke built-ins (src/lang/builtins/lowlevel.ts). The Python
// interpreter (public/sdev-interpreter.py, `desugar_classic_shapes`) carries
// the identical pass; scripts/test-lowlevel-parity.ts checks both.
//
// Line numbers are kept: a shape block becomes blank lines and rewrites stay
// on their line. Signed fields read through the __shape_i8/16/32/64 built-ins.
// A view is a variable set from `Shape at address` (its value is the address);
// views of the main program work inside functions, and a parameter becomes a
// view with `p be Shape at p`. `a.b.c` walks nested shapes and `a.items[i]`
// indexes an array field; a chain that ends on a shape or an array is its
// address. Other `x.y` (records, objects) is left alone.
import { SdevError } from './errors';

const SCALARS: Record<string, [number, 'u' | 'i']> = {
  u8: [1, 'u'], u16: [2, 'u'], u32: [4, 'u'], u64: [8, 'u'],
  i8: [1, 'i'], i16: [2, 'i'], i32: [4, 'i'], i64: [8, 'i'],
};

interface Field { off: number; esz: number; kind: 'u' | 'i' | 's'; sub: Shape | null; count: number }
interface Shape { name: string; size: number; align: number; fields: Map<string, Field> }
interface Tok { t: 'id' | 'num' | 'str' | 'p'; s: string; a: number; b: number }

const isDigit = (c: number) => c >= 48 && c <= 57;
const isIdStart = (c: number) => c === 95 || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128;
const isIdChar = (c: number) => isIdStart(c) || isDigit(c);

// Words of a line up to any comment.
function words(line: string): string[] {
  const cut = commentAt(line);
  return line.slice(0, cut).trim().split(/[ \t\r]+/).filter((x) => x.length);
}
function commentAt(line: string): number {
  const a = line.indexOf('//');
  const b = line.indexOf('#');
  const cuts = [a, b].filter((x) => x >= 0);
  return cuts.length ? Math.min(...cuts) : line.length;
}

const isShapeHead = (w: string[]) => w.length === 3 && w[0] === 'shape' && isIdStart(w[1].charCodeAt(0)) && w[2] === '::';

/** Does any line declare a shape? (The fast path: nothing to do.) */
export function hasClassicShapes(src: string): boolean {
  if (!src.includes('shape')) return false;
  for (const line of src.split('\n')) if (isShapeHead(words(line))) return true;
  return false;
}

// Tokens of one line outside strings and comments; `cut` is where a comment
// starts (or the end).
function lex(text: string): { toks: Tok[]; cut: number } {
  const toks: Tok[] = [];
  let i = 0;
  const n = text.length;
  let cut = n;
  while (i < n) {
    const c = text.charCodeAt(i);
    if (c === 32 || c === 9 || c === 13) { i++; continue; }
    if (c === 35 || (c === 47 && text.charCodeAt(i + 1) === 47)) { cut = i; break; }
    if (c === 34 || c === 39) {
      let j = i + 1;
      while (j < n && text.charCodeAt(j) !== c) j += text.charCodeAt(j) === 92 ? 2 : 1;
      j = Math.min(j + 1, n);
      toks.push({ t: 'str', s: text.slice(i, j), a: i, b: j });
      i = j;
      continue;
    }
    if (isDigit(c)) {
      let j = i;
      while (j < n && (isIdChar(text.charCodeAt(j)) || text.charCodeAt(j) === 46)) j++;
      toks.push({ t: 'num', s: text.slice(i, j), a: i, b: j });
      i = j;
      continue;
    }
    if (isIdStart(c)) {
      let j = i;
      while (j < n && isIdChar(text.charCodeAt(j))) j++;
      toks.push({ t: 'id', s: text.slice(i, j), a: i, b: j });
      i = j;
      continue;
    }
    toks.push({ t: 'p', s: text[i], a: i, b: i + 1 });
    i++;
  }
  return { toks, cut };
}

// 0x / 0b / 0o / decimal, `_` separators; -1 if it is not a whole number.
function parseNum(s: string): number {
  let base = 10;
  let i = 0;
  if (s.length > 2 && s[0] === '0' && /[xXbBoO]/.test(s[1])) {
    base = ({ x: 16, b: 2, o: 8 } as Record<string, number>)[s[1].toLowerCase()];
    i = 2;
  }
  let v = 0;
  let any = false;
  for (; i < s.length; i++) {
    if (s[i] === '_') continue;
    const d = parseInt(s[i], 16);
    if (Number.isNaN(d) || d >= base) return -1;
    v = v * base + d;
    any = true;
  }
  return any ? v : -1;
}

const alignUp = (v: number, a: number) => Math.ceil(v / a) * a;
// `::` and `;;` are two one-character tokens.
const pairAt = (toks: Tok[], k: number, ch: string) => !!toks[k] && toks[k].s === ch && !!toks[k + 1] && toks[k + 1].s === ch && toks[k].b === toks[k + 1].a;

/** Rewrite every shape in classic `src` into plain classic sdev. */
export function desugarClassicShapes(src: string): string {
  if (!hasClassicShapes(src)) return src;
  const lines = src.split('\n');
  const shapes = new Map<string, Shape>();
  const err = (msg: string, li: number) => new SdevError(msg, li + 1);

  // ---- 1. shape blocks → layouts, and blank lines ---------------------------
  for (let li = 0; li < lines.length; li++) {
    const w = words(lines[li]);
    if (!isShapeHead(w)) continue;
    const name = w[1];
    if (shapes.has(name) || SCALARS[name]) throw err(`shape ${name} is declared twice`, li);
    const sh: Shape = { name, size: 0, align: 1, fields: new Map() };
    let cursor = 0;
    lines[li] = '';
    let lj = li + 1;
    for (;;) {
      if (lj >= lines.length) throw err(`shape ${name} has no \`;;\``, li);
      const fw = words(lines[lj]);
      lines[lj] = '';
      if (fw.length === 1 && fw[0] === ';;') break;
      if (fw.length) {
        let k = 0;
        const fname = fw[k++];
        if (!isIdStart(fname.charCodeAt(0))) throw err(`shape ${name}: "${fname}" is not a field name`, lj);
        if (sh.fields.has(fname)) throw err(`shape ${name} has two fields called ${fname}`, lj);
        let count = 0;
        if (fw[k] && fw[k][0] === '[') {
          const m = /^\[(.+)\]$/.exec(fw[k]);
          count = m ? parseNum(m[1]) : -1;
          if (count <= 0) throw err(`shape ${name}: ${fname} needs a whole number of elements, like [16] u8`, lj);
          k++;
        }
        const type = fw[k++];
        let esz: number;
        let ealign: number;
        let kind: Field['kind'];
        let sub: Shape | null = null;
        if (type && SCALARS[type]) {
          [esz, kind] = SCALARS[type];
          ealign = esz;
        } else if (type && shapes.has(type)) {
          sub = shapes.get(type)!;
          esz = sub.size;
          ealign = sub.align;
          kind = 's';
        } else {
          throw err(`shape ${name}: ${fname} needs a type (u8 u16 u32 u64 i8 i16 i32 i64 or an earlier shape), got ${type ?? 'nothing'}`, lj);
        }
        let off: number;
        if (fw[k] === 'at') {
          off = fw[k + 1] !== undefined ? parseNum(fw[k + 1]) : -1;
          if (off < 0) throw err(`shape ${name}: ${fname} at needs a whole-number offset`, lj);
          k += 2;
        } else {
          off = alignUp(cursor, ealign);
        }
        if (k !== fw.length) throw err(`shape ${name}: cannot read the field line "${fw.join(' ')}"`, lj);
        cursor = Math.max(cursor, off + esz * (count || 1));
        sh.align = Math.max(sh.align, ealign);
        sh.fields.set(fname, { off, esz, kind, sub, count });
      }
      lj++;
    }
    sh.size = alignUp(cursor, sh.align);
    shapes.set(name, sh);
    li = lj;
  }

  // ---- 2. scopes: which names are views of which shape ----------------------
  // Scope 0 is the main program; each top-level `conjure` opens 1, 2, …
  const scopeOf = new Array<number>(lines.length).fill(0);
  const views: Map<string, string | null>[] = [new Map()];
  const params: Set<string>[] = [new Set()];
  {
    let depth = 0;
    let scope = 0;
    for (let li = 0; li < lines.length; li++) {
      const { toks } = lex(lines[li]);
      if (toks.length && toks[0].s === 'conjure' && toks[0].t === 'id' && depth === 0) {
        scope = views.length;
        views.push(new Map());
        params.push(new Set());
        let k = 1;
        while (k < toks.length && toks[k].s !== '(') k++;
        for (k++; k < toks.length && toks[k].s !== ')'; k++) if (toks[k].t === 'id') params[scope].add(toks[k].s);
      }
      scopeOf[li] = scope;
      // `forge x be …` and `x be …` at the start of a statement.
      for (let k = 0; k < toks.length; k++) {
        const start = k === 0 || pairAt(toks, k - 2, ':') || pairAt(toks, k - 2, ';');
        if (!start) continue;
        let p = k;
        if (toks[p].s === 'forge' && toks[p].t === 'id') p++;
        if (!(toks[p] && toks[p].t === 'id' && toks[p + 1] && toks[p + 1].s === 'be')) continue;
        const x = toks[p].s;
        const isView = !!toks[p + 2] && toks[p + 2].t === 'id' && shapes.has(toks[p + 2].s) && !!toks[p + 3] && toks[p + 3].s === 'at';
        const v = isView ? toks[p + 2].s : null;
        const m = views[scope];
        if (m.has(x) && m.get(x) !== v) {
          throw err(`${x} is set both as ${m.get(x) ? `a ${m.get(x)} view` : 'a plain value'} and as ${v ? `a ${v} view` : 'a plain value'}; use another name`, li);
        }
        m.set(x, v);
      }
      for (let k = 0; k < toks.length; k++) {
        if (pairAt(toks, k, ':')) { depth++; k++; } else if (pairAt(toks, k, ';')) { depth--; k++; }
      }
      if (depth <= 0) { depth = 0; scope = 0; }
    }
  }
  const viewOf = (scope: number, x: string): string | null => {
    if (scope > 0) {
      if (views[scope].has(x)) return views[scope].get(x)!;
      if (params[scope].has(x)) return null;
    }
    return views[0].get(x) ?? null;
  };

  // ---- 3. rewrite field access ----------------------------------------------
  type Chain = { q: number; addr: string; f: Field | { array: true } | null; sh: Shape | null };
  const chain = (text: string, toks: Tok[], p: number, start: Shape, scope: number, li: number): Chain => {
    let sh: Shape | null = start;
    let addr = toks[p].s;
    let q = p + 1;
    let f: Field | { array: true } | null = null;
    while (toks[q] && toks[q].s === '.' && toks[q + 1] && toks[q + 1].t === 'id') {
      if (!sh) break;
      const fname = toks[q + 1].s;
      const field = sh.fields.get(fname);
      if (!field) throw err(`shape ${sh.name} has no field ${fname}`, li);
      f = field;
      if (field.off) addr += ` + ${field.off}`;
      q += 2;
      sh = null;
      if (field.count) {
        if (!(toks[q] && toks[q].s === '[')) { f = { array: true }; break; }
        let depth = 0;
        let r = q;
        for (; r < toks.length; r++) {
          if (toks[r].s === '[') depth++;
          if (toks[r].s === ']') { depth--; if (depth === 0) break; }
        }
        if (r >= toks.length) throw err('missing ] after an index', li);
        const inner = rewriteText(text.slice(toks[q].b, toks[r].a), scope, li);
        addr += ` + (${inner.trim()})${field.esz > 1 ? ` * ${field.esz}` : ''}`;
        q = r + 1;
      }
      if (field.kind === 's') { sh = field.sub; f = null; } else break;
    }
    return { q, addr, f, sh };
  };
  const loadOf = (f: Field, addr: string) => {
    const peek = `peek${f.esz * 8}(${addr})`;
    return f.kind === 'i' ? `__shape_i${f.esz * 8}(${peek})` : peek;
  };
  const isScalar = (f: Chain['f']): f is Field => !!f && !('array' in f);

  // Reads of fields, `Shape at`, and size_of(Shape) in a piece of a line.
  function rewriteText(text: string, scope: number, li: number): string {
    const { toks, cut } = lex(text);
    let out = '';
    let last = 0;
    for (let p = 0; p < toks.length;) {
      const t = toks[p];
      if (t.t === 'id' && shapes.has(t.s) && toks[p + 1] && toks[p + 1].s === 'at') {
        out += text.slice(last, t.a);
        last = toks[p + 1].b;
        p += 2;
        continue;
      }
      if (t.s === 'size_of' && toks[p + 1]?.s === '(' && toks[p + 2] && shapes.has(toks[p + 2].s) && toks[p + 3]?.s === ')') {
        out += text.slice(last, t.a) + String(shapes.get(toks[p + 2].s)!.size);
        last = toks[p + 3].b;
        p += 4;
        continue;
      }
      if (t.t === 'id' && toks[p + 1]?.s === '.' && toks[p + 2]?.t === 'id' && (p === 0 || toks[p - 1].s !== '.')) {
        const v = viewOf(scope, t.s);
        if (v) {
          const c = chain(text, toks, p, shapes.get(v)!, scope, li);
          out += text.slice(last, t.a) + (isScalar(c.f) ? loadOf(c.f, c.addr) : `(${c.addr})`);
          last = toks[c.q - 1].b;
          p = c.q;
          continue;
        }
      }
      p++;
    }
    return out + text.slice(last, cut) + text.slice(cut);
  }

  // A line: `view.field be value` statements become pokeN calls; the rest is
  // read through rewriteText.
  for (let li = 0; li < lines.length; li++) {
    const text = lines[li];
    if (!text.length) continue;
    const scope = scopeOf[li];
    const { toks, cut } = lex(text);
    let out = '';
    let last = 0;
    for (let k = 0; k < toks.length; k++) {
      const start = k === 0 || pairAt(toks, k - 2, ':') || pairAt(toks, k - 2, ';');
      if (!(start && toks[k].t === 'id' && toks[k + 1]?.s === '.' && toks[k + 2]?.t === 'id')) continue;
      const v = viewOf(scope, toks[k].s);
      if (!v) continue;
      const c = chain(text, toks, k, shapes.get(v)!, scope, li);
      if (toks[c.q]?.s !== 'be') continue;
      if (!isScalar(c.f)) throw err(`${toks[k].s}.… be: only a number field (u8 … i64) can be set`, li);
      // The value runs to a `;;` closing this line's block, or the line's end.
      let e = c.q + 1;
      let depth = 0;
      for (; e < toks.length; e++) {
        const s = toks[e].s;
        if (s === '(' || s === '[') depth++;
        if (s === ')' || s === ']') depth--;
        if (depth === 0 && pairAt(toks, e, ';')) break;
      }
      const valueEnd = e < toks.length ? toks[e].a : cut;
      const value = rewriteText(text.slice(toks[c.q].b, valueEnd), scope, li).trim();
      out += rewriteText(text.slice(last, toks[k].a), scope, li) + `poke${c.f.esz * 8}(${c.addr}, ${value})`;
      last = valueEnd;
      if (e < toks.length) out += ' ';
      k = e - 1;
    }
    lines[li] = out + rewriteText(text.slice(last), scope, li);
  }
  return lines.join('\n');
}
