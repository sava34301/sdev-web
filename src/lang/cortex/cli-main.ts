// Command line for sdev Cortex (cortex-spec.md §13). The entry point is
// cli.ts; this module holds the logic so tests can run it in process with
// output captured (scripts/test-cortex-self.ts compares the self-hosted
// compiler with it).
//
//   npm run cortex -- check [--json] <file>
//   npm run cortex -- lower <file>           print the generated v2
//   npm run cortex -- run <file>             compile and run on the seed VM
//   npm run cortex -- fmt [--check|--write] <file>
//   npm run cortex -- sig <file>
//   npm run cortex -- holes --json <file>
//   npm run cortex -- grammar [--gbnf|--json]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compile, format, formatDiagnostic, grammarGbnf, grammarJson, signatures, type Diagnostic } from './index';

function projectRoot(file: string): string {
  let dir = path.dirname(path.resolve(file));
  for (;;) {
    if (fs.existsSync(path.join(dir, 'cortex.json'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return path.dirname(path.resolve(file));
    dir = up;
  }
}

function findHost(from: string[]): string | null {
  for (const start of from) {
    let dir = path.resolve(start);
    for (;;) {
      const p = path.join(dir, 'bin', 'sdevhost.mjs');
      if (fs.existsSync(p)) return p;
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  return null;
}

function rel(root: string, file: string): string {
  return path.relative(root, path.resolve(file)).replace(/\\/g, '/');
}

/** Where the command line writes. */
export interface CliIo {
  out(text: string): void;
  err(text: string): void;
}

const processIo: CliIo = {
  out: (s) => { process.stdout.write(s); },
  err: (s) => { process.stderr.write(s); },
};

export function run(argv: string[], io: CliIo = processIo): number {
  const report = (diags: Diagnostic[], json: boolean, ok: boolean): void => {
    if (json) {
      io.out(JSON.stringify({ format: 1, ok, diagnostics: diags }, null, 2) + '\n');
    } else {
      for (const d of diags) io.err(formatDiagnostic(d) + '\n');
    }
  };
  const [cmd, ...rest] = argv;
  const flags = new Set(rest.filter((a) => a.startsWith('--')));
  const file = rest.find((a) => !a.startsWith('--'));

  if (cmd === 'grammar') {
    if (flags.has('--json')) io.out(JSON.stringify(grammarJson(), null, 2) + '\n');
    else io.out(grammarGbnf());
    return 0;
  }
  if (!cmd || !file) {
    io.err('usage: cortex <check|lower|run|fmt|sig|holes|grammar> [--json] <file>\n');
    return 2;
  }
  const source = fs.readFileSync(file, 'utf8');
  const root = projectRoot(file);
  const name = rel(root, file);
  const readFile = (p: string) => {
    try {
      return fs.readFileSync(path.join(root, p), 'utf8');
    } catch {
      return null;
    }
  };

  switch (cmd) {
    case 'check': {
      const r = compile({ file: name, source, readFile });
      report(r.diagnostics, flags.has('--json'), r.ok);
      return r.ok ? 0 : 1;
    }
    case 'holes': {
      const r = compile({ file: name, source, readFile });
      io.out(JSON.stringify({ format: 1, holes: r.holes }, null, 2) + '\n');
      return 0;
    }
    case 'lower': {
      const r = compile({ file: name, source, readFile });
      if (!r.ok) {
        report(r.diagnostics, flags.has('--json'), false);
        return 1;
      }
      io.out(r.v2!);
      return 0;
    }
    case 'run': {
      const r = compile({ file: name, source, readFile });
      if (!r.ok) {
        report(r.diagnostics, flags.has('--json'), false);
        return 1;
      }
      const warnings = r.diagnostics.filter((d) => d.severity === 'warning');
      if (warnings.length) report(warnings, false, true);
      const host = findHost([process.cwd(), root]);
      if (!host) {
        io.err('cortex: cannot find bin/sdevhost.mjs to run the program\n');
        return 1;
      }
      const tmp = path.join(os.tmpdir(), `cortex-${process.pid}-${Date.now()}.sdev`);
      fs.writeFileSync(tmp, r.v2!);
      try {
        const res = spawnSync(process.execPath, [host, tmp.replace(/\\/g, '/')], { cwd: root, stdio: 'inherit' });
        return res.status ?? 1;
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
    case 'fmt': {
      const r = format(source, name);
      if (!r.ok) {
        report(r.diagnostics, flags.has('--json'), false);
        return 1;
      }
      if (flags.has('--check')) {
        if (r.text !== source.replace(/\r\n?/g, '\n')) {
          io.err(`${name}: not formatted (run cortex fmt --write)\n`);
          return 1;
        }
        return 0;
      }
      if (flags.has('--write')) fs.writeFileSync(file, r.text!);
      else io.out(r.text!);
      return 0;
    }
    case 'sig': {
      const r = signatures(source, name);
      if (!r.ok) {
        report(r.diagnostics, flags.has('--json'), false);
        return 1;
      }
      io.out(r.text!);
      return 0;
    }
  }
  io.err(`cortex: unknown command '${cmd}'\n`);
  return 2;
}
