import { SdevFunction, toNumber } from './utils';
import { SdevError } from '../core/errors';

export function registerHost(builtins: Map<string, SdevFunction>): void {

  // ============= ML host bindings (Milestone 13) =============
  // The ML stdlib (lang/stdlib/ml/*.sdev) is written entirely in sdev but
  // needs a handful of host primitives. A host (Node harness, Electron shell)
  // may override any of them via `globalThis.__sdevHost`; the browser falls
  // back to localStorage-backed files and a synchronous XHR fetch.
  type SdevHost = {
    readFile?: (path: string) => string;
    writeFile?: (path: string, content: string) => void;
    httpGet?: (url: string) => string;
  };
  const host = (): SdevHost => ((globalThis as unknown as { __sdevHost?: SdevHost }).__sdevHost ?? {});

  builtins.set('rand', { type: 'builtin', call: () => Math.random() });
  builtins.set('ln', {
    type: 'builtin',
    call: (args: unknown[], line: number) => Math.log(toNumber(args[0], line)),
  });

  builtins.set('tome_keys', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const t = args[0];
      if (t === null || typeof t !== 'object' || Array.isArray(t)) {
        throw new SdevError('tome_keys() takes a tome', line);
      }
      return Object.keys(t as Record<string, unknown>);
    },
  });

  builtins.set('read_file', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const path = String(args[0] ?? '');
      if (!path) throw new SdevError('read_file() takes a path', line);
      const h = host();
      if (h.readFile) return h.readFile(path);
      if (typeof localStorage !== 'undefined') return localStorage.getItem(`sdev:file:${path}`) ?? '';
      throw new SdevError(`read_file("${path}") — no host file system available`, line);
    },
  });

  builtins.set('write_file', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const path = String(args[0] ?? '');
      const content = String(args[1] ?? '');
      if (!path) throw new SdevError('write_file() takes a path and content', line);
      const h = host();
      if (h.writeFile) { h.writeFile(path, content); return true; }
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`sdev:file:${path}`, content);
        return true;
      }
      throw new SdevError(`write_file("${path}") — no host file system available`, line);
    },
  });

  builtins.set('http_get', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const url = String(args[0] ?? '');
      if (!url) throw new SdevError('http_get() takes a url', line);
      const h = host();
      if (h.httpGet) return h.httpGet(url);
      if (typeof XMLHttpRequest !== 'undefined') {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, false); // sdev evaluation is synchronous
        xhr.send(null);
        return xhr.responseText ?? '';
      }
      throw new SdevError(`http_get("${url}") — no host network available`, line);
    },
  });

  // ---- FFI host bridge (lang/stdlib/ffi.sdev) ----
  // Buffers are pure JS and always work. Library loading/calling needs a
  // real native host (`__sdevHost.ffi`); without one every handle-returning
  // primitive yields `void` so sdev code can degrade gracefully.
  type FfiHost = {
    open?: (path: string) => number | null;
    sym?: (lib: number, name: string) => number | null;
    call?: (fn: number, ret: string, kinds: unknown, argv: unknown) => unknown;
    close?: (lib: number) => boolean;
  };
  const ffiHost = (): FfiHost => (host() as { ffi?: FfiHost }).ffi ?? {};
  const buffers = new Map<number, DataView>();
  let nextBufAddr = 1;

  const bufOf = (addr: unknown, line: number): DataView => {
    const view = buffers.get(Number(addr));
    if (!view) throw new SdevError('ffi buffer address is not allocated', line);
    return view;
  };

  builtins.set('ffi_buf', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const size = Number(args[0] ?? 0);
      if (!Number.isFinite(size) || size <= 0) {
        throw new SdevError('ffi_buf() takes a positive byte size', line);
      }
      const addr = nextBufAddr++;
      buffers.set(addr, new DataView(new ArrayBuffer(Math.ceil(size))));
      return addr;
    },
  });

  builtins.set('ffi_free', {
    type: 'builtin',
    call: (args: unknown[]) => buffers.delete(Number(args[0])),
  });

  builtins.set('ffi_write_f64', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      bufOf(args[0], line).setFloat64(Number(args[1]) * 8, Number(args[2]), true);
      return true;
    },
  });
  builtins.set('ffi_read_f64', {
    type: 'builtin',
    call: (args: unknown[], line: number) =>
      bufOf(args[0], line).getFloat64(Number(args[1]) * 8, true),
  });
  builtins.set('ffi_write_i32', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      bufOf(args[0], line).setInt32(Number(args[1]) * 4, Number(args[2]) | 0, true);
      return true;
    },
  });
  builtins.set('ffi_read_i32', {
    type: 'builtin',
    call: (args: unknown[], line: number) =>
      bufOf(args[0], line).getInt32(Number(args[1]) * 4, true),
  });
  builtins.set('ffi_write_i64', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      bufOf(args[0], line).setBigInt64(Number(args[1]) * 8, BigInt(Math.trunc(Number(args[2]))), true);
      return true;
    },
  });
  builtins.set('ffi_read_i64', {
    type: 'builtin',
    call: (args: unknown[], line: number) =>
      Number(bufOf(args[0], line).getBigInt64(Number(args[1]) * 8, true)),
  });
  builtins.set('ffi_write_ptr', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      bufOf(args[0], line).setBigUint64(Number(args[1]) * 8, BigInt(Math.trunc(Number(args[2]))), true);
      return true;
    },
  });
  builtins.set('ffi_read_ptr', {
    type: 'builtin',
    call: (args: unknown[], line: number) =>
      Number(bufOf(args[0], line).getBigUint64(Number(args[1]) * 8, true)),
  });

  builtins.set('ffi_open', {
    type: 'builtin',
    call: (args: unknown[]) => ffiHost().open?.(String(args[0] ?? '')) ?? null,
  });
  builtins.set('ffi_sym', {
    type: 'builtin',
    call: (args: unknown[]) =>
      ffiHost().sym?.(Number(args[0]), String(args[1] ?? '')) ?? null,
  });
  builtins.set('ffi_call', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const call = ffiHost().call;
      if (!call) throw new SdevError('ffi_call() — no native FFI host available', line);
      return call(Number(args[0]), String(args[1] ?? 'void'), args[2], args[3]);
    },
  });
  builtins.set('ffi_close', {
    type: 'builtin',
    call: (args: unknown[]) => ffiHost().close?.(Number(args[0])) ?? false,
  });

  // ---- WebGPU host bridge & CPU tensor fallback (lang/stdlib/webgpu.sdev) ----
  type WgpuHost = {
    probe?: () => boolean;
    requestDevice?: () => number;
    deviceInfo?: (dev: number) => string;
    lost?: (dev: number) => boolean;
  };
  const wgpuHost = (): WgpuHost => (host() as { wgpu?: WgpuHost }).wgpu ?? {};
  let wgpuDeviceHandle = 0;
  let nextWgpuBuf = 1;
  let nextWgpuPipe = 1;
  const wgpuBuffers = new Map<number, Float64Array>();
  const wgpuPipelines = new Map<number, { wgsl: string; entryPoint: string }>();

  const probeWgpu = (): boolean => {
    const custom = wgpuHost().probe;
    if (custom) return Boolean(custom());
    return typeof navigator !== 'undefined' && 'gpu' in navigator;
  };

  type TensorLike = {
    data: number[];
    shape: number[];
    grad?: unknown;
    requires_grad?: boolean;
  };

  const asTensor2D = (val: unknown, label: string, line: number): TensorLike => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const rec = val as Record<string, unknown>;
      if (Array.isArray(rec.data) && Array.isArray(rec.shape)) {
        return {
          data: rec.data.map((v) => Number(v)),
          shape: rec.shape.map((v) => Number(v) | 0),
        };
      }
    }
    if (Array.isArray(val) && val.length > 0 && Array.isArray(val[0])) {
      const rows = val.length;
      const cols = (val[0] as unknown[]).length;
      const flat: number[] = new Array(rows * cols);
      for (let r = 0; r < rows; r++) {
        const row = val[r] as unknown[];
        for (let c = 0; c < cols; c++) flat[r * cols + c] = Number(row[c] ?? 0);
      }
      return { data: flat, shape: [rows, cols] };
    }
    if (Array.isArray(val)) {
      return { data: val.map((v) => Number(v)), shape: [val.length] };
    }
    throw new SdevError(`${label} expects a tensor tome { data, shape } or numeric matrix`, line);
  };

  const makeTensorResult = (data: number[], shape: number[]): TensorLike => ({
    data,
    shape,
    grad: null,
    requires_grad: false,
  });

  const wgpuProbeBuiltin: SdevFunction = {
    type: 'builtin',
    call: () => (probeWgpu() ? 1 : 0),
  };
  const wgpuIsAvailBuiltin: SdevFunction = {
    type: 'builtin',
    call: () => probeWgpu(),
  };
  builtins.set('__wgpu_probe', wgpuProbeBuiltin);
  builtins.set('wgpu_is_available', wgpuIsAvailBuiltin);

  const wgpuInitBuiltin: SdevFunction = {
    type: 'builtin',
    call: () => {
      if (!probeWgpu()) return 0;
      if (wgpuDeviceHandle === 0) {
        wgpuDeviceHandle = wgpuHost().requestDevice?.() ?? 1;
      }
      return wgpuDeviceHandle;
    },
  };
  builtins.set('wgpu_init', wgpuInitBuiltin);
  builtins.set('gpu_init', wgpuInitBuiltin);
  builtins.set('__wgpu_request_device', wgpuInitBuiltin);

  const wgpuInfoBuiltin: SdevFunction = {
    type: 'builtin',
    call: (args: unknown[]) => {
      if (!probeWgpu()) return 'webgpu: unavailable (falling back to CPU)';
      const dev = Number(args[0] ?? wgpuDeviceHandle);
      return wgpuHost().deviceInfo?.(dev) ?? 'webgpu: browser navigator.gpu adapter';
    },
  };
  builtins.set('wgpu_device_info', wgpuInfoBuiltin);
  builtins.set('__wgpu_device_info', wgpuInfoBuiltin);

  builtins.set('__wgpu_buffer_create', {
    type: 'builtin',
    call: (args: unknown[]) => {
      const count = Math.max(0, Number(args[1] ?? args[0] ?? 0) | 0);
      const id = nextWgpuBuf++;
      wgpuBuffers.set(id, new Float64Array(count));
      return id;
    },
  });
  builtins.set('__wgpu_buffer_write', {
    type: 'builtin',
    call: (args: unknown[]) => {
      const buf = wgpuBuffers.get(Number(args[0]));
      const src = Array.isArray(args[1]) ? args[1] : [];
      const offset = Number(args[2] ?? 0) | 0;
      const count = Number(args[3] ?? src.length) | 0;
      if (!buf) return 0;
      for (let i = 0; i < count && offset + i < buf.length; i++) {
        buf[offset + i] = Number(src[i] ?? 0);
      }
      return 1;
    },
  });
  builtins.set('__wgpu_buffer_read', {
    type: 'builtin',
    call: (args: unknown[]) => {
      const buf = wgpuBuffers.get(Number(args[0]));
      const count = Math.max(0, Number(args[1] ?? buf?.length ?? 0) | 0);
      if (!buf) return new Array(count).fill(0);
      return Array.from(buf.subarray(0, count));
    },
  });
  builtins.set('__wgpu_buffer_free', {
    type: 'builtin',
    call: (args: unknown[]) => (wgpuBuffers.delete(Number(args[0])) ? 1 : 0),
  });
  builtins.set('__wgpu_pipeline_create', {
    type: 'builtin',
    call: (args: unknown[]) => {
      const id = nextWgpuPipe++;
      wgpuPipelines.set(id, {
        wgsl: String(args[1] ?? ''),
        entryPoint: String(args[2] ?? 'main'),
      });
      return id;
    },
  });
  builtins.set('__wgpu_dispatch', {
    type: 'builtin',
    call: () => 0,
  });
  builtins.set('__wgpu_lost', {
    type: 'builtin',
    call: (args: unknown[]) => (wgpuHost().lost?.(Number(args[0])) ? 1 : 0),
  });

  builtins.set('wgpu_upload', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const t = asTensor2D(args[0], 'wgpu_upload()', line);
      const id = nextWgpuBuf++;
      wgpuBuffers.set(id, Float64Array.from(t.data));
      return [id, t.data.length, [...t.shape]];
    },
  });
  builtins.set('wgpu_download', {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const gbuf = args[0];
      if (!Array.isArray(gbuf) || gbuf.length < 3) {
        throw new SdevError('wgpu_download() expects a GPU buffer record [handle, len, shape]', line);
      }
      const id = Number(gbuf[0]);
      const len = Number(gbuf[1]) | 0;
      const shape = Array.isArray(gbuf[2]) ? gbuf[2].map((v) => Number(v) | 0) : [len];
      const buf = wgpuBuffers.get(id);
      const data = buf ? Array.from(buf.subarray(0, len)) : new Array(len).fill(0);
      return makeTensorResult(data, shape);
    },
  });
  builtins.set('wgpu_free', {
    type: 'builtin',
    call: (args: unknown[]) => {
      const gbuf = args[0];
      const id = Array.isArray(gbuf) ? Number(gbuf[0]) : Number(gbuf);
      wgpuBuffers.delete(id);
      return 0;
    },
  });

  const wgpuMatmulBuiltin: SdevFunction = {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const a = asTensor2D(args[0], 'wgpu_matmul()', line);
      const b = asTensor2D(args[1], 'wgpu_matmul()', line);
      if (a.shape.length !== 2 || b.shape.length !== 2 || a.shape[1] !== b.shape[0]) {
        throw new SdevError(
          `wgpu_matmul() shape mismatch: [${a.shape.join(', ')}] vs [${b.shape.join(', ')}]`,
          line
        );
      }
      const M = a.shape[0];
      const K = a.shape[1];
      const N = b.shape[1];
      const af = Float64Array.from(a.data);
      const bf = Float64Array.from(b.data);
      const cf = new Float64Array(M * N);
      for (let r = 0; r < M; r++) {
        const rOff = r * K;
        const cOff = r * N;
        for (let k = 0; k < K; k++) {
          const aik = af[rOff + k];
          const bOff = k * N;
          for (let c = 0; c < N; c++) {
            cf[cOff + c] += aik * bf[bOff + c];
          }
        }
      }
      return makeTensorResult(Array.from(cf), [M, N]);
    },
  };
  builtins.set('wgpu_matmul', wgpuMatmulBuiltin);
  builtins.set('gpu_matmul', wgpuMatmulBuiltin);

  const wgpuAddBuiltin: SdevFunction = {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const a = asTensor2D(args[0], 'wgpu_add()', line);
      const b = asTensor2D(args[1], 'wgpu_add()', line);
      if (a.data.length !== b.data.length) {
        throw new SdevError(`wgpu_add() length mismatch: ${a.data.length} vs ${b.data.length}`, line);
      }
      const out = new Array<number>(a.data.length);
      for (let i = 0; i < a.data.length; i++) out[i] = a.data[i] + b.data[i];
      return makeTensorResult(out, [...a.shape]);
    },
  };
  builtins.set('wgpu_add', wgpuAddBuiltin);
  builtins.set('gpu_add', wgpuAddBuiltin);

  const wgpuReluBuiltin: SdevFunction = {
    type: 'builtin',
    call: (args: unknown[], line: number) => {
      const x = asTensor2D(args[0], 'wgpu_relu()', line);
      const out = new Array<number>(x.data.length);
      for (let i = 0; i < x.data.length; i++) out[i] = x.data[i] < 0 ? 0 : x.data[i];
      return makeTensorResult(out, [...x.shape]);
    },
  };
  builtins.set('wgpu_relu', wgpuReluBuiltin);
  builtins.set('gpu_relu', wgpuReluBuiltin);

  builtins.set('wgpu_heartbeat', {
    type: 'builtin',
    call: () => wgpuDeviceHandle,
  });
}
