/**
 * Gate: every runnable ```sdev cell in docs/ runs, with notebook semantics
 * through the docs reader's runner (alone first, then after the earlier cells of the same page when a name is
 * missing — the same rule the docs reader's Run buttons use).
 *
 * Cells that do not run today are listed in scripts/docs-cells-baseline.json
 * by page and code hash, with the reason. A cell that fails and is not in the
 * baseline fails the gate — a docs example that breaks, or a new broken one.
 * Mark a pure illustration with ```sdev norun instead of adding it here.
 *
 *   npm run test:docs-cells              # check
 *   npm run test:docs-cells -- --update  # rewrite the baseline (review the diff!)
 *   npm run test:docs-cells -- docs/x.md # only these pages (no baseline rewrite)
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { runSdevAsync } from '../src/components/home/engine';
import { setMemoryStore, emptyMemory, type AgentMemory } from '../src/lang/agent';
import { runBook, type BookCell, type CellOutcome } from '../src/lang/tools/book';
import { classicExtended } from '../src/lang/tools/classic-extended';

// The seed VM is served from public/ on the website; nothing else is reachable here.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request) => {
  const s = String(url);
  if (s.startsWith('/wasm/')) {
    const b = readFileSync(`public${s}`);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) } as Response;
  }
  throw new Error(`no network in the docs gate (${s})`);
}) as typeof fetch;
void realFetch;

let memory: AgentMemory = emptyMemory();
setMemoryStore({ load: () => memory, save: (m) => { memory = m; } });

const BASELINE = 'scripts/docs-cells-baseline.json';
const args = process.argv.slice(2);
const update = args.includes('--update');
const only = args.filter((a) => !a.startsWith('--'));

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.md') ? [p] : [];
});
const pages = (only.length ? only : walk('docs')).map((p) => relative('.', p).replace(/\\/g, '/')).sort();

export const cellHash = (code: string) => createHash('sha1').update(code.trim()).digest('hex').slice(0, 12);

async function runCell(code: string, cell: BookCell): Promise<CellOutcome> {
  memory = emptyMemory();
  // The docs reader's own runner: canvas, web toolkit, v2 on the seed VM, Cortex.
  const r = await runSdevAsync(code);
  return { success: !r.error, output: r.lines, error: r.error ?? null, source: r.understoodSource };
}

type Baseline = Record<string, Record<string, string>>;
const baseline: Baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const next: Baseline = {};
let total = 0, passed = 0, known = 0, viaContext = 0;
const broken: string[] = [];
const nowPass: string[] = [];

for (const page of pages) {
  const results = await runBook(readFileSync(page, 'utf8'), runCell, { compiled: (code) => classicExtended(code) !== null });
  const known_ = baseline[page] ?? {};
  for (const { cell, run } of results) {
    total++;
    const h = cellHash(cell.code);
    if (run.success) {
      passed++;
      if (run.usedContext) viaContext++;
      if (known_[h]) nowPass.push(`${page}:${cell.line}`);
      continue;
    }
    // an example that shows a mistake: its documented message is its result
    if (cell.expectError && !run.usedContext && (run.error ?? '').includes(cell.expectError)) {
      passed++;
      continue;
    }
    const why = (run.error ?? 'failed').split('\n')[0].slice(0, 160);
    (next[page] ??= {})[h] = why;
    if (known_[h]) { known++; continue; }
    broken.push(`${page}:${cell.line}  ${why}\n    ${cell.code.split('\n').slice(0, 3).join('\n    ')}`);
  }
}

console.log(`docs cells: ${total} runnable, ${passed} run (${viaContext} using earlier cells), ${known} known-failing in baseline, ${broken.length} newly broken`);
if (nowPass.length) console.log(`\n${nowPass.length} baseline cell(s) now run — remove them with --update:\n  ${nowPass.join('\n  ')}`);
if (update) {
  if (only.length) { console.log('\n--update needs the whole docs tree; not writing.'); process.exit(1); }
  const sorted: Baseline = {};
  for (const k of Object.keys(next).sort()) sorted[k] = next[k];
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + '\n');
  console.log(`\nwrote ${BASELINE}`);
  process.exit(0);
}
if (broken.length) {
  console.log(`\nBROKEN docs cells (fix the example, or mark an illustration \`\`\`sdev norun):\n\n${broken.join('\n\n')}`);
  process.exit(1);
}
console.log('ok');
