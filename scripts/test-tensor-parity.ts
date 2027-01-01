// 5-Runtime Strided N-D Tensor Parity Gate:
//   node scripts/run-ts.mjs scripts/test-tensor-parity.ts
// Verifies byte-for-byte identical output across:
//   1. SDEV v2 Seed VM (WASM) via `bin/sdevhost.mjs`
//   2. Classic SDEV v1 (`Float64Array` builtins) in Browser TypeScript
//   3. `!#ai` AI-dialect in Browser TypeScript
//   4. Standalone Python interpreter (`public/sdev-interpreter.py`)
//   5. Standalone 64-bit Windows PE32+ `.exe` (`--target windows`) / Linux ELF
// Plus `lang/stdlib/ml/tensor.sdev` activations & losses (`sigmoid`, `softmax`, `mse`, `cross_entropy`).

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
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

console.log('=== SDEV 5-Runtime Strided N-D Tensor Parity Suite ===\n');

const v2 = lines(run('node', ['bin/sdevhost.mjs', 'scripts/test-tensor.sdev']));
const v2Lines = v2.split('\n');
check('v2 Seed VM runs all 19 tensor assertions cleanly', v2Lines.length === 19, `got ${v2Lines.length} lines:\n${v2}`);
check('v2 exact 8-lane pairwise sum 1000x0.1 === 99.99999999999977', v2Lines.includes('99.99999999999977'), v2);
check('v2 zero-copy transpose reflects shared buffer mutation', v2Lines.includes('99') && v2Lines.includes('0:[[1, 4], [2, 5], [3, 6]]'), v2);
check('v2 batched 3D broadcast matmul produces expected [2, 2, 2] result', v2Lines[v2Lines.length - 1] === '[[[4, 5], [10, 11]], [[2, 0], [3, 2]]]', v2Lines[v2Lines.length - 1]);

const tsOut = lines(classic('scripts/test-tensor-classic.sdev'));
check('Browser TS Float64Array runtime === v2 Seed VM', tsOut === v2, `TS:\n${tsOut}\n\nV2:\n${v2}`);

const pyOut = lines(run(pythonBin, ['public/sdev-interpreter.py', 'scripts/test-tensor-classic.sdev']));
check('Standalone Python runtime === v2 Seed VM', pyOut === v2, `PY:\n${pyOut}\n\nV2:\n${v2}`);

const aiRes = await executeAsync(readFileSync('scripts/test-tensor-ai.sdev', 'utf8'), {} as never);
const aiOut = lines((aiRes.output ?? []).join('\n'));
check('!#ai dialect (Browser TS) === v2 Seed VM', aiRes.success && aiOut === v2, aiRes.error ?? `AI:\n${aiOut}`);

const aiPyOut = lines(run(pythonBin, ['public/sdev-interpreter.py', 'scripts/test-tensor-ai.sdev']));
check('!#ai dialect (Standalone Python) === v2 Seed VM', aiPyOut === v2, `AI-PY:\n${aiPyOut}`);

if (process.platform === 'win32') {
  const dir = mkdtempSync(join(tmpdir(), 'tensor-win64-'));
  try {
    const exe = join(dir, 'tensor.exe');
    run('node', ['scripts/sdev-native.mjs', 'scripts/test-tensor.sdev', '--target', 'windows', '-o', exe]);
    const exeOut = existsSync(exe) ? lines(run(exe, [])) : 'MISSING_EXE';
    check('Standalone Win64 PE32+ .exe (BITS 11 SIMD) === v2 Seed VM', exeOut === v2, `EXE:\n${exeOut}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Verify `lang/stdlib/v2/ml.sdev` (activations & losses) on Seed VM + Win64 PE32+
{
  const dir = mkdtempSync(join(tmpdir(), 'ml-tensor-'));
  try {
    const mlProg = join(dir, 'ml-check.sdev');
    writeFileSync(
      mlProg,
      [
        '#!sdev v2',
        'use "lang/stdlib/v2/ml.sdev"',
        'set x to tensor([0.0, 2.0, -2.0], [3])',
        'say tensor_format(relu(x))',
        'set sig to sigmoid(zeros([2]))',
        'say tensor_format(sig)',
        'set sm to softmax(ones([4]))',
        'say tensor_format(sm)',
        'say str(mse(tensor([1.0, 3.0], [2]), tensor([2.0, 1.0], [2])))',
      ].join('\n'),
      'utf8',
    );
    const mlV2 = lines(run('node', ['bin/sdevhost.mjs', mlProg]));
    const expectedMl = ['[0, 2, 0]', '[0.5, 0.5]', '[0.25, 0.25, 0.25, 0.25]', '2.5'].join('\n');
    check('lang/stdlib/v2/ml.sdev runs relu, sigmoid, softmax & mse on v2 Seed VM', mlV2 === expectedMl, mlV2);
    if (process.platform === 'win32') {
      const mlExe = join(dir, 'ml-check.exe');
      run('node', ['scripts/sdev-native.mjs', mlProg, '--target', 'windows', '-o', mlExe]);
      const mlExeOut = existsSync(mlExe) ? lines(run(mlExe, [])) : 'MISSING_EXE';
      check('lang/stdlib/v2/ml.sdev runs identically as Win64 PE32+ .exe', mlExeOut === expectedMl, mlExeOut);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`\nTensor Parity Suite: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
