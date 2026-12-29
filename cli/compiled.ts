/**
 * Compiled v2 programs, kept in ~/.sdev/compiled so that the second start of a program that
 * did not change needs no compiling. A program is known by the hash of its text, of all
 * modules it uses and of this very build of sdev: whatever changes, it is compiled again.
 * Files that are damaged are ignored; the 60 used last are kept. SDEV_NO_CACHE=1 turns it off.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SDEV_HOME } from './env';

interface Program { bytecode: Uint8Array; stringPool: Uint8Array }
export interface CompiledStore { get(key: string): Program | null; put(key: string, program: Program): void }

const KEEP = 60;
const MARK = Buffer.from('SDEVC1\n');

export function compiledStore(): CompiledStore | undefined {
  if (process.env.SDEV_NO_CACHE === '1') return undefined;
  let build: string;
  try {
    const self = process.argv[1];
    // from its sources (tests, development) there is no one file that says which build this is
    if (!self.endsWith('sdev.mjs')) return undefined;
    const s = statSync(self);
    build = `${s.size} ${s.mtimeMs}`;
  } catch {
    return undefined;
  }
  const folder = join(SDEV_HOME, 'compiled');
  const place = (key: string) => join(folder, createHash('sha256').update(build).update('\0').update(key).digest('hex'));
  const sum = (b: Uint8Array) => createHash('sha256').update(b).digest();
  return {
    get(key) {
      try {
        const file = place(key);
        const all = readFileSync(file);
        const head = MARK.length + 32;
        const body = all.subarray(head);
        if (!all.subarray(0, MARK.length).equals(MARK) || !all.subarray(MARK.length, head).equals(sum(body))) return null;
        const n = body.readUInt32LE(0);
        const now = new Date();
        utimesSync(file, now, now);
        return { bytecode: new Uint8Array(body.subarray(4, 4 + n)), stringPool: new Uint8Array(body.subarray(4 + n)) };
      } catch {
        return null;
      }
    },
    put(key, program) {
      try {
        mkdirSync(folder, { recursive: true });
        const size = Buffer.alloc(4);
        size.writeUInt32LE(program.bytecode.length);
        const body = Buffer.concat([size, program.bytecode, program.stringPool]);
        // written under another name first: another sdev may be reading
        const file = place(key);
        writeFileSync(`${file}.${process.pid}`, Buffer.concat([MARK, sum(body), body]));
        renameSync(`${file}.${process.pid}`, file);
        const old = readdirSync(folder).map((f) => join(folder, f)).map((f) => ({ f, at: statSync(f).mtimeMs })).sort((a, b) => b.at - a.at).slice(KEEP);
        for (const o of old) unlinkSync(o.f);
      } catch {
        /* a home that cannot be written: compile each time */
      }
    },
  };
}
