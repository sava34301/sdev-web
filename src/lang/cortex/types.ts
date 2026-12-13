// Semantic types for sdev Cortex (cortex-spec.md §6).

export type Ty =
  | { k: 'int' }
  | { k: 'num' }
  | { k: 'bool' }
  | { k: 'text' }
  | { k: 'none' }
  | { k: 'json' }
  | { k: 'never' }
  /** Error recovery: compatible with everything, never reported twice. */
  | { k: 'unknown' }
  | { k: 'list'; el: Ty }
  | { k: 'map'; el: Ty }
  | { k: 'result'; ok: Ty }
  | { k: 'opt'; inner: Ty }
  | { k: 'record'; name?: string; fields: Map<string, Ty> }
  | { k: 'enum'; name: string; cases: string[] }
  | { k: 'fn'; params: Ty[]; ret: Ty; effects: Effect[] };

export interface Effect {
  /** io, fs.read, fs.write, net, model, random, clock, human */
  kind: string;
  /** Folder (fs.*), host (net), route name (model). */
  arg?: string;
  /** Used with a path or URL only known at run time. */
  dynamic?: boolean;
}

export const INT: Ty = { k: 'int' };
export const NUM: Ty = { k: 'num' };
export const BOOL: Ty = { k: 'bool' };
export const TEXT: Ty = { k: 'text' };
export const NONE: Ty = { k: 'none' };
export const NEVER: Ty = { k: 'never' };
export const UNKNOWN: Ty = { k: 'unknown' };

export const ERROR_TY: Ty = {
  k: 'record',
  name: 'Error',
  fields: new Map<string, Ty>([['code', TEXT], ['message', TEXT]]),
};

export const list = (el: Ty): Ty => ({ k: 'list', el });
export const result = (ok: Ty): Ty => ({ k: 'result', ok });

export function isNumeric(t: Ty): boolean {
  return t.k === 'int' || t.k === 'num';
}

export function isScalar(t: Ty): boolean {
  return t.k === 'int' || t.k === 'num' || t.k === 'bool' || t.k === 'text' || t.k === 'enum';
}

export function show(t: Ty): string {
  switch (t.k) {
    case 'list': return `list[${show(t.el)}]`;
    case 'map': return `map[${show(t.el)}]`;
    case 'result': return `Result[${show(t.ok)}]`;
    case 'opt': return `${show(t.inner)}?`;
    case 'record':
      if (t.name) return t.name;
      return `{ ${[...t.fields].map(([n, f]) => `${n}: ${show(f)}`).join(', ')} }`;
    case 'enum': return t.name;
    case 'fn': {
      const eff = t.effects.length ? ` effects [${t.effects.map(showEffect).join(', ')}]` : '';
      return `fn(${t.params.map(show).join(', ')}) -> ${show(t.ret)}${eff}`;
    }
    case 'unknown': return '?';
    default: return t.k;
  }
}

/** Structural equality; `unknown` matches anything. */
export function same(a: Ty, b: Ty): boolean {
  if (a.k === 'unknown' || b.k === 'unknown') return true;
  if (a.k !== b.k) return false;
  switch (a.k) {
    case 'list':
    case 'map':
      return same(a.el, (b as typeof a).el);
    case 'result':
      return same(a.ok, (b as typeof a).ok);
    case 'opt':
      return same(a.inner, (b as typeof a).inner);
    case 'enum':
      return a.name === (b as typeof a).name;
    case 'record': {
      const r = b as typeof a;
      if (a.name && r.name) return a.name === r.name;
      if (a.fields.size !== r.fields.size) return false;
      for (const [n, f] of a.fields) {
        const g = r.fields.get(n);
        if (!g || !same(f, g)) return false;
      }
      return true;
    }
    case 'fn': {
      const f = b as typeof a;
      // Function values carry their effects: an effectful function never fits a pure slot.
      const ea = a.effects.map(showEffect).sort().join(',');
      const eb = f.effects.map(showEffect).sort().join(',');
      return ea === eb && a.params.length === f.params.length && a.params.every((p, i) => same(p, f.params[i])) && same(a.ret, f.ret);
    }
    default:
      return true;
  }
}

/** Can a value of type `from` be used where `to` is expected? */
export function assignable(from: Ty, to: Ty): boolean {
  if (from.k === 'unknown' || to.k === 'unknown' || from.k === 'never') return true;
  if (from.k === 'int' && to.k === 'num') return true;
  if (to.k === 'opt') {
    if (from.k === 'none') return true;
    if (from.k === 'opt') return same(from.inner, to.inner);
    return assignable(from, to.inner);
  }
  if (from.k === 'record' && to.k === 'record') {
    if (from.name && to.name) return from.name === to.name;
    // Structural: an anonymous record fits a named one with the same fields.
    if (from.fields.size !== to.fields.size) return false;
    for (const [n, f] of to.fields) {
      const g = from.fields.get(n);
      if (!g || !assignable(g, f)) return false;
    }
    return true;
  }
  return same(from, to);
}

export function hasUnknown(t: Ty): boolean {
  switch (t.k) {
    case 'unknown': return true;
    case 'list': case 'map': return hasUnknown(t.el);
    case 'result': return hasUnknown(t.ok);
    case 'opt': return hasUnknown(t.inner);
    default: return false;
  }
}

// ── effects ──────────────────────────────────────────────────────────────

export const EFFECT_KINDS = ['io', 'fs.read', 'fs.write', 'net', 'model', 'random', 'clock', 'human', 'proc'];

export function showEffect(e: Effect): string {
  if (e.kind === 'fs.read' || e.kind === 'fs.write') return `${e.kind}(${JSON.stringify(e.arg ?? '.')})`;
  if (e.kind === 'net') return e.arg ? `net(${JSON.stringify(e.arg)})` : 'net';
  if (e.kind === 'model') return `model(${e.arg})`;
  return e.kind;
}

export function within(path: string, dir: string): boolean {
  if (dir === '*') return true;
  if (path === '*') return false;
  return dir === '.' || path === dir || path.startsWith(dir + '/');
}

/** Does the declared effect `d` allow the used effect `u`? (§11) */
export function covers(d: Effect, u: Effect): boolean {
  switch (u.kind) {
    case 'fs.read':
      if (d.kind !== 'fs.read' && d.kind !== 'fs.write') return false;
      return u.dynamic || within(u.arg ?? '.', d.arg ?? '.');
    case 'fs.write':
      if (d.kind !== 'fs.write') return false;
      return u.dynamic || within(u.arg ?? '.', d.arg ?? '.');
    case 'net':
      if (d.kind !== 'net') return false;
      return !d.arg || u.dynamic || d.arg === u.arg;
    case 'model':
      return d.kind === 'model' && d.arg === u.arg;
    default:
      return d.kind === u.kind;
  }
}

/** Normalize a project-relative folder or path; null when it escapes. */
export function normalizePath(p: string): string | null {
  if (p === '*') return '*'; // any path: for tools such as the self-hosted compiler
  let s = p.replace(/\\/g, '/');
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s)) return null;
  while (s.startsWith('./')) s = s.slice(2);
  s = s.replace(/\/+$/, '');
  if (s === '') s = '.';
  if (s.split('/').some((seg) => seg === '..')) return null;
  return s;
}

export function hostOf(url: string): string | null {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(url);
  return m ? m[1].toLowerCase() : null;
}
