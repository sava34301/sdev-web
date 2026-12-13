// Diagnostics for sdev Cortex (docs/02-language/cortex-spec.md §13.1).
//
// Every problem the front end finds is a Diagnostic with a stable code. The
// JSON form is what `sdev check --json` prints, so models can act on it.

export interface Span {
  line: number; // 1-based
  col: number; // 1-based
  len: number;
}

export type Severity = 'error' | 'warning';

export interface Fix {
  op: 'replace_span';
  text: string;
}

export interface Diagnostic {
  code: string;
  severity: Severity;
  message: string;
  file: string;
  span: Span;
  /** The top-level item the problem is in, as "<kind> <name>". */
  item?: string;
  /** What was expected at this spot, when that is a type or signature. */
  expected?: string;
  fix?: Fix;
}

export class DiagnosticBag {
  readonly list: Diagnostic[] = [];
  constructor(public file: string) {}

  item: string | undefined;

  add(code: string, span: Span, message: string, extra: Partial<Diagnostic> = {}): void {
    const severity: Severity = code.startsWith('W') ? 'warning' : 'error';
    this.list.push({ code, severity, message, file: this.file, span, item: this.item, ...extra });
  }

  get hasErrors(): boolean {
    return this.list.some((d) => d.severity === 'error');
  }
}

export function hasErrors(list: Diagnostic[]): boolean {
  return list.some((d) => d.severity === 'error');
}

/** Human-readable one-line form, used by the CLI without --json. */
export function formatDiagnostic(d: Diagnostic): string {
  const where = `${d.file}:${d.span.line}:${d.span.col}`;
  const extra = d.fix ? ` (fix: ${d.fix.text})` : '';
  return `${where}: ${d.severity} ${d.code}: ${d.message}${extra}`;
}

/** Edit distance counting a swap of two neighbours as one edit, for "did you mean …". */
export function levenshtein(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

export function closest(name: string, candidates: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bestD = Infinity;
  for (const c of candidates) {
    const d = levenshtein(name, c);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  const limit = Math.max(1, Math.floor(name.length / 3));
  return bestD <= limit ? best : undefined;
}
