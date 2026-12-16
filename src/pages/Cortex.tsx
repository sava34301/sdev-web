import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Copy,
  Cpu,
  ExternalLink,
  FileJson,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  TerminalSquare,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SdevCode } from '@/components/home/SdevCode';
import { openInIde, runSdevAsync, type RunResult } from '@/components/home/engine';
import {
  compileCortexSelf,
  formatCortexSelf,
  signaturesCortexSelf,
  type SelfCortexCompileResult,
  type SelfCortexDiagnostic,
} from '@/lang-bridge/cortex-self';
import { useReveal } from '@/hooks/useReveal';

export const CORTEX_LAB_EXAMPLES = [
  {
    id: 'schemas-results',
    name: 'cortex-audit.sdev',
    label: 'Schemas & Result ?',
    code: `#!sdev cortex

enum Severity {
  Low
  Medium
  High
}

/// Checked audit summary for an AI task.
schema AuditSummary {
  suite: text
  score: int
  severity: Severity
}

/// Parse an integer score from digits.
fn parse_score(raw: text) -> Result[int] {
  if !is_digits(raw) {
    return Err(Error { code: "E_PARSE", message: "not digits: {raw}" })
  }
  return Ok(to_int(raw))
}

/// Aggregate scores with automatic ? error propagation.
fn audit(suite: text, items: list[text]) -> Result[AuditSummary] {
  var total = 0
  for s in items {
    total += parse_score(s)?
  }
  let mean = div(total, len(items))
  var sev = Severity.High
  if mean >= 90 {
    sev = Severity.Low
  } else if mean >= 75 {
    sev = Severity.Medium
  }
  return Ok(AuditSummary { suite: suite, score: mean, severity: sev })
}

fn main() -> Result[none] effects [io] {
  let ok = audit("structured-output", ["94", "88", "91"])?
  print("✓ {ok.suite} -> mean={ok.score} ({ok.severity})")

  match audit("corrupt-batch", ["85", "bad_row"]) {
    Ok(a) => print("✓ {a.suite} -> {a.score}")
    Err(e) => print("✗ caught {e.code}: {e.message}")
  }
  return Ok(none)
}
`,
  },
  {
    id: 'effects-guard',
    name: 'cortex-effects.sdev',
    label: 'Capability Effects',
    code: `#!sdev cortex

/// Write and read inside the granted reports/ folder only.
fn write_metric(line: text) -> Result[text] effects [fs.write("reports")] {
  fs.write_text("reports/eval.txt", line)?
  return fs.read_text("reports/eval.txt")
}

/// Read a dynamic path under a reports/-only capability grant.
fn probe_path(path: text) -> Result[text] effects [fs.read("reports")] {
  return fs.read_text(path)
}

fn main() -> Result[none] effects [io, fs.write("reports")] {
  let saved = write_metric("accuracy=0.985 · seed=42")?
  print("saved -> {saved}")

  match probe_path("private/token.txt") {
    Ok(v) => print("unexpected: {v}")
    Err(e) => print("effect guard -> {e.code}: {e.message}")
  }
  return Ok(none)
}
`,
  },
  {
    id: 'typed-holes',
    name: 'cortex-holes.sdev',
    label: 'Typed Holes (todo)',
    code: `#!sdev cortex

/// Normalize a token count into a 0..1 budget share.
fn budget_share(used: int, limit: int) -> num {
  return to_num(used) / to_num(limit)
}

/// Model-fillable hole: inspect with "JSON Check" or \`sdev holes --json\`.
fn remaining_tokens(used: int, limit: int) -> int {
  let share = budget_share(used, limit)
  if share >= 1.0 {
    return 0
  }
  return limit - used
}

fn draft_label() -> text {
  return todo: text
}

fn main() -> none effects [io] {
  let left = remaining_tokens(12500, 50000)
  print("tokens remaining: {left}")
}
`,
  },
  {
    id: 'json-diagnostics',
    name: 'cortex-diagnostic.sdev',
    label: 'Model Auto-Fix JSON',
    code: `#!sdev cortex

/// Intentional typo & missing effect — inspect the JSON Check tab!
fn compute_total(count: int) -> int {
  return conut + 1
}

fn main() -> none {
  print(compute_total(41))
}
`,
  },
] as const;

const CORTEX_TO_V2_ROWS: [string, string, string][] = [
  ['Header marker', '#!sdev cortex', '#!sdev v2'],
  ['Typed function + effects', 'fn read_cfg(p: text) -> Result[text] effects [fs.read("cfg")] { … }', 'to read_cfg with p … end (with cx__fs_read folder guard)'],
  ['Schemas & enums', 'schema Review { score: int } / enum Tier { Fast }', 'Structural tomes { "score": … } & tagged enum strings "Tier.Fast"'],
  ['Error propagation', 'let n = parse_score(x)?', 'Hoisted Result check: if not q__1["ok"] return q__1 end'],
  ['Exhaustive match', 'match res { Ok(v) => … Err(e) => … }', 'Checked if / else if chain over Result, optional, or enum cases'],
  ['String interpolation', '"score {r.score}: {r.summary}"', 'concat(concat(concat("score ", str(r["score"])), ": "), r["summary"])'],
];

const CLI_CONTRACT: [string, string, string][] = [
  ['sdev check --json <file>', 'Machine-actionable JSON diagnostics', 'Reports C01xx..C09xx / W0xxx with item name, exact span, expected type, and single-choice fix replacement.'],
  ['sdev sig <file>', 'Token-minimal module context', 'Prints only public doc comments and typed signatures without bodies or _private items.'],
  ['sdev holes --json <file>', 'Typed synthesis holes', 'Lists every todo: T expression with its enclosing item, expected type, and in-scope bindings.'],
  ['sdev fmt -w <file>', 'One canonical layout', 'Idempotent 2-space layout, sorted imports, 100-col wrapping; sdev lint flags unformatted files as W0501.'],
  ['sdev grammar --gbnf', 'Constrained decoding grammar', 'Exports the machine-checked GBNF or JSON grammar so local/browser models never emit syntax errors.'],
  ['sdev run / sdev native', 'Same VM & zero-libc binaries', 'Lowers checked Cortex to canonical sdev v2 and runs on sdev-seed.wasm, bin/sdev-vm, or x86-64 ELF.'],
];

export default function CortexPage() {
  useReveal();
  const navigate = useNavigate();
  const [ex, setEx] = useState<(typeof CORTEX_LAB_EXAMPLES)[number]>(CORTEX_LAB_EXAMPLES[0]);
  const [code, setCode] = useState<string>(CORTEX_LAB_EXAMPLES[0].code);
  const [res, setRes] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'output' | 'json' | 'sig' | 'v2'>('output');
  const [analysis, setAnalysis] = useState<{
    checked: SelfCortexCompileResult;
    sig: { ok: boolean; text?: string; diagnostics: SelfCortexDiagnostic[] };
  }>({
    checked: { ok: true, diagnostics: [], holes: [] },
    sig: { ok: true, text: '', diagnostics: [] },
  });

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      Promise.all([
        compileCortexSelf({ file: ex.name, source: code }),
        signaturesCortexSelf(code, ex.name),
      ]).then(([checked, sig]) => {
        if (!cancelled) setAnalysis({ checked, sig });
      });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code, ex.name]);

  const runCode = async (src: string) => {
    setBusy(true);
    try {
      const r = await runSdevAsync(src);
      setRes(r);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void runCode(CORTEX_LAB_EXAMPLES[0].code);
  }, []);

  const pick = (item: (typeof CORTEX_LAB_EXAMPLES)[number]) => {
    setEx(item);
    setCode(item.code);
    if (item.id === 'json-diagnostics') {
      setView('json');
    } else if (view === 'json') {
      setView('output');
    }
    void runCode(item.code);
  };

  const handleFormat = async () => {
    const r = await formatCortexSelf(code, ex.name);
    if (!r.ok || !r.text) {
      toast.error(r.diagnostics[0]?.message ?? 'Fix syntax errors before formatting');
      return;
    }
    setCode(r.text);
    toast.success('Formatted in canonical Cortex layout (self-hosted)');
  };

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="cortex-page">
      <SEO
        title="sdev Cortex — Written by AI Models, Checked Before Execution"
        description="Explore sdev Cortex (#!sdev cortex): boundary types, Result[T] with ?, capability effect grants, GBNF constrained grammar, JSON auto-fix diagnostics, and a zero-hosted self-compiling compiler targeting sdev v2."
        path="/cortex"
      />
      <SiteNav />

      <main>
        {/* Editorial Hero */}
        <section className="wrap pt-12 sm:pt-16 pb-16">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-foreground/15 pb-4 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
            <span>AI-Authored Edition · #!sdev cortex</span>
            <span>Static Types &amp; Effects · Self-Hosted Fixed Point → sdev v2</span>
          </div>

          <div className="grid gap-10 pt-10 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <h1 className="font-display text-5xl font-extrabold leading-[0.94] tracking-[-0.04em] sm:text-6xl lg:text-7xl">
                Models write it. <span className="serif-i font-normal text-primary">Humans review the contract.</span>
              </h1>
              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
                <strong>sdev Cortex</strong> sits alongside Prism v2 and No-Syntax as the edition designed for AI models to generate right on the first pass: familiar <code className="font-mono text-sm text-foreground">fn / let / match</code> syntax, mandatory boundary types, explicit <code className="font-mono text-sm text-foreground">Result[T]</code> &amp; <code className="font-mono text-sm text-foreground">effects [...]</code> grants, GBNF-constrained decoding, and lowering straight to canonical <code className="font-mono text-sm text-foreground">#!sdev v2</code>.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <button
                  onClick={() => openInIde(code, ex.name.replace('.sdev', ''), navigate)}
                  className="btn-ink"
                >
                  Open Cortex in IDE <ArrowRight className="h-4 w-4" />
                </button>
                <Link to="/docs/cortex" className="btn-line">
                  <BookOpen className="h-4 w-4" /> Read Cortex Specification
                </Link>
                <Link to="/v2" className="btn-line">
                  Explore Prism v2 Target →
                </Link>
              </div>
            </div>

            <dl className="lg:col-span-4 border-t border-foreground/15">
              {[
                ['Self-hosted seed', 'Fixed point', 'cortexc.sdev compiles itself byte-for-byte'],
                ['Zero-JS execution', 'sdev-vm', 'runs on WASM Seed VM & C native VM'],
                ['Safety contract', 'Effects', 'io, fs.read/write, net, random, proc'],
                ['Opt-in marker', '#!sdev cortex', 'first line in IDE, CLI & VS Code'],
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

        {/* §01 Interactive Cortex Checker, Signature & Lowering Lab */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§01 — Live Cortex Lab</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Typecheck, inspect <span className="serif-i font-normal text-primary">signatures</span>, lower to v2 &amp; run.
              </h2>
              <p className="mt-3 max-w-2xl text-muted-foreground">
                Edit any Cortex module below to see real-time type &amp; effect diagnostics (<code className="font-mono text-xs text-foreground">sdev check --json</code>), extracted public signatures (<code className="font-mono text-xs text-foreground">sdev sig</code>), generated <code className="font-mono text-xs text-foreground">#!sdev v2</code>, and live WebAssembly Seed VM output.
              </p>
            </div>
          </div>

          <div className="ink overflow-hidden rounded-2xl border border-border" data-testid="cortex-lab">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2.5">
              {CORTEX_LAB_EXAMPLES.map((item) => (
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
                  onClick={handleFormat}
                  title="Canonical Cortex Format (sdev fmt)"
                  className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 font-mono text-xs text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                >
                  <Wand2 className="h-3.5 w-3.5" /> fmt
                </button>
                <button
                  onClick={() => pick(ex)}
                  aria-label="Reset snippet"
                  className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => navigator.clipboard.writeText(code).then(() => toast.success('Copied Cortex module'))}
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
                  data-testid="cortex-lab-run"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[hsl(var(--lime))] px-3.5 font-mono text-xs font-semibold text-[hsl(var(--ink))] transition-transform active:scale-95 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run
                </button>
              </div>
            </div>

            <div className="grid lg:grid-cols-12">
              <div className="lg:col-span-7 border-b lg:border-b-0 lg:border-r border-border">
                <textarea
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  spellCheck={false}
                  aria-label="sdev Cortex editor"
                  className="h-[420px] w-full resize-none bg-transparent p-4 font-mono text-[13px] leading-6 text-foreground focus:outline-none"
                />
              </div>

              <div className="lg:col-span-5 flex flex-col h-[420px]">
                <div className="flex items-center gap-1 border-b border-border px-3 py-2 font-mono text-[11px]">
                  {[
                    ['output', `Output (${res?.lines.length ?? 0})`],
                    ['json', `JSON Check (${analysis.checked.diagnostics.length})`],
                    ['sig', 'sdev sig'],
                    ['v2', 'Lowered v2'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => setView(id as typeof view)}
                      className={`rounded px-2.5 py-1 transition-colors ${
                        view === id ? 'bg-foreground/15 text-[hsl(var(--lime))] font-semibold' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-5">
                  {view === 'output' && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] uppercase tracking-wider text-[hsl(var(--lime))]">
                        {analysis.checked.ok ? '✓ Type & Effect Check Passed' : '✗ Compile Error'}
                        {res ? ` · ${res.ms.toFixed(1)} ms` : ''}
                      </p>
                      {res?.lines.map((line, i) => (
                        <p key={i} className="text-foreground">› {line}</p>
                      ))}
                      {res?.error && <p className="whitespace-pre-wrap text-[#ff8a7a]">{res.error}</p>}
                      {!res?.error && (res?.lines.length ?? 0) === 0 && !busy && (
                        <p className="text-muted-foreground">Press Run to execute on sdev-seed.wasm.</p>
                      )}
                    </div>
                  )}

                  {view === 'json' && (
                    <pre className="whitespace-pre-wrap text-[11.5px] leading-5 text-foreground/90">
                      {JSON.stringify(
                        {
                          format: 1,
                          ok: analysis.checked.ok,
                          diagnostics: analysis.checked.diagnostics,
                          holes: analysis.checked.holes,
                        },
                        null,
                        2
                      )}
                    </pre>
                  )}

                  {view === 'sig' && (
                    analysis.sig.ok && analysis.sig.text ? (
                      <SdevCode code={analysis.sig.text} />
                    ) : (
                      <p className="text-[#ff8a7a]">Fix syntax errors to extract module signatures.</p>
                    )
                  )}

                  {view === 'v2' && (
                    analysis.checked.ok && analysis.checked.v2 ? (
                      <SdevCode code={analysis.checked.v2} />
                    ) : (
                      <p className="text-[#ff8a7a]">
                        Lowering runs only after all type and effect checks pass. See JSON Check for diagnostics.
                      </p>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* §02 Architectural Pillars */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-12">
            <p className="label md:col-span-3">§02 — Why Cortex</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Six guarantees that catch model mistakes <span className="serif-i font-normal text-primary">before anything runs.</span>
              </h2>
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: ShieldCheck,
                title: 'Boundary Types, Local Inference',
                body: 'Every fn, schema, const, and module boundary declares exact types; let and var inside bodies infer cleanly. Hallucinated names suggest the closest symbol with a machine-applicable span fix.',
              },
              {
                icon: Layers,
                title: 'Enforced Capability Effects',
                body: 'Functions declare effects [io, fs.read("src"), net("api.example.com"), random]. The compiler checks narrowing statically and lowers folder/host guards into the runtime.',
              },
              {
                icon: FileJson,
                title: 'Explicit Result[T] & ? Operator',
                body: 'No hidden exceptions for control flow. Failure is visible in signatures via Result[T], propagated concisely with ?, and matched exhaustively across Ok(v) and Err(e).',
              },
              {
                icon: Wand2,
                title: 'Constrained GBNF Grammar',
                body: 'An LL(1) grammar exported via sdev grammar --gbnf | --json lets local WebGPU and server models constrain token decoding so generated modules always parse.',
              },
              {
                icon: Cpu,
                title: 'Self-Hosted, Zero-Hosted Seed',
                body: 'The entire Cortex compiler lives in lang/cortex/compiler/*.sdev (~15k lines of Cortex). Its v2 seed cortexc.v2.sdev is a byte-identical fixed point that runs on bin/sdev-vm with zero JavaScript.',
              },
              {
                icon: TerminalSquare,
                title: 'One Runtime Across Every Surface',
                body: 'Because Cortex lowers to canonical #!sdev v2, every Cortex program runs unchanged in the Web IDE, Node CLI, VS Code extension, WASM Seed VM, and native x86-64 binaries.',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.title} className="rounded-2xl border border-foreground/15 bg-card p-6 space-y-3">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-display text-xl font-bold">{card.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{card.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* §03 Lowering Table */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§03 — Lowering to v2</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Zero new VM. <span className="serif-i font-normal text-primary">Pure canonical v2</span> underneath.
              </h2>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-foreground/15 bg-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-foreground/15 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-5 py-3.5">Construct</th>
                  <th className="px-5 py-3.5">sdev Cortex (#!sdev cortex)</th>
                  <th className="px-5 py-3.5">Lowered Canonical sdev v2</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {CORTEX_TO_V2_ROWS.map(([what, cx, v2]) => (
                  <tr key={what}>
                    <td className="px-5 py-3.5 font-medium">{what}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-primary">{cx}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-muted-foreground">{v2}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* §04 Tooling Contract */}
        <section className="wrap py-16 border-t border-foreground/15">
          <div className="rv grid gap-6 md:grid-cols-12 mb-10">
            <p className="label md:col-span-3">§04 — CLI Tooling</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-3xl sm:text-5xl font-bold leading-tight">
                Built into the <span className="serif-i font-normal text-primary">sdev</span> CLI.
              </h2>
              <p className="mt-3 max-w-2xl text-muted-foreground">
                Scaffold a Cortex project with <code className="font-mono text-xs text-foreground">sdev new my-agent -t cortex</code> and drive every check from your model harness or terminal.
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {CLI_CONTRACT.map(([cmd, subtitle, desc]) => (
              <div key={cmd} className="rounded-xl border border-foreground/15 bg-card p-5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <code className="font-mono text-xs font-semibold text-primary">{cmd}</code>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{subtitle}</span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{desc}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
