#!/usr/bin/env node
// Makes the letters that lang/stdlib/v2/picture.sdev writes with out of the DejaVu fonts (free
// to include and to change; the licence is copied along): src/lang-bridge/extended/letters.mjs,
// and the same for the C machine, src/lang-bridge/native/letters-embedded.h.
//
//   node scripts/build-letters.mjs <folder with DejaVuSans.ttf, DejaVuSans-Bold.ttf, DejaVuSansMono.ttf>
//
// Only the outlines are taken, on a grid of 1024 to the size, without the fonts' own
// instructions for low resolutions. How a font is packed: the digits 0 to 89 are the letters
// from chr(35) on without the backslash. A font starts with rise, fall and gap of a line, then
// come its letters by code: code (3 digits), how many digits follow (3), how wide, how many
// outlines, and for each of these its points: how many, then x and y from the point before.
// A number: z is 2n for n >= 0, else -2n - 1. Up to 59 it is one digit, up to 2669 two (60 + (z
// - 60) / 90, the rest), above that 89 and two digits. x also says whether the point lies on
// the outline (1) or pulls at it (0): 2z + 1 or 2z.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = process.argv[2];
if (!folder) { console.error('usage: node scripts/build-letters.mjs <folder with the DejaVu fonts>'); process.exit(1); }
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), of = (t) => [...t].map((c) => c.codePointAt(0));
const LATIN = [...range(32, 126), ...range(160, 383), 0x18F, 0x192, 0x218, 0x219, 0x21A, 0x21B, 0x259, 0x1E9E], GREEK = [...range(0x384, 0x38A), 0x38C, ...range(0x38E, 0x3A1), ...range(0x3A3, 0x3CE)], CYRILLIC = [...range(0x400, 0x45F), 0x490, 0x491];
const MARKS = of('–—―‘’‚“”„†‡•…‰‹›⁄€₴₽№™'), SIGNS = of('←↑→↓↔↕↩↪↶↷↻∂∆∏∑−√∞∫≈≠≤≥⌂⌘⌕⌫⏎⏏■□▪▫▲△▶▷▸▼▽▾◀◁◂◆◇○●◐★☆☎☐☑☒☰☺☼♡♥♪⚙⚠⚡✉✎✏✓✔✕✖✚❤❯❮➕➖➜�');
const FONTS = [['regular', 'DejaVuSans.ttf', [...LATIN, ...GREEK, ...CYRILLIC, ...MARKS, ...SIGNS]], ['bold', 'DejaVuSans-Bold.ttf', [...LATIN, ...GREEK, ...CYRILLIC, ...MARKS, 0xFFFD]], ['mono', 'DejaVuSansMono.ttf', [...LATIN, ...GREEK, ...CYRILLIC, ...MARKS, ...range(0x2500, 0x257F), ...range(0x2580, 0x2593), ...of('←↑→↓≠≤≥≈●○✓✗'), 0xFFFD]]];

function font(file) {
  const b = readFileSync(file), u16 = (p) => b.readUInt16BE(p), i16 = (p) => b.readInt16BE(p), u32 = (p) => b.readUInt32BE(p), T = {};
  for (let i = 0; i < u16(4); i++) T[b.toString('latin1', 12 + 16 * i, 16 + 16 * i)] = u32(20 + 16 * i);
  const map = new Map();
  for (let i = 0; i < u16(T.cmap + 2); i++) {
    const s = T.cmap + u32(T.cmap + 8 + 8 * i);
    if (u16(s) === 12) for (let g = 0; g < u32(s + 12); g++) { const p = s + 16 + 12 * g; for (let c = u32(p); c <= u32(p + 4); c++) map.set(c, u32(p + 8) + c - u32(p)); }
    if (u16(s) === 4) { const n = u16(s + 6); for (let k = 0; k < n; k += 2) { const end = u16(s + 14 + k), start = u16(s + 16 + n + k), delta = u16(s + 16 + 2 * n + k), at = s + 16 + 3 * n + k, off = u16(at); for (let c = start; c <= end && c < 65535; c++) { const g = off ? u16(at + off + 2 * (c - start)) : c; if (g && !map.has(c)) map.set(c, off ? (g + delta) & 65535 : (g + delta) & 65535); } } }
  }
  const long = i16(T.head + 50), units = u16(T.head + 18), wide = u16(T.hhea + 34), place = (g) => T.glyf + (long ? u32(T.loca + 4 * g) : 2 * u16(T.loca + 2 * g));
  const outline = (g) => {
    let p = place(g); if (p === place(g + 1)) return [];
    const n = i16(p); p += 10;
    if (n < 0) {
      const all = [];
      for (let more = true; more;) {
        const flags = u16(p), part = u16(p + 2); p += 4; let dx, dy, m = [1, 0, 0, 1];
        if (flags & 1) { dx = i16(p); dy = i16(p + 2); p += 4; } else { dx = b.readInt8(p); dy = b.readInt8(p + 1); p += 2; }
        if (!(flags & 2)) throw new Error('a part placed by points');
        const f = () => { const v = i16(p) / 16384; p += 2; return v; };
        if (flags & 8) { const s = f(); m = [s, 0, 0, s]; } else if (flags & 64) { const s = f(); m = [s, 0, 0, f()]; } else if (flags & 128) m = [f(), f(), f(), f()];
        for (const c of outline(part)) all.push(c.map((q) => ({ x: q.x * m[0] + q.y * m[2] + dx, y: q.x * m[1] + q.y * m[3] + dy, on: q.on })));
        more = !!(flags & 32);
      }
      return all;
    }
    const ends = range(0, n - 1).map((i) => u16(p + 2 * i)); p += 2 * n; p += 2 + u16(p); const many = ends[n - 1] + 1, flags = [];
    while (flags.length < many) { const f = b[p++]; flags.push(f); if (f & 8) for (let r = b[p++]; r > 0; r--) flags.push(f); }
    const read = (short, same) => { let v = 0; return flags.map((f) => { if (f & short) v += f & same ? b[p++] : -b[p++]; else if (!(f & same)) { v += i16(p); p += 2; } return v; }); };
    const xs = read(2, 16), ys = read(4, 32); let from = 0;
    return ends.map((e) => { const c = range(from, e).map((i) => ({ x: xs[i], y: ys[i], on: flags[i] & 1 })); from = e + 1; return c; });
  };
  const round = (v) => Math.round((v * 1024) / units);
  return { map, outline, round, width: (g) => u16(T.hmtx + 4 * Math.min(g, wide - 1)), line: [i16(T.hhea + 4), -i16(T.hhea + 6), i16(T.hhea + 8)] };
}
const D = Array.from({ length: 91 }, (_, i) => String.fromCharCode(35 + i)).filter((c) => c !== '\\');
const put = (z) => (z < 60 ? D[z] : z < 60 + 29 * 90 ? D[60 + Math.floor((z - 60) / 90)] + D[(z - 60) % 90] : D[89] + D[Math.floor(z / 90)] + D[z % 90]);
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n), three = (n) => D[Math.floor(n / 8100)] + D[Math.floor(n / 90) % 90] + D[n % 90];
const all = [];
for (const [name, file, wanted] of FONTS) {
  const f = font(join(folder, file)); let data = f.line.map((v) => put(zig(f.round(v)))).join(''), many = 0;
  for (const c of [...new Set(wanted)].sort((a, b) => a - b)) {
    const g = f.map.get(c); if (g === undefined) { console.log(`${name}: no letter ${String.fromCodePoint(c)} (${c.toString(16)})`); continue; }
    const lines = f.outline(g).map((o) => o.map((q) => ({ x: f.round(q.x), y: f.round(q.y), on: q.on }))).filter((o) => o.length > 1);
    let one = put(zig(f.round(f.width(g)))) + put(lines.length), x = 0, y = 0;
    for (const o of lines) { one += put(o.length); for (const q of o) { const z = 2 * zig(q.x - x) + q.on; if (z >= 8100) throw new Error('too far'); one += put(z) + put(zig(q.y - y)); x = q.x; y = q.y; } }
    data += three(c) + three(one.length) + one; many++;
  }
  console.log(`${name}: ${many} letters, ${data.length} bytes`);
  all.push([name, data]);
}
const notice = `Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved. Bitstream Vera is a trademark of
Bitstream, Inc. DejaVu changes are in public domain. Letters added by Tavmjong Bah (Arev):
Copyright (c) 2006 by Tavmjong Bah. All Rights Reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy of the fonts
accompanying this license ("Fonts") and associated documentation files (the "Font Software"),
to reproduce and distribute the Font Software, including without limitation the rights to use,
copy, merge, publish, distribute, and/or sell copies of the Font Software, and to permit persons
to whom the Font Software is furnished to do so, subject to the following conditions:

The above copyright and trademark notices and this permission notice shall be included in all
copies of one or more of the Font Software typefaces.

The Font Software may be modified, altered, or added to, and in particular the designs of glyphs
or characters in the Fonts may be modified and additional glyphs or characters may be added to
the Fonts, only if the fonts are renamed to names not containing either the words "Bitstream" or
the word "Vera" (nor, for the letters from Arev, "Tavmjong Bah" or "Arev").

This License becomes null and void to the extent applicable to Fonts or Font Software that has
been modified and is distributed under the "Bitstream Vera" (or "Tavmjong Bah Arev") names.

The Font Software may be sold as part of a larger software package but no copy of one or more of
the Font Software typefaces may be sold by itself.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE
AND NONINFRINGEMENT OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL BITSTREAM,
THE GNOME FOUNDATION OR TAVMJONG BAH BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, WHETHER IN AN
ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF THE USE OR INABILITY TO USE THE FONT
SOFTWARE OR FROM OTHER DEALINGS IN THE FONT SOFTWARE.

Except as contained in this notice, the names of Gnome, the Gnome Foundation, Bitstream Inc., and
Tavmjong Bah shall not be used in advertising or otherwise to promote the sale, use or other
dealings in this Font Software without prior written authorization from the Gnome Foundation,
Bitstream Inc., or Tavmjong Bah, respectively.`;
const about = `"sdev Letters": the outlines that lang/stdlib/v2/picture.sdev writes with. Made by
scripts/build-letters.mjs (its head says how they are packed): do not change them here.
They come from the DejaVu fonts, chosen, rounded and renamed. Their licence must stay with them:

${notice}`;
const at = (p) => fileURLToPath(new URL(`../src/lang-bridge/${p}`, import.meta.url));
// `/*!`: bundlers keep such comments
writeFileSync(at('extended/letters.mjs'), `/*!\n${about}\n*/\nexport const LETTERS = {\n${all.map(([n, d]) => `  ${n}: ${JSON.stringify(d)},\n`).join('')}};

const NAMES = ['regular', 'bold', 'mono'], ASK = 'sdev:letters:';
/** the answer to "sdev:letters:<0 to 2>" (lang/stdlib/v2/paint.sdev), or null for anything else */
export const lettersFor = (path) => (path.startsWith(ASK) ? LETTERS[NAMES[Number(path.slice(ASK.length))]] ?? '' : null);
`);
const c = (d) => d.match(/[\s\S]{1,100}/g).map((l) => `  ${JSON.stringify(l).replace(/\?\?/g, '?\\?')}`).join('\n');
writeFileSync(at('native/letters-embedded.h'), `/*\n${about}\n*/\nstatic const char *const LETTERS[3] = {\n${all.map(([, d]) => c(d)).join(',\n')}\n};\n`);
