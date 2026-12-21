import {
  FolderOpen, Search, ListTree, AlertCircle, Sparkles,
  Usb, Cpu, Users, Languages, Settings, Eye, Maximize2, Minimize2,
  BookOpen, Wand2, GraduationCap, Blocks,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { SidePanel } from '@/ide/types';

interface IdeActivityBarProps {
  sidePanel: SidePanel;
  onToggleSidePanel: (panel: SidePanel) => void;
  problemsCount: number;
  zenMode: boolean;
  onToggleZenMode: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export function IdeActivityBar({
  sidePanel,
  onToggleSidePanel,
  problemsCount,
  zenMode,
  onToggleZenMode,
  isFullscreen,
  onToggleFullscreen,
}: IdeActivityBarProps) {
  const groups: { id: SidePanel; icon: typeof FolderOpen; label: string }[][] = [
    [
      { id: 'explorer', icon: FolderOpen, label: 'Explorer — Workspace Files (Ctrl+B)' },
      { id: 'search',   icon: Search,     label: 'Search Across Files (Ctrl+Shift+F)' },
      { id: 'outline',  icon: ListTree,   label: 'Symbol Outline (Ctrl+Shift+O)' },
      { id: 'problems', icon: AlertCircle, label: `Diagnostics (${problemsCount})` },
    ],
    [
      { id: 'examples',   icon: BookOpen, label: 'Examples Gallery & Language Cheat Sheet' },
      { id: 'concepts',   icon: GraduationCap, label: 'Concept Map — what you use, what to learn next, level up to v2' },
      { id: 'views',      icon: Blocks,   label: 'Views — the program as blocks and in your dialect, all editing the same sdev' },
      { id: 'translator', icon: Wand2,    label: 'Polyglot Code Translator (Python / JS / HTML → sdev)' },
      { id: 'assistant',  icon: Sparkles, label: 'SDev Doctor — Diagnose, Fix & Explain' },
      { id: 'runtime',    icon: Cpu,      label: 'Runtime & API Explorer (F1)' },
    ],
    [
      { id: 'hardware',  icon: Usb,       label: 'Hardware — MCU Boards, Breadboard & Uploader' },
      { id: 'classroom', icon: Users,     label: 'Live Classroom & Pair Programming Rooms' },
      { id: 'personal',  icon: Languages, label: 'Personal sdev — Dialects, Libraries & Extensions' },
    ],
  ];

  const renderBtn = ({ id, icon: Icon, label }: { id: SidePanel; icon: typeof FolderOpen; label: string }) => {
    const active = sidePanel === id;
    return (
      <Tooltip key={id}>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-testid={`ide-activity-${id}`}
            onClick={() => onToggleSidePanel(sidePanel === id ? null : id)}
            data-active={active}
            className="ide-activity-btn"
            aria-label={label}
          >
            <Icon className="w-[17px] h-[17px]" />
            {id === 'problems' && problemsCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-destructive text-destructive-foreground text-[9px] font-mono font-bold flex items-center justify-center">
                {problemsCount > 9 ? '9+' : problemsCount}
              </span>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    );
  };

  return (
    <aside
      data-testid="ide-activitybar"
      aria-label="IDE tool rail"
      className="ide-activitybar w-11 flex-shrink-0 flex flex-col items-center py-2 gap-1 overflow-y-auto scrollbar-none"
    >
      {groups.map((group, gi) => (
        <div key={gi} className="flex flex-col items-center gap-1 w-full">
          {gi > 0 && <div className="w-5 h-px bg-border my-0.5" />}
          {group.map(renderBtn)}
        </div>
      ))}

      <div className="flex-1 min-h-2" />

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onToggleZenMode}
            data-active={zenMode}
            className="ide-activity-btn"
            aria-label="Zen Focus Mode"
          >
            <Eye className="w-[17px] h-[17px]" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{zenMode ? 'Exit Zen Mode (Ctrl+Alt+Z)' : 'Zen Focus Mode (Ctrl+Alt+Z)'}</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onToggleFullscreen}
            data-active={isFullscreen}
            className="ide-activity-btn"
            aria-label="Fullscreen"
          >
            {isFullscreen ? <Minimize2 className="w-[17px] h-[17px]" /> : <Maximize2 className="w-[17px] h-[17px]" />}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{isFullscreen ? 'Exit Fullscreen (F11)' : 'Fullscreen (F11)'}</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-testid="ide-activity-settings"
            onClick={() => onToggleSidePanel(sidePanel === 'settings' ? null : 'settings')}
            data-active={sidePanel === 'settings'}
            className="ide-activity-btn"
            aria-label="Settings"
          >
            <Settings className="w-[17px] h-[17px]" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Settings &amp; AI Brain (Ctrl+,)</TooltipContent>
      </Tooltip>
    </aside>
  );
}
