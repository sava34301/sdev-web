// The native backends' own files: runtimes (.s, .sdev), linker scripts, the
// text/list prelude and sdev.h. In the repo they sit next to this module. The
// bundled CLI (bin/sdev.mjs, also inside the VS Code extension) carries them in
// `globalThis.__SDEV_NATIVE_FILES__` (scripts/build-cli.mjs), so a downloaded
// CLI builds for every target with nothing else beside it; the assembler and
// linker need real paths, so those files are written once to a cache folder
// named after their contents.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

// A script bundled from the repo's sources (scripts/run-ts.mjs) runs from a
// temporary folder, so when the files are not beside this module they are
// looked for in the repo it was started from.
const HERE = (() => {
  let here = '.';
  try { here = dirname(fileURLToPath(import.meta.url)); } catch { /* not a file URL */ }
  if (existsSync(join(here, 'sdev.h'))) return here;
  const repo = join(process.cwd(), 'src/lang-bridge/native');
  return existsSync(join(repo, 'sdev.h')) ? repo : here;
})();

const embedded = () => globalThis.__SDEV_NATIVE_FILES__ ?? null;

/** The text of one of the backends' files (the bundle's own copy first). */
export function nativeText(name) {
  const files = embedded();
  if (files && typeof files[name] === 'string') return files[name];
  return readFileSync(join(HERE, name), 'utf8');
}

let cacheDir = null;
function cache() {
  if (cacheDir) return cacheDir;
  const files = embedded();
  const hash = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16);
  cacheDir = join(tmpdir(), `sdev-native-${hash}`);
  mkdirSync(cacheDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    const p = join(cacheDir, name);
    if (!existsSync(p) || readFileSync(p, 'utf8') !== text) writeFileSync(p, text);
  }
  return cacheDir;
}

/** A real path to one of the backends' files, for the assembler, linker or C compiler. */
export function nativePath(name) {
  const files = embedded();
  if (files && typeof files[name] === 'string') return join(cache(), name);
  return join(HERE, name);
}

/** The folder holding sdev.h, for `-I`. */
export function nativeIncludeDir() {
  return dirname(nativePath('sdev.h'));
}
