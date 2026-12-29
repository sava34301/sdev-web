// The network for sdev v2 programs that run on the seed VM.
//
// The VM is synchronous and sockets are not, so under Node a worker thread owns
// the sockets and the program's thread waits for each answer. In a web page there
// are no sockets; the browser makes whole requests instead.
//
// A program asks by reading "sdev:net:<letter><numbers…> <bytes>"; the letters and
// answers are listed in `lang/stdlib/v2/extended.sdev` ("the network"), and
// `native/sdev-vm.c` answers the same way.

import { WINDOW_HELPER } from './window-helper.mjs';

const PREFIX = 'sdev:net:';
const PREFIX_BYTES = new TextEncoder().encode(PREFIX);

/** the request inside a path the program reads, or null when it is an ordinary path */
export function netRequest(path) {
  if (path.length <= PREFIX_BYTES.length) return null;
  for (let i = 0; i < PREFIX_BYTES.length; i++) if (path[i] !== PREFIX_BYTES[i]) return null;
  return path.slice(PREFIX_BYTES.length);
}

/**
 * "m<connection> <address> <bytes>" sends straight from the program's memory (pictures for a
 * window); for everything below it is an ordinary "s" with the bytes in it.
 */
export function withMemory(request, mem) {
  if (request[0] !== 109) return request;
  const [link, address, size] = new TextDecoder().decode(request.subarray(1)).split(' ').map(Number);
  const head = new TextEncoder().encode(`s${link} 0 `), out = new Uint8Array(head.length + size);
  out.set(head);
  out.set(new Uint8Array(mem.buffer, address, size), head.length);
  return out;
}

// Runs in the worker, as text so that a bundled command-line tool needs no second file.
const WORKER = `
const { workerData } = require('node:worker_threads');
const net = require('node:net');
const tls = require('node:tls');
const { port, flag, helper } = workerData;
const signal = new Int32Array(flag);
const started = Date.now();
const all = new Map();
let next = 1;
const wanted = new Set();   // "r5": the program found nothing to read on 5
let waiting = null;
const NUMBERS = { ECONNREFUSED: 111, EHOSTUNREACH: 113, ENETUNREACH: 101, EADDRINUSE: 98, EADDRNOTAVAIL: 99, EACCES: 13, EPERM: 1, ECONNRESET: 104, EPIPE: 32, ECONNABORTED: 103, ETIMEDOUT: 110, EMFILE: 24, ENFILE: 23 };
const enc = (s) => Buffer.from(s, 'utf8');
function why(e, host) {
  const code = e.errors?.[0]?.code ?? e.code;
  if (NUMBERS[code]) return '!' + NUMBERS[code];
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '!there is no computer called ' + host;
  if (/CERT|SELF_SIGNED|VERIFY|ALTNAME/i.test(String(code))) return '!its certificate cannot be trusted (' + code + ')';
  if (/^ERR_SSL/.test(String(code)) && e.reason) return '!the secure connection failed (' + e.reason + ')';
  return '!' + (e.message || String(e)).trim().split('\\n')[0];
}
// The stream to the program that shows windows on Windows (window-helper.mjs).
function windows() {
  const child = require('node:child_process').spawn(helper.shell, helper.args, { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const program = enc(helper.program), size = Buffer.alloc(4);
  size.writeInt32LE(program.length);
  child.stdin.on('error', () => {});
  child.stdin.write(size);
  child.stdin.write(program);
  const both = require('node:stream').Duplex.from({ writable: child.stdin, readable: child.stdout });
  both.setNoDelay = () => {};
  child.on('error', (e) => both.destroy(e));
  return both;
}
function reply(x) {
  port.postMessage(typeof x === 'string' ? enc(x) : x);
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
}
function ready(key) {
  if (!wanted.has(key) || !waiting) return;
  const w = waiting;
  waiting = null;
  clearTimeout(w.timer);
  reply('=1');
}
const isReady = (key) => {
  const c = all.get(Number(key.slice(1)));
  if (!c) return true;
  if (key[0] === 'r') return c.chunks.length > 0 || c.ended || c.why !== '';
  if (key[0] === 'a') return c.visitors.length > 0 || c.why !== '';
  if (key[0] === 'o') return c.open || c.why !== '';
  return c.why !== '' || c.sock.writableLength < 262144;
};
function adopt(sock, host, open) {
  const id = next++;
  const c = { sock, chunks: [], size: 0, ended: false, open, why: '', visitors: [] };
  all.set(id, c);
  sock.setNoDelay(true);
  sock.on('data', (d) => { c.chunks.push(d); c.size += d.length; if (c.size > 1048576) sock.pause(); ready('r' + id); });
  sock.on('end', () => { c.ended = true; ready('r' + id); });
  sock.on('close', () => { c.ended = true; if (!c.open && !c.why) c.why = '!104'; ready('r' + id); ready('s' + id); ready('o' + id); });
  sock.on('drain', () => ready('s' + id));
  sock.on('error', (e) => { c.why = why(e, host); ready('r' + id); ready('s' + id); ready('o' + id); });
  return id;
}
const later = (key) => { if (isReady(key)) return false; wanted.add(key); reply(''); return true; };
function handle(req) {
  const letter = String.fromCharCode(req[0]);
  let at = 1;
  const number = () => { let s = ''; while (at < req.length && ((req[at] >= 48 && req[at] <= 57) || req[at] === 45)) s += String.fromCharCode(req[at++]); if (req[at] === 32) at++; return Number(s); };
  const a = number();
  const c = all.get(a);
  const rest = () => Buffer.from(req.buffer, req.byteOffset + at, req.length - at);
  switch (letter) {
    case 'g': { // the whole page at an address, for http_get
      const url = Buffer.from(req.buffer, req.byteOffset + 1, req.length - 1).toString('utf8');
      fetch(url).then((r) => r.arrayBuffer()).then((b) => reply(Buffer.concat([enc('+'), Buffer.from(b)])), (e) => reply(why(e.cause ?? e, url)));
      return;
    }
    case 'n': return reply(String(Date.now() - started));
    case 'c': {
      const secure = number();
      const host = rest().toString('utf8');
      if (host === 'window:' || host[0] === '/') {
        if (host[0] !== '/' && process.platform !== 'win32') return reply('!there is no screen here (DISPLAY is not set)');
        const sock = host[0] === '/' ? net.connect({ path: host }) : windows();
        const id = adopt(sock, host, host[0] !== '/');
        sock.on('connect', () => { all.get(id).open = true; ready('o' + id); });
        return reply('=' + id);
      }
      if (a < 1 || a > 65535) return reply('!there is no port ' + a);
      const opts = { host, port: a, ALPNProtocols: secure === 2 ? ['h2', 'http/1.1'] : undefined };
      const sock = secure ? tls.connect({ ...opts, servername: net.isIP(host) ? undefined : host }) : net.connect(opts);
      const id = adopt(sock, host, false);
      sock.on(secure ? 'secureConnect' : 'connect', () => { all.get(id) && (all.get(id).open = true); ready('o' + id); });
      return reply('=' + id);
    }
    case 'o': if (!c) return reply('!9'); wanted.delete('o' + a); if (later('o' + a)) return; return reply(c.open ? (c.sock.alpnProtocol === 'h2' ? '=2' : '=0') : c.why);
    case 'l': {
      number();
      const host = rest().toString('utf8');
      if (a < 0 || a > 65535) return reply('!there is no port ' + a);
      const id = next++;
      const l = { visitors: [], why: '', chunks: [], server: net.createServer({ pauseOnConnect: false }), ended: false };
      l.server.on('connection', (s) => { l.visitors.push(adopt(s, '', true)); ready('a' + id); });
      l.server.on('error', (e) => { l.why = why(e, host); if (!all.has(id)) reply(l.why); else ready('a' + id); });
      l.server.listen({ host, port: a, backlog: 128 }, () => { all.set(id, l); reply('=' + id); });
      return;
    }
    case 'p': return reply('=' + (c?.server?.address()?.port ?? 0));
    case 'a': if (!c) return reply('!9'); wanted.delete('a' + a); if (later('a' + a)) return; return reply(c.visitors.length ? '=' + c.visitors.shift() : c.why);
    case 'r': {
      const most = number();
      if (!c) return reply('!9');
      wanted.delete('r' + a);
      if (later('r' + a)) return;
      if (c.chunks.length) {
        let d = c.chunks.shift();
        if (d.length > most) { c.chunks.unshift(d.subarray(most)); d = d.subarray(0, most); }
        c.size -= d.length;
        if (c.size < 524288 && c.sock.isPaused()) c.sock.resume();
        return reply(Buffer.concat([enc('+'), d]));
      }
      return reply(c.why || '.');
    }
    case 's': {
      number();
      if (!c) return reply('!9');
      wanted.delete('s' + a);
      if (c.why) return reply(c.why);
      if (c.sock.destroyed || c.sock.writableEnded) return reply('!32');
      if (later('s' + a)) return;
      const d = Buffer.from(rest());
      c.sock.write(d);
      return reply('=' + d.length);
    }
    case 'h': // closed while others still wait for it: let them look again
      if (c) { c.ended = true; c.why = '!103'; c.server?.close(); c.sock?.end(); }
      return reply('');
    case 'x': {
      if (c) {
        all.delete(a);
        for (const k of ['r', 's', 'a', 'o']) wanted.delete(k + a);
        if (c.server) { c.server.close(); for (const v of c.visitors) all.get(v)?.sock.destroy(); }
        else if (!c.open) c.sock.destroy();
        else { c.sock.removeAllListeners('data'); c.sock.resume(); c.sock.end(); const t = setTimeout(() => c.sock.destroy(), 5000); c.sock.on('close', () => { clearTimeout(t); closing.delete(c.sock); done(); }); closing.add(c.sock); if (c.sock.destroyed) closing.delete(c.sock); }
      }
      return reply('');
    }
    case 'w': {
      const any = number();
      if (any && [...wanted].some(isReady)) return reply('=1');
      waiting = { timer: setTimeout(() => { waiting = null; reply(''); }, Math.max(0, a)) };
      if (!any) { const w = waiting; waiting = null; void w; }
      return;
    }
    case 'q': {
      for (const [id, x] of all) { all.delete(id); if (x.server) x.server.close(); else { x.sock.end(); if (!x.sock.destroyed) { closing.add(x.sock); x.sock.on('close', () => { closing.delete(x.sock); done(); }); } } }
      const t = setTimeout(() => { ending = false; reply(''); }, 1000);
      ending = () => { clearTimeout(t); ending = false; reply(''); };
      return done();
    }
    default: return reply('');
  }
}
// at the end of the program: what was written still has to go out
const closing = new Set();
let ending = false;
const done = () => { if (ending && [...closing].every((s) => s.destroyed || s.writableFinished)) ending(); };
port.on('message', (m) => { try { handle(m); } catch (e) { reply('!' + (e.message || e)); } });
`;

const get = (name) => globalThis.process?.getBuiltinModule?.(name) ?? null;
const EMPTY = new Uint8Array(0);

function nodeNet() {
  let link = null;
  const threads = get('node:worker_threads');
  if (!threads) return null;
  const ask = (req) => {
    if (!link) {
      const { port1, port2 } = new threads.MessageChannel();
      const flag = new SharedArrayBuffer(4);
      const worker = new threads.Worker(WORKER, { eval: true, workerData: { port: port2, flag, helper: { ...WINDOW_HELPER, shell: `${globalThis.process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` } }, transferList: [port2] });
      worker.unref();
      port1.unref?.();
      link = { port: port1, signal: new Int32Array(flag), worker };
    }
    Atomics.store(link.signal, 0, 0);
    link.port.postMessage(req);
    // The worker sets the flag first and wakes us second, so the wake-up for the last answer can
    // come while we already wait for this one. Going on then would shift every answer by one.
    while (Atomics.load(link.signal, 0) === 0) Atomics.wait(link.signal, 0, 0);
    return threads.receiveMessageOnPort(link.port)?.message ?? EMPTY;
  };
  return {
    ask,
    close() {
      if (!link) return;
      ask(new Uint8Array([113]));
      link.port.close();
      void link.worker.terminate();
      link = null;
    },
  };
}

/** what a web page may not set itself; the browser fills these in */
const BROWSER_SETS = /^(?:host|connection|content-length|accept-encoding|user-agent|transfer-encoding|origin|referer|cookie|keep-alive|te|upgrade|expect|date|via|sec-.*|proxy-.*)$/i;

/** METHOD, address and headers one per line, an empty line, the body → "+STATUS", headers, an empty line, the body */
function browserFetch(req) {
  const enc = new TextEncoder();
  let split = -1;
  for (let i = 0; i + 1 < req.length; i++) if (req[i] === 10 && req[i + 1] === 10) { split = i; break; }
  const [method, url, ...headers] = new TextDecoder().decode(req.subarray(0, split)).split('\n');
  const body = req.slice(split + 2);
  try {
    const x = new XMLHttpRequest();
    x.open(method, url, false);
    x.overrideMimeType('text/plain; charset=x-user-defined');
    for (const h of headers) {
      const at = h.indexOf(':');
      if (at > 0 && !BROWSER_SETS.test(h.slice(0, at))) x.setRequestHeader(h.slice(0, at), h.slice(at + 1).trim());
    }
    x.send(body.length ? body : null);
    if (x.status === 0) return enc.encode('!the browser could not reach it, or the site does not allow web pages to read it');
    const head = enc.encode(`+${x.status}\n${x.getAllResponseHeaders().trim().replace(/\r\n/g, '\n')}\n\n`);
    const out = new Uint8Array(head.length + x.responseText.length);
    out.set(head);
    for (let i = 0; i < x.responseText.length; i++) out[head.length + i] = x.responseText.charCodeAt(i) & 255;
    return out;
  } catch {
    return enc.encode('!the browser could not reach it, or the site does not allow web pages to read it');
  }
}

/** `ask(request bytes)` gives the answer's bytes; call `close()` when the program has ended */
export function createNet() {
  const enc = new TextEncoder();
  const isPage = typeof XMLHttpRequest !== 'undefined';
  let node = null;
  return {
    ask(req) {
      const letter = String.fromCharCode(req[0]);
      if (letter === 'k') return enc.encode(isPage ? 'b' : get('node:worker_threads') ? 'h' : '');
      if (isPage) return letter === 'f' ? browserFetch(req.subarray(1)) : EMPTY;
      node ??= nodeNet();
      return node ? node.ask(req) : EMPTY;
    },
    close() { node?.close(); node = null; },
  };
}
