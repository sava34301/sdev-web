// Lexer for sdev Cortex (cortex-spec.md §4).

import { DiagnosticBag, type Span } from './diagnostics';

export const MARKER = '#!sdev cortex';

export const KEYWORDS = new Set([
  'agent', 'approve', 'as', 'assistant', 'budget', 'break', 'const', 'continue', 'dataset',
  'effects', 'else', 'enum', 'eval', 'example', 'expect', 'false', 'fn', 'for', 'from_json',
  'human', 'if', 'import', 'in', 'let', 'match', 'model', 'net', 'none', 'on', 'over', 'prompt',
  'require', 'retries', 'return', 'schema', 'schema_json', 'stop', 'system', 'temperature',
  'test', 'todo', 'tool', 'tools', 'train', 'true', 'user', 'using', 'var', 'weight', 'when',
  'while',
]);

export type TokKind = 'ident' | 'type' | 'kw' | 'int' | 'num' | 'text' | 'op' | 'nl' | 'doc' | 'eof';

export interface TextPart {
  lit?: string;
  path?: string[];
  span?: Span;
}

export interface Token {
  kind: TokKind;
  value: string;
  span: Span;
  /** For text tokens: literal pieces and `{name.field}` interpolations. */
  parts?: TextPart[];
  /** Exact source text (text and number tokens), kept for the formatter. */
  raw?: string;
  endLine: number;
}

export interface Comment {
  line: number;
  text: string; // without the leading `//`
  trailing: boolean;
}

export interface LexResult {
  tokens: Token[];
  comments: Comment[];
}

// After these tokens a newline does not end the statement (§4).
const CONTINUES = new Set([
  ',', '(', '[', '+', '-', '*', '/', '%', '@', '==', '!=', '<', '<=', '>', '>=', '&&', '||',
  '=', '+=', '-=', '*=', '/=', '->', '=>', '..', ':', '!',
]);

const OPS3: string[] = [];
const OPS2 = ['..', '->', '=>', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/='];
const OPS1 = '+-*/%@=<>!?.,:()[]{}';

const INTERP_PATH = /^[a-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

export function lex(source: string, diags: DiagnosticBag): LexResult {
  const src = source.replace(/\r\n?/g, '\n');
  const tokens: Token[] = [];
  const comments: Comment[] = [];

  const firstNl = src.indexOf('\n');
  const first = (firstNl < 0 ? src : src.slice(0, firstNl)).replace(/[ \t]+$/, '');
  if (first !== MARKER) {
    diags.add('C0506', { line: 1, col: 1, len: Math.max(1, first.length) },
      `the first line must be exactly '${MARKER}'`, { fix: { op: 'replace_span', text: MARKER } });
    return { tokens: [{ kind: 'eof', value: '', span: { line: 1, col: 1, len: 0 }, endLine: 1 }], comments };
  }

  let i = firstNl < 0 ? src.length : firstNl + 1;
  let line = 2;
  let lineStart = i;
  let depth = 0; // ( and [ nesting: newlines inside do not end statements
  let lineHasCode = false;

  const col = () => i - lineStart + 1;
  const span = (startCol: number, len: number, l = line): Span => ({ line: l, col: startCol, len });
  const last = () => tokens[tokens.length - 1];
  const push = (t: Token) => {
    tokens.push(t);
    lineHasCode = true;
  };

  while (i < src.length) {
    const c = src[i];

    if (c === '\n') {
      const prev = last();
      const suppress = depth > 0 || !prev || prev.kind === 'nl' ||
        (prev.kind === 'op' && CONTINUES.has(prev.value));
      if (!suppress) tokens.push({ kind: 'nl', value: '\n', span: span(col(), 1), endLine: line });
      i++;
      line++;
      lineStart = i;
      lineHasCode = false;
      continue;
    }
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }

    // Comments and doc comments.
    if (c === '/' && src[i + 1] === '/') {
      let end = src.indexOf('\n', i);
      if (end < 0) end = src.length;
      const body = src.slice(i, end);
      if (body.startsWith('///') && !lineHasCode) {
        const text = body.slice(3).replace(/^ /, '').replace(/[ \t]+$/, '');
        tokens.push({ kind: 'doc', value: text, span: span(col(), body.length), endLine: line });
        lineHasCode = true;
      } else {
        comments.push({ line, text: body.slice(2).replace(/^ /, '').replace(/[ \t]+$/, ''), trailing: lineHasCode });
      }
      i = end;
      continue;
    }

    const startCol = col();
    const startLine = line;

    // Text literals.
    if (c === '"') {
      const triple = src.startsWith('"""', i);
      let j = triple ? i + 3 : i + 1;
      let closed = false;
      while (j < src.length) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (triple && src.startsWith('"""', j)) {
          closed = true;
          break;
        }
        if (!triple && src[j] === '"') {
          closed = true;
          break;
        }
        if (!triple && src[j] === '\n') break;
        j++;
      }
      if (!closed) {
        diags.add('C0508', span(startCol, 1), 'this text is not closed');
        return { tokens: [...tokens, eof(line)], comments };
      }
      const endQuote = triple ? j + 3 : j + 1;
      const raw = src.slice(i, endQuote);
      let body = src.slice(triple ? i + 3 : i + 1, j);
      if (triple) body = dedent(body);
      const parts = parseTextBody(body, startLine, startCol, diags);
      if (!parts) return { tokens: [...tokens, eof(line)], comments };
      // Count newlines inside the literal.
      for (let k = i; k < endQuote; k++) {
        if (src[k] === '\n') {
          line++;
          lineStart = k + 1;
        }
      }
      push({ kind: 'text', value: body, raw, parts, span: span(startCol, raw.length, startLine), endLine: line });
      i = endQuote;
      continue;
    }

    // Numbers.
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9_]/.test(src[j])) j++;
      let isNum = false;
      if (src[j] === '.' && /[0-9]/.test(src[j + 1] ?? '')) {
        isNum = true;
        j++;
        while (j < src.length && /[0-9_]/.test(src[j])) j++;
      }
      if ((src[j] === 'e' || src[j] === 'E') && /[0-9+-]/.test(src[j + 1] ?? '')) {
        let k = j + 1;
        if (src[k] === '+' || src[k] === '-') k++;
        if (/[0-9]/.test(src[k] ?? '')) {
          isNum = true;
          j = k;
          while (j < src.length && /[0-9]/.test(src[j])) j++;
        }
      }
      const raw = src.slice(i, j);
      push({ kind: isNum ? 'num' : 'int', value: raw.replace(/_/g, ''), raw, span: span(startCol, raw.length), endLine: line });
      i = j;
      continue;
    }

    // Identifiers, type names and keywords.
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      const word = src.slice(i, j);
      const kind: TokKind = KEYWORDS.has(word) ? 'kw' : /^[A-Z]/.test(word) ? 'type' : 'ident';
      push({ kind, value: word, span: span(startCol, word.length), endLine: line });
      i = j;
      continue;
    }

    // Operators.
    let op = OPS3.find((o) => src.startsWith(o, i)) ?? OPS2.find((o) => src.startsWith(o, i));
    if (!op && OPS1.includes(c)) op = c;
    if (op) {
      if (op === '(' || op === '[') depth++;
      if ((op === ')' || op === ']') && depth > 0) depth--;
      push({ kind: 'op', value: op, span: span(startCol, op.length), endLine: line });
      i += op.length;
      continue;
    }

    diags.add('C0504', span(startCol, 1), `unexpected character '${c}'`);
    return { tokens: [...tokens, eof(line)], comments };
  }

  if (last() && last().kind !== 'nl') tokens.push({ kind: 'nl', value: '\n', span: span(col(), 0), endLine: line });
  tokens.push(eof(line));
  return { tokens, comments };
}

function eof(line: number): Token {
  return { kind: 'eof', value: '', span: { line, col: 1, len: 0 }, endLine: line };
}

/** Remove the common indentation of a triple-quoted text (§4). */
export function dedent(body: string): string {
  let lines = body.split('\n');
  if (lines.length > 1 && lines[0].trim() === '') lines = lines.slice(1);
  if (lines.length > 1 && lines[lines.length - 1].trim() === '') lines = lines.slice(0, -1);
  const indents = lines.filter((l) => l.trim() !== '').map((l) => /^[ \t]*/.exec(l)![0].length);
  const common = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(Math.min(common, /^[ \t]*/.exec(l)![0].length))).join('\n');
}

function parseTextBody(body: string, line: number, col: number, diags: DiagnosticBag): TextPart[] | null {
  const parts: TextPart[] = [];
  let lit = '';
  for (let k = 0; k < body.length; k++) {
    const ch = body[k];
    if (ch === '\\') {
      const nx = body[k + 1];
      const map: Record<string, string> = { n: '\n', t: '\t', '\\': '\\', '"': '"', '{': '{', '}': '}' };
      if (nx === undefined || !(nx in map)) {
        diags.add('C0509', { line, col, len: 2 }, `unknown escape '\\${nx ?? ''}' (use \\n \\t \\\\ \\" \\{ \\})`);
        return null;
      }
      lit += map[nx];
      k++;
      continue;
    }
    if (ch === '{') {
      const end = body.indexOf('}', k);
      const inner = end < 0 ? '' : body.slice(k + 1, end).trim();
      if (end < 0 || !INTERP_PATH.test(inner)) {
        diags.add('C0503', { line, col, len: 1 },
          'only a name or name.field may go inside {} in text; write \\{ for a literal brace');
        return null;
      }
      if (lit) parts.push({ lit });
      lit = '';
      parts.push({ path: inner.split('.'), span: { line, col, len: 1 } });
      k = end;
      continue;
    }
    if (ch === '}') {
      diags.add('C0503', { line, col, len: 1 }, "a '}' in text must be written \\}");
      return null;
    }
    lit += ch;
  }
  if (lit || parts.length === 0) parts.push({ lit });
  return parts;
}
