// Ownership checks for extended sdev v2, all done before the program runs.
//
//   move x        gives x away; using x afterwards is an error
//   own p         a parameter that takes its value over: callers write `move`
//   view p        a parameter that is only lent: it cannot be changed or moved
//   set v to view x   v looks at x; once x is moved or changed, v cannot be used
//   once record   a value that must be handed on exactly once
//
// The walk follows the order statements run in. Branches are joined ("moved in
// one branch" counts as moved), loop bodies are walked twice so a move in one
// round is seen by the next, and nothing has to be annotated with lifetimes.

/** `calls` says which function each generic call and each method call turned out to be: node → { f, args } */
export function checkOwnership(f, { once, funcs, calls, err }) {
  const views = new Set(f.params.filter((q) => q.mode === 'view').map((q) => q.name));
  const isOnce = (t) => t?.t === 'name' && once.has(t.name);
  let inLoop = 0;

  // name → { moved: line | null, onceType, since, later, looksAt, dead }
  const start = new Map();
  for (const q of f.params) if (isOnce(q.type) && q.mode !== 'view') start.set(q.name, { onceType: q.type.name, line: q.line });

  const clone = (st) => (st ? new Map([...st].map(([k, v]) => [k, { ...v }])) : null);
  /** two ways of reaching one point; null means that way never gets there */
  function join(a, b, line) {
    if (!a) return b;
    if (!b) return a;
    const out = new Map();
    for (const k of new Set([...a.keys(), ...b.keys()])) {
      const x = a.get(k) ?? {};
      const y = b.get(k) ?? {};
      const oneSided = (x.onceType && y.onceType) && Boolean(x.moved) !== Boolean(y.moved);
      if (oneSided && !x.later && !y.later) err(`${k} is used up on one path but not on the other — it holds a ${x.onceType}, which must be handed on exactly once`, line);
      out.set(k, { ...x, ...y, moved: x.moved ?? y.moved, dead: x.dead ?? y.dead, looksAt: x.looksAt ?? y.looksAt, onceType: x.onceType ?? y.onceType });
    }
    return out;
  }

  function onceTypeOf(e, st) {
    if (!e) return null;
    if (e.k === 'call' || e.k === 'mcall') {
      if (e.k === 'call' && once.has(e.name)) return e.name;
      const r = (calls.get(e)?.f ?? funcs.get(e.name))?.returns;
      return isOnce(r) ? r.name : null;
    }
    if (e.k === 'move') return st.get(e.x.name)?.onceType ?? null;
    if (e.k === 'try' || e.k === 'dbg') return onceTypeOf(e.x ?? e.expr, st);
    if (e.k === 'orelse') return onceTypeOf(e.l, st);
    return null;
  }

  function touch(name, line, st) {
    const v = st.get(name);
    if (!v) return;
    if (v.moved) err(`${name} was moved away on line ${v.moved} and cannot be used again`, line);
    if (v.dead) err(`${name} looks at ${v.looksAt}, which was ${v.dead.how} on line ${v.dead.line}`, line);
  }
  function invalidate(name, how, line, st) {
    for (const [k, v] of st) if (v.looksAt === name && k !== name) v.dead = { how, line };
  }
  function move(name, line, st, later = false) {
    if (views.has(name)) err(`${name} is only lent to ${f.name}, so it cannot be moved`, line);
    touch(name, line, st);
    const v = st.get(name) ?? {};
    if (v.later) err(`${name} is already handed on by defer on line ${v.later}`, line);
    if (later) { st.set(name, { ...v, later: line }); return; }
    invalidate(name, 'moved away', line, st);
    st.set(name, { ...v, moved: line });
  }
  function change(name, line, st) {
    if (views.has(name)) err(`${name} is only lent to ${f.name}, so it cannot be changed`, line);
    touch(name, line, st);
    if (st.get(name)?.looksAt) err(`${name} only looks at ${st.get(name).looksAt}, so it cannot be changed`, line);
    invalidate(name, 'changed', line, st);
  }

  function E(e, st, later = false, line0 = f.line) {
    if (!e || typeof e !== 'object') return;
    if (Array.isArray(e)) { e.forEach((x) => E(x, st, later, line0)); return; }
    const line = e.line ?? line0;
    if (e.k === 'move') { move(e.x.name, line, st, later); return; }
    if (e.k === 'ident') { touch(e.name, line, st); return; }
    if (e.k === 'lambda') {
      const inside = new Set(e.params);
      const walk = (x) => {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) { x.forEach(walk); return; }
        if (x.k === 'move') err('a function value can run more than once, so it cannot move something from outside', x.line ?? line);
        if (x.k === 'ident' && !inside.has(x.name)) touch(x.name, x.line ?? line, st);
        for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') walk(v);
      };
      walk(e.body);
      return;
    }
    if (e.k === 'start') { task(e, st, line, later); return; }
    if (e.k === 'call' || calls.has(e)) {
      const known = calls.get(e);
      const g = known?.f ?? funcs.get(e.name);
      const called = e.name ?? e.m;
      const args = known ? known.args.map((x) => ({ e: x })) : e.args;
      args.forEach((a, i) => {
        const q = g?.params[i];
        const owns = q && (q.mode === 'own' || (isOnce(q.type) && q.mode !== 'view'));
        // `x.close()` hands x on by itself when close takes `own self`
        if (owns && a.e.k === 'ident' && a.e === e.recv) { move(a.e.name, line, st, later); return; }
        if (owns && a.e.k === 'ident') err(`${called} takes ${q.name} over — write \`move ${a.e.name}\``, line);
        if (owns && a.e.k === 'view') err(`${called} takes ${q.name} over, so it cannot be given a view`, line);
        if (a.e.k === 'move' && q && !owns) err(`${called} does not take ${q.name} over — leave out \`move\`, or write \`own ${q.name}\` in ${called}`, line);
        if (q && !q.mode && a.e.k === 'ident' && (views.has(a.e.name) || st.get(a.e.name)?.looksAt) && changes(g, q.name)) err(`${called} changes ${q.name}, but ${a.e.name} is only lent here`, line);
        E(a.e, st, later, line);
        if (q && a.e.k === 'ident' && !q.mode && changes(g, q.name)) invalidate(a.e.name, `changed by ${called}`, line, st);
      });
      return;
    }
    for (const [k, v] of Object.entries(e)) if (k !== 'type' && k !== 'pat' && v && typeof v === 'object') E(v, st, later, line);
  }

  /** a task takes over what it moves; everything else it reads is its own copy */
  function task(e, st, line, later) {
    const moved = new Set();
    const read = new Set();
    const own = new Set();
    const walk = (x) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (x.k === 'set' || x.k === 'foreach') own.add(x.name);
      if (x.k === 'bind') own.add(x.name);
      if (x.k === 'move' && x.x.k === 'ident') { moved.add(x.x.name); return; }
      if (x.k === 'ident') read.add(x.name);
      for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') walk(v);
    };
    walk(e.body);
    const inside = new Map();
    for (const n of read) if (!moved.has(n) && !own.has(n)) touch(n, line, st);
    for (const n of moved) {
      if (own.has(n)) continue;
      const v = st.get(n);
      move(n, line, st, later);
      if (v?.onceType) inside.set(n, { onceType: v.onceType, line });
    }
    const end = block(e.body, inside);
    if (end) leave(end, line);
  }

  const changing = new Map();
  /** does function g change what its parameter refers to (directly or through a call)? */
  function changes(g, name) {
    const key = `${g.id ?? g.name}/${name}`;
    if (changing.has(key)) return changing.get(key);
    changing.set(key, false);
    let hit = false;
    const walk = (x) => {
      if (hit || !x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if ((x.k === 'setIndex' || x.k === 'setField') && x.name === name) hit = true;
      if (x.k === 'call') { const h = funcs.get(x.name); x.args.forEach((a, i) => { if (h?.params[i] && a.e.k === 'ident' && a.e.name === name && changes(h, h.params[i].name)) hit = true; }); }
      for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') walk(v);
    };
    walk(g.body ?? []);
    changing.set(key, hit);
    return hit;
  }

  function leave(st, line) {
    for (const [k, v] of st) if (v.onceType && !v.moved && !v.later) err(`${k} still holds a ${v.onceType} here — hand it on with \`move ${k}\` before leaving`, line);
  }

  function assign(name, e, st, line) {
    if (e.k === 'matchx') { match(e, st, line); st.delete(name); return; }
    E(e, st, false, line);
    const old = st.get(name);
    if (old?.onceType && !old.moved) err(`${name} still holds a ${old.onceType} here — hand it on with \`move ${name}\` first`, line);
    invalidate(name, 'replaced', line, st);
    const t = onceTypeOf(e, st);
    if (e.k === 'view' && e.x.k === 'ident') st.set(name, { looksAt: e.x.name });
    else if (t) st.set(name, { onceType: t, line });
    else st.delete(name);
  }

  function match(m, st, line) {
    E(m.subject, st, false, line);
    let out = null;
    for (const a of m.arms) {
      const s = clone(st);
      E(a.guard, s, false, a.line);
      out = join(out, block(a.body, s), a.line);
    }
    if (out) { st.clear(); for (const [k, v] of out) st.set(k, v); return st; }
    return null;
  }

  /** walks statements; returns the state after them, or null when they always leave */
  function block(body, st) {
    let s = st;
    for (const x of body) { if (!s) return null; s = stmt(x, s); }
    return s;
  }
  function stmt(s, st) {
    const l = s.line;
    switch (s.k) {
      case 'set': assign(s.name, s.expr, st, l); return st;
      case 'letelse': E(s.expr, st, false, l); stmt(s.other, clone(st)); return st;
      case 'setField': case 'setIndex': E(s.idx, st, false, l); E(s.expr, st, false, l); change(s.name, l, st); return st;
      case 'if': {
        E(s.cond, st, false, l);
        const a = block(s.then_, clone(st));
        const b = s.else_ ? block(s.else_, clone(st)) : clone(st);
        return join(a, b, l);
      }
      case 'while': case 'foreach': {
        E(s.cond ?? s.iter, st, false, l);
        inLoop++;
        let a = clone(st);
        if (s.k === 'foreach') a.delete(s.name);
        a = block(s.body, a);
        if (a) { E(s.cond, a, false, l); block(s.body, clone(a)); }
        inLoop--;
        const after = join(st, a, l);
        return s.none ? join(block(s.none, clone(st)), after, l) : after;
      }
      case 'attempt': {
        const before = clone(st);
        const a = block(s.body, st);
        let out = a;
        for (const arm of s.arms) out = join(out, block(arm.body, join(clone(before), clone(a), l)), l);
        return out;
      }
      case 'together': E(s.limit, st, false, l); return block(s.body, st);
      case 'provide': s.layers.forEach((x) => x.args.forEach((a) => E(a.e, st, false, l))); return block(s.body, st);
      case 'match': return match(s, st, l);
      case 'return': {
        if (s.expr?.k === 'matchx') match(s.expr, st, l);
        else if (s.expr?.k === 'ident' && st.get(s.expr.name)?.onceType) move(s.expr.name, l, st);
        else E(s.expr, st, false, l);
        if (s.expr?.k === 'ident' && st.get(s.expr.name)?.looksAt && !f.returnsView) {
          const src = st.get(s.expr.name).looksAt;
          if (!f.params.some((q) => q.name === src)) err(`${s.expr.name} looks at ${src}, which ends with ${f.name} — return ${src} itself`, l);
        }
        leave(st, l);
        return null;
      }
      case 'fail': case 'throw': E(s.expr, st, false, l); return null;
      case 'break': case 'continue': return null;
      case 'defer': E(s.stmt.expr ?? s.stmt, st, !s.onError, l); return st;
      case 'exprStmt': {
        if (s.expr.k === 'hole') return null; // a gap: the program stops here
        E(s.expr, st, false, l);
        const t = onceTypeOf(s.expr, st);
        if (t) err(`this makes a ${t} that is never used — keep it with \`set\` and hand it on`, l);
        return st;
      }
      default: E(s.expr, st, false, l); return st;
    }
  }

  const end = block(f.body ?? [], start);
  if (end) leave(end, f.body?.[f.body.length - 1]?.line ?? f.line);
}
