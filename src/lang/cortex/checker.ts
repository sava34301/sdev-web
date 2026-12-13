// Checker for sdev Cortex (cortex-spec.md §6–§9, §11).
//
// Resolves every name, types every expression, and checks effects. It
// records what lowering needs (types, int→num widening, name resolution,
// binding identities) in an Annotations object instead of rewriting the tree.

import type { Block, EffectNode, Expr, FileAst, Item, MatchArm, Pattern, Stmt, TypeNode } from './ast';
import { itemId } from './ast';
import { DiagnosticBag, closest, type Span } from './diagnostics';
import type { TextPart } from './lexer';
import {
  BOOL, EFFECT_KINDS, ERROR_TY, INT, NEVER, NONE, NUM, TEXT, UNKNOWN, assignable, covers,
  hasUnknown, hostOf, isNumeric, isScalar, list, normalizePath, result, same, show, showEffect,
  type Effect, type Ty,
} from './types';

// ── program model ────────────────────────────────────────────────────────

export interface FnSig {
  name: string;
  params: Ty[];
  paramNames: string[];
  ret: Ty;
  effects: Effect[];
  item: Extract<Item, { i: 'fn' }>;
}

export interface ModuleInfo {
  /** Dotted module path; '' for the entry file. */
  path: string;
  file: string;
  ast: FileAst;
  /** Prefix for lowered names: '' for the entry module, 'src_review__' otherwise. */
  prefix: string;
  imports: Map<string, ModuleInfo>;
  fns: Map<string, FnSig>;
  consts: Map<string, { ty: Ty; item: Extract<Item, { i: 'const' }> }>;
  schemas: Map<string, Ty>;
  enums: Map<string, Extract<Ty, { k: 'enum' }>>;
  diags: DiagnosticBag;
}

export type Res =
  | { r: 'local'; id: number }
  | { r: 'global'; mod: ModuleInfo; name: string; what: 'fn' | 'const' }
  | { r: 'builtin'; name: string }
  | { r: 'method'; name: 'is_ok' | 'is_err' | 'unwrap_or' }
  | { r: 'ctor'; name: 'Ok' | 'Err' }
  | { r: 'value' }
  | { r: 'enum'; name: string; member: string };

export interface PartInfo {
  res: Res;
  fields: string[];
  ty: Ty;
}

export class Annotations {
  readonly type = new WeakMap<object, Ty>();
  readonly widen = new WeakSet<object>();
  readonly res = new WeakMap<object, Res>();
  /** let/var/for statements, params, match arms → binding id. */
  readonly bind = new WeakMap<object, number>();
  readonly bindName = new Map<number, string>();
  /** `x += e` → the synthetic `x + e` it means. */
  readonly desugar = new WeakMap<object, Expr>();
  readonly parts = new WeakMap<TextPart, PartInfo>();
  /** Declared effects of each fn item. */
  readonly fnEffects = new WeakMap<object, Effect[]>();
  /** Holes (`todo: T`) found, for `sdev holes`. */
  readonly holes: { file: string; item?: string; span: Span; expected: string }[] = [];
  /** Global consts each const initializer reads (for ordering). */
  readonly constDeps = new Map<object, Set<object>>();
  private nextId = 1;
  newBinding(name: string): number {
    const id = this.nextId++;
    this.bindName.set(id, name);
    return id;
  }
}

const BUILTINS = new Set([
  'print', 'len', 'str', 'to_int', 'to_num', 'div', 'copy', 'range', 'min', 'max', 'abs', 'keys',
  'values', 'has', 'append', 'join', 'split', 'trim', 'upper', 'lower', 'contains', 'replace',
  'is_digits', 'panic', 'rand', 'code_at', 'from_code', 'slice', 'index_of', 'resize',
]);
const LATER_BUILTINS = new Set(['to_json', 'now', 'ask_human']);
const NAMESPACES: Record<string, string[]> = {
  fs: ['read_text', 'write_text'], http: ['get'], sys: ['args', 'err', 'set_exit', 'exec', 'cwd', 'run'],
};

const PHASE: Record<string, number> = {
  model: 2, prompt: 2, tool: 2, agent: 2, dataset: 2, eval: 2, test: 2, net: 3,
};

// ── scopes ───────────────────────────────────────────────────────────────

interface Binding {
  id: number;
  ty: Ty;
  mutable: boolean;
  kind: 'let' | 'var' | 'param' | 'loop' | 'match';
}

class Scope {
  readonly vars = new Map<string, Binding>();
  constructor(readonly parent?: Scope) {}
  lookup(name: string): Binding | undefined {
    return this.vars.get(name) ?? this.parent?.lookup(name);
  }
  names(): string[] {
    return [...this.vars.keys(), ...(this.parent?.names() ?? [])];
  }
}

interface FnCtx {
  ret: Ty;
  declared: Effect[];
  used: { e: Effect; span: Span }[];
  loops: number;
  inFn: boolean;
  fsDirs: string[];
}

// ── entry point ──────────────────────────────────────────────────────────

export function checkModules(modules: ModuleInfo[], entry: ModuleInfo, ann: Annotations): void {
  for (const m of modules) collectTypes(m);
  for (const m of modules) collectValues(m, ann);
  for (const m of modules) new BodyChecker(m, ann).run(m === entry);
}

function collectTypes(m: ModuleInfo): void {
  const seen = new Map<string, Item>();
  for (const item of m.ast.items) {
    m.diags.item = itemId(item);
    const prev = seen.get(item.name);
    if (prev) {
      m.diags.add('C0104', item.nameSpan, `'${item.name}' is already defined (as ${itemId(prev)}); item names are unique in a module`);
      continue;
    }
    seen.set(item.name, item);
    if (item.i === 'fn' || item.i === 'const') {
      if (BUILTINS.has(item.name) || item.name in NAMESPACES || LATER_BUILTINS.has(item.name)) {
        m.diags.add('C0105', item.nameSpan, `'${item.name}' is a built-in name; pick another`);
      }
    }
    if (item.i === 'enum') {
      m.enums.set(item.name, { k: 'enum', name: item.name, cases: item.cases.map((c) => c.name) });
      const dup = item.cases.find((c, i) => item.cases.findIndex((d) => d.name === c.name) !== i);
      if (dup) m.diags.add('C0104', dup.span, `case '${dup.name}' appears twice in enum ${item.name}`);
    }
    if (item.i === 'schema') {
      if (item.name === 'Error') m.diags.add('C0105', item.nameSpan, "'Error' is the built-in error schema; pick another name");
      m.schemas.set(item.name, { k: 'record', name: item.name, fields: new Map() });
    }
  }
  m.diags.item = undefined;
}

function collectValues(m: ModuleInfo, ann: Annotations): void {
  const tr = new TypeResolver(m);
  for (const item of m.ast.items) {
    m.diags.item = itemId(item);
    if (item.i === 'schema') {
      const rec = m.schemas.get(item.name) as Extract<Ty, { k: 'record' }>;
      for (const f of item.fields) {
        if (rec.fields.has(f.name)) m.diags.add('C0104', f.span, `field '${f.name}' appears twice in schema ${item.name}`);
        rec.fields.set(f.name, tr.resolve(f.type, true));
      }
    } else if (item.i === 'fn') {
      const params = item.params.map((p) => tr.resolve(p.type));
      const ret = tr.resolve(item.ret);
      const effects = item.effects ? resolveEffects(item.effects, m.diags) : [];
      ann.fnEffects.set(item, effects);
      m.fns.set(item.name, { name: item.name, params, paramNames: item.params.map((p) => p.name), ret, effects, item });
    } else if (item.i === 'const') {
      m.consts.set(item.name, { ty: tr.resolve(item.type), item });
    } else if (item.i in PHASE) {
      m.diags.add('C0901', item.span,
        `'${item.i}' arrives in Phase ${PHASE[item.i]} of Cortex; this compiler implements Phase 1 (the core language)`);
    }
  }
  m.diags.item = undefined;
}

function resolveEffects(nodes: EffectNode[], diags: DiagnosticBag): Effect[] {
  const out: Effect[] = [];
  for (const n of nodes) {
    const kind = n.path.join('.');
    if (!EFFECT_KINDS.includes(kind)) {
      const hint = closest(kind, EFFECT_KINDS);
      diags.add('C0303', n.span, `unknown effect '${kind}'${hint ? ` — did you mean ${hint}?` : ''}`,
        hint ? { fix: { op: 'replace_span', text: hint } } : {});
      continue;
    }
    const lit = n.arg && n.arg.e === 'text' && n.arg.parts.length === 1 && n.arg.parts[0].lit !== undefined
      ? n.arg.parts[0].lit : undefined;
    if (kind === 'fs.read' || kind === 'fs.write') {
      if (lit === undefined) {
        diags.add('C0303', n.span, `${kind} needs a folder as a text literal, e.g. ${kind}("data")`);
        continue;
      }
      const p = normalizePath(lit);
      if (p === null) {
        diags.add('C0304', n.span, `the folder ${JSON.stringify(lit)} leaves the project; use a path inside it without '..'`);
        continue;
      }
      out.push({ kind, arg: p });
    } else if (kind === 'net') {
      if (n.arg && lit === undefined) {
        diags.add('C0303', n.span, 'net takes a host name as a text literal, e.g. net("api.example.com"), or nothing for any host');
        continue;
      }
      out.push({ kind, arg: lit || undefined });
    } else if (kind === 'model') {
      if (!n.arg || n.arg.e !== 'name') {
        diags.add('C0303', n.span, 'model takes the name of a model route, e.g. model(fast)');
        continue;
      }
      out.push({ kind, arg: n.arg.name });
    } else {
      if (n.arg || n.emptyParens) diags.add('C0303', n.span, `${kind} takes no argument`);
      out.push({ kind });
    }
  }
  return out;
}

// ── types ────────────────────────────────────────────────────────────────

class TypeResolver {
  constructor(private m: ModuleInfo) {}

  resolve(t: TypeNode, inSchema = false): Ty {
    const m = this.m;
    switch (t.t) {
      case 'name': {
        switch (t.name) {
          case 'int': return INT;
          case 'num': return NUM;
          case 'bool': return BOOL;
          case 'text': return TEXT;
          case 'none': return NONE;
          case 'json':
            m.diags.add('C0901', t.span, "'json' arrives in Phase 2 of Cortex");
            return UNKNOWN;
        }
        if (t.name === 'Error') return ERROR_TY;
        const s = m.schemas.get(t.name) ?? m.enums.get(t.name);
        if (s) return s;
        const cands = ['int', 'num', 'bool', 'text', 'none', 'Error', ...m.schemas.keys(), ...m.enums.keys()];
        const hint = closest(t.name, cands);
        m.diags.add('C0101', t.span, `unknown type '${t.name}'${hint ? ` — did you mean ${hint}?` : ''}`,
          hint ? { fix: { op: 'replace_span', text: hint } } : {});
        return UNKNOWN;
      }
      case 'qual': {
        const mod = m.imports.get(t.mod);
        if (!mod) {
          m.diags.add('C0102', t.span, `unknown module '${t.mod}' — import it first`);
          return UNKNOWN;
        }
        const s = mod.schemas.get(t.name) ?? mod.enums.get(t.name);
        if (!s) {
          m.diags.add('C0101', t.span, `module '${t.mod}' has no type '${t.name}'`);
          return UNKNOWN;
        }
        return s;
      }
      case 'list': return { k: 'list', el: this.resolve(t.el) };
      case 'map': return { k: 'map', el: this.resolve(t.el) };
      case 'result': return { k: 'result', ok: this.resolve(t.el) };
      case 'opt': {
        const inner = this.resolve(t.inner);
        if (isScalar(inner) && !inSchema) {
          m.diags.add('C0210', t.span,
            `optional ${show(inner)} values arrive in Phase 2; use Result[${show(inner)}] or wrap it in a record`);
        } else if (isScalar(inner)) {
          m.diags.add('C0210', t.span, `optional ${show(inner)} fields arrive in Phase 2`);
        }
        return { k: 'opt', inner };
      }
      case 'fn': return { k: 'fn', params: t.params.map((p) => this.resolve(p)), ret: this.resolve(t.ret), effects: [] };
      case 'record': {
        const fields = new Map<string, Ty>();
        for (const f of t.fields) fields.set(f.name, this.resolve(f.type));
        return { k: 'record', fields };
      }
      case 'tensor':
      case 'net':
        m.diags.add('C0901', t.span, `'${t.t}' types arrive in Phase 3 of Cortex`);
        return UNKNOWN;
    }
  }
}

// ── bodies ───────────────────────────────────────────────────────────────

class BodyChecker {
  private diags: DiagnosticBag;
  private tr: TypeResolver;
  private scope = new Scope();
  private ctx: FnCtx = { ret: NONE, declared: [], used: [], loops: 0, inFn: false, fsDirs: [] };
  /** Global consts read while checking the current const initializer. */
  private constReads: Set<object> | null = null;

  constructor(private m: ModuleInfo, private ann: Annotations) {
    this.diags = m.diags;
    this.tr = new TypeResolver(m);
  }

  run(isEntry: boolean): void {
    for (const item of this.m.ast.items) {
      this.diags.item = itemId(item);
      if (item.i === 'fn') this.checkFn(item);
      else if (item.i === 'const') this.checkConst(item);
      else if (item.i === 'import' && this.m.ast.items.some((o) => o !== item && o.name === item.name && o.i !== 'import')) {
        // reported by collectTypes as a duplicate
      }
    }
    this.diags.item = undefined;
    if (isEntry) {
      const main = this.m.fns.get('main');
      if (main) {
        this.diags.item = 'fn main';
        const okRet = main.ret.k === 'none' || (main.ret.k === 'result' && main.ret.ok.k === 'none');
        if (main.params.length > 0 || !okRet) {
          this.diags.add('C0211', main.item.nameSpan, 'main must be `fn main() -> Result[none]` or `fn main() -> none`');
        }
        this.diags.item = undefined;
      }
    }
  }

  private checkConst(item: Extract<Item, { i: 'const' }>): void {
    const ty = this.m.consts.get(item.name)!.ty;
    this.ctx = { ret: NONE, declared: [], used: [], loops: 0, inFn: false, fsDirs: [] };
    this.scope = new Scope();
    this.constReads = new Set();
    this.against(item.value, ty);
    this.ann.constDeps.set(item, this.constReads);
    this.constReads = null;
    for (const u of this.ctx.used) {
      this.diags.add('C0301', u.span, `a const cannot have effects (${showEffect(u.e)}); compute it in a function`);
    }
  }

  private checkFn(item: Extract<Item, { i: 'fn' }>): void {
    const sig = this.m.fns.get(item.name)!;
    this.ctx = {
      ret: sig.ret, declared: sig.effects, used: [], loops: 0, inFn: true,
      fsDirs: sig.effects.filter((e) => e.kind.startsWith('fs.')).map((e) => e.arg ?? '.'),
    };
    this.scope = new Scope();
    item.params.forEach((p, i) => {
      if (this.scope.vars.has(p.name)) this.diags.add('C0103', p.span, `parameter '${p.name}' appears twice`);
      const id = this.ann.newBinding(p.name);
      this.ann.bind.set(p, id);
      this.scope.vars.set(p.name, { id, ty: sig.params[i], mutable: false, kind: 'param' });
    });
    this.block(item.body, false);
    if (sig.ret.k !== 'none' && sig.ret.k !== 'unknown' && !this.returns(item.body)) {
      this.diags.add('C0205', item.nameSpan, `fn ${item.name} must return a ${show(sig.ret)} on every path`);
    }
    // Effects: every use must be declared; every declaration should be used.
    for (const u of this.ctx.used) {
      if (!sig.effects.some((d) => covers(d, u.e))) {
        this.diags.add('C0301', u.span,
          `this uses ${showEffect(u.e)}, which fn ${item.name} does not declare; add it to 'effects [...]'`,
          { expected: showEffect(u.e) });
      }
    }
    for (const d of sig.effects) {
      if (!this.ctx.used.some((u) => covers(d, u.e))) {
        const node = item.effects?.find((n) => n.path.join('.') === d.kind);
        this.diags.add('W0303', node?.span ?? item.nameSpan, `fn ${item.name} declares ${showEffect(d)} but never uses it`);
      }
    }
  }

  private use(e: Effect, span: Span): void {
    this.ctx.used.push({ e, span });
  }

  // ── statements ─────────────────────────────────────────────────────────

  private block(b: Block, newScope = true, prepare?: (s: Scope) => void): void {
    const saved = this.scope;
    if (newScope) this.scope = new Scope(saved);
    prepare?.(this.scope);
    for (const s of b.stmts) this.stmt(s);
    this.scope = saved;
  }

  private declare(name: string, span: Span, ty: Ty, kind: Binding['kind'], owner: object): void {
    if (this.scope.vars.has(name)) {
      this.diags.add('C0103', span, `'${name}' is already defined in this block; pick a new name or use var and assign`);
    }
    const id = this.ann.newBinding(name);
    this.ann.bind.set(owner, id);
    this.scope.vars.set(name, { id, ty, mutable: kind === 'var', kind });
  }

  private stmt(s: Stmt): void {
    switch (s.s) {
      case 'let':
      case 'var': {
        let ty: Ty;
        if (s.type) {
          ty = this.tr.resolve(s.type);
          this.against(s.value, ty);
        } else {
          ty = this.expr(s.value);
          if (ty.k === 'none' && s.value.e === 'none') {
            this.diags.add('C0204', s.value.span, `'${s.name}' needs a type: let ${s.name}: T? = none`);
          }
        }
        this.declare(s.name, s.nameSpan, ty, s.s, s);
        return;
      }
      case 'assign':
        return this.assign(s);
      case 'if': {
        for (const br of s.branches) {
          this.cond(br.cond);
          const narrow = this.narrowing(br.cond, '!=');
          this.block(br.body, true, (sc) => narrow && sc.vars.set(narrow.name, narrow.b));
        }
        if (s.els) {
          const narrow = s.branches.length === 1 ? this.narrowing(s.branches[0].cond, '==') : undefined;
          this.block(s.els, true, (sc) => narrow && sc.vars.set(narrow.name, narrow.b));
        }
        return;
      }
      case 'for': {
        let el: Ty = UNKNOWN;
        if (s.iter.e === 'range') {
          this.against(s.iter.lo, INT);
          this.against(s.iter.hi, INT);
          el = INT;
        } else {
          const t = this.expr(s.iter);
          if (t.k === 'list') el = t.el;
          else if (t.k === 'map') el = TEXT;
          else if (t.k !== 'unknown') this.diags.add('C0201', s.iter.span, `for needs a list, a map or a range a..b, not ${show(t)}`);
        }
        this.ctx.loops++;
        this.block(s.body, true, (sc) => {
          const id = this.ann.newBinding(s.name);
          this.ann.bind.set(s, id);
          sc.vars.set(s.name, { id, ty: el, mutable: false, kind: 'loop' });
        });
        this.ctx.loops--;
        return;
      }
      case 'while':
        this.cond(s.cond);
        this.ctx.loops++;
        this.block(s.body);
        this.ctx.loops--;
        return;
      case 'match':
        return this.match(s);
      case 'return': {
        if (!this.ctx.inFn) return;
        const want = this.ctx.ret;
        if (!s.value) {
          if (want.k !== 'none' && want.k !== 'unknown') {
            this.diags.add('C0216', s.span, `return needs a value of type ${show(want)}`, { expected: show(want) });
          }
          return;
        }
        if (want.k === 'none') {
          this.diags.add('C0216', s.value.span, 'this function returns none; write just `return`');
          this.expr(s.value);
          return;
        }
        this.against(s.value, want);
        return;
      }
      case 'break':
      case 'continue':
        if (this.ctx.loops === 0) this.diags.add('C0214', s.span, `${s.s} is only allowed inside a loop`);
        return;
      case 'expr': {
        const t = this.expr(s.expr, undefined, true);
        if (t.k === 'result') {
          this.diags.add('W0102', s.expr.span, 'this Result is ignored; handle it with ?, match, or let _ignored = …');
        } else if (s.expr.e !== 'call' && s.expr.e !== 'try') {
          this.diags.add('W0103', s.expr.span, 'this expression does nothing');
        }
        return;
      }
      case 'expect':
      case 'require':
        this.diags.add('C0901', s.span, `'${s.s}' arrives in Phase 2 of Cortex`);
        return;
    }
  }

  private narrowing(cond: Expr, op: '==' | '!='): { name: string; b: Binding } | undefined {
    if (cond.e !== 'binary' || cond.op !== op) return undefined;
    const [n, other] = cond.left.e === 'name' ? [cond.left, cond.right] : [cond.right, cond.left];
    if (n.e !== 'name' || other.e !== 'none') return undefined;
    const b = this.scope.lookup(n.name);
    if (!b || b.ty.k !== 'opt') return undefined;
    return { name: n.name, b: { ...b, ty: b.ty.inner, mutable: false } };
  }

  private cond(e: Expr): void {
    const t = this.expr(e);
    if (t.k !== 'bool' && t.k !== 'unknown' && t.k !== 'never') {
      this.diags.add('C0203', e.span, `a condition must be bool, not ${show(t)}; compare explicitly (e.g. x != 0, len(s) > 0)`);
    }
  }

  private assign(s: Extract<Stmt, { s: 'assign' }>): void {
    const target = s.target;
    let tty: Ty;
    if (target.e === 'name') {
      const b = this.scope.lookup(target.name);
      if (!b) {
        this.expr(target);
        this.expr(s.value);
        return;
      }
      if (!b.mutable) {
        const what = b.kind === 'param' ? 'a parameter' : b.kind === 'loop' ? 'a loop variable' : 'a let';
        this.diags.add('C0212', target.span, `'${target.name}' is ${what} and cannot be assigned; declare it with var`);
      }
      this.ann.res.set(target, { r: 'local', id: b.id });
      tty = b.ty;
      this.ann.type.set(target, tty);
    } else {
      tty = this.expr(target);
    }
    if (s.op === '=') {
      this.against(s.value, tty);
      return;
    }
    const op = s.op[0];
    const synth: Expr = { e: 'binary', op, left: target, right: s.value, span: s.span };
    this.ann.desugar.set(s, synth);
    const rt = this.binary(synth as Extract<Expr, { e: 'binary' }>);
    if (!assignable(rt, tty)) {
      this.diags.add('C0201', s.span, `'${s.op}' gives ${show(rt)}, which does not fit ${show(tty)}`);
    }
  }

  private match(s: Extract<Stmt, { s: 'match' }>): void {
    const st = this.expr(s.subject);
    const seen = new Set<string>();
    let wild = false;
    s.arms.forEach((arm, i) => {
      if (wild) this.diags.add('C0215', arm.pattern.span, 'this arm can never run: it comes after _');
      const bindTy = this.pattern(arm.pattern, st, seen);
      if (arm.pattern.p === 'wild') wild = true;
      this.arm(arm, bindTy);
      void i;
    });
    if (wild || st.k === 'unknown') return;
    let missing: string[] = [];
    if (st.k === 'result') missing = ['Ok', 'Err'].filter((c) => !seen.has(c));
    else if (st.k === 'enum') missing = st.cases.filter((c) => !seen.has(c)).map((c) => `${st.name}.${c}`);
    else if (st.k === 'bool') missing = ['true', 'false'].filter((c) => !seen.has(c));
    else missing = ['_'];
    if (missing.length) {
      this.diags.add('C0206', s.span, `match does not cover ${missing.join(', ')}; add the missing arms or _`);
    }
  }

  private pattern(p: Pattern, st: Ty, seen: Set<string>): { name: string; ty: Ty } | undefined {
    switch (p.p) {
      case 'ok':
      case 'err':
        if (st.k !== 'result' && st.k !== 'unknown') {
          this.diags.add('C0201', p.span, `Ok/Err patterns need a Result, but this is ${show(st)}`);
          return { name: p.bind, ty: UNKNOWN };
        }
        seen.add(p.p === 'ok' ? 'Ok' : 'Err');
        return { name: p.bind, ty: p.p === 'ok' ? (st.k === 'result' ? st.ok : UNKNOWN) : ERROR_TY };
      case 'none':
        if (st.k !== 'opt' && st.k !== 'unknown') this.diags.add('C0201', p.span, `none can only match an optional value, not ${show(st)}`);
        seen.add('none');
        return undefined;
      case 'case': {
        if (st.k !== 'enum') {
          if (st.k !== 'unknown') this.diags.add('C0201', p.span, `a case pattern needs an enum, not ${show(st)}`);
          return undefined;
        }
        const caseName = p.member ?? p.type;
        if (p.member && p.type !== st.name) this.diags.add('C0201', p.span, `this match is on ${st.name}, not ${p.type}`);
        if (!st.cases.includes(caseName)) {
          const hint = closest(caseName, st.cases);
          this.diags.add('C0106', p.span, `${st.name} has no case '${caseName}'${hint ? ` — did you mean ${hint}?` : ''}`);
        }
        seen.add(caseName);
        this.ann.res.set(p, { r: 'enum', name: st.name, member: caseName });
        return undefined;
      }
      case 'lit': {
        const t = this.expr(p.value);
        if (!same(t, st) && !(isNumeric(t) && isNumeric(st))) {
          this.diags.add('C0201', p.span, `this pattern is ${show(t)}, but the value is ${show(st)}`);
        }
        if (t.k === 'int' && st.k === 'num') this.ann.widen.add(p.value);
        if (p.value.e === 'bool') seen.add(String(p.value.value));
        return undefined;
      }
      case 'wild':
        return undefined;
    }
  }

  private arm(arm: MatchArm, bind: { name: string; ty: Ty } | undefined): void {
    const prepare = (sc: Scope) => {
      if (!bind) return;
      const id = this.ann.newBinding(bind.name);
      this.ann.bind.set(arm, id);
      sc.vars.set(bind.name, { id, ty: bind.ty, mutable: false, kind: 'match' });
    };
    if (arm.isBlock) {
      this.block(arm.body as Block, true, prepare);
    } else {
      const saved = this.scope;
      this.scope = new Scope(saved);
      prepare(this.scope);
      const t = this.expr(arm.body as Expr, undefined, true);
      if (t.k === 'result') this.diags.add('W0102', (arm.body as Expr).span, 'this Result is ignored');
      this.scope = saved;
    }
  }

  private returns(b: Block): boolean {
    const last = b.stmts[b.stmts.length - 1];
    if (!last) return false;
    switch (last.s) {
      case 'return': return true;
      case 'expr': return this.isPanic(last.expr);
      case 'if': return !!last.els && last.branches.every((br) => this.returns(br.body)) && this.returns(last.els);
      case 'match': {
        const exhaustive = last.arms.some((a) => a.pattern.p === 'wild') || this.matchCovers(last);
        return exhaustive && last.arms.every((a) => (a.isBlock ? this.returns(a.body as Block) : this.isPanic(a.body as Expr)));
      }
      default: return false;
    }
  }

  private matchCovers(s: Extract<Stmt, { s: 'match' }>): boolean {
    const st = this.ann.type.get(s.subject);
    if (!st) return false;
    const names = new Set(s.arms.map((a) => (a.pattern.p === 'ok' ? 'Ok' : a.pattern.p === 'err' ? 'Err'
      : a.pattern.p === 'case' ? a.pattern.member ?? a.pattern.type
      : a.pattern.p === 'lit' && a.pattern.value.e === 'bool' ? String(a.pattern.value.value) : '')));
    if (st.k === 'result') return names.has('Ok') && names.has('Err');
    if (st.k === 'enum') return st.cases.every((c) => names.has(c));
    if (st.k === 'bool') return names.has('true') && names.has('false');
    return false;
  }

  private isPanic(e: Expr): boolean {
    return e.e === 'call' && e.callee.e === 'name' && e.callee.name === 'panic' && !this.scope.lookup('panic');
  }

  // ── expressions ────────────────────────────────────────────────────────

  /** Check `e` against an expected type, reporting a mismatch. */
  private against(e: Expr, want: Ty, what = 'this'): Ty {
    const t = this.expr(e, want);
    if (!assignable(t, want)) {
      this.diags.add('C0201', e.span, `${what} is ${show(t)}, but ${show(want)} is expected here`, { expected: show(want) });
    } else if (t.k === 'int' && (want.k === 'num' || (want.k === 'opt' && want.inner.k === 'num'))) {
      this.ann.widen.add(e);
    }
    return want.k === 'unknown' ? t : want;
  }

  expr(e: Expr, want?: Ty, stmtLevel = false): Ty {
    const t = this.exprInner(e, want, stmtLevel);
    this.ann.type.set(e, t);
    return t;
  }

  private exprInner(e: Expr, want: Ty | undefined, stmtLevel: boolean): Ty {
    switch (e.e) {
      case 'int': return INT;
      case 'num': return NUM;
      case 'bool': return BOOL;
      case 'none':
        if (want && (want.k === 'opt' || want.k === 'none')) return want.k === 'opt' ? want : NONE;
        return NONE;
      case 'text':
        for (const part of e.parts) if (part.path) this.textPart(part);
        return TEXT;
      case 'name': return this.name(e);
      case 'tname': return this.tname(e);
      case 'construct': return this.construct(e);
      case 'record': {
        if (want && want.k === 'record') return this.recordAgainst(e.fields, want, e.span, false);
        if (want && want.k === 'map') {
          // A record literal is also how a map is written: { key: value }.
          for (const f of e.fields) this.against(f.value, want.el, `key '${f.name}'`);
          return want;
        }
        const fields = new Map<string, Ty>();
        for (const f of e.fields) {
          if (fields.has(f.name)) this.diags.add('C0104', f.span, `field '${f.name}' appears twice`);
          fields.set(f.name, this.expr(f.value));
        }
        return { k: 'record', fields };
      }
      case 'list': {
        if (want && want.k === 'list') {
          for (const it of e.items) this.against(it, want.el);
          return want;
        }
        if (e.items.length === 0) {
          this.diags.add('C0204', e.span, 'an empty list needs a type: let xs: list[int] = []');
          return { k: 'list', el: UNKNOWN };
        }
        const types = e.items.map((it) => this.expr(it));
        let el = types[0];
        if (types.every(isNumeric) && types.some((t) => t.k === 'num')) {
          el = NUM;
          e.items.forEach((it, i) => types[i].k === 'int' && this.ann.widen.add(it));
          return list(el);
        }
        e.items.forEach((it, i) => {
          if (!assignable(types[i], el)) {
            this.diags.add('C0201', it.span, `list items must have one type: this is ${show(types[i])}, the first is ${show(el)}`);
          }
        });
        return list(el);
      }
      case 'unary': {
        const t = this.expr(e.arg);
        if (e.op === '!') {
          if (t.k !== 'bool' && t.k !== 'unknown') this.diags.add('C0201', e.span, `'!' needs a bool, not ${show(t)}`);
          return BOOL;
        }
        if (!isNumeric(t) && t.k !== 'unknown') this.diags.add('C0201', e.span, `'-' needs a number, not ${show(t)}`);
        return t.k === 'unknown' ? UNKNOWN : t;
      }
      case 'binary': return this.binary(e);
      case 'call': return this.call(e, want, stmtLevel);
      case 'field': return this.field(e);
      case 'index': {
        const ot = this.expr(e.obj);
        if (ot.k === 'list') {
          this.against(e.index, INT, 'the index');
          return ot.el;
        }
        if (ot.k === 'map') {
          this.against(e.index, TEXT, 'the key');
          return ot.el;
        }
        this.expr(e.index);
        if (ot.k !== 'unknown') this.diags.add('C0201', e.span, `only lists and maps can be indexed, not ${show(ot)}`);
        return UNKNOWN;
      }
      case 'try': {
        const t = this.expr(e.arg);
        if (!this.ctx.inFn || this.ctx.ret.k !== 'result') {
          this.diags.add('C0213', e.span, "'?' can only be used in a function that returns Result[...]");
        }
        if (t.k === 'unknown') return UNKNOWN;
        if (t.k !== 'result') {
          this.diags.add('C0201', e.span, `'?' needs a Result, but this is ${show(t)}`);
          return UNKNOWN;
        }
        return t.ok;
      }
      case 'paren': {
        const t = this.expr(e.inner, want);
        if (t.k === 'int' && want?.k === 'num') this.ann.widen.add(e.inner);
        return t.k === 'int' && want?.k === 'num' ? NUM : t;
      }
      case 'todo': {
        const t = this.tr.resolve(e.type);
        this.diags.add('W0101', e.span, `hole: a ${show(t)} is needed here`, { expected: show(t) });
        this.ann.holes.push({ file: this.m.file, item: this.diags.item, span: e.span, expected: show(t) });
        return t;
      }
      case 'typed':
        this.diags.add('C0901', e.span, `'${e.fname}' arrives in Phase 2 of Cortex`);
        return UNKNOWN;
      case 'range':
        this.diags.add('C0201', e.span, 'a range a..b can only be used in a for loop');
        return UNKNOWN;
      case 'train':
        this.diags.add('C0901', e.span, "'train' arrives in Phase 3 of Cortex");
        return UNKNOWN;
    }
  }

  private textPart(part: TextPart): void {
    const [head, ...rest] = part.path!;
    const span = part.span!;
    const fake: Expr = { e: 'name', name: head, span };
    let ty = this.expr(fake);
    const res = this.ann.res.get(fake) ?? { r: 'value' as const };
    for (const f of rest) {
      if (ty.k !== 'record') {
        if (ty.k !== 'unknown') this.diags.add('C0209', span, `'${part.path!.join('.')}': ${show(ty)} has no fields`);
        ty = UNKNOWN;
        break;
      }
      const ft = ty.fields.get(f);
      if (!ft) {
        const hint = closest(f, ty.fields.keys());
        this.diags.add('C0106', span, `${show(ty)} has no field '${f}'${hint ? ` — did you mean ${hint}?` : ''}`);
        ty = UNKNOWN;
        break;
      }
      ty = ft;
    }
    if (!isScalar(ty) && ty.k !== 'unknown') {
      this.diags.add('C0209', span, `only int, num, bool, text and enum values can go inside {} in text, not ${show(ty)}`);
    }
    this.ann.parts.set(part, { res, fields: rest, ty });
  }

  private name(e: Extract<Expr, { e: 'name' }>): Ty {
    const b = this.scope.lookup(e.name);
    if (b) {
      this.ann.res.set(e, { r: 'local', id: b.id });
      return b.ty;
    }
    const c = this.m.consts.get(e.name);
    if (c) {
      this.ann.res.set(e, { r: 'global', mod: this.m, name: e.name, what: 'const' });
      this.constReads?.add(c.item);
      return c.ty;
    }
    const f = this.m.fns.get(e.name);
    if (f) {
      this.ann.res.set(e, { r: 'global', mod: this.m, name: e.name, what: 'fn' });
      return { k: 'fn', params: f.params, ret: f.ret, effects: f.effects };
    }
    if (BUILTINS.has(e.name) || e.name in NAMESPACES) {
      this.diags.add('C0217', e.span, `'${e.name}' is built in and can only be called, not used as a value`);
      return UNKNOWN;
    }
    if (this.m.imports.has(e.name)) {
      this.diags.add('C0217', e.span, `'${e.name}' is a module; use ${e.name}.<name>`);
      return UNKNOWN;
    }
    this.unknownName(e.name, e.span);
    return UNKNOWN;
  }

  private unknownName(name: string, span: Span): void {
    const cands = [...this.scope.names(), ...this.m.consts.keys(), ...this.m.fns.keys(), ...BUILTINS, ...Object.keys(NAMESPACES)];
    const hint = closest(name, cands);
    this.diags.add('C0102', span, `unknown name '${name}'${hint ? ` — did you mean ${hint}?` : ''}`,
      hint ? { fix: { op: 'replace_span', text: hint } } : {});
  }

  private enumRef(mod: ModuleInfo, name: string, member: string, span: Span, e: Expr): Ty {
    const en = mod.enums.get(name);
    if (!en) {
      if (mod.schemas.has(name) || name === 'Error') {
        this.diags.add('C0201', span, `${name} is a schema; build a value with ${name} { ... }`);
      } else {
        this.diags.add('C0101', span, `unknown enum '${name}'`);
      }
      return UNKNOWN;
    }
    if (!en.cases.includes(member)) {
      const hint = closest(member, en.cases);
      this.diags.add('C0106', span, `${name} has no case '${member}'${hint ? ` — did you mean ${hint}?` : ''}`,
        hint ? { fix: { op: 'replace_span', text: hint } } : {});
      return UNKNOWN;
    }
    this.ann.res.set(e, { r: 'enum', name, member });
    return en;
  }

  private tname(e: Extract<Expr, { e: 'tname' }>): Ty {
    if (e.member) return this.enumRef(this.m, e.name, e.member, e.span, e);
    if (e.name === 'Ok' || e.name === 'Err') {
      this.diags.add('C0201', e.span, `${e.name} needs a value: ${e.name}(…)`);
      return UNKNOWN;
    }
    if (this.m.schemas.has(e.name) || e.name === 'Error') {
      this.diags.add('C0201', e.span, `${e.name} is a type; build a value with ${e.name} { … }`);
      return UNKNOWN;
    }
    if (this.m.enums.has(e.name)) {
      this.diags.add('C0201', e.span, `${e.name} is an enum; name a case: ${e.name}.${this.m.enums.get(e.name)!.cases[0] ?? 'Case'}`);
      return UNKNOWN;
    }
    this.diags.add('C0101', e.span, `unknown type '${e.name}'`);
    return UNKNOWN;
  }

  private construct(e: Extract<Expr, { e: 'construct' }>): Ty {
    const ty = e.name === 'Error' ? ERROR_TY : this.m.schemas.get(e.name);
    if (!ty || ty.k !== 'record') {
      const hint = closest(e.name, ['Error', ...this.m.schemas.keys()]);
      this.diags.add('C0101', e.span, `unknown schema '${e.name}'${hint ? ` — did you mean ${hint}?` : ''}`);
      for (const f of e.fields) this.expr(f.value);
      return UNKNOWN;
    }
    return this.recordAgainst(e.fields, ty, e.span, true);
  }

  private recordAgainst(fields: { name: string; value: Expr; span: Span }[], ty: Extract<Ty, { k: 'record' }>, span: Span, named: boolean): Ty {
    const given = new Set<string>();
    for (const f of fields) {
      const ft = ty.fields.get(f.name);
      if (given.has(f.name)) this.diags.add('C0104', f.span, `field '${f.name}' appears twice`);
      given.add(f.name);
      if (!ft) {
        const hint = closest(f.name, ty.fields.keys());
        this.diags.add('C0106', f.span, `${show(ty)} has no field '${f.name}'${hint ? ` — did you mean ${hint}?` : ''}`,
          hint ? { fix: { op: 'replace_span', text: hint } } : {});
        this.expr(f.value);
        continue;
      }
      this.against(f.value, ft, `field '${f.name}'`);
    }
    const missing = [...ty.fields].filter(([n, t]) => !given.has(n) && t.k !== 'opt').map(([n]) => n);
    if (missing.length) {
      this.diags.add('C0218', span, `${named ? ty.name : 'this record'} is missing ${missing.map((m) => `'${m}'`).join(', ')}`);
    }
    return ty;
  }

  private field(e: Extract<Expr, { e: 'field' }>): Ty {
    // module.member
    if (e.obj.e === 'name' && !this.scope.lookup(e.obj.name)) {
      const mod = this.m.imports.get(e.obj.name);
      if (mod) return this.moduleMember(mod, e.name, e.span, e);
      if (e.obj.name in NAMESPACES) {
        this.diags.add('C0217', e.span, `${e.obj.name}.${e.name} is built in and can only be called`);
        return UNKNOWN;
      }
    }
    // module.Enum.Case
    if (e.obj.e === 'field' && e.obj.obj.e === 'name' && /^[A-Z]/.test(e.obj.name) && !this.scope.lookup(e.obj.obj.name)) {
      const mod = this.m.imports.get(e.obj.obj.name);
      if (mod) return this.enumRef(mod, e.obj.name, e.name, e.span, e);
    }
    const ot = this.expr(e.obj);
    if (ot.k === 'unknown') return UNKNOWN;
    if (ot.k === 'record') {
      const ft = ot.fields.get(e.name);
      if (ft) return ft;
      const hint = closest(e.name, ot.fields.keys());
      this.diags.add('C0106', e.span, `${show(ot)} has no field '${e.name}'${hint ? ` — did you mean ${hint}?` : ''}`,
        hint ? { fix: { op: 'replace_span', text: hint } } : {});
      return UNKNOWN;
    }
    if (ot.k === 'result') {
      this.diags.add('C0106', e.span, `a Result has no field '${e.name}'; take the value with ? or match first`);
      return UNKNOWN;
    }
    if (ot.k === 'opt') {
      this.diags.add('C0106', e.span, `this value may be none; check it first: if x != none { … }`);
      return UNKNOWN;
    }
    this.diags.add('C0106', e.span, `${show(ot)} has no field '${e.name}'`);
    return UNKNOWN;
  }

  private moduleMember(mod: ModuleInfo, name: string, span: Span, e: Expr): Ty {
    if (name.startsWith('_')) {
      this.diags.add('C0107', span, `'${name}' is private to module ${mod.path}`);
      return UNKNOWN;
    }
    const c = mod.consts.get(name);
    if (c) {
      this.ann.res.set(e, { r: 'global', mod, name, what: 'const' });
      this.constReads?.add(c.item);
      return c.ty;
    }
    const f = mod.fns.get(name);
    if (f) {
      this.ann.res.set(e, { r: 'global', mod, name, what: 'fn' });
      return { k: 'fn', params: f.params, ret: f.ret, effects: f.effects };
    }
    const hint = closest(name, [...mod.consts.keys(), ...mod.fns.keys()]);
    this.diags.add('C0102', span, `module ${mod.path} has no '${name}'${hint ? ` — did you mean ${hint}?` : ''}`,
      hint ? { fix: { op: 'replace_span', text: hint } } : {});
    return UNKNOWN;
  }

  binary(e: Extract<Expr, { e: 'binary' }>): Ty {
    const op = e.op;
    if (op === '&&' || op === '||') {
      if (containsTry(e.right)) {
        this.diags.add('C0207', e.right.span, `'?' cannot be used on the right of '${op}'; compute it first with let`);
      }
      for (const side of [e.left, e.right]) {
        const t = this.expr(side);
        if (t.k !== 'bool' && t.k !== 'unknown') this.diags.add('C0201', side.span, `'${op}' needs bools, not ${show(t)}`);
      }
      return BOOL;
    }
    const lt = this.expr(e.left);
    const rt = this.expr(e.right);
    if (lt.k === 'unknown' || rt.k === 'unknown') return ['==', '!=', '<', '<=', '>', '>='].includes(op) ? BOOL : UNKNOWN;
    const widenInts = () => {
      if (lt.k === 'int') this.ann.widen.add(e.left);
      if (rt.k === 'int') this.ann.widen.add(e.right);
    };
    const bad = (why = '') => {
      this.diags.add('C0201', e.span, `'${op}' does not work on ${show(lt)} and ${show(rt)}${why}`);
      return UNKNOWN;
    };
    switch (op) {
      case '+':
        if (lt.k === 'text' && rt.k === 'text') return TEXT;
        if (lt.k === 'list' && rt.k === 'list') return same(lt.el, rt.el) ? lt : bad();
        if (lt.k === 'text' || rt.k === 'text') return bad('; put values into text with "{name}"');
      // fallthrough
      case '-':
      case '*':
        if (!isNumeric(lt) || !isNumeric(rt)) return bad();
        if (lt.k === 'int' && rt.k === 'int') return INT;
        widenInts();
        return NUM;
      case '/':
        if (!isNumeric(lt) || !isNumeric(rt)) return bad();
        widenInts();
        return NUM;
      case '%':
        if (lt.k !== 'int' || rt.k !== 'int') return bad('; % works on int only');
        return INT;
      case '@':
        this.diags.add('C0901', e.span, "'@' (matrix multiply) arrives in Phase 3 of Cortex");
        return UNKNOWN;
      case '<': case '<=': case '>': case '>=':
        if (!isNumeric(lt) || !isNumeric(rt)) return bad('; only numbers can be ordered');
        if (lt.k !== rt.k) widenInts();
        return BOOL;
      case '==': case '!=': {
        if (lt.k === 'opt' || rt.k === 'opt') {
          if (lt.k === 'none' || rt.k === 'none') return BOOL;
          return bad('; compare an optional value with none first');
        }
        if (isNumeric(lt) && isNumeric(rt)) {
          if (lt.k !== rt.k) widenInts();
          return BOOL;
        }
        if (!isScalar(lt) || !isScalar(rt)) return bad('; only int, num, bool, text and enum values can be compared');
        if (!same(lt, rt)) return bad();
        return BOOL;
      }
    }
    return bad();
  }

  // ── calls ──────────────────────────────────────────────────────────────

  private call(e: Extract<Expr, { e: 'call' }>, want: Ty | undefined, stmtLevel: boolean): Ty {
    const c = e.callee;
    // Ok(x) / Err(e)
    if (c.e === 'tname' && !c.member && (c.name === 'Ok' || c.name === 'Err')) {
      this.ann.res.set(e, { r: 'ctor', name: c.name });
      if (e.args.length !== 1) {
        this.diags.add('C0202', e.span, `${c.name} takes 1 value, got ${e.args.length}`);
        e.args.forEach((a) => this.expr(a));
        return UNKNOWN;
      }
      if (c.name === 'Ok') {
        if (want && want.k === 'result') {
          this.against(e.args[0], want.ok);
          return want;
        }
        return result(this.expr(e.args[0]));
      }
      this.against(e.args[0], ERROR_TY, 'the error');
      if (want && want.k === 'result') return want;
      if (!want) this.diags.add('C0204', e.span, 'Err(…) needs a known Result type here; annotate the variable: let r: Result[int] = Err(…)');
      return result(UNKNOWN);
    }
    if (c.e === 'name' && !this.scope.lookup(c.name) && !this.m.fns.has(c.name) && !this.m.consts.has(c.name)) {
      if (BUILTINS.has(c.name)) return this.builtin(c.name, e, want, stmtLevel);
      if (LATER_BUILTINS.has(c.name)) {
        this.diags.add('C0901', c.span, `'${c.name}' arrives in Phase 2 of Cortex`);
        e.args.forEach((a) => this.expr(a));
        return UNKNOWN;
      }
    }
    if (c.e === 'field' && c.obj.e === 'name' && c.obj.name in NAMESPACES && !this.scope.lookup(c.obj.name) && !this.m.imports.has(c.obj.name)) {
      const full = `${c.obj.name}.${c.name}`;
      if (!NAMESPACES[c.obj.name].includes(c.name)) {
        const hint = closest(c.name, NAMESPACES[c.obj.name]);
        this.diags.add('C0102', c.span, `unknown function '${full}'${hint ? ` — did you mean ${c.obj.name}.${hint}?` : ''}`,
          hint ? { fix: { op: 'replace_span', text: hint } } : {});
        e.args.forEach((a) => this.expr(a));
        return UNKNOWN;
      }
      return this.builtin(full, e, want, stmtLevel);
    }
    // Result methods
    if (c.e === 'field' && ['is_ok', 'is_err', 'unwrap_or'].includes(c.name)) {
      const ot = this.expr(c.obj);
      if (ot.k === 'result') {
        const name = c.name as 'is_ok' | 'is_err' | 'unwrap_or';
        this.ann.res.set(e, { r: 'method', name });
        const n = name === 'unwrap_or' ? 1 : 0;
        if (e.args.length !== n) {
          this.diags.add('C0202', e.span, `${name} takes ${n} argument${n === 1 ? '' : 's'}, got ${e.args.length}`);
          e.args.forEach((a) => this.expr(a));
          return UNKNOWN;
        }
        if (name === 'unwrap_or') {
          this.against(e.args[0], ot.ok, 'the default');
          return ot.ok;
        }
        return BOOL;
      }
      if (ot.k !== 'unknown') this.diags.add('C0106', c.span, `${show(ot)} has no method '${c.name}'`);
      e.args.forEach((a) => this.expr(a));
      return UNKNOWN;
    }
    // User functions and function values.
    const ct = this.expr(c);
    if (ct.k === 'unknown') {
      e.args.forEach((a) => this.expr(a));
      return UNKNOWN;
    }
    if (ct.k !== 'fn') {
      this.diags.add('C0201', c.span, `${show(ct)} is not a function`);
      e.args.forEach((a) => this.expr(a));
      return UNKNOWN;
    }
    const res = this.ann.res.get(c);
    const direct = res?.r === 'global' && res.what === 'fn';
    this.ann.res.set(e, direct ? res! : { r: 'value' });
    if (e.args.length !== ct.params.length) {
      const sig = direct ? this.sigText(res!) : show(ct);
      this.diags.add('C0202', e.span, `expected ${ct.params.length} argument${ct.params.length === 1 ? '' : 's'}, got ${e.args.length}`,
        { expected: sig });
    }
    e.args.forEach((a, i) => (i < ct.params.length ? this.against(a, ct.params[i], `argument ${i + 1}`) : this.expr(a)));
    for (const eff of ct.effects) this.use(eff, e.span);
    return ct.ret;
  }

  private sigText(res: Extract<Res, { r: 'global' }>): string {
    const f = res.mod.fns.get(res.name)!;
    return `fn ${f.name}(${f.paramNames.map((n, i) => `${n}: ${show(f.params[i])}`).join(', ')}) -> ${show(f.ret)}`;
  }

  private builtin(name: string, e: Extract<Expr, { e: 'call' }>, want: Ty | undefined, stmtLevel: boolean): Ty {
    this.ann.res.set(e, { r: 'builtin', name });
    const args = e.args;
    const arity: Record<string, number> = {
      print: 1, len: 1, str: 1, to_int: 1, to_num: 1, div: 2, copy: 1, range: 1, min: 2, max: 2, abs: 1,
      keys: 1, values: 1, has: 2, append: 2, join: 2, split: 2, trim: 1, upper: 1, lower: 1, contains: 2,
      replace: 3, is_digits: 1, panic: 1, rand: 1, 'fs.read_text': 1, 'fs.write_text': 2, 'http.get': 1,
      code_at: 2, from_code: 1, slice: 3, index_of: 2, resize: 3, 'sys.args': 0, 'sys.cwd': 0, 'sys.err': 1, 'sys.set_exit': 1, 'sys.exec': 1, 'sys.run': 2,
    };
    if (args.length !== arity[name]) {
      this.diags.add('C0202', e.span, `${name} takes ${arity[name]} argument${arity[name] === 1 ? '' : 's'}, got ${args.length}`);
      args.forEach((a) => this.expr(a));
      return UNKNOWN;
    }
    const need = (a: Expr, ok: (t: Ty) => boolean, what: string): Ty => {
      const t = this.expr(a);
      if (t.k !== 'unknown' && !ok(t)) this.diags.add('C0201', a.span, `${name} needs ${what}, not ${show(t)}`, { expected: what });
      return t;
    };
    const scalarText = (t: Ty) => isScalar(t);
    switch (name) {
      case 'print':
        if (!stmtLevel) this.diags.add('C0219', e.span, 'print has no value; call it on its own line');
        need(args[0], scalarText, 'an int, num, bool, text or enum');
        this.use({ kind: 'io' }, e.span);
        return NONE;
      case 'panic':
        if (!stmtLevel) this.diags.add('C0219', e.span, 'panic stops the program; call it on its own line');
        this.against(args[0], TEXT);
        return NEVER;
      case 'len':
        need(args[0], (t) => t.k === 'text' || t.k === 'list' || t.k === 'map', 'a text, list or map');
        return INT;
      case 'str':
        need(args[0], scalarText, 'an int, num, bool, text or enum');
        return TEXT;
      case 'to_int':
        need(args[0], (t) => t.k === 'text' || t.k === 'num' || t.k === 'int', 'a text or num');
        return INT;
      case 'to_num':
        need(args[0], (t) => t.k === 'text' || t.k === 'int' || t.k === 'num', 'a text or int');
        return NUM;
      case 'div':
        this.against(args[0], INT);
        this.against(args[1], INT);
        return INT;
      case 'copy': {
        const t = need(args[0], (t) => t.k === 'list' || t.k === 'map' || t.k === 'record', 'a list, map or record');
        return t;
      }
      case 'range':
        this.against(args[0], INT);
        return list(INT);
      case 'min':
      case 'max': {
        const a = need(args[0], isNumeric, 'numbers');
        const b = need(args[1], isNumeric, 'numbers');
        if (a.k === 'int' && b.k === 'int') return INT;
        if (a.k === 'int') this.ann.widen.add(args[0]);
        if (b.k === 'int') this.ann.widen.add(args[1]);
        return NUM;
      }
      case 'abs': {
        const t = need(args[0], isNumeric, 'a number');
        return t.k === 'num' ? NUM : INT;
      }
      case 'keys':
        need(args[0], (t) => t.k === 'map', 'a map');
        return list(TEXT);
      case 'values': {
        const t = need(args[0], (t) => t.k === 'map', 'a map');
        return t.k === 'map' ? list(t.el) : UNKNOWN;
      }
      case 'has':
        need(args[0], (t) => t.k === 'map', 'a map');
        this.against(args[1], TEXT, 'the key');
        return BOOL;
      case 'append': {
        const t = this.expr(args[0], want && want.k === 'list' ? want : undefined);
        if (t.k !== 'list') {
          if (t.k !== 'unknown') this.diags.add('C0201', args[0].span, `append needs a list, not ${show(t)}`);
          this.expr(args[1]);
          return UNKNOWN;
        }
        this.against(args[1], t.el, 'the item');
        return t;
      }
      case 'join':
        this.against(args[0], list(TEXT));
        this.against(args[1], TEXT, 'the separator');
        return TEXT;
      case 'split':
        this.against(args[0], TEXT);
        this.against(args[1], TEXT, 'the separator');
        return list(TEXT);
      case 'trim': case 'upper': case 'lower':
        this.against(args[0], TEXT);
        return TEXT;
      case 'contains':
        this.against(args[0], TEXT);
        this.against(args[1], TEXT);
        return BOOL;
      case 'replace':
        args.forEach((a) => this.against(a, TEXT));
        return TEXT;
      case 'is_digits':
        this.against(args[0], TEXT);
        return BOOL;
      case 'code_at':
        this.against(args[0], TEXT);
        this.against(args[1], INT, 'the index');
        return INT;
      case 'from_code':
        this.against(args[0], INT);
        return TEXT;
      case 'slice':
        this.against(args[0], TEXT);
        this.against(args[1], INT, 'the start');
        this.against(args[2], INT, 'the end');
        return TEXT;
      case 'index_of':
        this.against(args[0], TEXT);
        this.against(args[1], TEXT);
        return INT;
      case 'resize': {
        const t = this.expr(args[0], want && want.k === 'list' ? want : undefined);
        this.against(args[1], INT, 'the size');
        if (t.k !== 'list') {
          if (t.k !== 'unknown') this.diags.add('C0201', args[0].span, `resize needs a list, not ${show(t)}`);
          this.expr(args[2]);
          return UNKNOWN;
        }
        this.against(args[2], t.el, 'the fill value');
        return t;
      }
      case 'sys.args':
        this.use({ kind: 'io' }, e.span);
        return list(TEXT);
      case 'sys.cwd':
        this.use({ kind: 'io' }, e.span);
        return TEXT;
      case 'sys.exec':
        this.against(args[0], TEXT, 'the command');
        this.use({ kind: 'proc' }, e.span);
        return result(TEXT);
      case 'sys.run':
        this.against(args[0], TEXT, 'the directory');
        this.against(args[1], TEXT, 'the program');
        this.use({ kind: 'proc' }, e.span);
        return INT;
      case 'sys.err':
      case 'sys.set_exit':
        if (!stmtLevel) this.diags.add('C0219', e.span, `${name} has no value; call it on its own line`);
        this.against(args[0], name === 'sys.err' ? TEXT : INT);
        this.use({ kind: 'io' }, e.span);
        return NONE;
      case 'rand':
        this.against(args[0], INT);
        this.use({ kind: 'random' }, e.span);
        return INT;
      case 'fs.read_text':
      case 'fs.write_text': {
        this.against(args[0], TEXT, 'the path');
        if (name === 'fs.write_text') this.against(args[1], TEXT, 'the text');
        const kind = name === 'fs.read_text' ? 'fs.read' : 'fs.write';
        const lit = literalText(args[0]);
        if (lit !== undefined) {
          const p = normalizePath(lit);
          if (p === null) {
            this.diags.add('C0304', args[0].span, `the path ${JSON.stringify(lit)} leaves the project; use a path inside it without '..'`);
          } else {
            this.use({ kind, arg: p }, e.span);
          }
        } else {
          this.use({ kind, dynamic: true }, e.span);
        }
        return name === 'fs.read_text' ? result(TEXT) : result(NONE);
      }
      case 'http.get': {
        this.against(args[0], TEXT, 'the URL');
        const lit = literalText(args[0]);
        const host = lit !== undefined ? hostOf(lit) : null;
        if (lit !== undefined && !host) this.diags.add('C0201', args[0].span, 'http.get needs an http:// or https:// URL');
        this.use(host ? { kind: 'net', arg: host } : { kind: 'net', dynamic: true }, e.span);
        return result(TEXT);
      }
    }
    return UNKNOWN;
  }
}

function literalText(e: Expr): string | undefined {
  if (e.e === 'text' && e.parts.every((p) => p.lit !== undefined)) return e.parts.map((p) => p.lit).join('');
  return undefined;
}

function containsTry(e: Expr): boolean {
  switch (e.e) {
    case 'try': return true;
    case 'binary': return containsTry(e.left) || containsTry(e.right);
    case 'unary': return containsTry(e.arg);
    case 'paren': return containsTry(e.inner);
    case 'call': return containsTry(e.callee) || e.args.some(containsTry);
    case 'field': return containsTry(e.obj);
    case 'index': return containsTry(e.obj) || containsTry(e.index);
    case 'list': return e.items.some(containsTry);
    case 'record': case 'construct': return e.fields.some((f) => containsTry(f.value));
    default: return false;
  }
}

export { hasUnknown, NUM as NUM_TY };
