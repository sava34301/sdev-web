#!/usr/bin/env node
// Speed of the bare-metal backends, measured deterministically.
//
//   node scripts/bench-native-baremetal.mjs                 # both targets: table vs baseline
//   node scripts/bench-native-baremetal.mjs --arch riscv64  # one target
//   node scripts/bench-native-baremetal.mjs --check         # fail if any program prints
//                                                           # something else or got slower
//   node scripts/bench-native-baremetal.mjs --update        # record the current numbers
//
// Each program in scripts/bench-native/ is compiled to a freestanding ELF and
// booted on QEMU `virt` with `-icount shift=0`: the virtual clock then advances
// one nanosecond per executed instruction, so `timer_now()` read before and
// after the program gives its instruction count — the same on every run and
// every host. (The counter ticks every 16 instructions on ARM64 at 62.5 MHz
// and every 100 on RISC-V at 10 MHz; the programs run long enough for that
// not to matter.) The program's own output must match the baseline too, so
// every optimisation is also checked for correctness here.
//
// Baseline: scripts/bench-native/baseline.json (instructions and output per
// program and target).

import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAsmAarch64 } from '../src/lang-bridge/native/codegen-aarch64.mjs';
import { generateAsmRiscv64 } from '../src/lang-bridge/native/codegen-riscv64.mjs';
import { linkAarch64, linkRiscv64, findToolchain } from '../src/lang-bridge/native/link-aarch64.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'scripts/bench-native');
const BASELINE = join(DIR, 'baseline.json');
const SLOWER_OK = 1.02;                // --check allows 2% before calling it slower

const ARCHES = {
  aarch64: {
    generate: generateAsmAarch64,
    link: linkAarch64,
    qemu: 'qemu-system-aarch64',
    args: (elf) => ['-M', 'virt', '-cpu', 'cortex-a53', '-nic', 'none', '-nographic', '-semihosting', '-monitor', 'none', '-icount', 'shift=0,sleep=off', '-kernel', elf],
  },
  riscv64: {
    generate: generateAsmRiscv64,
    link: linkRiscv64,
    qemu: 'qemu-system-riscv64',
    args: (elf) => ['-M', 'virt', '-bios', 'none', '-nic', 'none', '-nographic', '-monitor', 'none', '-icount', 'shift=0,sleep=off', '-kernel', elf],
    // RAM starts at 0x8000_0000 instead of 0x4000_0000.
    fix: (src) => src.replace(/0x4([14])([0-9a-f]{2})_/g, '0x8$1$2_'),
  },
};

const argv = process.argv.slice(2);
const archArg = argv.indexOf('--arch');
const arches = archArg >= 0 ? [argv[archArg + 1]] : Object.keys(ARCHES);
const check = argv.includes('--check');
const update = argv.includes('--update');
for (const a of arches) {
  if (!ARCHES[a]) {
    console.error(`unknown --arch ${a} (aarch64 or riscv64)`);
    process.exit(2);
  }
}

const programs = readdirSync(DIR).filter((f) => f.endsWith('.sdev')).sort();
let baseline = {};
try { baseline = JSON.parse(readFileSync(BASELINE, 'utf8')); } catch { /* first run */ }

// The program runs between two readings of the counter.
const wrap = (src) => 'use "lang/stdlib/v2/irq.sdev"\nset __bench_t0 to timer_now()\n' + src +
  '\nsay "@insns " + str((timer_now() - __bench_t0) * (1000000000 / timer_freq()))\n';

const readModule = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'sdev-bench-'));
let failed = 0;
const results = {};
try {
  for (const arch of arches) {
    const T = ARCHES[arch];
    if (!findToolchain({ arch }) || spawnSync(T.qemu, ['--version'], { stdio: 'ignore' }).status !== 0) {
      console.log(`${arch}: no toolchain or ${T.qemu}; skipped`);
      if (check) failed++;
      continue;
    }
    results[arch] = {};
    console.log(`\n${arch}${' '.repeat(12 - arch.length)}${'instructions'.padStart(14)}${'baseline'.padStart(14)}   change`);
    let sumNow = 0;
    let sumBase = 0;
    for (const file of programs) {
      const name = basename(file, '.sdev');
      let src = readFileSync(join(DIR, file), 'utf8');
      if (T.fix) src = T.fix(src);
      const elf = join(dir, `${arch}-${name}.elf`);
      let out;
      try {
        T.link(T.generate(wrap(src), { readModule }), elf, {});
        const r = spawnSync(T.qemu, T.args(elf), { encoding: 'utf8', timeout: 120000 });
        if (r.error) throw r.error;
        out = (r.stdout || '').replace(/\r\n/g, '\n');
      } catch (e) {
        console.log(`  ${name}: FAILED ${e.message}`);
        failed++;
        continue;
      }
      const m = out.match(/^@insns (\d+)\n$/m);
      if (!m) {
        console.log(`  ${name}: FAILED no measurement; printed ${JSON.stringify(out)}`);
        failed++;
        continue;
      }
      const insns = Number(m[1]);
      const printed = out.slice(0, m.index);
      results[arch][name] = { insns, out: printed };
      const base = baseline[arch]?.[name];
      let note = '';
      if (base) {
        const pct = ((insns / base.insns - 1) * 100).toFixed(1);
        note = `${pct > 0 ? '+' : ''}${pct}%  (${(base.insns / insns).toFixed(2)}x)`;
        sumNow += insns;
        sumBase += base.insns;
        if (base.out !== printed) {
          note += `  WRONG OUTPUT: expected ${JSON.stringify(base.out)}, got ${JSON.stringify(printed)}`;
          failed++;
        } else if (check && insns > base.insns * SLOWER_OK) {
          note += '  SLOWER';
          failed++;
        }
      }
      console.log(`  ${name.padEnd(12)}${String(insns).padStart(12)}${String(base?.insns ?? '-').padStart(14)}   ${note}`);
    }
    if (sumBase) console.log(`  ${'all'.padEnd(12)}${String(sumNow).padStart(12)}${String(sumBase).padStart(14)}   ${(sumBase / sumNow).toFixed(2)}x faster`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (update && !failed) {
  writeFileSync(BASELINE, JSON.stringify({ ...baseline, ...results }, null, 2) + '\n');
  console.log(`\nwrote ${BASELINE}`);
}
if (failed) console.log(`\n${failed} problem(s)`);
process.exit(failed ? 1 : 0);
