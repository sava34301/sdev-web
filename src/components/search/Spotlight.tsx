import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, ArrowUpRight, BookOpen, Command, FileCode, Sparkles, History, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useSitePreferences } from '@/contexts/SitePreferencesContext';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { openAssistant, sendIdeCommand, type WorkspaceContext } from '@/lib/site-tools';
import { rankSearch, rememberSearch, type SearchScope, type SearchEntry } from '@/lib/spotlight-search';
import { SEARCH_ENTRIES } from './search-data';
import { SITE_LANGUAGES, type SiteLang } from '@/lib/site-i18n';
let recentSearches: string[] = [];
export default function Spotlight({ onClose, workspace }: { onClose: () => void; workspace: WorkspaceContext }) {
  const { pathname } = useLocation(); const navigate = useNavigate(); const { toggleTheme, setLang } = useSitePreferences();
  const [query,setQuery] = useState(''); const [scope,setScope] = useState<SearchScope>('All'); const [selected,setSelected] = useState(0);
  const input = useRef<HTMLInputElement>(null); const onEditor = pathname === '/ide';
  const scopes: SearchScope[] = ['All','Pages & Actions','Docs','Examples & Community', ...(onEditor ? ['Workspace' as const] : [])];
  const normalized = query.trim().replace(/[%_,()]/g, ' ').slice(0,100).trim();
  const community = useQuery({ queryKey:['spotlight-community',normalized], enabled: normalized.length >= 2 && (scope === 'All' || scope === 'Examples & Community'), staleTime:60_000,
    queryFn: async () => {
      const [programs,dialects] = await Promise.all([
        supabase.from('gists').select('id,title,slug,description').ilike('title',`%${normalized}%`).order('id').limit(12),
        supabase.from('dialects').select('id,name,description,share_code').eq('visibility','public').ilike('name',`%${normalized}%`).order('id').limit(12),
      ]);
      if (programs.error || dialects.error) throw new Error('Community results are unavailable.');
      return [...(programs.data ?? []).map(p => ({ id:p.id,title:p.title,description:p.description ?? 'Community program',href:`/g/${p.slug}`,scope:'Examples & Community' as const })), ...(dialects.data ?? []).map(d => ({ id:d.id,title:d.name,description:d.description ?? 'Community dialect',href:`/explore?q=${encodeURIComponent(d.name)}`,scope:'Examples & Community' as const }))];
    } });
  const entries = useMemo(() => [...SEARCH_ENTRIES, ...SITE_LANGUAGES.map(lang=>({id:`lang:${lang.code}`,title:`Website language: ${lang.englishName}`,description:lang.nativeName,action:`lang:${lang.code}`,scope:'Pages & Actions' as const})),...(community.data ?? []), ...(onEditor ? [
    {id:'workspace-file',title:workspace.fileName ?? 'Active file',description:'Return to the current program',action:'ide:focus',scope:'Workspace' as const},
    ...[['run','Run active program'],['commands','Editor command palette'],['examples','Browse templates'],['problems','Show problems'],['format','Format active file'],['assistant','Explain current program']].map(([action,title]) => ({ id:`workspace:${action}`,title,description:'Current editor workspace',action:`ide:${action}`,scope:'Workspace' as const })),
  ] : [])], [community.data,onEditor,workspace.fileName]);
  const ranked = rankSearch(entries,query,scope);
  const scenario = onEditor ? 'Workspace' : pathname.startsWith('/docs') ? 'Docs' : pathname === '/explore' ? 'Examples & Community' : 'Pages & Actions';
  const results = (!query && scope === 'All' ? [...ranked.filter(e=>e.scope===scenario),...ranked.filter(e=>e.scope!==scenario)] : ranked).slice(0,35);
  useEffect(() => {setSelected(0);}, [query,scope]);
  useEffect(() => {document.getElementById(`spotlight-result-${selected}`)?.scrollIntoView({block:'nearest'});}, [selected]);
  const activate = async (entry: SearchEntry) => {
    recentSearches = rememberSearch(recentSearches,query);
    onClose();
    if (entry.code && onEditor) { window.dispatchEvent(new CustomEvent('sdev:ide-import',{detail:{code:entry.code,name:entry.title}})); }
    else if (entry.code) { sessionStorage.setItem('sdev:imported_code',entry.code); sessionStorage.setItem('sdev:imported_name',entry.title); navigate('/ide'); }
    else if (entry.href) navigate(entry.href);
    else if (entry.action === 'theme') toggleTheme();
    else if (entry.action?.startsWith('lang:')) setLang(entry.action.slice(5) as SiteLang);
    else if (entry.action === 'install') { try { await navigator.clipboard.writeText('npm i -g sdev-lang'); toast.success('Install command copied'); } catch { toast.error('Could not copy. Command: npm i -g sdev-lang'); } }
    else if (entry.action === 'assistant' || entry.action === 'ide:assistant') openAssistant(query || 'Help me understand this program');
    else if (entry.action?.startsWith('ide:')) sendIdeCommand(entry.action.slice(4));
  };
  return <Dialog open onOpenChange={value => !value && onClose()}><DialogContent className="top-[12vh] translate-y-0 max-w-[680px] gap-0 overflow-hidden rounded-2xl border-border p-0 shadow-2xl sm:rounded-2xl" onOpenAutoFocus={e => {e.preventDefault();input.current?.focus();}}>
    <DialogTitle className="sr-only">Spotlight search</DialogTitle><DialogDescription className="sr-only">Find pages, guides, community programs and contextual actions.</DialogDescription>
    <div className="flex items-center gap-3 border-b border-border px-5 py-5 pr-12"><Search className="h-5 w-5 text-primary" /><input ref={input} aria-label="Spotlight search" placeholder={onEditor ? 'Find anything. Or do something.' : 'Search sdev. Find your next idea.'} value={query} onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted-foreground/70" role="combobox" aria-expanded aria-controls="spotlight-results" aria-activedescendant={results[selected] ? `spotlight-result-${selected}` : undefined} onKeyDown={e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {e.preventDefault();setSelected(n => results.length ? (n + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length : 0);}
      if (e.key === 'Enter' && results[selected]) {e.preventDefault(); void activate(results[selected]);}
      if (e.key === 'Tab' && !e.shiftKey) {e.preventDefault();setScope(scopes[(scopes.indexOf(scope)+1)%scopes.length]);}
    }} /></div>
    <div className="flex gap-1 overflow-x-auto border-b border-border px-4 py-3" aria-label="Search scopes">{scopes.map(s => <button key={s} onClick={() => setScope(s)} aria-pressed={s === scope} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${s === scope ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted'}`}>{s}</button>)}</div>
    <div className="max-h-[45vh] overflow-y-auto p-2" id="spotlight-results" role="listbox" aria-label="Search results">
      {!query && <div className="px-3 pb-2 pt-3 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{pathname.startsWith('/docs') ? 'Keep learning' : onEditor ? 'Your workspace, one shortcut away' : 'Explore · learn · make'}</div>}
      {!query && recentSearches.length > 0 && <div className="flex flex-wrap gap-2 px-3 pb-3">{recentSearches.map(q => <button key={q} onClick={() => setQuery(q)} className="flex items-center gap-1 rounded-full border px-2 py-1 text-xs text-muted-foreground"><History className="h-3 w-3" />{q}</button>)}</div>}
      {results.map((entry,i) => <button key={entry.id} id={`spotlight-result-${i}`} role="option" aria-selected={selected === i} onMouseMove={() => setSelected(i)} onClick={() => void activate(entry)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors ${selected === i ? 'bg-primary/10' : 'hover:bg-muted'}`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-primary">{entry.scope === 'Docs' ? <BookOpen className="h-4 w-4" /> : entry.code ? <FileCode className="h-4 w-4" /> : <Command className="h-4 w-4" />}</span>
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{entry.title}</span><span className="block truncate text-xs text-muted-foreground">{entry.description}</span></span><ArrowUpRight className="h-4 w-4 text-muted-foreground" />
      </button>)}
      {!results.length && <p className="p-6 text-center text-sm text-muted-foreground">No matches. Try a topic, page, or action — or ask the assistant below.</p>}
      {community.isFetching && <p className="flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Searching community…</p>}
      {community.isError && <p className="px-4 py-2 text-xs text-muted-foreground">Community search is unavailable. Local pages and examples still work.</p>}
    </div>
    <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-5 py-3"><span className="hidden text-[11px] text-muted-foreground sm:block">↑ ↓ navigate · ↵ open · Tab scopes · Esc close</span><button onClick={() => { onClose(); openAssistant(query); }} className="flex items-center gap-2 text-xs font-medium text-primary"><Sparkles className="h-3.5 w-3.5" />{query ? `Ask AI about “${query.slice(0,30)}”` : 'Ask the assistant'}</button></div>
  </DialogContent></Dialog>;
}
