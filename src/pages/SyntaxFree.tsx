import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Brain, CheckCircle2, Cpu, ExternalLink, Loader2, Lock, Play, Shield, Sparkles, Wrench } from 'lucide-react';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SyntaxFreeLab } from '@/components/home/SyntaxFreeLab';
import { SdevCode } from '@/components/home/SdevCode';
import { inspectUnderstanding, openInIde, runSdevAsync, type RunResult } from '@/components/home/engine';
import { useReveal } from '@/hooks/useReveal';

const AI_SYNTAX_TABLE: [string, string, string][] = [
  ['v x = 5', 'forge x be 5', 'Create a mutable variable'],
  ['k MAX = 100', 'fixed MAX be 100', 'Create an immutable constant'],
  ['x += 2', 'x be x + (2)', 'Compound update (+=, -=, *=, /=)'],
  ['p(x)', 'speak(x)', 'Print value to output'],
  ['f add(a, b) {', 'conjure add(a, b) ::', 'Declare a function'],
  ['r a + b', 'yield a + b', 'Return from function'],
  ['? x > 3 { … } : { … }', 'ponder x > 3 :: … ;; otherwise :: … ;;', 'If / else-if (:?) / else (:)'],
  ['w i < 10 { … }', 'cycle i < 10 :: … ;;', 'While loop'],
  ['each n in xs { … }', 'iterate n through xs :: … ;;', 'For-each over list'],
  ['c Dog : Animal { … }', 'essence Dog extend Animal :: … ;;', 'Class & inheritance'],
  ['try { … } catch e { … }', 'attempt :: … ;; rescue e :: … ;;', 'Protected error handling'],
  ['==  !=  &&  ||  !', 'equals  differs  also  either  isnt', 'Familiar C/JS operators'],
];

const DIRECTIVES_TABLE: [string, string][] = [
  ['!#agent:auto', 'Default — runs deterministic rules + memory only when unknown syntax or words appear; leaves valid code untouched via asWritten().'],
  ['!#agent:strict', 'Deterministic rules (understander.sdev) and local memory only — never invokes any AI model.'],
  ['!#agent:local', 'Restricts AI fallback strictly to on-device models (WebGPU Micro-Brain / WebLLM in browser, or Ollama / LM Studio).'],
  ['!#agent:online', 'Opts in to cloud escalation for complex plain-English program synthesis requests.'],
  ['!#agent:off', 'Disables the understander completely for this file — compiles the source strictly as written.'],
  ['!#agent:learn:off', 'Runs understanding without saving new word mappings or line rewrites into local memory.'],
];

const SDEV_AGENT_MODULES: [string, string][] = [
  ['lang/agent/understander.sdev', 'Core natural-English and cross-language habits → canonical sdev rule engine.'],
  ['lang/agent/blocks.sdev', 'Indentation-aware closer for unclosed loops, functions, and conditionals.'],
  ['lang/agent/ai-dialect.sdev', 'Deterministic !#ai ↔ canonical sdev bidirectional translator inside begin().'],
  ['lang/agent/parser_eval.sdev', 'Pure-sdev canonical tokenizer, recursive-descent validator, and tree evaluator.'],
  ['lang/agent/math.sdev', 'Plain-words arithmetic solver ("twelve times four plus seven").'],
  ['lang/agent/tasks.sdev', 'Everyday natural-language task patterns (sorting, filtering, reversing, ranges).'],
  ['lang/agent/project.sdev', 'Cross-file workspace symbol indexer for variables, functions, and kinds.'],
  ['lang/agent/memory.sdev', 'AGENT_VERSION (u8) program hashing, learned vocabulary, and dialect promotion.'],
];

export const AI_COMPARISON_CODE = `!#ai
k MAX_SCORE = 100
v raw = [88, 94, 105, 76, 99]
v clean = []

f cap(n) {
  ? n > MAX_SCORE {
    r MAX_SCORE
  }
  r n
}

each s in raw {
  clean = clean + [cap(s)]
}
p("Normalized: " + str(clean))`;

export default function SyntaxFree() {
  const navigate = useNavigate();
  const [aiRes, setAiRes] = useState<RunResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const aiCanonical = inspectUnderstanding(AI_COMPARISON_CODE).canonical;
  useReveal();

  const runAiDemo = async () => {
    setAiBusy(true);
    try {
      setAiRes(await runSdevAsync(AI_COMPARISON_CODE));
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="syntax-free-page">
      <SEO
        title="No-Syntax sdev & sdev:ai — Write Intent, Not Boilerplate"
        description="Explore the syntax-free editions of sdev: the self-hosted Code Understander (understander.sdev), loose hardware firmware reader, local WebGPU brain, and compact sdev:ai (!#ai)."
        path="/syntax-free"
      />
      <SiteNav />

      <main>
        {/* Hero */}
        <section className="wrap pt-12 sm:pt-16 pb-16">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-foreground/15 pb-4 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
            <span>Syntax-Free Editions · understander.sdev &amp; !#ai</span>
            <span>Local Rules + WebGPU Brain · Zero Cloud Credits Required</span>
          </div>

          <div className="grid gap-10 pt-10 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <h1 className="font-display text-5xl font-extrabold leading-[0.94] tracking-[-0.04em] sm:text-6xl lg:text-7xl">
                No fixed syntax. <span className="serif-i font-normal text-primary">Pure intent.</span>
              </h1>
              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
                Alongside <Link to="/v2" className="underline underline-offset-4 hover:text-foreground">Prism v2</Link> and Classic v1, the <strong>Code Understander</strong> is the <strong>syntax-free version of sdev</strong> — not merely an error-fixer, it lets anyone write in everyday English, Python/JS muscle memory, unclosed sketches, or compact <code className="font-mono text-sm text-foreground">!#ai</code>, turning intent into canonical sdev while keeping working code byte-identical (<code className="font-mono text-sm text-foreground">asWritten()</code>).
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/ide" className="btn-ink">
                  Try No-Syntax in IDE <ArrowRight className="h-4 w-4" />
                </Link>
                <a href="#sdev-ai" className="btn-line">
                  <Sparkles className="h-4 w-4" /> sdev:ai (!#ai) Reference
                </a>
                <Link to="/docs/understander" className="btn-line">
                  <BookOpen className="h-4 w-4" /> Understander Docs
                </Link>
              </div>
            </div>

            <dl className="lg:col-span-4 border-t border-foreground/15">
              {[
                ['Rule engine', 'sdev', 'lang/agent/understander.sdev first'],
                ['Valid code', '100%', 'untouched via asWritten() gate'],
                ['Cloud cost', '0', 'local rules + WebGPU / Ollama'],
                ['Compact mode', '!#ai', '~45% fewer tokens for LLMs'],
              ].map(([k, v, d]) => (
                <div key={k} className="grid grid-cols-[1fr_auto] items-baseline gap-4 border-b border-foreground/15 py-3.5">
                  <dt className="text-sm font-medium">
                    {k}
                    <span className="block text-xs font-normal text-muted-foreground">{d}</span>
                  </dt>
                  <dd className="font-display text-3xl font-bold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* §01 Interactive Live Translator & Runner */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§01 — Live Lab</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Type in any style. <span className="serif-i font-normal text-primary">Watch sdev read it live.</span>
              </h2>
              <p className="mt-3 max-w-2xl text-muted-foreground">
                Edit the left editor freely — try English phrasing, Python colons, missing <code className="font-mono text-xs text-foreground">end</code>s, <code className="font-mono text-xs text-foreground">!#ai</code>, or <code className="font-mono text-xs text-foreground">board uno:</code> firmware — and see the exact canonical translation and live execution result immediately.
              </p>
            </div>
          </div>

          <SyntaxFreeLab />
        </section>

        {/* §02 Pipeline & Self-Hosted sdev Modules */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§02 — How It Works</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Written in sdev. <span className="serif-i font-normal text-primary">Guarded by invariants.</span>
              </h2>
              <p className="mt-3 max-w-2xl text-muted-foreground">
                The understander sits cleanly in front of the untouched compiler across every entry point (Web IDE, CLI, and WASM bridge), migrating rule-by-rule into pure self-hosted sdev without ever regressing working code.
              </p>
            </div>
          </div>

          {/* Pipeline flow */}
          <div className="ink rv mb-10 overflow-x-auto rounded-2xl border border-border p-6">
            <p className="font-mono text-[11px] uppercase tracking-widest text-[hsl(var(--lime))] mb-3">
              Deterministic-First Understanding Pipeline
            </p>
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              {[
                ['1. Source', 'any style / intent'],
                ['2. Directives', '!#agent:*'],
                ['3. sdev:ai', 'ai-dialect.sdev'],
                ['4. Board Mask', 'hardware/understand.ts'],
                ['5. sdev Rules', 'understander.sdev + u8 memory'],
                ['6. Local Brain', 'WebGPU / Ollama (only if needed)'],
                ['7. Compiler', 'canonical sdev'],
              ].map(([step, sub], idx, arr) => (
                <div key={step} className="flex items-center gap-2">
                  <div className="rounded-xl border border-border bg-background/50 px-3.5 py-2.5">
                    <div className="font-semibold text-foreground">{step}</div>
                    <div className="text-[10px] text-muted-foreground">{sub}</div>
                  </div>
                  {idx < arr.length - 1 && <span className="text-[hsl(var(--lime))]">→</span>}
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SDEV_AGENT_MODULES.map(([file, role]) => (
              <div key={file} className="rv rounded-2xl border border-border bg-card p-5">
                <code className="font-mono text-xs font-semibold text-primary break-all">{file}</code>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{role}</p>
              </div>
            ))}
          </div>
        </section>

        {/* §03 sdev:ai (!#ai) Deep Dive */}
        <section id="sdev-ai" className="wrap py-16 border-t border-foreground/15 scroll-mt-20">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§03 — sdev:ai (!#ai)</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Built for LLMs &amp; speed: <span className="serif-i font-normal text-primary">!#ai</span>
              </h2>
              <p className="mt-3 max-w-2xl text-muted-foreground">
                While No-Syntax lets humans write freely, <strong>sdev:ai</strong> (<code className="font-mono text-xs text-foreground">!#ai</code>) goes the opposite direction: every statement announces itself in a single prefix token, every block uses explicit <code className="font-mono text-xs text-foreground">{'{ … }'}</code> braces, and <code className="font-mono text-xs text-foreground">lang/agent/ai-dialect.sdev</code> translates it deterministically with zero guessing.
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12 mb-8">
            <div className="ink rounded-2xl border border-border overflow-hidden lg:col-span-6 flex flex-col">
              <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <span className="font-mono text-[11px] uppercase tracking-wider text-[hsl(var(--lime))]">
                  Written in sdev:ai (!#ai)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => openInIde(AI_COMPARISON_CODE, 'sdev-ai-demo', navigate)}
                    className="inline-flex h-7 items-center gap-1 rounded px-2 font-mono text-[11px] text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                  >
                    <ExternalLink className="h-3 w-3" /> IDE
                  </button>
                  <button
                    onClick={() => void runAiDemo()}
                    disabled={aiBusy}
                    className="inline-flex h-7 items-center gap-1 rounded bg-[hsl(var(--lime))] px-2.5 font-mono text-[11px] font-semibold text-[hsl(var(--ink))]"
                  >
                    {aiBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Run !#ai
                  </button>
                </div>
              </div>
              <SdevCode code={AI_COMPARISON_CODE} numbered className="p-4 flex-1" />
              {aiRes && (
                <div className="border-t border-border bg-background/50 px-4 py-3 font-mono text-xs">
                  {aiRes.lines.map((l, i) => <p key={i} className="text-foreground">› {l}</p>)}
                </div>
              )}
            </div>

            <div className="ink rounded-2xl border border-border overflow-hidden lg:col-span-6 flex flex-col">
              <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Canonical sdev emitted by ai-dialect.sdev
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">1:1 reversible in IDE</span>
              </div>
              <SdevCode code={aiCanonical} numbered className="p-4 flex-1" />
            </div>
          </div>

          <div className="rv overflow-hidden rounded-2xl border border-border bg-card">
            <div className="grid grid-cols-12 border-b border-border bg-muted/40 px-5 py-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              <span className="col-span-3">sdev:ai Form</span>
              <span className="col-span-5">Canonical sdev</span>
              <span className="col-span-4">Purpose</span>
            </div>
            {AI_SYNTAX_TABLE.map(([ai, canon, desc]) => (
              <div key={ai} className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 border-b border-border px-5 py-3 last:border-b-0 text-xs items-baseline">
                <code className="sm:col-span-3 font-mono font-semibold text-primary">{ai}</code>
                <code className="sm:col-span-5 font-mono text-foreground">{canon}</code>
                <span className="sm:col-span-4 text-muted-foreground">{desc}</span>
              </div>
            ))}
          </div>
        </section>

        {/* §04 3-Tier Local Brain & Directives */}
        <section className="ink border-t border-border py-20">
          <div className="wrap space-y-12">
            <div className="grid gap-6 md:grid-cols-12">
              <p className="label md:col-span-3">§04 — Local Privacy &amp; Control</p>
              <div className="md:col-span-9">
                <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                  Three AI tiers. <span className="serif-i font-normal text-[hsl(var(--lime))]">Yours by default.</span>
                </h2>
                <p className="mt-3 max-w-2xl text-muted-foreground">
                  Everyday coding costs zero cloud credits and requires nothing to install. You control per-file behavior with <code className="font-mono text-xs text-foreground">!#agent:*</code> directives.
                </p>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              {[
                {
                  icon: Cpu,
                  tier: 'Tier 1 · Default in Browser',
                  title: 'Micro-Brain + WebGPU WebLLM',
                  body: 'Starts with a sub-millisecond pre-baked intent classifier (0 MB extra download), then runs Qwen2.5-Coder-1.5B directly on your GPU in the browser via WebGPU — cached offline after first load.',
                },
                {
                  icon: Lock,
                  tier: 'Tier 2 · Local Model Server',
                  title: 'Ollama, LM Studio & llama.cpp',
                  body: 'Point the IDE or CLI (SDEV_AGENT_LOCAL_URL) at your own localhost OpenAI-compatible server with one click. Auto-discovers loaded models and powers offline AI Doctor repairs.',
                },
                {
                  icon: Shield,
                  tier: 'Tier 3 · Explicit Opt-In Only',
                  title: '!#agent:online Escalation',
                  body: 'The hosted edge function is consulted only when a file explicitly declares !#agent:online or you enable online fallback in IDE Settings.',
                },
              ].map((t) => (
                <div key={t.title} className="rounded-2xl border border-border bg-background/40 p-6">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[hsl(var(--lime))]">{t.tier}</span>
                    <t.icon className="h-4 w-4 text-[hsl(var(--lime))]" />
                  </div>
                  <h3 className="mt-3.5 font-display text-xl font-bold">{t.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t.body}</p>
                </div>
              ))}
            </div>

            <div className="overflow-hidden rounded-2xl border border-border bg-background/30">
              <div className="border-b border-border px-5 py-3 font-mono text-[11px] uppercase tracking-wider text-[hsl(var(--lime))]">
                Per-File Understander Directives
              </div>
              {DIRECTIVES_TABLE.map(([dir, desc]) => (
                <div key={dir} className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 border-b border-border px-5 py-3.5 last:border-b-0 text-xs items-baseline">
                  <code className="sm:col-span-3 font-mono font-semibold text-[hsl(var(--lime))]">{dir}</code>
                  <span className="sm:col-span-9 text-muted-foreground leading-relaxed">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
