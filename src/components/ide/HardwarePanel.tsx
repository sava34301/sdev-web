import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Cpu, Plug, Upload, Search, Download, Terminal, Library, RefreshCw,
  CheckCircle2, AlertTriangle, Code2, Copy, Send, BookOpen, Cloud, Server, Sparkles,
} from 'lucide-react';
import {
  BOARDS, detectBoardByUsb, findBoardById, canFlashInBrowser, canCompileInCloud,
  type BoardDescriptor,
} from '@/lang/hardware/board-db';
import { extractBoardBlock, transpileBoard } from '@/lang/hardware/transpile';
import { readBoards } from '@/lang/hardware/understand';
import {
  isWebSerialSupported, isWebUsbSupported, requestSerialPort, getGrantedPorts,
  flashBoard, buildUf2FromHexOrBin, parseIntelHex, openSerialMonitor, sendSerialText,
  type WebSerialPort, type FlashProgress,
} from '@/lang/hardware/web-serial';
import { compileSketch } from '@/lang/hardware/cloud-compile';
import { HardwareSimulatorCanvas } from '@/components/ide/HardwareSimulatorCanvas';
import { createRecorder, formatRecording, parseRecording, recordingAsSdev, RECORDING_EXTENSION } from '@/lang/hardware/recording';
import { HardwareLibraryManager } from '@/components/ide/HardwareLibraryManager';
import { downloadBlob, downloadText } from '@/lib/download';
import { toast } from 'sonner';

interface Props {
  source: string;
  onAppendLog: (line: string) => void;
  onInsertCode?: (snippet: string) => void;
  /** Recorded serial sessions in the workspace (.sdevrec). */
  recordings?: { name: string; content: string }[];
  /** Save a new recording as a workspace file. */
  onSaveRecording?: (name: string, content: string) => void;
}

type Status = 'idle' | 'busy' | 'ok' | 'error';

const DEFAULT_BUILD_URL = 'http://localhost:8765';

export function HardwarePanel({ source, onAppendLog, onInsertCode, recordings = [], onSaveRecording }: Props) {
  const [boardId, setBoardId] = useState<string>(() => localStorage.getItem('sdev.hw.board') ?? 'uno');
  const [port, setPort] = useState<WebSerialPort | null>(null);
  const [portInfo, setPortInfo] = useState<string>('no port');
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState<FlashProgress | null>(null);
  const [hexCache, setHexCache] = useState<string | null>(null);
  const [monitorOpen, setMonitorOpen] = useState(false);
  const monitorAbort = useRef<AbortController | null>(null);
  const recorder = useRef<ReturnType<typeof createRecorder> | null>(null);
  const [recording, setRecording] = useState(false);
  const [baud, setBaud] = useState(9600);
  const [serialInput, setSerialInput] = useState('');
  const [librariesOpen, setLibrariesOpen] = useState(false);
  const [cppPreviewOpen, setCppPreviewOpen] = useState(false);
  const [simulatorOpen, setSimulatorOpen] = useState(true);
  const [buildUrl, setBuildUrl] = useState<string>(() => localStorage.getItem('sdev.hw.buildUrl') ?? DEFAULT_BUILD_URL);
  const [buildOk, setBuildOk] = useState<boolean | null>(null);

  // The code understander reads the board block first: loose lines ("turn on
  // the led", "wait one second", `loop:` with no `;;`) become the hardware
  // language; lines it already knows stay exactly as written.
  const agentOff = useMemo(() => /^\s*!#agent:\s*off\b/im.test(source), [source]);
  const reading = useMemo(() => (agentOff ? null : readBoards(source)), [source, agentOff]);
  const [aiReading, setAiReading] = useState<{ for: string; text: string; read: number } | null>(null);
  const understoodSource = aiReading?.for === source ? aiReading.text : reading?.source ?? source;
  const unresolvedLines = useMemo(
    () => (aiReading?.for === source ? [] : reading?.unresolved ?? []),
    [aiReading, source, reading]
  );
  const block = useMemo(() => extractBoardBlock(understoodSource), [understoodSource]);

  // Automatically select the board declared in `board "<id>"` when valid
  useEffect(() => {
    if (block?.boardId && findBoardById(block.boardId) && block.boardId !== boardId) {
      setBoardId(block.boardId);
    }
  }, [block?.boardId]); // eslint-disable-line react-hooks/exhaustive-deps

  const board = useMemo(() => findBoardById(boardId) ?? BOARDS[0], [boardId]);
  const transpiled = useMemo(() => (block ? transpileBoard(block, board) : null), [block, board]);

  // Clear cached firmware when source or target board changes
  useEffect(() => {
    setHexCache(null);
  }, [transpiled?.ino, board.fqbn]);

  useEffect(() => {
    localStorage.setItem('sdev.hw.board', boardId);
  }, [boardId]);

  useEffect(() => {
    localStorage.setItem('sdev.hw.buildUrl', buildUrl);
    setBuildOk(null);
  }, [buildUrl]);

  // Re-attach a previously granted port on mount.
  useEffect(() => {
    if (!isWebSerialSupported()) return;
    getGrantedPorts().then((ports) => {
      if (ports.length && !port) {
        const p = ports[0];
        setPort(p);
        const i = p.getInfo();
        if (i.usbVendorId && i.usbProductId) {
          const guess = detectBoardByUsb(i.usbVendorId, i.usbProductId);
          setPortInfo(`${guess?.label ?? 'USB device'} (${hex4(i.usbVendorId)}:${hex4(i.usbProductId)})`);
        }
      }
    });
  }, [port]);

  const detect = useCallback(async () => {
    try {
      const p = await requestSerialPort();
      setPort(p);
      const i = p.getInfo();
      if (i.usbVendorId !== undefined && i.usbProductId !== undefined) {
        const guess = detectBoardByUsb(i.usbVendorId, i.usbProductId);
        setPortInfo(`${guess?.label ?? 'unknown device'} (${hex4(i.usbVendorId)}:${hex4(i.usbProductId)})`);
        if (guess) {
          setBoardId(guess.id);
          toast.success(`Detected: ${guess.label}`);
        } else {
          toast.message('Port selected, board unknown — pick manually below.');
        }
      } else {
        setPortInfo('port selected');
      }
    } catch (e) {
      if ((e as Error).name !== 'NotFoundError') toast.error(String(e));
    }
  }, []);

  const getInstalledLibs = (): string[] => {
    try {
      return JSON.parse(localStorage.getItem('sdev.hw.libs') ?? '[]');
    } catch {
      return [];
    }
  };

  const compile = useCallback(async (): Promise<string | null> => {
    let sketch = transpiled;
    if (reading?.notes.length) {
      for (const n of reading.notes) {
        onAppendLog(n.from ? `[hw] understood line ${n.line}: ${n.from}  →  ${n.to}` : `[hw] understood: ${n.why}`);
      }
    }
    if (unresolvedLines.length && !agentOff) {
      onAppendLog(`[hw] asking the code understander's AI about line${unresolvedLines.length === 1 ? '' : 's'} ${unresolvedLines.join(', ')}…`);
      setStatus('busy');
      try {
        const { understandAsync } = await import('@/lang/agent');
        const r = await understandAsync(source);
        const aiBlock = extractBoardBlock(r.source);
        const left = r.unresolved.filter((n) => unresolvedLines.includes(n));
        if (aiBlock && left.length < unresolvedLines.length) {
          setAiReading({ for: source, text: r.source, read: unresolvedLines.length - left.length });
          sketch = transpileBoard(aiBlock, board);
          onAppendLog(`[hw] the AI understood ${unresolvedLines.length - left.length} more line${unresolvedLines.length - left.length === 1 ? '' : 's'}`);
        }
        if (left.length) onAppendLog(`[hw] still not understood: line${left.length === 1 ? '' : 's'} ${left.join(', ')} — passed to the compiler as written`);
      } catch (e) {
        onAppendLog(`[hw] the AI could not help: ${(e as Error).message}`);
      }
    }
    if (!sketch) {
      toast.error('No `board "<id>" { ... }` or `board "<id>" :: ... ;;` block found in this file.');
      return null;
    }
    setStatus('busy');
    const allLibs = [...new Set([...sketch.libraries, ...getInstalledLibs()])];
    onAppendLog(`[hw] compiling for ${board.label} (${board.fqbn})…`);

    const r = await compileSketch({
      board,
      ino: sketch.ino,
      libraries: allLibs,
      buildUrl: buildUrl.trim() || undefined,
      onLog: onAppendLog,
    });

    if (r.ok && r.hex) {
      setHexCache(r.hex);
      setStatus('ok');
      const via =
        r.provider === 'wokwi-cloud'
          ? 'cloud compiler (zero-install)'
          : r.provider === 'local-cli'
          ? `local arduino-cli (${buildUrl})`
          : 'hosted builder';
      onAppendLog(`[hw] compiled OK via ${via} (${r.hex.length} chars ${r.format ?? 'ihex'})`);
      if (r.log) onAppendLog(r.log);
      toast.success(`Compiled for ${board.label}`);
      return r.hex;
    }

    setStatus('error');
    if (r.reason === 'build_unavailable') {
      if (board.id === 'uno-q') {
        onAppendLog('[hw] Arduino Uno Q runs Linux + Zephyr MCU and uses Arduino App Lab.');
        onAppendLog('[hw] Exporting .ino so you can open it directly in Arduino App Lab.');
      } else {
        onAppendLog(`[hw] ${board.label} requires the local arduino-cli build server:`);
        onAppendLog('[hw]   node tools/arduino-build-server/server.mjs   (needs arduino-cli)');
        onAppendLog('[hw] The generated .ino has been downloaded meanwhile.');
      }
      toast.error(r.message ?? 'Local arduino-cli build server required for this board — .ino exported.');
      downloadText(r.ino ?? sketch.ino, `${board.id}.ino`);
      return null;
    }

    const msg = r.error ?? r.message ?? 'Compilation failed';
    onAppendLog(`[hw] compile error: ${msg}`);
    if (r.log) onAppendLog(r.log);
    toast.error(msg);
    return null;
  }, [transpiled, board, onAppendLog, buildUrl, reading, unresolvedLines, agentOff, source]);

  const testBuildServer = useCallback(async () => {
    if (!buildUrl.trim()) {
      toast.error('Enter a build server URL first.');
      return;
    }
    try {
      const res = await fetch(buildUrl.replace(/\/+$/, '') + '/');
      const j = (await res.json()) as { ok?: boolean; arduinoCli?: string; error?: string };
      if (j.ok) {
        setBuildOk(true);
        toast.success(`Build server ready — ${j.arduinoCli}`);
        onAppendLog(`[hw] build server OK: ${j.arduinoCli}`);
      } else {
        setBuildOk(false);
        toast.error(j.error ?? 'Build server not ready');
        onAppendLog(`[hw] ${j.error}`);
      }
    } catch (e) {
      setBuildOk(false);
      toast.error('Build server unreachable — run: node tools/arduino-build-server/server.mjs');
      onAppendLog(`[hw] build server unreachable: ${(e as Error).message}`);
    }
  }, [buildUrl, onAppendLog]);

  const needsSerialPort = board.uploader !== 'uf2' && board.uploader !== 'dfu';

  const upload = useCallback(async () => {
    if (!canFlashInBrowser(board)) {
      if (transpiled) {
        downloadText(transpiled.ino, `${board.id}.ino`);
        toast.message(`${board.label} uses ${board.uploader === 'app-lab' ? 'Arduino App Lab' : 'vendor CLI'}. Exported ${board.id}.ino.`);
      }
      return;
    }
    if (needsSerialPort && !port) {
      toast.error('No serial port — click Detect board first.');
      return;
    }
    const hex = hexCache ?? (await compile());
    if (!hex) return;

    // Close serial monitor if open so the uploader can claim the port
    if (monitorOpen) {
      monitorAbort.current?.abort();
      monitorAbort.current = null;
      setMonitorOpen(false);
    }

    setStatus('busy');
    setProgress(null);
    onAppendLog(`[hw] uploading to ${board.label} via ${board.uploader}…`);
    try {
      await flashBoard(board, port, hex, (p) => {
        setProgress(p);
        if (p.phase === 'write' && p.written !== undefined && p.total !== undefined) {
          onAppendLog(`[hw] write ${p.written}/${p.total} bytes`);
        }
      });
      setStatus('ok');
      onAppendLog('[hw] upload complete ✓');
      toast.success(`Uploaded to ${board.label}`);
    } catch (e) {
      setStatus('error');
      onAppendLog(`[hw] upload error: ${(e as Error).message}`);
      toast.error((e as Error).message);
    }
  }, [board, needsSerialPort, port, hexCache, compile, monitorOpen, onAppendLog, transpiled]);

  const exportFirmware = useCallback(() => {
    if (!hexCache) return;
    if (board.uploader === 'uf2') {
      const uf2 = buildUf2FromHexOrBin(hexCache);
      const ab = new ArrayBuffer(uf2.length);
      new Uint8Array(ab).set(uf2);
      downloadBlob(new Blob([ab], { type: 'application/octet-stream' }), `${board.id}.uf2`);
      return;
    }
    if (hexCache.trim().startsWith(':')) {
      downloadText(hexCache, `${board.id}.hex`);
    } else {
      const { data } = parseIntelHex(hexCache);
      const ab = new ArrayBuffer(data.length);
      new Uint8Array(ab).set(data);
      downloadBlob(new Blob([ab], { type: 'application/octet-stream' }), `${board.id}.bin`);
    }
  }, [hexCache, board]);

  const toggleMonitor = useCallback(async () => {
    if (monitorOpen) {
      monitorAbort.current?.abort();
      monitorAbort.current = null;
      setMonitorOpen(false);
      return;
    }
    if (!port) {
      toast.error('No port selected');
      return;
    }
    const ctl = new AbortController();
    monitorAbort.current = ctl;
    setMonitorOpen(true);
    onAppendLog(`[serial] monitor open @ ${baud} baud`);
    try {
      await openSerialMonitor(
        port,
        baud,
        (text) => {
          recorder.current?.push(text);
          onAppendLog(text.replace(/\r/g, '').replace(/\n$/, ''));
        },
        ctl.signal
      );
    } catch (e) {
      onAppendLog(`[serial] ${(e as Error).message}`);
    } finally {
      setMonitorOpen(false);
      onAppendLog('[serial] monitor closed');
    }
  }, [monitorOpen, port, baud, onAppendLog]);

  /** Record what the board prints, with arrival times, into a .sdevrec workspace file. */
  const toggleRecording = useCallback(() => {
    if (recorder.current) {
      const rec = recorder.current.finish();
      recorder.current = null;
      setRecording(false);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '').slice(4);
      const name = `${board.id}-${stamp}${RECORDING_EXTENSION}`;
      onSaveRecording?.(name, formatRecording(rec));
      onAppendLog(`[serial] recorded ${rec.lines.length} lines → ${name}`);
      toast.success(`Saved ${rec.lines.length} lines to ${name}`);
      return;
    }
    recorder.current = createRecorder({ board: board.id, baud });
    setRecording(true);
    onAppendLog('[serial] recording…');
  }, [board.id, baud, onAppendLog, onSaveRecording]);

  useEffect(() => {
    if (!monitorOpen && recorder.current) toggleRecording();
  }, [monitorOpen, toggleRecording]);

  const handleSendSerial = useCallback(async () => {
    if (!port || !monitorOpen || !serialInput) return;
    try {
      await sendSerialText(port, serialInput + '\n');
      onAppendLog(`[serial →] ${serialInput}`);
      setSerialInput('');
    } catch (e) {
      toast.error(`Serial write failed: ${(e as Error).message}`);
    }
  }, [port, monitorOpen, serialInput, onAppendLog]);

  const serialSupported = isWebSerialSupported();
  const usbSupported = isWebUsbSupported();
  const cloudReady = canCompileInCloud(board);
  const browserFlashable = canFlashInBrowser(board);

  return (
    <div className="h-full flex flex-col text-xs text-foreground">
      <div className="px-3 py-2 border-b border-border/50 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-primary" />
          <span className="font-semibold tracking-wide">Hardware</span>
          <span className="text-[10px] text-muted-foreground font-mono">({BOARDS.length} boards)</span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-1.5 text-[10px] gap-1 text-muted-foreground hover:text-foreground"
          onClick={() => window.open('/documentation/07-domains/hardware-and-boards.md', '_blank')}
          title="Open Hardware Reference Documentation"
        >
          <BookOpen className="w-3 h-3" /> Docs
        </Button>
      </div>

      <div className="p-3 space-y-3 overflow-auto">
        {!serialSupported && !usbSupported && (
          <div className="rounded border border-yellow-500/40 bg-yellow-500/10 p-2 flex gap-2 text-yellow-200">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <div>Web Serial & WebUSB require Chrome, Edge, or Opera on desktop. Cloud compile & UF2/.ino export still work.</div>
          </div>
        )}

        {/* Board selector */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Board</label>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted/60 text-muted-foreground">
              {cloudReady ? (
                <><Cloud className="w-2.5 h-2.5 text-emerald-400" /> Cloud + CLI</>
              ) : (
                <><Server className="w-2.5 h-2.5 text-amber-400" /> Local CLI</>
              )}
              {' · '}
              {board.uploader}
            </span>
          </div>
          <Select value={boardId} onValueChange={setBoardId}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">
              {BOARDS.map((b) => (
                <SelectItem key={b.id} value={b.id} className="text-xs">
                  {b.label} <span className="text-muted-foreground font-mono text-[10px]">({b.id})</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[10px] text-muted-foreground font-mono">
            {board.fqbn} · {board.mcu} · {board.flashKb}KB Flash / {board.ramKb}KB RAM
          </p>
          {board.notes && (
            <div className="rounded border border-primary/30 bg-primary/5 p-2 text-[10px] text-muted-foreground">
              {board.notes}
            </div>
          )}
        </section>

        {/* Port / Transport */}
        <section className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {board.uploader === 'uf2'
              ? 'RP2040 UF2 Mass Storage'
              : board.uploader === 'dfu'
              ? 'WebUSB DFU Bootloader'
              : 'Serial Port'}
          </label>
          {board.uploader === 'uf2' ? (
            <p className="text-[10px] text-muted-foreground">
              Hold <strong>BOOTSEL</strong> while plugging in your {board.label}, then click <strong>Upload</strong> to write or download the <code>.uf2</code> image directly to the <code>RPI-RP2</code> drive.
            </p>
          ) : board.uploader === 'dfu' ? (
            <p className="text-[10px] text-muted-foreground">
              Double-tap <strong>RESET</strong> to enter DFU mode, then click <strong>Upload</strong> to select the board via WebUSB DFU 1.1.
            </p>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={detect}
                  className="gap-1.5 h-7 text-xs flex-1"
                  disabled={!serialSupported}
                >
                  <Search className="w-3 h-3" /> Detect board
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => getGrantedPorts().then((ps) => toast.message(`${ps.length} granted port(s)`))}
                  className="h-7 px-2"
                >
                  <RefreshCw className="w-3 h-3" />
                </Button>
              </div>
              <div className={`flex items-center gap-1.5 text-[11px] font-mono ${port ? 'text-emerald-400' : 'text-muted-foreground'}`}>
                <Plug className="w-3 h-3" />
                {portInfo}
              </div>
            </>
          )}
        </section>

        {/* Sketch Compile / Upload / Preview */}
        <section className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Sketch</label>
          {block ? (
            <p className="text-[11px] text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              <span>
                <code>board "{block.boardId}"</code> block active ({transpiled?.libraries.length ?? 0} libs)
              </span>
            </p>
          ) : reading?.hasBoard ? (
            <p className="text-[11px] text-amber-400 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              <span>The board block could not be read — check its <code>;;</code> / <code>{'}'}</code> closers.</span>
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              No <code>board "&lt;id&gt;" :: ... ;;</code> or <code>{'{ ... }'}</code> block in current file
            </p>
          )}

          {block && (reading?.notes.length || aiReading?.for === source) ? (
            <p className="text-[11px] text-primary flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              <span>
                Code understander read {reading?.notes.filter((n) => n.from).length ?? 0} line{(reading?.notes.filter((n) => n.from).length ?? 0) === 1 ? '' : 's'}
                {aiReading?.for === source ? `, the AI ${aiReading.read} more` : ''} — see the C++ preview
              </span>
            </p>
          ) : null}
          {block && unresolvedLines.length > 0 && (
            <p className="text-[11px] text-amber-400 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              <span>Line{unresolvedLines.length === 1 ? '' : 's'} {unresolvedLines.join(', ')} not understood yet — the AI is asked when you compile</span>
            </p>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <Button
              size="sm"
              onClick={() => compile()}
              disabled={!block || status === 'busy'}
              className="h-7 text-xs gap-1.5"
            >
              <Cpu className="w-3 h-3" /> Compile
            </Button>
            <Button
              size="sm"
              onClick={upload}
              disabled={!block || status === 'busy' || (needsSerialPort && browserFlashable && !port)}
              className="h-7 text-xs gap-1.5"
            >
              <Upload className="w-3 h-3" /> {browserFlashable ? 'Upload' : 'Export for IDE'}
            </Button>
          </div>

          {progress && progress.phase === 'write' && progress.total && (
            <div className="h-1.5 rounded bg-muted overflow-hidden">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${((100 * (progress.written ?? 0)) / progress.total).toFixed(1)}%` }}
              />
            </div>
          )}

          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setCppPreviewOpen((v) => !v)}
              disabled={!transpiled}
              className="h-7 flex-1 text-xs gap-1.5 justify-start text-muted-foreground"
            >
              <Code2 className="w-3 h-3" /> {cppPreviewOpen ? 'Hide C++' : 'View C++ (.ino)'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => transpiled && downloadText(transpiled.ino, `${board.id}.ino`)}
              disabled={!transpiled}
              className="h-7 px-2 text-xs gap-1 text-muted-foreground"
              title="Download generated Arduino .ino sketch"
            >
              <Download className="w-3 h-3" /> .ino
            </Button>
            {hexCache && (
              <Button
                size="sm"
                variant="ghost"
                onClick={exportFirmware}
                className="h-7 px-2 text-xs gap-1 text-emerald-400"
                title="Download compiled firmware binary"
              >
                <Download className="w-3 h-3" /> {board.uploader === 'uf2' ? '.uf2' : '.hex'}
              </Button>
            )}
          </div>

          {cppPreviewOpen && transpiled && (
            <div className="rounded border border-border/60 bg-background/80 p-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-muted-foreground">{board.id}.ino</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-5 px-1.5 text-[10px] gap-1"
                  onClick={() => {
                    navigator.clipboard.writeText(transpiled.ino);
                    toast.success('Copied C++ sketch to clipboard');
                  }}
                >
                  <Copy className="w-2.5 h-2.5" /> Copy
                </Button>
              </div>
              <pre className="max-h-48 overflow-auto text-[10px] font-mono leading-relaxed text-foreground/90 whitespace-pre">
                {transpiled.ino}
              </pre>
            </div>
          )}
        </section>

        {/* In-Browser Virtual Breadboard Simulator */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Virtual Breadboard &amp; Pinout Simulator
            </label>
            <Button
              size="sm"
              variant="ghost"
              className="h-5 px-1.5 text-[10px]"
              onClick={() => setSimulatorOpen((o) => !o)}
            >
              {simulatorOpen ? 'Hide' : 'Show'}
            </Button>
          </div>
          {simulatorOpen && (
            <HardwareSimulatorCanvas
              source={understoodSource}
              boardId={board.id}
              onSerialLine={onAppendLog}
              recordings={recordings}
            />
          )}
        </section>

        {/* Build server */}
        <section className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Build server</label>
          <div className="flex gap-1.5">
            <input
              value={buildUrl}
              onChange={(e) => setBuildUrl(e.target.value)}
              placeholder={DEFAULT_BUILD_URL}
              spellCheck={false}
              className="h-7 flex-1 rounded border border-border/60 bg-background px-2 text-[11px] font-mono outline-none focus:border-primary"
            />
            <Button size="sm" variant="outline" onClick={testBuildServer} className="h-7 px-2 text-xs">
              Test
            </Button>
          </div>
          <p className={`text-[10px] ${buildOk === true ? 'text-emerald-400' : buildOk === false ? 'text-red-400' : 'text-muted-foreground'}`}>
            {buildOk === true ? (
              'Local arduino-cli bridge reachable — all 30+ boards enabled.'
            ) : cloudReady ? (
              <>Zero-install cloud compilation is active for {board.label}. For offline or custom cores, run <code className="font-mono">node tools/arduino-build-server/server.mjs</code>.</>
            ) : (
              <>Run <code className="font-mono">node tools/arduino-build-server/server.mjs</code> locally (needs arduino-cli) to compile for {board.label}.</>
            )}
          </p>
        </section>

        {/* Serial Monitor */}
        <section className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Serial monitor</label>
          <div className="flex gap-1.5">
            <Select value={String(baud)} onValueChange={(v) => setBaud(parseInt(v, 10))}>
              <SelectTrigger className="h-7 text-xs flex-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000, 500000, 1000000].map((b) => (
                  <SelectItem key={b} value={String(b)} className="text-xs">
                    {b} baud
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant={monitorOpen ? 'default' : 'outline'}
              onClick={toggleMonitor}
              disabled={!port}
              className="h-7 text-xs gap-1.5"
            >
              <Terminal className="w-3 h-3" /> {monitorOpen ? 'Stop' : 'Open'}
            </Button>
            {onSaveRecording && (
              <Button
                size="sm"
                variant={recording ? 'destructive' : 'outline'}
                onClick={toggleRecording}
                disabled={!monitorOpen}
                className="h-7 text-xs"
                title="Record the board's serial lines with their timing to a .sdevrec file"
              >
                {recording ? '■ Save recording' : '● Record'}
              </Button>
            )}
          </div>
          {recordings.length > 0 && onInsertCode && (
            <div className="flex flex-wrap gap-1 pt-1 text-[10px]">
              <span className="text-muted-foreground">Recordings:</span>
              {recordings.map((r) => (
                <button
                  key={r.name}
                  className="rounded border border-border/60 px-1.5 font-mono hover:border-primary"
                  title="Insert its readings as an sdev list (for oce_* modelling)"
                  onClick={() => onInsertCode(recordingAsSdev(parseRecording(r.content)))}
                >
                  {r.name} → list
                </button>
              ))}
            </div>
          )}
          {monitorOpen && (
            <div className="flex gap-1.5 pt-1">
              <input
                value={serialInput}
                onChange={(e) => setSerialInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSendSerial();
                }}
                placeholder="Send line to Serial…"
                className="h-7 flex-1 rounded border border-border/60 bg-background px-2 text-[11px] font-mono outline-none focus:border-primary"
              />
              <Button size="sm" variant="secondary" onClick={handleSendSerial} className="h-7 px-2 text-xs gap-1">
                <Send className="w-3 h-3" /> Send
              </Button>
            </div>
          )}
        </section>

        {/* Library Manager */}
        <section className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Libraries</label>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setLibrariesOpen((o) => !o)}
            className="h-7 w-full text-xs gap-1.5 justify-start"
          >
            <Library className="w-3 h-3" /> Library Manager (10,232 libraries)
          </Button>
          {librariesOpen && <HardwareLibraryManager board={board} usedInSketch={transpiled?.libraries ?? []} onInsertCode={onInsertCode} />}
        </section>
      </div>
    </div>
  );
}

function hex4(n: number): string {
  return n.toString(16).padStart(4, '0');
}
