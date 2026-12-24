import { desugarClassicShapes } from '@/lang/core/shapes';
import { desugarShapes } from '@/lang-bridge/shapes.mjs';
import { catalogMessage, type MessageArgs, type MessageId } from '@/lang/diagnostics/messages';

export interface Problem {
  severity: 'error' | 'warning' | 'info';
  message: string;
  /** catalogue id + arguments, so the IDE can show the message in the reader's language and dialect */
  messageId?: MessageId;
  messageArgs?: MessageArgs;
  line: number;
  col?: number;
  file?: string;
}

export interface LintEditorOptions {
  /** True when a personal dialect is active in the IDE. */
  dialectActive?: boolean;
  /** Project-relative file name for Cortex diagnostics. */
  fileName?: string;
  /** Open workspace files (project-relative path -> stripped source) for Cortex imports. */
  workspaceFiles?: Record<string, string>;
}

export function isCortexHeader(code: string): boolean {
  const first = code.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0]?.trim() ?? '';
  return first === '#!sdev cortex';
}

/** Existing editor diagnostics after hardware blocks have been removed. */
export function lintEditorSource(code: string, opts: LintEditorOptions = {}): Problem[] {
  if (isCortexHeader(code)) return [];
  if (/^\s*(\/\/[^\n]*\n\s*)*!#ai\b/.test(code)) return lintCanonical(code, opts).filter((p) => p.severity === 'error');
  return lintCanonical(code, opts);
}

/** Ordinary files need no hardware reader or execution engine; Cortex loads its checker on demand. */
export async function lintEditorFile(code: string, opts: LintEditorOptions = {}): Promise<Problem[]> {
  if (isCortexHeader(code)) {
    const { compileCortexSelf, formatCortexSelf } = await import('@/lang-bridge/cortex-self');
    const file = opts.fileName || 'main.sdev';
    const ws = opts.workspaceFiles ?? {};
    const readFile = (relPath: string): string | null => {
      const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
      return ws[norm] ?? ws[relPath] ?? null;
    };
    const res = await compileCortexSelf({ file, source: code, vfsFiles: ws, readFile });
    const problems: Problem[] = res.diagnostics.map((d) => ({
      severity: d.severity === 'warning' ? 'warning' : 'error',
      line: d.span.line,
      col: d.span.col,
      file: d.file,
      message: `[${d.code}] ${d.message}${d.fix ? ` (fix: '${d.fix.text}')` : ''}`,
    }));
    if (res.ok) {
      const fmt = await formatCortexSelf(code, file);
      if (fmt.ok && fmt.text !== code.replace(/\r\n?/g, '\n')) {
        problems.push({
          severity: 'info',
          line: 1,
          col: 1,
          file,
          message: '[W0501] Module differs from canonical Cortex layout — click Format (Ctrl+Shift+I).',
        });
      }
    }
    return problems;
  }
  if (/^[ \t]*board\s+/m.test(code)) {
    const { stripBoardBlocks } = await import('@/lang/hardware/strip');
    code = stripBoardBlocks(code);
  }
  return lintEditorSource(code, opts);
}

function stripLineComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '#') return line.slice(0, i);
    if (ch === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
}

function caught(severity: Problem['severity'], line: number, messageId: MessageId, messageArgs: MessageArgs): Problem {
  return { severity, line, message: catalogMessage(messageId, messageArgs), messageId, messageArgs };
}

function lintCanonical(code: string, opts: LintEditorOptions = {}): Problem[] {
  const problems: Problem[] = [];
  const lines = code.split('\n');
  const isV2OrDialect =
    Boolean(opts.dialectActive) ||
    /^\s*#!sdev\s+v2\b/m.test(code) ||
    /^\s*#!dialect\b/m.test(code) ||
    (/^\s*(set\s+\S+\s+to|to\s+\S+|say\s+)/m.test(code) && !/::|;;/.test(code));

  let openBlocks = 0;
  let openParens = 0;
  let openBrackets = 0;
  let openString: string | null = null;
  let stringStartLine = 0;

  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    const line = rawLine;

    // Strip line comment (`//` or `#`, respecting quoted strings)
    const code = stripLineComment(line);

    // Tabs warning
    if (line.includes('\t')) {
      problems.push({ severity: 'info', line: lineNo, message: 'Tab character found — sdev recommends 2 spaces.' });
    }

    // Brackets / parens
    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      if (openString) {
        if (ch === '\\') { i++; continue; }
        if (ch === openString) openString = null;
        continue;
      }
      if (ch === '"' || ch === "'") { openString = ch; stringStartLine = lineNo; continue; }
      if (ch === '(') openParens++;
      else if (ch === ')') openParens--;
      else if (ch === '[') openBrackets++;
      else if (ch === ']') openBrackets--;
    }
    if (openString) {
      problems.push(caught('error', stringStartLine, 'unterminated-string', { line: stringStartLine }));
      openString = null;
    }

    if (!isV2OrDialect) {
      // Block tracking ::  / ;; (v1 only)
      const opens = (code.match(/::/g) || []).length;
      const closes = (code.match(/;;/g) || []).length;
      openBlocks += opens - closes;

      // Stylistic: 'forge' without 'be'
      if (/^\s*forge\s+\w+\s*$/.test(code) && !/=\s*/.test(code)) {
        problems.push({ severity: 'warning', line: lineNo, message: '"forge" declaration appears to be missing "be <value>".' });
      }
      // Probable typo: 'function' / 'def'
      if (/^\s*(def|function|var|let|const)\s+/.test(code)) {
        problems.push({ severity: 'error', line: lineNo, message: 'Use "conjure" for functions and "forge … be …" for variables in sdev.' });
      }
      // = vs be
      if (/[A-Za-z_]\w*\s*=\s*[^=]/.test(code) && !/equals|differs|<=|>=|!=/.test(code)) {
        problems.push({ severity: 'warning', line: lineNo, message: 'Use "be" for assignment in sdev (e.g. `x be 5`), not `=`.' });
      }
    }
  });

  if (openBlocks > 0) {
    problems.push(caught('error', lines.length, 'unclosed-blocks', { count: openBlocks, s: openBlocks === 1 ? '' : 's', closer: ';;' }));
  } else if (openBlocks < 0) {
    problems.push(caught('error', lines.length, 'extra-block-closers', { count: -openBlocks, closer: ';;' }));
  }
  if (openParens !== 0) {
    problems.push(openParens > 0
      ? caught('error', lines.length, 'unclosed-parens', { count: openParens })
      : caught('error', lines.length, 'extra-parens', { count: -openParens }));
  }
  if (openBrackets !== 0) {
    problems.push(openBrackets > 0
      ? caught('error', lines.length, 'unclosed-brackets', { count: openBrackets })
      : caught('error', lines.length, 'extra-brackets', { count: -openBrackets }));
  }

  if (!opts.dialectActive) problems.push(...shapeProblems(code));
  return problems.slice(0, 100);
}


/**
 * Shape mistakes (a bad field type, an unknown field, a name used two ways)
 * are reported live, by the same pass that compiles the file: classic blocks
 * (`shape Name ::`) through the classic lexer's pass, v2 blocks through v2's.
 */
function shapeProblems(code: string): Problem[] {
  const head = /^[ \t]*shape[ \t]+[A-Za-z_]\w*[ \t]*(::)?[ \t]*(?:(?:#|\/\/).*)?$/m.exec(code);
  if (!head) return [];
  try {
    if (head[1]) desugarClassicShapes(code); else desugarShapes(code);
    return [];
  } catch (e) {
    const line = typeof (e as { line?: unknown }).line === 'number' ? (e as { line: number }).line : 1;
    const message = (e instanceof Error ? e.message : String(e)).replace(/^\[line \d+(?:, col \d+)?\] /, '').replace(/^\[sdev v2\] line \d+: /, '');
    return [{ severity: 'error', line, message }];
  }
}
