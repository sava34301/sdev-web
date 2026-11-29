import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Check, Copy, Cpu, ExternalLink, Layers, Loader2, Play, RotateCcw, ShieldCheck, TerminalSquare } from 'lucide-react';
import { toast } from 'sonner';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SdevCode } from '@/components/home/SdevCode';
import { V1_TO_V2_ROWS } from '@/components/home/PrismV2Showcase';
import { openInIde, runSdevAsync, type RunResult } from '@/components/home/engine';
import { useReveal } from '@/hooks/useReveal';

export const V2_LAB_EXAMPLES = [
  {
    id: 'recursion-closures',
    name: 'closures.sdev',
    label: 'Functions & Closures',
    code: `#!sdev v2
# Space-separated parameters after "with"; closures capture by value
to factorial with n
  if n <= 1
    return 1
  end
  return n * factorial(n - 1)
end

to make_scaler with factor
  return make with x capture factor
    return x * factor
  end
end

set scale10 to make_scaler(10)
say "6! = " + str(factorial(6))
say "scale10(42) = " + str(call scale10(42))`,
  },
  {
    id: 'kinds-inheritance',
    name: 'kinds.sdev',
    label: 'Kinds & Inheritance',
    code: `#!sdev v2
kind Target
  to arch with self
    return "wasm32"
  end
  to describe with self
    return "Target → " + self.arch()
  end
end

kind NativeLinux extends Target
  to arch with self
    return "x86-64 ELF (zero-libc, extends " + super.arch() + ")"
  end
end

set wasm to new Target()
set elf to new NativeLinux()
say wasm.describe()
say elf.describe()`,
  },
  {
    id: 'tomes-data',
    name: 'tomes.sdev',
    label: 'Tomes & Text Parsing',
    code: `#!sdev v2
# Parse key=value pairs into a string-keyed tome (dictionary)
set raw to "compiler=3,vm=1700,checks=87"
set pairs to split(raw, ",")
set stats to {}

for each item in pairs
  set kv to split(item, "=")
  set stats[kv[0]] to int(kv[1])
end

say "Keys: " + join(keys(stats), " · ")
say "Sum of values: " + str(sum(values(stats)))`,
  },
  {
    id: 'systems-arena',
    name: 'arena-bits.sdev',
    label: 'Arena Memory & Bits',
    code: `#!sdev v2
use "lang/stdlib/v2/bits.sdev"
use "lang/stdlib/v2/mem.sdev"

set arena to mem_arena(16)
set _ to mem_put_u8(arena, 0, 202)
set _ to mem_put_u8(arena, 1, 254)
set _ to mem_put_i16(arena, 2, 2026)

say "Hex dump [0..3]: " + mem_hex(arena, 0, 4)
say "Int16 @2       : " + str(mem_get_i16(arena, 2))
say "Popcount(255)  : " + str(bits_popcount(255))`,
  },
  {
    id: 'oce-v2',
    name: 'oce-causal.sdev',
    label: 'Pure-v2 OCE Engine',
    code: `#!sdev v2
use "lang/stdlib/v2/oce.sdev"

set series to [12, 19, 26, 33, 40]
set rule to oce_sequence_rule(series)
set next_val to oce_sequence_next(series, rule)

say "Observed sequence: 12, 19, 26, 33, 40"
say "Discovered step Δ: " + str(rule[1])
say "Predicted next:    " + str(next_val)`,
  },
  {
    id: 'typecheck-v2',
    name: 'typecheck.sdev',
    label: 'Static Type Checker',
    code: `#!sdev v2
use "lang/compiler/typecheck.sdev"

set typed_src to "shape Package {\\n  name: text\\n  kb: num\\n}\\n\\nto summary with p: Package -> text\\n  return p.name + \\" (\\" + str(p.kb) + \\" KB)\\"\\nend\\n\\nset seed: Package to { name: \\"sdev-seed\\", kb: 8 }"

set res to tc_check(typed_src)
say "Typecheck ok: " + str(res[0])
say tc_format_env(res[2])`,
  },
  {
    id: 'self-interp-v2',
    name: 'self-interp.sdev',
    label: 'Zero-Host Interpreter',
    code: `#!sdev v2
use "lang/runtime/interpreter.sdev"

set guest to "to square with n\\n  return n * n\\nend\\nsay \\"Guest AST square(12) = \\" + str(square(12))"

set out to interp_run(guest)
say concat(out[1], "")`,
  },
] as const;

const FULL_ROSETTA: [string, string, string][] = [
  ...V1_TO_V2_ROWS.map(([a, b, c]) => [a, b, c] as [string, string, string]),
  ['While loop', 'cycle n > 0 :: … ;;', 'while n > 0 … end'],
  ['Closures', 'x -> x * factor', 'make with x capture factor … end'],
  ['Function refs', 'fn(arg)', 'ref fn  /  call f(arg)'],
  ['Error handling', 'attempt :: … ;; rescue e :: … ;;', 'attempt … rescue e … end'],
  ['Raise error', 'hurl "bad input"', 'throw "bad input"'],
  ['Modules', 'summon "math"', 'use "lang/stdlib/v2/math.sdev"'],
  ['Equality', 'a equals b  /  a differs b', 'a is b  /  a is not b'],
];

const V2_STDLIB_MODULES = [
  ['typecheck.sdev', 'TypeScript-parity static type checker, structural shapes, generics, narrowing, and type erasure.'],
  ['interpreter.sdev', 'Zero-host meta-circular AST interpreter evaluating both Prism v2 and Classic v1 in pure SDEV.'],
  ['js_codegen.sdev', 'Recursive-descent SDEV → ES2022 JavaScript compiler with scope-aware let bindings and extern js FFI.'],
  ['reactive.sdev', 'Fine-grained reactive signals, glitch-free batching, keyed list reconciliation, and delegated events.'],
  ['router.sdev', 'History + file: hash SPA router with :param segments, wildcards, and query decoding.'],
  ['i18n.sdev', 'Paper & Ink light/dark design tokens plus 5-locale (EN/BG/ES/FR/DE) translation engine.'],
  ['oce.sdev', 'Observational Causal Engine — MDL sequence laws and world-model interventions in pure v2.'],
  ['bits.sdev & mem.sdev', 'Bitwise ops, hex encoding, and linear byte arenas with typed u8, i16, and i32 reads/writes.'],
  ['sql.sdev & matrix.sdev', 'In-memory relational queries over tome rows plus 2D linear algebra, transpose, and determinants.'],
];

export default function PrismV2() {
  const navigate = useNavigate();
  const [ex, setEx] = useState<(typeof V2_LAB_EXAMPLES)[number]>(V2_LAB_EXAMPLES[0]);
  const [code, setCode] = useState<string>(V2_LAB_EXAMPLES[0].code);
  const [res, setRes] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  useReveal();

  const runCode = async (target: string) => {
    setBusy(true);
    try {
      setRes(await runSdevAsync(target));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void runCode(V2_LAB_EXAMPLES[0].code);
  }, []);

  const pick = (item: (typeof V2_LAB_EXAMPLES)[number]) => {
    setEx(item);
    setCode(item.code);
    void runCode(item.code);
  };

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="prism-v2-page">
      <SEO
        title="sdev v2 “Prism” — Plain-English Self-Hosted Language"
        description="Explore sdev v2 (Prism): clean English blocks, kinds and inheritance, value-capturing closures, pure-v2 stdlib, WebAssembly Seed VM execution, and zero-libc native x86-64 binaries."
        path="/v2"
      />
      <SiteNav />

      <main>
        {/* Editorial Hero */}
        <section className="wrap pt-12 sm:pt-16 pb-16">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-foreground/15 pb-4 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
            <span>Recommended Default Edition · #!sdev v2</span>
            <span>WebAssembly Seed VM · Native x86-64 ELF &amp; Windows PE</span>
          </div>

          <div className="grid gap-10 pt-10 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <h1 className="font-display text-5xl font-extrabold leading-[0.94] tracking-[-0.04em] sm:text-6xl lg:text-7xl">
                Plain English. <span className="serif-i font-normal text-primary">Compiled by itself.</span>
              </h1>
              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
                <strong>sdev v2 (&ldquo;Prism&rdquo;)</strong> removes every sigil and brace in favor of clean English keywords (<code className="font-mono text-sm text-foreground">set … to</code>, <code className="font-mono text-sm text-foreground">to … with … end</code>, <code className="font-mono text-sm text-foreground">kind … extends … end</code>) while compiling directly through our self-hosted sdev compiler to WebAssembly and standalone native machine code.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <button
                  onClick={() => openInIde(code, ex.name.replace('.sdev', ''), navigate)}
                  className="btn-ink"
                >
                  Open Prism v2 in IDE <ArrowRight className="h-4 w-4" />
                </button>
                <Link to="/docs/v2" className="btn-line">
                  <BookOpen className="h-4 w-4" /> Read Full v2 Reference
                </Link>
                <Link to="/syntax-free" className="btn-line">
                  Compare with No-Syntax →
                </Link>
              </div>
            </div>

            <dl className="lg:col-span-4 border-t border-foreground/15">
              {[
                ['Self-host checks', '87 / 87', 'byte-identical fixed point'],
                ['Browser VM', '~1,700', 'lines of hand-written WAT'],
                ['Native binaries', '0 deps', 'Linux ELF & Windows PE, no libc'],
                ['Opt-in marker', '#!sdev v2', 'line 1 or IDE default setting'],
              ].map(([k, v, d]) => (
                <div key={k} className="grid grid-cols-[1fr_auto] items-baseline gap-4 border-b border-foreground/15 py-3.5">
                  <dt className="text-sm font-medium">
                    {k}
                    <span className="block text-xs font-normal text-muted-foreground">{d}</span>
                  </dt>
                  <dd className="font-display text-2xl sm:text-3xl font-bold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* §01 Live WASM Seed Scratchpad */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§01 — Live WASM Lab</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Edit &amp; run <span className="serif-i font-normal text-primary">Prism v2</span> in WebAssembly.
              </h2>
              <p className="mt-3 max-w-2xl text-muted-foreground">
                Every click on Run invokes the self-hosted sdev compiler (<code className="font-mono text-xs text-foreground">lexer.sdev → parser.sdev → codegen.sdev</code>) and executes the emitted bytecode inside <code className="font-mono text-xs text-foreground">sdev-seed.wasm</code> right in your browser tab.
              </p>
            </div>
          </div>

          <div className="ink overflow-hidden rounded-2xl border border-border" data-testid="prism-v2-lab">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2.5">
              {V2_LAB_EXAMPLES.map((item) => (
                <button
                  key={item.id}
                  onClick={() => pick(item)}
                  className={`rounded-md px-3 py-1.5 font-mono text-xs transition-colors ${
                    ex.id === item.id ? 'bg-foreground/15 text-[hsl(var(--lime))] font-semibold' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <div className="ml-auto flex items-center gap-1.5">
                <button
                  onClick={() => pick(ex)}
                  aria-label="Reset snippet"
                  className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => navigator.clipboard.writeText(code).then(() => toast.success('Copied Prism v2 code'))}
                  aria-label="Copy snippet"
                  className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => openInIde(code, ex.name.replace('.sdev', ''), navigate)}
                  className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-mono text-xs text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open in IDE
                </button>
                <button
                  onClick={() => void runCode(code)}
                  disabled={busy}
                  data-testid="prism-lab-run"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[hsl(var(--lime))] px-4 font-mono text-xs font-semibold text-[hsl(var(--ink))] transition-transform active:scale-95 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run on Seed VM
                </button>
              </div>
            </div>

            <div className="grid lg:grid-cols-12">
              <div className="lg:col-span-7 border-b lg:border-b-0 lg:border-r border-border flex flex-col">
                <textarea
                  value={code}
                  spellCheck={false}
                  onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void runCode(code);
                    }
                  }}
                  aria-label="Prism v2 code editor"
                  className="min-h-[340px] flex-1 resize-y bg-transparent p-5 font-mono text-[13px] leading-6 text-foreground caret-[hsl(var(--lime))] outline-none"
                />
              </div>

              <div className="lg:col-span-5 flex flex-col bg-background/30">
                <div className="flex items-center justify-between border-b border-border px-4 py-2.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <TerminalSquare className="h-3.5 w-3.5 text-[hsl(var(--lime))]" /> sdev-seed.wasm Output
                  </span>
                  {res && <span>{res.ms.toFixed(2)} ms</span>}
                </div>
                <div className="flex-1 p-5 font-mono text-xs leading-6 min-h-[260px]">
                  {busy && !res && <p className="text-muted-foreground">Compiling &amp; executing…</p>}
                  {res?.lines.map((l, i) => (
                    <p key={i} className="text-foreground">› {l}</p>
                  ))}
                  {res && !res.error && res.lines.length === 0 && (
                    <p className="text-muted-foreground">✓ Finished with 0 console lines.</p>
                  )}
                  {res?.error && <p className="text-[#ff8a7a]">{res.error}</p>}
                </div>
                <div className="border-t border-border px-4 py-3 font-mono text-[11px] text-muted-foreground">
                  CLI native build: <code className="text-[hsl(var(--lime))]">node scripts/sdev-native.mjs {ex.name} -o app</code>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* §02 Rosetta Table: Classic v1 vs Prism v2 */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§02 — Syntax Map</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Classic v1 → <span className="serif-i font-normal text-primary">Prism v2</span> Cheat Sheet.
              </h2>
              <p className="mt-3 max-w-2xl text-muted-foreground">
                Already know Classic v1, Python, or Ruby? Every construct maps one-for-one onto plain English words with <code className="font-mono text-xs text-foreground">end</code>-delimited blocks.
              </p>
            </div>
          </div>

          <div className="rv overflow-hidden rounded-2xl border border-border bg-card">
            <div className="grid grid-cols-12 border-b border-border bg-muted/40 px-5 py-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              <span className="col-span-3">Construct</span>
              <span className="col-span-4">Classic v1</span>
              <span className="col-span-5 text-primary">Prism v2 (#!sdev v2)</span>
            </div>
            {FULL_ROSETTA.map(([concept, v1, v2]) => (
              <div key={concept} className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 border-b border-border px-5 py-3.5 last:border-b-0 text-xs items-baseline">
                <span className="sm:col-span-3 font-medium text-foreground">{concept}</span>
                <code className="sm:col-span-4 font-mono text-muted-foreground">{v1}</code>
                <code className="sm:col-span-5 font-mono font-medium text-foreground">{v2}</code>
              </div>
            ))}
          </div>
        </section>

        {/* §03 Pure-v2 Standard Library */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§03 — Pure-v2 Stdlib</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Standard library written <span className="serif-i font-normal text-primary">in Prism v2.</span>
              </h2>
              <p className="mt-3 max-w-2xl text-muted-foreground">
                Import any module with <code className="font-mono text-xs text-foreground">use &quot;lang/stdlib/v2/&lt;module&gt;&quot;</code>. Because every module is built purely from core VM opcodes, the exact same library runs in browser WebAssembly and standalone x86-64 binaries.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {V2_STDLIB_MODULES.map(([mod, desc]) => (
              <div key={mod} className="rv rounded-2xl border border-border bg-card p-6 flex flex-col justify-between">
                <div>
                  <span className="font-mono text-xs font-semibold text-primary">lang/stdlib/v2/{mod}</span>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{desc}</p>
                </div>
                <p className="mt-4 pt-3 border-t border-border font-mono text-[11px] text-muted-foreground">
                  use &quot;lang/stdlib/v2/{mod}&quot;
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* §04 Backends & Personal Dialects */}
        <section className="ink border-t border-border py-20">
          <div className="wrap grid gap-8 lg:grid-cols-3">
            {[
              {
                icon: Cpu,
                kicker: 'Backend 01 · Browser & CLI',
                title: 'WebAssembly Seed VM',
                body: 'public/wasm/sdev-seed.wasm is ~1,700 lines of auditable WebAssembly Text with linear memory string pools, closures (0xC5), tomes, float math, and virtual localStorage file I/O.',
                cta: 'Read Self-Hosting Monograph →',
                to: '/docs/self-hosting-design-guide',
              },
              {
                icon: Layers,
                kicker: 'Backend 02 · Bare-Metal OS',
                title: 'Zero-libc x86-64 ELF & PE',
                body: 'The native backend lowers Prism v2 straight to x86-64 assembly linked against runtime.s (direct Linux syscalls) or PE32+ .exe — tiny standalone binaries with zero external C runtime.',
                cta: 'Compiler & Native Docs →',
                to: '/docs/internals',
              },
              {
                icon: ShieldCheck,
                kicker: 'Deterministic Frontend',
                title: 'Target for #!dialect',
                body: 'Want your own keywords in Bulgarian, Japanese, or terse symbols without AI? Personal .dialect.sdev files canonicalize deterministically straight into Prism v2 and feed this compiler.',
                cta: 'Open Dialect Studio →',
                to: '/dialects',
              },
            ].map((b) => (
              <div key={b.title} className="rounded-2xl border border-border bg-background/40 p-7 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[hsl(var(--lime))]">{b.kicker}</span>
                    <b.icon className="h-4 w-4 text-[hsl(var(--lime))]" />
                  </div>
                  <h3 className="mt-4 font-display text-2xl font-bold">{b.title}</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{b.body}</p>
                </div>
                <Link to={b.to} className="mt-6 inline-flex items-center gap-1 font-mono text-xs text-[hsl(var(--lime))] hover:underline">
                  {b.cta}
                </Link>
              </div>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
