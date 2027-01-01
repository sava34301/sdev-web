import { withoutBoardBlocks } from './boards';
/**
 * Does this file need the agent at all?
 *
 * Parsing alone is not proof of intent: `terminal "hi"` parses fine in v1 and
 * silently does nothing. So the sense check looks for lines that parse but
 * clearly mean something else, as well as lines that do not parse.
 */
import { Lexer } from '@/lang/core/lexer';
import { Parser } from '@/lang/core/parser';
import { Interpreter } from '@/lang/runtime/interpreter';
import { createGraphicsBuiltins } from '@/lang/stdlib/graphics';
import { TokenType } from '@/lang/core/tokens';
import { baseWordMap, CANONICAL, type Intent } from './vocabulary';
import { KEYWORD_TOKEN_BY_WORD } from '@/lang/core/keywords';
import { sdevDefinedNames, sdevValidateSyntax, sdevMathRequest, sdevTaskRequest } from './sdev-engine';
import { hasCortexShebang, hasCortexSyntax, hasMixedVersionInCortex } from '../cortex/mixed';

export interface Sense {
  parses: boolean;
  suspicious: boolean;
  reasons: string[];
  /** parses, defines every name it uses, and only differs in style */
  working?: boolean;
}

export function parseError(source: string): string | null {
  try { new Parser(new Lexer(source).tokenize()).parse(); return null; }
  catch (e) { return e instanceof Error ? e.message : String(e); }
}

export function parses(source: string): boolean {
  try {
    new Parser(new Lexer(source).tokenize()).parse();
    return true;
  } catch {
    const v2 = sdevValidateSyntax(source);
    return v2 !== null && v2.valid;
  }
}

let builtinCache: Set<string> | null = null;
let runtimeCache: Set<string> | null = null;
const WEB_CONTEXT_ONLY_NAMES = new Set([
  'a', 'b', 'i', 'p', 'q', 's', 'u', 'g',
  'output', 'var', 'sub', 'show',
]);
/** names the interpreter itself defines (speak, print, len, …) — without the window toolkit */
function runtimeNames(): Set<string> {
  if (!runtimeCache) {
    try {
      const env = new Interpreter(() => {}, { bindWeb: false }).getGlobalEnv();
      runtimeCache = new Set([...env.ownKeys()].filter((k) => !WEB_CONTEXT_ONLY_NAMES.has(k)));
    } catch { runtimeCache = new Set(); }
  }
  return runtimeCache;
}
/** every name the runtime provides before the first line runs */
export function builtinNames(): Set<string> {
  if (!builtinCache) {
    try {
      builtinCache = new Set(runtimeNames());
      // the window toolkit (window, button, label, uiget, …) is there in the IDE too
      for (const n of ['window','endwindow','row','endrow','column','endcolumn','group','endgroup','tabs','endtabs','tab','endtab','heading','label','paragraph','image','divider','spacer','progress','button','textarea','checkbox','slider','select','table','menu','endmenu','menuitem','uiget','uiset','ui_get','ui_set','show','alert']) builtinCache.add(n);
      // graphics / turtle builtins available in the IDE runtime
      try {
        const gfx = createGraphicsBuiltins(
          () => {},
          () => ({ x: 0, y: 0, angle: 0, penDown: true, color: '#000', width: 1 }),
          () => {},
        );
        for (const k of gfx.keys()) builtinCache.add(k);
      } catch { /* best-effort */ }
      // v2 seed-VM builtins
      for (const n of ['mklist','ord','chr','substr','i2f','f2i','fneg','fabs','fsqrt','fsin','fcos','ftan','fexp','flog','fpow','fbyte','fceil','ffloor','fround','read_file','write_file','http_get','num','nothing']) builtinCache.add(n);
    } catch { builtinCache = new Set(); }
  }
  return builtinCache;
}

const NAME = '[\\p{L}_][\\p{L}\\p{N}_]*';
const NAMES = `${NAME}(?:\\s*,\\s*${NAME})*`;

/**
 * `fixed limit be 20`, `const a, b be [1, 2]`: a constant. `fixed` and `const`
 * are ordinary names anywhere else, so only this shape counts, as in the parser.
 */
const CONSTANT = `(?:fixed|const)\\s+${NAMES}\\s*(?:be\\b|=(?!=)|:(?!:))`;
export const CONSTANT_LINE = new RegExp(`^\\s*${CONSTANT}`, 'u');

/** names the file itself introduces: variables, functions, parameters, loop variables, kinds */
export function definedNames(source: string): Set<string> {
  const out = new Set<string>();
  const add = (re: RegExp, group = 1) => { for (const m of source.matchAll(re)) if (m[group]) out.add(m[group]); };
  add(new RegExp(`\\b(?:set|let|forge|var|const|kind|class|conjure|to|func|function|fn|def|as|catch|rescue|import|use|summon|feature|facet|refine|augment)\\s+(${NAME})`, 'gu'));
  // constants, and several names at once: `forge a, b be [1, 2]`
  for (const m of source.matchAll(new RegExp(`\\b(?:${CONSTANT}|(?:forge|let|var|set)\\s+${NAMES}\\s*(?:be\\b|to\\b|=(?!=)))`, 'gu'))) {
    const list = m[0].replace(/^\S+\s+/, '').match(new RegExp(`^${NAMES}`, 'u'))?.[0] ?? '';
    for (const w of list.split(/[\s,]+/)) if (w) out.add(w);
  }
  add(new RegExp(`\\bfor\\s+(?:each\\s+)?(${NAME})`, 'gu'));
  add(new RegExp(`\\bfor\\s+(?:each\\s+)?${NAME}\\s*,\\s*(${NAME})`, 'gu'));
  add(new RegExp(`^\\s*(${NAME})\\s*(?:=|\\+=|-=|\\*=|/=)(?!=)`, 'gmu'));
  // parameters: `with a b c`, `with a, b`, `(a, b)` after a declaration
  for (const m of source.matchAll(new RegExp(`\\bwith\\s+([^\\n:{]+)`, 'gu'))) {
    for (const w of m[1].split(/[\s,]+/)) if (new RegExp(`^${NAME}$`, 'u').test(w)) out.add(w);
  }
  const fnHeadRe = new RegExp(`\\b(?:to|conjure|forge|func|function|fn|def|refine|augment)\\s+${NAME}\\s*\\(`, 'gu');
  const identRe = new RegExp(NAME, 'gu');
  for (const m of source.matchAll(fnHeadRe)) {
    let depth = 1;
    let i = m.index! + m[0].length;
    const start = i;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      i++;
    }
    const paramSrc = source.slice(start, depth === 0 ? i - 1 : i).replace(/(["'])(?:\\.|(?!\1).)*\1/g, ' ');
    for (const id of paramSrc.matchAll(identRe)) out.add(id[0]);
  }
  add(new RegExp(`\\b(?:iterate|within|spell|lambda|essence|rescue|except|alias)\\s+(${NAME})`, 'gu'));
  add(new RegExp(`\\b(?:iterate|for)\\s+${NAME}\\s*,\\s*(${NAME})`, 'gu'));
  // lambdas `(a, b) =>` / `x =>` / sdev's own `(a, b) ->` / `x ->`
  for (const m of source.matchAll(new RegExp(`\\(([^()]*)\\)\\s*(?:=>|->)|(${NAME})\\s*(?:=>|->)`, 'gu'))) {
    for (const w of (m[1] ?? m[2] ?? '').split(/[\s,]+/)) if (w) out.add(w);
  }
  return out;
}

/**
 * Bare words the file uses that nothing defines — the tell-tale of plain
 * language written as code ("calculate", "reverse", "hello"). Properties
 * (`a.b`) and record keys (`{ key: 1 }`) are not counted.
 */
export function unknownNames(source: string, known?: ReadonlySet<string>): string[] {
  let tokens: { type: string; value: unknown; line?: number }[];
  try { tokens = new Lexer(source).tokenize() as unknown as { type: string; value: unknown; line?: number }[]; } catch { return []; }
  const defined = definedNames(source);
  let sdevDefined: Set<string> | null = null;
  const builtins = builtinNames();
  const isWebProgram = /\b(?:page|endpage|html_\w+|open_\w+)\s*\(/.test(source);
  const out = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== TokenType.IDENTIFIER) continue;
    const name = String(t.value);
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    if (prev && (String(prev.value) === '.' || prev.type === 'DOT')) continue;
    if (next && (next.type === 'COLON' || String(next.value) === ':') ) continue;
    if (/[^\x00-\x7F]/.test(name)) continue;
    if (['end', 'else', 'self', 'this', 'me', 'super', 'to', 'with', 'each', 'of', 'from', 'by', 'step', 'more', 'less', 'essence', 'value', 'capture', 'nothing', 'when', 'requires', 'excludes', 'feature', 'facet', 'refine', 'augment'].includes(name)) continue;
    if (name === 'ref' && next && next.type === TokenType.IDENTIFIER && next.line === t.line) continue;
    if (name === 'call' && next && next.type === TokenType.IDENTIFIER && tokens[i + 2]?.type === TokenType.LPAREN) continue;
    if (name === 'make' && (!next || (next.line ?? 0) > (t.line ?? 0) || next.value === 'with' || next.value === 'capture')) continue;
    if ((name === 'fixed' || name === 'const') && next?.type === TokenType.IDENTIFIER
      && ([TokenType.BE, TokenType.COMMA, TokenType.COLON] as string[]).includes(tokens[i + 2]?.type)) continue;
    if (defined.has(name) || builtins.has(name) || known?.has(name)) continue;
    if (isWebProgram && WEB_CONTEXT_ONLY_NAMES.has(name)) continue;
    if (sdevDefined === null) sdevDefined = new Set(sdevDefinedNames(source) ?? []);
    if (sdevDefined.has(name)) continue;
    out.add(name);
  }
  return [...out];
}

const NON_CANONICAL_HEAD = (() => {
  const map = baseWordMap();
  const out = new Map<string, Intent>();
  for (const [word, intent] of map) if (word !== CANONICAL[intent]) out.set(word, intent);
  return out;
})();

/**
 * sdev's own spellings are never "another way of writing" something:
 * every keyword the lexer accepts (forge, conjure, ponder, yield, let, fn, …)
 * and every function the runtime defines (speak, print, …) is real sdev.
 */
export function isSdevWord(word: string, line = ''): boolean {
  if (Object.prototype.hasOwnProperty.call(KEYWORD_TOKEN_BY_WORD, word)) return true;
  // a runtime function only counts when the line really calls it: `speak(x)`, not `shout "hi"`
  return runtimeNames().has(word) && new RegExp(`^${word}\\s*\\(`, 'i').test(line);
}

/** a line with its strings and sdev's `::` / `;;` block marks taken out */
function codeOnly(line: string): string {
  return line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/::|;;/g, ' ');
}

/** reasons that only say the file is written in another style — not that it means something else */
const STYLE_ONLY = /several statements on one line|looks like an assignment written another way/;

/**
 * `known` holds names defined outside this file (other project files, linked
 * libraries), so calls into them count as defined.
 */
export function isCortexSource(source: string): boolean {
  return hasCortexShebang(source);
}

export function isPureCortexSource(source: string): boolean {
  const first = source.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0]?.trim() ?? '';
  return first === '#!sdev cortex' && !hasMixedVersionInCortex(source);
}

export function senseFile(source: string, extra?: Map<string, Intent>, known?: ReadonlySet<string>): Sense {
  if (isPureCortexSource(source)) {
    return { parses: true, suspicious: false, reasons: [], working: true };
  }
  if (hasCortexSyntax(source)) {
    return {
      parses: false,
      suspicious: true,
      reasons: ['contains sdev Cortex or mixed-version constructs'],
      working: false,
    };
  }
  const reasons: string[] = [];
  const lines = source.split('\n');
  const defined = new Set([...definedNames(source)].map((n) => n.toLowerCase()));

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const head = line.split(/[\s(]+/)[0].toLowerCase();
    const canonicalHead = line === ';;' || line === '}' || isSdevWord(head, line);
    if (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(head) && /[^\x00-\x7F]/.test(head)
      && !defined.has(head) && !builtinNames().has(head) && !known?.has(head)
      && !FIELD_LINE.test(line) && !canonicalHead) {
      reasons.push(`line ${i + 1}: "${head}" is not canonical sdev`);
      continue;
    }
    if (!canonicalHead && ((head !== 'say' && sdevMathRequest(line) !== null) || sdevTaskRequest(line) !== null)) {
      reasons.push(`line ${i + 1}: a calculation asked for in words`);
      continue;
    }
    // `result be result + ch` assigns the file's own variable `result`; it is
    // not the word `result` (return) written another way.
    const ownVariable = defined.has(head) && /^[\p{L}_][\p{L}\p{N}_]*\s*(?:be\b|=(?!=)|[+\-*/]=|\[|\.)/iu.test(line)
      // and `tell("x")` calls the file's own function `tell`
      || /^[\p{L}_][\p{L}\p{N}_]*$/u.test(head) && new RegExp(`^${head}\\s*\\(`, 'iu').test(line) && new RegExp(`^\\s*to\\s+${head}(?![\\p{L}\\p{N}_])`, 'imu').test(source);
    if (((NON_CANONICAL_HEAD.has(head) && !isSdevWord(head, line)) || extra?.has(head)) && !ownVariable) {
      reasons.push(`line ${i + 1}: "${head}" is not canonical sdev`);
      continue;
    }
    // `ask name` / `set x to ask` parse, but only input() actually reads a line.
    if (head === 'ask' || /\bto\s+ask\b/i.test(line)) {
      reasons.push(`line ${i + 1}: asks for input in words`);
      continue;
    }
    if (/^[\p{L}\p{N}_]+\s+(?:will be|becomes|gets|is now|should be|shall be|=|:=|<-)\s+/iu.test(line)) {
      reasons.push(`line ${i + 1}: looks like an assignment written another way`);
    }
    if (/;\s*\S/.test(codeOnly(line))) reasons.push(`line ${i + 1}: several statements on one line`);

    // Plain English written as code: three or more bare words with no call,
    // no quotes and no operators. It may parse, but it means nothing.
    const knownHead = baseWordMap().has(head) || extra?.has(head) || CONSTANT_LINE.test(line);
    if (!knownHead && /^[\p{L}_][\p{L}\p{N}_]*(?:\s+[\p{L}\p{N}_]+){2,}$/u.test(line)) {
      reasons.push(`line ${i + 1}: reads like a sentence, not a statement`);
    }
    // "say to terminal x" — the destination is spelled out in words.
    if (/\b(?:to|on|in|into|out)\s+(?:the\s+)?(?:terminal|console|screen|display|stdout)\b/i.test(codeOnly(line))) {
      reasons.push(`line ${i + 1}: names the output destination in words`);
    }
    // "call greet with 2" (but not v2 indirect call `call fn(x)`)
    if (/^(?:call|run|invoke|execute|use)\s+[\p{L}\p{N}_]+/iu.test(line) && !/^call\s+[\p{L}_][\p{L}\p{N}_]*\s*\(/iu.test(line)) {
      reasons.push(`line ${i + 1}: a call written in words`);
    }
  }

  // A line that opens with a word nothing defines is a sentence, not code.
  const unknown = new Set(unknownNames(source, known));
  if (unknown.size) {
    for (let i = 0; i < lines.length; i++) {
      const head = lines[i].trim().match(/^[\p{L}_][\p{L}\p{N}_]*/u)?.[0];
      if (head && unknown.has(head)) reasons.push(`line ${i + 1}: "${head}" is not defined anywhere`);
    }
    if (!reasons.length) reasons.push(`uses names nothing defines: ${[...unknown].slice(0, 5).join(', ')}`);
  }

  const ok = parses(source);
  // A file that parses, uses only names it defines, and is merely written in
  // another style is working code — it must reach the compiler as written.
  const working = ok && unknown.size === 0 && reasons.every((r) => STYLE_ONLY.test(r));
  return { parses: ok, suspicious: !ok || (reasons.length > 0 && !working), reasons, working };
}

const FIELD_LINE = /^\s*[\p{L}_][\p{L}\p{N}_]*\s+is\s+\(?(?:number|integer|decimal|float|text|truth|tome|anything|(?:maybe|list|channel|task|shared|function|any)\s+[\p{L}(]|\p{Lu}[\p{L}\p{N}_]*)/u;

/**
 * For files the v1 parser cannot judge (sdev v2): does a line open with a
 * word that is plainly not sdev — `terminal x`, `output Hello`, `ask name`?
 * Those still compile as a bare expression, so compiling is not proof the
 * author got what they meant; such a file is read by the agent first.
 */
export function wordsNeedReading(source: string): boolean {
  if (isPureCortexSource(source)) return false;
  const code = withoutBoardBlocks(source);
  const lines = code.split('\n');
  // `method is text` inside a record declares a field, whatever its name means elsewhere.
  const isField = (r: string) => {
    const at = /^line (\d+): ".*" is not canonical sdev$/.exec(r);
    return at !== null && FIELD_LINE.test(lines[Number(at[1]) - 1] ?? '');
  };
  // Unknown non-English sentence heads need reading too. Declared identifiers,
  // comments and text literals are not intent, and must stay as written.
  const declared = definedNames(code);
  const builtins = builtinNames();
  const foreignHead = lines.some((raw) => {
    const line = raw.trim();
    const head = line.match(/^[\p{L}_][\p{L}\p{N}_]*/u)?.[0];
    return head !== undefined && /[^\x00-\x7F]/.test(head)
      && !declared.has(head) && !builtins.has(head)
      && !FIELD_LINE.test(line) && !isSdevWord(head, line);
  });
  if (foreignHead) return true;
  return senseFile(code).reasons.some((r) =>
    /is not canonical sdev|asks for input in words|names the output destination|contains sdev Cortex/.test(r) && !isField(r));
}
