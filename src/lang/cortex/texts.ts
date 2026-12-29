/**
 * Texts are set aside while `mixed.ts` rewrites a program, and put back after.
 *
 * The rewriting works on lines and patterns, and a text may hold anything that
 * looks like code (`"a equals b"`, `"todo: milk"`, `"{"`, whole lines between
 * `"""`). So each text is first swapped for a small mark in quotes. The rules
 * then see a text without seeing into it, and nothing can change its words.
 * Comments between `/*` and `*\/` are set aside the same way.
 */

import { dedent } from './lexer';

export interface SetAsideText {
  /** exactly as the author wrote it, with quotes and prefix */
  raw: string;
  /** `f"…"`, `r"…"` or `b"…"` of classic sdev */
  prefix: '' | 'f' | 'r' | 'b';
  quote: '"' | "'" | '`';
  triple: boolean;
  /** what stands between the quotes, escapes untouched */
  body: string;
}

const LITERAL = '\uE000';
const READS_NAMES = '\uE001';
const END = '\uE002';
const MARK = /"([\uE000\uE001])(\d+)\uE002"/g;
const COMMENT_MARK = /\/\*\uE003(\d+)\uE002\*\//g;

export interface SetAside {
  source: string;
  texts: SetAsideText[];
  comments: string[];
}

/** Swap every text of `source` for a mark. Line comments stay as they are; what goes over several lines becomes one line. */
export function setTextsAside(source: string): SetAside {
  const texts: SetAsideText[] = [];
  const comments: string[] = [];
  let out = '';
  let i = 0;
  const lineEnd = (from: number): number => {
    const at = source.indexOf('\n', from);
    return at < 0 ? source.length : at;
  };

  while (i < source.length) {
    const c = source[i];
    if (c === '#' || (c === '/' && source[i + 1] === '/')) {
      const end = lineEnd(i);
      out += source.slice(i, end);
      i = end;
      continue;
    }
    if (c === '/' && source[i + 1] === '*' && source.indexOf('*/', i + 2) > 0) {
      const end = source.indexOf('*/', i + 2) + 2;
      comments.push(source.slice(i, end));
      out += `/*\uE003${comments.length - 1}${END}*/`;
      i = end;
      continue;
    }
    if (c !== '"' && c !== "'" && c !== '`') {
      out += c;
      i++;
      continue;
    }

    const before = /(?:^|[^A-Za-z0-9_])([fFrRbB])$/.exec(out.slice(-2));
    // The apostrophe of "don't" in a loosely written line opens no text.
    if (c === "'" && !before && /[A-Za-z0-9_]$/.test(out)) {
      out += c;
      i++;
      continue;
    }

    const triple = source.startsWith(c.repeat(3), i);
    const close = triple ? c.repeat(3) : c;
    const start = i + close.length;
    let j = start;
    let closed = false;
    while (j < source.length) {
      if (source[j] === '\\') { j += 2; continue; }
      if (source.startsWith(close, j)) { closed = true; break; }
      if (source[j] === '\n' && !triple && c !== '`') break;
      j++;
    }
    if (!closed) {
      // Not closed: the compiler reports it, so leave the line as it is.
      const end = lineEnd(i);
      out += source.slice(i, end);
      i = end;
      continue;
    }

    const prefix = before ? before[1] : '';
    if (prefix) out = out.slice(0, -1);
    const end = j + close.length;
    texts.push({
      raw: prefix + source.slice(i, end),
      prefix: prefix.toLowerCase() as SetAsideText['prefix'],
      quote: c,
      triple,
      body: source.slice(start, j),
    });
    out += `"${LITERAL}${texts.length - 1}${END}"`;
    i = end;
  }
  return { source: out, texts, comments };
}

/** Note that the texts in this piece of code follow Cortex and v2, where `{name}` stands for a value. */
export function textsReadNames(code: string): string {
  return code.replace(MARK, (_m, _kind, n) => `"${READS_NAMES}${n}${END}"`);
}

/** Put the texts back, each written by `render`, and the comments as they were. */
export function putTextsBack(
  code: string,
  aside: SetAside,
  render: (text: SetAsideText, readsNames: boolean) => string,
): string {
  return code
    .replace(COMMENT_MARK, (mark, n) => aside.comments[Number(n)] ?? mark)
    .replace(MARK, (mark, kind, n) => {
      const text = aside.texts[Number(n)];
      return text ? render(text, kind === READS_NAMES) : mark;
    });
}

/** The value of a classic sdev text: the same escapes as `scanString` in `core/lexer.ts`. */
function classicValue(text: SetAsideText): string {
  if (text.prefix === 'r') return text.body;
  const named: Record<string, string> = {
    n: '\n', t: '\t', r: '\r', '0': '\0', a: '\x07', b: '\b', f: '\f', v: '\v',
  };
  return text.body.replace(
    /\\(?:u\{([^}]*)\}|x([0-9A-Fa-f]{0,2})|([\s\S]))/g,
    (_m, point: string | undefined, hex: string | undefined, one: string | undefined) => {
      if (point !== undefined) return String.fromCodePoint(parseInt(point, 16) || 0);
      if (hex !== undefined) return String.fromCharCode(parseInt(hex, 16) || 0);
      return named[one!] ?? one!;
    },
  );
}

/**
 * The text as Cortex writes it. A text Cortex has no form for (`f"…"`, `b"…"`,
 * a control character) stays as written: Cortex then refuses the program and
 * the line-by-line translation, which keeps classic texts, takes over.
 */
export function asCortexText(text: SetAsideText, readsNames: boolean): string {
  if (text.prefix === 'f' || text.prefix === 'b') return text.raw;
  if (readsNames && text.quote === '"' && !text.prefix) return text.raw;
  const value = classicValue(text);
  if (/[\x00-\x08\x0b-\x1f]/.test(value)) return text.raw;
  const body = value
    .replace(/[\\"{}]/g, '\\$&')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  return `"${body}"`;
}

/** The text in quotes on one line, as Cortex reads it (`"""` loses its common indentation). */
export function onOneLine(text: SetAsideText): string {
  if (!text.triple) return text.raw;
  const body = dedent(text.body)
    .replace(/\\[\s\S]|"/g, (m) => (m === '"' ? '\\"' : m))
    .replace(/\n/g, '\\n');
  return `"${body}"`;
}
