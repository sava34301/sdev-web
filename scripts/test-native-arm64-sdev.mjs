#!/usr/bin/env node
// The SDEV-written AArch64 codegen (lang/native/codegen_arm64.sdev) must print
// exactly what its JavaScript twin (src/lang-bridge/native/arm64.mjs) prints,
// for every program of the native suite. Runs on the seed VM via sdevhost.

import { writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAsm } from '../src/lang-bridge/native/codegen-x64.mjs';
import { translateToArm64 } from '../src/lang-bridge/native/arm64.mjs';
import { CASES } from './native-cases.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'sdev-a64-'));
const names = [];
try {
  for (const c of CASES) {
    const asm = generateAsm(c.src, c.mods ? { readModule: (p) => c.mods[p] } : {});
    writeFileSync(join(dir, `${c.name}.x64.s`), asm);
    writeFileSync(join(dir, `${c.name}.want.s`), translateToArm64(asm));
    names.push(c.name);
  }
  // One SDEV run translates every file (the VM start-up is the slow part).
  const driver = join(dir, 'driver.sdev');
  writeFileSync(driver, [
    '#!sdev v2',
    'use "lang/native/codegen_arm64.sdev"',
    `set dir to ${JSON.stringify(dir)}`,
    `for each name in split(${JSON.stringify(names.join('\n'))}, "\\n")`,
    '  set _ to write_file(dir + "/" + name + ".got.s", arm64_translate(read_file(dir + "/" + name + ".x64.s")))',
    'end',
    '',
  ].join('\n'));
  const r = spawnSync(process.execPath, [join(root, 'bin/sdevhost.mjs'), driver], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(r.stdout + r.stderr);
    process.exit(1);
  }
  let pass = 0, fail = 0;
  for (const name of names) {
    const want = readFileSync(join(dir, `${name}.want.s`), 'utf8');
    const got = readFileSync(join(dir, `${name}.got.s`), 'utf8');
    if (got === want) { pass++; continue; }
    fail++;
    const g = got.split('\n'), w = want.split('\n');
    const at = w.findIndex((l, i) => l !== g[i]);
    console.log(`  FAIL ${name}: line ${at + 1}\n    js:   ${JSON.stringify(w[at])}\n    sdev: ${JSON.stringify(g[at])}`);
  }
  console.log(`codegen_arm64.sdev matches arm64.mjs: ${pass} passed, ${fail} failed`);
  process.exitCode = fail === 0 ? 0 : 1;
} finally {
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true }); else console.log(dir);
}
