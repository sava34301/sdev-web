import { createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuthContext } from '@/contexts/AuthContext';
import { Search, Sparkles } from 'lucide-react';
import { ASSISTANT_EVENT, SPOTLIGHT_EVENT, IDE_CONTEXT_EVENT, openAssistant, openSpotlight, type WorkspaceContext } from '@/lib/site-tools';
const Spotlight = lazy(() => import('../search/Spotlight'));
const Assistant = lazy(() => import('../SdevChatbot').then(m => ({ default: m.SdevChatbot })));
const LearningContext = createContext<{ bookmarks: string[]; toggleBookmark: (id: string) => void }>({ bookmarks: [], toggleBookmark: () => {} });
export const useLearningBookmarks = () => useContext(LearningContext);
export function SiteToolsProvider({ children }: { children: ReactNode }) {
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const {user}=useAuthContext();
  useEffect(()=>setBookmarks([]),[user?.id]);
  return <LearningContext.Provider value={{ bookmarks, toggleBookmark: id => setBookmarks(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]) }}>{children}</LearningContext.Provider>;
}
export function SiteTools() {
  const { pathname } = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantLoaded, setAssistantLoaded] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [context, setContext] = useState<WorkspaceContext>({});
  useEffect(() => {
    const search = () => { setAssistantOpen(false); setSearchOpen(true); };
    const assistant = (e: Event) => { setPrompt((e as CustomEvent<string>).detail || ''); setSearchOpen(false); setAssistantLoaded(true); setAssistantOpen(true); };
    const workspace = (e: Event) => setContext((e as CustomEvent<WorkspaceContext>).detail ?? {});
    const keys = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); search(); } };
    window.addEventListener(SPOTLIGHT_EVENT, search); window.addEventListener(ASSISTANT_EVENT, assistant); window.addEventListener(IDE_CONTEXT_EVENT, workspace); window.addEventListener('keydown', keys);
    window.dispatchEvent(new Event('sdev:ide-context-request'));
    return () => { window.removeEventListener(SPOTLIGHT_EVENT, search); window.removeEventListener(ASSISTANT_EVENT, assistant); window.removeEventListener(IDE_CONTEXT_EVENT, workspace); window.removeEventListener('keydown', keys); };
  }, []);
  return <>
    {!assistantOpen && !searchOpen && <div className={`fixed right-4 z-40 flex items-center gap-1 rounded-full border border-border bg-background/95 p-1.5 shadow-lg backdrop-blur-xl ${pathname === '/ide' ? 'bottom-3' : 'bottom-5'}`}>
      <button onClick={openSpotlight} aria-label="Open Spotlight search" className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"><Search className="h-4 w-4" /></button>
      <button onClick={() => openAssistant()} aria-label="Open sdev assistant" className="inline-flex h-10 items-center gap-2 rounded-full bg-foreground px-4 text-sm font-medium text-background"><Sparkles className="h-4 w-4" /><span className="hidden sm:inline">Ask sdev</span></button>
    </div>}
    <Suspense fallback={null}>
      {searchOpen && <Spotlight onClose={() => setSearchOpen(false)} workspace={pathname === '/ide' ? context : {}} />}
      {assistantLoaded && <Assistant open={assistantOpen} onOpenChange={setAssistantOpen} initialPrompt={prompt} workspace={pathname === '/ide' ? context : {}} />}
    </Suspense>
  </>;
}
