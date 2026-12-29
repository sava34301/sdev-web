/**
 * The other self-hosted SDEV engines, runnable from the IDE:
 *
 *  - self-interp: `lang/runtime/interpreter.sdev` — the meta-circular AST
 *    interpreter written in pure SDEV v2. It reads v1 and v2 source and is
 *    itself compiled by the self-hosted v2 compiler onto the seed VM.
 *  - v1-self: `lang/compiler/v1_self.sdev` — the v1 compiler written in pure
 *    SDEV v1. It is built by `lang/compiler/v1_driver.sdev` (the v1 compiler
 *    written in v2), then compiles the user's v1 program to seed VM bytecode.
 *
 * Every step runs SDEV on the seed VM; this file only loads sources, caches
 * the built engines, and wires host I/O. No language logic lives here.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { compile as selfCompile, compileWith, setSeedLoader } from './compile-self.mjs';
import { applyFmath, writeBlobToMemory, readSliceFromMemory, thrownText } from './seed-vm.mjs';
import type { ThrownExports } from './seed-vm.mjs';
import { withStdlib, loadSeed, loadSeedBytes } from './wasm-runtime';

export type SelfEngine = 'self-interp' | 'v1-self';

export interface SelfEngineResult {
  success: boolean;
  output: string[];
  error: string | null;
  /** which engine build ran, for the status bar */
  engine: string;
}

type Program = { bytecode: Uint8Array; stringPool: Uint8Array };

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** Run a compiled program on the seed VM. `files` answers read_file; write_file("sdev:error", …) reports a failure. */
async function runOnSeed(program: Program, files: Record<string, string> = {}): Promise<{ output: string[]; error: string | null }> {
  const module = await loadSeed();
  const output: string[] = [];
  let error: string | null = null;
  /* eslint-disable prefer-const */
  let mem!: WebAssembly.Memory;
  let allocStr!: (n: number) => number;
  /* eslint-enable prefer-const */
  const instance = await WebAssembly.instantiate(module, {
    env: {
      host_say_i64: (n: bigint) => output.push(String(n)),
      host_say_str: (ptr: number, len: number) => output.push(decoder.decode(readSliceFromMemory(mem, ptr, len))),
      host_say_f64: (x: number) => output.push(String(x)),
      host_fmath: (op: number, a: number, b: number): number => applyFmath(op, a, b),
      host_read_file: (ptr: number, len: number): number => {
        const path = decoder.decode(readSliceFromMemory(mem, ptr, len));
        return writeBlobToMemory(mem, allocStr, encoder.encode(files[path] ?? ''));
      },
      host_write_file: (pPtr: number, pLen: number, dPtr: number, dLen: number): number => {
        const path = decoder.decode(readSliceFromMemory(mem, pPtr, pLen));
        if (path === 'sdev:error') {
          error = decoder.decode(readSliceFromMemory(mem, dPtr, dLen).slice());
          return 0;
        }
        return -1;
      },
      host_http_get: (): number => writeBlobToMemory(mem, allocStr, new Uint8Array(0)),
    },
  });
  const exports = instance.exports as unknown as ThrownExports & {
    memory: WebAssembly.Memory;
    alloc_str: (n: number) => number;
    code_base: () => number;
    set_prog_len: (n: number) => void;
    run: () => number;
  };
  mem = exports.memory;
  allocStr = exports.alloc_str;
  const memU8 = new Uint8Array(mem.buffer);
  memU8.set(program.stringPool, 0);
  const codeBase = exports.code_base();
  if (codeBase + program.bytecode.length > memU8.length) throw new Error('program too large for the seed VM');
  memU8.set(program.bytecode, codeBase);
  exports.set_prog_len(program.bytecode.length);
  try {
    exports.run();
  } catch (e) {
    error = error ?? thrownText(exports, program.stringPool.length) ?? (e instanceof Error ? e.message : String(e));
  }
  return { output, error };
}

/** Compile a v2 program (and the shipped modules it uses) with the self-hosted v2 compiler. */
async function compileV2(source: string): Promise<Program> {
  setSeedLoader(loadSeedBytes);
  const modules = await withStdlib(source, null);
  return selfCompile(source, modules);
}

// ── self-hosted interpreter ────────────────────────────────────────────────

const INTERP_HOST = `#!sdev v2
use "lang/runtime/interpreter.sdev"
set sdev_guest_r to interp_run(read_file("sdev:guest"))
set sdev_guest_out to concat(sdev_guest_r[1], "")
if length(sdev_guest_out) > 0
  say sdev_guest_out
end
if sdev_guest_r[0] is 0
  write_file("sdev:error", concat(sdev_guest_r[2], ""))
end
`;

let interpHost: Promise<Program> | null = null;
function interpreterProgram(): Promise<Program> {
  if (!interpHost) {
    interpHost = compileV2(INTERP_HOST).catch((e) => {
      interpHost = null;
      throw e;
    });
  }
  return interpHost;
}

/** Run v1 or v2 source on the self-hosted interpreter (interpreter.sdev on the seed VM). */
export async function runSelfInterpreter(source: string): Promise<SelfEngineResult> {
  const program = await interpreterProgram();
  const r = await runOnSeed(program, { 'sdev:guest': source });
  // the interpreter returns its output as one text block
  const output = r.output.flatMap((chunk) => chunk.split('\n'));
  return { success: r.error === null, output, error: r.error, engine: 'interpreter.sdev' };
}

// ── self-hosted v1 compiler ────────────────────────────────────────────────

async function readSdev(path: string): Promise<string> {
  const mods = await withStdlib(`use "${path}"`, null);
  const text = mods?.[path];
  if (!text) throw new Error(`${path} is not shipped with this build`);
  return text;
}

let v1Compiler: Promise<Program> | null = null;
/** v1_self.sdev (v1 compiler written in v1), built by v1_driver.sdev (v1 compiler written in v2). */
function v1SelfCompiler(): Promise<Program> {
  if (!v1Compiler) {
    v1Compiler = (async () => {
      const driverSrc = await readSdev('lang/compiler/v1_driver.sdev');
      const v1Driver = await compileV2(driverSrc);
      setSeedLoader(loadSeedBytes);
      const selfSrc = await readSdev('lang/compiler/v1_self.sdev');
      return compileWith(v1Driver, selfSrc, null);
    })().catch((e) => {
      v1Compiler = null;
      throw e;
    });
  }
  return v1Compiler;
}

/** Compile v1 source with the self-hosted v1 compiler and run it on the seed VM. */
export async function runV1SelfHosted(source: string): Promise<SelfEngineResult> {
  const compiler = await v1SelfCompiler();
  let program: Program;
  try {
    program = await compileWith(compiler, source, null);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, output: [], error: `v1 self-hosted compiler: ${msg}`, engine: 'v1_self.sdev' };
  }
  const r = await runOnSeed(program);
  return { success: r.error === null, output: r.output, error: r.error, engine: 'v1_self.sdev' };
}

export function runSelfEngine(engine: SelfEngine, source: string): Promise<SelfEngineResult> {
  return engine === 'self-interp' ? runSelfInterpreter(source) : runV1SelfHosted(source);
}

/** Build an engine ahead of its first run (the first build takes about a second). */
export function prepareSelfEngine(engine: SelfEngine): Promise<unknown> {
  return (engine === 'self-interp' ? interpreterProgram() : v1SelfCompiler()).catch(() => undefined);
}
