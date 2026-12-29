/**
 * Regression gate for the 5 Cortex + Understander + IDE integration fixes:
 *   1. IDE compiles & supports Cortex (runtime mode, leading comments, unlabelled Cortex mode, VFS imports, linter)
 *   2. Mixed-version Cortex files (Cortex + v1 + v2 + sdev:ai + `#` comments + top-level statements in one file)
 *   3. Understander understands Cortex (unlabelled Cortex & mixed Cortex -> runnable canonical normal sdev)
 *   4. Bytecode IR, Time-Travel, Live Scratchpad, Outline & IDE tools use understood code (and trace Cortex directly)
 *   5. Understander outputs normal sdev (never forcing `#!sdev v2` or rewriting normal v1 `forge`/`conjure`/`;;` to v2)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import '../cli/env';
import { RUNTIMES } from '../src/ide/runtimes';
import { lintEditorFile, isCortexHeader } from '../src/components/ide/lintSdev';
import { understand, understandAsync } from '../src/lang/agent';
import { execute, executeAsync, executeCortex } from '../src/lang/runtime/executor';
import { Lexer } from '../src/lang/core/lexer';
import { Parser } from '../src/lang/core/parser';
import { Compiler } from '../src/lang/runtime/compiler';
import { VM } from '../src/lang/runtime/vm';
import { disassemble } from '../src/lang/runtime/bytecode';
import { runStudioCode } from '../src/studio/runner';
import { evaluateLiveScratchpad } from '../src/studio/eval-live';
import { extractSymbols } from '../src/lang/tools/symbols';

const ROOT = process.cwd();
process.env.SDEV_SEED_WASM = path.join(ROOT, 'public/wasm/sdev-seed.wasm');

let passed = 0;
let failed = 0;
function check(label: string, cond: unknown, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failed++;
    console.error(`  FAIL ${label}${detail ? `\n       ${detail}` : ''}`);
  }
}

console.log('1. IDE Cortex runtime, header detection & diagnostics');
{
  check('RUNTIMES includes cortex engine', RUNTIMES.some((r) => r.id === 'cortex'));
  check('isCortexHeader recognizes line-1 #!sdev cortex', isCortexHeader('#!sdev cortex\nfn main() -> none {}\n'));
  check(
    'isCortexHeader recognizes #!sdev cortex after leading IDE starter comment',
    isCortexHeader('# untitled-1.sdev\n\n#!sdev cortex\nfn main() -> none {}\n')
  );

  const unlabelledInCortexMode = `fn triple(n: int) -> int {\n  return n * 3\n}\n\nfn main() -> none effects [io] {\n  print(triple(14))\n}\n`;
  const probsClean = await lintEditorFile(unlabelledInCortexMode, { runMode: 'cortex', fileName: 'main.sdev' });
  check('lintEditorFile accepts Cortex code without header in Cortex runMode', probsClean.length === 0, JSON.stringify(probsClean));

  const unlabelledBroken = `fn main() -> none {\n  let total: int = 10\n  print(totla)\n}\n`;
  const probsBroken = await lintEditorFile(unlabelledBroken, { fileName: 'unlabelled.sdev' });
  check(
    'lintEditorFile gives real Cortex diagnostics (not false v1 conjure/forge errors) on unlabelled Cortex',
    probsBroken.some((p) => p.message.includes('[C0102]')) &&
      !probsBroken.some((p) => p.message.includes('Use "conjure"')),
    JSON.stringify(probsBroken)
  );

  const runUnlabelled = await executeCortex(unlabelledInCortexMode, { file: 'main.sdev' });
  check(
    'executeCortex runs headerless Cortex in Cortex mode on WASM Seed VM',
    runUnlabelled.success && runUnlabelled.output.join('\n') === '42',
    JSON.stringify(runUnlabelled)
  );
}

console.log('2. Mixed-version Cortex in a single file (Cortex + v1 + v2 + sdev:ai + top-level)');
{
  const mixedSource = `# Leading v1 comment before Cortex marker
#!sdev cortex

schema Report {
  label: text
  total: int
}

fn parse_num(raw: text) -> Result[int] {
  if !is_digits(raw) {
    return Err(Error { code: "E_NUM", message: "bad: {raw}" })
  }
  return Ok(to_int(raw))
}

# Classic v1 function in the same file
conjure v1_bonus(n) ::
  forge extra be 5
  ponder n > 10 ::
    yield n + extra
  ;;
  yield n
;;

# Prism v2 function in the same file
to v2_scale with x factor
  set scaled to x * factor
  return scaled
end

# sdev:ai function in the same file
f ai_tag(name, val) {
  r name + "=" + str(val)
}

fn summarize(items: list[text]) -> Result[Report] {
  var sum = 0
  for s in items {
    sum += parse_num(s)?
  }
  return Ok(Report { label: "batch", total: sum })
}

# Top-level mixed statements outside fn main
forge base_ok be summarize(["10", "15"])
match base_ok {
  Ok(rep) => {
    forge boosted be v1_bonus(rep.total)
    set final_val to v2_scale(boosted, 2)
    speak(ai_tag(rep.label, final_val))
  }
  Err(e) => speak(e.message)
}
`;

  const lintProbs = await lintEditorFile(mixedSource, { fileName: 'mixed.sdev' });
  check('lintEditorFile reports 0 errors on mixed-version Cortex file', lintProbs.filter((p) => p.severity === 'error').length === 0, JSON.stringify(lintProbs));

  const asyncRes = await executeAsync(mixedSource, { file: 'mixed.sdev' });
  check(
    'executeAsync compiles & runs mixed-version Cortex + v1 + v2 + sdev:ai file',
    asyncRes.success && asyncRes.output.join('\n').trim() === 'batch=60',
    JSON.stringify(asyncRes)
  );
  check(
    'executeAsync produces normal sdev understoodSource (not #!sdev v2) for mixed Cortex',
    Boolean(asyncRes.understoodSource && !asyncRes.understoodSource.trimStart().startsWith('#!sdev v2')),
    asyncRes.understoodSource ?? '(missing understoodSource)'
  );
}

console.log('3. Understander understands unlabelled Cortex');
{
  const unlabelledCortex = `enum Tier {
  Gold
  Silver
}

schema Account {
  owner: text
  points: int
  tier: Tier
}

fn check_score(raw: text) -> Result[int] {
  if !is_digits(raw) {
    return Err(Error { code: "E_BAD", message: "invalid {raw}" })
  }
  return Ok(to_int(raw))
}

fn build_account(owner: text, inputs: list[text]) -> Result[Account] {
  var sum = 0
  for item in inputs {
    sum += check_score(item)?
  }
  var t = Tier.Silver
  if sum >= 50 {
    t = Tier.Gold
  }
  return Ok(Account { owner: owner, points: sum, tier: t })
}

fn main() -> Result[none] effects [io] {
  let acc = build_account("Ada", ["20", "35"])?
  print("{acc.owner}:{acc.points}:{acc.tier}")
  match build_account("Bob", ["10", "nope"]) {
    Ok(a) => print(a.owner)
    Err(e) => print("{e.code}:{e.message}")
  }
  return Ok(none)
}
`;

  const uSync = understand(unlabelledCortex);
  const uAsync = await understandAsync(unlabelledCortex);
  check('understand() marks unlabelled Cortex as changed', uSync.changed);
  check('understandAsync() produces identical clean normal sdev', uAsync.changed && uAsync.source === uSync.source);

  const ran = execute(uSync.source, { agent: false });
  check(
    'understood unlabelled Cortex executes on normal sdev interpreter with exact Result/?/match output',
    ran.success && ran.output.join('\n') === 'Ada:55:Gold\nE_BAD:invalid nope',
    JSON.stringify(ran)
  );
}

console.log('4. Bytecode IR, Time-Travel, Live Scratchpad & IDE panels use understood code');
{
  const rawLoose = `fn sq(x: int) -> int {\n  return x * x\n}\nfn main() -> none effects [io] {\n  let v = sq(9)\n  print("sq={v}")\n}\n`;
  const understood = understand(rawLoose);

  // Bytecode IR (Stack VM Compiler + Disassembler + VM) on understood code
  const ast = new Parser(new Lexer(understood.source).tokenize()).parse();
  const chunk = new Compiler().compile(ast);
  const dis = disassemble(chunk.entry);
  const vmOut: string[] = [];
  new VM((m) => vmOut.push(m)).run(chunk);
  check('Bytecode IR compiles & runs understood Cortex code on Stack VM', dis.length > 0 && vmOut.join('\n') === 'sq=81', vmOut.join('|'));

  // Time-Travel Debugger on understood code AND directly on pure `#!sdev cortex`
  const traceUnderstood = runStudioCode(understood.source);
  check(
    'Time-Travel traces understood code with Chrono steps and exact output',
    traceUnderstood.success && traceUnderstood.chrono.length > 0 && traceUnderstood.output.join('\n') === 'sq=81',
    JSON.stringify({ err: traceUnderstood.error, out: traceUnderstood.output, steps: traceUnderstood.chrono.length })
  );

  const pureCortexTour = fs.readFileSync(path.join(ROOT, 'public/samples/cortex-tour.sdev'), 'utf8');
  const tourRun = await executeCortex(pureCortexTour, { file: 'cortex-tour.sdev' });
  const tourLines = tourRun.output.join('\n');
  const tracePureCortex = runStudioCode(pureCortexTour, { maxChronoSteps: 800 });
  check(
    'Time-Travel traces pure #!sdev cortex (cortex-tour.sdev) directly with variable memory',
    tracePureCortex.success && tracePureCortex.chrono.length > 5 && tourLines.includes('prompt.reviewer') && tracePureCortex.output.join('\n') === tourLines,
    JSON.stringify({ err: tracePureCortex.error, out: tracePureCortex.output.slice(0, 4), steps: tracePureCortex.chrono.length })
  );

  // Live Scratchpad on pure `#!sdev cortex` and understood code
  const scratchRes = await evaluateLiveScratchpad(pureCortexTour);
  check(
    'Live Scratchpad evaluates #!sdev cortex without error',
    !scratchRes.hasError && scratchRes.allOutputs.join('\n') === tourLines,
    JSON.stringify({ hasError: scratchRes.hasError, out: scratchRes.allOutputs })
  );

  // Symbol Outline on understood code
  const syms = extractSymbols(understood.source);
  check('Symbol Outline extracts functions from understood normal sdev', syms.some((s) => s.name === 'sq') && syms.some((s) => s.name === 'main'), JSON.stringify(syms));

  // Verify IDE.tsx wires effectiveActiveSource into all panels
  const ideTsx = fs.readFileSync(path.join(ROOT, 'src/pages/IDE.tsx'), 'utf8');
  for (const snippet of [
    '<CompilerPanel\n                            code={effectiveActiveSource}',
    '<TimeTravelDebugger\n                            source={effectiveActiveSource}',
    '<LiveScratchpadPanel\n                            source={effectiveActiveSource}',
    '<IdeTerminal',
    'activeCode={effectiveActiveSource}',
    '<IdeOutline\n          code={effectiveActiveSource}',
    '<ConceptMapPanel\n          code={effectiveActiveSource}',
    '<HardwarePanel\n          source={effectiveActiveSource}',
    '<ProgramViewsPanel\n          code={effectiveActiveSource}',
    'effectiveSource={effectiveActiveSource}',
    'packageSourceAsExe(activeFile.name, effectiveActiveSource)',
    '<DesktopNativeButton getSource={() => effectiveActiveSource}',
  ]) {
    check(`IDE.tsx wires effectiveActiveSource: ${snippet.split('\n')[0]}`, ideTsx.includes(snippet.replace(/\n/g, '\r\n')) || ideTsx.includes(snippet));
  }
}

console.log('5. Understander preserves normal sdev and translates Cortex to normal sdev (not v2)');
{
  const cx = `fn greet(who: text) -> text {\n  return "hi {who}"\n}\nfn main() -> none effects [io] {\n  print(greet("sdev"))\n}\n`;
  const uCx = understand(cx);
  check('Cortex understand() does NOT emit #!sdev v2 header', !uCx.source.trimStart().startsWith('#!sdev v2'), uCx.source);
  check('Cortex understand() emits normal sdev conjure/yield/speak', /\bconjure\s+greet\b/.test(uCx.source) && /\byield\b/.test(uCx.source) && /\bspeak\b/.test(uCx.source), uCx.source);
  check('Cortex understand() does NOT emit v2 `to ... with`', !/^\s*to\s+greet\s+with\b/m.test(uCx.source), uCx.source);

  const normalWithLooseLine = `conjure bump(n) ::
  forge step be 10
  ponder n > 0 ::
    yield n + step
  ;;
  yield step
;;

forge total be 5
total = bump(total)
speak(total)
`;
  const uNorm = understand(normalWithLooseLine);
  check(
    'normal sdev with a loose `=` line keeps `conjure`, `forge`, `ponder`, `yield`, `::`, `;;`, `speak` intact (not rewritten to v2)',
    uNorm.source.includes('conjure bump(n) ::') &&
      uNorm.source.includes('forge step be 10') &&
      uNorm.source.includes('ponder n > 0 ::') &&
      uNorm.source.includes(';;') &&
      uNorm.source.includes('forge total be 5') &&
      uNorm.source.includes('speak(total)') &&
      !uNorm.source.includes('#!sdev v2') &&
      !/\bto bump with\b/.test(uNorm.source) &&
      !/\bset step to\b/.test(uNorm.source),
    uNorm.source
  );
  const ranNorm = execute(uNorm.source, { agent: false });
  check('preserved normal sdev executes cleanly', ranNorm.success && ranNorm.output.join('\n') === '15', JSON.stringify(ranNorm));
}

console.log(`\ncortex & understander regression gate: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
