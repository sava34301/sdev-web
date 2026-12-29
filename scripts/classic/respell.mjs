// Writes an extended v2 program in classic (v1) spelling, for the tests: the same program has
// to do the same in both. It prints the tree that parser.mjs makes of the v2 text.
import { parseExtended } from '../../src/lang-bridge/extended/parser.mjs';

/** `source`: v2 without `use` lines */
// v2's own functions and its whole-number rules, for programs that use them
const V2 = ['join(xs, s) :: yield weave(xs, s)', 'split(s, x) :: yield shatter("" + s, x)', 'f2i(n) :: yield int(n)', 'i2f(n) :: yield n', 'text(n) :: yield str(n)', 'substr(s, a, n) :: yield portion("" + s, a, a + n)',
  'mklist(n) :: yield [0] * n', 'fsqrt(n) :: yield root(n)', 'fneg(n) :: yield -n', 'fabs(n) :: yield magnitude(n)', '_whole(n) :: yield ground(n) equals n', 'halves(a, b) :: yield _whole(a) also _whole(b) ~ int(a / b) : a / b', 'left_over(a, b) :: yield a - int(a / b) * b'];
export const HELPERS = V2.map((x) => `conjure ${x} ;;\n`).join('');

export function respell(source) {
  const ast = parseExtended(source);
  const out = [];
  let depth = 0;
  let whole = false;             // inside exact(…)
  const w = (s) => out.push('  '.repeat(depth) + s);
  const block = (body, heading) => { w(`${heading} ::`); depth++; body.forEach(stmt); depth--; w(';;'); };

  const P = { or: 1, and: 2, not: 3, is: 4, 'is not': 4, '<': 5, '>': 5, '<=': 5, '>=': 5, '..': 7, '+': 8, '-': 8, '*': 9, '/': 9, '%': 9 };
  const type = (t, inner = false) => {
    const s = t.gap ? `todo${t.note ? ` ${t.note}` : ''}` : t.t === 'any' ? 'anything' : t.t === 'float' ? 'decimal' : t.t === 'name' ? t.name + (t.args ? ` of ${t.args.map((x) => type(x, true)).join(' and ')}` : '') : t.t === 'dynref' ? `any ${t.name}`
      : t.t === 'assocref' ? `${type(t.owner)}.${t.name}` : t.t === 'fn' ? `function${t.args?.length ? ` from ${t.args.map((x) => type(x, true)).join(' and ')}` : ''}${t.ret.t === 'any' ? '' : ` to ${type(t.ret, true)}`}` : t.of ? (t.t === 'list' && t.of.t === 'any' ? 'list' : `${t.t} of ${type(t.of, true)}`.replace(/^maybe of/, 'maybe')) : t.t;
    return inner && / /.test(s) ? `(${s})` : s;
  };
  const args = (xs) => xs.map((a) => (a.spread ? '..' : a.name ? `${a.name}: ` : '') + expr(a.e)).join(', ');
  function lambda(e) {
    const one = e.body.length === 1 && e.body[0].k === 'return' && e.body[0].expr && e.body[0].expr.k !== 'matchx';
    if (one) return `((${e.params.join(', ')}) -> ${expr(e.body[0].expr)})`;
    return `((${e.params.join(', ')}) -> ::\n${inside(e.body)}\n${'  '.repeat(depth)};;)`;
  }
  function inside(body) {
    const keep = out.splice(0);
    depth++;
    body.forEach(stmt);
    depth--;
    const text = out.join('\n');
    out.length = 0;
    out.push(...keep);
    return text;
  }
  const pat = (q, nested = false) => {
    switch (q.k) {
      case 'any': return '_';
      case 'bind': return q.name;
      case 'lit': return expr(q.e);
      case 'range': return `${expr(q.from)}..${expr(q.to)}`;
      default: { const s = [q.name, ...q.args.map((a) => pat(a, true))].join(' '); return nested && q.args.length ? `(${s})` : s; }
    }
  };
  function branches(xs) { return `::\n${xs.map((x) => `${'  '.repeat(depth + 1)}${expr(x)}`).join('\n')}\n${'  '.repeat(depth)};;`; }
  function expr(e, level = 0) {
    switch (e.k) {
      case 'num': return e.raw;
      case 'str': return e.raw;
      case 'lit': return { true: 'yep', false: 'nope', nothing: 'void' }[e.raw] ?? e.raw;
      case 'fstr': return `f"${e.parts.map((q) => (q.k === 'str' ? q.raw.slice(1, -1).replace(/[{}]/g, '$&$&') : `{${expr(q)}}`)).join('')}"`;
      case 'ident': return e.name + (e.targs ? ` of ${e.targs.map((t) => type(t, true)).join(' and ')}` : '');
      case 'un': return e.op === 'not' ? `(isnt ${expr(e.x, 3)})` : `(-${expr(e.x, 10)})`;
      case 'bin': {
        // `/` of whole numbers throws away the rest in v2
        if (e.op === '/' && whole) return `(${expr(e.l, 9)} \\ ${expr(e.r, 10)})`;
        if (e.op === '%' && whole) return `(${expr(e.l, 9)} % ${expr(e.r, 10)})`;
        if (e.op === '/' && !/\d\.\d/.test(expr(e.l) + expr(e.r))) return `halves(${expr(e.l)}, ${expr(e.r)})`;
        if (e.op === '%') return `left_over(${expr(e.l)}, ${expr(e.r)})`;
        const p = P[e.op];
        const s = `${expr(e.l, p)} ${{ is: 'equals', 'is not': 'differs', and: 'also', or: 'either' }[e.op] ?? e.op} ${expr(e.r, p + 1)}`;
        return p < level ? `(${s})` : s;
      }
      case 'ispat': return `(${expr(e.x, 6)} is ${e.neg ? 'isnt ' : ''}${pat(e.pat)})`;
      case 'range': return `(${expr(e.from, 8)}..${expr(e.to, 8)})`;
      case 'slice': return `${expr(e.x, 11)}[${e.from ? expr(e.from) : '0'}..${e.to ? expr(e.to) : '-1'}]`;
      case 'list': return `[${e.items.map((x) => expr(x)).join(', ')}]`;
      case 'tome': return `:: ${e.pairs.map((q) => `${expr(q.key)}: ${expr(q.val)}`).join(', ')} ;;`;
      case 'index': return `${expr(e.target, 11)}[${expr(e.idx)}]`;
      case 'field': return `${expr(e.target, 11)}.${e.name}`;
      case 'call': if (whole && e.name === 'f2i') return `int(${args(e.args)})`; if (['exact', 'clamped', 'wrapped'].includes(e.name) && !whole) { whole = true; try { return expr(e); } finally { whole = false; } } return `${e.name}${e.targs ? ` of ${e.targs.map((t) => type(t, true)).join(' and ')}` : ''}(${args(e.args)})`;
      case 'callv': return `${e.name}(${args(e.args)})`;
      case 'mcall': return `${expr(e.recv, 11)}.${e.m}(${args(e.args)})`;
      case 'ref': return e.name;
      case 'move': case 'view': return `${e.k} ${expr(e.x, 10)}`;
      case 'dbg': return `dbg(${expr(e.expr)})`;
      case 'hole': return `todo${e.note ? ` ${e.note}` : ''}`;
      case 'lambda': return lambda(e);
      case 'ifx': return `(${expr(e.cond, 1)} ~ ${expr(e.a, 1)} : ${expr(e.b, 1)})`;
      case 'orelse': return `(${expr(e.l, 1)} ?? ${expr(e.r, 1)})`;
      case 'try': return `${expr(e.x, 11)}?`;
      case 'comp': return `[${expr(e.out, 1)} iterate ${e.name} through ${expr(e.iter, 6)}${e.where ? ` ponder ${expr(e.where, 1)}` : ''}]`;
      case 'race': return `(race${e.success ? ' for success' : ''} ${branches(e.arms)})`;
      case 'all': return `(all${e.limit ? ` limit ${expr(e.limit)}` : ''} ${branches(e.arms)})`;
      case 'within': return `(within ${expr(e.ms, 8)} ${branches([e.arm])})`;
      case 'start': return e.body.length === 1 && e.body[0].k === 'return' ? `start ${expr(e.body[0].expr)}` : `start ::\n${inside(e.body)}\n${'  '.repeat(depth)};;`;
      case 'channel': return `channel of ${type(e.of, true)}${e.limit ? ` limit ${expr(e.limit, 11)}` : ''}`;
      default: throw new Error(`no classic spelling for ${e.k}`);
    }
  }
  function arms(m) {
    m.arms.forEach((a, i) => {
      const first = m.subject.k === 'first' ? m.subject.waits[i] : null;
      const head = first ? { from: () => `${a.pats[0].k === 'bind' ? a.pats[0].name : '_'} from ${expr(first.ch)}`, sendto: () => `send ${expr(first.value)} to ${expr(first.ch)}`, after: () => `after ${expr(first.ms)}`, closed: () => 'closed', else: () => 'otherwise' }[first.k]()
        : (a.pats.some((q) => q.k === 'any') && a.pats.length === 1 ? 'otherwise' : a.pats.map((q) => pat(q)).join(' | ')) + (a.guard ? ` ponder ${expr(a.guard)}` : '');
      const one = a.body.length === 1 && ['exprStmt', 'say', 'break', 'continue', 'throw', 'fail'].includes(a.body[0].k) ? inside(a.body).trim() : null;
      if (one !== null && !one.includes('\n')) w(`${head} -> ${one}`);
      else block(a.body, `${head} ->`);
    });
  }
  /** `forge x be`, `yield`: a value, or a whole match */
  function gives(head, e) {
    if (e.k !== 'matchx') { w(`${head} ${expr(e)}`); return; }
    w(`${head} ${e.subject.k === 'first' ? 'wait for first' : `match ${expr(e.subject)}`} ::`);
    depth++; arms(e); depth--;
    w(';;');
  }
  // v2 has no word for a new name: the first `set` in a function makes it
  let made = [new Set()];
  const knows = (n) => made.some((s) => s.has(n));
  const scope = (names, f) => { made.push(new Set(names)); try { return f(); } finally { made.pop(); } };
  /** v2's names live in the whole function, v1's in their block: they are made at the start */
  function early(body, params = []) {
    const out_ = new Set();
    const walk = (x, deep) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach((y) => walk(y, deep)); return; }
      if (['lambda', 'start', 'func'].includes(x.k)) return;
      if (x.k === 'set' && !x.type && deep) out_.add(x.name);
      for (const [k, v] of Object.entries(x)) if (v && typeof v === 'object') walk(v, deep || ['body', 'then_', 'else_', 'arms', 'none'].includes(k));
    };
    walk(body, false);
    for (const n of out_) if (!params.includes(n) && !knows(n) && outside(body, n)) { made.at(-1).add(n); w(`forge ${n} be void`); }
  }
  /** is the name used outside the block that makes it? (then it has to be made before) */
  const outside = (body, n) => {
    const holds = (x) => !!x && typeof x === 'object' && (Array.isArray(x) ? x.some(holds) : (x.name === n && ['ident', 'set', 'setIndex', 'setField', 'callv', 'call'].includes(x.k)) || Object.values(x).some(holds));
    return body.filter(holds).length > 1;
  };
  const params = (ps) => `(${ps.map((q) => `${q.mode ? `${q.mode} ` : ''}${q.name}${q.type && q.type.t !== 'any' ? `: ${type(q.type)}` : ''}`).join(', ')})`;
  const where = (ws) => (ws?.length ? ` where ${ws.map((x) => `${type(x.target)} can ${x.can.map((c) => c.name).join(' and ')}`).join(', ')}` : '');
  const sig = (f) => `conjure ${f.name}${f.tparams ? ` of ${f.tparams.join(' and ')}` : ''}${params(f.params)}${f.returns ? ` returns ${f.returnsView ? 'view ' : ''}${type(f.returns)}` : ''}${f.needs.length ? ` needs ${f.needs.join(', ')}` : ''}${f.fails.length ? ` fails ${f.fails.join(', ')}` : ''}${where(f.where)}`;
  const func = (f, before = '', names = []) => { const keep = made; made = [new Set(names)]; try { body(f, before); } finally { made = keep; } };
  const body = (f, before) => scope(f.params.map((q) => q.name), () => {
    w(`${before}${sig(f)} ::`);
    depth++;
    f.requires.forEach((c) => w(`requires ${expr(c.expr)}`));
    f.ensures.forEach((c) => w(`ensures ${expr(c.expr)}`));
    early(f.body, f.params.map((q) => q.name));
    f.body.forEach(stmt);
    if (f.returns && f.body.at(-1)?.none) w('hurl "never here"');
    depth--;
    w(';;');
  });

  function stmt(s) {
    switch (s.k) {
      case 'say': w(`speak(${expr(s.expr)})`); return;
      case 'set': {
        const known = knows(s.name);
        made.at(-1).add(s.name);
        gives(s.type ? `forge ${s.name}: ${type(s.type)} be` : known ? `${s.name} be` : `forge ${s.name} be`, s.expr);
        return;
      }
      case 'setField': gives(`${s.name}.${s.field} be`, s.expr); return;
      case 'setIndex': gives(`${s.name}[${expr(s.idx)}] be`, s.expr); return;
      case 'letelse': w(`forge ${pat(s.pat)} be ${expr(s.expr)} otherwise ${inside([s.other]).trim()}`); return;
      case 'if': {
        let head = 'ponder';
        for (let x = s; ;) {
          w(`${head} ${expr(x.cond)} ::`); depth++; scope([], () => x.then_.forEach(stmt)); depth--;
          if (x.else_?.length === 1 && x.else_[0].k === 'if') { x = x.else_[0]; head = ';; otherwise ponder'; continue; }
          if (x.else_) { w(';; otherwise ::'); depth++; scope([], () => x.else_.forEach(stmt)); depth--; }
          w(';;');
          return;
        }
      }
      case 'while': scope([], () => block(s.body, `cycle ${expr(s.cond)}`)); return;
      case 'foreach':
        if (s.none) { const n = `any_${s.line}`; w(`forge ${n} be nope`); scope([s.name], () => { w(`iterate ${s.name} through ${expr(s.iter)} ::`); depth++; w(`${n} be yep`); s.body.forEach(stmt); depth--; w(';;'); }); block(s.none, `ponder isnt ${n}`); return; }
        scope([s.name], () => block(s.body, `iterate ${s.name} through ${expr(s.iter)}`));
        return;
      case 'return': if (s.expr) gives('yield', s.expr); else w('yield'); return;
      case 'break': w('yeet'); return;
      case 'continue': w('skip'); return;
      case 'throw': w(`hurl ${expr(s.expr)}`); return;
      case 'fail': w(`fail ${expr(s.expr)}`); return;
      case 'assert': w(`insist ${expr(s.expr)}`); return;
      case 'defer': w(`${s.onError ? 'errdefer' : 'defer'} ${inside([s.stmt]).trim()}`); return;
      case 'wait': w(`wait ${expr(s.expr)}`); return;
      case 'check': w(`check ${s.model}${s.limit ? ` up to ${expr(s.limit)}` : ''}`); return;
      case 'together': scope([], () => block(s.body, `together${s.limit ? ` limit ${expr(s.limit)}` : ''}`)); return;
      case 'provide': scope([], () => block(s.body, `provide ${s.layers.map((y) => y.name + (y.args.length ? `(${args(y.args)})` : '')).join(', ')}`)); return;
      case 'attempt':
        w('attempt ::'); depth++; scope([], () => s.body.forEach(stmt)); depth--;
        for (const a of s.arms) { w(`;; rescue${a.pats ? ` ${a.pats.map((q) => pat(q)).join(' | ')}` : a.name ? ` ${a.name}` : ''} ::`); depth++; scope([], () => a.body.forEach(stmt)); depth--; }
        if (!s.arms.length) w(';; rescue ::');
        w(';;');
        return;
      case 'match': w(`${s.subject.k === 'first' ? 'wait for first' : `match ${expr(s.subject)}`} ::`); depth++; arms(s); depth--; w(';;'); return;
      case 'exprStmt': w(expr(s.expr)); return;
      case 'record':
        w(`${s.once ? 'once ' : ''}record ${s.name}${s.tparams ? ` of ${s.tparams.join(' and ')}` : ''}${s.derive.length ? ` deriving ${s.derive.join(', ')}` : ''}${where(s.where)} ::`); depth++;
        s.fields.forEach((f) => w(`${f.name}: ${type(f.type)}${f.def ? ` be ${expr(f.def)}` : ''}${f.outside ? ` named "${f.outside}"` : ''}${f.optional ? ' optional' : ''}`)); depth--; w(';;');
        return;
      case 'choice':
        w(`choice ${s.name}${s.tparams ? ` of ${s.tparams.join(' and ')}` : ''}${s.derive.length ? ` deriving ${s.derive.join(', ')}` : ''}${where(s.where)} ::`); depth++;
        s.cases.forEach((c) => w(c.name + (c.fields.length ? params(c.fields) : ''))); depth--; w(';;');
        return;
      case 'type': w(`type ${s.name} is ${type(s.base)}${s.where ? ` where ${expr(s.where)}` : ''}`); return;
      case 'func': func(s); return;
      case 'trait':
        w(`trait ${s.name}${s.supers.length ? ` can ${s.supers.map((x) => x.name).join(' and ')}` : ''} ::`); depth++;
        s.assocs.forEach((a) => w(`type ${a.name}${a.can.length ? ` can ${a.can.map((x) => x.name).join(' and ')}` : ''}`));
        s.methods.forEach((m) => (m.body ? func(m, 'default ') : w(sig(m)))); depth--; w(';;');
        return;
      case 'implement':
        w(`implement ${s.trait} for ${type(s.target)}${where(s.where)} ::`); depth++;
        for (const [a, t] of s.assocs) w(`type ${a} is ${type(t)}`);
        s.methods.forEach((m) => func(m)); depth--; w(';;');
        return;
      case 'service': w(`service ${s.name}${s.def ? ` default ${s.def}` : ''} ::`); depth++; s.ops.forEach((o) => w(sig(o))); depth--; w(';;'); return;
      case 'layer':
        w(`layer ${s.name} for ${s.service}${s.params.length ? ` with ${params(s.params).slice(1, -1)}` : ''}${s.needs.length ? ` needs ${s.needs.join(', ')}` : ''} ::`); depth++;
        scope([...s.params, ...s.state].map((q) => q.name), () => { s.state.forEach((x) => w(`forge ${x.name}${x.type ? `: ${type(x.type)}` : ''} be ${expr(x.expr)}`)); s.ops.forEach((o) => func(o, '', [...s.params, ...s.state].map((q) => q.name))); }); depth--; w(';;');
        return;
      case 'bundle': w(`bundle ${s.name} is ${s.items.map((y) => y.name + (y.args.length ? `(${args(y.args)})` : '')).join(', ')}`); return;
      case 'test': scope(s.tape ? [s.tape] : [], () => block(s.body, `test "${s.title}"${s.orders ? ' in any order' : ''}${s.tape ? ` given ${s.tape}` : ''}`)); return;
      case 'model':
        w(`model ${s.name} with ${s.state} ::`); depth++;
        w(`start ${expr(s.start)}`);
        s.actions.forEach((a) => scope([s.state], () => block(a.body, `${a.maybe ? 'maybe ' : ''}action ${a.name}${a.guard ? ` ponder ${expr(a.guard)}` : ''}`)));
        s.rules.forEach((r) => w(`${r.never ? 'never' : 'always'} "${r.title}" ${expr(r.expr)}`));
        if (s.ends) w(`ends when ${expr(s.ends.expr)}`);
        s.wishes.forEach((x) => w(`eventually "${x.title}" ${expr(x.expr)}${x.whenever ? ` whenever ${expr(x.whenever)}` : ''}`)); depth--; w(';;');
        return;
      default: throw new Error(`no classic spelling for ${s.k}`);
    }
  }
  const main = ast.filter((n) => !['record', 'choice', 'type', 'func', 'trait', 'implement', 'service', 'layer', 'bundle', 'test', 'model'].includes(n.k));
  early(main);
  ast.forEach(stmt);
  return `${out.join('\n')}\n`;
}
