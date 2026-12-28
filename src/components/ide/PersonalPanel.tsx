import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { ArrowRightLeft, Blocks, BookOpen, Check, Download, ExternalLink, Languages, Package, Sparkles, Trash2 } from 'lucide-react';
import { useDialects } from '@/hooks/useDialects';
import { useAuth } from '@/hooks/useAuth';
import { cachedLibraries, fetchLibrary, forgetBundle, type LibraryBundle } from '@/lang/dialect/registry';
import { cachedExtensions, enabledIds, setExtensionEnabled, syncExtensions, type ExtensionRecord } from '@/lang/dialect/extensions';
import { parseAddress } from '@/lang/dialect/address';
import { adaptDialectSource, canonicalize, normalizeDialectRef, translateDialect } from '@/lang/dialect/canonicalize';
import { generateDialectDocs } from '@/lang/dialect/docs';
import { presetList } from '@/lang/dialect/presets';
import { checksum, readSignature, stripSignature } from '@/lang/dialect/signature';
import { extractDialectDirective } from '@/lang/dialect/sdev-format';
import type { DialectSpec } from '@/lang/dialect/spec';
import { downloadText } from '@/lib/download';
import { PromoteReadings } from './PromoteReadings';


interface Props {
  /** current editor content, so the panel can translate it in place */
  content?: string;
  onReplaceContent?: (next: string) => void;
  /** canonical sdev the understander already produced for exactly this file body */
  understoodSource?: string | null;
  /** run the code understander on the open file and return its canonical sdev */
  onUnderstand?: () => Promise<string | null>;
}

/**
 * "Personal sdev" — the IDE-side home for your dialect, your libraries and
 * your extensions. Everything here also has a full page; this panel keeps the
 * day-to-day actions one click from the editor.
 */
const AUTO_ADAPT_KEY = 'sdev_dialect_auto_adapt';

function readAutoAdapt(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(AUTO_ADAPT_KEY) === '1';
  } catch {
    return false;
  }
}

export function PersonalPanel({ content, onReplaceContent, understoodSource, onUnderstand }: Props) {
  const { dialects, activeSlug, activate, install, save } = useDialects();
  const [reference, setReference] = useState('');
  const [libRef, setLibRef] = useState('');
  const [libs, setLibs] = useState<LibraryBundle[]>(() => cachedLibraries());
  const [busy, setBusy] = useState(false);
  const { user } = useAuth();
  const [exts, setExts] = useState<ExtensionRecord[]>(() => cachedExtensions());
  const [enabled, setEnabled] = useState<string[]>(() => enabledIds());
  const [sourceChoice, setSourceChoice] = useState<string>('auto');
  const [autoAdapt, setAutoAdapt] = useState<boolean>(() => readAutoAdapt());
  const lastAutoAdaptedSumRef = useRef<string | null>(null);
  const [needsReading, setNeedsReading] = useState(false);
  const [understanding, setUnderstanding] = useState(false);
  const understandingRef = useRef(false);

  useEffect(() => {
    syncExtensions(user?.id ?? null).then((rows) => { setExts(rows); setEnabled(enabledIds()); }).catch(() => undefined);
  }, [user]);

  const allDialects = useMemo(() => {
    const bySlug = new Map<string, DialectSpec>();
    for (const preset of presetList()) bySlug.set(preset.spec.meta.slug, preset.spec);
    for (const d of dialects) bySlug.set(d.meta.slug, d);
    return [...bySlug.values()];
  }, [dialects]);

  const findKnownDialect = useCallback(
    (ref: string) => {
      const norm = normalizeDialectRef(ref);
      return allDialects.find((d) => d.meta.slug === ref || (norm !== null && d.meta.slug === norm)) ?? null;
    },
    [allDialects],
  );

  const active = useMemo(
    () => (activeSlug ? allDialects.find((d) => d.meta.slug === activeSlug) ?? null : null),
    [allDialects, activeSlug],
  );

  const toggleAutoAdapt = (checked: boolean) => {
    setAutoAdapt(checked);
    if (typeof localStorage !== 'undefined') {
      try { localStorage.setItem(AUTO_ADAPT_KEY, checked ? '1' : '0'); } catch { /* ignore */ }
    }
  };

  const explicitFromDialect = useMemo<DialectSpec | null | undefined>(() => {
    if (sourceChoice === 'auto') return undefined;
    if (sourceChoice === 'canonical') return null;
    return allDialects.find((d) => d.meta.slug === sourceChoice) ?? undefined;
  }, [sourceChoice, allDialects]);

  const adaptation = useMemo(() => {
    if (!content) return null;
    return adaptDialectSource(content, {
      fromDialect: explicitFromDialect,
      toDialect: active,
      findDialect: findKnownDialect,
      candidateDialects: allDialects,
      understoodCanonical: understoodSource,
    });
  }, [content, explicitFromDialect, active, findKnownDialect, allDialects, understoodSource]);

  // A file written without syntax is not canonical text: it only adapts once the
  // understander has read it. Find out (lazily, without loading the agent up
  // front) whether this file needs that reading.
  const passthrough = adaptation?.strategy === 'canonical-passthrough';
  useEffect(() => {
    if (!content || !passthrough || !onUnderstand) { setNeedsReading(false); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      import('@/lang/agent')
        .then(({ wordsNeedReading }) => { if (!cancelled) setNeedsReading(wordsNeedReading(stripSignature(content))); })
        .catch(() => { if (!cancelled) setNeedsReading(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [content, passthrough, onUnderstand]);

  /** Read the syntax-free file with the understander, then adapt its canonical form. */
  const adaptViaUnderstander = async (target: DialectSpec | null): Promise<boolean> => {
    if (!content || !onReplaceContent || !onUnderstand) return false;
    setUnderstanding(true);
    understandingRef.current = true;
    try {
      const canonical = await onUnderstand();
      if (!canonical) { toast.error('The code understander could not read this file.'); return false; }
      const res = adaptDialectSource(content, {
        fromDialect: explicitFromDialect,
        toDialect: target,
        findDialect: findKnownDialect,
        candidateDialects: allDialects,
        understoodCanonical: canonical,
      });
      if (!res.changed) { toast.info(`Already matches ${target?.meta.name ?? 'Canonical sdev'}`); return false; }
      lastAutoAdaptedSumRef.current = checksum(res.adapted);
      onReplaceContent(res.adapted);
      toast.success(`Understood and adapted to ${target?.meta.name ?? 'Canonical sdev'}`);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The code understander could not read this file.');
      return false;
    } finally {
      understandingRef.current = false;
      setUnderstanding(false);
    }
  };

  const sourceLabel = useMemo(() => {
    if (!adaptation) return 'Canonical sdev';
    if (adaptation.strategy === 'understood') return 'Syntax-free (understood)';
    if (!adaptation.sourceDialect) return 'Canonical sdev';
    return findKnownDialect(adaptation.sourceDialect)?.meta.name ?? adaptation.sourceDialect;
  }, [adaptation, findKnownDialect]);

  // Auto-adapt when opening a signed/directive/foreign-dialect file while autoAdapt is enabled
  useEffect(() => {
    if (!autoAdapt || !content || !onReplaceContent || !adaptation || !adaptation.changed || understandingRef.current) return;
    const currentSum = checksum(content);
    if (lastAutoAdaptedSumRef.current === currentSum) return;
    const hasExplicitForeignTag = Boolean(readSignature(content)?.dialect || extractDialectDirective(content));
    const hasForeignSurface = adaptation.sourceDialect !== null && adaptation.sourceDialect !== (active?.meta.slug ?? null);
    // a syntax-free file the understander has read adapts into the active dialect
    const understoodIntoDialect = adaptation.strategy === 'understood' && Boolean(active);
    if (!hasExplicitForeignTag && !hasForeignSurface && !understoodIntoDialect) return;
    lastAutoAdaptedSumRef.current = checksum(adaptation.adapted);
    onReplaceContent(adaptation.adapted);
    toast.success(`Auto-adapted from ${sourceLabel} to ${active?.meta.name ?? 'Canonical sdev'}`);
  }, [autoAdapt, content, onReplaceContent, adaptation, active, sourceLabel]);

  const handleActivateDialect = async (nextSlug: string | null) => {
    const nextSpec = nextSlug ? findKnownDialect(nextSlug) : null;
    if (autoAdapt && content && onReplaceContent && nextSlug !== activeSlug) {
      const res = adaptDialectSource(content, {
        fromDialect: active ?? undefined,
        toDialect: nextSpec,
        findDialect: findKnownDialect,
        candidateDialects: allDialects,
        understoodCanonical: understoodSource,
      });
      if (res.strategy === 'canonical-passthrough' && needsReading && onUnderstand) {
        activate(nextSlug);
        await adaptViaUnderstander(nextSpec);
        return;
      }
      if (res.changed) {
        lastAutoAdaptedSumRef.current = checksum(res.adapted);
        onReplaceContent(res.adapted);
        toast.success(`Adapted file to ${nextSpec?.meta.name ?? 'Canonical sdev'}`);
      }
    }
    activate(nextSlug);
  };

  const installDialect = async () => {
    if (!reference.trim()) return;
    setBusy(true);
    try {
      const spec = await install(reference.trim());
      toast.success(`Installed ${spec.meta.name}`);
      setReference('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not install that dialect');
    } finally { setBusy(false); }
  };

  const installLibrary = async () => {
    const address = parseAddress(libRef.trim());
    if (!address) { toast.error('Use @username/library'); return; }
    setBusy(true);
    try {
      const bundle = await fetchLibrary(address);
      setLibs(cachedLibraries());
      setLibRef('');
      toast.success(`Installed ${bundle.address}@${bundle.version}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not install that library');
    } finally { setBusy(false); }
  };

  /** Adapt the open editor file into the currently active dialect (or canonical sdev). */
  const handleAdaptToActive = async () => {
    if (!content || !onReplaceContent || !adaptation) return;
    if (adaptation.warning) toast.warning(adaptation.warning);
    if (adaptation.strategy === 'canonical-passthrough' && needsReading && onUnderstand) {
      await adaptViaUnderstander(active);
      return;
    }
    if (!adaptation.changed) {
      toast.info(`Already matches ${active?.meta.name ?? 'Canonical sdev'}`);
      return;
    }
    lastAutoAdaptedSumRef.current = checksum(adaptation.adapted);
    onReplaceContent(adaptation.adapted);
    if (adaptation.diagnostics?.length) {
      toast.warning(`${adaptation.diagnostics.length} disabled-feature warning(s) in ${active?.meta.name ?? 'target'}`);
    } else {
      toast.success(`Translated (${sourceLabel} → ${active?.meta.name ?? 'Canonical sdev'})`);
    }
  };

  /** Rewrite the open file: active dialect -> target dialect or canonical sdev. */
  const translateTo = (target: DialectSpec | null) => {
    if (!content || !onReplaceContent || !active) return;
    const next = target
      ? translateDialect(content, active, target)
      : canonicalize(content, active, { withPrelude: false }).source;
    lastAutoAdaptedSumRef.current = checksum(next);
    onReplaceContent(next);
    activate(target?.meta.slug ?? null);
    toast.success(target ? `Rewritten in ${target.meta.name}` : 'Rewritten in canonical sdev');
  };

  const downloadDocs = () => {
    if (!active) return;
    downloadText(generateDialectDocs(active), `${active.meta.slug}.documentation.md`, 'text/markdown');
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto text-xs">
      <div className="px-3 py-2 flex items-center justify-between border-b border-border/40">
        <span className="uppercase tracking-wider text-[10px] text-muted-foreground">Personal sdev</span>
        <Link to="/dialects" className="text-muted-foreground hover:text-foreground" aria-label="Open Dialect Studio">
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Dialects ------------------------------------------------------- */}
      <section className="p-3 space-y-2 border-b border-border/40">
        <div className="flex items-center gap-1.5 text-muted-foreground"><Languages className="h-3.5 w-3.5" /> Dialects</div>

        <button
          onClick={() => handleActivateDialect(null)}
          className={`w-full text-left rounded px-2 py-1.5 hover:bg-muted/60 flex items-center justify-between ${!activeSlug ? 'bg-muted/70' : ''}`}
        >
          <span>Canonical sdev</span>
          {!activeSlug && <Check className="h-3.5 w-3.5 text-primary" />}
        </button>

        {dialects.map((d) => (
          <div key={d.meta.slug} className="flex items-center gap-1">
            <button
              onClick={() => handleActivateDialect(d.meta.slug)}
              className={`flex-1 text-left rounded px-2 py-1.5 hover:bg-muted/60 flex items-center justify-between ${activeSlug === d.meta.slug ? 'bg-muted/70' : ''}`}
            >
              <span className="truncate">{d.meta.name}</span>
              <Badge variant="outline" className="ml-1 font-mono text-[10px]">v{d.meta.version}</Badge>
            </button>
            {activeSlug === d.meta.slug && content && onReplaceContent && (
              <Button size="icon" variant="ghost" className="h-7 w-7" title="Rewrite this file in canonical sdev" onClick={() => translateTo(null)}>
                <ArrowRightLeft className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        ))}

        {active && ((active.disabledFeatures?.length ?? 0) > 0 || (active.enabledFeatures?.length ?? 0) > 0 || (active.attachedExtensions?.length ?? 0) > 0 || (active.attachedLibraries?.length ?? 0) > 0) && (
          <div className="rounded border border-border/60 bg-muted/30 p-2 space-y-1 text-[10px] text-muted-foreground">
            <div className="font-mono uppercase tracking-wider text-foreground/80">Active Modular Spec</div>
            {(active.disabledFeatures?.length ?? 0) > 0 && (
              <div>Off: <span className="font-mono text-foreground">{active.disabledFeatures!.join(', ')}</span></div>
            )}
            {(active.enabledFeatures?.length ?? 0) > 0 && (
              <div>Opt-in: <span className="font-mono text-foreground">{active.enabledFeatures!.join(', ')}</span></div>
            )}
            {(active.attachedExtensions?.length ?? 0) > 0 && (
              <div>Ext: <span className="font-mono text-foreground">{active.attachedExtensions!.join(', ')}</span></div>
            )}
            {(active.attachedLibraries?.length ?? 0) > 0 && (
              <div>Libs: <span className="font-mono text-foreground">{active.attachedLibraries!.join(', ')}</span></div>
            )}
          </div>
        )}

        {/* Dialect Adapter ------------------------------------------------ */}
        <div data-testid="personal-dialect-adapter" className="rounded-md border border-border/60 bg-card/60 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-foreground">
              <Sparkles className="h-3 w-3 text-primary" /> Dialect Adapter
            </span>
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
              <input
                data-testid="personal-auto-adapt-toggle"
                type="checkbox"
                checked={autoAdapt}
                onChange={(e) => toggleAutoAdapt(e.target.checked)}
                className="accent-primary cursor-pointer"
              />
              Auto-adapt
            </label>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] text-muted-foreground block">Source dialect</label>
            <select
              aria-label="Source dialect"
              value={sourceChoice}
              onChange={(e) => setSourceChoice(e.target.value)}
              className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-[11px] outline-none focus:border-primary"
            >
              <option value="auto">Auto-detect ({sourceLabel})</option>
              <option value="canonical">Canonical sdev (Prism v2)</option>
              {allDialects.map((d) => (
                <option key={d.meta.slug} value={d.meta.slug}>
                  {d.meta.name} ({d.meta.slug})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="truncate">
              {sourceLabel} → <strong className="text-foreground">{active?.meta.name ?? 'Canonical'}</strong>
            </span>
            {adaptation?.strategy === 'signature-translated' && (
              <Badge variant="outline" className="font-mono text-[9px] shrink-0">#⟨sdev⟩</Badge>
            )}
          </div>

          {passthrough && needsReading && onUnderstand && (
            <p className="text-[10px] text-muted-foreground">Written without syntax — Translate reads it with the code understander first.</p>
          )}

          {adaptation?.warning && (
            <p className="text-[10px] text-amber-500">{adaptation.warning}</p>
          )}

          <div className="flex gap-1.5">
            <Button
              data-testid="personal-translate-btn"
              size="sm"
              className="h-7 flex-1 text-xs gap-1"
              disabled={!content || !onReplaceContent || understanding || !(adaptation?.changed || (passthrough && needsReading && onUnderstand))}
              onClick={handleAdaptToActive}
            >
              <ArrowRightLeft className="h-3 w-3" /> {understanding ? 'Understanding…' : 'Translate · Преведи'}
            </Button>
            {active && content && onReplaceContent && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[11px]"
                title="Convert active dialect file to canonical sdev"
                onClick={() => translateTo(null)}
              >
                Canonical
              </Button>
            )}
          </div>
        </div>

        <div className="flex gap-1.5 pt-1">
          <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="@user/dialect" className="h-7 text-xs font-mono" />
          <Button size="sm" variant="outline" className="h-7 px-2" onClick={installDialect} disabled={busy}>
            <Download className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="flex gap-1.5">
          <Button asChild size="sm" variant="outline" className="h-7 flex-1 text-xs"><Link to="/dialects">Studio</Link></Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={downloadDocs} disabled={!active}>
            <BookOpen className="h-3.5 w-3.5 mr-1" />Docs
          </Button>
        </div>

        <div className="flex gap-1.5">
          <Button asChild size="sm" variant="outline" className="h-7 flex-1 text-xs"><Link to="/my">My sdev</Link></Button>
          <Button asChild size="sm" variant="outline" className="h-7 flex-1 text-xs"><Link to="/explore">Explore</Link></Button>
        </div>
      </section>

      <PromoteReadings
        content={content}
        understoodSource={understoodSource}
        onUnderstand={onUnderstand}
        active={active}
        ownDialect={Boolean(active && dialects.some((d) => d.meta.slug === active.meta.slug))}
        save={save}
        activate={activate}
      />

      {/* Libraries ------------------------------------------------------ */}
      <section className="p-3 space-y-2 border-b border-border/40">
        <div className="flex items-center gap-1.5 text-muted-foreground"><Package className="h-3.5 w-3.5" /> Libraries</div>
        {libs.length === 0 && <p className="text-muted-foreground">None installed. Import with <code className="font-mono">use "@user/lib"</code>.</p>}
        {libs.map((b) => (
          <div key={b.address} className="flex items-center justify-between gap-1 rounded px-2 py-1.5 hover:bg-muted/60">
            <span className="font-mono truncate">{b.address}</span>
            <span className="flex items-center gap-1 shrink-0">
              <Badge variant="outline" className="font-mono text-[10px]">v{b.version}</Badge>
              <Button size="icon" variant="ghost" className="h-6 w-6" aria-label={`Remove ${b.address}`} onClick={() => { forgetBundle(b.address); setLibs(cachedLibraries()); }}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </span>
          </div>
        ))}
        <div className="flex gap-1.5 pt-1">
          <Input value={libRef} onChange={(e) => setLibRef(e.target.value)} placeholder="@user/library" className="h-7 text-xs font-mono" />
          <Button size="sm" variant="outline" className="h-7 px-2" onClick={installLibrary} disabled={busy}>
            <Download className="h-3.5 w-3.5" />
          </Button>
        </div>
        <Button asChild size="sm" variant="outline" className="h-7 w-full text-xs"><Link to="/libraries">Browse registry</Link></Button>
      </section>

      {/* Extensions ----------------------------------------------------- */}
      <section className="p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-muted-foreground"><Blocks className="h-3.5 w-3.5" /> Extensions</div>
        <p className="text-muted-foreground">Enabled extensions run ahead of your program: their functions are in scope and their operators work in your code.</p>
        {exts.length === 0 && <p className="text-muted-foreground">None yet.</p>}
        {exts.map((ext) => {
          const on = enabled.includes(ext.id);
          return (
            <button
              key={ext.id}
              onClick={() => { setExtensionEnabled(ext.id, !on); setEnabled(enabledIds()); }}
              className={`w-full text-left rounded px-2 py-1.5 hover:bg-muted/60 flex items-center justify-between ${on ? 'bg-muted/70' : ''}`}
            >
              <span className="truncate font-mono">{ext.kind === 'operator' && ext.symbol ? ext.symbol : ext.name}</span>
              {on ? <Check className="h-3.5 w-3.5 text-primary shrink-0" /> : <Badge variant="outline" className="text-[10px]">off</Badge>}
            </button>
          );
        })}
        <Button asChild size="sm" variant="outline" className="h-7 w-full text-xs"><Link to="/extensions">Manage extensions</Link></Button>
      </section>

    </div>
  );
}
