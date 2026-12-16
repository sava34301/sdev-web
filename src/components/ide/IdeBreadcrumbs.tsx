import { ChevronRight, FileCode, Folder, Wand2, Copy, Check } from 'lucide-react';
import { useClipboard } from '@/hooks/useClipboard';
import type { IdeFile, IdeFolder } from '@/ide/types';

interface Props {
  file?: IdeFile;
  folders: IdeFolder[];
  onFormat?: () => void;
}

export function IdeBreadcrumbs({ file, folders, onFormat }: Props) {
  const { copied, copy } = useClipboard({ timeoutMs: 1400 });
  if (!file) return null;

  const path: string[] = [];
  let cursor: string | null | undefined = file.folderId ?? null;
  while (cursor) {
    const f = folders.find((x) => x.id === cursor);
    if (!f) break;
    path.unshift(f.name);
    cursor = f.parentId;
  }

  const head = file.content.split('\n', 5).join('\n');
  const badge = /^\s*#!sdev\s+cortex\b/m.test(head)
    ? 'Cortex'
    : /^\s*#!sdev\s+v2\b/m.test(head)
      ? 'v2 Prism'
    : /^\s*(\/\/[^\n]*\n\s*)*!#ai\b/.test(file.content)
      ? 'sdev:ai'
      : /^[ \t]*board\s+/m.test(file.content)
        ? 'hardware'
        : /\bpage\s*\(/.test(file.content)
          ? 'web dsl'
          : /\bwindow\s*\(/.test(file.content)
            ? 'ui app'
            : /\bcanvas\s*\(/.test(file.content)
              ? 'canvas 2d'
              : null;

  return (
    <div className="flex items-center justify-between gap-2 px-3 h-7 text-[11px] font-mono text-muted-foreground bg-muted/15 border-b border-border/50 select-none flex-shrink-0">
      <div className="flex items-center gap-1 min-w-0 truncate">
        <span className="opacity-60">workspace</span>
        {path.map((p, i) => (
          <span key={i} className="flex items-center gap-1">
            <ChevronRight className="w-3 h-3 opacity-40" />
            <Folder className="w-3 h-3 opacity-60" />
            <span>{p}</span>
          </span>
        ))}
        <ChevronRight className="w-3 h-3 opacity-40" />
        <FileCode className="w-3 h-3 text-primary" />
        <span className="text-foreground font-medium truncate">{file.name}</span>
        {badge && (
          <span className="ml-1.5 px-1.5 py-0.2 rounded bg-primary/12 text-primary border border-primary/25 text-[10px] uppercase tracking-wider">
            {badge}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {onFormat && (
          <button
            type="button"
            onClick={onFormat}
            title="Format Document (Ctrl+Shift+I)"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-muted text-[10px] text-muted-foreground hover:text-foreground transition-colors"
          >
            <Wand2 className="w-2.5 h-2.5" /> Format
          </button>
        )}
        <button
          type="button"
          onClick={() => copy(file.content)}
          title="Copy file contents"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-muted text-[10px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {copied ? <Check className="w-2.5 h-2.5 text-primary" /> : <Copy className="w-2.5 h-2.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}
