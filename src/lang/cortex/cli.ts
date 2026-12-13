// Command line for sdev Cortex (cortex-spec.md §13). The logic lives in
// cli-main.ts, so tests can run it in process.
//
//   npm run cortex -- check [--json] <file>
//   npm run cortex -- lower <file>           print the generated v2
//   npm run cortex -- run <file>             compile and run on the seed VM
//   npm run cortex -- fmt [--check|--write] <file>
//   npm run cortex -- sig <file>
//   npm run cortex -- holes --json <file>
//   npm run cortex -- grammar [--gbnf|--json]

import { run } from './cli-main';

process.exitCode = run(process.argv.slice(2));
