/**
 * sdev language server — the protocol logic, independent of the transport.
 *
 * `sdev lsp` (cli/commands/lsp.ts) frames these messages over stdio. Every
 * answer comes from code the IDE already uses, so an editor speaking LSP sees
 * what the IDE shows:
 *   diagnostics  lintEditorFile   (src/components/ide/lintSdev.ts)
 *   hover        getHoverDoc + examplesFor (same text as the IDE hover)
 *   outline      extractSymbols   (src/lang/tools/symbols.ts)
 *   definition   extractSymbols over the open files
 *   formatting   formatSdev / formatCortexSelf (same as `sdev fmt`)
 */
import { lintEditorFile, isCortexHeader, type Problem } from '@/components/ide/lintSdev';
import { getHoverDoc } from '@/lang/registry/builtin-docs';
import { examplesFor } from '@/lang/tools/examples';
import { extractSymbols, type SymbolItem } from '@/lang/tools/symbols';
import { formatSdev } from '@/lang/tools/formatter';
import { readSignature, repairSignature, stripSignature } from '@/lang/dialect/signature';

export interface LspMessage {
  jsonrpc: '2.0';
  id?: number | string | null;
  method?: string;
  params?: any;
  result?: unknown;
  error?: { code: number; message: string };
}

export interface LspHost {
  /** Send a message (response or notification) to the editor. */
  send(msg: LspMessage): void;
  /** Other files of the workspace, for Cortex imports (relative path -> source). */
  workspaceFiles?(uri: string): Record<string, string>;
  /** Called on `exit`. */
  exit?(code: number): void;
}

interface Doc { uri: string; text: string; version: number }

const SYMBOL_KIND: Record<SymbolItem['kind'], number> = { function: 12, class: 5, variable: 13, method: 6, board: 2 };
const SEVERITY: Record<Problem['severity'], number> = { error: 1, warning: 2, info: 3 };

export function uriToName(uri: string): string {
  const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
  return path.split(/[\\/]/).pop() || 'main.sdev';
}

const IDENT_CHAR = /[\p{L}\p{N}_]/u;

/** The identifier under (line, character), or null — supports all Unicode scripts (Cyrillic, Greek, CJK, etc.). */
export function wordAt(text: string, line: number, character: number): string | null {
  const row = text.split(/\r?\n/)[line];
  if (row == null) return null;
  let s = Math.min(character, row.length), e = s;
  while (s > 0 && IDENT_CHAR.test(row[s - 1])) s--;
  while (e < row.length && IDENT_CHAR.test(row[e])) e++;
  return s === e ? null : row.slice(s, e);
}

function lineRange(text: string, line: number, col?: number) {
  const rows = text.split(/\r?\n/);
  const l = Math.max(0, Math.min(line - 1, rows.length - 1));
  const row = rows[l] ?? '';
  const indent = row.length - row.trimStart().length;
  const start = col ? Math.max(0, col - 1) : indent;
  return { start: { line: l, character: start }, end: { line: l, character: Math.max(start, row.length) } };
}

/** Hover text: the same title, doc and examples the IDE hover shows. */
export function hoverText(text: string, word: string): string | null {
  const source = stripSignature(text);
  const examples = examplesFor(source, word);
  const own = extractSymbols(source).find((s) => s.name === word || s.name.endsWith('.' + word));
  const doc = getHoverDoc(word)
    ?? (own ? { title: `${own.name}${own.detail && own.kind !== 'variable' ? own.detail : ''} — your ${own.kind}`, doc: '' } : null)
    ?? (examples.length ? { title: `${word}(…) — your function`, doc: '' } : null);
  if (!doc) return null;
  const ex = examples.length
    ? `\n\nExamples (run with \`sdev test\`):\n\n\`\`\`sdev\n${examples.map((e) => `${e.expr} is ${e.expected}`).join('\n')}\n\`\`\``
    : '';
  return `**${doc.title}**${doc.doc ? '\n\n' + doc.doc : ''}${ex}`;
}

/** Same formatting as `sdev fmt`: keeps a file signature valid. */
export async function formatText(text: string, name: string): Promise<string | null> {
  const plain = stripSignature(text);
  if (isCortexHeader(plain)) {
    const { formatCortexSelf } = await import('@/lang-bridge/cortex-self');
    const res = await formatCortexSelf(plain, name);
    return res.ok && res.text ? res.text : null;
  }
  const formatted = formatSdev(plain);
  const sig = readSignature(text);
  return sig ? repairSignature(text.split('\n')[0] + '\n' + formatted) : formatted;
}

export function createLspServer(host: LspHost) {
  const docs = new Map<string, Doc>();
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  let shutdown = false;

  const reply = (id: LspMessage['id'], result: unknown) => host.send({ jsonrpc: '2.0', id: id ?? null, result });
  const fail = (id: LspMessage['id'], code: number, message: string) => host.send({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

  async function diagnose(uri: string): Promise<void> {
    const doc = docs.get(uri);
    if (!doc) return;
    const version = doc.version;
    const plain = stripSignature(doc.text);
    let problems: Problem[];
    try {
      problems = await lintEditorFile(plain, {
        fileName: uriToName(uri),
        workspaceFiles: isCortexHeader(plain) ? { ...host.workspaceFiles?.(uri), ...openFiles() } : undefined,
      });
    } catch (e) {
      problems = [{ severity: 'error', line: 1, message: `sdev lsp: ${(e as Error).message}` }];
    }
    const now = docs.get(uri);
    if (!now || now.version !== version) return; // a newer edit is on its way
    // The signature line is stripped before linting, so shift lines back.
    const shift = plain === doc.text ? 0 : doc.text.split('\n').length - plain.split('\n').length;
    host.send({
      jsonrpc: '2.0',
      method: 'textDocument/publishDiagnostics',
      params: {
        uri,
        version,
        diagnostics: problems.map((p) => ({
          range: lineRange(doc.text, p.line + shift, p.col),
          severity: SEVERITY[p.severity],
          source: 'sdev',
          message: p.message,
        })),
      },
    });
  }

  function schedule(uri: string, delay = 150): void {
    clearTimeout(pending.get(uri));
    pending.set(uri, setTimeout(() => { pending.delete(uri); void diagnose(uri); }, delay));
  }

  function openFiles(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const d of docs.values()) out[uriToName(d.uri)] = stripSignature(d.text);
    return out;
  }

  function symbolsOf(doc: Doc) {
    const shift = doc.text.split('\n').length - stripSignature(doc.text).split('\n').length;
    return extractSymbols(stripSignature(doc.text)).map((s) => ({ ...s, line: s.line + shift }));
  }

  async function handle(msg: LspMessage): Promise<void> {
    const { id, method, params } = msg;
    if (!method) return; // a response to something we never asked
    const isRequest = id !== undefined;
    if (shutdown && method !== 'exit') { if (isRequest) fail(id, -32600, 'server is shut down'); return; }
    try {
      switch (method) {
        case 'initialize':
          return reply(id, {
            capabilities: {
              textDocumentSync: { openClose: true, change: 1 },
              hoverProvider: true,
              documentSymbolProvider: true,
              definitionProvider: true,
              documentFormattingProvider: true,
            },
            serverInfo: { name: 'sdev' },
          });
        case 'initialized':
          return;
        case 'shutdown':
          shutdown = true;
          for (const t of pending.values()) clearTimeout(t);
          return reply(id, null);
        case 'exit':
          return host.exit?.(shutdown ? 0 : 1);
        case 'textDocument/didOpen': {
          const { uri, text, version } = params.textDocument;
          docs.set(uri, { uri, text, version: version ?? 0 });
          return schedule(uri, 0);
        }
        case 'textDocument/didChange': {
          const doc = docs.get(params.textDocument.uri);
          if (!doc) return;
          const last = params.contentChanges[params.contentChanges.length - 1];
          if (last && !last.range) doc.text = last.text;
          doc.version = params.textDocument.version ?? doc.version + 1;
          return schedule(doc.uri);
        }
        case 'textDocument/didSave':
          return;
        case 'textDocument/didClose': {
          const uri = params.textDocument.uri;
          docs.delete(uri);
          clearTimeout(pending.get(uri));
          host.send({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: [] } });
          return;
        }
        case 'textDocument/hover': {
          const doc = docs.get(params.textDocument.uri);
          const word = doc && wordAt(doc.text, params.position.line, params.position.character);
          const value = word ? hoverText(doc!.text, word) : null;
          return reply(id, value ? { contents: { kind: 'markdown', value } } : null);
        }
        case 'textDocument/documentSymbol': {
          const doc = docs.get(params.textDocument.uri);
          if (!doc) return reply(id, []);
          return reply(id, symbolsOf(doc).map((s) => {
            const range = lineRange(doc.text, s.line);
            return { name: s.name, detail: s.detail ?? '', kind: SYMBOL_KIND[s.kind], range, selectionRange: range };
          }));
        }
        case 'textDocument/definition': {
          const doc = docs.get(params.textDocument.uri);
          const word = doc && wordAt(doc.text, params.position.line, params.position.character);
          if (!doc || !word) return reply(id, null);
          const order = [doc, ...[...docs.values()].filter((d) => d !== doc)];
          for (const d of order) {
            const hit = symbolsOf(d).find((s) => s.kind !== 'board' && (s.name === word || s.name.endsWith('.' + word)));
            if (hit) return reply(id, { uri: d.uri, range: lineRange(d.text, hit.line) });
          }
          return reply(id, null);
        }
        case 'textDocument/formatting': {
          const doc = docs.get(params.textDocument.uri);
          if (!doc) return reply(id, []);
          let next = await formatText(doc.text, uriToName(doc.uri));
          if (next == null) return reply(id, []);
          if (doc.text.endsWith('\n') && !next.endsWith('\n')) next += '\n';
          if (next === doc.text) return reply(id, []);
          const rows = doc.text.split('\n');
          return reply(id, [{
            range: { start: { line: 0, character: 0 }, end: { line: rows.length - 1, character: rows[rows.length - 1].length } },
            newText: next,
          }]);
        }
        default:
          if (isRequest) fail(id, -32601, `sdev lsp does not handle ${method}`);
      }
    } catch (e) {
      if (isRequest) fail(id, -32603, (e as Error).message);
    }
  }

  return { handle, docs };
}
