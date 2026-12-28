// The low-level documentation is tested: every example runs, on every runtime
// that version has, and prints exactly the output the page shows.
//   node scripts/run-ts.mjs scripts/test-lowlevel-docs.ts [file.md ...]
//
// In the Markdown, a fenced block's info string says what it is:
//   ```sdev v2 [aarch64] [riscv64] [nohost] [link]   SDEV v2: the seed VM, and QEMU for each named target
//   ```sdev classic [aarch64] [riscv64]              classic: the browser and Python runtimes, and
//                                                    `sdev native`'s translation to v2 on the seed VM
//   ```sdev ai                                       sdev:ai on the browser runtime
//   ```sdev dialect                                  a dialect file (.sdev form); not run itself
//   ```sdev mine                                     a program in the last dialect shown
//   ```c                                             C linked into the next block tagged `link`
//   ```text output                                   what every block since the last output prints
//   ```text error                                    a message every block since the last one stops with (part of it)
// Blocks with other info strings (plain ```sdev, ```bash, …) are prose.
// Bare-metal blocks are skipped, and said so, when QEMU or a cross toolchain is missing.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execute, executeAsync } from '../src/lang/index';
import { canonicalize } from '../src/lang/dialect/canonicalize';
import { parseDialectFromSdev } from '../src/lang/dialect/sdev-format';
import { validateDialect } from '../src/lang/dialect/spec';
import { classicToV2 } from '../src/lang/tools/classic-to-v2';
// @ts-expect-error plain JS modules
import { generateAsmAarch64 } from '../src/lang-bridge/native/codegen-aarch64.mjs';
// @ts-expect-error plain JS modules
import { generateAsmRiscv64 } from '../src/lang-bridge/native/codegen-riscv64.mjs';
// @ts-expect-error plain JS modules
import { linkAarch64, linkRiscv64, findToolchain } from '../src/lang-bridge/native/link-aarch64.mjs';
// Count instructions instead of following the host's clock, as the bare-metal
// suites and the benchmark do, so timer interrupts and preemption land at the
// same place in every run, however busy the machine is.
const ICOUNT = ['-icount', 'shift=0,sleep=off'];

const ROOT = process.cwd();
const FILES = process.argv.length > 2 ? process.argv.slice(2) : [
  'docs/02-language/low-level-sdev.md',
  'docs/06-compiler-and-internals/bare-metal-guide.md',
];
const dir = mkdtempSync(join(tmpdir(), 'sdev-lowlevel-docs-'));
const clean = (s: string) => s.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').replace(/\n+$/, '');
let pass = 0, fail = 0, skipped = 0;
const ok = (name: string) => { pass++; console.log(`ok   ${name}`); };
const bad = (name: string, detail: string) => { fail++; console.log(`FAIL ${name}\n${detail}`); };

const pythonBin = ['python3', 'python'].find((b) => spawnSync(b, ['--version']).status === 0) ?? 'python3';
const has = (cmd: string, args = ['--version']) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
const MACHINES = {
  aarch64: {
    generate: generateAsmAarch64, link: linkAarch64, qemu: 'qemu-system-aarch64',
    args: (elf: string) => ['-M', 'virt', '-cpu', 'cortex-a53', '-nographic', '-semihosting', '-monitor', 'none', ...ICOUNT, '-kernel', elf],
  },
  riscv64: {
    generate: generateAsmRiscv64, link: linkRiscv64, qemu: 'qemu-system-riscv64',
    args: (elf: string) => ['-M', 'virt', '-bios', 'none', '-nographic', '-monitor', 'none', ...ICOUNT, '-kernel', elf],
  },
} as const;
const canBoot = (arch: keyof typeof MACHINES) => Boolean(findToolchain({ arch })) && has(MACHINES[arch].qemu, ['-version']);
// C for blocks tagged `link`: clang, or the GNU cross gcc that goes with the binutils.
const canCompileC = (arch: keyof typeof MACHINES) => has('clang') ||
  (arch === 'aarch64' ? ['aarch64-none-elf-gcc', 'aarch64-elf-gcc', 'aarch64-linux-gnu-gcc'] : ['riscv64-unknown-elf-gcc', 'riscv64-elf-gcc', 'riscv64-linux-gnu-gcc']).some((c) => has(c));

let fileNo = 0;
function seedVm(src: string): string {
  const f = join(dir, `ex${++fileNo}.sdev`);
  writeFileSync(f, src.startsWith('#!sdev v2') ? src : '#!sdev v2\n' + src);
  const r = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), f], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  return (r.stdout ?? '') + (r.status === 0 ? '' : `\nERROR ${(r.stderr ?? '').trim()}`);
}
function classicTs(src: string): string {
  const r = execute(src, {} as never);
  return (r.output ?? []).join('\n') + (r.success ? '' : `\nERROR ${r.error}`);
}
function classicPy(src: string): string {
  const f = join(dir, `ex${++fileNo}.sdev`);
  writeFileSync(f, src);
  const r = spawnSync(pythonBin, [join(ROOT, 'public/sdev-interpreter.py'), f], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  return (r.stdout ?? '') + (r.status === 0 ? '' : `\nERROR ${(r.stderr ?? '').trim()}`);
}
async function ai(src: string): Promise<string> {
  const r = await executeAsync(src, {} as never);
  return (r.output ?? []).join('\n') + (r.success ? '' : `\nERROR ${r.error}`);
}
function boot(arch: keyof typeof MACHINES, src: string, cfile: string | null): string {
  const m = MACHINES[arch];
  const asm = m.generate(src, { readModule: (p: string) => readFileSync(resolve(ROOT, p), 'utf8') });
  const elf = join(dir, `ex${++fileNo}.elf`);
  const link: string[] = [];
  if (cfile) { const c = join(dir, `ex${fileNo}.c`); writeFileSync(c, cfile); link.push(c); }
  m.link(asm, elf, { link });
  const r = spawnSync(m.qemu, m.args(elf), { encoding: 'utf8', timeout: 30000 });
  return r.stdout ?? '';
}

interface Block { info: string[]; code: string; line: number }
type Run = { name: string; out: () => Promise<string> | string };

for (const file of FILES) {
  const text = readFileSync(file, 'utf8');
  const fences = [...text.matchAll(/^```([^\n]*)\n([\s\S]*?)^```[ \t]*$/gm)];
  let pending: Run[] = [];
  let skippedSince = false;   // an example whose only runs were skipped boots
  let dialect: ReturnType<typeof parseDialectFromSdev> | null = null;
  let cCode: string | null = null;
  for (const f of fences) {
    const b: Block = { info: f[1].trim().split(/\s+/), code: f[2], line: text.slice(0, f.index).split('\n').length };
    const where = `${file}:${b.line}`;
    const [lang, kind, ...tags] = b.info;
    if (lang === 'c') { cCode = b.code; continue; }
    if (lang === 'text' && (kind === 'output' || kind === 'error')) {
      if (!pending.length) {
        if (!skippedSince) bad(`${where} output with no example before it`, '');
        skippedSince = false;
        continue;
      }
      const want = clean(b.code);
      for (const r of pending) {
        let got: string;
        try { got = clean(await r.out()); } catch (e) { got = `ERROR ${(e as Error).message}`; }
        const good = kind === 'output' ? got === want : got.includes(want);
        if (good) ok(r.name);
        else bad(r.name, `  expected ${kind === 'output' ? '' : 'an error with '}${JSON.stringify(want)}\n  got      ${JSON.stringify(got)}`);
      }
      pending = [];
      skippedSince = false;
      continue;
    }
    if (lang !== 'sdev' || !kind) continue;
    const src = b.code;
    const link = tags.includes('link') ? cCode : null;
    const bare = (['aarch64', 'riscv64'] as const).filter((a) => tags.includes(a));
    if (kind === 'v2') {
      if (!tags.includes('nohost')) pending.push({ name: `${where} v2 (seed VM)`, out: () => seedVm(src) });
    } else if (kind === 'classic') {
      pending.push({ name: `${where} classic (browser)`, out: () => classicTs(src) });
      pending.push({ name: `${where} classic (Python)`, out: () => classicPy(src) });
      pending.push({ name: `${where} classic → v2 (sdev native's translation, seed VM)`, out: () => seedVm(classicToV2(src)) });
    } else if (kind === 'ai') {
      pending.push({ name: `${where} !#ai (browser)`, out: () => ai(src) });
    } else if (kind === 'dialect') {
      dialect = parseDialectFromSdev(src);
      const errors = validateDialect(dialect).filter((i) => i.level === 'error');
      if (errors.length) bad(`${where} dialect is valid`, JSON.stringify(errors));
      else ok(`${where} dialect is valid`);
      continue;
    } else if (kind === 'mine') {
      if (!dialect) { bad(`${where} dialect program with no dialect before it`, ''); continue; }
      const d = dialect;
      pending.push({ name: `${where} dialect program (canonical v2, seed VM)`, out: () => seedVm(canonicalize(src, d).source) });
    } else continue;
    for (const arch of bare) {
      if (!canBoot(arch) || (link && !canCompileC(arch))) { skipped++; skippedSince = true; console.log(`skip ${where} ${arch} (no cross toolchain${link ? ', C compiler' : ''} or QEMU)`); continue; }
      const code = kind === 'classic' ? classicToV2(src) : src;
      pending.push({ name: `${where} ${kind} on ${arch} (QEMU)`, out: () => { try { return boot(arch, code, link); } catch (e) { return `ERROR ${(e as Error).message}`; } } });
    }
  }
  if (pending.length) bad(`${file}: examples at the end have no output block`, pending.map((p) => p.name).join('\n'));
}
rmSync(dir, { recursive: true, force: true });
console.log(`\nlow-level docs: ${pass} passed, ${fail} failed${skipped ? `, ${skipped} bare-metal runs skipped` : ''}`);
process.exit(fail ? 1 : 0);
