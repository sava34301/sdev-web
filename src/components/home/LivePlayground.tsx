import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, ExternalLink, RotateCcw, Cpu, TerminalSquare, Sparkles, Loader2 } from 'lucide-react';
import { CanvasPanel } from '@/components/CanvasPanel';
import { WebPreviewPanel } from '@/components/ide/WebPreviewPanel';
import { SdevCode } from './SdevCode';
import {
  HOME_EXAMPLES,
  openInIde,
  runSdevAsync,
  compileSdevBytecode,
  detectEdition,
  editionLabel,
  inspectUnderstanding,
  type RunResult,
} from './engine';

function Editor({ value, onChange, onRun }: { value: string; onChange: (v: string) => void; onRun: () => void }) {
  const layer = useRef<HTMLDivElement>(null);
  return (
    <div className="relative h-full min-h-[380px] overflow-hidden">
      <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden p-4"><SdevCode code={value} numbered /></div>
      <textarea
        data-testid="playground-editor" value={value} spellCheck={false} wrap="off" aria-label="sdev code"
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => { if (layer.current) { layer.current.scrollTop = e.currentTarget.scrollTop; layer.current.scrollLeft = e.currentTarget.scrollLeft; } }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); onRun(); }
          if (e.key === 'Tab') { e.preventDefault(); const t = e.currentTarget; const s = t.selectionStart; onChange(value.slice(0, s) + '  ' + value.slice(t.selectionEnd)); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 2; }); }
        }}
        className="absolute inset-0 h-full w-full resize-none overflow-auto bg-transparent p-4 pl-[2.75rem] font-mono text-[13px] leading-6 text-transparent caret-[hsl(var(--lime))] outline-none selection:bg-[hsl(var(--lime)/0.25)]"
        style={{ WebkitTextFillColor: 'transparent' }}
      />
    </div>
  );
}

export function LivePlayground() {
  const navigate = useNavigate();
  const [ex, setEx] = useState(HOME_EXAMPLES[0]);
  const [code, setCode] = useState(ex.code);
  const [res, setRes] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'output' | 'canonical' | 'bytecode'>('output');

  const liveEdition = useMemo(() => detectEdition(code), [code]);
  const preview = useMemo(() => (tab === 'canonical' ? inspectUnderstanding(code) : null), [tab, code]);
  const bc = useMemo(() => (tab === 'bytecode' ? compileSdevBytecode(code) : null), [tab, code]);
  const hasTranslation = liveEdition === 'no-syntax' || liveEdition === 'ai-dialect' || Boolean(res?.changed);

  const executeCode = async (targetCode: string) => {
    setBusy(true);
    try {
      const nextRes = await runSdevAsync(targetCode);
      setRes(nextRes);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void executeCode(HOME_EXAMPLES[0].code);
  }, []);

  const pick = (id: string) => {
    const next = HOME_EXAMPLES.find((e) => e.id === id) ?? HOME_EXAMPLES[0];
    setEx(next);
    setCode(next.code);
    setTab('output');
    void executeCode(next.code);
  };

  const run = () => {
    setTab('output');
    void executeCode(code);
  };

  return (
    <div data-testid="home-playground" className="ink overflow-hidden rounded-2xl border border-border">
      <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-2">
        {HOME_EXAMPLES.map((e) => (
          <button key={e.id} data-testid={`playground-example-${e.id}`} onClick={() => pick(e.id)}
            className={`rounded-md px-2.5 py-1.5 font-mono text-xs transition-colors ${ex.id === e.id ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
            {e.name}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-1.5">
          <span className="hidden xl:inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[hsl(var(--lime))]">
            <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--lime))]" />
            {editionLabel(res?.edition ?? liveEdition)}
          </span>
          <button data-testid="playground-reset" onClick={() => pick(ex.id)} aria-label="Reset" className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground"><RotateCcw className="h-3.5 w-3.5" /></button>
          <button data-testid="playground-open-ide" onClick={() => openInIde(code, ex.name.replace('.sdev', ''), navigate)} className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs text-muted-foreground hover:bg-foreground/10 hover:text-foreground"><ExternalLink className="h-3.5 w-3.5" /> Open in IDE</button>
          <button data-testid="playground-run" onClick={run} disabled={busy} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[hsl(var(--lime))] px-3.5 text-xs font-semibold text-[hsl(var(--ink))] transition-transform active:scale-95 disabled:opacity-60">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run <kbd className="hidden sm:inline font-mono text-[10px] opacity-60">⌘↵</kbd>
          </button>
        </div>
      </div>
      <div className="grid lg:grid-cols-5">
        <div className="lg:col-span-3 min-h-[380px] border-b lg:border-b-0 lg:border-r border-border">
          <Editor value={code} onChange={setCode} onRun={run} />
        </div>
        <div className="lg:col-span-2 flex flex-col">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <div className="flex items-center gap-1">
              <button
                data-testid="playground-tab-output"
                onClick={() => setTab('output')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors ${tab === 'output' ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <TerminalSquare className="h-3 w-3" /> Output
              </button>
              <button
                data-testid="playground-tab-canonical"
                onClick={() => setTab('canonical')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors ${tab === 'canonical' ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <Sparkles className="h-3 w-3" /> Canonical
                {hasTranslation && <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--lime))]" title="Translated to canonical sdev" />}
              </button>
              <button
                data-testid="playground-tab-bytecode"
                onClick={() => setTab('bytecode')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors ${tab === 'bytecode' ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <Cpu className="h-3 w-3" /> Bytecode
              </button>
            </div>
            {tab === 'output' && res && <span data-testid="playground-time" className="font-mono text-[10px] text-muted-foreground">{res.ms.toFixed(2)} ms</span>}
            {tab === 'canonical' && <span className="font-mono text-[10px] text-muted-foreground">{hasTranslation ? 'translated' : 'asWritten()'}</span>}
            {tab === 'bytecode' && <span className="font-mono text-[10px] text-muted-foreground">{liveEdition === 'v2-wasm' ? 'WASM seed' : 'stack VM'}</span>}
          </div>

          {tab === 'output' && (
            <div data-testid="playground-output" className="flex-1 overflow-auto p-4 font-mono text-[13px] leading-6 min-h-[260px]">
              {!res && busy && <p className="text-muted-foreground">Compiling &amp; running in WebAssembly…</p>}
              {!res && !busy && <p className="text-muted-foreground">Press Run — executes Prism v2 WASM, No-Syntax understander, or v1 live in your browser.</p>}
              {res?.changed && (
                <button
                  onClick={() => setTab('canonical')}
                  className="mb-3 inline-flex items-center gap-1.5 rounded-md border border-border bg-foreground/[0.04] px-2.5 py-1 font-mono text-[11px] text-[hsl(var(--lime))] hover:bg-foreground/10"
                >
                  <Sparkles className="h-3 w-3" /> Understood via {res.edition === 'ai-dialect' ? 'ai-dialect.sdev' : 'understander.sdev'} — inspect canonical sdev →
                </button>
              )}
              {res?.web?.produced && (
                <div className="mb-3 overflow-hidden rounded-lg border border-border bg-white text-[#13161b]">
                  <div className="h-60 [&>*]:h-full"><WebPreviewPanel state={res.web} /></div>
                </div>
              )}
              {res && res.commands.length > 0 && (
                <div className="mb-3 flex justify-center rounded-lg border border-border bg-[#0e100f] p-2 [&_canvas]:max-w-full [&_canvas]:h-auto">
                  <CanvasPanel commands={res.commands} />
                </div>
              )}
              {res?.lines.map((l, i) => <p key={i} className="text-foreground">› {l}</p>)}
              {res && !res.error && res.lines.length === 0 && res.commands.length === 0 && !res.web?.produced && (
                <p className="text-muted-foreground">✓ Program finished with no console output.</p>
              )}
              {res?.error && <p data-testid="playground-error" className="mt-1 text-[#ff8a7a]">{res.error}</p>}
            </div>
          )}

          {tab === 'canonical' && preview && (
            <div data-testid="playground-canonical" className="flex-1 overflow-auto p-4 font-mono text-xs leading-5 min-h-[260px] space-y-3">
              <div className="rounded-lg border border-border bg-foreground/[0.04] px-3 py-2 text-[11px] text-muted-foreground">
                {preview.edition === 'v2-wasm' && !preview.changed
                  ? 'Valid Prism v2 (#!sdev v2) — reaches lexer.sdev → parser.sdev → codegen.sdev byte-for-byte asWritten().'
                  : preview.changed
                  ? `Translated deterministically in your browser (${preview.edition === 'ai-dialect' ? 'lang/agent/ai-dialect.sdev' : 'lang/agent/understander.sdev'}) with 0 cloud calls:`
                  : 'Valid sdev — passed byte-identical via asWritten() with zero rewrites.'}
              </div>
              <SdevCode code={preview.canonical} numbered />
              {preview.notes.length > 0 && (
                <div className="border-t border-border pt-2.5 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Line readings ({preview.notes.length})</p>
                  {preview.notes.slice(0, 8).map((n, idx) => (
                    <p key={idx} className="text-[11px] text-muted-foreground">
                      <span className="text-[hsl(var(--lime))]">L{n.line || '·'}</span> {n.why}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'bytecode' && (
            <div data-testid="playground-bytecode" className="flex-1 overflow-auto p-4 font-mono text-[12px] leading-5 min-h-[260px]">
              {bc?.error ? (
                <p className="text-[#ff8a7a]">{bc.error}</p>
              ) : (
                <pre className="whitespace-pre text-foreground/85">{bc?.disasm || '; empty chunk'}</pre>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
