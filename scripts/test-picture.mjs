#!/usr/bin/env node
// PNG files of every kind, made here, read by lang/stdlib/v2/picture.sdev; and damaged ones,
// which must be refused and never break the program. (Drawing: scripts/extended/picture.sdev.)
//
//   node scripts/test-picture.mjs     wsl node scripts/test-picture.mjs --native
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process'; import { crc32, deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n'), native = process.argv.includes('--native');
let seed = 11; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const chunk = (name, data) => { const b = Buffer.alloc(data.length + 12); b.writeUInt32BE(data.length); b.write(name, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
const PARTS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }, SIGN = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function make(w, h, kind, deep) {
  const parts = PARTS[kind], bits = parts * deep, wide = Math.ceil((w * bits) / 8), back = Math.max(1, bits >> 3), pal = Array.from({ length: 1 << Math.min(8, deep) }, () => [rnd(256), rnd(256), rnd(256), rnd(3) ? 255 : rnd(256)]);
  const rows = [], want = []; let before = Buffer.alloc(wide), raw = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(wide);
    for (let x = 0; x < w; x++) {
      const v = Array.from({ length: parts }, () => rnd(2 ** deep)), hi = v.map((a) => (deep === 16 ? a >> 8 : deep === 8 ? a : a));
      if (deep < 8) row[(x * deep) >> 3] |= v[0] << (8 - deep - ((x * deep) & 7)); else v.forEach((a, i) => { if (deep === 16) row.writeUInt16BE(a, (x * parts + i) * 2); else row[x * parts + i] = a; });
      const gray = deep < 8 ? Math.floor((v[0] * 255) / (2 ** deep - 1)) : hi[0]; want.push(kind === 3 ? pal[v[0]] : kind === 0 ? [gray, gray, gray, 255] : kind === 4 ? [hi[0], hi[0], hi[0], hi[1]] : [...hi, ...(kind === 2 ? [255] : [])]);
    }
    const how = y % 5, out = Buffer.alloc(wide + 1); out[0] = how;
    for (let i = 0; i < wide; i++) { const a = i >= back ? row[i - back] : 0, u = before[i], c = i >= back ? before[i - back] : 0, e = a + u - c, [ea, eu, ec] = [a, u, c].map((z) => Math.abs(e - z)); out[i + 1] = row[i] - [0, a, u, (a + u) >> 1, ea <= eu && ea <= ec ? a : eu <= ec ? u : c][how]; }
    raw.push(out); before = row; rows.push(row);
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = deep; head[9] = kind; const packed = deflateSync(Buffer.concat(raw)), half = packed.length >> 1;
  return { png: Buffer.concat([SIGN, chunk('IHDR', head), chunk('tEXt', Buffer.from('a\0b')), ...(kind === 3 ? [chunk('PLTE', Buffer.from(pal.flatMap((p) => p.slice(0, 3)))), chunk('tRNS', Buffer.from(pal.map((p) => p[3])))] : []), chunk('IDAT', packed.subarray(0, half)), chunk('IDAT', packed.subarray(half)), chunk('IEND', Buffer.alloc(0))]), want };
}
const mix = (d, s, a) => { const v = s * a + d * (255 - a) + 128; return (v + (v >> 8)) >> 8; };
const dir = mkdtempSync(join(tmpdir(), 'sdev-picture-')), files = [], lines = [];
for (const [kind, deeps] of [[0, [1, 2, 4, 8, 16]], [2, [8, 16]], [3, [1, 2, 4, 8]], [4, [8, 16]], [6, [8, 16]]]) for (const deep of deeps) for (const [w, h] of [[1, 1], [7, 11], [33, 20]]) {
  const { png, want } = make(w, h, kind, deep), name = join(dir, `${files.length}.png`).replace(/\\/g, '/'); writeFileSync(name, png); files.push(name);
  // put onto (100, 150, 200), so that how solid a pixel is counts too
  let m = 7; for (const [r, g, b, a] of want) m = (m * 31 + mix(200, b, a) + mix(150, g, a) * 3 + mix(100, r, a) * 5) % 1000003; lines.push(`${w} ${h} ${m}`);
}
const good = files.length; { const { png } = make(20, 20, 6, 8); for (let i = 0; i < 60; i++) { const b = i < 20 ? png.subarray(0, 8 + rnd(png.length - 8)) : Buffer.from(png); if (i >= 20) for (let k = 0; k < 1 + (i % 3); k++) b[8 + rnd(b.length - 8)] = rnd(256); const name = join(dir, `bad${i}.png`).replace(/\\/g, '/'); writeFileSync(name, b); files.push(name); } }
const program = `#!sdev v2
use "lang/stdlib/v2/picture.sdev"
to look with path: text
  attempt
    set p to load_picture(path)?
    set q to picture(p.wide, p.high, rgb(100, 150, 200))
    q.put(p, 0, 0)
    set h to 7
    for y in 0..q.high - 1
      for x in 0..q.wide - 1
        set c to q.pixel(x, y)
        set h to (h * 31 + c % 256 + c / 256 % 256 * 3 + c / 65536 * 5) % 1000003
      end
    end
    say f"{p.wide} {p.high} {h}"
  rescue PictureError why
    say "refused"
  end
end
${files.map((f) => `look(${JSON.stringify(f)})`).join('\n')}
`;
const file = join(dir, 'p.sdev'); writeFileSync(file, program); let command = [process.execPath, join(root, 'bin/sdev.mjs'), 'run', file];
if (native) { const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs'), { link } = await import('../src/lang-bridge/native/link.mjs'); mkdirSync(join(dir, 'm')); command = [join(dir, 'p')]; link(generateAsm(program, { readModule: read }), command[0], { tmpDir: join(dir, 'm'), target: 'x64' }); }
const r = spawnSync(command[0], command.slice(1), { encoding: 'utf8', cwd: root, timeout: 90000 }), got = r.stdout.replace(/\r/g, '').trimEnd().split('\n'); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
let bad = 0; lines.forEach((l, i) => { if (got[i] !== l && bad++ < 6) console.log(`✗ picture ${i}: expected ${l}, got ${got[i]}`); });
const refused = got.slice(good).filter((l) => l === 'refused').length; if (got.length !== files.length || r.status !== 0) { bad++; console.log(`✗ ${got.length} answers for ${files.length} files, exit ${r.status} ${r.signal} ${r.stderr.slice(0, 300)}`); } if (refused < 20) { bad++; console.log(`✗ only ${refused} of 60 damaged files were refused`); }
console.log(`pictures${native ? ' (native)' : ''}: ${files.length - Math.min(bad, files.length)} passed, ${bad} failed (${refused} of 60 damaged files refused)`); process.exit(bad ? 1 : 0);
