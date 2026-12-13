// `sdev fmt` for Cortex (cortex-spec.md §13.5): one canonical layout.
//
// The formatter prints the syntax tree, so its output depends only on the
// tree: formatting twice gives the same text. Comments are carried on the
// tree; one the parser had to move (from inside an expression) is kept
// before the next statement, never dropped.

import type {
  Block, EffectNode, Expr, FileAst, Item, Limit, MatchArm, Pattern, Stmt, TypeNode,
} from './ast';
import { MARKER } from './lexer';
import { parse } from './parser';
import type { Diagnostic } from './diagnostics';

const WIDTH = 100;

export interface FormatResult {
  ok: boolean;
  text?: string;
  diagnostics: Diagnostic[];
}

export function format(source: string, file = 'main.sdev'): FormatResult {
  const { ast, diags } = parse(source, file);
  if (!ast) return { ok: false, diagnostics: diags.list };
  return { ok: true, text: printFile(ast), diagnostics: [] };
}

export function printFile(ast: FileAst): string {
  const out: string[] = [MARKER];
  const imports = ast.items.filter((i) => i.i === 'import')
    // By UTF-16 code unit, so the layout never depends on the host's locale.
    .sort((a, b) => { const x = importKey(a), y = importKey(b); return x < y ? -1 : x > y ? 1 : 0; });
  const rest = ast.items.filter((i) => i.i !== 'import');
  if (imports.length) {
    out.push('');
    for (const it of imports) out.push(...printItem(it));
  }
  for (const it of rest) {
    out.push('');
    out.push(...printItem(it));
  }
  if (ast.endComments.length) {
    out.push('');
    for (const c of ast.endComments) out.push(comment(c));
  }
  return out.join('\n') + '\n';
}

function importKey(i: Item): string {
  return (i as Extract<Item, { i: 'import' }>).path.join('.');
}

function comment(c: string, indent = ''): string {
  return c === '' ? `${indent}//` : `${indent}// ${c}`;
}

function withTrail(line: string, trail?: string): string {
  return trail === undefined ? line : `${line} ${comment(trail)}`;
}

// ── types ────────────────────────────────────────────────────────────────

export function printType(t: TypeNode): string {
  switch (t.t) {
    case 'name': return t.name;
    case 'qual': return `${t.mod}.${t.name}`;
    case 'list': return `list[${printType(t.el)}]`;
    case 'map': return `map[${printType(t.el)}]`;
    case 'result': return `Result[${printType(t.el)}]`;
    case 'opt': return `${printType(t.inner)}?`;
    case 'tensor': return `tensor[${t.dims.join(', ')}]`;
    case 'net': return `net[${printType(t.input)}, ${printType(t.output)}]`;
    case 'fn': return `fn(${t.params.map(printType).join(', ')}) -> ${printType(t.ret)}`;
    case 'record': return t.fields.length ? `{ ${t.fields.map((f) => `${f.name}: ${printType(f.type)}`).join(', ')} }` : '{}';
  }
}

// ── expressions ──────────────────────────────────────────────────────────

/** Print an expression; wraps the outermost call/list/record when the line
 *  starting at column `col` would pass the width limit. */
export function printExpr(e: Expr, indent = '', col = 0): string {
  const flat = flatExpr(e);
  if (col + flat.length <= WIDTH || flat.includes('\n')) return flat;
  const inner = indent + '  ';
  const wrap = (open: string, items: string[], close: string) =>
    items.length === 0 ? flat : `${open}\n${items.map((s) => `${inner}${s},`).join('\n')}\n${indent}${close}`;
  switch (e.e) {
    case 'call':
      return wrap(`${flatExpr(e.callee)}(`, e.args.map((a) => printExpr(a, inner, inner.length)), ')');
    case 'list':
      return wrap('[', e.items.map((a) => printExpr(a, inner, inner.length)), ']');
    case 'record':
      return wrap('{', e.fields.map((f) => `${f.name}: ${printExpr(f.value, inner, inner.length + f.name.length + 2)}`), '}');
    case 'train':
      return wrap(`train ${e.net} on ${flatExpr(e.data)} {`,
        e.options.fields.map((f) => `${f.name}: ${printExpr(f.value, inner, inner.length + f.name.length + 2)}`), '}');
    case 'construct':
      return wrap(`${e.name} {`, e.fields.map((f) => `${f.name}: ${printExpr(f.value, inner, inner.length + f.name.length + 2)}`), '}');
    default:
      return flat;
  }
}

export function flatExpr(e: Expr): string {
  switch (e.e) {
    case 'int':
    case 'num':
      return e.raw;
    case 'text': return e.raw;
    case 'bool': return e.value ? 'true' : 'false';
    case 'none': return 'none';
    case 'name': return e.name;
    case 'tname': return e.member ? `${e.name}.${e.member}` : e.name;
    case 'construct':
      return e.fields.length ? `${e.name} { ${fields(e.fields)} }` : `${e.name} {}`;
    case 'record':
      return e.fields.length ? `{ ${fields(e.fields)} }` : '{}';
    case 'list': return `[${e.items.map(flatExpr).join(', ')}]`;
    case 'unary': return `${e.op}${flatExpr(e.arg)}`;
    case 'binary': return `${flatExpr(e.left)} ${e.op} ${flatExpr(e.right)}`;
    case 'call': return `${flatExpr(e.callee)}(${e.args.map(flatExpr).join(', ')})`;
    case 'field': return `${flatExpr(e.obj)}.${e.name}`;
    case 'index': return `${flatExpr(e.obj)}[${flatExpr(e.index)}]`;
    case 'try': return `${flatExpr(e.arg)}?`;
    case 'paren': return `(${flatExpr(e.inner)})`;
    case 'todo': return `todo: ${printType(e.type)}`;
    case 'typed': return `${e.fname}[${printType(e.type)}]`;
    case 'range': return `${flatExpr(e.lo)}..${flatExpr(e.hi)}`;
    case 'train': return `train ${e.net} on ${flatExpr(e.data)} ${flatExpr(e.options)}`;
  }
}

function fields(fs: { name: string; value: Expr }[]): string {
  return fs.map((f) => `${f.name}: ${flatExpr(f.value)}`).join(', ');
}

// ── statements ───────────────────────────────────────────────────────────

function printBlock(b: Block, indent: string): string[] {
  const out: string[] = [];
  const inner = indent + '  ';
  for (const s of b.stmts) out.push(...printStmt(s, inner));
  for (const c of b.endComments) out.push(comment(c, inner));
  return out;
}

function line(indent: string, head: string, e: Expr, tail = ''): string {
  return `${indent}${head}${printExpr(e, indent, indent.length + head.length)}${tail}`;
}

function printStmt(s: Stmt, indent: string): string[] {
  const out: string[] = [];
  if (s.blank) out.push('');
  for (const c of s.comments) out.push(comment(c, indent));
  switch (s.s) {
    case 'let':
    case 'var': {
      const head = `${s.s} ${s.name}${s.type ? `: ${printType(s.type)}` : ''} = `;
      out.push(withTrail(line(indent, head, s.value), s.trail));
      break;
    }
    case 'assign':
      out.push(withTrail(line(indent, `${flatExpr(s.target)} ${s.op} `, s.value), s.trail));
      break;
    case 'if': {
      s.branches.forEach((br, i) => {
        const head = i === 0 ? `${indent}if ${flatExpr(br.cond)} {` : `${indent}} else if ${flatExpr(br.cond)} {`;
        out.push(i === 0 ? withTrail(head, s.trail) : head);
        out.push(...printBlock(br.body, indent));
      });
      if (s.els) {
        out.push(`${indent}} else {`);
        out.push(...printBlock(s.els, indent));
      }
      out.push(`${indent}}`);
      break;
    }
    case 'for':
      out.push(withTrail(`${indent}for ${s.name} in ${flatExpr(s.iter)} {`, s.trail));
      out.push(...printBlock(s.body, indent));
      out.push(`${indent}}`);
      break;
    case 'while':
      out.push(withTrail(`${indent}while ${flatExpr(s.cond)} {`, s.trail));
      out.push(...printBlock(s.body, indent));
      out.push(`${indent}}`);
      break;
    case 'match':
      out.push(withTrail(`${indent}match ${flatExpr(s.subject)} {`, s.trail));
      for (const arm of s.arms) out.push(...printArm(arm, indent + '  '));
      for (const c of s.endComments) out.push(comment(c, indent + '  '));
      out.push(`${indent}}`);
      break;
    case 'return':
      out.push(withTrail(s.value ? line(indent, 'return ', s.value) : `${indent}return`, s.trail));
      break;
    case 'break':
    case 'continue':
      out.push(withTrail(`${indent}${s.s}`, s.trail));
      break;
    case 'expr':
      out.push(withTrail(line(indent, '', s.expr), s.trail));
      break;
    case 'expect':
      out.push(withTrail(`${indent}expect ${flatExpr(s.expr)}${s.weight ? ` weight ${flatExpr(s.weight)}` : ''}`, s.trail));
      break;
    case 'require':
      out.push(withTrail(`${indent}require score ${s.op} ${flatExpr(s.value)}`, s.trail));
      break;
  }
  return out;
}

function printPattern(p: Pattern): string {
  switch (p.p) {
    case 'ok': return `Ok(${p.bind})`;
    case 'err': return `Err(${p.bind})`;
    case 'none': return 'none';
    case 'case': return p.member ? `${p.type}.${p.member}` : p.type;
    case 'lit': return flatExpr(p.value);
    case 'wild': return '_';
  }
}

function printArm(arm: MatchArm, indent: string): string[] {
  const out = arm.comments.map((c) => comment(c, indent));
  const head = `${printPattern(arm.pattern)} => `;
  if (arm.isBlock) {
    out.push(withTrail(`${indent}${head}{`, arm.trail));
    out.push(...printBlock(arm.body as Block, indent));
    out.push(`${indent}}`);
  } else {
    out.push(withTrail(line(indent, head, arm.body as Expr), arm.trail));
  }
  return out;
}

// ── items ────────────────────────────────────────────────────────────────

function printEffects(effs: EffectNode[]): string {
  return `effects [${effs.map((e) => `${e.path.join('.')}${e.arg ? `(${flatExpr(e.arg)})` : e.emptyParens ? '()' : ''}`).join(', ')}]`;
}

function printParams(ps: { name: string; type: TypeNode }[]): string {
  return `(${ps.map((p) => `${p.name}: ${printType(p.type)}`).join(', ')})`;
}

function printLimit(l: Limit): string {
  switch (l.kind) {
    case 'in': return `in ${flatExpr(l.values[0])}..${flatExpr(l.values[1])}`;
    case 'oneof': return `oneof [${l.values.map(flatExpr).join(', ')}]`;
    default: return `${l.kind} ${flatExpr(l.values[0])}`;
  }
}

/** The item's first line, without body (shared with `sdev sig`). */
export function itemHeader(it: Item): string {
  switch (it.i) {
    case 'import':
      return `import ${it.path.join('.')}${it.version !== undefined ? `@${it.version}` : ''}${it.alias ? ` as ${it.alias}` : ''}`;
    case 'const': return `const ${it.name}: ${printType(it.type)}`;
    case 'fn': return `fn ${it.name}${printParams(it.params)} -> ${printType(it.ret)}${it.effects ? ' ' + printEffects(it.effects) : ''}`;
    case 'tool':
      return `tool ${it.name}${printParams(it.params)} -> ${printType(it.ret)} ${printEffects(it.effects)}${it.approve ? ' approve human' : ''}`;
    case 'schema': return `schema ${it.name}`;
    case 'enum': return `enum ${it.name}`;
    case 'model': return `model ${it.name}`;
    case 'prompt': return `prompt ${it.name}${printParams(it.params)} -> ${printType(it.ret)} using ${it.using}`;
    case 'agent': return `agent ${it.name}${printParams(it.params)} -> ${printType(it.ret)} using ${it.using}`;
    case 'dataset': return `dataset ${it.name}: ${printType(it.type)}`;
    case 'net': return `net ${it.name}: ${printType(it.type)}`;
    case 'eval': return `eval ${it.name} over ${it.over} as ${it.as}`;
    case 'test': return `test ${it.name}`;
  }
}

function printItem(it: Item): string[] {
  const out: string[] = [];
  for (const c of it.comments) out.push(comment(c));
  for (const d of it.docs) out.push(d === '' ? '///' : `/// ${d}`);
  const head = itemHeader(it);
  switch (it.i) {
    case 'import':
      out.push(withTrail(head, it.trail));
      break;
    case 'const':
    case 'dataset':
    case 'net':
      out.push(withTrail(line('', `${head} = `, it.value), it.trail));
      break;
    case 'model':
      out.push(withTrail(line('', `${head} = `, it.value), it.trail));
      break;
    case 'fn':
    case 'tool':
    case 'eval':
    case 'test':
      out.push(withTrail(`${head} {`, it.trail));
      out.push(...printBlock(it.body, ''));
      out.push('}');
      break;
    case 'schema':
      out.push(withTrail(`${head} {`, it.trail));
      for (const f of it.fields) {
        for (const c of f.comments) out.push(comment(c, '  '));
        const limits = f.limits.map(printLimit).join(' ');
        out.push(withTrail(`  ${f.name}: ${printType(f.type)}${limits ? ' ' + limits : ''}`, f.trail));
      }
      for (const c of it.endComments) out.push(comment(c, '  '));
      out.push('}');
      break;
    case 'enum':
      out.push(withTrail(`${head} {`, it.trail));
      for (const c of it.cases) out.push(`  ${c.name}`);
      out.push('}');
      break;
    case 'prompt':
      out.push(withTrail(`${head} {`, it.trail));
      for (const l of it.lines) {
        if (l.kind === 'example') out.push(`  example ${flatExpr(l.value)} -> ${flatExpr(l.output!)}`);
        else out.push(`  ${l.kind} ${flatExpr(l.value)}`);
      }
      out.push('}');
      break;
    case 'agent':
      out.push(withTrail(`${head} {`, it.trail));
      for (const l of it.lines) {
        if (l.kind === 'tools') out.push(`  tools [${l.names!.join(', ')}]`);
        else if (l.kind === 'stop') out.push(`  stop when ${flatExpr(l.value!)}`);
        else out.push(`  ${l.kind} ${flatExpr(l.value!)}`);
      }
      out.push('}');
      break;
  }
  return out;
}
