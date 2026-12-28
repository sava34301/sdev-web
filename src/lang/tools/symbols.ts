/**
 * Top-level symbols of an sdev file (functions, types, bindings, boards).
 * Shared by the IDE outline and `sdev lsp`.
 */
export interface SymbolItem {
  name: string;
  kind: 'function' | 'class' | 'variable' | 'method' | 'board';
  line: number;
  detail?: string;
}

export function extractSymbols(code: string): SymbolItem[] {
  const out: SymbolItem[] = [];
  const lines = code.split('\n');
  let inClass: string | null = null;
  let classIndent = -1;

  lines.forEach((line, i) => {
    const indent = line.length - line.trimStart().length;
    if (inClass !== null && indent <= classIndent && !/^\s*(;;|end|\})/.test(line)) {
      inClass = null;
    }

    let m: RegExpMatchArray | null;
    // Hardware board blocks
    if ((m = line.match(/^\s*board\s+["']([^"']+)["']/))) {
      out.push({ name: `board "${m[1]}"`, kind: 'board', line: i + 1, detail: 'MCU target' });
    }
    // v1 / v2 / sdev:ai classes & Cortex schema / enum
    else if ((m = line.match(/^\s*(?:essence|kind|class|schema|enum)\s+([A-Za-z_]\w*)/))) {
      const kw = line.trim().split(/\s+/)[0];
      out.push({ name: m[1], kind: 'class', line: i + 1, detail: kw === 'schema' || kw === 'enum' ? kw : 'type' });
      if (kw !== 'schema' && kw !== 'enum') {
        inClass = m[1];
        classIndent = indent;
      }
    }
    // v1 conjure / sdev:ai & Cortex fn / Cortex prompt, tool, agent
    else if ((m = line.match(/^\s*(?:conjure|fn|prompt|tool|agent)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)(?:\s*->\s*([^{\n]+?))?(?:\s+(?:effects|using)\b|\s*\{|\s*::|$)/))) {
      const ret = m[3]?.trim();
      out.push({
        name: inClass ? `${inClass}.${m[1]}` : m[1],
        kind: inClass ? 'method' : 'function',
        line: i + 1,
        detail: ret ? `(${m[2].trim()}) -> ${ret}` : `(${m[2].trim()})`,
      });
    }
    // Cortex eval / test blocks
    else if ((m = line.match(/^\s*(eval|test)\s+([A-Za-z_]\w*)/))) {
      out.push({ name: m[2], kind: 'function', line: i + 1, detail: m[1] });
    }
    // v2 Prism `to greet with who` or `to run`
    else if ((m = line.match(/^\s*to\s+([A-Za-z_]\w*)(?:\s+with\s+(.+))?$/))) {
      out.push({
        name: inClass ? `${inClass}.${m[1]}` : m[1],
        kind: inClass ? 'method' : 'function',
        line: i + 1,
        detail: m[2] ? `(${m[2].trim()})` : '()',
      });
    }
    // v1 `forge x be ...` / v2 `set x to ...` / sdev:ai `v x = ...` / Cortex `const x: T = ...`
    else if (
      (m = line.match(/^\s*(?:forge|set)\s+([A-Za-z_]\w*)\s+(?:be|to)\s+/)) ||
      (m = line.match(/^\s*v\s+([A-Za-z_]\w*)\s*=/)) ||
      (m = line.match(/^\s*(?:const|dataset|model|net)\s+([A-Za-z_]\w*)(?:\s*:\s*[^=]+)?\s*=/))
    ) {
      if (!inClass && indent === 0) {
        out.push({ name: m[1], kind: 'variable', line: i + 1 });
      }
    }
  });
  return out;
}
