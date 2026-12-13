/**
 * Example lines — documentation that is also a test.
 *
 *   # example: add(2, 3) is 5
 *   // example: shout("hi") is "HI!"
 *   to add with a b
 *     return a + b
 *   end
 *
 * They are ordinary comments, so every compiler, dialect and runtime sees the
 * file exactly as written. `sdev test` appends a small runner that prints each
 * example's value next to its expected value, and the IDE hover shows them on
 * the function they call.
 */

export interface ExampleLine {
  /** 1-based line of the comment */
  line: number;
  /** expression to evaluate, e.g. `add(2, 3)` */
  expr: string;
  /** expected value as an expression, e.g. `5` or `"HI!"` */
  expected: string;
  /** first function the expression calls, if any (used for hover docs) */
  fn: string | null;
}

export interface ExampleResult extends ExampleLine {
  ok: boolean;
  /** printed value of `expr` (undefined if it never ran) */
  actual?: string;
  /** printed value of `expected` */
  wanted?: string;
  error?: string;
}

const EXAMPLE_LINE = /^\s*(?:#|\/\/)\s*example\s*:\s*(.+?)\s*$/i;
const MARK = '⟦sdev-example⟧';

/** Split `expr is expected` at the last ` is ` that sits outside quotes and brackets. */
function splitAtIs(body: string): [string, string] | null {
  let depth = 0;
  let quote: string | null = null;
  let at = -1;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && /\s/.test(ch) && /^\s+is\s+/i.test(body.slice(i)) && !/^\s+is\s+not\b/i.test(body.slice(i))) at = i;
  }
  if (at < 0) return null;
  const expr = body.slice(0, at).trim();
  const expected = body.slice(at).replace(/^\s+is\s+/i, '').trim();
  return expr && expected ? [expr, expected] : null;
}

/** Every `# example: <expr> is <expected>` line in a file. */
export function findExamples(source: string): ExampleLine[] {
  const out: ExampleLine[] = [];
  source.split(/\r?\n/).forEach((text, i) => {
    const m = EXAMPLE_LINE.exec(text);
    if (!m) return;
    const parts = splitAtIs(m[1]);
    if (!parts) return;
    const call = /^([A-Za-z_À-￿][\wÀ-￿]*)\s*\(/.exec(parts[0]);
    out.push({ line: i + 1, expr: parts[0], expected: parts[1], fn: call ? call[1] : null });
  });
  return out;
}

/** Examples that call `name`, for hover docs. */
export function examplesFor(source: string, name: string): ExampleLine[] {
  return findExamples(source).filter((e) => e.fn === name);
}

/** Program text with a runner appended: for each example, a marker, its value and the expected value. */
export function withExampleRunner(code: string, examples: ExampleLine[]): string {
  const lines = [code.replace(/\s+$/, ''), ''];
  examples.forEach((e, i) => {
    lines.push(`say "${MARK}${i}"`, `say ${e.expr}`, `say ${e.expected}`);
  });
  lines.push(`say "${MARK}end"`);
  return lines.join('\n') + '\n';
}

/** Read the runner's output back into a result per example. */
export function readExampleResults(output: string[], examples: ExampleLine[], error?: string): ExampleResult[] {
  const results: ExampleResult[] = examples.map((e) => ({ ...e, ok: false }));
  let lastStarted = -1;
  for (let k = 0; k < output.length; k++) {
    const line = output[k];
    if (!line.startsWith(MARK)) continue;
    const id = line.slice(MARK.length);
    if (id === 'end') break;
    const i = Number(id);
    if (!Number.isInteger(i) || !results[i]) continue;
    lastStarted = i;
    const actual = output[k + 1];
    const wanted = output[k + 2];
    if (actual !== undefined && !actual.startsWith(MARK)) results[i].actual = actual;
    if (wanted !== undefined && !wanted.startsWith(MARK)) results[i].wanted = wanted;
    results[i].ok = results[i].actual !== undefined && results[i].actual === results[i].wanted;
  }
  for (let i = 0; i < results.length; i++) {
    if (results[i].actual !== undefined && results[i].wanted !== undefined) continue;
    // an error before any example started belongs to the program: show it on the first example
    const owner = lastStarted >= 0 ? lastStarted : 0;
    results[i].error = i === owner && error ? (lastStarted < 0 ? `the program stopped before the examples ran: ${error}` : error) : error ? 'did not run (an earlier example or the program stopped)' : 'did not run';
  }
  return results;
}

/** Output lines the program printed itself, before the runner started. */
export function programOutput(output: string[]): string[] {
  const k = output.findIndex((l) => l.startsWith(MARK));
  return k < 0 ? output : output.slice(0, k);
}
