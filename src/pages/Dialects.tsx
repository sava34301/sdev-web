import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { GalleryHero, STARTER_EXTENSIONS } from '@/components/community/Gallery';
import { DialectMap } from '@/components/home/DialectMap';
import { SdevCode } from '@/components/home/SdevCode';
import { openInIde } from '@/components/home/engine';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Blocks,
  BookOpen,
  Check,
  Copy,
  Cpu,
  Download,
  Edit3,
  ExternalLink,
  FileUp,
  Languages,
  Layers,
  Loader2,
  Package,
  Plus,
  Share2,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useDialects } from '@/hooks/useDialects';
import { useAuth } from '@/hooks/useAuth';
import { useReveal } from '@/hooks/useReveal';
import { CreateDialectDialog, type CreateDialectValues } from '@/components/dialect/CreateDialectDialog';
import { CATALOG, GROUP_LABELS, type CatalogGroup } from '@/lang/dialect/catalog';
import {
  CORE_DIALECT_FEATURES,
  OPTIONAL_DIALECT_FEATURES,
  validateDialect,
  type DialectSpec,
} from '@/lang/dialect/spec';
import { parseDialectCollection, serializeDialectToSdev } from '@/lang/dialect/sdev-format';
import { adaptDialectSource, canonicalize, dialectize, type AdaptDialectResult } from '@/lang/dialect/canonicalize';
import { cachedExtensions } from '@/lang/dialect/extensions';
import { cachedLibraries } from '@/lang/dialect/registry';
import { SAMPLE } from '@/lang/dialect/sample';
import { presetList } from '@/lang/dialect/presets';
import { getOrGenerateDocs } from '@/lang/dialect/docs';
import { downloadText } from '@/lib/download';

const GROUP_ORDER: CatalogGroup[] = [
  'core',
  'control',
  'functions',
  'errors',
  'objects',
  'modules',
  'literals',
  'operators',
  'builtins',
  'hardware',
];

const FEATURE_GUARD_SAMPLE = [
  '# Test modular feature toggles (pipes & classes)',
  'kind Counter',
  '  has value',
  'end',
  '',
  'set c to new Counter()',
  'set piped to 21 |> double',
  'say piped',
].join('\n');

function toggleListValue(list: string[] | undefined, value: string): string[] | undefined {
  const next = new Set((list ?? []).map((s) => s.trim()).filter(Boolean));
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next.size > 0 ? [...next] : undefined;
}

function addUniqueValue(list: string[] | undefined, value: string): string[] | undefined {
  const clean = value.trim();
  if (!clean) return list;
  const next = Array.from(new Set([...(list ?? []), clean]));
  return next.length > 0 ? next : undefined;
}

export default function Dialects() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { dialects, activeSlug, create, save, publish, remove, install, activate, refresh } = useDialects();
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [draft, setDraft] = useState<DialectSpec | null>(null);
  const [previewTab, setPreviewTab] = useState<'sample' | 'canonical' | 'source'>('sample');
  const [query, setQuery] = useState('');
  const [reference, setReference] = useState('');
  const [aiRequest, setAiRequest] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [customFeatureInput, setCustomFeatureInput] = useState('');
  const [extInput, setExtInput] = useState('');
  const [libInput, setLibInput] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Interactive Dialect Adapter Playground state
  const presets = useMemo(() => presetList(), []);
  const [pgSourceSlug, setPgSourceSlug] = useState<string>('prism-v2');
  const [pgTargetSlug, setPgTargetSlug] = useState<string>(() => presets[0]?.spec.meta.slug ?? 'prism-v2');
  const [pgInput, setPgInput] = useState<string>(SAMPLE);
  const [pgView, setPgView] = useState<'target' | 'canonical'>('target');
  const [pgResult, setPgResult] = useState<AdaptDialectResult>(() =>
    adaptDialectSource(SAMPLE, {
      fromDialect: null,
      toDialect: presets[0]?.spec ?? null,
    }),
  );

  useReveal([dialects.length, editingSlug]);

  const issues = useMemo(() => (draft ? validateDialect(draft) : []), [draft]);
  const errors = issues.filter((i) => i.level === 'error');
  const preview = useMemo(() => (draft ? dialectize(SAMPLE, draft) : ''), [draft]);
  const canonicalPreview = useMemo(
    () => (draft ? canonicalize(preview, draft, { withPrelude: true }) : null),
    [draft, preview],
  );
  const dialectFileSource = useMemo(() => (draft ? serializeDialectToSdev(draft) : ''), [draft]);
  const draftKeywords = useMemo(() => new Set(Object.values(draft?.names ?? {}).filter(Boolean)), [draft]);

  const [localExts] = useState(() => cachedExtensions());
  const [localLibs] = useState(() => cachedLibraries());

  const availableExtensions = useMemo(() => {
    const byId = new Map<string, { id: string; label: string; detail: string }>();
    for (const item of STARTER_EXTENSIONS) {
      byId.set(item.ext.id, {
        id: item.ext.id,
        label: item.ext.symbol ? `${item.ext.name} (${item.ext.symbol})` : item.ext.name,
        detail: item.ext.about ?? item.ext.kind,
      });
    }
    for (const ext of localExts) {
      byId.set(ext.id, {
        id: ext.id,
        label: ext.symbol ? `${ext.name} (${ext.symbol})` : ext.name,
        detail: ext.about ?? ext.kind,
      });
    }
    return [...byId.values()];
  }, [localExts]);

  const playgroundOptions = useMemo(() => {
    const list: Array<{ value: string; label: string; spec: DialectSpec | null }> = [
      { value: 'prism-v2', label: 'Prism v2 (Canonical sdev)', spec: null },
    ];
    const seen = new Set<string>();
    if (draft) {
      seen.add(draft.meta.slug);
      list.push({ value: draft.meta.slug, label: `${draft.meta.name} (Editing)`, spec: draft });
    }
    for (const d of dialects) {
      if (seen.has(d.meta.slug)) continue;
      seen.add(d.meta.slug);
      list.push({ value: d.meta.slug, label: `${d.meta.name} (${d.meta.slug})`, spec: d });
    }
    for (const p of presets) {
      if (seen.has(p.spec.meta.slug)) continue;
      seen.add(p.spec.meta.slug);
      list.push({ value: p.spec.meta.slug, label: `${p.spec.meta.name} (Preset · ${p.spec.meta.slug})`, spec: p.spec });
    }
    return list;
  }, [draft, dialects, presets]);

  const findPlaygroundSpec = (value: string): DialectSpec | null =>
    playgroundOptions.find((o) => o.value === value)?.spec ?? null;

  const runPlaygroundTranslate = (sourceText = pgInput, fromVal = pgSourceSlug, toVal = pgTargetSlug) => {
    const fromSpec = fromVal === 'prism-v2' ? null : findPlaygroundSpec(fromVal);
    const toSpec = toVal === 'prism-v2' ? null : findPlaygroundSpec(toVal);
    const allSpecs = playgroundOptions.map((o) => o.spec).filter((s): s is DialectSpec => s !== null);
    const res = adaptDialectSource(sourceText, {
      fromDialect: fromSpec,
      toDialect: toSpec,
      candidateDialects: allSpecs,
    });
    setPgResult(res);
    return res;
  };

  const swapPlaygroundDialects = () => {
    const nextSource = pgTargetSlug;
    const nextTarget = pgSourceSlug;
    const nextText = pgResult.adapted || pgInput;
    setPgSourceSlug(nextSource);
    setPgTargetSlug(nextTarget);
    setPgInput(nextText);
    runPlaygroundTranslate(nextText, nextSource, nextTarget);
  };

  const loadPlaygroundPreset = (kind: 'prism' | 'bg' | 'guard') => {
    if (kind === 'prism') {
      const target = pgTargetSlug === 'prism-v2' ? (presets[0]?.spec.meta.slug ?? 'prism-v2') : pgTargetSlug;
      setPgSourceSlug('prism-v2');
      setPgTargetSlug(target);
      setPgInput(SAMPLE);
      runPlaygroundTranslate(SAMPLE, 'prism-v2', target);
    } else if (kind === 'bg') {
      const bg = presets.find((p) => p.spec.meta.slug === 'sdev-bg');
      const code = bg?.sample ?? SAMPLE;
      const srcSlug = bg ? bg.spec.meta.slug : 'prism-v2';
      setPgSourceSlug(srcSlug);
      setPgTargetSlug('prism-v2');
      setPgInput(code);
      runPlaygroundTranslate(code, srcSlug, 'prism-v2');
    } else {
      const target = draft?.meta.slug ?? pgTargetSlug;
      setPgSourceSlug('prism-v2');
      setPgTargetSlug(target);
      setPgInput(FEATURE_GUARD_SAMPLE);
      runPlaygroundTranslate(FEATURE_GUARD_SAMPLE, 'prism-v2', target);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATALOG.filter(
      (e) =>
        !q ||
        e.word.includes(q) ||
        e.about.toLowerCase().includes(q) ||
        (draft?.names[e.word] ?? '').toLowerCase().includes(q),
    );
  }, [query, draft]);

  const openEditor = (spec: DialectSpec) => {
    setEditingSlug(spec.meta.slug);
    setDraft(structuredClone(spec));
  };

  const installPreset = async (slug: string) => {
    const preset = presets.find((p) => p.spec.meta.slug === slug);
    if (!preset) return;
    await save(structuredClone(preset.spec));
    activate(preset.spec.meta.slug);
    await refresh();
    openEditor(preset.spec);
    toast.success(`${preset.spec.meta.name} installed and activated`);
  };

  const handleCreate = async (values: CreateDialectValues) => {
    const result = await create(
      {
        name: values.name,
        slug: values.slug,
        description: values.description,
        languages: values.languages.length ? values.languages : ['en'],
        visibility: values.visibility,
      },
      values.base ?? undefined,
    );
    openEditor(result.spec);
    await refresh();
    if (result.error) toast.warning(`Saved here, but not to your account: ${result.error}`);
    else if (!user) toast.success('Dialect created on this device. Sign in to sync it across devices.');
    else toast.success('Dialect created and saved to your account.');
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    const result = await save(draft);
    setSaving(false);
    if (result?.error) toast.error(`Saved here, but not to your account: ${result.error}`);
    else if (!user) toast.success('Saved on this device. Sign in to keep it in your account.');
    else toast.success('Dialect saved to your account.');
  };

  const publishSpec = async (spec: DialectSpec) => {
    if (!user) {
      toast.error('Sign in first — publishing puts the dialect on your account.');
      return;
    }
    try {
      const published = await publish(spec);
      if (draft && draft.meta.slug === published.meta.slug) setDraft(published);
      await refresh();
      toast.success('Published — share it with @you/' + published.meta.slug);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not publish');
    }
  };

  const handlePublish = async () => {
    if (draft) await publishSpec(draft);
  };

  const handleInstall = async () => {
    try {
      const spec = await install(reference);
      setReference('');
      toast.success(`Installed ${spec.meta.name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not install that dialect');
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const specs = parseDialectCollection(text);
      if (specs.length === 0) {
        toast.error('No dialect definition found in that file.');
        return;
      }
      for (const spec of specs) await save(spec);
      await refresh();
      openEditor(specs[0]);
      toast.success(`Imported ${specs.length} dialect${specs.length === 1 ? '' : 's'} from ${file.name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not parse dialect file');
    }
  };

  const handleExport = () => {
    if (!draft) return;
    downloadText(serializeDialectToSdev(draft), `${draft.meta.slug}.dialect.sdev`);
  };

  const handleDocs = async () => {
    if (!draft) return;
    const db = supabase;
    let dialectId: string | null = null;
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (auth?.user) {
        const { data } = await db
          .from('dialects')
          .select('id')
          .eq('user_id', auth.user.id)
          .eq('slug', draft.meta.slug)
          .maybeSingle();
        dialectId = data?.id ?? null;
      }
    } catch {
      /* offline: render locally */
    }
    const docs = await getOrGenerateDocs(db, draft, dialectId);
    downloadText(docs.content, `${draft.meta.slug}.documentation.md`, 'text/markdown');
    toast.success(
      docs.regenerated
        ? `Documentation regenerated from core template v${docs.templateVersion}`
        : 'Documentation ready',
    );
  };

  const askAi = async () => {
    if (!draft || !aiRequest.trim()) return;
    setAiBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('draft-dialect', {
        body: { request: aiRequest, words: CATALOG.map((c) => c.word), current: draft.names },
      });
      if (error) throw error;
      const proposal = data as { names?: Record<string, string>; style?: Partial<DialectSpec['style']>; notes?: string };
      const next = structuredClone(draft);
      for (const [canonical, word] of Object.entries(proposal.names ?? {})) {
        if (canonical in next.names && typeof word === 'string' && word.trim()) next.names[canonical] = word.trim();
      }
      if (proposal.style) next.style = { ...next.style, ...proposal.style };
      setDraft(next);
      toast.success(proposal.notes || 'Proposal loaded — review and edit before saving');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Assisted drafting failed');
    } finally {
      setAiBusy(false);
    }
  };

  const previewCode =
    previewTab === 'sample'
      ? preview
      : previewTab === 'canonical'
        ? canonicalPreview?.source ?? ''
        : dialectFileSource;

  const pgTargetOption = playgroundOptions.find((o) => o.value === pgTargetSlug);
  const pgTargetKeywords = useMemo(
    () => new Set(Object.values(pgTargetOption?.spec?.names ?? {}).filter(Boolean)),
    [pgTargetOption],
  );

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="dialects-page">
      <SEO
        title="Dialect Studio — build your own sdev"
        description="Create a personal version of sdev: rename every keyword in any language, toggle language features, attach extensions and libraries, and convert code losslessly without AI."
        path="/dialects"
      />

      <SiteNav />
      <GalleryHero
        label="Dialect Studio"
        title="Rename every"
        accent="word."
        intro="Build your own programming syntax as a pure .dialect.sdev file. Personal dialects translate deterministically straight into canonical Prism v2 — zero AI needed, lossless across classrooms."
      >
        <div className="flex flex-wrap gap-2">
          <Input
            data-testid="dialect-install-input"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="@user/dialect or share code"
            className="h-11 flex-1 min-w-[200px] rounded-full bg-card font-mono text-xs"
          />
          <button
            data-testid="dialect-install-btn"
            onClick={handleInstall}
            disabled={!reference.trim()}
            className="btn-line shrink-0 disabled:opacity-50"
          >
            <Download className="h-4 w-4" /> Install
          </button>
          <button data-testid="dialect-create-btn" onClick={() => setCreating(true)} className="btn-ink shrink-0">
            <Plus className="h-4 w-4" /> New dialect
          </button>
        </div>
      </GalleryHero>

      {/* §00 Why Personal Dialects & Deterministic Workflow */}
      <section className="wrap pt-12 pb-4" data-testid="dialect-architecture">
        <div className="grid gap-px overflow-hidden rounded-2xl border border-border bg-border md:grid-cols-3">
          {[
            {
              icon: ShieldCheck,
              eyebrow: '01 · Zero AI',
              title: '100% Deterministic Syntax',
              body: 'Every dialect is pure data stored inside a real #!sdev v2 file. Forward canonicalization and reverse rendering bypass the AI understander completely.',
            },
            {
              icon: Sliders,
              eyebrow: '02 · Modular Spec',
              title: 'Toggle & Bundle Anything',
              body: 'Turn off advanced features like classes or pipes for focused workshops, opt into custom operators or unit suffixes, and bundle extensions or @user/lib packages.',
            },
            {
              icon: Users,
              eyebrow: '03 · Classroom Ready',
              title: 'Speak Different, Share One Truth',
              body: 'Students and teammates read and write in their own dialect while exchanging a single canonical Prism v2 core — ready for WASM or native x86-64 binaries.',
            },
          ].map(({ icon: Icon, eyebrow, title, body }) => (
            <div key={title} className="bg-card p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="label">{eyebrow}</span>
                  <Icon className="h-4 w-4 text-primary" />
                </div>
                <h2 className="mt-3 font-display text-xl font-bold">{title}</h2>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{body}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Workflow Pipeline Strip */}
        <div className="mt-4 ink rounded-2xl border border-border p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <span className="label !text-muted-foreground">Deterministic Compilation &amp; Adaptation Pipeline</span>
            <span className="rounded-full bg-[hsl(var(--lime))] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[hsl(var(--ink))]">
              No AI in Compiler Path
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr_auto_1fr] items-center">
            <div className="rounded-xl border border-border bg-card/80 p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-primary">1. Your Dialect</div>
              <div className="mt-1 font-display text-base font-bold">Custom Keywords &amp; Style</div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                .dialect.sdev · disabledFeatures · operators
              </div>
            </div>
            <ArrowRight className="hidden sm:block h-4 w-4 text-muted-foreground mx-auto" />
            <div className="rounded-xl border border-border bg-card/80 p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-primary">2. Canonical v2</div>
              <div className="mt-1 font-display text-base font-bold">Prism v2 Core</div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                Strings &amp; comments untouched · #⟨sdev⟩ recipe
              </div>
            </div>
            <ArrowRight className="hidden sm:block h-4 w-4 text-muted-foreground mx-auto" />
            <div className="rounded-xl border border-border bg-card/80 p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-primary">3. Anywhere</div>
              <div className="mt-1 font-display text-base font-bold">Any Dialect / Native Binary</div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                WASM Seed VM · x86-64 ELF / .exe · Peer Dialect
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* §01 Built-in Lexer Tables */}
      <section className="wrap py-14" data-testid="dialect-explorer">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/15 pt-6">
          <div>
            <p className="label">§01 — Built-in lexer tables</p>
            <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">26 human languages out of the box</h2>
          </div>
          <p className="max-w-sm text-sm text-muted-foreground">
            Pick any pin on the map to inspect its native keyword table and execute a sample right in your browser.
          </p>
        </div>
        <DialectMap />
      </section>

      <main className="wrap pb-24 space-y-16">
        {/* §02 Interactive Dialect Adapter Playground */}
        <section data-testid="dialect-adapter-playground">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/15 pt-6">
            <div>
              <p className="label">§02 — Interactive Adapter Playground</p>
              <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">
                Lossless <span className="serif-i font-normal text-primary">Dialect → Dialect</span> conversion
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => loadPlaygroundPreset('prism')} className="btn-line !h-8 !px-3 !text-xs">
                Prism v2 Tour
              </button>
              <button onClick={() => loadPlaygroundPreset('bg')} className="btn-line !h-8 !px-3 !text-xs">
                Сдев (BG) Sample
              </button>
              <button onClick={() => loadPlaygroundPreset('guard')} className="btn-line !h-8 !px-3 !text-xs">
                Feature Guard Demo
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-5">
            <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto] items-end">
              <div>
                <Label className="label">Source Dialect</Label>
                <Select
                  value={pgSourceSlug}
                  onValueChange={(v) => {
                    setPgSourceSlug(v);
                    runPlaygroundTranslate(pgInput, v, pgTargetSlug);
                  }}
                >
                  <SelectTrigger data-testid="playground-source-select" className="mt-1.5 bg-background font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {playgroundOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value} className="font-mono text-xs">
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <button
                type="button"
                onClick={swapPlaygroundDialects}
                aria-label="Swap source and target dialects"
                className="btn-line !h-10 !px-3.5 justify-center"
                title="Swap source and target"
              >
                <ArrowRightLeft className="h-4 w-4" />
              </button>

              <div>
                <Label className="label">Target Dialect</Label>
                <Select
                  value={pgTargetSlug}
                  onValueChange={(v) => {
                    setPgTargetSlug(v);
                    runPlaygroundTranslate(pgInput, pgSourceSlug, v);
                  }}
                >
                  <SelectTrigger data-testid="playground-target-select" className="mt-1.5 bg-background font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {playgroundOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value} className="font-mono text-xs">
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <button
                type="button"
                data-testid="dialect-playground-translate"
                onClick={() => runPlaygroundTranslate()}
                className="btn-ink !h-10 justify-center shrink-0"
              >
                <Languages className="h-4 w-4" /> Translate („Преведи“)
              </button>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="label">Input ({playgroundOptions.find((o) => o.value === pgSourceSlug)?.label})</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Comments &amp; strings stay untouched
                  </span>
                </div>
                <Textarea
                  data-testid="playground-input"
                  value={pgInput}
                  onChange={(e) => setPgInput(e.target.value)}
                  rows={12}
                  className="font-mono text-xs bg-background leading-6 resize-y"
                  aria-label="Playground source code"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPgView('target')}
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider border ${
                        pgView === 'target'
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Target Output
                    </button>
                    <button
                      type="button"
                      onClick={() => setPgView('canonical')}
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider border ${
                        pgView === 'canonical'
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Canonical v2
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(pgView === 'target' ? pgResult.adapted : pgResult.canonical)
                          .then(() => toast.success('Copied output'))
                      }
                      className="btn-line !h-7 !px-2.5 !text-[11px]"
                    >
                      <Copy className="h-3 w-3" /> Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (pgTargetOption?.spec) activate(pgTargetOption.spec.meta.slug);
                        else activate(null);
                        openInIde(pgResult.adapted, `adapted-${pgTargetSlug}`, navigate);
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[hsl(var(--lime))] px-3 text-[11px] font-semibold text-[hsl(var(--ink))]"
                    >
                      <ExternalLink className="h-3 w-3" /> Open in IDE
                    </button>
                  </div>
                </div>

                <div className="ink overflow-hidden rounded-xl border border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 font-mono text-[10px] text-muted-foreground">
                    <span>
                      {(pgResult.sourceDialect ?? 'prism-v2')} → canonical v2 → {(pgResult.targetDialect ?? 'prism-v2')}
                    </span>
                    <span className="rounded bg-foreground/10 px-1.5 py-0.5 text-foreground">
                      {pgResult.strategy}
                    </span>
                  </div>
                  <div className="max-h-[300px] overflow-auto p-4" data-testid="playground-output">
                    <SdevCode
                      code={pgView === 'target' ? pgResult.adapted : pgResult.canonical}
                      extraKeywords={pgView === 'target' ? pgTargetKeywords : undefined}
                      numbered
                    />
                  </div>
                </div>

                {pgResult.diagnostics && pgResult.diagnostics.length > 0 && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Target dialect disables {pgResult.diagnostics.length} construct(s) used here:
                    </div>
                    <ul className="space-y-0.5 font-mono text-[11px] text-muted-foreground">
                      {pgResult.diagnostics.map((d, i) => (
                        <li key={i}>{d.message}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* §03 Personal Dialects */}
        <section>
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/15 pt-6">
            <div>
              <p className="label">§03 — Personal dialects</p>
              <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">Your dialects</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {presets.map((p) => (
                <button
                  key={p.spec.meta.slug}
                  onClick={() => installPreset(p.spec.meta.slug)}
                  className="btn-line !h-9 !px-3.5 !text-xs"
                >
                  + Preset: {p.spec.meta.name}
                </button>
              ))}
              <input
                ref={importInputRef}
                type="file"
                accept=".sdev,.txt,.json"
                className="hidden"
                onChange={(e) => {
                  void handleImportFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="btn-line !h-9 !px-3.5 !text-xs"
              >
                <FileUp className="h-3.5 w-3.5" /> Import .sdev
              </button>
              <button onClick={() => setCreating(true)} className="btn-ink !h-9 !px-4 !text-xs">
                <Plus className="h-3.5 w-3.5" /> Create dialect
              </button>
            </div>
          </div>

          {dialects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
              <p className="font-display text-2xl font-bold">No personal dialects yet.</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Create one from scratch, start from a preset above, import a <code className="font-mono">.dialect.sdev</code> file, or paste a friend&apos;s{' '}
                <code className="font-mono">@handle/slug</code> to install.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {dialects.map((d) => {
                const isActive = activeSlug === d.meta.slug;
                const isEditing = draft?.meta.slug === d.meta.slug;
                const disabledCount = d.disabledFeatures?.length ?? 0;
                const enabledCount = d.enabledFeatures?.length ?? 0;
                const extCount = d.attachedExtensions?.length ?? 0;
                const libCount = d.attachedLibraries?.length ?? 0;
                return (
                  <article
                    key={d.meta.slug}
                    data-testid={`dialect-card-${d.meta.slug}`}
                    className={`flex flex-col justify-between rounded-2xl border bg-card p-5 transition-[border-color] ${
                      isActive
                        ? 'border-foreground/50 ring-1 ring-[hsl(var(--lime))]'
                        : isEditing
                          ? 'border-primary'
                          : 'border-border hover:border-foreground/30'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-xl font-bold">{d.meta.name}</h3>
                          <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                            {d.meta.slug} · v{d.meta.version} · {d.meta.visibility}
                          </p>
                        </div>
                        {isActive && (
                          <span className="shrink-0 rounded-full bg-[hsl(var(--lime))] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[hsl(var(--ink))]">
                            Active in IDE
                          </span>
                        )}
                      </div>
                      {d.meta.description && (
                        <p className="mt-3 text-sm text-muted-foreground">{d.meta.description}</p>
                      )}
                      <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10px] text-muted-foreground">
                        <span className="rounded-full border border-border px-2 py-0.5">
                          {d.style.blockStyle} · {d.style.assignment}
                        </span>
                        {disabledCount > 0 && (
                          <span className="rounded-full border border-border px-2 py-0.5">
                            {disabledCount} feature{disabledCount === 1 ? '' : 's'} off
                          </span>
                        )}
                        {enabledCount > 0 && (
                          <span className="rounded-full border border-border px-2 py-0.5 text-primary">
                            +{enabledCount} opt-in
                          </span>
                        )}
                        {extCount > 0 && (
                          <span className="rounded-full border border-border px-2 py-0.5">
                            {extCount} ext
                          </span>
                        )}
                        {libCount > 0 && (
                          <span className="rounded-full border border-border px-2 py-0.5">
                            {libCount} lib
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                      <button
                        onClick={() => activate(isActive ? null : d.meta.slug)}
                        className={isActive ? 'btn-line !h-8 !px-3 !text-xs' : 'btn-ink !h-8 !px-3 !text-xs'}
                      >
                        <Check className="h-3.5 w-3.5" /> {isActive ? 'Deactivate' : 'Activate'}
                      </button>
                      <button onClick={() => openEditor(d)} className="btn-line !h-8 !px-3 !text-xs">
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        onClick={() => downloadText(serializeDialectToSdev(d), `${d.meta.slug}.dialect.sdev`)}
                        className="btn-line !h-8 !px-3 !text-xs"
                        title="Download .dialect.sdev"
                      >
                        <Download className="h-3.5 w-3.5" /> .sdev
                      </button>
                      <button onClick={() => publishSpec(d)} className="btn-line !h-8 !px-3 !text-xs">
                        <Upload className="h-3.5 w-3.5" /> Publish
                      </button>
                      <button
                        onClick={() => remove(d.meta.slug)}
                        aria-label={`Delete ${d.meta.name}`}
                        className="ml-auto grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <CreateDialectDialog
          open={creating}
          onOpenChange={setCreating}
          existingSlugs={dialects.map((d) => d.meta.slug)}
          installed={dialects}
          onCreate={handleCreate}
        />

        {/* §04 Workbench */}
        {draft && (
          <section data-testid="dialect-workbench">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/15 pt-6">
              <div>
                <p className="label">§04 — Studio Workbench</p>
                <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">
                  Editing <span className="serif-i font-normal text-primary">{draft.meta.name}</span>
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={handleDocs} className="btn-line !h-9 !px-3.5 !text-xs">
                  <BookOpen className="h-3.5 w-3.5" /> Living docs
                </button>
                <button onClick={handleExport} className="btn-line !h-9 !px-3.5 !text-xs">
                  <Share2 className="h-3.5 w-3.5" /> Export .sdev
                </button>
                <button
                  onClick={handlePublish}
                  disabled={errors.length > 0}
                  className="btn-line !h-9 !px-3.5 !text-xs disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" /> Publish
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="btn-ink !h-9 !px-4 !text-xs disabled:opacity-50"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}{' '}
                  Save dialect
                </button>
              </div>
            </div>

            {errors.length > 0 && (
              <div className="mb-6 rounded-2xl border border-destructive/40 bg-destructive/5 p-4">
                <p className="text-sm font-semibold text-destructive">
                  {errors.length} issue{errors.length === 1 ? '' : 's'} to resolve before publishing
                </p>
                <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">
                  {errors.slice(0, 8).map((i, n) => (
                    <li key={n}>
                      <code className="font-mono text-foreground">{i.field}</code> — {i.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-8 lg:grid-cols-[1fr_430px]">
              <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
                <Tabs defaultValue="words">
                  <TabsList className="flex-wrap h-auto gap-1">
                    <TabsTrigger value="words">Words</TabsTrigger>
                    <TabsTrigger value="style">Style</TabsTrigger>
                    <TabsTrigger value="constructs">Additions</TabsTrigger>
                    <TabsTrigger value="modular" data-testid="dialect-tab-modular">
                      <Layers className="h-3.5 w-3.5 mr-1.5" />Features &amp; Bundles
                    </TabsTrigger>
                    <TabsTrigger value="assisted">
                      <Sparkles className="h-3.5 w-3.5 mr-1.5" />Assisted
                    </TabsTrigger>
                    <TabsTrigger value="about">About</TabsTrigger>
                  </TabsList>

                  <TabsContent value="words" className="mt-5">
                    <Input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search canonical commands or your words…"
                      className="mb-5 rounded-full bg-background"
                    />
                    {GROUP_ORDER.map((group) => {
                      const rows = filtered.filter((e) => e.group === group);
                      if (!rows.length) return null;
                      return (
                        <div key={group} className="mb-7 last:mb-0">
                          <p className="label mb-3 border-b border-border pb-1.5">{GROUP_LABELS[group]}</p>
                          <div className="space-y-2">
                            {rows.map((entry) => (
                              <div key={entry.word} className="grid grid-cols-[150px_1fr] gap-3 items-center">
                                <div className="min-w-0">
                                  <div className="font-mono text-xs font-medium truncate">{entry.word}</div>
                                  <div className="text-[11px] text-muted-foreground truncate">{entry.about}</div>
                                </div>
                                <Input
                                  value={draft.names[entry.word] ?? ''}
                                  onChange={(e) =>
                                    setDraft({ ...draft, names: { ...draft.names, [entry.word]: e.target.value } })
                                  }
                                  className="h-8 font-mono text-xs bg-background"
                                  aria-label={`Word for ${entry.word}`}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </TabsContent>

                  <TabsContent value="style" className="mt-5 space-y-4 max-w-md">
                    <div>
                      <Label>Block style</Label>
                      <Select
                        value={draft.style.blockStyle}
                        onValueChange={(v) =>
                          setDraft({ ...draft, style: { ...draft.style, blockStyle: v as 'word' | 'braces' } })
                        }
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="word">Closing word (end)</SelectItem>
                          <SelectItem value="braces">Braces {'{ }'}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Assignment form</Label>
                      <Select
                        value={draft.style.assignment}
                        onValueChange={(v) =>
                          setDraft({
                            ...draft,
                            style: { ...draft.style, assignment: v as DialectSpec['style']['assignment'] },
                          })
                        }
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="set-to">set x to 1</SelectItem>
                          <SelectItem value="equals">x = 1</SelectItem>
                          <SelectItem value="arrow">1 -&gt; x</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Comment marker</Label>
                      <Input
                        value={draft.style.commentMarker}
                        onChange={(e) =>
                          setDraft({ ...draft, style: { ...draft.style, commentMarker: e.target.value } })
                        }
                        className="mt-1 font-mono"
                      />
                    </div>
                    <div>
                      <Label>String quote</Label>
                      <Select
                        value={draft.style.stringQuote}
                        onValueChange={(v) =>
                          setDraft({ ...draft, style: { ...draft.style, stringQuote: v as '"' | "'" } })
                        }
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={'"'}>Double quotes</SelectItem>
                          <SelectItem value={"'"}>Single quotes</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Argument separator</Label>
                      <Select
                        value={draft.style.argSeparator}
                        onValueChange={(v) =>
                          setDraft({ ...draft, style: { ...draft.style, argSeparator: v as 'space' | 'comma' } })
                        }
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="space">Spaces</SelectItem>
                          <SelectItem value="comma">Commas</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </TabsContent>

                  <TabsContent value="constructs" className="mt-5 space-y-6">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="font-display text-lg font-bold">Prelude functions</h3>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              constructs: {
                                ...draft.constructs,
                                functions: [
                                  ...draft.constructs.functions,
                                  { name: 'twice', source: 'to twice with n\n  return n * 2\nend' },
                                ],
                              },
                            })
                          }
                        >
                          <Plus className="h-4 w-4 mr-1.5" />
                          Add function
                        </Button>
                      </div>
                      {draft.constructs.functions.length === 0 && (
                        <p className="text-xs text-muted-foreground">
                          Write sdev functions here — they ship automatically with your dialect.
                        </p>
                      )}
                      <div className="space-y-3">
                        {draft.constructs.functions.map((fn, idx) => (
                          <div key={idx} className="rounded-xl border border-border bg-background p-3 space-y-2">
                            <div className="flex gap-2">
                              <Input
                                value={fn.name}
                                onChange={(e) => {
                                  const fns = [...draft.constructs.functions];
                                  fns[idx] = { ...fn, name: e.target.value };
                                  setDraft({ ...draft, constructs: { ...draft.constructs, functions: fns } });
                                }}
                                className="h-8 font-mono text-xs"
                                aria-label="Function name"
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    constructs: {
                                      ...draft.constructs,
                                      functions: draft.constructs.functions.filter((_, i) => i !== idx),
                                    },
                                  })
                                }
                                aria-label="Remove function"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                            <Textarea
                              value={fn.source}
                              rows={4}
                              className="font-mono text-xs"
                              onChange={(e) => {
                                const fns = [...draft.constructs.functions];
                                fns[idx] = { ...fn, source: e.target.value };
                                setDraft({ ...draft, constructs: { ...draft.constructs, functions: fns } });
                              }}
                              aria-label="Function source"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="font-display text-lg font-bold">Custom operators</h3>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              constructs: {
                                ...draft.constructs,
                                operators: [
                                  ...draft.constructs.operators,
                                  {
                                    symbol: '<>',
                                    precedence: 5,
                                    fn: draft.constructs.functions[0]?.name ?? 'twice',
                                  },
                                ],
                              },
                            })
                          }
                        >
                          <Plus className="h-4 w-4 mr-1.5" />
                          Add operator
                        </Button>
                      </div>
                      <div className="space-y-2">
                        {draft.constructs.operators.map((op, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-border bg-background p-3 flex gap-2 items-center"
                          >
                            <Input
                              value={op.symbol}
                              className="h-8 w-20 font-mono text-xs"
                              aria-label="Operator symbol"
                              onChange={(e) => {
                                const ops = [...draft.constructs.operators];
                                ops[idx] = { ...op, symbol: e.target.value };
                                setDraft({ ...draft, constructs: { ...draft.constructs, operators: ops } });
                              }}
                            />
                            <span className="text-xs text-muted-foreground">calls</span>
                            <Input
                              value={op.fn}
                              className="h-8 font-mono text-xs"
                              aria-label="Operator function"
                              onChange={(e) => {
                                const ops = [...draft.constructs.operators];
                                ops[idx] = { ...op, fn: e.target.value };
                                setDraft({ ...draft, constructs: { ...draft.constructs, operators: ops } });
                              }}
                            />
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  constructs: {
                                    ...draft.constructs,
                                    operators: draft.constructs.operators.filter((_, i) => i !== idx),
                                  },
                                })
                              }
                              aria-label="Remove operator"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </TabsContent>

                  {/* Modular Features, Extensions & Libraries */}
                  <TabsContent value="modular" className="mt-5 space-y-7" data-testid="dialect-modular-panel">
                    {/* Core Feature Toggles */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div>
                          <h3 className="font-display text-lg font-bold flex items-center gap-2">
                            <Cpu className="h-4 w-4 text-primary" /> Core Language Features
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            Turn off core sdev features to create a focused classroom or domain sandbox. Disabled constructs trigger deterministic diagnostics during canonicalization.
                          </p>
                        </div>
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {CORE_DIALECT_FEATURES.map((feat) => {
                          const isDisabled = Boolean(draft.disabledFeatures?.includes(feat.id));
                          return (
                            <button
                              key={feat.id}
                              type="button"
                              data-testid={`toggle-core-${feat.id}`}
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  disabledFeatures: toggleListValue(draft.disabledFeatures, feat.id),
                                })
                              }
                              className={`text-left rounded-xl border p-3 transition-colors ${
                                isDisabled
                                  ? 'border-destructive/50 bg-destructive/5'
                                  : 'border-border bg-background hover:border-foreground/30'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs font-semibold">{feat.label}</span>
                                <span
                                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                                    isDisabled
                                      ? 'bg-destructive/15 text-destructive'
                                      : 'bg-[hsl(var(--lime))] text-[hsl(var(--ink))]'
                                  }`}
                                >
                                  {isDisabled ? 'Disabled' : 'On'}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-muted-foreground">{feat.summary}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Optional Non-Standard Features */}
                    <div>
                      <h3 className="font-display text-lg font-bold flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-primary" /> Optional Capabilities
                      </h3>
                      <p className="text-xs text-muted-foreground mb-3">
                        Opt into deterministic capabilities beyond base v1/v2. Stored in <code className="font-mono">dialect_features</code> inside your <code className="font-mono">.dialect.sdev</code> file.
                      </p>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {OPTIONAL_DIALECT_FEATURES.map((feat) => {
                          const isEnabled = Boolean(draft.enabledFeatures?.includes(feat.id));
                          return (
                            <button
                              key={feat.id}
                              type="button"
                              data-testid={`toggle-opt-${feat.id}`}
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  enabledFeatures: toggleListValue(draft.enabledFeatures, feat.id),
                                })
                              }
                              className={`text-left rounded-xl border p-3 transition-colors ${
                                isEnabled
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border bg-background hover:border-foreground/30'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs font-semibold">{feat.label}</span>
                                <span
                                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                                    isEnabled
                                      ? 'bg-[hsl(var(--lime))] text-[hsl(var(--ink))]'
                                      : 'border border-border text-muted-foreground'
                                  }`}
                                >
                                  {isEnabled ? 'Enabled' : 'Off'}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-muted-foreground">{feat.summary}</p>
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-3 flex gap-2 max-w-sm">
                        <Input
                          value={customFeatureInput}
                          onChange={(e) => setCustomFeatureInput(e.target.value)}
                          placeholder="Custom capability flag (e.g. strict-types)"
                          className="h-8 font-mono text-xs bg-background"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => {
                            if (!customFeatureInput.trim()) return;
                            setDraft({
                              ...draft,
                              enabledFeatures: addUniqueValue(draft.enabledFeatures, customFeatureInput),
                            });
                            setCustomFeatureInput('');
                          }}
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" /> Add flag
                        </Button>
                      </div>
                    </div>

                    {/* Attached Extensions */}
                    <div>
                      <h3 className="font-display text-lg font-bold flex items-center gap-2">
                        <Blocks className="h-4 w-4 text-primary" /> Attached Extensions
                      </h3>
                      <p className="text-xs text-muted-foreground mb-3">
                        Bundle extension IDs or slugs into <code className="font-mono">dialect_extensions</code> so anyone installing your dialect receives the same helpers.
                      </p>
                      <div className="flex flex-wrap gap-2 mb-3">
                        {availableExtensions.map((ext) => {
                          const attached = Boolean(draft.attachedExtensions?.includes(ext.id));
                          return (
                            <button
                              key={ext.id}
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  attachedExtensions: toggleListValue(draft.attachedExtensions, ext.id),
                                })
                              }
                              className={`rounded-full border px-3 py-1 font-mono text-[11px] transition-colors ${
                                attached
                                  ? 'border-foreground bg-foreground text-background'
                                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
                              }`}
                              title={ext.detail}
                            >
                              {attached ? '✓ ' : '+ '}
                              {ext.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex gap-2 max-w-md">
                        <Input
                          value={extInput}
                          onChange={(e) => setExtInput(e.target.value)}
                          placeholder="Extension ID or @user/ext"
                          className="h-8 font-mono text-xs bg-background"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => {
                            if (!extInput.trim()) return;
                            setDraft({
                              ...draft,
                              attachedExtensions: addUniqueValue(draft.attachedExtensions, extInput),
                            });
                            setExtInput('');
                          }}
                        >
                          Attach
                        </Button>
                      </div>
                      {(draft.attachedExtensions?.length ?? 0) > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {draft.attachedExtensions!.map((id) => (
                            <span
                              key={id}
                              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-[11px]"
                            >
                              {id}
                              <button
                                type="button"
                                aria-label={`Detach extension ${id}`}
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    attachedExtensions: toggleListValue(draft.attachedExtensions, id),
                                  })
                                }
                                className="text-muted-foreground hover:text-destructive"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Attached Libraries */}
                    <div>
                      <h3 className="font-display text-lg font-bold flex items-center gap-2">
                        <Package className="h-4 w-4 text-primary" /> Attached Libraries
                      </h3>
                      <p className="text-xs text-muted-foreground mb-3">
                        Pin <code className="font-mono">@user/library@version</code> addresses or stdlib paths in{' '}
                        <code className="font-mono">dialect_libraries</code>. They are emitted as <code className="font-mono">use &quot;...&quot;</code> in the dialect prelude.
                      </p>
                      {localLibs.length > 0 && (
                        <div className="flex flex-wrap gap-2 mb-3">
                          {localLibs.map((lib) => {
                            const ref = `${lib.address}@${lib.version}`;
                            const attached = Boolean(draft.attachedLibraries?.includes(ref));
                            return (
                              <button
                                key={ref}
                                type="button"
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    attachedLibraries: toggleListValue(draft.attachedLibraries, ref),
                                  })
                                }
                                className={`rounded-full border px-3 py-1 font-mono text-[11px] transition-colors ${
                                  attached
                                    ? 'border-foreground bg-foreground text-background'
                                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                                }`}
                              >
                                {attached ? '✓ ' : '+ '}
                                {ref}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex gap-2 max-w-md">
                        <Input
                          value={libInput}
                          onChange={(e) => setLibInput(e.target.value)}
                          placeholder="@user/greetings@1.0.0 or lang/stdlib/v2/math.sdev"
                          className="h-8 font-mono text-xs bg-background"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => {
                            if (!libInput.trim()) return;
                            setDraft({
                              ...draft,
                              attachedLibraries: addUniqueValue(draft.attachedLibraries, libInput),
                            });
                            setLibInput('');
                          }}
                        >
                          Attach
                        </Button>
                      </div>
                      {(draft.attachedLibraries?.length ?? 0) > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {draft.attachedLibraries!.map((lib) => (
                            <span
                              key={lib}
                              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-[11px]"
                            >
                              {lib}
                              <button
                                type="button"
                                aria-label={`Detach library ${lib}`}
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    attachedLibraries: toggleListValue(draft.attachedLibraries, lib),
                                  })
                                }
                                className="text-muted-foreground hover:text-destructive"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </TabsContent>

                  <TabsContent value="assisted" className="mt-5 space-y-3 max-w-xl">
                    <p className="text-sm text-muted-foreground">
                      Optional drafting helper: describe the language feel you want and proposed keyword mappings populate the Words tab. Once saved, your dialect runs 100% deterministically with zero AI.
                    </p>
                    <Textarea
                      value={aiRequest}
                      onChange={(e) => setAiRequest(e.target.value)}
                      rows={4}
                      placeholder="Minimal Rust-like keywords, braces instead of end, // comments"
                      className="bg-background"
                    />
                    <button
                      onClick={askAi}
                      disabled={aiBusy || !aiRequest.trim()}
                      className="btn-ink !h-10 disabled:opacity-50"
                    >
                      {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Draft
                      proposal
                    </button>
                  </TabsContent>

                  <TabsContent value="about" className="mt-5 space-y-4 max-w-md">
                    <div>
                      <Label>Display name</Label>
                      <Input
                        className="mt-1 bg-background"
                        value={draft.meta.name}
                        onChange={(e) => setDraft({ ...draft, meta: { ...draft.meta, name: e.target.value } })}
                      />
                    </div>
                    <div>
                      <Label>Slug</Label>
                      <Input
                        className="mt-1 font-mono bg-background"
                        value={draft.meta.slug}
                        onChange={(e) => setDraft({ ...draft, meta: { ...draft.meta, slug: e.target.value } })}
                      />
                    </div>
                    <div>
                      <Label>Version</Label>
                      <Input
                        className="mt-1 font-mono bg-background"
                        value={draft.meta.version}
                        onChange={(e) => setDraft({ ...draft, meta: { ...draft.meta, version: e.target.value } })}
                      />
                    </div>
                    <div>
                      <Label>Languages (comma separated)</Label>
                      <Input
                        className="mt-1 bg-background"
                        value={draft.meta.languages.join(', ')}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            meta: {
                              ...draft.meta,
                              languages: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            },
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label>Description</Label>
                      <Textarea
                        className="mt-1 bg-background"
                        value={draft.meta.description ?? ''}
                        rows={3}
                        onChange={(e) =>
                          setDraft({ ...draft, meta: { ...draft.meta, description: e.target.value } })
                        }
                      />
                    </div>
                    <div>
                      <Label>Visibility</Label>
                      <Select
                        value={draft.meta.visibility}
                        onValueChange={(v) =>
                          setDraft({
                            ...draft,
                            meta: { ...draft.meta, visibility: v as DialectSpec['meta']['visibility'] },
                          })
                        }
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="private">Private</SelectItem>
                          <SelectItem value="unlisted">Unlisted (share code only)</SelectItem>
                          <SelectItem value="public">Public</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </TabsContent>
                </Tabs>
              </div>

              <aside className="lg:sticky lg:top-24 self-start">
                <div className="ink overflow-hidden rounded-2xl border border-border">
                  <div className="flex items-center justify-between border-b border-border px-3 py-2">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setPreviewTab('sample')}
                        className={`rounded-md px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider ${
                          previewTab === 'sample'
                            ? 'bg-foreground/10 text-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Sample
                      </button>
                      <button
                        onClick={() => setPreviewTab('canonical')}
                        className={`rounded-md px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider ${
                          previewTab === 'canonical'
                            ? 'bg-foreground/10 text-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Canonical
                      </button>
                      <button
                        onClick={() => setPreviewTab('source')}
                        className={`rounded-md px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider ${
                          previewTab === 'source'
                            ? 'bg-foreground/10 text-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        .dialect.sdev
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() =>
                          navigator.clipboard.writeText(previewCode).then(() => toast.success('Copied'))
                        }
                        aria-label="Copy preview"
                        className="grid h-7 w-7 place-items-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          save(draft);
                          activate(draft.meta.slug);
                          openInIde(preview, `sample-${draft.meta.slug}`, navigate);
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded bg-[hsl(var(--lime))] px-2.5 text-[11px] font-semibold text-[hsl(var(--ink))]"
                      >
                        <ExternalLink className="h-3 w-3" /> Try in IDE
                      </button>
                    </div>
                  </div>
                  <div className="max-h-[68vh] overflow-auto p-4">
                    <SdevCode
                      code={previewCode}
                      extraKeywords={previewTab === 'sample' ? draftKeywords : undefined}
                      numbered
                    />
                  </div>
                </div>
              </aside>
            </div>
          </section>
        )}

        {!draft && editingSlug === null && dialects.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Select <strong className="text-foreground">Edit</strong> on any dialect card above to open the workbench.
          </p>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
