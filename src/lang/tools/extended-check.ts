/**
 * Check a program (v2, classic or `!#ai`) that uses records, choices, tests, layers and the like
 * without running it: the same types, failures and ownership rules a run
 * applies, over the program and its tests. The editor, the language server,
 * `sdev check` and `sdev lint` share it.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { isExtended, lowerExtended } from '@/lang-bridge/extended/index.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { linkTyped } from '@/lang-bridge/prelink.mjs';
import '@/lang/diagnostics/extended-messages';
import { classicExtended } from './classic-extended';

/** `extended` is false for a program this checker has nothing to say about */
export interface ExtendedCheck { extended: boolean; mistake?: { line: number; message: string }; gaps?: Gap[] }
/** a `todo` in the program: what belongs there, and what there is that fits (nothing for a missing type) */
export interface Gap { id: string; line: number; message: string; type: string | null; note: string | null; fits: string[]; make: string[] }

export function checkExtended(source: string, modules: Record<string, string> = {}): ExtendedCheck {
  const classic = classicExtended(source);
  if (classic !== null) source = classic;
  else if (!/^\s*#!sdev\s+v2\b/m.test(source)) return { extended: false };
  // a module that is not at hand is reported when the program runs
  const missing = [...source.matchAll(/^[ \t]*use[ \t]+"([^"]+)"/gm)].some((m) => modules[m[1]] === undefined);
  if (missing) return { extended: classic !== null || isExtended(source) };
  let absent = false;
  let flat: { text: string; lines: number[] };
  try { flat = linkTyped(source, (p: string) => { absent ||= modules[p] === undefined; return modules[p] ?? ''; }); } catch (e) { return mistakeOf(e); } // in a shape
  const { text, lines } = flat;
  if (!isExtended(text, lines)) return { extended: false };
  if (absent) return { extended: true };
  // what a module keeps to itself is not suggested for a gap, only names the author's file has
  const own = new Set(source.match(/[\p{L}_][\p{L}\p{N}_]*/gu));
  const found = new Map<string, Gap>();
  const note = (gaps: Gap[] = []) => { for (const g of gaps) if (!found.has(g.id) || (!found.get(g.id)!.type && g.type)) found.set(g.id, g); };
  const gaps = () => [...found.values()].sort((a, b) => a.line - b.line);
  try {
    for (const mode of ['run', 'test']) note(lowerExtended(text, { mode, lines, own }).gaps);
    return { extended: true, gaps: gaps() };
  } catch (e) {
    note((e as { gaps?: Gap[] } | null)?.gaps);
    return { ...mistakeOf(e), gaps: gaps() };
  }
}
function mistakeOf(e: unknown): ExtendedCheck {
  const m = /^\[sdev v2\] line (\d+): ([\s\S]*)$/.exec(e instanceof Error ? e.message : '');
  return { extended: true, mistake: m ? { line: Number(m[1]), message: m[2] } : undefined };
}
