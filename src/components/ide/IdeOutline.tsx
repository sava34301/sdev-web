import { Box, FunctionSquare, Variable, Hash, Cpu } from 'lucide-react';

export interface SymbolItem {
  name: string;
  kind: 'function' | 'class' | 'variable' | 'method' | 'board';
  line: number;
  detail?: string;
}

function extractSymbols(code: string): SymbolItem[] {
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
    else if ((m = line.match(/^\s*(?:conjure|fn|prompt|tool|agent)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)(?:\s*->\s*([^{\n]+?))?(?:\s+(?:effects|using)\b|\s*\{|$)/))) {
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

interface Props {
  code: string;
  onJump: (line: number) => void;
}

const ICONS = {
  function: FunctionSquare,
  method: FunctionSquare,
  class: Box,
  variable: Variable,
  board: Cpu,
};

const COLORS = {
  function: 'text-primary',
  method: 'text-primary',
  class: 'text-amber-500',
  variable: 'text-muted-foreground',
  board: 'text-primary',
};

export function IdeOutline({ code, onJump }: Props) {
  const symbols = extractSymbols(code);

  return (
    <div className="flex flex-col h-full bg-background/20 overflow-hidden select-none">
      <div className="px-3 h-9 border-b border-border/50 bg-muted/15 flex items-center gap-2 flex-shrink-0">
        <Hash className="w-3.5 h-3.5 text-primary" />
        <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Outline
        </span>
        <span className="ml-auto text-[10px] text-muted-foreground font-mono">{symbols.length}</span>
      </div>
      <div className="flex-1 overflow-auto py-1">
        {symbols.length === 0 ? (
          <div className="px-3 py-6 text-[11px] text-muted-foreground/60 font-mono text-center">
            No top-level functions, types, or bindings found in this file.
          </div>
        ) : (
          symbols.map((s, i) => {
            const Icon = ICONS[s.kind];
            return (
              <button
                key={i}
                type="button"
                onClick={() => onJump(s.line)}
                className="w-full flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-muted/40 text-xs font-mono text-left transition-colors"
              >
                <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${COLORS[s.kind]}`} />
                <span className="text-foreground truncate">{s.name}</span>
                {s.detail && <span className="text-[10px] text-muted-foreground truncate">{s.detail}</span>}
                <span className="ml-auto text-[10px] text-muted-foreground/60">L{s.line}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
