import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Circle, CircleDot, GraduationCap, Loader2, Plus, Sparkles, XCircle } from 'lucide-react';
import {
  allConcepts,
  conceptStorageKey,
  detectConcepts,
  levelUp,
  nextConcept,
  readProgress,
  recordConcepts,
  type ConceptProgress,
} from '@/lang/tools/concepts';

interface Props {
  code: string;
  fileName: string;
  userId?: string | null;
  onInsertCode: (code: string, label?: string) => void;
  onOpenAsFile: (fileName: string, code: string) => void;
}

type Check = { state: 'running' } | { state: 'same'; lines: number } | { state: 'differs'; v1: string[]; v2: string[]; error?: string };

const isV1File = (code: string) => code.trim() !== '' && !/^\s*(#!sdev (v2|cortex)|!#ai|#!dialect)/.test(code);

/**
 * The concept map: which ideas this file uses, what you have used before (per
 * user, in this browser), the next idea to learn with a short example, and the
 * "level up" view of a v1 file in sdev v2. Loaded only when the panel is opened.
 */
export function ConceptMapPanel({ code, fileName, userId, onInsertCode, onOpenAsFile }: Props) {
  const concepts = useMemo(() => allConcepts(), []);
  const key = conceptStorageKey(userId);
  const [progress, setProgress] = useState<ConceptProgress>(() => readProgress(localStorage.getItem(key)));
  const [used, setUsed] = useState<string[]>([]);
  const [showLevelUp, setShowLevelUp] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);

  useEffect(() => setProgress(readProgress(localStorage.getItem(key))), [key]);

  // Read the file as the user writes, a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(() => {
      let ids: string[] = [];
      try { ids = detectConcepts(code); } catch { ids = []; }
      setUsed(ids);
      if (!ids.length || fileName.endsWith('.sdevbook') || fileName.endsWith('.sdevrec')) return;
      setProgress((p) => {
        const next = recordConcepts(p, ids, fileName);
        if (next !== p) localStorage.setItem(key, JSON.stringify(next));
        return next;
      });
    }, 350);
    return () => clearTimeout(t);
  }, [code, fileName, key]);

  const known = useMemo(() => new Set([...Object.keys(progress.seen), ...used]), [progress, used]);
  const next = useMemo(() => nextConcept(known), [known]);
  const canLevelUp = isV1File(code);
  const v2 = useMemo(() => {
    if (!showLevelUp || !canLevelUp) return '';
    try { return levelUp(code); } catch { return ''; }
  }, [showLevelUp, canLevelUp, code]);
  useEffect(() => setCheck(null), [v2]);

  const runCheck = async () => {
    setCheck({ state: 'running' });
    const { runSdev, runSdevAsync } = await import('@/components/home/engine');
    const a = runSdev(code);
    const b = await runSdevAsync(v2);
    const same = !a.error && !b.error && JSON.stringify(a.lines) === JSON.stringify(b.lines);
    setCheck(same ? { state: 'same', lines: a.lines.length } : { state: 'differs', v1: a.error ? [`error: ${a.error}`] : a.lines, v2: b.error ? [`error: ${b.error}`] : b.lines });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background/20" data-testid="concept-map">
      <div className="flex h-9 flex-shrink-0 items-center gap-2 border-b border-border/50 bg-muted/15 px-3">
        <GraduationCap className="h-3.5 w-3.5 text-primary" />
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Concept map</span>
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">{known.size}/{concepts.length}</span>
      </div>

      <div className="flex-1 space-y-4 overflow-auto p-3 text-xs">
        <section>
          <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">This file uses</p>
          <div className="flex flex-wrap gap-1" data-testid="concepts-in-file">
            {used.length === 0 && <span className="text-muted-foreground/70">Nothing yet — start writing.</span>}
            {used.map((id) => (
              <span key={id} className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                {concepts.find((c) => c.id === id)?.label ?? id}
              </span>
            ))}
          </div>
        </section>

        {next && (
          <section className="rounded-lg border border-primary/40 bg-primary/[0.04] p-2.5" data-testid="concept-next">
            <p className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-primary">
              <Sparkles className="h-3 w-3" /> Next: {next.label}
            </p>
            <p className="mb-2 text-muted-foreground">{next.why}</p>
            <pre className="mb-2 overflow-x-auto rounded bg-muted/40 p-2 font-mono text-[11px] leading-5">{next.example}</pre>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => onInsertCode(next.example, next.label)} className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground">
                <Plus className="h-3 w-3" /> Insert
              </button>
              <button type="button" onClick={() => onOpenAsFile(`try-${next.id}`, next.example)} className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px]">
                <ArrowUpRight className="h-3 w-3" /> Try in a new file
              </button>
            </div>
          </section>
        )}

        <section>
          <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Your map</p>
          <ol className="space-y-0.5" data-testid="concept-list">
            {concepts.map((c) => {
              const here = used.includes(c.id);
              const before = Boolean(progress.seen[c.id]);
              const isNext = next?.id === c.id;
              const Icon = here || before ? CheckCircle2 : isNext ? CircleDot : Circle;
              return (
                <li key={c.id} data-state={here ? 'here' : before ? 'known' : isNext ? 'next' : 'new'} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/30" title={c.why}>
                  <Icon className={`h-3.5 w-3.5 flex-shrink-0 ${here ? 'text-primary' : before ? 'text-emerald-500' : isNext ? 'text-amber-500' : 'text-muted-foreground/50'}`} />
                  <span className={here || before ? 'text-foreground' : 'text-muted-foreground'}>{c.label}</span>
                  {before && <span className="ml-auto font-mono text-[10px] text-muted-foreground/70">{progress.seen[c.id].files.length} file{progress.seen[c.id].files.length === 1 ? '' : 's'}</span>}
                </li>
              );
            })}
          </ol>
        </section>

        <section className="border-t border-border/50 pt-3">
          <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Level up</p>
          {!canLevelUp ? (
            <p className="text-muted-foreground/70">Open a classic (v1) sdev file to see it written in sdev v2.</p>
          ) : !showLevelUp ? (
            <button type="button" data-testid="level-up" onClick={() => setShowLevelUp(true)} className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] hover:border-primary">
              <GraduationCap className="h-3 w-3" /> Show this file in sdev v2
            </button>
          ) : (
            <div className="space-y-2" data-testid="level-up-view">
              <div className="grid gap-2">
                <div>
                  <p className="mb-1 font-mono text-[10px] text-muted-foreground">your file (v1)</p>
                  <pre className="max-h-64 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px] leading-5">{code}</pre>
                </div>
                <div>
                  <p className="mb-1 font-mono text-[10px] text-muted-foreground">the same in v2</p>
                  <pre data-testid="level-up-v2" className="max-h-64 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px] leading-5">{v2 || '(could not translate this file yet)'}</pre>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" disabled={!v2 || check?.state === 'running'} data-testid="level-up-check" onClick={() => void runCheck()} className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] disabled:opacity-50">
                  {check?.state === 'running' ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Run both and compare
                </button>
                <button type="button" disabled={!v2} onClick={() => onOpenAsFile(fileName.replace(/\.sdev$/i, '') + '-v2', v2)} className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] disabled:opacity-50">
                  <ArrowUpRight className="h-3 w-3" /> Open v2 as a new file
                </button>
              </div>
              {check?.state === 'same' && (
                <p data-testid="level-up-result" className="flex items-center gap-1 text-emerald-500"><CheckCircle2 className="h-3 w-3" /> Same output ({check.lines} line{check.lines === 1 ? '' : 's'}).</p>
              )}
              {check?.state === 'differs' && (
                <div data-testid="level-up-result" className="rounded border border-amber-500/40 p-2">
                  <p className="mb-1 flex items-center gap-1 text-amber-500"><XCircle className="h-3 w-3" /> The outputs differ — the translation is not finished for this file.</p>
                  <p className="font-mono text-[10px] text-muted-foreground">v1: {check.v1.slice(0, 4).join(' · ') || '(nothing)'}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">v2: {check.v2.slice(0, 4).join(' · ') || '(nothing)'}</p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
