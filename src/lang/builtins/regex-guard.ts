// Guards against regex patterns that can freeze the browser tab (catastrophic backtracking).
// Bounds pattern and text length and rejects nested quantifiers such as (a+)+, and repeated
// alternations whose branches can match the same text, such as (a|ab)+ or (\w|\d)*.
// Repeated alternations whose branches start differently, such as the string-literal
// pattern "(?:\\.|[^"\\])*", backtrack only linearly and stay allowed.
export const MAX_REGEX_PATTERN = 1000;
export const MAX_REGEX_TEXT = 200_000;

const NESTED_QUANTIFIER = /\((?:\?:)?(?:\\.|\[[^\]]*\]|[^()\\])[+*]\)(?:[+*]|\{\d+,\d*\})/;
// A group without nested parentheses that contains `|` and is repeated without an upper bound.
const QUANTIFIED_ALTERNATION = /\((?:\?:)?((?:\\.|\[(?:\\.|[^\]\\])*\]|[^()\\])*\|(?:\\.|\[(?:\\.|[^\]\\])*\]|[^()\\])*)\)(?:[+*]|\{\d+,\d*\})/g;

type FirstToken =
  | { kind: 'char'; ch: string }
  | { kind: 'class'; negated: boolean; body: string }
  | { kind: 'any' };

/** Splits a group body on top-level `|`, ignoring escaped bars and bars inside [...] classes. */
function splitBranches(body: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inClass = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\') { cur += c + (body[i + 1] ?? ''); i++; continue; }
    if (inClass) { if (c === ']') inClass = false; cur += c; continue; }
    if (c === '[') { inClass = true; cur += c; continue; }
    if (c === '|') { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}

/** True when the branch repeats something itself, e.g. `a+` inside (a+|b)*. */
function hasQuantifier(branch: string): boolean {
  let inClass = false;
  for (let i = 0; i < branch.length; i++) {
    const c = branch[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    if (c === '+' || c === '*' || c === '?' || c === '{') return true;
  }
  return false;
}

/** Length of the branch's first atom: `\x`, a [...] class, or one character. */
function firstAtomLength(branch: string): number {
  if (branch[0] === '\\') return 2;
  if (branch[0] !== '[') return 1;
  for (let i = 1; i < branch.length; i++) {
    if (branch[i] === '\\') { i++; continue; }
    if (branch[i] === ']' && i > 1) return i + 1;
  }
  return branch.length;
}

/**
 * A quantifier inside a branch is only dangerous when an iteration does not have to start
 * with a fixed character. `(\.\w*|\[[^\]]+\])*` is fine: every iteration begins with `.` or `[`,
 * so the engine never has to guess where one iteration ends and the next begins.
 */
function repeatsWithoutAnchor(branch: string): boolean {
  if (!hasQuantifier(branch)) return false;
  const t = firstToken(branch);
  if (!t || t.kind !== 'char') return true;
  const next = branch[firstAtomLength(branch)];
  return next === '+' || next === '*' || next === '?' || next === '{';
}

function firstToken(branch: string): FirstToken | null {
  if (branch.length === 0) return null;
  const c = branch[0];
  if (c === '.') return { kind: 'any' };
  if (c === '[') {
    let i = 1;
    const negated = branch[i] === '^';
    if (negated) i++;
    let body = '';
    for (; i < branch.length && branch[i] !== ']'; i++) {
      if (branch[i] === '\\') { body += branch[i] + (branch[i + 1] ?? ''); i++; } else body += branch[i];
    }
    return { kind: 'class', negated, body };
  }
  if (c === '\\') {
    const e = branch[1] ?? '';
    // Shorthand classes (\w, \d, \s, \p{..} ...) can overlap with almost anything.
    if (/[wWdDsSpPbB]/.test(e)) return { kind: 'any' };
    return { kind: 'char', ch: e };
  }
  return { kind: 'char', ch: c };
}

/** Whether a plain [...] class body (no ranges or shorthands) contains the literal character. */
function classHas(body: string, ch: string): boolean | null {
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\') {
      if (/[wWdDsSpP]/.test(body[i + 1] ?? '')) return null;
      if (body[i + 1] === ch) return true;
      i++;
      continue;
    }
    if (body[i + 1] === '-' && i + 2 < body.length) return null; // range: can't tell cheaply
    if (body[i] === ch) return true;
  }
  return false;
}

/** Conservative check: returns false only when the two branches provably start with different characters. */
function mayOverlap(a: string, b: string): boolean {
  const ta = firstToken(a);
  const tb = firstToken(b);
  if (!ta || !tb) return true; // an empty branch makes the repetition ambiguous
  if (ta.kind === 'any' || tb.kind === 'any') return true;
  if (ta.kind === 'char' && tb.kind === 'char') return ta.ch === tb.ch;
  if (ta.kind === 'class' && tb.kind === 'class') return true;
  const ch = (ta.kind === 'char' ? ta : tb) as { kind: 'char'; ch: string };
  const cls = (ta.kind === 'class' ? ta : tb) as { kind: 'class'; negated: boolean; body: string };
  const has = classHas(cls.body, ch.ch);
  if (has === null) return true;
  return cls.negated ? !has : has;
}

function hasAmbiguousRepeatedAlternation(pattern: string): boolean {
  QUANTIFIED_ALTERNATION.lastIndex = 0;
  for (let m = QUANTIFIED_ALTERNATION.exec(pattern); m; m = QUANTIFIED_ALTERNATION.exec(pattern)) {
    const branches = splitBranches(m[1]);
    if (branches.some(repeatsWithoutAnchor)) return true;
    for (let i = 0; i < branches.length; i++) {
      for (let j = i + 1; j < branches.length; j++) {
        if (mayOverlap(branches[i], branches[j])) return true;
      }
    }
  }
  return false;
}

/** Returns an error message when the pattern/text are unsafe, otherwise null. */
export function regexProblem(pattern: string, text: string): string | null {
  if (pattern.length > MAX_REGEX_PATTERN) return `Pattern is too long (max ${MAX_REGEX_PATTERN} characters)`;
  if (text.length > MAX_REGEX_TEXT) return `Text is too long for a pattern search (max ${MAX_REGEX_TEXT} characters)`;
  if (NESTED_QUANTIFIER.test(pattern) || hasAmbiguousRepeatedAlternation(pattern)) {
    return 'Pattern repeats a group that itself repeats, which can freeze the page — simplify it';
  }
  return null;
}
