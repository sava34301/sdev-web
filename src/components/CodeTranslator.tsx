import { useState, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Loader2, Upload, Wand2, Copy, Check, Zap, FlaskConical, FilePlus2, ArrowDownToLine } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useClipboard } from '@/hooks/useClipboard';
import { executeAsync } from '@/lang';
import { understandAsync } from '@/lang/agent';
import { brainSettings } from '@/lang/agent/brain';

const LANGUAGES = [
  { value: 'python', label: 'Python', extensions: ['.py'] },
  { value: 'javascript', label: 'JavaScript', extensions: ['.js', '.mjs'] },
  { value: 'typescript', label: 'TypeScript', extensions: ['.ts', '.tsx'] },
  { value: 'html-css-js', label: 'HTML/CSS/JS', extensions: ['.html', '.htm'] },
  { value: 'java', label: 'Java', extensions: ['.java'] },
  { value: 'csharp', label: 'C#', extensions: ['.cs'] },
  { value: 'cpp', label: 'C++', extensions: ['.cpp', '.cc', '.cxx'] },
  { value: 'c', label: 'C', extensions: ['.c', '.h'] },
  { value: 'go', label: 'Go', extensions: ['.go'] },
  { value: 'rust', label: 'Rust', extensions: ['.rs'] },
  { value: 'ruby', label: 'Ruby', extensions: ['.rb'] },
  { value: 'php', label: 'PHP', extensions: ['.php'] },
  { value: 'swift', label: 'Swift', extensions: ['.swift'] },
  { value: 'kotlin', label: 'Kotlin', extensions: ['.kt', '.kts'] },
  { value: 'lua', label: 'Lua', extensions: ['.lua'] },
];

const SAMPLES: Record<string, { lang: string; code: string }> = {
  Python: {
    lang: 'python',
    code: `def greet(name):\n    return "Hello, " + name + "!"\n\nnums = [1, 2, 3, 4, 5]\ntotal = 0\nfor n in nums:\n    total = total + n\n\nprint(greet("sdev"))\nprint("Sum:", total)`,
  },
  JavaScript: {
    lang: 'javascript',
    code: `function square(x) {\n  return x * x;\n}\n\nlet i = 1;\nwhile (i <= 5) {\n  console.log("sq:", square(i));\n  i = i + 1;\n}`,
  },
  HTML: {
    lang: 'html-css-js',
    code: `<h1>Welcome to My Site</h1>\n<p>Translated straight into the sdev Web DSL.</p>\n<button onclick="alert('Clicked!')">Say Hello</button>`,
  },
};

/** Offline deterministic polyglot-to-sdev converter when no remote AI server is configured/reachable. */
async function localPolyglotTranslate(code: string, lang: string): Promise<string> {
  if (lang === 'html-css-js' || lang === 'html') {
    const titleMatch = code.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = (titleMatch?.[1] ?? 'Translated Web App').trim().replace(/"/g, '\\"');
    const styleBlocks = [...code.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1].trim()).filter(Boolean);
    const scriptBlocks = [...code.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim()).filter(Boolean);
    let body = code
      .replace(/<!DOCTYPE[^>]*>/gi, '')
      .replace(/<head[\s\S]*?<\/head>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<\/?(html|body)[^>]*>/gi, '')
      .trim();
    if (!body) body = '<h1>Hello from sdev</h1>';
    const lines: string[] = [
      `page("${title}", { theme: "sdev-dark" })`,
    ];
    for (const css of styleBlocks) {
      lines.push(`  raw_css(${JSON.stringify(css)})`);
    }
    lines.push(`  raw_html(${JSON.stringify(body)})`);
    for (const js of scriptBlocks) {
      lines.push(`  raw_js(${JSON.stringify(js)})`);
    }
    lines.push('endpage()');
    return lines.join('\n');
  }

  // Structural normalization for Python / JS / TS / C-family -> understander
  const rawLines = code.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  const indentStack: number[] = [0];
  const isPythonLike = lang === 'python' || lang === 'ruby' || lang === 'lua';

  for (let idx = 0; idx < rawLines.length; idx++) {
    const raw = rawLines[idx];
    const trimmed = raw.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }

    if (isPythonLike) {
      const indent = raw.length - raw.trimStart().length;
      const isElse = /^(else\s*:|elif\s+|elsif\s+)/.test(trimmed);
      while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
        indentStack.pop();
        if (!isElse || indent < indentStack[indentStack.length - 1]) {
          out.push(' '.repeat(indentStack[indentStack.length - 1]) + ';;');
        }
      }
      if (isElse && indent === indentStack[indentStack.length - 1]) {
        // handled inline below
      }
    }

    let line = trimmed
      .replace(/;+\s*$/, '')
      .replace(/\bconsole\.log\s*\(/g, 'speak(')
      .replace(/\bSystem\.out\.println\s*\(/g, 'speak(')
      .replace(/\bConsole\.WriteLine\s*\(/g, 'speak(')
      .replace(/\bfmt\.Println\s*\(/g, 'speak(')
      .replace(/\bprintln!\s*\(/g, 'speak(')
      .replace(/\bprintf\s*\(/g, 'speak(')
      .replace(/\bprint\s*\(/g, 'speak(')
      .replace(/\bputs\s+/g, 'speak ')
      .replace(/===/g, ' equals ')
      .replace(/!==/g, ' differs ')
      .replace(/==/g, ' equals ')
      .replace(/!=/g, ' differs ')
      .replace(/&&/g, ' also ')
      .replace(/\|\|/g, ' either ')
      .replace(/\bTrue\b|\btrue\b/g, 'yep')
      .replace(/\bFalse\b|\bfalse\b/g, 'nope')
      .replace(/\bNone\b|\bnull\b|\bnil\b|\bnullptr\b/g, 'void')
      .replace(/\.length\b/g, '');

    if (isPythonLike && line.startsWith('#')) {
      line = '// ' + line.slice(1).trim();
    }

    // Python block openers
    let pyOpened = false;
    if (isPythonLike) {
      let m: RegExpMatchArray | null;
      if ((m = line.match(/^def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:$/))) {
        line = `conjure ${m[1]}(${m[2]}) ::`;
        pyOpened = true;
      } else if ((m = line.match(/^elif\s+(.+):$/))) {
        line = `;; otherwise ponder ${m[1]} ::`;
        pyOpened = true;
      } else if (/^else\s*:$/.test(line)) {
        line = `;; otherwise ::`;
        pyOpened = true;
      } else if ((m = line.match(/^if\s+(.+):$/))) {
        line = `ponder ${m[1]} ::`;
        pyOpened = true;
      } else if ((m = line.match(/^while\s+(.+):$/))) {
        line = `cycle ${m[1]} ::`;
        pyOpened = true;
      } else if ((m = line.match(/^for\s+([A-Za-z_]\w*)\s+in\s+(.+):$/))) {
        line = `iterate ${m[1]} through ${m[2]} ::`;
        pyOpened = true;
      }
      if (pyOpened && !line.startsWith(';;')) {
        const curIndent = raw.length - raw.trimStart().length;
        indentStack.push(curIndent + 2);
      }
    } else {
      // Brace-based languages
      line = line
        .replace(/^(?:export\s+)?(?:async\s+)?(?:function|fn|func)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)(?:\s*[^{]*)\{\s*$/, 'conjure $1($2) ::')
        .replace(/^\}\s*else\s+if\s*\((.+)\)\s*\{\s*$/, ';; otherwise ponder $1 ::')
        .replace(/^\}\s*else\s*\{\s*$/, ';; otherwise ::')
        .replace(/^if\s*\((.+)\)\s*\{\s*$/, 'ponder $1 ::')
        .replace(/^if\s+([^{]+)\{\s*$/, 'ponder $1 ::')
        .replace(/^while\s*\((.+)\)\s*\{\s*$/, 'cycle $1 ::')
        .replace(/^for\s*\(\s*(?:let|var|int|auto)?\s*([A-Za-z_]\w*)\s+of\s+(.+)\)\s*\{\s*$/, 'iterate $1 through $2 ::')
        .replace(/^\}\s*$/, ';;');
    }

    // Variable declarations & returns
    line = line
      .replace(/^(?:const|let|var|auto|int|float|double|string|String)\s+([A-Za-z_]\w*)(?:\s*:[^=]+)?\s*=\s*(.+)$/, 'forge $1 be $2')
      .replace(/^([A-Za-z_]\w*)\s*:=\s*(.+)$/, 'forge $1 be $2')
      .replace(/^return\s+(.+)$/, 'yield $1')
      .replace(/^return$/, 'yield void');

    // Plain assignment `x = expr` -> `forge x be expr` on first sight or `x be expr`
    const assignMatch = line.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
    if (assignMatch) {
      const varName = assignMatch[1];
      const alreadyDeclared = out.some((prev) => new RegExp(`\\bforge\\s+${varName}\\b|\\bconjure\\s+\\w+\\([^)]*\\b${varName}\\b`).test(prev));
      line = alreadyDeclared ? `${varName} be ${assignMatch[2]}` : `forge ${varName} be ${assignMatch[2]}`;
    }

    const indentPrefix = ' '.repeat(Math.max(0, (indentStack.length - 1) * 2));
    out.push((isPythonLike ? indentPrefix : '') + line);
  }

  while (indentStack.length > 1) {
    indentStack.pop();
    out.push(' '.repeat((indentStack.length - 1) * 2) + ';;');
  }

  const draft = out.join('\n');
  try {
    const understood = await understandAsync(draft);
    if (understood?.source) return understood.source;
  } catch {
    // keep draft
  }
  return draft;
}

export interface CodeTranslatorProps {
  onTranslated?: (code: string) => void;
  onOpenAsNewFile?: (code: string, suggestedName: string) => void;
  compact?: boolean;
}

export function CodeTranslator({ onTranslated, onOpenAsNewFile, compact = false }: CodeTranslatorProps) {
  const [sourceLanguage, setSourceLanguage] = useState('python');
  const [inputCode, setInputCode] = useState('');
  const [outputCode, setOutputCode] = useState('');
  const [engineUsed, setEngineUsed] = useState<string>('');
  const [isTranslating, setIsTranslating] = useState(false);
  const { copied, copy } = useClipboard({ timeoutMs: 2000 });
  const [inputMethod, setInputMethod] = useState<'paste' | 'upload'>('paste');
  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'passed' | 'failed'>('idle');

  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const extension = '.' + file.name.split('.').pop()?.toLowerCase();
    const detectedLang = LANGUAGES.find((lang) => lang.extensions.includes(extension));
    if (detectedLang) setSourceLanguage(detectedLang.value);

    const reader = new FileReader();
    reader.onload = (event) => {
      setInputCode((event.target?.result as string) ?? '');
      setInputMethod('paste');
    };
    reader.readAsText(file);
  }, []);

  const translateViaRemoteOrLocal = useCallback(async (code: string, lang: string): Promise<{ code: string; via: string }> => {
    // 1. Try user-configured local LLM server (Ollama / LM Studio) if configured
    const bs = brainSettings();
    if (bs.customLocal && bs.localUrl) {
      try {
        const endpoint = bs.localUrl.replace(/\/+$/, '') + '/v1/chat/completions';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: bs.localModel || 'default',
            temperature: 0.1,
            messages: [
              {
                role: 'system',
                content: 'Translate the user code into canonical sdev (forge x be val, conjure fn(a) :: yield a ;;, ponder cond :: ... ;;, cycle cond :: ... ;;, iterate item through list :: ... ;;, speak(...)). Return ONLY valid sdev code with no markdown fences.',
              },
              { role: 'user', content: `Source language: ${lang}\n\n${code}` },
            ],
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const text = json.choices?.[0]?.message?.content?.replace(/^```[a-z]*\n?|```$/gim, '').trim();
          if (text) return { code: text, via: 'Local LLM' };
        }
      } catch {
        // continue to cloud / offline engine
      }
    }

    // 2. Try Supabase edge function if online AI is enabled or available
    if (bs.allowOnline) {
      try {
        const { data, error } = await supabase.functions.invoke('translate-code', {
          body: { code, sourceLanguage: lang },
        });
        if (!error && data?.translatedCode) {
          return { code: String(data.translatedCode), via: 'Cloud AI' };
        }
      } catch {
        // continue to offline transpiler
      }
    }

    // 3. Built-in zero-dependency offline polyglot transpiler + sdev understander
    const localCode = await localPolyglotTranslate(code, lang);
    return { code: localCode, via: 'Built-in Transpiler' };
  }, []);

  const handleTranslate = useCallback(async () => {
    if (!inputCode.trim()) {
      toast.error('Paste or upload code to translate first.');
      return;
    }

    setIsTranslating(true);
    setOutputCode('');
    setTestStatus('idle');

    try {
      const { code: initial, via } = await translateViaRemoteOrLocal(inputCode, sourceLanguage);
      let translated = initial;
      setEngineUsed(via);
      setOutputCode(translated);

      setTestStatus('testing');
      const result = await executeAsync(translated);
      if (result.success) {
        setTestStatus('passed');
        toast.success(`Translated & verified (${via})`);
      } else {
        // Try structural understander pass once more
        const retried = await understandAsync(translated).catch(() => null);
        if (retried?.source && retried.source !== translated) {
          const secondCheck = await executeAsync(retried.source);
          if (secondCheck.success) {
            translated = retried.source;
            setOutputCode(translated);
            setTestStatus('passed');
            toast.success(`Translated & verified (${via})`);
            return;
          }
        }
        setTestStatus('failed');
        toast.info('Translated draft ready — review minor syntax details.');
      }
    } catch (error) {
      setTestStatus('idle');
      toast.error(error instanceof Error ? error.message : 'Translation failed');
    } finally {
      setIsTranslating(false);
    }
  }, [inputCode, sourceLanguage, translateViaRemoteOrLocal]);

  const handleUseInEditor = useCallback(() => {
    if (outputCode && onTranslated) {
      onTranslated(outputCode);
      toast.success('Replaced active editor buffer');
    }
  }, [outputCode, onTranslated]);

  const handleNewFile = useCallback(() => {
    if (outputCode && onOpenAsNewFile) {
      onOpenAsNewFile(outputCode, `translated-${sourceLanguage}.sdev`);
    }
  }, [outputCode, onOpenAsNewFile, sourceLanguage]);

  return (
    <div className={compact ? 'flex flex-col h-full bg-background/40 text-xs overflow-y-auto' : 'rounded-xl border border-border bg-card overflow-hidden'}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-muted/20 border-b border-border/50 shrink-0">
        <div className="flex items-center gap-2">
          <Wand2 className="w-3.5 h-3.5 text-primary" />
          <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Polyglot → sdev</span>
        </div>
        <Select value={sourceLanguage} onValueChange={setSourceLanguage}>
          <SelectTrigger className="w-[128px] h-7 text-xs font-mono border-border/60 bg-background">
            <SelectValue placeholder="Language" />
          </SelectTrigger>
          <SelectContent>
            {LANGUAGES.map((lang) => (
              <SelectItem key={lang.value} value={lang.value} className="text-xs font-mono">
                {lang.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="p-3 space-y-3">
        {/* Quick Sample Pills */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Try:</span>
          {Object.entries(SAMPLES).map(([label, sample]) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setSourceLanguage(sample.lang);
                setInputCode(sample.code);
                setInputMethod('paste');
              }}
              className="px-2 py-0.5 rounded border border-border/60 bg-background/60 hover:border-primary/50 text-[10px] font-mono text-muted-foreground hover:text-foreground transition-colors"
            >
              {label}
            </button>
          ))}
        </div>

        <Tabs value={inputMethod} onValueChange={(v) => setInputMethod(v as 'paste' | 'upload')}>
          <TabsList className="grid w-full grid-cols-2 h-8 bg-muted/30">
            <TabsTrigger value="paste" className="text-xs font-mono">Paste Source</TabsTrigger>
            <TabsTrigger value="upload" className="text-xs font-mono">Upload File</TabsTrigger>
          </TabsList>

          <TabsContent value="paste" className="mt-2">
            <textarea
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              placeholder={
                sourceLanguage === 'html-css-js'
                  ? '<!-- Paste HTML/CSS/JS markup here -->'
                  : `// Paste ${LANGUAGES.find((l) => l.value === sourceLanguage)?.label || 'source'} code here...`
              }
              className="w-full h-36 p-2.5 font-mono text-xs bg-background border border-border/60 rounded-md resize-y focus:outline-none focus:border-primary text-foreground placeholder:text-muted-foreground/50"
              spellCheck={false}
            />
          </TabsContent>

          <TabsContent value="upload" className="mt-2">
            <label className="flex flex-col items-center justify-center w-full h-32 border border-dashed border-border rounded-md cursor-pointer hover:border-primary/60 transition-colors bg-background/40">
              <Upload className="w-6 h-6 text-muted-foreground mb-1.5" />
              <span className="text-xs text-muted-foreground">Select source file</span>
              <span className="text-[10px] text-muted-foreground/60 mt-0.5 font-mono">.py .js .ts .html .java .go .rs</span>
              <input
                type="file"
                className="hidden"
                accept={LANGUAGES.flatMap((l) => l.extensions).join(',')}
                onChange={handleFileUpload}
              />
            </label>
          </TabsContent>
        </Tabs>

        <Button
          onClick={handleTranslate}
          disabled={isTranslating || !inputCode.trim()}
          size="sm"
          className="w-full h-8 gap-1.5 font-mono text-xs bg-primary text-primary-foreground hover:bg-primary/90"
        >
          {isTranslating ? (
            <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Translating…</>
          ) : (
            <><Zap className="w-3.5 h-3.5" /> Translate to sdev</>
          )}
        </Button>

        {outputCode && (
          <div className="space-y-2 pt-1 border-t border-border/40">
            <div className="flex items-center justify-between flex-wrap gap-1">
              <span className="text-[11px] font-mono text-foreground flex items-center gap-1.5">
                output.sdev
                {engineUsed && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                    {engineUsed}
                  </span>
                )}
                {testStatus === 'passed' && (
                  <span className="flex items-center gap-1 text-primary text-[10px]">
                    <FlaskConical className="w-3 h-3" /> Verified
                  </span>
                )}
                {testStatus === 'failed' && (
                  <span className="flex items-center gap-1 text-muted-foreground text-[10px]">
                    <FlaskConical className="w-3 h-3" /> Draft
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => copy(outputCode)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border/50 text-[10px] font-mono text-muted-foreground hover:text-foreground"
              >
                {copied ? <Check className="w-3 h-3 text-primary" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <pre className="w-full max-h-52 p-2.5 font-mono text-[11px] bg-background border border-border/60 rounded-md overflow-auto text-foreground whitespace-pre-wrap select-text">
              {outputCode}
            </pre>

            <div className="grid grid-cols-2 gap-1.5">
              {onOpenAsNewFile && (
                <Button variant="default" size="sm" onClick={handleNewFile} className="h-7 text-[11px] gap-1 font-mono">
                  <FilePlus2 className="w-3 h-3" /> Open as New Tab
                </Button>
              )}
              {onTranslated && (
                <Button variant="outline" size="sm" onClick={handleUseInEditor} className="h-7 text-[11px] gap-1 font-mono">
                  <ArrowDownToLine className="w-3 h-3" /> Replace Active
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
