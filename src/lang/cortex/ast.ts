// Syntax tree for sdev Cortex (cortex-spec.md §5).

import type { Span } from './diagnostics';
import type { TextPart } from './lexer';

// ── Types ────────────────────────────────────────────────────────────────

export type TypeNode =
  | { t: 'name'; name: string; span: Span }
  | { t: 'qual'; mod: string; name: string; span: Span }
  | { t: 'list' | 'map' | 'result'; el: TypeNode; span: Span }
  | { t: 'opt'; inner: TypeNode; span: Span }
  | { t: 'tensor'; dims: string[]; span: Span }
  | { t: 'net'; input: TypeNode; output: TypeNode; span: Span }
  | { t: 'fn'; params: TypeNode[]; ret: TypeNode; span: Span }
  | { t: 'record'; fields: { name: string; type: TypeNode }[]; span: Span };

// ── Expressions ──────────────────────────────────────────────────────────

export interface RecordField {
  name: string;
  value: Expr;
  span: Span;
}

export type Expr =
  | { e: 'int'; value: number; raw: string; span: Span }
  | { e: 'num'; value: number; raw: string; span: Span }
  | { e: 'text'; parts: TextPart[]; raw: string; span: Span }
  | { e: 'bool'; value: boolean; span: Span }
  | { e: 'none'; span: Span }
  | { e: 'name'; name: string; span: Span }
  /** `Ok`, `Err`, `Schema`, or `Enum.Case`. */
  | { e: 'tname'; name: string; member?: string; span: Span }
  /** `Schema { field: value }` */
  | { e: 'construct'; name: string; mod?: string; fields: RecordField[]; span: Span }
  | { e: 'list'; items: Expr[]; span: Span }
  | { e: 'record'; fields: RecordField[]; span: Span }
  | { e: 'unary'; op: '!' | '-'; arg: Expr; span: Span }
  | { e: 'binary'; op: string; left: Expr; right: Expr; span: Span }
  | { e: 'call'; callee: Expr; args: Expr[]; span: Span }
  | { e: 'field'; obj: Expr; name: string; span: Span }
  | { e: 'index'; obj: Expr; index: Expr; span: Span }
  | { e: 'try'; arg: Expr; span: Span }
  | { e: 'paren'; inner: Expr; span: Span }
  | { e: 'todo'; type: TypeNode; span: Span }
  | { e: 'typed'; fname: 'from_json' | 'schema_json'; type: TypeNode; span: Span }
  | { e: 'range'; lo: Expr; hi: Expr; span: Span }
  /** `train net on data { options }` (Phase 3). */
  | { e: 'train'; net: string; data: Expr; options: Extract<Expr, { e: 'record' }>; span: Span };

// ── Statements ───────────────────────────────────────────────────────────

export interface StmtMeta {
  span: Span;
  /** Whole-line comments directly before the statement. */
  comments: string[];
  /** A `// comment` at the end of the statement's first line. */
  trail?: string;
  /** The source had a blank line before this statement (kept by fmt). */
  blank: boolean;
}

export interface Block {
  stmts: Stmt[];
  /** Comments after the last statement, before `}`. */
  endComments: string[];
  span: Span;
}

export type Pattern =
  | { p: 'ok' | 'err'; bind: string; span: Span }
  | { p: 'none'; span: Span }
  | { p: 'case'; type: string; member?: string; span: Span }
  | { p: 'lit'; value: Expr; span: Span }
  | { p: 'wild'; span: Span };

export interface MatchArm {
  pattern: Pattern;
  body: Expr | Block;
  isBlock: boolean;
  span: Span;
  comments: string[];
  trail?: string;
}

export type Stmt = StmtMeta & (
  | { s: 'let' | 'var'; name: string; nameSpan: Span; type?: TypeNode; value: Expr }
  | { s: 'assign'; target: Expr; op: string; value: Expr }
  | { s: 'if'; branches: { cond: Expr; body: Block }[]; els?: Block }
  | { s: 'for'; name: string; nameSpan: Span; iter: Expr; body: Block }
  | { s: 'while'; cond: Expr; body: Block }
  | { s: 'match'; subject: Expr; arms: MatchArm[]; endComments: string[] }
  | { s: 'return'; value?: Expr }
  | { s: 'break' }
  | { s: 'continue' }
  | { s: 'expr'; expr: Expr }
  | { s: 'expect'; expr: Expr; weight?: Expr }
  | { s: 'require'; op: string; value: Expr }
);

// ── Items ────────────────────────────────────────────────────────────────

export interface Param {
  name: string;
  type: TypeNode;
  span: Span;
}

export interface EffectNode {
  path: string[];
  arg?: Expr;
  /** The source had `name()` with empty parentheses. */
  emptyParens: boolean;
  span: Span;
}

export interface Limit {
  kind: 'in' | 'min' | 'max' | 'oneof' | 'pattern';
  values: Expr[];
}

export interface PromptLine {
  kind: 'system' | 'user' | 'assistant' | 'retries' | 'temperature' | 'example';
  value: Expr;
  output?: Expr;
  span: Span;
}

export interface AgentLine {
  kind: 'tools' | 'budget' | 'stop' | 'system';
  names?: string[];
  value?: Expr;
  span: Span;
}

export interface ItemMeta {
  name: string;
  nameSpan: Span;
  span: Span;
  docs: string[];
  comments: string[];
  trail?: string;
  blank: boolean;
}

export type Item = ItemMeta & (
  | { i: 'import'; path: string[]; version?: number; alias?: string }
  | { i: 'const'; type: TypeNode; value: Expr }
  | { i: 'fn'; params: Param[]; ret: TypeNode; effects?: EffectNode[]; body: Block }
  | { i: 'schema'; fields: { name: string; type: TypeNode; limits: Limit[]; span: Span; trail?: string; comments: string[] }[]; endComments: string[] }
  | { i: 'enum'; cases: { name: string; span: Span }[] }
  | { i: 'model'; value: Expr }
  | { i: 'prompt'; params: Param[]; ret: TypeNode; using: string; lines: PromptLine[] }
  | { i: 'tool'; params: Param[]; ret: TypeNode; effects: EffectNode[]; approve: boolean; body: Block }
  | { i: 'agent'; params: Param[]; ret: TypeNode; using: string; lines: AgentLine[] }
  | { i: 'dataset'; type: TypeNode; value: Expr }
  | { i: 'eval'; over: string; as: string; body: Block }
  | { i: 'test'; body: Block }
  | { i: 'net'; type: TypeNode; value: Expr }
);

export interface FileAst {
  items: Item[];
  endComments: string[];
}

export function itemId(item: Item): string {
  return `${item.i} ${item.name}`;
}
