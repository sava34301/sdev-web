import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Cpu, ExternalLink, Layers, Loader2, Play, ShieldCheck, TerminalSquare } from 'lucide-react';
import { SdevCode } from './SdevCode';
import { openInIde, runSdevAsync, type RunResult } from './engine';

export const PRISM_V2_TOURS = [
  {
    id: 'plain-english',
    title: 'Plain-English Functions',
    badge: 'Zero sigils',
    blurb: 'No braces, no semicolons, no commas in parameter lists. Every block opens with an English word and closes with end.',
    code: `#!sdev v2
# Functions take space-separated parameters after "with"
to greet with person role
  return "Welcome, " + person + " (" + role + ")"
end

to clamp with x lo hi
  if x < lo
    return lo
  else
    if x > hi
      return hi
    end
  end
  return x
end

say greet("Ada", "Compiler Architect")
say "Clamped 142 → " + str(clamp(142, 0, 100))`,
  },
  {
    id: 'kinds-oop',
    title: 'Kinds & Inheritance',
    badge: 'kind · extends · super',
    blurb: 'Objects are first-class tomes backed by static method tables. Inherit methods with extends and walk up chains safely with super.',
    code: `#!sdev v2
kind Instrument
  to unit with self
    return "Hz"
  end
  to report with self reading
    return str(reading) + " " + self.unit()
  end
end

kind LaserInterferometer extends Instrument
  to unit with self
    return "nm (" + super.unit() + " locked)"
  end
end

set sensor to new LaserInterferometer()
say "Calibration: " + sensor.report(632)`,
  },
  {
    id: 'closures-errors',
    title: 'Closures & Safe Rescue',
    badge: 'make · capture · attempt',
    blurb: 'Build value-capturing closures inline with make … capture, pass functions with ref/call, and recover cleanly with attempt … rescue.',
    code: `#!sdev v2
to multiplier with factor
  return make with x capture factor
    return x * factor
  end
end

to parse_port with raw
  set p to int(raw)
  if p < 1024
    throw "privileged or invalid port: " + raw
  end
  return p
end

set triple to multiplier(3)
say "triple(14) = " + str(call triple(14))

attempt
  say "Port OK: " + str(parse_port("8080"))
  say str(parse_port("80"))
rescue why
  say "Rescued → " + why
end`,
  },
  {
    id: 'pure-stdlib',
    title: 'Pure-v2 Systems Stdlib',
    badge: 'use "lang/stdlib/v2/…"',
    blurb: 'Math, bitwise ops, arena memory, SQL, matrices, and the OCE causal engine are written in pure sdev v2 — running identically on WASM and native x86-64.',
    code: `#!sdev v2
use "lang/stdlib/v2/math.sdev"
use "lang/stdlib/v2/bits.sdev"
use "lang/stdlib/v2/oce.sdev"

set seq to [15, 22, 29, 36]
set law to oce_sequence_rule(seq)
say "gcd(48, 18)    = " + str(math_gcd(48, 18))
say "255 in hex     = 0x" + bits_to_hex(255)
say "OCE next value = " + str(oce_sequence_next(seq, law))`,
  },
  {
    id: 'static-types',
    title: 'Static Types & Erasure',
    badge: 'lang/compiler/typecheck.sdev',
    blurb: 'TypeScript-parity structural shapes, generics, union narrowing, and zero-overhead type erasure — written in 100% pure SDEV v2.',
    code: `#!sdev v2
use "lang/compiler/typecheck.sdev"

set src to "shape Route {\\n  path: text\\n  auth: bool\\n}\\n\\nset home: Route to { path: \\"/ide\\", auth: false }"

set res to tc_check(src)
say "Checked status : " + str(res[0]) + " (0 errors)"
say "Inferred types : " + tc_format_env(res[2])`,
  },
] as const;

export const V1_TO_V2_ROWS = [
  ['Header', '(none or #!sdev v1)', '#!sdev v2'],
  ['Bind / update', 'forge x be 10', 'set x to 10'],
  ['Print line', 'speak("hi")', 'say "hi"'],
  ['Function', 'conjure add(a, b) :: … ;;', 'to add with a b … end'],
  ['Return', 'yield a + b', 'return a + b'],
  ['Branching', 'ponder c :: … ;; otherwise :: … ;;', 'if c … else … end'],
  ['Loop list', 'iterate x through xs :: … ;;', 'for each x in xs … end'],
  ['Classes', 'essence Dog extend Animal :: … ;;', 'kind Dog extends Animal … end'],
] as const;

export function PrismV2Showcase() {
  const navigate = useNavigate();
  const [activeId, setActiveId] = useState<(typeof PRISM_V2_TOURS)[number]['id']>('plain-english');
  const active = PRISM_V2_TOURS.find((t) => t.id === activeId) ?? PRISM_V2_TOURS[0];
  const [res, setRes] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    runSdevAsync(active.code).then((r) => {
      if (!cancelled) {
        setRes(r);
        setBusy(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const rerun = async () => {
    setBusy(true);
    try {
      setRes(await runSdevAsync(active.code));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8" data-testid="prism-v2-showcase">
      <div className="grid gap-4 md:grid-cols-3">
        {[
          {
            icon: Cpu,
            kicker: '100% Self-Hosted',
            title: 'Compiled by sdev itself',
            body: 'Every #!sdev v2 file compiles through lang/compiler/lexer.sdev → parser.sdev → codegen.sdev with 87/87 byte-identical fixed-point checks.',
          },
          {
            icon: Layers,
            kicker: 'Dual Native Targets',
            title: 'WASM Seed + x86-64 ELF/PE',
            body: 'Runs in microseconds on the ~1,700-line WebAssembly Seed VM in your browser, or compiles to standalone Linux ELF & Windows .exe binaries with zero libc.',
          },
          {
            icon: ShieldCheck,
            kicker: 'Dialect Target',
            title: 'Powers Personal Dialects',
            body: 'Every #!dialect file translates deterministically straight into canonical Prism v2 and feeds directly into the v2 compiler — no AI in the loop.',
          },
        ].map((card) => (
          <div key={card.title} className="rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">{card.kicker}</span>
              <card.icon className="h-4 w-4 text-primary" />
            </div>
            <h3 className="mt-3 font-display text-xl font-bold">{card.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{card.body}</p>
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-3">
          {PRISM_V2_TOURS.map((t) => (
            <button
              key={t.id}
              data-testid={`prism-tour-${t.id}`}
              onClick={() => setActiveId(t.id)}
              className={`rounded-full px-3.5 py-1.5 font-mono text-xs transition-colors ${
                t.id === active.id
                  ? 'bg-foreground text-background font-semibold'
                  : 'border border-border bg-background/60 text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.title}
            </button>
          ))}
          <Link
            to="/v2"
            className="ml-auto inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline px-2 py-1"
          >
            Full Prism v2 guide &amp; interactive lab <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid lg:grid-cols-12">
          <div className="p-6 sm:p-7 lg:col-span-4 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-border">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[hsl(var(--lime)/0.35)] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-foreground">
                <Check className="h-3 w-3" /> {active.badge}
              </span>
              <h3 className="mt-4 font-display text-2xl font-bold">{active.title}</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{active.blurb}</p>
            </div>

            <div className="mt-6 space-y-3 border-t border-border pt-4">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">v1 → Prism v2 quick map</p>
              <div className="space-y-1.5 font-mono text-[11px]">
                {V1_TO_V2_ROWS.slice(1, 5).map(([label, v1, v2]) => (
                  <div key={label} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded bg-background/80 px-2.5 py-1">
                    <span className="truncate text-muted-foreground">{v1}</span>
                    <span className="text-primary">→</span>
                    <span className="truncate font-medium text-foreground">{v2}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="ink lg:col-span-8 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
              <span className="font-mono text-[11px] uppercase tracking-widest text-[hsl(var(--lime))]">
                #!sdev v2 · Live sdev-seed.wasm
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openInIde(active.code, `prism-${active.id}`, navigate)}
                  className="inline-flex h-7 items-center gap-1.5 rounded px-2.5 font-mono text-[11px] text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                >
                  <ExternalLink className="h-3 w-3" /> Open in IDE
                </button>
                <button
                  onClick={rerun}
                  disabled={busy}
                  data-testid="prism-showcase-run"
                  className="inline-flex h-7 items-center gap-1.5 rounded bg-[hsl(var(--lime))] px-3 font-mono text-[11px] font-semibold text-[hsl(var(--ink))] transition-transform active:scale-95 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Run on WASM Seed
                </button>
              </div>
            </div>

            <SdevCode code={active.code} numbered className="p-5 border-b border-border" />

            <div className="bg-background/40 p-4 font-mono text-xs leading-6">
              <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <TerminalSquare className="h-3 w-3 text-[hsl(var(--lime))]" /> WASM Seed VM Output
                </span>
                {res && <span>{res.ms.toFixed(2)} ms</span>}
              </div>
              {busy && !res && <p className="text-muted-foreground">Compiling with self-hosted codegen.sdev…</p>}
              {res?.lines.map((line, i) => (
                <p key={i} className="text-foreground">› {line}</p>
              ))}
              {res?.error && <p className="text-[#ff8a7a]">{res.error}</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
