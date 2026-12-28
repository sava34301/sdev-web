import { useState, useEffect, useRef } from 'react';
import {
  FileCode, Play, Plus, FolderOpen, Search, Settings, BookOpen, Zap, Cpu,
  Command, Languages, Package, Blocks, Wand2, Sparkles, Usb, Users, History,
  Palette, AlertCircle, ListTree, Github, Boxes, Eye, RotateCcw, ArrowRight, Sun, PanelBottom,
  GraduationCap,
} from 'lucide-react';
import type { IdeFile, SidePanel, BottomPanel, RunMode } from '@/ide/types';

interface Props {
  files: IdeFile[];
  onClose: () => void;
  onSelectFile: (id: string) => void;
  onNewFile: () => void;
  onRun: () => void;
  onRunWithoutUnderstanding?: () => void;
  onReunderstand?: () => void;
  onSetRunMode?: (mode: RunMode) => void;
  onTogglePanel: (panel: SidePanel) => void;
  onSetBottomPanel?: (panel: BottomPanel) => void;
  onToggleBottom?: () => void;
  onFormat?: () => void;
  onGoToLine?: () => void;
  onConvertAiView?: () => void;
  onOpenWasi?: () => void;
  onOpenGitHub?: () => void;
  onToggleTheme?: () => void;
  onToggleZen?: () => void;
  onResetStarters?: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  description?: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
  shortcut?: string;
  category: string;
}

export function IdeCommandPalette({
  files,
  onClose,
  onSelectFile,
  onNewFile,
  onRun,
  onRunWithoutUnderstanding,
  onReunderstand,
  onSetRunMode,
  onTogglePanel,
  onSetBottomPanel,
  onToggleBottom,
  onFormat,
  onGoToLine,
  onConvertAiView,
  onOpenWasi,
  onOpenGitHub,
  onToggleTheme,
  onToggleZen,
  onResetStarters,
}: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commands: PaletteItem[] = [
    { id: 'run', label: 'Run Program', description: 'Execute active file', icon: Play, action: onRun, shortcut: '⌃↵', category: 'Run & Build' },
    ...(onRunWithoutUnderstanding ? [{ id: 'run-raw', label: 'Run Raw (without Understanding)', description: 'Bypass code understander', icon: Zap, action: onRunWithoutUnderstanding, shortcut: '⇧⌃↵', category: 'Run & Build' }] : []),
    ...(onReunderstand ? [{ id: 'reunderstand', label: 'Re-understand & Run', description: 'Clear cached reading and re-analyze', icon: Sparkles, action: onReunderstand, category: 'Run & Build' }] : []),
    ...(onSetRunMode ? [
      { id: 'rt-v1', label: 'Switch Runtime: v1 Interpreter', description: 'Tree-walk interpreter with Graphics, UI & Web DSL', icon: Zap, action: () => onSetRunMode('interpreter'), category: 'Run & Build' },
      { id: 'rt-vm', label: 'Switch Runtime: v1 Bytecode Stack VM', description: 'Compile AST to bytecode chunk and execute on VM', icon: Cpu, action: () => onSetRunMode('vm'), category: 'Run & Build' },
      { id: 'rt-v2', label: 'Switch Runtime: v2 Self-Hosted WASM', description: 'Run on the self-hosted sdev-in-sdev compiler', icon: Sparkles, action: () => onSetRunMode('v2'), category: 'Run & Build' },
      { id: 'rt-self-interp', label: 'Switch Runtime: Self-Hosted Interpreter', description: 'interpreter.sdev — SDEV interpreter written in SDEV (v1 & v2)', icon: Sparkles, action: () => onSetRunMode('self-interp'), category: 'Run & Build' },
      { id: 'rt-v1-self', label: 'Switch Runtime: v1 Self-Hosted Compiler', description: 'v1_self.sdev — v1 compiler written in v1, on the seed VM', icon: Sparkles, action: () => onSetRunMode('v1-self'), category: 'Run & Build' },
    ] : []),
    ...(onOpenWasi ? [{ id: 'wasi', label: 'Build WASI 0.2 Component (.wasm)', description: 'Export WebAssembly component & polyglot WIT bindings', icon: Boxes, action: onOpenWasi, category: 'Run & Build' }] : []),

    { id: 'new', label: 'New File', description: 'Create a new .sdev file', icon: Plus, action: onNewFile, shortcut: '⌥N', category: 'Editor & Files' },
    ...(onFormat ? [{ id: 'format', label: 'Format Document', description: 'Indent and clean current sdev file', icon: Wand2, action: onFormat, shortcut: '⇧⌃I', category: 'Editor & Files' }] : []),
    ...(onGoToLine ? [{ id: 'goto', label: 'Go to Line…', description: 'Jump cursor to line number', icon: ArrowRight, action: onGoToLine, shortcut: '⌃G', category: 'Editor & Files' }] : []),
    ...(onConvertAiView ? [{ id: 'ai-view', label: 'Convert Between sdev and sdev:ai', description: 'Open compact brace-based sdev:ai or canonical view', icon: Sparkles, action: onConvertAiView, category: 'Editor & Files' }] : []),
    ...(onOpenGitHub ? [{ id: 'gh', label: 'Push Workspace to GitHub…', description: 'Commit open files to a GitHub repository', icon: Github, action: onOpenGitHub, category: 'Editor & Files' }] : []),
    ...(onResetStarters ? [{ id: 'reset', label: 'Restore Default Starter Files', description: 'Load all built-in starter programs', icon: RotateCcw, action: onResetStarters, category: 'Editor & Files' }] : []),

    { id: 'p-explorer', label: 'Toggle Explorer', description: 'Workspace file tree', icon: FolderOpen, action: () => onTogglePanel('explorer'), shortcut: '⌃B', category: 'Panels & Tools' },
    { id: 'p-examples', label: 'Open Examples & Language Cheat Sheet', description: '20+ runnable starter programs and quick syntax guide', icon: BookOpen, action: () => onTogglePanel('examples'), category: 'Panels & Tools' },
    { id: 'p-translator', label: 'Open Polyglot Code Translator', description: 'Translate Python, JS, TS, HTML, Go, Rust → sdev', icon: Wand2, action: () => onTogglePanel('translator'), category: 'Panels & Tools' },
    { id: 'p-doctor', label: 'Open SDev Doctor', description: 'Diagnose, repair & explain broken code', icon: Sparkles, action: () => onTogglePanel('assistant'), category: 'Panels & Tools' },
    { id: 'p-runtime', label: 'Open Runtime & API Explorer', description: 'Search stdlib functions and diagnostics', icon: Cpu, action: () => onTogglePanel('runtime'), shortcut: 'F1', category: 'Panels & Tools' },
    { id: 'p-concepts', label: 'Open Concept Map', description: 'Concepts this file uses, what to learn next, level up to v2', icon: GraduationCap, action: () => onTogglePanel('concepts'), category: 'Panels & Tools' },
    { id: 'p-hardware', label: 'Open Hardware & Virtual Breadboard', description: 'Arduino / ESP32 / RP2040 compiler, simulator & uploader', icon: Usb, action: () => onTogglePanel('hardware'), category: 'Panels & Tools' },
    { id: 'p-classroom', label: 'Open Live Classroom & Pair Rooms', description: 'CRDT collaborative coding & shared output', icon: Users, action: () => onTogglePanel('classroom'), category: 'Panels & Tools' },
    { id: 'p-personal', label: 'Open Personal sdev', description: 'Custom dialects, libraries & extensions', icon: Languages, action: () => onTogglePanel('personal'), category: 'Panels & Tools' },
    { id: 'p-search', label: 'Search Across Workspace', description: 'Find text in all open files', icon: Search, action: () => onTogglePanel('search'), shortcut: '⇧⌃F', category: 'Panels & Tools' },
    { id: 'p-outline', label: 'Symbol Outline', description: 'Functions, classes, boards & bindings', icon: ListTree, action: () => onTogglePanel('outline'), shortcut: '⇧⌃O', category: 'Panels & Tools' },
    { id: 'p-settings', label: 'Open Settings & AI Brain', description: 'Theme, font, runtime & local LLM settings', icon: Settings, action: () => onTogglePanel('settings'), shortcut: '⌃,', category: 'Panels & Tools' },

    ...(onSetBottomPanel ? [
      { id: 'b-term', label: 'Open Console & Interactive REPL', description: 'Program output & live REPL', icon: Command, action: () => onSetBottomPanel('terminal'), shortcut: '⌃`', category: 'Dock & Views' },
      { id: 'b-bc', label: 'Open Bytecode IR Disassembler', description: 'Compile to .sdevc / .sdevir & inspect VM ops', icon: Cpu, action: () => onSetBottomPanel('bytecode'), category: 'Dock & Views' },
      { id: 'b-dbg', label: 'Open Time-Travel Debugger & Prism AST', description: 'Step backward/forward through variable states & AST', icon: History, action: () => onSetBottomPanel('debugger'), category: 'Dock & Views' },
      { id: 'b-scratch', label: 'Open Live Scratchpad, Benchmark & Notebook', description: 'Inline per-line evaluation & micro-benchmarks', icon: Sparkles, action: () => onSetBottomPanel('scratchpad'), category: 'Dock & Views' },
      { id: 'b-canvas', label: 'Open 2D Canvas', description: 'Turtle & vector graphics surface', icon: Palette, action: () => onSetBottomPanel('canvas'), category: 'Dock & Views' },
      { id: 'b-prob', label: 'Open Problems', description: 'View static linter diagnostics', icon: AlertCircle, action: () => onSetBottomPanel('problems'), shortcut: '⇧⌃M', category: 'Dock & Views' },
    ] : []),
    ...(onToggleBottom ? [{ id: 'b-toggle', label: 'Toggle Bottom Dock', description: 'Show or hide bottom output dock', icon: PanelBottom, action: onToggleBottom, shortcut: '⌃J', category: 'Dock & Views' }] : []),
    ...(onToggleTheme ? [{ id: 'theme', label: 'Toggle Graphite / Paper Theme', description: 'Switch between dark and light workshop themes', icon: Sun, action: onToggleTheme, category: 'Dock & Views' }] : []),
    ...(onToggleZen ? [{ id: 'zen', label: 'Toggle Zen Focus Mode', description: 'Distraction-free full-bleed editor', icon: Eye, action: onToggleZen, shortcut: '⌃⌥Z', category: 'Dock & Views' }] : []),

    { id: 'studio', label: 'Open Dialect Studio Page', description: 'Design custom syntax dialects', icon: Languages, action: () => window.open('/dialects', '_blank'), category: 'Ecosystem' },
    { id: 'registry', label: 'Open Library Registry', description: 'Browse community sdev packages', icon: Package, action: () => window.open('/libraries', '_blank'), category: 'Ecosystem' },
    { id: 'extensions', label: 'Open Extensions Hub', description: 'Custom operators & runtime functions', icon: Blocks, action: () => window.open('/extensions', '_blank'), category: 'Ecosystem' },
    { id: 'docs', label: 'Open Documentation Reader', description: 'Read the complete sdev reference', icon: BookOpen, action: () => window.open('/docs', '_blank'), category: 'Ecosystem' },

    ...files.map((f) => ({
      id: `file-${f.id}`,
      label: f.name,
      description: `Switch to ${f.name}`,
      icon: FileCode,
      action: () => onSelectFile(f.id),
      category: 'Workspace Files',
    })),
  ];

  const q = query.trim().toLowerCase();
  const filtered = q
    ? commands.filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.description?.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q)
      )
    : commands;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      filtered[selected]?.action();
      onClose();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${selected}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const categories = [...new Set(filtered.map((c) => c.category))];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-16 px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-xl bg-card border border-border rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-border">
          <Command className="w-4 h-4 text-primary" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search commands, panels, runtimes, or files…"
            aria-label="Search commands"
            className="flex-1 bg-transparent text-sm font-mono text-foreground placeholder:text-muted-foreground/55 outline-none"
          />
          <kbd className="text-[10px] font-mono text-muted-foreground border border-border rounded px-1.5 py-0.5">ESC</kbd>
        </div>

        <div ref={listRef} className="max-h-96 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground font-mono">
              No commands or files matched &ldquo;{query}&rdquo;
            </div>
          ) : (
            categories.map((cat) => (
              <div key={cat}>
                <div className="px-3 pt-2 pb-1 text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
                  {cat}
                </div>
                {filtered
                  .filter((c) => c.category === cat)
                  .map((cmd) => {
                    const globalIdx = filtered.indexOf(cmd);
                    const Icon = cmd.icon;
                    const active = globalIdx === selected;
                    return (
                      <div
                        key={cmd.id}
                        data-idx={globalIdx}
                        onMouseEnter={() => setSelected(globalIdx)}
                        onClick={() => {
                          cmd.action();
                          onClose();
                        }}
                        className={`flex items-center gap-3 px-3 py-2 cursor-pointer transition-colors text-xs ${
                          active ? 'bg-primary/14 text-foreground' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                        }`}
                      >
                        <div className={`w-6 h-6 rounded flex items-center justify-center flex-shrink-0 ${active ? 'bg-primary/20 text-primary' : 'bg-muted/40'}`}>
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-mono font-medium text-xs text-foreground truncate">{cmd.label}</div>
                          {cmd.description && <div className="text-[11px] text-muted-foreground truncate">{cmd.description}</div>}
                        </div>
                        {cmd.shortcut && (
                          <kbd className="text-[10px] text-muted-foreground border border-border rounded px-1.5 py-0.5 font-mono flex-shrink-0">
                            {cmd.shortcut}
                          </kbd>
                        )}
                      </div>
                    );
                  })}
              </div>
            ))
          )}
        </div>

        <div className="px-3 py-2 border-t border-border bg-muted/15 flex items-center justify-between text-[10px] text-muted-foreground font-mono">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Execute</span>
            <span>ESC Dismiss</span>
          </div>
          <span>{filtered.length} commands</span>
        </div>
      </div>
    </div>
  );
}
