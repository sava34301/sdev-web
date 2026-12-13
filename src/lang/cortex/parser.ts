// Recursive-descent parser for sdev Cortex (cortex-spec.md §5).
//
// The parser stops at the first syntax error: a model fixing a file is
// better served by one exact error than by a cascade of guesses.

import type {
  AgentLine, Block, EffectNode, Expr, FileAst, Item, ItemMeta, Limit, MatchArm, Param,
  Pattern, PromptLine, RecordField, Stmt, StmtMeta, TypeNode,
} from './ast';
import { DiagnosticBag, type Span } from './diagnostics';
import { lex, type Comment, type Token } from './lexer';

class ParseError extends Error {}

const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=']);
const CMP_OPS = new Set(['==', '!=', '<', '<=', '>', '>=']);

export interface ParseResult {
  ast: FileAst | null;
  diags: DiagnosticBag;
}

export function parse(source: string, file = 'main.sdev'): ParseResult {
  const diags = new DiagnosticBag(file);
  const { tokens, comments } = lex(source, diags);
  if (diags.hasErrors) return { ast: null, diags };
  const p = new Parser(tokens, comments, diags);
  try {
    return { ast: p.file(), diags };
  } catch (e) {
    if (e instanceof ParseError) return { ast: null, diags };
    throw e;
  }
}

class Parser {
  private pos = 0;
  private ci = 0;
  private lastLine = 1;
  private inEval = false;

  constructor(private toks: Token[], private comments: Comment[], private diags: DiagnosticBag) {}

  // ── token helpers ──────────────────────────────────────────────────────

  private get tok(): Token {
    return this.toks[this.pos];
  }
  /** The current token's kind (a call, so TypeScript does not narrow it across next()). */
  private kindNow(): Token['kind'] {
    return this.tok.kind;
  }
  private peek(n = 1): Token {
    return this.toks[Math.min(this.pos + n, this.toks.length - 1)];
  }
  private is(kind: Token['kind'], value?: string, t = this.tok): boolean {
    return t.kind === kind && (value === undefined || t.value === value);
  }
  private isOp(value: string, t = this.tok): boolean {
    return this.is('op', value, t);
  }
  private isKw(value: string, t = this.tok): boolean {
    return this.is('kw', value, t);
  }
  private next(): Token {
    const t = this.tok;
    if (t.kind !== 'eof') this.pos++;
    this.lastLine = t.endLine;
    return t;
  }
  private fail(code: string, span: Span, message: string): never {
    this.diags.add(code, span, message);
    throw new ParseError(message);
  }
  private describe(t: Token): string {
    if (t.kind === 'nl') return 'end of line';
    if (t.kind === 'eof') return 'end of file';
    if (t.kind === 'text') return 'text';
    return `'${t.value}'`;
  }
  private expectOp(v: string): Token {
    if (!this.isOp(v)) this.fail('C0504', this.tok.span, `expected '${v}', found ${this.describe(this.tok)}`);
    return this.next();
  }
  private expectKw(v: string): Token {
    if (!this.isKw(v)) this.fail('C0504', this.tok.span, `expected '${v}', found ${this.describe(this.tok)}`);
    return this.next();
  }
  private expectIdent(what = 'a name'): Token {
    if (this.tok.kind !== 'ident') {
      if (this.tok.kind === 'type') {
        this.fail('C0501', this.tok.span, `${what} must start with a lower-case letter: '${this.tok.value}'`);
      }
      this.fail('C0504', this.tok.span, `expected ${what}, found ${this.describe(this.tok)}`);
    }
    const t = this.next();
    this.checkName(t);
    return t;
  }
  private expectType(what = 'a type name'): Token {
    if (this.tok.kind !== 'type') {
      if (this.tok.kind === 'ident') {
        this.fail('C0501', this.tok.span, `${what} must start with an upper-case letter: '${this.tok.value}'`);
      }
      this.fail('C0504', this.tok.span, `expected ${what}, found ${this.describe(this.tok)}`);
    }
    const t = this.next();
    this.checkName(t);
    return t;
  }
  private checkName(t: Token): void {
    if (t.value.includes('__')) this.fail('C0505', t.span, `names may not contain '__': '${t.value}'`);
  }
  private expectNl(): void {
    if (this.tok.kind === 'eof') return;
    if (this.tok.kind !== 'nl') this.fail('C0504', this.tok.span, `expected end of line, found ${this.describe(this.tok)}`);
    this.next();
  }
  private skipNl(): void {
    while (this.tok.kind === 'nl') this.next();
  }

  // ── comments ───────────────────────────────────────────────────────────

  private leading(beforeLine: number): string[] {
    const out: string[] = [];
    while (this.ci < this.comments.length && this.comments[this.ci].line < beforeLine) {
      out.push(this.comments[this.ci].text);
      this.ci++;
    }
    return out;
  }
  private trailing(line: number): string | undefined {
    const c = this.comments[this.ci];
    if (c && c.line === line && c.trailing) {
      this.ci++;
      return c.text;
    }
    return undefined;
  }
  private blankBefore(line: number, prevEnd: number, commentLines: number): boolean {
    return line - commentLines - prevEnd > 1;
  }

  // ── file and items ─────────────────────────────────────────────────────

  file(): FileAst {
    const items: Item[] = [];
    let prevEnd = 1;
    this.skipNl();
    while (this.tok.kind !== 'eof') {
      const startLine = this.tok.span.line;
      const commentsStart = this.ci;
      const comments = this.leading(startLine);
      const commentLines = this.commentLinesBetween(commentsStart, startLine, prevEnd);
      const blank = this.blankBefore(startLine, prevEnd, commentLines);
      const item = this.item(comments, blank);
      items.push(item);
      prevEnd = this.lastLine;
      this.skipNl();
    }
    const endComments = this.leading(Number.MAX_SAFE_INTEGER);
    return { items, endComments };
  }

  private commentLinesBetween(from: number, beforeLine: number, after: number): number {
    // Number of comment-only lines directly above `beforeLine` (for blank-line detection).
    let n = 0;
    for (let k = this.ci - 1; k >= from; k--) {
      const c = this.comments[k];
      if (c.line > after && c.line === beforeLine - 1 - n) n++;
      else break;
    }
    return n;
  }

  private item(comments: string[], blank: boolean): Item {
    const docs: string[] = [];
    while (this.tok.kind === 'doc') {
      docs.push(this.next().value);
      this.expectNl();
    }
    const start = this.tok;
    const meta = (name: Token): ItemMeta => ({
      name: name.value, nameSpan: name.span, span: start.span, docs, comments, blank,
    });
    if (this.tok.kind !== 'kw') {
      this.fail('C0504', this.tok.span,
        `expected an item (fn, const, schema, enum, import, …), found ${this.describe(this.tok)}; ` +
        'code outside items goes in fn main');
    }
    switch (this.tok.value) {
      case 'import': {
        this.next();
        const path: string[] = [this.expectIdent('a module name').value];
        let lastTok = this.toks[this.pos - 1];
        while (this.isOp('.')) {
          this.next();
          lastTok = this.expectIdent('a module name');
          path.push(lastTok.value);
        }
        let version: number | undefined;
        if (this.isOp('@')) {
          this.next();
          if (this.kindNow() !== 'int') this.fail('C0504', this.tok.span, 'expected a major version number after @');
          version = Number(this.next().value);
        }
        let alias: string | undefined;
        let nameTok = lastTok;
        if (this.isKw('as')) {
          this.next();
          nameTok = this.expectIdent('an import alias');
          alias = nameTok.value;
        }
        const it: Item = { ...meta(nameTok), name: alias ?? path[path.length - 1], i: 'import', path, version, alias };
        it.trail = this.trailing(start.span.line);
        this.expectNl();
        return it;
      }
      case 'const': {
        this.next();
        const name = this.expectIdent('a constant name');
        this.expectOp(':');
        const type = this.type();
        this.expectOp('=');
        const value = this.expr();
        const it: Item = { ...meta(name), i: 'const', type, value };
        it.trail = this.trailing(start.span.line);
        this.expectNl();
        return it;
      }
      case 'fn': {
        this.next();
        const name = this.expectIdent('a function name');
        const params = this.params();
        this.expectOp('->');
        const ret = this.type();
        const effects = this.isKw('effects') ? this.effects() : undefined;
        const trail = this.trailing(start.span.line);
        const body = this.block();
        const it: Item = { ...meta(name), i: 'fn', params, ret, effects, body, trail };
        this.expectNl();
        return it;
      }
      case 'tool': {
        this.next();
        const name = this.expectIdent('a tool name');
        const params = this.params();
        this.expectOp('->');
        const ret = this.type();
        if (!this.isKw('effects')) this.fail('C0504', this.tok.span, "a tool must list its effects: add 'effects [...]' (it may be empty)");
        const effects = this.effects();
        let approve = false;
        if (this.isKw('approve')) {
          this.next();
          this.expectKw('human');
          approve = true;
        }
        const trail = this.trailing(start.span.line);
        const body = this.block();
        const it: Item = { ...meta(name), i: 'tool', params, ret, effects, approve, body, trail };
        this.expectNl();
        return it;
      }
      case 'schema': {
        this.next();
        const name = this.expectType('a schema name');
        const trail = this.trailing(start.span.line);
        this.expectOp('{');
        this.expectNl();
        const fields: Extract<Item, { i: 'schema' }>['fields'] = [];
        this.skipNl();
        while (!this.isOp('}')) {
          const fComments = this.leading(this.tok.span.line);
          const f = this.expectIdent('a field name');
          this.expectOp(':');
          const type = this.type();
          const limits: Limit[] = [];
          for (;;) {
            if (this.isKw('in')) {
              this.next();
              const lo = this.additive();
              this.expectOp('..');
              const hi = this.additive();
              limits.push({ kind: 'in', values: [lo, hi] });
            } else if (this.is('ident', 'min') || this.is('ident', 'max')) {
              const k = this.next().value as 'min' | 'max';
              limits.push({ kind: k, values: [this.additive()] });
            } else if (this.is('ident', 'oneof')) {
              this.next();
              this.expectOp('[');
              const values = [this.expr()];
              while (this.isOp(',')) {
                this.next();
                if (this.isOp(']')) break;
                values.push(this.expr());
              }
              this.expectOp(']');
              limits.push({ kind: 'oneof', values });
            } else if (this.is('ident', 'pattern')) {
              this.next();
              if (this.kindNow() !== 'text') this.fail('C0504', this.tok.span, 'pattern needs a text');
              limits.push({ kind: 'pattern', values: [this.primary()] });
            } else break;
          }
          const fTrail = this.trailing(f.span.line);
          fields.push({ name: f.value, type, limits, span: f.span, trail: fTrail, comments: fComments });
          this.expectNl();
          this.skipNl();
        }
        const endComments = this.leading(this.tok.span.line);
        this.expectOp('}');
        const it: Item = { ...meta(name), i: 'schema', fields, endComments, trail };
        this.expectNl();
        return it;
      }
      case 'enum': {
        this.next();
        const name = this.expectType('an enum name');
        const trail = this.trailing(start.span.line);
        this.expectOp('{');
        this.expectNl();
        this.skipNl();
        const cases: { name: string; span: Span }[] = [];
        while (!this.isOp('}')) {
          const c = this.expectType('an enum case');
          cases.push({ name: c.value, span: c.span });
          this.expectNl();
          this.skipNl();
        }
        this.expectOp('}');
        const it: Item = { ...meta(name), i: 'enum', cases, trail };
        this.expectNl();
        return it;
      }
      case 'model': {
        this.next();
        const name = this.expectIdent('a model name');
        this.expectOp('=');
        const value = this.expr();
        const it: Item = { ...meta(name), i: 'model', value };
        it.trail = this.trailing(start.span.line);
        this.expectNl();
        return it;
      }
      case 'prompt': {
        this.next();
        const name = this.expectIdent('a prompt name');
        const params = this.params();
        this.expectOp('->');
        const ret = this.type();
        this.expectKw('using');
        const using = this.expectIdent('a model name').value;
        const trail = this.trailing(start.span.line);
        this.expectOp('{');
        this.expectNl();
        this.skipNl();
        const lines: PromptLine[] = [];
        while (!this.isOp('}')) {
          const t = this.tok;
          if (this.isKw('system') || this.isKw('user') || this.isKw('assistant')) {
            this.next();
            if (this.kindNow() !== 'text') this.fail('C0504', this.tok.span, `${t.value} needs a text`);
            lines.push({ kind: t.value as PromptLine['kind'], value: this.primary(), span: t.span });
          } else if (this.isKw('retries') || this.isKw('temperature')) {
            this.next();
            lines.push({ kind: t.value as PromptLine['kind'], value: this.primary(), span: t.span });
          } else if (this.isKw('example')) {
            this.next();
            const input = this.primary();
            this.expectOp('->');
            lines.push({ kind: 'example', value: input, output: this.expr(), span: t.span });
          } else {
            this.fail('C0504', t.span, `expected system, user, assistant, example, retries or temperature, found ${this.describe(t)}`);
          }
          this.expectNl();
          this.skipNl();
        }
        this.expectOp('}');
        const it: Item = { ...meta(name), i: 'prompt', params, ret, using, lines, trail };
        this.expectNl();
        return it;
      }
      case 'agent': {
        this.next();
        const name = this.expectIdent('an agent name');
        const params = this.params();
        this.expectOp('->');
        const ret = this.type();
        this.expectKw('using');
        const using = this.expectIdent('a model name').value;
        const trail = this.trailing(start.span.line);
        this.expectOp('{');
        this.expectNl();
        this.skipNl();
        const lines: AgentLine[] = [];
        while (!this.isOp('}')) {
          const t = this.tok;
          if (this.isKw('tools')) {
            this.next();
            this.expectOp('[');
            const names = [this.expectIdent('a tool name').value];
            while (this.isOp(',')) {
              this.next();
              if (this.isOp(']')) break;
              names.push(this.expectIdent('a tool name').value);
            }
            this.expectOp(']');
            lines.push({ kind: 'tools', names, span: t.span });
          } else if (this.isKw('budget')) {
            this.next();
            lines.push({ kind: 'budget', value: this.recordLit(), span: t.span });
          } else if (this.isKw('stop')) {
            this.next();
            this.expectKw('when');
            lines.push({ kind: 'stop', value: this.expr(), span: t.span });
          } else if (this.isKw('system')) {
            this.next();
            if (this.kindNow() !== 'text') this.fail('C0504', this.tok.span, 'system needs a text');
            lines.push({ kind: 'system', value: this.primary(), span: t.span });
          } else {
            this.fail('C0504', t.span, `expected tools, budget, stop or system, found ${this.describe(t)}`);
          }
          this.expectNl();
          this.skipNl();
        }
        this.expectOp('}');
        const it: Item = { ...meta(name), i: 'agent', params, ret, using, lines, trail };
        this.expectNl();
        return it;
      }
      case 'dataset':
      case 'net': {
        const kw = this.next().value as 'dataset' | 'net';
        const name = this.expectIdent(`a ${kw} name`);
        this.expectOp(':');
        const type = this.type();
        this.expectOp('=');
        const value = this.expr();
        const it: Item = { ...meta(name), i: kw, type, value };
        it.trail = this.trailing(start.span.line);
        this.expectNl();
        return it;
      }
      case 'eval': {
        this.next();
        const name = this.expectIdent('an eval name');
        this.expectKw('over');
        const over = this.expectIdent('a dataset name').value;
        this.expectKw('as');
        const as = this.expectIdent('a row name').value;
        const trail = this.trailing(start.span.line);
        this.inEval = true;
        const body = this.block();
        this.inEval = false;
        const it: Item = { ...meta(name), i: 'eval', over, as, body, trail };
        this.expectNl();
        return it;
      }
      case 'test': {
        this.next();
        const name = this.expectIdent('a test name');
        const trail = this.trailing(start.span.line);
        this.inEval = true;
        const body = this.block();
        this.inEval = false;
        const it: Item = { ...meta(name), i: 'test', body, trail };
        this.expectNl();
        return it;
      }
      default:
        this.fail('C0504', this.tok.span,
          `expected an item (fn, const, schema, enum, import, …), found ${this.describe(this.tok)}; ` +
          'statements go inside fn main');
    }
  }

  private params(): Param[] {
    this.expectOp('(');
    const out: Param[] = [];
    while (!this.isOp(')')) {
      const n = this.expectIdent('a parameter name');
      if (!this.isOp(':')) this.fail('C0504', this.tok.span, `parameter '${n.value}' needs a type: '${n.value}: <type>'`);
      this.next();
      out.push({ name: n.value, type: this.type(), span: n.span });
      if (this.isOp(',')) this.next();
      else break;
    }
    this.expectOp(')');
    return out;
  }

  private effects(): EffectNode[] {
    this.expectKw('effects');
    this.expectOp('[');
    const out: EffectNode[] = [];
    while (!this.isOp(']')) {
      const first = this.tok;
      if (first.kind !== 'ident' && !(first.kind === 'kw' && (first.value === 'model' || first.value === 'human'))) {
        this.fail('C0504', first.span, `expected an effect (io, fs.read, fs.write, net, model, random, clock, human), found ${this.describe(first)}`);
      }
      this.next();
      const path = [first.value];
      while (this.isOp('.')) {
        this.next();
        path.push(this.expectIdent('an effect name').value);
      }
      let arg: Expr | undefined;
      let emptyParens = false;
      if (this.isOp('(')) {
        this.next();
        if (this.isOp(')')) emptyParens = true;
        else arg = this.expr();
        this.expectOp(')');
      }
      out.push({ path, arg, emptyParens, span: first.span });
      if (this.isOp(',')) this.next();
      else break;
    }
    this.expectOp(']');
    return out;
  }

  // ── types ──────────────────────────────────────────────────────────────

  type(): TypeNode {
    let t = this.baseType();
    if (this.isOp('?')) {
      this.next();
      t = { t: 'opt', inner: t, span: t.span };
    }
    return t;
  }

  private baseType(): TypeNode {
    const t = this.tok;
    const span = t.span;
    if (t.kind === 'ident' && (t.value === 'list' || t.value === 'map')) {
      this.next();
      this.expectOp('[');
      const el = this.type();
      this.expectOp(']');
      return { t: t.value as 'list' | 'map', el, span };
    }
    if (t.kind === 'type' && t.value === 'Result') {
      this.next();
      this.expectOp('[');
      const el = this.type();
      this.expectOp(']');
      return { t: 'result', el, span };
    }
    if (t.kind === 'ident' && t.value === 'tensor') {
      this.next();
      this.expectOp('[');
      const dims: string[] = [];
      for (;;) {
        if (this.tok.kind === 'int' || this.tok.kind === 'type') dims.push(this.next().value);
        else this.fail('C0504', this.tok.span, 'a tensor dimension is a whole number or an upper-case name');
        if (this.isOp(',')) this.next();
        else break;
      }
      this.expectOp(']');
      return { t: 'tensor', dims, span };
    }
    if (this.isKw('net')) {
      this.next();
      this.expectOp('[');
      const input = this.type();
      this.expectOp(',');
      const output = this.type();
      this.expectOp(']');
      return { t: 'net', input, output, span };
    }
    if (this.isKw('fn')) {
      this.next();
      this.expectOp('(');
      const params: TypeNode[] = [];
      while (!this.isOp(')')) {
        params.push(this.type());
        if (this.isOp(',')) this.next();
        else break;
      }
      this.expectOp(')');
      this.expectOp('->');
      return { t: 'fn', params, ret: this.type(), span };
    }
    if (this.isOp('{')) {
      this.next();
      this.skipNl();
      const fields: { name: string; type: TypeNode }[] = [];
      while (!this.isOp('}')) {
        const n = this.expectIdent('a field name');
        this.expectOp(':');
        fields.push({ name: n.value, type: this.type() });
        this.skipNl();
        if (this.isOp(',')) {
          this.next();
          this.skipNl();
        } else break;
      }
      this.skipNl();
      this.expectOp('}');
      return { t: 'record', fields, span };
    }
    if (this.isKw('none')) {
      this.next();
      return { t: 'name', name: 'none', span };
    }
    if (t.kind === 'ident') {
      this.next();
      if (this.isOp('.') && this.peek().kind === 'type') {
        this.next();
        const n = this.next();
        return { t: 'qual', mod: t.value, name: n.value, span };
      }
      return { t: 'name', name: t.value, span };
    }
    if (t.kind === 'type') {
      this.next();
      return { t: 'name', name: t.value, span };
    }
    this.fail('C0504', t.span, `expected a type, found ${this.describe(t)}`);
  }

  // ── blocks and statements ──────────────────────────────────────────────

  private block(): Block {
    const open = this.expectOp('{');
    if (this.tok.kind !== 'nl') {
      this.fail('C0510', this.tok.span, "a block's statements start on the line after '{'");
    }
    this.next();
    const stmts: Stmt[] = [];
    let prevEnd = open.span.line;
    this.skipNl();
    while (!this.isOp('}')) {
      if (this.kindNow() === 'eof') this.fail('C0504', open.span, "this '{' is never closed");
      const startLine = this.tok.span.line;
      const cStart = this.ci;
      const comments = this.leading(startLine);
      const cl = this.commentLinesBetween(cStart, startLine, prevEnd);
      const blank = stmts.length > 0 && this.blankBefore(startLine, prevEnd, cl);
      const s = this.stmt({ span: this.tok.span, comments, blank });
      stmts.push(s);
      prevEnd = this.lastLine;
      if (!this.isOp('}')) this.expectNl();
      else this.fail('C0504', this.tok.span, "'}' goes on its own line");
      this.skipNl();
    }
    const endComments = this.leading(this.tok.span.line);
    this.next();
    return { stmts, endComments, span: open.span };
  }

  private stmt(meta: StmtMeta): Stmt {
    const t = this.tok;
    const line = t.span.line;
    const done = <S extends Stmt>(s: S): S => {
      if (s.trail === undefined) s.trail = this.trailing(line);
      return s;
    };
    if (t.kind === 'kw') {
      switch (t.value) {
        case 'let':
        case 'var': {
          this.next();
          const n = this.expectIdent('a variable name');
          let type: TypeNode | undefined;
          if (this.isOp(':')) {
            this.next();
            type = this.type();
          }
          this.expectOp('=');
          return done({ ...meta, s: t.value as 'let' | 'var', name: n.value, nameSpan: n.span, type, value: this.expr() });
        }
        case 'if': {
          this.next();
          const branches: { cond: Expr; body: Block }[] = [];
          const cond = this.expr();
          const trail = this.trailing(line);
          branches.push({ cond, body: this.block() });
          let els: Block | undefined;
          while (this.isKw('else')) {
            this.next();
            if (this.isKw('if')) {
              this.next();
              const c = this.expr();
              branches.push({ cond: c, body: this.block() });
            } else {
              els = this.block();
              break;
            }
          }
          return { ...meta, s: 'if', branches, els, trail };
        }
        case 'for': {
          this.next();
          const n = this.expectIdent('a loop variable');
          this.expectKw('in');
          let iter = this.expr();
          if (this.isOp('..')) {
            this.next();
            const hi = this.expr();
            iter = { e: 'range', lo: iter, hi, span: iter.span };
          }
          const trail = this.trailing(line);
          return { ...meta, s: 'for', name: n.value, nameSpan: n.span, iter, body: this.block(), trail };
        }
        case 'while': {
          this.next();
          const cond = this.expr();
          const trail = this.trailing(line);
          return { ...meta, s: 'while', cond, body: this.block(), trail };
        }
        case 'match':
          return this.matchStmt(meta);
        case 'return': {
          this.next();
          const value = this.tok.kind === 'nl' || this.isOp('}') ? undefined : this.expr();
          return done({ ...meta, s: 'return', value });
        }
        case 'break':
        case 'continue':
          this.next();
          return done({ ...meta, s: t.value as 'break' | 'continue' });
        case 'expect': {
          if (!this.inEval) this.fail('C0504', t.span, 'expect is only allowed inside eval and test');
          this.next();
          const expr = this.expr();
          let weight: Expr | undefined;
          if (this.isKw('weight')) {
            this.next();
            weight = this.primary();
          }
          return done({ ...meta, s: 'expect', expr, weight });
        }
        case 'require': {
          if (!this.inEval) this.fail('C0504', t.span, 'require is only allowed inside eval');
          this.next();
          if (!this.is('ident', 'score')) this.fail('C0504', this.tok.span, "expected 'score' after require");
          this.next();
          if (!this.isOp('>=') && !this.isOp('>')) this.fail('C0504', this.tok.span, "expected '>=' or '>'");
          const op = this.next().value;
          return done({ ...meta, s: 'require', op, value: this.primary() });
        }
      }
    }
    const expr = this.expr();
    if (this.tok.kind === 'op' && ASSIGN_OPS.has(this.tok.value)) {
      if (expr.e !== 'name' && expr.e !== 'field' && expr.e !== 'index') {
        this.fail('C0504', this.tok.span, 'only a variable, field or list/map slot can be assigned to');
      }
      const op = this.next().value;
      return done({ ...meta, s: 'assign', target: expr, op, value: this.expr() });
    }
    return done({ ...meta, s: 'expr', expr });
  }

  private matchStmt(meta: StmtMeta): Stmt {
    const line = this.tok.span.line;
    this.next();
    const subject = this.expr();
    const trail = this.trailing(line);
    this.expectOp('{');
    this.expectNl();
    this.skipNl();
    const arms: MatchArm[] = [];
    while (!this.isOp('}')) {
      const comments = this.leading(this.tok.span.line);
      const armLine = this.tok.span.line;
      const pattern = this.pattern();
      this.expectOp('=>');
      let arm: MatchArm;
      if (this.isOp('{')) {
        const armTrail = this.trailing(armLine);
        arm = { pattern, body: this.block(), isBlock: true, span: pattern.span, comments, trail: armTrail };
      } else {
        arm = { pattern, body: this.expr(), isBlock: false, span: pattern.span, comments };
        arm.trail = this.trailing(armLine);
      }
      arms.push(arm);
      this.expectNl();
      this.skipNl();
    }
    const endComments = this.leading(this.tok.span.line);
    this.expectOp('}');
    return { ...meta, s: 'match', subject, arms, endComments, trail };
  }

  private pattern(): Pattern {
    const t = this.tok;
    if (t.kind === 'type' && (t.value === 'Ok' || t.value === 'Err')) {
      this.next();
      this.expectOp('(');
      const b = this.expectIdent('a name to bind');
      this.expectOp(')');
      return { p: t.value === 'Ok' ? 'ok' : 'err', bind: b.value, span: t.span };
    }
    if (this.isKw('none')) {
      this.next();
      return { p: 'none', span: t.span };
    }
    if (t.kind === 'ident' && t.value === '_') {
      this.next();
      return { p: 'wild', span: t.span };
    }
    if (t.kind === 'type') {
      this.next();
      let member: string | undefined;
      if (this.isOp('.')) {
        this.next();
        member = this.expectType('an enum case').value;
      }
      return { p: 'case', type: t.value, member, span: t.span };
    }
    if (t.kind === 'int' || t.kind === 'num' || t.kind === 'text' || this.isKw('true') || this.isKw('false') ||
        (this.isOp('-') && (this.peek().kind === 'int' || this.peek().kind === 'num'))) {
      return { p: 'lit', value: this.unary(), span: t.span };
    }
    this.fail('C0504', t.span, `expected a pattern (Ok(x), Err(e), none, Enum.Case, a literal or _), found ${this.describe(t)}`);
  }

  // ── expressions ────────────────────────────────────────────────────────

  expr(): Expr {
    return this.orExpr();
  }

  private bin(op: string, left: Expr, right: Expr): Expr {
    return { e: 'binary', op, left, right, span: left.span };
  }

  private orExpr(): Expr {
    let l = this.andExpr();
    while (this.isOp('||')) {
      this.next();
      l = this.bin('||', l, this.andExpr());
    }
    return l;
  }
  private andExpr(): Expr {
    let l = this.cmpExpr();
    while (this.isOp('&&')) {
      this.next();
      l = this.bin('&&', l, this.cmpExpr());
    }
    return l;
  }
  private cmpExpr(): Expr {
    const l = this.additive();
    if (this.tok.kind === 'op' && CMP_OPS.has(this.tok.value)) {
      const op = this.next().value;
      const r = this.additive();
      if (this.tok.kind === 'op' && CMP_OPS.has(this.tok.value)) {
        this.fail('C0502', this.tok.span, 'comparisons do not chain: write (a < b) && (b < c)');
      }
      return this.bin(op, l, r);
    }
    return l;
  }
  private additive(): Expr {
    let l = this.mul();
    while (this.isOp('+') || this.isOp('-')) {
      const op = this.next().value;
      l = this.bin(op, l, this.mul());
    }
    return l;
  }
  private mul(): Expr {
    let l = this.unary();
    while (this.isOp('*') || this.isOp('/') || this.isOp('%') || this.isOp('@')) {
      const op = this.next().value;
      l = this.bin(op, l, this.unary());
    }
    return l;
  }
  private unary(): Expr {
    if (this.isOp('!') || this.isOp('-')) {
      const t = this.next();
      return { e: 'unary', op: t.value as '!' | '-', arg: this.unary(), span: t.span };
    }
    return this.postfix();
  }
  private postfix(): Expr {
    let x = this.primary();
    for (;;) {
      if (this.isOp('.')) {
        this.next();
        const n = this.tok;
        if (n.kind !== 'ident' && n.kind !== 'type') this.fail('C0504', n.span, `expected a field name after '.', found ${this.describe(n)}`);
        this.next();
        x = { e: 'field', obj: x, name: n.value, span: n.span };
      } else if (this.isOp('[')) {
        const t = this.next();
        const index = this.expr();
        this.expectOp(']');
        x = { e: 'index', obj: x, index, span: t.span };
      } else if (this.isOp('(')) {
        const t = this.next();
        const args: Expr[] = [];
        while (!this.isOp(')')) {
          args.push(this.expr());
          if (this.isOp(',')) this.next();
          else break;
        }
        this.expectOp(')');
        x = { e: 'call', callee: x, args, span: x.span.line === t.span.line ? x.span : t.span };
      } else if (this.isOp('?')) {
        const t = this.next();
        x = { e: 'try', arg: x, span: t.span };
      } else {
        return x;
      }
    }
  }

  /** True when the `{` at the cursor starts a record (not a block). */
  private recordAhead(): boolean {
    if (!this.isOp('{')) return false;
    const a = this.peek(1);
    if (this.isOp('}', a)) return true;
    let k = 1;
    while (this.peek(k).kind === 'nl') k++;
    return this.peek(k).kind === 'ident' && this.isOp(':', this.peek(k + 1));
  }

  primary(): Expr {
    const t = this.tok;
    const span = t.span;
    switch (t.kind) {
      case 'int':
        this.next();
        return { e: 'int', value: Number(t.value), raw: t.raw!, span };
      case 'num':
        this.next();
        return { e: 'num', value: Number(t.value), raw: t.raw!, span };
      case 'text':
        this.next();
        return { e: 'text', parts: t.parts!, raw: t.raw!, span };
      case 'ident':
        this.next();
        this.checkName(t);
        return { e: 'name', name: t.value, span };
      case 'type': {
        this.next();
        this.checkName(t);
        if (this.isOp('.') && this.peek().kind === 'type') {
          this.next();
          const m = this.next();
          return { e: 'tname', name: t.value, member: m.value, span };
        }
        if (this.recordAhead()) {
          const r = this.recordLit();
          return { e: 'construct', name: t.value, fields: (r as Extract<Expr, { e: 'record' }>).fields, span };
        }
        return { e: 'tname', name: t.value, span };
      }
      case 'kw':
        if (t.value === 'true' || t.value === 'false') {
          this.next();
          return { e: 'bool', value: t.value === 'true', span };
        }
        if (t.value === 'none') {
          this.next();
          return { e: 'none', span };
        }
        if (t.value === 'train') {
          this.next();
          const net = this.expectIdent('a net name').value;
          this.expectKw('on');
          const data = this.expr();
          return { e: 'train', net, data, options: this.recordLit() as Extract<Expr, { e: 'record' }>, span };
        }
        if (t.value === 'todo') {
          this.next();
          this.expectOp(':');
          return { e: 'todo', type: this.type(), span };
        }
        if (t.value === 'from_json' || t.value === 'schema_json') {
          this.next();
          this.expectOp('[');
          const type = this.type();
          this.expectOp(']');
          return { e: 'typed', fname: t.value, type, span };
        }
        break;
      case 'op':
        if (t.value === '(') {
          this.next();
          const inner = this.expr();
          this.expectOp(')');
          return { e: 'paren', inner, span };
        }
        if (t.value === '[') {
          this.next();
          const items: Expr[] = [];
          while (!this.isOp(']')) {
            items.push(this.expr());
            if (this.isOp(',')) this.next();
            else break;
          }
          this.expectOp(']');
          return { e: 'list', items, span };
        }
        if (t.value === '{') return this.recordLit();
        break;
    }
    this.fail('C0504', span, `expected a value, found ${this.describe(t)}`);
  }

  private recordLit(): Expr {
    const open = this.expectOp('{');
    this.skipNl();
    const fields: RecordField[] = [];
    while (!this.isOp('}')) {
      const n = this.expectIdent('a field name');
      this.expectOp(':');
      fields.push({ name: n.value, value: this.expr(), span: n.span });
      this.skipNl();
      if (this.isOp(',')) {
        this.next();
        this.skipNl();
      } else break;
    }
    this.skipNl();
    this.expectOp('}');
    return { e: 'record', fields, span: open.span };
  }
}
