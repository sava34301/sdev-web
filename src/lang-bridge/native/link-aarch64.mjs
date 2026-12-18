// Assemble + link a generated AArch64 .s into a bare-metal ELF (and,
// optionally, a flat binary) using whichever cross toolchain is installed:
// LLVM (llvm-mc + ld.lld, both target every architecture) or GNU binutils
// (aarch64-none-elf-* / aarch64-linux-gnu-*).

import { writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const RUNTIME_AARCH64 = join(HERE, 'runtime-aarch64.s');
export const DEFAULT_LINKER_SCRIPT = join(HERE, 'aarch64-virt.ld');

const has = (cmd) => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0;

/** The first installed AArch64 toolchain, or null. Explicit paths win. */
export function findToolchain(opts = {}) {
  if (opts.as && opts.ld) return { kind: opts.as.includes('llvm-mc') ? 'llvm' : 'gnu', as: opts.as, ld: opts.ld, objcopy: opts.objcopy };
  if (has('llvm-mc') && has('ld.lld')) {
    return { kind: 'llvm', as: 'llvm-mc', ld: 'ld.lld', objcopy: has('llvm-objcopy') ? 'llvm-objcopy' : null };
  }
  for (const p of ['aarch64-none-elf-', 'aarch64-elf-', 'aarch64-linux-gnu-']) {
    if (has(`${p}as`) && has(`${p}ld`)) return { kind: 'gnu', as: `${p}as`, ld: `${p}ld`, objcopy: has(`${p}objcopy`) ? `${p}objcopy` : null };
  }
  return null;
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${r.stderr || r.stdout}`);
}

function assemble(tc, src, obj) {
  if (tc.kind === 'llvm') run(tc.as, ['-triple=aarch64-none-elf', '-filetype=obj', src, '-o', obj]);
  else run(tc.as, [src, '-o', obj]);
}

/**
 * Link `asm` into `outPath` (an ELF). Options:
 *   linkerScript  path to a linker script (default: QEMU virt)
 *   semihost      false → sdev_halt sleeps instead of asking the host to exit
 *   bin           also write a flat binary to this path (needs objcopy)
 *   as, ld, objcopy  explicit tool paths
 */
export function linkAarch64(asm, outPath, opts = {}) {
  const tc = findToolchain(opts);
  if (!tc) {
    throw new Error('native aarch64: no AArch64 toolchain found. Install LLVM (llvm-mc and ld.lld) ' +
      'or GNU binutils for aarch64 (e.g. apt install binutils-aarch64-linux-gnu).');
  }
  const script = opts.linkerScript || DEFAULT_LINKER_SCRIPT;
  if (!existsSync(script)) throw new Error(`native aarch64: linker script not found: ${script}`);
  const dir = mkdtempSync(join(opts.tmpDir || tmpdir(), 'sdev-a64-'));
  try {
    const progS = join(dir, 'prog.s');
    writeFileSync(progS, asm);
    assemble(tc, progS, join(dir, 'prog.o'));
    assemble(tc, RUNTIME_AARCH64, join(dir, 'rt.o'));
    const ldArgs = ['-T', script, '-o', outPath, join(dir, 'rt.o'), join(dir, 'prog.o')];
    if (opts.semihost === false) ldArgs.unshift('--defsym=__semihost=0');
    run(tc.ld, ldArgs);
    if (opts.bin) {
      if (!tc.objcopy) throw new Error('native aarch64: a flat binary needs llvm-objcopy or aarch64 objcopy');
      run(tc.objcopy, ['-O', 'binary', outPath, opts.bin]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return outPath;
}
