/**
 * Books (`src/lang/tools/book.ts`): documentation pages and `.sdevbook` files
 * read as runnable notebooks. No runtime imports — the caller passes the
 * runner, so the docs reader and the CLI share the semantics without loading
 * each other's engines.
 */

// ─── Semantics ───
//
// A book is markdown whose ```sdev cells run one by one. A cell runs on its
// own first (most documented examples are complete programs); a cell that
// fails only because a name is undefined runs again after the earlier cells of
// the same book that worked, and shows only its own output — so a chapter can
// build a program up across cells. ```sdev norun marks an illustration.

export const BOOK_EXTENSION = '.sdevbook';

export type BookCellKind = 'v1' | 'v2' | 'cortex' | 'ai';

export interface BookCell {
  /** Position among the book's code cells. */
  index: number;
  /** The fence's info string, e.g. "sdev" or "sdev norun". */
  info: string;
  code: string;
  /** What runs: the code, with `#!sdev v2` / `#!sdev cortex` added when the page or fence implies it. */
  source: string;
  /** First code line in the markdown (1-based). */
  line: number;
  /** How the cell runs, or null when it is not run (other languages, norun, boards, dialects). */
  kind: BookCellKind | null;
  /** Why a sdev cell is not run. */
  skip?: string;
}

const SDEV_LANGS = new Set(['sdev', 'sd', 'cortex', 'sdev-v2', 'sdev:ai']);

/**
 * How a fenced cell runs. `bare` fences (no info) count as sdev only when
 * `bareIsSdev`; `edition` is the page's default (`<!-- sdevbook: v2 -->`).
 */
export function classifyCell(info: string, code: string, bareIsSdev = false, edition: 'v1' | 'v2' = 'v1'): { kind: BookCellKind | null; skip?: string } {
  const words = info.trim().split(/\s+/).filter(Boolean);
  const lang = (words[0] ?? '').toLowerCase();
  if (!lang && !bareIsSdev) return { kind: null };
  if (lang && !SDEV_LANGS.has(lang)) return { kind: null };
  if (words.slice(1).some((w) => /^(norun|no-run|illustration)$/i.test(w))) return { kind: null, skip: 'norun' };
  const head = code.trimStart();
  if (head.startsWith('#!dialect')) return { kind: null, skip: 'dialect' };
  if (/^\s*board\s+(?:"|'|\w+\s*(?:::|:|\{))/m.test(code)) return { kind: null, skip: 'board' };
  if (lang === 'cortex' || head.startsWith('#!sdev cortex')) {
    if (/\b(import\s+std\.|model\s+\w+\s*=|prompt\s+\w+|agent\s+\w+|dataset\s+\w+|eval\s+\w+|net\s+\w+|train\s+\w+)/.test(code)) return { kind: null, skip: 'cortex-phase-2' };
    if (!/\bfn\s+main\s*\(/.test(code)) return { kind: null, skip: 'cortex-fragment' };
    return { kind: 'cortex' };
  }
  if (head.startsWith('#!sdev v2') || lang === 'sdev-v2') return { kind: 'v2' };
  if (head.startsWith('!#ai') || lang === 'sdev:ai') return { kind: 'ai' };
  if (head.startsWith('#!sdev v1')) return { kind: 'v1' };
  return { kind: edition };
}

/** The code a cell runs: v2 and Cortex cells get their header when the page implied it. */
export function cellSource(kind: BookCellKind | null, code: string): string {
  const head = code.trimStart();
  if (kind === 'v2' && !head.startsWith('#!sdev v2')) return `#!sdev v2\n${code}`;
  if (kind === 'cortex' && !head.startsWith('#!sdev cortex')) return `#!sdev cortex\n\n${code}`;
  return code;
}

/**
 * `<!-- sdevbook: v2 -->` on its own line sets the edition of the cells after
 * it; `<!-- sdevbook: norun -->` marks them all as illustrations (a planned API).
 */
const EDITION_MARK = /^\s*<!--\s*sdevbook:\s*(v1|v2|norun)\b.*-->\s*$/;

/** A cell's code compared loosely: dedented, trailing spaces and blank edges dropped. */
export function cellKey(code: string): string {
  const lines = code.replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  const indent = Math.min(...lines.filter(Boolean).map((l) => /^\s*/.exec(l)![0].length), Infinity);
  return lines.map((l) => (Number.isFinite(indent) ? l.slice(indent) : l)).join('\n').trim();
}

export interface BookOptions {
  /** Treat fences with no info string as sdev (the docs reader does). */
  bareIsSdev?: boolean;
  /** Edition of cells before any `<!-- sdevbook: … -->` mark (default v1). */
  edition?: 'v1' | 'v2';
}

/** The code cells of a book, in order. */
export function bookCells(markdown: string, opts: BookOptions = {}): BookCell[] {
  const out: BookCell[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let open: { fence: string; info: string; start: number; buf: string[] } | null = null;
  let edition: 'v1' | 'v2' | 'norun' = opts.edition ?? 'v1';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!open) {
      const mark = EDITION_MARK.exec(line);
      if (mark) { edition = mark[1] as 'v1' | 'v2' | 'norun'; continue; }
      const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
      if (m && !m[2].includes('`')) open = { fence: m[1], info: m[2].trim(), start: i + 2, buf: [] };
      continue;
    }
    const close = new RegExp(`^\\s*${open.fence[0] === '`' ? '`' : '~'}{${open.fence.length},}\\s*$`);
    if (close.test(line)) {
      const indent = Math.min(...open.buf.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length), Infinity);
      const code = open.buf.map((l) => (Number.isFinite(indent) ? l.slice(indent) : l)).join('\n').replace(/\s+$/, '');
      const c = edition === 'norun'
        ? (classifyCell(open.info, code, opts.bareIsSdev).kind ? { kind: null, skip: 'norun' } : { kind: null })
        : classifyCell(open.info, code, opts.bareIsSdev, edition);
      out.push({ index: out.length, info: open.info, code, source: cellSource(c.kind, code), line: open.start, kind: c.kind, ...(c.skip ? { skip: c.skip } : {}) });
      open = null;
    } else open.buf.push(line);
  }
  return out;
}

export interface CellOutcome<R = unknown> {
  success: boolean;
  output: string[];
  error: string | null;
  /** Whatever else the runner returns (canvas commands, web state, …). */
  result?: R;
}

export interface BookCellRun<R = unknown> extends CellOutcome<R> {
  /** The cell needed the earlier cells of the book to run. */
  usedContext: boolean;
  /** How many output lines (and results) belonged to the earlier cells. */
  contextOutputs: number;
  contextResult?: R;
}

/** A missing name is the one failure earlier cells can fix. */
export const needsEarlierCells = (error: string | null) =>
  !!error && /there is nothing called|undefined (variable|function|name)|cannot call non-function|is not defined|not a function|unknown (function|variable|name)|no (function|variable) named/i.test(error);

/**
 * Runs a book's cells with notebook semantics. Results are remembered, so
 * running cell 40 runs the earlier cells it needs at most once.
 */
export class BookSession<R = unknown> {
  private results = new Map<number, Promise<BookCellRun<R>>>();
  private contexts = new Map<string, Promise<CellOutcome<R>>>();

  constructor(
    readonly cells: BookCell[],
    private readonly run: (code: string, cell: BookCell) => Promise<CellOutcome<R>> | CellOutcome<R>,
    /** v1 cells that are compiled, because they use records, tasks or tests (`classicExtended`) */
    private readonly compiled: (code: string) => boolean = () => false,
  ) {}

  /** Runs a cell (again, when `fresh`). */
  runCell(index: number, fresh = false): Promise<BookCellRun<R>> {
    if (!fresh && this.results.has(index)) return this.results.get(index)!;
    const p = this.compute(index);
    this.results.set(index, p);
    return p;
  }

  private async safeRun(code: string, cell: BookCell): Promise<CellOutcome<R>> {
    try { return await this.run(code, cell); } catch (e) { return { success: false, output: [], error: e instanceof Error ? e.message : String(e) }; }
  }

  private async compute(index: number): Promise<BookCellRun<R>> {
    const cell = this.cells[index];
    if (!cell || !cell.kind) return { success: true, output: [], error: null, usedContext: false, contextOutputs: 0 };
    const alone = await this.safeRun(cell.source, cell);
    const shares = cell.kind === 'v1' || cell.kind === 'v2';
    if (alone.success || !shares || !needsEarlierCells(alone.error)) return { ...alone, usedContext: false, contextOutputs: 0 };
    // v2 cells share one `#!sdev v2` header; v1 cells are joined as they are.
    const body = (c: BookCell) => (c.kind === 'v2' ? c.source.replace(/^\s*#!sdev v2[^\n]*\n?/, '') : c.source);
    const whole = (parts: string[]) => (cell.kind === 'v2' ? `#!sdev v2\n${parts.join('\n\n')}` : parts.join('\n\n'));
    const earlier: BookCell[] = [];
    for (let i = 0; i < index; i++) {
      if (this.cells[i].kind !== cell.kind) continue;
      const r = await this.runCell(i);
      if (r.success) earlier.push(this.cells[i]);
    }
    // an ordinary v1 cell stays with v1's interpreter as long as ordinary cells are enough for it
    const plain = cell.kind === 'v1' && !this.compiled(cell.source) ? earlier.filter((c) => !this.compiled(c.source)) : earlier;
    for (const cells of plain.length < earlier.length ? [plain, earlier] : [earlier]) {
      if (!cells.length) continue;
      const parts = cells.map(body);
      const ctxCode = whole(parts);
      if (!this.contexts.has(ctxCode)) this.contexts.set(ctxCode, this.safeRun(ctxCode, cell));
      const ctx = await this.contexts.get(ctxCode)!;
      if (!ctx.success) continue;
      const joined = await this.safeRun(whole([...parts, body(cell)]), cell);
      if (joined.success) return { ...joined, output: joined.output.slice(ctx.output.length), usedContext: true, contextOutputs: ctx.output.length, contextResult: ctx.result };
    }
    return { ...alone, usedContext: false, contextOutputs: 0 };
  }
}

/** Runs every runnable cell of a book in order. */
export async function runBook<R>(
  markdown: string,
  run: (code: string, cell: BookCell) => Promise<CellOutcome<R>> | CellOutcome<R>,
  opts: BookOptions & { compiled?: (code: string) => boolean } = {},
): Promise<Array<{ cell: BookCell; run: BookCellRun<R> }>> {
  const cells = bookCells(markdown, opts);
  const session = new BookSession(cells, run, opts.compiled);
  const out: Array<{ cell: BookCell; run: BookCellRun<R> }> = [];
  for (const cell of cells) if (cell.kind) out.push({ cell, run: await session.runCell(cell.index) });
  return out;
}
