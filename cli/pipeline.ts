/**
 * The CLI execution pipeline — mirrors the web IDE pipeline:
 *   strip signature -> resolve `#!dialect` / active dialect -> apply extensions
 *   -> resolve `use` libraries -> execute on v1 or v2 (WASM seed VM).
 */
import { guardEnvironment, type Permission } from '@/lang/permissions';
import './env';
import { readFileSync, existsSync, writeSync, realpathSync } from 'node:fs';
import { basename, resolve, dirname, isAbsolute, relative } from 'node:path';
import { Lexer } from '@/lang/core/lexer';
import { Parser } from '@/lang/core/parser';
import { Interpreter } from '@/lang/runtime/interpreter';
import { LOWLEVEL_MODULES } from '@/lang/tools/classic-to-v2';
import type { WebState } from '@/lang/stdlib/web';
import { stripBoardBlocks } from '@/lang/hardware/strip';
import { extractBoardBlock } from '@/lang/hardware/transpile';
import { createGraphicsBuiltins, type TurtleState } from '@/lang/stdlib/graphics';

const IDE_URL = 'https://web.sdev.codes/ide';
const DEFAULT_TURTLE: TurtleState = { x: 0, y: 0, angle: 0, penDown: true, color: '#000000', width: 1 };
import { resolveLinks, type LinkableFile } from '@/lang/tools/linker';
import { applyExtensions } from '@/lang/dialect/extensions';
import { resolveLibraries, type LibraryBundle } from '@/lang/dialect/registry';
import { checkLock, LOCK_FILE, lockPins, parseLock, type LockFile } from '@/lang/dialect/lockfile';
import { resolveDialectSource } from '@/lang/dialect/resolve';
import { extractDialectDirective, isDialectSdevFile, parseDialectFromSdev } from '@/lang/dialect/sdev-format';
import { readSignature, stripSignature, type FileSignature } from '@/lang/dialect/signature';
import { preludeSource, type DialectSpec } from '@/lang/dialect/spec';
import { authorLine, chooseMessageLanguage, localizeError, wantsLocalizedErrors } from '@/lang/diagnostics/messages';
import { definedNames } from '@/lang/agent/sense';
import { senseFile, understand, understandAsync, wordsNeedReading, type AgentMode, type BrainMode, type UnderstandResult } from '@/lang/agent';
import {
  compileCortexSelfSync,
  formatCortexDiagnostic,
  isCortex,
  warmCortexSelf,
} from '@/lang-bridge/cortex-self';
import {
  compileCortexFlexible,
  hasCortexShebang,
  hasMixedVersionInCortex,
  translateCortexOrMixedToNormalSdev,
} from '@/lang/cortex/mixed';
import { formatDiagnostic as formatCortexDiag } from '@/lang/cortex';
import { compiledStore } from './compiled';
import { activeDialect, findDialect, runtimePreference } from './store';
import { programArgs } from './args';
import type { Gap } from '@/lang/tools/extended-check';
import { aiInPlace, classicExtended } from '@/lang/tools/classic-extended';

export interface PrepareOptions {
  dialect?: string;
  noExt?: boolean;
  lang?: string;
  runtime?: 'v1' | 'v2' | 'cortex';
  agent?: AgentMode;
  brain?: BrainMode;
  explain?: boolean;
  /** the file being prepared; its `link`/`use` files are read relative to it (else the CWD) */
  file?: string | null;
  /** fail instead of warning when libraries or the dialect differ from sdev.lock */
  frozen?: boolean;
  /** run as someone else's shared program, allowed only these host groups (its `// needs` header) */
  permissions?: readonly Permission[];
}

/** The `sdev.lock` that governs a file: next to it, else in the CWD. */
export function findLockFile(entryPath: string | null): string | null {
  const dirs = [entryPath ? dirname(resolve(entryPath)) : null, process.cwd()].filter(Boolean) as string[];
  for (const d of dirs) {
    const p = resolve(d, LOCK_FILE);
    if (existsSync(p)) return p;
  }
  return null;
}

export function loadLock(entryPath: string | null): { path: string; lock: LockFile } | null {
  const path = findLockFile(entryPath);
  if (!path) return null;
  try {
    return { path, lock: parseLock(readFileSync(path, 'utf8')) };
  } catch (e) {
    throw new Error(`${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export interface Prepared {
  code: string;
  signature: FileSignature | null;
  dialect: DialectSpec | null;
  runtime: 'v1' | 'v2';
  surface?: 'v1' | 'v2' | 'cortex';
  projectRoot?: string | null;
  agent: UnderstandResult | null;
  /** the file holds `board` firmware blocks (set aside before running) */
  hasBoard?: boolean;
}

export function explainAgent(result: UnderstandResult | null): void {
  if (!result) return;
  if (!result.notes.length) {
    // Rewritten from a remembered reading of this exact file: no per-line notes.
    if (result.changed) process.stdout.write(`agent (${result.mode}) rewrote this file from what it remembered of an earlier run (\`sdev agent forget\` makes it read the file afresh)\n`);
    return;
  }
  process.stdout.write(`agent (${result.mode}${result.brainUsed !== 'none' ? `, ${result.brainUsed} AI` : ''}) understood:\n`);
  for (const n of result.notes) process.stdout.write(`  ${n.line}: ${n.from}  ->  ${n.to}\n`);
}

function shebangRuntime(source: string): 'v1' | 'v2' | null {
  for (const raw of source.split('\n', 10)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#!sdev v2')) return 'v2';
    if (line.startsWith('#!sdev v1')) return 'v1';
  }
  return null;
}

function loadDialectFile(ref: string): DialectSpec | null {
  const p = isAbsolute(ref) ? ref : resolve(process.cwd(), ref);
  if (!existsSync(p)) return null;
  const src = stripSignature(readFileSync(p, 'utf8'));
  if (!isDialectSdevFile(src)) {
    throw new Error(`"${ref}" is not a valid .sdev dialect file (expected "to dialect_meta" or "to dialect_words").`);
  }
  return parseDialectFromSdev(src);
}

export function resolveDialect(sig: FileSignature | null, opt?: string): DialectSpec | null {
  if (opt === 'none') return null;
  if (opt) {
    if (opt.endsWith('.sdev') || existsSync(resolve(process.cwd(), opt))) {
      const fromFile = loadDialectFile(opt);
      if (fromFile) return fromFile;
    }
    const found = findDialect(opt);
    if (!found) throw new Error(`No local dialect or .sdev dialect file "${opt}". Run: sdev dialect list`);
    return found;
  }
  if (sig?.dialect) {
    const fromSig = findDialect(sig.dialect.replace(/^@[^/]+\//, ''));
    if (fromSig) return fromSig;
  }
  return activeDialect();
}

function shouldSkipUnderstander(
  code: string,
  dialect: DialectSpec | null,
  runtime: 'v1' | 'v2',
  agentMode?: AgentMode,
): boolean {
  if (agentMode === 'off') return true;
  if (agentMode === 'on') return false;
  if (dialect) return true;
  if (runtime === 'v2' && !wordsNeedReading(code)) return true;
  const quick = senseFile(code);
  return !quick.suspicious && quick.parses;
}

function findCortexRoot(file: string): string {
  let dir = dirname(resolve(file));
  for (;;) {
    if (existsSync(resolve(dir, 'cortex.json'))) return dir;
    const up = dirname(dir);
    if (up === dir) return dirname(resolve(file));
    dir = up;
  }
}

function prepareStage(rawSource: string, opts: PrepareOptions) {
  const signature = readSignature(rawSource);
  const plainSource = stripSignature(rawSource);
  if (isCortex(plainSource) || hasCortexShebang(plainSource) || opts.runtime === 'cortex') {
    const root = opts.file ? findCortexRoot(opts.file) : process.cwd();
    const relName = opts.file ? relative(root, resolve(opts.file)).replace(/\\/g, '/') : 'main.sdev';
    const readFile = (p: string) => {
      try {
        return stripSignature(readFileSync(resolve(root, p), 'utf8'));
      } catch {
        return null;
      }
    };
    const isPure = isCortex(plainSource) && !hasMixedVersionInCortex(plainSource);
    if (isPure || opts.agent === 'off') {
      const r = compileCortexSelfSync({ file: relName, source: plainSource, readFile }) ?? compileCortexFlexible({ file: relName, source: plainSource, readFile });
      if (!r.ok || !r.v2) {
        const errs = r.diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => formatCortexDiagnostic(d as Parameters<typeof formatCortexDiagnostic>[0]));
        throw new Error(errs.join('\n') || 'Cortex compilation failed');
      }
      for (const w of r.diagnostics.filter((d) => d.severity === 'warning')) {
        process.stderr.write(formatCortexDiagnostic(w as Parameters<typeof formatCortexDiagnostic>[0]) + '\n');
      }
      return {
        signature,
        dialect: null,
        runtime: 'v2' as const,
        surface: 'cortex' as const,
        projectRoot: root,
        code: r.v2,
        needsUnderstand: false,
        hasBoard: false,
      };
    }
    const flex = compileCortexFlexible({ file: relName, source: plainSource, readFile, allowMissingHeader: true });
    if (flex.ok && flex.v2) {
      for (const w of flex.diagnostics.filter((d) => d.severity === 'warning')) {
        process.stderr.write(formatCortexDiag(w) + '\n');
      }
      return {
        signature,
        dialect: null,
        runtime: 'v2' as const,
        surface: 'cortex' as const,
        projectRoot: root,
        code: flex.v2,
        needsUnderstand: false,
        hasBoard: false,
      };
    }
    // Dynamic v1/v2 constructs mixed inside a Cortex file: lower to normal sdev and run on v1.
    const normalSdev = translateCortexOrMixedToNormalSdev(plainSource, { file: relName, readFile });
    return {
      signature,
      dialect: null,
      runtime: 'v1' as const,
      surface: 'v1' as const,
      projectRoot: root,
      code: normalSdev,
      needsUnderstand: wordsNeedReading(normalSdev),
      hasBoard: extractBoardBlock(normalSdev) !== null,
    };
  }
  const body = stripBoardBlocks(plainSource);
  // v1 and `!#ai` with records, tasks, tests … are compiled, like v2, and never reworded
  const classic = opts.dialect && opts.dialect !== 'none' ? null : classicExtended(body);
  if (classic !== null) {
    return { signature, dialect: null, runtime: 'v2' as const, surface: 'v2' as const, projectRoot: null, code: classic, needsUnderstand: false, hasBoard: false };
  }
  const fallbackDialect = resolveDialect(signature, opts.dialect);

  let code: string;
  let dialect: DialectSpec | null;

  if (opts.dialect) {
    // Explicit `--dialect` flag overrides `#!dialect` file directives.
    const directive = extractDialectDirective(body);
    const cleaned = directive ? directive.stripped : body;
    const resolved = opts.dialect === 'none'
      ? { source: cleaned, dialect: null }
      : resolveDialectSource(cleaned, fallbackDialect, [], findDialect);
    code = resolved.source;
    dialect = resolved.dialect;
  } else {
    const directive = extractDialectDirective(body);
    const directiveFiles: Array<{ name: string; content: string }> = [];
    if (directive) {
      const candidate = isAbsolute(directive.target) ? directive.target : resolve(process.cwd(), directive.target);
      if (existsSync(candidate)) {
        directiveFiles.push({ name: directive.target, content: stripSignature(readFileSync(candidate, 'utf8')) });
      }
    }
    const resolved = resolveDialectSource(body, fallbackDialect, directiveFiles, (target) => findDialect(target));
    code = resolved.source;
    dialect = resolved.dialect;
  }

  const runtime: 'v1' | 'v2' =
    (opts.runtime === 'v1' || opts.runtime === 'v2' ? opts.runtime : null) ??
    shebangRuntime(body) ??
    (signature?.rt === 'v2' ? 'v2' : null) ??
    (dialect ? 'v2' : null) ??
    runtimePreference();

  // `!#ai` is translated before anyone asks whether the file can run as it is: read as v1,
  // its first line is "not" and a comment, and takes the statement after it away
  if (!dialect) code = aiInPlace(code);
  const needsUnderstand = !shouldSkipUnderstander(code, dialect, runtime, opts.agent);
  const hasBoard = extractBoardBlock(stripSignature(rawSource)) !== null;
  return { signature, dialect, runtime, surface: runtime, projectRoot: null, code, needsUnderstand, hasBoard };
}

function finishPrepare(
  stage: ReturnType<typeof prepareStage>,
  opts: PrepareOptions,
  agent: UnderstandResult | null,
): Prepared {
  let code = agent ? agent.source : stage.code;
  if (!opts.noExt && stage.surface !== 'cortex') code = applyExtensions(code);
  return {
    code,
    signature: stage.signature,
    dialect: stage.dialect,
    runtime: stage.runtime,
    surface: stage.surface,
    projectRoot: stage.projectRoot,
    agent,
    hasBoard: stage.hasBoard,
  };
}

/**
 * Names defined in the files this program pulls in with `link` / `use`, so
 * the understander treats calls into those libraries as defined instead of
 * "repairing" them (the IDE passes the same list from its open project).
 */
export function referencedNames(entryPath: string | null, source: string): string[] {
  const names = new Set<string>();
  const files = [
    ...localLinkFiles(entryPath, source).map((f) => f.content),
    ...Object.values(localModules(entryPath, source)),
  ];
  for (const content of files) for (const n of definedNames(content)) names.add(n);
  return [...names];
}

export function prepare(rawSource: string, opts: PrepareOptions = {}): Prepared {
  const stage = prepareStage(rawSource, opts);
  const agent = stage.needsUnderstand
    ? understand(stage.code, { mode: opts.agent, brain: opts.brain, dialect: stage.dialect, projectNames: referencedNames(opts.file ?? null, stage.code) })
    : null;
  return finishPrepare(stage, opts, agent);
}

/** Same as `prepare`, but warms the self-hosted Cortex compiler VM and may consult the AI brain when needed. */
export async function prepareAsync(rawSource: string, opts: PrepareOptions = {}): Promise<Prepared> {
  if (isCortex(stripSignature(rawSource)) || opts.runtime === 'cortex') {
    await warmCortexSelf();
  }
  const stage = prepareStage(rawSource, opts);
  const agent = stage.needsUnderstand
    ? await understandAsync(stage.code, { mode: opts.agent, brain: opts.brain, dialect: stage.dialect, projectNames: referencedNames(opts.file ?? null, stage.code) })
    : null;
  return finishPrepare(stage, opts, agent);
}

/** the file itself where `sdev` is only a link to it */
const realpath = (path: string): string => {
  try { return realpathSync(path); } catch { return path; }
};

function collectReferencedPaths(
  entryPath: string | null,
  source: string,
  pattern: RegExp,
): Array<{ spec: string; content: string }> {
  const out: Array<{ spec: string; content: string }> = [];
  const dir = entryPath ? dirname(resolve(entryPath)) : process.cwd();
  const seen = new Set<string>();

  const walk = (src: string) => {
    const re = new RegExp(pattern.source, pattern.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const spec = m[1];
      if (seen.has(spec)) continue;
      seen.add(spec);
      const candidates = isAbsolute(spec) ? [spec] : [resolve(dir, spec), resolve(process.cwd(), spec)];
      // the standard library that came with this `sdev`, for programs in any folder
      if (spec.startsWith('lang/stdlib/')) candidates.push(resolve(dirname(realpath(process.argv[1] ?? '.')), '..', spec));
      const hit = candidates.find((c) => existsSync(c));
      if (!hit) continue;
      const content = stripSignature(readFileSync(hit, 'utf8'));
      out.push({ spec, content });
      walk(content);
    }
  };
  walk(source);
  return out;
}

/** Local `use "path"` modules, read relative to the file then the CWD. */
export function localModules(entryPath: string | null, source: string): Record<string, string> {
  const modules: Record<string, string> = {};
  for (const { spec, content } of collectReferencedPaths(entryPath, source, /\buse\s+"([^"@][^"]*)"/g)) {
    modules[spec] = content;
  }
  return modules;
}

/** Local `link "path"` files, read relative to the file then the CWD. */
export function localLinkFiles(entryPath: string | null, source: string): LinkableFile[] {
  return collectReferencedPaths(
    entryPath,
    source,
    /^[ \t]*link\b[^\n"']*["']([^"'\n]+)["'](?:\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?[ \t]*;?[ \t]*$/gm,
  ).map(({ spec, content }) => ({ name: spec, content }));
}

export interface RunOutcome {
  success: boolean;
  error?: string;
  /** the line the compiler named, in `prepared.code` (dialect prelude included) */
  errorLine?: number;
  /** the error is a mistake the checker found, not a failure while running */
  mistake?: boolean;
  webState?: WebState | null;
  webHtml?: string | null;
}

export async function runPrepared(
  prepared: Prepared,
  entryPath: string | null,
  opts: PrepareOptions = {},
  /** where program output goes (default: stdout) — `sdev test` captures it */
  sink?: (line: string) => void,
): Promise<RunOutcome> {
  const say = sink ?? ((line: string) => process.stdout.write(line + '\n'));

  let locked: { path: string; lock: LockFile } | null;
  try {
    locked = loadLock(entryPath);
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
  /** Compare what this run resolved with sdev.lock: warn, or stop under --frozen. */
  const lockFailure = async (used: LibraryBundle[]): Promise<string | null> => {
    if (!locked) return null;
    const problems = await checkLock(locked.lock, used, prepared.dialect);
    if (problems.length && opts.frozen) {
      return `sdev.lock check failed (--frozen):\n  ${problems.map((p) => p.message).join('\n  ')}`;
    }
    for (const p of problems) process.stderr.write(`warning: ${p.message}\n`);
    return null;
  };

  if (prepared.runtime === 'v2') {
    const { runWasm, WasmSubsetError } = await import('@/lang-bridge/wasm-runtime');
    const used: LibraryBundle[] = [];
    const modules = {
      // The low-level libraries ship with the CLI (shapes add a `use` for
      // hw.sdev after the program's own modules are collected).
      ...LOWLEVEL_MODULES,
      ...(entryPath ? localModules(entryPath, prepared.code) : {}),
      ...(await resolveLibraries(prepared.code, {
        pins: locked ? lockPins(locked.lock) : undefined,
        onBundle: (b) => used.push(b),
      })),
    };
    const v2LockError = await lockFailure(used);
    if (v2LockError) return { success: false, error: v2LockError };
    // Lines go out while the program runs (a server never ends), but not one by one.
    const printed = { lines: 0, text: '', at: 0 };
    const flushPrinted = () => {
      let left = Buffer.from(printed.text);
      printed.text = '';
      printed.at = Date.now();
      while (left.length) {
        try {
          left = left.subarray(writeSync(1, left));
        } catch (e) {
          const code = (e as NodeJS.ErrnoException).code;
          if (code === 'EPIPE' || code === 'EOF') process.exit(0); // nobody reads any more
          if (code !== 'EAGAIN') throw e;
        }
      }
    };
    const printNow = (line: string) => {
      printed.lines++;
      printed.text += line + '\n';
      if (printed.text.length > 16384 || Date.now() - printed.at > 30) flushPrinted();
    };
    const prevCwd = process.cwd();
    const targetCwd = prepared.surface === 'cortex' && prepared.projectRoot ? prepared.projectRoot : null;
    try {
      if (targetCwd && targetCwd !== prevCwd) process.chdir(targetCwd);
      const r = await runWasm(prepared.code, modules, {
        sourceLanguage: prepared.surface === 'cortex' ? 'English' : (opts.lang ?? 'auto'),
        dialect: prepared.dialect,
        cwd: (targetCwd ?? prevCwd).replace(/\\/g, '/'),
        permissions: opts.permissions,
        args: [...programArgs],
        net: true,
        compiled: compiledStore(),
        onLine: sink ? undefined : printNow,
        onWait: sink ? undefined : (errors) => { flushPrinted(); if (errors) process.stderr.write(errors); },
      });
      flushPrinted();
      for (const line of sink ? r.output : r.output.slice(printed.lines)) say(line);
      return { success: r.success, error: r.error ?? undefined, errorLine: r.errorLine, mistake: r.mistake };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        success: false,
        error: e instanceof WasmSubsetError ? `the self-hosted sdev compiler cannot compile this yet: ${msg}` : msg,
        errorLine: e instanceof WasmSubsetError ? e.line : undefined,
      };
    } finally {
      if (targetCwd && process.cwd() !== prevCwd) {
        try { process.chdir(prevCwd); } catch { /* ignore */ }
      }
    }
  }

  const v1LockError = await lockFailure([]);
  if (v1LockError) return { success: false, error: v1LockError };

  try {
    const linkFiles = localLinkFiles(entryPath, prepared.code);
    const found = new Set(linkFiles.map((f) => f.name));
    for (const m of prepared.code.matchAll(/^[ \t]*link\b[^\n"']*["']([^"'\n]+)["']/gm)) {
      if (!found.has(m[1])) {
        process.stderr.write(`warning: link "${m[1]}" — file not found (looked next to ${entryPath ?? 'the program'} and in ${process.cwd()})\n`);
      }
    }
    const linked = resolveLinks(prepared.code, linkFiles, {
      entryName: entryPath ?? '<entry>',
    });
    const lexer = new Lexer(stripBoardBlocks(linked), {
      sourceLanguage: opts.lang ?? 'auto',
      dialect: prepared.dialect,
    });
    const ast = new Parser(lexer.tokenize()).parse();
    let printed = 0;
    const interpreter = new Interpreter((line) => { printed++; say(line); });
    // The terminal has no canvas: accept drawing calls so canvas programs
    // still run, then say where the picture can be seen.
    let drawn = 0;
    let turtle: TurtleState = { ...DEFAULT_TURTLE };
    createGraphicsBuiltins(
      () => { drawn++; },
      () => turtle,
      (state) => { turtle = { ...turtle, ...state }; },
    ).forEach((fn, name) => interpreter.getGlobalEnv().define(name, fn));
    if (opts.permissions) guardEnvironment(interpreter.getGlobalEnv(), opts.permissions);
    interpreter.interpret(ast);
    const note = (msg: string) => process.stderr.write(process.stderr.isTTY ? `\x1b[2m${msg}\x1b[0m\n` : `${msg}\n`);
    if (drawn > 0) {
      note(`(drew ${drawn} canvas command${drawn === 1 ? '' : 's'} — the terminal cannot show a canvas; open this file in the web IDE at ${IDE_URL} to see it)`);
    }
    if (printed === 0 && drawn === 0 && prepared.hasBoard) {
      note(`(this file is board firmware — simulate it or flash it to a board from the Hardware panel of the web IDE at ${IDE_URL})`);
    }
    return {
      success: true,
      webState: interpreter.getWebState(),
      webHtml: interpreter.getWebHtml(),
    };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * A failed run's message in the reader's language, with keywords spelled the
 * way the program's dialect spells them (`--messages <lang>` or SDEV_LANG pick
 * the language; a dialect in one of our languages picks its own). Plain
 * English canonical programs keep the tools' own wording.
 */
export function runErrorMessage(prepared: Pick<Prepared, 'dialect' | 'code'>, outcome: RunOutcome, explicit?: string | null): string {
  const error = outcome.error ?? 'program failed';
  const lang = chooseMessageLanguage({ dialect: prepared.dialect, explicit: explicit ?? process.env.SDEV_LANG ?? null });
  if (!wantsLocalizedErrors(lang, prepared.dialect)) return outcome.mistake && outcome.errorLine ? `line ${outcome.errorLine}: ${error}` : error;
  const prelude = prepared.dialect ? preludeSource(prepared.dialect) : '';
  const offset = prelude ? prelude.split('\n').length : 0;
  return localizeError(error, {
    lang,
    dialect: prepared.dialect,
    line: authorLine(outcome.errorLine, offset),
    source: prepared.code,
    lineOffset: offset,
  });
}

/** the gaps (`todo`) of a program, one line each, in the reader's language */
export function gapLines(file: string, gaps: Gap[] = [], explicit?: string | null): string[] {
  const lang = chooseMessageLanguage({ dialect: null, explicit: explicit ?? process.env.SDEV_LANG ?? null });
  return gaps.map((g) => `${basename(file)}:${g.line}  ${wantsLocalizedErrors(lang, null) ? localizeError(g.message, { lang }) : g.message}${g.note ? `  (${g.note})` : ''}`);
}

export function readSource(file: string): string {
  const p = resolve(process.cwd(), file);
  if (!existsSync(p)) throw new Error(`File not found: ${p}`);
  return readFileSync(p, 'utf8');
}
