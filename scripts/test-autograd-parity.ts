// 5-Runtime Reverse-Mode Autograd & Adam Optimizer Parity Gate:
//   node scripts/run-ts.mjs scripts/test-autograd-parity.ts
// Verifies byte-for-byte identical gradients, broadcast un-reduction,
// softmax cross-entropy, and 180-step Adam XOR MLP training across:
//   1. SDEV v2 Seed VM (WASM) via `bin/sdevhost.mjs`
//   2. Classic SDEV v1 (`Float64Array` builtins) in Browser TypeScript
//   3. `!#ai` AI-dialect in Browser TypeScript
//   4. Standalone Python interpreter (`public/sdev-interpreter.py`)
//   5. `!#ai` AI-dialect in Standalone Python
//   6. Standalone 64-bit Windows PE32+ `.exe` (`--target windows`)

import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execute, executeAsync } from '../src/lang/index';

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? `\n    ${detail}` : ''}`); }
};
const lines = (s: string) => s.split('\n').map((l) => l.trimEnd()).filter((l) => l.length > 0).join('\n');
const run = (cmd: string, args: string[]) => {
  try { return execFileSync(cmd, args, { encoding: 'utf8', timeout: 300_000 }); }
  catch (e) { return String((e as { stdout?: string }).stdout ?? '') + String(e); }
};
const classic = (path: string) => {
  const r = execute(readFileSync(path, 'utf8'), {} as never);
  return (r.success ? '' : `ERROR ${r.error}\n`) + (r.output ?? []).join('\n');
};

const pythonBin = (() => {
  for (const bin of ['python', 'python3']) {
    try {
      const v = execFileSync(bin, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      if (/^Python\s+\d/i.test(v)) return bin;
    } catch { /* try next */ }
  }
  return 'python';
})();

console.log('=== SDEV 5-Runtime Reverse-Mode Autograd & Adam XOR Parity Suite ===\n');

const v2 = lines(run('node', ['bin/sdevhost.mjs', 'scripts/test-autograd.sdev']));
const v2Lines = v2.split('\n');

check('v2 Seed VM computes exact dy/dx of (3x+2)^2 at x=2.5 (y=90.25, dx=57)', v2Lines[0] === '[90.25]:[57]', v2);
check('v2 Seed VM un-reduces broadcast bias gradient [3, 2] -> [1, 2]', v2Lines[1] === '[[3, 3]]', v2Lines[1]);
check('v2 Seed VM computes softmax cross-entropy row-sum-zero gradient', v2Lines[3] === '0', v2Lines[3]);
check('v2 Seed VM trains 2-layer XOR MLP via Adam to 100% accuracy (`0,1,1,0`) & loss < 0.01', v2Lines[4] === '0,1,1,0' && v2Lines[5] === '1', v2);

const tsOut = lines(classic('scripts/test-autograd-classic.sdev'));
check('Browser TS Float64Array Autograd & Adam === v2 Seed VM', tsOut === v2, `TS:\n${tsOut}\n\nV2:\n${v2}`);

const pyOut = lines(run(pythonBin, ['public/sdev-interpreter.py', 'scripts/test-autograd-classic.sdev']));
check('Standalone Python Autograd & Adam === v2 Seed VM', pyOut === v2, `PY:\n${pyOut}\n\nV2:\n${v2}`);

const aiRes = await executeAsync(readFileSync('scripts/test-autograd-ai.sdev', 'utf8'), {} as never);
const aiOut = lines((aiRes.output ?? []).join('\n'));
check('!#ai dialect (Browser TS) Autograd & Adam === v2 Seed VM', aiRes.success && aiOut === v2, aiRes.error ?? `AI:\n${aiOut}`);

const aiPyOut = lines(run(pythonBin, ['public/sdev-interpreter.py', 'scripts/test-autograd-ai.sdev']));
check('!#ai dialect (Standalone Python) Autograd & Adam === v2 Seed VM', aiPyOut === v2, `AI-PY:\n${aiPyOut}`);

if (process.platform === 'win32') {
  const dir = mkdtempSync(join(tmpdir(), 'autograd-win64-'));
  try {
    const exe = join(dir, 'autograd.exe');
    run('node', ['scripts/sdev-native.mjs', 'scripts/test-autograd.sdev', '--target', 'windows', '-o', exe]);
    const exeOut = existsSync(exe) ? lines(run(exe, [])) : 'MISSING_EXE';
    check('Standalone Win64 PE32+ .exe trains XOR MLP identically to v2 Seed VM', exeOut === v2, `EXE:\n${exeOut}\n\nV2:\n${v2}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`\nAutograd Parity Suite: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
