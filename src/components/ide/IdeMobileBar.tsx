import { useState } from 'react';
import {
  Files, Search, BookOpen, Wrench, TerminalSquare, Play, X,
  ListTree, AlertCircle, Wand2, Sparkles, Cpu, Usb, Users, Languages, Settings, History, Palette,
} from 'lucide-react';
import type { SidePanel, BottomPanel, RunMode } from '@/ide/types';

interface Props {
  sidePanel: SidePanel;
  onTogglePanel: (p: SidePanel) => void;
  bottomOpen: boolean;
  onToggleBottom: () => void;
  onSelectBottomPanel?: (p: BottomPanel) => void;
  runMode?: RunMode;
  onSetRunMode?: (m: RunMode) => void;
  onRun: () => void;
}

const ALL_SIDE_PANELS: { id: Exclude<SidePanel, null>; icon: typeof Files; label: string }[] = [
  { id: 'explorer', icon: Files, label: 'Explorer' },
  { id: 'search', icon: Search, label: 'Search' },
  { id: 'outline', icon: ListTree, label: 'Outline' },
  { id: 'problems', icon: AlertCircle, label: 'Problems' },
  { id: 'examples', icon: BookOpen, label: 'Examples & Guide' },
  { id: 'translator', icon: Wand2, label: 'Code Translator' },
  { id: 'assistant', icon: Sparkles, label: 'SDev Doctor' },
  { id: 'runtime', icon: Cpu, label: 'API Explorer' },
  { id: 'hardware', icon: Usb, label: 'Hardware' },
  { id: 'classroom', icon: Users, label: 'Classroom' },
  { id: 'personal', icon: Languages, label: 'Personal Dialect' },
  { id: 'settings', icon: Settings, label: 'Settings' },
];

const DOCK_TABS: { id: BottomPanel; icon: typeof TerminalSquare; label: string }[] = [
  { id: 'terminal', icon: TerminalSquare, label: 'Console & REPL' },
  { id: 'bytecode', icon: Cpu, label: 'Bytecode IR' },
  { id: 'debugger', icon: History, label: 'Time-Travel' },
  { id: 'scratchpad', icon: Sparkles, label: 'Live Scratchpad' },
  { id: 'canvas', icon: Palette, label: '2D Canvas' },
];

export function IdeMobileBar({
  sidePanel,
  onTogglePanel,
  bottomOpen,
  onToggleBottom,
  onSelectBottomPanel,
  runMode = 'interpreter',
  onSetRunMode,
  onRun,
}: Props) {
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <>
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/60 flex flex-col justify-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="bg-card border-t border-border rounded-t-2xl p-4 space-y-4 max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                Workshop Tools &amp; Runtimes
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1 rounded hover:bg-muted text-muted-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {onSetRunMode && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Runtime Engine</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'interpreter' as const, label: 'v1 Interp' },
                      { id: 'vm' as const, label: 'v1 VM' },
                      { id: 'v2' as const, label: 'v2 WASM' },
                    ]
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => { onSetRunMode(r.id); setMoreOpen(false); }}
                      className={`py-2 rounded-md font-mono text-xs border ${
                        runMode === r.id
                          ? 'bg-primary text-primary-foreground border-primary font-semibold'
                          : 'bg-background border-border text-muted-foreground'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Sidebar Panels</div>
              <div className="grid grid-cols-3 gap-1.5">
                {ALL_SIDE_PANELS.map(({ id, icon: Icon, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onTogglePanel(id);
                      setMoreOpen(false);
                    }}
                    className={`flex flex-col items-center gap-1 p-2.5 rounded-md border text-[11px] font-mono ${
                      sidePanel === id
                        ? 'border-primary bg-primary/15 text-primary'
                        : 'border-border bg-background/60 text-foreground'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="truncate w-full text-center">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {onSelectBottomPanel && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Dock Views</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {DOCK_TABS.map(({ id, icon: Icon, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        onSelectBottomPanel(id);
                        setMoreOpen(false);
                      }}
                      className="flex flex-col items-center gap-1 p-2 rounded-md border border-border bg-background/60 text-[11px] font-mono text-foreground"
                    >
                      <Icon className="w-4 h-4 text-primary" />
                      <span className="truncate w-full text-center">{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <nav
        data-testid="ide-mobile-bar"
        aria-label="IDE panels"
        className="md:hidden flex flex-shrink-0 items-stretch border-t border-border bg-card"
      >
        <button
          type="button"
          data-testid="ide-mobile-explorer"
          onClick={() => onTogglePanel('explorer')}
          aria-pressed={sidePanel === 'explorer'}
          className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-mono ${
            sidePanel === 'explorer' ? 'text-primary' : 'text-muted-foreground'
          }`}
        >
          <Files className="h-[18px] w-[18px]" />
          Files
        </button>

        <button
          type="button"
          data-testid="ide-mobile-examples"
          onClick={() => onTogglePanel('examples')}
          aria-pressed={sidePanel === 'examples'}
          className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-mono ${
            sidePanel === 'examples' ? 'text-primary' : 'text-muted-foreground'
          }`}
        >
          <BookOpen className="h-[18px] w-[18px]" />
          Examples
        </button>

        <button
          type="button"
          data-testid="ide-mobile-tools"
          onClick={() => setMoreOpen(true)}
          className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-mono text-muted-foreground"
        >
          <Wrench className="h-[18px] w-[18px]" />
          Tools
        </button>

        <button
          type="button"
          data-testid="ide-mobile-output"
          onClick={onToggleBottom}
          aria-pressed={bottomOpen}
          className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-mono ${
            bottomOpen ? 'text-primary' : 'text-muted-foreground'
          }`}
        >
          <TerminalSquare className="h-[18px] w-[18px]" />
          Output
        </button>

        <div className="flex items-center px-2">
          <button
            type="button"
            data-testid="ide-mobile-run"
            onClick={onRun}
            aria-label="Run"
            className="grid h-9 w-9 place-items-center rounded-full bg-[hsl(var(--lime))] text-[hsl(var(--ink))] active:scale-95 transition-transform"
          >
            <Play className="h-4 w-4 fill-current" />
          </button>
        </div>
      </nav>
    </>
  );
}
