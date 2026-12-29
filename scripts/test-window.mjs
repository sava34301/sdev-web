#!/usr/bin/env node
// Windows on a real connection (lang/stdlib/v2/window.sdev, screen.sdev).
//
// On Linux this is an X server as far as our programs can tell: it takes what they send apart,
// keeps the pixels, and plays keyboard and mouse. On Windows the real helper shows a window
// off the screen, which gets the messages Windows would send. What controls do is tested in
// scripts/extended/window.sdev; here it is about what goes to and fro.
//
//   wsl node scripts/test-window.mjs                      a native program and, through Node, `sdev run`'s host
//   wsl node scripts/test-window.mjs --with <sdev-vm>     also that virtual machine
//   node scripts/test-window.mjs                          on Windows
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process'; import { createServer } from 'node:net';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const PROGRAM = `#!sdev v2
use "lang/stdlib/v2/window.sdev"
record State
  name is text or ""
  count is number or 0
  full is truth or false
end
to draw with ui: Ui, s: State
  ui.pad(20, 20).gap(10).column()
    set s.name to ui.width(200).field("Name", s.name, "")
    if ui.main_button("Add")
      set s.count += 1
      ui.title(f"Added {s.count}")
      ui.copy("copied " + s.name)
    end
    ui.label(f"{s.count} {s.name}")
  ui.done()
  if ui.pressed("f11")
    set s.full to not s.full
    ui.fullscreen(s.full)
  end
  if ui.pressed("ctrl+s")
    open_window(window("Second", 80, 60, u => u.label("two")))
  end
end
set s to State()
run_window("Прозорец", 300, 200, s, draw)
say f"end {s.count} {s.name}"
`;
let passed = 0, failed = 0; const check = (what, ok, more = '') => { if (ok) passed++; else { failed++; console.log(`✗ ${what} ${more}`.slice(0, 600)); } };
const dir = mkdtempSync(join(tmpdir(), 'sdev-window-')), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) { check(what, true); return true; } await wait(10); } check(what, false, 'never happened'); return false; };

// ── an X server, as much of one as our programs use ─────────────────────
const NAMES = { 31: 'STRING', 35: 'WM_HINTS', 39: 'WM_NAME', 67: 'WM_CLASS' }, ROOT = 0x111, KEYS = { 38: ['a', 'A', 0x6c1, 0x6e1], 39: ['s', 'S', 0x6d3, 0x6f3], 10: ['1', '!', 0, 0], 11: ['2', '"', 0x6b0, 0], 22: [0xff08, 0, 0, 0], 23: [0xff09, 0xfe20, 0, 0], 36: [0xff0d, 0, 0, 0], 95: [0xffc8, 0, 0, 0], 50: [0xffe1, 0, 0, 0], 65: [' ', ' ', 0, 0], 26: ['e', 'E', 0x20ac, 0], 87: [0xff9c, '1', 0, 0] };
class Screen {
  constructor(cookie) { this.cookie = cookie; this.atoms = new Map(); this.windows = new Map(); this.log = []; this.bad = []; this.seq = 0; this.next = 200; }
  atom(name) { if (!this.atoms.has(name)) this.atoms.set(name, this.next++); return this.atoms.get(name); }
  nameOf(a) { return NAMES[a] ?? [...this.atoms].find(([, v]) => v === a)?.[0] ?? a; }
  take(sock) {
    this.sock = sock; let buf = Buffer.alloc(0), ready = false;
    sock.on('error', () => {});
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!ready) {
        if (buf.length < 12) return;
        const a = buf.readUInt16LE(6), b = buf.readUInt16LE(8), n = 12 + ((a + 3) & ~3) + ((b + 3) & ~3); if (buf.length < n) return;
        const key = buf.subarray(12 + ((a + 3) & ~3), 12 + ((a + 3) & ~3) + b).toString('latin1');
        if (buf[0] !== 0x6c || buf.readUInt16LE(2) !== 11) this.bad.push('greeting');
        buf = buf.subarray(n);
        if (this.cookie && key !== this.cookie) { const why = 'No key', m = Buffer.alloc(8 + 8); m[1] = why.length; m.writeUInt16LE(2, 6); m.write(why, 8); sock.write(m); return; }
        ready = true; sock.write(this.hello());
      }
      while (buf.length >= 4) { const n = buf.readUInt16LE(2) * 4; if (n === 0) { this.bad.push('length 0'); return; } if (buf.length < n) return; this.seq++; this.handle(buf.subarray(0, n)); buf = buf.subarray(n); }
    });
  }
  hello() {
    const vendor = 'test server.', formats = 2, m = Buffer.alloc(32 + vendor.length + formats * 8 + 40 + 8 + 24);
    m.writeUInt32LE(0x00400000, 4); m.writeUInt32LE(0x001fffff, 8); m.writeUInt16LE(vendor.length, 16); m.writeUInt16LE(16384, 18); m[20] = 1; m[21] = formats; m[22] = 0; m[24] = 32; m[25] = 32; m[26] = 8; m[27] = 255; m.write(vendor, 32);
    const s = 32 + vendor.length + formats * 8; m.writeUInt32LE(ROOT, s); m.writeUInt16LE(1920, s + 20); m.writeUInt16LE(1080, s + 22); m.writeUInt32LE(0x21, s + 32); m[s + 38] = 24; m[s + 39] = 1;
    const head = Buffer.alloc(8); head[0] = 1; head.writeUInt16LE(11, 2); head.writeUInt16LE(m.length / 4, 6); m.copyWithin(0, 0); return Buffer.concat([head, m]);
  }
  reply(b1, body, more = Buffer.alloc(0)) { const m = Buffer.alloc(32); m[0] = 1; m[1] = b1; m.writeUInt16LE(this.seq & 65535, 2); m.writeUInt32LE(Math.ceil(more.length / 4), 4); body?.(m); this.sock.write(Buffer.concat([m, more, Buffer.alloc((4 - (more.length % 4)) % 4)])); }
  handle(r) {
    const u32 = (i) => r.readUInt32LE(i), u16 = (i) => r.readUInt16LE(i);
    switch (r[0]) {
      case 1: { const w = { id: u32(4), w: u16(16), h: u16(18), px: null, props: {}, mapped: false }; w.px = Buffer.alloc(w.w * w.h * 4); this.windows.set(w.id, w); if (u32(24) !== 0x21 || r[1] !== 24 || u32(8) !== ROOT) this.bad.push('window'); break; }
      case 2: this.log.push(['pointer', u32(12)]); break;
      case 4: this.log.push(['destroy', u32(4)]); this.windows.delete(u32(4)); break;
      case 8: { const w = this.windows.get(u32(4)); w.mapped = true; this.sock.write(this.event(22, (m) => { m.writeUInt32LE(w.id, 4); m.writeUInt32LE(w.id, 8); m.writeUInt16LE(w.w, 20); m.writeUInt16LE(w.h, 22); })); this.expose(w); break; }
      case 16: { const name = r.toString('latin1', 8, 8 + u16(4)); this.reply(0, (m) => m.writeUInt32LE(this.atom(name), 8)); break; }
      case 18: { const w = this.windows.get(u32(4)), v = r.subarray(24, 24 + u32(20) * (r[16] / 8)); if (w) w.props[this.nameOf(u32(8))] = [this.nameOf(u32(12)), Buffer.from(v)]; else this.log.push(['given', u32(4), this.nameOf(u32(8)), this.nameOf(u32(12)), Buffer.from(v)]); break; }
      case 20: { const p = u32(8); if (u32(4) === ROOT && p === 23) { const t = Buffer.from('Xcursor.size:\t24\nXft.dpi:\t' + (this.dpi ?? 96) + '\n'); this.reply(8, (m) => { m.writeUInt32LE(31, 8); m.writeUInt32LE(t.length, 16); }, t); } else { const t = Buffer.from(this.clip ?? ''); this.reply(8, (m) => { m.writeUInt32LE(this.atom('UTF8_STRING'), 8); m.writeUInt32LE(t.length, 16); }, t); } break; }
      case 22: this.log.push(['owns', this.nameOf(u32(8))]); break;
      case 24: { const [w, sel, tgt, prop, time] = [4, 8, 12, 16, 20].map(u32); this.log.push(['asks', this.nameOf(sel), this.nameOf(tgt)]); this.sock.write(this.event(31, (m) => { m.writeUInt32LE(time, 4); m.writeUInt32LE(w, 8); m.writeUInt32LE(sel, 12); m.writeUInt32LE(tgt, 16); m.writeUInt32LE(this.clip === undefined ? 0 : prop, 20); })); break; }
      case 25: this.log.push(['sends', r[12], this.nameOf(u32(20)), r.length === 44 && r[12] === 33 ? [u32(24), this.nameOf(u32(28))] : u32(12 + 20)]); break;
      case 43: this.reply(0, null); break;
      case 45: case 55: case 94: break;
      case 72: { const w = this.windows.get(u32(4)), [iw, ih, x, y] = [12, 14, 16, 18].map(u16); if (r[1] !== 2 || r[21] !== 24 || r.length !== 24 + iw * ih * 4 || !w || x + iw > w.w || y + ih > w.h) { this.bad.push(`picture ${iw}x${ih} at ${x} ${y} of ${w?.w}x${w?.h}`); break; } for (let i = 0; i < ih; i++) r.copy(w.px, ((y + i) * w.w + x) * 4, 24 + i * iw * 4, 24 + (i + 1) * iw * 4); w.shown = (w.shown || 0) + iw * ih; break; }
      case 101: { const first = r[4], many = r[5], m = Buffer.alloc(many * 16); for (let k = 0; k < many; k++) (KEYS[first + k] ?? [0, 0, 0, 0]).forEach((s, i) => m.writeUInt32LE(typeof s === 'string' ? s.charCodeAt(0) : s, k * 16 + i * 4)); this.reply(4, null, m); break; }
      default: this.bad.push(`request ${r[0]}`);
    }
  }
  event(code, fill) { const m = Buffer.alloc(32); m[0] = code; m.writeUInt16LE(this.seq & 65535, 2); fill(m); return m; }
  expose(w) { this.sock.write(this.event(12, (m) => { m.writeUInt32LE(w.id, 4); m.writeUInt16LE(w.w, 12); m.writeUInt16LE(w.h, 14); })); }
  input(w, code, detail, x = 0, y = 0, state = 0) { this.sock.write(this.event(code, (m) => { m[1] = detail; m.writeUInt32LE(777, 4); m.writeUInt32LE(ROOT, 8); m.writeUInt32LE(w.id, 12); m.writeInt16LE(x, 24); m.writeInt16LE(y, 26); m.writeUInt16LE(state, 28); m[30] = 1; })); }
  key(w, k, state = 0) { this.input(w, 2, k, 0, 0, state); this.input(w, 3, k, 0, 0, state); }
  click(w, x, y) { this.input(w, 6, 0, x, y); this.input(w, 4, 1, x, y); this.input(w, 5, 1, x, y, 256); }
  resize(w, a, b) { const px = Buffer.alloc(a * b * 4); w.w = a; w.h = b; w.px = px; this.sock.write(this.event(22, (m) => { m.writeUInt32LE(w.id, 4); m.writeUInt32LE(w.id, 8); m.writeUInt16LE(a, 20); m.writeUInt16LE(b, 22); })); }
  close(w) { this.sock.write(this.event(33, (m) => { m[1] = 32; m.writeUInt32LE(w.id, 4); m.writeUInt32LE(this.atom('WM_PROTOCOLS'), 8); m.writeUInt32LE(this.atom('WM_DELETE_WINDOW'), 12); })); }
}
const prop = (w, n) => w.props[n]?.[1].toString('utf8'), at = (w, x, y) => w.px.readUInt32LE((y * w.w + x) * 4) & 0xffffff;

async function onLinux(name, command, args) {
  const cookie = 'sixteen bytes ok', screen = new Screen(cookie), number = '7', path = join(dir, 'screen'); rmSync(path, { force: true });
  const server = createServer((s) => screen.take(s)); await new Promise((r) => server.listen(path, r));
  const part = (t) => { const b = Buffer.from(t, 'latin1'), n = Buffer.alloc(2); n.writeUInt16BE(b.length); return Buffer.concat([n, b]); };
  writeFileSync(join(dir, 'auth'), Buffer.concat([Buffer.from([1, 0]), part('host'), part('5'), part('MIT-MAGIC-COOKIE-1'), part('the wrong one'), Buffer.from([1, 0]), part('host'), part(number), part('MIT-MAGIC-COOKIE-1'), part(cookie)]));
  let out = '', err = '', code; const child = spawn(command, args, { env: { ...process.env, DISPLAY: `${path}:${number}.0`, XAUTHORITY: join(dir, 'auth') } });
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; }); child.on('close', (c) => { code = c; });
  const ok = await until(`${name}: a window with something in it`, () => [...screen.windows.values()][0]?.shown > 0 || code !== undefined, 20000), w = [...screen.windows.values()][0];
  if (!ok || !w) { check(`${name}: starts`, false, `${code} ${out} ${err}`); server.close(); child.kill(); return null; }
  check(`${name}: its title`, prop(w, '_NET_WM_NAME') === 'Прозорец' && w.w === 300 && w.h === 200 && w.mapped); check(`${name}: can be closed`, w.props.WM_PROTOCOLS?.[1].readUInt32LE(0) === screen.atom('WM_DELETE_WINDOW'));
  await wait(150); const first = Buffer.from(w.px); check(`${name}: the button is blue`, at(w, 25, 75) === 0x2563eb, at(w, 25, 75).toString(16));
  screen.click(w, 40, 70); await until(`${name}: a new title`, () => prop(w, '_NET_WM_NAME') === 'Added 1'); check(`${name}: owns the clipboard`, screen.log.some((l) => l[0] === 'owns' && l[1] === 'CLIPBOARD')); check(`${name}: a hand over the button`, screen.log.some((l) => l[0] === 'pointer'));
  // letters: plain, with shift, caps lock, in the second alphabet, with alt gr's group, from the number keys
  screen.click(w, 60, 35); for (const [k, st] of [[38, 0], [38, 1], [38, 2], [10, 1], [38, 0x2000], [39, 0x2001], [11, 0x2000], [38, 0x2002], [87, 16], [65, 0]]) screen.key(w, k, st);
  screen.click(w, 40, 70); await until(`${name}: what was typed`, () => prop(w, '_NET_WM_NAME') === 'Added 2');
  // somebody asks for the clipboard
  const asks = (target) => screen.sock.write(screen.event(30, (m) => { m.writeUInt32LE(5, 4); m.writeUInt32LE(w.id, 8); m.writeUInt32LE(0x999, 12); m.writeUInt32LE(screen.atom('CLIPBOARD'), 16); m.writeUInt32LE(screen.atom(target), 20); m.writeUInt32LE(screen.atom('PLACE'), 24); }));
  asks('UTF8_STRING'); asks('TARGETS'); asks('image/png'); await until(`${name}: answers all three`, () => screen.log.filter((l) => l[0] === 'sends').length >= 3);
  const given = screen.log.filter((l) => l[0] === 'given'); check(`${name}: gives the text`, given[0]?.[4].toString() === 'copied aAA!аС№А1 ', given[0]?.[4].toString()); check(`${name}: says what it has`, given[1]?.[3] === 4 && given[1][4].length >= 8); check(`${name}: no picture`, given.length === 2 && screen.log.filter((l) => l[0] === 'sends')[2][3] === 0);
  // pasting
  screen.clip = 'от другаде'; screen.click(w, 60, 35); screen.key(w, 38, 4); screen.key(w, 50); await wait(50); screen.sock.write(screen.event(2, () => {}).fill(0)); // an error nobody asked for
  const v = 55; KEYS[v] = ['v', 'V', 0x6d7, 0]; screen.sock.write(screen.event(34, (m) => { m[4] = 1; m[5] = v; m[6] = 1; })); await wait(50); screen.key(w, v, 0x2004); await until(`${name}: asks for the clipboard`, () => screen.log.some((l) => l[0] === 'asks' && l[2] === 'UTF8_STRING')); await wait(150);
  // full screen, a second window, a new size
  screen.key(w, 95); await until(`${name}: full screen`, () => screen.log.some((l) => l[0] === 'sends' && l[2] === '_NET_WM_STATE' && l[3][0] === 1 && l[3][1] === '_NET_WM_STATE_FULLSCREEN'));
  screen.resize(w, 1200, 900); await until(`${name}: fills the new size`, () => at(w, 1199, 899) === 0xf5f7f8); check(`${name}: still draws`, at(w, 25, 75) === 0x2563eb);
  screen.key(w, 39, 4); await until(`${name}: a second window`, () => screen.windows.size === 2 && [...screen.windows.values()][1].shown > 0); const two = [...screen.windows.values()][1]; if (two) { check(`${name}: its own title`, prop(two, '_NET_WM_NAME') === 'Second'); screen.close(two); await until(`${name}: it goes alone`, () => screen.windows.size === 1); }
  screen.input(w, 6, 0, 500, 500); await wait(300); w.shown = 0; for (let i = 1; i < 20; i++) screen.input(w, 6, 0, 500 + i, 500); await wait(200); check(`${name}: only the caret is painted when nothing happens`, w.shown <= 9000, w.shown);
  screen.input(w, 6, 0, 40, 70); await wait(400); check(`${name}: only the button is painted`, w.shown > 0 && w.shown < 400000, w.shown);
  screen.close(w); await until(`${name}: ends`, () => code !== undefined); check(`${name}: what it says at the end`, code === 0 && out.trim() === 'end 2 от другаде', `${code} ${out} ${err}`); check(`${name}: nothing wrong was sent`, screen.bad.length === 0, screen.bad.join(', ')); server.close(); return first;
}

if (process.platform === 'linux') {
  const file = join(dir, 'p.sdev'); writeFileSync(file, PROGRAM); mkdirSync(join(dir, 'm'));
  const { generateAsm } = await import('../src/lang-bridge/native/codegen-x64.mjs'), { link } = await import('../src/lang-bridge/native/link.mjs'); link(generateAsm(PROGRAM, { readModule: read }), join(dir, 'p'), { tmpDir: join(dir, 'm'), target: 'x64' });
  const seen = [await onLinux('native', join(dir, 'p'), []), await onLinux('sdev run', process.execPath, [join(root, 'bin/sdev.mjs'), 'run', file])];
  const vm = process.argv[process.argv.indexOf('--with') + 1]; if (process.argv.includes('--with')) { const { prelink } = await import('../src/lang-bridge/prelink.mjs'); writeFileSync(file, prelink(PROGRAM, read)); seen.push(await onLinux('sdev-vm', vm, [file])); }
  check('the same pixels', seen.every((s) => s && s.equals(seen[0])));
  // what goes wrong is said
  const says = async (env) => { let err = ''; const c = spawn(join(dir, 'p'), [], { env }); c.stderr.on('data', (d) => { err += d; }); c.stdout.on('data', (d) => { err += d; }); await new Promise((r) => c.on('close', r)); return err; };
  check('no screen', /there is no screen here/.test(await says({}))); check('a screen that is not there', /no screen answers at DISPLAY=:69/.test(await says({ DISPLAY: ':69' })));
}

// ── the real helper on Windows ──────────────────────────────────────────
const DRIVER = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing, Accessibility -TypeDefinition @'
using System; using System.Drawing; using Accessibility; using System.Runtime.InteropServices; using System.Text;
public static class T {
  delegate bool F(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(F f, IntPtr p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, int f);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, int f);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  public static void Aware() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
  public static IntPtr Find(string start) { IntPtr r = IntPtr.Zero; EnumWindows((h, p) => { var s = new StringBuilder(200); GetWindowText(h, s, 200); if (s.ToString().StartsWith(start)) { r = h; return false; } return true; }, IntPtr.Zero); return r; }
  public static string Title(IntPtr h) { var s = new StringBuilder(200); GetWindowText(h, s, 200); return s.ToString(); }
  static IntPtr At(int x, int y) { return new IntPtr((y << 16) | (x & 0xffff)); }
  public static void Click(IntPtr h, int x, int y) { PostMessage(h, 0x200, IntPtr.Zero, At(x, y)); PostMessage(h, 0x201, new IntPtr(1), At(x, y)); PostMessage(h, 0x202, IntPtr.Zero, At(x, y)); }
  public static void Char(IntPtr h, int c) { PostMessage(h, 0x102, new IntPtr(c), new IntPtr(1)); }
  public static void Key(IntPtr h, int k) { PostMessage(h, 0x100, new IntPtr(k), new IntPtr(1)); PostMessage(h, 0x101, new IntPtr(k), new IntPtr(1)); }
  public static void Size(IntPtr h, int w, int hh) { SetWindowPos(h, IntPtr.Zero, 0, 0, w, hh, 0x16); }
  // as a reader for the blind sees it: names, roles (41 text, 42 field, 43 button), values
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr h, uint id, ref Guid g, [MarshalAs(UnmanagedType.Interface)] out object o);
  public static string Reader(IntPtr h, string press) { var g = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71"); object o; if (AccessibleObjectFromWindow(h, 0xFFFFFFFC, ref g, out o) != 0) return "nothing"; var a = (IAccessible)o; var s = ""; for (int i = 1; i <= a.accChildCount; i++) { var c = a.get_accChild(i) as IAccessible; if (c == null) continue; s += "[" + c.get_accName(0) + "|" + c.get_accRole(0) + "|" + c.get_accValue(0) + "] "; if (c.get_accName(0) == press) c.accDoDefaultAction(0); } return s; }
  public static void Close(IntPtr h) { PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); }
  public static string Shot(IntPtr h, int w, int hh, int x, int y) { using (var b = new Bitmap(w, hh)) { using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(h, dc, 1); g.ReleaseHdc(dc); } return b.GetPixel(x, y).ToArgb().ToString("x"); } }
}
'@
[T]::Aware()
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$h = [IntPtr]::Zero; for ($i = 0; $i -lt 200 -and $h -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 100; $h = [T]::Find((-join [char[]](0x41F,0x440,0x43E,0x437))) }
"found $($h -ne [IntPtr]::Zero)"; Start-Sleep -Milliseconds 700
$k = $env:SCALE / 100
"blue $([T]::Shot($h, 300 * $k, 200 * $k, 25 * $k, 75 * $k))"
"ours in front $([T]::GetForegroundWindow() -eq $h)"
[T]::Click($h, 60 * $k, 35 * $k); foreach ($c in 0x48, 0x69, 0x436, 0xD83D, 0xDE00) { [T]::Char($h, $c) }; [T]::Key($h, 8); [T]::Key($h, 0x24); [T]::Char($h, 0x31); Start-Sleep -Milliseconds 400
$null = [T]::Reader($h, ''); Start-Sleep -Milliseconds 700; [T]::Reader($h, 'Add')
Start-Sleep -Milliseconds 500; "title $([T]::Title($h))"
[T]::Size($h, 900, 700); Start-Sleep -Milliseconds 700; "larger $([T]::Shot($h, 800, 600, 790, 590))"
[T]::Close($h)
`;
if (process.platform === 'win32') {
  const program = PROGRAM.replace(/^ +ui\.copy.*\n/m, ''); // the clipboard belongs to whoever sits here
  const file = join(dir, 'p.sdev'); writeFileSync(file, program); writeFileSync(join(dir, 'd.ps1'), '\ufeff' + DRIVER);
  let out = '', err = '', code; const child = spawn(process.execPath, [join(root, 'bin/sdev.mjs'), 'run', file], { env: { ...process.env, SDEV_WINDOW_HIDDEN: '1' } });
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; }); child.on('close', (c) => { code = c; });
  const scale = await new Promise((r) => { let t = ''; const c = spawn('powershell.exe', ['-NoProfile', '-Command', "Add-Type -Name D -Namespace S -MemberDefinition '[DllImport(\"user32.dll\")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c); [DllImport(\"user32.dll\")] public static extern uint GetDpiForSystem();'; [void][S.D]::SetThreadDpiAwarenessContext([IntPtr]-4); [S.D]::GetDpiForSystem()"]); c.stdout.on('data', (d) => { t += d; }); c.on('close', () => r(Math.floor((Number(t) || 96) * 100 / 96))); });
  let seen = ''; await new Promise((r) => { const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(dir, 'd.ps1')], { env: { ...process.env, SCALE: String(scale) } }); c.stdout.setEncoding('utf8'); c.stdout.on('data', (d) => { seen += d; }); c.stderr.on('data', (d) => { seen += d; }); c.on('close', r); });
  const has = (what, re) => check(what, re.test(seen), seen);
has('a window', /found True/); has('its picture', /blue ff(?:2563eb|4f83ff)/); has('does not take the keyboard', /ours in front False/); has('a reader sees the field', /\[Name\|42\|1Hiж\]/); has('a reader sees the button', /\[Add\|43\|\]/); has('a reader sees the text', /\[[01] 1Hiж\|41\|\]/); has('a reader presses it', /title Added 1/); has('a new size is filled', /larger ff(?:f5f7f8|15171c)/);
  await until('it ends', () => code !== undefined, 10000); check('what it says at the end', code === 0 && out.trim() === 'end 1 1Hiж', `${code} ${out} ${err}`); if (code === undefined) child.kill();
}
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`windows: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
