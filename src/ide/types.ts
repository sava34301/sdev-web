export interface IdeFile {
  id: string;
  name: string;
  content: string;
  modified?: boolean;
  folderId?: string | null; // null = root
  cloudId?: string | null;  // backing cloud row id (when synced)
  /** hidden: what the understander made of this exact content, so a re-run skips the thinking */
  understood?: {
    key: string;
    /** fnv-1a checksum of the stripped written body this reading belongs to */
    bodySum?: string;
    source: string;
    notesCount?: number;
    brainUsed?: 'none' | 'local' | 'online';
    fromCache?: boolean;
    detectedLanguage?: string | null;
    /** number of compact recipe ops when stored/loaded via the hidden file signature */
    recipeOps?: number;
  };
}

export interface IdeFolder {
  id: string;
  name: string;
  parentId: string | null;
  cloudId?: string | null;
  expanded?: boolean;
}

/** v1 TS interpreter · v1 TS bytecode VM · v2 self-hosted compiler · sdev Cortex typed compiler · self-hosted interpreter (interpreter.sdev) · self-hosted v1 compiler (v1_self.sdev) */
export type RunMode = 'interpreter' | 'vm' | 'v2' | 'cortex' | 'self-interp' | 'v1-self';

export type SidePanel =
  | 'explorer'
  | 'search'
  | 'outline'
  | 'problems'
  | 'examples'
  | 'translator'
  | 'assistant'
  | 'settings'
  | 'hardware'
  | 'personal'
  | 'runtime'
  | 'classroom'
  | 'concepts'
  | 'views'
  | null;

export type BottomPanel =
  | 'terminal'
  | 'bytecode'
  | 'debugger'
  | 'scratchpad'
  | 'canvas'
  | 'app'
  | 'web'
  | 'problems';

export interface IdeSettings {
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  theme: 'dark' | 'midnight' | 'sky' | 'sunset' | 'light';
  lineNumbers: boolean;
  autoSave: boolean;
  fontFamily: string;
}
