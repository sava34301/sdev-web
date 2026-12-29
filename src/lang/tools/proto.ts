// Makes sdev code from protobuf's .proto files, for `sdev proto greeter.proto`.
//
// Every message becomes a record, every enum and oneof a choice, and every service a
// client and a record of the functions a server needs. The code is ordinary extended
// v2 on top of lang/stdlib/v2/protobuf.sdev and grpc.sdev.

import { KEYWORDS } from '@/lang-bridge/v2-lexer.mjs';

export class ProtoError extends Error {}

interface Token { value: string; kind: 'word' | 'number' | 'text' | 'sign' | 'end'; line: number; doc: string[] }
interface Option { name: string; value: string }
interface Field {
  name: string; number: number; type: string; label: 'plain' | 'maybe' | 'needed' | 'many';
  map: { key: string; value: string } | null; packed: boolean; oneof: string | null; doc: string[]; line: number;
}
interface Message { kind: 'message'; full: string; file: string; fields: Field[]; oneofs: { name: string; doc: string[] }[]; doc: string[]; line: number; entry?: boolean }
interface Enum { kind: 'enum'; full: string; file: string; values: { name: string; number: number; doc: string[] }[]; doc: string[]; line: number }
interface Method { name: string; from: string; to: string; many: boolean; back: boolean; doc: string[]; line: number }
interface Service { full: string; file: string; methods: Method[]; doc: string[] }
interface ProtoFile { messages: Message[]; enums: Enum[]; services: Service[]; imports: { path: string; line: number }[] }

// ── the files everybody may import ──────────────────────────────────────
const wrapper = (name: string, type: string) => `message ${name}Value { ${type} value = 1; }\n`;
const KNOWN: Record<string, string> = {
  any: 'message Any { string type_url = 1; bytes value = 2; }',
  duration: 'message Duration { int64 seconds = 1; int32 nanos = 2; }',
  empty: 'message Empty {}',
  field_mask: 'message FieldMask { repeated string paths = 1; }',
  source_context: 'message SourceContext { string file_name = 1; }',
  struct: `enum NullValue { NULL_VALUE = 0; }
    message ListValue { repeated Value values = 1; }
    message Struct { map<string, Value> fields = 1; }
    message Value { oneof kind { NullValue null_value = 1; double number_value = 2; string string_value = 3; bool bool_value = 4; Struct struct_value = 5; ListValue list_value = 6; } }`,
  timestamp: 'message Timestamp { int64 seconds = 1; int32 nanos = 2; }',
  wrappers: [['Double', 'double'], ['Float', 'float'], ['Int64', 'int64'], ['UInt64', 'uint64'], ['Int32', 'int32'], ['UInt32', 'uint32'], ['Bool', 'bool'], ['String', 'string'], ['Bytes', 'bytes']]
    .map(([n, t]) => wrapper(n, t)).join(''),
};
function knownFile(path: string): string | null {
  const own = /^google\/protobuf\/(\w+)\.proto$/.exec(path)?.[1];
  if (own && own in KNOWN) return `syntax = "proto3"; package google.protobuf;\n${KNOWN[own]}`;
  // these only describe options, which mean nothing to sdev
  if (path === 'google/protobuf/descriptor.proto' || path === 'google/api/annotations.proto' || path === 'google/api/http.proto') return 'syntax = "proto3";';
  return null;
}

// ── reading ─────────────────────────────────────────────────────────────
function tokenize(source: string, file: string): Token[] {
  const out: Token[] = [];
  const src = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let i = 0;
  let line = 1;
  let doc: string[] = [];
  let docEnd = 0;
  const stop = (why: string): never => { throw new ProtoError(`${file}:${line}: ${why}`); };
  const push = (value: string, kind: Token['kind']) => { out.push({ value, kind, line, doc: docEnd >= line - 1 ? doc : [] }); doc = []; };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith('//', i)) {
      const end = src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i);
      // a comment behind something belongs to that, not to what follows
      if (out[out.length - 1]?.line !== line) {
        if (docEnd !== line - 1) doc = [];
        doc.push(src.slice(i + 2, end).trim());
        docEnd = line;
      }
      i = end;
      continue;
    }
    if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) stop('a comment that begins with /* never ends');
      const words = src.slice(i + 2, end).split('\n');
      line += words.length - 1;
      doc = words.map((l) => l.trim().replace(/^\*+\s?/, '')).filter(Boolean);
      docEnd = line;
      i = end + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      if (src[j] !== c) stop('a text never ends');
      push(src.slice(i + 1, j), 'text');
      i = j + 1;
      continue;
    }
    const word = /^[A-Za-z_]\w*/.exec(src.slice(i, i + 300))?.[0];
    if (word) { push(word, 'word'); i += word.length; continue; }
    const number = /^\.?\d[\w.]*(?:(?<=[eE])[+-]\d+)?/.exec(src.slice(i, i + 100))?.[0];
    if (number) { push(number, 'number'); i += number.length; continue; }
    if (!'{}[]()<>;=,.-+:/'.includes(c)) stop(`"${c}" does not belong here`);
    push(c, 'sign');
    i++;
  }
  push('', 'end');
  return out;
}

const SCALARS = new Set(['double', 'float', 'int32', 'int64', 'uint32', 'uint64', 'sint32', 'sint64', 'fixed32', 'fixed64', 'sfixed32', 'sfixed64', 'bool', 'string', 'bytes']);
const KEYS = new Set([...SCALARS].filter((t) => t !== 'double' && t !== 'float' && t !== 'bytes'));

export function parseProto(source: string, file: string): ProtoFile {
  const toks = tokenize(source, file);
  const out: ProtoFile = { messages: [], enums: [], services: [], imports: [] };
  let p = 0;
  let version: 'proto2' | 'proto3' | 'edition' = 'proto2';
  let presence = 'EXPLICIT';
  let packing = 'PACKED';
  let pack = '';
  const peek = () => toks[p];
  const at = (v: string) => peek().value === v && peek().kind !== 'text';
  const fail = (why: string, line = peek().line): never => { throw new ProtoError(`${file}:${line}: ${why}`); };
  const shown = () => (peek().kind === 'end' ? 'the end of the file' : `"${peek().value}"`);
  const eat = (v: string) => { if (!at(v)) fail(`expected "${v}", got ${shown()}`); return toks[p++]; };
  const take = (v: string) => (at(v) ? Boolean(toks[p++]) : false);
  const word = (what: string) => { if (peek().kind !== 'word') fail(`expected ${what}, got ${shown()}`); return toks[p++].value; };
  const text = () => { if (peek().kind !== 'text') fail(`expected a text in quotes, got ${shown()}`); let s = ''; while (peek().kind === 'text') s += toks[p++].value; return s; };
  const dotted = (what: string) => { let s = take('.') ? '.' : ''; s += word(what); while (take('.')) s += `.${word(what)}`; return s; };
  const whole = (what: string) => {
    const minus = take('-');
    const t = peek();
    const n = t.kind === 'number' && /^(?:0[xX][\da-fA-F]+|\d+)$/.test(t.value) ? (/^0[0-7]+$/.test(t.value) ? parseInt(t.value, 8) : Number(t.value)) : NaN;
    if (!Number.isSafeInteger(n)) fail(`expected ${what}, got ${shown()}`);
    p++;
    return minus ? -n : n;
  };
  /** goes past `{ … }`, whatever is inside */
  const past = () => {
    eat('{');
    for (let deep = 1; deep > 0; p++) {
      if (peek().kind === 'end') fail('a { is never closed');
      if (at('{')) deep++;
      if (at('}')) deep--;
    }
  };
  const pastLine = () => { while (!at(';')) { if (peek().kind === 'end') fail('expected ";"'); p++; } p++; };
  /** `name = value`, the part of an option after the word */
  const option = (): Option => {
    let name = '';
    while (!at('=')) {
      if (peek().kind === 'end' || at(';')) fail(`expected "=", got ${shown()}`);
      name += toks[p++].value;
    }
    eat('=');
    if (at('{')) { past(); return { name, value: '' }; }
    if (peek().kind === 'text') return { name, value: text() };
    let value = take('-') ? '-' : '';
    take('+');
    value += toks[p++].value;
    return { name, value };
  };
  const optionLine = () => { eat('option'); const o = option(); eat(';'); return o; };
  const optionList = () => {
    const list: Option[] = [];
    if (!take('[')) return list;
    do list.push(option()); while (take(','));
    eat(']');
    return list;
  };

  const field = (m: Message, scope: string, oneof: string | null) => {
    const { doc, line } = peek();
    let label = '';
    if (at('optional') || at('required') || at('repeated')) {
      if (oneof) fail(`a field of a oneof cannot be ${peek().value}`);
      label = toks[p++].value;
    }
    if (at('group')) fail('groups are an old way to put a message inside another — write a message and a field of it');
    let map: Field['map'] = null;
    let type = '';
    if (at('map') && toks[p + 1].value === '<') {
      p += 2;
      const key = word('the type of the keys');
      if (!KEYS.has(key)) fail(`the keys of a map cannot be ${key}`);
      eat(',');
      map = { key, value: dotted('the type of the values') };
      eat('>');
      if (label || oneof) fail(`a map cannot be ${label || 'part of a oneof'}`, line);
    } else type = dotted('a type');
    const name = word('the name of the field');
    eat('=');
    const number = whole('the number of the field');
    const options = optionList();
    eat(';');
    if (number < 1 || number > 536870911 || (number >= 19000 && number <= 19999)) fail(`${name} has the number ${number}, but it must be from 1 to 536870911 and not from 19000 to 19999`, line);
    for (const f of m.fields) {
      if (f.number === number) fail(`${name} and ${f.name} have the same number ${number}`, line);
      if (f.name === name) fail(`there are two fields called ${name}`, line);
    }
    const opt = (n: string) => options.find((o) => o.name === n)?.value;
    if ((opt('features.message_encoding') ?? '') === 'DELIMITED') fail('messages written as groups (DELIMITED) are not supported', line);
    const kind = opt('features.field_presence') ?? presence;
    let how: Field['label'] = 'plain';
    if (label === 'repeated' || map) how = 'many';
    else if (label === 'required') { if (version !== 'proto2') fail(`required does not exist in ${version}`, line); how = 'needed'; }
    else if (label === 'optional' || oneof || version === 'proto2') how = 'maybe';
    else if (version === 'edition') how = kind === 'IMPLICIT' ? 'plain' : kind === 'LEGACY_REQUIRED' ? 'needed' : 'maybe';
    const packed = opt('packed') !== undefined ? opt('packed') === 'true' : (opt('features.repeated_field_encoding') ?? packing) === 'PACKED' && version !== 'proto2';
    if (map) {
      // a map is a list of messages with a key and a value
      const entry = `${name.replace(/(?:^|_)([a-zA-Z0-9])/g, (_, c: string) => c.toUpperCase())}Entry`;
      const plain = (n: string, nr: number, t: string): Field => ({ name: n, number: nr, type: t, label: 'plain', map: null, packed: false, oneof: null, doc: [], line });
      out.messages.push({ kind: 'message', full: `${scope}.${entry}`, file, fields: [plain('key', 1, map.key), plain('value', 2, map.value)], oneofs: [], doc: [], line, entry: true });
      type = `.${scope}.${entry}`;
    }
    m.fields.push({ name, number, type, label: how, map, packed, oneof, doc, line });
  };

  const message = (scope: string) => {
    const { doc, line } = eat('message');
    const name = word('the name of the message');
    const full = scope ? `${scope}.${name}` : name;
    const m: Message = { kind: 'message', full, file, fields: [], oneofs: [], doc, line };
    out.messages.push(m);
    eat('{');
    while (!take('}')) {
      if (peek().kind === 'end') fail(`the message ${name} is never closed`);
      if (take(';')) continue;
      // these words always begin what they say, so no type can be called like them
      if (at('message')) message(full);
      else if (at('enum')) enumeration(full);
      else if (at('extend')) { p++; dotted('a message'); past(); }
      else if (at('option')) optionLine();
      else if (at('reserved') || at('extensions')) pastLine();
      else if (at('oneof')) {
        const words = eat('oneof').doc;
        const one = word('the name of the oneof');
        m.oneofs.push({ name: one, doc: words });
        eat('{');
        while (!take('}')) {
          if (peek().kind === 'end') fail(`the oneof ${one} is never closed`);
          if (take(';')) continue;
          if (at('option')) optionLine();
          else field(m, full, one);
        }
        if (!m.fields.some((f) => f.oneof === one)) fail(`the oneof ${one} has no fields`);
      } else field(m, full, null);
    }
  };
  const enumeration = (scope: string) => {
    const { doc, line } = eat('enum');
    const name = word('the name of the enum');
    const e: Enum = { kind: 'enum', full: scope ? `${scope}.${name}` : name, file, values: [], doc, line };
    out.enums.push(e);
    let alias = false;
    eat('{');
    while (!take('}')) {
      if (peek().kind === 'end') fail(`the enum ${name} is never closed`);
      if (take(';')) continue;
      if (at('option') && toks[p + 1].value !== '=') { const o = optionLine(); if (o.name === 'allow_alias') alias = o.value === 'true'; continue; }
      if (at('reserved') && toks[p + 1].value !== '=') { pastLine(); continue; }
      const { doc: words, line: at_ } = peek();
      const v = word('the name of a value');
      eat('=');
      const number = whole('the number of the value');
      if (number < -2147483648 || number > 2147483647) fail(`${v} has a number that is too large`, at_);
      optionList();
      eat(';');
      if (e.values.some((x) => x.name === v)) fail(`there are two values called ${v}`, at_);
      if (!alias && e.values.some((x) => x.number === number)) fail(`two values of ${name} have the number ${number}`, at_);
      e.values.push({ name: v, number, doc: words });
    }
    if (!e.values.length) fail(`the enum ${name} has no values`, line);
    if (version === 'proto3' && e.values[0].number !== 0) fail(`the first value of ${name} must be 0`, line);
  };
  const service = () => {
    const { doc } = eat('service');
    const name = word('the name of the service');
    const s: Service = { full: pack ? `${pack}.${name}` : name, file, methods: [], doc };
    out.services.push(s);
    eat('{');
    while (!take('}')) {
      if (peek().kind === 'end') fail(`the service ${name} is never closed`);
      if (take(';')) continue;
      if (at('option')) { optionLine(); continue; }
      const { doc: words, line } = eat('rpc');
      const m = word('the name of the call');
      const side = (): [string, boolean] => {
        eat('(');
        const goes = at('stream') && toks[p + 1].value !== ')' ? take('stream') : false;
        const type = dotted('a message');
        eat(')');
        return [type, goes];
      };
      const [from, many] = side();
      eat('returns');
      const [to, back] = side();
      if (at('{')) past(); else eat(';');
      if (s.methods.some((x) => x.name === m)) fail(`there are two calls named ${m}`, line);
      s.methods.push({ name: m, from, to, many, back, doc: words, line });
    }
  };

  while (peek().kind !== 'end') {
    if (take(';')) continue;
    if (at('syntax')) {
      p++; eat('=');
      const v = text();
      if (v !== 'proto2' && v !== 'proto3') fail(`the syntax "${v}" is not known — it is "proto2" or "proto3"`);
      version = v as 'proto2' | 'proto3';
      eat(';');
    } else if (at('edition')) { p++; eat('='); text(); eat(';'); version = 'edition'; }
    else if (at('package')) { p++; pack = dotted('a name'); eat(';'); }
    else if (at('import')) {
      const { line } = eat('import');
      if (at('public') || at('weak') || at('option')) p++;
      out.imports.push({ path: text(), line });
      eat(';');
    } else if (at('option')) {
      const o = optionLine();
      if (o.name === 'features.field_presence') presence = o.value;
      if (o.name === 'features.repeated_field_encoding') packing = o.value;
      if (o.name === 'features.message_encoding' && o.value === 'DELIMITED') fail('messages written as groups (DELIMITED) are not supported');
    } else if (at('message')) message(pack);
    else if (at('enum')) enumeration(pack);
    else if (at('service')) service();
    else if (at('extend')) { p++; dotted('a message'); past(); }
    else fail(`expected message, enum or service, got ${shown()}`);
  }
  return out;
}

// ── writing ─────────────────────────────────────────────────────────────
// kind → its type in sdev, what it is when nothing was said, its way on the wire
const KINDS: Record<string, { type: string; none: string; way: number; name: string }> = {
  double: { type: 'decimal', none: '0.0', way: 1, name: 'double' }, float: { type: 'decimal', none: '0.0', way: 5, name: 'float' },
  int32: { type: 'number', none: '0', way: 0, name: 'int32' }, uint32: { type: 'number', none: '0', way: 0, name: 'uint32' }, sint32: { type: 'number', none: '0', way: 0, name: 'sint32' },
  int64: { type: 'text', none: '"0"', way: 0, name: 'int64' }, uint64: { type: 'text', none: '"0"', way: 0, name: 'uint64' }, sint64: { type: 'text', none: '"0"', way: 0, name: 'sint64' },
  fixed32: { type: 'number', none: '0', way: 5, name: 'fixed32' }, sfixed32: { type: 'number', none: '0', way: 5, name: 'sfixed32' },
  fixed64: { type: 'text', none: '"0"', way: 1, name: 'fixed64' }, sfixed64: { type: 'text', none: '"0"', way: 1, name: 'sfixed64' },
  bool: { type: 'truth', none: 'false', way: 0, name: 'truth' }, string: { type: 'text', none: '""', way: 2, name: 'text' }, bytes: { type: 'text', none: '""', way: 2, name: 'bytes' },
};

/** What the libraries call their own things: a message called Request gets another name. */
export const TAKEN = new Set(['Some', 'None', 'Ok', 'Err', 'Self', 'HttpError', 'Header', 'Request', 'Stream', 'Response', 'Route', 'WebMessage', 'WebRequest', 'WebStream', 'WebAddress', 'Http',
  'BadProto', 'BadJson', 'Timeout', 'ProtoReader', 'ProtoList', 'GrpcStatus', 'GrpcError', 'GrpcLink', 'GrpcCall', 'GrpcTalk', 'GrpcAnswering', 'GrpcTalking', 'Socket', 'WebSocket']);
const SELF = new Set(['tag', 'self', ...KEYWORDS]);

const camel = (s: string) => s.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => (/[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase())).join('').replace(/^(?=\d)/, 'N');
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').toLowerCase();

/**
 * The sdev code for these .proto files and all they import. `read` gives a file by the
 * path an `import` names, or null.
 */
export function protoToSdev(paths: string[], read: (path: string, from: string | null) => string | null): string {
  const files = new Map<string, ProtoFile>();
  const load = (path: string, from: string | null, line = 0) => {
    if (files.has(path)) return;
    const source = read(path, from) ?? knownFile(path);
    if (source === null) throw new ProtoError(`${from ? `${from}:${line}: ` : ''}${path} cannot be found${from ? ' — say where to look with -I <folder>' : ''}`);
    const f = parseProto(source, path);
    files.set(path, f);
    for (const i of f.imports) load(i.path, path, i.line);
  };
  paths.forEach((f) => load(f, null));

  const types = new Map<string, Message | Enum>();
  for (const f of files.values()) for (const t of [...f.messages, ...f.enums]) {
    const old = types.get(t.full);
    if (old) throw new ProtoError(`${t.file}:${t.line}: ${t.full} is already declared in ${old.file}:${old.line}`);
    types.set(t.full, t);
  }
  const find = (name: string, scope: string, where: string): Message | Enum => {
    if (name.startsWith('.')) { const t = types.get(name.slice(1)); if (t) return t; } else {
      for (let s = scope; ; s = s.includes('.') ? s.slice(0, s.lastIndexOf('.')) : '') {
        const t = types.get(s ? `${s}.${name}` : name);
        if (t) return t;
        if (!s) break;
      }
    }
    throw new ProtoError(`${where}: there is no type called ${name.replace(/^\./, '')}`);
  };

  // what is needed: everything in the files asked for, and what that leads to
  const used = new Set<Message | Enum>();
  const need = (t: Message | Enum) => {
    if (used.has(t)) return;
    used.add(t);
    if (t.kind === 'message') for (const f of t.fields) if (!SCALARS.has(f.type)) need(find(f.type, t.full, `${t.file}:${f.line}`));
  };
  const services: Service[] = [];
  for (const [path, f] of files) {
    if (!paths.includes(path)) continue;
    [...f.messages, ...f.enums].forEach(need);
    services.push(...f.services);
  }
  const ends = new Map<Method, [Message, Message]>();
  for (const s of services) for (const m of s.methods) {
    const both = [m.from, m.to].map((n) => {
      const t = find(n, s.full, `${s.file}:${m.line}`);
      if (t.kind !== 'message') throw new ProtoError(`${s.file}:${m.line}: ${n} is an enum, and only messages can be sent`);
      need(t);
      return t;
    }) as [Message, Message];
    ends.set(m, both);
  }

  // names: `Outer.Inner` is OuterInner, a package is left out
  const big = new Set(TAKEN);
  const small = new Set<string>();
  const free = (want: string, taken: Set<string>, other: string) => { let n = want; if (taken.has(n)) n = `${want}${other}`; while (taken.has(n)) n += '_'; taken.add(n); return n; };
  const names = new Map<Message | Enum, { type: string; fn: string }>();
  const packageOf = (t: Message | Enum) => {
    let s = t.full;
    while (s.includes('.')) { const up = s.slice(0, s.lastIndexOf('.')); if (!types.has(up)) return up; s = up; }
    return '';
  };
  const order = [...types.values()].filter((t) => used.has(t));
  for (const t of order) {
    const pack = packageOf(t);
    const type = free(camel((pack ? t.full.slice(pack.length + 1) : t.full).replace(/\./g, '_')), big, t.kind === 'message' ? 'Message' : 'Enum');
    names.set(t, { type, fn: free(snake(type), small, '_') });
  }
  const cases = new Map<Enum, string[]>();
  const other = new Map<Enum, string>();
  for (const e of order) if (e.kind === 'enum') {
    const { type } = names.get(e)!;
    cases.set(e, e.values.map((v) => { const c = camel(v.name); return free(c.startsWith(type) && c !== type ? c : type + c, big, 'Value'); }));
    other.set(e, free(`${type}Unlisted`, big, 'Value'));
  }

  const out: string[] = [];
  const w = (s = '') => out.push(s);
  const words = (doc: string[], pad: string) => doc.forEach((l) => w(`${pad}#${l ? ` ${l}` : ''}`));
  const keyOf = (n: number, way: number) => { const k = (n * 8 + way) | 0; return k >= 0 ? String(k) : k === -2147483648 ? '0 - 2147483647 - 1' : `0 - ${-k}`; };
  const fieldNames = (m: Message) => {
    const taken = new Set<string>(SELF);
    const of = new Map<string, string>();
    const name = (n: string) => free(/^[A-Z]/.test(n) ? n[0].toLowerCase() + n.slice(1) : n, taken, '_');
    m.fields.filter((f) => !f.oneof).forEach((f) => of.set(f.name, name(f.name)));
    m.oneofs.forEach((o) => of.set(`oneof ${o.name}`, name(o.name)));
    return of;
  };
  /** what a field holds: its type, the usual value, how it is written and read */
  const kindOf = (f: Field, m: Message) => {
    const s = KINDS[f.type];
    if (s) return { ...s, message: false, write: `pb_${s.name}`, read: `pb_read_${s.name}` };
    const t = find(f.type, m.full, `${m.file}:${f.line}`);
    const { type, fn } = names.get(t)!;
    if (t.kind === 'enum') return { type, none: cases.get(t)![0], way: 0, name: fn, message: false, write: `pack_${fn}`, read: `unpack_${fn}` };
    return { type, none: `${type}()`, way: 2, name: fn, message: true, write: `pack_${fn}`, read: `fill_${fn}` };
  };

  w('#!sdev v2');
  w(`# Made by \`sdev proto\` from ${paths.join(', ')}. Change that and run it again.`);
  w(`use "lang/stdlib/v2/${services.length ? 'grpc' : 'protobuf'}.sdev"`);

  for (const e of order) if (e.kind === 'enum') {
    const { type, fn } = names.get(e)!;
    const cs = cases.get(e)!;
    w();
    words(e.doc, '');
    w(`choice ${type} deriving show, eq`);
    e.values.forEach((v, i) => { words(v.doc, '  '); w(`  ${cs[i]}`); });
    w('  # a number that was not in the .proto file');
    w(`  ${other.get(e)} with number: number`);
    w('end');
    w(`to ${fn}_number with v: ${type} returns number`);
    w('  return match v');
    e.values.forEach((v, i) => w(`    ${cs[i]} -> ${v.number === -2147483648 ? '0 - 2147483647 - 1' : v.number < 0 ? `0 - ${-v.number}` : v.number}`));
    w(`    ${other.get(e)} n -> n`);
    w('  end');
    w('end');
    w(`to ${fn}_from with n: number returns ${type}`);
    const seen = new Set<number>();
    e.values.forEach((v, i) => {
      if (seen.has(v.number)) return;
      seen.add(v.number);
      w(`  if n is ${v.number === -2147483648 ? '0 - 2147483647 - 1' : v.number < 0 ? `0 - ${-v.number}` : v.number}`);
      w(`    return ${cs[i]}`);
      w('  end');
    });
    w(`  return ${other.get(e)}(n)`);
    w('end');
    w(`to pack_${fn} with v: ${type} returns text fails BadProto`);
    w(`  return pb_int32(${fn}_number(v))?`);
    w('end');
    w(`to unpack_${fn} with r: ProtoReader returns ${type} fails BadProto`);
    w('  set n to pb_read_int32(r)?');
    w(`  return ${fn}_from(n)`);
    w('end');
  }

  for (const m of order) if (m.kind === 'message') {
    const { type, fn } = names.get(m)!;
    const called = fieldNames(m);
    const ones = m.oneofs.map((o) => {
      const choice = free(type + camel(o.name), big, 'Choice');
      return { ...o, choice, field: called.get(`oneof ${o.name}`)!, fields: m.fields.filter((f) => f.oneof === o.name).map((f) => ({ f, case: free(choice + camel(f.name), big, 'Case') })) };
    });
    for (const o of ones) {
      w();
      words(o.doc, '');
      w(`choice ${o.choice} deriving show, eq`);
      for (const c of o.fields) { words(c.f.doc, '  '); w(`  ${c.case} with value: ${kindOf(c.f, m).type}`); }
      w('end');
    }
    w();
    words(m.doc, '');
    w(`record ${type} deriving show, eq`);
    const doneOnes = new Set<string>();
    for (const f of m.fields) {
      if (f.oneof) {
        if (doneOnes.has(f.oneof)) continue;
        doneOnes.add(f.oneof);
        const o = ones.find((x) => x.name === f.oneof)!;
        w(`  ${o.field} is maybe ${o.choice} or None`);
        continue;
      }
      const k = kindOf(f, m);
      words(f.doc, '  ');
      const n = called.get(f.name)!;
      if (f.label === 'many') w(`  ${n} is list of ${k.type} or []`);
      else if (f.label === 'maybe' || k.message) w(`  ${n} is maybe ${k.type} or None`);
      else w(`  ${n} is ${k.type} or ${k.none}`);
    }
    w('end');

    // writing
    const parts = m.fields.filter((f) => !f.oneof).length + ones.length;
    w(`to pack_${fn} with m: ${type} returns text fails BadProto`);
    if (!parts) w('  return ""');
    else {
      w(`  set out: list of text to [${Array(parts).fill('""').join(', ')}]`);
      let i = 0;
      const sorted = [...m.fields].sort((a, b) => a.number - b.number);
      const written = new Set<string>();
      for (const f of sorted) {
        if (f.oneof) {
          if (written.has(f.oneof)) continue;
          written.add(f.oneof);
          const o = ones.find((x) => x.name === f.oneof)!;
          w(`  if m.${o.field} is Some one`);
          o.fields.forEach((c, j) => {
            const k = kindOf(c.f, m);
            w(`    ${j ? 'else if' : 'if'} one is ${c.case} v`);
            w(k.message ? `      set out[${i}] to pb_inner(${keyOf(c.f.number, 2)}, Some(v), ${k.write})?` : `      set out[${i}] to pb_always(${keyOf(c.f.number, k.way)}, v, ${k.write})?`);
          });
          w('    end');
          w('  end');
          i++;
          continue;
        }
        const k = kindOf(f, m);
        const v = `m.${called.get(f.name)}`;
        const key = keyOf(f.number, k.way);
        let made: string;
        if (f.label === 'many') made = k.message ? `pb_inners(${key}, ${v}, ${k.write})` : f.packed && k.way !== 2 ? `pb_packed(${keyOf(f.number, 2)}, ${v}, ${k.write})` : `pb_many(${key}, ${v}, ${k.write})`;
        // Google's own code writes both halves of a map's entry, whatever they are
        else if (m.entry && f.name === 'value' && k.message) made = `pb_inner(${key}, Some(${v} ?? ${k.type}()), ${k.write})`;
        else if (k.message) {
          if (f.label === 'needed') { w(`  set need_${f.number} to pb_needed(${v}, "${m.full}.${f.name}")?`); made = `pb_inner(${key}, Some(need_${f.number}), ${k.write})`; } else made = `pb_inner(${key}, ${v}, ${k.write})`;
        }
        else if (f.label === 'maybe') made = `pb_maybe(${key}, ${v}, ${k.write})`;
        else if (f.label === 'needed' || m.entry) made = `pb_always(${key}, ${v}, ${k.write})`;
        else if (k.type === 'decimal') made = `pb_plain_decimal(${key}, ${v}, ${k.write})`;
        else made = `pb_plain(${key}, ${v}, ${k.none}, ${k.write})`;
        w(`  set out[${i++}] to ${made}${made.startsWith('pb_plain_decimal') ? '' : '?'}`);
      }
      w('  return join(out, "")');
    }
    w('end');

    // reading
    w(`to unpack_${fn} with data: text returns ${type} fails BadProto`);
    w(`  set m to ${type}()`);
    w(`  fill_${fn}(m, pb_reader(data))?`);
    w('  return m');
    w('end');
    w('# Puts what was read into `m`; a message may come in several parts.');
    w(`to fill_${fn} with m: ${type}, r: ProtoReader returns truth fails BadProto`);
    const many = m.fields.filter((f) => f.label === 'many');
    const needed = m.fields.filter((f) => f.label === 'needed');
    for (const f of many) w(`  set list_${f.number} to pb_list(m.${called.get(f.name)})`);
    for (const f of needed) w(`  set there_${f.number} to false`);
    w('  while pb_next(r)?');
    let first = true;
    const when = (key: string) => { w(`    ${first ? 'if' : 'else if'} r.key is ${key}`); first = false; };
    for (const f of m.fields) {
      const k = kindOf(f, m);
      const v = `m.${called.get(f.name)}`;
      const x = `v_${f.number}`;
      when(keyOf(f.number, k.way));
      if (f.oneof) {
        const o = ones.find((x) => x.name === f.oneof)!;
        const c = o.fields.find((x) => x.f === f)!;
        if (k.message) {
          w(`      set ${x} to ${k.type}()`);
          w(`      if m.${o.field} is Some one`); w(`        if one is ${c.case} old`); w(`          set ${x} to old`); w('        end'); w('      end');
          w('      set inside to pb_inside(r)?');
          w(`      ${k.read}(${x}, inside)?`);
          w(`      set m.${o.field} to Some(${c.case}(${x}))`);
        } else { w(`      set ${x} to ${k.read}(r)?`); w(`      set m.${o.field} to Some(${c.case}(${x}))`); }
      } else if (k.message) {
        w(f.label === 'many' ? `      set ${x} to ${k.type}()` : `      set ${x} to ${v} ?? ${k.type}()`);
        w('      set inside to pb_inside(r)?');
        w(`      ${k.read}(${x}, inside)?`);
        w(f.label === 'many' ? `      pb_push(list_${f.number}, ${x})` : `      set ${v} to Some(${x})`);
        if (f.label === 'needed') w(`      set there_${f.number} to true`);
      } else if (f.label === 'many') {
        w(`      set ${x} to ${k.read}(r)?`);
        w(`      pb_push(list_${f.number}, ${x})`);
        if (k.way !== 2) {
          when(keyOf(f.number, 2));
          w(`      pb_unpack(r, list_${f.number}, ${k.read})?`);
        }
      } else if (f.label === 'maybe') { w(`      set ${x} to ${k.read}(r)?`); w(`      set ${v} to Some(${x})`); }
      else { w(`      set ${v} to ${k.read}(r)?`); if (f.label === 'needed') w(`      set there_${f.number} to true`); }
    }
    if (first) w('    pb_skip(r)?');
    else { w('    else'); w('      pb_skip(r)?'); w('    end'); }
    w('  end');
    for (const f of many) w(`  set m.${called.get(f.name)} to ${f.map ? `pb_latest(pb_items(list_${f.number}), e => ${KINDS[f.map.key].type === 'text' ? 'e.key' : 'str(e.key)'})` : `pb_items(list_${f.number})`}`);
    for (const f of needed) { w(`  if not there_${f.number}`); w(`    fail BadProto("${m.full}.${f.name} is missing")`); w('  end'); }
    w('  return true');
    w('end');
  }

  for (const s of services) {
    const name = free(camel(s.full.slice(s.full.lastIndexOf('.') + 1)), big, 'Service');
    const client = free(`${name}Client`, big, '_');
    const calls = free(`${name}Calls`, big, '_');
    const server = free(`${name}Server`, big, '_');
    const fn = free(snake(name), small, '_');
    const taken = new Set<string>([...SELF, 'link']);
    const ms = s.methods.map((m) => {
      const [q, a] = ends.get(m)!.map((t) => names.get(t)!);
      return { ...m, call: free(snake(m.name), taken, '_'), q, a, path: `/${s.full}/${m.name}` };
    });
    if (!ms.length) continue;
    w();
    w(`# The service ${s.full}: a client is ${client}(grpc("http://…")).`);
    words(s.doc, '');
    w(`record ${client}`);
    w('  link is GrpcLink');
    w('end');
    w(`trait ${calls}`);
    for (const m of ms) {
      words(m.doc, '  ');
      w(`  to ${m.call} with self${m.many ? '' : `, message: ${m.q.type}`} returns ${m.many || m.back ? `GrpcTalk of ${m.a.type} and ${m.q.type}` : m.a.type} fails GrpcError`);
    }
    w('end');
    w(`implement ${calls} for ${client}`);
    for (const m of ms) {
      w(`  to ${m.call} with self${m.many ? '' : ', message'}`);
      const ways = `pack_${m.q.fn}, unpack_${m.a.fn}`;
      w(m.many ? `    return grpc_talk(self.link, "${m.path}", ${ways})?` : `    return ${m.back ? 'grpc_ask_many' : 'grpc_ask'}(self.link, "${m.path}", message, ${ways})?`);
      w('  end');
    }
    w('end');
    w(`# What a server does: serve(50051, ${fn}_routes(${server}(…))).`);
    w(`record ${server}`);
    for (const m of ms) {
      const talk = `GrpcTalk of ${m.q.type} and ${m.a.type}`;
      w(`  ${m.call} is function from ${m.many ? `(${talk})` : `${m.q.type} and ${m.back ? `(${talk})` : 'GrpcCall'}`}${m.back ? '' : ` to ${m.a.type}`}`);
    }
    w('end');
    w(`to ${fn}_routes with s: ${server} returns list of Route`);
    w('  return [');
    ms.forEach((m, i) => w(`    grpc_${m.many ? 'many' : 'one'}_to_${m.back ? 'many' : 'one'}("${m.path}", unpack_${m.q.fn}, pack_${m.a.fn}, s.${m.call})${i < ms.length - 1 ? ',' : ''}`));
    w('  ]');
    w('end');
  }
  return `${out.join('\n')}\n`;
}
