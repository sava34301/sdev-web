import type { ReactNode } from 'react';
import { Zap, Cpu, Sparkles, AlertTriangle, CheckCircle2, Clock, GitBranch, AlertCircle } from 'lucide-react';
import type { IdeFile, RunMode } from '@/ide/types';

interface Props {
  statusMsg: string;
  runMode: RunMode;
  /** set when the active file (header or dialect) overrides the chosen engine */
  runModeNote?: string;
  onCycleRunMode?: () => void;
  activeFile?: IdeFile;
  lines: number;
  chars: number;
  cursor: { line: number; col: number };
  selection: number;
  execTime: number | null;
  error: boolean;
  problemsCount?: number;
  onOpenProblems?: () => void;
  onOpenGoToLine?: () => void;
  onOpenGitHubPush?: () => void;
  onToggleBottom?: () => void;
  /** extra segments rendered on the right, e.g. the dialect switcher */
  extra?: ReactNode;
}

export function IdeStatusBar({
  statusMsg,
  runMode,
  runModeNote,
  onCycleRunMode,
  activeFile,
  lines,
  chars,
  cursor,
  selection,
  execTime,
  error,
  problemsCount = 0,
  onOpenProblems,
  onOpenGoToLine,
  onOpenGitHubPush,
  onToggleBottom,
  extra,
}: Props) {
  const runtimeLabel =
    runMode === 'v2'
      ? 'v2 Self-Hosted'
      : runMode === 'vm'
        ? 'v1 Bytecode VM'
        : 'v1 Interpreter';

  return (
    <footer
      data-testid="ide-statusbar"
      className="ide-statusbar flex items-center justify-between flex-shrink-0 font-mono select-none"
      data-state={error ? 'error' : 'ok'}
    >
      <div className="flex items-center h-full">
        <button
          type="button"
          onClick={onOpenGitHubPush}
          className="ide-status-seg"
          title="Push workspace to GitHub"
        >
          <GitBranch className="w-3 h-3" /> main
        </button>

        {onOpenProblems && (
          <button
            type="button"
            onClick={onOpenProblems}
            className="ide-status-seg"
            title="Open Problems panel (Ctrl+Shift+M)"
          >
            <AlertCircle className={`w-3 h-3 ${problemsCount > 0 && !error ? 'text-destructive' : ''}`} />
            <span>{problemsCount}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleBottom}
          className="ide-status-seg max-w-[260px] truncate"
          title="Toggle Output Dock (Ctrl+J)"
        >
          {error ? (
            <><AlertTriangle className="w-3 h-3 shrink-0" /> <span className="truncate">{statusMsg}</span></>
          ) : (
            <><CheckCircle2 className="w-3 h-3 ide-status-accent shrink-0" /> <span className="truncate">{statusMsg}</span></>
          )}
        </button>

        <button
          type="button"
          onClick={onCycleRunMode}
          className="ide-status-seg"
          title={
            runModeNote
              ? `${runModeNote}. Click to change the default runtime for other files (v1 Interp → v1 VM → v2 Self-Hosted)`
              : 'Click to cycle execution runtime (v1 Interp → v1 VM → v2 Self-Hosted)'
          }
        >
          {runMode === 'v2' ? (
            <Sparkles className="w-3 h-3 ide-status-accent" />
          ) : runMode === 'vm' ? (
            <Cpu className="w-3 h-3 ide-status-accent" />
          ) : (
            <Zap className="w-3 h-3 ide-status-accent" />
          )}
          <span>{runtimeLabel}</span>
        </button>

        {execTime !== null && (
          <span className="ide-status-seg">
            <Clock className="w-3 h-3" /> {execTime}ms
          </span>
        )}
      </div>

      <div className="flex items-center h-full">
        {activeFile && (
          <>
            {selection > 0 && <span className="ide-status-seg">{selection} sel</span>}
            <button
              type="button"
              onClick={onOpenGoToLine}
              className="ide-status-seg"
              title="Go to Line (Ctrl+G)"
            >
              Ln {cursor.line}, Col {cursor.col}
            </button>
            <span className="ide-status-seg hidden sm:inline-flex">{lines} L · {chars} ch</span>
            <span className="ide-status-seg hidden md:inline-flex">UTF-8</span>
          </>
        )}
        {extra}
      </div>
    </footer>
  );
}
