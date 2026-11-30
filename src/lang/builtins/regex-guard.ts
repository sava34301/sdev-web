// Guards against regex patterns that can freeze the browser tab (catastrophic backtracking).
// Bounds pattern and text length and rejects nested quantifiers such as (a+)+.
export const MAX_REGEX_PATTERN = 1000;
export const MAX_REGEX_TEXT = 200_000;

const NESTED_QUANTIFIER = /\((?:\?:)?(?:\\.|\[[^\]]*\]|[^()\\])[+*]\)(?:[+*]|\{\d+,\d*\})/;
const QUANTIFIED_ALTERNATION = /\((?:\?:)?([^()]*\|[^()]*)\)(?:[+*]|\{\d+,\d*\})/g;

interface Atom { src: string; literal: string | null; quantified: boolean }

const ESCAPE_CLASSES = /^[dDwWsSbBpPuxck0-9]$/;

/** Splits a paren-free regex fragment into atoms; null when it holds something we do not model. */
function atomsOf(alt: string): Atom[] | null {
  const atoms: Atom[] = [];
  let i = 0;
  while (i < alt.length) {
    const start = i;
    let literal: string | null = null;
    const ch = alt[i];
    if (ch === '\\') {
      const next = alt[i + 1];
      if (next === undefined) return null;
      if ((next === 'p' || next === 'P') && alt[i + 2] === '{') {
        const end = alt.indexOf('}', i);
        if (end < 0) return null;
        i = end + 1;
      } else {
        i += 2;
        if (!ESCAPE_CLASSES.test(next)) literal = next;
      }
    } else if (ch === '[') {
      let j = i + 1;
      if (alt[j] === '^') j++;
      if (alt[j] === ']') j++;
      while (j < alt.length && alt[j] !== ']') j += alt[j] === '\\' ? 2 : 1;
      if (j >= alt.length) return null;
      i = j + 1;
    } else if ('^$*+?{}'.includes(ch)) {
      return null;
    } else {
      i += 1;
      if (ch !== '.') literal = ch;
    }
    const src = alt.slice(start, i);
    let quantified = false;
    const q = /^(?:[*+?]|\{\d+(?:,\d*)?\})\??/.exec(alt.slice(i));
    if (q) {
      quantified = q[0][0] !== '{' || /,/.test(q[0]) || q[0].startsWith('{0');
      i += q[0].length;
      if (q[0][0] === '{' && !quantified) literal = null; // fixed repeat: treat as a class-like atom
    }
    atoms.push({ src, literal: quantified ? null : literal, quantified });
  }
  return atoms;
}

function atomMatches(src: string, ch: string): boolean {
  try { return new RegExp(`^(?:${src})$`, 'u').test(ch); } catch { return true; }
}

/**
 * A repeated alternation is safe when every branch starts with its own literal character and each
 * quantified piece inside a branch is cut off by a literal it cannot swallow (or, at the end of a
 * branch, cannot swallow the start of the next repetition). Then every input has one way to match,
 * e.g. (?:\[[^\]]+\]|\.name)* — while (a|a)*, (a|ab)* and (a+|b)* are still rejected.
 */
function alternationIsUnambiguous(body: string): boolean {
  const branches = body.split('|');
  const parsed = branches.map(atomsOf);
  if (parsed.some((a) => !a || a.length === 0)) return false;
  const firsts = (parsed as Atom[][]).map((a) => a[0].literal);
  if (firsts.some((c) => c === null) || new Set(firsts).size !== firsts.length) return false;
  for (const atoms of parsed as Atom[][]) {
    for (let k = 0; k < atoms.length; k++) {
      if (!atoms[k].quantified) continue;
      const next = atoms[k + 1];
      if (next) {
        if (next.quantified || next.literal === null || atomMatches(atoms[k].src, next.literal)) return false;
      } else if (firsts.some((c) => atomMatches(atoms[k].src, c as string))) {
        return false;
      }
    }
  }
  return true;
}

function hasAmbiguousAlternation(pattern: string): boolean {
  for (const m of pattern.matchAll(QUANTIFIED_ALTERNATION)) {
    if (!alternationIsUnambiguous(m[1])) return true;
  }
  return false;
}

/** Returns an error message when the pattern/text are unsafe, otherwise null. */
export function regexProblem(pattern: string, text: string): string | null {
  if (pattern.length > MAX_REGEX_PATTERN) return `Pattern is too long (max ${MAX_REGEX_PATTERN} characters)`;
  if (text.length > MAX_REGEX_TEXT) return `Text is too long for a pattern search (max ${MAX_REGEX_TEXT} characters)`;
  if (NESTED_QUANTIFIER.test(pattern) || hasAmbiguousAlternation(pattern)) {
    return 'Pattern repeats a group that itself repeats, which can freeze the page — simplify it';
  }
  return null;
}
