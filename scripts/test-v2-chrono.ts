/**
 * Seed VM Time-Travel Debugger, "Why?", "What If?", and "OCE Laws" Test Suite
 * (`scripts/test-v2-chrono.ts`)
 *
 * Run with: node scripts/run-ts.mjs scripts/test-v2-chrono.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { traceV2ChronoAsync, runV2WhatIfAsync } from '../src/studio/v2-chrono';
import { explainWhy, explainWhyOutput, discoverTraceLaws } from '../src/studio/why';

const wasmBuf = fs.readFileSync(path.resolve('public/wasm/sdev-seed.wasm'));
const wasmArrayBuffer = wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength);
globalThis.fetch = (async (url: string | URL | Request) => {
  if (String(url).endsWith('/wasm/sdev-seed.wasm')) {
    return { ok: true, status: 200, arrayBuffer: async () => wasmArrayBuffer } as Response;
  }
  throw new Error(`Unexpected fetch in test: ${String(url)}`);
}) as typeof fetch;

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? `\n    ${detail}` : ''}`); }
};

console.log('=== SDEV v2 Seed VM Time-Travel & Causal Debugger Test Suite ===\n');

// 1. Plain `#!sdev v2` kinematics loop + functions + branches
{
  const prog = [
    '#!sdev v2',
    'to step_vel with v g',
    '  set nv to v - g',
    '  return nv',
    'end',
    'set pos to 100',
    'set vel to 20',
    'set grav to 10',
    'set tick to 0',
    'while tick < 5',
    '  set pos to pos + vel',
    '  set vel to step_vel(vel, grav)',
    '  set tick to tick + 1',
    'end',
    'if pos > 100',
    '  say "above:" + str(pos)',
    'else',
    '  say "below:" + str(pos)',
    'end',
  ].join('\n');

  const res = await traceV2ChronoAsync(prog);
  check('v2 trace succeeds cleanly without leaking probe markers', res.success && res.output.length === 1 && res.output[0] === 'below:100', JSON.stringify(res.output));
  check('v2 trace records chronological steps & variable snapshots', res.chrono.length >= 25 && res.finalVariables.pos === '100' && res.finalVariables.vel === '-30', JSON.stringify(res.finalVariables));
  check('v2 trace records call stack inside function body (`<main>` -> `step_vel`)', res.chrono.some((s) => s.callStack.includes('step_vel') && s.variables.nv !== undefined));
  check('v2 Live Lens records per-line hit counts (`×5` inside loop, `×1` in else branch)', res.liveLens[11]?.hits === 5 && res.liveLens[18]?.hits === 1, JSON.stringify(res.liveLens[11]));
  check('v2 Prism AST builds structured Program tree', res.prism.tree !== null && res.prism.nodeCount >= 8);

  // Causal "Why?" on final `pos` and printed output line 0
  const whyPos = explainWhy(res.why, 'pos');
  check('v2 "Why?" traces `pos` back through loop updates and initial bindings', whyPos.target !== null && whyPos.highlight.includes(6) && whyPos.highlight.includes(11), whyPos.text);

  const whyOut = explainWhyOutput(res.why, 0);
  check('v2 "Why?" on printed output traces back to `pos`, `vel`, and `grav`', whyOut.target !== null && whyOut.highlight.includes(18) && whyOut.highlight.includes(6) && whyOut.highlight.includes(8), whyOut.text);

  // OCE 2.0 Causal Law Discovery on v2 Seed VM trace!
  const oce = discoverTraceLaws(res.chrono);
  check('v2 OCE Laws synthesizes `pos += vel` kinematics law from Seed VM trace', oce.laws.some((l) => l.includes('pos += vel')), JSON.stringify(oce));

  // Counterfactual "What If?" — initial write (`do(grav = 5)`) flips branch to `above:150`
  const wiInit = await runV2WhatIfAsync(prog, 'grav', '5');
  check('v2 "What If?" initial override (`do(grav = 5)`) flips branch output to `above:150`', wiInit.report.applied && wiInit.after.output[0] === 'above:150', JSON.stringify(wiInit.report));

  // Counterfactual "What If?" — mid-execution step override (`vel` after 2nd iteration, when vel === 0 -> 50)
  const stepAfterIter2 = res.chrono.find((s) => s.line === 13 && s.variables.tick === '2');
  check('Found v2 step cursor at tick === 2', Boolean(stepAfterIter2));
  const wiStep = await runV2WhatIfAsync(prog, 'vel', '50', { atEventCount: stepAfterIter2?.eventCount });
  check('v2 step-scoped "What If?" overrides `vel` mid-loop on Seed VM (`above:250`)', wiStep.report.applied && wiStep.report.original === '0' && wiStep.after.output[0] === 'above:250', JSON.stringify({ orig: wiStep.report.original, out: wiStep.after.output }));
}

// 2. Extended `#!sdev v2` with `record` (without `deriving show`, testing automatic `opaqueIds` probe fallback!)
{
  const extProg = [
    '#!sdev v2',
    'record Box',
    '  width is number',
    '  height is number',
    'end',
    'set b to Box(width: 6, height: 7)',
    'set area to b.width * b.height',
    'say area',
  ].join('\n');

  const extRes = await traceV2ChronoAsync(extProg);
  check('Extended v2 with opaque `record` auto-downgrades record probe and runs cleanly', extRes.success && extRes.output[0] === '42', extRes.error ?? JSON.stringify(extRes.output));
  check('Extended v2 traces derived scalar `area = 42` with accurate line numbers', extRes.finalVariables.area === '42' && extRes.liveLens[7]?.display === 'area = 42', JSON.stringify(extRes.finalVariables));
}

// 3. `#!sdev v2` with `use "lang/stdlib/v2/tensor.sdev"` — live Tensor inspection inside Chrono Memory!
{
  const tensorProg = [
    '#!sdev v2',
    'use "lang/stdlib/v2/tensor.sdev"',
    'set m to tensor_eye(2)',
    'set scaled to tensor_scale(m, 3.5)',
    'say tensor_sum(scaled)',
  ].join('\n');

  const tRes = await traceV2ChronoAsync(tensorProg);
  check('v2 Chrono formats N-D tensors directly in Memory Inspector (`[[3.5, 0], [0, 3.5]]`)', tRes.success && tRes.finalVariables.scaled === '[[3.5, 0], [0, 3.5]]' && tRes.output[0] === '7', JSON.stringify(tRes.finalVariables));
}

// 4. Classic Extended (`forge`/`be`/`speak` + `record`) compiled via Seed VM
{
  const clExtProg = [
    'record Vec ::',
    '  dx: number be 0',
    '  dy: number be 0',
    ';;',
    'forge v be Vec(dx: 3, dy: 4)',
    'forge mag2 be v.dx * v.dx + v.dy * v.dy',
    'speak(mag2)',
  ].join('\n');

  const clRes = await traceV2ChronoAsync(clExtProg);
  check('Classic Extended (`forge` + `record`) traces cleanly on Seed VM (`mag2 = 25`)', clRes.success && clRes.output[0] === '25' && clRes.finalVariables.mag2 === '25', clRes.error ?? JSON.stringify(clRes));
}

console.log(`\nv2 Chrono Suite: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
