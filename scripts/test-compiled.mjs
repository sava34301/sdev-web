#!/usr/bin/env node
// Compiled programs kept between two starts (cli/compiled.ts): used when nothing changed, made
// again when the program or a module changed, ignored when damaged, off with SDEV_NO_CACHE=1.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = mkdtempSync(join(tmpdir(), 'sdev-compiled-')), home = join(dir, 'home'), kept = join(home, 'compiled'); mkdirSync(home);
let bad = 0, n = 0; const check = (what, ok, more = '') => { n++; if (!ok) { bad++; console.log(`✗ ${what} ${more}`); } };
const run = (env = {}) => { const r = spawnSync(process.execPath, [join(root, 'bin/sdev.mjs'), 'run', 'p.sdev'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SDEV_HOME: home, ...env } }); return (r.stdout + r.stderr).replace(/\r/g, '').trim(); };
const files = () => (existsSync(kept) ? readdirSync(kept) : []);
writeFileSync(join(dir, 'm.sdev'), '#!sdev v2\nto twice with n\n  return n * 2\nend\n'); writeFileSync(join(dir, 'p.sdev'), '#!sdev v2\nuse "m.sdev"\nsay twice(21)\n');
check('off', run({ SDEV_NO_CACHE: '1' }) === '42' && files().length === 0); check('first', run() === '42' && files().length === 1, files().join()); check('second', run() === '42' && files().length === 1);
const f = join(kept, files()[0]), good = readFileSync(f); { const b = Buffer.from(good); b[60] ^= 255; writeFileSync(f, b); } check('one byte wrong', run() === '42'); check('made again', readFileSync(f).equals(good)); writeFileSync(f, good.subarray(0, 20)); check('cut off', run() === '42' && readFileSync(f).equals(good));
writeFileSync(join(dir, 'm.sdev'), '#!sdev v2\nto twice with n\n  return n * 3\nend\n'); check('a module changed', run() === '63' && files().length === 2);
writeFileSync(join(dir, 'p.sdev'), '#!sdev v2\nsay nothing_here(1)\n'); const a = run(); check('a mistake is not kept', /unknown function nothing_here/.test(a) && run() === a && files().length === 2, a);
rmSync(dir, { recursive: true, force: true }); console.log(`compiled programs: ${n - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
