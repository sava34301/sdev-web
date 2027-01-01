/**
 * The understanding agent.
 *
 * Sits in front of the lexer, the parser and the code generator on EVERY
 * entry point (web IDE, CLI, WASM bridge). It reads the whole file, works out
 * what the author meant and hands canonical sdev to the untouched compiler.
 *
 *   user source -> [directives] -> [rules + memory] -> [AI brain] -> canonical sdev
 *
 * Turn it off per file with `!#agent:off`, choose where the AI runs with
 * `!#agent:local` / `!#agent:online`.
 */
import { hasClassicShapes, desugarClassicShapes } from '@/lang/core/shapes';
import { scanDirectives, type AgentMode, type BrainMode } from './directives';
import { repair, closeBlocks, pairClosers } from './repair';
import { senseFile, parses, unknownNames, parseError, isCortexSource, isPureCortexSource } from './sense';
import {
  compileCortexFlexible,
  hasCortexSyntax,
  translateCortexOrMixedToNormalSdev,
} from '../cortex/mixed';
import { think, online, brainSettings, resetBrainStatus } from './brain';
import {
  sdevUnderstand,
  isAiDialect,
  aiToSdev,
  sdevCloseBlocks,
  sdevIsRequest,
  sdevBrainCandidateScore,
  sdevBrainNeedsOnlineFallback,
  sdevReconsiderBrainMode,
  sdevMemoryApplyLines,
} from './sdev-engine';
import {
  loadMemory, saveMemory, memoryWordMap, rememberWord, rememberLine,
  learnFromProgram, type AgentMemory, understandKey, recallResult, rememberResult,
} from './memory';
import type { UnderstandOptions, UnderstandResult } from './types';
import { maskShapes, unmaskShapes, type MaskedShapes } from './shapes';
import { maskBoardBlocks, unmaskBoardBlocks, withoutBoardBlocks, readBoardPieces, type BoardPiece } from './boards';
import { BOARD_GUIDE, findBoardSpans, unknownBoardLines, readBoardBlock } from '../hardware/understand';
import { CANONICAL as CANONICAL_WORDS, type Intent } from './vocabulary';

export * from './types';
export * from './directives';
export * from './memory';
export * from './promote';
export { senseFile, parses, unknownNames, definedNames, builtinNames, wordsNeedReading, isCortexSource, isPureCortexSource } from './sense';
export { repair } from './repair';
export { VOCABULARY, CANONICAL } from './vocabulary';
export type { Intent } from './vocabulary';

function knownNames(memory: AgentMemory): Set<string> {
  return new Set(Object.keys(memory.names));
}

function applyMemoryLines(source: string, memory: AgentMemory): { source: string; hit: boolean } {
  return sdevMemoryApplyLines(source, memory.lines) ?? { source, hit: false };
}

interface Prepared {
  mode: AgentMode;
  brain: BrainMode;
  learn: boolean;
  stripped: string;
  memory: AgentMemory;
  /** hardware board blocks set aside while reading (see ./boards.ts) */
  boards: BoardPiece[];
  /** shape blocks and views set aside while reading (see ./shapes.ts) */
  shapes: MaskedShapes;
  /** the file as written, board blocks included */
  original: string;
}

function begin(source: string, opts: UnderstandOptions): Prepared {
  const directives = scanDirectives(source);
  const mode: AgentMode = directives.mode ?? opts.mode ?? 'auto';
  const brain: BrainMode = directives.brain ?? opts.brain ?? 'auto';
  const learn = directives.learn ?? opts.learn ?? true;
  // sdev:ai files are translated to canonical sdev before anything else reads them
  const original = isAiDialect(source) ? aiToSdev(source) : directives.source;
  // Board blocks are firmware for the hardware transpiler, not sdev to read.
  const { source: unboarded, blocks: boards } = maskBoardBlocks(original);
  // Shape blocks are memory layouts: also set aside, so reading never touches them.
  const shapes = maskShapes(unboarded);
  const stripped = shapes.source;
  const memory = loadMemory();
  // Saved readings from an older understander may be wrong — start them over.
  if (memory.agent !== AGENT_VERSION) {
    memory.lines = {};
    memory.results = {};
    memory.agent = AGENT_VERSION;
    saveMemory(memory);
  }
  if (opts.fresh) {
    for (const line of stripped.split('\n')) {
      const k = line.trim();
      if (k && memory.lines[k]) delete memory.lines[k];
    }
  }
  return { mode, brain, learn, stripped, memory, boards, shapes, original };
}

/**
 * Shapes are deliberate memory layouts: when the shapes themselves are wrong
 * (a missing field, a bad type, a name used two ways), the author must see
 * that message, so the file is left as written rather than "repaired".
 */
function shapeMistake(source: string): boolean {
  if (!hasClassicShapes(source)) return false;
  try { desugarClassicShapes(source); return false; } catch { return true; }
}

/** Shape names (and their stand-in calls) count as defined while the file is read. */
function withShapeNames(opts: UnderstandOptions, prep: Prepared): UnderstandOptions {
  if (!prep.shapes.names.length) return opts;
  return { ...opts, projectNames: [...(opts.projectNames ?? []), ...prep.shapes.names] };
}

/** The reading with shapes and board blocks back; null when the shapes did not survive it. */
function putBack(prep: Prepared, source: string, boardTexts?: string[]): string | null {
  const shaped = unmaskShapes(source, prep.shapes);
  return shaped === null ? null : unmaskBoardBlocks(shaped, prep.boards, boardTexts);
}

const SHAPES_KEPT = { line: 0, from: '', to: '', why: 'the reading did not keep the shapes intact — your file was kept as written', source: 'rules' as const };

function skip(source: string, mode: AgentMode): UnderstandResult {
  return { source, changed: false, mode, notes: [], learned: {}, unresolved: [], brainUsed: 'none' };
}

/** A dialect's own words are things the agent must also understand. */
function dialectWordMap(opts: UnderstandOptions): Map<string, Intent> {
  const map = new Map<string, Intent>();
  const canonicalToIntent = new Map<string, Intent>();
  for (const [intent, word] of Object.entries(CANONICAL_WORDS) as [Intent, string][]) {
    canonicalToIntent.set(word, intent);
  }
  const names = opts.dialect?.names ?? {};
  const synonyms = opts.dialect?.synonyms ?? {};
  for (const [canonical, word] of Object.entries(names)) {
    const intent = canonicalToIntent.get(canonical);
    if (intent && word) map.set(word.toLowerCase(), intent);
  }
  for (const [canonical, list] of Object.entries(synonyms)) {
    const intent = canonicalToIntent.get(canonical);
    if (!intent) continue;
    for (const word of list ?? []) map.set(word.toLowerCase(), intent);
  }
  return map;
}

/** Bumped whenever the understander changes how it reads files, so saved readings from older versions are never reused. */
export const AGENT_VERSION = 'u10';

/** Which engine produced the last rule rewrite. */
export let lastEngine: 'sdev' | 'ts' = 'ts';
export { sdevUnderstand, isAiDialect, aiToSdev, sdevToAi, sdevDefinedNames, sdevProjectNames, sdevCloseBlocks, sdevCloseAiBraces, sdevCheckBlocks } from './sdev-engine';

/**
 * A file that is a request in plain words ("make a window that is a
 * calculator") is not code to repair — it is a program to write. Rules would
 * only mangle it, so it goes straight to the brain.
 */
export function isRequest(source: string): boolean {
  return sdevIsRequest(source) ?? false;
}

function runRules(prep: Prepared, opts: UnderstandOptions) {
  // sdev Cortex (unlabelled, mixed-version, or a pure module let through by translateCortex)
  // translates straight to canonical normal sdev (v1) — never forcing v2 unless `#!sdev v2` / `target: 'v2'`.
  // A program without any Cortex goes to the ordinary rules, which keep working code as written.
  if (hasCortexSyntax(prep.stripped)) {
    const wantsV2 = opts.target === 'v2' || /^\s*#!sdev\s+v2\b/m.test(prep.stripped);
    if (wantsV2) {
      const cx = compileCortexFlexible({
        file: opts.file ?? 'main.sdev',
        source: prep.stripped,
        readFile: opts.readFile,
        allowMissingHeader: true,
      });
      if (cx.ok && cx.v2) {
        return {
          done: true as const,
          source: cx.v2,
          sense: { parses: true, suspicious: false, reasons: [], working: true },
          learned: {} as Record<string, Intent>,
          notes: [{ line: 1, from: 'sdev Cortex', to: 'sdev v2', why: 'understood Cortex module for v2 target', source: 'rules' as const }],
          unresolved: [] as number[],
        };
      }
    }
    const normalSdev = translateCortexOrMixedToNormalSdev(prep.stripped, {
      file: opts.file,
      readFile: opts.readFile,
    });
    const projectNames = new Set(opts.projectNames ?? []);
    const extraWords = new Map([...dialectWordMap(opts), ...memoryWordMap(prep.memory)]);
    const postSense = senseFile(normalSdev, extraWords, projectNames);
    if (parses(normalSdev) && !postSense.suspicious) {
      return {
        done: true as const,
        source: normalSdev,
        sense: postSense,
        learned: {} as Record<string, Intent>,
        notes: [{ line: 1, from: 'sdev Cortex', to: 'canonical sdev', why: 'understood sdev Cortex / mixed-version code into normal sdev', source: 'rules' as const }],
        unresolved: [] as number[],
      };
    }
    // If loose / syntax-free lines remain inside the mixed file, run normal rules over the translated draft.
    const nested = runRulesOnPlain({ ...prep, stripped: normalSdev }, opts);
    return {
      ...nested,
      notes: [
        { line: 1, from: 'sdev Cortex', to: 'canonical sdev', why: 'understood sdev Cortex / mixed-version code into normal sdev', source: 'rules' as const },
        ...nested.notes,
      ],
    };
  }
  return runRulesOnPlain(prep, opts);
}

function runRulesOnPlain(prep: Prepared, opts: UnderstandOptions) {
  // A request is a program to write, never a line to look up in memory.
  const request = isRequest(prep.stripped);
  const { source: remembered } = request ? { source: prep.stripped } : applyMemoryLines(prep.stripped, prep.memory);
  if (request) {
    const count = remembered.split('\n').length;
    return {
      done: false as const, forceBrain: true as const, source: remembered,
      sense: senseFile(remembered, new Map()), learned: {} as Record<string, Intent>,
      notes: [{ line: 0, from: '', to: '', why: 'this is a request for a program — the AI writes it', source: 'rules' as const }],
      unresolved: Array.from({ length: count }, (_, i) => i + 1),
    };
  }
  const extraWords = new Map([...dialectWordMap(opts), ...memoryWordMap(prep.memory)]);
  const projectNames = new Set(opts.projectNames ?? []);
  const sense = senseFile(remembered, extraWords, projectNames);

  if (!sense.suspicious && sense.parses) {
    return { done: true as const, source: remembered, sense, learned: {} as Record<string, Intent>, notes: [], unresolved: [] as number[] };
  }

  // The self-hosted engine (written in sdev) goes first; the TypeScript
  // rules below are its fallback whenever it is not sure of every line.
  if (opts.engine !== 'ts') {
    const known = new Set([...knownNames(prep.memory), ...(opts.projectNames ?? [])]);
    const words: [string, string][] = [...extraWords].map(([w, intent]) => [w, CANONICAL_WORDS[intent] ?? w]);
    const s = sdevUnderstand(remembered, known, words);
    if (s && s.sure && s.source !== remembered && parses(s.source) && unknownNames(s.source, projectNames).length === 0) {
      lastEngine = 'sdev';
      return { done: true as const, source: s.source, sense, learned: {} as Record<string, Intent>, notes: s.notes, unresolved: [] as number[] };
    }
  }
  lastEngine = 'ts';
  const result = repair(remembered, {
    extraWords,
    knownNames: knownNames(prep.memory),
    strict: prep.mode === 'strict',
  });
  void opts;
  // People rarely write `end`. If their file doesn't hang together without it,
  // close what they left open — but only when that actually helps.
  let source = result.source;
  const paired = pairClosers(source);
  if (paired !== source && parseError(source) && !parseError(paired)) source = paired;
  const closed = sdevCloseBlocks(source) ?? closeBlocks(source);
  if (closed !== source && parses(closed)) source = closed;
  // Never make a working program worse: if the file as written holds together
  // and the agent's reading does not, the author's version wins.
  if (source !== remembered && sense.parses && !parses(source)) {
    // Keep the author's file, but say so and still let the brain have a go —
    // a file that compiles can still mean the wrong thing.
    return {
      done: false as const,
      forceBrain: true as const,
      source: remembered,
      sense,
      learned: {} as Record<string, Intent>,
      notes: [...result.notes, { line: 0, from: '', to: '', why: 'the rule rewrite did not compile — your file was kept as written', source: 'rules' as const }],
      unresolved: result.unresolved,
    };
  }
  return { done: false as const, forceBrain: false as const, source, sense, learned: result.learned, notes: result.notes, unresolved: result.unresolved };
}

function finish(prep: Prepared, source: string, learned: Record<string, Intent>): void {
  if (!prep.learn) return;
  for (const [word, intent] of Object.entries(learned)) rememberWord(prep.memory, word, intent);
  learnFromProgram(prep.memory, source);
  saveMemory(prep.memory);
}

/** Synchronous understanding: directives + rules + memory. No network. */
export function understand(source: string, opts: UnderstandOptions = {}): UnderstandResult {
  if (isPureCortexSource(source) && !opts.translateCortex) return skip(source, 'off');
  const prep = begin(source, opts);
  if (prep.mode === 'off') return skip(prep.original, 'off');
  if (shapeMistake(prep.original)) return skip(prep.original, prep.mode);
  opts = withShapeNames(opts, prep);

  const rules = runRules(prep, opts);
  const hw = readBoardPieces(prep.boards);
  const out = putBack(prep, rules.source, hw.texts);
  if (out === null) return { ...skip(prep.original, prep.mode), notes: [...rules.notes, SHAPES_KEPT] };
  finish(prep, rules.source, rules.learned);
  return {
    source: out,
    changed: out !== prep.original,
    mode: prep.mode,
    notes: [...rules.notes, ...boardNotes(hw.notes)],
    learned: rules.learned,
    unresolved: [...rules.unresolved, ...hw.unresolved],
    brainUsed: 'none',
  };
}

/**
 * Full understanding: rules first, then the AI brain for whatever is left.
 * The brain is only consulted when the rule output still does not parse, or
 * the file is explicitly in `on` mode.
 */
export async function understandAsync(source: string, opts: UnderstandOptions = {}): Promise<UnderstandResult> {
  resetBrainStatus();
  if (isPureCortexSource(source) && !opts.translateCortex) return skip(source, 'off');
  const prep = begin(source, opts);
  if (prep.mode === 'off') return skip(prep.original, 'off');
  if (shapeMistake(prep.original)) return skip(prep.original, prep.mode);
  opts = withShapeNames(opts, prep);

  // Already understood this exact file before? Reuse it — no thinking twice.
  const key = understandKey(source, JSON.stringify([AGENT_VERSION, opts.dialect ?? null, opts.projectNames ?? [], prep.mode, prep.brain, opts.target ?? 'v1', Boolean(opts.translateCortex)]));
  if (opts.fresh) {
    if (prep.memory.results?.[key]) delete prep.memory.results[key];
    saveMemory(prep.memory);
  } else {
    const cached = recallResult(prep.memory, key);
    if (cached !== null) {
      lastUnderstood.set(source, cached);
      if (lastUnderstood.size > 20) lastUnderstood.delete(lastUnderstood.keys().next().value as string);
      return { source: cached, changed: cached !== prep.original, mode: prep.mode, notes: [], learned: {}, unresolved: [], brainUsed: 'none', cached: true };
    }
  }

  const rules = runRules(prep, opts);
  let current = rules.source;
  let brainUsed: 'none' | 'local' | 'online' = 'none';
  const notes = [...rules.notes];

  const needsBrain =
    prep.brain !== 'none' &&
    !rules.done &&
    (prep.mode === 'on' || rules.forceBrain || rules.unresolved.length > 0 || senseFile(current).suspicious || !parses(current) || unknownNames(current).length > 0);

  if (needsBrain) {
    const improved = await askBrain(prep, opts, current, rules.unresolved, [], notes, prep.mode === 'on' || rules.forceBrain || rules.unresolved.length > 0);
    if (improved) { current = improved.source; brainUsed = improved.used; }
  }

  // Board blocks: the hardware reader first, the brain only for lines it could not place.
  const hw = readBoardPieces(prep.boards);
  notes.push(...boardNotes(hw.notes));
  let boardUnresolved = hw.unresolved;
  if (hw.unresolved.length && prep.brain !== 'none') {
    const asked = await askBrainAboutBoards(prep, opts, hw.texts, notes);
    hw.texts = asked.texts;
    boardUnresolved = asked.unresolved;
    if (asked.used !== 'none') brainUsed = asked.used;
  }
  const shaped = putBack(prep, current, hw.texts);
  if (shaped === null) {
    notes.push(SHAPES_KEPT);
    current = prep.stripped;
  }
  const out = shaped ?? prep.original;

  // Only keep answers that hold together, so a bad reading is never frozen in.
  if (shaped !== null && parses(current) && !senseFile(current).suspicious && boardUnresolved.length === 0 && (rules.done || brainUsed !== 'none' || unknownNames(current).length === 0)) rememberResult(prep.memory, key, out);
  finish(prep, current, rules.learned);
  lastUnderstood.set(source, current);
  if (lastUnderstood.size > 20) lastUnderstood.delete(lastUnderstood.keys().next().value as string);
  lastUnderstoodBrain.set(source, brainUsed);
  if (lastUnderstoodBrain.size > 20) lastUnderstoodBrain.delete(lastUnderstoodBrain.keys().next().value as string);

  return {
    source: out,
    changed: out !== prep.original,
    mode: prep.mode,
    notes,
    learned: rules.learned,
    unresolved: [...(brainUsed === 'none' ? rules.unresolved : []), ...boardUnresolved],
    brainUsed,
  };
}

function boardNotes(notes: { line: number; from: string; to: string; why: string }[]): UnderstandResult['notes'] {
  return notes.map((n) => ({ line: n.line, from: n.from, to: n.to, why: `hardware: ${n.why}`, source: 'rules' as const }));
}

/**
 * Ask the brain about board-block lines the hardware reader could not place.
 * It is shown the hardware language, and its answer is only kept when it
 * leaves fewer lines the transpiler does not understand.
 */
async function askBrainAboutBoards(
  prep: Prepared, opts: UnderstandOptions, texts: string[], notes: UnderstandResult['notes'],
): Promise<{ texts: string[]; unresolved: number[]; used: 'none' | 'local' | 'online' }> {
  const out = [...texts];
  const unresolved: number[] = [];
  let used: 'none' | 'local' | 'online' = 'none';
  const mode = prep.brain === 'auto' && !online() ? 'local' : prep.brain;
  const modes: BrainMode[] =
    mode === 'auto'
      ? (brainSettings().allowOnline && online() ? ['local', 'online'] : ['local'])
      : [mode];

  for (let i = 0; i < out.length; i++) {
    let bad = unknownBoardLines(out[i]);
    if (bad.length === 0) continue;
    for (const targetMode of modes) {
      if (bad.length === 0) break;
      const lines = out[i].split('\n');
      const { reply, used: by } = await think({
        source: prep.boards[i].text,
        draft: out[i],
        unresolved: bad,
        vocabulary: {},
        problems: [...BOARD_GUIDE, 'Rewrite these lines into the hardware language: ' + bad.map((n) => lines[n - 1].trim()).join(' | ').slice(0, 240)],
        format: 'canonical',
      }, targetMode, opts.localUrl);
      const answer = reply?.canonical ?? '';
      const span = by !== 'none' ? findBoardSpans(answer)[0] : undefined;
      if (span) {
        // the brain's block goes through the reader too, so its loose bits are tidied the same way
        const candidate = readBoardBlock(answer.slice(span.start, span.end), 1, span.strict).text;
        const left = unknownBoardLines(candidate);
        if (left.length < bad.length) {
          out[i] = candidate;
          used = by;
          notes.push({ line: prep.boards[i].line, from: '', to: '', why: `hardware: the AI read ${bad.length - left.length} line${bad.length - left.length === 1 ? '' : 's'} the rules could not`, source: 'brain' });
          bad = left;
        }
      }
    }
    unresolved.push(...bad.map((n) => prep.boards[i].line + n - 1));
  }
  return { texts: out, unresolved, used };
}

/** problems a draft still has, in words the brain can act on */
export function problemsOf(input: string): string[] {
  const source = withoutBoardBlocks(input);
  const out: string[] = [];
  const err = parseError(source);
  if (err) out.push(`does not parse: ${err}`);
  const unknown = unknownNames(source);
  if (unknown.length) out.push(`uses names nothing defines: ${unknown.slice(0, 12).join(', ')}`);
  return out;
}

/**
 * Ask the brain, check its answer, and when the answer still has problems
 * tell it what they are and ask once more. Returns null when nothing better
 * than `draft` came back.
 */
async function askBrain(
  prep: Prepared, opts: UnderstandOptions, draft: string, unresolved: number[],
  extraProblems: string[], notes: UnderstandResult['notes'], preferReply = false,
): Promise<{ source: string; used: 'local' | 'online' } | null> {
  const vocabulary: Record<string, string> = {};
  for (const [word, entry] of Object.entries(prep.memory.words)) vocabulary[word] = entry.intent;
  const mode = prep.brain === 'auto' && !online() ? 'local' : prep.brain;
  const score = (src: string) => {
    const pOk = parses(src);
    const unk = unknownNames(src).length;
    const suspicious = senseFile(src).suspicious ? 1 : 0;
    return (sdevBrainCandidateScore(pOk, unk, 0) ?? ((pOk ? 0 : 100) + unk)) + suspicious * 50;
  };
  let best: { source: string; used: 'local' | 'online' } | null = null;
  let bestScore = score(draft) + (extraProblems.length ? 50 : 0);
  let problems = [...extraProblems, ...problemsOf(draft)];
  // Writing a whole program from a request: let the model use sdev:ai.
  const writing = isRequest(prep.stripped);

  const runAttempts = async (targetMode: BrainMode) => {
    problems = best ? [...extraProblems, ...problemsOf(best.source)] : [...extraProblems, ...problemsOf(draft)];
    for (let attempt = 0; attempt < 2; attempt++) {
      const { reply, used } = await think(
        { source: prep.stripped, draft: best?.source ?? draft, unresolved, vocabulary, problems, format: writing ? 'ai' : 'canonical' },
        targetMode, opts.localUrl,
      );
      if (!reply?.canonical || used === 'none') break;
      // Whole programs come back in sdev:ai; turn them into canonical sdev here.
      if (isAiDialect(reply.canonical)) reply.canonical = aiToSdev(reply.canonical);
      const s = score(reply.canonical);
      if (
        s < bestScore ||
        (s === bestScore && (preferReply || extraProblems.length > 0) &&
          (!best || (targetMode === 'online' && best.used === 'local' && best.source.trim() === draft.trim())))
      ) {
        best = { source: reply.canonical, used };
        bestScore = s;
        for (const [word, intent] of Object.entries(reply.words ?? {})) if (prep.learn) rememberWord(prep.memory, word, intent as Intent);
      }
      if (s === 0) break;
      problems = [...extraProblems, ...problemsOf(best?.source ?? reply.canonical)];
    }
  };

  if (mode === 'auto') {
    await runAttempts('local');
    const needsOnlineFallback =
      sdevBrainNeedsOnlineFallback(best !== null, bestScore, extraProblems.length, best?.source ?? '', draft) ??
      (!best || bestScore > 0 || (extraProblems.length > 0 && best.source.trim() === draft.trim()));
    if (needsOnlineFallback && brainSettings().allowOnline && online()) {
      await runAttempts('online');
    }
  } else {
    await runAttempts(mode);
  }
  if (!best) return null;

  const before = draft.split('\n');
  const after = best.source.split('\n');
  const original = prep.stripped.split('\n');
  // A remembered line is only trustworthy when the author's file, the draft
  // and the answer still line up one-to-one.
  const aligned = original.length === before.length && before.length === after.length && !isRequest(prep.stripped);
  after.forEach((line, i) => {
    if (before[i] === undefined || before[i].trim() !== line.trim()) {
      notes.push({ line: i + 1, from: (before[i] ?? '').trim(), to: line.trim(), why: 'understood by the AI', source: 'brain' });
      if (prep.learn && aligned && original[i] !== undefined) rememberLine(prep.memory, original[i], line.trim());
    }
  });
  return best;
}

/**
 * The program was understood but failed when it ran. Tell the brain what the
 * runtime said and get a corrected program back (or null).
 */
export async function reconsider(source: string, error: string, opts: UnderstandOptions = {}): Promise<UnderstandResult | null> {
  if (isPureCortexSource(source) && !opts.translateCortex) return null;
  const prep = begin(source, opts);
  if (prep.mode === 'off' || prep.brain === 'none') return null;
  opts = withShapeNames(opts, prep);
  const draft = (lastUnderstood.get(source) ?? prep.stripped);
  const nextBrain =
    sdevReconsiderBrainMode(prep.brain, lastUnderstoodBrain.get(source) ?? 'none', brainSettings().allowOnline, online()) ??
    (prep.brain === 'auto' && lastUnderstoodBrain.get(source) === 'local' && brainSettings().allowOnline && online()
      ? ('online' as BrainMode)
      : prep.brain);
  const effectivePrep = nextBrain !== prep.brain ? { ...prep, brain: nextBrain } : prep;
  const notes: UnderstandResult['notes'] = [];
  const improved = await askBrain(effectivePrep, opts, draft, [], [`it failed when run: ${error}`], notes, true);
  if (!improved || improved.source.trim() === draft.trim()) return null;
  const out = putBack(prep, improved.source, readBoardPieces(prep.boards).texts);
  if (out === null) return null;
  finish(prep, improved.source, {});
  lastUnderstood.set(source, improved.source);
  lastUnderstoodBrain.set(source, improved.used);
  return { source: out, changed: true, mode: prep.mode, notes, learned: {}, unresolved: [], brainUsed: improved.used };
}

const lastUnderstood = new Map<string, string>();
const lastUnderstoodBrain = new Map<string, 'none' | 'local' | 'online'>();

/** Just strip the directives — used by tooling that must not rewrite code. */
export function stripAgentDirectives(source: string): string {
  return scanDirectives(source).source;
}

/**
 * The file exactly as its author wrote it — directives removed, and an
 * sdev:ai file turned into canonical sdev — with no rules or AI applied.
 * Runners try this first: working code always reaches the compiler untouched.
 */
export function asWritten(source: string): string {
  return isAiDialect(source) ? aiToSdev(source) : scanDirectives(source).source;
}
