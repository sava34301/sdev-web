/**
 * The canonicalizer.
 *
 * Forward:  dialect source  ->  canonical sdev v2 source (what the untouched
 *           self-hosted lexer/parser/codegen compiles).
 * Reverse:  canonical source -> any dialect's surface.
 *
 * Both directions are driven by the same spec, which is what makes
 * translation between two dialects lossless: reverse(forward(x)).
 *
 * Comments and string contents are never rewritten.
 */
import type { DialectSpec } from './spec';
import { DEFAULT_STYLE, preludeSource } from './spec';
import { applyLinePatterns, compiledPatterns } from './patterns';
import { CATALOG_WORDS } from './catalog';
import { getDialectRunner } from './dialect-runner';
import { extractDialectDirective } from './sdev-format';
import { isSignatureStale, readSignature, stripSignature, writeSignature } from './signature';

type Seg = { kind: 'code' | 'string' | 'comment'; text: string };

function splitLine(line: string, commentMarker: string): Seg[] {
  const raw = getDialectRunner().call('dialect_split_line', line, commentMarker) as Array<['code' | 'string' | 'comment', string]>;
  return raw.map(([kind, text]) => ({ kind, text }));
}

function mapWords(code: string, dict: Map<string, string>): string {
  const dictObj: Record<string, string> = {};
  for (const [k, v] of dict) dictObj[k] = v;
  return getDialectRunner().callStr('dialect_map_words', code, dictObj);
}

function forwardDict(spec: DialectSpec): Map<string, string> {
  const dict = new Map<string, string>();
  for (const canonical of CATALOG_WORDS) {
    const word = spec.names[canonical] ?? canonical;
    dict.set(word, canonical);
    for (const syn of spec.synonyms[canonical] ?? []) dict.set(syn, canonical);
  }
  return dict;
}

function reverseDict(spec: DialectSpec): Map<string, string> {
  const dict = new Map<string, string>();
  for (const canonical of CATALOG_WORDS) {
    const word = spec.names[canonical] ?? canonical;
    if (word !== canonical) dict.set(canonical, word);
  }
  return dict;
}

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `a <sym> b` -> `fn(a, b)` for user-declared operators. */
function desugarOperators(code: string, spec: DialectSpec): string {
  let out = code;
  const ops = [...spec.constructs.operators].sort((a, b) => b.symbol.length - a.symbol.length);
  const atom = String.raw`(?:[\p{L}\p{N}_]+(?:\([^()]*\))?|"[^"]*")`;
  for (const op of ops) {
    const re = new RegExp(`(${atom})\\s*${escapeRe(op.symbol)}\\s*(${atom})`, 'gu');
    for (let pass = 0; pass < 8; pass++) {
      const next = out.replace(re, (_m, a, b) => `${op.fn}(${a}, ${b})`);
      if (next === out) break;
      out = next;
    }
  }
  return out;
}

function rewriteAssignmentForward(code: string, spec: DialectSpec): string {
  const form = spec.style.assignment;
  if (form === 'equals') {
    return code.replace(
      /^(\s*)([\p{L}\p{N}_]+)\s*=\s*(?!=)(.+)$/u,
      (_m, ws, name, rhs) => `${ws}set ${name} to ${rhs}`,
    );
  }
  if (form === 'arrow') {
    return code.replace(
      /^(\s*)(.+?)\s*->\s*([\p{L}\p{N}_]+)\s*$/u,
      (_m, ws, rhs, name) => `${ws}set ${name} to ${rhs}`,
    );
  }
  return code;
}

function rewriteAssignmentReverse(code: string, spec: DialectSpec): string {
  const form = spec.style.assignment;
  const m = code.match(/^(\s*)set\s+([\p{L}\p{N}_]+)\s+to\s+(.+)$/u);
  if (!m) return code;
  const [, ws, name, rhs] = m;
  if (form === 'equals') return `${ws}${name} = ${rhs}`;
  if (form === 'arrow') return `${ws}${rhs} -> ${name}`;
  return code;
}

export interface DialectFeatureDiagnostic {
  feature: string;
  line: number;
  construct: string;
  message: string;
}

export interface CanonicalizeOptions {
  withPrelude?: boolean;
  /** When true, throw a deterministic Error if any disabled feature construct is encountered. */
  strict?: boolean;
}

export interface CanonicalizeResult {
  source: string;
  /** the dialect prelude prepended, if any */
  prelude: string;
  /** deterministic diagnostics reported when disabledFeatures are matched */
  diagnostics?: DialectFeatureDiagnostic[];
}

const PLACEHOLDER = '\u0000';

/** Replace strings with placeholders so line-level rules never touch literals. */
function mask(segs: Seg[]): { line: string; strings: string[]; comment: string | null } {
  const strings: string[] = [];
  let comment: string | null = null;
  let line = '';
  for (const seg of segs) {
    if (seg.kind === 'string') {
      line += `${PLACEHOLDER}${strings.length}${PLACEHOLDER}`;
      strings.push(seg.text);
    } else if (seg.kind === 'comment') {
      comment = seg.text;
    } else {
      line += seg.text;
    }
  }
  return { line, strings, comment };
}

function unmask(line: string, strings: string[]): string {
  return line.replace(/\u0000(\d+)\u0000/g, (_m, i) => strings[Number(i)]);
}

/**
 * Canonical sdev also writes comments as `// …` (and whole-line `# …`). A
 * dialect with its own comment marker must still read those as comments —
 * otherwise a file header such as `// main.sdev` reaches the v2 compiler,
 * which only knows `#`, as code. Returns the code part and the comment text
 * (without its marker), or null when the masked line has no such comment.
 */
function splitForeignComment(
  maskedLine: string,
  strings: string[],
  marker: string,
  spec: DialectSpec | null,
): { code: string; body: string } | null {
  const opSymbols = spec?.constructs.operators.map((op) => op.symbol) ?? [];
  if (marker !== '//' && !opSymbols.some((s) => s.includes('//'))) {
    const at = maskedLine.indexOf('//');
    if (at >= 0) return { code: maskedLine.slice(0, at), body: unmask(maskedLine.slice(at + 2), strings) };
  }
  if (marker !== '#' && !opSymbols.some((s) => s.startsWith('#'))) {
    const m = maskedLine.match(/^(\s*)#(?!!)(.*)$/s);
    if (m) return { code: m[1], body: unmask(m[2], strings) };
  }
  return null;
}

const BLOCK_OPENERS = /^\s*(if|else|for|while|to|kind|does|attempt|rescue|make)\b/;

interface FeatureRule {
  match: (maskedCode: string, unmaskedCode: string) => string | null;
}

const FEATURE_RULES: Record<string, FeatureRule> = {
  pipes: {
    match: (masked) => masked.match(/\|>/)?.[0] ?? null,
  },
  lambdas: {
    match: (masked) => masked.match(/\b(make|capture|ref|call)\b|=>|->/)?.[0] ?? null,
  },
  classes: {
    match: (masked) => masked.match(/\b(kind|has|does|new|extends|super|essence)\b|\bself\s*\./)?.[0]?.trim() ?? null,
  },
  canvas: {
    match: (masked) =>
      masked.match(
        /\b(canvas|canvas_create|clear|background|fill|noFill|stroke|noStroke|rect|circle|ellipse|arc|line|point|triangle|polygon|star|heart|beginPath|closePath|moveTo|lineTo|bezierTo|quadraticTo|fillPath|strokePath|createSprite|drawSprite|moveSprite|turtle|forward|backward|pencolor|penwidth|gfx_[a-z0-9_]+)\s*\(/,
      )?.[1] ?? null,
  },
  tomes: {
    match: (masked) =>
      masked.match(/\{\s*\}|\{[^}\n]*:[^}\n]*\}|\b(keys|values|entries|fromEntries|inscriptions|contents|merge)\s*\(/)?.[0] ??
      null,
  },
  async: {
    match: (masked) => masked.match(/\b(async|await|emit|delegate)\b|\bsleep_ms\s*\(/)?.[0] ?? null,
  },
  systems: {
    match: (masked, unmasked) =>
      masked.match(/\b((?:bits|mem|oce)_[a-z0-9_]+)\s*\(/)?.[1] ??
      unmasked.match(/\buse\s+["'][^"']*\/(?:bits|mem|oce)\.sdev["']/i)?.[0] ??
      null,
  },
};

function detectDisabledOnLine(
  maskedCode: string,
  unmaskedCode: string,
  disabled: Set<string>,
  spec: DialectSpec,
  lineNumber: number,
): DialectFeatureDiagnostic[] {
  if (disabled.size === 0) return [];
  const found: DialectFeatureDiagnostic[] = [];
  for (const feature of disabled) {
    const rule = FEATURE_RULES[feature];
    if (!rule) continue;
    const construct = rule.match(maskedCode, unmaskedCode);
    if (construct) {
      found.push({
        feature,
        line: lineNumber,
        construct,
        message: `Feature "${feature}" is disabled in dialect "${spec.meta.name}" (found "${construct}" on line ${lineNumber}).`,
      });
    }
  }
  return found;
}

/** Deterministically check canonical sdev v2 source against a dialect's disabledFeatures. */
export function checkDisabledFeatures(canonicalSource: string, spec: DialectSpec): DialectFeatureDiagnostic[] {
  const disabled = new Set((spec.disabledFeatures ?? []).map((s) => s.trim()).filter(Boolean));
  if (disabled.size === 0) return [];
  const diagnostics: DialectFeatureDiagnostic[] = [];
  canonicalSource.split('\n').forEach((raw, idx) => {
    const { line, strings } = mask(splitLine(raw, '#'));
    const unmasked = unmask(line, strings);
    diagnostics.push(...detectDisabledOnLine(line, unmasked, disabled, spec, idx + 1));
  });
  return diagnostics;
}

function rewriteUnitSuffixes(code: string): string {
  return code.replace(
    /(^|[^\p{L}\p{N}_])(\d+(?:\.\d+)?)(ms|px|rem|em|deg|rad|hz|kg|km|cm|mm|mb|kb)\b/gu,
    '$1$2',
  );
}

/** dialect surface -> canonical sdev v2. */
export function canonicalize(source: string, spec: DialectSpec, opts: CanonicalizeOptions = {}): CanonicalizeResult {
  const marker = spec.style.commentMarker || DEFAULT_STYLE.commentMarker;
  const dict = forwardDict(spec);
  const braces = spec.style.blockStyle === 'braces';
  const disabled = new Set((spec.disabledFeatures ?? []).map((s) => s.trim()).filter(Boolean));
  const unitSuffixes = Boolean(spec.enabledFeatures?.includes('unit-suffixes'));
  const diagnostics: DialectFeatureDiagnostic[] = [];

  const patterns = compiledPatterns(spec.patterns);
  const lines = source.split('\n').map((raw, idx) => {
    const segs = splitLine(raw, marker);
    if (patterns.length) {
      // A whole-line pattern gives canonical sdev directly (no word mapping after it).
      const code = segs.filter((s) => s.kind !== 'comment').map((s) => s.text).join('');
      const hit = applyLinePatterns(code, patterns);
      if (hit !== null) {
        const comment = segs.find((s) => s.kind === 'comment');
        const indent = /^\s*/.exec(raw)![0];
        return `${indent}${hit}${comment ? ` #${comment.text.slice(marker.length)}` : ''}`.replace(/\s+$/, '');
      }
    }
    const masked = mask(segs);
    const { strings } = masked;
    let line = masked.line;
    let commentBody = masked.comment === null ? null : masked.comment.slice(marker.length);
    const foreign = splitForeignComment(line, strings, marker, spec);
    if (foreign) {
      line = foreign.code;
      commentBody = foreign.body + (masked.comment ?? '');
    }
    let code = mapWords(line, dict);
    if (unitSuffixes) code = rewriteUnitSuffixes(code);
    if (spec.constructs.operators.length) code = desugarOperators(code, spec);
    if (braces) {
      // A branch changes the current block; it does not close the whole if.
      code = code.replace(/^(\s*)\}\s*(else|rescue)\b/, '$1$2');
      code = code.replace(/\s*\{\s*$/, '').replace(/^(\s*)\}\s*$/, '$1end');
    }
    code = rewriteAssignmentForward(code, spec);
    const unmaskedCode = unmask(code, strings);
    const lineDiags = detectDisabledOnLine(code, unmaskedCode, disabled, spec, idx + 1);
    if (lineDiags.length > 0) diagnostics.push(...lineDiags);

    let canonicalComment = commentBody === null ? '' : '#' + commentBody;
    if (lineDiags.length > 0 && !opts.strict) {
      const tag = lineDiags.map((d) => `[dialect-disabled:${d.feature}] ${d.construct} is disabled`).join('; ');
      canonicalComment = canonicalComment ? `${canonicalComment} ; ${tag}` : ` # ${tag}`;
    }
    return (unmaskedCode + canonicalComment).replace(/\s+$/, '');
  });

  if (opts.strict && diagnostics.length > 0) {
    throw new Error(diagnostics.map((d) => d.message).join(' '));
  }

  const prelude = opts.withPrelude === false ? '' : preludeSource(spec);
  const body = lines.join('\n');
  return {
    source: prelude ? `${prelude}\n${body}` : body,
    prelude,
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
  };
}

/** canonical sdev v2 -> a dialect's surface. */
export function dialectize(source: string, spec: DialectSpec): string {
  const marker = spec.style.commentMarker || DEFAULT_STYLE.commentMarker;
  const dict = reverseDict(spec);
  const braces = spec.style.blockStyle === 'braces';

  return source
    .split('\n')
    .map((raw) => {
      const masked = mask(splitLine(raw, '#'));
      const { strings } = masked;
      let line = masked.line;
      let commentBody = masked.comment === null ? null : masked.comment.slice(1);
      const foreign = splitForeignComment(line, strings, '#', null);
      if (foreign) {
        line = foreign.code;
        commentBody = foreign.body + (masked.comment ?? '');
      }
      let code = rewriteAssignmentReverse(line, spec);
      if (braces) {
        if (/^\s*end\s*$/.test(code)) code = code.replace(/^(\s*)end\s*$/, '$1}');
        else if (BLOCK_OPENERS.test(code)) code = `${code.replace(/\s+$/, '')} {`;
      }
      code = mapWords(code, dict);
      const dialectComment = commentBody === null ? '' : marker + commentBody;
      return (unmask(code, strings) + dialectComment).replace(/\s+$/, '');
    })
    .join('\n');
}

/** Translate straight from one dialect to another. */
export function translateDialect(source: string, from: DialectSpec, to: DialectSpec): string {
  return dialectize(canonicalize(source, from, { withPrelude: false }).source, to);
}

/** Normalize `@user/slug@1.0.0` or `slug` into the bare dialect slug. */
export function normalizeDialectRef(ref: string | null | undefined): string | null {
  if (!ref) return null;
  let cleaned = ref.trim().replace(/^\.\//, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('@')) {
    const slash = cleaned.indexOf('/');
    if (slash > 0) cleaned = cleaned.slice(slash + 1);
    const at = cleaned.indexOf('@');
    if (at > 0) cleaned = cleaned.slice(0, at);
  }
  return cleaned || null;
}

/**
 * Deterministically identify which candidate dialect a source snippet is
 * written in, ignoring comments and string literals. Returns `null` when
 * the source already looks like canonical sdev.
 */
export function detectSourceDialect(source: string, candidates: DialectSpec[]): DialectSpec | null {
  if (!candidates.length || !source.trim()) return null;
  const stripped = stripSignature(source);
  const directive = extractDialectDirective(stripped);
  const body = directive ? directive.stripped : stripped;

  if (directive) {
    const norm = normalizeDialectRef(directive.target);
    const directMatch = candidates.find(
      (c) => c.meta.slug === directive.target || (norm !== null && c.meta.slug === norm),
    );
    if (directMatch) return directMatch;
  }

  let best: DialectSpec | null = null;
  let bestScore = 0;

  for (const spec of candidates) {
    const marker = spec.style.commentMarker || DEFAULT_STYLE.commentMarker;
    const customWords = new Set<string>();
    const overriddenCanon = new Set<string>();
    for (const canonical of CATALOG_WORDS) {
      const mapped = spec.names[canonical] ?? canonical;
      if (mapped !== canonical) {
        customWords.add(mapped);
        overriddenCanon.add(canonical);
      }
      for (const syn of spec.synonyms[canonical] ?? []) {
        if (syn && syn !== canonical) customWords.add(syn);
      }
    }

    let score = 0;
    let uniqueHits = 0;
    let styleHits = 0;

    for (const raw of body.split('\n')) {
      if (marker !== '#' && raw.trimStart().startsWith(marker)) {
        score += 2;
        styleHits++;
      }
      const { line } = mask(splitLine(raw, marker));
      if (spec.style.assignment === 'arrow' && /->/.test(line)) {
        score += 2;
        styleHits++;
      }
      const words = line.match(/[\p{L}\p{N}_]+/gu) ?? [];
      for (const w of words) {
        if (customWords.has(w)) {
          score += 3;
          uniqueHits++;
        } else if (overriddenCanon.has(w)) {
          score -= 1;
        }
      }
    }

    if ((uniqueHits > 0 || styleHits > 0) && score > bestScore) {
      bestScore = score;
      best = spec;
    }
  }

  return best;
}

export interface AdaptDialectOptions {
  /** Explicit source dialect (`undefined` triggers signature / directive / surface detection). */
  fromDialect?: DialectSpec | null;
  /** Target dialect to adapt into (`null` adapts to canonical sdev v2). */
  toDialect: DialectSpec | null;
  /** Optional resolver by slug or `@user/slug` address. */
  findDialect?: (slugOrAddress: string) => DialectSpec | null;
  /** Candidate dialects for deterministic detection when source has no signature. */
  candidateDialects?: DialectSpec[];
  /** Re-stamp `#⟨sdev⟩` signature when the input carried one (default: false). */
  preserveSignature?: boolean;
  /**
   * Canonical sdev the code understander already produced for this exact body
   * (syntax-free files). Used when the source is neither a known dialect nor a
   * fresh signed translation, so a file written without any syntax still
   * adapts — the text itself is not canonical and dialectizing it changes nothing.
   */
  understoodCanonical?: string | null;
}

export type AdaptationStrategy =
  | 'signature-translated'
  | 'dialect-spec'
  | 'canonical-passthrough'
  | 'understood'
  | 'noop-same-dialect';

export interface AdaptDialectResult {
  /** Source text adapted for the target dialect (or canonical v2 when `toDialect` is null). */
  adapted: string;
  /** Intermediate canonical sdev v2 representation. */
  canonical: string;
  /** Origin dialect slug (`null` if canonical sdev). */
  sourceDialect: string | null;
  /** Target dialect slug (`null` if canonical sdev). */
  targetDialect: string | null;
  /** Which deterministic path produced the canonical intermediate. */
  strategy: AdaptationStrategy;
  /** True when `adapted` differs from the stripped input body. */
  changed: boolean;
  /** Target dialect disabled-feature diagnostics, if any. */
  diagnostics?: DialectFeatureDiagnostic[];
  /** Non-fatal notice (e.g., origin dialect not installed and no signature translation). */
  warning?: string;
}

/**
 * Adapt source code from Dialect A (or a `#⟨sdev⟩`-signed file carrying a
 * `translated` payload) into Dialect B:
 *   Dialect A / signature -> canonical sdev v2 -> Dialect B.
 * 100% deterministic — zero AI calls.
 */
export function adaptDialectSource(rawSource: string, opts: AdaptDialectOptions): AdaptDialectResult {
  const sig = readSignature(rawSource);
  const stale = sig ? isSignatureStale(rawSource) : false;
  const bodyWithoutSig = stripSignature(rawSource);
  const directive = extractDialectDirective(bodyWithoutSig);
  const cleanBody = directive ? directive.stripped : bodyWithoutSig;

  const lookup = (ref: string | null | undefined): DialectSpec | null => {
    if (!ref) return null;
    const direct = opts.findDialect?.(ref);
    if (direct) return direct;
    const norm = normalizeDialectRef(ref);
    if (norm) {
      const byNorm = opts.findDialect?.(norm);
      if (byNorm) return byNorm;
      const cand = opts.candidateDialects?.find((d) => d.meta.slug === norm || d.meta.slug === ref);
      if (cand) return cand;
    }
    return null;
  };

  let fromSpec: DialectSpec | null = opts.fromDialect ?? null;
  if (!fromSpec && directive) fromSpec = lookup(directive.target);
  if (!fromSpec && sig?.dialect) fromSpec = lookup(sig.dialect);
  if (!fromSpec && opts.fromDialect === undefined && !sig?.dialect && !directive) {
    fromSpec = detectSourceDialect(cleanBody, opts.candidateDialects ?? []);
  }

  const sourceDialect =
    fromSpec?.meta.slug ??
    normalizeDialectRef(directive?.target) ??
    normalizeDialectRef(sig?.dialect) ??
    null;
  const targetDialect = opts.toDialect?.meta.slug ?? null;

  if (sourceDialect !== null && sourceDialect === targetDialect) {
    const canonical = fromSpec
      ? canonicalize(cleanBody, fromSpec, { withPrelude: false }).source
      : sig?.translated && !stale
        ? sig.translated
        : cleanBody;
    const diagnostics = opts.toDialect ? checkDisabledFeatures(canonical, opts.toDialect) : [];
    const adapted = opts.preserveSignature && sig ? rawSource : cleanBody;
    return {
      adapted,
      canonical,
      sourceDialect,
      targetDialect,
      strategy: 'noop-same-dialect',
      changed: false,
      ...(diagnostics.length > 0 ? { diagnostics } : {}),
    };
  }

  let canonical: string;
  let strategy: AdaptationStrategy;
  let warning: string | undefined;

  if (fromSpec) {
    canonical = canonicalize(cleanBody, fromSpec, { withPrelude: false }).source;
    strategy = 'dialect-spec';
  } else if (sig?.translated && !stale) {
    canonical = sig.translated;
    strategy = 'signature-translated';
  } else if (opts.understoodCanonical && opts.understoodCanonical.trim()) {
    canonical = opts.understoodCanonical;
    strategy = 'understood';
  } else {
    canonical = cleanBody;
    strategy = 'canonical-passthrough';
    if (sig?.dialect || directive?.target) {
      warning = `Dialect "${sig?.dialect ?? directive?.target}" is not installed locally and no fresh canonical translation payload was embedded.`;
    } else if (sig?.translated && stale) {
      warning = 'Embedded #⟨sdev⟩ signature translation is stale and the origin dialect is not installed.';
    }
  }

  const adaptedBody = opts.toDialect ? dialectize(canonical, opts.toDialect) : canonical;
  const diagnostics = opts.toDialect ? checkDisabledFeatures(canonical, opts.toDialect) : [];

  const adapted =
    opts.preserveSignature && sig
      ? writeSignature(adaptedBody, {
          rt: sig.rt,
          dialect: opts.toDialect ? opts.toDialect.meta.slug : null,
          dialectVersion: opts.toDialect ? opts.toDialect.meta.version : null,
          libs: sig.libs ?? [],
          origin: sourceDialect,
          translated: opts.toDialect && adaptedBody !== canonical ? canonical : undefined,
          brain: sig.brain ?? null,
          lang: sig.lang ?? null,
        })
      : adaptedBody;

  return {
    adapted,
    canonical,
    sourceDialect,
    targetDialect,
    strategy,
    changed: adapted !== cleanBody,
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
    ...(warning ? { warning } : {}),
  };
}

