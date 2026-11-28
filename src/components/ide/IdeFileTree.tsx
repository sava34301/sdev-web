import { useState, useMemo } from 'react';
import {
  FileCode, FolderOpen, Folder, Plus, Trash2, Edit3, Check, X, Upload,
  ChevronRight, ChevronDown, FolderPlus, Cloud, Copy, Download, RotateCcw, Search,
} from 'lucide-react';
import { downloadText } from '@/lib/download';
import type { IdeFile, IdeFolder } from '@/ide/types';

interface Props {
  files: IdeFile[];
  folders: IdeFolder[];
  activeId: string;
  onSelect: (id: string) => void;
  onNewFile: (folderId: string | null) => void;
  onNewFolder: (parentId: string | null) => void;
  onDelete: (id: string) => void;
  onDeleteFolder: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onRenameFolder: (id: string, name: string) => void;
  onToggleFolder: (id: string) => void;
  onDuplicateFile?: (id: string) => void;
  onMoveFile?: (fileId: string, folderId: string | null) => void;
  onResetStarters?: () => void;
  onUpload?: () => void;
  syncStatus?: 'synced' | 'syncing' | 'local';
}

export function IdeFileTree({
  files, folders, activeId, onSelect, onNewFile, onNewFolder, onDelete, onDeleteFolder,
  onRename, onRenameFolder, onToggleFolder, onDuplicateFile, onMoveFile, onResetStarters,
  onUpload, syncStatus = 'local',
}: Props) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [filter, setFilter] = useState('');
  const [dragFileId, setDragFileId] = useState<string | null>(null);

  const normalizedFilter = filter.trim().toLowerCase();

  const tree = useMemo(() => {
    const childFolders = (parentId: string | null) => folders.filter((f) => f.parentId === parentId);
    const childFiles = (folderId: string | null) =>
      files.filter((f) => {
        if (normalizedFilter) return f.name.toLowerCase().includes(normalizedFilter);
        return (f.folderId ?? null) === folderId;
      });
    return { childFolders, childFiles };
  }, [files, folders, normalizedFilter]);

  const startRename = (id: string, currentName: string) => {
    setRenamingId(id);
    setRenameVal(currentName);
  };

  const commitRename = (id: string, isFolder: boolean) => {
    const v = renameVal.trim();
    if (v) (isFolder ? onRenameFolder : onRename)(id, v);
    setRenamingId(null);
  };

  const renderRow = (params: {
    id: string;
    name: string;
    depth: number;
    isFolder: boolean;
    expanded?: boolean;
    modified?: boolean;
    content?: string;
  }) => {
    const { id, name, depth, isFolder, expanded, modified, content } = params;
    const Icon = isFolder ? (expanded ? ChevronDown : ChevronRight) : FileCode;
    const FolderIcon = expanded ? FolderOpen : Folder;
    const isActive = !isFolder && activeId === id;
    return (
      <div
        key={id}
        draggable={!isFolder && Boolean(onMoveFile)}
        onDragStart={() => { if (!isFolder) setDragFileId(id); }}
        onDragEnd={() => setDragFileId(null)}
        onDragOver={(e) => { if (isFolder && dragFileId) e.preventDefault(); }}
        onDrop={(e) => {
          if (isFolder && dragFileId && onMoveFile) {
            e.preventDefault();
            onMoveFile(dragFileId, id);
            setDragFileId(null);
          }
        }}
        onClick={() => (isFolder ? onToggleFolder(id) : onSelect(id))}
        style={{ paddingLeft: 8 + depth * 12 }}
        className={`group flex items-center gap-1.5 pr-2 py-1 cursor-pointer transition-colors text-[12px] font-mono ${
          isActive
            ? 'bg-primary/15 text-foreground font-medium'
            : 'text-muted-foreground hover:bg-muted/45 hover:text-foreground'
        }`}
      >
        {isFolder ? <Icon className="w-3 h-3 flex-shrink-0 opacity-70" /> : <span className="w-2" />}
        {isFolder ? (
          <FolderIcon className="w-3.5 h-3.5 flex-shrink-0 text-primary" />
        ) : (
          <FileCode className={`w-3.5 h-3.5 flex-shrink-0 ${isActive ? 'text-primary' : 'opacity-70'}`} />
        )}
        {renamingId === id ? (
          <div className="flex items-center gap-1 flex-1" onClick={(e) => e.stopPropagation()}>
            <input
              autoFocus
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename(id, isFolder);
                if (e.key === 'Escape') setRenamingId(null);
              }}
              className="flex-1 bg-background border border-border rounded px-1.5 py-0.5 text-xs text-foreground outline-none focus:border-primary"
            />
            <button type="button" onClick={() => commitRename(id, isFolder)} className="text-primary">
              <Check className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => setRenamingId(null)} className="text-muted-foreground">
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <>
            <span className="flex-1 truncate">{name}</span>
            {modified && <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" title="Modified" />}
            <div className="hidden group-hover:flex items-center gap-0.5">
              {isFolder && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onNewFile(id); }}
                  className="p-0.5 rounded hover:bg-muted hover:text-primary"
                  title="New file in folder"
                >
                  <Plus className="w-3 h-3" />
                </button>
              )}
              {isFolder && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onNewFolder(id); }}
                  className="p-0.5 rounded hover:bg-muted hover:text-primary"
                  title="New subfolder"
                >
                  <FolderPlus className="w-3 h-3" />
                </button>
              )}
              {!isFolder && onDuplicateFile && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onDuplicateFile(id); }}
                  className="p-0.5 rounded hover:bg-muted hover:text-primary"
                  title="Duplicate file"
                >
                  <Copy className="w-3 h-3" />
                </button>
              )}
              {!isFolder && content !== undefined && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); downloadText(content, name); }}
                  className="p-0.5 rounded hover:bg-muted hover:text-primary"
                  title="Download file"
                >
                  <Download className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); startRename(id, name); }}
                className="p-0.5 rounded hover:bg-muted hover:text-primary"
                title="Rename"
              >
                <Edit3 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (isFolder) onDeleteFolder(id);
                  else onDelete(id);
                }}
                className="p-0.5 rounded hover:bg-muted hover:text-destructive"
                title="Delete"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const renderFolder = (folder: IdeFolder, depth: number): React.ReactNode => {
    const expanded = folder.expanded ?? true;
    return (
      <div key={folder.id}>
        {renderRow({ id: folder.id, name: folder.name, depth, isFolder: true, expanded })}
        {expanded && (
          <>
            {tree.childFolders(folder.id).map((f) => renderFolder(f, depth + 1))}
            {tree.childFiles(folder.id).map((file) =>
              renderRow({
                id: file.id,
                name: file.name,
                depth: depth + 1,
                isFolder: false,
                modified: file.modified,
                content: file.content,
              })
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full select-none">
      {/* Header */}
      <div className="flex items-center justify-between px-3 h-9 border-b border-border/50 bg-muted/15 shrink-0">
        <span className="text-[11px] font-mono font-semibold text-muted-foreground uppercase tracking-[0.12em]">
          Explorer
        </span>
        <div className="flex items-center gap-0.5">
          {syncStatus === 'syncing' && <span title="Syncing to cloud"><Cloud className="w-3.5 h-3.5 text-primary animate-pulse mr-1" /></span>}
          {syncStatus === 'synced' && <span title="Synced to cloud"><Cloud className="w-3.5 h-3.5 text-primary mr-1" /></span>}
          {onUpload && (
            <button type="button" onClick={onUpload} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground" title="Import local .sdev file">
              <Upload className="w-3.5 h-3.5" />
            </button>
          )}
          <button type="button" onClick={() => onNewFolder(null)} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground" title="New folder">
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => onNewFile(null)} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground" title="New file">
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Filter Input */}
      {files.length > 4 && (
        <div className="px-2.5 py-1.5 border-b border-border/30">
          <div className="relative">
            <Search className="w-3 h-3 text-muted-foreground/60 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter files…"
              className="w-full h-6 pl-6 pr-2 rounded bg-background/60 border border-border/50 text-[11px] font-mono text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary"
            />
          </div>
        </div>
      )}

      {/* Tree (supports dropping onto root) */}
      <div
        className="flex-1 overflow-y-auto py-1"
        onDragOver={(e) => { if (dragFileId) e.preventDefault(); }}
        onDrop={(e) => {
          if (dragFileId && onMoveFile) {
            e.preventDefault();
            onMoveFile(dragFileId, null);
            setDragFileId(null);
          }
        }}
      >
        {!normalizedFilter && tree.childFolders(null).map((f) => renderFolder(f, 0))}
        {tree.childFiles(null).map((file) =>
          renderRow({
            id: file.id,
            name: file.name,
            depth: 0,
            isFolder: false,
            modified: file.modified,
            content: file.content,
          })
        )}
        {files.length === 0 && folders.length === 0 && (
          <div className="text-xs font-mono text-muted-foreground/60 text-center py-6 px-3">
            Workspace is empty. Click + to create a file.
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-border/50 px-3 py-1.5 flex items-center justify-between text-[10px] font-mono text-muted-foreground/75 shrink-0">
        <span>
          {files.length} file{files.length !== 1 ? 's' : ''}
          {folders.length > 0 ? ` · ${folders.length} folder${folders.length !== 1 ? 's' : ''}` : ''}
        </span>
        {onResetStarters && (
          <button
            type="button"
            onClick={onResetStarters}
            className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
            title="Restore default starter files"
          >
            <RotateCcw className="w-2.5 h-2.5" /> Starters
          </button>
        )}
      </div>
    </div>
  );
}
