#!/usr/bin/env node
// Shapes (sized memory layouts) — the two implementations must agree.
//
//   node scripts/test-shapes.mjs
//
// 1. src/lang-bridge/shapes.mjs (reference compiler, native backends) and
//    lang/compiler/shapes.sdev (the self-hosted compiler, run here on the
//    seed VM) must turn every program below into byte-identical text.
// 2. The programs run on the hosted seed VM and print what they should
//    (scripts/test-native-baremetal.mjs runs shape programs on the boards).
// 3. Mistakes are reported by the reference compiler with their line.

import { writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withInterruptHandler, desugarShapes } from '../src/lang-bridge/shapes.mjs';
import { prelink } from '../src/lang-bridge/prelink.mjs';
import { compile } from '../src/lang-bridge/oracle/compile.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readModule = (p) => readFileSync(resolve(ROOT, p), 'utf8');

const DEV = `shape Point
  x i32
  y i32
end

shape Dev            # a made-up device
  ctrl    u8
  status  u16        # aligned to 2
  pos     Point
  data    [4] u32
  temp    i8 at 0x20
  pts     [3] Point
  wide    u64
end
`;

const CASES = [
  {
    name: 'layout',
    src: DEV + 'say size_of(Point)\nsay size_of(Dev)\nsay size_of( Dev )',
    out: '8\n72\n72\n',
  },
  {
    name: 'read-write',
    src: DEV + `set d to Dev at 0x100
set d.ctrl to 7
set d.status to 0xbeef   # a comment stays
set d.pos.x to 0 - 5
set d.pos.y to 9
set i to 0
while i < 4
  set d.data[i] to i * 100
  set i to i + 1
end
set d.temp to 200
say d.ctrl
say d.status
say d.pos.x + d.pos.y
say d.data[3] + d.data[1]
say d.temp
say peek8(0x100 + 2)
say "d.ctrl stays text, and so does shape Dev"
`,
    out: '7\n48879\n4\n400\n-56\n239\nd.ctrl stays text, and so does shape Dev\n',
  },
  {
    name: 'arrays-of-shapes',
    src: DEV + `set d to Dev at 0x200
set k to 0
while k < 3
  set d.pts[k].x to k
  set d.pts[k].y to k * 10
  set k to k + 1
end
set d.ctrl to 2
say d.pts[d.ctrl].y
say d.pts[1].x + d.pts[2].y
set p to Point at d.pts[2]
say p.y
say d.pts - d
say d.data - d
say d.pos - d
`,
    out: '20\n21\n20\n36\n12\n4\n',
  },
  {
    name: 'views-in-functions',
    src: DEV + `set dev to Dev at 0x300

to bump
  set dev.ctrl to dev.ctrl + 1
  return dev.ctrl
end

to total with p
  set p to Dev at p
  set t to 0
  set i to 0
  while i < 4
    set t to t + p.data[i]
    set i to i + 1
  end
  return t
end

to point_sum with q
  set q to Point at q
  return q.x + q.y
end

set dev.data[0] to 1
set dev.data[3] to 41
say bump()
say bump()
say total(dev)
set dev.pos.x to 3
set dev.pos.y to 4
say point_sum(dev.pos)
set f to make with z
  return z + dev.ctrl
end
say call f(10)
`,
    out: '1\n2\n42\n7\n12\n',
  },
  {
    name: 'signed-and-wide',
    src: `shape S
  a i8
  b i16
  c i32
  d u8
  e u16
end
set s to S at 0x400
set s.a to 0 - 1
set s.b to 0 - 300
set s.c to 0 - 70000
set s.d to 0 - 1
set s.e to 0 - 1
say s.a
say s.b
say s.c
say s.d
say s.e
say size_of(S)
`,
    out: '-1\n-300\n-70000\n255\n65535\n12\n',
  },
  {
    name: 'no-shapes',
    src: 'set p to 5\nsay p + 1\n# shape Nothing (a comment)\n',
    out: '6\n',
  },
  {
    name: 'kinds-untouched',
    src: `shape Reg
  v u32
end
kind Box
  to start with self v
    set self.v to v
    return 0
  end
end
set b to new Box()
b.start(4)
set r to Reg at 0x500
set r.v to 9
say b.v + r.v
`,
    out: '13\n',
  },
];

const ERRORS = [
  { name: 'unknown-field', src: DEV + 'set d to Dev at 0\nsay d.nope', match: /line 17: shape Dev has no field nope/ },
  { name: 'not-a-view', src: DEV + 'to f with d\n  return d.ctrl\nend', match: /line 17: d\.ctrl: d is not a shape view here/ },
  { name: 'bad-type', src: 'shape A\n  x u12\nend', match: /line 3: shape A: x needs a type/ },
  { name: 'no-end', src: 'shape A\n  x u8\n', match: /shape A has no `end`/ },
  { name: 'twice', src: 'shape A\n  x u8\nend\nshape A\n  y u8\nend', match: /line 5: shape A is declared twice/ },
  { name: 'dup-field', src: 'shape A\n  x u8\n  x u16\nend', match: /line 4: shape A has two fields called x/ },
  { name: 'set-shape-field', src: DEV + 'set d to Dev at 0\nset d.pos to 1', match: /only a number field/ },
  { name: 'view-and-value', src: DEV + 'set d to Dev at 0\nset d to 4', match: /d is set both as a Dev view and as a plain value/ },
  { name: 'bad-count', src: 'shape A\n  x [0] u8\nend', match: /needs a whole number of elements/ },
];

let pass = 0;
let fail = 0;
const ok = (n) => { pass++; console.log(`ok   ${n}`); };
const bad = (n, why) => { fail++; console.log(`FAIL ${n}\n${why}`); };

const dir = mkdtempSync(join(tmpdir(), 'sdev-shapes-'));
try {
  // The self-hosted pass, run on the seed VM over every case at once.
  const runner = join(dir, 'runner.sdev');
  writeFileSync(runner, `#!sdev v2
use "lang/compiler/codegen.sdev"
use "lang/compiler/shapes.sdev"
set names to split(trim(read_file("sdev:args")), "\\n")
for each name in names
  set _ to write_file(name + ".self", shapes_desugar(read_file(name)))
  set _ to write_file(name + ".irq", irq_default_handler(read_file(name)))
end
`);
  const files = CASES.map((c) => {
    const f = join(dir, `${c.name}.sdev`);
    writeFileSync(f, prelink('#!sdev v2\n' + c.src, readModule));
    return f;
  });
  // A program using the interrupt library without a handler gets one that
  // does nothing, the same text from both compilers (withInterruptHandler).
  const IRQ_CASES = [
    ['irq-no-handler', 'use "lang/stdlib/v2/irq.sdev"\nsay timer_freq()'],
    ['irq-own-handler', 'use "lang/stdlib/v2/irq.sdev"\nto on_interrupt with id\n  say id\n  return 0\nend'],
    ['no-irq', 'say 1'],
  ];
  const irqFiles = IRQ_CASES.map(([name, src]) => {
    const f = join(dir, `${name}.sdev`);
    writeFileSync(f, prelink('#!sdev v2\n' + src, readModule));
    return f;
  });
  files.push(...irqFiles);
  const r = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), runner, ...files], { encoding: 'utf8', cwd: ROOT, timeout: 600000 });
  if (r.status !== 0) bad('self-hosted runner', `  exit ${r.status}\n${r.stdout}${r.stderr}`);

  for (const [i, [name]] of IRQ_CASES.entries()) {
    const text = readFileSync(irqFiles[i], 'utf8');
    let self = null;
    try { self = readFileSync(irqFiles[i] + '.irq', 'utf8'); } catch { /* reported below */ }
    const js = withInterruptHandler(text);
    const added = js !== text;
    if (self === js && added === (name === 'irq-no-handler')) ok(`${name} (default handler, same text)`);
    else bad(`${name} (default handler, same text)`, `  shapes.mjs added one: ${added}\n  shapes.sdev gave the same text: ${self === js}`);
  }
  for (const [i, c] of CASES.entries()) {
    const js = desugarShapes(readFileSync(files[i], 'utf8'));
    let self = null;
    try { self = readFileSync(files[i] + '.self', 'utf8'); } catch { /* reported below */ }
    if (self === js) ok(`${c.name} (same text)`);
    else bad(`${c.name} (same text)`, `  shapes.mjs:\n${js}\n  shapes.sdev:\n${self}`);

    const prog = join(dir, `${c.name}.run.sdev`);
    writeFileSync(prog, '#!sdev v2\n' + c.src);
    const h = spawnSync(process.execPath, [join(ROOT, 'bin/sdevhost.mjs'), prog], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    if (h.stdout === c.out) ok(`${c.name} (hosted)`);
    else bad(`${c.name} (hosted)`, `  expected ${JSON.stringify(c.out)}\n  got      ${JSON.stringify(h.stdout)} ${h.stderr.trim()}`);
  }

  for (const e of ERRORS) {
    try {
      compile('#!sdev v2\n' + e.src, { readModule });
      bad(`error:${e.name}`, '  compiled, but should have been rejected');
    } catch (err) {
      if (e.match.test(err.message)) ok(`error:${e.name}`);
      else bad(`error:${e.name}`, `  wrong message: ${err.message}`);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\nshapes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
