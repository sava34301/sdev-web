/**
 * `sdev lsp` — a real LSP session over stdio against the built CLI.
 * Diagnostics must equal what the IDE shows (lintEditorFile) for the same file.
 *   npm run test:lsp
 */
import { spawn, execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { lintEditorFile } from '../src/components/ide/lintSdev';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n       got:      ${a}\n       expected: ${e}`); }
}

const root = resolve(import.meta.dirname ?? process.cwd(), '..');
execFileSync(process.execPath, [resolve(root, 'scripts/build-cli.mjs')], { stdio: 'ignore' });
const child = spawn(process.execPath, [resolve(root, 'bin/sdev.mjs'), 'lsp'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, SDEV_NO_UPDATE_CHECK: '1' } });

let buf = Buffer.alloc(0);
const waiting: Array<{ match: (m: any) => boolean; done: (m: any) => void }> = [];
child.stdout.on('data', (chunk: Buffer) => {
  buf = Buffer.concat([buf, chunk]);
  for (;;) {
    const end = buf.indexOf('\r\n\r\n');
    if (end < 0) return;
    const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, end).toString())![1]);
    if (buf.length < end + 4 + len) return;
    const msg = JSON.parse(buf.subarray(end + 4, end + 4 + len).toString());
    buf = buf.subarray(end + 4 + len);
    const i = waiting.findIndex((w) => w.match(msg));
    if (i >= 0) waiting.splice(i, 1)[0].done(msg);
  }
});
function send(msg: object) {
  const body = JSON.stringify({ jsonrpc: '2.0', ...msg });
  child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}
function next(match: (m: any) => boolean, ms = 15000): Promise<any> {
  return new Promise((ok, bad) => {
    const t = setTimeout(() => bad(new Error('timed out waiting for the server')), ms);
    waiting.push({ match, done: (m) => { clearTimeout(t); ok(m); } });
  });
}
let nextId = 1;
async function request(method: string, params: object) {
  const id = nextId++;
  send({ id, method, params });
  return (await next((m) => m.id === id)).result;
}
const diagnosticsFor = (uri: string, version?: number) =>
  next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri && (version == null || m.params.version === version));

const init = await request('initialize', { processId: null, rootUri: null, capabilities: {} });
check('capabilities', Object.keys(init.capabilities).sort(), ['definitionProvider', 'documentFormattingProvider', 'documentSymbolProvider', 'hoverProvider', 'textDocumentSync']);
send({ method: 'initialized', params: {} });

// v1 file with problems: unclosed block, `=` instead of `be`, unclosed paren
const v1 = [
  'conjure add(a, b) ::',
  '  # example: add(2, 3) is 5',
  '  yield a + b',
  ';;',
  'forge total be add(1, 2)',
  'x = 4',
  'speak(total',
  'conjure loop_it() ::',
  '  speak("hi")',
].join('\n');
const uri = 'file:///tmp/lsp-test/main.sdev';
const firstDiag = diagnosticsFor(uri);
send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'sdev', version: 1, text: v1 } } });
const d1 = (await firstDiag).params.diagnostics;
const ide = await lintEditorFile(v1, { fileName: 'main.sdev' });
check('diagnostics equal the IDE (count)', d1.length, ide.length);
check('diagnostics equal the IDE (messages)', d1.map((d: any) => d.message), ide.map((p) => p.message));
check('diagnostics equal the IDE (lines)', d1.map((d: any) => d.range.start.line + 1), ide.map((p) => p.line));
check('severity mapping', d1.map((d: any) => d.severity), ide.map((p) => ({ error: 1, warning: 2, info: 3 })[p.severity]));

const hover = await request('textDocument/hover', { textDocument: { uri }, position: { line: 4, character: 15 } });
check('hover on own function shows its examples', /add\(2, 3\) is 5/.test(hover?.contents?.value ?? ''), true);
const hoverBuiltin = await request('textDocument/hover', { textDocument: { uri }, position: { line: 6, character: 2 } });
check('hover on builtin', /speak/.test(hoverBuiltin?.contents?.value ?? ''), true);

const symbols = await request('textDocument/documentSymbol', { textDocument: { uri } });
check('outline', symbols.map((s: any) => [s.name, s.kind, s.range.start.line]), [['add', 12, 0], ['total', 13, 4], ['loop_it', 12, 7]]);

const def = await request('textDocument/definition', { textDocument: { uri }, position: { line: 4, character: 15 } });
check('go to definition', [def?.uri, def?.range.start.line], [uri, 0]);

// a second file: definition across open files
const other = 'file:///tmp/lsp-test/other.sdev';
const otherDiag = diagnosticsFor(other);
send({ method: 'textDocument/didOpen', params: { textDocument: { uri: other, languageId: 'sdev', version: 1, text: 'speak(add(4, 5))\n' } } });
await otherDiag;
const def2 = await request('textDocument/definition', { textDocument: { uri: other }, position: { line: 0, character: 7 } });
check('definition in another open file', [def2?.uri, def2?.range.start.line], [uri, 0]);

// edit: fix everything — diagnostics clear
const fixed = 'conjure add(a, b) ::\n  yield a + b\n;;\nspeak(add(1, 2))\n';
const secondDiag = diagnosticsFor(uri, 2);
send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: fixed }] } });
check('edit updates diagnostics', (await secondDiag).params.diagnostics.map((d: any) => d.message), (await lintEditorFile(fixed)).map((p) => p.message));

// v2 file: formatting
const v2 = '#!sdev v2\nto greet with who\n    say "hi " + who\nend\ngreet with "Ana"\n';
const v2uri = 'file:///tmp/lsp-test/v2.sdev';
const v2Diag = diagnosticsFor(v2uri);
send({ method: 'textDocument/didOpen', params: { textDocument: { uri: v2uri, languageId: 'sdev', version: 1, text: v2 } } });
check('v2 diagnostics equal the IDE', (await v2Diag).params.diagnostics.map((d: any) => d.message), (await lintEditorFile(v2)).map((p) => p.message));
const edits = await request('textDocument/formatting', { textDocument: { uri: v2uri }, options: { tabSize: 2, insertSpaces: true } });
check('formatting returns one whole-file edit', Array.isArray(edits) && edits.length <= 1, true);
if (edits.length) check('formatting keeps the program', /say "hi " \+ who/.test(edits[0].newText), true);

// gaps (`todo`) are information, not mistakes
const gapUri = 'file:///tmp/lsp-test/gap.sdev';
const gapDiag = diagnosticsFor(gapUri);
send({ method: 'textDocument/didOpen', params: { textDocument: { uri: gapUri, languageId: 'sdev', version: 1, text: '#!sdev v2\nto pay with hours: number returns number\n  return todo\nend\nsay pay(3)\n' } } });
check('a gap is reported as information', (await gapDiag).params.diagnostics.map((d: any) => [d.severity, d.range.start.line + 1, d.message]), [[3, 3, 'still to do: a value of type number belongs here — these fit: hours']]);

const typeUri = 'file:///tmp/lsp-test/type.sdev';
const typeDiag = diagnosticsFor(typeUri);
send({ method: 'textDocument/didOpen', params: { textDocument: { uri: typeUri, languageId: 'sdev', version: 1, text: '#!sdev v2\nto pay with hours: todo returns number\n  return hours * 2\nend\nsay pay(3)\n' } } });
check('a missing type is reported as information', (await typeDiag).params.diagnostics.map((d: any) => [d.severity, d.range.start.line + 1, d.message]), [[3, 2, 'still to do: the type number belongs here (given on line 5)']]);

const closed = diagnosticsFor(v2uri);
send({ method: 'textDocument/didClose', params: { textDocument: { uri: v2uri } } });
check('close clears diagnostics', (await closed).params.diagnostics, []);

// Unicode / Cyrillic identifier hover & go-to-definition
const bgUri = 'file:///tmp/lsp-test/bg.sdev';
const bgSrc = '#!sdev v2\nto удвои with число\n  return число * 2\nend\nsay удвои(21)\n';
const bgDiag = diagnosticsFor(bgUri);
send({ method: 'textDocument/didOpen', params: { textDocument: { uri: bgUri, languageId: 'sdev', version: 1, text: bgSrc } } });
await bgDiag;
const bgDef = await request('textDocument/definition', { textDocument: { uri: bgUri }, position: { line: 4, character: 6 } });
check('Cyrillic identifier go-to-definition', [bgDef?.uri, bgDef?.range.start.line], [bgUri, 1]);

const unknown = nextId;
send({ id: unknown, method: 'textDocument/codeLens', params: {} });
check('unknown request answers an error', (await next((m) => m.id === unknown)).error?.code, -32601);

check('shutdown', await request('shutdown', {}), null);
const exited = new Promise<number | null>((ok) => child.on('exit', ok));
send({ method: 'exit' });
check('exit code', await exited, 0);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
