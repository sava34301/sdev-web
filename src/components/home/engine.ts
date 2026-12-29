import { Lexer } from '@/lang/core/lexer';
import { Parser } from '@/lang/core/parser';
import { Interpreter } from '@/lang/runtime/interpreter';
import { Compiler } from '@/lang/runtime/compiler';
import { disassemble } from '@/lang/runtime/bytecode';
import { executeV2, executeCortex } from '@/lang/runtime/executor';
import {
  compileCortexFlexible,
  hasCortexShebang,
  hasCortexSyntax,
} from '@/lang/cortex/mixed';
import { formatDiagnostic as formatCortexDiag, isCortex } from '@/lang/cortex';
import { SdevError } from '@/lang/core/errors';
import { understand, isAiDialect, aiToSdev, asWritten, parses, type AgentNote } from '@/lang/agent';
import { stripBoardBlocks } from '@/lang/hardware/strip';
import { classicExtended } from '@/lang/tools/classic-extended';
import { guardEnvironment, refusalFor, type Permission } from '@/lang/permissions';
import { extractBoardBlock, transpileBoard } from '@/lang/hardware/transpile';
import { findBoardById, BOARDS } from '@/lang/hardware/board-db';
import { createGraphicsBuiltins, type GraphicsCommand, type TurtleState } from '@/lang/stdlib/graphics';
import { createWebBuiltins, bindWebBuiltinsToEnv, type WebState } from '@/lang/stdlib/web';

export type SdevEdition = 'cortex' | 'v2-wasm' | 'no-syntax' | 'ai-dialect' | 'v1';

export interface RunResult {
  lines: string[];
  error?: string;
  ms: number;
  commands: GraphicsCommand[];
  web?: WebState | null;
  edition?: SdevEdition;
  understoodSource?: string;
  changed?: boolean;
  notes?: AgentNote[];
}

export interface BytecodeResult {
  disasm: string;
  error?: string;
}

export interface UnderstandingPreview {
  edition: SdevEdition;
  canonical: string;
  changed: boolean;
  notes: AgentNote[];
  unresolved: number[];
  arduinoCpp?: string | null;
  boardLabel?: string | null;
}

export function detectEdition(code: string): SdevEdition {
  if (isCortex(code) || hasCortexShebang(code) || hasCortexSyntax(code)) return 'cortex';
  const head = code.split('\n', 10);
  for (const raw of head) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#!sdev cortex')) return 'cortex';
    if (line.startsWith('#!sdev v2')) return 'v2-wasm';
    if (line.startsWith('#!sdev v1')) return 'v1';
    break;
  }
  if (isAiDialect(code)) return 'ai-dialect';
  const written = asWritten(code);
  const u = understand(code);
  if (u.changed && u.source.trim() !== written.trim()) return 'no-syntax';
  return 'v1';
}

export function editionLabel(edition?: SdevEdition): string {
  switch (edition) {
    case 'cortex':
      return 'sdev Cortex · Typed → WASM Seed VM';
    case 'v2-wasm':
      return 'Prism v2 · WASM Seed VM';
    case 'no-syntax':
      return 'No-Syntax · understander.sdev';
    case 'ai-dialect':
      return 'sdev:ai · Compact (!#ai)';
    default:
      return 'Classic v1 · Interpreter';
  }
}

/** Options for running someone else's shared program. */
export interface RunOptions {
  /** Host groups the program declared (`// needs …`); omit for your own code. */
  permissions?: readonly Permission[];
}

function executeCanonicalV1(source: string, permissions?: readonly Permission[]): {
  lines: string[];
  commands: GraphicsCommand[];
  web: WebState | null;
  error?: string;
} {
  const lines: string[] = [];
  const commands: GraphicsCommand[] = [];
  let turtle: TurtleState = { x: 200, y: 200, angle: -90, penDown: true, color: '#0A7150', width: 2 };
  let web: WebState | null = null;
  try {
    const cleaned = stripBoardBlocks(source);
    if (!cleaned.trim()) {
      return { lines, commands, web };
    }
    const ast = new Parser(new Lexer(cleaned, { sourceLanguage: 'auto' }).tokenize()).parse();
    const it = new Interpreter((msg) => lines.push(msg));
    const env = it.getGlobalEnv();
    createGraphicsBuiltins((c) => commands.push(c), () => turtle, (s) => { turtle = { ...turtle, ...s }; }).forEach((fn, name) => env.define(name, fn));
    bindWebBuiltinsToEnv(env, createWebBuiltins((s) => {
      web = { ...s, head: [...s.head], stack: s.stack.map((b) => [...b]), css: [...s.css], js: [...s.js], moduleJs: [...(s.moduleJs ?? [])] };
    }));
    if (permissions) guardEnvironment(env, permissions);
    it.interpret(ast);
    return { lines, commands, web };
  } catch (e) {
    return { lines, commands, web, error: e instanceof SdevError ? e.message : e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Inspect how sdev's code understander (`understander.sdev` + hardware reader)
 * translates freeform / no-syntax / `!#ai` / loose `board` code into canonical sdev
 * (and Arduino C++ when a board block is present).
 */
export function inspectUnderstanding(code: string): UnderstandingPreview {
  if (isCortex(code) || hasCortexShebang(code)) {
    const r = compileCortexFlexible({
      file: 'playground.sdev',
      source: code,
      allowMissingHeader: true,
    });
    const errs = r.diagnostics.filter((d) => d.severity === 'error');
    return {
      edition: 'cortex',
      canonical: r.ok && r.v2 ? r.v2 : errs.map((d) => `// ${formatCortexDiag(d)}`).join('\n') + '\n\n' + code,
      changed: Boolean(r.ok && r.v2),
      notes: r.ok
        ? [{ line: 1, from: '#!sdev cortex', to: '#!sdev v2', why: 'typechecked, effect-checked & lowered by Cortex compiler', source: 'rules' }]
        : errs.map((d) => ({ line: d.span.line, from: d.code, to: d.fix?.text ?? 'diagnostic', why: d.message, source: 'rules' as const })),
      unresolved: errs.map((d) => d.span.line),
      arduinoCpp: null,
      boardLabel: null,
    };
  }
  if (code.trimStart().startsWith('#!sdev v2')) {
    const u = understand(code);
    return {
      edition: 'v2-wasm',
      canonical: u.changed ? u.source : code,
      changed: u.changed,
      notes: u.notes,
      unresolved: u.unresolved,
      arduinoCpp: null,
      boardLabel: null,
    };
  }
  const ai = isAiDialect(code);
  if (ai) {
    const canon = aiToSdev(code);
    if (parses(canon)) {
      return {
        edition: 'ai-dialect',
        canonical: canon,
        changed: true,
        notes: [{ line: 1, from: '!#ai', to: 'canonical sdev', why: 'translated deterministically by lang/agent/ai-dialect.sdev', source: 'rules' }],
        unresolved: [],
        arduinoCpp: null,
        boardLabel: null,
      };
    }
  }
  const u = understand(code);
  let arduinoCpp: string | null = null;
  let boardLabel: string | null = null;
  const blk = extractBoardBlock(u.source);
  if (blk) {
    const board = findBoardById(blk.boardId) ?? BOARDS[0];
    if (board) {
      boardLabel = board.label;
      arduinoCpp = transpileBoard(blk, board).ino;
    }
  }
  return {
    edition: ai ? 'ai-dialect' : u.changed ? 'no-syntax' : 'v1',
    canonical: u.source,
    changed: u.changed || ai,
    notes: u.notes,
    unresolved: u.unresolved,
    arduinoCpp,
    boardLabel,
  };
}

/** Synchronous runner for v1, `!#ai`, and rule-understood No-Syntax code (respecting `asWritten()`). */
export function runSdev(code: string, opts: RunOptions = {}): RunResult {
  const t0 = performance.now();
  const refused = opts.permissions ? refusalFor(code, opts.permissions) : null;
  if (refused) return { lines: [], commands: [], web: null, error: refused, ms: performance.now() - t0, edition: detectEdition(code) };
  const run = (src: string) => executeCanonicalV1(src, opts.permissions);
  if (isCortex(code)) {
    return {
      lines: [],
      commands: [],
      web: null,
      edition: 'cortex',
      error: 'sdev Cortex compiles to v2 and executes asynchronously on the WebAssembly Seed VM — press Run to execute.',
      ms: performance.now() - t0,
    };
  }
  if (code.trimStart().startsWith('#!sdev v2')) {
    return {
      lines: [],
      commands: [],
      web: null,
      edition: 'v2-wasm',
      error: 'Prism v2 executes asynchronously on the WebAssembly Seed VM — press Run to execute.',
      ms: performance.now() - t0,
    };
  }
  const ai = isAiDialect(code);
  if (classicExtended(code) !== null) {
    return {
      lines: [], commands: [], web: null, edition: ai ? 'ai-dialect' : 'v1',
      error: 'Programs with records, tasks or tests are compiled for the WebAssembly Seed VM — press Run to execute.',
      ms: performance.now() - t0,
    };
  }
  if (ai) {
    const canon = aiToSdev(code);
    const aiRun = run(canon);
    if (!aiRun.error) {
      return {
        ...aiRun,
        ms: performance.now() - t0,
        edition: 'ai-dialect',
        understoodSource: canon,
        changed: true,
        notes: [{ line: 1, from: '!#ai', to: 'canonical sdev', why: 'translated deterministically by lang/agent/ai-dialect.sdev', source: 'rules' }],
      };
    }
  }
  const written = asWritten(code);
  const u = understand(code);

  // Respect asWritten(): if it was not !#ai and theunderstander didn't change it, run written directly.
  if (!ai && !u.changed) {
    const r = run(written);
    return { ...r, ms: performance.now() - t0, edition: 'v1', understoodSource: written, changed: false, notes: [] };
  }

  const first = run(u.source);
  if (!first.error) {
    return {
      ...first,
      ms: performance.now() - t0,
      edition: ai ? 'ai-dialect' : 'no-syntax',
      understoodSource: u.source,
      changed: true,
      notes: u.notes,
    };
  }

  // Fallback to author's file if the rule rewrite broke a valid program
  if (!ai && parses(written)) {
    const fallback = run(written);
    if (!fallback.error) {
      return { ...fallback, ms: performance.now() - t0, edition: 'v1', understoodSource: written, changed: false, notes: [] };
    }
  }

  return {
    ...first,
    ms: performance.now() - t0,
    edition: ai ? 'ai-dialect' : u.changed ? 'no-syntax' : 'v1',
    understoodSource: u.source,
    changed: u.changed || ai,
    notes: u.notes,
  };
}

/**
 * Full async browser runner:
 *  - `#!sdev v2` compiles via the self-hosted `sdev` compiler (`lexer.sdev` → `parser.sdev` → `codegen.sdev`)
 *    and executes on `sdev-seed.wasm` (`executeV2`).
 *  - No-syntax, `!#ai`, and Classic v1 run through `understand()` + interpreter (with Canvas 2D & Web DSL).
 */
export async function runSdevAsync(code: string, opts: RunOptions = {}): Promise<RunResult> {
  if (opts.permissions) {
    const refused = refusalFor(code, opts.permissions);
    if (refused) return { lines: [], commands: [], web: null, error: refused, ms: 0, edition: detectEdition(code) };
  }
  if (isCortex(code) || hasCortexShebang(code)) {
    const t0 = performance.now();
    const r = await executeCortex(code, { file: 'playground.sdev', permissions: opts.permissions });
    return {
      lines: r.output,
      commands: [],
      web: r.webState ?? null,
      error: r.success ? undefined : (r.error ?? 'sdev Cortex execution failed'),
      ms: performance.now() - t0,
      edition: 'cortex',
      understoodSource: r.understoodSource ?? r.loweredV2,
      changed: Boolean(r.understoodSource || r.loweredV2),
      notes: r.loweredV2
        ? [{ line: 1, from: '#!sdev cortex', to: '#!sdev v2', why: 'typechecked, effect-checked & lowered to canonical sdev v2', source: 'rules' }]
        : [],
    };
  }
  const classic = classicExtended(code);
  if (classic !== null) {
    const t0 = performance.now();
    const r = await executeV2(classic, { agent: false, ...(opts.permissions ? { permissions: opts.permissions } : {}) });
    const ai = isAiDialect(code);
    return {
      lines: r.output,
      commands: [],
      web: r.webState ?? null,
      error: r.success ? undefined : (r.error ?? 'the program stopped'),
      ms: performance.now() - t0,
      edition: ai ? 'ai-dialect' : 'v1',
      understoodSource: ai ? classic : undefined,
      changed: ai,
      notes: ai ? [{ line: 1, from: '!#ai', to: 'canonical sdev', why: 'translated deterministically by lang/agent/ai-dialect.sdev', source: 'rules' }] : [],
    };
  }
  if (code.trimStart().startsWith('#!sdev v2')) {
    const t0 = performance.now();
    const u = understand(code);
    const v2 = await executeV2(code, opts.permissions ? { permissions: opts.permissions } : {});
    return {
      lines: v2.output,
      commands: [],
      web: v2.webState ?? null,
      error: v2.success ? undefined : (v2.error ?? 'Prism v2 execution failed'),
      ms: performance.now() - t0,
      edition: 'v2-wasm',
      understoodSource: u.changed ? u.source : undefined,
      changed: u.changed,
      notes: u.notes,
    };
  }
  return runSdev(code, opts);
}

/** Compiles sdev source (or its understood canonical form) to stack-VM bytecode disassembly. */
export function compileSdevBytecode(code: string): BytecodeResult {
  if (isCortex(code) || hasCortexShebang(code)) {
    const r = compileCortexFlexible({
      file: 'playground.sdev',
      source: code,
      allowMissingHeader: true,
    });
    if (!r.ok || !r.v2) {
      return {
        disasm: '',
        error: r.diagnostics.map((d) => formatCortexDiag(d)).join('\n') || 'Cortex check failed',
      };
    }
    return {
      disasm: [
        '; sdev Cortex (#!sdev cortex) — 100% Self-Hosted Toolchain Pipeline',
        '; -----------------------------------------------------------------',
        '; 1. lang/cortex/compiler/parser.sdev  → LL(1) AST (GBNF-constrained)',
        '; 2. lang/cortex/compiler/checker.sdev → static types, Result[T] & effect grants',
        '; 3. lang/cortex/compiler/lower.sdev   → canonical #!sdev v2',
        '; 4. lang/compiler/codegen.sdev        → WASM Seed VM / zero-libc x86-64 ELF',
        ';',
        '; ── Lowered canonical sdev v2 (emitted by self-hosted cortexc.sdev) ──',
        r.v2.trimEnd(),
      ].join('\n'),
    };
  }
  if (code.trimStart().startsWith('#!sdev v2')) {
    return {
      disasm: [
        '; Prism v2 (#!sdev v2) — Self-Hosted Toolchain Pipeline',
        '; -----------------------------------------------------',
        '; 1. lang/compiler/typecheck.sdev → optional static type checking + erasure',
        '; 2. lang/compiler/lexer.sdev     → token stream in linear memory',
        '; 3. lang/compiler/parser.sdev    → flat AST arena',
        '; 4. lang/compiler/codegen.sdev   → stage-0 stack bytecode + string pool',
        '; 5. public/wasm/sdev-seed.wasm   → ~1,700-line hand-written WAT VM',
        ';    (or bin/sdev.mjs build       → zero-libc x86-64 ELF / Windows PE)',
        ';    (or lang/web/js_codegen.sdev → zero-overhead ES2022 browser modules)',
        ';',
        '; Open in the IDE → Runtime Explorer to inspect raw WASM linear memory',
        '; and hex bytecode bytes emitted by codegen.sdev.',
      ].join('\n'),
    };
  }
  try {
    const target = isAiDialect(code) ? understand(code).source : (() => {
      const u = understand(code);
      return u.changed ? u.source : code;
    })();
    const ast = new Parser(new Lexer(stripBoardBlocks(target), { sourceLanguage: 'auto' }).tokenize()).parse();
    const chunk = new Compiler().compile(ast);
    return { disasm: disassemble(chunk.entry) };
  } catch (e) {
    return { disasm: '', error: e instanceof SdevError ? e.message : String(e) };
  }
}

export function openInIde(src: string, name: string, navigate: (to: string) => void) {
  sessionStorage.setItem('sdev:imported_code', src);
  sessionStorage.setItem('sdev:imported_name', name);
  navigate('/ide');
}

export const HOME_EXAMPLES = [
  {
    id: 'prism-v2',
    name: 'prism-v2.sdev',
    code: `#!sdev v2
# Prism v2 — self-hosted on the WebAssembly Seed VM
kind RuntimeNode
  to start with self name base_ms
    set self.name to name
    set self.base_ms to base_ms
    return 0
  end
  to report with self
    return self.name + " · " + str(self.base_ms) + " ms"
  end
end

kind WasmEdgeNode extends RuntimeNode
  to report with self
    return super.report() + " (zero-libc seed)"
  end
end

to make_sla_gate with limit
  return make with ms capture limit
    if ms > limit
      throw "exceeded " + str(limit) + " ms SLA (" + str(ms) + " ms)"
    end
    return limit - ms
  end
end

set edge to new WasmEdgeNode()
edge.start("sdev-seed.wasm", 2)
say "▸ " + edge.report()

set check_sla to make_sla_gate(10)
for each sample in [2, 6, 14]
  attempt
    say "  ✓ " + str(sample) + " ms OK (" + str(call check_sla(sample)) + " ms spare)"
  rescue err
    say "  ! Alert: " + err
  end
end`,
  },
  {
    id: 'cortex',
    name: 'cortex.sdev',
    code: `#!sdev cortex

enum Gate {
  Pass
  Block
}

/// Checked evaluation record for an AI step.
schema StepCheck {
  step: text
  score: int
  gate: Gate
}

fn parse_pts(s: text) -> Result[int] {
  if !is_digits(s) {
    return Err(Error { code: "E_PARSE", message: "not digits: {s}" })
  }
  return Ok(to_int(s))
}

fn verify(step: text, raw: list[text]) -> Result[StepCheck] {
  var total = 0
  for item in raw {
    total += parse_pts(item)?
  }
  var gate = Gate.Block
  if total >= 80 {
    gate = Gate.Pass
  }
  return Ok(StepCheck { step: step, score: total, gate: gate })
}

fn main() -> Result[none] effects [io] {
  let ok = verify("schema-output", ["30", "35", "25"])?
  print("▸ {ok.step} -> {ok.score} ({ok.gate})")

  match verify("malformed-row", ["50", "oops"]) {
    Ok(c) => print("▸ {c.step} -> {c.score}")
    Err(e) => print("! {e.code}: {e.message}")
  }
  return Ok(none)
}
`,
  },
  {
    id: 'webpage',
    name: 'paper-web.sdev',
    code: `// Paper & Ink Interactive Web App — renders live in the preview!
page("Paper & Ink Studio")
web_state({ deploys: 24, mode: "paper" })

raw_css(":root { --bg: #f7f6f2; --fg: #0e1110; --muted: #58605c; --card: #ffffff; --line: rgba(14,17,16,0.14); --lime: #c8ff2e; --em: #106d4e; }")
raw_css("body[data-mode='ink'] { --bg: #0e1110; --fg: #f4f3ee; --muted: #9aa39e; --card: #161b19; --line: rgba(244,243,238,0.16); --em: #3ddc97; }")
style("body", { fontFamily: "system-ui, -apple-system, sans-serif", background: "var(--bg)", color: "var(--fg)", padding: "20px 22px", margin: 0, transition: ".2s" })
style(".row", { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 })
style(".badge", { display: "inline-block", background: "var(--lime)", color: "#0e1110", padding: "3px 10px", borderRadius: 99, fontSize: 10, fontWeight: 800, letterSpacing: ".09em", textTransform: "uppercase" })
style("h1", { fontSize: 26, letterSpacing: "-0.03em", lineHeight: 1.05, margin: "12px 0 6px", fontWeight: 800 })
style(".serif", { fontFamily: "Georgia, serif", fontStyle: "italic", fontWeight: 400, color: "var(--em)" })
style(".card", { marginTop: 14, background: "var(--card)", border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px" })
style(".btn", { borderRadius: 99, border: "1px solid var(--line)", background: "transparent", color: "var(--fg)", padding: "6px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" })
style(".btn-lime", { background: "var(--lime)", color: "#0e1110", border: 0 })

div({ class: "row" }, () -> ::
  span("● Pure SDEV Web DSL", { class: "badge" })
  button("Paper / Ink", () -> ::
    forge next be "ink"
    ponder state_get("mode") equals "ink" :: next be "paper" ;;
    state_set("mode", next)
    dom_attr("body", "data-mode", next)
  ;;, { class: "btn" })
;;)

h1(raw("Editorial UI, <span class='serif'>built in sdev.</span>"))
p("Reactive state, CSS tokens, and handlers compile right in your browser.", { style: { color: "var(--muted)", fontSize: "13px", margin: "0" } })

div({ class: "card row" }, () -> ::
  div(() -> ::
    div("LIVE EDGE DEPLOYS", { style: { fontSize: "10px", letterSpacing: ".1em", color: "var(--muted)", fontWeight: "700" } })
    div("24", { bind: "deploys", style: { fontSize: "24px", fontWeight: "800" } })
  ;;)
  button("+ Ship Build", () -> :: state_set("deploys", state_get("deploys") + 1) ;;, { class: "btn btn-lime" })
;;)
endpage()`,
  },
  {
    id: 'typecheck',
    name: 'typecheck.sdev',
    code: `#!sdev v2
# Pure-SDEV static type checker (lang/compiler/typecheck.sdev)
use "lang/compiler/typecheck.sdev"

set src to "shape Artifact {\\n  target: text\\n  kb: num\\n}\\n\\nto label_of with a: Artifact -> text\\n  return a.target + \\" (\\" + str(a.kb) + \\" KB)\\"\\nend\\n\\nset seed: Artifact to { target: \\"wasm32\\", kb: 8 }"

set res to tc_check(src)
say "Typecheck status: " + str(res[0]) + " (0 errors)"
say tc_format_env(res[2])`,
  },
  {
    id: 'no-syntax',
    name: 'no-syntax.sdev',
    code: `// No-Syntax sdev — write plain English or Python/JS habits.
// Click "Canonical" on the right to inspect understander.sdev's reading!
def gradeLatency(ms):
  if ms < 5:
    return "⚡ sub-5ms (" + str(ms) + " ms)"
  return "✓ nominal (" + str(ms) + " ms)"

let samples = [1.8, 3.2, 7.4, 2.6]
set total to 0

for t in samples:
  total = total + t
  print(gradeLatency(t))

let avg = total / 4
show "Mean latency = " + str(avg) + " ms"`,
  },
  {
    id: 'compact-ai',
    name: 'sdev-ai.sdev',
    code: `!#ai
// sdev:ai (!#ai) — deterministic low-token dialect (ai-dialect.sdev)
k LIMIT = 8
f fib(n) {
  ? n <= 1 {
    r n
  }
  r fib(n - 1) + fib(n - 2)
}

v seq = []
v i = 0
w i < LIMIT {
  seq = seq + [fib(i)]
  i += 1
}
p("Fibonacci 0..7 → " + str(seq))
p("Sum of series  → " + str(sum(seq)))`,
  },
  {
    id: 'oce-ball',
    name: 'oce-causal.sdev',
    code: `// 2D Canvas + OCE: discover free-fall law from observations (no hardcoded g!)
forge m be oce_create()
forge names be ["supported", "pos_z", "vel_z", "density", "x", "vx", "mass", "near"]
oce_medium(m, 3, 12)
forge ground be oce_entity(m)
forge ball be oce_entity(m)
forge w be [[0,0,0,12,0,0,0,0], [1,0,0,50,0,0,10,0], [1,180,0,50,0,0,10,0]]

oce_observe(m, w)
w[2][0] be 0
oce_intervene(m, ball, 0, 0)

canvas(360, 220)
clear("#0e1110")
stroke("#222a27", 1)
line(20, 198, 340, 198)

forge t be 0
cycle t < 6 ::
  forge v be w[2][2]
  w[2][2] be v - 10
  w[2][1] be w[2][1] + v
  oce_observe(m, w)
  forge px be 48 + t * 52
  forge py be 196 - w[2][1]
  stroke("#1f7a5a", 1.5)
  line(px, 198, px, py)
  fill("#c8ff2e")
  noStroke()
  circle(px, py, 8)
  t be t + 1
;;
speak(oce_describe(m, names))
speak("MDL footprint: " + str(floor_div(oce_mdl_bits(m), 8)) + " bytes")`,
  },
  {
    id: 'canvas',
    name: 'canvas.sdev',
    code: `canvas(360, 260)
clear("#0e1110")

stroke("#1c2320", 1)
line(180, 12, 180, 248)
line(16, 130, 344, 130)

noFill()
forge i be 0
cycle i < 24 ::
  forge angle be (i / 24) * 2 * PI
  forge x be 180 + cos(angle) * 72
  forge y be 130 + sin(angle) * 72
  ponder i % 2 equals 0 ::
    stroke("#c8ff2e", 1.4)
  ;; otherwise ::
    stroke("#1f7a5a", 1.1)
  ;;
  circle(x, y, 34)
  i be i + 1
;;

fill("#c8ff2e")
noStroke()
circle(180, 130, 7)`,
  },
  {
    id: 'pipe',
    name: 'pipe.sdev',
    code: `forge suites be [
  { name: "compiler", pct: 100 },
  { name: "typecheck", pct: 100 },
  { name: "reactive", pct: 98 },
  { name: "draft", pct: 64 }
]

forge report be suites
  |> sift(s -> s.pct >= 95)
  |> each(s -> "✓ " + s.name + " (" + s.pct + "%)")
  |> weave("  ·  ")

speak(report)`,
  },
];
