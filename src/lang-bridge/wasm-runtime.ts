/**
 * WASM stage-0 runtime for SDEV v2.
 *
 * Loads the hand-written seed VM (public/wasm/sdev-seed.wasm), compiles the
 * source via the SELF-HOSTED compiler shim (Milestone 5p — the JS bootstrap
 * is no longer in this path), streams bytecode + string pool into WASM
 * linear memory, and invokes `run`. Host imports print into an output buffer.
 *
 * If compilation fails because the source uses a feature outside the
 * stage-0 subset (lists, functions, pipelines, etc.), `runWasm` throws
 * `WasmSubsetError` so callers can fall back to the JS reference runtime.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { PermissionDenied, type Permission } from '@/lang/permissions';
import { compile as selfCompile, setSeedLoader } from './compile-self.mjs';
import { applyFmath, writeBlobToMemory, readSliceFromMemory, thrownText } from './seed-vm.mjs';
import type { ThrownExports } from './seed-vm.mjs';
import { createNet, netRequest, withMemory } from './net-host.mjs';
import { answerCrypto } from './crypto-host.mjs';
import { bytesOf, textOf } from './file-bytes.mjs';
import { translateSource, type TranslatorDialect } from '@/lang/tools/translator';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { usesClassic } from './extended/classic.mjs';
import type { WebState } from '@/lang/stdlib/web';

export class WasmSubsetError extends Error {
  /** the line the reference compiler named, in the source given to runWasm */
  line?: number;
  constructor(message: string, line?: number) {
    super(message);
    if (line) this.line = line;
  }
}

/** `[sdev v2] line N: …` → N (0 when the compiler did not know the line) */
function compilerLine(e: unknown): number | undefined {
  const m = /^\[sdev v2\] line (\d+): /.exec(e instanceof Error ? e.message : String(e));
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : undefined;
}

export function webStateFromRawDocument(doc: string): WebState {
  const titleMatch = doc.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim() : 'sdev Web App';
  const styleBlocks = Array.from(doc.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)).map((m) => m[1].trim()).filter(Boolean);
  const scriptBlocks = Array.from(doc.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)).map((m) => m[1].trim()).filter(Boolean);
  const bodyMatch = doc.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyWithoutScripts = (bodyMatch ? bodyMatch[1] : doc).replace(/<script[\s\S]*?<\/script>/gi, '').trim();
  return {
    title,
    lang: 'en',
    dir: 'ltr',
    htmlAttrs: {},
    bodyAttrs: {},
    head: [],
    stack: [[bodyWithoutScripts]],
    css: styleBlocks,
    js: scriptBlocks,
    moduleJs: [],
    theme: 'sdev-dark',
    includeUtilities: true,
    rawDocument: doc,
    produced: true,
  };
}

// The SDEV standard library, web toolkit, type checker, and self-hosted
// interpreter ship with the website, so `use "lang/stdlib/v2/oce.sdev"`,
// `use "lang/stdlib/v2/web.sdev"`, `use "lang/compiler/typecheck.sdev"`, and
// `use "lang/runtime/interpreter.sdev"` work in the browser just like on CLI.
// Files load lazily, only when a program names them.
type Loader = () => Promise<string>;
let STDLIB: Record<string, Loader> = {};
try {
  STDLIB = import.meta.glob(
    [
      '/lang/stdlib/**/*.sdev',
      '/lang/web/*.sdev',
      '/lang/compiler/typecheck.sdev',
      '/lang/runtime/interpreter.sdev',
      '/lang/compiler/v1_*.sdev',
    ],
    { query: '?raw', import: 'default' },
  ) as Record<string, Loader>;
} catch { /* not running under Vite (Node / Bun) — files come from disk */ }

const USE_RE = /^[ \t]*use "([^"]+)"[ \t]*$/gm;

/** Add every shipped stdlib file the program (transitively) uses. */
export async function withStdlib(source: string, modules?: Record<string, string> | null): Promise<Record<string, string> | null> {
  if (Object.keys(STDLIB).length === 0) return modules ?? null;
  const out: Record<string, string> = { ...(modules ?? {}) };
  const queue = [source, ...Object.values(out)];
  let added = false;
  while (queue.length) {
    const text = queue.pop()!;
    for (const m of text.matchAll(USE_RE)) {
      const path = m[1];
      if (path in out) continue;
      const load = STDLIB['/' + path.replace(/^\.?\//, '')];
      if (!load) continue;
      out[path] = await load();
      queue.push(out[path]);
      added = true;
    }
  }
  return added || modules ? out : null;
}

interface SeedExports extends ThrownExports {
  memory: WebAssembly.Memory;
  code_base: () => number;
  set_prog_len: (n: number) => void;
  run: () => number;
  sdev_version: () => number;
  alloc_str: (n: number) => number;
}

let cached: Promise<WebAssembly.Module> | null = null;
let cachedBytes: Promise<ArrayBuffer> | null = null;
let cachedOracleCompile: ((src: string, opts?: { readModule?: (p: string) => string }) => unknown) | null = null;
const compiledProgramCache = new Map<string, { bytecode: Uint8Array; stringPool: Uint8Array }>();
const COMPILED_CACHE_MAX = 16;

function compiledCacheKey(source: string, modules?: Record<string, string>): string {
  if (!modules) return source;
  const keys = Object.keys(modules).sort();
  let key = source + '\0';
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    key += k + '\0' + modules[k] + '\0';
  }
  return key;
}

export async function loadSeedBytes(): Promise<ArrayBuffer> {
  if (!cachedBytes) {
    cachedBytes = fetch('/wasm/sdev-seed.wasm')
      .then(r => { if (!r.ok) throw new Error(`fetch sdev-seed.wasm: ${r.status}`); return r.arrayBuffer(); });
  }
  return cachedBytes;
}

/** The compiled seed VM module (fetched and compiled once per page). */
export async function loadSeed(): Promise<WebAssembly.Module> {
  if (!cached) {
    cached = loadSeedBytes().then(buf => WebAssembly.compile(buf));
  }
  return cached;
}

export interface RunWasmOptions {
  /** Natural language of the source: 'auto' (default), 'English', or a name. */
  sourceLanguage?: string | null;
  /** Active dialect — its words are already canonical and stay untouched. */
  dialect?: TranslatorDialect | null;
  /** Optional in-memory virtual files (e.g. open IDE workspace tabs) visible to read_file / fs.read_text. */
  vfsFiles?: Record<string, string>;
  /** Optional callback notified whenever write_file / fs.write_text writes a normal file path. */
  onVfsWrite?: (path: string, content: string) => void;
  /** Optional command-line arguments returned by read_file("sdev:args") / sys.args(). */
  args?: string[];
  /** Optional working directory returned by read_file("sdev:cwd") / sys.cwd(). */
  cwd?: string;
  /**
   * Set for someone else's shared program: the host groups it declared
   * (`// needs …`). Files and network calls outside them are refused.
   * Omit for your own programs.
   */
  permissions?: readonly Permission[];
  /** Outside a web page: may the program open connections? (The command line says yes.) */
  net?: boolean;
  /** Called with each line as it is printed, for programs that run for long. */
  onLine?: (line: string) => void;
  /** Called before the program waits for the network, with what it wrote to sdev:err since. */
  onWait?: (errors: string) => void;
  /** Where compiled programs are kept from one start to the next (cli/compiled.ts). */
  compiled?: {
    get(key: string): { bytecode: Uint8Array; stringPool: Uint8Array } | null;
    put(key: string, program: { bytecode: Uint8Array; stringPool: Uint8Array }): void;
  };
}

/** Is `text` (plain letters) among a program's own texts? */
function decodesTo(pool: Uint8Array, text: string): boolean {
  return new TextDecoder('latin1').decode(pool).includes(text);
}

export async function runWasm(
  source: string,
  modules?: Record<string, string>,
  options: RunWasmOptions = {},
): Promise<{ success: boolean; output: string[]; error: string | null; errorLine?: number; mistake?: boolean; webHtml?: string | null; webState?: WebState | null }> {
  const output: string[] = [];
  let webHtml: string | null = null;

  // ── Built-in multilingual pass ──
  // Part of the language, not the IDE: any entry point that reaches the
  // self-hosted toolchain accepts sdev written in a supported human
  // language, translated onto the canonical v2 surface first.
  // When a personal dialect is active, canonicalize() has already translated
  // the dialect's words — skip translateSource so user identifiers in
  // Bulgarian or other scripts are never rewritten as keywords.
  const lang = options.sourceLanguage ?? 'auto';
  if (!options.dialect && lang !== 'English' && lang !== null) {
    const old = usesClassic(source);
    const opts = { target: old ? 'v1' as const : 'v2' as const, dialect: null };
    source = translateSource(source, lang, opts).translated;
    if (modules) {
      modules = Object.fromEntries(
        Object.entries(modules).map(([k, v]) => [k, old && /^\s*#!sdev v2/m.test(v) ? v : translateSource(v, lang, opts).translated]),
      );
    }
  }

  // Milestone 5q: floats and host I/O are compiled by the self-hosted
  // codegen itself, so there is no bootstrap-only carve-out left here.
  // Compile source to bytecode via the self-hosted compiler shim.
  modules = (await withStdlib(source, modules)) ?? undefined;
  setSeedLoader(loadSeedBytes);
  const isDiagnosticError = (msg: string) =>
    /unknown function|expected \d+ args|joining lists with \+|unknown (?:parent )?kind|outside of a loop|too many (?:globals|locals)|overflow|program too large/.test(msg);

  // Check with the reference compiler first so syntax or semantic issues fail
  // fast without spinning up the WASM self-hosted compiler.
  const cacheKey = compiledCacheKey(source, modules);
  let program = compiledProgramCache.get(cacheKey) ?? options.compiled?.get(cacheKey) ?? undefined;
  if (!program) {
    try {
      if (!cachedOracleCompile) {
        const oracle = await import('./oracle/compile.mjs');
        cachedOracleCompile = oracle.compile;
      }
      cachedOracleCompile(source, modules ? { readModule: (path: string) => modules?.[path] ?? '' } : {});
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).replace(/^\[sdev v2\] line \d+: /, '');
      if (isDiagnosticError(msg) || (e as { extended?: boolean }).extended) {
        if ((e as { extended?: boolean }).extended) await import('@/lang/diagnostics/extended-messages');
        // `mistake`: found by checking the program (types, failures, ownership), so its line matters most
        return { success: false, output: [], error: msg, errorLine: compilerLine(e), mistake: (e as { extended?: boolean }).extended };
      }
      throw new WasmSubsetError(msg, compilerLine(e));
    }

    try {
      program = await selfCompile(source, modules ?? null);
      if (program.bytecode.length === 0) throw new Error('stage-0 compiler produced no bytecode');
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).replace(/^\[sdev v2\] line \d+: /, '');
      if (isDiagnosticError(msg) || (e as { extended?: boolean }).extended) {
        if ((e as { extended?: boolean }).extended) await import('@/lang/diagnostics/extended-messages');
        // `mistake`: found by checking the program (types, failures, ownership), so its line matters most
        return { success: false, output: [], error: msg, errorLine: compilerLine(e), mistake: (e as { extended?: boolean }).extended };
      }
      // Signal "not in stage-0 subset" so the dispatcher can fall back to the understander.
      throw new WasmSubsetError(msg, compilerLine(e));
    }

    if (compiledProgramCache.size >= COMPILED_CACHE_MAX) {
      const oldest = compiledProgramCache.keys().next().value;
      if (oldest !== undefined) compiledProgramCache.delete(oldest);
    }
    compiledProgramCache.set(cacheKey, program);
    options.compiled?.put(cacheKey, program);
  }

  // the letters of picture.sdev, only for programs that write with them
  const letters = decodesTo(program.stringPool, 'sdev:letters:') ? (await import('./extended/letters.mjs')).lettersFor : null;
  const module = await loadSeed();
  /* eslint-disable prefer-const */
  let mem!: WebAssembly.Memory;
  let allocStr!: (n: number) => number;
  /* eslint-enable prefer-const */
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  // Browser file I/O maps onto localStorage under an "sdev:file:" namespace,
  // so the same read_file/write_file builtins work in the IDE without
  // dragging in a proper virtual filesystem yet.
  const normVfsPath = (p: string) => p.replace(/\\/g, '/').replace(/^\.\//, '');
  const memVfs = new Map<string, string | Uint8Array>(
    Object.entries(options.vfsFiles ?? {}).map(([k, v]) => [normVfsPath(k), v]),
  );
  let exitCode = 0;
  let errText = '';

  // the command line gives and takes files as they are (cli/env.ts)
  const disk = (typeof localStorage === 'undefined' ? null : localStorage) as { fileBytes?: (path: string) => Uint8Array | null; keepFile?: (path: string, bytes: Uint8Array) => void } | null;
  const readVfs = (path: string): Uint8Array | null => {
    try {
      if (disk?.fileBytes) return disk.fileBytes(path);
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('sdev:file:' + path) : null;
      return raw == null ? null : bytesOf(raw);
    } catch { return null; }
  };
  const writeVfs = (path: string, bytes: Uint8Array): boolean => {
    try {
      if (typeof localStorage === 'undefined') return false;
      if (disk?.keepFile) disk.keepFile(path, bytes);
      else localStorage.setItem('sdev:file:' + path, textOf(bytes));
      return true;
    } catch { return false; }
  };
  const net = options.net || typeof XMLHttpRequest !== 'undefined' ? createNet() : null;
  const askNet = (what: string, request: Uint8Array): Uint8Array => {
    if (request[0] !== 107 && options.permissions && !options.permissions.includes('net')) throw new PermissionDenied(what, 'net');
    if (request[0] === 119 && options.onWait) { options.onWait(errText); errText = ''; }
    return net?.ask(request) ?? new Uint8Array(0);
  };
  const print = (line: string) => { output.push(line); options.onLine?.(line); };
  const instance = await WebAssembly.instantiate(module, {
    env: {
      host_say_i32: (n: number) => print(String(n)),
      host_say_str: (ptr: number, len: number) => print(decoder.decode(readSliceFromMemory(mem, ptr, len))),
      host_say_f64: (x: number) => print(String(x)),
      host_fmath: (op: number, a: number, b: number): number => applyFmath(op, a, b),
      host_read_file: (ptr: number, len: number): number => {
        const request = netRequest(readSliceFromMemory(mem, ptr, len));
        if (request) return writeBlobToMemory(mem, allocStr, askNet('the network', withMemory(request, mem)));
        const secret = answerCrypto(readSliceFromMemory(mem, ptr, len));
        if (secret) return writeBlobToMemory(mem, allocStr, secret);
        const path = decoder.decode(readSliceFromMemory(mem, ptr, len));
        const packed = letters?.(path);
        if (packed != null) return writeBlobToMemory(mem, allocStr, encoder.encode(packed));
        if (path === 'sdev:args') {
          return writeBlobToMemory(mem, allocStr, encoder.encode((options.args ?? []).join('\n')));
        }
        if (path === 'sdev:cwd') {
          return writeBlobToMemory(mem, allocStr, encoder.encode(options.cwd ?? '.'));
        }
        if (path === 'sdev:wgpu:probe') {
          const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
          return writeBlobToMemory(mem, allocStr, encoder.encode(hasGpu ? '1' : '0'));
        }
        if (path === 'sdev:wgpu:info') {
          const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
          const desc = hasGpu
            ? 'webgpu: browser navigator.gpu adapter'
            : 'webgpu: unavailable (falling back to CPU)';
          return writeBlobToMemory(mem, allocStr, encoder.encode(desc));
        }
        if (path.startsWith('sdev:')) {
          return writeBlobToMemory(mem, allocStr, new Uint8Array(0));
        }
        if (options.permissions && !options.permissions.includes('files')) throw new PermissionDenied('read_file', 'files');
        const norm = normVfsPath(path);
        const open = memVfs.get(norm);
        if (open !== undefined) return writeBlobToMemory(mem, allocStr, typeof open === 'string' ? bytesOf(open) : open);
        const bytes = readVfs(path) ?? (norm !== path ? readVfs(norm) : null) ?? new Uint8Array(0);
        return writeBlobToMemory(mem, allocStr, bytes);
      },
      host_write_file: (pPtr: number, pLen: number, dPtr: number, dLen: number): number => {
        const path = decoder.decode(readSliceFromMemory(mem, pPtr, pLen));
        const data = readSliceFromMemory(mem, dPtr, dLen).slice();
        if (path.startsWith('sdev:exit:')) {
          exitCode = Number(path.slice(10)) | 0;
          return 0;
        }
        if (path === 'sdev:err') {
          errText += decoder.decode(data);
          return 0;
        }
        if (path === 'sdev:web:html') {
          webHtml = decoder.decode(data);
          return 0;
        }
        if (path.startsWith('sdev:web:') || path.startsWith('sdev:wgpu:')) return 0;
        if (options.permissions && !options.permissions.includes('files')) throw new PermissionDenied('write_file', 'files');
        const norm = normVfsPath(path);
        memVfs.set(norm, data);
        options.onVfsWrite?.(norm, textOf(data));
        const wrote = writeVfs(path, data);
        return wrote || Boolean(options.onVfsWrite || options.vfsFiles) ? 0 : -1;
      },
      // The text at an address, empty when it cannot be read (in a browser the
      // site has to allow it). `http.sdev` says what went wrong.
      host_http_get: (ptr: number, len: number): number => {
        const url = decoder.decode(readSliceFromMemory(mem, ptr, len));
        const isPage = typeof XMLHttpRequest !== 'undefined';
        const answer = askNet('http_get', encoder.encode(isPage ? `fGET\n${url}\n\n` : `g${url}`));
        if (answer[0] !== 43) return writeBlobToMemory(mem, allocStr, new Uint8Array(0));
        let from = 1;
        if (isPage) while (from < answer.length && !(answer[from - 1] === 10 && answer[from - 2] === 10)) from++;
        return writeBlobToMemory(mem, allocStr, answer.slice(from));
      },
    },
  });

  const exports = instance.exports as unknown as SeedExports;
  mem = exports.memory;
  allocStr = exports.alloc_str;

  // Load string pool into 0x0000..0x1FFF and bytecode into code_base()
  const memU8 = new Uint8Array(mem.buffer);
  memU8.set(program.stringPool, 0);
  const codeBase = exports.code_base();
  if (codeBase + program.bytecode.length > memU8.length) {
    throw new Error('program too large for stage-0 memory');
  }
  memU8.set(program.bytecode, codeBase);
  exports.set_prog_len(program.bytecode.length);

  try {
    exports.run();
    if (errText) {
      const lines = errText.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
      for (const l of lines) if (l) output.push(l);
    }
    if (exitCode !== 0) {
      const errDetail = errText.trim() || output[output.length - 1] || `exited with status ${exitCode}`;
      return {
        success: false,
        output,
        error: errDetail,
        webHtml,
        webState: webHtml ? webStateFromRawDocument(webHtml) : null,
      };
    }
    return {
      success: true,
      output,
      error: null,
      webHtml,
      webState: webHtml ? webStateFromRawDocument(webHtml) : null,
    };
  } catch (e) {
    if (errText) {
      const lines = errText.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
      for (const l of lines) if (l) output.push(l);
    }
    const thrown = thrownText(exports, program.stringPool.length);
    if (thrown !== null) {
      return { success: false, output, error: thrown, webHtml, webState: webHtml ? webStateFromRawDocument(webHtml) : null };
    }
    const rawMsg = e instanceof Error ? e.message : String(e);
    const full = (exports.memory?.buffer.byteLength ?? 0) > 4_200_000_000;
    const friendly = full ? 'the program used up its 4 GB of memory'
      : rawMsg === 'unreachable' && (errText.trim() || output.length > 0)
        ? (errText.trim() || output[output.length - 1])
        : rawMsg;
    return { success: false, output, error: friendly, webHtml: null, webState: null };
  } finally {
    net?.close();
  }
}

export async function seedVersion(): Promise<number> {
  const mod = await loadSeed();
  const inst = await WebAssembly.instantiate(mod, {
    env: { host_say_i32: () => {}, host_say_str: () => {}, host_say_f64: () => {}, host_fmath: () => 0, host_read_file: () => 0, host_write_file: () => -1, host_http_get: () => 0 },
  });
  return (inst.exports as unknown as SeedExports).sdev_version();
}

/**
 * Compile a `#!sdev v2` program with the self-hosted compiler for inspection
 * only (the IDE's bytecode panel): returns the seed-VM bytecode and string
 * pool without running anything. Throws the compiler's message on failure.
 */
export async function compileV2Bytecode(source: string): Promise<{ bytecode: Uint8Array; stringPool: Uint8Array }> {
  const modules = (await withStdlib(source, undefined)) ?? undefined;
  setSeedLoader(loadSeedBytes);
  if (!cachedOracleCompile) {
    const oracle = await import('./oracle/compile.mjs');
    cachedOracleCompile = oracle.compile;
  }
  try {
    cachedOracleCompile(source, modules ? { readModule: (path: string) => modules?.[path] ?? '' } : {});
  } catch (e) {
    throw new Error((e instanceof Error ? e.message : String(e)).replace(/^\[sdev v2\] line \d+: /, ''));
  }
  const program = await selfCompile(source, modules ?? null);
  return { bytecode: program.bytecode, stringPool: program.stringPool };
}

let prewarmed: Promise<void> | null = null;
/**
 * Get the v2 toolchain ready while the user is still typing: fetch and
 * compile the seed VM, load the reference checker, and compile one tiny
 * program so the first real Run does not pay for any of it.
 */
export function prewarmV2(): Promise<void> {
  if (!prewarmed) {
    prewarmed = (async () => {
      setSeedLoader(loadSeedBytes);
      await loadSeed();
      if (!cachedOracleCompile) cachedOracleCompile = (await import('./oracle/compile.mjs')).compile;
      await selfCompile('#!sdev v2\nsay "ready"\n', null);
    })().catch(() => {
      prewarmed = null;
    });
  }
  return prewarmed;
}
