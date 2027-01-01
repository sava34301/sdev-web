// =========================================================================
// sdev v1 / sdev:ai built-ins: Strided N-D Tensor Engine (`Float64Array`)
// (`src/lang/builtins/tensor.ts`)
// -------------------------------------------------------------------------
// Contiguous `Float64Array`-backed port of `lang/stdlib/v2/tensor.sdev` with
// zero-copy strided views (`tensor_transpose`, `tensor_slice_axis`,
// contiguous `tensor_reshape`), NumPy right-aligned broadcasting, batched
// `tensor_matmul`, and exact 8-lane pairwise IEEE-754 reductions matching
// Seed VM (`BITS 11`), Win64 PE32+ `.exe`, and `public/sdev-interpreter.py`.
// =========================================================================

import { SDEV_TEXT_HOOK, type SdevFunction } from './utils';
import { SdevError } from '../core/errors';

export interface SdevTensor {
  readonly __sdev_tensor__: true;
  readonly shape: number[];
  readonly strides: number[];
  readonly offset: number;
  readonly buf: Float64Array;
  readonly isContig: boolean;
}

export function isSdevTensor(v: unknown): v is SdevTensor {
  return Boolean(
    v &&
      typeof v === 'object' &&
      (v as SdevTensor).__sdev_tensor__ === true &&
      (v as SdevTensor).buf instanceof Float64Array,
  );
}

function asInt(v: unknown, label = 'integer'): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.trunc(v) !== v) {
    throw new Error(`expected ${label}, got ${String(v)}`);
  }
  return v;
}

function asF64(v: unknown): number {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v !== 'number' || Number.isNaN(v) && typeof v !== 'number') {
    throw new Error(`expected number, got ${String(v)}`);
  }
  return v;
}

function parseShape(raw: unknown): number[] {
  if (!Array.isArray(raw) || raw.length < 1) {
    throw new Error('tensor shape cannot be empty');
  }
  const sh = new Array<number>(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const d = asInt(raw[i], 'dimension');
    if (d < 1) throw new Error('tensor dimensions must be positive');
    sh[i] = d;
  }
  return sh;
}

function shapeSize(shape: readonly number[]): number {
  let total = 1;
  for (let i = 0; i < shape.length; i++) total *= shape[i];
  return total;
}

function rowStrides(shape: readonly number[]): number[] {
  const nd = shape.length;
  const st = new Array<number>(nd);
  let acc = 1;
  for (let i = nd - 1; i >= 0; i--) {
    st[i] = acc;
    acc *= shape[i];
  }
  return st;
}

function checkContig(shape: readonly number[], strides: readonly number[]): boolean {
  let exp = 1;
  for (let i = shape.length - 1; i >= 0; i--) {
    const d = shape[i];
    if (d > 1) {
      if (strides[i] !== exp) return false;
      exp *= d;
    }
  }
  return true;
}

function sameShape(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function makeTensor(
  shape: number[],
  strides: number[],
  offset: number,
  buf: Float64Array,
  isContig: boolean,
): SdevTensor {
  const t: SdevTensor & { [SDEV_TEXT_HOOK]?: () => string } = {
    __sdev_tensor__: true,
    shape,
    strides,
    offset,
    buf,
    isContig,
  };
  Object.defineProperty(t, SDEV_TEXT_HOOK, {
    value: () => tensor_format(t),
    enumerable: false,
  });
  return t;
}

function ensureTensor(v: unknown, fnName: string): SdevTensor {
  if (isSdevTensor(v)) return v;
  // Also accept v2 5-tuple `[shape, strides, offset, data, is_contig]` seamlessly
  if (
    Array.isArray(v) &&
    v.length === 5 &&
    Array.isArray(v[0]) &&
    Array.isArray(v[1]) &&
    typeof v[2] === 'number' &&
    Array.isArray(v[3])
  ) {
    const shape = parseShape(v[0]);
    const strides = (v[1] as unknown[]).map((x) => asInt(x, 'stride'));
    const offset = asInt(v[2], 'offset');
    const buf = Float64Array.from((v[3] as unknown[]).map(asF64));
    return makeTensor(shape, strides, offset, buf, checkContig(shape, strides));
  }
  throw new Error(`${fnName}: expected a tensor`);
}

function physAt(
  shape: readonly number[],
  strides: readonly number[],
  offset: number,
  lin: number,
): number {
  let rem = lin;
  let phys = offset;
  for (let i = shape.length - 1; i >= 0; i--) {
    const d = shape[i];
    const c = rem % d;
    rem = Math.trunc(rem / d);
    phys += c * strides[i];
  }
  return phys;
}

function flatIdx(t: SdevTensor, coordsRaw: unknown): number {
  if (!Array.isArray(coordsRaw) || coordsRaw.length !== t.shape.length) {
    throw new Error('tensor index rank mismatch');
  }
  let phys = t.offset;
  for (let i = 0; i < t.shape.length; i++) {
    const d = t.shape[i];
    let c = asInt(coordsRaw[i], 'index');
    if (c < 0) c += d;
    if (c < 0 || c >= d) throw new Error('tensor index out of bounds');
    phys += c * t.strides[i];
  }
  return phys;
}

/**
 * Exact 8-lane pairwise `f64` sum matching `seed.wat` `$lanes` op 16/17
 * and `codegen-win64.mjs` `fn_lanes` down to the last IEEE-754 bit.
 */
function sum8Contig(buf: Float64Array, off: number, n: number): number {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0, s6 = 0, s7 = 0;
  const eights = n & -8;
  let i = 0;
  for (; i < eights; i += 8) {
    const p = off + i;
    s0 += buf[p];
    s1 += buf[p + 1];
    s2 += buf[p + 2];
    s3 += buf[p + 3];
    s4 += buf[p + 4];
    s5 += buf[p + 5];
    s6 += buf[p + 6];
    s7 += buf[p + 7];
  }
  let fr = ((s0 + s4) + (s2 + s6)) + ((s1 + s5) + (s3 + s7));
  for (; i < n; i++) fr += buf[off + i];
  return fr;
}

function dot8Contig(a: Float64Array, offA: number, b: Float64Array, offB: number, n: number): number {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0, s6 = 0, s7 = 0;
  const eights = n & -8;
  let i = 0;
  for (; i < eights; i += 8) {
    const pa = offA + i;
    const pb = offB + i;
    s0 += a[pa] * b[pb];
    s1 += a[pa + 1] * b[pb + 1];
    s2 += a[pa + 2] * b[pb + 2];
    s3 += a[pa + 3] * b[pb + 3];
    s4 += a[pa + 4] * b[pb + 4];
    s5 += a[pa + 5] * b[pb + 5];
    s6 += a[pa + 6] * b[pb + 6];
    s7 += a[pa + 7] * b[pb + 7];
  }
  let fr = ((s0 + s4) + (s2 + s6)) + ((s1 + s5) + (s3 + s7));
  for (; i < n; i++) fr += a[offA + i] * b[offB + i];
  return fr;
}

// ---- Exported Tensor Primitives --------------------------------------------

export function tensor_create(dataRaw: unknown, shapeRaw: unknown): SdevTensor {
  const sh = parseShape(shapeRaw);
  const total = shapeSize(sh);
  if (!Array.isArray(dataRaw) || dataRaw.length !== total) {
    throw new Error('tensor_create: data size does not match shape');
  }
  const buf = new Float64Array(total);
  for (let i = 0; i < total; i++) buf[i] = asF64(dataRaw[i]);
  return makeTensor(sh, rowStrides(sh), 0, buf, true);
}

function flattenNested(
  node: unknown,
  shape: readonly number[],
  depth: number,
  dst: Float64Array,
  cursor: { i: number },
): void {
  const d = shape[depth];
  if (!Array.isArray(node) || node.length !== d) {
    throw new Error('tensor_from_nested: nested list shape mismatch');
  }
  if (depth === shape.length - 1) {
    for (let i = 0; i < d; i++) dst[cursor.i++] = asF64(node[i]);
    return;
  }
  for (let i = 0; i < d; i++) flattenNested(node[i], shape, depth + 1, dst, cursor);
}

export function tensor_from_nested(nested: unknown, shapeRaw: unknown): SdevTensor {
  const sh = parseShape(shapeRaw);
  const total = shapeSize(sh);
  const buf = new Float64Array(total);
  flattenNested(nested, sh, 0, buf, { i: 0 });
  return makeTensor(sh, rowStrides(sh), 0, buf, true);
}

export function tensor_full(shapeRaw: unknown, valRaw: unknown): SdevTensor {
  const sh = parseShape(shapeRaw);
  const total = shapeSize(sh);
  const buf = new Float64Array(total);
  buf.fill(asF64(valRaw));
  return makeTensor(sh, rowStrides(sh), 0, buf, true);
}

export function tensor_zeros(shapeRaw: unknown): SdevTensor {
  const sh = parseShape(shapeRaw);
  return makeTensor(sh, rowStrides(sh), 0, new Float64Array(shapeSize(sh)), true);
}

export function tensor_ones(shapeRaw: unknown): SdevTensor {
  return tensor_full(shapeRaw, 1.0);
}

export function tensor_arange(startRaw: unknown, stopRaw: unknown, stepRaw: unknown): SdevTensor {
  const start = asF64(startRaw);
  const stop = asF64(stopRaw);
  const step = asF64(stepRaw);
  if (step === 0) throw new Error('tensor_arange: step cannot be zero');
  let n = 0;
  let cur = start;
  if (step > 0) {
    while (cur < stop) { n++; cur = start + n * step; }
  } else {
    while (cur > stop) { n++; cur = start + n * step; }
  }
  if (n < 1) throw new Error('tensor_arange: empty range');
  const buf = new Float64Array(n);
  for (let i = 0; i < n; i++) buf[i] = start + i * step;
  return makeTensor([n], [1], 0, buf, true);
}

export function tensor_eye(nRaw: unknown): SdevTensor {
  const n = asInt(nRaw, 'n');
  if (n < 1) throw new Error('tensor_eye: n must be positive');
  const buf = new Float64Array(n * n);
  for (let i = 0; i < n; i++) buf[i * n + i] = 1.0;
  return makeTensor([n, n], [n, 1], 0, buf, true);
}

export function tensor_shape(tRaw: unknown): number[] {
  return [...ensureTensor(tRaw, 'tensor_shape').shape];
}

export function tensor_strides(tRaw: unknown): number[] {
  return [...ensureTensor(tRaw, 'tensor_strides').strides];
}

export function tensor_ndim(tRaw: unknown): number {
  return ensureTensor(tRaw, 'tensor_ndim').shape.length;
}

export function tensor_size(tRaw: unknown): number {
  return shapeSize(ensureTensor(tRaw, 'tensor_size').shape);
}

export function tensor_is_contiguous(tRaw: unknown): number {
  return ensureTensor(tRaw, 'tensor_is_contiguous').isContig ? 1 : 0;
}

export function tensor_get(tRaw: unknown, coordsRaw: unknown): number {
  const t = ensureTensor(tRaw, 'tensor_get');
  return t.buf[flatIdx(t, coordsRaw)];
}

export function tensor_set(tRaw: unknown, coordsRaw: unknown, valRaw: unknown): SdevTensor {
  const t = ensureTensor(tRaw, 'tensor_set');
  t.buf[flatIdx(t, coordsRaw)] = asF64(valRaw);
  return t;
}

export function tensor_transpose(tRaw: unknown): SdevTensor {
  const t = ensureTensor(tRaw, 'tensor_transpose');
  const nsh = [...t.shape].reverse();
  const nst = [...t.strides].reverse();
  return makeTensor(nsh, nst, t.offset, t.buf, checkContig(nsh, nst));
}

export function tensor_slice_axis(
  tRaw: unknown,
  axisRaw: unknown,
  startRaw: unknown,
  stopRaw: unknown,
): SdevTensor {
  const t = ensureTensor(tRaw, 'tensor_slice_axis');
  const nd = t.shape.length;
  let ax = asInt(axisRaw, 'axis');
  if (ax < 0) ax += nd;
  if (ax < 0 || ax >= nd) throw new Error('tensor_slice_axis: axis out of range');
  const dim = t.shape[ax];
  let s0 = asInt(startRaw, 'start');
  let s1 = asInt(stopRaw, 'stop');
  if (s0 < 0) s0 += dim;
  if (s1 < 0) s1 += dim;
  if (s0 < 0 || s1 > dim || s0 >= s1) throw new Error('tensor_slice_axis: invalid slice bounds');
  const nsh = [...t.shape];
  const nst = [...t.strides];
  nsh[ax] = s1 - s0;
  const noff = t.offset + s0 * t.strides[ax];
  return makeTensor(nsh, nst, noff, t.buf, checkContig(nsh, nst));
}

export function tensor_contiguous(tRaw: unknown): SdevTensor {
  const t = ensureTensor(tRaw, 'tensor_contiguous');
  const total = shapeSize(t.shape);
  if (t.isContig && t.offset === 0 && t.buf.length === total) return t;
  const out = new Float64Array(total);
  if (t.isContig) {
    out.set(t.buf.subarray(t.offset, t.offset + total));
    return makeTensor([...t.shape], rowStrides(t.shape), 0, out, true);
  }
  for (let lin = 0; lin < total; lin++) {
    out[lin] = t.buf[physAt(t.shape, t.strides, t.offset, lin)];
  }
  return makeTensor([...t.shape], rowStrides(t.shape), 0, out, true);
}

export function tensor_reshape(tRaw: unknown, newShapeRaw: unknown): SdevTensor {
  const t = ensureTensor(tRaw, 'tensor_reshape');
  const total = shapeSize(t.shape);
  if (!Array.isArray(newShapeRaw) || newShapeRaw.length < 1) {
    throw new Error('tensor_reshape: shape cannot be empty');
  }
  const sh = new Array<number>(newShapeRaw.length);
  let negAt = -1;
  let known = 1;
  for (let i = 0; i < newShapeRaw.length; i++) {
    const d = asInt(newShapeRaw[i], 'dimension');
    if (d === -1) {
      if (negAt >= 0) throw new Error('tensor_reshape: at most one dimension can be -1');
      negAt = i;
      sh[i] = 1;
    } else {
      if (d < 1) throw new Error('tensor_reshape: invalid dimension');
      sh[i] = d;
      known *= d;
    }
  }
  if (negAt >= 0) {
    if (total % known !== 0) throw new Error('tensor_reshape: cannot infer dimension for size');
    sh[negAt] = Math.trunc(total / known);
    known = total;
  }
  if (known !== total) throw new Error('tensor_reshape: total size mismatch');
  if (t.isContig) return makeTensor(sh, rowStrides(sh), t.offset, t.buf, true);
  const c = tensor_contiguous(t);
  return makeTensor(sh, rowStrides(sh), 0, c.buf, true);
}

function buildListRec(
  shape: readonly number[],
  strides: readonly number[],
  src: Float64Array,
  depth: number,
  baseOff: number,
): unknown[] {
  const d = shape[depth];
  const st = strides[depth];
  const out = new Array<unknown>(d);
  if (depth === shape.length - 1) {
    for (let i = 0; i < d; i++) out[i] = src[baseOff + i * st];
    return out;
  }
  for (let i = 0; i < d; i++) {
    out[i] = buildListRec(shape, strides, src, depth + 1, baseOff + i * st);
  }
  return out;
}

export function tensor_to_list(tRaw: unknown): unknown[] {
  const t = ensureTensor(tRaw, 'tensor_to_list');
  return buildListRec(t.shape, t.strides, t.buf, 0, t.offset);
}

function fmtScalar(v: number): string {
  if (Object.is(v, -0)) return '0';
  return String(v);
}

function fmtRec(
  shape: readonly number[],
  strides: readonly number[],
  src: Float64Array,
  depth: number,
  baseOff: number,
): string {
  const d = shape[depth];
  const st = strides[depth];
  const parts = new Array<string>(d);
  if (depth === shape.length - 1) {
    for (let i = 0; i < d; i++) parts[i] = fmtScalar(src[baseOff + i * st]);
    return `[${parts.join(', ')}]`;
  }
  for (let i = 0; i < d; i++) {
    parts[i] = fmtRec(shape, strides, src, depth + 1, baseOff + i * st);
  }
  return `[${parts.join(', ')}]`;
}

export function tensor_format(tRaw: unknown): string {
  const t = ensureTensor(tRaw, 'tensor_format');
  return fmtRec(t.shape, t.strides, t.buf, 0, t.offset);
}

function binaryOp(op: 1 | 2 | 3 | 4, aRaw: unknown, bRaw: unknown): SdevTensor {
  const a = ensureTensor(aRaw, 'tensor_op');
  const b = ensureTensor(bRaw, 'tensor_op');
  if (sameShape(a.shape, b.shape) && a.isContig && b.isContig) {
    const sh = [...a.shape];
    const total = shapeSize(sh);
    const out = new Float64Array(total);
    const ba = a.buf, bb = b.buf, oa = a.offset, ob = b.offset;
    if (op === 1) for (let i = 0; i < total; i++) out[i] = ba[oa + i] + bb[ob + i];
    else if (op === 2) for (let i = 0; i < total; i++) out[i] = ba[oa + i] - bb[ob + i];
    else if (op === 3) for (let i = 0; i < total; i++) out[i] = ba[oa + i] * bb[ob + i];
    else for (let i = 0; i < total; i++) out[i] = ba[oa + i] / bb[ob + i];
    return makeTensor(sh, rowStrides(sh), 0, out, true);
  }
  const na = a.shape.length;
  const nb = b.shape.length;
  const nd = Math.max(na, nb);
  const osh = new Array<number>(nd);
  const bsta = new Array<number>(nd);
  const bstb = new Array<number>(nd);
  for (let i = 0; i < nd; i++) {
    const da = i >= nd - na ? a.shape[i - (nd - na)] : 1;
    const sta = i >= nd - na ? a.strides[i - (nd - na)] : 0;
    const db = i >= nd - nb ? b.shape[i - (nd - nb)] : 1;
    const stb = i >= nd - nb ? b.strides[i - (nd - nb)] : 0;
    if (da !== db && da !== 1 && db !== 1) throw new Error('tensor shapes cannot broadcast');
    osh[i] = Math.max(da, db);
    bsta[i] = da === 1 ? 0 : sta;
    bstb[i] = db === 1 ? 0 : stb;
  }
  const total = shapeSize(osh);
  const out = new Float64Array(total);
  for (let lin = 0; lin < total; lin++) {
    const va = a.buf[physAt(osh, bsta, a.offset, lin)];
    const vb = b.buf[physAt(osh, bstb, b.offset, lin)];
    out[lin] = op === 1 ? va + vb : op === 2 ? va - vb : op === 3 ? va * vb : va / vb;
  }
  return makeTensor(osh, rowStrides(osh), 0, out, true);
}

export function tensor_add(a: unknown, b: unknown): SdevTensor { return binaryOp(1, a, b); }
export function tensor_sub(a: unknown, b: unknown): SdevTensor { return binaryOp(2, a, b); }
export function tensor_mul(a: unknown, b: unknown): SdevTensor { return binaryOp(3, a, b); }
export function tensor_div(a: unknown, b: unknown): SdevTensor { return binaryOp(4, a, b); }

export function tensor_add_scalar(tRaw: unknown, kRaw: unknown): SdevTensor {
  const c = tensor_contiguous(tRaw);
  const k = asF64(kRaw);
  const total = shapeSize(c.shape);
  const out = new Float64Array(total);
  for (let i = 0; i < total; i++) out[i] = c.buf[c.offset + i] + k;
  return makeTensor([...c.shape], rowStrides(c.shape), 0, out, true);
}

export function tensor_scale(tRaw: unknown, kRaw: unknown): SdevTensor {
  const c = tensor_contiguous(tRaw);
  const k = asF64(kRaw);
  const total = shapeSize(c.shape);
  const out = new Float64Array(total);
  for (let i = 0; i < total; i++) out[i] = c.buf[c.offset + i] * k;
  return makeTensor([...c.shape], rowStrides(c.shape), 0, out, true);
}

export function tensor_relu(tRaw: unknown): SdevTensor {
  const c = tensor_contiguous(tRaw);
  const total = shapeSize(c.shape);
  const out = new Float64Array(total);
  for (let i = 0; i < total; i++) {
    const v = c.buf[c.offset + i];
    out[i] = v > 0 ? v : 0;
  }
  return makeTensor([...c.shape], rowStrides(c.shape), 0, out, true);
}

export function tensor_sum(tRaw: unknown): number {
  const c = tensor_contiguous(tRaw);
  return sum8Contig(c.buf, c.offset, shapeSize(c.shape));
}

export function tensor_mean(tRaw: unknown): number {
  const c = tensor_contiguous(tRaw);
  const total = shapeSize(c.shape);
  return sum8Contig(c.buf, c.offset, total) / total;
}

export function tensor_min(tRaw: unknown): number {
  const c = tensor_contiguous(tRaw);
  const total = shapeSize(c.shape);
  let best = c.buf[c.offset];
  for (let i = 1; i < total; i++) {
    const v = c.buf[c.offset + i];
    if (v < best) best = v;
  }
  return best;
}

export function tensor_max(tRaw: unknown): number {
  const c = tensor_contiguous(tRaw);
  const total = shapeSize(c.shape);
  let best = c.buf[c.offset];
  for (let i = 1; i < total; i++) {
    const v = c.buf[c.offset + i];
    if (v > best) best = v;
  }
  return best;
}

export function tensor_dot(aRaw: unknown, bRaw: unknown): number {
  const a = ensureTensor(aRaw, 'tensor_dot');
  const b = ensureTensor(bRaw, 'tensor_dot');
  if (a.shape.length !== 1 || b.shape.length !== 1) {
    throw new Error('tensor_dot requires 1D tensors');
  }
  if (a.shape[0] !== b.shape[0]) throw new Error('tensor_dot: length mismatch');
  const ca = tensor_contiguous(a);
  const cb = tensor_contiguous(b);
  return dot8Contig(ca.buf, ca.offset, cb.buf, cb.offset, a.shape[0]);
}

function matmul2d(
  ca: Float64Array,
  offA: number,
  cbt: Float64Array,
  offBt: number,
  m: number,
  k: number,
  n: number,
  dst: Float64Array,
  dstOff: number,
): void {
  for (let r = 0; r < m; r++) {
    const rowA = offA + r * k;
    for (let c = 0; c < n; c++) {
      dst[dstOff + r * n + c] = dot8Contig(ca, rowA, cbt, offBt + c * k, k);
    }
  }
}

export function tensor_matmul(aRaw: unknown, bRaw: unknown): SdevTensor {
  const a = ensureTensor(aRaw, 'tensor_matmul');
  const b = ensureTensor(bRaw, 'tensor_matmul');
  let na = a.shape.length;
  let nb = b.shape.length;
  if (na === 1 && nb === 1) {
    throw new Error('tensor_matmul requires at least one 2D+ tensor; use tensor_dot for 1D');
  }
  if (na === 1 && nb === 2) {
    const k = a.shape[0];
    if (k !== b.shape[0]) throw new Error('tensor_matmul: inner dimension mismatch');
    const r2 = tensor_matmul(tensor_reshape(a, [1, k]), b);
    return tensor_reshape(r2, [b.shape[1]]);
  }
  if (na === 2 && nb === 1) {
    const m = a.shape[0], k = a.shape[1];
    if (k !== b.shape[0]) throw new Error('tensor_matmul: inner dimension mismatch');
    const r2 = tensor_matmul(a, tensor_reshape(b, [k, 1]));
    return tensor_reshape(r2, [m]);
  }
  if (na === 2 && nb === 2) {
    const m = a.shape[0], k = a.shape[1];
    if (k !== b.shape[0]) throw new Error('tensor_matmul: inner dimension mismatch');
    const n = b.shape[1];
    const ca = tensor_contiguous(a);
    const cbt = tensor_contiguous(tensor_transpose(b));
    const out = new Float64Array(m * n);
    matmul2d(ca.buf, ca.offset, cbt.buf, cbt.offset, m, k, n, out, 0);
    return makeTensor([m, n], [n, 1], 0, out, true);
  }

  let sqA = false, sqB = false;
  let wa = a, wb = b;
  if (na === 1) { sqA = true; wa = tensor_reshape(a, [1, a.shape[0]]); na = 2; }
  if (nb === 1) { sqB = true; wb = tensor_reshape(b, [b.shape[0], 1]); nb = 2; }
  const m = wa.shape[na - 2], k = wa.shape[na - 1];
  if (k !== wb.shape[nb - 2]) throw new Error('tensor_matmul: inner dimension mismatch');
  const n = wb.shape[nb - 1];
  const ba = na - 2, bb = nb - 2;
  const bnd = Math.max(ba, bb);
  const caAll = tensor_contiguous(wa);
  const cbAll = tensor_contiguous(wb);
  const bshape = new Array<number>(bnd);
  const bsta = new Array<number>(bnd);
  const bstb = new Array<number>(bnd);
  let batches = 1;
  for (let i = 0; i < bnd; i++) {
    const da = i >= bnd - ba ? wa.shape[i - (bnd - ba)] : 1;
    const sta = i >= bnd - ba ? caAll.strides[i - (bnd - ba)] : 0;
    const db = i >= bnd - bb ? wb.shape[i - (bnd - bb)] : 1;
    const stb = i >= bnd - bb ? cbAll.strides[i - (bnd - bb)] : 0;
    if (da !== db && da !== 1 && db !== 1) {
      throw new Error('tensor_matmul: batch dimensions cannot broadcast');
    }
    const dmax = Math.max(da, db);
    bshape[i] = dmax;
    batches *= dmax;
    bsta[i] = da === 1 ? 0 : sta;
    bstb[i] = db === 1 ? 0 : stb;
  }
  const out = new Float64Array(batches * m * n);
  const btBuf = new Float64Array(n * k);
  for (let bIdx = 0; bIdx < batches; bIdx++) {
    const offA = physAt(bshape, bsta, caAll.offset, bIdx);
    const offB = physAt(bshape, bstb, cbAll.offset, bIdx);
    for (let r0 = 0; r0 < k; r0++) {
      for (let c0 = 0; c0 < n; c0++) {
        btBuf[c0 * k + r0] = cbAll.buf[offB + r0 * n + c0];
      }
    }
    matmul2d(caAll.buf, offA, btBuf, 0, m, k, n, out, bIdx * m * n);
  }
  const osh = sqA ? [...bshape, n] : sqB ? [...bshape, m] : [...bshape, m, n];
  return makeTensor(osh, rowStrides(osh), 0, out, true);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TENSOR_TABLE: Array<[string, (...args: any[]) => unknown, number]> = [
  ['tensor_add', tensor_add, 2],
  ['tensor_add_scalar', tensor_add_scalar, 2],
  ['tensor_arange', tensor_arange, 3],
  ['tensor_contiguous', tensor_contiguous, 1],
  ['tensor_create', tensor_create, 2],
  ['tensor_div', tensor_div, 2],
  ['tensor_dot', tensor_dot, 2],
  ['tensor_eye', tensor_eye, 1],
  ['tensor_format', tensor_format, 1],
  ['tensor_from_nested', tensor_from_nested, 2],
  ['tensor_full', tensor_full, 2],
  ['tensor_get', tensor_get, 2],
  ['tensor_is_contiguous', tensor_is_contiguous, 1],
  ['tensor_matmul', tensor_matmul, 2],
  ['tensor_max', tensor_max, 1],
  ['tensor_mean', tensor_mean, 1],
  ['tensor_min', tensor_min, 1],
  ['tensor_mul', tensor_mul, 2],
  ['tensor_ndim', tensor_ndim, 1],
  ['tensor_ones', tensor_ones, 1],
  ['tensor_relu', tensor_relu, 1],
  ['tensor_reshape', tensor_reshape, 2],
  ['tensor_scale', tensor_scale, 2],
  ['tensor_set', tensor_set, 3],
  ['tensor_shape', tensor_shape, 1],
  ['tensor_size', tensor_size, 1],
  ['tensor_slice_axis', tensor_slice_axis, 4],
  ['tensor_strides', tensor_strides, 1],
  ['tensor_sub', tensor_sub, 2],
  ['tensor_sum', tensor_sum, 1],
  ['tensor_to_list', tensor_to_list, 1],
  ['tensor_transpose', tensor_transpose, 1],
  ['tensor_zeros', tensor_zeros, 1],
];

export const TENSOR_BUILTIN_NAMES = TENSOR_TABLE.map(([name]) => name);

export function registerTensor(builtins: Map<string, SdevFunction>): void {
  for (const [name, impl, arity] of TENSOR_TABLE) {
    builtins.set(name, {
      type: 'builtin',
      call: (args: unknown[], line: number) => {
        if (args.length !== arity) {
          throw new SdevError(
            `${name}() takes ${arity} argument${arity === 1 ? '' : 's'}, got ${args.length}`,
            line,
          );
        }
        try {
          return impl(...args);
        } catch (e) {
          throw new SdevError(`${name}(): ${(e as Error).message}`, line);
        }
      },
    });
  }
}
