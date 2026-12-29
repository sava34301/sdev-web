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

const ID = String.raw`[\p{L}_][\p{L}\p{N}_]*`;
const RE_TYPE_DECL = new RegExp(String.raw`^\s*(?:essence|kind|class|schema|enum|record|choice|trait|service|layer)\s+(${ID})`, 'u');
const RE_PAREN_FN = new RegExp(String.raw`^\s*(?:conjure|fn|prompt|tool|agent)\s+(${ID})\s*\(([^)]*)\)(?:\s*->\s*([^{\n]+?))?(?:\s+(?:effects|using)\b|\s*\{|\s*::|$)`, 'u');
const RE_EVAL_TEST = new RegExp(String.raw`^\s*(eval|test)\s+(${ID})`, 'u');
const RE_V2_TO = new RegExp(String.raw`^\s*to\s+(${ID})(?:\s+of\s+[^w\n]+?)?(?:\s+with\s+(.+?))?(?:\s+(?:returns|needs|fails|where)\b.*)?$`, 'u');
const RE_SET_FORGE = new RegExp(String.raw`^\s*(?:forge|set)\s+(${ID})(?:\s*:\s*[^=\n]+?)?\s+(?:be|to)\s+`, 'u');
const RE_AI_VAR = new RegExp(String.raw`^\s*v\s+(${ID})\s*=`, 'u');
const RE_CORTEX_VAR = new RegExp(String.raw`^\s*(?:const|dataset|model|net)\s+(${ID})(?:\s*:\s*[^=]+)?\s*=`, 'u');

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
    // v1 / v2 / Extended v2 / sdev:ai classes & Cortex schema / enum
    else if ((m = line.match(RE_TYPE_DECL))) {
      const kw = line.trim().split(/\s+/)[0];
      out.push({ name: m[1], kind: 'class', line: i + 1, detail: kw === 'schema' || kw === 'enum' || kw === 'record' || kw === 'choice' || kw === 'trait' ? kw : 'type' });
      if (kw !== 'schema' && kw !== 'enum' && kw !== 'record' && kw !== 'choice') {
        inClass = m[1];
        classIndent = indent;
      }
    }
    // v1 conjure / sdev:ai & Cortex fn / Cortex prompt, tool, agent
    else if ((m = line.match(RE_PAREN_FN))) {
      const ret = m[3]?.trim();
      out.push({
        name: inClass ? `${inClass}.${m[1]}` : m[1],
        kind: inClass ? 'method' : 'function',
        line: i + 1,
        detail: ret ? `(${m[2].trim()}) -> ${ret}` : `(${m[2].trim()})`,
      });
    }
    // Cortex / Extended v2 eval / test blocks
    else if ((m = line.match(RE_EVAL_TEST))) {
      out.push({ name: m[2], kind: 'function', line: i + 1, detail: m[1] });
    }
    // v2 Prism `to greet with who` / Extended v2 `to biggest of T with a: T ...`
    else if ((m = line.match(RE_V2_TO))) {
      out.push({
        name: inClass ? `${inClass}.${m[1]}` : m[1],
        kind: inClass ? 'method' : 'function',
        line: i + 1,
        detail: m[2] ? `(${m[2].trim()})` : '()',
      });
    }
    // v1 `forge x be ...` / v2 `set x to ...` / sdev:ai `v x = ...` / Cortex `const x: T = ...`
    else if (
      (m = line.match(RE_SET_FORGE)) ||
      (m = line.match(RE_AI_VAR)) ||
      (m = line.match(RE_CORTEX_VAR))
    ) {
      if (!inClass && indent === 0) {
        out.push({ name: m[1], kind: 'variable', line: i + 1 });
      }
    }
  });
  return out;
}
