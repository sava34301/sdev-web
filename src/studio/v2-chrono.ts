/**
 * Seed VM Time-Travel Debugger, Causal "Why?", "What If?", and "OCE Laws" Tracer
 * (`src/studio/v2-chrono.ts`)
 *
 * Brings full chronological step-by-step tracing (`ChronoStep[]`), Live Lens
 * inline annotations (`LiveLensEntry[]`), Prism AST structure (`PrismReport`),
 * dynamic data/control dependency graphs (`DepGraph` for `explainWhy` and
 * `explainWhyOutput`), mid-execution counterfactual interventions
 * (`runV2WhatIfAsync`), and OCE causal law discovery (`discoverTraceLaws`) to:
 *   - `#!sdev v2` programs (including `use "lang/stdlib/v2/..."` modules)
 *   - Extended `#!sdev v2` programs (`record`, `choice`, `match`, traits, tasks)
 *   - Classic Extended programs (`forge`/`be` with `record`, `choice`, `match`)
 *
 * Executes directly on the real WebAssembly Seed VM (`runWasm`) via line-accurate
 * source instrumentation with automatic `opaqueIds` probe downgrade when a value's
 * static type does not implement `show` or uses affine `once` ownership.
 */

import { runWasm } from '@/lang-bridge/wasm-runtime';
import { classicExtended } from '@/lang/tools/classic-extended';
import { lintSdevSource } from '@/lang/tools/linter';
import { readBlocks, type Block } from '@/lang/views/blocks';
import type {
  ChronoStep,
  ChronoVariable,
  LiveLensEntry,
  PrismNode,
  PrismReport,
  StudioRunOptions,
  StudioRunResult,
} from './runner';
import {
  compareRuns,
  parseOverride,
  type DepEvent,
  type DepGraph,
  type WhatIfReport,
} from './why';

export const V2_CHRONO_MARK = '@@sdev-chrono@@';

type ValueShape = 'scalar' | 'text' | 'list' | 'tome' | 'tensor' | 'function' | 'opaque';

type ProbeKind =
  | 'write'
  | 'func_enter'
  | 'param_bind'
  | 'func_return'
  | 'branch'
  | 'loop_turn'
  | 'loop_item'
  | 'output_before'
  | 'output_after'
  | 'stmt';

interface ChronoProbe {
  id: number;
  kind: ProbeKind;
  line: number;
  nodeType: string;
  code: string;
  name?: string;
  fnName?: string;
  reads: string[];
  shape?: ValueShape;
  hasValueLine: boolean;
}

interface V2InterventionSpec {
  name: string;
  exprCode: string;
  /** 1-based dynamic write ordinal for `name` (1 = initial write, m = write active @ step) */
  writeOrdinal: number;
}

interface InstrumentResult {
  instrumentedSource: string;
  probes: ChronoProbe[];
  /** 1-based instrumented line -> 1-based original line */
  origLineMap: number[];
}

const V2_KEYWORDS = new Set([
  'set', 'to', 'say', 'if', 'else', 'while', 'for', 'each', 'in', 'end',
  'return', 'throw', 'break', 'continue', 'use', 'and', 'or', 'not', 'is',
  'true', 'false', 'ref', 'make', 'with', 'returns', 'where', 'of', 'record',
  'choice', 'trait', 'implement', 'match', 'attempt', 'rescue', 'test',
  'together', 'start', 'once', 'number', 'decimal', 'text', 'truth', 'list',
  'forge', 'be', 'speak', 'whisper', 'ponder', 'otherwise', 'cycle', 'iterate',
  'through', 'conjure', 'yield', 'yep', 'nope', 'void', 'also', 'either',
  'equals', 'differs', 'isnt', 'hurl', 'ensure', 'essence', 'extend',
]);

const LIST_CALL_RE = /^(split|keys|values|range|mklist|list_new|list_concat_two|list_push|sort|reverse|map|filter|tensor_shape|tensor_strides|tensor_to_list)\(/;
const TENSOR_CALL_RE = /^tensor_(create|from_nested|full|zeros|ones|arange|eye|transpose|slice_axis|contiguous|reshape|add|sub|mul|div|add_scalar|scale|relu|matmul)\(/;
const TOME_CALL_RE = /^(tome_new|tome_copy)\(/;
const TEXT_CALL_RE = /^(str|text|upper|lower|trim|substr|substring|replace|join|chr|concat|read_file|input|tensor_format|oce_describe|oce_why)\(/;

function stripComment(line: string, isClassic: boolean): string {
  let quoted: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === quoted) quoted = null;
      continue;
    }
    if (ch === '"' || (isClassic && ch === "'")) {
      quoted = ch as '"' | "'";
      continue;
    }
    if (!isClassic && ch === '#') return line.slice(0, i).trimEnd();
    if (isClassic && ch === '/' && line[i + 1] === '/') return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

function bracketDelta(code: string, isClassic: boolean): number {
  let delta = 0;
  let quoted: '"' | "'" | null = null;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === quoted) quoted = null;
      continue;
    }
    if (ch === '"' || (isClassic && ch === "'")) quoted = ch as '"' | "'";
    else if (ch === '(' || ch === '[' || ch === '{') delta++;
    else if (ch === ')' || ch === ']' || ch === '}') delta--;
  }
  return delta;
}

function extractReads(expr: string): string[] {
  const masked = expr
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
  const out: string[] = [];
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)\b(\s*\()?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    const id = m[1];
    const isCall = Boolean(m[2]);
    if (isCall || V2_KEYWORDS.has(id)) continue;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function inferShape(
  expr: string,
  declType: string | null,
  known: Map<string, ValueShape>,
  hasTensorFormat: boolean,
): ValueShape {
  const dt = (declType ?? '').trim();
  if (dt.startsWith('list')) return 'list';
  if (dt === 'text') return 'text';
  if (dt === 'number' || dt === 'decimal' || dt === 'truth') return 'scalar';

  const e = expr.trim();
  if (hasTensorFormat && TENSOR_CALL_RE.test(e)) return 'tensor';
  if (e.startsWith('[')) return 'list';
  if (e.startsWith('{') || e.startsWith('::')) return 'tome';
  if (/^ref\s/.test(e) || /^make\b/.test(e)) return 'function';
  if (TOME_CALL_RE.test(e)) return 'tome';
  if (LIST_CALL_RE.test(e) || TENSOR_CALL_RE.test(e)) return 'list';
  if (e.startsWith('"') || e.startsWith('f"') || TEXT_CALL_RE.test(e)) return 'text';
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(e)) return known.get(e) ?? 'scalar';
  return 'scalar';
}

function splitTopLevelKeyword(rest: string, kw: ' to ' | ' be '): { lhs: string; rhs: string } | null {
  let depth = 0;
  let quoted: '"' | "'" | null = null;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === quoted) quoted = null;
      continue;
    }
    if (ch === '"' || ch === "'") quoted = ch;
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (depth === 0 && rest.startsWith(kw, i)) {
      return { lhs: rest.slice(0, i).trim(), rhs: rest.slice(i + kw.length).trim() };
    }
  }
  return null;
}

interface BlockFrame {
  kind: 'type_decl' | 'func' | 'match' | 'order_test' | 'control';
  fnName?: string;
}

function parseV2Params(headerRest: string): string[] {
  // e.g. `add with a: number, b: number returns number` or `greet with name`
  const noRet = headerRest.replace(/\s+(?:returns|needs|fails|where)\b.*$/, '').trim();
  const withIdx = noRet.indexOf(' with ');
  if (withIdx < 0) return [];
  const rawParams = noRet.slice(withIdx + 6).trim();
  if (!rawParams) return [];
  if (rawParams.includes(',') || rawParams.includes(':')) {
    return rawParams
      .split(',')
      .map((p) => p.trim().split(/[\s:]/)[0]?.trim() ?? '')
      .filter((p) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(p) && p !== 'self');
  }
  return rawParams
    .split(/\s+/)
    .map((p) => p.trim())
    .filter((p) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(p) && p !== 'self');
}

function parseClassicParams(header: string): string[] {
  const m = /\(([^)]*)\)/.exec(header);
  if (!m || !m[1].trim()) return [];
  return m[1]
    .split(',')
    .map((p) => p.trim().split(/[\s:=]/)[0]?.trim() ?? '')
    .filter((p) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(p) && p !== 'self');
}

function emitPrintStmt(indent: string, expr: string, isClassic: boolean): string {
  return isClassic ? `${indent}speak(${expr})` : `${indent}say ${expr}`;
}

function emitProbeLines(
  indent: string,
  probe: ChronoProbe,
  isClassic: boolean,
): string[] {
  const markerLit = JSON.stringify(`${V2_CHRONO_MARK}${probe.id}`);
  const lines = [emitPrintStmt(indent, markerLit, isClassic)];
  if (!probe.hasValueLine || !probe.name) return lines;
  if (isClassic) {
    lines.push(emitPrintStmt(indent, `str(${probe.name})`, true));
    return lines;
  }
  switch (probe.shape) {
    case 'tensor':
      lines.push(emitPrintStmt(indent, `tensor_format(${probe.name})`, false));
      break;
    case 'list':
      lines.push(emitPrintStmt(indent, `"list · " + str(length(${probe.name})) + " items"`, false));
      break;
    case 'tome':
      lines.push(emitPrintStmt(indent, `"tome · " + str(length(${probe.name})) + " keys"`, false));
      break;
    case 'text':
      lines.push(emitPrintStmt(indent, `${probe.name} + ""`, false));
      break;
    default:
      lines.push(emitPrintStmt(indent, `str(${probe.name})`, false));
      break;
  }
  return lines;
}

function instrumentV2Source(
  rawSource: string,
  opaqueIds: ReadonlySet<number>,
  intervention?: V2InterventionSpec,
): InstrumentResult {
  const classicSrc = classicExtended(rawSource);
  const isClassic = classicSrc !== null;
  const workingSource = (classicSrc ?? rawSource).replace(/\r\n/g, '\n');
  const srcLines = workingSource.split('\n');
  const hasTensorFormat =
    /tensor\.sdev"/.test(workingSource) || /\btensor_format\b/.test(workingSource);

  const probes: ChronoProbe[] = [];
  const knownShapes = new Map<string, ValueShape>();
  const outLines: string[] = [];
  const origLineMap: number[] = [];
  const stack: BlockFrame[] = [];

  const pushLine = (text: string, origLine: number) => {
    outLines.push(text);
    origLineMap.push(origLine);
  };

  const addProbe = (p: Omit<ChronoProbe, 'id'>): ChronoProbe => {
    const full: ChronoProbe = { ...p, id: probes.length };
    probes.push(full);
    return full;
  };

  const currentFunc = (): string | undefined => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].kind === 'func') return stack[i].fnName;
    }
    return undefined;
  };

  const inNonExecRegion = (): boolean => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const k = stack[i].kind;
      if (k === 'order_test') return true;
      if (k === 'func') return false;
      if (k === 'type_decl') return true;
    }
    return stack.length > 0 && stack[stack.length - 1].kind === 'match';
  };

  // Find insertion line for `__chrono_wi_0` counter after leading comments/shebang/`use` lines
  let preambleEnd = 0;
  while (preambleEnd < srcLines.length) {
    const t = stripComment(srcLines[preambleEnd], isClassic).trim();
    if (t === '' || t.startsWith('#!') || t.startsWith('!#') || /^use\s+"/.test(t)) {
      preambleEnd++;
    } else {
      break;
    }
  }

  let wiInjected = !intervention;
  let openBrackets = 0;
  let stmtStartLine = 1;
  let accCode = '';

  for (let idx = 0; idx < srcLines.length; idx++) {
    const lineNo = idx + 1;
    const rawLine = srcLines[idx];

    if (!wiInjected && idx === preambleEnd) {
      pushLine(isClassic ? 'forge __chrono_wi_0 be 0' : 'set __chrono_wi_0 to 0', lineNo);
      wiInjected = true;
    }

    const stripped = stripComment(rawLine, isClassic);
    const trimmed = stripped.trim();
    const indent = rawLine.slice(0, rawLine.length - rawLine.trimStart().length);

    if (trimmed === '') {
      pushLine(rawLine, lineNo);
      continue;
    }

    if (openBrackets === 0) {
      stmtStartLine = lineNo;
      accCode = trimmed;
    } else {
      accCode += ' ' + trimmed;
    }
    openBrackets += bracketDelta(stripped, isClassic);
    if (openBrackets > 0) {
      pushLine(rawLine, lineNo);
      continue;
    }
    if (openBrackets < 0) openBrackets = 0;

    const code = accCode;

    // 1. Block closers (`end` or `;;`)
    if ((!isClassic && code === 'end') || (isClassic && (code === ';;' || code.startsWith(';;')))) {
      if (isClassic && /^;;\s*otherwise\b/.test(code)) {
        pushLine(rawLine, lineNo);
        if (!inNonExecRegion()) {
          const condMatch = /^;;\s*otherwise\s+ponder\s+(.+?)\s*::$/.exec(code);
          const p = addProbe({
            kind: 'branch',
            line: stmtStartLine,
            nodeType: 'ElseBranch',
            code,
            fnName: currentFunc(),
            reads: condMatch ? extractReads(condMatch[1]) : [],
            hasValueLine: false,
          });
          for (const pl of emitProbeLines(indent + '  ', p, true)) pushLine(pl, stmtStartLine);
        }
        continue;
      }
      if (isClassic && /^;;\s*(?:rescue|ensure)\b/.test(code)) {
        pushLine(rawLine, lineNo);
        continue;
      }
      stack.pop();
      pushLine(rawLine, lineNo);
      continue;
    }

    // 2. Non-executable type declarations (`record`, `choice`, `trait`, `service`, `layer`, `model`)
    if (
      /^(?:once\s+)?record\s+[A-Z]/.test(code) ||
      /^(?:choice|trait|service|layer|model)\s+[A-Z]/.test(code)
    ) {
      const oneLine = isClassic ? /;;\s*$/.test(code) : /\bend\s*$/.test(code);
      if (!oneLine) stack.push({ kind: 'type_decl' });
      pushLine(rawLine, lineNo);
      continue;
    }

    if (/^(?:implement|kind|essence)\s+/.test(code)) {
      stack.push({ kind: 'type_decl' });
      pushLine(rawLine, lineNo);
      continue;
    }

    if (/^test\s+/.test(code)) {
      const isOrderTest = /\bin\s+any\s+order\b/.test(code);
      stack.push({ kind: isOrderTest ? 'order_test' : 'control' });
      pushLine(rawLine, lineNo);
      continue;
    }

    // 3. Function definitions (`to <name> ...` or `conjure <name>(...) ::`)
    const v2Fn = !isClassic ? /^to\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/.exec(code) : null;
    const clFn = isClassic ? /^(?:default\s+)?conjure\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)::$/.exec(code) : null;
    if (v2Fn || clFn) {
      const inTrait = stack.length > 0 && stack[stack.length - 1].kind === 'type_decl' &&
        srcLines.slice(0, idx).some((l) => /^\s*trait\s+/.test(l)) &&
        !srcLines.slice(0, idx).reverse().find((l) => /^\s*(?:trait|implement|record|kind|end)\b/.test(l))?.trim().startsWith('implement') &&
        !srcLines.slice(0, idx).reverse().find((l) => /^\s*(?:trait|implement|record|kind|end)\b/.test(l))?.trim().startsWith('record') &&
        !srcLines.slice(0, idx).reverse().find((l) => /^\s*(?:trait|implement|record|kind|end)\b/.test(l))?.trim().startsWith('kind');
      if (inTrait) {
        // Trait method signature has no `end` body!
        pushLine(rawLine, lineNo);
        continue;
      }
      const fnName = (v2Fn ? v2Fn[1] : clFn![1]);
      const params = v2Fn ? parseV2Params(v2Fn[2]) : parseClassicParams(clFn![2]);
      stack.push({ kind: 'func', fnName });
      pushLine(rawLine, lineNo);
      if (!inNonExecRegion()) {
        const bodyIndent = indent + '  ';
        const enterProbe = addProbe({
          kind: 'func_enter',
          line: stmtStartLine,
          nodeType: 'FunctionEnter',
          code,
          fnName,
          reads: [],
          hasValueLine: false,
        });
        for (const pl of emitProbeLines(bodyIndent, enterProbe, isClassic)) pushLine(pl, stmtStartLine);
        for (const param of params) {
          const pid = probes.length;
          const isOpq = opaqueIds.has(pid);
          const pBind = addProbe({
            kind: 'param_bind',
            line: stmtStartLine,
            nodeType: 'ParameterBind',
            code: `${param} (param of ${fnName})`,
            name: param,
            fnName,
            reads: [],
            shape: isOpq ? 'opaque' : 'scalar',
            hasValueLine: !isOpq,
          });
          for (const pl of emitProbeLines(bodyIndent, pBind, isClassic)) pushLine(pl, stmtStartLine);
        }
      }
      continue;
    }

    // If inside a non-executable region (`record`/`choice` fields or `in any order` test), emit verbatim
    if (inNonExecRegion()) {
      // Check if we're in a `match` block and hit an arm opener or nested block
      if (stack[stack.length - 1]?.kind === 'match' && /->/.test(code)) {
        if ((isClassic && code.endsWith('::')) || (!isClassic && !/->\s*\S/.test(code))) {
          stack.push({ kind: 'control' });
        }
      } else if (
        (!isClassic && /^(?:if|while|for\s+each|attempt|match|together|start)\b/.test(code)) ||
        (isClassic && /::$/.test(code))
      ) {
        stack.push({ kind: 'control' });
      }
      pushLine(rawLine, lineNo);
      continue;
    }

    // 4. `else if` / `else` in v2
    if (!isClassic && (code === 'else' || code.startsWith('else if '))) {
      pushLine(rawLine, lineNo);
      const cond = code.startsWith('else if ') ? code.slice(8).trim() : '';
      const p = addProbe({
        kind: 'branch',
        line: stmtStartLine,
        nodeType: code === 'else' ? 'ElseBranch' : 'ElseIfBranch',
        code,
        fnName: currentFunc(),
        reads: cond ? extractReads(cond) : [],
        hasValueLine: false,
      });
      for (const pl of emitProbeLines(indent + '  ', p, false)) pushLine(pl, stmtStartLine);
      continue;
    }

    if (!isClassic && (code === 'rescue' || /^rescue\s+/.test(code))) {
      pushLine(rawLine, lineNo);
      continue;
    }

    // 5. `if` / `ponder`
    const v2If = !isClassic ? /^if\s+(.+)$/.exec(code) : null;
    const clIf = isClassic ? /^ponder\s+(.+?)\s*::$/.exec(code) : null;
    if (v2If || clIf) {
      stack.push({ kind: 'control' });
      pushLine(rawLine, lineNo);
      const cond = v2If ? v2If[1] : clIf![1];
      const p = addProbe({
        kind: 'branch',
        line: stmtStartLine,
        nodeType: 'IfBranch',
        code,
        fnName: currentFunc(),
        reads: extractReads(cond),
        hasValueLine: false,
      });
      for (const pl of emitProbeLines(indent + '  ', p, isClassic)) pushLine(pl, stmtStartLine);
      continue;
    }

    // 6. `while` / `cycle`
    const v2While = !isClassic ? /^while\s+(.+)$/.exec(code) : null;
    const clWhile = isClassic ? /^cycle\s+(.+?)\s*::$/.exec(code) : null;
    if (v2While || clWhile) {
      stack.push({ kind: 'control' });
      pushLine(rawLine, lineNo);
      const cond = v2While ? v2While[1] : clWhile![1];
      const p = addProbe({
        kind: 'loop_turn',
        line: stmtStartLine,
        nodeType: 'WhileIteration',
        code,
        fnName: currentFunc(),
        reads: extractReads(cond),
        hasValueLine: false,
      });
      for (const pl of emitProbeLines(indent + '  ', p, isClassic)) pushLine(pl, stmtStartLine);
      continue;
    }

    // 7. `for each x in xs` / `iterate x through xs ::`
    const v2For = !isClassic ? /^for\s+each\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(.+)$/.exec(code) : null;
    const clFor = isClassic ? /^iterate\s+([A-Za-z_][A-Za-z0-9_]*)\s+through\s+(.+?)\s*::$/.exec(code) : null;
    if (v2For || clFor) {
      const itemVar = v2For ? v2For[1] : clFor![1];
      const iterExpr = v2For ? v2For[2] : clFor![2];
      stack.push({ kind: 'control' });
      pushLine(rawLine, lineNo);
      const pid = probes.length;
      const isOpq = opaqueIds.has(pid);
      const p = addProbe({
        kind: 'loop_item',
        line: stmtStartLine,
        nodeType: 'ForEachItem',
        code,
        name: itemVar,
        fnName: currentFunc(),
        reads: extractReads(iterExpr),
        shape: isOpq ? 'opaque' : 'scalar',
        hasValueLine: !isOpq,
      });
      for (const pl of emitProbeLines(indent + '  ', p, isClassic)) pushLine(pl, stmtStartLine);
      continue;
    }

    // 8. `match`, `attempt`, `together`, `start` openers
    if (!isClassic && /^match\s+/.test(code)) {
      stack.push({ kind: 'match' });
      pushLine(rawLine, lineNo);
      continue;
    }
    if (isClassic && /^match\s+.+::$/.test(code)) {
      stack.push({ kind: 'match' });
      pushLine(rawLine, lineNo);
      continue;
    }
    if (
      (!isClassic && /^(?:attempt|together|start|within|all|race)\b/.test(code)) ||
      (isClassic && /::$/.test(code))
    ) {
      stack.push({ kind: 'control' });
      pushLine(rawLine, lineNo);
      continue;
    }

    // 9. `return` / `yield`
    const v2Ret = !isClassic ? /^return(?:\s+(.+))?$/.exec(code) : null;
    const clRet = isClassic ? /^yield(?:\s+(.+))?$/.exec(code) : null;
    if (v2Ret || clRet) {
      const expr = (v2Ret ? v2Ret[1] : clRet![1]) ?? '';
      const p = addProbe({
        kind: 'func_return',
        line: stmtStartLine,
        nodeType: 'ReturnStatement',
        code,
        fnName: currentFunc(),
        reads: expr ? extractReads(expr) : [],
        hasValueLine: false,
      });
      for (const pl of emitProbeLines(indent, p, isClassic)) pushLine(pl, stmtStartLine);
      pushLine(rawLine, lineNo);
      continue;
    }

    // 10. `say` / `speak` / `whisper`
    const v2Say = !isClassic && code.startsWith('say ') ? code.slice(4).trim() : null;
    const clSay = isClassic ? /^(?:speak|whisper)\(([\s\S]*)\)$/.exec(code)?.[1]?.trim() ?? null : null;
    if (v2Say !== null || clSay !== null) {
      const expr = (v2Say ?? clSay)!;
      const reads = extractReads(expr);
      const pBefore = addProbe({
        kind: 'output_before',
        line: stmtStartLine,
        nodeType: 'OutputStatement',
        code,
        fnName: currentFunc(),
        reads,
        hasValueLine: false,
      });
      for (const pl of emitProbeLines(indent, pBefore, isClassic)) pushLine(pl, stmtStartLine);
      pushLine(rawLine, lineNo);
      const pAfter = addProbe({
        kind: 'output_after',
        line: stmtStartLine,
        nodeType: 'OutputStatement',
        code,
        fnName: currentFunc(),
        reads,
        hasValueLine: false,
      });
      for (const pl of emitProbeLines(indent, pAfter, isClassic)) pushLine(pl, stmtStartLine);
      continue;
    }

    // 11. Variable assignment (`set <lhs> to <rhs>` or `forge <lhs> be <rhs>` or `<lhs> be <rhs>`)
    let assignParts: { lhs: string; rhs: string } | null = null;
    if (!isClassic && code.startsWith('set ')) {
      assignParts = splitTopLevelKeyword(code.slice(4), ' to ');
    } else if (isClassic && code.startsWith('forge ')) {
      assignParts = splitTopLevelKeyword(code.slice(6), ' be ');
    } else if (isClassic && /\s+be\s+/.test(code)) {
      assignParts = splitTopLevelKeyword(code, ' be ');
    }

    if (assignParts) {
      const { lhs, rhs } = assignParts;
      const colonIdx = lhs.indexOf(':');
      const rawTarget = (colonIdx >= 0 ? lhs.slice(0, colonIdx) : lhs).trim();
      const declType = colonIdx >= 0 ? lhs.slice(colonIdx + 1).trim() : null;
      const rootMatch = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(rawTarget);
      const rootVar = rootMatch?.[1];
      const isSimpleVar = rawTarget === rootVar && rootVar !== '_' && !rawTarget.startsWith('__chrono_');

      pushLine(rawLine, lineNo);

      if (rootVar && rootVar !== '_' && !rootVar.startsWith('__chrono_')) {
        // Optional "What If?" counterfactual intervention on simple variable writes
        if (isSimpleVar && intervention && intervention.name === rootVar) {
          if (isClassic) {
            pushLine(`${indent}__chrono_wi_0 be __chrono_wi_0 + 1`, stmtStartLine);
            pushLine(`${indent}ponder __chrono_wi_0 equals ${intervention.writeOrdinal} ::`, stmtStartLine);
            pushLine(`${indent}  ${rootVar} be ${intervention.exprCode}`, stmtStartLine);
            pushLine(`${indent};;`, stmtStartLine);
          } else {
            pushLine(`${indent}set __chrono_wi_0 to __chrono_wi_0 + 1`, stmtStartLine);
            pushLine(`${indent}if __chrono_wi_0 is ${intervention.writeOrdinal}`, stmtStartLine);
            pushLine(`${indent}  set ${rootVar} to ${intervention.exprCode}`, stmtStartLine);
            pushLine(`${indent}end`, stmtStartLine);
          }
        }

        const shape = isSimpleVar
          ? inferShape(rhs, declType, knownShapes, hasTensorFormat)
          : knownShapes.get(rootVar) ?? 'opaque';
        if (isSimpleVar) knownShapes.set(rootVar, shape);

        const pid = probes.length;
        const canPrint =
          isSimpleVar &&
          shape !== 'function' &&
          shape !== 'opaque' &&
          !opaqueIds.has(pid) &&
          !rawTarget.includes('(');

        const lhsReads = isSimpleVar ? [] : extractReads(rawTarget).filter((r) => r !== rootVar);
        const rhsReads = extractReads(rhs);
        const allReads = [...new Set([...lhsReads, ...rhsReads])];

        const p = addProbe({
          kind: 'write',
          line: stmtStartLine,
          nodeType: colonIdx >= 0 || code.startsWith('forge ') ? 'LetStatement' : 'SetStatement',
          code,
          name: rootVar,
          fnName: currentFunc(),
          reads: allReads,
          shape: canPrint ? shape : 'opaque',
          hasValueLine: canPrint,
        });
        for (const pl of emitProbeLines(indent, p, isClassic)) pushLine(pl, stmtStartLine);
      }
      continue;
    }

    // 12. Any other statement (`use`, expression call, `throw`, `break`, `continue`)
    pushLine(rawLine, lineNo);
  }

  return {
    instrumentedSource: outLines.join('\n'),
    probes,
    origLineMap,
  };
}

function probeIdNearInstrLine(instrLines: string[], errorLine?: number): number | null {
  if (!errorLine || errorLine < 1) return null;
  for (const cand of [errorLine - 1, errorLine - 2]) {
    if (cand < 0 || cand >= instrLines.length) continue;
    const m = /@@sdev-chrono@@(\d+)/.exec(instrLines[cand]);
    if (m) return Number(m[1]);
  }
  return null;
}

function inferValueTypeLabel(val: string, shape?: ValueShape): string {
  if (shape === 'tensor') return 'tensor';
  if (shape === 'list' || val.startsWith('list · ') || val.startsWith('[')) return 'list';
  if (shape === 'tome' || val.startsWith('tome · ') || val.startsWith('{')) return 'tome';
  if (shape === 'function') return 'function';
  if (val === 'true' || val === 'false' || val === 'yep' || val === 'nope') return 'truth';
  if (/^-?\d+$/.test(val)) return 'number';
  if (/^-?\d+\.\d+(?:e[+-]?\d+)?$/i.test(val) || /^-?\d+e[+-]?\d+$/i.test(val)) return 'decimal';
  return 'text';
}

function buildV2PrismReport(source: string): PrismReport {
  const doc = readBlocks(source);
  const nodeCountsByType: Record<string, number> = {};
  let nodeCount = 0;

  const bump = (type: string) => {
    nodeCount++;
    nodeCountsByType[type] = (nodeCountsByType[type] ?? 0) + 1;
  };

  // Approximate line numbers by scanning blocks in order
  let curLine = 1;
  const walkBlocks = (blocks: Block[], prefix: string): PrismNode[] => {
    const out: PrismNode[] = [];
    blocks.forEach((b, idx) => {
      const id = `${prefix}-${idx}`;
      const line = curLine;
      switch (b.kind) {
        case 'blank':
        case 'comment':
          curLine += 1;
          return;
        case 'island': {
          const first = b.lines[0]?.trim() ?? '';
          if (first && !first.startsWith('#')) {
            const kw = /^[A-Za-z_]+/.exec(first)?.[0] ?? 'Statement';
            bump(kw);
            out.push({ id, type: kw, label: first.slice(0, 48), line, children: [] });
          }
          curLine += b.lines.length;
          return;
        }
        case 'set':
          bump('SetStatement');
          out.push({ id, type: 'SetStatement', label: `set ${b.target} = ${b.expr}`, line, children: [] });
          curLine += b.expr.split('\n').length;
          return;
        case 'say':
          bump('SayStatement');
          out.push({ id, type: 'SayStatement', label: `say ${b.expr}`, line, children: [] });
          curLine += b.expr.split('\n').length;
          return;
        case 'return':
          bump('ReturnStatement');
          out.push({ id, type: 'ReturnStatement', label: b.expr ? `return ${b.expr}` : 'return', line, children: [] });
          curLine += 1;
          return;
        case 'func': {
          bump('FunctionDecl');
          curLine += 1;
          const kids = walkBlocks(b.body, id);
          curLine += 1; // end
          out.push({
            id,
            type: 'FunctionDecl',
            label: `to ${b.name}(${b.params.join(', ')})`,
            line,
            children: kids,
          });
          return;
        }
        case 'if': {
          bump('IfStatement');
          curLine += 1;
          const kids = walkBlocks(b.then, `${id}-then`);
          b.elifs.forEach((el, ei) => {
            curLine += 1;
            kids.push(...walkBlocks(el.body, `${id}-elif${ei}`));
          });
          if (b.else) {
            curLine += 1;
            kids.push(...walkBlocks(b.else, `${id}-else`));
          }
          curLine += 1;
          out.push({ id, type: 'IfStatement', label: `if ${b.cond}`, line, children: kids });
          return;
        }
        case 'while': {
          bump('WhileStatement');
          curLine += 1;
          const kids = walkBlocks(b.body, id);
          curLine += 1;
          out.push({ id, type: 'WhileStatement', label: `while ${b.cond}`, line, children: kids });
          return;
        }
        case 'foreach': {
          bump('ForEachStatement');
          curLine += 1;
          const kids = walkBlocks(b.body, id);
          curLine += 1;
          out.push({ id, type: 'ForEachStatement', label: `for each ${b.name} in ${b.iter}`, line, children: kids });
          return;
        }
        case 'attempt': {
          bump('AttemptStatement');
          curLine += 1;
          const kids = walkBlocks(b.body, `${id}-try`);
          if (b.rescueName !== null) {
            curLine += 1;
            kids.push(...walkBlocks(b.rescue, `${id}-rescue`));
          }
          curLine += 1;
          out.push({ id, type: 'AttemptStatement', label: 'attempt … rescue', line, children: kids });
          return;
        }
        case 'kind': {
          bump('KindDecl');
          curLine += 1;
          const kids = walkBlocks(b.body, id);
          curLine += 1;
          out.push({ id, type: 'KindDecl', label: `kind ${b.name}`, line, children: kids });
          return;
        }
        default: {
          bump(b.kind);
          out.push({ id, type: b.kind, label: b.kind, line, children: [] });
          curLine += 1;
        }
      }
    });
    return out;
  };

  const children = walkBlocks(doc.blocks, 'v2');
  bump('Program');
  const tokenCount = source.trim() ? source.trim().split(/\s+/).length : 0;
  return {
    ast: null,
    tree: {
      id: 'v2-root',
      type: 'Program',
      label: `Program (${children.length} top-level blocks)`,
      line: 1,
      children,
    },
    tokenCount,
    statementCount: children.length,
    nodeCount,
    nodeCountsByType,
    detectedLanguage: 'sdev-v2',
  };
}

/**
 * Trace a `#!sdev v2`, Extended v2, or Classic Extended program on the real
 * WebAssembly Seed VM (`runWasm`), returning a complete `StudioRunResult`.
 */
export async function traceV2ChronoAsync(
  source: string,
  options: StudioRunOptions = {},
  intervention?: V2InterventionSpec,
): Promise<StudioRunResult> {
  const t0 = performance.now();
  const maxSteps = options.maxChronoSteps ?? 600;
  const diagnostics = lintSdevSource(source, { target: options.target });
  const prism = buildV2PrismReport(source);

  if (!source.trim()) {
    return {
      success: true,
      output: [],
      durationMs: 0,
      runtime: 'v2',
      uiStates: [],
      webStates: [],
      chrono: [],
      chronoTruncated: false,
      liveLens: {},
      liveLensList: [],
      prism,
      diagnostics,
      canvasCommands: [],
      why: { events: [], truncated: false },
      finalVariables: {},
    };
  }

  const opaqueIds = new Set<number>();
  let instr = instrumentV2Source(source, opaqueIds, intervention);

  const execOnce = async (src: string) => {
    try {
      return await runWasm(src);
    } catch (e) {
      return {
        success: false,
        output: [] as string[],
        error: e instanceof Error ? e.message : String(e),
        errorLine: (e as { line?: number })?.line,
        mistake: false,
      };
    }
  };

  let runRes = await execOnce(instr.instrumentedSource);

  for (let retry = 0; !runRes.success && runRes.output.length === 0 && retry < 20; retry++) {
    const instrLines = instr.instrumentedSource.split('\n');
    const pid = probeIdNearInstrLine(instrLines, runRes.errorLine);
    if (pid !== null && !opaqueIds.has(pid)) {
      opaqueIds.add(pid);
      instr = instrumentV2Source(source, opaqueIds, intervention);
      runRes = await execOnce(instr.instrumentedSource);
      continue;
    }
    if (
      runRes.mistake ||
      /derives show|deriving show|once|already used|cannot be used this way|text|decimal|number/i.test(
        runRes.error ?? '',
      )
    ) {
      let changed = false;
      for (const p of instr.probes) {
        if (p.hasValueLine && !opaqueIds.has(p.id)) {
          opaqueIds.add(p.id);
          changed = true;
        }
      }
      if (changed) {
        instr = instrumentV2Source(source, opaqueIds, intervention);
        runRes = await execOnce(instr.instrumentedSource);
      }
    }
    break;
  }

  // Reconstruct Chrono steps, Live Lens, clean program output, and DepGraph
  const chrono: ChronoStep[] = [];
  let chronoTruncated = false;
  const programOutput: string[] = [];
  const events: DepEvent[] = [];
  const liveLensMap = new Map<number, LiveLensEntry>();

  const globalVars = new Map<string, { value: string; type: string }>();
  const localFrames: Array<{ fnName: string; vars: Map<string, { value: string; type: string }> }> = [];
  const lastWriteEvent = new Map<string, number>();
  let activeBranchEvent: number | undefined;
  let lastReturnEvent: number | undefined;
  let pendingOutputProbe: ChronoProbe | null = null;
  let pendingOutputLines: string[] = [];

  const scopeKey = (fnName: string | undefined, name: string) =>
    fnName ? `${fnName}::${name}` : `::${name}`;

  const resolveDeps = (fnName: string | undefined, reads: string[]): number[] => {
    const deps = new Set<number>();
    if (activeBranchEvent !== undefined) deps.add(activeBranchEvent);
    for (const r of reads) {
      const localEv = fnName ? lastWriteEvent.get(scopeKey(fnName, r)) : undefined;
      const ev = localEv ?? lastWriteEvent.get(scopeKey(undefined, r));
      if (ev !== undefined) deps.add(ev);
    }
    return [...deps];
  };

  const recordLens = (
    line: number,
    display: string,
    rawVal: string,
    kind: LiveLensEntry['kind'],
  ) => {
    const existing = liveLensMap.get(line);
    if (existing) {
      existing.hits++;
      existing.display = display;
      existing.history.push(rawVal);
      if (existing.history.length > 8) existing.history.shift();
    } else {
      liveLensMap.set(line, { line, hits: 1, display, history: [rawVal], kind });
    }
  };

  const pushChronoStep = (
    line: number,
    nodeType: string,
    code: string,
    summary: string,
    changedVar?: string,
    resultValue?: string,
  ) => {
    if (chrono.length >= maxSteps) {
      chronoTruncated = true;
      return;
    }
    const variables: Record<string, string> = {};
    const variableList: ChronoVariable[] = [];

    for (const [k, info] of globalVars.entries()) {
      variables[k] = info.value;
      variableList.push({
        name: k,
        value: info.value,
        type: info.type,
        scope: 'global',
        changed: changedVar === k && localFrames.length === 0,
      });
    }
    if (localFrames.length > 0) {
      const top = localFrames[localFrames.length - 1];
      for (const [k, info] of top.vars.entries()) {
        variables[k] = info.value;
        const existingIdx = variableList.findIndex((v) => v.name === k);
        const rec: ChronoVariable = {
          name: k,
          value: info.value,
          type: info.type,
          scope: 'local',
          changed: changedVar === k,
        };
        if (existingIdx >= 0) variableList[existingIdx] = rec;
        else variableList.push(rec);
      }
    }

    const callStack = ['<main>', ...localFrames.map((f) => f.fnName)];
    chrono.push({
      index: chrono.length,
      line,
      nodeType,
      code,
      summary,
      variables,
      variableList,
      callStack,
      outputSnapshot: [...programOutput],
      resultValue,
      elapsedMs: Math.round(performance.now() - t0),
      eventCount: events.length - 1,
    });
  };

  const rawLines = runRes.output;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (!line.startsWith(V2_CHRONO_MARK)) {
      programOutput.push(line);
      if (pendingOutputProbe) pendingOutputLines.push(line);
      continue;
    }

    const pid = Number(line.slice(V2_CHRONO_MARK.length));
    const probe = instr.probes[pid];
    if (!probe) continue;

    // Reset stale call frames if we returned implicitly to top-level
    if (!probe.fnName && localFrames.length > 0 && probe.kind !== 'output_after') {
      localFrames.length = 0;
    }

    switch (probe.kind) {
      case 'func_enter': {
        localFrames.push({ fnName: probe.fnName ?? 'fn', vars: new Map() });
        pushChronoStep(
          probe.line,
          probe.nodeType,
          probe.code,
          `enter ${probe.fnName ?? 'function'}()`,
        );
        break;
      }
      case 'param_bind': {
        const val = probe.hasValueLine ? (rawLines[++i] ?? '') : '<value>';
        const vName = probe.name!;
        const vType = inferValueTypeLabel(val, probe.shape);
        if (localFrames.length > 0) {
          localFrames[localFrames.length - 1].vars.set(vName, { value: val, type: vType });
        }
        const evId = events.length;
        events.push({
          id: evId,
          kind: 'bind',
          name: vName,
          line: probe.line,
          value: val,
          deps: activeBranchEvent !== undefined ? [activeBranchEvent] : [],
        });
        lastWriteEvent.set(scopeKey(probe.fnName, vName), evId);
        break;
      }
      case 'func_return': {
        const deps = resolveDeps(probe.fnName, probe.reads);
        const evId = events.length;
        events.push({ id: evId, kind: 'return', line: probe.line, deps });
        lastReturnEvent = evId;
        recordLens(probe.line, probe.code, 'return', 'return');
        pushChronoStep(probe.line, probe.nodeType, probe.code, probe.code);
        if (localFrames.length > 0) localFrames.pop();
        break;
      }
      case 'write':
      case 'loop_item': {
        const val = probe.hasValueLine ? (rawLines[++i] ?? '') : '<updated>';
        const vName = probe.name!;
        const vType = inferValueTypeLabel(val, probe.shape);
        if (probe.fnName && localFrames.length > 0) {
          localFrames[localFrames.length - 1].vars.set(vName, { value: val, type: vType });
        } else {
          globalVars.set(vName, { value: val, type: vType });
        }
        const deps = resolveDeps(probe.fnName, probe.reads);
        if (lastReturnEvent !== undefined && /\w+\s*\(/.test(probe.code)) {
          deps.push(lastReturnEvent);
          lastReturnEvent = undefined;
        }
        const evId = events.length;
        events.push({
          id: evId,
          kind: probe.kind === 'loop_item' ? 'bind' : 'write',
          name: vName,
          line: probe.line,
          value: val,
          deps: [...new Set(deps)],
        });
        lastWriteEvent.set(scopeKey(probe.fnName, vName), evId);
        recordLens(probe.line, `${vName} = ${val}`, val, 'assign');
        pushChronoStep(
          probe.line,
          probe.nodeType,
          probe.code,
          `${vName} ← ${val}`,
          vName,
          val,
        );
        break;
      }
      case 'branch':
      case 'loop_turn': {
        const deps = resolveDeps(probe.fnName, probe.reads);
        const evId = events.length;
        events.push({ id: evId, kind: 'branch', line: probe.line, deps });
        activeBranchEvent = evId;
        recordLens(probe.line, 'taken', 'true', 'condition');
        pushChronoStep(
          probe.line,
          probe.nodeType,
          probe.code,
          probe.kind === 'loop_turn' ? `loop iteration: ${probe.code}` : `branch taken: ${probe.code}`,
        );
        break;
      }
      case 'output_before': {
        pendingOutputProbe = probe;
        pendingOutputLines = [];
        break;
      }
      case 'output_after': {
        const printed = pendingOutputLines.join('\n');
        const deps = resolveDeps(probe.fnName, probe.reads);
        if (lastReturnEvent !== undefined && /\w+\s*\(/.test(probe.code)) {
          deps.push(lastReturnEvent);
          lastReturnEvent = undefined;
        }
        for (const outLine of pendingOutputLines.length > 0 ? pendingOutputLines : ['']) {
          const evId = events.length;
          events.push({
            id: evId,
            kind: 'output',
            line: probe.line,
            value: outLine,
            deps: [...new Set(deps)],
          });
        }
        recordLens(probe.line, `⇒ ${printed}`, printed, 'output');
        pushChronoStep(
          probe.line,
          probe.nodeType,
          probe.code,
          `printed ${JSON.stringify(printed)}`,
          undefined,
          printed,
        );
        pendingOutputProbe = null;
        pendingOutputLines = [];
        break;
      }
      default:
        break;
    }
  }

  const finalVariables: Record<string, string> = {};
  for (const [k, info] of globalVars.entries()) finalVariables[k] = info.value;

  const mappedErrorLine =
    !runRes.success && runRes.errorLine && runRes.errorLine >= 1 && runRes.errorLine <= instr.origLineMap.length
      ? instr.origLineMap[runRes.errorLine - 1]
      : runRes.errorLine;

  const liveLens: Record<number, LiveLensEntry> = {};
  const liveLensList = [...liveLensMap.values()].sort((a, b) => a.line - b.line);
  for (const entry of liveLensList) liveLens[entry.line] = entry;

  return {
    success: runRes.success,
    output: programOutput,
    error: runRes.success ? undefined : (runRes.error ?? 'Execution failed'),
    errorLine: runRes.success ? undefined : mappedErrorLine,
    durationMs: Math.round(performance.now() - t0),
    runtime: 'v2',
    uiStates: [],
    webStates: [],
    chrono,
    chronoTruncated,
    liveLens,
    liveLensList,
    prism,
    diagnostics,
    canvasCommands: [],
    why: { events, truncated: false },
    finalVariables,
  };
}

function formatOverrideForV2(
  parsed: unknown,
  isClassic: boolean,
  originalVal?: string,
): string {
  if (typeof parsed === 'number') {
    const wantFloat = !Number.isInteger(parsed) || Boolean(originalVal && /^\s*-?\d+\.\d+/.test(originalVal));
    if (wantFloat) {
      const s = Number.isInteger(parsed) ? `${parsed}.0` : String(parsed);
      return parsed < 0 ? `(0.0 - ${s.slice(1)})` : s;
    }
    return parsed < 0 ? `(0 - ${Math.abs(parsed)})` : String(parsed);
  }
  if (typeof parsed === 'string') return JSON.stringify(parsed);
  if (typeof parsed === 'boolean') {
    if (isClassic) return parsed ? 'yep' : 'nope';
    if (originalVal === 'true' || originalVal === 'false') return parsed ? 'true' : 'false';
    return parsed ? '1' : '0';
  }
  if (Array.isArray(parsed)) {
    return `[${parsed.map((item) => formatOverrideForV2(item, isClassic)).join(', ')}]`;
  }
  return String(parsed);
}

/**
 * Counterfactual intervention (`do(name = value)`) on `#!sdev v2` & Extended v2
 * programs running on the WebAssembly Seed VM. Supports both initial-write
 * (`started as`) and step-scoped mid-execution (`atEventCount` / `became @ step k`)
 * interventions.
 */
export async function runV2WhatIfAsync(
  source: string,
  name: string,
  valueText: string,
  options: Omit<StudioRunOptions, 'interventions'> = {},
): Promise<{ before: StudioRunResult; after: StudioRunResult; report: WhatIfReport }> {
  const parsed = parseOverride(valueText);
  const isClassic = classicExtended(source) !== null;
  const before = await traceV2ChronoAsync(source, options);

  // Determine which dynamic write of `name` to override (1st write, or active write @ atEventCount)
  const writeEvents = (before.why?.events ?? []).filter(
    (ev) => ev.kind === 'write' && ev.name === name,
  );
  let writeOrdinal = 1;
  let targetEventId: number | undefined = writeEvents[0]?.id;

  if (options.atEventCount !== undefined && writeEvents.length > 0) {
    let countUpToStep = 0;
    for (const ev of writeEvents) {
      if (ev.id <= options.atEventCount) {
        countUpToStep++;
        targetEventId = ev.id;
      }
    }
    if (countUpToStep >= 1) writeOrdinal = countUpToStep;
  }

  const originalVal =
    targetEventId !== undefined ? before.why?.events[targetEventId]?.value : undefined;
  const exprCode = formatOverrideForV2(parsed, isClassic, originalVal);

  const after = await traceV2ChronoAsync(source, options, {
    name,
    exprCode,
    writeOrdinal,
  });

  const report = compareRuns(name, parsed, before, after, targetEventId);
  return { before, after, report };
}
