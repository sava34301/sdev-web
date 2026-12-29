// A TLS 1.3 server that misbehaves in one chosen way, to test the client in
// lang/stdlib/v2/tls.sdev. It only does what a hostile or broken server could do.
import net from 'node:net';
import * as crypto from 'node:crypto';

const H = (b) => crypto.createHash('sha256').update(b).digest();
const hm = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const num = (v, n) => { const b = Buffer.alloc(n); b.writeUIntBE(v, 0, n); return b; };
const cat = (...p) => Buffer.concat(p.map((x) => (typeof x === 'string' ? Buffer.from(x, 'latin1') : x)));
const sized = (b, n) => cat(num(b.length, n), b);
const label = (sec, l, ctx, n) => hm(sec, cat(num(n, 2), sized(cat('tls13 ' + l), 1), sized(ctx, 1), '\x01')).subarray(0, n);
const msg = (t, b) => cat(num(t, 1), sized(b, 3));
const ext = (t, b) => cat(num(t, 2), sized(b, 2));
const NONE = Buffer.alloc(0), ZERO = Buffer.alloc(32);
const RETRY = Buffer.from('cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c', 'hex');
const der = (pem) => new crypto.X509Certificate(pem).raw;
const EVIL = 'HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\nevil', GOOD = 'HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\ngood';

export const WAYS = {
  good: ['fine', 'fine_rsa', 'tiny_records', 'asks_us', 'retry_cookie', 'new_keys', 'ended', 'http_old'],
  bad: ['not_tls', 'silent_close', 'huge_record', 'empty_storm', 'ccs_storm', 'huge_message', 'old_only', 'downgraded', 'retry_twice', 'retry_nothing', 'retry_strange_group', 'retry_suite',
    'zero_key', 'short_key', 'other_group', 'no_key', 'unasked', 'strange_suite', 'mixed_suite', 'other_session', 'hello_cut', 'hello_long', 'hello_plus', 'plain_after', 'only_padding', 'early_data',
    'no_certificate', 'only_finished', 'empty_list', 'client_text', 'other_digest', 'rsa_old_way', 'rsa_salt', 'stolen_certificate', 'zero_signature', 'empty_signature', 'wrong_scheme', 'curve_mixed', 'no_proof',
    'bad_finished', 'short_finished', 'swapped', 'twice', 'after_finished', 'tampered', 'key_update_long', 'key_update_two', 'late_hello', 'http_strange', 'http_two', 'http_none', 'http_twice', 'http_cut', 'cut_off', 'plain_data', 'replayed', 'too_long'],
};

async function serve(sock, how, certs) {
  let buf = NONE, w = null, r = null;
  const waiting = []; let over = false;
  sock.on('data', (d) => { buf = cat(buf, d); waiting.shift()?.(); });
  sock.on('close', () => { over = true; waiting.shift()?.(); });
  const get = async (n) => {
    while (buf.length < n) { if (over) throw new Error('closed'); await new Promise((ok) => waiting.push(ok)); }
    const x = buf.subarray(0, n); buf = buf.subarray(n); return x;
  };
  const keys = (sec) => ({ key: label(sec, 'key', NONE, 16), iv: label(sec, 'iv', NONE, 12), n: 0n });
  const nonce = (k) => { const b = Buffer.from(k.iv); b.writeBigUInt64BE(b.readBigUInt64BE(4) ^ k.n++, 4); return b; };
  const raw = (t, b) => sock.write(cat(num(t, 1), '\x03\x03', sized(b, 2)));
  const seal = (d) => { const c = crypto.createCipheriv('aes-128-gcm', w.key, nonce(w)); c.setAAD(cat('\x17\x03\x03', num(d.length + 16, 2))); return cat(c.update(d), c.final(), c.getAuthTag()); };
  const send = (t, b, pad = 0) => (w ? raw(23, seal(cat(b, num(t, 1), Buffer.alloc(pad)))) : raw(t, cat(b)));
  const record = async () => {
    for (;;) {
      const h = await get(5), b = await get(h.readUInt16BE(3));
      if (h[0] === 20) continue;
      if (h[0] !== 23) return [h[0], b];
      const d = crypto.createDecipheriv('aes-128-gcm', r.key, nonce(r)); d.setAAD(h); d.setAuthTag(b.subarray(-16));
      const p = cat(d.update(b.subarray(0, -16)), d.final()); let n = p.length; while (!p[n - 1]) n--;
      return [p[n - 1], p.subarray(0, n - 1)];
    }
  };
  const extensions = (ch) => { let i = 71; i += 2 + ch.readUInt16BE(i); i += 1 + ch[i] + 2; const e = {}; while (i < ch.length) { e[ch.readUInt16BE(i)] = ch.subarray(i + 4, i + 4 + ch.readUInt16BE(i + 2)); i += 4 + ch.readUInt16BE(i + 2); } return e; };
  const is = (...a) => a.includes(how);

  let [, ch] = await record();
  if (is('not_tls')) return void sock.write('HTTP/1.1 400 Bad Request\r\n\r\n');
  if (is('silent_close')) return;
  if (is('huge_record')) return void sock.write(cat('\x16\x03\x03\xff\xff', Buffer.alloc(70000)));
  if (is('empty_storm')) { for (let i = 0; i < 1000; i++) raw(22, NONE); return; }
  if (is('ccs_storm')) { for (let i = 0; i < 1000; i++) raw(20, num(1, 1)); return; }
  if (is('huge_message')) { raw(22, cat('\x02\xff\xff\xff', Buffer.alloc(16000))); for (let i = 0; i < 20; i++) raw(22, Buffer.alloc(16000)); return; }
  if (is('old_only')) return raw(22, msg(2, cat('\x03\x01', crypto.randomBytes(32), '\0\xc0\x13\0')));
  if (is('downgraded')) return raw(22, msg(2, cat('\x03\x03', crypto.randomBytes(24), 'DOWNGRD\x01', '\0\xc0\x2f\0')));

  const sid = ch.subarray(39, 71), V = ext(43, cat('\x03\x04'));
  const hello = (rnd, exts, { suite = 0x1301, session = sid } = {}) => msg(2, cat('\x03\x03', rnd, sized(session, 1), num(suite, 2), '\0', sized(exts, 2)));
  let tr = ch, theirs = extensions(ch)[51].subarray(-32);
  if (how.startsWith('retry')) {
    const cookie = ext(44, sized(crypto.randomBytes(300), 2));
    const x = { retry_cookie: cat(V, cookie), retry_twice: cat(V, cookie), retry_suite: cat(V, cookie), retry_nothing: V, retry_strange_group: cat(V, ext(51, num(25, 2))) }[how];
    const again = hello(RETRY, x); raw(22, again);
    const [t, ch2] = await record(); if (t !== 22) return;
    if (is('retry_twice')) return raw(22, again);
    if (!extensions(ch2)[44]?.equals(cookie.subarray(4))) throw new Error('our cookie did not come back');
    tr = cat(msg(254, H(ch)), again, ch2); theirs = extensions(ch2)[51].subarray(-32);
  }
  const own = crypto.generateKeyPairSync('x25519'), pub = own.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const share = is('no_key') ? NONE : is('zero_key') ? ext(51, cat(num(29, 2), sized(ZERO, 2))) : is('short_key') ? ext(51, cat(num(29, 2), sized(pub.subarray(1), 2)))
    : is('other_group') ? ext(51, cat(num(23, 2), sized(cat('\x04', crypto.randomBytes(64)), 2))) : ext(51, cat(num(29, 2), sized(pub, 2)));
  let sh = hello(crypto.randomBytes(32), cat(V, share, is('unasked') ? ext(16, cat('\0\x03\x02h2')) : NONE),
    { suite: { retry_suite: 0x1302, strange_suite: 0x1304, mixed_suite: 0xc02f }[how], session: is('other_session') ? crypto.randomBytes(32) : sid });
  if (is('hello_cut')) sh = msg(2, sh.subarray(4, -7));
  if (is('hello_long')) sh = msg(2, cat(sh.subarray(4), 'x'));
  if (is('tiny_records')) for (const b of sh) raw(22, num(b, 1)); else raw(22, is('hello_plus') ? cat(sh, '\x08') : sh);
  tr = cat(tr, sh);
  const shared = crypto.diffieHellman({ privateKey: own.privateKey, publicKey: crypto.createPublicKey({ key: cat(Buffer.from('302a300506032b656e032100', 'hex'), theirs), format: 'der', type: 'spki' }) });
  const hs = hm(label(hm(ZERO, ZERO), 'derived', H(NONE), 32), shared), cs = label(hs, 'c hs traffic', H(tr), 32), ss = label(hs, 's hs traffic', H(tr), 32), ms = hm(label(hs, 'derived', H(NONE), 32), ZERO);
  if (is('plain_after')) return raw(22, msg(8, cat('\0\0')));
  raw(20, num(1, 1)); w = keys(ss); r = keys(cs);
  if (is('only_padding')) return raw(23, seal(Buffer.alloc(50)));
  if (is('early_data')) return send(23, EVIL);

  const rsa = how.includes('rsa'), key = is('stolen_certificate') ? certs.otherName.key : certs[rsa ? 'rsa' : 'ec'].key, chain = is('empty_list') ? [] : [certs[rsa ? 'rsa' : 'ec'].cert, certs.middle];
  // which HTTP it wants to speak
  const http = { http_old: ext(16, cat('\0\x09\x08http/1.1')), http_strange: ext(16, cat('\0\x03\x02h3')), http_two: ext(16, cat('\0\x0c\x02h2\x08http/1.1')), http_none: ext(16, cat('\0\0')), http_twice: cat(ext(16, cat('\0\x03\x02h2')), ext(16, cat('\0\x03\x02h2'))), http_cut: ext(16, cat('\0\x09\x02h2')) }[how] ?? NONE;
  const out = [msg(8, sized(http, 2))];
  if (is('asks_us')) out.push(msg(13, cat('\0', sized(ext(13, cat('\0\x02\x04\x03')), 2))));
  if (!is('no_certificate', 'only_finished')) out.push(msg(11, cat('\0', sized(cat(...chain.map((c) => cat(sized(der(c), 3), '\0\0'))), 3))));
  const said = cat(' '.repeat(64), `TLS 1.3, ${is('client_text') ? 'client' : 'server'} CertificateVerify\0`, H(cat(tr, ...out, is('other_digest') ? 'x' : '')));
  let sign = is('rsa_old_way') ? crypto.sign('sha256', said, key) : rsa ? crypto.sign('sha256', said, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: is('rsa_salt') ? 20 : 32 }) : crypto.sign('sha256', said, key);
  if (is('zero_signature')) sign = Buffer.from('3006020100020100', 'hex');
  if (is('empty_signature')) sign = NONE;
  if (!is('no_proof', 'only_finished')) out.push(msg(15, cat(num(is('rsa_old_way') ? 0x0401 : rsa || is('wrong_scheme') ? 0x0804 : is('curve_mixed') ? 0x0503 : 0x0403, 2), sized(sign, 2))));
  let fin = hm(label(ss, 'finished', NONE, 32), H(cat(tr, ...out)));
  if (is('bad_finished')) fin = ZERO;
  if (is('short_finished')) fin = fin.subarray(0, 12);
  out.push(msg(20, fin));
  if (is('swapped')) [out[1], out[2]] = [out[2], out[1]];
  if (is('twice')) out.unshift(out[0]);
  const all = cat(...out); tr = cat(tr, all);
  if (is('tiny_records')) { for (const b of all.subarray(0, 200)) send(22, num(b, 1), 3); send(22, all.subarray(200), 500); }
  else if (is('tampered')) { const e = seal(cat(all, '\x16')); e[9] ^= 1; raw(23, e); }
  else send(22, is('after_finished') ? cat(all, msg(4, Buffer.alloc(20))) : all);
  let sa = label(ms, 's ap traffic', H(tr), 32); const ca = label(ms, 'c ap traffic', H(tr), 32); w = keys(sa);
  let got = NONE;
  const need = is('asks_us') ? 44 : 36;
  while (got.length < need) { const [t, b] = await record(); if (t === 21) return; got = cat(got, b); }
  if (is('asks_us')) { if (!got.subarray(0, 8).equals(msg(11, cat('\0\0\0\0')))) throw new Error('its answer to "who are you" is wrong'); tr = cat(tr, got.subarray(0, 8)); got = got.subarray(8); }
  if (!got.equals(msg(20, hm(label(cs, 'finished', NONE, 32), H(tr))))) throw new Error('its Finished is wrong');
  r = keys(ca);
  let req = ''; while (!req.includes('\r\n\r\n')) { const [t, b] = await record(); if (t !== 23) throw new Error(`it sent ${t} before its request`); req += b.toString('latin1'); }
  if (is('new_keys')) {
    send(22, msg(4, crypto.randomBytes(90)));
    for (const asks of [0, 1, 1]) { send(22, msg(24, num(asks, 1))); sa = label(sa, 'traffic upd', NONE, 32); w = keys(sa); send(23, NONE); }
    send(23, 'HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\ngo'); return send(23, 'od', 99);
  }
  if (is('key_update_long')) send(22, msg(24, cat('\x01\x01')));
  if (is('key_update_two')) send(22, cat(msg(24, num(0, 1)), msg(4, Buffer.alloc(9))));
  if (is('late_hello')) send(22, ch);
  if (is('plain_data')) return raw(23, cat(GOOD));
  if (is('replayed')) { const e = seal(cat(GOOD.slice(0, -2), '\x17')); raw(23, e); return raw(23, e); }
  if (is('too_long')) return send(23, cat(GOOD, Buffer.alloc(16385)));
  if (is('cut_off', 'ended')) { send(23, 'HTTP/1.1 200 OK\r\nConnection: close\r\n\r\ngood'); if (is('ended')) send(21, cat('\x01\0')); return; }
  send(23, GOOD);
}

/** Starts one; answers its port. What the client did wrong goes to `complain`. */
export const badServer = (how, certs, complain) => new Promise((ok) => {
  const s = net.createServer((sock) => {
    sock.on('error', () => {});
    serve(sock, how, certs).catch((e) => { if (e.message !== 'closed') complain(`${how}: ${e.message}`); }).finally(() => sock.end());
  });
  s.listen(0, '127.0.0.1', () => ok(s.address().port));
  s.unref();
});
