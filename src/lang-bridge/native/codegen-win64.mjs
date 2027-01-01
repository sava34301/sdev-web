// =========================================================================
// SDEV Win64 x86-64 Runtime Bytecode-to-Native PE32+ Engine
// (`src/lang-bridge/native/codegen-win64.mjs`)
//
// Compiles SDEV v2 Seed-VM bytecode + string pool directly into a standalone,
// runtime-executing 64-bit Windows PE32+ (.exe) binary with zero external
// compiler/linker dependencies (imports only Windows OS `KERNEL32.dll` and
// `bcrypt.dll`).
//
// Supports runtime CLI arguments (`sdev:args` via `GetCommandLineA`),
// working directory (`sdev:cwd`), live wall-clock Unix time (`sdev:time`),
// OS CSPRNG randomness (`sdev:random:<n>` and `random(n)` via `BCryptGenRandom`),
// real disk file I/O (`CreateFileA` / `ReadFile` / `WriteFile`), stderr &
// exit codes, functions, recursion, closures, exceptions, lists, hash/linear
// Tomes, strings, 32-bit integer math, bitwise `BITS` ops, and SSE2 `f64` math.
// =========================================================================

import { writeFileSync, chmodSync } from 'node:fs';
import { buildPeExecutable } from './pe.mjs';

// Arena memory map inside the 64 MiB VirtualAlloc region (base in RBX):
const ARENA_SIZE   = 0x04000000; // 64 MiB
const ST_STDOUT    = 0x00;       // qword
const ST_STDERR    = 0x08;       // qword
const ST_STDIN     = 0x10;       // qword
const ST_FP        = 0x18;       // dword
const ST_CSP       = 0x1C;       // dword
const ST_HSP       = 0x20;       // dword
const ST_EXIT      = 0x24;       // dword
const ST_PROGLEN   = 0x28;       // dword
const ST_POOLLEN   = 0x2C;       // dword
const ST_BYTESIO   = 0x30;       // qword
const ST_RNGBUF    = 0x38;       // 16 bytes
const ST_TMP1      = 0x48;       // qword
const ST_TMP2      = 0x50;       // qword
const ST_TMP3      = 0x58;       // qword
const ST_NEWLINE   = 0x60;       // byte 0x0A
const ST_TASK      = 0x68;       // dword: current 40-byte task record offset in RBX
const ST_STARTTICK = 0x70;       // qword: GetTickCount64() at process startup
const VAR_BASE     = 0x00000100; // 256 globals * 4B
const SCRATCH_BASE = 0x00010000; // 64 KiB scratch I/O & formatting buffer
const SCRATCH2     = 0x00018000; // secondary scratch buffer
const TEXT_BASE    = 0x00100000; // 64 KiB string pool
const HSTACK_BASE  = 0x00110000; // TRY handler stack
const VSTACK_BASE  = 0x00190000; // 4 MiB value stack
const CSTACK_BASE  = 0x00590000; // 4 MiB call/locals stack
const CODE_BASE    = 0x00990000; // 4 MiB bytecode region
const HEAP_BASE    = 0x00D90000; // ~50 MiB dynamic bump heap
const EMPTY_STR    = 0x0010FFF8; // Permanent pre-zeroed empty string inside [TEXT_BASE, HSTACK_BASE)

const TOME_MAGIC   = 0x7FED10E5;
const CLOS_MAGIC   = 0x7FC105E5;

export const WIN64_DLL_IMPORTS = [
  {
    dll: 'KERNEL32.dll',
    funcs: [
      'GetStdHandle',
      'WriteFile',
      'ReadFile',
      'ExitProcess',
      'VirtualAlloc',
      'CreateFileA',
      'CloseHandle',
      'GetFileSize',
      'GetCommandLineA',
      'GetCurrentDirectoryA',
      'GetSystemTimeAsFileTime',
      'DeleteFileA',
      'SetFilePointer',
      'Sleep',
      'GetTickCount64',
    ],
  },
  {
    dll: 'bcrypt.dll',
    funcs: ['BCryptGenRandom'],
  },
  {
    dll: 'ucrtbase.dll',
    funcs: ['sin', 'cos', 'tan', 'exp', 'log', 'pow', 'strtod', '_ecvt_s'],
  },
  {
    dll: 'WININET.dll',
    funcs: ['InternetOpenA', 'InternetOpenUrlA', 'InternetReadFile', 'InternetCloseHandle'],
  },
];

// Exact operand byte widths for every Seed VM opcode.
// Any opcode not in SUPPORTED_OPCODES causes `canCompileWin64` to return false
// so `sdev-native.mjs` can gracefully fall back when needed.
const OPCODE_WIDTHS = new Map([
  [0x01, 4], // PUSH_I32
  [0x02, 2], // PUSH_STR
  [0x03, 1], // LOAD
  [0x04, 1], // STORE
  [0x05, 0], // POP
  [0x10, 0], [0x11, 0], [0x12, 0], [0x13, 0], [0x14, 0], // ADD..MOD
  [0x20, 0], [0x21, 0], [0x22, 0], [0x23, 0], [0x24, 0], [0x25, 0], // EQ..GE
  [0x30, 0], // NOT
  [0x40, 2], // JMP
  [0x41, 2], // JZ
  [0x50, 0], // SAY_I32
  [0x51, 0], // SAY_STR
  [0x60, 3], // CALL
  [0x61, 0], // RET
  [0x62, 1], // ENTER
  [0x63, 1], // LOAD_LOC
  [0x64, 1], // STORE_LOC
  [0x70, 0], // ALLOC
  [0x80, 2], // NEWLIST
  [0x81, 0], // LGET
  [0x82, 0], // LSET
  [0x83, 0], // LEN
  [0x84, 0], // SGET
  [0x87, 0], // I2S
  [0x88, 0], // CHR
  [0x89, 0], // LNEW
  [0x8A, 2], // TNEW
  [0x8B, 0], // TSET
  [0x8C, 0], // TGET
  [0x8D, 0], // THAS
  [0x8E, 0], // TKEYS
  [0x8F, 0], // TVALS
  [0x90, 0], // STREQ
  [0x91, 0], // STRCAT
  [0x92, 0], // UPPER
  [0x93, 0], // LOWER
  [0x94, 0], // TRIM
  [0x95, 0], // SUBSTR
  [0x96, 0], // FIND
  [0x97, 0], // SPLIT
  [0x98, 0], // JOIN
  [0x99, 0], // REPLACE
  [0x9A, 0], // S2I
  [0x9B, 0], // IABS
  [0x9C, 0], // IMIN
  [0x9D, 0], // IMAX
  [0x9E, 0], // RANGE
  [0x9F, 0], // SUM
  [0xA0, 8], // PUSH_F64
  [0xA1, 0], [0xA2, 0], [0xA3, 0], [0xA4, 0], // FADD..FDIV
  [0xA5, 0], [0xA6, 0], [0xA7, 0], // FLT..FEQ
  [0xA8, 0], // I2F
  [0xA9, 0], // F2I
  [0xAA, 0], // FNEG
  [0xAB, 0], // FABS
  [0xAC, 0], // FSQRT
  [0xAD, 0], // SAY_F64
  [0xAE, 1], // FMATH
  [0xAF, 1], // F2S
  [0xB0, 0], // READFILE
  [0xB1, 0], // WRITEFILE
  [0xB2, 0], // HTTPGET
  [0xB4, 0], // FBYTE
  [0xB5, 0], // FCEIL
  [0xB6, 0], // FFLOOR
  [0xB7, 0], // FROUND
  [0xB8, 0], // RANDINT
  [0xC0, 2], // TRY
  [0xC1, 0], // ENDTRY
  [0xC2, 0], // THROW
  [0xC3, 0], // S2F
  [0xC4, 1], // CALLV
  [0xC5, 3], // CLOSURE
  [0xC6, 0], // TASK
  [0xC7, 5], // CLOSURE_FAR
  [0xC8, 1], // BITS
  [0xC9, 1], // THROW_AS
  [0xFF, 0], // HALT
]);

const SUPPORTED_BITS_SUBOPS = new Set([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
  13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
]);

/**
 * Inspect a Seed VM bytecode buffer and verify every opcode and sub-op is
 * natively implemented by the Win64 x86-64 PE32+ runtime engine.
 */
export function canCompileWin64(bytecode) {
  let ip = 0;
  while (ip < bytecode.length) {
    const op = bytecode[ip++];
    const w = OPCODE_WIDTHS.get(op);
    if (w === undefined) return false;
    if (op === 0xC8) {
      const sub = bytecode[ip];
      if (!SUPPORTED_BITS_SUBOPS.has(sub)) return false;
    }
    ip += w;
  }
  return true;
}

// ── Minimal Label-Resolving x86-64 Assembler ────────────────────────────────
class Win64Asm {
  constructor(RVA_TEXT, iatRvaOf) {
    this.RVA_TEXT = RVA_TEXT;
    this.iatRvaOf = iatRvaOf;
    this.buf = [];
    this.labels = new Map();
    this.patches = [];
  }
  get pos() { return this.buf.length; }
  b(...bytes) { for (const x of bytes) this.buf.push(x & 0xff); }
  i32(v) {
    const x = v | 0;
    this.buf.push(x & 0xff, (x >>> 8) & 0xff, (x >>> 16) & 0xff, (x >>> 24) & 0xff);
  }
  u32(v) { this.i32(v >>> 0); }
  u64(big) {
    const v = BigInt(big);
    this.u32(Number(v & 0xffffffffn));
    this.u32(Number((v >> 32n) & 0xffffffffn));
  }
  label(name) {
    if (this.labels.has(name)) throw new Error(`Duplicate label: ${name}`);
    this.labels.set(name, this.pos);
  }
  patchRel32(labelName) {
    const at = this.pos;
    this.i32(0);
    this.patches.push({ at, after: this.pos, labelName });
  }
  jmp(lbl)  { this.b(0xE9); this.patchRel32(lbl); }
  je(lbl)   { this.b(0x0F, 0x84); this.patchRel32(lbl); }
  jne(lbl)  { this.b(0x0F, 0x85); this.patchRel32(lbl); }
  jl(lbl)   { this.b(0x0F, 0x8C); this.patchRel32(lbl); }
  jge(lbl)  { this.b(0x0F, 0x8D); this.patchRel32(lbl); }
  jle(lbl)  { this.b(0x0F, 0x8E); this.patchRel32(lbl); }
  jg(lbl)   { this.b(0x0F, 0x8F); this.patchRel32(lbl); }
  jb(lbl)   { this.b(0x0F, 0x82); this.patchRel32(lbl); }
  jae(lbl)  { this.b(0x0F, 0x83); this.patchRel32(lbl); }
  jbe(lbl)  { this.b(0x0F, 0x86); this.patchRel32(lbl); }
  ja(lbl)   { this.b(0x0F, 0x87); this.patchRel32(lbl); }
  jp(lbl)   { this.b(0x0F, 0x8A); this.patchRel32(lbl); }
  call(lbl) { this.b(0xE8); this.patchRel32(lbl); }
  ret()     { this.b(0xC3); }

  callIat(fnName) {
    const targetRva = this.iatRvaOf(fnName);
    this.b(0xFF, 0x15);
    const nextRva = this.RVA_TEXT + this.pos + 4;
    this.i32(targetRva - nextRva);
  }

  // lea reg64, [RIP + disp32] (regCode 0..7 -> rax..rdi)
  leaRipRva(regCode, targetRva) {
    const rex = regCode >= 8 ? 0x4C : 0x48;
    const r = regCode & 7;
    this.b(rex, 0x8D, (r << 3) | 0x05);
    const nextRva = this.RVA_TEXT + this.pos + 4;
    this.i32(targetRva - nextRva);
  }

  // VM Operand Stack helpers (`RBX` = mem, `RDI` = sp offset):
  // push EAX onto VM operand stack
  vmPushEax() {
    this.b(0x89, 0x04, 0x3B);       // mov [rbx + rdi], eax
    this.b(0x83, 0xC7, 0x04);       // add edi, 4
  }
  // pop top of VM operand stack into EAX
  vmPopEax() {
    this.b(0x83, 0xEF, 0x04);       // sub edi, 4
    this.b(0x8B, 0x04, 0x3B);       // mov eax, [rbx + rdi]
  }
  // pop top of VM operand stack into ECX
  vmPopEcx() {
    this.b(0x83, 0xEF, 0x04);       // sub edi, 4
    this.b(0x8B, 0x0C, 0x3B);       // mov ecx, [rbx + rdi]
  }
  // pop top of VM operand stack into EDX
  vmPopEdx() {
    this.b(0x83, 0xEF, 0x04);       // sub edi, 4
    this.b(0x8B, 0x14, 0x3B);       // mov edx, [rbx + rdi]
  }

  // Frame-local [rsp + disp8] helpers (0 <= off <= 0x78)
  loadSp32(regCode, off) {
    if (regCode >= 8) this.b(0x44);
    this.b(0x8B, 0x44 | ((regCode & 7) << 3), 0x24, off & 0xff);
  }
  storeSp32(off, regCode) {
    if (regCode >= 8) this.b(0x44);
    this.b(0x89, 0x44 | ((regCode & 7) << 3), 0x24, off & 0xff);
  }
  loadSp64(regCode, off) {
    this.b(regCode >= 8 ? 0x4C : 0x48, 0x8B, 0x44 | ((regCode & 7) << 3), 0x24, off & 0xff);
  }
  storeSp64(off, regCode) {
    this.b(regCode >= 8 ? 0x4C : 0x48, 0x89, 0x44 | ((regCode & 7) << 3), 0x24, off & 0xff);
  }

  finalize() {
    const out = Buffer.from(this.buf);
    for (const p of this.patches) {
      const target = this.labels.get(p.labelName);
      if (target === undefined) throw new Error(`Unresolved label: ${p.labelName}`);
      out.writeInt32LE(target - p.after, p.at);
    }
    return out;
  }
}

/**
 * Build the .rdata payload `[u32 poolLen | u32 bcLen | poolBytes | bcBytes]`
 * and the Win64 x86-64 `.text` machine code for a compiled SDEV v2 program.
 */
export function buildWin64VmPeBuffer(bytecode, stringPool) {
  const poolBuf = Buffer.from(stringPool);
  const bcBuf = Buffer.from(bytecode);
  const header = Buffer.alloc(8);
  header.writeUInt32LE(poolBuf.length, 0);
  header.writeUInt32LE(bcBuf.length, 4);
  const rdataPayload = Buffer.concat([header, poolBuf, bcBuf]);

  return buildPeExecutable({
    dllImports: WIN64_DLL_IMPORTS,
    rdataPayload,
    stackReserve: 0x800000n,
    buildMachineCode: ({ RVA_TEXT, iatRvaOf, payloadRva }) =>
      emitWin64VmCode(RVA_TEXT, iatRvaOf, payloadRva),
  });
}

export function linkWin64VmPe(bytecode, stringPool, outPath) {
  const buf = buildWin64VmPeBuffer(bytecode, stringPool);
  writeFileSync(outPath, buf);
  try { chmodSync(outPath, 0o755); } catch { /* Windows no-op */ }
  return outPath;
}

// ── Win64 x86-64 Machine-Code VM Generator ──────────────────────────────────
function emitWin64VmCode(RVA_TEXT, iatRvaOf, payloadRva) {
  const a = new Win64Asm(RVA_TEXT, iatRvaOf);

  // =========================================================================
  // ENTRY POINT (`_start`)
  // Win64 ABI enters with RSP % 16 == 8.
  // 1 push (rbp) -> RSP % 16 == 0.
  // 7 pushes (rbx, rsi, rdi, r12, r13, r14, r15 = 56B) + sub rsp, 0x88 (136B)
  // -> 56 + 136 = 192 (12 * 16) -> RSP % 16 == 0!
  // =========================================================================
  a.b(0x55);                         // push rbp
  a.b(0x48, 0x89, 0xE5);             // mov rbp, rsp
  a.b(0x53, 0x56, 0x57);             // push rbx; push rsi; push rdi
  a.b(0x41, 0x54, 0x41, 0x55, 0x41, 0x56, 0x41, 0x57); // push r12..r15
  a.b(0x48, 0x81, 0xEC); a.i32(0x88); // sub rsp, 0x88

  // VirtualAlloc(NULL, ARENA_SIZE, MEM_COMMIT|MEM_RESERVE=0x3000, PAGE_READWRITE=4)
  a.b(0x31, 0xC9);                   // xor ecx, ecx
  a.b(0xBA); a.u32(ARENA_SIZE);      // mov edx, ARENA_SIZE
  a.b(0x41, 0xB8); a.u32(0x3000);    // mov r8d, 0x3000
  a.b(0x41, 0xB9); a.u32(0x04);      // mov r9d, 4
  a.callIat('VirtualAlloc');
  a.b(0x48, 0x85, 0xC0);             // test rax, rax
  a.jne('alloc_ok');
  a.b(0xB9); a.u32(1);               // mov ecx, 1
  a.callIat('ExitProcess');

  a.label('alloc_ok');
  a.b(0x48, 0x89, 0xC3);             // mov rbx, rax  (RBX = 64 MiB zeroed arena base)

  // Fetch standard handles: stdout (-11), stderr (-12), stdin (-10)
  a.b(0xB9, 0xF5, 0xFF, 0xFF, 0xFF); // mov ecx, -11
  a.callIat('GetStdHandle');
  a.b(0x48, 0x89, 0x43, ST_STDOUT);  // mov [rbx + ST_STDOUT], rax

  a.b(0xB9, 0xF4, 0xFF, 0xFF, 0xFF); // mov ecx, -12
  a.callIat('GetStdHandle');
  a.b(0x48, 0x89, 0x43, ST_STDERR);  // mov [rbx + ST_STDERR], rax

  a.b(0xB9, 0xF6, 0xFF, 0xFF, 0xFF); // mov ecx, -10
  a.callIat('GetStdHandle');
  a.b(0x48, 0x89, 0x43, ST_STDIN);   // mov [rbx + ST_STDIN], rax

  a.b(0xC6, 0x43, ST_NEWLINE, 0x0A); // mov byte [rbx + ST_NEWLINE], '\n'
  a.callIat('GetTickCount64');
  a.b(0x48, 0x89, 0x43, ST_STARTTICK);

  // Unpack .rdata payload: [u32 poolLen | u32 bcLen | poolBytes | bcBytes]
  a.leaRipRva(1, payloadRva);        // lea rcx, [RIP + payloadRva]
  a.b(0x8B, 0x01);                   // mov eax, [rcx]      (poolLen)
  a.b(0x89, 0x43, ST_POOLLEN);       // mov [rbx + ST_POOLLEN], eax
  a.b(0x8B, 0x51, 0x04);             // mov edx, [rcx + 4]  (bcLen)
  a.b(0x89, 0x53, ST_PROGLEN);       // mov [rbx + ST_PROGLEN], edx

  // Copy stringPool -> RBX + TEXT_BASE using rep movsb
  a.b(0x48, 0x8D, 0x71, 0x08);       // lea rsi, [rcx + 8]
  a.b(0x48, 0x8D, 0xBB); a.u32(TEXT_BASE); // lea rdi, [rbx + TEXT_BASE]
  a.b(0x89, 0xC1);                   // mov ecx, eax
  a.b(0xF3, 0xA4);                   // rep movsb

  // Copy bytecode -> RBX + CODE_BASE (RSI already points right after poolBytes!)
  a.b(0x48, 0x8D, 0xBB); a.u32(CODE_BASE); // lea rdi, [rbx + CODE_BASE]
  a.b(0x89, 0xD1);                   // mov ecx, edx
  a.b(0xF3, 0xA4);                   // rep movsb

  // Initialize VM registers & stacks
  a.b(0x48, 0x8D, 0xB3); a.u32(CODE_BASE); // lea rsi, [rbx + CODE_BASE] (RSI = code ptr)
  a.b(0xBF); a.u32(VSTACK_BASE);     // mov edi, VSTACK_BASE           (RDI = sp)
  a.b(0x41, 0xBD); a.u32(HEAP_BASE); // mov r13d, HEAP_BASE            (R13d = hp)
  a.b(0x45, 0x31, 0xF6);             // xor r14d, r14d                 (R14d = ip = 0)
  a.b(0xC7, 0x43, ST_FP);  a.u32(CSTACK_BASE);
  a.b(0xC7, 0x43, ST_CSP); a.u32(CSTACK_BASE);
  a.b(0xC7, 0x43, ST_HSP); a.u32(HSTACK_BASE);
  a.b(0xC7, 0x43, ST_EXIT); a.u32(0);

  // =========================================================================
  // MAIN BYTECODE DISPATCH LOOP
  // =========================================================================
  a.label('dispatch');
  a.b(0x44, 0x3B, 0x73, ST_PROGLEN); // cmp r14d, [rbx + ST_PROGLEN]
  a.jge('vm_halt');

  // movzx eax, byte [rsi + r14]; inc r14d
  a.b(0x42, 0x0F, 0xB6, 0x04, 0x36);
  a.b(0x41, 0xFF, 0xC6);

  const cmpOp = (op, lbl) => {
    a.b(0x3D); a.u32(op);            // cmp eax, op
    a.je(lbl);
  };

  cmpOp(0xFF, 'vm_halt');
  cmpOp(0x01, 'op_push_i32');
  cmpOp(0x02, 'op_push_str');
  cmpOp(0x03, 'op_load');
  cmpOp(0x04, 'op_store');
  cmpOp(0x05, 'op_pop');
  cmpOp(0x10, 'op_add');
  cmpOp(0x11, 'op_sub');
  cmpOp(0x12, 'op_mul');
  cmpOp(0x13, 'op_div');
  cmpOp(0x14, 'op_mod');
  cmpOp(0x20, 'op_eq');
  cmpOp(0x21, 'op_ne');
  cmpOp(0x22, 'op_lt');
  cmpOp(0x23, 'op_gt');
  cmpOp(0x24, 'op_le');
  cmpOp(0x25, 'op_ge');
  cmpOp(0x30, 'op_not');
  cmpOp(0x40, 'op_jmp');
  cmpOp(0x41, 'op_jz');
  cmpOp(0x50, 'op_say_i32');
  cmpOp(0x51, 'op_say_str');
  cmpOp(0x60, 'op_call');
  cmpOp(0x61, 'op_ret');
  cmpOp(0x62, 'op_enter');
  cmpOp(0x63, 'op_load_loc');
  cmpOp(0x64, 'op_store_loc');
  cmpOp(0x70, 'op_alloc');
  cmpOp(0x80, 'op_newlist');
  cmpOp(0x81, 'op_lget');
  cmpOp(0x82, 'op_lset');
  cmpOp(0x83, 'op_len');
  cmpOp(0x84, 'op_sget');
  cmpOp(0x87, 'op_i2s');
  cmpOp(0x88, 'op_chr');
  cmpOp(0x89, 'op_lnew');
  cmpOp(0x8A, 'op_tnew');
  cmpOp(0x8B, 'op_tset');
  cmpOp(0x8C, 'op_tget');
  cmpOp(0x8D, 'op_thas');
  cmpOp(0x8E, 'op_tkeys');
  cmpOp(0x8F, 'op_tvals');
  cmpOp(0x90, 'op_streq');
  cmpOp(0x91, 'op_strcat');
  cmpOp(0x92, 'op_upper');
  cmpOp(0x93, 'op_lower');
  cmpOp(0x94, 'op_trim');
  cmpOp(0x95, 'op_substr');
  cmpOp(0x96, 'op_find');
  cmpOp(0x97, 'op_split');
  cmpOp(0x98, 'op_join');
  cmpOp(0x99, 'op_replace');
  cmpOp(0x9A, 'op_s2i');
  cmpOp(0x9B, 'op_iabs');
  cmpOp(0x9C, 'op_imin');
  cmpOp(0x9D, 'op_imax');
  cmpOp(0x9E, 'op_range');
  cmpOp(0x9F, 'op_sum');
  cmpOp(0xA0, 'op_push_f64');
  cmpOp(0xA1, 'op_fadd');
  cmpOp(0xA2, 'op_fsub');
  cmpOp(0xA3, 'op_fmul');
  cmpOp(0xA4, 'op_fdiv');
  cmpOp(0xA5, 'op_flt');
  cmpOp(0xA6, 'op_fgt');
  cmpOp(0xA7, 'op_feq');
  cmpOp(0xA8, 'op_i2f');
  cmpOp(0xA9, 'op_f2i');
  cmpOp(0xAA, 'op_fneg');
  cmpOp(0xAB, 'op_fabs');
  cmpOp(0xAC, 'op_fsqrt');
  cmpOp(0xAD, 'op_say_f64');
  cmpOp(0xAE, 'op_fmath');
  cmpOp(0xAF, 'op_f2s');
  cmpOp(0xB0, 'op_readfile');
  cmpOp(0xB1, 'op_writefile');
  cmpOp(0xB2, 'op_http_get');
  cmpOp(0xB4, 'op_fbyte');
  cmpOp(0xB5, 'op_fceil');
  cmpOp(0xB6, 'op_ffloor');
  cmpOp(0xB7, 'op_fround');
  cmpOp(0xB8, 'op_randint');
  cmpOp(0xC0, 'op_try');
  cmpOp(0xC1, 'op_endtry');
  cmpOp(0xC2, 'op_throw');
  cmpOp(0xC3, 'op_s2f');
  cmpOp(0xC4, 'op_callv');
  cmpOp(0xC5, 'op_closure');
  cmpOp(0xC6, 'op_task');
  cmpOp(0xC7, 'op_closure_far');
  cmpOp(0xC8, 'op_bits');
  cmpOp(0xC9, 'op_throw_as');

  a.label('vm_halt');
  a.b(0x8B, 0x4B, ST_EXIT);          // mov ecx, [rbx + ST_EXIT]
  a.callIat('ExitProcess');

  // ── Basic Stack & Globals ──────────────────────────────────────────────
  a.label('op_push_i32');
  a.b(0x42, 0x8B, 0x04, 0x36);       // mov eax, [rsi + r14]
  a.b(0x41, 0x83, 0xC6, 0x04);       // add r14d, 4
  a.vmPushEax();
  a.jmp('dispatch');

  a.label('op_push_str');
  a.b(0x42, 0x0F, 0xB7, 0x04, 0x36); // movzx eax, word [rsi + r14]
  a.b(0x41, 0x83, 0xC6, 0x02);       // add r14d, 2
  a.b(0x05); a.u32(TEXT_BASE);       // add eax, TEXT_BASE
  a.vmPushEax();
  a.jmp('dispatch');

  a.label('op_load');
  a.b(0x42, 0x0F, 0xB6, 0x0C, 0x36); // movzx ecx, byte [rsi + r14]
  a.b(0x41, 0xFF, 0xC6);             // inc r14d
  a.b(0x8B, 0x84, 0x8B); a.u32(VAR_BASE); // mov eax, [rbx + rcx*4 + VAR_BASE]
  a.vmPushEax();
  a.jmp('dispatch');

  a.label('op_store');
  a.b(0x42, 0x0F, 0xB6, 0x0C, 0x36); // movzx ecx, byte [rsi + r14]
  a.b(0x41, 0xFF, 0xC6);             // inc r14d
  a.vmPopEax();
  a.b(0x89, 0x84, 0x8B); a.u32(VAR_BASE); // mov [rbx + rcx*4 + VAR_BASE], eax
  a.jmp('dispatch');

  a.label('op_pop');
  a.b(0x83, 0xEF, 0x04);             // sub edi, 4
  a.jmp('dispatch');

  // ── Integer Arithmetic & Comparisons ───────────────────────────────────
  a.label('op_add');
  a.vmPopEcx(); a.vmPopEax();
  a.b(0x01, 0xC8);                   // add eax, ecx
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_sub');
  a.vmPopEcx(); a.vmPopEax();
  a.b(0x29, 0xC8);                   // sub eax, ecx
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_mul');
  a.vmPopEcx(); a.vmPopEax();
  a.b(0x0F, 0xAF, 0xC1);             // imul eax, ecx
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_div');
  a.vmPopEcx(); a.vmPopEax();
  a.b(0x85, 0xC9);                   // test ecx, ecx
  a.jne('div_nz');
  a.b(0x31, 0xC0);                   // xor eax, eax
  a.vmPushEax(); a.jmp('dispatch');
  a.label('div_nz');
  a.b(0x3D, 0x00, 0x00, 0x00, 0x80); // cmp eax, INT32_MIN
  a.jne('div_ok');
  a.b(0x83, 0xF9, 0xFF);             // cmp ecx, -1
  a.je('div_push');
  a.label('div_ok');
  a.b(0x99);                         // cdq
  a.b(0xF7, 0xF9);                   // idiv ecx
  a.label('div_push');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_mod');
  a.vmPopEcx(); a.vmPopEax();
  a.b(0x85, 0xC9);
  a.je('mod_zero');
  a.b(0x3D, 0x00, 0x00, 0x00, 0x80);
  a.jne('mod_ok');
  a.b(0x83, 0xF9, 0xFF);
  a.je('mod_zero');
  a.label('mod_ok');
  a.b(0x99);                         // cdq
  a.b(0xF7, 0xF9);                   // idiv ecx
  a.b(0x89, 0xD0);                   // mov eax, edx
  a.vmPushEax(); a.jmp('dispatch');
  a.label('mod_zero');
  a.b(0x31, 0xC0);
  a.vmPushEax(); a.jmp('dispatch');

  const emitCmp = (lbl, setccByte) => {
    a.label(lbl);
    a.vmPopEcx(); a.vmPopEax();
    a.b(0x39, 0xC8);                 // cmp eax, ecx
    a.b(0x0F, setccByte, 0xC0);      // setcc al
    a.b(0x0F, 0xB6, 0xC0);           // movzx eax, al
    a.vmPushEax();
    a.jmp('dispatch');
  };
  emitCmp('op_eq', 0x94);
  emitCmp('op_ne', 0x95);
  emitCmp('op_lt', 0x9C);
  emitCmp('op_gt', 0x9F);
  emitCmp('op_le', 0x9E);
  emitCmp('op_ge', 0x9D);

  a.label('op_not');
  a.vmPopEax();
  a.b(0x85, 0xC0);                   // test eax, eax
  a.b(0x0F, 0x94, 0xC0);             // sete al
  a.b(0x0F, 0xB6, 0xC0);
  a.vmPushEax(); a.jmp('dispatch');

  // ── Jumps ──────────────────────────────────────────────────────────────
  a.label('op_jmp');
  a.b(0x42, 0x0F, 0xBF, 0x04, 0x36); // movsx eax, word [rsi + r14]
  a.b(0x41, 0x83, 0xC6, 0x02);       // add r14d, 2
  a.b(0x41, 0x01, 0xC6);             // add r14d, eax
  a.jmp('dispatch');

  a.label('op_jz');
  a.b(0x42, 0x0F, 0xBF, 0x0C, 0x36); // movsx ecx, word [rsi + r14]
  a.b(0x41, 0x83, 0xC6, 0x02);       // add r14d, 2
  a.vmPopEax();
  a.b(0x85, 0xC0);                   // test eax, eax
  a.jne('dispatch');
  a.b(0x41, 0x01, 0xCE);             // add r14d, ecx
  a.jmp('dispatch');

  // ── Console Output ─────────────────────────────────────────────────────
  a.label('op_say_i32');
  a.vmPopEcx();
  a.call('fn_i2s');
  a.b(0x89, 0xC1);                   // mov ecx, eax
  a.call('fn_say_str_ln');
  a.jmp('dispatch');

  a.label('op_say_str');
  a.vmPopEcx();
  a.call('fn_astext');
  a.b(0x89, 0xC1);
  a.call('fn_say_str_ln');
  a.jmp('dispatch');

  // ── Calls, Frames & Closures ───────────────────────────────────────────
  a.label('op_call');
  a.b(0x42, 0x0F, 0xB7, 0x04, 0x36); // movzx eax, word [rsi + r14] (target)
  a.b(0x42, 0x0F, 0xB6, 0x4C, 0x36, 0x02); // movzx ecx, byte [rsi + r14 + 2] (nargs)
  a.b(0x41, 0x83, 0xC6, 0x03);       // add r14d, 3
  a.b(0x8B, 0x53, ST_CSP);           // mov edx, [rbx + ST_CSP]
  a.b(0x44, 0x89, 0x34, 0x13);       // mov [rbx + rdx], r14d (ret_ip)
  a.b(0x44, 0x8B, 0x43, ST_FP);      // mov r8d, [rbx + ST_FP]
  a.b(0x44, 0x89, 0x44, 0x13, 0x04); // mov [rbx + rdx + 4], r8d (saved_fp)
  a.b(0x89, 0x53, ST_FP);            // mov [rbx + ST_FP], edx
  a.b(0x83, 0xC2, 0x08);             // add edx, 8 (csp_cursor)
  // argSrc = sp - nargs * 4
  a.b(0x41, 0x89, 0xF9);             // mov r9d, edi
  a.b(0x44, 0x8D, 0x04, 0x8D, 0, 0, 0, 0); // lea r8d, [rcx*4]
  a.b(0x45, 0x29, 0xC1);             // sub r9d, r8d (r9d = argSrc = new sp)
  a.b(0x44, 0x89, 0xCF);             // mov edi, r9d (pop args off operand stack)
  a.label('call_copy_loop');
  a.b(0x85, 0xC9);                   // test ecx, ecx
  a.je('call_copy_done');
  a.b(0x46, 0x8B, 0x04, 0x0B);       // mov r8d, [rbx + r9]
  a.b(0x44, 0x89, 0x04, 0x13);       // mov [rbx + rdx], r8d
  a.b(0x41, 0x83, 0xC1, 0x04);       // add r9d, 4
  a.b(0x83, 0xC2, 0x04);             // add edx, 4
  a.b(0xFF, 0xC9);                   // dec ecx
  a.jmp('call_copy_loop');
  a.label('call_copy_done');
  a.b(0x89, 0x53, ST_CSP);           // mov [rbx + ST_CSP], edx
  a.b(0x41, 0x89, 0xC6);             // mov r14d, eax (ip = target)
  a.jmp('dispatch');

  a.label('op_callv');
  a.b(0x42, 0x0F, 0xB6, 0x0C, 0x36); // movzx ecx, byte [rsi + r14] (nargs)
  a.b(0x41, 0xFF, 0xC6);             // inc r14d
  a.vmPopEax();                      // eax = callee (code offset or closure ptr)
  a.b(0x8B, 0x53, ST_CSP);
  a.b(0x44, 0x89, 0x34, 0x13);       // ret_ip
  a.b(0x44, 0x8B, 0x43, ST_FP);
  a.b(0x44, 0x89, 0x44, 0x13, 0x04); // saved_fp
  a.b(0x89, 0x53, ST_FP);
  a.b(0x83, 0xC2, 0x08);
  a.b(0x41, 0x89, 0xF9);             // mov r9d, edi
  a.b(0x44, 0x8D, 0x04, 0x8D, 0, 0, 0, 0); // lea r8d, [rcx*4]
  a.b(0x45, 0x29, 0xC1);             // sub r9d, r8d
  a.b(0x44, 0x89, 0xCF);             // mov edi, r9d
  a.label('callv_arg_loop');
  a.b(0x85, 0xC9);
  a.je('callv_arg_done');
  a.b(0x46, 0x8B, 0x04, 0x0B);       // mov r8d, [rbx + r9]
  a.b(0x44, 0x89, 0x04, 0x13);       // mov [rbx + rdx], r8d
  a.b(0x41, 0x83, 0xC1, 0x04);
  a.b(0x83, 0xC2, 0x04);
  a.b(0xFF, 0xC9);
  a.jmp('callv_arg_loop');
  a.label('callv_arg_done');
  // Check if EAX is a closure (`eax >= HEAP_BASE && eax < hp && [rbx + rax] == CLOS_MAGIC`)
  a.b(0x3D); a.u32(HEAP_BASE);
  a.jb('callv_jump');
  a.b(0x44, 0x39, 0xE8);             // cmp eax, r13d
  a.jae('callv_jump');
  a.b(0x81, 0x3C, 0x03); a.u32(CLOS_MAGIC); // cmp dword [rbx + rax], CLOS_MAGIC
  a.jne('callv_jump');
  a.b(0x8B, 0x4C, 0x03, 0x08);       // mov ecx, [rbx + rax + 8] (ncaps)
  a.b(0x44, 0x8D, 0x48, 0x0C);       // lea r9d, [rax + 12]
  a.b(0x8B, 0x44, 0x03, 0x04);       // mov eax, [rbx + rax + 4] (target)
  a.label('callv_cap_loop');
  a.b(0x85, 0xC9);
  a.je('callv_jump');
  a.b(0x46, 0x8B, 0x04, 0x0B);       // mov r8d, [rbx + r9]
  a.b(0x44, 0x89, 0x04, 0x13);       // mov [rbx + rdx], r8d
  a.b(0x41, 0x83, 0xC1, 0x04);
  a.b(0x83, 0xC2, 0x04);
  a.b(0xFF, 0xC9);
  a.jmp('callv_cap_loop');
  a.label('callv_jump');
  a.b(0x89, 0x53, ST_CSP);
  a.b(0x41, 0x89, 0xC6);             // mov r14d, eax
  a.jmp('dispatch');

  a.label('op_closure');
  a.b(0x42, 0x0F, 0xB7, 0x04, 0x36); // movzx eax, word [rsi + r14]
  a.b(0x42, 0x0F, 0xB6, 0x4C, 0x36, 0x02); // movzx ecx, byte [rsi + r14 + 2]
  a.b(0x41, 0x83, 0xC6, 0x03);
  a.jmp('closure_common');

  a.label('op_closure_far');
  a.b(0x42, 0x8B, 0x04, 0x36);       // mov eax, [rsi + r14]
  a.b(0x42, 0x0F, 0xB6, 0x4C, 0x36, 0x04); // movzx ecx, byte [rsi + r14 + 4]
  a.b(0x41, 0x83, 0xC6, 0x05);
  a.label('closure_common');
  a.b(0x89, 0x43, ST_TMP1);          // save target
  a.b(0x89, 0x4B, ST_TMP2);          // save ncaps
  a.b(0xC1, 0xE1, 0x02, 0x83, 0xC1, 0x0C); // shl ecx, 2; add ecx, 12
  a.call('fn_alloc');                // eax = closure addr
  a.b(0xC7, 0x04, 0x03); a.u32(CLOS_MAGIC);
  a.b(0x8B, 0x53, ST_TMP1);
  a.b(0x89, 0x54, 0x03, 0x04);       // target
  a.b(0x8B, 0x4B, ST_TMP2);
  a.b(0x89, 0x4C, 0x03, 0x08);       // ncaps
  a.b(0x41, 0x89, 0xF9);             // mov r9d, edi
  a.b(0x44, 0x8D, 0x04, 0x8D, 0, 0, 0, 0);
  a.b(0x45, 0x29, 0xC1);             // r9d = sp - ncaps*4
  a.b(0x44, 0x89, 0xCF);             // sp = r9d
  a.b(0x8D, 0x50, 0x0C);             // lea edx, [rax + 12]
  a.label('clos_cp');
  a.b(0x85, 0xC9);
  a.je('clos_done');
  a.b(0x46, 0x8B, 0x04, 0x0B);
  a.b(0x44, 0x89, 0x04, 0x13);
  a.b(0x41, 0x83, 0xC1, 0x04);
  a.b(0x83, 0xC2, 0x04);
  a.b(0xFF, 0xC9);
  a.jmp('clos_cp');
  a.label('clos_done');
  a.vmPushEax();
  a.jmp('dispatch');

  a.label('op_ret');
  a.vmPopEax();
  a.b(0x8B, 0x4B, ST_FP);            // mov ecx, [rbx + ST_FP]
  a.b(0x44, 0x8B, 0x34, 0x0B);       // mov r14d, [rbx + rcx] (ret_ip)
  a.b(0x8B, 0x54, 0x0B, 0x04);       // mov edx, [rbx + rcx + 4] (saved_fp)
  a.b(0x89, 0x4B, ST_CSP);           // csp = old fp
  a.b(0x89, 0x53, ST_FP);            // fp = saved_fp
  a.vmPushEax();
  a.jmp('dispatch');

  a.label('op_enter');
  a.b(0x42, 0x0F, 0xB6, 0x0C, 0x36); // movzx ecx, byte [rsi + r14]
  a.b(0x41, 0xFF, 0xC6);
  a.b(0xC1, 0xE1, 0x02);             // shl ecx, 2
  a.b(0x01, 0x4B, ST_CSP);           // add [rbx + ST_CSP], ecx
  a.jmp('dispatch');

  a.label('op_load_loc');
  a.b(0x42, 0x0F, 0xB6, 0x0C, 0x36);
  a.b(0x41, 0xFF, 0xC6);
  a.b(0x8B, 0x53, ST_FP);            // mov edx, [rbx + ST_FP]
  a.b(0x8D, 0x54, 0x8A, 0x08);       // lea edx, [rdx + rcx*4 + 8]
  a.b(0x8B, 0x04, 0x13);             // mov eax, [rbx + rdx]
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_store_loc');
  a.b(0x42, 0x0F, 0xB6, 0x0C, 0x36);
  a.b(0x41, 0xFF, 0xC6);
  a.vmPopEax();
  a.b(0x8B, 0x53, ST_FP);
  a.b(0x8D, 0x54, 0x8A, 0x08);
  a.b(0x89, 0x04, 0x13);
  a.jmp('dispatch');

  // ── Heap, Lists & Tomes ────────────────────────────────────────────────
  a.label('op_alloc');
  a.vmPopEcx();
  a.call('fn_alloc');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_newlist');
  a.b(0x42, 0x0F, 0xB7, 0x0C, 0x36); // movzx ecx, word [rsi + r14] (n)
  a.b(0x41, 0x83, 0xC6, 0x02);
  a.b(0x89, 0x4B, ST_TMP1);          // save n
  a.b(0xC1, 0xE1, 0x02, 0x83, 0xC1, 0x04);       // lea ecx, [rcx*4 + 4]
  a.call('fn_alloc');                // eax = list addr
  a.b(0x8B, 0x4B, ST_TMP1);          // ecx = n
  a.b(0x89, 0x0C, 0x03);             // [rbx + rax] = n
  a.b(0x41, 0x89, 0xF9);             // mov r9d, edi
  a.b(0x44, 0x8D, 0x04, 0x8D, 0, 0, 0, 0);
  a.b(0x45, 0x29, 0xC1);             // r9d = sp - n*4
  a.b(0x44, 0x89, 0xCF);             // sp = r9d
  a.b(0x8D, 0x50, 0x04);             // edx = rax + 4
  a.label('nl_loop');
  a.b(0x85, 0xC9);
  a.je('nl_done');
  a.b(0x46, 0x8B, 0x04, 0x0B);
  a.b(0x44, 0x89, 0x04, 0x13);
  a.b(0x41, 0x83, 0xC1, 0x04);
  a.b(0x83, 0xC2, 0x04);
  a.b(0xFF, 0xC9);
  a.jmp('nl_loop');
  a.label('nl_done');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_lnew');
  a.vmPopEcx();                      // ecx = n
  a.b(0x85, 0xC9);
  a.jge('lnew_nonneg');
  a.b(0x31, 0xC9);
  a.label('lnew_nonneg');
  a.b(0x89, 0x4B, ST_TMP1);
  a.b(0xC1, 0xE1, 0x02, 0x83, 0xC1, 0x04);
  a.call('fn_alloc');                // VirtualAlloc memory is pre-zeroed!
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x89, 0x0C, 0x03);             // [rbx + rax] = n
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_lget');
  a.vmPopEdx();                      // edx = idx / key
  a.vmPopEcx();                      // ecx = arr / tome
  a.b(0x89, 0x53, ST_TMP1);
  a.b(0x89, 0x4B, ST_TMP2);
  a.call('fn_is_tome');
  a.b(0x85, 0xC0);
  a.je('lget_list');
  a.b(0x8B, 0x4B, ST_TMP2);
  a.b(0x8B, 0x53, ST_TMP1);
  a.call('fn_tget');
  a.vmPushEax(); a.jmp('dispatch');
  a.label('lget_list');
  a.b(0x8B, 0x4B, ST_TMP2);          // ecx = arr
  a.b(0x8B, 0x53, ST_TMP1);          // edx = idx
  a.b(0x81, 0xF9); a.u32(HEAP_BASE);
  a.jb('lget_zero');
  a.b(0x44, 0x39, 0xE9);             // cmp ecx, r13d
  a.jae('lget_zero');
  a.b(0x3B, 0x14, 0x0B);             // cmp edx, [rbx + rcx]
  a.jae('lget_zero');
  a.b(0x8D, 0x04, 0x91);             // lea eax, [rcx + rdx*4]
  a.b(0x8B, 0x44, 0x03, 0x04);       // mov eax, [rbx + rax + 4]
  a.vmPushEax(); a.jmp('dispatch');
  a.label('lget_zero');
  a.b(0x31, 0xC0);
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_lset');
  a.vmPopEax();                      // eax = val
  a.vmPopEdx();                      // edx = idx / key
  a.vmPopEcx();                      // ecx = arr / tome
  a.b(0x89, 0x43, ST_TMP1);          // val
  a.b(0x89, 0x53, ST_TMP2);          // idx
  a.b(0x89, 0x4B, ST_TMP3);          // arr
  a.call('fn_is_tome');
  a.b(0x85, 0xC0);
  a.je('lset_list');
  a.b(0x8B, 0x4B, ST_TMP3);
  a.b(0x8B, 0x53, ST_TMP2);
  a.b(0x44, 0x8B, 0x43, ST_TMP1);    // r8d = val
  a.call('fn_tset');
  a.jmp('dispatch');
  a.label('lset_list');
  a.b(0x8B, 0x4B, ST_TMP3);
  a.b(0x8B, 0x53, ST_TMP2);
  a.b(0x8B, 0x43, ST_TMP1);
  a.b(0x81, 0xF9); a.u32(HEAP_BASE);
  a.jb('dispatch');
  a.b(0x44, 0x39, 0xE9);
  a.jae('dispatch');
  a.b(0x3B, 0x14, 0x0B);
  a.jae('dispatch');
  a.b(0x8D, 0x0C, 0x91);             // lea ecx, [rcx + rdx*4]
  a.b(0x89, 0x44, 0x0B, 0x04);       // mov [rbx + rcx + 4], eax
  a.jmp('dispatch');

  a.label('op_len');
  a.vmPopEcx();
  a.b(0x89, 0x4B, ST_TMP1);
  a.call('fn_is_tome');
  a.b(0x85, 0xC0);
  a.je('len_not_tome');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x8B, 0x44, 0x0B, 0x04);       // [rbx + rcx + 4] = tome count
  a.vmPushEax(); a.jmp('dispatch');
  a.label('len_not_tome');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.call('fn_textlen');
  a.b(0x85, 0xC0);
  a.jge('len_push');
  a.b(0x31, 0xC0);
  a.label('len_push');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_sget');
  a.vmPopEdx();                      // idx
  a.vmPopEcx();                      // str
  a.b(0x89, 0x53, ST_TMP1);
  a.call('fn_astext');
  a.b(0x8B, 0x53, ST_TMP1);
  a.b(0x3B, 0x14, 0x03);             // cmp edx, [rbx + rax]
  a.jae('sget_zero');
  a.b(0x01, 0xD0);                   // add eax, edx
  a.b(0x0F, 0xB6, 0x44, 0x03, 0x04); // movzx eax, byte [rbx + rax + 4]
  a.vmPushEax(); a.jmp('dispatch');
  a.label('sget_zero');
  a.b(0x31, 0xC0);
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_i2s');
  a.vmPopEcx();
  a.call('fn_i2s');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_chr');
  a.vmPopEax();
  a.b(0x89, 0x43, ST_TMP1);
  a.b(0xB9); a.u32(1);
  a.call('fn_alloc_str');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x88, 0x4C, 0x03, 0x04);       // mov [rbx + rax + 4], cl
  a.vmPushEax(); a.jmp('dispatch');

  // ── Tomes (`[MAGIC | count | cap | entriesPtr]` dynamically grown) ─────
  a.label('op_tnew');
  a.b(0x42, 0x0F, 0xB7, 0x0C, 0x36); // movzx ecx, word [rsi + r14]
  a.b(0x41, 0x83, 0xC6, 0x02);
  a.call('fn_tnew');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_tset');
  a.vmPopEax();                      // val
  a.vmPopEdx();                      // key
  // peek tome on stack (`[rbx + rdi - 4]`)
  a.b(0x8B, 0x4C, 0x3B, 0xFC);       // mov ecx, [rbx + rdi - 4]
  a.b(0x41, 0x89, 0xC0);             // mov r8d, eax
  a.call('fn_tset');
  a.jmp('dispatch');

  a.label('op_tget');
  a.vmPopEdx();
  a.vmPopEcx();
  a.call('fn_tget');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_thas');
  a.vmPopEdx();
  a.vmPopEcx();
  a.call('fn_tfind');
  a.b(0x85, 0xC0);
  a.b(0x0F, 0x9D, 0xC0);             // setge al
  a.b(0x0F, 0xB6, 0xC0);
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_tkeys');
  a.vmPopEcx();
  a.b(0x31, 0xD2);                   // which = 0
  a.call('fn_tcollect');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_tvals');
  a.vmPopEcx();
  a.b(0xBA); a.u32(4);               // which = 4
  a.call('fn_tcollect');
  a.vmPushEax(); a.jmp('dispatch');

  // ── String & Math Library Ops ──────────────────────────────────────────
  a.label('op_streq');
  a.vmPopEdx(); a.vmPopEcx();
  a.call('fn_streq');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_strcat');
  a.vmPopEdx(); a.vmPopEcx();
  a.b(0x89, 0x53, ST_TMP1);
  a.call('fn_astext');
  a.b(0x89, 0x43, ST_TMP2);
  a.b(0x8B, 0x4B, ST_TMP1);
  a.call('fn_astext');
  a.b(0x89, 0xC2);
  a.b(0x8B, 0x4B, ST_TMP2);
  a.call('fn_strcat');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_upper');
  a.vmPopEcx(); a.call('fn_astext');
  a.b(0x89, 0xC1); a.b(0xBA); a.u32(1);
  a.call('fn_case_fold');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_lower');
  a.vmPopEcx(); a.call('fn_astext');
  a.b(0x89, 0xC1); a.b(0x31, 0xD2);
  a.call('fn_case_fold');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_trim');
  a.vmPopEcx(); a.call('fn_astext');
  a.b(0x89, 0xC1);
  a.call('fn_trim');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_substr');
  a.vmPopEdx();                      // len
  a.vmPopEcx();                      // start
  a.b(0x89, 0x53, ST_TMP1);
  a.b(0x89, 0x4B, ST_TMP2);
  a.vmPopEcx();                      // str
  a.call('fn_astext');
  a.b(0x89, 0xC1);
  a.b(0x8B, 0x53, ST_TMP2);          // start
  a.b(0x44, 0x8B, 0x43, ST_TMP1);    // r8d = len
  a.call('fn_substr');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_find');
  a.vmPopEcx(); a.call('fn_astext'); a.b(0x89, 0x43, ST_TMP1); // needle
  a.vmPopEcx(); a.call('fn_astext');                           // hay
  a.b(0x89, 0xC1);
  a.b(0x8B, 0x53, ST_TMP1);
  a.call('fn_find');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_split');
  a.vmPopEcx(); a.call('fn_astext'); a.b(0x89, 0x43, ST_TMP1); // sep
  a.vmPopEcx(); a.call('fn_astext');                           // str
  a.b(0x89, 0xC1);
  a.b(0x8B, 0x53, ST_TMP1);
  a.call('fn_split');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_join');
  a.vmPopEcx(); a.call('fn_astext'); a.b(0x89, 0x43, ST_TMP1); // sep
  a.vmPopEcx();                                                // list
  a.b(0x8B, 0x53, ST_TMP1);
  a.call('fn_join');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_replace');
  a.vmPopEcx(); a.call('fn_astext'); a.b(0x89, 0x43, ST_TMP1); // newStr
  a.vmPopEcx(); a.call('fn_astext'); a.b(0x89, 0x43, ST_TMP2); // oldStr
  a.vmPopEcx(); a.call('fn_astext');                           // str
  a.b(0x89, 0xC1);
  a.b(0x8B, 0x53, ST_TMP2);
  a.b(0x44, 0x8B, 0x43, ST_TMP1);
  a.call('fn_replace');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_s2i');
  a.vmPopEcx(); a.call('fn_astext');
  a.b(0x89, 0xC1);
  a.call('fn_s2i');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_iabs');
  a.vmPopEax();
  a.b(0x3D, 0x00, 0x00, 0x00, 0x80);
  a.jne('iabs_norm');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0x7F);
  a.vmPushEax(); a.jmp('dispatch');
  a.label('iabs_norm');
  a.b(0x89, 0xC1);
  a.b(0xF7, 0xD9);                   // neg ecx
  a.b(0x85, 0xC0);
  a.b(0x0F, 0x48, 0xC1);             // cmovs eax, ecx
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_imin');
  a.vmPopEcx(); a.vmPopEax();
  a.b(0x39, 0xC8);
  a.b(0x0F, 0x4F, 0xC1);             // cmovg eax, ecx
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_imax');
  a.vmPopEcx(); a.vmPopEax();
  a.b(0x39, 0xC8);
  a.b(0x0F, 0x4C, 0xC1);             // cmovl eax, ecx
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_range');
  a.vmPopEcx();
  a.call('fn_range');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_sum');
  a.vmPopEcx();
  a.call('fn_sum');
  a.vmPushEax(); a.jmp('dispatch');

  // ── IEEE-754 f64 SSE2 Floating-Point ───────────────────────────────────
  a.label('op_push_f64');
  a.b(0xF2, 0x42, 0x0F, 0x10, 0x04, 0x36); // movsd xmm0, [rsi + r14] (0xF2 prefix MUST precede REX 0x42!)
  a.b(0x41, 0x83, 0xC6, 0x08);       // add r14d, 8
  a.call('fn_box_f64');
  a.vmPushEax(); a.jmp('dispatch');

  const emitBinF64 = (lbl, sseOp) => {
    a.label(lbl);
    a.vmPopEdx();                    // b ptr
    a.vmPopEcx();                    // a ptr
    a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B); // movsd xmm0, [rbx + rcx]
    a.b(0xF2, 0x0F, 0x10, 0x0C, 0x13); // movsd xmm1, [rbx + rdx]
    a.b(0xF2, 0x0F, sseOp, 0xC1);    // <op>sd xmm0, xmm1
    a.call('fn_box_f64');
    a.vmPushEax(); a.jmp('dispatch');
  };
  emitBinF64('op_fadd', 0x58);
  emitBinF64('op_fsub', 0x5C);
  emitBinF64('op_fmul', 0x59);
  emitBinF64('op_fdiv', 0x5E);

  a.label('op_flt');
  a.vmPopEdx(); a.vmPopEcx();
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x13); // xmm0 = b
  a.b(0xF2, 0x0F, 0x10, 0x0C, 0x0B); // xmm1 = a
  a.b(0x31, 0xC0);
  a.b(0x66, 0x0F, 0x2E, 0xC1);       // ucomisd xmm0, xmm1 (b > a)
  a.jp('flt_done');
  a.b(0x0F, 0x97, 0xC0);             // seta al
  a.label('flt_done');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_fgt');
  a.vmPopEdx(); a.vmPopEcx();
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B); // xmm0 = a
  a.b(0xF2, 0x0F, 0x10, 0x0C, 0x13); // xmm1 = b
  a.b(0x31, 0xC0);
  a.b(0x66, 0x0F, 0x2E, 0xC1);       // ucomisd xmm0, xmm1 (a > b)
  a.jp('fgt_done');
  a.b(0x0F, 0x97, 0xC0);             // seta al
  a.label('fgt_done');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_feq');
  a.vmPopEdx(); a.vmPopEcx();
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B);
  a.b(0xF2, 0x0F, 0x10, 0x0C, 0x13);
  a.b(0x31, 0xC0);
  a.b(0x66, 0x0F, 0x2E, 0xC1);
  a.jp('feq_done');
  a.b(0x0F, 0x94, 0xC0);             // sete al
  a.label('feq_done');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_i2f');
  a.vmPopEax();
  a.b(0x66, 0x0F, 0x57, 0xC0);       // xorpd xmm0, xmm0
  a.b(0xF2, 0x0F, 0x2A, 0xC0);       // cvtsi2sd xmm0, eax
  a.call('fn_box_f64');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_f2i');
  a.vmPopEcx();
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B); // movsd xmm0, [rbx + rcx]
  a.b(0x66, 0x0F, 0x2E, 0xC0);       // ucomisd xmm0, xmm0 (NaN check)
  a.jp('f2i_nan');
  a.b(0xF2, 0x48, 0x0F, 0x2C, 0xC0); // cvttsd2si rax, xmm0 (64-bit truncate, clamp to i32)
  a.b(0x48, 0xB9); a.u64(0x7fffffffn);
  a.b(0x48, 0x39, 0xC8);
  a.jle('f2i_chk_lo');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0x7F);
  a.vmPushEax(); a.jmp('dispatch');
  a.label('f2i_chk_lo');
  a.b(0x48, 0xB9); a.u64(0xffffffff80000000n);
  a.b(0x48, 0x39, 0xC8);
  a.jge('f2i_ok');
  a.b(0xB8, 0x00, 0x00, 0x00, 0x80);
  a.label('f2i_ok');
  a.vmPushEax(); a.jmp('dispatch');
  a.label('f2i_nan');
  a.b(0x31, 0xC0);
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_fneg');
  a.vmPopEcx();
  a.b(0x48, 0x8B, 0x04, 0x0B);       // mov rax, [rbx + rcx]
  a.b(0x48, 0xB9); a.u64(0x8000000000000000n);
  a.b(0x48, 0x31, 0xC8);             // xor rax, signbit
  a.b(0x66, 0x48, 0x0F, 0x6E, 0xC0); // movq xmm0, rax
  a.call('fn_box_f64');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_fabs');
  a.vmPopEcx();
  a.b(0x48, 0x8B, 0x04, 0x0B);
  a.b(0x48, 0xB9); a.u64(0x7fffffffffffffffn);
  a.b(0x48, 0x21, 0xC8);             // and rax, ~signbit
  a.b(0x66, 0x48, 0x0F, 0x6E, 0xC0);
  a.call('fn_box_f64');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_fsqrt');
  a.vmPopEcx();
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B);
  a.b(0xF2, 0x0F, 0x51, 0xC0);       // sqrtsd xmm0, xmm0
  a.call('fn_box_f64');
  a.vmPushEax(); a.jmp('dispatch');

  const emitRoundSd = (lbl, imm8) => {
    a.label(lbl);
    a.vmPopEcx();
    a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B);
    a.b(0x66, 0x0F, 0x3A, 0x0B, 0xC0, imm8); // roundsd xmm0, xmm0, imm8 (SSE4.1)
    a.call('fn_box_f64');
    a.vmPushEax(); a.jmp('dispatch');
  };
  emitRoundSd('op_fceil', 0x02);
  emitRoundSd('op_ffloor', 0x01);
  emitRoundSd('op_fround', 0x00);

  a.label('op_fbyte');
  a.vmPopEdx();                      // idx (0..7)
  a.vmPopEcx();                      // float box addr
  a.b(0x83, 0xE2, 0x07);             // and edx, 7
  a.b(0x01, 0xD1);                   // add ecx, edx
  a.b(0x0F, 0xB6, 0x04, 0x0B);       // movzx eax, byte [rbx + rcx]
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_say_f64');
  a.vmPopEcx();
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B);
  a.call('fn_f2s');
  a.b(0x89, 0xC1);
  a.call('fn_say_str_ln');
  a.jmp('dispatch');

  a.label('op_fmath');
  a.b(0x42, 0x0F, 0xB6, 0x0C, 0x36); // movzx ecx, byte [rsi + r14] (op)
  a.b(0x41, 0xFF, 0xC6);
  a.b(0x83, 0xF9, 0x05);
  a.je('op_fmath_pow');
  a.vmPopEdx();
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x13); // movsd xmm0, [rbx + rdx]
  a.call('fn_fmath_unary');
  a.call('fn_box_f64');
  a.vmPushEax(); a.jmp('dispatch');
  a.label('op_fmath_pow');
  a.vmPopEdx();                      // b
  a.vmPopEax();                      // a
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x03); // movsd xmm0, [rbx + rax]
  a.b(0xF2, 0x0F, 0x10, 0x0C, 0x13); // movsd xmm1, [rbx + rdx]
  a.call('fn_fmath_pow');
  a.call('fn_box_f64');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_s2f');
  a.vmPopEcx();
  a.call('fn_astext');
  a.b(0x89, 0xC1);
  a.call('fn_s2f');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_task');
  a.vmPopEdx();                      // val
  a.vmPopEcx();                      // op
  a.call('fn_task');
  a.jmp('dispatch');

  a.label('op_f2s');
  a.b(0x42, 0x0F, 0xB6, 0x0C, 0x36); // movzx ecx, byte [rsi + r14] (mode)
  a.b(0x41, 0xFF, 0xC6);
  // stack cell offset = sp - 4 - ((mode & 1) * 4)
  a.b(0x89, 0xCA);
  a.b(0x83, 0xE2, 0x01);
  a.b(0xC1, 0xE2, 0x02);
  a.b(0x83, 0xC2, 0x04);
  a.b(0x89, 0xF8);
  a.b(0x29, 0xD0);                   // eax = cell offset in RBX
  a.b(0x89, 0x43, ST_TMP1);          // save cell offset
  a.b(0x89, 0x4B, ST_TMP2);          // save mode
  a.b(0x8B, 0x0C, 0x03);             // ecx = current cell value
  a.b(0x8B, 0x53, ST_TMP2);          // edx = mode
  // Mode & 16: coerce to boxed float in place
  a.b(0xF6, 0xC2, 0x10);
  a.je('f2s_not16');
  a.b(0xF6, 0xC2, 0x02);
  a.jne('f2s_box_int');
  a.call('fn_is_f');
  a.b(0x85, 0xC0);
  a.jne('dispatch');
  a.b(0x8B, 0x43, ST_TMP1);
  a.b(0x8B, 0x0C, 0x03);
  a.label('f2s_box_int');
  a.b(0x66, 0x0F, 0x57, 0xC0);
  a.b(0xF2, 0x0F, 0x2A, 0xC1);
  a.call('fn_box_f64');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x89, 0x04, 0x0B);
  a.jmp('dispatch');
  a.label('f2s_not16');
  // Mode & 8: may be a boxed float
  a.b(0xF6, 0xC2, 0x08);
  a.je('f2s_not8');
  a.b(0x89, 0x4B, ST_TMP3);
  a.call('fn_is_f');
  a.b(0x85, 0xC0);
  a.je('f2s_8_notf');
  a.b(0x8B, 0x4B, ST_TMP3);
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B);
  a.call('fn_f2s');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x89, 0x04, 0x0B);
  a.jmp('dispatch');
  a.label('f2s_8_notf');
  a.b(0x8B, 0x4B, ST_TMP3);
  a.b(0x8B, 0x53, ST_TMP2);
  a.b(0xF6, 0xC2, 0x04);
  a.jne('f2s_chk4');
  a.call('fn_i2s');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x89, 0x04, 0x0B);
  a.jmp('dispatch');
  a.label('f2s_not8');
  a.label('f2s_chk4');
  a.b(0xF6, 0xC2, 0x04);
  a.je('f2s_plain');
  a.b(0x85, 0xC9);
  a.jne('f2s_4_nz');
  a.call('fn_i2s');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x89, 0x04, 0x0B);
  a.jmp('dispatch');
  a.label('f2s_4_nz');
  a.call('fn_astext');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x89, 0x04, 0x0B);
  a.jmp('dispatch');
  a.label('f2s_plain');
  a.b(0xF6, 0xC2, 0x02);
  a.je('f2s_from_box');
  a.call('fn_i2s');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x89, 0x04, 0x0B);
  a.jmp('dispatch');
  a.label('f2s_from_box');
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B);
  a.call('fn_f2s');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x89, 0x04, 0x0B);
  a.jmp('dispatch');

  // ── Runtime Host File I/O, CLI Args, Time & CSPRNG ─────────────────────
  a.label('op_readfile');
  a.vmPopEcx();
  a.call('fn_astext');
  a.b(0x89, 0xC1);
  a.call('fn_host_read_file');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_writefile');
  a.vmPopEcx(); a.call('fn_astext'); a.b(0x89, 0x43, ST_TMP1); // data
  a.vmPopEcx(); a.call('fn_astext');                           // path
  a.b(0x89, 0xC1);
  a.b(0x8B, 0x53, ST_TMP1);
  a.call('fn_host_write_file');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_http_get');
  a.vmPopEcx();
  a.call('fn_astext');
  a.b(0x89, 0xC1);
  a.call('fn_http_get');
  a.vmPushEax(); a.jmp('dispatch');

  a.label('op_randint');
  a.vmPopEcx();                      // limit
  a.call('fn_randint');
  a.vmPushEax(); a.jmp('dispatch');

  // ── Exceptions (`TRY` / `ENDTRY` / `THROW` / `THROW_AS`) ───────────────
  a.label('op_try');
  a.b(0x42, 0x0F, 0xBF, 0x04, 0x36); // movsx eax, word [rsi + r14]
  a.b(0x41, 0x83, 0xC6, 0x02);
  a.b(0x44, 0x01, 0xF0);             // add eax, r14d (handler_ip)
  a.b(0x8B, 0x4B, ST_HSP);
  a.b(0x89, 0x04, 0x0B);             // [hsp + 0] = handler_ip
  a.b(0x89, 0x7C, 0x0B, 0x04);       // [hsp + 4] = sp
  a.b(0x8B, 0x53, ST_FP);
  a.b(0x89, 0x54, 0x0B, 0x08);       // [hsp + 8] = fp
  a.b(0x8B, 0x53, ST_CSP);
  a.b(0x89, 0x54, 0x0B, 0x0C);       // [hsp + 12] = csp
  a.b(0x83, 0xC1, 0x10);
  a.b(0x89, 0x4B, ST_HSP);
  a.jmp('dispatch');

  a.label('op_endtry');
  a.b(0x8B, 0x4B, ST_HSP);
  a.b(0x81, 0xF9); a.u32(HSTACK_BASE);
  a.jbe('dispatch');
  a.b(0x83, 0xE9, 0x10);
  a.b(0x89, 0x4B, ST_HSP);
  a.jmp('dispatch');

  a.label('op_throw');
  a.b(0x31, 0xD2);                   // kind = 0
  a.jmp('throw_common');

  a.label('op_throw_as');
  a.b(0x42, 0x0F, 0xB6, 0x14, 0x36); // movzx edx, byte [rsi + r14]
  a.b(0x41, 0xFF, 0xC6);
  a.label('throw_common');
  a.vmPopEcx();                      // thrown value
  a.b(0x8B, 0x43, ST_HSP);
  a.b(0x3D); a.u32(HSTACK_BASE);
  a.jbe('uncaught_throw');
  a.b(0x83, 0xE8, 0x10);
  a.b(0x89, 0x43, ST_HSP);
  a.b(0x44, 0x8B, 0x34, 0x03);       // r14d = handler_ip
  a.b(0x8B, 0x7C, 0x03, 0x04);       // edi = sp
  a.b(0x8B, 0x54, 0x03, 0x08);
  a.b(0x89, 0x53, ST_FP);
  a.b(0x8B, 0x54, 0x03, 0x0C);
  a.b(0x89, 0x53, ST_CSP);
  a.b(0x89, 0xC8);
  a.vmPushEax();
  a.jmp('dispatch');

  a.label('uncaught_throw');
  // Print "uncaught: <msg>\n" to stdout (matching Linux native & sdev-native.mjs) and exit(1)
  a.b(0x89, 0x4B, ST_TMP1);
  a.b(0x89, 0x53, ST_TMP2);
  // Write "uncaught: " into SCRATCH2
  const uncaughtPrefix = 'uncaught: ';
  for (let i = 0; i < uncaughtPrefix.length; i++) {
    a.b(0xC6, 0x83); a.u32(SCRATCH2 + i); a.b(uncaughtPrefix.charCodeAt(i));
  }
  a.b(0x48, 0x8B, 0x4B, ST_STDOUT);
  a.b(0xBA); a.u32(SCRATCH2);
  a.b(0x41, 0xB8); a.u32(uncaughtPrefix.length);
  a.call('fn_write_handle');
  a.b(0x8B, 0x4B, ST_TMP1);
  a.b(0x8B, 0x53, ST_TMP2);
  a.b(0x83, 0xFA, 0x02);             // kind == 2 (float)?
  a.jne('uncaught_not_f');
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B);
  a.call('fn_f2s');
  a.b(0x89, 0xC1);
  a.jmp('uncaught_print');
  a.label('uncaught_not_f');
  a.call('fn_astext');
  a.b(0x89, 0xC1);
  a.label('uncaught_print');
  a.call('fn_say_str_ln');
  a.b(0xB9); a.u32(1);
  a.callIat('ExitProcess');

  // ── BITS (0xC8) Sub-Operations ─────────────────────────────────────────
  a.label('op_bits');
  a.b(0x42, 0x0F, 0xB6, 0x04, 0x36); // movzx eax, byte [rsi + r14] (what)
  a.b(0x41, 0xFF, 0xC6);
  a.vmPopEdx();                      // b
  a.vmPopEcx();                      // a
  a.b(0x41, 0x89, 0xC0);             // r8d = what
  a.call('fn_bits');
  a.vmPushEax(); a.jmp('dispatch');

  // =========================================================================
  // INTERNAL RUNTIME HELPER SUBROUTINES
  // =========================================================================

  // fn_alloc(ecx = size) -> eax = 4-byte-aligned offset in RBX
  a.label('fn_alloc');
  a.b(0x85, 0xC9);
  a.jge('alloc_pos');
  a.b(0x31, 0xC9);
  a.label('alloc_pos');
  a.b(0x41, 0x83, 0xC5, 0x03);       // add r13d, 3
  a.b(0x41, 0x83, 0xE5, 0xFC);       // and r13d, -4
  a.b(0x44, 0x89, 0xE8);             // mov eax, r13d
  a.b(0x83, 0xC1, 0x03);             // add ecx, 3
  a.b(0x83, 0xE1, 0xFC);             // and ecx, -4
  a.b(0x41, 0x01, 0xCD);             // add r13d, ecx
  a.ret();

  // fn_alloc_str(ecx = byteLen) -> eax = string blob offset `[u32 len | bytes]`
  a.label('fn_alloc_str');
  a.b(0x51);                         // push rcx (8B)
  a.b(0x83, 0xC1, 0x04);             // add ecx, 4
  a.call('fn_alloc');
  a.b(0x59);                         // pop rcx
  a.b(0x89, 0x0C, 0x03);             // mov [rbx + rax], ecx
  a.ret();

  // fn_box_f64(xmm0 = f64) -> eax = `2 mod 4` tagged float box offset (Section 54 invariant)
  a.label('fn_box_f64');
  a.b(0x41, 0x83, 0xC5, 0x03);       // add r13d, 3
  a.b(0x41, 0x83, 0xE5, 0xFC);       // and r13d, -4
  a.b(0x41, 0x83, 0xC5, 0x02);       // add r13d, 2   (addr & 3 == 2!)
  a.b(0x44, 0x89, 0xE8);             // mov eax, r13d
  a.b(0xF2, 0x0F, 0x11, 0x04, 0x03); // movsd [rbx + rax], xmm0
  a.b(0x41, 0x83, 0xC5, 0x08);       // add r13d, 8
  a.ret();

  // fn_is_f(ecx = candidate) -> eax = 1 if tagged float box else 0
  a.label('fn_is_f');
  a.b(0x31, 0xC0);
  a.b(0x89, 0xCA);
  a.b(0x83, 0xE2, 0x03);
  a.b(0x83, 0xFA, 0x02);
  a.jne('is_f_no');
  a.b(0x81, 0xF9); a.u32(HEAP_BASE);
  a.jb('is_f_no');
  a.b(0x44, 0x89, 0xEA);             // edx = hp
  a.b(0x83, 0xEA, 0x08);
  a.b(0x39, 0xD1);                   // cmp ecx, hp - 8
  a.ja('is_f_no');
  a.b(0xB8); a.u32(1);
  a.label('is_f_no');
  a.ret();

  // fn_is_tome(ecx = candidate) -> eax = 1 if valid 24-byte tome else 0
  a.label('fn_is_tome');
  a.b(0x31, 0xC0);
  a.b(0x81, 0xF9); a.u32(HEAP_BASE);
  a.jb('is_tome_no');
  a.b(0x44, 0x89, 0xEA);
  a.b(0x83, 0xEA, 0x18);
  a.b(0x39, 0xD1);
  a.ja('is_tome_no');
  a.b(0x81, 0x3C, 0x0B); a.u32(TOME_MAGIC);
  a.jne('is_tome_no');
  a.b(0xB8); a.u32(1);
  a.label('is_tome_no');
  a.ret();

  // fn_textlen(ecx = candidate) -> eax = byte length >= 0, or -1 if not a text
  a.label('fn_textlen');
  a.b(0x85, 0xC9);
  a.jne('tl_nz');
  a.b(0x31, 0xC0);
  a.ret();
  a.label('tl_nz');
  a.b(0x81, 0xF9); a.u32(HEAP_BASE);
  a.jb('tl_pool');
  a.b(0xF6, 0xC1, 0x03);             // heap text must be 4-byte aligned
  a.jne('tl_bad');
  a.b(0x44, 0x89, 0xEA);             // edx = hp
  a.jmp('tl_chk');
  a.label('tl_pool');
  a.b(0x81, 0xF9); a.u32(TEXT_BASE);
  a.jb('tl_bad');
  a.b(0xBA); a.u32(HSTACK_BASE);
  a.label('tl_chk');
  a.b(0x83, 0xEA, 0x04);
  a.b(0x39, 0xD1);                   // cmp ecx, end - 4
  a.ja('tl_bad');
  a.b(0x8B, 0x04, 0x0B);             // eax = [rbx + rcx] (len)
  a.b(0x29, 0xCA);                   // edx = (end - 4) - ecx
  a.b(0x39, 0xD0);                   // cmp eax, edx
  a.ja('tl_bad');
  a.ret();
  a.label('tl_bad');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0xFF);
  a.ret();

  // fn_i2s(ecx = signed i32) -> eax = string handle
  a.label('fn_i2s');
  a.b(0x41, 0x89, 0xC8);             // r8d = val
  a.b(0x45, 0x31, 0xC9);             // r9d = neg (0)
  a.b(0x45, 0x85, 0xC0);
  a.jge('i2s_pos');
  a.b(0x41, 0xF7, 0xD8);             // neg r8d (unsigned magnitude; works for INT32_MIN too!)
  a.b(0x41, 0xB9); a.u32(1);         // neg = 1
  a.label('i2s_pos');
  // Format backward starting at SCRATCH_BASE + 64
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE + 64); // r10d = write cursor
  a.b(0x44, 0x89, 0xC0);             // eax = magnitude
  a.b(0xB9); a.u32(10);              // ecx = 10
  a.label('i2s_loop');
  a.b(0x31, 0xD2);                   // xor edx, edx
  a.b(0xF7, 0xF1);                   // div ecx (unsigned!)
  a.b(0x80, 0xC2, 0x30);             // add dl, '0'
  a.b(0x41, 0xFF, 0xCA);             // dec r10d
  a.b(0x42, 0x88, 0x14, 0x13);       // mov [rbx + r10], dl
  a.b(0x85, 0xC0);
  a.jne('i2s_loop');
  a.b(0x45, 0x85, 0xC9);
  a.je('i2s_done_sign');
  a.b(0x41, 0xFF, 0xCA);
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2D); // '-'
  a.label('i2s_done_sign');
  // len = (SCRATCH_BASE + 64) - r10d
  a.b(0xB9); a.u32(SCRATCH_BASE + 64);
  a.b(0x44, 0x29, 0xD1);             // sub ecx, r10d
  a.b(0x41, 0x52);                   // push r10
  a.b(0x51);                         // push rcx
  a.call('fn_alloc_str');
  a.b(0x59);                         // pop rcx (len)
  a.b(0x41, 0x5A);                   // pop r10 (src off)
  a.b(0x8D, 0x50, 0x04);             // edx = dst off (eax + 4)
  a.label('i2s_cp');
  a.b(0x85, 0xC9);
  a.je('i2s_ret');
  a.b(0x46, 0x8A, 0x04, 0x13);       // mov r8b, [rbx + r10]
  a.b(0x44, 0x88, 0x04, 0x13);       // mov [rbx + rdx], r8b
  a.b(0x41, 0xFF, 0xC2);
  a.b(0xFF, 0xC2);
  a.b(0xFF, 0xC9);
  a.jmp('i2s_cp');
  a.label('i2s_ret');
  a.ret();

  // fn_is_text(ecx = val) -> eax = 1 if non-zero text handle else 0
  a.label('fn_is_text');
  a.b(0x85, 0xC9);
  a.jne('ist_nz');
  a.b(0x31, 0xC0);
  a.ret();
  a.label('ist_nz');
  a.call('fn_textlen');
  a.b(0x85, 0xC0);
  a.b(0x0F, 0x9D, 0xC0);             // setge al
  a.b(0x0F, 0xB6, 0xC0);
  a.ret();

  // fn_astext(ecx = val) -> eax = string handle (0 -> EMPTY_STR)
  a.label('fn_astext');
  a.b(0x85, 0xC9);
  a.jne('astext_nz');
  a.b(0xB8); a.u32(EMPTY_STR);
  a.ret();
  a.label('astext_nz');
  a.b(0x51);                         // push rcx
  a.call('fn_textlen');
  a.b(0x59);                         // pop rcx
  a.b(0x85, 0xC0);
  a.jl('astext_num');
  a.b(0x89, 0xC8);
  a.ret();
  a.label('astext_num');
  a.b(0x51);
  a.call('fn_is_f');
  a.b(0x59);
  a.b(0x85, 0xC0);
  a.je('astext_i32');
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B); // movsd xmm0, [rbx + rcx]
  a.jmp('fn_f2s');
  a.label('astext_i32');
  a.jmp('fn_i2s');

  // fn_f2s(xmm0 = f64) -> eax = string handle (exact IEEE-754 shortest round-trip)
  // Frame: sub rsp, 0x58 (8 + 88 = 96 -> RSP % 16 == 0)
  //   [rsp+0x20]: &dec   [rsp+0x28]: &sign
  //   [rsp+0x30]: absX   [rsp+0x38]: isNeg  [rsp+0x3C]: prec
  //   [rsp+0x40]: dec    [rsp+0x44]: sign   [rsp+0x48]: outEnd
  a.label('fn_f2s');
  a.b(0x48, 0x83, 0xEC, 0x58);
  // Check NaN
  a.b(0x66, 0x0F, 0x2E, 0xC0);       // ucomisd xmm0, xmm0
  a.jp('f2s_make_nan');
  // rdx = raw bits, rcx = abs(bits)
  a.b(0x66, 0x48, 0x0F, 0x7E, 0xC2); // movq rdx, xmm0
  a.b(0x48, 0xB9); a.u64(0x7fffffffffffffffn);
  a.b(0x48, 0x21, 0xD1);             // rcx = abs(bits)
  a.b(0x48, 0xB8); a.u64(0x7ff0000000000000n);
  a.b(0x48, 0x39, 0xC1);             // cmp abs(bits), +Inf
  a.je('f2s_make_inf');

  // Zero check (handles both +0.0 and -0.0 -> "0")
  a.b(0x48, 0x85, 0xC9);
  a.je('f2s_zero_val');

  // Save absX and isNeg
  a.b(0x48, 0x89, 0x4C, 0x24, 0x30); // [rsp+0x30] = absX bits
  a.b(0x31, 0xC0);
  a.b(0x48, 0x85, 0xD2);             // sign bit 63?
  a.jge('f2s_pos_sign');
  a.b(0xB8); a.u32(1);
  a.label('f2s_pos_sign');
  a.storeSp32(0x38, 0);              // isNeg = 0 or 1
  a.b(0xB8); a.u32(1);
  a.storeSp32(0x3C, 0);              // prec = 1

  // Shortest round-trip loop: prec = 1 .. 17
  a.label('f2s_try_prec');
  a.b(0x48, 0x8D, 0x44, 0x24, 0x40);
  a.b(0x48, 0x89, 0x44, 0x24, 0x20); // [rsp+0x20] = &dec
  a.b(0x48, 0x8D, 0x44, 0x24, 0x44);
  a.b(0x48, 0x89, 0x44, 0x24, 0x28); // [rsp+0x28] = &sign
  a.b(0x48, 0x8D, 0x8B); a.u32(SCRATCH_BASE + 256); // rcx = digits buf
  a.b(0xBA); a.u32(64);                             // rdx = 64
  a.b(0xF2, 0x0F, 0x10, 0x54, 0x24, 0x30);          // xmm2 = absX
  a.b(0x4C, 0x8B, 0x44, 0x24, 0x30);                // r8 = absX bits
  a.loadSp32(9, 0x3C);                              // r9d = prec
  a.callIat('_ecvt_s');

  // Trim trailing '0's from digits[0..prec-1]: r8d = count
  a.loadSp32(8, 0x3C);               // r8d = count = prec
  a.label('f2s_trim_d');
  a.b(0x41, 0x83, 0xF8, 1);
  a.jle('f2s_fmt');
  a.b(0x44, 0x8D, 0x48, 0xFF);       // r9d = count - 1
  a.b(0x41, 0x81, 0xC1); a.u32(SCRATCH_BASE + 256);
  a.b(0x42, 0x80, 0x3C, 0x0B, 0x30); // digits[count - 1] == '0'?
  a.jne('f2s_fmt');
  a.b(0x41, 0xFF, 0xC8);             // count--
  a.jmp('f2s_trim_d');

  // Format ECMAScript decimal at SCRATCH_BASE: r8d = count, r9d = point (dec), r10d = out cursor
  a.label('f2s_fmt');
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE);
  a.loadSp32(0, 0x38);               // isNeg?
  a.b(0x85, 0xC0);
  a.je('f2s_no_minus');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2D); // '-'
  a.b(0x41, 0xFF, 0xC2);
  a.label('f2s_no_minus');
  a.loadSp32(9, 0x40);               // r9d = point (signed i32)
  a.b(0x41, 0x83, 0xF9, 21);
  a.jg('f2s_sci');
  a.b(0x41, 0x83, 0xF9, 0xFB);       // -5
  a.jl('f2s_sci');

  // Fixed notation: check point <= 0 vs point > 0
  a.b(0x45, 0x85, 0xC9);
  a.jg('f2s_pos_pt');
  // -5 <= point <= 0: "0." + (-point)*'0' + digits[0..count-1]
  a.b(0x42, 0xC6, 0x04, 0x13, 0x30); a.b(0x41, 0xFF, 0xC2); // '0'
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2E); a.b(0x41, 0xFF, 0xC2); // '.'
  a.label('f2s_lead0_lp');
  a.b(0x45, 0x85, 0xC9);
  a.jge('f2s_cp_all_d');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x30); a.b(0x41, 0xFF, 0xC2);
  a.b(0x41, 0xFF, 0xC1);             // point++
  a.jmp('f2s_lead0_lp');
  a.label('f2s_cp_all_d');
  a.b(0x31, 0xC9);                   // ecx = i = 0
  a.label('f2s_cp_d_lp');
  a.b(0x44, 0x39, 0xC1);             // cmp ecx, r8d (count)
  a.jge('f2s_check_rt');
  a.b(0x8D, 0x81); a.u32(SCRATCH_BASE + 256);
  a.b(0x8A, 0x04, 0x03);
  a.b(0x42, 0x88, 0x04, 0x13);
  a.b(0x41, 0xFF, 0xC2);
  a.b(0xFF, 0xC1);
  a.jmp('f2s_cp_d_lp');

  // 1 <= point <= 21: for (i = 0; i < count || i < point; i++)
  a.label('f2s_pos_pt');
  a.b(0x31, 0xC9);                   // ecx = i = 0
  a.label('f2s_pos_lp');
  a.b(0x44, 0x39, 0xC1);             // i < count?
  a.jl('f2s_pos_body');
  a.b(0x44, 0x39, 0xC9);             // i < point?
  a.jge('f2s_check_rt');
  a.label('f2s_pos_body');
  a.b(0x44, 0x39, 0xC9);             // i == point?
  a.jne('f2s_pos_ch');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2E); a.b(0x41, 0xFF, 0xC2); // '.'
  a.label('f2s_pos_ch');
  a.b(0xB0, 0x30);                   // al = '0'
  a.b(0x44, 0x39, 0xC1);             // i < count?
  a.jge('f2s_pos_st');
  a.b(0x8D, 0x91); a.u32(SCRATCH_BASE + 256);
  a.b(0x8A, 0x04, 0x13);             // al = digits[i]
  a.label('f2s_pos_st');
  a.b(0x42, 0x88, 0x04, 0x13);
  a.b(0x41, 0xFF, 0xC2);
  a.b(0xFF, 0xC1);
  a.jmp('f2s_pos_lp');

  // Scientific notation: digits[0] + (count > 1 ? '.' + digits[1..count-1] : '') + 'e' + sign + exp
  a.label('f2s_sci');
  a.b(0x8A, 0x83); a.u32(SCRATCH_BASE + 256);
  a.b(0x42, 0x88, 0x04, 0x13); a.b(0x41, 0xFF, 0xC2); // digits[0]
  a.b(0x41, 0x83, 0xF8, 1);
  a.jle('f2s_sci_e');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2E); a.b(0x41, 0xFF, 0xC2); // '.'
  a.b(0xB9); a.u32(1);               // ecx = i = 1
  a.label('f2s_sci_dlp');
  a.b(0x44, 0x39, 0xC1);
  a.jge('f2s_sci_e');
  a.b(0x8D, 0x81); a.u32(SCRATCH_BASE + 256);
  a.b(0x8A, 0x04, 0x03);
  a.b(0x42, 0x88, 0x04, 0x13); a.b(0x41, 0xFF, 0xC2);
  a.b(0xFF, 0xC1);
  a.jmp('f2s_sci_dlp');
  a.label('f2s_sci_e');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x65); a.b(0x41, 0xFF, 0xC2); // 'e'
  a.b(0x44, 0x89, 0xC8);
  a.b(0xFF, 0xC8);                   // eax = exp = point - 1
  a.b(0x85, 0xC0);
  a.jge('f2s_exp_pos');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2D); a.b(0x41, 0xFF, 0xC2); // '-'
  a.b(0xF7, 0xD8);                   // neg eax
  a.jmp('f2s_exp_dig');
  a.label('f2s_exp_pos');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2B); a.b(0x41, 0xFF, 0xC2); // '+'
  a.label('f2s_exp_dig');
  a.b(0x41, 0xB8); a.u32(SCRATCH_BASE + 384);
  a.b(0xB9); a.u32(10);
  a.label('f2s_exp_lp');
  a.b(0x31, 0xD2);
  a.b(0xF7, 0xF1);                   // eax / 10, edx = rem
  a.b(0x80, 0xC2, 0x30);
  a.b(0x41, 0xFF, 0xC8);
  a.b(0x42, 0x88, 0x14, 0x03);
  a.b(0x85, 0xC0);
  a.jne('f2s_exp_lp');
  a.label('f2s_exp_cp');
  a.b(0x41, 0x81, 0xF8); a.u32(SCRATCH_BASE + 384);
  a.jae('f2s_check_rt');
  a.b(0x42, 0x8A, 0x04, 0x03);
  a.b(0x42, 0x88, 0x04, 0x13);
  a.b(0x41, 0xFF, 0xC0);
  a.b(0x41, 0xFF, 0xC2);
  a.jmp('f2s_exp_cp');

  // Null-terminate formatted string & check round-trip via strtod
  a.label('f2s_check_rt');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x00); // '\0'
  a.storeSp32(0x48, 10);             // save r10d (outEnd)
  a.loadSp32(0, 0x3C);               // prec == 17?
  a.b(0x83, 0xF8, 17);
  a.jae('f2s_rt_done');
  a.loadSp32(1, 0x38);               // rcx = isNeg (0 or 1)
  a.b(0x81, 0xC1); a.u32(SCRATCH_BASE);
  a.b(0x48, 0x01, 0xD9);             // rcx = rbx + SCRATCH_BASE + isNeg
  a.b(0x31, 0xD2);                   // rdx = NULL
  a.callIat('strtod');
  a.b(0x66, 0x0F, 0x2E, 0x44, 0x24, 0x30); // ucomisd xmm0, absX
  a.jp('f2s_next_prec');
  a.je('f2s_rt_done');
  a.label('f2s_next_prec');
  a.loadSp32(0, 0x3C);
  a.b(0xFF, 0xC0);
  a.storeSp32(0x3C, 0);
  a.jmp('f2s_try_prec');

  a.label('f2s_rt_done');
  a.loadSp32(10, 0x48);
  a.jmp('f2s_finish');

  a.label('f2s_zero_val');
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE);
  a.b(0x42, 0xC6, 0x04, 0x13, 0x30); // '0'
  a.b(0x41, 0xFF, 0xC2);
  a.jmp('f2s_finish');

  a.label('f2s_make_nan');
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE);
  for (const ch of 'NaN') { a.b(0x42, 0xC6, 0x04, 0x13, ch.charCodeAt(0), 0x41, 0xFF, 0xC2); }
  a.jmp('f2s_finish');

  a.label('f2s_make_inf');
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE);
  a.b(0x48, 0x85, 0xD2);
  a.jge('f2s_inf_p');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2D, 0x41, 0xFF, 0xC2);
  a.label('f2s_inf_p');
  for (const ch of 'Infinity') { a.b(0x42, 0xC6, 0x04, 0x13, ch.charCodeAt(0), 0x41, 0xFF, 0xC2); }

  a.label('f2s_finish');
  a.b(0x44, 0x89, 0xD1);             // ecx = r10d - SCRATCH_BASE
  a.b(0x81, 0xE9); a.u32(SCRATCH_BASE);
  a.storeSp32(0x48, 1);              // save len on aligned frame (never push!)
  a.call('fn_alloc_str');
  a.loadSp32(1, 0x48);               // ecx = len
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE);
  a.b(0x8D, 0x50, 0x04);
  a.label('f2s_out_cp');
  a.b(0x85, 0xC9);
  a.je('f2s_ret');
  a.b(0x46, 0x8A, 0x04, 0x13);
  a.b(0x44, 0x88, 0x04, 0x13);
  a.b(0x41, 0xFF, 0xC2);
  a.b(0xFF, 0xC2);
  a.b(0xFF, 0xC9);
  a.jmp('f2s_out_cp');
  a.label('f2s_ret');
  a.b(0x48, 0x83, 0xC4, 0x58);
  a.ret();

  // fn_write_handle(rcx = HANDLE, edx = vmBufOffset, r8d = len)
  // Entry via CALL: RSP % 16 == 8. sub rsp, 0x48 -> RSP % 16 == 0!
  a.label('fn_write_handle');
  a.b(0x48, 0x83, 0xEC, 0x48);
  a.b(0x45, 0x85, 0xC0);             // test r8d, r8d
  a.jle('wh_done');
  a.b(0x48, 0x8D, 0x14, 0x13);       // lea rdx, [rbx + rdx]
  a.b(0x4C, 0x8D, 0x4B, ST_BYTESIO); // lea r9, [rbx + ST_BYTESIO]
  a.b(0x48, 0xC7, 0x44, 0x24, 0x20, 0, 0, 0, 0); // [rsp + 0x20] = NULL
  a.callIat('WriteFile');
  a.label('wh_done');
  a.b(0x48, 0x83, 0xC4, 0x48);
  a.ret();

  // fn_say_str_ln(ecx = string blob handle)
  a.label('fn_say_str_ln');
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = [rbx + rcx] (len)
  a.b(0x8D, 0x51, 0x04);             // edx = ecx + 4
  a.b(0x48, 0x8B, 0x4B, ST_STDOUT);  // rcx = hStdout
  a.call('fn_write_handle');
  a.b(0x48, 0x8B, 0x4B, ST_STDOUT);
  a.b(0xBA); a.u32(ST_NEWLINE);
  a.b(0x41, 0xB8); a.u32(1);
  a.call('fn_write_handle');
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // fn_streq(ecx = a, edx = b) -> eax = 0 or 1
  a.label('fn_streq');
  a.b(0x39, 0xD1);
  a.jne('seq_diff_ptr');
  a.b(0xB8); a.u32(1);
  a.ret();
  a.label('seq_diff_ptr');
  a.b(0x51, 0x52);                   // push rcx; push rdx
  a.call('fn_textlen');
  a.b(0x41, 0x89, 0xC0);             // r8d = lenA
  a.b(0x8B, 0x0C, 0x24);             // mov ecx, [rsp] (b)
  a.b(0x41, 0x50);                   // push r8
  a.call('fn_textlen');              // eax = lenB
  a.b(0x41, 0x58);                   // pop r8
  a.b(0x5A, 0x59);                   // pop rdx; pop rcx
  a.b(0x45, 0x85, 0xC0);             // lenA < 0?
  a.jl('seq_no');
  a.b(0x44, 0x39, 0xC0);             // lenB == lenA?
  a.jne('seq_no');
  a.b(0x83, 0xC1, 0x04);
  a.b(0x83, 0xC2, 0x04);
  a.label('seq_lp');
  a.b(0x45, 0x85, 0xC0);
  a.je('seq_yes');
  a.b(0x8A, 0x04, 0x0B);             // al = [rbx + rcx]
  a.b(0x3A, 0x04, 0x13);             // cmp al, [rbx + rdx]
  a.jne('seq_no');
  a.b(0xFF, 0xC1, 0xFF, 0xC2);
  a.b(0x41, 0xFF, 0xC8);
  a.jmp('seq_lp');
  a.label('seq_yes');
  a.b(0xB8); a.u32(1);
  a.ret();
  a.label('seq_no');
  a.b(0x31, 0xC0);
  a.ret();

  // fn_strcat(ecx = strA, edx = strB) -> eax = new string handle
  a.label('fn_strcat');
  a.b(0x51, 0x52);                   // push rcx; push rdx
  a.b(0x8B, 0x04, 0x0B);             // eax = lenA
  a.b(0x03, 0x04, 0x13);             // add eax, lenB
  a.b(0x89, 0xC1);
  a.call('fn_alloc_str');            // eax = dst
  a.b(0x5A, 0x59);                   // pop rdx (B); pop rcx (A)
  a.b(0x44, 0x8D, 0x48, 0x04);       // r9d = dst + 4
  // Copy A
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = lenA
  a.b(0x83, 0xC1, 0x04);
  a.label('cat_a');
  a.b(0x45, 0x85, 0xC0);
  a.je('cat_b_init');
  a.b(0x44, 0x8A, 0x14, 0x0B);       // r10b = [rbx + rcx]
  a.b(0x46, 0x88, 0x14, 0x0B);       // [rbx + r9] = r10b
  a.b(0xFF, 0xC1, 0x41, 0xFF, 0xC1, 0x41, 0xFF, 0xC8);
  a.jmp('cat_a');
  a.label('cat_b_init');
  a.b(0x44, 0x8B, 0x04, 0x13);       // r8d = lenB
  a.b(0x83, 0xC2, 0x04);
  a.label('cat_b');
  a.b(0x45, 0x85, 0xC0);
  a.je('cat_ret');
  a.b(0x44, 0x8A, 0x14, 0x13);
  a.b(0x46, 0x88, 0x14, 0x0B);
  a.b(0xFF, 0xC2, 0x41, 0xFF, 0xC1, 0x41, 0xFF, 0xC8);
  a.jmp('cat_b');
  a.label('cat_ret');
  a.ret();

  // fn_substr(ecx = str, edx = start, r8d = len) -> eax = string handle
  a.label('fn_substr');
  a.b(0x44, 0x8B, 0x0C, 0x0B);       // r9d = strLen
  a.b(0x85, 0xD2);
  a.jge('sub_s_ok');
  a.b(0x31, 0xD2);
  a.label('sub_s_ok');
  a.b(0x44, 0x39, 0xCA);             // cmp edx, r9d
  a.jle('sub_s_ok2');
  a.b(0x44, 0x89, 0xCA);
  a.label('sub_s_ok2');
  a.b(0x45, 0x85, 0xC0);
  a.jge('sub_l_ok');
  a.b(0x45, 0x31, 0xC0);
  a.label('sub_l_ok');
  a.b(0x41, 0x29, 0xD1);             // sub r9d, edx (r9d = strLen - start)
  a.b(0x45, 0x39, 0xC8);             // cmp r8d, r9d
  a.jle('sub_l_ok2');
  a.b(0x45, 0x89, 0xC8);
  a.label('sub_l_ok2');
  a.b(0x8D, 0x54, 0x11, 0x04);       // edx = str + 4 + start
  a.b(0x52);                         // push rdx (src)
  a.b(0x41, 0x50);                   // push r8  (len)
  a.b(0x44, 0x89, 0xC1);             // ecx = len
  a.call('fn_alloc_str');
  a.b(0x41, 0x58);                   // pop r8 (len)
  a.b(0x5A);                         // pop rdx (src)
  a.b(0x8D, 0x48, 0x04);             // ecx = dst + 4
  a.label('sub_cp');
  a.b(0x45, 0x85, 0xC0);
  a.je('sub_ret');
  a.b(0x44, 0x8A, 0x0C, 0x13);
  a.b(0x44, 0x88, 0x0C, 0x0B);
  a.b(0xFF, 0xC2, 0xFF, 0xC1, 0x41, 0xFF, 0xC8);
  a.jmp('sub_cp');
  a.label('sub_ret');
  a.ret();

  // fn_find(ecx = hay, edx = needle) -> eax = index or -1
  a.label('fn_find');
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = hayLen
  a.b(0x44, 0x8B, 0x0C, 0x13);       // r9d = needleLen
  a.b(0x45, 0x85, 0xC9);
  a.jne('find_nonempty');
  a.b(0x31, 0xC0);
  a.ret();
  a.label('find_nonempty');
  a.b(0x41, 0x57);                   // push r15 (never touch rdi!)
  a.b(0x31, 0xC0);                   // eax = i = 0
  a.label('find_outer');
  a.b(0x46, 0x8D, 0x14, 0x08);       // r10d = i + needleLen
  a.b(0x45, 0x39, 0xC2);             // cmp r10d, hayLen
  a.jg('find_not');
  a.b(0x45, 0x31, 0xD2);             // r10d = j = 0
  a.label('find_inner');
  a.b(0x45, 0x39, 0xCA);             // cmp r10d, needleLen
  a.jge('find_hit');
  a.b(0x46, 0x8D, 0x1C, 0x10);       // r11d = i + j
  a.b(0x41, 0x01, 0xCB);             // r11d += hay
  a.b(0x46, 0x0F, 0xB6, 0x5C, 0x1B, 0x04); // movzx r11d, byte [rbx + r11 + 4]
  a.b(0x46, 0x8D, 0x3C, 0x12);       // lea r15d, [rdx + r10]
  a.b(0x46, 0x0F, 0xB6, 0x7C, 0x3B, 0x04); // movzx r15d, byte [rbx + r15 + 4]
  a.b(0x45, 0x39, 0xFB);             // cmp r11d, r15d
  a.jne('find_next_i');
  a.b(0x41, 0xFF, 0xC2);             // inc r10d
  a.jmp('find_inner');
  a.label('find_next_i');
  a.b(0xFF, 0xC0);                   // inc eax
  a.jmp('find_outer');
  a.label('find_hit');
  a.b(0x41, 0x5F);                   // pop r15
  a.ret();
  a.label('find_not');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0xFF); // mov eax, -1
  a.b(0x41, 0x5F);                   // pop r15
  a.ret();

  // fn_case_fold(ecx = str, edx = up) -> eax = new string (ASCII + 2-byte UTF-8)
  a.label('fn_case_fold');
  a.b(0x41, 0x57);                   // push r15
  a.b(0x41, 0x89, 0xD7);             // r15d = up
  a.b(0x51);                         // push rcx (str)
  a.b(0x8B, 0x0C, 0x0B);             // ecx = len(str)
  a.call('fn_alloc_str');            // eax = dst
  a.b(0x59);                         // pop rcx (str)
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = n
  a.b(0x45, 0x31, 0xC9);             // r9d = i = 0
  let cfSeq = 0;
  const emitCpRange = (lo, hi, delta, doneLbl) => {
    const skip = `cf_sk_${cfSeq++}`;
    a.b(0x81, 0xFA); a.u32(lo); a.jb(skip);
    a.b(0x81, 0xFA); a.u32(hi); a.ja(skip);
    a.b(0x81, 0xC2); a.i32(delta);   // add edx, delta
    a.jmp(doneLbl);
    a.label(skip);
  };
  const emitCpExact = (val, repl, doneLbl) => {
    const skip = `cf_sk_${cfSeq++}`;
    a.b(0x81, 0xFA); a.u32(val); a.jne(skip);
    a.b(0xBA); a.u32(repl);
    a.jmp(doneLbl);
    a.label(skip);
  };
  a.label('cf_loop');
  a.b(0x45, 0x39, 0xC1);             // cmp r9d, r8d
  a.jge('cf_done');
  a.b(0x46, 0x8D, 0x14, 0x09);       // r10d = str + i
  a.b(0x42, 0x0F, 0xB6, 0x54, 0x13, 0x04); // edx = byte [rbx + r10 + 4]
  a.b(0x81, 0xFA); a.u32(0xC2); a.jb('cf_ascii');
  a.b(0x81, 0xFA); a.u32(0xDF); a.ja('cf_ascii');
  a.b(0x45, 0x8D, 0x59, 0x01);       // r11d = i + 1
  a.b(0x45, 0x39, 0xC3);             // cmp r11d, n
  a.jge('cf_ascii');
  a.b(0x46, 0x0F, 0xB6, 0x5C, 0x13, 0x05); // r11d = c2
  a.b(0x50);
  a.b(0x44, 0x89, 0xD8);
  a.b(0x25); a.u32(0xC0);
  a.b(0x3D); a.u32(0x80);
  a.b(0x58);
  a.jne('cf_ascii');
  a.b(0x83, 0xE2, 0x1F);             // and edx, 0x1F
  a.b(0xC1, 0xE2, 0x06);             // shl edx, 6
  a.b(0x41, 0x83, 0xE3, 0x3F);       // and r11d, 0x3F
  a.b(0x44, 0x09, 0xDA);             // or edx, r11d (edx = cp)
  a.b(0x45, 0x85, 0xFF);
  a.je('cf_u8_low');
  emitCpRange(0xE0, 0xF6, -32, 'cf_u8_emit');
  emitCpRange(0xF8, 0xFE, -32, 'cf_u8_emit');
  emitCpRange(0x3B1, 0x3C1, -32, 'cf_u8_emit');
  emitCpRange(0x3C3, 0x3CB, -32, 'cf_u8_emit');
  emitCpExact(0x3C2, 0x3A3, 'cf_u8_emit');
  emitCpExact(0x3AC, 0x386, 'cf_u8_emit');
  emitCpRange(0x3AD, 0x3AF, -37, 'cf_u8_emit');
  emitCpExact(0x3CC, 0x38C, 'cf_u8_emit');
  emitCpRange(0x3CD, 0x3CE, -63, 'cf_u8_emit');
  emitCpRange(0x430, 0x44F, -32, 'cf_u8_emit');
  emitCpRange(0x450, 0x45F, -80, 'cf_u8_emit');
  a.jmp('cf_u8_emit');
  a.label('cf_u8_low');
  emitCpRange(0xC0, 0xD6, 32, 'cf_u8_emit');
  emitCpRange(0xD8, 0xDE, 32, 'cf_u8_emit');
  emitCpRange(0x391, 0x3A1, 32, 'cf_u8_emit');
  emitCpRange(0x3A3, 0x3AB, 32, 'cf_u8_emit');
  emitCpExact(0x386, 0x3AC, 'cf_u8_emit');
  emitCpRange(0x388, 0x38A, 37, 'cf_u8_emit');
  emitCpExact(0x38C, 0x3CC, 'cf_u8_emit');
  emitCpRange(0x38E, 0x38F, 63, 'cf_u8_emit');
  emitCpRange(0x410, 0x42F, 32, 'cf_u8_emit');
  emitCpRange(0x400, 0x40F, 80, 'cf_u8_emit');
  a.label('cf_u8_emit');
  a.b(0x46, 0x8D, 0x14, 0x08);       // r10d = dst + i
  a.b(0x41, 0x89, 0xD3);             // r11d = cp
  a.b(0x41, 0xC1, 0xEB, 0x06);       // shr r11d, 6
  a.b(0x41, 0x81, 0xCB); a.u32(0xC0);
  a.b(0x46, 0x88, 0x5C, 0x13, 0x04); // [rbx + dst + i + 4] = lead
  a.b(0x83, 0xE2, 0x3F);
  a.b(0x81, 0xCA); a.u32(0x80);
  a.b(0x42, 0x88, 0x54, 0x13, 0x05); // [rbx + dst + i + 5] = trail
  a.b(0x41, 0x83, 0xC1, 0x02);       // i += 2
  a.jmp('cf_loop');

  a.label('cf_ascii');
  a.b(0x45, 0x85, 0xFF);
  a.je('cf_asc_low');
  a.b(0x83, 0xFA, 97); a.jb('cf_asc_emit');
  a.b(0x83, 0xFA, 122); a.ja('cf_asc_emit');
  a.b(0x83, 0xEA, 32);
  a.jmp('cf_asc_emit');
  a.label('cf_asc_low');
  a.b(0x83, 0xFA, 65); a.jb('cf_asc_emit');
  a.b(0x83, 0xFA, 90); a.ja('cf_asc_emit');
  a.b(0x83, 0xC2, 32);
  a.label('cf_asc_emit');
  a.b(0x46, 0x8D, 0x14, 0x08);
  a.b(0x42, 0x88, 0x54, 0x13, 0x04);
  a.b(0x41, 0xFF, 0xC1);
  a.jmp('cf_loop');
  a.label('cf_done');
  a.b(0x41, 0x5F);                   // pop r15
  a.ret();

  // fn_trim(ecx = str) -> eax = trimmed string
  a.label('fn_trim');
  a.b(0x44, 0x8B, 0x0C, 0x0B);       // r9d = end = len(str)
  a.b(0x31, 0xD2);                   // edx = start = 0
  a.label('trim_l');
  a.b(0x44, 0x39, 0xCA);             // cmp edx, r9d
  a.jge('trim_r');
  a.b(0x44, 0x8D, 0x14, 0x11);       // r10d = str + start
  a.b(0x42, 0x0F, 0xB6, 0x44, 0x13, 0x04); // eax = byte [rbx + r10 + 4]
  a.b(0x83, 0xF8, 32); a.je('trim_l_adv');
  a.b(0x83, 0xF8, 9);  a.je('trim_l_adv');
  a.b(0x83, 0xF8, 10); a.je('trim_l_adv');
  a.b(0x83, 0xF8, 13); a.jne('trim_r');
  a.label('trim_l_adv');
  a.b(0xFF, 0xC2);
  a.jmp('trim_l');
  a.label('trim_r');
  a.b(0x44, 0x39, 0xCA);
  a.jge('trim_slice');
  a.b(0x46, 0x8D, 0x14, 0x09);       // r10d = str + end
  a.b(0x42, 0x0F, 0xB6, 0x44, 0x13, 0x03); // eax = byte [rbx + r10 + 3]
  a.b(0x83, 0xF8, 32); a.je('trim_r_dec');
  a.b(0x83, 0xF8, 9);  a.je('trim_r_dec');
  a.b(0x83, 0xF8, 10); a.je('trim_r_dec');
  a.b(0x83, 0xF8, 13); a.jne('trim_slice');
  a.label('trim_r_dec');
  a.b(0x41, 0xFF, 0xC9);             // dec r9d
  a.jmp('trim_r');
  a.label('trim_slice');
  a.b(0x45, 0x89, 0xC8);             // r8d = end
  a.b(0x41, 0x29, 0xD0);             // r8d -= start
  a.jmp('fn_substr');

  // fn_split(ecx = s, edx = sep) -> eax = list of strings
  a.label('fn_split');
  a.b(0x48, 0x83, 0xEC, 0x48);
  a.storeSp32(0x20, 1);              // s
  a.storeSp32(0x24, 2);              // sep
  a.b(0x8B, 0x04, 0x0B);
  a.storeSp32(0x28, 0);              // n = len(s)
  a.b(0x8B, 0x04, 0x13);
  a.storeSp32(0x2C, 0);              // sn = len(sep)
  a.b(0x85, 0xC0);
  a.jne('sp_nonempty');
  // Empty sep: split into single bytes
  a.loadSp32(1, 0x28);               // ecx = n
  a.b(0xC1, 0xE1, 0x02, 0x83, 0xC1, 0x04);       // 4 + n*4
  a.call('fn_alloc');
  a.storeSp32(0x30, 0);              // out
  a.loadSp32(1, 0x28);
  a.b(0x89, 0x0C, 0x03);             // [rbx + out] = n
  a.b(0x31, 0xC0);
  a.storeSp32(0x34, 0);              // i = 0
  a.label('sp_emp_lp');
  a.loadSp32(0, 0x34);
  a.loadSp32(1, 0x28);
  a.b(0x39, 0xC8);
  a.jge('sp_ret_out');
  a.loadSp32(1, 0x20);               // s
  a.b(0x89, 0xC2);                   // edx = i
  a.b(0x41, 0xB8); a.u32(1);         // r8d = 1
  a.call('fn_substr');
  a.loadSp32(1, 0x30);               // out
  a.loadSp32(2, 0x34);               // i
  a.b(0x8D, 0x0C, 0x91);             // out + i*4
  a.b(0x89, 0x44, 0x0B, 0x04);       // [rbx + out + 4 + i*4] = piece
  a.b(0xFF, 0xC2);
  a.storeSp32(0x34, 2);
  a.jmp('sp_emp_lp');

  a.label('sp_nonempty');
  // Pass 1: count pieces
  a.b(0xB8); a.u32(1);
  a.storeSp32(0x30, 0);              // count = 1
  a.b(0x31, 0xC0);
  a.storeSp32(0x34, 0);              // i = 0
  a.label('sp_p1');
  a.loadSp32(0, 0x34);               // i
  a.loadSp32(1, 0x2C);               // sn
  a.b(0x01, 0xC8);                   // i + sn
  a.loadSp32(2, 0x28);               // n
  a.b(0x39, 0xD0);                   // cmp i+sn, n
  a.jg('sp_p2_init');
  a.loadSp32(1, 0x20);               // s
  a.loadSp32(2, 0x34);               // i
  a.loadSp32(8, 0x2C);               // sn
  a.call('fn_substr');
  a.b(0x89, 0xC1);
  a.loadSp32(2, 0x24);               // sep
  a.call('fn_streq');
  a.b(0x85, 0xC0);
  a.je('sp_p1_step1');
  a.loadSp32(0, 0x30); a.b(0xFF, 0xC0); a.storeSp32(0x30, 0); // count++
  a.loadSp32(0, 0x34); a.loadSp32(1, 0x2C); a.b(0x01, 0xC8); a.storeSp32(0x34, 0); // i += sn
  a.jmp('sp_p1');
  a.label('sp_p1_step1');
  a.loadSp32(0, 0x34); a.b(0xFF, 0xC0); a.storeSp32(0x34, 0); // i++
  a.jmp('sp_p1');

  a.label('sp_p2_init');
  a.loadSp32(1, 0x30);               // count
  a.b(0xC1, 0xE1, 0x02, 0x83, 0xC1, 0x04);
  a.call('fn_alloc');
  a.loadSp32(1, 0x30);               // count
  a.b(0x89, 0x0C, 0x03);             // [rbx + out] = count
  a.storeSp32(0x30, 0);              // [rsp+0x30] = out
  a.b(0x31, 0xC0);
  a.storeSp32(0x34, 0);              // i = 0
  a.storeSp32(0x38, 0);              // start = 0
  a.storeSp32(0x3C, 0);              // hit = 0
  a.label('sp_p2');
  a.loadSp32(0, 0x34);
  a.loadSp32(1, 0x2C);
  a.b(0x01, 0xC8);
  a.loadSp32(2, 0x28);
  a.b(0x39, 0xD0);
  a.jg('sp_p2_tail');
  a.loadSp32(1, 0x20);
  a.loadSp32(2, 0x34);
  a.loadSp32(8, 0x2C);
  a.call('fn_substr');
  a.b(0x89, 0xC1);
  a.loadSp32(2, 0x24);
  a.call('fn_streq');
  a.b(0x85, 0xC0);
  a.je('sp_p2_step1');
  a.loadSp32(1, 0x20);               // s
  a.loadSp32(2, 0x38);               // start
  a.loadSp32(8, 0x34);               // i
  a.b(0x41, 0x29, 0xD0);             // r8d = i - start
  a.call('fn_substr');
  a.loadSp32(1, 0x30);               // out
  a.loadSp32(2, 0x3C);               // hit
  a.b(0x8D, 0x0C, 0x91);
  a.b(0x89, 0x44, 0x0B, 0x04);
  a.b(0xFF, 0xC2); a.storeSp32(0x3C, 2); // hit++
  a.loadSp32(0, 0x34); a.loadSp32(1, 0x2C); a.b(0x01, 0xC8);
  a.storeSp32(0x34, 0);              // i += sn
  a.storeSp32(0x38, 0);              // start = i
  a.jmp('sp_p2');
  a.label('sp_p2_step1');
  a.loadSp32(0, 0x34); a.b(0xFF, 0xC0); a.storeSp32(0x34, 0);
  a.jmp('sp_p2');
  a.label('sp_p2_tail');
  a.loadSp32(1, 0x20);               // s
  a.loadSp32(2, 0x38);               // start
  a.loadSp32(8, 0x28);               // n
  a.b(0x41, 0x29, 0xD0);             // n - start
  a.call('fn_substr');
  a.loadSp32(1, 0x30);
  a.loadSp32(2, 0x3C);
  a.b(0x8D, 0x0C, 0x91);
  a.b(0x89, 0x44, 0x0B, 0x04);
  a.label('sp_ret_out');
  a.loadSp32(0, 0x30);
  a.b(0x48, 0x83, 0xC4, 0x48);
  a.ret();

  // fn_join(ecx = list, edx = sep) -> eax = joined string
  a.label('fn_join');
  a.b(0x48, 0x83, 0xEC, 0x48);
  a.storeSp32(0x20, 1);              // list
  a.storeSp32(0x24, 2);              // sep
  a.b(0x81, 0xF9); a.u32(HEAP_BASE); a.jb('jn_empty');
  a.b(0xF6, 0xC1, 0x03); a.jne('jn_empty');
  a.b(0x44, 0x89, 0xEA); a.b(0x83, 0xEA, 0x04);
  a.b(0x39, 0xD1); a.ja('jn_empty');
  a.b(0x8B, 0x04, 0x0B);             // n = [rbx + list]
  a.b(0x85, 0xC0); a.jle('jn_empty');
  a.storeSp32(0x28, 0);              // n
  a.b(0x8B, 0x4C, 0x0B, 0x04);       // list[0]
  a.call('fn_astext');
  a.storeSp32(0x2C, 0);              // acc
  a.b(0xB8); a.u32(1);
  a.storeSp32(0x30, 0);              // i = 1
  a.label('jn_lp');
  a.loadSp32(0, 0x30);
  a.loadSp32(1, 0x28);
  a.b(0x39, 0xC8);
  a.jge('jn_done');
  a.loadSp32(1, 0x2C);               // acc
  a.loadSp32(2, 0x24);               // sep
  a.call('fn_strcat');
  a.storeSp32(0x2C, 0);
  a.loadSp32(1, 0x20);               // list
  a.loadSp32(2, 0x30);               // i
  a.b(0x8D, 0x0C, 0x91);
  a.b(0x8B, 0x4C, 0x0B, 0x04);       // ecx = list[i]
  a.call('fn_astext');
  a.b(0x89, 0xC2);                   // edx = elemStr
  a.loadSp32(1, 0x2C);               // ecx = acc
  a.call('fn_strcat');
  a.storeSp32(0x2C, 0);
  a.loadSp32(0, 0x30); a.b(0xFF, 0xC0); a.storeSp32(0x30, 0);
  a.jmp('jn_lp');
  a.label('jn_done');
  a.loadSp32(0, 0x2C);
  a.b(0x48, 0x83, 0xC4, 0x48);
  a.ret();
  a.label('jn_empty');
  a.b(0x31, 0xC9);
  a.call('fn_alloc_str');
  a.b(0x48, 0x83, 0xC4, 0x48);
  a.ret();

  // fn_replace(ecx = s, edx = oldStr, r8d = newStr) -> eax = replaced string
  a.label('fn_replace');
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.b(0x8B, 0x04, 0x13);             // len(oldStr)
  a.b(0x85, 0xC0);
  a.jne('rep_go');
  a.b(0x89, 0xC8);
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();
  a.label('rep_go');
  a.storeSp32(0x10, 8);              // save newStr
  a.call('fn_split');                // eax = split(s, oldStr)
  a.b(0x89, 0xC1);                   // ecx = parts
  a.loadSp32(2, 0x10);               // edx = newStr
  a.call('fn_join');
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // fn_s2i(ecx = str) -> eax = signed i32 (skips leading space, stops at '.'/'e'/non-digit)
  a.label('fn_s2i');
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = n
  a.b(0x45, 0x31, 0xC9);             // r9d = i = 0
  a.label('s2i_ws');
  a.b(0x45, 0x39, 0xC1);
  a.jge('s2i_zero');
  a.b(0x46, 0x8D, 0x14, 0x09);
  a.b(0x42, 0x0F, 0xB6, 0x54, 0x13, 0x04); // edx = byte
  a.b(0x83, 0xFA, 32); a.je('s2i_ws_adv');
  a.b(0x83, 0xFA, 9);  a.je('s2i_ws_adv');
  a.b(0x83, 0xFA, 10); a.je('s2i_ws_adv');
  a.b(0x83, 0xFA, 13); a.jne('s2i_sign');
  a.label('s2i_ws_adv');
  a.b(0x41, 0xFF, 0xC1);
  a.jmp('s2i_ws');
  a.label('s2i_sign');
  a.b(0x45, 0x31, 0xDB);             // r11d = neg = 0
  a.b(0x83, 0xFA, 0x2D);             // '-'
  a.jne('s2i_chk_plus');
  a.b(0x41, 0xBB); a.u32(1);
  a.b(0x41, 0xFF, 0xC1);
  a.jmp('s2i_digits_init');
  a.label('s2i_chk_plus');
  a.b(0x83, 0xFA, 0x2B);             // '+'
  a.jne('s2i_digits_init');
  a.b(0x41, 0xFF, 0xC1);
  a.label('s2i_digits_init');
  a.b(0x31, 0xC0);                   // eax = acc = 0
  a.label('s2i_dig');
  a.b(0x45, 0x39, 0xC1);
  a.jge('s2i_apply_sign');
  a.b(0x46, 0x8D, 0x14, 0x09);
  a.b(0x42, 0x0F, 0xB6, 0x54, 0x13, 0x04);
  a.b(0x83, 0xFA, 0x30); a.jb('s2i_apply_sign');
  a.b(0x83, 0xFA, 0x39); a.ja('s2i_apply_sign');
  a.b(0x83, 0xEA, 0x30);
  a.b(0x6B, 0xC0, 0x0A);             // imul eax, eax, 10
  a.b(0x01, 0xD0);                   // add eax, edx
  a.b(0x41, 0xFF, 0xC1);
  a.jmp('s2i_dig');
  a.label('s2i_apply_sign');
  a.b(0x45, 0x85, 0xDB);
  a.je('s2i_ret');
  a.b(0xF7, 0xD8);                   // neg eax
  a.label('s2i_ret');
  a.ret();
  a.label('s2i_zero');
  a.b(0x31, 0xC0);
  a.ret();

  // fn_range(ecx = n) -> eax = [n | 0, 1, ..., n-1]
  a.label('fn_range');
  a.b(0x85, 0xC9);
  a.jge('rng_ok');
  a.b(0x31, 0xC9);
  a.label('rng_ok');
  a.b(0x51);                         // push rcx (n)
  a.b(0xC1, 0xE1, 0x02, 0x83, 0xC1, 0x04);       // 4 + n*4
  a.call('fn_alloc');
  a.b(0x59);                         // pop rcx (n)
  a.b(0x89, 0x0C, 0x03);             // [rbx + out] = n
  a.b(0x31, 0xD2);                   // edx = i = 0
  a.label('rng_lp');
  a.b(0x39, 0xCA);
  a.jge('rng_ret');
  a.b(0x44, 0x8D, 0x04, 0x90);       // r8d = out + i*4
  a.b(0x42, 0x89, 0x54, 0x03, 0x04); // [rbx + out + 4 + i*4] = i
  a.b(0xFF, 0xC2);
  a.jmp('rng_lp');
  a.label('rng_ret');
  a.ret();

  // fn_sum(ecx = list) -> eax = i32 sum
  a.label('fn_sum');
  a.b(0x31, 0xC0);
  a.b(0x81, 0xF9); a.u32(HEAP_BASE); a.jb('sum_ret');
  a.b(0xF6, 0xC1, 0x03); a.jne('sum_ret');
  a.b(0x44, 0x89, 0xEA); a.b(0x83, 0xEA, 0x04);
  a.b(0x39, 0xD1); a.ja('sum_ret');
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = n
  a.b(0x31, 0xD2);                   // edx = i = 0
  a.label('sum_lp');
  a.b(0x44, 0x39, 0xC2);
  a.jge('sum_ret');
  a.b(0x44, 0x8D, 0x0C, 0x91);       // r9d = list + i*4
  a.b(0x42, 0x03, 0x44, 0x0B, 0x04); // add eax, [rbx + r9 + 4]
  a.b(0xFF, 0xC2);
  a.jmp('sum_lp');
  a.label('sum_ret');
  a.ret();

  // ── Tome Subroutines (`[0: TOME_MAGIC | 4: count | 8: cap | 12: entriesPtr | 16: 0 | 20: 0]`) ──
  // fn_tnew(ecx = cap) -> eax = tome ptr
  a.label('fn_tnew');
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.b(0x83, 0xF9, 0x04);
  a.jge('tnew_cap_ok');
  a.b(0xB9); a.u32(4);
  a.label('tnew_cap_ok');
  a.storeSp32(0x10, 1);              // cap
  a.b(0xB9); a.u32(24);
  a.call('fn_alloc');
  a.storeSp32(0x14, 0);              // t
  a.loadSp32(1, 0x10);               // cap
  a.b(0xC1, 0xE1, 0x03);             // cap * 8
  a.call('fn_alloc');                // eax = entriesPtr
  a.loadSp32(1, 0x14);               // ecx = t
  a.loadSp32(2, 0x10);               // edx = cap
  a.b(0xC7, 0x04, 0x0B); a.u32(TOME_MAGIC);
  a.b(0xC7, 0x44, 0x0B, 0x04); a.u32(0);
  a.b(0x89, 0x54, 0x0B, 0x08);       // cap
  a.b(0x89, 0x44, 0x0B, 0x0C);       // entriesPtr
  a.b(0xC7, 0x44, 0x0B, 0x10); a.u32(0);
  a.b(0xC7, 0x44, 0x0B, 0x14); a.u32(0);
  a.b(0x89, 0xC8);
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // fn_tfind(ecx = t, edx = key) -> eax = index or -1
  a.label('fn_tfind');
  a.b(0x48, 0x83, 0xEC, 0x38);
  a.storeSp32(0x10, 1);              // t
  a.storeSp32(0x14, 2);              // key
  a.call('fn_is_tome');
  a.b(0x85, 0xC0);
  a.je('tf_not');
  a.loadSp32(1, 0x14);
  a.call('fn_astext');
  a.storeSp32(0x14, 0);              // keyStr
  a.loadSp32(1, 0x10);               // t
  a.b(0x8B, 0x44, 0x0B, 0x04);       // count
  a.storeSp32(0x18, 0);
  a.b(0x8B, 0x44, 0x0B, 0x0C);       // entriesPtr
  a.storeSp32(0x1C, 0);
  a.b(0x31, 0xC0);
  a.storeSp32(0x20, 0);              // i = 0
  a.label('tf_lp');
  a.loadSp32(0, 0x20);
  a.loadSp32(1, 0x18);
  a.b(0x39, 0xC8);
  a.jge('tf_not');
  a.loadSp32(1, 0x1C);               // entries
  a.b(0x8D, 0x0C, 0xC1);             // entries + i*8
  a.b(0x8B, 0x0C, 0x0B);             // ecx = entryKey
  a.loadSp32(2, 0x14);               // edx = keyStr
  a.call('fn_streq');
  a.b(0x85, 0xC0);
  a.jne('tf_hit');
  a.loadSp32(0, 0x20); a.b(0xFF, 0xC0); a.storeSp32(0x20, 0);
  a.jmp('tf_lp');
  a.label('tf_hit');
  a.loadSp32(0, 0x20);
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();
  a.label('tf_not');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0xFF);
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();

  // fn_tget(ecx = t, edx = key) -> eax = val or 0
  a.label('fn_tget');
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.storeSp32(0x10, 1);
  a.call('fn_tfind');
  a.b(0x85, 0xC0);
  a.jl('tg_zero');
  a.loadSp32(1, 0x10);
  a.b(0x8B, 0x4C, 0x0B, 0x0C);       // entries
  a.b(0x8D, 0x0C, 0xC1);             // entries + idx*8
  a.b(0x8B, 0x44, 0x0B, 0x04);       // [rbx + entries + idx*8 + 4]
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();
  a.label('tg_zero');
  a.b(0x31, 0xC0);
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // fn_tset(ecx = t, edx = key, r8d = val)
  a.label('fn_tset');
  a.b(0x48, 0x83, 0xEC, 0x38);
  a.storeSp32(0x10, 1);              // t
  a.storeSp32(0x14, 2);              // key
  a.storeSp32(0x18, 8);              // val
  a.call('fn_is_tome');
  a.b(0x85, 0xC0);
  a.je('ts_done');
  a.loadSp32(1, 0x14);
  a.call('fn_astext');
  a.storeSp32(0x14, 0);              // keyStr
  a.b(0x89, 0xC2);
  a.loadSp32(1, 0x10);
  a.call('fn_tfind');
  a.b(0x85, 0xC0);
  a.jl('ts_insert');
  // Update existing entry
  a.loadSp32(1, 0x10);
  a.b(0x8B, 0x4C, 0x0B, 0x0C);       // entries
  a.b(0x8D, 0x0C, 0xC1);
  a.loadSp32(0, 0x18);               // val
  a.b(0x89, 0x44, 0x0B, 0x04);
  a.jmp('ts_done');
  a.label('ts_insert');
  a.loadSp32(1, 0x10);               // t
  a.b(0x8B, 0x44, 0x0B, 0x04);       // eax = count
  a.b(0x8B, 0x54, 0x0B, 0x08);       // edx = cap
  a.b(0x39, 0xD0);                   // count < cap?
  a.jl('ts_write');
  // Grow entries * 2
  a.b(0x01, 0xD2);                   // edx = newCap = cap * 2
  a.storeSp32(0x1C, 2);              // save newCap
  a.b(0x8D, 0x0C, 0xD5, 0, 0, 0, 0); // ecx = newCap * 8
  a.call('fn_alloc');                // eax = newEntries
  a.loadSp32(1, 0x10);               // ecx = t
  a.b(0x8B, 0x54, 0x0B, 0x0C);       // edx = oldEntries
  a.b(0x44, 0x8B, 0x44, 0x0B, 0x04); // r8d = count
  a.b(0x41, 0x01, 0xC0);             // r8d = count * 2 dwords
  a.b(0x41, 0x89, 0xC1);             // r9d = dst cursor = newEntries
  a.label('ts_grow_cp');
  a.b(0x45, 0x85, 0xC0);
  a.je('ts_grow_done');
  a.b(0x44, 0x8B, 0x14, 0x13);       // r10d = [rbx + rdx]
  a.b(0x46, 0x89, 0x14, 0x0B);       // [rbx + r9] = r10d
  a.b(0x83, 0xC2, 0x04);
  a.b(0x41, 0x83, 0xC1, 0x04);
  a.b(0x41, 0xFF, 0xC8);
  a.jmp('ts_grow_cp');
  a.label('ts_grow_done');
  a.loadSp32(2, 0x1C);               // newCap
  a.b(0x89, 0x54, 0x0B, 0x08);       // t.cap = newCap
  a.b(0x89, 0x44, 0x0B, 0x0C);       // t.entries = newEntries
  a.label('ts_write');
  a.loadSp32(1, 0x10);               // ecx = t
  a.b(0x8B, 0x44, 0x0B, 0x04);       // eax = count
  a.b(0x8B, 0x54, 0x0B, 0x0C);       // edx = entries
  a.b(0x8D, 0x14, 0xC2);             // entries + count*8
  a.loadSp32(8, 0x14);               // keyStr
  a.b(0x44, 0x89, 0x04, 0x13);
  a.loadSp32(8, 0x18);               // val
  a.b(0x44, 0x89, 0x44, 0x13, 0x04);
  a.b(0xFF, 0xC0);
  a.b(0x89, 0x44, 0x0B, 0x04);       // t.count = count + 1
  a.label('ts_done');
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();

  // fn_tcollect(ecx = t, edx = which) -> eax = list of keys (0) or vals (4)
  a.label('fn_tcollect');
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.storeSp32(0x10, 1);
  a.storeSp32(0x14, 2);
  a.call('fn_is_tome');
  a.b(0x85, 0xC0);
  a.jne('tc_ok');
  a.b(0xB9); a.u32(4);
  a.call('fn_alloc');
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();
  a.label('tc_ok');
  a.loadSp32(1, 0x10);
  a.b(0x8B, 0x4C, 0x0B, 0x04);       // ecx = count
  a.storeSp32(0x18, 1);
  a.b(0xC1, 0xE1, 0x02, 0x83, 0xC1, 0x04);       // 4 + count*4
  a.call('fn_alloc');                // eax = out
  a.loadSp32(1, 0x18);               // count
  a.b(0x89, 0x0C, 0x03);             // [rbx + out] = count
  a.loadSp32(2, 0x10);               // t
  a.b(0x8B, 0x54, 0x13, 0x0C);       // edx = entries
  a.loadSp32(8, 0x14);               // r8d = which
  a.b(0x44, 0x01, 0xC2);             // edx = entries + which
  a.b(0x45, 0x31, 0xC9);             // r9d = i = 0
  a.label('tc_lp');
  a.b(0x44, 0x39, 0xC9);
  a.jge('tc_ret');
  a.b(0x46, 0x8D, 0x14, 0xCA);       // r10d = entries + which + i*8
  a.b(0x46, 0x8B, 0x1C, 0x13);       // r11d = [rbx + r10]
  a.b(0x46, 0x8D, 0x14, 0x88);       // r10d = out + i*4
  a.b(0x46, 0x89, 0x5C, 0x13, 0x04); // [rbx + out + 4 + i*4] = r11d
  a.b(0x41, 0xFF, 0xC1);
  a.jmp('tc_lp');
  a.label('tc_ret');
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // ── OS CSPRNG (`BCryptGenRandom`) & Runtime Host File / Channel I/O ───
  // fn_randint(ecx = limit) -> eax = uniform-ish CSPRNG int in [0, limit)
  a.label('fn_randint');
  a.b(0x85, 0xC9);
  a.jg('ri_pos');
  a.b(0x31, 0xC0);
  a.ret();
  a.label('ri_pos');
  a.b(0x48, 0x83, 0xEC, 0x48);       // RSP % 16 == 0!
  a.storeSp32(0x38, 1);              // save limit
  a.b(0x31, 0xC9);                   // hAlgorithm = NULL
  a.b(0x48, 0x8D, 0x53, ST_RNGBUF);  // pbBuffer = rbx + ST_RNGBUF
  a.b(0x41, 0xB8); a.u32(4);         // cbBuffer = 4
  a.b(0x41, 0xB9); a.u32(2);         // BCRYPT_USE_SYSTEM_PREFERRED_RNG = 2
  a.callIat('BCryptGenRandom');
  a.b(0x8B, 0x43, ST_RNGBUF);
  a.b(0x25, 0xFF, 0xFF, 0xFF, 0x7F); // clear sign bit
  a.b(0x31, 0xD2);
  a.loadSp32(1, 0x38);
  a.b(0xF7, 0xF1);                   // div limit -> edx = remainder
  a.b(0x89, 0xD0);
  a.b(0x48, 0x83, 0xC4, 0x48);
  a.ret();

  // Helper to check if string handle in ECX equals or starts with an ASCII literal
  let litSeq = 0;
  const emitCheckStr = (lit, exact, matchLbl) => {
    const miss = `str_miss_${litSeq++}`;
    a.b(0x8B, 0x04, 0x0B);           // eax = [rbx + rcx] (len)
    a.b(0x3D); a.u32(lit.length);
    if (exact) a.jne(miss); else a.jb(miss);
    for (let i = 0; i < lit.length; i++) {
      a.b(0x80, 0x7C, 0x0B, 4 + i, lit.charCodeAt(i)); // cmp byte [rbx + rcx + 4 + i], ch
      a.jne(miss);
    }
    a.jmp(matchLbl);
    a.label(miss);
  };

  // fn_alloc_from_scratch(ecx = byteLen) -> copies [SCRATCH_BASE .. +byteLen) into a new string
  a.label('fn_alloc_from_scratch');
  a.b(0x51);
  a.call('fn_alloc_str');
  a.b(0x59);
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE);
  a.b(0x8D, 0x50, 0x04);
  a.label('afs_cp');
  a.b(0x85, 0xC9);
  a.je('afs_ret');
  a.b(0x46, 0x8A, 0x04, 0x13);
  a.b(0x44, 0x88, 0x04, 0x13);
  a.b(0x41, 0xFF, 0xC2);
  a.b(0xFF, 0xC2);
  a.b(0xFF, 0xC9);
  a.jmp('afs_cp');
  a.label('afs_ret');
  a.ret();

  // fn_copy_cstr_scratch(ecx = strHandle) -> copies up to 4095 bytes to RBX + SCRATCH_BASE + '\0'
  a.label('fn_copy_cstr_scratch');
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = len
  a.b(0x41, 0x81, 0xF8); a.u32(4095);
  a.jbe('ccs_ok');
  a.b(0x41, 0xB8); a.u32(4095);
  a.label('ccs_ok');
  a.b(0x83, 0xC1, 0x04);             // src = str + 4
  a.b(0xBA); a.u32(SCRATCH_BASE);    // dst = SCRATCH_BASE
  a.label('ccs_lp');
  a.b(0x45, 0x85, 0xC0);
  a.je('ccs_nul');
  a.b(0x44, 0x8A, 0x0C, 0x0B);
  a.b(0x44, 0x88, 0x0C, 0x13);
  a.b(0xFF, 0xC1, 0xFF, 0xC2, 0x41, 0xFF, 0xC8);
  a.jmp('ccs_lp');
  a.label('ccs_nul');
  a.b(0xC6, 0x04, 0x13, 0x00);       // NUL terminator
  a.ret();

  // fn_host_read_file(ecx = pathStr) -> eax = string blob handle
  a.label('fn_host_read_file');
  a.b(0x48, 0x83, 0xEC, 0x68);       // 104B -> RSP % 16 == 0!
  a.storeSp32(0x38, 1);              // pathStr

  emitCheckStr('sdev:args', true, 'hrf_args');
  emitCheckStr('sdev:cwd', true, 'hrf_cwd');
  emitCheckStr('sdev:time', true, 'hrf_time');
  emitCheckStr('sdev:stdin', true, 'hrf_stdin');
  emitCheckStr('sdev:in', true, 'hrf_stdin');
  emitCheckStr('sdev:random:', false, 'hrf_random');
  emitCheckStr('sdev:net:k', true, 'hrf_net_k');
  emitCheckStr('sdev:net:n', true, 'hrf_net_n');
  emitCheckStr('sdev:net:w', false, 'hrf_net_w');
  emitCheckStr('sdev:', false, 'hrf_empty');

  // Disk file read via CreateFileA / GetFileSize / ReadFile / CloseHandle
  a.call('fn_copy_cstr_scratch');
  a.b(0x48, 0x8D, 0x8B); a.u32(SCRATCH_BASE); // rcx = lpFileName
  a.b(0xBA); a.u32(0x80000000);               // edx = GENERIC_READ
  a.b(0x41, 0xB8); a.u32(3);                  // r8d = FILE_SHARE_READ|WRITE
  a.b(0x45, 0x31, 0xC9);                      // r9d = NULL
  a.b(0x48, 0xC7, 0x44, 0x24, 0x20); a.u32(3);    // OPEN_EXISTING
  a.b(0x48, 0xC7, 0x44, 0x24, 0x28); a.u32(0x80); // FILE_ATTRIBUTE_NORMAL
  a.b(0x48, 0xC7, 0x44, 0x24, 0x30); a.u32(0);    // hTemplateFile = NULL
  a.callIat('CreateFileA');
  a.b(0x48, 0x83, 0xF8, 0xFF);       // cmp rax, -1 (INVALID_HANDLE_VALUE)
  a.je('hrf_empty');
  a.storeSp64(0x40, 0);              // save hFile
  a.b(0x48, 0x89, 0xC1);             // rcx = hFile
  a.b(0x31, 0xD2);                   // rdx = NULL
  a.callIat('GetFileSize');
  a.b(0x83, 0xF8, 0xFF);             // INVALID_FILE_SIZE (-1)?
  a.jne('hrf_sz_ok');
  a.b(0x31, 0xC0);
  a.label('hrf_sz_ok');
  a.storeSp32(0x48, 0);              // fileSize
  a.b(0x89, 0xC1);
  a.call('fn_alloc_str');
  a.storeSp32(0x4C, 0);              // dst
  a.loadSp32(8, 0x48);               // r8d = fileSize
  a.b(0x45, 0x85, 0xC0);
  a.jle('hrf_close');
  a.loadSp64(1, 0x40);               // rcx = hFile
  a.loadSp32(2, 0x4C);               // edx = dst
  a.b(0x48, 0x8D, 0x54, 0x13, 0x04); // lea rdx, [rbx + dst + 4]
  a.b(0x4C, 0x8D, 0x4B, ST_BYTESIO); // lea r9, [rbx + ST_BYTESIO]
  a.b(0x48, 0xC7, 0x44, 0x24, 0x20); a.u32(0);
  a.callIat('ReadFile');
  a.label('hrf_close');
  a.loadSp64(1, 0x40);
  a.callIat('CloseHandle');
  a.loadSp32(0, 0x4C);
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  // `sdev:args` -> parse GetCommandLineA(), skip argv[0], join remaining args with '\n'
  a.label('hrf_args');
  a.callIat('GetCommandLineA');      // rax = const char* cmd
  a.label('arg0_ws');
  a.b(0x0F, 0xB6, 0x08);             // movzx ecx, byte [rax]
  a.b(0x83, 0xF9, 32); a.je('arg0_ws_adv');
  a.b(0x83, 0xF9, 9);  a.jne('arg0_start');
  a.label('arg0_ws_adv');
  a.b(0x48, 0xFF, 0xC0);             // inc rax
  a.jmp('arg0_ws');
  a.label('arg0_start');
  a.b(0x85, 0xC9);
  a.je('hrf_empty');
  a.b(0x83, 0xF9, 0x22);             // '"'
  a.jne('arg0_unq');
  a.b(0x48, 0xFF, 0xC0);
  a.label('arg0_q_lp');
  a.b(0x0F, 0xB6, 0x08);
  a.b(0x85, 0xC9); a.je('args_parse_init');
  a.b(0x48, 0xFF, 0xC0);
  a.b(0x83, 0xF9, 0x22); a.jne('arg0_q_lp');
  a.jmp('args_parse_init');
  a.label('arg0_unq');
  a.b(0x0F, 0xB6, 0x08);
  a.b(0x85, 0xC9); a.je('args_parse_init');
  a.b(0x83, 0xF9, 32); a.je('args_parse_init');
  a.b(0x83, 0xF9, 9);  a.je('args_parse_init');
  a.b(0x48, 0xFF, 0xC0);
  a.jmp('arg0_unq');

  a.label('args_parse_init');
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE); // r10d = write cursor
  a.b(0x45, 0x31, 0xC9);             // r9d = argCount = 0
  a.label('args_next_tok');
  a.b(0x0F, 0xB6, 0x08);
  a.b(0x83, 0xF9, 32); a.je('args_skip_ws');
  a.b(0x83, 0xF9, 9);  a.jne('args_tok_chk');
  a.label('args_skip_ws');
  a.b(0x48, 0xFF, 0xC0);
  a.jmp('args_next_tok');
  a.label('args_tok_chk');
  a.b(0x85, 0xC9);
  a.je('args_done');
  a.b(0x45, 0x85, 0xC9);
  a.je('args_no_nl');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x0A); // '\n'
  a.b(0x41, 0xFF, 0xC2);
  a.label('args_no_nl');
  a.b(0x41, 0xFF, 0xC1);             // argCount++
  a.b(0x45, 0x31, 0xC0);             // r8d = inQuote = 0
  a.label('args_ch_lp');
  a.b(0x0F, 0xB6, 0x08);
  a.b(0x85, 0xC9);
  a.je('args_done');
  a.b(0x45, 0x85, 0xC0);
  a.jne('args_chk_q');
  a.b(0x83, 0xF9, 32); a.je('args_next_tok');
  a.b(0x83, 0xF9, 9);  a.je('args_next_tok');
  a.label('args_chk_q');
  a.b(0x83, 0xF9, 0x22);             // '"'
  a.jne('args_emit_ch');
  a.b(0x41, 0x83, 0xF0, 0x01);       // xor r8d, 1
  a.b(0x48, 0xFF, 0xC0);
  a.jmp('args_ch_lp');
  a.label('args_emit_ch');
  a.b(0x42, 0x88, 0x0C, 0x13);       // [rbx + r10] = cl
  a.b(0x41, 0xFF, 0xC2);
  a.b(0x48, 0xFF, 0xC0);
  a.jmp('args_ch_lp');
  a.label('args_done');
  a.b(0x44, 0x89, 0xD1);             // ecx = r10d - SCRATCH_BASE
  a.b(0x81, 0xE9); a.u32(SCRATCH_BASE);
  a.call('fn_alloc_from_scratch');
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  // `sdev:cwd` -> GetCurrentDirectoryA
  a.label('hrf_cwd');
  a.b(0xB9); a.u32(4096);
  a.b(0x48, 0x8D, 0x93); a.u32(SCRATCH_BASE);
  a.callIat('GetCurrentDirectoryA');
  a.b(0x89, 0xC1);
  a.call('fn_alloc_from_scratch');
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  // `sdev:time` -> GetSystemTimeAsFileTime -> Unix epoch seconds decimal string
  a.label('hrf_time');
  a.b(0x48, 0x8D, 0x4B, ST_RNGBUF);
  a.callIat('GetSystemTimeAsFileTime');
  a.b(0x48, 0x8B, 0x43, ST_RNGBUF);
  a.b(0x48, 0xB9); a.u64(116444736000000000n);
  a.b(0x48, 0x29, 0xC8);
  a.b(0x31, 0xD2);
  a.b(0x48, 0xB9); a.u64(10000000n);
  a.b(0x48, 0xF7, 0xF1);             // rax = unix seconds (64-bit!)
  // Format 64-bit unsigned rax into SCRATCH_BASE..+32
  a.b(0x41, 0xB8); a.u32(SCRATCH_BASE + 32); // r8d = end
  a.b(0x48, 0xB9); a.u64(10n);
  a.label('time_fmt');
  a.b(0x31, 0xD2);
  a.b(0x48, 0xF7, 0xF1);
  a.b(0x80, 0xC2, 0x30);
  a.b(0x41, 0xFF, 0xC8);
  a.b(0x42, 0x88, 0x14, 0x03);
  a.b(0x48, 0x85, 0xC0);
  a.jne('time_fmt');
  a.b(0xB9); a.u32(SCRATCH_BASE + 32);
  a.b(0x44, 0x29, 0xC1);             // ecx = len
  a.storeSp32(0x40, 8);              // src off
  a.storeSp32(0x44, 1);              // len
  a.call('fn_alloc_str');
  a.loadSp32(8, 0x40);               // r8d = src
  a.loadSp32(1, 0x44);               // ecx = len
  a.b(0x8D, 0x50, 0x04);
  a.label('time_cp');
  a.b(0x85, 0xC9); a.je('time_done');
  a.b(0x46, 0x8A, 0x0C, 0x03);
  a.b(0x44, 0x88, 0x0C, 0x13);
  a.b(0x41, 0xFF, 0xC0, 0xFF, 0xC2, 0xFF, 0xC9);
  a.jmp('time_cp');
  a.label('time_done');
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  // `sdev:random:<n>` -> BCryptGenRandom of n raw bytes
  a.label('hrf_random');
  a.loadSp32(1, 0x38);               // pathStr
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = len
  a.b(0x41, 0x83, 0xE8, 12);         // len - 12
  a.b(0xBA); a.u32(12);              // start = 12
  a.call('fn_substr');
  a.b(0x89, 0xC1);
  a.call('fn_s2i');                  // eax = n
  a.b(0x85, 0xC0);
  a.jle('hrf_empty');
  a.b(0x3D); a.u32(1048576);
  a.jle('hrf_rng_ok');
  a.b(0xB8); a.u32(1048576);
  a.label('hrf_rng_ok');
  a.storeSp32(0x40, 0);              // save n
  a.b(0x89, 0xC1);
  a.call('fn_alloc_str');
  a.storeSp32(0x44, 0);              // save dst
  a.b(0x31, 0xC9);                   // hAlgorithm = NULL
  a.b(0x48, 0x8D, 0x54, 0x03, 0x04); // pbBuffer = rbx + dst + 4
  a.loadSp32(8, 0x40);               // r8d = n
  a.b(0x41, 0xB9); a.u32(2);         // BCRYPT_USE_SYSTEM_PREFERRED_RNG
  a.callIat('BCryptGenRandom');
  a.loadSp32(0, 0x44);
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  a.label('hrf_net_k');
  a.b(0xC6, 0x83); a.u32(SCRATCH_BASE); a.b(0x68); // 'h'
  a.b(0xB9); a.u32(1);
  a.call('fn_alloc_from_scratch');
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  a.label('hrf_net_n');
  a.callIat('GetTickCount64');
  a.b(0x48, 0x2B, 0x43, ST_STARTTICK);
  a.b(0x89, 0xC1);
  a.call('fn_i2s');
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  a.label('hrf_net_w');
  a.loadSp32(1, 0x38);                 // pathStr ("sdev:net:w<ms> <any>")
  a.b(0x44, 0x8B, 0x04, 0x0B);         // r8d = len
  a.b(0x41, 0x83, 0xE8, 10);
  a.jle('hrf_empty');
  a.b(0xBA); a.u32(10);
  a.call('fn_substr');
  a.b(0x89, 0xC1);
  a.call('fn_s2i');
  a.b(0x85, 0xC0);
  a.jle('hrf_empty');
  a.b(0x89, 0xC1);
  a.callIat('Sleep');
  a.jmp('hrf_empty');

  a.label('hrf_empty');
  a.b(0x31, 0xC9);
  a.call('fn_alloc_str');
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  // fn_http_get(ecx = urlStr) -> eax = response body string handle (0xB2 HTTPGET via WININET.dll)
  // Frame: sub rsp, 0x58 (8 + 88 = 96 -> RSP % 16 == 0)
  //   [rsp+0x20]: arg5 (dwFlags)  [rsp+0x28]: arg6 (dwContext)
  //   [rsp+0x30]: hInet (qword)   [rsp+0x38]: hUrl (qword)
  //   [rsp+0x40]: dstStr (u32)    [rsp+0x44]: totalBytes (u32)
  a.label('fn_http_get');
  a.b(0x48, 0x83, 0xEC, 0x58);
  a.call('fn_copy_cstr_scratch');      // url C-string at [rbx + SCRATCH_BASE]
  // Agent string "sdev\0" at [rbx + SCRATCH2]
  a.b(0xC7, 0x83); a.u32(SCRATCH2); a.u32(0x76656473);
  a.b(0xC6, 0x83); a.u32(SCRATCH2 + 4); a.b(0x00);
  // InternetOpenA("sdev", INTERNET_OPEN_TYPE_PRECONFIG=0, NULL, NULL, 0)
  a.b(0x48, 0x8D, 0x8B); a.u32(SCRATCH2);
  a.b(0x31, 0xD2);
  a.b(0x45, 0x31, 0xC0);
  a.b(0x45, 0x31, 0xC9);
  a.b(0x48, 0xC7, 0x44, 0x24, 0x20); a.u32(0);
  a.callIat('InternetOpenA');
  a.b(0x48, 0x85, 0xC0);
  a.je('hg_empty');
  a.storeSp64(0x30, 0);                // hInet
  // InternetOpenUrlA(hInet, url, NULL, 0, INTERNET_FLAG_RELOAD|NO_CACHE_WRITE=0x84000000, 0)
  a.b(0x48, 0x89, 0xC1);               // rcx = hInet
  a.b(0x48, 0x8D, 0x93); a.u32(SCRATCH_BASE); // rdx = url
  a.b(0x45, 0x31, 0xC0);               // r8 = NULL
  a.b(0x45, 0x31, 0xC9);               // r9d = 0
  a.b(0x48, 0xC7, 0x44, 0x24, 0x20); a.u32(0x84000000);
  a.b(0x48, 0xC7, 0x44, 0x24, 0x28); a.u32(0);
  a.callIat('InternetOpenUrlA');
  a.b(0x48, 0x85, 0xC0);
  a.je('hg_close_inet');
  a.storeSp64(0x38, 0);                // hUrl
  // Stream chunks directly onto 4-byte-aligned bump heap at R13d
  a.b(0x41, 0x83, 0xC5, 0x03);
  a.b(0x41, 0x83, 0xE5, 0xFC);         // r13d = (hp + 3) & ~3
  a.storeSp32(0x40, 13);               // dstStr = r13d
  a.b(0x31, 0xC0);
  a.storeSp32(0x44, 0);                // totalBytes = 0
  a.label('hg_read_lp');
  a.loadSp32(0, 0x40);                 // dstStr
  a.loadSp32(1, 0x44);                 // totalBytes
  a.b(0x01, 0xC8);
  a.b(0x05); a.u32(16388);
  a.b(0x3D); a.u32(ARENA_SIZE);
  a.jae('hg_finish_str');
  a.b(0xC7, 0x43, ST_BYTESIO); a.u32(0);
  a.loadSp64(1, 0x38);                 // rcx = hUrl
  a.loadSp32(2, 0x40);                 // dstStr
  a.loadSp32(0, 0x44);                 // totalBytes
  a.b(0x01, 0xC2);
  a.b(0x83, 0xC2, 0x04);               // edx = dstStr + totalBytes + 4
  a.b(0x48, 0x01, 0xDA);               // rdx = rbx + dstStr + 4 + totalBytes
  a.b(0x41, 0xB8); a.u32(16384);       // r8d = 16384
  a.b(0x4C, 0x8D, 0x4B, ST_BYTESIO);   // r9 = &bytesRead
  a.callIat('InternetReadFile');
  a.b(0x85, 0xC0); a.je('hg_finish_str');
  a.b(0x8B, 0x43, ST_BYTESIO);
  a.b(0x85, 0xC0); a.je('hg_finish_str');
  a.loadSp32(1, 0x44);
  a.b(0x01, 0xC1);
  a.storeSp32(0x44, 1);
  a.jmp('hg_read_lp');

  a.label('hg_finish_str');
  a.loadSp32(1, 0x40);                 // dstStr
  a.loadSp32(2, 0x44);                 // totalBytes
  a.b(0x89, 0x14, 0x0B);               // [rbx + dstStr] = totalBytes
  a.b(0x8D, 0x44, 0x11, 0x04);         // eax = dstStr + totalBytes + 4
  a.b(0xC6, 0x04, 0x03, 0x00);         // trailing NUL
  a.b(0x83, 0xC0, 0x03);
  a.b(0x83, 0xE0, 0xFC);
  a.b(0x41, 0x89, 0xC5);               // r13d = aligned new hp
  a.loadSp64(1, 0x38);
  a.callIat('InternetCloseHandle');
  a.loadSp64(1, 0x30);
  a.callIat('InternetCloseHandle');
  a.loadSp32(0, 0x40);                 // return dstStr
  a.b(0x48, 0x83, 0xC4, 0x58);
  a.ret();

  a.label('hg_close_inet');
  a.loadSp64(1, 0x30);
  a.callIat('InternetCloseHandle');
  a.label('hg_empty');
  a.b(0x31, 0xC9);
  a.call('fn_alloc_str');
  a.b(0x48, 0x83, 0xC4, 0x58);
  a.ret();

  // `sdev:stdin` / `sdev:in` -> read one line from ST_STDIN up to '\n' (strip '\r')
  a.label('hrf_stdin');
  a.b(0x31, 0xC0);
  a.storeSp32(0x40, 0);              // len = 0
  a.label('stdin_lp');
  a.loadSp32(0, 0x40);
  a.b(0x3D); a.u32(4095);
  a.jae('stdin_done');
  a.b(0x48, 0x8B, 0x4B, ST_STDIN);   // rcx = hStdin
  a.b(0x8D, 0x90); a.u32(SCRATCH_BASE);
  a.b(0x48, 0x8D, 0x14, 0x13);       // rdx = rbx + SCRATCH_BASE + len
  a.b(0x41, 0xB8); a.u32(1);         // r8d = 1
  a.b(0x4C, 0x8D, 0x4B, ST_BYTESIO); // r9 = &bytesRead
  a.b(0x48, 0xC7, 0x44, 0x24, 0x20); a.u32(0);
  a.callIat('ReadFile');
  a.b(0x85, 0xC0); a.je('stdin_done');
  a.b(0x8B, 0x43, ST_BYTESIO);
  a.b(0x85, 0xC0); a.je('stdin_done');
  a.loadSp32(1, 0x40);               // ecx = len
  a.b(0x8D, 0x91); a.u32(SCRATCH_BASE);
  a.b(0x0F, 0xB6, 0x04, 0x13);       // eax = read byte
  a.b(0x83, 0xF8, 0x0A);             // '\n'?
  a.je('stdin_done');
  a.b(0x83, 0xF8, 0x0D);             // skip '\r'
  a.je('stdin_lp');
  a.b(0xFF, 0xC1);
  a.storeSp32(0x40, 1);
  a.jmp('stdin_lp');
  a.label('stdin_done');
  a.loadSp32(1, 0x40);
  a.call('fn_alloc_from_scratch');
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  // fn_host_write_file(ecx = pathStr, edx = dataStr) -> eax = 0 or -1
  a.label('fn_host_write_file');
  a.b(0x48, 0x83, 0xEC, 0x68);
  a.storeSp32(0x38, 1);              // pathStr
  a.storeSp32(0x3C, 2);              // dataStr

  emitCheckStr('sdev:exit:', false, 'hwf_exit');
  emitCheckStr('sdev:err', true, 'hwf_err');
  emitCheckStr('sdev:append:', false, 'hwf_append');
  emitCheckStr('sdev:rm:', false, 'hwf_rm');
  emitCheckStr('sdev:', false, 'hwf_ok');

  a.call('fn_copy_cstr_scratch');
  a.b(0x48, 0x8D, 0x8B); a.u32(SCRATCH_BASE);
  a.b(0xBA); a.u32(0x40000000);               // GENERIC_WRITE
  a.b(0x45, 0x31, 0xC0);                      // dwShareMode = 0
  a.b(0x45, 0x31, 0xC9);                      // NULL
  a.b(0x48, 0xC7, 0x44, 0x24, 0x20); a.u32(2);    // CREATE_ALWAYS
  a.b(0x48, 0xC7, 0x44, 0x24, 0x28); a.u32(0x80); // FILE_ATTRIBUTE_NORMAL
  a.b(0x48, 0xC7, 0x44, 0x24, 0x30); a.u32(0);
  a.callIat('CreateFileA');
  a.b(0x48, 0x83, 0xF8, 0xFF);
  a.je('hwf_fail');
  a.storeSp64(0x40, 0);              // hFile
  a.b(0x48, 0x89, 0xC1);             // rcx = hFile
  a.loadSp32(2, 0x3C);               // dataStr
  a.b(0x44, 0x8B, 0x04, 0x13);       // r8d = len(dataStr)
  a.b(0x83, 0xC2, 0x04);             // edx = dataStr + 4
  a.call('fn_write_handle');
  a.loadSp64(1, 0x40);
  a.callIat('CloseHandle');
  a.jmp('hwf_ok');

  a.label('hwf_exit');
  a.loadSp32(1, 0x38);
  a.b(0x44, 0x8B, 0x04, 0x0B);
  a.b(0x41, 0x83, 0xE8, 10);
  a.b(0xBA); a.u32(10);
  a.call('fn_substr');
  a.b(0x89, 0xC1);
  a.call('fn_s2i');
  a.b(0x89, 0x43, ST_EXIT);
  a.jmp('hwf_ok');

  a.label('hwf_err');
  a.b(0x48, 0x8B, 0x4B, ST_STDERR);
  a.loadSp32(2, 0x3C);
  a.b(0x44, 0x8B, 0x04, 0x13);
  a.b(0x83, 0xC2, 0x04);
  a.call('fn_write_handle');
  a.jmp('hwf_ok');

  a.label('hwf_append');
  a.loadSp32(1, 0x38);
  a.b(0x44, 0x8B, 0x04, 0x0B);
  a.b(0x41, 0x83, 0xE8, 12);
  a.b(0xBA); a.u32(12);
  a.call('fn_substr');
  a.b(0x89, 0xC1);
  a.call('fn_copy_cstr_scratch');
  a.b(0x48, 0x8D, 0x8B); a.u32(SCRATCH_BASE);
  a.b(0xBA); a.u32(0x40000000);               // GENERIC_WRITE
  a.b(0x41, 0xB8); a.u32(3);                  // FILE_SHARE_READ|WRITE
  a.b(0x45, 0x31, 0xC9);
  a.b(0x48, 0xC7, 0x44, 0x24, 0x20); a.u32(4);    // OPEN_ALWAYS
  a.b(0x48, 0xC7, 0x44, 0x24, 0x28); a.u32(0x80); // FILE_ATTRIBUTE_NORMAL
  a.b(0x48, 0xC7, 0x44, 0x24, 0x30); a.u32(0);
  a.callIat('CreateFileA');
  a.b(0x48, 0x83, 0xF8, 0xFF);
  a.je('hwf_fail');
  a.storeSp64(0x40, 0);
  a.b(0x48, 0x89, 0xC1);             // hFile
  a.b(0x31, 0xD2);                   // lDistanceToMove = 0
  a.b(0x45, 0x31, 0xC0);             // lpDistanceToMoveHigh = NULL
  a.b(0x41, 0xB9); a.u32(2);         // FILE_END = 2
  a.callIat('SetFilePointer');
  a.loadSp64(1, 0x40);
  a.loadSp32(2, 0x3C);
  a.b(0x44, 0x8B, 0x04, 0x13);
  a.b(0x83, 0xC2, 0x04);
  a.call('fn_write_handle');
  a.loadSp64(1, 0x40);
  a.callIat('CloseHandle');
  a.jmp('hwf_ok');

  a.label('hwf_rm');
  a.loadSp32(1, 0x38);
  a.b(0x44, 0x8B, 0x04, 0x0B);
  a.b(0x41, 0x83, 0xE8, 8);
  a.b(0xBA); a.u32(8);
  a.call('fn_substr');
  a.b(0x89, 0xC1);
  a.call('fn_copy_cstr_scratch');
  a.b(0x48, 0x8D, 0x8B); a.u32(SCRATCH_BASE);
  a.callIat('DeleteFileA');

  a.label('hwf_ok');
  a.b(0x31, 0xC0);
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();
  a.label('hwf_fail');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0xFF);
  a.b(0x48, 0x83, 0xC4, 0x68);
  a.ret();

  // ── BITS (0xC8) Sub-Operations (0..10, 13..25) ─────────────────────────
  // fn_plus(ecx = a, edx = b) -> eax = string concat if either is text, else i32 add
  a.label('fn_plus');
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.storeSp32(0x10, 1);              // a
  a.storeSp32(0x14, 2);              // b
  a.call('fn_is_text');
  a.storeSp32(0x18, 0);              // isTextA
  a.loadSp32(1, 0x14);
  a.call('fn_is_text');              // eax = isTextB
  a.loadSp32(1, 0x18);               // ecx = isTextA
  a.b(0x89, 0xC2);                   // edx = isTextB
  a.b(0x09, 0xCA);                   // either text?
  a.jne('plus_str');
  a.loadSp32(0, 0x10);
  a.loadSp32(1, 0x14);
  a.b(0x01, 0xC8);
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();
  a.label('plus_str');
  a.loadSp32(0, 0x18);               // isTextA?
  a.b(0x85, 0xC0);
  a.jne('plus_chk_b');
  a.loadSp32(1, 0x10);
  a.b(0x85, 0xC9);
  a.jne('plus_conv_a');
  a.call('fn_i2s');
  a.jmp('plus_set_a');
  a.label('plus_conv_a');
  a.call('fn_astext');
  a.label('plus_set_a');
  a.storeSp32(0x10, 0);
  a.label('plus_chk_b');
  a.loadSp32(1, 0x14);
  a.call('fn_is_text');
  a.b(0x85, 0xC0);
  a.jne('plus_cat');
  a.loadSp32(1, 0x14);
  a.b(0x85, 0xC9);
  a.jne('plus_conv_b');
  a.call('fn_i2s');
  a.jmp('plus_set_b');
  a.label('plus_conv_b');
  a.call('fn_astext');
  a.label('plus_set_b');
  a.storeSp32(0x14, 0);
  a.label('plus_cat');
  a.loadSp32(1, 0x10);
  a.loadSp32(2, 0x14);
  a.call('fn_strcat');
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // fn_bits(ecx = a, edx = b, r8d = what) -> eax
  a.label('fn_bits');
  a.b(0x41, 0x83, 0xF8, 0);  a.jne('b_not0');
  a.b(0x89, 0xC8, 0x21, 0xD0); a.ret();
  a.label('b_not0');
  a.b(0x41, 0x83, 0xF8, 1);  a.jne('b_not1');
  a.b(0x89, 0xC8, 0x09, 0xD0); a.ret();
  a.label('b_not1');
  a.b(0x41, 0x83, 0xF8, 2);  a.jne('b_not2');
  a.b(0x89, 0xC8, 0x31, 0xD0); a.ret();
  a.label('b_not2');
  a.b(0x41, 0x83, 0xF8, 3);  a.jne('b_not3');
  a.b(0x89, 0xC8, 0x89, 0xD1, 0xD3, 0xE0); a.ret();
  a.label('b_not3');
  a.b(0x41, 0x83, 0xF8, 4);  a.jne('b_not4');
  a.b(0x89, 0xC8, 0x89, 0xD1, 0xD3, 0xE8); a.ret();
  a.label('b_not4');
  a.b(0x41, 0x83, 0xF8, 5);  a.jne('b_not5');
  a.b(0x89, 0xC8, 0x89, 0xD1, 0xD3, 0xC0); a.ret();
  a.label('b_not5');
  a.b(0x41, 0x83, 0xF8, 6);  a.jne('b_not6');
  a.b(0x89, 0xC8, 0xF7, 0xE2, 0x89, 0xD0); a.ret(); // mul edx -> high dword in edx
  a.label('b_not6');
  a.b(0x41, 0x83, 0xF8, 7);  a.jne('b_not7');
  // _word(textA, byteOffsetB)
  a.b(0x89, 0xC8);                   // eax = a (zero-ext in rax)
  a.b(0x89, 0xD1);                   // ecx = b (zero-ext in rcx)
  a.b(0x48, 0x8D, 0x51, 0x04);       // rdx = rcx + 4
  a.b(0x44, 0x8B, 0x0C, 0x03);       // r9d = [rbx + a] (zero-ext in r9)
  a.b(0x4C, 0x39, 0xCA);             // cmp rdx, r9
  a.ja('b7_zero');
  a.b(0x01, 0xC8);
  a.b(0x8B, 0x44, 0x03, 0x04);
  a.ret();
  a.label('b7_zero');
  a.b(0x31, 0xC0);
  a.ret();

  a.label('b_not7');
  a.b(0x41, 0x83, 0xF8, 8);  a.jne('b_not8');
  // _bytes(listA, byteLenB)
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.storeSp32(0x10, 1);              // listA
  a.b(0x8B, 0x04, 0x0B);             // eax = len(listA)
  a.b(0x48, 0xC1, 0xE0, 0x02);       // rax = len * 4 (64-bit)
  a.b(0x89, 0xD2);                   // rdx = uint32(b)
  a.b(0x48, 0x39, 0xC2);
  a.jbe('b8_ok');
  a.b(0x89, 0xC2);
  a.label('b8_ok');
  a.storeSp32(0x14, 2);              // clamped byteLen
  a.b(0x89, 0xD1);
  a.call('fn_alloc_str');            // eax = dst
  a.loadSp32(1, 0x10);               // ecx = listA
  a.loadSp32(2, 0x14);               // edx = byteLen
  a.b(0x45, 0x31, 0xC0);             // r8d = i = 0
  a.label('b8_lp');
  a.b(0x44, 0x39, 0xC2);             // cmp edx, r8d
  a.jbe('b8_ret');
  a.b(0x46, 0x8D, 0x0C, 0x01);       // r9d = listA + i
  a.b(0x46, 0x8B, 0x54, 0x0B, 0x04); // r10d = [rbx + listA + i + 4]
  a.b(0x46, 0x8D, 0x0C, 0x00);       // r9d = dst + i
  a.b(0x46, 0x89, 0x54, 0x0B, 0x04); // [rbx + dst + i + 4] = r10d
  a.b(0x41, 0x83, 0xC0, 0x04);       // i += 4
  a.jmp('b8_lp');
  a.label('b8_ret');
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  a.label('b_not8');
  a.b(0x41, 0x83, 0xF8, 9);  a.jne('b_not9');
  // _move(listA, job=[to, from, n, src, elemWidth])
  a.b(0x8B, 0x04, 0x13);
  a.b(0x83, 0xF8, 5); a.jb('b_neg1');
  a.b(0x44, 0x8B, 0x44, 0x13, 0x04); // r8d = to
  a.b(0x44, 0x8B, 0x4C, 0x13, 0x08); // r9d = from
  a.b(0x44, 0x8B, 0x54, 0x13, 0x0C); // r10d = n
  a.b(0x44, 0x8B, 0x5C, 0x13, 0x10); // r11d = src
  // Check to + n <= len(a)*4
  a.b(0x8B, 0x04, 0x0B); a.b(0x48, 0xC1, 0xE0, 0x02); // rax = len(a)*4
  a.b(0x4D, 0x8D, 0x04, 0x10);       // r8 = uint32(to) + uint32(n) -> restore r8d after:
  a.b(0x49, 0x39, 0xC0); a.ja('b_neg1');
  // Check from + n <= len(src) * (job[5]==4 ? 4 : 1)
  a.b(0x42, 0x8B, 0x04, 0x1B);       // eax = len(src)
  a.b(0x83, 0x7C, 0x13, 0x14, 0x04);
  a.jne('b9_w1');
  a.b(0x48, 0xC1, 0xE0, 0x02);
  a.label('b9_w1');
  a.b(0x4D, 0x8D, 0x04, 0x11);       // r8 = from + n
  a.b(0x49, 0x39, 0xC0); a.ja('b_neg1');
  a.b(0x44, 0x8B, 0x44, 0x13, 0x04); // reload r8d = to
  a.b(0x41, 0x01, 0xC8); a.b(0x41, 0x83, 0xC0, 0x04); // r8d = a + 4 + to
  a.b(0x45, 0x01, 0xD9); a.b(0x41, 0x83, 0xC1, 0x04); // r9d = src + 4 + from
  a.label('b9_lp');
  a.b(0x45, 0x85, 0xD2); a.je('b9_ok');
  a.b(0x42, 0x8A, 0x04, 0x0B);       // al = [rbx + r9]
  a.b(0x42, 0x88, 0x04, 0x03);       // [rbx + r8] = al
  a.b(0x41, 0xFF, 0xC0, 0x41, 0xFF, 0xC1, 0x41, 0xFF, 0xCA);
  a.jmp('b9_lp');
  a.label('b9_ok');
  a.b(0x31, 0xC0); a.ret();

  a.label('b_not9');
  a.b(0x41, 0x83, 0xF8, 10); a.jne('b_not10');
  // _same(textA, job=[i, j, most])
  a.b(0x8B, 0x04, 0x13);
  a.b(0x83, 0xF8, 3); a.jb('b_neg1');
  a.b(0x44, 0x8B, 0x44, 0x13, 0x04); // r8d = i
  a.b(0x44, 0x8B, 0x4C, 0x13, 0x08); // r9d = j
  a.b(0x44, 0x8B, 0x54, 0x13, 0x0C); // r10d = most
  a.b(0x8B, 0x04, 0x0B);             // rax = len(textA)
  a.b(0x4D, 0x8D, 0x1C, 0x10);       // r11 = i + most
  a.b(0x49, 0x39, 0xC3); a.ja('b_neg1');
  a.b(0x4D, 0x8D, 0x1C, 0x11);       // r11 = j + most
  a.b(0x49, 0x39, 0xC3); a.ja('b_neg1');
  a.b(0x41, 0x01, 0xC8); a.b(0x41, 0x83, 0xC0, 0x04); // r8d = textA + 4 + i
  a.b(0x41, 0x01, 0xC9); a.b(0x41, 0x83, 0xC1, 0x04); // r9d = textA + 4 + j
  a.b(0x31, 0xC0);                   // eax = n = 0
  a.label('b10_lp');
  a.b(0x44, 0x39, 0xD0);             // cmp eax, r10d
  a.jae('b10_ret');
  a.b(0x46, 0x8D, 0x1C, 0x00);       // r11d = r8d + eax
  a.b(0x42, 0x8A, 0x14, 0x1B);       // dl = [rbx + r11]
  a.b(0x46, 0x8D, 0x1C, 0x08);       // r11d = r9d + eax
  a.b(0x42, 0x3A, 0x14, 0x1B);       // cmp dl, [rbx + r11]
  a.jne('b10_ret');
  a.b(0xFF, 0xC0);
  a.jmp('b10_lp');
  a.label('b10_ret');
  a.ret();
  a.label('b_neg1');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0xFF);
  a.ret();

  a.label('b_not10');
  a.b(0x41, 0x83, 0xF8, 11); a.jne('b_not11');
  a.jmp('fn_lanes');
  a.label('b_not11');
  a.b(0x41, 0x83, 0xF8, 13); a.jne('b_poly');
  a.jmp('fn_plus');

  // Polymorphic BITS 14..25 ($either / $total)
  a.label('b_poly');
  a.b(0x41, 0x83, 0xF8, 25); a.jne('b_either');
  // BITS 25: $total(listA) — decimal-aware sum
  a.b(0x48, 0x83, 0xEC, 0x38);
  a.storeSp32(0x10, 1);              // listA
  a.b(0x81, 0xF9); a.u32(HEAP_BASE); a.jb('tot_zero');
  a.b(0xF6, 0xC1, 0x03); a.jne('tot_zero');
  a.b(0x44, 0x89, 0xEA); a.b(0x83, 0xEA, 0x04);
  a.b(0x39, 0xD1); a.ja('tot_zero');
  a.b(0x8B, 0x04, 0x0B);             // n
  a.storeSp32(0x14, 0);
  a.b(0x31, 0xC0);
  a.storeSp32(0x18, 0);              // i = 0
  a.storeSp32(0x1C, 0);              // hasFloat = 0
  a.storeSp32(0x20, 0);              // intAcc = 0
  a.b(0x48, 0xC7, 0x44, 0x24, 0x28, 0, 0, 0, 0); // f64Acc = 0.0
  a.label('tot_lp');
  a.loadSp32(0, 0x18);
  a.loadSp32(1, 0x14);
  a.b(0x39, 0xC8); a.jge('tot_fin');
  a.loadSp32(1, 0x10);
  a.b(0x8D, 0x0C, 0x81);
  a.b(0x8B, 0x4C, 0x0B, 0x04);       // ecx = elem
  a.storeSp32(0x24, 1);
  a.call('fn_is_f');
  a.b(0x85, 0xC0);
  a.je('tot_int_el');
  a.b(0xB8); a.u32(1); a.storeSp32(0x1C, 0);
  a.loadSp32(1, 0x24);
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B); // xmm0 = elem f64
  a.jmp('tot_add_f');
  a.label('tot_int_el');
  a.loadSp32(1, 0x24);
  a.loadSp32(0, 0x20);
  a.b(0x01, 0xC8);
  a.storeSp32(0x20, 0);
  a.b(0x66, 0x0F, 0x57, 0xC0);
  a.b(0xF2, 0x0F, 0x2A, 0xC1);       // xmm0 = double(elem)
  a.label('tot_add_f');
  a.b(0xF2, 0x0F, 0x58, 0x44, 0x24, 0x28); // addsd xmm0, [rsp+0x28]
  a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x28); // movsd [rsp+0x28], xmm0
  a.loadSp32(0, 0x18); a.b(0xFF, 0xC0); a.storeSp32(0x18, 0);
  a.jmp('tot_lp');
  a.label('tot_fin');
  a.loadSp32(0, 0x1C);
  a.b(0x85, 0xC0);
  a.je('tot_ret_i');
  a.b(0xF2, 0x0F, 0x10, 0x44, 0x24, 0x28);
  a.call('fn_box_f64');
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();
  a.label('tot_ret_i');
  a.loadSp32(0, 0x20);
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();
  a.label('tot_zero');
  a.b(0x31, 0xC0);
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();

  // BITS 14..24: $either(what, a, b)
  a.label('b_either');
  a.b(0x48, 0x83, 0xEC, 0x38);
  a.storeSp32(0x10, 1);              // a
  a.storeSp32(0x14, 2);              // b
  a.storeSp32(0x18, 8);              // what
  a.call('fn_is_f');
  a.storeSp32(0x1C, 0);              // isFA
  a.loadSp32(1, 0x14);
  a.call('fn_is_f');
  a.storeSp32(0x20, 0);              // isFB
  a.loadSp32(1, 0x1C);
  a.b(0x09, 0xC8);
  a.je('ei_int');

  // Float path: guard text concat on 14 and text neq on 20
  a.loadSp32(8, 0x18);
  a.b(0x41, 0x83, 0xF8, 14);
  a.jne('ei_f_chk20');
  a.loadSp32(1, 0x10); a.call('fn_is_text');
  a.b(0x85, 0xC0); a.jne('ei_f_plus');
  a.loadSp32(1, 0x14); a.call('fn_is_text');
  a.b(0x85, 0xC0); a.je('ei_f_load');
  a.label('ei_f_plus');
  a.loadSp32(1, 0x10); a.loadSp32(2, 0x14);
  a.call('fn_plus');
  a.b(0x48, 0x83, 0xC4, 0x38); a.ret();

  a.label('ei_f_chk20');
  a.b(0x41, 0x83, 0xF8, 20);
  a.jne('ei_f_load');
  a.loadSp32(1, 0x10); a.call('fn_is_text');
  a.b(0x85, 0xC0); a.jne('ei_ret0');
  a.loadSp32(1, 0x14); a.call('fn_is_text');
  a.b(0x85, 0xC0); a.jne('ei_ret0');

  a.label('ei_f_load');
  a.loadSp32(0, 0x1C); a.loadSp32(1, 0x10);
  a.b(0x85, 0xC0); a.je('ei_fa_i');
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x0B); a.jmp('ei_fb');
  a.label('ei_fa_i');
  a.b(0x66, 0x0F, 0x57, 0xC0, 0xF2, 0x0F, 0x2A, 0xC1);
  a.label('ei_fb');
  a.loadSp32(0, 0x20); a.loadSp32(1, 0x14);
  a.b(0x85, 0xC0); a.je('ei_fb_i');
  a.b(0xF2, 0x0F, 0x10, 0x0C, 0x0B); a.jmp('ei_fop');
  a.label('ei_fb_i');
  a.b(0x66, 0x0F, 0x57, 0xC9, 0xF2, 0x0F, 0x2A, 0xC9);
  a.label('ei_fop');
  a.loadSp32(8, 0x18);
  a.b(0x41, 0x83, 0xF8, 14); a.jne('eif_15');
  a.b(0xF2, 0x0F, 0x58, 0xC1); a.jmp('eif_box');
  a.label('eif_15');
  a.b(0x41, 0x83, 0xF8, 15); a.jne('eif_16');
  a.b(0xF2, 0x0F, 0x5C, 0xC1); a.jmp('eif_box');
  a.label('eif_16');
  a.b(0x41, 0x83, 0xF8, 16); a.jne('eif_17');
  a.b(0xF2, 0x0F, 0x59, 0xC1); a.jmp('eif_box');
  a.label('eif_17');
  a.b(0x41, 0x83, 0xF8, 17); a.jne('eif_18');
  a.b(0xF2, 0x0F, 0x5E, 0xC1); a.jmp('eif_box');
  a.label('eif_18');
  a.b(0x41, 0x83, 0xF8, 18); a.jne('eif_19');
  a.b(0x31, 0xC0, 0x66, 0x0F, 0x2E, 0xC8); a.jp('ei_ret'); a.b(0x0F, 0x97, 0xC0); a.jmp('ei_ret');
  a.label('eif_19');
  a.b(0x41, 0x83, 0xF8, 19); a.jne('eif_20');
  a.b(0x31, 0xC0, 0x66, 0x0F, 0x2E, 0xC1); a.jp('ei_ret'); a.b(0x0F, 0x97, 0xC0); a.jmp('ei_ret');
  a.label('eif_20');
  a.b(0x41, 0x83, 0xF8, 20); a.jne('eif_21');
  a.b(0x31, 0xC0, 0x66, 0x0F, 0x2E, 0xC1); a.jp('ei_ret'); a.b(0x0F, 0x94, 0xC0); a.jmp('ei_ret');
  a.label('eif_21');
  a.b(0x41, 0x83, 0xF8, 21); a.jne('eif_22');
  // fmod(x, y) = x - trunc(x / y) * y
  a.b(0xF2, 0x0F, 0x10, 0xD0);       // movsd xmm2, xmm0
  a.b(0xF2, 0x0F, 0x5E, 0xD1);       // divsd xmm2, xmm1
  a.b(0x66, 0x0F, 0x3A, 0x0B, 0xD2, 0x03); // roundsd xmm2, xmm2, 3 (trunc)
  a.b(0xF2, 0x0F, 0x59, 0xD1);       // mulsd xmm2, xmm1
  a.b(0xF2, 0x0F, 0x5C, 0xC2);       // subsd xmm0, xmm2
  a.jmp('eif_box');
  a.label('eif_22');
  a.b(0x41, 0x83, 0xF8, 22); a.jne('eif_23');
  a.b(0xF2, 0x0F, 0x5D, 0xC1); a.jmp('eif_box'); // minsd
  a.label('eif_23');
  a.b(0x41, 0x83, 0xF8, 23); a.jne('eif_24');
  a.b(0xF2, 0x0F, 0x5F, 0xC1); a.jmp('eif_box'); // maxsd
  a.label('eif_24');
  a.b(0x66, 0x48, 0x0F, 0x7E, 0xC0);
  a.b(0x48, 0xB9); a.u64(0x7fffffffffffffffn);
  a.b(0x48, 0x21, 0xC8);
  a.b(0x66, 0x48, 0x0F, 0x6E, 0xC0);
  a.label('eif_box');
  a.call('fn_box_f64');
  a.jmp('ei_ret');

  // Integer / Text path
  a.label('ei_int');
  a.loadSp32(1, 0x10);
  a.loadSp32(2, 0x14);
  a.loadSp32(8, 0x18);
  a.b(0x41, 0x83, 0xF8, 14); a.jne('eii_15');
  a.call('fn_plus'); a.jmp('ei_ret');
  a.label('eii_15');
  a.b(0x41, 0x83, 0xF8, 15); a.jne('eii_16');
  a.b(0x89, 0xC8, 0x29, 0xD0); a.jmp('ei_ret');
  a.label('eii_16');
  a.b(0x41, 0x83, 0xF8, 16); a.jne('eii_17');
  a.b(0x89, 0xC8, 0x0F, 0xAF, 0xC2); a.jmp('ei_ret');
  a.label('eii_17');
  a.b(0x41, 0x83, 0xF8, 17); a.jne('eii_18');
  a.b(0x85, 0xD2); a.je('ei_ret0');
  a.b(0x89, 0xC8, 0x83, 0xFA, 0xFF); a.jne('eii_div');
  a.b(0x3D, 0x00, 0x00, 0x00, 0x80); a.je('ei_ret');
  a.label('eii_div');
  a.b(0x89, 0xD1, 0x99, 0xF7, 0xF9); a.jmp('ei_ret');
  a.label('eii_18');
  a.b(0x41, 0x83, 0xF8, 18); a.jne('eii_19');
  a.b(0x39, 0xD1, 0x0F, 0x9C, 0xC0, 0x0F, 0xB6, 0xC0); a.jmp('ei_ret');
  a.label('eii_19');
  a.b(0x41, 0x83, 0xF8, 19); a.jne('eii_20');
  a.b(0x39, 0xD1, 0x0F, 0x9F, 0xC0, 0x0F, 0xB6, 0xC0); a.jmp('ei_ret');
  a.label('eii_20');
  a.b(0x41, 0x83, 0xF8, 20); a.jne('eii_21');
  a.call('fn_streq'); a.jmp('ei_ret');
  a.label('eii_21');
  a.b(0x41, 0x83, 0xF8, 21); a.jne('eii_22');
  a.b(0x85, 0xD2); a.je('ei_ret0');
  a.b(0x83, 0xFA, 0xFF); a.je('ei_ret0');
  a.b(0x89, 0xC8, 0x89, 0xD1, 0x99, 0xF7, 0xF9, 0x89, 0xD0); a.jmp('ei_ret');
  a.label('eii_22');
  a.b(0x41, 0x83, 0xF8, 22); a.jne('eii_23');
  a.b(0x89, 0xC8, 0x39, 0xD0, 0x0F, 0x4F, 0xC2); a.jmp('ei_ret');
  a.label('eii_23');
  a.b(0x41, 0x83, 0xF8, 23); a.jne('eii_24');
  a.b(0x89, 0xC8, 0x39, 0xD0, 0x0F, 0x4C, 0xC2); a.jmp('ei_ret');
  a.label('eii_24');
  a.b(0x89, 0xC8);
  a.b(0x3D, 0x00, 0x00, 0x00, 0x80); a.jne('eii_abs');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0x7F); a.jmp('ei_ret');
  a.label('eii_abs');
  a.b(0x89, 0xC2, 0xF7, 0xDA, 0x85, 0xC0, 0x0F, 0x48, 0xC2); a.jmp('ei_ret');

  a.label('ei_ret0');
  a.b(0x31, 0xC0);
  a.label('ei_ret');
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();

  // ── FMATH (`ucrtbase.dll`), S2F (`num(text)` via `strtod`) & TASK Ring ──
  // fn_fmath_unary(ecx = op 0..4, xmm0 = a) -> xmm0
  a.label('fn_fmath_unary');
  a.b(0x48, 0x83, 0xEC, 0x28);       // RSP % 16 == 0 + 32B shadow space
  a.b(0x83, 0xF9, 0); a.jne('fmu_1');
  a.callIat('sin'); a.b(0x48, 0x83, 0xC4, 0x28); a.ret();
  a.label('fmu_1');
  a.b(0x83, 0xF9, 1); a.jne('fmu_2');
  a.callIat('cos'); a.b(0x48, 0x83, 0xC4, 0x28); a.ret();
  a.label('fmu_2');
  a.b(0x83, 0xF9, 2); a.jne('fmu_3');
  a.callIat('tan'); a.b(0x48, 0x83, 0xC4, 0x28); a.ret();
  a.label('fmu_3');
  a.b(0x83, 0xF9, 3); a.jne('fmu_4');
  a.callIat('exp'); a.b(0x48, 0x83, 0xC4, 0x28); a.ret();
  a.label('fmu_4');
  a.b(0x83, 0xF9, 4); a.jne('fmu_nan');
  a.callIat('log'); a.b(0x48, 0x83, 0xC4, 0x28); a.ret();
  a.label('fmu_nan');
  a.b(0x48, 0xB8); a.u64(0x7ff8000000000000n);
  a.b(0x66, 0x48, 0x0F, 0x6E, 0xC0);
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // fn_fmath_pow(xmm0 = a, xmm1 = b) -> xmm0 (with JS Math.pow NaN parity)
  a.label('fn_fmath_pow');
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.b(0x66, 0x0F, 0x2E, 0xC9);       // ucomisd xmm1, xmm1 (b is NaN?)
  a.jp('fmu_nan');
  a.b(0x66, 0x48, 0x0F, 0x7E, 0xC8); // movq rax, xmm1
  a.b(0x48, 0xB9); a.u64(0x7fffffffffffffffn);
  a.b(0x48, 0x21, 0xC8);             // |b|
  a.b(0x48, 0xBA); a.u64(0x7ff0000000000000n);
  a.b(0x48, 0x39, 0xD0);
  a.jne('fmp_call');
  a.b(0x66, 0x48, 0x0F, 0x7E, 0xC0); // movq rax, xmm0
  a.b(0x48, 0x21, 0xC8);             // |a|
  a.b(0x48, 0xBA); a.u64(0x3ff0000000000000n);
  a.b(0x48, 0x39, 0xD0);             // |a| == 1.0 && |b| == Inf -> NaN
  a.je('fmu_nan');
  a.label('fmp_call');
  a.callIat('pow');
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // fn_s2f(ecx = strHandle) -> eax = floatBox (exact decimal/scientific via ucrtbase!strtod)
  a.label('fn_s2f');
  a.b(0x48, 0x83, 0xEC, 0x48);
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = len
  a.b(0x45, 0x31, 0xC9);             // r9d = i = 0
  a.b(0x41, 0xBA); a.u32(SCRATCH_BASE); // r10d = dst cursor
  a.b(0x45, 0x31, 0xDB);             // r11d = digitCount = 0
  a.label('s2f_ws');
  a.b(0x45, 0x39, 0xC1); a.jge('s2f_zero');
  a.b(0x42, 0x8D, 0x14, 0x09);       // edx = str + i
  a.b(0x0F, 0xB6, 0x44, 0x13, 0x04); // eax = byte [rbx + rdx + 4]
  a.b(0x83, 0xF8, 32); a.je('s2f_ws_adv');
  a.b(0x83, 0xF8, 9);  a.je('s2f_ws_adv');
  a.b(0x83, 0xF8, 10); a.je('s2f_ws_adv');
  a.b(0x83, 0xF8, 13); a.jne('s2f_sign');
  a.label('s2f_ws_adv');
  a.b(0x41, 0xFF, 0xC1);
  a.jmp('s2f_ws');
  a.label('s2f_sign');
  a.b(0x83, 0xF8, 0x2D); a.je('s2f_cp_sign');
  a.b(0x83, 0xF8, 0x2B); a.jne('s2f_mant_init');
  a.label('s2f_cp_sign');
  a.b(0x42, 0x88, 0x04, 0x13);       // [rbx + r10] = sign
  a.b(0x41, 0xFF, 0xC2);
  a.b(0x41, 0xFF, 0xC1);
  a.label('s2f_mant_init');
  a.b(0x31, 0xD2);                   // edx = seenDot = 0
  a.storeSp32(0x3C, 2);
  a.label('s2f_mant');
  a.b(0x45, 0x39, 0xC1); a.jge('s2f_mant_done');
  a.b(0x41, 0x81, 0xFA); a.u32(SCRATCH_BASE + 16380); a.jae('s2f_mant_done');
  a.b(0x42, 0x8D, 0x14, 0x09);
  a.b(0x0F, 0xB6, 0x44, 0x13, 0x04);
  a.b(0x83, 0xF8, 0x30); a.jb('s2f_chk_dot');
  a.b(0x83, 0xF8, 0x39); a.ja('s2f_chk_dot');
  a.b(0x42, 0x88, 0x04, 0x13);
  a.b(0x41, 0xFF, 0xC2, 0x41, 0xFF, 0xC3, 0x41, 0xFF, 0xC1);
  a.jmp('s2f_mant');
  a.label('s2f_chk_dot');
  a.b(0x83, 0xF8, 0x2E); a.jne('s2f_mant_done');
  a.loadSp32(2, 0x3C);
  a.b(0x85, 0xD2); a.jne('s2f_mant_done');
  a.b(0xBA); a.u32(1); a.storeSp32(0x3C, 2);
  a.b(0x42, 0xC6, 0x04, 0x13, 0x2E);
  a.b(0x41, 0xFF, 0xC2, 0x41, 0xFF, 0xC1);
  a.jmp('s2f_mant');
  a.label('s2f_mant_done');
  a.b(0x45, 0x85, 0xDB);             // digitCount == 0?
  a.je('s2f_zero');
  // Optional exponent [eE][+-]?[0-9]+
  a.b(0x44, 0x89, 0x54, 0x24, 0x38); // save preExp r10d at [rsp+0x38]
  a.b(0x45, 0x39, 0xC1); a.jge('s2f_call_crt');
  a.b(0x42, 0x8D, 0x14, 0x09);
  a.b(0x0F, 0xB6, 0x44, 0x13, 0x04);
  a.b(0x83, 0xF8, 0x65); a.je('s2f_has_e');
  a.b(0x83, 0xF8, 0x45); a.jne('s2f_call_crt');
  a.label('s2f_has_e');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x65);
  a.b(0x41, 0xFF, 0xC2, 0x41, 0xFF, 0xC1);
  a.b(0x45, 0x39, 0xC1); a.jge('s2f_rollback_e');
  a.b(0x42, 0x8D, 0x14, 0x09);
  a.b(0x0F, 0xB6, 0x44, 0x13, 0x04);
  a.b(0x83, 0xF8, 0x2D); a.je('s2f_esign');
  a.b(0x83, 0xF8, 0x2B); a.jne('s2f_edig_init');
  a.label('s2f_esign');
  a.b(0x42, 0x88, 0x04, 0x13);
  a.b(0x41, 0xFF, 0xC2, 0x41, 0xFF, 0xC1);
  a.label('s2f_edig_init');
  a.b(0x45, 0x31, 0xDB);             // r11d = expDigits = 0
  a.label('s2f_edig');
  a.b(0x45, 0x39, 0xC1); a.jge('s2f_edig_done');
  a.b(0x41, 0x81, 0xFA); a.u32(SCRATCH_BASE + 16382); a.jae('s2f_edig_done');
  a.b(0x42, 0x8D, 0x14, 0x09);
  a.b(0x0F, 0xB6, 0x44, 0x13, 0x04);
  a.b(0x83, 0xF8, 0x30); a.jb('s2f_edig_done');
  a.b(0x83, 0xF8, 0x39); a.ja('s2f_edig_done');
  a.b(0x42, 0x88, 0x04, 0x13);
  a.b(0x41, 0xFF, 0xC2, 0x41, 0xFF, 0xC3, 0x41, 0xFF, 0xC1);
  a.jmp('s2f_edig');
  a.label('s2f_edig_done');
  a.b(0x45, 0x85, 0xDB);
  a.jne('s2f_call_crt');
  a.label('s2f_rollback_e');
  a.b(0x44, 0x8B, 0x54, 0x24, 0x38); // restore r10d
  a.label('s2f_call_crt');
  a.b(0x42, 0xC6, 0x04, 0x13, 0x00); // NUL
  a.b(0x48, 0x8D, 0x8B); a.u32(SCRATCH_BASE); // rcx = buf
  a.b(0x31, 0xD2);                   // rdx = NULL
  a.callIat('strtod');
  a.call('fn_box_f64');
  a.b(0x48, 0x83, 0xC4, 0x48);
  a.ret();
  a.label('s2f_zero');
  a.b(0x66, 0x0F, 0x57, 0xC0);
  a.call('fn_box_f64');
  a.b(0x48, 0x83, 0xC4, 0x48);
  a.ret();

  // ── Cooperative Coroutine Task Ring (`0xC6 TASK`) ──────────────────────
  // fn_copy_words(ecx = dstOff, edx = srcOff, r8d = byteCount) -> eax = dstOff + byteCount
  a.label('fn_copy_words');
  a.label('cw_lp');
  a.b(0x45, 0x85, 0xC0);
  a.jle('cw_done');
  a.b(0x8B, 0x04, 0x13);
  a.b(0x89, 0x04, 0x0B);
  a.b(0x83, 0xC1, 0x04, 0x83, 0xC2, 0x04, 0x41, 0x83, 0xE8, 0x04);
  a.jmp('cw_lp');
  a.label('cw_done');
  a.b(0x89, 0xC8);
  a.ret();

  // fn_task_now() -> eax = current 40-byte task record offset
  a.label('fn_task_now');
  a.b(0x8B, 0x43, ST_TASK);
  a.b(0x85, 0xC0);
  a.jne('tnow_ret');
  a.b(0xB9); a.u32(40);
  a.call('fn_alloc');
  a.b(0x89, 0x43, ST_TASK);
  a.b(0x89, 0x04, 0x03);             // next = self
  a.b(0x89, 0x44, 0x03, 0x04);       // prev = self
  a.label('tnow_ret');
  a.ret();

  // fn_task_start(ecx = calleeClosureOrCodeOff)
  a.label('fn_task_start');
  a.b(0x48, 0x83, 0xEC, 0x38);
  a.storeSp32(0x10, 1);              // f
  a.call('fn_task_now');
  a.storeSp32(0x14, 0);              // now
  a.b(0x31, 0xC0);
  a.storeSp32(0x18, 0);              // capBytes = 0
  a.loadSp32(1, 0x10);               // ecx = f
  a.storeSp32(0x1C, 1);              // targetIp = f
  a.b(0x81, 0xF9); a.u32(HEAP_BASE); a.jb('tst_alloc');
  a.b(0x44, 0x39, 0xE9); a.jae('tst_alloc');
  a.b(0x81, 0x3C, 0x0B); a.u32(CLOS_MAGIC); a.jne('tst_alloc');
  a.b(0x8B, 0x44, 0x0B, 0x04);       // targetIp = f.target
  a.storeSp32(0x1C, 0);
  a.b(0x8B, 0x44, 0x0B, 0x08);       // ncaps
  a.b(0xC1, 0xE0, 0x02);             // capBytes = ncaps * 4
  a.storeSp32(0x18, 0);
  a.label('tst_alloc');
  a.b(0xB9); a.u32(40);
  a.call('fn_alloc');
  a.storeSp32(0x20, 0);              // t
  a.loadSp32(1, 0x18);               // capBytes
  a.b(0x81, 0xC1); a.u32(256);
  a.storeSp32(0x24, 1);              // bufCap = capBytes + 256
  a.call('fn_alloc');
  a.storeSp32(0x28, 0);              // buf
  // Build initial call frame at buf: [0 | CSTACK_BASE | captures...]
  a.b(0xC7, 0x04, 0x03); a.u32(0);
  a.b(0xC7, 0x44, 0x03, 0x04); a.u32(CSTACK_BASE);
  a.loadSp32(8, 0x18);               // r8d = capBytes
  a.b(0x45, 0x85, 0xC0); a.jle('tst_fill');
  a.b(0x8D, 0x48, 0x08);             // dst = buf + 8
  a.loadSp32(2, 0x10);
  a.b(0x83, 0xC2, 0x0C);             // src = f + 12
  a.call('fn_copy_words');
  a.label('tst_fill');
  a.loadSp32(1, 0x20);               // ecx = t
  a.loadSp32(0, 0x1C); a.b(0x89, 0x44, 0x0B, 0x08); // t.ip = targetIp
  a.b(0xC7, 0x44, 0x0B, 0x0C); a.u32(VSTACK_BASE);  // t.sp
  a.b(0xC7, 0x44, 0x0B, 0x10); a.u32(CSTACK_BASE);  // t.fp
  a.loadSp32(0, 0x18);
  a.b(0x05); a.u32(CSTACK_BASE + 8);
  a.b(0x89, 0x44, 0x0B, 0x14);                      // t.csp = CSTACK_BASE + 8 + capBytes
  a.b(0xC7, 0x44, 0x0B, 0x18); a.u32(HSTACK_BASE);  // t.hsp
  a.loadSp32(0, 0x28); a.b(0x89, 0x44, 0x0B, 0x1C); // t.buf
  a.loadSp32(0, 0x24); a.b(0x89, 0x44, 0x0B, 0x20); // t.bufCap
  a.b(0xC7, 0x44, 0x0B, 0x24); a.u32(0);            // t.tls
  // Link t into ring right before `now`
  a.loadSp32(2, 0x14);               // edx = now
  a.b(0x8B, 0x44, 0x13, 0x04);       // eax = prev = now.prev
  a.b(0x89, 0x0C, 0x03);             // prev.next = t
  a.b(0x89, 0x44, 0x0B, 0x04);       // t.prev = prev
  a.b(0x89, 0x14, 0x0B);             // t.next = now
  a.b(0x89, 0x4C, 0x13, 0x04);       // now.prev = t
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();

  // fn_task_save() — saves live R14d (ip), EDI (sp), FP, CSP, HSP and stacks into ST_TASK
  a.label('fn_task_save');
  a.b(0x48, 0x83, 0xEC, 0x38);
  a.b(0x8B, 0x4B, ST_TASK);
  a.storeSp32(0x10, 1);              // t
  a.b(0x89, 0xF8); a.b(0x2D); a.u32(VSTACK_BASE); a.storeSp32(0x14, 0); // s
  a.b(0x8B, 0x43, ST_CSP); a.b(0x2D); a.u32(CSTACK_BASE); a.storeSp32(0x18, 0); // c
  a.b(0x8B, 0x43, ST_HSP); a.b(0x2D); a.u32(HSTACK_BASE); a.storeSp32(0x1C, 0); // h
  a.loadSp32(2, 0x14); a.b(0x01, 0xD0);
  a.loadSp32(2, 0x18); a.b(0x01, 0xD0); // eax = total bytes needed
  a.b(0x3B, 0x44, 0x0B, 0x20);       // cmp need, t.bufCap
  a.jbe('tsv_copy');
  a.b(0x01, 0xC0);                   // newCap = need * 2
  a.b(0x89, 0x44, 0x0B, 0x20);
  a.b(0x89, 0xC1);
  a.call('fn_alloc');
  a.loadSp32(1, 0x10);
  a.b(0x89, 0x44, 0x0B, 0x1C);
  a.label('tsv_copy');
  a.loadSp32(1, 0x10);
  a.b(0x8B, 0x4C, 0x0B, 0x1C);       // dst = t.buf
  a.b(0xBA); a.u32(VSTACK_BASE);
  a.loadSp32(8, 0x14);
  a.call('fn_copy_words');           // eax = cursor
  a.b(0x89, 0xC1);
  a.b(0xBA); a.u32(CSTACK_BASE);
  a.loadSp32(8, 0x18);
  a.call('fn_copy_words');
  a.b(0x89, 0xC1);
  a.b(0xBA); a.u32(HSTACK_BASE);
  a.loadSp32(8, 0x1C);
  a.call('fn_copy_words');
  a.loadSp32(1, 0x10);
  a.b(0x44, 0x89, 0x74, 0x0B, 0x08); // t.ip = r14d
  a.b(0x89, 0x7C, 0x0B, 0x0C);       // t.sp = edi
  a.b(0x8B, 0x43, ST_FP);  a.b(0x89, 0x44, 0x0B, 0x10);
  a.b(0x8B, 0x43, ST_CSP); a.b(0x89, 0x44, 0x0B, 0x14);
  a.b(0x8B, 0x43, ST_HSP); a.b(0x89, 0x44, 0x0B, 0x18);
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();

  // fn_task_load(ecx = nextTask) — restores R14d (ip), EDI (sp), FP, CSP, HSP and stacks
  a.label('fn_task_load');
  a.b(0x48, 0x83, 0xEC, 0x28);
  a.b(0x89, 0x4B, ST_TASK);
  a.storeSp32(0x10, 1);
  a.b(0x44, 0x8B, 0x74, 0x0B, 0x08); // r14d = t.ip
  a.b(0x8B, 0x7C, 0x0B, 0x0C);       // edi = t.sp
  a.b(0x8B, 0x44, 0x0B, 0x10); a.b(0x89, 0x43, ST_FP);
  a.b(0x8B, 0x44, 0x0B, 0x14); a.b(0x89, 0x43, ST_CSP);
  a.b(0x8B, 0x44, 0x0B, 0x18); a.b(0x89, 0x43, ST_HSP);
  a.b(0x8B, 0x54, 0x0B, 0x1C);       // edx = t.buf
  a.storeSp32(0x14, 2);              // src cursor
  // Restore VSTACK
  a.b(0xB9); a.u32(VSTACK_BASE);
  a.b(0x41, 0x89, 0xF8);
  a.b(0x41, 0x81, 0xE8); a.u32(VSTACK_BASE); // r8d = s
  a.b(0x44, 0x01, 0x44, 0x24, 0x14); // cursor += s
  a.call('fn_copy_words');
  // Restore CSTACK
  a.b(0xB9); a.u32(CSTACK_BASE);
  a.loadSp32(2, 0x14);
  a.b(0x44, 0x8B, 0x43, ST_CSP);
  a.b(0x41, 0x81, 0xE8); a.u32(CSTACK_BASE); // r8d = c
  a.b(0x44, 0x01, 0x44, 0x24, 0x14); // cursor += c
  a.call('fn_copy_words');
  // Restore HSTACK
  a.b(0xB9); a.u32(HSTACK_BASE);
  a.loadSp32(2, 0x14);
  a.b(0x44, 0x8B, 0x43, ST_HSP);
  a.b(0x41, 0x81, 0xE8); a.u32(HSTACK_BASE); // r8d = h
  a.call('fn_copy_words');
  a.b(0x48, 0x83, 0xC4, 0x28);
  a.ret();

  // fn_task(ecx = op, edx = val)
  a.label('fn_task');
  a.b(0x48, 0x83, 0xEC, 0x38);
  a.storeSp32(0x10, 1);              // op
  a.storeSp32(0x14, 2);              // val
  a.b(0xC7, 0x44, 0x24, 0x18); a.u32(0); // res = 0
  a.call('fn_task_now');
  a.storeSp32(0x1C, 0);              // curTask
  a.loadSp32(0, 0x10);               // op
  a.b(0x83, 0xF8, 0); a.jne('tk_not0');
  a.loadSp32(1, 0x14);
  a.call('fn_task_start');
  a.b(0xC7, 0x44, 0x24, 0x18); a.u32(1);
  a.jmp('tk_push');
  a.label('tk_not0');
  a.b(0x83, 0xF8, 6); a.jne('tk_not6');
  a.loadSp32(1, 0x1C);
  a.b(0x8B, 0x44, 0x0B, 0x24);
  a.storeSp32(0x18, 0);
  a.jmp('tk_push');
  a.label('tk_not6');
  a.b(0x83, 0xF8, 7); a.jne('tk_not7');
  a.loadSp32(1, 0x1C);
  a.loadSp32(0, 0x14);
  a.b(0x89, 0x44, 0x0B, 0x24);
  a.jmp('tk_push');
  a.label('tk_not7');
  a.b(0x83, 0xF8, 8); a.jne('tk_push');
  a.b(0xC7, 0x44, 0x24, 0x18); a.u32(1);
  a.label('tk_push');
  a.loadSp32(0, 0x18);
  a.vmPushEax();
  // Check switch on op == 1 (pause) or op == 2 (finish) when next != curTask
  a.loadSp32(1, 0x1C);               // ecx = curTask
  a.b(0x8B, 0x14, 0x0B);             // edx = nextTask = curTask.next
  a.b(0x39, 0xCA);                   // nextTask == curTask?
  a.je('tk_ret');
  a.loadSp32(0, 0x10);               // eax = op
  a.b(0x83, 0xF8, 1); a.jne('tk_chk2');
  a.storeSp32(0x20, 2);              // save nextTask
  a.call('fn_task_save');
  a.loadSp32(1, 0x20);
  a.call('fn_task_load');
  a.jmp('tk_ret');
  a.label('tk_chk2');
  a.b(0x83, 0xF8, 2); a.jne('tk_ret');
  // Unlink curTask (ecx) -> switch to nextTask (edx)
  a.b(0x8B, 0x44, 0x0B, 0x04);       // eax = prevTask
  a.b(0x89, 0x14, 0x03);             // prevTask.next = nextTask
  a.b(0x89, 0x44, 0x13, 0x04);       // nextTask.prev = prevTask
  a.b(0x89, 0xD1);                   // ecx = nextTask
  a.call('fn_task_load');
  a.label('tk_ret');
  a.b(0x48, 0x83, 0xC4, 0x38);
  a.ret();

  // ── BITS 11: 8-Lane Vectorized List Operations (`fn_lanes`) ────────────
  // fn_lane_f(ecx = cellOff) -> xmm0 = f64 (0 cell -> 0.0)
  a.label('fn_lane_f');
  a.b(0x8B, 0x04, 0x0B);             // eax = [rbx + cellOff]
  a.b(0x85, 0xC0);
  a.jne('lf_load');
  a.b(0x66, 0x0F, 0x57, 0xC0);       // xorpd xmm0, xmm0
  a.ret();
  a.label('lf_load');
  a.b(0xF2, 0x0F, 0x10, 0x04, 0x03); // movsd xmm0, [rbx + eax]
  a.ret();

  // fn_lane_at(ecx = jobPairOff, edx = count) -> eax = firstCellOff or 0
  a.label('fn_lane_at');
  a.b(0x44, 0x8B, 0x04, 0x0B);       // r8d = list = [rbx + ecx]
  a.b(0x45, 0x85, 0xC0); a.je('la_bad');
  a.b(0x49, 0x8D, 0x40, 0x04);       // rax = uint32(list) + 4
  a.b(0x45, 0x89, 0xE9);             // r9 = hp (zero-ext: mov r9d, r13d)
  a.b(0x4C, 0x39, 0xC8); a.ja('la_bad');
  a.b(0x44, 0x8B, 0x4C, 0x0B, 0x04); // r9d = at = [rbx + ecx + 4]
  a.b(0x45, 0x85, 0xC9); a.jl('la_bad'); // at < 0 -> fail
  a.b(0x89, 0xD2);                   // rdx = uint32(count)
  a.b(0x49, 0x01, 0xD1);             // r9 = uint32(at) + uint32(count)
  a.b(0x42, 0x8B, 0x04, 0x03);       // rax = uint32([rbx + list]) (len)
  a.b(0x49, 0x39, 0xC1);             // cmp r9 (at + count), rax (len)
  a.ja('la_bad');
  a.b(0x8B, 0x44, 0x0B, 0x04);       // eax = at
  a.b(0xC1, 0xE0, 0x02);             // at * 4
  a.b(0x44, 0x01, 0xC0);             // list + at * 4
  a.b(0x83, 0xC0, 0x04);             // + 4
  a.ret();
  a.label('la_bad');
  a.b(0x31, 0xC0);
  a.ret();

  // fn_lane_two_f(ecx = op, xmm0 = x, xmm1 = y) -> xmm0
  a.label('fn_lane_two_f');
  a.b(0x83, 0xF9, 1); a.je('ltf_add');
  a.b(0x83, 0xF9, 7); a.je('ltf_add');
  a.b(0x83, 0xF9, 3); a.je('ltf_mul');
  a.b(0x83, 0xF9, 8); a.je('ltf_mul');
  a.b(0x83, 0xF9, 2); a.je('ltf_sub');
  a.b(0x83, 0xF9, 4); a.je('ltf_div');
  a.b(0x83, 0xF9, 5); a.je('ltf_min');
  // op == 6: select(x, y, x > y)
  a.b(0x66, 0x0F, 0x2E, 0xC1);       // ucomisd xmm0, xmm1
  a.jp('ltf_take_y');
  a.ja('ltf_ret');
  a.label('ltf_take_y');
  a.b(0xF2, 0x0F, 0x10, 0xC1);
  a.label('ltf_ret');
  a.ret();
  a.label('ltf_min');
  // select(x, y, x < y) => y > x
  a.b(0x66, 0x0F, 0x2E, 0xC8);       // ucomisd xmm1, xmm0
  a.jp('ltf_take_y');
  a.ja('ltf_ret');
  a.b(0xF2, 0x0F, 0x10, 0xC1);
  a.ret();
  a.label('ltf_add'); a.b(0xF2, 0x0F, 0x58, 0xC1); a.ret();
  a.label('ltf_sub'); a.b(0xF2, 0x0F, 0x5C, 0xC1); a.ret();
  a.label('ltf_mul'); a.b(0xF2, 0x0F, 0x59, 0xC1); a.ret();
  a.label('ltf_div'); a.b(0xF2, 0x0F, 0x5E, 0xC1); a.ret();

  // fn_lane_int(ecx = op, edx = x, r8d = y) -> eax
  a.label('fn_lane_int');
  a.b(0x89, 0xD0);                   // eax = x
  a.b(0x83, 0xF9, 1); a.je('li_add');
  a.b(0x83, 0xF9, 7); a.je('li_add');
  a.b(0x83, 0xF9, 3); a.je('li_mul');
  a.b(0x83, 0xF9, 8); a.je('li_mul');
  a.b(0x83, 0xF9, 2); a.je('li_sub');
  a.b(0x83, 0xF9, 4); a.je('li_div');
  a.b(0x83, 0xF9, 5); a.je('li_min');
  // op == 6: max(x, y)
  a.b(0x44, 0x39, 0xC0);             // cmp eax, r8d
  a.b(0x41, 0x0F, 0x4C, 0xC0);       // cmovl eax, r8d
  a.ret();
  a.label('li_min');
  a.b(0x44, 0x39, 0xC0);
  a.b(0x41, 0x0F, 0x4F, 0xC0);       // cmovg eax, r8d
  a.ret();
  a.label('li_add'); a.b(0x44, 0x01, 0xC0); a.ret();
  a.label('li_sub'); a.b(0x44, 0x29, 0xC0); a.ret();
  a.label('li_mul'); a.b(0x41, 0x0F, 0xAF, 0xC0); a.ret();
  a.label('li_div');
  a.b(0x45, 0x85, 0xC0); a.je('li_z');
  a.b(0x41, 0x83, 0xF8, 0xFF); a.jne('li_do_div');
  a.b(0xF7, 0xD8); a.ret();
  a.label('li_do_div');
  a.b(0x99); a.b(0x41, 0xF7, 0xF8); a.ret();
  a.label('li_z');
  a.b(0x31, 0xC0); a.ret();

  // fn_lane_x(ecx = op, edx = aCell, r8d = bCell) -> xmm0
  a.label('fn_lane_x');
  a.b(0x48, 0x83, 0xEC, 0x18);
  a.b(0x83, 0xF9, 17);
  a.je('lx_dot');
  a.b(0x89, 0xD1);
  a.call('fn_lane_f');
  a.b(0x48, 0x83, 0xC4, 0x18);
  a.ret();
  a.label('lx_dot');
  a.storeSp32(0x08, 8);              // save bCell
  a.b(0x89, 0xD1);
  a.call('fn_lane_f');
  a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x10); // save fa
  a.loadSp32(1, 0x08);
  a.call('fn_lane_f');
  a.b(0xF2, 0x0F, 0x59, 0x44, 0x24, 0x10); // mulsd xmm0, fa
  a.b(0x48, 0x83, 0xC4, 0x18);
  a.ret();

  // fn_lanes(ecx = what, edx = job) -> eax = 0 or -1
  // Frame: sub rsp, 0x78 (120 = 8 + 112 -> RSP % 16 == 0, all offsets <= 0x78 fit disp8!)
  //   0x00: what   0x04: job    0x08: op     0x0C: n
  //   0x10: d      0x14: a      0x18: b      0x1C: kCell
  //   0x20: end    0x24: eights 0x28: join   0x2C: idx/tmp
  //   0x30: fk (f64)            0x38..0x77: s0..s7 (8 * f64)
  a.label('fn_lanes');
  a.b(0x48, 0x83, 0xEC, 0x78);
  a.storeSp32(0x00, 1);              // what
  a.storeSp32(0x04, 2);              // job
  a.b(0x89, 0xC8);
  a.b(0x83, 0xE0, 31);               // op = what & 31
  a.storeSp32(0x08, 0);
  // Check job + 36 <= hp and [rbx + job] >= 8
  a.b(0x89, 0xD1);                   // rcx = uint32(job)
  a.b(0x48, 0x83, 0xC1, 36);
  a.b(0x44, 0x89, 0xEA);             // rdx = hp
  a.b(0x48, 0x39, 0xD1); a.ja('ln_fail');
  a.loadSp32(2, 0x04);               // edx = job
  a.b(0x83, 0x3C, 0x13, 0x08); a.jb('ln_fail');
  a.b(0x8B, 0x44, 0x13, 0x04);       // eax = n
  a.b(0x85, 0xC0); a.jl('ln_fail');
  a.storeSp32(0x0C, 0);              // n
  a.loadSp32(0, 0x08);               // op
  a.b(0x85, 0xC0); a.je('ln_fail');
  a.b(0x83, 0xF8, 19); a.ja('ln_fail');
  a.b(0x83, 0xF8, 10); a.jbe('ln_op_ok');
  a.b(0x83, 0xF8, 16); a.jb('ln_fail');
  a.label('ln_op_ok');
  a.b(0xC7, 0x44, 0x24, 0x14); a.u32(0); // a = 0
  a.b(0xC7, 0x44, 0x24, 0x18); a.u32(0); // b = 0
  a.b(0xC7, 0x44, 0x24, 0x1C); a.u32(0); // kCell = 0
  // d = fn_lane_at(job + 8, op >= 16 ? 1 : n)
  a.loadSp32(1, 0x04); a.b(0x83, 0xC1, 0x08);
  a.loadSp32(2, 0x0C);               // n
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 16); a.jb('ln_d_call');
  a.b(0xBA); a.u32(1);
  a.label('ln_d_call');
  a.call('fn_lane_at');
  a.b(0x85, 0xC0); a.je('ln_fail');
  a.storeSp32(0x10, 0);              // d
  // a (when op != 10)
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 10); a.je('ln_chk_b');
  a.loadSp32(1, 0x04); a.b(0x83, 0xC1, 16);
  a.loadSp32(2, 0x0C);
  a.call('fn_lane_at');
  a.b(0x85, 0xC0); a.je('ln_fail');
  a.storeSp32(0x14, 0);              // a
  // b (when op <= 6 || op == 9 || op == 17)
  a.label('ln_chk_b');
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 6);  a.jbe('ln_need_b');
  a.b(0x83, 0xF8, 9);  a.je('ln_need_b');
  a.b(0x83, 0xF8, 17); a.jne('ln_chk_k');
  a.label('ln_need_b');
  a.loadSp32(1, 0x04); a.b(0x83, 0xC1, 24);
  a.loadSp32(2, 0x0C);
  a.call('fn_lane_at');
  a.b(0x85, 0xC0); a.je('ln_fail');
  a.storeSp32(0x18, 0);              // b
  // k (when 7 <= op <= 10)
  a.label('ln_chk_k');
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 7);  a.jb('ln_chk_18');
  a.b(0x83, 0xF8, 10); a.ja('ln_chk_18');
  a.loadSp32(2, 0x04);
  a.b(0x8B, 0x4C, 0x13, 32);         // ecx = kList
  a.b(0x85, 0xC9); a.je('ln_fail');
  a.b(0x48, 0x8D, 0x41, 0x08);
  a.b(0x44, 0x89, 0xEA);
  a.b(0x48, 0x39, 0xD0); a.ja('ln_fail');
  a.b(0x83, 0x3C, 0x0B, 0x00); a.je('ln_fail');
  a.b(0x83, 0xC1, 0x04);
  a.storeSp32(0x1C, 1);              // kCell = kList + 4
  a.label('ln_chk_18');
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 18); a.jb('ln_mode');
  a.loadSp32(0, 0x0C);
  a.b(0x85, 0xC0); a.je('ln_fail');

  a.label('ln_mode');
  // end = d + n * 4
  a.loadSp32(0, 0x0C);
  a.b(0xC1, 0xE0, 0x02);
  a.loadSp32(1, 0x10);
  a.b(0x01, 0xC8);
  a.storeSp32(0x20, 0);              // end
  a.loadSp32(0, 0x00);               // what
  a.b(0xA8, 32);                     // test al, 32 (integer mode?)
  a.je('ln_float_mode');

  // ── Integer Lanes (`what & 32`) ────────────────────────────────────────
  a.b(0x31, 0xC0);
  a.loadSp32(1, 0x1C);               // kCell
  a.b(0x85, 0xC9); a.je('lni_k_set');
  a.b(0x8B, 0x04, 0x0B);             // kVal = [rbx + kCell]
  a.label('lni_k_set');
  a.storeSp32(0x30, 0);              // kVal at 0x30
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 16);
  a.jae('lni_reduce');
  a.label('lni_ew_lp');
  a.loadSp32(0, 0x10);               // d
  a.loadSp32(1, 0x20);               // end
  a.b(0x39, 0xC8); a.jae('ln_ok');
  a.b(0x31, 0xD2);                   // edx = x = 0
  a.loadSp32(1, 0x14);               // a
  a.b(0x85, 0xC9); a.je('lni_got_x');
  a.b(0x8B, 0x14, 0x0B);
  a.b(0x83, 0xC1, 0x04); a.storeSp32(0x14, 1);
  a.label('lni_got_x');
  a.loadSp32(8, 0x30);               // r8d = y = kVal
  a.loadSp32(1, 0x18);               // b
  a.b(0x85, 0xC9); a.je('lni_got_y');
  a.b(0x44, 0x8B, 0x04, 0x0B);
  a.b(0x83, 0xC1, 0x04); a.storeSp32(0x18, 1);
  a.label('lni_got_y');
  a.loadSp32(1, 0x08);               // ecx = op
  a.b(0x83, 0xF9, 8); a.ja('lni_ew_9');
  a.call('fn_lane_int');
  a.jmp('lni_ew_store');
  a.label('lni_ew_9');
  a.b(0x83, 0xF9, 9); a.jne('lni_ew_10');
  a.loadSp32(0, 0x30);
  a.b(0x41, 0x0F, 0xAF, 0xC0);       // y * kVal
  a.b(0x01, 0xD0);                   // x + y * kVal
  a.jmp('lni_ew_store');
  a.label('lni_ew_10');
  a.loadSp32(0, 0x30);               // kVal
  a.label('lni_ew_store');
  a.loadSp32(1, 0x10);
  a.b(0x89, 0x04, 0x0B);
  a.b(0x83, 0xC1, 0x04); a.storeSp32(0x10, 1);
  a.jmp('lni_ew_lp');

  a.label('lni_reduce');
  a.b(0x31, 0xC0);
  a.loadSp32(1, 0x08);
  a.b(0x83, 0xF9, 18); a.jb('lni_r_init');
  a.loadSp32(1, 0x14);
  a.b(0x8B, 0x04, 0x0B);             // r = [rbx + a]
  a.label('lni_r_init');
  a.storeSp32(0x2C, 0);              // r
  a.loadSp32(0, 0x0C); a.b(0xC1, 0xE0, 0x02);
  a.loadSp32(1, 0x14); a.b(0x01, 0xC8);
  a.storeSp32(0x20, 0);              // end = a + n*4
  a.label('lni_r_lp');
  a.loadSp32(1, 0x14);               // a
  a.loadSp32(2, 0x20);               // end
  a.b(0x39, 0xD1); a.jae('lni_r_done');
  a.b(0x8B, 0x14, 0x0B);             // edx = x = [rbx + a]
  a.b(0x83, 0xC1, 0x04); a.storeSp32(0x14, 1);
  a.loadSp32(1, 0x18);               // b
  a.b(0x85, 0xC9); a.je('lni_r_acc');
  a.b(0x0F, 0xAF, 0x14, 0x0B);       // imul edx, [rbx + b]
  a.b(0x83, 0xC1, 0x04); a.storeSp32(0x18, 1);
  a.label('lni_r_acc');
  a.loadSp32(1, 0x08);               // op
  a.b(0x83, 0xF9, 17); a.ja('lni_r_minmax');
  a.loadSp32(0, 0x2C);
  a.b(0x01, 0xD0);
  a.storeSp32(0x2C, 0);
  a.jmp('lni_r_lp');
  a.label('lni_r_minmax');
  a.b(0x83, 0xE9, 13);               // op - 13 (5 or 6)
  a.loadSp32(8, 0x2C);               // r8d = r
  a.call('fn_lane_int');
  a.storeSp32(0x2C, 0);
  a.jmp('lni_r_lp');
  a.label('lni_r_done');
  a.loadSp32(1, 0x10);               // d
  a.loadSp32(0, 0x2C);               // r
  a.b(0x89, 0x04, 0x0B);
  a.jmp('ln_ok');

  // ── Float `f64` Lanes (`(what & 32) == 0`) ─────────────────────────────
  a.label('ln_float_mode');
  a.b(0x66, 0x0F, 0x57, 0xC0);       // xmm0 = 0.0
  a.loadSp32(1, 0x1C);               // kCell
  a.b(0x85, 0xC9); a.je('lnf_k_set');
  a.call('fn_lane_f');
  a.label('lnf_k_set');
  a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x30); // fk = [rsp+0x30]
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 16);
  a.jae('lnf_reduce');

  a.label('lnf_ew_lp');
  a.loadSp32(0, 0x10);
  a.loadSp32(1, 0x20);
  a.b(0x39, 0xC8); a.jae('ln_ok');
  a.b(0xF2, 0x0F, 0x10, 0x44, 0x24, 0x30); // xmm0 = fk
  a.loadSp32(1, 0x14);                     // a
  a.b(0x85, 0xC9); a.je('lnf_got_x');
  a.call('fn_lane_f');
  a.loadSp32(1, 0x14); a.b(0x83, 0xC1, 0x04); a.storeSp32(0x14, 1);
  a.label('lnf_got_x');
  a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x38); // save fr
  a.b(0xF2, 0x0F, 0x10, 0x44, 0x24, 0x30); // xmm0 = fk
  a.loadSp32(1, 0x18);                     // b
  a.b(0x85, 0xC9); a.je('lnf_got_y');
  a.call('fn_lane_f');
  a.loadSp32(1, 0x18); a.b(0x83, 0xC1, 0x04); a.storeSp32(0x18, 1);
  a.label('lnf_got_y');
  a.b(0xF2, 0x0F, 0x10, 0xC8);             // xmm1 = fy
  a.b(0xF2, 0x0F, 0x10, 0x44, 0x24, 0x38); // xmm0 = fr
  a.loadSp32(1, 0x08);                     // op
  a.b(0x83, 0xF9, 8); a.ja('lnf_ew_9');
  a.call('fn_lane_two_f');
  a.jmp('lnf_ew_box');
  a.label('lnf_ew_9');
  a.b(0x83, 0xF9, 9); a.jne('lnf_ew_10');
  a.b(0xF2, 0x0F, 0x59, 0x4C, 0x24, 0x30); // fy * fk
  a.b(0xF2, 0x0F, 0x58, 0xC1);             // fr + fy * fk
  a.jmp('lnf_ew_box');
  a.label('lnf_ew_10');
  a.b(0xF2, 0x0F, 0x10, 0x44, 0x24, 0x30); // fk
  a.label('lnf_ew_box');
  a.call('fn_box_f64');
  a.loadSp32(1, 0x10);
  a.b(0x89, 0x04, 0x0B);
  a.b(0x83, 0xC1, 0x04); a.storeSp32(0x10, 1);
  a.jmp('lnf_ew_lp');

  // 8-lane pairwise f64 reduction tree matching `seed.wat` lines 445-508 bit-for-bit
  a.label('lnf_reduce');
  for (let lane = 0; lane < 8; lane++) {
    a.b(0x48, 0xC7, 0x44, 0x24, 0x38 + lane * 8, 0, 0, 0, 0); // s0..s7 = 0.0
  }
  a.loadSp32(0, 0x0C); a.b(0xC1, 0xE0, 0x02);
  a.loadSp32(1, 0x14); a.b(0x01, 0xC8);
  a.storeSp32(0x20, 0);                    // end = a + n*4
  a.loadSp32(0, 0x0C); a.b(0x83, 0xE0, 0xF8); a.b(0xC1, 0xE0, 0x02);
  a.b(0x01, 0xC8);
  a.storeSp32(0x24, 0);                    // eights = a + (n & -8)*4
  a.b(0xB8); a.u32(1);
  a.storeSp32(0x28, 0);                    // join = 1
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 18);
  a.jb('lnf_sum8_lp');
  // op >= 18: join = op - 13
  a.b(0x83, 0xE8, 13);
  a.storeSp32(0x28, 0);
  a.loadSp32(0, 0x14);
  a.loadSp32(1, 0x24);
  a.b(0x39, 0xC8); a.jae('lnf_tree');
  for (let lane = 0; lane < 8; lane++) {
    a.loadSp32(1, 0x14);
    if (lane > 0) a.b(0x83, 0xC1, lane * 4);
    a.call('fn_lane_f');
    a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x38 + lane * 8);
  }
  a.loadSp32(0, 0x14); a.b(0x83, 0xC0, 32); a.storeSp32(0x14, 0);
  a.label('lnf_mm8_lp');
  a.loadSp32(0, 0x14); a.loadSp32(1, 0x24);
  a.b(0x39, 0xC8); a.jae('lnf_tree');
  for (let lane = 0; lane < 8; lane++) {
    a.loadSp32(1, 0x14);
    if (lane > 0) a.b(0x83, 0xC1, lane * 4);
    a.call('fn_lane_f');
    a.b(0xF2, 0x0F, 0x10, 0x4C, 0x24, 0x38 + lane * 8);
    a.loadSp32(1, 0x28);
    a.call('fn_lane_two_f');
    a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x38 + lane * 8);
  }
  a.loadSp32(0, 0x14); a.b(0x83, 0xC0, 32); a.storeSp32(0x14, 0);
  a.jmp('lnf_mm8_lp');

  a.label('lnf_sum8_lp');
  a.loadSp32(0, 0x14); a.loadSp32(1, 0x24);
  a.b(0x39, 0xC8); a.jae('lnf_tree');
  for (let lane = 0; lane < 8; lane++) {
    a.loadSp32(1, 0x08);             // op
    a.loadSp32(2, 0x14);             // a
    if (lane > 0) a.b(0x83, 0xC2, lane * 4);
    a.loadSp32(8, 0x18);             // b
    if (lane > 0) a.b(0x41, 0x83, 0xC0, lane * 4);
    a.call('fn_lane_x');
    a.b(0xF2, 0x0F, 0x58, 0x44, 0x24, 0x38 + lane * 8);
    a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x38 + lane * 8);
  }
  a.loadSp32(0, 0x14); a.b(0x83, 0xC0, 32); a.storeSp32(0x14, 0);
  a.loadSp32(0, 0x18); a.b(0x83, 0xC0, 32); a.storeSp32(0x18, 0);
  a.jmp('lnf_sum8_lp');

  a.label('lnf_tree');
  const emitTreePair = (offA, offB, dstOff) => {
    a.b(0xF2, 0x0F, 0x10, 0x44, 0x24, offA);
    a.b(0xF2, 0x0F, 0x10, 0x4C, 0x24, offB);
    a.loadSp32(1, 0x28);
    a.call('fn_lane_two_f');
    a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, dstOff);
  };
  emitTreePair(0x38 + 0 * 8, 0x38 + 4 * 8, 0x38 + 0 * 8); // s0 = join(s0, s4)
  emitTreePair(0x38 + 2 * 8, 0x38 + 6 * 8, 0x38 + 2 * 8); // s2 = join(s2, s6)
  emitTreePair(0x38 + 0 * 8, 0x38 + 2 * 8, 0x38 + 0 * 8); // s0 = join(s0, s2)
  emitTreePair(0x38 + 1 * 8, 0x38 + 5 * 8, 0x38 + 1 * 8); // s1 = join(s1, s5)
  emitTreePair(0x38 + 3 * 8, 0x38 + 7 * 8, 0x38 + 3 * 8); // s3 = join(s3, s7)
  emitTreePair(0x38 + 1 * 8, 0x38 + 3 * 8, 0x38 + 1 * 8); // s1 = join(s1, s3)
  emitTreePair(0x38 + 0 * 8, 0x38 + 1 * 8, 0x38 + 0 * 8); // fr in s0 (0x38)

  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 18); a.jb('lnf_tail_lp');
  a.loadSp32(0, 0x0C);
  a.b(0x83, 0xF8, 8); a.jae('lnf_tail_lp');
  a.loadSp32(1, 0x14);
  a.call('fn_lane_f');
  a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x38);
  a.loadSp32(0, 0x14); a.b(0x83, 0xC0, 0x04); a.storeSp32(0x14, 0);

  a.label('lnf_tail_lp');
  a.loadSp32(0, 0x14); a.loadSp32(1, 0x20);
  a.b(0x39, 0xC8); a.jae('lnf_r_done');
  a.loadSp32(0, 0x08);
  a.b(0x83, 0xF8, 18); a.jb('lnf_tail_sum');
  a.loadSp32(1, 0x14);
  a.call('fn_lane_f');
  a.b(0xF2, 0x0F, 0x10, 0x4C, 0x24, 0x38);
  a.loadSp32(1, 0x28);
  a.call('fn_lane_two_f');
  a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x38);
  a.jmp('lnf_tail_step');
  a.label('lnf_tail_sum');
  a.loadSp32(1, 0x08);
  a.loadSp32(2, 0x14);
  a.loadSp32(8, 0x18);
  a.call('fn_lane_x');
  a.b(0xF2, 0x0F, 0x58, 0x44, 0x24, 0x38);
  a.b(0xF2, 0x0F, 0x11, 0x44, 0x24, 0x38);
  a.label('lnf_tail_step');
  a.loadSp32(0, 0x14); a.b(0x83, 0xC0, 0x04); a.storeSp32(0x14, 0);
  a.loadSp32(0, 0x18); a.b(0x83, 0xC0, 0x04); a.storeSp32(0x18, 0);
  a.jmp('lnf_tail_lp');

  a.label('lnf_r_done');
  a.b(0xF2, 0x0F, 0x10, 0x44, 0x24, 0x38);
  a.call('fn_box_f64');
  a.loadSp32(1, 0x10);
  a.b(0x89, 0x04, 0x0B);

  a.label('ln_ok');
  a.b(0x31, 0xC0);
  a.b(0x48, 0x83, 0xC4, 0x78);
  a.ret();
  a.label('ln_fail');
  a.b(0xB8, 0xFF, 0xFF, 0xFF, 0xFF);
  a.b(0x48, 0x83, 0xC4, 0x78);
  a.ret();

  return a.finalize();
}
