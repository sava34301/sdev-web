/**
 * Classic (v1) and `!#ai` programs that use records, tasks, tests and the rest of the
 * extended syntax run on the v2 engine; every other one stays with v1's interpreter.
 * The runner, the CLI, the checker and the editor all ask here.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { usesClassic } from '@/lang-bridge/extended/classic.mjs';
import { aiToSdev, isAiDialect } from '../agent/sdev-engine';

const AI_LINE = /^[ \t]*!#ai\b/;
/** An `!#ai` program in v1's spelling, every line where the author wrote it; any other source as it is. */
export function aiInPlace(source: string): string {
  if (!isAiDialect(source)) return source;
  // the translator drops the `!#ai` line; an empty one keeps the others in place
  const at = source.split('\n').findIndex((l) => AI_LINE.test(l));
  const lines = aiToSdev(source).split('\n');
  lines.splice(at, 0, '');
  return lines.join('\n');
}

let last: { source: string; result: string | null } | null = null;

/**
 * Such a program in v1's spelling, with every line where the author wrote it; null for any
 * other program.
 */
export function classicExtended(source: string): string | null {
  if (last?.source === source) return last.result;
  const plain = aiInPlace(source.replace(/\r\n/g, '\n'));
  const result = usesClassic(plain) ? plain : null;
  last = { source, result };
  return result;
}
