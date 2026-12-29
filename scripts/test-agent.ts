import { readFileSync } from 'node:fs';
/**
 * The understanding agent: rules, memory, directives and dialect promotion.
 * Run with: npm run test:agent
 */
import { understand, repair, scanDirectives, promoteToDialect, setMemoryStore, emptyMemory, parses, type AgentMemory } from '../src/lang/agent';
import { parseError } from '../src/lang/agent/sense';
import { execute } from '../src/lang';

let memory: AgentMemory = emptyMemory();
setMemoryStore({ load: () => memory, save: (m) => { memory = m; } });

let passed = 0;
let failed = 0;

function check(name: string, actual: string, expected: string) {
  const a = actual.trim().replace(/[ \t]+/g, ' ');
  const e = expected.trim().replace(/[ \t]+/g, ' ');
  if (a === e) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n       got:      ${a.replace(/\n/g, ' | ')}\n       expected: ${e.replace(/\n/g, ' | ')}`); }
}

function canon(src: string): string {
  return repair(src).source;
}

console.log('understanding agent');

// ---- the user's own example -----------------------------------------
check(
  'output / out / will be / terminal',
  canon('output Hello\nout Nothing\nname1 will be Twenty\nterminal name1'),
  'say "Hello"\nsay nothing\nset name1 to 20\nsay name1',
);

check('print with quotes', canon('print "hi there"'), 'say "hi there"');
check('echo a variable', canon('set x to 3\necho x'), 'set x to 3\nsay x');
check('equals assignment', canon('total = 4 + 5'), 'set total to 4 + 5');
check('becomes assignment', canon('age becomes 21'), 'set age to 21');
check('several statements on a line', canon('output A; output B'), 'say "A"\nsay "B"');
check('loose condition', canon('if age is greater than 18'), 'if age > 18');
check('at least', canon('if age at least 18'), 'if age is or more 18');
check('function declaration', canon('def greet(name):'), 'to greet with name');
check('foreach loop', canon('for each item in list:'), 'for each item in list');
check('braces close', canon('}'), 'end');
check('give back', canon('give back 7'), 'return 7');
check('one-line if … then becomes a block', canon('if x > 3 then print "big"'), 'if x > 3\n  say "big"\nend');
check('if … then keeps "then" inside text', canon('if x > 3 then print "and then"'), 'if x > 3\n  say "and then"\nend');
check('if … then: still opens a block', canon('if x > 3 then:'), 'if x > 3');
{
  const src = 'x is 5\nprint x * 2\nif x > 3 then print "big"\n';
  const u = understand(src).source;
  check('syntax-free one-line if', u, 'set x to 5\nsay x * 2\nif x > 3\n  say "big"\nend');
  const run = execute(u);
  check('syntax-free one-line if runs', run.output.join('|'), '10|big');
}

// ---- directives -------------------------------------------------------
const off = scanDirectives('!#agent:off\nsay "x"');
check('directive off', String(off.mode), 'off');
check('directive stripped', off.source.trim(), 'say "x"');
check('directive local', String(scanDirectives('!#agent:local').brain), 'local');
check('directive online', String(scanDirectives('!#agent: online').brain), 'online');

const disabled = understand('!#agent:off\nterminal hi');
check('off leaves the file alone', disabled.source.trim(), 'terminal hi');

// ---- canonical files are untouched -----------------------------------
const clean = 'set x to 2\nsay x\n';
check('canonical stays byte-identical', understand(clean).source, clean);

// ---- memory ------------------------------------------------------------
memory = emptyMemory();
understand('shout "hi"');
check('remembers the user word', memory.words['shout']?.intent ?? 'none', 'say');
check('counts programs', String(memory.programs), '1');

// ---- promotion to a dialect -------------------------------------------
const spec = promoteToDialect({ name: 'My words', memory });
check('promoted dialect slug', spec.meta.slug, 'my-words');
check('promoted synonym', (spec.synonyms['say'] ?? []).join(','), 'shout');

// ---- end to end through the interpreter -------------------------------
const run = execute('output Hello\nname1 will be Twenty\nterminal name1');
check('runs end to end', run.output.join('|'), 'Hello|20');

// ---- sentence-style program from a real user session -------------------
const sentences = understand([
  'I want function called 11 with variable named tuesday',
  'i need wednesday to be tuesday + 1',
  'say to terminal wednesday',
  '',
  'call 11 with 2',
].join('\n')).source;
check('sentence function', sentences.split('\n')[0], 'to n11 with tuesday');
check('sentence assignment', sentences.split('\n')[1].trim(), 'set wednesday to tuesday + 1');
check('sentence say', sentences.split('\n')[2].trim(), 'say wednesday');
check('sentence closes block', String(sentences.includes('end')), 'true');
check('sentence call', String(sentences.includes('n11(2)')), 'true');
check('sentence runs', execute(sentences).output.join('|'), '3');

// ---- working sdev is never rewritten -------------------------------------
memory = emptyMemory();
for (const src of [
  'forge double be x -> x * 2\nspeak(double(5))',
  'forge data be :: "score": 100, "name": "Alice" ;;\nspeak(data["score"])',
  'conjure total(nums) ::\n  yield fold(nums, 0, (acc, x) -> acc + x)\n;;\nspeak(total([1, 2, 3]))',
  'forge n be 3\nponder n > 2 ::\n  speak("big")\n;;',
  // constants, and several names at once
  'fixed base be 10\nfixed limit be base * 2\nspeak(limit)',
  'const base be 10\nspeak(base)',
  'fixed n: number be 4\nspeak(n)',
  'fixed a, b be [1, 2]\nforge c, d be [a, b]\nspeak(c + d)',
  // a function of the file's own that is called like another word for `say`
  '#!sdev v2\nto show with x\n  say x\nend\nshow("hi")\nto tell with x\n  say x + 1\nend\ntell(2)',
]) check(`working file untouched: ${src.split('\n')[0]}`, understand(src).source, src);

// ---- rules keep code that is already code ---------------------------------
check('call keeps its bracket', repair('set p to int(s)\nsay p').source, 'set p to int(s)\nsay p');
check('parameter named a', repair('to add with a b\n  return a + b\nend').source, 'to add with a b\n  return a + b\nend');
check('method call kept', repair('set c to new Counter()\nc.start(5)').source, 'set c to new Counter()\nc.start(5)');

// ---- hardware board blocks are firmware, never rewritten -------------------
memory = emptyMemory();
const boardColon = 'board "uno" ::\n  conjure setup() ::\n    pin led be output\n    speak("ready")\n  ;;\n  conjure loop() ::\n    pin led toggle\n    wait 500\n  ;;\n;;\n';
const boardBrace = 'board "uno" {\n  conjure setup() {\n    pin 13 be output\n    serial begin 9600\n  }\n  conjure loop() {\n    pin 13 write high\n    wait 500\n  }\n}\n';
check('board :: block kept byte for byte', understand(boardColon).source, boardColon);
check('board { } block kept byte for byte', understand(boardBrace).source, boardBrace);
{
  const r = understand('output Hello\n' + boardBrace);
  check('sdev around a board block is still understood', r.source, 'speak("Hello")\n' + boardBrace);
}
// ---- hardware: loose board code is read into the hardware language ---------
memory = emptyMemory();
check('hardware: plain words become pin and wait statements',
  understand('board "uno" ::\n  conjure setup() ::\n    set pin 13 as output\n  ;;\n  conjure loop() ::\n    turn on the led\n    wait one second\n    turn off pin 13\n    wait half a second\n  ;;\n;;\n').source,
  'board "uno" ::\n  conjure setup() ::\n    pin 13 be output\n  ;;\n  conjure loop() ::\n    pin led on\n    wait 1 second\n    pin 13 off\n    wait 500\n  ;;\n;;\n');
check('hardware: Python-style blocks get setup(), loop() and their ;;',
  understand('board uno:\n  setup:\n    make the led an output\n  loop:\n    blink the led every 200 ms\n    if pin 2 is high:\n      beep on pin 8 at 440 for 200 ms\n    else:\n      toggle pin 12\n').source,
  'board "uno" ::\n  conjure setup() ::\n    pin led be output\n  ;;\n  conjure loop() ::\n    pin led on\n    wait 200\n    pin led off\n    wait 200\n    ponder read pin 2 equals HIGH ::\n      tone 8 440 200\n    otherwise ::\n      pin 12 toggle\n    ;;\n  ;;\n;;\n');
check('hardware: the documented script-style example gets setup() and loop()',
  understand('board "uno"\n  pin 13 is output\n  forever\n    turn 13 on ; wait 500ms\n    turn 13 off; wait 500ms\n  end\nend\n').source,
  'board "uno" ::\n  conjure setup() ::\n    pin 13 be output\n  ;;\n  conjure loop() ::\n    pin 13 on\n    wait 500\n    pin 13 off\n    wait 500\n  ;;\n;;\n');
{
  const r = understand('board "uno" ::\n  conjure setup() ::\n  ;;\n  conjure loop() ::\n    do the macarena with the servo\n  ;;\n;;\n');
  check('hardware: a line no rule can read is reported, not guessed', JSON.stringify(r.unresolved), '[5]');
}
check('parses returns true for valid code', String(parses('set x to 5') && parses('to foo() \n 1 \n end')), 'true');
check('parses returns false for invalid code', String(!parses('set x to') && !parses('function () {')), 'true');
check('parseError returns null for valid code and string for invalid', String(parseError('set x to 5') === null && typeof parseError('set x to') === 'string'), 'true');
check('a call with a list argument stays a call, not a string (and normal sdev stays normal sdev)',
  understand('forge x be randn([4, 8])\nspeak(x)', { learn: false, fresh: true }).source,
  'forge x be randn([4, 8])\nspeak(x)');
check('names from linked / project files count as defined (file left as written)',
  understand('forge x be randn([4, 8])\nspeak(x)', { learn: false, fresh: true, projectNames: ['randn'] }).source,
  'forge x be randn([4, 8])\nspeak(x)');
check('constants keep their names and stay constants when another line needs a reading',
  understand('conjure f() ::\n  yield limit\n;;\nconst base = 10\nfixed limit be base\nshout f() + 1').source,
  'conjure f() ::\n  yield limit\n;;\nconst base = 10\nfixed limit be base\nsay f() + 1');
check('a typed constant is known when another line needs a reading',
  understand('fixed n: number be 4\nshout n').source, 'fixed n: number be 4\nsay n');
// A memory from before may hold `speak` as somebody's word; a program with it still runs as written.
memory = emptyMemory();
understand('speak(1)');
memory.words.speak = { intent: 'say', hits: 4 };
memory.names.f = 24;
check('a learned `speak` does not make working code need a reading',
  understand('forge n be 3\nspeak(f"q{n}")').source, 'forge n be 3\nspeak(f"q{n}")');
// ---- shapes: layouts are set aside while the rest of the file is read ----
{
  const classic = 'shape Reg ::\n  ctrl u32\n  data u32\n;;\nforge base be ram_take(64)\nforge r be Reg at base\nr.ctrl be 7\nspeak(r.ctrl)\nspeak(size_of(Reg))\n';
  check('shapes: a working classic shape file is left as written',
    understand(classic, { learn: false, fresh: true }).source, classic);
  const r = understand(classic.replace('speak(r.ctrl)', 'print r.ctrl'), { learn: false, fresh: true });
  check('shapes: a loose line is read; the block and its view keep their shape',
    r.source, 'shape Reg ::\n  ctrl u32\n  data u32\n;;\nforge base be ram_take(64)\nforge r be Reg at base\nr.ctrl be 7\nsay r.ctrl\nspeak(size_of(Reg))\n');
  const ran = execute(r.source, { agent: 'off' } as never) as { success: boolean; output?: string[]; error?: string };
  check('shapes: that reading runs (views keep their classic spelling)', ran.success ? (ran.output ?? []).join('|') : `ERROR ${ran.error}`, '7|8');
  const v2 = 'shape Reg\n  ctrl u32 at 4\nend\nset r to Reg at ram_take(8)\nset r.ctrl to 7\nprint r.ctrl\nsay size_of(Reg)\n';
  check('shapes: v2 shape blocks and views survive a reading',
    understand(v2, { learn: false, fresh: true }).source, v2.replace('print r.ctrl', 'say r.ctrl'));
  for (const f of ['scripts/test-lowlevel.sdev', 'scripts/test-lowlevel-classic.sdev']) {
    const text = readFileSync(f, 'utf8');
    check(`shapes: ${f} (working low-level code) is left as written`, String(understand(text, { learn: false, fresh: true }).source === text), 'true');
  }
  const broken = 'shape Reg ::\n  ctrl u99\n;;\nforge r be Reg at 0\nprint r.ctrl\n';
  check('shapes: a file whose shapes are wrong is left as written',
    understand(broken, { learn: false, fresh: true }).source, broken);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
