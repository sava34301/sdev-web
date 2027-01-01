// Classic (v1) programs that use the extended syntax: records, choices, match, tasks, tests …
//
// Such a program keeps v1's spelling (`conjure … :: … ;;`, `forge x be 1`) and v1's rules for
// values without a type. Here it becomes the same tree that `parser.mjs` makes of a v2
// program, so everything after that is shared; `classic-lower.mjs` prints what is different.
// A classic program that uses none of the syntax is never touched: v1's interpreter runs it.
// `!#ai` programs become classic ones first (lang/agent/ai-dialect.sdev).

import { SdevError } from '../v2-lexer.mjs';

// Every spelling of v1's keywords, as in src/lang/core/keywords.ts (test:classic compares them).
export const WORDS = {
  FORGE: ['forge', 'let', 'var'], FIXED: ['fixed', 'const'], CONJURE: ['conjure', 'func', 'def'], ESSENCE_KW: ['essence', 'kind', 'class'],
  EXTEND: ['extend', 'extends'], FEATURE: ['facet', 'feature'], REFINE: ['augment', 'refine'], BE: ['be'],
  PONDER: ['ponder', 'if'], OTHERWISE: ['otherwise', 'else'], ELIF: ['elsewise', 'elif'], CYCLE: ['cycle', 'while'], ITERATE: ['iterate', 'for'],
  THROUGH: ['through', 'in'], WITHIN: ['within', 'foreach'], YIELD: ['yield', 'return'], YEET: ['yeet', 'break'], SKIP: ['skip', 'continue'], PASS: ['idle', 'pass'],
  EMIT: ['exhale', 'emit'], DELEGATE: ['channel', 'delegate'],
  ATTEMPT: ['attempt', 'try'], RESCUE: ['rescue', 'except', 'catch'], FINALLY: ['ensure', 'finally'], RAISE: ['hurl', 'raise', 'throw'], ASSERT: ['insist', 'assert'],
  WITH: ['enfold', 'with'], AS: ['alias', 'as'], GLOBAL: ['worldly', 'global'], NONLOCAL: ['outer', 'nonlocal'], DEL: ['banish', 'del'],
  MATCH: ['discern', 'match'], CASE: ['omen', 'case'], WHEN: ['when', 'guard'],
  SUMMON: ['summon', 'import', 'use'], FROM: ['from'],
  LAMBDA: ['spell', 'lambda'], NEW: ['new'], SELF: ['self'], SUPER: ['super'], ASYNC: ['async'], AWAIT: ['await'],
  YEP: ['yep', 'true'], NOPE: ['nope', 'false'], VOID: ['void', 'none', 'null'],
  ALSO: ['also', 'and'], EITHER: ['either', 'or'], ISNT: ['isnt', 'not'], EQUALS: ['equals', 'eq'], DIFFERS: ['differs', 'ne'], IS: ['same', 'is'],
};
const WORD = new Map(Object.entries(WORDS).flatMap(([t, ws]) => ws.map((w) => [w, t])));
// The words whose place in the tree is the same get v2's name, so that `parser.mjs` reads them.
const AS_V2 = {
  FORGE: 'set', CONJURE: 'to', PONDER: 'if', OTHERWISE: 'else', CYCLE: 'while', ITERATE: 'for', THROUGH: 'in', YIELD: 'return', WITH: 'with', MATCH: 'match',
  YEP: 'true', NOPE: 'false', VOID: 'nothing', ALSO: 'and', EITHER: 'or', ISNT: 'not', IS: 'is',
};
// These can still be names: `forge match be 3`.
const SOFT = new Set(['MATCH', 'WITH', 'IS', 'FIXED', 'ESSENCE_KW', 'FEATURE', 'REFINE', 'ELIF', 'PASS', 'EMIT', 'DELEGATE', 'FINALLY', 'RAISE', 'ASSERT', 'AS', 'GLOBAL', 'NONLOCAL', 'DEL', 'CASE', 'WHEN', 'FROM', 'LAMBDA', 'WITHIN', 'SELF', 'SUPER', 'NEW']);

// ── is it such a program? ───────────────────────────────────────────────
/** the program with comments removed and quoted text emptied, line by line */
function mask(src) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const s = src.slice(i, e < 0 ? src.length : e + 2); out += s.replace(/[^\n]/g, ' '); i += s.length - 1; continue; }
    if (c === '#' || (c === '/' && src[i + 1] === '/')) { while (i < src.length && src[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const long = src.startsWith(c.repeat(3), i);
      const close = long ? c.repeat(3) : c;
      let j = i + close.length;
      let lines = '';
      while (j < src.length && !src.startsWith(close, j)) {
        if (src[j] === '\n') { if (!long && c !== '`') break; lines += '\n'; }
        j += src[j] === '\\' ? 2 : 1;
      }
      out += c + c + lines;
      i = j + close.length - 1;
      continue;
    }
    out += c;
  }
  return out;
}
const TO = '(?:conjure|func|def)';
const SURE = [
  /^[ \t]*(?:once[ \t]+)?record[ \t]+\p{Lu}[^\n]*::/mu,
  /^[ \t]*(?:choice|trait|service|layer|model)[ \t]+\p{Lu}[^\n]*::/mu,
  /^[ \t]*bundle[ \t]+\p{Lu}[\p{L}\p{N}_]*[ \t]+is\b/mu,
  /^[ \t]*implement[ \t]+[\p{L}_]+[ \t]+(?:for|iterate)[ \t][^\n]*::/mu,
  /^[ \t]*type[ \t]+\p{Lu}[\p{L}\p{N}_]*[ \t]+is\b/mu,
  /^[ \t]*test[ \t]+(?:""|''|``)[^\n]*::/m,
  new RegExp(`^[ \\t]*(?:default[ \\t]+)?${TO}[ \\t]+[\\p{L}_][\\p{L}\\p{N}_]*[ \\t]+of[ \\t]+\\p{Lu}`, 'mu'),
  new RegExp(`^[ \\t]*${TO}[ \\t]+[\\p{L}_][^\\n]*\\)[^\\n]*[ \\t](?:returns|needs|fails)[ \\t]+[\\p{L}(]`, 'mu'),
  new RegExp(`^[ \\t]*${TO}[ \\t]+[\\p{L}_][\\p{L}\\p{N}_]*[ \\t]*\\([^\\n)]*:[ \\t]*(?:number|decimal|text|truth|tome|anything|list|maybe|channel|task|shared|function|any)\\b`, 'mu'),
  /^[ \t]*(?:forge|let|var)[ \t]+[\p{L}_][\p{L}\p{N}_]*[ \t]*:[ \t]*(?:number|decimal|text|truth|tome|anything|list|maybe|channel|task|shared|function|any)\b/mu,
  /^[ \t]*(?:requires|ensures)[ \t]+[\p{L}_(]/mu,
  /^[ \t]*(?:fail)[ \t]+\p{Lu}/mu,
  /^[ \t]*(?:defer|errdefer)[ \t]+[\p{L}_]/mu,
  /^[ \t]*provide[ \t]+\p{Lu}[^\n]*::/mu,
  /^[ \t]*check[ \t]+\p{Lu}/mu,
  /^[ \t]*together(?:[ \t]+limit\b[^\n]*)?[ \t]*::/m,
  /\bchannel[ \t]+of[ \t]+[\p{L}(]/u,
  /\bwait[ \t]+(?:for|iterate)[ \t]+first\b/,
  /\?\?|[\p{L}\p{N}_)\]]\?(?!\?)/u,
  /(?<!\.)\.\.(?!\.)/,
  /\b(?:race|all)(?:[ \t]+(?:for[ \t]+success|limit\b[^\n]*))?[ \t]*::/,
  /(?:\b(?:yield|return|be|say)|[=(,])[ \t]*within[ \t]+[^\n]*::/,
  /\bdbg\(/,
];
const ARROWS = /^[ \t]*(?:[^\n]*(?:\bbe|=|\byield|\breturn)[ \t]+)?(?:match|discern)[ \t]+[^\n]*::[ \t]*\n(?:[ \t]*\n)*(?![ \t]*(?:omen|case)\b)[^\n]*->/m;
// v2 files do not always say so in their first line: these are never in one
const LOOKS = /::|;;|^[ \t]*(?:forge|let|var|conjure|ponder|speak)\b/m;
const OTHER = /^[ \t]*(?:#!sdev (?:v2|cortex)|#!dialect\b)/m;

/** does this classic source use the extended syntax? (`source`: without anything expanded) */
export function usesClassic(source) {
  if (OTHER.test(source.split('\n', 20).join('\n'))) return false;
  const code = mask(source);
  if (!LOOKS.test(code)) return false;
  // a library of v2 can only be used from here
  if (/^[ \t]*use[ \t]+"lang\/stdlib\/[^"]+"[ \t]*$/m.test(source)) return true;
  if (SURE.some((r) => r.test(code)) || ARROWS.test(code)) return true;
  if (/(?<![\p{L}\p{N}_.])(?:shared|map_together|exact|clamped|wrapped)\(/u.test(code)) {
    for (const n of ['shared', 'map_together', 'exact', 'clamped', 'wrapped']) if (new RegExp(`(?<![\\p{L}\\p{N}_.])${n}\\(`, 'u').test(code) && !new RegExp(`\\b(?:${TO}|forge|let|var|fixed|const)[ \\t]+${n}\\b`).test(code)) return true;
  }
  return /(?<![\p{L}\p{N}_.])todo(?![\p{L}\p{N}_]|[ \t]*(?:[.([:]|be\b))/u.test(code) && !new RegExp(`\\b(?:${TO}|forge|let|var|fixed|const|iterate|for|rescue|catch)[ \\t]+todo\\b|[(,][ \\t]*todo[ \\t]*(?:[,)][^\\n]*(?:::|->))`).test(code);
}

// ── tokens ──────────────────────────────────────────────────────────────
const quote = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;
const THREE = ['**=', '...'];
const TWO = ['::', ';;', '->', '=>', '??', '..', '==', '!=', '<>', '<=', '>=', '|>', '**', '+=', '-=', '*=', '/=', '%=', '^=', '\\=', ':=', '<<', '>>', '{|', '|}'];

export function tokenizeClassic(src, firstLine = 1) {
  const out = [];
  let i = 0;
  let line = firstLine;
  let spaced = true;
  const push = (type, value, raw, more) => { out.push({ type, value, raw, line, spaced, cl: true, ...more }); spaced = false; };
  const isWord = (c) => c !== undefined && /[\p{L}\p{N}\p{M}_]/u.test(c);
  const text = (prefix) => {
    const at = line;
    const q = src[i];
    const long = src.startsWith(q.repeat(3), i);
    const close = long ? q.repeat(3) : q;
    i += close.length;
    let v = '';
    while (i < src.length && !src.startsWith(close, i)) {
      const c = src[i];
      if (c === '\n') { if (!long && q !== '`') throw new SdevError('this text is never closed', at); line++; v += c; i++; continue; }
      if (c !== '\\' || i + 1 >= src.length) { v += c; i++; continue; }
      const e = src[i + 1];
      if (prefix === 'r') { v += c + e; i += 2; continue; }
      i += 2;
      if (e === 'u' && src[i] === '{') { const j = src.indexOf('}', i); v += String.fromCodePoint(parseInt(src.slice(i + 1, j), 16) || 0); i = j + 1; continue; }
      if (e === 'x') { const m = /^[0-9a-fA-F]{0,2}/.exec(src.slice(i, i + 2))[0]; v += String.fromCharCode(parseInt(m, 16) || 0); i += m.length; continue; }
      // f"…" still needs to know which braces were written with a backslash
      v += { n: '\n', t: '\t', r: '\r', 0: '\0', a: '\x07', b: '\b', f: '\f', v: '\v' }[e] ?? (prefix === 'f' && (e === '{' || e === '}') ? e + e : e);
    }
    if (i >= src.length) throw new SdevError('this text is never closed', at);
    i += close.length;
    if (prefix === 'b') throw new SdevError('b"…" is not there in programs with records, tasks or tests', at);
    const now = line;
    line = at;
    push(prefix === 'f' ? 'FSTR' : 'STR', v, quote(v));
    line = now;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { push('NL', '\n', '\n'); i++; line++; spaced = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\uFEFF') { i++; spaced = true; continue; }
    if (c === '#' || (c === '/' && src[i + 1] === '/')) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      const s = src.slice(i, e < 0 ? src.length : e + 2);
      line += s.split('\n').length - 1;
      i += s.length;
      spaced = true;
      continue;
    }
    if (/[0-9]/.test(c)) {
      const radix = /^0[xXbBoO][0-9a-fA-F_]+/.exec(src.slice(i, i + 70));
      const m = radix ?? /^[0-9](?:_?[0-9])*(?:\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9]+)?/.exec(src.slice(i, i + 400));
      const digits = m[0].replace(/_/g, '');
      const v = radix ? parseInt(digits.slice(2), { x: 16, b: 2, o: 8 }[digits[1].toLowerCase()]) : parseFloat(digits);
      push('NUM', v, m[0], { isFloat: !radix && /[.eE]/.test(digits) });
      i += m[0].length;
      continue;
    }
    if (/[fFrRbB]/.test(c) && /["'`]/.test(src[i + 1] ?? '') && !isWord(src[i - 1])) { i++; text(c.toLowerCase()); continue; }
    if (c === '"' || c === "'" || c === '`') { text(''); continue; }
    if (/[\p{L}_]/u.test(c)) {
      let j = i;
      while (j < src.length && isWord(src[j])) j++;
      const w = src.slice(i, j);
      i = j;
      const t = WORD.get(w);
      // `implement eq for …`, `conjure eq(self, other)`: here it is a name
      if (w === 'eq' && ['implement', 'conjure', 'default'].includes(out.at(-1)?.raw)) push('IDENT', w, w);
      else if (t === 'EQUALS' || t === 'DIFFERS') push('OP', t === 'EQUALS' ? '==' : '!=', w, { w: t });
      else if (t === 'BE') push('OP', 'be', w, { w: t });
      else if (t && AS_V2[t]) push('KW', AS_V2[t], ['YEP', 'NOPE', 'VOID'].includes(t) ? AS_V2[t] : w, { w: t });
      else if (w === 'nothing') push('KW', 'nothing', w, { w: 'VOID' });
      else push('IDENT', w, w, t ? { w: t } : undefined);
      continue;
    }
    const op = THREE.find((o) => src.startsWith(o, i)) ?? TWO.find((o) => src.startsWith(o, i)) ?? c;
    if (!THREE.includes(op) && !TWO.includes(op) && !'+-*/%(),[]{}:.<>|?~&^\\@=!;'.includes(op)) throw new SdevError(`Unexpected character '${c}'`, line);
    i += op.length;
    if (op === ';') continue;
    if (op === ';;') push('KW', 'end', ';;');
    else if (op === '=') push('OP', 'be', '=');
    else if (op === '!') push('KW', 'not', '!');
    else if (op === '<>') push('OP', '!=', op);
    else push('OP', op, op);
  }
  push('EOF', null, '');
  return joinLines(out);
}

// A line goes on in the next one after an operator, and when the next one starts with an
// operator that cannot start a statement.
const GOES_ON = new Set(['+', '*', '/', '%', '^', '**', '==', '!=', '<', '>', '<=', '>=', '|>', '~', '.', ',', '&', '<<', '>>', '\\', '??', 'be', '..']);
function joinLines(toks) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'NL') {
      let j = i;
      while (toks[j].type === 'NL') j++;
      const next = toks[j];
      const last = out[out.length - 1];
      const before = last && ((last.type === 'OP' && (GOES_ON.has(last.value) || last.value === '-' || last.value === '(' || last.value === '[')) || (last.type === 'KW' && ['and', 'or', 'not', 'in'].includes(last.value)));
      const after = (next.type === 'OP' && next.value !== 'be' && next.value !== '..' && GOES_ON.has(next.value)) || (next.type === 'KW' && next.value === 'and');
      if (before || after) { i = j - 1; continue; }
    }
    out.push(t);
  }
  return out;
}

// ── f"…" ────────────────────────────────────────────────────────────────
/** the pieces of f"…" as v1 cuts them: { text } or { code, spec, conv, label } */
function cutText(s) {
  const parts = [];
  let text = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ((c === '{' || c === '}') && s[i + 1] === c) { text += c; i++; continue; }
    if (c !== '{') { text += c; continue; }
    // regular expressions are full of braces
    const close = s.indexOf('}', i + 1);
    const inBrackets = s.lastIndexOf('[', i) > s.lastIndexOf(']', i);
    if (inBrackets || close < 0 || /^\s*\d+(?:\s*,\s*\d*)?\s*$/.test(s.slice(i + 1, close)) || /\\[pPux]$/.test(s.slice(0, i))) { text += c; continue; }
    if (text) parts.push({ text });
    text = '';
    let depth = 1;
    let j = i + 1;
    for (; j < s.length && depth; j++) depth += s[j] === '{' ? 1 : s[j] === '}' ? -1 : 0;
    let code = s.slice(i + 1, j - 1);
    i = j - 1;
    let spec;
    let level = 0;
    for (let k = 0; k < code.length; k++) {
      if ('[({'.includes(code[k])) level++;
      else if ('])}'.includes(code[k])) level--;
      else if (code[k] === '"' || code[k] === "'") { const q = code[k]; k++; while (k < code.length && code[k] !== q) k++; } else if (code[k] === ':' && !level) {
        if (code[k + 1] === ':') break; // a tome
        if (code.lastIndexOf('~', k) >= 0) continue; // c ~ a : b
        spec = code.slice(k + 1); code = code.slice(0, k); break;
      }
    }
    const conv = /!([rsa])$/.exec(code)?.[1];
    if (conv) code = code.slice(0, -2);
    let label;
    if (/[^=!<>]=\s*$/.test(code)) { label = code.slice(0, code.lastIndexOf('=')).trim(); code = label; }
    parts.push({ code, spec, conv, label });
  }
  if (text || !parts.length) parts.push({ text });
  return parts;
}

// ── statements and expressions ──────────────────────────────────────────
const isUpper = (w) => /^\p{Lu}/u.test(w);
const NOT_HERE = 'is not there in programs with records, tasks or tests';

/** The part of the grammar that is v1's own. `g` is what `parser.mjs` lends: its place in the tokens and its shared rules. */
export function classicGrammar(g) {
  const { peek, at, op, kw, word, fail, eat, skipNL, next } = g;
  const is = (w, n = 0) => peek(n).w === w;
  let noArrow = 0;      // `x ->` ends the expression: it is an arm
  let depth = 0;        // inside a function, a loop …: not the outermost level
  const line_ = () => peek().line;

  function name(what = 'a name') {
    const t = peek();
    if (t.type === 'IDENT' || (t.type === 'KW' && (SOFT.has(t.w) || t.raw === 'nothing'))) { next(); return t.raw; }
    return fail(`expected ${what}, got ${g.shown(t)}`);
  }
  /** what comes after the end of a block, on this line or a later one */
  function follows(test) {
    let n = 0;
    while (peek(n).type === 'NL') n++;
    if (!test(peek(n))) return false;
    for (; n > 0; n--) next();
    return true;
  }
  /** is `::` here the start of a tome? */
  function tomeAhead() {
    let n = 1;
    while (peek(n).type === 'NL') n++;
    if (kw('end', n)) return true;
    const t = peek(n);
    return ['STR', 'IDENT', 'NUM', 'KW'].includes(t.type) && op(':', n + 1);
  }
  /** `:: … ;;`, or v1's other form: lines up to `end` */
  function block() {
    skipNL(false);
    if (op('::')) { next(); return rest(); }
    const out = [];
    depth++;
    for (;;) {
      skipNL(false);
      const t = peek();
      if (t.type === 'EOF' || kw('end') || ['OTHERWISE', 'ELIF', 'RESCUE', 'FINALLY'].includes(t.w)) break;
      if (at('IDENT', 'end')) { next(); break; }
      const s = statement();
      if (s) out.push(...[s].flat());
    }
    depth--;
    if (!out.length) fail(`expected \`::\`, got ${g.shown(peek())}`);
    return out;
  }
  function rest() {
    const out = [];
    const keep = noArrow;
    noArrow = 0;
    depth++;
    skipNL(false);
    while (!kw('end')) {
      if (at('EOF')) fail('expected ;;, got the end of the file');
      const s = statement();
      if (s) out.push(...[s].flat());
      skipNL(false);
    }
    depth--;
    next();
    noArrow = keep;
    return out;
  }

  function statement() {
    const t = peek();
    const line = t.line;
    if (op('@')) fail(`@${peek(1).raw} ${NOT_HERE}`);
    if (peek().raw === 'shape' && peek(1).type === 'IDENT' && op('::', 2)) fail(`\`shape\` ${NOT_HERE}`);
    switch (t.w) {
      case 'FORGE': return forge();
      case 'FIXED': if (peek(1).type === 'IDENT' && (op('be', 2) || op(':', 2) || op(',', 2))) return forge(true); break;
      case 'CONJURE': return nested();
      case 'ASYNC': next(); if (is('CONJURE')) return nested(); break;
      case 'PONDER': return ponder();
      case 'CYCLE': {
        next();
        const cond = expr();
        const body = block();
        return { k: 'while', cond, body, done: afterLoop(), line };
      }
      case 'ITERATE': return iterate();
      case 'WITHIN': if (op('be', 2)) { next(); const v = name(); next(); const iter = expr(); return { k: 'foreach', name: v, iter, body: block(), none: null, line }; } break;
      case 'YIELD': next(); return { k: 'return', expr: ends() ? null : value(), line };
      case 'YEET': next(); return { k: 'break', line };
      case 'SKIP': next(); return { k: 'continue', line };
      case 'PASS': if (peek(1).type === 'NL' || kw('end', 1)) { next(); return null; } break;
      case 'ATTEMPT': return attempt();
      case 'WITH': return fail(`\`${t.raw}\` as a statement ${NOT_HERE}`);
      case 'MATCH': if (matchAhead()) return cases() ?? { k: 'match', ...arrows(), line }; break;
      case 'RAISE': next(); return ends() ? fail('say what to throw') : { k: 'throw', expr: expr(), line };
      case 'ASSERT': if (!op('(', 1) || peek(1).spaced) {
        next();
        const a = { k: 'assert', ...g.spanned(), line };
        if (op(',')) { next(); a.message = expr(); }
        return a;
      } break;
      case 'DEL': if (!op('(', 1)) {
        next();
        const out = [];
        do { const e = expr(); out.push(e.k === 'index' ? { k: 'cldel', target: e.target, idx: e.idx, line } : e.k === 'field' ? { k: 'cldel', target: e.target, idx: { k: 'str', raw: quote(e.name), line }, line } : e.k === 'ident' ? { k: 'set', name: e.name, expr: { k: 'lit', raw: 'nothing', line }, line } : fail('only a name, a field or a place can be taken away')); } while (op(',') && next());
        return out;
      } break;
      case 'GLOBAL': case 'NONLOCAL': if (peek(1).type === 'IDENT') { next(); do name(); while (op(',') && next()); return null; } break;
      case 'SUMMON': if (['IDENT', 'STR'].includes(peek(1).type)) fail(`\`${t.raw}\` ${NOT_HERE} — write use "file.sdev" on a line of its own`); break;
      case 'FROM': if (peek(1).type === 'IDENT') fail(`\`${t.raw} … import\` ${NOT_HERE}`); break;
      case 'ESSENCE_KW': if (peek(1).type === 'IDENT') { if (depth) fail('an essence belongs at the top level of the file'); return essence(); } break;
      case 'FEATURE': case 'REFINE': if (['IDENT', 'KW'].includes(peek(1).type) && !op('be', 1)) fail(`\`${t.raw}\` ${NOT_HERE}`); break;
      case 'EMIT': fail(`\`${t.raw}\` ${NOT_HERE} — send the values into a channel`); break;
      case 'BE': next(); return statement();
      // `either a :: … ;;` is another way to write `ponder a :: … ;;`
      case 'EITHER': return ponder();
      default:
    }
    if (op('::') && !tomeAhead()) { const body = block(); return { k: 'if', cond: { k: 'lit', raw: 'true', line }, then_: body, else_: null, line }; }
    const shared = g.words();
    if (shared) return shared;
    // speak x, say "hi", a
    if (t.type === 'IDENT' && ['say', 'speak', 'whisper', 'shout', 'print'].includes(t.value) && peek(1).line === line && (['STR', 'FSTR', 'NUM', 'IDENT'].includes(peek(1).type) || op('[', 1) && peek(1).spaced || op('-', 1) || ['true', 'false', 'nothing', 'not'].some((x) => kw(x, 1)))) {
      next();
      const args = [{ e: expr() }];
      while (op(',')) { next(); args.push({ e: expr() }); }
      return { k: 'exprStmt', expr: { k: 'call', name: t.value, args, line }, line };
    }
    // set x to 5
    if (t.type === 'IDENT' && t.value === 'set' && peek(1).type === 'IDENT' && !op('(', 1)) {
      let n = 1;
      while (!['NL', 'EOF'].includes(peek(n).type) && peek(n).raw !== 'to') n++;
      if (peek(n).raw === 'to') { next(); const e = postfix(); next(); const v = value(); return e.k === 'ident' ? { k: 'set', name: e.name, expr: v, decl: true, line } : assign(e, v, line); }
    }
    const e = expr();
    if (op('be')) { next(); return assign(e, value(), line); }
    if (peek().type === 'OP' && /^(?:[-+*/%^\\]|\*\*)=$/.test(peek().value)) {
      const o = next().value.slice(0, -1);
      return assign(e, { k: 'bin', op: o === '**' ? '^' : o, l: e, r: expr(), line }, line);
    }
    if (op(',') && e.k === 'ident') {
      const names = [e.name];
      while (op(',')) { next(); names.push(name()); }
      eat('OP', 'be', '`be`');
      return { k: 'clsplit', names, expr: value(), line };
    }
    return { k: 'exprStmt', expr: e, line };
  }
  const ends = () => at('NL') || at('EOF') || kw('end');

  function assign(e, v, line) {
    if (e.k === 'ident') return { k: 'set', name: e.name, expr: v, line };
    if (e.k === 'index') return { k: 'clput', target: e.target, idx: e.idx, expr: v, line };
    if (e.k === 'field') return { k: 'clset', target: e.target, field: e.name, expr: v, line };
    return fail('this cannot be given a value');
  }

  function forge(fixed = false) {
    const { line } = next();
    // forge Some v be … otherwise <statement>
    if (at('IDENT') && isUpper(peek().value) && ['IDENT', 'NUM', 'STR'].includes(peek(1).type) || at('IDENT') && isUpper(peek().value) && op('(', 1)) {
      const pat = g.pattern();
      eat('OP', 'be', '`be`');
      const e = expr();
      follows((t) => t.w === 'OTHERWISE');
      eat('KW', 'else', '`otherwise` and what to do when it does not match');
      return { k: 'letelse', pat, expr: e, other: statement(), line };
    }
    const names = [];
    let star = -1;
    do { if (op('*')) { next(); star = names.length; } names.push(name('a name')); } while (op(',') && next());
    let type = null;
    if (op(':')) { next(); type = g.type(); }
    const v = op('be') ? (next(), value()) : type ? fail('a name with a type needs a value: `be …`') : { k: 'lit', raw: 'nothing', line };
    if (names.length > 1 || star >= 0) return { k: 'clsplit', names, star, expr: v, decl: true, fixed, line };
    return { k: 'set', name: names[0], type, expr: v, decl: true, fixed, line };
  }

  /** the right side of `be` and `yield`: an expression, a whole `match`, or several values as a list */
  function value() {
    const { line } = peek();
    if (is('MATCH') && matchAhead()) return { k: 'matchx', ...arrows(), line };
    if (g.firstNext()) return { k: 'matchx', ...g.firstExpr(), line };
    const e = expr();
    if (!op(',')) return e;
    const items = [e];
    while (op(',')) { next(); if (ends()) break; items.push(expr()); }
    return { k: 'list', items, line };
  }

  function ponder() {
    const { line } = next();
    const cond = expr();
    const then_ = block();
    let else_ = null;
    if (follows((t) => t.w === 'ELIF')) else_ = [ponder()];
    else if (follows((t) => t.w === 'OTHERWISE')) { next(); else_ = is('PONDER') ? [ponder()] : block(); }
    return { k: 'if', cond, then_, else_, line };
  }
  /** `otherwise :: … ;;` after a loop runs when no `yeet` left it */
  function afterLoop() {
    let n = 0;
    while (peek(n).type === 'NL') n++;
    if (peek(n).w !== 'OTHERWISE' || !op('::', n + 1)) return null;
    for (; n >= 0; n--) next();
    return block();
  }
  function iterate() {
    const { line } = next();
    if (at('IDENT', 'each') && peek(1).type === 'IDENT') next();
    const names = [name()];
    while (op(',')) { next(); names.push(name()); }
    if (!kw('in') && !is('WITHIN')) fail('expected `through` and what to go through');
    next();
    const iter = expr();
    const body = block();
    const loop = { k: 'foreach', name: names[0], iter, body, none: null, done: afterLoop(), line };
    if (names.length > 1) { loop.name = `_each${line}`; body.unshift({ k: 'clsplit', names, expr: { k: 'ident', name: loop.name, line }, decl: true, line }); }
    return loop;
  }

  function attempt() {
    const { line } = next();
    const body = block();
    const arms = [];
    while (follows((t) => t.w === 'RESCUE')) {
      const l = next().line;
      const arm = { line: l, pats: null, name: null };
      if (at('IDENT') && isUpper(peek().value)) {
        // rescue ValueError alias e ::   rescue TooBig size ::
        const types = [];
        let n = 0;
        while (peek(n).type === 'IDENT' && isUpper(peek(n).value)) { types.push(peek(n).value); n++; if (op(',', n)) n++; else break; }
        if (op('::', n) || peek(n).w === 'AS') {
          for (; n > 0; n--) next();
          arm.types = types;
          if (is('AS')) { next(); arm.name = name(); }
        } else {
          arm.pats = [g.pattern()];
          while (op('|')) { next(); arm.pats.push(g.pattern()); }
        }
      } else if (is('AS')) { next(); arm.name = name(); } else if (!op('::')) arm.name = name();
      arm.body = block();
      arms.push(arm);
    }
    const well = afterLoop();
    const last = follows((t) => t.w === 'FINALLY') ? (next(), block()) : null;
    if (!arms.length && !last) fail('`attempt` needs a `rescue` or an `ensure` after it', { line });
    const tried = arms.length ? { k: 'attempt', body, arms, well, line } : null;
    return last ? { k: 'clfinally', body: tried ? [tried] : body, last, line } : tried;
  }

  // ── match ─────────────────────────────────────────────────────────────
  function matchAhead() {
    for (let n = 1; ; n++) { const t = peek(n); if (t.type === 'NL' || t.type === 'EOF') return false; if (t.type === 'OP' && t.value === '::') return true; }
  }
  /** `Case names -> …`, the same as in v2 */
  function arrows() { return quietly(() => g.matchExpr()); }
  function quietly(f) { const keep = noArrow; noArrow = 0; try { return f(); } finally { noArrow = keep; } }
  /** `omen pattern when guard :: … ;;`, v1's own; null when it is the other kind */
  function cases() {
    let n = 1;
    while (!op('::', n)) n++;
    n++;
    while (peek(n).type === 'NL') n++;
    if (peek(n).w !== 'CASE') return null;
    const { line } = next();
    const subject = value();
    eat('OP', '::');
    skipNL(false);
    const arms = [];
    while (!kw('end')) {
      const l = line_();
      if (!is('CASE')) fail('expected `omen` and a pattern');
      next();
      const pat = form();
      let guard = null;
      if (is('WHEN')) { next(); guard = expr(); }
      arms.push({ line: l, pat, guard, body: block() });
      skipNL(false);
    }
    next();
    return { k: 'clmatch', subject, arms, line };
  }
  /** a pattern after `omen` */
  function form() {
    let q = simpleForm();
    if (op('|')) { q = { f: 'or', any: [q] }; while (op('|')) { next(); q.any.push(simpleForm()); } }
    if (is('AS')) { next(); q = { f: 'name', name: name(), inner: q }; }
    return q;
  }
  function simpleForm() {
    const { line } = peek();
    if (at('IDENT', '_')) { next(); return { f: 'any' }; }
    if (op('[')) {
      next();
      const items = [];
      let star = -1;
      let rest_ = null;
      while (!op(']')) { if (op('*')) { next(); star = items.length; rest_ = name(); } else items.push(form()); if (op(',')) next(); else break; }
      eat('OP', ']');
      return { f: 'list', items, star, rest: rest_ };
    }
    if (op('{') || op('::')) {
      const close = op('{') ? '}' : null;
      next();
      const cells = [];
      let rest_ = null;
      const done = () => (close ? op(close) : kw('end'));
      while (!done()) {
        if (op('**')) { next(); rest_ = name(); } else {
          const key = at('STR') ? next().value : name();
          eat('OP', ':');
          cells.push([key, form()]);
        }
        if (op(',')) next(); else break;
      }
      if (!done()) fail('this pattern is never closed');
      next();
      return { f: 'tome', cells, rest: rest_ };
    }
    if (at('NUM') || at('STR') || op('-') || ['true', 'false', 'nothing'].some((w) => kw(w))) return { f: 'is', e: unary() };
    const n = name('a pattern');
    if (op('(')) {
      next();
      const items = [];
      const named = [];
      while (!op(')')) { if (at('IDENT') && (op('be', 1) || op(':', 1))) { const f = name(); next(); named.push([f, form()]); } else items.push(form()); if (op(',')) next(); else break; }
      eat('OP', ')');
      return { f: 'made', name: n, items, named, line };
    }
    if (op('.')) { let e = { k: 'ident', name: n, line }; while (op('.')) { next(); e = { k: 'field', target: e, name: name(), line }; } return { f: 'is', e }; }
    return isUpper(n) ? { f: 'made', name: n, items: [], named: [], line } : { f: 'name', name: n };
  }

  // ── functions and essences ────────────────────────────────────────────
  /** (a, b: number, c be 3, *rest) */
  function params() {
    eat('OP', '(');
    const out = [];
    skipNL(false);
    while (!op(')')) {
      const q = { line: line_(), mode: null, type: { t: 'dyn' } };
      if (op('**') || op('/')) fail(`${peek().raw} among the parameters ${NOT_HERE}`);
      if (at('NUM') || at('STR') || op('-') || op('[') || op('{') || ['true', 'false', 'nothing'].some((w) => kw(w))) fail(`a function that is written several times, once for each value, ${NOT_HERE} — use match`);
      if (op('*')) { next(); q.rest = true; }
      if ((word('own') || word('view')) && peek(1).type === 'IDENT') q.mode = next().value;
      q.name = name('a parameter name');
      if (op(':')) { next(); q.type = g.type(); }
      if (op('be')) { next(); q.def = expr(); }
      out.push(q);
      skipNL(false);
      if (op(',')) { next(); skipNL(false); } else if (!op(')')) fail(`expected , or ), got ${g.shown(peek())}`);
    }
    eat('OP', ')');
    return out;
  }
  /** a function inside a function is a value with a name */
  function nested() {
    if (!depth) return g.funcDecl();
    const f = g.funcDecl();
    if (f.tparams || f.needs.length || f.fails.length || f.requires.length || f.ensures.length) fail(`${f.name} is inside another function: put it at the top level of the file to use \`of\`, \`needs\`, \`fails\`, \`requires\` or \`ensures\``, f);
    return { k: 'set', name: f.name, decl: true, named: true, expr: { k: 'lambda', params: f.params.map((q) => q.name), specs: f.params, returns: f.returns, caps: null, body: f.body, line: f.line, whole: true }, line: f.line };
  }
  /** the body of a function: `:: … ;;`, or `=> value` */
  function body(line) {
    if (op('=>')) { next(); return [{ k: 'return', expr: value(), line }]; }
    return rest();
  }
  function essence() {
    const { line } = next();
    const e = { k: 'essence', name: name('a name for the essence'), above: [], fields: [], methods: [], line, cl: true };
    if (is('EXTEND')) { next(); do e.above.push(name()); while (op(',') && next()); } else if (op('(')) { next(); while (!op(')')) { e.above.push(name()); if (op(',')) next(); } next(); }
    skipNL(false);
    eat('OP', '::', '`::`');
    skipNL(false);
    while (!kw('end')) {
      if (at('EOF')) fail('expected ;;, got the end of the file');
      if (is('ASYNC')) next();
      if (is('CONJURE')) e.methods.push(g.funcDecl());
      else if (is('FORGE')) { const s = forge(); if (s.k !== 'set') fail('an essence gives each name one value'); e.fields.push(s); } else if (is('PASS')) next();
      else if (op('@')) fail(`@${peek(1).raw} ${NOT_HERE}`);
      else if (at('STR')) next();
      else fail(`expected \`conjure\` or \`forge\` in ${e.name}, got ${g.shown(peek())}`);
      skipNL(false);
    }
    next();
    return e;
  }

  // ── expressions ───────────────────────────────────────────────────────
  function expr() {
    const l = ternary();
    if (op('??')) { const { line } = next(); return { k: 'orelse', l, r: expr(), line }; }
    return l;
  }
  function ternary() {
    const c = pipe();
    if (!op('~')) return c;
    const { line } = next();
    const a = quietly(ternary);
    skipNL(false);
    eat('OP', ':', '`:` and the other value');
    return { k: 'ifx', cond: c, a, b: ternary(), line };
  }
  function pipe() {
    let l = or();
    while (op('|>')) {
      const { line } = next();
      const f = or();
      if (f.k === 'call' || f.k === 'mcall' || f.k === 'clcall') l = { ...f, args: [{ e: l }, ...f.args] };
      else l = callOf(f, [{ e: l }], line);
    }
    return l;
  }
  const callOf = (f, args, line) => (f.k === 'ident' ? { k: 'call', name: f.name, targs: f.targs, args, line } : f.k === 'field' ? { k: 'mcall', recv: f.target, m: f.name, args, line } : { k: 'clcall', f, args, line });
  const bin = (o, l, r, line) => ({ k: 'bin', op: o, l, r, line });
  function or() { let l = and(); while (kw('or')) { const { line } = next(); l = bin('or', l, and(), line); } return l; }
  function and() { let l = not(); while (kw('and')) { const { line } = next(); l = bin('and', l, not(), line); } return l; }
  function not() { if (kw('not') && !kw('in', 1)) { const { line } = next(); return { k: 'un', op: 'not', x: not(), line }; } return equality(); }
  function equality() {
    let l = compare();
    while (op('==') || op('!=')) { const t = next(); l = bin(t.value === '==' ? 'is' : 'is not', l, compare(), t.line); }
    return l;
  }
  function compare() {
    let l = member();
    let out = null;
    while (['<', '>', '<=', '>='].some((o) => op(o))) {
      const t = next();
      const r = member();
      const c = bin(t.value, l, r, t.line);
      out = out ? bin('and', out, c, t.line) : c;
      l = r;
    }
    return out ?? l;
  }
  function member() {
    let l = range();
    for (;;) {
      const { line } = peek();
      if (kw('in')) { next(); l = bin('in', l, range(), line); } else if (kw('not') && kw('in', 1)) { next(); next(); l = { k: 'un', op: 'not', x: bin('in', l, range(), line), line }; } else if (kw('is')) {
        next();
        let neg = false;
        if (kw('not')) { next(); neg = true; }
        if (at('IDENT') && isUpper(peek().value) && !op('(', 1) && !op('.', 1) && !g.essences.has(peek().value)) { l = { k: 'ispat', x: l, pat: g.pattern(), neg, line }; continue; }
        l = bin('same', l, range(), line);
        if (neg) l = { k: 'un', op: 'not', x: l, line };
      } else return l;
    }
  }
  function range() {
    const l = bits();
    if (op('..')) { const { line } = next(); return { k: 'range', from: l, to: bits(), line }; }
    return l;
  }
  // `|` also stands between the patterns of an arm, so there it is no operator
  function bits() { let l = both(); while (op('|') && !noArrow) { const { line } = next(); l = bin('|', l, both(), line); } return l; }
  function both() { let l = shift(); while (op('&')) { const { line } = next(); l = bin('&', l, shift(), line); } return l; }
  function shift() { let l = add(); while (op('<<') || op('>>')) { const t = next(); l = bin(t.value, l, add(), t.line); } return l; }
  function add() { let l = mul(); while (op('+') || op('-')) { const t = next(); l = bin(t.value, l, mul(), t.line); } return l; }
  function mul() { let l = power(); while (op('*') || op('/') || op('%') || op('\\')) { const t = next(); l = bin(t.value, l, power(), t.line); } if (op('@')) fail(`@ ${NOT_HERE}`); return l; }
  function power() { const l = unary(); if (op('^') || op('**')) { const { line } = next(); return bin('^', l, power(), line); } return l; }
  function unary() {
    const { line } = peek();
    if (op('-')) { next(); return { k: 'un', op: '-', x: unary(), line }; }
    if (op('+')) { next(); return unary(); }
    if (kw('not')) { next(); return { k: 'un', op: 'not', x: unary(), line }; }
    // everything here waits by itself, so `await x` is x
    if (is('AWAIT') && !op('(', 1) && !op('be', 1)) { next(); return unary(); }
    if ((word('move') || word('view')) && peek(1).type === 'IDENT') { const t = next(); return { k: t.value, x: t.value === 'move' ? { k: 'ident', name: name(), line } : unary(), pos: line, line }; }
    return postfix();
  }

  function callArgs() {
    eat('OP', '(');
    const args = [];
    const keep = noArrow;
    noArrow = 0;
    skipNL(false);
    while (!op(')')) {
      if (op('..')) { next(); args.push({ spread: true, e: expr() }); } else if (op('**')) fail(`** among the values ${NOT_HERE}`);
      else if (op('*')) { next(); args.push({ star: true, e: expr() }); } else if ((at('IDENT') || SOFT.has(peek().w)) && (op(':', 1) || op('be', 1))) { const n = name(); next(); skipNL(false); args.push({ name: n, e: expr() }); } else {
        const e = expr();
        args.push({ e: kw('for') ? comprehension(e, e.line) : e });
      }
      skipNL(false);
      if (op(',')) { next(); skipNL(false); } else if (!op(')')) fail(`expected , or ), got ${g.shown(peek())}`);
    }
    eat('OP', ')');
    noArrow = keep;
    return args;
  }
  /** f(_, 2): a function that waits for what is missing */
  function call(f, line) {
    const args = callArgs();
    const holes = args.filter((a) => a.e.k === 'ident' && a.e.name === '_');
    if (!holes.length) return callOf(f, args, line);
    if (f.k === 'ident' && (f.name === 'partial' || f.name === 'partial_right')) { holes.forEach((a) => { a.e = { k: 'raw', t: { t: 'dyn' }, code: '10', line }; }); return callOf(f, args, line); }
    const ps = holes.map((a, i) => { a.e = { k: 'ident', name: `_p${i}`, line }; return a.e.name; });
    return { k: 'lambda', params: ps, caps: null, body: [{ k: 'return', expr: callOf(f, args, line), line }], line };
  }

  function postfix() {
    let a = atom();
    if (a.k === 'ident' && word('of') && (peek(1).type === 'IDENT' || op('(', 1))) { next(); a.targs = g.typeList(g.arity(a.name)); }
    for (;;) {
      const { line } = peek();
      if (op('(')) a = call(a, line);
      else if (op('[')) {
        next();
        skipNL(false);
        const keep = noArrow;
        noArrow = 0;
        const from = op(':') || (op('::') && !tomeAhead()) ? null : expr();
        if (op(':') || op('::')) {
          const both = next().value === '::';
          const to = both || op(':') || op(']') ? null : expr();
          let step = null;
          if (both || op(':')) { if (!both) next(); step = op(']') ? null : expr(); }
          eat('OP', ']');
          a = { k: 'clslice', x: a, from, to, step, line };
        } else if (from?.k === 'range') { eat('OP', ']'); a = { k: 'slice', x: a, from: from.from, to: from.to, line }; } else { skipNL(false); eat('OP', ']'); a = { k: 'index', target: a, idx: from, line }; }
        noArrow = keep;
      } else if (op('.')) {
        next();
        const t = peek();
        const n = t.type === 'KW' && t.raw !== ';;' ? next().raw : name('a name after the dot');
        a = { k: 'field', target: a, name: n, line };
      } else if (op('?')) { next(); a = { k: 'try', x: a, line }; } else if (op('->') && a.k === 'ident' && !noArrow || op('=>') && a.k === 'ident') { next(); a = lambda([a.name], line); } else return a;
    }
  }
  function lambda(ps, line) {
    const body = op('::') && !tomeAhead() ? lastValue(block()) : [{ k: 'return', expr: expr(), line }];
    return { k: 'lambda', params: ps, caps: null, body, line };
  }
  /** v1's `x -> :: … ;;` gives the value of its last line */
  function lastValue(body) {
    const s = body[body.length - 1];
    if (s?.k === 'exprStmt') body[body.length - 1] = { k: 'return', expr: s.expr, line: s.line };
    return body;
  }

  function comprehension(out, line) {
    const loops = [];
    while (kw('for')) {
      next();
      if (at('IDENT', 'each') && peek(1).type === 'IDENT') next();
      const n = name();
      if (op(',')) fail(`two names in a list like this ${NOT_HERE}`);
      eat('KW', 'in', '`through`');
      const iter = bits();
      let where = null;
      while (kw('if')) { const l = next().line; const c = or(); where = where ? bin('and', where, c, l) : c; }
      loops.push({ n, iter, where });
    }
    if (loops.length > 1) fail(`two loops in a list like this ${NOT_HERE}`);
    return { k: 'comp', name: loops[0].n, iter: loops[0].iter, where: loops[0].where, out, line };
  }

  function tome(done, line) {
    const pairs = [];
    const keep = noArrow;
    noArrow = 0;
    skipNL(false);
    while (!done()) {
      let key;
      if (op('**')) fail(`** in a tome ${NOT_HERE} — use merge(…)`);
      if ((peek().type === 'IDENT' || peek().type === 'KW') && op(':', 1) && !kw('end')) { const t = next(); key = { k: 'str', raw: quote(t.raw), line: t.line, bare: t.type === 'IDENT' }; } else key = expr();
      eat('OP', ':');
      skipNL(false);
      pairs.push({ key, val: expr() });
      skipNL(false);
      if (op(',')) { next(); skipNL(false); } else if (!done()) fail(`expected , or the end of the tome, got ${g.shown(peek())}`);
    }
    next();
    noArrow = keep;
    return { k: 'tome', pairs, line };
  }

  function atom() {
    const t = peek();
    const { line } = t;
    if (t.type === 'NUM') { next(); return { k: 'num', raw: t.raw, v: t.value, isFloat: t.isFloat, line }; }
    if (t.type === 'STR') { let v = next().value; while (at('STR')) v += next().value; return { k: 'str', raw: quote(v), line }; }
    if (t.type === 'FSTR') {
      next();
      return { k: 'fstr', line, parts: cutText(t.value).map((q) => {
        if (q.text !== undefined) return { k: 'str', raw: quote(q.text), line };
        const e = g.inside(tokenizeClassic(q.code, line).map((x) => ({ ...x, line, file: t.file })), () => { const x = expr(); if (!at('EOF')) fail('put one expression inside each { } of f"…" text', t); return x; });
        return { k: 'clshow', e, spec: q.spec ?? null, conv: q.conv ?? null, label: q.label ?? null, line };
      }) };
    }
    if (['true', 'false', 'nothing'].some((w) => kw(w))) { next(); return { k: 'lit', raw: t.raw === 'nothing' ? 'nothing' : t.value, line }; }
    if (is('MATCH') && matchAhead()) fail('a match gives a value only right after `set … to` or `return` — put it there first');
    if (g.firstNext()) fail('`wait for first` gives a value only right after `set … to` or `return` — put it there first');
    if (is('NEW') && at('IDENT', undefined, 1)) { next(); const n = name(); return { k: 'clnew', name: n, args: op('(') ? callArgs() : [], line }; }
    if (is('LAMBDA') && (at('IDENT', undefined, 1) || op(':', 1) || op('::', 1))) {
      next();
      const ps = [];
      while (!op(':') && !op('::')) { ps.push(name()); if (op(',')) next(); }
      if (op('::')) return { k: 'lambda', params: ps, caps: null, body: lastValue(block()), line };
      next();
      return { k: 'lambda', params: ps, caps: null, body: [{ k: 'return', expr: expr(), line }], line };
    }
    if (is('EMIT') && !op('(', 1) && !op('be', 1)) fail(`\`${t.raw}\` ${NOT_HERE} — send the values into a channel`);
    if (op('::')) { next(); return tome(() => kw('end'), line); }
    if (op('{')) { next(); return tome(() => op('}'), line); }
    if (op('{|')) fail(`{| … |} ${NOT_HERE} — use Set()`);
    if (op('...')) { next(); return { k: 'str', raw: '"..."', line }; }
    if (op('(')) return parenthesised(line);
    if (op('[')) {
      next();
      const keep = noArrow;
      noArrow = 0;
      skipNL(false);
      const items = [];
      while (!op(']')) {
        if (op('*')) { next(); items.push({ k: 'clstar', e: expr(), line }); } else items.push(expr());
        skipNL(false);
        if (items.length === 1 && kw('for')) { const c = comprehension(items[0], line); skipNL(false); eat('OP', ']'); noArrow = keep; return c; }
        if (op(',')) { next(); skipNL(false); } else if (!op(']')) fail(`expected , or ], got ${g.shown(peek())}`);
      }
      next();
      noArrow = keep;
      return { k: 'list', items, line };
    }
    if (t.type === 'IDENT') {
      const shared = g.atoms();
      if (shared) return shared;
    }
    if (t.type === 'IDENT' || SOFT.has(t.w)) { next(); return { k: 'ident', name: t.raw, line, pos: line }; }
    return fail(`unexpected ${g.shown(t)}`);
  }

  function parenthesised(line) {
    // (a, b) -> …
    let n = 1;
    while (peek(n).type === 'IDENT') { n++; if (op(',', n)) n++; else break; }
    if (op(')', n) && (op('->', n + 1) || op('=>', n + 1)) && !(noArrow && n === 2 && op('->', n + 1))) {
      next();
      const ps = [];
      while (!op(')')) { ps.push(name()); if (op(',')) next(); }
      next();
      next();
      return lambda(ps, line);
    }
    next();
    const keep = noArrow;
    noArrow = 0;
    skipNL(false);
    const items = [];
    let several = false;
    while (!op(')')) {
      items.push(expr());
      skipNL(false);
      if (items.length === 1 && kw('for')) items[0] = comprehension(items[0], line);
      if (op(',')) { several = true; next(); skipNL(false); } else if (!op(')')) fail(`expected ), got ${g.shown(peek())}`);
    }
    next();
    noArrow = keep;
    return items.length === 1 && !several ? items[0] : { k: 'list', items, line };
  }

  return {
    statement, expr, value, params, body, block, callArgs, name, tomeAhead, postfix,
    /** an expression before `->` */
    guard: () => { noArrow++; try { return expr(); } finally { noArrow--; } },
    /** what follows `->` in an arm: several lines, or one statement */
    arm: () => {
      if (op('::') && !tomeAhead()) return block();
      if (at('NL')) { return rest(); }
      const keep = noArrow;
      noArrow = 0;
      depth++;
      try { if (is('MATCH') && matchAhead() || g.firstNext()) fail('a match inside a match arm needs its own lines'); return [statement()].flat().filter(Boolean); } finally { noArrow = keep; depth--; }
    },
    within: (f) => { depth++; try { return f(); } finally { depth--; } },
  };
}
