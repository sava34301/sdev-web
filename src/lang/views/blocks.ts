/**
 * One program, every view — the structured (visual) model of canonical sdev v2.
 *
 * `readBlocks(source)` turns canonical v2 into a tree of blocks a visual view
 * can show and edit; `printBlocks(doc)` turns the tree back into text. Every
 * view (text, personal dialect, visual) reads and writes the same canonical
 * v2, and this pair is the visual side of that contract:
 *
 *   printBlocks(readBlocks(text)) === text      for every input, byte for byte
 *
 * A line is only modelled when printing its fields gives back exactly the line
 * that was read (same indentation, spacing and keywords); anything else — odd
 * spacing, `make … end` lambdas, unbalanced blocks, lines from other editions —
 * becomes a text island: verbatim lines the visual view shows as editable text.
 * Trailing spaces and `# comments` after a statement ride along in `trail`, so
 * editing a field never loses them. Expressions stay text: a visual view shows
 * them as editable slots (a list or tome literal may span several lines while
 * its brackets are open). Bodies indented other than one level deeper keep
 * their own indentation (`pad`).
 *
 * Pure and dependency-free so the IDE can load it only when a visual view opens.
 */

export type Block =
  | { kind: 'say'; expr: string; trail?: string }
  | { kind: 'set'; target: string; expr: string; trail?: string }
  | { kind: 'return'; expr: string | null; trail?: string }
  | { kind: 'throw'; expr: string; trail?: string }
  | { kind: 'break'; trail?: string }
  | { kind: 'continue'; trail?: string }
  | { kind: 'use'; path: string; trail?: string }
  | { kind: 'do'; expr: string; trail?: string }
  | { kind: 'comment'; text: string; /** its own indentation, when not the list's */ pad?: string }
  | { kind: 'blank'; text: string }
  | { kind: 'island'; lines: string[] }
  | IfBlock
  | { kind: 'while'; cond: string; body: Block[]; trail?: string; endTrail?: string; pad?: string }
  | { kind: 'foreach'; name: string; iter: string; body: Block[]; trail?: string; endTrail?: string; pad?: string }
  | { kind: 'func'; name: string; params: string[]; body: Block[]; trail?: string; endTrail?: string; pad?: string }
  | { kind: 'kind'; name: string; parent: string | null; body: Block[]; trail?: string; endTrail?: string; pad?: string }
  | AttemptBlock;

export interface IfBlock {
  kind: 'if';
  cond: string;
  then: Block[];
  /** `else if <cond>` branches, in order. */
  elifs: { cond: string; body: Block[]; trail?: string }[];
  else: Block[] | null;
  trail?: string;
  elseTrail?: string;
  endTrail?: string;
  /** Indentation of the bodies, when not one level deeper than the block. */
  pad?: string;
}

export interface AttemptBlock {
  kind: 'attempt';
  body: Block[];
  /** null: no `rescue` line; '' : `rescue` without a name. */
  rescueName: string | null;
  rescue: Block[];
  trail?: string;
  rescueTrail?: string;
  endTrail?: string;
  pad?: string;
}

export type BlockKind = Block['kind'];

export interface BlockDoc {
  blocks: Block[];
  /** Indentation of one nesting level (detected; two spaces when nothing is indented). */
  indent: string;
  /** Line ending: '\r\n' only when every line ends that way. */
  eol: '\n' | '\r\n';
  /** Whether the text ends with a line ending. */
  finalNewline: boolean;
}

const OPENER = /^(if|while|for|to|kind|attempt)\b/;
/** Lines starting with these are statements the model knows; when one does not read back exactly it stays text. */
const STATEMENT_WORDS = new Set(['say', 'set', 'return', 'throw', 'break', 'continue', 'use', 'end', 'else', 'rescue']);

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Split `code   # note` into the code and its verbatim suffix (spaces + comment), outside strings. */
export function splitTrail(content: string): { code: string; trail: string } {
  let quoted = false;
  let cut = content.length;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === '#') { cut = i; break; }
  }
  const code = content.slice(0, cut).replace(/\s+$/, '');
  return { code, trail: content.slice(code.length) };
}

/** Does the code (strings masked) contain `make`, which opens a multi-line lambda? */
function opensLambda(code: string): boolean {
  return /(^|[^\w])make([^\w]|$)/.test(code.replace(/"(?:\\.|[^"\\])*"/g, '""'));
}

function keyword(code: string): string {
  return /^[A-Za-z_]+/.exec(code)?.[0] ?? '';
}

/** Is this code line an opener (one more `end` needed)? */
function isOpener(code: string): boolean {
  return OPENER.test(code) || opensLambda(code);
}

/** Net bracket depth of code: openers minus closers, strings skipped. */
function bracketDepth(code: string): number {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
  }
  return depth;
}

/** Text that is one statement's worth: every line break falls inside open brackets. */
export function continues(text: string): boolean {
  const parts = text.split('\n');
  let depth = 0;
  for (let k = 0; k < parts.length - 1; k++) {
    depth += bracketDepth(splitTrail(parts[k]).code);
    if (depth <= 0) return false;
  }
  return true;
}

function isPlainExpr(s: string): boolean {
  return s.length > 0 && s === s.trim() && (!s.includes('\n') || continues(s));
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** `set <target> to <expr>` — the first top-level ` to ` outside strings and brackets. */
function splitSet(rest: string): { target: string; expr: string } | null {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === '"') quoted = false;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === '[' || ch === '(') depth++;
    else if (ch === ']' || ch === ')') depth--;
    else if (depth === 0 && rest.startsWith(' to ', i)) {
      return { target: rest.slice(0, i), expr: rest.slice(i + 4) };
    }
  }
  return null;
}

/** A simple (one-line) statement, or null when the line opens or closes a block. */
function simple(code: string): Block | null {
  const kw = keyword(code);
  const rest = code.slice(kw.length + 1);
  switch (kw) {
    case 'say': return code.startsWith('say ') && isPlainExpr(rest) ? { kind: 'say', expr: rest } : null;
    case 'set': {
      if (!code.startsWith('set ')) return null;
      const s = splitSet(rest);
      return s && isPlainExpr(s.target) && isPlainExpr(s.expr) && !/\s/.test(s.target.replace(/\[.*\]/, ''))
        ? { kind: 'set', target: s.target, expr: s.expr } : null;
    }
    case 'return':
      if (code === 'return') return { kind: 'return', expr: null };
      return code.startsWith('return ') && isPlainExpr(rest) ? { kind: 'return', expr: rest } : null;
    case 'throw': return code.startsWith('throw ') && isPlainExpr(rest) ? { kind: 'throw', expr: rest } : null;
    case 'break': return code === 'break' ? { kind: 'break' } : null;
    case 'continue': return code === 'continue' ? { kind: 'continue' } : null;
    case 'use': {
      const m = /^use "([^"\\]*)"$/.exec(code);
      return m ? { kind: 'use', path: m[1] } : null;
    }
    default:
      return null;
  }
}

class Reader {
  i = 0;
  constructor(readonly lines: string[], readonly unit: string) {}

  /** Index just past the `end` that closes the opener at `start` (by keyword counting), or the file end. */
  spanEnd(start: number): number {
    let depth = 0;
    for (let j = start; j < this.lines.length; j++) {
      const code = splitTrail(this.lines[j].trim()).code;
      if (!code || code.startsWith('#')) continue;
      if (isOpener(code)) depth++;
      if (/^end(?:[)\],\s]|$)/.test(code)) depth--; // `end)` closes a `make` inside a call
      if (depth <= 0) return j + 1;
    }
    return this.lines.length;
  }

  island(from: number, to: number): Block {
    return { kind: 'island', lines: this.lines.slice(from, to) };
  }

  /** Read statements indented `want` until a line that closes the block (left for the caller). */
  body(want: string, nested: boolean): Block[] {
    const out: Block[] = [];
    while (this.i < this.lines.length) {
      const line = this.lines[this.i];
      const content = line.trimStart();
      const indent = line.slice(0, line.length - content.length);
      if (content.trim() === '') {
        out.push({ kind: 'blank', text: line });
        this.i++;
        continue;
      }
      const { code, trail } = splitTrail(content);
      if (nested && (code === 'end' || code === 'else' || code.startsWith('else if ') || code === 'rescue' || /^rescue [A-Za-z_]\w*$/.test(code))) {
        return out; // the caller checks it belongs to its block
      }
      if (code === '') { // a comment line, at any indentation
        out.push(indent === want ? { kind: 'comment', text: content.slice(1) } : { kind: 'comment', text: content.slice(1), pad: indent });
        this.i++;
        continue;
      }
      if (indent !== want) {
        const to = isOpener(code) ? this.spanEnd(this.i) : this.i + 1;
        out.push(this.island(this.i, to));
        this.i = to;
        continue;
      }
      if (isOpener(code)) {
        out.push(this.compound(want, code, trail));
        continue;
      }
      // A statement whose brackets stay open continues on the next lines.
      let full = code, tail = trail, end = this.i + 1;
      if (bracketDepth(code) > 0) {
        let depth = bracketDepth(code);
        while (end < this.lines.length && depth > 0) depth += bracketDepth(splitTrail(this.lines[end++]).code);
        if (depth !== 0) { // never closes: leave it as text
          out.push(this.island(this.i, this.i + 1));
          this.i++;
          continue;
        }
        const last = splitTrail(this.lines[end - 1]);
        // the first line keeps everything after its code (spaces, a comment) verbatim
        full = [content, ...this.lines.slice(this.i + 1, end - 1), last.code].join('\n');
        tail = last.trail;
      }
      const s = simple(full);
      const kw = keyword(code);
      if (s) {
        if (tail) (s as { trail?: string }).trail = tail;
        out.push(s);
      } else if (STATEMENT_WORDS.has(kw) || code === 'else' || code.startsWith('else ') || code.startsWith('rescue')) {
        // a statement word the model cannot print back exactly, or a stray closer
        out.push(this.island(this.i, end));
      } else {
        out.push(tail ? { kind: 'do', expr: full, trail: tail } : { kind: 'do', expr: full });
      }
      this.i = end;
    }
    return out;
  }

  /** Indentation of the body that starts at `from`: its first code line's, when deeper than `pad`. */
  bodyPad(from: number, pad: string): string {
    for (let j = from; j < this.lines.length; j++) {
      const line = this.lines[j];
      const content = line.trimStart();
      if (content === '' || content.startsWith('#')) continue;
      const indent = line.slice(0, line.length - content.length);
      if (indent.length > pad.length && indent.startsWith(pad)) return indent;
      break;
    }
    return pad + this.unit;
  }

  /** The closer line at the opener's indentation, or null. */
  closer(pad: string): { code: string; trail: string } | null {
    if (this.i >= this.lines.length) return null;
    const line = this.lines[this.i];
    if (!line.startsWith(pad) || /^\s/.test(line.slice(pad.length))) return null;
    return splitTrail(line.trimStart());
  }

  compound(pad: string, code: string, trail: string): Block {
    const start = this.i;
    const fail = (): Block => {
      const to = this.spanEnd(start);
      this.i = to;
      return this.island(start, to);
    };
    const header = this.header(code);
    if (!header) return fail();
    this.i++;
    const inner = this.bodyPad(this.i, pad);
    const tr = {
      ...(trail ? { trail } : {}),
      ...(inner !== pad + this.unit ? { pad: inner } : {}),
    };
    const body = () => this.body(inner, true);

    if (header.kind === 'if') {
      const block: IfBlock = { kind: 'if', cond: header.cond, then: body(), elifs: [], else: null, ...tr };
      for (;;) {
        const c = this.closer(pad);
        if (!c) return fail();
        if (c.code.startsWith('else if ') && isPlainExpr(c.code.slice(8))) {
          this.i++;
          const elif: IfBlock['elifs'][number] = { cond: c.code.slice(8), body: body() };
          if (c.trail) elif.trail = c.trail;
          block.elifs.push(elif);
          continue;
        }
        if (c.code === 'else' && block.else === null) {
          this.i++;
          if (c.trail) block.elseTrail = c.trail;
          block.else = body();
          continue;
        }
        if (c.code === 'end') {
          this.i++;
          if (c.trail) block.endTrail = c.trail;
          return block;
        }
        return fail();
      }
    }

    if (header.kind === 'attempt') {
      const block: AttemptBlock = { kind: 'attempt', body: body(), rescueName: null, rescue: [], ...tr };
      let c = this.closer(pad);
      if (c && (c.code === 'rescue' || /^rescue [A-Za-z_]\w*$/.test(c.code))) {
        this.i++;
        block.rescueName = c.code === 'rescue' ? '' : c.code.slice(7);
        if (c.trail) block.rescueTrail = c.trail;
        block.rescue = body();
        c = this.closer(pad);
      }
      if (!c || c.code !== 'end') return fail();
      this.i++;
      if (c.trail) block.endTrail = c.trail;
      return block;
    }

    const inside = body();
    const c = this.closer(pad);
    if (!c || c.code !== 'end') return fail();
    this.i++;
    const block = { ...header, body: inside, ...tr } as Block & { endTrail?: string };
    if (c.trail) block.endTrail = c.trail;
    return block;
  }

  /** Fields of an opener line, or null when it is not a form the model prints back exactly. */
  header(code: string):
    | { kind: 'if'; cond: string }
    | { kind: 'attempt' }
    | { kind: 'while'; cond: string }
    | { kind: 'foreach'; name: string; iter: string }
    | { kind: 'func'; name: string; params: string[] }
    | { kind: 'kind'; name: string; parent: string | null }
    | null {
    if (opensLambda(code)) return null;
    let m: RegExpExecArray | null;
    if (code.startsWith('if ') && isPlainExpr(code.slice(3))) return { kind: 'if', cond: code.slice(3) };
    if (code === 'attempt') return { kind: 'attempt' };
    if (code.startsWith('while ') && isPlainExpr(code.slice(6))) return { kind: 'while', cond: code.slice(6) };
    if ((m = /^for each ([A-Za-z_]\w*) in (.+)$/.exec(code)) && isPlainExpr(m[2])) return { kind: 'foreach', name: m[1], iter: m[2] };
    if ((m = /^to ([A-Za-z_]\w*)$/.exec(code))) return { kind: 'func', name: m[1], params: [] };
    if ((m = /^to ([A-Za-z_]\w*) with ([A-Za-z_]\w*(?: [A-Za-z_]\w*)*)$/.exec(code))) return { kind: 'func', name: m[1], params: m[2].split(' ') };
    if ((m = /^kind ([A-Za-z_]\w*)$/.exec(code))) return { kind: 'kind', name: m[1], parent: null };
    if ((m = /^kind ([A-Za-z_]\w*) extends ([A-Za-z_]\w*)$/.exec(code))) return { kind: 'kind', name: m[1], parent: m[2] };
    return null;
  }
}

function detectIndent(lines: string[]): string {
  for (const line of lines) {
    const m = /^([ \t]+)\S/.exec(line);
    if (m) return m[1];
  }
  return '  ';
}

/** Canonical v2 text → the structured model. Never fails: what it cannot model becomes text islands. */
export function readBlocks(source: string): BlockDoc {
  let lines = source.split('\n');
  const finalNewline = lines.length > 1 && lines[lines.length - 1] === '';
  if (finalNewline) lines = lines.slice(0, -1);
  // CRLF only when every line that has a line ending ends with \r\n.
  const ended = finalNewline ? lines.length : lines.length - 1;
  const eol: BlockDoc['eol'] = ended > 0 && lines.slice(0, ended).every((l) => l.endsWith('\r')) ? '\r\n' : '\n';
  if (eol === '\r\n') lines = lines.map((l, i) => (i < ended ? l.slice(0, -1) : l));
  const indent = detectIndent(lines);
  const r = new Reader(lines, indent);
  const blocks: Block[] = [];
  while (r.i < lines.length) {
    blocks.push(...r.body('', false));
    if (r.i < lines.length) { // a closer with nothing open
      blocks.push(r.island(r.i, r.i + 1));
      r.i++;
    }
  }
  return { blocks, indent, eol, finalNewline };
}

// ---------------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------------

function headerText(b: Block): string {
  switch (b.kind) {
    case 'if': return `if ${b.cond}`;
    case 'while': return `while ${b.cond}`;
    case 'foreach': return `for each ${b.name} in ${b.iter}`;
    case 'func': return b.params.length ? `to ${b.name} with ${b.params.join(' ')}` : `to ${b.name}`;
    case 'kind': return b.parent ? `kind ${b.name} extends ${b.parent}` : `kind ${b.name}`;
    case 'attempt': return 'attempt';
    default: return '';
  }
}

/** The text of a one-line block, without indentation. */
export function lineText(b: Block): string {
  switch (b.kind) {
    case 'say': return `say ${b.expr}`;
    case 'set': return `set ${b.target} to ${b.expr}`;
    case 'return': return b.expr === null ? 'return' : `return ${b.expr}`;
    case 'throw': return `throw ${b.expr}`;
    case 'break': return 'break';
    case 'continue': return 'continue';
    case 'use': return `use "${b.path}"`;
    case 'do': return b.expr;
    default: return headerText(b);
  }
}

function printInto(out: string[], blocks: Block[], pad: string, unit: string): void {
  const push = (text: string) => out.push(...text.split('\n'));
  for (const b of blocks) {
    switch (b.kind) {
      case 'blank': out.push(b.text); break;
      case 'comment': out.push(`${b.pad ?? pad}#${b.text}`); break;
      case 'island': out.push(...b.lines); break;
      case 'if': {
        const inner = b.pad ?? pad + unit;
        push(pad + headerText(b) + (b.trail ?? ''));
        printInto(out, b.then, inner, unit);
        for (const e of b.elifs) {
          push(`${pad}else if ${e.cond}${e.trail ?? ''}`);
          printInto(out, e.body, inner, unit);
        }
        if (b.else) {
          push(`${pad}else${b.elseTrail ?? ''}`);
          printInto(out, b.else, inner, unit);
        }
        push(`${pad}end${b.endTrail ?? ''}`);
        break;
      }
      case 'attempt': {
        const inner = b.pad ?? pad + unit;
        push(pad + 'attempt' + (b.trail ?? ''));
        printInto(out, b.body, inner, unit);
        if (b.rescueName !== null) {
          push(`${pad}rescue${b.rescueName ? ' ' + b.rescueName : ''}${b.rescueTrail ?? ''}`);
          printInto(out, b.rescue, inner, unit);
        }
        push(`${pad}end${b.endTrail ?? ''}`);
        break;
      }
      case 'while': case 'foreach': case 'func': case 'kind':
        push(pad + headerText(b) + (b.trail ?? ''));
        printInto(out, b.body, b.pad ?? pad + unit, unit);
        push(`${pad}end${b.endTrail ?? ''}`);
        break;
      default:
        push(pad + lineText(b) + (b.trail ?? ''));
    }
  }
}

/** The structured model → canonical v2 text. */
export function printBlocks(doc: BlockDoc): string {
  const out: string[] = [];
  printInto(out, doc.blocks, '', doc.indent);
  return out.join(doc.eol) + (doc.finalNewline ? doc.eol : '');
}

// ---------------------------------------------------------------------------
// Editing — what a visual view calls. Every edit returns a new doc.
// ---------------------------------------------------------------------------

/**
 * A path to a block: indexes into nested lists. A step is either a number
 * (index in the current list) or a list name inside the current block
 * (`then`, `else`, `body`, `rescue`, `elif:<n>`).
 */
export type BlockPath = (number | string)[];

function childList(b: Block, name: string): Block[] | null {
  if (name.startsWith('elif:') && b.kind === 'if') return b.elifs[Number(name.slice(5))]?.body ?? null;
  const v = (b as unknown as Record<string, unknown>)[name];
  return Array.isArray(v) && name !== 'lines' && name !== 'params' && name !== 'elifs' ? (v as Block[]) : null;
}

function clone(doc: BlockDoc): BlockDoc {
  return structuredClone(doc);
}

/** The list a path's last step indexes into, and that index. */
function locate(doc: BlockDoc, path: BlockPath): { list: Block[]; index: number } {
  let list = doc.blocks;
  let block: Block | null = null;
  for (let k = 0; k < path.length - 1; k++) {
    const step = path[k];
    if (typeof step === 'number') block = list[step] ?? null;
    else {
      const next = block ? childList(block, step) : null;
      if (!next) throw new Error(`no list "${step}" at ${path.slice(0, k + 1).join('/')}`);
      list = next;
      block = null;
    }
  }
  const last = path[path.length - 1];
  if (typeof last !== 'number') throw new Error('a block path ends with an index');
  return { list, index: last };
}

/** The block at a path. */
export function blockAt(doc: BlockDoc, path: BlockPath): Block {
  const { list, index } = locate(doc, path);
  const b = list[index];
  if (!b) throw new Error(`no block at ${path.join('/')}`);
  return b;
}

const ONE_LINE = /^[^\n\r]*$/;

/** Change one field of a block (an expression, condition, name, a comment's text, an island's lines…). */
export function editField(doc: BlockDoc, path: BlockPath, field: string, value: string | string[] | null): BlockDoc {
  const next = clone(doc);
  const b = blockAt(next, path) as unknown as Record<string, unknown>;
  if (field === 'kind' || (Array.isArray(b[field]) && field !== 'params' && field !== 'lines')) {
    throw new Error(`"${field}" is not an editable field`);
  }
  if (typeof value === 'string' && !ONE_LINE.test(value) && !continues(value)) {
    throw new Error('a field holds one statement: a line break only inside open brackets');
  }
  b[field] = value;
  return next;
}

/** Change the condition of an `else if` branch. */
export function editElif(doc: BlockDoc, path: BlockPath, n: number, cond: string): BlockDoc {
  if (!ONE_LINE.test(cond)) throw new Error('a condition holds one line');
  const next = clone(doc);
  const b = blockAt(next, path);
  if (b.kind !== 'if' || !b.elifs[n]) throw new Error('no such else-if branch');
  b.elifs[n].cond = cond;
  return next;
}

/** Give an `if` block an empty `else` branch, or (`on` false) drop its else branch. */
export function setElse(doc: BlockDoc, path: BlockPath, on: boolean): BlockDoc {
  const next = clone(doc);
  const b = blockAt(next, path);
  if (b.kind !== 'if') throw new Error('only an if block has an else branch');
  b.else = on ? (b.else ?? []) : null;
  if (!on) delete b.elseTrail;
  return next;
}

/** Insert a block before the position a path names (its list may be empty). */
export function insertBlock(doc: BlockDoc, path: BlockPath, block: Block): BlockDoc {
  const next = clone(doc);
  const { list, index } = locate(next, path);
  list.splice(Math.max(0, Math.min(index, list.length)), 0, structuredClone(block));
  return next;
}

export function removeBlock(doc: BlockDoc, path: BlockPath): BlockDoc {
  const next = clone(doc);
  const { list, index } = locate(next, path);
  list.splice(index, 1);
  return next;
}

/** Move a block to another place (`to` is read in the doc before the move). */
export function moveBlock(doc: BlockDoc, from: BlockPath, to: BlockPath): BlockDoc {
  if (to.length > from.length && from.every((step, k) => to[k] === step)) {
    throw new Error('a block cannot move inside itself');
  }
  const block = blockAt(doc, from);
  return insertBlock(removeBlock(doc, from), adjustAfterRemove(to, from), block);
}

/** Where `p` points after removing at `at`. */
function adjustAfterRemove(p: BlockPath, at: BlockPath): BlockPath {
  return shift(p, at, -1);
}
function shift(p: BlockPath, at: BlockPath, by: number): BlockPath {
  const n = at.length - 1;
  if (p.length <= n) return p;
  for (let k = 0; k < n; k++) if (p[k] !== at[k]) return p;
  const pi = p[n], ai = at[n];
  if (typeof pi !== 'number' || typeof ai !== 'number') return p;
  if (by > 0 ? pi >= ai : pi > ai) {
    const q = p.slice();
    q[n] = pi + by;
    return q;
  }
  return p;
}

/** A new block of a kind, with placeholder fields a view fills in. */
export function newBlock(kind: BlockKind): Block {
  switch (kind) {
    case 'say': return { kind, expr: '""' };
    case 'set': return { kind, target: 'x', expr: '0' };
    case 'return': return { kind, expr: null };
    case 'throw': return { kind, expr: '"error"' };
    case 'break': return { kind };
    case 'continue': return { kind };
    case 'use': return { kind, path: 'lib.sdev' };
    case 'do': return { kind, expr: 'f()' };
    case 'comment': return { kind, text: ' note' };
    case 'blank': return { kind, text: '' };
    case 'island': return { kind, lines: [''] };
    case 'if': return { kind, cond: 'true', then: [], elifs: [], else: null };
    case 'while': return { kind, cond: 'true', body: [] };
    case 'foreach': return { kind, name: 'item', iter: '[]', body: [] };
    case 'func': return { kind, name: 'f', params: [], body: [] };
    case 'kind': return { kind, name: 'Thing', parent: null, body: [] };
    case 'attempt': return { kind, body: [], rescueName: 'err', rescue: [] };
  }
}

/** How much of a program the visual view shows as blocks rather than text islands. */
export function coverage(doc: BlockDoc): { lines: number; islandLines: number } {
  let islandLines = 0;
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (b.kind === 'island') islandLines += b.lines.length;
      for (const name of ['then', 'else', 'body', 'rescue']) {
        const c = childList(b, name);
        if (c) walk(c);
      }
      if (b.kind === 'if') b.elifs.forEach((e) => walk(e.body));
    }
  };
  walk(doc.blocks);
  const text = printBlocks(doc);
  const lines = text === '' ? 0 : text.split(doc.eol).length - (doc.finalNewline ? 1 : 0);
  return { lines, islandLines };
}
