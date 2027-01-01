// SDEV v2 "Prism" — shared lexer and error class.

export const KEYWORDS = new Set([
  'say', 'ask', 'set', 'to', 'if', 'else', 'end', 'for', 'each', 'in',
  'while', 'return', 'with', 'true', 'false', 'nothing', 'is', 'not',
  'and', 'or', 'more', 'less', 'match',
]);

// Extended programs are compiled as the canonical v2 they lower to. This maps a
// line of that text back to the line the author wrote (0: a helper, no line).
let lineMap = null;
export function setLineMap(map) { const before = lineMap; lineMap = map; return before; }

export class SdevError extends Error {
  constructor(msg, line) {
    if (lineMap && line) line = lineMap[line - 1] || undefined;
    super(`[sdev v2] line ${line ?? '?'}: ${msg}`);
    this.line = line;
  }
}

export function tokenize(src) {
  const tokens = [];
  let i = 0, line = 1, col = 1;
  const push = (type, value) => tokens.push({ type, value, line, col });

  while (i < src.length) {
    const c = src[i];

    // Newlines act as statement terminators in v2.
    if (c === '\n') { push('NL', '\n'); i++; line++; col = 1; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; col++; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }

    // Radix literals: 0x / 0b / 0o, underscores allowed as separators
    // (0x0900_0000). Mirrored by the lexer in lang/compiler/driver.sdev.
    if (c === '0' && /[xXbBoO]/.test(src[i + 1] || '')) {
      const base = { x: 16, b: 2, o: 8 }[src[i + 1].toLowerCase()];
      const digit = base === 16 ? /[0-9a-fA-F_]/ : base === 8 ? /[0-7_]/ : /[01_]/;
      let j = i + 2;
      let s = '';
      while (j < src.length && digit.test(src[j])) { if (src[j] !== '_') s += src[j]; j++; }
      if (s.length) {
        col += j - i;
        i = j;
        const big = BigInt({ 16: '0x', 8: '0o', 2: '0b' }[base] + s);
        tokens.push({ type: 'NUM', value: parseInt(s, base), big, line, col, isFloat: false });
        continue;
      }
    }

    if (/[0-9]/.test(c)) {
      let s = '';
      while (i < src.length && /[0-9.]/.test(src[i])) { s += src[i++]; col++; }
      // 1.5e3, 2E-7: an exponent makes it a decimal
      const e = /^[eE][+-]?[0-9]+/.exec(src.slice(i, i + 40));
      if (e) { s += e[0]; i += e[0].length; col += e[0].length; }
      const isFloat = s.includes('.') || e !== null;
      // Integers also keep their exact value: the seed VM holds 64-bit words.
      const big = !isFloat ? BigInt(s) : undefined;
      tokens.push({ type: 'NUM', value: parseFloat(s), big, line, col, isFloat });
      continue;
    }

    if (c === '"' || c === "'") {
      const quote = c; i++; col++;
      let s = '';
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < src.length) {
          const n = src[i + 1];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n === '\\' ? '\\' : n === quote ? quote : n;
          i += 2; col += 2;
        } else {
          if (src[i] === '\n') { line++; col = 0; }
          s += src[i++]; col++;
        }
      }
      i++; col++;
      push('STR', s); continue;
    }

    // Unicode letters + _, matching lang/compiler/lexer.sdev.
    if (/[\p{L}_]/u.test(c)) {
      let s = '';
      while (i < src.length && /[\p{L}\p{N}_]/u.test(src[i])) { s += src[i++]; col++; }
      if (KEYWORDS.has(s)) push('KW', s);
      else if (s === 'yep' || s === 'nope') push('KW', s === 'yep' ? 'true' : 'false');
      else push('IDENT', s);
      continue;
    }

    if (c === '|' && src[i + 1] === '>') { push('OP', '|>'); i += 2; col += 2; continue; }
    if (c === '<' && src[i + 1] === '=') { push('OP', '<='); i += 2; col += 2; continue; }
    if (c === '>' && src[i + 1] === '=') { push('OP', '>='); i += 2; col += 2; continue; }
    if (c === '-' && src[i + 1] === '>') { push('OP', '->'); i += 2; col += 2; continue; }

    if ('+-*/%(),[]{}:.<>|'.includes(c)) {
      push('OP', c); i++; col++; continue;
    }

    throw new SdevError(`Unexpected character '${c}'`, line);
  }
  push('EOF', null);
  return tokens;
}
