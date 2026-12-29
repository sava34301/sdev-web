// Source-to-source `use "path"` module prelinker.
// Include-once per path; mirrored byte-for-byte by `prelink_source` in `lang/compiler/codegen.sdev`.

import { isExtended, lowerIfExtended } from './extended/index.mjs';
import { desugarShapes, hasShapes, withInterruptHandler } from './shapes.mjs';
import { SdevError } from './v2-lexer.mjs';
import { usesClassic } from './extended/classic.mjs';

let moduleReader = null;
let nodeFs = null;

async function ensureNodeFs() {
  if (nodeFs) return nodeFs;
  if (typeof process !== 'undefined' && process.versions?.node) {
    nodeFs = (await import(/* @vite-ignore */ 'node:fs')).default;
  }
  return nodeFs;
}

ensureNodeFs();

export function setModuleReader(fn) {
  moduleReader = fn;
}

export function defaultReadModule(path) {
  if (moduleReader) return moduleReader(path) ?? '';
  // Synchronous fallback before lazy `import('node:fs')` settles on Node 22+.
  if (!nodeFs) {
    try { nodeFs = globalThis.process?.getBuiltinModule?.('fs') ?? null; } catch { /* browser */ }
  }
  if (nodeFs) {
    try { return nodeFs.readFileSync(path, 'utf8'); } catch { return ''; }
  }
  return '';
}

/**
 * `source` with every `use` expanded, and extended syntax lowered to canonical v2.
 * `seen`: the modules that are in the program already (shapes.mjs links in two steps).
 */
export function prelink(source, readModule = defaultReadModule, seen = new Set()) {
  const { text, lines, library } = linkTyped(source, readModule, seen);
  return lowerIfExtended(text, lines, library);
}

/**
 * `expandWithLines`, and for a program with extended syntax also what `prelinkV2` does after
 * linking (shapes, the interrupt handler): the types have to see the functions these need.
 */
export function linkTyped(source, readModule = defaultReadModule, seen = new Set()) {
  const flat = expandWithLines(source, readModule, seen);
  if (!isExtended(flat.text, flat.lines)) return flat;
  let { text, lines, library } = flat;
  if (hasShapes(text)) {
    let plain;
    try { plain = desugarShapes(text); } catch (e) {
      // the line of the author, not that of the linked program
      const m = /^\[sdev v2\] line (\d+): ([\s\S]*)$/.exec(e?.message ?? '');
      throw m ? Object.assign(new SdevError(m[2], lines[m[1] - 1]), { extended: true }) : e;
    }
    const more = expandWithLines(plain, readModule, seen);
    text = more.text;
    library = new Set([...library, ...more.library]);
    const kept = Object.assign(more.lines.map((n) => lines[n - 1] ?? 0), { classic: null });
    kept.library = more.lines.map((n, i) => more.lines.library[i] || (lines.library[n - 1] ?? ''));
    if (lines.classic) kept.classic = more.lines.map((n, i) => !more.lines.library[i] && (lines.classic[n - 1] ?? false));
    lines = kept;
  }
  const count = text.split('\n').length;
  text = withInterruptHandler(text);
  for (let i = text.split('\n').length - count; i > 0; i--) { lines.push(0); lines.library.push(''); lines.classic?.push(false); }
  return { text, lines, library };
}

export const expandModules = (source, readModule) => expandWithLines(source, readModule).text;

/**
 * The flat program, and for each of its lines the line of `source` it belongs
 * to (everything a module brings in belongs to the `use` line that asked for it).
 * `library` names what the standard library declares: a program that does not use it
 * can do without; `lines.library` says for each line which of its files it is from.
 * `lines.classic` says which lines are v1, when `source` is a classic program that uses the
 * extended syntax (null otherwise): the libraries in front of it are v2.
 */
export function expandWithLines(source, readModule = defaultReadModule, seen = new Set()) {
  const lines = [];
  const library = new Set();
  lines.library = [];
  const old = usesClassic(source);
  lines.classic = old ? [] : null;
  const expand = (src, from, path) => {
    let out = '';
    const v1 = old && (path === null || (!path.startsWith('lang/') && !/^[ \t]*#!sdev v2/m.test(src)));
    src.split('\n').forEach((line, i) => {
      const at = from ?? i + 1;
      const t = line.trim();
      if (t.length > 5 && t.startsWith('use "') && t.endsWith('"')) {
        const module = t.slice(5, -1);
        if (!seen.has(module)) {
          seen.add(module);
          out += expand(readModule(module) ?? '', at, module);
        }
        out += '\n';
      } else {
        const made = path?.startsWith('lang/stdlib/') && /^(?:to|record|choice|trait|service|layer) ([\w.]+)/.exec(line);
        if (made) library.add(made[1]);
        out += line + '\n';
      }
      lines.push(at);
      lines.classic?.push(v1);
      lines.library.push(path?.startsWith('lang/stdlib/') ? path : '');
    });
    return out;
  };
  return { text: expand(source, null, null), lines, library };
}
