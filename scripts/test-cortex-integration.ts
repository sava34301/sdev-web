// End-to-end platform integration gate for sdev Cortex:
//   npm run test:cortex-integration
//
// Verifies CLI commands, Understander non-interference, Executor + WASM VFS,
// Web IDE live diagnostics (multi-file + layout check), Playground engine,
// starter/sample/showcase Cortex modules, and VS Code extension assets.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import '../cli/env';
import { understand, understandAsync, senseFile, wordsNeedReading } from '../src/lang/agent';
import { execute, executeAsync, executeCortex } from '../src/lang/runtime/executor';
import { lintEditorFile } from '../src/components/ide/lintSdev';
import { compile, format, isCortex } from '../src/lang/cortex';
import { compileCortexFlexible, hasCortexSyntax, hasMixedVersionInCortex } from '../src/lang/cortex/mixed';
import { runStudioCode } from '../src/studio/runner';
import { GBNF } from '../src/lang/cortex/grammar';
import { parseGbnf, recognize } from '../src/lang/cortex/gbnf';
import {
  detectEdition,
  inspectUnderstanding,
  compileSdevBytecode,
  runSdevAsync,
  HOME_EXAMPLES,
} from '../src/components/home/engine';
import { STARTER_FILES, SNIPPETS } from '../src/ide/starterFiles';
import { EXAMPLES } from '../src/components/ExampleCode';
import { CORTEX_LAB_EXAMPLES } from '../src/pages/Cortex';

const ROOT = process.cwd();
const CLI = path.join(ROOT, 'bin/sdev.mjs');
const EXT_CLI = path.join(ROOT, 'extension/interpreter/sdev-cli.mjs');
process.env.SDEV_SEED_WASM = path.join(ROOT, 'public/wasm/sdev-seed.wasm');
const grammar = parseGbnf(GBNF);
const VFS_SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'sdev-cortex-vfs-'));
process.chdir(VFS_SCRATCH);

let passed = 0;
let failed = 0;
function check(label: string, cond: unknown, detail = ''): void {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`FAIL: ${label}${detail ? `\n  ${detail}` : ''}`);
  }
}

function runCli(args: string[], cwd = ROOT): { status: number; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, SDEV_NO_UPDATE_CHECK: '1' },
  });
  return {
    status: r.status ?? 1,
    stdout: (r.stdout ?? '').replace(/\r\n/g, '\n'),
    stderr: (r.stderr ?? '').replace(/\r\n/g, '\n'),
  };
}

// ── 1. Understander non-interference ──────────────────────────────────────
{
  const sample = fs.readFileSync(path.join(ROOT, 'public/samples/cortex-tour.sdev'), 'utf8');
  const syncRes = understand(sample);
  const asyncRes = await understandAsync(sample);
  const sense = senseFile(sample);
  check('understand() leaves #!sdev cortex byte-identical', !syncRes.changed && syncRes.source === sample);
  check('understandAsync() leaves #!sdev cortex byte-identical', !asyncRes.changed && asyncRes.source === sample);
  check('senseFile() marks #!sdev cortex as working & non-suspicious', sense.parses && !sense.suspicious && Boolean(sense.working));
  check('wordsNeedReading() is false for #!sdev cortex', !wordsNeedReading(sample));
}

// ── 2. Executor & WASM Seed VM (multi-file imports, VFS & Err exit) ───────
{
  const utilMod = `#!sdev cortex\n\npub_dummy: int\n`;
  void utilMod;
  const helperSrc = `#!sdev cortex\n\n/// Double an integer.\nfn twice(n: int) -> int {\n  return n * 2\n}\n`;
  const appSrc = `#!sdev cortex\n\nimport util.helper\n\nfn save_and_read(v: int) -> Result[text] effects [fs.write("out")] {\n  fs.write_text("out/val.txt", "v={v}")?\n  return fs.read_text("out/val.txt")\n}\n\nfn main() -> Result[none] effects [io, fs.write("out")] {\n  let x = helper.twice(21)\n  let s = save_and_read(x)?\n  print(s)\n  return Ok(none)\n}\n`;

  const writes: Record<string, string> = {};
  const r = await executeAsync(appSrc, {
    file: 'main.sdev',
    vfsFiles: { 'util/helper.sdev': helperSrc },
    onVfsWrite: (p, c) => { writes[p] = c; },
  });
  check('executeAsync runs multi-module Cortex with VFS read/write', r.success && r.output.join('\n') === 'v=42', JSON.stringify(r));
  check('onVfsWrite receives written Cortex path', writes['out/val.txt'] === 'v=42', JSON.stringify(writes));

  const errProg = `#!sdev cortex\n\nfn main() -> Result[none] {\n  return Err(Error { code: "E_FAIL", message: "boom" })\n}\n`;
  const errRun = await executeCortex(errProg, { file: 'err.sdev' });
  check('executeCortex surfaces Result Err exit as failure', !errRun.success && (errRun.error ?? '').includes('error E_FAIL: boom'), JSON.stringify(errRun));
}

// ── 3. Web IDE live diagnostics (lintEditorFile) ──────────────────────────
{
  const clean = fs.readFileSync(path.join(ROOT, 'public/samples/cortex-tour.sdev'), 'utf8');
  const cleanProbs = await lintEditorFile(clean, { fileName: 'cortex-tour.sdev' });
  check('lintEditorFile reports 0 problems on canonical cortex-tour.sdev', cleanProbs.length === 0, JSON.stringify(cleanProbs));

  const helper = `#!sdev cortex\n\nfn add_one(n: int) -> int {\n  return n + 1\n}\n`;
  const entry = `#!sdev cortex\n\nimport pkg.helper\n\nfn main() -> none effects [io] {\n  print(helper.add_one(9))\n}\n`;
  const multiProbs = await lintEditorFile(entry, {
    fileName: 'main.sdev',
    workspaceFiles: { 'pkg/helper.sdev': helper },
  });
  check('lintEditorFile resolves multi-file Cortex imports across IDE folders', multiProbs.length === 0, JSON.stringify(multiProbs));

  const broken = `#!sdev cortex\n\nfn main() -> none {\n  let count = 1\n  print(conut)\n}\n`;
  const brokenProbs = await lintEditorFile(broken, { fileName: 'broken.sdev' });
  check('lintEditorFile reports C0102 with fix hint and C0301 effect error',
    brokenProbs.some((p) => p.message.includes('[C0102]') && p.message.includes("fix: 'count'")) &&
    brokenProbs.some((p) => p.message.includes('[C0301]')),
    JSON.stringify(brokenProbs));

  const unformatted = `#!sdev cortex\nfn main() -> none {\n}\n`;
  const unfmtProbs = await lintEditorFile(unformatted, { fileName: 'unfmt.sdev' });
  check('lintEditorFile flags unformatted Cortex module with W0501 info',
    unfmtProbs.some((p) => p.severity === 'info' && p.message.includes('[W0501]')),
    JSON.stringify(unfmtProbs));
}

// ── 4. Validate every shipped Cortex sample, starter, and showcase snippet ─
{
  const snippetsToVerify: { label: string; code: string; expectCompileOk: boolean }[] = [
    { label: 'public/samples/cortex-tour.sdev', code: fs.readFileSync(path.join(ROOT, 'public/samples/cortex-tour.sdev'), 'utf8').replace(/\r\n/g, '\n'), expectCompileOk: true },
    ...STARTER_FILES.filter((f) => isCortex(f.content)).map((f) => ({ label: `STARTER_FILES:${f.name}`, code: f.content.replace(/\r\n/g, '\n'), expectCompileOk: true })),
    { label: 'SNIPPETS:cortex-result', code: SNIPPETS['cortex-result'], expectCompileOk: true },
    ...EXAMPLES.filter((e) => e.category === 'cortex').map((e) => ({ label: `EXAMPLES:${e.fileName}`, code: e.code.replace(/\r\n/g, '\n'), expectCompileOk: true })),
    ...HOME_EXAMPLES.filter((e) => isCortex(e.code)).map((e) => ({ label: `HOME_EXAMPLES:${e.name}`, code: e.code.replace(/\r\n/g, '\n'), expectCompileOk: true })),
    ...CORTEX_LAB_EXAMPLES.map((e) => ({ label: `CORTEX_LAB:${e.name}`, code: e.code.replace(/\r\n/g, '\n'), expectCompileOk: e.id !== 'json-diagnostics' })),
  ];

  check('at least 8 Cortex snippets across IDE & Website', snippetsToVerify.length >= 8);
  for (const item of snippetsToVerify) {
    const fmt = format(item.code, item.label);
    check(`${item.label}: canonical Cortex formatting`, fmt.ok && fmt.text === item.code, fmt.ok ? `differs:\n${fmt.text}` : 'fmt error');
    const gAt = recognize(grammar, item.code.endsWith('\n') ? item.code : item.code + '\n');
    check(`${item.label}: fits GBNF grammar`, gAt === -1, `stopped at ${gAt}`);
    const c = compile({ file: item.label, source: item.code });
    check(`${item.label}: compile ok=${item.expectCompileOk}`, c.ok === item.expectCompileOk, JSON.stringify(c.diagnostics));
    if (item.expectCompileOk) {
      const ran = await runSdevAsync(item.code);
      check(`${item.label}: executes cleanly on WASM Seed VM`, !ran.error && ran.edition === 'cortex', ran.error ?? '');
    }
  }
}

// ── 5. Playground engine hooks ────────────────────────────────────────────
{
  const cx = HOME_EXAMPLES.find((e) => e.id === 'cortex')!.code;
  check('detectEdition detects #!sdev cortex', detectEdition(cx) === 'cortex');
  const preview = inspectUnderstanding(cx);
  check('inspectUnderstanding lowers Cortex to #!sdev v2', preview.edition === 'cortex' && preview.canonical.startsWith('#!sdev v2'));
  const bc = compileSdevBytecode(cx);
  check('compileSdevBytecode produces Cortex pipeline + lowered v2', !bc.error && bc.disasm.includes('#!sdev v2'));
}

// ── 6. Official sdev CLI commands ─────────────────────────────────────────
{
  const runHello = runCli(['run', 'lang/cortex/examples/hello.sdev']);
  const wantHello = fs.readFileSync(path.join(ROOT, 'lang/cortex/examples/hello.out'), 'utf8').replace(/\r\n/g, '\n');
  check('sdev run hello.sdev matches hello.out', runHello.status === 0 && runHello.stdout === wantHello, runHello.stderr || runHello.stdout);

  const runFiles = runCli(['run', 'lang/cortex/examples/files.sdev']);
  const wantFiles = fs.readFileSync(path.join(ROOT, 'lang/cortex/examples/files.out'), 'utf8').replace(/\r\n/g, '\n');
  check('sdev run files.sdev resolves cortex.json project root from repo root', runFiles.status === 0 && runFiles.stdout === wantFiles, runFiles.stderr || runFiles.stdout);

  const chkJson = runCli(['check', '--json', 'lang/cortex/bad/unknown-name.sdev']);
  const parsedJson = JSON.parse(chkJson.stdout);
  check('sdev check --json outputs format:1 diagnostics with fix',
    chkJson.status === 1 && parsedJson.format === 1 && parsedJson.ok === false &&
    parsedJson.diagnostics.some((d: { code: string; fix?: { text: string } }) => d.code === 'C0102' && d.fix?.text === 'count'));

  const fmtChk = runCli(['fmt', '--check', 'public/samples/cortex-tour.sdev']);
  check('sdev fmt --check passes on canonical cortex-tour.sdev', fmtChk.status === 0, fmtChk.stderr);

  const lintChk = runCli(['lint', 'public/samples/cortex-tour.sdev']);
  check('sdev lint passes on cortex-tour.sdev', lintChk.status === 0 && lintChk.stdout.includes('no Cortex diagnostics'), lintChk.stdout + lintChk.stderr);

  const sigOut = runCli(['sig', 'lang/cortex/examples/util/mathx.sdev']);
  check('sdev sig prints public signatures and hides _secret',
    sigOut.status === 0 && sigOut.stdout.includes('fn square(n: int) -> int') && !sigOut.stdout.includes('_secret'));

  const grammarOut = runCli(['grammar']);
  check('sdev grammar matches lang/cortex/grammar.gbnf',
    grammarOut.status === 0 && grammarOut.stdout === fs.readFileSync(path.join(ROOT, 'lang/cortex/grammar.gbnf'), 'utf8').replace(/\r\n/g, '\n'));

  const explainOut = runCli(['explain', 'C0301']);
  check('sdev explain C0301 documents Cortex effect error', explainOut.status === 0 && explainOut.stdout.includes('Undeclared side effect'));

  // Temp project test: sdev new -t cortex, sdev run, sdev holes, sdev compile + run-bc, sdev native --emit-asm
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sdev-cortex-int-'));
  try {
    const newProj = runCli(['new', 'demo-cx', '-t', 'cortex'], tmpRoot);
    const projDir = path.join(tmpRoot, 'demo-cx');
    check('sdev new -t cortex creates project + cortex.json',
      newProj.status === 0 && fs.existsSync(path.join(projDir, 'cortex.json')) && fs.existsSync(path.join(projDir, 'main.sdev')),
      newProj.stderr);

    const runProj = runCli(['run'], projDir);
    check('sdev run inside cortex project succeeds',
      runProj.status === 0 && runProj.stdout.includes('Hello, developer — welcome to demo-cx!'),
      runProj.stderr || runProj.stdout);

    const sdevcPath = path.join(projDir, 'main.sdevc');
    const compProj = runCli(['compile', 'main.sdev', '-o', sdevcPath], projDir);
    const runBc = runCli(['run-bc', sdevcPath], projDir);
    check('sdev compile + sdev run-bc works for Cortex',
      compProj.status === 0 && runBc.status === 0 && runBc.stdout.includes('Hello, developer — welcome to demo-cx!'),
      compProj.stderr + runBc.stderr);

    const emitAsm = runCli(['native', 'main.sdev', '--emit-asm'], projDir);
    check('sdev native --emit-asm compiles Cortex to x86-64 assembly',
      emitAsm.status === 0 && fs.existsSync(path.join(projDir, 'main.s')),
      emitAsm.stderr);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

// ── 7. VS Code extension JSON & CLI parity ────────────────────────────────
{
  for (const rel of ['extension/package.json', 'extension/syntaxes/sdev.tmLanguage.json', 'extension/snippets/sdev.json']) {
    let ok = false;
    try {
      JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
      ok = true;
    } catch {
      ok = false;
    }
    check(`${rel} is valid JSON`, ok);
  }
  check('extension/interpreter/sdev-cli.mjs matches bin/sdev.mjs',
    fs.existsSync(EXT_CLI) && fs.readFileSync(EXT_CLI).equals(fs.readFileSync(CLI)));
  for (const from of ['bin/sdev-seed.wasm', 'bin/runtime.s', 'bin/runtime-arm64.s', 'public/sdev-interpreter.py']) {
    const name = path.basename(from);
    const shipped = path.join(ROOT, 'extension/interpreter', name);
    check(`extension/interpreter/${name} matches ${from}`,
      fs.existsSync(shipped) && fs.readFileSync(shipped).equals(fs.readFileSync(path.join(ROOT, from))));
  }
}

// ── 8. Texts: untouched without Cortex, kept word for word when mixed ──────
{
  const plain: [string, string, string[]][] = [
    ['one text', 'speak("x")', ['x']],
    ['text and number', 'forge d be 15\nspeak("d = " + str(d))', ['d = 15']],
    ['braces', 'forge n be 3\nspeak("{n}")', ['{n}']],
  ];
  for (const [label, src, want] of plain) {
    check(`no Cortex, ${label}: passed through`, understand(src, { translateCortex: true }).source === src);
    const ran = runStudioCode(src);
    check(`no Cortex, ${label}: Studio output`, ran.success && ran.output.join('|') === want.join('|'), JSON.stringify(ran.output));
  }

  check('Cortex shown in a text is not Cortex',
    !hasCortexSyntax('forge t be """\n#!sdev cortex\nfn f(a: int) -> int {\n"""') &&
    !hasCortexSyntax('/* like\nfn f(a: int) -> int {\n*/\nspeak("x")'));
  check('a text over several lines does not make a Cortex module mixed',
    !hasMixedVersionInCortex('#!sdev cortex\n\nconst guide: text = """\n  # Title\n  speak(1)\n  """\n'));

  const twice = 'fn twice(n: int) -> int {\n  return n * 2\n}\n\n';
  const both = (label: string, src: string, want: string[]) => {
    for (const [where, ran] of [['Studio', runStudioCode(src)], ['execute', execute(src)]] as const) {
      check(`mixed, ${label}: ${where}`, ran.success && ran.output.join('|') === want.join('|'),
        JSON.stringify({ got: ran.output, want, error: ran.error }));
    }
  };
  const typed = twice + [
    'forge d be twice(4)',
    'speak("d = " + str(d))',
    'print("d is {d}")',
    'say "it\'s {d}"',
    'speak("{d}")',
    'speak(\'single "q" # no // no\')',
    'speak("a \\"b\\" ; { :: ;; }")',
    'speak("sum", d)',
    'speak("A\\tB \\\\ \\u{1F600}")',
    'print("todo: buy milk, div(4), is_digits(")',
    'ponder d equals 8 ::',
    '  speak("a equals b") // a note "x"',
    ';;',
    'speak("""',
    'if x {',
    '  a == b',
    '""")',
  ].join('\n');
  both('checked by Cortex', typed, [
    'd = 8', 'd is 8', "it's 8", '{d}', 'single "q" # no // no', 'a "b" ; { :: ;; }', 'sum 8', 'A\tB \\ \u{1F600}',
    'todo: buy milk, div(4), is_digits(', 'a equals b', '\nif x {\n  a == b\n',
  ]);
  check('mixed, checked by Cortex: it really is', compileCortexFlexible({ file: 'main.sdev', source: typed, allowMissingHeader: true }).ok);

  // A class is beyond Cortex, so this one is translated line by line.
  const dynamic = twice + [
    'essence Dog ::',
    '  conjure bark() ::',
    '    yield "div(4) or Ok(x) {y}"',
    '  ;;',
    ';;',
    'forge d be new Dog()',
    'speak(d.bark())',
    '/* don\'t',
    'if x { "',
    '*/',
    'let w = twice(2)',
    'print("todo: buy milk, w={w}, index_of(")',
    'speak(f"f{w}")',
    'print("""',
    '  if y',
    '    w is {w} "q"',
    '  """)',
  ].join('\n');
  both('line by line', dynamic, ['div(4) or Ok(x) {y}', 'todo: buy milk, w=4, index_of(', 'f4', 'if y\n  w is 4 "q"']);
  check('mixed, line by line: it really is', !compileCortexFlexible({ file: 'main.sdev', source: dynamic, allowMissingHeader: true }).ok);
}

// ── 9. Cortex built-ins in the Studio answer what `sdev run` answers ───────
{
  const main = (body: string[], fns = '') =>
    `#!sdev cortex\n\n${fns}fn main() -> none effects [io] {\n${body.map((l) => `  ${l}`).join('\n')}\n}\n`;
  const exprs = [
    'len("abc")', 'len([1, 2])', 'len(m)', 'str(2.0)', 'str(true)', 'to_int("12")', 'to_num("1.5")', 'div(-7, 2)', 'copy([1, 2])[1]',
    'range(3)[2]', 'min(1, 2)', 'max(1.0, 2.0)', 'abs(-1.5)', 'keys(m)[1]', 'values(m)[1]', 'has(m, "a")', 'append(["a"], "b")[1]',
    'join(["a", "b"], "-")', 'join(split("a", "a"), "|")', 'split("a--b--c", "--")[2]', 'len(split("", ","))', 'len(split(",a,", ","))',
    'len(split("abc", ""))', 'trim("  a b ")', 'upper("ab")', 'lower("AB")', 'contains("abc", "bc")', 'replace("a.b.a", "a", "x")',
    'is_digits("12")', 'code_at("abc", 1)', 'from_code(65)', 'slice("abcdef", 1, 3)', 'index_of("abc", "z")', 'resize([1], 3, 7)[2]',
  ];
  const all = main(['var m: map[int] = {}', 'm["a"] = 1', 'm["b"] = 2', ...exprs.map((e) => `print(str(${e}))`)]);
  const onVm = await executeCortex(all, { file: 'main.sdev' });
  const inStudio = runStudioCode(all);
  check('built-ins: the program runs on the VM', onVm.success && onVm.output.length === exprs.length, JSON.stringify(onVm));
  check('built-ins: the program runs in the Studio', inStudio.success, inStudio.error);
  exprs.forEach((e, i) => check(`built-in ${e}`, inStudio.output[i] === onVm.output[i], `Studio ${inStudio.output[i]}, sdev run ${onVm.output[i]}`));

  // The same names in a program that is translated line by line.
  const id = 'fn id(n: int) -> int {\n  return n\n}\n';
  const cls = `${id}essence D ::\n  conjure split() ::\n    yield "method"\n  ;;\n;;\nforge d be new D()\n`;
  const ownFn = (name: string) => `conjure ${name}(s) ::\n  yield "own " + s\n;;\n`;
  const cases: [string, string, string][] = [
    ['join and split', main(['print(join(["a", "b"], "-"))', 'print(join(split("a b", " "), "+"))']), 'a-b|a+b'],
    ['own function weave', main(['print(weave("x"))', 'print(join(["a", "b"], "-"))'], 'fn weave(s: text) -> text {\n  return "own {s}"\n}\n\n'), 'own x|a-b'],
    ['own function snatch', main(['print(snatch(2))', 'print(slice("hello", 1, 3))'], 'fn snatch(n: int) -> int {\n  return n * 10\n}\n\n'), '20|el'],
    ['own variable join', main(['let join = join(["a", "b"], "-")', 'print(join)']), 'a-b'],
    ['own variable weave', main(['let weave = 3', 'print(join(["a", "b"], "-"))', 'print(weave)']), 'a-b|3'],
    ['mixed, weave and join', `${id}speak(weave(["a", "b"], "-"))\nprint(join(["c", "d"], "-"))`, 'a-b|c-d'],
    ['mixed, own function weave', `${id}${ownFn('weave')}speak(weave("x"))\nprint(join(["c", "d"], "-"))`, 'own x|c-d'],
    ['mixed, own function join', `${id}${ownFn('join')}speak(join("x"))\nprint(join("y"))\nspeak(weave(["c", "d"], "-"))`, 'own x|own y|c-d'],
    ['mixed, own variable join', `${id}forge join be 5\nspeak(join)\nspeak(weave(["c", "d"], "-"))`, '5|c-d'],
    ['line by line', `${cls}print(join(split("a b", " "), "+"))\nprint(d.split())\nspeak(weave(["c", "d"], "-"))\nprint(join(append(copy(["p"]), "q"), ""))\nprint(len(resize([1], 3, 0)))`, 'a+b|method|c-d|pq|3'],
    ['line by line, own function join', `${cls}${ownFn('join')}print(join("x"))\nspeak(join("y"))`, 'own x|own y'],
    ['line by line, own function weave', `${cls}${ownFn('weave')}print(weave("x"))\nprint(join(["a", "b"], "-"))`, 'own x|a-b'],
    ['line by line, own variable split', `${cls}let split = split("a b", " ")\nprint(split[1])`, 'b'],
    ['constants', '#!sdev cortex\n\nconst limit: int = base * 2\nconst base: int = 10\n\nfn high(n: int) -> bool {\n  return n > limit\n}\n\nfn main() -> none effects [io] {\n  print(limit)\n  print(high(30))\n}\n', '20|true'],
    ['line by line, constants in any order', `${cls}const top: int = limit + 1\nconst limit: int = base * 2\nconst base: int = 10\nspeak(id(top))`, '21'],
    ['line by line, constants and a loose line', `${cls}const base: int = 10\nfixed limit be base * 2\nshout id(limit)`, '20'],
    ['v1 constants', 'conjure f() ::\n  yield limit\n;;\nfixed base be 10\nfixed limit be base * 2\nspeak(f() + 1)', '21'],
    ['plain v1', 'forge join be 4\nspeak(join)\nspeak(weave(["a", "b"], "-"))\nconjure weave(x) ::\n  yield "own"\n;;\nspeak(weave(1))', '4|a-b|own'],
  ];
  for (const [label, src, want] of cases) {
    const studio = runStudioCode(src);
    check(`${label}: Studio`, studio.success && studio.output.join('|') === want, JSON.stringify({ got: studio.output, want, error: studio.error }));
    const ran = await executeAsync(src, { file: 'main.sdev' });
    check(`${label}: sdev run`, ran.success && ran.output.join('|') === want, JSON.stringify({ got: ran.output, want, error: ran.error }));
  }
  check('v1 itself has no join', !runStudioCode('speak(join(["a"], "-"))').success);
}

process.chdir(ROOT);
fs.rmSync(VFS_SCRATCH, { recursive: true, force: true });

console.log(`\ncortex platform integration: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
