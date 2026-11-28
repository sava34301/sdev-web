import { Lexer } from '@/lang/core/lexer';
import { Parser } from '@/lang/core/parser';
import { Interpreter } from '@/lang/runtime/interpreter';
import { Compiler } from '@/lang/runtime/compiler';
import { disassemble } from '@/lang/runtime/bytecode';
import { executeV2 } from '@/lang/runtime/executor';
import { SdevError } from '@/lang/core/errors';
import { understand, isAiDialect, aiToSdev, asWritten, parses, type AgentNote } from '@/lang/agent';
import { stripBoardBlocks } from '@/lang/hardware/strip';
import { extractBoardBlock, transpileBoard } from '@/lang/hardware/transpile';
import { findBoardById, BOARDS } from '@/lang/hardware/board-db';
import { createGraphicsBuiltins, type GraphicsCommand, type TurtleState } from '@/lang/stdlib/graphics';
import { createWebBuiltins, bindWebBuiltinsToEnv, type WebState } from '@/lang/stdlib/web';

export type SdevEdition = 'v2-wasm' | 'no-syntax' | 'ai-dialect' | 'v1';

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
  const head = code.split('\n', 10);
  for (const raw of head) {
    const line = raw.trim();
    if (!line) continue;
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

function executeCanonicalV1(source: string): {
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
export function runSdev(code: string): RunResult {
  const t0 = performance.now();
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
  if (ai) {
    const canon = aiToSdev(code);
    const aiRun = executeCanonicalV1(canon);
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
    const r = executeCanonicalV1(written);
    return { ...r, ms: performance.now() - t0, edition: 'v1', understoodSource: written, changed: false, notes: [] };
  }

  const first = executeCanonicalV1(u.source);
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
    const fallback = executeCanonicalV1(written);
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
export async function runSdevAsync(code: string): Promise<RunResult> {
  if (code.trimStart().startsWith('#!sdev v2')) {
    const t0 = performance.now();
    const u = understand(code);
    const v2 = await executeV2(code);
    return {
      lines: v2.output,
      commands: [],
      web: null,
      error: v2.success ? undefined : (v2.error ?? 'Prism v2 execution failed'),
      ms: performance.now() - t0,
      edition: 'v2-wasm',
      understoodSource: u.changed ? u.source : undefined,
      changed: u.changed,
      notes: u.notes,
    };
  }
  return runSdev(code);
}

/** Compiles sdev source (or its understood canonical form) to stack-VM bytecode disassembly. */
export function compileSdevBytecode(code: string): BytecodeResult {
  if (code.trimStart().startsWith('#!sdev v2')) {
    return {
      disasm: [
        '; Prism v2 (#!sdev v2) — Self-Hosted Toolchain Pipeline',
        '; -----------------------------------------------------',
        '; 1. lang/compiler/lexer.sdev    → token stream in linear memory',
        '; 2. lang/compiler/parser.sdev   → flat AST arena',
        '; 3. lang/compiler/codegen.sdev  → stage-0 stack bytecode + string pool',
        '; 4. public/wasm/sdev-seed.wasm  → ~1,700-line hand-written WAT VM',
        ';    (or bin/sdev.mjs build      → zero-libc x86-64 ELF / Windows PE)',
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
    return { disasm: disassemble(chunk) };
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
kind Sensor
  to start with self base
    set self.base to base
    return 0
  end
  to sample with self step
    return self.base + step * 3
  end
end

to average with items
  return sum(items) / length(items)
end

set probe to new Sensor()
probe.start(20)
set readings to [probe.sample(0), probe.sample(1), probe.sample(2), probe.sample(3)]
say "Prism v2 on sdev-seed.wasm"
say "Readings (°C): " + join([str(readings[0]), str(readings[1]), str(readings[2]), str(readings[3])], ", ")
say "Mean (°C): " + str(average(readings))`,
  },
  {
    id: 'no-syntax',
    name: 'no-syntax.sdev',
    code: `// No-Syntax sdev — write in plain English or Python/JS habits.
// Click the "Canonical" tab on the right to see how sdev reads it!
let prices = [18, 29, 42, 15, 34]
set total to 0

for p in prices:
  if p > 24:
    total = total + p
    print("Keeping item: $" + str(p))

show "Filtered total = $" + str(total)`,
  },
  {
    id: 'compact-ai',
    name: 'sdev-ai.sdev',
    code: `!#ai
// sdev:ai (!#ai) — ultra-compact, low-token syntax (ai-dialect.sdev)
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
p("Fibonacci 0..7 → " + str(seq))`,
  },
  {
    id: 'hello',
    name: 'hello.sdev',
    code: `forge name be "Ada"\nspeak("Hello, " + name + "!")\n\nforge total be 12 * 4\nspeak("12 × 4 = " + total)`,
  },
  {
    id: 'pipe',
    name: 'pipe.sdev',
    code: `forge scores be [42, 88, 95, 67, 100, 73]\n\nforge curved be scores\n  |> sift(x -> x >= 70)\n  |> each(x -> "★ " + x)\n  |> weave(" · ")\n\nspeak(curved)`,
  },
  {
    id: 'canvas',
    name: 'canvas.sdev',
    code: `canvas(360, 260)\nclear("#0e100f")\n\nforge i be 0\ncycle i < 24 ::\n  forge angle be (i / 24) * 2 * PI\n  forge x be 180 + cos(angle) * 76\n  forge y be 130 + sin(angle) * 76\n  stroke("#c8ff2e", 1.5)\n  circle(x, y, 36)\n  i be i + 1\n;;\n\nfill("#3ddc97")\ncircle(180, 130, 8)`,
  },
  {
    id: 'webpage',
    name: 'web.sdev',
    code: `page("Built in sdev")\nstyle("body { font-family: system-ui, sans-serif; background: #f6f4ef; color: #13161b; padding: 28px; margin: 0 } .badge { display: inline-block; background: #c8ff2e; color: #13161b; padding: 4px 12px; border-radius: 99px; font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase } h1 { font-size: 32px; letter-spacing: -0.03em; margin: 14px 0 8px } p { color: #525860; line-height: 1.6; margin: 0 }")\nraw("<span class='badge'>Live HTML DSL</span>")\ntag("h1", "Web pages as plain sdev.")\ntag("p", "Every tag, style rule and interaction compiles right in your browser.")\nendpage()`,
  },
  {
    id: 'oce-sensor',
    name: 'oce-sensor.sdev',
    code: `// Virtual Arduino temperature sensor + OCE trend discovery\n// No hand-written curve-fitting math — OCE discovers the law live.\nforge readings be [20, 23, 26, 29, 32, 35]\nforge rule be oce_sequence_rule(readings)\nforge nextTemp be oce_sequence_next(readings, rule)\n\nspeak("Virtual Arduino readings (°C): " + str(readings))\nspeak("OCE discovered rule: " + str(rule))\nspeak("Predicted next reading: " + str(nextTemp) + " °C")`,
  },
  {
    id: 'oce-ball',
    name: 'oce-ball.sdev',
    code: `// 2D Canvas + OCE: learn gravity from observations instead of coding g = 9.8\nforge m be oce_create()\nforge names be ["supported", "pos_z", "vel_z", "density", "x", "vx", "mass", "near"]\noce_medium(m, 3, 12)\nforge ground be oce_entity(m)\nforge ball be oce_entity(m)\nforge w be [[0,0,0,12,0,0,0,0], [1,0,0,50,0,0,10,0], [1,180,0,50,0,0,10,0]]\n\noce_observe(m, w)\nw[2][0] be 0\noce_intervene(m, ball, 0, 0)\n\ncanvas(360, 220)\nclear("#0e100f")\nforge t be 0\ncycle t < 6 ::\n  forge v be w[2][2]\n  w[2][2] be v - 10\n  w[2][1] be w[2][1] + v\n  oce_observe(m, w)\n  fill("#c8ff2e")\n  circle(48 + t * 52, 200 - w[2][1], 9)\n  t be t + 1\n;;\nspeak(oce_describe(m, names))\nspeak("Model size: " + str(floor_div(oce_mdl_bits(m), 8)) + " bytes")`,
  },
];
