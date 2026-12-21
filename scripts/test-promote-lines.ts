/**
 * Readings become dialect rules (`promoteLines`, `memory_promote_lines`).
 * A file that needed the AI on day 1 runs through the dialect alone after
 * promotion — checked here end to end, down to `sdev run --dialect`.
 * Run with: npm run test:promote-lines
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { emptyMemory, rememberLine, promoteLines, setMemoryStore, type AgentMemory } from '../src/lang/agent';
import { canonicalize } from '../src/lang/dialect/canonicalize';
import { emptyDialect } from '../src/lang/dialect/spec';
import { parseDialectFromSdev, serializeDialectToSdev } from '../src/lang/dialect/sdev-format';
import { compileLinePattern, applyLinePatterns } from '../src/lang/dialect/patterns';

let memory: AgentMemory = emptyMemory();
setMemoryStore({ load: () => memory, save: (m) => { memory = m; } });

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); }
};

// Day 1: a file in the user's own words; the AI read each line (as index.ts records it).
const day1 = 'make total equal 0\nmake price equal 4\nmake total equal total + price * 3\nshow total please';
const day1Canon = 'set total to 0\nset price to 4\nset total to total + price * 3\nsay total';
day1.split('\n').forEach((l, i) => rememberLine(memory, l, day1Canon.split('\n')[i]));

const empty = emptyDialect({ name: 'Mine', slug: 'mine' });
check('day 1: the dialect alone cannot read the file', canonicalize(day1, empty, { withPrelude: false }).source.trim() !== day1Canon);

// One sighting of "show … please" is not enough to make a rule.
let p = promoteLines({ memory, file: day1, canonical: day1Canon, base: empty });
check('a pattern seen once is not promoted', !p.patterns.some((r) => r.pattern.startsWith('show')) && p.patterns.some((r) => r.pattern === 'make $a equal $b'), JSON.stringify(p.patterns));
check('the file is not reproduced yet', p.reproduces === false && p.differences.length === 1 && p.differences[0].line === 4, JSON.stringify(p.differences));

// Day 2: another file uses the same phrasing; the AI read it the same way.
rememberLine(memory, 'show price please', 'say price');
p = promoteLines({ memory, file: day1, canonical: day1Canon, base: empty });
const rules = Object.fromEntries(p.patterns.map((r) => [r.pattern, r.template]));
check('make … equal … becomes a rule', rules['make $a equal $b'] === 'set $a to $b', JSON.stringify(rules));
check('show … please becomes a rule', rules['show $a please'] === 'say $a', JSON.stringify(rules));
check('hits add up across files', p.patterns.find((r) => r.pattern === 'make $a equal $b')?.hits === 3);
check('the dialect reproduces the reading', p.reproduces === true, JSON.stringify(p.differences));
check('canonicalize gives the same source', canonicalize(day1, p.spec, { withPrelude: false }).source.trim() === day1Canon);

// Rules that disagree are never promoted.
const torn = emptyMemory();
rememberLine(torn, 'tell me count', 'say count');
rememberLine(torn, 'tell me count', 'say count');
rememberLine(torn, 'tell me total', 'set total to 1');
rememberLine(torn, 'tell me total', 'set total to 1');
check('a phrasing read two ways is dropped', promoteLines({ memory: torn }).patterns.length === 0);

// Pattern matching details.
const c = compileLinePattern({ pattern: 'print out $a please', template: 'say $a' })!;
check('slots hold strings with spaces', applyLinePatterns('print out "hi there" please', [c]) === 'say "hi there"');
check('literal words must match', applyLinePatterns('print "x" please', [c]) === null);
check('case and spacing are free', applyLinePatterns('  Print   out x+1  PLEASE ', [c]) === 'say x+1');
const twice = compileLinePattern({ pattern: 'double $a', template: 'set $a to $a * 2' })!;
check('a repeated slot fills every place', applyLinePatterns('double score', [twice]) === 'set score to score * 2');
check('indent and comment survive', canonicalize('  show x please # done', { ...empty, patterns: [{ pattern: 'show $a please', template: 'say $a' }] }, { withPrelude: false }).source === '  say x # done');
check('canonical lines are left alone', canonicalize('set x to 1\nsay x', p.spec, { withPrelude: false }).source === 'set x to 1\nsay x');

// The .sdev dialect file keeps the rules.
const file = serializeDialectToSdev(p.spec);
check('.sdev file has dialect_patterns', file.includes('to dialect_patterns'));
const back = parseDialectFromSdev(file);
check('rules round-trip through the .sdev file', JSON.stringify(back.patterns) === JSON.stringify(p.spec.patterns), JSON.stringify(back.patterns));

// End to end: sdev run --dialect, with the understander and AI switched off.
const dir = mkdtempSync(join(tmpdir(), 'sdev-promote-'));
writeFileSync(join(dir, 'mine.sdev'), file);
writeFileSync(join(dir, 'prog.sdev'), day1 + '\n');
const run = spawnSync(process.execPath, ['bin/sdev.mjs', 'run', join(dir, 'prog.sdev'), '--dialect', join(dir, 'mine.sdev'), '--no-agent'], { encoding: 'utf8' });
check('sdev run --dialect --no-agent prints 12', run.status === 0 && run.stdout.trim() === '12', `status ${run.status}\n${run.stdout}${run.stderr}`);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
