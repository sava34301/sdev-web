import { spawnSync } from 'node:child_process';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS module
import { findToolchain } from '../../src/lang-bridge/native/link-aarch64.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import {
  API_REGISTRY,
  findApi,
  searchApis,
  suggestNearestApis,
  findDiagnostic,
  DIAGNOSTIC_LIST,
  type ApiTarget,
  type ApiModule,
} from '@/lang/registry/api-registry';
import { lintSdevSource } from '@/lang/tools/linter';
import { compileCortexSelfSync } from '@/lang-bridge/cortex-self';
import { stripSignature } from '@/lang/dialect/signature';
import { die, emit, flag, value } from '../args';
import { SDEV_HOME, seedWasmPath } from '../env';
import { gapLines, localModules, readSource } from '../pipeline';
import { checkExtended } from '@/lang/tools/extended-check';
import { ProtoError, protoToSdev } from '@/lang/tools/proto';
import { VERSION } from '../version';
import { cmdCortexHoles, cmdCortexLint, CORTEX_DIAGNOSTIC_DOCS, isCortexFileSource } from './cortex';

/** `sdev proto greeter.proto [-I folder] [-o greeter.sdev]` */
export function cmdProto(files: string[]): void {
  if (!files.length) die('sdev proto <file.proto> [-I <folder>] [-o <file.sdev>]');
  const folder = value('--include', '-I');
  const names = files.map((f) => f.replace(/\\/g, '/'));
  const read = (path: string, from: string | null): string | null => {
    const near = from === null ? [path] : [folder ? resolve(folder, path) : null, resolve(dirname(from), path), ...names.map((n) => resolve(dirname(n), path)), path];
    const hit = near.find((p) => p !== null && existsSync(p));
    return hit ? readFileSync(hit, 'utf8') : null;
  };
  try {
    emit(protoToSdev(names, read));
  } catch (e) {
    if (e instanceof ProtoError) die(e.message);
    throw e;
  }
}

export function cmdDoctor(): void {
  console.log(`sdev doctor — toolchain & environment check (v${VERSION})\n`);

  const cliDir = dirname(resolve(process.argv[1] ?? '.'));
  const candidateRoot = resolve(cliDir, '..');
  const repoRoot = existsSync(resolve(process.cwd(), 'src/lang-bridge'))
    ? process.cwd()
    : existsSync(resolve(candidateRoot, 'src/lang-bridge'))
      ? candidateRoot
      : null;

  let wasmPath = '';
  try {
    wasmPath = seedWasmPath();
  } catch {
    wasmPath = repoRoot ? resolve(repoRoot, 'public/wasm/sdev-seed.wasm') : '';
  }
  const hasWasm = Boolean(wasmPath && existsSync(wasmPath));

  let pythonVersion = 'not found';
  for (const bin of ['python', 'python3']) {
    try {
      const res = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 2500 });
      const out = ((res.stdout || '') + (res.stderr || '')).trim();
      if (res.status === 0 && /^Python\s+\d/i.test(out)) {
        pythonVersion = out.split(/\r?\n/)[0];
        break;
      }
    } catch {
      /* ignore */
    }
  }

  const checks: { label: string; ok: boolean; detail: string }[] = [
    { label: 'CLI Version', ok: true, detail: `sdev v${VERSION}` },
    { label: 'Node.js Runtime', ok: true, detail: `${process.version} (${process.platform}/${process.arch})` },
    { label: 'Python Runtime', ok: pythonVersion !== 'not found', detail: pythonVersion },
    { label: 'Self-Hosted WASM VM', ok: hasWasm, detail: hasWasm ? wasmPath : 'missing (sdev-seed.wasm)' },
    {
      label: 'Self-Hosted Cortex Compiler',
      ok: Boolean(compileCortexSelfSync({ file: 'doctor.sdev', source: '#!sdev cortex\n\nfn main() -> none {\n}\n' })?.ok),
      detail: 'lang/cortex/compiler/cortexc.sdev (seed VM fixed point)',
    },
    { label: 'Canonical API Registry', ok: API_REGISTRY.length > 0, detail: `${API_REGISTRY.length} canonical APIs · ${DIAGNOSTIC_LIST.length} diagnostic codes` },
    { label: 'Local SDEV Home', ok: existsSync(SDEV_HOME), detail: SDEV_HOME },
  ];

  const bundledRuntimeS = resolve(cliDir, 'runtime.s');
  if (repoRoot) {
    const codegenPath = resolve(repoRoot, 'src/lang-bridge/native/codegen-x64.mjs');
    const runtimeAsmPath = resolve(repoRoot, 'src/lang-bridge/native/runtime.s');
    const hasNative = existsSync(codegenPath) && existsSync(runtimeAsmPath);
    const arm64Paths = ['arm64.mjs', 'runtime-arm64.s'].map((f) => resolve(repoRoot, 'src/lang-bridge/native', f));
    const hasArm64 = arm64Paths.every((f) => existsSync(f));
    const arduinoIndexPath = resolve(repoRoot, 'public/arduino/library-index.json');
    const hasArduinoIndex = existsSync(arduinoIndexPath);
    checks.push(
      { label: 'Native x86-64 Codegen', ok: hasNative, detail: hasNative ? 'src/lang-bridge/native/codegen-x64.mjs + runtime.s' : 'missing' },
      { label: 'Native AArch64 Backend', ok: hasArm64, detail: hasArm64 ? 'src/lang-bridge/native/arm64.mjs + runtime-arm64.s' : 'missing' },
      { label: 'Arduino Library Index', ok: hasArduinoIndex, detail: hasArduinoIndex ? arduinoIndexPath : 'missing (public/arduino/library-index.json)' },
    );
  } else {
    checks.push({
      label: 'Native Runtime Assembly',
      ok: existsSync(bundledRuntimeS),
      detail: existsSync(bundledRuntimeS) ? bundledRuntimeS : 'bundled runtime.s unavailable in CWD',
    });
  }

  // Bare metal: the runtimes travel with the CLI; the cross toolchain is the user's.
  try {
    for (const [arch, label, pkg] of [['aarch64', 'Bare-metal ARM64 Toolchain', 'binutils-aarch64-linux-gnu'], ['riscv64', 'Bare-metal RISC-V Toolchain', 'binutils-riscv64-linux-gnu']] as const) {
      const tc = findToolchain({ arch });
      checks.push({ label, ok: Boolean(tc), detail: tc ? `${tc.as} + ${tc.ld} (sdev native --target ${arch}-none)` : `not found — install llvm (llvm-mc + ld.lld) or ${pkg}` });
    }
  } catch (e) {
    checks.push({ label: 'Bare-metal Backends', ok: false, detail: e instanceof Error ? e.message : String(e) });
  }

  const width = Math.max(...checks.map((c) => c.label.length));
  for (const c of checks) {
    const badge = c.ok ? '[OK]  ' : '[WARN]';
    console.log(`  ${badge} ${c.label.padEnd(width)}  ${c.detail}`);
  }

  const failed = checks.filter((c) => !c.ok);
  console.log('');
  if (failed.length === 0) {
    console.log('All SDEV toolchain checks passed.');
  } else {
    console.log(`${checks.length - failed.length}/${checks.length} checks passed (${failed.length} warning${failed.length === 1 ? '' : 's'}).`);
  }
}

export function cmdExplain(codeOrName: string): void {
  const cortexDoc = CORTEX_DIAGNOSTIC_DOCS[codeOrName.toUpperCase()];
  if (cortexDoc) {
    const code = codeOrName.toUpperCase();
    console.log(`${code} — ${cortexDoc.title} [${cortexDoc.severity.toUpperCase()} · sdev Cortex]`);
    console.log(`\nEXPLANATION\n  ${cortexDoc.explanation}`);
    console.log(`\nFIX HINT\n  ${cortexDoc.fixHint}`);
    return;
  }

  const diag = findDiagnostic(codeOrName);
  if (diag) {
    console.log(`${diag.code} — ${diag.title} [${diag.severity.toUpperCase()} · ${diag.category}]`);
    console.log(`\nEXPLANATION\n  ${diag.explanation}`);
    console.log(`\nFIX HINT\n  ${diag.fixHint}`);
    console.log(`\nEXAMPLE FIX\n  ${diag.goodExample.split('\n').join('\n  ')}`);
    return;
  }

  const api = findApi(codeOrName);
  if (api) {
    console.log(`${api.name} (${api.module}) — [${api.status.toUpperCase()}]`);
    console.log(`\nSIGNATURE\n  ${api.signature}`);
    console.log(`\nDESCRIPTION\n  ${api.description}`);
    console.log(`\nTARGETS\n  ${api.targets.join(', ')}`);
    if (api.params.length > 0) {
      console.log('\nPARAMETERS');
      for (const p of api.params) {
        console.log(`  ${p.name}${p.optional ? '?' : ''}: ${p.type}${p.description ? ' — ' + p.description : ''}`);
      }
    }
    console.log(`\nRETURNS\n  ${api.returns}`);
    if (api.deprecated) {
      console.log(`\nDEPRECATED (since ${api.deprecated.since})\n  Replace with '${api.deprecated.replacement}': ${api.deprecated.reason}`);
    }
    console.log(`\nEXAMPLE\n  ${api.example.split('\n').join('\n  ')}`);
    return;
  }

  const suggestions = suggestNearestApis(codeOrName, 3);
  console.error(`No diagnostic code or API named '${codeOrName}' found.`);
  if (suggestions.length > 0) {
    console.error(`Did you mean: ${suggestions.map((s) => s.entry.name).join(', ')}?`);
  }
  console.error(`Try 'sdev api ${codeOrName}' or 'sdev explain SDEV001'.`);
  process.exit(1);
}

/** `sdev holes`: what is still to do in a program */
export async function cmdHoles(file: string): Promise<void> {
  const raw = readSource(file);
  if (isCortexFileSource(raw) || value('--runtime') === 'cortex') return cmdCortexHoles(file);
  const source = stripSignature(raw);
  const { gaps = [], mistake } = checkExtended(source, localModules(file, source));
  if (flag('--json')) {
    console.log(JSON.stringify(gaps, null, 2));
    return;
  }
  for (const line of gapLines(file, gaps, value('--messages'))) console.log(line);
  if (!gaps.length) console.log(mistake ? `The program has a mistake first — run \`sdev check ${basename(file)}\`` : 'Nothing left to do');
}

export async function cmdLint(file: string): Promise<void> {
  const raw = readSource(file);
  if (isCortexFileSource(raw) || value('--runtime') === 'cortex') {
    await cmdCortexLint(file);
    return;
  }
  const body = stripSignature(raw);
  const targetFlag = value('--target') as ApiTarget | undefined;
  // the older rules read v1 and plain v2; records, tests and layers have their own checker
  const checked = checkExtended(body, localModules(file, body));
  const diags: ReturnType<typeof lintSdevSource> = checked.extended
    ? [
      ...(checked.mistake ? [{ code: 'SDEV002' as const, title: 'Mistake in the program', severity: 'error' as const, line: checked.mistake.line, message: checked.mistake.message }] : []),
      ...(checked.gaps ?? []).map((g) => ({ code: 'SDEV000' as const, title: 'Still to do', severity: 'info' as const, line: g.line, message: g.message })),
    ]
    : lintSdevSource(body, { target: targetFlag });

  if (diags.length === 0) {
    console.log(`✓ ${basename(file)} — no lint issues found${targetFlag ? ` (target: ${targetFlag})` : ''}`);
    return;
  }

  for (const d of diags) {
    const loc = `${basename(file)}:${d.line}${d.column ? ':' + d.column : ''}`;
    const sev = d.severity.toUpperCase().padEnd(7);
    console.log(`${loc}  ${sev} [${d.code}] ${d.message}`);
    if (d.suggestion) console.log(`          hint: ${d.suggestion}`);
  }

  const errors = diags.filter((d) => d.severity === 'error').length;
  const warnings = diags.filter((d) => d.severity === 'warning').length;
  const infos = diags.filter((d) => d.severity === 'info').length;
  console.log(`\n${diags.length} issue${diags.length === 1 ? '' : 's'} (${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}, ${infos} info)`);
  if (errors > 0) process.exit(1);
}

export function cmdApi(query?: string): void {
  const mod = value('--module') as ApiModule | undefined;
  const target = value('--target') as ApiTarget | undefined;
  const results = searchApis(query ?? '', { module: mod ?? 'all', target: target ?? 'all' });

  if (results.length === 0) {
    console.log(`No APIs matched '${query ?? ''}'${mod ? ` in module ${mod}` : ''}${target ? ` for target ${target}` : ''}.`);
    if (query) {
      const near = suggestNearestApis(query, 3);
      if (near.length > 0) console.log(`Did you mean: ${near.map((n) => n.entry.name).join(', ')}?`);
    }
    return;
  }

  console.log(`Canonical SDEV API Registry — ${results.length} matching API${results.length === 1 ? '' : 's'}\n`);
  for (const entry of results.slice(0, 60)) {
    const statusBadge = entry.status === 'implemented' ? '' : ` [${entry.status.toUpperCase()}]`;
    console.log(`  ${entry.signature.padEnd(36)} (${entry.module})${statusBadge}`);
    console.log(`    ${entry.description}`);
    console.log(`    targets: ${entry.targets.join(', ')}`);
  }
  if (results.length > 60) {
    console.log(`\n  ... and ${results.length - 60} more. Filter with --module <m> or --target <t>, or inspect with 'sdev explain <name>'.`);
  }
}

interface ProjectTemplate {
  runtime: 'v1' | 'v2' | 'cortex';
  description: string;
  code: string;
  cortexJson?: Record<string, unknown>;
}

const PROJECT_TEMPLATES: Record<string, ProjectTemplate> = {
  cortex: {
    runtime: 'cortex',
    description: 'Typed, effect-checked sdev Cortex application',
    cortexJson: {
      allow_online: false,
      replay: 'replay',
      fs_root: '.',
    },
    code: `#!sdev cortex

/// Greet a developer by name.
fn greet(who: text) -> text {
  return "Hello, {who} — welcome to {name}!"
}

fn main() -> Result[none] effects [io] {
  print(greet("developer"))
  return Ok(none)
}
`,
  },
  console: {
    runtime: 'v2',
    description: 'Standard SDEV console application',
    code: `#!sdev v2
# Standard SDEV console application (sdev v2 "Prism")
say "Welcome to {name}!"

to greet with user
  return "Hello, " + user + "!"
end

say greet("developer")
`,
  },
  game: {
    runtime: 'v1',
    description: 'SDEV 2D canvas and game starter',
    code: `# SDEV 2D Canvas & Game starter
canvas(400, 300)
fill("darkblue")
rect(0, 0, 400, 300)

fill("gold")
circle(200, 150, 40)

fill("white")
text("SDEV Game Starter", 130, 155)
speak "Canvas initialized."
`,
  },
  hardware: {
    runtime: 'v1',
    description: 'SDEV Microcontroller and hardware starter',
    code: `# SDEV Hardware / Microcontroller starter
board "uno" {
  conjure setup() {
    pin 13 be output
    serial begin 9600
  }

  conjure loop() {
    pin 13 write high
    wait 500
    pin 13 write low
    wait 500
  }
}
`,
  },
  ml: {
    runtime: 'v1',
    description: 'SDEV Machine Learning and tensor starter',
    code: `# SDEV Machine Learning & matrix starter
# One dense layer, y = x · w + b, with the built-in matrix functions.
speak "Initializing SDEV ML model..."
forge x be [[1, 2], [3, 4], [5, 6]]
forge w be [[0.5, -1], [0.25, 2]]
forge b be [[0.1, 0.1], [0.1, 0.1], [0.1, 0.1]]
forge y be matadd(matmul(x, w), b)

speak "Shape of output:"
speak shape(y)
speak "Output:"
speak y
speak "Mean activation:"
speak matmean(y)
speak "ML pipeline ready."
# The full autograd / Transformer library lives in lang/stdlib/ml/*.sdev —
# link "tensor.sdev" once it is in your project.
`,
  },
  web: {
    runtime: 'v1',
    description: 'SDEV Full-Stack Website Builder (HTML5, CSS3, JavaScript)',
    code: `// SDEV Website Starter
page("{name}", { theme: "sdev-dark" })
  web_state({ count: 0 })

  navbar("{name}", ["Features", "Interactive"], [
    { label: "Get Started", href: "#interactive", variant: "primary" }
  ])

  hero_section({
    badge: "Built in sdev",
    title: "Welcome to {name}.",
    highlight: "HTML + CSS + JS in one language.",
    subtitle: "Write structure, styles, and reactive client-side logic directly in sdev.",
    primaryCta: { label: "Try Counter", href: "#interactive" }
  })

  section({ id: "interactive", class: "max-w-xl mx-auto px-6 py-20" }, () -> ::
    div({ class: "card text-center" }, () -> ::
      h2("Reactive Counter", { class: "text-2xl mb-4" })
      div("0", { bind: "count", class: "text-5xl font-display text-primary mb-6" })
      div({ class: "flex justify-center gap-3" }, () -> ::
        button("-1", () -> :: state_set("count", state_get("count") - 1) ;;, { class: "btn btn-outline" })
        button("+1", () -> :: state_set("count", state_get("count") + 1) ;;, { class: "btn btn-primary" })
      ;;)
    ;;)
  ;;)

  footer_section("{name}", ["Home", "Docs"])
  scroll_driver()
  scroll_reveal()
endpage()
speak("Website rendered.")
`,
  },
};

function createProjectFiles(targetDir: string, name: string, templateKey: string, isInit = false): void {
  const resolvedKey = templateKey in PROJECT_TEMPLATES ? templateKey : 'console';
  const tmpl = PROJECT_TEMPLATES[resolvedKey];
  if (!(templateKey in PROJECT_TEMPLATES)) {
    console.warn(`Template "${templateKey}" not found. Falling back to "console" (options: console, cortex, web, game, hardware, ml).`);
  }

  mkdirSync(targetDir, { recursive: true });
  const manifestPath = resolve(targetDir, 'sdev.json');
  if (existsSync(manifestPath)) die(`sdev.json already exists in ${targetDir}`);

  const manifest = {
    name,
    version: '0.1.0',
    description: tmpl.description,
    template: resolvedKey,
    runtime: tmpl.runtime,
    entry: 'main.sdev',
    libraries: [],
    dialects: [],
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  const mainPath = resolve(targetDir, 'main.sdev');
  if (!existsSync(mainPath)) writeFileSync(mainPath, tmpl.code.replace(/\{name\}/g, name));
  if (tmpl.cortexJson) {
    const cortexConfigPath = resolve(targetDir, 'cortex.json');
    if (!existsSync(cortexConfigPath)) {
      writeFileSync(cortexConfigPath, JSON.stringify(tmpl.cortexJson, null, 2) + '\n');
    }
  }

  const readmePath = resolve(targetDir, 'README.md');
  if (!existsSync(readmePath)) {
    writeFileSync(readmePath, `# ${name}

${tmpl.description}

## Getting Started

Run the program:
\`\`\`bash
sdev run
\`\`\`

Or run the entry file directly:
\`\`\`bash
sdev run main.sdev
\`\`\`

Check syntax:
\`\`\`bash
sdev check main.sdev
\`\`\`

Static analysis and lint:
\`\`\`bash
sdev lint main.sdev
\`\`\`
`);
  }

  console.log(`✓ Initialized SDEV project "${name}" [template: ${resolvedKey}, runtime: ${tmpl.runtime}]`);
  console.log('  - sdev.json');
  console.log('  - main.sdev');
  console.log('  - README.md');
  console.log('\nTo get started:');
  if (!isInit) console.log(`  cd ${name}`);
  console.log('  sdev run');
}

export function cmdNew(name?: string): void {
  if (!name) die('sdev new <project-name> [--template console|game|hardware|ml]');
  const targetDir = resolve(process.cwd(), name);
  if (existsSync(targetDir)) die(`directory "${name}" already exists`);
  createProjectFiles(targetDir, name, value('--template', '-t') ?? 'console', false);
}

export function cmdInit(): void {
  const targetDir = process.cwd();
  createProjectFiles(targetDir, basename(targetDir), value('--template', '-t') ?? 'console', true);
}
