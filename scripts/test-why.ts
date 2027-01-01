/**
 * "Why?" / "What if?" in the time-travel debugger (`src/studio/why.ts`).
 * Run with: npm run test:why
 */
import { readFileSync } from 'node:fs';
import { runStudioCode, runWhatIf } from '../src/studio/runner';
import { explainWhy, explainWhyOutput, dependentLines, parseOverride, discoverTraceLaws } from '../src/studio/why';

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); }
};
const same = (a: number[], b: number[]) => JSON.stringify(a) === JSON.stringify(b);

// 1. A small program: the chain is exactly the lines that fed the value.
const small = [
  'forge g be 10',        // 1
  'forge t be 3',         // 2
  'forge unused be 99',   // 3
  'forge v be g * t',     // 4
  'forge d be v / 2',     // 5
  'speak("d = " + str(d))', // 6
].join('\n');
const r1 = runStudioCode(small);
check('small: runs', r1.success && r1.output[0] === 'd = 15', r1.error ?? r1.output.join('|'));
const w1 = explainWhy(r1.why!, 'd');
check('small: why d = 15', w1.subject === 'd = 15' && same([...w1.highlight].sort((a, b) => a - b), [1, 2, 4, 5]), JSON.stringify(w1.highlight));
check('small: unrelated line not in chain', !w1.highlight.includes(3));
const o1 = explainWhyOutput(r1.why!, 0);
check('small: why the printed line', same(o1.highlight, [1, 2, 4, 5, 6]), JSON.stringify(o1.highlight));
check('small: dependents of t', same(dependentLines(r1.why!, 't'), [2, 4, 5, 6]), JSON.stringify(dependentLines(r1.why!, 't')));
const wi1 = runWhatIf(small, 't', '5');
check('small: what if t = 5', wi1.report.applied && wi1.report.outputChanges.length === 1 && wi1.report.outputChanges[0].after === 'd = 25', wi1.report.text);
check('small: what-if text names the change', /"d = 15" becomes "d = 25"/.test(wi1.report.text), wi1.report.text);
const wi1b = runWhatIf(small, 'unused', '1');
check('small: what if an unread variable', wi1b.report.outputChanges.length === 0 && /Nothing that the program prints changes/.test(wi1b.report.text), wi1b.report.text);

// 2. Scopes: a function's local name never stands in for a global of the same name.
const scoped = [
  'forge x be 1',                 // 1
  'forge k be 7',                 // 2
  'conjure double(x) ::',          // 3
  '  forge y be x * 2',           // 4
  '  yield y',                    // 5
  ';;',                           // 6
  'forge r be double(k)',         // 7
  'speak(str(r) + " " + str(x))', // 8
].join('\n');
const r2 = runStudioCode(scoped);
check('scoped: runs', r2.success && r2.output[0] === '14 1', r2.error ?? r2.output.join('|'));
const w2 = explainWhy(r2.why!, 'r');
check('scoped: r comes from k through the function', same([...w2.highlight].sort((a, b) => a - b), [2, 4, 5, 7]), JSON.stringify(w2.highlight));
check('scoped: the global x is not in r\'s chain', !w2.highlight.includes(1));

// 3. Loops and branches: the deciding conditions are part of the chain.
const loop = [
  'forge total be 0',             // 1
  'forge xs be [3, 8, 1, 9]',     // 2
  'iterate n through xs ::',      // 3
  '  ponder n > 5 ::',            // 4
  '    total be total + n',       // 5
  '  ;;',                         // 6
  ';;',                           // 7
  'speak(total)',                 // 8
].join('\n');
const r3 = runStudioCode(loop);
check('loop: runs', r3.success && r3.output[0] === '17', r3.error ?? r3.output.join('|'));
const w3 = explainWhy(r3.why!, 'total');
check('loop: chain has the loop, the condition and the update', same(w3.highlight, [1, 2, 3, 4, 5]), JSON.stringify(w3.highlight));
const at = r3.chrono.find((s) => s.line === 5)!;
const w3a = explainWhy(r3.why!, 'total', at.eventCount);
check('loop: why at an earlier step uses that step\'s value', w3a.subject === 'total = 8', w3a.subject);
const wi3 = runWhatIf(loop, 'xs', '[10, 20]');
check('loop: what if xs changes', wi3.report.outputChanges[0]?.after === '30', wi3.report.text);

// 4. What-if never hangs: a value that makes the loop endless is stopped.
const endless = ['forge step be 1', 'forge n be 0', 'cycle n != 10 ::', '  n be n + step', ';;', 'speak(n)'].join('\n');
const wi4 = runWhatIf(endless, 'step', '3', { maxNodes: 20000 });
check('endless: stopped with a message', !!wi4.after.error && /Stopped after/.test(wi4.after.error), wi4.after.error);
check('endless: the report says so', /stops with an error/.test(wi4.report.text), wi4.report.text);

// 5. parseOverride reads sdev-ish literals.
check('override number', parseOverride(' 5 ') === 5);
check('override text', parseOverride('"hi"') === 'hi');
check('override truth', parseOverride('yes') === true);
check('override list', JSON.stringify(parseOverride('[1, 2]')) === '[1,2]');

// 6. The quiz example (!#ai): "why" walks the answers, "what if" changes the score line.
const quiz = readFileSync('public/samples/quiz.ai.sdev', 'utf8');
const rq = runStudioCode(quiz, { maxChronoSteps: 600 });
check('quiz: traced (not the fallback)', rq.success && !!rq.why && rq.why.events.length > 20, rq.error);
check('quiz: auto-demo answers', rq.output[rq.output.length - 1] === 'Final score: 3 / 3', rq.output.join('|'));
const quizLines = quiz.split('\n');
const lineOf = (needle: string) => quizLines.findIndex((l) => l.includes(needle)) + 1;
const wq = explainWhy(rq.why!, 'score');
const expectQ = [lineOf('v questions'), lineOf('v score = 0'), lineOf('each q in'), lineOf('v raw_ans'), lineOf('v ans ='), lineOf('? ans == ""'), lineOf('ans = q[2]'), lineOf('? ans == q[1]'), lineOf('score += 1')];
check('quiz: why score = 3', wq.subject === 'score = 3' && expectQ.every((l) => wq.highlight.includes(l)), `${JSON.stringify(wq.highlight)} vs ${JSON.stringify(expectQ)}`);
check('quiz: the final print is not part of why score is 3', !wq.highlight.includes(lineOf('Final score')));
const wiq = runWhatIf(quiz, 'questions', '[["Capital of Bulgaria?", "sofia", "varna"]]');
check('quiz: what if the demo answer is wrong', wiq.report.outputChanges.some((c) => c.after === 'Final score: 0 / 1'), wiq.report.text);

// 7. The gravity example: py's chain is the physics update; a different start changes the drawing.
const examples = readFileSync('src/components/ExampleCode.tsx', 'utf8');
const gStart = examples.indexOf('// Observational Causal Engine + Paper');
const gEnd = examples.indexOf('speak(oce_describe(m, names))', gStart) + 'speak(oce_describe(m, names))'.length;
const gravity = examples.slice(gStart, gEnd);
const gLines = gravity.split('\n');
const gLine = (needle: string) => gLines.findIndex((l) => l.includes(needle)) + 1;
const rg = runStudioCode(gravity);
check('gravity: traced', rg.success && !!rg.why && rg.canvasCommands.length > 0, rg.error);
const wg = explainWhy(rg.why!, 'py');
const expectG = [gLine('forge w be'), gLine('w[2][0] be 0'), gLine('forge step be 0'), gLine('cycle step < 6'), gLine('forge v be w[2][2]'), gLine('w[2][2] be v - 10'), gLine('w[2][1] be w[2][1] + v'), gLine('forge py be'), gLine('step be step + 1')];
check('gravity: why py', same([...wg.highlight].sort((a, b) => a - b), [...expectG].sort((a, b) => a - b)), `${JSON.stringify(wg.highlight)} vs ${JSON.stringify(expectG)}`);
check('gravity: px is not why py is', !wg.highlight.includes(gLine('forge px be')));
const wig = runWhatIf(gravity, 'step', '3');
check('gravity: what if step started at 3', wig.report.canvasChanges > 0 && wig.report.outputChanges.length > 0, wig.report.text);
check('gravity: the explanation names the canvas', /drawing commands? on the canvas change/.test(wig.report.text), wig.report.text);

// 8. Step-scoped counterfactual intervention (`atEventCount`) & OCE causal trace law discovery (`discoverTraceLaws`)
const kinematics = [
  'forge pos be 100',           // 1
  'forge vel be 0',             // 2
  'forge tick be 0',            // 3
  'cycle tick < 5 ::',          // 4
  '  vel be vel - 10',          // 5
  '  pos be pos + vel',         // 6
  '  tick be tick + 1',         // 7
  ';;',                         // 8
  'speak("pos=" + str(pos))',   // 9
].join('\n');
const rk = runStudioCode(kinematics);
check('kinematics: factual run reaches pos=-50', rk.success && rk.output[0] === 'pos=-50', rk.output.join('|'));

// Intervene mid-flight on the 3rd write of `vel` (when vel becomes -20 on iteration 2) -> override to +30!
const midStep = rk.chrono.find((s) => s.line === 5 && s.variables.vel === '-20')!;
const wik = runWhatIf(kinematics, 'vel', '30', { atEventCount: midStep.eventCount });
check('kinematics: step-scoped intervention applies mid-loop instead of tick 0',
  wik.report.applied && wik.report.original === '-20' && wik.report.outputChanges[0]?.after === 'pos=150',
  JSON.stringify(wik.report));

// OCE causal law discovery over the recorded Chrono trajectory
const oceTrace = discoverTraceLaws(rk.chrono);
check('OCE trace discovery synthesizes vel += -10 and arithmetic generator',
  oceTrace.laws.some((l) => l.includes('vel += -10')) &&
  oceTrace.forecasts.some((f) => f.name === 'vel' && f.nextValue === -60) &&
  oceTrace.forecasts.some((f) => f.name === 'tick' && f.nextValue === 6),
  JSON.stringify(oceTrace));

console.log(`test:why — ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
