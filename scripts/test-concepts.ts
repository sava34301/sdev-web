/**
 * Concept map + level up (`src/lang/tools/concepts.ts`, `lang/ide/concepts.sdev`).
 * Run with: npm run test:concepts
 */
import { readFileSync } from 'node:fs';
import { allConcepts, detectConcepts, nextConcept, levelUp, recordConcepts, readProgress, conceptStorageKey } from '../src/lang/tools/concepts';
import { runSdev, runSdevAsync } from '../src/components/home/engine';

globalThis.fetch = (async (url: string | URL | Request) => {
  const s = String(url);
  if (s.startsWith('/wasm/')) {
    const b = readFileSync(`public${s}`);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) } as Response;
  }
  throw new Error(`no network in tests (${s})`);
}) as typeof fetch;

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); }
};

// 1. Every concept's own example teaches that concept, and runs.
const concepts = allConcepts();
check('sixteen concepts in order', concepts.length === 16 && concepts[0].id === 'output' && concepts[15].id === 'v2');
for (const c of concepts) {
  const used = detectConcepts(c.example);
  check(`example of "${c.id}" is detected as ${c.id}`, used.includes(c.id), `got ${used.join(', ')}`);
  const r = c.id === 'v2' ? await runSdevAsync(c.example) : runSdev(c.example);
  check(`example of "${c.id}" runs`, !r.error && r.lines.length > 0, r.error ?? 'no output');
}

// 2. Detection reads the parser, not words in comments or strings.
check('a comment is not a loop', !detectConcepts('// iterate over things\nspeak("hi")').includes('loops'));
check('a word in text is not a function', !detectConcepts('speak("conjure a spell")').includes('functions'));
check('an unfinished file still yields concepts', detectConcepts('forge x be [1, 2\nspeak(x').includes('output'));
check('v2 file read by lines', JSON.stringify(detectConcepts('#!sdev v2\nset x to 2\nif x > 1\n  say x * 3\nend')) === JSON.stringify(['output', 'variables', 'math', 'conditions', 'v2']));

// 3. What to learn next.
check('next after nothing is output', nextConcept([])?.id === 'output');
check('next skips what is known', nextConcept(['output', 'variables', 'text'])?.id === 'math');
check('nothing next when all known', nextConcept(concepts.map((c) => c.id)) === null);

// 4. Progress is per user and counts files once.
check('storage key per user', conceptStorageKey('u1') !== conceptStorageKey(null));
let p = readProgress('not json');
p = recordConcepts(p, ['output', 'loops'], 'a.sdev', new Date('2026-01-01'));
const same = recordConcepts(p, ['output'], 'a.sdev');
check('recording the same file again changes nothing', same === p);
p = recordConcepts(p, ['output'], 'b.sdev');
check('a second file is remembered', p.seen.output.files.length === 2 && p.seen.loops.first.startsWith('2026-01-01'));
check('progress survives JSON', JSON.stringify(readProgress(JSON.stringify(p))) === JSON.stringify(p));

// 5. Level up: the v2 translation of a v1 file prints the same thing.
const programs = [
  'forge total be 0\niterate n in [1, 2, 3] ::\n  total be total + n * n\n;;\nspeak(total)',
  'conjure greet(who) ::\n  yield "Hello, " + who\n;;\nspeak(greet("Ada"))',
  'forge age be 15\nponder age >= 18 ::\n  speak("adult")\n;; otherwise ::\n  speak("young")\n;;',
  'forge i be 0\ncycle i < 3 ::\n  speak(i)\n  i be i + 1\n;;',
  'forge total be 14\nspeak("big " + morph(total, "text"))',
];
for (const src of programs) {
  const v2 = levelUp(src);
  const a = runSdev(src);
  const b = await runSdevAsync(v2);
  check(`level up keeps output: ${src.split('\n')[0]}`, !a.error && !b.error && JSON.stringify(a.lines) === JSON.stringify(b.lines),
    `v1 ${JSON.stringify(a.lines)} ${a.error ?? ''}\n  v2 ${JSON.stringify(b.lines)} ${b.error ?? ''}\n${v2}`);
  check(`level up is v2: ${src.split('\n')[0]}`, v2.startsWith('#!sdev v2\n') && !/\b(forge|conjure|ponder|speak)\b/.test(v2), v2);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
