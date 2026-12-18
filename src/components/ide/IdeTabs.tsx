import { X, FileCode2, FileText, FileJson, Braces, Circle, Plus, BookOpen } from 'lucide-react';
import type { IdeFile } from '@/ide/types';

interface Props {
  files: IdeFile[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNewFile?: () => void;
  onOpenExamples?: () => void;
}

function fileIcon(name: string) {
  if (name.endsWith('.md')) return { Icon: FileText, color: 'text-muted-foreground' };
  if (name.endsWith('.sdevbook')) return { Icon: BookOpen, color: 'text-primary' };
  if (name.endsWith('.json')) return { Icon: FileJson, color: 'text-amber-500' };
  if (name.endsWith('.js') || name.endsWith('.ts')) return { Icon: Braces, color: 'text-primary' };
  if (name.endsWith('.sdev')) return { Icon: FileCode2, color: 'text-primary' };
  return { Icon: FileCode2, color: 'text-muted-foreground' };
}

export function IdeTabs({ files, activeId, onSelect, onClose, onNewFile, onOpenExamples }: Props) {
  return (
    <div className="ide-tabsbar flex items-center overflow-x-auto flex-shrink-0 scrollbar-none">
      {files.map((file) => {
        const isActive = file.id === activeId;
        const { Icon, color } = fileIcon(file.name);
        return (
          <div
            key={file.id}
            data-testid={`ide-tab-${file.name}`}
            data-active={isActive}
            onClick={() => onSelect(file.id)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onClose(file.id);
              }
            }}
            className="ide-tab group"
          >
            <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${isActive ? color : 'opacity-65'}`} />
            <span className="truncate max-w-[160px]">{file.name}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose(file.id);
              }}
              className={`ml-1 w-4 h-4 flex items-center justify-center rounded hover:bg-muted hover:text-destructive transition-colors ${
                isActive || file.modified ? 'opacity-80' : 'opacity-0 group-hover:opacity-80'
              }`}
              aria-label={`Close ${file.name}`}
            >
              {file.modified ? (
                <>
                  <Circle className="w-2 h-2 fill-primary text-primary group-hover:hidden" />
                  <X className="w-3 h-3 hidden group-hover:block" />
                </>
              ) : (
                <X className="w-3 h-3" />
              )}
            </button>
          </div>
        );
      })}

      {onNewFile && (
        <button
          type="button"
          onClick={onNewFile}
          title="New File (Alt+N)"
          aria-label="New file"
          className="h-[33px] w-8 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      )}

      <div className="flex-1" />

      {onOpenExamples && (
        <button
          type="button"
          onClick={onOpenExamples}
          className="hidden sm:inline-flex items-center gap-1.5 mr-2 px-2 py-1 rounded text-[11px] font-mono text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors shrink-0"
          title="Browse starter examples & cheat sheet"
        >
          <BookOpen className="w-3 h-3 text-primary" /> Examples
        </button>
      )}
    </div>
  );
}
