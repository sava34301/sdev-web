import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Copy, Download, BookOpen, Puzzle, Library, ExternalLink, Play, Loader2, Sparkles, Cpu } from 'lucide-react';
import { toast } from 'sonner';
import { SEO } from '@/components/SEO';
import { SdevChatbot } from '@/components/SdevChatbot';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { HeroFrame } from '@/components/home/HeroFrame';
import { LivePlayground } from '@/components/home/LivePlayground';
import { PrismV2Showcase } from '@/components/home/PrismV2Showcase';
import { SyntaxFreeLab } from '@/components/home/SyntaxFreeLab';
import { DialectMap } from '@/components/home/DialectMap';
import { SdevCode } from '@/components/home/SdevCode';
import { openInIde, runSdevAsync, type RunResult } from '@/components/home/engine';
import { useSitePreferences } from '@/contexts/SitePreferencesContext';
import { KEYWORD_TABLES } from '@/lang/tools/translator';
import { useReveal } from '@/hooks/useReveal';
import releaseInfo from '../../release.json';

const INSTALL = 'npm i -g sdev-lang';

const FORGES = Object.entries(KEYWORD_TABLES).map(([lang, t]) => [lang, Object.keys(t).find((k) => t[k] === 'forge') ?? 'forge']);

const MODES = [
  {
    id: 'v2',
    label: 'Prism v2 (#!sdev v2)',
    tag: 'Recommended Default',
    summary: 'Start here. Clean, indentation-friendly plain English compiled by the self-hosted sdev compiler to WebAssembly and zero-libc native binaries.',
    code: `#!sdev v2\nto factorial with n\n  if n <= 1\n    return 1\n  end\n  return n * factorial(n - 1)\nend\n\nsay "10! = " + str(factorial(10))`,
    note: 'Default standard for new projects — compiles directly through lexer.sdev → parser.sdev → codegen.sdev.',
    href: '/v2',
    cta: 'Explore Prism v2 →',
    runnable: true,
  },
  {
    id: 'no-syntax',
    label: 'No-Syntax (Understander)',
    tag: 'Syntax-Free Edition',
    summary: 'No header, no fixed grammar. Write in everyday English, Python/JS muscle memory, or sketchy unclosed blocks — understander.sdev turns intent into canonical sdev.',
    code: `// No header needed — write the way you think\nlet temps = [19, 25, 31, 28, 17]\nset warm_days to 0\n\nfor t in temps:\n  if t > 23:\n    warm_days = warm_days + 1\n\nshow "Warm days: " + str(warm_days) + " of " + str(len(temps))`,
    note: 'Runs lang/agent/understander.sdev + u8 local memory first, with optional private WebGPU / Ollama brain (0 cloud credits).',
    href: '/syntax-free',
    cta: 'Explore No-Syntax →',
    runnable: true,
  },
  {
    id: 'ai-dialect',
    label: 'sdev:ai (!#ai)',
    tag: 'Compact · Low-Token',
    summary: 'Single-character statement prefixes and explicit { } blocks designed for LLMs, code generation, and rapid terse typing (~45% fewer tokens).',
    code: `!#ai\nk LIMIT = 6\nf square(n) {\n  r n * n\n}\n\nv out = []\nv i = 1\nw i <= LIMIT {\n  out = out + [square(i)]\n  i += 1\n}\np("Squares: " + str(out))`,
    note: 'Translated deterministically by lang/agent/ai-dialect.sdev inside begin() — reversible anytime in the IDE.',
    href: '/syntax-free#sdev-ai',
    cta: 'sdev:ai reference →',
    runnable: true,
  },
  {
    id: 'dialect',
    label: 'Personal Dialect (#!dialect)',
    tag: 'Custom · Deterministic',
    summary: 'Define your own keywords, block style, and operators in a pure .dialect.sdev file. Translates deterministically straight to Prism v2.',
    code: `#!dialect @team/minimal\nfn clamp(x, lo, hi) {\n  when x < lo { ret lo }\n  when x > hi { ret hi }\n  ret x\n}\n\nprint(clamp(142, 0, 100))`,
    note: 'Bypasses AI completely — your syntax rules compile deterministically straight into the v2 compiler in IDE and CLI.',
    href: '/dialects',
    cta: 'Open Dialect Studio →',
    runnable: false,
  },
  {
    id: 'v1',
    label: 'Classic v1',
    tag: 'Batteries-Included',
    summary: 'Expressive syntax with |> pipes, lambdas, classes, 2D canvas, GIS maps, and HTML web generation built in.',
    code: `conjure greet(who) ::\n  yield "Hello, " + who + "!"\n;;\n\nforge guests be ["Ada", "Linus", "Grace"]\n  |> each(name -> greet(name))\n  |> weave(" · ")\n\nspeak(guests)`,
    note: 'Reaches the compiler byte-identical via asWritten() in browser interpreter, bytecode VM, CLI, and Python parity runtime.',
    href: '/docs/reference',
    cta: 'Read v1 reference →',
    runnable: true,
  },
] as const;

const TARGETS = [
  { t: 'Browser', how: 'WebAssembly seed VM, instant start', file: 'sdev-seed.wasm', href: '/downloads/sdev-seed.wasm' },
  { t: 'Native x86-64', how: 'Zero-host ELF & Windows PE binaries, no libc', file: 'runtime.s', href: '/downloads/runtime.s' },
  { t: 'Command line', how: 'Run, test, build and publish from a terminal', file: 'sdev.mjs', href: '/downloads/sdev.mjs' },
  { t: 'VS Code', how: 'Syntax, diagnostics, run and native build', file: 'sdev-language.vsix', href: '/downloads/sdev-language.vsix' },
  { t: 'Web IDE', how: 'Files, time-travel debugger, canvas & local AI', file: 'sdev.codes/ide', href: '/ide' },
  { t: 'Hardware boards', how: 'Arduino & ESP32 firmware alongside sdev', file: 'board "<id>"', href: '/docs/hardware' },
];

const STAGES = [
  ['stage 0', 'sdev-seed.wasm', 'the seed VM, ~1,700 lines of auditable WebAssembly Text'],
  ['stage 1', 'sdev build compiler.sdev', 'the compiler compiles its own lexer, parser & codegen'],
  ['stage 2', './stage1 compiler.sdev', 'the resulting binary compiles the compiler source again'],
  ['verify', 'cmp stage1 stage2', 'identical — every byte, gated on every release'],
];

const Section = ({ n, title, kicker, children, id }: { n: string; title: React.ReactNode; kicker: string; children: React.ReactNode; id?: string }) => (
  <section id={id} className="wrap py-24 sm:py-32">
    <div className="rv grid gap-6 border-t border-foreground/20 pt-6 md:grid-cols-12">
      <p className="label md:col-span-3">§{n} — {kicker}</p>
      <h2 className="md:col-span-9 font-display text-4xl font-bold leading-[1.02] sm:text-5xl lg:text-6xl">{title}</h2>
    </div>
    <div className="mt-14">{children}</div>
  </section>
);

const Index = () => {
  const navigate = useNavigate();
  const { t } = useSitePreferences();
  const heroRef = useRef<HTMLElement>(null);
  const [modeId, setModeId] = useState<(typeof MODES)[number]['id']>('v2');
  const activeMode = MODES.find((m) => m.id === modeId) ?? MODES[0];
  const [modeRes, setModeRes] = useState<RunResult | null>(null);
  const [modeBusy, setModeBusy] = useState(false);
  useReveal();

  const specs = [
    [t('home.spec.runtimes.k'), '2', t('home.spec.runtimes.d')],
    [t('home.spec.languages.k'), '26', t('home.spec.languages.d')],
    [t('home.spec.checks.k'), '87', t('home.spec.checks.d')],
    [t('home.spec.deps.k'), '0', t('home.spec.deps.d')],
  ] as const;

  const runEditionSample = async () => {
    if (!activeMode.runnable) return;
    setModeBusy(true);
    try {
      setModeRes(await runSdevAsync(activeMode.code));
    } finally {
      setModeBusy(false);
    }
  };

  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const flat = window.matchMedia('(max-width: 767px), (prefers-reduced-motion: reduce)').matches;
    if (flat) { el.style.setProperty('--hero-p', '1'); return; }
    let frame = 0;
    const update = () => {
      const p = Math.min(Math.max(window.scrollY / (window.innerHeight * 0.55), 0), 1);
      el.style.setProperty('--hero-p', p.toFixed(3));
    };
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, []);

  const copyInstall = () => navigator.clipboard.writeText(INSTALL).then(() => toast.success(t('home.copyInstallSuccess')));

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="home-page">
      <SEO title={t('home.seoTitle')} description={t('home.seoDesc')} path="/" />
      <SiteNav />

      <main>
        <section ref={heroRef} data-testid="home-hero" className="relative overflow-hidden">
          <div className="wrap pt-10 sm:pt-14">
            <div className="flex items-center justify-between border-b border-foreground/15 pb-4 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
              <span>{t('home.topBarLeft', { version: releaseInfo.version })}</span>
              <span className="hidden sm:inline">{t('home.topBarRight')}</span>
            </div>
            <div className="grid gap-10 pt-12 lg:grid-cols-12 lg:pt-16">
              <div className="lg:col-span-8">
                <h1 data-testid="home-hero-title" className="font-display font-extrabold leading-[0.92] tracking-[-0.045em] text-[15vw] sm:text-7xl lg:text-[6.6rem] xl:text-[7.4rem]">
                  <span className="mask-line"><span>{t('home.heroLine1')}</span></span>
                  <span className="mask-line"><span style={{ ['--d' as string]: '110ms' }}>{t('home.heroLine2')}</span></span>
                  <span className="mask-line"><span style={{ ['--d' as string]: '220ms' }}><span className="serif-i text-primary">{t('home.heroLine3')}</span><span className="ml-3 inline-block h-[0.62em] w-[0.36em] translate-y-[0.02em] bg-[hsl(var(--lime))] align-baseline animate-pulse" /></span></span>
                </h1>
                <p className="rv mt-8 max-w-xl text-lg leading-relaxed text-muted-foreground" style={{ ['--d' as string]: '300ms' }}>
                  {t('home.heroLead')}
                </p>
                <div className="rv mt-9 flex flex-wrap items-center gap-3" style={{ ['--d' as string]: '380ms' }}>
                  <Link to="/ide" data-testid="hero-open-ide" className="btn-ink">{t('home.heroOpenIde')} <ArrowRight className="h-4 w-4" /></Link>
                  <a href="#try" data-testid="hero-try" className="btn-line">{t('home.heroTry')}</a>
                  <button data-testid="hero-copy-install" onClick={copyInstall} className="group ml-1 inline-flex items-center gap-2 font-mono text-sm text-muted-foreground hover:text-foreground">
                    <span className="text-primary">$</span>{INSTALL}<Copy className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100" />
                  </button>
                </div>
              </div>
              <dl className="rv lg:col-span-4 lg:pt-4" data-testid="hero-specs" style={{ ['--d' as string]: '200ms' }}>
                {specs.map(([k, v, d]) => (
                  <div key={k} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 border-b border-foreground/15 py-4 first:border-t">
                    <dt className="text-sm font-medium">{k}<span className="block text-xs font-normal text-muted-foreground">{d}</span></dt>
                    <dd className="font-display text-4xl font-bold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
          <div className="wrap mt-16 pb-20 sm:mt-20"><HeroFrame /></div>
        </section>

        <div className="ink overflow-hidden border-y border-border py-5" data-testid="home-ticker" aria-hidden="true">
          <div className="ticker">
            {[...FORGES, ...FORGES].map(([lang, word], i) => (
              <span key={i} className="flex items-baseline gap-3 px-7 whitespace-nowrap">
                <span className="font-display text-3xl font-bold sm:text-4xl">{word}</span>
                <span className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">{lang}</span>
                <span className="ml-7 text-[hsl(var(--lime))]">/</span>
              </span>
            ))}
          </div>
        </div>

        <section className="wrap pt-16 sm:pt-20" data-testid="home-paths">
          <div className="rv grid gap-4 md:grid-cols-2">
            <div className="flex flex-col rounded-2xl border border-border bg-card p-7 sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-primary">{t('home.pathA.kicker')}</span>
                <span className="rounded-full bg-[hsl(var(--lime)/0.35)] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-foreground dark:border dark:border-[hsl(var(--lime)/0.35)] dark:bg-[hsl(var(--lime)/0.16)] dark:text-[hsl(var(--lime))]">{t('home.pathA.badge')}</span>
              </div>
              <h2 className="mt-4 font-display text-3xl font-bold leading-tight">{t('home.pathA.title')}</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                {t('home.pathA.descPrefix')} <strong>Prism v2</strong> {t('home.pathA.descDefault')} (<code className="font-mono text-xs text-foreground">изкова</code>, <code className="font-mono text-xs text-foreground">кажи</code>, <code className="font-mono text-xs text-foreground">цикъл</code>). {t('home.pathA.descSuffix')}
              </p>
              <div className="mt-auto flex flex-wrap gap-2.5 pt-6">
                <Link to="/ide" className="btn-ink text-xs">{t('home.pathA.ctaPrimary')} <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link to="/v2" className="btn-line text-xs">{t('home.pathA.ctaV2')}</Link>
                <Link to="/syntax-free" className="btn-line text-xs">{t('home.pathA.ctaNoSyntax')}</Link>
              </div>
            </div>

            <div className="ink flex flex-col rounded-2xl border border-border p-7 sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[hsl(var(--lime))]">{t('home.pathB.kicker')}</span>
                <span className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{t('home.pathB.badge')}</span>
              </div>
              <h2 className="mt-4 font-display text-3xl font-bold leading-tight">{t('home.pathB.title')}</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                {t('home.pathB.desc')}
              </p>
              <div className="mt-auto flex flex-wrap gap-2.5 pt-6">
                <a href="#under-the-hood" className="inline-flex items-center gap-1.5 rounded-full bg-[hsl(var(--lime))] px-4 py-2 text-xs font-semibold text-[hsl(var(--ink))]">{t('home.pathB.ctaPrimary')} <ArrowRight className="h-3.5 w-3.5" /></a>
                <Link to="/docs/internals?track=systems" className="btn-line text-xs">{t('home.pathB.ctaInternals')}</Link>
                <Link to="/docs/self-hosting-design-guide" className="btn-line text-xs">{t('home.pathB.ctaMonograph')}</Link>
              </div>
            </div>
          </div>
        </section>

        <Section id="try" n="01" kicker={t('home.s01.kicker')} title={<>{t('home.s01.titleLead')} <span className="serif-i font-normal text-primary">{t('home.s01.titleAccent')}</span></>}>
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="rv lg:col-span-3 space-y-4 text-muted-foreground">
              <p>{t('home.s01.p1')}</p>
              <p className="text-sm">{t('home.s01.p2')}</p>
              <div className="flex flex-col gap-1.5 pt-1">
                <Link to="/v2" className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline">{t('home.s01.link1')}</Link>
                <Link to="/syntax-free" className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline">{t('home.s01.link2')}</Link>
                <Link to="/docs/oce" className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground hover:text-primary hover:underline">{t('home.s01.link3')}</Link>
              </div>
            </div>
            <div className="rv lg:col-span-9" style={{ ['--d' as string]: '120ms' }}><LivePlayground /></div>
          </div>
        </Section>

        <Section n="02" kicker={t('home.s02.kicker')} title={<>{t('home.s02.titleLead')} <span className="serif-i font-normal text-primary">{t('home.s02.titleAccent')}</span></>}>
          <div className="rv grid gap-px overflow-hidden rounded-2xl border border-border bg-border lg:grid-cols-12" data-testid="home-editions">
            <div className="bg-card p-4 sm:p-6 lg:col-span-5 flex flex-col gap-2">
              {MODES.map((m) => {
                const active = m.id === activeMode.id;
                return (
                  <button
                    key={m.id}
                    data-testid={`edition-tab-${m.id}`}
                    onClick={() => { setModeId(m.id); setModeRes(null); }}
                    className={`rounded-xl border p-4 text-left transition-colors ${active ? 'border-foreground bg-foreground text-background dark:border-[hsl(var(--lime)/0.55)] dark:bg-[hsl(var(--ink))] dark:text-foreground' : 'border-border bg-background/50 hover:border-foreground/40'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-lg font-bold">{m.label}</span>
                      <span className={`font-mono text-[10px] uppercase tracking-wider ${active ? 'text-[hsl(var(--lime))]' : 'text-muted-foreground'}`}>{m.tag}</span>
                    </div>
                    <p className={`mt-1.5 text-xs leading-relaxed ${active ? 'text-background/80 dark:text-foreground/80' : 'text-muted-foreground'}`}>{m.summary}</p>
                  </button>
                );
              })}
            </div>
            <div className="ink p-6 sm:p-8 lg:col-span-7 flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <span className="font-mono text-xs text-muted-foreground">{activeMode.label}</span>
                  <div className="flex items-center gap-2">
                    {activeMode.runnable && (
                      <button
                        data-testid="edition-run"
                        onClick={runEditionSample}
                        disabled={modeBusy}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[hsl(var(--lime))] px-3 py-1 font-mono text-[11px] font-semibold text-[hsl(var(--ink))] transition-transform active:scale-95 disabled:opacity-60"
                      >
                        {modeBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} {t('home.s02.run')}
                      </button>
                    )}
                    <button
                      data-testid="edition-open-ide"
                      onClick={() => openInIde(activeMode.code, activeMode.id, navigate)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1 font-mono text-[11px] text-foreground hover:bg-foreground/10"
                    >
                      <ExternalLink className="h-3 w-3" /> {t('home.s02.openIde')}
                    </button>
                  </div>
                </div>
                <SdevCode code={activeMode.code} numbered className="py-5" />
                {modeRes && (
                  <div className="mb-4 rounded-xl border border-border bg-background/50 p-3.5 font-mono text-xs leading-5">
                    {modeRes.lines.map((l, i) => <p key={i} className="text-foreground">› {l}</p>)}
                    {modeRes.error && <p className="text-[#ff8a7a]">{modeRes.error}</p>}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 font-mono text-xs">
                <span className="text-muted-foreground">{activeMode.note}</span>
                <Link to={activeMode.href} className="text-[hsl(var(--lime))] hover:underline shrink-0">{activeMode.cta}</Link>
              </div>
            </div>
          </div>
        </Section>

        <Section id="prism-v2" n="03" kicker={t('home.s03.kicker')} title={<>{t('home.s03.titleLead')} <span className="serif-i font-normal text-primary">{t('home.s03.titleAccent')}</span></>}>
          <p className="rv -mt-6 mb-10 max-w-2xl text-muted-foreground">
            {t('home.s03.desc')}
          </p>
          <div className="rv"><PrismV2Showcase /></div>
        </Section>

        <Section id="no-syntax" n="04" kicker={t('home.s04.kicker')} title={<>{t('home.s04.titleLead')} <span className="serif-i font-normal text-primary">{t('home.s04.titleAccent')}</span></>}>
          <p className="rv -mt-6 mb-10 max-w-2xl text-muted-foreground">
            {t('home.s04.desc')}
          </p>
          <div className="rv"><SyntaxFreeLab /></div>
        </Section>

        <Section id="dialects" n="05" kicker={t('home.s05.kicker')} title={<>{t('home.s05.titleLead')} <span className="serif-i font-normal text-primary">{t('home.s05.titleAccent')}</span> {t('home.s05.titleEnd')}</>}>
          <p className="rv -mt-6 mb-10 max-w-2xl text-muted-foreground">{t('home.s05.desc')}</p>
          <div className="rv"><DialectMap /></div>
        </Section>

        <section id="under-the-hood" className="ink dark:border-y dark:border-border" data-testid="home-selfhost">
          <div className="wrap grid gap-14 py-24 sm:py-32 lg:grid-cols-12">
            <div className="rv lg:col-span-5">
              <p className="label">§06 — {t('home.s06.kicker')}</p>
              <h2 className="mt-6 font-display text-4xl font-bold leading-[1.02] sm:text-5xl lg:text-6xl">{t('home.s06.titleLead')} <span className="serif-i font-normal text-[hsl(var(--lime))]">{t('home.s06.titleAccent')}</span></h2>
              <p className="mt-6 max-w-md text-muted-foreground">{t('home.s06.desc')}</p>
              <div className="mt-10 grid grid-cols-[repeat(29,minmax(0,1fr))] gap-[3px]" aria-hidden="true">
                {Array.from({ length: 87 }).map((_, i) => <span key={i} className="rv aspect-square rounded-[2px] bg-[hsl(var(--lime))]" style={{ ['--d' as string]: `${i * 12}ms` }} />)}
              </div>
              <div className="mt-4 flex items-center justify-between">
                <p className="font-mono text-xs text-muted-foreground">{t('home.s06.passed')}</p>
                <Link to="/docs/self-hosting-design-guide" className="font-mono text-xs text-[hsl(var(--lime))] hover:underline">{t('home.s06.monograph')}</Link>
              </div>
            </div>
            <ol className="lg:col-span-7 lg:pl-8">
              {STAGES.map(([k, cmd, d], i) => (
                <li key={k} className="rv grid grid-cols-[5.5rem_1fr] gap-4 border-t border-border py-6 last:border-b" style={{ ['--d' as string]: `${i * 90}ms` }}>
                  <span className={`font-mono text-xs uppercase tracking-widest ${i === 3 ? 'text-[hsl(var(--lime))]' : 'text-muted-foreground'}`}>{k}</span>
                  <span>
                    <code className="font-mono text-base sm:text-lg">{cmd}</code>
                    <span className="mt-1 block text-sm text-muted-foreground">{d}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <Section n="07" kicker={t('home.s07.kicker')} title={<>{t('home.s07.titleLead')} <span className="serif-i font-normal text-primary">{t('home.s07.titleAccent')}</span></>}>
          <div className="rv overflow-hidden rounded-2xl border border-border bg-card" data-testid="home-targets">
            {TARGETS.map((target, i) => {
              const inner = (
                <>
                  <span className="font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
                  <span className="font-display text-xl font-bold sm:text-2xl">{target.t}</span>
                  <span className="hidden text-sm text-muted-foreground md:block">{target.how}</span>
                  <span className="hidden font-mono text-xs text-muted-foreground sm:block">{target.file}</span>
                  <ArrowUpRight className="h-4 w-4 justify-self-end transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </>
              );
              const cls = 'group grid grid-cols-[2.5rem_1fr_auto] items-center gap-4 border-b border-border px-5 py-5 last:border-b-0 transition-colors hover:bg-[hsl(var(--lime)/0.25)] dark:hover:bg-[hsl(var(--lime)/0.12)] sm:grid-cols-[2.5rem_1fr_auto_auto] md:grid-cols-[2.5rem_1.1fr_1.6fr_1fr_auto] sm:px-8';
              return target.href.startsWith('/downloads') ? <a key={target.t} href={target.href} download data-testid={`target-${i}`} className={cls}>{inner}</a> : <Link key={target.t} to={target.href} data-testid={`target-${i}`} className={cls}>{inner}</Link>;
            })}
          </div>
        </Section>

        <Section n="08" kicker={t('home.s08.kicker')} title={<>{t('home.s08.titleLead')} <span className="serif-i font-normal text-primary">{t('home.s08.titleAccent')}</span></>}>
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { icon: Cpu, title: t('home.s08.card0.title'), desc: t('home.s08.card0.desc'), href: '/v2', cta: t('home.s08.card0.cta') },
              { icon: Sparkles, title: t('home.s08.card1.title'), desc: t('home.s08.card1.desc'), href: '/syntax-free', cta: t('home.s08.card1.cta') },
              { icon: Puzzle, title: t('home.s08.card2.title'), desc: t('home.s08.card2.desc'), href: '/dialects', cta: t('home.s08.card2.cta') },
            ].map((c, i) => {
              const body = (
                <div className="flex h-full min-h-[240px] flex-col rounded-2xl border border-border bg-card p-7 transition-[border-color,transform] duration-300 hover:-translate-y-1 hover:border-foreground/40">
                  <c.icon className="h-6 w-6 text-primary" />
                  <h3 className="mt-10 font-display text-2xl font-bold">{c.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{c.desc}</p>
                  <span className="mt-auto pt-6 inline-flex items-center gap-1.5 text-sm font-medium">{c.cta} <ArrowRight className="h-4 w-4" /></span>
                </div>
              );
              return (
                <div key={c.href} className="rv" style={{ ['--d' as string]: `${i * 90}ms` }}>
                  <Link to={c.href} data-testid={`learn-${i}`} className="block h-full">{body}</Link>
                </div>
              );
            })}
          </div>
          <div className="rv mt-4 flex flex-wrap gap-3 text-sm">
            <a href="/sdev-book-en.pdf" className="btn-line"><BookOpen className="h-4 w-4" /> {t('home.s08.bookPdf')}</a>
            <Link to="/docs" className="btn-line"><Download className="h-4 w-4" /> {t('home.s08.docs')}</Link>
            <Link to="/libraries" className="btn-line"><Library className="h-4 w-4" /> {t('home.s08.libraries')}</Link>
            <Link to="/extensions" className="btn-line"><Puzzle className="h-4 w-4" /> {t('home.s08.extensions')}</Link>
            <Link to="/explore" className="btn-line">{t('home.s08.community')} <ArrowUpRight className="h-4 w-4" /></Link>
            <Link to="/docs/self-hosting-design-guide" className="btn-line">{t('home.s08.selfHost')} <ArrowUpRight className="h-4 w-4" /></Link>
          </div>
        </Section>

        <section className="wrap pb-24 sm:pb-32">
          <div className="ink rv relative overflow-hidden rounded-3xl border border-border px-6 py-16 sm:px-14 sm:py-24" data-testid="home-cta">
            <div className="dots absolute inset-0 opacity-60" aria-hidden="true" />
            <div className="relative grid gap-10 lg:grid-cols-12 lg:items-end">
              <h2 className="lg:col-span-8 font-display text-5xl font-extrabold leading-[0.95] sm:text-6xl lg:text-7xl">{t('home.cta.titlePre')} <span className="serif-i font-normal text-[hsl(var(--lime))]">{t('home.cta.titleAccent')}</span> {t('home.cta.titlePost')}</h2>
              <div className="lg:col-span-4 flex flex-wrap gap-3 lg:justify-end">
                <Link to="/ide" data-testid="cta-open-ide" className="btn-lime">{t('home.cta.openIde')} <ArrowRight className="h-4 w-4" /></Link>
                <Link to="/docs" data-testid="cta-docs" className="btn-line !border-foreground/30">{t('home.cta.docs')}</Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
      <SdevChatbot onInsertCode={(c) => openInIde(c, 'assistant', navigate)} />
    </div>
  );
};

export default Index;
