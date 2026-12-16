import { useState } from 'react';
import {
  Sparkles,
  Code2,
  Palette,
  Cpu,
  Box,
  Layers,
  Globe,
  Monitor,
  Usb,
  ShieldCheck,
  Brain,
  ChevronDown,
} from 'lucide-react';

interface ExampleCodeProps {
  onSelect: (code: string, name?: string) => void;
}

export interface ExampleEntry {
  name: string;
  fileName: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  category: 'v2' | 'cortex' | 'web' | 'types' | 'oce' | 'graphics' | 'ui' | 'hardware';
  code: string;
}

export const EXAMPLES: ExampleEntry[] = [
  // ── 0. sdev Cortex (Typed, Effect-Checked AI Edition -> WASM Seed VM) ─────
  {
    name: 'Cortex Schemas, Results & ? Operator',
    fileName: 'cortex-results.sdev',
    description: 'Boundary types, Result[T] with ? & exhaustive match on WASM Seed VM',
    icon: ShieldCheck,
    category: 'cortex',
    code: `#!sdev cortex

enum Severity {
  Low
  High
}

/// Checked score card record.
schema ScoreCard {
  label: text
  score: int
  severity: Severity
}

fn parse_score(s: text) -> Result[int] {
  if !is_digits(s) {
    return Err(Error { code: "E_PARSE", message: "not digits: {s}" })
  }
  return Ok(to_int(s))
}

fn build_card(label: text, parts: list[text]) -> Result[ScoreCard] {
  var sum = 0
  for p in parts {
    sum += parse_score(p)?
  }
  var sev = Severity.High
  if sum >= 80 {
    sev = Severity.Low
  }
  return Ok(ScoreCard { label: label, score: sum, severity: sev })
}

fn main() -> Result[none] effects [io] {
  let card = build_card("safety-gate", ["30", "35", "25"])?
  print("{card.label}: {card.score} ({card.severity})")

  match build_card("broken-row", ["40", "bad"]) {
    Ok(c) => print("{c.label}: {c.score}")
    Err(e) => print("caught {e.code} -> {e.message}")
  }
  return Ok(none)
}
`,
  },
  {
    name: 'Cortex Capability Effects & File Guard',
    fileName: 'cortex-effects.sdev',
    description: 'Compile-time & runtime fs.read / fs.write folder capability confinement',
    icon: Cpu,
    category: 'cortex',
    code: `#!sdev cortex

/// Write and verify a report inside the granted reports/ folder.
fn save_report(body: text) -> Result[text] effects [fs.write("reports")] {
  fs.write_text("reports/summary.txt", body)?
  return fs.read_text("reports/summary.txt")
}

/// Attempt to read an arbitrary path under a reports/-only grant.
fn read_guarded(path: text) -> Result[text] effects [fs.read("reports")] {
  return fs.read_text(path)
}

fn main() -> Result[none] effects [io, fs.write("reports")] {
  let saved = save_report("eval pass_rate=0.98")?
  print("saved in VFS: {saved}")

  match read_guarded("secrets/keys.txt") {
    Ok(s) => print("unexpected: {s}")
    Err(e) => print("guard blocked escape -> {e.code}: {e.message}")
  }
  return Ok(none)
}
`,
  },
  // ── 1. Prism v2 (Self-Hosted WASM Seed VM) ───────────────────────────────
  {
    name: 'Prism v2 Kinds & Inheritance',
    fileName: 'prism-kinds.sdev',
    description: 'kind, extends, super & clean English blocks on WASM Seed VM',
    icon: Sparkles,
    category: 'v2',
    code: `#!sdev v2
# Self-hosted Prism v2 — kinds, inheritance & super dispatch
kind CompilerPass
  to start with self stage
    set self.stage to stage
    return 0
  end
  to describe with self
    return "Pass [" + self.stage + "]"
  end
end

kind OptimizingCodegen extends CompilerPass
  to describe with self
    return super.describe() + " → emits Seed VM + x86-64 machine code"
  end
end

set lex to new CompilerPass()
lex.start("lexer.sdev")

set cg to new OptimizingCodegen()
cg.start("codegen.sdev")

say lex.describe()
say cg.describe()`,
  },
  {
    name: 'Prism v2 Closures & Rescue',
    fileName: 'prism-closures.sdev',
    description: 'Value-capturing closures (make/capture) & attempt/rescue',
    icon: Code2,
    category: 'v2',
    code: `#!sdev v2
to rate_limiter with max_rps
  return make with rps capture max_rps
    if rps > max_rps
      throw "rate limit exceeded: " + str(rps) + " > " + str(max_rps) + " req/s"
    end
    return max_rps - rps
  end
end

set guard to rate_limiter(250)

for each load in [90, 210, 340]
  attempt
    set spare to call guard(load)
    say "✓ " + str(load) + " req/s accepted (" + str(spare) + " spare)"
  rescue why
    say "! Throttled → " + why
  end
end`,
  },
  {
    name: 'Zero-Host Self-Interpreter',
    fileName: 'self-interpreter.sdev',
    description: 'Runs SDEV v2 & v1 ASTs inside pure SDEV (interpreter.sdev)',
    icon: Cpu,
    category: 'v2',
    code: `#!sdev v2
# Zero-host meta-circular AST interpreter written in 100% pure SDEV!
use "lang/runtime/interpreter.sdev"

set guest_code to "to fib with n\\n  if n <= 1\\n    return n\\n  end\\n  return fib(n - 1) + fib(n - 2)\\nend\\n\\nsay \\"Guest AST fib(8) = \\" + str(fib(8))"

set res to interp_run(guest_code)
say "Interpreter status: " + str(res[0])
say concat(res[1], "")`,
  },
  {
    name: 'AST-to-ESM JS Compiler',
    fileName: 'js-codegen-demo.sdev',
    description: 'Compiles SDEV source into clean ES2022 JavaScript modules',
    icon: Layers,
    category: 'v2',
    code: `#!sdev v2
# Pure-SDEV recursive-descent SDEV → ES2022 JavaScript compiler
use "lang/web/js_codegen.sdev"

set src to "to score_badge with pts\\n  if pts >= 90\\n    return \\"Distinction (\\" + str(pts) + \\")\\"\\n  end\\n  return \\"Pass (\\" + str(pts) + \\")\\"\\nend\\n\\nset out to 95 |> score_badge\\nsay out"

set compiled to js_compile_module(src, 0)
say "── Emitted ES2022 Module ──"
say jc_str(compiled[1])`,
  },

  // ── 2. Paper & Ink Web Studio ────────────────────────────────────────────
  {
    name: 'Paper & Ink Editorial Site',
    fileName: 'paper-editorial-web.sdev',
    description: 'Interactive Paper & Ink studio with theme toggle & live state',
    icon: Globe,
    category: 'web',
    code: `// Editorial Paper & Ink Web App — opens in the WEB preview tab!
page("Paper & Ink · Architecture Brief")
stylesheet("https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@400;600;700;800&family=JetBrains+Mono:wght@400;600&display=swap")

web_state({ stars: 248, surface: "paper" })

raw_css(":root { --bg: #f7f6f2; --fg: #0e1110; --muted: #58605c; --card: #ffffff; --line: rgba(14,17,16,0.14); --lime: #c8ff2e; --emerald: #106d4e; }")
raw_css("body[data-surface='ink'] { --bg: #0e1110; --fg: #f4f3ee; --muted: #98a19c; --card: #151a18; --line: rgba(244,243,238,0.15); --emerald: #3ddc97; }")
style("body", { margin: 0, background: "var(--bg)", color: "var(--fg)", fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", padding: "28px 22px", transition: ".2s ease" })
style(".shell", { maxWidth: 820, margin: "0 auto" })
style(".eyebrow", { display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--line)", paddingBottom: 12, fontFamily: "'JetBrains Mono', monospace", fontSize: 11, textTransform: "uppercase", letterSpacing: ".14em", color: "var(--muted)" })
style(".badge", { display: "inline-block", marginTop: 20, background: "var(--lime)", color: "#0e1110", padding: "4px 12px", borderRadius: 99, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase" })
style("h1", { fontSize: "clamp(32px, 5vw, 48px)", lineHeight: 0.96, letterSpacing: "-.035em", margin: "14px 0 12px", fontWeight: 800 })
style(".serif", { fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontWeight: 400, color: "var(--emerald)" })
style(".grid2", { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 22 })
style(".box", { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 18 })
style(".btn", { borderRadius: 99, padding: "8px 16px", fontFamily: "'JetBrains Mono', monospace", fontSize: 11, fontWeight: 700, cursor: "pointer", border: "1px solid var(--line)", background: "transparent", color: "var(--fg)" })
style(".btn-lime", { background: "var(--lime)", color: "#0e1110", borderColor: "transparent" })

div({ class: "shell" }, () -> ::
  div({ class: "eyebrow" }, () -> ::
    span("SDEV Web DSL · Zero External Dependencies")
    button("Switch Paper / Ink", () -> ::
      forge next be "ink"
      ponder state_get("surface") equals "ink" :: next be "paper" ;;
      state_set("surface", next)
      dom_attr("body", "data-surface", next)
    ;;, { class: "btn" })
  ;;)
  span("● Live Editorial Component", { class: "badge" })
  h1(raw("Plain words on <span class='serif'>Paper &amp; Ink.</span>"))
  p("Typography, CSS custom properties, and reactive DOM state compiled straight from SDEV.", { style: { color: "var(--muted)", maxWidth: "560px", lineHeight: "1.6" } })
  div({ class: "grid2" }, () -> ::
    div({ class: "box" }, () -> ::
      div("Community Stars", { style: { fontSize: "11px", fontFamily: "'JetBrains Mono', monospace", color: "var(--muted)", textTransform: "uppercase" } })
      div("248", { bind: "stars", style: { fontSize: "34px", fontWeight: "800", margin: "6px 0 12px" } })
      button("★ Star Release (+1)", () -> :: state_set("stars", state_get("stars") + 1) ;;, { class: "btn btn-lime" })
    ;;)
    div({ class: "box" }, () -> ::
      div("Active Palette", { style: { fontSize: "11px", fontFamily: "'JetBrains Mono', monospace", color: "var(--muted)", textTransform: "uppercase" } })
      div("paper", { bind: "surface", style: { fontSize: "34px", fontWeight: "800", margin: "6px 0 12px" } })
      span("#f7f6f2 · #0e1110 · #c8ff2e", { style: { fontSize: "11px", fontFamily: "'JetBrains Mono', monospace", color: "var(--muted)" } })
    ;;)
  ;;)
;;)

endpage()`,
  },
  {
    name: 'v2 Multilingual Web + i18n',
    fileName: 'v2-i18n-web.sdev',
    description: '5-locale (EN/BG/ES/FR/DE) Paper & Ink page on WASM Seed VM',
    icon: Globe,
    category: 'web',
    code: `#!sdev v2
# Pure-v2 WebAssembly page with Paper & Ink tokens + 5-language i18n!
use "lang/stdlib/v2/web.sdev"
use "lang/web/i18n.sdev"

set cat to i18n_create()
set _ to i18n_register(cat, "en", "hero.headline", "A language that builds itself.")
set _ to i18n_register(cat, "bg", "hero.headline", "Език за програмиране, който компилира себе си.")
set _ to i18n_register(cat, "es", "hero.headline", "Un lenguaje que se compila a sí mismo.")
set _ to i18n_register(cat, "fr", "hero.headline", "Un langage qui se compile lui-même.")
set _ to i18n_register(cat, "de", "hero.headline", "Eine Sprache, die sich selbst kompiliert.")

set _ to page("SDEV · 5-Locale Paper & Ink")
set _ to raw_css(web_paper_ink_theme_css())
set _ to raw_css("body { font-family: system-ui, sans-serif; padding: 32px; max-width: 780px; margin: 0 auto; } .bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 24px; } .chip { padding: 6px 12px; border-radius: 99px; border: 1px solid hsl(var(--border)); background: hsl(var(--card)); color: hsl(var(--foreground)); font-family: monospace; font-size: 12px; cursor: pointer; } .chip-lime { background: hsl(var(--lime)); color: hsl(var(--ink)); border: 0; font-weight: 700; } .card-box { padding: 24px; border-radius: 16px; border: 1px solid hsl(var(--border)); background: hsl(var(--card)); }")

set btns to "<div class='bar'><button class='chip chip-lime' onclick=\\"$sdevTheme.toggle()\\">Toggle Light / Dark</button><button class='chip' onclick=\\"$sdevI18n.setLang('en')\\">EN</button><button class='chip' onclick=\\"$sdevI18n.setLang('bg')\\">BG</button><button class='chip' onclick=\\"$sdevI18n.setLang('es')\\">ES</button><button class='chip' onclick=\\"$sdevI18n.setLang('fr')\\">FR</button><button class='chip' onclick=\\"$sdevI18n.setLang('de')\\">DE</button></div>"
set card to "<div class='card-box'><p style='font-family:monospace;font-size:11px;opacity:.7;text-transform:uppercase'>Pure SDEV i18n.sdev</p><h1 style='font-size:32px;margin:10px 0'>" + i18n_span(cat, "en", "hero.headline", "") + "</h1><p style='opacity:.8'>" + i18n_span(cat, "en", "nav.docs", "") + " · " + i18n_span(cat, "en", "nav.dialects", "") + " · " + i18n_span(cat, "en", "nav.openIde", "") + "</p></div>"

set _ to raw_html(btns + card)
set _ to raw_js(web_theme_toggle_js() + "\\n" + i18n_client_js(cat))
set _ to endpage()
say "✓ Rendered 5-locale Paper & Ink page in WEB tab!"`,
  },
  {
    name: 'Reactive Signals & SPA Router',
    fileName: 'reactive-signals.sdev',
    description: 'Fine-grained signals, glitch-free batching & route matching',
    icon: Layers,
    category: 'web',
    code: `#!sdev v2
# Pure-SDEV reactive signals (reactive.sdev) + SPA route matcher (router.sdev)
use "lang/web/reactive.sdev"
use "lang/web/router.sdev"

set store to rx_store_create()
set cpu_ms to rx_signal(store, 2)
set wasm_ms to rx_signal(store, 3)
set total_ms to rx_computed_sum(store, [cpu_ms, wasm_ms])

say "Initial computed latency: " + str(rx_get(store, total_ms)) + " ms"

# Glitch-free batch update
set _ to rx_batch_begin(store)
set _ to rx_set(store, cpu_ms, 1)
set _ to rx_set(store, wasm_ms, 2)
set _ to rx_batch_end(store)
say "Batched computed latency: " + str(rx_get(store, total_ms)) + " ms"

set m to router_match("/docs/:section", "/docs/self-hosting?lang=bg")
say "Matched route param :section → " + router_param(m, "section")`,
  },

  // ── 3. Static Types & Dialects ───────────────────────────────────────────
  {
    name: 'Static Type Checker & Shapes',
    fileName: 'typecheck-shapes.sdev',
    description: 'Structural shapes, option<T> narrowing & type erasure in SDEV',
    icon: ShieldCheck,
    category: 'types',
    code: `#!sdev v2
use "lang/compiler/typecheck.sdev"

set code to "shape Endpoint {\\n  path: text\\n  timeout_ms: num\\n}\\n\\nto describe_ep with ep: Endpoint -> text\\n  return ep.path + \\" [\\" + str(ep.timeout_ms) + \\"ms]\\"\\nend\\n\\nset api: Endpoint to { path: \\"/v2/compile\\", timeout_ms: 25 }"

set check_res to tc_check(code)
say "Typecheck passed: " + str(check_res[0])
say tc_format_env(check_res[2])
say ""
say "── Erased Runtime Output ──"
say tc_strip_types(code)`,
  },
  {
    name: 'No-Syntax Intent Reader',
    fileName: 'no-syntax-intent.sdev',
    description: 'Plain English & Python/JS habits read by understander.sdev',
    icon: Brain,
    category: 'types',
    code: `// Mix Python def, JS const/let, and plain English — zero AI cloud calls!
def formatMetric(label, value):
  return label + " → " + str(value) + " req/s"

const cluster = [420, 515, 610, 495]
let peak = 0

for node in cluster:
  if node > peak:
    peak = node

print(formatMetric("Cluster peak", peak))
calculate 2 to the power of 8`,
  },
  {
    name: 'sdev:ai Compact (!#ai)',
    fileName: 'ai-pipeline.sdev',
    description: 'Deterministic ~45% lower-token dialect (ai-dialect.sdev)',
    icon: Sparkles,
    category: 'types',
    code: `!#ai
k BUDGET_MS = 10
v timings = [1.8, 3.4, 12.5, 2.1, 4.0]
v fast = []

f within_sla(ms) {
  r ms <= BUDGET_MS
}

each t in timings {
  ? within_sla(t) {
    fast = fast + [t]
  } : {
    p("SLA warning: " + str(t) + " ms")
  }
}
p("Passing samples (" + str(len(fast)) + "): " + str(fast))`,
  },

  // ── 4. Causal AI (OCE) & Systems ─────────────────────────────────────────
  {
    name: 'OCE Sequence Law Discovery',
    fileName: 'oce-sequence.sdev',
    description: 'MDL law induction on pure-v2 Seed VM (oce.sdev)',
    icon: Brain,
    category: 'oce',
    code: `#!sdev v2
use "lang/stdlib/v2/oce.sdev"

set linear_seq to [18, 25, 32, 39, 46]
set rule1 to oce_sequence_rule(linear_seq)
say "Linear sensor (°C): 18, 25, 32, 39, 46"
say "  → Next predicted: " + str(oce_sequence_next(linear_seq, rule1)) + " °C"

set quad_seq to [2, 6, 12, 20, 30, 42]
set rule2 to oce_sequence_rule(quad_seq)
say "Quadratic curve:    2, 6, 12, 20, 30, 42"
say "  → Next predicted: " + str(oce_sequence_next(quad_seq, rule2))`,
  },
  {
    name: 'OCE Gravity + 2D Trajectory',
    fileName: 'oce-gravity-canvas.sdev',
    description: 'Learns free-fall physics from observations & plots in CANVAS',
    icon: Palette,
    category: 'oce',
    code: `// Observational Causal Engine + Paper & Ink 2D Canvas Plot
forge m be oce_create()
forge names be ["supported", "pos_z", "vel_z", "density", "x", "vx", "mass", "near"]
oce_medium(m, 3, 12)
forge ground be oce_entity(m)
forge body be oce_entity(m)
forge w be [[0,0,0,12,0,0,0,0], [1,0,0,50,0,0,10,0], [1,190,0,50,0,0,10,0]]

oce_observe(m, w)
w[2][0] be 0
oce_intervene(m, body, 0, 0)

canvas(400, 260)
clear("#0e1110")
stroke("#232b28", 1)
line(24, 224, 376, 224)

forge step be 0
cycle step < 6 ::
  forge v be w[2][2]
  w[2][2] be v - 10
  w[2][1] be w[2][1] + v
  oce_observe(m, w)
  forge px be 56 + step * 56
  forge py be 220 - w[2][1]
  stroke("#1f7a5a", 1.5)
  line(px, 224, px, py)
  fill("#c8ff2e")
  noStroke()
  circle(px, py, 8)
  step be step + 1
;;

fill("#f7f6f2")
text("OCE LEARNED TRAJECTORY · MDL " + str(floor_div(oce_mdl_bits(m), 8)) + " BYTES", 28, 248, 11)
speak(oce_describe(m, names))`,
  },
  {
    name: 'Arena Memory & SQL Engine',
    fileName: 'arena-sql.sdev',
    description: 'Pure-v2 byte arenas, bitwise hex & in-memory SQL queries',
    icon: Cpu,
    category: 'oce',
    code: `#!sdev v2
use "lang/stdlib/v2/bits.sdev"
use "lang/stdlib/v2/mem.sdev"

set buf to mem_arena(6)
set _ to mem_put_u8(buf, 0, 202)
set _ to mem_put_u8(buf, 1, 254)
set _ to mem_put_i16(buf, 2, 1700)
set _ to mem_put_i16(buf, 4, 166)

say "Magic header : 0x" + bits_to_hex(mem_get_u8(buf, 0)) + bits_to_hex(mem_get_u8(buf, 1))
say "VM WAT lines : " + str(mem_get_i16(buf, 2))
say "Suite checks : " + str(mem_get_i16(buf, 4))
say "Raw hex dump : " + mem_hex(buf, 0, 6)`,
  },

  // ── 5. 2D & 3D Generative Studio ─────────────────────────────────────────
  {
    name: 'Paper & Ink Geometric Poster',
    fileName: 'paper-ink-poster.sdev',
    description: 'Editorial #f7f6f2 / #0e1110 / #c8ff2e bauhaus composition',
    icon: Palette,
    category: 'graphics',
    code: `canvas(420, 420)
clear("#f7f6f2")

// Editorial border & header rule
noFill()
stroke("#0e1110", 2)
rect(20, 20, 380, 380, 12)
line(20, 62, 400, 62)

fill("#0e1110")
noStroke()
text("§01 — SDEV VISUAL EDITION", 36, 46, 12)

// Deep ink monolith
fill("#0e1110")
rect(42, 86, 190, 240, 10)

// Emerald & Lime geometric accents
fill("#106d4e")
circle(296, 158, 62)

fill("#c8ff2e")
stroke("#0e1110", 2)
circle(232, 248, 52)

// Concentric precision rings inside ink block
noFill()
stroke("#c8ff2e", 1.5)
circle(137, 206, 56)
stroke("#3ddc97", 1)
circle(137, 206, 32)

fill("#0e1110")
noStroke()
text("SELF-HOSTED · ZERO DEPENDENCIES", 36, 376, 13)`,
  },
  {
    name: 'Parametric Hypotrochoid',
    fileName: 'spirograph.sdev',
    description: 'Precision Lime & Emerald mathematical curve in CANVAS',
    icon: Palette,
    category: 'graphics',
    code: `canvas(420, 420)
clear("#0e1110")
turtle()
penwidth(1.2)

forge R be 112
forge r be 64
forge d be 86

forge t be 0
cycle t <= 2880 ::
  forge angle be t * PI / 180
  forge x be 210 + (R - r) * cos(angle) + d * cos((R - r) / r * angle)
  forge y be 210 + (R - r) * sin(angle) - d * sin((R - r) / r * angle)
  pencolor(hue(82 + (t / 24) % 72, 88, 60))
  ponder t equals 0 ::
    penup()
    goto(x, y)
    pendown()
  ;; otherwise ::
    goto(x, y)
  ;;
  t be t + 4
;;`,
  },
  {
    name: '3D Perspective Polyhedron',
    fileName: 'cube-3d.sdev',
    description: '3D rotation matrices & perspective projection on 2D Canvas',
    icon: Box,
    category: 'graphics',
    code: `canvas(420, 420)
clear("#0e1110")

forge vertices be [
  [-65, -65, -65], [65, -65, -65], [65, 65, -65], [-65, 65, -65],
  [-65, -65, 65],  [65, -65, 65],  [65, 65, 65],  [-65, 65, 65]
]
forge edges be [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7]
]
forge ax be 0.52
forge ay be 0.68

conjure project(v) ::
  forge x2 be v[0] * cos(ay) - v[2] * sin(ay)
  forge z2 be v[0] * sin(ay) + v[2] * cos(ay)
  forge y2 be v[1] * cos(ax) - z2 * sin(ax)
  forge z3 be v[1] * sin(ax) + z2 * cos(ax)
  forge scale be 250 / (z3 + 320)
  yield [210 + x2 * scale, 205 + y2 * scale]
;;

stroke("#3ddc97", 2)
forge i be 0
cycle i < measure(edges) ::
  forge e be edges[i]
  forge p1 be project(vertices[e[0]])
  forge p2 be project(vertices[e[1]])
  line(p1[0], p1[1], p2[0], p2[1])
  i be i + 1
;;

fill("#c8ff2e")
noStroke()
forge j be 0
cycle j < measure(vertices) ::
  forge p be project(vertices[j])
  circle(p[0], p[1], 4.5)
  j be j + 1
;;

fill("#f7f6f2")
text("3D PERSPECTIVE PROJECTION · 8 VERTICES", 78, 392, 12)`,
  },
  {
    name: '3D Golden-Angle Sphere',
    fileName: 'sphere-3d.sdev',
    description: '240-point depth-shaded Fibonacci sphere point cloud',
    icon: Box,
    category: 'graphics',
    code: `canvas(420, 420)
clear("#0e1110")

forge radius be 120
forge rotY be 0.55
forge points be 240
forge phi be (1 + root(5)) / 2

noStroke()
forge i be 0
cycle i < points ::
  forge y be 1 - (i / (points - 1)) * 2
  forge rAtY be root(1 - y * y)
  forge theta be 2 * PI * i / phi
  forge x be cos(theta) * rAtY * radius
  forge z be sin(theta) * rAtY * radius
  forge xRot be x * cos(rotY) - z * sin(rotY)
  forge zRot be x * sin(rotY) + z * cos(rotY)
  forge depth be (zRot + radius) / (radius * 2)
  fill(hue(145 - depth * 65, 88, 24 + depth * 62))
  circle(210 + xRot, 210 + y * radius, 1.8 + depth * 3.0)
  i be i + 1
;;`,
  },

  // ── 6. Native Desktop UI App ─────────────────────────────────────────────
  {
    name: 'Thermal & Unit Lab Window',
    fileName: 'desktop-ui.sdev',
    description: 'Interactive native widget tree in the APP preview tab',
    icon: Monitor,
    category: 'ui',
    code: `window("SDEV Engineering Converter", 440, 320)
uiset("celsius", 24)
uiset("readout", "24 °C  =  75.2 °F  ·  297.15 K")

heading("Thermal Calibration Studio", 2)
paragraph("Move the slider and convert live inside the SDEV App runtime.")
label("@readout")
slider("celsius", -40, 120, 1)

row()
  button("Compute °F & K", () -> ::
    forge c be uiget("celsius")
    forge f be round((c * 9 / 5 + 32) * 10) / 10
    forge k be round((c + 273.15) * 100) / 100
    uiset("readout", morph(c, "text") + " °C  =  " + morph(f, "text") + " °F  ·  " + morph(k, "text") + " K")
    speak("Calibrated:", uiget("readout"))
  ;;)
  button("Reset 20 °C", () -> ::
    uiset("celsius", 20)
    uiset("readout", "20 °C  =  68 °F  ·  293.15 K")
  ;;, "outline")
endrow()
endwindow()`,
  },

  // ── 7. Microcontrollers & Hardware ───────────────────────────────────────
  {
    name: 'Arduino Uno Telemetry Beacon',
    fileName: 'uno-telemetry.sdev',
    description: 'Transpiles to Arduino C++ & runs in the Virtual Breadboard',
    icon: Usb,
    category: 'hardware',
    code: `board "uno" {
  conjure setup() {
    pin 13 be output
    serial begin 9600
    serial println "boot: sdev-uno telemetry ready"
  }
  conjure loop() {
    pin 13 write high
    serial println "pulse=1,pin13=HIGH"
    wait 450
    pin 13 write low
    serial println "pulse=0,pin13=LOW"
    wait 450
  }
}`,
  },
  {
    name: 'Plain-Words Firmware + Host',
    fileName: 'natural-firmware.sdev',
    description: 'Natural English board block read into C++ alongside host SDEV',
    icon: Usb,
    category: 'hardware',
    code: `board uno:
  when the board starts:
    set pin 13 as output
    say "Sensor node online"
  forever:
    turn on the led
    wait half a second
    turn off the led
    wait 250

speak("✓ Firmware extracted for Arduino Uno while host script runs cleanly!")`,
  },
];

export const EXAMPLE_CATEGORIES = [
  { key: 'v2', label: 'Prism v2', icon: Sparkles },
  { key: 'cortex', label: 'Cortex', icon: ShieldCheck },
  { key: 'web', label: 'Paper & Ink Web', icon: Globe },
  { key: 'types', label: 'Types & Dialects', icon: ShieldCheck },
  { key: 'oce', label: 'Causal AI & Mem', icon: Brain },
  { key: 'graphics', label: '2D & 3D Studio', icon: Palette },
  { key: 'ui', label: 'Desktop App', icon: Monitor },
  { key: 'hardware', label: 'Hardware', icon: Usb },
] as const;

export function ExampleCode({ onSelect }: ExampleCodeProps) {
  const [expanded, setExpanded] = useState<string | null>('v2');

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {EXAMPLE_CATEGORIES.map((cat) => {
          const Icon = cat.icon;
          const count = EXAMPLES.filter((e) => e.category === cat.key).length;
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => setExpanded(expanded === cat.key ? null : cat.key)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors text-xs font-mono ${
                expanded === cat.key
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-card hover:border-foreground/30 text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3 h-3" />
              {cat.label}
              <span className="opacity-50">({count})</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${expanded === cat.key ? 'rotate-180' : ''}`} />
            </button>
          );
        })}
      </div>

      {expanded && (
        <div className="grid grid-cols-1 gap-1.5 pt-1">
          {EXAMPLES.filter((e) => e.category === expanded).map((example) => {
            const Icon = example.icon;
            return (
              <button
                key={example.name}
                type="button"
                onClick={() => onSelect(example.code, example.fileName)}
                className="flex items-start gap-2.5 px-3 py-2 rounded-md border border-border/60 bg-card/70 hover:border-primary/50 hover:bg-muted/30 transition-colors text-left"
              >
                <Icon className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-mono font-medium text-foreground truncate">{example.name}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{example.description}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
