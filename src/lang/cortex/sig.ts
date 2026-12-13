// `sdev sig` for Cortex (cortex-spec.md §13.2): the public contract of a
// module — doc comments and signatures, no bodies. This is what a model
// should be shown about a library instead of its source.

import { flatExpr, itemHeader, printType } from './format';
import { parse } from './parser';
import { MARKER } from './lexer';
import type { Diagnostic } from './diagnostics';

export function signatures(source: string, file = 'main.sdev'): { ok: boolean; text?: string; diagnostics: Diagnostic[] } {
  const { ast, diags } = parse(source, file);
  if (!ast) return { ok: false, diagnostics: diags.list };
  const out: string[] = [`${MARKER}`, `// signatures of ${file}`];
  for (const it of ast.items) {
    if (it.i === 'import' || it.name.startsWith('_')) continue;
    out.push('');
    for (const d of it.docs) out.push(d === '' ? '///' : `/// ${d}`);
    const head = itemHeader(it);
    switch (it.i) {
      case 'schema':
        out.push(`${head} {`);
        for (const f of it.fields) {
          const limits = f.limits.map((l) =>
            l.kind === 'in' ? `in ${flatExpr(l.values[0])}..${flatExpr(l.values[1])}`
              : l.kind === 'oneof' ? `oneof [${l.values.map(flatExpr).join(', ')}]`
                : `${l.kind} ${flatExpr(l.values[0])}`).join(' ');
          out.push(`  ${f.name}: ${printType(f.type)}${limits ? ' ' + limits : ''}`);
        }
        out.push('}');
        break;
      case 'enum':
        out.push(`${head} {`);
        for (const c of it.cases) out.push(`  ${c.name}`);
        out.push('}');
        break;
      case 'agent':
        out.push(`${head} {`);
        for (const l of it.lines) {
          if (l.kind === 'tools') out.push(`  tools [${l.names!.join(', ')}]`);
          if (l.kind === 'budget') out.push(`  budget ${flatExpr(l.value!)}`);
        }
        out.push('}');
        break;
      default:
        out.push(head);
    }
  }
  return { ok: true, text: out.join('\n') + '\n', diagnostics: [] };
}
