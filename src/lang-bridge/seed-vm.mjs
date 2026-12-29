// Shared WASM Seed VM host primitives (float math and linear-memory string/blob marshaling).

export const FMATH_OPS = [
  Math.sin,
  Math.cos,
  Math.tan,
  Math.exp,
  Math.log,
  (a, b) => Math.pow(a, b),
];

export function applyFmath(op, a, b) {
  const fn = FMATH_OPS[op];
  return fn ? fn(a, b) : NaN;
}

export function writeBlobToMemory(mem, allocStr, bytes) {
  const dst = allocStr(bytes.length);
  new Uint8Array(mem.buffer, dst + 4, bytes.length).set(bytes);
  return dst;
}

export function readSliceFromMemory(mem, ptr, len) {
  return new Uint8Array(mem.buffer, ptr, len);
}

const TEXT_BASE = 0x100000;   // where the program's own texts are while it runs
const HEAP_BASE = 0x1990000;
const TOME_MAGIC = 0x7FED10E5;
const CLOS_MAGIC = 0x7FC105E5;

/**
 * What an uncaught `throw` threw, as text for an error message, or null when
 * the program did not end that way. An uncaught throw makes `run()` trap, so
 * hosts ask here in the `catch`. `poolLength` is the size of the program's
 * string pool. `thrown_text` in sdev-vm.c does the same.
 *
 * The compiler says when a value is a number, a decimal or a list. Any other
 * value is a text, or one it could not follow (`throw x` with a parameter x),
 * and then only its place in memory tells the two apart.
 */
export function thrownText(exports, poolLength) {
  const kind = exports.thrown_kind ? exports.thrown_kind() : -1;
  if (kind < 0) return null;
  const value = exports.thrown();       // a cell of 64 bits, as a BigInt
  // a place is 32 bits wide, extended with its sign; 1 is none
  const at = BigInt.asIntN(32, value) === value ? Number(BigInt.asUintN(32, value)) : 1;
  const { buffer } = exports.memory;
  const view = new DataView(buffer);
  const LIST = 'the program threw a list';
  if (kind === 1) return String(value);
  if (kind === 2) return String(view.getFloat64(at, true));
  if (kind === 3) return LIST;
  // where only decimals lie: see $alloc_f in seed.wat
  if (at >= HEAP_BASE && at % 4 === 2 && at + 8 <= exports.dbg_hp() >>> 0) return String(view.getFloat64(at, true));
  if (at >= TEXT_BASE && at < HEAP_BASE) {
    let p = TEXT_BASE;
    while (p < at && p < TEXT_BASE + poolLength) p += 4 + view.getUint32(p, true);
    if (p !== at || at >= TEXT_BASE + poolLength) return String(value);
  } else if (at < HEAP_BASE || at % 4 !== 0 || at + 4 > exports.dbg_hp() >>> 0) return String(value);
  const size = view.getUint32(at, true);
  if (size === TOME_MAGIC) return 'the program threw a tome';
  if (size === CLOS_MAGIC) return 'the program threw a function';
  if (at >= HEAP_BASE && at + 4 + size > exports.dbg_hp() >>> 0) return String(value);
  const bytes = new Uint8Array(buffer, at + 4, size);
  if (bytes.includes(0)) return LIST;
  return size ? new TextDecoder().decode(bytes) : 'the program threw an empty text';
}
