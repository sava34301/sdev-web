/**
 * Cortex multi-version harmonizer & Cortex -> Normal sdev (v1) translator.
 *
 * Solves three core bridges without touching strict `compile()` diagnostics on
 * pure `#!sdev cortex` modules:
 *   1. `hasCortexShebang` / `hasCortexSyntax` — recognizes `#!sdev cortex` even
 *      after leading comments/blank lines, and detects unlabelled Cortex code.
 *   2. `harmonizeMixedCortex` — lets a single Cortex file freely mix v1
 *      (`forge`, `conjure`, `ponder`, `speak`, `::`, `;;`), v2 (`set ... to`,
 *      `to ... with ... end`, `say`, `for each ... end`), `sdev:ai` (`!#ai`),
 *      `#` comments, and top-level statements outside `fn main`.
 *   3. `translateCortexOrMixedToNormalSdev` — lowers checked or mixed Cortex
 *      into canonical normal sdev (v1: `forge`, `conjure ... :: ... ;;`,
 *      `ponder ... :: ... ;;`, `speak`, `yield`), NEVER forcing `#!sdev v2`,
 *      so the Understander, v1 Interpreter, Bytecode Stack VM, Time-Travel
 *      Debugger, and Live Scratchpad all run Cortex and mixed files natively.
 */

import { check, compile, isCortex, type CompileOptions, type CompileResult } from './index';
import type { Block, Expr, Item, MatchArm, Stmt } from './ast';
import type { Annotations, ModuleInfo, Res } from './checker';
import type { TextPart } from './lexer';
import { numLiteral } from './lower';
import { asCortexText, onOneLine, putTextsBack, setTextsAside, textsReadNames } from './texts';
import type { Effect, Ty } from './types';

/** True when `#!sdev cortex` appears in the leading header or as a section marker (unless `#!sdev v1`/`v2` leads). */
export function hasCortexShebang(source: string): boolean {
  if (!/#!sdev\s+cortex/.test(source)) return false;
  const clean = setTextsAside(source.replace(/^\uFEFF/, '')).source;
  if (isCortex(clean)) return true;
  const lines = clean.split(/\r?\n/);
  for (let i = 0; i < Math.min(lines.length, 25); i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (t === '#!sdev cortex') return true;
    if (t.startsWith('#!sdev v1') || t.startsWith('#!sdev v2')) return false;
    if (t.startsWith('#') || t.startsWith('//')) continue;
    break;
  }
  return /^\s*#!sdev\s+cortex\s*$/m.test(clean);
}

/** Strip string literals and line comments from a single line for lightweight syntax probes. */
function bareCodeLine(raw: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      out += '""';
      continue;
    }
    if (c === '/' && raw[i + 1] === '/') break;
    if (c === '#' && raw[i + 1] !== '!') break;
    out += c;
  }
  return out;
}

/**
 * True when `source` contains unmistakable sdev Cortex constructs (even without
 * `#!sdev cortex` on line 1), such as `fn name(...) -> Type`, `effects [...]`,
 * `schema Name {`, `enum Name {`, `let x: Type =`, `match ... { Ok(...) => }`,
 * `Err(Error { ... })`, or `todo: Type`.
 */
export function hasCortexSyntax(source: string): boolean {
  if (hasCortexShebang(source)) return true;
  // A text or a comment that shows Cortex code is not Cortex code.
  const clean = setTextsAside(source.replace(/^\uFEFF/, '')).source;
  const head10 = clean.split(/\r?\n/, 10).map((l) => l.trim());
  if (head10.some((l) => l.startsWith('#!sdev v2') || l.startsWith('#!sdev v1'))) {
    // Even if header says v1/v2, check if Cortex items are mixed inside it!
  }
  const lines = clean.split(/\r?\n/);
  for (const raw of lines) {
    const b = bareCodeLine(raw).trim();
    if (!b) continue;
    if (/^fn\s+[a-z_][A-Za-z0-9_]*\s*\([^)]*\)\s*->\s*[A-Za-z_{[]/.test(b)) return true;
    if (/^(?:schema|enum)\s+[A-Z][A-Za-z0-9_]*\s*\{/.test(b)) return true;
    if (/^const\s+[a-z_][A-Za-z0-9_]*\s*:\s*[A-Za-z_{[]/.test(b)) return true;
    if (/^(?:let|var)\s+[a-z_][A-Za-z0-9_]*\s*:\s*(?:int|num|bool|text|none|list\[|map\[|Result\[|[A-Z][A-Za-z0-9_]*)\s*=/.test(b)) return true;
    if (/\beffects\s*\[[^\]]*\]/.test(b) && /\b(?:fn|tool)\b/.test(b)) return true;
    if (/\bErr\s*\(\s*Error\s*\{/.test(b)) return true;
    if (/\btodo\s*:\s*(?:int|num|bool|text|none|list\[|map\[|Result\[|[A-Z])/.test(b)) return true;
  }
  if (/\bmatch\s+[^\n{]+\{\s*\n\s*(?:Ok|Err)\s*\(/.test(clean)) return true;
  return false;
}

/**
 * True when a Cortex module ALSO contains code from other sdev versions
 * (Classic v1, Prism v2, `sdev:ai`, `#` comments, non-line-1 `#!sdev cortex`,
 * or untyped function forms) in the same file.
 */
export function hasMixedVersionInCortex(source: string): boolean {
  const clean = setTextsAside(source.replace(/^\uFEFF/, '')).source;
  const lines = clean.split(/\r?\n/);
  const firstTrimmed = lines[0]?.trim() ?? '';
  if (hasCortexShebang(clean) && firstTrimmed !== '#!sdev cortex') return true;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (i === 0 && trimmed === '#!sdev cortex') continue;
    // Secondary shebangs or AI dialect marker inside the file
    if (/^(?:#!sdev\b|!#ai\b|#!dialect\b)/.test(trimmed)) return true;
    // `#` comment (v1 / v2 comment style, rejected by strict Cortex lexer)
    if (trimmed.startsWith('#')) return true;

    const b = bareCodeLine(raw).trim();
    if (!b) continue;
    // Trailing `#` comment on a code line
    if (hasUnquotedHashComment(raw)) return true;

    // Classic v1 constructs
    if (/::|;;/.test(b)) return true;
    if (/^(?:forge|fixed)\s+[A-Za-z_]\w*\s+be\b/.test(b)) return true;
    if (/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[[^\]]+\])*\s+be\s+/.test(b)) return true;
    if (/^(?:conjure|ponder|otherwise|elsewise|cycle|iterate|within|yield|yeet|skip|attempt|rescue|ensure|hurl|essence|summon)\b/.test(b)) return true;
    if (/\bspeak\s*\(/.test(b)) return true;
    if (/\b(?:yep|nope|void|equals|differs|also|either|isnt)\b/.test(b)) return true;

    // Prism v2 constructs
    if (/^set\s+[A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[[^\]]+\])*\s+to\s+/.test(b)) return true;
    if (/^to\s+[A-Za-z_]\w*(?:\s+with\b|\s*\(|\s*$)/.test(b)) return true;
    if (/^say(?:\s+|\()/.test(b)) return true;
    if (/^for\s+each\s+[A-Za-z_]\w*\s+in\b/.test(b)) return true;
    if (/^end$/.test(b)) return true;
    if (/\bnothing\b/.test(b)) return true;

    // sdev:ai constructs
    if (/^(?:v|k)\s+[A-Za-z_]\w*\s*=/.test(b)) return true;
    if (/^f\s+[A-Za-z_]\w*\s*\([^)]*\)\s*\{/.test(b)) return true;
    if (/^p\s*\(/.test(b)) return true;
    if (/^\?\s+.+\{$/.test(b) || /^\}\s*:\?/.test(b) || /^\}\s*:\s*\{$/.test(b)) return true;
    if (/^w\s+.+\{$/.test(b) || /^each\s+[A-Za-z_]\w*\s+in\b/.test(b)) return true;

    // Untyped function definitions (Python / JS / untyped fn)
    if (/^(?:def|function)\s+[A-Za-z_]\w*\s*\(/.test(b)) return true;
    if (/^fn\s+[A-Za-z_]\w*\s*\([^)]*\)\s*\{/.test(b)) return true; // missing `-> RetType`
  }
  return false;
}

function hasUnquotedHashComment(raw: string): boolean {
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '/' && raw[i + 1] === '/') return false;
    if (c === '#') return !(i === 0 && raw.startsWith('#!sdev cortex'));
  }
  return false;
}

// ── 1. AST Lowerer: Checked Cortex -> Canonical Normal sdev (v1) ──────────

const V1_RESERVED = new Set([
  'forge', 'fixed', 'be', 'conjure', 'yield', 'yeet', 'skip', 'ponder', 'otherwise', 'elsewise',
  'cycle', 'iterate', 'through', 'within', 'summon', 'essence', 'extend', 'self', 'super', 'new',
  'async', 'await', 'attempt', 'rescue', 'ensure', 'hurl', 'insist', 'also', 'either', 'isnt',
  'equals', 'differs', 'void', 'yep', 'nope', 'set', 'to', 'with', 'say', 'if', 'else', 'end',
  'for', 'each', 'in', 'while', 'return', 'break', 'continue', 'kind', 'extends', 'and', 'or',
  'not', 'is', 'true', 'false', 'none', 'null', 'match', 'case', 'when', 'from', 'as', 'del',
  'global', 'nonlocal', 'pass', 'emit', 'delegate', 'lambda', 'spell', 'speak', 'print',
]);

const V1_PRELUDE: Record<string, { deps: string[]; src: string }> = {
  cx__is_ok: {
    deps: [],
    src: `conjure cx__is_ok(r) ::
  ponder isTome(r) ::
    ponder has(r, "ok") ::
      yield r["ok"]
    ;;
    ponder has(r, "is_ok") ::
      yield r["is_ok"]
    ;;
  ;;
  yield nope
;;`,
  },
  cx__ok_val: {
    deps: [],
    src: `conjure cx__ok_val(r) ::
  ponder isTome(r) also has(r, "value") ::
    yield r["value"]
  ;;
  ponder isTome(r) also has(r, "val") ::
    yield r["val"]
  ;;
  yield void
;;`,
  },
  cx__err_val: {
    deps: [],
    src: `conjure cx__err_val(r) ::
  ponder isTome(r) also has(r, "error") ::
    yield r["error"]
  ;;
  ponder isTome(r) also has(r, "err") ::
    yield r["err"]
  ;;
  yield { "code": "E_ERR", "message": str(r) }
;;`,
  },
  cx__ok: {
    deps: [],
    src: `conjure cx__ok(v) ::
  yield { "ok": yep, "is_ok": yep, "is_err": nope, "value": v, "val": v, "err": void }
;;`,
  },
  cx__err_wrap: {
    deps: [],
    src: `conjure cx__err_wrap(e) ::
  yield { "ok": nope, "is_ok": nope, "is_err": yep, "error": e, "err": e, "val": void }
;;`,
  },
  cx__err: {
    deps: ['cx__err_wrap'],
    src: `conjure cx__err(code, message) ::
  yield cx__err_wrap({ "code": code, "message": message })
;;`,
  },
  cx__unwrap_or: {
    deps: ['cx__is_ok', 'cx__ok_val'],
    src: `conjure cx__unwrap_or(r, d) ::
  ponder cx__is_ok(r) ::
    yield cx__ok_val(r)
  ;;
  yield d
;;`,
  },
  cx__bool_str: {
    deps: [],
    src: `conjure cx__bool_str(b) ::
  ponder b ::
    yield "true"
  ;;
  yield "false"
;;`,
  },
  cx__num_str: {
    deps: [],
    src: `conjure cx__num_str(x) ::
  forge s be str(x)
  ponder isnt contains(s, ".") also isnt contains(s, "e") also isnt contains(s, "E") ::
    yield s + ".0"
  ;;
  yield s
;;`,
  },
  cx__str: {
    deps: ['cx__bool_str'],
    src: `conjure cx__str(v) ::
  ponder isTruth(v) ::
    yield cx__bool_str(v)
  ;;
  ponder isVoid(v) ::
    yield "none"
  ;;
  yield str(v)
;;`,
  },
  cx__is_digits: {
    deps: [],
    src: `conjure cx__is_digits(s) ::
  yield isText(s) also len(s) > 0 also regex_test(s, "^[0-9]+$")
;;`,
  },
  cx__div: {
    deps: [],
    src: `conjure cx__div(a, b) ::
  yield int((a) / (b))
;;`,
  },
  cx__append: {
    deps: [],
    src: `conjure cx__append(xs, x) ::
  yield xs + [x]
;;`,
  },
  cx__resize: {
    deps: [],
    src: `conjure cx__resize(xs, n, fill) ::
  forge out be []
  forge m be len(xs)
  forge i be 0
  cycle i < n ::
    ponder i < m ::
      out be out + [xs[i]]
    ;; otherwise ::
      out be out + [fill]
    ;;
    i be i + 1
  ;;
  yield out
;;`,
  },
  cx__path_ok: {
    deps: [],
    src: `conjure cx__path_ok(p0, dirs) ::
  forge p be str(p0)
  iterate d through dirs ::
    ponder d equals "*" ::
      yield yep
    ;;
  ;;
  cycle startswith(p, "./") ::
    p be snatch(p, 2, len(p))
  ;;
  ponder contains(p, "..") either contains(p, ":") either contains(p, "\\\\") either startswith(p, "/") ::
    yield nope
  ;;
  iterate d through dirs ::
    ponder d equals "." either p equals d either startswith(p, d + "/") ::
      yield yep
    ;;
  ;;
  yield nope
;;`,
  },
  cx__fs_read: {
    deps: ['cx__path_ok', 'cx__err', 'cx__ok'],
    src: `conjure cx__fs_read(p, dirs) ::
  ponder isnt cx__path_ok(p, dirs) ::
    yield cx__err("E_EFFECT", "reading outside the granted folders: " + str(p))
  ;;
  forge s be read_file(p)
  ponder len(s) equals 0 ::
    yield cx__err("E_IO", "missing or empty file: " + str(p))
  ;;
  yield cx__ok(s)
;;`,
  },
  cx__fs_write: {
    deps: ['cx__path_ok', 'cx__err', 'cx__ok'],
    src: `conjure cx__fs_write(p, body, dirs) ::
  ponder isnt cx__path_ok(p, dirs) ::
    yield cx__err("E_EFFECT", "writing outside the granted folders: " + str(p))
  ;;
  forge r be write_file(p, body)
  ponder r equals yep either r equals 0 ::
    yield cx__ok(void)
  ;;
  yield cx__err("E_IO", "could not write: " + str(p))
;;`,
  },
  cx__todo: {
    deps: [],
    src: `conjure cx__todo(what) ::
  hurl "a todo hole was reached: " + str(what)
;;`,
  },
};

/** Cortex built-ins that normal sdev has under another name, or that a helper stands in for. */
const V1_NAME: Record<string, string> = {
  to_int: 'int', to_num: 'num', slice: 'snatch', index_of: 'indexOf', code_at: 'ord', from_code: 'chr',
  join: 'weave', split: 'shatter', copy: 'clone',
  div: 'cx__div', is_digits: 'cx__is_digits', append: 'cx__append', resize: 'cx__resize',
};
const V1_NAME_CALL = new RegExp(`(?<![.\\w])(${Object.keys(V1_NAME).join('|')})(?=\\s*\\()`, 'g');

/** Marks a second name for a built-in, for programs that use its name themselves. */
const ALIAS = 'cx__v1_';

/**
 * The helpers a translated program needs, and the names it defines itself.
 * Those names keep their own meaning: where the translation needs the built-in
 * behind one, it takes it under a second name, bound before the program starts.
 */
class Helpers extends Set<string> {
  private cortexNames = new Set<string>();

  constructor(readonly own: ReadonlySet<string>) {
    super();
  }

  /** What to call to reach the normal sdev built-in `name`. */
  builtin(name: string): string {
    if (!this.own.has(name)) return name;
    this.add(ALIAS + name);
    return ALIAS + name;
  }

  /**
   * What to call for the Cortex built-in `name` where nothing tells which
   * `name` a line means. If the program uses the name too, the line keeps it:
   * it is the built-in until the program gives it another meaning.
   */
  cortex(name: string): string {
    const v1 = V1_NAME[name];
    if (V1_PRELUDE[v1]) this.add(v1);
    if (!this.own.has(name)) return V1_PRELUDE[v1] ? v1 : this.builtin(v1);
    this.cortexNames.add(name);
    return name;
  }

  /** The source of everything needed, to go before the program. (The understander takes a bare word after `be` for a text, hence the brackets.) */
  sources(): string[] {
    const wanted = new Set<string>();
    const add = (h: string) => {
      if (!V1_PRELUDE[h] || wanted.has(h)) return;
      wanted.add(h);
      for (const d of V1_PRELUDE[h].deps) add(d);
    };
    for (const h of this) add(h);
    const helpers = Object.keys(V1_PRELUDE)
      .filter((h) => wanted.has(h))
      .map((h) => V1_PRELUDE[h].src.replace(/(?<![.\w])[A-Za-z_]\w*(?=\()/g, (name) => this.builtin(name)));
    const aliases = [...this].filter((h) => h.startsWith(ALIAS)).map((h) => `forge ${h} be (${h.slice(ALIAS.length)})`);
    const names = [...this.cortexNames].map((n) => `forge ${n} be (${V1_NAME[n]})`);
    return [aliases.join('\n'), ...helpers, names.join('\n')].filter(Boolean);
  }
}

/** The names a mixed program gives to its own functions, parameters and variables (`source` with its texts set aside). */
function ownNames(source: string): Set<string> {
  const own = new Set<string>();
  for (const raw of source.split('\n')) {
    const line = bareCodeLine(raw).trim();
    const fn = line.match(/^(?:conjure|fn|f|def|function|to)\s+([A-Za-z_]\w*)\s*(?:\(([^)]*)\)|with\s+(.+))?/);
    if (fn) {
      own.add(fn[1]);
      for (const p of (fn[2] ?? '').split(',')) own.add(p.trim().split(/[\s:]/)[0]);
      for (const p of (fn[3] ?? '').split(/[\s,]+/)) own.add(p);
      continue;
    }
    const v = line.match(/^(?:forge|fixed|let|var|const|set|v|k|for\s+each|for|each|iterate|within)\s+([A-Za-z_]\w*)(?=\s*(?:be\b|=|:|to\b|in\b|through\b))/);
    if (v) own.add(v[1]);
  }
  own.delete('');
  return own;
}

function v1Quote(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '') + '"';
}

interface V1Lowered {
  pre: string[];
  code: string;
}

class V1Out {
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

class LowererV1 {
  private needed: Helpers;
  private globalNames = new Set<string>();
  private locals = new Map<number, string>();
  private usedLocal = new Set<string>();
  private tmp = 0;
  private readDirs: string[] = [];
  private writeDirs: string[] = [];
  private ann: Annotations;

  constructor(private modules: ModuleInfo[], private entry: ModuleInfo, ann: Annotations) {
    this.ann = ann;
    for (const m of modules) {
      for (const n of [...m.fns.keys(), ...m.consts.keys()]) {
        this.globalNames.add(this.globalName(m, n));
      }
    }
    this.needed = new Helpers(new Set([...this.globalNames, ...ann.bindName.values()]));
  }

  private need(h: string): string {
    this.needed.add(h);
    return h;
  }

  /** The normal sdev built-in `name`, whatever the program calls its own things. */
  private v1(name: string): string {
    return this.needed.builtin(name);
  }

  private globalName(m: ModuleInfo, name: string): string {
    const n = m.prefix + name;
    return V1_RESERVED.has(n) ? `${n}__u` : n;
  }

  private local(id: number): string {
    const have = this.locals.get(id);
    if (have) return have;
    const base = this.ann.bindName.get(id)!;
    let n = V1_RESERVED.has(base) ? `${base}__u` : base;
    let k = 2;
    while (this.usedLocal.has(n) || this.globalNames.has(n)) n = `${base}__${k++}`;
    this.usedLocal.add(n);
    this.locals.set(id, n);
    return n;
  }

  private temp(kind = 'q'): string {
    return `__${kind}${++this.tmp}`;
  }

  private ty(e: Expr): Ty {
    return this.ann.type.get(e) ?? { k: 'unknown' };
  }

  private resetFn(): void {
    this.locals.clear();
    this.usedLocal.clear();
  }

  run(): string {
    const enumOut = new V1Out();
    const fnOut = new V1Out();
    const topOut = new V1Out();

    for (const m of this.modules) {
      for (const item of m.ast.items) {
        if (item.i === 'enum') {
          const entries = item.cases.map((c) => `${v1Quote(c.name)}: ${v1Quote(`${item.name}.${c.name}`)}`);
          enumOut.line(`fixed ${this.globalName(m, item.name)} be { ${entries.join(', ')} }`);
        } else if (item.i === 'fn') {
          this.fn(m, item, fnOut);
        }
      }
    }

    const consts: { m: ModuleInfo; item: Extract<Item, { i: 'const' }> }[] = [];
    for (const m of this.modules) {
      for (const item of m.ast.items) if (item.i === 'const') consts.push({ m, item });
    }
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
      topOut.line(`fixed ${this.globalName(c.m, c.item.name)} be ${v.code}`);
    };
    for (const c of consts) visit(c, new Set());

    const main = this.entry.fns.get('main');
    if (main) {
      const name = this.globalName(this.entry, 'main');
      if (main.ret.k === 'result') {
        const isOk = this.need('cx__is_ok');
        const errVal = this.need('cx__err_val');
        topOut.line(`forge __main_r be ${name}()`);
        topOut.line(`ponder isnt ${isOk}(__main_r) ::`);
        topOut.line(`  forge __main_e be ${errVal}(__main_r)`);
        const str = this.v1('str');
        topOut.line(`  hurl "error " + ${str}(__main_e["code"]) + ": " + ${str}(__main_e["message"])`);
        topOut.line(';;');
      } else {
        topOut.line(`${name}()`);
      }
    }

    const parts = [
      ...this.needed.sources().flatMap((p) => [p, '']),
      ...(enumOut.lines.length ? [...enumOut.lines, ''] : []),
      ...fnOut.lines,
      ...(topOut.lines.length ? ['', ...topOut.lines] : []),
    ];
    return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  private fn(m: ModuleInfo, item: Extract<Item, { i: 'fn' }>, out: V1Out): void {
    this.resetFn();
    const effects: Effect[] = this.ann.fnEffects.get(item) ?? [];
    this.readDirs = effects.filter((e) => e.kind.startsWith('fs.')).map((e) => e.arg ?? '.');
    this.writeDirs = effects.filter((e) => e.kind === 'fs.write').map((e) => e.arg ?? '.');
    const params = item.params.map((p) => this.local(this.ann.bind.get(p)!));
    out.line(`conjure ${this.globalName(m, item.name)}(${params.join(', ')}) ::`);
    out.in();
    this.block(item.body, out);
    out.out();
    out.line(';;');
    out.line('');
  }

  private block(b: Block, out: V1Out): void {
    for (const s of b.stmts) this.stmt(s, out);
  }

  private stmt(s: Stmt, out: V1Out): void {
    switch (s.s) {
      case 'let':
      case 'var': {
        const v = this.expr(s.value);
        out.lines_(v.pre);
        out.line(`forge ${this.local(this.ann.bind.get(s)!)} be ${v.code}`);
        return;
      }
      case 'assign': {
        const valueExpr = this.ann.desugar.get(s) ?? s.value;
        const v = this.expr(valueExpr);
        out.lines_(v.pre);
        const t = s.target;
        if (t.e === 'name') {
          out.line(`${this.nameCode(t)} be ${v.code}`);
          return;
        }
        const objExpr = t.e === 'field' ? t.obj : (t as Extract<Expr, { e: 'index' }>).obj;
        const o = this.expr(objExpr);
        out.lines_(o.pre);
        let base = o.code;
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(base)) {
          const tv = this.temp('t');
          out.line(`forge ${tv} be ${base}`);
          base = tv;
        }
        if (t.e === 'field') {
          out.line(`${base}[${v1Quote(t.name)}] be ${v.code}`);
        } else {
          const ix = this.expr((t as Extract<Expr, { e: 'index' }>).index);
          out.lines_(ix.pre);
          out.line(`${base}[${ix.code}] be ${v.code}`);
        }
        return;
      }
      case 'if':
        this.ifStmt(s.branches, s.els, out);
        return;
      case 'for': {
        const v = this.local(this.ann.bind.get(s)!);
        if (s.iter.e === 'range') {
          const lo = this.expr(s.iter.lo);
          const hi = this.expr(s.iter.hi);
          out.lines_(lo.pre);
          out.lines_(hi.pre);
          out.line(`iterate ${v} through range(${lo.code}, (${hi.code}) + 1) ::`);
          out.in();
          this.block(s.body, out);
          out.out();
          out.line(';;');
          return;
        }
        const it = this.expr(s.iter);
        out.lines_(it.pre);
        const t = this.ty(s.iter);
        out.line(`iterate ${v} through ${t.k === 'map' ? `keys(${it.code})` : it.code} ::`);
        out.in();
        this.block(s.body, out);
        out.out();
        out.line(';;');
        return;
      }
      case 'while': {
        const c = this.expr(s.cond);
        if (c.pre.length === 0) {
          out.line(`cycle ${c.code} ::`);
          out.in();
        } else {
          out.line('cycle yep ::');
          out.in();
          out.lines_(c.pre);
          out.line(`ponder isnt (${c.code}) ::`);
          out.line('  yeet');
          out.line(';;');
        }
        this.block(s.body, out);
        out.out();
        out.line(';;');
        return;
      }
      case 'match':
        this.matchStmt(s, out);
        return;
      case 'return': {
        if (!s.value) {
          out.line('yield void');
          return;
        }
        const v = this.expr(s.value);
        out.lines_(v.pre);
        out.line(`yield ${v.code}`);
        return;
      }
      case 'break':
        out.line('yeet');
        return;
      case 'continue':
        out.line('skip');
        return;
      case 'expr':
        this.exprStmt(s.expr, out);
        return;
      default:
        return;
    }
  }

  private ifStmt(branches: { cond: Expr; body: Block }[], els: Block | undefined, out: V1Out): void {
    const [first, ...rest] = branches;
    const c = this.expr(first.cond);
    out.lines_(c.pre);
    out.line(`ponder ${c.code} ::`);
    out.in();
    this.block(first.body, out);
    out.out();
    for (let i = 0; i < rest.length; i++) {
      const rc = this.expr(rest[i].cond);
      if (rc.pre.length > 0) {
        out.line(';; otherwise ::');
        out.in();
        this.ifStmt(rest.slice(i), els, out);
        out.out();
        out.line(';;');
        return;
      }
      out.line(`;; otherwise ponder ${rc.code} ::`);
      out.in();
      this.block(rest[i].body, out);
      out.out();
    }
    if (els) {
      out.line(';; otherwise ::');
      out.in();
      this.block(els, out);
      out.out();
    }
    out.line(';;');
  }

  private matchStmt(s: Extract<Stmt, { s: 'match' }>, out: V1Out): void {
    const subj = this.expr(s.subject);
    out.lines_(subj.pre);
    const m = this.temp('m');
    out.line(`forge ${m} be ${subj.code}`);
    const st = this.ty(s.subject);
    let first = true;
    let closed = false;
    for (const arm of s.arms) {
      const cond = this.patternCond(arm, m);
      if (cond === null) {
        if (first) {
          this.armBody(arm, m, out);
          closed = true;
        } else {
          out.line(';; otherwise ::');
          out.in();
          this.armBody(arm, m, out);
          out.out();
        }
        break;
      }
      out.line(`${first ? 'ponder' : ';; otherwise ponder'} ${cond} ::`);
      out.in();
      this.armBody(arm, m, out);
      out.out();
      first = false;
    }
    void st;
    if (!closed && !first) out.line(';;');
  }

  private patternCond(arm: MatchArm, m: string): string | null {
    const p = arm.pattern;
    switch (p.p) {
      case 'ok': return `${this.need('cx__is_ok')}(${m})`;
      case 'err': return `isnt ${this.need('cx__is_ok')}(${m})`;
      case 'none': return `${m} equals void`;
      case 'wild': return null;
      case 'case': {
        const r = this.ann.res.get(p) as Extract<Res, { r: 'enum' }> | undefined;
        const val = r ? `${r.name}.${r.member}` : `${p.type}.${p.member}`;
        return `${m} equals ${v1Quote(val)}`;
      }
      case 'lit': {
        const v = this.expr(p.value);
        return `${m} equals ${v.code}`;
      }
    }
  }

  private armBody(arm: MatchArm, m: string, out: V1Out): void {
    const id = this.ann.bind.get(arm);
    if (id !== undefined) {
      const name = this.local(id);
      if (arm.pattern.p === 'ok') {
        out.line(`forge ${name} be ${this.need('cx__ok_val')}(${m})`);
      } else {
        out.line(`forge ${name} be ${this.need('cx__err_val')}(${m})`);
      }
    }
    if (arm.isBlock) this.block(arm.body as Block, out);
    else this.exprStmt(arm.body as Expr, out);
  }

  private exprStmt(e: Expr, out: V1Out): void {
    if (e.e === 'call') {
      const res = this.ann.res.get(e);
      if (res?.r === 'builtin' && res.name === 'print') {
        const v = this.expr(e.args[0]);
        out.lines_(v.pre);
        const t = this.ty(e.args[0]);
        out.line(`speak(${this.toText(v.code, t)})`);
        return;
      }
      if (res?.r === 'builtin' && res.name === 'panic') {
        const v = this.expr(e.args[0]);
        out.lines_(v.pre);
        out.line(`hurl ${v.code}`);
        return;
      }
      const v = this.expr(e);
      out.lines_(v.pre);
      out.line(v.code);
      return;
    }
    const v = this.expr(e);
    out.lines_(v.pre);
  }

  private isTrivial(e: Expr): boolean {
    return (
      e.e === 'int' || e.e === 'num' || e.e === 'bool' || e.e === 'none' || e.e === 'name' ||
      (e.e === 'text' && e.parts.every((p) => p.lit !== undefined)) || e.e === 'tname'
    );
  }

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
        pre.push(`forge ${t} be ${o.code}`);
        codes.push(t);
      } else {
        codes.push(o.code);
      }
    });
    return { pre, codes };
  }

  private nameCode(e: Expr): string {
    const res = this.ann.res.get(e);
    if (!res) return e.e === 'name' ? e.name : 'void';
    if (res.r === 'local') return this.local(res.id);
    if (res.r === 'global') return this.globalName(res.mod, res.name);
    return e.e === 'name' ? e.name : 'void';
  }

  private toText(code: string, t: Ty): string {
    switch (t.k) {
      case 'text':
      case 'enum':
        return code;
      case 'int':
        return `${this.v1('str')}(${code})`;
      case 'num':
        return `${this.need('cx__num_str')}(${code})`;
      case 'bool':
        return `${this.need('cx__bool_str')}(${code})`;
      default:
        return `${this.need('cx__str')}(${code})`;
    }
  }

  private textCode(parts: TextPart[]): string {
    const pieces: string[] = [];
    for (const p of parts) {
      if (p.lit !== undefined) {
        if (p.lit !== '' || parts.length === 1) pieces.push(v1Quote(p.lit));
        continue;
      }
      const info = this.ann.parts.get(p)!;
      let code: string;
      if (info.res.r === 'local') code = this.local(info.res.id);
      else if (info.res.r === 'global') code = this.globalName(info.res.mod, info.res.name);
      else code = 'void';
      for (const f of info.fields) code = `${code}[${v1Quote(f)}]`;
      pieces.push(this.toText(code, info.ty));
    }
    if (pieces.length === 0) return '""';
    return pieces.length === 1 ? pieces[0] : `(${pieces.join(' + ')})`;
  }

  private expr(e: Expr): V1Lowered {
    const plain = (code: string): V1Lowered => ({ pre: [], code });
    switch (e.e) {
      case 'int': return plain(e.raw.replace(/_/g, '').replace(/^0+(?=\d)/, ''));
      case 'num': return plain(numLiteral(e.raw));
      case 'text': return plain(this.textCode(e.parts));
      case 'bool': return plain(e.value ? 'yep' : 'nope');
      case 'none': return plain('void');
      case 'name': return plain(this.nameCode(e));
      case 'tname': {
        const r = this.ann.res.get(e) as Extract<Res, { r: 'enum' }>;
        return plain(v1Quote(`${r.name}.${r.member}`));
      }
      case 'construct':
      case 'record': {
        const s = this.seq(e.fields.map((f) => f.value));
        const entries = e.fields.map((f, i) => `${v1Quote(f.name)}: ${s.codes[i]}`);
        const ty = this.ty(e);
        if (ty.k === 'record') {
          for (const [n, ft] of ty.fields) {
            if (ft.k === 'opt' && !e.fields.some((f) => f.name === n)) {
              entries.push(`${v1Quote(n)}: void`);
            }
          }
        }
        return { pre: s.pre, code: entries.length ? `{ ${entries.join(', ')} }` : '{}' };
      }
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
        if (e.op === '!') return { pre: v.pre, code: `(isnt ${v.code})` };
        return { pre: v.pre, code: `(-${v.code})` };
      }
      case 'binary': {
        const s = this.seq([e.left, e.right]);
        const [l, r] = s.codes;
        const wrap = (code: string): V1Lowered => ({ pre: s.pre, code });
        switch (e.op) {
          case '&&': return wrap(`(${l} also ${r})`);
          case '||': return wrap(`(${l} either ${r})`);
          case '==': return wrap(`(${l} equals ${r})`);
          case '!=': return wrap(`(${l} differs ${r})`);
          default: return wrap(`(${l} ${e.op} ${r})`);
        }
      }
      case 'call':
        return this.call(e);
      case 'field': {
        const res = this.ann.res.get(e);
        if (res?.r === 'global') return plain(this.globalName(res.mod, res.name));
        if (res?.r === 'enum') return plain(v1Quote(`${res.name}.${res.member}`));
        const o = this.expr(e.obj);
        return { pre: o.pre, code: `${o.code}[${v1Quote(e.name)}]` };
      }
      case 'index': {
        const s = this.seq([e.obj, e.index]);
        return { pre: s.pre, code: `${s.codes[0]}[${s.codes[1]}]` };
      }
      case 'try': {
        const v = this.expr(e.arg);
        const q = this.temp();
        const isOk = this.need('cx__is_ok');
        const okVal = this.need('cx__ok_val');
        return {
          pre: [
            ...v.pre,
            `forge ${q} be ${v.code}`,
            `ponder isnt ${isOk}(${q}) ::`,
            `  yield ${q}`,
            ';;',
          ],
          code: `${okVal}(${q})`,
        };
      }
      case 'todo': {
        const t = this.ty(e);
        return plain(`${this.need('cx__todo')}(${v1Quote(t.k)})`);
      }
      default:
        return plain('void');
    }
  }

  private call(e: Extract<Expr, { e: 'call' }>): V1Lowered {
    const res = this.ann.res.get(e);
    if (!res) {
      const c = this.expr(e.callee);
      const s = this.seq(e.args);
      return { pre: [...c.pre, ...s.pre], code: `${c.code}(${s.codes.join(', ')})` };
    }
    switch (res.r) {
      case 'ctor': {
        const v = this.expr(e.args[0]);
        const fn = res.name === 'Ok' ? this.need('cx__ok') : this.need('cx__err_wrap');
        return { pre: v.pre, code: `${fn}(${v.code})` };
      }
      case 'method': {
        const callee = e.callee as Extract<Expr, { e: 'field' }>;
        const s = this.seq([callee.obj, ...e.args]);
        const o = s.codes[0];
        if (res.name === 'is_ok') return { pre: s.pre, code: `${this.need('cx__is_ok')}(${o})` };
        if (res.name === 'is_err') return { pre: s.pre, code: `(isnt ${this.need('cx__is_ok')}(${o}))` };
        return { pre: s.pre, code: `${this.need('cx__unwrap_or')}(${o}, ${s.codes[1]})` };
      }
      case 'global': {
        const s = this.seq(e.args);
        return { pre: s.pre, code: `${this.globalName(res.mod, res.name)}(${s.codes.join(', ')})` };
      }
      case 'value': {
        const s = this.seq([e.callee, ...e.args]);
        return { pre: s.pre, code: `${s.codes[0]}(${s.codes.slice(1).join(', ')})` };
      }
      case 'builtin':
        return this.builtin(res.name, e);
      default:
        return { pre: [], code: 'void' };
    }
  }

  private builtin(name: string, e: Extract<Expr, { e: 'call' }>): V1Lowered {
    const s = this.seq(e.args);
    const a = s.codes;
    const at = e.args.map((x) => this.ty(x));
    const out = (code: string): V1Lowered => ({ pre: s.pre, code });
    const listLit = (xs: string[]) => `[${xs.map(v1Quote).join(', ')}]`;
    switch (name) {
      case 'len': return out(at[0]?.k === 'map' ? `${this.v1('len')}(${this.v1('keys')}(${a[0]}))` : `${this.v1('len')}(${a[0]})`);
      case 'str': return out(this.toText(a[0], at[0]));
      case 'range': return out(`${this.v1('range')}(0, ${a[0]})`);
      case 'append': return out(`(${a[0]} + [${a[1]}])`);
      case 'rand': return out(`${this.v1('floor')}(${this.v1('random')}() * (${a[0]}))`);
      case 'min':
      case 'max':
      case 'abs':
      case 'keys':
      case 'values':
      case 'has':
      case 'trim':
      case 'upper':
      case 'lower':
      case 'contains':
      case 'replace':
        return out(`${this.v1(name)}(${a.join(', ')})`);
      case 'sys.args': return out('[]');
      case 'sys.cwd': return out('"."');
      case 'fs.read_text': return out(`${this.need('cx__fs_read')}(${a[0]}, ${listLit(this.readDirs)})`);
      case 'fs.write_text': return out(`${this.need('cx__fs_write')}(${a[0]}, ${a[1]}, ${listLit(this.writeDirs)})`);
      default: {
        const v1 = V1_NAME[name];
        if (!v1) return out(`${name}(${a.join(', ')})`);
        return out(`${V1_PRELUDE[v1] ? this.need(v1) : this.v1(v1)}(${a.join(', ')})`);
      }
    }
  }
}

export function lowerCheckedCortexToNormalSdev(opts: CompileOptions): { ok: boolean; source?: string; errors: string[] } {
  const trimmed = opts.source.replace(/^\uFEFF/, '');
  const withHeader = isCortex(trimmed) ? trimmed : `#!sdev cortex\n\n${trimmed}`;
  const { modules, entry, ann, diagnostics } = check({
    file: opts.file,
    source: withHeader,
    readFile: opts.readFile,
  });
  const errs = diagnostics.filter((d) => d.severity === 'error');
  if (!entry || errs.length > 0) {
    return { ok: false, errors: errs.map((d) => `${d.code}: ${d.message}`) };
  }
  const lowered = new LowererV1(modules, entry, ann).run();
  return { ok: true, source: lowered, errors: [] };
}

// ── 2. Mixed-Version Harmonizer (v1 + v2 + sdev:ai + Cortex -> Cortex) ─────

function replaceOutsideStrings(line: string, fn: (codeSegment: string) => string): string {
  const parts: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      cur += c;
      if (c === '\\' && i + 1 < line.length) {
        cur += line[++i];
        continue;
      }
      if (c === quote) {
        parts.push(cur);
        cur = '';
        quote = null;
      }
      continue;
    }
    if (c === '/' && line[i + 1] === '/') {
      if (cur) parts.push(fn(cur));
      parts.push(line.slice(i));
      return parts.join('');
    }
    if (c === '"' || c === "'") {
      if (cur) parts.push(fn(cur));
      cur = c;
      quote = c;
      continue;
    }
    cur += c;
  }
  if (cur) parts.push(fn(cur));
  return parts.join('');
}

function normalizeHashCommentToSlash(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '/' && line[i + 1] === '/') return line;
    if (c === '#') {
      const rest = line.slice(i + 1);
      return line.slice(0, i) + '//' + (rest.startsWith(' ') || rest === '' ? rest : ' ' + rest);
    }
  }
  return line;
}

/** Normal sdev names of Cortex built-ins, read back as Cortex. */
const CORTEX_NAME: Record<string, string> = { measure: 'len', weave: 'join', shatter: 'split', clone: 'copy' };

function exprOpsToCortex(expr: string, own: ReadonlySet<string>): string {
  return replaceOutsideStrings(expr, (seg) =>
    seg
      .replace(/\s+is\s+not\s+/g, ' != ')
      .replace(/\s+equals\s+/g, ' == ')
      .replace(/\s+differs\s+/g, ' != ')
      .replace(/\s+is\s+/g, ' == ')
      .replace(/\s+also\s+/g, ' && ')
      .replace(/\s+and\s+/g, ' && ')
      .replace(/\s+either\s+/g, ' || ')
      .replace(/\s+or\s+/g, ' || ')
      .replace(/\bisnt\s+/g, '!')
      .replace(/(^|[\s(])not\s+/g, '$1!')
      .replace(/\byep\b/g, 'true')
      .replace(/\bnope\b/g, 'false')
      .replace(/\b(?:void|nothing|null)\b/g, 'none')
      .replace(/(?<![.\w])(measure|weave|shatter|clone)\s*\(/g, (call, name) => (own.has(name) ? call : `${CORTEX_NAME[name]}(`))
  );
}

function exprOpsToV1(expr: string): string {
  return replaceOutsideStrings(expr, (seg) =>
    seg
      .replace(/\s*&&\s*/g, ' also ')
      .replace(/\s*\|\|\s*/g, ' either ')
      .replace(/\s*==\s*/g, ' equals ')
      .replace(/\s*!=\s*/g, ' differs ')
      .replace(/(^|[^\w])!(?!=)\s*/g, '$1isnt ')
      .replace(/\btrue\b/g, 'yep')
      .replace(/\bfalse\b/g, 'nope')
      .replace(/\b(?:none|nothing|null)\b/g, 'void')
  );
}

/** Expand Cortex `"{a.b}"` text interpolations into normal sdev string concatenation. */
function expandCortexTextInterpolations(line: string): string {
  let out = '';
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === '/' && line[i + 1] === '/') {
      out += line.slice(i);
      break;
    }
    if (c !== '"') {
      out += c;
      i++;
      continue;
    }
    let j = i + 1;
    let rawBody = '';
    while (j < line.length && line[j] !== '"') {
      if (line[j] === '\\' && j + 1 < line.length) {
        rawBody += line[j] + line[j + 1];
        j += 2;
        continue;
      }
      rawBody += line[j];
      j++;
    }
    if (j >= line.length) {
      out += line.slice(i);
      break;
    }
    // Check for unescaped `{ident(.field)*}` inside rawBody
    const pieces: string[] = [];
    let lit = '';
    let hasInterp = false;
    for (let k = 0; k < rawBody.length; k++) {
      if (rawBody[k] === '\\' && k + 1 < rawBody.length) {
        const nx = rawBody[k + 1];
        if (nx === '{' || nx === '}') {
          lit += nx;
        } else {
          lit += rawBody[k] + nx;
        }
        k++;
        continue;
      }
      if (rawBody[k] === '{') {
        const end = rawBody.indexOf('}', k + 1);
        const inner = end > k ? rawBody.slice(k + 1, end).trim() : '';
        if (end > k && /^[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*$/.test(inner)) {
          hasInterp = true;
          if (lit) {
            pieces.push(`"${lit}"`);
            lit = '';
          }
          const segs = inner.split('.');
          const access = segs[0] + segs.slice(1).map((f) => `[${v1Quote(f)}]`).join('');
          pieces.push(`cx__str(${access})`);
          k = end;
          continue;
        }
      }
      lit += rawBody[k];
    }
    if (!hasInterp) {
      out += `"${rawBody}"`;
    } else {
      if (lit) pieces.push(`"${lit}"`);
      out += pieces.length === 0 ? '""' : pieces.length === 1 ? pieces[0] : `(${pieces.join(' + ')})`;
    }
    i = j + 1;
  }
  return out;
}

function inferExprCortexType(expr: string, env: Map<string, string>, fnRets: Map<string, string>): string {
  const t = expr.trim();
  if (/^".*"$/.test(t) || /\bstr\s*\(|\bjoin\s*\(|\bupper\s*\(|\blower\s*\(|\btrim\s*\(/.test(t)) return 'text';
  if (/^(?:true|false)$/.test(t) || /(?:==|!=|<=|>=|<|>|&&|\|\||^!)/.test(t)) return 'bool';
  if (/^-?\d+\.\d+/.test(t) || /\bto_num\s*\(/.test(t)) return 'num';
  if (/^-?\d+$/.test(t) || /\b(?:len|to_int|div)\s*\(/.test(t)) return 'int';
  if (/^Ok\s*\(/.test(t)) {
    const inner = t.slice(t.indexOf('(') + 1, -1);
    return `Result[${inferExprCortexType(inner, env, fnRets)}]`;
  }
  const callM = t.match(/^([a-z_][A-Za-z0-9_]*)\s*\(/);
  if (callM && fnRets.has(callM[1])) return fnRets.get(callM[1])!;
  if (/^[a-z_][A-Za-z0-9_]*$/.test(t) && env.has(t)) return env.get(t)!;
  if (/\+/.test(t)) {
    const parts = t.split('+').map((p) => p.trim());
    if (parts.some((p) => inferExprCortexType(p, env, fnRets) === 'text')) return 'text';
    if (parts.some((p) => inferExprCortexType(p, env, fnRets) === 'num')) return 'num';
    return 'int';
  }
  if (/[-*%]/.test(t)) {
    return /\d+\.\d+/.test(t) ? 'num' : 'int';
  }
  if (/\//.test(t)) return 'num';
  return 'int';
}

/**
 * Lines written in classic sdev, where `{name}` in a text is just those
 * characters. In Cortex and v2 lines it stands for the value of `name`.
 */
const CLASSIC_LINE = /^(?:(?:forge|fixed|speak|yield|hurl|insist)\b|[A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[[^\]]+\])*\s+be\s)|::$/;

/**
 * Harmonize a Cortex file that mixes v1 / v2 / `sdev:ai` / `#` comments /
 * top-level statements into valid `#!sdev cortex` source.
 */
export function harmonizeMixedCortex(rawSource: string): string {
  const aside = setTextsAside(rawSource.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  return putTextsBack(harmonizeLines(aside.source), aside, asCortexText);
}

function harmonizeLines(source: string): string {
  const srcLines = source.split('\n');
  const own = ownNames(source);
  const toCortex = (expr: string) => exprOpsToCortex(expr, own);

  // Pass 1: clean shebangs, comments, and convert v1 / v2 / sdev:ai line forms into Cortex brace blocks.
  const bodyLines: string[] = [];
  for (const rawLine of srcLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      bodyLines.push('');
      continue;
    }
    if (/^(?:#!sdev\b|!#ai\b|#!dialect\b)/.test(trimmed)) continue;

    const indent = rawLine.match(/^[ \t]*/)?.[0] ?? '';
    const withSlashComment = normalizeHashCommentToSlash(rawLine);
    const t = withSlashComment.trim();
    if (t.startsWith('//')) {
      bodyLines.push(indent + t);
      continue;
    }

    // Extract trailing `// comment`
    const commentIdx = (() => {
      let q: string | null = null;
      for (let i = 0; i < withSlashComment.length; i++) {
        const ch = withSlashComment[i];
        if (q) {
          if (ch === '\\') { i++; continue; }
          if (ch === q) q = null;
          continue;
        }
        if (ch === '"' || ch === "'") { q = ch; continue; }
        if (ch === '/' && withSlashComment[i + 1] === '/') return i;
      }
      return -1;
    })();
    // This becomes the new line, so it keeps its texts (`bareCodeLine` empties them).
    const written = (commentIdx >= 0 ? withSlashComment.slice(0, commentIdx) : withSlashComment).trim();
    const codePart = CLASSIC_LINE.test(written) ? written : textsReadNames(written);
    const trail = commentIdx >= 0 ? ' ' + withSlashComment.slice(commentIdx).trim() : '';

    let m: RegExpMatchArray | null;

    // Closers & branch transitions: `;;`, `end`, `;; otherwise ponder ... ::`, `else if ...`
    if (codePart === ';;' || codePart === 'end') {
      bodyLines.push(`${indent}}${trail}`);
      continue;
    }
    if ((m = codePart.match(/^(?:;;\s*)?(?:otherwise\s+ponder|elsewise|elif|else\s+if)\s+(.+?)(?:\s*::|\s*\{|\s*:)?$/))) {
      const prefix = codePart.startsWith(';;') || !codePart.startsWith('else if') ? '} else if ' : '} else if ';
      bodyLines.push(`${indent}${prefix}${toCortex(m[1])} {${trail}`);
      continue;
    }
    if ((m = codePart.match(/^\}\s*:\?\s*(.+?)\s*\{$/))) {
      bodyLines.push(`${indent}} else if ${toCortex(m[1])} {${trail}`);
      continue;
    }
    if (/^(?:;;\s*)?otherwise(?:\s*::)?$/.test(codePart) || /^else(?:\s*:)?$/.test(codePart) || /^\}\s*:\s*\{$/.test(codePart)) {
      bodyLines.push(`${indent}} else {${trail}`);
      continue;
    }

    // Functions from v1 (`conjure`), v2 (`to ... with`), sdev:ai (`f`), Python (`def`), JS (`function`), or untyped `fn`
    if ((m = codePart.match(/^(?:conjure|f|def|function)\s+([a-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?:::|\{|:)?$/))) {
      bodyLines.push(`${indent}__UNTYPED_FN__ ${m[1]}(${m[2].trim()}) {${trail}`);
      continue;
    }
    if ((m = codePart.match(/^fn\s+([a-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{$/))) {
      bodyLines.push(`${indent}__UNTYPED_FN__ ${m[1]}(${m[2].trim()}) {${trail}`);
      continue;
    }
    if ((m = codePart.match(/^to\s+([a-z_][A-Za-z0-9_]*)(?:\s+with\s+(.+)|\s*\(([^)]*)\))?$/))) {
      const rawParams = m[3] !== undefined ? m[3] : (m[2] ? m[2].trim().split(/[\s,]+/).filter(Boolean).join(', ') : '');
      bodyLines.push(`${indent}__UNTYPED_FN__ ${m[1]}(${rawParams}) {${trail}`);
      continue;
    }

    // Conditionals: v1 `ponder ... ::`, v2 `if ...` (without `{`), sdev:ai `? ... {`
    if ((m = codePart.match(/^(?:ponder|\?)\s+(.+?)\s*(?:::|\{)$/))) {
      bodyLines.push(`${indent}if ${toCortex(m[1])} {${trail}`);
      continue;
    }
    if ((m = codePart.match(/^if\s+(.+)$/)) && !codePart.endsWith('{')) {
      bodyLines.push(`${indent}if ${toCortex(m[1].replace(/\s*:\s*$/, ''))} {${trail}`);
      continue;
    }

    // Loops: v1 `cycle ... ::`, v2 `while ...`, sdev:ai `w ... {`
    if ((m = codePart.match(/^(?:cycle|w)\s+(.+?)\s*(?:::|\{)$/))) {
      bodyLines.push(`${indent}while ${toCortex(m[1])} {${trail}`);
      continue;
    }
    if ((m = codePart.match(/^while\s+(.+)$/)) && !codePart.endsWith('{')) {
      bodyLines.push(`${indent}while ${toCortex(m[1].replace(/\s*:\s*$/, ''))} {${trail}`);
      continue;
    }
    if ((m = codePart.match(/^(?:iterate|for\s+each|each)\s+([a-z_][A-Za-z0-9_]*)\s+(?:through|in)\s+(.+?)(?:\s*::|\s*\{|\s*:)?$/))) {
      bodyLines.push(`${indent}for ${m[1]} in ${toCortex(m[2])} {${trail}`);
      continue;
    }
    if ((m = codePart.match(/^for\s+([a-z_][A-Za-z0-9_]*)\s+in\s+(.+)$/)) && !codePart.endsWith('{')) {
      bodyLines.push(`${indent}for ${m[1]} in ${toCortex(m[2].replace(/\s*:\s*$/, ''))} {${trail}`);
      continue;
    }

    // Variable declarations & assignments: `forge x be ...`, `fixed x be ...`, `set x to ...`, `v x = ...`, `k x = ...`, `x be ...`
    if ((m = codePart.match(/^(?:forge|v)\s+([a-z_][A-Za-z0-9_]*)\s*(?:be|=)\s*(.+)$/))) {
      bodyLines.push(`${indent}var ${m[1]} = ${toCortex(m[2])}${trail}`);
      continue;
    }
    if ((m = codePart.match(/^(?:fixed|k)\s+([a-z_][A-Za-z0-9_]*)\s*(?:be|=)\s*(.+)$/))) {
      bodyLines.push(`${indent}let ${m[1]} = ${toCortex(m[2])}${trail}`);
      continue;
    }
    if ((m = codePart.match(/^set\s+([a-z_][A-Za-z0-9_]*(?:\.[a-z_][A-Za-z0-9_]*|\[[^\]]+\])*)\s+to\s+(.+)$/))) {
      bodyLines.push(`${indent}__SET_OR_VAR__ ${m[1]} = ${toCortex(m[2])}${trail}`);
      continue;
    }
    if ((m = codePart.match(/^([a-z_][A-Za-z0-9_]*(?:\.[a-z_][A-Za-z0-9_]*|\[[^\]]+\])*)\s+be\s+(.+)$/))) {
      bodyLines.push(`${indent}${m[1]} = ${toCortex(m[2])}${trail}`);
      continue;
    }

    // Output: `speak(...)`, `say ...`, `p(...)`, `console.log(...)`
    if ((m = codePart.match(/^(?:speak|p|console\.log)\s*\((.*)\)$/))) {
      bodyLines.push(`${indent}print(${formatMultiPrintArgToCortex(m[1], toCortex)})${trail}`);
      continue;
    }
    if ((m = codePart.match(/^say\s+(.+)$/))) {
      const inner = m[1].trim();
      bodyLines.push(`${indent}print(${formatMultiPrintArgToCortex(inner, toCortex)})${trail}`);
      continue;
    }

    // Return / break / continue
    if ((m = codePart.match(/^(?:yield|r)(?:\s+(.+))?$/))) {
      const val = m[1]?.trim();
      bodyLines.push(`${indent}${!val || val === 'void' || val === 'none' ? 'return' : `return ${toCortex(val)}`}${trail}`);
      continue;
    }
    if (codePart === 'yeet' || codePart === 'brk') {
      bodyLines.push(`${indent}break${trail}`);
      continue;
    }
    if (codePart === 'skip' || codePart === 'next') {
      bodyLines.push(`${indent}continue${trail}`);
      continue;
    }

    bodyLines.push(indent + toCortex(codePart) + trail);
  }

  // Pass 2: separate top-level Cortex items from top-level statements, resolve `__SET_OR_VAR__`,
  // infer types for `__UNTYPED_FN__`, and ensure `effects [io]` on functions calling `print(`.
  interface RawFnBlock {
    name: string;
    params: string[];
    untyped: boolean;
    headerLine: string;
    body: string[];
    indent: string;
  }

  const itemBlocks: (string[] | RawFnBlock)[] = [];
  const mainStmts: string[] = [];
  let i = 0;

  while (i < bodyLines.length) {
    const line = bodyLines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    if (trimmed.startsWith('///') || trimmed.startsWith('//')) {
      const docBuf: string[] = [line];
      i++;
      while (i < bodyLines.length && (bodyLines[i].trim().startsWith('///') || bodyLines[i].trim().startsWith('//'))) {
        docBuf.push(bodyLines[i]);
        i++;
      }
      if (i < bodyLines.length && isTopLevelItemStart(bodyLines[i].trim())) {
        const blk = consumeBraceBlock(bodyLines, i);
        i = blk.next;
        if (blk.lines[0].trim().startsWith('__UNTYPED_FN__ ') || blk.lines[0].trim().startsWith('fn ')) {
          itemBlocks.push(parseRawFnBlock([...docBuf, ...blk.lines]));
        } else {
          itemBlocks.push([...docBuf, ...blk.lines]);
        }
      } else {
        mainStmts.push(...docBuf);
      }
      continue;
    }

    if (isTopLevelItemStart(trimmed)) {
      const blk = consumeBraceBlock(bodyLines, i);
      i = blk.next;
      if (trimmed.startsWith('__UNTYPED_FN__ ') || trimmed.startsWith('fn ')) {
        itemBlocks.push(parseRawFnBlock(blk.lines));
      } else {
        itemBlocks.push(blk.lines);
      }
      continue;
    }

    // Top-level statement block (e.g. `if ... { ... }`, `for ... { ... }`, `match ... { ... }`, or single line)
    const stmtBlk = consumeBraceBlock(bodyLines, i);
    mainStmts.push(...stmtBlk.lines);
    i = stmtBlk.next;
  }

  // Gather call-site argument types across all lines so untyped functions get accurate param types!
  const allCode = bodyLines.join('\n');
  const fnRets = new Map<string, string>();
  const fnBlocks = itemBlocks.filter((b): b is RawFnBlock => !Array.isArray(b));

  // Pre-seed typed fn return types
  for (const fb of fnBlocks) {
    if (!fb.untyped) {
      const rm = fb.headerLine.match(/->\s*([^\s{]+)/);
      if (rm) fnRets.set(fb.name, rm[1]);
    }
  }

  // Infer param & return types for untyped functions
  for (const fb of fnBlocks) {
    if (!fb.untyped) continue;
    const paramTypes = fb.params.map((p) => {
      const annotated = p.match(/^([a-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/);
      if (annotated) return { name: annotated[1], ty: annotated[2].trim() };
      const pName = p.trim();
      return { name: pName, ty: inferParamTypeFromCallsAndBody(fb.name, fb.params.indexOf(p), pName, fb.body, allCode) };
    });
    const env = new Map<string, string>(paramTypes.map((p) => [p.name, p.ty]));
    let retTy = 'none';
    for (const bl of fb.body) {
      const bt = bl.trim();
      const lm = bt.match(/^(?:let|var|__SET_OR_VAR__)\s+([a-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
      if (lm) env.set(lm[1], inferExprCortexType(lm[2], env, fnRets));
      const rm = bt.match(/^return\s+(.+)$/);
      if (rm) retTy = inferExprCortexType(rm[1], env, fnRets);
    }
    fnRets.set(fb.name, retTy);
    const usesIo = fb.body.some((bl) => /\bprint\s*\(/.test(bl));
    const paramsSig = paramTypes.filter((p) => p.name).map((p) => `${p.name}: ${p.ty}`).join(', ');
    fb.headerLine = `fn ${fb.name}(${paramsSig}) -> ${retTy}${usesIo ? ' effects [io]' : ''} {`;
  }

  // Merge `mainStmts` into `fn main` (or create `fn main` if absent)
  const existingMain = fnBlocks.find((fb) => fb.name === 'main');
  if (mainStmts.length > 0) {
    if (existingMain) {
      // Insert top-level statements before any trailing `return` in `fn main`, or at the end
      const retIdx = existingMain.body.findIndex((l) => /^return\b/.test(l.trim()));
      const indented = mainStmts.map((l) => (l.trim() ? '  ' + l.trimStart() : ''));
      if (retIdx >= 0) {
        existingMain.body.splice(retIdx, 0, ...indented);
      } else {
        existingMain.body.push(...indented);
      }
    } else {
      const newMain: RawFnBlock = {
        name: 'main',
        params: [],
        untyped: false,
        headerLine: 'fn main() -> none {',
        body: mainStmts.map((l) => (l.trim() ? '  ' + l : '')),
        indent: '',
      };
      itemBlocks.push(newMain);
      fnBlocks.push(newMain);
    }
  }

  // Ensure every function resolves `__SET_OR_VAR__`, converts `let` that gets reassigned to `var`,
  // and declares `effects [io]` if its body (or a called helper) uses `print(`.
  const ioFns = new Set<string>();
  for (const fb of fnBlocks) {
    if (fb.body.some((l) => /\bprint\s*\(/.test(l)) || /\beffects\s*\[[^\]]*\bio\b/.test(fb.headerLine)) {
      ioFns.add(fb.name);
    }
  }
  let changedIo = true;
  while (changedIo) {
    changedIo = false;
    for (const fb of fnBlocks) {
      if (ioFns.has(fb.name)) continue;
      for (const callee of ioFns) {
        if (fb.body.some((l) => new RegExp(`\\b${callee}\\s*\\(`).test(l))) {
          ioFns.add(fb.name);
          changedIo = true;
          break;
        }
      }
    }
  }

  const outSections: string[] = ['#!sdev cortex'];
  for (const blk of itemBlocks) {
    if (Array.isArray(blk)) {
      outSections.push(blk.join('\n'));
      continue;
    }
    const resolvedBody = resolveFnVarAndTextConcat(blk, envForFnHeader(blk.headerLine), fnRets);
    let hdr = blk.headerLine;
    if (ioFns.has(blk.name) && !/\beffects\s*\[[^\]]*\bio\b/.test(hdr)) {
      if (/\beffects\s*\[/.test(hdr)) {
        hdr = hdr.replace(/\beffects\s*\[/, 'effects [io, ');
      } else {
        hdr = hdr.replace(/\s*\{\s*$/, ' effects [io] {');
      }
    }
    outSections.push([...extractLeadingComments(blk), hdr, ...resolvedBody, '}'].join('\n'));
  }

  return outSections.join('\n\n') + '\n';
}

function formatMultiPrintArgToCortex(rawArgs: string, toCortex: (expr: string) => string): string {
  const args = splitTopLevelArgs(rawArgs);
  if (args.length <= 1) return toCortex(rawArgs.trim());
  // Convert `speak("Sum:", total)` -> `"Sum: " + str(total)` or interpolation
  return args
    .map((a) => {
      const ca = toCortex(a.trim());
      return /^".*"$/.test(ca) ? ca : `str(${ca})`;
    })
    .join(' + " " + ');
}

function splitTopLevelArgs(s: string): string[] {
  const res: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === '\\' && i + 1 < s.length) cur += s[++i];
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) {
      res.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) res.push(cur);
  return res;
}

function isTopLevelItemStart(trimmed: string): boolean {
  return /^(?:import|const|fn|__UNTYPED_FN__|schema|enum|model|prompt|tool|agent|dataset|eval|test|net)\b/.test(trimmed);
}

function consumeBraceBlock(lines: string[], start: number): { lines: string[]; next: number } {
  const out: string[] = [lines[start]];
  let depth = braceDelta(lines[start]);
  let j = start + 1;
  while (j < lines.length && depth > 0) {
    out.push(lines[j]);
    depth += braceDelta(lines[j]);
    j++;
    // Handle `} else if ... {` or `} else {` on the next line if `depth` hit 0
    if (depth === 0 && j < lines.length && /^\s*else\b/.test(lines[j])) {
      out.push(lines[j]);
      depth += braceDelta(lines[j]);
      j++;
    }
  }
  return { lines: out, next: j };
}

function braceDelta(line: string): number {
  const b = bareCodeLine(line);
  let d = 0;
  for (const ch of b) {
    if (ch === '{') d++;
    else if (ch === '}') d--;
  }
  return d;
}

interface ParsedFnInternal {
  name: string;
  params: string[];
  untyped: boolean;
  headerLine: string;
  leadingComments?: string[];
  body: string[];
  indent: string;
}

function parseRawFnBlock(lines: string[]): ParsedFnInternal {
  const leadingComments: string[] = [];
  let idx = 0;
  while (idx < lines.length && lines[idx].trim().startsWith('/')) {
    leadingComments.push(lines[idx]);
    idx++;
  }
  const hdr = lines[idx] ?? '';
  const body = lines.slice(idx + 1, lines[lines.length - 1]?.trim() === '}' ? lines.length - 1 : lines.length);
  const untypedM = hdr.trim().match(/^__UNTYPED_FN__\s+([a-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/);
  if (untypedM) {
    return {
      name: untypedM[1],
      params: untypedM[2].trim() ? untypedM[2].split(',').map((s) => s.trim()) : [],
      untyped: true,
      headerLine: hdr.trim(),
      leadingComments,
      body,
      indent: '',
    };
  }
  const fnM = hdr.trim().match(/^fn\s+([a-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/);
  return {
    name: fnM?.[1] ?? 'anon',
    params: fnM?.[2]?.trim() ? fnM[2].split(',').map((s) => s.trim()) : [],
    untyped: false,
    headerLine: hdr.trim(),
    leadingComments,
    body,
    indent: '',
  };
}

function extractLeadingComments(blk: ParsedFnInternal): string[] {
  return blk.leadingComments ?? [];
}

function inferParamTypeFromCallsAndBody(
  fnName: string,
  paramIdx: number,
  paramName: string,
  body: string[],
  allCode: string,
): string {
  // Check call sites first: `fnName(arg0, arg1)`
  const callRe = new RegExp(`\\b${fnName}\\s*\\(([^()]*)\\)`, 'g');
  for (const m of allCode.matchAll(callRe)) {
    const args = splitTopLevelArgs(m[1]);
    const arg = args[paramIdx]?.trim();
    if (!arg || arg === paramName || arg.includes(':')) continue;
    if (/^".*"$/.test(arg)) return 'text';
    if (/^(?:true|false)$/.test(arg)) return 'bool';
    if (/^-?\d+\.\d+$/.test(arg)) return 'num';
    if (/^-?\d+$/.test(arg)) return 'int';
  }
  const bodyStr = body.join('\n');
  if (new RegExp(`"[^"]*\\+"\\s*${paramName}|${paramName}\\s*\\+\\s*"`).test(bodyStr)) return 'text';
  if (new RegExp(`\\b(?:upper|lower|trim|split|is_digits)\\s*\\(\\s*${paramName}\\b`).test(bodyStr)) return 'text';
  return 'int';
}

function envForFnHeader(headerLine: string): Map<string, string> {
  const env = new Map<string, string>();
  const pm = headerLine.match(/\(([^)]*)\)/);
  if (pm && pm[1].trim()) {
    for (const part of pm[1].split(',')) {
      const m = part.trim().match(/^([a-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/);
      if (m) env.set(m[1], m[2].trim());
    }
  }
  return env;
}

function resolveFnVarAndTextConcat(
  blk: ParsedFnInternal,
  initialEnv: Map<string, string>,
  fnRets: Map<string, string>,
): string[] {
  const declared = new Set<string>(initialEnv.keys());
  const env = new Map<string, string>(initialEnv);
  // Find reassigned names so `let x = ...` followed by `x = ...` becomes `var x = ...`
  const reassigned = new Set<string>();
  for (const line of blk.body) {
    const am = bareCodeLine(line).trim().match(/^(?:__SET_OR_VAR__\s+)?([a-z_][A-Za-z0-9_]*)\s*(?:=|\+=|-=|\*=|\/=)(?!=)/);
    if (am) {
      if (reassigned.has(am[1]) || line.trim().startsWith('__SET_OR_VAR__')) {
        // track multiple writes
      }
    }
  }
  const writeCounts = new Map<string, number>();
  for (const line of blk.body) {
    const t = bareCodeLine(line).trim();
    const dm = t.match(/^(?:let|var|__SET_OR_VAR__)\s+([a-z_][A-Za-z0-9_]*)\b/);
    if (dm) {
      writeCounts.set(dm[1], (writeCounts.get(dm[1]) ?? 0) + 1);
      continue;
    }
    const am = t.match(/^([a-z_][A-Za-z0-9_]*)\s*(?:=|\+=|-=|\*=|\/=)(?!=)/);
    if (am) writeCounts.set(am[1], (writeCounts.get(am[1]) ?? 0) + 1);
  }
  for (const [k, cnt] of writeCounts) if (cnt > 1) reassigned.add(k);

  return blk.body.map((raw) => {
    const indent = raw.match(/^[ \t]*/)?.[0] ?? '  ';
    let line = raw.trim();
    const sv = line.match(/^__SET_OR_VAR__\s+([a-z_][A-Za-z0-9_]*(?:\.[a-z_][A-Za-z0-9_]*|\[[^\]]+\])*)\s*=\s*(.+)$/);
    if (sv) {
      const target = sv[1];
      const rhs = fixTextPlusNonText(sv[2], env, fnRets);
      if (!target.includes('.') && !target.includes('[') && !declared.has(target)) {
        declared.add(target);
        env.set(target, inferExprCortexType(rhs, env, fnRets));
        line = `${reassigned.has(target) ? 'var' : 'let'} ${target} = ${rhs}`;
      } else {
        line = `${target} = ${rhs}`;
      }
      return indent + line;
    }
    const lv = line.match(/^(let|var)\s+([a-z_][A-Za-z0-9_]*)(?:\s*:\s*([^=]+))?\s*=\s*(.+)$/);
    if (lv) {
      const kw = reassigned.has(lv[2]) ? 'var' : lv[1];
      const rhs = fixTextPlusNonText(lv[4], env, fnRets);
      declared.add(lv[2]);
      env.set(lv[2], lv[3]?.trim() ?? inferExprCortexType(rhs, env, fnRets));
      return `${indent}${kw} ${lv[2]}${lv[3] ? `: ${lv[3].trim()}` : ''} = ${rhs}`;
    }
    return indent + fixTextPlusNonTextInStmt(line, env, fnRets);
  });
}

/** In Cortex `"count: " + n` where `n: int` is C0201; wrap non-text operand in `str(...)`. */
function fixTextPlusNonText(expr: string, env: Map<string, string>, fnRets: Map<string, string>): string {
  if (!expr.includes('"') || !expr.includes('+')) return expr;
  const parts = splitTopLevelPlus(expr);
  if (parts.length <= 1) return expr;
  const hasText = parts.some((p) => /^".*"$/.test(p.trim()) || inferExprCortexType(p, env, fnRets) === 'text');
  if (!hasText) return expr;
  return parts
    .map((p) => {
      const pt = p.trim();
      if (/^".*"$/.test(pt) || /^str\s*\(/.test(pt) || inferExprCortexType(pt, env, fnRets) === 'text') return pt;
      return `str(${pt})`;
    })
    .join(' + ');
}

function fixTextPlusNonTextInStmt(stmt: string, env: Map<string, string>, fnRets: Map<string, string>): string {
  const pm = stmt.match(/^print\s*\((.+)\)$/);
  if (pm) return `print(${fixTextPlusNonText(pm[1], env, fnRets)})`;
  const rm = stmt.match(/^return\s+(.+)$/);
  if (rm) return `return ${fixTextPlusNonText(rm[1], env, fnRets)}`;
  return stmt;
}

function splitTopLevelPlus(s: string): string[] {
  const res: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === '\\' && i + 1 < s.length) cur += s[++i];
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === '+' && depth === 0) {
      res.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) res.push(cur);
  return res;
}

/**
 * Compile a Cortex module with mixed-version support:
 *   1. Try strict `compile()` as written (or with `#!sdev cortex` normalized to line 1).
 *   2. If the file contains mixed-version constructs (v1, v2, `sdev:ai`, `#` comments,
 *      top-level statements), harmonize into Cortex and run `compile()`.
 */
export function compileCortexFlexible(opts: CompileOptions & { allowMissingHeader?: boolean }): CompileResult & { harmonizedSource?: string } {
  const raw = opts.source.replace(/^\uFEFF/, '');
  if (isCortex(raw) && !hasMixedVersionInCortex(raw)) {
    return compile({ ...opts, source: raw });
  }
  if (!isCortex(raw) && (opts.allowMissingHeader || hasCortexShebang(raw)) && !hasMixedVersionInCortex(raw)) {
    const strippedHeader = raw
      .split(/\r?\n/)
      .filter((l) => l.trim() !== '#!sdev cortex')
      .join('\n');
    const withMarker = `#!sdev cortex\n\n${strippedHeader.trimStart()}`;
    const direct = compile({ ...opts, source: withMarker });
    if (direct.ok) return { ...direct, harmonizedSource: withMarker };
  }
  if (hasMixedVersionInCortex(raw) || opts.allowMissingHeader) {
    const harmonized = harmonizeMixedCortex(raw);
    const res = compile({ ...opts, source: harmonized });
    if (res.ok) return { ...res, harmonizedSource: harmonized };
    // If direct compile had more specific diagnostics on a pure Cortex file, prefer direct
    if (isCortex(raw) && !hasMixedVersionInCortex(raw)) {
      return compile({ ...opts, source: raw });
    }
    return { ...res, harmonizedSource: harmonized };
  }
  return compile({ ...opts, source: raw });
}

// ── 3. Universal Structural Cortex + Mixed -> Normal sdev (v1) Transpiler ──

/**
 * Translate ANY Cortex or mixed-version (Cortex + v1 + v2 + `sdev:ai`) source
 * into canonical normal sdev (v1: `forge`, `conjure ... :: ... ;;`, `ponder`,
 * `speak`, `yield`) — never emitting `#!sdev v2`.
 *
 * Strategy:
 *   1. If strict or harmonized Cortex typechecks cleanly, use `LowererV1` on the
 *      checked AST for 100% exact Cortex semantics (types, effects, `?`, `match`).
 *   2. Otherwise (dynamic v1/v2 stdlib, closures, classes, UI/Canvas/Web, or
 *      untyped mixed code), structurally transpile Cortex items, `match`, `?`,
 *      `Schema { ... }`, `"{interp}"`, `sdev:ai`, and v2 blocks into normal sdev
 *      while keeping existing normal v1 sdev lines intact.
 */
export function translateCortexOrMixedToNormalSdev(
  rawSource: string,
  opts: { file?: string; readFile?: (relPath: string) => string | null } = {},
): string {
  const file = opts.file ?? 'main.sdev';
  // 1. Try direct AST-based lowering on valid Cortex
  const direct = lowerCheckedCortexToNormalSdev({ file, source: rawSource, readFile: opts.readFile });
  if (direct.ok && direct.source) return direct.source;

  // 2. Try harmonized mixed Cortex -> AST-based lowering to normal sdev
  if (hasMixedVersionInCortex(rawSource) || !isCortex(rawSource)) {
    const harmonized = harmonizeMixedCortex(rawSource);
    const harmLowered = lowerCheckedCortexToNormalSdev({ file, source: harmonized, readFile: opts.readFile });
    if (harmLowered.ok && harmLowered.source) return harmLowered.source;
  }

  // 3. Dynamic / untyped mixed-version fallback transpiler -> normal sdev (v1)
  return structuralMixedToNormalSdev(rawSource);
}

/**
 * A Cortex constant may use one declared further down; in normal sdev it has to
 * come after it. Only such constants move, to just below the last one they use.
 */
function constantsInOrder(lines: string[]): string[] {
  const out = [...lines];
  const parse = (line: string) => /^const\s+([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)(.+)$/.exec(bareCodeLine(line));
  // Enough rounds for any order; constants that use each other would go round for ever.
  const count = lines.filter((line) => parse(line)).length;
  for (let round = 0; round < count * count; round++) {
    const places = new Map<string, number>();
    out.forEach((line, i) => { const m = parse(line); if (m) places.set(m[1], i); });
    const moved = out.findIndex((line, i) => {
      const uses = parse(line)?.[2].match(/(?<![.\w])[A-Za-z_]\w*/g) ?? [];
      const last = Math.max(-1, ...uses.map((name) => places.get(name) ?? -1));
      if (last <= i) return false;
      out.splice(last, 0, ...out.splice(i, 1));
      return true;
    });
    if (moved < 0) break;
  }
  return out;
}

function structuralMixedToNormalSdev(rawSource: string): string {
  const aside = setTextsAside(rawSource.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  const lines = constantsInOrder(aside.source.split('\n'));
  const out: string[] = [];
  const usedHelpers = new Helpers(ownNames(aside.source));
  const schemas = new Set<string>(['Error']);
  let hasMainFn = false;
  let callsMainExplicitly = false;
  let tmpId = 0;

  type Frame = 'fn' | 'schema' | 'enum' | 'match' | 'block' | 'v1block';
  const stack: { kind: Frame; name?: string; matchVar?: string; enumCases?: string[]; firstArm?: boolean }[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const indent = raw.match(/^[ \t]*/)?.[0] ?? '';
    const trimmed = raw.trim();

    if (!trimmed) {
      out.push('');
      continue;
    }
    if (/^(?:#!sdev\b|!#ai\b|#!dialect\b)/.test(trimmed)) continue;
    if (trimmed.startsWith('//') || trimmed.startsWith('#')) {
      out.push(raw);
      continue;
    }

    const top = stack[stack.length - 1];

    // Inside `schema Name { ... }` — drop field type declarations
    if (top?.kind === 'schema') {
      if (trimmed === '}') stack.pop();
      continue;
    }

    // Inside `enum Name { Case1 ... }`
    if (top?.kind === 'enum') {
      if (trimmed === '}') {
        const f = stack.pop()!;
        const entries = (f.enumCases ?? []).map((c) => `${v1Quote(c)}: ${v1Quote(`${f.name}.${c}`)}`);
        out.push(`fixed ${f.name} be { ${entries.join(', ')} }`);
      } else {
        const caseName = bareCodeLine(trimmed).trim();
        if (/^[A-Z][A-Za-z0-9_]*$/.test(caseName)) top.enumCases?.push(caseName);
      }
      continue;
    }

    // Inside `match subj { pattern => ... }`
    if (top?.kind === 'match') {
      if (trimmed === '}') {
        stack.pop();
        out.push(`${indent};;`);
        continue;
      }
      const armM = trimmed.match(/^(.+?)\s*=>\s*(.+)$/);
      if (armM) {
        const pat = armM[1].trim();
        const rhs = armM[2].trim();
        const mv = top.matchVar!;
        const kw = top.firstArm ? 'ponder' : ';; otherwise ponder';
        top.firstArm = false;

        let cond: string | null = null;
        let bindLine: string | null = null;
        let pm: RegExpMatchArray | null;
        if ((pm = pat.match(/^Ok\s*\(\s*([A-Za-z_]\w*)\s*\)$/))) {
          usedHelpers.add('cx__is_ok');
          usedHelpers.add('cx__ok_val');
          cond = `cx__is_ok(${mv})`;
          bindLine = `${indent}  forge ${pm[1]} be cx__ok_val(${mv})`;
        } else if ((pm = pat.match(/^Err\s*\(\s*([A-Za-z_]\w*)\s*\)$/))) {
          usedHelpers.add('cx__is_ok');
          usedHelpers.add('cx__err_val');
          cond = `isnt cx__is_ok(${mv})`;
          bindLine = `${indent}  forge ${pm[1]} be cx__err_val(${mv})`;
        } else if (pat === '_') {
          cond = null;
        } else if (pat === 'none' || pat === 'void') {
          cond = `${mv} equals void`;
        } else if (/^[A-Z]\w*\.[A-Z]\w*$/.test(pat)) {
          cond = `${mv} equals ${v1Quote(pat)}`;
        } else {
          cond = `${mv} equals ${transformMixedExpr(pat, schemas, usedHelpers)}`;
        }

        if (cond === null) {
          out.push(`${indent};; otherwise ::`);
        } else {
          out.push(`${indent}${kw} ${cond} ::`);
        }
        if (bindLine) out.push(bindLine);
        if (rhs === '{') {
          stack.push({ kind: 'block' });
        } else {
          out.push(`${indent}  ${transformSingleMixedStmt(rhs, schemas, usedHelpers)}`);
        }
        continue;
      }
    }

    // Schema / Enum declarations
    let m: RegExpMatchArray | null;
    if ((m = trimmed.match(/^schema\s+([A-Z][A-Za-z0-9_]*)\s*\{$/))) {
      schemas.add(m[1]);
      stack.push({ kind: 'schema', name: m[1] });
      continue;
    }
    if ((m = trimmed.match(/^enum\s+([A-Z][A-Za-z0-9_]*)\s*\{$/))) {
      stack.push({ kind: 'enum', name: m[1], enumCases: [] });
      continue;
    }

    // Block closers: `}`, `end`, `;;`
    if (trimmed === '}' || trimmed === 'end') {
      const popped = stack.pop();
      if (popped?.kind === 'block' && stack[stack.length - 1]?.kind === 'match') {
        // arm block inside match closed — don't emit `;;` yet; match closes on outer `}`
        continue;
      }
      out.push(`${indent};;`);
      continue;
    }
    if (trimmed === ';;') {
      if (stack[stack.length - 1]?.kind === 'v1block') stack.pop();
      out.push(`${indent};;`);
      continue;
    }

    // `} else if ... {`, `} :? ... {`, `else if ...`
    if (
      (m = trimmed.match(/^\}\s*(?:else\s+if|:\?)\s+(.+?)\s*\{$/)) ||
      (m = trimmed.match(/^else\s+if\s+(.+?)(?:\s*\{|\s*:)?$/))
    ) {
      out.push(`${indent};; otherwise ponder ${transformMixedExpr(m[1], schemas, usedHelpers)} ::`);
      continue;
    }
    if (/^\}\s*(?:else|:)\s*\{$/.test(trimmed) || /^else(?:\s*\{|\s*:)?$/.test(trimmed)) {
      out.push(`${indent};; otherwise ::`);
      continue;
    }

    // Cortex `fn name(a: T, b: U) -> R effects [...] {` or `f name(a, b) {` or `to name with a b`
    if ((m = trimmed.match(/^fn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)(?:\s*->\s*[^{]+?)?\s*\{$/))) {
      const fnName = m[1];
      if (fnName === 'main') hasMainFn = true;
      const params = m[2]
        .split(',')
        .map((p) => p.trim().split(/\s*:\s*/)[0].trim())
        .filter(Boolean);
      stack.push({ kind: 'fn', name: fnName });
      out.push(`${indent}conjure ${fnName}(${params.join(', ')}) ::`);
      continue;
    }
    if ((m = trimmed.match(/^f\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\{$/))) {
      if (m[1] === 'main') hasMainFn = true;
      stack.push({ kind: 'fn', name: m[1] });
      out.push(`${indent}conjure ${m[1]}(${m[2].trim()}) ::`);
      continue;
    }
    if ((m = trimmed.match(/^to\s+([A-Za-z_]\w*)(?:\s+with\s+(.+)|\s*\(([^)]*)\))?$/))) {
      if (m[1] === 'main') hasMainFn = true;
      const params = m[3] !== undefined ? m[3].trim() : (m[2] ? m[2].trim().split(/[\s,]+/).join(', ') : '');
      stack.push({ kind: 'fn', name: m[1] });
      out.push(`${indent}conjure ${m[1]}(${params}) ::`);
      continue;
    }

    // Match opener: `match expr {`
    if ((m = trimmed.match(/^match\s+(.+?)\s*\{$/))) {
      const mv = `__m${++tmpId}`;
      const hoisted = hoistTryOperators(transformMixedExpr(m[1], schemas, usedHelpers), indent, usedHelpers, () => `__q${++tmpId}`);
      out.push(...hoisted.pre);
      out.push(`${indent}forge ${mv} be ${hoisted.expr}`);
      stack.push({ kind: 'match', matchVar: mv, firstArm: true });
      continue;
    }

    // Cortex / v2 / sdev:ai control flow openers: `if ... {`, `? ... {`, `for x in a..b {`, `for each x in xs`, `while ... {`, `w ... {`
    if ((m = trimmed.match(/^(?:if|\?)\s+(.+?)(?:\s*\{|\s*:)?$/)) && !trimmed.endsWith('::')) {
      stack.push({ kind: 'block' });
      out.push(`${indent}ponder ${transformMixedExpr(m[1], schemas, usedHelpers)} ::`);
      continue;
    }
    if ((m = trimmed.match(/^(?:while|w)\s+(.+?)(?:\s*\{|\s*:)?$/)) && !trimmed.endsWith('::')) {
      stack.push({ kind: 'block' });
      out.push(`${indent}cycle ${transformMixedExpr(m[1], schemas, usedHelpers)} ::`);
      continue;
    }
    if ((m = trimmed.match(/^(?:for(?:\s+each)?|each)\s+([A-Za-z_]\w*)\s+in\s+(.+?)(?:\s*\{|\s*:)?$/)) && !trimmed.endsWith('::')) {
      stack.push({ kind: 'block' });
      const rangeM = m[2].trim().match(/^(.+?)\s*\.\.\s*(.+)$/);
      if (rangeM) {
        const lo = transformMixedExpr(rangeM[1], schemas, usedHelpers);
        const hi = transformMixedExpr(rangeM[2], schemas, usedHelpers);
        out.push(`${indent}iterate ${m[1]} through range(${lo}, (${hi}) + 1) ::`);
      } else {
        out.push(`${indent}iterate ${m[1]} through ${transformMixedExpr(m[2], schemas, usedHelpers)} ::`);
      }
      continue;
    }

    if (trimmed.endsWith('::')) {
      if (!/^;;/.test(trimmed) && !/^otherwise\b/.test(trimmed) && !/^rescue\b/.test(trimmed) && !/^ensure\b/.test(trimmed)) {
        stack.push({ kind: 'v1block' });
      }
      out.push(raw);
      continue;
    }

    if (/^main\s*\(\s*\)$/.test(trimmed) && stack.length === 0) {
      callsMainExplicitly = true;
    }

    const stmtTranslated = transformSingleMixedStmtWithHoist(trimmed, indent, schemas, usedHelpers, () => `__q${++tmpId}`);
    out.push(...stmtTranslated);
  }

  while (stack.length > 0) {
    stack.pop();
    out.push(';;');
  }

  if (hasMainFn && !callsMainExplicitly) {
    usedHelpers.add('cx__is_ok');
    usedHelpers.add('cx__err_val');
    out.push('');
    out.push('forge __main_r be main()');
    out.push('ponder isTome(__main_r) also has(__main_r, "ok") also isnt cx__is_ok(__main_r) ::');
    out.push('  forge __main_e be cx__err_val(__main_r)');
    out.push('  hurl "error " + str(__main_e["code"]) + ": " + str(__main_e["message"])');
    out.push(';;');
  }

  const body = putTextsBack(out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), aside, (text, readsNames) => {
    if (!readsNames || text.quote !== '"' || text.prefix) return text.raw;
    const plain = onOneLine(text);
    const expanded = expandCortexTextInterpolations(plain);
    if (expanded !== plain) usedHelpers.add('cx__str');
    return expanded;
  });

  const preludeLines = usedHelpers.sources();
  return [...(preludeLines.length ? [...preludeLines, ''] : []), body].join('\n') + '\n';
}

function transformSingleMixedStmt(
  trimmed: string,
  schemas: Set<string>,
  usedHelpers: Helpers,
): string {
  const lines = transformSingleMixedStmtWithHoist(trimmed, '', schemas, usedHelpers, () => '__q_inline');
  return lines.join('\n');
}

function transformSingleMixedStmtWithHoist(
  trimmed: string,
  indent: string,
  schemas: Set<string>,
  usedHelpers: Helpers,
  nextTemp: () => string,
): string[] {
  let m: RegExpMatchArray | null;

  // Already normal v1 sdev statements: keep normal sdev intact!
  if (/^(?:forge|fixed)\s+[A-Za-z_]\w*\s+be\s+/.test(trimmed)) {
    return [indent + trimmed];
  }
  if (/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[[^\]]+\])*\s+be\s+/.test(trimmed)) {
    return [indent + trimmed];
  }
  if (/^(?:yield\b|yeet$|skip$|hurl\s+|speak\s*\(|summon\s+)/.test(trimmed)) {
    return [indent + trimmed];
  }

  // Cortex / sdev:ai / JS declarations: `const x: T = e`, `let x: T = e`, `var x: T = e`, `v x = e`, `k x = e`
  if ((m = trimmed.match(/^(const|k)\s+([A-Za-z_]\w*)(?:\s*:\s*[^=]+)?\s*=\s*(.+)$/))) {
    const h = hoistTryOperators(transformMixedExpr(m[3], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    return [...h.pre, `${indent}fixed ${m[2]} be ${h.expr}`];
  }
  if ((m = trimmed.match(/^(?:let|var|v)\s+([A-Za-z_]\w*)(?:\s*:\s*[^=]+)?\s*=\s*(.+)$/))) {
    const h = hoistTryOperators(transformMixedExpr(m[2], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    return [...h.pre, `${indent}forge ${m[1]} be ${h.expr}`];
  }
  if ((m = trimmed.match(/^set\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[[^\]]+\])*)\s+to\s+(.+)$/))) {
    const h = hoistTryOperators(transformMixedExpr(m[2], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    const kw = m[1].includes('.') || m[1].includes('[') ? `${m[1]} be` : `forge ${m[1]} be`;
    return [...h.pre, `${indent}${kw} ${h.expr}`];
  }

  // Compound & plain assignment: `x += e`, `x = e`
  if ((m = trimmed.match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[[^\]]+\])*)\s*(\+=|-=|\*=|\/=)\s*(.+)$/))) {
    const op = m[2][0];
    const h = hoistTryOperators(transformMixedExpr(m[3], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    return [...h.pre, `${indent}${m[1]} be ${m[1]} ${op} (${h.expr})`];
  }
  if ((m = trimmed.match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[[^\]]+\])*)\s*=\s*(?!=)(.+)$/))) {
    const h = hoistTryOperators(transformMixedExpr(m[2], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    return [...h.pre, `${indent}${m[1]} be ${h.expr}`];
  }

  // Return / break / continue / panic / print / say / p
  if ((m = trimmed.match(/^(?:return|r)(?:\s+(.+))?$/))) {
    if (!m[1]?.trim()) return [`${indent}yield void`];
    const h = hoistTryOperators(transformMixedExpr(m[1], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    return [...h.pre, `${indent}yield ${h.expr}`];
  }
  if (trimmed === 'break' || trimmed === 'brk') return [`${indent}yeet`];
  if (trimmed === 'continue' || trimmed === 'next') return [`${indent}skip`];
  if ((m = trimmed.match(/^panic\s*\((.+)\)$/))) {
    const h = hoistTryOperators(transformMixedExpr(m[1], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    return [...h.pre, `${indent}hurl ${h.expr}`];
  }
  if ((m = trimmed.match(/^(?:print|p)\s*\((.*)\)$/))) {
    const h = hoistTryOperators(transformMixedExpr(m[1], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    return [...h.pre, `${indent}speak(${h.expr})`];
  }
  if ((m = trimmed.match(/^say\s+(.+)$/))) {
    const h = hoistTryOperators(transformMixedExpr(m[1], schemas, usedHelpers), indent, usedHelpers, nextTemp);
    return [...h.pre, `${indent}speak(${h.expr})`];
  }

  // Standalone expression (e.g. `fs.write_text(...)?`, function call)
  const h = hoistTryOperators(transformMixedExpr(trimmed, schemas, usedHelpers), indent, usedHelpers, nextTemp);
  return [...h.pre, `${indent}${h.expr}`];
}

function transformMixedExpr(rawExpr: string, schemas: Set<string>, usedHelpers: Helpers): string {
  let e = textsReadNames(rawExpr.trim());
  // `todo: Type` -> `cx__todo("Type")`
  e = e.replace(/\btodo\s*:\s*([A-Za-z_][A-Za-z0-9_[\], ?]*)/g, (_m, t) => {
    usedHelpers.add('cx__todo');
    return `cx__todo(${v1Quote(String(t).trim())})`;
  });
  // Schema record construction `SchemaName { a: 1, b: 2 }` -> `{ "a": 1, "b": 2 }`
  e = e.replace(/\b([A-Z][A-Za-z0-9_]*)\s*\{([^{}]*)\}/g, (full, typeName: string, body: string) => {
    if (!schemas.has(typeName) && !/^\s*[a-z_]\w*\s*:/.test(body)) return full;
    const normalizedFields = body.replace(/(^|,)\s*([a-z_][A-Za-z0-9_]*)\s*:/g, '$1 "$2":');
    return `{${normalizedFields}}`;
  });
  // Plain record literals `{ a: 1, b: 2 }` -> `{ "a": 1, "b": 2 }`
  e = e.replace(/\{([^{}"]*[a-z_][A-Za-z0-9_]*\s*:[^}]*)\}/g, (_full, body: string) => {
    const normalizedFields = body.replace(/(^|,)\s*([a-z_][A-Za-z0-9_]*)\s*:/g, '$1 "$2":');
    return `{${normalizedFields}}`;
  });
  // `Ok(...)` / `Err(...)` -> interoperable Result tomes
  if (/\bOk\s*\(/.test(e)) {
    usedHelpers.add('cx__ok');
    e = e.replace(/\bOk\s*\(/g, 'cx__ok(');
  }
  if (/\bErr\s*\(/.test(e)) {
    usedHelpers.add('cx__err_wrap');
    e = e.replace(/\bErr\s*\(/g, 'cx__err_wrap(');
  }
  // Cortex builtins
  e = e
    .replace(V1_NAME_CALL, (name) => usedHelpers.cortex(name))
    .replace(/\bfs\.read_text\s*\(([^)]+)\)/g, (_m, p) => {
      usedHelpers.add('cx__fs_read');
      return `cx__fs_read(${p}, ["*"])`;
    })
    .replace(/\bfs\.write_text\s*\(([^,]+),([^)]+)\)/g, (_m, p, b) => {
      usedHelpers.add('cx__fs_write');
      return `cx__fs_write(${p},${b}, ["*"])`;
    })
    .replace(/([A-Za-z_]\w*)\.unwrap_or\s*\(([^)]*)\)/g, (_m, obj, d) => {
      usedHelpers.add('cx__unwrap_or');
      return `cx__unwrap_or(${obj}, ${d})`;
    })
    .replace(/([A-Za-z_]\w*)\.is_ok\s*\(\s*\)/g, (_m, obj) => {
      usedHelpers.add('cx__is_ok');
      return `cx__is_ok(${obj})`;
    })
    .replace(/([A-Za-z_]\w*)\.is_err\s*\(\s*\)/g, (_m, obj) => {
      usedHelpers.add('cx__is_ok');
      return `(isnt cx__is_ok(${obj}))`;
    });

  // Enum values `EnumName.CaseName` -> `"EnumName.CaseName"`
  e = replaceOutsideStrings(e, (seg) =>
    seg.replace(/\b([A-Z][A-Za-z0-9_]*)\.([A-Z][A-Za-z0-9_]*)\b/g, '"$1.$2"')
  );

  return exprOpsToV1(e);
}

/** Hoist postfix `call(...)?` error-propagation expressions into `forge __q ... ponder isnt cx__is_ok(__q)`. */
function hoistTryOperators(
  expr: string,
  indent: string,
  usedHelpers: Helpers,
  nextTemp: () => string,
): { pre: string[]; expr: string } {
  const pre: string[] = [];
  let cur = expr;
  // Match `<ident_or_call>(...)?` outside strings
  for (let guard = 0; guard < 8; guard++) {
    const pos = findUnquotedPostfixQuestion(cur);
    if (pos < 0) break;
    const start = findCallExprStartBefore(cur, pos - 1);
    if (start < 0) break;
    const subExpr = cur.slice(start, pos);
    const q = nextTemp();
    usedHelpers.add('cx__is_ok');
    usedHelpers.add('cx__ok_val');
    pre.push(`${indent}forge ${q} be ${subExpr}`);
    pre.push(`${indent}ponder isnt cx__is_ok(${q}) ::`);
    pre.push(`${indent}  yield ${q}`);
    pre.push(`${indent};;`);
    cur = cur.slice(0, start) + `cx__ok_val(${q})` + cur.slice(pos + 1);
  }
  return { pre, expr: cur };
}

function findUnquotedPostfixQuestion(s: string): number {
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '?' && i > 0 && /[)\w\]]/.test(s[i - 1])) return i;
  }
  return -1;
}

function findCallExprStartBefore(s: string, endIdx: number): number {
  let i = endIdx;
  if (s[i] === ')') {
    let depth = 1;
    i--;
    let quote: string | null = null;
    while (i >= 0 && depth > 0) {
      const c = s[i];
      if (quote) {
        if (c === quote && s[i - 1] !== '\\') quote = null;
        i--;
        continue;
      }
      if (c === '"' || c === "'") { quote = c; i--; continue; }
      if (c === ')') depth++;
      else if (c === '(') depth--;
      i--;
    }
  }
  while (i >= 0 && /[A-Za-z0-9_.]/.test(s[i])) i--;
  return i + 1 <= endIdx ? i + 1 : -1;
}
