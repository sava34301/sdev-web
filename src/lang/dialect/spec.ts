/**
 * The dialect spec: a pure-data description of a personal version of sdev
 * (authored and stored as a `.sdev` file via `sdev-format.ts`). A dialect is
 * DATA — it translates straight into canonical sdev v2 without needing the AI
 * understander or forking the self-hosted lexer/parser/codegen.
 */
import { CATALOG, CATALOG_BY_WORD, CATALOG_WORDS } from './catalog';

export type BlockStyle = 'word' | 'braces';
export type AssignmentForm = 'set-to' | 'equals' | 'arrow';

export interface DialectNames {
  /** canonical word -> dialect word */
  [canonicalWord: string]: string;
}

export interface DialectSynonyms {
  /** canonical word -> extra accepted spellings */
  [canonicalWord: string]: string[];
}

export interface DialectStyle {
  blockStyle: BlockStyle;
  commentMarker: string;
  stringQuote: '"' | "'";
  assignment: AssignmentForm;
  /** decorative only — the canonical parser accepts both */
  argSeparator: 'space' | 'comma';
}

export interface DialectConstructFn {
  /** name callable from dialect source */
  name: string;
  /** sdev source for the function, using canonical words */
  source: string;
  about?: string;
}

export interface DialectConstructOp {
  symbol: string;
  precedence: number;
  /** canonical function name the operator desugars to */
  fn: string;
  about?: string;
}

/** A whole-line rule: `make $a equal $b` -> `set $a to $b` (see patterns.ts). */
export interface DialectLinePattern {
  pattern: string;
  /** canonical sdev v2 with the same $slots */
  template: string;
  about?: string;
}

export interface DialectMeta {
  name: string;
  slug: string;
  /** BCP-47-ish tags, e.g. ["bg", "en"] */
  languages: string[];
  description?: string;
  version: string;
  /** slug of a dialect this one extends */
  extends?: string | null;
  visibility: 'private' | 'unlisted' | 'public';
}

export interface DialectFeatureMeta {
  id: string;
  label: string;
  kind: 'core' | 'extension';
  summary: string;
}

export const CORE_DIALECT_FEATURES: readonly DialectFeatureMeta[] = [
  { id: 'pipes', label: 'Pipes (|>)', kind: 'core', summary: 'Pipeline operator chaining (x |> f |> g).' },
  { id: 'lambdas', label: 'Lambdas & Closures', kind: 'core', summary: 'Inline make/capture/ref/call lambda expressions.' },
  { id: 'classes', label: 'Kinds & Classes', kind: 'core', summary: 'kind, has, does, new, extends, and super OOP constructs.' },
  { id: 'canvas', label: '2D Canvas & Graphics', kind: 'core', summary: 'Drawing builtins such as canvas(), rect(), circle(), and turtle().' },
  { id: 'tomes', label: 'Tomes (Dictionaries)', kind: 'core', summary: 'Dictionary literals { k: v } and keys/values/entries helpers.' },
  { id: 'async', label: 'Async & Timers', kind: 'core', summary: 'async, await, emit, and sleep_ms concurrency/timing forms.' },
  { id: 'systems', label: 'Systems & Causal Primitives', kind: 'core', summary: 'Low-level bits_*, mem_*, and oce_* arena/causal primitives.' },
] as const;

export const OPTIONAL_DIALECT_FEATURES: readonly DialectFeatureMeta[] = [
  { id: 'operator-overloading', label: 'Operator Overloading', kind: 'extension', summary: 'Allows custom infix operators to overload symbolic forms.' },
  { id: 'pattern-guards', label: 'Pattern Guards', kind: 'extension', summary: 'Enables when guards inside structural match arms.' },
  { id: 'infix-macros', label: 'Infix Macros', kind: 'extension', summary: 'Deterministic rewrite rules for custom infix operator chains.' },
  { id: 'unit-suffixes', label: 'Numeric Unit Suffixes', kind: 'extension', summary: 'Allows deterministic unit suffixes on numbers (e.g. 10ms, 5px).' },
] as const;

export const KNOWN_CORE_FEATURE_IDS = new Set(CORE_DIALECT_FEATURES.map((f) => f.id));
export const KNOWN_OPTIONAL_FEATURE_IDS = new Set(OPTIONAL_DIALECT_FEATURES.map((f) => f.id));

export interface DialectSpec {
  specVersion: 1;
  meta: DialectMeta;
  names: DialectNames;
  synonyms: DialectSynonyms;
  style: DialectStyle;
  constructs: {
    functions: DialectConstructFn[];
    operators: DialectConstructOp[];
  };
  /** Core language features explicitly turned off in this dialect. */
  disabledFeatures?: string[];
  /** Optional non-standard capabilities enabled beyond base v1/v2. */
  enabledFeatures?: string[];
  /** Extension IDs, names, or addresses bundled into this dialect. */
  attachedExtensions?: string[];
  /** Library addresses (e.g. "@user/lib@1.0.0") or slugs bundled into this dialect. */
  attachedLibraries?: string[];
  /** Whole-line patterns, tried before the word mapping (often promoted from understander readings). */
  patterns?: DialectLinePattern[];
}

export const DEFAULT_STYLE: DialectStyle = {
  blockStyle: 'word',
  commentMarker: '#',
  stringQuote: '"',
  assignment: 'set-to',
  argSeparator: 'space',
};

export function emptyDialect(partial: Partial<DialectMeta> = {}): DialectSpec {
  return {
    specVersion: 1,
    meta: {
      name: partial.name ?? 'My sdev',
      slug: partial.slug ?? 'my-sdev',
      languages: partial.languages ?? ['en'],
      description: partial.description ?? '',
      version: partial.version ?? '1.0.0',
      extends: partial.extends ?? null,
      visibility: partial.visibility ?? 'private',
    },
    names: Object.fromEntries(CATALOG_WORDS.map((w) => [w, w])),
    synonyms: {},
    style: { ...DEFAULT_STYLE },
    constructs: { functions: [], operators: [] },
  };
}

function mergeUniqueLists(a?: string[], b?: string[]): string[] | undefined {
  const combined = Array.from(new Set([...(a ?? []), ...(b ?? [])].map((s) => s.trim()).filter(Boolean)));
  return combined.length > 0 ? combined : undefined;
}

/** Merge a child spec over the dialect it extends. */
export function inherit(base: DialectSpec, child: DialectSpec): DialectSpec {
  const disabledFeatures = mergeUniqueLists(base.disabledFeatures, child.disabledFeatures);
  const enabledFeatures = mergeUniqueLists(base.enabledFeatures, child.enabledFeatures);
  const attachedExtensions = mergeUniqueLists(base.attachedExtensions, child.attachedExtensions);
  const attachedLibraries = mergeUniqueLists(base.attachedLibraries, child.attachedLibraries);
  const patterns = [...(child.patterns ?? []), ...(base.patterns ?? [])];
  return {
    ...child,
    names: { ...base.names, ...child.names },
    synonyms: { ...base.synonyms, ...child.synonyms },
    style: { ...base.style, ...child.style },
    constructs: {
      functions: [...base.constructs.functions, ...child.constructs.functions],
      operators: [...base.constructs.operators, ...child.constructs.operators],
    },
    ...(disabledFeatures ? { disabledFeatures } : {}),
    ...(enabledFeatures ? { enabledFeatures } : {}),
    ...(attachedExtensions ? { attachedExtensions } : {}),
    ...(attachedLibraries ? { attachedLibraries } : {}),
    ...(patterns.length ? { patterns } : {}),
  };
}

export interface ValidationIssue {
  level: 'error' | 'warning';
  field: string;
  message: string;
}

const WORD_RE = /^[\p{L}\p{N}_][\p{L}\p{N}_]*$/u;
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;
const OP_RE = /^[^\p{L}\p{N}\s_"'#]{1,3}$/u;

/**
 * Publishing gate. A dialect that fails validation may be saved as a draft
 * but never published or compiled against.
 */
export function validateDialect(spec: DialectSpec): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!SLUG_RE.test(spec.meta.slug)) {
    issues.push({ level: 'error', field: 'meta.slug', message: 'Slug must be 2–40 lowercase letters, digits or dashes.' });
  }
  if (!spec.meta.name.trim()) {
    issues.push({ level: 'error', field: 'meta.name', message: 'Give the dialect a display name.' });
  }
  if (!/^\d+\.\d+\.\d+$/.test(spec.meta.version)) {
    issues.push({ level: 'error', field: 'meta.version', message: 'Version must look like 1.0.0.' });
  }

  // ---- names -------------------------------------------------------
  const seen = new Map<string, string>();
  for (const entry of CATALOG) {
    // A word a dialect does not mention keeps its canonical spelling (so
    // dialects made before a word joined the catalog stay valid).
    const word = spec.names[entry.word] ?? entry.word;
    if (!word.trim()) {
      issues.push({ level: 'error', field: `names.${entry.word}`, message: `"${entry.word}" has no word in this dialect.` });
      continue;
    }
    if (!WORD_RE.test(word)) {
      issues.push({ level: 'error', field: `names.${entry.word}`, message: `"${word}" is not a valid word — letters, digits and _ only, no spaces.` });
      continue;
    }
    const all = [word, ...(spec.synonyms[entry.word] ?? [])];
    for (const w of all) {
      if (!WORD_RE.test(w)) {
        issues.push({ level: 'error', field: `synonyms.${entry.word}`, message: `"${w}" is not a valid word.` });
        continue;
      }
      const owner = seen.get(w);
      if (owner && owner !== entry.word) {
        issues.push({ level: 'error', field: `names.${entry.word}`, message: `"${w}" is already used for "${owner}", so it cannot also mean "${entry.word}".` });
      } else {
        seen.set(w, entry.word);
      }
    }
  }

  // ---- style -------------------------------------------------------
  if (!spec.style.commentMarker || /[\p{L}\p{N}\s]/u.test(spec.style.commentMarker)) {
    issues.push({ level: 'error', field: 'style.commentMarker', message: 'Comment marker must be punctuation, e.g. # or //.' });
  }
  if (spec.style.blockStyle === 'braces' && seen.has('}')) {
    issues.push({ level: 'error', field: 'style.blockStyle', message: 'Brace style conflicts with a word named "}".' });
  }

  // ---- constructs --------------------------------------------------
  const fnNames = new Set<string>();
  for (const fn of spec.constructs.functions) {
    if (!WORD_RE.test(fn.name)) {
      issues.push({ level: 'error', field: `constructs.functions.${fn.name}`, message: `"${fn.name}" is not a valid function name.` });
    }
    if (seen.has(fn.name)) {
      issues.push({ level: 'error', field: `constructs.functions.${fn.name}`, message: `"${fn.name}" collides with the word for "${seen.get(fn.name)}".` });
    }
    if (fnNames.has(fn.name)) {
      issues.push({ level: 'error', field: `constructs.functions.${fn.name}`, message: `"${fn.name}" is declared twice.` });
    }
    fnNames.add(fn.name);
    if (!fn.source.trim()) {
      issues.push({ level: 'error', field: `constructs.functions.${fn.name}`, message: 'Function has no sdev body.' });
    }
  }

  const opSymbols = new Set<string>();
  for (const op of spec.constructs.operators) {
    if (!OP_RE.test(op.symbol)) {
      issues.push({ level: 'error', field: `constructs.operators.${op.symbol}`, message: `"${op.symbol}" must be 1–3 punctuation characters.` });
    }
    if (['+', '-', '*', '/', '%', '=', '<', '>', '(', ')', '[', ']', ',', '|>'].includes(op.symbol)) {
      issues.push({ level: 'error', field: `constructs.operators.${op.symbol}`, message: `"${op.symbol}" is already an sdev operator.` });
    }
    if (opSymbols.has(op.symbol)) {
      issues.push({ level: 'error', field: `constructs.operators.${op.symbol}`, message: `"${op.symbol}" is declared twice.` });
    }
    opSymbols.add(op.symbol);
    if (!fnNames.has(op.fn) && !CATALOG_BY_WORD[op.fn]) {
      issues.push({ level: 'warning', field: `constructs.operators.${op.symbol}`, message: `Desugars to "${op.fn}", which this dialect does not define.` });
    }
  }

  // ---- modular features & bundles ---------------------------------
  const disabledSet = new Set<string>();
  for (const raw of spec.disabledFeatures ?? []) {
    const id = raw.trim();
    if (!id || /\s/.test(id)) {
      issues.push({ level: 'error', field: 'disabledFeatures', message: `"${raw}" is not a valid feature id.` });
      continue;
    }
    disabledSet.add(id);
    if (!KNOWN_CORE_FEATURE_IDS.has(id)) {
      issues.push({ level: 'warning', field: `disabledFeatures.${id}`, message: `Unknown core feature "${id}".` });
    }
  }

  for (const raw of spec.enabledFeatures ?? []) {
    const id = raw.trim();
    if (!id || /\s/.test(id)) {
      issues.push({ level: 'error', field: 'enabledFeatures', message: `"${raw}" is not a valid feature id.` });
      continue;
    }
    if (disabledSet.has(id)) {
      issues.push({ level: 'error', field: `enabledFeatures.${id}`, message: `Feature "${id}" cannot be both disabled and enabled.` });
    }
    if (!KNOWN_OPTIONAL_FEATURE_IDS.has(id)) {
      issues.push({ level: 'warning', field: `enabledFeatures.${id}`, message: `Custom optional feature "${id}" is not part of the built-in catalog.` });
    }
  }

  for (const [field, items] of [
    ['attachedExtensions', spec.attachedExtensions],
    ['attachedLibraries', spec.attachedLibraries],
  ] as const) {
    for (const item of items ?? []) {
      if (!item.trim()) {
        issues.push({ level: 'error', field, message: 'Attached entry cannot be empty.' });
      }
    }
  }

  return issues;
}

export function isPublishable(spec: DialectSpec): boolean {
  return validateDialect(spec).every((i) => i.level !== 'error');
}

/** The sdev prelude a dialect contributes ahead of user code. */
export function preludeSource(spec: DialectSpec): string {
  const parts: string[] = [];
  const libs = (spec.attachedLibraries ?? []).map((s) => s.trim()).filter(Boolean);
  if (libs.length > 0) {
    const uses = libs.map((lib) =>
      lib.startsWith('@') || lib.endsWith('.sdev') || lib.includes('/')
        ? `use "${lib}"`
        : `# attached library: ${lib}`,
    );
    parts.push(uses.join('\n'));
  }
  if (spec.constructs.functions.length > 0) {
    parts.push(spec.constructs.functions.map((f) => f.source.trim()).join('\n\n'));
  }
  return parts.length > 0 ? parts.join('\n\n') + '\n' : '';
}
