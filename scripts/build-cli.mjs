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

// The native backends' own files travel inside the bundle, so a downloaded
// CLI builds for x86-64, ARM64 and RISC-V with nothing beside it
// (src/lang-bridge/native/native-files.mjs reads them).
const NATIVE_FILES = [
  'runtime.s', 'runtime-arm64.s', 'runtime-aarch64.s', 'runtime-riscv64.s', 'aarch64-virt.ld', 'riscv64-virt.ld',
  'prelude-aarch64.sdev', 'runtime-common.sdev', 'runtime-float.sdev', 'runtime-aarch64.sdev',
  'runtime-riscv64.sdev', 'sdev.h',
];
const nativeFiles = Object.fromEntries(NATIVE_FILES.map((f) => [f, readFileSync(resolve(root, 'src/lang-bridge/native', f), 'utf8')]));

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
  banner: { js: '#!/usr/bin/env node\nimport { createRequire as __cr } from "node:module";\nconst require = __cr(import.meta.url);\nglobalThis.__SDEV_NATIVE_FILES__ = ' + JSON.stringify(nativeFiles) + ';' },
  alias: { '@': resolve(root, 'src') },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(envValue('VITE_SUPABASE_URL') || 'https://ygzqjekxzvsrkhuqhqbp.supabase.co'),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(envValue('VITE_SUPABASE_PUBLISHABLE_KEY') || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlnenFqZWt4enZzcmtodXFocWJwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk4NzU1NDEsImV4cCI6MjA4NTQ1MTU0MX0.--CgBH0g9CJsHC_pRoaNp1nDDQ8cQ5m-gQ0w7zlnjiY'),
    'import.meta.env.VITE_SUPABASE_PROJECT_ID': JSON.stringify(envValue('VITE_SUPABASE_PROJECT_ID') || 'ygzqjekxzvsrkhuqhqbp'),
    'import.meta.env.MODE': '"production"',
    'import.meta.env.DEV': 'false',
    'import.meta.env.PROD': 'true',
  },
  logLevel: 'info',
});

chmodSync(resolve(outDir, 'sdev.mjs'), 0o755);

// Ship the seed VM and the Linux runtimes next to the bundle (the release
// also publishes them on their own; every native file is embedded as well).
for (const [from, to] of [
  ['public/wasm/sdev-seed.wasm', 'sdev-seed.wasm'],
  ['src/lang-bridge/native/runtime.s', 'runtime.s'],
  ['src/lang-bridge/native/runtime-arm64.s', 'runtime-arm64.s'],
]) {
  const src = resolve(root, from);
  if (existsSync(src)) copyFileSync(src, resolve(outDir, to));
}

// The extension runs the same CLI, which only works with the seed VM and native
// runtimes of the same build: always copy them together, along with the current
// Python interpreter.
const extInterpDir = resolve(root, 'extension/interpreter');
if (existsSync(extInterpDir)) {
  for (const [from, to] of [
    ['bin/sdev.mjs', 'sdev-cli.mjs'],
    ['bin/sdev-seed.wasm', 'sdev-seed.wasm'],
    ['bin/runtime.s', 'runtime.s'],
    ['bin/runtime-arm64.s', 'runtime-arm64.s'],
    ['public/sdev-interpreter.py', 'sdev-interpreter.py'],
  ]) {
    const src = resolve(root, from);
    if (existsSync(src)) copyFileSync(src, resolve(extInterpDir, to));
  }
}

console.log('built bin/sdev.mjs');
