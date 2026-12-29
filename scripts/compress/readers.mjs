// Small readers (and writers) of LZ4 and Snappy after the descriptions of the formats, to
// compare sdev with. Nothing here is quick.
const table = (poly) => new Uint32Array(256).map((_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? (i >>> 1) ^ poly : i >>> 1; return i >>> 0; });
const crc = (t) => (b) => { let c = -1; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export const crc32 = crc(table(0xedb88320)), crc32c = crc(table(0x82f63b78));
const le = (n, k) => Buffer.from(Array.from({ length: k }, (_, i) => (n >>> (8 * i)) & 255)), bad = (w) => { throw Error(w); };

// ── LZ4 ──
const [A, B, C, D, E] = [2654435761, 2246822519, 3266489917, 668265263, 374761393], mul = Math.imul, rot = (x, n) => (x << n) | (x >>> (32 - n));
export function xxh32(b) {
  let i = 0, h; const w = () => { const x = b.readUInt32LE(i); i += 4; return x; };
  if (b.length >= 16) { const v = [A + B, B, 0, -A].map((x) => x | 0); while (i + 16 <= b.length) for (let k = 0; k < 4; k++) v[k] = mul(rot((v[k] + mul(w(), B)) | 0, 13), A); h = rot(v[0], 1) + rot(v[1], 7) + rot(v[2], 12) + rot(v[3], 18); } else h = E;
  h = (h + b.length) | 0; while (i + 4 <= b.length) h = mul(rot((h + mul(w(), C)) | 0, 17), D); while (i < b.length) h = mul(rot((h + mul(b[i++], E)) | 0, 11), A);
  h = mul(h ^ (h >>> 15), B); h = mul(h ^ (h >>> 13), C); return (h ^ (h >>> 16)) >>> 0;
}
/** One block, which may copy from `before`; also checks how a block has to end. */
export function unblock(z, before = Buffer.alloc(0)) {
  const out = [...before]; let i = 0, last = -1, letters = 0;
  const more = (n) => { if (n === 15) for (let x = 255; x === 255; n += x) x = z[i++] ?? bad('cut off'); return n; };
  for (;;) {
    const token = z[i++] ?? bad('cut off'); letters = more(token >> 4); if (i + letters > z.length) bad('letters'); for (let k = 0; k < letters; k++) out.push(z[i++]);
    if (i === z.length) { if (token & 15) bad('the end'); break; }
    const far = z.readUInt16LE(i); i += 2; const n = more(token & 15) + 4; if (!far || far > out.length) bad('distance'); last = out.length; for (let k = 0; k < n; k++) out.push(out[out.length - far]);
  }
  if (last >= 0 && (letters < 5 || out.length - last < 12)) bad('the end of the block is not as it should be');
  return Buffer.from(out.slice(before.length));
}
export function unframe(z) {
  if (z.readUInt32LE(0) !== 0x184d2204) bad('no frame'); const f = z[4]; let i = 6; if (f >> 6 !== 1 || f & 3) bad('flags'); const size = f & 8 ? Number(z.readBigUInt64LE(i)) : -1; if (f & 8) i += 8;
  if (((xxh32(z.subarray(4, i)) >>> 8) & 255) !== z[i++]) bad('checksum of the head'); const alone = f & 32, most = 1 << (8 + 2 * ((z[5] >> 4) & 7)); let out = Buffer.alloc(0);
  for (;;) { const n = z.readUInt32LE(i); i += 4; if (!n) break; const k = n & 0x7fffffff, d = z.subarray(i, i + k), p = n >>> 31 ? d : unblock(d, alone ? undefined : out.subarray(Math.max(0, out.length - 65536))); if (d.length !== k || p.length > most) bad('block'); i += k; if (f & 16) i += 4; out = Buffer.concat([out, p]); }
  if (f & 4) { if (z.readUInt32LE(i) !== xxh32(out)) bad('checksum'); i += 4; } if (i !== z.length || (size >= 0 && size !== out.length)) bad('length'); return out;
}

// ── Snappy ──
export function packSnappy(b, seed = 1) {
  const out = []; let n = b.length; do { out.push(Buffer.from([(n & 127) | (n > 127 ? 128 : 0)])); n >>>= 7; } while (n);
  const letters = (a, z) => { if (a === z) return; const k = z - a - 1, x = k < 60 ? 0 : k < 256 ? 1 : k < 65536 ? 2 : 3; out.push(Buffer.from([(x ? 59 + x : k) << 2]), le(k, x), b.subarray(a, z)); };
  const seen = new Map(); let at = 0, from = 0;
  while (at + 4 <= b.length) {
    const h = b.readUInt32LE(at), p = seen.get(h); seen.set(h, at); if (p === undefined) { at++; continue; }
    let l = 4; while (at + l < b.length && b[at + l] === b[p + l]) l++; letters(from, at); const far = at - p; at += l;
    while (l > 0) { // all three ways to write a copy, by chance
      const k = l > 64 && l < 68 ? 60 : Math.min(l, 64); seed = (seed * 1103515245 + 12345) >>> 0;
      if (k >= 4 && k < 12 && far < 2048 && seed & 256) out.push(Buffer.from([1 | ((k - 4) << 2) | ((far >> 8) << 5), far & 255])); else if (far < 65536 && seed & 7168) out.push(Buffer.from([2 | ((k - 1) << 2)]), le(far, 2)); else out.push(Buffer.from([3 | ((k - 1) << 2)]), le(far, 4)); l -= k;
    }
    from = at;
  }
  letters(from, b.length); return Buffer.concat(out);
}
export function unpackSnappy(z) {
  let i = 0, n = 0, k = 0, at = 0; for (let x = 128; x > 127; k += 7) { x = z[i++] ?? bad('cut off'); n += (x & 127) * 2 ** k; } const o = Buffer.alloc(n);
  while (i < z.length) {
    const t = z[i++], kind = t & 3; let l = (t >> 2) + 1, far;
    if (kind === 0) { if (l > 60) { const x = l - 60; l = z.readUIntLE(i, x) + 1; i += x; } if (at + l > n || i + l > z.length) bad('letters'); z.copy(o, at, i, i + l); i += l; at += l; continue; }
    if (kind === 1) { l = ((t >> 2) & 7) + 4; far = ((t >> 5) << 8) | z[i++]; } else { far = z.readUIntLE(i, kind === 2 ? 2 : 4); i += kind === 2 ? 2 : 4; }
    if (!far || far > at || at + l > n) bad('copy'); while (l--) { o[at] = o[at - far]; at++; }
  }
  return at === n ? o : bad('length');
}
const HEAD = Buffer.from('ff060000734e61507059', 'hex'), mark = (b) => { const c = crc32c(b); return (((c >>> 15) | (c << 17)) + 0xa282ead8) >>> 0; };
export function streamSnappy(b) {
  const out = [HEAD]; for (let i = 0; i < b.length; i += 65536) { const p = b.subarray(i, i + 65536), c = packSnappy(p, i), d = c.length > p.length * 7 / 8 ? p : c; out.push(Buffer.from([d === p ? 1 : 0]), le(d.length + 4, 3), le(mark(p), 4), d); if (i === 0) out.push(Buffer.from([254, 3, 0, 0, 0, 0, 0]), HEAD); }
  return Buffer.concat(out);
}
export function unstream(z) {
  if (!z.subarray(0, 10).equals(HEAD)) bad('no head'); const out = []; let i = 10;
  while (i < z.length) { const k = z[i], l = z.readUIntLE(i + 1, 3), d = z.subarray(i + 4, i + 4 + l); if (d.length !== l || k > 1) bad('part'); i += 4 + l; const p = k ? d.subarray(4) : unpackSnappy(d.subarray(4)); if (p.length > 65536 || d.readUInt32LE(0) !== mark(p)) bad('checksum'); out.push(p); }
  return Buffer.concat(out);
}
