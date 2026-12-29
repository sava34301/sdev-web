/**
 * One program, every view (`src/lang/views/`): text, personal dialect and the
 * visual block model read and write the same canonical sdev v2.
 * Run with: npm run test:views
 *
 * The gate: every program in the repository round-trips
 * text → blocks → text and text → dialect → text byte for byte when nothing
 * was changed, and an edit in one view changes only what it touched.
 */
import { isExtended } from '../src/lang-bridge/extended/index.mjs';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  readBlocks, printBlocks, editField, editElif, setElse, insertBlock, removeBlock, moveBlock, newBlock, blockAt, coverage,
  type Block, type BlockDoc,
} from '../src/lang/views/blocks';
import { dialectView, fromDialectEdit, alignLines, allViews } from '../src/lang/views/sync';
import { findPreset } from '../src/lang/dialect/presets';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { parse } from '../src/lang-bridge/v2-parser.mjs';

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); }
};
const roundTrips = (src: string) => printBlocks(readBlocks(src)) === src;
const firstDiff = (a: string, b: string) => {
  const x = a.split('\n'), y = b.split('\n');
  const i = x.findIndex((l, k) => l !== y[k]);
  return `line ${i + 1}: ${JSON.stringify(x[i])} vs ${JSON.stringify(y[i])}`;
};
const changedLines = (a: string, b: string) => {
  const x = a.split('\n'), y = b.split('\n');
  const out: number[] = [];
  for (let k = 0; k < Math.max(x.length, y.length); k++) if (x[k] !== y[k]) out.push(k + 1);
  return out;
};
const parses = (src: string) => { try { parse(src); return true; } catch { return false; } };

// ---------------------------------------------------------------------------
// 1. The corpus: every .sdev file and every ```sdev docs cell
// ---------------------------------------------------------------------------
const root = join(import.meta.dirname ?? '.', '..');
const files: string[] = [];
const walk = (dir: string, ext: string) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, ext);
    else if (p.endsWith(ext)) files.push(p);
  }
};
for (const d of ['lang', 'examples', 'sdev-zero']) {
  try { walk(join(root, d), '.sdev'); } catch { /* optional folder */ }
}
const corpus: { name: string; src: string }[] = files.map((f) => ({ name: relative(root, f), src: readFileSync(f, 'utf8') }));
const docs: string[] = [];
walk(join(root, 'docs'), '.md');
for (const f of files.splice(0).filter((f) => f.endsWith('.md'))) docs.push(f);
let cells = 0;
for (const f of docs) {
  const md = readFileSync(f, 'utf8');
  for (const m of md.matchAll(/```sdev[^\n]*\n([\s\S]*?)```/g)) {
    corpus.push({ name: `${relative(root, f)}#cell${++cells}`, src: m[1] });
  }
}

let rtFail = 0;
let v2Lines = 0, v2Island = 0, v2Files = 0;
let extLines = 0, extIsland = 0;
for (const { name, src } of corpus) {
  const doc = readBlocks(src);
  const back = printBlocks(doc);
  if (back !== src) {
    rtFail++;
    if (rtFail <= 5) console.log(`FAIL round-trip ${name}: ${firstDiff(src, back)}`);
  }
  // Coverage over canonical v2 programs (the ones the views are for): what the v2 parser accepts.
  // Extended v2 (records, match, tasks …) also compiles, but the block view keeps it as text.
  if (parses(src) && isExtended(src)) {
    const c = coverage(doc);
    extLines += c.lines;
    extIsland += c.islandLines;
  } else if (parses(src)) {
    const c = coverage(doc);
    v2Lines += c.lines;
    v2Island += c.islandLines;
    v2Files++;
  }
}
check(`round-trip text → blocks → text, byte for byte (${corpus.length} programs: ${corpus.length - cells} files, ${cells} docs cells)`, rtFail === 0, `${rtFail} differ`);
{
  const src = '#!sdev v2\nto a\n  set x to f(1, make capture q\n    say q\n  end)\n  say x\nend\nto b\n  say 1\nend\n';
  const doc = readBlocks(src);
  check('text kept for one function ends with that function', printBlocks(doc) === src && coverage(doc).islandLines <= 6, `${coverage(doc).islandLines} lines`);
}
const islandShare = v2Island / Math.max(1, v2Lines);
console.log(`  v2 programs: ${v2Files}, ${v2Lines} lines, ${v2Island} in text islands (${(islandShare * 100).toFixed(2)}%)`);
console.log(`  extended v2: ${extLines} lines, ${extIsland} in text islands`);
check('the block view shows nearly every line of canonical v2 programs (< 2% in islands)', islandShare < 0.02, `${(islandShare * 100).toFixed(2)}%`);

// ---------------------------------------------------------------------------
// 2. Edge cases the round trip must survive
// ---------------------------------------------------------------------------
const edges: [string, string][] = [
  ['empty', ''],
  ['only newline', '\n'],
  ['no final newline', 'say 1\nsay 2'],
  ['CRLF', '#!sdev v2\r\nif x > 1\r\n  say "big"\r\nend\r\n'],
  ['CRLF without final newline', 'say 1\r\nsay 2'],
  ['mixed endings', 'say 1\r\nsay 2\nsay 3\r\n'],
  ['tabs', 'while i < 3\n\tsay i\n\tset i to i + 1\nend\n'],
  ['trailing spaces + comments', 'say 1   \nset x to 2 # two\nif x > 1   # big?\n  say x\nend  # done\n'],
  ['hash in string', 'say "a # b"  # c\n'],
  ['odd spacing', 'say  1\nset x  to 2\nif  x\n  say x\nend\n'],
  ['wrong indentation', 'if x\n    say 1\n  say 2\nend\n'],
  ['unbalanced: missing end', 'if x\n  say 1\nsay 2\n'],
  ['stray end', 'say 1\nend\nsay 2\n'],
  ['lambda', 'set add to make with a b\n  return a + b\nend\nsay call add(2, 3)\n'],
  ['else-if chain', 'if a\n  say 1\nelse if b\n  say 2\nelse if c\n  say 3\nelse\n  say 4\nend\n'],
  ['attempt', 'attempt\n  throw "x"\nrescue err\n  say err\nend\nattempt\n  say 1\nend\nattempt\n  say 2\nrescue\n  say 3\nend\n'],
  ['kind', 'kind Dog extends Animal\n  to speak with self\n    return "woof"\n  end\nend\n'],
  ['set forms', 'set t["a b"] to 1\nset self.n to self.n + 1\nset xs[i + 1] to "to"\n'],
  ['v1 text', 'forge x be 1\nspeak(x)\n'],
  ['comment indentation', '# top\nif x\n# odd\n  # fine\n  say 1\nend\n'],
  ['blank lines with spaces', 'say 1\n   \n\t\nsay 2\n'],
  ['multi-line literal', 'set b to {\n  id: "uno",   # board\n  baud: 9600\n}  # done\nsay b["id"]\n'],
  ['multi-line literal, CRLF', 'set xs to [\r\n  1,\r\n  2\r\n]\r\n'],
  ['literal that never closes', 'set xs to [\n  1,\n  2\n'],
  ['deeper body', 'if a\n  say 0\nend\nto f\n    if x\n      say 1\n    end\nend\n'],
  ['multi-line first line with comment', 'set b to {  # boards \n  a: 1\n}\n'],
];
for (const [name, src] of edges) check(`edge: ${name}`, roundTrips(src), firstDiff(src, printBlocks(readBlocks(src))));

// The model really reads the structure (not one big island).
{
  const d = readBlocks(edges.find((e) => e[0] === 'else-if chain')![1]);
  const b = d.blocks[0];
  check('else-if chain is one if block with two else-if branches and an else', d.blocks.length === 1 && b.kind === 'if' && b.elifs.length === 2 && b.else?.length === 1);
  const t = readBlocks(edges.find((e) => e[0] === 'trailing spaces + comments')![1]);
  check('trailing comments are kept as trail', t.blocks[1].kind === 'set' && (t.blocks[1] as { trail?: string }).trail === ' # two');
  const o = readBlocks(edges.find((e) => e[0] === 'odd spacing')![1]);
  check('lines the model cannot print back exactly become islands', o.blocks.every((b) => b.kind === 'island'), JSON.stringify(o.blocks));
  const ml = readBlocks('set b to {\n  id: "uno",   # board\n  baud: 9600\n}  # done\nsay b["id"]\n');
  check('a tome literal over several lines is one set block', ml.blocks.length === 2 && ml.blocks[0].kind === 'set' && ml.blocks[0].expr.split('\n').length === 4 && (ml.blocks[0] as { trail?: string }).trail === '  # done', JSON.stringify(ml.blocks[0]));
  const deep = readBlocks('if a\n  say 0\nend\nto f\n    if x\n      say 1\n    end\nend\n');
  check('a body indented other than one level keeps its indentation', deep.indent === '  ' && deep.blocks[1].kind === 'func' && (deep.blocks[1] as { pad?: string }).pad === '    ' && (deep.blocks[1] as { body: Block[] }).body[0].kind === 'if', JSON.stringify(deep.blocks[1]));
  const l = readBlocks(edges.find((e) => e[0] === 'lambda')![1]);
  check('a make … end lambda stays one text island', l.blocks[0].kind === 'island' && (l.blocks[0] as { lines: string[] }).lines.length === 3 && l.blocks[1].kind === 'say');
  const s = readBlocks(edges.find((e) => e[0] === 'set forms')![1]);
  check('set targets: index with spaces, field', s.blocks.map((b) => b.kind === 'set' ? b.target : '?').join('|') === 't["a b"]|self.n|xs[i + 1]');
  const tabs = readBlocks(edges.find((e) => e[0] === 'tabs')![1]);
  check('tab indentation detected', tabs.indent === '\t' && tabs.blocks[0].kind === 'while');
}

// ---------------------------------------------------------------------------
// 3. Edits in the visual view change only what they touch
// ---------------------------------------------------------------------------
const program = [
  '#!sdev v2',
  '# Greets a few people.',
  'to greet with name',
  '  return "hi " + name   # friendly',
  'end',
  '',
  'set people to ["ada", "linus"]',
  'for each p in people',
  '  if p is "ada"',
  '    say greet(p)',
  '  else',
  '    say "who?"',
  '  end',
  'end',
  '',
].join('\n');
check('sample program parses', parses(program));
const doc0 = readBlocks(program);
check('sample round-trips', printBlocks(doc0) === program);

{
  // edit an expression deep inside
  const path = [5, 'body', 0, 'then', 0]; // for → if → then → say
  const d = editField(doc0, path, 'expr', 'greet(upper(p))');
  const out = printBlocks(d);
  check('edit: one expression changes one line', JSON.stringify(changedLines(program, out)) === '[10]' && out.split('\n')[9] === '    say greet(upper(p))', JSON.stringify(changedLines(program, out)));
  check('edit: result still parses', parses(out));
  check('edit: the original doc is untouched', printBlocks(doc0) === program);
}
{
  // a trailing comment survives an edit of its line
  const d = editField(doc0, [2, 'body', 0], 'expr', '"hello " + name');
  check('edit keeps the trailing comment', printBlocks(d).split('\n')[3] === '  return "hello " + name   # friendly');
}
{
  // insert a new block into a nested body: indented for its depth
  const d = insertBlock(doc0, [5, 'body', 0, 'else', 1], { kind: 'say', expr: 'p' });
  const out = printBlocks(d);
  check('insert: new line at the right depth', out.split('\n')[12] === '    say p' && changedLines(program, out)[0] === 13, out);
  check('insert: still parses', parses(out));
}
{
  // insert a whole new compound block and fill it in
  let d = insertBlock(doc0, [6], newBlock('while'));
  d = editField(d, [6], 'cond', 'false');
  d = insertBlock(d, [6, 'body', 0], { kind: 'break' });
  const out = printBlocks(d);
  check('insert compound: printed with body and end', out.endsWith('end\nwhile false\n  break\nend\n'), JSON.stringify(out.slice(-40)));
  check('insert compound: parses', parses(out));
}
{
  // remove and move
  const removed = printBlocks(removeBlock(doc0, [1]));
  check('remove: one line goes', removed === program.replace('# Greets a few people.\n', ''));
  const moved = printBlocks(moveBlock(doc0, [4], [2])); // `set people` above the function
  check('move: block moves, everything else byte-identical', moved === program.replace('to greet', 'set people to ["ada", "linus"]\nto greet').replace('\nset people to ["ada", "linus"]\nfor', '\nfor'), moved);
  const nested = printBlocks(moveBlock(doc0, [4], [5, 'body', 0, 'then', 0]));
  check('move into a nested body re-indents', nested.includes('\n    set people to ["ada", "linus"]\n    say greet(p)'), nested);
  let threw = false;
  try { moveBlock(doc0, [5], [5, 'body', 0]); } catch { threw = true; }
  check('move into itself is refused', threw);
}
{
  // else-if branch conditions and field validation
  const d = readBlocks('if a\n  say 1\nelse if b\n  say 2\nend\n');
  check('setElse adds an else branch', printBlocks(setElse(d, [0], true)) === 'if a\n  say 1\nelse if b\n  say 2\nelse\nend\n');
  check('setElse(false) drops it', printBlocks(setElse(readBlocks('if a\n  say 1\nelse\n  say 2\nend\n'), [0], false)) === 'if a\n  say 1\nend\n');
  check('editElif', printBlocks(editElif(d, [0], 0, 'b and c')) === 'if a\n  say 1\nelse if b and c\n  say 2\nend\n');
  let threw = false;
  try { editField(d, [0], 'cond', 'a\nsay 3'); } catch { threw = true; }
  check('a field cannot smuggle in a second statement', threw);
  const lit = readBlocks('set xs to [1]\n');
  check('a field may span lines inside open brackets', printBlocks(editField(lit, [0], 'expr', '[\n  1,\n  2\n]')) === 'set xs to [\n  1,\n  2\n]\n');
  threw = false;
  try { editField(d, [0], 'then', 'x'); } catch { threw = true; }
  check('a body is not a text field', threw);
}
{
  // islands are editable text
  const d = readBlocks('set f to make with x\n  return x\nend\nsay call f(1)\n');
  const out = printBlocks(editField(d, [0], 'lines', ['set f to make with x', '  return x * 2', 'end']));
  check('island lines are editable', out === 'set f to make with x\n  return x * 2\nend\nsay call f(1)\n');
}
{
  // every new block kind prints something the reference parser accepts
  const kinds: Block['kind'][] = ['say', 'set', 'return', 'throw', 'do', 'comment', 'blank', 'if', 'while', 'foreach', 'func', 'attempt'];
  for (const k of kinds) {
    let d: BlockDoc = readBlocks('');
    d = { ...d, blocks: [] };
    const b = newBlock(k);
    const wrap = k === 'return' ? [{ kind: 'func', name: 'f', params: [], body: [b] } as Block] : [b];
    const out = printBlocks({ ...d, blocks: wrap, finalNewline: true });
    check(`new ${k} block parses`, parses(out) || k === 'do', out);
    check(`new ${k} block reads back as the same kind`, readBlocks(out).blocks[0].kind === wrap[0].kind, JSON.stringify(readBlocks(out).blocks[0]));
  }
  check('blockAt', blockAt(doc0, [5, 'body', 0]).kind === 'if');
}

// ---------------------------------------------------------------------------
// 4. The dialect view (Сдев) reads and writes the same canonical text
// ---------------------------------------------------------------------------
const bg = findPreset('sdev-bg')!.spec;
{
  let dFail = 0;
  let n = 0;
  for (const { name, src } of corpus) {
    if (!/^#!sdev v2\b/.test(src)) continue;
    n++;
    const dia = dialectView(src, bg);
    if (fromDialectEdit(src, dia, bg) !== src) { dFail++; if (dFail <= 3) console.log(`FAIL dialect round-trip ${name}`); }
  }
  check(`round-trip text → dialect → text, byte for byte (${n} v2 programs)`, dFail === 0 && n > 0);
}
{
  const dia = dialectView(program, bg);
  check('dialect view uses the dialect words', dia.includes('за всяко p във people') && dia.includes('кажи greet(p)'), dia);
  // change one line in the dialect view
  const edited = dia.replace('кажи "who?"', 'кажи "кой?"');
  const canon = fromDialectEdit(program, edited, bg);
  check('dialect edit: only that canonical line changes', JSON.stringify(changedLines(program, canon)) === '[12]' && canon.split('\n')[11] === '    say "кой?"', canon);
  // add a line written in the dialect
  const added = dia.replace('кажи greet(p)', 'кажи greet(p)\n    нека брой на 1');
  const canon2 = fromDialectEdit(program, added, bg);
  check('dialect insert: the new line arrives in canonical v2', canon2.split('\n')[10] === '    set брой to 1' && canon2.split('\n').length === program.split('\n').length + 1, canon2.split('\n')[10]);
  check('dialect insert: parses', parses(canon2));
  // a canonical line the dialect would normalise is kept as written
  const spaced = program.replace('say "who?"', 'say "who?"   ');
  check('dialect round-trip keeps canonical trailing spaces', fromDialectEdit(spaced, dialectView(spaced, bg), bg) === spaced);
  const spacedEdit = dialectView(spaced, bg).replace('кажи greet(p)', 'кажи p');
  check('…and keeps them when another line is edited', fromDialectEdit(spaced, spacedEdit, bg).includes('say "who?"   '));
}

// ---------------------------------------------------------------------------
// 5. All three views stay in step
// ---------------------------------------------------------------------------
{
  // blocks → canonical → dialect
  const fromBlocks = printBlocks(editField(doc0, [4], 'expr', '["ada", "grace"]'));
  const v = allViews(fromBlocks, bg);
  check('a block edit shows in the dialect view', v.dialect!.includes('нека people на ["ada", "grace"]'), v.dialect!);
  // dialect → canonical → blocks
  const dia = v.dialect!.replace('кажи "who?"', 'кажи "nobody"');
  const canon = fromDialectEdit(fromBlocks, dia, bg);
  const b = blockAt(readBlocks(canon), [5, 'body', 0, 'else', 0]);
  check('a dialect edit shows in the block view', b.kind === 'say' && b.expr === '"nobody"', JSON.stringify(b));
  // text → blocks → dialect, unchanged: everything identical
  const v2 = allViews(program, bg);
  check('unchanged program: every view gives back the same text', printBlocks(v2.blocks) === program && fromDialectEdit(program, v2.dialect!, bg) === program);
}
check('alignLines pairs the common lines', JSON.stringify(alignLines(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd'])) === '[[0,0],[2,2],[3,3]]');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
