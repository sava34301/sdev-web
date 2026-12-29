#!/usr/bin/env node
// Tests `in any order` (lang/stdlib/v2/orders.sdev) leave out orders that cannot make a
// difference. Whether they leave out too many is checked here: random parallel programs are run
// in really all orders, and in the chosen ones; every result, every dead end and every failure
// that exists must be found both times. Models that say `ends when …` and `eventually …` are
// checked against a second way of working it out.
//
//   node scripts/test-orders.mjs [seconds] [seed]
import { lowerExtended } from '../src/lang-bridge/extended/index.mjs'; import { compile } from '../src/lang-bridge/compile-self.mjs';
import { applyFmath, readSliceFromMemory, writeBlobToMemory } from '../src/lang-bridge/seed-vm.mjs'; import { readFileSync } from 'node:fs';
const seconds = Number(process.argv[2] ?? 45); let seed = Number(process.argv[3] ?? 1); const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }, one = (xs) => xs[rnd(xs.length)];
const module = await WebAssembly.compile(readFileSync(new URL('../public/wasm/sdev-seed.wasm', import.meta.url))), dec = new TextDecoder();
async function run({ bytecode, stringPool }) {
  let mem; const out = [], none = () => 0; const i = await WebAssembly.instantiate(module, { env: { host_say_i32: (x) => out.push(String(x)), host_say_str: (p, n) => out.push(dec.decode(readSliceFromMemory(mem, p, n))), host_say_f64: (x) => out.push(String(x)), host_fmath: applyFmath, host_read_file: () => writeBlobToMemory(mem, i.exports.alloc_str, new Uint8Array(0)), host_write_file: none, host_http_get: none } });
  mem = i.exports.memory; const u = new Uint8Array(mem.buffer); u.set(stringPool, 0); u.set(bytecode, i.exports.code_base()); i.exports.set_prog_len(bytecode.length); try { i.exports.run(); } catch (e) { out.push(`stopped: ${e.message}`); } return out;
}
// a few tasks, each with a few steps on two channels and two shared values
function program() {
  const tasks = 2 + rnd(2), steps = tasks === 2 ? 3 : 1, L = [`set c to channel of number${one(['', '', ' limit 1', ' limit 2'])}`, `set d to channel of number${one(['', '', ' limit 1'])}`, 'set s to shared(0)', 'set r to shared(1)'];
  if (rnd(3)) L.push('c.send(3)'); if (rnd(3)) L.push('d.send(4)'); if (!rnd(3)) L.push('c.close()'); if (!rnd(4)) L.push('d.close()');
  const small = (k) => one([() => `c.send(${k})`, () => `d.send(${k})`, () => `c.try_send(${k})`, () => 'add(s, c.receive() ?? 7)', () => 'add(r, d.receive() ?? 9)', () => 'add(s, c.try_receive() ?? 6)', () => `s.change(n => n * 3 + ${k})`, () => `s.set(s.get() + ${k})`, () => `s.set(${k})`, () => 'r.set(s.get())', () => 'c.close()', () => `wait ${rnd(3)}`, () => 's.change(n => n + d.waiting())'])();
  const step = (k) => one([...Array(6).fill(() => small(k)), () => `s.wait_for(n => n > ${rnd(3)})`,
    () => `wait for first\n x from c -> add(s, x)\n x from d -> add(r, x + 1)${one(['', '\n after 1 -> add(s, 5)', '\n else -> add(r, 4)', '\n closed -> add(r, 8)'])}\nend`,
    () => `wait for first\n x from c -> add(s, x)\n send ${k} to d -> add(r, 2)\n else -> add(r, 4)\nend`,
    () => `assert s.get() < ${5 + rnd(60)}`,
    () => `add(r, within ${rnd(3)}\n go(s, ${k})\nend ?? 3)`,
    () => `add(r, race\n go(s, ${k})\n go(r, ${k + 1})\nend)`,
    () => `together\nstart\n${small(k)}\nend\n${small(k + 7)}\nend`])();
  L.push(one(['attempt\ntogether', 'attempt\ntogether limit 1', 'attempt\ntogether']));
  for (let t = 1; t <= tasks; t++) { const named = rnd(3) === 0; L.push(named ? `set t${t} to start` : 'start'); for (let k = 0; k < 1 + rnd(steps); k++) L.push(step(t * 10 + k)); if (named) L.push(`return ${t}`); L.push('end'); if (named && rnd(2)) L.push(one([`t${t}.cancel()`, `add(r, t${t}.join())`, `if t${t}.done()\nadd(r, 2)\nend`])); if (rnd(6) === 0) L.push(small(5)); }
  L.push('end', 'rescue why', 'add(r, 1000)', 'if why is "every task is waiting for another one, so none of them can go on"', 'throw why', 'end', 'end', 'one_by_one(f"{s.get()} {r.get()} {c.waiting()} {d.waiting()}")');
  return `#!sdev v2\nto add with s: shared of number, n: number\n  s.change(v => v * 2 + n)\nend\nto go with s: shared of number, n: number returns number\n  add(s, n)\n  return n\nend\ntest "random" in any order\n${L.join('\n')}\nend\n`;
}
let last = ''; process.on('uncaughtException', (e) => { console.log(e.message, '\n' + last); process.exit(1); });
// ── models: random little graphs ────────────────────────────────────────
// State x is a number, T[x][a] where action a leads or -1, P where it happened, Q from where on it
// has to happen, E where it may end. The second way: the largest set of states in which every
// certain action can always still be done, or found impossible, without leaving the set.
function graph() {
  const n = 2 + rnd(6), acts = 1 + rnd(4), T = Array.from({ length: n }, () => Array.from({ length: acts }, () => (rnd(3) ? rnd(n) : -1)));
  return { n, acts, T, maybe: Array.from({ length: acts }, () => rnd(3) === 0), P: Array.from({ length: n }, () => rnd(3) === 0), Q: rnd(2) ? Array.from({ length: n }, () => rnd(3) === 0) : null, E: rnd(2) ? Array.from({ length: n }, () => rnd(2) === 0) : null };
}
function verdict({ n, acts, T, maybe, P, Q, E }) {
  const reach = (from, ok) => { const seen = new Set(from), q = [...from]; while (q.length) { const v = q.pop(); for (const t of T[v]) if (t >= 0 && !seen.has(t) && ok(t)) { seen.add(t); q.push(t); } } return seen; };
  const all = reach([0], () => true); if (E && [...all].some((v) => T[v].every((t) => t < 0) && !E[v])) return 'violated stuck';
  let Z = new Set([...all].filter((v) => !P[v]));
  for (let size = -1; size !== Z.size;) { size = Z.size; for (let a = 0; a < acts; a++) if (!maybe[a]) { const good = new Set([...Z].filter((u) => T[u][a] < 0 || Z.has(T[u][a]))); Z = new Set([...Z].filter((v) => [...reach([v], (t) => Z.has(t))].some((u) => good.has(u)))); } }
  const from = (Q ? [...all].filter((v) => Q[v]) : [0]).filter((v) => !P[v]); return [...reach(from, (t) => !P[t])].some((v) => Z.has(v)) ? 'violated wish' : 'proved ';
}
async function graphs(count) {
  let wrong = 0, bad = 0, ends = 0;
  for (let k = 0; k < count; k++) {
    const gs = Array.from({ length: 10 }, graph), among = (xs) => xs.map((yes, i) => (yes ? `s.x is ${i}` : '')).filter(Boolean).join(' or ') || 'false', L = ['#!sdev v2', 'record P deriving show, eq', 'x is number', 'end'];
    gs.forEach((g, m) => { L.push(`model M${m} with s`, 'start P(0)'); for (let a = 0; a < g.acts; a++) { L.push(`${g.maybe[a] ? 'maybe ' : ''}action a${a} if ${among(g.T.map((t) => t[a] >= 0))}`, 'set was to s.x', ...g.T.flatMap((t, i) => (t[a] >= 0 ? [`if was is ${i}`, `set s.x to ${t[a]}`, 'end'] : [])), 'end'); } if (g.E) L.push(`ends when ${among(g.E)}`); L.push(`eventually "wish" ${among(g.P)}${g.Q ? ` whenever ${among(g.Q)}` : ''}`, 'end', `set r${m} to explore(M${m})`, `say r${m}.verdict + " " + r${m}.rule`, `say r${m}.steps`); });
    const got = await run(await compile(lowerExtended(L.join('\n') + '\n').source));
    gs.forEach((g, m) => {
      const want = verdict(g), steps = (got[m * 2 + 1] ?? '').match(/\d+/g)?.map(Number) ?? []; let at = 0; for (const a of steps) at = at < 0 ? -1 : g.T[at][a];
      const fits = got[m * 2] === want && (want === 'proved ' || (at >= 0 && (want === 'violated wish' ? !g.P[at] : g.T[at].every((t) => t < 0) && !g.E[at]))); if (want === 'violated wish') bad++; if (want === 'violated stuck') ends++;
      if (!fits) { wrong++; console.log('✗ model', JSON.stringify(g), '\n  wanted', want, 'got', got[m * 2], got[m * 2 + 1]); }
    });
  }
  console.log(`models: ${count * 10} random ones, ${wrong} wrong; ${ends} get stuck, ${bad} do not always get there`); return wrong;
}
const wrongModels = await graphs(seconds > 20 ? 40 : 8);
const LIMIT = 900, LUCK = 150, why = new Map(); let only = false, whole = 0, programs = 0, skipped = 0, bad = 0, all = 0, chosen = 0, dead = 0, several = 0; const end = Date.now() + seconds * 1000;
while (Date.now() < end && bad < 3) {
  only = rnd(3) === 0;
  const source = program(); last = source; let got; try { got = await run(await compile(lowerExtended(source, { mode: 'test', calls: () => [`_fx_x_survey(ref _test_0, ${LIMIT}, 3)`, 'say "--"', `_fx_x_survey(ref _test_0, ${LUCK}, 4)`, ...(only ? [`_fx_x_survey(ref _test_0, ${LIMIT}, 2)`] : [])] }).source)); } catch (e) { if (e.extended || /^\[sdev v2\]/.test(e.message)) { why.set(e.message, (why.get(e.message) ?? 0) + 1); continue; } throw e; }
  const cut = got.indexOf('--'), [b, a] = [got.slice(0, cut), got.slice(cut + 1)]; if (cut < 0) { bad++; console.log('✗ stopped:', got.slice(-3).join(' | '), '\n' + source); continue; }
  if (b[0].endsWith(' 1')) { skipped++; continue; }
  // by chance, then really all of them
  const runs = a.flatMap((l, i) => (/^\d+ [01]$/.test(l) ? [i] : [])), full = runs[1] !== undefined && a[runs[1]].endsWith(' 0'), of = (xs) => [...new Set(xs.filter((l) => !/^\d+ [01]$/.test(l)))].sort();
  const seen = of(b), real = of(a); programs++; chosen += parseInt(b[0]); if (full) { whole++; all += parseInt(a[runs[1]]); } if (seen.some((l) => /^= ! every task/.test(l))) dead++; if (seen.length > 1) several++;
  const missing = real.filter((l) => !seen.includes(l)), invented = full ? seen.filter((l) => !real.includes(l)) : [];
  if (missing.length || invented.length) { bad++; console.log(`✗ not found: ${missing.join(' | ')}\n  not real: ${invented.join(' | ')}\n  found: ${seen.join(' | ')} (${b[0]})\n${source}`); }
}
console.log(`orders: ${programs} random programs, ${bad} wrong; ${chosen} orders chosen; ${whole} programs run in really all orders (${all}), the others in ${LUCK} by chance; ${dead} can get stuck, ${several} have several results (${skipped} with too many left out)`); if (why.size) console.log([...why].map(([m, n]) => `  not understood ${n}×: ${m}`).join('\n')); process.exit(bad || wrongModels || !programs ? 1 : 0);
