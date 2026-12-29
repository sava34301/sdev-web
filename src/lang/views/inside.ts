/**
 * "Inside the app" — the visual view's live values.
 *
 * The visual view shows a program as the inside of the app it makes: boxes
 * (variables) holding values, screens (`say`) showing lines, forks (`if`)
 * with the way taken, loops with their turns, machines (functions) with their
 * calls. The values come from the real v2 engine: `instrument` builds a copy
 * of the program with probe lines added around the blocks — a marker line,
 * then the value — and `readProbes` splits the run's output back into the
 * program's own output and what each block saw. The probes are written in
 * canonical v2 and added through the block model, so the program itself is
 * never re-parsed or changed.
 *
 * v2 prints lists and tomes as addresses, so their kind is worked out from the
 * text (literals, list-making built-ins, variables already known to hold one)
 * and they are shown by size.
 */

import { printBlocks, type Block, type BlockDoc, type BlockPath } from './blocks';

export const PROBE_MARK = '@@sdev-inside@@';

type Shape = 'scalar' | 'text' | 'list' | 'tome' | 'function' | 'opaque';

export type ProbeKind =
  | 'value'   // a `set`: next line is the value
  | 'item'    // a `for each` turn: next line is the loop variable
  | 'output'  // a `say`: following lines until the next marker are its output
  | 'branch'  // an `if` branch was taken
  | 'turn'    // a `while` turn
  | 'call';   // a function body was entered

export interface Probe {
  id: number;
  kind: ProbeKind;
  /** The block's path in the program as written. */
  path: BlockPath;
  /** For `branch`: 0 = then, 1… = else-if branches, -1 = else. */
  branch?: number;
  shape?: Shape;
}

/** What one block saw during the run. */
export interface BlockSeen {
  /** Values a box held, a loop variable took, or lines a screen showed (newest last, at most `KEEP`). */
  values: string[];
  /** How many times it happened (values set, turns, calls, lines shown). */
  count: number;
  /** For an `if`: how often each way was taken, keyed by branch (0 then, 1… else-if, -1 else). */
  branches?: Record<number, number>;
}

export interface InsideReport {
  /** The program's own output, probes removed. */
  output: string[];
  /** Keyed by block path joined with '/'. */
  seen: Record<string, BlockSeen>;
  error?: string | null;
}

const KEEP = 20;
const LIST_MAKERS = /^(split|keys|values|range|mklist|list_new|list_concat_two|list_push|sort|reverse|map|filter)\(/;
const TOME_MAKERS = /^(tome_new|tome_copy)\(/;

const TEXT_MAKERS = /^(str|text|upper|lower|trim|substr|substring|replace|join|chr|concat|read_file|input)\(/;

/** The kind of value an expression gives, as far as its text tells. */
function shapeOf(expr: string, known: Map<string, Shape>): Shape {
  const e = expr.trim();
  if (e.startsWith('[')) return 'list';
  if (e.startsWith('{')) return 'tome';
  if (/^ref\s/.test(e) || /^make\b/.test(e)) return 'function';
  if (TOME_MAKERS.test(e)) return 'tome';
  if (LIST_MAKERS.test(e)) return 'list';
  if (/^[A-Za-z_]\w*$/.test(e)) return known.get(e) ?? 'scalar';
  // `a + b` with a list literal on either side is a list
  if (/^\[.*\]\s*\+|\+\s*\[.*\]$/s.test(e)) return 'list';
  const head = /^([A-Za-z_]\w*)\s*\+/.exec(e);
  if (head && known.get(head[1]) === 'list') return 'list';
  // text: a string literal, a text-making built-in, or `+` with text on a side
  if (e.startsWith('"') || TEXT_MAKERS.test(e)) return 'text';
  if (/(^|\+\s*)"|"\s*\+/.test(e)) return 'text';
  if (head && known.get(head[1]) === 'text') return 'text';
  return 'scalar';
}

/** The kind of the items a `for each` walks over. */
function itemShapeOf(iter: string, known: Map<string, Shape>, items: Map<string, Shape>): Shape {
  const e = iter.trim();
  if (/^(split|keys)\(/.test(e)) return 'text';
  if (/^range\(/.test(e)) return 'scalar';
  if (known.get(e) === 'tome') return 'text';
  if (e.startsWith('[')) return e.slice(1).trim().startsWith('"') ? 'text' : 'scalar';
  return items.get(e) ?? 'scalar';
}

function marker(id: number): Block {
  return { kind: 'say', expr: JSON.stringify(`${PROBE_MARK}${id}`) };
}

function showValue(target: string, shape: Shape): Block | null {
  if (shape === 'function' || shape === 'opaque') return null;
  if (shape === 'list' || shape === 'tome') return { kind: 'say', expr: `length(${target})` };
  // v2 prints a value by the type the compiler knows; `+ ""` makes it text
  if (shape === 'text') return { kind: 'say', expr: `${target} + ""` };
  return { kind: 'say', expr: target };
}

/** True when reading `target` again in a probe cannot trigger a call side effect (e.g. `xs[next()]`). */
function isSideEffectFreeTarget(target: string): boolean {
  return !target.includes('(');
}

/**
 * A copy of the program with probes around its blocks, and what each probe means.
 * Text islands and `kind` bodies are left as they are.
 * Probes listed in `opaqueIds` emit only their marker (no value read), so
 * side-effecting index targets and records without `deriving show` never alter or break execution.
 */
export function instrument(doc: BlockDoc, opaqueIds?: ReadonlySet<number>): { source: string; probes: Probe[] } {
  const probes: Probe[] = [];
  const known = new Map<string, Shape>();
  /** what the items of a list variable are */
  const items = new Map<string, Shape>();
  const add = (p: Omit<Probe, 'id'>) => {
    const probe = { ...p, id: probes.length } as Probe;
    probes.push(probe);
    return probe.id;
  };

  const walk = (list: Block[], at: BlockPath, inKind = false): Block[] => {
    const out: Block[] = [];
    list.forEach((b, i) => {
      const path = [...at, i];
      if (inKind) { // a kind body holds methods: probe inside them, add nothing beside them
        out.push(b.kind === 'func' ? { ...b, body: walk(b.body, [...path, 'body']) } : b);
        return;
      }
      switch (b.kind) {
        case 'set': {
          const rawShape = shapeOf(b.expr, known);
          if (/^[A-Za-z_]\w*$/.test(b.target)) {
            known.set(b.target, rawShape);
            if (shapeIsList(rawShape)) items.set(b.target, itemShapeOf(b.expr, known, items));
          }
          out.push(b);
          const nextId = probes.length;
          const shape: Shape =
            !isSideEffectFreeTarget(b.target) || opaqueIds?.has(nextId) ? 'opaque' : rawShape;
          const show = showValue(b.target, shape);
          if (show) out.push(marker(add({ kind: 'value', path, shape })), show);
          else if (shape === 'opaque') out.push(marker(add({ kind: 'value', path, shape })));
          else add({ kind: 'value', path, shape }); // seen as "function", never printed
          break;
        }
        case 'say':
          out.push(marker(add({ kind: 'output', path })), b);
          break;
        case 'if': {
          const nb = structuredClone(b);
          nb.then = [marker(add({ kind: 'branch', path, branch: 0 })), ...walk(b.then, [...path, 'then'])];
          nb.elifs = b.elifs.map((e, n) => ({
            ...e,
            body: [marker(add({ kind: 'branch', path, branch: n + 1 })), ...walk(e.body, [...path, `elif:${n}`])],
          }));
          if (b.else) nb.else = [marker(add({ kind: 'branch', path, branch: -1 })), ...walk(b.else, [...path, 'else'])];
          out.push(nb);
          break;
        }
        case 'foreach': {
          // items of a list, or the keys of a tome
          const rawItemShape = itemShapeOf(b.iter, known, items);
          known.set(b.name, rawItemShape);
          const nextId = probes.length;
          const itemShape: Shape = opaqueIds?.has(nextId) ? 'opaque' : rawItemShape;
          const show = showValue(b.name, itemShape);
          const head = show
            ? [marker(add({ kind: 'item', path, shape: itemShape })), show]
            : [marker(add({ kind: 'item', path, shape: itemShape }))];
          out.push({ ...b, body: [...head, ...walk(b.body, [...path, 'body'])] });
          break;
        }
        case 'while':
          out.push({ ...b, body: [marker(add({ kind: 'turn', path })), ...walk(b.body, [...path, 'body'])] });
          break;
        case 'func':
          out.push({ ...b, body: [marker(add({ kind: 'call', path })), ...walk(b.body, [...path, 'body'])] });
          break;
        case 'kind':
          out.push({ ...b, body: walk(b.body, [...path, 'body'], true) });
          break;
        case 'attempt':
          out.push({ ...b, body: walk(b.body, [...path, 'body']), rescue: walk(b.rescue, [...path, 'rescue']) });
          break;
        default:
          out.push(b);
      }
    });
    return out;
  };

  const blocks = walk(doc.blocks, []);
  return { source: printBlocks({ ...doc, blocks, eol: '\n' }), probes };
}

function shapeIsList(s: Shape): boolean {
  return s === 'list';
}

const key = (path: BlockPath) => path.join('/');

/** Split an instrumented run's output into the program's output and what each block saw. */
export function readProbes(lines: string[], probes: Probe[]): InsideReport {
  const seen: Record<string, BlockSeen> = {};
  const output: string[] = [];
  const at = (p: Probe) => (seen[key(p.path)] ??= { values: [], count: 0 });
  const push = (s: BlockSeen, v: string) => {
    s.values.push(v);
    if (s.values.length > KEEP) s.values.shift();
  };
  let screen: BlockSeen | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith(PROBE_MARK)) {
      const probe = probes[Number(line.slice(PROBE_MARK.length))];
      // Only the next screen moves the current one: a function called inside
      // `say f(x)` prints its own probes before the line appears.
      if (!probe) continue;
      const s = at(probe);
      switch (probe.kind) {
        case 'value':
        case 'item': {
          s.count++;
          if (probe.shape === 'opaque') {
            push(s, 'value');
            break;
          }
          const v = lines[i + 1] ?? '';
          i++;
          if (probe.shape === 'list') push(s, `list · ${v} item${v === '1' ? '' : 's'}`);
          else if (probe.shape === 'tome') push(s, `tome · ${v} key${v === '1' ? '' : 's'}`);
          else push(s, v);
          break;
        }
        case 'output':
          screen = s;
          break;
        case 'branch':
          s.count++;
          s.branches ??= {};
          s.branches[probe.branch ?? 0] = (s.branches[probe.branch ?? 0] ?? 0) + 1;
          break;
        case 'turn':
        case 'call':
          s.count++;
          break;
      }
      continue;
    }
    output.push(line);
    if (screen) {
      screen.count++;
      push(screen, line);
    }
  }
  // boxes holding functions are never printed: say so
  for (const p of probes) {
    if (p.kind === 'value' && p.shape === 'function') {
      const s = at(p);
      if (s.values.length === 0) s.values.push('function');
    }
  }
  return { output, seen };
}

/** What a block saw, by its path. */
export function seenAt(report: InsideReport | null, path: BlockPath): BlockSeen | undefined {
  return report?.seen[key(path)];
}

/** If `errorLine` points at a `showValue` line right below a probe marker, return that probe's ID. */
function probeIdAtLine(source: string, errorLine?: number): number | null {
  if (!errorLine || errorLine < 2) return null;
  const lines = source.split('\n');
  const prev = lines[errorLine - 2] ?? '';
  const m = new RegExp(`${PROBE_MARK}(\\d+)`).exec(prev);
  return m ? Number(m[1]) : null;
}

/**
 * Run the program inside the v2 engine with probes and report what each block saw.
 * `run` is the engine (the IDE passes `runWasm`; tests pass the same).
 * When an Extended v2 record/choice without `deriving show` (or an affine `once` value)
 * rejects a probe's `say`, that probe is downgraded to `opaque` and the run is retried.
 */
export async function lookInside(
  doc: BlockDoc,
  run: (source: string) => Promise<{ success: boolean; output: string[]; error: string | null; errorLine?: number; mistake?: boolean }>,
): Promise<InsideReport> {
  const opaqueIds = new Set<number>();
  let { source, probes } = instrument(doc, opaqueIds);
  let r: { success: boolean; output: string[]; error: string | null; errorLine?: number; mistake?: boolean };

  const execOnce = async (src: string) => {
    try {
      return await run(src);
    } catch (e) {
      return { success: false, output: [], error: e instanceof Error ? e.message : String(e) };
    }
  };

  r = await execOnce(source);
  for (let attempt = 0; !r.success && r.output.length === 0 && attempt < 16; attempt++) {
    const pid = probeIdAtLine(source, r.errorLine);
    if (pid !== null && !opaqueIds.has(pid)) {
      opaqueIds.add(pid);
      ({ source, probes } = instrument(doc, opaqueIds));
      r = await execOnce(source);
      continue;
    }
    // Fallback when a probe consumed an affine `once` binding or `errorLine` wasn't reported:
    // downgrade remaining value/item print probes once to see if probes caused the compile rejection.
    if (r.mistake || /derives show|deriving show|once|already used|cannot be used this way/i.test(r.error ?? '')) {
      let added = false;
      for (const p of probes) {
        if ((p.kind === 'value' || p.kind === 'item') && p.shape !== 'opaque' && p.shape !== 'function' && !opaqueIds.has(p.id)) {
          opaqueIds.add(p.id);
          added = true;
        }
      }
      if (added) {
        ({ source, probes } = instrument(doc, opaqueIds));
        r = await execOnce(source);
      }
    }
    break;
  }

  const report = readProbes(r.output, probes);
  report.error = r.success ? null : r.error;
  return report;
}
