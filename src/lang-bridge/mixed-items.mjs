// Items of a tome that holds texts, numbers and decimals together, read by a
// key only known at run time: `t[k]`. Values carry no kind of their own, so
// such an item travels as a pair, [kind, value], made from its key. Printing,
// joining with `+`, comparing with `is`, `str(…)` and names that only ever
// hold values of a known kind use the pair; everything else gets the value.
//
// Kinds: 0 number, 1 text, 2 decimal. For the other side of `+` and `is` also
// 3 (a pair itself) and 4 (unknown: taken for what the pair is).
//
// These functions are compiled into a program only when it needs them.
// lang/compiler/driver.sdev holds the same text; scripts/test-wasm-runtime.mjs
// compares the bytecode of both compilers. The native code generator makes
// calls of _mix_as_float and _mix_dec into its own, as its decimals are not
// boxed.
export const MIXED_ITEMS_SRC = String.raw`to _mix_item with t k
  if has(t, k) is 0
    return [0, 0]
  end
  return [_mix_kind(k), t[k]]
end
to _mix_values with t
  set ks to keys(t)
  set n to length(ks)
  set out to mklist(n)
  set i to 0
  while i < n
    set out[i] to _mix_item(t, ks[i])
    set i to i + 1
  end
  return out
end
to _mix_raw with b
  if b is 0
    return 0
  end
  return b[1]
end
to _mix_as_float with x
  return fneg(fneg(x))
end
to _mix_dec with x
  return str(fneg(fneg(x)))
end
to _mix_text with b
  if b is 0
    return "0"
  end
  if b[0] is 1
    return b[1]
  end
  if b[0] is 2
    return _mix_dec(b[1])
  end
  return str(b[1])
end
to _mix_float with b
  if b[0] is 2
    return _mix_as_float(b[1])
  end
  return i2f(b[1])
end
to _mix_say with b
  if b is 0
    say 0
    return 0
  end
  if b[0] is 0
    say b[1]
  end
  if b[0] is 1
    say _mix_text(b)
  end
  if b[0] is 2
    say _mix_float(b)
  end
  return 0
end
to _mix_pair with v k o
  if k < 3
    return [k, v]
  end
  if k is 3
    if v is 0
      return [0, 0]
    end
    return v
  end
  if o is 0
    return [0, v]
  end
  return [o[0], v]
end
to _mix_add with a b ka kb
  set x to _mix_pair(a, ka, b)
  set y to _mix_pair(b, kb, a)
  if x[0] is 1 or y[0] is 1
    return [1, _mix_text(x) + _mix_text(y)]
  end
  if x[0] is 0 and y[0] is 0
    return [0, x[1] + y[1]]
  end
  return [2, _mix_float(x) + _mix_float(y)]
end
to _mix_is with a b ka kb
  if ka is 3 and kb is 1 and a is not 0
    if a[0] is 1
      return _mix_text(a) is b
    end
    return 0
  end
  set x to _mix_pair(a, ka, b)
  set y to _mix_pair(b, kb, a)
  if x[0] is 1 and y[0] is 1
    return _mix_text(x) is _mix_text(y)
  end
  if x[0] is 1 or y[0] is 1
    return 0
  end
  if x[0] is 0 and y[0] is 0
    return x[1] is y[1]
  end
  return _mix_float(x) is _mix_float(y)
end
`;

// Such an item may also be put into a list or a tome: `[t[k], t[k]]`,
// `set u["a"] to t[k]`. The list or tome gets the plain value, like any other,
// so that everything that knows nothing of pairs goes on working. What kind it
// was is noted aside, in _mix_notes: for a list or tome the pair put into each
// of its places. A note counts only while the place still holds that value.
// Reads that would take the item for a text ask for the note first; with none
// the item is a text or, with `how` 1, what its key says.
//
// Added as well only when a program reads such an item back.
export const MIXED_NOTES_SRC = String.raw`to _mix_spot with c
  set h to c / 8 % 1024
  if h < 0
    return h + 1024
  end
  return h
end
to _mix_find with c
  set e to _mix_notes[_mix_spot(c)]
  while e is not 0
    if e[0] is c
      return e[2]
    end
    set e to e[1]
  end
  return 0
end
to _mix_open with c slots
  set h to _mix_spot(c)
  set _mix_notes[h] to [c, _mix_notes[h], slots]
  return slots
end
to _mix_keep with t k v code
  set notes to _mix_find(t)
  if code is 4
    if notes is not 0
      set notes[k] to 0
    end
    set t[k] to v
    return t
  end
  set b to _mix_pair(v, code, 0)
  if notes is 0
    if b[0] is not 1 or _mix_kind(k) is not 1
      set notes to _mix_open(t, {})
    end
  end
  if notes is not 0
    set notes[k] to b
  end
  set t[k] to b[1]
  return t
end
to _mix_held with t k how
  if has(t, k) is 0
    return [0, 0]
  end
  set v to t[k]
  set notes to _mix_find(t)
  if notes is not 0
    set b to notes[k]
    if b is not 0
      if b[1] is v
        return b
      end
    end
  end
  if how is 1
    return [_mix_kind(k), v]
  end
  return [1, v]
end
to _mix_all with t how
  set ks to keys(t)
  set n to length(ks)
  set out to mklist(n)
  set i to 0
  while i < n
    set out[i] to _mix_held(t, ks[i], how)
    set i to i + 1
  end
  return out
end
to _mix_fill with l i v code
  set notes to _mix_find(l)
  if code is 4
    if notes is not 0
      set notes[i] to 0
    end
    set l[i] to v
    return l
  end
  set b to _mix_pair(v, code, 0)
  if notes is 0 and b[0] is not 1
    set notes to _mix_open(l, mklist(length(l)))
  end
  if notes is not 0
    set notes[i] to b
  end
  set l[i] to b[1]
  return l
end
to _mix_settle with l i code
  return _mix_fill(l, i, l[i], code)
end
to _mix_slot with l i
  set v to l[i]
  set notes to _mix_find(l)
  if notes is not 0
    set b to notes[i]
    if b is not 0
      if b[1] is v
        return b
      end
    end
  end
  return [1, v]
end
to _mix_slots with l
  set n to length(l)
  set out to mklist(n)
  set i to 0
  while i < n
    set out[i] to _mix_slot(l, i)
    set i to i + 1
  end
  return out
end
`;
// Added for each program-wide tome `name` that holds items of several kinds and
// is read in a function by a key only known at run time ('tomeany' in
// oracle/compile.mjs). `codes`: its keys that hold numbers (0) or decimals (2);
// the others hold texts. `notes`: whether MIXED_NOTES_SRC is there too.
// (inside_source in lang/compiler/codegen.sdev.)
export const mixedInsideSource = (name, codes, notes) => {
  return kindFunction('_mix_known_' + name, codes, 1) + `to _mix_inside_${name} with t k
  if has(t, k) is 0
    return [0, 0]
  end
` + (notes ? `  set notes to _mix_find(t)
  if notes is not 0
    set b to notes[k]
    if b is not 0
      if b[1] is t[k]
        return b
      end
    end
  end
` : '') + `  return [_mix_known_${name}(k), t[k]]
end
to _mix_all_${name} with t
  set ks to keys(t)
  set n to length(ks)
  set out to mklist(n)
  set i to 0
  while i < n
    set out[i] to _mix_inside_${name}(t, ks[i])
    set i to i + 1
  end
  return out
end
`;
};
// Runs before the program itself.
export const MIXED_NOTES_START = 'set _mix_notes to mklist(1024)\n';

// The function that tells the kind of an item from its key. `kinds`: key →
// 'int' or 'float' for the keys that only ever hold those.
export const mixedKindSource = (kinds) =>
  kindFunction('_mix_kind', new Map([...kinds].filter(([, kind]) => kind).map(([key, kind]) => [key, kind === 'float' ? 2 : 0])), 1);
function kindFunction(name, codes, otherwise) {
  const bytes = new Map();
  for (const key of codes.keys()) bytes.set(key, new TextEncoder().encode(key));
  const keys = [...bytes.keys()].sort((a, b) => compareBytes(bytes.get(a), bytes.get(b)));
  const quote = (s) => '"' + s.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"';
  return `to ${name} with k\n`
    + keys.map((key) => `  if k is ${quote(key)}\n    return ${codes.get(key)}\n  end\n`).join('')
    + `  return ${otherwise}\nend\n`;
}
function compareBytes(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

// The same program with every use of a pair written out as a call of the
// functions above, for the native code generator. `marks` (node → what the
// bytecode compiler did there) comes from `mixedMarks` in oracle/compile.mjs.
// Where something is put into a list or tome, the node stays as it was, so that
// the native typing still sees what is in there, and `spelled` is what to run.
export function spellOutMixed(ast, marks) {
  const num = (v) => ({ k: 'num', v });
  const call = (name, ...args) => ({ k: 'call', name, args });
  // `_mix_bits` only hides the kind of a value from the native typing.
  const bits = (e) => call('_mix_bits', e);
  const pair = (e, code) => call('_mix_pair', bits(e), num(code), num(0));
  const walk = (e) => {
    if (Array.isArray(e)) return e.map(walk);
    if (!e || typeof e !== 'object') return e;
    let out = {};
    for (const [key, v] of Object.entries(e)) out[key] = walk(v);
    const m = marks.get(e);
    if (!m) return out;
    if (m.op === 'item') out = call('_mix_item', out.target, out.idx);
    if (m.op === 'held') out = call('_mix_held', out.target, out.idx, num(m.how));
    const asWas = m.op === 'slot' ? out : null;
    // The native typing knows less of this item: tell it.
    if (m.kind) out = call(m.kind === 'float' ? '_mix_as_float' : '_mix_as_text', out);
    if (m.op === 'inside') out = call('_mix_inside_' + m.name, out.target, out.idx);
    if (m.op === 'slot') out = call('_mix_slot', out.target, out.idx);
    if (m.op === 'list') {
      // Written out with bits, so that the pairs do not look like the items.
      for (const [i] of m.settle) out.items[i] = bits(out.items[i]);
      let made = { ...out };
      for (const [i, code] of m.settle) made = call('_mix_settle', made, num(i), num(code));
      out.spelled = made;
    }
    if (m.op === 'tome') {
      const pairs = out.pairs;
      const first = e.pairs.findIndex((p) => m.keep.has(p));
      let made = { ...out, pairs: pairs.slice(0, first) };
      for (let i = first; i < pairs.length; i++) made = call('_mix_keep', made, pairs[i].key, bits(pairs[i].val), num(m.codes[i]));
      out.spelled = made;
    }
    if (m.op === 'fill' || m.op === 'keep') {
      const key = e.k === 'setField' ? { k: 'str', v: e.field } : out.idx;
      out.spelled = { k: 'exprStmt', expr: call('_mix_' + m.op, { k: 'ident', name: e.name }, key, bits(out.expr), num(m.code)), line: e.line };
    }
    if (m.op === 'text') out = call('_mix_text', out.args[0]);
    if (m.op === 'add' || m.op === 'is') {
      out = call('_mix_' + m.op, call('_mix_bits', out.l), call('_mix_bits', out.r), num(m.ka), num(m.kb));
      if (m.not) out = { k: 'un', op: 'not', x: out };
      if (m.text) out = call('_mix_text', out);
    }
    if (m.raw) out = call('_mix_raw', out);
    if (m.raw && asWas) out.typedAs = asWas;   // an item of a list keeps the kind of its list
    if (m.asText) out = call('_mix_text', out);
    if (m.op === 'say') out = { k: 'exprStmt', expr: call('_mix_say', out.expr), line: e.line };
    if (m.op === 'values') {
      out.iter = m.how === 'slots' ? call('_mix_slots', out.iter)
        : m.how === 'item' ? call('_mix_values', out.iter.args[0])
        : m.how === 'inside' ? call('_mix_all_' + m.name, out.iter.args[0])
          : call('_mix_all', out.iter.args[0], num(m.how === 'held' ? 1 : 0));
    }
    if (m.box === undefined) return out;
    if (e.k === 'set' || e.k === 'return') { out.expr = pair(out.expr, m.box); return out; }
    // A loop's name or the name after `rescue` gets its value elsewhere.
    const [field, body] = e.k === 'foreach' ? ['name', 'body'] : ['errName', 'rescue_'];
    const plain = `_mix_v_${e[field]}`;
    out[body] = [{ k: 'set', name: e[field], expr: pair({ k: 'ident', name: plain }, m.box), line: e.line }, ...out[body]];
    out[field] = plain;
    return out;
  };
  const program = walk(ast);
  // In these nothing tells the native typing that something is read or written
  // by a key and not by a number. And _mix_open gets lists as well as tomes.
  const byName = (x) => {
    if (!x || typeof x !== 'object') return;
    if ((x.k === 'index' || x.k === 'setIndex') && x.idx.k === 'ident' && x.idx.name === 'k') x.byName = true;
    if (x.k === 'call' && x.name === '_mix_open') x.args[1] = bits(x.args[1]);
    Object.values(x).forEach(byName);
  };
  // A value nobody knows is taken for what the pair next to it is. Natively no
  // text lies below 4 MB, so a small one is a number whatever that says.
  const pairOf = program.find((s) => s.k === 'func' && s.name === '_mix_pair');
  const v = { k: 'ident', name: 'v' };
  pairOf?.body.splice(-1, 0, { k: 'if', cond: { k: 'bin', op: '<', l: v, r: num(0x400000) }, then_: [{ k: 'return', expr: { k: 'list', items: [num(0), v] } }], else_: null });
  for (const s of program) if (s.k === 'func' && (['_mix_item', '_mix_held', '_mix_keep'].includes(s.name) || s.name.startsWith('_mix_inside_'))) byName(s.body);
  return program;
}
