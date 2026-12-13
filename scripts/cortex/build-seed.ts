// Rebuild the self-hosted Cortex compiler's seed:
//
//   lang/cortex/compiler/prelude.sdev, gbnf.sdev  (tables, from the TS reference)
//   lang/cortex/compiler/cortexc.v2.sdev          (cortexc.sdev lowered to v2)
//
//   npm run cortex:seed
//
// The seed is what lets the compiler run with no TypeScript at all; the
// fixed-point check in scripts/test-cortex-self.ts proves the seed also
// reproduces itself.

import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { run } from '../../src/lang/cortex/cli-main';

const tables = spawnSync(process.execPath, ['scripts/run-ts.mjs', 'scripts/cortex/gen-tables.ts'], { stdio: 'inherit' });
if (tables.status !== 0) process.exit(1);

let out = '';
let err = '';
const code = run(['lower', 'lang/cortex/compiler/cortexc.sdev'], { out: (s) => { out += s; }, err: (s) => { err += s; } });
if (code !== 0) {
  process.stderr.write(err);
  process.exit(1);
}
fs.writeFileSync('lang/cortex/compiler/cortexc.v2.sdev', out);
console.log(`seed written: lang/cortex/compiler/cortexc.v2.sdev (${out.length} bytes)`);
