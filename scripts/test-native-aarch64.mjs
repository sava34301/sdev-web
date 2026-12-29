#!/usr/bin/env node
// Regression suite for the bare-metal AArch64 backend.
//
//   node scripts/test-native-aarch64.mjs
//
// Every case is compiled to a freestanding ARM64 ELF, booted on QEMU's `virt`
// board (no operating system) and its serial output compared with the
// expected text. Cases marked `hosted` also run on the hosted seed VM
// (bin/sdevhost.mjs), which must print the same thing — the hardware
// intrinsics there act on lang/stdlib/v2/hw.sdev's simulated memory.
//
// Needs an AArch64 toolchain (LLVM llvm-mc + ld.lld, or aarch64 binutils) and
// qemu-system-aarch64. Without them the suite says what is missing and fails,
// unless --allow-skip is given.

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAsmAarch64 } from '../src/lang-bridge/native/codegen-aarch64.mjs';
import { linkAarch64, findToolchain } from '../src/lang-bridge/native/link-aarch64.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HW = 'use "lang/stdlib/v2/hw.sdev"\n';

const CASES = [
  { name: 'say-int', src: 'say 42', out: '42\n', hosted: true },
  { name: 'say-neg', src: 'say 0 - 42', out: '-42\n', hosted: true },
  { name: 'say-str', src: 'say "hello, metal"', out: 'hello, metal\n', hosted: true },
  { name: 'str-var', src: 'set s to "hi"\nsay s', out: 'hi\n', hosted: true },
  { name: 'arith', src: 'say 3 * 4 + 5\nsay 17 / 5\nsay 17 % 5\nsay (0 - 17) / 5', out: '17\n3\n2\n-3\n', hosted: true },
  { name: 'compare', src: 'say 3 < 4\nsay 3 > 4\nsay 4 <= 4\nsay 5 >= 6\nsay 2 is 2\nsay 2 is not 2', out: '1\n0\n1\n0\n1\n0\n', hosted: true },
  { name: 'logic', src: 'say 2 and 3\nsay 0 or 0\nsay not 0\nsay not 5', out: '1\n0\n1\n0\n', hosted: true },
  { name: 'hex-literals', src: 'say 0xff\nsay 0b1010\nsay 0o17\nsay 0x0900_0000', out: '255\n10\n15\n150994944\n', hosted: true },
  { name: 'if-else', src: 'set x to 10\nif x > 5\n  say 1\nelse\n  say 0\nend', out: '1\n', hosted: true },
  { name: 'while', src: 'set i to 0\nwhile i < 3\n  say i\n  set i to i + 1\nend', out: '0\n1\n2\n', hosted: true },
  {
    name: 'break-continue',
    src: 'set i to 0\nwhile i < 10\n  set i to i + 1\n  if i % 2 is 0\n    continue\n  end\n  if i > 7\n    break\n  end\n  say i\nend',
    out: '1\n3\n5\n7\n',
    hosted: true,
  },
  { name: 'fib', src: 'to fib with n\n  if n < 2\n    return n\n  end\n  return fib(n - 1) + fib(n - 2)\nend\nsay fib(20)', out: '6765\n', hosted: true },
  {
    name: 'locals-globals',
    src: 'set total to 100\nto add3 with a b c\n  set s to a + b + c\n  return s + total\nend\nsay add3(1, 2, 3)\nsay total',
    out: '106\n100\n',
    hosted: true,
  },
  {
    name: 'left-to-right',
    src: HW + 'set p to 0x4100_0000\nset _ to poke32(p, 0)\nto next with d\n  set _ to poke32(p, peek32(p) + d)\n  return peek32(p)\nend\n' +
      'to three with a b c\n  return a * 100 + b * 10 + c\nend\nsay three(next(1), next(1), next(1))\nsay three(peek32(p), next(1), 5)\nsay next(1) - next(1)',
    out: '123\n345\n-1\n',
    hosted: true,
  },
  { name: 'big-ints', src: 'say 0x7fffffff * 4\nsay 0 - 0x1_0000_0000', out: '8589934588\n-4294967296\n' },
  {
    name: 'mmio-ram',
    src: HW + 'set p to 0x4100_0000\nset _ to poke32(p, 0x12345678)\nsay peek8(p)\nsay peek16(p + 2)\nsay peek32(p)\n' +
      'set _ to poke8(p + 1, 0)\nsay peek32(p)\nset _ to poke16(p, 0xbeef)\nsay peek16(p)\nset _ to barrier()\nsay peek8(p + 64)',
    out: '120\n4660\n305419896\n305397880\n48879\n0\n',
    hosted: true,
  },
  {
    name: 'mmio-64',
    src: HW + 'set p to 0x4100_0000\nset _ to poke64(p, 0x1_2345_6789)\nsay peek64(p)\nsay peek32(p + 4)',
    out: '4886718345\n1\n',
  },
  {
    name: 'uart-driver',
    src: HW + 'set uart to 0x0900_0000\nto send with c\n  while peek32(uart + 0x18) % 64 >= 32\n    set _ to 0\n  end\n' +
      '  set _ to poke8(uart, c)\n  return 0\nend\nset _ to send(79)\nset _ to send(75)\nset _ to send(10)',
    out: 'OK\n',
  },
  { name: 'inline-asm', src: HW + 'set _ to asm("nop; nop")\nset _ to asm("isb")\nsay 1', out: '1\n', hosted: true },
  {
    name: 'cpu-exception',
    // An undefined instruction lands in the runtime's exception vectors.
    src: HW + 'say 1\nset _ to asm("udf #0")\nsay 2',
    out: '1\nsdev: cpu exception\n',
    exit: 70,
  },
];

const ERRORS = [
  { name: 'no-floats', src: 'say 1.5', match: /floating point is not supported/ },
  { name: 'no-lists', src: 'set xs to [1, 2]', match: /lists is not supported/ },
  { name: 'asm-literal', src: 'set c to "nop"\nset _ to asm(c)', match: /asm\(\) needs a text literal/ },
  { name: 'unknown-fn', src: 'say mystery(1)', match: /calling mystery\(\)/ },
];

const allowSkip = process.argv.includes('--allow-skip');
const qemuOk = spawnSync('qemu-system-aarch64', ['--version'], { stdio: 'ignore' }).status === 0;
const tc = findToolchain();
const missing = [!tc && 'an AArch64 toolchain (llvm-mc + ld.lld, or aarch64 binutils)', !qemuOk && 'qemu-system-aarch64'].filter(Boolean);

let pass = 0;
let fail = 0;
const ok = (name) => { pass++; console.log(`ok   ${name}`); };
const bad = (name, why) => { fail++; console.log(`FAIL ${name}\n${why}`); };

for (const c of ERRORS) {
  try {
    generateAsmAarch64(c.src);
    bad(`error:${c.name}`, '  compiled, but should have been rejected');
  } catch (e) {
    if (c.match.test(e.message)) ok(`error:${c.name}`);
    else bad(`error:${c.name}`, `  wrong message: ${e.message}`);
  }
}

if (missing.length) {
  console.log(`\nnative aarch64: cannot boot programs — missing ${missing.join(' and ')}.`);
  console.log(`aarch64: ${pass} passed, ${fail} failed, ${CASES.length} not run`);
  process.exit(fail || !allowSkip ? 1 : 0);
}

const dir = mkdtempSync(join(tmpdir(), 'sdev-a64-test-'));
try {
  for (const c of CASES) {
    let asm;
    try {
      asm = generateAsmAarch64(c.src, { readModule: (p) => readFileSync(resolve(ROOT, p), 'utf8') });
    } catch (e) {
      bad(c.name, `  codegen: ${e.message}`);
      continue;
    }
    const elf = join(dir, `${c.name}.elf`);
    try {
      linkAarch64(asm, elf);
    } catch (e) {
      bad(c.name, `  link: ${e.message}`);
      continue;
    }
    const r = spawnSync('qemu-system-aarch64',
      // no network card: QEMU would want a ROM file for it that not every install has
      ['-M', 'virt', '-cpu', 'cortex-a53', '-nic', 'none', '-nographic', '-semihosting', '-monitor', 'none', '-kernel', elf],
      { encoding: 'utf8', timeout: 20000 });
    const out = (r.stdout || '').replace(/\r\n/g, '\n');
    const wantExit = c.exit ?? 0;
    if (r.error) bad(c.name, `  qemu: ${r.error.message}`);
    else if (out !== c.out || r.status !== wantExit) {
      bad(c.name, `  expected ${JSON.stringify(c.out)} (exit ${wantExit})\n  got      ${JSON.stringify(out)} (exit ${r.status})`);
    } else ok(c.name);

    if (c.hosted) {
      const file = join(dir, `${c.name}.sdev`);
      writeFileSync(file, '#!sdev v2\n' + c.src + '\n');
      const h = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), file], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      if (h.stdout !== c.out) bad(`${c.name} (hosted parity)`, `  seed VM printed ${JSON.stringify(h.stdout)}${h.stderr ? `\n  ${h.stderr.trim()}` : ''}`);
      else ok(`${c.name} (hosted parity)`);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\naarch64: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
