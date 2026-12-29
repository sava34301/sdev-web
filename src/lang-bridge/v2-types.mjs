// Shared scope/type-collection helpers used by both the bytecode oracle and native backend.

export function collectSets(body, locals, foreachNames) {
  for (const s of body) {
    // Only plain `set x to v` introduces a new binding; indexed writes mutate an existing binding.
    if (s.k === 'set' && !locals.has(s.name)) locals.set(s.name, locals.size);
    if (s.k === 'if') { collectSets(s.then_, locals, foreachNames); if (s.else_) collectSets(s.else_, locals, foreachNames); }
    if (s.k === 'while') collectSets(s.body, locals, foreachNames);
    if (s.k === 'attempt') {
      collectSets(s.body, locals, foreachNames);
      if (s.errName && !locals.has(s.errName)) locals.set(s.errName, locals.size);
      collectSets(s.rescue_, locals, foreachNames);
    }
    if (s.k === 'foreach') {
      for (const n of foreachNames(s)) {
        if (!locals.has(n)) locals.set(n, locals.size);
      }
      collectSets(s.body, locals, foreachNames);
    }
  }
}

// Program-wide names whose list or tome may be changed under another name:
// handed to a function that changes that parameter, kept in a second name,
// returned, captured, put into another value and so on. What such a list or
// tome holds cannot be told from the assignments to the name itself. Reading
// an item, `for each`, and calls to built-ins and to functions that only read
// their parameter are harmless.
//
// `isUser(name)` says whether `name(...)` calls a user function. The
// self-hosted compiler finds the same names while it walks the tokens
// (`note_escape` in lang/compiler/codegen.sdev).
export function namesChangedElsewhere(funcs, main, isUser) {
  const byName = new Map(funcs.map((f) => [f.name, f]));
  const changedParams = new Set();   // `function parameter-index`
  const changed = new Set();
  let grew = true;
  const localsOf = (names, body) => {
    const m = new Map();
    names.forEach((n) => { if (!m.has(n)) m.set(n, m.size); });
    collectSets(body, m, (s) => [s.name]);
    return m;
  };
  // scope: { locals, fn } — null locals at the top level, fn only directly
  // inside a function, where its first locals are the parameters.
  const mark = (name, scope) => {
    if (!scope.locals || !scope.locals.has(name)) { changed.add(name); return; }
    const i = scope.locals.get(name);
    if (!scope.fn || i >= scope.fn.params.length) return;
    const key = `${scope.fn.name} ${i}`;
    if (!changedParams.has(key)) { changedParams.add(key); grew = true; }
  };
  const walk = (x, scope) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (const y of x) walk(y, scope); return; }
    const lone = (e) => e && e.k === 'ident';
    switch (x.k) {
      case 'ident': mark(x.name, scope); return;
      case 'lambda':
        for (const c of x.caps) mark(c, scope);
        walk(x.body, { locals: localsOf([...x.params, ...x.caps], x.body), fn: null });
        return;
      case 'index': if (!lone(x.target)) walk(x.target, scope); walk(x.idx, scope); return;
      case 'field': if (!lone(x.target)) walk(x.target, scope); return;
      case 'mcall': if (typeof x.recv === 'string') mark(x.recv, scope); walk(x.args, scope); return;
      case 'callv': walk(x.args, scope); if (!lone(x.target)) walk(x.target, scope); return;
      case 'foreach': if (!lone(x.iter)) walk(x.iter, scope); walk(x.body, scope); return;
      case 'setIndex': case 'setField':
        if (scope.locals && scope.locals.has(x.name)) mark(x.name, scope);
        walk(x.idx, scope); walk(x.expr, scope);
        return;
      case 'call':
        x.args.forEach((a, i) => {
          if (!lone(a)) { walk(a, scope); return; }
          const reads = isUser(x.name) ? !changedParams.has(`${x.name} ${i}`) || i >= (byName.get(x.name)?.params.length ?? 0) : x.name !== '_task';
          if (!reads) mark(a.name, scope);
        });
        return;
    }
    for (const [key, v] of Object.entries(x)) if (key !== 'k' && v && typeof v === 'object') walk(v, scope);
  };
  while (grew) {
    grew = false;
    walk(main, { locals: null, fn: null });
    for (const f of funcs) walk(f.body, { locals: localsOf(f.params, f.body), fn: f });
  }
  return changed;
}

export function resolveMethodReturnType(classes, getFnType, key) {
  if (!classes) return 'int';
  for (const ms of classes.values()) {
    for (const mm of ms) {
      if (mm.key !== key) continue;
      const t = getFnType(mm.fn);
      if (t && t !== 'int') return t;
    }
  }
  return 'int';
}
