import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { BookOpen, Sparkles, Play, FilePlus2, ExternalLink, Wand2 } from 'lucide-react';
import { EXAMPLES, EXAMPLE_CATEGORIES, type ExampleEntry } from '@/components/ExampleCode';
import { LanguageReference } from '@/components/LanguageReference';

interface IdeExamplesPanelProps {
  onOpenExampleAsFile: (name: string, code: string, autoRun?: boolean) => void;
  onInsertSnippet: (code: string) => void;
  onOpenSample: (sampleFile: string) => void;
}

const SAMPLE_FILES = [
  { file: 'cortex-tour.sdev', label: 'cortex-tour.sdev', desc: 'Typed, effect-checked sdev Cortex audit suite' },
  { file: 'welcome.v2.sdev', label: 'welcome.v2.sdev', desc: 'Self-hosted Prism v2 tour (kinds, loops & functions)' },
  { file: 'paper-studio.sdev', label: 'paper-studio.sdev', desc: 'Pure-v2 Paper & Ink web showcase in WASM' },
  { file: 'todo.ai.sdev', label: 'todo.ai.sdev', desc: 'Compact sdev:ai (!#ai) release sprint board' },
  { file: 'quiz.ai.sdev', label: 'quiz.ai.sdev', desc: 'Compact sdev:ai (!#ai) interactive quiz' },
];

export function IdeExamplesPanel({
  onOpenExampleAsFile,
  onInsertSnippet,
  onOpenSample,
}: IdeExamplesPanelProps) {
  const [tab, setTab] = useState<'examples' | 'reference'>('examples');
  const [params,setParams] = useSearchParams();
  const category = params.get('templateCategory') ?? 'all';
  const query = params.get('templateSearch') ?? '';
  const changeParam = (key:string,value:string)=>setParams(previous=>{const next=new URLSearchParams(previous);value?next.set(key,value):next.delete(key);return next;},{replace:true});
  const setCategory=(value:string)=>changeParam('templateCategory',value);
  const filtered: ExampleEntry[] = EXAMPLES.filter(e=>(category==='all'||e.category===category)&&`${e.name} ${e.description} ${e.fileName}`.toLowerCase().includes(query.toLowerCase()));


  return (
    <div className="flex flex-col h-full bg-background/40 text-foreground text-xs select-none overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 h-9 border-b border-border/40 bg-muted/15 shrink-0">
        <div className="flex items-center gap-2">
          <BookOpen className="w-3.5 h-3.5 text-primary" />
          <span className="text-[11px] font-mono uppercase tracking-[0.12em] text-muted-foreground font-semibold">
            Examples &amp; Guide
          </span>
        </div>
        <a
          href="/docs"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[10px] font-mono text-muted-foreground hover:text-foreground"
        >
          Full Docs <ExternalLink className="w-2.5 h-2.5" />
        </a>
      </div>

      {/* Sub-tabs */}
      <div className="grid grid-cols-2 gap-1 p-1.5 border-b border-border/30 bg-muted/10 shrink-0">
        <button
          type="button"
          onClick={() => setTab('examples')}
          className={`flex items-center justify-center gap-1.5 py-1 rounded text-xs font-mono transition-colors ${
            tab === 'examples'
              ? 'bg-primary text-primary-foreground font-semibold'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
          }`}
        >
          <Sparkles className="w-3 h-3" /> Examples ({EXAMPLES.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('reference')}
          className={`flex items-center justify-center gap-1.5 py-1 rounded text-xs font-mono transition-colors ${
            tab === 'reference'
              ? 'bg-primary text-primary-foreground font-semibold'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
          }`}
        >
          <BookOpen className="w-3 h-3" /> Cheat Sheet
        </button>
      </div>

      {tab === 'examples' ? (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          <label className="flex items-center gap-2 rounded-md border border-border bg-card px-2 py-2"><Search className="h-3 w-3 text-muted-foreground"/><input aria-label="Search templates" value={query} onChange={e=>changeParam('templateSearch',e.target.value)} placeholder="Find a starter program…" className="min-w-0 w-full bg-transparent text-xs outline-none"/></label>
          {/* Category Pills */}
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setCategory('all')}
              className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                category === 'all'
                  ? 'bg-primary/15 text-primary border-primary/40 font-semibold'
                  : 'bg-background/50 text-muted-foreground border-border/40 hover:text-foreground'
              }`}
            >
              All
            </button>
            {EXAMPLE_CATEGORIES.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setCategory(c.key)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                  category === c.key
                    ? 'bg-primary/15 text-primary border-primary/40 font-semibold'
                    : 'bg-background/50 text-muted-foreground border-border/40 hover:text-foreground'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* Example Cards */}
          <div className="space-y-1.5">
            {!filtered.length && <p className="py-3 text-xs text-muted-foreground">No templates match. Try another term or category.</p>}
            {filtered.map((ex) => {
              const Icon = ex.icon;
              return (
                <div
                  key={ex.fileName}
                  className="rounded-md border border-border/50 bg-card/60 hover:border-primary/40 p-2.5 space-y-2 transition-colors"
                >
                  <div className="flex items-start gap-2">
                    <Icon className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono font-semibold text-xs text-foreground truncate">{ex.name}</div>
                      <div className="text-[11px] text-muted-foreground leading-snug">{ex.description}</div>
                    </div>
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                      {ex.category}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenExampleAsFile(ex.fileName, ex.code, true)}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded bg-[hsl(var(--lime))] text-[hsl(var(--ink))] font-mono font-semibold text-[10px] hover:opacity-90 transition-opacity"
                    >
                      <Play className="w-2.5 h-2.5 fill-current" /> Open &amp; Run
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenExampleAsFile(ex.fileName, ex.code, false)}
                      className="inline-flex items-center justify-center gap-1 py-1 px-2 rounded border border-border/60 bg-background/60 hover:bg-muted font-mono text-[10px] text-foreground transition-colors"
                    >
                      <FilePlus2 className="w-3 h-3" /> Open Tab
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Hosted /samples/* Programs */}
          <div className="pt-2 border-t border-border/40 space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Wand2 className="w-3 h-3 text-primary" /> Bundled Sample Programs
            </div>
            {SAMPLE_FILES.filter(s=>`${s.label} ${s.desc}`.toLowerCase().includes(query.toLowerCase())).map((s) => (
              <button
                key={s.file}
                type="button"
                onClick={() => onOpenSample(s.file)}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded border border-border/40 bg-background/50 hover:border-primary/40 text-left transition-colors"
              >
                <div>
                  <div className="font-mono text-xs text-foreground">{s.label}</div>
                  <div className="text-[10px] text-muted-foreground">{s.desc}</div>
                </div>
                <FilePlus2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2.5">
          <LanguageReference onInsertSnippet={onInsertSnippet} />
        </div>
      )}
    </div>
  );
}
