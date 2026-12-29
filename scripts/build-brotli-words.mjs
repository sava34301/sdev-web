#!/usr/bin/env node
// Writes the word list at the end of lang/stdlib/v2/brotli.sdev: the 122784 bytes of the
// dictionary from RFC 7932, appendix A, packed as an .xz file.
//
//   xz -c --check=crc32 --lzma2=preset=9e,lc=0,pb=0 words > words.xz
//   node scripts/build-brotli-words.mjs words.xz
//
// Most of it is a text, two printable letters for every 13 bits: that compiles at once, but
// all texts of a program share 64 KiB. The rest is a list of numbers, which takes the
// compiler long. Needed only when the way it is stored changes: the words never do.
import { readFileSync, writeFileSync } from 'node:fs';

const packed = readFileSync(process.argv[2]);
// 1024 letters are 1664 bytes
const inText = 23 * 6656 / 4;
const letters = [];
for (let c = 33; c < 126; c++) if (!'"\\}'.includes(String.fromCharCode(c))) letters.push(String.fromCharCode(c));
letters.push(' ');
let text = '';
let bits = 0;
let have = 0;
for (let i = 0; text.length < Math.ceil(inText * 8 / 13) * 2;) {
  while (have < 13) { bits |= (i < inText ? packed[i] : 0) << have; have += 8; i++; }
  const n = bits & 8191;
  text += letters[n % 91] + letters[Math.floor(n / 91)];
  bits >>>= 13;
  have -= 13;
}
const rest = Buffer.concat([packed.subarray(inText), Buffer.alloc((4 - ((packed.length - inText) % 4)) % 4)]);
const numbers = [];
for (let i = 0; i < rest.length; i += 4) numbers.push(rest.readInt32LE(i));
const file = new URL('../lang/stdlib/v2/brotli.sdev', import.meta.url);
const source = readFileSync(file, 'utf8');
const mark = '# ── the words, packed';
const at = source.indexOf(mark);
if (at < 0) throw new Error('brotli.sdev has no place for the words');
// Short texts and lists: the time the compiler needs for one grows with the square of its length.
const texts = [];
for (let i = 0; i < text.length; i += 1024) texts.push(`  _fx_pk_letters_13(l, ${i * 13 / 64}, "${text.slice(i, i + 1024)}")`);
const lists = [];
for (let i = 0; i < numbers.length; i += 100) lists.push(`  _fx_pk_list(l, ${inText / 4 + i}, [${numbers.slice(i, i + 100).join(', ')}])`);
writeFileSync(file, `${source.slice(0, at)}${mark} (scripts/build-brotli-words.mjs) ${'─'.repeat(20)}

to packed_ returns text
  set l to mklist(${Math.ceil(packed.length / 4) + 8})
${texts.join('\n')}
${lists.join('\n')}
  return _fx_pk_from_words(l, ${packed.length})
end
`);
console.log(`brotli.sdev: ${packed.length} bytes, ${inText} of them in ${text.length} letters, the rest in ${numbers.length} numbers`);
