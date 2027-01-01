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
import { classicExtended } from '@/lang/tools/classic-extended';
import { understand, parses } from '@/lang/agent';
import {
  compileCortexFlexible,
  hasCortexShebang,
  hasCortexSyntax,
  hasMixedVersionInCortex,
  translateCortexOrMixedToNormalSdev,
} from '@/lang/cortex/mixed';
import { formatDiagnostic as formatCortexDiag } from '@/lang/cortex';
import { SdevError } from '@/lang/core/errors';
import { downloadBlob, downloadText } from '@/lib/download';
import { useClipboard } from '@/hooks/useClipboard';
import { toast } from 'sonner';

interface CompilerPanelProps {
  code: string;
  fileName?: string;
  runMode?: string;
  workspaceFiles?: Record<string, string>;
  onOutput: (lines: string[], error?: string, commands?: GraphicsCommand[]) => void;
}

function shouldCompileAsCortex(code: string, runMode?: string): boolean {
  const plain = stripSignature(code);
  if (hasCortexShebang(plain)) return true;
  if (isV2Source(plain)) return false;
  if (runMode === 'cortex' && !parses(plain)) return true;
  if (runMode === 'cortex' && hasCortexSyntax(plain)) return true;
  return false;
}

function isV2Source(code: string): boolean {
  if (classicExtended(stripSignature(code)) !== null) return true;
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

export function CompilerPanel({ code, fileName = 'output.sdev', runMode, workspaceFiles, onOutput }: CompilerPanelProps) {
  const [chunk, setChunk] = useState<Chunk | null>(null);
  const [disasm, setDisasm] = useState<string>('');
  const [compileError, setCompileError] = useState<string>();
  const [compileTime, setCompileTime] = useState<number>();
  const [runTime, setRunTime] = useState<number>();
  const [phase, setPhase] = useState<'idle' | 'compiled' | 'ran'>('idle');
  // `#!sdev v2` and `#!sdev cortex` files run on the self-hosted compiler + seed VM:
  // show their seed bytecode and let the user copy/export/run directly from here.
  const [v2Dump, setV2Dump] = useState<{
    text: string;
    bytes: number;
    pool: number;
    bytecode: Uint8Array;
    stringPool: Uint8Array;
    v2Source: string;
    edition: 'v2' | 'cortex';
  } | null>(null);
  const { copied, copy } = useClipboard({ timeoutMs: 1600 });

  const baseName = fileName.replace(/\.sdev$/i, '') || 'output';

  const compileNormalToStackVm = useCallback((sourceText: string, t0: number) => {
    const withoutBoards = /^[ \t]*board\s+/m.test(sourceText) ? stripBoardBlocks(sourceText) : sourceText;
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

    setV2Dump(null);
    setChunk(compiled);
    setDisasm(fullDisasm);
    setCompileError(undefined);
    setCompileTime(Math.round((t1 - t0) * 100) / 100);
    setPhase('compiled');
  }, []);

  const handleCompile = useCallback(() => {
    if (shouldCompileAsCortex(code, runMode)) {
      setChunk(null);
      setDisasm('');
      const t0 = performance.now();
      const plain = stripSignature(code);
      const ws = workspaceFiles ?? {};
      const readFile = (relPath: string): string | null => {
        const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
        return ws[norm] ?? ws[relPath] ?? null;
      };
      const checked = compileCortexFlexible({
        file: fileName,
        source: plain,
        readFile,
        allowMissingHeader: true,
      });
      if (!checked.ok || !checked.v2) {
        if (hasMixedVersionInCortex(plain)) {
          try {
            const normalSdev = translateCortexOrMixedToNormalSdev(plain, { file: fileName, readFile });
            compileNormalToStackVm(normalSdev, t0);
            return;
          } catch {
            // Fall through to report Cortex diagnostic
          }
        }
        const errs = checked.diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => formatCortexDiag(d));
        setV2Dump(null);
        setCompileError(errs.join('\n') || 'Cortex compilation failed');
        setPhase('idle');
        return;
      }
      const v2Source = checked.v2;
      import('@/lang-bridge/wasm-runtime')
        .then(async ({ compileV2Bytecode }) => {
          const { bytecode, stringPool } = await compileV2Bytecode(v2Source);
          const combined = `# ── Lowered canonical sdev v2 (Cortex compiler) ──\n${v2Source.trimEnd()}\n\n# ── Seed VM Bytecode (${bytecode.length} bytes) ──\n${hexDump(bytecode)}`;
          setV2Dump({
            text: combined,
            bytes: bytecode.length,
            pool: stringPool.length,
            bytecode,
            stringPool,
            v2Source,
            edition: 'cortex',
          });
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
      const plain = stripSignature(code);
      const v2Source = classicExtended(plain) ?? plain;
      import('@/lang-bridge/wasm-runtime')
        .then(({ compileV2Bytecode }) => compileV2Bytecode(v2Source))
        .then(({ bytecode, stringPool }) => {
          setV2Dump({
            text: hexDump(bytecode),
            bytes: bytecode.length,
            pool: stringPool.length,
            bytecode,
            stringPool,
            v2Source,
            edition: 'v2',
          });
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
    try {
      const t0 = performance.now();
      const stripped = stripSignature(code);
      compileNormalToStackVm(stripped, t0);
    } catch (e) {
      setCompileError(e instanceof SdevError ? e.message : String(e));
      setV2Dump(null);
      setChunk(null);
      setDisasm('');
      setPhase('idle');
    }
  }, [code, fileName, runMode, workspaceFiles, compileNormalToStackVm]);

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
    if (v2Dump) {
      const t0 = performance.now();
      import('@/lang-bridge/wasm-runtime')
        .then(({ runWasm }) => runWasm(v2Dump.v2Source, undefined, { vfsFiles: workspaceFiles }))
        .then((r) => {
          const dt = Math.round((performance.now() - t0) * 100) / 100;
          setRunTime(dt);
          setPhase('ran');
          onOutput(r.output, r.error ?? undefined);
          if (r.success) toast.success(`Executed ${v2Dump.edition === 'cortex' ? 'Cortex' : 'v2'} bytecode on Seed VM in ${dt}ms`);
          else toast.error(`Seed VM error: ${r.error}`);
        })
        .catch((e) => {
          const msg = e instanceof Error ? e.message : String(e);
          onOutput([], msg);
          toast.error(`Seed VM error: ${msg}`);
        });
      return;
    }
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
  }, [v2Dump, chunk, workspaceFiles, onOutput]);

  const handleDownloadBytecode = useCallback(() => {
    if (v2Dump) {
      downloadBlob(new Blob([new Uint8Array(v2Dump.bytecode)], { type: 'application/octet-stream' }), `${baseName}.sdevc`);
      toast.success(`Exported ${baseName}.sdevc (${v2Dump.bytecode.byteLength} bytes)`);
      return;
    }
    if (!chunk) return;
    const binary = serializeChunk(chunk);
    downloadBlob(new Blob([binary], { type: 'application/octet-stream' }), `${baseName}.sdevc`);
    toast.success(`Exported ${baseName}.sdevc (${binary.byteLength} bytes)`);
  }, [v2Dump, chunk, baseName]);

  const handleDownloadDisasm = useCallback(() => {
    const irText = v2Dump ? v2Dump.text : disasm;
    if (!irText) return;
    downloadText(irText, `${baseName}.sdevir`);
    toast.success(`Exported ${baseName}.sdevir`);
  }, [v2Dump, disasm, baseName]);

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
          {(chunk || v2Dump) && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => { copy(v2Dump ? v2Dump.text : disasm); toast.success('Copied IR disassembly'); }}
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
                <Play className="w-3 h-3 fill-current" /> {v2Dump ? 'Run on Seed VM' : 'Run on VM'}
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
              {v2Dump.edition === 'cortex' ? 'sdev Cortex · typed compiler' : 'sdev v2 · self-hosted compiler'} → seed VM bytecode · {v2Dump.bytes} B code · {v2Dump.pool} B string pool
              {compileTime !== undefined && <span className="text-primary"> · compiled {compileTime}ms</span>}
              {phase === 'ran' && runTime !== undefined && <span className="text-primary font-semibold"> · ran {runTime}ms</span>}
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
