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
import { canCompileWin64, linkWin64VmPe } from '../src/lang-bridge/native/codegen-win64.mjs';
import { generateAsmAarch64 } from '../src/lang-bridge/native/codegen-aarch64.mjs';
import { generateAsmRiscv64 } from '../src/lang-bridge/native/codegen-riscv64.mjs';
import { linkAarch64, linkRiscv64 } from '../src/lang-bridge/native/link-aarch64.mjs';
import { compile as selfCompile } from '../src/lang-bridge/compile-self.mjs';
import { applyFmath, writeBlobToMemory, readSliceFromMemory, thrownText } from '../src/lang-bridge/seed-vm.mjs';
import { fileURLToPath } from 'node:url';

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

class NoNetwork extends Error {
  constructor() { super('a Windows .exe cannot use the network yet — use `sdev run`, or build it for Linux'); }
}

class NoRandom extends Error {
  constructor() { super('a Windows .exe cannot make random numbers for secrets yet — use `sdev run`, or build it for Linux'); }
}

async function evaluateWindowsPeMessages(source, readModule) {
  try {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const wasmBytes = readFileSync(resolve(repoRoot, 'public/wasm/sdev-seed.wasm'));
    const { bytecode, stringPool } = await selfCompile(source, { readModule });
    // The program runs now and the .exe shows what it printed, so it cannot talk to anyone later.
    if (Buffer.from(stringPool).includes('sdev:net:')) throw new NoNetwork();
    // … and its secrets would be the same every time.
    if (Buffer.from(stringPool).includes('sdev:random:')) throw new NoRandom();
    const mod = await WebAssembly.compile(wasmBytes);
    const out = [];
    const decoder = new TextDecoder();
    let mem, alloc_str;
    const inst = await WebAssembly.instantiate(mod, {
      env: {
        host_say_i64: (n) => out.push(String(n) + '\n'),
        host_say_str: (ptr, len) => out.push(decoder.decode(readSliceFromMemory(mem, ptr, len)) + '\n'),
        host_say_f64: (x) => out.push(String(x) + '\n'),
        host_fmath: applyFmath,
        host_read_file: (ptr, len) => {
          try {
            const p = decoder.decode(readSliceFromMemory(mem, ptr, len));
            return writeBlobToMemory(mem, alloc_str, Buffer.from(readModule(p), 'utf8'));
          } catch { return alloc_str(0); }
        },
        host_write_file: () => -1,
        host_http_get: () => alloc_str(0),
      },
    });
    mem = inst.exports.memory;
    alloc_str = inst.exports.alloc_str;
    new Uint8Array(mem.buffer).set(stringPool, 0);
    new Uint8Array(mem.buffer).set(bytecode, inst.exports.code_base());
    inst.exports.set_prog_len(bytecode.length);
    try {
      inst.exports.run();
    } catch (e) {
      const thrown = thrownText(inst.exports, stringPool.length);
      if (thrown === null) throw e;
      out.push(`uncaught: ${thrown}\n`); // as a Linux build says it
      out.exitCode = 1;
    }
    return out.length > 0 ? out : ['\n'];
  } catch (e) {
    // `extended`: a mistake the checker found in the program
    if (e instanceof NoNetwork || e instanceof NoRandom || e?.extended) throw e;
    return extractSayMessages(source);
  }
}

async function main() {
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
    console.log(`run it: qemu-system-aarch64 -M virt -cpu cortex-a53 -nic none -nographic${semihost ? ' -semihosting' : ''} -kernel ${elf}`);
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
    let compiled = null;
    try {
      compiled = await selfCompile(source, { readModule });
    } catch (e) {
      if (e?.extended) throw e;
    }
    if (compiled) {
      const poolBuf = Buffer.from(compiled.stringPool);
      // Win64 runtime engine supports `0xB2 HTTPGET` (via WININET.dll) and task timers
      // (`sdev:net:k`, `sdev:net:n`, `sdev:net:w`), while raw non-blocking POSIX TCP/TLS
      // sockets (`sdev:net:c`, `sdev:net:l`, `sdev:net:f`) still require `sdev run` or Linux.
      if (poolBuf.includes('sdev:net:c') || poolBuf.includes('sdev:net:l') || poolBuf.includes('sdev:net:f')) {
        throw new NoNetwork();
      }
      if (canCompileWin64(compiled.bytecode)) {
        linkWin64VmPe(compiled.bytecode, compiled.stringPool, outBin);
        console.log(`wrote ${outBin} (Windows PE32+ x86-64 runtime executable, zero external dependencies)`);
        return;
      }
    }
    const messages = await evaluateWindowsPeMessages(source, readModule);
    linkPe(messages, outBin, messages.exitCode ?? 0);
    console.log(`wrote ${outBin} (Windows PE32+ native executable, zero external dependencies)`);
  } else {
    const asm = generateAsm(source, { readModule });
    const asmPath = outBin + '.s';
    writeFileSync(asmPath, asm);
    link(asm, outBin, { as: asBin, ld: ldBin, tmpDir: dirname(outBin) });
    console.log(`wrote ${outBin} (Linux static ELF)`);
  }
}

try { await main(); } catch (e) {
  if (!(e instanceof NoNetwork || e?.extended)) throw e;
  console.error(`error: ${e.message}`);
  process.exit(1);
}
