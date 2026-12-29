// =========================================================================
// SDEV Native Windows PE/COFF (.exe) Generator
//
// Generates standalone 64-bit Windows console executables (PE32+) directly
// from machine code and data without requiring GCC, Clang, MSVC, or external
// linkers. Supports both static console binaries and multi-DLL Win64 native
// runtime executables (`KERNEL32.dll` + `bcrypt.dll`).
// =========================================================================

import { writeFileSync, chmodSync } from 'node:fs';

/**
 * Builds a valid PE32+ (AMD64) Windows Console Executable Buffer.
 *
 * @param {object} opts
 * @param {Uint8Array} [opts.textBytes] - prebuilt x86-64 machine code for .text
 * @param {(ctx: { RVA_TEXT: number, RVA_RDATA: number, iatRvaOf: (fn: string) => number, payloadRva: number, payloadLen: number }) => Buffer | Uint8Array} [opts.buildMachineCode]
 * @param {{ dll: string, funcs: string[] }[]} [opts.dllImports] - multi-DLL import specification
 * @param {Buffer | Uint8Array} [opts.rdataPayload] - extra read/write initialized payload in .rdata
 * @param {string[]} [opts.messages] - string messages to print (default static mode)
 * @param {number} [opts.exitCode=0] - exit code (default static mode)
 * @param {bigint} [opts.stackReserve=0x400000n] - stack reserve bytes
 * @returns {Buffer} PE executable file buffer
 */
export function buildPeExecutable(opts = {}) {
  const align = (n, to) => Math.ceil(n / to) * to;
  const FILE_ALIGN = 0x200;
  const SECT_ALIGN = 0x1000;
  const HEADER_RAW = 0x200;
  const RVA_TEXT = 0x1000;

  // ── Mode A: Multi-DLL Runtime Machine-Code Executable ──────────────────
  if (opts.dllImports && opts.buildMachineCode) {
    const dllImports = opts.dllImports;
    const payload = opts.rdataPayload ? Buffer.from(opts.rdataPayload) : Buffer.alloc(0);

    // Compute exact .rdata layout offsets independent of RVA_RDATA:
    // 1. Import Directory Table: (D + 1) * 20 bytes
    const offImportDir = 0;
    const importDirSize = (dllImports.length + 1) * 20;

    // 2. ILT arrays (8-byte aligned): per DLL (funcs.length + 1) * 8 bytes
    let cursor = align(importDirSize, 8);
    const offILTStart = cursor;
    const dllIltOffsets = [];
    let totalThunks = 0;
    for (const d of dllImports) {
      dllIltOffsets.push(cursor);
      cursor += (d.funcs.length + 1) * 8;
      totalThunks += d.funcs.length + 1;
    }

    // 3. IAT arrays (contiguous, 8-byte aligned)
    const offIATStart = cursor;
    const iatSize = totalThunks * 8;
    const dllIatOffsets = [];
    const funcIatOffsets = new Map();
    for (const d of dllImports) {
      dllIatOffsets.push(cursor);
      for (const fn of d.funcs) {
        funcIatOffsets.set(fn, cursor);
        cursor += 8;
      }
      cursor += 8; // NULL terminator
    }

    // 4. Hint/Name entries & DLL name strings
    const funcHintOffsets = new Map();
    for (const d of dllImports) {
      for (const fn of d.funcs) {
        cursor = align(cursor, 2);
        funcHintOffsets.set(fn, cursor);
        cursor += 2 + Buffer.byteLength(fn, 'ascii') + 1;
      }
    }
    const dllNameOffsets = [];
    for (const d of dllImports) {
      dllNameOffsets.push(cursor);
      cursor += Buffer.byteLength(d.dll, 'ascii') + 1;
    }

    // 5. Payload block (16-byte aligned)
    const offPayload = align(cursor, 16);
    const rdataContentLen = offPayload + payload.length;
    const rdataRawSize = Math.max(0x400, align(rdataContentLen, FILE_ALIGN));
    const rdataVirtSize = align(rdataRawSize, SECT_ALIGN);

    // Two-pass code build so RVA_RDATA accounts for exact .text virtual size
    const dummyCode = Buffer.from(
      opts.buildMachineCode({
        RVA_TEXT,
        RVA_RDATA: RVA_TEXT + 0x10000,
        iatRvaOf: (fn) => RVA_TEXT + 0x10000 + (funcIatOffsets.get(fn) ?? 0),
        payloadRva: RVA_TEXT + 0x10000 + offPayload,
        payloadLen: payload.length,
      })
    );
    const textRawSize = Math.max(0x200, align(dummyCode.length, FILE_ALIGN));
    const textVirtSize = align(textRawSize, SECT_ALIGN);
    const RVA_RDATA = RVA_TEXT + textVirtSize;

    const finalCode = Buffer.from(
      opts.buildMachineCode({
        RVA_TEXT,
        RVA_RDATA,
        iatRvaOf: (fn) => {
          const off = funcIatOffsets.get(fn);
          if (off === undefined) throw new Error(`pe.mjs: unknown imported symbol "${fn}"`);
          return RVA_RDATA + off;
        },
        payloadRva: RVA_RDATA + offPayload,
        payloadLen: payload.length,
      })
    );
    if (finalCode.length > textRawSize) {
      throw new Error(`pe.mjs: second-pass code grew past allocated .text (${finalCode.length} > ${textRawSize})`);
    }

    const text = Buffer.alloc(textRawSize);
    finalCode.copy(text, 0);

    const rdata = Buffer.alloc(rdataRawSize);
    for (let di = 0; di < dllImports.length; di++) {
      const d = dllImports[di];
      const dirOff = offImportDir + di * 20;
      rdata.writeUInt32LE(RVA_RDATA + dllIltOffsets[di], dirOff + 0);
      rdata.writeUInt32LE(0, dirOff + 4);
      rdata.writeUInt32LE(0, dirOff + 8);
      rdata.writeUInt32LE(RVA_RDATA + dllNameOffsets[di], dirOff + 12);
      rdata.writeUInt32LE(RVA_RDATA + dllIatOffsets[di], dirOff + 16);
      rdata.write(d.dll + '\0', dllNameOffsets[di], 'ascii');

      for (let fi = 0; fi < d.funcs.length; fi++) {
        const fn = d.funcs[fi];
        const hintOff = funcHintOffsets.get(fn);
        rdata.writeUInt16LE(0, hintOff);
        rdata.write(fn + '\0', hintOff + 2, 'ascii');
        const hintRva = BigInt(RVA_RDATA + hintOff);
        rdata.writeBigUInt64LE(hintRva, dllIltOffsets[di] + fi * 8);
        rdata.writeBigUInt64LE(hintRva, dllIatOffsets[di] + fi * 8);
      }
    }
    if (payload.length > 0) {
      payload.copy(rdata, offPayload);
    }

    const ptrRawText = HEADER_RAW;
    const ptrRawRdata = HEADER_RAW + textRawSize;
    const sizeOfImage = RVA_RDATA + rdataVirtSize;
    const headers = assemblePeHeaders({
      textVirtSize,
      textRawSize,
      ptrRawText,
      rdataVirtSize,
      rdataRawSize,
      ptrRawRdata,
      RVA_TEXT,
      RVA_RDATA,
      sizeOfImage,
      HEADER_RAW,
      SECT_ALIGN,
      FILE_ALIGN,
      importDirRva: RVA_RDATA + offImportDir,
      importDirSize,
      iatRva: RVA_RDATA + offIATStart,
      iatSize,
      stackReserve: opts.stackReserve ?? 0x400000n,
    });
    return Buffer.concat([headers, text, rdata]);
  }

  // ── Mode B: Classic Static Console Executable (100% backwards-compatible) ──
  const exitCode = opts.exitCode ?? 0;
  const messages = opts.messages ?? ['Hello from SDEV native Windows!\n'];
  const msgBuffers = messages.map((m) => Buffer.from(m, 'utf8'));

  const offImportDir = 0x00;
  const offILT = 0x28;
  const offIAT = 0x50;
  const offHintGetStdHandle = 0x78;
  const offHintWriteFile = 0x90;
  const offHintExitProcess = 0xA0;
  const offDllName = 0xB0;
  const offMessages = 0xC0;

  const customText = opts.textBytes ? Buffer.from(opts.textBytes) : null;
  const estCodeBytes = customText ? customText.length : (29 + msgBuffers.length * 36);
  const textRawSize = Math.max(0x200, align(estCodeBytes, FILE_ALIGN));
  const textVirtSize = align(textRawSize, SECT_ALIGN);

  const msgBytesTotal = msgBuffers.reduce((sum, b) => sum + align(b.length, 8), 0);
  const rdataRawSize = Math.max(0x400, align(offMessages + msgBytesTotal, FILE_ALIGN));
  const rdataVirtSize = align(rdataRawSize, SECT_ALIGN);

  const RVA_RDATA = RVA_TEXT + textVirtSize;
  const ptrRawText = HEADER_RAW;
  const ptrRawRdata = HEADER_RAW + textRawSize;
  const sizeOfImage = RVA_RDATA + rdataVirtSize;

  const rdata = Buffer.alloc(rdataRawSize);
  rdata.writeUInt16LE(0, offHintGetStdHandle);
  rdata.write('GetStdHandle\0', offHintGetStdHandle + 2, 'ascii');
  rdata.writeUInt16LE(0, offHintWriteFile);
  rdata.write('WriteFile\0', offHintWriteFile + 2, 'ascii');
  rdata.writeUInt16LE(0, offHintExitProcess);
  rdata.write('ExitProcess\0', offHintExitProcess + 2, 'ascii');
  rdata.write('KERNEL32.dll\0', offDllName, 'ascii');

  const rvaGetStdHandle = RVA_RDATA + offHintGetStdHandle;
  const rvaWriteFile = RVA_RDATA + offHintWriteFile;
  const rvaExitProcess = RVA_RDATA + offHintExitProcess;

  rdata.writeBigUInt64LE(BigInt(rvaGetStdHandle), offILT);
  rdata.writeBigUInt64LE(BigInt(rvaWriteFile), offILT + 8);
  rdata.writeBigUInt64LE(BigInt(rvaExitProcess), offILT + 16);
  rdata.writeBigUInt64LE(0n, offILT + 24);

  rdata.writeBigUInt64LE(BigInt(rvaGetStdHandle), offIAT);
  rdata.writeBigUInt64LE(BigInt(rvaWriteFile), offIAT + 8);
  rdata.writeBigUInt64LE(BigInt(rvaExitProcess), offIAT + 16);
  rdata.writeBigUInt64LE(0n, offIAT + 24);

  rdata.writeUInt32LE(RVA_RDATA + offILT, offImportDir + 0);
  rdata.writeUInt32LE(0, offImportDir + 4);
  rdata.writeUInt32LE(0, offImportDir + 8);
  rdata.writeUInt32LE(RVA_RDATA + offDllName, offImportDir + 12);
  rdata.writeUInt32LE(RVA_RDATA + offIAT, offImportDir + 16);

  let currMsgOff = offMessages;
  const msgDescriptors = [];
  for (const mBuf of msgBuffers) {
    mBuf.copy(rdata, currMsgOff);
    msgDescriptors.push({ rva: RVA_RDATA + currMsgOff, len: mBuf.length });
    currMsgOff += align(mBuf.length, 8);
  }

  const text = Buffer.alloc(textRawSize);
  if (customText) {
    customText.copy(text, 0);
  } else {
    let rip = 0;
    const emit = (...bytes) => {
      for (const b of bytes) text[rip++] = b;
    };
    const emit32 = (val) => {
      text.writeInt32LE(val, rip);
      rip += 4;
    };

    emit(0x48, 0x83, 0xEC, 0x38);
    emit(0xB9, 0xF5, 0xFF, 0xFF, 0xFF);
    const iatGetStdHandleRva = RVA_RDATA + offIAT + 0;
    emit(0xFF, 0x15);
    emit32(iatGetStdHandleRva - (RVA_TEXT + rip + 4));
    emit(0x48, 0x89, 0xC3);

    const iatWriteFileRva = RVA_RDATA + offIAT + 8;
    for (const desc of msgDescriptors) {
      emit(0x48, 0x89, 0xD9);
      emit(0x48, 0x8D, 0x15);
      emit32(desc.rva - (RVA_TEXT + rip + 4));
      emit(0x41, 0xB8);
      emit32(desc.len);
      emit(0x4C, 0x8D, 0x4C, 0x24, 0x28);
      emit(0x48, 0xC7, 0x44, 0x24, 0x20, 0x00, 0x00, 0x00, 0x00);
      emit(0xFF, 0x15);
      emit32(iatWriteFileRva - (RVA_TEXT + rip + 4));
    }

    const iatExitProcessRva = RVA_RDATA + offIAT + 16;
    emit(0xB9);
    emit32(exitCode);
    emit(0xFF, 0x15);
    emit32(iatExitProcessRva - (RVA_TEXT + rip + 4));
  }

  const headers = assemblePeHeaders({
    textVirtSize,
    textRawSize,
    ptrRawText,
    rdataVirtSize,
    rdataRawSize,
    ptrRawRdata,
    RVA_TEXT,
    RVA_RDATA,
    sizeOfImage,
    HEADER_RAW,
    SECT_ALIGN,
    FILE_ALIGN,
    importDirRva: RVA_RDATA + offImportDir,
    importDirSize: 40,
    iatRva: RVA_RDATA + offIAT,
    iatSize: 32,
    stackReserve: 0x100000n,
  });

  return Buffer.concat([headers, text, rdata]);
}

function assemblePeHeaders(cfg) {
  const headers = Buffer.alloc(0x200);
  headers.write('MZ', 0, 'ascii');
  headers.writeUInt32LE(0x80, 0x3C);
  headers.write('This program cannot be run in DOS mode.\r\r\n$', 0x40, 'ascii');
  headers.write('PE\0\0', 0x80, 'ascii');

  // COFF Header (20 bytes at 0x84):
  headers.writeUInt16LE(0x8664, 0x84);
  headers.writeUInt16LE(2, 0x86);
  headers.writeUInt32LE(0, 0x88);
  headers.writeUInt32LE(0, 0x8C);
  headers.writeUInt32LE(0, 0x90);
  headers.writeUInt16LE(240, 0x94);
  headers.writeUInt16LE(0x0022, 0x96);

  // Optional Header (PE32+ 240 bytes at 0x98):
  headers.writeUInt16LE(0x020B, 0x98);
  headers.writeUInt8(14, 0x9A);
  headers.writeUInt8(0, 0x9B);
  headers.writeUInt32LE(cfg.textVirtSize, 0x9C);
  headers.writeUInt32LE(cfg.rdataVirtSize, 0xA0);
  headers.writeUInt32LE(0, 0xA4);
  headers.writeUInt32LE(cfg.RVA_TEXT, 0xA8);
  headers.writeUInt32LE(cfg.RVA_TEXT, 0xAC);
  headers.writeBigUInt64LE(0x140000000n, 0xB0);
  headers.writeUInt32LE(cfg.SECT_ALIGN, 0xB8);
  headers.writeUInt32LE(cfg.FILE_ALIGN, 0xBC);
  headers.writeUInt16LE(6, 0xC0);
  headers.writeUInt16LE(0, 0xC2);
  headers.writeUInt16LE(6, 0xC8);
  headers.writeUInt16LE(0, 0xCA);
  headers.writeUInt32LE(cfg.sizeOfImage, 0xD0);
  headers.writeUInt32LE(cfg.HEADER_RAW, 0xD4);
  headers.writeUInt16LE(3, 0xDC);
  headers.writeUInt16LE(0x8160, 0xDE);
  headers.writeBigUInt64LE(cfg.stackReserve, 0xE0);
  headers.writeBigUInt64LE(0x4000n, 0xE8);
  headers.writeBigUInt64LE(0x100000n, 0xF0);
  headers.writeBigUInt64LE(0x4000n, 0xF8);
  headers.writeUInt32LE(0, 0x100);
  headers.writeUInt32LE(16, 0x104);

  // Data Directory [1] = Import Table (offset 0x110):
  headers.writeUInt32LE(cfg.importDirRva, 0x110);
  headers.writeUInt32LE(cfg.importDirSize, 0x114);

  // Data Directory [12] = IAT (offset 0x168):
  headers.writeUInt32LE(cfg.iatRva, 0x168);
  headers.writeUInt32LE(cfg.iatSize, 0x16C);

  // Section 1: .text (40 bytes at 0x188)
  headers.write('.text\0\0\0', 0x188, 'ascii');
  headers.writeUInt32LE(cfg.textVirtSize, 0x188 + 8);
  headers.writeUInt32LE(cfg.RVA_TEXT, 0x188 + 12);
  headers.writeUInt32LE(cfg.textRawSize, 0x188 + 16);
  headers.writeUInt32LE(cfg.ptrRawText, 0x188 + 20);
  headers.writeUInt32LE(0x60000020, 0x188 + 36);

  // Section 2: .rdata (40 bytes at 0x1B0)
  headers.write('.rdata\0\0', 0x1B0, 'ascii');
  headers.writeUInt32LE(cfg.rdataVirtSize, 0x1B0 + 8);
  headers.writeUInt32LE(cfg.RVA_RDATA, 0x1B0 + 12);
  headers.writeUInt32LE(cfg.rdataRawSize, 0x1B0 + 16);
  headers.writeUInt32LE(cfg.ptrRawRdata, 0x1B0 + 20);
  headers.writeUInt32LE(0xC0000040, 0x1B0 + 36);

  return headers;
}

/**
 * Links a native Windows .exe file directly to outPath.
 *
 * @param {string[]} messages - messages to output
 * @param {string} outPath - target .exe path
 * @param {number} [exitCode=0]
 */
export function linkPe(messages, outPath, exitCode = 0) {
  const buf = buildPeExecutable({ messages, exitCode });
  writeFileSync(outPath, buf);
  try { chmodSync(outPath, 0o755); } catch { /* windows chmod is no-op */ }
  return outPath;
}
