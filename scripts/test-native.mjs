#!/usr/bin/env node
// Regression suite for the native backend: x86-64 by default, AArch64 with
// `--target arm64` (run natively on an ARM64 Linux machine, or under
// qemu-aarch64 elsewhere). Every program must print exactly the expected
// output in native-cases.mjs.

import { writeFileSync, mkdtempSync, chmodSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAsm } from '../src/lang-bridge/native/codegen-x64.mjs';
import { link, defaultTools, hostTarget, nativeTarget } from '../src/lang-bridge/native/link.mjs';
import { CASES } from './native-cases.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const targetArg = process.argv.indexOf('--target');
const TARGET = targetArg > 0 ? nativeTarget(process.argv[targetArg + 1]) : 'x64';
if (!TARGET) {
  console.error(`unknown --target ${process.argv[targetArg + 1]} (x64 or arm64)`);
  process.exit(2);
}

const which = (cmd) => spawnSync('which', [cmd], { encoding: 'utf8' }).stdout.trim();

// Resolve `as`/`ld` for the target: the host's own tools, or the cross tools.
function findBintools() {
  const want = defaultTools(TARGET);
  const asPath = which(want.as);
  const ldPath = which(want.ld);
  if (asPath && ldPath) return { as: asPath, ld: ldPath };
  return null;
}

// How to start a built program: directly on a matching host, else through
// the user-mode emulator for the target.
function runner() {
  if (TARGET === hostTarget()) return [];
  const emu = which(TARGET === 'arm64' ? 'qemu-aarch64' : 'qemu-x86_64');
  return emu ? [emu] : null;
}

async function main() {
  const bins = findBintools();
  if (!bins) {
    const t = defaultTools(TARGET);
    console.error(`SKIP: ${t.as}/${t.ld} not on PATH. Install binutils${TARGET === 'arm64' && hostTarget() !== 'arm64' ? '-aarch64-linux-gnu' : ''}.`);
    process.exit(0);
  }
  const prefix = runner();
  if (!prefix) {
    console.error(`SKIP: ${TARGET} programs cannot run here; install qemu-user to run them under emulation.`);
    process.exit(0);
  }
  console.log(`native suite — target ${TARGET}${prefix.length ? ` (under ${prefix[0]})` : ''}`);

  let pass = 0, fail = 0;
  for (const c of CASES) {
    if (c.hosted) {
      const dir = mkdtempSync(join(tmpdir(), 'sdev-hosted-'));
      const file = join(dir, `${c.name}.sdev`);
      writeFileSync(file, '#!sdev v2\n' + (c.hostedSrc ?? c.src) + '\n');
      const h = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), file], { encoding: 'utf8', cwd: ROOT });
      rmSync(dir, { recursive: true, force: true });
      if (h.status !== 0 || !h.stdout) {
        console.log(`  FAIL ${c.name}: the seed VM could not run it: ${h.stderr}`);
        fail++;
        continue;
      }
      c.out = h.stdout;
    }
    const dir = mkdtempSync(join(tmpdir(), 'sdev-native-'));
    const bin = join(dir, c.name);
    try {
      const asm = generateAsm(c.src, c.mods
        ? { readModule: (path) => { if (!(path in c.mods)) throw new Error(`no module ${path}`); return c.mods[path]; } }
        : {});
      link(asm, bin, { as: bins.as, ld: bins.ld, tmpDir: dir, target: TARGET });
      chmodSync(bin, 0o755);
      const r = spawnSync(prefix[0] ?? bin, [...prefix.slice(1), ...(prefix.length ? [bin] : []), ...(c.argv ?? [])], {
        encoding: 'utf8', cwd: dir, input: c.stdin ?? '',
        env: { ...process.env, ...(c.env ?? {}) },
      });
      const wantStatus = c.status ?? 0;
      if (r.status !== wantStatus) throw new Error(`${c.name} exit ${r.status} (want ${wantStatus}): ${r.stderr}`);
      if (c.stderr !== undefined && r.stderr !== c.stderr) {
        throw new Error(`${c.name} stderr mismatch\n  expected: ${JSON.stringify(c.stderr)}\n  got:      ${JSON.stringify(r.stderr)}`);
      }
      if (r.stdout !== c.out) {
        throw new Error(`${c.name} stdout mismatch\n  expected: ${JSON.stringify(c.out)}\n  got:      ${JSON.stringify(r.stdout)}`);
      }
      console.log(`  ok   ${c.name}`);
      pass++;
    } catch (e) {
      console.log(`  FAIL ${c.name}: ${e.message}`);
      fail++;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
