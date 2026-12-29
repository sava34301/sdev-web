// The self-hosted Cortex compiler gate (cortex-spec.md §16, Phase 5).
//
//   npm run test:cortex-self               # everything below except the native VM
//   npm run test:cortex-self -- --native   # also run it on bin/sdev-vm (Linux, or WSL on Windows)
//
// lang/cortex/compiler/ is the Cortex compiler written in Cortex, and
// lang/cortex/compiler/cortexc.v2.sdev is its checked-in seed: the compiler
// lowered to sdev v2, which runs wherever sdev v2 runs. This gate proves:
//
//   1. the generated tables (prelude.sdev, gbnf.sdev) match the reference;
//   2. the seed is what the reference compiler makes of cortexc.sdev;
//   3. the seed compiles to the same bytecode with the reference and the
//      self-hosted v2 compilers;
//   4. fixed point: the seed, compiling its own source, reproduces itself;
//   5. on every example, bad file and compiler source, every command gives
//      byte-identical stdout, stderr and exit code to the TypeScript CLI;
//   6. `run` works through the real hosts;
//   7. (--native) zero-hosted: on the native VM, with no JavaScript at all,
//      the seed reproduces itself.

import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { compile as refCompile } from '../src/lang-bridge/oracle/compile.mjs';
import { compile as selfCompile, setSeedLoader } from '../src/lang-bridge/compile-self.mjs';
import { applyFmath, readSliceFromMemory, writeBlobToMemory } from '../src/lang-bridge/seed-vm.mjs';
import { run as cliRun } from '../src/lang/cortex/cli-main';

const SEED = 'lang/cortex/compiler/cortexc.v2.sdev';
const SOURCE = 'lang/cortex/compiler/cortexc.sdev';
const native = process.argv.includes('--native');

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    passed++;
  } else {
    failed++;
    console.log(`FAIL ${name}${detail ? `\n${detail}` : ''}`);
  }
}

interface Outcome {
  out: string;
  err: string;
  code: number;
}

function reference(argv: string[]): Outcome {
  let out = '';
  let err = '';
  const code = cliRun(argv, { out: (s) => { out += s; }, err: (s) => { err += s; } });
  return { out, err, code };
}

/** First differing line of two texts, for failure messages. */
function firstDiff(a: string, b: string): string {
  const x = a.split('\n');
  const y = b.split('\n');
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] !== y[i]) return `  line ${i + 1}:\n    ref:  ${JSON.stringify(x[i])}\n    self: ${JSON.stringify(y[i])}`;
  }
  return '';
}

// ── the seed VM, in process ──────────────────────────────────────────────
//
// The same host protocol as bin/sdevhost.mjs for what cortexc uses (args,
// cwd, files, stderr, exit code), with stdout and stderr captured.

const seedBytes = fs.readFileSync('public/wasm/sdev-seed.wasm');
// The bundled test cannot find the seed by module URL; hand it over directly.
setSeedLoader(async () => seedBytes);
const wasm = await WebAssembly.compile(seedBytes);
const decoder = new TextDecoder();
const encoder = new TextEncoder();

async function runSeed(program: { bytecode: Uint8Array; stringPool: Uint8Array }, args: string[]): Promise<Outcome> {
  let out = '';
  let err = '';
  let code = 0;
  let mem!: WebAssembly.Memory;
  let allocStr!: (n: number) => number;
  const text = (ptr: number, len: number) => decoder.decode(readSliceFromMemory(mem, ptr, len));
  const read = (p: string): string => {
    if (p === 'sdev:args') return args.join('\n');
    if (p === 'sdev:cwd') return process.cwd().replace(/\\/g, '/');
    if (p.startsWith('sdev:')) return '';
    try {
      return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    } catch {
      return '';
    }
  };
  const inst = await WebAssembly.instantiate(wasm, {
    env: {
      host_say_i64: (n: bigint) => { out += `${n}\n`; },
      host_say_str: (ptr: number, len: number) => { out += text(ptr, len) + '\n'; },
      host_say_f64: (x: number) => { out += `${x}\n`; },
      host_fmath: (op: number, a: number, b: number) => applyFmath(op, a, b),
      host_read_file: (ptr: number, len: number) => writeBlobToMemory(mem, allocStr, encoder.encode(read(text(ptr, len)))),
      host_write_file: (pPtr: number, pLen: number, dPtr: number, dLen: number) => {
        const p = text(pPtr, pLen);
        if (p.startsWith('sdev:exit:')) code = Number(p.slice(10)) | 0;
        else if (p === 'sdev:err') err += text(dPtr, dLen);
        else return -1;
        return 0;
      },
      host_http_get: () => 0,
    },
  });
  const ex = inst.exports as Record<string, unknown>;
  mem = ex.memory as WebAssembly.Memory;
  allocStr = ex.alloc_str as (n: number) => number;
  const bytes = new Uint8Array(mem.buffer);
  bytes.set(program.stringPool, 0);
  bytes.set(program.bytecode, (ex.code_base as () => number)());
  (ex.set_prog_len as (n: number) => void)(program.bytecode.length);
  (ex.run as () => void)();
  return { out, err, code };
}

// ── 1. tables ────────────────────────────────────────────────────────────

const tables = spawnSync(process.execPath, ['scripts/run-ts.mjs', 'scripts/cortex/gen-tables.ts', '--check'], { encoding: 'utf8' });
check('prelude.sdev and gbnf.sdev match the reference tables', tables.status === 0, tables.stderr);

// ── 2. the seed is current ───────────────────────────────────────────────

const seedText = fs.readFileSync(SEED, 'utf8').replace(/\r\n/g, '\n');
const lowered = reference(['lower', SOURCE]);
check('the reference compiler lowers cortexc.sdev without diagnostics', lowered.code === 0 && lowered.err === '', lowered.err);
check(`${SEED} is current (run: npm run cortex:seed)`, lowered.out === seedText, firstDiff(lowered.out, seedText));

// ── 3. both v2 compilers agree on the seed ───────────────────────────────

const byRef = refCompile(seedText);
const program = await selfCompile(seedText);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
check('the self-hosted v2 compiler and the reference give the seed the same bytecode',
  same(byRef.bytecode, program.bytecode) && same(byRef.stringPool, program.stringPool));
console.log(`seed: ${seedText.length} bytes of v2, ${program.bytecode.length} bytes of bytecode, ${program.stringPool.length} bytes of strings`);

// ── 4. fixed point ───────────────────────────────────────────────────────

const self = await runSeed(program, ['lower', SOURCE]);
check('fixed point: the seed lowers its own source to itself', self.out === seedText && self.code === 0,
  self.err || firstDiff(seedText, self.out));

// ── 5. every command on every file ───────────────────────────────────────

const dirs = ['lang/cortex/examples', 'lang/cortex/examples/util', 'lang/cortex/bad', 'lang/cortex/bad/util', 'lang/cortex/compiler'];
const files = dirs.flatMap((d) => fs.readdirSync(d)
  .filter((f) => f.endsWith('.sdev') && !f.endsWith('.v2.sdev'))
  .sort()
  .map((f) => `${d}/${f}`));
const commands = [['check', '--json'], ['check'], ['holes', '--json'], ['lower'], ['fmt'], ['fmt', '--check'], ['sig']];
const runs: string[][] = [
  ['grammar'], ['grammar', '--json'], [], ['check'], ['frob', 'lang/cortex/examples/hello.sdev'],
  ...files.flatMap((f) => commands.map((c) => [...c, f])),
];
let same5 = 0;
for (const argv of runs) {
  const want = reference(argv);
  const got = await runSeed(program, argv);
  const ok = got.out === want.out && got.err === want.err && got.code === want.code;
  if (ok) same5++;
  check(`cortex ${argv.join(' ')}`, ok,
    `  exit ${want.code} vs ${got.code}\n${firstDiff(want.out, got.out)}${firstDiff(want.err, got.err)}`);
}
console.log(`commands: ${same5}/${runs.length} identical to the reference over ${files.length} files`);

// ── 6. run, through the real hosts ───────────────────────────────────────

// Every example with a .out file: the seed compiles it and runs it on the
// same host, and it prints exactly the expected output.
const examples = fs.readdirSync('lang/cortex/examples')
  .filter((f) => f.endsWith('.sdev') && !f.endsWith('.v2.sdev') && fs.existsSync(`lang/cortex/examples/${f.replace(/\.sdev$/, '.out')}`))
  .sort();
const expected = (f: string) => fs.readFileSync(`lang/cortex/examples/${f.replace(/\.sdev$/, '.out')}`, 'utf8').replace(/\r\n/g, '\n');
// A program whose main returns Err ends with `error <code>: …` and exit status 1.
const expectedExit = (out: string) => (/(^|\n)error [A-Z_]+: [^\n]*\n$/.test(out) ? 1 : 0);
// files.sdev writes into the examples' scratch folder, which no file in the
// repository provides: make it for the run and take it away at the end.
const SCRATCH = 'lang/cortex/examples/scratch';
const scratchExisted = fs.existsSync(SCRATCH);
fs.mkdirSync(SCRATCH, { recursive: true });
for (const f of examples) {
  const want = expected(f);
  const got = spawnSync(process.execPath, ['bin/sdevhost.mjs', SEED, 'run', `lang/cortex/examples/${f}`], { encoding: 'utf8' });
  check(`cortexc run ${f} on sdevhost prints ${f.replace(/\.sdev$/, '.out')}`, got.status === expectedExit(want) && got.stdout + got.stderr === want,
    `exit ${got.status}\n${firstDiff(want, got.stdout)}\n${got.stderr}`);
}

// ── 7. zero-hosted, on the native VM ─────────────────────────────────────

if (native) {
  const vm = process.platform === 'win32' ? ['wsl', 'bin/sdev-vm'] : ['bin/sdev-vm'];
  const nat = spawnSync(vm[0], [...vm.slice(1), SEED, 'lower', SOURCE], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  check('zero-hosted fixed point: bin/sdev-vm runs the seed and it reproduces itself',
    nat.status === 0 && (nat.stdout ?? '').replace(/\r\n/g, '\n') === seedText, (nat.stderr ?? '') + firstDiff(seedText, (nat.stdout ?? '').replace(/\r\n/g, '\n')));
  for (const f of examples) {
    const want = expected(f);
    const got = spawnSync(vm[0], [...vm.slice(1), SEED, 'run', `lang/cortex/examples/${f}`], { encoding: 'utf8' });
    check(`zero-hosted: bin/sdev-vm runs the seed, which compiles and runs ${f}`, got.status === expectedExit(want) && got.stdout + got.stderr === want,
      `exit ${got.status}\n${firstDiff(want, got.stdout ?? '')}\n${got.stderr}`);
  }
}

if (!scratchExisted) fs.rmSync(SCRATCH, { recursive: true, force: true });

console.log(`\ncortex self-hosting: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
