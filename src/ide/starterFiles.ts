import type { IdeFile } from './types';
import sdevWebsiteSource from '../../lang/web/sdev-website.sdev?raw';

export const STARTER_FILES: IdeFile[] = [
  {
    id: '1',
    name: 'main.sdev',
    content: `#!sdev v2
# =============================================================================
# SDEV v2 "Prism" — Self-Hosted Studio Tour
# Compiles via lexer.sdev → parser.sdev → codegen.sdev on sdev-seed.wasm
# Press Ctrl+Enter (or click Run) to execute in WebAssembly!
# =============================================================================

kind BuildTarget
  to start with self name arch
    set self.name to name
    set self.arch to arch
    return 0
  end

  to summary with self
    return self.name + " [" + self.arch + "]"
  end
end

kind NativeBinary extends BuildTarget
  to summary with self
    return super.summary() + " · zero-libc static"
  end
end

# Value-capturing lexical closure
to make_budget_gate with limit_kb
  return make with size_kb capture limit_kb
    if size_kb > limit_kb
      throw "artifact exceeds " + str(limit_kb) + " KB budget (" + str(size_kb) + " KB)"
    end
    return limit_kb - size_kb
  end
end

set seed_vm to new BuildTarget()
seed_vm.start("Seed VM", "wasm32")

set linux_elf to new NativeBinary()
linux_elf.start("Native CLI", "x86-64 ELF")

say "▸ SDEV Self-Hosted Toolchain Ready"
say "  1. " + seed_vm.summary()
say "  2. " + linux_elf.summary()

set check_budget to make_budget_gate(32)
set sizes to [8, 18, 44]

for each kb in sizes
  attempt
    set headroom to call check_budget(kb)
    say "  ✓ " + str(kb) + " KB artifact verified (" + str(headroom) + " KB headroom)"
  rescue err
    say "  ! Budget guard: " + err
  end
end
`,
  },
  {
    id: '7',
    name: 'web-studio.sdev',
    content: `// =============================================================================
// Paper & Ink Editorial Web Studio — Built 100% in SDEV
// Run this file to launch an interactive Paper & Ink app in the WEB tab!
// =============================================================================

page("SDEV · Paper & Ink Release Studio")
stylesheet("https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap")

web_state({ deploys: 12, latency: 1.8, mode: "paper", checks: 166 })

raw_css(":root { --bg: #f7f6f2; --fg: #0e1110; --muted: #575e5a; --card: #ffffff; --line: rgba(14,17,16,0.14); --lime: #c8ff2e; --emerald: #106d4e; --ink-panel: #0e1110; --ink-fg: #f4f3ee; }")
raw_css("body[data-mode='ink'] { --bg: #0e1110; --fg: #f4f3ee; --muted: #9aa39e; --card: #151a18; --line: rgba(244,243,238,0.14); --emerald: #3ddc97; }")
style("body", { margin: 0, background: "var(--bg)", color: "var(--fg)", fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", transition: "background .22s ease, color .22s ease" })
style(".wrap", { maxWidth: 920, margin: "0 auto", padding: "28px 24px 44px" })
style(".topbar", { display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 14, borderBottom: "1px solid var(--line)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--muted)" })
style(".pill", { display: "inline-flex", alignItems: "center", gap: 6, background: "var(--lime)", color: "#0e1110", padding: "4px 11px", borderRadius: 999, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase" })
style(".serif", { fontFamily: "'Instrument Serif', Georgia, serif", fontStyle: "italic", fontWeight: 400, color: "var(--emerald)" })
style("h1", { fontSize: "clamp(32px, 5vw, 52px)", lineHeight: 0.96, letterSpacing: "-.035em", margin: "18px 0 12px", fontWeight: 800 })
style(".lead", { color: "var(--muted)", fontSize: 15, lineHeight: 1.6, maxWidth: 580, margin: "0 0 24px" })
style(".stats", { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 20 })
style(".stat", { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: "16px 18px" })
style(".stat-k", { fontFamily: "'JetBrains Mono', monospace", fontSize: 10, textTransform: "uppercase", letterSpacing: ".12em", color: "var(--muted)" })
style(".stat-v", { fontSize: 30, fontWeight: 800, letterSpacing: "-.03em", marginTop: 6 })
style(".console", { background: "var(--ink-panel)", color: "var(--ink-fg)", borderRadius: 16, padding: "18px 20px", border: "1px solid var(--line)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, lineHeight: 1.7 })
style(".actions", { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 18 })
style(".btn-lime", { background: "var(--lime)", color: "#0e1110", border: 0, borderRadius: 999, padding: "9px 18px", fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: "'JetBrains Mono', monospace" })
style(".btn-outline", { background: "transparent", color: "var(--fg)", border: "1px solid var(--line)", borderRadius: 999, padding: "9px 16px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "'JetBrains Mono', monospace" })

div({ class: "wrap" }, () -> ::
  div({ class: "topbar" }, () -> ::
    span("§01 — SDEV Self-Hosted Web Toolkit")
    button("Toggle Paper / Ink", () -> ::
      forge next be "ink"
      ponder state_get("mode") equals "ink" ::
        next be "paper"
      ;;
      state_set("mode", next)
      dom_attr("body", "data-mode", next)
    ;;, { class: "btn-outline" })
  ;;)

  div({ style: { marginTop: "20px" } }, () -> ::
    span("● Zero React · Pure SDEV DSL", { class: "pill" })
    h1(raw("Editorial software, <span class='serif'>compiled live.</span>"))
    p("Every layout rule, reactive state signal, and event handler in this studio is authored directly in SDEV with zero external frameworks.", { class: "lead" })
  ;;)

  div({ class: "stats" }, () -> ::
    div({ class: "stat" }, () -> ::
      div("Production Deploys", { class: "stat-k" })
      div("12", { bind: "deploys", class: "stat-v" })
    ;;)
    div({ class: "stat" }, () -> ::
      div("Self-Host Assertions", { class: "stat-k" })
      div("166", { bind: "checks", class: "stat-v" })
    ;;)
    div({ class: "stat" }, () -> ::
      div("Active Surface", { class: "stat-k" })
      div("paper", { bind: "mode", class: "stat-v" })
    ;;)
  ;;)

  div({ class: "console" }, () -> ::
    div("$ sdev typecheck app.sdev && sdev build-web app.sdev -o dist/index.html", { style: { color: "#c8ff2e" } })
    div("✓ Static types verified · 0 errors · reactive bundle emitted in 1.8 ms", { id: "log-line", style: { color: "#9aa39e", marginTop: "4px" } })
  ;;)

  div({ class: "actions" }, () -> ::
    button("+ Ship Release", () -> ::
      forge n be state_get("deploys") + 1
      state_set("deploys", n)
      dom_text("#log-line", "✓ Release #" + n + " verified & deployed to WebAssembly edge")
    ;;, { class: "btn-lime" })
    button("+ Run Suite (+10)", () -> ::
      state_set("checks", state_get("checks") + 10)
    ;;, { class: "btn-outline" })
    button("Reset Telemetry", () -> ::
      state_set("deploys", 12)
      state_set("checks", 166)
      dom_text("#log-line", "✓ Telemetry reset to baseline")
    ;;, { class: "btn-outline" })
  ;;)
;;)

endpage()
speak("✓ Paper & Ink Studio rendered — inspect it in the WEB panel below!")
`,
  },
  {
    id: '6',
    name: 'sdev-website.sdev',
    content: sdevWebsiteSource,
  },
  {
    id: '3',
    name: 'typecheck-demo.sdev',
    content: `#!sdev v2
# =============================================================================
# Pure-SDEV Static Type Checker & Type Erasure (lang/compiler/typecheck.sdev)
# TypeScript-parity structural shapes, generics, unions & narrowing — in SDEV!
# =============================================================================

use "lang/compiler/typecheck.sdev"

set typed_program to "shape Release {\\n  version: text\\n  checks: num\\n  notes?: text\\n}\\n\\nto format_badge with rel: Release -> text\\n  return rel.version + \\" (\\" + str(rel.checks) + \\" checks)\\"\\nend\\n\\nset current: Release to { version: \\"v2.4\\", checks: 166 }\\nsay format_badge(current)"

say "── 1. Checking valid typed SDEV program ──"
set ok_res to tc_check(typed_program)
say "Status: " + str(ok_res[0]) + " (1 = passed, 0 diagnostics)"
say "Inferred symbol table:"
say tc_format_env(ok_res[2])

say ""
say "── 2. Type erasure (stripped canonical SDEV) ──"
say tc_strip_types(typed_program)

say ""
say "── 3. Catching a static type mismatch before runtime ──"
set broken_program to "set port: num to \\"eighty-eighty\\""
set bad_res to tc_check(broken_program)
say tc_format_diagnostics(bad_res[1])
`,
  },
  {
    id: '4',
    name: 'oce-causal.sdev',
    content: `#!sdev v2
# =============================================================================
# Observational Causal Engine (OCE) & Linear Byte Arenas
# Pure SDEV v2 — runs identically on WASM Seed VM and zero-libc x86-64
# =============================================================================

use "lang/stdlib/v2/bits.sdev"
use "lang/stdlib/v2/mem.sdev"
use "lang/stdlib/v2/oce.sdev"

say "── 1. MDL Sequence Law Discovery ──"
set telemetry to [14, 21, 28, 35, 42, 49]
set law to oce_sequence_rule(telemetry)
set forecast to oce_sequence_next(telemetry, law)
say "Observed (°C):  14, 21, 28, 35, 42, 49"
say "Discovered Δ:   +" + str(law[1]) + " per step"
say "Next forecast:  " + str(forecast) + " °C"

say ""
say "── 2. Causal World-Model Intervention (Free Fall) ──"
set m to oce_create()
set attrs to ["supported", "pos_z", "vel_z", "density", "x", "vx", "mass", "near"]
set _ to oce_medium(m, 3, 12)
set floor_id to oce_entity(m)
set sphere_id to oce_entity(m)

set env_row to [0, 0, 0, 12, 0, 0, 0, 0]
set floor_row to [1, 0, 0, 50, 0, 0, 10, 0]
set ball_row to [1, 160, 0, 50, 0, 0, 10, 0]
set world to [env_row, floor_row, ball_row]
set _ to oce_observe(m, world)

# Intervene: release support on sphere and observe 5 timesteps
set ball_row[0] to 0
set _ to oce_intervene(m, sphere_id, 0, 0)
set step to 0
while step < 5
  set v to ball_row[2]
  set ball_row[2] to v - 10
  set ball_row[1] to ball_row[1] + v
  set _ to oce_observe(m, world)
  set step to step + 1
end

say oce_describe(m, attrs)
say "Causal model MDL size: " + str(oce_mdl_bits(m) / 8) + " bytes"

say ""
say "── 3. Zero-Copy Binary Packet Arena ──"
set packet to mem_arena(6)
set _ to mem_put_u8(packet, 0, 83)
set _ to mem_put_u8(packet, 1, 68)
set _ to mem_put_i16(packet, 2, 2026)
set _ to mem_put_i16(packet, 4, forecast)
say "Arena hex [0..5]: " + mem_hex(packet, 0, 6)
`,
  },
  {
    id: '2',
    name: 'graphics.sdev',
    content: `// =============================================================================
// Paper & Ink Generative Orbital Poster — Opens in the CANVAS Tab
// =============================================================================

canvas(440, 440)
clear("#0e1110")

// Subtle architectural grid lines
stroke("#1b211f", 1)
forge g be 40
cycle g < 440 ::
  line(g, 0, g, 440)
  line(0, g, 440, g)
  g be g + 40
;;

// Outer editorial frame
noFill()
stroke("#2c3531", 1.5)
rect(20, 20, 400, 400, 14)

// Parametric Lissajous / orbital crown in Lime & Emerald
forge i be 0
cycle i < 36 ::
  forge a be (i / 36) * 2 * PI
  forge ox be 220 + cos(a) * 86
  forge oy be 205 + sin(a) * 86
  ponder i % 3 equals 0 ::
    stroke("#c8ff2e", 1.4)
  ;; otherwise ::
    stroke("#1f7a5a", 1.0)
  ;;
  noFill()
  circle(ox, oy, 46)
  i be i + 1
;;

// Center focal emblem
fill("#c8ff2e")
noStroke()
circle(220, 205, 10)

fill("#f7f6f2")
text("SDEV · PAPER & INK · GENERATIVE STUDIO", 72, 402, 13)
`,
  },
  {
    id: '8',
    name: 'ui-app.sdev',
    content: `// =============================================================================
// Interactive Desktop Studio — Opens in the APP Tab
// =============================================================================

window("SDEV Release Control", 460, 360)
uiset("passed", 166)
uiset("channel", "Prism v2 · WebAssembly Seed")

heading("Toolchain Release Control", 2)
paragraph("Native desktop widget tree driven directly by live SDEV closures.")

group("Active Target & Gate")
  label("@channel")
  input("channel", "Target build channel...")
  progress("@passed", 200)
  row()
    button("-10 Checks", () -> ::
      forge next be max(0, uiget("passed") - 10)
      uiset("passed", next)
      speak("Checks ->", next)
    ;;, "outline")
    button("Reset (166)", () -> ::
      uiset("passed", 166)
      uiset("channel", "Prism v2 · WebAssembly Seed")
      speak("Baseline restored: 166/166")
    ;;, "secondary")
    button("+10 Checks", () -> ::
      forge next be min(200, uiget("passed") + 10)
      uiset("passed", next)
      speak("Checks ->", next)
    ;;)
  endrow()
endgroup()
endwindow()
`,
  },
  {
    id: '5',
    name: 'syntax-free.sdev',
    content: `// =============================================================================
// No-Syntax SDEV — Read Deterministically by lang/agent/understander.sdev
// Write plain English or Python/JS muscle memory; SDEV compiles your intent.
// =============================================================================

def latencyScore(ms):
  if ms < 5:
    return "⚡ sub-5ms (" + str(ms) + " ms)"
  return "✓ fast (" + str(ms) + " ms)"

let samples = [1.4, 2.8, 6.2, 3.1]
set total to 0

for t in samples:
  total = total + t
  print(latencyScore(t))

let avg = round(total / 4 * 100) / 100
show "Average execution time: " + str(avg) + " ms"
`,
  },
  {
    id: '99',
    name: 'blink.sdev',
    content: `// =============================================================================
// Arduino Uno — Smart Status Beacon & Serial Telemetry
// Open the Hardware panel (USB icon) to run on the Virtual Breadboard
// Simulator or flash directly over WebSerial!
// =============================================================================

board "uno" {
  conjure setup() {
    pin 13 be output
    serial begin 9600
    serial println "SDEV Firmware v2.0 booted"
  }

  conjure loop() {
    pin 13 write high
    serial println "telemetry: status=ACTIVE led=HIGH"
    wait 400
    pin 13 write low
    serial println "telemetry: status=IDLE led=LOW"
    wait 400
  }
}
`,
  },
  {
    id: '100',
    name: 'cortex-audit.sdev',
    content: `#!sdev cortex

enum Tier {
  Fast
  Strong
}

/// Checked contract for a model task evaluation.
schema EvalSummary {
  task: text
  passed: int
  total: int
  tier: Tier
}

/// Compute pass ratio and verify non-empty suite.
fn pass_rate(s: EvalSummary) -> Result[num] {
  if s.total <= 0 {
    return Err(Error { code: "E_EMPTY", message: "suite {s.task} has zero cases" })
  }
  return Ok(to_num(s.passed) / to_num(s.total))
}

fn main() -> Result[none] effects [io] {
  let suite = EvalSummary { task: "structured-json", passed: 19, total: 20, tier: Tier.Fast }
  let ratio = pass_rate(suite)?
  print("▸ sdev Cortex ready · {suite.task} ({suite.tier}) -> {ratio}")
  return Ok(none)
}
`,
  },
];

export const SNIPPETS: Record<string, string> = {
  'v2-fn': '#!sdev v2\nto compute with n\n  return n * 2\nend\nsay str(compute(21))\n',
  'v2-kind': '#!sdev v2\nkind Service\n  to start with self name\n    set self.name to name\n    return 0\n  end\n  to status with self\n    return self.name + " · online"\n  end\nend\nset svc to new Service()\nsvc.start("edge-api")\nsay svc.status()\n',
  'v2-closure': '#!sdev v2\nto scaler with k\n  return make with x capture k\n    return x * k\n  end\nend\nset times10 to scaler(10)\nsay str(call times10(42))\n',
  'v2-oce': '#!sdev v2\nuse "lang/stdlib/v2/oce.sdev"\nset seq to [10, 17, 24, 31]\nset rule to oce_sequence_rule(seq)\nsay "Next: " + str(oce_sequence_next(seq, rule))\n',
  'v2-typecheck': '#!sdev v2\nuse "lang/compiler/typecheck.sdev"\nset res to tc_check("set count: num to 42")\nsay "Typecheck ok: " + str(res[0])\n',
  'cortex-result': '#!sdev cortex\n\nfn parse_int(s: text) -> Result[int] {\n  if !is_digits(s) {\n    return Err(Error { code: "E_PARSE", message: "invalid int: {s}" })\n  }\n  return Ok(to_int(s))\n}\n\nfn main() -> Result[none] effects [io] {\n  let n = parse_int("42")?\n  print("Parsed: {n}")\n  return Ok(none)\n}\n',
  'ai-compact': '!#ai\nk LIMIT = 5\nv total = 0\neach n in [10, 20, 30] {\n  total += n\n}\np("Total: " + total)\n',
  'hello': 'speak("Hello, World!")\n',
  'forge': 'forge name be "sdev"\n',
  'conjure': 'conjure greet(who) ::\n  yield "Hello, " + who + "!"\n;;\n',
  'ponder': 'ponder x > 0 ::\n  speak("positive")\n;; otherwise ::\n  speak("zero or negative")\n;;\n',
  'canvas': 'canvas(400, 400)\nclear("#0e1110")\nstroke("#c8ff2e", 2)\nnoFill()\ncircle(200, 200, 90)\n',
  'web-page': 'page("Paper & Ink App", { theme: "sdev-dark" })\n  web_state({ count: 0 })\n  div({ class: "max-w-xl mx-auto p-6" }, () -> ::\n    span("Built in SDEV", { class: "pill mb-3" })\n    h1("Editorial Web App")\n    div("0", { bind: "count", class: "text-4xl font-bold my-4" })\n    button("+1", () -> :: state_set("count", state_get("count") + 1) ;;, { class: "btn btn-primary" })\n  ;;)\nendpage()\n',
  'board-uno': 'board "uno" {\n  conjure setup() {\n    pin 13 be output\n    serial begin 9600\n  }\n  conjure loop() {\n    pin 13 write high\n    wait 500\n    pin 13 write low\n    wait 500\n  }\n}\n',
};

let idCounter = 100;
export const nextFileId = () => String(++idCounter);

export function uniqueUntitled(files: IdeFile[]): string {
  const names = new Set(files.map((f) => f.name));
  if (!names.has('untitled.sdev')) return 'untitled.sdev';
  let n = 2;
  while (names.has(`untitled-${n}.sdev`)) n++;
  return `untitled-${n}.sdev`;
}
