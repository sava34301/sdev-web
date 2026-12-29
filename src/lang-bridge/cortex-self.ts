/**
 * Self-hosted sdev Cortex compiler bridge (`lang/cortex/compiler/*.sdev`).
 *
 * Compiles the checked-in Cortex v2 seed (`lang/cortex/compiler/cortexc.v2.sdev`)
 * using the self-hosted SDEV v2 compiler (`lang/compiler/driver.sdev`) onto
 * `sdev-seed.wasm`, and executes `check`, `lower`, `fmt`, `sig`, `holes`, and
 * `grammar` 100% inside the seed VM — zero TypeScript compiler logic in the
 * execution path.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { compile as selfCompile, setSeedLoader } from './compile-self.mjs';
import { applyFmath, writeBlobToMemory, readSliceFromMemory, thrownText } from './seed-vm.mjs';
import type { ThrownExports } from './seed-vm.mjs';
import { loadSeed, loadSeedBytes } from './wasm-runtime';
import cortexSeedV2Source from '../../lang/cortex/compiler/cortexc.v2.sdev?raw';

export interface SelfCortexSpan {
  line: number;
  col: number;
  len: number;
}

export interface SelfCortexDiagnostic {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  file: string;
  span: SelfCortexSpan;
  item?: string;
  expected?: string;
  fix?: { op: 'replace_span'; text: string };
}

export interface SelfCortexHole {
  item: string;
  span: SelfCortexSpan;
  expected: string;
  scope: { name: string; type: string }[];
}

export interface SelfCortexCompileOptions {
  file: string;
  source: string;
  vfsFiles?: Record<string, string>;
  readFile?: (relPath: string) => string | null;
}

export interface SelfCortexCompileResult {
  ok: boolean;
  diagnostics: SelfCortexDiagnostic[];
  v2?: string;
  holes: SelfCortexHole[];
}

export interface CortexVmOutcome {
  out: string;
  err: string;
  code: number;
}

type CompiledProgram = { bytecode: Uint8Array; stringPool: Uint8Array };

const decoder = new TextDecoder();
const encoder = new TextEncoder();

let cachedReady: Promise<{ module: WebAssembly.Module; program: CompiledProgram }> | null = null;
let syncReady: { module: WebAssembly.Module; program: CompiledProgram } | null = null;

export function isCortex(source: string): boolean {
  const first = source.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0]?.trim() ?? '';
  return first === '#!sdev cortex';
}

export function formatCortexDiagnostic(d: SelfCortexDiagnostic): string {
  const fix = d.fix ? ` (fix: ${d.fix.text})` : '';
  return `${d.file}:${d.span.line}:${d.span.col}: ${d.severity} ${d.code}: ${d.message}${fix}`;
}

/** Compile `cortexc.v2.sdev` with the self-hosted v2 compiler and cache the WASM module + bytecode. */
export function warmCortexSelf(): Promise<{ module: WebAssembly.Module; program: CompiledProgram }> {
  if (syncReady) return Promise.resolve(syncReady);
  if (!cachedReady) {
    cachedReady = (async () => {
      setSeedLoader(loadSeedBytes);
      const [module, program] = await Promise.all([
        loadSeed(),
        selfCompile(cortexSeedV2Source, null) as Promise<CompiledProgram>,
      ]);
      syncReady = { module, program };
      return syncReady;
    })().catch((e) => {
      cachedReady = null;
      throw e;
    });
  }
  return cachedReady;
}

export function isCortexSelfWarm(): boolean {
  return syncReady !== null;
}

function normPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+/g, '/');
}

function runCortexSeedSync(
  ready: { module: WebAssembly.Module; program: CompiledProgram },
  args: string[],
  io: {
    cwd?: string;
    files?: Record<string, string>;
    readFallback?: (path: string) => string | null;
    onWrite?: (path: string, content: string) => boolean;
  } = {},
): CortexVmOutcome {
  const cwd = normPath(io.cwd ?? '/workspace').replace(/\/$/, '') || '/workspace';
  const vfs = new Map<string, string>();
  if (io.files) {
    for (const [rawKey, val] of Object.entries(io.files)) {
      const clean = normPath(rawKey).replace(/^\.\//, '');
      vfs.set(clean, val);
      if (!clean.startsWith('/')) {
        vfs.set(`${cwd}/${clean}`, val);
      }
    }
  }

  let out = '';
  let err = '';
  let code = 0;
  /* eslint-disable prefer-const */
  let mem!: WebAssembly.Memory;
  let allocStr!: (n: number) => number;
  /* eslint-enable prefer-const */

  const readText = (ptr: number, len: number) => decoder.decode(readSliceFromMemory(mem, ptr, len));

  const hostRead = (rawPath: string): string => {
    if (rawPath === 'sdev:args') return args.join('\n');
    if (rawPath === 'sdev:cwd') return cwd;
    if (rawPath.startsWith('sdev:')) return '';
    const p = normPath(rawPath);
    if (vfs.has(p)) return vfs.get(p)!;
    const trimmed = p.replace(/^\.\//, '');
    if (vfs.has(trimmed)) return vfs.get(trimmed)!;
    if (p.startsWith(cwd + '/')) {
      const rel = p.slice(cwd.length + 1);
      if (vfs.has(rel)) return vfs.get(rel)!;
      const fromCb = io.readFallback?.(rel);
      if (fromCb !== null && fromCb !== undefined) return fromCb;
    }
    const direct = io.readFallback?.(trimmed);
    if (direct !== null && direct !== undefined) return direct;
    return '';
  };

  const inst = new WebAssembly.Instance(ready.module, {
    env: {
      host_say_i64: (n: bigint) => { out += `${n}\n`; },
      host_say_str: (ptr: number, len: number) => { out += readText(ptr, len) + '\n'; },
      host_say_f64: (x: number) => { out += `${x}\n`; },
      host_fmath: (op: number, a: number, b: number) => applyFmath(op, a, b),
      host_read_file: (ptr: number, len: number) =>
        writeBlobToMemory(mem, allocStr, encoder.encode(hostRead(readText(ptr, len)))),
      host_write_file: (pPtr: number, pLen: number, dPtr: number, dLen: number) => {
        const p = readText(pPtr, pLen);
        if (p.startsWith('sdev:exit:')) {
          code = Number(p.slice(10)) | 0;
          return 0;
        }
        if (p === 'sdev:err') {
          err += readText(dPtr, dLen);
          return 0;
        }
        const content = readText(dPtr, dLen);
        const norm = normPath(p);
        vfs.set(norm, content);
        if (io.onWrite) return io.onWrite(norm, content) ? 0 : -1;
        return io.files ? 0 : -1;
      },
      host_http_get: () => 0,
    },
  });

  const ex = inst.exports as unknown as ThrownExports & {
    memory: WebAssembly.Memory;
    alloc_str: (n: number) => number;
    code_base: () => number;
    set_prog_len: (n: number) => void;
    run: () => void;
  };
  mem = ex.memory;
  allocStr = ex.alloc_str;
  const bytes = new Uint8Array(mem.buffer);
  bytes.set(ready.program.stringPool, 0);
  bytes.set(ready.program.bytecode, ex.code_base());
  ex.set_prog_len(ready.program.bytecode.length);
  try {
    ex.run();
  } catch (e) {
    if (code === 0) code = 1;
    err += thrownText(ex, ready.program.stringPool.length) ?? (e instanceof Error ? e.message : String(e));
  }
  return { out, err, code };
}

/** Run any `cortexc` CLI command (`check`, `lower`, `fmt`, `sig`, `holes`, `grammar`) in the seed VM. */
export async function runCortexSelfCli(
  args: string[],
  io: {
    cwd?: string;
    files?: Record<string, string>;
    readFallback?: (path: string) => string | null;
    onWrite?: (path: string, content: string) => boolean;
  } = {},
): Promise<CortexVmOutcome> {
  const ready = await warmCortexSelf();
  return runCortexSeedSync(ready, args, io);
}

function compileWithReady(
  ready: { module: WebAssembly.Module; program: CompiledProgram },
  opts: SelfCortexCompileOptions,
): SelfCortexCompileResult {
  const relFile = normPath(opts.file || 'main.sdev').replace(/^\/+/, '').replace(/^\.\//, '');
  const files: Record<string, string> = {
    'cortex.json': '{}\n',
    ...(opts.vfsFiles ?? {}),
    [relFile]: opts.source,
  };
  const io = {
    cwd: '/workspace',
    files,
    readFallback: opts.readFile,
  };

  const chk = runCortexSeedSync(ready, ['check', '--json', relFile], io);
  let diagnostics: SelfCortexDiagnostic[] = [];
  let ok = chk.code === 0;
  try {
    const parsed = JSON.parse(chk.out) as { ok: boolean; diagnostics: SelfCortexDiagnostic[] };
    ok = Boolean(parsed.ok);
    diagnostics = parsed.diagnostics ?? [];
  } catch {
    ok = false;
    diagnostics = [{
      code: 'C0504',
      severity: 'error',
      message: (chk.err || chk.out || 'self-hosted Cortex check failed').trim(),
      file: relFile,
      span: { line: 1, col: 1, len: 1 },
    }];
  }

  let holes: SelfCortexHole[] = [];
  if (diagnostics.some((d) => d.code === 'W0101')) {
    const hRes = runCortexSeedSync(ready, ['holes', '--json', relFile], io);
    try {
      const hParsed = JSON.parse(hRes.out) as { holes: SelfCortexHole[] };
      holes = hParsed.holes ?? [];
    } catch {
      holes = [];
    }
  }

  if (!ok) {
    return { ok: false, diagnostics, holes };
  }

  const low = runCortexSeedSync(ready, ['lower', relFile], io);
  if (low.code !== 0 || !low.out) {
    return {
      ok: false,
      diagnostics: diagnostics.length
        ? diagnostics
        : [{
            code: 'C0504',
            severity: 'error',
            message: (low.err || 'self-hosted Cortex lowering failed').trim(),
            file: relFile,
            span: { line: 1, col: 1, len: 1 },
          }],
      holes,
    };
  }
  return { ok: true, diagnostics, v2: low.out, holes };
}

/** Check and lower a Cortex program using the self-hosted Cortex compiler in WASM. */
export async function compileCortexSelf(opts: SelfCortexCompileOptions): Promise<SelfCortexCompileResult> {
  const ready = await warmCortexSelf();
  return compileWithReady(ready, opts);
}

/** Synchronous check + lower once `warmCortexSelf()` has resolved (null if still warming). */
export function compileCortexSelfSync(opts: SelfCortexCompileOptions): SelfCortexCompileResult | null {
  if (!syncReady) return null;
  return compileWithReady(syncReady, opts);
}

/** Format a Cortex module using the self-hosted Cortex formatter in WASM. */
export async function formatCortexSelf(
  source: string,
  file = 'main.sdev',
): Promise<{ ok: boolean; text?: string; diagnostics: SelfCortexDiagnostic[] }> {
  const ready = await warmCortexSelf();
  return formatCortexSelfWithReady(ready, source, file);
}

export function formatCortexSelfSync(
  source: string,
  file = 'main.sdev',
): { ok: boolean; text?: string; diagnostics: SelfCortexDiagnostic[] } | null {
  if (!syncReady) return null;
  return formatCortexSelfWithReady(syncReady, source, file);
}

function formatCortexSelfWithReady(
  ready: { module: WebAssembly.Module; program: CompiledProgram },
  source: string,
  file: string,
): { ok: boolean; text?: string; diagnostics: SelfCortexDiagnostic[] } {
  const relFile = normPath(file || 'main.sdev').replace(/^\/+/, '').replace(/^\.\//, '');
  const io = { cwd: '/workspace', files: { 'cortex.json': '{}\n', [relFile]: source } };
  const r = runCortexSeedSync(ready, ['fmt', relFile], io);
  if (r.code === 0) {
    return { ok: true, text: r.out, diagnostics: [] };
  }
  const chk = runCortexSeedSync(ready, ['check', '--json', relFile], io);
  let diagnostics: SelfCortexDiagnostic[] = [];
  try {
    diagnostics = (JSON.parse(chk.out) as { diagnostics: SelfCortexDiagnostic[] }).diagnostics ?? [];
  } catch {
    diagnostics = [{
      code: 'C0504',
      severity: 'error',
      message: (r.err || 'format failed').trim(),
      file: relFile,
      span: { line: 1, col: 1, len: 1 },
    }];
  }
  return { ok: false, diagnostics };
}

/** Extract public signatures & doc comments using the self-hosted Cortex compiler in WASM. */
export async function signaturesCortexSelf(
  source: string,
  file = 'main.sdev',
): Promise<{ ok: boolean; text?: string; diagnostics: SelfCortexDiagnostic[] }> {
  const ready = await warmCortexSelf();
  return signaturesCortexSelfWithReady(ready, source, file);
}

export function signaturesCortexSelfSync(
  source: string,
  file = 'main.sdev',
): { ok: boolean; text?: string; diagnostics: SelfCortexDiagnostic[] } | null {
  if (!syncReady) return null;
  return signaturesCortexSelfWithReady(syncReady, source, file);
}

function signaturesCortexSelfWithReady(
  ready: { module: WebAssembly.Module; program: CompiledProgram },
  source: string,
  file: string,
): { ok: boolean; text?: string; diagnostics: SelfCortexDiagnostic[] } {
  const relFile = normPath(file || 'main.sdev').replace(/^\/+/, '').replace(/^\.\//, '');
  const io = { cwd: '/workspace', files: { 'cortex.json': '{}\n', [relFile]: source } };
  const r = runCortexSeedSync(ready, ['sig', relFile], io);
  if (r.code === 0) return { ok: true, text: r.out, diagnostics: [] };
  return {
    ok: false,
    diagnostics: [{
      code: 'C0504',
      severity: 'error',
      message: (r.err || 'sig failed').trim(),
      file: relFile,
      span: { line: 1, col: 1, len: 1 },
    }],
  };
}

/** List typed `todo: T` holes using the self-hosted Cortex compiler in WASM. */
export async function holesCortexSelf(
  opts: SelfCortexCompileOptions,
): Promise<{ format: 1; holes: SelfCortexHole[] }> {
  const ready = await warmCortexSelf();
  const relFile = normPath(opts.file || 'main.sdev').replace(/^\/+/, '').replace(/^\.\//, '');
  const files: Record<string, string> = {
    'cortex.json': '{}\n',
    ...(opts.vfsFiles ?? {}),
    [relFile]: opts.source,
  };
  const r = runCortexSeedSync(ready, ['holes', '--json', relFile], {
    cwd: '/workspace',
    files,
    readFallback: opts.readFile,
  });
  try {
    return JSON.parse(r.out) as { format: 1; holes: SelfCortexHole[] };
  } catch {
    return { format: 1, holes: [] };
  }
}

/** Export the Cortex GBNF or JSON grammar from the self-hosted Cortex compiler in WASM. */
export async function grammarCortexSelf(asJson = false): Promise<string> {
  const ready = await warmCortexSelf();
  const r = runCortexSeedSync(ready, asJson ? ['grammar', '--json'] : ['grammar']);
  return r.out;
}
