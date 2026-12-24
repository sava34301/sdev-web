// Assemble + link a generated .s into a static Linux ELF: x86-64 (default)
// or AArch64 (`target: 'arm64'`, which translates the generated assembly with
// arm64.mjs and links runtime-arm64.s).
// Uses `as` and `ld` from binutils. On this sandbox they're pulled via
// `nix run nixpkgs#binutils`. On a real desktop just have binutils on PATH.

import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, arch } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nativePath } from './native-files.mjs';

import { translateToArm64 } from './arm64.mjs';

// Resolve the runtime next to this module; CJS extension bundles fall back to __dirname.
function runtimePath(file, envName) {
  if (process.env[envName]) return resolve(process.env[envName]);
  // the bundled CLI carries its own runtimes (see native-files.mjs)
  if (globalThis.__SDEV_NATIVE_FILES__?.[file]) return nativePath(file);
  try {
    const u = import.meta.url;
    if (u) return resolve(dirname(fileURLToPath(u)), file);
  } catch { /* bundled */ }
  return resolve(typeof __dirname !== 'undefined' ? __dirname : '.', file);
}
const RUNTIME_S = runtimePath('runtime.s', 'SDEV_RUNTIME_S');
const RUNTIME_ARM64_S = runtimePath('runtime-arm64.s', 'SDEV_RUNTIME_ARM64_S');

/** The targets `link` builds for, by the names the CLI accepts. */
export const NATIVE_TARGETS = ['x64', 'arm64'];

/** Normalise a target name (`x86_64`, `amd64`, `aarch64`, …); null when unknown. */
export function nativeTarget(name) {
  const n = String(name || '').toLowerCase();
  if (['x64', 'x86_64', 'x86-64', 'amd64'].includes(n)) return 'x64';
  if (['arm64', 'aarch64'].includes(n)) return 'arm64';
  return null;
}

/** The host's own target, when it has one. */
export function hostTarget() {
  return arch() === 'arm64' ? 'arm64' : 'x64';
}

/**
 * The `as`/`ld` pair that builds for `target` here: the plain tools on a
 * matching host, the `aarch64-linux-gnu-` cross tools otherwise.
 */
export function defaultTools(target) {
  if (target === 'arm64' && hostTarget() !== 'arm64') return { as: 'aarch64-linux-gnu-as', ld: 'aarch64-linux-gnu-ld' };
  return { as: 'as', ld: 'ld' };
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) {
    const msg = `${cmd} ${args.join(' ')} failed (${r.status}):\n${r.stderr || r.stdout}`;
    throw new Error(msg);
  }
  return r.stdout;
}

/**
 * @param {string} asmText  generated x86-64 GAS assembly (from codegen-x64.mjs)
 * @param {string} outPath  final ELF path
 * @param {object} opts
 * @param {string} [opts.as]  as binary (default: "as")
 * @param {string} [opts.ld]  ld binary (default: "ld")
 * @param {string} [opts.tmpDir]  scratch dir
 * @param {'x64'|'arm64'} [opts.target]  machine to build for (default x64)
 */
export function link(asmText, outPath, opts = {}) {
  const target = opts.target || 'x64';
  const tools = defaultTools(target);
  const as = opts.as || tools.as;
  const ld = opts.ld || tools.ld;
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
    if (target === 'arm64') {
      writeFileSync(progS, translateToArm64(asmText));
      run(as, ['-o', progO, progS]);
      run(as, ['-o', rtO, RUNTIME_ARM64_S]);
    } else {
      writeFileSync(progS, asmText);
      run(as, ['--64', '-o', progO, progS]);
      run(as, ['--64', '-o', rtO, RUNTIME_S]);
    }
    run(ld, ['-o', outPath, rtO, progO]);
  } finally {
    if (ownTmp) rmSync(tmp, { recursive: true, force: true });
  }
  return outPath;
}
