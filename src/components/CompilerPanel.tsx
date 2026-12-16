import { useState, useCallback, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Cpu, Download, Play, Copy, Check, Zap, AlertCircle } from 'lucide-react';
import { Lexer } from '@/lang/core/lexer';
import { Parser } from '@/lang/core/parser';
import { Compiler } from '@/lang/runtime/compiler';
import { VM } from '@/lang/runtime/vm';
import { disassemble, Chunk, serializeChunk } from '@/lang/runtime/bytecode';
import { createGraphicsBuiltins, type GraphicsCommand, type TurtleState } from '@/lang/stdlib/graphics';
import { stripSignature } from '@/lang/dialect/signature';
import { stripBoardBlocks } from '@/lang/hardware/strip';
import { understand } from '@/lang/agent';
import { SdevError } from '@/lang/core/errors';
import { downloadBlob, downloadText } from '@/lib/download';
import { useClipboard } from '@/hooks/useClipboard';
import { toast } from 'sonner';

interface CompilerPanelProps {
  code: string;
  fileName?: string;
  onOutput: (lines: string[], error?: string, commands?: GraphicsCommand[]) => void;
}

function isCortexSource(code: string): boolean {
  const first = stripSignature(code).replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0]?.trim() ?? '';
  return first === '#!sdev cortex';
}

function isV2Source(code: string): boolean {
  for (const raw of code.split('\n', 10)) {
    const line = raw.trim();
    if (line.startsWith('#!sdev v2')) return true;
    if (line.startsWith('#!sdev v1')) return false;
  }
  return false;
}

/** 16 bytes per row, like `sdev disasm` prints for v2 programs */
function hexDump(bytes: Uint8Array): string {
  const rows: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const row = Array.from(bytes.slice(i, i + 16), (b) => b.toString(16).padStart(2, '0')).join(' ');
    rows.push(i.toString(16).padStart(6, '0') + '  ' + row);
  }
  return rows.join('\n');
}

export function CompilerPanel({ code, fileName = 'output.sdev', onOutput }: CompilerPanelProps) {
  const [chunk, setChunk] = useState<Chunk | null>(null);
  const [disasm, setDisasm] = useState<string>('');
  const [compileError, setCompileError] = useState<string>();
  const [compileTime, setCompileTime] = useState<number>();
  const [runTime, setRunTime] = useState<number>();
  const [phase, setPhase] = useState<'idle' | 'compiled' | 'ran'>('idle');
  // `#!sdev v2` files run on the self-hosted compiler + seed VM, not the v1
  // stack VM: show their seed bytecode instead of a v1 parse error.
  const [v2Dump, setV2Dump] = useState<{ text: string; bytes: number; pool: number } | null>(null);
  const { copied, copy } = useClipboard({ timeoutMs: 1600 });

  const baseName = fileName.replace(/\.sdev$/i, '') || 'output';

  const handleCompile = useCallback(() => {
    if (isCortexSource(code)) {
      setChunk(null);
      setDisasm('');
      const t0 = performance.now();
      const plain = stripSignature(code);
      Promise.all([import('@/lang-bridge/cortex-self'), import('@/lang-bridge/wasm-runtime')])
        .then(async ([cortexSelf, { compileV2Bytecode }]) => {
          const checked = await cortexSelf.compileCortexSelf({ file: fileName, source: plain });
          if (!checked.ok || !checked.v2) {
            const errs = checked.diagnostics
              .filter((d) => d.severity === 'error')
              .map((d) => cortexSelf.formatCortexDiagnostic(d));
            throw new Error(errs.join('\n') || 'Cortex compilation failed');
          }
          const { bytecode, stringPool } = await compileV2Bytecode(checked.v2);
          const combined = `# ── Lowered canonical sdev v2 (by self-hosted cortexc.sdev) ──\n${checked.v2.trimEnd()}\n\n# ── Seed VM Bytecode (${bytecode.length} bytes) ──\n${hexDump(bytecode)}`;
          setV2Dump({ text: combined, bytes: bytecode.length, pool: stringPool.length });
          setCompileError(undefined);
          setCompileTime(Math.round((performance.now() - t0) * 100) / 100);
          setPhase('compiled');
        })
        .catch((e) => {
          setV2Dump(null);
          setCompileError(e instanceof Error ? e.message : String(e));
          setPhase('idle');
        });
      return;
    }
    if (isV2Source(code)) {
      setChunk(null);
      setDisasm('');
      const t0 = performance.now();
      import('@/lang-bridge/wasm-runtime')
        .then(({ compileV2Bytecode }) => compileV2Bytecode(stripSignature(code)))
        .then(({ bytecode, stringPool }) => {
          setV2Dump({ text: hexDump(bytecode), bytes: bytecode.length, pool: stringPool.length });
          setCompileError(undefined);
          setCompileTime(Math.round((performance.now() - t0) * 100) / 100);
          setPhase('compiled');
        })
        .catch((e) => {
          setV2Dump(null);
          setCompileError(e instanceof Error ? e.message : String(e));
          setPhase('idle');
        });
      return;
    }
    setV2Dump(null);
    try {
      const t0 = performance.now();
      const stripped = stripSignature(code);
      const withoutBoards = /^[ \t]*board\s+/m.test(stripped) ? stripBoardBlocks(stripped) : stripped;
      let target = withoutBoards;
      try {
        const u = understand(withoutBoards);
        if (u.changed && u.source) target = u.source;
      } catch {
        // Compile raw if understander skips
      }
      const lexer = new Lexer(target);
      const tokens = lexer.tokenize();
      const parser = new Parser(tokens);
      const ast = parser.parse();
      const compiler = new Compiler();
      const compiled = compiler.compile(ast);
      const t1 = performance.now();

      const fullDisasm = [
        disassemble(compiled.entry),
        ...compiled.entry.functions.map((fn) => `\n; === fn ${fn.name || '<anon>'} (arity ${fn.params.length}) ===\n` + disassemble(fn)),
      ].join('\n');

      setChunk(compiled);
      setDisasm(fullDisasm);
      setCompileError(undefined);
      setCompileTime(Math.round((t1 - t0) * 100) / 100);
      setPhase('compiled');
    } catch (e) {
      setCompileError(e instanceof SdevError ? e.message : String(e));
      setChunk(null);
      setDisasm('');
      setPhase('idle');
    }
  }, [code]);

  // Auto-compile when opened with valid source
  useEffect(() => {
    if (code.trim()) {
      handleCompile();
    } else {
      setChunk(null);
      setDisasm('');
      setCompileError(undefined);
      setPhase('idle');
    }
  }, [code, handleCompile]);

  const handleRun = useCallback(() => {
    if (!chunk) return;
    const outputLines: string[] = [];
    const commands: GraphicsCommand[] = [];
    let turtleState: TurtleState = { x: 200, y: 200, angle: -90, penDown: true, color: '#1f7a5a', width: 2 };
    try {
      const t0 = performance.now();
      const gfx = createGraphicsBuiltins(
        (cmd) => commands.push(cmd),
        () => turtleState,
        (state) => { turtleState = { ...turtleState, ...state }; }
      );
      const vm = new VM((msg) => outputLines.push(msg), gfx);
      vm.run(chunk);
      const t1 = performance.now();
      const dt = Math.round((t1 - t0) * 100) / 100;
      setRunTime(dt);
      setPhase('ran');
      onOutput(outputLines, undefined, commands);
      toast.success(`Executed bytecode on Stack VM in ${dt}ms`);
    } catch (e) {
      const msg = e instanceof SdevError ? e.message : String(e);
      onOutput(outputLines, msg, commands);
      toast.error(`VM error: ${msg}`);
    }
  }, [chunk, onOutput]);

  const handleDownloadBytecode = useCallback(() => {
    if (!chunk) return;
    const binary = serializeChunk(chunk);
    downloadBlob(new Blob([binary], { type: 'application/octet-stream' }), `${baseName}.sdevc`);
    toast.success(`Exported ${baseName}.sdevc (${binary.byteLength} bytes)`);
  }, [chunk, baseName]);

  const handleDownloadDisasm = useCallback(() => {
    if (!disasm) return;
    downloadText(disasm, `${baseName}.sdevir`);
    toast.success(`Exported ${baseName}.sdevir`);
  }, [disasm, baseName]);

  const countInstructions = (c: Chunk): number => {
    const count = (fn: typeof c.entry): number =>
      fn.code.length + fn.functions.reduce((s, f) => s + count(f), 0);
    return count(c.entry);
  };

  const serializedBytes = chunk ? serializeChunk(chunk).byteLength : 0;

  return (
    <div className="flex flex-col h-full bg-background/40 text-foreground text-xs overflow-hidden">
      {/* Compact Dock Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-muted/20 border-b border-border/40 shrink-0">
        <div className="flex items-center gap-2">
          <Cpu className="w-3.5 h-3.5 text-primary" />
          <span className="font-mono font-semibold uppercase tracking-wider text-[11px]">
            Bytecode IR &amp; Stack VM
          </span>
          {chunk && (
            <div className="hidden sm:flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground ml-2">
              <span className="px-1.5 py-0.5 rounded bg-background/70 border border-border/40 text-foreground">
                {countInstructions(chunk)} ops
              </span>
              <span className="px-1.5 py-0.5 rounded bg-background/70 border border-border/40">
                {(chunk.constants?.numbers.length ?? 0) + (chunk.constants?.strings.length ?? 0)} consts
              </span>
              <span className="px-1.5 py-0.5 rounded bg-background/70 border border-border/40">
                {chunk.entry.functions.length} fns
              </span>
              <span className="px-1.5 py-0.5 rounded bg-background/70 border border-border/40">
                {serializedBytes} B
              </span>
              {compileTime !== undefined && (
                <span className="text-primary">compiled {compileTime}ms</span>
              )}
              {phase === 'ran' && runTime !== undefined && (
                <span className="text-primary font-semibold">· ran {runTime}ms</span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={handleCompile} className="h-6 px-2 text-[11px] gap-1 font-mono">
            <Zap className="w-3 h-3 text-primary" />
            Recompile
          </Button>
          {chunk && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => { copy(disasm); toast.success('Copied IR disassembly'); }}
                className="h-6 px-2 text-[11px] gap-1 font-mono"
              >
                {copied ? <Check className="w-3 h-3 text-primary" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy IR'}
              </Button>
              <Button size="sm" variant="outline" onClick={handleDownloadBytecode} className="h-6 px-2 text-[11px] gap-1 font-mono">
                <Download className="w-3 h-3" /> .sdevc
              </Button>
              <Button size="sm" variant="outline" onClick={handleDownloadDisasm} className="h-6 px-2 text-[11px] gap-1 font-mono">
                <Download className="w-3 h-3" /> .sdevir
              </Button>
              <Button
                size="sm"
                onClick={handleRun}
                className="h-6 px-2.5 text-[11px] gap-1 font-mono bg-[hsl(var(--lime))] text-[hsl(var(--ink))] hover:opacity-90 border-0 font-semibold"
              >
                <Play className="w-3 h-3 fill-current" /> Run on VM
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-auto p-3">
        {compileError ? (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 flex items-start gap-2 text-destructive font-mono text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold uppercase text-[10px] tracking-wider mb-0.5">Bytecode Compilation Note</div>
              <p className="whitespace-pre-wrap">{compileError}</p>
            </div>
          </div>
        ) : v2Dump ? (
          <div className="space-y-2">
            <p className="font-mono text-[11px] text-muted-foreground">
              sdev v2 · self-hosted compiler → seed VM bytecode · {v2Dump.bytes} B code · {v2Dump.pool} B string pool
              {compileTime !== undefined && <span className="text-primary"> · compiled {compileTime}ms</span>}
              <br />
              v2 programs run on the WebAssembly seed VM (Run ▸); the v1 stack-VM view applies to classic files.
            </p>
            <pre className="rounded-md bg-card/70 border border-border/50 p-3 text-[11px] font-mono text-foreground/90 leading-5 whitespace-pre overflow-x-auto select-text">
              {v2Dump.text}
            </pre>
          </div>
        ) : chunk ? (
          <pre className="rounded-md bg-card/70 border border-border/50 p-3 text-[11px] font-mono text-foreground/90 leading-5 whitespace-pre overflow-x-auto select-text">
            {disasm}
          </pre>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground/60 font-mono text-xs py-6">
            Write sdev code in the editor to inspect live Stack VM bytecode &amp; constants.
          </div>
        )}
      </div>
    </div>
  );
}
