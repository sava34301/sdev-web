// Extended sdev v2: records, choices, exhaustive match, declared failures,
// layers, refinement types, ownership, tasks, tests and models.
//
// `lowerExtended` turns a (prelinked) program into canonical v2 before any
// compiler sees it, so the seed VM, the browser and the native backends all run
// it. A program that uses none of the syntax is never touched.
//
// Classic (v1) programs that use the syntax come through here as well: classic.mjs reads them,
// classic-names.mjs works out their names, classic-lower.mjs prints what v1 does differently,
// and lang/stdlib/classic.sdev has v1's functions.

import { SdevError, setLineMap } from '../v2-lexer.mjs';
import { parseExtended } from './parser.mjs';
import { BUILTIN_TYPES, lowerProgram } from './lower.mjs';
import { usesClassic } from './classic.mjs';
import { toClassicWords } from './classic-words.mjs';
import { TAKEN, resolveNames } from './classic-names.mjs';
import { CLASSIC, V1_NAMES } from './classic-library.mjs';
import { RUNTIME } from './runtime.mjs';

export { usesClassic };

/** the program with comments removed and quoted text emptied, line by line */
function mask(src) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '#' || (c === '/' && src[i + 1] === '/')) { while (i < src.length && src[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let lines = '';
      while (j < src.length && src[j] !== c) { if (src[j] === '\\') j++; if (src[j] === '\n') lines += '\n'; j++; }
      out += c + c + lines;
      i = j;
      continue;
    }
    out += c;
  }
  return out;
}

const T = '(?:number|integer|decimal|float|text|truth|tome|anything|list|maybe|view|\\p{Lu}[\\p{L}\\p{N}_]*)';
const SURE = [
  /^[ \t]*(?:once[ \t]+)?record[ \t]+\p{Lu}/mu,
  /^[ \t]*(?:once[ \t]+)?record[ \t]+\p{Ll}[\p{L}\p{N}_]*[^\n]*\n\s*[\p{L}_][\p{L}\p{N}_]*[ \t]+is[ \t]+\p{L}/mu,
  /^[ \t]*(?:choice|service|layer|bundle|model)[ \t]+\p{Lu}/mu,
  /^[ \t]*(?:trait|implement)[ \t]+[\p{L}_]+(?:[ \t]+(?:for|can)[ \t]+[\p{L}(]|[ \t]*$)/mu,
  /^[ \t]*to[ \t]+[\p{L}_][\p{L}\p{N}_]*[ \t]+of[ \t]+\p{Lu}/mu,
  /^[ \t]*set[ \t]+[\p{L}_][\p{L}\p{N}_]*[ \t]*:[ \t]*\p{L}/mu,
  /^[ \t]*type[ \t]+\p{Lu}[\p{L}\p{N}_]*[ \t]+is\b/mu,
  /^[ \t]*test[ \t]+(?:""|'')/m,
  /^[ \t]*match[ \t]+\S/m,
  /^[ \t]*rescue[ \t]+\p{Lu}/mu,
  /^[ \t]*(?:defer|errdefer|provide|fail|assert|wait)[ \t]+[\p{L}_("'[-]/mu,
  /^[ \t]*check[ \t]+\p{Lu}/mu,
  /^[ \t]*(?:requires|ensures)[ \t]+[\p{L}_(]/mu,
  /^[ \t]*set[ \t]+\p{Lu}[\p{L}\p{N}_]*[ \t]+[\p{L}_]+[ \t]+to\b/mu,
  /^[ \t]*to[ \t]+[\p{L}_][^\n]*[\p{L}\p{N}_][ \t]*:[ \t]*\p{L}/mu,
  new RegExp(`^[ \\t]*to[ \\t]+[\\p{L}_][^\\n]*[ \\t]returns[ \\t]+${T}`, 'mu'),
  /^[ \t]*to[ \t]+[\p{L}_][^\n]*[ \t](?:needs|fails)[ \t]+(?:with[ \t]+)?\p{Lu}/mu,
  /=>|\?\?|\|>|\.\.|[-+*/%]=/,
  /[\p{L}\p{N}_)\]]\?/u,
  /(?<![\p{L}\p{N}_])f(?:""|'')/u,
  /\bis[ \t]+[^\n]+?[ \t]or[ \t]+(?:more|less)\b/,
  /\bis[ \t]+(?:not[ \t]+)?(?:Some|None|Ok|Err|ok|error)\b(?![ \t]*\()/,
  /\bdbg\(/,
  /[ \t(,](?:move|own|view)[ \t]+(?!(?:to|is|with|and|or|in|not|capture|returns|needs|fails)\b)[\p{L}_]/u,
  /\bfrom[ \t]+[\p{L}_][\p{L}\p{N}_]*[ \t]+in\b[^\n]*\btake\b/u,
  /\[[^\]\n]+\bfor\b[^\n]+\bin\b/,
  /[^\s][ \t]*\bif\b[^\n]+\bthen\b[^\n]+\belse\b/,
  /[ \t]otherwise[ \t]/,
  /^[ \t]*together(?:[ \t]+limit\b[^\n]*)?[ \t]*$/m,
  /\bchannel[ \t]+of[ \t]+[\p{L}(]/u,
];
const BLOCKS = /(?:\bto|\breturn|\bsay|=)[ \t]+(race|all|within)\b(?:[ \t]*$|[ \t]+(?:for|limit|[\d\p{L}(]))/gmu;

function hasForElse(code) {
  const open = [];
  for (const raw of code.split('\n')) {
    const line = raw.trim();
    const w = /^[\p{L}_]+/u.exec(line)?.[0];
    if (w === 'else' && open[open.length - 1] === 'for' && line === 'else') return true;
    if (w === 'end') open.pop();
    else if (['if', 'while', 'for', 'to', 'kind', 'attempt'].includes(w)) open.push(w);
    // also after `end, make with x`, the second function of one call
    if (/\bmake\b/.test(line)) open.push('make');
  }
  return false;
}

/** true when a program uses syntax that only the extended front end knows; `lines` comes from expandWithLines */
export function isExtended(source, lines = null) {
  if (classicLines(source, lines)) return true;
  const code = mask(source);
  if (SURE.some((r) => r.test(code))) return true;
  for (const m of code.matchAll(BLOCKS)) {
    // a program that has its own `race` or `all` means that one
    if (!new RegExp(`\\b(?:set|to|with|each|capture)\\b[^\\n]*\\b${m[1]}\\b[ \\t]+(?:to|with)\\b|\\bto[ \\t]+${m[1]}\\b[ \\t]*(?:with\\b|$)|\\bwith\\b[^\\n]*\\b${m[1]}\\b`, 'm').test(code.replace(m[0], ''))) return true;
  }
  if (/\b(?:shared|map_together)\(/.test(code) && !/^[ \t]*to[ \t]+(?:shared|map_together)\b/m.test(code)) return true;
  // `todo`, a gap still to fill, unless the program has something of that name itself
  if (/(?<![\p{L}\p{N}_.])todo(?![\p{L}\p{N}_]|[ \t]*[.([:])/u.test(code) && !/^[ \t]*(?:set|to)[ \t]+todo\b|\b(?:with|capture|for|each|rescue)\b(?:(?!\breturns\b)[^\n])*\btodo\b(?=[ \t]*(?:$|in\b|,|:|[\p{L}]))/mu.test(code)) return true;
  // `exact(…)` and its two relatives, unless the program has something of that name itself
  for (const n of ['exact', 'wrapped', 'clamped']) {
    if (new RegExp(`(?<![\\p{L}\\p{N}_.])${n}\\(`, 'u').test(code) && !new RegExp(`(?<![\\p{L}\\p{N}_])${n}(?![\\p{L}\\p{N}_(])|^[ \\t]*to[ \\t]+${n}\\b`, 'mu').test(code)) return true;
  }
  return /^[ \t]*else[ \t]*$/m.test(code) && /^[ \t]*for\b/m.test(code) && hasForElse(code);
}

// ── the helpers, split into pieces so only the ones in use are added ─────
// In a program with tests `in any order` these stand in for the ordinary ones (orders.sdev).
const IN_ANY_ORDER = /\b_fx_(new_task|block|moved|start|run|net_kind)(?=\(| with\b)/g;
const inAnyOrder = (line) => line.replace(IN_ANY_ORDER, '_fx_x_$1');
const cached = new Map();
function runtime(orders = false) {
  if (cached.has(orders)) return cached.get(orders);
  const pieces = new Map();
  cached.set(orders, pieces);
  let cur = null;
  for (let line of RUNTIME.split('\n')) {
    // elsewhere the place where tasks touch something is only the lock being taken
    if (!orders) line = line.replace(/^(\s*)_fx_touch(?:_two|_arms)?\(.*\)$/, '$1_task(3, 0)');
    else if (!line.startsWith('to ') && !cur?.own) line = inAnyOrder(line);
    const fn = /^to (_fx_\w+)/.exec(line);
    const gl = /^set (_fx_\w+) to/.exec(line);
    if (gl) pieces.set(gl[1], { global: true, lines: [line] });
    else if (fn) { cur = { global: false, own: fn[1].startsWith('_fx_x_'), lines: [line] }; pieces.set(fn[1], cur); } else if (cur) cur.lines.push(line);
    if (line === 'end') cur = null;
  }
  for (const v of pieces.values()) v.uses = new Set((v.lines.join('\n').match(/\b_fx_\w+/g) ?? []));
  return pieces;
}
function reach(code, orders) {
  const all = runtime(orders);
  const seen = new Set();
  const queue = code.join('\n').match(/\b_fx_\w+/g) ?? [];
  while (queue.length) {
    const n = queue.pop();
    if (seen.has(n) || !all.has(n)) continue;
    seen.add(n);
    queue.push(...all.get(n).uses);
  }
  return [...all].filter(([n]) => seen.has(n)).map(([, v]) => v);
}

// Where a program has tasks, these belong to the task that uses them and not to
// the whole program: two tasks can fail or read JSON at the same time.
const PER_TASK = { _fx_last: 3, _fx_last_text: 4, _fx_json_src: 8, _fx_json_at: 9 };
const PER_TASK_USE = new RegExp(`\\b(${Object.keys(PER_TASK).join('|')})\\[0\\]`, 'g');
function forTasks(piece) {
  if (piece.global) return piece.lines.some((l) => Object.keys(PER_TASK).some((n) => l.startsWith(`set ${n} to`))) ? null : piece;
  if (!piece.lines.some((l) => l.search(PER_TASK_USE) >= 0)) return piece;
  const [head, ...rest] = piece.lines.map((l) => l.replace(PER_TASK_USE, (_, n) => `_mine[${PER_TASK[n]}]`));
  return { ...piece, lines: [head, '  set _mine to _fx_mine()', ...rest] };
}

/**
 * Leaves out the functions of the standard library that nothing leads to, and the copies
 * and derived helpers made for them. What the author wrote stays, so its mistakes are found.
 */
function withoutUnused({ code, map }, library, extra) {
  if (!library?.size && !code.some((l) => l.startsWith('to _cl_'))) return { code, map };
  library ??= new Set();
  // the canonical text is flat: every block starts and ends with a line of its own
  const pieces = [];
  let open = null;
  let depth = 0;
  for (let i = 0; i < code.length; i++) {
    const l = code[i].replace(/"(?:[^"\\]|\\.)*"/g, '""');
    const slot = !depth && /^set (_sv_\w+\[0\]|_sb\[\d+\]) to /.exec(l);
    if (!depth) pieces.push(open = { name: /^to (\w+)/.exec(l)?.[1] ?? null, slot: slot?.[1] ?? null, from: i, to: i, text: [] });
    open.text.push(l);
    open.to = i;
    depth += (/^(?:to|if|while|for|attempt|kind|systems)\b/.test(l) ? 1 : 0) + (l.match(/\bmake\b/g)?.length ?? 0) - (/^end\b/.test(l) ? 1 : 0);
    if (depth < 0) return { code, map };
  }
  if (depth) return { code, map };
  const byName = new Map();
  const names = [...library].map((n) => n.replace(/\./g, '_'));
  const begins = (text) => names.find((n) => text.startsWith(n) && /^(?:_|$)/.test(text.slice(n.length)));
  // what lower.mjs calls the things it makes: `_ty_show_Header` shows a Header, `_g_pb_push__number`
  // is a copy of a generic function, `_tr_WebMessage_Request_header` a method of a trait, …
  const unneeded = (name) => {
    const made = /^_(ty|tr|g|sv|ly|in)_(.*)$/.exec(name);
    if (!made) return library.has(name) || /^_tk\d|^_cl_(?!essence_)/.test(name);
    if (made[1] === 'ty') return true;
    const n = made[1] === 'g' ? names.find((x) => made[2].startsWith(`${x}__`)) : begins(made[2]);
    return n !== undefined && (made[1] !== 'tr' || begins(made[2].slice(n.length + 1)) !== undefined);
  };
  for (const p of pieces) {
    p.key = p.name ?? p.slot;
    p.loose = p.slot !== null || (p.name !== null && unneeded(p.name));
    if (p.key !== null) byName.set(p.key, [...(byName.get(p.key) ?? []), p]);
  }
  const used = new Set();
  const queue = [];
  const need = (p) => { if (!used.has(p)) { used.add(p); queue.push(p); } };
  pieces.filter((p) => !p.loose).forEach(need);
  const follow = (text) => { for (const w of text.match(/_sv_\w+\[0\]|_sb\[\d+\]|[\p{L}_][\p{L}\p{N}_]*/gu) ?? []) { byName.get(w)?.forEach(need); byName.get(w.replace(/\[0\]$/, ''))?.forEach(need); } };
  follow(extra.join('\n'));
  while (queue.length) follow(queue.pop().text.join('\n'));
  const keep = pieces.filter((p) => used.has(p));
  return { code: keep.flatMap((p) => code.slice(p.from, p.to + 1)), map: keep.flatMap((p) => map.slice(p.from, p.to + 1)) };
}

// ── classic programs ────────────────────────────────────────────────────
/** which lines of a program are v1: all (true), those in a list, or none (null) */
function classicLines(source, lines) {
  if (lines) return lines.classic?.some(Boolean) ? lines.classic : null;
  return usesClassic(source) ? true : null;
}
const V1 = new Set(V1_NAMES.split(' '));
const OWN_WORDS = new Set(['to_json', 'from_json', 'from_args', 'default_of', 'explore', 'exact', 'clamped', 'wrapped', 'shared', 'map_together', 'one_by_one', 'discard', 'task_time', 'cores', 'PI', 'TAU', 'E', 'INFINITY', 'NAN', 'Some', 'None', 'Self']);
/** every name that is called or read somewhere in a tree */
function namesIn(x, out = new Set()) {
  if (!x || typeof x !== 'object') return out;
  if (Array.isArray(x)) { x.forEach((y) => namesIn(y, out)); return out; }
  if (['ident', 'call', 'ref'].includes(x.k)) out.add(x.name);
  if (x.k === 'mcall') out.add(x.m);
  if (x.k === 'clshow' && x.spec !== null) out.add('format_as');
  for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') namesIn(v, out);
  return out;
}
let library = null;
/** v1's functions, each with the ones it uses itself */
function classicLibrary() {
  if (library) return library;
  const all = parseExtended(CLASSIC, 1, null, null, null, true);
  const names = new Set(all.map((f) => f.name));
  // inside the library a name means the function here, unless it is one of the function's own
  const own = (x, out) => {
    if (!x || typeof x !== 'object') return out;
    if (x.k === 'set' || x.k === 'foreach') out.add(x.name);
    if (x.k === 'lambda') x.params.forEach((n) => out.add(n));
    Object.values(x).forEach((v) => own(v, out));
    return out;
  };
  const rename = (x, mine) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach((y) => rename(y, mine)); return; }
    if (['ident', 'call'].includes(x.k) && names.has(x.name) && !mine.has(x.name)) x.name = `_cl_${x.name}`;
    for (const v of Object.values(x)) if (v && typeof v === 'object') rename(v, mine);
  };
  for (const f of all) { const mine = own(f.body, new Set(f.params.map((q) => q.name))); rename(f.body, mine); f.params.forEach((q) => rename(q.def, mine)); f.name = `_cl_${f.name}`; f.line = 0; }
  resolveNames(all, { err: (m, l) => { throw new Error(`lang/stdlib/classic.sdev:${l}: ${m}`); }, known: (n) => n.startsWith('_') || OWN_WORDS.has(n), busy });
  library = new Map(all.map((f) => [f.name, { f, uses: [...namesIn(f)].map((n) => (n.startsWith('_cl_') ? n : `_cl_${n}`)) }]));
  return library;
}
const busy = (n) => Object.hasOwn(BUILTIN_TYPES, n);
/** the tree of a classic program, ready to be lowered: with its names worked out and v1's functions added */
function withClassic(ast) {
  const lib = classicLibrary();
  const made = new Set();
  const functions = new Set();
  const renamed = new Map();
  for (const n of ast) {
    if (n.name && ['record', 'choice', 'type', 'func', 'service', 'layer', 'bundle', 'model', 'trait', 'essence', 'kind'].includes(n.k)) made.add(n.name);
    if (n.k === 'func') functions.add(n.name);
    // Libraries and the compilers mean their own `split`, so one of the program's gets another name
    if (n.k === 'func' && n.cl && (busy(n.name) || TAKEN.has(n.name))) { renamed.set(n.name, `v_${n.name}`); n.name = `v_${n.name}`; functions.add(n.name); made.add(n.name); }
    n.cases?.forEach((c) => made.add(c.name));
    // what a library keeps for everyone
    if (n.k === 'set' && !n.cl) made.add(n.name);
    if (n.k === 'record' && n.cl) n.fields.forEach((f) => { f.cl = true; });
  }
  const used = namesIn(ast.filter((n) => n.cl));
  const { first } = resolveNames(ast, {
    renamed,
    err: (msg, line) => { throw new SdevError(msg, line); },
    known: (n, unit) => made.has(n) || OWN_WORDS.has(n) || lib.has(`_cl_${n}`) || V1.has(n) || Boolean(unit.f?.tparams?.includes(n)) || /^\p{Lu}/u.test(n) && ast.some((x) => (x.k === 'trait' || x.k === 'implement') && x.methods.includes(unit.f)),
    busy: (n) => busy(n) || functions.has(n),
  });
  const wanted = new Set();
  const want = (n) => { if (!lib.has(n) || wanted.has(n)) return; wanted.add(n); lib.get(n).uses.forEach(want); };
  for (const n of used) if (!functions.has(n)) want(`_cl_${n}`);
  return [...first, ...ast, ...[...wanted].map((n) => structuredClone(lib.get(n).f))];
}

/**
 * A program with types still missing (`x: todo`) is lowered as if they were `anything`,
 * which also finds out what belongs there; then again with these types, one after the other.
 * One that does not fit somewhere else stays `anything`, and its message says where.
 */
function lowerWithTypes(source, from, opts) {
  const classic = classicLines(source, from);
  const tree = (found) => { const ast = parseExtended(source, 1, null, from, found, classic); return classic ? withClassic(ast) : ast; };
  if (classic) opts = { ...opts, isV1: (n) => n.length > 1 && V1.has(n) };
  const lower = (found, collect = false) => lowerProgram(tree(found), collect ? { ...opts, collect } : opts);
  const plain = (gaps) => gaps.map(({ parsed: _, sure: __, other: ___, ...g }) => g);
  let out;
  try { out = lower(null); } catch (e) {
    if (e?.typeGaps?.length) {
      // Perhaps it only cannot be checked because a type is missing (`deriving json`):
      // learn what there is to learn from the rest and try it with these types.
      const found = new Map();
      const said = new Map();
      for (let round = 0; round < 6; round++) {
        let got;
        try { got = lower(found, true).typeGaps; } catch { break; }
        for (const g of got) said.set(g.id, g);
        const news = got.filter((g) => g.parsed);
        if (!news.length) break;
        for (const g of news.some((g) => g.sure) ? news.filter((g) => g.sure) : news) found.set(g.id, g.parsed);
      }
      if (said.size) e.typeGaps = [...said.values()];
      const others = e.typeGaps.filter((g) => g.other);
      const second = new Map([...found, ...others.map((g) => [g.id, g.other.parsed])]);
      for (const types of found.size ? [found, ...(others.length ? [second] : [])] : []) try {
        const done = lower(types);
        if (types === second) for (const g of others) said.set(g.id, { ...g, ...g.other });
        return { ...done, gaps: [...done.gaps, ...plain([...said.values()])] };
      } catch { /* a mistake of its own */ }
    }
    if (e?.typeGaps) e.gaps = [...e.gaps, ...plain(e.typeGaps)];
    throw e;
  }
  if (!out.typeGaps.length) return out;
  const found = new Map();
  const said = new Map(out.typeGaps.map((g) => [g.id, g]));
  const refused = new Set();
  for (let again = true; again;) {
    again = false;
    // most often all of them fit at once
    const all = out.typeGaps.filter((g) => g.parsed && g.sure && !refused.has(g.id));
    if (all.length > 1) try {
      out = lower(new Map([...found, ...all.map((g) => [g.id, g.parsed])]));
      for (const g of all) { found.set(g.id, g.parsed); said.set(g.id, g); }
      again = true;
      continue;
    } catch { /* one by one, to see which */ }
    // what is handed over says more than how it is used
    for (const g of [...out.typeGaps].sort((a, b) => Number(b.sure) - Number(a.sure))) {
      if (!said.get(g.id).sure && !refused.has(g.id)) said.set(g.id, g);
      if (!g.parsed || refused.has(g.id)) continue;
      try {
        out = lower(new Map([...found, [g.id, g.parsed]]));
        found.set(g.id, g.parsed);
      } catch (e) {
        const m = /^\[sdev v2\] line (\d+): ([\s\S]*)$/.exec(e?.message ?? '');
        if (!m) throw e;
        if (g.other) try {
          out = lower(new Map([...found, [g.id, g.other.parsed]]));
          found.set(g.id, g.other.parsed);
          said.set(g.id, { ...g, ...g.other });
          again = true;
          break;
        } catch { /* neither of them */ }
        refused.add(g.id);
        said.set(g.id, { ...g, message: `${g.message}, but then line ${m[1]} is wrong: ${m[2]}` });
      }
      // what is known now can say more about the others
      again = true;
      break;
    }
  }
  return { ...out, gaps: [...out.gaps, ...plain([...said.values()])] };
}

/**
 * A program has room for 256 names of its own, and in classic code nearly every line at the
 * outermost level needs a helper or two (`_f12`). One that is no longer needed gives its
 * name to the next one that holds the same kind of value.
 */
function shareHelpers(code) {
  // … and so do names of inner blocks that got a number (classic-names.mjs)
  const NAME = /(?<![\p{L}\p{N}_])(?:_(?:[feind]|[vaumc])\d+|(?!_fx_|_cl_|_ty_)[\p{L}_][\p{L}\p{N}_]*__\d+)(?![\p{L}\p{N}_])/gu;
  const uses = new Map();        // name → { first, last, kind }
  let depth = 0;
  let from = 0;
  const pieces = [];
  code.forEach((line, i) => {
    const l = line.replace(/"(?:[^"\\]|\\.)*"/g, '""');
    if (!depth) from = i;
    depth += (/^(?:to|if|while|for|attempt|kind)\b/.test(l) ? 1 : 0) + (l.match(/\bmake\b/g)?.length ?? 0) - (/^end\b/.test(l) ? 1 : 0);
    if (!depth) pieces.push([from, i, /^to /.test(code[from])]);
  });
  pieces.forEach(([a, b, inside], k) => {
    for (let i = a; i <= b; i++) for (const n of code[i].match(NAME) ?? []) {
      const u = uses.get(n) ?? { first: k, last: k, kind: /^_[feind]\d/.test(n) ? n[1] : 'v', fine: true };
      u.last = k;
      if (inside) u.fine = false;
      uses.set(n, u);
      // these can hold anything: only those that hold classic values are alike
      if (u.kind === 'v' && new RegExp(`^(?:set|for each) ${n} (?!to (?:_fx_dy_(?!show|repr|display|json|weave|essence|kind|size|to_|dec|digits|yep|iter_|has_key|same|true)\\w+\\(|\\d+$))`).test(code[i])) u.fine = false;
    }
  });
  const free = new Map();
  const names = new Map();
  const ends = [];
  let made = 0;
  for (const [n, u] of [...uses].filter(([, x]) => x.fine).sort((a, b) => a[1].first - b[1].first)) {
    const { kind } = u;
    for (let i = ends.length - 1; i >= 0; i--) if (ends[i].last < u.first) { free.get(ends[i].kind).push(ends[i].name); ends.splice(i, 1); }
    if (!free.has(kind)) free.set(kind, []);
    const name = free.get(kind).pop() ?? `_${kind}_${++made}`;
    names.set(n, name);
    ends.push({ kind, name, last: u.last });
  }
  if (uses.size > 40) for (let i = 0; i < code.length; i++) code[i] = code[i].replace(NAME, (n) => names.get(n) ?? n);
}

/**
 * Lowers a flat program (every `use` already expanded).
 * mode 'run'  — the program itself; tests are left out
 * mode 'test' — its tests as functions `_test_0`, `_test_1` … and no main program;
 *               `calls(tests)` gives the lines that run them
 * `lines` names the author's line for each line of a program with expanded modules,
 * `library` what may be left out when nobody uses it.
 * `own` holds the names in the author's file, the only ones suggested for a gap.
 * Returns the canonical source, its line map, what the tests are called, and the gaps
 * (`todo`) still to fill.
 */
export function lowerExtended(source, { mode = 'run', calls = null, lines: from = null, library = null, own = null } = {}) {
  let lowered;
  // lines counted here are the author's; another program's map must not touch them
  const before = setLineMap(null);
  try {
    lowered = lowerWithTypes(source, from, { mode, own });
  } catch (e) {
    // a mistake in the program, not something the compiler cannot do yet
    if (e && typeof e === 'object') e.extended = true;
    if (e?.message && classicLines(source, from)) e.message = toClassicWords(e.message);
    throw e;
  } finally {
    setLineMap(before);
  }
  const { tests } = lowered;
  const { code, map } = withoutUnused(lowered, library, calls ? calls(tests) : []);
  if (classicLines(source, from)) shareHelpers(code);
  const extra = calls ? calls(tests) : [];
  const body = [...code, ...extra];
  const orders = extra.some((l) => /^_fx_(?:orders|x_survey)\(/.test(l));
  if (orders) {
    if (body.some((l) => l.includes('_fx_first_of('))) body.splice(code.length, 0, 'set _fx_x_fair[0] to 1');
    for (let i = 0; i < body.length; i++) body[i] = inAnyOrder(body[i]);
  }
  let helpers = reach(body, orders);
  if (helpers.some((h) => /^to _fx_(?:x_)?run /.test(h.lines[0]))) helpers = helpers.map(forTasks).filter(Boolean);
  const head = ['#!sdev v2', ...helpers.filter((h) => h.global).flatMap((h) => h.lines)];
  const tail = helpers.filter((h) => !h.global).flatMap((h) => h.lines);
  const lines = [...head, ...body, ...tail];
  const lineMap = [...head.map(() => 0), ...map, ...extra.map(() => 0), ...tail.map(() => 0)];
  return { source: lines.join('\n') + '\n', lineMap, tests, gaps: lowered.gaps };
}

/** what `prelink` calls: canonical source in, the same source out */
export function lowerIfExtended(source, from = null, library = null) {
  setLineMap(null);
  if (!isExtended(source, from)) return source;
  const { source: out, lineMap } = lowerExtended(source, { lines: from, library });
  setLineMap(lineMap);
  return out;
}
