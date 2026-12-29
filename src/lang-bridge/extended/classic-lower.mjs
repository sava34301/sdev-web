// What `lower.mjs` prints for classic code (see classic.mjs and lang/stdlib/v2/classic.sdev).
//
// In classic code a value without a type is a classic value: one cell that knows its own kind.
// Its type here is `dyn`: `{ t: 'dyn' }`, with `of` when it was declared as a list of something
// and `is` for `list` and `tome`. Records, cases, channels, tasks and whatever was declared
// `number`, `text` … keep their v2 types. Where the two meet, `toDyn` and `fromDyn` change one
// into the other; the second one looks at the value while the program runs.

/** `L`: what lower.mjs lends */
export function classicLowering(L) {
  const { DYN, NUM, FLOAT, TEXT, TRUTH, ANY, err, soft, base, typed, emit, tmp, X, T, coerce, closure, typeName, types, cases, funcs, traits, services, globals, essences, derived, extra, quote } = L;
  const isDyn = (t) => base(t).t === 'dyn';
  const SCALAR = new Set(['number', 'float', 'text', 'truth']);
  const scalar = (t) => SCALAR.has(base(t).t);

  // ── types as small numbers ──────────────────────────────────────────
  let ids = new Map();
  const idOf = (t) => { const k = L.typeId(base(t)); if (!ids.has(k)) ids.set(k, ids.size + 1); return ids.get(k); };
  /** one function per type, made when it is needed */
  const once = (key, build) => { if (!derived.has(key)) { derived.set(key, true); const out = []; extra.push(out); build((x) => out.push(...String(x).split('\n'))); } return key; };

  // ── from one kind of value to the other ─────────────────────────────
  function toDyn(code, t, line) {
    const b = base(t);
    switch (b.t) {
      case 'dyn': return code;
      case 'number': return `_fx_dy_int(${code})`;
      case 'float': return `_fx_dy_float(${code})`;
      case 'text': return `_fx_dy_text(${code})`;
      case 'truth': return `_fx_dy_truth(${code})`;
      case 'list': return isDyn(b.of) ? `_fx_dy_list(${code})` : `_fx_dy_typed_list(${code}, ref ${change(b.of, line)}, ${idOf(b.of)})`;
      case 'fn': return `${wrapped(b, line)}(${code})`;
      case 'any': case 'tome': case 'report':
        soft('cannot tell what this value is, so classic code cannot use it — give it a type', line);
        return '0';
      default: return `_fx_dy_thing(${code}, ref ${does(b, line)}, ${idOf(b)})`;
    }
  }
  /** the v2 value of type `t`; the program stops with a message when it is something else */
  function fromDyn(code, t, what, line) {
    const b = base(t);
    const w = quote(what);
    switch (b.t) {
      case 'dyn': case 'any': return code;
      case 'number': return typed(`_fx_dy_to_number(${code}, ${w})`, NUM);
      case 'float': return `_fx_dy_to_decimal(${code}, ${w})`;
      case 'text': return `_fx_dy_to_text(${code}, ${w})`;
      case 'truth': return `_fx_dy_to_truth(${code}, ${w})`;
      case 'list': return isDyn(b.of) ? `_fx_dy_items(${code})` : `_fx_dy_to_list(${code}, ref ${change(b.of, line)}, ${idOf(b.of)}, ${quote(typeName(b))}, ${w})`;
      case 'fn': return `${unwrapped(b, line)}(${code})`;
      case 'maybe': return `${toMaybe(b, line)}(${code}, ${w})`;
      case 'tome': case 'report': soft(`cannot turn a value without a type into ${typeName(b)}`, line); return '0';
      default: return `_fx_dy_to_thing(${code}, ${idOf(b)}, ${quote(typeName(b))}, ${w})`;
    }
  }
  /** change(0, x) → classic, change(1, v) → v2, change(2, x) → a copy */
  const change = (t, line) => once(`_ty_change_${L.typeKey(t)}`, (w) => {
    w(`to _ty_change_${L.typeKey(t)} with how x`);
    w('if how is 0'); w(`return ${toDyn(typed('x', t), t, line)}`); w('end');
    w('if how is 1'); w(`return ${fromDyn('x', t, 'this item', line)}`); w('end');
    w(`return ${L.copyable(t) ? L.copyCode('x', t, line) : 'x'}`); w('end');
  });
  const toMaybe = (t, line) => once(`_ty_to_${L.typeKey(t)}`, (w) => {
    w(`to _ty_to_${L.typeKey(t)} with v what`);
    w('set inside to _fx_dy_open(v)');
    w('if inside is 8'); w(`_fx_dy_wrong(what, ${quote(typeName(t))}, v)`); w('end');
    w('if inside is 6'); w('return { "tag": "None" }'); w('end');
    w(`return _fx_value({ "tag": "Some", "val": ${fromDyn('inside', t.of, 'this value', line)} })`); w('end');
  });
  /** a v2 function value as a classic one */
  const wrapped = (t, line) => once(`_ty_fun_${L.typeKey(t)}`, (w) => {
    if (!t.args) { soft('cannot tell what this function takes — give it a type', line); w(`to _ty_fun_${L.typeKey(t)} with f`); w('return 0'); w('end'); return; }
    const ps = t.args.map((_, i) => `a${i}`);
    w(`to _ty_fun_${L.typeKey(t)} with f`);
    w(`return _fx_dy_fun(make${ps.length ? ` with ${ps.join(' ')}` : ''} capture f`);
    w(`return ${toDyn(typed(`call f(${ps.map((p, i) => fromDyn(p, t.args[i], `value ${i + 1}`, line)).join(', ')})`, t.ret), t.ret.t === 'any' ? DYN : t.ret, line)}`);
    w(`end, ${ps.length}, 0)`); w('end');
  });
  const unwrapped = (t, line) => once(`_ty_plain_${L.typeKey(t)}`, (w) => {
    const ps = (t.args ?? []).map((_, i) => `a${i}`);
    w(`to _ty_plain_${L.typeKey(t)} with f`);
    if (!t.args) { soft('cannot tell what this function takes — give it a type', line); w('return 0'); w('end'); return; }
    w(`return make${ps.length ? ` with ${ps.join(' ')}` : ''} capture f`);
    w(`return ${fromDyn(`_fx_dy_call(f, [${ps.map((p, i) => toDyn(typed(p, t.args[i]), t.args[i], line)).join(', ')}])`, t.ret, 'what this function returns', line)}`);
    w('end'); w('end');
  });
  /** everything classic code can ask of a v2 value; the numbers are explained in classic.sdev */
  function does(t, line) {
    const key = `_ty_does_${L.typeKey(t)}`;
    return once(key, (w) => {
      const name = quote(typeName(t));
      const part = (n, f) => { const keep = []; try { f((x) => keep.push(x)); } catch (e) { if (e?.name !== 'SdevError' && !e?.line) throw e; return; } w(`if what is ${n}`); keep.forEach(w); w('end'); };
      w(`to ${key} with what v a b`);
      part(0, (p) => p(`return ${L.canShow(t) ? L.showExpr('v', t, line) : quote(`${typeName(t)}(…)`)}`));
      part(1, (p) => p(`return ${t.t !== 'dynref' && L.can(t, 'eq') ? L.eqExpr('v', 'a', t, line) : 'v is a'}`));
      part(5, (p) => p(`return ${name}`));
      part(6, (p) => p(`return ${L.copyable(t) ? L.copyCode('v', t, line) : 'v'}`));
      if (t.t !== 'dynref' && L.can(t, 'order')) part(7, (p) => p(`return ${L.cmpExpr('v', 'a', t, line)}`));
      if (t.t !== 'dynref' && L.can(t, 'json')) part(8, (p) => p(`return ${L.writeExpr('v', t, line)}`));
      if (t.t === 'maybe') part(10, (p) => { p('if v["tag"] is "None"'); p('return 6'); p('end'); p(`return ${toDyn(typed('v["val"]', t.of), t.of, line)}`); });
      else part(10, (p) => p('return 8'));
      const d = t.t === 'name' ? types.get(t.name) : null;
      w('set n to _fx_text(a)');
      if (d?.k === 'record') for (const f of d.fields) {
        w(`if n is "${f.name}"`);
        w('if what is 2'); w(`return ${toDyn(typed(`v["${f.name}"]`, f.type), f.type, line)}`); w('end');
        w('if what is 3'); w(`set v["${f.name}"] to ${L.wrapRefined(fromDyn('b', f.type, `${d.name}.${f.name}`, line), f.type)}`); w('return 0'); w('end');
        w('end');
      }
      w('if what is 4');
      for (const [m, code, ret, count] of methodsOf(t, line)) {
        w(`if n is "${m}"`);
        w(`if length(b) is not ${count}`); w(`throw "${m}: expected ${count} args, got " + str(length(b))`); w('end');
        if (ret) w(`return ${toDyn(code, ret, line)}`); else { w(code); w('return 0'); }
        w('end');
      }
      w(`throw ${quote(`${typeName(t)} has no method called `)} + n`);
      w('end');
      w(`throw ${quote(`${typeName(t)} has no field called `)} + n`);
      w('return 0');
      w('end');
    });
  }
  /** [name, code, what it gives, how many values] for `value.name(…)`; the values are in the list b */
  function methodsOf(t, line) {
    const arg = (i, type, what) => fromDyn(`b[${i}]`, type, what, line);
    const out = [];
    if (t.t in L.HANDLES) {
      const copy = (code) => (L.copyable(t.of) ? L.copyCode(code, t.of, line) : code);
      const item = (m) => copy(arg(0, t.of, `what ${m} is given`));
      if (t.t === 'channel') out.push(['send', `_fx_send(v, ${item('send')})`, null, 0 + 1], ['try_send', `_fx_try_send(v, ${item('try_send')})`, TRUTH, 1], ['receive', '_fx_receive(v, 1)', { t: 'maybe', of: t.of }, 0], ['try_receive', '_fx_receive(v, 0)', { t: 'maybe', of: t.of }, 0], ['close', '_fx_close(v)', null, 0], ['waiting', '_fx_waiting_in(v)', NUM, 0], ['closed', '_fx_is_closed(v)', TRUTH, 0]);
      if (t.t === 'task') out.push(['join', typed('_fx_join(v)', t.of), t.of, 0], ['cancel', '_fx_cancel(v)', null, 0], ['done', '_fx_ended(v)', TRUTH, 0]);
      if (t.t === 'shared') {
        const copier = L.copier(t.of, line);
        const fn = (ret) => fromDyn('b[0]', { t: 'fn', args: [t.of], ret }, 'the function', line);
        out.push(['get', typed(`_fx_shared_get(v, ${copier})`, t.of), t.of, 0], ['set', `_fx_shared_set(v, ${item('set')})`, null, 1], ['change', typed(`_fx_shared_change(v, ${fn(t.of)}, ${copier})`, t.of), t.of, 1], ['wait_for', typed(`_fx_shared_wait(v, ${fn(TRUTH)}, ${copier})`, t.of), t.of, 1]);
      }
      return out;
    }
    for (const d of traits.values()) {
      if (d.builtin || !L.can(t, d.name)) continue;
      const hit = t.t === 'dynref' ? null : L.findImpl(t, d.name);
      if (!hit && t.t !== 'dynref') continue;
      for (const m of d.methods) {
        if (!L.hasSelf(m) || out.some((x) => x[0] === m.name)) continue;
        let f;
        if (t.t === 'dynref') { f = { id: L.dispatcher(t.name, m), params: m.params, returns: m.returns }; } else {
          const own = hit.impl.methods.find((x) => x.name === m.name);
          if ((own ?? m).tparams?.length) continue;
          f = L.filled(own ?? m, own ? hit.env : L.traitEnv(d, hit.self), `_tr_${d.name}_${L.typeKey(hit.self)}_${m.name}`);
        }
        out.push([m.name, typed(`${f.id}(${['v', ...f.params.slice(1).map((q, i) => arg(i, q.type, `${m.name}: ${q.name}`))].join(', ')})`, f.returns ?? DYN), f.returns ?? DYN, f.params.length - 1]);
      }
    }
    return out;
  }

  // ── types ───────────────────────────────────────────────────────────
  /** what a variable holds that is given a value of this type: plain values become classic ones */
  function landed(t) {
    const b = base(t);
    if (b.t === 'list') return isDyn(b.of) || scalar(b.of) ? DYN : { t: 'dyn', of: b.of };
    if (b.t === 'dyn') return b;
    // a type of the program's own over a plain one stays, where it can do something the plain one cannot
    if (scalar(b) && b !== t && L.hasOwnMethods(t)) return t;
    return scalar(b) || b.t === 'any' || b.t === 'tome' ? DYN : t;
  }
  /** `anything` has no place in classic code: what is not known is a classic value */
  const sure = (t) => (t.t === 'any' ? DYN : t.of && t.t !== 'dyn' ? { ...t, of: sure(t.of) } : t);
  const FEATURES = new Set(['to_json', 'from_json', 'from_args', 'default_of', 'explore', 'exact', 'clamped', 'wrapped', 'shared', 'map_together', 'one_by_one', 'discard', 'task_time', 'cores']);
  const isVar = (n, ctx) => ctx.vars.has(n) || ctx.subst.has(n) || (globals.has(n) && !funcs.has(n));
  /** v1's function of this name, unless the program has its own */
  const builtin = (n) => (!funcs.has(n) && funcs.has(`_cl_${n}`) ? `_cl_${n}` : null);
  const CONSTANTS = { __proto__: null, PI: Math.PI, TAU: Math.PI * 2, E: Math.E, INFINITY: Infinity, NAN: NaN };
  const structured = (e, ctx) => { const t = base(T(e, ctx)); return !['dyn', 'any'].includes(t.t) && !scalar(t); };

  /** the type of an expression in classic code; undefined: the same as in v2 */
  function type(e, ctx, want) {
    switch (e.k) {
      case 'clslice': return T(e.x, ctx).is === 'list' ? { t: 'dyn', is: 'list' } : DYN;
      case 'num': case 'str': case 'lit': case 'tome': case 'clnew': case 'clcall': case 'raw': return e.t ?? DYN;
      case 'clvia': return DYN;
      case 'fstr': case 'clshow': return TEXT;
      case 'clcond': return TRUTH;
      case 'hole': return want && !['any', 'dyn'].includes(base(want).t) ? want : e.hint && !['any', 'dyn'].includes(base(e.hint).t) ? e.hint : DYN;
      case 'cell': return cellType(e.name, ctx);
      case 'ident':
        if (isVar(e.name, ctx)) return undefined;
        if (e.name in CONSTANTS && !funcs.has(e.name)) return DYN;
        if (essences.has(e.name) || builtin(e.name)) return DYN;
        if (cases.has(e.name) && !cases.get(e.name).fields.length) return sure(L.plainT(e, ctx, want));
        return undefined;
      case 'un': return e.op === 'not' ? TRUTH : DYN;
      case 'bin': {
        if (['is', 'is not', '<', '>', '<=', '>=', 'in', 'same'].includes(e.op)) return TRUTH;
        const [a, b] = [T(e.l, ctx), T(e.r, ctx)].map(base);
        if (e.op === 'and' || e.op === 'or') return a.t === 'truth' && b.t === 'truth' ? TRUTH : DYN;
        if (e.op === '+' && [[e.l, a], [e.r, b]].some(([x, t]) => x.k === 'str' || t.t === 'text') && ![a, b].some((t) => t.t === 'dyn' && t.own)) return TEXT;
        if ((L.isParam(a) || L.isParam(b)) && a.t !== 'dyn' && b.t !== 'dyn') return undefined;
        return DYN;
      }
      case 'orelse': {
        const l = base(T(e.l, ctx));
        const a = l.t === 'maybe' ? l.of : l;
        const b = T(e.r, ctx);
        return !isDyn(a) && !scalar(a) && a.t !== 'any' && L.typeId(base(a)) === L.typeId(base(b)) ? a : DYN;
      }
      case 'ifx': { const [a, b] = [T(e.a, ctx, want), T(e.b, ctx, want)]; return !isDyn(a) && !scalar(a) && L.typeId(base(a)) === L.typeId(base(b)) ? a : DYN; }
      case 'lambda': {
        const w = want ? base(want) : ANY;
        if (w.t !== 'fn') return DYN;
        const args = w.args ?? e.params.map(() => DYN);
        return { t: 'fn', args, ret: w.ret.t === 'any' ? gives(e, args, ctx) : w.ret };
      }
      case 'list': {
        // [Dog(…), Dog(…)] is a list of Dog as long as nobody puts something else into it
        const [first, ...more] = e.items.map((x) => (x.k === 'clstar' ? DYN : T(x, ctx)));
        return first && !isDyn(first) && !scalar(first) && !['list', 'fn', 'any'].includes(base(first).t) && more.every((x) => L.typeId(base(x)) === L.typeId(base(first))) ? { t: 'dyn', of: first } : DYN;
      }
      case 'comp': return { t: 'list', of: DYN };
      case 'slice': { const t = base(T(e.x, ctx)); return t.t === 'dyn' ? t : scalar(t) || t.t === 'list' ? DYN : undefined; }
      case 'index': { const t = base(T(e.target, ctx)); return t.t === 'dyn' || t.t === 'list' ? t.of ?? DYN : DYN; }
      case 'field': { const t = base(T(e.target, ctx)); return t.t === 'name' && types.get(t.name).k === 'record' || t.t === 'report' ? undefined : DYN; }
      case 'call': {
        const n = e.name;
        if (n.startsWith('_fx_dy_')) return OWN[n]?.[1] ?? DYN;
        if (isVar(n, ctx)) { const t = base(T({ k: 'ident', name: n }, ctx)); return t.t === 'fn' ? sure(t.ret) : DYN; }
        if (makes(n)) return sure(L.plainT(e, ctx, want));
        if (funcs.has(n)) { const t = funcs.get(n).tparams ? L.plainT(e, ctx, want) : funcs.get(n).returns; return t ?? undefined; }
        if (FEATURES.has(n) || (n === 'hash' && e.args.length === 1 && structured(e.args[0].e, ctx))) {
          if (n === 'map_together') { const f = e.args[1]?.e; const t = f && f.k !== 'lambda' ? base(T(f, ctx)) : null; return { t: 'list', of: t?.t === 'fn' ? sure(t.ret) : DYN }; }
          return SUMS.has(n) ? compares(e.args[0]?.e) ? TRUTH : NUM : undefined;
        }
        const b = builtin(n);
        return b ? funcs.get(b).returns ?? DYN : DYN;
      }
      case 'mcall': {
        const r = e.recv.k === 'ident' && !isVar(e.recv.name, ctx) ? e.recv.name : null;
        if (e.recv.k === 'ident' && e.recv.name === ctx.tape) return e.m === 'one_of' ? DYN : undefined;
        if (r && (services.has(r) || traits.has(r) || types.has(r) || L.isTemplate(r) || ctx.tenv.has(r) || ['number', 'decimal', 'text', 'truth'].includes(r))) return undefined;
        const t = base(seenAs(e.recv, ctx));
        if (t.t in L.HANDLES) return undefined;
        if (t.t === 'name' || t.t === 'dynref' || L.offers(t, e.m).length || L.offers(seenAs(e.recv, ctx), e.m).length) return undefined;
        return DYN;
      }
      default: return undefined;
    }
  }
  /** what a function value gives whose type nobody asked for */
  function gives(e, args, ctx) {
    if (e.body.length !== 1 || e.body[0].k !== 'return' || !e.body[0].expr || e.body[0].expr.k === 'matchx') return DYN;
    const c = L.inner(ctx);
    e.params.forEach((n, i) => { c.vars.set(n, args[i].t === 'any' ? DYN : args[i]); c.subst.delete(n); });
    return sure(T(e.body[0].expr, c));
  }
  /** the type of a value as v2 would see it, as far as it is written out */
  function closer(e, ctx, want) {
    if (e.k !== 'list' || !e.items.length) return seems(e, ctx).t === 'dyn' ? T(e, ctx, want) : seems(e, ctx);
    const [first, ...more] = e.items.map((x) => closer(x, ctx));
    return !isDyn(first) && more.every((x) => L.typeId(base(x)) === L.typeId(base(first))) ? { t: 'dyn', of: first } : T(e, ctx, want);
  }
  const SUMS = new Set(['exact', 'clamped', 'wrapped']);
  const compares = (e) => e?.k === 'bin' && ['is', 'is not', '<', '>', '<=', '>='].includes(e.op);
  // `Ok` and `Err` are functions in v1
  const makes = (n) => L.makes(n) && !((n === 'Ok' || n === 'Err') && cases.get(n).builtin);
  const cellType = (n, ctx) => { const t = ctx.vars.get(n) ?? globals.get(n); return t?.t === 'cell' ? t.of : DYN; };

  // ── values ──────────────────────────────────────────────────────────
  const whole = (v) => Number.isInteger(v) && v >= -1073741824 && v <= 1073741823;
  /** a number as v2 reads it, always with a point */
  function decimal(v) {
    const s = String(v);
    if (!/e/.test(s)) return s.includes('.') ? s : `${s}.0`;
    const m = /^(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
    const digits = m[1] + (m[2] ?? '');
    const at = 1 + Number(m[3]);
    return at <= 0 ? `0.${'0'.repeat(-at)}${digits}` : at >= digits.length ? `${digits}${'0'.repeat(at - digits.length)}.0` : `${digits.slice(0, at)}.${digits.slice(at)}`;
  }
  function number(v) {
    if (v !== v) return '_fx_dy_box(0.0 / 0.0)';
    if (v < 0) return whole(v) ? `(-${-(2 * v + 1)})` : `_fx_dy_float(fneg(${v === -Infinity ? '1.0 / 0.0' : decimal(-v)}))`;
    return whole(v) ? String(2 * v + 1) : `_fx_dy_float(${v === Infinity ? '1.0 / 0.0' : decimal(v)})`;
  }
  /** a number, text or truth written out: { v, t } */
  function literal(e) {
    if (e.k === 'num') return { v: e.v, t: Number.isInteger(e.v) && !e.isFloat ? NUM : FLOAT };
    if (e.k === 'un' && e.op === '-' && e.x.k === 'num') return { v: -e.x.v, t: Number.isInteger(e.x.v) && !e.x.isFloat ? NUM : FLOAT };
    if (e.k === 'str') return { v: e.raw, t: TEXT };
    if (e.k === 'lit' && e.raw !== 'nothing') return { v: e.raw === 'true', t: TRUTH };
    return null;
  }
  /** what a value seems to be, for messages and for `todo` types */
  const seems = (e, ctx) => literal(e)?.t ?? T(e, ctx);

  /** the same for what a method is called on: a list that was declared as `list of number` is one */
  const seenAs = (e, ctx) => { const t = e.k === 'list' ? closer(e, ctx) : seems(e, ctx); return base(t).t === 'dyn' && base(t).of ? { t: 'list', of: base(t).of } : t; };

  /** the classic value of `e`; `want` may say what a list holds */
  function dyn(e, ctx, want = DYN, what = 'this') {
    const line = e.line ?? ctx.line;
    const w = base(want);
    if (L.missing() && want.gap) { const s = seems(e, ctx); if (!['any', 'dyn'].includes(base(s).t) || s.of) L.meet(want, s, line, ctx); }
    if (e.k === 'list' && w.of) return listCode(e, ctx, w.of);
    const f = named(e, ctx);
    if (f) return f;
    const t = T(e, ctx, w.of ? w : undefined);
    const code = toDyn(X(e, ctx, w.of ? w : undefined), t, line);
    if (!w.of && !w.is) return code;
    if (base(t).t === 'dyn' && !base(t).of && !base(t).is && !(e.k === 'list' && w.is !== 'tome') && !(e.k === 'tome' && w.is === 'tome')) return `_fx_dy_must_be(${code}, ${w.is === 'tome' ? 7 : 5}, ${quote(typeName(w))}, ${quote(what)})`;
    if (w.of && base(t).t === 'dyn' && base(t).of && L.typeId(base(base(t).of)) !== L.typeId(base(w.of)) && !isDyn(w.of)) err(`${what} should be ${typeName(want)}, but this is ${typeName(t)}`, line);
    return code;
  }
  function listCode(e, ctx, of = DYN) {
    const one = (x) => (isDyn(of) ? dyn(x, ctx, of, 'this item') : toDyn(coerce(x, of, ctx, 'this item'), of, x.line ?? ctx.line));
    if (!e.items.some((x) => x.k === 'clstar')) return `_fx_dy_list([${e.items.map(one).join(', ')}])`;
    return `_fx_dy_flat([${e.items.map((x) => (x.k === 'clstar' ? dyn(x.e, ctx) : `_fx_dy_list([${one(x)}])`)).join(', ')}])`;
  }
  /** a function's name, or an essence's, as a classic value; null when `e` is something else */
  function named(e, ctx) {
    if ((e.k !== 'ident' && e.k !== 'ref') || (e.k === 'ident' && isVar(e.name, ctx))) return null;
    if (essences.has(e.name) && !funcs.has(e.name)) return `_cl_essence_${e.name}`;
    const n = funcs.has(e.name) ? e.name : builtin(e.name);
    return n ? funValue(n, ctx, e.line ?? ctx.line) : null;
  }
  function funValue(n, ctx, line) {
    let f = funcs.get(n);
    if (f.tparams) f = L.filled(f, new Map([...ctx.tenv, ...f.tparams.map((x) => [x, DYN])]), `_g_${f.name}`);
    for (const s of L.expandNeeds(f.needs)) L.use(ctx, s, line);
    L.noteNamed(n, f.params.length);
    if (f.params.length > 8) err(`${n} takes more than 8 values, so it cannot be handed over as a value`, line);
    const id = f.id ?? f.name;
    const ret = f.returns ?? DYN;
    const how = (f.params.some((q) => q.def) ? 1 : 0) + (f.params.some((q) => q.rest) ? 2 : 0);
    if (!how && isDyn(ret) && f.params.every((q) => isDyn(q.type))) return `_fx_dy_fun(ref ${id}, ${f.params.length}, 0)`;
    const key = once(`_ty_ref_${id}`, (w) => {
      const ps = f.params.map((_, i) => `a${i}`);
      w(`to _ty_ref_${id}${ps.length ? ` with ${ps.join(' ')}` : ''}`);
      const args = f.params.map((q, i) => {
        if (isDyn(q.type)) return ps[i];
        if (!q.def) return fromDyn(ps[i], q.type, `${f.name}: ${q.name}`, line);
        w(`if ${ps[i]} is 6`); w(`set ${ps[i]} to ${dyn(q.def, L.freshCtx({ cl: true }))}`); w('end');
        return fromDyn(ps[i], q.type, `${f.name}: ${q.name}`, line);
      });
      w(`return ${toDyn(typed(`${id}(${args.join(', ')})`, ret), ret, line)}`);
      w('end');
    });
    return `_fx_dy_fun(ref ${key}, ${f.params.length}, ${how})`;
  }

  const num = (e, ctx, what = 'this') => coerce(e, NUM, ctx, what);
  /** `e` where a v2 value of type `want` belongs, or a classic one */
  function place(e, want, ctx, what) {
    const line = e.line ?? ctx.line;
    const b = base(want);
    if (b.t === 'dyn') return dyn(e, ctx, want, what);
    const lit = literal(e);
    if (lit && b.t !== 'any') {
      if (want.gap || L.missing()) L.meet(want, lit.t, line, ctx);
      if (L.isParam(b)) return X(e, { ...ctx, cl: false });
      if (b.t === 'dynref') return null;
      if (b.t !== lit.t.t && !(b.t === 'float' && lit.t.t === 'number')) err(`${what} should be ${typeName(want)}, but this is ${typeName(lit.t)}`, line);
      if (b.t === 'float') return lit.v < 0 ? `fneg(${decimal(-lit.v)})` : decimal(lit.v);
      return null;
    }
    if (e.k === 'list' && b.t === 'list') return e.items.some((x) => x.k === 'clstar') ? fromDyn(listCode(e, ctx), want, what, line) : `[${e.items.map((x) => coerce(x, b.of, ctx, 'this item')).join(', ')}]`;
    if (e.k === 'lambda' && b.t === 'fn') return X(e, ctx, want);
    if (L.literalOf(e, b, ctx)) return X(e, ctx, want);
    if (e.k === 'ifx' && b.t !== 'any') return typed(`_fx_if(${cond(e.cond, ctx)}, ${later(e.a, want, ctx)}, ${later(e.b, want, ctx)})`, want);
    const have = T(e, ctx, want);
    if (b.t === 'maybe' && base(have).t === 'maybe' && isDyn(base(have).of) !== isDyn(b.of)) return L.isParam(base(b.of)) ? X(e, ctx, want) : fromDyn(toDyn(X(e, ctx, want), have, line), want, what, line);
    // functions of the same shape, where one of them takes or gives classic values
    if (b.t === 'fn' && base(have).t === 'fn' && L.typeId(b) !== L.typeId(base(have)) && (`${L.typeId(b)} ${L.typeId(base(have))}`).includes('dyn') && b.args?.length === base(have).args?.length) return fromDyn(toDyn(X(e, ctx, want), have, line), want, what, line);
    if (b.t === 'any') {
      if (lit) return X(e, { ...ctx, cl: false });
      if (base(have).t !== 'dyn' || want.loose) return X(e, ctx, want);
      soft('cannot tell what this value is, because its type is not known — give it a type', line);
      return '0';
    }
    if (base(have).t !== 'dyn') return null;
    if (L.isParam(b)) return X(e, ctx);
    if (b.t === 'dynref') { soft(`cannot tell whether this can ${b.name}, because its type is not known — give it a type`, line); return '0'; }
    const code = fromDyn(X(e, ctx, want), want, what, line);
    return L.refined(want) ? L.wrapRefined(code, want) : code;
  }

  /** the text a value has when it is printed or joined to a text */
  function text(e, ctx) {
    if (e.k === 'str') return e.raw;
    const line = e.line ?? ctx.line;
    const lit = literal(e);
    if (lit) return quote(lit.t.t === 'truth' ? (lit.v ? 'yep' : 'nope') : String(lit.v));
    const t = T(e, ctx);
    if (base(t).t === 'text') return X(e, ctx);
    if (isDyn(t)) return `_fx_dy_show(${dyn(e, ctx)})`;
    if (['list', 'any', 'fn'].includes(base(t).t)) return `_fx_dy_show(${dyn(e, ctx)})`;
    return L.showExpr(X(e, ctx), t, line);
  }

  /** is it true? */
  function cond(e, ctx) {
    if (e.k === 'raw' && !e.t) return e.code;
    if (e.k === 'lit') return e.raw === 'true' ? 'true' : 'false';
    if (e.k === 'un' && e.op === 'not') return `(not ${cond(e.x, ctx)})`;
    if (e.k === 'bin' && (e.op === 'and' || e.op === 'or')) return `(${cond(e.l, ctx)} ${e.op} ${cond(e.r, ctx)})`;
    const t = base(T(e, ctx));
    if (t.t === 'truth') return X(e, ctx);
    if (t.t === 'number') return `(${X(e, ctx)} is not 0)`;
    if (t.t === 'text') return `(length(${X(e, ctx)}) > 0)`;
    return `_fx_dy_true(${dyn(e, ctx)})`;
  }
  /** `make … end` that gives the value of e as type t */
  const later = (e, t, ctx) => closure([], [{ k: 'return', expr: e, line: e.line }], ctx, e.line ?? ctx.line, null, null, new Map(), t);

  const MATH = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '\\': 'floor_div', '%': 'mod', '^': 'pow' };
  const BITS = { '&': 1, '|': 2, '<<': 4, '>>': 5 };
  const ORDER = { '<': 'less', '>': 'more', '<=': 'at_most', '>=': 'at_least' };
  function binary(e, ctx) {
    const { op } = e;
    const line = e.line ?? ctx.line;
    const [a, b] = [T(e.l, ctx), T(e.r, ctx)].map(base);
    if (op === 'and' || op === 'or') return a.t === 'truth' && b.t === 'truth' ? `(${X(e.l, ctx)} ${op} ${X(e.r, ctx)})` : `_fx_dy_${op === 'and' ? 'also' : 'either'}(${dyn(e.l, ctx)}, ${later(e.r, DYN, ctx)})`;
    if (op === 'in') return `_fx_dy_holds(${dyn(e.r, ctx)}, ${dyn(e.l, ctx)})`;
    if (op === 'same') return `_fx_dy_very_same(${dyn(e.l, ctx)}, ${dyn(e.r, ctx)})`;
    const apart = a.t !== 'dyn' && b.t !== 'dyn';
    if (apart && (L.isParam(a) || L.isParam(b))) return undefined;
    if (op === 'is' || op === 'is not') {
      if (apart && a.t === b.t && ['number', 'text', 'truth'].includes(a.t)) return `(${X(e.l, ctx)} ${op} ${X(e.r, ctx)})`;
      if (apart && !scalar(a) && !scalar(b) && a.t !== 'list' && b.t !== 'list') return undefined;
      const c = `_fx_dy_same(${dyn(e.l, ctx)}, ${dyn(e.r, ctx)})`;
      return op === 'is' ? c : `(not ${c})`;
    }
    if (op in ORDER) {
      if (apart && a.t === 'number' && b.t === 'number') return `(${X(e.l, ctx)} ${op} ${X(e.r, ctx)})`;
      if (apart && !scalar(a) && !scalar(b)) return undefined;
      return `_fx_dy_${ORDER[op]}(${dyn(e.l, ctx)}, ${dyn(e.r, ctx)})`;
    }
    if (op in BITS) return `_fx_dy_bits(${dyn(e.l, ctx)}, ${dyn(e.r, ctx)}, ${BITS[op]})`;
    if (op === '+' && type(e, ctx)?.t === 'text') {
      const [l, r] = [text(e.l, ctx), text(e.r, ctx)];
      return `(${/^["(]|^_fx_(?:text|dy_show)\(/.test(l) ? l : `"" + ${l}`} + ${r})`;
    }
    if (!MATH[op]) err(`cannot use ${op} here`, line);
    return `_fx_dy_${MATH[op]}(${dyn(e.l, ctx)}, ${dyn(e.r, ctx)})`;
  }

  /** the code for an expression in classic code, of the type that `type` says; undefined: the same as in v2 */
  function code(e, ctx, want) {
    const line = ctx.line;
    switch (e.k) {
      case 'raw': return e.code;
      case 'clvia': return toDyn(coerce(e.e, L.resolve(e.t, ctx.tenv), ctx, 'what this function returns'), L.resolve(e.t, ctx.tenv), line);
      case 'num': return number(e.v);
      case 'str': return `_fx_dy_text(${e.raw})`;
      case 'lit': return { true: '4', false: '2', nothing: '0' }[e.raw];
      case 'hole': return isDyn(type(e, ctx, want)) ? L.gap(e, null, ctx) : undefined;
      case 'clcond': return cond(e.e, ctx);
      case 'fstr': { const bits = e.parts.map((q) => (q.k === 'str' ? q.raw : X(q, ctx))); return `(${bits[0].startsWith('"') ? '' : '"" + '}${bits.join(' + ')})`; }
      case 'clshow': {
        const label = e.label === null ? '' : `${quote(`${e.label}=`)} + `;
        const t = base(T(e.e, ctx));
        if (e.spec !== null) return `(${label}_cl_format_as(${dyn(e.e, ctx)}, ${quote(e.spec)}))`;
        if (e.conv === 'r' || e.conv === 'a') return `(${label}_fx_dy_repr(${dyn(e.e, ctx)}))`;
        return `(${label}${t.t === 'dyn' || t.t === 'list' ? `_fx_dy_display(${dyn(e.e, ctx)})` : text(e.e, ctx)})`;
      }
      case 'cell': return typed(`${e.name}[0]`, cellType(e.name, ctx));
      case 'ident':
        if (isVar(e.name, ctx)) return undefined;
        if (e.name in CONSTANTS && !funcs.has(e.name)) return number(CONSTANTS[e.name]);
        if (cases.has(e.name) && !cases.get(e.name).fields.length && !funcs.has(e.name)) return undefined;
        if (funcs.has(e.name) && !essences.has(e.name)) return undefined;
        return named(e, ctx) ?? (L.isV1(e.name) ? err(`${e.name}() is one of v1's functions that programs with records, tasks or tests do not have yet`, line) : undefined);
      case 'un': {
        if (e.op === 'not') return `(not ${cond(e.x, ctx)})`;
        const lit = literal(e);
        return lit ? number(lit.v) : `_fx_dy_neg(${dyn(e.x, ctx)})`;
      }
      case 'bin': return binary(e, ctx);
      case 'range': return `_fx_range(${num(e.from, ctx, 'the start')}, ${num(e.to, ctx, 'the end')})`;
      case 'clslice': return `_fx_dy_slice(${[e.x, e.from, e.to, e.step].map((x) => (x ? dyn(x, ctx) : '6')).join(', ')})`;
      case 'slice': return type(e, ctx) ? `_fx_dy_span(${dyn(e.x, ctx)}, ${e.from ? num(e.from, ctx, 'the start') : '0'}, ${e.to ? num(e.to, ctx, 'the end') : '-1'})` : undefined;
      case 'list': return listCode(e, ctx);
      case 'tome': return `_fx_dy_pairs([${e.pairs.flatMap((q) => [dyn(q.key, ctx), dyn(q.val, ctx)]).join(', ')}])`;
      case 'index': {
        const t = base(T(e.target, ctx));
        const c = `_fx_dy_index(${dyn(e.target, ctx)}, ${dyn(e.idx, ctx)})`;
        return t.of ? fromDyn(c, t.of, 'this item', line) : c;
      }
      case 'field': return type(e, ctx) ? `_fx_dy_get(${dyn(e.target, ctx)}, ${quote(e.name)})` : undefined;
      case 'comp': {
        const { items, of } = through(e.iter, ctx);
        const c = L.inner(ctx);
        c.keepGroup = true;
        const each = (body, gives) => closure([e.name], [{ k: 'clland', name: e.name, t: of, line }, { k: 'return', expr: body, line }], c, line, null, null, new Map([[e.name, of]]), gives);
        return `_fx_each(${items}, ${each(e.out, DYN)}, ${e.where ? each({ k: 'clcond', e: e.where, line }, TRUTH) : 'make with _x\nreturn 1\nend'})`;
      }
      case 'ifx': {
        const t = type(e, ctx, want);
        const simple = (x) => ['num', 'str', 'lit', 'ident', 'cell'].includes(x.k);
        if (simple(e.a) && simple(e.b)) return typed(`_fx_choose(${cond(e.cond, ctx)}, ${coerce(e.a, t, ctx, 'this value')}, ${coerce(e.b, t, ctx, 'this value')})`, t);
        return typed(`_fx_if(${cond(e.cond, ctx)}, ${later(e.a, t, ctx)}, ${later(e.b, t, ctx)})`, t);
      }
      case 'orelse': {
        const t = type(e, ctx);
        const lt = base(T(e.l, ctx));
        const src = e.l.k === 'try' ? e.l.x : e.l;
        if (L.failing(src, ctx) !== null) {
          const c = { ...ctx, guard: [...ctx.guard, { all: true, names: new Set() }] };
          if (lt.t === 'maybe') return typed(`_fx_dy_either_of(${toDyn(`_fx_or(${later(src, lt, c)}, make\nreturn { "tag": "None" }\nend)`, lt, line)}, ${later(e.r, DYN, ctx)})`, DYN);
          return typed(`_fx_or(${later(src, t, c)}, ${later(e.r, t, ctx)})`, t);
        }
        if (lt.t === 'maybe' && !isDyn(t)) return typed(`_fx_else(${X(e.l, ctx)}, ${later(e.r, t, ctx)})`, t);
        if (lt.t !== 'maybe' && lt.t !== 'dyn') err('?? needs something that can be missing or can fail on its left', line);
        return `_fx_dy_either_of(${dyn(e.l, ctx)}, ${later(e.r, DYN, ctx)})`;
      }
      case 'lambda': return lambda(e, ctx, want);
      case 'clnew': return e.f || isVar(e.name, ctx) ? `_fx_dy_new(${dyn(e.f ?? { k: 'ident', name: e.name, line }, ctx)}, ${argList(e.args, ctx, e.name)})`
        : essences.has(e.name) ? `_fx_dy_new(_cl_essence_${e.name}, ${argList(e.args, ctx, e.name)})`
          : L.makes(e.name) ? X({ k: 'call', name: e.name, args: e.args, line }, ctx, want) : err(`${e.name} is not an essence, so \`new\` cannot make one`, line);
      case 'clcall': return callIt(dyn(e.f, ctx), e.args, ctx, 'this function');
      case 'call': return call(e, ctx, want);
      case 'mcall': return methodCall(e, ctx);
      default: return undefined;
    }
  }
  /** can working this out change a list or tome that is already there? */
  const CHANGERS = new Set(['gather', 'pluck', 'pop', 'remove', 'insert', 'set', 'del', 'erase', 'update', 'setattr', 'delattr', 'setdefault', 'shuffle']);
  const changes = (x) => Array.isArray(x) ? x.some(changes) : !!x && typeof x === 'object' && x.k !== 'lambda'
    && (['mcall', 'clcall', 'clnew'].includes(x.k) || (x.k === 'call' && (CHANGERS.has(x.name) || !builtin(x.name))) || Object.values(x).some(changes));
  function argList(args, ctx, who) {
    for (const a of args) if (a.name || a.spread) err(`${who} takes its values in order, without names`, a.e.line ?? ctx.line);
    if (args.some((a) => a.star)) return `_fx_dy_items(${listCode({ items: args.map((a) => (a.star ? { k: 'clstar', e: a.e } : a.e)) }, ctx)})`;
    return `[${args.map((a) => dyn(a.e, ctx)).join(', ')}]`;
  }
  function callIt(f, args, ctx, who) {
    if ((args.length === 1 || args.length === 2) && args.every((a) => !a.star && !a.name && !a.spread)) return `_fx_dy_call${args.length}(${[f, ...args.map((a) => dyn(a.e, ctx))].join(', ')})`;
    return `_fx_dy_call(${f}, ${argList(args, ctx, who)})`;
  }

  /** a function value. With `want` it is a v2 one that takes and gives v2 values. */
  function lambda(e, ctx, want) {
    const line = e.line ?? ctx.line;
    const w = want ? base(want) : ANY;
    for (const n of L.freeNames(e.body, new Set([...e.params, ...L.collectedNames(e.body)]), ctx)) if (L.changeable(ctx.vars.get(n) ?? globals.get(n) ?? ANY)) L.noteHeld({ name: n, args: e.params.length, line, scope: ctx.fn?.body ?? L.main });
    if (w.t === 'fn') {
      const args = w.args ?? e.params.map(() => DYN);
      if (args.length !== e.params.length) err(`this function value should take ${args.length} value(s), but it takes ${e.params.length}`, line);
      return closure(e.params, [...e.params.map((n, i) => ({ k: 'rebind', name: n, type: args[i], line })), ...e.body], ctx, line, null, null, new Map(e.params.map((n, i) => [n, args[i]])), w.ret.t === 'any' ? { t: 'any', loose: true, guess: true } : w.ret);
    }
    if (e.params.length > 8) err('a function value takes at most 8 values', line);
    const specs = e.specs ?? [];
    const how = (specs.some((q) => q.def) ? 1 : 0) + (specs.some((q) => q.rest) ? 2 : 0);
    // a parameter with a type arrives as a classic value under another name
    const ps = e.params.map((n, i) => (specs[i] && !isDyn(specs[i].type) ? `${n}__in` : n));
    const kinds = new Map(ps.map((n) => [n, DYN]));
    const first = [];
    e.params.forEach((n, i) => {
      const q = specs[i];
      if (how % 2) first.push({ k: 'clgiven', name: ps[i], def: q?.def ?? null, line });
      if (q && !isDyn(q.type)) first.push({ k: 'cltake', name: n, from: ps[i], t: q.type, what: q.name, line });
    });
    const body = e.returns && !isDyn(e.returns) ? handsBack(e.body, e.returns) : e.body;
    return `_fx_dy_fun(${closure(ps, [...first, ...body], ctx, line, null, null, kinds, DYN)}, ${ps.length}, ${how})`;
  }

  /** the same body, where every `yield` gives a value of type t (as a classic one) */
  const handsBack = (x, t) => (Array.isArray(x) ? x.map((y) => handsBack(y, t)) : !x || typeof x !== 'object' || x.k === 'lambda' || x.k === 'start' ? x
    : x.k === 'return' && x.expr ? { ...x, expr: { k: 'clvia', e: x.expr, t, line: x.line } } : { ...x, ...Object.fromEntries(['body', 'then_', 'else_', 'last', 'well', 'done', 'arms', 'other', 'stmt'].filter((k) => x[k]).map((k) => [k, handsBack(x[k], t)])) });

  // what classic.sdev offers to lang/stdlib/classic.sdev beyond classic values: [parameters, result]
  const OWN = {
    __proto__: null,
    _fx_dy_kind: [[DYN], NUM], _fx_dy_units: [[DYN], NUM], _fx_dy_size: [[DYN], NUM], _fx_dy_plain: [[DYN], NUM], _fx_dy_essence: [[DYN], TEXT], _fx_dy_at: [[DYN, NUM], DYN],
    _fx_dy_piece: [[DYN, NUM, NUM], TEXT], _fx_dy_part: [[DYN, NUM, NUM], DYN], _fx_dy_weave: [[DYN, TEXT], TEXT], _fx_dy_cut: [[DYN, NUM, NUM], NUM], _fx_dy_slip_in: [[DYN, NUM, DYN], DYN],
    _fx_dy_store: [[DYN, NUM, DYN], DYN], _fx_dy_dec: [[DYN], FLOAT], _fx_dy_show: [[DYN], TEXT], _fx_dy_repr: [[DYN], TEXT], _fx_dy_display: [[DYN], TEXT], _fx_dy_json: [[DYN], TEXT], _fx_dy_read: [[TEXT, NUM], DYN], _fx_dy_radix: [[TEXT, NUM, NUM], DYN],
    _fx_dy_odd_one: [[FLOAT], TRUTH], _fx_dy_forget: [[DYN, TEXT], TRUTH], _fx_dy_has_key: [[DYN, TEXT], TRUTH], _fx_dy_repeat: [[TEXT, NUM], TEXT], _fx_dy_units_before: [[TEXT, NUM], NUM], _fx_dy_error: [[TEXT, DYN], DYN],
    _fx_dy_parse: [[TEXT], DYN], _fx_dy_cased: [[TEXT, NUM], TEXT], _fx_dy_bits: [[DYN, DYN, NUM], DYN], _fx_dy_math: [[NUM, FLOAT], FLOAT], _fx_dy_must_call: [[DYN, TEXT], DYN], _fx_dy_fixed: [[FLOAT, NUM], TEXT], _fx_dy_chr: [[NUM], TEXT],
    _fx_dy_code: [[DYN, NUM], NUM], _fx_dy_open: [[DYN], DYN], _fx_dy_named: [[DYN, TEXT], TRUTH], _fx_dy_power: [[FLOAT, FLOAT], FLOAT], _fx_dy_rest: [[FLOAT, FLOAT], FLOAT], _fx_dy_same: [[DYN, DYN], TRUTH], _fx_dy_is_list: [[DYN], TRUTH], _fx_dy_is_number: [[DYN], TRUTH], _fx_dy_true: [[DYN], TRUTH], _fx_dy_cmp_words: [[TEXT, TEXT], NUM],
    _fx_dy_random: [[], FLOAT], _fx_dy_now: [[], DYN], _fx_dy_say: [[TEXT], NUM], _fx_dy_stop: [[TEXT], NUM],
    _fx_dy_find: [[DYN, DYN, NUM], NUM], _fx_dy_shatter: [[DYN, TEXT], DYN], _fx_dy_starts: [[TEXT, TEXT], TRUTH], _fx_dy_ends: [[TEXT, TEXT], TRUTH], _fx_dy_absent: [[DYN], TRUTH], _fx_dy_is_gap: [[DYN], TRUTH], _fx_dy_plain_text: [[DYN], TEXT], _fx_dy_none: [[DYN], TRUTH], _fx_dy_some: [[DYN], TRUTH],
  };
  function call(e, ctx, want) {
    const { name: n } = e;
    const line = e.line ?? ctx.line;
    if (n.startsWith('_fx_dy_')) {
      const [takes, gives] = OWN[n] ?? [e.args.map(() => DYN), DYN];
      return typed(`${n}(${e.args.map((a, i) => coerce(a.e, takes[i], ctx, `what ${(ctx.fn?.name ?? n).replace(/^_cl_/, '')}() is given`)).join(', ')})`, gives);
    }
    if (isVar(n, ctx)) {
      const t = base(T({ k: 'ident', name: n }, ctx));
      if (t.t === 'fn') return ctx.vars.has(n) || ctx.subst.has(n) ? undefined : L.callValue(n, e.args.map((a) => a.e), t, line, ctx, n);
      if (t.t !== 'dyn') err(`${n} is ${typeName(t)}, not a function`, line);
      return callIt(X({ k: 'ident', name: n, line }, ctx), e.args, ctx, n);
    }
    if (makes(n)) return L.plainCall(e, ctx, want ?? sure(L.plainT(e, ctx, want)));
    if (essences.has(n) && !funcs.has(n)) return `_fx_dy_new(_cl_essence_${n}, ${argList(e.args, ctx, n)})`;
    if (!funcs.has(n) && SUMS.has(n)) return sums(e, ctx, line);
    if (!funcs.has(n) && n === 'map_together') {
      const f = e.args[1]?.e;
      if (e.args.length !== 2) err(`map_together: expected 2 args, got ${e.args.length}`, line);
      const t = f.k === 'lambda' ? null : base(T(f, ctx));
      return L.mapTogether(coerce(e.args[0].e, { t: 'list', of: t?.t === 'fn' && t.args ? t.args[0] : DYN }, ctx, 'map_together: the list'), f, { t: 'fn', args: [t?.t === 'fn' && t.args ? t.args[0] : DYN], ret: t?.t === 'fn' ? sure(t.ret) : DYN }, ctx, line);
    }
    if (!funcs.has(n) && (FEATURES.has(n) || (n === 'hash' && e.args.length === 1 && structured(e.args[0].e, ctx)))) return undefined;
    const id = funcs.has(n) ? n : builtin(n);
    if (!id) return Object.hasOwn(L.BUILTIN_TYPES, n) || L.isV1(n) ? err(`${n}() is one of v1's functions that programs with records, tasks or tests do not have yet`, line) : err(`unknown function ${n}`, line);
    const f = funcs.get(id);
    return L.plainCall({ ...e, name: id, args: inOrder(f, n, e.args, ctx, line), source: e }, ctx, want);
  }
  /** the values for the parameters of f, one each: names, `be …`, `*rest` and `*list` are settled here */
  function inOrder(f, n, args, ctx, line) {
    const out = [];
    const id = f.id ?? f.name;
    const at = f.params.findIndex((q) => q.rest);
    const plain = args.filter((a) => !a.name);
    if (plain.some((a) => a.spread)) err(`${n} takes its values in order, without names`, line);
    if (plain.some((a) => a.star)) {
      // how many there are is only known when it runs
      const v = tmp('v');
      emit(line, `set ${v} to ${argList(plain, ctx, n)}`);
      return f.params.map((q, i) => ({ e: { k: 'raw', t: DYN, line, code: q.rest ? `_fx_dy_list(_fx_slice_list(${v}, ${i}, length(${v})))` : `_fx_dy_nth(${v}, ${i}, ${q.def ? 6 : 0})` } }));
    }
    const most = at < 0 ? f.params.length : Infinity;
    if (plain.length > most) err(`${n}: expected ${wanted(f)} args, got ${args.length}`, line);
    f.params.forEach((q, i) => {
      if (q.rest) { out.push({ e: { k: 'raw', t: DYN, line, code: listCode({ items: plain.slice(i).map((a) => a.e) }, ctx) } }); return; }
      const by = args.find((a) => a.name && (a.name === q.asked || a.name === q.name));
      if (by && i < plain.length) err(`${n}: ${a_(by)} is given twice`, line);
      if (by) { out.push({ e: by.e }); return; }
      if (i < plain.length) { out.push(plain[i]); return; }
      // v1 gives void for what is missing; a parameter with a type has to get something
      if (!q.def && isDyn(q.type) && !id.startsWith('_cl_')) { out.push({ e: { k: 'lit', raw: 'nothing', line } }); return; }
      if (!q.def) err(`${n}: expected ${wanted(f)} args, got ${args.length}`, line);
      out.push({ e: isDyn(q.type) ? { k: 'raw', t: DYN, line, code: '6' } : { k: 'raw', t: q.type, line, code: coerce(q.def, q.type, L.freshCtx({ cl: true }), `${n}: ${q.name}`) } });
    });
    const odd = args.find((a) => a.name && !f.params.some((q) => a.name === q.asked || a.name === q.name));
    if (odd) err(`${n} has no parameter called ${odd.name}`, line);
    return out;
  }
  const a_ = (a) => a.name;
  const wanted = (f) => { const least = f.params.filter((q) => !q.def && !q.rest).length; return f.params.some((q) => q.rest) ? `at least ${least}` : least === f.params.length ? `${least}` : `${least} to ${f.params.length}`; };

  /** exact(…), clamped(…), wrapped(…): inside are whole numbers of v2 */
  function sums(e, ctx, line) {
    if (e.args.length !== 1) err(`${e.name}: expected 1 args, got ${e.args.length}`, line);
    const plain = (x) => {
      if (x.k === 'num' && Number.isInteger(x.v)) return { ...x, isFloat: false, raw: String(BigInt(x.v)) };
      if (x.k === 'un' && x.op === '-') return { ...x, x: plain(x.x) };
      if (x.k === 'bin' && (['+', '-', '*', '%'].includes(x.op) || compares(x))) return { ...x, l: plain(x.l), r: plain(x.r) };
      if (x.k === 'bin' && (x.op === '/' || x.op === '\\')) return e.name === 'exact' && x.op === '/' ? { k: 'clas', t: NUM, line: x.line, sum: true, parts: [plain(x.l), plain(x.r)] } : { ...x, op: '/', l: plain(x.l), r: plain(x.r) };
      if (x.k === 'call' && !funcs.has(x.name) && x.args.length === 1) {
        if (x.name === 'int') { const t = base(seems(x.args[0].e, ctx)); return { ...x, args: [{ e: { k: 'clas', e: x.args[0].e, t: t.t === 'text' ? TEXT : FLOAT, ctx, line: x.line } }] }; }
        if (x.name === 'abs') return { ...x, args: [{ e: plain(x.args[0].e) }] };
        if (x.name === 'sum') return { ...x, args: [{ e: { k: 'clas', e: x.args[0].e, t: { t: 'list', of: NUM }, ctx, line: x.line } }] };
      }
      return { k: 'clas', e: x, t: NUM, ctx, line: x.line ?? line };
    };
    return L.plainCall({ ...e, args: [{ e: plain(e.args[0].e) }] }, { ...ctx, cl: false }, NUM);
  }
  /** a classic value inside v2 arithmetic */
  const as = (e, ctx) => {
    if (!e.parts) return coerce(e.e, e.t, { ...e.ctx, sums: null }, 'this');
    if (ctx.sums) ctx.sums.used = true;
    return typed(`_fx_dy_exact_div(${e.parts.map((x) => X(x, ctx)).join(', ')})`, NUM);
  };

  function methodCall(e, ctx) {
    const line = e.line ?? ctx.line;
    if (e.recv.k === 'ident' && e.recv.name === 'super') {
      if (!ctx.essence) err('super belongs into a method of an essence', line);
      return `_fx_dy_super(self, _cl_essence_${ctx.essence}, ${quote(e.m)}, ${argList(e.args, ctx, e.m)})`;
    }
    if (e.recv.k === 'ident' && e.recv.name === ctx.tape && e.m === 'one_of') return `_fx_draw_one(${ctx.tape}, ${coerce(e.args[0].e, { t: 'list', of: DYN }, ctx, 'the list')})`;
    if (!type(e, ctx)) return undefined;
    // text.upper(): v1's function of that name, with the value in front
    const f = builtin(e.m);
    return `_fx_dy_send(${dyn(e.recv, ctx)}, ${quote(e.m)}, ${argList(e.args, ctx, e.m)}, ${loose(e.m, line) ?? (f ? funValue(f, ctx, line) : 0)})`;
  }
  /** a trait's method for plain values and lists, whose kind is only known when it runs; null when there is none */
  function loose(m, line) {
    const kinds_ = [[NUM, '_fx_dy_kind(v) is 1'], [FLOAT, '_fx_dy_is_number(v)'], [TEXT, '_fx_dy_kind(v) is 4'], [TRUTH, '_fx_dy_kind(v) is 2'], [{ t: 'list', of: NUM }, '_fx_dy_all(v, 1)'], [{ t: 'list', of: FLOAT }, '_fx_dy_all(v, 3)'], [{ t: 'list', of: TEXT }, '_fx_dy_all(v, 4)'], [{ t: 'dyn', is: 'list' }, '_fx_dy_is_list(v)']]
      .map(([t, test]) => [t, test, methodsOf(t, line).find((x) => x[0] === m)]).filter((x) => x[2]);
    if (!kinds_.length) return null;
    const key = once(`_ty_loose_${m}`, (w) => {
      w(`to _ty_loose_${m} with xs`);
      w('set b to _fx_dy_items(xs)'); w('set v to b[0]'); w('set b to _fx_slice_list(b, 1, length(b))');
      for (const [t, test, [, c, ret, count]] of kinds_) {
        w(`if ${test}`);
        w(`if length(b) is not ${count}`); w(`throw "${m}: expected ${count} args, got " + str(length(b))`); w('end');
        const now = isDyn(t) ? c : c.replace(/\(v\b/, `(${fromDyn('v', t, 'this', line)}`);
        w(`return ${toDyn(now, ret, line)}`); w('end');
      }
      w(`throw _fx_dy_called(v) + ${quote(` has no method called ${m}`)}`); w('return 0'); w('end');
    });
    return `_fx_dy_fun(ref ${key}, 1, 2)`;
  }

  /** what a loop goes through, as a v2 list: { items, of } */
  function through(iter, ctx) {
    const t = base(T(iter, ctx));
    if (t.t === 'list') return { items: X(iter, ctx), of: t.of };
    if (t.t === 'channel') err('go through a channel with `iterate` — a list is made from another list', iter.line ?? ctx.line);
    return { items: `_fx_dy_items(${dyn(iter, ctx)})`, of: DYN, inside: t.of };
  }

  // ── statements ──────────────────────────────────────────────────────
  // The type of a variable is the same in its whole function: that of a record, a channel … when
  // everything it is given has that type, and a classic value otherwise. It is found by trying.
  let kinds = new Map();
  const key = (ctx, name) => `${ctx.top ? '' : ctx.fn?.id ?? ctx.fn?.name ?? ctx.unit ?? '?'} ${name}`;
  function varType(ctx, name, t) {
    const k = key(ctx, name);
    const now = landed(t);
    const old = kinds.get(k);
    if (!old) { kinds.set(k, now); return now; }
    if (old.t === 'dyn' && now.t === 'dyn') { if (old.of && (!now.of || L.typeId(old.of) !== L.typeId(now.of))) kinds.set(k, DYN); return kinds.get(k); }
    if (L.typeId(base(old)) === L.typeId(base(now))) return old;
    kinds.set(k, DYN);
    return DYN;
  }
  /** a name gets a value that is already worked out: `code` of type `t` */
  function land(name, code_, t, ctx, line) {
    const v = varType(ctx, name, t);
    emit(line, `set ${name} to ${typed(isDyn(v) ? toDyn(code_, t, line) : code_, v)}`);
    ctx.vars.set(name, v);
  }
  function give(name, e, ctx, line, declared) {
    if (e.k === 'matchx') { L.match(e, ctx, line, (x) => give(name, x, ctx, line, declared)); return; }
    if (e.k === 'try' && !L.failing(e.x, ctx)) { L.unwrap(e, ctx, line, (c, t) => (declared ? (emit(line, `set ${name} to ${coerce({ k: 'raw', code: typed(c, t), t, line }, declared, ctx, name)}`), ctx.vars.set(name, declared)) : land(name, typed(c, t), sure(t), ctx, line))); return; }
    if (ctx.layerState?.has(name)) { emit(line, `set _st["${name}"] to ${coerce(e, ctx.subst.get(name)?.type ?? DYN, ctx, name)}`); return; }
    if (declared) { emit(line, `set ${name} to ${typed(coerce(e, declared, ctx, name), declared)}`); ctx.vars.set(name, declared); return; }
    const t = T(e, ctx);
    const v = varType(ctx, name, t.t === 'any' || (e.k === 'list' && !L.staysAsMade(ctx, name)) ? DYN : t);
    emit(line, `set ${name} to ${isDyn(v) ? dyn(e, ctx) : typed(X(e, ctx, v), v)}`);
    ctx.vars.set(name, v);
    if (ctx.tape && e.k === 'mcall' && e.recv.k === 'ident' && e.recv.name === ctx.tape && L.canShow(v)) emit(line, `_fx_note(${ctx.tape}, "${name}", ${L.showExpr(name, v, line)})`);
  }
  function giveCell(name, e, ctx, line) {
    if (e.k === 'matchx') { L.match(e, ctx, line, (x) => giveCell(name, x, ctx, line)); return; }
    const of = cellType(name, ctx);
    if (e.k === 'try' && !L.failing(e.x, ctx)) { L.unwrap(e, ctx, line, (c, t) => emit(line, `set ${name}[0] to ${coerce({ k: 'raw', code: typed(c, t), t, line }, of, ctx, name)}`)); return; }
    emit(line, `set ${name}[0] to ${coerce(e, of, ctx, name)}`);
  }
  const SPEAK = { say: ' ', speak: ' ', print: ' ', println: ' ', whisper: '', shout: ' ' };

  /** prints one statement; false when it is the same as in v2 */
  function statement(s, ctx, l) {
    switch (s.k) {
      case 'set': {
        const t = s.type ? L.resolve(s.type, ctx.tenv) : ctx.declared.get(s.name) ?? null;
        if (s.type) ctx.declared.set(s.name, t);
        give(s.name, s.expr, ctx, l, t && (isDyn(t) && !t.gap ? { ...t } : t));
        return true;
      }
      case 'celldef': {
        const t = s.type ? L.resolve(s.type, ctx.tenv) : DYN;
        if (s.expr.k === 'matchx' || (s.expr.k === 'try' && !L.failing(s.expr.x, ctx))) { emit(l, `set ${s.name} to [0]`); ctx.vars.set(s.name, { t: 'cell', of: t }); giveCell(s.name, s.expr, ctx, l); return true; }
        emit(l, `set ${s.name} to [${coerce(s.expr, t, ctx, s.name)}]`);
        ctx.vars.set(s.name, { t: 'cell', of: t });
        return true;
      }
      case 'cellset': giveCell(s.name, s.expr, ctx, l); return true;
      case 'cellbox': {
        const t = ctx.vars.get(s.name) ?? DYN;
        emit(l, `set ${s.name} to [${toDyn(s.name, t, l)}]`);
        ctx.vars.set(s.name, { t: 'cell', of: DYN });
        return true;
      }
      case 'clland': if (landed(s.t) !== s.t) { emit(l, `set ${s.name} to ${toDyn(typed(s.name, s.t), s.t, l)}`); ctx.vars.set(s.name, landed(s.t)); } return true;
      case 'clgiven': emit(l, `if ${s.name} is 6`); emit(l, `set ${s.name} to ${s.def ? dyn(s.def, ctx) : 0}`); emit(l, 'end'); return true;
      case 'cltake': emit(l, `set ${s.name} to ${fromDyn(s.from, s.t, s.what, l)}`); ctx.vars.set(s.name, s.t); ctx.declared.set(s.name, s.t); return true;
      case 'clsplit': {
        const v = tmp('v');
        emit(l, `set ${v} to _fx_dy_split(${dyn(s.expr, ctx)}, ${s.names.length}, ${s.star ?? -1})`);
        s.targets.forEach((q, i) => statement({ ...q, line: l, expr: { k: 'raw', t: DYN, code: `${v}[${i}]`, line: l } }, ctx, l));
        return true;
      }
      case 'clput': {
        const t = base(T(s.target, ctx));
        emit(l, `_fx_dy_put(${dyn(s.target, ctx)}, ${dyn(s.idx, ctx)}, ${t.of && t.t === 'dyn' ? toDyn(coerce(s.expr, t.of, ctx, 'this item'), t.of, l) : dyn(s.expr, ctx)})`);
        return true;
      }
      case 'clset': {
        const t = base(T(s.target, ctx));
        if (t.t === 'dyn') { emit(l, `_fx_dy_set(${dyn(s.target, ctx)}, ${quote(s.field)}, ${dyn(s.expr, ctx)})`); return true; }
        const f = t.t === 'name' ? types.get(t.name).fields?.find((x) => x.name === s.field) : null;
        if (!f) err(`${typeName(t)} has no field called ${s.field}`, l);
        let at = s.target.k === 'ident' && ctx.vars.has(s.target.name) ? s.target.name : null;
        if (!at) { at = tmp('v'); emit(l, `set ${at} to ${X(s.target, ctx)}`); }
        emit(l, `set ${at}["${s.field}"] to ${coerce(s.expr, f.type, ctx, `${types.get(t.name).name}.${s.field}`)}`);
        return true;
      }
      case 'cldel': emit(l, `_fx_dy_take_out(${dyn(s.target, ctx)}, ${dyn(s.idx, ctx)})`); return true;
      case 'clfinally': {
        const { failed, e } = L.guarded(ctx, l, () => s.body.forEach((x) => L.S(x, ctx)));
        const keep = tmp('x');
        // what happens at the end must not mix with how the block was left
        emit(l, `set ${keep} to ${ctx.ex}`); emit(l, `set ${ctx.ex} to 0`);
        s.last.forEach((x) => L.S(x, ctx));
        emit(l, `set ${ctx.ex} to ${keep}`);
        L.carryOn(ctx, failed, e);
        return true;
      }
      case 'foreach': loop(s, ctx, l); return true;
      case 'throw': emit(l, `_fx_dy_raise(${dyn(s.expr, ctx)})`); return true;
      case 'assert': check(s, ctx, l); return true;
      case 'clmatch': forms(s, ctx, l); return true;
      case 'essence': essence(s, ctx, l); return true;
      case 'exprStmt': {
        const { expr: e } = s;
        if (e.k === 'hole' || (e.k === 'try' && !L.failing(e.x, ctx))) return false;
        if (e.k === 'call' && e.name in SPEAK && builtin(e.name) && !isVar(e.name, ctx) && e.args.every((a) => !a.star && !a.name)) {
          // every value is worked out before the first is shown: a later one may change it
          if (e.args.some((a, i) => i > 0 && changes(a.e)) && e.args.slice(0, -1).some((a) => a.e.k !== 'lit')) {
            const line = `_fx_dy_weave(_fx_dy_list([${e.args.map((a) => dyn(a.e, ctx)).join(', ')}]), ${quote(SPEAK[e.name])})`;
            emit(l, `say ${e.name === 'shout' ? `upper(${line})` : line}`);
            return true;
          }
          const parts = e.args.map((a) => text(a.e, ctx));
          const joined = parts.length > 1 ? parts.join(` + ${quote(SPEAK[e.name])} + `).replace(/ \+ "" \+ /g, ' + ') : parts[0] ?? '""';
          emit(l, `say ${e.name === 'shout' ? `upper(${joined})` : joined}`);
          return true;
        }
        const c = X(e, ctx);
        // a value on a line of its own is worked out all the same
        emit(l, isCall(c) ? c : `set ${tmp('u')} to ${c}`);
        return true;
      }
      default: return false;
    }
  }
  /** is this text one call from beginning to end? */
  function isCall(c) {
    const m = /^[\p{L}_][\p{L}\p{N}_]*\(/u.exec(c);
    if (!m || /^(?:fneg|_num)\(/.test(c)) return false;
    let open = 0;
    let q = false;
    for (let i = m[0].length - 1; i < c.length; i++) {
      if (q) { if (c[i] === '\\') i++; else if (c[i] === '"') q = false; continue; }
      if (c[i] === '"') q = true; else if (c[i] === '(') open++; else if (c[i] === ')' && !--open) return i === c.length - 1;
    }
    return false;
  }

  function loop(s, ctx, l) {
    const t = base(T(s.iter, ctx));
    const had = new Map(ctx.vars);
    const flag = s.done ? tmp('n') : null;
    if (flag) emit(l, `set ${flag} to 0`);
    if (t.t === 'channel') {
      const c = tmp('c');
      const v = tmp('v');
      emit(l, `set ${c} to ${X(s.iter, ctx)}`); emit(l, 'while true'); emit(l, `set ${v} to _fx_receive(${c}, 1)`);
      emit(l, `if ${v}["tag"] is "None"`); emit(l, 'break'); emit(l, 'end');
      land(s.name, typed(`${v}["val"]`, t.of), t.of, ctx, l);
    } else if (t.t === 'list') {
      const v = tmp('v');
      emit(l, `for each ${v} in ${X(s.iter, ctx)}`);
      land(s.name, typed(v, t.of), t.of, ctx, l);
    } else {
      const [xs, i] = [tmp('v'), tmp('i')];
      emit(l, `set ${xs} to _fx_dy_iter(${dyn(s.iter, ctx)})`); emit(l, `set ${i} to 0`); emit(l, `while ${i} < _fx_dy_size(${xs})`);
      const one = `_fx_dy_at(${xs}, ${i})`;
      land(s.name, t.of && !scalar(t.of) ? fromDyn(one, t.of, 'this item', l) : one, t.of && !scalar(t.of) ? t.of : DYN, ctx, l);
      emit(l, `set ${i} to ${i} + 1`);
    }
    inLoop(s.body, ctx, flag);
    emit(l, 'end');
    L.afterBlock(ctx, had);
    if (flag) { emit(l, `if ${flag} is 0`); s.done.forEach((x) => L.S(x, ctx)); emit(l, 'end'); }
  }
  /** the body of a loop; `flag` becomes 1 when `yeet` leaves it */
  function inLoop(body, ctx, flag) {
    ctx.loops.push(ctx.depth);
    (ctx.left ??= []).push(flag);
    body.forEach((x) => L.S(x, ctx));
    ctx.left.pop();
    ctx.loops.pop();
  }

  function check(s, ctx, l) {
    const { expr: e } = s;
    const where = `line ${l}: ${s.text}`;
    if (s.message) { emit(l, `if not ${cond(e, ctx)}`); emit(l, `throw ${text(s.message, ctx)}`); emit(l, 'end'); return; }
    if (e.k === 'bin' && ['is', 'is not', '<', '>', '<=', '>='].includes(e.op) && L.canShow(T(e.l, ctx)) && L.canShow(T(e.r, ctx))) {
      const two = [e.l, e.r].map((x) => {
        const v = tmp('a');
        const t = T(x, ctx);
        const plain = isDyn(landed(t)) ? DYN : t;
        emit(l, `set ${v} to ${typed(isDyn(plain) ? dyn(x, ctx) : X(x, ctx), plain)}`);
        ctx.vars.set(v, plain);
        return { k: 'ident', name: v, line: l };
      });
      emit(l, `if not ${cond({ ...e, l: two[0], r: two[1] }, ctx)}`);
      const show = (x) => (isDyn(T(x, ctx)) ? `_fx_dy_repr(${x.name})` : L.showExpr(x.name, T(x, ctx), l));
      emit(l, `throw ${quote(`${where} — got `)} + ${show(two[0])} + " and " + ${show(two[1])}`);
    } else { emit(l, `if not ${cond(e, ctx)}`); emit(l, `throw ${quote(where)}`); }
    emit(l, 'end');
  }

  // ── patterns of a value without a type ──────────────────────────────
  /** the type a case belongs to, when a classic value is looked at */
  function caseType(q) {
    const c = cases.get(q.name);
    if (c?.choice === 'maybe') return { t: 'maybe', of: DYN };
    const d = types.get(q.name)?.k === 'record' ? types.get(q.name) : c ? types.get(c.choice) : null;
    if (!d) { if (c?.tmpl || L.isTemplate(q.name)) err(`the type of this value is not known, so ${q.name} cannot be told — give it a type`, q.line); err(`there is no case called ${q.name}`, q.line); }
    return { t: 'name', name: d.name };
  }
  function patCond(q, v, ctx) {
    switch (q.k) {
      case 'any': case 'bind': return '1';
      case 'lit': return `_fx_dy_same(${v}, ${dyn(q.e, { ...ctx, cl: true })})`;
      case 'range': return `_fx_dy_between(${v}, ${dyn(q.from, { ...ctx, cl: true })}, ${dyn(q.to, { ...ctx, cl: true })})`;
      default: {
        const t = caseType(q);
        if (t.t === 'maybe') {
          if (q.name === 'None') return `(_fx_dy_open(${v}) is 6)`;
          const more = q.args[0] ? patCond(q.args[0], `_fx_dy_open(${v})`, ctx) : '1';
          return `(_fx_dy_some(${v})${more === '1' ? '' : ` and ${more}`})`;
        }
        const conds = [`(_fx_dy_tag(${v}, ${idOf(t)}) is "${q.name}")`];
        const { fields } = L.caseOf(q, t);
        q.args.forEach((a, i) => { const c = L.patCond(a, typed(`_fx_dy_inside(${v})["${fields[i].name}"]`, fields[i].type), fields[i].type, ctx); if (c !== '1') conds.push(c); });
        return conds.length > 1 ? `(${conds.join(' and ')})` : conds[0];
      }
    }
  }
  function patBinds(q, v, out) {
    if (q.k === 'bind') out.push({ name: q.name, code: v, type: DYN });
    if (q.k !== 'case') return out;
    const t = caseType(q);
    if (t.t === 'maybe') { if (q.args[0]) patBinds(q.args[0], `_fx_dy_open(${v})`, out); return out; }
    const { fields } = L.caseOf(q, t);
    q.args.forEach((a, i) => L.patBinds(a, typed(`_fx_dy_inside(${v})["${fields[i].name}"]`, fields[i].type), fields[i].type, out));
    return out;
  }

  /** `match … :: omen …` */
  function forms(s, ctx, l) {
    const [v, done] = [tmp('m'), tmp('d')];
    emit(l, `set ${v} to ${dyn(s.subject, ctx)}`); emit(l, `set ${done} to 0`);
    ctx.vars.set(v, DYN);
    for (const a of s.arms) {
      const binds = [];
      const c = formCond(a.pat, v, ctx, binds);
      emit(a.line, `if ${done} is 0`); emit(a.line, `if ${c}`);
      for (const [n, x] of binds) land(n, x, DYN, ctx, a.line);
      if (a.guard) emit(a.line, `if ${cond(a.guard, ctx)}`);
      emit(a.line, `set ${done} to 1`);
      a.body.forEach((x) => L.S(x, ctx));
      if (a.guard) emit(a.line, 'end');
      emit(a.line, 'end'); emit(a.line, 'end');
    }
  }
  function formCond(q, v, ctx, binds) {
    const all = (xs) => { const c = xs.filter((x) => x !== 'true'); return c.length ? `(${c.join(' and ')})` : 'true'; };
    switch (q.f) {
      case 'any': return 'true';
      case 'name': { const c = q.inner ? formCond(q.inner, v, ctx, binds) : 'true'; binds.push([q.name, v]); return c; }
      case 'is': return `_fx_dy_same(${dyn(q.e, ctx)}, ${v})`;
      case 'or': return `(${q.any.map((x) => formCond(x, v, ctx, binds)).join(' or ')})`;
      case 'list': {
        const n = q.items.length;
        const at = q.star < 0 ? n : q.star;
        const c = [`_fx_dy_is_list(${v})`, `_fx_dy_size(${v}) ${q.star < 0 ? 'is' : '>='} ${n}`, ...q.items.map((x, i) => formCond(x, i < at ? `_fx_dy_at(${v}, ${i})` : `_fx_dy_at(${v}, _fx_dy_size(${v}) - ${n - i})`, ctx, binds))];
        if (q.rest) binds.push([q.rest, `_fx_dy_part(${v}, ${at}, _fx_dy_size(${v}) - ${n - at})`]);
        return all(c);
      }
      case 'tome': {
        const c = q.cells.flatMap(([k, x]) => [`_fx_dy_has_key(${v}, ${quote(k)})`, formCond(x, `_fx_dy_get(${v}, ${quote(k)})`, ctx, binds)]);
        if (q.rest) binds.push([q.rest, `_fx_dy_without(${v}, [${q.cells.map(([k]) => quote(k)).join(', ')}])`]);
        return all([`_fx_dy_is_tome(${v})`, ...c]);
      }
      default: {
        if (essences.has(q.name)) return all([`_fx_dy_made_by(${v}, _cl_essence_${q.name})`, ...q.items.map((x, i) => formCond(x, `_fx_dy_nth_field(${v}, ${i})`, ctx, binds)), ...q.named.map(([k, x]) => formCond(x, `_fx_dy_get(${v}, ${quote(k)})`, ctx, binds))]);
        if (q.name === 'Some' || q.name === 'None') return all([q.name === 'None' ? `(_fx_dy_open(${v}) is 6)` : `_fx_dy_some(${v})`, ...q.items.map((x) => formCond(x, `_fx_dy_open(${v})`, ctx, binds))]);
        const t = caseType(q);
        const { fields } = L.caseOf({ ...q, args: q.items }, t);
        const cell = (f) => toDyn(typed(`_fx_dy_inside(${v})["${f.name}"]`, f.type), f.type, q.line);
        return all([`(_fx_dy_tag(${v}, ${idOf(t)}) is "${q.name}")`, ...q.items.map((x, i) => formCond(x, cell(fields[i]), ctx, binds)), ...q.named.map(([k, x]) => formCond(x, cell(fields.find((f) => f.name === k) ?? err(`${q.name} has no field called ${k}`, q.line)), ctx, binds))]);
      }
    }
  }

  // ── essences ────────────────────────────────────────────────────────
  const SLOTS = { __proto__: null, __init__: 'init', __str__: 'on_text', __repr__: 'on_text', __len__: 'on_len', __bool__: 'on_truth', __iter__: 'on_iter', __call__: 'on_call', __getitem__: 'on_get', __setitem__: 'on_set', __getattr__: 'on_getattr', __eq__: 'on_eq', __lt__: 'on_lt', __le__: 'on_le', __gt__: 'on_gt', __ge__: 'on_ge', __neg__: 'on_neg', __add__: 'on_add', __radd__: 'on_radd', __sub__: 'on_sub', __rsub__: 'on_rsub', __mul__: 'on_mul', __rmul__: 'on_rmul', __truediv__: 'on_div', __rtruediv__: 'on_rdiv', __floordiv__: 'on_floordiv', __mod__: 'on_mod', __pow__: 'on_pow' };
  const methodId = (c, m) => `_cl_in_${c}_${m}`;
  /** `essence … ::` where it stands: makes the value that `new` uses */
  function essence(s, ctx, l) {
    const above = s.above.map((n) => (essences.has(n) ? `_cl_essence_${n}` : err(`there is no essence called ${n}`, l)));
    const methods = s.methods.flatMap((m) => [`_fx_dy_text("${SLOTS[m.name] ?? m.name}")`, funValue(methodId(s.name, m.name), ctx, l)]);
    const fields = s.fields.flatMap((f) => [`_fx_dy_text("${f.name}")`, dyn(f.expr, ctx)]);
    emit(l, `set _cl_essence_${s.name} to _fx_dy_class("${s.name}", [${above.join(', ')}], [${methods.join(', ')}], [${fields.join(', ')}])`);
  }

  return {
    type, code, statement, place, dyn, toDyn, fromDyn, cond, text, num, land, give, landed, sure, as, closer, seenAs, patCond, patBinds, inLoop, methodId, literal, seems, isVar,
    /** for each round of trying */
    fresh: () => { ids = new Map(); },
    state: () => [...kinds].map(([k, t]) => `${k} ${L.typeId(t)} ${t.of ? L.typeId(t.of) : ''}`),
    forgetKinds: () => { kinds = new Map(); },
  };
}
