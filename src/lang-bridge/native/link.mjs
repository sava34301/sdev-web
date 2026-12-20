// Assemble + link a generated .s into a Linux x86-64 static ELF.
// Uses `as` and `ld` from binutils. On this sandbox they're pulled via
// `nix run nixpkgs#binutils`. On a real desktop just have binutils on PATH.

import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nativePath } from './native-files.mjs';

// Resolve runtime.s next to this module; CJS extension bundles fall back to __dirname.
const RUNTIME_S = (() => {
  if (process.env.SDEV_RUNTIME_S) return resolve(process.env.SDEV_RUNTIME_S);
  // the bundled CLI carries its own runtime (see native-files.mjs)
  if (globalThis.__SDEV_NATIVE_FILES__?.['runtime.s']) return nativePath('runtime.s');
  try {
    const u = import.meta.url;
    if (u) return resolve(dirname(fileURLToPath(u)), 'runtime.s');
  } catch { /* bundled */ }
  return resolve(typeof __dirname !== 'undefined' ? __dirname : '.', 'runtime.s');
})();

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) {
    const msg = `${cmd} ${args.join(' ')} failed (${r.status}):\n${r.stderr || r.stdout}`;
    throw new Error(msg);
  }
  return r.stdout;
}

/**
 * @param {string} asmText  generated x86-64 GAS assembly
 * @param {string} outPath  final ELF path
 * @param {object} opts
 * @param {string} [opts.as]  as binary (default: "as")
 * @param {string} [opts.ld]  ld binary (default: "ld")
 * @param {string} [opts.tmpDir]  scratch dir
 */
export function link(asmText, outPath, opts = {}) {
  const as = opts.as || 'as';
  const ld = opts.ld || 'ld';
  // Intermediate files go to a private temp folder (removed afterwards)
  // unless the caller asks for a specific scratch dir.
  const ownTmp = !opts.tmpDir;
  const tmp = opts.tmpDir || mkdtempSync(resolve(tmpdir(), 'sdev-link-'));
  mkdirSync(tmp, { recursive: true });
  mkdirSync(dirname(resolve(outPath)), { recursive: true });

  const progS = resolve(tmp, '_sdev_prog.s');
  const progO = resolve(tmp, '_sdev_prog.o');
  const rtO   = resolve(tmp, '_sdev_runtime.o');

  try {
    writeFileSync(progS, asmText);
    run(as, ['--64', '-o', progO, progS]);
    run(as, ['--64', '-o', rtO, RUNTIME_S]);
    run(ld, ['-o', outPath, rtO, progO]);
  } finally {
    if (ownTmp) rmSync(tmp, { recursive: true, force: true });
  }
  return outPath;
}
