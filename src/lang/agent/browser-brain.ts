/**
 * The understander's AI, running inside the user's browser (WebGPU, via
 * WebLLM). Nothing to install and no website AI credits: the model is fetched
 * once into the browser's cache, then runs on the user's own graphics chip —
 * also offline.
 *
 * The model runs in a Web Worker so loading and generating never freeze the
 * editor, and a run never waits for the first-time download: the download
 * starts in the background and the AI is used from the first run after it is
 * ready.
 */
import type { BrainRequest, BrainReply } from './types';
import { sdevSanitizeBrainOutput } from './sdev-engine';

/** Default model: 16-bit weights, smallest and fastest — needs the GPU's `shader-f16` feature. */
export const BROWSER_MODEL = 'Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC';
/** Same model with 32-bit math, for graphics chips without `shader-f16`. */
export const BROWSER_MODEL_F32 = 'Qwen2.5-Coder-1.5B-Instruct-q4f32_1-MLC';

/** How long one answer may take before the run carries on without it. */
const ANSWER_TIMEOUT_MS = 60_000;

type Completion = { choices: { message: { content: string | null } }[] };
type Engine = {
  chat: { completions: { create: (r: unknown) => Promise<Completion> } };
  interruptGenerate?: () => void;
};

export interface BrowserBrainStatus {
  state: 'idle' | 'loading' | 'ready' | 'unsupported' | 'failed';
  /** 0..1 while loading */
  progress: number;
  text: string;
  /** the model that is loading / loaded */
  model?: string;
}

let status: BrowserBrainStatus = { state: 'idle', progress: 0, text: '' };
const listeners = new Set<(s: BrowserBrainStatus) => void>();
function set(s: Partial<BrowserBrainStatus>) {
  status = { ...status, ...s };
  for (const l of listeners) l(status);
}
export function browserBrainStatus(): BrowserBrainStatus { return status; }
export function onBrowserBrain(fn: (s: BrowserBrainStatus) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function browserBrainSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator && typeof window !== 'undefined';
}

type GpuAdapter = { features?: { has: (f: string) => boolean } };

/** The model this graphics chip can actually run. */
export function modelForAdapter(adapter: GpuAdapter | null | undefined): string {
  return adapter?.features?.has?.('shader-f16') ? BROWSER_MODEL : BROWSER_MODEL_F32;
}

function describeFailure(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/shader-f16|f16/i.test(msg)) return 'this graphics chip cannot run 16-bit models (' + msg + ')';
  if (/quota|storage/i.test(msg)) return 'the browser has no room to store the model — free some disk space or allow site storage (' + msg + ')';
  if (/fetch|network/i.test(msg)) return 'the model could not be downloaded — check your connection, an ad/content blocker, or a firewall blocking huggingface.co (' + msg + ')';
  if (/device.*lost|out of memory|OOM/i.test(msg)) return 'the graphics chip ran out of memory (' + msg + ')';
  return msg;
}

let enginePromise: Promise<Engine | null> | null = null;
let worker: Worker | null = null;

async function createEngine(model: string): Promise<Engine> {
  const webllm = await import('@mlc-ai/web-llm');
  const initProgressCallback = (p: { progress: number; text: string }) =>
    set({ state: 'loading', progress: p.progress, text: p.text });
  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./browser-brain.worker.ts', import.meta.url), { type: 'module' });
      return (await webllm.CreateWebWorkerMLCEngine(worker, model, { initProgressCallback })) as unknown as Engine;
    } catch (e) {
      worker?.terminate();
      worker = null;
      // a worker that cannot start (old browser, file:// desktop build) falls back to the page itself
      if (!/Worker|module script|SecurityError/i.test(e instanceof Error ? e.message : String(e))) throw e;
    }
  }
  return (await webllm.CreateMLCEngine(model, { initProgressCallback })) as unknown as Engine;
}

/** Start (or reuse) the in-browser model. Resolves null when it cannot run here. */
export function loadBrowserBrain(): Promise<Engine | null> {
  if (enginePromise && status.state !== 'unsupported') return enginePromise;
  // A browser can gain access to an adapter after its settings change.
  // Do not permanently reuse a promise that resolved without an engine.
  if (status.state === 'unsupported') enginePromise = null;
  if (!browserBrainSupported()) {
    set({ state: 'unsupported', text: 'This browser has no WebGPU, so the built-in AI cannot run here. Use Chrome or Edge (or a recent Safari), or configure a local model server.' });
    return Promise.resolve(null);
  }
  set({ state: 'loading', progress: 0, text: 'Preparing the built-in AI…' });
  enginePromise = (async () => {
    try {
      const gpu = (navigator as unknown as { gpu: { requestAdapter: () => Promise<GpuAdapter | null> } }).gpu;
      const adapter = await gpu.requestAdapter();
      if (!adapter) {
        set({ state: 'unsupported', text: 'No graphics chip is available to the browser (WebGPU is off or blocked), so the built-in AI cannot run here.' });
        return null;
      }
      const model = modelForAdapter(adapter);
      set({ model });
      let engine: Engine;
      try {
        engine = await createEngine(model);
      } catch (e) {
        // a chip that reports shader-f16 but cannot compile it: retry once with 32-bit math
        if (model === BROWSER_MODEL && /f16|shader|pipeline/i.test(e instanceof Error ? e.message : String(e))) {
          set({ model: BROWSER_MODEL_F32, progress: 0 });
          engine = await createEngine(BROWSER_MODEL_F32);
        } else {
          throw e;
        }
      }
      set({ state: 'ready', progress: 1, text: 'The built-in AI is ready.' });
      return engine;
    } catch (e) {
      enginePromise = null;
      worker?.terminate();
      worker = null;
      set({ state: 'failed', progress: 0, text: 'The built-in AI could not start: ' + describeFailure(e) });
      return null;
    }
  })();
  return enginePromise;
}

async function ask(engine: Engine, req: BrainRequest, withJsonMode: boolean): Promise<string> {
  const { brainInstructions, brainInput } = await import('./brain-prompt');
  const input = brainInput(req);
  // a whole program back, plus room for notes — never more than the model needs
  const maxTokens = Math.min(2048, Math.max(256, Math.ceil(((req.draft || req.source || '').length / 3) * 1.5) + 128));
  const request = {
    messages: [
      { role: 'system', content: brainInstructions(req.format) + '\n\nAnswer with JSON only: {"canonical": "<the whole program>", "notes": "<one short sentence>"}' },
      { role: 'user', content: input },
    ],
    ...(withJsonMode ? { response_format: { type: 'json_object' } } : {}),
    temperature: 0.05,
    top_p: 0.95,
    max_tokens: maxTokens,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try { engine.interruptGenerate?.(); } catch { /* ignore */ }
      reject(new Error('the built-in AI took too long'));
    }, ANSWER_TIMEOUT_MS);
  });
  try {
    const r = await Promise.race([engine.chat.completions.create(request), timeout]);
    return r.choices[0]?.message?.content ?? '';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface CallBrowserOptions {
  /**
   * Wait for the model to finish its first-time download. Off by default: a
   * run never waits minutes for a download — it starts in the background and
   * the AI is used from the first run after it is ready.
   */
  waitForDownload?: boolean;
}

export async function callBrowser(
  req: BrainRequest,
  parse: (text: string, format?: 'canonical' | 'ai') => BrainReply | null,
  opts: CallBrowserOptions = {},
): Promise<BrainReply | null> {
  const useMicro = typeof localStorage === 'undefined' || localStorage.getItem('sdev_agent_micro_brain') !== '0';
  if (useMicro) {
    try {
      const { callMicroBrain } = await import('./micro-brain');
      const microReply = await callMicroBrain(req);
      if (microReply) return microReply;
    } catch {
      // Fall through to the full WebLLM engine
    }
  }
  if (status.state !== 'ready' && !opts.waitForDownload) {
    // Start (or keep) preparing in the background; this run carries on without it.
    void loadBrowserBrain();
    return null;
  }
  const engine = await loadBrowserBrain();
  if (!engine) return null;
  let text = '';
  try {
    text = await ask(engine, req, true);
  } catch (e) {
    if (/took too long/.test(e instanceof Error ? e.message : String(e))) return null;
    // some model builds reject JSON mode — ask again in plain text
    try { text = await ask(engine, req, false); } catch { return null; }
  }
  const reply = parse(text, req.format);
  if (reply?.canonical) {
    reply.canonical = sdevSanitizeBrainOutput(reply.canonical, req.format) ?? reply.canonical;
    return reply;
  }
  return null;
}
