import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { GalleryHero } from '@/components/community/Gallery';
import { SdevCode } from '@/components/home/SdevCode';
import { openInIde, runSdevAsync, editionLabel, type RunResult } from '@/components/home/engine';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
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
  Eye,
  FileCode2,
  HardDriveDownload,
  Layers,
  Loader2,
  Package,
  Play,
  Plus,
  Search,
  Sparkles,
  Tag,
  TerminalSquare,
  Trash2,
  Upload,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { useAuth } from '@/hooks/useAuth';
import { useReveal } from '@/hooks/useReveal';
import {
  cacheBundle,
  cachedLibraries,
  exportOfflineBundle,
  fetchLibrary,
  forgetBundle,
  importOfflineBundle,
  type LibraryBundle,
} from '@/lang/dialect/registry';
import {
  cachedExtensions,
  expandWithExtensions,
  installExtension,
  PRECEDENCE_LEVELS,
  type ExtensionRecord,
  type OperatorFixity,
} from '@/lang/dialect/extensions';
import { parseAddress } from '@/lang/dialect/address';
import { downloadText } from '@/lib/download';

const LIB_SOURCE = `#!sdev v2
to greet with who
  return "hello, " + who + "!"
end`;
const LIB_USAGE = `#!sdev v2
use "@you/greetings@1.0.0"

say greet("world")
say greet("sdev")`;

const db = supabase;

export type LibraryCategory =
  | 'All'
  | 'Core & Math'
  | 'Compiler & Operators'
  | 'Web & UI'
  | 'Hardware & Sensors'
  | 'AI & OCE';

const LIBRARY_CATEGORIES: LibraryCategory[] = [
  'All',
  'Core & Math',
  'Compiler & Operators',
  'Web & UI',
  'Hardware & Sensors',
  'AI & OCE',
];

const PUBLISH_CATEGORIES: Exclude<LibraryCategory, 'All'>[] = [
  'Core & Math',
  'Compiler & Operators',
  'Web & UI',
  'Hardware & Sensors',
  'AI & OCE',
];

export interface AttachedOperator {
  symbol: string;
  precedence: number;
  fixity: OperatorFixity;
  fn: string;
  about?: string;
  template?: string;
}

interface LibraryManifestData {
  entry?: string;
  category?: string;
  tags?: string[];
  operators?: AttachedOperator[];
}

interface LibraryEntry {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  latest_version: string;
  download_count: number;
  username: string | null;
  category: Exclude<LibraryCategory, 'All'>;
  tags: string[];
  modules: Record<string, string>;
  operators: AttachedOperator[];
  sourceKind: 'community' | 'reference';
  sampleCall?: string;
}

interface ExportedSymbol {
  name: string;
  params: string[];
  file: string;
}

function extractExportedSymbols(modules: Record<string, string>): ExportedSymbol[] {
  const out: ExportedSymbol[] = [];
  const seen = new Set<string>();
  for (const [file, code] of Object.entries(modules)) {
    for (const raw of code.split('\n')) {
      const mV2 = raw.match(/^\s*to\s+([\p{L}\p{N}_]+)(?:\s+with\s+([^\n#]+))?/u);
      if (mV2) {
        const fn = mV2[1];
        if (!seen.has(fn)) {
          seen.add(fn);
          const params = (mV2[2] ?? '').trim().split(/[\s,]+/).filter(Boolean);
          out.push({ name: fn, params, file });
        }
        continue;
      }
      const mV1 = raw.match(/^\s*(?:conjure|func|def)\s+([\p{L}\p{N}_]+)\s*\(([^)]*)\)/u);
      if (mV1) {
        const fn = mV1[1];
        if (!seen.has(fn)) {
          seen.add(fn);
          const params = mV1[2].split(',').map((s) => s.trim()).filter(Boolean);
          out.push({ name: fn, params, file });
        }
      }
    }
  }
  return out;
}

function inferCategory(
  name: string,
  slug: string,
  description: string | null,
  tags: string[],
  operators: AttachedOperator[],
): Exclude<LibraryCategory, 'All'> {
  if (operators.length > 0) return 'Compiler & Operators';
  const hay = `${name} ${slug} ${description ?? ''} ${tags.join(' ')}`.toLowerCase();
  if (/\b(oce|causal|ai|ml|neural|mdl|predict)\b/.test(hay)) return 'AI & OCE';
  if (/\b(board|pin|sensor|arduino|servo|i2c|spi|serial|gpio|hardware|telemetry)\b/.test(hay)) return 'Hardware & Sensors';
  if (/\b(web|html|css|ui|dom|button|page|component|theme|layout)\b/.test(hay)) return 'Web & UI';
  if (/\b(op|operator|pipe|macro|dialect|compiler|syntax|rewrite|infix|prefix)\b/.test(hay)) return 'Compiler & Operators';
  return 'Core & Math';
}

const REFERENCE_LIBRARIES: LibraryEntry[] = [
  {
    id: 'ref-math-kit',
    slug: 'math-kit',
    name: 'Math & Bounds Kit',
    username: 'sdev',
    latest_version: '1.0.0',
    download_count: 1420,
    category: 'Core & Math',
    tags: ['math', 'clamp', 'gcd', 'avg', 'v2'],
    sourceKind: 'reference',
    description: 'Pure sdev v2 numeric utilities: inclusive clamping, Euclid GCD, linear interpolation, and midpoint operator ^^.',
    modules: {
      'main.sdev': `# Pure sdev v2 math utilities — runs identically in WASM Seed VM & native x86-64
to math_clamp with x lo hi
  if x < lo
    return lo
  end
  if x > hi
    return hi
  end
  return x
end

to math_avg with a b
  return (a + b) / 2
end

to math_gcd with a b
  set x to abs(a)
  set y to abs(b)
  while y > 0
    set t to y
    set y to x % y
    set x to t
  end
  return x
end

to math_lerp with a b t_pct
  return a + ((b - a) * t_pct) / 100
end`,
    },
    operators: [
      { symbol: '^^', precedence: 6, fixity: 'infix', fn: 'math_avg', about: 'Midpoint average of two numbers' },
    ],
    sampleCall: `#!sdev v2
say "clamp(142, 0, 100) = " + str(math_clamp(142, 0, 100))
say "gcd(84, 30) = " + str(math_gcd(84, 30))
say "10 ^^ 30 = " + str(10 ^^ 30)`,
  },
  {
    id: 'ref-pipe-ops',
    slug: 'pipe-ops',
    name: 'Pipeline & Coalesce Pack',
    username: 'sdev',
    latest_version: '1.0.0',
    download_count: 1185,
    category: 'Compiler & Operators',
    tags: ['operators', 'pipeline', 'coalesce', 'functional'],
    sourceKind: 'reference',
    description: 'Compiler-extension bundle pairing |> pipelines and ?? nullish fallback with functional list helpers.',
    modules: {
      'main.sdev': `# Functional pipeline helpers designed for |> and ??
to coalesce with val fallback
  if not val
    return fallback
  end
  return val
end

to pipe_double with n
  return n * 2
end

to pipe_map with xs fn
  set n to length(xs)
  set out to mklist(n)
  set i to 0
  while i < n
    set out[i] to call fn(xs[i])
    set i to i + 1
  end
  return out
end`,
      'README.sdev': `# Usage:
#   use "@sdev/pipe-ops@1.0.0"
# Enable the attached |> and ?? operators from the Inspector to write:
#   set port to nothing ?? 8080
#   set out to 21 |> pipe_double`,
    },
    operators: [
      { symbol: '|>', precedence: 1, fixity: 'infix', fn: 'pipe', template: '$pipe($lhs, $rhs)', about: 'Left-to-right pipeline forwarding' },
      { symbol: '??', precedence: 4, fixity: 'infix', fn: 'coalesce', about: 'Fallback value when left operand is nothing/0' },
    ],
    sampleCall: `#!sdev v2
set port to nothing ?? 8080
set doubled to 21 |> pipe_double
say "port=" + str(port) + " doubled=" + str(doubled)`,
  },
  {
    id: 'ref-web-blocks',
    slug: 'web-blocks',
    name: 'Editorial Web Blocks',
    username: 'sdev',
    latest_version: '1.0.0',
    download_count: 890,
    category: 'Web & UI',
    tags: ['web', 'html', 'cards', 'components'],
    sourceKind: 'reference',
    description: 'Composable HTML fragment builders for Paper & Ink micro-sites and static page generation.',
    modules: {
      'main.sdev': `# Composable HTML string builders in pure sdev v2
to html_tag with name attrs body
  if length(attrs) > 0
    return "<" + name + " " + attrs + ">" + body + "</" + name + ">"
  end
  return "<" + name + ">" + body + "</" + name + ">"
end

to html_badge with label
  return html_tag("span", "class='badge'", label)
end

to html_card with title subtitle
  set head to html_tag("h3", "", title)
  set sub to html_tag("p", "", subtitle)
  return html_tag("article", "class='card'", head + sub)
end`,
    },
    operators: [],
    sampleCall: `#!sdev v2
say html_badge("v2 WASM")
say html_card("sdev", "Built cleanly in pure v2")`,
  },
  {
    id: 'ref-sensor-smooth',
    slug: 'sensor-smooth',
    name: 'Sensor Telemetry Kit',
    username: 'sdev',
    latest_version: '1.0.0',
    download_count: 740,
    category: 'Hardware & Sensors',
    tags: ['hardware', 'sensors', 'telemetry', 'filtering'],
    sourceKind: 'reference',
    description: 'Deterministic sensor smoothing, range mapping, and threshold checks for board blocks and telemetry pipelines.',
    modules: {
      'main.sdev': `# Integer-safe sensor smoothing & calibration for embedded telemetry
to sensor_smooth with prev raw alpha_pct
  set keep to 100 - alpha_pct
  return (prev * keep + raw * alpha_pct) / 100
end

to sensor_map with val in_lo in_hi out_lo out_hi
  set span_in to in_hi - in_lo
  if span_in is 0
    return out_lo
  end
  set span_out to out_hi - out_lo
  return out_lo + ((val - in_lo) * span_out) / span_in
end

to sensor_in_band with val lo hi
  if val >= lo and val <= hi
    return 1
  end
  return 0
end`,
    },
    operators: [],
    sampleCall: `#!sdev v2
set smoothed to sensor_smooth(200, 260, 25)
set pct to sensor_map(512, 0, 1024, 0, 100)
say "smoothed=" + str(smoothed) + " adc%=" + str(pct)`,
  },
  {
    id: 'ref-oce-helpers',
    slug: 'oce-helpers',
    name: 'OCE Sequence Helpers',
    username: 'sdev',
    latest_version: '1.0.0',
    download_count: 960,
    category: 'AI & OCE',
    tags: ['oce', 'causal-ai', 'sequences', 'mdl'],
    sourceKind: 'reference',
    description: 'Pure sdev v2 finite-difference & causal law discovery helpers complementing lang/stdlib/v2/oce.sdev.',
    modules: {
      'main.sdev': `# Pure-v2 arithmetic sequence rule & prediction helpers
to seq_step with xs
  set n to length(xs)
  if n < 2
    return 0
  end
  return xs[n - 1] - xs[n - 2]
end

to seq_predict_next with xs
  set n to length(xs)
  if n is 0
    return 0
  end
  if n is 1
    return xs[0]
  end
  return xs[n - 1] + seq_step(xs)
end

to seq_is_linear with xs
  set n to length(xs)
  if n < 3
    return 1
  end
  set d to xs[1] - xs[0]
  set i to 2
  while i < n
    if xs[i] - xs[i - 1] is not d
      return 0
    end
    set i to i + 1
  end
  return 1
end`,
    },
    operators: [],
    sampleCall: `#!sdev v2
set readings to [20, 23, 26, 29, 32]
say "linear=" + str(seq_is_linear(readings))
say "step=" + str(seq_step(readings))
say "next=" + str(seq_predict_next(readings))`,
  },
];

function operatorsToExtensions(pkgName: string, ops: AttachedOperator[], modules: Record<string, string>): ExtensionRecord[] {
  const mainCode = modules['main.sdev'] ?? Object.values(modules)[0] ?? '';
  return ops.map((op) => ({
    id: `libop-${pkgName}-${op.symbol}`,
    name: op.fn,
    kind: 'operator',
    symbol: op.symbol,
    precedence: op.precedence,
    fixity: op.fixity,
    handler: op.fn,
    template: op.template ?? null,
    about: op.about ?? `Operator ${op.symbol} from ${pkgName}`,
    source: op.template ? '' : mainCode,
    category: 'Compiler & Operators',
    visibility: 'public',
  }));
}

interface PublishStudioProps {
  onPublished: () => void;
  onSuccessClose?: () => void;
}

function PublishLibraryForm({ onPublished, onSuccessClose }: PublishStudioProps) {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'private'>('public');
  const [category, setCategory] = useState<Exclude<LibraryCategory, 'All'>>('Core & Math');
  const [tagsRaw, setTagsRaw] = useState('v2, helpers');
  const [entrySource, setEntrySource] = useState(
    `to greet with who\n  return "hello, " + who + "!"\nend\n\nto shout_greet with who\n  return upper(greet(who))\nend\n`,
  );
  const [extraModuleName, setExtraModuleName] = useState('');
  const [extraModuleSource, setExtraModuleSource] = useState('');
  const [operators, setOperators] = useState<AttachedOperator[]>([]);
  const [enableOpsLocally, setEnableOpsLocally] = useState(true);
  const [testCall, setTestCall] = useState('#!sdev v2\nsay greet("sdev")');
  const [testRes, setTestRes] = useState<RunResult | null>(null);
  const [runningTest, setRunningTest] = useState(false);
  const [busy, setBusy] = useState(false);

  const tags = useMemo(
    () =>
      tagsRaw
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    [tagsRaw],
  );

  const modules = useMemo(() => {
    const out: Record<string, string> = { 'main.sdev': entrySource };
    const extraName = extraModuleName.trim();
    if (extraName && extraModuleSource.trim()) {
      out[extraName.endsWith('.sdev') ? extraName : `${extraName}.sdev`] = extraModuleSource;
    }
    return out;
  }, [entrySource, extraModuleName, extraModuleSource]);

  const exportsList = useMemo(() => extractExportedSymbols(modules), [modules]);

  const addOperatorRow = () => {
    const firstExport = exportsList[0]?.name ?? 'helper';
    setOperators((prev) => [
      ...prev,
      { symbol: '^^', precedence: 6, fixity: 'infix', fn: firstExport, about: '' },
    ]);
  };

  const importLocalOperators = () => {
    const localOps = cachedExtensions().filter((e) => e.kind === 'operator' && e.symbol);
    if (localOps.length === 0) {
      toast.info('No local operator extensions cached yet — create one in /extensions or add one manually below.');
      return;
    }
    setOperators((prev) => {
      const existingSyms = new Set(prev.map((o) => o.symbol));
      const added = localOps
        .filter((o) => o.symbol && !existingSyms.has(o.symbol))
        .map((o) => ({
          symbol: o.symbol!,
          precedence: o.precedence ?? 5,
          fixity: o.fixity ?? ('infix' as OperatorFixity),
          fn: o.handler || o.name,
          about: o.about ?? '',
          template: o.template ?? undefined,
        }));
      return [...prev, ...added];
    });
    toast.success('Attached local operator extensions to manifest');
  };

  const runPreviewTest = async () => {
    setRunningTest(true);
    try {
      const modSrc = Object.values(modules).join('\n\n');
      const combined = testCall.trimStart().startsWith('#!sdev v2')
        ? `#!sdev v2\n${modSrc}\n\n${testCall.replace(/^#!sdev v2\s*\n?/, '')}`
        : `${modSrc}\n\n${testCall}`;
      const opsExts = operatorsToExtensions(slug || 'draft', operators, modules);
      const expanded = opsExts.length ? expandWithExtensions(combined, opsExts).source : combined;
      setTestRes(await runSdevAsync(expanded));
    } finally {
      setRunningTest(false);
    }
  };

  const publish = async () => {
    if (!user) {
      toast.error('Sign in to publish a library.');
      return;
    }
    if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/.test(slug)) {
      toast.error('Slug must be 2–40 lowercase letters, digits, or dashes.');
      return;
    }
    if (!/^\d+\.\d+\.\d+$/.test(version.trim())) {
      toast.error('Version must look like 1.0.0.');
      return;
    }
    setBusy(true);
    try {
      const { data: lib, error } = await db
        .from('libraries')
        .upsert(
          {
            user_id: user.id,
            slug,
            name: name.trim() || slug,
            description: description.trim() || null,
            visibility,
            latest_version: version.trim(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,slug' },
        )
        .select('id')
        .single();
      if (error) throw error;

      const manifestObj: LibraryManifestData & { exports: string[] } = {
        entry: 'main.sdev',
        category,
        tags,
        operators: operators.filter((o) => o.symbol.trim() && o.fn.trim()),
        exports: exportsList.map((e) => e.name),
      };

      const { error: verError } = await db.from('library_versions').insert({
        library_id: lib.id,
        version: version.trim(),
        modules: modules as unknown as Json,
        manifest: manifestObj as unknown as Json,
      });
      if (verError) throw verError;

      if (enableOpsLocally && operators.length > 0) {
        for (const ext of operatorsToExtensions(slug, operators, modules)) {
          installExtension(ext);
        }
      }

      toast.success(`Published ${slug}@${version.trim()}`);
      onPublished();
      onSuccessClose?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not publish');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_420px]">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="pub-name">Display name</Label>
            <Input
              id="pub-name"
              className="mt-1 bg-background"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Matrix Kit"
            />
          </div>
          <div>
            <Label htmlFor="pub-slug">Slug</Label>
            <Input
              id="pub-slug"
              className="mt-1 font-mono bg-background"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
              placeholder="matrix-kit"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="pub-version">Version</Label>
            <Input
              id="pub-version"
              className="mt-1 font-mono bg-background"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </div>
          <div>
            <Label>Category</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as Exclude<LibraryCategory, 'All'>)}>
              <SelectTrigger className="mt-1 bg-background text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PUBLISH_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Visibility</Label>
            <Select value={visibility} onValueChange={(v) => setVisibility(v as 'public' | 'unlisted' | 'private')}>
              <SelectTrigger className="mt-1 bg-background text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="public">Public</SelectItem>
                <SelectItem value="unlisted">Unlisted</SelectItem>
                <SelectItem value="private">Private</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="pub-tags">Tags (comma separated)</Label>
            <Input
              id="pub-tags"
              className="mt-1 font-mono text-xs bg-background"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="math, operators, v2"
            />
          </div>
          <div>
            <Label>Import line preview</Label>
            <div className="mt-1 flex h-10 items-center rounded-md border border-border bg-muted/50 px-3 font-mono text-xs text-muted-foreground truncate">
              use "@you/{slug || 'library'}@{version || '1.0.0'}"
            </div>
          </div>
        </div>

        <div>
          <Label htmlFor="pub-desc">Description</Label>
          <Textarea
            id="pub-desc"
            className="mt-1 bg-background"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="What functions, data structures, or compiler operators does this package export?"
          />
        </div>

        <div>
          <Label htmlFor="pub-source">main.sdev</Label>
          <Textarea
            id="pub-source"
            value={entrySource}
            onChange={(e) => setEntrySource(e.target.value)}
            rows={8}
            className="mt-1 font-mono text-xs bg-background"
          />
        </div>

        {/* Optional second module */}
        <details className="rounded-xl border border-border bg-background/60 p-3.5">
          <summary className="cursor-pointer font-mono text-xs font-medium text-foreground">
            + Optional secondary module (multi-file package)
          </summary>
          <div className="mt-3 space-y-2.5">
            <Input
              value={extraModuleName}
              onChange={(e) => setExtraModuleName(e.target.value)}
              placeholder="helpers.sdev"
              className="h-8 font-mono text-xs bg-card"
            />
            <Textarea
              value={extraModuleSource}
              onChange={(e) => setExtraModuleSource(e.target.value)}
              rows={4}
              placeholder="# Extra module code"
              className="font-mono text-xs bg-card"
            />
          </div>
        </details>

        {/* Attach Optional Compiler Operators */}
        <div className="rounded-xl border border-border bg-background/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-display text-base font-bold">Optional Compiler Operators</p>
              <p className="text-[11px] text-muted-foreground">
                Ship custom infix/prefix operators inside <code className="font-mono">manifest.operators</code> so consumers can enable them with one click.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={importLocalOperators} className="btn-line !h-8 !px-3 !text-xs">
                Import active ops
              </button>
              <button type="button" onClick={addOperatorRow} className="btn-line !h-8 !px-3 !text-xs">
                <Plus className="h-3.5 w-3.5" /> Add operator
              </button>
            </div>
          </div>

          {operators.length > 0 && (
            <div className="space-y-2.5">
              {operators.map((op, idx) => (
                <div key={idx} className="rounded-lg border border-border bg-card p-3 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-4 items-center">
                    <Input
                      value={op.symbol}
                      onChange={(e) => {
                        const next = [...operators];
                        next[idx] = { ...op, symbol: e.target.value };
                        setOperators(next);
                      }}
                      placeholder="^^"
                      aria-label="Operator symbol"
                      className="h-8 font-mono text-xs bg-background"
                    />
                    <Select
                      value={op.fixity}
                      onValueChange={(v) => {
                        const next = [...operators];
                        next[idx] = { ...op, fixity: v as OperatorFixity };
                        setOperators(next);
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="infix">Infix</SelectItem>
                        <SelectItem value="prefix">Prefix</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={String(op.precedence)}
                      onValueChange={(v) => {
                        const next = [...operators];
                        next[idx] = { ...op, precedence: Number(v) };
                        setOperators(next);
                      }}
                    >
                      <SelectTrigger className="h-8 font-mono text-xs bg-background"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {PRECEDENCE_LEVELS.map((tier) => (
                          <SelectItem key={tier.level} value={String(tier.level)}>
                            Prec {tier.level}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="flex gap-1.5">
                      <Input
                        value={op.fn}
                        onChange={(e) => {
                          const next = [...operators];
                          next[idx] = { ...op, fn: e.target.value };
                          setOperators(next);
                        }}
                        placeholder="handler fn"
                        aria-label="Handler function"
                        className="h-8 font-mono text-xs bg-background"
                      />
                      <button
                        type="button"
                        onClick={() => setOperators(operators.filter((_, i) => i !== idx))}
                        aria-label="Remove operator"
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableOpsLocally}
                  onChange={(e) => setEnableOpsLocally(e.target.checked)}
                  className="accent-[hsl(var(--lime))]"
                />
                Also register attached operators in local IDE extensions on publish
              </label>
            </div>
          )}
        </div>

        <button onClick={() => void publish()} disabled={busy} className="btn-ink disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Publish {slug ? `${slug}@${version}` : 'library'}
        </button>
      </div>

      {/* Right column: Preview & Test */}
      <aside className="space-y-4">
        <div className="ink overflow-hidden rounded-2xl border border-border">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            <span>main.sdev preview</span>
            <span>{exportsList.length} export{exportsList.length === 1 ? '' : 's'}</span>
          </div>
          <div className="max-h-72 overflow-auto p-4">
            <SdevCode code={entrySource} numbered className="text-[12px]" />
          </div>
          {exportsList.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-border px-4 py-2.5">
              {exportsList.map((sym) => (
                <span key={sym.name} className="rounded bg-foreground/10 px-2 py-0.5 font-mono text-[11px] text-[#3ddc97]">
                  {sym.name}({sym.params.join(', ')})
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="label">Test before publishing</p>
            <span className="font-mono text-[10px] text-muted-foreground">{category}</span>
          </div>
          <Textarea
            value={testCall}
            onChange={(e) => setTestCall(e.target.value)}
            rows={3}
            className="font-mono text-xs bg-background"
            placeholder='#!sdev v2&#10;say greet("sdev")'
          />
          <button
            type="button"
            onClick={() => void runPreviewTest()}
            disabled={runningTest}
            className="btn-ink !h-9 !px-4"
          >
            {runningTest ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Run test call
          </button>
          {testRes && (
            <div className="rounded-lg border border-border bg-background p-3 font-mono text-xs leading-5">
              <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
                <span>{editionLabel(testRes.edition)}</span>
                <span>{testRes.ms.toFixed(1)} ms</span>
              </div>
              {testRes.lines.map((l, i) => <p key={i}>› {l}</p>)}
              {testRes.error && <p className="text-destructive">{testRes.error}</p>}
              {!testRes.error && testRes.lines.length === 0 && <p className="text-muted-foreground">Ran with no output.</p>}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function Libraries() {
  const navigate = useNavigate();
  const [browse, setBrowse] = useState<LibraryEntry[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<LibraryCategory>('All');
  const [installed, setInstalled] = useState<LibraryBundle[]>(() => cachedLibraries());
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);

  // Live example runner
  const [heroRunRes, setHeroRunRes] = useState<RunResult | null>(null);
  const [heroRunning, setHeroRunning] = useState(false);

  // Inspector modal
  const [inspected, setInspected] = useState<LibraryEntry | null>(null);
  const [inspectedTab, setInspectedTab] = useState<string>('main.sdev');
  const [inspectorSnippet, setInspectorSnippet] = useState<string>('');
  const [inspectorRes, setInspectorRes] = useState<RunResult | null>(null);
  const [inspectorRunning, setInspectorRunning] = useState(false);

  // Publish modal
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);

  useReveal([browse.length]);

  const loadBrowse = useCallback(async () => {
    try {
      const { data } = await db
        .from('libraries')
        .select('id, user_id, slug, name, description, latest_version, download_count')
        .eq('visibility', 'public')
        .order('download_count', { ascending: false })
        .limit(50);

      const rows = (Array.isArray(data) ? data : []) as Array<{
        id: string;
        user_id: string;
        slug: string;
        name: string;
        description: string | null;
        latest_version: string;
        download_count: number;
      }>;

      const ownerIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
      let handles: Record<string, string> = {};
      if (ownerIds.length) {
        const { data: names } = await db.from('usernames').select('user_id, username').in('user_id', ownerIds);
        handles = Object.fromEntries(
          (Array.isArray(names) ? names : []).map((n: { user_id: string; username: string }) => [n.user_id, n.username]),
        );
      }

      const libIds = rows.map((r) => r.id);
      const versionMap = new Map<string, { modules: Record<string, string>; manifest: LibraryManifestData }>();
      if (libIds.length) {
        const { data: vers } = await db
          .from('library_versions')
          .select('library_id, version, modules, manifest')
          .in('library_id', libIds);
        for (const v of (Array.isArray(vers) ? vers : []) as Array<{
          library_id: string;
          version: string;
          modules: Record<string, string> | null;
          manifest: LibraryManifestData | null;
        }>) {
          const parent = rows.find((r) => r.id === v.library_id);
          if (parent && v.version === parent.latest_version) {
            versionMap.set(v.library_id, {
              modules: v.modules ?? {},
              manifest: v.manifest ?? {},
            });
          }
        }
      }

      const communityEntries: LibraryEntry[] = rows.map((r) => {
        const verData = versionMap.get(r.id);
        const manifest = verData?.manifest ?? {};
        const modules = verData?.modules ?? {};
        const ops = Array.isArray(manifest.operators) ? manifest.operators : [];
        const tags = Array.isArray(manifest.tags) ? manifest.tags : [];
        const explicitCat = manifest.category;
        const validCat = PUBLISH_CATEGORIES.includes(explicitCat as Exclude<LibraryCategory, 'All'>)
          ? (explicitCat as Exclude<LibraryCategory, 'All'>)
          : inferCategory(r.name, r.slug, r.description, tags, ops);

        return {
          id: r.id,
          slug: r.slug,
          name: r.name,
          description: r.description,
          latest_version: r.latest_version,
          download_count: r.download_count,
          username: handles[r.user_id] ?? null,
          category: validCat,
          tags,
          modules,
          operators: ops,
          sourceKind: 'community',
        };
      });

      setBrowse(communityEntries);
    } catch {
      setBrowse([]);
    }
  }, []);

  useEffect(() => {
    void loadBrowse();
  }, [loadBrowse]);

  const installByAddress = async (ref?: string) => {
    const address = parseAddress(ref ?? reference);
    if (!address) {
      toast.error('Use @username/library or @username/library@1.0.0');
      return;
    }
    setBusy(true);
    try {
      // Also support installing built-in @sdev/* reference packages cleanly!
      const refPkg = REFERENCE_LIBRARIES.find(
        (r) => r.username === address.username && r.slug === address.slug,
      );
      if (refPkg) {
        const key = `@${refPkg.username}/${refPkg.slug}`;
        cacheBundle({
          address: key,
          version: refPkg.latest_version,
          modules: refPkg.modules,
          fetchedAt: Date.now(),
        });
        setInstalled(cachedLibraries());
        if (!ref) setReference('');
        toast.success(`Cached ${key}@${refPkg.latest_version} offline`);
        return;
      }

      const bundle = await fetchLibrary(address);
      setInstalled(cachedLibraries());
      if (!ref) setReference('');
      toast.success(`Installed ${bundle.address}@${bundle.version}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not install');
    } finally {
      setBusy(false);
    }
  };

  const installEntry = async (lib: LibraryEntry, withOperators = false) => {
    const addr = lib.username ? `@${lib.username}/${lib.slug}` : null;
    if (lib.sourceKind === 'reference' && addr) {
      cacheBundle({
        address: addr,
        version: lib.latest_version,
        modules: lib.modules,
        fetchedAt: Date.now(),
      });
      setInstalled(cachedLibraries());
      if (withOperators && lib.operators.length > 0) {
        for (const ext of operatorsToExtensions(lib.slug, lib.operators, lib.modules)) {
          installExtension(ext);
        }
        toast.success(`Cached ${addr}@${lib.latest_version} & enabled ${lib.operators.length} operator(s) in IDE`);
      } else {
        toast.success(`Cached ${addr}@${lib.latest_version} offline`);
      }
      return;
    }

    if (addr) {
      await installByAddress(addr);
      if (withOperators && lib.operators.length > 0) {
        for (const ext of operatorsToExtensions(lib.slug, lib.operators, lib.modules)) {
          installExtension(ext);
        }
        toast.success(`Enabled ${lib.operators.length} attached operator(s) in IDE`);
      }
    }
  };

  const enablePackageOperators = (lib: LibraryEntry) => {
    if (lib.operators.length === 0) return;
    for (const ext of operatorsToExtensions(lib.slug, lib.operators, lib.modules)) {
      installExtension(ext);
    }
    toast.success(`Enabled ${lib.operators.length} operator(s) from ${lib.name} — ready in IDE`);
  };

  const openInspector = (lib: LibraryEntry) => {
    const fileKeys = Object.keys(lib.modules);
    const firstFile = fileKeys.includes('main.sdev') ? 'main.sdev' : (fileKeys[0] ?? 'main.sdev');
    const exportsList = extractExportedSymbols(lib.modules);
    const usesV1 = Object.values(lib.modules).some((src) => /\b(?:conjure|speak|forge)\b/.test(src));
    const defaultCall =
      lib.sampleCall ??
      (exportsList[0]
        ? usesV1
          ? `speak(${exportsList[0].name}(${exportsList[0].params.map(() => '1').join(', ')}))`
          : `#!sdev v2\nsay str(${exportsList[0].name}(${exportsList[0].params.map(() => '1').join(', ')}))`
        : usesV1
          ? `speak("Loaded ${lib.name}")`
          : `#!sdev v2\nsay "Loaded ${lib.name}"`);

    setInspected(lib);
    setInspectedTab(firstFile);
    setInspectorSnippet(defaultCall);
    setInspectorRes(null);
  };

  const openCachedInspector = (bundle: LibraryBundle) => {
    const [, rawSlug = 'bundle'] = bundle.address.replace(/^@/, '').split('/');
    const ops: AttachedOperator[] = [];
    const tags: string[] = ['cached'];
    const entry: LibraryEntry = {
      id: `cached-${bundle.address}`,
      slug: rawSlug,
      name: bundle.address,
      description: 'Cached locally on this device for offline IDE & CLI resolution.',
      latest_version: bundle.version,
      download_count: 1,
      username: bundle.address.replace(/^@/, '').split('/')[0] ?? null,
      category: inferCategory(bundle.address, rawSlug, null, tags, ops),
      tags,
      modules: bundle.modules,
      operators: ops,
      sourceKind: 'community',
    };
    openInspector(entry);
  };

  const runInspectorTest = async () => {
    if (!inspected) return;
    setInspectorRunning(true);
    try {
      const moduleBody = Object.values(inspected.modules).join('\n\n');
      const wantsV2 = inspectorSnippet.trimStart().startsWith('#!sdev v2');
      const userBody = wantsV2 ? inspectorSnippet.replace(/^#!sdev v2\s*\n?/, '') : inspectorSnippet;
      const combined = wantsV2 ? `#!sdev v2\n${moduleBody}\n\n${userBody}` : `${moduleBody}\n\n${userBody}`;
      const opsExts = operatorsToExtensions(inspected.slug, inspected.operators, inspected.modules);
      const prepared = opsExts.length ? expandWithExtensions(combined, opsExts).source : combined;
      setInspectorRes(await runSdevAsync(prepared));
    } finally {
      setInspectorRunning(false);
    }
  };

  const runHeroExample = async () => {
    setHeroRunning(true);
    try {
      const body = `#!sdev v2\n${LIB_SOURCE.replace(/^#!sdev v2\s*\n?/, '')}\n\n${LIB_USAGE.split('\n').slice(3).join('\n')}`;
      setHeroRunRes(await runSdevAsync(body));
    } finally {
      setHeroRunning(false);
    }
  };

  const downloadOffline = () => {
    downloadText(exportOfflineBundle(), 'sdev-libraries.bundle.json', 'application/json');
  };

  const uploadOffline = async (file: File) => {
    try {
      const count = importOfflineBundle(await file.text());
      setInstalled(cachedLibraries());
      toast.success(`Loaded ${count} librar${count === 1 ? 'y' : 'ies'} from the bundle`);
    } catch {
      toast.error('That file is not an sdev library bundle.');
    }
  };

  const allCatalog = useMemo(() => {
    const communityAddrs = new Set(browse.map((b) => `${b.username ?? ''}/${b.slug}`));
    const refs = REFERENCE_LIBRARIES.filter((r) => !communityAddrs.has(`${r.username ?? ''}/${r.slug}`));
    return [...browse, ...refs];
  }, [browse]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<LibraryCategory, number>();
    for (const c of LIBRARY_CATEGORIES) counts.set(c, 0);
    counts.set('All', allCatalog.length);
    for (const item of allCatalog) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, [allCatalog]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allCatalog.filter((l) => {
      if (category !== 'All' && l.category !== category) return false;
      if (!q) return true;
      const exported = extractExportedSymbols(l.modules).map((s) => s.name).join(' ');
      const opText = l.operators.map((o) => `${o.symbol} ${o.fn}`).join(' ');
      return (
        l.name.toLowerCase().includes(q) ||
        l.slug.toLowerCase().includes(q) ||
        (l.username ?? '').toLowerCase().includes(q) ||
        (l.description ?? '').toLowerCase().includes(q) ||
        l.tags.some((t) => t.toLowerCase().includes(q)) ||
        exported.toLowerCase().includes(q) ||
        opText.toLowerCase().includes(q)
      );
    });
  }, [allCatalog, category, query]);

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="libraries-page">
      <SEO
        title="Libraries — @user/lib Modules & Compiler-Extension Bundles"
        description={'Publish modular sdev libraries, attach custom compiler operators, import them with use "@user/lib", and export offline bundles for the CLI and desktop IDE.'}
        path="/libraries"
      />

      <SiteNav />

      <GalleryHero
        label="Libraries · Modular Packages & Operator Bundles"
        title="Code worth"
        accent="sharing."
        intro={'Publish reusable @user/lib modules once, import them anywhere with use "@user/lib@1.0.0", bundle optional compiler operators, or export offline packs for the native CLI.'}
      >
        <div className="flex flex-wrap gap-2">
          <Input
            data-testid="libraries-address"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="@user/library"
            className="h-11 flex-1 min-w-[180px] rounded-full bg-card font-mono text-xs"
          />
          <button
            data-testid="libraries-install-address"
            onClick={() => void installByAddress()}
            disabled={busy || !reference.trim()}
            className="btn-ink shrink-0 disabled:opacity-50"
          >
            <Download className="h-4 w-4" /> Install
          </button>
          <button
            onClick={() => setPublishDialogOpen(true)}
            data-testid="libraries-open-publish"
            className="btn-line shrink-0"
          >
            <Upload className="h-4 w-4" /> Publish package
          </button>
        </div>
      </GalleryHero>

      {/* §01 — Educational Architecture & Live Example */}
      <section className="wrap py-12" data-testid="libraries-live-example">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/15 pt-6">
          <div>
            <p className="label">§01 — How @user/lib &amp; Extension Bundles Work</p>
            <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">
              From module source to <span className="serif-i font-normal text-primary">prelinked binary.</span>
            </h2>
          </div>
          <p className="max-w-md text-sm text-muted-foreground">
            Every <code className="font-mono text-xs text-foreground">use "@user/lib@1.0.0"</code> resolves through the local offline cache first, prelinks directly into WebAssembly or x86-64, and can carry attached operator definitions in its manifest.
          </p>
        </div>

        <div className="grid gap-px overflow-hidden rounded-2xl border border-border bg-border md:grid-cols-3">
          <div className="bg-card p-6">
            <h3 className="font-display text-2xl font-bold">1. Author</h3>
            <p className="mb-4 mt-1 text-xs text-muted-foreground">main.sdev — published as @you/greetings</p>
            <div className="ink rounded-xl border border-border p-4">
              <SdevCode code={LIB_SOURCE} className="text-[12px]" />
            </div>
          </div>

          <div className="bg-card p-6">
            <h3 className="font-display text-2xl font-bold">2. Import</h3>
            <p className="mb-4 mt-1 text-xs text-muted-foreground">prelinked deterministically in IDE, CLI &amp; WASM</p>
            <div className="ink rounded-xl border border-border p-4">
              <SdevCode code={LIB_USAGE} className="text-[12px]" />
            </div>
          </div>

          <div className="bg-card p-6 flex flex-col justify-between">
            <div>
              <h3 className="font-display text-2xl font-bold">3. Execute</h3>
              <p className="mb-4 mt-1 text-xs text-muted-foreground">compiled live by sdev-seed.wasm</p>
              <button
                onClick={() => void runHeroExample()}
                disabled={heroRunning}
                data-testid="gallery-try"
                className="btn-ink !h-9 !px-4"
              >
                {heroRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Run example
              </button>
              {heroRunRes && (
                <div data-testid="gallery-try-output" className="mt-3 rounded-lg border border-border bg-background p-3 font-mono text-xs leading-5">
                  {heroRunRes.lines.map((l, i) => <p key={i}>› {l}</p>)}
                  {heroRunRes.error && <p className="text-destructive">{heroRunRes.error}</p>}
                </div>
              )}
            </div>
            <p className="mt-4 pt-3 border-t border-border font-mono text-[11px] text-muted-foreground">
              CLI sync: <code className="text-foreground">sdev lib add @you/greetings</code>
            </p>
          </div>
        </div>

        {/* Seamless Bridge to Extensions & Modular Dialects */}
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-primary">
                <Blocks className="h-3.5 w-3.5" /> Compiler-Extension Bundles
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Craft standalone custom operators &amp; syntax macros first in the Workbench, then attach them to any library release.
              </p>
            </div>
            <Link to="/extensions" className="btn-line !h-9 !px-4 !text-xs shrink-0">
              Extensions <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-primary">
                <Layers className="h-3.5 w-3.5" /> Modular Personal Dialects
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Combine <code className="font-mono text-xs text-foreground">use "@user/lib"</code> modules with custom keywords and styles in a pure <code className="font-mono text-xs text-foreground">.dialect.sdev</code> file.
              </p>
            </div>
            <Link to="/dialects" className="btn-line !h-9 !px-4 !text-xs shrink-0">
              Dialects <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* §02 — Registry, Offline Cache & Publish Studio */}
      <main className="wrap pb-24">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-t border-foreground/15 pt-6">
          <p className="label">§02 — Registry &amp; Package Studio</p>
          <button onClick={() => setPublishDialogOpen(true)} className="btn-ink !h-9 !px-4 !text-xs">
            <Plus className="h-3.5 w-3.5" /> Publish new library
          </button>
        </div>

        <Tabs defaultValue="browse">
          <TabsList className="max-w-full justify-start overflow-x-auto">
            <TabsTrigger value="browse"><Search className="h-3.5 w-3.5 mr-1.5" />Browse ({allCatalog.length})</TabsTrigger>
            <TabsTrigger value="installed"><Package className="h-3.5 w-3.5 mr-1.5" />Cached ({installed.length})</TabsTrigger>
            <TabsTrigger value="publish"><Upload className="h-3.5 w-3.5 mr-1.5" />Publish Studio</TabsTrigger>
          </TabsList>

          <TabsContent value="browse" className="mt-6 space-y-6">
            {/* Category / Capability Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter libraries by capability">
                {LIBRARY_CATEGORIES.map((cat) => {
                  const active = category === cat;
                  const count = categoryCounts.get(cat) ?? 0;
                  return (
                    <button
                      key={cat}
                      onClick={() => setCategory(cat)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                      }`}
                    >
                      <span>{cat}</span>
                      <span className={`font-mono text-[10px] ${active ? 'text-background/70' : 'text-muted-foreground/70'}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="relative">
              <Search className="h-4 w-4 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search libraries by name, @author/slug, tag, operator, or exported function…"
                className="h-12 rounded-full bg-card pl-11"
              />
            </div>

            {shown.length === 0 ? (
              <div data-testid="libraries-empty" className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">No matching libraries found.</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Try another category filter or click <strong className="text-foreground">Publish package</strong> to release yours.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                {shown.map((l) => {
                  const addr = l.username ? `@${l.username}/${l.slug}` : null;
                  const isCached = Boolean(addr && installed.some((b) => b.address === addr));
                  const exportsList = extractExportedSymbols(l.modules);
                  return (
                    <article
                      key={l.id}
                      data-testid={`library-card-${l.slug}`}
                      className={`flex min-w-0 flex-col rounded-2xl border bg-card p-5 transition-[border-color] ${
                        isCached ? 'border-foreground/45 ring-1 ring-[hsl(var(--lime))]' : 'border-border hover:border-foreground/30'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="truncate font-display text-xl font-bold">{l.name}</h3>
                            {isCached && (
                              <span className="shrink-0 rounded-full bg-[hsl(var(--lime))] px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[hsl(var(--ink))]">
                                Cached
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                            {addr ?? l.slug} · {l.download_count} installs · {l.sourceKind === 'reference' ? 'reference' : 'community'}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full border border-border px-2 py-0.5 font-mono text-[10px]">
                          v{l.latest_version}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary">
                          {l.category}
                        </span>
                        {l.operators.map((op) => (
                          <code
                            key={op.symbol}
                            className="rounded bg-[hsl(var(--lime))] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[hsl(var(--ink))]"
                          >
                            {op.symbol}
                          </code>
                        ))}
                        {l.tags.slice(0, 3).map((tag) => (
                          <span key={tag} className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                            #{tag}
                          </span>
                        ))}
                      </div>

                      <p className="mt-3 flex-1 text-sm text-muted-foreground leading-relaxed">
                        {l.description || 'No description'}
                      </p>

                      {exportsList.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {exportsList.slice(0, 4).map((sym) => (
                            <span key={sym.name} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                              {sym.name}()
                            </span>
                          ))}
                          {exportsList.length > 4 && (
                            <span className="font-mono text-[10px] text-muted-foreground self-center">
                              +{exportsList.length - 4} more
                            </span>
                          )}
                        </div>
                      )}

                      {addr && (
                        <div className="ink mt-4 rounded-xl border border-border px-3.5 py-2.5">
                          <SdevCode code={`use "${addr}@${l.latest_version}"`} className="text-[11px]" />
                        </div>
                      )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        {addr ? (
                          <>
                            <button
                              className={isCached ? 'btn-line !h-9 !px-3.5 !text-xs' : 'btn-ink !h-9 !px-3.5 !text-xs'}
                              disabled={busy}
                              onClick={() => void installEntry(l, false)}
                            >
                              {isCached ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                              {isCached ? 'Re-cache' : 'Install'}
                            </button>
                            <button
                              className="btn-line !h-9 !px-3.5 !text-xs"
                              onClick={() => openInspector(l)}
                            >
                              <Eye className="h-3.5 w-3.5" /> Inspect
                            </button>
                            <button
                              className="btn-line !h-9 !px-3 !text-xs"
                              onClick={() => {
                                void navigator.clipboard.writeText(`use "${addr}@${l.latest_version}"`);
                                toast.success('use line copied');
                              }}
                              aria-label={`Copy use line for ${l.name}`}
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <button className="btn-line !h-9 !px-3.5 !text-xs" onClick={() => openInspector(l)}>
                            <Eye className="h-3.5 w-3.5" /> Inspect code
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="installed" className="mt-6">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5">
              <div>
                <h3 className="font-display text-xl font-bold">Offline library cache</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Cached modules work without internet in the Web IDE, CLI (<code className="font-mono">sdev lib list</code>), and desktop editor.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={downloadOffline}
                  disabled={installed.length === 0}
                  className="btn-line !h-9 !px-4 !text-xs disabled:opacity-50"
                >
                  <HardDriveDownload className="h-3.5 w-3.5" /> Export .bundle.json
                </button>
                <label className="btn-ink !h-9 !px-4 !text-xs cursor-pointer">
                  <input
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadOffline(f);
                    }}
                  />
                  <Upload className="h-3.5 w-3.5" /> Load bundle
                </label>
              </div>
            </div>

            {installed.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">Nothing cached on this device yet.</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Install a library from Browse or import an offline <code className="font-mono">.bundle.json</code> file.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {installed.map((b) => (
                  <div key={b.address} className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
                    <div className="min-w-0">
                      <div className="font-mono text-sm font-medium truncate">{b.address}@{b.version}</div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {Object.keys(b.modules).length} module(s) cached locally
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => openCachedInspector(b)}
                        className="btn-line !h-8 !px-3 !text-xs"
                      >
                        <Eye className="h-3.5 w-3.5" /> Inspect
                      </button>
                      <button
                        onClick={() => navigator.clipboard.writeText(`use "${b.address}@${b.version}"`).then(() => toast.success('use line copied'))}
                        className="btn-line !h-8 !px-3 !text-xs"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy use
                      </button>
                      <button
                        onClick={() => { forgetBundle(b.address); setInstalled(cachedLibraries()); }}
                        aria-label={`Remove ${b.address}`}
                        className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="publish" className="mt-6">
            <div className="rounded-2xl border border-border bg-card p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h2 className="font-display text-2xl font-bold">Publish a library &amp; operator bundle</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Share multi-file sdev modules with category tags and optional custom compiler operators.
                  </p>
                </div>
              </div>
              <PublishLibraryForm onPublished={() => void loadBrowse()} />
            </div>
          </TabsContent>
        </Tabs>
      </main>

      {/* Detailed Library Inspector Modal */}
      <Dialog open={!!inspected} onOpenChange={(open) => !open && setInspected(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          {inspected && (() => {
            const addr = inspected.username ? `@${inspected.username}/${inspected.slug}` : inspected.slug;
            const useLine = `use "${addr}@${inspected.latest_version}"`;
            const exportsList = extractExportedSymbols(inspected.modules);
            const fileNames = Object.keys(inspected.modules);
            const activeCode = inspected.modules[inspectedTab] ?? Object.values(inspected.modules)[0] ?? '# (no modules)';

            return (
              <>
                <DialogHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <DialogTitle className="font-display text-2xl">{inspected.name}</DialogTitle>
                    <span className="rounded-full border border-border px-2.5 py-0.5 font-mono text-xs">
                      v{inspected.latest_version}
                    </span>
                    <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] text-primary">
                      {inspected.category}
                    </span>
                  </div>
                  <DialogDescription className="text-sm">
                    <span className="font-mono text-xs text-foreground">{addr}</span>
                    {inspected.description ? ` — ${inspected.description}` : ''}
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-5">
                  {/* Tags & Install command */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="ink rounded-xl border border-border p-3 flex items-center justify-between gap-2">
                      <code className="font-mono text-xs text-[#c8ff2e] truncate">{useLine}</code>
                      <button
                        onClick={() => navigator.clipboard.writeText(useLine).then(() => toast.success('use line copied'))}
                        className="shrink-0 rounded-md bg-foreground/10 px-2.5 py-1 font-mono text-[11px] text-foreground hover:bg-foreground/20"
                      >
                        <Copy className="h-3 w-3 inline mr-1" />Copy
                      </button>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
                      <code className="font-mono text-xs text-muted-foreground truncate">sdev lib add {addr}</code>
                      <button
                        onClick={() => navigator.clipboard.writeText(`sdev lib add ${addr}`).then(() => toast.success('CLI command copied'))}
                        className="shrink-0 rounded-md border border-border bg-background px-2.5 py-1 font-mono text-[11px] hover:text-foreground"
                      >
                        <Copy className="h-3 w-3 inline mr-1" />CLI
                      </button>
                    </div>
                  </div>

                  {inspected.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Tag className="h-3.5 w-3.5 text-muted-foreground" />
                      {inspected.tags.map((t) => (
                        <span key={t} className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Exported Functions */}
                  <div className="rounded-xl border border-border bg-card p-4">
                    <p className="label mb-2.5">Exported Functions ({exportsList.length})</p>
                    {exportsList.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No top-level functions detected in cached modules.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {exportsList.map((sym) => (
                          <span
                            key={sym.name}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 font-mono text-xs"
                          >
                            <Code2 className="h-3 w-3 text-primary" />
                            <span>{sym.name}</span>
                            <span className="text-muted-foreground">({sym.params.join(', ')})</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Attached Compiler Operators */}
                  {inspected.operators.length > 0 && (
                    <div className="rounded-xl border border-foreground/25 bg-[hsl(var(--lime))/0.12] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles className="h-4 w-4 text-primary" />
                          <span className="font-display text-base font-bold">
                            Attached Compiler Operators ({inspected.operators.length})
                          </span>
                        </div>
                        <button
                          onClick={() => enablePackageOperators(inspected)}
                          className="btn-ink !h-8 !px-3.5 !text-xs"
                        >
                          <Blocks className="h-3.5 w-3.5" /> Enable operators in IDE
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {inspected.operators.map((op) => (
                          <div key={op.symbol} className="rounded-lg border border-border bg-background p-2.5 text-xs">
                            <div className="flex items-center gap-2">
                              <code className="rounded bg-[hsl(var(--lime))] px-1.5 py-0.5 font-mono font-semibold text-[hsl(var(--ink))]">
                                {op.symbol}
                              </code>
                              <span className="font-mono text-muted-foreground">
                                {op.fixity} · prec {op.precedence} → <strong className="text-foreground">{op.fn}</strong>
                              </span>
                            </div>
                            {op.about && <p className="mt-1 text-muted-foreground">{op.about}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Module Code Viewer */}
                  <div className="ink overflow-hidden rounded-xl border border-border">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {fileNames.map((fn) => (
                          <button
                            key={fn}
                            onClick={() => setInspectedTab(fn)}
                            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-mono text-xs transition-colors ${
                              inspectedTab === fn
                                ? 'bg-foreground/15 text-[hsl(var(--lime))]'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <FileCode2 className="h-3 w-3" /> {fn}
                          </button>
                        ))}
                      </div>
                      <button
                        onClick={() => navigator.clipboard.writeText(activeCode).then(() => toast.success('Module source copied'))}
                        className="text-muted-foreground hover:text-foreground"
                        aria-label="Copy module source"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="max-h-72 overflow-auto p-4">
                      <SdevCode code={activeCode} numbered className="text-[12px]" />
                    </div>
                  </div>

                  {/* Quick Test Runner */}
                  <div className="rounded-xl border border-border bg-card p-4 space-y-2.5">
                    <p className="label">Try this package live</p>
                    <Textarea
                      value={inspectorSnippet}
                      onChange={(e) => setInspectorSnippet(e.target.value)}
                      rows={3}
                      className="font-mono text-xs bg-background"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => void runInspectorTest()}
                        disabled={inspectorRunning}
                        className="btn-ink !h-9 !px-4 !text-xs"
                      >
                        {inspectorRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        Run snippet
                      </button>
                      <button
                        onClick={() => {
                          void installEntry(inspected, inspected.operators.length > 0);
                          openInIde(`${useLine}\n\n${inspectorSnippet.replace(/^#!sdev v2\s*\n?/, '')}`, inspected.slug, navigate);
                        }}
                        className="btn-line !h-9 !px-4 !text-xs"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open in Web IDE
                      </button>
                    </div>
                    {inspectorRes && (
                      <div className="rounded-lg border border-border bg-background p-3 font-mono text-xs leading-5">
                        <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
                          <span className="inline-flex items-center gap-1"><TerminalSquare className="h-3 w-3" /> {editionLabel(inspectorRes.edition)}</span>
                          <span>{inspectorRes.ms.toFixed(1)} ms</span>
                        </div>
                        {inspectorRes.lines.map((l, i) => <p key={i}>› {l}</p>)}
                        {inspectorRes.error && <p className="text-destructive">{inspectorRes.error}</p>}
                      </div>
                    )}
                  </div>
                </div>

                <DialogFooter className="gap-2 sm:gap-2">
                  <button onClick={() => setInspected(null)} className="btn-line !h-10">Close</button>
                  {inspected.username && (
                    <button
                      onClick={() => void installEntry(inspected, inspected.operators.length > 0)}
                      className="btn-ink !h-10"
                    >
                      <Download className="h-4 w-4" />
                      {inspected.operators.length > 0 ? 'Install + Enable Ops' : 'Install & Cache'}
                    </button>
                  )}
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Improved Publish Package Dialog */}
      <Dialog open={publishDialogOpen} onOpenChange={setPublishDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Publish a @user/lib package</DialogTitle>
            <DialogDescription>
              Release modular sdev code with category metadata, tags, and optional compiler operators attached in the manifest.
            </DialogDescription>
          </DialogHeader>
          <PublishLibraryForm
            onPublished={() => void loadBrowse()}
            onSuccessClose={() => setPublishDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <SiteFooter />
    </div>
  );
}
