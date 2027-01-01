// 64-bit integers agree everywhere v2 runs: the seed VM (IDE, `sdev run`),
// the zero-host C VM (bin/sdev-vm), x86-64 binaries and both bare-metal targets
// wrap the same program at 64 bits and print the same lines, and the reference
// and self-hosted compilers emit the same bytecode for it (PUSH_I64 included).
// Classic and Python runtimes are exact up to 2^53 and are not part of this.
//
//   npm run test:int64
//
// Runtimes whose tools are missing (a C VM binary for this platform, an
// assembler/linker, QEMU) are reported as skipped; the seed VM always runs.
import { writeFileSync, mkdtempSync, rmSync, existsSync, accessSync, constants } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile as refCompile } from '../src/lang-bridge/oracle/compile.mjs';
import { compile as selfCompile } from '../src/lang-bridge/compile-self.mjs';
import { generateAsm } from '../src/lang-bridge/native/codegen-x64.mjs';
import { link } from '../src/lang-bridge/native/link.mjs';
import { generateAsmAarch64 } from '../src/lang-bridge/native/codegen-aarch64.mjs';
import { generateAsmRiscv64 } from '../src/lang-bridge/native/codegen-riscv64.mjs';
import { linkAarch64, linkRiscv64, findToolchain } from '../src/lang-bridge/native/link-aarch64.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Literals past 2^31, 2^53 and 2^64; wraparound of + - * and repeated
// multiplication; signed / and % (truncating); compares; abs/min/max; str();
// f2i/i2f past 32 bits; list cells, sum() and a function's argument and result.
const PROGRAM = `set big to 0x7FFF_FFFF_FFFF_FFFF
say big
say big + 1
say 0 - big - 1
say 4294967296 * 4294967296
say 0xFFFF_FFFF_FFFF_FFFF
say 18446744073709551615
say 9007199254740993
say 3037000499 * 3037000499
say 4294967298 / 2
say 4294967298 % 1000
say (0 - 4294967298) / 3
say (0 - 4294967298) % 1000
say 65536 * 65536 is 4294967296
say 2147483647 + 1 > 0
say abs(0 - 4294967296)
say min(4294967296, 4294967297)
say max(0 - 4294967296, 0 - 4294967297)
say str(0 - big - 1)
say length(str(big))
say f2i(3000000000.0)
say f2i(i2f(4294967296) * 2.0)
set xs to [4294967296, 2, 0 - 1]
say xs[0] + xs[2]
say sum(xs)
to twice with n
  return n * 2
end
say twice(0x4000_0000_0000_0000)
set acc to 1
set i to 0
while i < 70
  set acc to acc * 3
  set i to i + 1
end
say acc
`;

const EXPECTED = [
  '9223372036854775807',
  '-9223372036854775808',
  '-9223372036854775808',
  '0',
  '-1',
  '-1',
  '9007199254740993',
  '9223372030926249001',
  '2147483649',
  '298',
  '-1431655766',
  '-298',
  '1',
  '1',
  '4294967296',
  '4294967296',
  '-4294967296',
  '-9223372036854775808',
  '19',
  '3000000000',
  '8589934592',
  '4294967295',
  '4294967297',
  '-9223372036854775808',
  '2293070008301402073',
].join('\n') + '\n';

let pass = 0;
let fail = 0;
const ok = (name) => { pass++; console.log(`ok   ${name}`); };
const bad = (name, why) => { fail++; console.log(`FAIL ${name}\n${why}`); };
const skip = (name, why) => console.log(`skip ${name} (${why})`);
const same = (name, got) => (got === EXPECTED ? ok(name) : bad(name, firstDiff(got)));
function firstDiff(got) {
  const a = EXPECTED.split('\n');
  const b = (got ?? '').split('\n');
  const i = a.findIndex((l, k) => l !== b[k]);
  return `  line ${i + 1}: expected ${JSON.stringify(a[i])}, got ${JSON.stringify(b[i])}`;
}

const SRC = '#!sdev v2\n' + PROGRAM;
const dir = mkdtempSync(join(tmpdir(), 'sdev-int64-'));
try {
  const file = join(dir, 'int64.sdev');
  writeFileSync(file, SRC);

  // Both compilers, byte for byte.
  const rb = Array.from(refCompile(SRC).bytecode ?? []);
  const sb = Array.from((await selfCompile(SRC)).bytecode ?? []);
  if (rb.length && rb.join() === sb.join()) ok(`reference and self-hosted compilers emit the same ${rb.length} bytes`);
  else bad('reference and self-hosted compilers emit the same bytes', `  reference ${rb.length} bytes, self-hosted ${sb.length}`);
  if (rb.includes(0x06)) ok('the bytecode uses PUSH_I64');
  else bad('the bytecode uses PUSH_I64', '  no 0x06 byte found');

  // Seed VM (WebAssembly).
  const seed = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), file], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  same('seed VM (bin/sdevhost.mjs)', seed.stdout);

  // Zero-host C VM.
  const vm = join(ROOT, 'bin/sdev-vm');
  let vmRuns = process.platform === 'linux' && process.arch === 'x64' && existsSync(vm);
  try { if (vmRuns) accessSync(vm, constants.X_OK); } catch { vmRuns = false; }
  if (vmRuns) same('zero-host C VM (bin/sdev-vm)', spawnSync(vm, [file], { encoding: 'utf8', cwd: ROOT, timeout: 120000 }).stdout);
  else skip('zero-host C VM (bin/sdev-vm)', 'needs Linux x86-64');

  // x86-64 binary.
  if (process.platform === 'linux' && process.arch === 'x64') {
    const exe = join(dir, 'int64-x64');
    try {
      const asm = generateAsm(SRC);
      await link(typeof asm === 'string' ? asm : asm.asm, exe);
      same('x86-64 binary', spawnSync(exe, [], { encoding: 'utf8', timeout: 60000 }).stdout);
    } catch (e) {
      if (/not found|ENOENT/i.test(e.message)) skip('x86-64 binary', e.message.split('\n')[0]);
      else bad('x86-64 binary', `  ${e.message}`);
    }
  } else skip('x86-64 binary', 'needs Linux x86-64');

  // Bare metal on QEMU.
  const BARE = [
    ['aarch64', generateAsmAarch64, linkAarch64, 'qemu-system-aarch64',
      (elf) => ['-M', 'virt', '-cpu', 'cortex-a53', '-nic', 'none', '-nographic', '-semihosting', '-monitor', 'none', '-kernel', elf]],
    ['riscv64', generateAsmRiscv64, linkRiscv64, 'qemu-system-riscv64',
      (elf) => ['-M', 'virt', '-bios', 'none', '-nic', 'none', '-nographic', '-monitor', 'none', '-kernel', elf]],
  ];
  for (const [arch, generate, linkArch, qemu, args] of BARE) {
    const name = `bare metal ${arch} (QEMU)`;
    if (!findToolchain({ arch })) { skip(name, `no ${arch} toolchain`); continue; }
    if (spawnSync(qemu, ['--version'], { stdio: 'ignore' }).status !== 0) { skip(name, `no ${qemu}`); continue; }
    const elf = join(dir, `int64-${arch}.elf`);
    try {
      linkArch(generate(PROGRAM), elf, {});
    } catch (e) {
      bad(name, `  ${e.message}`);
      continue;
    }
    const r = spawnSync(qemu, args(elf), { encoding: 'utf8', timeout: 30000 });
    same(name, (r.stdout ?? '').replace(/\r\n/g, '\n'));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\nint64: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
