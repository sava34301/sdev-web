#!/usr/bin/env node
// Rebuild src/lang-bridge/native/runtime-arm64.s from runtime-arm64.c.
// Needs an AArch64 C compiler (aarch64-linux-gnu-gcc on x86-64 hosts, plain
// gcc on an ARM64 Linux machine). The .s is checked in so people building
// ARM64 programs need only `as` and `ld`, as on x86-64.
//   node scripts/build-runtime-arm64.mjs [--check]

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, arch } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lang-bridge', 'native');
const src = join(dir, 'runtime-arm64.c');
const dst = join(dir, 'runtime-arm64.s');
const cc = process.env.CC_ARM64 || (arch() === 'arm64' ? 'gcc' : 'aarch64-linux-gnu-gcc');
const tmp = mkdtempSync(join(tmpdir(), 'sdev-rt-'));
const out = join(tmp, 'rt.s');
const r = spawnSync(cc, ['-O2', '-ffreestanding', '-nostdlib', '-fno-builtin', '-fno-stack-protector', '-fno-pic',
  '-fno-asynchronous-unwind-tables', '-fno-ident', '-ffixed-x28', '-S', src, '-o', out], { encoding: 'utf8' });
if (r.error && process.argv.includes('--check')) {
  console.log(`SKIP: ${cc} not found; runtime-arm64.s not re-checked`);
  process.exit(0);
}
if (r.status !== 0) {
  console.error(r.error ? `${cc}: ${r.error.message}` : r.stderr);
  process.exit(1);
}
const body = readFileSync(out, 'utf8').replace(/^\s*\.file\s.*\n/m, '');
rmSync(tmp, { recursive: true, force: true });
const text = '// Generated from runtime-arm64.c by scripts/build-runtime-arm64.mjs — do not edit by hand.\n' + body;
if (process.argv.includes('--check')) {
  const cur = readFileSync(dst, 'utf8');
  if (cur !== text) { console.error('runtime-arm64.s is stale: run node scripts/build-runtime-arm64.mjs'); process.exit(1); }
  console.log('runtime-arm64.s is up to date');
} else {
  writeFileSync(dst, text);
  console.log(`wrote ${dst}`);
}
