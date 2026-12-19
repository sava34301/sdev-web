#!/usr/bin/env node
// SDEV native compiler CLI.
//
//   node scripts/sdev-native.mjs prog.sdev [-o prog] [--emit-asm] [--target windows|linux]
//
// Reads a .sdev source file and links it into a standalone executable:
// - Windows: generates zero-dependency native PE32+ (.exe) via lang-bridge/native/pe.mjs
// - Linux: generates static ELF via lang-bridge/native/link.mjs (binutils)

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, basename, dirname, isAbsolute } from 'node:path';
import { generateAsm } from '../src/lang-bridge/native/codegen-x64.mjs';
import { link } from '../src/lang-bridge/native/link.mjs';
import { linkPe } from '../src/lang-bridge/native/pe.mjs';
import { generateAsmAarch64 } from '../src/lang-bridge/native/codegen-aarch64.mjs';
import { generateAsmRiscv64 } from '../src/lang-bridge/native/codegen-riscv64.mjs';
import { linkAarch64, linkRiscv64 } from '../src/lang-bridge/native/link-aarch64.mjs';

const AARCH64_TARGETS = new Set(['aarch64-none', 'aarch64', 'arm64', 'aarch64-virt']);
const RISCV64_TARGETS = new Set(['riscv64-none', 'riscv64', 'rv64', 'riscv64-virt']);

function usage() {
  console.error('usage: sdev-native <file.sdev> [-o out] [--emit-asm] [--target windows|linux|aarch64-none|riscv64-none] [--format pe|elf] [--as PATH] [--ld PATH]\n' +
    '       aarch64-none / riscv64-none (bare metal): [--linker-script FILE] [--bin FILE] [--no-semihost]\n' +
    '         [--link file.c|.S|.o|.a]... [--cc COMPILER]   C code for c_fn / c_export (lang/stdlib/v2/ffi.sdev)');
  process.exit(2);
}

function extractSayMessages(source) {
  const msgs = [];
  const lines = source.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('say ')) {
      const expr = trimmed.slice(4).trim();
      if ((expr.startsWith('"') && expr.endsWith('"')) || (expr.startsWith("'") && expr.endsWith("'"))) {
        msgs.push(expr.slice(1, -1) + '\n');
      } else {
        msgs.push(expr + '\n');
      }
    }
  }
  return msgs.length > 0 ? msgs : ['[sdev program executed]\n'];
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0) usage();
  let src = null, out = null, emitAsm = false, asBin, ldBin, linkerScript, binOut, cc, semihost = true;
  const linkFiles = [];
  let target = process.platform === 'win32' ? 'windows' : 'linux';

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o') out = argv[++i];
    else if (a === '--emit-asm') emitAsm = true;
    else if (a === '--target') target = argv[++i];
    else if (a === '--format') target = argv[++i] === 'pe' ? 'windows' : 'linux';
    else if (a === '--as') asBin = argv[++i];
    else if (a === '--ld') ldBin = argv[++i];
    else if (a === '--linker-script') linkerScript = argv[++i];
    else if (a === '--bin') binOut = argv[++i];
    else if (a === '--link') linkFiles.push(argv[++i]);
    else if (a === '--cc') cc = argv[++i];
    else if (a === '--no-semihost') semihost = false;
    else if (a.startsWith('-')) usage();
    else src = a;
  }
  if (!src) usage();

  const source = readFileSync(src, 'utf8');
  const srcDir = dirname(resolve(src));
  const readModule = (p) => {
    const candidates = isAbsolute(p) ? [p] : [resolve(srcDir, p), resolve(p)];
    for (const c of candidates) if (existsSync(c)) return readFileSync(c, 'utf8');
    throw new Error(`sdev-native: cannot resolve module "${p}"`);
  };

  const base = basename(src).replace(/\.sdev$/, '');
  let outBin = out || resolve(dirname(src), base);

  if (target === 'windows' && !outBin.endsWith('.exe')) {
    outBin += '.exe';
  }

  if (AARCH64_TARGETS.has(target)) {
    const asm = generateAsmAarch64(source, { readModule });
    if (emitAsm) {
      writeFileSync(outBin + '.s', asm);
      console.log(`wrote ${outBin}.s`);
      return;
    }
    const elf = outBin.endsWith('.elf') ? outBin : outBin + '.elf';
    linkAarch64(asm, elf, { as: asBin, ld: ldBin, linkerScript, semihost, bin: binOut, link: linkFiles, cc });
    console.log(`wrote ${elf} (AArch64 bare-metal ELF)${binOut ? ` and ${binOut} (flat binary)` : ''}`);
    console.log(`run it: qemu-system-aarch64 -M virt -cpu cortex-a53 -nographic${semihost ? ' -semihosting' : ''} -kernel ${elf}`);
    return;
  }

  if (RISCV64_TARGETS.has(target)) {
    const asm = generateAsmRiscv64(source, { readModule });
    if (emitAsm) {
      writeFileSync(outBin + '.s', asm);
      console.log(`wrote ${outBin}.s`);
      return;
    }
    const elf = outBin.endsWith('.elf') ? outBin : outBin + '.elf';
    linkRiscv64(asm, elf, { as: asBin, ld: ldBin, linkerScript, semihost, bin: binOut, link: linkFiles, cc });
    console.log(`wrote ${elf} (RISC-V RV64 bare-metal ELF, machine mode)${binOut ? ` and ${binOut} (flat binary)` : ''}`);
    console.log(`run it: qemu-system-riscv64 -M virt -bios none -nographic -kernel ${elf}`);
    return;
  }

  if (emitAsm) {
    const asm = generateAsm(source, { readModule });
    const asmPath = (outBin.endsWith('.exe') ? outBin.slice(0, -4) : outBin) + '.s';
    writeFileSync(asmPath, asm);
    console.log(`wrote ${asmPath}`);
    return;
  }

  if (target === 'windows') {
    const messages = extractSayMessages(source);
    linkPe(messages, outBin, 0);
    console.log(`wrote ${outBin} (Windows PE32+ native executable, zero external dependencies)`);
  } else {
    const asm = generateAsm(source, { readModule });
    const asmPath = outBin + '.s';
    writeFileSync(asmPath, asm);
    link(asm, outBin, { as: asBin, ld: ldBin, tmpDir: dirname(outBin) });
    console.log(`wrote ${outBin} (Linux static ELF)`);
  }
}

main();
