// SDEV v2 shapes: sized memory layouts, desugared to peek/poke.
//
//   shape Uart
//     dr    u32 at 0x00
//     fr    u32 at 0x18
//     buf   [16] u8
//   end
//
//   set uart to Uart at 0x0900_0000
//   say uart.fr                 → say peek32(uart + 24)
//   set uart.dr to 65           → set _ to poke32(uart + 0, 65)
//   say size_of(Uart)           → say 44
//
// A source-to-source pass that runs right after `use` linking (prelink), so
// the reference compiler, both native backends and the self-hosted compiler
// (`shapes_desugar` in lang/compiler/shapes.sdev, a line-for-line mirror —
// scripts/test-shapes.mjs checks that both produce the same text) all see
// plain v2 with peek/poke and constant offsets. Line numbers are kept: a
// shape block becomes blank lines, rewrites stay on their line, and helpers
// are appended after the last line.
//
// Field types: u8 u16 u32 u64, i8 i16 i32 i64 (sign-extended reads), an
// earlier shape (nested), and fixed arrays `[N] type`. Without `at`, a field
// follows the previous one at its natural alignment (C struct layout); the
// shape's size is rounded up to its largest alignment.
//
// A view is a variable set from `Shape at address` (its value is just the
// address). Views set in the main program can be used inside functions; a
// parameter becomes a view with `set p to Shape at p`. `a.b.c` walks nested
// shapes, `a.items[i]` indexes an array field; a chain that ends on a shape
// or an array is its address. Errors name the line, like the parser's.

import { SdevError } from './v2-lexer.mjs';
import { prelink, defaultReadModule } from './prelink.mjs';

const SCALARS = {
  u8: [1, 'u'], u16: [2, 'u'], u32: [4, 'u'], u64: [8, 'u'],
  i8: [1, 'i'], i16: [2, 'i'], i32: [4, 'i'], i64: [8, 'i'],
};

const isDigit = (c) => c >= 48 && c <= 57;
const isIdStart = (c) => c === 95 || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128;
const isIdChar = (c) => isIdStart(c) || isDigit(c);

/** Does any line declare a shape? (The fast path: nothing to do.) */
export function hasShapes(src) {
  for (const line of src.split('\n')) {
    const w = words(line);
    if (w.length === 2 && w[0] === 'shape' && isIdStart(w[1].charCodeAt(0))) return true;
  }
  return false;
}

// Words of a line up to any `#` comment (shape and field lines hold no text).
function words(line) {
  const hash = line.indexOf('#');
  if (hash >= 0) line = line.slice(0, hash);
  return line.trim().split(/[ \t\r]+/).filter((x) => x.length);
}

// Tokens of one line outside strings and comments: { t: 'id'|'num'|'str'|'p',
// s: text, a: start, b: end }. `cut` is where a comment starts (or the end).
function lex(text) {
  const toks = [];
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
function parseNum(s) {
  let base = 10;
  let i = 0;
  if (s.length > 2 && s[0] === '0' && /[xXbBoO]/.test(s[1])) {
    base = { x: 16, b: 2, o: 8 }[s[1].toLowerCase()];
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

const alignUp = (v, a) => Math.ceil(v / a) * a;

/** Rewrite every shape in `src` (already prelinked) into plain v2. */
export function desugarShapes(src) {
  if (!hasShapes(src)) return src;
  const lines = src.split('\n');
  const shapes = new Map();
  const fieldNames = new Set();
  const err = (msg, li) => new SdevError(msg, li + 1);

  // ---- 1. shape blocks → layouts, and blank lines ---------------------------
  let firstShape = -1;
  for (let li = 0; li < lines.length; li++) {
    const w = words(lines[li]);
    if (!(w.length === 2 && w[0] === 'shape' && isIdStart(w[1].charCodeAt(0)))) continue;
    const name = w[1];
    if (shapes.has(name) || SCALARS[name]) throw err(`shape ${name} is declared twice`, li);
    const sh = { name, size: 0, align: 1, fields: new Map() };
    if (firstShape < 0) firstShape = li;
    let cursor = 0;
    lines[li] = '';
    let lj = li + 1;
    for (;;) {
      if (lj >= lines.length) throw err(`shape ${name} has no \`end\``, li);
      const raw = lines[lj];
      const hash = raw.indexOf('#');
      const fw = words(hash >= 0 ? raw.slice(0, hash) : raw);
      lines[lj] = '';
      if (fw.length === 1 && fw[0] === 'end') break;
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
        let esz;
        let ealign;
        let kind;
        let sub = null;
        if (type && SCALARS[type]) {
          [esz, kind] = SCALARS[type];
          ealign = esz;
        } else if (type && shapes.has(type)) {
          sub = shapes.get(type);
          esz = sub.size;
          ealign = sub.align;
          kind = 's';
        } else {
          throw err(`shape ${name}: ${fname} needs a type (u8 u16 u32 u64 i8 i16 i32 i64 or an earlier shape), got ${type ?? 'nothing'}`, lj);
        }
        let off;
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
        sh.fields.set(fname, { off, esz, kind, sub, count, type });
        fieldNames.add(fname);
      }
      lj++;
    }
    sh.size = alignUp(cursor, sh.align);
    shapes.set(name, sh);
    li = lj;
  }

  // ---- 2. scopes: which names are views of which shape ----------------------
  // Scope 0 is the main program; each top-level `to` opens scope 1, 2, …
  const scopeOf = new Array(lines.length).fill(0);
  const views = [new Map()];
  const params = [new Set()];
  let hasKinds = false;
  {
    let depth = 0;
    let scope = 0;
    for (let li = 0; li < lines.length; li++) {
      const { toks } = lex(lines[li]);
      if (!toks.length) { scopeOf[li] = scope; continue; }
      const w0 = toks[0].s;
      if (w0 === 'to' && toks[0].t === 'id' && depth === 0) {
        scope = views.length;
        views.push(new Map());
        params.push(new Set());
        for (let k = 3; k < toks.length; k++) if (toks[k].t === 'id') params[scope].add(toks[k].s);
      }
      scopeOf[li] = scope;
      if (w0 === 'kind' && toks.length > 1 && toks[1].t === 'id') hasKinds = true;
      if (w0 === 'set' && toks.length > 3 && toks[1].t === 'id' && toks[2].s === 'to') {
        const x = toks[1].s;
        const isView = toks[3].t === 'id' && shapes.has(toks[3].s) && toks[4] && toks[4].s === 'at';
        const v = isView ? toks[3].s : null;
        const m = views[scope];
        if (m.has(x) && m.get(x) !== v) {
          throw err(`${x} is set both as ${m.get(x) ? `a ${m.get(x)} view` : 'a plain value'} and as ${v ? `a ${v} view` : 'a plain value'}; use another name`, li);
        }
        m.set(x, v);
      }
      // Block depth, as the parser counts it.
      if (toks[0].t === 'id' && ['to', 'while', 'for', 'if', 'attempt', 'kind'].includes(w0)) depth++;
      for (const t of toks) if (t.t === 'id' && t.s === 'make') depth++;
      if (w0 === 'end') depth--;
      if (depth === 0) scope = 0;
    }
  }
  const viewOf = (scope, x) => {
    if (scope > 0) {
      if (views[scope].has(x)) return views[scope].get(x);
      if (params[scope].has(x)) return null;
    }
    return views[0].get(x) ?? null;
  };

  // ---- 3. rewrite field access ----------------------------------------------
  const used = { peek: false, i8: false, i16: false, i32: false };

  // Walk `x.a.b[i]…` from token p (the base name). → { q: next token,
  // addr, f: final field or null, sh: shape when the chain is a view }
  const chain = (text, toks, p, sh, scope, li) => {
    let addr = toks[p].s;
    let q = p + 1;
    let f = null;
    while (toks[q] && toks[q].s === '.' && toks[q + 1] && toks[q + 1].t === 'id') {
      if (!sh) break;
      const fname = toks[q + 1].s;
      f = sh.fields.get(fname);
      if (!f) throw err(`shape ${sh.name} has no field ${fname}`, li);
      if (f.off) addr += ` + ${f.off}`;
      q += 2;
      sh = null;
      if (f.count) {
        if (!(toks[q] && toks[q].s === '[')) { f = { array: true }; break; }
        let depth = 0;
        let r = q;
        for (; r < toks.length; r++) {
          if (toks[r].s === '[') depth++;
          if (toks[r].s === ']') { depth--; if (depth === 0) break; }
        }
        if (r >= toks.length) throw err('missing ] after an index', li);
        const inner = rewriteText(text.slice(toks[q].b, toks[r].a), scope, li);
        addr += ` + (${inner.trim()})${f.esz > 1 ? ` * ${f.esz}` : ''}`;
        q = r + 1;
      }
      if (f.kind === 's') { sh = f.sub; f = null; }
      else break;
    }
    return { q, addr, f, sh };
  };

  const loadOf = (f, addr) => {
    used.peek = true;
    const peek = `peek${f.esz * 8}(${addr})`;
    if (f.kind === 'i' && f.esz < 8) { used[`i${f.esz * 8}`] = true; return `__shape_i${f.esz * 8}(${peek})`; }
    return peek;
  };

  // Rewrite reads of fields, `Shape at`, and size_of(Shape) in an expression.
  function rewriteText(text, scope, li) {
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
      if (t.s === 'size_of' && toks[p + 1] && toks[p + 1].s === '(' && toks[p + 2] && shapes.has(toks[p + 2].s) && toks[p + 3] && toks[p + 3].s === ')') {
        out += text.slice(last, t.a) + String(shapes.get(toks[p + 2].s).size);
        last = toks[p + 3].b;
        p += 4;
        continue;
      }
      if (t.t === 'id' && toks[p + 1] && toks[p + 1].s === '.' && toks[p + 2] && toks[p + 2].t === 'id' && (p === 0 || toks[p - 1].s !== '.')) {
        const v = viewOf(scope, t.s);
        if (v) {
          const c = chain(text, toks, p, shapes.get(v), scope, li);
          out += text.slice(last, t.a) + (c.f && !c.f.array ? loadOf(c.f, c.addr) : `(${c.addr})`);
          last = toks[c.q - 1].b;
          p = c.q;
          continue;
        }
        if (fieldNames.has(toks[p + 2].s) && !hasKinds) {
          throw err(`${t.s}.${toks[p + 2].s}: ${t.s} is not a shape view here — write \`set ${t.s} to <Shape> at ${t.s}\` first`, li);
        }
      }
      p++;
    }
    return out + text.slice(last, cut) + text.slice(cut);
  }

  for (let li = 0; li < lines.length; li++) {
    const text = lines[li];
    if (!text.length) continue;
    const scope = scopeOf[li];
    const { toks, cut } = lex(text);
    // `set view.field to value` → `set _ to pokeN(address, value)`
    if (toks.length > 3 && toks[0].s === 'set' && toks[1].t === 'id' && toks[2].s === '.') {
      const v = viewOf(scope, toks[1].s);
      if (v) {
        const c = chain(text, toks, 1, shapes.get(v), scope, li);
        if (!(c.f && !c.f.array)) throw err(`set ${toks[1].s}.…: only a number field (u8 … i64) can be set`, li);
        if (!(toks[c.q] && toks[c.q].s === 'to')) throw err(`expected \`to\` after ${text.slice(toks[1].a, toks[c.q - 1].b)}`, li);
        used.peek = true;
        const value = rewriteText(text.slice(toks[c.q].b, cut), scope, li).trim();
        lines[li] = `${text.slice(0, toks[0].a)}set _ to poke${c.f.esz * 8}(${c.addr}, ${value})${cut < text.length ? ` ${text.slice(cut)}` : ''}`;
        continue;
      }
    }
    lines[li] = rewriteText(text, scope, li);
  }

  // The hosted peek/poke (natively the hardware library links in as nothing and
  // the intrinsics are real instructions) go on the first shape's line, now
  // blank: its memory must be set up before the program's top level runs, and
  // the lines before it keep their numbers. The second prelink pass links it
  // once, like any other `use`.
  if (used.peek) lines[firstShape] = 'use "lang/stdlib/v2/hw.sdev"';
  let out = lines.join('\n');
  // Signed reads, as functions after everything else.
  const SX = { i8: [128, 256], i16: [32768, 65536], i32: ['0x8000_0000', '0x1_0000_0000'] };
  for (const k of ['i8', 'i16', 'i32']) {
    if (used[k]) out += `\nto __shape_${k} with v\n  if v >= ${SX[k][0]}\n    return v - ${SX[k][1]}\n  end\n  return v\nend\n`;
  }
  return out;
}

/**
 * What every v2 compiler reads: prelink, shapes, then prelink again with the
 * same include-once set (for the hardware library shapes may need).
 */
export function prelinkV2(source, readModule = defaultReadModule) {
  const seen = new Set();
  const linked = prelink(source, readModule, seen);
  if (!hasShapes(linked)) return withInterruptHandler(linked);
  return withInterruptHandler(prelink(desugarShapes(linked), readModule, seen));
}

/**
 * `on_interrupt` is optional, as on bare metal (where the runtime's is weak):
 * a program that uses the interrupt library (lang/stdlib/v2/irq.sdev) only for
 * its timer gets a handler that does nothing. Mirrored by `irq_default_handler`
 * in lang/compiler/shapes.sdev (run by driver.sdev).
 */
export function withInterruptHandler(src) {
  if (!src.includes('\nto irq_run_handler ')) return src;
  if (('\n' + src).includes('\nto on_interrupt ')) return src;
  return src + '\nto on_interrupt with id\n  return 0\nend\n';
}
