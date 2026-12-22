#!/usr/bin/env node
/**
 * Bundle the sdev CLI into bin/sdev.mjs.
 *
 * The CLI imports the very same modules the web IDE runs, so we bundle with
 * the `@/` alias pointing at src/ and inline the publishable backend config
 * (import.meta.env is a Vite construct that does not exist in Node).
 */
import { build } from 'esbuild';
import { mkdirSync, copyFileSync, readFileSync, chmodSync, existsSync } from 'node:fs';
import { resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_FILES } from '../src/lang-bridge/native/native-files.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'bin');
mkdirSync(outDir, { recursive: true });

/** Read VITE_* values from .env so the bundle can talk to the backend. */
function envValue(name) {
  if (process.env[name]) return process.env[name];
  try {
    const text = readFileSync(resolve(root, '.env'), 'utf8');
    const line = text.split('\n').find((l) => l.trim().startsWith(name + '='));
    return line ? line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '') : '';
  } catch {
    return '';
  }
}

/** Vite's `?raw` imports (the sdev-written understander) as plain text. */
const rawPlugin = {
  name: 'raw',
  setup(b) {
    // Paths are kept repo-relative (with forward slashes) so the bundle never
    // embeds the build machine's directory layout and rebuilds are identical
    // on every OS.
    b.onResolve({ filter: /\?raw$/ }, (a) => ({
      path: relative(root, resolve(a.resolveDir, a.path.replace(/\?raw$/, ''))).split(sep).join('/'),
      namespace: 'raw',
    }));
    b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: readFileSync(resolve(root, a.path), 'utf8'), loader: 'text' }));
  },
};

await build({
  plugins: [rawPlugin],
  // the in-browser AI only runs in the website
  external: ['@mlc-ai/web-llm'],
  entryPoints: [resolve(root, 'cli/index.ts')],
  outfile: resolve(outDir, 'sdev.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'esm',
  banner: { js: '#!/usr/bin/env node\nimport { createRequire as __cr } from "node:module";\nconst require = __cr(import.meta.url);' },
  alias: { '@': resolve(root, 'src') },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(envValue('VITE_SUPABASE_URL') || 'https://ygzqjekxzvsrkhuqhqbp.supabase.co'),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(envValue('VITE_SUPABASE_PUBLISHABLE_KEY') || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlnenFqZWt4enZzcmtodXFocWJwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk4NzU1NDEsImV4cCI6MjA4NTQ1MTU0MX0.--CgBH0g9CJsHC_pRoaNp1nDDQ8cQ5m-gQ0w7zlnjiY'),
    'import.meta.env.VITE_SUPABASE_PROJECT_ID': JSON.stringify(envValue('VITE_SUPABASE_PROJECT_ID') || 'ygzqjekxzvsrkhuqhqbp'),
    // The native backends' runtimes, prelude, linker scripts and C header
    // (src/lang-bridge/native/native-files.mjs) inside the bundle, so the
    // downloaded and extension CLIs build x86-64 floats and both bare-metal
    // targets with no file beside them.
    __SDEV_NATIVE_FILES__: JSON.stringify(Object.fromEntries(NATIVE_FILES.map((f) =>
      [f, readFileSync(resolve(root, 'src/lang-bridge/native', f), 'utf8')]))),
    'import.meta.env.MODE': '"production"',
    'import.meta.env.DEV': 'false',
    'import.meta.env.PROD': 'true',
  },
  logLevel: 'info',
});

chmodSync(resolve(outDir, 'sdev.mjs'), 0o755);

// Ship the seed VM and the native runtime next to the bundle.
for (const [from, to] of [
  ['public/wasm/sdev-seed.wasm', 'sdev-seed.wasm'],
  ['src/lang-bridge/native/runtime.s', 'runtime.s'],
  ['src/lang-bridge/native/runtime-aarch64.s', 'runtime-aarch64.s'],
  ['src/lang-bridge/native/aarch64-virt.ld', 'aarch64-virt.ld'],
  ['src/lang-bridge/native/prelude-aarch64.sdev', 'prelude-aarch64.sdev'],
  ['src/lang-bridge/native/runtime-common.sdev', 'runtime-common.sdev'],
  ['src/lang-bridge/native/runtime-float.sdev', 'runtime-float.sdev'],
  ['src/lang-bridge/native/runtime-aarch64.sdev', 'runtime-aarch64.sdev'],
  ['src/lang-bridge/native/runtime-riscv64.sdev', 'runtime-riscv64.sdev'],
  ['src/lang-bridge/native/runtime-riscv64.s', 'runtime-riscv64.s'],
  ['src/lang-bridge/native/riscv64-virt.ld', 'riscv64-virt.ld'],
  ['src/lang-bridge/native/sdev.h', 'sdev.h'],
]) {
  const src = resolve(root, from);
  if (existsSync(src)) copyFileSync(src, resolve(outDir, to));
}

console.log('built bin/sdev.mjs');
