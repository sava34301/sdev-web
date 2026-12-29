#!/usr/bin/env node
// A v2 program that ends in a `throw` nothing rescues must look like a failure:
// what it printed before stays on stdout, the error goes out, the exit code is 1.
//
//   node scripts/test-throw.mjs                 sdev run, sdevhost, both compilers
//   wsl node scripts/test-throw.mjs --native    sdev-vm (built with gcc) and x86-64 programs

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { compile as selfCompile } from '../src/lang-bridge/compile-self.mjs';
import { compile as oracleCompile } from '../src/lang-bridge/oracle/compile.mjs';
import { lowerExtended, isExtended } from '../src/lang-bridge/extended/index.mjs';
import { expandModules } from '../src/lang-bridge/prelink.mjs';

const typed = `record TooBig deriving show
  size is number
end
choice Trouble deriving show
  Missing with key: text
end
to load with n: number returns text fails TooBig, Trouble
  if n > 3
    fail TooBig(n)
  end
  if n is 2
    fail Missing("two")
  end
  return "ok"
end
`;
// name, program, what it prints, the error (null: it ends well), the error of a native program where that differs
const CASES = [
  ['text', 'say 1\nthrow "bad"\nsay 2', '1\n', 'bad'],
  ['text in several languages', 'say "a"\nthrow "грешка ☂"', 'a\n', 'грешка ☂'],
  ['made text', 'to f with x\n  throw "deep " + str(x)\nend\nsay 1\nf(7)', '1\n', 'deep 7'],
  ['nothing printed', 'throw "bad"', '', 'bad'],
  ['no text', 'say 1\nthrow ""', '1\n', 'the program threw an empty text', ''],
  ['number', 'say "zero"\nthrow 0', 'zero\n', '0'],
  ['number below zero', 'throw 3 - 10', '', '-7'],
  ['number in a name', 'set code to 404\nthrow code', '', '404'],
  ['number in brackets', 'say "text"\nthrow ((4))', 'text\n', '4'],
  ['truth', 'say "text"\nthrow 1 is 1', 'text\n', '1'],
  ['decimal', 'say 1\nthrow 2.5', '1\n', '2.5'],
  ['decimal in a name', 'set x to 0.25\nthrow x', '', '0.25'],
  // text and numbers the compiler cannot follow
  ['unknown text', 'to f with x\n  throw x\nend\nset l to ["a", "lost"]\nf(l[1])', '', 'lost', null],
  ['unknown number', 'to f with x\n  throw x\nend\nset l to [7, 9]\nf(l[1])', '', '9', null],
  ['list', 'say 1\nthrow [1, 2]', '1\n', 'the program threw a list', null],
  ['list of texts', 'throw ["a", "b"]', '', 'the program threw a list', null],
  ['list in brackets', 'throw ([1])', '', 'the program threw a list', null],
  ['list in a name', 'set l to ["a", "b"]\nthrow l', '', 'the program threw a list', null],
  ['item of a list', 'throw [5, 6][1]', '', '6', null],
  ['tome', 'throw { "a": 1 }', '', 'the program threw a tome', null],
  ['typed failure', `${typed}say 1\nsay load(9)?`, '1\n', 'TooBig(size: 9)'],
  ['typed choice', `${typed}say load(1)?\nsay load(2)?`, 'ok\n', 'Missing(key: two)'],
  // `rescue` gets what was thrown, as before
  ['caught text', 'attempt\n  throw "bad"\nrescue e\n  say e\nend\nsay 2', 'bad\n2\n', null],
  ['caught number', 'attempt\n  throw 5\nrescue e\n  if e is 5\n    say "five"\n  end\nend', 'five\n', null, false],
  ['caught list', 'attempt\n  throw [1, 2]\nrescue e\n  say e[1]\nend', '2\n', null, false],
  ['caught typed failure', `${typed}attempt\n  say load(9)\nrescue TooBig size\n  say size\nrescue Trouble t\n  say 0\nend`, '9\n', null],
  ['thrown again', 'attempt\n  throw "a"\nrescue e\n  say e\n  throw e + "b"\nend\nsay 2', 'a\n', 'ab'],
  ['after an attempt', 'attempt\n  say 1\nrescue e\n  say e\nend\nthrow "late"', '1\n', 'late'],
];

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); } };
const run = (cmd, args) => new Promise((done) => {
  const c = spawn(cmd, args);
  let stdout = '', stderr = '';
  c.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
  c.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
  c.on('error', (e) => done({ status: -1, stdout, stderr: String(e) }));
  c.on('close', (status) => done({ status, stdout, stderr }));
});
/** at most eight programs at a time */
const each = async (list, work) => {
  const left = [...list.entries()];
  await Promise.all(Array.from({ length: 8 }, async () => { while (left.length) { const [i, x] = left.shift(); await work(x, i); } }));
};
const expect = (name, got, stdout, stderr) => {
  const want = { status: stderr === '' ? 0 : 1, stdout, stderr };
  check(name, got.status === want.status && got.stdout === stdout && got.stderr === stderr, `expected ${JSON.stringify(want)}\n  got      ${JSON.stringify(got)}`);
};

const native = process.argv.includes('--native');
const dir = mkdtempSync(join(tmpdir(), 'sdev-throw-'));
const file = (i, ext) => join(dir, `p${i}${ext}`);
try {
  if (!native) {
    await each(CASES, async ([name, body, out, error], i) => {
      const source = `#!sdev v2\n${body}\n`;
      writeFileSync(file(i, '.sdev'), source);
      const said = error === null ? '' : `error: ${error}\n`;
      expect(`sdev run: ${name}`, await run(process.execPath, ['bin/sdev.mjs', 'run', file(i, '.sdev')]), out, said);
      // sdevhost reads plain v2
      const plain = file(i, '.plain.sdev');
      writeFileSync(plain, isExtended(source) ? lowerExtended(expandModules(source, () => '')).source : source);
      expect(`sdevhost: ${name}`, await run(process.execPath, ['bin/sdevhost.mjs', plain]), out, said);
      const a = oracleCompile(source, {}), b = await selfCompile(source);
      check(`both compilers agree: ${name}`, Buffer.compare(Buffer.from(a.bytecode), Buffer.from(b.bytecode)) === 0 && Buffer.compare(Buffer.from(a.stringPool), Buffer.from(b.stringPool)) === 0);
    });
    // mistakes the compiler itself reports with `throw` still arrive as its message
    let why = '';
    try { await selfCompile('#!sdev v2\nbreak\n'); } catch (e) { why = e.message; }
    check('the compiler reports a mistake', why === 'break outside of a loop', why);
    // a Windows program holds what it printed when it was built
    writeFileSync(file('w', '.sdev'), '#!sdev v2\nsay 1\nthrow "bad"\n');
    const built = await run(process.execPath, ['scripts/sdev-native.mjs', file('w', '.sdev'), '-o', file('w', '.exe'), '--target', 'windows']);
    check('a Windows program is built', built.status === 0, built.stderr);
    if (process.platform === 'win32') {
      const got = await run(file('w', '.exe'), []);
      check('Windows program', got.status === 1 && got.stdout === '1\nuncaught: bad\n', JSON.stringify(got));
    }
  } else {
    const vm = join(dir, 'sdev-vm');
    const gcc = spawnSync('gcc', ['-O1', '-o', vm, 'src/lang-bridge/native/sdev-vm.c', '-lm', '-lpthread'], { encoding: 'utf8' });
    check('sdev-vm is built', gcc.status === 0, gcc.stderr);
    const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs');
    const { link } = await import('../src/lang-bridge/native/link.mjs');
    await each(CASES, async ([name, body, out, error, own], i) => {
      const source = `#!sdev v2\n${body}\n`;
      const plain = file(i, '.sdev');
      writeFileSync(plain, isExtended(source) ? lowerExtended(expandModules(source, () => '')).source : source);
      const said = error === null ? '' : `error: ${error}\n`;
      expect(`sdev-vm: ${name}`, await run(vm, [plain]), out, said);
      // Native programs throw every value as a text, and say it on stdout.
      if (own === null || own === false) return;
      const says = error === null ? out : `${out}uncaught: ${own ?? error}\n`;
      const bin = file(i, '');
      link(generateAsm(source, {}), bin, { tmpDir: dir, target: 'x64' });
      const got = await run(bin, []);
      check(`native: ${name}`, got.status === (error === null ? 0 : 1) && got.stdout === says, `expected ${JSON.stringify(says)}\n  got      ${JSON.stringify(got)}`);
    });
    // the backend written in sdev, which reads bytecode
    for (const name of ['text', 'number', 'decimal', 'list', 'caught number']) {
      const i = CASES.findIndex((c) => c[0] === name);
      const [, , out, error] = CASES[i];
      const bin = file(i, '.own');
      const made = await run(vm, ['native', resolve(file(i, '.sdev')), '-o', bin]);
      const got = await run(bin, []);
      const says = error === null ? out : `${out}uncaught: ${error}\n`;
      check(`native, written in sdev: ${name}`, got.status === (error === null ? 0 : 1) && got.stdout === says, `expected ${JSON.stringify(says)}\n  got      ${JSON.stringify(got)}\n  ${made.stdout}${made.stderr}`);
    }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }

console.log(`throw${native ? ' (sdev-vm and native)' : ''}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
