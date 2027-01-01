// Checks an extended sdev v2 program and prints it as canonical v2.
//
// Everything here is resolved before the program runs: record and choice
// types, `needs` / `fails` rows, exhaustive `match`, refinement types and
// ownership. What is left is ordinary v2 plus a few helpers from
// `lang/stdlib/v2/extended.sdev` (embedded as `runtime.mjs`), so every v2
// runtime — seed VM, browser, native — runs it without changes.
//
// v2 decides at compile time whether a value is text, a decimal or a whole
// number. Values read out of a record are invisible to it, so reads whose
// type is known here are printed as `_fx_text(x)` (text), `fneg(fneg(x))`
// (decimal) or `_num(x)` (whole number), which leaves the value alone and tells the compiler its kind.
//
// Generic records, choices and functions are printed once for every set of types
// they are used with, since v2 has to know each value's kind. Their bodies are
// first checked on their own, with types that can only do what `where` says.
//
// `return` / `break` inside a canonical `attempt` leave its handler installed,
// so they are lowered to a flag plus `throw`, and carried on after the block.
//
// Code of a classic program (`ctx.cl`) keeps v1's rules for values without a type, which have
// the type `dyn`; `classic-lower.mjs` prints what is different there.

import { SdevError } from '../v2-lexer.mjs';
import { checkOwnership } from './ownership.mjs';
import { classicLowering } from './classic-lower.mjs';
import { TAKEN } from './classic-names.mjs';

const ANY = { t: 'any' };
const NUM = { t: 'number' };
const FLOAT = { t: 'float' };
const TEXT = { t: 'text' };
const TRUTH = { t: 'truth' };
const DYN = { t: 'dyn' };
export const BUILTIN_TYPES = {
  length: NUM, len: NUM, concat: TEXT, ord: NUM, chr: TEXT, str: TEXT, text: TEXT, has: TRUTH,
  i2f: FLOAT, f2i: NUM, fneg: FLOAT, fabs: FLOAT, fsqrt: FLOAT, fsin: FLOAT, fcos: FLOAT, ftan: FLOAT,
  fexp: FLOAT, flog: FLOAT, fpow: FLOAT, fceil: FLOAT, ffloor: FLOAT, fround: FLOAT, num: FLOAT, fbyte: NUM,
  read_file: TEXT, write_file: NUM, http_get: TEXT, upper: TEXT, lower: TEXT, trim: TEXT, substr: TEXT,
  find: NUM, contains: TRUTH, join: TEXT, replace: TEXT, int: NUM, abs: NUM, min: NUM, max: NUM, sum: NUM, random: NUM,
  split: { t: 'list', of: TEXT }, keys: { t: 'list', of: TEXT }, values: { t: 'list', of: ANY },
  range: { t: 'list', of: NUM }, mklist: { t: 'list', of: ANY },
  // connections, for lang/stdlib/v2/http.sdev; a program knows one by its number
  _fx_lanes: NUM, _lanes: NUM, _num: NUM, // for lang/stdlib/v2/vector.sdev and tensor.sdev
  // what lang/stdlib/v2/picture.sdev and window.sdev are made of (paint.sdev)
  ...Object.fromEntries(['new', 'clip', 'box', 'round_box', 'frame', 'disc', 'stroke', 'path', 'corners', 'put', 'colour_at', 'scaled', 'unpng', 'known_', 'size', 'holes', 'shade',
    'font', 'wide', 'fits', 'write', 'metric'].map((n) => [`_fx_pt_${n}`, NUM])),
  ...Object.fromEntries(['png', 'reason'].map((n) => [`_fx_pt_${n}`, TEXT])),
  // … and its screens (screen.sdev)
  ...Object.fromEntries(['open', 'close', 'more', 'scale', 'window', 'title', 'gone', 'show', 'pointer', 'copy', 'paste', 'full', 'file', 'note', 'tell', 'dark'].map((n) => [`_fx_sc_${n}`, NUM])),
  // … and what is in them (interface.sdev)
  ...Object.fromEntries(['again', 'all_closed', 'avatar', 'badge', 'begin', 'board', 'box', 'button', 'canvas', 'check', 'clicked', 'close_popovers', 'closing', 'context', 'colour', 'coming', 'damage', 'dark', 'dialog', 'divider', 'done', 'end', 'event', 'first', 'focus', 'focused', 'glide_named', 'grid', 'has_file', 'high', 'hovered', 'is_off', 'key', 'key_of', 'last', 'list', 'list_end', 'list_row', 'middle_x', 'middle_y', 'new', 'or_card', 'or_heading', 'pad', 'paint', 'pick', 'picture', 'place', 'popover', 'progress', 'radio', 'read_out', 'say_tip', 'saying', 'scale', 'scroll_to', 'section', 'set_colour', 'shape', 'shortcut', 'slider', 'space', 'speaks', 'stay', 'still', 'style', 'submitted', 'switch', 'tabs', 'take', 'text', 'time', 'timer', 'timer_start', 'toast', 'turning', 'wake_in', 'want_close', 'want_copy', 'want_file', 'want_full', 'want_note', 'want_title', 'wide'].map((n) => [`_fx_ui_${n}`, NUM])),
  ...Object.fromEntries(['field', 'file', 'focus_label', 'label', 'note_text', 'taken', 'tell', 'value'].map((n) => [`_fx_ui_${n}`, TEXT])),
  _fx_sc_next: { t: 'list', of: NUM }, _fx_sc_event_text: TEXT, _fx_sc_trouble: TEXT, _fx_sc_utf8: TEXT,
  _fx_net_kind: NUM, _fx_net_open: NUM, _fx_net_listen: NUM, _fx_net_port: NUM, _fx_net_accept: NUM, _fx_net_read: TEXT,
  _fx_net_write: NUM, _fx_net_close: NUM, _fx_net_why: TEXT, _fx_net_fetch: TEXT, _fx_net_in: NUM,
  // HTTP/2 (lang/stdlib/v2/http2.sdev), the same way
  _fx_h2_join: NUM, _fx_h2_ask: { t: 'list', of: TEXT }, _fx_h2_serve: NUM, _fx_h2_next: NUM, _fx_h2_request: { t: 'list', of: TEXT },
  _fx_h2_reply: NUM, _fx_h2_piece: NUM, _fx_h2_done: NUM, _fx_h2_forget: NUM,
  _fx_h2_begin: NUM, _fx_h2_send: NUM, _fx_h2_message: { t: 'list', of: TEXT }, _fx_h2_told: { t: 'list', of: TEXT },
  _fx_h2_wanted: NUM, _fx_h2_end: NUM,
  // what lang/stdlib/v2/crypto.sdev is made of (crypt.sdev)
  ...Object.fromEntries(['random', 'argon2id_best', 'scrypt_best', 'pbkdf2_best', 'of', 'hmac_of', 'hkdf_of', 'of_md5', 'of_sha1', 'of_sha256', 'of_sha384',
    'of_sha512', 'of_sha3_256', 'of_sha3_384', 'of_sha3_512', 'of_shake', 'of_blake2b', 'of_blake2s', 'of_blake3', 'of_blake3_keyed', 'blake3_derive',
    'hmac_sha256', 'hmac_sha384', 'hmac_sha512', 'siphash', 'done', 'hex', 'base64', 'chacha_seal', 'gcm_seal', 'x25519', 'x25519_public',
    'ed_public', 'ed_sign'].map((n) => [`_fx_cr_${n}`, TEXT])),
  ...Object.fromEntries(['random_below', 'begin', 'more', 'fork', 'same', 'all_zero', 'time', 'ed_verify'].map((n) => [`_fx_cr_${n}`, NUM])),
  ...Object.fromEntries(['unhex', 'unbase64', 'chacha_open', 'gcm_open'].map((n) => [`_fx_cr_${n}`, { t: 'list', of: TEXT }])),
  // what lang/stdlib/v2/compress.sdev, zip.sdev and tar.sdev are made of (pack.sdev)
  ...Object.fromEntries(['crc32_table', 'crc32c_table', 'crc', 'adler', 'xxh32', 'new_raw', 'new_zlib', 'new_gzip', 'new_packing', 'new_zstd', 'new_zstd_with', 'zstd_open', 'new_lz4', 'new_lz4_block', 'new_snappy', 'new_snappy_frames', 'new_xz', 'new_brotli', 'list', 'letters_13', 'new_texts', 'text_add', 'texts_size'].map((n) => [`_fx_pk_${n}`, NUM])),
  ...Object.fromEntries(['low_first', 'high_first', 'from_words', 'gzip', 'zlib', 'raw', 'pack', 'zstd', 'lz4', 'lz4_block_of', 'snappy', 'snappy_frames', 'xz', 'texts_all', 'crc64_of'].map((n) => [`_fx_pk_${n}`, TEXT])),
  _fx_pk_zstd_about: { t: 'list', of: NUM },
  ...Object.fromEntries(['try', 'whole'].map((n) => [`_fx_pk_${n}`, { t: 'list', of: TEXT }])),
};
// Only bare-metal builds have these; every other name must be defined or built in.
const HARDWARE = /^(?:(?:peek|poke)(?:8|16|32|64)|barrier|asm)$/;
const SUM_OPS = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '%': 'mod' };
const NOTHING = new Map();
// What tasks share: these are handed on as they are, everything else is copied.
const HANDLES = { channel: 'a channel', task: 'a task', shared: 'a shared value' };
/** ways to use them: arguments, what comes back */
const HANDLE_METHODS = {
  channel: { send: 1, try_send: 1, receive: 0, try_receive: 0, close: 0, waiting: 0, closed: 0 },
  task: { join: 0, cancel: 0, done: 0 },
  shared: { get: 0, set: 1, change: 1, wait_for: 1 },
};
// Words around a calculation with whole numbers, and what the helpers in extended.sdev are
// called that do it: exact fails when something does not fit, clamped stops at the largest or
// smallest number, wrapped starts again at the other end.
const SUMS = { exact: 'ex', clamped: 'cl', wrapped: 'wr' };
// What the built-in functions take, for a gap among their arguments (the last one repeats).
const GAP_ARGS = {
  __proto__: null, upper: [TEXT], lower: [TEXT], trim: [TEXT], int: [TEXT], num: [TEXT], concat: [TEXT], find: [TEXT], contains: [TEXT], split: [TEXT], replace: [TEXT],
  substr: [TEXT, NUM], ord: [TEXT, NUM], join: [{ t: 'list', of: TEXT }, TEXT], read_file: [TEXT], write_file: [TEXT], http_get: [TEXT],
  abs: [NUM], min: [NUM], max: [NUM], range: [NUM], chr: [NUM], random: [NUM], i2f: [NUM], sum: [{ t: 'list', of: NUM }],
  f2i: [FLOAT], fsqrt: [FLOAT], fround: [FLOAT], ffloor: [FLOAT], fceil: [FLOAT], fabs: [FLOAT],
};
const TAPE = { pick: NUM, between: NUM, truth: TRUTH, text: TEXT, list: { t: 'list', of: NUM }, one_of: ANY, draw: ANY };

export function lowerProgram(ast, opts = {}) {
  const testMode = opts.mode === 'test';
  const classic = ast.some((n) => n.cl);
  // the gaps found so far go along with a mistake: the editor shows both
  const err = (msg, line) => { throw Object.assign(new SdevError(msg.replace(/\bv_([\p{L}\p{N}_]+)/gu, (all, n) => (Object.hasOwn(BUILTIN_TYPES, n) || TAKEN.has(n) ? n : all)).replace(/\b_cl_(?:in_\p{L}[\p{L}\p{N}]*_)?(?!essence_)|(?<=[\p{L}\p{N}])__(?:\d+|in)\b/gu, ''), line), { gaps: [...gaps.values()], typeGaps: typesMissing() }); };
  const gaps = new Map();       // id → { line, message, type, note, fits }, see gap()
  const missing = new Map();    // id → { id, line, note, owner, given, used }, see findMissing()
  findMissing(ast, null);       // before types are resolved, which changes the tree

  // ── symbol tables ────────────────────────────────────────────────────
  const types = new Map();      // records, choices, refinements
  const cases = new Map();      // case name → { choice, name, fields }
  const funcs = new Map();      // name → signature
  const services = new Map();
  const layers = new Map();
  const bundles = new Map();
  const models = new Map();
  const tests = [];
  const kinds = [];
  const templates = new Map();  // records and choices with `of T`
  const traits = new Map();
  const impls = [];
  const main = [];
  const globals = new Map();
  const once = new Set();
  const essences = new Map();   // classic only
  const calls = new Map();      // call → the copy or method it turned out to be, for the ownership checks

  const declareType = (n) => {
    if (types.has(n.name) || templates.has(n.name) || traits.has(n.name)) err(`${n.name} is declared twice`, n.line);
    (n.tparams ? templates : types).set(n.name, n);
  };
  const addCase = (c) => {
    if (cases.has(c.name)) err(`the case ${c.name} is declared twice`, c.line);
    cases.set(c.name, c);
  };
  const T1 = { t: 'any' };
  for (const c of [
    { name: 'Some', choice: 'maybe', fields: [{ name: 'val', type: T1 }] },
    { name: 'None', choice: 'maybe', fields: [] },
    { name: 'Ok', choice: 'result', fields: [{ name: 'val', type: T1 }] },
    { name: 'Err', choice: 'result', fields: [{ name: 'err', type: T1 }] },
  ]) cases.set(c.name, { ...c, builtin: true });
  for (const r of [
    { name: 'Timeout', fields: [{ name: 'after', type: NUM }] },
    { name: 'BadJson', fields: [{ name: 'why', type: TEXT }] },
    { name: 'BadArgs', fields: [{ name: 'why', type: TEXT }] },
    { name: 'BadNumber', fields: [{ name: 'why', type: TEXT }] },
  ]) types.set(r.name, { k: 'record', derive: ['show', 'eq'], line: 0, builtin: true, ...r });

  for (const n of ast) {
    switch (n.k) {
      case 'record':
        if (types.get(n.name)?.builtin) types.delete(n.name);
        declareType(n);
        if (n.once) once.add(n.name);
        break;
      case 'choice':
        declareType(n);
        for (const c of n.cases) addCase({ ...c, choice: n.name, tmpl: n.tparams ? n : null });
        break;
      case 'type': declareType(n); break;
      case 'func':
        if (funcs.has(n.name)) err(`duplicate function ${n.name}`, n.line);
        funcs.set(n.name, n);
        break;
      case 'service': services.set(n.name, n); break;
      case 'layer': layers.set(n.name, n); break;
      case 'bundle': bundles.set(n.name, n); break;
      case 'model': models.set(n.name, n); break;
      case 'test': tests.push(n); break;
      case 'kind': kinds.push(n); break;
      case 'trait':
        if (types.has(n.name) || templates.has(n.name) || traits.has(n.name)) err(`${n.name} is declared twice`, n.line);
        traits.set(n.name, n);
        break;
      case 'implement': impls.push(n); break;
      case 'essence':
        if (essences.has(n.name) || types.has(n.name)) err(`${n.name} is declared twice`, n.line);
        essences.set(n.name, n);
        for (const m of n.methods) funcs.set(`_cl_in_${n.name}_${m.name}`, Object.assign(m, { id: `_cl_in_${n.name}_${m.name}`, essence: n.name }));
        main.push(n);
        break;
      default: main.push(n);
    }
  }

  const base = (t) => {
    if (t?.t !== 'name') return t ?? ANY;
    const d = types.get(t.name);
    if (!d) err(`there is no type called ${t.name}`, t.line);
    return d.k !== 'type' ? t : t.guess ? unsure(base(d.base)) : base(d.base);
  };
  // Types that are worked out and not written down can be wrong: `set best to 0`
  // may be followed by a tome. Such a type carries `guess`; it still decides how
  // a value is printed, but no program is refused because of it.
  const unsure = (t) => (t.t === 'any' || t.t === 'dyn' ? t : { ...t, guess: true, ...(t.of && { of: unsure(t.of) }) });
  /** certainly a list (or maybe, …), but what is inside is a guess */
  const unsureInside = (t) => (t.t === 'dyn' ? t : t.of ? { ...t, of: unsure(t.of) } : unsure(t));
  /** is some part of this type a guess, or not known at all? */
  const doubtful = (t) => t.t !== 'dyn' && (t.t === 'any' || Boolean(t.guess) || (t.of ? doubtful(t.of) : false));
  /** the type of a value that is one or the other; `a` is known */
  const either = (a, b) => (b.t === 'any' || b.guess || !sameType(base(a), base(b)) ? unsure(a) : holes(b) || doubtful(b) ? unsureInside(a) : a);
  // A list written out here holds just these items, and `made` says that this is
  // the only reason they are known: once the list has a name, see `see`.
  const kept = (t) => (t.t === 'dyn' ? t : t.of ? unsureInside(t) : t);
  const listOf = (t) => ({ t: 'list', of: t.t === 'any' ? t : { ...kept(t), made: true } });
  const mentions = (t, names) => Boolean(t) && (t.t === 'name' && names.includes(t.name) || mentions(t.of, names) || mentions(t.ret, names) || [...t.args ?? []].some((x) => mentions(x, names)));
  const PLAIN = new Set(['text', 'number', 'float', 'truth', 'list']);
  /** certainly a value without fields */
  const plain = (t) => !t.guess && PLAIN.has(base(t).t) && !base(t).guess;
  const plainName = (t) => (base(t).t === 'list' ? 'list' : typeName(base(t)));
  const refined = (t) => (t?.t === 'name' && types.get(t.name)?.k === 'type' ? types.get(t.name) : null);
  const typeName = (t) => {
    switch (t.t) {
      case 'name': return types.get(t.name)?.label ?? t.name;
      case 'list': return `list of ${typeName(t.of)}`;
      case 'maybe': return `maybe ${typeName(t.of)}`;
      case 'float': return 'decimal';
      case 'any': return 'anything';
      case 'dyn': return t.of ? `list of ${typeName(t.of)}` : t.is ?? 'anything';
      case 'dynref': return `any ${t.name}`;
      case 'channel': case 'task': case 'shared': return `${t.t} of ${typeName(t.of)}`;
      case 'fn': return `function${t.args?.length ? ` from ${t.args.map(typeName).join(' and ')}` : ''}${t.ret.t === 'any' ? '' : ` to ${typeName(t.ret)}`}`;
      default: return t.t;
    }
  };

  // ── generics and traits ──────────────────────────────────────────────
  // What every type may be asked for with `can`, next to the program's traits.
  const ABILITIES = new Set(['show', 'eq', 'order', 'json', 'hash', 'default', 'calculate']);
  const SELF = { t: 'name', name: 'Self' };
  const BY_HAND = new Map([
    ['show', { params: [], returns: TEXT }],
    ['eq', { params: [{ name: 'other', type: SELF }], returns: TRUTH }],
    ['order', { params: [{ name: 'other', type: SELF }], returns: NUM }],
  ]);
  for (const [n, m] of BY_HAND) {
    traits.set(n, { k: 'trait', name: n, builtin: true, supers: [], assocs: [], line: 0, methods: [
      { name: n, params: [{ name: 'self', type: ANY }, ...m.params], returns: m.returns, needs: [], fails: [], where: [], tparams: null, body: null },
    ] });
  }
  // a problem that may be gone once more types are known; it counts if it is still there at the end
  let pending = null;
  const soft = (msg, line) => { pending ??= { msg, line }; };
  const later = [];
  let ready = false;
  const afterwards = (f) => { if (ready) f(); else later.push(f); };

  /** one text per type, the same for equal types */
  const typeId = (t) => (t.t === 'dyn' ? t.gap ? `todo ${t.gap}` : 'dyn' : t.gap ? `todo ${t.gap}` : t.t === 'name' ? t.name : t.of ? `${t.t} of (${typeId(t.of)})` : t.t === 'dynref' ? `any ${t.name}` : t.t === 'fn' ? `fn(${(t.args ?? [ANY]).map(typeId).join(',')})(${typeId(t.ret)})` : t.t);
  const deep = (t) => (t.t === 'dyn' ? 0 : t.of ? 1 + deep(t.of) : t.t === 'fn' ? 1 + Math.max(0, ...(t.args ?? []).map(deep), deep(t.ret)) : t.t === 'name' && types.get(t.name)?.args ? 1 + Math.max(0, ...types.get(t.name).args.map(deep)) : 0);
  /** a written type with every type parameter in `env` filled in */
  function resolve(t, env = NOTHING) {
    if (!t) return t;
    const line = t.line;
    switch (t.t) {
      case 'list': case 'maybe': case 'channel': case 'task': case 'shared': return { ...t, of: resolve(t.of, env) };
      case 'dyn': return t.of ? { ...t, of: resolve(t.of, env) } : t;
      case 'fn': return { ...t, args: t.args && t.args.map((x) => resolve(x, env)), ret: resolve(t.ret, env) };
      case 'dynref': {
        const d = traits.get(t.name);
        if (!d || d.builtin) err(`there is no trait called ${t.name}`, line);
        for (const m of withSupers(d).flatMap((x) => x.methods)) {
          const self = (x) => !!x && (x.t === 'name' && x.name === 'Self' || [x.of, x.ret, ...(x.args ?? [])].some((y) => y && self(y)));
          if (m.tparams || !hasSelf(m) || m.params.slice(1).some((q) => self(q.type)) || self(m.returns)) err(`any ${t.name} cannot be used, because ${m.name} depends on the exact type — use a type parameter with \`where T can ${t.name}\``, line);
        }
        if (withSupers(d).some((x) => x.assocs.length)) err(`any ${t.name} cannot be used, because ${t.name} has a type of its own — use a type parameter with \`where T can ${t.name}\``, line);
        return t;
      }
      case 'assocref': return assoc(resolve(t.owner, env), t.name, line);
      case 'name': {
        if (env.has(t.name)) {
          if (t.args) err(`${t.name} does not take types`, line);
          return env.get(t.name);
        }
        const g = templates.get(t.name);
        if (g) {
          if (!t.args) err(`${t.name} needs ${g.tparams.length} type(s) — write ${t.name} of ${g.tparams.join(' and ')}`, line);
          if (t.args.length !== g.tparams.length) err(`${t.name} needs ${g.tparams.length} type(s), but ${t.args.length} given`, line);
          return instType(g, t.args.map((x) => resolve(x, env)), line);
        }
        if (traits.has(t.name)) err(`${t.name} is a trait, not a type — write \`any ${t.name}\`, or a type parameter with \`where T can ${t.name}\``, line);
        if (!types.has(t.name)) err(`there is no type called ${t.name}`, line);
        if (t.args) err(`${t.name} does not take types`, line);
        return t;
      }
      default: return t;
    }
  }
  /** a generic record or choice with its types filled in */
  function instType(g, args, line) {
    const key = `${g.name} of ${args.map((x) => (typeId(x).includes(' ') ? `(${typeId(x)})` : typeId(x))).join(' and ')}`;
    const t = { t: 'name', name: key, line };
    if (types.has(key)) return t;
    if (args.some((x) => deep(x) > 12)) err(`${g.name} keeps making new types without end`, line);
    const env = new Map(g.tparams.map((n, i) => [n, args[i]]));
    const d = { ...g, tparams: null, generic: g.name, args, key, label: `${g.name} of ${args.map((x) => (typeName(x).includes(' ') ? `(${typeName(x)})` : typeName(x))).join(' and ')}` };
    types.set(key, d);
    if (g.once) once.add(key);
    const fields = (fs) => fs.map((f) => ({ ...f, type: resolve(f.type, env) }));
    if (g.k === 'record') d.fields = fields(g.fields); else d.cases = g.cases.map((c) => ({ ...c, choice: key, fields: fields(c.fields) }));
    afterwards(() => checkWhere(g.where, env, g.name, line, false));
    return t;
  }
  const openType = (g) => instType(g, g.tparams.map(() => ANY), g.line);

  const hasSelf = (m) => m.params[0]?.name === 'self';
  /** a trait and everything it builds on */
  function withSupers(d, seen = new Set()) {
    if (seen.has(d.name)) return [];
    seen.add(d.name);
    return [d, ...d.supers.filter((x) => !ABILITIES.has(x.name)).flatMap((x) => withSupers(traitOf(x.name, x.line), seen))];
  }
  function traitOf(n, line) {
    const d = traits.get(n);
    if (!d) err(`there is no trait called ${n}`, line);
    return d;
  }
  /** the names in `can a and b`, with what those build on */
  function abilitySet(list, out = new Set()) {
    for (const a of list) {
      if (out.has(a.name)) continue;
      if (!ABILITIES.has(a.name)) traitOf(a.name, a.line);
      out.add(a.name);
      if (!ABILITIES.has(a.name)) abilitySet(traits.get(a.name).supers, out);
    }
    return out;
  }
  const isParam = (t) => t.t === 'name' && types.get(t.name)?.k === 'param';
  /** can values of type t do this? (never asked for `anything`) */
  function can(t, what) {
    const b = base(t);
    if (b.t === 'dyn') return ABILITIES.has(what);
    if (isParam(b)) return types.get(b.name).can.has(what);
    if (b.t === 'dynref' && abilitySet([{ name: b.name }]).has(what)) return !ABILITIES.has(what) || what === 'show';
    if (!ABILITIES.has(what)) return findImpl(t, what) !== null;
    if (what === 'calculate') return b.t === 'number' || b.t === 'float';
    if (b.t === 'number' || b.t === 'float' || b.t === 'text' || b.t === 'truth') return true;
    if (b.t in HANDLES) return what === 'show' || what === 'eq';
    if (b.of) return what === 'default' || (what !== 'order' && b.of.t !== 'any' && can(b.of, what));
    if (b.t !== 'name') return false;
    const d = types.get(b.name);
    if (d.builtin) return what === 'show' || what === 'eq';
    return (BY_HAND.has(what) && findImpl(b, what) !== null) || (d.derive.includes(what) && (d.args ?? []).every((x) => x.t === 'any' || can(x, what)));
  }
  function checkWhere(where, env, who, line, strict = true) {
    for (const w of where ?? []) {
      const t = resolve(w.target, env);
      for (const a of w.can) {
        if (!ABILITIES.has(a.name)) traitOf(a.name, a.line);
        if (t.t === 'any') { if (strict) soft(`cannot tell which type ${typeText(w.target)} is here, so ${who} cannot know that it can ${a.name} — give it a type`, line); continue; }
        if (!can(t, a.name) && !seenLater(t, a.name)) err(isParam(base(t)) ? `${who} asks that ${typeText(w.target)} can ${a.name}, but nothing says so for ${typeName(t)} — add \`where ${typeName(t)} can ${a.name}\`` : `${who} asks that ${typeText(w.target)} can ${a.name}, but ${typeName(t)} cannot`, line);
      }
    }
  }
  const typeText = (t) => (t.t === 'assocref' ? `${typeText(t.owner)}.${t.name}` : t.t === 'name' ? t.name : typeName(t));

  /** the values for an implementation's own type parameters, or null when it is for another type */
  function matchTarget(pat, t, params, env = new Map()) {
    // `list of T` of classic code and v2's are both a list here
    if (pat.of && t.of && ((pat.t === 'dyn' && t.t === 'list') || (pat.t === 'list' && t.t === 'dyn'))) return matchTarget(pat.of, t.of, params, env);
    if (pat.t === 'dyn' && t.t === 'dyn') return pat.of ? matchTarget(pat.of, t.of ?? DYN, params, env) : env;
    if (pat.t === 'name' && params.has(pat.name)) {
      if (env.has(pat.name)) return typeId(env.get(pat.name)) === typeId(t) ? env : null;
      return env.set(pat.name, t);
    }
    if (pat.t !== t.t) return null;
    if (pat.of) return matchTarget(pat.of, t.of, params, env);
    if (pat.t === 'name') {
      if (!pat.args) return pat.name === t.name ? env : null;
      const d = types.get(t.name);
      if (d?.generic !== pat.name) return null;
      return pat.args.every((x, i) => matchTarget(x, d.args[i], params, env)) ? env : null;
    }
    return typeId(pat) === typeId(t) ? env : null;
  }
  /** v1's values without a type show their kind only when the program runs, and the trait's method is looked up then */
  const seenLater = (t, trait) => t.t === 'dyn' && traits.has(trait) && !traits.get(trait).builtin && impls.some((i) => i.trait === trait);
  const looking = new Set();
  /** the `implement` that gives type t this trait: { impl, env, self } or null */
  function findImpl(t, trait) {
    const key = `${trait}/${typeId(t)}`;
    if (looking.has(key)) return null;
    looking.add(key);
    try {
      for (const self of refined(t) ? [t, base(t)] : [t]) {
        for (const i of impls) {
          if (i.trait !== trait) continue;
          const env = matchTarget(i.target, self, i.params);
          if (!env || !i.where.every((w) => { const x = resolve(w.target, env); return w.can.every((a) => x.t !== 'any' && (can(x, a.name) || seenLater(x, a.name))); })) continue;
          return { impl: i, self, env: ownTypes(i, env, self) };
        }
      }
      return null;
    } finally { looking.delete(key); }
  }
  /** `Self` and the types an implementation names, added to its parameters */
  function ownTypes(impl, env, self) {
    const out = new Map(env).set('Self', self);
    for (const a of traits.get(impl.trait).assocs) if (impl.assocs.has(a.name)) out.set(a.name, resolve(impl.assocs.get(a.name), out));
    return out;
  }
  /** T.Item */
  function assoc(owner, n, line) {
    const found = [...traits.values()].filter((d) => d.assocs.some((a) => a.name === n) && owner.t !== 'any' && can(owner, d.name));
    if (!found.length) err(`${typeName(owner)} has no type called ${n}`, line);
    if (isParam(base(owner))) return param(`${base(owner).name}.${n}`, `${typeName(owner)}.${n}`, abilitySet(found[0].assocs.find((a) => a.name === n).can));
    return findImpl(owner, found[0].name).env.get(n);
  }
  /** a type nothing is known about, except what it can do */
  function param(key, label, abilities) {
    if (!types.has(key)) types.set(key, { k: 'param', name: key, label, can: new Set(), fields: [], cases: [], derive: [], line: 0 });
    for (const a of abilities) types.get(key).can.add(a);
    return { t: 'name', name: key };
  }
  /** stand-ins for the type parameters of something generic, used to check it on its own */
  function rigid(names, where, owner, env = new Map()) {
    const out = new Map(env);
    for (const n of names ?? []) {
      if (types.has(n) || templates.has(n) || traits.has(n)) err(`${n} is already the name of a type, so it cannot stand for any type here`, owner.line);
      out.set(n, param(`${n}·${owner.id}`, n, []));
    }
    for (const w of where ?? []) {
      const abilities = abilitySet(w.can);
      const t = resolve(w.target, out);
      if (isParam(t)) param(t.name, types.get(t.name).label, abilities);
    }
    return out;
  }
  /** what a trait's own names mean for one type */
  const traitEnv = (d, self) => new Map([['Self', self], ...d.assocs.map((a) => [a.name, assoc(self, a.name, a.line)])]);

  /** read type parameters off a value's type: `list of T` against `list of text` */
  function unify(pat, t, env, params, touched, clash) {
    if (!pat || !t) return;
    if (pat.t === 'name' && params.has(pat.name)) {
      touched.add(pat.name);
      if (t.t === 'any') return;
      const old = env.get(pat.name);
      if (!old || holes(old) > holes(t) && sameType(old, t)) { env.set(pat.name, t); return; }
      if (typeId(old) === typeId(t) || (old.t === 'name' && t.t === 'name' && old.name !== t.name && sameType(old, t))) return;
      const a = base(old);
      const b = base(t);
      // of a classic value and one with a type, the type counts: the other one is looked at when it runs
      if (a.t === 'dyn' || b.t === 'dyn') { if (b.t !== 'dyn') env.set(pat.name, t); return; }
      if (sameType(a, b)) env.set(pat.name, refined(old) || refined(t) ? a : old);
      else if (a.t === 'number' && b.t === 'float') env.set(pat.name, b);
      else if (!(a.t === 'float' && b.t === 'number')) clash(pat.name, old, t);
      return;
    }
    const b = base(t);
    if (pat.t === 'dyn') { if (pat.of) unify(pat.of, b.of ?? DYN, env, params, touched, clash); return; }
    if (b.t === 'dyn' && (pat.of || pat.args || pat.t === 'fn')) { const all = (x) => { if (x.t === 'name' && params.has(x.name)) unify(x, DYN, env, params, touched, clash); [x.of, x.ret, ...(x.args ?? [])].forEach((y) => y && all(y)); }; if (b.of && pat.t === 'list') unify(pat.of, b.of, env, params, touched, clash); else all(pat); return; }
    if (pat.of && b.t === pat.t) unify(pat.of, b.of, env, params, touched, clash);
    else if (pat.of && b.t === 'any') unify(pat.of, ANY, env, params, touched, clash);
    else if (pat.t === 'fn' && b.t === 'fn') { pat.args?.forEach((x, i) => unify(x, b.args?.[i] ?? ANY, env, params, touched, clash)); unify(pat.ret, b.ret, env, params, touched, clash); } else if (pat.args && pat.t === 'name') {
      const d = b.t === 'name' ? types.get(b.name) : null;
      if (d?.generic === pat.name) pat.args.forEach((x, i) => unify(x, d.args[i], env, params, touched, clash));
      else if (b.t === 'any') pat.args.forEach((x) => unify(x, ANY, env, params, touched, clash));
    }
  }
  /** how much of a type is still unknown */
  const holes = (t) => (t.t === 'any' ? 1 : t.t === 'dyn' ? 0 : t.of ? holes(t.of) : t.t === 'name' ? (types.get(t.name)?.args ?? []).reduce((n, x) => n + holes(x), 0) : 0);

  // implementations: which capital names in the target are its own parameters
  /** nothing was said about this type */
  const unsaid = (t) => t.t === 'any' || (t.t === 'dyn' && !t.of && !t.is && !t.gap);
  const addMissing = (list) => { for (const q of list) if (q.name === 'self' && unsaid(q.type)) q.type = SELF; };
  for (const d of traits.values()) for (const m of d.methods) addMissing(m.params);
  for (const [n, i] of impls.entries()) {
    if (ABILITIES.has(i.trait) && !BY_HAND.has(i.trait)) err(`${i.trait} cannot be written by hand — add \`deriving ${i.trait}\` to the type`, i.line);
    const d = traitOf(i.trait, i.line);
    i.id = `impl${n}`;
    i.params = new Set();
    const walk = (t) => {
      if (t.t === 'name' && !types.has(t.name) && !templates.has(t.name) && !traits.has(t.name)) i.params.add(t.name);
      [t.of, t.ret, ...(t.args ?? [])].forEach((x) => x && walk(x));
    };
    walk(i.target);
    if (i.target.t === 'name' && i.params.has(i.target.name) && !i.where.some((w) => w.target.t === 'name' && w.target.name === i.target.name)) err(`there is no type called ${i.target.name}`, i.line);
    if (i.target.t === 'any' || i.target.t === 'fn' || i.target.t === 'tome') err(`${typeName(i.target)} cannot have traits of its own`, i.line);
    if (d.builtin && i.target.t !== 'name') err(`${i.trait} for ${typeName(i.target)} is built in and cannot be replaced`, i.line);
    for (const m of i.methods) {
      addMissing(m.params);
      const tm = d.methods.find((x) => x.name === m.name);
      if (!tm) err(`${i.trait} has no method called ${m.name}`, m.line);
      if (tm.params.length !== m.params.length) err(`${i.trait}.${m.name}: expected ${tm.params.length} parameters, got ${m.params.length}`, m.line);
      if (hasSelf(tm) !== hasSelf(m)) err(`${i.trait}.${m.name}: self must come first here exactly when it does in the trait`, m.line);
      if ((tm.tparams?.length ?? 0) !== (m.tparams?.length ?? 0)) err(`${i.trait}.${m.name}: expected ${tm.tparams?.length ?? 0} type parameters, got ${m.tparams?.length ?? 0}`, m.line);
      for (const x of m.fails) if (!tm.fails.includes(x)) err(`${m.name} fails with ${x}, but ${i.trait}.${m.name} does not say so`, m.line);
      for (const x of m.needs) if (!tm.needs.includes(x)) err(`${m.name} needs ${x}, but ${i.trait}.${m.name} does not say so`, m.line);
      const names = new Map((tm.tparams ?? []).map((x, k) => [x, m.tparams[k]]));
      const renamed = (t) => (!t ? t : t.t === 'name' && names.has(t.name) ? { ...t, name: names.get(t.name) } : { ...t, ...(t.of && { of: renamed(t.of) }), ...(t.ret && { ret: renamed(t.ret) }), ...(t.owner && { owner: renamed(t.owner) }), ...(t.args && { args: t.args.map(renamed) }) });
      m.asked = { params: tm.params.map((q) => renamed(q.type)), returns: renamed(tm.returns) };
      m.params.forEach((q, k) => {
        if (unsaid(q.type)) q.type = m.asked.params[k];
        const mode = tm.params[k].mode;
        if (q.mode && q.mode !== mode) err(`${i.trait}.${m.name}: ${q.name} is \`${q.mode}\` here but not in the trait`, m.line);
        q.mode = mode;
      });
      m.returns ??= m.asked.returns;
      m.fails = tm.fails;
      m.needs = tm.needs;
      if (!m.where.length) m.where = tm.where.map((w) => ({ ...w, target: renamed(w.target) }));
    }
    for (const m of d.methods) if (!m.body && !i.methods.some((x) => x.name === m.name)) err(`${typeText(i.target)} is missing ${i.trait}.${m.name}`, i.line);
    for (const a of d.assocs) if (!i.assocs.has(a.name)) err(`${typeText(i.target)} does not say what ${i.trait}.${a.name} is — add \`type ${a.name} is …\``, i.line);
    for (const a of i.assocs.keys()) if (!d.assocs.some((x) => x.name === a)) err(`${i.trait} has no type called ${a}`, i.line);
    if (d.builtin) {
      const own = types.get(i.target.name) ?? templates.get(i.target.name);
      if (own?.derive?.includes(i.trait)) err(`${i.target.name} already derives ${i.trait} — leave out one of the two`, i.line);
    }
  }
  const overlap = (a, pa, b, pb) => (a.t === 'name' && pa.has(a.name)) || (b.t === 'name' && pb.has(b.name))
    || (a.t === b.t && (a.of ? overlap(a.of, pa, b.of, pb) : a.t !== 'name' ? true : a.name === b.name && (a.args ?? []).every((x, k) => overlap(x, pa, b.args[k], pb))));
  impls.forEach((a, n) => { for (const b of impls.slice(0, n)) if (a.trait === b.trait && overlap(a.target, a.params, b.target, b.params)) err(`${a.trait} is already implemented for ${typeText(b.target)} on line ${b.line}`, a.line); });

  for (const d of [...types.values()]) {
    if (d.k === 'record') d.fields.forEach((f) => { f.type = resolve(f.type); });
    if (d.k === 'choice') d.cases.forEach((c) => c.fields.forEach((f) => { f.type = resolve(f.type); }));
    if (d.k === 'type') d.base = resolve(d.base);
  }
  for (const g of templates.values()) if (g.k === 'choice') for (const c of g.cases) { const open = cases.get(c.name); open.fields = types.get(openType(g).name).cases.find((x) => x.name === c.name).fields; }
  const allFuncs = [
    ...funcs.values(),
    ...[...layers.values()].flatMap((l) => l.ops),
    ...kinds.flatMap((k) => k.methods),
    ...[...traits.values()].flatMap((d) => d.methods).map((m) => ({ ...m, tparams: m.tparams ?? [] })),
    ...[...services.values()].flatMap((s) => s.ops),
  ];
  for (const f of [...[...layers.values()].flatMap((l) => l.ops), ...kinds.flatMap((k) => k.methods), ...[...services.values()].flatMap((x) => x.ops)]) {
    if (f.tparams) err(`${f.name} belongs to something else, so it cannot have type parameters — write a function of its own`, f.line);
  }
  for (const f of allFuncs) {
    // a classic function that does not say what it returns gives a classic value
    if (f.cl && !f.returns && f.body) f.returns = DYN;
    if (!f.tparams) {
      f.params.forEach((q) => { q.type = resolve(q.type); });
      if (f.returns) f.returns = resolve(f.returns);
    }
    for (const s of f.needs) if (!services.has(s) && !bundles.has(s)) err(`${f.name} needs ${s}, but there is no service called ${s}`, f.line);
    for (const e of f.fails) if (!types.has(e) && !cases.has(e)) err(`${f.name} fails with ${e}, but there is no record or case called ${e}`, f.line);
  }
  for (const l of layers.values()) {
    l.params.forEach((q) => { q.type = resolve(q.type); });
    const s = services.get(l.service);
    if (!s) err(`layer ${l.name} is for ${l.service}, but there is no service called ${l.service}`, l.line);
    l.wraps = l.needs.includes(l.service);
    for (const o of l.ops) {
      const so = s.ops.find((x) => x.name === o.name);
      if (!so) err(`${l.service} has no operation called ${o.name}`, o.line);
      if (so.params.length !== o.params.length) err(`${l.name}.${o.name}: expected ${so.params.length} parameters like ${l.service}.${o.name}, got ${o.params.length}`, o.line);
      so.params.forEach((q, i) => { if (unsaid(o.params[i].type)) o.params[i].type = q.type; });
      if (!o.returns || o.cl && unsaid(o.returns)) o.returns = so.returns ?? o.returns;
      for (const e of o.fails) if (!so.fails.includes(e)) err(`${l.name}.${o.name} fails with ${e}, but ${l.service}.${o.name} does not say so`, o.line);
    }
    if (!l.wraps) for (const so of s.ops) if (!l.ops.some((o) => o.name === so.name)) err(`layer ${l.name} is missing ${l.service}.${so.name}`, l.line);
  }
  const expandNeeds = (list) => {
    const out = new Set();
    for (const n of list) {
      if (services.has(n)) out.add(n);
      else for (const i of bundles.get(n)?.items ?? []) for (const s of layerServices(i)) out.add(s);
    }
    return out;
  };
  function layerServices(item) {
    if (bundles.has(item.name)) return bundles.get(item.name).items.flatMap(layerServices);
    const l = layers.get(item.name);
    if (!l) err(`there is no layer called ${item.name}`, item.line);
    return [l.service];
  }
  function flatLayers(items) {
    return items.flatMap((i) => (bundles.has(i.name) ? flatLayers(bundles.get(i.name).items) : [i]));
  }

  // ── output ───────────────────────────────────────────────────────────
  const lines = [];
  const map = [];
  let uid = 0;
  const tmp = (hint) => `_${hint}${++uid}`;
  let sink = null;               // when set, output is collected here instead
  // Tests `in any order` tell which line a task is at when it touches something others can see.
  const anyOrder = testMode && ast.some((n) => n.k === 'test' && n.orders);
  const TOUCHES = /\b_fx_(?:send|try_send|receive|first_of|close|join|cancel|ended|start|gather|wait|waiting_in|is_closed|shared_\w+|race|all|within|map_together|enter|leave)\(/;
  const emit = (line, text) => {
    // (what is put into a function value first comes by twice)
    if (anyOrder && line && !String(sink ? sink.at(-1)?.[1] : lines.at(-1)).startsWith('_fx_x_at(') && /^(?:set|say|return|if|while|throw|[\p{L}_][\p{L}\p{N}_]*\()/u.test(text) && TOUCHES.test(String(text).split('\n')[0])) emit(line, `_fx_x_at(${line})`);
    for (const l of String(text).split('\n')) {
      if (sink) sink.push([line, l]);
      else { lines.push(l); map.push(line); }
    }
  };
  const captureOut = (fn) => { const keep = sink; sink = []; try { fn(); return sink; } finally { sink = keep; } };

  // ── copies of generic functions, and trait methods for one type ─────
  const wanted = new Map();      // id → function to print in this round
  let onlyChecking = 0;
  /** a function with its types filled in; it is printed once if anything uses it */
  function filled(f, env, id, print = true) {
    const key = f.tparams?.length ? `${id}__${f.tparams.map((n) => typeKey(env.get(n))).join('__')}` : id;
    let g = funcs.get(key);
    if (!g) {
      if ([...env.values()].some((t) => deep(t) > 12)) err(`${f.name} keeps making new types without end`, f.line);
      g = { ...f, id: key, tparams: null, tenv: env, params: f.params.map((q) => ({ ...q, type: resolve(q.type, env) })), returns: f.returns ? resolve(f.returns, env) : f.returns };
      funcs.set(key, g);
    }
    if (print && !onlyChecking && g.body) wanted.set(key, g);
    return g;
  }
  /** run the checks for some code without keeping what it prints */
  function checkOnly(fn) {
    const keep = [new Map(derived), extra.length, new Set(refinedFns), uid];
    onlyChecking++;
    try { captureOut(fn); } finally {
      onlyChecking--;
      derived.clear(); keep[0].forEach((v, k) => derived.set(k, v));
      extra.length = keep[1];
      refinedFns.clear(); keep[2].forEach((v) => refinedFns.add(v));
      uid = keep[3];
    }
  }
  /** everything generic, checked on its own: only what `where` promises may be used */
  function checkGenerics() {
    const body = (f, env, id, first = () => {}) => {
      const g = filled(f, rigid(f.tparams, f.where, { id, line: f.line }, env), `_ck_${id}`, false);
      first(g);
      checkOnly(() => func(g, g.id));
      return g;
    };
    for (const g of templates.values()) instType(g, [...rigid(g.tparams, g.where, { id: g.name, line: g.line }).values()], g.line);
    for (const f of [...funcs.values()]) if (f.tparams) body(f, new Map(), f.name);
    for (const d of traits.values()) {
      if (d.builtin) continue;
      abilitySet(d.supers);
      const self = param(`Self·${d.name}`, 'Self', abilitySet([{ name: d.name }]));
      for (const m of d.methods) {
        const env = traitEnv(d, self);
        if (m.body) body(m, env, `${d.name}_${m.name}`);
        else filled(m, rigid(m.tparams, m.where, { id: `${d.name}_${m.name}`, line: m.line }, env), `_ck_${d.name}_${m.name}`, false);
      }
    }
    for (const i of impls) {
      const env0 = rigid([...i.params], i.where, i);
      const self = resolve(i.target, env0);
      const env = ownTypes(i, env0, self);
      const d = traits.get(i.trait);
      for (const x of d.supers) if (!can(self, x.name)) err(`${i.trait} builds on ${x.name}, but ${typeName(self)} does not have ${x.name}`, i.line);
      for (const a of d.assocs) for (const x of a.can) if (!can(env.get(a.name), x.name)) err(`${i.trait} asks that ${a.name} can ${x.name}, but ${typeName(env.get(a.name))} cannot`, i.line);
      for (const m of i.methods) {
        body(m, env, `${i.id}_${m.name}`, (g) => {
          m.asked.params.forEach((t, k) => { const w = resolve(t, g.tenv); if (!sameType(base(w), base(g.params[k].type))) err(`${i.trait}.${m.name}: ${m.params[k].name} should be ${typeName(w)}, but this is ${typeName(g.params[k].type)}`, m.line); });
          const r = m.asked.returns && resolve(m.asked.returns, g.tenv);
          if (r && !sameType(base(r), base(g.returns))) err(`${i.trait}.${m.name} should return ${typeName(r)}, not ${typeName(g.returns)}`, m.line);
        });
      }
    }
  }

  // ── derived helpers (one function per type, made on demand) ──────────
  const derived = new Map();
  const extra = [];
  const typeKey = (t) => (t.t === 'dyn' ? t.of ? `dyn_${typeKey(base(t.of))}` : 'dyn' : t.t === 'name' ? t.name.replace(/[^\p{L}\p{N}_]+/gu, '__') : t.of ? `${t.t}_${typeKey(t.of)}` : t.t === 'dynref' ? `any_${t.name}` : t.t === 'fn' ? typeId(t).replace(/[^\p{L}\p{N}_]+/gu, '__') : t.t);
  function derive(what, t, line) {
    t = base(t);
    if (t.t === 'dynref') {
      if (what !== 'show' || !can(t, 'show')) err(`any ${t.name} cannot be used here, because nothing says it can ${what === 'write' || what === 'read' ? 'json' : what}`, line);
      return dispatcher(t.name, { name: 'show', params: [{ name: 'self' }], returns: TEXT });
    }
    if (BY_HAND.has(what) && t.t === 'name' && !isParam(t)) {
      const hand = findImpl(t, what);
      if (hand) return filled(hand.impl.methods[0], hand.env, `_tr_${what}_${typeKey(t)}`).id;
    }
    const key = `_ty_${what}_${typeKey(t)}`;
    if (derived.has(key)) return key;
    derived.set(key, true);
    if (what !== 'draw' && what !== 'copy' && t.t === 'name' && !types.get(t.name).builtin && !types.get(t.name).derive.includes(what === 'write' || what === 'read' ? 'json' : what)) {
      const needed = what === 'write' || what === 'read' ? 'json' : what;
      derived.delete(key);
      if (isParam(t)) { if (types.get(t.name).can.has(needed)) return key; err(`nothing says that ${typeName(t)} can ${needed} — add \`where ${typeName(t)} can ${needed}\``, line); }
      const own = types.get(t.name).name;
      err(`${own} cannot be used this way until it derives ${needed} — add \`deriving ${needed}\` to ${own}`, line);
    }
    if (isParam(t)) return key;
    const out = [];
    extra.push(out);
    const w = (s) => out.push(s);
    const parts = t.t === 'name' ? (types.get(t.name).k === 'choice' ? types.get(t.name).cases : [types.get(t.name)]) : null;
    const isChoice = parts && types.get(t.name).k === 'choice';
    const get = (v, f) => typed(`${v}["${f.name}"]`, f.type);
    const eachCase = (v, body) => {
      if (!isChoice) { body(parts[0]); return; }
      for (const c of parts) { w(`if ${v}["tag"] is "${c.name}"`); body(c); w('end'); }
    };
    if (what === 'show') {
      w(`to ${key} with v`);
      if (parts) {
        eachCase('v', (c) => {
          if (!c.fields.length) { w(`return "${c.name}"`); return; }
          w(`return "${c.name}(" + ${c.fields.map((f) => `"${f.name}: " + ${showExpr(get('v', f), f.type, line)}`).join(' + ", " + ')} + ")"`);
        });
        if (isChoice) w('return "?"');
      } else if (t.t === 'list') {
        w('set out to "["'); w('set i to 0');
        w('while i < length(v)'); w('if i > 0'); w('set out to out + ", "'); w('end');
        w(`set x to ${typed('v[i]', t.of)}`);
        w(`set out to out + ${showExpr('x', t.of, line)}`); w('set i to i + 1'); w('end'); w('return out + "]"');
      } else if (t.t === 'maybe') {
        w('if v["tag"] is "None"'); w('return "None"'); w('end');
        w(`set x to ${typed('v["val"]', t.of)}`); w(`return "Some(" + ${showExpr('x', t.of, line)} + ")"`);
      }
      w('end');
    } else if (what === 'copy') {
      w(`to ${key} with v`);
      if (parts) {
        eachCase('v', (c) => {
          if (isChoice && !c.fields.some((f) => changeable(f.type))) { w('return v'); return; }
          w(`return _fx_value({ "tag": "${c.name}"${c.fields.map((f) => `, "${f.name}": ${copyCode(`v["${f.name}"]`, f.type, line)}`).join('')} })`);
        });
        if (isChoice) w('return v');
      } else if (t.t === 'list') {
        w('set out to mklist(length(v))'); w('set i to 0'); w('while i < length(v)');
        w(`set out[i] to ${copyCode('v[i]', t.of, line)}`); w('set i to i + 1'); w('end'); w('return out');
      } else if (t.t === 'maybe') {
        w('if v["tag"] is "None"'); w('return v'); w('end');
        w(`return _fx_value({ "tag": "Some", "val": ${copyCode('v["val"]', t.of, line)} })`);
      }
      w('end');
    } else if (what === 'eq') {
      w(`to ${key} with a b`);
      if (parts) {
        if (isChoice) { w('if _fx_text(a["tag"]) is not _fx_text(b["tag"])'); w('return 0'); w('end'); }
        eachCase('a', (c) => {
          for (const f of c.fields) { w(`if not ${eqExpr(get('a', f), get('b', f), f.type, line)}`); w('return 0'); w('end'); }
          if (isChoice) w('return 1');
        });
        w('return 1');
      } else if (t.t === 'list') {
        w('if length(a) is not length(b)'); w('return 0'); w('end'); w('set i to 0');
        w('while i < length(a)'); w(`set x to ${typed('a[i]', t.of)}`); w(`set y to ${typed('b[i]', t.of)}`);
        w(`if not ${eqExpr('x', 'y', t.of, line)}`); w('return 0'); w('end'); w('set i to i + 1'); w('end'); w('return 1');
      } else if (t.t === 'maybe') {
        w('if _fx_text(a["tag"]) is not _fx_text(b["tag"])'); w('return 0'); w('end'); w('if a["tag"] is "None"'); w('return 1'); w('end');
        w(`set x to ${typed('a["val"]', t.of)}`); w(`set y to ${typed('b["val"]', t.of)}`); w(`return ${eqExpr('x', 'y', t.of, line)}`);
      }
      w('end');
    } else if (what === 'order') {
      w(`to ${key} with a b`);
      if (isChoice) {
        w(`set i to _fx_at([${parts.map((c) => `"${c.name}"`).join(', ')}], _fx_text(a["tag"]))`);
        w(`set j to _fx_at([${parts.map((c) => `"${c.name}"`).join(', ')}], _fx_text(b["tag"]))`);
        w('if i is not j'); w('return i - j'); w('end');
      }
      if (parts) eachCase('a', (c) => {
        for (const f of c.fields) { w(`set r to ${cmpExpr(get('a', f), get('b', f), f.type, line)}`); w('if r is not 0'); w('return r'); w('end'); }
        if (isChoice) w('return 0');
      });
      w('return 0'); w('end');
    } else if (what === 'write') {
      w(`to ${key} with v`);
      if (parts) {
        eachCase('v', (c) => {
          w(`set out to "{"`); w('set gap to ""');
          if (isChoice) { w(`set out to out + "\\"tag\\":\\"${c.name}\\""`); w('set gap to ","'); }
          for (const f of c.fields) {
            const ft = base(f.type);
            const skip = f.optional && (ft.t === 'maybe' || ft.t === 'text' || ft.t === 'list');
            if (skip) w(ft.t === 'maybe' ? `if _fx_is_some(v["${f.name}"])` : `if length(${get('v', f)}) > 0`);
            w(`set out to out + gap + "\\"${f.outside ?? f.name}\\":" + ${writeExpr(get('v', f), f.type, line)}`); w('set gap to ","');
            if (skip) w('end');
          }
          w('return out + "}"');
        });
        if (isChoice) w('return "null"');
      } else if (t.t === 'list') {
        w('set out to "["'); w('set i to 0'); w('while i < length(v)'); w('if i > 0'); w('set out to out + ","'); w('end');
        w(`set x to ${typed('v[i]', t.of)}`); w(`set out to out + ${writeExpr('x', t.of, line)}`); w('set i to i + 1'); w('end'); w('return out + "]"');
      } else if (t.t === 'maybe') {
        w('if v["tag"] is "None"'); w('return "null"'); w('end');
        w(`set x to ${typed('v["val"]', t.of)}`); w(`return ${writeExpr('x', t.of, line)}`);
      }
      w('end');
    } else if (what === 'read') {
      w(`to ${key} with j where`);
      const bad = (msg) => `_fx_bad_json(where, "${msg}")`;
      if (t.t === 'dyn' && t.of) {
        w('if j["k"] is not "l"'); w(bad('a list')); w('end'); w('set xs to j["v"]'); w('set out to mklist(length(xs))'); w('set i to 0');
        w('while i < length(xs)'); w(`set out[i] to ${C.toDyn(typed(wrapRefined(`${derive('read', t.of, line)}(xs[i], where + "[" + str(i) + "]")`, t.of), t.of), t.of, line)}`); w('set i to i + 1'); w('end'); w('return _fx_dy_list(out)');
      } else if (t.t === 'dyn') w('return _fx_dy_from_json(j)');
      else if (t.t === 'number') { w('if j["k"] is not "n"'); w(bad('a number')); w('end'); w('return _fx_json_int(j, where)'); }
      else if (t.t === 'float') { w('if j["k"] is not "n"'); w(bad('a number')); w('end'); w('return _fx_decimal_of(j["v"])'); }
      else if (t.t === 'text') { w('if j["k"] is not "s"'); w(bad('text')); w('end'); w('return _fx_text(j["v"])'); }
      else if (t.t === 'truth') { w('if j["k"] is not "t"'); w(bad('true or false')); w('end'); w('return j["v"]'); }
      else if (t.t === 'list') {
        w('if j["k"] is not "l"'); w(bad('a list')); w('end'); w('set xs to j["v"]'); w('set out to mklist(length(xs))'); w('set i to 0');
        w('while i < length(xs)'); w(`set out[i] to ${derive('read', t.of, line)}(xs[i], where + "[" + str(i) + "]")`); w('set i to i + 1'); w('end'); w('return out');
      } else if (t.t === 'maybe') {
        w('if j["k"] is "z"'); w('return { "tag": "None" }'); w('end'); w(`return { "tag": "Some", "val": ${derive('read', t.of, line)}(j, where) }`);
      } else if (parts) {
        w('if j["k"] is not "o"'); w(bad('an object')); w('end'); w('set o to j["v"]');
        const one = (c) => {
          for (const f of c.fields) {
            const ft = base(f.type);
            const key2 = f.outside ?? f.name;
            const v = `f_${f.name}`;
            w(`if has(o, "${key2}")`);
            w(`set ${v} to ${wrapRefined(`${derive('read', f.type, line)}(o["${key2}"], where + ".${key2}")`, f.type)}`);
            w('else');
            if (f.def) w(`set ${v} to ${given_(f)}`);
            else if (ft.t === 'maybe') w(`set ${v} to { "tag": "None" }`);
            else if (f.optional && ft.t === 'dyn') w(`set ${v} to ${defaultExpr({ type: ft }, line)}`);
            else if (f.optional) w(`set ${v} to ${ft.t === 'text' ? '""' : ft.t === 'list' ? '[]' : '0'}`);
            else { w(`_fx_bad_json(where + ".${key2}", "a value")`); w(`set ${v} to ${ft.t === 'text' ? '""' : '0'}`); }
            w('end');
          }
          w(`return { "tag": "${c.name}"${c.fields.map((f) => `, "${f.name}": f_${f.name}`).join('')} }`);
        };
        if (isChoice) {
          w('set tag to ""'); w('if has(o, "tag")'); w('set tag to _fx_json_text(o["tag"])'); w('end');
          for (const c of parts) { w(`if tag is "${c.name}"`); one(c); w('end'); }
          w(bad(`one of ${parts.map((c) => c.name).join(', ')}`)); w('return 0');
        } else one(parts[0]);
      } else w('return j["v"]');
      w('end');
    } else if (what === 'draw') {
      w(`to ${key} with t`);
      if (t.t === 'dyn') w('return _fx_dy_int(_fx_between(t, 0 - 100, 100))');
      else if (t.t === 'number') w('return _fx_between(t, 0 - 100, 100)');
      else if (t.t === 'float') w('return i2f(_fx_between(t, 0 - 1000, 1000)) / 10.0');
      else if (t.t === 'truth') w('return _fx_pick(t, 2)');
      else if (t.t === 'text') w('return _fx_draw_text(t, 8)');
      else if (t.t === 'list') {
        w('set n to _fx_pick(t, 6)'); w('set out to mklist(n)'); w('set i to 0'); w('while i < n');
        w(`set out[i] to ${derive('draw', t.of, line)}(t)`); w('set i to i + 1'); w('end'); w('return out');
      } else if (t.t === 'maybe') {
        w('if _fx_pick(t, 2) is 0'); w('return { "tag": "None" }'); w('end'); w(`return { "tag": "Some", "val": ${derive('draw', t.of, line)}(t) }`);
      } else if (parts) {
        const build = (c) => w(`return { "tag": "${c.name}"${c.fields.map((f) => `, "${f.name}": ${drawExpr(f.type, line)}`).join('')} }`);
        if (isChoice) { w(`set c to _fx_pick(t, ${parts.length})`); parts.forEach((c, i) => { w(`if c is ${i}`); build(c); w('end'); }); w('return 0'); }
        else build(parts[0]);
      } else w('return 0');
      w('end');
    } else if (what === 'default') {
      w(`to ${key}`);
      if (isChoice) {
        const c = parts.find((x) => !x.fields.length) ?? parts[0];
        w(`return { "tag": "${c.name}"${c.fields.map((f) => `, "${f.name}": ${defaultExpr(f, line)}`).join('')} }`);
      } else w(`return { "tag": "${parts[0].name}"${parts[0].fields.map((f) => `, "${f.name}": ${defaultExpr(f, line)}`).join('')} }`);
      w('end');
    } else if (what === 'cli') {
      const d = parts[0];
      w(`to ${key} with args`);
      w('set o to _fx_cli_scan(args, [' + d.fields.filter((f) => base(f.type).t === 'truth').map((f) => `"${f.outside ?? f.name}"`).join(', ') + '])');
      w(`_fx_cli_known(o, [${d.fields.map((f) => `"${f.outside ?? f.name}"`).join(', ')}])`);
      for (const f of d.fields) {
        const ft = base(f.type);
        const key2 = f.outside ?? f.name;
        w(`if has(o, "${key2}")`);
        const raw = `_fx_text(o["${key2}"])`;
        const conv = ft.t === 'number' ? `_fx_cli_int("${key2}", ${raw})` : ft.t === 'float' ? `_fx_decimal_of(${raw})` : ft.t === 'truth' ? '1' : ft.t === 'maybe' ? `{ "tag": "Some", "val": ${base(ft.of).t === 'number' ? `_fx_cli_int("${key2}", ${raw})` : raw} }` : ft.t === 'dyn' ? `_fx_dy_text(${raw})` : raw;
        w(`set f_${f.name} to ${wrapRefined(conv, f.type)}`); w('else');
        if (f.def) w(`set f_${f.name} to ${given_(f)}`);
        else if (ft.t === 'maybe') w(`set f_${f.name} to { "tag": "None" }`);
        else if (ft.t === 'truth') w(`set f_${f.name} to 0`);
        else { w(`_fx_fail({ "tag": "BadArgs", "why": "missing --${key2}" }, "BadArgs: missing --${key2}")`); w(`set f_${f.name} to 0`); }
        w('end');
      }
      w(`return { "tag": "${d.name}"${d.fields.map((f) => `, "${f.name}": f_${f.name}`).join('')} }`);
      w('end');
    }
    return key;
  }
  /** the value a field gets when it is left out */
  const given_ = (f) => (f.cl ? coerce(f.def, f.type, freshCtx({ cl: true }), f.name) : X(f.def, freshCtx()));
  const defaultExpr = (f, line) => {
    if (f.def) return given_(f);
    const t = base(f.type);
    if (t.t === 'dyn') return t.of || t.is === 'list' ? '_fx_dy_list([])' : t.is === 'tome' ? '_fx_dy_pairs([])' : '0';
    if (refined(f.type)) err(`${f.name} has no default value — ${f.type.name} needs \`or <value>\``, f.line ?? line);
    if (t.t === 'text') return '""';
    if (t.t === 'float') return '0.0';
    if (t.t === 'list') return '[]';
    if (t.t === 'maybe') return '{ "tag": "None" }';
    if (t.t === 'name') return `${derive('default', t, line)}()`;
    return '0';
  };
  const drawExpr = (t, line) => {
    const r = refined(t);
    if (r) {
      const d = domain(t);
      if (d) return `_fx_between(t, ${d[0]}, ${d[1]})`;
      err(`cannot draw random ${t.name} values — give it a lowest and a highest value`, line);
    }
    return `${derive('draw', t, line)}(t)`;
  };

  function showExpr(code, t, line) {
    const b = base(t);
    if (b.t === 'text') return code;
    if (b.t === 'number') return `str(${code})`;
    if (b.t === 'dyn') return `_fx_dy_show(${code})`;
    // a classic program prints yep, and decimals with everything they have
    if (b.t === 'truth') return `_fx_${classic ? 'dy_yep' : 'show_truth'}(${code})`;
    if (b.t === 'float') return `_fx_${classic ? 'dy_digits' : 'show_float'}(${code})`;
    if (b.t === 'any' || b.t === 'tome' || b.t === 'fn') return '"…"';
    if (b.t in HANDLES) return `"${HANDLES[b.t]}"`;
    return `${derive('show', b, line)}(${code})`;
  }
  const canShow = (t) => {
    const b = base(t);
    if (b.t === 'any' || b.t === 'tome' || b.t === 'fn') return false;
    if (b.t in HANDLES || b.t === 'dyn') return true;
    if (b.of) return canShow(b.of);
    return b.t === 'report' || can(b, 'show');
  };
  function eqExpr(a, b, t, line) {
    const k = base(t);
    if (k.t === 'dyn') return `_fx_dy_same(${a}, ${b})`;
    return k.t === 'name' || k.t === 'list' || k.t === 'maybe' ? `${derive('eq', k, line)}(${a}, ${b})` : `(${a} is ${b})`;
  }
  function cmpExpr(a, b, t, line) {
    const k = base(t);
    if (k.t === 'dyn') return `_fx_dy_order(${a}, ${b}, "<")`;
    if (k.t in HANDLES) err(`${HANDLES[k.t]} cannot be put in order`, line);
    if (k.t === 'text') return `_fx_cmp_text(${a}, ${b})`;
    if (k.t === 'float') return `_fx_cmp_float(${a}, ${b})`;
    if (k.t === 'name') return `${derive('order', k, line)}(${a}, ${b})`;
    return `_fx_cmp_int(${a}, ${b})`;
  }
  function writeExpr(code, t, line) {
    const b = base(t);
    if (b.t === 'dyn') return `_fx_dy_json(${code})`;
    if (b.t === 'text') return `_fx_json_quote(${code})`;
    if (b.t === 'number') return `str(${code})`;
    if (b.t === 'truth') return `_fx_show_truth(${code})`;
    if (b.t === 'float') return `_fx_${classic ? 'dy_digits' : 'show_float'}(${code})`;
    if (b.t === 'any' || b.t === 'tome' || b.t === 'fn' || b.t === 'dynref' || b.t in HANDLES) err('only typed values can be written as JSON — give the field a type', line);
    return `${derive('write', b, line)}(${code})`;
  }
  function typed(code, t) {
    const b = base(t);
    if (b.t === 'text') return `_fx_text(${code})`;
    if (b.t === 'float') return `fneg(fneg(${code}))`;
    if (b.t === 'number' && !/^(?:_num\(|_fx_num_|\d+$)/.test(code)) return `_num(${code})`;
    return code;
  }

  // ── refinement types ─────────────────────────────────────────────────
  function constant(e, env = {}) {
    switch (e.k) {
      case 'num': return e.v;
      case 'str': { try { return JSON.parse(e.raw[0] === '"' ? e.raw : `"${e.raw.slice(1, -1).replace(/"/g, '\\"')}"`); } catch { return undefined; } }
      case 'lit': return e.raw === 'true' ? 1 : 0;
      case 'ident': return Object.prototype.hasOwnProperty.call(env, e.name) ? env[e.name] : undefined;
      case 'un': { const x = constant(e.x, env); return x === undefined ? undefined : e.op === '-' ? -x : x ? 0 : 1; }
      case 'call': {
        if (e.name !== 'length' || e.args.length !== 1) return undefined;
        const x = constant(e.args[0].e, env);
        return typeof x === 'string' ? new TextEncoder().encode(x).length : undefined;
      }
      case 'bin': {
        const a = constant(e.l, env);
        const b = constant(e.r, env);
        if (e.op === 'and' && (a === 0 || b === 0)) return 0;
        if (e.op === 'or' && (a || b)) return 1;
        if (a === undefined || b === undefined) return undefined;
        switch (e.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return b === 0 ? undefined : Math.trunc(a / b);
          case '%': return b === 0 ? undefined : a % b;
          case 'is': return a === b ? 1 : 0;
          case 'is not': return a !== b ? 1 : 0;
          case '<': return a < b ? 1 : 0;
          case '>': return a > b ? 1 : 0;
          case '<=': return a <= b ? 1 : 0;
          case '>=': return a >= b ? 1 : 0;
          case 'and': return a && b ? 1 : 0;
          case 'or': return a || b ? 1 : 0;
          default: return undefined;
        }
      }
      default: return undefined;
    }
  }
  /** every rule from a refinement down to its plain base */
  const rules = (t) => { const out = []; for (let r = refined(t); r; r = refined(r.base)) if (r.where) out.unshift(r); return out; };
  /** lowest and highest value a refined number accepts, when the rule is a simple range */
  const domains = new Map();
  function domain(t) {
    const r = refined(t);
    if (!r || base(t).t !== 'number') return null;
    if (domains.has(r.name)) return domains.get(r.name);
    let lo = -Infinity;
    let hi = Infinity;
    const visit = (e) => {
      if (e.k !== 'bin') return;
      if (e.op === 'and') { visit(e.l); visit(e.r); return; }
      let { l, r: q, op: o } = e;
      if (q.k === 'ident' && q.name === 'it') { [l, q] = [q, l]; o = { '<': '>', '>': '<', '<=': '>=', '>=': '<=' }[o] ?? o; }
      const v = constant(q);
      if (l.k !== 'ident' || l.name !== 'it' || typeof v !== 'number') return;
      if (o === '>=') lo = Math.max(lo, v); if (o === '>') lo = Math.max(lo, v + 1);
      if (o === '<=') hi = Math.min(hi, v); if (o === '<') hi = Math.min(hi, v - 1);
      if (o === 'is') { lo = Math.max(lo, v); hi = Math.min(hi, v); }
    };
    rules(t).forEach((x) => visit(x.where));
    const d = Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : null;
    domains.set(r.name, d);
    return d;
  }
  const fits = (t, v) => rules(t).every((r) => constant(r.where, { it: v }) !== 0);
  const refinedFns = new Set();
  function wrapRefined(code, t) {
    const r = refined(t);
    if (!r) return code;
    needRefined(r);
    return typed(`_fx_make_${r.name}(${code})`, t);
  }
  function needRefined(r) {
    if (refinedFns.has(r.name)) return;
    refinedFns.add(r.name);
    const out = [];
    extra.push(out);
    const t = { t: 'name', name: r.name };
    const ctx = freshCtx();
    ctx.vars.set('it', base(t));
    const cond = rules(t).map((x) => holds(x.where, x.cl ? { ...ctx, cl: true } : ctx)).join(' and ') || 'true';
    out.push(`to _fx_ok_${r.name} with it`, ...rebind('it', base(t)), `return ${cond}`, 'end');
    out.push(`to _fx_make_${r.name} with it`, ...rebind('it', base(t)), `if not _fx_ok_${r.name}(it)`,
      `throw ${['number', 'text'].includes(base(t).t) ? `${showExpr('it', base(t), r.line)} + ` : ''}" is not a valid ${r.name}"`, 'end', 'return it', 'end');
  }
  const rebind = (v, t, top = false) => (base(t).t === 'text' ? [`set ${v} to _fx_text(${v})`] : base(t).t === 'float' ? [`set ${v} to fneg(fneg(${v}))`]
    // nothing is written for this one in a function or closure
    : base(t).t === 'number' && !top ? [`set ${v} to _num(${v})`] : []);

  // ── values that go to another task ───────────────────────────────────
  // A task works on copies, so nothing it changes can be seen by another one.
  /** can this value be changed after it was made? */
  function changeable(t, seen = new Set()) {
    const b = base(t);
    if (b.t === 'list' || b.t === 'tome' || b.t === 'dynref' || b.t === 'report' || b.t === 'dyn' || b.t === 'cell') return true;
    if (b.t === 'maybe') return changeable(b.of, seen);
    if (b.t !== 'name' || isParam(b)) return false;
    if (seen.has(b.name)) return false;
    seen.add(b.name);
    const d = types.get(b.name);
    return d.k === 'record' ? !d.builtin : d.cases.some((c) => c.fields.some((f) => changeable(f.type, seen)));
  }
  /** is any part of it unknown, so that it cannot be told how to copy it? */
  const unknown = (t) => { const b = base(t); return b.t !== 'dyn' && b.t !== 'cell' && (b.t === 'any' || (!(b.t in HANDLES) && b.of !== undefined && unknown(b.of))); };
  function copyCode(code, t, line) {
    const b = base(t);
    if (b.t === 'dynref') err(`a value of type ${typeName(b)} cannot be copied for another task — use its exact type`, line);
    if (b.t === 'dyn') return `_fx_dy_copy(${code})`;
    if (b.t === 'cell') return `[${copyCode(typed(`${code}[0]`, b.of), b.of, line)}]`;
    if (!changeable(b)) return code;
    if (b.t === 'tome') return `_fx_copy_tome(${code})`;
    if (b.t === 'report' || (b.t === 'list' && !changeable(b.of))) return b.t === 'list' ? `_fx_copy_list(${code})` : code;
    return `${derive('copy', b, line)}(${code})`;
  }
  const copier = (t, line) => (!changeable(t) ? 'ref _fx_same' : `ref ${/^(\w+)\(/.exec(copyCode('v', t, line))[1]}`);
  /** made right here, so nobody else can hold it */
  const fresh = (e, ctx) => e.k === 'move' || e.k === 'comp' && !changeable(T(e.out, ctx)) || (e.k === 'list' && e.items.every((x) => fresh(x, ctx) || known(x, ctx)))
    || (e.k === 'call' && !ctx.vars.has(e.name) && !funcs.has(e.name) && (types.get(e.name)?.k === 'record' || templates.has(e.name) || cases.has(e.name)) && e.args.every((a) => !a.spread && (fresh(a.e, ctx) || known(a.e, ctx))));
  const known = (e, ctx) => { const t = T(e, ctx); return !unknown(t) && !changeable(t); };
  /** `e` as a value of type `want` that another task may have */
  function handOver(e, want, ctx, what) {
    const code = coerce(e, want, ctx, what);
    const line = e.line ?? ctx.line;
    if (e.k !== 'move' && isOnce(want)) err(`${what} holds a ${typeName(want)}, which must be handed on exactly once — write \`move\` before it`, line);
    return fresh(e, ctx) ? code : typed(copyCode(code, want, line), want);
  }
  const isOnce = (t) => t?.t === 'name' && once.has(t.name);
  function assignedFirst(body, n) {
    // the first statement that sets n must not need its old value
    let found = null;
    const walk = (x) => {
      if (found || !x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (x.k === 'set' && x.name === n) { found = { line: x.line, lost: usesName(x.expr, n) }; return; }
      if ((x.k === 'setIndex' || x.k === 'setField' || x.k === 'cellset') && x.name === n) { found = { line: x.line, lost: true }; return; }
      if (x.k === 'foreach' && x.name === n) { found = { line: x.line, lost: false }; return; }
      for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') walk(v);
    };
    walk(body);
    return found;
  }
  /** the function a task runs: it holds copies of what it uses from outside */
  function taskBody(body, ctx, line) {
    const free = [...freeNames(body, new Set(), ctx)].filter((n) => n !== ctx.group?.v);
    const reads = freeNames(body, collectedNames(body), ctx);
    if (free.includes('_st')) err('a task cannot use what a layer remembers — read it into a variable first', line);
    const copies = [];
    const caps = [];
    for (const n of free) {
      const t = ctx.vars.get(n) ?? globals.get(n) ?? ANY;
      const set_ = assignedFirst(body, n);
      if (set_?.lost) err(`${n} belongs to the code outside this task, which has a copy of its own, so this change would be lost — keep it in shared(…), or let the task return it`, set_.line);
      if (set_ && !reads.has(n)) { caps.push(n); if (changeable(t) && !unknown(t)) copies.push([n, t]); continue; }
      caps.push(n);
      if (movedIn(body, n)) continue;
      if (isOnce(t)) err(`${n} holds a ${typeName(t)}, which must be handed on exactly once — write \`move ${n}\` in the task`, line);
      if (unknown(t)) { soft(`cannot tell what ${n} holds, so it cannot be copied for another task — give it a type`, line); continue; }
      if (base(t).t === 'fn') handedFns.push({ args: base(t).args?.length ?? null, line });
      if (changeable(t)) copies.push([n, t]);
    }
    tasks.push(body);
    const code = closure([], body, { ...ctx, group: null }, line, null, caps);
    if (!copies.length) return code;
    const id = tmp('tk');
    const out = [`to ${id} with ${caps.join(' ')}`];
    for (const n of caps) out.push(...rebind(n, ctx.vars.get(n) ?? globals.get(n) ?? ANY));
    for (const [n, t] of copies) out.push(`set ${n} to ${copyCode(n, t, line)}`);
    out.push(`return ${code}`, 'end');
    extra.push(out);
    return `${id}(${caps.join(', ')})`;
  }
  const collectedNames = (body) => { const s = new Set(); collectNames(body, s); return s; };
  const movedIn = (x, n) => !!x && typeof x === 'object' && (Array.isArray(x) ? x.some((y) => movedIn(y, n)) : (x.k === 'move' && x.x.k === 'ident' && x.x.name === n) || Object.values(x).some((v) => v && typeof v === 'object' && movedIn(v, n)));
  const taskArm = (e, ctx) => taskBody([{ k: 'return', expr: e, line: e.line }], ctx, e.line ?? ctx.line);
  const tasks = [];        // what runs next to something else
  const handedFns = [];    // function values that went to a task
  const namedFns = [];          // functions used as values by name
  const heldLists = [];    // function values that hold something changeable

  // v1's functions that only look at the lists they get
  const READS = new Set('speak say print println whisper shout measure len length each sift fold sort sortDesc contains weave str morph first last rest take drop sum product average mean portion reverse every some all any find seek count indexOf locate position zip enumerate unique groupBy chunk least greatest min max isList essence gettype etch concat flatten'.split(' '));
  /** is `n` only looked at in `scope`? `nested`: what is inside it can be changed as well */
  const readOnly = new Map();
  function onlyRead(n, scope, nested) {
    let ok = true;
    const isRef = (x) => !!x && (x.k === 'ident' ? x.name === n : (x.k === 'index' || x.k === 'field') && isRef(x.target));
    const walk = (x, fine) => {
      if (!ok || !x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach((y) => walk(y, false)); return; }
      if (isRef(x)) {
        if (!fine && (x.k === 'ident' || nested)) { ok = false; return; }
        for (let y = x; y.k !== 'ident'; y = y.target) walk(y.idx, false);
        return;
      }
      switch (x.k) {
        case 'setIndex': case 'setField': if (x.name === n) { ok = false; return; } walk(x.idx, false); walk(x.expr, false); return;
        case 'foreach': case 'comp':
          walk(x.iter, true); walk(x.body ?? [x.out, x.where], false); walk(x.none, false);
          if (nested && isRef(x.iter) && ok) ok = onlyRead(x.name, x.body ?? [x.out, x.where], true);
          return;
        case 'say': case 'un': case 'fstr': case 'slice': case 'range': for (const v of Object.values(x)) if (v && typeof v === 'object') (Array.isArray(v) ? v : [v]).forEach((y) => walk(y, !nested || x.k !== 'slice')); return;
        case 'bin': walk(x.l, !(nested && x.op === '+')); walk(x.r, !(nested && x.op === '+')); return;
        case 'call': {
          const f = funcs.get(x.name);
          x.args.forEach((a, i) => {
            if (!isRef(a.e)) { walk(a.e, false); return; }
            if (!f) { if (!(x.name in BUILTIN_TYPES) && !(classic && READS.has(x.name)) && !['to_json', 'hash', 'map_together'].includes(x.name) || (nested && x.name === 'values')) ok = false; return; }
            const key = `${x.name}/${i}/${nested}`;
            if (!readOnly.has(key)) { readOnly.set(key, true); readOnly.set(key, onlyRead(f.params[i]?.name, f.body, nested)); }
            if (!readOnly.get(key)) ok = false;
          });
          return;
        }
        default: for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') walk(v, false);
      }
    };
    walk(scope, false);
    return ok;
  }
  const inside = (t) => { const b = base(t); return b.t === 'dyn' || b.t === 'cell' || b.t === 'tome' || (b.of ? changeable(b.of) || b.of.t === 'any' : b.t === 'name' && types.get(b.name).k === 'record' ? types.get(b.name).fields.some((f) => changeable(f.type)) : true); };
  /**
   * A name that nothing sets reads as 0, and a misspelled one in a comparison would go
   * unnoticed. Names are looked for in the whole function and the whole program, so
   * whatever could be meant is let through.
   */
  function checkNames() {
    const words = (x, out) => {
      if (typeof x === 'string') { if (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(x)) out.add(x); return; }
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach((y) => words(y, out)); return; }
      if (x.k === 'str') return;
      for (const [k, v] of Object.entries(x)) if (k !== 'k' && !(k === 'name' && ['ident', 'call'].includes(x.k)) && k !== 'raw' && k !== 'type') words(v, out);
    };
    const wide = new Set(['self', 'it', 'result', 'nothing', 'true', 'false', 'number', 'integer', 'decimal', 'float', 'text', 'truth', 'tome', 'anything', 'list', 'maybe', 'view', ...collectedNames(main)]);
    words(main, wide);
    const known = (n) => wide.has(n) || n[0] === '_' || n in BUILTIN_TYPES || [funcs, cases, types, templates, traits, services, layers, bundles, models, globals].some((m) => m.has(n)) || kinds.some((c) => c.name === n);
    const look = (x, own) => {
      if (!x || typeof x !== 'object' || x.cl) return; // classic-names.mjs has looked at these
      if (Array.isArray(x)) { x.forEach((y) => look(y, own)); return; }
      if (x.k === 'ident' && !own.has(x.name) && !known(x.name)) err(`there is nothing called ${x.name} here`, x.line);
      // `is Some(n)` compares; `is Some n` gives what is inside a name
      if (x.k === 'bin' && (x.op === 'is' || x.op === 'is not') && x.r.k === 'call' && cases.has(x.r.name)) {
        const a = x.r.args.map((y) => y.e ?? y).find((y) => y.k === 'ident' && !own.has(y.name) && !known(y.name));
        if (a) err(`there is nothing called ${a.name} here — to give what is inside that name, write \`is ${x.r.name} ${a.name}\``, x.line);
      }
      for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') look(v, own);
    };
    for (const f of [...funcs.values(), ...impls.flatMap((i) => i.methods), ...layers.values(), ...kinds, ...tests, { body: main }]) {
      if (f.cl) continue;
      const own = new Set();
      words(f, own);
      look(f.ops ?? f.methods ?? f.body, own);
    }
  }
  /** tasks may call any function, so what those functions read must stay the same */
  function checkTasks() {
    if (!tasks.length) return;
    const setAt = new Map();
    const count = (x, again) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach((y) => count(y, again)); return; }
      if (x.k === 'lambda' || x.k === 'start') return;
      if (x.k === 'set' || x.k === 'foreach') setAt.set(x.name, (setAt.get(x.name) ?? 0) + (again || x.k === 'foreach' ? 2 : 1));
      const inner_ = again || ['while', 'foreach', 'together'].includes(x.k);
      for (const v of Object.values(x)) if (v && typeof v === 'object') count(v, inner_);
    };
    count(main, false);
    const steady = new Map();
    const isSteady = (n) => {
      if (steady.has(n)) return steady.get(n);
      steady.set(n, true);
      const t = globals.get(n) ?? ANY;
      let ok = (setAt.get(n) ?? 1) === 1 && t.t !== 'cell';
      if (ok && (changeable(t) || unknown(t))) {
        const deepIn = unknown(t) || inside(t);
        ok = onlyRead(n, main, deepIn) && bodies().every((b) => b.own.has(n) || onlyRead(n, b.body, deepIn));
      }
      steady.set(n, ok);
      return ok;
    };
    let all = null;
    const bodies = () => (all ??= [...funcs.values(), ...impls.flatMap((i) => i.methods), ...[...traits.values()].flatMap((d) => d.methods), ...[...layers.values()].flatMap((y) => y.ops)].filter((f) => f.body).map((f) => {
      const own = collectedNames(f.body);
      f.params.forEach((q) => own.add(q.name));
      return { f, body: f.body, own };
    }));
    const seen = new Set();
    const enter = (list) => { for (const b of list) if (!seen.has(b.f)) { seen.add(b.f); look(b); } };
    const visit = (x, own, who) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach((y) => visit(y, own, who)); return; }
      if (who && (x.k === 'ident' || x.k === 'cell' || x.k === 'cellset' || x.k === 'setIndex' || x.k === 'setField') && !own.has(x.name) && globals.has(x.name) && !funcs.has(x.name) && !isSteady(x.name)) err(`${who} uses ${x.name}, which can change while other tasks run — pass it in as a value, or keep it in shared(…)`, x.line);
      let own2 = own;
      if (x.k === 'lambda') own2 = new Set([...own, ...x.params]);
      if (x.k === 'comp') own2 = new Set([...own, x.name]);
      if (x.k === 'call' || x.k === 'ref') enter(bodies().filter((b) => b.f.name === x.name && funcs.get(x.name) === b.f));
      if (x.k === 'mcall') enter(bodies().filter((b) => b.f.name === x.m && funcs.get(x.m) !== b.f));
      for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') visit(v, own2, who);
    };
    const look = (b) => visit(b.body, b.own, b.f.name);
    tasks.forEach((b) => visit(b, new Set(), null));
    // a function handed over by name runs in the task just the same
    for (const r of namedFns) if (handedFns.some((x) => x.args === null || x.args === r.args)) enter(bodies().filter((b) => b.f === funcs.get(r.name)));
    for (const h of heldLists) {
      const hit = handedFns.find((x) => x.args === null || x.args === h.args);
      if (hit && !onlyRead(h.name, h.scope, true)) err(`this function holds ${h.name}, which can change, and the task on line ${hit.line} may call it — give it a copy, or keep ${h.name} in shared(…)`, h.line);
    }
  }

  /** `e` used where `want` is expected: check literals now, others when they run */
  function coerce(e, want, ctx, what) {
    const line = e.line ?? ctx.line;
    const b = base(want);
    if (ctx.cl) { const code = C.place(e, want, ctx, what); if (code !== null) return code; if (C.literal(e)) return coerce(e, want, { ...ctx, cl: false }, what); }
    const have = T(e, ctx, want);
    if (!ctx.cl && (b.t === 'dyn') !== (base(have).t === 'dyn') && b.t !== 'any') return b.t === 'dyn' ? have.t === 'any' ? X(e, ctx, want) : C.toDyn(X(e, ctx, want), have, line) : wrapRefined(C.fromDyn(X(e, ctx, want), want, what, line), want);
    const hb = base(have);
    if (missing.size) meet(want, have, line, ctx);
    if (b.t === 'dynref' && !(hb.t === 'dynref' && hb.name === b.name)) return anyValue(X(e, ctx), have, b, line, what);
    if (isParam(b) && hb.t === 'number' && constant(e) !== undefined && can(b, 'calculate')) return X(e, ctx);
    if (b.t !== 'any' && hb.t !== 'any' && !literalOf(e, b, ctx) && !sameType(hb, b)) {
      if (b.t === 'float' && hb.t === 'number') return `i2f(${X(e, ctx)})`;
      if (!(b.t === 'truth' && hb.t === 'number') && !(b.t === 'number' && hb.t === 'truth')) err(`${what} should be ${typeName(want)}, but this is ${typeName(have)}`, line);
    }
    if (refined(want) && !(have.t === 'name' && have.name === want.name)) {
      const v = constant(e);
      if (v !== undefined) {
        if (!fits(want, v)) err(`${typeof v === 'string' ? JSON.stringify(v) : v} is not a valid ${want.name}`, line);
        return X(e, ctx, want);
      }
      return wrapRefined(X(e, ctx, want), want);
    }
    return X(e, ctx, want);
  }
  /** a list, case or function written out here: its parts are checked one by one instead */
  function literalOf(e, b, ctx) {
    if (e.k === 'list') return b.t === 'list';
    if (e.k === 'lambda') return b.t === 'fn';
    if ((e.k === 'call' || e.k === 'ident') && !ctx.vars.has(e.name) && !funcs.has(e.name)) {
      if (b.t === 'maybe') return cases.get(e.name)?.choice === 'maybe';
      const d = b.t === 'name' ? types.get(b.name) : null;
      return Boolean(d?.generic) && !e.targs && (d.generic === e.name || cases.get(e.name)?.choice === d.generic);
    }
    return false;
  }
  function sameType(a, b) {
    if (a.t === 'any' || b.t === 'any') return true;
    if (a.t !== b.t) return false;
    if (a.of) return sameType(base(a.of), base(b.of));
    if (a.t === 'fn') return !a.args || !b.args || (a.args.length === b.args.length && a.args.every((x, i) => sameType(base(x), base(b.args[i]))) && sameType(base(a.ret), base(b.ret)));
    if (a.name === b.name) return true;
    if (a.t !== 'name') return a.t !== 'dynref';
    const x = types.get(a.name);
    const y = types.get(b.name);
    return Boolean(x?.generic) && x.generic === y?.generic && x.args.every((q, i) => sameType(base(q), base(y.args[i])));
  }

  // ── contexts ─────────────────────────────────────────────────────────
  function freshCtx(over = {}) {
    return { vars: new Map(), subst: new Map(), depth: 0, loops: [], fn: null, uses: new Map(), raised: [], guard: [], provided: [], ex: '_ex', rv: '_rv', cl: false, usesExit: false, defers: null, line: 0, top: false, tenv: NOTHING, declared: new Map(), ...over };
  }
  // What each name is given, per function: by `set` anywhere, or by `bind` (a
  // pattern, a loop) for one block. An assignment further down can come first in
  // a loop, so what a name may hold is taken from the round before.
  let given = new Map();
  let givenBefore = given;
  const givenKey = (how, ctx, name) => `${how} ${ctx.fn?.id ?? ctx.fn?.name ?? ''} ${name}`;
  const kindOf = (t) => (plain(t) ? 'plain' : t.t === 'any' || t.guess ? '?' : typeId(base(t)));
  const insideOf = (t) => { const { of } = base(t); return of ? (of.t === 'any' || of.guess ? '?' : typeId(of)) : ''; };
  const noteGiven = (how, ctx, name, t) => { const k = givenKey(how, ctx, name); given.set(k, (given.get(k) ?? new Set()).add(`${kindOf(t)}|${insideOf(t)}`)); };
  /** `t`, or a guess where the name is also given something else */
  const amongGiven = (hows, ctx, name, t) => {
    const all = hows.flatMap((how) => [...givenBefore.get(givenKey(how, ctx, name)) ?? []]).map((x) => x.split('|'));
    if (all.some(([kind]) => kind !== kindOf(t))) return unsure(t);
    return t.of && all.some(([, inside]) => inside && inside !== insideOf(t)) ? unsureInside(t) : t;
  };
  /** is a list called `name` never changed, nor handed to anything that could change it? */
  const staysAsMade = (ctx, name) => {
    if (!ctx.top) return Boolean(ctx.fn?.body) && onlyRead(name, ctx.fn.body, false);
    const others = [...funcs.values(), ...[...impls, ...traits.values(), ...kinds].flatMap((d) => d.methods), ...[...layers.values()].flatMap((y) => y.ops)];
    return onlyRead(name, main, false) && others.every((f) => !f.body || onlyRead(name, f.body, false));
  };
  const see = (ctx, name, given_) => {
    const type = given_.of?.made && !staysAsMade(ctx, name) ? unsureInside(given_) : given_;
    noteGiven('set', ctx, name, type);
    const t = amongGiven(['set', 'bind', 'item'], ctx, name, type);
    const old = ctx.vars.get(name);
    if (old && old.t === 'name' && t.t === 'name' && holes(t) > holes(old) && sameType(old, t)) return;
    ctx.vars.set(name, !old || sameType(base(old), base(t)) && old.t !== 'any' ? (old && old.t !== 'any' && t.t === 'any' ? ANY : old && t.t !== 'any' ? either(t, old) : t) : old.t !== 'any' && t.t === 'name' ? unsure(t) : ANY);
  };
  /** a name that a pattern, a loop or a parameter gives its value */
  const bind = (ctx, name, t) => {
    noteGiven('bind', ctx, name, t);
    ctx.vars.set(name, amongGiven(['set', 'item'], ctx, name, t));
  };
  /** after a block that may not have run: what it bound may still be what it was */
  const afterBlock = (ctx, had) => { for (const [n, t] of had) { const now = ctx.vars.get(n); if (now && now !== t && kindOf(now) !== kindOf(t)) ctx.vars.set(n, unsure(now)); } };

  // ── types of expressions ─────────────────────────────────────────────
  const inferred = new Map();
  // ── generic calls and trait methods ──────────────────────────────────
  /** the type an expression names, like `number`, `T` or `Stack of text`; null when it is a value */
  function namedType(e, ctx) {
    if (e?.k !== 'ident' || ctx.vars.has(e.name)) return null;
    const n = e.name;
    if (ctx.tenv.has(n)) return ctx.tenv.get(n);
    if ((n === 'list' || n === 'maybe') && e.targs) return { t: n, of: resolve(e.targs[0], ctx.tenv) };
    if (types.has(n)) return { t: 'name', name: n, line: e.line };
    if (templates.has(n)) return e.targs ? resolve({ t: 'name', name: n, args: e.targs, line: e.line }, ctx.tenv) : null;
    return { number: NUM, decimal: FLOAT, text: TEXT, truth: TRUTH }[n] ?? null;
  }
  /** the type of a value made with a generic record or case */
  function madeType(g, fields, e, ctx, want) {
    if (e.targs) return resolve({ t: 'name', name: g.name, args: e.targs, line: e.line }, ctx.tenv);
    const params = new Set(g.tparams);
    const env = new Map();
    const w = want ? base(want) : ANY;
    if (w.t === 'name' && types.get(w.name).generic === g.name) types.get(w.name).args.forEach((t, i) => { if (!holes(t)) env.set(g.tparams[i], t); });
    const fixed = new Set(env.keys());
    let at = 0;
    for (const a of e.args ?? []) {
      if (a.spread) { unify({ t: 'name', name: g.name, args: g.tparams.map((n) => ({ t: 'name', name: n })) }, T(a.e, ctx), env, params, new Set(), () => {}); continue; }
      const f = a.name ? fields.find((x) => x.name === a.name) : fields[at++];
      if (!f) continue;
      const hint = resolve(f.type, new Map(g.tparams.map((n) => [n, env.get(n) ?? ANY])));
      unify(f.type, kept(T(a.e, ctx, hint)), env, params, new Set(), (n, x, y) => { if (!fixed.has(n)) err(`${n} in ${g.name} cannot be both ${typeName(x)} and ${typeName(y)}`, e.line); });
    }
    return instType(g, g.tparams.map((n) => env.get(n) ?? ANY), e.line);
  }
  const outerT = (e, ctx, want) => T(e, ctx, want);
  /** fills in the type parameters of `f` from what it is given; quiet when only the type is asked for */
  function fill(f, args, ctx, { want, targs, env: outer = NOTHING, id = `_g_${f.name}`, line, quiet, make = filled }) {
    if (args.length !== f.params.length) err(`${f.name}: expected ${f.params.length} args, got ${args.length}`, line);
    if (!f.tparams?.length) {
      if (targs) err(`${f.name} does not take types`, line);
      return make(f, outer, id, !quiet);
    }
    const env = new Map(outer);
    const params = new Set(f.tparams);
    const touched = new Set();
    const clash = (n, a, b) => err(`${n} cannot be both ${typeName(a)} and ${typeName(b)} in this call to ${f.name}`, line);
    const open = () => new Map([...f.tparams.map((n) => [n, ANY]), ...env]);
    if (targs) {
      if (targs.length !== f.tparams.length) err(`${f.name} needs ${f.tparams.length} type(s), but ${targs.length} given`, line);
      f.tparams.forEach((n, i) => env.set(n, resolve(targs[i], ctx.tenv)));
    } else {
      const wait = (e) => e.k === 'lambda' || e.k === 'ref';
      // where a trait has to be there for the type, [1, 2] is a list of number in classic code too
      const T = ctx.cl && f.where?.some((w) => w.can.some((a) => !ABILITIES.has(a.name))) ? C.closer : outerT;
      args.forEach((e, i) => { if (!wait(e)) unify(f.params[i].type, T(e, ctx, resolve(f.params[i].type, open())), env, params, touched, clash); });
      args.forEach((e, i) => { if (wait(e)) unify(f.params[i].type, T(e, ctx, resolve(f.params[i].type, open())), env, params, touched, clash); });
      if (want && f.returns) {
        const more = new Map();
        unify(f.returns, want, more, params, new Set(), () => {});
        for (const [n, t] of more) if (!env.has(n) || holes(env.get(n))) env.set(n, t);
      }
    }
    for (const n of f.tparams) if (!env.has(n)) {
      if (!quiet && !touched.has(n)) soft(`cannot tell what ${n} is in this call to ${f.name} — write ${f.name} of <type>(…)`, line);
      env.set(n, ANY);
    }
    // nothing says more about it, so in classic code it is a value like any other
    if (ctx.cl) for (const n of f.tparams) if (env.get(n).t === 'any') env.set(n, DYN);
    if (!quiet) checkWhere(f.where, env, f.name, line);
    return make(f, env, id, !quiet);
  }

  /** the methods called `m` that values of type t have: [{ trait, method }] */
  function offers(t, m) {
    const out = [];
    if (t.t === 'any') return out;
    for (const d of traits.values()) {
      if (d.builtin) continue;
      const method = d.methods.find((x) => x.name === m);
      if (method && can(t, d.name)) out.push({ trait: d, method });
    }
    return out;
  }
  /** the type of what a method is called on: 7 is a number, also where values have no types */
  const selfType = (e, ctx) => (ctx.cl ? C.seenAs(e, ctx) : T(e, ctx));
  /** picks what `value.method(…)`, `Type.method(…)` or `Trait.method(value, …)` means; null when it is no trait method */
  function traitCall(e, ctx, want, quiet) {
    const line = e.line ?? ctx.line;
    const given = e.args.map((a) => a.e);
    const isName = e.recv.k === 'ident' && !ctx.vars.has(e.recv.name) && !globals.has(e.recv.name) && !ctx.subst.has(e.recv.name);
    let args = given;
    let self;
    let hit;
    if (isName && traits.has(e.recv.name) && !traits.get(e.recv.name).builtin) {
      const d = traits.get(e.recv.name);
      const home = withSupers(d).find((x) => x.methods.some((q) => q.name === e.m));
      if (!home) err(`${d.name} has no method called ${e.m}`, line);
      const method = home.methods.find((q) => q.name === e.m);
      if (hasSelf(method)) { if (!given.length) err(`${d.name}.${e.m}: expected ${method.params.length} args, got 0`, line); self = selfType(given[0], ctx); } else {
        const env = new Map();
        if (want) unify(method.returns, want, env, new Set(['Self']), new Set(), () => {});
        self = env.get('Self') ?? ANY;
        if (self.t === 'any') { if (!quiet) soft(`cannot tell which type should ${e.m} — write the type first, like number.${e.m}()`, line); return { any: true }; }
      }
      if (self.t === 'any') { if (!quiet) soft(`cannot tell which ${e.m} to use, because the type of this value is not known — give it a type`, line); return { any: true }; }
      if (!can(self, home.name)) err(`this needs something that can ${home.name}, but ${typeName(self)} cannot`, line);
      hit = { trait: home, method };
    } else {
      const named = isName ? namedType(e.recv, ctx) : null;
      if (isName && !named && !(cases.has(e.recv.name) && !cases.get(e.recv.name).fields.length)) return null;
      self = named ?? selfType(e.recv, ctx);
      const found = offers(self, e.m);
      if (found.length > 1) err(`${found.map((x) => x.trait.name).join(' and ')} both have a method called ${e.m} — write ${found[0].trait.name}.${e.m}(…)`, line);
      if (!found.length) {
        const b = base(self);
        const f = !named && b.t === 'name' ? types.get(b.name).fields?.find((x) => x.name === e.m) : null;
        if (f && base(f.type).t === 'fn') return { fn: base(f.type), line };
        if (b.t === 'name' || b.t === 'dynref' || (self.t !== 'any' && [...traits.values()].some((d) => !d.builtin && d.methods.some((x) => x.name === e.m)))) {
          if (isParam(b)) err(`${typeName(b)} has no method called ${e.m} here — say what it can do with \`where ${typeName(b)} can …\``, line);
          if (b.t === 'dyn') err(`cannot tell which ${e.m} to use, because the type of this value is not known — give it a type`, line);
          err(`${typeName(self)} has no method called ${e.m}`, line);
        }
        if (self.t === 'any' && !quiet && [...traits.values()].some((d) => !d.builtin && d.methods.some((x) => x.name === e.m)) && !kinds.some((k) => k.methods.some((x) => x.name === e.m))) soft(`cannot tell which ${e.m} to use, because the type of this value is not known — give it a type`, line);
        return null;
      }
      [hit] = found;
      if (named) { if (hasSelf(hit.method) && !given.length) err(`${e.m} needs a value: write value.${e.m}(…)`, line); } else {
        if (!hasSelf(hit.method)) err(`${e.m} belongs to the type itself — write ${typeName(self)}.${e.m}(…)`, line);
        args = [e.recv, ...given];
      }
    }
    const f = methodFor(self, hit.trait, hit.method, args, ctx, want, line, quiet);
    return { f, args, trait: hit.trait, line };
  }
  function methodFor(self, d, m, args, ctx, want, line, quiet) {
    const b = base(self);
    if (args.length !== m.params.length) err(`${d.name}.${m.name}: expected ${m.params.length - (hasSelf(m) ? 1 : 0)} args, got ${args.length - (hasSelf(m) ? 1 : 0)}`, line);
    if (b.t === 'dynref') return fill(m, args, ctx, { env: new Map([['Self', b]]), id: `_dy_${b.name}_${m.name}`, line, quiet, make: (f, env, id, print) => { const g = filled({ ...f, body: null }, env, id, false); if (print) dispatcher(b.name, m); return g; } });
    if (isParam(b)) return fill(m, args, ctx, { env: traitEnv(d, b), id: `_tr_${d.name}_${typeKey(b)}_${m.name}`, want, line, quiet });
    const hit = findImpl(self, d.name);
    const own = hit.impl.methods.find((x) => x.name === m.name);
    return fill(own ?? m, args, ctx, { env: own ? hit.env : traitEnv(d, hit.self), id: `_tr_${d.name}_${typeKey(hit.self)}_${m.name}`, want, line, quiet });
  }

  // ── values of `any Trait`: the value plus the functions for its type ─
  const once_ = (key, build) => { if (!derived.has(key)) { derived.set(key, true); const out = []; extra.push(out); build((x) => out.push(x)); } return key; };
  /** calls method m of whatever is inside an `any` value */
  function dispatcher(trait, m) {
    const ps = m.params.map((q) => q.name);
    return once_(`_dy_${trait}_${m.name}`, (w) => {
      w(`to _dy_${trait}_${m.name} with ${['_o', ...ps.slice(1)].join(' ')}`);
      w(`set _fn to _o["m_${m.name}"]`);
      w(`return ${typed(`call _fn(${['_o["val"]', ...ps.slice(1)].join(', ')})`, m.returns ?? ANY)}`);
      w('end');
    });
  }
  function anyValue(code, t, want, line, what) {
    if (t.t === 'any') { soft(`cannot tell whether this can ${want.name}, because its type is not known — give it a type`, line); return code; }
    if (!can(t, want.name)) err(`${what} should be any ${want.name}, but ${typeName(t)} cannot ${want.name}`, line);
    const b = base(t);
    if (b.t === 'dynref') err(`${what} should be any ${want.name}, but this is any ${b.name}`, line);
    if (isParam(b)) return code;
    const cells = [];
    for (const d of withSupers(traits.get(want.name))) {
      const hit = findImpl(t, d.name);
      for (const m of d.methods) {
        if (cells.some((c) => c.startsWith(`"m_${m.name}"`))) err(`any ${want.name} cannot be used, because two of its traits have a method called ${m.name}`, line);
        const own = hit.impl.methods.find((x) => x.name === m.name);
        cells.push(`"m_${m.name}": ref ${filled(own ?? m, own ? hit.env : traitEnv(d, hit.self), `_tr_${d.name}_${typeKey(hit.self)}_${m.name}`).id}`);
      }
    }
    if (abilitySet([{ name: want.name }]).has('show')) {
      cells.push(`"m_show": ref ${once_(`_ty_text_${typeKey(b)}`, (w) => { const x = showExpr('v', b, line); w(`to _ty_text_${typeKey(b)} with v`); rebind('v', b).forEach(w); w(`return ${typed(x, TEXT)}`); w('end'); })}`);
    }
    return `${once_(`_ty_any_${want.name}_${typeKey(t)}`, (w) => {
      w(`to _ty_any_${want.name}_${typeKey(t)} with v`);
      rebind('v', b).forEach(w);
      w(`return _fx_value({ ${['"tag": "any"', '"val": v', ...cells].join(', ')} })`);
      w('end');
    })}(${code})`;
  }
  /** calls a function value that is not in a variable */
  function callValue(code, args, t, line, ctx, what) {
    const n = args.length;
    once_(`_ty_call_${n}`, (w) => {
      const ps = args.map((_, i) => `a${i}`);
      w(`to _ty_call_${n} with ${['f', ...ps].join(' ')}`); w(`return call f(${ps.join(', ')})`); w('end');
    });
    return typed(`_ty_call_${n}(${[code, ...fnArgs(t, args, ctx, what, line)].join(', ')})`, t.ret);
  }
  function fnArgs(t, args, ctx, what, line) {
    if (t?.t !== 'fn' || !t.args) return args.map((a) => X(a, ctx));
    if (t.args.length !== args.length) err(`${what}: expected ${t.args.length} args, got ${args.length}`, line);
    return args.map((a, i) => coerce(a, t.args[i], ctx, `${what}: value ${i + 1}`));
  }
  /** what a function value written here gives back */
  function lambdaType(e, ctx, want) {
    const w = want ? base(want) : ANY;
    const args = e.params.map((_, i) => (w.t === 'fn' && w.args?.[i]) || ANY);
    const c = inner(ctx);
    c.declared = new Map();
    e.params.forEach((n, i) => { c.vars.set(n, args[i]); c.subst.delete(n); });
    if (e.body.length === 1 && e.body[0].k === 'return' && e.body[0].expr && e.body[0].expr.k !== 'matchx') return { t: 'fn', args, ret: T(e.body[0].expr, c, w.t === 'fn' ? w.ret : null) };
    const gives = [];
    checkOnly(() => closure(e.params, e.body, { ...ctx, uses: new Map() }, e.line ?? ctx.line, null, e.caps, new Map(e.params.map((n, i) => [n, args[i]])), null, gives));
    return { t: 'fn', args, ret: gives.length && !leaky(e.body) ? gives.reduce((a, b) => (a.t !== 'any' && b.t !== 'any' && sameType(base(a), base(b)) ? either(a, b) : ANY)) : ANY };
  }

  function returnType(name) {
    const f = funcs.get(name);
    if (f.returns) return f.returns;
    if (inferred.has(name)) return inferred.get(name);
    inferred.set(name, ANY);
    return ANY;
  }
  /** A function's name used as a value means the function itself, as if written with `ref`. */
  function isFuncName(e, ctx) {
    if (!funcs.has(e.name) || ctx.vars.has(e.name) || globals.has(e.name)) return false;
    e.k = 'ref';
    return true;
  }
  function T(e, ctx, want) {
    if (!e) return ANY;
    if (ctx.cl) { const t = C.type(e, ctx, want); if (t) return t; }
    return plainT(e, ctx, want);
  }
  function plainT(e, ctx, want) {
    switch (e.k) {
      case 'num': return e.isFloat ? FLOAT : NUM;
      case 'hole': return want && base(want).t !== 'any' ? want : e.hint ?? ANY;
      case 'str': case 'fstr': return TEXT;
      case 'lit': return e.raw === 'nothing' ? ANY : TRUTH;
      case 'ident':
        if (ctx.subst.has(e.name)) return ctx.subst.get(e.name).type;
        if (ctx.vars.has(e.name)) return ctx.vars.get(e.name);
        if (globals.has(e.name)) return globals.get(e.name);
        if (cases.has(e.name) && !cases.get(e.name).fields.length) return cases.get(e.name).tmpl ? madeType(cases.get(e.name).tmpl, [], e, ctx, want) : caseType(cases.get(e.name));
        if (isFuncName(e, ctx)) return T(e, ctx, want);
        return ANY;
      case 'un': return e.op === 'not' ? TRUTH : base(T(e.x, ctx));
      case 'bin': {
        if (!['+', '-', '*', '/', '%'].includes(e.op)) return TRUTH;
        const a = base(T(e.l, ctx));
        const b = base(T(e.r, ctx));
        if (e.op === '+' && (a.t === 'text' || b.t === 'text')) return TEXT;
        if (a.t === 'dyn' || b.t === 'dyn') return DYN;
        if (a.t === 'list') return b.t === 'list' && !doubtful(b) && sameType(a, b) ? a : unsureInside(a);
        if (a.t === 'float' && b.t === 'float') return FLOAT;
        if (a.t === 'number' && b.t === 'number') return NUM;
        if (isParam(a) && (b.t === 'number' || sameType(a, b)) && can(a, 'calculate')) return a;
        if (isParam(b) && a.t === 'number' && can(b, 'calculate')) return b;
        return ANY;
      }
      case 'ispat': return TRUTH;
      case 'orelse': { const a = base(T(e.l, ctx)); const b = T(e.r, ctx); const l = a.t === 'maybe' ? a.of : T(e.l, ctx); return l.t === 'any' ? unsure(b) : either(l, b); }
      case 'try': { const a = base(T(e.x, ctx)); return a.t === 'maybe' && !failing(e.x, ctx) ? a.of : T(e.x, ctx); }
      case 'move': case 'view': case 'dbg': return T(e.x ?? e.expr, ctx, want);
      case 'lambda': return lambdaType(e, ctx, want);
      case 'ref': {
        const f = funcs.get(e.name);
        if (!f) return ANY;
        if (f.tparams) return want && base(want).t === 'fn' ? refType(f, base(want), ctx, e.line, true) : ANY;
        return { t: 'fn', args: f.params.map((q) => q.type), ret: returnType(e.name) };
      }
      case 'callv': { const f = ctx.vars.get(e.name); return f && base(f).t === 'fn' ? base(f).ret : ANY; }
      case 'ifx': { const a = T(e.a, ctx); const b = T(e.b, ctx); return sameType(base(a), base(b)) ? (a.t === 'any' ? unsure(b) : either(a, b)) : ANY; }
      case 'list': { const ts = e.items.map((i) => T(i, ctx)); return listOf(ts.length && ts.every((x) => x.t !== 'any' && sameType(base(x), base(ts[0]))) ? ts.reduce(either) : ANY); }
      case 'tome': return { t: 'tome' };
      case 'range': return { t: 'list', of: NUM };
      case 'slice': return base(T(e.x, ctx));
      case 'comp': { const it = base(T(e.iter, ctx)); const c = inner(ctx); c.vars.set(e.name, it.t === 'list' ? it.of : it.t === 'text' ? TEXT : ANY); return listOf(T(e.out, c)); }
      case 'index': { const a = base(T(e.target, ctx)); return a.t === 'list' ? a.of : a.t === 'text' ? ANY : ANY; }
      case 'field': {
        const a = base(T(e.target, ctx));
        if (a.t === 'name' && types.get(a.name).k === 'record') { const t = types.get(a.name).fields.find((f) => f.name === e.name)?.type ?? ANY; return a.guess ? unsure(t) : t; }
        if (a.t === 'report') return { ok: TRUTH, states: NUM, steps: { t: 'list', of: TEXT }, rule: TEXT, verdict: TEXT }[e.name] ?? ANY;
        return ANY;
      }
      case 'call': {
        const n = e.name;
        if (ctx.vars.has(n)) return base(ctx.vars.get(n)).t === 'fn' ? base(ctx.vars.get(n)).ret : ANY;
        if (ctx.subst.has(n) && base(ctx.subst.get(n).type).t === 'fn') return base(ctx.subst.get(n).type).ret;
        if (templates.get(n)?.k === 'record' && !funcs.has(n)) return madeType(templates.get(n), templates.get(n).fields, e, ctx, want);
        if (types.get(n)?.k === 'record' || types.get(n)?.k === 'type') return { t: 'name', name: n };
        if (cases.has(n) && !funcs.has(n)) {
          const c = cases.get(n);
          if (c.tmpl) return madeType(c.tmpl, c.tmpl.cases.find((x) => x.name === n).fields, e, ctx, want);
          return c.choice === 'maybe' && e.args.length ? { t: 'maybe', of: kept(T(e.args[0].e, ctx, want && base(want).t === 'maybe' ? base(want).of : null)) } : caseType(c);
        }
        if (funcs.get(n)?.tparams) { const g = fill(funcs.get(n), e.args.map((a) => a.e), ctx, { want, targs: e.targs, line: e.line, quiet: true }); const t = returnType(g.id); const f = funcs.get(n); return (!f.returns || mentions(f.returns, f.tparams)) && e.args.some((a) => { const x = T(a.e, ctx); return x.t !== 'any' && doubtful(x); }) ? unsure(t) : t; }
        if (funcs.has(n)) return returnType(n);
        if (n === 'to_json') return TEXT;
        if (n === 'from_json' || n === 'from_args' || n === 'default_of') return namedType(e.args[0]?.e, ctx) ?? ANY;
        if (n === 'explore') return { t: 'report' };
        if (n in SUMS) return base(T(e.args[0]?.e, ctx));
        if (n === 'task_time' || n === 'cores') return NUM;
        if (n === 'shared') { const w = want && base(want).t === 'shared' ? base(want).of : null; return { t: 'shared', of: w ?? unsure(T(e.args[0]?.e, ctx)) }; }
        if (n === 'one_by_one') return NUM;
        if (n === 'map_together') { const of = base(T(e.args[0]?.e, ctx)).of ?? ANY; const f = base(T(e.args[1]?.e, ctx, { t: 'fn', args: [of], ret: ANY })); return { t: 'list', of: f.t === 'fn' ? f.ret : ANY }; }
        return BUILTIN_TYPES[n] ?? ANY;
      }
      case 'mcall': {
        const r = e.recv.k === 'ident' ? e.recv.name : null;
        if (r && r === ctx.tape) return e.m === 'draw' ? namedType(e.args[0]?.e, ctx) ?? ANY
          : e.m === 'one_of' ? (base(T(e.args[0]?.e, ctx)).of ?? ANY) : TAPE[e.m] ?? ANY;
        if (services.has(r) && !ctx.vars.has(r)) return services.get(r).ops.find((o) => o.name === e.m)?.returns ?? ANY;
        if (types.get(r)?.k === 'type' && e.m === 'check') return { t: 'maybe', of: { t: 'name', name: r } };
        const h = handleOf(e, ctx);
        if (h) {
          const m = e.m;
          if (m === 'receive' || m === 'try_receive') return { t: 'maybe', of: h.of };
          if (m === 'join' || m === 'get' || m === 'change' || m === 'wait_for') return h.of;
          return m === 'waiting' ? NUM : m === 'try_send' || m === 'closed' || m === 'done' ? TRUTH : ANY;
        }
        const hit = traitCall(e, ctx, want, true);
        if (hit?.fn) return hit.fn.ret;
        if (!hit?.f) return ANY;
        const gives = hit.f.returns ?? (hit.f.body ? returnType(hit.f.id) : ANY);
        return hit.args.some((a) => { const x = T(a, ctx); return x.t !== 'any' && doubtful(x); }) ? unsure(gives) : gives;
      }
      case 'race': return T(e.arms[0], ctx);
      case 'all': return listOf(e.arms.map((a) => T(a, ctx)).reduce((a, b) => (sameType(base(a), base(b)) && a.t !== 'any' ? either(a, b) : ANY)));
      case 'within': return T(e.arm, ctx);
      case 'start': return { t: 'task', of: lambdaType({ params: [], body: e.body, caps: null, line: e.line }, { ...ctx, group: null }, null).ret };
      case 'channel': return { t: 'channel', of: resolve(e.of, ctx.tenv) };
      case 'clas': return e.t;
      default: return ANY;
    }
  }
  /** the channel, task or shared value a method is called on, or null */
  function handleOf(e, ctx) {
    if (e.recv.k === 'ident' && !ctx.vars.has(e.recv.name) && !globals.has(e.recv.name) && !ctx.subst.has(e.recv.name)) return null;
    const t = base(T(e.recv, ctx));
    return t.t in HANDLES ? t : null;
  }
  /** a generic function used as a value where a function type is expected */
  function refType(f, want, ctx, line, quiet) {
    const env = new Map();
    const params = new Set(f.tparams);
    const clash = (n, a, b) => err(`${n} cannot be both ${typeName(a)} and ${typeName(b)} in this call to ${f.name}`, line);
    f.params.forEach((q, i) => unify(q.type, want.args?.[i] ?? ANY, env, params, new Set(), clash));
    if (f.returns) unify(f.returns, want.ret, env, params, new Set(), clash);
    for (const n of f.tparams) if (!env.has(n)) { if (!quiet) soft(`cannot tell what ${n} is in this call to ${f.name} — write ${f.name} of <type>(…)`, line); env.set(n, ANY); }
    if (!quiet) checkWhere(f.where, env, f.name, line);
    const g = filled(f, env, `_g_${f.name}`, !quiet);
    return { t: 'fn', args: g.params.map((q) => q.type), ret: returnType(g.id), id: g.id };
  }
  const caseType = (c) => (c.choice === 'maybe' ? { t: 'maybe', of: ANY } : c.choice === 'result' ? ANY : { t: 'name', name: c.choice });
  const inner = (ctx) => ({ ...ctx, vars: new Map(ctx.vars), subst: new Map(ctx.subst) });

  // ── effects ──────────────────────────────────────────────────────────
  const use = (ctx, service, line) => {
    if (ctx.provided.some((s) => s.has(service))) return;
    if (!ctx.uses.has(service)) ctx.uses.set(service, line);
  };
  /** what a call can fail with, or null when it cannot fail */
  function failing(e, ctx) {
    if (e.k === 'call' && !ctx.vars.has(e.name)) {
      if (funcs.get(e.name)?.fails.length) return funcs.get(e.name).fails;
      if (e.name === 'from_json') return ['BadJson'];
      if (e.name === 'from_args') return ['BadArgs'];
      if (e.name === 'exact' && !funcs.has('exact')) return ['BadNumber'];
    }
    if (e.k === 'mcall' && e.recv.k === 'ident' && services.has(e.recv.name)) {
      const o = services.get(e.recv.name).ops.find((x) => x.name === e.m);
      if (o?.fails.length) return o.fails;
    }
    if (e.k === 'mcall' && traits.size > BY_HAND.size && !(e.recv.k === 'ident' && (e.recv.name === ctx.tape || (services.has(e.recv.name) && !ctx.vars.has(e.recv.name))))) {
      const f = traitCall(e, ctx, null, true)?.f;
      if (f?.fails.length) return f.fails;
    }
    if (e.k === 'within') return ['Timeout'];
    return null;
  }
  const covers = (guard, f) => guard.all || guard.names.has(f) || guard.names.has(cases.get(f)?.choice);
  function raise(ctx, names, line, marked) {
    for (const f of names) {
      if (ctx.guard.some((g) => covers(g, f))) continue;
      if (ctx.free) continue;
      if (ctx.fn && ctx.fn.fails.some((x) => x === f || x === cases.get(f)?.choice)) {
        if (marked) continue;
        err(`this can fail with ${f} — add ? after the call to pass it on, or ?? to give a value instead`, line);
      }
      if (ctx.fn) err(`${ctx.fn.name} can fail with ${f} but does not say so — add \`fails ${f}\` to it, handle it with attempt, or give a value with ??`, line);
      if (!marked) err(`this can fail with ${f} — add ? after the call to stop here, or ?? to give a value instead`, line);
    }
  }

  // ── expressions ──────────────────────────────────────────────────────
  function X(e, ctx, want) {
    ctx.line = e.line ?? ctx.line;
    if (anyGaps) hintIn(e, ctx);
    if (missing.size) usedAs(e, ctx);
    if (ctx.cl) { const code = C.code(e, ctx, want); if (code !== undefined) return code; }
    return plainX(e, ctx, want);
  }
  /** the test in an `if`, a rule …; classic code has its own idea of what is true */
  const holds = (e, ctx) => (ctx.cl ? C.cond(e, ctx) : X(e, ctx));
  const numberOf = (e, ctx, what = 'this') => (ctx.cl ? C.num(e, ctx, what) : X(e, ctx));
  function plainX(e, ctx, want) {
    const { line } = ctx;
    switch (e.k) {
      case 'hole': { const t = want && !unsaid(base(want)) ? want : e.hint && !unsaid(e.hint) ? e.hint : null; return t ? typed(gap(e, t, ctx), t) : gap(e, null, ctx); }
      case 'num':
        if (ctx.sums && !e.isFloat && e.v > 2147483647) {
          if (ctx.sums.how !== 'wrapped') err(`${e.raw} does not fit into a number, which ends at 2147483647`, line);
          return `_fx_num_low(${e.raw})`;
        }
        return e.raw;
      case 'str': return e.raw;
      case 'lit': return e.raw;
      case 'fstr': {
        const bits = e.parts.map((q) => {
          if (q.k === 'str') return q.raw;
          const t = T(q, ctx);
          if (base(t).t === 'any') return `str(${X(q, ctx)})`;
          return showExpr(X(q, ctx), t, line);
        });
        return `(${bits[0].startsWith('"') || bits[0].startsWith("'") ? '' : '"" + '}${bits.join(' + ')})`;
      }
      case 'ident':
        if (ctx.subst.has(e.name)) return ctx.subst.get(e.name).code;
        if (!ctx.vars.has(e.name) && !globals.has(e.name)) {
          const c = cases.get(e.name);
          if (c && !c.fields.length) return construct(c, [], line, ctx);
          if (ctx.tenv.has(e.name) || templates.has(e.name) || traits.has(e.name)) err(`${e.name} is a type, not a value`, line);
          if (isFuncName(e, ctx)) return X(e, ctx, want);
        }
        // inside a function the compilers do not know what a program-wide name holds
        if (!ctx.top && !ctx.vars.has(e.name) && globals.has(e.name) && ['text', 'float'].includes(base(globals.get(e.name)).t)) return typed(e.name, globals.get(e.name));
        return e.name;
      case 'un':
        if (ctx.sums && e.op === '-' && !(e.x.k === 'num' && e.x.v <= 2147483648)) {
          const t = base(T(e.x, ctx));
          if (t.t === 'any') return unsureSum(line);
          if (t.t === 'number') { ctx.sums.used = true; return ctx.sums.how === 'wrapped' ? `_fx_num_low(0 - ${modular(e.x, ctx)})` : `_fx_num_${SUMS[ctx.sums.how]}_sub(0, ${X(e.x, ctx)})`; }
        }
        if (ctx.sums && e.op === '-' && e.x.k === 'num' && !e.x.isFloat) return e.x.v === 2147483648 ? '(-2147483647 - 1)' : `(-${e.x.raw})`; // native code cuts a literal to 32 bits before the minus
        return e.op === 'not' ? `(not ${X(e.x, ctx)})` : base(T(e.x, ctx)).t === 'float' ? `fneg(${X(e.x, ctx)})` : `(-${X(e.x, ctx)})`;
      case 'bin': return binary(e, ctx);
      case 'ispat': {
        if (e.pat.args.some((a) => a.k === 'bind')) err('names inside a case only work when the test comes first in an `if` or `while`', line);
        const c = patCond(e.pat, X(e.x, ctx), T(e.x, ctx), ctx);
        return e.neg ? `(not ${c})` : `(${c})`;
      }
      case 'range': return `_fx_range(${X(e.from, ctx)}, ${X(e.to, ctx)})`;
      case 'slice': {
        const t = base(T(e.x, ctx));
        if (t.t !== 'text' && t.t !== 'list') err('cannot tell whether this is text or a list, so it cannot be sliced — give it a type', line);
        // like every range, a slice includes both of its ends
        return `${t.t === 'text' ? '_fx_part_text' : '_fx_part_list'}(${X(e.x, ctx)}, ${e.from ? X(e.from, ctx) : '0'}, ${e.to ? X(e.to, ctx) : '-1'})`;
      }
      case 'list': {
        const of = want && base(want).t === 'list' ? base(want).of : null;
        return `[${e.items.map((i) => (of ? coerce(i, of, ctx, 'this item') : X(i, ctx))).join(', ')}]`;
      }
      case 'tome': return `{ ${e.pairs.map((q) => `${X(q.key, ctx)}: ${X(q.val, ctx)}`).join(', ')} }`;
      case 'index': return typed(`${X(e.target, ctx)}[${X(e.idx, ctx)}]`, T(e, ctx));
      case 'field': {
        const t = base(T(e.target, ctx));
        if (t.t === 'name') {
          const d = types.get(t.name);
          if (d.k === 'choice') err(`use match to read what is inside a ${typeName(t)}`, line);
          const f = d.fields.find((x) => x.name === e.name);
          if (!f) err(`${typeName(t)} has no field called ${e.name}`, line);
          return typed(`${X(e.target, ctx)}["${e.name}"]`, f.type);
        }
        if (t.t === 'report') return typed(`${X(e.target, ctx)}["${e.name}"]`, T(e, ctx));
        if (plain(T(e.target, ctx))) {
          const what = plainName(t);
          soft(e.target.k === 'ident' ? `\`${e.target.name}\` is already the ${what}; use it as it is` : `this is already the ${what}; use it as it is`, line);
        }
        return `${X(e.target, ctx)}.${e.name}`;
      }
      case 'call': return call(e, ctx, want);
      case 'mcall': return methodCall(e, ctx, want);
      case 'callv': return callVar(e.name, e.args.map((a) => a.e), ctx, line);
      case 'ref': {
        const f = funcs.get(e.name);
        if (f) for (const s of expandNeeds(f.needs)) use(ctx, s, line);
        if (f) namedFns.push({ name: e.name, args: f.params.length });
        if (f?.tparams) {
          if (!want || base(want).t !== 'fn') { soft(`cannot tell which types ${e.name} is used with here — give the variable a function type`, line); return '0'; }
          return `ref ${refType(f, base(want), ctx, line, false).id}`;
        }
        return `ref ${f?.id ?? e.name}`;
      }
      case 'new': return `new ${e.cls}()`;
      case 'move': return X(e.x, ctx, want);
      case 'view': return X(e.x, ctx, want);
      case 'dbg': {
        const t = T(e.expr, ctx);
        if (!canShow(t)) err('dbg can only show values with a known type', line);
        return typed(`_fx_dbg(${X(e.expr, ctx)}, ${closure([], [{ k: 'raw', code: `return ${showExpr('_v', t, line)}` }], ctx, line, ['_v'])}, ${quote(`line ${line}: ${e.text} = `)})`, t);
      }
      case 'lambda': {
        const w = want ? base(want) : ANY;
        for (const n of freeNames(e.body, new Set([...e.params, ...collectedNames(e.body)]), ctx)) if (changeable(ctx.vars.get(n) ?? globals.get(n) ?? ANY)) heldLists.push({ name: n, args: e.params.length, line, scope: ctx.fn?.body ?? main });
        if (w.t !== 'fn' || !w.args) return closure(e.params, e.body, ctx, line, null, e.caps);
        if (w.args.length !== e.params.length) err(`this function value should take ${w.args.length} value(s), but it takes ${e.params.length}`, line);
        const kinds_ = new Map(e.params.map((n, i) => [n, w.args[i]]));
        return closure(e.params, [...e.params.map((n) => ({ k: 'rebind', name: n, type: kinds_.get(n), line })), ...e.body], ctx, line, null, e.caps, kinds_, w.ret.t === 'any' ? null : w.ret);
      }
      case 'ifx': {
        const plain = (x) => ['num', 'str', 'lit', 'ident'].includes(x.k);
        const t = T(e, ctx);
        if (plain(e.a) && plain(e.b)) return typed(`_fx_choose(${X(e.cond, ctx)}, ${X(e.a, ctx, want)}, ${X(e.b, ctx, want)})`, t);
        return typed(`_fx_if(${X(e.cond, ctx)}, ${thunk(e.a, ctx)}, ${thunk(e.b, ctx)})`, t);
      }
      case 'orelse': {
        const t = T(e, ctx);
        const lt = base(T(e.l, ctx));
        const src = e.l.k === 'try' ? e.l.x : e.l;
        const canFail = failing(src, ctx) !== null;
        const g = { all: true, names: new Set() };
        if (canFail) {
          const c = { ...ctx, guard: [...ctx.guard, g] };
          if (lt.t === 'maybe') return typed(`_fx_else(_fx_or(${thunk(src, c)}, make`+`\nreturn { "tag": "None" }\nend), ${thunk(e.r, ctx)})`, t);
          return typed(`_fx_or(${thunk(src, c)}, ${thunk(e.r, ctx)})`, t);
        }
        if (lt.t !== 'maybe' && lt.t !== 'any') err('?? needs something that can be missing or can fail on its left', line);
        return typed(`_fx_else(${X(e.l, ctx)}, ${thunk(e.r, ctx)})`, t);
      }
      case 'try': {
        const f = failing(e.x, ctx);
        if (f) { raise(ctx, f, line, true); return X(e.x, { ...ctx, marked: true }, want); }
        err('? on a maybe value only works as the whole right side of set, say or return', line);
        break;
      }
      case 'comp': {
        const it = base(T(e.iter, ctx));
        const c = inner(ctx);
        const of = it.t === 'list' ? it.of : it.t === 'text' ? TEXT : ANY;
        c.vars.set(e.name, of);
        c.keepGroup = true;
        if (it.t === 'channel') err('go through a channel with `for each` — a list is made from another list', line);
        const body = (x) => closureExpr(e.name, of, x, c, line);
        return `_fx_each(${it.t === 'text' ? `split(${X(e.iter, ctx)}, "")` : X(e.iter, ctx)}, ${body(e.out)}, ${e.where ? body(e.where) : 'make with _x\nreturn 1\nend'})`;
      }
      case 'race': return typed(`_fx_race([${e.arms.map((a) => taskArm(a, taskCtx(ctx, e))).join(', ')}], ${e.success ? 1 : 0})`, T(e, ctx));
      case 'all': return `_fx_all([${e.arms.map((a) => taskArm(a, ctx)).join(', ')}], ${e.limit ? numberOf(e.limit, ctx) : 0})`;
      case 'within': if (!ctx.marked) raise(ctx, ['Timeout'], line, false); return typed(`_fx_within(${numberOf(e.ms, ctx)}, ${thunk(e.arm, { ...ctx, marked: false })})`, T(e, ctx));
      case 'start': {
        if (!ctx.group) err('start needs a `together` block around it, which waits until every task inside has ended', line);
        // a failure comes out where the block ends, so only what surrounds the block can catch it
        return `_fx_start(${ctx.group.v}, ${taskBody(e.body, { ...ctx, guard: ctx.guard.slice(0, ctx.group.guards), marked: false }, line)})`;
      }
      case 'channel':
        resolve(e.of, ctx.tenv);
        if (e.limit && constant(e.limit) !== undefined && constant(e.limit) < 1) err('a limit must be at least 1', line);
        return `_fx_channel(${e.limit ? numberOf(e.limit, ctx, 'the limit') : 0})`;
      case 'raw': return e.code;
      case 'clas': return C.as(e, ctx);
      default: err(`cannot use ${e.k} here`, line);
    }
    return '';
  }
  const taskCtx = (ctx, e) => (e.success ? { ...ctx, marked: true } : ctx);
  const quote = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
  const thunk = (e, ctx) => closure([], [{ k: 'return', expr: e, line: e.line }], ctx, e.line ?? ctx.line);
  function closureExpr(name, t, e, ctx, line) {
    return closure([name], [{ k: 'rebind', name, type: t }, { k: 'return', expr: e, line }], ctx, line, null, null, new Map([[name, t]]));
  }
  /** names a closure body reads that live outside it */
  function freeNames(body, bound, ctx) {
    const out = new Set();
    const walk = (x) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      const add = (n) => {
        if (bound.has(n)) return;
        if (ctx.subst.has(n)) { walkCode(ctx.subst.get(n)); return; }
        if (ctx.vars.has(n) || globals.has(n)) out.add(n);
      };
      if (x.k === 'ident' || x.k === 'cell' || x.k === 'cellset') add(x.name);
      if (x.k === 'callv' || (x.k === 'call' && ctx.vars.has(x.name))) add(x.name);
      if (x.k === 'setIndex' || x.k === 'setField') add(x.name);
      for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') walk(v);
    };
    const walkCode = (s) => s.free.forEach((n) => out.add(n));
    walk(body);
    return out;
  }
  function closure(params, body, ctx, line, rawParams = null, caps = null, paramTypes = new Map(), gives = null, seen = null) {
    const names = rawParams ?? params;
    const sets = new Set(names);
    collectNames(body, sets);
    const free = caps ? new Set(caps) : freeNames(body, sets, ctx);
    if (ctx.tape && usesName(body, ctx.tape)) free.add(ctx.tape);
    if (ctx.layerState && !caps) free.add('_st');
    const group = ctx.keepGroup && ctx.group && containsKind(body, 'start') ? ctx.group : null;
    if (group) free.add(group.v);
    const c = freshCtx({
      vars: new Map([...ctx.vars].filter(([n]) => free.has(n))), subst: ctx.subst, fn: ctx.fn, uses: ctx.uses, raised: ctx.raised, provided: ctx.provided,
      guard: ctx.guard, tape: ctx.tape, free: ctx.free, marked: ctx.marked, layerState: ctx.layerState, inClosure: true, tenv: ctx.tenv, gives, seen, group, sums: ctx.sums, around: caps ? null : ctx, cl: ctx.cl, essence: ctx.essence, unit: ctx.unit,
    });
    for (const n of free) if (!c.vars.has(n)) c.vars.set(n, globals.get(n) ?? ANY);
    for (const n of names) { c.vars.set(n, paramTypes.get(n) ?? ANY); if (ctx.cl && !['any', 'dyn'].includes(paramTypes.get(n)?.t ?? 'any')) c.declared.set(n, paramTypes.get(n)); }
    const out = captureOut(() => functionBody(body, c, line));
    if (gives && !gives.guess && gives.t !== 'dyn') mustReturn('this function value', gives, body, line);
    if (gives?.t === 'dyn' && !closed(body)) out.push([line, 'return 0']);
    const caught = [...free].filter((n) => !names.includes(n));
    // the compilers may not know that a value caught from outside is a decimal or a number
    out.unshift(...caught.filter((n) => ['float', 'number'].includes(base(c.vars.get(n) ?? ANY).t)).flatMap((n) => rebind(n, base(c.vars.get(n))).map((x) => [line, x])));
    return `make${names.length ? ' with ' + names.join(' ') : ''}${caught.length ? ' capture ' + caught.join(' ') : ''}\n${out.map((o) => o[1]).join('\n')}\nend`;
  }
  function usesName(x, n) {
    if (!x || typeof x !== 'object') return false;
    if (Array.isArray(x)) return x.some((y) => usesName(y, n));
    if (x.k === 'ident' && x.name === n) return true;
    return Object.values(x).some((v) => v && typeof v === 'object' && usesName(v, n));
  }
  function collectNames(body, out) {
    const walk = (x) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (x.k === 'set' || x.k === 'foreach' || x.k === 'celldef') out.add(x.name);
      if (x.k === 'clmatch') x.arms.forEach((a) => formNames(a.pat, out));
      if (x.k === 'bind') out.add(x.name);
      if (x.k === 'attempt') x.arms.forEach((a) => a.name && out.add(a.name));
      if (x.k === 'lambda' || x.k === 'comp' || x.k === 'start') { if (x.k === 'comp') out.delete(x.name); return; }
      for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v);
    };
    walk(body);
  }

  const formNames = (q, out) => { if (!q) return; if (q.f === 'name') out.add(q.name); if (q.rest) out.add(q.rest); formNames(q.inner, out); [...q.any ?? [], ...q.items ?? [], ...(q.named ?? q.cells ?? []).map((x) => x[1])].forEach((x) => formNames(x, out)); };

  // ── gaps ─────────────────────────────────────────────────────────────
  let anyGaps = false;
  const isGap = (e) => e?.k === 'hole';
  /** what belongs into a gap inside `e` follows from what stands next to it */
  function hintIn(e, ctx) {
    const tell = (x, t) => { if (isGap(x) && t && t.t !== 'any') x.hint = t; };
    const like = (x, y) => { if (isGap(x) && !isGap(y) && y) tell(x, base(T(y, ctx))); };
    switch (e.k) {
      case 'bin':
        if (!isGap(e.l) && !isGap(e.r)) return;
        if (e.op === 'and' || e.op === 'or') { tell(e.l, TRUTH); tell(e.r, TRUTH); return; }
        if (isGap(e.l) && isGap(e.r)) { if (e.op !== 'is' && e.op !== 'is not' && e.op !== '+') { tell(e.l, NUM); tell(e.r, NUM); } return; }
        like(e.l, e.r); like(e.r, e.l);
        return;
      case 'un': tell(e.x, e.op === 'not' ? TRUTH : NUM); return;
      case 'ifx': tell(e.cond, TRUTH); like(e.a, e.b); like(e.b, e.a); return;
      case 'orelse': if (isGap(e.r)) { const t = base(T(e.l, ctx)); tell(e.r, t.t === 'maybe' ? t.of : t); } return;
      case 'index': tell(e.idx, base(T(e.target, ctx)).t === 'tome' ? TEXT : NUM); return;
      case 'slice': case 'range': tell(e.from, NUM); tell(e.to, NUM); return;
      case 'list': { const known_ = e.items.find((x) => !isGap(x)); if (known_) e.items.forEach((x) => like(x, known_)); return; }
      case 'call': {
        if (funcs.has(e.name) || ctx.vars.has(e.name)) return;
        const want = GAP_ARGS[e.name];
        if (want) e.args.forEach((a, i) => tell(a.e, want[Math.min(i, want.length - 1)]));
        return;
      }
      default:
    }
  }
  /** the same for the gaps that stand in a statement by themselves */
  function hintAt(s) {
    const tell = (x, t) => { if (isGap(x)) x.hint = t; };
    if (['if', 'while', 'assert'].includes(s.k)) tell(s.cond ?? s.expr, TRUTH);
    if (s.k === 'match') s.arms.forEach((a) => tell(a.guard, TRUTH));
    if (s.k === 'foreach') tell(s.iter, { t: 'list', of: ANY });
    if (s.k === 'wait' || s.k === 'together') tell(s.expr ?? s.limit, NUM);
    if (s.k === 'throw') tell(s.expr, TEXT);
  }
  /** notes a gap where a value of type `t` belongs (null: a whole step), and what there is that fits */
  function gap(e, t, ctx, step = false) {
    const want = t && !unsaid(base(t)) && !t.guess ? t : null;
    // what is close by comes first
    const seen = new Map();
    const add = (xs) => { for (const [n, x] of xs) if (!seen.has(n)) seen.set(n, x); };
    for (let c = ctx; c; c = c.around) add([...c.vars, ...[...c.subst].map(([k, v]) => [k, v.type])]);
    if (!ctx.top) add(globals);
    for (const n of [...seen.keys()]) if (n.startsWith('_') || (opts.own && !opts.own.has(n))) seen.delete(n);
    const fit = (x) => !unsaid(base(x)) && sameType(base(x), base(want));
    const have = [];
    for (const [n, x] of seen) {
      if (!want) { have.push(unsaid(base(x)) ? n : `${n}: ${typeName(x)}`); continue; }
      if (fit(x)) have.push(n);
      const d = base(x).t === 'name' ? types.get(base(x).name) : null;
      if (d?.k === 'record' && !fit(x)) for (const f of d.fields) if (fit(f.type)) have.push(`${n}.${f.name}`);
    }
    const make = [];
    if (want) {
      for (const f of funcs.values()) if (f.returns && !f.tparams && !f.name.startsWith('_') && f.name !== ctx.fn?.name && (!opts.own || opts.own.has(f.name)) && fit(f.returns)) have.push(`${f.name}(${f.params.map((q) => q.name).join(', ')})`);
      const b = base(want);
      const d = b.t === 'name' ? types.get(b.name) : null;
      const shape = (c) => (c.fields.length ? `${c.name}(${c.fields.map((f) => `${f.name}: ${typeName(f.type)}`).join(', ')})` : c.name);
      if (d?.k === 'record') make.push(shape({ name: typeName(b), fields: d.fields }));
      if (d?.k === 'choice') make.push(...d.cases.map(shape));
      if (b.t === 'maybe') make.push(`Some(${base(b.of).t === 'any' ? 'x' : typeName(b.of)})`, 'None');
      if (b.t === 'truth') make.push('true', 'false');
    }
    const some = (xs) => xs.slice(0, 8).join(', ') + (xs.length > 8 ? ', …' : '');
    const name = want && typeName(want);
    let message;
    if (step) message = have.length ? `still to do: a step is missing here — you have ${some(have)}` : 'still to do: a step is missing here';
    else if (!want) message = have.length ? `still to do: any value can stand here — you have ${some(have)}` : 'still to do: any value can stand here';
    else if (have.length && make.length) message = `still to do: a value of type ${name} belongs here — these fit: ${some(have)}; or a new one: ${some(make)}`;
    else if (have.length) message = `still to do: a value of type ${name} belongs here — these fit: ${some(have)}`;
    else if (make.length) message = `still to do: a value of type ${name} belongs here, for example ${some(make)}`;
    else message = `still to do: a value of type ${name} belongs here — nothing you have fits yet`;
    gaps.set(e.id, { id: e.id, line: e.line, message, type: name ?? null, note: e.note === null ? null : textOf(e.note), fits: have, make });
    return `_fx_gap(${e.line}, ${e.note ?? '""'})`;
  }
  // ── types that are still missing (`x: todo`) ─────────────────────────
  // Such a type is `anything` with the gap's id. While the program is worked out, `given`
  // collects the types of what is handed over there and `used` what it is used as.
  // index.mjs then lowers the program once more with the type that fits all of it.
  function findMissing(x, owner) {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach((y) => findMissing(y, owner)); return; }
    if (x.gap) { missing.set(x.gap, { id: x.gap, line: x.line, note: x.note, owner, given: [], used: [] }); return; }
    const inside = x.k === 'func' ? x : owner;
    for (const v of Object.values(x)) if (v && typeof v === 'object') findMissing(v, inside);
  }
  /** a value of type `have` is handed to a place of type `want` */
  function meet(want, have, line, ctx) {
    if (!want || !have || want === have) return;
    if (want.gap) { if (have.t !== 'any') learn('given', want.gap, have, line, ctx); return; }
    if (have.gap) { if (want.t !== 'any') learn('used', have.gap, want, line, ctx); return; }
    if (want.of && have.of) { meet(want.of, have.of, line, ctx); return; }
    if (want.t === 'fn' && have.t === 'fn') {
      want.args?.forEach((a, i) => meet(a, have.args?.[i], line, ctx));
      meet(want.ret, have.ret, line, ctx);
    }
    const [a, b] = [want, have].map((t) => (t.t === 'name' ? types.get(t.name) : null));
    if (a?.generic && a.generic === b?.generic) a.args.forEach((x, i) => meet(x, b.args[i], line, ctx));
  }
  function learn(how, id, t, line, ctx) {
    const m = missing.get(id);
    if (!m) return;
    const open = (x) => !!x && (isParam(x) || [x.of, x.ret, ...(x.args ?? []), ...(x.t === 'name' ? types.get(x.name)?.args ?? [] : [])].some((y) => y && open(y)));
    // `T` means something only where it is declared; a copy of a generic function says less than `T`
    if (open(t) ? m.owner?.name !== ctx.fn?.name : ctx.tenv.size && m.owner && ctx.fn?.name === m.owner.name) return;
    m[how].push({ t, line });
  }
  /** what a value whose type is missing is used as, from what stands next to it */
  function usedAs(e, ctx) {
    const gapOf = (x) => (x?.k === 'ident' || x?.k === 'field' ? T(x, ctx) : null)?.gap;
    const use = (x, t) => { const id = gapOf(x); if (id && t && t.t !== 'any') learn('used', id, t, e.line ?? ctx.line, ctx); };
    switch (e.k) {
      case 'bin':
        if (e.op === 'and' || e.op === 'or') return;
        // two lists: what is inside one says what is inside the other
        if (e.op === '+' || e.op === 'is' || e.op === 'is not') { const [a, b] = [T(e.l, ctx), T(e.r, ctx)]; if (a.of && b.of) { meet(a, b, e.line ?? ctx.line, ctx); meet(b, a, e.line ?? ctx.line, ctx); return; } }
        use(e.l, gapOf(e.l) && T(e.r, ctx));
        use(e.r, gapOf(e.r) && T(e.l, ctx));
        return;
      case 'un': use(e.x, e.op === 'not' ? TRUTH : NUM); return;
      case 'call':
        if (!funcs.has(e.name) && !ctx.vars.has(e.name)) { const want = GAP_ARGS[e.name]; if (want) e.args.forEach((a, i) => use(a.e, want[Math.min(i, want.length - 1)])); }
        return;
      case 'field': {
        if (!gapOf(e.target)) return;
        const has = [...types.values()].filter((d) => d.k === 'record' && !d.builtin && !d.generic && d.fields.some((f) => f.name === e.name));
        if (has.length === 1) use(e.target, { t: 'name', name: has[0].name });
        return;
      }
      default:
    }
  }
  /** one type for all of them, null when there is none */
  function together_(xs) {
    let out = null;
    for (const { t } of xs) {
      const a = out && base(out);
      const b = base(t);
      if (!out) out = t;
      else if (a.t === 'number' && b.t === 'float') out = t;
      else if (a.t === 'float' && b.t === 'number' || a.t === 'number' && b.t === 'truth') continue;
      else if (a.t === 'truth' && b.t === 'number') out = t;
      else if (!sameType(a, b)) return null;
      else if (holes(t) < holes(out)) out = t;
    }
    return out;
  }
  /** a worked-out type as the parser would give it */
  function asParsed(t) {
    if (t.t === 'any') return { t: 'any' };
    if (t.t === 'dyn') return { t: 'dyn', ...(t.of && { of: asParsed(t.of) }), ...(t.is && { is: t.is }) };
    if (t.of) return { t: t.t, of: asParsed(t.of) };
    if (t.t === 'fn') return { t: 'fn', args: t.args && t.args.map(asParsed), ret: asParsed(t.ret), line: 0 };
    if (t.t !== 'name') return { t: t.t, ...(t.name && { name: t.name }) };
    const d = types.get(t.name);
    if (d?.k === 'param') return { t: 'name', name: typeName(t), line: 0 };
    return d?.generic ? { t: 'name', name: d.generic, args: d.args.map(asParsed), line: 0 } : { t: 'name', name: t.name, line: 0 };
  }
  function typesMissing() {
    const at = (xs) => { const all = [...new Set(xs.map((x) => x.line))].sort((a, b) => a - b); return all.slice(0, 5).join(', ') + (all.length > 5 ? ', …' : ''); };
    return [...missing.values()].map((m) => {
      const sure = (xs) => { const s = xs.filter((x) => !x.t.guess); return s.length ? s : xs; };
      const seen = m.given.length ? sure(m.given) : sure(m.used);
      const t = together_(seen);
      const name = t && typeName(t);
      const says = (n, how, xs) => `still to do: the type ${n} belongs here (${how} on line ${at(xs)})`;
      // when what is given does not fit, what it is used as may
      const second = m.given.length ? together_(sure(m.used)) : null;
      let message = 'still to do: a type belongs here, but nothing says yet which one';
      if (t) message = says(name, m.given.length ? 'given' : 'used so', seen);
      else if (seen.length) {
        const by = new Map();
        for (const x of seen) by.set(typeName(x.t), [...by.get(typeName(x.t)) ?? [], x]);
        message = `still to do: several types meet here: ${[...by].map(([n, xs]) => `${n} (line ${at(xs)})`).join(', ')}`;
      }
      return { id: m.id, line: m.line, message, type: name, note: m.note === null ? null : textOf(m.note), fits: [], make: [], parsed: t && asParsed(t), sure: m.given.length > 0,
        other: second && typeName(second) !== name ? { type: typeName(second), parsed: asParsed(second), message: says(typeName(second), 'used so', sure(m.used)) } : null };
    });
  }

  function textOf(raw) { const v = constant({ k: 'str', raw }); return v === undefined ? raw.slice(1, -1) : v; }

  function binary(e, ctx) {
    const line = e.line;
    const a = T(e.l, ctx);
    const b = T(e.r, ctx);
    const ab = base(a);
    const bb = base(b);
    // a value of any type in a library can be a classic one
    if ((ab.t === 'dyn' || bb.t === 'dyn') && e.op !== 'and' && e.op !== 'or' && (ab.t !== 'text' && bb.t !== 'text' || e.op !== '+')) {
      const [l, r] = [[e.l, a], [e.r, b]].map(([x, t]) => C.toDyn(X(x, ctx), t, line));
      if (e.op === 'is' || e.op === 'is not') return e.op === 'is' ? `_fx_dy_same(${l}, ${r})` : `(not _fx_dy_same(${l}, ${r}))`;
      return `_fx_dy_${{ '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '%': 'mod', '<': 'less', '>': 'more', '<=': 'at_most', '>=': 'at_least' }[e.op]}(${l}, ${r})`;
    }
    if (e.op === 'and' || e.op === 'or') return `(${X(e.l, ctx)} ${e.op} ${X(e.r, ctx)})`;
    const structured = (t) => t.t === 'name' || t.t === 'maybe' || t.t === 'list';
    if (e.op === 'is' || e.op === 'is not') {
      if (structured(ab) || structured(bb)) {
        const t = structured(ab) && !(ab.of && ab.of.t === 'any') ? ab : bb;
        const other = t === ab ? bb : ab;
        if (isParam(t) && other.t === 'number' && can(t, 'calculate')) return `(${X(e.l, ctx)} ${e.op} ${X(e.r, ctx)})`;
        if (other.t !== 'any' && !sameType(t, other)) err(`these can never be equal: one is ${typeName(ab)}, the other ${typeName(bb)}`, line);
        if (!(t.of && base(t.of).t === 'any' && t.t === 'list')) {
          const q = eqExpr(X(e.l, ctx), X(e.r, ctx), t, line);
          return e.op === 'is' ? q : `(not ${q})`;
        }
      }
      return `(${X(e.l, ctx)} ${e.op} ${X(e.r, ctx)})`;
    }
    if (['<', '>', '<=', '>='].includes(e.op)) {
      if (ab.t === 'list' || ab.t === 'maybe' || ab.t === 'dynref' || ab.t === 'fn') err(`${typeName(ab)} has no order, so it cannot be compared with ${e.op}`, line);
      if (ab.t === 'name' && bb.t === 'name' && ab.name !== bb.name) err(`these cannot be compared: one is ${typeName(ab)}, the other ${typeName(bb)}`, line);
      if (ab.t === 'name' && bb.t === 'name') return `(${derive('order', ab, line)}(${X(e.l, ctx)}, ${X(e.r, ctx)}) ${e.op} 0)`;
      if (ab.t === 'text' && bb.t === 'text') return `(_fx_cmp_text(${X(e.l, ctx)}, ${X(e.r, ctx)}) ${e.op} 0)`;
    }
    for (const [x, y] of [[ab, bb], [bb, ab]]) if (isParam(x) && y.t !== 'text') {
      if (!can(x, 'calculate')) err(`nothing says that ${typeName(x)} can calculate — add \`where ${typeName(x)} can calculate\``, line);
      if (y.t !== 'any' && y.t !== 'number' && !sameType(x, y)) err(`cannot calculate with ${typeName(ab)} and ${typeName(bb)}`, line);
    }
    const whole = ctx.sums && e.op in SUM_OPS ? wholeSum(e, ab, bb, ctx, line) : null;
    if (whole) return whole;
    let l = X(e.l, ctx);
    let r = X(e.r, ctx);
    if (ab.t === 'float' && bb.t === 'number') r = `i2f(${r})`;
    if (ab.t === 'number' && bb.t === 'float') l = `i2f(${l})`;
    if (e.op === '+' && ab.t === 'list' && bb.t === 'list') return `_fx_join_lists(${l}, ${r})`;
    if (e.op === '+' && ab.t === 'text' && bb.t === 'dyn') return `(${l} + _fx_dy_show(${r}))`;
    if (e.op === '+' && ab.t === 'dyn' && bb.t === 'text') return `(_fx_dy_show(${l}) + ${r})`;
    if (e.op === '+' && (ab.t === 'text') !== (bb.t === 'text')) {
      const o = ab.t === 'text' ? bb : ab;
      if (o.t !== 'any') err(`+ joins text with text, but one side is ${typeName(o)} — use str(…) or f"…"`, line);
    }
    return `(${l} ${e.op} ${r})`;
  }

  // ── exact, clamped, wrapped ──────────────────────────────────────────
  function unsureSum(line) { soft('cannot tell whether this is a whole number — give it a type', line); return '0'; }
  /** what `e.l op e.r` becomes inside exact(…) and its relatives; null when it is no sum of whole numbers */
  function wholeSum(e, a, b, ctx, line) {
    if (isParam(a) || isParam(b)) { ctx.sums.used = true; return null; }
    if (['text', 'list'].includes(a.t) || ['text', 'list'].includes(b.t) || a.t === 'float' || b.t === 'float') return null;
    if (a.t === 'any' || b.t === 'any') return unsureSum(line);
    if (a.t !== 'number' || b.t !== 'number') return null;
    ctx.sums.used = true;
    if (ctx.sums.how !== 'wrapped') return `_fx_num_${SUMS[ctx.sums.how]}_${SUM_OPS[e.op]}(${X(e.l, ctx)}, ${X(e.r, ctx)})`;
    if (e.op === '/') return `_fx_num_low(_fx_num_div(${low(X(e.l, ctx))}, ${low(X(e.r, ctx))}))`;
    if (e.op === '%') return `_fx_num_mod(${low(X(e.l, ctx))}, ${low(X(e.r, ctx))})`;
    return `_fx_num_low(${modular(e, ctx)})`;
  }
  const low = (code) => (/^_fx_num_(?:low|mod|wr_\w+|read)\(/.test(code) || /^\d{1,9}$/.test(code) ? code : `_fx_num_low(${code})`);
  /** + - * inside each other: only the last answer has to be cut to 32 bits */
  function modular(e, ctx) {
    if (e.k !== 'bin' || !['+', '-', '*'].includes(e.op) || base(T(e.l, ctx)).t !== 'number' || base(T(e.r, ctx)).t !== 'number') return X(e, ctx);
    const l = modular(e.l, ctx);
    // two products of 64 bits would natively be cut too, which changes nothing in the low 32
    return `(${l} ${e.op} ${modular(e.r, ctx)})`;
  }
  /** the built-in functions that can give a number that does not fit */
  function numberCall(n, args, ctx, line) {
    if (!ctx.sums || args.length !== 1) return null;
    const how = SUMS[ctx.sums.how];
    const t = base(T(args[0], ctx));
    const x = () => { ctx.sums.used = true; return X(args[0], ctx); };
    if (n === 'int' && t.t === 'text') return `_fx_num_read(${{ ex: 1, wr: 2, cl: 3 }[how]}, ${x()})`;
    if ((n === 'f2i' || n === 'int') && t.t === 'float') return `_fx_num_${how === 'ex' ? 'ex' : 'cl'}_f2i(${x()})`;
    if (n === 'abs' && t.t === 'number') return `_fx_num_${how}_abs(${x()})`;
    if (n === 'sum' && t.t === 'list' && base(t.of).t === 'number') return `_fx_num_${how}_sum(${x()})`;
    return ['int', 'f2i', 'abs', 'sum'].includes(n) && (t.t === 'any' || (t.t === 'list' && base(t.of).t === 'any')) ? unsureSum(line) : null;
  }

  function construct(c, args, line, ctx) {
    const fields = c.fields;
    const given = new Map();
    let spread = null;
    let at = 0;
    for (const a of args) {
      if (a.spread) { spread = a.e; continue; }
      if (a.name) {
        if (!fields.some((f) => f.name === a.name)) err(`${c.name} has no field called ${a.name}`, line);
        if (given.has(a.name)) err(`${c.name}: ${a.name} is given twice`, line);
        given.set(a.name, a.e);
      } else {
        if (at >= fields.length) err(`${c.name}: expected ${fields.length} values, got ${args.length}`, line);
        given.set(fields[at++].name, a.e);
      }
    }
    if (spread && spread.k !== 'ident') err(`copy from a variable: ${c.name}(..name, …)`, line);
    const cells = fields.map((f) => {
      if (given.has(f.name)) return `"${f.name}": ${coerce(given.get(f.name), f.type, ctx, `${c.name}.${f.name}`)}`;
      if (spread) return `"${f.name}": ${X(spread, ctx)}["${f.name}"]`;
      if (f.def) return `"${f.name}": ${coerce(f.def, f.type, freshCtx({ cl: Boolean(f.cl) }), `${c.name}.${f.name}`)}`;
      return err(`${c.name} is missing ${f.name}`, line);
    });
    // A tome written with any text in it makes v2 read every entry as text, so
    // the literal goes through a helper that keeps its entries' own kinds.
    return `_fx_value({ ${[`"tag": "${c.name}"`, ...cells].join(', ')} })`;
  }

  function callFunc(f, args, ctx, line, label) {
    for (const s of expandNeeds(f.needs)) use(ctx, s, line);
    if (f.fails.length && !ctx.marked) raise(ctx, f.fails, line, false);
    const c = ctx.marked ? { ...ctx, marked: false } : ctx;
    const code = `${f.id ?? f.name}(${args.map((a, i) => coerce(a, f.params[i].type, c, `${label}: ${f.params[i].asked ?? f.params[i].name}`)).join(', ')})`;
    return f.returns ? typed(code, f.returns) : code;
  }
  function callVar(n, args, ctx, line) {
    const t = ctx.vars.has(n) ? base(ctx.vars.get(n)) : ANY;
    if (!['any', 'fn'].includes(t.t)) err(`${n} is ${typeName(t)}, not a function`, line);
    return typed(`call ${n}(${fnArgs(t, args, ctx, n, line).join(', ')})`, t.t === 'fn' ? t.ret : ANY);
  }
  /** is this the name of something that a call makes: a record, a case, a checked type? */
  const makes = (n) => !funcs.has(n) && (templates.get(n)?.k === 'record' || types.get(n)?.k === 'record' || types.get(n)?.k === 'type' || cases.has(n));
  function mapTogether(xs, f, want, ctx, line) {
    if (f.k === 'lambda') for (const n of freeNames(f.body, new Set([...f.params, ...collectedNames(f.body)]), ctx)) {
      const t = ctx.vars.get(n) ?? globals.get(n) ?? ANY;
      if ((changeable(t) || unknown(t)) && !onlyRead(n, f.body, unknown(t) || inside(t))) err(`this function changes ${n}, which the other tasks use at the same time — let it return a value instead, or keep ${n} in shared(…)`, line);
    }
    tasks.push([f]);
    return `_fx_map_together(${xs}, ${coerce(f, want, ctx, 'map_together: the function')})`;
  }
  function call(e, ctx, want) {
    const { name: n, line } = e;
    const plainArgs = () => e.args.map((a) => { if (a.name || a.spread) err(`${n} takes its values in order, without names`, line); return a.e; });
    if (ctx.vars.has(n)) return callVar(n, plainArgs(), ctx, line);
    // what a layer was given or keeps may be a function too
    if (ctx.subst.has(n) && base(ctx.subst.get(n).type).t === 'fn') return callValue(ctx.subst.get(n).code, plainArgs(), base(ctx.subst.get(n).type), line, ctx, n);
    if (templates.get(n)?.k === 'record' && !funcs.has(n)) return construct(types.get(madeType(templates.get(n), templates.get(n).fields, e, ctx, want).name), e.args, line, ctx);
    const d = types.get(n);
    if (d?.k === 'record' && !funcs.has(n)) return construct(d, e.args, line, ctx);
    if (d?.k === 'type') { const [a] = plainArgs(); return coerce(a, { t: 'name', name: n }, ctx, n); }
    if (cases.has(n) && !funcs.has(n)) {
      const c = cases.get(n);
      if (c.tmpl) return construct(types.get(madeType(c.tmpl, c.tmpl.cases.find((x) => x.name === n).fields, e, ctx, want).name).cases.find((x) => x.name === n), e.args, line, ctx);
      if (e.targs) err(`${n} does not take types`, line);
      const w = want ? base(want) : null;
      if (c.name === 'Some' && w?.t === 'maybe') return construct({ ...c, fields: [{ name: 'val', type: w.of }] }, e.args, line, ctx);
      return construct(c, e.args, line, ctx);
    }
    if (funcs.has(n)) {
      const args = plainArgs();
      const f0 = funcs.get(n);
      if (e.targs && !f0.tparams) err(`${n} does not take types`, line);
      if (args.length !== f0.params.length) err(`${n}: expected ${f0.params.length} args, got ${args.length}`, line);
      const label = n.replace(/^_cl_|^v_(?=[\p{L}\p{N}_]+$)/u, (x) => (x === '_cl_' || Object.hasOwn(BUILTIN_TYPES, n.slice(2)) || TAKEN.has(n.slice(2)) ? '' : x));
      if (!f0.tparams) return callFunc(f0, args, ctx, line, label);
      const f = fill(f0, args, ctx, { want, targs: e.targs, line });
      calls.set(e.source ?? e, { f, args });
      return callFunc(f, args, ctx, line, label);
    }
    const args = plainArgs();
    const typeArg = () => namedType(args[0], ctx) ?? err(`${n} needs a type name first`, line);
    switch (n) {
      case 'to_json': return writeExpr(X(args[0], ctx), T(args[0], ctx), line);
      case 'from_json': {
        if (!ctx.marked) raise(ctx, ['BadJson'], line, false);
        return `${derive('read', typeArg(), line)}(_fx_json_parse(${ctx.cl ? coerce(args[1], TEXT, ctx, 'the JSON') : X(args[1], ctx)}), "value")`;
      }
      case 'from_args': {
        if (!ctx.marked) raise(ctx, ['BadArgs'], line, false);
        return `${derive('cli', typeArg(), line)}(${args[1] ? ctx.cl ? coerce(args[1], { t: 'list', of: TEXT }, ctx, 'the arguments') : X(args[1], ctx) : 'split(read_file("sdev:args"), "\\n")'})`;
      }
      case 'default_of': return defaultExpr({ name: n, type: typeArg() }, line);
      case 'exact': case 'clamped': case 'wrapped': {
        if (args.length !== 1) err(`${n}: expected 1 args, got ${args.length}`, line);
        if (n === 'exact' && !ctx.marked) raise(ctx, ['BadNumber'], line, false);
        const t = base(T(args[0], ctx));
        if (t.t === 'any') return unsureSum(line);
        // a copy of code for any type: decimals have no last number to go past
        if (t.t === 'float' && ctx.tenv.size) return X(args[0], { ...ctx, marked: false, sums: null });
        if (!['number', 'truth'].includes(t.t) && !isParam(t)) err(`${n} calculates with whole numbers, but this is ${typeName(t)}`, line);
        const sums = { how: n, used: false };
        const code = X(args[0], { ...ctx, marked: false, sums });
        if (!sums.used && !pending) err(`nothing is calculated between the parentheses of ${n} — write the calculation itself there`, line);
        return code;
      }
      case 'explore': return exploreCall(args[0]?.name, args[1] ? numberOf(args[1], ctx, 'the limit') : null, line);
      case 'hash': {
        const t = base(T(args[0], ctx));
        if (isParam(t) && !can(t, 'hash')) err(`nothing says that ${typeName(t)} can hash — add \`where ${typeName(t)} can hash\``, line);
        if (t.t === 'name' && !isParam(t) && !types.get(t.name).derive.includes('hash')) err(`${types.get(t.name).name} cannot be used this way until it derives hash — add \`deriving hash\` to ${types.get(t.name).name}`, line);
        if (isParam(t)) return '0';
        if (t.t === 'any') break;
        return `_fx_hash(${showExpr(X(args[0], ctx), t, line)})`;
      }
      case 'task_time': return '_fx_time()';
      case 'cores': return '_fx_cores()';
      case 'shared': {
        if (args.length !== 1) err(`shared: expected 1 args, got ${args.length}`, line);
        const t = T(e, ctx, want).of;
        if (unknown(t)) soft('cannot tell what this shared value holds — give it a type, like `set seen: shared of list of text to shared([])`', line);
        return `_fx_shared(${handOver(args[0], t, ctx, 'this shared value')})`;
      }
      case 'one_by_one': {
        if (!ctx.orders) err('one_by_one belongs into a test `in any order`', line);
        if (args.length !== 1) err(`one_by_one: expected 1 args, got ${args.length}`, line);
        return `_fx_x_outcome(${showExpr(X(args[0], ctx), T(args[0], ctx), line)})`;
      }
      case 'map_together': {
        if (args.length !== 2) err(`map_together: expected 2 args, got ${args.length}`, line);
        const xs = base(T(args[0], ctx));
        if (xs.t !== 'list' && xs.t !== 'any') err(`map_together needs a list, but this is ${typeName(xs)}`, line);
        return mapTogether(X(args[0], ctx), args[1], { t: 'fn', args: [xs.of ?? ANY], ret: ANY }, ctx, line);
      }
      case 'discard': return `_fx_drop(${X(args[0], ctx)})`;
      case 'str': if (args.length === 1) { const t = T(args[0], ctx); if (!['any', 'number', 'truth'].includes(base(t).t)) return showExpr(X(args[0], ctx), t, line); } break;
      default:
    }
    const sure = numberCall(n, args, ctx, line);
    if (sure) return sure;
    // `int` and `num` read texts; here the types say what is a number or decimal already
    if ((n === 'int' || n === 'num') && args.length === 1) {
      const t = T(args[0], ctx);
      const whole = ['number', 'truth'].includes(base(t).t);
      if (!t.guess && (whole || base(t).t === 'float')) {
        const x = X(args[0], ctx);
        if (n === 'int') return whole ? x : `f2i(${typed(x, FLOAT)})`;
        return whole ? `i2f(${x})` : typed(x, FLOAT);
      }
    }
    if (!(n in BUILTIN_TYPES) && !HARDWARE.test(n)) err(`unknown function ${n}`, line);
    if (n === 'length' && args.length === 1 && base(T(args[0], ctx)).t === 'name') err('length needs text, a list or a tome', line);
    return `${n}(${args.map((a) => X(a, ctx)).join(', ')})`;
  }

  function methodCall(e, ctx, want) {
    const line = e.line ?? ctx.line;
    const r = e.recv.k === 'ident' ? e.recv.name : null;
    const args = e.args.map((a) => a.e);
    if (r && r === ctx.tape) {
      const count = { pick: 1, between: 2, truth: 0, text: 1, list: 3, one_of: 1, draw: 1 }[e.m];
      if (count !== undefined && args.length !== count) err(`${r}.${e.m}: expected ${count} args, got ${args.length}`, line);
      const one = () => (e.m === 'one_of' ? X(args[0], ctx) : numberOf(args[0], ctx));
      switch (e.m) {
        case 'pick': return `_fx_pick(${r}, ${one()})`;
        case 'between': return `_fx_between(${r}, ${one()}, ${numberOf(args[1], ctx)})`;
        case 'truth': return `_fx_pick(${r}, 2)`;
        case 'text': return `_fx_text(_fx_draw_text(${r}, ${one()}))`;
        case 'list': return `_fx_draw_list(${r}, ${one()}, ${numberOf(args[1], ctx)}, ${numberOf(args[2], ctx)})`;
        case 'one_of': return typed(`_fx_draw_one(${r}, ${one()})`, base(T(args[0], ctx)).of ?? ANY);
        case 'draw': {
          const t = namedType(args[0], ctx) ?? err('draw needs a record, choice or type name', line);
          return drawExpr(t, line).replace(/\(t\b/, `(${r}`);
        }
        default: err(`random input has no ${e.m} — use pick, between, truth, text, list, one_of or draw`, line);
      }
    }
    if (services.has(r) && !ctx.vars.has(r)) {
      const s = services.get(r);
      const o = s.ops.find((x) => x.name === e.m);
      if (!o) err(`${r} has no operation called ${e.m}`, line);
      if (args.length !== o.params.length) err(`${r}.${e.m}: expected ${o.params.length} args, got ${args.length}`, line);
      use(ctx, r, line);
      if (o.fails.length && !ctx.marked) raise(ctx, o.fails, line, false);
      const c = ctx.marked ? { ...ctx, marked: false } : ctx;
      return typed(`_sv_${r}_${e.m}(${args.map((a, i) => coerce(a, o.params[i].type, c, `${r}.${e.m}: ${o.params[i].name}`)).join(', ')})`, o.returns ?? ANY);
    }
    if (types.get(r)?.k === 'type' && e.m === 'check') {
      const d = types.get(r);
      needRefined(d);
      const x = ctx.cl ? coerce(args[0], base(d.base), ctx, r) : X(args[0], ctx);
      return `_fx_check(_fx_ok_${r}(${x}), ${x})`;
    }
    for (const a of e.args) if (a.name || a.spread) err(`${e.m} takes its values in order, without names`, line);
    const h = handleOf(e, ctx);
    if (h) return handleCall(h, e, args, ctx, line);
    const hit = traitCall(e, ctx, want, false);
    if (hit?.any) return '0';
    if (hit?.fn) return callValue(X({ k: 'field', target: e.recv, name: e.m, line }, ctx), args, hit.fn, line, ctx, e.m);
    if (hit) { calls.set(e, hit); return callFunc(hit.f, hit.args, ctx, line, e.m); }
    if (!r) { soft(`cannot tell what ${e.m} means here, because the type of this value is not known — give it a type`, line); return '0'; }
    return `${ctx.subst.has(r) ? err('method call needs a variable receiver', line) : r}.${e.m}(${args.map((a) => X(a, ctx)).join(', ')})`;
  }

  function handleCall(h, e, args, ctx, line) {
    const can_ = HANDLE_METHODS[h.t];
    const names_ = Object.keys(can_);
    if (!(e.m in can_)) err(`${HANDLES[h.t]} has no ${e.m} — use ${names_.slice(0, -1).join(', ')} or ${names_[names_.length - 1]}`, line);
    if (args.length !== can_[e.m]) err(`${e.m}: expected ${can_[e.m]} args, got ${args.length}`, line);
    const c = X(e.recv, ctx);
    const item = () => handOver(args[0], h.of, ctx, `what ${e.m} is given`);
    const fnArg = (ret) => coerce(args[0], { t: 'fn', args: [h.of], ret }, ctx, `what ${e.m} is given`);
    switch (e.m) {
      case 'send': return `_fx_send(${c}, ${item()})`;
      case 'try_send': return `_fx_try_send(${c}, ${item()})`;
      case 'receive': return `_fx_receive(${c}, 1)`;
      case 'try_receive': return `_fx_receive(${c}, 0)`;
      case 'close': return `_fx_close(${c})`;
      case 'waiting': return `_fx_waiting_in(${c})`;
      case 'closed': return `_fx_is_closed(${c})`;
      case 'join': return typed(`_fx_join(${c})`, h.of);
      case 'cancel': return `_fx_cancel(${c})`;
      case 'done': return `_fx_ended(${c})`;
      case 'get': return typed(`_fx_shared_get(${c}, ${copier(h.of, line)})`, h.of);
      case 'set': return `_fx_shared_set(${c}, ${item()})`;
      case 'change': return typed(`_fx_shared_change(${c}, ${fnArg(h.of)}, ${copier(h.of, line)})`, h.of);
      default: return typed(`_fx_shared_wait(${c}, ${fnArg(TRUTH)}, ${copier(h.of, line)})`, h.of);
    }
  }

  // ── patterns ─────────────────────────────────────────────────────────
  /** the test a pattern makes on `v` (canonical text), or 'true' */
  function patCond(pat, v, t, ctx) {
    if (base(t).t === 'dyn') return C.patCond(pat, v, ctx);
    if (ctx.cl) ctx = { ...ctx, cl: false };
    switch (pat.k) {
      case 'any': case 'bind': return '1';
      case 'lit': return `(${v} is ${X(pat.e, ctx)})`;
      case 'range': return `(${v} >= ${X(pat.from, ctx)} and ${v} <= ${X(pat.to, ctx)})`;
      default: {
        const { fields } = caseOf(pat, t);
        const conds = [`(${v}["tag"] is "${pat.name}")`];
        pat.args.forEach((a, i) => { const c = patCond(a, typed(`${v}["${fields[i].name}"]`, fields[i].type), fields[i].type, ctx); if (c !== '1') conds.push(c); });
        return conds.length > 1 ? `(${conds.join(' and ')})` : conds[0];
      }
    }
  }
  function caseOf(pat, t) {
    const b = base(t);
    const d = b.t === 'name' ? types.get(b.name) : null;
    let c = cases.get(pat.name);
    if (!c && types.get(pat.name)?.k === 'record') c = { ...types.get(pat.name), choice: pat.name };
    if (!c && templates.get(pat.name)?.k === 'record') c = { ...types.get(openType(templates.get(pat.name)).name), choice: pat.name };
    if (!c) err(`there is no case called ${pat.name}`, pat.line);
    if (d && c.choice !== d.name) err(`${pat.name} is not a case of ${typeName(b)}`, pat.line);
    if (d?.generic) c = d.k === 'record' ? { ...d, choice: d.name } : { ...d.cases.find((x) => x.name === pat.name), choice: d.name };
    if (b.t === 'maybe' && c.choice !== 'maybe') err(`${pat.name} is not Some or None`, pat.line);
    if (pat.args.length > c.fields.length) err(`${pat.name} holds ${c.fields.length} value(s), but ${pat.args.length} names are given`, pat.line);
    const fields = c.choice === 'maybe' && b.t === 'maybe' ? c.fields.map((f) => ({ ...f, type: b.of })) : c.fields;
    return { fields, choice: c.choice };
  }
  function patBinds(pat, v, t, out = []) {
    if (base(t).t === 'dyn') return C.patBinds(pat, v, out);
    if (pat.k === 'bind') out.push({ name: pat.name, code: v, type: t });
    if (pat.k === 'case') { const { fields } = caseOf(pat, t); pat.args.forEach((a, i) => patBinds(a, typed(`${v}["${fields[i].name}"]`, fields[i].type), fields[i].type, out)); }
    return out;
  }
  const total = (pat) => pat.k === 'any' || pat.k === 'bind';

  function checkCover(arms, t, line) {
    const open = arms.filter((a) => !a.guard);
    if (open.some((a) => a.pats.some(total))) return;
    const b = base(t);
    const seen = new Set();
    for (const a of open) for (const q of a.pats) if (q.k === 'case' && q.args.every(total)) seen.add(q.name);
    let all = null;
    if (b.t === 'name' && types.get(b.name).k === 'choice') all = types.get(b.name).cases.map((c) => c.name);
    else if (b.t === 'name' && types.get(b.name).k === 'record') all = [types.get(b.name).name];
    else if (b.t === 'maybe') all = ['Some', 'None'];
    else {
      const first = arms.flatMap((a) => a.pats).find((q) => q.k === 'case');
      const c = first && cases.get(first.name);
      if (c?.choice === 'maybe') all = ['Some', 'None'];
      else if (c?.choice === 'result') all = ['Ok', 'Err'];
      else if (c) all = (c.tmpl ?? types.get(c.choice)).cases.map((x) => x.name);
    }
    if (all) {
      const missing = all.filter((n) => !seen.has(n));
      if (missing.length) err(`this match does not cover ${missing.join(', ')} — add what is missing or an else arm`, line);
      return;
    }
    const hit = (v) => open.some((a) => a.pats.some((q) => (q.k === 'lit' ? constant(q.e) === v : q.k === 'range' && constant(q.from) <= v && v <= constant(q.to))));
    const d = b.t === 'truth' ? [0, 1] : domain(t);
    if (d && d[1] - d[0] <= 4096) {
      const missing = [];
      for (let v = d[0]; v <= d[1]; v++) if (fits(t, v) && !hit(v)) missing.push(b.t === 'truth' ? ['false', 'true'][v] : v);
      if (missing.length) err(`this match does not cover ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ' …' : ''} — add what is missing or an else arm`, line);
      return;
    }
    err('this match does not cover every value — add an else arm', line);
  }

  // ── statements ───────────────────────────────────────────────────────
  /** give control back after a block that swallowed a return / break / error */
  function carryOn(ctx, failed, message) {
    const l = ctx.line;
    emit(l, `if ${failed} is 1`);
    if (message !== null) { emit(l, `if ${ctx.ex} is 0`); emit(l, `throw ${message}`); emit(l, 'end'); }
    exits(ctx, l);
    emit(l, 'end');
  }
  function exits(ctx, l) {
    const loop = ctx.loops[ctx.loops.length - 1];
    if (loop !== undefined && loop === ctx.depth) {
      emit(l, `if ${ctx.ex} is 2`); emit(l, `set ${ctx.ex} to 0`); emit(l, 'break'); emit(l, 'end');
      emit(l, `if ${ctx.ex} is 3`); emit(l, `set ${ctx.ex} to 0`); emit(l, 'continue'); emit(l, 'end');
    }
    if (ctx.depth > 0) { emit(l, `if ${ctx.ex} is not 0`); emit(l, 'throw ""'); emit(l, 'end'); } else if (!ctx.top) { emit(l, `if ${ctx.ex} is 1`); emit(l, `return ${ctx.rv}`); emit(l, 'end'); }
  }
  /** run `body` so that whatever happens, control comes back here */
  function guarded(ctx, line, body) {
    const failed = tmp('f');
    const e = tmp('e');
    ctx.usesExit = true;
    emit(line, `set ${failed} to 0`);
    emit(line, `set ${e} to ""`);
    emit(line, 'attempt');
    ctx.depth++;
    body();
    ctx.depth--;
    emit(line, `rescue ${e}`);
    emit(line, `set ${failed} to 1`);
    emit(line, 'end');
    return { failed, e };
  }

  function giveBack(e, ctx, line) {
    const want = ctx.inClosure ? ctx.gives : ctx.fn ? ctx.fn.returns : null;
    if (e?.k === 'matchx') {
      const r = tmp('r');
      match(e, ctx, line, (x) => set(r, x, ctx, line, want));
      ctx.vars.set(r, want ?? ctx.vars.get(r) ?? ANY);
      return giveBack({ k: 'ident', name: r, line }, ctx, line);
    }
    if (!e && want?.t === 'dyn') { giveBack({ k: 'lit', raw: 'nothing', line }, { ...ctx, cl: true }, line); return undefined; }
    if (!e && want && !want.guess) err(`${ctx.inClosure ? 'this function value' : ctx.fn.name} returns ${typeName(want)}, so \`return\` needs a value after it`, line);
    if (e && !ctx.inClosure && ctx.returns) ctx.returns.push(T(e, ctx));
    if (e && ctx.seen) ctx.seen.push(T(e, ctx));
    const code = e ? (want ? typedFor(coerce(e, want, ctx, ctx.inClosure ? 'what this function value returns' : `what ${ctx.fn.name} returns`), want) : typed(X(e, ctx), T(e, ctx))) : '0';
    if (ctx.depth > 0) {
      ctx.usesExit = true;
      emit(line, `set ${ctx.rv} to ${code}`);
      emit(line, `set ${ctx.ex} to 1`);
      emit(line, 'throw ""');
    } else emit(line, `return ${code}`);
    return undefined;
  }
  const typedFor = (code, t) => (base(t).t === 'text' && !/^(?:\(?"|_fx_text\()/.test(code) ? typed(code, t) : code);

  function set(name, e, ctx, line, want = null) {
    if (e.k === 'matchx') { match(e, ctx, line, (x) => set(name, x, ctx, line, want)); return; }
    if (e.k === 'try' && !failing(e.x, ctx)) { unwrap(e, ctx, line, (code, t) => { emit(line, `set ${name} to ${typed(code, t)}`); see(ctx, name, t); }); return; }
    if (ctx.layerState?.has(name)) { emit(line, `set _st["${name}"] to ${ctx.subst.has(name) ? coerce(e, ctx.subst.get(name).type, ctx, name) : X(e, ctx)}`); return; }
    const t = want ?? T(e, ctx);
    const code = want ? coerce(e, want, ctx, name) : X(e, ctx);
    emit(line, `set ${name} to ${/^_fx_text\((?:["'(]|_fx_text\()/.test(typed(code, t)) ? code : typed(code, t)}`);
    see(ctx, name, t);
    if (ctx.tape && e.k === 'mcall' && e.recv.k === 'ident' && e.recv.name === ctx.tape && canShow(t)) emit(line, `_fx_note(${ctx.tape}, "${name}", ${showExpr(name, t, line)})`);
  }
  /** `e?` on a maybe / result value: go on with what is inside, or return the empty value */
  function unwrap(e, ctx, line, then) {
    const v = tmp('v');
    const t = base(T(e.x, ctx));
    if (t.t !== 'maybe' && t.t !== 'any') err('? needs something that can be missing or can fail', line);
    if (ctx.fn?.returns && !['maybe', 'any'].includes(base(ctx.fn.returns).t)) err(`${ctx.fn.name} returns ${typeName(ctx.fn.returns)}, so ? cannot return an empty value from it — use ?? or match`, line);
    if (ctx.top || (!ctx.fn && !ctx.inClosure)) err('? on a maybe value needs a function to return from — use ?? or match', line);
    emit(line, `set ${v} to ${X(e.x, ctx)}`);
    emit(line, `if _fx_empty(${v})`);
    const keep = ctx.fn;
    ctx.vars.set(v, ANY);
    ctx.fn = keep && { ...keep, returns: null };
    const rets = ctx.returns; ctx.returns = null;
    giveBack({ k: 'ident', name: v, line }, ctx, line);
    ctx.fn = keep; ctx.returns = rets;
    emit(line, 'end');
    then(`${v}["val"]`, t.t === 'maybe' ? t.of : ANY);
  }

  /** `wait for first`: which arm it is comes from _fx_first_of, with the value that arrived */
  function firstOf(m, ctx, line, give) {
    const place = { after: -1, else: -1, closed: -1 };
    let ms = '0';
    const kinds_ = [];
    const arms = [];
    m.subject.waits.forEach((w, i) => {
      kinds_.push(ANY);
      if (w.k in place) { place[w.k] = i; if (w.k === 'after') ms = coerce(w.ms, NUM, ctx, 'the time after `after`'); return; }
      let t = base(T(w.ch, ctx));
      const old = t.t === 'dyn' && Boolean(t.of) && w.k === 'from';
      const many = (t.t === 'list' || old) && w.k === 'from';
      if (many) t = base(t.of);
      if (t.t === 'any') { soft('cannot tell whether this is a channel — give it a type, like `channel of text`', w.line); return; }
      if (t.t !== 'channel') err(`\`from\` and \`send … to\` need a channel, but this is ${typeName(base(T(w.ch, ctx)))}`, w.line);
      if (w.k === 'from') { kinds_[i] = t.of; arms.push(`_fx_arm(${many ? 3 : 1}, ${i}, ${old ? coerce(w.ch, { t: 'list', of: t }, ctx, 'these channels') : X(w.ch, ctx)}, 0)`); return; }
      if (w.value.k === 'move' || isOnce(t.of)) err('nothing can be handed over for good here, because another arm may go first — use send(…) for that', w.line);
      arms.push(`_fx_arm(2, ${i}, ${X(w.ch, ctx)}, ${handOver(w.value, t.of, ctx, 'what send is given')})`);
    });
    const v = tmp('m');
    emit(line, `set ${v} to _fx_first_of([${arms.join(', ')}], ${ms}, ${place.after}, ${place.else}, ${place.closed})`);
    m.arms.forEach((a, i) => {
      const had = new Map(ctx.vars);
      if (i) emit(a.line, 'else');
      emit(a.line, i === m.arms.length - 1 ? 'if true' : `if ${v}[0] is ${i}`);
      const q = a.pats[0];
      if (q.k === 'bind' && ctx.cl) C.land(q.name, typed(`${v}[1]`, kinds_[i]), kinds_[i], ctx, a.line);
      else if (q.k === 'bind') { emit(a.line, `set ${q.name} to ${typed(`${v}[1]`, kinds_[i])}`); bind(ctx, q.name, kinds_[i]); }
      armBody(a, ctx, give);
      afterBlock(ctx, had);
    });
    m.arms.forEach(() => emit(line, 'end'));
  }
  function match(m, ctx, line, give) {
    if (m.subject.k === 'first') { firstOf(m, ctx, line, give); return; }
    const t = T(m.subject, ctx);
    checkCover(m.arms, t, line);
    const v = tmp('m');
    emit(line, `set ${v} to ${typed(X(m.subject, ctx), t)}`);
    ctx.vars.set(v, t);
    let opened = 0;
    let closed = false;
    m.arms.forEach((a) => {
      const had = new Map(ctx.vars);
      if (closed) err('this arm can never run — an earlier one already covers everything', a.line);
      const binds = a.pats.map((q) => patBinds(q, v, t));
      if (binds.some((b) => b.map((x) => x.name).sort().join() !== binds[0].map((x) => x.name).sort().join())) err('every side of | must name the same things', a.line);
      if (a.pats.length > 1 && binds[0].length && binds.some((b) => b.some((x) => x.code !== binds[0].find((y) => y.name === x.name).code))) err('every side of | must hold the named value in the same place', a.line);
      const c = armCtx(ctx, binds[0], v);
      let cond = a.pats.map((q) => patCond(q, v, t, ctx)).join(' or ');
      if (a.pats.some(total)) cond = '1';
      if (a.guard) cond = cond === '1' ? holds(a.guard, c) : `(${cond}) and ${holds(a.guard, c)}`;
      const always = cond === '1' && !a.guard;
      if (opened) emit(a.line, 'else');
      if (!always) { emit(a.line, `if ${cond}`); opened++; } else closed = true;
      bindAll(binds[0], ctx, a.line);
      if (always && !opened) { emit(a.line, 'if true'); opened++; }
      armBody(a, ctx, give);
      afterBlock(ctx, had);
    });
    for (let i = 0; i < opened; i++) emit(line, 'end');
  }
  const armCtx = (ctx, binds, v) => { const c = inner(ctx); for (const b of binds) { c.subst.set(b.name, { ...b, free: [v] }); } return c; };
  function armBody(a, ctx, give) {
    if (!give) { a.body.forEach((s) => S(s, ctx)); return; }
    a.body.slice(0, -1).forEach((s) => S(s, ctx));
    const last = a.body[a.body.length - 1];
    if (last?.k === 'exprStmt') give(last.expr);
    else if (last?.k === 'match') match(last, ctx, last.line, give);
    else if (last && ['return', 'fail', 'throw', 'break', 'continue'].includes(last.k)) S(last, ctx);
    else err('this arm must end with a value', a.line);
  }

  /** pull `x is Some v` out of the front of a condition: [setup, condition, names] */
  function condition(e, ctx, line) {
    let first = e;
    while (first.k === 'bin' && first.op === 'and') first = first.l;
    if (first.k !== 'ispat' || first.neg || !patBinds(first.pat, '_', T(first.x, ctx)).length) return { pre: null, code: holds(e, ctx), binds: [] };
    const v = tmp('m');
    const t = T(first.x, ctx);
    const binds = patBinds(first.pat, v, t);
    const c = armCtx(ctx, binds, v);
    ctx.vars.set(v, t);
    const swap = (x) => (x === first ? { k: 'raw', code: `(${patCond(first.pat, v, t, ctx)})` } : { ...x, l: swap(x.l) });
    return { pre: `set ${v} to ${X(first.x, ctx)}`, code: holds(swap(e), c), binds };
  }
  const bindAll = (binds, ctx, line) => { for (const b of binds) if (ctx.cl) C.land(b.name, b.code, b.type, ctx, line); else { emit(line, `set ${b.name} to ${b.code}`); bind(ctx, b.name, b.type); } };

  function ifStmt(s, ctx) {
    const c = condition(s.cond, ctx, s.line);
    if (c.pre) emit(s.line, c.pre);
    emit(s.line, `if ${c.code}`);
    const had = new Map(ctx.vars);
    bindAll(c.binds, ctx, s.line);
    s.then_.forEach((x) => S(x, ctx));
    afterBlock(ctx, had);
    if (s.else_) { emit(s.line, 'else'); s.else_.forEach((x) => S(x, ctx)); }
    emit(s.line, 'end');
  }

  // While types are only being collected (see index.mjs), what cannot be checked without
  // them is passed over: the rest may tell what they are.
  const attempt_ = (f) => { if (!opts.collect) { f(); return; } try { f(); } catch { /* without this one */ } };
  function S(s, ctx) { attempt_(() => statement(s, ctx)); }
  function statement(s, ctx) {
    ctx.line = s.line ?? ctx.line;
    const l = ctx.line;
    if (anyGaps) hintAt(s);
    if (ctx.cl && C.statement(s, ctx, l)) return;
    switch (s.k) {
      case 'raw': emit(l, s.code); return;
      case 'rebind': rebind(s.name, s.type).forEach((x) => emit(l, x)); return;
      case 'say': {
        if (s.expr.k === 'try' && !failing(s.expr.x, ctx)) { unwrap(s.expr, ctx, l, (code, t) => emit(l, `say ${sayable(code, t, l)}`)); return; }
        emit(l, `say ${sayable(X(s.expr, ctx), T(s.expr, ctx), l)}`);
        return;
      }
      case 'set': {
        const t = s.type ? resolve(s.type, ctx.tenv) : ctx.declared.get(s.name) ?? null;
        if (s.type) { ctx.declared.set(s.name, t); ctx.vars.delete(s.name); }
        if (isGap(s.expr) && !t && base(ctx.vars.get(s.name) ?? ANY).t !== 'any') s.expr.hint = ctx.vars.get(s.name);
        set(s.name, s.expr, ctx, l, t);
        if (t) ctx.vars.set(s.name, t);
        return;
      }
      case 'letelse': {
        const t = T(s.expr, ctx);
        const v = tmp('m');
        emit(l, `set ${v} to ${X(s.expr, ctx)}`);
        ctx.vars.set(v, t);
        emit(l, `if not ${patCond(s.pat, v, t, ctx)}`);
        if (!leaves([s.other])) err('the else here must leave: return, fail, throw, break or continue', l);
        S(s.other, ctx);
        emit(l, 'end');
        bindAll(patBinds(s.pat, v, t), ctx, l);
        return;
      }
      case 'setField': {
        const t = base(ctx.vars.get(s.name) ?? globals.get(s.name) ?? ANY);
        if (t.t === 'name') {
          const f = types.get(t.name).fields?.find((x) => x.name === s.field);
          if (!f) err(`${typeName(t)} has no field called ${s.field}`, l);
          emit(l, `set ${s.name}["${s.field}"] to ${coerce(s.expr, f.type, ctx, `${types.get(t.name).name}.${s.field}`)}`);
        } else {
          const now = T({ k: 'ident', name: s.name, line: l }, ctx);
          if (plain(now)) soft(`\`${s.name}\` is a ${plainName(now)}, so it has no fields to set`, l);
          emit(l, `set ${s.name}.${s.field} to ${X(s.expr, ctx)}`);
        }
        return;
      }
      case 'setIndex': {
        const n = ctx.layerState?.has(s.name) ? null : s.name;
        if (base(ctx.vars.get(s.name) ?? ANY).t === 'list') noteGiven('item', ctx, s.name, { t: 'list', of: T(s.expr, ctx) });
        if (n) emit(l, `set ${n}[${X(s.idx, ctx)}] to ${X(s.expr, ctx)}`);
        else { const v = tmp('v'); emit(l, `set ${v} to _st["${s.name}"]`); emit(l, `set ${v}[${X(s.idx, ctx)}] to ${X(s.expr, ctx)}`); }
        return;
      }
      case 'if': ifStmt(s, ctx); return;
      case 'while': {
        const c = condition(s.cond, ctx, l);
        const had = new Map(ctx.vars);
        // classic: `otherwise :: …` after the loop runs when no `yeet` left it
        const flag = s.done ? tmp('n') : null;
        if (flag) emit(l, `set ${flag} to 0`);
        ctx.loops.push(ctx.depth);
        if (c.pre) {
          emit(l, 'while true'); emit(l, c.pre); emit(l, `if not ${c.code}`); emit(l, 'break'); emit(l, 'end');
          bindAll(c.binds, ctx, l);
        } else emit(l, `while ${c.code}`);
        (ctx.left ??= []).push(flag);
        s.body.forEach((x) => S(x, ctx));
        ctx.left.pop();
        ctx.loops.pop();
        emit(l, 'end');
        afterBlock(ctx, had);
        if (flag) { emit(l, `if ${flag} is 0`); s.done.forEach((x) => S(x, ctx)); emit(l, 'end'); }
        return;
      }
      case 'foreach': {
        const it = base(T(s.iter, ctx));
        const letters = it.t === 'text'; // letter by letter
        const of = it.t === 'list' || it.t === 'channel' ? it.of : letters ? TEXT : ANY;
        const seen = s.none ? tmp('n') : null;
        if (seen) emit(l, `set ${seen} to 0`);
        if (it.t === 'channel') {
          // until the channel is closed and empty
          const c = tmp('c');
          const v = tmp('v');
          emit(l, `set ${c} to ${X(s.iter, ctx)}`);
          emit(l, 'while true');
          emit(l, `set ${v} to _fx_receive(${c}, 1)`);
          emit(l, `if ${v}["tag"] is "None"`); emit(l, 'break'); emit(l, 'end');
          emit(l, `set ${s.name} to ${typed(`${v}["val"]`, of)}`);
        } else emit(l, `for each ${s.name} in ${letters ? `split(${X(s.iter, ctx)}, "")` : X(s.iter, ctx)}`);
        if (seen) emit(l, `set ${seen} to 1`);
        if (it.t !== 'channel') rebind(s.name, of, ctx.top).forEach((x) => emit(l, x));
        const had = new Map(ctx.vars);
        bind(ctx, s.name, of);
        ctx.loops.push(ctx.depth);
        s.body.forEach((x) => S(x, ctx));
        ctx.loops.pop();
        emit(l, 'end');
        afterBlock(ctx, had);
        if (seen) { emit(l, `if ${seen} is 0`); s.none.forEach((x) => S(x, ctx)); emit(l, 'end'); }
        return;
      }
      case 'break': case 'continue': {
        if (!ctx.loops.length) err(`${s.k} outside of a loop`, l);
        if (s.k === 'break' && ctx.left?.at(-1)) emit(l, `set ${ctx.left.at(-1)} to 1`);
        if (ctx.loops[ctx.loops.length - 1] === ctx.depth) emit(l, s.k);
        else { ctx.usesExit = true; emit(l, `set ${ctx.ex} to ${s.k === 'break' ? 2 : 3}`); emit(l, 'throw ""'); }
        return;
      }
      case 'return':
        if (s.expr?.k === 'try' && !failing(s.expr.x, ctx)) { unwrap(s.expr, ctx, l, (code, t) => { const v = tmp('v'); emit(l, `set ${v} to ${typed(code, t)}`); ctx.vars.set(v, t); giveBack({ k: 'ident', name: v, line: l }, ctx, l); }); return; }
        giveBack(s.expr, ctx, l);
        return;
      case 'throw': emit(l, `throw ${X(s.expr, ctx)}`); return;
      case 'fail': {
        const e = s.expr;
        const n = e.k === 'call' || e.k === 'ident' ? e.name : null;
        if (n && !ctx.vars.has(n) && (types.get(n)?.k === 'record' || cases.has(n))) {
          raise(ctx, [n], l, true);
          const t = T(e, ctx);
          const v = tmp('v');
          emit(l, `set ${v} to ${X(e, ctx)}`);
          const msg = canShow(t) ? showExpr(v, t, l) : quote(n);
          emit(l, `_fx_fail(${v}, ${msg})`);
        } else {
          const t = T(e, ctx);
          const b = base(t);
          if (b.t !== 'name') err('fail needs a record or a case, like `fail TooBig(200)`', l);
          raise(ctx, types.get(b.name).k === 'choice' ? types.get(b.name).cases.map((c) => c.name) : [types.get(b.name).name], l, true);
          emit(l, `_fx_fail(${X(e, ctx)}, ${canShow(t) ? showExpr(X(e, ctx), t, l) : quote(typeName(b))})`);
        }
        return;
      }
      case 'assert': {
        const e = s.expr;
        const where = `line ${l}: ${s.text}`;
        if (e.k === 'bin' && ['is', 'is not', '<', '>', '<=', '>='].includes(e.op) && canShow(T(e.l, ctx)) && canShow(T(e.r, ctx))) {
          const a = tmp('a'); const b = tmp('b');
          const ta = T(e.l, ctx); const tb = T(e.r, ctx);
          emit(l, `set ${a} to ${typed(X(e.l, ctx), ta)}`); emit(l, `set ${b} to ${typed(X(e.r, ctx), tb)}`);
          ctx.vars.set(a, ta); ctx.vars.set(b, tb);
          emit(l, `if not ${binary({ ...e, l: { k: 'ident', name: a, line: l }, r: { k: 'ident', name: b, line: l } }, ctx)}`);
          const show = (v, t) => (base(t).t === 'text' ? `_fx_json_quote(${v})` : showExpr(v, t, l));
          emit(l, `throw ${quote(`${where} — got `)} + ${show(a, ta)} + " and " + ${show(b, tb)}`);
        } else { emit(l, `if not ${X(e, ctx)}`); emit(l, `throw ${quote(where)}`); }
        emit(l, 'end');
        return;
      }
      case 'exprStmt': {
        if (s.expr.k === 'try' && !failing(s.expr.x, ctx)) { unwrap(s.expr, ctx, l, () => {}); return; }
        emit(l, isGap(s.expr) ? gap(s.expr, null, ctx, true) : X(s.expr, ctx));
        return;
      }
      case 'match': match(s, ctx, l, null); return;
      case 'wait': emit(l, `_fx_wait(${numberOf(s.expr, ctx, 'the time')})`); return;
      case 'check': emit(l, `_fx_must${models.get(s.model) && mustGoOn(models.get(s.model)) ? '_on' : ''}(${exploreCall(s.model, s.limit ? numberOf(s.limit, ctx, 'the limit') : null, l)})`); return;
      case 'defer': {
        if (!ctx.defers) err('defer only works inside a function', l);
        if (ctx.loops.length) err('defer inside a loop would run only once — move the loop body into its own function', l);
        const d = { flag: tmp('d'), stmt: s.stmt, onError: s.onError, line: l };
        ctx.defers.push(d);
        emit(l, `set ${d.flag} to 1`);
        return;
      }
      case 'together': {
        const g = tmp('g');
        if (s.limit && constant(s.limit) !== undefined && constant(s.limit) < 1) err('a limit must be at least 1', l);
        emit(l, `set ${g} to _fx_group(${s.limit ? numberOf(s.limit, ctx, 'the limit') : 0})`);
        const keep = ctx.group;
        ctx.group = { v: g, guards: ctx.guard.length };
        const { failed, e } = guarded(ctx, l, () => s.body.forEach((x) => S(x, ctx)));
        ctx.group = keep;
        emit(l, `_fx_gather(${g}, ${failed} is 1 and ${ctx.ex} is 0)`);
        carryOn(ctx, failed, e);
        return;
      }
      case 'provide': provide(s, ctx, l); return;
      case 'attempt': attempt(s, ctx, l); return;
      case 'func': err('functions belong at the top level of the file', l); return;
      default: err(`${s.k} belongs at the top level of the file`, l);
    }
  }
  const sayable = (code, t, line) => (['any', 'number', 'truth', 'tome', 'fn'].includes(base(t).t) || base(t).t === 'list' && base(t).of.t === 'any' ? code : base(t).t === 'float' ? code : canShow(t) ? showExpr(code, t, line) : showExpr(code, t, line));
  function leaves(body) {
    const s = body[body.length - 1];
    if (!s) return false;
    if (['return', 'fail', 'throw', 'break', 'continue'].includes(s.k)) return true;
    return s.k === 'if' && s.else_ ? leaves(s.then_) && leaves(s.else_) : false;
  }

  /**
   * Where `body` can come to its end without `return`, `fail` or `throw`: after the line
   * `line`, or after the `end` of the block that starts there. Null when it never does.
   * `loop.left` tells that a `break` leaves the loop around it, `loop.again` that a
   * `continue` starts it again.
   */
  function reachesEnd(body, line, loop = {}) {
    let past = { line };
    for (const s of body) {
      past = goesOn(s, s.line ?? line, loop);
      if (!past) return null;
    }
    return past;
  }
  /** the same for one statement: null when nothing after it can run */
  function goesOn(s, l, loop) {
    /** the first way through any of these blocks: [body, its line] */
    const oneOf = (blocks) => blocks.map(([b, at]) => reachesEnd(b, at, loop)).find(Boolean) ?? null;
    const here = { line: l };
    const block = { line: l, block: true };
    switch (s.k) {
      case 'return':
        // an arm of `return match …` can leave the loop instead
        if (s.expr?.k === 'matchx') oneOf(s.expr.arms.map((a) => [a.body, a.line]));
        return null;
      case 'set': return s.expr.k !== 'matchx' ? here : oneOf(s.expr.arms.map((a) => [a.body, a.line])) && block;
      case 'fail': case 'throw': return null;
      case 'break': loop.left = true; return null;
      case 'continue': loop.again = true; return null;
      case 'assert': return constant(s.expr) === 0 ? null : here;
      case 'letelse': goesOn(s.other, l, loop); return here;
      case 'if': {
        const past = oneOf([[s.then_, l], [s.else_ ?? [], l]]);
        return s.else_ ? past : block;
      }
      case 'match': return oneOf(s.arms.map((a) => [a.body, a.line])); // every value has an arm: checkCover
      case 'exprStmt': return isGap(s.expr) ? null : here; // a gap stops the program
      case 'while': {
        const own = {};
        reachesEnd(s.body, l, own);
        return constant(s.cond) && !own.left ? null : block;
      }
      case 'foreach': {
        // with an `else`, either the body runs or that does
        const own = {};
        const past = reachesEnd(s.body, l, own);
        const none = s.none ? reachesEnd(s.none, l, loop) : block;
        return past || own.left || own.again ? block : none;
      }
      // without `rescue`, whatever goes wrong inside is passed over
      case 'attempt': { const past = oneOf([[s.body, l], ...s.arms.map((a) => [a.body, a.line])]); return s.arms.length ? past : block; }
      case 'together': case 'provide': return reachesEnd(s.body, l, loop);
      default: return here;
    }
  }
  /** a function that says what it returns must not end without a value */
  function mustReturn(who, t, body, line) {
    const past = reachesEnd(body, line);
    if (!past) return;
    if (past.block) err(`${who} returns ${typeName(t)}, but it can get past this block and end without a value — add a \`return\` after the \`end\` of the block, or \`throw\` when there is no answer`, past.line);
    err(`${who} returns ${typeName(t)}, but it can get past this line and end without a value — add a \`return\` after it, or \`throw\` when there is no answer`, past.line);
  }

  function attempt(s, ctx, l) {
    const names = new Set();
    let all = !s.arms.length;
    for (const a of s.arms) {
      // classic: `rescue TooBig ::` is one of the program's failures, or a named error
      if (a.types && a.types.every((n) => cases.has(n) || types.has(n)) && !a.name) { a.pats = a.types.map((n) => ({ k: 'case', name: n, args: [], line: a.line })); a.types = null; }
      if (a.types && !a.types.some((n) => ['Error', 'Exception', 'BaseException'].includes(n))) { for (const n of a.types) if (!essences.has(n) && !/(?:Error|Interrupt|Iteration|Exit)$/.test(n)) err(`there is no failure called ${n}`, a.line); a.kinds = a.types; }
      if (a.kinds) continue;
      if (!a.pats) all = true;
      else for (const q of a.pats) if (q.k === 'case') {
        if (!cases.has(q.name) && types.get(q.name)?.k !== 'record' && types.get(q.name)?.k !== 'choice') err(`there is no failure called ${q.name}`, a.line);
        if (q.args.every(total)) names.add(q.name);
      }
    }
    const g = { all, names };
    const { failed, e } = guarded(ctx, l, () => { ctx.guard.push(g); [...s.body, ...(s.well ?? [])].forEach((x) => S(x, ctx)); ctx.guard.pop(); });
    ctx.vars.set(e, TEXT);
    emit(l, `if ${failed} is 1`);
    emit(l, `if ${ctx.ex} is 0`);
    if (usesTasks) emit(l, `_fx_pass_cancel(${e})`);
    let opened = 0;
    let caughtAll = !s.arms.length;
    for (const a of s.arms) {
      const had = new Map(ctx.vars);
      if (caughtAll) err('this rescue can never run — an earlier one already catches everything', a.line);
      if (opened) emit(a.line, 'else');
      if (a.pats) {
        const v = tmp('m');
        const q0 = a.pats[0];
        const t = ANY;
        const one = types.get(q0.name)?.k === 'choice' ? types.get(q0.name) : null;
        emit(a.line, `set ${v} to _fx_failure(${e})`);
        ctx.vars.set(v, t);
        const test = (q) => (types.get(q.name)?.k === 'choice' ? `(${types.get(q.name).cases.map((c) => `${v}["tag"] is "${c.name}"`).join(' or ')})` : patCond(q, v, t, ctx));
        emit(a.line, `if ${a.pats.map(test).join(' or ')}`);
        opened++;
        const binds = one ? (q0.args[0]?.k === 'bind' ? [{ name: q0.args[0].name, code: v, type: { t: 'name', name: one.name } }] : []) : patBinds(q0, v, t);
        bindAll(binds, ctx, a.line);
      } else if (ctx.cl) {
        const v = tmp('v');
        emit(a.line, `set ${v} to _fx_dy_caught(${e})`);
        if (a.kinds) { emit(a.line, `if ${a.kinds.map((n) => `_fx_dy_named(${v}, "${n}")`).join(' or ')}`); opened++; } else caughtAll = true;
        if (a.name) C.land(a.name, v, DYN, ctx, a.line);
      } else {
        caughtAll = true;
        if (a.name) { emit(a.line, `set ${a.name} to ${e}`); bind(ctx, a.name, TEXT); }
        else if (!a.body.length && !opened) emit(a.line, `set ${e} to ""`);
      }
      a.body.forEach((x) => S(x, ctx));
      afterBlock(ctx, had);
    }
    if (!caughtAll) { emit(l, 'else'); emit(l, `throw ${e}`); }
    for (let i = 0; i < opened; i++) emit(l, 'end');
    emit(l, 'else');
    emit(l, `set ${failed} to 2`);
    emit(l, 'end');
    emit(l, 'end');
    emit(l, `if ${failed} is 2`);
    exits(ctx, l);
    emit(l, `set ${failed} to 0`);
    emit(l, 'end');
  }

  function provide(s, ctx, l) {
    const flat = flatLayers(s.layers).map((i) => { const y = layers.get(i.name); if (!y) err(`there is no layer called ${i.name}`, i.line); return { ...i, layer: y }; });
    const order = [...flat.filter((i) => !i.layer.wraps), ...flat.filter((i) => i.layer.wraps)];
    const bases = new Set();
    for (const i of order) {
      const { layer } = i;
      if (!layer.wraps && bases.has(layer.service)) err(`${layer.service} is provided twice here`, i.line);
      bases.add(layer.service);
      if (i.args.length !== layer.params.length) err(`${i.name}: expected ${layer.params.length} args, got ${i.args.length}`, i.line);
      for (const n of layer.needs) if (n !== layer.service && !flat.some((o) => o.layer.service === n)) use(ctx, n, i.line);
      if (layer.wraps && !flat.some((o) => o.layer.service === layer.service && !o.layer.wraps)) use(ctx, layer.service, i.line);
    }
    const saved = order.map((i) => ({ service: i.layer.service, v: tmp('p') }));
    if (usesTasks) emit(l, `set _sb to _fx_layers(${services.size})`);
    order.forEach((i, k) => {
      emit(l, `set ${saved[k].v} to ${slot(i.layer.service)}`);
      emit(l, `set ${slot(i.layer.service)} to _ly_${i.name.replace(/\./g, '_')}(${[saved[k].v, ...i.args.map((a, n) => coerce(a.e, i.layer.params[n].type, ctx, i.name))].join(', ')})`);
    });
    ctx.provided.push(new Set(order.map((i) => i.layer.service)));
    const { failed, e } = guarded(ctx, l, () => s.body.forEach((x) => S(x, ctx)));
    ctx.provided.pop();
    for (const x of [...saved].reverse()) emit(l, `set ${slot(x.service)} to ${x.v}`);
    carryOn(ctx, failed, e);
  }

  /** a whole function body, with its defers and early exits */
  function functionBody(body, ctx, line) {
    ctx.defers = ctx.inClosure ? null : [];
    const out = captureOut(() => {
      const hasDefer = !ctx.inClosure && containsDefer(body);
      if (!hasDefer) { body.forEach((s) => S(s, ctx)); return; }
      const { failed, e } = guarded(ctx, line, () => body.forEach((s) => S(s, ctx)));
      const list = [...ctx.defers].reverse();
      ctx.defers = null;
      for (const d of list) {
        emit(d.line, `if ${d.flag} is 1`);
        if (d.onError) { emit(d.line, `if ${failed} is 1`); emit(d.line, `if ${ctx.ex} is 0`); }
        S(d.stmt, ctx);
        if (d.onError) { emit(d.line, 'end'); emit(d.line, 'end'); }
        emit(d.line, 'end');
      }
      ctx.flags = list.map((d) => d.flag);
      carryOn(ctx, failed, e);
    });
    if (ctx.usesExit) { emit(line, `set ${ctx.ex} to 0`); if (!ctx.top) emit(line, `set ${ctx.rv} to 0`); }
    for (const f of ctx.flags ?? []) emit(line, `set ${f} to 0`);
    for (const [l, t] of out) emit(l, t);
  }
  const containsDefer = (x) => {
    if (!x || typeof x !== 'object') return false;
    if (Array.isArray(x)) return x.some(containsDefer);
    if (x.k === 'defer') return true;
    if (x.k === 'lambda' || x.k === 'start') return false;
    return Object.values(x).some((v) => v && typeof v === 'object' && containsDefer(v));
  };

  function func(f, name, over = {}) {
    const ctx = freshCtx({ fn: f, returns: [], tenv: f.tenv ?? NOTHING, cl: Boolean(f.cl), essence: f.essence, ...over });
    for (const q of f.params) { bind(ctx, q.name, q.type); if (f.cl && q.type.t !== 'dyn') ctx.declared.set(q.name, q.type); }
    const { requires = [], ensures = [] } = f;
    const ps = [...(over.layerState ? ['_st'] : []), ...f.params.map((q) => q.name)];
    const head = (n) => { emit(f.line, `to ${n}${ps.length ? ' with ' + ps.join(' ') : ''}`); for (const q of f.params) rebind(q.name, q.type).forEach((x) => emit(f.line, x)); };
    const inner_ = ensures.length ? `_in_${name}` : name;
    if (f.cl) for (const q of f.params) if (q.def && base(q.type).t === 'dyn') f = { ...f, body: [{ k: 'clgiven', name: q.name, def: q.def, line: f.line }, ...f.body] };
    if (ensures.length) {
      head(name);
      contracts(requires, ctx, f, 'requires');
      emit(f.line, `set result to ${typed(`${inner_}(${ps.join(', ')})`, f.returns ?? ANY)}`);
      const c = inner(ctx);
      c.vars.set('result', f.returns ?? ANY);
      contracts(ensures, c, f, 'ensures');
      emit(f.line, 'return result');
      emit(f.line, 'end');
    }
    head(inner_);
    if (!ensures.length) contracts(requires, ctx, f, 'requires');
    functionBody(f.body, ctx, f.line);
    // Never reached (mustReturn sees to that), but the compilers would take running
    // off the end for handing back a number, and carry a kind next to every result.
    if (base(f.returns ?? ANY).t === 'text' && (containsDefer(f.body) || !closed(f.body))) emit(f.line, 'return ""');
    if (f.returns?.t === 'dyn' && (containsDefer(f.body) || !closed(f.body))) emit(f.line, 'return 0');
    emit(f.line, 'end');
    if (f.returns && f.returns.t !== 'dyn') mustReturn(f.name, f.returns, f.body, f.line);
    checkOwnership(f, { once, funcs, calls, err });
    if (over.record !== false && !f.returns && ctx.returns.length && !leaky(f.body)) {
      const t = ctx.returns.reduce((a, b) => (sameType(base(a), base(b)) && a.t !== 'any' && b.t !== 'any' ? either(a, b) : ANY));
      inferred.set(f.id ?? f.name, t);
    }
    const needs = expandNeeds(f.needs);
    for (const [s, line] of ctx.uses) if (!needs.has(s)) err(`${name.startsWith('_ly_') ? over.label : f.name} uses ${s} but does not say so — add \`needs ${s}\` to it`, line);
  }
  /** every way through the body ends in a `return` that is written out */
  const closed = (body) => {
    const s = body[body.length - 1];
    return s?.k === 'return' || (s?.k === 'if' && !!s.else_ && closed(s.then_) && closed(s.else_));
  };
  /** a body that can fall off its end returns nothing, so its type is not certain */
  const leaky = (body) => {
    const s = body[body.length - 1];
    if (s?.k === 'together') return leaky(s.body);
    return !s || !(s.k === 'return' || s.k === 'fail' || s.k === 'throw' || (s.k === 'exprStmt' && isGap(s.expr)) || (s.k === 'match') || (s.k === 'if' && s.else_ && !leaky(s.then_) && !leaky(s.else_)));
  };
  function contracts(list, ctx, f, what) {
    for (const c of list) {
      emit(c.line, `if not ${holds(c.expr, ctx)}`);
      emit(c.line, `throw ${quote(`${f.name} ${what} ${c.text}`)}`);
      emit(c.line, 'end');
    }
  }

  // ── models ───────────────────────────────────────────────────────────
  const usedModels = new Set();
  function exploreCall(n, limit, line) {
    const m = models.get(n);
    if (!m) err(`there is no model called ${n}`, line);
    usedModels.add(n);
    const id = `_md_${n}`;
    if (mustGoOn(m)) return `_fx_explore_on(${id}_start(), ref ${id}_step, ref ${id}_broken, ref ${id}_key, [${m.actions.map((a) => `"${a.name}"`).join(', ')}], [${m.actions.map((a) => (a.maybe ? 1 : 0)).join(', ')}], ${limit ?? 10000}, "${n}", ref ${id}_wish, [${[m.ends ? '"ends"' : '""', ...m.wishes.map((w) => quote(w.title))].join(', ')}])`;
    return `_fx_explore(${id}_start(), ref ${id}_step, ref ${id}_broken, ref ${id}_key, [${m.actions.map((a) => `"${a.name}"`).join(', ')}], ${limit ?? 10000}, "${n}")`;
  }
  /** does it say something about going on, not only about each single state? */
  const mustGoOn = (m) => Boolean(m.ends || m.wishes.length);
  function model(m) {
    const id = `_md_${m.name}`;
    const start = freshCtx({ cl: Boolean(m.cl) });
    const st = T(m.start, start);
    const b = base(st);
    if (b.t !== 'name' || types.get(b.name).k !== 'record') err(`model ${m.name} must start with a record`, m.line);
    const d = types.get(b.name);
    if (!can(b, 'show')) err(`${d.name} cannot be used this way until it derives show — add \`deriving show\` to ${d.name}`, m.line);
    emit(m.line, `to ${id}_start`); emit(m.line, `return ${X(m.start, start)}`); emit(m.line, 'end');
    emit(m.line, `to ${id}_key with v`); emit(m.line, `return ${showExpr('v', b, m.line)}`); emit(m.line, 'end');
    // each action works on its own copy of the state, and gives 0 when it cannot run
    emit(m.line, `to ${id}_step with _s _i`);
    emit(m.line, `set ${m.state} to _fx_value({ "tag": "${d.name}"${d.fields.map((f) => `, "${f.name}": ${copyExpr(`_s["${f.name}"]`, f.type)}`).join('')} })`);
    m.actions.forEach((a, i) => {
      const ctx = freshCtx({ free: true, cl: Boolean(m.cl), unit: `${id} ${i}` });
      ctx.vars.set(m.state, st);
      emit(a.line, `if _i is ${i}`);
      if (a.guard) { emit(a.line, `if not ${holds(a.guard, ctx)}`); emit(a.line, 'return 0'); emit(a.line, 'end'); }
      a.body.forEach((s) => { if (containsKind(s, 'return')) err('an action changes the state — it cannot return', s.line); S(s, ctx); });
      for (const [s, line] of ctx.uses) err(`action ${a.name} uses ${s} — a model must not touch the outside world`, line);
      emit(a.line, `return ${m.state}`); emit(a.line, 'end');
    });
    emit(m.line, 'return 0'); emit(m.line, 'end');
    emit(m.line, `to ${id}_broken with ${m.state}`);
    const ctx = freshCtx({ cl: Boolean(m.cl) });
    ctx.vars.set(m.state, st);
    for (const r of m.rules) { emit(r.line, `if ${r.never ? holds(r.expr, ctx) : `not ${holds(r.expr, ctx)}`}`); emit(r.line, `return ${quote(r.title)}`); emit(r.line, 'end'); }
    emit(m.line, 'return ""'); emit(m.line, 'end');
    if (!mustGoOn(m)) return;
    // 0 may it end here; then for each `eventually` whether it happened, and whether it has to
    // happen from here on (2: only from the start)
    emit(m.line, `to ${id}_wish with ${m.state} _i`);
    const say = (i, line, e) => { emit(line, `if _i is ${i}`); emit(line, `if ${holds(e, ctx)}`); emit(line, 'return 1'); emit(line, 'end'); emit(line, 'return 0'); emit(line, 'end'); };
    if (m.ends) say(0, m.ends.line, m.ends.expr);
    m.wishes.forEach((w, i) => {
      say(i * 2 + 1, w.line, w.expr);
      if (w.whenever) say(i * 2 + 2, w.line, w.whenever);
    });
    emit(m.line, 'return 2'); emit(m.line, 'end');
  }
  const containsKind = (x, k) => !!x && typeof x === 'object' && (Array.isArray(x) ? x.some((y) => containsKind(y, k)) : x.k === k || Object.values(x).some((v) => v && typeof v === 'object' && containsKind(v, k)));
  /** has a method call that runs right away, not only when a function in it is called */
  const actsNow = (x) => !!x && typeof x === 'object' && x.k !== 'lambda' && (x.k === 'mcall' || Object.values(x).some(actsNow));
  const copyExpr = (code, t) => {
    const b = base(t);
    if (b.t === 'dyn') return `_fx_dy_copy(${code})`;
    if (b.t === 'list') { if (base(b.of).t === 'name' || base(b.of).t === 'list') err('a model state can hold lists of plain values only'); return `_fx_copy_list(${code})`; }
    return code;
  };

  // ── services ─────────────────────────────────────────────────────────
  function service(s) {
    for (const o of s.ops) {
      const ps = o.params.map((q) => q.name);
      const id = `_sv_${s.name}`;
      const l = o.line;
      emit(l, `to ${id}_${o.name}${ps.length ? ' with ' + ps.join(' ') : ''}`);
      const at = slot(s.name);
      if (usesTasks) emit(l, `set _sb to _fx_layers(${services.size})`);
      emit(l, `set _st to _fx_layer(${at}, "${o.name}", "${s.name}")`);
      emit(l, `set _fn to _st["${o.name}"]`);
      emit(l, `if _st["_wraps"] is 1${usesTasks ? ' or _st["_own"] is 1' : ''}`);
      emit(l, `set _keep to ${at}`);
      if (usesTasks) emit(l, 'if _st["_wraps"] is 1');
      emit(l, `set ${at} to _st["_outer"]`);
      if (usesTasks) {
        // a layer that remembers something lets one task in at a time
        emit(l, 'end'); emit(l, 'if _st["_own"] is 1'); emit(l, '_fx_enter(_st)');
        for (const q of o.params) if (changeable(q.type) && base(q.type).t !== 'dynref') emit(l, `set ${q.name} to ${copyCode(q.name, q.type, l)}`);
        emit(l, 'end');
      }
      emit(l, 'set _bad to 0'); emit(l, 'set _why to ""'); emit(l, 'set _r to 0');
      emit(l, 'attempt'); emit(l, `set _r to call _fn(${['_st', ...ps].join(', ')})`);
      if (usesTasks && o.returns && changeable(o.returns) && base(o.returns).t !== 'dynref') { emit(l, 'if _st["_own"] is 1'); emit(l, `set _r to ${copyCode('_r', o.returns, l)}`); emit(l, 'end'); }
      emit(l, 'rescue _why'); emit(l, 'set _bad to 1'); emit(l, 'end');
      if (usesTasks) { emit(l, 'if _st["_own"] is 1'); emit(l, '_fx_leave(_st)'); emit(l, 'end'); }
      emit(l, `set ${at} to _keep`);
      emit(l, 'if _bad is 1'); emit(l, 'throw _why'); emit(l, 'end'); emit(l, 'return _r'); emit(l, 'end');
      emit(l, `return call _fn(${['_st', ...ps].join(', ')})`);
      emit(l, 'end');
    }
  }
  function layer(y) {
    const id = `_ly_${y.name.replace(/\./g, '_')}`;
    const state = new Map(y.params.map((q) => [q.name, q.type]));
    const ctx = freshCtx({ fn: { name: y.name, fails: [], needs: y.needs, returns: null }, cl: Boolean(y.cl) });
    for (const q of y.params) ctx.vars.set(q.name, q.type);
    emit(y.line, `to ${id} with ${['_outer', ...y.params.map((q) => q.name)].join(' ')}`);
    for (const q of y.params) rebind(q.name, q.type).forEach((x) => emit(y.line, x));
    for (const s of y.state) { S(s, ctx); state.set(s.name, ctx.declared.has(s.name) || y.cl ? ctx.vars.get(s.name) : unsure(ctx.vars.get(s.name))); }
    const cells = [`"_outer": _outer`, `"_wraps": ${y.wraps ? 1 : 0}`, ...(usesTasks ? [`"_own": ${state.size ? 1 : 0}`, '"_turn": [0, 0]'] : []), `"_name": "${y.name}"`, ...[...state.keys()].map((n) => `"${n}": ${n}`), ...y.ops.map((o) => `"${o.name}": ref ${id}_${o.name}`)];
    for (const n of state.keys()) if (y.ops.some((o) => o.name === n)) err(`layer ${y.name} uses ${n} both as state and as an operation`, y.line);
    emit(y.line, `return { ${cells.join(', ')} }`); emit(y.line, 'end');
    for (const o of y.ops) {
      const subst = new Map([...state].filter(([n]) => !o.params.some((q) => q.name === n)).map(([n, t]) => [n, { code: typed(`_st["${n}"]`, t), type: t, free: ['_st'] }]));
      func({ ...o, name: o.name, needs: [...y.needs, ...o.needs], fails: services.get(y.service).ops.find((x) => x.name === o.name).fails }, `${id}_${o.name}`, { subst, layerState: new Set(subst.keys()), record: false, label: `${y.name}.${o.name}` });
    }
  }

  // ── the whole program ────────────────────────────────────────────────
  const callsTo = (x, n) => !!x && typeof x === 'object' && (Array.isArray(x) ? x.some((y) => callsTo(y, n)) : (x.k === 'call' && x.name === n) || Object.values(x).some((v) => v && typeof v === 'object' && callsTo(v, n)));
  const usesTasks = ['race', 'all', 'within', 'start'].some((k) => containsKind(ast, k)) || (callsTo(ast, 'map_together') && !funcs.has('map_together'));
  const serviceAt = new Map([...services.keys()].map((n, i) => [n, i]));
  /** where the layer in use for a service is kept: for the whole program, or per task (after `set _sb …`) */
  const slot = (n) => (usesTasks ? `_sb[${serviceAt.get(n)}]` : `_sv_${n}[0]`);
  const everything = () => {
    const topNames = new Set();
    collectNames(main, topNames);
    // Top-level names and their types come first: functions may read them.
    for (const n of topNames) if (!globals.has(n)) globals.set(n, ANY);
    if (usesTasks && services.size) emit(1, `set _sb to _fx_layers(${services.size})`);
    if (!usesTasks) for (const s of services.values()) emit(s.line, `set _sv_${s.name} to [0]`);
    if (services.size && !testMode) for (const s of services.values()) if (s.def) {
      if (!layers.has(s.def)) err(`there is no layer called ${s.def}`, s.line);
      if (layers.get(s.def).params.length) err(`${s.def} takes values, so it cannot be the default layer`, s.line);
      emit(s.line, `set ${slot(s.name)} to _ly_${s.def.replace(/\./g, '_')}(0)`);
    }
    for (const s of services.values()) attempt_(() => service(s));
    for (const y of layers.values()) attempt_(() => layer(y));
    for (const k of kinds) {
      emit(k.line, `kind ${k.name}${k.parent ? ` extends ${k.parent}` : ''}`);
      for (const m of k.methods) attempt_(() => func(m, m.name, { record: false, free: true }));
      emit(k.line, 'end');
    }
    if (templates.size || impls.length || traits.size > BY_HAND.size || [...funcs.values()].some((f) => f.tparams)) attempt_(checkGenerics);
    for (const f of [...funcs.values()]) if (!f.tparams && !f.tenv) attempt_(() => func(f, f.id ?? f.name));
    for (const m of models.values()) attempt_(() => model(m));
    if (!testMode) {
      const ctx = freshCtx({ top: true, ex: '_gex', rv: '_grv' });
      const out = captureOut(() => main.forEach((s) => { ctx.cl = Boolean(s.cl); S(s, ctx); for (const [n, t] of ctx.vars) globals.set(n, t); }));
      attempt_(() => checkOwnership({ name: 'the program', params: [], body: main, line: 1 }, { once, funcs, calls, err }));
      if (!opts.collect) for (const [s, line] of ctx.uses) if (!services.get(s).def) err(`nothing provides ${s} here — wrap this in \`provide <layer>\`, or give the service a default layer`, line);
      if (ctx.usesExit) emit(1, 'set _gex to 0');
      for (const [l, t] of out) emit(l, t);
    } else {
      // Tests see top-level values (constants, tables), not top-level actions.
      const ctx = freshCtx({ top: true, ex: '_gex', rv: '_grv' });
      // The value of one that calls something is not worked out, but its type is known.
      main.filter((s) => ['set', 'celldef', 'cellset', 'essence'].includes(s.k)).forEach((s) => {
        ctx.cl = Boolean(s.cl);
        if (actsNow(s.expr)) captureOut(() => S(s, ctx)); else S(s, ctx);
        for (const [n, t] of ctx.vars) globals.set(n, t);
      });
      tests.forEach((t, i) => {
        const c = freshCtx({ free: true, tape: t.tape, isTest: true, orders: t.orders, cl: Boolean(t.cl), unit: `_test_${i}` });
        emit(t.line, `to _test_${i}${t.tape ? ` with ${t.tape}` : ''}`);
        attempt_(() => functionBody(t.body, c, t.line));
        if (!opts.collect) checkOwnership({ ...t, name: `test "${t.title}"`, params: [] }, { once, funcs, calls, err });
        emit(t.line, 'return 0'); emit(t.line, 'end');
        if (!opts.collect) for (const [s, line] of c.uses) err(`nothing provides ${s} in this test — wrap it in \`provide <layer>\``, line);
      });
    }
    // printing one copy can ask for more of them
    for (const [id, f] of wanted) attempt_(() => func(f, id));
    attempt_(checkTasks);
  };

  // Return types feed each other, so run until they settle, then print once.
  const C = classicLowering({
    DYN, NUM, FLOAT, TEXT, TRUTH, ANY, HANDLES, BUILTIN_TYPES, err, soft, base, typed, emit, tmp, X, T, plainT, coerce, closure, typeName, typeId, typeKey, types, cases, funcs, traits, services, globals, essences, derived, extra, quote, main,
    canShow, showExpr, eqExpr, cmpExpr, writeExpr, can, copyCode, copier, copyable: changeable, changeable, wrapRefined, refined, isParam, offers, hasSelf, findImpl, filled, traitEnv, dispatcher, resolve, meet, inner, freshCtx, gap, failing, makes, mapTogether, literalOf, staysAsMade,
    freeNames, collectedNames, guarded, carryOn, S, match, unwrap, afterBlock, caseOf, patCond, patBinds, callValue, use, expandNeeds, plainCall: call,
    missing: () => missing.size > 0, isTemplate: (n) => templates.has(n), hasOwnMethods: (t) => Boolean(refined(t)) && impls.some((i) => typeId(i.target) === typeId(t) && !traits.get(i.trait)?.builtin), noteNamed: (name, args) => namedFns.push({ name, args }), noteHeld: (x) => heldLists.push(x), isV1: (n) => Boolean(opts.isV1?.(n)),
  });
  ready = true;
  anyGaps = containsKind(ast, 'hole');
  later.forEach((f) => attempt_(f));
  attempt_(checkNames);
  for (let round = 0; round < (classic ? 30 : 8); round++) {
    const before = JSON.stringify([[...inferred], [...globals], [...given].map(([k, v]) => [k, ...v]), C.state()]);
    C.fresh();
    givenBefore = given;
    given = new Map();
    for (const m of missing.values()) { m.given = []; m.used = []; }
    lines.length = 0; map.length = 0; extra.length = 0; derived.clear(); refinedFns.clear(); readOnly.clear(); tasks.length = 0; handedFns.length = 0; namedFns.length = 0; heldLists.length = 0; uid = 0; wanted.clear(); pending = null;
    everything();
    if (JSON.stringify([[...inferred], [...globals], [...given].map(([k, v]) => [k, ...v]), C.state()]) === before) break;
  }
  if (pending && !opts.collect) err(pending.msg, pending.line);
  for (const out of extra) for (const l of out) for (const x of l.split('\n')) { lines.push(x); map.push(0); }
  return { code: lines, map, gaps: [...gaps.values()], typeGaps: typesMissing(), tests: tests.map((t, i) => ({ index: i, title: t.title, line: t.line, tags: t.tags, skip: t.skip, property: Boolean(t.tape), orders: Boolean(t.orders), trials: t.trials, seed: t.seed })) };
}
