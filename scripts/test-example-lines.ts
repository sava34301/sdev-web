/**
 * `# example: expr is expected` lines — parsing, and running them on v1 and v2
 * through the same pipeline as `sdev test`.   npm run test:example-lines
 */
import { findExamples, readExampleResults, withExampleRunner, programOutput } from '../src/lang/tools/examples';
import { prepareAsync, runPrepared } from '../cli/pipeline';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n       got:      ${a}\n       expected: ${e}`); }
}

// parsing
const parsed = findExamples([
  '# example: add(2, 3) is 5',
  '// Example:  is_even(4) is yes',
  '# example: label("this is it") is "this is it"',
  '# example: x is not y',
  '# no example here',
  '    # example: f([1, 2] is [1]) is 1',
].join('\n'));
check('finds 4 example lines', parsed.length, 4);
check('expr/expected split', [parsed[0].expr, parsed[0].expected, parsed[0].fn], ['add(2, 3)', '5', 'add']);
check('case-insensitive marker', parsed[1].expected, 'yes');
check('ignores `is` inside quotes', [parsed[2].expr, parsed[2].expected], ['label("this is it")', '"this is it"']);
check('ignores `is` inside brackets', [parsed[3].expr, parsed[3].expected, parsed[3].line], ['f([1, 2] is [1])', '1', 6]);

async function run(source: string) {
  const examples = findExamples(source);
  const prepared = await prepareAsync(source, {});
  const out: string[] = [];
  const outcome = await runPrepared({ ...prepared, code: withExampleRunner(prepared.code, examples) }, null, {}, (l) => out.push(l));
  return { results: readExampleResults(out, examples, outcome.success ? undefined : outcome.error), own: programOutput(out) };
}

const v2 = await run(`#!sdev v2
# example: add(2, 3) is 5
# example: add(1, 1) is 3
to add with a b
  return a + b
end
say "hello"
`);
check('v2: passing example', v2.results[0].ok, true);
check('v2: failing example reports values', [v2.results[1].ok, v2.results[1].actual, v2.results[1].wanted], [false, '2', '3']);
check('v2: program output kept apart', v2.own, ['hello']);

const v1 = await run(`// example: double(4) is 8
// example: greet("Ana") is "Hi Ana"
conjure double(n) {
  yield n * 2
}
conjure greet(name) {
  yield "Hi " + name
}
`);
check('v1: all examples pass', v1.results.map((r) => r.ok), [true, true]);

const broken = await run(`// example: missing_fn(1) is 1
// example: double(1) is 2
conjure double(n) {
  yield n * 2
}
`);
check('error in an example is reported, not passed', broken.results[0].ok, false);
check('error message attached', Boolean(broken.results[0].error), true);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
