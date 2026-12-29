// Writes the two tables the self-hosted Cortex compiler shares with the
// TypeScript reference, so both compilers emit the same text:
//
//   lang/cortex/compiler/prelude.sdev  ← PRELUDE in src/lang/cortex/lower.ts
//   lang/cortex/compiler/gbnf.sdev     ← GBNF in src/lang/cortex/grammar.ts
//
// `--check` exits 1 when either file is out of date (used by test:cortex-self).
//
//   node scripts/run-ts.mjs scripts/cortex/gen-tables.ts [--check]

import fs from 'node:fs';
import { PRELUDE } from '../../src/lang/cortex/lower';
import { GBNF } from '../../src/lang/cortex/grammar';

/** A Cortex text literal for `s`. */
function cortexText(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\{/g, '\\{').replace(/\}/g, '\\}')
    .replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"';
}

const HEADER = (what: string, from: string) => [
  '#!sdev cortex',
  '',
  `// ${what}`,
  `// Generated from ${from} by`,
  '// scripts/cortex/gen-tables.ts — do not edit by hand.',
  '',
];

function preludeSource(): string {
  const names = Object.keys(PRELUDE);
  const lines = [
    ...HEADER('The v2 helpers lowering may add to a program, in output order.', 'PRELUDE in src/lang/cortex/lower.ts'),
    `const names: list[text] = [${names.map(cortexText).join(', ')}]`,
    '',
    '/// The helpers `name` needs, separated by commas.',
    'fn deps(name: text) -> text {',
  ];
  for (const n of names) {
    if (PRELUDE[n].deps.length === 0) continue;
    lines.push(`  if name == ${cortexText(n)} {`, `    return ${cortexText(PRELUDE[n].deps.join(','))}`, '  }');
  }
  lines.push('  return ""', '}', '', '/// The v2 source of helper `name`.', 'fn source(name: text) -> text {');
  for (const n of names) {
    lines.push(`  if name == ${cortexText(n)} {`, `    return ${cortexText(PRELUDE[n].src)}`, '  }');
  }
  lines.push('  return ""', '}', '');
  return lines.join('\n');
}

function gbnfSource(): string {
  return [
    ...HEADER('The Cortex grammar as GBNF (cortex-spec.md §5, §13.6).', 'GBNF in src/lang/cortex/grammar.ts'),
    `const source: text = ${cortexText(GBNF)}`,
    '',
  ].join('\n');
}

const files: [string, string][] = [
  ['lang/cortex/compiler/prelude.sdev', preludeSource()],
  ['lang/cortex/compiler/gbnf.sdev', gbnfSource()],
];

if (process.argv.includes('--check')) {
  for (const [path, text] of files) {
    const have = (fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : '').replace(/\r\n/g, '\n');
    if (have !== text) {
      process.stderr.write(`${path} is out of date: run node scripts/run-ts.mjs scripts/cortex/gen-tables.ts\n`);
      process.exitCode = 1;
    }
  }
} else {
  for (const [path, text] of files) fs.writeFileSync(path, text);
}
