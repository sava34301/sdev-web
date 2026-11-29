/**
 * Extensions — deterministic compiler additions, custom operators, and helpers.
 *
 * An extension extends the sdev compiler without AI or compiler forks:
 *   - `function`:  callable sdev helper compiled in the prelude ahead of user code.
 *   - `operator`:  infix (`a <sym> b`) or prefix (`<sym> a`) operator with
 *                  precedence 1–9, target handler or inline rewrite template, and
 *                  optional helper body.
 *   - `construct` (`syntax`): deterministic statement/block macro rule that
 *                  rewrites custom syntax straight into canonical sdev v2.
 *
 * Enabled extensions are cached locally so they work offline across the Web IDE,
 * CLI, and desktop editor, and feed directly into the untouched sdev toolchain.
 */
import { supabase } from '@/integrations/supabase/client';

export type ExtensionKind = 'function' | 'operator' | 'syntax' | 'construct';
export type NormalizedExtensionKind = 'function' | 'operator' | 'construct';
export type OperatorFixity = 'infix' | 'prefix';

export interface ExtensionRecord {
  id: string;
  name: string;
  kind: ExtensionKind;
  symbol: string | null;
  about: string | null;
  source: string;
  visibility?: 'private' | 'unlisted' | 'public';
  /** user id the record was synced from; absent for installed/local ones */
  owner?: string;
  /** Operator precedence (1 = loosest pipeline .. 9 = tightest prefix); default 5 */
  precedence?: number | null;
  /** Operator fixity: 'infix' (default) or 'prefix' */
  fixity?: OperatorFixity;
  /** Target function name for operators (defaults to `name`) */
  handler?: string | null;
  /** For syntax/construct additions: pattern template (e.g. `times $count\n  $body\nend`) */
  pattern?: string | null;
  /** For constructs or inline operators: canonical sdev v2 rewrite template */
  template?: string | null;
  /** Example snippet demonstrating usage */
  usage?: string | null;
  /** Capability tag for organizing galleries */
  category?: string | null;
}

export interface ExtensionTransformStep {
  extensionId: string;
  extensionName: string;
  kind: NormalizedExtensionKind;
  summary: string;
  rewrites: number;
}

export interface ExtensionExpansionResult {
  source: string;
  header: string;
  prelude: string;
  body: string;
  steps: ExtensionTransformStep[];
}

export interface PrecedenceLevelInfo {
  level: number;
  label: string;
  example: string;
}

export const PRECEDENCE_LEVELS: PrecedenceLevelInfo[] = [
  { level: 1, label: 'Pipeline (loosest)', example: '|>' },
  { level: 2, label: 'Logical', example: 'and / or' },
  { level: 3, label: 'Relational', example: 'is / < / >' },
  { level: 4, label: 'Fallback / Nullish', example: '??' },
  { level: 5, label: 'Additive', example: '+ / -' },
  { level: 6, label: 'Multiplicative / Pair', example: '* / ^^ / <+>' },
  { level: 7, label: 'Power / High Infix', example: '** / <>' },
  { level: 8, label: 'Tight Binding', example: ':: / @@' },
  { level: 9, label: 'Prefix / Primary (tightest)', example: '~ / !' },
];

const CACHE_KEY = 'sdev_extensions_cache';
const ENABLED_KEY = 'sdev_extensions_enabled';
const EXT_PRAGMA_PREFIX = '#!ext ';

const db = supabase;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeExtensionKind(kind: string | undefined | null): NormalizedExtensionKind {
  if (kind === 'operator') return 'operator';
  if (kind === 'construct' || kind === 'syntax') return 'construct';
  return 'function';
}

export function clampPrecedence(value: number | null | undefined, fallback = 5): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(1, Math.min(9, n));
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(key, JSON.stringify(value));
}

interface ExtPragmaMeta {
  kind?: ExtensionKind;
  fixity?: OperatorFixity;
  handler?: string | null;
  precedence?: number | null;
  pattern?: string | null;
  template?: string | null;
  usage?: string | null;
  category?: string | null;
}

/**
 * Hydrate an ExtensionRecord from localStorage or Supabase `sdev_extensions`,
 * extracting optional `#!ext {...}` pragma metadata cleanly while staying
 * 100% backward-compatible with legacy records.
 */
export function hydrateExtension(raw: ExtensionRecord): ExtensionRecord {
  const lines = (raw.source ?? '').replace(/\r\n/g, '\n').split('\n');
  let meta: ExtPragmaMeta | null = null;
  const bodyLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!meta && trimmed.startsWith(EXT_PRAGMA_PREFIX)) {
      try {
        meta = JSON.parse(trimmed.slice(EXT_PRAGMA_PREFIX.length)) as ExtPragmaMeta;
        continue;
      } catch {
        /* malformed pragma: treat as ordinary comment */
      }
    }
    bodyLines.push(line);
  }

  // Strip synthetic placeholder comment emitted only to keep DB `source` non-null.
  const cleanedSource = bodyLines.join('\n').replace(/^\s*#\s*\(compiler rewrite — no helper body\)\s*$/gm, '').trim();
  const kind: ExtensionKind = meta?.kind ?? raw.kind ?? 'function';
  const fixity: OperatorFixity = meta?.fixity ?? raw.fixity ?? 'infix';
  const defaultPrec = fixity === 'prefix' ? 9 : raw.symbol === '|>' ? 1 : raw.symbol === '??' ? 4 : 5;
  const precedence =
    kind === 'operator'
      ? clampPrecedence(raw.precedence ?? meta?.precedence ?? defaultPrec, defaultPrec)
      : raw.precedence ?? meta?.precedence ?? null;

  return {
    ...raw,
    kind,
    symbol: raw.symbol ?? null,
    about: raw.about ?? null,
    source: cleanedSource,
    precedence,
    fixity,
    handler: meta?.handler ?? raw.handler ?? raw.name,
    pattern: meta?.pattern ?? raw.pattern ?? null,
    template: meta?.template ?? raw.template ?? null,
    usage: meta?.usage ?? raw.usage ?? null,
    category: meta?.category ?? raw.category ?? null,
  };
}

/**
 * Serialize an ExtensionRecord into the `sdev_extensions` row format.
 * Maps `construct` / `syntax` cleanly into DB-checked `kind` (`'operator' | 'function'`)
 * while preserving full compiler-addition metadata in a `#!ext {...}` comment header.
 */
export function serializeExtensionForDb(ext: ExtensionRecord): {
  name: string;
  kind: 'function' | 'operator';
  symbol: string | null;
  precedence: number | null;
  about: string | null;
  source: string;
  visibility: 'private' | 'unlisted' | 'public';
} {
  const normKind = normalizeExtensionKind(ext.kind);
  const symbol = normKind === 'function' ? null : (ext.symbol?.trim() || null);
  const dbKind: 'function' | 'operator' =
    normKind === 'operator' ? 'operator' : normKind === 'construct' && symbol ? 'operator' : 'function';
  const precedence = normKind === 'operator' ? clampPrecedence(ext.precedence ?? 5) : null;

  const meta: ExtPragmaMeta = {};
  if (normKind === 'construct') meta.kind = 'construct';
  if (normKind === 'operator' && ext.fixity && ext.fixity !== 'infix') meta.fixity = ext.fixity;
  if (normKind === 'operator' && ext.handler && ext.handler.trim() && ext.handler.trim() !== ext.name.trim()) {
    meta.handler = ext.handler.trim();
  }
  if (ext.pattern?.trim()) meta.pattern = ext.pattern;
  if (ext.template?.trim()) meta.template = ext.template;
  if (ext.usage?.trim()) meta.usage = ext.usage.trim();
  if (ext.category?.trim()) meta.category = ext.category.trim();

  const cleanBody = ext.source.trim();
  const hasMeta = Object.keys(meta).length > 0;
  const serializedSource = hasMeta
    ? `${EXT_PRAGMA_PREFIX}${JSON.stringify(meta)}\n${cleanBody || '# (compiler rewrite — no helper body)'}`
    : cleanBody || '# (compiler rewrite — no helper body)';

  return {
    name: ext.name.trim(),
    kind: dbKind,
    symbol,
    precedence,
    about: ext.about?.trim() || null,
    source: serializedSource,
    visibility: ext.visibility ?? 'private',
  };
}

/** Built-in starter compiler additions demonstrating functions, operators, and constructs. */
export const BUILTIN_EXTENSIONS: ExtensionRecord[] = [
  {
    id: 'builtin-pipe',
    name: 'pipe_forward',
    kind: 'operator',
    symbol: '|>',
    precedence: 1,
    fixity: 'infix',
    handler: 'pipe',
    template: '$pipe($lhs, $rhs)',
    category: 'Compiler & Operators',
    about: 'Pipeline operator (precedence 1): threads a value into the next call as its first argument — 5 |> double |> add(3) becomes add(double(5), 3).',
    source: '',
    usage: `#!sdev v2
to double with n
  return n * 2
end

to add with a b
  return a + b
end

set total to 5 |> double |> add(7)
say "5 |> double |> add(7) = " + str(total)`,
    visibility: 'public',
  },
  {
    id: 'builtin-coalesce',
    name: 'coalesce',
    kind: 'operator',
    symbol: '??',
    precedence: 4,
    fixity: 'infix',
    handler: 'coalesce',
    category: 'Compiler & Operators',
    about: 'Fallback coalescing operator (precedence 4): returns the right operand when the left is nothing or 0.',
    source: `to coalesce with val fallback
  if not val
    return fallback
  end
  return val
end`,
    usage: `#!sdev v2
set port to nothing ?? 8080
set active to 3000 ?? 8080
say "port = " + str(port) + ", active = " + str(active)`,
    visibility: 'public',
  },
  {
    id: 'builtin-clamp',
    name: 'clamp',
    kind: 'function',
    symbol: null,
    category: 'Core & Math',
    about: 'Prelude helper function: clamps x cleanly inside the inclusive bounds [lo, hi].',
    source: `to clamp with x lo hi
  if x < lo
    return lo
  end
  if x > hi
    return hi
  end
  return x
end`,
    usage: `#!sdev v2
say "clamp(-5, 0, 100) = " + str(clamp(-5, 0, 100))
say "clamp(142, 0, 100) = " + str(clamp(142, 0, 100))
say "clamp(64, 0, 100) = " + str(clamp(64, 0, 100))`,
    visibility: 'public',
  },
  {
    id: 'builtin-times',
    name: 'times_loop',
    kind: 'construct',
    symbol: 'times',
    category: 'Control Flow',
    about: 'Block syntax construct: lowers "times N ... end" deterministically into a hygienic canonical sdev v2 range loop.',
    pattern: `times $count
  $body
end`,
    template: `for each __rep in range($count)
  $body
end`,
    source: '',
    usage: `#!sdev v2
set total to 0
times 4
  set total to total + 5
end
say "After 4 repeats: " + str(total)`,
    visibility: 'public',
  },
  {
    id: 'builtin-repeat',
    name: 'repeat_loop',
    kind: 'construct',
    symbol: 'repeat',
    category: 'Control Flow',
    about: 'Indexed loop macro: "repeat N as idx ... end" exposes the 0-based index variable inside canonical sdev v2.',
    pattern: `repeat $count as $idx
  $body
end`,
    template: `for each $idx in range($count)
  $body
end`,
    source: '',
    usage: `#!sdev v2
repeat 4 as step
  say "step #" + str(step)
end`,
    visibility: 'public',
  },
  {
    id: 'builtin-unless',
    name: 'unless_guard',
    kind: 'construct',
    symbol: 'unless',
    category: 'Control Flow',
    about: 'Conditional syntax construct: lowers "unless cond ... end" into "if not (cond) ... end".',
    pattern: `unless $cond
  $body
end`,
    template: `if not ($cond)
  $body
end`,
    source: '',
    usage: `#!sdev v2
set temp to 22
unless temp > 30
  say "Nominal temp: " + str(temp)
end`,
    visibility: 'public',
  },
  {
    id: 'builtin-negate-prefix',
    name: 'invert',
    kind: 'operator',
    symbol: '~',
    precedence: 9,
    fixity: 'prefix',
    handler: 'invert_num',
    category: 'Compiler & Operators',
    about: 'Prefix operator (precedence 9): ~x compiles straight to invert_num(x).',
    source: `to invert_num with x
  return 0 - x
end`,
    usage: `#!sdev v2
set n to 14
say "~14 = " + str(~n)
say "~(3 + 4) = " + str(~(3 + 4))`,
    visibility: 'public',
  },
  {
    id: 'builtin-pipeline-helpers',
    name: 'pipe_map',
    kind: 'function',
    symbol: null,
    category: 'Pipelines',
    about: 'Composable pipeline stdlib helpers (pipe_map, pipe_filter, pipe_tap) written in pure sdev v2 — pair naturally with |>.',
    source: `to pipe_map with xs fn
  set n to length(xs)
  set out to mklist(n)
  set i to 0
  while i < n
    set out[i] to call fn(xs[i])
    set i to i + 1
  end
  return out
end

to pipe_filter with xs pred
  set out to []
  set n to length(xs)
  set i to 0
  while i < n
    set item to xs[i]
    if call pred(item)
      set m to length(out)
      set grown to mklist(m + 1)
      set j to 0
      while j < m
        set grown[j] to out[j]
        set j to j + 1
      end
      set grown[m] to item
      set out to grown
    end
    set i to i + 1
  end
  return out
end

to pipe_tap with val label
  say label + ": " + str(val)
  return val
end`,
    usage: `#!sdev v2
to sq with n
  return n * n
end

to is_big with n
  return n >= 10
end

set squared to pipe_map([2, 3, 4, 5], ref sq)
set big to pipe_filter(squared, ref is_big)
set out to pipe_tap(sum(big), "Sum >= 10")`,
    visibility: 'public',
  },
];

/** Everything the browser knows about, online or not. */
export function cachedExtensions(): ExtensionRecord[] {
  return readJson<ExtensionRecord[]>(CACHE_KEY, []).map(hydrateExtension);
}

export function enabledIds(): string[] {
  return readJson<string[]>(ENABLED_KEY, []);
}

export function isExtensionEnabled(id: string): boolean {
  return enabledIds().includes(id);
}

export function setExtensionEnabled(id: string, on: boolean): void {
  const next = new Set(enabledIds());
  if (on) next.add(id);
  else next.delete(id);
  writeJson(ENABLED_KEY, [...next]);
}

/** Pull the signed-in user's extensions into the cache, keeping installed
 *  public ones and local (`sdev ext add`) ones — those live only in the cache. */
export async function syncExtensions(userId: string | null): Promise<ExtensionRecord[]> {
  if (!userId) return cachedExtensions();
  try {
    const { data } = await db
      .from('sdev_extensions')
      .select('id, name, kind, symbol, precedence, about, source, visibility, user_id')
      .eq('user_id', userId);
    if (Array.isArray(data)) {
      const own = (data as (ExtensionRecord & { user_id?: string })[]).map((e) =>
        hydrateExtension({ ...e, owner: userId }),
      );
      const ownIds = new Set(own.map((e) => e.id));
      // Keep everything not owned by this user (installed public / local);
      // refresh own rows from the server and drop own rows deleted upstream.
      const foreign = cachedExtensions().filter((e) => !ownIds.has(e.id) && e.owner !== userId);
      const merged = [...foreign, ...own];
      writeJson(CACHE_KEY, merged);
      const live = new Set(merged.map((e) => e.id));
      writeJson(ENABLED_KEY, enabledIds().filter((id) => live.has(id)));
      return merged;
    }
  } catch {
    /* offline: the cache is authoritative */
  }
  return cachedExtensions();
}

/** Install someone else's or a local extension into the browser cache and enable it. */
export function installExtension(ext: ExtensionRecord): void {
  const hydrated = hydrateExtension(ext);
  const next = cachedExtensions().filter((e) => e.id !== hydrated.id);
  writeJson(CACHE_KEY, [...next, hydrated]);
  setExtensionEnabled(hydrated.id, true);
}

/** Remove an extension from the local cache and disable it. */
export function removeLocalExtension(id: string): void {
  const next = cachedExtensions().filter((e) => e.id !== id);
  writeJson(CACHE_KEY, next);
  setExtensionEnabled(id, false);
}

export function activeExtensions(): ExtensionRecord[] {
  const on = new Set(enabledIds());
  return cachedExtensions().filter((e) => on.has(e.id));
}

/** Split leading shebang/dialect/agent directives so preludes never bury line 1. */
function splitLeadingHeaders(source: string): { header: string; body: string } {
  const lines = source.split('\n');
  let splitIdx = 0;
  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const trimmed = lines[i].trim();
    if (/^(?:#!sdev\b|#!dialect\b|!#ai\b|!#agent\b)/.test(trimmed)) {
      splitIdx = i + 1;
    } else if (!trimmed && splitIdx > 0) {
      // Allow blank separator line after directive to stay with body.
      break;
    } else {
      break;
    }
  }
  if (splitIdx === 0) return { header: '', body: source };
  return {
    header: lines.slice(0, splitIdx).join('\n'),
    body: lines.slice(splitIdx).join('\n'),
  };
}

/** Extract top-level function names declared in an sdev snippet (`to fn` / `conjure fn`). */
function declaredFunctionNames(source: string): Set<string> {
  const names = new Set<string>();
  const re = /^\s*(?:to|conjure|func|def)\s+([\p{L}\p{N}_]+)\b/gmu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) names.add(m[1]);
  return names;
}

/** The sdev source every enabled extension contributes ahead of user code. */
export function extensionPrelude(exts: ExtensionRecord[] = activeExtensions(), skipNames?: Set<string>): string {
  const seenFns = new Set<string>(skipNames ?? []);
  const seenBodies = new Set<string>();
  const bodies: string[] = [];

  for (const raw of exts) {
    const ext = hydrateExtension(raw);
    const body = ext.source.trim();
    if (!body || seenBodies.has(body)) continue;
    const fns = declaredFunctionNames(body);
    if (fns.size > 0 && [...fns].every((fn) => seenFns.has(fn))) continue;
    for (const fn of fns) seenFns.add(fn);
    seenBodies.add(body);
    bodies.push(body);
  }

  return bodies.length ? bodies.join('\n\n') + '\n' : '';
}

// ---------------------------------------------------------------------------
// String / Comment / Board-Block Masking
// ---------------------------------------------------------------------------

interface MaskedLine {
  code: string;
  strings: string[];
  comment: string;
}

function maskLineStringsAndComment(line: string): MaskedLine {
  const strings: string[] = [];
  let code = '';
  let comment = '';
  let i = 0;

  while (i < line.length) {
    const ch = line[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\' && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      const literal = line.slice(i, j);
      const token = `\u0000S${strings.length}\u0000`;
      strings.push(literal);
      code += token;
      i = j;
      continue;
    }
    if (ch === '#' || (ch === '/' && line[i + 1] === '/')) {
      comment = line.slice(i);
      break;
    }
    code += ch;
    i++;
  }

  return { code, strings, comment };
}

function unmaskStrings(text: string, strings: string[]): string {
  return text.replace(/\u0000S(\d+)\u0000/g, (_m, idx) => strings[Number(idx)] ?? '');
}

/** Track `board "..."` spans so compiler additions never rewrite hardware firmware. */
function computeBoardLineFlags(lines: string[]): boolean[] {
  const flags = new Array<boolean>(lines.length).fill(false);
  let inBraces = false;
  let braceDepth = 0;
  let inColonBlock = false;
  let colonIndent = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (inBraces) {
      flags[i] = true;
      for (const ch of line) {
        if (ch === '{') braceDepth++;
        else if (ch === '}') braceDepth--;
      }
      if (braceDepth <= 0) inBraces = false;
      continue;
    }

    if (inColonBlock) {
      if (!trimmed) {
        flags[i] = true;
        continue;
      }
      const indent = line.length - line.trimStart().length;
      if (indent > colonIndent) {
        flags[i] = true;
        continue;
      }
      inColonBlock = false;
    }

    if (/^\s*board\s+(?:"[^"]*"|[\p{L}\p{N}_-]+)\s*\{\s*$/u.test(line)) {
      flags[i] = true;
      inBraces = true;
      braceDepth = 1;
    } else if (/^\s*board\s+(?:"[^"]*"|[\p{L}\p{N}_-]+)\s*:\s*$/u.test(line)) {
      flags[i] = true;
      inColonBlock = true;
      colonIndent = line.length - line.trimStart().length;
    }
  }

  return flags;
}

// ---------------------------------------------------------------------------
// Syntax / Construct Compiler Additions
// ---------------------------------------------------------------------------

interface CompiledConstructRule {
  ext: ExtensionRecord;
  isBlock: boolean;
  headerRe: RegExp;
  headerParams: string[];
  closer: 'end' | ';;';
  bodyPlaceholder: string;
  template: string;
}

const PLACEHOLDER_RE = /\$([A-Za-z_][A-Za-z0-9_]*)/g;

function compileHeaderPattern(patternLine: string): { re: RegExp; params: string[] } | null {
  const trimmed = patternLine.trim();
  if (!trimmed) return null;

  const params: string[] = [];
  const parts: Array<{ type: 'lit'; text: string } | { type: 'param'; name: string }> = [];
  let last = 0;
  let m: RegExpExecArray | null;
  const re = new RegExp(PLACEHOLDER_RE.source, 'g');

  while ((m = re.exec(trimmed))) {
    if (m.index > last) parts.push({ type: 'lit', text: trimmed.slice(last, m.index) });
    parts.push({ type: 'param', name: m[1] });
    params.push(m[1]);
    last = m.index + m[0].length;
  }
  if (last < trimmed.length) parts.push({ type: 'lit', text: trimmed.slice(last) });
  if (parts.length === 0) return null;

  let regexStr = '^(\\s*)';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.type === 'lit') {
      let escaped = escapeRe(part.text).replace(/\\?\s+/g, '\\s+');
      if (/^[\p{L}\p{N}_]/u.test(part.text)) escaped = `\\b${escaped}`;
      if (/[\p{L}\p{N}_]$/u.test(part.text)) escaped = `${escaped}\\b`;
      regexStr += escaped;
    } else {
      const isLast = i === parts.length - 1;
      regexStr += isLast ? '(.+?)' : '(.+?)';
    }
  }
  regexStr += '\\s*$';

  try {
    return { re: new RegExp(regexStr, 'u'), params };
  } catch {
    return null;
  }
}

function compileConstructRule(raw: ExtensionRecord): CompiledConstructRule | null {
  const ext = hydrateExtension(raw);
  if (normalizeExtensionKind(ext.kind) !== 'construct') return null;
  const patternText = (ext.pattern ?? '').replace(/\r\n/g, '\n').trim();
  const templateText = (ext.template ?? '').replace(/\r\n/g, '\n').trim();
  if (!patternText || !templateText) return null;

  const patLines = patternText.split('\n');
  const lastLine = patLines[patLines.length - 1].trim();
  const bodyMatch = patternText.match(/\$(body|block)\b/);

  if (patLines.length >= 2 && (lastLine === 'end' || lastLine === ';;') && bodyMatch) {
    const compiled = compileHeaderPattern(patLines[0]);
    if (!compiled) return null;
    return {
      ext,
      isBlock: true,
      headerRe: compiled.re,
      headerParams: compiled.params,
      closer: lastLine === ';;' ? ';;' : 'end',
      bodyPlaceholder: `$${bodyMatch[1]}`,
      template: templateText,
    };
  }

  const single = compileHeaderPattern(patLines[0]);
  if (!single) return null;
  return {
    ext,
    isBlock: false,
    headerRe: single.re,
    headerParams: single.params,
    closer: 'end',
    bodyPlaceholder: '$body',
    template: templateText,
  };
}

const CANONICAL_BLOCK_START = /^(?:if|while|for|to|kind|attempt|make)\b/;

function dedentLines(lines: string[]): string[] {
  const indents = lines
    .filter((l) => l.trim().length > 0)
    .map((l) => l.length - l.trimStart().length);
  const minIndent = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => (l.trim().length ? l.slice(minIndent) : ''));
}

function renderTemplate(
  template: string,
  baseIndent: string,
  bindings: Record<string, string>,
  bodyLines: string[] | null,
  bodyPlaceholder: string,
  uniqueId: number,
): string[] {
  // Replace hygienic auto-loop counters (`__rep`, `__it`, `__i`) uniquely per expansion.
  let out = template.replace(/\b__(rep|it|i|tmp)\b/g, (_m, k) => `__${k}_${uniqueId}`);
  for (const [k, v] of Object.entries(bindings)) {
    out = out.replace(new RegExp(`\\$${escapeRe(k)}\\b`, 'g'), () => v.trim());
  }

  const result: string[] = [];
  for (const line of out.split('\n')) {
    const placeholderIdx = line.indexOf(bodyPlaceholder);
    if (bodyLines !== null && placeholderIdx !== -1 && line.trim() === bodyPlaceholder) {
      const innerIndent = line.slice(0, placeholderIdx);
      const dedented = dedentLines(bodyLines);
      if (dedented.length === 0) {
        result.push(`${baseIndent}${innerIndent}# (empty)`);
      } else {
        for (const bl of dedented) {
          result.push(bl.trim().length ? `${baseIndent}${innerIndent}${bl}` : '');
        }
      }
    } else {
      result.push(line.trim().length ? `${baseIndent}${line}` : '');
    }
  }
  return result;
}

/** Deterministically expand enabled syntax/construct compiler additions. */
export function desugarExtensionConstructs(
  source: string,
  exts: ExtensionRecord[] = activeExtensions(),
): { source: string; steps: ExtensionTransformStep[] } {
  const rules = exts
    .map(compileConstructRule)
    .filter((r): r is CompiledConstructRule => r !== null);

  if (!rules.length) return { source, steps: [] };

  const counts = new Map<string, number>();
  let uniqueSeq = 0;

  const isCustomBlockStart = (code: string) =>
    rules.some((r) => r.isBlock && r.headerRe.test(code));

  const expandLines = (lines: string[], boardFlags: boolean[]): string[] => {
    const out: string[] = [];
    let i = 0;

    while (i < lines.length) {
      if (boardFlags[i]) {
        out.push(lines[i]);
        i++;
        continue;
      }

      const raw = lines[i];
      const { code, strings, comment } = maskLineStringsAndComment(raw);

      let matchedBlock: { rule: CompiledConstructRule; m: RegExpMatchArray } | null = null;
      for (const rule of rules) {
        if (!rule.isBlock) continue;
        const m = code.match(rule.headerRe);
        if (m) {
          matchedBlock = { rule, m };
          break;
        }
      }

      if (matchedBlock) {
        const { rule, m } = matchedBlock;
        const baseIndent = m[1] ?? '';
        const bindings: Record<string, string> = {};
        rule.headerParams.forEach((p, idx) => {
          bindings[p] = unmaskStrings(m[idx + 2] ?? '', strings);
        });

        let depth = 1;
        const innerRaw: string[] = [];
        let j = i + 1;

        while (j < lines.length && depth > 0) {
          const curRaw = lines[j];
          if (!boardFlags[j]) {
            const curCode = maskLineStringsAndComment(curRaw).code.trim();
            if (curCode) {
              if (rule.closer === ';;') {
                if (curCode.endsWith('::')) depth++;
                if (curCode === ';;' || curCode.endsWith(';;')) {
                  depth--;
                  if (depth === 0) {
                    j++;
                    break;
                  }
                }
              } else {
                if (CANONICAL_BLOCK_START.test(curCode) || isCustomBlockStart(curCode)) {
                  depth++;
                }
                if (/^end\b/.test(curCode)) {
                  depth--;
                  if (depth === 0) {
                    j++;
                    break;
                  }
                }
              }
            }
          }
          innerRaw.push(curRaw);
          j++;
        }

        if (depth === 0) {
          const expandedInner = expandLines(
            innerRaw,
            new Array<boolean>(innerRaw.length).fill(false),
          );
          const emitted = renderTemplate(
            rule.template,
            baseIndent,
            bindings,
            expandedInner,
            rule.bodyPlaceholder,
            uniqueSeq++,
          );
          if (comment && emitted.length > 0) {
            emitted[0] = `${emitted[0]} ${comment}`;
          }
          out.push(...emitted);
          counts.set(rule.ext.id, (counts.get(rule.ext.id) ?? 0) + 1);
          i = j;
          continue;
        }
      }

      // Single-line syntax constructs
      let lineExpanded = false;
      for (const rule of rules) {
        if (rule.isBlock) continue;
        const m = code.match(rule.headerRe);
        if (!m) continue;
        const baseIndent = m[1] ?? '';
        const bindings: Record<string, string> = {};
        rule.headerParams.forEach((p, idx) => {
          bindings[p] = unmaskStrings(m[idx + 2] ?? '', strings);
        });
        const emitted = renderTemplate(
          rule.template,
          baseIndent,
          bindings,
          null,
          rule.bodyPlaceholder,
          uniqueSeq++,
        );
        if (comment && emitted.length > 0) {
          emitted[0] = `${emitted[0]} ${comment}`;
        }
        out.push(...emitted);
        counts.set(rule.ext.id, (counts.get(rule.ext.id) ?? 0) + 1);
        lineExpanded = true;
        break;
      }

      if (!lineExpanded) out.push(raw);
      i++;
    }

    return out;
  };

  const lines = source.split('\n');
  const boardFlags = computeBoardLineFlags(lines);
  const rewritten = expandLines(lines, boardFlags).join('\n');

  const steps: ExtensionTransformStep[] = [];
  for (const rule of rules) {
    const n = counts.get(rule.ext.id) ?? 0;
    if (n > 0) {
      steps.push({
        extensionId: rule.ext.id,
        extensionName: rule.ext.name,
        kind: 'construct',
        summary: `Expanded ${n} ${rule.ext.symbol || rule.ext.name} construct${n === 1 ? '' : 's'}`,
        rewrites: n,
      });
    }
  }

  return { source: rewritten, steps };
}

// ---------------------------------------------------------------------------
// Precedence-Aware Infix & Prefix Operator Desugarer
// ---------------------------------------------------------------------------

interface ActiveOp {
  ext: ExtensionRecord;
  symbol: string;
  precedence: number;
  fixity: OperatorFixity;
  handler: string;
  template: string | null;
  isWord: boolean;
}

interface ExprTok {
  kind: 'ident' | 'num' | 'str' | 'op' | 'punct' | 'group' | 'call';
  text: string;
  fn?: string;
  argsText?: string;
}

const BUILTIN_MULTI_OPS = ['|>', '<=', '>=', '==', '!=', '<>', '->', '=>', '::', ';;', '**'];
const SINGLE_PUNCT = new Set(['(', ')', '[', ']', '{', '}', ',', ':', ';']);
const SINGLE_OP_CHARS = new Set(['+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', '.', '@', '\\']);

const HARD_STOP_WORDS = new Set([
  'set', 'to', 'say', 'speak', 'whisper', 'shout', 'return', 'yield',
  'if', 'ponder', 'else', 'otherwise', 'elif', 'elsewise',
  'while', 'cycle', 'for', 'iterate', 'each', 'in', 'through', 'within',
  'be', 'forge', 'let', 'fixed', 'const', 'conjure', 'func', 'def',
  'throw', 'raise', 'hurl', 'attempt', 'rescue', 'match', 'when', 'case',
  'use', 'summon', 'end', 'as', 'with',
]);

const LOGICAL_BIN_WORDS = new Set(['and', 'or', 'also', 'either']);
const COMPARE_BIN_WORDS = new Set(['is', 'equals', 'differs']);
const PREFIX_UNARY_WORDS = new Set(['not', 'isnt', 'ref']);

function tokenizeCodeLine(code: string, opSymbols: string[]): ExprTok[] {
  const tokens: ExprTok[] = [];
  const multiOps = [...new Set([...opSymbols.filter((s) => s.length > 1 && !/^[\p{L}_]/u.test(s)), ...BUILTIN_MULTI_OPS])]
    .sort((a, b) => b.length - a.length);
  const singleCustomOps = new Set(opSymbols.filter((s) => s.length === 1 && !/^[\p{L}_]/u.test(s)));

  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }

    // Masked string token `\u0000S0\u0000`
    if (ch === '\u0000') {
      const end = code.indexOf('\u0000', i + 1);
      if (end !== -1) {
        tokens.push({ kind: 'str', text: code.slice(i, end + 1) });
        i = end + 1;
        continue;
      }
    }

    // Number literal
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < code.length && /[0-9.]/.test(code[j])) j++;
      tokens.push({ kind: 'num', text: code.slice(i, j) });
      i = j;
      continue;
    }

    // Identifier / keyword / word operator
    if (/[\p{L}_]/u.test(ch)) {
      let j = i;
      while (j < code.length && /[\p{L}\p{N}_]/u.test(code[j])) j++;
      tokens.push({ kind: 'ident', text: code.slice(i, j) });
      i = j;
      continue;
    }

    // Multi-character operators (maximal munch)
    let matchedMulti: string | null = null;
    for (const sym of multiOps) {
      if (code.startsWith(sym, i)) {
        matchedMulti = sym;
        break;
      }
    }
    if (matchedMulti) {
      const kind = matchedMulti === '::' || matchedMulti === ';;' || matchedMulti === '->' || matchedMulti === '=>' ? 'punct' : 'op';
      tokens.push({ kind, text: matchedMulti });
      i += matchedMulti.length;
      continue;
    }

    if (SINGLE_PUNCT.has(ch)) {
      tokens.push({ kind: 'punct', text: ch });
      i++;
      continue;
    }

    if (singleCustomOps.has(ch) || SINGLE_OP_CHARS.has(ch)) {
      tokens.push({ kind: 'op', text: ch });
      i++;
      continue;
    }

    tokens.push({ kind: 'punct', text: ch });
    i++;
  }

  return tokens;
}

function joinTokens(tokens: ExprTok[]): string {
  if (tokens.length === 0) return '';
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const prev = tokens[i - 1];
    if (i > 0) {
      const prevPrev = i >= 2 ? tokens[i - 2] : undefined;
      const prevWasUnaryMinus =
        prev?.kind === 'op' &&
        prev.text === '-' &&
        (!prevPrev ||
          prevPrev.kind === 'op' ||
          (prevPrev.kind === 'punct' && prevPrev.text !== ')' && prevPrev.text !== ']' && prevPrev.text !== '}') ||
          (prevPrev.kind === 'ident' &&
            (HARD_STOP_WORDS.has(prevPrev.text) ||
              LOGICAL_BIN_WORDS.has(prevPrev.text) ||
              COMPARE_BIN_WORDS.has(prevPrev.text) ||
              PREFIX_UNARY_WORDS.has(prevPrev.text))));
      const noSpaceBefore =
        cur.text === ',' ||
        cur.text === '.' ||
        cur.text === ')' ||
        cur.text === ']' ||
        cur.text === '}' ||
        (cur.kind === 'group' && (cur.text.startsWith('[') || cur.text.startsWith('(')) && prev?.kind === 'ident');
      const noSpaceAfter =
        prev?.text === '.' ||
        prev?.text === '(' ||
        prev?.text === '[' ||
        prev?.text === '{' ||
        prevWasUnaryMinus;
      if (!noSpaceBefore && !noSpaceAfter) out += ' ';
    }
    out += cur.text;
  }
  return out;
}

function isPrefixPosition(tokens: ExprTok[], idx: number, customOpMap: Map<string, ActiveOp>): boolean {
  if (idx === 0) return true;
  const prev = tokens[idx - 1];
  if (prev.kind === 'punct') return prev.text !== ')' && prev.text !== ']' && prev.text !== '}';
  if (prev.kind === 'op') return true;
  if (prev.kind === 'ident') {
    return (
      HARD_STOP_WORDS.has(prev.text) ||
      LOGICAL_BIN_WORDS.has(prev.text) ||
      COMPARE_BIN_WORDS.has(prev.text) ||
      PREFIX_UNARY_WORDS.has(prev.text) ||
      customOpMap.has(prev.text)
    );
  }
  return false;
}

function tokenTier(tok: ExprTok, prev: ExprTok | undefined, customOpMap: Map<string, ActiveOp>): number {
  if (tok.kind === 'str' || tok.kind === 'num' || tok.kind === 'group' || tok.kind === 'call') return 9;
  if (tok.kind === 'punct') return 0;
  if (tok.kind === 'ident') {
    if (HARD_STOP_WORDS.has(tok.text)) return 0;
    if (LOGICAL_BIN_WORDS.has(tok.text)) return 2;
    if (COMPARE_BIN_WORDS.has(tok.text)) return 3;
    if (PREFIX_UNARY_WORDS.has(tok.text)) return 9;
    const custom = customOpMap.get(tok.text);
    if (custom) return custom.precedence;
    return 9;
  }
  // `op`
  const custom = customOpMap.get(tok.text);
  if (custom) return custom.precedence;
  if (tok.text === '.') return 9;
  if (tok.text === '**') return 7;
  if (tok.text === '*' || tok.text === '/' || tok.text === '%' || tok.text === '\\') return 6;
  if (tok.text === '+' || tok.text === '-') {
    // Unary `-` binds tightly (tier 8); binary `+`/`-` binds at tier 5.
    if (
      tok.text === '-' &&
      (!prev ||
        prev.kind === 'op' ||
        prev.kind === 'punct' ||
        (prev.kind === 'ident' && (HARD_STOP_WORDS.has(prev.text) || LOGICAL_BIN_WORDS.has(prev.text) || COMPARE_BIN_WORDS.has(prev.text))))
    ) {
      return 8;
    }
    return 5;
  }
  if (['<', '>', '<=', '>=', '==', '!=', '<>'].includes(tok.text)) return 3;
  if (tok.text === '&&' || tok.text === '||') return 2;
  if (['=', '+=', '-=', '*=', '/=', '%=', '^='].includes(tok.text)) return 0;
  return 5;
}

function expandOperatorTokens(
  tokens: ExprTok[],
  ops: ActiveOp[],
  counts: Map<string, number>,
): ExprTok[] {
  if (tokens.length === 0) return tokens;

  const customMap = new Map<string, ActiveOp>();
  for (const o of ops) customMap.set(o.symbol, o);

  // Step 1: Collapse balanced `(...)`, `[...]`, `{...}` and `fn(...)` calls recursively.
  const grouped: ExprTok[] = [];
  let i = 0;

  while (i < tokens.length) {
    const t = tokens[i];
    if (t.kind === 'punct' && (t.text === '(' || t.text === '[' || t.text === '{')) {
      const open = t.text;
      const close = open === '(' ? ')' : open === '[' ? ']' : '}';
      let depth = 1;
      const inner: ExprTok[] = [];
      let j = i + 1;
      while (j < tokens.length && depth > 0) {
        const cur = tokens[j];
        if (cur.kind === 'punct' && cur.text === open) depth++;
        else if (cur.kind === 'punct' && cur.text === close) {
          depth--;
          if (depth === 0) {
            j++;
            break;
          }
        }
        inner.push(cur);
        j++;
      }

      if (depth === 0) {
        const innerDesugared = expandOperatorTokens(inner, ops, counts);
        const innerText = joinTokens(innerDesugared);
        const prev = grouped[grouped.length - 1];
        if (open === '(' && prev && prev.kind === 'ident' && !HARD_STOP_WORDS.has(prev.text) && !LOGICAL_BIN_WORDS.has(prev.text) && !COMPARE_BIN_WORDS.has(prev.text) && !customMap.has(prev.text)) {
          grouped[grouped.length - 1] = {
            kind: 'call',
            fn: prev.text,
            argsText: innerText,
            text: `${prev.text}(${innerText})`,
          };
        } else if (open === '[' && prev && (prev.kind === 'ident' || prev.kind === 'call' || prev.kind === 'group')) {
          grouped[grouped.length - 1] = {
            kind: 'group',
            text: `${prev.text}[${innerText}]`,
          };
        } else {
          grouped.push({ kind: 'group', text: `${open}${innerText}${close}` });
        }
        i = j;
        continue;
      }
    }

    // Collapse `a.b` / `a.b(x)` primary chains and `ref fn` / `call f(x)`
    if (t.kind === 'op' && t.text === '.' && grouped.length > 0 && tokens[i + 1]?.kind === 'ident') {
      const recv = grouped[grouped.length - 1];
      const member = tokens[i + 1];
      if (tokens[i + 2]?.kind === 'punct' && tokens[i + 2].text === '(') {
        let depth = 1;
        const inner: ExprTok[] = [];
        let j = i + 3;
        while (j < tokens.length && depth > 0) {
          const cur = tokens[j];
          if (cur.kind === 'punct' && cur.text === '(') depth++;
          else if (cur.kind === 'punct' && cur.text === ')') {
            depth--;
            if (depth === 0) {
              j++;
              break;
            }
          }
          inner.push(cur);
          j++;
        }
        if (depth === 0) {
          const innerText = joinTokens(expandOperatorTokens(inner, ops, counts));
          grouped[grouped.length - 1] = {
            kind: 'group',
            text: `${recv.text}.${member.text}(${innerText})`,
          };
          i = j;
          continue;
        }
      }
      grouped[grouped.length - 1] = { kind: 'group', text: `${recv.text}.${member.text}` };
      i += 2;
      continue;
    }

    grouped.push(t);
    i++;
  }

  // Collapse `ref ident` and `call ident(...)` into single primary atoms
  const primaries: ExprTok[] = [];
  for (let k = 0; k < grouped.length; k++) {
    const cur = grouped[k];
    const next = grouped[k + 1];
    if (cur.kind === 'ident' && cur.text === 'ref' && next?.kind === 'ident') {
      primaries.push({ kind: 'group', text: `ref ${next.text}` });
      k++;
      continue;
    }
    if (cur.kind === 'ident' && cur.text === 'call' && (next?.kind === 'call' || next?.kind === 'ident')) {
      primaries.push({ kind: 'group', text: `call ${next.text}` });
      k++;
      continue;
    }
    primaries.push(cur);
  }

  // Step 2: Desugar operators from highest precedence (9) down to lowest (1).
  let work = primaries;
  for (let prec = 9; prec >= 1; prec--) {
    const tierOps = ops.filter((o) => o.precedence === prec);
    if (tierOps.length === 0) continue;

    const prefixAtTier = new Map<string, ActiveOp>();
    const infixAtTier = new Map<string, ActiveOp>();
    for (const o of tierOps) {
      if (o.fixity === 'prefix') prefixAtTier.set(o.symbol, o);
      else infixAtTier.set(o.symbol, o);
    }

    // Prefix pass at this precedence (right-to-left so `~~x` stacks cleanly)
    if (prefixAtTier.size > 0) {
      for (let idx = work.length - 2; idx >= 0; idx--) {
        const tok = work[idx];
        const op = prefixAtTier.get(tok.text);
        if (!op) continue;
        if (!isPrefixPosition(work, idx, customMap)) continue;

        let rEnd = idx + 1;
        while (rEnd < work.length) {
          const cur = work[rEnd];
          if (cur.kind === 'ident' && PREFIX_UNARY_WORDS.has(cur.text)) {
            rEnd++;
            continue;
          }
          if (cur.kind === 'op' && cur.text === '-' && rEnd === idx + 1) {
            rEnd++;
            continue;
          }
          const t = tokenTier(cur, work[rEnd - 1], customMap);
          if (t < prec) break;
          rEnd++;
        }
        if (rEnd <= idx + 1) continue;

        const rhsText = joinTokens(work.slice(idx + 1, rEnd));
        const replacement = op.template
          ? op.template.replace(/\$rhs\b/g, rhsText)
          : `${op.handler}(${rhsText})`;
        work = [
          ...work.slice(0, idx),
          { kind: 'group', text: replacement },
          ...work.slice(rEnd),
        ];
        counts.set(op.ext.id, (counts.get(op.ext.id) ?? 0) + 1);
      }
    }

    // Infix pass at this precedence (left-to-right)
    if (infixAtTier.size > 0) {
      let idx = 1;
      while (idx < work.length - 1) {
        const tok = work[idx];
        const op = infixAtTier.get(tok.text);
        if (!op || isPrefixPosition(work, idx, customMap)) {
          idx++;
          continue;
        }

        // Scan left across higher-or-equal precedence tokens
        let lStart = idx - 1;
        while (lStart > 0) {
          const prev = work[lStart - 1];
          const prevPrev = lStart >= 2 ? work[lStart - 2] : undefined;
          // Handle `is not` as a single comparison operator at tier 3
          if (prev.kind === 'ident' && prev.text === 'not' && prevPrev?.kind === 'ident' && prevPrev.text === 'is') {
            if (3 < prec) break;
            lStart -= 2;
            continue;
          }
          const t = tokenTier(prev, prevPrev, customMap);
          if (t < prec) break;
          lStart--;
        }

        // Scan right across higher precedence tokens (note: same-tier custom ops stay left-associative)
        let rEnd = idx + 1;
        let expectOperand = true;
        while (rEnd < work.length) {
          const cur = work[rEnd];
          if (expectOperand) {
            if (cur.kind === 'ident' && PREFIX_UNARY_WORDS.has(cur.text)) {
              rEnd++;
              continue;
            }
            if (cur.kind === 'op' && (cur.text === '-' || prefixAtTier.has(cur.text))) {
              rEnd++;
              continue;
            }
            const t = tokenTier(cur, work[rEnd - 1], customMap);
            if (t === 0) break;
            rEnd++;
            expectOperand = false;
          } else {
            // Stop before same-tier infix custom ops so chaining is left-associative
            if (infixAtTier.has(cur.text)) break;
            // Handle `is not`
            if (cur.kind === 'ident' && cur.text === 'is' && work[rEnd + 1]?.kind === 'ident' && work[rEnd + 1].text === 'not') {
              if (3 <= prec) break;
              rEnd += 2;
              expectOperand = true;
              continue;
            }
            const t = tokenTier(cur, work[rEnd - 1], customMap);
            if (t <= prec) break;
            rEnd++;
            expectOperand = true;
          }
        }

        if (lStart >= idx || rEnd <= idx + 1) {
          idx++;
          continue;
        }

        const lhsTokens = work.slice(lStart, idx);
        const rhsTokens = work.slice(idx + 1, rEnd);
        const lhsText = joinTokens(lhsTokens);
        const rhsText = joinTokens(rhsTokens);

        let replacementText: string;
        const isPipeline =
          op.symbol === '|>' || (op.template !== null && op.template.includes('$pipe'));

        if (isPipeline) {
          if (rhsTokens.length === 1 && rhsTokens[0].kind === 'call' && rhsTokens[0].fn) {
            const { fn, argsText } = rhsTokens[0];
            replacementText = argsText && argsText.trim() ? `${fn}(${lhsText}, ${argsText})` : `${fn}(${lhsText})`;
          } else if (rhsTokens.length === 1 && rhsTokens[0].kind === 'ident') {
            replacementText = `${rhsTokens[0].text}(${lhsText})`;
          } else {
            replacementText = `${op.handler}(${lhsText}, ${rhsText})`;
          }
        } else if (op.template) {
          replacementText = op.template
            .replace(/\$lhs\b/g, lhsText)
            .replace(/\$rhs\b/g, rhsText);
        } else {
          replacementText = `${op.handler}(${lhsText}, ${rhsText})`;
        }

        const collapsed: ExprTok =
          isPipeline && rhsTokens.length === 1 && (rhsTokens[0].kind === 'call' || rhsTokens[0].kind === 'ident')
            ? {
                kind: 'call',
                fn: rhsTokens[0].kind === 'call' ? rhsTokens[0].fn : rhsTokens[0].text,
                argsText: lhsText,
                text: replacementText,
              }
            : { kind: 'group', text: replacementText };

        work = [...work.slice(0, lStart), collapsed, ...work.slice(rEnd)];
        counts.set(op.ext.id, (counts.get(op.ext.id) ?? 0) + 1);
        idx = lStart + 1;
      }
    }
  }

  return work;
}

/** Join multi-line continuation lines starting with an enabled infix operator (e.g. `|>`) */
function joinContinuationOperators(lines: string[], boardFlags: boolean[], ops: ActiveOp[]): string[] {
  const infixSyms = ops.filter((o) => o.fixity === 'infix').map((o) => o.symbol).sort((a, b) => b.length - a.length);
  if (infixSyms.length === 0) return lines;

  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i];
    if (!boardFlags[i] && out.length > 0) {
      const trimmed = cur.trimStart();
      const matched = infixSyms.find((s) =>
        /^[\p{L}_]/u.test(s) ? new RegExp(`^${escapeRe(s)}\\b`, 'u').test(trimmed) : trimmed.startsWith(s),
      );
      if (matched) {
        const prev = out[out.length - 1];
        const prevMasked = maskLineStringsAndComment(prev);
        if (prevMasked.code.trim().length > 0 && !prevMasked.comment) {
          out[out.length - 1] = `${prev.replace(/\s+$/, '')} ${trimmed}`;
          continue;
        }
      }
    }
    out.push(cur);
  }
  return out;
}

function desugarOperatorsInternal(
  source: string,
  exts: ExtensionRecord[],
): { source: string; steps: ExtensionTransformStep[] } {
  const ops: ActiveOp[] = exts
    .map(hydrateExtension)
    .filter((e) => normalizeExtensionKind(e.kind) === 'operator' && e.symbol)
    .map((e) => ({
      ext: e,
      symbol: e.symbol!.trim(),
      precedence: clampPrecedence(e.precedence ?? (e.fixity === 'prefix' ? 9 : 5)),
      fixity: e.fixity ?? 'infix',
      handler: (e.handler?.trim() || e.name.trim()),
      template: e.template?.trim() || null,
      isWord: /^[\p{L}_]/u.test(e.symbol!.trim()),
    }))
    .filter((o) => o.symbol.length > 0)
    .sort((a, b) => b.precedence - a.precedence || b.symbol.length - a.symbol.length);

  if (!ops.length) return { source, steps: [] };

  const rawLines = source.split('\n');
  const rawBoardFlags = computeBoardLineFlags(rawLines);
  const lines = joinContinuationOperators(rawLines, rawBoardFlags, ops);
  const boardFlags = computeBoardLineFlags(lines);
  const opSymbols = ops.map((o) => o.symbol);
  const counts = new Map<string, number>();

  const rewritten = lines
    .map((line, idx) => {
      if (boardFlags[idx] || /^\s*(?:#|\/\/)/.test(line)) return line;
      const { code, strings, comment } = maskLineStringsAndComment(line);
      if (!code.trim()) return line;
      // Leave function declaration headers untouched (unless single-line `=>` body).
      if (/^\s*(?:to|conjure|func|def)\s+[\p{L}\p{N}_]+/u.test(code) && !code.includes('=>')) return line;
      // Quick skip when no enabled operator appears in code.
      const hasAnyOp = ops.some((o) =>
        o.isWord ? new RegExp(`\\b${escapeRe(o.symbol)}\\b`, 'u').test(code) : code.includes(o.symbol),
      );
      if (!hasAnyOp) return line;

      const indent = line.slice(0, line.length - line.trimStart().length);
      const beforeCount = [...counts.values()].reduce((a, b) => a + b, 0);
      const tokens = tokenizeCodeLine(code, opSymbols);
      const expanded = expandOperatorTokens(tokens, ops, counts);
      const afterCount = [...counts.values()].reduce((a, b) => a + b, 0);
      if (afterCount === beforeCount) return line;

      const rebuilt = `${indent}${unmaskStrings(joinTokens(expanded), strings)}`;
      return comment ? `${rebuilt} ${comment}` : rebuilt;
    })
    .join('\n');

  const steps: ExtensionTransformStep[] = [];
  for (const op of ops) {
    const n = counts.get(op.ext.id) ?? 0;
    if (n > 0) {
      steps.push({
        extensionId: op.ext.id,
        extensionName: op.ext.name,
        kind: 'operator',
        summary: `${op.fixity} "${op.symbol}" (prec ${op.precedence}): ${n} rewrite${n === 1 ? '' : 's'}`,
        rewrites: n,
      });
    }
  }

  return { source: rewritten, steps };
}

/** `a <sym> b` -> `name(a, b)` (and prefix `<sym> a`) for enabled operator extensions. */
export function desugarExtensionOperators(
  source: string,
  exts: ExtensionRecord[] = activeExtensions(),
): string {
  return desugarOperatorsInternal(source, exts).source;
}

/**
 * Full deterministic compiler pipeline for an explicit list of extensions:
 *   1. Preserve leading `#!sdev` / `#!dialect` / `!#...` headers at line 1
 *   2. Expand `construct` / `syntax` additions into canonical sdev v2
 *   3. Desugar `operator` additions in precedence order (9 → 1)
 *   4. Inject deduplicated `function` / operator helper preludes ahead of user code
 */
export function expandWithExtensions(
  source: string,
  exts: ExtensionRecord[],
): ExtensionExpansionResult {
  if (!exts.length) {
    return { source, header: '', prelude: '', body: source, steps: [] };
  }

  const hydrated = exts.map(hydrateExtension);
  const { header, body: rawBody } = splitLeadingHeaders(source);

  const constructPass = desugarExtensionConstructs(rawBody, hydrated);
  const opPass = desugarOperatorsInternal(constructPass.source, hydrated);
  const existingFns = declaredFunctionNames(opPass.source);
  const prelude = extensionPrelude(hydrated, existingFns);

  const steps: ExtensionTransformStep[] = [
    ...constructPass.steps,
    ...opPass.steps,
  ];
  if (prelude.trim()) {
    const injectedFns = declaredFunctionNames(prelude);
    for (const ext of hydrated) {
      const body = ext.source.trim();
      if (!body) continue;
      const fns = declaredFunctionNames(body);
      if (fns.size === 0 || [...fns].some((fn) => injectedFns.has(fn) && !existingFns.has(fn))) {
        steps.push({
          extensionId: ext.id,
          extensionName: ext.name,
          kind: normalizeExtensionKind(ext.kind),
          summary: `Injected "${ext.name}" helper prelude`,
          rewrites: 1,
        });
      }
    }
  }

  const parts: string[] = [];
  if (header) parts.push(header);
  if (prelude.trim()) parts.push(prelude.trimEnd());
  if (opPass.source.trim().length > 0 || parts.length === 0) parts.push(opPass.source);

  return {
    source: parts.join('\n\n').replace(/^\n+/, ''),
    header,
    prelude: prelude.trimEnd(),
    body: opPass.source,
    steps,
  };
}

/** Full wiring: directives preserved, constructs expanded, operators desugared, preludes prepended. */
export function applyExtensions(source: string): string {
  const exts = activeExtensions();
  if (!exts.length) return source;
  return expandWithExtensions(source, exts).source;
}
