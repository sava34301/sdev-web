import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useDialects } from '@/hooks/useDialects';
import { presetList } from '@/lang/dialect/presets';
import type { DialectSpec } from '@/lang/dialect/spec';
import {
  coverage, editElif, editField, insertBlock, moveBlock, newBlock, printBlocks, readBlocks, removeBlock, setElse,
  type Block, type BlockDoc, type BlockKind, type BlockPath,
} from '@/lang/views/blocks';
import { dialectView, fromDialectEdit } from '@/lang/views/sync';

interface Props {
  code: string;
  onChange: (code: string) => void;
}

type View = 'blocks' | 'dialect';

const ADDABLE: { kind: BlockKind; label: string }[] = [
  { kind: 'say', label: 'say' },
  { kind: 'set', label: 'set' },
  { kind: 'if', label: 'if' },
  { kind: 'while', label: 'while' },
  { kind: 'foreach', label: 'for each' },
  { kind: 'func', label: 'to (function)' },
  { kind: 'return', label: 'return' },
  { kind: 'do', label: 'call' },
  { kind: 'comment', label: '# note' },
];

/**
 * One program, every view: the file's canonical v2 as editable blocks, and in
 * your personal dialect. Every edit writes canonical text back to the editor;
 * lines a view did not touch stay byte for byte as they were. Anything the
 * blocks cannot show stays an editable text island. Loaded only when opened;
 * the look is intentionally plain until the visual design is chosen.
 */
export function ProgramViewsPanel({ code, onChange }: Props) {
  const [view, setView] = useState<View>('blocks');
  const { dialects, activeSlug } = useDialects();
  const myDialect = useMemo<DialectSpec | null>(() => {
    if (!activeSlug) return null;
    return dialects.find((d) => d.meta.slug === activeSlug)
      ?? presetList().find((p) => p.spec.meta.slug === activeSlug)?.spec
      ?? null;
  }, [dialects, activeSlug]);

  const doc = useMemo(() => readBlocks(code), [code]);
  const cov = useMemo(() => coverage(doc), [doc]);
  const apply = (next: BlockDoc) => onChange(printBlocks(next));
  const tryApply = (make: () => BlockDoc) => {
    try { apply(make()); } catch { /* an edit the model refuses (e.g. a second statement in one field) */ }
  };

  return (
    <div className="flex h-full flex-col text-xs" data-testid="program-views-panel">
      <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">
        <span className="mr-auto font-semibold uppercase tracking-wide text-muted-foreground">Views</span>
        <button type="button" data-testid="views-tab-blocks" onClick={() => setView('blocks')}
          className={`rounded px-2 py-0.5 ${view === 'blocks' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}>Blocks</button>
        <button type="button" data-testid="views-tab-dialect" onClick={() => setView('dialect')} disabled={!myDialect}
          title={myDialect ? undefined : 'Choose a personal dialect to see the program in it'}
          className={`rounded px-2 py-0.5 disabled:opacity-40 ${view === 'dialect' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}>
          {myDialect ? myDialect.meta.name : 'Dialect'}
        </button>
      </div>

      {view === 'blocks' && (
        <div className="flex-1 overflow-auto p-2">
          <p className="mb-2 text-muted-foreground" data-testid="views-coverage">
            {cov.lines - cov.islandLines} of {cov.lines} lines as blocks
            {cov.islandLines > 0 ? ` · ${cov.islandLines} as text` : ''}. Edits write canonical sdev v2 back to the editor.
          </p>
          <BlockList blocks={doc.blocks} path={[]} doc={doc} apply={apply} tryApply={tryApply} />
          <AddMenu onAdd={(kind) => apply(insertBlock(doc, [doc.blocks.length], newBlock(kind)))} />
        </div>
      )}

      {view === 'dialect' && myDialect && (
        <DialectEditor code={code} spec={myDialect} onChange={onChange} />
      )}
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

interface ListProps {
  blocks: Block[];
  path: BlockPath;
  doc: BlockDoc;
  apply: (doc: BlockDoc) => void;
  tryApply: (make: () => BlockDoc) => void;
}

function BlockList({ blocks, path, doc, apply, tryApply }: ListProps) {
  return (
    <div className="flex flex-col gap-1">
      {blocks.map((b, i) => (
        <BlockCard key={i} block={b} path={[...path, i]} last={i === blocks.length - 1} doc={doc} apply={apply} tryApply={tryApply} />
      ))}
    </div>
  );
}

function Field({ label, value, onCommit, testId, wide = true }: {
  label?: string; value: string; onCommit: (v: string) => void; testId?: string; wide?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const multi = value.includes('\n');
  const common = {
    'data-testid': testId,
    spellCheck: false,
    value: draft ?? value,
    onFocus: () => setDraft(value),
    onBlur: () => { if (draft !== null && draft !== value) onCommit(draft); setDraft(null); },
    className: `rounded border border-border bg-background px-1 py-0.5 font-mono ${wide ? 'min-w-0 flex-1' : 'w-24'}`,
  };
  return (
    <span className={`flex items-start gap-1 ${wide ? 'min-w-0 flex-1' : ''}`}>
      {label && <span className="pt-0.5 font-semibold text-primary">{label}</span>}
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
        <Plus className="h-3 w-3" /> add
      </button>
      {open && (
        <div className="mt-1 flex flex-wrap gap-1">
          {ADDABLE.map((a) => (
            <button key={a.kind} type="button" data-testid={`views-add-${a.kind}`}
              className="rounded border border-border px-1.5 py-0.5 font-mono hover:bg-muted"
              onClick={() => { onAdd(a.kind); setOpen(false); }}>{a.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function Nested({ title, blocks, path, doc, apply, tryApply }: ListProps & { title?: ReactNode }) {
  return (
    <div className="mt-1 border-l-2 border-primary/30 pl-2">
      {title && <div className="mb-0.5 font-semibold text-primary">{title}</div>}
      <BlockList blocks={blocks} path={path} doc={doc} apply={apply} tryApply={tryApply} />
      <AddMenu onAdd={(kind) => apply(insertBlock(doc, [...path, blocks.length], newBlock(kind)))} />
    </div>
  );
}

function BlockCard({ block: b, path, last, doc, apply, tryApply }: {
  block: Block; path: BlockPath; last: boolean; doc: BlockDoc;
  apply: (doc: BlockDoc) => void; tryApply: (make: () => BlockDoc) => void;
}) {
  const idx = path[path.length - 1] as number;
  const set = (field: string) => (v: string) => tryApply(() => editField(doc, path, field, v));
  const id = path.join('-');
  const tools = (
    <span className="ml-auto flex shrink-0 gap-0.5 opacity-60 hover:opacity-100">
      <button type="button" aria-label="Move up" disabled={idx === 0} className="disabled:opacity-30"
        onClick={() => tryApply(() => moveBlock(doc, path, [...path.slice(0, -1), idx - 1]))}><ArrowUp className="h-3 w-3" /></button>
      <button type="button" aria-label="Move down" disabled={last} className="disabled:opacity-30"
        onClick={() => tryApply(() => moveBlock(doc, path, [...path.slice(0, -1), idx + 2]))}><ArrowDown className="h-3 w-3" /></button>
      <button type="button" aria-label="Remove" data-testid={`views-remove-${id}`}
        onClick={() => apply(removeBlock(doc, path))}><Trash2 className="h-3 w-3" /></button>
    </span>
  );
  const row = (children: ReactNode) => (
    <div className="flex items-start gap-1 rounded border border-border bg-card px-1.5 py-1" data-testid={`views-block-${id}`} data-kind={b.kind}>
      {children}
      {tools}
    </div>
  );

  switch (b.kind) {
    case 'blank': return <div className="h-2" />;
    case 'comment': return row(<Field label="#" value={b.text} onCommit={set('text')} testId={`views-field-${id}-text`} />);
    case 'island':
      return row(
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-muted-foreground">text</span>
          <Field value={b.lines.join('\n')} onCommit={(v) => tryApply(() => editField(doc, path, 'lines', v.split('\n')))} testId={`views-field-${id}-lines`} />
        </span>,
      );
    case 'say': return row(<Field label="say" value={b.expr} onCommit={set('expr')} testId={`views-field-${id}-expr`} />);
    case 'set':
      return row(<>
        <Field label="set" value={b.target} onCommit={set('target')} wide={false} testId={`views-field-${id}-target`} />
        <Field label="to" value={b.expr} onCommit={set('expr')} testId={`views-field-${id}-expr`} />
      </>);
    case 'return': return row(<Field label="return" value={b.expr ?? ''} onCommit={(v) => tryApply(() => editField(doc, path, 'expr', v === '' ? null : v))} testId={`views-field-${id}-expr`} />);
    case 'throw': return row(<Field label="throw" value={b.expr} onCommit={set('expr')} />);
    case 'break': case 'continue': return row(<span className="font-semibold text-primary">{b.kind}</span>);
    case 'use': return row(<Field label="use" value={b.path} onCommit={set('path')} />);
    case 'do': return row(<Field label="do" value={b.expr} onCommit={set('expr')} testId={`views-field-${id}-expr`} />);
    case 'if':
      return (
        <div data-kind="if">
          {row(<Field label="if" value={b.cond} onCommit={set('cond')} testId={`views-field-${id}-cond`} />)}
          <Nested blocks={b.then} path={[...path, 'then']} doc={doc} apply={apply} tryApply={tryApply} />
          {b.elifs.map((e, n) => (
            <div key={n}>
              <div className="flex items-center gap-1 px-1.5">
                <Field label="else if" value={e.cond} onCommit={(v) => tryApply(() => editElif(doc, path, n, v))} />
              </div>
              <Nested blocks={e.body} path={[...path, `elif:${n}`]} doc={doc} apply={apply} tryApply={tryApply} />
            </div>
          ))}
          {b.else
            ? <Nested title="else" blocks={b.else} path={[...path, 'else']} doc={doc} apply={apply} tryApply={tryApply} />
            : <button type="button" className="ml-2 text-muted-foreground hover:underline"
                onClick={() => tryApply(() => setElse(doc, path, true))}>+ else</button>}
        </div>
      );
    case 'while':
      return <div>{row(<Field label="while" value={b.cond} onCommit={set('cond')} />)}<Nested blocks={b.body} path={[...path, 'body']} doc={doc} apply={apply} tryApply={tryApply} /></div>;
    case 'foreach':
      return (
        <div>
          {row(<>
            <Field label="for each" value={b.name} onCommit={set('name')} wide={false} />
            <Field label="in" value={b.iter} onCommit={set('iter')} />
          </>)}
          <Nested blocks={b.body} path={[...path, 'body']} doc={doc} apply={apply} tryApply={tryApply} />
        </div>
      );
    case 'func':
      return (
        <div>
          {row(<>
            <Field label="to" value={b.name} onCommit={set('name')} wide={false} />
            <Field label="with" value={b.params.join(' ')}
              onCommit={(v) => tryApply(() => editField(doc, path, 'params', v.trim() ? v.trim().split(/\s+/) : []))} />
          </>)}
          <Nested blocks={b.body} path={[...path, 'body']} doc={doc} apply={apply} tryApply={tryApply} />
        </div>
      );
    case 'kind':
      return (
        <div>
          {row(<>
            <Field label="kind" value={b.name} onCommit={set('name')} wide={false} />
            <Field label="extends" value={b.parent ?? ''} onCommit={(v) => tryApply(() => editField(doc, path, 'parent', v.trim() || null))} wide={false} />
          </>)}
          <Nested blocks={b.body} path={[...path, 'body']} doc={doc} apply={apply} tryApply={tryApply} />
        </div>
      );
    case 'attempt':
      return (
        <div>
          {row(<span className="font-semibold text-primary">attempt</span>)}
          <Nested blocks={b.body} path={[...path, 'body']} doc={doc} apply={apply} tryApply={tryApply} />
          {b.rescueName !== null && (
            <Nested title={<span className="flex items-center gap-1">rescue <Field value={b.rescueName} onCommit={set('rescueName')} wide={false} /></span>}
              blocks={b.rescue} path={[...path, 'rescue']} doc={doc} apply={apply} tryApply={tryApply} />
          )}
        </div>
      );
  }
}
