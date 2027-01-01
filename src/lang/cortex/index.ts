// sdev Cortex front end: parse → check → lower to canonical v2.
// See docs/02-language/cortex-spec.md. This is Phase 1: the core language.

import { parse } from './parser';
import { Annotations, checkModules, type ModuleInfo } from './checker';
import { DiagnosticBag, hasErrors, type Diagnostic } from './diagnostics';
import { lowerProgram } from './lower';
import type { Item } from './ast';

export { parse } from './parser';
export { format } from './format';
export { signatures } from './sig';
export { grammarGbnf, grammarJson } from './grammar';
export { MARKER } from './lexer';
export type { Diagnostic } from './diagnostics';
export { formatDiagnostic } from './diagnostics';

export interface CompileOptions {
  /** Entry file name as shown in diagnostics (project-relative). */
  file: string;
  source: string;
  /** Read a project file by project-relative path; null when missing. */
  readFile?: (relPath: string) => string | null;
}

export interface CompileResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  /** Canonical sdev v2, when there are no errors. */
  v2?: string;
  holes: Annotations['holes'];
}

export function isCortex(source: string): boolean {
  const first = source.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0].trim();
  return first === '#!sdev cortex';
}

function moduleFile(path: string[]): string {
  return path.join('/') + '.sdev';
}

/** Parse and check a program and everything it imports. */
export function check(opts: CompileOptions): { modules: ModuleInfo[]; entry?: ModuleInfo; ann: Annotations; diagnostics: Diagnostic[] } {
  const ann = new Annotations();
  const diagnostics: Diagnostic[] = [];
  const byPath = new Map<string, ModuleInfo>();
  const order: ModuleInfo[] = [];

  const load = (modPath: string, file: string, source: string): ModuleInfo | null => {
    const { ast, diags } = parse(source, file);
    if (!ast) {
      diagnostics.push(...diags.list);
      return null;
    }
    const m: ModuleInfo = {
      path: modPath, file, ast,
      prefix: modPath ? modPath.replace(/\./g, '_') + '__' : '',
      imports: new Map(), fns: new Map(), consts: new Map(), schemas: new Map(), enums: new Map(), diags,
    };
    byPath.set(modPath, m);
    return m;
  };

  const entry = load('', opts.file, opts.source);
  if (!entry) return { modules: [], ann, diagnostics };

  const visiting = new Set<string>();
  let failed = false;
  const resolveImports = (m: ModuleInfo): void => {
    visiting.add(m.path);
    for (const item of m.ast.items) {
      if (item.i !== 'import') continue;
      const imp = item as Extract<Item, { i: 'import' }>;
      m.diags.item = `import ${imp.name}`;
      const dotted = imp.path.join('.');
      if (imp.path[0] === 'std') {
        if (imp.version === undefined) {
          m.diags.add('C0601', item.span, `std imports need a major version: import ${dotted}@1`,
            { fix: { op: 'replace_span', text: `import ${dotted}@1` } });
        } else {
          m.diags.add('C0604', item.span, `${dotted} is not available yet: the standard libraries arrive in Phase 2 of Cortex`);
        }
        continue;
      }
      if (visiting.has(dotted)) {
        m.diags.add('C0603', item.span, `import cycle: ${[...visiting, dotted].map((p) => p || opts.file).join(' → ')}`);
        failed = true;
        continue;
      }
      let dep = byPath.get(dotted);
      if (!dep) {
        const file = moduleFile(imp.path);
        const src = opts.readFile?.(file) ?? null;
        if (src === null) {
          m.diags.add('C0604', item.span, `module ${dotted} not found (looked for ${file})`);
          continue;
        }
        if (!isCortex(src)) {
          m.diags.add('C0604', item.span, `${file} is not a Cortex file (its first line is not '#!sdev cortex')`);
          continue;
        }
        const loaded = load(dotted, file, src);
        if (!loaded) {
          failed = true;
          continue;
        }
        resolveImports(loaded);
        dep = loaded;
      }
      m.imports.set(imp.name, dep);
    }
    m.diags.item = undefined;
    visiting.delete(m.path);
    order.push(m);
  };
  resolveImports(entry);

  if (!failed) checkModules(order, entry, ann);
  for (const m of order) diagnostics.push(...m.diags.list);
  return { modules: order, entry, ann, diagnostics };
}

/** Compile a Cortex program to canonical sdev v2. */
export function compile(opts: CompileOptions): CompileResult {
  const { modules, entry, ann, diagnostics } = check(opts);
  const sorted = sortDiagnostics(diagnostics);
  if (!entry || hasErrors(diagnostics)) return { ok: false, diagnostics: sorted, holes: ann.holes };
  const v2 = lowerProgram({ modules, entry, ann, sourceName: opts.file });
  return { ok: true, diagnostics: sorted, v2, holes: ann.holes };
}

export function sortDiagnostics(list: Diagnostic[]): Diagnostic[] {
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return [...list].sort((a, b) =>
    cmp(a.file, b.file) || a.span.line - b.span.line || a.span.col - b.span.col || cmp(a.code, b.code));
}

export { DiagnosticBag };
