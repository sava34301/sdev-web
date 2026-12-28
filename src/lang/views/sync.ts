/**
 * One program, every view: text, personal dialect and the visual (block) view
 * all read and write the same canonical sdev v2.
 *
 *   canonical ──dialectize──▶ dialect text ──(edit)──▶ fromDialectEdit ──▶ canonical
 *   canonical ──readBlocks──▶ blocks       ──(edit)──▶ printBlocks     ──▶ canonical
 *
 * An edit in any view produces new canonical text; the other views are
 * re-derived from it. Lines the edit did not touch keep their canonical text
 * byte for byte (a dialect may not round-trip spacing or comments exactly, so
 * untouched lines are never re-translated).
 */

import { canonicalize, dialectize } from '@/lang/dialect/canonicalize';
import type { DialectSpec } from '@/lang/dialect/spec';
import { printBlocks, readBlocks, type BlockDoc } from './blocks';

/** The program as a dialect's surface (line for line with the canonical text). */
export function dialectView(canonical: string, spec: DialectSpec): string {
  return dialectize(canonical, spec);
}

/**
 * Longest common subsequence of two line lists, as pairs [i, j] of equal lines.
 * Lines that match at both ends are paired first so typical edits stay cheap.
 */
export function alignLines(a: string[], b: string[]): [number, number][] {
  const pairs: [number, number][] = [];
  let lo = 0;
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) { pairs.push([lo, lo]); lo++; }
  let ea = a.length, eb = b.length;
  const tail: [number, number][] = [];
  while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) { ea--; eb--; tail.unshift([ea, eb]); }
  const n = ea - lo, m = eb - lo;
  if (n > 0 && m > 0) {
    if (n * m > 4_000_000) {
      // Too large to align exactly: treat the middle as changed.
    } else {
      const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          dp[i][j] = a[lo + i] === b[lo + j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (a[lo + i] === b[lo + j]) { pairs.push([lo + i, lo + j]); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
        else j++;
      }
    }
  }
  return pairs.concat(tail);
}

/**
 * The canonical program after an edit in the dialect view. Lines whose
 * dialect text is unchanged keep their previous canonical text exactly;
 * new or changed lines are translated with the dialect.
 */
export function fromDialectEdit(previousCanonical: string, editedDialect: string, spec: DialectSpec): string {
  const before = dialectView(previousCanonical, spec);
  if (editedDialect === before) return previousCanonical;
  const oldCanon = previousCanonical.split('\n');
  const oldDia = before.split('\n');
  const newDia = editedDialect.split('\n');
  const translated = canonicalize(editedDialect, spec, { withPrelude: false }).source.split('\n');
  const keep = new Map<number, number>();
  for (const [i, j] of alignLines(oldDia, newDia)) keep.set(j, i);
  return newDia.map((_, j) => (keep.has(j) ? oldCanon[keep.get(j)!] : translated[j])).join('\n');
}

/** The program as blocks for a visual view. */
export function blocksView(canonical: string): BlockDoc {
  return readBlocks(canonical);
}

/** The canonical program after an edit in the visual view. */
export function fromBlocksEdit(doc: BlockDoc): string {
  return printBlocks(doc);
}

export type ViewKind = 'text' | 'dialect' | 'blocks';

/** Every view of one program, derived from its canonical text. */
export interface ProgramViews {
  canonical: string;
  dialect: string | null;
  blocks: BlockDoc;
}

export function allViews(canonical: string, spec: DialectSpec | null): ProgramViews {
  return {
    canonical,
    dialect: spec ? dialectView(canonical, spec) : null,
    blocks: blocksView(canonical),
  };
}
