import { Box, FunctionSquare, Variable, Hash, Cpu } from 'lucide-react';

import { extractSymbols, type SymbolItem } from '@/lang/tools/symbols';

export type { SymbolItem };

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
