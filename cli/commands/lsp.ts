/**
 * `sdev lsp` — the sdev language server over stdio (LSP, Content-Length framing).
 * Protocol logic lives in src/lang/tools/lsp.ts.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLspServer, type LspMessage } from '@/lang/tools/lsp';

/** Incremental Content-Length framing for a byte stream. */
export function createFrameReader(onMessage: (msg: LspMessage) => void) {
  let buf = Buffer.alloc(0);
  return (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const headerEnd = buf.indexOf('\r\n\r\n');
      if (headerEnd < 0) return;
      const header = buf.subarray(0, headerEnd).toString('ascii');
      const m = /content-length:\s*(\d+)/i.exec(header);
      if (!m) { buf = buf.subarray(headerEnd + 4); continue; }
      const len = Number(m[1]);
      if (buf.length < headerEnd + 4 + len) return;
      const body = buf.subarray(headerEnd + 4, headerEnd + 4 + len).toString('utf8');
      buf = buf.subarray(headerEnd + 4 + len);
      try { onMessage(JSON.parse(body)); } catch { /* ignore malformed frame */ }
    }
  };
}

export function frame(msg: LspMessage): string {
  const body = JSON.stringify(msg);
  return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
}

/** .sdev files next to (and below) an open file, for Cortex imports. */
function workspaceFiles(uri: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!uri.startsWith('file:')) return out;
  const root = dirname(fileURLToPath(uri));
  let budget = 300;
  const walk = (dir: string, depth: number) => {
    let entries: string[];
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries) {
      if (budget <= 0 || name.startsWith('.') || name === 'node_modules') continue;
      const full = join(dir, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) { if (depth < 4) walk(full, depth + 1); }
      else if (name.endsWith('.sdev') && st.size < 1_000_000) {
        budget--;
        try { out[relative(root, full).split(sep).join('/')] = readFileSync(full, 'utf8'); } catch { /* unreadable */ }
      }
    }
  };
  walk(root, 0);
  return out;
}

export function cmdLsp(): Promise<void> {
  return new Promise((resolveDone) => {
    const server = createLspServer({
      send: (msg) => process.stdout.write(frame(msg)),
      workspaceFiles,
      exit: (code) => { resolveDone(); process.exit(code); },
    });
    // stdout belongs to the protocol: keep stray logging off it.
    console.log = (...a: unknown[]) => process.stderr.write(a.map(String).join(' ') + '\n');
    process.stdin.on('data', createFrameReader((m) => { void server.handle(m); }));
    process.stdin.on('end', () => { resolveDone(); process.exit(0); });
  });
}
