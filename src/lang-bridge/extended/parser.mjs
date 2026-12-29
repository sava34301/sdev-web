// Parser for extended sdev v2. Produces one tree for the whole (prelinked)
// program; `lower.mjs` checks it and prints canonical v2.
//
// The new words are contextual: a program that defines its own `fail`, `test`,
// `assert` … keeps using them as ordinary names.
//
// Classic programs are read here too: `classic.mjs` has the parts that are v1's own (its
// statements, expressions and parameters), and the declarations below take both spellings.

import { SdevError } from '../v2-lexer.mjs';
import { tokenizeExtended } from './lexer.mjs';
import { classicGrammar, tokenizeClassic } from './classic.mjs';

const DERIVES = new Set(['show', 'eq', 'order', 'json', 'hash', 'default', 'cli']);
const CLAUSES = new Set(['returns', 'needs', 'fails']);
const isUpper = (w) => /^\p{Lu}/u.test(w);

/** `classic`: true, or for each line whether it is classic (a program with v2 libraries in front) */
export function parseExtended(source, firstLine = 1, known = null, lines = null, found = null, classic = null) {
  let toks;
  try {
    toks = tokens(source, firstLine, classic);
  } catch (e) {
    if (lines && e instanceof SdevError) throw new SdevError(e.message.replace(/^\[sdev v2\] line [^:]*: /, ''), lines[e.line - 1]);
    throw e;
  }
  if (lines) for (const t of toks) { t.file = lines.library?.[t.line - 1] ?? ''; t.line = lines[t.line - 1] ?? t.line; }
  // Names the program defines itself are never read as the new words. That goes for the
  // program and for each file of the standard library apart: a variable called `start`
  // changes nothing in a library that starts tasks.
  let p = 0;
  const names_ = new Map();
  const all = new Set();
  const inFile = (t) => { const f = t?.file ?? ''; if (!names_.has(f)) names_.set(f, new Set()); return names_.get(f); };
  const own = { has: (n) => (known ? known.has(n) : all.has(n) || inFile(toks[Math.min(p, toks.length - 1)]).has(n)) };
  if (!known) {
    toks.forEach((t, i) => {
      const n = toks[i + 1];
      const after = toks[i + 2];
      if (t.type !== 'KW' || !n || n.type !== 'IDENT') return;
      const own = inFile(t);
      if (t.value === 'to' && (i === 0 || toks[i - 1].type === 'NL')) (t.file ? all : own).add(n.value);
      if (t.value === 'set' && ((after?.type === 'KW' && after.value === 'to') || (after?.type === 'OP' && after.value === ':'))) own.add(n.value);
      // `to f with all` / `for each test in …`: parameters are its own names as well
      if ((t.value === 'each' || t.value === 'for') && after?.value === 'in') own.add(n.value);
      if (t.value === 'with') for (let j = i + 1; toks[j].type === 'IDENT' && !(CLAUSES.has(toks[j].value) && toks[j + 1]?.type === 'IDENT') && !((toks[j].value === 'own' || toks[j].value === 'view') && toks[j + 1]?.type === 'IDENT'); j++) if (toks[j].value === 'where' && toks[j + 1]?.type === 'IDENT' && isUpper(toks[j + 1].value)) break; else if (!isUpper(toks[j].value)) own.add(toks[j].value);
    });
  }
  if (!known && classic) toks.forEach((t, i) => {
    if (!t.cl) return;
    const own = inFile(t);
    const add = (x) => { if (x?.type === 'IDENT') own.add(x.raw); };
    if (t.w === 'FORGE' || t.w === 'CONJURE') { for (let j = i + 1; toks[j]?.type === 'IDENT'; j += 2) { add(toks[j]); if (toks[j + 1]?.value !== ',') break; } }
    if (t.w === 'FIXED' && toks[i + 2]?.value === 'be') add(toks[i + 1]);
    if (t.w === 'ITERATE' && toks[i + 1]?.value !== 'each' && toks[i + 2]?.value === 'in') add(toks[i + 1]);
    if (t.w === 'CONJURE') for (let j = i + 2, open = 0; toks[j] && toks[j].type !== 'NL'; j++) { if (toks[j].value === '(') open++; if (toks[j].value === ')' && !--open) break; if (open === 1 && ['(', ','].includes(toks[j].value)) add(['own', 'view'].includes(toks[j + 1]?.raw) && toks[j + 2]?.type === 'IDENT' ? toks[j + 2] : toks[j + 1]); }
  });
  // how many types each generic name takes: `Pair of number and text` stops after two
  const arity = new Map();
  toks.forEach((t, i) => {
    if (!((t.type === 'KW' && t.value === 'to') || (t.type === 'IDENT' && (t.value === 'record' || t.value === 'choice')))) return;
    if (toks[i + 1]?.type !== 'IDENT' || toks[i + 2]?.value !== 'of' || toks[i + 3]?.type !== 'IDENT') return;
    let n = 1;
    for (let j = i + 4; toks[j]?.value === 'and' && toks[j + 1]?.type === 'IDENT'; j += 2) n++;
    arity.set(toks[i + 1].value, n);
  });
  let groups = 0; // how many `together` blocks we are inside
  const peek = (n = 0) => toks[Math.min(p + n, toks.length - 1)];
  const at = (type, value, n = 0) => { const t = peek(n); return t.type === type && (value === undefined || t.value === value); };
  const op = (v, n = 0) => at('OP', v, n);
  // classic code keeps `to` as a name, since only a few of the shared rules need the word
  const kw = (v, n = 0) => at('KW', v, n) || (v === 'to' && peek(n).cl === true && at('IDENT', 'to', n));
  const word = (v, n = 0) => at('IDENT', v, n) && !own.has(v);
  const shown = (t) => (t.type === 'NL' ? 'the end of the line' : t.type === 'EOF' ? 'the end of the file' : `"${t.raw}"`);
  const fail = (msg, t = peek()) => { throw new SdevError(msg, t.line); };
  const eat = (type, value, what) => {
    if (type === 'KW' && value === 'to' && kw('to')) return toks[p++];
    if (!at(type, value)) fail(`expected ${what ?? value ?? type}, got ${shown(peek())}`);
    return toks[p++];
  };
  // in the shared rules `::` after a classic heading is like the end of the line
  const skipNL = (heading = true) => { while (at('NL') || (heading && peek().cl && op('::'))) p++; };
  const endLine = () => {
    if (peek().cl && (op('::') || op(','))) { p++; return; }
    if (peek().cl && kw('end')) return;
    if (!at('NL') && !at('EOF')) fail(`expected the end of the line, got ${shown(peek())}`);
  };
  const name = (what = 'a name') => (peek().cl ? cl.name(what) : eat('IDENT', undefined, what).value);

  const essences = new Set(toks.filter((t, i) => toks[i - 1]?.w === 'ESSENCE_KW').map((t) => t.value));
  const cl = classic ? classicGrammar({
    essences,
    peek, at, op, kw, word, fail, eat, skipNL, shown, spanned, type, typeList, pattern, matchExpr, firstNext, firstExpr, funcDecl, words, atoms,
    next: () => toks[p++], arity: (n) => arity.get(n) ?? 1,
    /** reads something else for a moment: the inside of f"…{ }" */
    inside: (other, f) => { const keep = [toks, p]; toks = other; p = 0; try { return f(); } finally { [toks, p] = keep; } },
  }) : null;

  const program = [];
  skipNL();
  while (!at('EOF')) {
    const { cl: old } = peek();
    for (const n of [topLevel()].flat()) if (n) { if (old) n.cl = true; program.push(n); }
    skipNL();
  }
  return program;

  // ── declarations ─────────────────────────────────────────────────────

  function topLevel() {
    const t = peek();
    if (t.type === 'IDENT' && !own.has(t.value)) {
      const next = peek(1);
      if (next.type === 'IDENT') {
        if (t.value === 'once' && next.value === 'record') { p++; return recordDecl(true); }
        if (t.value === 'record') return recordDecl(false);
        if (t.value === 'choice') return choiceDecl();
        if (t.value === 'type') return typeDecl();
        if (t.value === 'service') return serviceDecl();
        if (t.value === 'layer') return layerDecl();
        if (t.value === 'bundle') return bundleDecl();
        if (t.value === 'model') return modelDecl();
        if (t.value === 'kind' && !t.cl) return kindDecl();
        if (t.value === 'trait') return traitDecl();
        if (t.value === 'implement') return implementDecl();
      }
      if (t.value === 'test' && next.type === 'STR') return testDecl();
    }
    return statement();
  }

  function type() {
    if (op('(')) { p++; const t = type(); eat('OP', ')'); return t; }
    const t = eat('IDENT', undefined, 'a type');
    // a gap: the type is still missing. `found` has those that were worked out (see index.mjs)
    if (t.value === 'todo') {
      const id = `${t.line}:${p - 1}`;
      const note = at('STR') ? toks[p++].raw : null;
      const known_ = found?.get(id);
      return known_ ? t.cl ? classicType(known_) : structuredClone(known_) : { t: t.cl ? 'dyn' : 'any', gap: id, note, line: t.line };
    }
    // in classic code a list is one of v1's, whatever is in it
    if (t.cl && ['list', 'tome', 'anything'].includes(t.value)) {
      if (t.value !== 'list' || !at('IDENT', 'of')) return { t: 'dyn', ...(t.value !== 'anything' && { is: t.value }) };
      p++;
      return { t: 'dyn', of: type() };
    }
    if (t.value === 'list') {
      if (at('IDENT', 'of')) { p++; return { t: 'list', of: type() }; }
      return { t: 'list', of: { t: 'any' } };
    }
    if (t.value === 'maybe') return { t: 'maybe', of: type() };
    // channel of number, task of text, shared of number
    if (t.value === 'channel' || t.value === 'task' || t.value === 'shared') {
      if (!at('IDENT', 'of')) fail(`say what it holds: ${t.value} of number`, t);
      p++;
      return { t: t.value, of: type() };
    }
    if (t.value === 'number' || t.value === 'integer') return { t: 'number' };
    if (t.value === 'decimal' || t.value === 'float') return { t: 'float' };
    if (t.value === 'text' || t.value === 'truth' || t.value === 'tome') return { t: t.value };
    if (t.value === 'anything') return { t: 'any' };
    // any Speak — some value that can Speak, whichever type it is
    if (t.value === 'any' && at('IDENT') && isUpper(peek().value)) return { t: 'dynref', name: name(), line: t.line };
    // function from number and text to truth
    if (t.value === 'function') {
      let args = kw('to') ? [] : null;
      if (at('IDENT', 'from')) { p++; args = typeList(); }
      let ret = { t: 'any' };
      if (kw('to')) { p++; ret = type(); }
      return { t: 'fn', args, ret, line: t.line };
    }
    if (isUpper(t.value)) {
      const n = { t: 'name', name: t.value, line: t.line };
      if (op('.') && at('IDENT', undefined, 1) && isUpper(peek(1).value)) { p++; return { t: 'assocref', owner: n, name: name(), line: t.line }; }
      if (at('IDENT', 'of')) { p++; n.args = typeList(arity.get(t.value)); }
      return n;
    }
    return fail(`"${t.value}" is not a type — use number, decimal, text, truth, tome, list of …, maybe … or a record name`, t);
  }
  /** a type that has to be there: what it is decides what the rest means */
  function written() {
    if (at('IDENT', 'todo')) fail('this type has to be written down: `todo` cannot stand for it');
    return type();
  }
  /** types joined by `and`, at most `most` of them */
  function typeList(most = Infinity) {
    const out = [type()];
    while (out.length < most && kw('and')) { p++; out.push(type()); }
    return out;
  }
  /** `of A and B` after the name of something generic */
  function typeParams() {
    if (!at('IDENT', 'of')) return null;
    p++;
    const out = [];
    do {
      const t = eat('IDENT', undefined, 'a name for the type');
      if (!isUpper(t.value)) fail(`type parameters start with a capital letter: ${t.value}`, t);
      if (out.includes(t.value)) fail(`${t.value} is declared twice`, t);
      out.push(t.value);
    } while (kw('and') && ++p);
    return out;
  }
  function whereAhead() { return word('where') && at('IDENT', undefined, 1) && isUpper(peek(1).value); }
  /** `where T can order and show, U can Speak` */
  function whereClause() {
    p++;
    const out = [];
    do {
      const target = written();
      eat('IDENT', 'can', '`can` and what the type must be able to do');
      out.push({ target, can: abilities(), line: peek().line });
    } while (op(',') && ++p);
    return out;
  }
  /** show, eq, order … (`eq` is one of v1's words) */
  function ability(what) { const t = peek(); return t.cl && /^\p{L}/u.test(t.raw) && t.type !== 'KW' ? { ...toks[p++], value: t.raw } : eat('IDENT', undefined, what); }
  function abilities() {
    const out = [];
    do { const t = ability('something it can do'); out.push({ name: t.value, line: t.line }); } while (kw('and') && ++p);
    return out;
  }

  function deriving() {
    const out = [];
    if (!at('IDENT', 'deriving')) return out;
    p++;
    do {
      const t = ability('something to derive');
      if (!DERIVES.has(t.value)) fail(`cannot derive "${t.value}" — choose from ${[...DERIVES].join(', ')}`, t);
      out.push(t.value);
    } while (op(',') && ++p);
    return out;
  }

  function recordDecl(once) {
    const line = eat('IDENT', 'record').line;
    const nm = name('a record name');
    if (!isUpper(nm)) fail(`record names start with a capital letter: ${nm}`);
    const tparams = typeParams();
    let where = whereAhead() ? whereClause() : [];
    const derive = deriving();
    if (whereAhead()) where = whereClause();
    endLine();
    const fields = [];
    skipNL();
    while (!kw('end')) {
      const f = { line: peek().line, name: name('a field name') };
      if (f.name === 'tag') fail('"tag" is reserved inside records — pick another field name');
      if (peek().cl && op(':')) { p++; f.type = type(); } else if (peek().cl && !kw('is')) f.type = { t: 'dyn' };
      else { eat('KW', 'is', '`is` and a type'); f.type = type(); }
      while (!at('NL') && !at('EOF') && !(peek().cl && (op(',') || kw('end')))) {
        if (kw('or') || op('be')) { p++; f.def = expr(); }
        else if (at('IDENT', 'named')) { p++; const s = eat('STR', undefined, 'the outside name'); f.outside = s.value; }
        else if (at('IDENT', 'optional')) { p++; f.optional = true; }
        else fail(`expected \`or <default>\`, \`named "…"\` or \`optional\`, got ${shown(peek())}`);
      }
      fields.push(f);
      if (peek().cl && op(',')) p++;
      skipNL();
    }
    eat('KW', 'end');
    return { k: 'record', name: nm, tparams, where, derive, fields, once, line };
  }

  function choiceDecl() {
    const line = eat('IDENT', 'choice').line;
    const nm = name('a choice name');
    const tparams = typeParams();
    let where = whereAhead() ? whereClause() : [];
    const derive = deriving();
    if (whereAhead()) where = whereClause();
    endLine();
    const cases = [];
    skipNL();
    while (!kw('end')) {
      const c = { line: peek().line, name: name('a case name'), fields: [] };
      if (!isUpper(c.name)) fail(`case names start with a capital letter: ${c.name}`);
      if (peek().cl && op('(')) c.fields = cl.params().map((q) => ({ name: q.name, type: q.type, line: q.line }));
      else if (kw('with')) {
        p++;
        do {
          const fl = peek().line;
          const fname = name('a field name');
          let ftype = { t: peek().cl ? 'dyn' : 'any' };
          if (op(':')) { p++; ftype = type(); }
          c.fields.push({ name: fname, type: ftype, line: fl });
        } while (op(',') && ++p);
      }
      cases.push(c);
      endLine();
      skipNL();
    }
    eat('KW', 'end');
    if (!cases.length) throw new SdevError(`choice ${nm} has no cases`, line);
    return { k: 'choice', name: nm, tparams, where, derive, cases, line };
  }

  function typeDecl() {
    const line = eat('IDENT', 'type').line;
    const nm = name('a type name');
    eat('KW', 'is');
    const base = written();
    let where = null;
    if (word('where')) { p++; where = expr(); }
    return { k: 'type', name: nm, base, where, line };
  }

  function params(stop = () => false) {
    const out = [];
    while (at('IDENT') && !(CLAUSES.has(peek().value) && !own.has(peek().value)) && !whereAhead() && !stop()) {
      let mode = null;
      if ((word('own') || word('view')) && at('IDENT', undefined, 1) && !CLAUSES.has(peek(1).value)) mode = toks[p++].value;
      const pr = { line: peek().line, name: name('a parameter name'), mode, type: { t: peek().cl ? 'dyn' : 'any' } };
      if (op(':')) { p++; pr.type = type(); }
      out.push(pr);
      if (op(',')) p++;
    }
    return out;
  }

  function dotted(what) {
    let n = name(what);
    while (op('.') && at('IDENT', undefined, 1)) { p++; n += '.' + name(what); }
    return n;
  }
  function names(what) {
    const out = [dotted(what)];
    while (op(',')) { p++; out.push(dotted(what)); }
    return out;
  }

  /** `NAME [with params] [returns T] [needs A, B] [fails E]` */
  function signature() {
    const sig = { line: peek().line, name: name('a function name'), params: [], returns: null, needs: [], fails: [], where: [] };
    sig.tparams = typeParams();
    if (peek().cl) { sig.cl = true; if (op('(')) sig.params = cl.params(); }
    if (kw('with')) { p++; sig.params = params(); }
    for (;;) {
      if (sig.cl && op('->')) { p++; sig.returns = type(); } else if (word('returns')) {
        p++;
        if (word('view') && at('IDENT', undefined, 1)) { p++; sig.returnsView = true; }
        sig.returns = type();
      } else if (word('needs')) { p++; sig.needs = names('a service'); }
      else if (word('fails')) { p++; if (kw('with')) p++; sig.fails = names('a failure'); }
      else if (whereAhead()) sig.where = whereClause();
      else return sig;
    }
  }

  function funcDecl() {
    const line = eat('KW', 'to').line;
    const sig = signature();
    const requires = [];
    const ensures = [];
    if (sig.cl) { if (op('=>')) return { k: 'func', ...sig, line, requires, ensures, body: cl.body(line) }; skipNL(false); eat('OP', '::', '`::`'); }
    skipNL(!sig.cl);
    for (;;) {
      if (word('requires') && !op('(', 1)) { const l = peek().line; p++; requires.push({ line: l, ...spanned() }); }
      else if (word('ensures') && !op('(', 1)) { const l = peek().line; p++; ensures.push({ line: l, ...spanned() }); }
      else break;
      skipNL(!sig.cl);
    }
    if (sig.cl) return { k: 'func', ...sig, line, requires, ensures, body: cl.body(line) };
    const body = block(['end']);
    eat('KW', 'end');
    return { k: 'func', ...sig, line, requires, ensures, body };
  }

  /** an expression together with the words it was written with */
  function spanned() {
    const a = p;
    const e = expr();
    return { expr: e, text: textOf(a, p) };
  }
  function textOf(a, b) {
    let s = '';
    for (let i = a; i < b; i++) {
      const t = toks[i];
      if (t.type === 'NL') continue;
      s += (i > a && t.spaced ? ' ' : '') + (t.type === 'FSTR' ? 'f' : '') + t.raw;
    }
    return s;
  }

  function kindDecl() {
    const line = eat('IDENT', 'kind').line;
    const nm = name('a kind name');
    let parent = null;
    if (at('IDENT', 'extends')) { p++; parent = name('a kind name'); }
    skipNL();
    const methods = [];
    while (!kw('end')) { if (!kw('to')) fail(`expected a method in kind ${nm}, got ${shown(peek())}`); methods.push(funcDecl()); skipNL(); }
    eat('KW', 'end');
    return { k: 'kind', name: nm, parent, methods, line };
  }

  /** trait Speak [can show and Named] — what a type has to offer, with optional ready-made methods */
  function traitDecl() {
    const line = eat('IDENT', 'trait').line;
    const nm = name('a trait name');
    if (!isUpper(nm)) fail(`trait names start with a capital letter: ${nm}`);
    const t = { k: 'trait', name: nm, supers: [], assocs: [], methods: [], line };
    if (word('can')) { p++; t.supers = abilities(); }
    endLine();
    skipNL();
    while (!kw('end')) {
      if (word('type')) {
        p++;
        const a = { line: peek().line, name: name('a type name'), can: [] };
        if (word('can')) { p++; a.can = abilities(); }
        t.assocs.push(a);
        endLine();
      } else if (word('default') && kw('to', 1)) { p++; t.methods.push(funcDecl()); }
      else if (kw('to')) { p++; t.methods.push({ ...signature(), body: null, requires: [], ensures: [] }); endLine(); }
      else fail(`expected \`to\`, \`default to\` or \`type\` in trait ${nm}, got ${shown(peek())}`);
      skipNL();
    }
    eat('KW', 'end');
    return t;
  }

  /** implement Speak for Dog */
  function implementDecl() {
    const line = eat('IDENT', 'implement').line;
    const trait = name('a trait name');
    eat('KW', 'for', '`for` and a type');
    const n = { k: 'implement', trait, target: written(), where: [], assocs: new Map(), methods: [], line };
    if (whereAhead()) n.where = whereClause();
    endLine();
    skipNL();
    while (!kw('end')) {
      if (word('type')) { p++; const a = name('a type name'); eat('KW', 'is'); n.assocs.set(a, type()); endLine(); }
      else if (kw('to')) n.methods.push(funcDecl());
      else fail(`expected \`to\` or \`type\` in ${trait}, got ${shown(peek())}`);
      skipNL();
    }
    eat('KW', 'end');
    return n;
  }

  function serviceDecl() {
    const line = eat('IDENT', 'service').line;
    const nm = name('a service name');
    let def = null;
    if (word('default')) { p++; def = dotted('a layer'); }
    skipNL();
    const ops = [];
    while (!kw('end')) { eat('KW', 'to', 'an operation (`to name …`)'); ops.push(signature()); endLine(); skipNL(); }
    eat('KW', 'end');
    return { k: 'service', name: nm, def, ops, line };
  }

  function layerDecl() {
    const line = eat('IDENT', 'layer').line;
    const nm = dotted('a layer name');
    eat('KW', 'for', '`for` and the service it provides');
    const service = name('a service name');
    let ps = [];
    if (peek().cl && op('(')) ps = cl.params();
    if (kw('with')) { p++; ps = params(); }
    let needs = [];
    if (word('needs')) { p++; needs = names('a service'); }
    skipNL();
    const state = [];
    const ops = [];
    while (!kw('end')) {
      if (kw('set')) { const s = statement(); if (s.k !== 'set') fail('a layer keeps state with `set name to value`'); state.push(s); }
      else if (kw('to')) ops.push(funcDecl());
      else fail(`expected \`set\` or \`to\` in layer ${nm}, got ${shown(peek())}`);
      skipNL();
    }
    eat('KW', 'end');
    return { k: 'layer', name: nm, service, params: ps, needs, state, ops, line };
  }

  function bundleDecl() {
    const line = eat('IDENT', 'bundle').line;
    const nm = name('a bundle name');
    eat('KW', 'is');
    return { k: 'bundle', name: nm, items: layerList(), line };
  }
  function layerList() {
    const out = [];
    do {
      skipNL();
      const l = { line: peek().line, name: dotted('a layer'), args: [] };
      if (op('(')) l.args = callArgs();
      out.push(l);
    } while (op(',') && ++p);
    return out;
  }

  function testDecl() {
    const line = eat('IDENT', 'test').line;
    const title = eat('STR').value;
    const t = { k: 'test', title, line, tags: [], skip: null, tape: null, trials: null, seed: null };
    for (;;) {
      if (word('tagged')) { p++; do t.tags.push(at('STR') ? eat('STR').value : name('a tag')); while (op(',') && ++p); }
      else if (kw('in') && at('IDENT', 'any', 1) && at('IDENT', 'order', 2)) { p += 3; t.orders = true; }
      else if (word('skip')) { p++; t.skip = eat('STR', undefined, 'a reason').value; }
      else if (word('given')) { p++; t.tape = name('a name for the random input'); }
      else if (word('trials')) { p++; t.trials = eat('NUM').value; }
      else if (word('seed')) { p++; t.seed = eat('NUM').value; }
      else break;
    }
    if (t.orders && t.tape) fail('a test in any order cannot have random input as well', { line });
    endLine();
    t.body = block(['end']);
    eat('KW', 'end');
    return t;
  }

  function modelDecl() {
    const line = eat('IDENT', 'model').line;
    const nm = name('a model name');
    eat('KW', 'with');
    const state = name('a name for the state');
    skipNL();
    const m = { k: 'model', name: nm, state, start: null, actions: [], rules: [], ends: null, wishes: [], line };
    while (!kw('end')) {
      const l = peek().line;
      if (word('start')) { p++; m.start = expr(); }
      else if (word('action') || (word('maybe') && at('IDENT', 'action', 1))) {
        // `maybe action` can happen, but nobody may count on it
        const maybe = word('maybe');
        p += maybe ? 2 : 1;
        const a = { line: l, name: name('an action name'), guard: null, maybe };
        if (kw('if')) { p++; a.guard = expr(); }
        a.body = block(['end']);
        eat('KW', 'end');
        m.actions.push(a);
      } else if (word('always') || word('never')) {
        const never = toks[p++].value === 'never';
        const title = eat('STR', undefined, 'what the rule says, in quotes').value;
        m.rules.push({ line: l, title, never, expr: expr() });
      } else if (word('ends')) {
        p++;
        eat('IDENT', 'when');
        if (m.ends) fail(`model ${nm} already says when it may end`, { line: l });
        m.ends = { line: l, expr: expr() };
      } else if (word('eventually')) {
        p++;
        const w = { line: l, title: eat('STR', undefined, 'what has to happen, in quotes').value, expr: expr(), whenever: null };
        if (word('whenever')) { p++; w.whenever = expr(); }
        m.wishes.push(w);
      } else fail(`expected start, action, always, never, ends or eventually in model ${nm}, got ${shown(peek())}`);
      skipNL();
    }
    eat('KW', 'end');
    if (!m.start) throw new SdevError(`model ${nm} has no start state — add \`start <state>\``, line);
    return m;
  }

  // ── statements ───────────────────────────────────────────────────────

  function block(stops) {
    if (peek().cl) return cl.within(() => lines_(stops));
    return lines_(stops);
  }
  function lines_(stops) {
    const out = [];
    skipNL();
    for (;;) {
      if (at('EOF')) fail('expected end, got the end of the file');
      const t = peek();
      if ((t.type === 'KW' || t.type === 'IDENT') && stops.includes(t.value)) return out;
      out.push(...[statement()].flat().filter(Boolean));
      skipNL();
    }
  }

  /** a statement that starts with one of the new words; undefined when it is something else */
  function words() {
    const t = peek();
    const line = t.line;
    const v = t.value;
    if (t.type !== 'IDENT' || own.has(v) || (op('(', 1) && !peek(1).spaced) || op('.', 1) || (op('[', 1) && !peek(1).spaced) || op('be', 1)) return undefined;
    if (v === 'fail') { p++; return { k: 'fail', expr: expr(), line }; }
    if (v === 'assert') { p++; const a = { k: 'assert', ...spanned(), line }; if (!kw('end') && !kw('else')) endLine(); return a; }
    if (v === 'defer' || v === 'errdefer') { p++; return { k: 'defer', onError: v === 'errdefer', stmt: statement(), line }; }
    if (v === 'provide') {
      p++;
      const layers = layerList();
      endLine();
      const body = block(['end']);
      eat('KW', 'end');
      return { k: 'provide', layers, body, line };
    }
    if (v === 'check' && at('IDENT', undefined, 1)) {
      p++;
      const s = { k: 'check', model: name('a model'), limit: null, line };
      if (word('up') && kw('to', 1)) { p += 2; s.limit = expr(); }
      return s;
    }
    if (firstNext()) { const m = firstExpr(); return { k: 'match', ...m, line }; }
    if (v === 'wait') { p++; return { k: 'wait', expr: expr(), line }; }
    if (v === 'together' && (at('NL', undefined, 1) || op('::', 1) || word('limit', 1))) {
      p++;
      let limit = null;
      if (word('limit')) { p++; limit = expr(); }
      endLine();
      groups++;
      const body = block(['end']);
      groups--;
      eat('KW', 'end');
      return { k: 'together', limit, body, line };
    }
    return undefined;
  }

  function statement() {
    if (peek().cl) return cl.statement();
    const t = peek();
    const line = t.line;
    if (t.type === 'IDENT') {
      const v = t.value;
      if (v === 'break' || v === 'continue') { p++; return { k: v, line }; }
      if (v === 'attempt') return attemptStmt();
      if (v === 'throw') { p++; return { k: 'throw', expr: expr(), line }; }
      const shared = words();
      if (shared) return shared;
      if (peek(1).type === 'OP' && /^[-+*/%]=$/.test(peek(1).value)) { p++; const o = toks[p++].value[0]; return { k: 'set', name: v, expr: { k: 'bin', op: o, l: { k: 'ident', name: v, line }, r: expr(), line }, line }; }
    }
    if (t.type === 'KW') {
      switch (t.value) {
        case 'say': p++; return { k: 'say', expr: expr(), line };
        case 'set': return setStmt();
        case 'if': return ifStmt();
        case 'while': return whileStmt();
        case 'for': return forStmt();
        case 'to': return funcDecl();
        case 'match': { const m = matchExpr(); return { k: 'match', ...m, line }; }
        case 'return': p++; return { k: 'return', expr: at('NL') || at('EOF') || kw('end') ? null : value(), line };
        case 'end': case 'else': fail(`unexpected ${t.value}`); break;
        default:
      }
    }
    return { k: 'exprStmt', expr: expr(), line };
  }

  /** the right side of `set` / `return`: an expression or a whole `match` */
  function value() {
    if (peek().cl) return cl.value();
    if (kw('match')) { const line = peek().line; return { k: 'matchx', ...matchExpr(), line }; }
    if (firstNext()) { const line = peek().line; return { k: 'matchx', ...firstExpr(), line }; }
    return expr();
  }

  // `wait for first`: a match on which of its arms can go on first. What the arms wait
  // for is in the subject; their patterns only name the value that came.
  function firstNext() { return word('wait') && !own.has('wait') && kw('for', 1) && word('first', 2); }
  function firstExpr() {
    const { line } = peek();
    p += 3;
    endLine();
    skipNL();
    const waits = [];
    const arms = [];
    const once = new Set();
    const only = (what, l) => { if (once.has(what)) fail(`${what} is given twice in this \`wait for first\``); once.add(what); return { k: what, line: l }; };
    while (!kw('end')) {
      const l = peek().line;
      let w;
      let pat = { k: 'any' };
      if (kw('else')) { p++; w = only('else', l); }
      else if (word('closed') && op('->', 1)) { p++; w = only('closed', l); }
      else if (word('after') && !word('from', 1)) { p++; w = { ...only('after', l), ms: before() }; }
      else if (word('send') && !word('from', 1)) { p++; const value = expr(); eat('KW', 'to'); w = { k: 'sendto', value, ch: before(), line: l }; }
      else if (at('IDENT') && word('from', 1)) { const n = toks[p].value; p += 2; if (n !== '_') pat = { k: 'bind', name: n, line: l }; w = { k: 'from', ch: before(), line: l }; }
      else fail('expected `name from channel`, `send value to channel`, `after time`, `closed` or `else` here');
      if (kw('if')) fail('an arm of `wait for first` has no condition — test the value inside the arm');
      eat('OP', '->');
      const arm = { line: l, pats: [pat], guard: null };
      if (peek().cl) { arm.body = cl.arm(); endLine(); } else if (at('NL')) { arm.body = block(['end']); eat('KW', 'end'); }
      else { arm.body = [kw('match') || firstNext() ? fail('a match inside a match arm needs its own lines') : statement()]; endLine(); }
      waits.push(w);
      arms.push(arm);
      skipNL();
    }
    eat('KW', 'end');
    if (!waits.some((w) => w.k === 'from' || w.k === 'sendto')) fail('`wait for first` needs a channel: `name from channel -> …`');
    if (once.has('else') && once.has('after')) fail('`else` never waits, so `after` can never happen next to it');
    return { subject: { k: 'first', waits, line }, arms };
  }

  /** an expression in front of `->` */
  function before() { return peek().cl ? cl.guard() : expr(); }

  function setStmt() {
    const line = eat('KW', 'set').line;
    // set Some v to … else <statement>
    if (at('IDENT') && isUpper(peek().value) && !kw('to', 1) && !op('.', 1) && !op('[', 1)) {
      const pat = pattern();
      eat('KW', 'to');
      const e = expr();
      eat('KW', 'else', '`else` and what to do when it does not match');
      return { k: 'letelse', pat, expr: e, other: statement(), line };
    }
    const nm = name();
    if (op('.')) { p++; const field = name('a field name'); return assign({ k: 'setField', name: nm, field, line }, { k: 'field', target: { k: 'ident', name: nm, line }, name: field, line }); }
    if (op('[')) { p++; const idx = expr(); eat('OP', ']'); return assign({ k: 'setIndex', name: nm, idx, line }, { k: 'index', target: { k: 'ident', name: nm, line }, idx, line }); }
    // set names: list of text to []
    if (op(':')) { p++; const t = type(); eat('KW', 'to'); return { k: 'set', name: nm, type: t, expr: value(), line }; }
    return assign({ k: 'set', name: nm, line }, { k: 'ident', name: nm, line });
  }
  function assign(node, current) {
    if (at('OP') && /^[-+*/%]=$/.test(peek().value)) {
      const o = toks[p++].value[0];
      return { ...node, expr: { k: 'bin', op: o, l: current, r: expr(), line: node.line } };
    }
    eat('KW', 'to');
    return { ...node, expr: value() };
  }

  function condition() { return expr(); }
  function ifStmt() {
    const line = eat('KW', 'if').line;
    const cond = condition();
    const then_ = block(['else', 'end']);
    let else_ = null;
    if (kw('else')) {
      p++;
      if (kw('if')) return { k: 'if', cond, then_, else_: [ifStmt()], line };
      else_ = block(['end']);
    }
    eat('KW', 'end');
    return { k: 'if', cond, then_, else_, line };
  }
  function whileStmt() {
    const line = eat('KW', 'while').line;
    const cond = condition();
    const body = block(['end']);
    eat('KW', 'end');
    return { k: 'while', cond, body, line };
  }
  function forStmt() {
    const line = eat('KW', 'for').line;
    if (kw('each')) p++;
    const nm = name();
    if (kw('in')) p++;
    const iter = expr();
    const body = block(['end', 'else']);
    let none = null;
    if (kw('else')) { p++; none = block(['end']); }
    eat('KW', 'end');
    return { k: 'foreach', name: nm, iter, body, none, line };
  }
  function attemptStmt() {
    const line = eat('IDENT', 'attempt').line;
    const body = block(['rescue', 'end']);
    const arms = [];
    while (at('IDENT', 'rescue')) {
      const l = toks[p++].line;
      const arm = { line: l, pats: null, name: null };
      if (at('IDENT') && isUpper(peek().value)) {
        arm.pats = [pattern()];
        while (op('|')) { p++; arm.pats.push(pattern()); }
      } else if (at('IDENT') && !at('NL')) arm.name = name();
      arm.body = block(['rescue', 'end']);
      arms.push(arm);
    }
    eat('KW', 'end');
    return { k: 'attempt', body, arms, line };
  }

  function matchExpr() {
    eat('KW', 'match');
    const subject = expr();
    skipNL();
    const arms = [];
    while (!kw('end')) {
      const arm = { line: peek().line, pats: null, guard: null };
      if (kw('else')) { p++; arm.pats = [{ k: 'any' }]; }
      else { arm.pats = [pattern()]; while (op('|')) { p++; skipNL(); arm.pats.push(pattern()); } }
      if (kw('if') || peek().w === 'WHEN') { p++; arm.guard = before(); }
      eat('OP', '->');
      if (peek().cl) { arm.body = cl.arm(); endLine(); } else if (at('NL')) { arm.body = block(['end']); eat('KW', 'end'); }
      else { arm.body = [kw('match') ? fail('a match inside a match arm needs its own lines') : statement()]; endLine(); }
      arms.push(arm);
      skipNL();
    }
    eat('KW', 'end');
    return { subject, arms };
  }

  function pattern(nested = false) {
    const t = peek();
    if (op('(')) { p++; const q = pattern(); eat('OP', ')'); return q; }
    if (t.type === 'NUM' || t.type === 'STR' || op('-')) {
      const lit = literal();
      if (op('..')) { p++; return { k: 'range', from: lit, to: literal(), line: t.line }; }
      return { k: 'lit', e: lit, line: t.line };
    }
    if (kw('true') || kw('false') || kw('nothing')) { p++; return { k: 'lit', e: { k: 'lit', raw: t.raw, line: t.line }, line: t.line }; }
    const w = name('a pattern').replace(/^ok$/, 'Ok').replace(/^error$/, 'Err');
    if (w === '_') return { k: 'any' };
    if (!isUpper(w)) return { k: 'bind', name: w, line: t.line };
    const args = [];
    // `Point(x, y)` reads the same as `Point x y`
    if (!nested && op('(')) {
      p++;
      args.push(pattern());
      while (op(',')) { p++; args.push(pattern()); }
      eat('OP', ')');
    }
    if (!nested) while ((at('IDENT') && peek().w !== 'WHEN') || at('NUM') || at('STR') || op('(') || kw('true') || kw('false')) args.push(pattern(true));
    return { k: 'case', name: w, args, line: t.line };
  }
  function literal() {
    const line = peek().line;
    let neg = false;
    if (op('-')) { p++; neg = true; }
    const t = peek();
    if (t.type === 'NUM') { p++; const n = { k: 'num', raw: t.raw, v: t.value, isFloat: t.isFloat, line }; return neg ? { k: 'un', op: '-', x: n, line } : n; }
    if (t.type === 'STR' && !neg) { p++; return { k: 'str', raw: t.raw, line }; }
    return fail(`expected a number or text, got ${shown(t)}`);
  }

  // ── expressions ──────────────────────────────────────────────────────

  function expr() {
    if (peek().cl) return cl.expr();
    const l = pipe();
    if (op('??') || word('otherwise')) { const line = toks[p++].line; return { k: 'orelse', l, r: expr(), line }; }
    return l;
  }
  function pipe() {
    let l = or_();
    while (op('|>')) {
      const line = toks[p++].line;
      const f = postfix();
      if (f.k === 'ident') l = { k: 'call', name: f.name, args: [{ e: l }], line };
      else if (f.k === 'call') l = { ...f, args: [{ e: l }, ...f.args] };
      else fail('`|>` needs a function after it');
    }
    return l;
  }
  function or_() { let l = and_(); while (kw('or')) { const line = toks[p++].line; l = { k: 'bin', op: 'or', l, r: and_(), line }; } return l; }
  function and_() { let l = not_(); while (kw('and')) { const line = toks[p++].line; l = { k: 'bin', op: 'and', l, r: not_(), line }; } return l; }
  function not_() { if (kw('not')) { const line = toks[p++].line; return { k: 'un', op: 'not', x: not_(), line }; } return cmp_(); }
  function cmp_() {
    let l = range_();
    for (;;) {
      const t = peek();
      if (kw('is')) {
        p++;
        let neg = false;
        if (kw('not')) { p++; neg = true; }
        // `x is Some v` tests a case and names what is inside it
        if (at('IDENT') && isUpper(peek().value) && !op('(', 1) && !op('.', 1)) {
          const pat = pattern();
          l = { k: 'ispat', x: l, pat, neg, line: t.line };
          continue;
        }
        const r = range_();
        if (kw('or') && (kw('more', 1) || kw('less', 1)) && !neg) { p++; const o = toks[p++].value === 'more' ? '>=' : '<='; l = { k: 'bin', op: o, l, r, line: t.line }; }
        else l = { k: 'bin', op: neg ? 'is not' : 'is', l, r, line: t.line };
      } else if (t.type === 'OP' && ['<', '>', '<=', '>='].includes(t.value)) { p++; l = { k: 'bin', op: t.value, l, r: range_(), line: t.line }; }
      else return l;
    }
  }
  function range_() {
    const l = add_();
    if (op('..')) { const line = toks[p++].line; return { k: 'range', from: l, to: add_(), line }; }
    return l;
  }
  function add_() { let l = mul_(); while (op('+') || op('-')) { const t = toks[p++]; l = { k: 'bin', op: t.value, l, r: mul_(), line: t.line }; } return l; }
  function mul_() { let l = unary(); while (op('*') || op('/') || op('%')) { const t = toks[p++]; l = { k: 'bin', op: t.value, l, r: unary(), line: t.line }; } return l; }
  function unary() {
    if (op('-')) { const line = toks[p++].line; return { k: 'un', op: '-', x: unary(), line }; }
    if ((word('move') || word('view')) && (at('IDENT', undefined, 1))) { const t = toks[p++]; return { k: t.value, x: t.value === 'move' ? { k: 'ident', name: name(), line: t.line } : unary(), pos: p, line: t.line }; }
    return postfix();
  }

  function callArgs() {
    if (peek().cl) return cl.callArgs();
    eat('OP', '(');
    const args = [];
    skipNL();
    while (!op(')')) {
      if (op('..')) { p++; args.push({ spread: true, e: expr() }); }
      else if (at('IDENT') && op(':', 1)) { const n = name(); p++; skipNL(); args.push({ name: n, e: expr() }); }
      else args.push({ e: expr() });
      skipNL();
      if (op(',')) { p++; skipNL(); } else if (!op(')')) fail(`expected , or ), got ${shown(peek())}`);
    }
    eat('OP', ')');
    return args;
  }

  function postfix() {
    let a = atom();
    if (a.k === 'ident') {
      // Stack of number([]) — says which types a generic name is used with
      if (word('of') && (at('IDENT', undefined, 1) || op('(', 1))) { p++; a.targs = typeList(arity.get(a.name) ?? 1); }
      if (op('(')) a = { k: 'call', name: a.name, targs: a.targs, args: callArgs(), line: a.line };
      else if (kw('with')) {
        p++;
        const args = [];
        while (startsAtom()) args.push({ e: atom() });
        a = { k: 'call', name: a.name, args, line: a.line };
      }
    }
    for (;;) {
      const line = peek().line;
      if (op('[')) {
        p++;
        if (op('..')) { p++; const to = op(']') ? null : add_(); eat('OP', ']'); a = { k: 'slice', x: a, from: null, to, line }; continue; }
        const from = add_or_expr();
        if (op('..')) { p++; const to = op(']') ? null : add_(); eat('OP', ']'); a = { k: 'slice', x: a, from, to, line }; continue; }
        eat('OP', ']');
        a = { k: 'index', target: a, idx: from, line };
      } else if (op('.') && kw('set', 1) && op('(', 2)) {
        p += 2; // count.set(3): the one method named like a keyword
        a = { k: 'mcall', recv: a, m: 'set', args: callArgs(), line };
      } else if (op('.') && at('IDENT', undefined, 1)) {
        p++;
        const nm = name();
        if (op('(')) a = { k: 'mcall', recv: a, m: nm, args: callArgs(), line };
        else a = { k: 'field', target: a, name: nm, line };
      } else if (op('?')) { p++; a = { k: 'try', x: a, line }; }
      else return a;
    }
  }
  function add_or_expr() {
    const a = p;
    const l = add_();
    if (op('..') || op(']')) return l;
    p = a;
    return expr();
  }
  function startsAtom() {
    return at('NUM') || at('STR') || at('FSTR') || at('IDENT') || kw('true') || kw('false') || kw('nothing') || op('(') || op('[');
  }

  function lambdaAhead() {
    if (at('IDENT') && op('=>', 1)) return 1;
    if (!op('(')) return 0;
    let i = 1;
    while (at('IDENT', undefined, i)) { i++; if (op(',', i)) i++; }
    return op(')', i) && op('=>', i + 1) ? 2 : 0;
  }

  /** one of the new words where a value stands; undefined when it is something else */
  function atoms() {
    const t = peek();
    const { line, value: v } = t;
    if (own.has(v)) return undefined;
    if (v === 'dbg' && op('(', 1)) { p += 2; const s = spanned(); eat('OP', ')'); return { k: 'dbg', ...s, line }; }
    // a gap: `todo`, with what belongs there in words if you like
    if (v === 'todo' && !op('(', 1) && !op('.', 1) && !op('[', 1) && !op('be', 1)) {
      const id = `${line}:${p}`;
      p++;
      const note = at('STR') ? toks[p++].raw : null;
      return { k: 'hole', note, id, line };
    }
    if (v === 'from' && !t.cl && at('IDENT', undefined, 1) && kw('in', 2)) {
      p++;
      const nm = name(); p++;
      const iter = expr();
      let where = null;
      if (word('where')) { p++; where = expr(); }
      if (!word('take')) fail('expected take: write `from x in xs where … take …`');
      p++;
      return { k: 'comp', name: nm, iter, where, out: or_(), line };
    }
    if (v === 'race' && (at('NL', undefined, 1) || op('::', 1) || kw('for', 1))) {
      p++;
      let success = false;
      if (kw('for')) { p++; if (!word('success')) fail('expected success: write `race for success`'); p++; success = true; }
      return { k: 'race', success, arms: branches(), line };
    }
    if (v === 'all' && (at('NL', undefined, 1) || op('::', 1) || word('limit', 1))) {
      p++;
      let limit = null;
      if (word('limit')) { p++; limit = expr(); }
      return { k: 'all', limit, arms: branches(), line };
    }
    if (v === 'start' && (at('NL', undefined, 1) || op('::', 1) ? groups > 0 : at('IDENT', undefined, 1))) {
      p++;
      if (!at('NL') && !op('::')) return { k: 'start', body: [{ k: 'return', expr: expr(), line }], line };
      const body = block(['end']);
      eat('KW', 'end');
      return { k: 'start', body, line };
    }
    if (v === 'channel' && at('IDENT', 'of', 1)) {
      p += 2;
      const of = type();
      let limit = null;
      if (word('limit')) { p++; limit = t.cl ? cl.postfix() : add_(); }
      return { k: 'channel', of, limit, line };
    }
    if (v === 'within' && !op('(', 1) && !op('.', 1) && !at('NL', undefined, 1)) {
      p++;
      const ms = expr();
      const arms = branches();
      if (arms.length !== 1) fail('within takes one expression — put several steps in a function', t);
      return { k: 'within', ms, arm: arms[0], line };
    }
    return undefined;
  }

  function atom() {
    const t = peek();
    const line = t.line;
    const shape = lambdaAhead();
    if (shape) {
      const ps = [];
      if (shape === 1) ps.push(name());
      else { p++; while (!op(')')) { ps.push(name()); if (op(',')) p++; } p++; }
      eat('OP', '=>');
      const body = expr();
      return { k: 'lambda', params: ps, caps: null, body: [{ k: 'return', expr: body, line }], line };
    }
    if (t.type === 'NUM') { p++; return { k: 'num', raw: t.raw, v: t.value, isFloat: t.isFloat, line }; }
    if (t.type === 'STR') { p++; return { k: 'str', raw: t.raw, line }; }
    if (t.type === 'FSTR') {
      p++;
      return { k: 'fstr', line, parts: t.value.map((q) => {
        if (q.lit !== undefined) return { k: 'str', raw: q.lit, line };
        const now = p;
        const stmts = parseExtended('say ' + q.code, line, { has: (n) => all.has(n) || (known ?? inFile(toks[now])).has(n) });
        if (stmts.length !== 1) fail('put one expression inside each { } of f"…" text', t);
        return stmts[0].expr;
      }) };
    }
    if (kw('true') || kw('false') || kw('nothing')) { p++; return { k: 'lit', raw: t.raw, line }; }
    if (kw('match')) fail('a match gives a value only right after `set … to` or `return` — put it there first');
    if (firstNext()) fail('`wait for first` gives a value only right after `set … to` or `return` — put it there first');
    if (kw('if')) {
      p++;
      const cond = expr();
      if (!word('then')) fail('expected then: write `if a then b else c`');
      p++;
      const a = expr();
      eat('KW', 'else');
      return { k: 'ifx', cond, a, b: expr(), line };
    }
    if (t.type === 'IDENT') {
      const v = t.value;
      if (v === 'make') return makeExpr();
      if (v === 'ref' && at('IDENT', undefined, 1)) { p++; return { k: 'ref', name: dotted('a function'), line }; }
      if (v === 'call' && at('IDENT', undefined, 1)) { p++; const fn = name(); return { k: 'callv', name: fn, args: callArgs(), line }; }
      if (v === 'new' && at('IDENT', undefined, 1)) { p++; const cls = name(); if (op('(')) { p++; eat('OP', ')'); } return { k: 'new', cls, line }; }
      if (!own.has(v)) {
        const shared = atoms();
        if (shared) return shared;
      }
      p++;
      return { k: 'ident', name: v, line, pos: p };
    }
    if (op('(')) { p++; skipNL(); const e = expr(); skipNL(); eat('OP', ')'); return e; }
    if (op('[')) {
      p++;
      skipNL();
      const items = [];
      while (!op(']')) {
        items.push(expr());
        skipNL();
        if (items.length === 1 && kw('for')) {
          p++;
          if (kw('each')) p++;
          const nm = name(); eat('KW', 'in');
          const iter = expr();
          let where = null;
          if (kw('if')) { p++; where = expr(); }
          eat('OP', ']');
          return { k: 'comp', name: nm, iter, where, out: items[0], line };
        }
        if (op(',')) { p++; skipNL(); } else if (!op(']')) fail(`expected , or ], got ${shown(peek())}`);
      }
      eat('OP', ']');
      return { k: 'list', items, line };
    }
    if (op('{')) {
      p++;
      skipNL();
      const pairs = [];
      while (!op('}')) {
        let key;
        if (at('IDENT') && op(':', 1)) key = { k: 'str', raw: JSON.stringify(name()), line };
        else key = expr();
        eat('OP', ':');
        skipNL();
        pairs.push({ key, val: expr() });
        skipNL();
        if (op(',')) { p++; skipNL(); } else if (!op('}')) fail(`expected , or }, got ${shown(peek())}`);
      }
      eat('OP', '}');
      return { k: 'tome', pairs, line };
    }
    return fail(`unexpected ${shown(t)}`);
  }

  function branches() {
    const out = [];
    skipNL();
    while (!kw('end')) { out.push(expr()); endLine(); skipNL(); }
    eat('KW', 'end');
    if (!out.length) fail('there is nothing to run here — put one expression on each line');
    return out;
  }

  function makeExpr() {
    const line = eat('IDENT', 'make').line;
    const ps = [];
    const caps = [];
    if (kw('with')) { p++; while (at('IDENT') && peek().value !== 'capture') ps.push(name()); }
    if (at('IDENT', 'capture')) { p++; while (at('IDENT')) caps.push(name()); }
    const body = block(['end']);
    eat('KW', 'end');
    return { k: 'lambda', params: ps, caps, body, line };
  }
}

/** the tokens of a text whose lines may be classic or v2 */
function tokens(source, firstLine, classic) {
  if (classic === true) return tokenizeClassic(source, firstLine);
  if (!classic?.some(Boolean)) return tokenizeExtended(source, firstLine);
  const rows = source.split('\n');
  const out = [];
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (j < rows.length && Boolean(classic[j]) === Boolean(classic[i])) j++;
    const part = (classic[i] ? tokenizeClassic : tokenizeExtended)(rows.slice(i, j).join('\n') + '\n', firstLine + i);
    const end = part.pop();
    out.push(...part);
    if (j >= rows.length) out.push(end);
    i = j;
  }
  return out;
}
/** a type that was worked out, as classic code has it */
function classicType(t) {
  if (t.t === 'any') return { t: 'dyn' };
  if (t.t === 'list') return { t: 'dyn', of: classicType(t.of) };
  return { ...structuredClone(t), ...(t.of && { of: classicType(t.of) }), ...(t.args && { args: t.args.map(classicType) }), ...(t.ret && { ret: classicType(t.ret) }) };
}
