// HTTP/2 written by hand, to say things that no library says: visitors that misbehave
// for the server in lang/stdlib/v2/http.sdev, and servers that misbehave for its client.
import net from 'node:net';

export const cat = (...p) => Buffer.concat(p.map((x) => (typeof x === 'string' ? Buffer.from(x, 'latin1') : Buffer.from(x))));
export const num = (v, n) => { const b = Buffer.alloc(n); b.writeUIntBE(v, 0, n); return b; };
export const frame = (kind, flags, id, body = '') => { const b = cat(body); return cat(num(b.length, 3), [kind, flags], num(id, 4), b); };
const str = (t) => { const b = cat(t); return cat(b.length < 127 ? [b.length] : [127, ...long(b.length - 127)], b); };
const long = (n) => (n < 128 ? [n] : [(n % 128) + 128, ...long(Math.floor(n / 128))]);
const lit = (n, v, mark = 0) => cat([mark], str(n), str(v));
export const list = (...h) => cat(...h.map(([n, v]) => lit(n, v)));
const PRE = 'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n', SET = frame(4, 0, 0), ACK = frame(4, 1, 0);
const setting = (k, v) => cat(num(k, 2), num(v, 4));
const ask = (path, method = 'GET', ...more) => list([':method', method], [':scheme', 'http'], [':path', path], [':authority', 'a'], ...more);
const get = (id, path = '/hi/a', ...more) => frame(1, 5, id, ask(path, 'GET', ...more));
const post = (id, path, ...more) => frame(1, 4, id, ask(path, 'POST', ...more));
const hi = cat(PRE, SET, ACK);

/** What a peer sends, read back as frames. */
class Reader {
  buf = Buffer.alloc(0); frames = [];
  add(d) {
    this.buf = cat(this.buf, d); const got = [];
    while (this.buf.length >= 9) {
      const n = this.buf.readUIntBE(0, 3); if (this.buf.length < 9 + n) break;
      got.push({ kind: this.buf[3], flags: this.buf[4], id: this.buf.readUInt32BE(5), body: this.buf.subarray(9, 9 + n) }); this.buf = this.buf.subarray(9 + n);
    }
    this.frames.push(...got); return got;
  }
}
// our sdev side writes no Huffman and names :status by its place or as a literal
const status = (b) => { const s = [...b]; const i = s[0] === 32 ? 1 : 0; const known = { 136: 200, 137: 204, 138: 206, 139: 304, 140: 400, 141: 404, 142: 500 }[s[i]]; return known ?? +cat(s.slice(i + 2, i + 5)).toString(); };

// ── visitors ──
// [what it is, what it sends, what must come back]: "goaway 1" says error 1 for the whole
// connection, "reset 1" for the stream, "200 …" an answer and how it begins.
const huff = (bytes) => cat([128 + bytes.length], bytes);
export const flood = (one, n) => cat(...Array.from({ length: n }, (_, i) => (typeof one === 'function' ? one(i) : one)));
export const VISITORS = [
  ['plain request', cat(hi, get(1)), '200 hi a HTTP/2.0'],
  ['one byte at a time', cat(hi, get(1)), '200 hi a HTTP/2.0', { slowly: true }],
  ['headers in many frames', cat(hi, frame(1, 1, 1, ask('/hi/a').subarray(0, 5)), ...[...ask('/hi/a').subarray(5)].map((b) => frame(9, 0, 1, [b])), frame(9, 4, 1)), '200 hi a'],
  ['padded and with a priority', cat(hi, frame(1, 1 + 4 + 8 + 32, 1, cat([3], num(0, 4), [9], ask('/hi/a'), 'xyz'))), '200 hi a'],
  ['padded body', cat(hi, post(1, '/echo'), frame(0, 9, 1, cat([4], 'body', 'pads'))), '200 body'],
  ['only padding', cat(hi, post(1, '/echo'), frame(0, 8, 1, [0]), frame(0, 8, 1, cat([2], 'xx')), frame(0, 1, 1, 'end')), '200 end'],
  ['unknown frames and settings', cat(PRE, frame(4, 0, 0, setting(0x99, 7)), ACK, frame(0xfa, 255, 0, 'what'), frame(0xfb, 0, 77), get(1)), '200 hi a'],
  ['priority of a stream not yet there', cat(hi, frame(2, 0, 9, num(3, 5)), get(1)), '200 hi a'],
  ['ping is answered', cat(hi, frame(6, 0, 0, '12345678')), 'ping 12345678'],
  ['trailers', cat(hi, post(1, '/echo'), frame(0, 0, 1, 'one'), frame(1, 5, 1, list(['x-sum', '3']))), '200 one'],
  ['no credit at first', cat(PRE, frame(4, 0, 0, setting(4, 0)), ACK, get(1), frame(8, 0, 1, num(4, 4))), '200 hi a', { cut: true }],
  ['credit by a later setting', cat(PRE, frame(4, 0, 0, setting(4, 0)), ACK, get(1), frame(4, 0, 0, setting(4, 5))), '200 hi a ', { cut: true }],
  ['their table is off', cat(PRE, frame(4, 0, 0, setting(1, 0)), ACK, get(1)), '200 hi a'],
  ['names from the table', cat(hi, frame(1, 5, 1, cat([0x82, 0x86, 0x44], str('/heads'), [0x41], str('me'), lit('x-one', '1', 0x40), [0xbe], [0x7e], str('2')))), '200 host=me\nx-one=1\nx-one=1\nx-one=2'],
  ['a table that shrinks', cat(hi, frame(1, 5, 1, cat([0x3f, 0x1a, 0x82, 0x86, 0x44], str('/heads'), lit('x-long', 'y'.repeat(60), 0x40), [0xbe]))), 'goaway 9'],
  ['Huffman', cat(hi, frame(1, 5, 1, cat([0x82, 0x86, 0x44], str('/heads'), [0x41], huff(Buffer.from('f1e3c2e5f23a6ba0ab90f4ff', 'hex'))))), '200 host=www.example.com'],
  ['cookies in crumbs', cat(hi, get(1, '/heads', ['cookie', 'a=1'], ['cookie', 'b=2'])), '200 host=a\ncookie=a=1; b=2'],
  ['asks before it sends', cat(hi, post(1, '/echo', ['expect', '100-continue']), frame(0, 1, 1, 'now')), '100'],
  ['goes away and still wants its answer', cat(hi, get(1, '/slow/1'), frame(7, 0, 0, cat(num(0, 4), num(0, 4)))), '200 slow 1'],
  ['gave up and asks again', cat(hi, get(1, '/slow/1'), frame(3, 0, 1, num(8, 4)), get(3)), '200 hi a'],
  ['no such page', cat(hi, get(1, '/nowhere')), '404'],
  ['CONNECT', cat(hi, frame(1, 5, 1, list([':method', 'CONNECT'], [':authority', 'a:1']))), 'reset 1'],

  ['broken greeting', cat('PRI * HTTP/2.0\r\n\r\nXX\r\n\r\n', SET, get(1)), 'closed'],
  ['no settings first', cat(PRE, get(1)), 'goaway 1'],
  ['settings on a stream', cat(PRE, frame(4, 0, 1)), 'goaway 1'],
  ['settings of a wrong size', cat(PRE, frame(4, 0, 0, 'abcde')), 'goaway 6'],
  ['agreeing with a body', cat(PRE, SET, frame(4, 1, 0, setting(1, 1))), 'goaway 6'],
  ['a window too big', cat(PRE, frame(4, 0, 0, setting(4, 0x80000000))), 'goaway 3'],
  ['frames too small', cat(PRE, frame(4, 0, 0, setting(5, 100))), 'goaway 1'],
  ['push neither on nor off', cat(PRE, frame(4, 0, 0, setting(2, 2))), 'goaway 1'],
  ['data for everybody', cat(hi, frame(0, 1, 0, 'x')), 'goaway 1'],
  ['data for nobody', cat(hi, frame(0, 1, 5, 'x')), 'goaway 1'],
  ['data after the end', cat(hi, get(1, '/slow/1'), frame(0, 1, 1, 'x')), 'reset 5'],
  ['headers for everybody', cat(hi, frame(1, 5, 0, ask('/'))), 'goaway 1'],
  ['our side of the numbers', cat(hi, get(2)), 'goaway 1'],
  ['a frame too long', cat(hi, post(1, '/echo'), frame(0, 1, 1, 'x'.repeat(16385))), 'goaway 6'],
  ['a pad longer than the frame', cat(hi, post(1, '/echo'), frame(0, 9, 1, cat([9], 'body'))), 'goaway 1'],
  ['a pad longer than the headers', cat(hi, frame(1, 13, 1, cat([250], ask('/')))), 'goaway 1'],
  ['a pad without room', cat(hi, frame(1, 13, 1, '')), 'goaway 6'],
  ['a short ping', cat(hi, frame(6, 0, 0, '1234567')), 'goaway 6'],
  ['a ping on a stream', cat(hi, frame(6, 0, 1, '12345678')), 'goaway 1'],
  ['no more credit', cat(hi, frame(8, 0, 0, num(0, 4))), 'goaway 1'],
  ['no more credit for a stream', cat(hi, post(1, '/echo'), frame(8, 0, 1, num(0, 4))), 'reset 1'],
  ['too much credit', cat(hi, frame(8, 0, 0, num(0x7fffffff, 4))), 'goaway 3'],
  ['too much credit for a stream', cat(hi, post(1, '/echo'), frame(8, 0, 1, num(0x7fffffff, 4))), 'reset 3'],
  ['too much credit by a setting', cat(hi, post(1, '/echo'), frame(8, 0, 1, num(0x7fff0000, 4)), frame(4, 0, 0, setting(4, 0x7fffffff))), 'goaway 3'],
  ['credit of a wrong size', cat(hi, frame(8, 0, 0, '123')), 'goaway 6'],
  ['credit for nobody', cat(hi, frame(8, 0, 7, num(1, 4))), 'goaway 1'],
  ['gives up what never was', cat(hi, frame(3, 0, 7, num(8, 4))), 'goaway 1'],
  ['gives up everything', cat(hi, frame(3, 0, 0, num(8, 4))), 'goaway 1'],
  ['gives up in a wrong size', cat(hi, frame(3, 0, 1, '123')), 'goaway 6'],
  ['a visitor that pushes', cat(hi, frame(5, 4, 1, cat(num(2, 4), ask('/')))), 'goaway 1'],
  ['goes away on a stream', cat(hi, frame(7, 0, 1, num(0, 6))), 'goaway 1'],
  ['goes away too shortly', cat(hi, frame(7, 0, 0, '1234')), 'goaway 6'],
  ['more headers without a start', cat(hi, frame(9, 4, 1, ask('/'))), 'goaway 1'],
  ['something between headers', cat(hi, frame(1, 1, 1, ask('/')), frame(6, 0, 0, '12345678')), 'goaway 1'],
  ['more headers of another stream', cat(hi, frame(1, 1, 1, ask('/')), frame(9, 4, 3)), 'goaway 1'],

  ['place 0 of the table', cat(hi, frame(1, 5, 1, [0x80])), 'goaway 9'],
  ['a place that is not there', cat(hi, frame(1, 5, 1, [0xbe])), 'goaway 9'],
  ['a text longer than the headers', cat(hi, frame(1, 5, 1, cat([0, 100], 'abc'))), 'goaway 9'],
  ['a number without end', cat(hi, frame(1, 5, 1, [0xff, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 1])), 'goaway 9'],
  ['a number cut off', cat(hi, frame(1, 5, 1, [0xff, 255])), 'goaway 9'],
  ['a table too big', cat(hi, frame(1, 5, 1, cat([0x3f, 0xe2, 0x1f], ask('/hi/a')))), 'goaway 9'],
  ['a table size after a header', cat(hi, frame(1, 5, 1, cat(ask('/hi/a'), [0x20]))), 'goaway 9'],
  ['the end sign in Huffman', cat(hi, frame(1, 5, 1, cat([0x82, 0x86, 0x44], huff([255, 255, 255, 255])))), 'goaway 9'],
  ['Huffman filled with zeros', cat(hi, frame(1, 5, 1, cat([0x82, 0x86, 0x44], huff([0x18 << 0])))), 'goaway 9'],
  ['Huffman filled with too much', cat(hi, frame(1, 5, 1, cat([0x82, 0x86, 0x44], huff([0x61, 0xff, 0xff])))), 'goaway 9'],

  ['big letters', cat(hi, get(1, '/', ['X-Big', '1'])), 'reset 1'],
  ['an empty name', cat(hi, get(1, '/', ['', '1'])), 'reset 1'],
  ['a new line in a value', cat(hi, get(1, '/', ['x', 'a\r\nb: c'])), 'reset 1'],
  ['a zero in a value', cat(hi, get(1, '/', ['x', 'a\0'])), 'reset 1'],
  ['a colon in a name', cat(hi, get(1, '/', ['x:y', 'a'])), 'reset 1'],
  ['a new line in the path', cat(hi, get(1, '/a\r\nb')), 'reset 1'],
  ['a space in the path', cat(hi, get(1, '/a b')), 'reset 1'],
  ['no path', cat(hi, frame(1, 5, 1, list([':method', 'GET'], [':scheme', 'http']))), 'reset 1'],
  ['an empty path', cat(hi, get(1, '')), 'reset 1'],
  ['two methods', cat(hi, frame(1, 5, 1, cat(list([':method', 'GET']), ask('/')))), 'reset 1'],
  ['an unknown :name', cat(hi, frame(1, 5, 1, cat(list([':what', 'x']), ask('/')))), 'reset 1'],
  ['the status of an answer', cat(hi, frame(1, 5, 1, cat(list([':status', '200']), ask('/')))), 'reset 1'],
  ['a :name after the others', cat(hi, frame(1, 5, 1, cat(list(['x', 'y']), ask('/')))), 'reset 1'],
  ['Connection', cat(hi, get(1, '/', ['connection', 'close'])), 'reset 1'],
  ['Transfer-Encoding', cat(hi, post(1, '/echo', ['transfer-encoding', 'chunked'])), 'reset 1'],
  ['te with something else', cat(hi, get(1, '/', ['te', 'gzip'])), 'reset 1'],
  ['less than it said', cat(hi, post(1, '/echo', ['content-length', '9']), frame(0, 1, 1, 'four')), 'reset 1'],
  ['more than it said', cat(hi, post(1, '/echo', ['content-length', '2']), frame(0, 0, 1, 'four')), 'reset 1'],
  ['nothing after all', cat(hi, frame(1, 5, 1, ask('/echo', 'POST', ['content-length', '2']))), 'reset 1'],
  ['two lengths', cat(hi, post(1, '/echo', ['content-length', '2'], ['content-length', '4'])), 'reset 1'],
  ['a length that is none', cat(hi, post(1, '/echo', ['content-length', '-2'])), 'reset 1'],
  ['headers that are no trailers', cat(hi, post(1, '/echo'), frame(1, 4, 1, list(['x', 'y']))), 'reset 1'],
  ['a :name in trailers', cat(hi, post(1, '/echo'), frame(1, 5, 1, list([':path', '/x']))), 'reset 1'],

  ['a body that is too long', cat(hi, post(1, '/len', ['content-length', '10000001'])), '413'],
  ['too many headers', cat(hi, get(1, '/', ...Array.from({ length: 200 }, (_, i) => ['x-' + i, 'y']))), '431'],
  ['headers without end', cat(hi, frame(1, 1, 1, ask('/')), flood(frame(9, 0, 1, Buffer.alloc(16000)), 40)), 'goaway 11'],
  ['empty pieces of headers without end', cat(hi, frame(1, 1, 1, ask('/')), flood(frame(9, 0, 1), 5000)), 'goaway 11'],
  ['a small block that unfolds to much', cat(hi, frame(1, 5, 1, cat(ask('/'), lit('x', 'z'.repeat(3900), 0x40), Buffer.alloc(12000, 0xbe)))), '431'],
  ['too many at once', cat(hi, ...Array.from({ length: 102 }, (_, i) => post(1 + 2 * i, '/echo'))), 'reset 7'],
  ['asks and gives up', cat(hi, flood((i) => cat(get(1 + 2 * i, '/slow/1'), frame(3, 0, 1 + 2 * i, num(8, 4))), 3000)), 'goaway 11'],
  ['pings without end', cat(hi, flood(frame(6, 0, 0, '12345678'), 5000)), 'goaway 11'],
  ['settings without end', cat(PRE, flood(SET, 5000)), 'goaway 11'],
  ['nothing without end', cat(hi, post(1, '/echo'), flood(frame(0, 0, 1), 5000)), 'goaway 11'],
  ['priorities without end', cat(hi, flood(frame(2, 0, 1, num(3, 5)), 5000)), 'goaway 11'],
  ['unknown frames without end', cat(hi, flood(frame(99, 0, 1), 5000)), 'goaway 11'],
];

/** Sends one of them and says what came back, in the words used above. */
export const visit = (port, [, bytes, want, how = {}]) => new Promise((ok) => {
  const s = net.connect(port, '127.0.0.1'), r = new Reader(); let head = 0, body = '', over = false; const seen = [];
  const end = (w) => { if (over) return; over = true; clearTimeout(late); s.destroy(); ok(w); };
  const late = setTimeout(() => end(`nothing after 10 s (${seen.join(', ')})`), 10000);
  const news = (w) => { seen.push(w); if (w.startsWith(want)) end(want); };
  s.on('connect', async () => { s.setNoDelay(true); if (how.slowly) for (const b of bytes) { s.write(Buffer.from([b])); await new Promise((n) => setTimeout(n, 1)); } else s.write(bytes); });
  s.on('data', (d) => {
    for (const f of r.add(d)) {
      if (f.kind === 7) news(`goaway ${f.body.readUInt32BE(4)}`);
      if (f.kind === 3) news(`reset ${f.body.readUInt32BE(0)}`);
      if (f.kind === 6) news(`ping ${f.body}`);
      if (f.kind === 1) { head = status(f.body); body = ''; news(`${head}`); }
      if (f.kind === 0) { body += f.body.toString('latin1'); news(`${head} ${body}`); if (how.cut && `${want}`.startsWith(`${head} ${body}`)) end(want); }
    }
  });
  s.on('error', () => {}); s.on('close', () => { news('closed'); end(`closed (${seen.join(', ')})`); });
});

// ── servers ──
const good = (id) => cat(frame(1, 4, id, list([':status', '200'], ['content-type', 'text/plain'])), frame(0, 1, id, 'good'));
const head = (id, ...h) => frame(1, 4, id, list(...h));
const OK = [':status', '200'];
/** [what it is, what it answers to stream `id`, what the client must say: the start of "ok …" or "no …"] */
export const SERVERS = [
  ['plain answer', good, 'ok 200 good'],
  ['answer in crumbs', (id) => cat(frame(1, 0, id, [0x88]), frame(9, 4, id), frame(0xee, 0, 0, 'x'), frame(0, 8, id, cat([1], 'go', 'p')), frame(0, 0, id), frame(0, 1, id, 'od')), 'ok 200 good'],
  ['wait first', (id) => cat(head(id, [':status', '103'], ['link', 'x']), head(id, [':status', '100']), good(id)), 'ok 200 good'],
  ['enough of the body', (id) => cat(good(id), frame(3, 0, id, num(0, 4))), 'ok 200 good'],
  ['credit for what is over', (id) => cat(good(id), frame(8, 0, id, num(5, 4))), 'ok 200 good'],
  ['trailers', (id) => cat(head(id, OK), frame(0, 0, id, 'good'), frame(1, 5, id, list(['x', 'y']))), 'ok 200 good'],
  ['says goodbye with its answer', (id) => cat(frame(7, 0, 0, cat(num(id, 4), num(0, 4))), good(id)), 'ok 200 good'],
  ['speaks HTTP/1.1', () => 'HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n', 'no ', { bare: true }],
  ['says nothing and leaves', () => null, 'no ', { bare: true }],
  ['leaves in the middle', (id) => cat(head(id, OK), frame(0, 0, id, 'go')), 'no ', { end: true }],
  ['gives up in the middle', (id) => cat(head(id, OK), frame(0, 0, id, 'go'), frame(3, 0, id, num(2, 4))), 'no the other side gave up'],
  ['goodbye before every answer', () => frame(7, 0, 0, cat(num(0, 4), num(0, 4))), 'no '],
  ['no settings', good, 'no ', { bare: true }],
  ['pushes', (id) => cat(frame(5, 4, id, cat(num(2, 4), ask('/'))), good(id)), 'no '],
  ['wants pushes', () => frame(4, 0, 0, setting(2, 1)), 'no '],
  ['answers what nobody asked', (id) => good(id + 2), 'no '],
  ['answers on its own number', () => good(2), 'no '],
  ['no status', (id) => cat(head(id, ['x', 'y']), frame(0, 1, id, 'evil')), 'no '],
  ['a status that is none', (id) => cat(head(id, [':status', '2x0']), frame(0, 1, id, 'evil')), 'no '],
  ['a status of four signs', (id) => cat(head(id, [':status', '2000']), frame(0, 1, id, 'evil')), 'no '],
  ['two statuses', (id) => cat(head(id, OK, OK), frame(0, 1, id, 'evil')), 'no '],
  ['101', (id) => cat(head(id, [':status', '101']), good(id)), 'no '],
  ['wait and nothing more', (id) => frame(1, 5, id, list([':status', '100'])), 'no '],
  ['body before headers', (id) => cat(frame(0, 0, id, 'evil'), good(id)), 'no '],
  ['less than it said', (id) => cat(head(id, OK, ['content-length', '9']), frame(0, 1, id, 'evil')), 'no '],
  ['more than it said', (id) => cat(head(id, OK, ['content-length', '2']), frame(0, 1, id, 'evil')), 'no '],
  ['nothing after all', (id) => frame(1, 5, id, list(OK, ['content-length', '2'])), 'no '],
  ['a new line in a value', (id) => cat(head(id, OK, ['x', 'a\r\nb: c']), frame(0, 1, id, 'evil')), 'no '],
  ['big letters', (id) => cat(head(id, OK, ['X', 'a']), frame(0, 1, id, 'evil')), 'no '],
  ['Transfer-Encoding', (id) => cat(head(id, OK, ['transfer-encoding', 'chunked']), frame(0, 1, id, 'evil')), 'no '],
  ['a place that is not there', (id) => frame(1, 4, id, [0xbe]), 'no '],
  ['headers without end', (id) => cat(frame(1, 0, id, list(OK)), flood(frame(9, 0, id, Buffer.alloc(16000)), 40)), 'no '],
  ['a small block that unfolds to much', (id) => frame(1, 4, id, cat(list(OK), lit('x', 'z'.repeat(3900), 0x40), Buffer.alloc(12000, 0xbe))), 'no '],
  ['waits without end', (id) => flood(head(id, [':status', '102']), 5000), 'no '],
  ['pings without end', () => flood(frame(6, 0, 0, '12345678'), 5000), 'no '],
  ['settings without end', () => flood(SET, 5000), 'no '],
  ['nothing without end', (id) => cat(head(id, OK), flood(frame(0, 0, id), 5000)), 'no '],
  ['too much credit', () => cat(frame(8, 0, 0, num(0x7fffffff, 4)), frame(8, 0, 0, num(0x7fffffff, 4))), 'no '],
  ['a frame too long', (id) => cat(head(id, OK), frame(0, 1, id, 'x'.repeat(16385))), 'no '],
];

/** Starts one; answers its port. What the client did wrong goes to `complain`. */
export const badServer = ([name, answer, , how = {}], complain) => new Promise((ok) => {
  const s = net.createServer((sock) => {
    const r = new Reader(); let greeted = false;
    sock.on('error', () => {});
    if (!how.bare) sock.write(SET);
    sock.on('data', (d) => {
      if (!greeted) {
        if (d.subarray(0, 24).toString('latin1') !== PRE) { complain(`${name}: its greeting is wrong`); return sock.destroy(); }
        greeted = true; d = d.subarray(24);
      }
      for (const f of r.add(d)) {
        if (r.frames.length === 1 && f.kind !== 4) complain(`${name}: its first frame is ${f.kind}`);
        if (f.kind === 1) { const b = answer(f.id); if (b === null) return sock.destroy(); sock.write(cat(b)); if (how.end) sock.end(); }
      }
    });
  });
  s.listen(0, '127.0.0.1', () => ok(s.address().port)); s.unref();
});
