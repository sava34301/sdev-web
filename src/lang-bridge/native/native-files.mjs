// The text files the native backends read at build time: the SDEV runtimes
// and prelude compiled with every program, the bare-metal assembly runtimes,
// the default linker scripts and the C header for --link code.
//
// Run from the repository they are read from this folder. The bundled CLI
// (scripts/build-cli.mjs) carries all of them in __SDEV_NATIVE_FILES__, so the
// downloaded sdev.mjs and the extension's sdev-cli.mjs need no file beside
// them. A file the native backends newly read belongs in NATIVE_FILES.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const NATIVE_FILES = [
  'prelude-aarch64.sdev', 'runtime-common.sdev', 'runtime-float.sdev',
  'runtime-aarch64.sdev', 'runtime-riscv64.sdev',
  'runtime-aarch64.s', 'runtime-riscv64.s',
  'aarch64-virt.ld', 'riscv64-virt.ld',
  'sdev.h',
];

/* global __SDEV_NATIVE_FILES__ */
const cache = new Map();

/** The text of one of NATIVE_FILES. */
export function nativeFile(name) {
  if (!NATIVE_FILES.includes(name)) throw new Error(`native: ${name} is not one of the native runtime files`);
  if (!cache.has(name)) {
    const text = typeof __SDEV_NATIVE_FILES__ === 'object' && __SDEV_NATIVE_FILES__ && typeof __SDEV_NATIVE_FILES__[name] === 'string'
      ? __SDEV_NATIVE_FILES__[name]
      : readFileSync(join(dirname(fileURLToPath(import.meta.url)), name), 'utf8');
    cache.set(name, text);
  }
  return cache.get(name);
}
