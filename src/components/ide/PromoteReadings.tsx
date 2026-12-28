import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Check, Loader2, Wand2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { emptyDialect, type DialectSpec } from '@/lang/dialect/spec';
import { stripSignature } from '@/lang/dialect/signature';
import type { LinePromotion } from '@/lang/agent/promote';

interface Props {
  content?: string;
  /** canonical sdev the understander read this exact file as */
  understoodSource?: string | null;
  onUnderstand?: () => Promise<string | null>;
  /** the active dialect, and whether it is the user's own (editable) */
  active: DialectSpec | null;
  ownDialect: boolean;
  save: (spec: DialectSpec) => Promise<{ saved: boolean; error: string | null }>;
  activate: (slug: string | null) => void;
}

/**
 * "Make this part of my dialect": lines the understander had to read in this
 * file (and that it read the same way before) become whole-line patterns of
 * the user's dialect, so the file then runs without the understander or AI.
 * The exact rules are shown before anything is saved, and saving is only
 * offered when the dialect alone turns the file into the same canonical sdev.
 */
export function PromoteReadings({ content, understoodSource, onUnderstand, active, ownDialect, save, activate }: Props) {
  const [reading, setReading] = useState<string | null>(understoodSource ?? null);
  const [promo, setPromo] = useState<{ ready: LinePromotion; waiting: LinePromotion['patterns'] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setReading(understoodSource ?? null); }, [understoodSource]);

  const body = content ? stripSignature(content) : '';
  useEffect(() => {
    setPromo(null);
    if (!body.trim() || !reading || reading.trim() === body.trim()) return;
    let cancelled = false;
    void import('@/lang/agent').then(({ promoteLines, loadMemory }) => {
      if (cancelled) return;
      const base = active
        ? ownDialect ? active : { ...active, meta: { ...active.meta, name: `${active.meta.name} (mine)`, slug: `${active.meta.slug}-mine`, visibility: 'private' as const } }
        : emptyDialect({ name: 'My way of writing', slug: 'my-way-of-writing', description: 'Learned by the understanding agent.' });
      const memory = loadMemory();
      const ready = promoteLines({ memory, file: body, canonical: reading, base });
      const all = promoteLines({ memory, file: body, canonical: reading, base, minHits: 1 });
      const waiting = all.patterns.filter((p) => !ready.patterns.some((r) => r.pattern === p.pattern));
      setPromo({ ready, waiting });
    });
    return () => { cancelled = true; };
  }, [body, reading, active, ownDialect]);

  if (!content) return null;

  const read = async () => {
    if (!onUnderstand) return;
    setBusy(true);
    try { setReading(await onUnderstand()); } finally { setBusy(false); }
  };

  const keep = async () => {
    if (!promo?.ready.reproduces) return;
    setBusy(true);
    try {
      const res = await save(promo.ready.spec);
      if (!res.saved) { toast.error(res.error ?? 'Could not save the dialect'); return; }
      activate(promo.ready.spec.meta.slug);
      toast.success(`${promo.ready.patterns.length} rule${promo.ready.patterns.length === 1 ? '' : 's'} added to ${promo.ready.spec.meta.name} — this file now runs without the understander`);
    } finally { setBusy(false); }
  };

  return (
    <section className="p-3 space-y-2 border-b border-border/40" data-testid="promote-readings">
      <div className="flex items-center gap-1.5 text-muted-foreground"><Wand2 className="h-3.5 w-3.5" /> Make this part of my dialect</div>
      {!reading || reading.trim() === body.trim() ? (
        <>
          <p className="text-[11px] text-muted-foreground">When the understander has to read lines of this file, the ones it read the same way before can become rules of your dialect.</p>
          {onUnderstand && (
            <Button size="sm" variant="outline" className="h-7 w-full text-xs" onClick={read} disabled={busy}>
              {busy ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}Read this file
            </Button>
          )}
        </>
      ) : !promo ? (
        <p className="text-[11px] text-muted-foreground">Looking at the readings…</p>
      ) : (
        <>
          {promo.ready.patterns.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">No rule yet: a reading becomes a rule once the understander has read the same phrasing the same way at least twice.</p>
          ) : (
            <ul className="space-y-1" data-testid="promote-rules">
              {promo.ready.patterns.map((r) => (
                <li key={r.pattern} className="rounded border border-border/60 p-1.5 font-mono text-[10.5px] leading-4">
                  <div className="text-foreground">{r.pattern}</div>
                  <div className="text-primary">→ {r.template}</div>
                  <div className="text-muted-foreground">seen {r.hits}× · e.g. {r.example}</div>
                </li>
              ))}
            </ul>
          )}
          {promo.waiting.length > 0 && (
            <p className="text-[10.5px] text-muted-foreground">Seen once, waiting for a second time: {promo.waiting.map((w) => w.pattern).join(' · ')}</p>
          )}
          {promo.ready.rejected.map((r) => (
            <p key={r.pattern} className="flex gap-1 text-[10.5px] text-muted-foreground"><X className="h-3 w-3 flex-shrink-0" /> {r.pattern}: {r.why}</p>
          ))}
          {promo.ready.patterns.length > 0 && (promo.ready.reproduces ? (
            <p className="flex items-center gap-1 text-[11px] text-emerald-500" data-testid="promote-reproduces"><Check className="h-3 w-3" /> With these rules, {promo.ready.spec.meta.name} reads the whole file exactly as the understander did.</p>
          ) : (
            <div className="text-[10.5px] text-muted-foreground" data-testid="promote-differences">
              <p className="mb-0.5">Not saved yet — the dialect alone still reads {promo.ready.differences.length} line{promo.ready.differences.length === 1 ? '' : 's'} differently:</p>
              {promo.ready.differences.slice(0, 3).map((d) => (
                <p key={d.line} className="font-mono">L{d.line}: {d.dialect || '(nothing)'} ≠ {d.understood}</p>
              ))}
            </div>
          ))}
          <Button size="sm" className="h-7 w-full text-xs" onClick={keep} disabled={busy || !promo.ready.reproduces || promo.ready.patterns.length === 0} data-testid="promote-save">
            Add {promo.ready.patterns.length} rule{promo.ready.patterns.length === 1 ? '' : 's'} to {promo.ready.spec.meta.name}
          </Button>
        </>
      )}
    </section>
  );
}
