// Shapes are memory layouts, not sentences to read: while the understander
// reads a file, its shape blocks are set aside like board blocks and every
// view (`Shape at addr`) becomes a call the rules leave alone. The reading
// then gets them back in whichever form it came out in (classic `::` … `;;`
// and `forge x be Shape at a`, or v2 `shape` … `end` and `set x to Shape at
// a`), so a loose line elsewhere in the file is read without ever touching a
// layout. Line numbers are kept: a block becomes a marker comment plus blank
// lines.
import { Lexer } from '@/lang/core/lexer';
import { Parser } from '@/lang/core/parser';
import { sdevValidateSyntax } from './sdev-engine';

const MARK = '# sdev:shape-block ';
const CALL = '__shape_at_';

export interface ShapeBlock {
  /** the block as written, head to closing line */
  lines: string[];
  /** written the classic way (`::` … `;;`) */
  classic: boolean;
}

export interface MaskedShapes {
  source: string;
  /** the file before masking */
  original: string;
  blocks: ShapeBlock[];
  /** shape names and their stand-in calls: names the reading must treat as defined */
  names: string[];
  /** views: variable -> how the author began the line that made it (`forge r be `, `p be `, `set r to `) */
  views: Map<string, string>;
}

function code(line: string): string {
  const a = line.indexOf('//');
  const b = line.indexOf('#');
  const cuts = [a, b].filter((x) => x >= 0);
  return (cuts.length ? line.slice(0, Math.min(...cuts)) : line).trim();
}

const CLASSIC_HEAD = /^shape\s+([A-Za-z_]\w*)\s*::$/;
const V2_HEAD = /^shape\s+([A-Za-z_]\w*)$/;

/** Set every shape block and view aside. A file without shapes comes back unchanged. */
export function maskShapes(source: string): MaskedShapes {
  if (!source.includes('shape')) return { source, original: source, blocks: [], names: [], views: new Map() };
  const lines = source.split('\n');
  const blocks: ShapeBlock[] = [];
  const shapeNames: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const head = code(lines[i]);
    const classic = CLASSIC_HEAD.exec(head);
    const v2 = classic ? null : V2_HEAD.exec(head);
    if (!classic && !v2) continue;
    const close = classic ? ';;' : 'end';
    let j = i + 1;
    while (j < lines.length && code(lines[j]) !== close) j++;
    if (j >= lines.length) continue; // unclosed: not a block, the reading sees it as written
    blocks.push({ lines: lines.slice(i, j + 1), classic: !!classic });
    shapeNames.push((classic ?? v2)![1]);
    lines[i] = MARK + (blocks.length - 1);
    for (let k = i + 1; k <= j; k++) lines[k] = '';
    i = j;
  }
  if (!blocks.length) return { source, original: source, blocks: [], names: [], views: new Map() };
  const alt = shapeNames.join('|');
  const view = new RegExp(`\\b(be|to)(\\s+)(${alt})\\s+at\\s+(.*?)(\\s*(?:\\/\\/.*|#.*)?)$`);
  const viewLine = new RegExp(`^\\s*((?:forge\\s+)?([A-Za-z_]\\w*)\\s+be\\s+|set\\s+([A-Za-z_]\\w*)\\s+to\\s+)(?:${alt})\\s+at\\b`);
  const views = new Map<string, string>();
  for (let i = 0; i < lines.length; i++) {
    const v = viewLine.exec(lines[i]);
    if (v && !views.has(v[2] ?? v[3])) views.set(v[2] ?? v[3], v[1]);
    lines[i] = lines[i].replace(view, (_m, verb, sp, name, addr, tail) => `${verb}${sp}${CALL}${name}(${addr})${tail}`);
  }
  // size_of exists only through the shapes desugar, so it is defined whenever shapes are
  return { source: lines.join('\n'), original: source, blocks, names: ['size_of', ...shapeNames, ...shapeNames.map((n) => CALL + n)], views };
}

function parsesClassic(source: string): boolean {
  try { new Parser(new Lexer(source).tokenize()).parse(); return true; } catch { return false; }
}

// The v2 syntax check does not know shape blocks: check the file with them set aside.
function parsesV2(source: string): boolean {
  const r = sdevValidateSyntax(maskShapes(source).source);
  return r !== null && r.valid;
}

// `shape N ::` … `;;` ↔ `shape N` … `end`, keeping indentation and comments.
function inForm(block: ShapeBlock, classic: boolean): string[] {
  if (block.classic === classic) return block.lines;
  const last = block.lines.length - 1;
  return block.lines.map((line, k) => {
    if (k === 0) return classic ? line.replace(/^(\s*shape\s+[A-Za-z_]\w*)/, '$1 ::') : line.replace(/^(\s*shape\s+[A-Za-z_]\w*)\s*::/, '$1');
    if (k === last) return classic ? line.replace(/\bend\b/, ';;') : line.replace(';;', 'end');
    return line;
  });
}

// `__shape_at_N(expr)` → `N at expr`; null when a call has lost its parentheses.
function restoreViews(source: string): string | null {
  let out = '';
  let at = 0;
  for (;;) {
    const i = source.indexOf(CALL, at);
    if (i < 0) return out + source.slice(at);
    const open = source.indexOf('(', i);
    const name = source.slice(i + CALL.length, open);
    if (open < 0 || !/^[A-Za-z_]\w*$/.test(name)) return null;
    let depth = 0;
    let j = open;
    let quote = '';
    for (; j < source.length; j++) {
      const c = source[j];
      if (quote) { if (c === '\\') j++; else if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") quote = c;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
      else if (c === '\n') return null;
    }
    if (j >= source.length) return null;
    out += source.slice(at, i) + name + ' at ' + source.slice(open + 1, j).trim();
    at = j + 1;
  }
}

/**
 * Put the shapes back into a reading of the masked file. Returns null when
 * the reading lost a block or a view, or does not hold together with them
 * back — the caller then keeps the file as written.
 */
export function unmaskShapes(source: string, masked: MaskedShapes): string | null {
  if (!masked.blocks.length) return source;
  if (source === masked.source) return masked.original;
  const views = restoreViews(source);
  if (views === null) return null;
  const lines = views.split('\n');
  const where: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(?:#|\/\/)\s*sdev:shape-block (\d+)\s*$/.exec(lines[i]);
    if (m) where[Number(m[1])] = i;
  }
  if (masked.blocks.some((_, k) => where[k] === undefined)) return null;
  const build = (classic: boolean) => {
    const out = [...lines];
    masked.blocks.forEach((b, k) => {
      const text = inForm(b, classic);
      const at = where[k];
      // the block's blank lines are still below its marker unless the reading moved things
      const room = out.slice(at + 1, at + text.length).every((l) => l.trim() === '');
      out.splice(at, room ? text.length : 1, ...text);
    });
    return (classic ? classicViews(out, masked) : out).join('\n');
  };
  // The blocks keep the form they were written in whenever the file holds
  // together that way, and switch only when the reading needs the other form.
  const own = masked.blocks[0].classic;
  const asWritten = build(own);
  if (parsesClassic(asWritten) || parsesV2(asWritten)) return asWritten;
  const other = build(!own);
  return parsesClassic(other) || parsesV2(other) ? other : null;
}

// A reading may spell assignments the v2 way (`set x to …`), which the classic
// shape pass does not take: in classic form, a line that makes a view goes
// back to the way its author began it, and a field write becomes `x.f be v`.
function classicViews(lines: string[], masked: MaskedShapes): string[] {
  if (!masked.views.size) return lines;
  const names = masked.blocks.map((b) => (CLASSIC_HEAD.exec(code(b.lines[0])) ?? V2_HEAD.exec(code(b.lines[0])))![1]);
  const make = new RegExp(`^(\\s*)set\\s+([A-Za-z_]\\w*)\\s+to\\s+(?=(?:${names.join('|')})\\s+at\\b)`);
  const write = /^(\s*)set\s+([A-Za-z_]\w*)((?:\.[A-Za-z_]\w*|\[[^\]]*\])+)\s+to\s+/;
  return lines.map((line) => {
    const m = make.exec(line);
    if (m && masked.views.has(m[2])) {
      const own = masked.views.get(m[2])!;
      const prefix = own.startsWith('set') ? `forge ${m[2]} be ` : own.trimStart();
      return m[1] + prefix + line.slice(m[0].length);
    }
    const w = write.exec(line);
    if (w && masked.views.has(w[2])) return `${w[1]}${w[2]}${w[3]} be ${line.slice(w[0].length)}`;
    return line;
  });
}
