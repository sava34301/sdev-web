import { classicToV2, classicNativeLimit, LOWLEVEL_MODULES } from '../../src/lang/tools/classic-to-v2';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { Lexer } from '@/lang/core/lexer';
import { Parser } from '@/lang/core/parser';
import { Interpreter } from '@/lang/runtime/interpreter';
import { SdevError } from '@/lang/core/errors';
import { stripSignature } from '@/lang/dialect/signature';
import { definedNames } from '@/lang/agent/sense';
import { die, Exit, finish, flag, runOptions, SDEVC_MAGIC, value, values } from '../args';
import { runEditor } from '../editor';
import { explainAgent, localModules, prepare, prepareAsync, readSource, runErrorMessage, runPrepared, type PrepareOptions } from '../pipeline';
import { activeDialect, activeSlug, runtimePreference, setActiveSlug, setRuntimePreference } from '../store';
import { VERSION } from '../version';
import { buildLock, formatLock, LOCK_FILE } from '@/lang/dialect/lockfile';
import { libraryReferences, resolveLibraries, type LibraryBundle } from '@/lang/dialect/registry';
import { checkPermissions, PERMISSION_LABELS, refusalMessage } from '@/lang/permissions';
import { findExamples, programOutput, readExampleResults, withExampleRunner } from '@/lang/tools/examples';
import { BOOK_EXTENSION, runBook } from '@/lang/tools/book';
import { classicExtended } from '@/lang/tools/classic-extended';
import { hasTestBlocks, runTests, type TestResult } from '@/lang/tools/tests';

export async function cmdRun(file?: string): Promise<void> {
  let targetFile = file;
  if (!targetFile) {
    const manifestPath = resolve(process.cwd(), 'sdev.json');
    if (existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
        if (manifest.entry && existsSync(resolve(process.cwd(), manifest.entry))) {
          targetFile = manifest.entry;
        }
      } catch {
        // ignore invalid sdev.json
      }
    }
  }
  if (!targetFile && existsSync(resolve(process.cwd(), 'main.sdev'))) {
    targetFile = 'main.sdev';
  }
  if (!targetFile) die('sdev run <file> (or run inside an sdev project directory)');

  const share = !existsSync(resolve(process.cwd(), targetFile)) ? SHARE_LINK.exec(targetFile.trim()) : null;
  if (share || flag('--shared')) return runShared(targetFile, share?.[1] ?? null);

  if (targetFile.endsWith(BOOK_EXTENSION) || flag('--book')) return runBookFile(targetFile);

  const opts = runOptions();
  const prepared = await prepareAsync(readSource(targetFile), { ...opts, file: targetFile });
  if (opts.explain) explainAgent(prepared.agent);
  const outcome = await runPrepared(prepared, targetFile, opts);
  if (!outcome.success) die(runErrorMessage(prepared, outcome, value('--messages')));
  const outPath = value('-o', '--out');
  if (outPath && outcome.webHtml) {
    writeFileSync(resolve(process.cwd(), outPath), outcome.webHtml);
    console.log(`wrote web document -> ${outPath} (${(outcome.webHtml.length / 1024).toFixed(2)} KB)`);
  }
}

/**
 * `sdev run book.sdevbook` (or `--book notes.md`) — run a markdown notebook
 * cell by cell: each ```sdev cell alone first, after the earlier cells when a
 * name is missing (`src/lang/tools/book.ts`, the docs reader's rule).
 */
async function runBookFile(file: string): Promise<void> {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) die(`no such book: ${file}`);
  const opts = runOptions();
  const json = flag('--json');
  const results = await runBook(readFileSync(path, 'utf8'), async (code) => {
    const output: string[] = [];
    const prepared = await prepareAsync(code, { ...opts, file });
    const outcome = await runPrepared(prepared, file, opts, (line) => output.push(line));
    return { success: outcome.success, output, error: outcome.success ? null : (outcome.error ?? 'cell failed') };
  }, { compiled: (code) => classicExtended(code) !== null });
  const failed = results.filter((r) => !r.run.success);
  if (json) {
    console.log(JSON.stringify({
      file,
      cells: results.map(({ cell, run }) => ({ line: cell.line, kind: cell.kind, success: run.success, usedContext: run.usedContext, output: run.output, error: run.error })),
      passed: results.length - failed.length,
      failed: failed.length,
    }, null, 2));
  } else {
    for (const { cell, run } of results) {
      const note = run.usedContext ? ' (after earlier cells)' : '';
      console.log(`\u2500\u2500 cell ${cell.index + 1} \u00b7 line ${cell.line}${note}`);
      for (const l of run.output) console.log(l);
      if (!run.success) console.log(`\u2717 ${run.error}`);
    }
    console.log(`\n${results.length - failed.length} of ${results.length} cells ran${failed.length ? `, ${failed.length} failed` : ''}`);
  }
  if (failed.length) process.exitCode = 1;
}

/** A share link: https://sdev.codes/g/<slug>, /g/<slug> or g/<slug>. */
const SHARE_LINK = /^(?:https?:\/\/[^/\s]+)?\/?g\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/;

/**
 * Run someone else's shared program (a share link, or a local file with
 * --shared): it may reach only what its `// needs …` header declares, and is
 * refused before it runs if it calls anything else.
 */
async function runShared(target: string, slug: string | null): Promise<void> {
  let source: string;
  let entry: string | null = null;
  let name = target;
  if (slug) {
    const { db } = await import('../cloud');
    const { data, error } = await db.from('gists').select('title, content').eq('slug', slug).maybeSingle();
    if (error) die(`could not fetch the shared program: ${error.message}`);
    if (!data) die(`no shared program at /g/${slug}`);
    source = stripSignature(String(data.content ?? ''));
    name = `${data.title ?? slug} (/g/${slug})`;
  } else {
    source = stripSignature(readSource(target));
    entry = target;
  }
  const report = checkPermissions(source);
  const note = (msg: string) => process.stderr.write(process.stderr.isTTY ? `\x1b[2m${msg}\x1b[0m\n` : `${msg}\n`);
  if (!report.ok) die(refusalMessage(report, source));
  note(report.needs.length
    ? `shared program ${name}: may ${report.needs.map((p) => PERMISSION_LABELS[p]).join(', ')}`
    : `shared program ${name}: runs sealed (no files, network, devices or AI)`);
  if (report.unknown.length) note(`  ignored in the needs header: ${report.unknown.join(', ')}`);
  const base = runOptions();
  const opts: PrepareOptions = {
    ...base,
    // the author's words, not your dialect; the online AI only with `needs ai`
    dialect: base.dialect ?? 'none',
    brain: report.needs.includes('ai') ? base.brain : 'local',
    permissions: report.needs,
    file: entry,
  };
  const prepared = await prepareAsync(source, opts);
  if (opts.explain) explainAgent(prepared.agent);
  const outcome = await runPrepared(prepared, entry, opts);
  if (!outcome.success) die(outcome.error ?? 'program failed');
}

export async function cmdBuildWeb(file: string): Promise<void> {
  const opts = { ...runOptions(), runtime: 'v1' as const };
  const prepared = await prepareAsync(readSource(file), { ...opts, file });
  const outcome = await runPrepared(prepared, file, opts);
  if (!outcome.success) die(outcome.error ?? 'web build failed');
  if (!outcome.webHtml || !outcome.webState) {
    die('file did not produce a web page — call page("Title") in your sdev program');
  }
  const out = value('-o', '--out') ?? basename(file).replace(/\.sdev$/, '') + '.html';
  const resolvedOut = resolve(process.cwd(), out);
  mkdirSync(dirname(resolvedOut), { recursive: true });
  writeFileSync(resolvedOut, outcome.webHtml);
  console.log(`✓ built web document -> ${out} (${(outcome.webHtml.length / 1024).toFixed(2)} KB)`);
}

export function parseFile(file: string, opts: PrepareOptions) {
  const prepared = prepare(readSource(file), { ...opts, file });
  if (prepared.surface === 'cortex') {
    return { ast: null, prepared, detected: 'English' };
  }
  const lexer = new Lexer(prepared.code, { sourceLanguage: opts.lang ?? 'auto' });
  const ast = new Parser(lexer.tokenize()).parse();
  return { ast, prepared, detected: lexer.detectedLanguage ?? 'English' };
}

export async function cmdRepl(): Promise<void> {
  const dialect = activeDialect();
  console.log(`sdev ${VERSION} · runtime ${runtimePreference()} · dialect ${dialect ? dialect.meta.name : 'canonical'}`);
  const help = ':q quit  :vars names defined so far  :rt v1|v2  :dialect <slug|none>  :clear  :load <file>  :help';
  console.log(help);
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: 'sdev> ' });
  const interpreter = new Interpreter((m) => console.log(m));
  let buffer = '';
  let history = ''; // code that ran, for :vars
  rl.prompt();
  rl.on('line', async (line) => {
    const t = line.trim();
    if (t === ':q' || t === ':quit') return rl.close();
    if (t === ':clear') { buffer = ''; console.log('cleared'); return rl.prompt(); }
    if (t.startsWith(':rt ')) { setRuntimePreference(t.slice(4).trim() === 'v2' ? 'v2' : 'v1'); console.log('runtime:', runtimePreference()); return rl.prompt(); }
    if (t.startsWith(':dialect ')) {
      const slug = t.slice(9).trim();
      setActiveSlug(slug === 'none' ? null : slug);
      console.log('dialect:', activeSlug() ?? 'canonical');
      return rl.prompt();
    }
    if (t.startsWith(':load ')) {
      try { buffer += stripSignature(readSource(t.slice(6).trim())) + '\n'; console.log('loaded'); }
      catch (e) { console.error(String(e)); }
      return rl.prompt();
    }
    if (t === ':help' || t === ':h') { console.log(help); return rl.prompt(); }
    if (t === ':vars') {
      const names = [...definedNames(history + buffer)];
      console.log(names.length ? names.join('  ') : '(nothing defined yet)');
      return rl.prompt();
    }
    if (/^:[a-z]/i.test(t)) { console.log(`unknown command ${t.split(/\s/)[0]} — :help lists them`); return rl.prompt(); }
    buffer += line + '\n';

    let ast;
    try {
      const prepared = prepare(buffer, runOptions());
      if (prepared.runtime === 'v2') {
        const r = await runPrepared(prepared, null, runOptions());
        if (!r.success) console.error('error:', r.error);
        else history += buffer;
        buffer = '';
        return rl.prompt();
      }
      ast = new Parser(new Lexer(prepared.code).tokenize()).parse();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (e instanceof SdevError && /unterminated|unexpected.*(?:eof|end)|expected.*;;/i.test(msg)) {
        return rl.prompt();
      }
      console.error('error:', msg);
      buffer = '';
      return rl.prompt();
    }

    try {
      interpreter.interpret(ast);
      history += buffer;
    } catch (e) {
      console.error('error:', e instanceof Error ? e.message : String(e));
    }
    buffer = '';
    rl.prompt();
  });
  rl.on('close', () => { console.log('bye'); process.exit(0); });
}

export async function cmdWatch(file: string): Promise<void> {
  const { watch } = await import('node:fs');
  const path = resolve(process.cwd(), file);
  const once = async () => {
    console.log(`\n--- ${new Date().toLocaleTimeString()} ---`);
    try { await cmdRun(file); } catch (e) {
      if (e instanceof Exit) throw e;
      console.error(String(e));
    }
  };
  await once();
  let timer: NodeJS.Timeout | null = null;
  watch(path, () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { once().catch((e) => finish(e instanceof Exit ? e.code : 1)); }, 80);
  });
  console.log(`watching ${basename(path)} — Ctrl+C to stop`);
}

export function cmdCompile(file: string): void {
  const opts = runOptions();
  const { ast, prepared, detected } = parseFile(file, opts);
  const container = {
    magic: SDEVC_MAGIC,
    version: VERSION,
    language: detected,
    runtime: prepared.runtime,
    dialect: prepared.dialect?.meta.slug ?? null,
    source: prepared.code,
    ast,
    compiledAt: new Date().toISOString(),
  };
  const out = value('-o', '--out') ?? file.replace(/\.sdev$/, '') + '.sdevc';
  const json = JSON.stringify(container);
  writeFileSync(out, json);
  console.log(`compiled -> ${out} (${(json.length / 1024).toFixed(2)} KB, ${detected}, runtime ${prepared.runtime})`);
}

function loadContainer(file: string): { source: string; runtime: 'v1' | 'v2' } {
  const raw = readSource(file);
  let c: { magic?: string; source?: string; runtime?: string };
  try { c = JSON.parse(raw); } catch { return die('not a .sdevc container'); }
  if (c.magic !== SDEVC_MAGIC) die(`bad container (magic ${c.magic ?? '?'}, expected ${SDEVC_MAGIC})`);
  return { source: c.source ?? '', runtime: c.runtime === 'v2' ? 'v2' : 'v1' };
}

export async function cmdRunBc(file: string): Promise<void> {
  const c = loadContainer(file);
  const opts = { ...runOptions(), dialect: 'none', runtime: runOptions().runtime ?? c.runtime };
  const outcome = await runPrepared(prepare(c.source, { ...opts, file }), file, opts);
  if (!outcome.success) die(outcome.error ?? 'program failed');
}

function hexdump(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = [...bytes.slice(i, i + 16)].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    lines.push(i.toString(16).padStart(6, '0') + '  ' + chunk);
  }
  lines.push(`; ${bytes.length} bytes of sdev bytecode`);
  return lines.join('\n');
}

export async function cmdDisasm(file: string): Promise<void> {
  const source = extname(file) === '.sdevc' ? loadContainer(file).source : stripSignature(readSource(file));
  const prepared = prepare(source, { ...runOptions(), file, dialect: extname(file) === '.sdevc' ? 'none' : undefined });
  let text: string;
  if (prepared.runtime === 'v2') {
    const { compile, setSeedLoader } = await import('../../src/lang-bridge/compile-self.mjs');
    const { seedWasmPath } = await import('../env');
    setSeedLoader(async () => readFileSync(seedWasmPath()));
    const program = await compile(prepared.code, localModules(file, prepared.code));
    text = hexdump(program.bytecode);
  } else {
    const { Compiler } = await import('@/lang/runtime/compiler');
    const { disassemble } = await import('@/lang/runtime/bytecode');
    const ast = new Parser(new Lexer(prepared.code).tokenize()).parse();
    text = disassemble(new Compiler().compile(ast).entry);
  }
  const out = value('-o', '--out');
  if (out) { writeFileSync(out, text); console.log('wrote', out); } else console.log(text);
}

export async function cmdNative(file: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore — plain JS modules
  const { generateAsm } = await import('../../src/lang-bridge/native/codegen-x64.mjs');
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  const { link, nativeTarget, hostTarget } = await import('../../src/lang-bridge/native/link.mjs');
  // Bare metal (ARM64 or RISC-V) has its own names; `arm64`/`aarch64` alone is Linux AArch64.
  const wanted = value('--target');
  const bare = wanted && ['aarch64-none', 'aarch64-virt'].includes(wanted) ? 'aarch64'
    : wanted && ['riscv64-none', 'riscv64', 'rv64', 'riscv64-virt'].includes(wanted) ? 'riscv64' : null;
  const target = bare ? null : !wanted ? hostTarget() : wanted === 'linux' ? 'x64' : nativeTarget(wanted);
  if (!bare && !target) die(`unknown native target "${wanted}" — use x64 (Linux x86-64), arm64 (Linux AArch64), aarch64-none or riscv64-none (bare metal)`);
  const prepared = prepare(readSource(file), { ...runOptions(), file });
  // Classic and !#ai files (already canonical classic here) become v2 first:
  // the versions differ in how they are written, not in what they compile to.
  let code = prepared.code;
  if (prepared.runtime !== 'v2') {
    const limit = classicNativeLimit(code);
    if (limit) die(`${basename(file)} ${limit}`);
    code = classicToV2(code);
    if (flag('--emit-v2')) {
      const v2Path = resolve(dirname(resolve(file)), basename(file).replace(/\.sdev$/, '') + '.v2.sdev');
      writeFileSync(v2Path, code);
      console.log('wrote', v2Path);
    }
  }
  const modules = { ...LOWLEVEL_MODULES, ...localModules(file, code) };
  const readModule = (p: string) => {
    if (modules[p]) return modules[p];
    throw new Error(`cannot resolve module "${p}"`);
  };
  const outBin = value('-o', '--out') ?? resolve(dirname(resolve(file)), basename(file).replace(/\.sdev$/, ''));
  if (bare) {
    // Bare metal (ARM64 or RISC-V): no OS, no libc; `say` goes to the board's serial port.
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore — plain JS modules
    const { generateAsmAarch64 } = await import('../../src/lang-bridge/native/codegen-aarch64.mjs');
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    const { generateAsmRiscv64 } = await import('../../src/lang-bridge/native/codegen-riscv64.mjs');
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    const { linkAarch64, linkRiscv64 } = await import('../../src/lang-bridge/native/link-aarch64.mjs');
    const asm = (bare === 'aarch64' ? generateAsmAarch64 : generateAsmRiscv64)(code, { readModule });
    if (flag('--emit-asm')) {
      writeFileSync(outBin + '.s', asm);
      console.log('wrote', outBin + '.s');
      return;
    }
    const elf = outBin.endsWith('.elf') ? outBin : outBin + '.elf';
    (bare === 'aarch64' ? linkAarch64 : linkRiscv64)(asm, elf, {
      as: value('--as'), ld: value('--ld'), linkerScript: value('--linker-script'),
      semihost: !flag('--no-semihost'), bin: value('--bin'), cc: value('--cc'),
      link: values('--link').map((f) => resolve(f)),
    });
    console.log('wrote', elf);
    return;
  }
  const asm = generateAsm(code, { readModule });
  if (flag('--emit-asm')) {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore — plain JS module
    const { translateToArm64 } = await import('../../src/lang-bridge/native/arm64.mjs');
    const asmPath = outBin + '.s';
    writeFileSync(asmPath, target === 'arm64' ? translateToArm64(asm) : asm);
    console.log('wrote', asmPath);
    return;
  }
  link(asm, outBin, { as: value('--as'), ld: value('--ld'), target });
  console.log('wrote', outBin, `(Linux ${target === 'arm64' ? 'AArch64' : 'x86-64'})`);
}

export async function cmdEdit(file: string | undefined): Promise<void> {
  if (!file) die('sdev edit <file.sdev>');
  await runEditor({ ...runOptions(), path: file });
}

function runSelfHostedTool(toolRelPath: string, toolArgs: string[]): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(process.cwd()), resolve(here, '../..'), resolve(here, '..')];
  const root = candidates.find((c) => existsSync(resolve(c, 'bin/sdevhost.mjs')) && existsSync(resolve(c, toolRelPath)));
  if (!root) {
    die(`this command runs the self-hosted tool ${toolRelPath}, which ships with the sdev source, not the standalone CLI download.\n` +
      `Run it from a checkout of the sdev repository (or any folder inside one).`);
  }
  // The tool's own `use "lang/..."` imports resolve from the toolchain root,
  // so run it there and hand it absolute paths for the user's files.
  const userArgs = toolArgs.map((arg, i) => {
    if (arg.startsWith('-')) return arg;
    const afterOut = i > 0 && (toolArgs[i - 1] === '-o' || toolArgs[i - 1] === '--out');
    const abs = resolve(process.cwd(), arg);
    return afterOut || existsSync(abs) ? abs : arg;
  });
  const res = spawnSync(process.execPath, [resolve(root, 'bin/sdevhost.mjs'), resolve(root, toolRelPath), ...userArgs], {
    stdio: 'inherit',
    cwd: root,
  });
  process.exit(res.status ?? 1);
}

export async function cmdTypecheck(rawArgs: string[]): Promise<void> {
  if (rawArgs.length === 0) die('sdev typecheck [--strict] [--emit-erased [-o out.sdev]] [--env] <file.sdev>');
  runSelfHostedTool('lang/compiler/typecheck_cli.sdev', rawArgs);
}

export async function cmdSelfInterp(rawArgs: string[]): Promise<void> {
  if (rawArgs.length === 0) die('sdev interp [run <file.sdev> | eval "<code>" | --trace <file.sdev> | --repl [turns.sdev]]');
  runSelfHostedTool('lang/runtime/interp_cli.sdev', rawArgs);
}

/** `sdev test <file>` — run every `# example: expr is expected` line in a file. */
export async function cmdTest(file: string): Promise<void> {
  const raw = readSource(file);
  const examples = findExamples(raw);
  if (hasTestBlocks(raw)) return runTestBlocks(file, raw, examples);
  if (examples.length === 0) {
    console.log(`${file}: no example lines — add one above a function, e.g.\n  # example: add(2, 3) is 5\nor write a test block (v2), e.g.\n  test "adding"\n    assert add(2, 3) is 5\n  end`);
    return;
  }
  const opts = runOptions();
  const prepared = await prepareAsync(raw, { ...opts, file });
  const output: string[] = [];
  const outcome = await runPrepared(
    { ...prepared, code: withExampleRunner(prepared.code, examples) },
    file,
    opts,
    (line) => output.push(line),
  );
  const own = programOutput(output);
  if (flag('--show-output')) for (const l of own) console.log(l);
  const results = readExampleResults(output, examples, outcome.success ? undefined : outcome.error);
  const json = flag('--json');
  if (json) {
    console.log(JSON.stringify({ file, passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results }, null, 2));
  } else {
    for (const r of results) {
      if (r.ok) console.log(`  ok    line ${r.line}: ${r.expr} is ${r.expected}`);
      else if (r.error) console.log(`  FAIL  line ${r.line}: ${r.expr} — ${r.error}`);
      else console.log(`  FAIL  line ${r.line}: ${r.expr} gave ${r.actual}, expected ${r.wanted}`);
    }
    const failed = results.filter((r) => !r.ok).length;
    console.log(`\n${results.length - failed} passed, ${failed} failed`);
  }
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

const numberFlag = (name: string): number | undefined => {
  const v = value(name);
  if (v === undefined) return undefined;
  if (!/^\d+$/.test(v)) die(`${name} needs a whole number, not "${v}"`);
  return Number(v);
};

/** `sdev test` for a v2 file with `test "…"` blocks (and any example lines it has). */
async function runTestBlocks(file: string, raw: string, examples: ReturnType<typeof findExamples>): Promise<void> {
  const opts = runOptions();
  const prepared = await prepareAsync(raw, { ...opts, file });
  if (prepared.runtime !== 'v2') die('this file has no test blocks that can be read — start one with `test "…"` (v2, after a first line `#!sdev v2`) or `test "…" ::` (v1)');
  const run = async (code: string): Promise<{ output: string[]; error?: string }> => {
    const output: string[] = [];
    const r = await runPrepared({ ...prepared, code }, file, opts, (l) => output.push(l));
    return { output, error: r.success ? undefined : r.error ?? 'the program stopped' };
  };
  // What the last run of this file left behind: the tests that failed, and a key
  // for each version of a test that passed.
  const store = 'sdev:tests:' + resolve(file);
  let last: { failed: string[]; passed: string[] } = { failed: [], passed: [] };
  try { last = { ...last, ...(JSON.parse(localStorage.getItem(store) ?? '{}') as Partial<typeof last>) }; } catch { /* none kept */ }
  const passedKeys = new Set(last.passed);
  const cache = { get: (key: string) => passedKeys.has(key), set: (key: string) => { passedKeys.delete(key); passedKeys.add(key); } };
  let results: TestResult[];
  try {
    results = await runTests(prepared.code, {
      modules: localModules(file, prepared.code), run, cache: flag('--fresh') || value('--replay') ? undefined : cache,
      match: value('-k'), tag: value('--tag'), skipTag: value('--skip-tag'), only: flag('--failed') ? last.failed : undefined,
      seed: numberFlag('--seed'), trials: numberFlag('--trials'), replay: value('--replay'), listOnly: flag('--list'),
    });
  } catch (e) {
    return die(runErrorMessage(prepared, { success: false, error: (e instanceof Error ? e.message : String(e)).replace(/^\[sdev v2\] /, '') }, value('--messages')));
  }
  if (flag('--list')) {
    if (flag('--json')) console.log(JSON.stringify({ file, tests: results.map(({ title, line, tags }) => ({ title, line, tags })) }, null, 2));
    else for (const t of results) console.log(`  line ${t.line}: ${t.title}${t.tags.length ? `  [${t.tags.join(', ')}]` : ''}`);
    return;
  }
  const lines = !examples.length || value('-k') || value('--tag') || flag('--failed') ? [] : await (async () => {
    const r = await run(withExampleRunner(prepared.code, examples));
    return readExampleResults(r.output, examples, r.error);
  })();
  const failed = results.filter((r) => r.state === 'failed');
  const ran = new Set(results.map((r) => r.title));
  localStorage.setItem(store, JSON.stringify({
    failed: [...last.failed.filter((t) => !ran.has(t)), ...failed.map((r) => r.title)],
    passed: [...passedKeys].slice(-500),
  }));
  const passed = results.filter((r) => r.state === 'passed').length + lines.filter((r) => r.ok).length;
  const bad = failed.length + lines.filter((r) => !r.ok).length;
  const skipped = results.filter((r) => r.state === 'skipped').length;
  if (flag('--json')) {
    console.log(JSON.stringify({ file, passed, failed: bad, skipped, tests: results, results: lines }, null, 2));
  } else {
    for (const r of results) {
      const note = r.state === 'skipped' ? ` — ${r.reason}` : r.cached ? ' (unchanged)' : r.note ? ` (${r.note})` : '';
      console.log(`  ${{ passed: 'ok   ', failed: 'FAIL ', skipped: 'skip ' }[r.state]} ${r.title}${note}`);
      if (r.message) for (const l of r.message.split('\n')) console.log(`          ${l}`);
      if (r.replay) console.log(`          run it again: sdev test ${file} -k ${JSON.stringify(r.title)} --replay ${r.replay}`);
      if (flag('--show-output') || r.state === 'failed') for (const l of r.output) console.log(`          | ${l}`);
    }
    for (const r of lines) {
      if (r.ok) console.log(`  ok    line ${r.line}: ${r.expr} is ${r.expected}`);
      else console.log(`  FAIL  line ${r.line}: ${r.expr} ${r.error ? `— ${r.error}` : `gave ${r.actual}, expected ${r.wanted}`}`);
    }
    console.log(`\n${passed} passed, ${bad} failed${skipped ? `, ${skipped} skipped` : ''}`);
  }
  if (bad) process.exitCode = 1;
}

/** `sdev lock [file]` — write sdev.lock next to the program. */
export async function cmdLock(file?: string): Promise<void> {
  const target = file ?? (existsSync(resolve(process.cwd(), 'main.sdev')) ? 'main.sdev' : undefined);
  if (!target) die('sdev lock <file> (or run inside a directory with main.sdev)');
  const opts = runOptions();
  const prepared = await prepareAsync(readSource(target), { ...opts, file: target });
  const bundles: LibraryBundle[] = [];
  await resolveLibraries(prepared.code, { onBundle: (b) => bundles.push(b) });
  const refs = libraryReferences(prepared.code);
  const found = new Set(bundles.map((b) => b.address.replace(/@[^@/]+$/, '')));
  const unresolved = refs.filter((r) => !found.has(`@${r.username}/${r.slug}`));
  if (unresolved.length) {
    die(`could not resolve: ${unresolved.map((r) => `@${r.username}/${r.slug}${r.version ? '@' + r.version : ''}`).join(', ')} — nothing written`);
  }
  const lock = await buildLock(bundles, prepared.dialect);
  const out = resolve(dirname(resolve(target)), LOCK_FILE);
  writeFileSync(out, formatLock(lock));
  console.log(`wrote ${out}`);
  for (const l of lock.libraries) console.log(`  ${l.address}@${l.version}  ${l.hash.slice(0, 19)}…`);
  if (lock.dialect) console.log(`  dialect ${lock.dialect.slug}${lock.dialect.version ? '@' + lock.dialect.version : ''}  ${lock.dialect.hash.slice(0, 19)}…`);
  if (!lock.libraries.length && !lock.dialect) console.log('  (no libraries or dialect to pin)');
}
