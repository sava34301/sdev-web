// =========================================================================
// sdev v1 / sdev:ai built-ins: Reverse-Mode Autograd & Optimizers
// (`src/lang/builtins/autograd.ts`)
// -------------------------------------------------------------------------
// `Float64Array`-backed port of `lang/stdlib/v2/autograd.sdev`, providing
// exact IEEE-754 gradient & optimizer parity across Browser TypeScript,
// `!#ai`, Python (`public/sdev-interpreter.py`), SDEV v2 Seed VM, and
// standalone Win64 PE32+ `.exe`.
// =========================================================================

import { SDEV_TEXT_HOOK, type SdevFunction } from './utils';
import { SdevError } from '../core/errors';
import {
  type SdevTensor,
  tensor_add,
  tensor_contiguous,
  tensor_format,
  tensor_full,
  tensor_matmul,
  tensor_mean,
  tensor_mul,
  tensor_ndim,
  tensor_relu,
  tensor_scale,
  tensor_shape,
  tensor_size,
  tensor_sub,
  tensor_sum,
  tensor_transpose,
  tensor_zeros,
} from './tensor';

export interface SdevAutogradNode {
  readonly __sdev_ag_node__: true;
  val: SdevTensor;
  grad: SdevTensor;
  readonly requiresGrad: boolean;
  readonly id: number;
}

interface SdevAdamOpt {
  readonly __sdev_adam__: true;
  step: number;
  readonly m: SdevTensor[];
  readonly v: SdevTensor[];
}

type TapeOp =
  | 1  // add
  | 2  // sub
  | 3  // mul
  | 4  // scale
  | 5  // matmul
  | 6  // relu
  | 7  // sigmoid
  | 8  // tanh
  | 9  // sum
  | 10 // mean
  | 11 // mse
  | 12; // softmax_ce

interface TapeEntry {
  op: TapeOp;
  out: SdevAutogradNode;
  a: SdevAutogradNode;
  b?: SdevAutogradNode;
  k: number;
  aux?: unknown;
}

let TAPE: TapeEntry[] = [];
let NEXT_NODE_ID = 0;

function isAgNode(v: unknown): v is SdevAutogradNode {
  return Boolean(v && typeof v === 'object' && (v as SdevAutogradNode).__sdev_ag_node__ === true);
}

function ensureNode(v: unknown, fnName: string): SdevAutogradNode {
  if (isAgNode(v)) return v;
  throw new Error(`${fnName}: expected an autograd node (ag_param or ag_const)`);
}

function asF64(v: unknown): number {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v !== 'number') throw new Error(`expected number, got ${String(v)}`);
  return v;
}

function asInt(v: unknown, label = 'integer'): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.trunc(v) !== v) {
    throw new Error(`expected ${label}, got ${String(v)}`);
  }
  return v;
}

function sameShape(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function makeNode(valRaw: SdevTensor, requiresGrad: boolean, cloneVal = false): SdevAutogradNode {
  const c = tensor_contiguous(valRaw);
  const val: SdevTensor = cloneVal
    ? {
        ...c,
        shape: [...c.shape],
        strides: [...c.strides],
        offset: 0,
        buf: new Float64Array(c.buf.subarray(c.offset, c.offset + tensor_size(c))),
        isContig: true,
      }
    : c;
  const node: SdevAutogradNode & { [SDEV_TEXT_HOOK]?: () => string } = {
    __sdev_ag_node__: true,
    val,
    grad: tensor_zeros(val.shape),
    requiresGrad,
    id: NEXT_NODE_ID++,
  };
  Object.defineProperty(node, SDEV_TEXT_HOOK, {
    value: () => `Var(${tensor_format(node.val)})`,
    enumerable: false,
  });
  return node;
}

function accGrad(node: SdevAutogradNode, deltaRaw: SdevTensor): void {
  if (!node.requiresGrad) return;
  const g = node.grad;
  const dc = tensor_contiguous(deltaRaw);
  if (sameShape(g.shape, dc.shape)) {
    const n = g.buf.length;
    for (let i = 0; i < n; i++) g.buf[g.offset + i] += dc.buf[dc.offset + i];
    return;
  }
  const ndD = dc.shape.length;
  const ndT = g.shape.length;
  const pad = ndD - ndT;
  const totalD = tensor_size(dc);
  for (let lin = 0; lin < totalD; lin++) {
    let rem = lin;
    let tIdx = g.offset;
    for (let ax = ndD - 1; ax >= 0; ax--) {
      const dd = dc.shape[ax];
      const coord = rem % dd;
      rem = Math.trunc(rem / dd);
      const tax = ax - pad;
      if (tax >= 0 && g.shape[tax] > 1) {
        tIdx += coord * g.strides[tax];
      }
    }
    g.buf[tIdx] += dc.buf[dc.offset + lin];
  }
}

// ---- Exported Autograd Primitives ------------------------------------------

export function ag_reset(): number {
  TAPE = [];
  return 0;
}

export function ag_param(tRaw: unknown): SdevAutogradNode {
  return makeNode(tensor_contiguous(tRaw), true, true);
}

export function ag_const(tRaw: unknown): SdevAutogradNode {
  return makeNode(tensor_contiguous(tRaw), false, false);
}

export function ag_value(nodeRaw: unknown): SdevTensor {
  return ensureNode(nodeRaw, 'ag_value').val;
}

export function ag_grad(nodeRaw: unknown): SdevTensor {
  return ensureNode(nodeRaw, 'ag_grad').grad;
}

export function ag_zero_grad(paramsRaw: unknown): number {
  if (!Array.isArray(paramsRaw)) throw new Error('ag_zero_grad: expected list of parameters');
  for (const pRaw of paramsRaw) {
    const p = ensureNode(pRaw, 'ag_zero_grad');
    p.grad.buf.fill(0);
  }
  return paramsRaw.length;
}

export function ag_add(aRaw: unknown, bRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_add');
  const b = ensureNode(bRaw, 'ag_add');
  const req = a.requiresGrad || b.requiresGrad;
  const out = makeNode(tensor_add(a.val, b.val), req);
  if (req) TAPE.push({ op: 1, out, a, b, k: 0 });
  return out;
}

export function ag_sub(aRaw: unknown, bRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_sub');
  const b = ensureNode(bRaw, 'ag_sub');
  const req = a.requiresGrad || b.requiresGrad;
  const out = makeNode(tensor_sub(a.val, b.val), req);
  if (req) TAPE.push({ op: 2, out, a, b, k: 0 });
  return out;
}

export function ag_mul(aRaw: unknown, bRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_mul');
  const b = ensureNode(bRaw, 'ag_mul');
  const req = a.requiresGrad || b.requiresGrad;
  const out = makeNode(tensor_mul(a.val, b.val), req);
  if (req) TAPE.push({ op: 3, out, a, b, k: 0 });
  return out;
}

export function ag_scale(aRaw: unknown, kRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_scale');
  const k = asF64(kRaw);
  const out = makeNode(tensor_scale(a.val, k), a.requiresGrad);
  if (a.requiresGrad) TAPE.push({ op: 4, out, a, k });
  return out;
}

export function ag_matmul(aRaw: unknown, bRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_matmul');
  const b = ensureNode(bRaw, 'ag_matmul');
  if (tensor_ndim(a.val) !== 2 || tensor_ndim(b.val) !== 2) {
    throw new Error('ag_matmul requires 2D tensors');
  }
  const req = a.requiresGrad || b.requiresGrad;
  const out = makeNode(tensor_matmul(a.val, b.val), req);
  if (req) TAPE.push({ op: 5, out, a, b, k: 0 });
  return out;
}

export function ag_relu(aRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_relu');
  const out = makeNode(tensor_relu(a.val), a.requiresGrad);
  if (a.requiresGrad) TAPE.push({ op: 6, out, a, k: 0 });
  return out;
}

export function ag_sigmoid(aRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_sigmoid');
  const c = tensor_contiguous(a.val);
  const n = tensor_size(c);
  const buf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    buf[i] = 1.0 / (1.0 + Math.exp(-c.buf[c.offset + i]));
  }
  const val: SdevTensor = { __sdev_tensor__: true, shape: [...c.shape], strides: [...c.strides], offset: 0, buf, isContig: true };
  const out = makeNode(val, a.requiresGrad);
  if (a.requiresGrad) TAPE.push({ op: 7, out, a, k: 0 });
  return out;
}

export function ag_tanh(aRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_tanh');
  const c = tensor_contiguous(a.val);
  const n = tensor_size(c);
  const buf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = c.buf[c.offset + i];
    if (x >= 0) {
      const e = Math.exp(-2.0 * x);
      buf[i] = (1.0 - e) / (1.0 + e);
    } else {
      const e = Math.exp(2.0 * x);
      buf[i] = (e - 1.0) / (e + 1.0);
    }
  }
  const val: SdevTensor = { __sdev_tensor__: true, shape: [...c.shape], strides: [...c.strides], offset: 0, buf, isContig: true };
  const out = makeNode(val, a.requiresGrad);
  if (a.requiresGrad) TAPE.push({ op: 8, out, a, k: 0 });
  return out;
}

export function ag_sum(aRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_sum');
  const s = tensor_sum(a.val);
  const val: SdevTensor = { __sdev_tensor__: true, shape: [1], strides: [1], offset: 0, buf: Float64Array.of(s), isContig: true };
  const out = makeNode(val, a.requiresGrad);
  if (a.requiresGrad) TAPE.push({ op: 9, out, a, k: 0 });
  return out;
}

export function ag_mean(aRaw: unknown): SdevAutogradNode {
  const a = ensureNode(aRaw, 'ag_mean');
  const m = tensor_mean(a.val);
  const val: SdevTensor = { __sdev_tensor__: true, shape: [1], strides: [1], offset: 0, buf: Float64Array.of(m), isContig: true };
  const out = makeNode(val, a.requiresGrad);
  if (a.requiresGrad) TAPE.push({ op: 10, out, a, k: 0 });
  return out;
}

export function ag_mse(predRaw: unknown, targetRaw: unknown): SdevAutogradNode {
  const pred = ensureNode(predRaw, 'ag_mse');
  const target = ensureNode(targetRaw, 'ag_mse');
  const diff = tensor_sub(pred.val, target.val);
  const sq = tensor_mul(diff, diff);
  const lossVal = tensor_mean(sq);
  const req = pred.requiresGrad || target.requiresGrad;
  const val: SdevTensor = { __sdev_tensor__: true, shape: [1], strides: [1], offset: 0, buf: Float64Array.of(lossVal), isContig: true };
  const out = makeNode(val, req);
  if (req) TAPE.push({ op: 11, out, a: pred, b: target, k: 0, aux: diff });
  return out;
}

export function ag_softmax_ce(logitsRaw: unknown, targetsRaw: unknown): SdevAutogradNode {
  const logits = ensureNode(logitsRaw, 'ag_softmax_ce');
  const lt = tensor_contiguous(logits.val);
  if (lt.shape.length !== 2) throw new Error('ag_softmax_ce requires 2D [rows, vocab] logits');
  const [rows, vocab] = lt.shape;
  if (!Array.isArray(targetsRaw) || targetsRaw.length !== rows) {
    throw new Error('ag_softmax_ce: target_ids length mismatch');
  }
  const tgts = targetsRaw.map((x) => asInt(x, 'class id'));
  const probs = new Float64Array(rows * vocab);
  let totalNll = 0;
  for (let r = 0; r < rows; r++) {
    const base = r * vocab;
    let mx = lt.buf[lt.offset + base];
    for (let c = 1; c < vocab; c++) {
      const v = lt.buf[lt.offset + base + c];
      if (v > mx) mx = v;
    }
    let s = 0;
    for (let c = 0; c < vocab; c++) {
      const e = Math.exp(lt.buf[lt.offset + base + c] - mx);
      probs[base + c] = e;
      s += e;
    }
    for (let c = 0; c < vocab; c++) probs[base + c] /= s;
    const tgt = tgts[r];
    if (tgt < 0 || tgt >= vocab) throw new Error('ag_softmax_ce: target class out of range');
    totalNll -= Math.log(probs[base + tgt] + 1e-12);
  }
  const val: SdevTensor = { __sdev_tensor__: true, shape: [1], strides: [1], offset: 0, buf: Float64Array.of(totalNll / rows), isContig: true };
  const out = makeNode(val, logits.requiresGrad);
  if (logits.requiresGrad) TAPE.push({ op: 12, out, a: logits, k: 0, aux: { probs, tgts, rows, vocab } });
  return out;
}

export function ag_backward(lossRaw: unknown): number {
  const loss = ensureNode(lossRaw, 'ag_backward');
  loss.grad.buf.fill(1.0);
  for (let k = TAPE.length - 1; k >= 0; k--) {
    const e = TAPE[k];
    const dOut = e.out.grad;
    switch (e.op) {
      case 1:
        accGrad(e.a, dOut);
        accGrad(e.b!, dOut);
        break;
      case 2:
        accGrad(e.a, dOut);
        if (e.b!.requiresGrad) accGrad(e.b!, tensor_scale(dOut, -1.0));
        break;
      case 3:
        if (e.a.requiresGrad) accGrad(e.a, tensor_mul(dOut, e.b!.val));
        if (e.b!.requiresGrad) accGrad(e.b!, tensor_mul(dOut, e.a.val));
        break;
      case 4:
        accGrad(e.a, tensor_scale(dOut, e.k));
        break;
      case 5:
        if (e.a.requiresGrad) accGrad(e.a, tensor_matmul(dOut, tensor_transpose(e.b!.val)));
        if (e.b!.requiresGrad) accGrad(e.b!, tensor_matmul(tensor_transpose(e.a.val), dOut));
        break;
      case 6: {
        const av = e.a.val;
        const n = tensor_size(av);
        const buf = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          buf[i] = av.buf[av.offset + i] > 0 ? dOut.buf[dOut.offset + i] : 0;
        }
        accGrad(e.a, { __sdev_tensor__: true, shape: [...av.shape], strides: [...av.strides], offset: 0, buf, isContig: true });
        break;
      }
      case 7: {
        const sv = e.out.val;
        const n = tensor_size(sv);
        const buf = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          const s = sv.buf[i];
          buf[i] = dOut.buf[i] * s * (1.0 - s);
        }
        accGrad(e.a, { __sdev_tensor__: true, shape: [...sv.shape], strides: [...sv.strides], offset: 0, buf, isContig: true });
        break;
      }
      case 8: {
        const tv = e.out.val;
        const n = tensor_size(tv);
        const buf = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          const t = tv.buf[i];
          buf[i] = dOut.buf[i] * (1.0 - t * t);
        }
        accGrad(e.a, { __sdev_tensor__: true, shape: [...tv.shape], strides: [...tv.strides], offset: 0, buf, isContig: true });
        break;
      }
      case 9:
        accGrad(e.a, tensor_full(tensor_shape(e.a.val), dOut.buf[0]));
        break;
      case 10:
        accGrad(e.a, tensor_full(tensor_shape(e.a.val), dOut.buf[0] / tensor_size(e.a.val)));
        break;
      case 11: {
        const diff = e.aux as SdevTensor;
        const sc = (2.0 / tensor_size(diff)) * dOut.buf[0];
        if (e.a.requiresGrad) accGrad(e.a, tensor_scale(diff, sc));
        if (e.b!.requiresGrad) accGrad(e.b!, tensor_scale(diff, -sc));
        break;
      }
      case 12: {
        const { probs, tgts, rows, vocab } = e.aux as {
          probs: Float64Array;
          tgts: number[];
          rows: number;
          vocab: number;
        };
        const sc = dOut.buf[0] / rows;
        const buf = new Float64Array(rows * vocab);
        for (let r = 0; r < rows; r++) {
          const base = r * vocab;
          const tgt = tgts[r];
          for (let c = 0; c < vocab; c++) {
            const p = probs[base + c] - (c === tgt ? 1.0 : 0.0);
            buf[base + c] = sc * p;
          }
        }
        accGrad(e.a, { __sdev_tensor__: true, shape: [rows, vocab], strides: [vocab, 1], offset: 0, buf, isContig: true });
        break;
      }
    }
  }
  return tensor_sum(loss.val);
}

export function ag_sgd_step(paramsRaw: unknown, lrRaw: unknown): number {
  if (!Array.isArray(paramsRaw)) throw new Error('ag_sgd_step: expected list of parameters');
  const lr = asF64(lrRaw);
  for (const pRaw of paramsRaw) {
    const p = ensureNode(pRaw, 'ag_sgd_step');
    const n = p.val.buf.length;
    for (let i = 0; i < n; i++) {
      p.val.buf[i] -= lr * p.grad.buf[i];
      p.grad.buf[i] = 0;
    }
  }
  return paramsRaw.length;
}

export function ag_adam_init(paramsRaw: unknown): SdevAdamOpt {
  if (!Array.isArray(paramsRaw)) throw new Error('ag_adam_init: expected list of parameters');
  const m = paramsRaw.map((pRaw) => tensor_zeros(ensureNode(pRaw, 'ag_adam_init').val.shape));
  const v = paramsRaw.map((pRaw) => tensor_zeros(ensureNode(pRaw, 'ag_adam_init').val.shape));
  return { __sdev_adam__: true, step: 0, m, v };
}

export function ag_adam_step(optRaw: unknown, paramsRaw: unknown, lrRaw: unknown): number {
  if (!optRaw || typeof optRaw !== 'object' || !(optRaw as SdevAdamOpt).__sdev_adam__) {
    throw new Error('ag_adam_step: expected optimizer state from ag_adam_init');
  }
  if (!Array.isArray(paramsRaw)) throw new Error('ag_adam_step: expected list of parameters');
  const opt = optRaw as SdevAdamOpt;
  const lr = asF64(lrRaw);
  opt.step += 1;
  const t = opt.step;
  const bc1 = 1.0 - Math.pow(0.9, t);
  const bc2 = 1.0 - Math.pow(0.999, t);
  for (let i = 0; i < paramsRaw.length; i++) {
    const p = ensureNode(paramsRaw[i], 'ag_adam_step');
    const vbuf = p.val.buf;
    const gbuf = p.grad.buf;
    const mbuf = opt.m[i].buf;
    const v2buf = opt.v[i].buf;
    const n = vbuf.length;
    for (let j = 0; j < n; j++) {
      const g = gbuf[j];
      const mNew = 0.9 * mbuf[j] + 0.1 * g;
      const vNew = 0.999 * v2buf[j] + 0.001 * g * g;
      mbuf[j] = mNew;
      v2buf[j] = vNew;
      const mHat = mNew / bc1;
      const vHat = vNew / bc2;
      vbuf[j] -= (lr * mHat) / (Math.sqrt(vHat) + 1e-8);
      gbuf[j] = 0;
    }
  }
  return t;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AUTOGRAD_TABLE: Array<[string, (...args: any[]) => unknown, number]> = [
  ['ag_adam_init', ag_adam_init, 1],
  ['ag_adam_step', ag_adam_step, 3],
  ['ag_add', ag_add, 2],
  ['ag_backward', ag_backward, 1],
  ['ag_const', ag_const, 1],
  ['ag_grad', ag_grad, 1],
  ['ag_matmul', ag_matmul, 2],
  ['ag_mean', ag_mean, 1],
  ['ag_mse', ag_mse, 2],
  ['ag_mul', ag_mul, 2],
  ['ag_param', ag_param, 1],
  ['ag_relu', ag_relu, 1],
  ['ag_reset', ag_reset, 0],
  ['ag_scale', ag_scale, 2],
  ['ag_sgd_step', ag_sgd_step, 2],
  ['ag_sigmoid', ag_sigmoid, 1],
  ['ag_softmax_ce', ag_softmax_ce, 2],
  ['ag_sub', ag_sub, 2],
  ['ag_sum', ag_sum, 1],
  ['ag_tanh', ag_tanh, 1],
  ['ag_value', ag_value, 1],
  ['ag_zero_grad', ag_zero_grad, 1],
];

export function registerAutograd(builtins: Map<string, SdevFunction>): void {
  for (const [name, impl, arity] of AUTOGRAD_TABLE) {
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
