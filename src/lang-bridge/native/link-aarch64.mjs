// Assemble + link a generated AArch64 .s into a bare-metal ELF (and,
// optionally, a flat binary) using whichever cross toolchain is installed:
// LLVM (llvm-mc + ld.lld, both target every architecture) or GNU binutils
// (aarch64-none-elf-* / aarch64-linux-gnu-*, riscv64-unknown-elf-* / riscv64-linux-gnu-*).
// Also links RISC-V (linkRiscv64).

import { writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const RUNTIME_AARCH64 = join(HERE, 'runtime-aarch64.s');
export const DEFAULT_LINKER_SCRIPT = join(HERE, 'aarch64-virt.ld');
export const RUNTIME_RISCV64 = join(HERE, 'runtime-riscv64.s');
export const RISCV64_LINKER_SCRIPT = join(HERE, 'riscv64-virt.ld');
/** The C header for code linked with --link: sdev_putc, sdev_alloc, … */
export const SDEV_C_HEADER_DIR = HERE;

// Per-architecture toolchain details.
const ARCH = {
  aarch64: {
    triple: ['-triple=aarch64-none-elf'], gnu: ['aarch64-none-elf-', 'aarch64-elf-', 'aarch64-linux-gnu-'],
    gnuAs: [], runtime: RUNTIME_AARCH64, script: DEFAULT_LINKER_SCRIPT, tmp: 'sdev-a64-',
    clang: ['--target=aarch64-none-elf'], gcc: [],
    install: 'binutils-aarch64-linux-gnu',
  },
  riscv64: {
    triple: ['-triple=riscv64-none-elf', '-mattr=+m,+a,+f,+d,-c,-relax', '-target-abi=lp64'], gnu: ['riscv64-unknown-elf-', 'riscv64-elf-', 'riscv64-linux-gnu-'],
    gnuAs: ['-march=rv64imafd_zicsr_zifencei', '-mabi=lp64', '-mno-relax'], runtime: RUNTIME_RISCV64, script: RISCV64_LINKER_SCRIPT,
    tmp: 'sdev-rv64-', install: 'binutils-riscv64-linux-gnu',
    // medany: RAM sits at 0x8000_0000, out of reach of absolute addressing.
    clang: ['--target=riscv64-none-elf', '-march=rv64imafd_zicsr_zifencei', '-mabi=lp64', '-mcmodel=medany', '-mno-relax'],
    gcc: ['-march=rv64imafd_zicsr_zifencei', '-mabi=lp64', '-mcmodel=medany', '-mno-relax'],
  },
};

const has = (cmd) => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0;

/** The first installed toolchain for `opts.arch` (default aarch64), or null. Explicit paths win. */
export function findToolchain(opts = {}) {
  const arch = ARCH[opts.arch || 'aarch64'];
  if (opts.as && opts.ld) return { kind: opts.as.includes('llvm-mc') ? 'llvm' : 'gnu', as: opts.as, ld: opts.ld, objcopy: opts.objcopy };
  if (has('llvm-mc') && has('ld.lld')) {
    return { kind: 'llvm', as: 'llvm-mc', ld: 'ld.lld', objcopy: has('llvm-objcopy') ? 'llvm-objcopy' : null };
  }
  for (const p of arch.gnu) {
    if (has(`${p}as`) && has(`${p}ld`)) return { kind: 'gnu', as: `${p}as`, ld: `${p}ld`, objcopy: has(`${p}objcopy`) ? `${p}objcopy` : null };
  }
  return null;
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${r.stderr || r.stdout}`);
}

// The C compiler for linked .c/.S files: clang (any target) or the GNU
// cross gcc that matches the binutils.
function findCompiler(name, opts) {
  if (opts.cc) return { kind: opts.cc.includes('clang') ? 'clang' : 'gcc', cc: opts.cc };
  if (has('clang')) return { kind: 'clang', cc: 'clang' };
  for (const p of ARCH[name].gnu) if (has(`${p}gcc`)) return { kind: 'gcc', cc: `${p}gcc` };
  return null;
}

// Turn each --link file into an object: .c / .S / .s are compiled, .o / .a
// are used as they are.
function linkInputs(name, files, dir, opts) {
  const arch = ARCH[name];
  return files.map((f, i) => {
    if (!existsSync(f)) throw new Error(`native ${name}: --link file not found: ${f}`);
    if (/\.(o|a)$/i.test(f)) return f;
    if (!/\.(c|s|S)$/.test(f)) throw new Error(`native ${name}: --link takes .c, .S, .s, .o or .a files, not ${f}`);
    const cc = findCompiler(name, opts);
    if (!cc) throw new Error(`native ${name}: compiling ${f} needs clang or a ${name} gcc`);
    const obj = join(dir, `link${i}.o`);
    run(cc.cc, [...(cc.kind === 'clang' ? arch.clang : arch.gcc), '-ffreestanding', '-fno-stack-protector',
      '-fno-pic', '-O2', '-I', SDEV_C_HEADER_DIR, ...(opts.cflags || []), '-c', f, '-o', obj]);
    return obj;
  });
}

function assemble(tc, arch, src, obj) {
  if (tc.kind === 'llvm') run(tc.as, [...arch.triple, '-filetype=obj', src, '-o', obj]);
  else run(tc.as, [...arch.gnuAs, src, '-o', obj]);
}

/**
 * Link `asm` into `outPath` (an ELF). Options:
 *   linkerScript  path to a linker script (default: QEMU virt)
 *   semihost      false → sdev_halt sleeps instead of asking the host to exit
 *   bin           also write a flat binary to this path (needs objcopy)
 *   as, ld, objcopy  explicit tool paths
 *   link          C sources (.c/.S/.s, compiled with clang or gcc) and objects
 *                 (.o/.a) to link in: the functions c_fn("name") calls
 *   cc, cflags    explicit C compiler, extra flags for it
 */
export function linkAarch64(asm, outPath, opts = {}) {
  return linkBaremetal('aarch64', asm, outPath, opts);
}

/** linkAarch64 for RISC-V (RV64IMAFD): runtime-riscv64.s, default script riscv64-virt.ld. */
export function linkRiscv64(asm, outPath, opts = {}) {
  return linkBaremetal('riscv64', asm, outPath, opts);
}

function linkBaremetal(name, asm, outPath, opts) {
  const arch = ARCH[name];
  const tc = findToolchain({ ...opts, arch: name });
  if (!tc) {
    throw new Error(`native ${name}: no ${name} toolchain found. Install LLVM (llvm-mc and ld.lld) ` +
      `or GNU binutils for ${name} (e.g. apt install ${arch.install}).`);
  }
  const script = opts.linkerScript || arch.script;
  if (!existsSync(script)) throw new Error(`native ${name}: linker script not found: ${script}`);
  const dir = mkdtempSync(join(opts.tmpDir || tmpdir(), arch.tmp));
  try {
    const progS = join(dir, 'prog.s');
    writeFileSync(progS, asm);
    assemble(tc, arch, progS, join(dir, 'prog.o'));
    assemble(tc, arch, arch.runtime, join(dir, 'rt.o'));
    const extra = linkInputs(name, opts.link || [], dir, opts);
    const ldArgs = ['-T', script, '-o', outPath, join(dir, 'rt.o'), join(dir, 'prog.o'), ...extra];
    if (opts.semihost === false) ldArgs.unshift('--defsym=__semihost=0');
    try {
      run(tc.ld, ldArgs);
    } catch (e) {
      const missing = [...e.message.matchAll(/undefined (?:symbol|reference to)[: `']*([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]);
      const names = [...new Set(missing)];
      const helpers = names.filter((m) => m.startsWith('__'));
      const own = names.filter((m) => !m.startsWith('__'));
      if (own.length) {
        throw new Error(`native ${name}: no C function ${own.join(', ')} — ` +
          'pass the C file or object that defines it with --link\n' + e.message);
      }
      if (helpers.length) {
        throw new Error(`native ${name}: the linked C code needs the compiler's runtime helpers ${helpers.join(', ')}` +
          `${name === 'riscv64' ? ' (riscv64 C uses the lp64 ABI: doubles travel in integer registers)' : ''} — ` +
          'link libgcc or compiler-rt for this target with --link, or avoid what needs them\n' + e.message);
      }
      throw e;
    }
    if (opts.bin) {
      if (!tc.objcopy) throw new Error(`native ${name}: a flat binary needs llvm-objcopy or ${name} objcopy`);
      run(tc.objcopy, ['-O', 'binary', outPath, opts.bin]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return outPath;
}
