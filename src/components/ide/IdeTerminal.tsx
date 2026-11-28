import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Trash2, Clock, ChevronRight, TerminalSquare, Copy, Check,
} from 'lucide-react';
import { useClipboard } from '@/hooks/useClipboard';
import type { Interpreter } from '@/lang/runtime/interpreter';

interface Props {
  lines: string[];
  error?: string;
  execTime?: number | null;
  activeCode?: string;
  activeFileName?: string;
  onClear: () => void;
}

interface ReplLine {
  kind: 'in' | 'out' | 'val' | 'err' | 'sys';
  text: string;
}

export function IdeTerminal({ lines, error, execTime, activeCode, activeFileName, onClear }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { copied, copy } = useClipboard({ timeoutMs: 1500 });

  const [repl, setRepl] = useState<ReplLine[]>([
    { kind: 'sys', text: 'Interactive sdev REPL — type any expression, `:load` active file, `:vars`, or `:help`' },
  ]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState<number>(-1);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const interpRef = useRef<Interpreter | null>(null);
  const initialGlobalsRef = useRef<Set<string> | null>(null);

  const ensureEnv = (Runtime: typeof Interpreter) => {
    if (!interpRef.current) {
      const out = (msg: string) => setRepl((r) => [...r, { kind: 'out', text: msg }]);
      const inst = new Runtime(out);
      const globals = new Set<string>();
      for (const [k] of inst.getGlobalEnv().ownEntries()) globals.add(k);
      initialGlobalsRef.current = globals;
      interpRef.current = inst;
    }
    return { interp: interpRef.current };
  };

  const evalSourceInRepl = async (rawSrc: string, echoResult: boolean) => {
    const [{ Lexer }, { Parser }, { Interpreter }, { stringify }, { understand }] = await Promise.all([
      import('@/lang/core/lexer'),
      import('@/lang/core/parser'),
      import('@/lang/runtime/interpreter'),
      import('@/lang/builtins/utils'),
      import('@/lang/agent'),
    ]);
    const { interp } = ensureEnv(Interpreter);

    let ast;
    try {
      const tokens = new Lexer(rawSrc).tokenize();
      ast = new Parser(tokens).parse();
    } catch (parseErr) {
      const u = understand(rawSrc);
      if (u.changed && u.source) {
        const tokens = new Lexer(u.source).tokenize();
        ast = new Parser(tokens).parse();
      } else {
        throw parseErr;
      }
    }

    const result = interp.interpret(ast);
    if (echoResult && result !== null && result !== undefined) {
      setRepl((r) => [...r, { kind: 'val', text: stringify(result) }]);
    }
  };

  const runRepl = async (src: string) => {
    const trimmed = src.trim();
    if (!trimmed || busyRef.current) return;
    setRepl((r) => [...r, { kind: 'in', text: src }]);
    setHistory((h) => [...h, src]);
    setHistIdx(-1);

    if (trimmed === ':clear') {
      setRepl([{ kind: 'sys', text: 'REPL cleared.' }]);
      return;
    }
    if (trimmed === ':reset') {
      interpRef.current = null;
      initialGlobalsRef.current = null;
      setRepl([{ kind: 'sys', text: 'REPL environment reset.' }]);
      return;
    }
    if (trimmed === ':help') {
      setRepl((r) => [
        ...r,
        { kind: 'sys', text: 'Commands: :load (import editor file) · :vars (inspect scope) · :clear · :reset · :help' },
        { kind: 'sys', text: 'Supports expressions (`2 ^ 10`), v1 (`forge x be 5`), and v2/casual (`set x to 5`, `say x`).' },
      ]);
      return;
    }
    if (trimmed === ':vars') {
      if (!interpRef.current) {
        setRepl((r) => [...r, { kind: 'sys', text: '(no user bindings yet)' }]);
        return;
      }
      const { stringify } = await import('@/lang/builtins/utils');
      const entries: string[] = [];
      for (const [k, v] of interpRef.current.getGlobalEnv().ownEntries()) {
        if (initialGlobalsRef.current?.has(k) || k.startsWith('__')) continue;
        entries.push(`${k} = ${stringify(v)}`);
      }
      setRepl((r) => [
        ...r,
        { kind: 'sys', text: entries.length ? entries.join('  ·  ') : '(no user bindings yet)' },
      ]);
      return;
    }
    if (trimmed === ':load') {
      if (!activeCode?.trim()) {
        setRepl((r) => [...r, { kind: 'err', text: 'No active editor file to load.' }]);
        return;
      }
      try {
        busyRef.current = true;
        setBusy(true);
        const { stripSignature } = await import('@/lang/dialect/signature');
        const { stripBoardBlocks } = await import('@/lang/hardware/strip');
        const cleaned = stripBoardBlocks(stripSignature(activeCode));
        await evalSourceInRepl(cleaned, false);
        setRepl((r) => [...r, { kind: 'sys', text: `Loaded definitions from ${activeFileName ?? 'editor'}.` }]);
      } catch (e) {
        setRepl((r) => [...r, { kind: 'err', text: e instanceof Error ? e.message : String(e) }]);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
      return;
    }

    try {
      busyRef.current = true;
      setBusy(true);
      await evalSourceInRepl(src, true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setRepl((r) => [...r, { kind: 'err', text: msg }]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runRepl(input);
      setInput('');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const ni = histIdx === -1 ? history.length - 1 : Math.max(0, histIdx - 1);
      setHistIdx(ni);
      setInput(history[ni]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx === -1) return;
      const ni = histIdx + 1;
      if (ni >= history.length) {
        setHistIdx(-1);
        setInput('');
      } else {
        setHistIdx(ni);
        setInput(history[ni]);
      }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      setRepl([]);
    }
  };

  const hasOutput = lines.length > 0 || Boolean(error);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines, error, repl]);

  const fullTextToCopy = [
    ...lines,
    ...(error ? [`ERROR: ${error}`] : []),
  ].join('\n');

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-background/50">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-3 py-1 border-b border-border/40 bg-muted/15 flex-shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground">
            <TerminalSquare className="w-3 h-3 text-primary" />
            Console &amp; REPL
          </span>
          {hasOutput && !error && (
            <span className="flex items-center gap-1 text-[10px] font-mono text-primary">
              <CheckCircle2 className="w-2.5 h-2.5" />
              {lines.length} line{lines.length !== 1 ? 's' : ''}
            </span>
          )}
          {error && (
            <span className="flex items-center gap-1 text-[10px] font-mono text-destructive">
              <AlertTriangle className="w-2.5 h-2.5" /> Runtime Error
            </span>
          )}
          {execTime != null && (
            <span className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground">
              <Clock className="w-2.5 h-2.5" /> {execTime}ms
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {activeCode && (
            <button
              type="button"
              onClick={() => void runRepl(':load')}
              className="px-1.5 py-0.5 rounded border border-border/50 hover:border-primary/40 text-[10px] font-mono text-muted-foreground hover:text-foreground transition-colors"
              title="Load current editor file into REPL session"
            >
              :load
            </button>
          )}
          <button
            type="button"
            onClick={() => void runRepl(':vars')}
            className="px-1.5 py-0.5 rounded border border-border/50 hover:border-primary/40 text-[10px] font-mono text-muted-foreground hover:text-foreground transition-colors"
            title="Inspect REPL variables"
          >
            :vars
          </button>
          {hasOutput && (
            <button
              type="button"
              onClick={() => copy(fullTextToCopy)}
              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              title="Copy program output"
            >
              {copied ? <Check className="w-3 h-3 text-primary" /> : <Copy className="w-3 h-3" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClear();
              setRepl([{ kind: 'sys', text: 'Cleared.' }]);
            }}
            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            title="Clear output & REPL (Ctrl+L)"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Output + REPL Transcript */}
      <div
        className="flex-1 min-h-0 overflow-y-auto p-3 font-mono text-xs space-y-0.5"
        onClick={() => inputRef.current?.focus()}
      >
        {lines.map((line, i) => (
          <div key={'r' + i} className="flex items-start gap-2 whitespace-pre-wrap leading-5 select-text">
            <ChevronRight className="w-3 h-3 text-primary mt-1 flex-shrink-0 opacity-70" />
            <span className="text-foreground">{line}</span>
          </div>
        ))}

        {error && (
          <div className="mt-2 p-2.5 rounded-md bg-destructive/10 border border-destructive/30 flex items-start gap-2 text-destructive whitespace-pre-wrap select-text">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
            <div>
              <div className="font-bold text-[10px] uppercase tracking-wider mb-0.5">Error</div>
              <span>{error}</span>
            </div>
          </div>
        )}

        {hasOutput && repl.length > 0 && <div className="my-2 border-t border-border/30" />}

        {repl.map((l, i) => {
          if (l.kind === 'in') {
            return (
              <div key={'l' + i} className="flex items-start gap-2 leading-5 select-text">
                <span className="text-primary font-bold flex-shrink-0">›</span>
                <span className="text-foreground/90 whitespace-pre-wrap">{l.text}</span>
              </div>
            );
          }
          if (l.kind === 'val') {
            return (
              <div key={'l' + i} className="flex items-start gap-2 leading-5 text-primary select-text">
                <span className="flex-shrink-0 opacity-75">⇒</span>
                <span className="whitespace-pre-wrap font-medium">{l.text}</span>
              </div>
            );
          }
          if (l.kind === 'err') {
            return (
              <div key={'l' + i} className="flex items-start gap-2 leading-5 text-destructive select-text">
                <span className="flex-shrink-0">✗</span>
                <span className="whitespace-pre-wrap">{l.text}</span>
              </div>
            );
          }
          if (l.kind === 'sys') {
            return (
              <div key={'l' + i} className="text-muted-foreground/70 text-[11px] leading-5">
                {l.text}
              </div>
            );
          }
          return (
            <div key={'l' + i} className="flex items-start gap-2 leading-5 select-text">
              <ChevronRight className="w-3 h-3 text-primary mt-1 flex-shrink-0" />
              <span className="text-foreground whitespace-pre-wrap">{l.text}</span>
            </div>
          );
        })}

        {/* REPL Prompt */}
        <div className="flex items-center gap-2 pt-1">
          <span className="text-primary font-bold">›</span>
          <input
            ref={inputRef}
            value={input}
            disabled={busy}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
            placeholder="evaluate sdev expression…  (↑/↓ history · :load · :help)"
            className="flex-1 bg-transparent outline-none text-foreground placeholder:text-muted-foreground/45 font-mono text-xs"
            spellCheck={false}
          />
        </div>

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
