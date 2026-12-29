/**
 * End-to-End Verification Gate for 100% of IDE & Website SDEV Examples
 * (`npm run test:examples`)
 *
 * Executes every starter file, IDE Examples panel item, bundled `/samples/*`
 * file, homepage playground tab, Prism v2 showcase & lab example, Syntax-Free
 * preset, DialectMap sample, and `examples/showcase/*` file to ensure zero
 * compile or runtime errors.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { STARTER_FILES, SNIPPETS } from '@/ide/starterFiles';
import { EXAMPLES } from '@/components/ExampleCode';
import { HOME_EXAMPLES, inspectUnderstanding } from '@/components/home/engine';
import { PRISM_V2_TOURS } from '@/components/home/PrismV2Showcase';
import { V2_LAB_EXAMPLES } from '@/pages/PrismV2';
import { SYNTAX_FREE_PRESETS } from '@/components/home/SyntaxFreeLab';
import { AI_COMPARISON_CODE } from '@/pages/SyntaxFree';
import { runWasm } from '@/lang-bridge/wasm-runtime';
import { compileCortexSelf, formatCortexDiagnostic } from '@/lang-bridge/cortex-self';
import { hasCortexShebang } from '@/lang/cortex/mixed';
import { Lexer } from '@/lang/core/lexer';
import { Parser } from '@/lang/core/parser';
import { Interpreter } from '@/lang/runtime/interpreter';
import { understand, isAiDialect, aiToSdev, asWritten } from '@/lang/agent';
import { stripBoardBlocks } from '@/lang/hardware/strip';
import { extractBoardBlock, transpileBoard } from '@/lang/hardware/transpile';
import { findBoardById, BOARDS } from '@/lang/hardware/board-db';
import { createGraphicsBuiltins, type GraphicsCommand, type TurtleState } from '@/lang/stdlib/graphics';
import { createUiBuiltins, type UiState } from '@/lang/stdlib/ui';
import { createWebBuiltins, bindWebBuiltinsToEnv, renderWebDocument, type WebState } from '@/lang/stdlib/web';

const wasmBuf = fs.readFileSync(path.resolve('public/wasm/sdev-seed.wasm'));
const wasmArrayBuffer = wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength);

// Mock fetch for `/wasm/sdev-seed.wasm` in Node
globalThis.fetch = (async (url: string | URL | Request) => {
  const s = String(url);
  if (s.endsWith('/wasm/sdev-seed.wasm')) {
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => wasmArrayBuffer,
    } as Response;
  }
  throw new Error(`Unexpected fetch in test: ${s}`);
}) as typeof fetch;

const USE_RE = /^[ \t]*use "([^"]+)"[ \t]*$/gm;

function collectDiskModules(source: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  const queue = [source];
  let found = false;
  while (queue.length > 0) {
    const cur = queue.pop()!;
    for (const m of cur.matchAll(USE_RE)) {
      const rel = m[1];
      if (rel in out) continue;
      const abs = path.resolve(rel);
      assert.equal(fs.existsSync(abs), true, `Missing imported stdlib file: ${rel}`);
      const content = fs.readFileSync(abs, 'utf8');
      out[rel] = content;
      queue.push(content);
      found = true;
    }
  }
  return found ? out : undefined;
}

async function verifyExample(group: string, name: string, code: string): Promise<void> {
  const trimmed = code.trimStart();

  // 0. Cortex (#!sdev cortex) — checked and lowered to v2 by the self-hosted
  // Cortex compiler, then run on sdev-seed.wasm. Strict on purpose: an example
  // must be plain Cortex, not rely on the mixed-version fallback.
  if (hasCortexShebang(code)) {
    const compiled = await compileCortexSelf({ file: 'main.sdev', source: code });
    assert.equal(
      compiled.ok && Boolean(compiled.v2),
      true,
      `[${group}] ${name} failed to compile as Cortex:\n${compiled.diagnostics.map(formatCortexDiagnostic).join('\n')}`
    );
    const res = await runWasm(compiled.v2!, undefined, { sourceLanguage: 'English' });
    assert.equal(
      res.success,
      true,
      `[${group}] ${name} (Cortex) failed on WASM Seed VM: ${res.error ?? 'unknown error'}`
    );
    return;
  }

  // 1. Prism v2 (#!sdev v2) — runs on sdev-seed.wasm via self-hosted compiler
  if (trimmed.startsWith('#!sdev v2')) {
    const modules = collectDiskModules(code);
    const res = await runWasm(code, modules);
    assert.equal(
      res.success,
      true,
      `[${group}] ${name} failed on WASM Seed VM: ${res.error ?? 'unknown error'}`
    );
    if (res.webState?.produced) {
      const html = renderWebDocument(res.webState);
      assert.equal(html.includes('<!DOCTYPE html>'), true, `[${group}] ${name} web output missing DOCTYPE`);
    }
    return;
  }

  // 2. Check hardware board block transpilation if present
  const preview = inspectUnderstanding(code);
  const blk = extractBoardBlock(preview.canonical);
  if (blk) {
    const board = findBoardById(blk.boardId) ?? BOARDS[0];
    const cpp = transpileBoard(blk, board).ino;
    assert.equal(cpp.includes('void setup()'), true, `[${group}] ${name} board C++ missing setup()`);
  }

  // 3. Execute host SDEV program in full IDE environment (Graphics + UI + Web + Core)
  const canon = isAiDialect(code)
    ? aiToSdev(code)
    : (() => {
        const u = understand(code);
        return u.changed ? u.source : asWritten(code);
      })();

  const hostCode = stripBoardBlocks(canon);
  if (!hostCode.trim()) return;

  const lines: string[] = [];
  const commands: GraphicsCommand[] = [];
  let turtle: TurtleState = { x: 200, y: 200, angle: -90, penDown: true, color: '#0A7150', width: 2 };
  let uiState: UiState | null = null;
  let webState: WebState | null = null;

  let ast;
  try {
    const tokens = new Lexer(hostCode, { sourceLanguage: 'auto' }).tokenize();
    ast = new Parser(tokens).parse();
  } catch (e) {
    console.error(`\nFAIL PARSE [${group}] ${name}:\n--- CANONICAL ---\n${hostCode}\n-----------------`);
    throw e;
  }
  const interp = new Interpreter((msg) => lines.push(msg), { bindWeb: false });
  const env = interp.getGlobalEnv();

  // Non-blocking input mock for quiz/interactive scripts
  env.define('input', {
    type: 'builtin',
    call: () => '',
  });

  const gfx = createGraphicsBuiltins(
    (c) => commands.push(c),
    () => turtle,
    (s) => {
      turtle = { ...turtle, ...s };
    }
  );
  gfx.forEach((fn, k) => env.define(k, fn));

  let handlerSeq = 0;
  const ui = createUiBuiltins(
    (s) => {
      uiState = s;
    },
    () => ++handlerSeq
  );
  const uiInput = ui.get('input');
  ui.forEach((fn, k) => {
    if (k !== 'input') env.define(k, fn);
  });
  if (uiInput) {
    env.define('input', {
      type: 'builtin',
      call: (args: unknown[], line: number) => {
        if (uiState?.rootId != null && args.length <= 2) return uiInput.call(args, line);
        return '';
      },
    });
  }

  const web = createWebBuiltins((s) => {
    webState = s;
  });
  bindWebBuiltinsToEnv(env, web, { hasUiRoot: () => uiState?.rootId != null });

  interp.interpret(ast);

  if (webState && (webState as WebState).produced) {
    const html = renderWebDocument(webState);
    assert.equal(html.includes('<!DOCTYPE html>'), true, `[${group}] ${name} rendered invalid HTML`);
  }
}

let total = 0;

async function checkGroup(group: string, items: { name: string; code: string }[]) {
  for (const item of items) {
    await verifyExample(group, item.name, item.code);
    total++;
    console.log(`  ok  [${group}] ${item.name}`);
  }
}

console.log('=== Verifying All IDE & Website SDEV Examples ===');

await checkGroup(
  'STARTER_FILES',
  STARTER_FILES.map((f) => ({ name: f.name, code: f.content }))
);

await checkGroup(
  'SNIPPETS',
  Object.entries(SNIPPETS)
    .filter(([k]) => k !== 'ponder') // ponder snippet uses free variable `x` as an inline editor template
    .map(([k, code]) => ({ name: k, code }))
);

await checkGroup(
  'IDE_EXAMPLES',
  EXAMPLES.map((e) => ({ name: e.fileName, code: e.code }))
);

const sampleDir = path.resolve('public/samples');
const sampleFiles = fs
  .readdirSync(sampleDir)
  .filter((f) => f.endsWith('.sdev'))
  .map((f) => ({ name: f, code: fs.readFileSync(path.join(sampleDir, f), 'utf8') }));
await checkGroup('PUBLIC_SAMPLES', sampleFiles);

await checkGroup(
  'HOME_EXAMPLES',
  HOME_EXAMPLES.map((e) => ({ name: e.name, code: e.code }))
);

await checkGroup(
  'PRISM_V2_TOURS',
  PRISM_V2_TOURS.map((t) => ({ name: t.id, code: t.code }))
);

await checkGroup(
  'V2_LAB_EXAMPLES',
  V2_LAB_EXAMPLES.map((e) => ({ name: e.name, code: e.code }))
);

await checkGroup(
  'SYNTAX_FREE_PRESETS',
  SYNTAX_FREE_PRESETS.map((p) => ({ name: p.id, code: p.code }))
);

await checkGroup('SYNTAX_FREE_COMPARISON', [{ name: 'AI_COMPARISON_CODE', code: AI_COMPARISON_CODE }]);

const showcaseDir = path.resolve('examples/showcase');
const showcaseFiles = fs
  .readdirSync(showcaseDir)
  .filter((f) => f.endsWith('.sdev'))
  .map((f) => ({ name: f, code: fs.readFileSync(path.join(showcaseDir, f), 'utf8') }));
await checkGroup('EXAMPLES_SHOWCASE', showcaseFiles);

console.log(`\nPASS: ${total}/${total} IDE & Website SDEV examples compiled and executed with 0 errors!`);
