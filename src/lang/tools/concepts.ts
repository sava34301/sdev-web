/**
 * Concept map (`src/lang/tools/concepts.ts`): which ideas a file uses, what
 * to learn next, and the "level up" view of a v1 file in v2.
 *
 * Detection is sdev (`lang/ide/concepts.sdev`): this bridge only reads the file
 * with the parser and passes on what it saw: node types, called names,
 * operators and token kinds. The v1 → v2 translation is the sdev-written
 * frontend (`lang/legacy/v1_frontend.sdev`).
 */
import { Lexer } from '../core/lexer';
import { Parser } from '../core/parser';
import { lazyModuleRunner } from '../runtime/sdev-module';
import SDEV_TEXT_SRC from '../../../lang/stdlib/v2/text.sdev?raw';
import SDEV_CONCEPTS_SRC from '../../../lang/ide/concepts.sdev?raw';
import SDEV_V1_FRONTEND_SRC from '../../../lang/legacy/v1_frontend.sdev?raw';

const conceptsRunner = lazyModuleRunner(SDEV_TEXT_SRC, SDEV_CONCEPTS_SRC);
const frontendRunner = lazyModuleRunner(SDEV_TEXT_SRC, SDEV_V1_FRONTEND_SRC);

export interface ConceptInfo {
  id: string;
  label: string;
  why: string;
  /** A short v1 example. */
  example: string;
}

/** What the parser saw in a file: node types, `call:<name>`, `op:<op>`, `tok:<kind>`. */
export function conceptFacts(source: string): string[] {
  const facts = new Set<string>();
  if (/^\s*#!sdev (v2|cortex)/.test(source)) return [];
  try {
    const tokens = new Lexer(source, { sourceLanguage: 'auto' }).tokenize();
    for (const t of tokens) if (t.type === 'PIPE' || t.type === 'TILDE') facts.add(`tok:${t.type}`);
    const ast = new Parser(tokens).parse();
    const seen = new Set<object>();
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || seen.has(node as object)) return;
      seen.add(node as object);
      if (Array.isArray(node)) { for (const n of node) walk(n); return; }
      const n = node as Record<string, unknown>;
      if (typeof n.type === 'string') {
        facts.add(n.type);
        if (n.type === 'CallExpr') {
          const callee = n.callee as { type?: string; name?: string } | undefined;
          if (callee?.type === 'Identifier' && callee.name) facts.add(`call:${callee.name}`);
        }
        if (typeof n.operator === 'string') facts.add(`op:${n.operator}`);
      }
      for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v);
    };
    walk(ast);
  } catch {
    // An unfinished file: the sdev side still reads its lines.
  }
  return [...facts];
}

/** Every concept, in teaching order. */
export function allConcepts(): ConceptInfo[] {
  const ids = conceptsRunner().call('concept_ids') as string[];
  return ids.map(conceptInfo);
}

export function conceptInfo(id: string): ConceptInfo {
  const [label, why, example] = conceptsRunner().call('ide_concept_info', id) as [string, string, string];
  return { id, label, why, example };
}

/** The concepts a file uses, in teaching order. */
export function detectConcepts(source: string): string[] {
  return conceptsRunner().call('ide_concepts', conceptFacts(source), source) as string[];
}

/** The next concept to learn, or null when every one is known. */
export function nextConcept(known: Iterable<string>): ConceptInfo | null {
  const id = conceptsRunner().callStr('ide_concept_next', [...known]);
  return id ? conceptInfo(id) : null;
}

/** The user's v1 file in sdev v2, translated by the sdev-written frontend. */
export function levelUp(source: string): string {
  const v2 = frontendRunner().callStr('v1_to_v2_source', source.replace(/\r\n/g, '\n'));
  return v2.trimStart().startsWith('#!sdev v2') ? v2 : `#!sdev v2\n${v2}`;
}

// ─── Progress, per user ──────────────────────────────────────────────

export interface ConceptProgress {
  /** concept id → when it was first seen and in how many files. */
  seen: Record<string, { first: string; files: string[] }>;
}

export const conceptStorageKey = (userId?: string | null) => `sdev.concepts:${userId || 'local'}`;

export function readProgress(raw: string | null): ConceptProgress {
  try {
    const p = raw ? JSON.parse(raw) : null;
    if (p && typeof p === 'object' && p.seen && typeof p.seen === 'object') return p as ConceptProgress;
  } catch { /* start over */ }
  return { seen: {} };
}

/** Adds what `file` uses; returns the same object when nothing changed. */
export function recordConcepts(progress: ConceptProgress, ids: string[], file: string, now = new Date()): ConceptProgress {
  let changed = false;
  const seen = { ...progress.seen };
  for (const id of ids) {
    const cur = seen[id];
    if (!cur) { seen[id] = { first: now.toISOString(), files: [file] }; changed = true; }
    else if (!cur.files.includes(file)) { seen[id] = { ...cur, files: [...cur.files, file].slice(-20) }; changed = true; }
  }
  return changed ? { seen } : progress;
}
