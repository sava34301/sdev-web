import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Brain, CheckCircle2, Cpu, ExternalLink, Loader2, Lock, Play, Sparkles, TerminalSquare, Wrench } from 'lucide-react';
import { SdevCode } from './SdevCode';
import { inspectUnderstanding, openInIde, runSdevAsync, type RunResult } from './engine';

export interface SyntaxFreePreset {
  id: string;
  label: string;
  tag: string;
  description: string;
  code: string;
}

export const SYNTAX_FREE_PRESETS: SyntaxFreePreset[] = [
  {
    id: 'everyday-english',
    label: 'Everyday English',
    tag: 'understander.sdev',
    description: 'Write arithmetic in words, natural counters, placeholders, and plain English sentences — no header or sigils needed.',
    code: `calculate 2 to the power of 10
score = 25
increase score by 17
when score > 30
  say "High score reached: [score]"
otherwise
  say "Keep going"
count from 0 to 15 by 5`,
  },
  {
    id: 'python-js',
    label: 'Python / JS Habits',
    tag: 'Muscle-memory friendly',
    description: 'Mix def, let, const, colons, ===, or print() while learning — understander.sdev maps your intent cleanly to canonical sdev.',
    code: `def Hypotenuse(a, b):
  return sqrt(a * a + b * b)

const pairs = [[3, 4], [5, 12], [8, 15]]
for pair in pairs:
  let h = Hypotenuse(pair[0], pair[1])
  print("triangle " + str(pair) + " -> c = " + str(h))`,
  },
  {
    id: 'unclosed-sketch',
    label: 'Unclosed Sketch',
    tag: 'blocks.sdev auto-close',
    description: 'People sketching ideas rarely type closing delimiters. Indentation-aware blocks.sdev closes open scopes automatically.',
    code: `set scores to [94, 81, 68]
for s in scores:
  if s > 90:
    print(str(s) + " → A · Distinction")
  else:
    if s > 75:
      print(str(s) + " → B · Merit")
    else:
      print(str(s) + " → C · Pass")
say "All grades computed"`,
  },
  {
    id: 'sdev-ai',
    label: 'sdev:ai (!#ai)',
    tag: '~45% fewer tokens',
    description: 'Start with !#ai for deterministic, single-token-prefix, brace-delimited sdev built for LLMs and rapid terse coding.',
    code: `!#ai
k THRESHOLD = 50
v readings = [32, 64, 48, 91, 77]
v alerts = 0

f classify(v_in) {
  ? v_in >= THRESHOLD {
    r "HIGH (" + v_in + ")"
  }
  r "ok (" + v_in + ")"
}

each r_val in readings {
  ? r_val >= THRESHOLD {
    alerts += 1
  }
  p(classify(r_val))
}
p("Total alerts: " + alerts)`,
  },
  {
    id: 'loose-hardware',
    label: 'Hardware in Plain Words',
    tag: 'board reader → C++',
    description: 'Board blocks are set aside from sdev rules and read by the dedicated hardware reader — turning natural firmware lines into real Arduino C++.',
    code: `board uno:
  when the board starts:
    set pin 13 as output
    say "Controller booted"
  forever:
    turn on the led
    wait half a second
    turn off the led
    wait 250

speak("Host script runs alongside firmware!")`,
  },
  {
    id: 'as-written',
    label: 'asWritten() Proof',
    tag: 'Byte-identical safety',
    description: 'Valid sdev is NEVER "corrected" or altered. Notice how Canonical Output reports asWritten() with zero modifications.',
    code: `forge langs be ["Prism v2", "No-Syntax", "sdev:ai", "Classic v1"]
forge summary be langs |> weave(" · ")
speak("One runtime underneath: " + summary)`,
  },
];

export function SyntaxFreeLab() {
  const navigate = useNavigate();
  const [presetId, setPresetId] = useState<string>(SYNTAX_FREE_PRESETS[0].id);
  const activePreset = SYNTAX_FREE_PRESETS.find((p) => p.id === presetId) ?? SYNTAX_FREE_PRESETS[0];
  const [input, setInput] = useState<string>(SYNTAX_FREE_PRESETS[0].code);
  const [rightTab, setRightTab] = useState<'canonical' | 'cpp'>('canonical');
  const [res, setRes] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = useMemo(() => inspectUnderstanding(input), [input]);

  useEffect(() => {
    if (!preview.arduinoCpp && rightTab === 'cpp') {
      setRightTab('canonical');
    }
  }, [preview.arduinoCpp, rightTab]);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    runSdevAsync(input).then((r) => {
      if (!cancelled) {
        setRes(r);
        setBusy(false);
      }
    });
    return () => {
      cancelled = true;
    };
    // Run automatically when switching presets
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetId]);

  const selectPreset = (p: SyntaxFreePreset) => {
    setPresetId(p.id);
    setInput(p.code);
    setRightTab(p.id === 'loose-hardware' ? 'cpp' : 'canonical');
  };

  const handleRun = async () => {
    setBusy(true);
    try {
      setRes(await runSdevAsync(input));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8" data-testid="syntax-free-lab">
      {/* Architectural Pillars */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Sparkles,
            kicker: '1 · Self-Hosted Rules',
            title: 'understander.sdev first',
            body: 'Runs deterministic sdev-written rules, blocks.sdev, and u8 local memory in microseconds — zero network latency.',
          },
          {
            icon: CheckCircle2,
            kicker: '2 · Golden Rule',
            title: 'asWritten() guarantee',
            body: 'Working v1 and v2 programs bypass rewriting byte-for-byte. A failing rule reading always falls back to your exact file.',
          },
          {
            icon: Lock,
            kicker: '3 · Private Local Brain',
            title: '0 cloud credits needed',
            body: 'Optional WebGPU browser model (Qwen2.5-Coder via WebLLM) or local Ollama / LM Studio server. Cloud runs only on !#agent:online.',
          },
          {
            icon: Wrench,
            kicker: '4 · Firmware Safe',
            title: 'Dedicated board reader',
            body: 'board "<id>" blocks are masked from sdev rules and read by the hardware reader into clean Arduino C++ (.ino).',
          },
        ].map((item) => (
          <div key={item.title} className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-primary">{item.kicker}</span>
              <item.icon className="h-4 w-4 text-primary" />
            </div>
            <h3 className="mt-2.5 font-display text-lg font-bold">{item.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{item.body}</p>
          </div>
        ))}
      </div>

      {/* Live Interactive Split Sandbox */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-3">
          {SYNTAX_FREE_PRESETS.map((p) => (
            <button
              key={p.id}
              data-testid={`syntax-preset-${p.id}`}
              onClick={() => selectPreset(p)}
              className={`rounded-full px-3.5 py-1.5 font-mono text-xs transition-colors ${
                presetId === p.id
                  ? 'bg-foreground text-background font-semibold'
                  : 'border border-border bg-background/60 text-muted-foreground hover:text-foreground'
              }`}
            >
              {p.label}
            </button>
          ))}
          <Link
            to="/syntax-free"
            className="ml-auto inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline px-2 py-1"
          >
            Deep dive: No-Syntax &amp; sdev:ai <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="border-b border-border bg-muted/30 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
            <span className="rounded-full bg-[hsl(var(--lime)/0.35)] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-foreground">
              {activePreset.tag}
            </span>
            <span>{activePreset.description}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => openInIde(input, `no-syntax-${presetId}`, navigate)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 font-mono text-xs text-foreground hover:border-foreground/40"
            >
              <ExternalLink className="h-3 w-3" /> Open in IDE
            </button>
            <button
              onClick={handleRun}
              disabled={busy}
              data-testid="syntax-free-run"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-4 font-mono text-xs font-semibold text-background transition-transform active:scale-95 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Understand &amp; Run
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-2">
          {/* Left: Editable Freeform Input */}
          <div className="ink flex flex-col border-b lg:border-b-0 lg:border-r border-border">
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <span className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
                1 · What You Type (Edit Live)
              </span>
              <span className="font-mono text-[10px] text-[hsl(var(--lime))]">
                {preview.edition === 'ai-dialect' ? '!#ai active' : preview.changed ? 'freeform intent' : 'canonical sdev'}
              </span>
            </div>
            <textarea
              data-testid="syntax-free-input"
              value={input}
              spellCheck={false}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleRun();
                }
              }}
              aria-label="Freeform or no-syntax sdev editor"
              className="min-h-[260px] flex-1 resize-y bg-transparent p-4 font-mono text-[13px] leading-6 text-foreground caret-[hsl(var(--lime))] outline-none"
            />
          </div>

          {/* Right: Live Canonical Reading / Arduino C++ */}
          <div className="ink flex flex-col">
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setRightTab('canonical')}
                  className={`rounded px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                    rightTab === 'canonical' ? 'bg-foreground/15 text-[hsl(var(--lime))]' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  2 · Canonical sdev
                </button>
                {preview.arduinoCpp && (
                  <button
                    onClick={() => setRightTab('cpp')}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                      rightTab === 'cpp' ? 'bg-foreground/15 text-[hsl(var(--lime))]' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Cpu className="h-3 w-3" /> Arduino C++ ({preview.boardLabel})
                  </button>
                )}
              </div>
              <span className="font-mono text-[10px] text-muted-foreground">
                {preview.changed ? `${preview.notes.length} rule reading${preview.notes.length === 1 ? '' : 's'}` : 'asWritten() — untouched'}
              </span>
            </div>

            <div className="min-h-[260px] flex-1 overflow-auto p-4">
              {rightTab === 'cpp' && preview.arduinoCpp ? (
                <pre className="font-mono text-[12.5px] leading-6 text-[#cfd6d2] whitespace-pre overflow-x-auto">
                  {preview.arduinoCpp}
                </pre>
              ) : (
                <SdevCode code={preview.canonical} numbered />
              )}
            </div>
          </div>
        </div>

        {/* Live Output & Reasoning Strip */}
        <div className="ink border-t border-border bg-background/50 px-5 py-4 grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 font-mono text-xs leading-6">
            <div className="mb-1 flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
              <TerminalSquare className="h-3.5 w-3.5 text-[hsl(var(--lime))]" />
              <span>3 · Live Execution Result</span>
              {res && <span className="ml-auto">{res.ms.toFixed(2)} ms</span>}
            </div>
            {res?.lines.map((line, i) => (
              <p key={i} className="text-foreground">› {line}</p>
            ))}
            {res && !res.error && res.lines.length === 0 && (
              <p className="text-muted-foreground">✓ Understood &amp; verified with no console output.</p>
            )}
            {res?.error && <p className="text-[#ff8a7a]">{res.error}</p>}
          </div>

          <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-border pt-3 lg:pt-0 lg:pl-5 font-mono text-[11px] leading-5">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              <Brain className="h-3.5 w-3.5 text-[hsl(var(--lime))]" />
              <span>How sdev read this</span>
            </div>
            {!preview.changed ? (
              <p className="text-muted-foreground">
                Valid canonical sdev — <code className="text-[hsl(var(--lime))]">asWritten()</code> passed your code straight to the compiler with zero changes.
              </p>
            ) : preview.edition === 'ai-dialect' ? (
              <p className="text-muted-foreground">
                <code className="text-[hsl(var(--lime))]">lang/agent/ai-dialect.sdev</code> expanded compact <code className="text-foreground">!#ai</code> statements inside <code className="text-foreground">begin()</code> before lexing.
              </p>
            ) : preview.notes.length > 0 ? (
              <ul className="space-y-1 text-muted-foreground">
                {preview.notes.slice(0, 4).map((n, i) => (
                  <li key={i} className="truncate">
                    <span className="text-[hsl(var(--lime))]">L{n.line || '·'}:</span> {n.why}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                Translated deterministically by <code className="text-[hsl(var(--lime))]">understander.sdev</code> + <code className="text-foreground">blocks.sdev</code>.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
