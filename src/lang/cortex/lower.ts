// Lowering from checked Cortex to canonical sdev v2 (cortex-spec.md §14).
//
// The v2 seed VM types values by how they were made, not by declarations,
// so lowering leans on the checker's types:
//   • a `num` read from a parameter, list, map, record or call result is
//     wrapped in fneg(fneg(…)) so v2 treats it as a float;
//   • text equality goes through cx__text_eq (v2 `is` compares untyped
//     strings by identity);
//   • text `+` becomes concat(), int → num becomes i2f().
// Every name the lowering invents contains `__`, which Cortex names cannot.

import type { Block, Expr, Item, MatchArm, Stmt } from './ast';
import type { Annotations, ModuleInfo, Res } from './checker';
import type { TextPart } from './lexer';
import { NUM, type Effect, type Ty } from './types';

/** v2 keywords and built-in names a Cortex name must not land on. */
const RESERVED = new Set([
  'set', 'to', 'with', 'return', 'if', 'else', 'while', 'for', 'each', 'in', 'break', 'continue', 'end',
  'and', 'or', 'not', 'is', 'true', 'false', 'nothing', 'say', 'print', 'use', 'ref', 'call', 'make',
  'capture', 'kind', 'new', 'extends', 'super', 'attempt', 'rescue', 'throw', 'self', 'this', 'length',
  'len', 'concat', 'ord', 'chr', 'str', 'text', 'mklist', 'keys', 'values', 'has', 'i2f', 'f2i', 'fneg',
  'fabs', 'fsqrt', 'fsin', 'fcos', 'ftan', 'fexp', 'flog', 'fpow', 'read_file', 'write_file', 'http_get',
  'fbyte', 'upper', 'lower', 'trim', 'substr', 'find', 'contains', 'split', 'join', 'replace', 'int',
  'abs', 'min', 'max', 'range', 'sum', 'random', 'fceil', 'ffloor', 'fround', 'num', 'float', 'list',
  'tome', 'bool', 'string', 'type', 'input', 'exit', 'assert', 'push', 'pop', 'main__r', 'yes', 'no',
  'ask', 'more', 'less', 'match', 'than', 'yep', 'nope',
]);

// ── prelude ──────────────────────────────────────────────────────────────

export const PRELUDE: Record<string, { deps: string[]; src: string }> = {
  cx__text_eq: { deps: [], src: `to cx__text_eq with a b
  set n to length(a)
  if not (n is length(b))
    return false
  end
  set i to 0
  while i < n
    if not (ord(a, i) is ord(b, i))
      return false
    end
    set i to i + 1
  end
  return true
end` },
  cx__slice: { deps: [], src: `to cx__slice with s a b
  return substr(s, a, b - a)
end` },
  cx__bool_str: { deps: [], src: `to cx__bool_str with b
  if b
    return "true"
  end
  return "false"
end` },
  cx__num_str: { deps: [], src: `to cx__num_str with x0
  set x to fneg(fneg(x0))
  set neg to false
  if x < 0.0
    set neg to true
    set x to fneg(x)
  end
  set scaled to fround(x * 1000000.0)
  set ip to ffloor(scaled / 1000000.0)
  set fp to f2i(scaled - ip * 1000000.0)
  set s to str(f2i(ip))
  set out to concat(s, ".0")
  if fp > 0
    set ds to str(fp)
    while length(ds) < 6
      set ds to concat("0", ds)
    end
    set n to length(ds)
    while substr(ds, n - 1, 1) is "0"
      set n to n - 1
    end
    set out to concat(concat(s, "."), substr(ds, 0, n))
  end
  if neg
    set out to concat("-", out)
  end
  return out
end` },
  cx__append: { deps: [], src: `to cx__append with xs item
  set n to length(xs)
  set out to mklist(n + 1)
  set i to 0
  while i < n
    set out[i] to xs[i]
    set i to i + 1
  end
  set out[n] to item
  return out
end` },
  cx__list_concat: { deps: [], src: `to cx__list_concat with a b
  set na to length(a)
  set nb to length(b)
  set out to mklist(na + nb)
  set i to 0
  while i < na
    set out[i] to a[i]
    set i to i + 1
  end
  set j to 0
  while j < nb
    set out[na + j] to b[j]
    set j to j + 1
  end
  return out
end` },
  cx__list_copy: { deps: [], src: `to cx__list_copy with xs
  set n to length(xs)
  set out to mklist(n)
  set i to 0
  while i < n
    set out[i] to xs[i]
    set i to i + 1
  end
  return out
end` },
  cx__tome_copy: { deps: [], src: `to cx__tome_copy with t
  set out to {}
  for each k in keys(t)
    set out[k] to t[k]
  end
  return out
end` },
  cx__unwrap_or: { deps: [], src: `to cx__unwrap_or with r d
  if r["ok"]
    return r["value"]
  end
  return d
end` },
  cx__is_digits: { deps: [], src: `to cx__is_digits with s0
  set s to concat(s0, "")
  set n to length(s)
  if n is 0
    return false
  end
  set i to 0
  while i < n
    set c to ord(s, i)
    if c < 48 or c > 57
      return false
    end
    set i to i + 1
  end
  return true
end` },
  cx__fmin: { deps: [], src: `to cx__fmin with a0 b0
  set a to fneg(fneg(a0))
  set b to fneg(fneg(b0))
  if a < b
    return a
  end
  return b
end` },
  cx__fmax: { deps: [], src: `to cx__fmax with a0 b0
  set a to fneg(fneg(a0))
  set b to fneg(fneg(b0))
  if a > b
    return a
  end
  return b
end` },
  cx__err: { deps: [], src: `to cx__err with code message
  return { "ok": false, "error": { "code": code, "message": message } }
end` },
  cx__starts: { deps: [], src: `to cx__starts with s0 pre0
  set s to concat(s0, "")
  set pre to concat(pre0, "")
  if length(pre) > length(s)
    return false
  end
  return substr(s, 0, length(pre)) is pre
end` },
  cx__path_ok: { deps: ['cx__starts', 'cx__text_eq'], src: `to cx__path_ok with p0 dirs
  set p to concat(p0, "")
  for each d in dirs
    if cx__text_eq(d, "*")
      return true
    end
  end
  while cx__starts(p, "./")
    set p to substr(p, 2, length(p) - 2)
  end
  if find(p, "..") >= 0 or find(p, ":") >= 0 or find(p, "\\\\") >= 0 or cx__starts(p, "/")
    return false
  end
  for each d in dirs
    if cx__text_eq(d, ".") or cx__text_eq(p, d) or cx__starts(p, concat(d, "/"))
      return true
    end
  end
  return false
end` },
  cx__fs_read: { deps: ['cx__path_ok', 'cx__err'], src: `to cx__fs_read with p dirs
  if not cx__path_ok(p, dirs)
    return cx__err("E_EFFECT", concat("reading outside the granted folders: ", p))
  end
  set s to read_file(p)
  if length(s) is 0
    return cx__err("E_IO", concat("missing or empty file: ", p))
  end
  return { "ok": true, "value": s }
end` },
  cx__fs_write: { deps: ['cx__path_ok', 'cx__err'], src: `to cx__fs_write with p body dirs
  if not cx__path_ok(p, dirs)
    return cx__err("E_EFFECT", concat("writing outside the granted folders: ", p))
  end
  set r to write_file(p, body)
  if r is 0
    return { "ok": true, "value": nothing }
  end
  return cx__err("E_IO", concat("could not write: ", p))
end` },
  cx__http_get: { deps: ['cx__starts', 'cx__text_eq', 'cx__err'], src: `to cx__http_get with url0 hosts
  set url to concat(url0, "")
  set rest to url
  if cx__starts(url, "https://")
    set rest to substr(url, 8, length(url) - 8)
  else if cx__starts(url, "http://")
    set rest to substr(url, 7, length(url) - 7)
  else
    return cx__err("E_NET", concat("not an http(s) URL: ", url))
  end
  set host to lower(split(split(split(rest, "/")[0], ":")[0], "?")[0])
  set allowed to false
  for each h in hosts
    if cx__text_eq(h, "") or cx__text_eq(h, host)
      set allowed to true
    end
  end
  if not allowed
    return cx__err("E_EFFECT", concat("network access to a host that is not granted: ", host))
  end
  set body to http_get(url)
  if length(body) is 0
    return cx__err("E_NET", concat("no response from ", url))
  end
  return { "ok": true, "value": body }
end` },
  cx__resize: { deps: [], src: `to cx__resize with xs n fill
  set out to mklist(n)
  set m to length(xs)
  set i to 0
  while i < n
    if i < m
      set out[i] to xs[i]
    else
      set out[i] to fill
    end
    set i to i + 1
  end
  return out
end` },
  cx__args: { deps: [], src: `to cx__args
  set parts to split(read_file("sdev:args"), "\\n")
  set n to 0
  for each p in parts
    if length(p) > 0
      set n to n + 1
    end
  end
  set out to mklist(n)
  set i to 0
  for each p in parts
    if length(p) > 0
      set out[i] to p
      set i to i + 1
    end
  end
  return out
end` },
  cx__exec: { deps: ['cx__err'], src: `to cx__exec with cmd
  set r to read_file(concat("sdev:exec:", cmd))
  set nl to find(r, "\\n")
  if nl < 0
    return cx__err("E_PROC", concat("could not run: ", cmd))
  end
  set code to int(substr(r, 0, nl))
  set out to substr(r, nl + 1, length(r) - nl - 1)
  if code is 0
    return { "ok": true, "value": out }
  end
  return cx__err("E_PROC", out)
end` },
  cx__todo: { deps: [], src: `to cx__todo with what
  throw concat("a todo hole was reached: ", what)
end` },
};

// ── output ───────────────────────────────────────────────────────────────

interface Lowered {
  pre: string[];
  code: string;
}

class Out {
  readonly lines: string[] = [];
  constructor(private indent = 0) {}
  line(s: string): void {
    this.lines.push('  '.repeat(this.indent) + s);
  }
  lines_(ls: string[]): void {
    for (const l of ls) this.line(l);
  }
  in(): void {
    this.indent++;
  }
  out(): void {
    this.indent--;
  }
}

function v2String(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '') + '"';
}

/** A number literal's source text as a plain v2 decimal (no exponent),
 *  computed on the digits so it is exact and the same in every host. */
export function numLiteral(raw: string): string {
  const s = raw.replace(/_/g, '').toLowerCase();
  const ePos = s.indexOf('e');
  const mant = ePos < 0 ? s : s.slice(0, ePos);
  const exp = ePos < 0 ? 0 : Number(s.slice(ePos + 1));
  const dot = mant.indexOf('.');
  const ip = dot < 0 ? mant : mant.slice(0, dot);
  const fp = dot < 0 ? '' : mant.slice(dot + 1);
  const digits = ip + fp;
  const point = ip.length + exp;
  let whole: string;
  let frac: string;
  if (point <= 0) {
    whole = '0';
    frac = '0'.repeat(-point) + digits;
  } else if (point >= digits.length) {
    whole = digits + '0'.repeat(point - digits.length);
    frac = '';
  } else {
    whole = digits.slice(0, point);
    frac = digits.slice(point);
  }
  whole = whole.replace(/^0+(?=\d)/, '');
  frac = frac.replace(/0+$/, '');
  return `${whole}.${frac === '' ? '0' : frac}`;
}

// ── the lowerer ──────────────────────────────────────────────────────────

export interface LowerInput {
  modules: ModuleInfo[]; // dependency order; entry last
  entry: ModuleInfo;
  ann: Annotations;
  sourceName: string;
}

export function lowerProgram(input: LowerInput): string {
  return new Lowerer(input).run();
}

class Lowerer {
  private needed = new Set<string>();
  private globalNames = new Set<string>();
  private locals = new Map<number, string>();
  private usedLocal = new Set<string>();
  private tmp = 0;
  private readDirs: string[] = [];
  private writeDirs: string[] = [];
  private netHosts: string[] = [];
  private ann: Annotations;

  constructor(private input: LowerInput) {
    this.ann = input.ann;
    for (const m of input.modules) {
      for (const n of [...m.fns.keys(), ...m.consts.keys()]) this.globalNames.add(this.globalName(m, n));
    }
  }

  private need(h: string): string {
    if (!this.needed.has(h)) {
      this.needed.add(h);
      for (const d of PRELUDE[h].deps) this.need(d);
    }
    return h;
  }

  globalName(m: ModuleInfo, name: string): string {
    const n = m.prefix + name;
    return RESERVED.has(n) ? `${n}__u` : n;
  }

  private local(id: number): string {
    const have = this.locals.get(id);
    if (have) return have;
    const base = this.ann.bindName.get(id)!;
    let n = RESERVED.has(base) ? `${base}__u` : base;
    let k = 2;
    while (this.usedLocal.has(n) || this.globalNames.has(n)) n = `${base}__${k++}`;
    this.usedLocal.add(n);
    this.locals.set(id, n);
    return n;
  }

  private temp(kind = 'q'): string {
    return `${kind}__${++this.tmp}`;
  }

  private ty(e: Expr): Ty {
    return this.ann.type.get(e) ?? { k: 'unknown' };
  }

  run(): string {
    const fnOut = new Out();
    const topOut = new Out();
    const { modules, entry } = this.input;

    for (const m of modules) {
      for (const item of m.ast.items) {
        if (item.i === 'fn') this.fn(m, item, fnOut);
      }
    }

    // Consts, in dependency order.
    const consts: { m: ModuleInfo; item: Extract<Item, { i: 'const' }> }[] = [];
    for (const m of modules) for (const item of m.ast.items) if (item.i === 'const') consts.push({ m, item });
    const done = new Set<object>();
    const visit = (c: { m: ModuleInfo; item: Extract<Item, { i: 'const' }> }, stack: Set<object>) => {
      if (done.has(c.item) || stack.has(c.item)) return;
      stack.add(c.item);
      for (const dep of this.ann.constDeps.get(c.item) ?? []) {
        const d = consts.find((x) => x.item === dep);
        if (d) visit(d, stack);
      }
      done.add(c.item);
      this.resetFn();
      const v = this.expr(c.item.value);
      topOut.lines_(v.pre);
      topOut.line(`set ${this.globalName(c.m, c.item.name)} to ${v.code}`);
    };
    for (const c of consts) visit(c, new Set());

    // Entry point.
    const main = entry.fns.get('main');
    if (main) {
      const name = this.globalName(entry, 'main');
      if (main.ret.k === 'result') {
        topOut.line(`set main__r to ${name}()`);
        topOut.line('if not main__r["ok"]');
        topOut.line('  set main__e to main__r["error"]');
        topOut.line('  write_file("sdev:exit:1", "")');
        topOut.line('  throw concat(concat(concat("error ", main__e["code"]), ": "), main__e["message"])');
        topOut.line('end');
      } else {
        topOut.line(`${name}()`);
      }
    }

    const prelude = Object.keys(PRELUDE).filter((h) => this.needed.has(h)).map((h) => PRELUDE[h].src);
    const parts = [
      '#!sdev v2',
      `# Generated from ${this.input.sourceName} by the sdev Cortex compiler. Do not edit.`,
      '',
      ...prelude.flatMap((p) => [p, '']),
      ...fnOut.lines,
      ...(topOut.lines.length ? ['', ...topOut.lines] : []),
    ];
    return parts.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '') + '\n';
  }

  private resetFn(): void {
    this.locals.clear();
    this.usedLocal.clear();
  }

  private fn(m: ModuleInfo, item: Extract<Item, { i: 'fn' }>, out: Out): void {
    this.resetFn();
    const effects: Effect[] = this.ann.fnEffects.get(item) ?? [];
    this.readDirs = effects.filter((e) => e.kind.startsWith('fs.')).map((e) => e.arg ?? '.');
    this.writeDirs = effects.filter((e) => e.kind === 'fs.write').map((e) => e.arg ?? '.');
    this.netHosts = effects.filter((e) => e.kind === 'net').map((e) => e.arg ?? '');
    const params = item.params.map((p) => this.local(this.ann.bind.get(p)!));
    out.line(`to ${this.globalName(m, item.name)}${params.length ? ' with ' + params.join(' ') : ''}`);
    out.in();
    this.block(item.body, out);
    out.out();
    out.line('end');
    out.line('');
  }

  // ── statements ─────────────────────────────────────────────────────────

  private block(b: Block, out: Out): void {
    for (const s of b.stmts) this.stmt(s, out);
  }

  private stmt(s: Stmt, out: Out): void {
    switch (s.s) {
      case 'let':
      case 'var': {
        const v = this.expr(s.value);
        out.lines_(v.pre);
        out.line(`set ${this.local(this.ann.bind.get(s)!)} to ${v.code}`);
        return;
      }
      case 'assign':
        return this.assign(s, out);
      case 'if':
        return this.ifStmt(s.branches, s.els, out, false);
      case 'for':
        return this.forStmt(s, out);
      case 'while': {
        const c = this.expr(s.cond);
        if (c.pre.length === 0) {
          out.line(`while ${c.code}`);
          out.in();
        } else {
          out.line('while true');
          out.in();
          out.lines_(c.pre);
          out.line(`if not ${c.code}`);
          out.line('  break');
          out.line('end');
        }
        this.block(s.body, out);
        out.out();
        out.line('end');
        return;
      }
      case 'match':
        return this.match(s, out);
      case 'return': {
        if (!s.value) {
          out.line('return');
          return;
        }
        const v = this.expr(s.value);
        out.lines_(v.pre);
        out.line(`return ${v.code}`);
        return;
      }
      case 'break':
      case 'continue':
        out.line(s.s);
        return;
      case 'expr':
        return this.exprStmt(s.expr, out);
      default:
        throw new Error(`cannot lower '${s.s}' in Phase 1`);
    }
  }

  private exprStmt(e: Expr, out: Out): void {
    if (e.e === 'call') {
      const res = this.ann.res.get(e);
      if (res?.r === 'builtin' && res.name === 'print') {
        const v = this.expr(e.args[0]);
        out.lines_(v.pre);
        const t = this.ty(e.args[0]);
        // v2 prints an untyped text by its address; concat() gives it a text type.
        const typed = (t.k === 'text' || t.k === 'enum') && !/^"/.test(v.code) ? `concat(${v.code}, "")` : this.toText(v.code, t);
        out.line(`say ${typed}`);
        return;
      }
      if (res?.r === 'builtin' && (res.name === 'sys.err' || res.name === 'sys.set_exit')) {
        const v = this.expr(e.args[0]);
        out.lines_(v.pre);
        out.line(res.name === 'sys.err'
          ? `write_file("sdev:err", ${v.code})`
          : `write_file(concat("sdev:exit:", str(${v.code})), "")`);
        return;
      }
      if (res?.r === 'builtin' && res.name === 'panic') {
        const v = this.expr(e.args[0]);
        out.lines_(v.pre);
        out.line(`throw ${v.code}`);
        return;
      }
      const v = this.expr(e);
      out.lines_(v.pre);
      out.line(v.code);
      return;
    }
    if (e.e === 'try') {
      const v = this.expr(e);
      out.lines_(v.pre);
      return;
    }
    const v = this.expr(e);
    out.lines_(v.pre);
  }

  private assign(s: Extract<Stmt, { s: 'assign' }>, out: Out): void {
    const valueExpr = this.ann.desugar.get(s) ?? s.value;
    const v = this.expr(valueExpr);
    out.lines_(v.pre);
    const t = s.target;
    if (t.e === 'name') {
      out.line(`set ${this.nameCode(t)} to ${v.code}`);
      return;
    }
    const objExpr = t.e === 'field' ? t.obj : (t as Extract<Expr, { e: 'index' }>).obj;
    const o = this.expr(objExpr);
    out.lines_(o.pre);
    let base = o.code;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(base)) {
      const tv = this.temp('t');
      out.line(`set ${tv} to ${base}`);
      base = tv;
    }
    if (t.e === 'field') {
      out.line(`set ${base}[${v2String(t.name)}] to ${v.code}`);
    } else {
      const ix = this.expr((t as Extract<Expr, { e: 'index' }>).index);
      out.lines_(ix.pre);
      out.line(`set ${base}[${ix.code}] to ${v.code}`);
    }
  }

  private ifStmt(branches: { cond: Expr; body: Block }[], els: Block | undefined, out: Out, nested: boolean): void {
    void nested;
    const [first, ...rest] = branches;
    const c = this.expr(first.cond);
    out.lines_(c.pre);
    out.line(`if ${c.code}`);
    out.in();
    this.block(first.body, out);
    out.out();
    let i = 0;
    for (; i < rest.length; i++) {
      const rc = this.expr(rest[i].cond);
      if (rc.pre.length) {
        // The condition needs statements first: continue in a nested if.
        out.line('else');
        out.in();
        this.ifStmt(rest.slice(i), els, out, true);
        out.out();
        out.line('end');
        return;
      }
      out.line(`else if ${rc.code}`);
      out.in();
      this.block(rest[i].body, out);
      out.out();
    }
    if (els) {
      out.line('else');
      out.in();
      this.block(els, out);
      out.out();
    }
    out.line('end');
  }

  private forStmt(s: Extract<Stmt, { s: 'for' }>, out: Out): void {
    const v = this.local(this.ann.bind.get(s)!);
    if (s.iter.e === 'range') {
      const lo = this.expr(s.iter.lo);
      const hi = this.expr(s.iter.hi);
      out.lines_(lo.pre);
      out.lines_(hi.pre);
      const end = this.temp('end');
      out.line(`set ${v} to ${lo.code} - 1`);
      out.line(`set ${end} to ${hi.code}`);
      out.line(`while ${v} < ${end}`);
      out.in();
      out.line(`set ${v} to ${v} + 1`);
      this.block(s.body, out);
      out.out();
      out.line('end');
      return;
    }
    const it = this.expr(s.iter);
    out.lines_(it.pre);
    const t = this.ty(s.iter);
    out.line(`for each ${v} in ${t.k === 'map' ? `keys(${it.code})` : it.code}`);
    out.in();
    this.block(s.body, out);
    out.out();
    out.line('end');
  }

  private match(s: Extract<Stmt, { s: 'match' }>, out: Out): void {
    const subj = this.expr(s.subject);
    out.lines_(subj.pre);
    const m = this.temp('m');
    out.line(`set ${m} to ${subj.code}`);
    const st = this.ty(s.subject);
    let first = true;
    let closed = false;
    for (const arm of s.arms) {
      const cond = this.patternCond(arm, m, st);
      if (cond === null) {
        if (first) {
          this.armBody(arm, m, st, out);
          closed = true;
        } else {
          out.line('else');
          out.in();
          this.armBody(arm, m, st, out);
          out.out();
        }
        break;
      }
      out.line(`${first ? 'if' : 'else if'} ${cond}`);
      out.in();
      this.armBody(arm, m, st, out);
      out.out();
      first = false;
    }
    if (!closed && !first) out.line('end');
  }

  private patternCond(arm: MatchArm, m: string, st: Ty): string | null {
    const p = arm.pattern;
    switch (p.p) {
      case 'ok': return `${m}["ok"]`;
      case 'err': return `not ${m}["ok"]`;
      case 'none': return `${m} is nothing`;
      case 'wild': return null;
      case 'case': {
        const r = this.ann.res.get(p) as Extract<Res, { r: 'enum' }> | undefined;
        const val = r ? `${r.name}.${r.member}` : `${p.type}.${p.member}`;
        return `${this.need('cx__text_eq')}(${m}, ${v2String(val)})`;
      }
      case 'lit': {
        const v = this.expr(p.value);
        if (st.k === 'text') return `${this.need('cx__text_eq')}(${m}, ${v.code})`;
        const subj = st.k === 'num' ? `fneg(fneg(${m}))` : m;
        return `${subj} is ${v.code}`;
      }
    }
  }

  private armBody(arm: MatchArm, m: string, st: Ty, out: Out): void {
    const id = this.ann.bind.get(arm);
    if (id !== undefined) {
      const name = this.local(id);
      if (arm.pattern.p === 'ok') {
        const okTy = st.k === 'result' ? st.ok : undefined;
        out.line(`set ${name} to ${okTy?.k === 'num' ? `fneg(fneg(${m}["value"]))` : `${m}["value"]`}`);
      } else {
        out.line(`set ${name} to ${m}["error"]`);
      }
    }
    if (arm.isBlock) this.block(arm.body as Block, out);
    else this.exprStmt(arm.body as Expr, out);
  }

  // ── expressions ────────────────────────────────────────────────────────

  private isTrivial(e: Expr): boolean {
    return e.e === 'int' || e.e === 'num' || e.e === 'bool' || e.e === 'none' || e.e === 'name' ||
      (e.e === 'text' && e.parts.every((p) => p.lit !== undefined)) || e.e === 'tname';
  }

  /** Lower several expressions that run left to right, hoisting earlier
   *  ones when a later one needs statements first (keeps the order). */
  private seq(es: Expr[]): { pre: string[]; codes: string[] } {
    const outs = es.map((e) => this.expr(e));
    let lastPre = -1;
    outs.forEach((o, i) => o.pre.length && (lastPre = i));
    const pre: string[] = [];
    const codes: string[] = [];
    outs.forEach((o, i) => {
      pre.push(...o.pre);
      if (i < lastPre && !this.isTrivial(es[i])) {
        const t = this.temp();
        pre.push(`set ${t} to ${o.code}`);
        codes.push(t);
      } else codes.push(o.code);
    });
    return { pre, codes };
  }

  expr(e: Expr): Lowered {
    const r = this.exprInner(e);
    const t = this.ty(e);
    let code = r.code;
    // Values whose float-ness v2 cannot see are re-typed as floats.
    if (t.k === 'num' && ['name', 'field', 'index', 'call', 'try'].includes(e.e)) code = `fneg(fneg(${code}))`;
    if (this.ann.widen.has(e)) code = e.e === 'int' ? numLiteral(e.raw) : `i2f(${code})`;
    return { pre: r.pre, code };
  }

  private nameCode(e: Expr): string {
    const res = this.ann.res.get(e);
    if (!res) throw new Error(`unresolved name at ${e.span.line}:${e.span.col}`);
    if (res.r === 'local') return this.local(res.id);
    if (res.r === 'global') return this.globalName(res.mod, res.name);
    throw new Error('not a name');
  }

  private toText(code: string, t: Ty): string {
    switch (t.k) {
      case 'int': return `str(${code})`;
      case 'num': return `${this.need('cx__num_str')}(${code})`;
      case 'bool': return `${this.need('cx__bool_str')}(${code})`;
      default: return code;
    }
  }

  private textCode(parts: TextPart[]): string {
    const pieces: string[] = [];
    for (const p of parts) {
      if (p.lit !== undefined) {
        if (p.lit !== '' || parts.length === 1) pieces.push(v2String(p.lit));
        continue;
      }
      const info = this.ann.parts.get(p)!;
      let code: string;
      if (info.res.r === 'local') code = this.local(info.res.id);
      else if (info.res.r === 'global') code = this.globalName(info.res.mod, info.res.name);
      else code = 'nothing';
      for (const f of info.fields) code = `${code}[${v2String(f)}]`;
      pieces.push(this.toText(code, info.ty));
    }
    if (pieces.length === 0) return '""';
    return pieces.reduce((a, b) => `concat(${a}, ${b})`);
  }

  private recordCode(fields: { name: string; value: Expr }[], ty: Ty): Lowered {
    const s = this.seq(fields.map((f) => f.value));
    const entries = fields.map((f, i) => `${v2String(f.name)}: ${s.codes[i]}`);
    if (ty.k === 'record') {
      for (const [n, ft] of ty.fields) {
        if (ft.k === 'opt' && !fields.some((f) => f.name === n)) entries.push(`${v2String(n)}: nothing`);
      }
    }
    return { pre: s.pre, code: entries.length ? `{ ${entries.join(', ')} }` : '{}' };
  }

  private exprInner(e: Expr): Lowered {
    const plain = (code: string): Lowered => ({ pre: [], code });
    switch (e.e) {
      // The digits as written (no float round trip, so large values stay exact).
      case 'int': return plain(e.raw.replace(/_/g, '').replace(/^0+(?=\d)/, ''));
      case 'num': return plain(numLiteral(e.raw));
      case 'text': return plain(this.textCode(e.parts));
      case 'bool': return plain(e.value ? 'true' : 'false');
      case 'none': return plain('nothing');
      case 'name': {
        const res = this.ann.res.get(e);
        if (res?.r === 'global' && res.what === 'fn') return plain(`ref ${this.globalName(res.mod, res.name)}`);
        return plain(this.nameCode(e));
      }
      case 'tname': {
        const r = this.ann.res.get(e) as Extract<Res, { r: 'enum' }>;
        return plain(v2String(`${r.name}.${r.member}`));
      }
      case 'construct':
      case 'record':
        return this.recordCode(e.fields, this.ty(e));
      case 'list': {
        const s = this.seq(e.items);
        return { pre: s.pre, code: `[${s.codes.join(', ')}]` };
      }
      case 'paren': {
        const v = this.expr(e.inner);
        return { pre: v.pre, code: `(${v.code})` };
      }
      case 'unary': {
        const v = this.expr(e.arg);
        if (e.op === '!') return { pre: v.pre, code: `(not ${v.code})` };
        return { pre: v.pre, code: this.ty(e).k === 'num' ? `fneg(${v.code})` : `(0 - ${v.code})` };
      }
      case 'binary': return this.binary(e);
      case 'call': return this.call(e);
      case 'field': {
        const res = this.ann.res.get(e);
        if (res?.r === 'global') {
          return plain(res.what === 'fn' ? `ref ${this.globalName(res.mod, res.name)}` : this.globalName(res.mod, res.name));
        }
        if (res?.r === 'enum') return plain(v2String(`${res.name}.${res.member}`));
        const o = this.expr(e.obj);
        return { pre: o.pre, code: `${o.code}[${v2String(e.name)}]` };
      }
      case 'index': {
        const s = this.seq([e.obj, e.index]);
        return { pre: s.pre, code: `${s.codes[0]}[${s.codes[1]}]` };
      }
      case 'try': {
        const v = this.expr(e.arg);
        const q = this.temp();
        return {
          pre: [...v.pre, `set ${q} to ${v.code}`, `if not ${q}["ok"]`, `  return ${q}`, 'end'],
          code: `${q}["value"]`,
        };
      }
      case 'todo':
        return plain(`${this.need('cx__todo')}(${v2String(this.ann.type.get(e) ? showTy(this.ty(e)) : 'value')})`);
      default:
        throw new Error(`cannot lower '${e.e}' in Phase 1`);
    }
  }

  private binary(e: Extract<Expr, { e: 'binary' }>): Lowered {
    const s = this.seq([e.left, e.right]);
    const [l, r] = s.codes;
    const lt = this.ty(e.left);
    const rt = this.ty(e.right);
    const wrap = (code: string): Lowered => ({ pre: s.pre, code });
    switch (e.op) {
      case '&&': return wrap(`(${l} and ${r})`);
      case '||': return wrap(`(${l} or ${r})`);
      case '+':
        if (lt.k === 'text') return wrap(`concat(${l}, ${r})`);
        if (lt.k === 'list') return wrap(`${this.need('cx__list_concat')}(${l}, ${r})`);
        return wrap(`(${l} + ${r})`);
      case '==':
      case '!=': {
        let c: string;
        if (lt.k === 'none' || rt.k === 'none') c = `(${lt.k === 'none' ? r : l} is nothing)`;
        else if (lt.k === 'text' || lt.k === 'enum') c = `${this.need('cx__text_eq')}(${l}, ${r})`;
        else c = `(${l} is ${r})`;
        return wrap(e.op === '==' ? c : `(not ${c})`);
      }
      default:
        return wrap(`(${l} ${e.op} ${r})`);
    }
  }

  private call(e: Extract<Expr, { e: 'call' }>): Lowered {
    const res = this.ann.res.get(e);
    if (!res) throw new Error(`unresolved call at ${e.span.line}:${e.span.col}`);
    switch (res.r) {
      case 'ctor': {
        const v = this.expr(e.args[0]);
        return res.name === 'Ok'
          ? { pre: v.pre, code: `{ "ok": true, "value": ${v.code} }` }
          : { pre: v.pre, code: `{ "ok": false, "error": ${v.code} }` };
      }
      case 'method': {
        const callee = e.callee as Extract<Expr, { e: 'field' }>;
        const s = this.seq([callee.obj, ...e.args]);
        const o = s.codes[0];
        if (res.name === 'is_ok') return { pre: s.pre, code: `${o}["ok"]` };
        if (res.name === 'is_err') return { pre: s.pre, code: `(not ${o}["ok"])` };
        return { pre: s.pre, code: `${this.need('cx__unwrap_or')}(${o}, ${s.codes[1]})` };
      }
      case 'global': {
        const s = this.seq(e.args);
        return { pre: s.pre, code: `${this.globalName(res.mod, res.name)}(${s.codes.join(', ')})` };
      }
      case 'value': {
        const s = this.seq([e.callee, ...e.args]);
        let pre = s.pre;
        let target = s.codes[0];
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(target)) {
          const t = this.temp('f');
          pre = [...pre, `set ${t} to ${target}`];
          target = t;
        }
        return { pre, code: `call ${target}(${s.codes.slice(1).join(', ')})` };
      }
      case 'builtin':
        return this.builtin(res.name, e);
      default:
        throw new Error('bad call');
    }
  }

  private builtin(name: string, e: Extract<Expr, { e: 'call' }>): Lowered {
    const s = this.seq(e.args);
    const a = s.codes;
    const at = e.args.map((x) => this.ty(x));
    const out = (code: string): Lowered => ({ pre: s.pre, code });
    const list = (xs: string[]) => `[${xs.map(v2String).join(', ')}]`;
    switch (name) {
      case 'len': return out(at[0].k === 'map' ? `length(keys(${a[0]}))` : `length(${a[0]})`);
      case 'str': return out(this.toText(a[0], at[0]));
      case 'to_int': return out(at[0].k === 'text' ? `int(${a[0]})` : at[0].k === 'num' ? `f2i(${a[0]})` : a[0]);
      case 'to_num': return out(at[0].k === 'text' ? `num(${a[0]})` : at[0].k === 'int' ? `i2f(${a[0]})` : a[0]);
      case 'div': return out(`(${a[0]} / ${a[1]})`);
      case 'copy': return out(at[0].k === 'list' ? `${this.need('cx__list_copy')}(${a[0]})` : `${this.need('cx__tome_copy')}(${a[0]})`);
      case 'range': return out(`range(${a[0]})`);
      case 'min':
      case 'max': {
        const isNum = this.ty(e).k === 'num';
        if (!isNum) return out(`${name}(${a[0]}, ${a[1]})`);
        return out(`${this.need(name === 'min' ? 'cx__fmin' : 'cx__fmax')}(${a[0]}, ${a[1]})`);
      }
      case 'abs': return out(at[0].k === 'num' ? `fabs(${a[0]})` : `abs(${a[0]})`);
      case 'keys': return out(`keys(${a[0]})`);
      case 'values': return out(`values(${a[0]})`);
      case 'has': return out(`has(${a[0]}, ${a[1]})`);
      case 'append': return out(`${this.need('cx__append')}(${a[0]}, ${a[1]})`);
      case 'join': return out(`join(${a[0]}, ${a[1]})`);
      case 'split': return out(`split(${a[0]}, ${a[1]})`);
      case 'trim': case 'upper': case 'lower': return out(`${name}(${a[0]})`);
      case 'contains': return out(`contains(${a[0]}, ${a[1]})`);
      case 'replace': return out(`replace(${a[0]}, ${a[1]}, ${a[2]})`);
      case 'is_digits': return out(`${this.need('cx__is_digits')}(${a[0]})`);
      case 'rand': return out(`random(${a[0]})`);
      case 'code_at': return out(`ord(${a[0]}, ${a[1]})`);
      case 'from_code': return out(`chr(${a[0]})`);
      case 'slice':
        // Inline when the start is a plain name or number, so it is read once.
        return out(/^[A-Za-z0-9_]+$/.test(a[1])
          ? `substr(${a[0]}, ${a[1]}, (${a[2]}) - ${a[1]})`
          : `${this.need('cx__slice')}(${a[0]}, ${a[1]}, ${a[2]})`);
      case 'index_of': return out(`find(${a[0]}, ${a[1]})`);
      case 'resize': return out(`${this.need('cx__resize')}(${a[0]}, ${a[1]}, ${a[2]})`);
      case 'sys.args': return out(`${this.need('cx__args')}()`);
      case 'sys.cwd': return out('read_file("sdev:cwd")');
      case 'sys.exec': return out(`${this.need('cx__exec')}(${a[0]})`);
      // The host runs a v2 program text in a directory and answers its exit code.
      case 'sys.run': return out(`int(read_file(concat(concat(concat("sdev:run:", ${a[0]}), "\\n"), ${a[1]})))`);
      case 'fs.read_text': return out(`${this.need('cx__fs_read')}(${a[0]}, ${list(this.readDirs)})`);
      case 'fs.write_text': return out(`${this.need('cx__fs_write')}(${a[0]}, ${a[1]}, ${list(this.writeDirs)})`);
      case 'http.get': return out(`${this.need('cx__http_get')}(${a[0]}, ${list(this.netHosts)})`);
      case 'print':
      case 'panic':
        throw new Error(`${name} must be a statement`);
    }
    throw new Error(`unknown builtin ${name}`);
  }
}

function showTy(t: Ty): string {
  // Local copy to avoid a cycle with types.show in generated text.
  switch (t.k) {
    case 'list': return `list[${showTy(t.el)}]`;
    case 'map': return `map[${showTy(t.el)}]`;
    case 'result': return `Result[${showTy(t.ok)}]`;
    case 'record': return t.name ?? 'record';
    case 'enum': return t.name;
    default: return t.k;
  }
}

export { NUM };
