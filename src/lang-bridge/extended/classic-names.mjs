// Which name means what in a classic program (see classic.mjs).
//
// v1 gives every block its own names, and a function inside another one uses the very same
// variables as the code around it. In v2 a function has one set of names, and a function value
// gets copies. So here
//   - a name that is made a second time in an inner block gets another name (`x__2`),
//   - a variable that is still changed after a function value took it, or that a function
//     changes for the whole program, becomes a cell: a list of one, which everyone shares.
// After this the tree has `cell` where such a variable is read, `cellset` where it is changed
// and `celldef` where it is made.

import { KEYWORDS } from '../v2-lexer.mjs';

// words that v2 reads as something else at the start of a line or in a value
export const TAKEN = new Set([...KEYWORDS, 'new', 'call', 'make', 'ref', 'kind', 'attempt', 'rescue', 'break', 'continue', 'throw', 'capture', 'use', 'systems', 'extends', 'result', 'it']);
const TYPES = new Set(['number', 'decimal', 'text', 'truth', 'maybe', 'list']);

/**
 * `known(name)`: is it a function, a type, a service … of the program, or one of v1's functions?
 * `busy(name)`: must a variable not be called this, because the printed program needs the name?
 */
export function resolveNames(program, { err, known, busy, renamed = new Map() }) {
  const refs = [];

  // ── bindings ────────────────────────────────────────────────────────
  const unitOf = (fn) => { while (fn.up) fn = fn.up; return fn; };
  /** a new unit: the whole program's own lines, or one function */
  const unit = (main = false) => ({ kind: 'unit', up: null, ids: new Set(), main });
  const inner = (kind, fn) => ({ kind, up: fn });
  const scope = (up, fn, extra = {}) => ({ up, fn, names: new Map(), ahead: new Map(), ...extra });
  const world = unit(true);
  const top = scope(null, world, { top: true });

  function idFor(name, fn, keep) {
    const u = unitOf(fn);
    if (keep) { u.ids.add(name); return name; }
    const plain = TAKEN.has(name) || busy(name) || name.startsWith('_fx') ? `v_${name}` : name;
    let id = plain;
    for (let n = 2; u.ids.has(id) || (u !== world && top.names.has(id)) || (u !== world && top.ahead.has(id)); n++) id = `${plain}__${n}`;
    u.ids.add(id);
    return id;
  }
  function declare(s, name, { fixed = false, keep = false } = {}) {
    let b = s.names.get(name);
    if (b) { b.sets++; b.fixed = fixed; return b; }
    b = s.ahead.get(name) ?? { name, id: idFor(name, s.fn, keep), fn: s.fn, sets: 0, captured: false, early: false, foreign: false, fixed, top: Boolean(s.top), keep, defs: 0 };
    b.fixed = fixed;
    s.ahead.delete(name);
    s.names.set(name, b);
    return b;
  }
  /** the variable that a name means here, or null. `write`: it is given a value */
  function look(name, s, fn, write, line) {
    // from inside a function value, what is made further down counts as well
    let far = false;
    for (let at = s, f = fn; at; at = at.up) {
      while (f !== at.fn && f) { if (f.kind === 'lambda') far = true; f = f.up; }
      f = at.fn;
      let b = at.names.get(name);
      if (!b && at.ahead.has(name) && (far || (at.top && unitOf(fn) !== world))) { b = at.ahead.get(name); if (far || write) b.early = true; }
      if (!b) continue;
      if (write && b.fixed) err(`Cannot reassign fixed variable '${name}'`, line);
      reach(b, fn, write, line);
      return b;
    }
    return null;
  }
  function reach(b, fn, write, line) {
    let through = false;
    let task = false;
    for (let f = fn; f && f !== b.fn; f = f.up) { if (f.kind === 'lambda') through = true; if (f.kind === 'task') task = true; }
    if (write && task && b.fn !== fn && (unitOf(fn) === unitOf(b.fn) || b.top)) err(`${b.name} belongs to the code outside this task, which has a copy of its own, so this change would be lost — keep it in shared(…), or let the task return it`, line);
    if (through) b.captured = true;
    if (write) { b.sets++; if (through || (b.top && unitOf(fn) !== world)) b.foreign = true; }
  }
  const use = (node, key, b, how) => refs.push({ node, key, b, how });

  // ── walking ─────────────────────────────────────────────────────────
  const declares = (n) => (n.decl ? (n.k === 'clsplit' ? n.names : [n.name]) : []);
  /** the names a list of statements makes itself, before any of them runs */
  function ahead(body, s) {
    for (const n of body) for (const name of declares(n)) if (!s.names.has(name) && !s.ahead.has(name)) s.ahead.set(name, { name, id: idFor(name, s.fn, false), fn: s.fn, sets: 0, captured: false, early: false, foreign: false, fixed: false, top: Boolean(s.top), keep: false, defs: 0 });
  }
  function block(body, up, fn, before = null) {
    if (!body) return;
    const s = scope(up, fn);
    before?.(s);
    ahead(body, s);
    body.forEach((n) => stmt(n, s, fn));
    hoist(body, s);
  }
  /** cells that a function value takes before they are made are there from the start of the block */
  function hoist(body, s) { refs.push({ hoist: body, scope: s }); }
  /** a name that a loop, a pattern or a parameter gives its value; `body` is where it can be used */
  function given(node, key, name, s, body, options) {
    const b = declare(s, name, options);
    b.given = true;
    use(node, key, b, 'given');
    if (body) refs.push({ enter: body, b });
    return b;
  }
  function binds(pat, s, body) {
    if (!pat) return;
    if (pat.k === 'bind') given(pat, 'name', pat.name, s, body);
    pat.args?.forEach((a) => binds(a, s, body));
    for (const key of ['e', 'from', 'to']) if (pat[key]) expr(pat[key], s, s.fn);
  }
  function form(q, s, body) {
    if (!q) return;
    if (q.f === 'name') { given(q, 'name', q.name, s, body); form(q.inner, s, body); }
    if (q.f === 'is') expr(q.e, s, s.fn);
    q.any?.forEach((x) => form(x, s, body));
    q.items?.forEach((x) => form(x, s, body));
    q.named?.forEach(([, x]) => form(x, s, body));
    q.cells?.forEach(([, x]) => form(x, s, body));
    if (q.rest) given(q, 'rest', q.rest, s, body);
  }

  function stmt(n, s, fn) {
    switch (n.k) {
      case 'set': {
        if (!n.decl) { expr(n.expr, s, fn); assign(n, 'name', n.name, s, fn, n.line); return; }
        // a function that has a name knows it itself
        if (n.named) { const b = declare(s, n.name); expr(n.expr, s, fn); if (b.captured) b.early = true; b.defs++; use(n, 'name', b, 'def'); return; }
        expr(n.expr, s, fn);
        const b = declare(s, n.name, { fixed: n.fixed });
        b.defs++;
        use(n, 'name', b, 'def');
        return;
      }
      case 'clsplit':
        expr(n.expr, s, fn);
        n.targets = n.names.map((name) => {
          const t = { k: 'set', name, line: n.line };
          if (n.decl) { const b = declare(s, name, { fixed: n.fixed }); b.defs++; use(t, 'name', b, 'def'); } else assign(t, 'name', name, s, fn, n.line);
          return t;
        });
        return;
      case 'clput': expr(n.target, s, fn); expr(n.idx, s, fn); expr(n.expr, s, fn); return;
      case 'clset': expr(n.target, s, fn); expr(n.expr, s, fn); return;
      case 'cldel': expr(n.target, s, fn); expr(n.idx, s, fn); return;
      case 'if': case 'while': {
        const body = n.k === 'if' ? n.then_ : n.body;
        const own = scope(s, fn);
        expr(n.cond, own, fn, body);
        block(body, own, fn);
        block(n.else_ ?? n.done, s, fn);
        return;
      }
      case 'foreach': {
        expr(n.iter, s, fn);
        const own = scope(s, fn);
        given(n, 'name', n.name, own, n.body);
        block(n.body, own, fn);
        block(n.done ?? n.none, s, fn);
        return;
      }
      case 'attempt':
        block(n.body, s, fn);
        for (const a of n.arms) {
          const own = scope(s, fn);
          a.pats?.forEach((q) => binds(q, own, a.body));
          if (a.name) given(a, 'name', a.name, own, a.body);
          block(a.body, own, fn);
        }
        block(n.well, s, fn);
        return;
      case 'clfinally': block(n.body, s, fn); block(n.last, s, fn); return;
      case 'match': matching(n, s, fn); return;
      case 'clmatch':
        expr(n.subject, s, fn);
        for (const a of n.arms) { const own = scope(s, fn); form(a.pat, own, a.body); expr(a.guard, own, fn); block(a.body, own, fn); }
        return;
      case 'letelse': expr(n.expr, s, fn); block(asList(n, 'other'), s, fn); binds(n.pat, s, null); return;
      case 'defer': { const list = asList(n, 'stmt'); block(list, s, fn); return; }
      case 'provide': n.layers.forEach((y) => y.args.forEach((a) => expr(a.e, s, fn))); block(n.body, s, fn); return;
      case 'together': expr(n.limit, s, fn); block(n.body, s, fn); return;
      case 'check': expr(n.limit, s, fn); return;
      case 'break': case 'continue': return;
      default: expr(n.expr, s, fn); expr(n.message, s, fn);
    }
  }
  /** one statement as a list of one, so that a cell can be made in front of it */
  const asList = (n, key) => { const list = Array.isArray(n[key]) ? n[key] : [n[key]]; refs.push({ single: n, key, list }); return list; };
  function matching(n, s, fn) {
    if (n.subject.k === 'first') n.subject.waits.forEach((w) => { expr(w.ms, s, fn); expr(w.value, s, fn); expr(w.ch, s, fn); }); else expr(n.subject, s, fn);
    for (const a of n.arms) {
      const own = scope(s, fn);
      // every side of | gives the same names
      a.pats.forEach((q) => binds(q, own, a.body));
      expr(a.guard, own, fn);
      block(a.body, own, fn);
    }
  }
  function assign(node, key, name, s, fn, line) {
    const b = look(name, s, fn, true, line);
    if (!b) err(`there is nothing called ${name} here yet — make it with \`forge ${name} be …\``, line);
    use(node, key, b, 'set');
  }

  function expr(n, s, fn, body = null) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach((x) => expr(x, s, fn, body)); return; }
    switch (n.k) {
      case 'ident': {
        const b = look(n.name, s, fn, false, n.line);
        if (b) use(n, 'name', b, 'read');
        else if (renamed.has(n.name)) n.name = renamed.get(n.name);
        else if (!known(n.name, unitOf(fn)) && !TYPES.has(n.name)) err(`there is nothing called ${n.name} here`, n.line);
        return;
      }
      case 'call': {
        n.args.forEach((a) => expr(a.e, s, fn));
        const b = look(n.name, s, fn, false, n.line);
        if (b) use(n, 'name', b, 'call');
        else if (renamed.has(n.name)) n.name = renamed.get(n.name);
        else if (!known(n.name, unitOf(fn))) err(`unknown function ${n.name}`, n.line);
        return;
      }
      case 'clnew': {
        n.args.forEach((a) => expr(a.e, s, fn));
        const b = look(n.name, s, fn, false, n.line);
        if (b) use(n, 'name', b, 'new');
        else if (!known(n.name, unitOf(fn))) err(`there is nothing called ${n.name} here`, n.line);
        return;
      }
      case 'mcall': expr(n.recv, s, fn); n.args.forEach((a) => expr(a.e, s, fn)); return;
      case 'clcall': expr(n.f, s, fn); n.args.forEach((a) => expr(a.e, s, fn)); return;
      case 'lambda': {
        const f = inner('lambda', fn);
        const own = scope(s, f);
        n.names = n.params = n.params.slice();
        const specs = n.specs ?? [];
        n.params.forEach((q, i) => given(n.names, i, q, own, n.body));
        specs.forEach((q) => expr(q.def, own, f));
        block(n.body, own, f);
        return;
      }
      case 'start': { const f = inner('task', fn); block(n.body, scope(s, f), f); return; }
      case 'race': case 'all': n.arms.forEach((a) => expr(a, s, inner('task', fn))); expr(n.limit, s, fn); return;
      case 'comp': {
        expr(n.iter, s, fn);
        const f = inner('lambda', fn);
        const own = scope(s, f);
        given(n, 'name', n.name, own, null);
        expr(n.where, own, f);
        expr(n.out, own, f);
        return;
      }
      case 'ispat': expr(n.x, s, fn); binds(n.pat, s, body); return;
      case 'matchx': matching(n, s, fn); return;
      case 'bin': expr(n.l, s, fn, body); expr(n.r, s, fn); return;
      case 'fstr': n.parts.forEach((q) => expr(q, s, fn)); return;
      case 'clshow': expr(n.e, s, fn); return;
      case 'list': n.items.forEach((x) => expr(x, s, fn)); return;
      case 'clstar': expr(n.e, s, fn); return;
      case 'tome': n.pairs.forEach((q) => { expr(q.key, s, fn); expr(q.val, s, fn); }); return;
      case 'move': expr(n.x, s, fn); return;
      default: for (const [k, v] of Object.entries(n)) if (v && typeof v === 'object' && !['type', 'pat', 'targs', 'of'].includes(k)) expr(v, s, fn);
    }
  }

  // ── the program ─────────────────────────────────────────────────────
  const DECLS = new Set(['record', 'choice', 'type', 'func', 'service', 'layer', 'bundle', 'model', 'test', 'trait', 'implement', 'essence', 'kind']);
  const main = program.filter((n) => n.cl && !DECLS.has(n.k));
  ahead(main, top);
  for (const n of program) if (n.cl && n.k === 'essence') n.fields.forEach((f) => expr(f.expr, top, world));
  main.forEach((n) => stmt(n, top, world));

  /** a function with parameters; `names`: what else it can use, always by that name */
  function func(f, names = [], above = top) {
    if (!f.body && !f.requires?.length) return;
    const u = unit();
    u.f = f;
    const own = scope(above, u);
    names.forEach((x) => { declare(own, x, { keep: true }).kept = true; });
    f.params.forEach((q) => { q.asked ??= q.name; given(q, 'name', q.name, own, f.body, { keep: q.name === 'self' }); });
    f.params.forEach((q) => expr(q.def, own, u));
    f.requires?.forEach((c) => expr(c.expr, own, u));
    const after = scope(own, u);
    if (f.ensures?.length) { declare(after, 'result', { keep: true }); f.ensures.forEach((c) => expr(c.expr, after, u)); }
    block(f.body, own, u);
  }
  const alone = (e, names = []) => { const u = unit(); const s = scope(top, u); names.forEach((x) => declare(s, x, { keep: true })); expr(e, s, u); };
  for (const n of program) {
    if (!n.cl) continue;
    if (n.k === 'func') func(n);
    if (n.k === 'trait' || n.k === 'implement' || n.k === 'kind') n.methods.forEach((m) => func(m));
    if (n.k === 'essence') n.methods.forEach((m) => func(m, ['super']));
    if (n.k === 'layer') {
      const own = [...n.params.map((q) => q.name), ...n.state.map((x) => x.name)];
      n.state.forEach((x) => alone(x.expr, n.params.map((q) => q.name)));
      n.state.forEach((x) => { x.decl = false; });
      n.ops.forEach((o) => func(o, own));
    }
    if (n.k === 'test') { const u = unit(); const s = scope(top, u); if (n.tape) declare(s, n.tape, { keep: true }); block(n.body, s, u); }
    if (n.k === 'model') {
      const names = [n.state];
      alone(n.start);
      n.rules.forEach((r) => alone(r.expr, names));
      if (n.ends) alone(n.ends.expr, names);
      n.wishes.forEach((w) => { alone(w.expr, names); alone(w.whenever, names); });
      n.actions.forEach((a) => { const u = unit(); const s = scope(top, u); declare(s, n.state, { keep: true }); expr(a.guard, s, u); block(a.body, s, u); });
    }
    if (n.k === 'record') n.fields.forEach((f) => alone(f.def));
    if (n.k === 'type') alone(n.where, ['it']);
  }

  // ── writing it down ─────────────────────────────────────────────────
  const isCell = (b) => !b.kept && !b.keep && (b.foreign || (b.captured && (b.sets > 0 || b.early)));
  const made = [];
  for (const r of refs) {
    if (r.single || r.hoist || r.enter) { made.push(r); continue; }
    const { node, key, b, how } = r;
    node[key] = b.id;
    if (!isCell(b)) continue;
    if (how === 'read') node.k = 'cell';
    if (how === 'call' || how === 'new') { const f = { k: 'cell', name: b.id, line: node.line }; if (how === 'call') { node.k = 'clcall'; node.f = f; } else node.f = f; }
    if (how === 'set') node.k = 'cellset';
    if (how === 'def') node.k = b.top || b.early || b.hoisted === true ? 'cellset' : 'celldef';
  }
  for (const r of made) {
    // a parameter or loop variable that is a cell gets its value put into one first
    if (r.enter && isCell(r.b) && !r.enter.some((x) => x.k === 'cellbox' && x.name === r.b.id)) r.enter.unshift({ k: 'cellbox', name: r.b.id, line: r.enter[0]?.line });
    if (r.hoist) for (const b of r.scope.names.values()) if (isCell(b) && b.early && !b.given) r.hoist.unshift({ k: 'celldef', name: b.id, expr: { k: 'lit', raw: 'nothing' }, line: r.hoist[0]?.line });
  }
  for (const r of made) if (r.single && (Array.isArray(r.single[r.key]) ? false : r.list.length > 1 || r.list[0] !== r.single[r.key])) r.single[r.key] = { k: 'if', cond: { k: 'lit', raw: 'true' }, then_: r.list, else_: null, line: r.single.line };
  const cells = [...top.names.values()].filter(isCell).map((b) => ({ k: 'celldef', name: b.id, expr: { k: 'lit', raw: 'nothing' }, cl: true, line: 0 }));
  return { first: cells, names: new Map([...top.names].map(([n, b]) => [n, b.id])) };
}
