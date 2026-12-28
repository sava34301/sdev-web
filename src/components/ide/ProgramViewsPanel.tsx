import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, ArrowRightFromLine, Box, Cog, FileText, GitFork, Loader2, LogOut, Monitor,
  Play, Plug, Plus, Repeat, ShieldCheck, SkipForward, StickyNote, Trash2, Zap, LayoutTemplate,
} from 'lucide-react';
import { useDialects } from '@/hooks/useDialects';
import { presetList } from '@/lang/dialect/presets';
import type { DialectSpec } from '@/lang/dialect/spec';
import {
  coverage, editElif, editField, insertBlock, moveBlock, newBlock, printBlocks, readBlocks, removeBlock, setElse,
  type Block, type BlockDoc, type BlockKind, type BlockPath,
} from '@/lang/views/blocks';
import { lookInside, seenAt, type BlockSeen, type InsideReport } from '@/lang/views/inside';
import { dialectView, fromDialectEdit } from '@/lang/views/sync';

interface Props {
  code: string;
  onChange: (code: string) => void;
}

type View = 'inside' | 'dialect';

const ADDABLE: { kind: BlockKind; label: string }[] = [
  { kind: 'set', label: 'box' },
  { kind: 'say', label: 'screen' },
  { kind: 'if', label: 'fork' },
  { kind: 'foreach', label: 'for each' },
  { kind: 'while', label: 'repeat' },
  { kind: 'func', label: 'machine' },
  { kind: 'return', label: 'output' },
  { kind: 'do', label: 'action' },
  { kind: 'comment', label: 'note' },
];

/** Each part of the app: its name, icon and colour. */
const PART: Record<string, { name: string; icon: typeof Box; tone: string }> = {
  set: { name: 'box', icon: Box, tone: 'border-sky-500/50 bg-sky-500/5 text-sky-600 dark:text-sky-400' },
  say: { name: 'screen', icon: Monitor, tone: 'border-emerald-500/50 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400' },
  if: { name: 'fork', icon: GitFork, tone: 'border-amber-500/50 bg-amber-500/5 text-amber-600 dark:text-amber-400' },
  foreach: { name: 'loop', icon: Repeat, tone: 'border-violet-500/50 bg-violet-500/5 text-violet-600 dark:text-violet-400' },
  while: { name: 'loop', icon: Repeat, tone: 'border-violet-500/50 bg-violet-500/5 text-violet-600 dark:text-violet-400' },
  func: { name: 'machine', icon: Cog, tone: 'border-rose-500/50 bg-rose-500/5 text-rose-600 dark:text-rose-400' },
  kind: { name: 'blueprint', icon: LayoutTemplate, tone: 'border-blue-500/50 bg-blue-500/5 text-blue-600 dark:text-blue-400' },
  attempt: { name: 'safety net', icon: ShieldCheck, tone: 'border-teal-500/50 bg-teal-500/5 text-teal-600 dark:text-teal-400' },
  return: { name: 'output', icon: ArrowRightFromLine, tone: 'border-rose-500/40 bg-rose-500/5 text-rose-600 dark:text-rose-400' },
  throw: { name: 'alarm', icon: AlertTriangle, tone: 'border-red-500/50 bg-red-500/5 text-red-600 dark:text-red-400' },
  use: { name: 'plugged in', icon: Plug, tone: 'border-slate-500/40 bg-slate-500/5 text-slate-600 dark:text-slate-300' },
  do: { name: 'action', icon: Zap, tone: 'border-orange-500/40 bg-orange-500/5 text-orange-600 dark:text-orange-400' },
  break: { name: 'leave the loop', icon: LogOut, tone: 'border-violet-500/40 bg-violet-500/5 text-violet-600 dark:text-violet-400' },
  continue: { name: 'next turn', icon: SkipForward, tone: 'border-violet-500/40 bg-violet-500/5 text-violet-600 dark:text-violet-400' },
  comment: { name: 'note', icon: StickyNote, tone: 'border-yellow-500/50 bg-yellow-400/10 text-yellow-700 dark:text-yellow-300' },
  island: { name: 'text part', icon: FileText, tone: 'border-border bg-muted/40 text-muted-foreground' },
};

const times = (n: number) => `${n}×`;

/**
 * One program, every view. "Inside the app" shows the open program as the
 * inside of the app it makes — boxes holding values, screens showing lines,
 * forks, loops and machines — editable in place; "Look inside" runs it in the
 * v2 engine and puts what each part held on it. The dialect tab shows the
 * same program in your personal dialect. Every edit writes canonical v2 back
 * to the editor and changes only the lines it touched; what the view cannot
 * show stays an editable text part. Loaded only when opened.
 */
export function ProgramViewsPanel({ code, onChange }: Props) {
  const [view, setView] = useState<View>('inside');
  const { dialects, activeSlug } = useDialects();
  const myDialect = useMemo<DialectSpec | null>(() => {
    if (!activeSlug) return null;
    return dialects.find((d) => d.meta.slug === activeSlug)
      ?? presetList().find((p) => p.spec.meta.slug === activeSlug)?.spec
      ?? null;
  }, [dialects, activeSlug]);

  const doc = useMemo(() => readBlocks(code), [code]);
  const cov = useMemo(() => coverage(doc), [doc]);
  const [look, setLook] = useState<{ code: string; report: InsideReport } | null>(null);
  const [looking, setLooking] = useState(false);
  // Values belong to the program they were seen in; after an edit they are shown faded until the next look.
  const stale = look !== null && look.code !== code;
  const report = look?.report ?? null;

  const apply = (next: BlockDoc) => onChange(printBlocks(next));
  const tryApply = (make: () => BlockDoc) => {
    try { apply(make()); } catch { /* an edit the model refuses (e.g. a second statement in one field) */ }
  };
  const lookNow = async () => {
    setLooking(true);
    try {
      const { runWasm } = await import('@/lang-bridge/wasm-runtime');
      const r = await lookInside(doc, (src) => runWasm(src));
      setLook({ code, report: r });
    } finally {
      setLooking(false);
    }
  };

  const ctx: Ctx = { doc, apply, tryApply, report: stale ? null : report, faded: stale ? report : null };

  return (
    <div className="flex h-full flex-col text-xs" data-testid="program-views-panel">
      <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">
        <button type="button" data-testid="views-tab-inside" onClick={() => setView('inside')}
          className={`rounded px-2 py-0.5 ${view === 'inside' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}>Inside the app</button>
        <button type="button" data-testid="views-tab-dialect" onClick={() => setView('dialect')} disabled={!myDialect}
          title={myDialect ? undefined : 'Choose a personal dialect to see the program in it'}
          className={`rounded px-2 py-0.5 disabled:opacity-40 ${view === 'dialect' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}>
          {myDialect ? myDialect.meta.name : 'Dialect'}
        </button>
      </div>

      {view === 'inside' && (
        <div className="flex-1 overflow-auto p-2">
          <div className="mb-2 flex items-center gap-2">
            <button type="button" data-testid="views-look" onClick={lookNow} disabled={looking}
              className="flex items-center gap-1 rounded bg-primary px-2 py-1 font-semibold text-primary-foreground disabled:opacity-60">
              {looking ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
              {look ? 'Look again' : 'Look inside'}
            </button>
            <span className="text-muted-foreground" data-testid="views-coverage">
              {cov.lines - cov.islandLines} of {cov.lines} lines as parts{cov.islandLines > 0 ? ` · ${cov.islandLines} as text` : ''}
            </span>
          </div>
          {look && <AppScreen report={look.report} stale={stale} />}
          <PartList blocks={doc.blocks} path={[]} ctx={ctx} />
          <AddMenu onAdd={(kind) => apply(insertBlock(doc, [doc.blocks.length], newBlock(kind)))} />
        </div>
      )}

      {view === 'dialect' && myDialect && (
        <DialectEditor code={code} spec={myDialect} onChange={onChange} />
      )}
    </div>
  );
}

/** The app's own screen: everything the program printed on the last look. */
function AppScreen({ report, stale }: { report: InsideReport; stale: boolean }) {
  return (
    <div className={`mb-3 overflow-hidden rounded-lg border-2 border-foreground/20 ${stale ? 'opacity-50' : ''}`} data-testid="views-app-screen">
      <div className="flex items-center gap-1 bg-foreground/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /><span className="h-1.5 w-1.5 rounded-full bg-amber-400" /><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        <span className="ml-1">the app{stale ? ' · before your last edit' : ''}</span>
      </div>
      <pre className="max-h-40 overflow-auto bg-zinc-950 p-2 font-mono text-[11px] leading-snug text-emerald-300">
        {report.output.length ? report.output.join('\n') : '(nothing shown)'}
      </pre>
      {report.error && <div className="bg-red-500/10 px-2 py-1 text-red-600 dark:text-red-400" data-testid="views-app-error">stopped: {report.error}</div>}
    </div>
  );
}

function DialectEditor({ code, spec, onChange }: { code: string; spec: DialectSpec; onChange: (code: string) => void }) {
  const shown = useMemo(() => dialectView(code, spec), [code, spec]);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? shown;
  return (
    <div className="flex flex-1 flex-col gap-2 p-2">
      <p className="text-muted-foreground">
        The same program in {spec.meta.name}. Apply turns your changes into canonical sdev; lines you did not change stay exactly as they were.
      </p>
      <textarea
        data-testid="views-dialect-text"
        className="min-h-[16rem] flex-1 rounded border border-border bg-background p-2 font-mono text-xs"
        spellCheck={false}
        value={text}
        onChange={(e) => setDraft(e.target.value)}
      />
      <div className="flex gap-2">
        <button type="button" data-testid="views-dialect-apply" disabled={draft === null || draft === shown}
          className="rounded bg-primary px-3 py-1 text-primary-foreground disabled:opacity-40"
          onClick={() => { if (draft !== null) onChange(fromDialectEdit(code, draft, spec)); setDraft(null); }}>
          Apply
        </button>
        <button type="button" disabled={draft === null} className="rounded px-3 py-1 hover:bg-muted disabled:opacity-40"
          onClick={() => setDraft(null)}>Discard</button>
      </div>
    </div>
  );
}

interface Ctx {
  doc: BlockDoc;
  apply: (doc: BlockDoc) => void;
  tryApply: (make: () => BlockDoc) => void;
  /** values from a look at this exact program */
  report: InsideReport | null;
  /** values from a look before the last edit (shown faded) */
  faded: InsideReport | null;
}

function PartList({ blocks, path, ctx }: { blocks: Block[]; path: BlockPath; ctx: Ctx }) {
  return (
    <div className="flex flex-col gap-1.5">
      {blocks.map((b, i) => (
        <Part key={i} block={b} path={[...path, i]} last={i === blocks.length - 1} ctx={ctx} />
      ))}
    </div>
  );
}

function Field({ label, value, onCommit, testId, wide = true, mono = true }: {
  label?: string; value: string; onCommit: (v: string) => void; testId?: string; wide?: boolean; mono?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const multi = value.includes('\n');
  const common = {
    'data-testid': testId,
    spellCheck: false,
    value: draft ?? value,
    onFocus: () => setDraft(value),
    onBlur: () => { if (draft !== null && draft !== value) onCommit(draft); setDraft(null); },
    className: `rounded border border-border/70 bg-background px-1 py-0.5 text-foreground ${mono ? 'font-mono' : ''} ${wide ? 'w-0 min-w-0 flex-1' : 'w-20'}`,
  };
  return (
    <span className={`flex items-start gap-1 ${wide ? 'min-w-[6rem] flex-1' : ''}`}>
      {label && <span className="pt-0.5 font-medium">{label}</span>}
      {multi
        ? <textarea {...common} rows={value.split('\n').length} onChange={(e) => setDraft(e.target.value)} />
        : <input {...common} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />}
    </span>
  );
}

function AddMenu({ onAdd }: { onAdd: (kind: BlockKind) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1">
      <button type="button" className="flex items-center gap-1 rounded px-1 py-0.5 text-muted-foreground hover:bg-muted"
        onClick={() => setOpen((o) => !o)} data-testid="views-add">
        <Plus className="h-3 w-3" /> add a part
      </button>
      {open && (
        <div className="mt-1 flex flex-wrap gap-1">
          {ADDABLE.map((a) => {
            const P = PART[a.kind];
            const Icon = P.icon;
            return (
              <button key={a.kind} type="button" data-testid={`views-add-${a.kind}`}
                className={`flex items-center gap-1 rounded border px-1.5 py-0.5 ${P.tone}`}
                onClick={() => { onAdd(a.kind); setOpen(false); }}><Icon className="h-3 w-3" />{a.label}</button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The parts inside a part (a machine's insides, a loop's turn, a lane of a fork). */
function Inside({ title, blocks, path, ctx, tone = 'border-border' }: { title?: ReactNode; blocks: Block[]; path: BlockPath; ctx: Ctx; tone?: string }) {
  return (
    <div className={`mt-1 rounded-md border border-dashed ${tone} p-1.5`}>
      {title && <div className="mb-1 flex items-center gap-1 font-medium">{title}</div>}
      <PartList blocks={blocks} path={path} ctx={ctx} />
      <AddMenu onAdd={(kind) => ctx.apply(insertBlock(ctx.doc, [...path, blocks.length], newBlock(kind)))} />
    </div>
  );
}

/** A small badge: how often something happened on the last look. */
function Count({ n, label, testId }: { n?: number; label: string; testId?: string }) {
  if (n === undefined) return null;
  return <span className="shrink-0 whitespace-nowrap rounded-full bg-foreground/10 px-1.5 text-[10px] text-foreground" data-testid={testId}>{label} {times(n)}</span>;
}

/** Values a box held (or a loop's items), newest last. */
function Values({ seen, testId }: { seen?: BlockSeen; testId?: string }) {
  if (!seen || seen.values.length === 0) return null;
  const vals = seen.values;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1" data-testid={testId}>
      {vals.slice(0, -1).map((v, i) => (
        <span key={i} className="rounded bg-foreground/5 px-1 font-mono text-[10px] text-muted-foreground line-through decoration-foreground/30">{v}</span>
      ))}
      <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground shadow-sm ring-1 ring-foreground/20">{vals[vals.length - 1]}</span>
      {seen.count > vals.length && <span className="text-[10px] text-muted-foreground">(+{seen.count - vals.length} earlier)</span>}
    </div>
  );
}

function Part({ block: b, path, last, ctx }: { block: Block; path: BlockPath; last: boolean; ctx: Ctx }) {
  const { doc, apply, tryApply } = ctx;
  const idx = path[path.length - 1] as number;
  const set = (field: string) => (v: string) => tryApply(() => editField(doc, path, field, v));
  const id = path.join('-');
  const seen = seenAt(ctx.report, path) ?? seenAt(ctx.faded, path);
  const fadedSeen = !seenAt(ctx.report, path) && !!seenAt(ctx.faded, path);
  const P = PART[b.kind] ?? PART.do;
  const Icon = P.icon;

  if (b.kind === 'blank') return <div className="h-1.5" />;

  const tools = (
    <span className="ml-auto flex shrink-0 gap-0.5 text-muted-foreground opacity-50 hover:opacity-100">
      <button type="button" aria-label="Move up" disabled={idx === 0} className="disabled:opacity-30"
        onClick={() => tryApply(() => moveBlock(doc, path, [...path.slice(0, -1), idx - 1]))}><ArrowUp className="h-3 w-3" /></button>
      <button type="button" aria-label="Move down" disabled={last} className="disabled:opacity-30"
        onClick={() => tryApply(() => moveBlock(doc, path, [...path.slice(0, -1), idx + 2]))}><ArrowDown className="h-3 w-3" /></button>
      <button type="button" aria-label="Remove" data-testid={`views-remove-${id}`}
        onClick={() => apply(removeBlock(doc, path))}><Trash2 className="h-3 w-3" /></button>
    </span>
  );

  /** The part's card: a coloured frame with its icon and name. */
  const card = (head: ReactNode, body?: ReactNode, extra = '') => (
    <div className={`rounded-lg border ${P.tone} px-1.5 py-1 ${extra}`} data-testid={`views-block-${id}`} data-kind={b.kind} data-part={P.name}>
      <div className="flex items-start gap-1">
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-label={P.name} />
        <span className="flex min-w-0 flex-1 flex-wrap items-start gap-1">{head}</span>
        {tools}
      </div>
      {body && <div className={fadedSeen ? 'opacity-50' : ''}>{body}</div>}
    </div>
  );

  switch (b.kind) {
    case 'comment':
      return card(<Field value={b.text.replace(/^ /, '')} mono={false}
        onCommit={(v) => tryApply(() => editField(doc, path, 'text', (b.text.startsWith(' ') ? ' ' : '') + v))} testId={`views-field-${id}-text`} />, undefined, 'rotate-[-0.4deg] shadow-sm');
    case 'island':
      return card(
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[10px] uppercase tracking-wide">text part — shown as written</span>
          <Field value={b.lines.join('\n')} onCommit={(v) => tryApply(() => editField(doc, path, 'lines', v.split('\n')))} testId={`views-field-${id}-lines`} />
        </span>,
      );
    case 'set':
      // a box: the name on its tab, the value inside
      return (
        <div className="pt-2" data-kind="set">
          <div className={`relative rounded-lg border-2 ${P.tone} px-1.5 pb-1 pt-4`} data-testid={`views-block-${id}`} data-part="box">
            <span className="absolute -top-2.5 left-2 flex items-center gap-1 rounded-t-md border-2 border-b-0 border-inherit bg-background px-1">
              <Icon className="h-3 w-3" />
              <Field value={b.target} onCommit={set('target')} wide={false} testId={`views-field-${id}-target`} />
            </span>
            <div className="flex flex-wrap items-start gap-1">
              <Field label="holds" value={b.expr} onCommit={set('expr')} testId={`views-field-${id}-expr`} />
              <Count n={seen && seen.count > 1 ? seen.count : undefined} label="set" />
              {tools}
            </div>
            <div className={fadedSeen ? 'opacity-50' : ''}><Values seen={seen} testId={`views-seen-${id}`} /></div>
          </div>
        </div>
      );
    case 'say':
      // a screen: what it shows, and the lines it showed
      return card(
        <Field label="shows" value={b.expr} onCommit={set('expr')} testId={`views-field-${id}-expr`} />,
        seen && seen.values.length > 0 && (
          <pre className="mt-1 max-h-24 overflow-auto rounded bg-zinc-950 px-1.5 py-1 font-mono text-[10px] leading-snug text-emerald-300" data-testid={`views-seen-${id}`}>
            {seen.values.join('\n')}
          </pre>
        ),
      );
    case 'return': return card(<Field label="gives back" value={b.expr ?? ''} onCommit={(v) => tryApply(() => editField(doc, path, 'expr', v === '' ? null : v))} testId={`views-field-${id}-expr`} />);
    case 'throw': return card(<Field label="raise the alarm" value={b.expr} onCommit={set('expr')} />);
    case 'break': case 'continue': return card(<span className="font-medium">{P.name}</span>);
    case 'use': return card(<Field label="uses" value={b.path} onCommit={set('path')} />);
    case 'do': return card(<Field label="does" value={b.expr} onCommit={set('expr')} testId={`views-field-${id}-expr`} />);
    case 'if': {
      const br = seen?.branches ?? {};
      const lane = (n: number) => (seen ? br[n] ?? 0 : undefined);
      return card(
        <Field label="is" value={b.cond} onCommit={set('cond')} testId={`views-field-${id}-cond`} />,
        <>
          <Inside title={<>yes <Count n={lane(0)} label="taken" testId={`views-lane-${id}-0`} /></>} blocks={b.then} path={[...path, 'then']} ctx={ctx} tone="border-emerald-500/50" />
          {b.elifs.map((e, n) => (
            <Inside key={n} tone="border-amber-500/60"
              title={<><Field label="or else, is" value={e.cond} onCommit={(v) => tryApply(() => editElif(doc, path, n, v))} /><Count n={lane(n + 1)} label="taken" /></>}
              blocks={e.body} path={[...path, `elif:${n}`]} ctx={ctx} />
          ))}
          {b.else
            ? <Inside title={<>otherwise <Count n={lane(-1)} label="taken" testId={`views-lane-${id}-else`} /></>} blocks={b.else} path={[...path, 'else']} ctx={ctx} tone="border-rose-500/50" />
            : <button type="button" className="ml-1 mt-1 text-muted-foreground hover:underline" onClick={() => tryApply(() => setElse(doc, path, true))}>+ otherwise</button>}
        </>,
      );
    }
    case 'foreach':
      return card(
        <>
          <Field label="for each" value={b.name} onCommit={set('name')} wide={false} />
          <Field label="in" value={b.iter} onCommit={set('iter')} />
          <Count n={seen?.count} label="turns" testId={`views-turns-${id}`} />
        </>,
        <>
          <Values seen={seen} testId={`views-seen-${id}`} />
          <Inside title="each turn" blocks={b.body} path={[...path, 'body']} ctx={ctx} tone="border-violet-500/50" />
        </>,
      );
    case 'while':
      return card(
        <>
          <Field label="repeat while" value={b.cond} onCommit={set('cond')} />
          <Count n={seen?.count} label="turns" testId={`views-turns-${id}`} />
        </>,
        <Inside title="each turn" blocks={b.body} path={[...path, 'body']} ctx={ctx} tone="border-violet-500/50" />,
      );
    case 'func':
      return card(
        <>
          <Field value={b.name} onCommit={set('name')} wide={false} />
          <Field label="takes" value={b.params.join(' ')}
            onCommit={(v) => tryApply(() => editField(doc, path, 'params', v.trim() ? v.trim().split(/\s+/) : []))} />
          <Count n={seen?.count} label="used" testId={`views-calls-${id}`} />
        </>,
        <Inside title="inside the machine" blocks={b.body} path={[...path, 'body']} ctx={ctx} tone="border-rose-500/50" />,
        'shadow-sm',
      );
    case 'kind':
      return card(
        <>
          <Field value={b.name} onCommit={set('name')} wide={false} />
          <Field label="based on" value={b.parent ?? ''} onCommit={(v) => tryApply(() => editField(doc, path, 'parent', v.trim() || null))} wide={false} />
        </>,
        <Inside title="what every one of them can do" blocks={b.body} path={[...path, 'body']} ctx={ctx} tone="border-blue-500/50" />,
        'border-dashed',
      );
    case 'attempt':
      return card(
        <span className="font-medium">try this</span>,
        <>
          <Inside blocks={b.body} path={[...path, 'body']} ctx={ctx} tone="border-teal-500/50" />
          {b.rescueName !== null && (
            <Inside title={<>if it fails, <Field label="the problem is" value={b.rescueName} onCommit={set('rescueName')} wide={false} /></>}
              blocks={b.rescue} path={[...path, 'rescue']} ctx={ctx} tone="border-red-500/50" />
          )}
        </>,
      );
  }
}
