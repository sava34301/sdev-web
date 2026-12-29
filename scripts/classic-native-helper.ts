// Helper for scripts/test-native-baremetal.mjs (a plain .mjs that cannot load
// the TypeScript runtime): reads a JSON list of classic sources on stdin and
// prints, for each, the v2 text `sdev native` compiles (classicToV2) and what
// the classic runtime itself prints.
import { readFileSync } from 'node:fs';
import { classicToV2 } from '../src/lang/tools/classic-to-v2';
import { execute } from '../src/lang/index';

const sources = JSON.parse(readFileSync(0, 'utf8')) as string[];
const out = sources.map((src) => {
  const r = execute(src, { agent: false } as never);
  const printed = (r.output ?? []).map((l) => l + '\n').join('') + (r.success ? '' : `ERROR ${r.error}\n`);
  return { v2: classicToV2(src), out: printed };
});
process.stdout.write(JSON.stringify(out));
