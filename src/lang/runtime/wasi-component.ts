/**
 * SDEV WASI 0.2 Component Model Exporter (`src/lang/runtime/wasi-component.ts`)
 *
 * Compiles SDEV programs (both v1 Classic and `#!sdev v2` Prism / Extended v2) into:
 * 1. Canonical WIT (WebAssembly Interface Types) 0.2 definitions (`.wit`)
 * 2. Executable WebAssembly binary modules (`.wasm`) supporting multi-statement
 *    functions, mutable locals, `if`/`else`, `while` and `for`/`range` loops,
 *    `break`/`continue`, early `return`, inter-function calls & recursion,
 *    math intrinsics, `cabi_realloc` linear-memory bump allocation, Canonical ABI
 *    `[ptr, len]` UTF-8 string descriptors, and embedded `component-type:sdev-wit`
 * 3. Ready-to-use polyglot host bindings for Rust, Python, Node/TS, and Go
 */

import { Lexer } from '../core/lexer';
import { Parser } from '../core/parser';
import { understand } from '../agent';
import * as AST from '../core/ast';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS parser module shared with v2 oracle & native backends
import { parseWithKinds } from '@/lang-bridge/v2-parser.mjs';
import { lazyModuleRunner } from './sdev-module';
import SDEV_WASI_SRC from '../../../lang/runtime/wasi.sdev?raw';

const getWasiRunner = lazyModuleRunner(SDEV_WASI_SRC);

export type WitType = 'f64' | 's32' | 'bool' | 'string' | 'list<f64>';

// ============================================================
// Unified Function IR (Normalizes v1 Classic & v2 Prism ASTs)
// ============================================================

type WasiIrBinOp =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '=='
  | '!='
  | '<'
  | '>'
  | '<='
  | '>='
  | 'and'
  | 'or';

export type WasiIrExpr =
  | { k: 'num'; v: number }
  | { k: 'bool'; v: boolean }
  | { k: 'str'; v: string }
  | { k: 'list'; items: WasiIrExpr[] }
  | { k: 'index'; target: WasiIrExpr; idx: WasiIrExpr }
  | { k: 'var'; name: string }
  | { k: 'un'; op: '-' | 'not'; x: WasiIrExpr }
  | { k: 'bin'; op: WasiIrBinOp; l: WasiIrExpr; r: WasiIrExpr }
  | { k: 'ternary'; cond: WasiIrExpr; thenExpr: WasiIrExpr; elseExpr: WasiIrExpr }
  | { k: 'call'; name: string; args: WasiIrExpr[] };

export type WasiIrStmt =
  | { k: 'set'; name: string; expr: WasiIrExpr }
  | { k: 'if'; cond: WasiIrExpr; then_: WasiIrStmt[]; else_: WasiIrStmt[] }
  | { k: 'while'; cond: WasiIrExpr; body: WasiIrStmt[] }
  | {
      k: 'forRange';
      varName: string;
      start: WasiIrExpr;
      stop: WasiIrExpr;
      step: WasiIrExpr;
      body: WasiIrStmt[];
    }
  | {
      k: 'forList';
      varName: string;
      listExpr: WasiIrExpr;
      body: WasiIrStmt[];
    }
  | { k: 'break' }
  | { k: 'continue' }
  | { k: 'return'; expr: WasiIrExpr | null }
  | { k: 'expr'; expr: WasiIrExpr };

export interface ExportedFunctionSpec {
  name: string;
  witName: string;
  params: { name: string; type: WitType }[];
  returnType: WitType;
  bodyAst?: AST.ASTNode[];
  irBody?: WasiIrStmt[];
  doc?: string;
}

export interface WasiComponentBundle {
  packageName: string;
  worldName: string;
  wit: string;
  /** Core WebAssembly module (`\0asm\x01\x00\x00\x00`), directly instantiable via `WebAssembly.instantiate`. */
  wasmBytes: Uint8Array;
  /** WASI 0.2 Component Model binary container (`\0asm\x0d\x00\x01\x00`) wrapping `wasmBytes` + WIT metadata. */
  componentBytes: Uint8Array;
  exports: ExportedFunctionSpec[];
  bindings: {
    typescript: string;
    python: string;
    rust: string;
    go: string;
  };
}

function toKebabCase(identifier: string): string {
  return getWasiRunner().callStr('wasi_to_kebab', identifier);
}

// ============================================================
// v1 Classic AST -> WasiIr Lowering
// ============================================================

function getFuncBodyStatements(fn: AST.FuncDeclaration): AST.ASTNode[] {
  const b = fn.body as unknown as AST.ASTNode[] | AST.BlockStatement | undefined;
  if (!b) return [];
  if (Array.isArray(b)) return b;
  if ('statements' in b && Array.isArray(b.statements)) return b.statements;
  return [];
}

function blockToNodes(b: AST.BlockStatement | AST.IfStatement | undefined): AST.ASTNode[] {
  if (!b) return [];
  if (b.type === 'IfStatement') return [b];
  if (Array.isArray(b.statements)) return b.statements;
  return [];
}

function mapV1BinOp(op: string): WasiIrBinOp {
  switch (op) {
    case '+':
      return '+';
    case '-':
      return '-';
    case '*':
      return '*';
    case '/':
    case '//':
      return '/';
    case '%':
      return '%';
    case '==':
    case 'equals':
    case 'is':
      return '==';
    case '!=':
    case 'differs':
    case 'is not':
      return '!=';
    case '<':
      return '<';
    case '>':
      return '>';
    case '<=':
      return '<=';
    case '>=':
      return '>=';
    case '&&':
    case 'and':
    case 'also':
      return 'and';
    case '||':
    case 'or':
    case 'either':
      return 'or';
    default:
      return '+';
  }
}

function lowerV1Expr(node: AST.ASTNode | undefined): WasiIrExpr {
  if (!node) return { k: 'num', v: 0 };
  switch (node.type) {
    case 'NumberLiteral':
      return { k: 'num', v: node.value };
    case 'BooleanLiteral':
      return { k: 'bool', v: node.value };
    case 'NullLiteral':
      return { k: 'num', v: 0 };
    case 'StringLiteral':
      return { k: 'str', v: node.value };
    case 'ArrayLiteral':
      return { k: 'list', items: node.elements.map(lowerV1Expr) };
    case 'IndexExpr':
      return { k: 'index', target: lowerV1Expr(node.object), idx: lowerV1Expr(node.index) };
    case 'Identifier':
      return { k: 'var', name: node.name };
    case 'UnaryExpr': {
      if (node.operator === '-') {
        return { k: 'un', op: '-', x: lowerV1Expr(node.operand) };
      }
      if (node.operator === '!' || node.operator === 'not' || node.operator === 'isnt') {
        return { k: 'un', op: 'not', x: lowerV1Expr(node.operand) };
      }
      return lowerV1Expr(node.operand);
    }
    case 'BinaryExpr': {
      if (node.operator === '**' || node.operator === '^') {
        return {
          k: 'call',
          name: 'pow',
          args: [lowerV1Expr(node.left), lowerV1Expr(node.right)],
        };
      }
      const ir = {
        k: 'bin' as const,
        op: mapV1BinOp(node.operator),
        l: lowerV1Expr(node.left),
        r: lowerV1Expr(node.right),
      };
      if (node.operator === '//') {
        return { k: 'call', name: 'floor', args: [ir] };
      }
      return ir;
    }
    case 'TernaryExpr':
      return {
        k: 'ternary',
        cond: lowerV1Expr(node.condition),
        thenExpr: lowerV1Expr(node.thenExpr),
        elseExpr: lowerV1Expr(node.elseExpr),
      };
    case 'CallExpr': {
      const name =
        node.callee.type === 'Identifier'
          ? node.callee.name
          : node.callee.type === 'MemberExpr'
          ? node.callee.property
          : '';
      return {
        k: 'call',
        name,
        args: node.args.map((a) => lowerV1Expr(a.type === 'KeywordArg' ? a.value : a)),
      };
    }
    default:
      return { k: 'num', v: 0 };
  }
}

function extractRangeSpec(
  iterExpr: WasiIrExpr
): { start: WasiIrExpr; stop: WasiIrExpr; step: WasiIrExpr } | null {
  if (iterExpr.k === 'call' && (iterExpr.name === 'range' || iterExpr.name === 'span')) {
    const args = iterExpr.args;
    if (args.length === 1) {
      return { start: { k: 'num', v: 0 }, stop: args[0], step: { k: 'num', v: 1 } };
    }
    if (args.length === 2) {
      return { start: args[0], stop: args[1], step: { k: 'num', v: 1 } };
    }
    if (args.length >= 3) {
      return { start: args[0], stop: args[1], step: args[2] };
    }
  }
  return null;
}

function lowerV1Stmts(nodes: AST.ASTNode[]): WasiIrStmt[] {
  const out: WasiIrStmt[] = [];
  for (const stmt of nodes) {
    switch (stmt.type) {
      case 'LetStatement':
        out.push({ k: 'set', name: stmt.name, expr: lowerV1Expr(stmt.value) });
        break;
      case 'AssignStatement':
        out.push({ k: 'set', name: stmt.name, expr: lowerV1Expr(stmt.value) });
        break;
      case 'AugAssignStatement': {
        if (stmt.target.type === 'Identifier') {
          const baseOp = stmt.operator.replace(/=$/, '');
          const lhs: WasiIrExpr = { k: 'var', name: stmt.target.name };
          const rhs = lowerV1Expr(stmt.value);
          const expr: WasiIrExpr =
            baseOp === '**'
              ? { k: 'call', name: 'pow', args: [lhs, rhs] }
              : baseOp === '//'
              ? { k: 'call', name: 'floor', args: [{ k: 'bin', op: '/', l: lhs, r: rhs }] }
              : { k: 'bin', op: mapV1BinOp(baseOp), l: lhs, r: rhs };
          out.push({ k: 'set', name: stmt.target.name, expr });
        }
        break;
      }
      case 'IfStatement':
        out.push({
          k: 'if',
          cond: lowerV1Expr(stmt.condition),
          then_: lowerV1Stmts(blockToNodes(stmt.thenBranch)),
          else_: lowerV1Stmts(blockToNodes(stmt.elseBranch)),
        });
        break;
      case 'WhileStatement':
        out.push({
          k: 'while',
          cond: lowerV1Expr(stmt.condition),
          body: lowerV1Stmts(blockToNodes(stmt.body)),
        });
        break;
      case 'ForEachStatement':
      case 'ForInStatement': {
        const iterIr = lowerV1Expr(stmt.iterable);
        const range = extractRangeSpec(iterIr);
        if (range) {
          out.push({
            k: 'forRange',
            varName: stmt.variable,
            start: range.start,
            stop: range.stop,
            step: range.step,
            body: lowerV1Stmts(blockToNodes(stmt.body)),
          });
        } else if (stmt.iterable.type === 'ArrayLiteral') {
          // Unroll constant array literal iteration cleanly for scalar WASM
          const bodyIr = lowerV1Stmts(blockToNodes(stmt.body));
          for (const elem of stmt.iterable.elements) {
            out.push({ k: 'set', name: stmt.variable, expr: lowerV1Expr(elem) });
            out.push(...bodyIr);
          }
        } else {
          out.push({
            k: 'forList',
            varName: stmt.variable,
            listExpr: iterIr,
            body: lowerV1Stmts(blockToNodes(stmt.body)),
          });
        }
        break;
      }
      case 'BreakStatement':
        out.push({ k: 'break' });
        break;
      case 'ContinueStatement':
        out.push({ k: 'continue' });
        break;
      case 'ReturnStatement':
        out.push({ k: 'return', expr: stmt.value ? lowerV1Expr(stmt.value) : null });
        break;
      case 'ExpressionStatement':
        out.push({ k: 'expr', expr: lowerV1Expr(stmt.expression) });
        break;
      case 'BlockStatement':
        out.push(...lowerV1Stmts(stmt.statements));
        break;
      default:
        break;
    }
  }
  return out;
}

// ============================================================
// v2 Prism / Extended AST -> WasiIr Lowering
// ============================================================

interface V2Node {
  k: string;
  [key: string]: unknown;
}

function mapV2BinOp(op: string): WasiIrBinOp {
  switch (op) {
    case '+':
      return '+';
    case '-':
      return '-';
    case '*':
      return '*';
    case '/':
      return '/';
    case '%':
      return '%';
    case 'is':
    case '==':
      return '==';
    case 'isnot':
    case '!=':
      return '!=';
    case '<':
      return '<';
    case '>':
      return '>';
    case '<=':
      return '<=';
    case '>=':
      return '>=';
    case 'and':
      return 'and';
    case 'or':
      return 'or';
    default:
      return '+';
  }
}

function lowerV2Expr(node: V2Node | null | undefined): WasiIrExpr {
  if (!node) return { k: 'num', v: 0 };
  switch (node.k) {
    case 'num':
    case 'fnum':
      return { k: 'num', v: Number(node.v ?? 0) };
    case 'str':
      return { k: 'str', v: String(node.v ?? '') };
    case 'list':
      return { k: 'list', items: ((node.items as V2Node[]) ?? []).map(lowerV2Expr) };
    case 'index':
      return {
        k: 'index',
        target: lowerV2Expr(node.target as V2Node),
        idx: lowerV2Expr(node.idx as V2Node),
      };
    case 'ident':
      return { k: 'var', name: String(node.name ?? '') };
    case 'un':
      return {
        k: 'un',
        op: node.op === 'not' ? 'not' : '-',
        x: lowerV2Expr(node.x as V2Node),
      };
    case 'bin':
      return {
        k: 'bin',
        op: mapV2BinOp(String(node.op ?? '+')),
        l: lowerV2Expr(node.l as V2Node),
        r: lowerV2Expr(node.r as V2Node),
      };
    case 'call':
      return {
        k: 'call',
        name: String(node.name ?? ''),
        args: ((node.args as V2Node[]) ?? []).map(lowerV2Expr),
      };
    default:
      return { k: 'num', v: 0 };
  }
}

function lowerV2Stmts(stmts: V2Node[] | null | undefined): WasiIrStmt[] {
  if (!stmts) return [];
  const out: WasiIrStmt[] = [];
  for (const s of stmts) {
    switch (s.k) {
      case 'set':
        out.push({ k: 'set', name: String(s.name), expr: lowerV2Expr(s.expr as V2Node) });
        break;
      case 'if':
        out.push({
          k: 'if',
          cond: lowerV2Expr(s.cond as V2Node),
          then_: lowerV2Stmts(s.then_ as V2Node[]),
          else_: lowerV2Stmts((s.else_ as V2Node[]) ?? []),
        });
        break;
      case 'while':
        out.push({
          k: 'while',
          cond: lowerV2Expr(s.cond as V2Node),
          body: lowerV2Stmts(s.body as V2Node[]),
        });
        break;
      case 'foreach': {
        const rawIter = s.iter as V2Node;
        const iterIr = lowerV2Expr(rawIter);
        const range = extractRangeSpec(iterIr);
        const varName = String(s.name);
        if (range) {
          out.push({
            k: 'forRange',
            varName,
            start: range.start,
            stop: range.stop,
            step: range.step,
            body: lowerV2Stmts(s.body as V2Node[]),
          });
        } else if (rawIter?.k === 'list' && Array.isArray(rawIter.items)) {
          const bodyIr = lowerV2Stmts(s.body as V2Node[]);
          for (const elem of rawIter.items as V2Node[]) {
            out.push({ k: 'set', name: varName, expr: lowerV2Expr(elem) });
            out.push(...bodyIr);
          }
        } else {
          out.push({
            k: 'forList',
            varName,
            listExpr: iterIr,
            body: lowerV2Stmts(s.body as V2Node[]),
          });
        }
        break;
      }
      case 'break':
        out.push({ k: 'break' });
        break;
      case 'continue':
        out.push({ k: 'continue' });
        break;
      case 'return':
        out.push({ k: 'return', expr: s.expr ? lowerV2Expr(s.expr as V2Node) : null });
        break;
      case 'exprStmt':
        out.push({ k: 'expr', expr: lowerV2Expr(s.expr as V2Node) });
        break;
      default:
        break;
    }
  }
  return out;
}

// ============================================================
// Usage-Driven Type Inference over WasiIr
// ============================================================

const STRING_RETURNING_CALLS = new Set(['concat', 'str', 'morph_text', 'upper', 'lower', 'trim']);
const STRING_ARG_CALLS = new Set([
  'concat',
  'upper',
  'lower',
  'trim',
  'length',
  'measure',
  'substr',
  'ord',
  'find',
  'contains',
]);
const BOOL_OPS = new Set<WasiIrBinOp>(['==', '!=', '<', '>', '<=', '>=', 'and', 'or']);

function inferFunctionTypesFromIr(
  paramNames: string[],
  stmts: WasiIrStmt[],
  paramTypeHints?: Map<string, WitType>,
  returnTypeHint?: WitType
): {
  params: { name: string; type: WitType }[];
  returnType: WitType;
} {
  const stringVars = new Set<string>();
  const listVars = new Set<string>();
  const numericVars = new Set<string>();

  if (paramTypeHints) {
    for (const [k, t] of paramTypeHints) {
      if (t === 'string') stringVars.add(k);
      else if (t === 'list<f64>') listVars.add(k);
      else numericVars.add(k);
    }
  }

  function isListExpr(e: WasiIrExpr | null): boolean {
    if (!e) return false;
    if (e.k === 'list') return true;
    if (e.k === 'var') return listVars.has(e.name);
    if (e.k === 'ternary') return isListExpr(e.thenExpr) || isListExpr(e.elseExpr);
    return false;
  }

  function isStringExpr(e: WasiIrExpr | null): boolean {
    if (!e) return false;
    if (e.k === 'str') return true;
    if (e.k === 'var') return stringVars.has(e.name);
    if (e.k === 'call' && STRING_RETURNING_CALLS.has(e.name)) return true;
    if (e.k === 'bin' && e.op === '+') return isStringExpr(e.l) || isStringExpr(e.r);
    if (e.k === 'ternary') return isStringExpr(e.thenExpr) || isStringExpr(e.elseExpr);
    return false;
  }

  function isBoolExpr(e: WasiIrExpr | null): boolean {
    if (!e) return false;
    if (e.k === 'bool') return true;
    if (e.k === 'un' && e.op === 'not') return true;
    if (e.k === 'bin' && BOOL_OPS.has(e.op)) return true;
    return false;
  }

  function markVarUsageExpr(e: WasiIrExpr | null): void {
    if (!e) return;
    switch (e.k) {
      case 'list':
        e.items.forEach(markVarUsageExpr);
        break;
      case 'index':
        if (e.target.k === 'var' && !stringVars.has(e.target.name)) {
          listVars.add(e.target.name);
        }
        if (e.idx.k === 'var') numericVars.add(e.idx.name);
        markVarUsageExpr(e.target);
        markVarUsageExpr(e.idx);
        break;
      case 'un':
        if (e.op === '-' && e.x.k === 'var') numericVars.add(e.x.name);
        markVarUsageExpr(e.x);
        break;
      case 'bin':
        if (e.op === '+') {
          if (isStringExpr(e.l) && e.r.k === 'var' && !numericVars.has(e.r.name) && !listVars.has(e.r.name)) {
            stringVars.add(e.r.name);
          } else if (isStringExpr(e.r) && e.l.k === 'var' && !numericVars.has(e.l.name) && !listVars.has(e.l.name)) {
            stringVars.add(e.l.name);
          }
        } else if (['-', '*', '/', '%', '<', '>', '<=', '>='].includes(e.op)) {
          if (e.l.k === 'var') numericVars.add(e.l.name);
          if (e.r.k === 'var') numericVars.add(e.r.name);
        }
        markVarUsageExpr(e.l);
        markVarUsageExpr(e.r);
        break;
      case 'ternary':
        markVarUsageExpr(e.cond);
        markVarUsageExpr(e.thenExpr);
        markVarUsageExpr(e.elseExpr);
        break;
      case 'call':
        if (e.name === 'sum' && e.args[0]?.k === 'var') {
          listVars.add(e.args[0].name);
        } else if (STRING_ARG_CALLS.has(e.name) && e.name !== 'length' && e.name !== 'measure') {
          for (const a of e.args) {
            if (a.k === 'var' && !numericVars.has(a.name) && !listVars.has(a.name)) {
              stringVars.add(a.name);
            }
          }
        }
        e.args.forEach(markVarUsageExpr);
        break;
      default:
        break;
    }
  }

  let sawReturn = false;
  let returnsString = false;
  let returnsList = false;
  let allReturnsBool = true;

  function scanStmts(list: WasiIrStmt[]): void {
    for (const s of list) {
      switch (s.k) {
        case 'set':
          markVarUsageExpr(s.expr);
          if (isStringExpr(s.expr)) stringVars.add(s.name);
          if (isListExpr(s.expr)) listVars.add(s.name);
          break;
        case 'if':
          markVarUsageExpr(s.cond);
          scanStmts(s.then_);
          scanStmts(s.else_);
          break;
        case 'while':
          markVarUsageExpr(s.cond);
          scanStmts(s.body);
          break;
        case 'forRange':
          numericVars.add(s.varName);
          markVarUsageExpr(s.start);
          markVarUsageExpr(s.stop);
          markVarUsageExpr(s.step);
          scanStmts(s.body);
          break;
        case 'forList':
          numericVars.add(s.varName);
          if (s.listExpr.k === 'var') listVars.add(s.listExpr.name);
          markVarUsageExpr(s.listExpr);
          scanStmts(s.body);
          break;
        case 'return':
          sawReturn = true;
          markVarUsageExpr(s.expr);
          if (isStringExpr(s.expr)) returnsString = true;
          if (isListExpr(s.expr)) returnsList = true;
          if (!isBoolExpr(s.expr)) allReturnsBool = false;
          break;
        case 'expr':
          markVarUsageExpr(s.expr);
          break;
        default:
          break;
      }
    }
  }

  // Two passes so local string/list assignments propagate into parameter usage
  scanStmts(stmts);
  sawReturn = false;
  returnsString = false;
  returnsList = false;
  allReturnsBool = true;
  scanStmts(stmts);

  if (!sawReturn && stmts.length > 0) {
    const last = stmts[stmts.length - 1];
    if (last.k === 'expr') {
      sawReturn = true;
      if (isStringExpr(last.expr)) returnsString = true;
      if (isListExpr(last.expr)) returnsList = true;
      if (!isBoolExpr(last.expr)) allReturnsBool = false;
    }
  }

  const returnType: WitType =
    returnTypeHint ??
    (returnsList
      ? 'list<f64>'
      : returnsString
      ? 'string'
      : sawReturn && allReturnsBool
      ? 'bool'
      : 'f64');

  const params = paramNames.map((p) => ({
    name: p,
    type: (paramTypeHints?.get(p) ??
      (listVars.has(p) ? 'list<f64>' : stringVars.has(p) ? 'string' : 'f64')) as WitType,
  }));

  return { params, returnType };
}

function annotationToWitType(ann: AST.ASTNode | undefined): WitType | undefined {
  if (!ann || ann.type !== 'Identifier') return undefined;
  const n = ann.name.toLowerCase();
  if (n === 'string' || n === 'text' || n === 'str') return 'string';
  if (n === 'bool' || n === 'boolean') return 'bool';
  if (n === 'int' || n === 'i32' || n === 's32') return 's32';
  if (n === 'number' || n === 'float' || n === 'f64') return 'f64';
  return undefined;
}

function looksLikeV2Source(source: string): boolean {
  if (/^\s*#!sdev\s+v2\b/m.test(source)) return true;
  if (/^\s*to\s+[\p{L}_][\p{L}\p{N}_]*(?:\s+with\b|\s*$)/mu.test(source)) return true;
  return false;
}

/**
 * Extract exported functions from SDEV source code (supports both v1 Classic
 * and `#!sdev v2` Prism / Extended v2 functions).
 */
export function extractWasiExports(source: string): ExportedFunctionSpec[] {
  // 1. Try v2 Prism / Extended v2 parser first when source uses v2 syntax
  if (looksLikeV2Source(source)) {
    try {
      const { ast } = parseWithKinds(source, () => '') as { ast: V2Node[] };
      const exports: ExportedFunctionSpec[] = [];
      for (const stmt of ast) {
        if (stmt.k === 'func') {
          const name = String(stmt.name ?? '');
          // Skip lowered runtime helper functions (`__ext_*`) from Extended v2 stdlib
          if (name.startsWith('__ext_')) continue;
          const paramNames = ((stmt.params as string[]) ?? []).map(String);
          const irBody = lowerV2Stmts(stmt.body as V2Node[]);
          const { params, returnType } = inferFunctionTypesFromIr(paramNames, irBody);
          exports.push({
            name,
            witName: toKebabCase(name),
            params,
            returnType,
            irBody,
          });
        }
      }
      if (exports.length > 0) return exports;
    } catch {
      // Fall through to understander + v1 parser
    }
  }

  // 2. Classic v1 & Syntax-Free (via understander)
  const understood = understand(source);
  const canonical = understood.changed ? understood.source : source;

  let ast: AST.Program;
  try {
    const tokens = new Lexer(canonical).tokenize();
    ast = new Parser(tokens).parse();
  } catch {
    return [];
  }

  const exports: ExportedFunctionSpec[] = [];
  for (const stmt of ast.statements) {
    if (stmt.type === 'FuncDeclaration') {
      const bodyNodes = getFuncBodyStatements(stmt);
      const irBody = lowerV1Stmts(bodyNodes);
      const paramHints = new Map<string, WitType>();
      for (const ps of stmt.paramSpecs ?? []) {
        const wt = annotationToWitType(ps.annotation);
        if (wt) paramHints.set(ps.name, wt);
      }
      const retHint = annotationToWitType(stmt.returnType);
      const { params, returnType } = inferFunctionTypesFromIr(
        stmt.params,
        irBody,
        paramHints,
        retHint
      );
      exports.push({
        name: stmt.name,
        witName: toKebabCase(stmt.name),
        params,
        returnType,
        bodyAst: bodyNodes,
        irBody,
      });
    }
  }

  return exports;
}

/**
 * Generate a WASI 0.2 WIT specification file from extracted SDEV exports.
 */
export function generateWitSpec(
  exports: ExportedFunctionSpec[],
  moduleName = 'sdev-module'
): string {
  const cleanName = moduleName.replace(/\.sdev$/i, '') || 'sdev-module';
  const specs = exports.map((fn) => [
    fn.name,
    fn.params.map((p) => [p.name, p.type]),
    fn.returnType,
  ]);
  return getWasiRunner().callStr('wasi_generate_wit', cleanName, specs);
}

// ============================================================
// Binary WebAssembly (.wasm) Encoder & Multi-Statement Compiler
// ============================================================

const WASM_I32 = 0x7f;
const WASM_F64 = 0x7c;
const WASM_VOID = 0x40;

const DESC_AREA_BASE = 0x0100; // Static [ptr: i32, len: i32] string descriptors
const DATA_BYTES_BASE = 0x0400; // Static UTF-8 string bytes
const HEAP_INIT_BASE = 0x2000; // Bump-allocator heap start for cabi_realloc

function encodeUleb128(value: number): number[] {
  let v = value >>> 0;
  const out: number[] = [];
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    out.push(byte);
  } while (v !== 0);
  return out;
}

function encodeSleb128(value: number): number[] {
  let v = value | 0;
  const out: number[] = [];
  while (true) {
    const byte = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (byte & 0x40) === 0) || (v === -1 && (byte & 0x40) !== 0)) {
      out.push(byte);
      return out;
    }
    out.push(byte | 0x80);
  }
}

function encodeF64(value: number): number[] {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, value, true);
  return Array.from(new Uint8Array(buf));
}

function encodeU32LE(value: number): number[] {
  const v = value >>> 0;
  return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
}

function encodeString(str: string): number[] {
  const utf8 = Array.from(new TextEncoder().encode(str));
  return [...encodeUleb128(utf8.length), ...utf8];
}

function encodeSection(sectionId: number, payload: number[]): number[] {
  return [sectionId, ...encodeUleb128(payload.length), ...payload];
}

function witTypeToWasmValType(t: WitType): number {
  return t === 'string' || t === 'list<f64>' || t === 'bool' || t === 's32' ? WASM_I32 : WASM_F64;
}

interface StringTable {
  intern(text: string): number; // returns static descriptor address in linear memory
  buildDataSegments(): number[][];
}

function createStringTable(): StringTable {
  const encoder = new TextEncoder();
  const map = new Map<string, number>();
  const descBytes: number[] = [];
  const strBytes: number[] = [];

  return {
    intern(text: string): number {
      const existing = map.get(text);
      if (existing !== undefined) return existing;
      const utf8 = Array.from(encoder.encode(text));
      const strPtr = DATA_BYTES_BASE + strBytes.length;
      strBytes.push(...utf8);
      const descAddr = DESC_AREA_BASE + descBytes.length;
      descBytes.push(...encodeU32LE(strPtr), ...encodeU32LE(utf8.length));
      map.set(text, descAddr);
      return descAddr;
    },
    buildDataSegments(): number[][] {
      const segs: number[][] = [];
      if (descBytes.length > 0) {
        segs.push([
          0x00, // active memory 0
          0x41,
          ...encodeSleb128(DESC_AREA_BASE),
          0x0b,
          ...encodeUleb128(descBytes.length),
          ...descBytes,
        ]);
      }
      if (strBytes.length > 0) {
        segs.push([
          0x00,
          0x41,
          ...encodeSleb128(DATA_BYTES_BASE),
          0x0b,
          ...encodeUleb128(strBytes.length),
          ...strBytes,
        ]);
      }
      return segs;
    },
  };
}

/**
 * Emit `cabi_realloc(oldPtr: i32, oldSize: i32, align: i32, newSize: i32) -> i32`.
 * Uses global 0 (`$heap_ptr`) as an aligned bump allocator with copy-on-grow.
 */
function buildCabiReallocBody(): number[] {
  // Params: 0=oldPtr, 1=oldSize, 2=align, 3=newSize
  // Locals: 4=alignedPtr, 5=effAlign, 6=copyLen, 7=i
  const localsDecl = [0x01, ...encodeUleb128(4), WASM_I32];
  const code: number[] = [
    // effAlign = align > 1 ? align : 1
    0x20, 0x02, // local.get $align
    0x41, 0x01, // i32.const 1
    0x4a, // i32.gt_s
    0x04, WASM_I32, // if (result i32)
    0x20, 0x02,
    0x05, // else
    0x41, 0x01,
    0x0b, // end
    0x21, 0x05, // local.set $effAlign

    // alignedPtr = (global.get(0) + effAlign - 1) & ~(effAlign - 1)
    0x23, 0x00, // global.get $heap_ptr
    0x20, 0x05, // local.get $effAlign
    0x6a, // i32.add
    0x41, 0x01,
    0x6b, // i32.sub
    0x41, 0x00,
    0x20, 0x05,
    0x6b, // 0 - effAlign == ~(effAlign - 1) for power-of-two align
    0x71, // i32.and
    0x21, 0x04, // local.set $alignedPtr

    // global.set(0, alignedPtr + (newSize > 0 ? newSize : 0))
    0x20, 0x04,
    0x20, 0x03, // local.get $newSize
    0x41, 0x00,
    0x4a, // newSize > 0
    0x04, WASM_I32,
    0x20, 0x03,
    0x05,
    0x41, 0x00,
    0x0b,
    0x6a,
    0x24, 0x00, // global.set $heap_ptr

    // If oldPtr != 0 && oldSize > 0, copy min(oldSize, newSize) bytes
    0x20, 0x00,
    0x41, 0x00,
    0x47, // oldPtr != 0
    0x20, 0x01,
    0x41, 0x00,
    0x4a, // oldSize > 0
    0x71, // and
    0x04, WASM_VOID, // if
    // copyLen = oldSize < newSize ? oldSize : newSize
    0x20, 0x01,
    0x20, 0x03,
    0x20, 0x01,
    0x20, 0x03,
    0x48, // i32.lt_s
    0x1b, // select
    0x21, 0x06, // local.set $copyLen
    0x41, 0x00,
    0x21, 0x07, // i = 0
    0x02, WASM_VOID, // block
    0x03, WASM_VOID, // loop
    0x20, 0x07,
    0x20, 0x06,
    0x4e, // i >= copyLen
    0x0d, 0x01, // br_if 1
    // mem8[alignedPtr + i] = mem8[oldPtr + i]
    0x20, 0x04,
    0x20, 0x07,
    0x6a,
    0x20, 0x00,
    0x20, 0x07,
    0x6a,
    0x2d, 0x00, 0x00, // i32.load8_u
    0x3a, 0x00, 0x00, // i32.store8
    0x20, 0x07,
    0x41, 0x01,
    0x6a,
    0x21, 0x07,
    0x0c, 0x00, // br 0
    0x0b, // end loop
    0x0b, // end block
    0x0b, // end if

    0x20, 0x04, // return alignedPtr
    0x0b, // end func
  ];
  const body = [...localsDecl, ...code];
  return [...encodeUleb128(body.length), ...body];
}

/**
 * Emit `$str_concat(descA: i32, descB: i32) -> i32` (calls `cabi_realloc` at func index 0).
 * Safely bounds-checks descriptors so dummy integer calls never trap.
 */
function buildStrConcatBody(cabiReallocIdx: number): number[] {
  // Params: 0=descA, 1=descB
  // Locals: 2=ptrA, 3=lenA, 4=ptrB, 5=lenB, 6=outBuf, 7=outDesc, 8=i
  const localsDecl = [0x01, ...encodeUleb128(7), WASM_I32];
  const safeLoadDesc = (descLocal: number, ptrLocal: number, lenLocal: number): number[] => [
    // Valid descriptor: desc >= DESC_AREA_BASE && desc <= 65528
    0x20, descLocal,
    0x41, ...encodeSleb128(DESC_AREA_BASE),
    0x4e, // >= DESC_AREA_BASE
    0x20, descLocal,
    0x41, ...encodeSleb128(65528),
    0x4c, // <= 65528
    0x71,
    0x04, WASM_VOID,
    0x20, descLocal,
    0x28, 0x02, 0x00, // i32.load offset 0 -> ptr
    0x21, ptrLocal,
    0x20, descLocal,
    0x28, 0x02, 0x04, // i32.load offset 4 -> len
    0x21, lenLocal,
    0x05,
    0x41, 0x00,
    0x21, ptrLocal,
    0x41, 0x00,
    0x21, lenLocal,
    0x0b,
  ];

  const copyLoop = (srcPtr: number, srcLen: number, dstBaseExpr: number[], iLocal: number): number[] => [
    0x41, 0x00,
    0x21, iLocal,
    0x02, WASM_VOID,
    0x03, WASM_VOID,
    0x20, iLocal,
    0x20, srcLen,
    0x4e, // i >= srcLen
    0x0d, 0x01,
    ...dstBaseExpr,
    0x20, iLocal,
    0x6a,
    0x20, srcPtr,
    0x20, iLocal,
    0x6a,
    0x2d, 0x00, 0x00,
    0x3a, 0x00, 0x00,
    0x20, iLocal,
    0x41, 0x01,
    0x6a,
    0x21, iLocal,
    0x0c, 0x00,
    0x0b,
    0x0b,
  ];

  const code: number[] = [
    ...safeLoadDesc(0, 2, 3),
    ...safeLoadDesc(1, 4, 5),

    // outBuf = cabi_realloc(0, 0, 1, lenA + lenB)
    0x41, 0x00,
    0x41, 0x00,
    0x41, 0x01,
    0x20, 0x03,
    0x20, 0x05,
    0x6a,
    0x10, ...encodeUleb128(cabiReallocIdx),
    0x21, 0x06,

    ...copyLoop(2, 3, [0x20, 0x06], 8),
    ...copyLoop(4, 5, [0x20, 0x06, 0x20, 0x03, 0x6a], 8),

    // outDesc = cabi_realloc(0, 0, 4, 8)
    0x41, 0x00,
    0x41, 0x00,
    0x41, 0x04,
    0x41, 0x08,
    0x10, ...encodeUleb128(cabiReallocIdx),
    0x21, 0x07,

    // store [outBuf, lenA + lenB]
    0x20, 0x07,
    0x20, 0x06,
    0x36, 0x02, 0x00,
    0x20, 0x07,
    0x20, 0x03,
    0x20, 0x05,
    0x6a,
    0x36, 0x02, 0x04,

    0x20, 0x07,
    0x0b,
  ];
  const body = [...localsDecl, ...code];
  return [...encodeUleb128(body.length), ...body];
}

interface ModuleFnInfo {
  wasmFuncIdx: number;
  paramTypes: number[];
  resultType: number;
}

interface FuncCompileCtx {
  locals: Map<string, { idx: number; valType: number; witType?: WitType }>;
  localDecls: number[]; // valTypes of non-param locals in index order
  nextLocalIdx: number;
  resultType: number;
  returnWitType: WitType;
  moduleFns: Map<string, ModuleFnInfo>;
  strings: StringTable;
  cabiReallocIdx: number;
  strConcatIdx: number;
  depth: number;
  loops: { breakDepth: number; continueDepth: number }[];
  allocTemp(valType: number): number;
}

function collectAssignedLocals(
  stmts: WasiIrStmt[],
  ctx: {
    params: Map<string, number>;
    strings: Set<string>;
    lists: Set<string>;
    order: { name: string; valType: number; witType: WitType }[];
    seen: Set<string>;
  }
): void {
  const isStr = (e: WasiIrExpr | null): boolean => {
    if (!e) return false;
    if (e.k === 'str') return true;
    if (e.k === 'var') return ctx.strings.has(e.name);
    if (e.k === 'call' && STRING_RETURNING_CALLS.has(e.name)) return true;
    if (e.k === 'bin' && e.op === '+') return isStr(e.l) || isStr(e.r);
    if (e.k === 'ternary') return isStr(e.thenExpr) || isStr(e.elseExpr);
    return false;
  };
  const isList = (e: WasiIrExpr | null): boolean => {
    if (!e) return false;
    if (e.k === 'list') return true;
    if (e.k === 'var') return ctx.lists.has(e.name);
    if (e.k === 'ternary') return isList(e.thenExpr) || isList(e.elseExpr);
    return false;
  };

  for (const s of stmts) {
    if (s.k === 'set') {
      const strFlag = isStr(s.expr);
      const listFlag = !strFlag && isList(s.expr);
      const vt = strFlag || listFlag ? WASM_I32 : WASM_F64;
      const wt: WitType = strFlag ? 'string' : listFlag ? 'list<f64>' : 'f64';
      if (strFlag) ctx.strings.add(s.name);
      if (listFlag) ctx.lists.add(s.name);
      if (!ctx.params.has(s.name) && !ctx.seen.has(s.name)) {
        ctx.seen.add(s.name);
        ctx.order.push({ name: s.name, valType: vt, witType: wt });
      }
    } else if (s.k === 'forRange' || s.k === 'forList') {
      if (!ctx.params.has(s.varName) && !ctx.seen.has(s.varName)) {
        ctx.seen.add(s.varName);
        ctx.order.push({ name: s.varName, valType: WASM_F64, witType: 'f64' });
      }
      collectAssignedLocals(s.body, ctx);
    } else if (s.k === 'if') {
      collectAssignedLocals(s.then_, ctx);
      collectAssignedLocals(s.else_, ctx);
    } else if (s.k === 'while') {
      collectAssignedLocals(s.body, ctx);
    }
  }
}

function exprProducesList(expr: WasiIrExpr, ctx: FuncCompileCtx): boolean {
  switch (expr.k) {
    case 'list':
      return true;
    case 'var':
      return ctx.locals.get(expr.name)?.witType === 'list<f64>';
    case 'ternary':
      return exprProducesList(expr.thenExpr, ctx) || exprProducesList(expr.elseExpr, ctx);
    default:
      return false;
  }
}

function exprProducesString(expr: WasiIrExpr, ctx: FuncCompileCtx): boolean {
  switch (expr.k) {
    case 'str':
      return true;
    case 'var': {
      const loc = ctx.locals.get(expr.name);
      return loc?.witType === 'string';
    }
    case 'bin':
      return expr.op === '+' && (exprProducesString(expr.l, ctx) || exprProducesString(expr.r, ctx));
    case 'ternary':
      return exprProducesString(expr.thenExpr, ctx) || exprProducesString(expr.elseExpr, ctx);
    case 'call': {
      if (expr.name === 'concat') return true;
      const fn = ctx.moduleFns.get(expr.name);
      return fn?.resultType === WASM_I32 && STRING_RETURNING_CALLS.has(expr.name);
    }
    default:
      return false;
  }
}

function compileExprI32List(expr: WasiIrExpr, ctx: FuncCompileCtx): number[] {
  if (expr.k === 'var') {
    const loc = ctx.locals.get(expr.name);
    if (loc && loc.valType === WASM_I32) return [0x20, ...encodeUleb128(loc.idx)];
    return [0x41, 0x00];
  }
  if (expr.k === 'list') {
    const n = expr.items.length;
    const bufLoc = ctx.allocTemp(WASM_I32);
    const descLoc = ctx.allocTemp(WASM_I32);
    const out: number[] = [
      // bufLoc = cabi_realloc(0, 0, 8, n * 8)
      0x41, 0x00,
      0x41, 0x00,
      0x41, ...encodeSleb128(8),
      0x41, ...encodeSleb128(n * 8),
      0x10, ...encodeUleb128(ctx.cabiReallocIdx),
      0x21, ...encodeUleb128(bufLoc),
    ];
    for (let i = 0; i < n; i++) {
      out.push(
        0x20,
        ...encodeUleb128(bufLoc),
        ...compileExprF64(expr.items[i], ctx),
        0x39,
        0x03,
        ...encodeUleb128(i * 8) // f64.store align=8 offset=i*8
      );
    }
    out.push(
      // descLoc = cabi_realloc(0, 0, 4, 8)
      0x41, 0x00,
      0x41, 0x00,
      0x41, ...encodeSleb128(4),
      0x41, ...encodeSleb128(8),
      0x10, ...encodeUleb128(ctx.cabiReallocIdx),
      0x21, ...encodeUleb128(descLoc),
      // store [bufLoc, n]
      0x20, ...encodeUleb128(descLoc),
      0x20, ...encodeUleb128(bufLoc),
      0x36, 0x02, 0x00,
      0x20, ...encodeUleb128(descLoc),
      0x41, ...encodeSleb128(n),
      0x36, 0x02, 0x04,
      0x20, ...encodeUleb128(descLoc)
    );
    return out;
  }
  if (expr.k === 'ternary') {
    const condBytes = compileCondI32(expr.cond, ctx);
    ctx.depth++;
    const thenBytes = compileExprI32List(expr.thenExpr, ctx);
    const elseBytes = compileExprI32List(expr.elseExpr, ctx);
    ctx.depth--;
    return [...condBytes, 0x04, WASM_I32, ...thenBytes, 0x05, ...elseBytes, 0x0b];
  }
  return [0x41, 0x00];
}

function compileExprI32String(expr: WasiIrExpr, ctx: FuncCompileCtx): number[] {
  if (expr.k === 'str') {
    const addr = ctx.strings.intern(expr.v);
    return [0x41, ...encodeSleb128(addr)];
  }
  if (expr.k === 'var') {
    const loc = ctx.locals.get(expr.name);
    if (loc && loc.valType === WASM_I32) {
      return [0x20, ...encodeUleb128(loc.idx)];
    }
    return [0x41, ...encodeSleb128(ctx.strings.intern(''))];
  }
  if (expr.k === 'bin' && expr.op === '+') {
    return [
      ...compileExprI32String(expr.l, ctx),
      ...compileExprI32String(expr.r, ctx),
      0x10,
      ...encodeUleb128(ctx.strConcatIdx),
    ];
  }
  if (expr.k === 'call' && expr.name === 'concat' && expr.args.length >= 2) {
    let acc = compileExprI32String(expr.args[0], ctx);
    for (let i = 1; i < expr.args.length; i++) {
      acc = [
        ...acc,
        ...compileExprI32String(expr.args[i], ctx),
        0x10,
        ...encodeUleb128(ctx.strConcatIdx),
      ];
    }
    return acc;
  }
  if (expr.k === 'ternary') {
    const condBytes = compileCondI32(expr.cond, ctx);
    ctx.depth++;
    const thenBytes = compileExprI32String(expr.thenExpr, ctx);
    const elseBytes = compileExprI32String(expr.elseExpr, ctx);
    ctx.depth--;
    return [...condBytes, 0x04, WASM_I32, ...thenBytes, 0x05, ...elseBytes, 0x0b];
  }
  if (expr.k === 'call') {
    const fn = ctx.moduleFns.get(expr.name);
    if (fn && fn.resultType === WASM_I32) {
      const argBytes = fn.paramTypes.flatMap((pt, i) =>
        pt === WASM_I32
          ? compileExprI32String(expr.args[i] ?? { k: 'str', v: '' }, ctx)
          : compileExprF64(expr.args[i], ctx)
      );
      return [...argBytes, 0x10, ...encodeUleb128(fn.wasmFuncIdx)];
    }
  }
  return [0x41, ...encodeSleb128(ctx.strings.intern(''))];
}

function compileCondI32(expr: WasiIrExpr, ctx: FuncCompileCtx): number[] {
  if (expr.k === 'bool') {
    return [0x41, expr.v ? 0x01 : 0x00];
  }
  if (expr.k === 'un' && expr.op === 'not') {
    return [...compileCondI32(expr.x, ctx), 0x45]; // i32.eqz
  }
  if (expr.k === 'bin') {
    switch (expr.op) {
      case '==':
        return [...compileExprF64(expr.l, ctx), ...compileExprF64(expr.r, ctx), 0x61];
      case '!=':
        return [...compileExprF64(expr.l, ctx), ...compileExprF64(expr.r, ctx), 0x62];
      case '<':
        return [...compileExprF64(expr.l, ctx), ...compileExprF64(expr.r, ctx), 0x63];
      case '>':
        return [...compileExprF64(expr.l, ctx), ...compileExprF64(expr.r, ctx), 0x64];
      case '<=':
        return [...compileExprF64(expr.l, ctx), ...compileExprF64(expr.r, ctx), 0x65];
      case '>=':
        return [...compileExprF64(expr.l, ctx), ...compileExprF64(expr.r, ctx), 0x66];
      case 'and': {
        const lhs = compileCondI32(expr.l, ctx);
        ctx.depth++;
        const rhs = compileCondI32(expr.r, ctx);
        ctx.depth--;
        return [...lhs, 0x04, WASM_I32, ...rhs, 0x05, 0x41, 0x00, 0x0b];
      }
      case 'or': {
        const lhs = compileCondI32(expr.l, ctx);
        ctx.depth++;
        const rhs = compileCondI32(expr.r, ctx);
        ctx.depth--;
        return [...lhs, 0x04, WASM_I32, 0x41, 0x01, 0x05, ...rhs, 0x0b];
      }
      default:
        break;
    }
  }
  // Truthiness of numeric expression: val != 0.0
  return [...compileExprF64(expr, ctx), 0x44, ...encodeF64(0), 0x62]; // f64.ne
}

function compileExprF64(expr: WasiIrExpr | null | undefined, ctx: FuncCompileCtx): number[] {
  if (!expr) return [0x44, ...encodeF64(0)];

  switch (expr.k) {
    case 'num':
      return [0x44, ...encodeF64(expr.v)];
    case 'bool':
      return [0x44, ...encodeF64(expr.v ? 1 : 0)];
    case 'str':
      return [0x44, ...encodeF64(expr.v.length)];
    case 'list':
      return [0x44, ...encodeF64(expr.items.length)];
    case 'index': {
      // Bounds-checked f64 load from a [ptr: i32, len: i32] list<f64> descriptor
      const descLoc = ctx.allocTemp(WASM_I32);
      const idxLoc = ctx.allocTemp(WASM_I32);
      const ptrLoc = ctx.allocTemp(WASM_I32);
      const lenLoc = ctx.allocTemp(WASM_I32);
      return [
        ...compileExprI32List(expr.target, ctx),
        0x21, ...encodeUleb128(descLoc),
        ...compileExprF64(expr.idx, ctx),
        0xfc, 0x02, // i32.trunc_sat_f64_s
        0x21, ...encodeUleb128(idxLoc),
        0x20, ...encodeUleb128(descLoc),
        0x41, ...encodeSleb128(DESC_AREA_BASE),
        0x4e,
        0x20, ...encodeUleb128(descLoc),
        0x41, ...encodeSleb128(65528),
        0x4c,
        0x71,
        0x04, WASM_F64,
        0x20, ...encodeUleb128(descLoc),
        0x28, 0x02, 0x00,
        0x21, ...encodeUleb128(ptrLoc),
        0x20, ...encodeUleb128(descLoc),
        0x28, 0x02, 0x04,
        0x21, ...encodeUleb128(lenLoc),
        0x20, ...encodeUleb128(idxLoc),
        0x20, ...encodeUleb128(lenLoc),
        0x49, // i32.lt_u (0 <= idx < len)
        0x04, WASM_F64,
        0x20, ...encodeUleb128(ptrLoc),
        0x20, ...encodeUleb128(idxLoc),
        0x41, 0x08,
        0x6c, // idx * 8
        0x6a, // ptr + idx * 8
        0x2b, 0x03, 0x00, // f64.load align=8 offset=0
        0x05,
        0x44, ...encodeF64(0),
        0x0b,
        0x05,
        0x44, ...encodeF64(0),
        0x0b,
      ];
    }
    case 'var': {
      const loc = ctx.locals.get(expr.name);
      if (!loc) {
        if (expr.name === 'PI') return [0x44, ...encodeF64(Math.PI)];
        if (expr.name === 'TAU') return [0x44, ...encodeF64(Math.PI * 2)];
        if (expr.name === 'E') return [0x44, ...encodeF64(Math.E)];
        return [0x44, ...encodeF64(0)];
      }
      if (loc.valType === WASM_I32) {
        return [0x20, ...encodeUleb128(loc.idx), 0xb7]; // f64.convert_i32_s
      }
      return [0x20, ...encodeUleb128(loc.idx)];
    }
    case 'un': {
      if (expr.op === '-') {
        return [...compileExprF64(expr.x, ctx), 0x9a]; // f64.neg
      }
      return [...compileCondI32(expr, ctx), 0xb7];
    }
    case 'ternary': {
      const cond = compileCondI32(expr.cond, ctx);
      ctx.depth++;
      const tBytes = compileExprF64(expr.thenExpr, ctx);
      const eBytes = compileExprF64(expr.elseExpr, ctx);
      ctx.depth--;
      return [...cond, 0x04, WASM_F64, ...tBytes, 0x05, ...eBytes, 0x0b];
    }
    case 'bin': {
      if (BOOL_OPS.has(expr.op)) {
        return [...compileCondI32(expr, ctx), 0xb7];
      }
      const left = compileExprF64(expr.l, ctx);
      const right = compileExprF64(expr.r, ctx);
      switch (expr.op) {
        case '+':
          return [...left, ...right, 0xa0];
        case '-':
          return [...left, ...right, 0xa1];
        case '*':
          return [...left, ...right, 0xa2];
        case '/':
          return [...left, ...right, 0xa3];
        case '%': {
          // a - floor(a / b) * b
          const tmpA = ctx.allocTemp(WASM_F64);
          const tmpB = ctx.allocTemp(WASM_F64);
          return [
            ...left,
            0x21, ...encodeUleb128(tmpA),
            ...right,
            0x21, ...encodeUleb128(tmpB),
            0x20, ...encodeUleb128(tmpA),
            0x20, ...encodeUleb128(tmpA),
            0x20, ...encodeUleb128(tmpB),
            0xa3, // f64.div
            0x9c, // f64.floor
            0x20, ...encodeUleb128(tmpB),
            0xa2, // f64.mul
            0xa1, // f64.sub
          ];
        }
        default:
          return [...left, ...right, 0xa0];
      }
    }
    case 'call': {
      // Built-in WASM hardware math intrinsics
      const a0 = () => compileExprF64(expr.args[0], ctx);
      const a1 = () => compileExprF64(expr.args[1], ctx);
      switch (expr.name) {
        case 'abs':
        case 'fabs':
        case 'magnitude':
          return [...a0(), 0x99]; // f64.abs
        case 'sqrt':
        case 'fsqrt':
        case 'root':
          return [...a0(), 0x9f]; // f64.sqrt
        case 'ceil':
        case 'fceil':
        case 'elevate':
          return [...a0(), 0x9b]; // f64.ceil
        case 'floor':
        case 'ffloor':
        case 'ground':
        case 'int':
        case 'f2i':
          return [...a0(), 0x9c]; // f64.floor
        case 'trunc':
          return [...a0(), 0x9d]; // f64.trunc
        case 'round':
        case 'fround':
          return [...a0(), 0x9e]; // f64.nearest
        case 'fneg':
          return [...a0(), 0x9a]; // f64.neg
        case 'i2f':
        case 'num':
          return a0();
        case 'min':
          return [...a0(), ...a1(), 0xa4]; // f64.min
        case 'max':
          return [...a0(), ...a1(), 0xa5]; // f64.max
        case 'clamp': {
          // max(lo, min(val, hi))
          const a2 = () => compileExprF64(expr.args[2], ctx);
          return [...a1(), ...a0(), ...a2(), 0xa4, 0xa5];
        }
        case 'sum': {
          if (expr.args[0] && exprProducesList(expr.args[0], ctx)) {
            const descLoc = ctx.allocTemp(WASM_I32);
            const ptrLoc = ctx.allocTemp(WASM_I32);
            const lenLoc = ctx.allocTemp(WASM_I32);
            const iLoc = ctx.allocTemp(WASM_I32);
            const accLoc = ctx.allocTemp(WASM_F64);
            return [
              ...compileExprI32List(expr.args[0], ctx),
              0x21, ...encodeUleb128(descLoc),
              0x44, ...encodeF64(0),
              0x21, ...encodeUleb128(accLoc),
              0x20, ...encodeUleb128(descLoc),
              0x41, ...encodeSleb128(DESC_AREA_BASE),
              0x4e,
              0x20, ...encodeUleb128(descLoc),
              0x41, ...encodeSleb128(65528),
              0x4c,
              0x71,
              0x04, WASM_VOID,
              0x20, ...encodeUleb128(descLoc),
              0x28, 0x02, 0x00,
              0x21, ...encodeUleb128(ptrLoc),
              0x20, ...encodeUleb128(descLoc),
              0x28, 0x02, 0x04,
              0x21, ...encodeUleb128(lenLoc),
              0x41, 0x00,
              0x21, ...encodeUleb128(iLoc),
              0x02, WASM_VOID,
              0x03, WASM_VOID,
              0x20, ...encodeUleb128(iLoc),
              0x20, ...encodeUleb128(lenLoc),
              0x4e,
              0x0d, 0x01,
              0x20, ...encodeUleb128(accLoc),
              0x20, ...encodeUleb128(ptrLoc),
              0x20, ...encodeUleb128(iLoc),
              0x41, 0x08,
              0x6c,
              0x6a,
              0x2b, 0x03, 0x00,
              0xa0,
              0x21, ...encodeUleb128(accLoc),
              0x20, ...encodeUleb128(iLoc),
              0x41, 0x01,
              0x6a,
              0x21, ...encodeUleb128(iLoc),
              0x0c, 0x00,
              0x0b,
              0x0b,
              0x0b,
              0x20, ...encodeUleb128(accLoc),
            ];
          }
          return [0x44, ...encodeF64(0)];
        }
        case 'length':
        case 'measure': {
          if (expr.args[0] && (exprProducesString(expr.args[0], ctx) || exprProducesList(expr.args[0], ctx))) {
            const tmp = ctx.allocTemp(WASM_I32);
            const descBytes = exprProducesList(expr.args[0], ctx)
              ? compileExprI32List(expr.args[0], ctx)
              : compileExprI32String(expr.args[0], ctx);
            return [
              ...descBytes,
              0x22, ...encodeUleb128(tmp),
              0x41, ...encodeSleb128(DESC_AREA_BASE),
              0x4e,
              0x20, ...encodeUleb128(tmp),
              0x41, ...encodeSleb128(65528),
              0x4c,
              0x71,
              0x04, WASM_F64,
              0x20, ...encodeUleb128(tmp),
              0x28, 0x02, 0x04, // load len
              0xb7, // f64.convert_i32_s
              0x05,
              0x44, ...encodeF64(0),
              0x0b,
            ];
          }
          return [0x44, ...encodeF64(0)];
        }
        default:
          break;
      }

      // Direct call to another function in the same module (including recursion!)
      const target = ctx.moduleFns.get(expr.name);
      if (target) {
        const argBytes = target.paramTypes.flatMap((pt, i) =>
          pt === WASM_I32
            ? expr.args[i] && exprProducesList(expr.args[i], ctx)
              ? compileExprI32List(expr.args[i], ctx)
              : expr.args[i] && exprProducesString(expr.args[i], ctx)
              ? compileExprI32String(expr.args[i], ctx)
              : compileCondI32(expr.args[i] ?? { k: 'num', v: 0 }, ctx)
            : compileExprF64(expr.args[i], ctx)
        );
        const callBytes = [...argBytes, 0x10, ...encodeUleb128(target.wasmFuncIdx)];
        return target.resultType === WASM_I32 ? [...callBytes, 0xb7] : callBytes;
      }
      return [0x44, ...encodeF64(0)];
    }
  }
}

function compileReturnValue(expr: WasiIrExpr | null, ctx: FuncCompileCtx): number[] {
  if (ctx.resultType === WASM_I32) {
    if (!expr) return [0x41, 0x00];
    if (ctx.returnWitType === 'list<f64>' || exprProducesList(expr, ctx)) {
      return compileExprI32List(expr, ctx);
    }
    if (ctx.returnWitType === 'string' || exprProducesString(expr, ctx)) {
      return compileExprI32String(expr, ctx);
    }
    if (BOOL_OPS.has((expr as { op?: WasiIrBinOp }).op as WasiIrBinOp) || expr.k === 'bool' || (expr.k === 'un' && expr.op === 'not')) {
      return compileCondI32(expr, ctx);
    }
    return [...compileExprF64(expr, ctx), 0xfc, 0x02]; // i32.trunc_sat_f64_s
  }
  return compileExprF64(expr, ctx);
}

function compileStmt(stmt: WasiIrStmt, ctx: FuncCompileCtx): number[] {
  switch (stmt.k) {
    case 'set': {
      const loc = ctx.locals.get(stmt.name);
      if (!loc) return [];
      const valBytes =
        loc.witType === 'list<f64>'
          ? compileExprI32List(stmt.expr, ctx)
          : loc.valType === WASM_I32
          ? compileExprI32String(stmt.expr, ctx)
          : compileExprF64(stmt.expr, ctx);
      return [...valBytes, 0x21, ...encodeUleb128(loc.idx)];
    }
    case 'if': {
      const cond = compileCondI32(stmt.cond, ctx);
      ctx.depth++;
      const thenBytes = stmt.then_.flatMap((s) => compileStmt(s, ctx));
      const elseBytes = stmt.else_.flatMap((s) => compileStmt(s, ctx));
      ctx.depth--;
      if (elseBytes.length > 0) {
        return [...cond, 0x04, WASM_VOID, ...thenBytes, 0x05, ...elseBytes, 0x0b];
      }
      return [...cond, 0x04, WASM_VOID, ...thenBytes, 0x0b];
    }
    case 'while': {
      // block $break
      //   loop $continue
      //     if (!cond) br $break
      //     body...
      //     br $continue
      //   end
      // end
      ctx.depth++;
      const breakDepth = ctx.depth;
      ctx.depth++;
      const continueDepth = ctx.depth;
      ctx.loops.push({ breakDepth, continueDepth });

      const condFalse = [...compileCondI32(stmt.cond, ctx), 0x45]; // i32.eqz
      const brExit = [0x0d, ...encodeUleb128(ctx.depth - breakDepth)];
      const bodyBytes = stmt.body.flatMap((s) => compileStmt(s, ctx));
      const brBack = [0x0c, ...encodeUleb128(ctx.depth - continueDepth)];

      ctx.loops.pop();
      ctx.depth -= 2;
      return [0x02, WASM_VOID, 0x03, WASM_VOID, ...condFalse, ...brExit, ...bodyBytes, ...brBack, 0x0b, 0x0b];
    }
    case 'forRange': {
      const varLoc = ctx.locals.get(stmt.varName);
      if (!varLoc) return [];
      const stopLocal = ctx.allocTemp(WASM_F64);
      const stepLocal = ctx.allocTemp(WASM_F64);

      const initBytes = [
        ...compileExprF64(stmt.start, ctx),
        0x21, ...encodeUleb128(varLoc.idx),
        ...compileExprF64(stmt.stop, ctx),
        0x21, ...encodeUleb128(stopLocal),
        ...compileExprF64(stmt.step, ctx),
        0x21, ...encodeUleb128(stepLocal),
      ];

      ctx.depth++;
      const breakDepth = ctx.depth;
      ctx.depth++; // loop
      ctx.depth++; // inner continue block so `continue` runs the step increment!
      const continueDepth = ctx.depth;
      ctx.loops.push({ breakDepth, continueDepth });

      // Exit check inside loop (at depth = breakDepth + 1, before continueBlock):
      // Wait: compute check at loop depth (breakDepth + 1)
      const loopDepth = breakDepth + 1;
      // step >= 0 ? (i >= stop) : (i <= stop)
      const exitCheck = [
        0x20, ...encodeUleb128(stepLocal),
        0x44, ...encodeF64(0),
        0x66, // step >= 0
        0x04, WASM_I32,
        0x20, ...encodeUleb128(varLoc.idx),
        0x20, ...encodeUleb128(stopLocal),
        0x66, // i >= stop
        0x05,
        0x20, ...encodeUleb128(varLoc.idx),
        0x20, ...encodeUleb128(stopLocal),
        0x65, // i <= stop
        0x0b,
        0x0d, ...encodeUleb128(loopDepth - breakDepth), // br_if $break
      ];

      const bodyBytes = stmt.body.flatMap((s) => compileStmt(s, ctx));
      ctx.loops.pop();
      ctx.depth -= 3;

      const stepIncr = [
        0x20, ...encodeUleb128(varLoc.idx),
        0x20, ...encodeUleb128(stepLocal),
        0xa0, // f64.add
        0x21, ...encodeUleb128(varLoc.idx),
      ];

      return [
        ...initBytes,
        0x02, WASM_VOID, // block $break
        0x03, WASM_VOID, // loop
        ...exitCheck,
        0x02, WASM_VOID, // block $continue
        ...bodyBytes,
        0x0b, // end $continue
        ...stepIncr,
        0x0c, 0x00, // br loop
        0x0b, // end loop
        0x0b, // end $break
      ];
    }
    case 'forList': {
      const varLoc = ctx.locals.get(stmt.varName);
      if (!varLoc) return [];
      const descLoc = ctx.allocTemp(WASM_I32);
      const ptrLoc = ctx.allocTemp(WASM_I32);
      const lenLoc = ctx.allocTemp(WASM_I32);
      const idxLoc = ctx.allocTemp(WASM_I32);

      const initBytes = [
        ...compileExprI32List(stmt.listExpr, ctx),
        0x21, ...encodeUleb128(descLoc),
        0x41, 0x00,
        0x21, ...encodeUleb128(ptrLoc),
        0x41, 0x00,
        0x21, ...encodeUleb128(lenLoc),
        0x41, 0x00,
        0x21, ...encodeUleb128(idxLoc),
        0x20, ...encodeUleb128(descLoc),
        0x41, ...encodeSleb128(DESC_AREA_BASE),
        0x4e,
        0x20, ...encodeUleb128(descLoc),
        0x41, ...encodeSleb128(65528),
        0x4c,
        0x71,
        0x04, WASM_VOID,
        0x20, ...encodeUleb128(descLoc),
        0x28, 0x02, 0x00,
        0x21, ...encodeUleb128(ptrLoc),
        0x20, ...encodeUleb128(descLoc),
        0x28, 0x02, 0x04,
        0x21, ...encodeUleb128(lenLoc),
        0x0b,
      ];

      ctx.depth++;
      const breakDepth = ctx.depth;
      ctx.depth++;
      const loopDepth = ctx.depth;
      ctx.depth++;
      const continueDepth = ctx.depth;
      ctx.loops.push({ breakDepth, continueDepth });

      const loadItem = [
        0x20, ...encodeUleb128(ptrLoc),
        0x20, ...encodeUleb128(idxLoc),
        0x41, 0x08,
        0x6c,
        0x6a,
        0x2b, 0x03, 0x00, // f64.load
        0x21, ...encodeUleb128(varLoc.idx),
      ];
      const bodyBytes = stmt.body.flatMap((s) => compileStmt(s, ctx));
      ctx.loops.pop();
      ctx.depth -= 3;

      return [
        ...initBytes,
        0x02, WASM_VOID, // block $break
        0x03, WASM_VOID, // loop
        0x20, ...encodeUleb128(idxLoc),
        0x20, ...encodeUleb128(lenLoc),
        0x4e, // idx >= len
        0x0d, ...encodeUleb128(loopDepth - breakDepth),
        ...loadItem,
        0x02, WASM_VOID, // block $continue
        ...bodyBytes,
        0x0b,
        0x20, ...encodeUleb128(idxLoc),
        0x41, 0x01,
        0x6a,
        0x21, ...encodeUleb128(idxLoc),
        0x0c, 0x00,
        0x0b,
        0x0b,
      ];
    }
    case 'break': {
      const top = ctx.loops[ctx.loops.length - 1];
      if (!top) return [];
      return [0x0c, ...encodeUleb128(ctx.depth - top.breakDepth)];
    }
    case 'continue': {
      const top = ctx.loops[ctx.loops.length - 1];
      if (!top) return [];
      return [0x0c, ...encodeUleb128(ctx.depth - top.continueDepth)];
    }
    case 'return':
      return [...compileReturnValue(stmt.expr, ctx), 0x0f];
    case 'expr': {
      // Evaluate expression for side effects (e.g. function calls) and drop result
      if (stmt.expr.k === 'call' && ctx.moduleFns.has(stmt.expr.name)) {
        return [...compileExprF64(stmt.expr, ctx), 0x1a]; // drop
      }
      return [];
    }
  }
}

function compileFunctionBodyToWasm(
  fn: ExportedFunctionSpec,
  moduleFns: Map<string, ModuleFnInfo>,
  strings: StringTable,
  cabiReallocIdx: number,
  strConcatIdx: number
): number[] {
  const irStmts: WasiIrStmt[] =
    fn.irBody ?? (fn.bodyAst ? lowerV1Stmts(fn.bodyAst) : []);

  const locals = new Map<string, { idx: number; valType: number; witType?: WitType }>();
  const paramSet = new Map<string, number>();
  const stringSet = new Set<string>();
  const listSet = new Set<string>();

  fn.params.forEach((p, idx) => {
    const vt = witTypeToWasmValType(p.type);
    locals.set(p.name, { idx, valType: vt, witType: p.type });
    paramSet.set(p.name, idx);
    if (p.type === 'string') stringSet.add(p.name);
    if (p.type === 'list<f64>') listSet.add(p.name);
  });

  const assigned = {
    params: paramSet,
    strings: stringSet,
    lists: listSet,
    order: [] as { name: string; valType: number; witType: WitType }[],
    seen: new Set<string>(),
  };
  collectAssignedLocals(irStmts, assigned);

  const localDecls: number[] = [];
  let nextLocalIdx = fn.params.length;
  for (const item of assigned.order) {
    locals.set(item.name, { idx: nextLocalIdx++, valType: item.valType, witType: item.witType });
    localDecls.push(item.valType);
  }

  const resultType = witTypeToWasmValType(fn.returnType);
  const ctx: FuncCompileCtx = {
    locals,
    localDecls,
    nextLocalIdx,
    resultType,
    returnWitType: fn.returnType,
    moduleFns,
    strings,
    cabiReallocIdx,
    strConcatIdx,
    depth: 0,
    loops: [],
    allocTemp(valType: number): number {
      const idx = this.nextLocalIdx++;
      this.localDecls.push(valType);
      return idx;
    },
  };

  // If the last statement is a bare expression with no explicit return, treat it as implicit return
  const effectiveStmts = [...irStmts];
  let trailingExpr: WasiIrExpr | null = null;
  if (effectiveStmts.length > 0 && effectiveStmts[effectiveStmts.length - 1].k === 'expr') {
    const popped = effectiveStmts.pop() as { k: 'expr'; expr: WasiIrExpr };
    trailingExpr = popped.expr;
  }

  const instrs: number[] = [];
  for (const s of effectiveStmts) {
    instrs.push(...compileStmt(s, ctx));
  }

  // Always emit a valid fallthrough return value so WASM stack validation succeeds on every path
  instrs.push(...compileReturnValue(trailingExpr, ctx));

  // Compress consecutive identical local types into `[groupCount, ...[count, valType]]`
  const groups: { count: number; valType: number }[] = [];
  for (const vt of ctx.localDecls) {
    const last = groups[groups.length - 1];
    if (last && last.valType === vt) last.count++;
    else groups.push({ count: 1, valType: vt });
  }
  const encodedLocals = [
    ...encodeUleb128(groups.length),
    ...groups.flatMap((g) => [...encodeUleb128(g.count), g.valType]),
  ];

  const bodyBytes = [...encodedLocals, ...instrs, 0x0b];
  return [...encodeUleb128(bodyBytes.length), ...bodyBytes];
}

/**
 * Emit a valid, instantiable WebAssembly binary (.wasm) containing `memory`,
 * `cabi_realloc`, all exported functions, static string data segments, and a
 * `component-type:sdev-wit` custom section.
 */
export function emitWasiComponentWasm(
  exports: ExportedFunctionSpec[],
  witSpec: string
): Uint8Array {
  const effectiveExports: ExportedFunctionSpec[] =
    exports.length > 0
      ? exports
      : [
          {
            name: 'run',
            witName: 'run',
            params: [],
            returnType: 'f64',
            irBody: [],
          },
        ];

  const strings = createStringTable();

  // Function index layout:
  //   0: cabi_realloc(i32, i32, i32, i32) -> i32
  //   1: $str_concat(i32, i32) -> i32
  //   2..N+1: effectiveExports[0..N-1]
  const cabiReallocIdx = 0;
  const strConcatIdx = 1;
  const firstExportFuncIdx = 2;

  const moduleFns = new Map<string, ModuleFnInfo>();
  effectiveExports.forEach((fn, i) => {
    moduleFns.set(fn.name, {
      wasmFuncIdx: firstExportFuncIdx + i,
      paramTypes: fn.params.map((p) => witTypeToWasmValType(p.type)),
      resultType: witTypeToWasmValType(fn.returnType),
    });
  });

  // WASM header: \0asm + version 1
  const header = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];

  // 1. Type section (0x01)
  const typeEntries: number[][] = [
    // Type 0: cabi_realloc (i32, i32, i32, i32) -> i32
    [0x60, 0x04, WASM_I32, WASM_I32, WASM_I32, WASM_I32, 0x01, WASM_I32],
    // Type 1: $str_concat (i32, i32) -> i32
    [0x60, 0x02, WASM_I32, WASM_I32, 0x01, WASM_I32],
    // Types 2..N+1: exported functions
    ...effectiveExports.map((fn) => [
      0x60,
      ...encodeUleb128(fn.params.length),
      ...fn.params.map((p) => witTypeToWasmValType(p.type)),
      0x01,
      witTypeToWasmValType(fn.returnType),
    ]),
  ];
  const typeSection = encodeSection(0x01, [
    ...encodeUleb128(typeEntries.length),
    ...typeEntries.flat(),
  ]);

  // 2. Function section (0x03)
  const totalFuncs = firstExportFuncIdx + effectiveExports.length;
  const funcSection = encodeSection(0x03, [
    ...encodeUleb128(totalFuncs),
    ...Array.from({ length: totalFuncs }, (_, i) => encodeUleb128(i)).flat(),
  ]);

  // 3. Memory section (0x05) — 1 page (64 KiB)
  const memorySection = encodeSection(0x05, [0x01, 0x00, 0x01]);

  // 4. Global section (0x06) — global 0: (mut i32) = HEAP_INIT_BASE
  const globalSection = encodeSection(0x06, [
    0x01,
    WASM_I32,
    0x01, // mutable
    0x41,
    ...encodeSleb128(HEAP_INIT_BASE),
    0x0b,
  ]);

  // 5. Export section (0x07) — export "memory", "cabi_realloc", and every user function
  const exportEntries: number[][] = [
    [...encodeString('memory'), 0x02, 0x00],
    [...encodeString('cabi_realloc'), 0x00, ...encodeUleb128(cabiReallocIdx)],
    ...effectiveExports.map((fn, idx) => [
      ...encodeString(fn.name),
      0x00,
      ...encodeUleb128(firstExportFuncIdx + idx),
    ]),
  ];
  const exportSection = encodeSection(0x07, [
    ...encodeUleb128(exportEntries.length),
    ...exportEntries.flat(),
  ]);

  // 6. Code section (0x0a) — compile bodies first so string literals populate `strings`
  const exportCodeBodies = effectiveExports.map((fn) =>
    compileFunctionBodyToWasm(fn, moduleFns, strings, cabiReallocIdx, strConcatIdx)
  );
  const codeBodies: number[][] = [
    buildCabiReallocBody(),
    buildStrConcatBody(cabiReallocIdx),
    ...exportCodeBodies,
  ];
  const codeSection = encodeSection(0x0a, [
    ...encodeUleb128(codeBodies.length),
    ...codeBodies.flat(),
  ]);

  // 7. Data section (0x0b) — only emitted when static string literals exist
  const dataSegs = strings.buildDataSegments();
  const dataSection =
    dataSegs.length > 0
      ? encodeSection(0x0b, [...encodeUleb128(dataSegs.length), ...dataSegs.flat()])
      : [];

  // 8. Custom Section (0x00) — "component-type:sdev-wit"
  const customSection = encodeSection(0x00, [
    ...encodeString('component-type:sdev-wit'),
    ...encodeString(witSpec),
  ]);

  return new Uint8Array([
    ...header,
    ...typeSection,
    ...funcSection,
    ...memorySection,
    ...globalSection,
    ...exportSection,
    ...codeSection,
    ...dataSection,
    ...customSection,
  ]);
}

/**
 * Wrap a Core WebAssembly module (`\0asm\x01\x00\x00\x00`) inside a WASI 0.2
 * WebAssembly Component Model binary container (`\0asm\x0d\x00\x01\x00`)
 * containing Component Core Module Section (0x01), Core Instance Section (0x02),
 * and WIT 0.2 Component Metadata Custom Section (0x00).
 */
export function emitWasiComponentEnvelope(
  coreWasmBytes: Uint8Array,
  witSpec: string
): Uint8Array {
  const header = getWasiRunner().call('wasi_emit_component_header') as number[];
  // Section 0x01: Core Module 0
  const coreModuleSection = [
    0x01,
    ...encodeUleb128(coreWasmBytes.length),
    ...Array.from(coreWasmBytes),
  ];
  // Section 0x02: Core Instance 0 = instantiate(module 0, 0 args)
  const coreInstancePayload = [0x01, 0x00, 0x00, 0x00];
  const coreInstanceSection = encodeSection(0x02, coreInstancePayload);
  // Section 0x00: Custom WIT metadata section
  const witCustomSection = encodeSection(0x00, [
    ...encodeString('component-type:sdev-wit'),
    ...encodeString(witSpec),
  ]);
  return new Uint8Array([
    ...header,
    ...coreModuleSection,
    ...coreInstanceSection,
    ...witCustomSection,
  ]);
}

/**
 * Helper to allocate and write an `f64` list (`list<f64>`) into an instantiated SDEV WASI
 * module via `cabi_realloc` and return its `[ptr: i32, len: i32]` Canonical ABI descriptor pointer.
 */
export function writeWasiF64List(
  instance: WebAssembly.Instance,
  values: readonly number[]
): number {
  const mem = instance.exports.memory as WebAssembly.Memory;
  const realloc = instance.exports.cabi_realloc as (
    oldPtr: number,
    oldSize: number,
    align: number,
    newSize: number
  ) => number;
  const bufPtr = realloc(0, 0, 8, values.length * 8);
  const view = new DataView(mem.buffer);
  for (let i = 0; i < values.length; i++) {
    view.setFloat64(bufPtr + i * 8, values[i], true);
  }
  const descPtr = realloc(0, 0, 4, 8);
  view.setUint32(descPtr, bufPtr, true);
  view.setUint32(descPtr + 4, values.length, true);
  return descPtr;
}

/**
 * Helper to decode a `[ptr: i32, len: i32]` Canonical ABI `list<f64>` descriptor from WASM memory.
 */
export function readWasiF64List(instance: WebAssembly.Instance, descPtr: number): number[] {
  const mem = instance.exports.memory as WebAssembly.Memory;
  const view = new DataView(mem.buffer);
  const ptr = view.getUint32(descPtr, true);
  const len = view.getUint32(descPtr + 4, true);
  const out = new Array<number>(len);
  for (let i = 0; i < len; i++) {
    out[i] = view.getFloat64(ptr + i * 8, true);
  }
  return out;
}

/**
 * Helper to write a UTF-8 string into an instantiated SDEV WASI module via `cabi_realloc`
 * and return its `[ptr: i32, len: i32]` Canonical ABI descriptor pointer.
 */
export function writeWasiString(instance: WebAssembly.Instance, text: string): number {
  const mem = instance.exports.memory as WebAssembly.Memory;
  const realloc = instance.exports.cabi_realloc as (
    oldPtr: number,
    oldSize: number,
    align: number,
    newSize: number
  ) => number;
  const bytes = new TextEncoder().encode(text);
  const strPtr = realloc(0, 0, 1, bytes.length);
  new Uint8Array(mem.buffer, strPtr, bytes.length).set(bytes);
  const descPtr = realloc(0, 0, 4, 8);
  const view = new DataView(mem.buffer);
  view.setUint32(descPtr, strPtr, true);
  view.setUint32(descPtr + 4, bytes.length, true);
  return descPtr;
}

/**
 * Helper to decode a `[ptr: i32, len: i32]` Canonical ABI string descriptor from WASM memory.
 */
export function readWasiString(instance: WebAssembly.Instance, descPtr: number): string {
  const mem = instance.exports.memory as WebAssembly.Memory;
  const view = new DataView(mem.buffer);
  const ptr = view.getUint32(descPtr, true);
  const len = view.getUint32(descPtr + 4, true);
  return new TextDecoder().decode(new Uint8Array(mem.buffer, ptr, len));
}

/**
 * Build a complete WASI 0.2 Component bundle with `.wit`, `.wasm`, and host bindings.
 */
export function buildWasiComponentBundle(
  source: string,
  fileName = 'module.sdev'
): WasiComponentBundle {
  const worldName = toKebabCase(fileName.replace(/\.sdev$/i, '')) || 'sdev-module';
  const packageName = `sdev:${worldName}@0.2.0`;
  const exports = extractWasiExports(source);
  const wit = generateWitSpec(exports, worldName);
  const wasmBytes = emitWasiComponentWasm(exports, wit);
  const componentBytes = emitWasiComponentEnvelope(wasmBytes, wit);

  const sampleFn = exports[0]?.name ?? 'run';
  const sampleArgs = (exports[0]?.params ?? []).map((_, i) => String((i + 1) * 5)).join(', ');
  const tsSigs = (exports.length ? exports : [{ name: 'run', params: [], returnType: 'f64' as WitType }])
    .map(
      (f) =>
        `    ${f.name}: (${f.params
          .map((p) => `${p.name}: number`)
          .join(', ')}) => number;`
    )
    .join('\n');
  const rustParamTypes = (exports[0]?.params ?? [])
    .map((p) => (p.type === 'string' || p.type === 'bool' || p.type === 's32' ? 'i32' : 'f64'))
    .join(', ');

  const runner = getWasiRunner();
  const typescript = runner.callStr('wasi_binding_ts', worldName, sampleFn, sampleArgs, tsSigs);
  const python = runner.callStr('wasi_binding_py', worldName, sampleFn, sampleArgs);
  const rust = runner.callStr('wasi_binding_rust', sampleFn, sampleArgs, rustParamTypes);
  const go = runner.callStr('wasi_binding_go', worldName, sampleFn, sampleArgs);

  return {
    packageName,
    worldName,
    wit,
    wasmBytes,
    componentBytes,
    exports,
    bindings: {
      typescript,
      python,
      rust,
      go,
    },
  };
}
