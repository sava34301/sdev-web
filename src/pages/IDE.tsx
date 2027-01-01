import { useState, useCallback, useRef, useEffect, useMemo, lazy, Suspense } from 'react';
import { IDE_CONTEXT_EVENT, IDE_COMMAND_EVENT } from '@/lib/site-tools';
import { unfinishedReading } from '@/lib/understander-status';
import { SEO } from '@/components/SEO';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable';
import { IdeFileTree } from '@/components/ide/IdeFileTree';
import { CodeMirrorEditor as IdeEditor, type IdeEditorHandle } from '@/components/ide/CodeMirrorEditor';
import { IdeTabs } from '@/components/ide/IdeTabs';
import { IdeTerminal } from '@/components/ide/IdeTerminal';
import { IdeStatusBar } from '@/components/ide/IdeStatusBar';
import { DialectSwitcher } from '@/components/ide/DialectSwitcher';
import { FileInfoPopover } from '@/components/ide/FileInfoPopover';
import { IdeTitleBar } from '@/components/ide/IdeTitleBar';
import { IdeActivityBar } from '@/components/ide/IdeActivityBar';
import { IdeMobileBar } from '@/components/ide/IdeMobileBar';
import { IdeBreadcrumbs } from '@/components/ide/IdeBreadcrumbs';
import { IdeGoToLine } from '@/components/ide/IdeGoToLine';
import { DesktopNativeButton } from '@/components/ide/DesktopNativeButton';
import { CanvasPanel, CanvasHandle } from '@/components/CanvasPanel';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  Download, Terminal, Code, Palette, X, Cpu, BookOpen, Wand2, FolderOpen,
  RefreshCw, CheckCircle2, Eye, EyeOff, AlertCircle, Sparkles, Globe, History, Usb, Plus,
} from 'lucide-react';
import { toast } from 'sonner';

import { useDialects, getActiveDialect, findLocalDialect } from '@/hooks/useDialects';
import { useWorkspaceSync } from '@/hooks/useWorkspaceSync';
import { useCodeTranslation } from '@/hooks/useCodeTranslation';
import { useCloudFiles } from '@/hooks/useCloudFiles';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { stripSignature, readSignature, checksum, buildTranslationRecipe } from '@/lang/dialect/signature';
import { formatSdev } from '@/lang/tools/formatter';
import { compiledClassic } from '@/lang/tools/classic-hint';
import { downloadText } from '@/lib/download';
import { loadJson, saveJson } from '@/lib/storage';
import { DEFAULT_SETTINGS, IDE_THEME_VARS } from '@/ide/themes';
import { STARTER_FILES, nextFileId, uniqueUntitled } from '@/ide/starterFiles';
import {
  translationHasDiff,
  signFileForExport,
  downloadElectronWrapper,
  packageSourceAsExe,
} from '@/ide/export';

import type { Problem } from '@/components/ide/lintSdev';
import type { GraphicsCommand, TurtleState } from '@/lang/stdlib/graphics';
import type { IdeFile, IdeFolder, SidePanel, BottomPanel, RunMode, IdeSettings } from '@/ide/types';
import type { UiState, UiCallback } from '@/lang/stdlib/ui';
import type { WebState } from '@/lang/stdlib/web';
import type { DialectSpec } from '@/lang/dialect/spec';
import { useSitePreferences } from '@/contexts/SitePreferencesContext';
import { SdevMark } from '@/components/site/SdevMark';

/**
 * A new file's starter program. With a personal dialect active the file is
 * written in that dialect (its comment marker, its words, v2 `say`), so the
 * header comment is a comment there too and the file runs as created.
 */
function starterContent(name: string, dialect: DialectSpec | null, mode?: RunMode): string {
  if (!dialect) {
    if (mode === 'cortex') {
      return `#!sdev cortex\n\nfn main() -> none effects [io] {\n  print("Hello from ${name}!")\n}\n`;
    }
    return `# ${name}\n\nspeak("Hello from ${name}!")\n`;
  }
  const marker = dialect.style.commentMarker || '#';
  return `${marker} ${name}\n\n${dialectizeWord(dialect, 'say')} "Hello from ${name}!"\n`;
}

function dialectizeWord(dialect: DialectSpec, word: string): string {
  return dialect.names[word] ?? word;
}

function ideFileRelPath(file: IdeFile, allFolders: IdeFolder[]): string {
  const parts: string[] = [file.name];
  let cur = file.folderId ?? null;
  let guard = 0;
  while (cur && guard++ < 32) {
    const folder = allFolders.find((x) => x.id === cur);
    if (!folder) break;
    parts.unshift(folder.name);
    cur = folder.parentId ?? null;
  }
  return parts.join('/');
}

function isCortexSourceText(source: string): boolean {
  const clean = source.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);
  if ((lines[0]?.trim() ?? '') === '#!sdev cortex') return true;
  for (let i = 0; i < Math.min(lines.length, 25); i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (t === '#!sdev cortex') return true;
    if (t.startsWith('#!sdev v1') || t.startsWith('#!sdev v2')) return false;
    if (t.startsWith('#') || t.startsWith('//')) continue;
    break;
  }
  return /^\s*#!sdev\s+cortex\s*$/m.test(clean);
}

const PersonalPanel = lazy(() => import('@/components/ide/PersonalPanel').then(m => ({ default: m.PersonalPanel })));
const IdeCommandPalette = lazy(() => import('@/components/ide/IdeCommandPalette').then(m => ({ default: m.IdeCommandPalette })));
const IdeSearchPanel = lazy(() => import('@/components/ide/IdeSearchPanel').then(m => ({ default: m.IdeSearchPanel })));
const IdeSettingsPanel = lazy(() => import('@/components/ide/IdeSettingsPanel').then(m => ({ default: m.IdeSettingsPanel })));
const IdeOutline = lazy(() => import('@/components/ide/IdeOutline').then(m => ({ default: m.IdeOutline })));
const IdeProblems = lazy(() => import('@/components/ide/IdeProblems').then(m => ({ default: m.IdeProblems })));
const IdeAssistantPanel = lazy(() => import('@/components/ide/IdeAssistantPanel').then(m => ({ default: m.IdeAssistantPanel })));
const HardwarePanel = lazy(() => import('@/components/ide/HardwarePanel').then(m => ({ default: m.HardwarePanel })));
const RuntimeExplorerPanel = lazy(() => import('@/components/ide/RuntimeExplorerPanel').then(m => ({ default: m.RuntimeExplorerPanel })));
const TimeTravelDebugger = lazy(() => import('@/components/ide/TimeTravelDebugger').then(m => ({ default: m.TimeTravelDebugger })));
const LiveClassroomPanel = lazy(() => import('@/components/ide/LiveClassroomPanel').then(m => ({ default: m.LiveClassroomPanel })));
const ConceptMapPanel = lazy(() => import('@/components/ide/ConceptMapPanel').then(m => ({ default: m.ConceptMapPanel })));
const ProgramViewsPanel = lazy(() => import('@/components/ide/ProgramViewsPanel').then(m => ({ default: m.ProgramViewsPanel })));
const LiveScratchpadPanel = lazy(() => import('@/components/ide/LiveScratchpadPanel').then(m => ({ default: m.LiveScratchpadPanel })));
const WasiComponentDialog = lazy(() => import('@/components/ide/WasiComponentDialog').then(m => ({ default: m.WasiComponentDialog })));
const GitHubPushDialog = lazy(() => import('@/components/ide/GitHubPushDialog').then(m => ({ default: m.GitHubPushDialog })));
const AppPreviewPanel = lazy(() => import('@/components/ide/AppPreviewPanel').then(m => ({ default: m.AppPreviewPanel })));
const WebPreviewPanel = lazy(() => import('@/components/ide/WebPreviewPanel').then(m => ({ default: m.WebPreviewPanel })));
const CompilerPanel = lazy(() => import('@/components/CompilerPanel').then(m => ({ default: m.CompilerPanel })));
const CodeTranslator = lazy(() => import('@/components/CodeTranslator').then(m => ({ default: m.CodeTranslator })));
const IdeExamplesPanel = lazy(() => import('@/components/ide/IdeExamplesPanel').then(m => ({ default: m.IdeExamplesPanel })));

const LS_FILES = 'sdev-ide-files';
const LS_FOLDERS = 'sdev-ide-folders';
const LS_ACTIVE = 'sdev-ide-active';
const LS_OPEN = 'sdev-ide-open';
const LS_SETTINGS = 'sdev-ide-settings';
const LS_ENGINE = 'sdev-ide-engine';

/**
 * The built-in AI downloads in the background (runs never wait for it); keep
 * one toast up to date until it is ready or fails.
 */
let watchingBrain = false;
async function watchBrainDownload() {
  if (watchingBrain) return;
  watchingBrain = true;
  const { onBrowserBrain, browserBrainStatus } = await import('@/lang/agent/browser-brain');
  const show = (b: ReturnType<typeof browserBrainStatus>) => {
    if (b.state === 'loading') {
      toast.loading(`Built-in AI downloading in the background — ${Math.round(b.progress * 100)}% (first time only)`, {
        id: 'sdev-brain',
        description: 'This run used the understander rules. Run again once the AI is ready.',
      });
    } else if (b.state === 'ready') {
      toast.success('Built-in AI is ready — run again to use it.', { id: 'sdev-brain', description: undefined });
    } else if (b.state === 'failed' || b.state === 'unsupported') {
      toast.error(b.text, { id: 'sdev-brain', description: 'Configure a local model server or website AI in Settings → Code understander AI.' });
    }
  };
  show(browserBrainStatus());
  const off = onBrowserBrain((b) => {
    show(b);
    if (b.state !== 'loading') {
      off();
      watchingBrain = false;
    }
  });
}

export default function IDEPage() {
  const navigate = useNavigate();
  const { active: activeDialectCtx } = useDialects();

  const [files, setFiles] = useState<IdeFile[]>(() => loadJson(LS_FILES, STARTER_FILES));
  const [folders, setFolders] = useState<IdeFolder[]>(() => loadJson(LS_FOLDERS, []));
  const [activeId, setActiveId] = useState<string>(() => loadJson(LS_ACTIVE, '1'));
  const [openIds, setOpenIds] = useState<string[]>(() => loadJson(LS_OPEN, ['1']));
  const [settings, setSettings] = useState<IdeSettings>(() => loadJson(LS_SETTINGS, DEFAULT_SETTINGS));

  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
  );
  const [sidePanel, setSidePanel] = useState<SidePanel>(
    () => (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches ? null : 'explorer')
  );
  const [showBottom, setShowBottom] = useState(
    () => !(typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches)
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const on = () => setIsMobile(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const [bottomPanel, setBottomPanel] = useState<BottomPanel>('terminal');
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showCanvas, setShowCanvas] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [runMode, setRunModeState] = useState<RunMode>(() => {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('sdev_runtime') : null;
    if (stored === 'cortex') return 'cortex';
    if (stored === 'v2' || stored === 'v2-wasm') return 'v2';
    const engine = typeof localStorage !== 'undefined' ? localStorage.getItem(LS_ENGINE) : null;
    if (engine === 'cortex' || engine === 'vm' || engine === 'self-interp' || engine === 'v1-self') return engine;
    return 'interpreter';
  });

  const setRunMode = useCallback((next: RunMode) => {
    setRunModeState(next);
    try {
      if (next === 'v2' || next === 'cortex') localStorage.setItem('sdev_runtime', next);
      else localStorage.removeItem('sdev_runtime');
      localStorage.setItem(LS_ENGINE, next);
    } catch {
      /* ignore private mode */
    }
    if (next === 'self-interp' || next === 'v1-self') {
      // build the engine now so the first run does not pay for it
      void import('@/lang-bridge/self-engines').then((m) => m.prepareSelfEngine(next));
    }
  }, []);

  const cycleRunMode = useCallback(() => {
    const order: RunMode[] = ['interpreter', 'vm', 'v2', 'cortex', 'self-interp', 'v1-self'];
    setRunMode(order[(order.indexOf(runMode) + 1) % order.length]);
  }, [runMode, setRunMode]);

  const [selectedLanguage, setSelectedLanguage] = useState('auto');
  const [translatedContent, setTranslatedContent] = useState<Map<string, string>>(new Map());
  const [showTranslated, setShowTranslated] = useState(false);
  const { isTranslating, lastResult, translate } = useCodeTranslation();

  const [output, setOutput] = useState<string[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [graphicsCommands, setGraphicsCommands] = useState<GraphicsCommand[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState('Ready');
  const [execTime, setExecTime] = useState<number | null>(null);

  const [uiState, setUiState] = useState<UiState | null>(null);
  const uiStateRef = useRef<UiState | null>(null);
  const uiHandlersRef = useRef<Map<number, UiCallback>>(new Map());
  const uiHandlerIdRef = useRef(0);

  const [webState, setWebState] = useState<WebState | null>(null);

  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [selection, setSelection] = useState(0);

  const canvasRef = useRef<CanvasHandle>(null);
  const editorRef = useRef<IdeEditorHandle>(null);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [showGoToLine, setShowGoToLine] = useState(false);
  const [showGitHubPush, setShowGitHubPush] = useState(false);
  const [showWasiDialog, setShowWasiDialog] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [runtimeQuery, setRuntimeQuery] = useState('');

  const { user } = useAuth();
  const { recordRun } = useCloudFiles();
  const [searchParams] = useSearchParams();
  const [cloudIds, setCloudIds] = useState<Record<string, string>>({});

  // Recover activeId if open tabs exist but activeId points to a closed/missing file
  useEffect(() => {
    if (openIds.length > 0 && !openIds.includes(activeId)) {
      const validOpen = openIds.find((id) => files.some((f) => f.id === id));
      if (validOpen) setActiveId(validOpen);
    }
  }, [openIds, activeId, files]);

  const activeFile = openIds.includes(activeId) ? files.find((f) => f.id === activeId) : undefined;
  const openFiles = openIds.map((id) => files.find((f) => f.id === id)).filter(Boolean) as IdeFile[];
  // The runtime that will actually execute the active file. A `#!sdev v2` /
  // `#!sdev v1` header (or an active dialect, which always compiles to v2)
  // overrides the stored engine preference, so show that instead of the
  // preference — otherwise a v2 file is labelled "v1 Interpreter".
  const activeContent = activeFile?.content ?? '';
  const fileRuntimeHeader = useMemo(() => {
    const plain = stripSignature(activeContent);
    if (isCortexSourceText(plain)) return 'cortex' as const;
    for (const raw of plain.split('\n', 10)) {
      const line = raw.trim();
      if (line.startsWith('#!sdev v2')) return 'v2' as const;
      if (line.startsWith('#!sdev v1')) return 'v1' as const;
    }
    return null;
  }, [activeContent]);
  // v1 and `!#ai` files with records, tasks, tests … are compiled, like v2
  const [activeCompiled, setActiveCompiled] = useState(false);
  useEffect(() => {
    let current = true;
    const later = setTimeout(() => {
      void compiledClassic(stripSignature(activeContent)).then((c) => { if (current) setActiveCompiled(c !== null); }, () => undefined);
    }, 250);
    return () => { current = false; clearTimeout(later); };
  }, [activeContent]);
  const effectiveRunMode: RunMode =
    activeDialectCtx || fileRuntimeHeader === 'v2' || (activeCompiled && fileRuntimeHeader !== 'cortex')
      ? 'v2'
      : fileRuntimeHeader === 'cortex'
        ? 'cortex'
        : fileRuntimeHeader === 'v1' && (runMode === 'v2' || runMode === 'cortex')
          ? 'interpreter'
          : runMode;
  const runModeNote =
    effectiveRunMode === runMode
      ? undefined
      : fileRuntimeHeader === 'cortex'
        ? "This file's #!sdev cortex header selects the sdev Cortex compiler"
        : activeDialectCtx
          ? 'Dialect programs always run on the v2 self-hosted compiler'
          : activeCompiled
            ? 'This classic file uses features compiled on the v2 self-hosted compiler'
          : `This file's #!sdev ${fileRuntimeHeader} header selects the runtime`;
  const activePlainBody = activeFile ? stripSignature(activeFile.content) : '';
  const activeBodySum = useMemo(() => (activePlainBody ? checksum(activePlainBody) : ''), [activePlainBody]);
  const translatedSourceForActive = useMemo(() => {
    if (!activeFile) return null;
    if (activeFile.understood?.source) {
      if (!activeFile.understood.bodySum || activeFile.understood.bodySum === activeBodySum) {
        return activeFile.understood.source;
      }
    }
    const mapped = translatedContent.get(activeFile.id);
    if (mapped) return mapped;
    const sig = readSignature(activeFile.content);
    if (sig?.translated && (!sig.sum || sig.sum === activeBodySum)) {
      return sig.translated;
    }
    return null;
  }, [activeFile, activeBodySum, translatedContent]);
  const hasTranslation = Boolean(activeFile && translationHasDiff(activePlainBody, translatedSourceForActive));
  /** Understood canonical code for the active file when present; otherwise the written file content. */
  const effectiveActiveSource = useMemo(() => {
    if (!activeFile) return '';
    if (hasTranslation && translatedSourceForActive) return translatedSourceForActive;
    return activeFile.content;
  }, [activeFile, hasTranslation, translatedSourceForActive]);

  // Imported gist / snippet from Explore, Gist, Docs, or Playground
  useEffect(() => {
    const imported = sessionStorage.getItem('sdev:imported_code');
    const importedName = sessionStorage.getItem('sdev:imported_name');
    if (imported) {
      sessionStorage.removeItem('sdev:imported_code');
      sessionStorage.removeItem('sdev:imported_name');
      const id = nextFileId();
      const name = (importedName || 'imported').replace(/[^\w.-]/g, '_') + (importedName?.endsWith('.sdev') ? '' : '.sdev');
      const file: IdeFile = { id, name, content: imported };
      setFiles((prev) => [...prev, file]);
      setOpenIds((prev) => [...prev, id]);
      setActiveId(id);
      toast.success('Opened snippet in Workshop');
    }
  }, []);

  // URL query parameters: ?room=, ?panel=, ?sample=
  const roomParam = searchParams.get('room');
  useEffect(() => {
    if (roomParam) {
      setSidePanel('classroom');
    }
    const panelParam = searchParams.get('panel') as SidePanel | null;
    if (panelParam) {
      setSidePanel(panelParam);
    }
  }, [roomParam, searchParams]);

  useEffect(() => {
    const cloudParam = searchParams.get('cloud');
    if (!cloudParam || !user) return;
    (async () => {
      const { data } = await supabase.from('code_files').select('*').eq('id', cloudParam).maybeSingle();
      if (!data) return;
      const id = nextFileId();
      const rawCloud = data.content ?? '';
      const cloudSig = readSignature(rawCloud);
      const cloudBody = stripSignature(rawCloud);
      const cloudSum = checksum(cloudBody);
      const cloudSigValid = Boolean(cloudSig?.translated && (!cloudSig.sum || cloudSig.sum === cloudSum));
      const file: IdeFile = {
        id,
        name: data.name,
        content: cloudBody,
        cloudId: data.id,
        understood: cloudSigValid && cloudSig?.translated
          ? {
              key: '',
              bodySum: cloudSum,
              source: cloudSig.translated,
              brainUsed: cloudSig.brain ?? 'none',
              fromCache: true,
              detectedLanguage: cloudSig.lang ?? null,
              recipeOps: cloudSig.recipe?.length,
            }
          : undefined,
      };
      setFiles((prev) => [...prev, file]);
      setOpenIds((prev) => [...prev, id]);
      setActiveId(id);
      setCloudIds((prev) => ({ ...prev, [id]: data.id }));
      toast.success('Loaded ' + data.name);
    })();
  }, [searchParams, user]);

  useEffect(() => { saveJson(LS_FILES, files); }, [files]);
  useEffect(() => { saveJson(LS_FOLDERS, folders); }, [folders]);
  useEffect(() => {
    saveJson(LS_ACTIVE, activeId);
    saveJson(LS_OPEN, openIds);
  }, [activeId, openIds]);
  useEffect(() => { saveJson(LS_SETTINGS, settings); }, [settings]);

  const workspaceSnapshot = user ? { files, folders, openIds, activeId } : null;
  const { hydrated, isSyncing, lastSavedAt } = useWorkspaceSync(workspaceSnapshot, !!user);
  const hydratedAppliedRef = useRef(false);
  useEffect(() => {
    if (!hydrated || hydratedAppliedRef.current) return;
    hydratedAppliedRef.current = true;
    if (!hydrated.hasRemoteData) {
      setCloudIds({});
      setFiles((prev) => prev.map((file) => ({ ...file, cloudId: null })));
      return;
    }
    setFolders(hydrated.folders);
    setFiles(hydrated.files);
    if (hydrated.activeId) setActiveId(hydrated.activeId);
    setOpenIds(hydrated.openIds);
    if (hydrated.files.length > 0) toast.success(`Restored ${hydrated.files.length} files from cloud`);
  }, [hydrated]);
  useEffect(() => { hydratedAppliedRef.current = false; }, [user?.id]);

  // Warm the execution engines once the editor is idle, so the first Run is fast.
  // Never blocks opening the editor: everything loads after first paint, lazily.
  useEffect(() => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      void import('@/lang-bridge/wasm-runtime').then((m) => m.prewarmV2()).catch(() => undefined);
      // the understander's sdev engine is parsed on first use — do it now, not on Run
      void import('@/lang/agent').then((m) => { if (!cancelled) m.wordsNeedReading('say "hi"'); }).catch(() => undefined);
      const mode = (() => { try { return localStorage.getItem(LS_ENGINE); } catch { return null; } })();
      if (mode === 'self-interp' || mode === 'v1-self') {
        void import('@/lang-bridge/self-engines').then((m) => m.prepareSelfEngine(mode));
      }
    };
    const timer = window.setTimeout(() => {
      if (w.requestIdleCallback) w.requestIdleCallback(warm, { timeout: 4000 });
      else warm();
    }, 1200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, []);

  // Live Diagnostics (reacts to active file edits, Cortex workspace imports, and active dialect changes)
  const activeIsCortex = fileRuntimeHeader === 'cortex' || effectiveRunMode === 'cortex';
  const cortexWorkspaceKey = useMemo(() => {
    if (!activeIsCortex) return '';
    return files.map((f) => `${ideFileRelPath(f, folders)}:${f.content.length}`).join('|');
  }, [activeIsCortex, files, folders]);
  const workspaceFilesMap = useMemo(() => {
    if (!activeIsCortex && bottomPanel !== 'bytecode') return undefined;
    const map: Record<string, string> = {};
    for (const f of files) {
      const rel = ideFileRelPath(f, folders);
      const plain = stripSignature(f.content);
      map[rel] = plain;
      map[f.name] = plain;
    }
    return map;
  }, [activeIsCortex, bottomPanel, files, folders]);

  const [rawProblems, setProblems] = useState<Problem[]>([]);
  const { lang: siteLang } = useSitePreferences();
  // Problems in the reader's language, keywords spelled the active dialect's way
  const [problems, setShownProblems] = useState<Problem[]>([]);
  useEffect(() => {
    const dialect = activeDialectCtx ?? getActiveDialect();
    if (!rawProblems.some((p) => p.messageId || p.byText)) {
      setShownProblems(rawProblems);
      return;
    }
    let cancelled = false;
    void import('@/lang/diagnostics/messages').then((m) => {
      if (cancelled) return;
      const lang = m.chooseMessageLanguage({ dialect, preferred: siteLang });
      setShownProblems(
        m.wantsLocalizedErrors(lang, dialect)
          ? rawProblems.map((p) => (p.messageId ? { ...p, message: m.renderMessage(p.messageId, p.messageArgs, { lang, dialect }) } : p.byText ? { ...p, message: m.localizeError(p.message, { lang, dialect }) } : p))
          : rawProblems
      );
    });
    return () => { cancelled = true; };
  }, [rawProblems, siteLang, activeDialectCtx]);
  useEffect(() => {
    let cancelled = false;
    setProblems([]);
    const timer = setTimeout(() => {
      void import('@/components/ide/lintSdev').then(async ({ lintEditorFile }) => {
        if (cancelled || !activeFile) return;
        if (activeFile.name.endsWith('.sdevrec') || activeFile.name.endsWith('.sdevbook')) return; // data / notebooks: not one sdev program
        const plain = stripSignature(activeFile.content);
        let workspaceFiles: Record<string, string> | undefined;
        if (isCortexSourceText(plain) || effectiveRunMode === 'cortex') {
          workspaceFiles = {};
          for (const f of files) {
            const rel = ideFileRelPath(f, folders);
            workspaceFiles[rel] = stripSignature(f.content);
            workspaceFiles[f.name] = stripSignature(f.content);
          }
        }
        const result = await lintEditorFile(plain, {
          dialectActive: Boolean(activeDialectCtx || getActiveDialect()),
          runMode: effectiveRunMode,
          fileName: ideFileRelPath(activeFile, folders),
          workspaceFiles,
        });
        if (!cancelled) setProblems(result);
      });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [activeFile?.id, activeFile?.content, activeDialectCtx?.meta.slug, cortexWorkspaceKey, effectiveRunMode]);

  const formatCurrent = useCallback(() => {
    if (!activeFile) return;
    const plain = stripSignature(activeFile.content);
    if (isCortexSourceText(plain) || (effectiveRunMode === 'cortex' && !activeDialectCtx)) {
      const targetId = activeId;
      const relName = ideFileRelPath(activeFile, folders);
      void Promise.all([import('@/lang/cortex'), import('@/lang/cortex/mixed')]).then(
        ([{ format, formatDiagnostic, isCortex }, { hasMixedVersionInCortex }]) => {
          const mixed = hasMixedVersionInCortex(plain);
          const candidate = isCortex(plain) ? plain : `#!sdev cortex\n\n${plain.replace(/^\s*#!sdev\s+cortex\s*\r?\n?/m, '').trimStart()}`;
          const res = format(candidate, relName);
          if (!res.ok || !res.text) {
            if (mixed) {
              const fallbackFmt = formatSdev(activeFile.content, settings.tabSize);
              setFiles((prev) =>
                prev.map((f) =>
                  f.id === targetId
                    ? { ...f, content: fallbackFmt, modified: true, understood: fallbackFmt === f.content ? f.understood : undefined }
                    : f
                )
              );
              toast.success('Formatted mixed Cortex document');
              return;
            }
            const msg = res.diagnostics.map((d) => formatDiagnostic(d)).join('\n') || 'Cannot format Cortex file with syntax errors';
            toast.error(msg);
            return;
          }
          setFiles((prev) =>
            prev.map((f) =>
              f.id === targetId ? { ...f, content: res.text!, modified: true, understood: undefined } : f
            )
          );
          toast.success('Formatted Cortex module');
        }
      );
      return;
    }
    const formatted = formatSdev(activeFile.content, settings.tabSize);
    setFiles((prev) =>
      prev.map((f) =>
        f.id === activeId
          ? { ...f, content: formatted, modified: true, understood: formatted === f.content ? f.understood : undefined }
          : f
      )
    );
    toast.success('Formatted document');
  }, [activeFile, activeId, folders, settings.tabSize]);

  const updateActiveContent = useCallback(
    (content: string) => {
      setFiles((prev) =>
        prev.map((f) => {
          if (f.id !== activeId) return f;
          if (f.content === content) return f;
          return { ...f, content, modified: true, understood: undefined };
        })
      );
      setTranslatedContent((prev) => {
        if (!prev.has(activeId)) return prev;
        const next = new Map(prev);
        next.delete(activeId);
        return next;
      });
      if (settings.autoSave) {
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        autoSaveTimer.current = setTimeout(() => {
          setFiles((prev) => prev.map((f) => (f.id === activeId ? { ...f, modified: false } : f)));
          setStatusMsg('Auto-saved');
          setTimeout(() => setStatusMsg('Ready'), 1500);
        }, 1500);
      }
    },
    [activeId, settings.autoSave]
  );

  const openBottomDockTab = useCallback((panel: BottomPanel) => {
    setShowBottom(true);
    setBottomPanel(panel);
  }, []);

  const runCode = useCallback(
    async (override?: unknown, retried = false) => {
      const overrideSrc = typeof override === 'string' ? override : undefined;
      const reunderstand =
        typeof override === 'object' &&
        override !== null &&
        'reunderstand' in override &&
        Boolean((override as { reunderstand?: boolean }).reunderstand);
      const noUnderstand =
        typeof override === 'object' &&
        override !== null &&
        'noUnderstand' in override &&
        Boolean((override as { noUnderstand?: boolean }).noUnderstand);
      const explicitFile =
        typeof override === 'object' && override !== null && 'file' in override
          ? (override as { file?: IdeFile }).file
          : undefined;
      const targetFile = explicitFile ?? activeFile;
      if (!targetFile) {
        toast.error('Open or create a file first.');
        return;
      }

      setShowBottom(true);

      // A .sdevbook is a markdown notebook: run its sdev cells one by one
      // (alone first, after the earlier cells when a name is missing).
      if (targetFile.name.endsWith('.sdevbook')) {
        setIsRunning(true);
        setUiState(null);
        setWebState(null);
        setGraphicsCommands([]);
        setShowCanvas(false);
        setStatusMsg('Running notebook cells…');
        const t0 = performance.now();
        try {
          const [{ runBook }, { runSdevAsync }, { classicExtended }] = await Promise.all([
            import('@/lang/tools/book'),
            import('@/components/home/engine'),
            import('@/lang/tools/classic-extended'),
          ]);
          const results = await runBook(overrideSrc ?? targetFile.content, async (code) => {
            const r = await runSdevAsync(code);
            return { success: !r.error, output: r.lines, error: r.error ?? null, source: r.understoodSource };
          }, { compiled: (code) => classicExtended(code) !== null });
          const lines: string[] = [];
          for (const { cell, run } of results) {
            lines.push(`── cell ${cell.index + 1} · line ${cell.line}${run.usedContext ? ' (after earlier cells)' : ''}`);
            lines.push(...run.output);
            if (!run.success) lines.push(`✗ ${run.error}`);
          }
          const failed = results.filter((r) => !r.run.success).length;
          const elapsed = Math.round((performance.now() - t0) * 10) / 10;
          setOutput(lines);
          setError(failed ? `${failed} of ${results.length} notebook cells failed` : undefined);
          setExecTime(elapsed);
          setBottomPanel('terminal');
          setStatusMsg(failed ? `✗ ${failed} of ${results.length} cells failed` : `✓ ${results.length} cells ran in ${elapsed}ms`);
          recordRun(targetFile.name, targetFile.content, lines.join('\n'), failed ? 'error' : 'success', elapsed);
        } catch (e) {
          setOutput([]);
          setError(e instanceof Error ? e.message : String(e));
          setBottomPanel('terminal');
        } finally {
          setIsRunning(false);
        }
        return;
      }

      let activeDialect = activeDialectCtx ?? getActiveDialect();
      const strippedSrc = stripSignature(targetFile.content);
      const cortexCandidate = overrideSrc ?? strippedSrc;

      const targetHeader = (() => {
        if (isCortexSourceText(cortexCandidate)) return 'cortex' as const;
        for (const raw of cortexCandidate.split('\n', 10)) {
          const line = raw.trim();
          if (line.startsWith('#!sdev v2')) return 'v2' as const;
          if (line.startsWith('#!sdev v1')) return 'v1' as const;
        }
        return null;
      })();

      if (!activeDialect && (targetHeader === 'cortex' || (runMode === 'cortex' && targetHeader === null))) {
        setIsRunning(true);
        setUiState(null);
        setWebState(null);
        setGraphicsCommands([]);
        setShowCanvas(false);
        setStatusMsg('Checking & running Cortex…');
        const t0 = performance.now();
        try {
          const workspaceMap: Record<string, string> = {};
          for (const f of files) {
            const rel = ideFileRelPath(f, folders);
            const plain = stripSignature(f.content);
            workspaceMap[rel] = plain;
            workspaceMap[f.name] = plain;
          }
          const { executeCortex } = await import('@/lang/runtime/executor');
          const relEntry = ideFileRelPath(targetFile, folders);
          const r = await executeCortex(cortexCandidate, {
            file: relEntry,
            vfsFiles: workspaceMap,
            agent: noUnderstand ? false : reunderstand ? { fresh: true } : undefined,
            onVfsWrite: (writtenPath, content) => {
              setFiles((prev) => {
                const idx = prev.findIndex(
                  (f) => ideFileRelPath(f, folders) === writtenPath || f.name === writtenPath
                );
                if (idx >= 0) {
                  return prev.map((f, i) => (i === idx ? { ...f, content, modified: true } : f));
                }
                return prev;
              });
            },
          });
          if (!noUnderstand && r.understoodSource && translationHasDiff(strippedSrc, r.understoodSource)) {
            const sum = checksum(strippedSrc);
            const uSrc = r.understoodSource;
            const fid = targetFile.id;
            setFiles((prev) =>
              prev.map((f) =>
                f.id === fid
                  ? {
                      ...f,
                      understood: {
                        key: `cortex:${sum}`,
                        bodySum: sum,
                        source: uSrc,
                        notesCount: 1,
                        brainUsed: 'none',
                        fromCache: false,
                        recipeOps: buildTranslationRecipe(strippedSrc, uSrc).length || undefined,
                      },
                    }
                  : f
              )
            );
          }
          const elapsed = Math.round((performance.now() - t0) * 10) / 10;
          setOutput(r.output);
          setError(r.success ? undefined : r.error ?? 'Cortex execution failed');
          setExecTime(elapsed);
          if (r.success && r.webState?.produced) {
            setWebState(r.webState);
            setBottomPanel('web');
          } else {
            setBottomPanel('terminal');
          }
          setStatusMsg(
            r.success
              ? `✓ Done in ${elapsed}ms (Cortex → v2 · WASM Seed VM)`
              : `✗ ${r.error?.split('\n')[0] ?? 'Cortex error'}`
          );
          recordRun(
            targetFile.name,
            targetFile.content,
            r.output.join('\n') + (r.error ? `\nERROR: ${r.error}` : ''),
            r.success ? 'success' : 'error',
            elapsed
          );
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          setOutput([]);
          setError(message);
          setBottomPanel('terminal');
          setStatusMsg(`✗ Cortex: ${message}`);
        } finally {
          setIsRunning(false);
        }
        return;
      }

      // Pure hardware sketch check: if file ONLY has a board block and no sdev runtime statements, guide user to Hardware Simulator
      if (/^[ \t]*board\s+/m.test(strippedSrc)) {
        const { stripBoardBlocks } = await import('@/lang/hardware/strip');
        if (!stripBoardBlocks(strippedSrc).replace(/\/\/[^\n]*|#[^\n]*/g, '').trim()) {
          setSidePanel('hardware');
          setOutput([
            `[hw] Board firmware sketch detected in ${targetFile.name}.`,
            '     Opened the Hardware panel — run it live on the Virtual Breadboard Simulator or click Compile / Upload.',
          ]);
          setError(undefined);
          setStatusMsg('Hardware sketch ready');
          setBottomPanel('terminal');
          return;
        }
      }

      let dialectSrc = strippedSrc;
      try {
        if (activeDialect || strippedSrc.includes('#!dialect')) {
          const { resolveDialectSource } = await import('@/lang/dialect/resolve');
          const resolved = resolveDialectSource(
            strippedSrc,
            activeDialect,
            files.map((f) => ({ name: f.name, content: stripSignature(f.content) })),
            findLocalDialect
          );
          activeDialect = resolved.dialect;
          dialectSrc = resolved.source;
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        setError(message);
        setOutput([]);
        setStatusMsg(`✗ ${message}`);
        setBottomPanel('terminal');
        setIsRunning(false);
        return;
      }

      const { applyExtensions } = await import('@/lang/dialect/extensions');
      const hasDirectives = dialectSrc.includes('!#');
      // v1 and `!#ai` with records, tasks, tests … are compiled as written, whatever the engine setting
      const classicSrc = activeDialect || overrideSrc !== undefined ? null : await compiledClassic(dialectSrc);
      const writtenSrc = classicSrc !== null ? classicSrc : hasDirectives ? (await import('@/lang/agent')).asWritten(dialectSrc) : dialectSrc;
      const runtimePref = runMode === 'v2' ? 'v2' : (typeof localStorage !== 'undefined' && localStorage.getItem('sdev_runtime')) || null;
      const wantsV2 = (src: string) => {
        const head10 = src.split('\n', 10).map((l) => l.trim());
        const shebangV2 = head10.some((l) => l.startsWith('#!sdev v2'));
        const shebangV1 = head10.some((l) => l.startsWith('#!sdev v1'));
        return Boolean(activeDialect) || classicSrc !== null || shebangV2 || (!shebangV1 && (runtimePref === 'v2' || runtimePref === 'v2-wasm'));
      };

      const tryV2 = async (
        src: string
      ): Promise<{ success: boolean; output: string[]; error: string | null; errorLine?: number; mistake?: boolean; webState?: WebState | null } | { notCompiled: string }> => {
        const { runWasm, WasmSubsetError } = await import('@/lang-bridge/wasm-runtime');
        const body = applyExtensions(src);
        const { resolveLibraries } = await import('@/lang/dialect/registry');
        const moduleMap: Record<string, string> = await resolveLibraries(body);
        const canonicalizeFn = activeDialect ? (await import('@/lang/dialect/canonicalize')).canonicalize : null;
        for (const f of files) {
          const stripped = stripSignature(f.content);
          const source = canonicalizeFn && activeDialect ? canonicalizeFn(stripped, activeDialect).source : stripped;
          moduleMap[f.name] = source;
          moduleMap['./' + f.name] = source;
        }
        // errors in the reader's language, with keywords spelled the dialect's way
        const reword = async (msg: string, line?: number, mistake?: boolean): Promise<string> => {
          const m = await import('@/lang/diagnostics/messages');
          const lang = m.chooseMessageLanguage({ dialect: activeDialect, preferred: siteLang });
          if (!m.wantsLocalizedErrors(lang, activeDialect)) return mistake && line ? `line ${line}: ${msg}` : msg;
          const { preludeSource } = await import('@/lang/dialect/spec');
          const prelude = activeDialect ? preludeSource(activeDialect) : '';
          const offset = prelude ? prelude.split('\n').length : 0;
          return m.localizeError(msg, { lang, dialect: activeDialect, line: m.authorLine(line, offset), source: body, lineOffset: offset });
        };
        try {
          const r = await runWasm(body, moduleMap, { sourceLanguage: selectedLanguage, dialect: activeDialect });
          return r.success || !r.error ? r : { ...r, error: await reword(r.error, r.errorLine, r.mistake) };
        } catch (e) {
          if (e instanceof WasmSubsetError) {
            return { notCompiled: activeDialect ? await reword(`the self-hosted sdev compiler cannot compile this yet: ${e.message}`, e.line) : e.message };
          }
          throw e;
        }
      };

      const showV2 = (r: { success: boolean; output: string[]; error: string | null; webState?: WebState | null }, elapsedMs: number) => {
        setOutput(r.output);
        setError(r.success ? undefined : r.error ?? 'error');
        setGraphicsCommands([]);
        setShowCanvas(false);
        setExecTime(elapsedMs);
        if (r.success && r.webState?.produced) {
          setWebState(r.webState);
          setBottomPanel('web');
        } else {
          setWebState(null);
          setBottomPanel('terminal');
        }
        setStatusMsg(
          r.success
            ? `✓ Done in ${elapsedMs}ms (v2 · self-hosted${noUnderstand ? ' · raw' : ''})`
            : `✗ ${r.error ?? 'error'}`
        );
        recordRun(
          targetFile.name,
          targetFile.content,
          r.output.join('\n') + (r.error ? `\nERROR: ${r.error}` : ''),
          r.success ? 'success' : 'error',
          elapsedMs
        );
      };

      // The self-hosted interpreter (interpreter.sdev) and the self-hosted v1
      // compiler (v1_self.sdev): pure SDEV running on the seed VM.
      const selfEngine = runMode === 'self-interp' || runMode === 'v1-self' ? runMode : null;
      const runOnSelfEngine = async (engine: 'self-interp' | 'v1-self', src: string) => {
        const label = engine === 'self-interp' ? 'self-hosted interpreter' : 'v1 self-hosted compiler';
        setIsRunning(true);
        setUiState(null);
        setWebState(null);
        setStatusMsg(`Running (${label})…`);
        const t = performance.now();
        try {
          const { runSelfEngine } = await import('@/lang-bridge/self-engines');
          const r = await runSelfEngine(engine, src);
          const elapsed = Math.round((performance.now() - t) * 10) / 10;
          setOutput(r.output);
          setError(r.success ? undefined : r.error ?? 'error');
          setGraphicsCommands([]);
          setShowCanvas(false);
          setExecTime(elapsed);
          setBottomPanel('terminal');
          setStatusMsg(r.success ? `✓ Done in ${elapsed}ms (${label} · ${r.engine})` : `✗ ${r.error ?? 'error'}`);
          recordRun(
            targetFile.name,
            targetFile.content,
            r.output.join('\n') + (r.error ? `\nERROR: ${r.error}` : ''),
            r.success ? 'success' : 'error',
            elapsed
          );
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          setError(message);
          setOutput([]);
          setBottomPanel('terminal');
          setStatusMsg(`✗ ${label}: ${message}`);
        } finally {
          setIsRunning(false);
        }
      };

      // v2 files on the self-hosted interpreter run as written, like every v2 file
      if (selfEngine === 'self-interp' && overrideSrc === undefined && wantsV2(writtenSrc)) {
        if (activeDialect || noUnderstand || classicSrc !== null || (!reunderstand && !(await import('@/lang/agent')).wordsNeedReading(writtenSrc))) {
          await runOnSelfEngine('self-interp', applyExtensions(writtenSrc));
          return;
        }
      }

      // v2: working code is compiled as written before the understander reads it
      let v2AsWrittenError: string | null = null;
      if (
        overrideSrc === undefined &&
        wantsV2(writtenSrc) &&
        (activeDialect || noUnderstand || classicSrc !== null || (!reunderstand && !(await import('@/lang/agent')).wordsNeedReading(writtenSrc)))
      ) {
        setIsRunning(true);
        setStatusMsg(noUnderstand ? 'Running (v2 · raw)…' : 'Running (v2 · self-hosted)…');
        setUiState(null);
        setWebState(null);
        const tV2 = performance.now();
        try {
          const r = await tryV2(writtenSrc);
          if (!('notCompiled' in r)) {
            showV2(r, Math.round((performance.now() - tV2) * 10) / 10);
            setIsRunning(false);
            return;
          }
          if (activeDialect || noUnderstand || classicSrc !== null) {
            setOutput(
              activeDialect || classicSrc !== null
                ? [`✗ ${r.notCompiled}`]
                : [
                    `✗ the self-hosted sdev compiler cannot compile this yet: ${r.notCompiled}`,
                    '  v2 runs only on the self-hosted toolchain — no JavaScript fallback.',
                    '  Switch runtime to v1 or add #!sdev v1 while this feature is being self-hosted.',
                  ]
            );
            setError(r.notCompiled);
            setStatusMsg('✗ not yet self-hosted');
            setBottomPanel('terminal');
            setIsRunning(false);
            return;
          }
          v2AsWrittenError = r.notCompiled;
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          setError(message);
          setOutput([]);
          setBottomPanel('terminal');
          setStatusMsg(`✗ v2: ${message}`);
          setIsRunning(false);
          return;
        }
      }

      const bodySum = checksum(strippedSrc);
      const savedBySum =
        !reunderstand && !noUnderstand && !activeDialect && targetFile.understood?.bodySum === bodySum
          ? targetFile.understood.source
          : null;

      let fileKey = targetFile.understood?.key ?? '';
      let saved: string | null = savedBySum;
      let skipUnderstandForValid = false;

      if (overrideSrc === undefined && !noUnderstand && !activeDialect && saved === null) {
        const { senseFile, definedNames, understandKey, AGENT_VERSION } = await import('@/lang/agent');
        const { withoutBoardBlocks } = await import('@/lang/agent/boards');
        const quickSense = !reunderstand ? senseFile(withoutBoardBlocks(writtenSrc)) : null;
        if (quickSense && !quickSense.suspicious && quickSense.parses) {
          skipUnderstandForValid = true;
        } else {
          const projectNamesSet = new Set<string>();
          for (const f of files) {
            if (f.id === targetFile.id) continue;
            for (const n of definedNames(stripSignature(f.content))) projectNamesSet.add(n);
          }
          const projectNames = [...projectNamesSet];
          fileKey = understandKey(dialectSrc, JSON.stringify([AGENT_VERSION, activeDialect ?? null, projectNames]));
          if (!reunderstand && targetFile.understood?.key === fileKey) {
            saved = targetFile.understood.source;
          }
        }
      }

      const understood =
        overrideSrc !== undefined
          ? { source: overrideSrc, notes: [{ line: 0 }], brainUsed: 'none' as const, cached: false }
          : activeDialect || noUnderstand || skipUnderstandForValid
            ? { source: writtenSrc, notes: [] as unknown[], brainUsed: 'none' as const, cached: false }
            : saved !== null
              ? { source: saved, notes: [] as unknown[], brainUsed: targetFile.understood?.brainUsed ?? ('none' as const), cached: true }
              : await (async () => {
                  const { understandAsync, definedNames } = await import('@/lang/agent');
                  const projectNamesSet = new Set<string>();
                  for (const f of files) {
                    if (f.id === targetFile.id) continue;
                    for (const n of definedNames(stripSignature(f.content))) projectNamesSet.add(n);
                  }
                  const projectNames = [...projectNamesSet];
                  setIsRunning(true);
                  setStatusMsg('Understanding…');
                  try {
                    return await understandAsync(dialectSrc, { dialect: activeDialect, projectNames, fresh: reunderstand, target: wantsV2(writtenSrc) ? 'v2' : 'v1' });
                  } catch {
                    return { source: writtenSrc, notes: [], brainUsed: 'none' as const, unresolved: [1] };
                  }
                })();

      const unresolvedReading = unfinishedReading(understood);
      const brainModule = await import('@/lang/agent/brain');
      const requestedOnline = brainModule.brainSettings().allowOnline || /!#agent\s*:\s*online/i.test(dialectSrc);
      const missingOnlineSession = !activeDialect && !noUnderstand && requestedOnline && unresolvedReading
        && !(await supabase.auth.getSession()).data.session;
      const brainMissing = missingOnlineSession || (
        overrideSrc === undefined && !noUnderstand && !skipUnderstandForValid && saved === null
          ? brainModule.lastBrainMissing
          : false
      );
      if (brainMissing) {
        const { lastBrainNeedsSignIn } = await import('@/lang/agent/brain');
        if (lastBrainNeedsSignIn || missingOnlineSession) {
          const m = await import('@/lang/diagnostics/messages');
          const message = m.renderMessage('understander-sign-in', {}, { lang: m.chooseMessageLanguage({ preferred: siteLang }) });
          toast.info(message, { id: 'sdev-brain' });
          setError(message);
          setOutput([]);
          setStatusMsg(message);
          setBottomPanel('terminal');
          setIsRunning(false);
          return;
        }
        const { browserBrainStatus } = await import('@/lang/agent/browser-brain');
        const b = browserBrainStatus();
        if (b.state === 'loading') {
          void watchBrainDownload();
        } else {
          toast.info(
            b.state === 'unsupported' || b.state === 'failed'
              ? b.text + ' Configure a local model server or switch on website AI in Settings → Code understander AI.'
              : 'The understander could not finish this file. Try again or configure AI in Settings.',
            { id: 'sdev-brain' }
          );
        }
      }

      // Never cache or compile a reading that still contains unresolved intent.
      // An unavailable AI is not a compiler failure and must not report success.
      if (overrideSrc === undefined && !activeDialect && !noUnderstand && unresolvedReading) {
        const m = await import('@/lang/diagnostics/messages');
        const message = m.renderMessage('understander-incomplete', {}, { lang: m.chooseMessageLanguage({ preferred: siteLang }) });
        setError(message);
        setOutput([]);
        setStatusMsg(message);
        setBottomPanel('terminal');
        setIsRunning(false);
        return;
      }

      const recipeOpsCount = translationHasDiff(strippedSrc, understood.source)
        ? buildTranslationRecipe(strippedSrc, understood.source).length
        : 0;
      const baseUnderstoodMeta = {
        key: fileKey,
        bodySum,
        source: understood.source,
        notesCount: understood.notes.length,
        brainUsed: understood.brainUsed,
        fromCache: saved !== null || Boolean('cached' in understood && understood.cached),
        detectedLanguage: targetFile.understood?.detectedLanguage ?? null,
        recipeOps: recipeOpsCount || undefined,
      };
      if (overrideSrc === undefined && !noUnderstand && !skipUnderstandForValid && saved === null && !brainMissing) {
        const fileId = targetFile.id;
        setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, understood: baseUnderstoodMeta } : f)));
      } else if (overrideSrc !== undefined) {
        const fileId = targetFile.id;
        setFiles((prev) =>
          prev.map((f) => (f.id === fileId ? { ...f, understood: { ...baseUnderstoodMeta, source: overrideSrc, fromCache: false } } : f))
        );
      }

      const canonicalSrc = understood.source;
      if (understood.notes.length) {
        setStatusMsg(`Understood ${understood.notes.length} line${understood.notes.length === 1 ? '' : 's'}`);
      }
      if (reunderstand && !brainMissing) {
        const via =
          understood.brainUsed === 'online'
            ? 'via Website AI'
            : understood.brainUsed === 'local'
              ? 'via Built-in AI'
              : canonicalSrc.trim() !== writtenSrc.trim()
                ? 'by understander rules'
                : '(already canonical sdev)';
        toast.success(`Re-understood ${via}`);
      }
      const rawSrc = applyExtensions(canonicalSrc);

      if (wantsV2(canonicalSrc)) {
        if (selfEngine === 'self-interp') {
          await runOnSelfEngine('self-interp', applyExtensions(canonicalSrc));
          return;
        }
        setIsRunning(true);
        setStatusMsg('Running (v2 · self-hosted)…');
        setUiState(null);
        setWebState(null);
        const tV2 = performance.now();
        try {
          let r =
            v2AsWrittenError !== null && canonicalSrc.trim() === writtenSrc.trim()
              ? { notCompiled: v2AsWrittenError }
              : await tryV2(canonicalSrc);
          if ('notCompiled' in r && v2AsWrittenError === null && overrideSrc === undefined && canonicalSrc.trim() !== writtenSrc.trim()) {
            const asIs = await tryV2(writtenSrc);
            if (!('notCompiled' in asIs)) r = asIs;
          }
          if ('notCompiled' in r) {
            const reason = v2AsWrittenError ?? r.notCompiled;
            setOutput([
              `✗ the self-hosted sdev compiler cannot compile this yet: ${reason}`,
              '  v2 runs only on the self-hosted toolchain — no JavaScript fallback.',
              '  Switch runtime to v1 or add #!sdev v1 while this feature is being self-hosted.',
            ]);
            setError(reason);
            setStatusMsg('✗ not yet self-hosted');
            setBottomPanel('terminal');
            const failedId = targetFile.id;
            setFiles((prev) => prev.map((f) => (f.id === failedId ? { ...f, understood: undefined } : f)));
          } else {
            showV2(r, Math.round((performance.now() - tV2) * 10) / 10);
          }
        } catch (e) {
          setStatusMsg(`✗ v2: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
          setIsRunning(false);
        }
        return;
      }

      const { stripBoardBlocks } = await import('@/lang/hardware/strip');
      let code = stripBoardBlocks(rawSrc);
      const outputLines: string[] = [];
      const commands: GraphicsCommand[] = [];
      let turtleState: TurtleState = { x: 200, y: 200, angle: -90, penDown: true, color: '#1f7a5a', width: 2 };
      uiStateRef.current = null;
      setUiState(null);
      setWebState(null);
      setIsRunning(true);
      setStatusMsg(noUnderstand ? 'Running (raw)…' : 'Running…');

      if (selectedLanguage !== 'English') {
        const tr = await translate(code, selectedLanguage);
        if (tr) {
          code = tr.translated;
          if (tr.usedAI) toast.info('Translated using fallback engine');
          const humanLangDetected = tr.detectedLanguage && tr.detectedLanguage !== 'English' ? tr.detectedLanguage : null;
          if (humanLangDetected || code.trim() !== stripBoardBlocks(rawSrc).trim()) {
            const translatedCode = code;
            const fileId = targetFile.id;
            setTranslatedContent((prev) => {
              const next = new Map(prev);
              next.set(fileId, translatedCode);
              return next;
            });
            setFiles((prev) =>
              prev.map((f) =>
                f.id === fileId
                  ? {
                      ...f,
                      understood: {
                        ...baseUnderstoodMeta,
                        source: translatedCode,
                        detectedLanguage: humanLangDetected,
                      },
                    }
                  : f
              )
            );
          }
        }
      }

      if (/\blink\s+["']/.test(code)) {
        try {
          const { resolveLinks } = await import('@/lang/tools/linker');
          code = resolveLinks(
            code,
            files.map((f) => ({ name: f.name, content: f.content })),
            { entryName: targetFile.name }
          );
        } catch (linkErr) {
          toast.error(`Module link warning: ${linkErr instanceof Error ? linkErr.message : String(linkErr)}`);
        }
      }

      if (selfEngine) {
        await runOnSelfEngine(selfEngine, code);
        return;
      }

      const lexerOpts = { sourceLanguage: 'English' as const, translate: false };
      const t0 = performance.now();

      try {
        const [{ Lexer }, { Parser }] = await Promise.all([
          import('@/lang/core/lexer'),
          import('@/lang/core/parser'),
        ]);
        const lexer = new Lexer(code, lexerOpts);
        const tokens = lexer.tokenize();
        const parser = new Parser(tokens);
        const ast = parser.parse();

        let usedVm = false;
        let producedWeb = false;
        let producedUi = false;

        if (runMode === 'vm') {
          const [{ Compiler }, { VM }, { createGraphicsBuiltins }] = await Promise.all([
            import('@/lang/runtime/compiler'),
            import('@/lang/runtime/vm'),
            import('@/lang/stdlib/graphics'),
          ]);
          const compiler = new Compiler();
          const chunk = compiler.compile(ast);
          const gfx = createGraphicsBuiltins(
            (cmd) => commands.push(cmd),
            () => turtleState,
            (state) => { turtleState = { ...turtleState, ...state }; }
          );
          const vm = new VM((msg) => outputLines.push(msg), gfx);
          vm.run(chunk);
          usedVm = true;
        } else {
          const [{ Interpreter }, { createGraphicsBuiltins }, { createUiBuiltins }, { createWebBuiltins, bindWebBuiltinsToEnv }] =
            await Promise.all([
              import('@/lang/runtime/interpreter'),
              import('@/lang/stdlib/graphics'),
              import('@/lang/stdlib/ui'),
              import('@/lang/stdlib/web'),
            ]);
          let interpreting = true;
          const interpreter = new Interpreter(
            (msg) => {
              if (interpreting) outputLines.push(msg);
              else setOutput((prev) => [...prev, msg]);
            },
            { bindWeb: false }
          );
          const env = interpreter.getGlobalEnv();
          const gfx = createGraphicsBuiltins(
            (cmd) => commands.push(cmd),
            () => turtleState,
            (state) => { turtleState = { ...turtleState, ...state }; }
          );
          gfx.forEach((fn, name) => env.define(name, fn));
          const runtimeInput = env.get('input', 0) as { type: 'builtin' | 'user' | 'lambda'; call: (args: unknown[], line: number) => unknown };
          uiHandlersRef.current.clear();
          uiHandlerIdRef.current = 0;
          let pendingUi: UiState | null = null;
          const ui = createUiBuiltins(
            (s) => {
              producedUi = true;
              uiStateRef.current = s;
              if (interpreting) {
                pendingUi = s;
              } else {
                setUiState({ nodes: new Map(s.nodes), rootId: s.rootId, values: new Map(s.values) });
              }
            },
            (cb) => {
              const id = ++uiHandlerIdRef.current;
              uiHandlersRef.current.set(id, cb);
              return id;
            }
          );
          const uiInput = ui.get('input');
          ui.forEach((fn, name) => {
            if (name !== 'input') env.define(name, fn);
          });
          if (uiInput) {
            env.define('input', {
              type: 'builtin',
              call: (args: unknown[], line: number) => {
                const hasUiRoot = uiStateRef.current?.rootId != null;
                if (hasUiRoot && args.length <= 2) return uiInput.call(args, line);
                return runtimeInput.call(args, line);
              },
            });
          }
          let pendingWeb: WebState | null = null;
          const web = createWebBuiltins((s) => {
            producedWeb = true;
            if (interpreting) {
              pendingWeb = s;
            } else {
              setWebState({
                ...s,
                head: [...s.head],
                stack: s.stack.map((b) => [...b]),
                css: [...s.css],
                js: [...s.js],
                moduleJs: [...(s.moduleJs ?? [])],
              });
            }
          });
          bindWebBuiltinsToEnv(env, web, { hasUiRoot: () => uiStateRef.current?.rootId != null });
          try {
            interpreter.interpret(ast);
          } finally {
            interpreting = false;
          }
          if (pendingUi) {
            setUiState({ nodes: new Map(pendingUi.nodes), rootId: pendingUi.rootId, values: new Map(pendingUi.values) });
          }
          if (pendingWeb) {
            setWebState({
              ...pendingWeb,
              head: [...pendingWeb.head],
              stack: pendingWeb.stack.map((b) => [...b]),
              css: [...pendingWeb.css],
              js: [...pendingWeb.js],
              moduleJs: [...(pendingWeb.moduleJs ?? [])],
            });
          }
        }

        const elapsed = Math.round((performance.now() - t0) * 10) / 10;
        setOutput(outputLines);
        setError(undefined);
        setGraphicsCommands(commands);
        setExecTime(elapsed);

        if (producedWeb) {
          setShowCanvas(false);
          setBottomPanel('web');
        } else if (producedUi) {
          setShowCanvas(false);
          setBottomPanel('app');
        } else if (commands.length > 0) {
          setShowCanvas(true);
          setBottomPanel('canvas');
        } else {
          setShowCanvas(false);
          if (bottomPanel !== 'debugger' && bottomPanel !== 'scratchpad' && bottomPanel !== 'bytecode') {
            setBottomPanel('terminal');
          } else if (outputLines.length > 0) {
            setBottomPanel('terminal');
          }
        }

        setStatusMsg(
          noUnderstand
            ? `✓ Done in ${elapsed}ms (${usedVm ? 'VM · ' : ''}raw)`
            : `✓ Done in ${elapsed}ms${usedVm ? ' (VM)' : ''}`
        );
        recordRun(targetFile.name, targetFile.content, outputLines.join('\n'), 'success', elapsed);
      } catch (e) {
        const msg =
          e instanceof Error
            ? e.message
            : typeof e === 'object' && e !== null
              ? (() => { try { return JSON.stringify(e); } catch { return String(e); } })()
              : String(e);
        const rewritten = canonicalSrc.trim() !== writtenSrc.trim();
        if (!retried && !noUnderstand) {
          const { parses, unknownNames, reconsider } = await import('@/lang/agent');
          if (rewritten && parses(writtenSrc)) {
            setIsRunning(false);
            return runCode(writtenSrc, true);
          }
          const neededReading = rewritten || !parses(writtenSrc) || unknownNames(writtenSrc).length > 0;
          if (neededReading && !/!#agent\s*:\s*off/i.test(dialectSrc)) {
            setStatusMsg('Agent is rethinking…');
            const again = await reconsider(dialectSrc, msg, { dialect: activeDialect }).catch(() => null);
            if (again?.source) {
              setIsRunning(false);
              return runCode(again.source, true);
            }
          }
        }
        if (!noUnderstand) {
          const failedId = targetFile.id;
          setFiles((prev) => prev.map((f) => (f.id === failedId ? { ...f, understood: undefined } : f)));
        }
        setOutput(outputLines);
        setError(msg);
        setExecTime(null);
        setStatusMsg('✗ Error');
        setBottomPanel('terminal');
        recordRun(
          targetFile.name,
          targetFile.content,
          outputLines.join('\n') + '\nERROR: ' + msg,
          'error',
          Math.round((performance.now() - t0) * 10) / 10
        );
      } finally {
        setIsRunning(false);
      }
    },
    [activeFile, activeDialectCtx, runMode, selectedLanguage, translate, recordRun, files, bottomPanel, siteLang]
  );

  const reunderstandCurrentFile = useCallback(async () => {
    if (!activeFile) return;
    const fileId = activeFile.id;
    setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, understood: undefined } : f)));
    setTranslatedContent((prev) => {
      if (!prev.has(fileId)) return prev;
      const next = new Map(prev);
      next.delete(fileId);
      return next;
    });
    await runCode({ reunderstand: true });
  }, [activeFile, runCode]);

  const newFile = useCallback((folderId: string | null = null, initialContent?: string, customName?: string) => {
    const id = nextFileId();
    const dialect = initialContent === undefined ? activeDialectCtx ?? getActiveDialect() : null;
    let created: IdeFile | null = null;
    setFiles((prev) => {
      let name = customName || uniqueUntitled(prev);
      if (!name.endsWith('.sdev')) name += '.sdev';
      if (customName && prev.some((f) => f.name === name)) {
        const base = name.replace(/\.sdev$/i, '');
        let n = 2;
        while (prev.some((f) => f.name === `${base}-${n}.sdev`)) n++;
        name = `${base}-${n}.sdev`;
      }
      created = { id, name, content: initialContent ?? starterContent(name, dialect, runMode), folderId };
      return [...prev, created];
    });
    setOpenIds((prev) => [...prev, id]);
    setActiveId(id);
    return created;
  }, [activeDialectCtx, runMode]);

  const duplicateFile = useCallback((fileId: string) => {
    const src = files.find((f) => f.id === fileId);
    if (!src) return;
    const base = src.name.replace(/\.sdev$/i, '');
    newFile(src.folderId ?? null, src.content, `${base}-copy.sdev`);
    toast.success(`Duplicated ${src.name}`);
  }, [files, newFile]);

  const moveFile = useCallback((fileId: string, folderId: string | null) => {
    setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, folderId } : f)));
  }, []);

  const convertAiView = useCallback(async () => {
    if (!activeFile) return;
    const { sdevToAi, aiToSdev, isAiDialect } = await import('@/lang/agent');
    const body = stripSignature(activeFile.content);
    const toAi = !isAiDialect(body);
    const source = toAi ? (activeFile.understood?.source ?? body) : body;
    const converted = toAi ? sdevToAi(source) : aiToSdev(source);
    const base = activeFile.name.replace(/(\.ai)?\.sdev$/, '');
    newFile(activeFile.folderId ?? null, converted, `${base}${toAi ? '.ai' : ''}.sdev`);
    toast.success(toAi ? 'Opened as sdev:ai' : 'Opened as plain sdev');
  }, [activeFile, newFile]);

  const openSample = useCallback(async (file: string) => {
    const res = await fetch(`/samples/${file}`);
    if (!res.ok) {
      toast.error(`Could not open ${file}`);
      return;
    }
    const content = await res.text();
    newFile(null, content, file);
    toast.success(`Opened sample ${file}`);
  }, [newFile]);

  const openExampleAsFile = useCallback(
    (fileName: string, code: string, autoRun = false) => {
      const id = nextFileId();
      let finalName = fileName.endsWith('.sdev') ? fileName : `${fileName}.sdev`;
      setFiles((prev) => {
        if (prev.some((f) => f.name === finalName)) {
          const base = finalName.replace(/\.sdev$/i, '');
          let n = 2;
          while (prev.some((f) => f.name === `${base}-${n}.sdev`)) n++;
          finalName = `${base}-${n}.sdev`;
        }
        return [...prev, { id, name: finalName, content: code, folderId: null }];
      });
      setOpenIds((prev) => [...prev, id]);
      setActiveId(id);
      if (isMobile) setSidePanel(null);
      if (autoRun) {
        const tempFile: IdeFile = { id, name: finalName, content: code, folderId: null };
        setTimeout(() => void runCode({ file: tempFile }), 30);
      } else {
        toast.success(`Opened ${finalName}`);
      }
    },
    [isMobile, runCode]
  );

  const insertOrCreateCode = useCallback(
    (snippet: string, label?: string) => {
      if (!activeFile) {
        newFile(null, snippet, label ? `${label}.sdev` : undefined);
        return;
      }
      if (editorRef.current) {
        editorRef.current.insertAtCursor(snippet);
      } else {
        updateActiveContent(activeFile.content + (activeFile.content.endsWith('\n') ? '' : '\n') + snippet);
      }
      if (label) toast.success(`Inserted ${label}`);
    },
    [activeFile, newFile, updateActiveContent]
  );

  const newFolder = useCallback((parentId: string | null = null) => {
    const id = `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setFolders((prev) => [...prev, { id, name: 'New Folder', parentId, expanded: true }]);
  }, []);

  const deleteFolder = useCallback(
    (id: string) => {
      if (!confirm('Delete this folder and everything inside it?')) return;
      const toDelete = new Set<string>([id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of folders) {
          if (f.parentId && toDelete.has(f.parentId) && !toDelete.has(f.id)) {
            toDelete.add(f.id);
            changed = true;
          }
        }
      }
      const deletedFileIds = new Set(files.filter((f) => f.folderId && toDelete.has(f.folderId)).map((f) => f.id));
      setFolders((prev) => prev.filter((f) => !toDelete.has(f.id)));
      setFiles((prev) => prev.filter((f) => !deletedFileIds.has(f.id)));
      setOpenIds((prev) => prev.filter((fid) => !deletedFileIds.has(fid)));
    },
    [folders, files]
  );

  const renameFolder = useCallback((id: string, name: string) => {
    setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name } : f)));
  }, []);

  const toggleFolder = useCallback((id: string) => {
    setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, expanded: !(f.expanded ?? true) } : f)));
  }, []);

  const deleteFile = useCallback(
    (id: string) => {
      setFiles((prev) => prev.filter((f) => f.id !== id));
      setOpenIds((prev) => {
        const next = prev.filter((x) => x !== id);
        if (activeId === id) setActiveId(next.length > 0 ? next[next.length - 1] : '');
        return next;
      });
    },
    [activeId]
  );

  const renameFile = useCallback((id: string, name: string) => {
    const safe = name.endsWith('.sdev') ? name : name + '.sdev';
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, name: safe } : f)));
  }, []);

  const selectFile = useCallback((id: string, line?: number) => {
    setActiveId(id);
    setOpenIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    if (line !== undefined) {
      setTimeout(() => editorRef.current?.jumpToLine(line), 20);
    }
  }, []);

  const closeTab = useCallback(
    (id: string) => {
      const next = openIds.filter((x) => x !== id);
      setOpenIds(next);
      if (activeId === id) {
        setActiveId(next.length > 0 ? next[next.length - 1] : '');
      }
    },
    [openIds, activeId]
  );

  /** Read the open (syntax-free) file with the understander so the dialect adapter can adapt it. */
  const understandActiveForAdapter = useCallback(async (): Promise<string | null> => {
    if (!activeFile) return null;
    const stripped = stripSignature(activeFile.content);
    const bodySum = checksum(stripped);
    if (activeFile.understood?.bodySum === bodySum) return activeFile.understood.source;
    const { understandAsync, definedNames, understandKey, AGENT_VERSION } = await import('@/lang/agent');
    const projectNamesSet = new Set<string>();
    for (const f of files) {
      if (f.id === activeFile.id) continue;
      for (const n of definedNames(stripSignature(f.content))) projectNamesSet.add(n);
    }
    const projectNames = [...projectNamesSet];
    const res = await understandAsync(stripped, { projectNames });
    const fileId = activeFile.id;
    const meta = {
      key: understandKey(stripped, JSON.stringify([AGENT_VERSION, null, projectNames])),
      bodySum,
      source: res.source,
      notesCount: res.notes.length,
      brainUsed: res.brainUsed,
      fromCache: !!res.cached,
      recipeOps: translationHasDiff(stripped, res.source) ? buildTranslationRecipe(stripped, res.source).length : undefined,
    };
    setFiles((prev) => prev.map((f) => (f.id === fileId && checksum(stripSignature(f.content)) === bodySum ? { ...f, understood: meta } : f)));
    return res.source;
  }, [activeFile, files]);

  const downloadCurrentFile = useCallback(
    async (variant: 'written' | 'translated' = 'written') => {
      if (!activeFile) {
        toast.error('No file open to save');
        return;
      }
      const dialect = activeDialectCtx ?? getActiveDialect();
      const existing = readSignature(activeFile.content);
      const runtime = effectiveRunMode === 'cortex' ? 'cortex' : effectiveRunMode === 'v2' ? 'v2' : 'v1';

      let embeddedTranslated: string | null =
        activeFile.understood?.source ?? translatedContent.get(activeFile.id) ?? existing?.translated ?? null;

      if (variant === 'translated' && !embeddedTranslated) {
        const { canonicalize } = await import('@/lang/dialect/canonicalize');
        const stripped = stripSignature(activeFile.content);
        const dialectSrc = dialect ? canonicalize(stripped, dialect).source : stripped;
        const { understandAsync, definedNames, understandKey, AGENT_VERSION } = await import('@/lang/agent');
        const projectNamesSet = new Set<string>();
        for (const f of files) {
          if (f.id === activeFile.id) continue;
          for (const n of definedNames(stripSignature(f.content))) projectNamesSet.add(n);
        }
        const projectNames = [...projectNamesSet];
        const fileKey = understandKey(dialectSrc, JSON.stringify([AGENT_VERSION, dialect ?? null, projectNames]));
        const res = await understandAsync(dialectSrc, { dialect, projectNames });
        embeddedTranslated = res.source;
        const fileId = activeFile.id;
        setFiles((prev) =>
          prev.map((f) =>
            f.id === fileId
              ? {
                  ...f,
                  understood: {
                    key: fileKey,
                    bodySum: checksum(stripped),
                    source: res.source,
                    notesCount: res.notes.length,
                    brainUsed: res.brainUsed,
                    fromCache: !!res.cached,
                    recipeOps: translationHasDiff(stripped, res.source)
                      ? buildTranslationRecipe(stripped, res.source).length
                      : undefined,
                  },
                }
              : f
          )
        );
      }

      const { signed, outName } = signFileForExport(activeFile, variant, dialect, embeddedTranslated, runtime);
      downloadText(signed, outName);
      toast.success(variant === 'translated' ? `Downloaded ${outName}` : `Saved ${outName}`);
    },
    [activeFile, activeDialectCtx, runMode, translatedContent, files]
  );

  const downloadAllFiles = useCallback(
    (variant: 'written' | 'translated' = 'written') => {
      const dialect = activeDialectCtx ?? getActiveDialect();
      const runtime = runMode === 'cortex' ? 'cortex' : runMode === 'v2' ? 'v2' : 'v1';
      for (const file of files) {
        const existing = readSignature(file.content);
        const cachedTranslated = file.understood?.source ?? translatedContent.get(file.id) ?? existing?.translated ?? null;
        const { signed, outName } = signFileForExport(file, variant, dialect, cachedTranslated, runtime);
        downloadText(signed, outName);
      }
      toast.success(`Downloaded ${files.length} files (${variant === 'translated' ? 'canonical' : 'as written'})`);
    },
    [activeDialectCtx, runMode, files, translatedContent]
  );

  const downloadElectron = () => {
    downloadElectronWrapper();
    toast.success('Downloaded Electron desktop scaffold');
  };

  const packageAsExe = async () => {
    if (!activeFile) {
      toast.error('No file open');
      return;
    }
    const t = toast.loading('Packaging Windows .exe (~82 MB runtime)…');
    try {
      await packageSourceAsExe(activeFile.name, effectiveActiveSource);
      toast.success('Compiled standalone .exe', { id: t });
    } catch (e) {
      toast.error(`Package failed: ${e instanceof Error ? e.message : String(e)}`, { id: t });
    }
  };

  const uploadFile = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.sdev,.sdevbook,.sdevrec,.txt,.md';
    input.multiple = true;
    input.onchange = (e) => {
      const inputEl = e.target as HTMLInputElement;
      Array.from(inputEl.files || []).forEach((file) => {
        const reader = new FileReader();
        reader.onload = async (ev) => {
          const raw = (ev.target?.result as string) ?? '';
          const sig = readSignature(raw);
          const active = activeDialectCtx ?? getActiveDialect();
          let content = stripSignature(raw);
          let note = '';
          if (sig?.dialect && sig.dialect !== (active?.meta.slug ?? null)) {
            const source = findLocalDialect(sig.dialect);
            if (source) {
              const { canonicalize, translateDialect } = await import('@/lang/dialect/canonicalize');
              content = active
                ? translateDialect(stripSignature(raw), source, active)
                : canonicalize(stripSignature(raw), source, { withPrelude: false }).source;
              note = ` · translated from ${source.meta.name}`;
            } else {
              note = ` · written in dialect "${sig.dialect}" (not installed)`;
            }
          }
          const id = nextFileId();
          const uploadedSum = checksum(content);
          const sigValid = Boolean(sig?.translated && (!sig.sum || sig.sum === uploadedSum));
          const newFileObj: IdeFile = {
            id,
            name: file.name,
            content,
            understood:
              sigValid && sig?.translated
                ? {
                    key: '',
                    bodySum: uploadedSum,
                    source: sig.translated,
                    brainUsed: sig.brain ?? 'none',
                    fromCache: true,
                    detectedLanguage: sig.lang ?? null,
                    recipeOps: sig.recipe?.length,
                  }
                : undefined,
          };
          setFiles((prev) => [...prev, newFileObj]);
          setOpenIds((prev) => [...prev, id]);
          setActiveId(id);
          toast.success(`Opened ${file.name}${note}`);
        };
        reader.readAsText(file);
      });
    };
    input.click();
  }, [activeDialectCtx]);

  const resetToDefaults = useCallback(() => {
    setFiles(STARTER_FILES);
    setFolders([]);
    setActiveId('1');
    setOpenIds(['1', '7', '2', '8']);
    setOutput([]);
    setError(undefined);
    toast.success('Restored starter workspace files');
  }, []);

  // Global keyboard shortcuts with up-to-date callback ref & duplicate-event guard
  const shortcutsRef = useRef({
    runCode,
    downloadCurrentFile,
    newFile,
    zenMode,
  });
  shortcutsRef.current = { runCode, downloadCurrentFile, newFile, zenMode };

  useEffect(() => {
    const publish = () => window.dispatchEvent(new CustomEvent(IDE_CONTEXT_EVENT, { detail: { fileName: activeFile?.name, code: activeFile?.content, error } }));
    publish(); window.addEventListener('sdev:ide-context-request', publish);
    return () => { window.removeEventListener('sdev:ide-context-request', publish); window.dispatchEvent(new CustomEvent(IDE_CONTEXT_EVENT, { detail: {} })); };
  }, [activeFile?.name, activeFile?.content, error]);
  useEffect(() => {
    const command = (e: Event) => {
      const action = (e as CustomEvent<string>).detail;
      if (action === 'focus') { const target = document.querySelector<HTMLElement>('.cm-content'); target?.focus(); }
      else if (action === 'run') void shortcutsRef.current.runCode();
      else if (action === 'commands') setShowCommandPalette(true);
      else if (action === 'examples') setSidePanel('examples');
      else if (action === 'problems') { setShowBottom(true); openBottomDockTab('problems'); }
      else if (action === 'format') formatCurrent();
    };
    const importCode = (e: Event) => { const {code,name} = (e as CustomEvent<{code:string;name:string}>).detail; newFile(null,code,name); };
    window.addEventListener('sdev:ide-import', importCode);
    window.addEventListener(IDE_COMMAND_EVENT, command);
    return () => { window.removeEventListener('sdev:ide-import', importCode); window.removeEventListener(IDE_COMMAND_EVENT, command); };
  }, [formatCurrent, openBottomDockTab, newFile]);


  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        setShowCommandPalette(true);
        return;
      }
      if (ctrl && e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        void shortcutsRef.current.runCode({ noUnderstand: true });
        return;
      }
      if (ctrl && e.key === 'Enter') {
        e.preventDefault();
        void shortcutsRef.current.runCode();
        return;
      }
      if (ctrl && e.key === 's') {
        e.preventDefault();
        void shortcutsRef.current.downloadCurrentFile('written');
        return;
      }
      if (e.altKey && !ctrl && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        shortcutsRef.current.newFile();
        return;
      }
      if (ctrl && e.key === 'b') {
        e.preventDefault();
        setSidePanel((p) => (p === 'explorer' ? null : 'explorer'));
        return;
      }
      if (ctrl && (e.key === 'j' || e.key === 'J')) {
        e.preventDefault();
        setShowBottom((b) => !b);
        return;
      }
      if (ctrl && e.key === ',') {
        e.preventDefault();
        setSidePanel((p) => (p === 'settings' ? null : 'settings'));
        return;
      }
      if (ctrl && e.shiftKey && (e.key === 'F' || e.key === 'f')) {
        e.preventDefault();
        setSidePanel((p) => (p === 'search' ? null : 'search'));
        return;
      }
      if (ctrl && e.shiftKey && (e.key === 'O' || e.key === 'o')) {
        e.preventDefault();
        setSidePanel((p) => (p === 'outline' ? null : 'outline'));
        return;
      }
      if (ctrl && e.shiftKey && (e.key === 'M' || e.key === 'm')) {
        e.preventDefault();
        openBottomDockTab('problems');
        return;
      }
      if (ctrl && e.key === 'g') {
        e.preventDefault();
        setShowGoToLine(true);
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        const word = editorRef.current?.getWordAtCursor?.();
        if (word) {
          void import('@/lang/registry/api-registry').then(({ findApi, searchApis }) => {
            if (findApi(word) || searchApis(word).length > 0) {
              setSidePanel('runtime');
              setRuntimeQuery(word);
            } else {
              setShowCommandPalette(true);
            }
          });
          return;
        }
        setShowCommandPalette(true);
        return;
      }
      if (e.key === 'F11') {
        e.preventDefault();
        setIsFullscreen((f) => !f);
        return;
      }
      if (ctrl && e.key === '`') {
        e.preventDefault();
        openBottomDockTab('terminal');
        return;
      }
      if (ctrl && e.altKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        setZenMode((z) => !z);
        return;
      }
      if (e.key === 'Escape') {
        setShowCommandPalette(false);
        setShowGoToLine(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [openBottomDockTab]);

  const currentContent = activeFile?.content ?? '';
  const currentLines = currentContent ? currentContent.split('\n').length : 0;
  const currentChars = currentContent.length;

  const sidePanelContent = sidePanel && (
    <Suspense fallback={<div role="status" className="p-3 text-xs font-mono text-muted-foreground">Loading tool…</div>}>
      <h2 className="sr-only">Workspace files and tools</h2>
      {sidePanel === 'explorer' && (
        <IdeFileTree
          files={files}
          folders={folders}
          activeId={activeId}
          onSelect={(id) => {
            selectFile(id);
            if (isMobile) setSidePanel(null);
          }}
          onNewFile={(fid) => newFile(fid)}
          onNewFolder={(pid) => newFolder(pid)}
          onDelete={deleteFile}
          onDeleteFolder={deleteFolder}
          onRename={renameFile}
          onRenameFolder={renameFolder}
          onToggleFolder={toggleFolder}
          onDuplicateFile={duplicateFile}
          onMoveFile={moveFile}
          onResetStarters={resetToDefaults}
          onUpload={uploadFile}
          syncStatus={!user ? 'local' : isSyncing ? 'syncing' : lastSavedAt ? 'synced' : 'local'}
        />
      )}
      {sidePanel === 'search' && (
        <IdeSearchPanel
          files={files}
          onSelectFile={(id, ln) => {
            selectFile(id, ln);
            if (isMobile) setSidePanel(null);
          }}
        />
      )}
      {sidePanel === 'outline' && (
        <IdeOutline
          code={effectiveActiveSource}
          onJump={(line) => {
            editorRef.current?.jumpToLine(line);
            if (isMobile) setSidePanel(null);
          }}
        />
      )}
      {sidePanel === 'problems' && (
        <IdeProblems
          problems={problems}
          onJump={(line) => {
            editorRef.current?.jumpToLine(line);
            if (isMobile) setSidePanel(null);
          }}
        />
      )}
      {sidePanel === 'examples' && (
        <IdeExamplesPanel
          onOpenExampleAsFile={openExampleAsFile}
          onInsertSnippet={(code) => insertOrCreateCode(code, 'snippet')}
          onOpenSample={(file) => void openSample(file)}
        />
      )}
      {sidePanel === 'translator' && (
        <CodeTranslator
          compact
          onTranslated={(code) => {
            if (activeFile) updateActiveContent(code);
            else newFile(null, code, 'translated.sdev');
          }}
          onOpenAsNewFile={(code, suggestedName) => {
            newFile(null, code, suggestedName);
            if (isMobile) setSidePanel(null);
          }}
        />
      )}
      {sidePanel === 'assistant' && (
        <IdeAssistantPanel
          code={effectiveActiveSource}
          fileName={activeFile?.name}
          error={error}
          problemSummary={problems.slice(0, 5).map((p) => `Line ${p.line}: ${p.message}`).join('\n')}
          onApply={(fixed) => {
            if (activeFile) updateActiveContent(fixed);
            else newFile(null, fixed, 'fixed.sdev');
          }}
        />
      )}
      {sidePanel === 'hardware' && (
        <HardwarePanel
          source={effectiveActiveSource}
          onAppendLog={(line) => {
            setOutput((prev) => [...prev, line]);
            setShowBottom(true);
          }}
          onInsertCode={(snippet) => insertOrCreateCode(snippet, 'hardware')}
          recordings={files.filter((f) => f.name.endsWith('.sdevrec')).map((f) => ({ name: f.name, content: f.content }))}
          onSaveRecording={(name, content) => {
            // a new workspace file; the program being edited stays open
            setFiles((prev) => [...prev, { id: nextFileId(), name, content }]);
          }}
        />
      )}
      {sidePanel === 'concepts' && (
        <ConceptMapPanel
          code={effectiveActiveSource}
          fileName={activeFile?.name ?? 'main.sdev'}
          userId={user?.id}
          onInsertCode={(snippet, label) => insertOrCreateCode(snippet, label)}
          onOpenAsFile={(name, code) => openExampleAsFile(name, code)}
        />
      )}
      {sidePanel === 'views' && (
        <ProgramViewsPanel
          code={effectiveActiveSource}
          onChange={(next) => {
            if (activeFile) updateActiveContent(next);
            else newFile(null, next, 'main.sdev');
          }}
        />
      )}
      {sidePanel === 'runtime' && (
        <RuntimeExplorerPanel
          initialQuery={runtimeQuery}
          onInsertCode={(snippet) => insertOrCreateCode(snippet, 'example')}
        />
      )}
      {sidePanel === 'classroom' && (
        <LiveClassroomPanel
          fileName={activeFile?.name ?? 'main.sdev'}
          content={activeFile?.content ?? ''}
          cursor={cursor}
          lastOutput={output}
          lastError={error}
          initialRoomCode={roomParam}
          onApplyRemoteCode={(newCode) => {
            if (activeFile) updateActiveContent(newCode);
            else newFile(null, newCode, 'classroom.sdev');
          }}
          onJumpToLine={(line) => editorRef.current?.jumpToLine(line)}
        />
      )}
      {sidePanel === 'personal' && (
        <PersonalPanel
          content={activeFile?.content}
          onReplaceContent={updateActiveContent}
          understoodSource={
            activeFile?.understood && activeFile.understood.bodySum === checksum(activePlainBody)
              ? activeFile.understood.source
              : null
          }
          onUnderstand={understandActiveForAdapter}
        />
      )}
      {sidePanel === 'settings' && (
        <IdeSettingsPanel
          settings={settings}
          onChange={setSettings}
          runMode={runMode}
          effectiveRunMode={effectiveRunMode}
          runModeNote={runModeNote}
          onSetRunMode={setRunMode}
        />
      )}
    </Suspense>
  );

  return (
    <TooltipProvider delayDuration={350}>
      <SEO
        title="IDE — sdev Workshop"
        description="Full-featured sdev Workshop in your browser: multi-runtime execution (v1, Stack VM, self-hosted v2 WASM), bytecode disassembler, time-travel debugger, polyglot code translator, hardware simulator, and live web/UI previews."
        path="/ide"
      />
      <div
        className={`ide-shell ide-theme-${settings.theme} relative flex flex-col h-screen text-foreground overflow-hidden ${isFullscreen ? 'fixed inset-0 z-50' : ''}`}
        style={{ fontFamily: "'Geist', system-ui, sans-serif", ...(IDE_THEME_VARS[settings.theme] as React.CSSProperties) }}
      >
        {zenMode && (
          <button
            type="button"
            onClick={() => setZenMode(false)}
            className="fixed top-3 right-4 z-50 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-card/90 border border-border text-xs font-mono text-muted-foreground hover:text-foreground shadow-lg backdrop-blur"
          >
            <EyeOff className="w-3.5 h-3.5 text-primary" /> Exit Zen Mode
          </button>
        )}

        {!zenMode && (
          <IdeTitleBar
            activeFile={activeFile}
            effectiveSource={effectiveActiveSource}
            currentCloudId={activeFile ? (cloudIds[activeFile.id] ?? activeFile.cloudId ?? null) : null}
            runMode={runMode}
            runModeNote={runModeNote}
            onSetRunMode={setRunMode}
            isRunning={isRunning}
            isTranslating={isTranslating}
            selectedLanguage={selectedLanguage}
            onSelectLanguage={setSelectedLanguage}
            lastResult={lastResult}
            hasTranslation={hasTranslation}
            showTranslated={showTranslated}
            onToggleShowTranslated={() => setShowTranslated((v) => !v)}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => setIsFullscreen((f) => !f)}
            zenMode={zenMode}
            onToggleZenMode={() => setZenMode((z) => !z)}
            bottomOpen={showBottom}
            onToggleBottom={() => setShowBottom((b) => !b)}
            theme={settings.theme}
            onToggleTheme={() => setSettings((s) => ({ ...s, theme: s.theme === 'light' ? 'dark' : 'light' }))}
            onNewFile={() => newFile()}
            onUploadFile={uploadFile}
            onDownloadCurrentFile={(variant) => void downloadCurrentFile(variant)}
            onDownloadAllFiles={downloadAllFiles}
            onOpenGitHubPush={() => setShowGitHubPush(true)}
            onOpenWasiDialog={() => setShowWasiDialog(true)}
            onDownloadElectron={downloadElectron}
            onPackageAsExe={() => void packageAsExe()}
            onResetToDefaults={resetToDefaults}
            onFormatCurrent={formatCurrent}
            onOpenFind={() => editorRef.current?.openFind()}
            onOpenGoToLine={() => setShowGoToLine(true)}
            onReunderstand={() => void reunderstandCurrentFile()}
            onConvertAiView={() => void convertAiView()}
            onOpenSample={(file) => void openSample(file)}
            onInsertSnippet={(name, snippet) => insertOrCreateCode(snippet.replace(/\$[0-9]/g, ''), name)}
            onToggleSidePanel={(panel) => setSidePanel((p) => (p === panel ? null : panel))}
            onSetBottomPanel={openBottomDockTab}
            onOpenCanvas={() => {
              setShowCanvas(true);
              openBottomDockTab('canvas');
            }}
            onRunCode={() => void runCode()}
            onRunNoSyntax={() => void runCode({ reunderstand: true })}
            onRunWithoutUnderstanding={() => void runCode({ noUnderstand: true })}
            onOpenCommandPalette={() => setShowCommandPalette(true)}
            onNavigateHome={() => navigate('/')}
            onCloudIdChange={(cid) => {
              if (!activeFile) return;
              setCloudIds((prev) => ({ ...prev, [activeFile.id]: cid }));
              setFiles((prev) => prev.map((f) => (f.id === activeFile.id ? { ...f, cloudId: cid } : f)));
            }}
            onLoadCloudFile={(name, content, cid) => {
              const existing = files.find((f) => (cloudIds[f.id] ?? f.cloudId ?? null) === cid);
              if (existing) {
                setFiles((prev) => prev.map((f) => (f.id === existing.id ? { ...f, name, content, cloudId: cid } : f)));
                setOpenIds((prev) => (prev.includes(existing.id) ? prev : [...prev, existing.id]));
                setActiveId(existing.id);
                setCloudIds((prev) => ({ ...prev, [existing.id]: cid }));
                return;
              }
              const id = nextFileId();
              const file: IdeFile = { id, name, content, cloudId: cid };
              setFiles((prev) => [...prev, file]);
              setOpenIds((prev) => [...prev, id]);
              setActiveId(id);
              setCloudIds((prev) => ({ ...prev, [id]: cid }));
            }}
          />
        )}

        {/* ── Activity Bar + Main Workspace Body ── */}
        <div className="relative z-10 flex flex-1 min-h-0 overflow-hidden">
          {!zenMode && !isMobile && (
            <IdeActivityBar
              sidePanel={sidePanel}
              onToggleSidePanel={setSidePanel}
              problemsCount={problems.length}
              zenMode={zenMode}
              onToggleZenMode={() => setZenMode((z) => !z)}
              isFullscreen={isFullscreen}
              onToggleFullscreen={() => setIsFullscreen((f) => !f)}
            />
          )}

          {/* Mobile Slide-Over Side Panel Drawer (kept outside ResizablePanelGroup so panel math stays exact) */}
          {isMobile && sidePanel && (
            <>
              <div
                data-testid="ide-mobile-backdrop"
                className="absolute inset-0 z-40 bg-background/70 md:hidden"
                onClick={() => setSidePanel(null)}
              />
              <div className="absolute inset-y-0 left-0 z-50 w-[88vw] max-w-sm bg-card border-r border-border shadow-2xl flex flex-col md:hidden">
                <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
                  <span className="text-xs font-mono text-muted-foreground">Workspace panel</span>
                  <button type="button" aria-label="Close workspace panel" onClick={() => setSidePanel(null)} className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{sidePanelContent}</div>
              </div>
            </>
          )}

          <ResizablePanelGroup direction="horizontal" className="flex-1 min-h-0">
            {!isMobile && sidePanel && (
              <>
                <ResizablePanel
                  id="side"
                  order={1}
                  defaultSize={21}
                  minSize={14}
                  maxSize={40}
                  className="ide-sidepanel flex min-h-0 flex-col"
                >
                  {sidePanelContent}
                </ResizablePanel>
                <ResizableHandle withHandle />
              </>
            )}

            <ResizablePanel
              id="main"
              order={2}
              defaultSize={!isMobile && sidePanel ? 79 : 100}
              className="flex min-h-0 flex-col"
            >
              <ResizablePanelGroup direction="vertical" className="min-h-0 flex-1">
                <ResizablePanel
                  id="editor"
                  order={1}
                  defaultSize={showBottom ? 64 : 100}
                  minSize={25}
                  className="min-h-0"
                >
                  <div className="flex h-full min-h-0 flex-col">
                    <IdeTabs
                      files={openFiles}
                      activeId={activeId}
                      onSelect={selectFile}
                      onClose={closeTab}
                      onNewFile={() => newFile()}
                      onOpenExamples={() => setSidePanel((p) => (p === 'examples' ? null : 'examples'))}
                    />

                    {hasTranslation && (
                      <div className="flex items-center gap-2 px-3 py-1 bg-primary/10 border-b border-primary/25 text-xs font-mono shrink-0">
                        <CheckCircle2 className="w-3 h-3 text-primary flex-shrink-0" />
                        <span className="text-primary truncate">
                          {activeFile?.understood?.fromCache ? 'Cached reading' : 'Understood'}
                          {activeFile?.understood?.detectedLanguage && activeFile.understood.detectedLanguage !== 'English'
                            ? <> from <strong>{activeFile.understood.detectedLanguage}</strong> → canonical sdev</>
                            : activeFile?.understood?.brainUsed === 'online'
                              ? ' via Website AI → canonical sdev'
                              : activeFile?.understood?.brainUsed === 'local'
                                ? ' via Built-in AI → canonical sdev'
                                : ' → canonical sdev'}
                        </span>
                        <div className="ml-auto flex items-center gap-3 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => void reunderstandCurrentFile()}
                            disabled={isRunning || isTranslating}
                            className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" /> Re-understand
                          </button>
                          <button
                            type="button"
                            onClick={() => void downloadCurrentFile('translated')}
                            className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <Download className="w-3 h-3" /> Export canonical
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowTranslated((v) => !v)}
                            className="flex items-center gap-1 text-primary hover:text-foreground transition-colors font-semibold"
                          >
                            {showTranslated ? <><EyeOff className="w-3 h-3" /> Original</> : <><Eye className="w-3 h-3" /> Preview</>}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                      {activeFile ? (
                        showTranslated && hasTranslation && translatedSourceForActive ? (
                          <div className="flex flex-col h-full min-h-0">
                            <div className="px-3 py-1 text-[11px] font-mono text-muted-foreground bg-muted/15 border-b border-border/50 flex items-center justify-between gap-2 shrink-0">
                              <span className="flex items-center gap-2">
                                <Eye className="w-3 h-3 text-primary" />
                                Canonical sdev preview (read-only) — switch back to Original to edit
                              </span>
                              <button
                                type="button"
                                onClick={() => setShowTranslated(false)}
                                className="text-primary hover:underline"
                              >
                                Back to original
                              </button>
                            </div>
                            <div className="flex-1 min-h-0">
                              <IdeEditor
                                key={activeFile.id + '-translated'}
                                value={translatedSourceForActive}
                                onChange={() => {}}
                                readOnly
                                fileName={activeFile.name}
                                settings={settings}
                              />
                            </div>
                          </div>
                        ) : (
                          <>
                            <IdeBreadcrumbs
                              file={activeFile}
                              folders={folders}
                              onFormat={formatCurrent}
                            />
                            <div className="flex-1 min-h-0">
                              <IdeEditor
                                ref={editorRef}
                                key={activeFile.id}
                                value={activeFile.content}
                                onChange={updateActiveContent}
                                onRun={() => void runCode()}
                                onFormat={formatCurrent}
                                fileName={activeFile.name}
                                problems={problems}
                                settings={settings}
                                onCursorChange={setCursor}
                                onSelectionChange={setSelection}
                              />
                            </div>
                          </>
                        )
                      ) : (
                        /* Rich Paper & Ink Workshop Empty State */
                        <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center p-6 bg-background/60 dots">
                          <div className="max-w-xl w-full rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-sm space-y-6">
                            <div className="flex items-center gap-3">
                              <SdevMark size={32} />
                              <div>
                                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                                  sdev Workshop
                                </div>
                                <h2 className="font-display text-xl font-bold tracking-tight text-foreground">
                                  Write in plain words. Run it anywhere.
                                </h2>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <button
                                type="button"
                                onClick={() => newFile()}
                                className="flex items-start gap-3 p-3 rounded-xl border border-border bg-background/60 hover:border-primary/60 text-left transition-colors"
                              >
                                <Plus className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                                <div>
                                  <div className="font-mono text-xs font-semibold text-foreground">New sdev File</div>
                                  <div className="text-[11px] text-muted-foreground">Start a fresh blank buffer (Alt+N)</div>
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={uploadFile}
                                className="flex items-start gap-3 p-3 rounded-xl border border-border bg-background/60 hover:border-primary/60 text-left transition-colors"
                              >
                                <FolderOpen className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                                <div>
                                  <div className="font-mono text-xs font-semibold text-foreground">Open Local File</div>
                                  <div className="text-[11px] text-muted-foreground">Import .sdev or dialect source</div>
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => setSidePanel('examples')}
                                className="flex items-start gap-3 p-3 rounded-xl border border-border bg-background/60 hover:border-primary/60 text-left transition-colors"
                              >
                                <BookOpen className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                                <div>
                                  <div className="font-mono text-xs font-semibold text-foreground">Examples &amp; Cheat Sheet</div>
                                  <div className="text-[11px] text-muted-foreground">2D/3D Canvas, Web DSL, UI &amp; v2 Prism</div>
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => setSidePanel('translator')}
                                className="flex items-start gap-3 p-3 rounded-xl border border-border bg-background/60 hover:border-primary/60 text-left transition-colors"
                              >
                                <Wand2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                                <div>
                                  <div className="font-mono text-xs font-semibold text-foreground">Translate Python / JS</div>
                                  <div className="text-[11px] text-muted-foreground">Convert existing code into sdev</div>
                                </div>
                              </button>
                            </div>

                            {files.length > 0 && (
                              <div className="pt-2 border-t border-border/60 space-y-2">
                                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                                  Workspace Files
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {files.slice(0, 8).map((f) => (
                                    <button
                                      key={f.id}
                                      type="button"
                                      onClick={() => selectFile(f.id)}
                                      className="px-2.5 py-1 rounded-md border border-border bg-muted/30 hover:border-primary/50 text-xs font-mono text-foreground transition-colors"
                                    >
                                      {f.name}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground pt-1">
                              <span>Command Palette: <kbd className="px-1.5 py-0.5 rounded border border-border bg-background">⌃P</kbd></span>
                              <Button variant="ghost" size="sm" onClick={resetToDefaults} className="h-7 text-xs font-mono">
                                Restore Starters
                              </Button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </ResizablePanel>

                {showBottom && <ResizableHandle withHandle />}

                {showBottom && (
                  <ResizablePanel
                    id="bottom"
                    order={2}
                    defaultSize={36}
                    minSize={15}
                    maxSize={70}
                    className="flex min-h-0 flex-col overflow-hidden"
                  >
                    {/* Bottom Dock Tabs Bar */}
                    <div className="ide-tabsbar flex items-center overflow-x-auto scrollbar-none flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => setBottomPanel('terminal')}
                        className={`flex items-center gap-1.5 px-3 h-8 text-[11px] font-mono border-b-2 transition-colors whitespace-nowrap ${
                          bottomPanel === 'terminal' ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <Terminal className="w-3 h-3 text-primary" /> CONSOLE
                        {error && <span className="w-1.5 h-1.5 rounded-full bg-destructive ml-0.5" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => setBottomPanel('bytecode')}
                        className={`flex items-center gap-1.5 px-3 h-8 text-[11px] font-mono border-b-2 transition-colors whitespace-nowrap ${
                          bottomPanel === 'bytecode' ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <Cpu className="w-3 h-3 text-primary" /> BYTECODE IR
                      </button>

                      <button
                        type="button"
                        onClick={() => setBottomPanel('debugger')}
                        className={`flex items-center gap-1.5 px-3 h-8 text-[11px] font-mono border-b-2 transition-colors whitespace-nowrap ${
                          bottomPanel === 'debugger' ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <History className="w-3 h-3 text-primary" /> TIME-TRAVEL
                      </button>

                      <button
                        type="button"
                        onClick={() => setBottomPanel('scratchpad')}
                        className={`flex items-center gap-1.5 px-3 h-8 text-[11px] font-mono border-b-2 transition-colors whitespace-nowrap ${
                          bottomPanel === 'scratchpad' ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <Sparkles className="w-3 h-3 text-primary" /> LIVE SCRATCHPAD
                      </button>

                      {(showCanvas || bottomPanel === 'canvas') && (
                        <button
                          type="button"
                          onClick={() => setBottomPanel('canvas')}
                          className={`flex items-center gap-1.5 px-3 h-8 text-[11px] font-mono border-b-2 transition-colors whitespace-nowrap ${
                            bottomPanel === 'canvas' ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <Palette className="w-3 h-3 text-primary" /> CANVAS
                        </button>
                      )}

                      {uiState && uiState.rootId !== null && (
                        <button
                          type="button"
                          onClick={() => setBottomPanel('app')}
                          className={`flex items-center gap-1.5 px-3 h-8 text-[11px] font-mono border-b-2 transition-colors whitespace-nowrap ${
                            bottomPanel === 'app' ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <Code className="w-3 h-3 text-primary" /> APP
                        </button>
                      )}

                      {webState && webState.produced && (
                        <button
                          type="button"
                          onClick={() => setBottomPanel('web')}
                          className={`flex items-center gap-1.5 px-3 h-8 text-[11px] font-mono border-b-2 transition-colors whitespace-nowrap ${
                            bottomPanel === 'web' ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <Globe className="w-3 h-3 text-primary" /> WEB
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setBottomPanel('problems')}
                        className={`flex items-center gap-1.5 px-3 h-8 text-[11px] font-mono border-b-2 transition-colors whitespace-nowrap ${
                          bottomPanel === 'problems' ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <AlertCircle className="w-3 h-3 text-primary" /> PROBLEMS
                        {problems.length > 0 && (
                          <span className="ml-0.5 px-1.5 rounded bg-destructive/20 text-destructive text-[9px] font-bold">
                            {problems.length}
                          </span>
                        )}
                      </button>

                      <div className="flex-1" />

                      <button
                        type="button"
                        onClick={() => setShowBottom(false)}
                        aria-label="Hide bottom dock"
                        title="Hide bottom dock (Ctrl+J)"
                        className="p-1.5 mr-1 text-muted-foreground hover:text-foreground transition-colors rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Bottom Dock Body */}
                    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                      <Suspense fallback={<div role="status" className="p-3 text-xs font-mono text-muted-foreground">Loading panel…</div>}>
                        {bottomPanel === 'terminal' && (
                          <>
                            <h2 className="sr-only">Terminal output</h2>
                            <IdeTerminal
                              lines={output}
                              error={error}
                              execTime={execTime}
                              activeCode={effectiveActiveSource}
                              activeFileName={activeFile?.name}
                              onClear={() => {
                                setOutput([]);
                                setError(undefined);
                                setExecTime(null);
                              }}
                            />
                          </>
                        )}
                        {bottomPanel === 'bytecode' && (
                          <CompilerPanel
                            code={effectiveActiveSource}
                            fileName={activeFile?.name}
                            runMode={effectiveRunMode}
                            workspaceFiles={workspaceFilesMap}
                            onOutput={(lines, err, cmds) => {
                              setOutput(lines);
                              setError(err);
                              if (cmds && cmds.length > 0) {
                                setGraphicsCommands(cmds);
                                setShowCanvas(true);
                                setBottomPanel('canvas');
                              } else {
                                setBottomPanel('terminal');
                              }
                            }}
                          />
                        )}
                        {bottomPanel === 'debugger' && (
                          <TimeTravelDebugger
                            source={effectiveActiveSource}
                            runtime={effectiveRunMode === 'v2' ? 'v2' : 'v1'}
                            onJumpToLine={(line) => editorRef.current?.jumpToLine(line)}
                            onHighlightLines={(lines) => editorRef.current?.highlightLines?.(lines)}
                            onSyncCanvas={(cmds) => {
                              setGraphicsCommands(cmds);
                              setShowCanvas(true);
                            }}
                          />
                        )}
                        {bottomPanel === 'scratchpad' && (
                          <LiveScratchpadPanel
                            source={effectiveActiveSource}
                            onJumpToLine={(line) => editorRef.current?.jumpToLine(line)}
                          />
                        )}
                        {bottomPanel === 'canvas' && (
                          <div className="h-full overflow-auto p-2 bg-background/30">
                            <CanvasPanel
                              ref={canvasRef}
                              commands={graphicsCommands}
                              onClose={() => {
                                setShowCanvas(false);
                                setBottomPanel('terminal');
                              }}
                            />
                          </div>
                        )}
                        {bottomPanel === 'app' && (
                          <AppPreviewPanel
                            state={uiState}
                            invokeHandler={(id, args) => {
                              const cb = uiHandlersRef.current.get(id);
                              if (cb) {
                                try {
                                  cb.fn(args ?? []);
                                  if (uiStateRef.current) {
                                    setUiState({
                                      nodes: new Map(uiStateRef.current.nodes),
                                      rootId: uiStateRef.current.rootId,
                                      values: new Map(uiStateRef.current.values),
                                    });
                                  }
                                } catch (e) {
                                  toast.error(String(e));
                                }
                              }
                            }}
                            setValue={(k, v) => {
                              if (uiStateRef.current) uiStateRef.current.values.set(k, v);
                              setUiState((prev) => (prev ? { ...prev, values: new Map(prev.values).set(k, v) } : prev));
                            }}
                          />
                        )}
                        {bottomPanel === 'web' && <WebPreviewPanel state={webState} />}
                        {bottomPanel === 'problems' && (
                          <IdeProblems problems={problems} onJump={(line) => editorRef.current?.jumpToLine(line)} />
                        )}
                      </Suspense>
                    </div>
                  </ResizablePanel>
                )}
              </ResizablePanelGroup>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>

        {isMobile && !zenMode && (
          <IdeMobileBar
            sidePanel={sidePanel}
            onTogglePanel={(p) => setSidePanel((cur) => (cur === p ? null : p))}
            bottomOpen={showBottom}
            onToggleBottom={() => setShowBottom((b) => !b)}
            onSelectBottomPanel={(p) => {
              if (p === 'canvas') setShowCanvas(true);
              openBottomDockTab(p);
            }}
            runMode={runMode}
            onSetRunMode={setRunMode}
            onRun={() => {
              setShowBottom(true);
              void runCode();
            }}
          />
        )}

        <IdeStatusBar
          statusMsg={statusMsg}
          runMode={effectiveRunMode}
          runModeNote={runModeNote}
          onCycleRunMode={cycleRunMode}
          activeFile={activeFile}
          lines={currentLines}
          chars={currentChars}
          cursor={cursor}
          selection={selection}
          execTime={execTime}
          error={!!error}
          problemsCount={problems.length}
          onOpenProblems={() => openBottomDockTab('problems')}
          onOpenGoToLine={() => setShowGoToLine(true)}
          onOpenGitHubPush={() => setShowGitHubPush(true)}
          onToggleBottom={() => setShowBottom((b) => !b)}
          extra={
            <>
              {activeFile && (
                <FileInfoPopover
                  fileName={activeFile.name}
                  content={activeFile.content}
                  cloudId={cloudIds[activeFile.id] ?? activeFile.cloudId ?? null}
                  runtime={effectiveRunMode === 'cortex' ? 'cortex' : effectiveRunMode === 'v2' ? 'v2' : effectiveRunMode === 'vm' ? 'v1-vm' : 'v1'}
                  translatedSource={hasTranslation ? translatedSourceForActive : null}
                  recipeOps={activeFile.understood?.recipeOps}
                />
              )}
              <DialectSwitcher />
            </>
          }
        />

        <Suspense fallback={null}>
          {showCommandPalette && (
            <IdeCommandPalette
              files={files}
              onClose={() => setShowCommandPalette(false)}
              onSelectFile={(id) => {
                selectFile(id);
                setShowCommandPalette(false);
              }}
              onNewFile={() => {
                newFile();
                setShowCommandPalette(false);
              }}
              onRun={() => {
                void runCode();
                setShowCommandPalette(false);
              }}
              onRunWithoutUnderstanding={() => {
                void runCode({ noUnderstand: true });
                setShowCommandPalette(false);
              }}
              onReunderstand={() => {
                void reunderstandCurrentFile();
                setShowCommandPalette(false);
              }}
              onSetRunMode={(m) => {
                setRunMode(m);
                setShowCommandPalette(false);
              }}
              onTogglePanel={(panel) => {
                setSidePanel((p) => (p === panel ? null : panel));
                setShowCommandPalette(false);
              }}
              onSetBottomPanel={(panel) => {
                if (panel === 'canvas') setShowCanvas(true);
                openBottomDockTab(panel);
                setShowCommandPalette(false);
              }}
              onToggleBottom={() => {
                setShowBottom((b) => !b);
                setShowCommandPalette(false);
              }}
              onFormat={() => {
                formatCurrent();
                setShowCommandPalette(false);
              }}
              onGoToLine={() => {
                setShowGoToLine(true);
                setShowCommandPalette(false);
              }}
              onConvertAiView={() => {
                void convertAiView();
                setShowCommandPalette(false);
              }}
              onOpenWasi={() => {
                setShowWasiDialog(true);
                setShowCommandPalette(false);
              }}
              onOpenGitHub={() => {
                setShowGitHubPush(true);
                setShowCommandPalette(false);
              }}
              onToggleTheme={() => {
                setSettings((s) => ({ ...s, theme: s.theme === 'light' ? 'dark' : 'light' }));
                setShowCommandPalette(false);
              }}
              onToggleZen={() => {
                setZenMode((z) => !z);
                setShowCommandPalette(false);
              }}
              onResetStarters={() => {
                resetToDefaults();
                setShowCommandPalette(false);
              }}
            />
          )}

          <IdeGoToLine
            open={showGoToLine}
            totalLines={currentLines}
            onClose={() => setShowGoToLine(false)}
            onGo={(line) => editorRef.current?.jumpToLine(line)}
          />

          {showGitHubPush && (
            <GitHubPushDialog
              open={showGitHubPush}
              onOpenChange={setShowGitHubPush}
              files={files}
            />
          )}

          {showWasiDialog && (
            <WasiComponentDialog
              open={showWasiDialog}
              onOpenChange={setShowWasiDialog}
              source={effectiveActiveSource}
              fileName={activeFile?.name ?? 'module.sdev'}
            />
          )}
        </Suspense>

        <DesktopNativeButton getSource={() => effectiveActiveSource} />
      </div>
    </TooltipProvider>
  );
}
