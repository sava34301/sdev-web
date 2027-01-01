import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronsLeft,
  ChevronsRight,
  History,
  Layers,
  Terminal,
  Sparkles,
  RefreshCw,
  Eye,
  AlertCircle,
  HelpCircle,
  FlaskConical,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  runStudioCode,
  runWhatIf,
  type StudioRunResult,
  type ChronoStep,
  type PrismNode,
} from '@/studio/runner';
import type { GraphicsCommand } from '@/lang/stdlib/graphics';
import { classicExtended } from '@/lang/tools/classic-extended';
import {
  explainWhy,
  explainWhyOutput,
  discoverTraceLaws,
  type WhyAnswer,
  type WhatIfReport,
  type TraceCausalReport,
} from '@/studio/why';

function AstTreeNode({
  node,
  depth = 0,
  onJumpToLine,
}: {
  node: PrismNode;
  depth?: number;
  onJumpToLine?: (line: number) => void;
}) {
  const [open, setOpen] = useState(depth < 2);
  const hasKids = node.children.length > 0;
  return (
    <div>
      <div
        style={{ paddingLeft: depth * 12 }}
        className="flex items-center gap-1 py-0.5 px-1 rounded hover:bg-muted/40 font-mono text-[10px]"
      >
        {hasKids ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="w-3.5 text-muted-foreground hover:text-foreground"
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="w-3.5" />
        )}
        <button
          type="button"
          onClick={() => onJumpToLine?.(node.line)}
          className="flex-1 text-left truncate text-foreground hover:text-primary"
        >
          {node.label}
        </button>
        <span className="text-[9px] text-muted-foreground/60">L{node.line}</span>
      </div>
      {open &&
        node.children.map((child) => (
          <AstTreeNode key={child.id} node={child} depth={depth + 1} onJumpToLine={onJumpToLine} />
        ))}
    </div>
  );
}

export interface TimeTravelDebuggerProps {
  source: string;
  runtime?: 'v1' | 'v2';
  onJumpToLine?: (line: number) => void;
  onSyncCanvas?: (commands: GraphicsCommand[]) => void;
  /** mark the lines of a "Why?" chain in the editor ([] clears) */
  onHighlightLines?: (lines: number[]) => void;
}

/** step-by-step tracing runs on the v1 interpreter; `#!sdev v2` files and v1 with records, tasks or tests compile to the seed VM */
function isV2File(source: string): boolean {
  if (classicExtended(source) !== null) return true;
  for (const raw of source.split('\n', 10)) {
    const line = raw.trim();
    if (line.startsWith('#!sdev v2')) return true;
    if (line.startsWith('#!sdev v1')) return false;
  }
  return false;
}

export function TimeTravelDebugger({
  source,
  runtime = 'v1',
  onJumpToLine,
  onSyncCanvas,
  onHighlightLines,
}: TimeTravelDebuggerProps) {
  const [traceResult, setTraceResult] = useState<StudioRunResult>(() =>
    runStudioCode(isV2File(source) ? '' : source, { runtime, maxChronoSteps: 600 })
  );
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(350);
  const [viewMode, setViewMode] = useState<'variables' | 'lens' | 'prism'>('variables');
  const [why, setWhy] = useState<WhyAnswer | null>(null);
  const [whatIfName, setWhatIfName] = useState('');
  const [whatIfValue, setWhatIfValue] = useState('');
  const [whatIfScope, setWhatIfScope] = useState<'initial' | 'step'>('initial');
  const [whatIf, setWhatIf] = useState<WhatIfReport | null>(null);
  const [whatIfBusy, setWhatIfBusy] = useState(false);
  const [v2Tracing, setV2Tracing] = useState(false);
  const [oceReport, setOceReport] = useState<TraceCausalReport | null>(null);

  const recomputeTrace = useCallback(() => {
    setIsPlaying(false);
    if (isV2File(source)) {
      setV2Tracing(true);
      import('@/studio/v2-chrono')
        .then(({ traceV2ChronoAsync }) => traceV2ChronoAsync(source, { runtime: 'v2', maxChronoSteps: 600 }))
        .then((res) => {
          setTraceResult(res);
          setStepIdx(res.chrono.length > 0 ? res.chrono.length - 1 : 0);
        })
        .finally(() => setV2Tracing(false));
      return;
    }
    const res = runStudioCode(source, { runtime, maxChronoSteps: 600 });
    setTraceResult(res);
    setStepIdx(res.chrono.length > 0 ? res.chrono.length - 1 : 0);
  }, [source, runtime]);

  // Re-run trace when source changes
  useEffect(() => {
    let cancelled = false;
    setWhy(null);
    setWhatIf(null);
    setOceReport(null);
    onHighlightLines?.([]);
    setIsPlaying(false);
    if (isV2File(source)) {
      setV2Tracing(true);
      import('@/studio/v2-chrono')
        .then(({ traceV2ChronoAsync }) => traceV2ChronoAsync(source, { runtime: 'v2', maxChronoSteps: 600 }))
        .then((res) => {
          if (cancelled) return;
          setTraceResult(res);
          setStepIdx(res.chrono.length > 0 ? res.chrono.length - 1 : 0);
        })
        .finally(() => {
          if (!cancelled) setV2Tracing(false);
        });
      return () => {
        cancelled = true;
      };
    }
    const res = runStudioCode(source, { runtime, maxChronoSteps: 600 });
    setTraceResult(res);
    setStepIdx(res.chrono.length > 0 ? res.chrono.length - 1 : 0);
    return () => {
      cancelled = true;
    };
  }, [source, runtime]);

  const steps = traceResult.chrono;
  const activeStep: ChronoStep | null = useMemo(
    () => (steps.length > 0 ? steps[Math.min(stepIdx, steps.length - 1)] : null),
    [steps, stepIdx]
  );

  // Variables the program writes, in the order it first writes them ("What if?" choices)
  const writtenNames = useMemo(() => {
    const names: string[] = [];
    for (const ev of traceResult.why?.events ?? []) {
      if (ev.kind === 'write' && ev.name && !names.includes(ev.name)) names.push(ev.name);
    }
    return names;
  }, [traceResult]);

  const showWhy = useCallback(
    (answer: WhyAnswer) => {
      setWhy(answer);
      setWhatIf(null);
      setOceReport(null);
      onHighlightLines?.(answer.highlight);
    },
    [onHighlightLines]
  );

  const askWhy = useCallback(
    (name: string) => {
      if (!traceResult.why) return;
      showWhy(explainWhy(traceResult.why, name, activeStep?.eventCount));
    },
    [traceResult, activeStep, showWhy]
  );

  const askWhyOutput = useCallback(
    (index: number) => {
      if (!traceResult.why) return;
      showWhy(explainWhyOutput(traceResult.why, index));
    },
    [traceResult, showWhy]
  );

  const askWhatIf = useCallback(() => {
    const name = whatIfName || writtenNames[0];
    if (!name || whatIfValue.trim() === '') return;
    setWhatIfBusy(true);
    const atEventCount = whatIfScope === 'step' ? activeStep?.eventCount : undefined;
    if (isV2File(source)) {
      import('@/studio/v2-chrono')
        .then(({ runV2WhatIfAsync }) =>
          runV2WhatIfAsync(source, name, whatIfValue, { runtime: 'v2', atEventCount })
        )
        .then(({ report }) => {
          setWhatIf(report);
          setWhy(null);
          setOceReport(null);
          onHighlightLines?.(report.affectedLines);
        })
        .finally(() => setWhatIfBusy(false));
      return;
    }
    // let the button show its busy state before the two runs
    window.setTimeout(() => {
      try {
        const { report } = runWhatIf(source, name, whatIfValue, { runtime, atEventCount });
        setWhatIf(report);
        setWhy(null);
        setOceReport(null);
        onHighlightLines?.(report.affectedLines);
      } finally {
        setWhatIfBusy(false);
      }
    }, 0);
  }, [whatIfName, whatIfValue, whatIfScope, activeStep, writtenNames, source, runtime, onHighlightLines]);

  const askOceLaws = useCallback(() => {
    if (steps.length === 0) return;
    const slice = steps.slice(0, Math.min(steps.length, stepIdx + 1));
    setOceReport(discoverTraceLaws(slice));
    setWhy(null);
    setWhatIf(null);
    onHighlightLines?.([]);
  }, [steps, stepIdx, onHighlightLines]);

  const closeExplanation = () => {
    setWhy(null);
    setWhatIf(null);
    setOceReport(null);
    onHighlightLines?.([]);
  };

  // Sync editor cursor & canvas snapshot when user scrubs
  const selectStep = useCallback(
    (nextIndex: number) => {
      if (steps.length === 0) return;
      const clamped = Math.max(0, Math.min(steps.length - 1, nextIndex));
      setStepIdx(clamped);
      const step = steps[clamped];
      if (step) {
        onJumpToLine?.(step.line);
        if (step.canvasSnapshot && step.canvasSnapshot.length > 0) {
          onSyncCanvas?.(step.canvasSnapshot);
        }
      }
    },
    [steps, onJumpToLine, onSyncCanvas]
  );

  // Playback timer
  useEffect(() => {
    if (!isPlaying || steps.length === 0) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= steps.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        const next = prev + 1;
        const st = steps[next];
        if (st) {
          onJumpToLine?.(st.line);
          if (st.canvasSnapshot && st.canvasSnapshot.length > 0) {
            onSyncCanvas?.(st.canvasSnapshot);
          }
        }
        return next;
      });
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, steps, speedMs, onJumpToLine, onSyncCanvas]);

  const togglePlay = () => {
    if (steps.length === 0) return;
    if (!isPlaying && stepIdx >= steps.length - 1) {
      selectStep(0);
    }
    setIsPlaying((p) => !p);
  };

  return (
    <div className="flex flex-col h-full bg-background/40 text-foreground text-xs overflow-hidden">
      {/* Scrubber Control Bar */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-border/40 bg-muted/20 shrink-0">
        <div className="flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-primary" />
          <span className="font-mono font-semibold uppercase tracking-wider text-[11px]">
            Time-Travel Scrubber
          </span>
        </div>

        {/* Transport Controls */}
        <div className="flex items-center gap-0.5 ml-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={() => {
              setIsPlaying(false);
              selectStep(0);
            }}
            disabled={steps.length === 0 || stepIdx === 0}
            title="First step"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={() => {
              setIsPlaying(false);
              selectStep(stepIdx - 1);
            }}
            disabled={steps.length === 0 || stepIdx === 0}
            title="Step backward"
          >
            <SkipBack className="w-3 h-3" />
          </Button>
          <Button
            size="sm"
            variant={isPlaying ? 'default' : 'outline'}
            className="h-6 px-2 text-[11px] gap-1"
            onClick={togglePlay}
            disabled={steps.length === 0}
          >
            {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {isPlaying ? 'Pause' : 'Replay'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={() => {
              setIsPlaying(false);
              selectStep(stepIdx + 1);
            }}
            disabled={steps.length === 0 || stepIdx >= steps.length - 1}
            title="Step forward"
          >
            <SkipForward className="w-3 h-3" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={() => {
              setIsPlaying(false);
              selectStep(steps.length - 1);
            }}
            disabled={steps.length === 0 || stepIdx >= steps.length - 1}
            title="Last step"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </Button>
        </div>

        {/* Timeline Slider */}
        <div className="flex-1 flex items-center gap-2 min-w-[160px]">
          <input
            type="range"
            min={0}
            max={Math.max(0, steps.length - 1)}
            value={Math.min(stepIdx, Math.max(0, steps.length - 1))}
            onChange={(e) => {
              setIsPlaying(false);
              selectStep(Number(e.target.value));
            }}
            disabled={steps.length === 0}
            aria-label="Execution timeline scrubber"
            className="flex-1 h-1.5 accent-primary cursor-pointer"
          />
          <span className="font-mono text-[11px] text-muted-foreground whitespace-nowrap">
            {steps.length > 0 ? `Step ${stepIdx + 1}/${steps.length}` : '0 steps'}
          </span>
        </div>

        {/* Speed & Sub-Mode Selector */}
        <div className="flex items-center gap-1.5">
          <select
            value={speedMs}
            onChange={(e) => setSpeedMs(Number(e.target.value))}
            className="h-6 rounded border border-border/50 bg-background px-1.5 text-[10px] font-mono outline-none"
            title="Replay speed"
          >
            <option value={700}>0.5x</option>
            <option value={350}>1x</option>
            <option value={160}>2x</option>
            <option value={60}>4x</option>
          </select>

          <div className="flex rounded border border-border/50 bg-background/60 p-0.5 font-mono text-[10px]">
            {(['variables', 'lens', 'prism'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-2 py-0.5 rounded capitalize transition-colors ${
                  viewMode === m
                    ? 'bg-primary text-primary-foreground font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {m === 'variables' ? 'Memory' : m === 'lens' ? 'Live Lens' : 'Prism AST'}
              </button>
            ))}
          </div>

          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={recomputeTrace}
            title="Re-trace execution"
          >
            <RefreshCw className="w-3 h-3" />
          </Button>
        </div>
      </div>

      {isV2File(source) && v2Tracing && (
        <div className="flex items-center gap-2 px-3 py-1 bg-primary/10 border-b border-primary/20 text-primary font-mono text-[11px] shrink-0">
          <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
          <span className="truncate">
            Tracing SDEV v2 execution on the WebAssembly Seed VM…
          </span>
        </div>
      )}

      {/* Error Banner if execution threw */}
      {traceResult.error && (
        <div className="flex items-center gap-2 px-3 py-1 bg-destructive/15 border-b border-destructive/30 text-destructive font-mono text-[11px] shrink-0">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {traceResult.errorLine ? `Line ${traceResult.errorLine}: ` : ''}
            {traceResult.error}
          </span>
        </div>
      )}

      {/* What if? & OCE Laws */}
      {writtenNames.length > 0 && (
        <form
          className="flex flex-wrap items-center gap-1.5 px-3 py-1 border-b border-border/40 bg-muted/10 font-mono text-[11px] shrink-0"
          onSubmit={(e) => {
            e.preventDefault();
            askWhatIf();
          }}
        >
          <FlaskConical className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="text-muted-foreground">What if</span>
          <select
            value={whatIfName || writtenNames[0]}
            onChange={(e) => setWhatIfName(e.target.value)}
            className="h-6 rounded border border-border/50 bg-background px-1 outline-none"
            aria-label="Variable to change"
            data-testid="whatif-name"
          >
            {writtenNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <select
            value={whatIfScope}
            onChange={(e) => setWhatIfScope(e.target.value as 'initial' | 'step')}
            className="h-6 rounded border border-border/50 bg-background px-1 outline-none text-muted-foreground"
            aria-label="Intervention timing"
            data-testid="whatif-scope"
          >
            <option value="initial">started as</option>
            <option value="step">became (@ step {stepIdx + 1})</option>
          </select>
          <input
            value={whatIfValue}
            onChange={(e) => setWhatIfValue(e.target.value)}
            placeholder='5, "text", [1, 2]'
            className="h-6 w-32 rounded border border-border/50 bg-background px-1.5 outline-none"
            aria-label="Value to try"
            data-testid="whatif-value"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            className="h-6 px-2 text-[11px]"
            disabled={whatIfBusy || whatIfValue.trim() === ''}
            data-testid="whatif-run"
          >
            {whatIfBusy ? 'Running both…' : 'Run both & compare'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[11px] gap-1 ml-auto text-primary hover:text-primary"
            onClick={askOceLaws}
            disabled={steps.length === 0}
            title="Synthesize causal transition laws and sequence predictions with OCE"
            data-testid="oce-laws-btn"
          >
            <Sparkles className="w-3 h-3" />
            OCE Laws
          </Button>
        </form>
      )}

      {(why || whatIf || oceReport) && (
        <div
          className="flex items-start gap-2 px-3 py-1.5 border-b border-primary/30 bg-primary/5 text-[11px] shrink-0 max-h-44 overflow-y-auto"
          data-testid="why-answer"
        >
          {why ? (
            <HelpCircle className="w-3.5 h-3.5 mt-0.5 text-primary shrink-0" />
          ) : oceReport ? (
            <Sparkles className="w-3.5 h-3.5 mt-0.5 text-primary shrink-0" />
          ) : (
            <FlaskConical className="w-3.5 h-3.5 mt-0.5 text-primary shrink-0" />
          )}
          <div className="flex-1 min-w-0 space-y-1">
            <div className="text-foreground">
              {why ? why.text : oceReport ? oceReport.summary : whatIf?.text}
            </div>
            {oceReport && oceReport.laws.length > 0 && (
              <div className="font-mono text-[10px] space-y-0.5 rounded border border-primary/20 bg-background/60 p-1.5">
                {oceReport.laws.map((law, i) => (
                  <div key={i} className="text-emerald-400 truncate">
                    {law}
                  </div>
                ))}
              </div>
            )}
            {oceReport && oceReport.forecasts.length > 0 && (
              <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                {oceReport.forecasts.map((f) => (
                  <span
                    key={f.name}
                    title={f.whyNext}
                    className="px-1.5 py-0.5 rounded border border-border/50 bg-background text-foreground"
                  >
                    <span className="font-semibold text-primary">{f.name}</span>: {f.rule}
                    {f.nextValue !== null ? ` → next ${f.nextValue}` : ''}
                  </span>
                ))}
              </div>
            )}
            {why && why.lines.length > 0 && (
              <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                {why.lines.map((l) => (
                  <button
                    key={l.line}
                    type="button"
                    onClick={() => onJumpToLine?.(l.line)}
                    title={l.what}
                    className="px-1.5 py-0.5 rounded border border-primary/30 bg-background hover:border-primary text-foreground"
                  >
                    L{l.line}
                    {l.times > 1 ? ` ×${l.times}` : ''}
                  </button>
                ))}
              </div>
            )}
            {whatIf && whatIf.outputChanges.length > 0 && (
              <div className="font-mono text-[10px] space-y-0.5">
                {whatIf.outputChanges.slice(0, 8).map((c) => (
                  <div key={c.index} className="flex gap-2">
                    <span className="text-muted-foreground w-8 shrink-0">#{c.index + 1}</span>
                    <span className="text-destructive line-through truncate">{c.before ?? '—'}</span>
                    <span className="text-emerald-400 truncate">{c.after ?? '—'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={closeExplanation}
            className="text-muted-foreground hover:text-foreground"
            aria-label="Close explanation"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Body */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border/40 overflow-hidden">
        {/* Column 1: Active Step Summary & Call Stack */}
        <div className="p-2.5 flex flex-col gap-2 overflow-y-auto">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
              Active Execution Frame
            </span>
            {activeStep && (
              <button
                type="button"
                onClick={() => onJumpToLine?.(activeStep.line)}
                className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-primary/15 text-primary hover:bg-primary/25 transition-colors"
              >
                Line {activeStep.line} • {activeStep.elapsedMs}ms
              </button>
            )}
          </div>

          {activeStep ? (
            <>
              <div className="rounded border border-primary/30 bg-primary/5 p-2 font-mono space-y-1">
                <div className="text-[10px] text-primary flex items-center justify-between">
                  <span>{activeStep.nodeType}</span>
                  {activeStep.resultValue !== undefined && (
                    <span className="px-1 rounded bg-emerald-500/15 text-emerald-400">
                      ⇒ {activeStep.resultValue}
                    </span>
                  )}
                </div>
                <div className="text-xs text-foreground break-all font-semibold">
                  {activeStep.code || activeStep.summary}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {activeStep.summary}
                </div>
              </div>

              {/* Call Stack */}
              <div className="space-y-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Layers className="w-3 h-3" /> Call Stack ({activeStep.callStack.length})
                </div>
                <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                  {activeStep.callStack.map((frame, i) => (
                    <span
                      key={i}
                      className="px-1.5 py-0.5 rounded border border-border/50 bg-card text-foreground"
                    >
                      {frame}
                    </span>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="text-muted-foreground/50 font-mono text-[11px] italic py-4 text-center">
              No execution steps recorded for this file.
            </div>
          )}
        </div>

        {/* Column 2: Memory Inspector / Live Lens / Prism AST */}
        <div className="p-2.5 flex flex-col gap-2 overflow-y-auto">
          {viewMode === 'variables' && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  Variable Scope State ({activeStep?.variableList.length ?? 0})
                </span>
                <span className="text-[10px] font-mono text-muted-foreground">
                  @ step {activeStep ? activeStep.index + 1 : 0}
                </span>
              </div>
              {activeStep && activeStep.variableList.length > 0 ? (
                <div className="space-y-1">
                  {activeStep.variableList.map((v) => (
                    <div
                      key={v.name}
                      className={`flex items-center justify-between gap-2 px-2 py-1 rounded border font-mono text-[11px] ${
                        v.changed
                          ? 'border-emerald-500/40 bg-emerald-500/10'
                          : 'border-border/30 bg-background/50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-foreground truncate">{v.name}</span>
                        <span className="text-[9px] px-1 rounded bg-muted text-muted-foreground">
                          {v.type}
                        </span>
                        {v.changed && (
                          <span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-400 font-semibold">
                            CHANGED
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-primary truncate max-w-[140px]" title={v.value}>
                          {v.value}
                        </span>
                        <button
                          type="button"
                          onClick={() => askWhy(v.name)}
                          className="text-[9px] px-1 rounded border border-border/50 text-muted-foreground hover:text-primary hover:border-primary/50"
                          title={`Why is ${v.name} ${v.value}?`}
                          data-testid={`why-${v.name}`}
                        >
                          Why?
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-muted-foreground/50 font-mono text-[11px] italic py-4 text-center">
                  No user variables bound at this step.
                </div>
              )}
            </>
          )}

          {viewMode === 'lens' && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Eye className="w-3 h-3 text-primary" /> Live Lens Annotations ({traceResult.liveLensList.length})
                </span>
              </div>
              <div className="space-y-1">
                {traceResult.liveLensList.map((entry) => (
                  <button
                    key={entry.line}
                    type="button"
                    onClick={() => onJumpToLine?.(entry.line)}
                    className="w-full text-left flex items-center justify-between gap-2 px-2 py-1 rounded border border-border/30 bg-background/50 hover:border-primary/40 font-mono text-[11px]"
                  >
                    <span className="text-muted-foreground">
                      L{entry.line}{' '}
                      <span className="text-[9px] px-1 rounded bg-primary/15 text-primary">
                        ×{entry.hits}
                      </span>
                    </span>
                    <span className="truncate text-foreground">{entry.display}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {viewMode === 'prism' && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-primary" /> Prism AST ({traceResult.prism.nodeCount} nodes · {traceResult.prism.tokenCount} tokens)
                </span>
              </div>
              {traceResult.prism.tree ? (
                <div className="rounded border border-border/40 bg-background/50 p-1.5 max-h-40 overflow-auto">
                  <AstTreeNode node={traceResult.prism.tree} onJumpToLine={onJumpToLine} />
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
                {Object.entries(traceResult.prism.nodeCountsByType).map(([type, count]) => (
                  <div
                    key={type}
                    className="flex items-center justify-between px-2 py-1 rounded border border-border/30 bg-background/40"
                  >
                    <span className="truncate text-muted-foreground">{type}</span>
                    <span className="font-semibold text-foreground">{count}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Column 3: Console Output Snapshot up to this Step */}
        <div className="p-2.5 flex flex-col gap-2 overflow-y-auto bg-background/60">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              <Terminal className="w-3 h-3 text-emerald-400" /> Output Snapshot (
              {activeStep?.outputSnapshot.length ?? 0} lines)
            </span>
          </div>
          <div className="flex-1 font-mono text-[11px] space-y-0.5">
            {activeStep && activeStep.outputSnapshot.length > 0 ? (
              activeStep.outputSnapshot.map((line, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => askWhyOutput(idx)}
                  title="Why was this printed?"
                  className={`block w-full text-left px-1.5 py-0.5 rounded hover:ring-1 hover:ring-primary/40 ${
                    idx === activeStep.outputSnapshot.length - 1
                      ? 'bg-emerald-500/10 text-emerald-300 font-semibold'
                      : 'text-foreground/80'
                  }`}
                >
                  {line}
                </button>
              ))
            ) : (
              <div className="text-muted-foreground/40 italic py-4 text-center">
                No console output emitted up to this step.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
