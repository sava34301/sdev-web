import { regexProblem } from '../src/lang/builtins/regex-guard';

let passed = 0;
let failed = 0;

function check(pattern: string, expectUnsafe: boolean) {
  const unsafe = regexProblem(pattern, 'x') !== null;
  if (unsafe === expectUnsafe) {
    passed++;
    console.log(`  ok   ${expectUnsafe ? 'rejects' : 'allows '} ${pattern}`);
  } else {
    failed++;
    console.log(`  FAIL ${pattern}: expected ${expectUnsafe ? 'rejected' : 'allowed'}, got ${unsafe ? 'rejected' : 'allowed'}`);
  }
}

// Catastrophic backtracking must stay blocked.
check('(a+)+', true);
check('(a*)*b', true);
check('(a|a)+', true);
check('(a|ab)*c', true);
check('(\\w|\\d)+$', true);
check('(.|x)*y', true);
check('([a-z]|x)+!', true);
check('(a+|b)*', true);
check('(|a)+', true);
check('([ab]|[bc])+', true);

// Common safe patterns must keep working.
check('"(?:\\\\.|[^"\\\\])*"|\'[^\']*\'', false); // string literal (used by the stdlib)
check('(a|b)+', false);
check('(?:cat|dog)*', false);
check('(\\\\.|[^"\\\\])*', false);
check('(x|[^x])*', false); // branches can never match the same character
check('\\d+(\\.\\d+)?', false);
check('^[a-z]+@[a-z]+\\.[a-z]{2,}$', false);
check('(red|green|blue){1,3}', false);
// Assignment-target pattern from the stdlib: each iteration starts with `[` or `.`.
check('^([\\p{L}_][\\p{L}\\p{N}_]*(?:\\[[^\\]]+\\]|\\.[\\p{L}_][\\p{L}\\p{N}_]*)*)\\s*([-+*/])=\\s*(.+)$', false);
check('(\\[a*\\]|b+)*', true); // second branch starts with a repeated atom
check('(xa*|xb)*', true);       // both branches start with x

if (regexProblem('a'.repeat(1001), '') === null) { failed++; console.log('  FAIL long pattern allowed'); } else { passed++; console.log('  ok   rejects long pattern'); }
if (regexProblem('a', 'a'.repeat(200_001)) === null) { failed++; console.log('  FAIL long text allowed'); } else { passed++; console.log('  ok   rejects long text'); }

console.log(`\nregex guard: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
