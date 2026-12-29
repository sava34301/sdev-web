import { Lexer, LexerOptions } from '../core/lexer';
import { Parser } from '../core/parser';
import { Interpreter } from './interpreter';
import type { WebState } from '../stdlib/web';
import { stripBoardBlocks } from '../hardware/strip';
import { understand, understandAsync, stripAgentDirectives, reconsider, asWritten, parses, wordsNeedReading, isCortexSource, isPureCortexSource } from '../agent';
import type { UnderstandOptions, UnderstandResult } from '../agent';
import {
  compileCortexFlexible,
  hasCortexShebang,
  hasMixedVersionInCortex,
  translateCortexOrMixedToNormalSdev,
} from '../cortex/mixed';
import { formatDiagnostic as formatCortexDiag } from '../cortex';
import { setStatsSourceRunner } from '../builtins/stats';
import { guardEnvironment, refusalFor, type Permission } from '../permissions';
import { classicExtended } from '../tools/classic-extended';

export interface ExecutionResult {
  success: boolean;
  output: string[];
  error?: string;
  /** Language detected/used by the built-in translator, if any. */
  detectedLanguage?: string | null;
  /** Captured WebState when the program calls Web Toolkit functions (`page(...)`, etc.). */
  webState?: WebState | null;
  /** Rendered HTML document when the program produced a web page. */
  webHtml?: string | null;
  /** Canonical normal sdev produced when understanding or mixed-version Cortex harmonization ran. */
  understoodSource?: string;
}

export interface ExecuteOptions extends LexerOptions {
  /**
   * The understanding agent. Omit for the default (rules + memory, AI when
   * the file still doesn't make sense), pass options to steer it, or `false`
   * to run the source exactly as written.
   */
  agent?: UnderstandOptions | false;
  /** Optional entry file name for Cortex diagnostics and relative imports. */
  file?: string;
  /** Optional module / file reader for Cortex imports. */
  readFile?: (relPath: string) => string | null;
  /** Optional virtual workspace files for WASM fs.read_text / fs.write_text. */
  vfsFiles?: Record<string, string>;
  onVfsWrite?: (path: string, content: string) => void;
  /**
   * Run as someone else's shared program, allowed only these host groups (what
   * its `// needs …` header declares). The program is refused before it runs
   * if it calls anything else, and the runtime refuses such calls too. The
   * online AI is never asked about it unless `ai` is granted.
   * Omit for your own programs.
   */
  permissions?: readonly Permission[];
}

/** Refuse a shared program before it runs. null = it may run. */
function permissionRefusal(source: string, options: ExecuteOptions): ExecutionResult | null {
  if (!options.permissions) return null;
  const why = refusalFor(source, options.permissions);
  return why ? { success: false, output: [], error: why, detectedLanguage: null } : null;
}

/** A shared program without the `ai` grant never reaches the online AI. */
function agentFor(options: ExecuteOptions): ExecuteOptions {
  if (!options.permissions || options.permissions.includes('ai') || options.agent === false) return options;
  return { ...options, agent: { ...(options.agent ?? {}), brain: 'local' } };
}

export function pickRuntime(source: string): 'v1' | 'v2' | 'cortex' {
  if (isCortexSource(source) || hasCortexShebang(source)) return 'cortex';
  // v1 with records, tasks, tests … is compiled, like v2
  if (classicExtended(source) !== null) return 'v2';
  const head = source.split('\n', 15);
  for (const raw of head) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#!sdev cortex')) return 'cortex';
    if (line.startsWith('#!sdev v2')) return 'v2';
    if (line.startsWith('#!sdev v1')) return 'v1';
  }
  if (typeof localStorage !== 'undefined') {
    const pref = localStorage.getItem('sdev_runtime');
    if (pref === 'cortex') return 'cortex';
    if (pref === 'v2' || pref === 'v2-wasm') return 'v2';
    if (pref === 'v1') return 'v1';
  }
  return 'v1';
}

/**
 * Compile and run `#!sdev cortex` (including mixed-version Cortex files):
 * parse → type/effect check → lower to canonical sdev → execute on the seed VM
 * (or normal sdev interpreter when dynamic mixed-version constructs are used).
 */
export async function executeCortex(source: string, options: ExecuteOptions = {}): Promise<ExecutionResult & { loweredV2?: string }> {
  const refused = permissionRefusal(source, options);
  if (refused) return refused;
  const { runWasm } = await import('@/lang-bridge/wasm-runtime');
  const file = options.file ?? 'main.sdev';
  const readFile = options.readFile ?? ((relPath: string) => {
    const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    return options.vfsFiles?.[norm] ?? options.vfsFiles?.[relPath] ?? null;
  });
  const isMixed = !isPureCortexSource(source) && (hasMixedVersionInCortex(source) || !isCortexSource(source));
  const compiled = compileCortexFlexible({
    file,
    source,
    readFile,
    allowMissingHeader: options.agent !== false,
  });

  if (!compiled.ok || !compiled.v2) {
    // When a Cortex file mixes dynamic v1/v2/sdev:ai constructs that go beyond
    // Phase-1 static types, let the understander lower the mixed file to normal sdev.
    if (isMixed && options.agent !== false) {
      const normalSdev = translateCortexOrMixedToNormalSdev(source, { file, readFile });
      const candidate = wordsNeedReading(normalSdev)
        ? await understandFor(normalSdev, options, true)
        : normalSdev;
      const dynRun = execute(candidate, { ...options, agent: false });
      if (dynRun.success) {
        lastAgentRun = {
          source: candidate,
          changed: candidate.trim() !== source.trim(),
          mode: 'auto',
          brainUsed: 'none',
          cached: false,
          learned: {},
          unresolved: [],
          notes: [{ line: 1, from: '#!sdev cortex', to: 'normal sdev', why: 'harmonized mixed-version Cortex file to normal sdev', source: 'rules' }],
        };
        return { ...dynRun, understoodSource: candidate };
      }
    }
    const errors = compiled.diagnostics
      .filter((d) => d.severity === 'error')
      .map((d) => formatCortexDiag(d));
    return {
      success: false,
      output: [],
      error: errors.join('\n') || 'Cortex compilation failed',
      detectedLanguage: 'English',
    };
  }

  const understoodSource = compiled.harmonizedSource
    ? translateCortexOrMixedToNormalSdev(source, { file, readFile })
    : undefined;
  if (understoodSource) {
    lastAgentRun = {
      source: understoodSource,
      changed: true,
      mode: 'auto',
      brainUsed: 'none',
      cached: false,
      learned: {},
      unresolved: [],
      notes: [{ line: 1, from: '#!sdev cortex', to: 'normal sdev', why: 'harmonized mixed-version Cortex file to normal sdev', source: 'rules' }],
    };
  }

  const warnings = compiled.diagnostics
    .filter((d) => d.severity === 'warning')
    .map((d) => formatCortexDiag(d));
  try {
    const r = await runWasm(compiled.v2, undefined, {
      sourceLanguage: 'English',
      vfsFiles: options.vfsFiles,
      onVfsWrite: options.onVfsWrite,
      permissions: options.permissions,
    });
    return {
      success: r.success,
      output: [...warnings, ...r.output],
      error: r.error ?? undefined,
      detectedLanguage: 'English',
      webHtml: r.webHtml ?? null,
      webState: r.webState ?? null,
      loweredV2: compiled.v2,
      understoodSource,
    };
  } catch (e) {
    return {
      success: false,
      output: warnings,
      error: e instanceof Error ? e.message : String(e),
      detectedLanguage: 'English',
      loweredV2: compiled.v2,
      understoodSource,
    };
  }
}

/**
 * Run sdev v2 source. v2 has ONE implementation: the sdev-written compiler
 * (lang/compiler/*.sdev) executing on the seed VM. No JavaScript interpreter.
 */
export async function executeV2(source: string, options: ExecuteOptions = {}): Promise<ExecutionResult> {
  const refused = permissionRefusal(source, options);
  if (refused) return refused;
  options = agentFor(options);
  const { runWasm, WasmSubsetError } = await import('@/lang-bridge/wasm-runtime');
  const wasmOptions = { permissions: options.permissions };
  const classic = classicExtended(source);
  if (classic !== null) options = { ...options, agent: false };
  try {
    const written = classic ?? asWritten(source);
    let r: Awaited<ReturnType<typeof runWasm>>;
    if (options.agent !== false && wordsNeedReading(written)) {
      const understood = await understandFor(source, options, true);
      try {
        r = await runWasm(understood, undefined, wasmOptions);
        return {
          success: r.success,
          output: r.output,
          error: r.error ?? undefined,
          detectedLanguage: null,
          webHtml: r.webHtml ?? null,
          webState: r.webState ?? null,
        };
      } catch {
        // the reading does not compile — try the file as written
      }
    }
    try {
      r = await runWasm(written, undefined, wasmOptions);
    } catch (first) {
      if (!(first instanceof WasmSubsetError) || options.agent === false) throw first;
      const understood = await understandFor(source, options, true);
      if (understood.trim() === written.trim()) throw first;
      try { r = await runWasm(understood, undefined, wasmOptions); } catch { throw first; }
    }
    return {
      success: r.success,
      output: r.output,
      error: r.error ?? undefined,
      detectedLanguage: null,
      webHtml: r.webHtml ?? null,
      webState: r.webState ?? null,
    };
  } catch (e) {
    const notYet = e instanceof WasmSubsetError;
    return {
      success: false,
      output: [],
      error: notYet
        ? `the self-hosted sdev compiler cannot compile this yet: ${(e as Error).message}`
        : e instanceof Error ? e.message : String(e),
      detectedLanguage: null,
    };
  }
}

/** What the agent did on the most recent run — the IDE shows this. */
export let lastAgentRun: UnderstandResult | null = null;

export function setLastAgentRun(result: UnderstandResult | null): void {
  lastAgentRun = result;
}

/**
 * Run the understanding agent in front of the compiler. `!#agent:off` in the
 * file, or `agent: false` here, skips it entirely.
 */
async function understandFor(source: string, options: ExecuteOptions, allowAI: boolean): Promise<string> {
  if (options.agent === false) return stripAgentDirectives(source);
  const opts = { dialect: options.dialect ?? null, ...(options.agent ?? {}) };
  const result = allowAI ? await understandAsync(source, opts) : understand(source, opts);
  lastAgentRun = result;
  return result.source;
}

/** Async entry point: Cortex and v2 go to the self-hosted toolchain, v1 to the interpreter. */
export async function executeAsync(source: string, options: ExecuteOptions = {}): Promise<ExecutionResult> {
  const refused = permissionRefusal(source, options);
  if (refused) return refused;
  options = agentFor(options);
  const rt = pickRuntime(source);
  if (rt === 'cortex') return executeCortex(source, options);
  if (rt === 'v2') return executeV2(source, options);
  const understood = await understandFor(source, options, true);
  const first = execute(understood, { ...options, agent: false });
  if (first.success || options.agent === false || !first.error) return first;
  const written = asWritten(source);
  if (understood.trim() !== written.trim() && parses(written)) return execute(written, { ...options, agent: false });
  if (understood.trim() === written.trim() && parses(written)) return first;
  const retry = await reconsider(source, first.error, { dialect: options.dialect ?? null, ...(options.agent || {}) }).catch(() => null);
  if (!retry) return first;
  const second = execute(retry.source, { ...options, agent: false });
  if (second.success) { lastAgentRun = retry; return second; }
  return first;
}

export function execute(source: string, options: ExecuteOptions = {}): ExecutionResult {
  const output: string[] = [];
  const refused = permissionRefusal(source, options);
  if (refused) return refused;
  options = agentFor(options);

  const rt = pickRuntime(source);
  const translateCx = Boolean(options.agent && typeof options.agent === 'object' && options.agent.translateCortex);
  const mixedCx = rt === 'cortex' && options.agent !== false && !isPureCortexSource(source);
  if ((rt === 'cortex' && !translateCx && !mixedCx) || rt === 'v2') {
    return {
      success: false,
      output,
      error: `sdev ${rt} runs only on the self-hosted compiler (async). Use executeAsync().`,
      detectedLanguage: null,
    };
  }

  const plain = stripAgentDirectives(source);
  const agentOpts = options.agent === false ? null : { dialect: options.dialect ?? null, ...(options.agent ?? {}) };
  let understood = plain;
  if (agentOpts) {
    const result = understand(source, agentOpts);
    lastAgentRun = result;
    understood = result.source;
  }

  const attempt = (src: string): ExecutionResult => {
    const lineOutput: string[] = [];
    try {
      const cleaned = stripBoardBlocks(src);
      const lexer = new Lexer(cleaned, options);
      const tokens = lexer.tokenize();

      const parser = new Parser(tokens);
      const ast = parser.parse();

      const interpreter = new Interpreter((msg) => lineOutput.push(msg));
      if (options.permissions) guardEnvironment(interpreter.getGlobalEnv(), options.permissions);
      interpreter.interpret(ast);

      return {
        success: true,
        output: lineOutput,
        detectedLanguage: lexer.detectedLanguage,
        webState: interpreter.getWebState(),
        webHtml: interpreter.getWebHtml(),
      };
    } catch (e) {
      if (e instanceof Error) return { success: false, output: lineOutput, error: e.message };
      return { success: false, output: lineOutput, error: String(e) };
    }
  };

  const first = attempt(understood);
  if (first.success || understood === plain) return first;
  const writtenAttempt = attempt(plain);
  return writtenAttempt.success ? writtenAttempt : first;
}

// knit() runs code chunks of a literate document as classic sdev, exactly as written.
setStatsSourceRunner((source) => {
  const r = execute(source, { agent: false });
  const lines = r.output.join('\n').split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return { ok: r.success, lines, error: r.error ?? '' };
});
