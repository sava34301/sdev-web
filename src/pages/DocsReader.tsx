import { Children, createContext, isValidElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft, ArrowRight, ArrowUpRight, Copy, Download, ExternalLink, ListChecks, Loader2, Play, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Bookmark, Sparkles } from 'lucide-react';
import { useLearningBookmarks } from '@/components/site/SiteTools';
import { openAssistant } from '@/lib/site-tools';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { CanvasPanel } from '@/components/CanvasPanel';
import { WebPreviewPanel } from '@/components/ide/WebPreviewPanel';
import { SdevCode } from '@/components/home/SdevCode';
import { openInIde, runSdevAsync, editionLabel, type RunResult } from '@/components/home/engine';
import { slugify } from '@/lib/utils';
import { BookSession, bookCells, cellKey, type BookCell, type BookCellRun } from '@/lang/tools/book';
import { CATEGORIES, SOURCES, normalizeRelPath, resolveSourceId } from './Docs';

interface Heading { id: string; text: string; level: number }

const clean = (t: string) => t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`*_]/g, '').trim();

function headingsOf(md: string): Heading[] {
  const out: Heading[] = [];
  let fence = false;
  for (const line of md.split('\n')) {
    if (line.trim().startsWith('```')) { fence = !fence; continue; }
    if (fence) continue;
    const m = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) out.push({ id: slugify(clean(m[2])), text: clean(m[2]), level: m[1].length });
  }
  return out;
}

const textOf = (node: ReactNode): string =>
  Children.toArray(node).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : isValidElement(c) ? textOf((c.props as { children?: ReactNode }).children) : '')).join('');

const PDFS: Record<string, string> = { 'book-en': '/sdev-book-en.pdf', 'book-bg': '/sdev-book-bg.pdf' };

/**
 * The page as a notebook: every sdev cell runs alone first and, when a name is
 * missing, after the earlier cells that worked (`src/lang/tools/book.ts` — the
 * same rule `npm run test:docs-cells` gates).
 */
interface DocsBook {
  cellFor(code: string): BookCell | undefined;
  run(index: number): Promise<void>;
  results: Record<number, BookCellRun<RunResult>>;
  running: ReadonlySet<number>;
}
const DocsBookContext = createContext<DocsBook | null>(null);

const runForBook = async (code: string) => {
  const r = await runSdevAsync(code);
  return { success: !r.error, output: r.lines, error: r.error ?? null, result: r, source: r.understoodSource };
};

/** A book run shown as a RunResult: only this cell's own output and drawing. */
function ownResult(run: BookCellRun<RunResult>): RunResult {
  const base: RunResult = run.result ?? { lines: [], commands: [], ms: 0, error: run.error ?? undefined };
  if (!run.usedContext) return base;
  return { ...base, lines: run.output, commands: base.commands.slice(run.contextResult?.commands.length ?? 0) };
}

function CodeBlock({ lang, code }: { lang?: string; code: string }) {
  const navigate = useNavigate();
  const book = useContext(DocsBookContext);
  const cell = book?.cellFor(code);
  const [ownRes, setRes] = useState<RunResult | null>(null);
  const [ownBusy, setBusy] = useState(false);
  const bookRun = cell ? book?.results[cell.index] : undefined;
  const res = bookRun ? ownResult(bookRun) : ownRes;
  const busy = cell && book ? book.running.has(cell.index) : ownBusy;
  const isCortex = lang === 'cortex' || code.trimStart().startsWith('#!sdev cortex');
  const isSdev = !lang || lang === 'sdev' || lang === 'sd' || isCortex;
  const runnableCode = isCortex && !code.trimStart().startsWith('#!sdev cortex') ? `#!sdev cortex\n\n${code}` : code;
  const hasPhase2Cortex = isCortex && /\b(import\s+std\.|model\s+\w+\s*=|prompt\s+\w+|agent\s+\w+|dataset\s+\w+|eval\s+\w+|net\s+\w+|train\s+\w+)/.test(code);
  const canRunInline = cell ? Boolean(cell.kind) : (
    isSdev &&
    !hasPhase2Cortex &&
    (!isCortex || /\bfn\s+main\s*\(/.test(code)) &&
    !code.trimStart().startsWith('#!dialect') &&
    !/\bboard\s+(?:"|'|\w+\s*(?:::|:|\{))/.test(code));

  const handleRun = async () => {
    if (cell && book) return book.run(cell.index);
    setBusy(true);
    try {
      setRes(await runSdevAsync(runnableCode));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ink not-prose my-7 overflow-hidden rounded-xl border border-border">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <span className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
          {isCortex
            ? 'sdev cortex'
            : code.trimStart().startsWith('#!sdev v2')
              ? 'sdev v2 · prism'
              : code.trimStart().startsWith('!#ai')
                ? 'sdev:ai'
                : (lang || 'sdev')}
          {cell?.skip === 'norun' && <span className="ml-2 normal-case tracking-normal">· illustration</span>}
        </span>
        <div className="flex items-center gap-1">
          {canRunInline && (
            <button
              onClick={handleRun}
              disabled={busy}
              className="inline-flex h-7 items-center gap-1 rounded bg-[hsl(var(--lime))] px-2.5 text-[11px] font-semibold text-[hsl(var(--ink))] transition-transform active:scale-95 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Run
            </button>
          )}
          {isSdev && (
            <button onClick={() => openInIde(runnableCode, isCortex ? 'cortex-example' : 'docs-example', navigate)} className="inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] text-muted-foreground hover:bg-foreground/10 hover:text-foreground">
              <ExternalLink className="h-3 w-3" /> Open in IDE
            </button>
          )}
          <button onClick={() => navigator.clipboard.writeText(code).then(() => toast.success('Copied'))} aria-label="Copy code" className="grid h-7 w-7 place-items-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground"><Copy className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      {isSdev ? <SdevCode code={code} className="p-4" /> : <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6 text-foreground/90">{code}</pre>}
      {res && (
        <div className="border-t border-border bg-background/60 p-3 font-mono text-xs leading-5" data-testid="docs-cell-output">
          {bookRun?.usedContext && (
            <p className="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground" data-testid="docs-cell-context">
              ran after the earlier cells on this page
            </p>
          )}
          {res.edition && (
            <p className="mb-1.5 text-[10px] uppercase tracking-wider text-[hsl(var(--lime))]">
              {editionLabel(res.edition)} · {res.ms.toFixed(2)} ms
            </p>
          )}
          {res.web?.produced && (
            <div className="mb-2 overflow-hidden rounded-lg border border-border bg-white text-[#13161b]">
              <div className="h-52 [&>*]:h-full"><WebPreviewPanel state={res.web} /></div>
            </div>
          )}
          {res.commands.length > 0 && (
            <div className="mb-2 flex justify-center rounded-lg border border-border bg-[#0e100f] p-2 [&_canvas]:max-w-full [&_canvas]:h-auto">
              <CanvasPanel commands={res.commands} />
            </div>
          )}
          {res.lines.map((l, i) => <p key={i} className="text-foreground">› {l}</p>)}
          {!res.error && res.lines.length === 0 && res.commands.length === 0 && !res.web?.produced && (
            <p className="text-muted-foreground">✓ Ran cleanly</p>
          )}
          {res.error && <p className="text-[#ff8a7a]">{res.error}</p>}
        </div>
      )}
    </div>
  );
}

function useProgress(ref: React.RefObject<HTMLElement>, deps: unknown[]) {
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const calc = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const span = el.offsetHeight - window.innerHeight * 0.6;
      setP(Math.min(Math.max((window.scrollY - top + 120) / Math.max(span, 1), 0), 1));
    };
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(calc); };
    calc();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return p;
}

export default function DocsReader() {
  const { section } = useParams<{ section?: string }>();
  const [params,setParams] = useSearchParams();
  const { bookmarks,toggleBookmark } = useLearningBookmarks();
  const navigate = useNavigate();
  const sourceId = resolveSourceId(section || params.get('doc'));
  const source = SOURCES.find((s) => s.id === sourceId) ?? SOURCES[1];
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const docFilter = params.get('q') ?? '';
  const track = params.get('track');
  const trackFilter = track === 'learn' || track === 'systems' ? track : 'all';
  const savedOnly = params.get('saved') === '1';
  const changeParam = (key:string,value:string) => setParams(previous=>{const next=new URLSearchParams(previous);value?next.set(key,value):next.delete(key);return next;},{replace:true});
  const setDocFilter = (value:string) => changeParam('q',value);
  const setTrackFilter = (value:string) => changeParam('track',value);

  const [active, setActive] = useState('');
  const articleRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(source.url)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
      .then((t) => { if (!cancelled) { setContent(t); setLoading(false); window.scrollTo({ top: 0 }); } })
      .catch(() => { if (!cancelled) { setContent(`# Could not load\n\n\`${source.relPath}\` is unavailable right now.`); setLoading(false); } });
    return () => { cancelled = true; };
  }, [source]);

  const headings = useMemo(() => headingsOf(content), [content]);

  // ── The page as a notebook ──
  const cells = useMemo(() => bookCells(content, { bareIsSdev: true }), [content]);
  const session = useMemo(() => new BookSession<RunResult>(cells, runForBook), [cells]);
  const [results, setResults] = useState<Record<number, BookCellRun<RunResult>>>({});
  const [running, setRunning] = useState<ReadonlySet<number>>(() => new Set());
  const [runAll, setRunAll] = useState<{ done: number; failed: number; total: number } | null>(null);
  useEffect(() => { setResults({}); setRunning(new Set()); setRunAll(null); }, [session]);
  const byKey = useMemo(() => {
    const m = new Map<string, BookCell>();
    for (const c of cells) if (!m.has(cellKey(c.code))) m.set(cellKey(c.code), c);
    return m;
  }, [cells]);
  const runCell = useCallback(async (i: number, fresh: boolean) => {
    setRunning((r) => new Set(r).add(i));
    try {
      const r = await session.runCell(i, fresh);
      setResults((prev) => ({ ...prev, [i]: r }));
      return r;
    } finally {
      setRunning((r) => { const n = new Set(r); n.delete(i); return n; });
    }
  }, [session]);
  const book = useMemo<DocsBook>(() => ({
    cellFor: (code) => byKey.get(cellKey(code)),
    run: async (i) => { await runCell(i, true); },
    results,
    running,
  }), [byKey, runCell, results, running]);
  // "Run all" takes the cells marked ```sdev; unmarked fences (often sample output) keep their own Run button.
  const runnableCells = useMemo(() => cells.filter((c) => c.kind && c.info), [cells]);
  const runWholePage = async () => {
    let done = 0, failed = 0;
    setRunAll({ done, failed, total: runnableCells.length });
    for (const c of runnableCells) {
      await new Promise((r) => setTimeout(r, 0)); // let the page paint between cells
      const r = await runCell(c.index, false);
      done++;
      if (!r.success) failed++;
      setRunAll({ done, failed, total: runnableCells.length });
    }
  };
  const chapterLevel = headings.some((h) => h.level === 2) ? 2 : headings.some((h) => h.level === 3) ? 3 : 1;
  const chapters = useMemo(() => headings.filter((h) => h.level === chapterLevel), [headings, chapterLevel]);
  const shown = useMemo(() => (query ? chapters.filter((c) => c.text.toLowerCase().includes(query.toLowerCase())) : chapters), [chapters, query]);
  const words = content.trim() ? content.trim().split(/\s+/).length : 0;
  const progress = useProgress(articleRef, [content]);
  const activeIndex = Math.max(chapters.findIndex((c) => c.id === active), 0);
  const idx = SOURCES.findIndex((s) => s.id === source.id);
  const prev = SOURCES[idx - 1];
  const next = SOURCES[idx + 1];

  useEffect(() => {
    const root = articleRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-chapter]'));
    let raf = 0;
    const calc = () => {
      let cur = nodes[0]?.id ?? '';
      for (const n of nodes) { if (n.getBoundingClientRect().top < 140) cur = n.id; else break; }
      setActive(cur);
    };
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(calc); };
    calc();
    window.addEventListener('scroll', on, { passive: true });
    return () => { window.removeEventListener('scroll', on); cancelAnimationFrame(raf); };
  }, [content, loading]);

  const go = (id: string) => {
    const el = document.getElementById(id);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 96, behavior: 'smooth' });
  };

  const H = useCallback((level: number) => function Heading({ children }: { children?: ReactNode }) {
    const id = slugify(textOf(children));
    const isChapter = level === chapterLevel;
    if (level === 1) return <h2 id={id} className="doc-h1" data-chapter={isChapter || undefined}>{children}</h2>;
    if (level === 2) return <h2 id={id} className={isChapter ? 'chapter' : ''} data-chapter={isChapter || undefined}>{children}</h2>;
    if (level === 3) return <h3 id={id} data-chapter={isChapter || undefined}>{children}</h3>;
    return <h4 id={id}>{children}</h4>;
  }, [chapterLevel]);

  const markdown = useMemo(() => (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h1: H(1), h2: H(2), h3: H(3), h4: H(4),
        pre: ({ children }) => {
          const child = Children.toArray(children)[0];
          const props = isValidElement(child) ? (child.props as { className?: string; children?: ReactNode }) : {};
          const lang = /language-([\w-]+)/.exec(props.className ?? '')?.[1];
          return <CodeBlock lang={lang} code={textOf(props.children).replace(/\n$/, '')} />;
        },
        table: ({ children }) => <div className="my-7 overflow-x-auto rounded-lg border border-border"><table>{children}</table></div>,
        a: ({ href, children }) => {
          const rel = href ? normalizeRelPath(source.relPath, href) : null;
          const match = rel ? SOURCES.find((s) => s.relPath === rel) : undefined;
          if (match) return <Link to={`/docs/${match.id}`}>{children}</Link>;
          if (href?.startsWith('#')) return <a href={href} onClick={(e) => { e.preventDefault(); go(href.slice(1)); }}>{children}</a>;
          return <a href={href} target={href?.startsWith('http') ? '_blank' : undefined} rel="noreferrer">{children}</a>;
        },
      }}
    >
      {content}
    </ReactMarkdown>
  ), [content, H, source.relPath]);

  const dq = docFilter.trim().toLowerCase();

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="docs-reader">
      <SEO title={`${source.title} — sdev Documentation`} description="The sdev Book and the complete sdev documentation: language, standard library, tooling, compiler internals and more." path={section ? `/docs/${source.id}` : '/docs'} />
      <Helmet>
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: source.title,
          description: 'Complete structured sdev documentation, standard library reference, compiler internals, and the sdev Book.',
          inLanguage: ['en', 'bg'],
          author: { '@type': 'Organization', name: 'sdev' },
          publisher: { '@type': 'Organization', name: 'sdev' },
          url: `https://web.sdev.codes/docs/${source.id}`,
        })}</script>
      </Helmet>
      <SiteNav />
      <div className="fixed inset-x-0 top-16 z-40 h-[3px] bg-foreground/5" aria-hidden="true">
        <div data-testid="docs-progress" className="h-full origin-left bg-primary transition-transform duration-150" style={{ transform: `scaleX(${progress})` }} />
      </div>

      <div className="wrap grid grid-cols-1 gap-10 pb-24 pt-10 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_240px]">
        <aside className="hidden lg:block">
          <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-2" data-lenis-prevent>
            <p className="label mb-3">Library</p>
            <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg border border-border bg-card p-1" role="tablist" aria-label="Documentation track">
              {([
                ['all', 'All'],
                ['learn', 'Everyone'],
                ['systems', 'Systems'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={trackFilter === id}
                  data-testid={`docs-track-${id}`}
                  onClick={() => setTrackFilter(id)}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] transition-colors ${trackFilter === id ? 'bg-foreground text-background font-semibold' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5">
              <Search className="h-3.5 w-3.5 text-muted-foreground" />
              <input
                data-testid="docs-library-filter"
                value={docFilter}
                onChange={(e) => setDocFilter(e.target.value)}
                placeholder="Filter docs…"
                className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
              />
            </label>
            <button onClick={()=>changeParam('saved',savedOnly?'':'1')} aria-pressed={savedOnly} className="mb-4 flex w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs"><Bookmark className="h-3.5 w-3.5"/>{savedOnly?'Show all guides':`Session bookmarks (${bookmarks.length})`}</button>
            {savedOnly && !bookmarks.length && <p className="mb-4 text-xs text-muted-foreground">Bookmark a guide using the button below its title. Bookmarks last for this session.</p>}
            {trackFilter !== 'learn' && (
              <Link
                to="/docs/self-hosting-design-guide"
                className="mb-5 flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-xs font-medium transition-colors hover:border-foreground/40"
              >
                <span>Self-Hosting Compiler Monograph</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-primary" />
              </Link>
            )}
            {CATEGORIES.map((c) => {
              const items = SOURCES.filter(
                (s) =>
                  s.category === c.id && (!savedOnly || bookmarks.includes(s.id)) &&
                  (trackFilter === 'all' || s.track === 'both' || s.track === trackFilter) &&
                  (!dq || s.title.toLowerCase().includes(dq) || s.id.includes(dq)),
              );
              if (!items.length) return null;
              return (
                <div key={c.id} className="mb-5">
                  <p className="mb-1.5 text-xs font-semibold">{c.label}</p>
                  {items.map((s) => (
                    <Link key={s.id} to={`/docs/${s.id}`} data-testid={`docs-source-${s.id}`}
                      className={`flex items-center justify-between gap-1.5 rounded-md border-l-2 px-3 py-1.5 text-[13px] leading-snug transition-colors ${s.id === source.id ? 'border-primary bg-primary/[0.06] text-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                      <span className="truncate">{s.title}</span>
                      {s.badge && <span className="shrink-0 rounded bg-[hsl(var(--lime)/0.4)] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-foreground">{s.badge}</span>}
                    </Link>
                  ))}
                </div>
              );
            })}
          </div>
        </aside>

        <main className="min-w-0">
          <select data-testid="docs-source-select" value={source.id} onChange={(e) => navigate(`/docs/${e.target.value}`)}
            className="mb-8 h-11 w-full rounded-lg border border-border bg-card px-3 text-sm lg:hidden" aria-label="Choose a document">
            {CATEGORIES.map((c) => (
              <optgroup key={c.id} label={c.label}>
                {SOURCES.filter((s) => s.category === c.id).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </optgroup>
            ))}
          </select>

          <header className="mx-auto max-w-[70ch] border-b border-foreground/15 pb-8">
            <p className="label">{CATEGORIES.find((c) => c.id === source.category)?.label} · {Math.max(1, Math.round(words / 230))} min read</p>
            <h1 data-testid="docs-title" className="mt-4 font-display text-4xl font-bold leading-[1.02] sm:text-5xl lg:text-6xl">{source.title}</h1>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-muted-foreground">
              <button onClick={()=>toggleBookmark(source.id)} aria-pressed={bookmarks.includes(source.id)} className="inline-flex items-center gap-1.5 text-primary"><Bookmark className={`h-3.5 w-3.5 ${bookmarks.includes(source.id)?'fill-current':''}`}/>{bookmarks.includes(source.id)?'Bookmarked for this session':'Bookmark for this session'}</button>
              <button onClick={()=>openAssistant(`Help me learn ${source.title}. Give me a short explanation and one SDEV example.`)} className="inline-flex items-center gap-1.5 text-primary"><Sparkles className="h-3.5 w-3.5"/>Ask about this guide</button>
              <span>{chapters.length} chapters</span><span>{words.toLocaleString()} words</span>
              {PDFS[source.id] && <a href={PDFS[source.id]} className="inline-flex items-center gap-1 text-foreground hover:text-primary"><Download className="h-3.5 w-3.5" /> PDF</a>}
              <a href={source.url} download className="inline-flex items-center gap-1 hover:text-foreground"><Download className="h-3.5 w-3.5" /> Markdown</a>
              {runnableCells.length > 0 && (
                <button
                  onClick={runWholePage}
                  disabled={Boolean(runAll && runAll.done < runAll.total)}
                  data-testid="docs-run-all"
                  className="inline-flex items-center gap-1 text-foreground hover:text-primary disabled:opacity-60"
                  title="Run every sdev cell on this page, in order, as a notebook"
                >
                  {runAll && runAll.done < runAll.total ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ListChecks className="h-3.5 w-3.5" />}
                  {runAll
                    ? `${runAll.done}/${runAll.total} cells run${runAll.failed ? ` · ${runAll.failed} failed` : ''}`
                    : `Run all ${runnableCells.length} cells`}
                </button>
              )}
            </div>
          </header>

          <details className="mx-auto mt-6 max-w-[70ch] rounded-lg border border-border bg-card xl:hidden" data-testid="docs-chapters-mobile">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Chapters <span className="text-muted-foreground">· {activeIndex + 1} of {chapters.length}</span></summary>
            <nav className="max-h-72 overflow-y-auto border-t border-border p-2" data-lenis-prevent>
              {chapters.map((c, i) => <button key={c.id + i} onClick={() => go(c.id)} className="block w-full truncate rounded px-2 py-1.5 text-left text-sm text-muted-foreground hover:text-foreground">{c.text}</button>)}
            </nav>
          </details>

          {loading ? (
            <p className="mx-auto mt-16 flex max-w-[70ch] items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
          ) : (
            <article ref={articleRef} className="reader mx-auto mt-10 max-w-[70ch]" data-testid="docs-article">
              <DocsBookContext.Provider value={book}>{markdown}</DocsBookContext.Provider>

              <nav className="not-prose mt-20 grid gap-3 border-t border-foreground/15 pt-8 sm:grid-cols-2">
                {prev ? <Link to={`/docs/${prev.id}`} data-testid="docs-prev" className="rounded-xl border border-border bg-card p-5 transition-colors hover:border-foreground/40"><span className="label inline-flex items-center gap-1"><ArrowLeft className="h-3 w-3" /> Previous</span><span className="mt-2 block font-display text-lg font-bold">{prev.title}</span></Link> : <span />}
                {next && <Link to={`/docs/${next.id}`} data-testid="docs-next" className="rounded-xl border border-border bg-card p-5 text-right transition-colors hover:border-foreground/40"><span className="label inline-flex items-center gap-1">Next <ArrowRight className="h-3 w-3" /></span><span className="mt-2 block font-display text-lg font-bold">{next.title}</span></Link>}
              </nav>
            </article>
          )}
        </main>

        <aside className="hidden xl:block">
          <div className="sticky top-24">
            <div className="flex items-baseline justify-between">
              <p className="label">Chapters</p>
              <span data-testid="docs-chapter-count" className="font-mono text-[11px] text-muted-foreground">{chapters.length ? activeIndex + 1 : 0} / {chapters.length}</span>
            </div>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-foreground/10"><div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${progress * 100}%` }} /></div>
            <label className="mt-4 flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
              <Search className="h-3.5 w-3.5 text-muted-foreground" />
              <input data-testid="docs-chapter-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a chapter" className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
            </label>
            <nav className="mt-3 max-h-[calc(100vh-15rem)] overflow-y-auto pr-1" data-lenis-prevent data-testid="docs-chapter-list">
              {shown.map((c, i) => (
                <button key={c.id + i} onClick={() => go(c.id)}
                  className={`block w-full truncate border-l-2 py-1.5 pl-3 text-left text-[13px] transition-colors ${c.id === active ? 'border-primary text-foreground font-medium' : 'border-foreground/10 text-muted-foreground hover:text-foreground'}`}>
                  {c.text}
                </button>
              ))}
              {shown.length === 0 && <p className="py-2 text-xs text-muted-foreground">No chapters match.</p>}
            </nav>
          </div>
        </aside>
      </div>

      <SiteFooter />
    </div>
  );
}
