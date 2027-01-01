/**
 * "Why?" and "What if?" for the time-travel debugger (`src/studio/why.ts`).
 *
 * While the traced interpreter runs, `createDependencyRecorder` keeps a small
 * dynamic dependency graph: every time a statement writes a variable (or
 * prints, returns, or enters a branch) it records an event that names the
 * earlier events it read from. Reads are seen directly, because the tracing
 * interpreter reports every `Identifier` it evaluates, and they are resolved to
 * the scope that owns the name, so a function's local `x` is never confused
 * with a global `x`.
 *
 * - `explainWhy(trace, name, step)` walks that graph back from the value a
 *   variable holds at a step and returns the lines that produced it.
 * - `explainWhyOutput(trace, n)` does the same for the n-th printed line.
 * - `whatIf(source, name, value)` runs the program twice, the second time with
 *   the variable's first value replaced (an intervention, `do(name = value)`),
 *   and reports what changed: printed lines, final values, and which lines
 *   depend on the variable at all.
 */

import type { Environment } from '@/lang/core/environment';
import { stringify } from '@/lang/builtins/utils';
import {
  oce_create,
  oce_entity,
  oce_set_tolerance,
  oce_observe,
  oce_describe,
  oce_why,
  oce_mdl_bits,
  oce_sequence_rule,
  oce_sequence_next,
} from '@/lang/builtins/oce';

type LooseNode = { type: string; line: number; [key: string]: any };

export type DepEventKind = 'write' | 'bind' | 'branch' | 'return' | 'output';

export interface DepEvent {
  /** sequential id, also the position in `DepGraph.events` */
  id: number;
  kind: DepEventKind;
  /** variable written or bound (write / bind) */
  name?: string;
  /** 1-based source line */
  line: number;
  /** value after the write, or the printed text, or the returned value */
  value?: string;
  /** ids of the events this one read from */
  deps: number[];
}

export interface DepGraph {
  events: DepEvent[];
  /** true when the run produced more events than were kept */
  truncated: boolean;
}

/** an override applied to a variable's write: `do(name = value)` (first write by default, or at/after `afterEventCount`) */
export interface Intervention {
  name: string;
  value: unknown;
  /** optional DepGraph event id threshold: trigger on the first write of `name` with `event.id >= afterEventCount` */
  afterEventCount?: number;
}

const MAX_EVENTS = 50_000;

const FRAME_TYPES = new Set([
  'LetStatement', 'AssignStatement', 'IndexAssignStatement', 'MemberAssignStatement',
  'AugAssignStatement', 'IfStatement', 'WhileStatement', 'RepeatStatement',
  'ForEachStatement', 'ForInStatement', 'ReturnStatement', 'ExpressionStatement',
  'MatchStatement', 'AssertStatement', 'RaiseStatement', 'EmitStatement',
]);

const CONTROL_TYPES = new Set([
  'IfStatement', 'WhileStatement', 'RepeatStatement', 'ForEachStatement', 'ForInStatement', 'MatchStatement',
]);

/** builtins and methods that change their first argument / receiver in place */
const MUTATORS = new Set([
  'append', 'push', 'insert', 'remove', 'pop', 'extend', 'sort', 'reverse', 'clear',
  'add', 'discard', 'update', 'set_item', 'list_push', 'list_append', 'unshift', 'shift',
]);

function short(val: unknown, max = 60): string {
  try {
    const s = typeof val === 'string' ? JSON.stringify(val) : stringify(val);
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  } catch {
    return String(val);
  }
}

function isCallable(val: unknown): boolean {
  if (typeof val === 'function') return true;
  if (!val || typeof val !== 'object') return false;
  const t = (val as { type?: string }).type;
  return t === 'builtin' || t === 'function' || t === 'lambda' || t === 'class';
}

/** the identifier a statement like `w[2][0] be 1` or `p.x be 3` ultimately changes */
function rootName(node: LooseNode | undefined): string | undefined {
  let cur = node;
  while (cur) {
    if (cur.type === 'Identifier') return cur.name as string;
    if (cur.type === 'IndexExpr' || cur.type === 'MemberExpr') cur = cur.object as LooseNode;
    else return undefined;
  }
  return undefined;
}

function mutatedName(expr: LooseNode | undefined): string | undefined {
  if (!expr || expr.type !== 'CallExpr') return undefined;
  const callee = expr.callee as LooseNode;
  if (callee?.type === 'Identifier' && MUTATORS.has(callee.name)) {
    return rootName((expr.args as LooseNode[])[0]);
  }
  if (callee?.type === 'MemberExpr' && MUTATORS.has(String(callee.property))) {
    return rootName(callee.object as LooseNode);
  }
  return undefined;
}

interface Frame {
  node: LooseNode;
  deps: Set<number>;
  control?: number;
  branch?: number;
  branchSize: number;
  outputsBefore: number;
  env: Environment;
}

export interface DependencyRecorder {
  graph: DepGraph;
  /** call from the trace hook's beforeNode */
  before(node: LooseNode, env: Environment): void;
  /** call from the trace hook's afterNode, after outputs were appended */
  after(node: LooseNode, env: Environment, result: unknown): void;
  /** number of events so far: store it on each Chrono step */
  count(): number;
}

/**
 * @param outputs the live output array the interpreter appends to
 * @param interventions values to put in place of a variable's first value
 */
export function createDependencyRecorder(
  outputs: string[],
  interventions: Intervention[] = [],
): DependencyRecorder {
  const graph: DepGraph = { events: [], truncated: false };
  const envIds = new WeakMap<Environment, number>();
  let nextEnv = 0;
  const lastWriter = new Map<string, number>();
  const frames: Frame[] = [];
  const pending = new Map(interventions.map((iv) => [iv.name, iv]));

  const envId = (env: Environment): number => {
    let id = envIds.get(env);
    if (id === undefined) {
      id = nextEnv++;
      envIds.set(env, id);
    }
    return id;
  };

  const owner = (env: Environment, name: string): Environment | undefined => {
    let cur: Environment | undefined = env;
    while (cur) {
      if (cur.hasOwn(name)) return cur;
      cur = cur.getParent();
    }
    return undefined;
  };

  const keyOf = (env: Environment, name: string): string | undefined => {
    const o = owner(env, name);
    return o ? `${envId(o)}:${name}` : undefined;
  };

  const add = (ev: Omit<DepEvent, 'id'>): number => {
    if (graph.events.length >= MAX_EVENTS) {
      graph.truncated = true;
      return -1;
    }
    const id = graph.events.length;
    graph.events.push({ id, ...ev, deps: [...new Set(ev.deps.filter((d) => d >= 0))] });
    return id;
  };

  const top = (): Frame | undefined => frames[frames.length - 1];

  /** the branch event the statements inside a control statement depend on */
  const controlFor = (parent: Frame | undefined): number | undefined => {
    if (!parent) return undefined;
    if (!CONTROL_TYPES.has(parent.node.type)) return parent.control;
    if (parent.branch === undefined || parent.branchSize !== parent.deps.size) {
      const deps = [...parent.deps];
      if (parent.control !== undefined) deps.push(parent.control);
      parent.branch = add({ kind: 'branch', line: parent.node.line, deps });
      parent.branchSize = parent.deps.size;
    }
    return parent.branch;
  };

  const seenEnvs = new WeakSet<Environment>();

  /** parameters and loop variables appear in a fresh scope: they come from what the caller read */
  const bindFresh = (start: Environment) => {
    // a function body can run in a block scope under the scope holding its parameters
    const fresh: Environment[] = [];
    for (let cur: Environment | undefined = start; cur && !seenEnvs.has(cur); cur = cur.getParent()) {
      seenEnvs.add(cur);
      if (cur.getParent()) fresh.push(cur); // never the global scope
    }
    for (const env of fresh.reverse()) bindScope(env);
  };

  const bindScope = (env: Environment) => {
    const parent = top();
    for (const [name, value] of env.ownEntries()) {
      if (isCallable(value) || name.startsWith('__')) continue;
      const deps = parent ? [...parent.deps] : [];
      if (parent?.control !== undefined) deps.push(parent.control);
      if (parent && CONTROL_TYPES.has(parent.node.type)) {
        const b = controlFor(parent);
        if (b !== undefined) deps.push(b);
      }
      const id = add({ kind: 'bind', name, line: parent?.node.line ?? 0, value: short(value), deps });
      if (id >= 0) lastWriter.set(`${envId(env)}:${name}`, id);
    }
  };

  const write = (env: Environment, name: string, frame: Frame, line: number, extra: number[] = []) => {
    const key = keyOf(env, name);
    if (!key) return;
    const iv = pending.get(name);
    if (iv !== undefined && graph.events.length >= (iv.afterEventCount ?? 0)) {
      const o = owner(env, name);
      if (o) {
        o.define(name, iv.value);
        pending.delete(name);
      }
    }
    let value: unknown;
    try {
      value = env.get(name, line);
    } catch {
      value = undefined;
    }
    const deps = [...frame.deps, ...extra];
    if (frame.control !== undefined) deps.push(frame.control);
    const id = add({ kind: 'write', name, line, value: short(value), deps });
    if (id >= 0) lastWriter.set(key, id);
  };

  return {
    graph,
    count: () => graph.events.length,
    before(node, env) {
      if (node.type === 'BlockStatement') {
        // each pass of a `for` loop: its variables come from the collection it walks
        const loop = top();
        if (loop && (loop.node.type === 'ForEachStatement' || loop.node.type === 'ForInStatement') && loop.node.body === node) {
          const names: string[] = loop.node.variables?.length ? loop.node.variables : [loop.node.variable];
          const branch = controlFor(loop);
          for (const name of names) {
            const key = keyOf(env, name);
            if (!key) continue;
            let value: unknown;
            try {
              value = env.get(name, node.line);
            } catch {
              value = undefined;
            }
            const deps = [...loop.deps];
            if (branch !== undefined) deps.push(branch);
            const id = add({ kind: 'bind', name, line: loop.node.line, value: short(value), deps });
            if (id >= 0) lastWriter.set(key, id);
          }
          // the pass's fresh scope is accounted for: do not bind its variables twice
          for (let cur: Environment | undefined = env; cur && !seenEnvs.has(cur); cur = cur.getParent()) seenEnvs.add(cur);
        }
        return;
      }
      if (!FRAME_TYPES.has(node.type)) return;
      bindFresh(env);
      const parent = top();
      frames.push({
        node,
        deps: new Set(),
        control: controlFor(parent),
        branchSize: -1,
        outputsBefore: outputs.length,
        env,
      });
    },
    after(node, env, result) {
      if (node.type === 'Identifier') {
        const frame = top();
        if (!frame) return;
        const key = keyOf(env, node.name as string);
        const w = key ? lastWriter.get(key) : undefined;
        if (w !== undefined) frame.deps.add(w);
        return;
      }
      if (!FRAME_TYPES.has(node.type)) return;
      if (!frames.some((f) => f.node === node)) return;
      // `yield`, `break` and errors leave through exceptions: their frames never
      // closed. A `yield` still hands its value to the statement that called.
      let frame = frames.pop()!;
      while (frame.node !== node) {
        if (frame.node.type === 'ReturnStatement') {
          const deps = [...frame.deps];
          if (frame.control !== undefined) deps.push(frame.control);
          const id = add({ kind: 'return', line: frame.node.line, deps });
          const caller = frames.find((f) => f.node === node);
          if (caller && id >= 0) caller.deps.add(id);
        }
        frame = frames.pop()!;
      }
      const line = node.line;
      switch (node.type) {
        case 'LetStatement': {
          const names: string[] = node.targets?.length ? node.targets : [node.name];
          for (const n of names) write(env, n, frame, line);
          break;
        }
        case 'AssignStatement':
          write(env, node.name, frame, line);
          break;
        case 'AugAssignStatement':
        case 'IndexAssignStatement':
        case 'MemberAssignStatement': {
          const target = node.type === 'AugAssignStatement' ? node.target : node.object;
          const name = rootName(target);
          if (name) {
            const key = keyOf(env, name);
            const prev = key ? lastWriter.get(key) : undefined;
            write(env, name, frame, line, prev !== undefined ? [prev] : []);
          }
          break;
        }
        case 'ExpressionStatement': {
          const name = mutatedName(node.expression);
          if (name) {
            const key = keyOf(env, name);
            const prev = key ? lastWriter.get(key) : undefined;
            write(env, name, frame, line, prev !== undefined ? [prev] : []);
          }
          break;
        }
        case 'ReturnStatement': {
          const deps = [...frame.deps];
          if (frame.control !== undefined) deps.push(frame.control);
          const id = add({ kind: 'return', line, value: short(result), deps });
          // the caller's statement read this value
          const caller = top();
          if (caller && id >= 0) caller.deps.add(id);
          break;
        }
        default:
          break;
      }
      // printed lines depend on what the printing statement read
      if (outputs.length > frame.outputsBefore && !CONTROL_TYPES.has(node.type)) {
        const deps = [...frame.deps];
        if (frame.control !== undefined) deps.push(frame.control);
        for (let i = frame.outputsBefore; i < outputs.length; i++) {
          add({ kind: 'output', line, value: outputs[i], deps });
        }
      }
      // a statement nested in an expression (a function body) feeds its caller via `return` only
    },
  };
}

// ============================================================
// Why?
// ============================================================

export interface WhyLine {
  line: number;
  /** what happened on that line, e.g. `speed = 7` or `condition` */
  what: string;
  /** how many recorded events on this line are in the chain */
  times: number;
  kind: DepEventKind;
}

export interface WhyAnswer {
  /** the question, e.g. `score = 2` */
  subject: string;
  /** the event the question is about, or null when nothing wrote it */
  target: DepEvent | null;
  /** distinct lines in the chain, in program order of their first event */
  lines: WhyLine[];
  /** the line numbers to highlight */
  highlight: number[];
  /** one plain-language paragraph */
  text: string;
}

function chainFrom(graph: DepGraph, start: number, limit = 5000): DepEvent[] {
  const seen = new Set<number>();
  const stack = [start];
  while (stack.length > 0 && seen.size < limit) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of graph.events[id]?.deps ?? []) if (!seen.has(d)) stack.push(d);
  }
  return [...seen].sort((a, b) => a - b).map((id) => graph.events[id]);
}

function summarizeChain(events: DepEvent[]): WhyLine[] {
  const byLine = new Map<number, WhyLine & { branches: number; values: number }>();
  for (const ev of events) {
    if (ev.line < 1) continue;
    const isBranch = ev.kind === 'branch';
    const what =
      ev.kind === 'write' || ev.kind === 'bind'
        ? `${ev.name} = ${ev.value}`
        : isBranch
          ? 'condition decided this'
          : ev.kind === 'return'
            ? `returned ${ev.value ?? ''}`.trim()
            : `printed ${JSON.stringify(ev.value)}`;
    let cur = byLine.get(ev.line);
    if (!cur) {
      cur = { line: ev.line, what, times: 0, kind: ev.kind, branches: 0, values: 0 };
      byLine.set(ev.line, cur);
    }
    if (isBranch) {
      cur.branches += 1;
    } else {
      // a line that both decides and computes is described by what it computes (its latest value)
      cur.values += 1;
      cur.what = what;
      cur.kind = ev.kind;
    }
    cur.times = cur.values || cur.branches;
  }
  return [...byLine.values()].map(({ line, what, times, kind }) => ({ line, what, times, kind }));
}

function describe(subject: string, lines: WhyLine[], target: DepEvent): string {
  if (lines.length <= 1) {
    return `${subject} because line ${target.line} set it directly from values that do not depend on other lines.`;
  }
  const steps = lines
    .filter((l) => l.line !== target.line || l.kind === 'branch')
    .map((l) => {
      const loop = l.times > 1 ? ` (${l.times} times)` : '';
      return l.kind === 'branch' ? `the condition on line ${l.line}${loop}` : `line ${l.line}: ${l.what}${loop}`;
    });
  // the nearest causes matter most: show the last few, count the rest
  const MAX = 6;
  const shown = steps.length > MAX ? steps.slice(-MAX) : steps;
  const more = steps.length > MAX ? ` (and ${steps.length - MAX} earlier line${steps.length - MAX === 1 ? '' : 's'})` : '';
  return `${subject} because of line ${target.line}, which used ${shown.join('; ')}${more}.`;
}

/**
 * Why does `name` hold its value at Chrono step `eventCount` (the step's
 * `eventCount`; omit for the end of the run)?
 */
export function explainWhy(graph: DepGraph, name: string, eventCount = graph.events.length): WhyAnswer {
  let target: DepEvent | null = null;
  for (let i = Math.min(eventCount, graph.events.length) - 1; i >= 0; i--) {
    const ev = graph.events[i];
    if ((ev.kind === 'write' || ev.kind === 'bind') && ev.name === name) {
      target = ev;
      break;
    }
  }
  if (!target) {
    return { subject: name, target: null, lines: [], highlight: [], text: `Nothing wrote ${name} before this step.` };
  }
  const subject = `${name} = ${target.value}`;
  const lines = summarizeChain(chainFrom(graph, target.id));
  return { subject, target, lines, highlight: lines.map((l) => l.line), text: describe(subject, lines, target) };
}

/** Why was the n-th (0-based) printed line printed with that text? */
export function explainWhyOutput(graph: DepGraph, index: number): WhyAnswer {
  const outs = graph.events.filter((e) => e.kind === 'output');
  const target = outs[index] ?? null;
  if (!target) {
    return { subject: `output ${index + 1}`, target: null, lines: [], highlight: [], text: 'That line was not printed.' };
  }
  const subject = `printed ${JSON.stringify(target.value)}`;
  const lines = summarizeChain(chainFrom(graph, target.id));
  return { subject, target, lines, highlight: lines.map((l) => l.line), text: describe(subject, lines, target) };
}

/** every line whose events depend (directly or not) on any write of `name` */
export function dependentLines(graph: DepGraph, name: string): number[] {
  const tainted = new Set<number>();
  for (const ev of graph.events) {
    if ((ev.kind === 'write' || ev.kind === 'bind') && ev.name === name && tainted.size === 0) {
      tainted.add(ev.id);
      continue;
    }
    if (tainted.size > 0 && ev.deps.some((d) => tainted.has(d))) tainted.add(ev.id);
  }
  const lines = new Set<number>();
  for (const id of tainted) {
    const ev = graph.events[id];
    if (ev.line > 0) lines.add(ev.line);
  }
  return [...lines].sort((a, b) => a - b);
}

// ============================================================
// What if?
// ============================================================

/** read what someone typed into the "What if x =" box as an sdev value */
export function parseOverride(text: string): unknown {
  const t = text.trim();
  if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(t)) return Number(t);
  if (/^(true|yes)$/i.test(t)) return true;
  if (/^(false|no)$/i.test(t)) return false;
  if (/^(null|nothing|void)$/i.test(t)) return null;
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  if (t.startsWith('[') || t.startsWith('{')) {
    try {
      return JSON.parse(t);
    } catch {
      /* fall through */
    }
  }
  return t;
}

export interface OutputChange {
  /** 0-based printed-line index */
  index: number;
  before?: string;
  after?: string;
}

export interface ValueChange {
  name: string;
  before?: string;
  after?: string;
}

export interface WhatIfReport {
  name: string;
  value: string;
  /** what the variable started as in the real run */
  original?: string;
  /** the intervention actually happened (the variable was written at least once) */
  applied: boolean;
  outputChanges: OutputChange[];
  valueChanges: ValueChange[];
  /** lines that read the variable, directly or through other variables */
  affectedLines: number[];
  /** lines whose recorded values changed between the runs */
  changedLines: number[];
  /** drawing commands that differ between the runs */
  canvasChanges: number;
  error?: string;
  text: string;
}

export interface TraceLike {
  output: string[];
  error?: string;
  why?: DepGraph;
  finalVariables?: Record<string, string>;
  canvasCommands?: unknown[];
}

/** a tiny line diff: pairs lines by position after skipping a shared prefix and suffix */
function diffOutputs(a: string[], b: string[]): OutputChange[] {
  const changes: OutputChange[] = [];
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) changes.push({ index: i, before: a[i], after: b[i] });
  }
  return changes;
}

function lastValuesByLine(graph: DepGraph | undefined): Map<number, string> {
  const m = new Map<number, string>();
  for (const ev of graph?.events ?? []) {
    if (ev.kind === 'write' || ev.kind === 'output' || ev.kind === 'return') m.set(ev.line, `${ev.name ?? ''}${ev.value}`);
  }
  return m;
}

/** compare a real run with an intervened run (both produced by the studio runner) */
export function compareRuns(
  name: string,
  value: unknown,
  before: TraceLike,
  after: TraceLike,
  targetEventId?: number,
): WhatIfReport {
  const targetEvent =
    targetEventId !== undefined
      ? before.why?.events[targetEventId]
      : before.why?.events.find((e) => (e.kind === 'write' || e.kind === 'bind') && e.name === name);
  const original = targetEvent?.value;
  const applied = original !== undefined;
  const outputChanges = diffOutputs(before.output, after.output);
  const valueChanges: ValueChange[] = [];
  const b = before.finalVariables ?? {};
  const a = after.finalVariables ?? {};
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (b[key] !== a[key]) valueChanges.push({ name: key, before: b[key], after: a[key] });
  }
  const lb = lastValuesByLine(before.why);
  const la = lastValuesByLine(after.why);
  const changedLines = [...new Set([...lb.keys(), ...la.keys()])]
    .filter((l) => lb.get(l) !== la.get(l))
    .sort((x, y) => x - y);
  const affectedLines = before.why ? dependentLines(before.why, name) : [];
  const shown = short(value);
  const ca = before.canvasCommands ?? [];
  const cb = after.canvasCommands ?? [];
  let canvasChanges = Math.abs(ca.length - cb.length);
  for (let i = 0; i < Math.min(ca.length, cb.length); i++) {
    if (JSON.stringify(ca[i]) !== JSON.stringify(cb[i])) canvasChanges++;
  }

  let text: string;
  if (!applied) {
    text = `${name} is never set in this run, so there is nothing to change.`;
  } else if (outputChanges.length === 0 && canvasChanges === 0 && valueChanges.length <= 1 && !after.error) {
    text = `do(${name} = ${shown}): ${name} started as ${original}. Nothing that the program prints changes` +
      (affectedLines.length > 0 ? `, although lines ${affectedLines.join(', ')} read it.` : ', and no other line reads it.');
  } else {
    const parts: string[] = [];
    if (outputChanges.length > 0) {
      const first = outputChanges.slice(0, 3).map((c) =>
        c.before === undefined
          ? `a new line ${JSON.stringify(c.after)}`
          : c.after === undefined
            ? `${JSON.stringify(c.before)} is no longer printed`
            : `${JSON.stringify(c.before)} becomes ${JSON.stringify(c.after)}`,
      );
      parts.push(`${outputChanges.length} printed line${outputChanges.length === 1 ? '' : 's'} change: ${first.join('; ')}${outputChanges.length > 3 ? '; …' : ''}`);
    }
    if (canvasChanges > 0) {
      parts.push(`${canvasChanges} drawing command${canvasChanges === 1 ? '' : 's'} on the canvas change`);
    }
    const others = valueChanges.filter((v) => v.name !== name);
    if (others.length > 0) {
      parts.push(`final values change: ${others.slice(0, 4).map((v) => `${v.name} ${v.before ?? '—'} → ${v.after ?? '—'}`).join(', ')}${others.length > 4 ? ', …' : ''}`);
    }
    if (after.error && !before.error) parts.push(`the run now stops with an error: ${after.error}`);
    text = `do(${name} = ${shown}) instead of ${original}: ${parts.join('. ')}.` +
      (affectedLines.length > 0 ? ` The effect travels through lines ${affectedLines.join(', ')}.` : '');
  }

  return {
    name,
    value: shown,
    original,
    applied,
    outputChanges,
    valueChanges,
    affectedLines,
    changedLines,
    canvasChanges,
    error: after.error,
    text,
  };
}

// ============================================================
// OCE 2.0 Causal Law Discovery over Time-Travel Traces
// ============================================================

export interface TraceVariableForecast {
  name: string;
  values: number[];
  rule: string;
  nextValue: number | null;
  whyNext: string;
}

export interface TraceCausalReport {
  variables: string[];
  transitions: number;
  mdlBytes: number;
  laws: string[];
  forecasts: TraceVariableForecast[];
  summary: string;
}

/**
 * Feeds numeric variable trajectories from a Chrono execution trace through the
 * 64 KB Ontological Causal Engine (`oce.ts`) to synthesize invariant state-transition
 * laws (`if ... then x += ...`), causal attributions (`oce_why`), and sequence
 * generator predictions (`oce_sequence_rule` / `oce_sequence_next`).
 */
export function discoverTraceLaws(
  steps: ReadonlyArray<{ variables: Record<string, string> }>,
  tolerance = 0,
): TraceCausalReport {
  const seenOrder: string[] = [];
  for (const st of steps) {
    for (const [k, raw] of Object.entries(st.variables)) {
      if (seenOrder.includes(k)) continue;
      if (/^-?\d+$/.test(raw.trim())) {
        const n = Number(raw.trim());
        if (n >= -32768 && n <= 32767) seenOrder.push(k);
      }
    }
  }
  const variables = seenOrder.slice(0, 8);
  if (variables.length === 0 || steps.length === 0) {
    return {
      variables: [],
      transitions: 0,
      mdlBytes: 0,
      laws: [],
      forecasts: [],
      summary: 'No integer state trajectories recorded up to this step.',
    };
  }

  // Extract distinct consecutive state vectors across the timeline
  const states: number[][] = [];
  const perVarSeries: Map<string, number[]> = new Map(variables.map((v) => [v, []]));

  for (const st of steps) {
    let anyPresent = false;
    const row = new Array(8).fill(0);
    for (let i = 0; i < variables.length; i++) {
      const raw = st.variables[variables[i]];
      if (raw !== undefined && /^-?\d+$/.test(raw.trim())) {
        const val = Math.max(-32768, Math.min(32767, Number(raw.trim())));
        row[i] = val;
        anyPresent = true;
        const hist = perVarSeries.get(variables[i])!;
        if (hist.length === 0 || hist[hist.length - 1] !== val) hist.push(val);
      } else if (states.length > 0) {
        row[i] = states[states.length - 1][i];
      }
    }
    if (!anyPresent) continue;
    const prev = states[states.length - 1];
    if (!prev || prev.some((v, idx) => v !== row[idx])) {
      states.push(row);
    }
  }

  const m = oce_create();
  if (tolerance > 0) oce_set_tolerance(m, tolerance);
  const ent = oce_entity(m);
  const zeroMedium = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const row of states) {
    oce_observe(m, [zeroMedium, row]);
  }

  const desc = oce_describe(m, variables).trim();
  const laws = desc ? desc.split('\n').map((l) => l.trim()).filter(Boolean) : [];
  const mdlBytes = Math.floor(oce_mdl_bits(m) / 8);

  const forecasts: TraceVariableForecast[] = variables.map((name, pIdx) => {
    const values = perVarSeries.get(name) ?? [];
    const seqRule = oce_sequence_rule(values);
    const tag = String(seqRule[0] ?? 'none');
    let rule = 'none';
    let nextValue: number | null = null;
    if (tag === 'const') {
      rule = `constant (${seqRule[1]})`;
      nextValue = oce_sequence_next(values, seqRule);
    } else if (tag === 'add') {
      const d = Number(seqRule[1]);
      rule = `arithmetic (${d >= 0 ? '+' : ''}${d}/step)`;
      nextValue = oce_sequence_next(values, seqRule);
    } else if (tag === 'mul') {
      rule = `geometric (×${seqRule[1]}/step)`;
      nextValue = oce_sequence_next(values, seqRule);
    } else if (tag === 'fib') {
      rule = 'Fibonacci recurrence';
      nextValue = oce_sequence_next(values, seqRule);
    }
    const whyNext = states.length > 0 ? oce_why(m, ent, pIdx, variables) : `inertia: ${name} stays 0`;
    return { name, values, rule, nextValue, whyNext };
  });

  const transitions = Math.max(0, states.length - 1);
  const summary =
    laws.length > 0
      ? `OCE synthesized ${laws.length} causal law${laws.length === 1 ? '' : 's'} (${mdlBytes} B) across ${transitions} state transition${transitions === 1 ? '' : 's'}.`
      : `Observed ${transitions} state transition${transitions === 1 ? '' : 's'} across ${variables.length} numeric variable${variables.length === 1 ? '' : 's'}.`;

  return { variables, transitions, mdlBytes, laws, forecasts, summary };
}
