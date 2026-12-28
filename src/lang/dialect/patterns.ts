/**
 * Whole-line dialect patterns (`DialectSpec.patterns`): `make $a equal $b`
 * → `set $a to $b`. Slots match any text; literal words must match exactly
 * (case-insensitive), spacing is free around punctuation. Patterns are how a
 * reading the understander learned becomes part of a dialect
 * (`src/lang/agent/promote.ts`), so the file then runs without the AI.
 */
import type { DialectLinePattern } from './spec';

export interface CompiledLinePattern {
  rule: DialectLinePattern;
  re: RegExp;
  slots: string[];
}

const SLOT = /\$([A-Za-z_][A-Za-z0-9_]*)/g;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD = /[\p{L}\p{N}_]/u;

function literalRe(text: string, before: string, after: string): string {
  let out = '';
  const pieces = text.split(/(\s+)/);
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p) continue;
    if (/^\s+$/.test(p)) {
      const l = pieces[i - 1]?.slice(-1) ?? before;
      const r = pieces[i + 1]?.[0] ?? after;
      out += WORD.test(l) && WORD.test(r) ? '\\s+' : '\\s*';
    } else out += escapeRe(p);
  }
  return out;
}

export function compileLinePattern(rule: DialectLinePattern): CompiledLinePattern | null {
  const pattern = rule.pattern.trim();
  if (!pattern || !rule.template.trim()) return null;
  const slots: string[] = [];
  let re = '^';
  let last = 0;
  for (const m of pattern.matchAll(SLOT)) {
    const lit = pattern.slice(last, m.index);
    re += literalRe(lit, '', '$');
    if (lit && WORD.test(lit.slice(-1))) re += '\\b';
    if (slots.includes(m[1])) re += `\\k<${m[1]}>`;
    else { slots.push(m[1]); re += `(?<${m[1]}>.+?)`; }
    last = m.index! + m[0].length;
  }
  const tail = pattern.slice(last);
  if (tail && WORD.test(tail[0]) && last > 0) re += '\\b';
  re += literalRe(tail, last > 0 ? '$' : '', '') + '$';
  if (!slots.length && !pattern) return null;
  try {
    return { rule, re: new RegExp(re, 'iu'), slots };
  } catch {
    return null;
  }
}

/** The canonical line for `code` (trimmed, no comment), or null when no pattern matches. */
export function applyLinePatterns(code: string, compiled: CompiledLinePattern[]): string | null {
  const text = code.trim();
  if (!text) return null;
  for (const c of compiled) {
    const m = c.re.exec(text);
    if (!m) continue;
    const groups = m.groups ?? {};
    return c.rule.template.replace(SLOT, (all, name: string) => (name in groups ? groups[name].trim() : all));
  }
  return null;
}

const cache = new WeakMap<DialectLinePattern[], CompiledLinePattern[]>();

export function compiledPatterns(rules: DialectLinePattern[] | undefined): CompiledLinePattern[] {
  if (!rules?.length) return [];
  let c = cache.get(rules);
  if (!c) {
    c = rules.map(compileLinePattern).filter((x): x is CompiledLinePattern => x !== null);
    cache.set(rules, c);
  }
  return c;
}
