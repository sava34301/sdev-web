#!/usr/bin/env node
// lang/stdlib/v2/compress.sdev, brotli.sdev, zip.sdev and tar.sdev. What other programs
// packed (scripts/compress/vectors.json, and Node's zlib here) is unpacked whole and in
// pieces; what sdev packs is read by Node, by Python where there is one, and by the small
// readers below; and packed texts are damaged in thousands of ways.
//
//   node scripts/test-compress.mjs                 with `sdev run`
//   node scripts/test-compress.mjs --only pack     one part: unpack, pack, boxes, broken, web
//   wsl node scripts/test-compress.mjs --native    the same as x86-64 programs
//   … --only broken --many 30000                   damages each text so many times
//   wsl node scripts/test-compress.mjs --with /tmp/sdev-vm    the same with that virtual machine
import * as zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { crc32, packSnappy, unblock, unframe, unpackSnappy, unstream, streamSnappy } from './compress/readers.mjs';
import { ownNetwork } from './own-network.mjs';

await ownNetwork();
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = mkdtempSync(join(tmpdir(), 'sdev-compress-'));
const native = process.argv.includes('--native'), machine = process.argv.includes('--with') && process.argv[process.argv.indexOf('--with') + 1];
const only = process.argv.includes('--only') && process.argv[process.argv.indexOf('--only') + 1];
let passed = 0, failed = 0;
const check = (name, good, more = '') => { if (good) passed++; else if (++failed <= 25) console.log(`✗ ${name} ${String(typeof more === 'string' ? more : JSON.stringify(more)).slice(0, 400)}`); };
const text = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

// ── the programs ──
const read = (p) => text(join(root, p));
async function build(name) {
  const file = join(dir, `${name}.sdev`), code = read(`scripts/compress/${name}.sdev`); writeFileSync(file, code);
  let command = [process.execPath, join(root, 'bin/sdev.mjs'), 'run', file];
  if (native) {
    const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs'), { link } = await import('../src/lang-bridge/native/link.mjs'), made = join(dir, `made-${name}`);
    command = [join(dir, name)]; mkdirSync(made); link(generateAsm(code, { readModule: read }), command[0], { tmpDir: made, target: 'x64' });
  } else if (machine) {
    const { prelink } = await import('../src/lang-bridge/prelink.mjs');
    command = [machine, join(dir, `${name}.flat.sdev`)]; writeFileSync(command[1], prelink(code, read));
  }
  // Programs do not give memory back before they end: one that takes too much has to stop, not the computer.
  return process.platform !== 'win32' && (native || machine) ? ['/bin/sh', '-c', 'ulimit -v 2500000; exec "$0" "$@"', ...command] : command;
}
const command = only === 'web' ? [] : await build('tool');
/** Runs tasks (each: words, files it needs, what to think of the answer) in several programs at once. */
async function run(name, tasks, programs = native ? 4 : 3) {
  let next = 0; programs = Math.min(programs, tasks.length);
  await Promise.all(Array.from({ length: Math.min(programs, 6) }, async () => { while (next < programs) await one(next++); }));
  async function one(k) {
    const mine = tasks.filter((_, i) => i % programs === k), at = mkdtempSync(join(dir, name + '-'));
    for (const [n, b] of Object.entries({ ...FILES, ...Object.assign({}, ...mine.map((t) => t.files ?? {})) })) writeFileSync(join(at, n), b);
    writeFileSync(join(at, 'tasks.txt'), mine.map((t) => t.do).join('\n') + '\n');
    const p = spawn(command[0], command.slice(1), { cwd: at }), out = [], err = [];
    p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => err.push(d));
    const late = setTimeout(() => p.kill('SIGKILL'), 150000), [end, signal] = await new Promise((ok) => p.on('close', (c, s) => ok([c, s]))); clearTimeout(late);
    const got = Buffer.concat(out).toString().trimEnd().split('\n');
    check(`${name} ${k} ran to its end`, end === 0 && got.length === mine.length, `${end} ${signal} ${got.length} of ${mine.length}, last: ${mine[got.length - 1]?.do} ${Buffer.concat(err)}`);
    mine.forEach((t, i) => { try { t.then(got[i] ?? '', (f) => readFileSync(join(at, f))); } catch (e) { check(t.do, false, `${got[i]} ${e.message}`); } });
  }
}

// ── what is packed ──
const made = JSON.parse(text(join(root, 'scripts/compress/vectors.json'))), raw = (s) => zlib.inflateSync(Buffer.from(s, 'base64'));
const licence = Buffer.from(text(join(root, 'LICENSE'))), noise = Buffer.alloc(70000); for (let i = 0, x = 7; i < noise.length; i++) { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; noise[i] = x >> 16; }
const numbers = Buffer.from(Array.from({ length: 6000 }, (_, i) => `${i},${(i * 7919) % 1000},${['red', 'green', 'blue'][i % 3]}\n`).join('')), vm = readFileSync(join(root, 'src/lang-bridge/native/sdev-vm.c'));
const DATA = { nothing: Buffer.alloc(0), one: Buffer.from('a'), three: Buffer.from('aaa'), short: Buffer.from('hello hello hello'), words: licence, noise, zeros: Buffer.alloc(300000), numbers, far: Buffer.concat([noise.subarray(0, 40000), noise.subarray(0, 40000), licence, noise.subarray(100, 3000)]), code: vm.subarray(0, 250000), pairs: Buffer.from('ab'.repeat(3000) + 'abc'.repeat(3000)) };
for (const n of [2, 4, 5, 11, 12, 13, 14, 60, 61, 255, 256, 257, 270, 4095, 4096, 65535, 65536, 65537, 131072, 131073]) DATA[`n${n}`] = Buffer.concat([numbers, code_()]).subarray(0, n);
function code_() { return vm; }
const FILES = { zstd_plain: Buffer.from(made.dictionary, 'base64'), zstd_trained: Buffer.from(made.trained, 'base64') };
const sum = (b) => `${b.length} ${crc32(b) | 0}`, PIECES = ['lz4_block', 'lz4_block_with', 'snappy'];

function unpack() {
  const tasks = [];
  const add = (how, name, z, b, by = 777) => { const f = `f${tasks.length}`, want = sum(b), then = (got) => check(`${how}: ${name}`, got === want, `wanted ${want}, got ${got}`);
    tasks.push({ do: `unpack ${how} ${f} ${Math.max(b.length, 1)}`, files: { [f]: z }, then }); if (!PIECES.includes(how)) tasks.push({ do: `pieces ${how} ${f} ${by}`, then: (got) => check(`${how} in pieces of ${by}: ${name}`, got === want, `wanted ${want}, got ${got}`), files: { [f]: z } });
    if (b.length > 1) tasks.push({ do: `unpack ${how} ${f} ${b.length - 1}`, files: { [f]: z }, then: how.startsWith('zstd_') ? () => 0 : (got) => check(`${how}, one byte too many: ${name}`, got.startsWith('! '), got) }); };
  made.vectors.forEach((v, i) => { if (['zip', 'tar'].includes(v.how)) return; const z = raw(v.data);
    if (v.bad) { const f = `v${i}`; tasks.push({ do: `unpack ${v.how} ${f} 1000000`, files: { [f]: z }, then: (got) => check(`${v.how}: ${v.name}`, got.startsWith(`! ${v.bad}`), got) }); return; }
    const f = `v${i}`, want = `${v.size} ${v.crc | 0}`, then = (got) => check(`${v.how}: ${v.name}`, got === want, `wanted ${want}, got ${got}`);
    tasks.push({ do: `unpack ${v.how} ${f} ${Math.max(1, v.size)}`, files: { [f]: z }, then }); if (!PIECES.includes(v.how)) tasks.push({ do: `pieces ${v.how} ${f} ${i % 3 ? 1000 : 7}`, files: { [f]: z }, then }); });
  const c = zlib.constants;
  for (const [name, b] of Object.entries(DATA)) {
    const by = b.length < 1000 ? 1 : 3333;
    add('gzip', name, zlib.gzipSync(b, { level: 9 }), b, by); add('zlib', `${name}, quick`, zlib.deflateSync(b, { level: 1 }), b, by); add('deflate', `${name}, fixed codes`, zlib.deflateRawSync(b, { strategy: c.Z_FIXED }), b, by); add('deflate', `${name}, not packed`, zlib.deflateRawSync(b, { level: 0 }), b, by);
    add('snappy', name, packSnappy(b), b); add('snappy_stream', name, streamSnappy(b), b, by);
    if (b.length < 100000 || !name.startsWith('n')) for (const q of [1, 5, 11]) add('brotli', `${name}, quality ${q}`, zlib.brotliCompressSync(b, { params: { [c.BROTLI_PARAM_QUALITY]: q === 11 && b.length > 100000 ? 9 : q, [c.BROTLI_PARAM_LGWIN]: q === 5 ? 12 : 22 } }), b, by);
    if (zlib.zstdCompressSync) for (const l of [1, 12]) add('zstd', `${name}, level ${l}`, zlib.zstdCompressSync(b, { params: { [c.ZSTD_c_compressionLevel]: l, [c.ZSTD_c_checksumFlag]: 1 } }), b, by);
  }
  const two = Buffer.concat([zlib.gzipSync('one '), zlib.gzipSync('two')]), t = zlib.gzipSync('hello'), short = Buffer.from('hello');
  add('gzip', 'two after one another', two, Buffer.from('one two'), 1);
  // a head with everything in it: more, a name, a remark, a checksum of the head
  const head = Buffer.from([31, 139, 8, 30, 1, 2, 3, 4, 0, 3, 3, 0, 1, 2, 3, ...Buffer.from('name\0remark\0')]), long = Buffer.concat([head, Buffer.from([crc32(head) & 255, (crc32(head) >> 8) & 255]), t.subarray(10)]);
  add('gzip', 'a long head', long, short, 1);
  const bad = (how, name, z, why) => { const f = `f${tasks.length}`; tasks.push({ do: `unpack ${how} ${f} 1000000`, files: { [f]: z }, then: (got) => check(`${how}: ${name}`, got === `! ${why}`, got) }); };
  const flip = (z, i) => { z = Buffer.from(z); z[i < 0 ? z.length + i : i] ^= 1; return z; };
  bad('gzip', 'a wrong checksum of the head', flip(long, 15), 'the gzip text is damaged: its checksum does not fit'); bad('gzip', 'a wrong checksum', flip(t, -6), 'the gzip text is damaged: its checksum does not fit'); bad('gzip', 'a wrong length', flip(t, -1), 'the gzip text is damaged: its checksum does not fit'); bad('gzip', 'cut off', t.subarray(0, -1), 'the gzip text ends too early');
  bad('gzip', 'more after it', Buffer.concat([t, short]), 'something follows after the end of the gzip text'); bad('gzip', 'no gzip', short, 'this is not a gzip text'); bad('gzip', 'nothing', Buffer.alloc(0), 'the gzip text ends too early');
  bad('zlib', 'a wrong checksum', flip(zlib.deflateSync('hello'), -1), 'the zlib text is damaged: its checksum does not fit'); bad('zlib', 'with a dictionary', zlib.deflateSync('hello', { dictionary: short }), 'the zlib text needs a dictionary that is not here');
  bad('deflate', 'a kind of block that does not exist', Buffer.from([7, 0]), 'the Deflate text is damaged'); bad('snappy', 'too short', packSnappy(DATA.words).subarray(0, -1), 'the Snappy text is damaged');
  // small ones that become enormous
  const bomb = Buffer.alloc(3e7); for (const [how, z] of [['gzip', zlib.gzipSync(bomb)], ['brotli', zlib.brotliCompressSync(bomb)], ['zstd', zlib.zstdCompressSync?.(bomb)], ['snappy', Buffer.from([255, 255, 255, 255, 7, 0, 97])]]) if (z) bad(how, 'a bomb', z, 'the text would become larger than allowed');
  return run('unpack', tasks);
}

const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'import lzma, zipfile, tarfile'], { stdio: 'ignore' }).status === 0);
/** Lets Python read files: `how` is an expression of f; gives its answers. */
function ask(files, how) {
  const at = mkdtempSync(join(dir, 'python-')); files.forEach((b, i) => writeFileSync(join(at, `f${i}`), b));
  writeFileSync(join(at, 'ask.py'), `import io,json,lzma,sys,tarfile,zipfile,zlib\nout=[]\nfor i in range(${files.length}):\n  f='f%d'%i\n  try: out.append(${how})\n  except Exception as e: out.append(repr(e))\nprint(json.dumps(out))\n`);
  const r = spawnSync(python, ['-I', 'ask.py'], { cwd: at, encoding: 'utf8', maxBuffer: 1e8 }); try { return JSON.parse(r.stdout); } catch { return [r.stderr]; }
}

async function pack() {
  const tasks = [], xzs = []; let n = 0;
  const same = (b, f) => (z) => { let got; try { got = f(z); } catch (e) { return e.message; } return got.equals(b) || `another text of ${got.length} bytes`; };
  const add = (how, name, b, level, reader, most, more = 'pack') => { const f = `d${name}`, o = `o${n++}`;
    tasks.push({ do: `${more} ${how} ${f} ${level} ${o}`, files: { [f]: b }, then: (got, file) => { const z = file(o), r = same(b, reader)(z); check(`${more} ${how} ${level}: ${name}`, r === true && got === String(z.length), `${got} ${r}`); if (most) check(`${how} ${level} is small enough: ${name}`, z.length <= most(b), `${z.length}, more than ${most(b)}`); } }); };
  const dict = (d) => (z) => zlib.zstdDecompressSync(z, { dictionary: d });
  for (const [name, b] of Object.entries(DATA)) {
    const gz = (x, over = 1.07) => (b) => zlib.gzipSync(b, { level: x }).length * over + 45, by = b.length < 1000 ? 3 : 7777;
    for (const l of [0, 1, 6, 9]) add('gzip', name, b, l, zlib.gunzipSync, l > 1 ? gz(l) : l ? gz(1, 1.35) : (b) => b.length * 1.001 + 30);
    add('zlib', name, b, 4, zlib.inflateSync); add('deflate', name, b, 3, zlib.inflateRawSync);
    for (const how of ['gzip', 'zlib', 'deflate']) add(how, name, b, by, { gzip: zlib.gunzipSync, zlib: zlib.inflateSync, deflate: zlib.inflateRawSync }[how], null, 'flush');
    if (zlib.zstdDecompressSync) { for (const l of [1, 5, 9]) add('zstd', name, b, l, zlib.zstdDecompressSync, (b) => zlib.zstdCompressSync(b, { params: { [zlib.constants.ZSTD_c_compressionLevel]: l === 1 ? 1 : 5 } }).length * 1.15 + 30); add('zstd', name, b, by, zlib.zstdDecompressSync, null, 'flush');
      add('zstd_plain', name, b, 6, dict(FILES.zstd_plain)); add('zstd_trained', name, b, 6, dict(FILES.zstd_trained)); add('zstd_trained', name, b, by, dict(FILES.zstd_trained), null, 'flush'); }
    for (const l of [1, 9]) add('lz4', name, b, l, unframe); add('lz4', name, b, by, unframe, null, 'flush'); add('lz4_block', name, b, 0, (z) => unblock(z)); add('lz4_block_with', name, b, 0, (z) => unblock(z, FILES.zstd_plain));
    add('snappy', name, b, 0, unpackSnappy); add('snappy_stream', name, b, 0, unstream); add('snappy_stream', name, b, by, unstream, null, 'flush');
    for (const l of [1, 6]) { const o = `x${n++}`, f = `d${name}`; tasks.push({ do: `pack xz ${f} ${l} ${o}`, files: { [f]: b }, then: (got, file) => xzs.push([`xz ${l}: ${name}`, file(o), b, l]) }); }
  }
  await run('pack', tasks, native ? 4 : 6);
  if (python) { const got = ask(xzs.map((x) => x[1]), "[len(b), zlib.crc32(b), max(len(lzma.compress(b, preset=6)) * 1.12, len(lzma.compress(b, preset=1)) * 1.1)] if (b := lzma.open(f).read()) is not None else 0"); xzs.forEach(([name, z, b, l], i) => { check(name, got[i]?.[0] === b.length && got[i][1] === crc32(b), got[i]); if (l === 6) check(`${name} is small enough`, z.length <= got[i][2] + 60, `${z.length} and ${got[i][2]}`); }); } else console.log('no Python here: what sdev packs as XZ was not checked');
}

async function boxes() {
  const tasks = [];
  made.vectors.forEach((v, i) => { if (!['zip', 'tar'].includes(v.how)) return; const f = `v${i}`, z = raw(v.data);
    const want = v.files?.map((x) => { const y = [...x]; y[2] |= 0; return y; });
    const then = (got) => check(`${v.how}: ${v.name}`, v.bad ? got.startsWith(`! ${v.bad}`) : (want.length ? got : got || '').split('|').filter(Boolean).every((l, i) => { const y = l.split(','); return want[i].every((w, k) => w === null || String(w) === y[k]); }) && got.split('|').filter(Boolean).length === want.length, `${got} wanted ${JSON.stringify(v.bad ?? want)}`);
    tasks.push({ do: `open ${v.how} ${f}`, files: { [f]: z }, then }); if (v.how === 'tar') for (const by of z.length > 20000 ? [1000, 100000] : [100, 511]) tasks.push({ do: `open-pieces tar ${f} ${by}`, files: { [f]: z }, then }); });
  const files = { 'a.txt': DATA.words, 'b.bin': noise.subarray(0, 5000), 'c': DATA.nothing }, list = [...Object.keys(files), 'things/'].join(), boxes = [];
  for (const o of ['o.zip', 'o.tar', 'gnu.tar']) tasks.push({ do: `${o.slice(-3)} ${o} ${list}`, files, then: (got, file) => { check(`makes ${o}`, got === 'ok', got); boxes.push([o, file(o)]); } });
  await run('boxes', tasks);
  if (!python) return console.log('no Python here: the archives of sdev were not checked');
  const zips = ask(boxes.filter((b) => b[0] === 'o.zip').map((b) => b[1]), "[[x.filename, x.file_size, zlib.crc32(z.read(x)), x.compress_type] for x in z.infolist()] if (z := zipfile.ZipFile(f)).testzip() is None else 0")[0], n = (b) => [b.length, crc32(b)];
  check('Python reads the ZIP archive', JSON.stringify(zips) === JSON.stringify([...Object.entries(files).flatMap(([name, b]) => [['día/' + name, ...n(b), name === 'a.txt' ? 8 : 0], [name, ...n(b), 0]]), ['things/', 0, 0, 0]]), zips);
  const name = '0123456789'.repeat(12), front = Array(9).fill('folder').join('/'), x = Buffer.from('x'), ten = Buffer.from('foursix666');
  const want = [...Object.entries(files).flatMap(([f, b]) => [[f, ...n(b), '0', '', 420, 0], [`día/${name}${f}`, ...n(b), '0', '', 493, 1777000000], [`${front}/${front}/${f}`, ...n(x), '0', '', 420, 0], [`again/${f}`, 0, 0, '1', f, 420, 0], [`two/${f}`, ...n(ten), '0', '', 420, 0]]), ['things', 0, 0, '5', '', 493, 0], ['things/up', 0, 0, '2', '../a.txt', 511, 0]];
  const tars = boxes.filter((b) => b[0] !== 'o.zip'), got = ask(tars.map((b) => b[1]), "[[x.name, x.size, zlib.crc32(t.extractfile(x).read()) if x.isreg() else 0, x.type.decode(), x.linkname, x.mode, x.mtime] for x in t.getmembers()] if (t := tarfile.open(f, 'r:')) else 0"); tars.forEach(([o], i) => check(`Python reads ${o}`, JSON.stringify(got[i]) === JSON.stringify(want), got[i]));
}

// ── damaged ones ──
function broken() {
  const tasks = [], many = 150, seeds = Array.from({ length: Math.ceil((process.argv.includes('--many') ? Number(process.argv[process.argv.indexOf('--many') + 1]) : native ? 1500 : 150) / many) }, (_, i) => i * 7 + 1), b = Buffer.concat([licence.subarray(0, 1500), numbers.subarray(0, 900), noise.subarray(0, 100)]);
  const Z = { gzip: zlib.gzipSync(b), zlib: zlib.deflateSync(b), deflate: zlib.deflateRawSync(b), brotli: zlib.brotliCompressSync(b), snappy: packSnappy(b), snappy_stream: streamSnappy(b) }; if (zlib.zstdCompressSync) Z.zstd = zlib.zstdCompressSync(b, { params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 } });
  // `sure`: a checksum stands for the text, so that hardly anything else can come out
  const go = (how, z, whole, seed, sure) => { const k = tasks.length; tasks.push({ do: `break ${how} z${k} ${many} ${seed} w${k}`, files: { [`z${k}`]: z, [`w${k}`]: whole }, then: (got) => { const [no, same, other] = got.split(' ').map(Number); check(`damaged ${how}, ${seed}${sure ? '' : ' (no checksum)'}`, no + same + other === many && no > many / (sure ? 2 : 30) && (!sure || other <= many / 50), got); } }); };
  for (const [how, z] of Object.entries(Z)) for (const seed of seeds) go(how, z, b, seed, !/deflate|brotli|snappy$/.test(how));
  for (const v of made.vectors) if (!v.bad && !v.files && /^(text|mixed)/.test(v.name) && /^(xz|lz4|zstd)/.test(v.how)) for (const seed of seeds) go(v.how, raw(v.data), Buffer.from('?'), seed, /crc|sha|two streams|all checks|best|small window/.test(v.name) || v.how.startsWith('zstd_'));
  for (const v of made.vectors) if (v.files && /^(plain|the large form for the list|PAX|GNU)$/.test(v.name)) for (const seed of seeds) { const f = `b${tasks.length}`; tasks.push({ do: `break-box ${v.how} ${f} ${many} ${seed}`, files: { [f]: raw(v.data) }, then: (got) => { const [no, yes] = got.split(' ').map(Number); check(`damaged ${v.how}: ${v.name}`, no + yes === many && no > many / 3, got); } }); }
  return run('broken', tasks, native ? Math.ceil(tasks.length / 12) : 6);
}

// ── packed HTTP ──
async function web() {
  const command = await build('web'), PAGE = Buffer.from(Array(200).fill('<p>one line after the other</p>').join('\n')), running = [];
  const start = (name, to) => { const at = join(dir, name); mkdirSync(at); if (to) writeFileSync(join(at, 'to'), to); const p = spawn(command[0], command.slice(1), { cwd: at }); running.push(p); p.out = ''; p.stdout.on('data', (d) => { p.out += d; }); p.stderr.on('data', (d) => { p.out += d; }); p.at = at; p.over = new Promise((ok) => p.on('close', ok)); return p; };
  const late = setTimeout(() => running.forEach((p) => p.kill('SIGKILL')), 100000);
  // sdev answers, Node asks
  const server = start('server'), port = join(server.at, 'port');
  for (let i = 0; i < 1200 && !(existsSync(port) && read_(port)); i++) await new Promise((ok) => setTimeout(ok, 50));
  if (!existsSync(port)) { clearTimeout(late); running.forEach((p) => p.kill('SIGKILL')); check('the server starts within a minute', false, server.out); return; }
  const ask = (path, headers = {}, body) => new Promise((ok) => { const q = http.request({ port: Number(read_(port)), path, method: body ? 'POST' : 'GET', headers }, (r) => { const all = []; r.on('data', (d) => all.push(d)); r.on('end', () => ok({ status: r.statusCode, h: r.headers, body: Buffer.concat(all) })); }); q.on('error', (e) => ok({ h: {}, body: Buffer.alloc(0), status: e.message })); q.end(body); });
  const un = { gzip: zlib.gunzipSync, zstd: zlib.zstdDecompressSync, '': (b) => b };
  for (const [can, way] of [['', ''], ['gzip', 'gzip'], ['gzip, deflate, br, zstd', 'zstd'], ['br', ''], ['*', 'zstd'], ['gzip;q=0, *;q=0.5', 'zstd'], ['zstd;q=0.000, gzip;q=0.1', 'gzip'], ['identity', '']]) {
    const a = await ask('/', can ? { 'accept-encoding': can } : {}); let got; try { got = un[way]?.(a.body) ?? PAGE; } catch (e) { got = Buffer.from(e.message); }
    check(`accept "${can}"`, a.status === 200 && (a.h['content-encoding'] ?? '') === way && got.equals(PAGE) && a.h.vary === 'Accept-Encoding' && Number(a.h['content-length']) === a.body.length && (way === '' || a.body.length < 300), `${a.status} ${JSON.stringify(a.h)} ${a.body.length}`);
  }
  const z = { 'accept-encoding': 'gzip' }, short = await ask('/short', z), png = await ask('/png', z), tag = await ask('/tag', z), ticks = await ask('/ticks', z);
  check('short answers stay as they are', short.body.toString() === 'short' && !short.h['content-encoding'], short.h); check('pictures too', png.body.equals(PAGE) && !png.h['content-encoding'], png.h); check('and events', /tick 3/.test(ticks.body) && !ticks.h['content-encoding'], ticks.h);
  check('the tag becomes a weak one', tag.h.etag === 'W/"a"' && tag.h.vary === 'Cookie, Accept-Encoding' && tag.h['content-encoding'] === 'gzip', tag.h);
  const words = Buffer.from('hello '.repeat(50)), send = async (way, b) => (await ask('/echo', { 'content-encoding': way }, b)).body.toString(), gz = zlib.gzipSync(words);
  check('a packed question', await send('gzip', gz) === `${gz.length} ${words}`); check('packed twice', (await send('deflate, gzip', zlib.gzipSync(zlib.deflateSync(words)))).endsWith(` ${words}`));
  check('an unknown way', await send('br', gz) === 'the body is packed in a way that sdev does not know: br', await send('br', gz)); check('a damaged one', (await send('gzip', gz.subarray(0, 20))) === 'the body cannot be unpacked: the gzip text ends too early', await send('gzip', gz.subarray(0, 20)));
  check('one that becomes too large', (await send('gzip', zlib.gzipSync(Buffer.alloc(1e6)))) === 'the body cannot be unpacked: the text would become larger than allowed'); server.kill('SIGKILL');
  // Node answers, sdev asks
  const seen = [], other = http.createServer((q, r) => { const way = q.url.slice(1), says = { gzip: ['gzip', zlib.gzipSync], deflate: ['deflate', zlib.deflateSync], raw: ['deflate', zlib.deflateRawSync], zstd: ['zstd', zlib.zstdCompressSync ?? ((b) => b)], two: ['deflate, gzip', (b) => zlib.gzipSync(zlib.deflateSync(b))], br: ['br', zlib.brotliCompressSync], damaged: ['gzip', (b) => zlib.gzipSync(b).subarray(0, 60)], bomb: ['gzip', () => BOMB] }[way]; seen.push(q.headers['accept-encoding']); q.resume(); q.on('end', () => { const b = says ? says[1](PAGE) : way === 'post' ? zlib.gzipSync('hello back') : PAGE; r.writeHead(200, { 'content-length': b.length, ...(says ? { 'content-encoding': says[0] } : way === 'post' ? { 'content-encoding': 'gzip' } : {}) }); r.end(b); }); });
  const BOMB = zlib.gzipSync(Buffer.alloc(7e7)); await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  const client = start('client', String(other.address().port)); await client.over; clearTimeout(late); other.close(); other.closeAllConnections();
  const good = `200 ${PAGE.length} ${crc32(PAGE) | 0} -`, want = [...['plain', 'gzip', 'deflate', 'raw', 'zstd', 'two'].map((w) => `${w}: ${good}`), 'br: ! the body is packed in a way that sdev does not know: br', 'damaged: ! the body cannot be unpacked: the gzip text ends too early', 'bomb: ! the body cannot be unpacked: the text would become larger than allowed', 'post: hello back'];
  const got = client.out.trim().split('\n'); want.forEach((w, i) => check(`asking: ${w}`, got[i]?.trim() === w, got[i])); check('says what it can unpack', seen.length === 10 && seen.every((x) => x === 'zstd, gzip, deflate'), seen);
}
const read_ = (f) => readFileSync(f, 'utf8').trim();

const t = Date.now(), parts = { unpack, pack, boxes, broken, web };
try { await Promise.all(Object.entries(parts).filter(([n]) => !only || n === only).map(async ([n, f]) => { await f(); console.log(`${n}: ${Date.now() - t} ms`); })); } catch (e) { check('the test itself', false, e.stack); }
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`compression${native ? ' (native)' : machine ? ' (sdev-vm)' : ''}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
