import {
  Play, Zap, Download, Cpu, Save, ChevronDown, Search, Terminal,
  Code, BookOpen, RotateCcw, Maximize2, Minimize2, FolderOpen, Command,
  Palette, Languages, RefreshCw, Eye, EyeOff, Wand2, ArrowRight,
  Sparkles, Github, Globe, Boxes, Sun, Moon, PanelBottom, Usb, Users,
  ListTree, AlertCircle, History, FileCode, Monitor, Puzzle,
} from 'lucide-react';
import RELEASE from '../../../release.json';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { UserMenu } from '@/components/ide/UserMenu';
import { SUPPORTED_LANGUAGES } from '@/ide/themes';
import { SNIPPETS } from '@/ide/starterFiles';
import { buildStandaloneHtmlApp, buildWindowsInstallerBat } from '@/components/downloadTemplates';
import { downloadBlob, downloadText } from '@/lib/download';
import { toast } from 'sonner';
import type { IdeFile, RunMode, SidePanel, BottomPanel, IdeSettings } from '@/ide/types';
import { RUNTIMES } from '@/ide/runtimes';
import type { TranslationResult } from '@/hooks/useCodeTranslation';
import { SdevMark } from '@/components/site/SdevMark';
import { openSpotlight, openAssistant } from '@/lib/site-tools';
import { openCookieSettings } from '@/lib/cookie-settings';

interface IdeTitleBarProps {
  activeFile?: IdeFile;
  /** Effective canonical/understood source for the active file, when available. */
  effectiveSource?: string;
  currentCloudId: string | null;
  runMode: RunMode;
  /** set when the active file (header or dialect) overrides the chosen engine */
  runModeNote?: string;
  onSetRunMode: (mode: RunMode) => void;
  isRunning: boolean;
  isTranslating: boolean;
  selectedLanguage: string;
  onSelectLanguage: (lang: string) => void;
  lastResult: TranslationResult | null;
  hasTranslation: boolean;
  showTranslated: boolean;
  onToggleShowTranslated: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  zenMode?: boolean;
  onToggleZenMode?: () => void;
  bottomOpen?: boolean;
  onToggleBottom?: () => void;
  theme?: IdeSettings['theme'];
  onToggleTheme?: () => void;
  onNewFile: () => void;
  onUploadFile: () => void;
  onDownloadCurrentFile: (variant: 'written' | 'translated') => void;
  onDownloadAllFiles: (variant: 'written' | 'translated') => void;
  onOpenGitHubPush: () => void;
  onOpenWasiDialog: () => void;
  onDownloadElectron: () => void;
  onPackageAsExe: () => void;
  onResetToDefaults: () => void;
  onFormatCurrent: () => void;
  onOpenFind: () => void;
  onOpenGoToLine: () => void;
  onReunderstand: () => void;
  onConvertAiView: () => void;
  onOpenSample: (file: string) => void;
  onInsertSnippet: (name: string, snippet: string) => void;
  onToggleSidePanel: (panel: SidePanel) => void;
  onSetBottomPanel: (panel: BottomPanel) => void;
  onOpenCanvas: () => void;
  onRunCode: () => void;
  onRunNoSyntax: () => void;
  onRunWithoutUnderstanding: () => void;
  onOpenCommandPalette: () => void;
  onNavigateHome: () => void;
  onCloudIdChange: (cid: string) => void;
  onLoadCloudFile: (name: string, content: string, cid: string) => void;
}

export function IdeTitleBar({
  activeFile,
  effectiveSource,
  currentCloudId,
  runMode,
  runModeNote,
  onSetRunMode,
  isRunning,
  isTranslating,
  selectedLanguage,
  onSelectLanguage,
  lastResult,
  hasTranslation,
  showTranslated,
  onToggleShowTranslated,
  isFullscreen,
  onToggleFullscreen,
  zenMode,
  onToggleZenMode,
  bottomOpen = true,
  onToggleBottom,
  theme = 'dark',
  onToggleTheme,
  onNewFile,
  onUploadFile,
  onDownloadCurrentFile,
  onDownloadAllFiles,
  onOpenGitHubPush,
  onOpenWasiDialog,
  onDownloadElectron,
  onPackageAsExe,
  onResetToDefaults,
  onFormatCurrent,
  onOpenFind,
  onOpenGoToLine,
  onReunderstand,
  onConvertAiView,
  onOpenSample,
  onInsertSnippet,
  onToggleSidePanel,
  onSetBottomPanel,
  onOpenCanvas,
  onRunCode,
  onRunNoSyntax,
  onRunWithoutUnderstanding,
  onOpenCommandPalette,
  onNavigateHome,
  onCloudIdChange,
  onLoadCloudFile,
}: IdeTitleBarProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://web.sdev.codes';

  const exportStandaloneHtml = () => {
    if (!activeFile) { toast.error('No file open'); return; }
    const outName = activeFile.name.replace(/\.sdev$/i, '') + '.html';
    const src = effectiveSource ?? activeFile.understood?.source ?? activeFile.content;
    downloadText(buildStandaloneHtmlApp(src, origin), outName, 'text/html');
    toast.success(`Exported standalone web app (${outName})`);
  };

  const downloadWindowsBat = () => {
    downloadText(buildWindowsInstallerBat(origin), 'sdev-installer.bat', 'application/bat');
    toast.success('Downloaded Windows CLI installer (sdev-installer.bat)');
  };

  const downloadAssetBlob = (url: string, filename: string, message: string) => {
    fetch(url)
      .then((r) => { if (!r.ok) throw new Error(`Download failed (${r.status})`); return r.blob(); })
      .then((b) => { downloadBlob(b, filename); toast.success(message); })
      .catch((e) => toast.error(e instanceof Error ? e.message : 'Download failed'));
  };

  return (
    <header
      data-testid="ide-titlebar"
      className="ide-titlebar relative z-20 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 px-2.5 py-1.5 flex-shrink-0 select-none 2xl:flex 2xl:justify-between 2xl:h-10 2xl:py-0"
    >
      {/* Left: Brand + Full Menu Bar */}
      <div className="flex items-center gap-1.5 min-w-0 2xl:shrink-0">
        <button
          type="button"
          onClick={onNavigateHome}
          className="flex shrink-0 items-center gap-2 pl-1 pr-1.5 py-1 rounded hover:bg-muted/50 transition-colors"
          title="Back to sdev home"
        >
          <SdevMark size={20} />
          <span className="hidden sm:inline font-display font-bold text-sm tracking-tight text-foreground">
            sdev
          </span>
          <span className="hidden xl:inline font-mono text-[9px] uppercase tracking-[0.18em] px-1.5 py-0.5 rounded border border-border bg-muted/40 text-muted-foreground">
            Workshop
          </span>
        </button>

        <div className="hidden md:block w-px h-4 bg-border mx-0.5" />

        {/* Desktop Menus */}
        <nav aria-label="IDE menu bar" className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&>button]:shrink-0">
          {/* File */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="ide-menu-btn font-mono">File</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60 bg-card border-border">
              <DropdownMenuItem onClick={onNewFile} className="text-xs gap-2 cursor-pointer">
                <Code className="w-3.5 h-3.5 text-primary" /> New File <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌥N</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onUploadFile} className="text-xs gap-2 cursor-pointer">
                <FolderOpen className="w-3.5 h-3.5" /> Open Local File…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onDownloadCurrentFile('written')} className="text-xs gap-2 cursor-pointer">
                <Save className="w-3.5 h-3.5" /> Save File (.sdev) <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃S</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onDownloadCurrentFile('translated')} className="text-xs gap-2 cursor-pointer">
                <Sparkles className="w-3.5 h-3.5 text-primary" /> Export Canonical (.sdev)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={exportStandaloneHtml} className="text-xs gap-2 cursor-pointer">
                <Globe className="w-3.5 h-3.5 text-primary" /> Export Standalone Web App (.html)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onDownloadAllFiles('written')} className="text-xs gap-2 cursor-pointer">
                <Download className="w-3.5 h-3.5" /> Download All Workspace Files
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onOpenGitHubPush} className="text-xs gap-2 cursor-pointer">
                <Github className="w-3.5 h-3.5" /> Push Workspace to GitHub…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Sample Programs</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onOpenSample('cortex-tour.sdev')} className="text-xs gap-2 cursor-pointer font-mono">
                cortex-tour.sdev (sdev Cortex)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onOpenSample('welcome.v2.sdev')} className="text-xs gap-2 cursor-pointer font-mono">
                welcome.v2.sdev (Prism v2)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onOpenSample('quiz.ai.sdev')} className="text-xs gap-2 cursor-pointer font-mono">
                quiz.ai.sdev (sdev:ai)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onOpenSample('todo.ai.sdev')} className="text-xs gap-2 cursor-pointer font-mono">
                todo.ai.sdev (sdev:ai)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onResetToDefaults} className="text-xs gap-2 cursor-pointer text-destructive">
                <RotateCcw className="w-3.5 h-3.5" /> Reset Starter Workspace
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Edit */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="ide-menu-btn font-mono">Edit</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60 bg-card border-border max-h-96 overflow-y-auto">
              <DropdownMenuItem onClick={onFormatCurrent} className="text-xs gap-2 cursor-pointer">
                <Wand2 className="w-3.5 h-3.5 text-primary" /> Format Document <span className="ml-auto font-mono text-[10px] text-muted-foreground">⇧⌃I</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onOpenFind} className="text-xs gap-2 cursor-pointer">
                <Search className="w-3.5 h-3.5" /> Find &amp; Replace <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃F</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onOpenGoToLine} className="text-xs gap-2 cursor-pointer">
                <ArrowRight className="w-3.5 h-3.5" /> Go to Line… <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃G</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onReunderstand} className="text-xs gap-2 cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5 text-primary" /> Re-understand Current File
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onConvertAiView} className="text-xs gap-2 cursor-pointer">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                {activeFile && /^\s*(\/\/[^\n]*\n\s*)*!#ai\b/.test(activeFile.content)
                  ? 'Convert sdev:ai → Plain sdev'
                  : 'Convert File → sdev:ai'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Insert Snippet</DropdownMenuLabel>
              {Object.entries(SNIPPETS).map(([name, snippet]) => (
                <DropdownMenuItem
                  key={name}
                  onClick={() => onInsertSnippet(name, snippet)}
                  className="text-xs gap-2 cursor-pointer font-mono"
                >
                  + {name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* View */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="ide-menu-btn font-mono">View</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60 bg-card border-border">
              <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Sidebar Panels</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onToggleSidePanel('explorer')} className="text-xs gap-2 cursor-pointer">
                <FolderOpen className="w-3.5 h-3.5" /> Explorer <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃B</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onToggleSidePanel('search')} className="text-xs gap-2 cursor-pointer">
                <Search className="w-3.5 h-3.5" /> Search Workspace <span className="ml-auto font-mono text-[10px] text-muted-foreground">⇧⌃F</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onToggleSidePanel('outline')} className="text-xs gap-2 cursor-pointer">
                <ListTree className="w-3.5 h-3.5" /> Symbol Outline <span className="ml-auto font-mono text-[10px] text-muted-foreground">⇧⌃O</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onToggleSidePanel('examples')} className="text-xs gap-2 cursor-pointer">
                <BookOpen className="w-3.5 h-3.5 text-primary" /> Examples &amp; Cheat Sheet
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Bottom Dock</DropdownMenuLabel>
              {onToggleBottom && (
                <DropdownMenuItem onClick={onToggleBottom} className="text-xs gap-2 cursor-pointer">
                  <PanelBottom className="w-3.5 h-3.5" /> {bottomOpen ? 'Hide Bottom Dock' : 'Show Bottom Dock'} <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃J</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => onSetBottomPanel('terminal')} className="text-xs gap-2 cursor-pointer">
                <Terminal className="w-3.5 h-3.5" /> Output &amp; REPL <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃`</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetBottomPanel('bytecode')} className="text-xs gap-2 cursor-pointer">
                <Cpu className="w-3.5 h-3.5 text-primary" /> Bytecode IR &amp; VM
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetBottomPanel('debugger')} className="text-xs gap-2 cursor-pointer">
                <History className="w-3.5 h-3.5 text-primary" /> Time-Travel Debugger
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetBottomPanel('scratchpad')} className="text-xs gap-2 cursor-pointer">
                <Sparkles className="w-3.5 h-3.5 text-primary" /> Live Scratchpad &amp; Bench
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onOpenCanvas} className="text-xs gap-2 cursor-pointer">
                <Palette className="w-3.5 h-3.5" /> 2D Canvas
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetBottomPanel('problems')} className="text-xs gap-2 cursor-pointer">
                <AlertCircle className="w-3.5 h-3.5" /> Problems <span className="ml-auto font-mono text-[10px] text-muted-foreground">⇧⌃M</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {onToggleZenMode && (
                <DropdownMenuItem onClick={onToggleZenMode} className="text-xs gap-2 cursor-pointer">
                  <Eye className="w-3.5 h-3.5" /> {zenMode ? 'Exit Zen Mode' : 'Zen Focus Mode'} <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃⌥Z</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={onToggleFullscreen} className="text-xs gap-2 cursor-pointer">
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'} <span className="ml-auto font-mono text-[10px] text-muted-foreground">F11</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Tools */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="ide-menu-btn font-mono">Tools</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 bg-card border-border">
              <DropdownMenuItem onClick={() => onToggleSidePanel('translator')} className="text-xs gap-2 cursor-pointer">
                <Wand2 className="w-3.5 h-3.5 text-primary" /> Polyglot Code Translator (Py/JS → sdev)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onToggleSidePanel('assistant')} className="text-xs gap-2 cursor-pointer">
                <Sparkles className="w-3.5 h-3.5 text-primary" /> SDev Doctor — Diagnose &amp; Fix
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onToggleSidePanel('runtime')} className="text-xs gap-2 cursor-pointer">
                <Cpu className="w-3.5 h-3.5 text-primary" /> Runtime &amp; API Explorer <span className="ml-auto font-mono text-[10px] text-muted-foreground">F1</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onToggleSidePanel('hardware')} className="text-xs gap-2 cursor-pointer">
                <Usb className="w-3.5 h-3.5 text-primary" /> Hardware Boards &amp; Simulator
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onToggleSidePanel('classroom')} className="text-xs gap-2 cursor-pointer">
                <Users className="w-3.5 h-3.5 text-primary" /> Live Classroom &amp; Pair Rooms
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onToggleSidePanel('personal')} className="text-xs gap-2 cursor-pointer">
                <Languages className="w-3.5 h-3.5 text-primary" /> Personal Dialects, Libs &amp; Extensions
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onOpenWasiDialog} className="text-xs gap-2 cursor-pointer">
                <Boxes className="w-3.5 h-3.5 text-primary" /> Build WASI 0.2 Component (.wasm)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onPackageAsExe} className="text-xs gap-2 cursor-pointer">
                <Monitor className="w-3.5 h-3.5 text-primary" /> Package Standalone Windows .exe
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Run */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="ide-menu-btn font-mono">Run</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 bg-card border-border">
              <DropdownMenuItem onClick={onRunCode} className="text-xs gap-2 cursor-pointer font-medium">
                <Play className="w-3.5 h-3.5 text-primary fill-current" /> Run Program <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃↵</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onRunWithoutUnderstanding} className="text-xs gap-2 cursor-pointer">
                <Zap className="w-3.5 h-3.5" /> Run Raw (Skip Understander) <span className="ml-auto font-mono text-[10px] text-muted-foreground">⇧⌃↵</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onReunderstand} className="text-xs gap-2 cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5" /> Re-understand &amp; Run
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Execution Engine</DropdownMenuLabel>
              {RUNTIMES.map((rt) => (
                <DropdownMenuItem key={rt.id} onClick={() => onSetRunMode(rt.id)} className="text-xs gap-2 cursor-pointer" title={rt.tip}>
                  {rt.id === 'vm' ? <Cpu className="w-3.5 h-3.5 text-primary" /> : rt.selfHosted ? <Sparkles className="w-3.5 h-3.5 text-primary" /> : <Zap className="w-3.5 h-3.5 text-primary" />}
                  {rt.label} {runMode === rt.id && <span className="ml-auto text-primary font-bold">✓</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onSetBottomPanel('bytecode')} className="text-xs gap-2 cursor-pointer">
                <Cpu className="w-3.5 h-3.5" /> Inspect Bytecode Disassembly
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetBottomPanel('debugger')} className="text-xs gap-2 cursor-pointer">
                <History className="w-3.5 h-3.5" /> Step in Time-Travel Debugger
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Help */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="ide-menu-btn font-mono">Help</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56 bg-card border-border">
              <DropdownMenuItem onClick={() => onToggleSidePanel('examples')} className="text-xs gap-2 cursor-pointer">
                <BookOpen className="w-3.5 h-3.5 text-primary" /> Quick Reference &amp; Examples
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => window.open('/docs', '_blank')} className="text-xs gap-2 cursor-pointer">
                <Globe className="w-3.5 h-3.5" /> Documentation Reader
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => window.open('/docs/self-hosting-design-guide', '_blank')} className="text-xs gap-2 cursor-pointer">
                <Cpu className="w-3.5 h-3.5" /> Self-Hosting Monograph
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onOpenCommandPalette} className="text-xs gap-2 cursor-pointer">
                <Command className="w-3.5 h-3.5" /> Command Palette <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃P</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={openCookieSettings} className="text-xs gap-2 cursor-pointer">
                <Globe className="w-3.5 h-3.5" /> Cookie settings
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <div className="px-2.5 py-1.5 text-[11px] text-muted-foreground space-y-1 font-mono">
                <div className="flex justify-between"><span>Run program</span><kbd>⌃↵</kbd></div>
                <div className="flex justify-between"><span>Command palette</span><kbd>⌃P</kbd></div>
                <div className="flex justify-between"><span>API hover lookup</span><kbd>F1</kbd></div>
                <div className="flex justify-between"><span>Format file</span><kbd>⇧⌃I</kbd></div>
                <div className="flex justify-between"><span>Toggle dock</span><kbd>⌃J</kbd></div>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
      </div>

      {/* Center: Quick Command Bar */}
      <button
        type="button"
        onClick={onOpenCommandPalette}
        data-testid="ide-command-trigger"
        className="hidden lg:flex min-w-0 items-center justify-between gap-3 w-64 2xl:w-auto 2xl:flex-1 2xl:max-w-72 h-7 px-2.5 rounded-md border border-border bg-background/60 hover:bg-muted/40 hover:border-foreground/30 text-xs font-mono text-muted-foreground transition-colors"
      >
        <span className="flex items-center gap-1.5 truncate">
          <Search className="w-3 h-3 shrink-0" />
          <span className="truncate">{activeFile ? activeFile.name : 'Jump to file or command…'}</span>
        </span>
        <kbd className="text-[10px] px-1.5 py-0.2 rounded border border-border bg-card text-muted-foreground">⌃P</kbd>
      </button>

      {/* Right: Runtime, Language, Run, Export, Theme, Account */}
      <div role="toolbar" aria-label="Editor actions" className="col-span-2 flex min-w-0 flex-wrap items-center gap-1.5 2xl:shrink-0 2xl:flex-nowrap [&>*]:shrink-0">
        <button aria-label="Search website from editor" onClick={openSpotlight} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-muted"><Search className="h-3.5 w-3.5"/></button>
        <button aria-label="Ask sdev from editor" onClick={()=>openAssistant()} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-muted"><Sparkles className="h-3.5 w-3.5"/></button>
        {/* Spoken Language Selector */}
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="flex items-center gap-1 border border-border rounded-md px-1.5 h-7 bg-background/40">
              <Languages className="w-3 h-3 text-muted-foreground flex-shrink-0" />
              <Select value={selectedLanguage} onValueChange={onSelectLanguage}>
                <SelectTrigger className="h-5 w-[86px] border-0 bg-transparent text-[11px] p-0 focus:ring-0 font-mono text-muted-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border max-h-64">
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <SelectItem key={lang.value} value={lang.value} className="text-xs font-mono cursor-pointer">
                      {lang.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </TooltipTrigger>
          <TooltipContent>
            <div className="text-xs">
              <div className="font-semibold mb-0.5">Spoken Keyword Language</div>
              <div className="text-muted-foreground">Write sdev in 26 human languages; auto-translates to canonical sdev.</div>
              {(lastResult?.detectedLanguage || activeFile?.understood?.detectedLanguage) && (
                <div className="mt-1 text-primary font-mono">
                  Detected: {lastResult?.detectedLanguage ?? activeFile?.understood?.detectedLanguage}
                </div>
              )}
            </div>
          </TooltipContent>
        </Tooltip>

        {hasTranslation && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={showTranslated ? 'secondary' : 'ghost'}
                size="sm"
                className="h-7 w-7 p-0 text-muted-foreground hover:text-primary"
                onClick={onToggleShowTranslated}
                aria-label={showTranslated ? 'Show original code' : 'Preview translated sdev'}
              >
                {showTranslated ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{showTranslated ? 'Show original code' : 'Preview canonical sdev'}</TooltipContent>
          </Tooltip>
        )}

        {/* Chosen default; the active-file runtime is explained separately. */}
        <div
          role="group"
          aria-label="Execution runtime"
          title={runModeNote}
          className="flex items-center border border-border rounded-md overflow-hidden bg-background/50 h-7 p-0.5 gap-0.5"
        >
          {RUNTIMES.map((rt) => ({ id: rt.id, label: rt.short, tip: rt.tip }))
          .map((rt) => (
            <Tooltip key={rt.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  data-testid={`ide-runtime-${rt.id}`}
                  aria-pressed={runMode === rt.id}
                  onClick={() => onSetRunMode(rt.id)}
                  className={`px-2 h-full rounded text-[11px] font-mono transition-colors ${
                    runMode === rt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {rt.label}
                </button>
              </TooltipTrigger>
              <TooltipContent>{runModeNote ? `${rt.tip} — ${runModeNote}` : rt.tip}</TooltipContent>
            </Tooltip>
          ))}
        </div>
        {runModeNote && <span className="max-w-52 text-[10px] text-muted-foreground" title={runModeNote}>{runModeNote}</span>}

        <Button
          size="sm"
          variant="outline"
          data-testid="ide-no-syntax-button"
          onClick={onRunNoSyntax}
          disabled={isRunning || isTranslating}
          title="Read your intent, then run it — no need to select v1"
          className="h-7 px-2 text-xs font-mono gap-1"
        >
          <Wand2 className="w-3 h-3" /> No-Syntax
        </Button>

        {/* Electric Lime Split Run Button */}
        <div className="flex items-center">
          <Button
            size="sm"
            data-testid="ide-run-button"
            onClick={onRunCode}
            disabled={isRunning || isTranslating}
            className="ide-run-btn gap-1.5 font-mono font-semibold h-7 px-3 text-xs rounded-l-md rounded-r-none border-0"
          >
            {isTranslating ? (
              <span className="flex items-center gap-1"><RefreshCw className="w-3 h-3 animate-spin" /> Translating</span>
            ) : isRunning ? (
              <span className="flex items-center gap-1"><RefreshCw className="w-3 h-3 animate-spin" /> Running</span>
            ) : (
              <><Play className="w-3 h-3 fill-current" /> Run</>
            )}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                disabled={isRunning || isTranslating}
                aria-label="Run options"
                className="ide-run-btn h-7 px-1.5 rounded-r-md rounded-l-none border-0 border-l border-black/20"
              >
                <ChevronDown className="w-3 h-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 bg-card border-border">
              <DropdownMenuItem onClick={onRunCode} className="text-xs gap-2 cursor-pointer font-medium">
                <Play className="w-3.5 h-3.5 text-primary fill-current" /> Run Program <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃↵</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onRunWithoutUnderstanding} className="text-xs gap-2 cursor-pointer">
                <Zap className="w-3.5 h-3.5" /> Run without Understanding <span className="ml-auto font-mono text-[10px] text-muted-foreground">⇧⌃↵</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onReunderstand} className="text-xs gap-2 cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5" /> Re-understand &amp; Run
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onSetBottomPanel('bytecode')} className="text-xs gap-2 cursor-pointer">
                <Cpu className="w-3.5 h-3.5 text-primary" /> Open Bytecode Disassembler
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetBottomPanel('debugger')} className="text-xs gap-2 cursor-pointer">
                <History className="w-3.5 h-3.5 text-primary" /> Open Time-Travel Debugger
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Unified Export & Downloads Dropdown */}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1 text-xs border-border h-7 px-2 font-mono" aria-label="Export and downloads">
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">Export</span>
                  <ChevronDown className="w-2.5 h-2.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Save, Export &amp; Tooling Downloads</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-64 bg-card border-border max-h-[82vh] overflow-y-auto">
            <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Current File &amp; Workspace</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => onDownloadCurrentFile('written')} className="gap-2 text-xs cursor-pointer">
              <Save className="w-3.5 h-3.5 text-primary" /> Save .sdev (as written) <span className="ml-auto font-mono text-[10px] text-muted-foreground">⌃S</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onDownloadCurrentFile('translated')} className="gap-2 text-xs cursor-pointer">
              <Sparkles className="w-3.5 h-3.5 text-primary" /> Save canonical .sdev
            </DropdownMenuItem>
            <DropdownMenuItem onClick={exportStandaloneHtml} className="gap-2 text-xs cursor-pointer">
              <Globe className="w-3.5 h-3.5 text-primary" /> Export Standalone HTML App
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onDownloadAllFiles('written')} className="gap-2 text-xs cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Download All Workspace Files
            </DropdownMenuItem>

            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Native &amp; WebAssembly Targets</DropdownMenuLabel>
            <DropdownMenuItem onClick={onOpenWasiDialog} className="gap-2 text-xs cursor-pointer">
              <Boxes className="w-3.5 h-3.5 text-primary" />
              <div>
                <div className="font-medium">WASI 0.2 Component (.wasm)</div>
                <div className="text-muted-foreground text-[10px]">.wit + Node / Python / Rust / Go</div>
              </div>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onPackageAsExe} className="gap-2 text-xs cursor-pointer">
              <Cpu className="w-3.5 h-3.5 text-primary" />
              <div>
                <div className="font-medium">Windows Executable (.exe)</div>
                <div className="text-muted-foreground text-[10px]">Single-file native bundle</div>
              </div>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onDownloadElectron} className="gap-2 text-xs cursor-pointer">
              <Monitor className="w-3.5 h-3.5 text-primary" />
              <div>
                <div className="font-medium">Desktop IDE Wrapper</div>
                <div className="text-muted-foreground text-[10px]">Electron project scaffold</div>
              </div>
            </DropdownMenuItem>

            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">CLI, Extension &amp; Books (v{RELEASE.version})</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => downloadAssetBlob('/downloads/sdev-language.vsix', 'sdev-language.vsix', 'Downloaded VS Code Extension (.vsix)')}
              className="gap-2 text-xs cursor-pointer"
            >
              <Puzzle className="w-3.5 h-3.5 text-primary" /> VS Code Extension (.vsix)
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => downloadAssetBlob('/downloads/sdev.mjs', 'sdev.mjs', 'Downloaded sdev.mjs CLI')}
              className="gap-2 text-xs cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-primary" /> Node CLI (sdev.mjs)
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => downloadAssetBlob('/sdev-compiler.mjs', 'sdev-compiler.mjs', 'Downloaded Bytecode Compiler CLI')}
              className="gap-2 text-xs cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5 text-primary" /> Bytecode Compiler (sdev-compiler.mjs)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={downloadWindowsBat} className="gap-2 text-xs cursor-pointer">
              <Monitor className="w-3.5 h-3.5 text-primary" /> Windows Setup Script (.bat)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => window.open('/sdev-interpreter.py', '_blank')} className="gap-2 text-xs cursor-pointer">
              <FileCode className="w-3.5 h-3.5" /> Python Interpreter (.py)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => window.open('/sdev-interpreter.js', '_blank')} className="gap-2 text-xs cursor-pointer">
              <FileCode className="w-3.5 h-3.5" /> Browser/Node Interpreter (.js)
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => { const a = document.createElement('a'); a.href = '/sdev-book-en.pdf'; a.download = 'sdev-book-en.pdf'; a.click(); }} className="gap-2 text-xs cursor-pointer">
              <BookOpen className="w-3.5 h-3.5 text-primary" /> The sdev Book (EN · PDF)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => { const a = document.createElement('a'); a.href = '/sdev-book-bg.pdf'; a.download = 'sdev-book-bg.pdf'; a.click(); }} className="gap-2 text-xs cursor-pointer">
              <BookOpen className="w-3.5 h-3.5 text-primary" /> Книга за sdev (BG · PDF)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {onToggleBottom && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={onToggleBottom}
                aria-label={bottomOpen ? 'Hide bottom dock' : 'Show bottom dock'}
                className={`inline-flex h-7 w-7 p-0 ${bottomOpen ? 'text-primary bg-primary/10' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <PanelBottom className="w-3.5 h-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{bottomOpen ? 'Hide Bottom Dock (Ctrl+J)' : 'Show Bottom Dock (Ctrl+J)'}</TooltipContent>
          </Tooltip>
        )}

        {onToggleTheme && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                data-testid="ide-theme-toggle"
                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                onClick={onToggleTheme}
                aria-label={theme === 'light' ? 'Switch to Graphite dark theme' : 'Switch to Paper light theme'}
              >
                {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{theme === 'light' ? 'Graphite (dark) theme' : 'Paper (light) theme'}</TooltipContent>
          </Tooltip>
        )}

        {activeFile && (
          <UserMenu
            currentName={activeFile.name}
            currentContent={activeFile.content}
            currentCloudId={currentCloudId}
            onCloudIdChange={onCloudIdChange}
            onLoadFile={onLoadCloudFile}
          />
        )}
      </div>
    </header>
  );
}
