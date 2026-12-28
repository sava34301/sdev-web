/**
 * Thin bridge to `memory_promote_words` in `lang/agent/memory.sdev`.
 */
import { emptyDialect, type DialectSpec } from '@/lang/dialect/spec';
import { slugify } from '@/lib/utils';
import { CANONICAL, type Intent } from './vocabulary';
import { memoryWordMap, type AgentMemory } from './memory';
import type { UnderstandResult } from './types';
import { sdevPromoteLines, sdevPromoteWords } from './sdev-engine';
import { canonicalize } from '@/lang/dialect/canonicalize';
import type { DialectLinePattern } from '@/lang/dialect/spec';

export interface PromoteOptions {
  name?: string;
  slug?: string;
  /** words the agent used while understanding this session */
  used?: Record<string, Intent>;
  memory?: AgentMemory;
  /** rename the canonical word instead of only accepting a synonym */
  rename?: boolean;
}

export function promoteToDialect(opts: PromoteOptions = {}): DialectSpec {
  const name = opts.name ?? 'My way of writing';
  const spec = emptyDialect({ name, slug: opts.slug ?? slugify(name), description: 'Learned by the understanding agent.' });
  const pairs: [string, string][] = [
    ...Object.entries(opts.used ?? {}).map(([w, i]) => [w, i] as [string, string]),
    ...(opts.memory ? [...memoryWordMap(opts.memory)] : []).map(([w, i]) => [w, i] as [string, string]),
  ];
  const promoted = sdevPromoteWords(pairs, CANONICAL, Boolean(opts.rename));
  if (promoted) {
    Object.assign(spec.synonyms, promoted.synonyms);
    if (opts.rename) Object.assign(spec.names, promoted.names);
  }
  return spec;
}

/** Convenience: promote straight from a run of the agent. */
export function promoteFromResult(result: UnderstandResult, opts: PromoteOptions = {}): DialectSpec {
  return promoteToDialect({ ...opts, used: { ...result.learned, ...(opts.used ?? {}) } });
}

// ─── Readings become dialect rules (whole-line patterns) ─────────────────

export interface LinePromotionOptions {
  memory?: AgentMemory;
  /** the user's file and the canonical sdev the understander read it as */
  file?: string;
  canonical?: string;
  /** the dialect the rules join (default: an empty one) */
  base?: DialectSpec;
  /** a pattern must have been seen this many times (default 2) */
  minHits?: number;
}

export interface PromotedPattern extends DialectLinePattern {
  hits: number;
  example: string;
  exampleCanonical: string;
}

export interface LinePromotion {
  /** rules that reproduce every reading they came from */
  patterns: PromotedPattern[];
  /** rules dropped, with why */
  rejected: { pattern: string; why: string }[];
  /** the base dialect with the rules added */
  spec: DialectSpec;
  /** when a file was given: does the dialect alone turn it into the same canonical sdev? */
  reproduces: boolean | null;
  /** file lines the dialect still reads differently from the understander (1-based) */
  differences: { line: number; dialect: string; understood: string }[];
}

const sameCode = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
const codeLines = (s: string) => s.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim() && !/^#!sdev\b/.test(l.trim()));

/**
 * Turn the understander's line readings into dialect patterns: from memory
 * (`memory.lines`, AI rewrites with their hit counts) and from one file and
 * its reading. Generalising is `memory_promote_lines` in memory.sdev; here
 * each rule is checked to reproduce its own readings, and the whole file is
 * checked to canonicalize to the same source as the understander's reading.
 */
export function promoteLines(opts: LinePromotionOptions = {}): LinePromotion {
  const entries = new Map<string, [string, string, number]>();
  for (const [orig, v] of Object.entries(opts.memory?.lines ?? {})) entries.set(orig.trim(), [orig.trim(), v.canonical.trim(), v.hits]);
  if (opts.file && opts.canonical) {
    const a = opts.file.split('\n');
    const b = opts.canonical.split('\n').filter((l) => !/^#!sdev\b/.test(l.trim()));
    if (a.length === b.length) {
      a.forEach((orig, i) => {
        const key = orig.trim();
        if (key && !sameCode(key, b[i]) && !entries.has(key)) entries.set(key, [key, b[i].trim(), 1]);
      });
    }
  }
  const base = opts.base ?? emptyDialect({ name: 'My way of writing', slug: 'my-way-of-writing', description: 'Learned by the understanding agent.' });
  const rows = sdevPromoteLines([...entries.values()], opts.minHits ?? 2) ?? [];
  const patterns: PromotedPattern[] = [];
  const rejected: LinePromotion['rejected'] = [];
  for (const [pattern, template, hits, example, exampleCanonical] of rows) {
    if ((base.patterns ?? []).some((p) => p.pattern === pattern)) continue;
    const rule = { pattern, template, about: `learned from "${example}"` };
    const trial = { ...base, patterns: [rule] };
    // every reading the rule came from must come out the same
    const bad = [...entries.values()].find(([orig, canon]) => {
      const out = canonicalize(orig, trial, { withPrelude: false }).source;
      return out.trim() !== orig.trim() && !sameCode(out, canon);
    });
    if (bad) rejected.push({ pattern, why: `reads "${bad[0]}" as something other than "${bad[1]}"` });
    else patterns.push({ ...rule, hits, example, exampleCanonical });
  }
  const spec: DialectSpec = { ...base, patterns: [...(base.patterns ?? []), ...patterns.map(({ pattern, template, about }) => ({ pattern, template, about }))] };
  let reproduces: boolean | null = null;
  const differences: LinePromotion['differences'] = [];
  if (opts.file && opts.canonical) {
    const got = codeLines(canonicalize(opts.file, spec, { withPrelude: false }).source);
    const want = codeLines(opts.canonical);
    for (let i = 0; i < Math.max(got.length, want.length); i++) {
      if (!sameCode(got[i] ?? '', want[i] ?? '')) differences.push({ line: i + 1, dialect: got[i] ?? '', understood: want[i] ?? '' });
    }
    reproduces = differences.length === 0;
  }
  return { patterns, rejected, spec, reproduces, differences };
}
