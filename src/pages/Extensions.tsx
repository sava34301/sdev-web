import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { GalleryHero } from '@/components/community/Gallery';
import { SdevCode } from '@/components/home/SdevCode';
import { openInIde, runSdevAsync, editionLabel, type RunResult } from '@/components/home/engine';
import { useReveal } from '@/hooks/useReveal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import {
  ArrowRight,
  Blocks,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Play,
  Plus,
  Power,
  Search,
  Send,
  Sparkles,
  TerminalSquare,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {
  BUILTIN_EXTENSIONS,
  PRECEDENCE_LEVELS,
  cachedExtensions,
  enabledIds,
  expandWithExtensions,
  hydrateExtension,
  installExtension,
  normalizeExtensionKind,
  removeLocalExtension,
  serializeExtensionForDb,
  setExtensionEnabled,
  syncExtensions,
  type ExtensionRecord,
  type NormalizedExtensionKind,
  type OperatorFixity,
} from '@/lang/dialect/extensions';

interface WorkbenchDraft {
  id: string;
  name: string;
  kind: NormalizedExtensionKind;
  symbol: string;
  precedence: number;
  fixity: OperatorFixity;
  handler: string;
  pattern: string;
  template: string;
  about: string;
  source: string;
  category: string;
  visibility: 'private' | 'unlisted' | 'public';
  usage: string;
}

interface TemplatePreset {
  key: string;
  label: string;
  badge: NormalizedExtensionKind;
  draft: WorkbenchDraft;
}

const WORKBENCH_TEMPLATES: TemplatePreset[] = [
  {
    key: 'pipe',
    label: '|> Pipeline',
    badge: 'operator',
    draft: {
      id: 'local-pipe-custom',
      name: 'pipe_forward',
      kind: 'operator',
      symbol: '|>',
      precedence: 1,
      fixity: 'infix',
      handler: 'pipe',
      pattern: '',
      template: '$pipe($lhs, $rhs)',
      about: 'Left-to-right pipeline operator (precedence 1): feeds LHS as the first argument to RHS.',
      source: '',
      category: 'Compiler & Operators',
      visibility: 'private',
      usage: `#!sdev v2
to double with n
  return n * 2
end

to add with a b
  return a + b
end

set score to 5 |> double |> add(7)
say "Pipeline result = " + str(score)`,
    },
  },
  {
    key: 'coalesce',
    label: '?? Coalesce',
    badge: 'operator',
    draft: {
      id: 'local-coalesce-custom',
      name: 'coalesce',
      kind: 'operator',
      symbol: '??',
      precedence: 4,
      fixity: 'infix',
      handler: 'coalesce',
      pattern: '',
      template: '',
      about: 'Nullish / zero fallback operator (precedence 4): evaluates a ?? b via coalesce(a, b).',
      source: `to coalesce with val fallback
  if not val
    return fallback
  end
  return val
end`,
      category: 'Compiler & Operators',
      visibility: 'private',
      usage: `#!sdev v2
set port to nothing ?? 8080
set active to 3000 ?? 8080
say "port = " + str(port) + ", active = " + str(active)`,
    },
  },
  {
    key: 'prefix',
    label: '~ Prefix Op',
    badge: 'operator',
    draft: {
      id: 'local-prefix-custom',
      name: 'invert',
      kind: 'operator',
      symbol: '~',
      precedence: 9,
      fixity: 'prefix',
      handler: 'invert_num',
      pattern: '',
      template: '',
      about: 'Prefix unary operator (precedence 9): ~x compiles directly to invert_num(x).',
      source: `to invert_num with x
  return 0 - x
end`,
      category: 'Compiler & Operators',
      visibility: 'private',
      usage: `#!sdev v2
set a to 14
say "~14 = " + str(~a)
say "~(3 + 4) = " + str(~(3 + 4))`,
    },
  },
  {
    key: 'times',
    label: 'times Loop',
    badge: 'construct',
    draft: {
      id: 'local-times-custom',
      name: 'times_loop',
      kind: 'construct',
      symbol: 'times',
      precedence: 5,
      fixity: 'infix',
      handler: 'times_loop',
      pattern: `times $count
  $body
end`,
      template: `for each __rep in range($count)
  $body
end`,
      about: 'Repeat block syntax construct: expands "times N ... end" into a canonical sdev v2 loop.',
      source: '',
      category: 'Control Flow',
      visibility: 'private',
      usage: `#!sdev v2
set total to 0
times 4
  set total to total + 5
end
say "After 4 repeats: " + str(total)`,
    },
  },
  {
    key: 'unless',
    label: 'unless Guard',
    badge: 'construct',
    draft: {
      id: 'local-unless-custom',
      name: 'unless_guard',
      kind: 'construct',
      symbol: 'unless',
      precedence: 5,
      fixity: 'infix',
      handler: 'unless_guard',
      pattern: `unless $cond
  $body
end`,
      template: `if not ($cond)
  $body
end`,
      about: 'Inverted conditional construct: compiles "unless cond ... end" into "if not (cond) ... end".',
      source: '',
      category: 'Control Flow',
      visibility: 'private',
      usage: `#!sdev v2
set temp to 22
unless temp > 30
  say "Nominal temp: " + str(temp)
end`,
    },
  },
  {
    key: 'clamp',
    label: 'clamp Function',
    badge: 'function',
    draft: {
      id: 'local-clamp-custom',
      name: 'clamp',
      kind: 'function',
      symbol: '',
      precedence: 5,
      fixity: 'infix',
      handler: 'clamp',
      pattern: '',
      template: '',
      about: 'Prelude helper function: clamps x inside inclusive bounds [lo, hi].',
      source: `to clamp with x lo hi
  if x < lo
    return lo
  end
  if x > hi
    return hi
  end
  return x
end`,
      category: 'Core & Math',
      visibility: 'private',
      usage: `#!sdev v2
say "clamp(-5, 0, 100) = " + str(clamp(-5, 0, 100))
say "clamp(142, 0, 100) = " + str(clamp(142, 0, 100))`,
    },
  },
];

function kindBadgeClasses(kind: NormalizedExtensionKind): string {
  switch (kind) {
    case 'operator':
      return 'border-primary/40 bg-primary/10 text-primary';
    case 'construct':
      return 'border-foreground/30 bg-[hsl(var(--lime))/0.28] text-foreground';
    default:
      return 'border-border bg-muted/60 text-muted-foreground';
  }
}

function defaultUsageFor(ext: ExtensionRecord): string {
  if (ext.usage?.trim()) return ext.usage.trim();
  const kind = normalizeExtensionKind(ext.kind);
  const usesV1 = /\bconjure\b/.test(ext.source);
  if (kind === 'construct' && ext.pattern?.trim()) {
    const sampleHeader = ext.pattern
      .split('\n')[0]
      .replace(/\$count|\$n/g, '3')
      .replace(/\$cond/g, 'false')
      .replace(/\$idx|\$var/g, 'i')
      .replace(/\$[A-Za-z_][A-Za-z0-9_]*/g, '1');
    return ext.pattern.includes('$body')
      ? `#!sdev v2\n${sampleHeader}\n  say "running construct"\nend`
      : `#!sdev v2\n${sampleHeader}`;
  }
  if (kind === 'operator' && ext.symbol) {
    if (ext.fixity === 'prefix') {
      return usesV1 ? `speak(${ext.symbol}12)` : `#!sdev v2\nsay str(${ext.symbol}12)`;
    }
    if (ext.symbol === '|>') {
      return `#!sdev v2\nto double with n\n  return n * 2\nend\nsay str(21 |> double)`;
    }
    return usesV1 ? `speak(4 ${ext.symbol} 10)` : `#!sdev v2\nsay str(4 ${ext.symbol} 10)`;
  }
  return usesV1 ? `speak(${ext.name}(21))` : `#!sdev v2\nsay str(${ext.name}(21))`;
}

function recordToDraft(ext: ExtensionRecord): WorkbenchDraft {
  const h = hydrateExtension(ext);
  const kind = normalizeExtensionKind(h.kind);
  return {
    id: h.id,
    name: h.name,
    kind,
    symbol: h.symbol ?? '',
    precedence: h.precedence ?? (h.fixity === 'prefix' ? 9 : 5),
    fixity: h.fixity ?? 'infix',
    handler: h.handler ?? h.name,
    pattern: h.pattern ?? '',
    template: h.template ?? '',
    about: h.about ?? '',
    source: h.source,
    category: h.category ?? (kind === 'construct' ? 'Control Flow' : kind === 'operator' ? 'Compiler & Operators' : 'Core & Math'),
    visibility: h.visibility ?? 'private',
    usage: defaultUsageFor(h),
  };
}

function draftToRecord(draft: WorkbenchDraft): ExtensionRecord {
  return {
    id: draft.id || `local-${draft.name.trim() || 'custom'}`,
    name: draft.name.trim() || 'custom_ext',
    kind: draft.kind,
    symbol: draft.kind === 'function' ? null : draft.symbol.trim() || null,
    precedence: draft.kind === 'operator' ? draft.precedence : null,
    fixity: draft.kind === 'operator' ? draft.fixity : undefined,
    handler: draft.kind === 'operator' ? (draft.handler.trim() || draft.name.trim()) : null,
    pattern: draft.kind === 'construct' ? draft.pattern : null,
    template: draft.kind === 'function' ? null : draft.template.trim() || null,
    about: draft.about.trim() || null,
    source: draft.source,
    category: draft.category,
    visibility: draft.visibility,
    usage: draft.usage,
  };
}

interface GalleryExtensionCardProps {
  ext: ExtensionRecord;
  author: string;
  enabled: boolean;
  isOwn?: boolean;
  onToggle: (ext: ExtensionRecord) => void;
  onInspect: (ext: ExtensionRecord) => void;
  onPropose?: (ext: ExtensionRecord) => void;
  onDelete?: (ext: ExtensionRecord) => void;
}

function GalleryExtensionCard({
  ext,
  author,
  enabled,
  isOwn,
  onToggle,
  onInspect,
  onPropose,
  onDelete,
}: GalleryExtensionCardProps) {
  const hydrated = useMemo(() => hydrateExtension(ext), [ext]);
  const kind = normalizeExtensionKind(hydrated.kind);
  const usage = useMemo(() => defaultUsageFor(hydrated), [hydrated]);
  const preview = useMemo(() => expandWithExtensions(usage, [hydrated]), [usage, hydrated]);
  const [view, setView] = useState<'usage' | 'canonical' | 'def'>('usage');
  const [runRes, setRunRes] = useState<RunResult | null>(null);
  const [running, setRunning] = useState(false);

  const extraKw = useMemo(() => {
    const s = new Set<string>();
    if (kind === 'construct' && hydrated.symbol) s.add(hydrated.symbol);
    return s.size ? s : undefined;
  }, [kind, hydrated.symbol]);

  const runCardExample = async () => {
    setRunning(true);
    try {
      setRunRes(await runSdevAsync(preview.source));
    } finally {
      setRunning(false);
    }
  };

  const definitionCode = useMemo(() => {
    if (kind === 'construct') {
      const parts: string[] = [];
      if (hydrated.pattern) parts.push(`# Pattern\n${hydrated.pattern.trim()}`);
      if (hydrated.template) parts.push(`# Compiles to canonical sdev v2\n${hydrated.template.trim()}`);
      if (hydrated.source.trim()) parts.push(`# Supporting helper\n${hydrated.source.trim()}`);
      return parts.join('\n\n') || '# (syntax rule)';
    }
    if (kind === 'operator') {
      const header = `# ${hydrated.fixity ?? 'infix'} "${hydrated.symbol ?? ''}" · precedence ${hydrated.precedence ?? 5}${hydrated.template ? ` · inline: ${hydrated.template}` : ` -> ${hydrated.handler || hydrated.name}(...)`}`;
      return hydrated.source.trim() ? `${header}\n${hydrated.source.trim()}` : header;
    }
    return hydrated.source.trim() || '# (empty helper)';
  }, [kind, hydrated]);

  return (
    <article
      data-testid={`extension-card-${hydrated.id}`}
      className={`flex min-w-0 flex-col rounded-2xl border bg-card p-5 transition-[border-color] ${enabled ? 'border-foreground/45 ring-1 ring-[hsl(var(--lime))]' : 'border-border hover:border-foreground/30'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-display text-xl font-bold">{hydrated.name}</h3>
            {hydrated.symbol && (
              <code className="rounded bg-[hsl(var(--lime))] px-1.5 py-0.5 font-mono text-xs font-semibold text-[hsl(var(--ink))]">
                {hydrated.symbol}
              </code>
            )}
            <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${kindBadgeClasses(kind)}`}>
              {kind}
            </span>
            {kind === 'operator' && hydrated.precedence && (
              <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                {hydrated.fixity ?? 'infix'} · prec {hydrated.precedence}
              </span>
            )}
          </div>
          <p className="mt-1 font-mono text-xs text-muted-foreground">
            {author}{hydrated.category ? ` · ${hydrated.category}` : ''}{isOwn && hydrated.visibility ? ` · ${hydrated.visibility}` : ''}
          </p>
        </div>

        {enabled && (
          <span className="shrink-0 rounded-full bg-[hsl(var(--lime))] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[hsl(var(--ink))]">
            Active
          </span>
        )}
      </div>

      {hydrated.about && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{hydrated.about}</p>}

      <div className="ink mt-4 overflow-hidden rounded-xl border border-border">
        <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
          <div className="flex items-center gap-1">
            {([
              ['usage', 'Before (usage)'],
              ['canonical', 'After (v2)'],
              ['def', 'Rule & source'],
            ] as const).map(([tabKey, tabLabel]) => (
              <button
                key={tabKey}
                onClick={() => setView(tabKey)}
                className={`rounded px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-colors ${view === tabKey ? 'bg-foreground/15 text-[hsl(var(--lime))]' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {tabLabel}
              </button>
            ))}
          </div>
          {preview.steps.length > 0 && (
            <span className="font-mono text-[10px] text-muted-foreground">
              {preview.steps.reduce((acc, s) => acc + s.rewrites, 0)} pass{preview.steps.reduce((acc, s) => acc + s.rewrites, 0) === 1 ? '' : 'es'}
            </span>
          )}
        </div>
        <div className="max-h-56 overflow-auto p-3.5">
          <SdevCode
            code={view === 'usage' ? usage : view === 'canonical' ? preview.source : definitionCode}
            extraKeywords={view === 'usage' ? extraKw : undefined}
            className="text-[12px]"
          />
        </div>
      </div>

      {runRes && (
        <div data-testid="gallery-try-output" className="mt-3 rounded-lg border border-border bg-background p-3 font-mono text-xs leading-5">
          <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
            <span>{editionLabel(runRes.edition)}</span>
            <span>{runRes.ms.toFixed(1)} ms</span>
          </div>
          {runRes.lines.map((l, idx) => (
            <p key={idx}>› {l}</p>
          ))}
          {runRes.error && <p className="text-destructive">{runRes.error}</p>}
          {!runRes.error && runRes.lines.length === 0 && <p className="text-muted-foreground">Ran with no output.</p>}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
        <button
          data-testid={`extension-install-${hydrated.id}`}
          onClick={() => onToggle(hydrated)}
          className={enabled ? 'btn-line !h-8 !px-3.5 !text-xs' : 'btn-ink !h-8 !px-3.5 !text-xs'}
        >
          {enabled ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
          {enabled ? 'Enabled' : 'Install & enable'}
        </button>

        <button onClick={() => void runCardExample()} disabled={running} className="btn-line !h-8 !px-3.5 !text-xs">
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          Run
        </button>

        <button onClick={() => onInspect(hydrated)} className="btn-line !h-8 !px-3.5 !text-xs">
          <Wrench className="h-3.5 w-3.5" /> Workbench
        </button>

        {isOwn && onPropose && (
          <button onClick={() => onPropose(hydrated)} className="btn-line !h-8 !px-3 !text-xs">
            <Send className="h-3.5 w-3.5" /> Propose
          </button>
        )}

        {isOwn && onDelete && (
          <button
            onClick={() => onDelete(hydrated)}
            aria-label={`Delete ${hydrated.name}`}
            className="ml-auto grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </article>
  );
}

export default function Extensions() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [mine, setMine] = useState<ExtensionRecord[]>([]);
  const [publicOnes, setPublicOnes] = useState<ExtensionRecord[]>([]);
  const [localCached, setLocalCached] = useState<ExtensionRecord[]>(() => cachedExtensions());
  const [enabled, setEnabled] = useState<string[]>(() => enabledIds());

  // Workbench state
  const [activeTemplateKey, setActiveTemplateKey] = useState<string>('pipe');
  const [draft, setDraft] = useState<WorkbenchDraft>(() => structuredClone(WORKBENCH_TEMPLATES[0].draft));
  const [composeWithActive, setComposeWithActive] = useState(true);
  const [previewMode, setPreviewMode] = useState<'full' | 'body'>('full');
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [runningTest, setRunningTest] = useState(false);
  const [busySave, setBusySave] = useState(false);

  // Gallery filtering
  const [kindFilter, setKindFilter] = useState<'all' | NormalizedExtensionKind>('all');
  const [query, setQuery] = useState('');

  // Core proposal dialog
  const [proposing, setProposing] = useState<ExtensionRecord | null>(null);
  const [rationale, setRationale] = useState('');
  const [filingProposal, setFilingProposal] = useState(false);

  const refreshLocal = useCallback(() => {
    setLocalCached(cachedExtensions());
    setEnabled(enabledIds());
  }, []);

  const load = useCallback(async () => {
    try {
      if (user) {
        const synced = await syncExtensions(user.id);
        setMine(synced.filter((e) => e.owner === user.id || (!e.id.startsWith('local-') && !e.id.startsWith('builtin-') && !e.id.startsWith('starter-'))));
      } else {
        setMine([]);
      }
      const { data: pub } = await supabase
        .from('sdev_extensions')
        .select('id, name, kind, symbol, precedence, about, source, visibility, user_id')
        .eq('visibility', 'public')
        .order('created_at', { ascending: false })
        .limit(40);
      setPublicOnes(
        Array.isArray(pub)
          ? (pub as (ExtensionRecord & { user_id?: string })[]).map((r) => hydrateExtension({ ...r, owner: r.user_id }))
          : [],
      );
    } catch {
      /* offline: local cache stays authoritative */
    } finally {
      refreshLocal();
    }
  }, [user, refreshLocal]);

  useEffect(() => {
    void load();
  }, [load]);

  useReveal([publicOnes.length, mine.length]);

  const draftRecord = useMemo(() => draftToRecord(draft), [draft]);

  const workbenchExpansion = useMemo(() => {
    const activeOthers = composeWithActive
      ? localCached.filter((e) => enabled.includes(e.id) && e.id !== draftRecord.id && e.name !== draftRecord.name)
      : [];
    return expandWithExtensions(draft.usage, [draftRecord, ...activeOthers]);
  }, [draft.usage, draftRecord, composeWithActive, localCached, enabled]);

  const workbenchKeywords = useMemo(() => {
    const k = new Set<string>();
    if (draft.kind === 'construct' && draft.symbol.trim()) k.add(draft.symbol.trim());
    return k.size ? k : undefined;
  }, [draft.kind, draft.symbol]);

  const draftIsEnabled = useMemo(
    () => enabled.includes(draftRecord.id) || localCached.some((e) => e.name === draftRecord.name && enabled.includes(e.id)),
    [enabled, localCached, draftRecord],
  );

  const selectTemplate = (preset: TemplatePreset) => {
    setActiveTemplateKey(preset.key);
    setDraft(structuredClone(preset.draft));
    setRunResult(null);
  };

  const startBlank = (kind: NormalizedExtensionKind) => {
    setActiveTemplateKey(`blank-${kind}`);
    setRunResult(null);
    if (kind === 'operator') {
      setDraft({
        id: `local-op-${Date.now()}`,
        name: 'avg',
        kind: 'operator',
        symbol: '^^',
        precedence: 6,
        fixity: 'infix',
        handler: 'avg',
        pattern: '',
        template: '',
        about: 'Average two values: a ^^ b compiles to avg(a, b).',
        source: 'to avg with a b\n  return (a + b) / 2\nend',
        category: 'Compiler & Operators',
        visibility: 'private',
        usage: '#!sdev v2\nsay "4 ^^ 10 = " + str(4 ^^ 10)',
      });
    } else if (kind === 'construct') {
      setDraft({
        id: `local-construct-${Date.now()}`,
        name: 'until_loop',
        kind: 'construct',
        symbol: 'until',
        precedence: 5,
        fixity: 'infix',
        handler: 'until_loop',
        pattern: 'until $cond\n  $body\nend',
        template: 'while not ($cond)\n  $body\nend',
        about: 'Loop until condition becomes true.',
        source: '',
        category: 'Control Flow',
        visibility: 'private',
        usage: '#!sdev v2\nset n to 1\nuntil n > 3\n  say "n = " + str(n)\n  set n to n + 1\nend',
      });
    } else {
      setDraft({
        id: `local-fn-${Date.now()}`,
        name: 'twice',
        kind: 'function',
        symbol: '',
        precedence: 5,
        fixity: 'infix',
        handler: 'twice',
        pattern: '',
        template: '',
        about: 'Double any number.',
        source: 'to twice with n\n  return n * 2\nend',
        category: 'Core & Math',
        visibility: 'private',
        usage: '#!sdev v2\nsay "twice(21) = " + str(twice(21))',
      });
    }
  };

  const loadIntoWorkbench = (ext: ExtensionRecord) => {
    setActiveTemplateKey('custom');
    setDraft(recordToDraft(ext));
    setRunResult(null);
    document.getElementById('workbench')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast.success(`Loaded "${ext.name}" into Workbench`);
  };

  const toggleExtension = (ext: ExtensionRecord) => {
    const isOn = enabled.includes(ext.id);
    if (isOn) {
      setExtensionEnabled(ext.id, false);
      toast.success(`Disabled "${ext.name}"`);
    } else {
      installExtension(ext);
      toast.success(`Enabled "${ext.name}" — active in the Web IDE & CLI`);
    }
    refreshLocal();
  };

  const toggleDraftLocal = () => {
    const rec = draftToRecord(draft);
    if (draftIsEnabled) {
      const matching = localCached.filter((e) => e.id === rec.id || e.name === rec.name);
      for (const m of matching) setExtensionEnabled(m.id, false);
      refreshLocal();
      toast.success(`Disabled "${rec.name}" locally`);
    } else {
      installExtension(rec);
      refreshLocal();
      toast.success(`"${rec.name}" enabled locally — ready in the IDE!`);
    }
  };

  const runWorkbenchTest = async () => {
    setRunningTest(true);
    try {
      const res = await runSdevAsync(workbenchExpansion.source);
      setRunResult(res);
    } finally {
      setRunningTest(false);
    }
  };

  const saveAndPublish = async () => {
    if (!draft.name.trim()) {
      toast.error('Give your compiler addition a name.');
      return;
    }
    if (draft.kind === 'operator' && !draft.symbol.trim()) {
      toast.error('Operators need a symbol (like ^^, |>, or ~).');
      return;
    }
    if (draft.kind === 'construct' && (!draft.pattern.trim() || !draft.template.trim())) {
      toast.error('Constructs require both a syntax pattern and a canonical v2 expansion template.');
      return;
    }
    if (draft.kind === 'function' && !draft.source.trim()) {
      toast.error('Functions require sdev source code.');
      return;
    }

    const rec = draftToRecord(draft);

    if (!user) {
      // Allow local-first saving & enabling even when offline / signed out.
      installExtension(rec);
      refreshLocal();
      toast.success(`Saved & enabled "${rec.name}" locally on this device (sign in to publish to the community).`);
      return;
    }

    setBusySave(true);
    try {
      const payload = serializeExtensionForDb(rec);
      const { error } = await supabase.from('sdev_extensions').upsert(
        {
          user_id: user.id,
          name: payload.name,
          kind: payload.kind,
          symbol: payload.symbol,
          precedence: payload.precedence,
          about: payload.about,
          source: payload.source,
          visibility: payload.visibility,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,name' },
      );
      if (error) throw error;
      await load();
      // Enable the newly saved record locally as well.
      const saved = cachedExtensions().find((e) => e.name === payload.name && e.owner === user.id);
      if (saved) {
        setExtensionEnabled(saved.id, true);
        refreshLocal();
      }
      toast.success(payload.visibility === 'public' ? `Published "${payload.name}" to the community!` : `Saved "${payload.name}" to your account`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save extension');
    } finally {
      setBusySave(false);
    }
  };

  const submitProposal = async () => {
    if (!user || !proposing) return;
    setFilingProposal(true);
    try {
      const payload = serializeExtensionForDb(proposing);
      const { error } = await supabase.from('core_requests').insert({
        user_id: user.id,
        extension_id: proposing.id,
        title: proposing.name,
        rationale: rationale.trim(),
        source: payload.source,
      });
      if (error) throw error;
      toast.success('Proposal filed — thank you for shaping core sdev.');
      setProposing(null);
      setRationale('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not file the proposal');
    } finally {
      setFilingProposal(false);
    }
  };

  const remove = async (ext: ExtensionRecord) => {
    try {
      if (user && !ext.id.startsWith('local-') && !ext.id.startsWith('builtin-')) {
        const { error } = await supabase.from('sdev_extensions').delete().eq('id', ext.id);
        if (error) throw error;
      }
      removeLocalExtension(ext.id);
      await load();
      toast.success(`Removed "${ext.name}"`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete extension');
    }
  };

  const galleryItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const seenIds = new Set<string>();
    const combined: Array<{ ext: ExtensionRecord; author: string; isOwn?: boolean }> = [];

    for (const ext of BUILTIN_EXTENSIONS) {
      seenIds.add(ext.id);
      combined.push({ ext, author: 'sdev built-in starter' });
    }
    for (const ext of publicOnes) {
      if (seenIds.has(ext.id)) continue;
      seenIds.add(ext.id);
      combined.push({ ext, author: 'community', isOwn: Boolean(user && ext.owner === user.id) });
    }

    return combined.filter(({ ext, author }) => {
      const kind = normalizeExtensionKind(ext.kind);
      if (kindFilter !== 'all' && kind !== kindFilter) return false;
      if (!q) return true;
      return (
        ext.name.toLowerCase().includes(q) ||
        (ext.symbol ?? '').toLowerCase().includes(q) ||
        (ext.about ?? '').toLowerCase().includes(q) ||
        (ext.category ?? '').toLowerCase().includes(q) ||
        author.toLowerCase().includes(q)
      );
    });
  }, [publicOnes, user, kindFilter, query]);

  const localOnlyCustoms = useMemo(() => {
    const builtinIds = new Set(BUILTIN_EXTENSIONS.map((e) => e.id));
    const mineIds = new Set(mine.map((e) => e.id));
    const pubIds = new Set(publicOnes.map((e) => e.id));
    return localCached.filter((e) => !builtinIds.has(e.id) && !mineIds.has(e.id) && !pubIds.has(e.id));
  }, [localCached, mine, publicOnes]);

  const personalExtensions = useMemo(() => [...mine, ...localOnlyCustoms], [mine, localOnlyCustoms]);

  const enabledCount = enabled.length;

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="extensions-page">
      <SEO
        title="Extensions — Compiler Additions, Operators & Syntax Constructs"
        description="Extend sdev deterministically with custom operators (precedence 1–9), syntax constructs, and prelude functions compiled directly to canonical sdev v2."
        path="/extensions"
      />

      <SiteNav />

      <GalleryHero
        label="Extensions · Deterministic Compiler Additions"
        title="Teach sdev"
        accent="new syntax."
        intro="Define custom operators with explicit precedence, syntax constructs that expand into canonical sdev v2, and reusable prelude functions — zero AI prompts, zero compiler forks."
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <a href="#workbench" className="btn-ink">
            <Wrench className="h-4 w-4" /> Open Workbench
          </a>
          <Link to="/libraries" className="btn-line">
            Package Libraries
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2 font-mono text-xs text-muted-foreground">
            <span className={`h-2 w-2 rounded-full ${enabledCount > 0 ? 'bg-[hsl(var(--lime))]' : 'bg-muted-foreground/40'}`} />
            {enabledCount} enabled in IDE
          </span>
        </div>
      </GalleryHero>

      {/* §01 — Educational Compiler Pipeline Explanation */}
      <section className="wrap py-14" data-testid="extensions-how-it-works">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/15 pt-6">
          <div>
            <p className="label">§01 — How Compiler Extensions Work</p>
            <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">
              Three deterministic passes before <span className="serif-i font-normal text-primary">compilation.</span>
            </h2>
          </div>
          <p className="max-w-md text-sm text-muted-foreground">
            Every enabled extension lowers straight to canonical <code className="font-mono text-xs text-foreground">sdev v2</code>, preserving string literals, comments, <code className="font-mono text-xs text-foreground">#!sdev v2</code> headers, and <code className="font-mono text-xs text-foreground">board</code> firmware blocks.
          </p>
        </div>

        <div className="grid gap-px overflow-hidden rounded-2xl border border-border bg-border md:grid-cols-3">
          <div className="bg-card p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-primary">Pass 01 · Syntax</span>
                <Code2 className="h-4 w-4 text-primary" />
              </div>
              <h3 className="mt-3 font-display text-2xl font-bold">Syntax Constructs</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Pattern-matched statements and block macros like <code className="font-mono text-xs text-foreground">times N … end</code> or <code className="font-mono text-xs text-foreground">unless cond … end</code> rewrite deterministically into canonical loops and branches.
              </p>
            </div>
            <div className="ink mt-5 rounded-xl border border-border p-3.5 text-[11px] font-mono">
              <div className="text-[#7d8783]"># times 4 ... end  ──▶</div>
              <div className="mt-1 text-[#c8ff2e]">for each __rep in range(4)</div>
            </div>
          </div>

          <div className="bg-card p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-primary">Pass 02 · Precedence 1–9</span>
                <Layers className="h-4 w-4 text-primary" />
              </div>
              <h3 className="mt-3 font-display text-2xl font-bold">Custom Operators</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Define infix (<code className="font-mono text-xs text-foreground">a |&gt; b</code>, <code className="font-mono text-xs text-foreground">a ?? b</code>) or prefix (<code className="font-mono text-xs text-foreground">~x</code>) operators with explicit precedence <code className="font-mono text-xs text-foreground">1–9</code>, calling a handler function or inline rewrite.
              </p>
            </div>
            <div className="ink mt-5 rounded-xl border border-border p-3.5 text-[11px] font-mono">
              <div className="text-[#7d8783]"># prec 6 before prec 1  ──▶</div>
              <div className="mt-1 text-[#c8ff2e]">clamp(avg(4, 10), 0, 8)</div>
            </div>
          </div>

          <div className="bg-card p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-primary">Pass 03 · Prelude</span>
                <Blocks className="h-4 w-4 text-primary" />
              </div>
              <h3 className="mt-3 font-display text-2xl font-bold">Prelude Functions</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Pure sdev helpers (<code className="font-mono text-xs text-foreground">clamp</code>, <code className="font-mono text-xs text-foreground">pipe_map</code>, <code className="font-mono text-xs text-foreground">coalesce</code>) are deduplicated and compiled ahead of user code on WebAssembly, Classic v1, and native x86-64.
              </p>
            </div>
            <div className="ink mt-5 rounded-xl border border-border p-3.5 text-[11px] font-mono">
              <div className="text-[#7d8783]"># injected after #!sdev v2</div>
              <div className="mt-1 text-[#3ddc97]">to clamp with x lo hi ... end</div>
            </div>
          </div>
        </div>

        {/* Precedence scale quick strip */}
        <div className="mt-4 rounded-2xl border border-border bg-card px-5 py-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="label shrink-0">Precedence ruler (1–9)</span>
            <div className="flex flex-wrap gap-2">
              {PRECEDENCE_LEVELS.map((tier) => (
                <span
                  key={tier.level}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 font-mono text-[11px]"
                >
                  <strong className="text-primary">{tier.level}</strong>
                  <span className="text-muted-foreground">{tier.label}</span>
                  <code className="text-foreground">{tier.example}</code>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* §02 — Interactive Compiler Addition & Operator Workbench */}
      <section id="workbench" className="wrap py-12 border-t border-foreground/15" data-testid="extensions-workbench">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="label">§02 — Interactive Workbench</p>
            <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">
              Compiler Addition &amp; Operator <span className="serif-i font-normal text-primary">Workbench.</span>
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => startBlank('operator')} className="btn-line !h-8 !px-3 !text-xs">
              <Plus className="h-3.5 w-3.5" /> New Operator
            </button>
            <button onClick={() => startBlank('construct')} className="btn-line !h-8 !px-3 !text-xs">
              <Plus className="h-3.5 w-3.5" /> New Construct
            </button>
            <button onClick={() => startBlank('function')} className="btn-line !h-8 !px-3 !text-xs">
              <Plus className="h-3.5 w-3.5" /> New Function
            </button>
          </div>
        </div>

        {/* Template strip */}
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <span className="label mr-1">Starter templates</span>
          {WORKBENCH_TEMPLATES.map((tpl) => {
            const active = activeTemplateKey === tpl.key;
            return (
              <button
                key={tpl.key}
                onClick={() => selectTemplate(tpl)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-mono text-xs transition-colors ${
                  active
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-card text-muted-foreground hover:border-foreground/40 hover:text-foreground'
                }`}
              >
                <span>{tpl.label}</span>
                <span className={`rounded px-1 text-[9px] uppercase ${active ? 'bg-background/20 text-background' : 'bg-muted text-muted-foreground'}`}>
                  {tpl.badge}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-8 lg:grid-cols-[480px_1fr] items-start">
          {/* Left: Authoring form */}
          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="ext-name">Extension name</Label>
                <Input
                  id="ext-name"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="coalesce"
                  className="mt-1 font-mono text-xs bg-background"
                />
              </div>
              <div>
                <Label>Addition kind</Label>
                <Select
                  value={draft.kind}
                  onValueChange={(v) => setDraft({ ...draft, kind: v as NormalizedExtensionKind })}
                >
                  <SelectTrigger className="mt-1 bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="operator">Operator (infix / prefix)</SelectItem>
                    <SelectItem value="construct">Syntax Construct (macro)</SelectItem>
                    <SelectItem value="function">Function (prelude helper)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {draft.kind === 'operator' && (
              <div className="rounded-xl border border-border bg-background/70 p-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label htmlFor="ext-symbol" className="text-xs">Symbol</Label>
                    <Input
                      id="ext-symbol"
                      value={draft.symbol}
                      onChange={(e) => setDraft({ ...draft, symbol: e.target.value })}
                      placeholder="??"
                      className="mt-1 font-mono text-xs bg-card"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Fixity</Label>
                    <Select
                      value={draft.fixity}
                      onValueChange={(v) =>
                        setDraft({
                          ...draft,
                          fixity: v as OperatorFixity,
                          precedence: v === 'prefix' ? 9 : draft.precedence,
                        })
                      }
                    >
                      <SelectTrigger className="mt-1 bg-card text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="infix">Infix (a ⊕ b)</SelectItem>
                        <SelectItem value="prefix">Prefix (⊕ a)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">Precedence (1–9)</Label>
                    <Select
                      value={String(draft.precedence)}
                      onValueChange={(v) => setDraft({ ...draft, precedence: Number(v) })}
                    >
                      <SelectTrigger className="mt-1 bg-card font-mono text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {PRECEDENCE_LEVELS.map((tier) => (
                          <SelectItem key={tier.level} value={String(tier.level)}>
                            {tier.level} · {tier.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="ext-handler" className="text-xs">Target handler function</Label>
                    <Input
                      id="ext-handler"
                      value={draft.handler}
                      onChange={(e) => setDraft({ ...draft, handler: e.target.value })}
                      placeholder="coalesce"
                      className="mt-1 font-mono text-xs bg-card"
                    />
                  </div>
                  <div>
                    <Label htmlFor="ext-op-template" className="text-xs">Inline rewrite (optional)</Label>
                    <Input
                      id="ext-op-template"
                      value={draft.template}
                      onChange={(e) => setDraft({ ...draft, template: e.target.value })}
                      placeholder="($lhs + $rhs) / 2 or $pipe($lhs, $rhs)"
                      className="mt-1 font-mono text-xs bg-card"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Leave inline rewrite blank to desugar <code className="font-mono">{draft.fixity === 'prefix' ? `${draft.symbol || '~'}x` : `a ${draft.symbol || '⊕'} b`}</code> into <code className="font-mono">{draft.handler || draft.name || 'fn'}({draft.fixity === 'prefix' ? 'x' : 'a, b'})</code>, or use <code className="font-mono">$lhs</code> / <code className="font-mono">$rhs</code> / <code className="font-mono">$pipe($lhs, $rhs)</code>.
                </p>
              </div>
            )}

            {draft.kind === 'construct' && (
              <div className="rounded-xl border border-border bg-background/70 p-4 space-y-3">
                <div>
                  <Label htmlFor="ext-trigger" className="text-xs">Trigger keyword / symbol</Label>
                  <Input
                    id="ext-trigger"
                    value={draft.symbol}
                    onChange={(e) => setDraft({ ...draft, symbol: e.target.value })}
                    placeholder="times"
                    className="mt-1 font-mono text-xs bg-card"
                  />
                </div>
                <div>
                  <Label htmlFor="ext-pattern" className="text-xs">Syntax pattern (use <code className="font-mono">$name</code> placeholders &amp; optional <code className="font-mono">$body … end</code>)</Label>
                  <Textarea
                    id="ext-pattern"
                    value={draft.pattern}
                    onChange={(e) => setDraft({ ...draft, pattern: e.target.value })}
                    rows={3}
                    className="mt-1 font-mono text-xs bg-card"
                    placeholder={'times $count\n  $body\nend'}
                  />
                </div>
                <div>
                  <Label htmlFor="ext-template" className="text-xs">Canonical sdev v2 expansion template</Label>
                  <Textarea
                    id="ext-template"
                    value={draft.template}
                    onChange={(e) => setDraft({ ...draft, template: e.target.value })}
                    rows={3}
                    className="mt-1 font-mono text-xs bg-card"
                    placeholder={'for each __rep in range($count)\n  $body\nend'}
                  />
                </div>
              </div>
            )}

            <div>
              <Label htmlFor="ext-about">Summary</Label>
              <Input
                id="ext-about"
                value={draft.about}
                onChange={(e) => setDraft({ ...draft, about: e.target.value })}
                placeholder="What does this language addition unlock?"
                className="mt-1 bg-background"
              />
            </div>

            <div>
              <Label htmlFor="ext-source">
                {draft.kind === 'function' ? 'sdev v2 function body' : 'Optional helper function (compiled into prelude)'}
              </Label>
              <Textarea
                id="ext-source"
                value={draft.source}
                onChange={(e) => setDraft({ ...draft, source: e.target.value })}
                rows={draft.kind === 'function' ? 6 : 4}
                placeholder="to helper with a b&#10;  return a + b&#10;end"
                className="mt-1 font-mono text-xs bg-background"
              />
            </div>

            <div>
              <Label htmlFor="ext-usage">Test program (Before expansion)</Label>
              <Textarea
                id="ext-usage"
                value={draft.usage}
                onChange={(e) => setDraft({ ...draft, usage: e.target.value })}
                rows={5}
                className="mt-1 font-mono text-xs bg-background"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Category</Label>
                <Select value={draft.category} onValueChange={(v) => setDraft({ ...draft, category: v })}>
                  <SelectTrigger className="mt-1 bg-background text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Compiler & Operators">Compiler &amp; Operators</SelectItem>
                    <SelectItem value="Control Flow">Control Flow</SelectItem>
                    <SelectItem value="Core & Math">Core &amp; Math</SelectItem>
                    <SelectItem value="Pipelines">Pipelines</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Visibility</Label>
                <Select
                  value={draft.visibility}
                  onValueChange={(v) => setDraft({ ...draft, visibility: v as 'private' | 'unlisted' | 'public' })}
                >
                  <SelectTrigger className="mt-1 bg-background text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="private">Private (only me)</SelectItem>
                    <SelectItem value="unlisted">Unlisted</SelectItem>
                    <SelectItem value="public">Public (community gallery)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button onClick={toggleDraftLocal} className="btn-line flex-1 justify-center !h-10 !text-xs">
                <Power className="h-3.5 w-3.5" />
                {draftIsEnabled ? 'Disable locally' : 'Enable locally'}
              </button>
              <button onClick={saveAndPublish} disabled={busySave} className="btn-ink flex-1 justify-center !h-10 !text-xs disabled:opacity-50">
                {busySave ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {user ? (draft.visibility === 'public' ? 'Publish to community' : 'Save to account') : 'Save locally'}
              </button>
            </div>
          </div>

          {/* Right: Live Before -> After Canonical v2 Compiler Preview & Execution */}
          <div className="space-y-5 lg:sticky lg:top-20">
            <div className="ink overflow-hidden rounded-2xl border border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[hsl(var(--lime))]" />
                  <span className="font-mono text-xs font-semibold">Before → After (Canonical sdev v2)</span>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={composeWithActive}
                      onChange={(e) => setComposeWithActive(e.target.checked)}
                      className="accent-[hsl(var(--lime))]"
                    />
                    Compose with active
                  </label>
                  <button
                    onClick={() => setPreviewMode(previewMode === 'full' ? 'body' : 'full')}
                    className="rounded border border-border px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                  >
                    {previewMode === 'full' ? 'Full unit' : 'Body only'}
                  </button>
                </div>
              </div>

              <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
                <div className="flex flex-col">
                  <div className="border-b border-border px-4 py-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Before · Author syntax
                  </div>
                  <div className="max-h-80 overflow-auto p-4">
                    <SdevCode code={draft.usage} extraKeywords={workbenchKeywords} numbered className="text-[12px]" />
                  </div>
                </div>

                <div className="flex flex-col bg-background/25">
                  <div className="flex items-center justify-between border-b border-border px-4 py-2">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[hsl(var(--lime))]">
                      After · Canonical sdev v2
                    </span>
                    <button
                      onClick={() => navigator.clipboard.writeText(workbenchExpansion.source).then(() => toast.success('Canonical v2 copied'))}
                      aria-label="Copy canonical sdev v2"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="max-h-80 overflow-auto p-4">
                    <SdevCode
                      code={previewMode === 'full' ? workbenchExpansion.source : workbenchExpansion.body}
                      numbered
                      className="text-[12px]"
                    />
                  </div>
                </div>
              </div>

              {/* Compiler Pass Trace */}
              <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Compiler trace:</span>
                {workbenchExpansion.steps.length === 0 ? (
                  <span className="font-mono text-[11px] text-muted-foreground">No rewrites triggered on current test snippet.</span>
                ) : (
                  workbenchExpansion.steps.map((step, i) => (
                    <span
                      key={`${step.extensionId}-${i}`}
                      className="rounded-full border border-border bg-background/40 px-2.5 py-0.5 font-mono text-[11px] text-foreground"
                    >
                      <span className="text-[hsl(var(--lime))]">{step.kind}</span> · {step.summary}
                    </span>
                  ))
                )}
              </div>

              {/* Action bar & output console */}
              <div className="border-t border-border bg-background/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => void runWorkbenchTest()}
                    disabled={runningTest}
                    data-testid="workbench-run"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[hsl(var(--lime))] px-4 font-mono text-xs font-semibold text-[hsl(var(--ink))] transition-transform active:scale-95 disabled:opacity-60"
                  >
                    {runningTest ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                    Run expanded program
                  </button>
                  <button
                    onClick={() => {
                      installExtension(draftRecord);
                      refreshLocal();
                      openInIde(draft.usage, draft.name || 'extension-demo', navigate);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-4 font-mono text-xs text-foreground hover:bg-foreground/10"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Try in Web IDE
                  </button>
                </div>

                {runResult && (
                  <div className="rounded-xl border border-border bg-background p-3.5 font-mono text-xs leading-6">
                    <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <TerminalSquare className="h-3.5 w-3.5 text-[hsl(var(--lime))]" />
                        {editionLabel(runResult.edition)}
                      </span>
                      <span>{runResult.ms.toFixed(2)} ms</span>
                    </div>
                    {runResult.lines.map((l, idx) => (
                      <p key={idx} className="text-foreground">› {l}</p>
                    ))}
                    {runResult.error && <p className="text-[#ff8a7a]">{runResult.error}</p>}
                    {!runResult.error && runResult.lines.length === 0 && (
                      <p className="text-muted-foreground">✓ Executed cleanly with 0 printed lines.</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* §03 — Starter & Community Compiler Additions Gallery */}
      <section className="wrap py-12 border-t border-foreground/15" data-testid="extensions-gallery">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="label">§03 — Starter &amp; Community Extensions</p>
            <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">
              Installable <span className="serif-i font-normal text-primary">language additions.</span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {([
              ['all', 'All'],
              ['operator', 'Operators'],
              ['construct', 'Constructs'],
              ['function', 'Functions'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setKindFilter(key)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  kindFilter === key
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative mb-6">
          <Search className="h-4 w-4 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search extensions by name, operator symbol (|>, ??, ~), construct, or description…"
            className="h-11 rounded-full bg-card pl-11"
          />
        </div>

        {galleryItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
            <p className="font-display text-2xl font-bold">No matching extensions found.</p>
            <p className="mt-2 text-sm text-muted-foreground">Clear the search filter or craft a new addition in the Workbench above.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {galleryItems.map(({ ext, author, isOwn }) => (
              <GalleryExtensionCard
                key={ext.id}
                ext={ext}
                author={author}
                enabled={enabled.includes(ext.id)}
                isOwn={isOwn}
                onToggle={toggleExtension}
                onInspect={loadIntoWorkbench}
                onPropose={isOwn ? (item) => { setProposing(item); setRationale(''); } : undefined}
                onDelete={isOwn ? remove : undefined}
              />
            ))}
          </div>
        )}
      </section>

      {/* §04 — Personal & Local Cached Extensions */}
      <main className="wrap pb-24">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/15 pt-6">
          <div>
            <p className="label">§04 — Your Workshop</p>
            <h2 className="mt-2 font-display text-3xl font-bold">Personal &amp; locally saved extensions</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            CLI parity: <code className="font-mono text-foreground">sdev ext list</code> · <code className="font-mono text-foreground">sdev ext sync</code>
          </p>
        </div>

        {personalExtensions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
            <p className="font-display text-2xl font-bold">
              {user ? 'No personal extensions saved yet.' : 'No local custom extensions yet.'}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Use the <a href="#workbench" className="text-primary underline underline-offset-4">Workbench</a> above to enable a custom operator or syntax construct locally{user ? ' or save it to your account.' : ', or sign in to publish to the community.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {personalExtensions.map((ext) => (
              <GalleryExtensionCard
                key={ext.id}
                ext={ext}
                author={ext.id.startsWith('local-') ? 'local device' : 'your account'}
                enabled={enabled.includes(ext.id)}
                isOwn
                onToggle={toggleExtension}
                onInspect={loadIntoWorkbench}
                onPropose={user && !ext.id.startsWith('local-') ? (item) => { setProposing(item); setRationale(''); } : undefined}
                onDelete={remove}
              />
            ))}
          </div>
        )}

        {/* Bridge to Dialects & Libraries */}
        <div className="mt-12 rounded-2xl border border-border bg-card p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-xl">
            <p className="label">Modular Language Ecosystem</p>
            <h3 className="mt-1.5 font-display text-2xl font-bold">Ready to bundle operators into a package or dialect?</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Attach compiler operators to shareable <code className="font-mono text-xs text-foreground">@user/lib</code> packages on Libraries, or combine them with custom human-language keywords in Dialect Studio.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/libraries" className="btn-line !h-10">
              Libraries <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/dialects" className="btn-ink !h-10">
              Dialect Studio <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </main>

      <Dialog open={!!proposing} onOpenChange={(o) => !o && setProposing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Propose “{proposing?.name}” for core sdev</DialogTitle>
            <DialogDescription>
              Explain why this function, operator, or syntax construct belongs in the standard language for everyone.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            rows={4}
            placeholder="Use cases, precedence considerations, and why it fits core sdev…"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setProposing(null)}>Cancel</Button>
            <Button onClick={submitProposal} disabled={filingProposal || !rationale.trim()}>
              {filingProposal ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Send className="h-4 w-4 mr-1.5" />}
              Submit proposal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SiteFooter />
    </div>
  );
}
