// Lexer for extended sdev v2 (records, choices, services, tests …).
//
// A superset of `../v2-lexer.mjs`: every canonical token is read the same way,
// and each token keeps its exact source text (`raw`) so lowering can print
// literals back unchanged. Extra tokens: f"…" strings, `=>`, `??`, `?`, `..`
// and the compound assignments `+= -= *= /= %=`.

import { KEYWORDS, SdevError } from '../v2-lexer.mjs';

const TWO = ['|>', '<=', '>=', '->', '=>', '??', '..', '+=', '-=', '*=', '/=', '%='];

function readString(src, i, line) {
  const quote = src[i];
  const start = i;
  const startLine = line;
  i++;
  while (i < src.length && src[i] !== quote) {
    if (src[i] === '\\' && i + 1 < src.length) { i += 2; continue; }
    if (src[i] === '\n') line++;
    i++;
  }
  if (i >= src.length) throw new SdevError('this text is never closed', startLine);
  i++;
  return { raw: src.slice(start, i), end: i, line };
}

/** Split the inside of an f"…" string into literal pieces and {expression} pieces. */
function splitInterpolation(raw, line) {
  const quote = raw[0];
  const body = raw.slice(1, -1);
  const parts = [];
  let lit = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\') { lit += c + (body[i + 1] ?? ''); i++; continue; }
    if ((c === '{' || c === '}') && body[i + 1] === c) { lit += c; i++; continue; }
    if (c === '}') throw new SdevError('a lone } in f"…" text — write }} for a brace', line);
    if (c !== '{') { lit += c; continue; }
    let depth = 1;
    let j = i + 1;
    let inner = null;
    for (; j < body.length && depth; j++) {
      const d = body[j];
      if (inner) { if (d === inner) inner = null; continue; }
      if (d === '"' || d === "'") inner = d;
      else if (d === '{') depth++;
      else if (d === '}') depth--;
    }
    if (depth) throw new SdevError('a { in f"…" text is never closed — write {{ for a brace', line);
    if (lit) parts.push({ lit: quote + lit + quote });
    lit = '';
    parts.push({ code: body.slice(i + 1, j - 1) });
    i = j - 1;
  }
  if (lit || !parts.length) parts.push({ lit: quote + lit + quote });
  return parts;
}

export function tokenizeExtended(src, firstLine = 1) {
  const out = [];
  let i = 0;
  let line = firstLine;
  let spaced = true;
  const push = (type, value, raw, at = line) => {
    out.push({ type, value, raw, line: at, spaced });
    spaced = false;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { push('NL', '\n', '\n'); i++; line++; spaced = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\uFEFF') { i++; spaced = true; continue; }
    if (c === '#' || (c === '/' && src[i + 1] === '/')) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (/[0-9]/.test(c)) {
      const radix = /^0[xXbBoO][0-9a-fA-F_]+/.exec(src.slice(i, i + 70));
      if (radix) {
        const digits = radix[0].slice(2).replace(/_/g, '');
        const base = { x: 16, b: 2, o: 8 }[radix[0][1].toLowerCase()];
        push('NUM', parseInt(digits, base), radix[0]);
        out[out.length - 1].isFloat = false;
        i += radix[0].length;
        continue;
      }
      let j = i;
      while (j < src.length && /[0-9]/.test(src[j])) j++;
      let isFloat = false;
      if (src[j] === '.' && /[0-9]/.test(src[j + 1] ?? '')) {
        isFloat = true;
        j++;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      const e = /^[eE][+-]?[0-9]+/.exec(src.slice(j, j + 40));
      if (e) { isFloat = true; j += e[0].length; }
      const raw = src.slice(i, j);
      push('NUM', parseFloat(raw), raw);
      out[out.length - 1].isFloat = isFloat;
      i = j;
      continue;
    }
    if (c === '"' || c === "'") {
      const at = line;
      const s = readString(src, i, line);
      push('STR', s.raw.slice(1, -1), s.raw, at);
      line = s.line;
      i = s.end;
      continue;
    }
    if (c === 'f' && (src[i + 1] === '"' || src[i + 1] === "'") && !/[\p{L}\p{N}_]/u.test(src[i - 1] ?? '')) {
      const at = line;
      const s = readString(src, i + 1, line);
      push('FSTR', splitInterpolation(s.raw, at), s.raw, at);
      line = s.line;
      i = s.end;
      continue;
    }
    if (/[\p{L}_]/u.test(c)) {
      let j = i;
      while (j < src.length && /[\p{L}\p{N}_]/u.test(src[j])) j++;
      const w = src.slice(i, j);
      if (KEYWORDS.has(w)) push('KW', w, w);
      else if (w === 'yep' || w === 'nope') push('KW', w === 'yep' ? 'true' : 'false', w === 'yep' ? 'true' : 'false');
      else push('IDENT', w, w);
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (TWO.includes(two)) { push('OP', two, two); i += 2; continue; }
    if ('+-*/%(),[]{}:.<>|?'.includes(c)) { push('OP', c, c); i++; continue; }
    throw new SdevError(`Unexpected character '${c}'`, line);
  }
  push('EOF', null, '');
  return out;
}
