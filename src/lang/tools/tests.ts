/**
 * Test blocks — `test "…"` in a v2 program.
 *
 *   test "a total never drops" given t
 *     set xs to t.list(10, 0, 50)
 *     assert total(xs) >= 0
 *   end
 *
 * `sdev run` leaves them out. Here the program is lowered with its tests as
 * functions, one runner line is added for each, and the marker lines they print
 * are read back. A test that takes the whole program down (out of memory, an
 * endless recursion) is reported, and the ones after it still run.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — plain JS modules
import { lowerExtended } from '@/lang-bridge/extended/index.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { defaultReadModule, linkTyped } from '@/lang-bridge/prelink.mjs';
import '@/lang/diagnostics/extended-messages';

interface TestInfo {
  index: number;
  title: string;
  line: number;
  tags: string[];
  skip: string | null;
  property: boolean;
  /** `in any order`: tried with the tasks taking turns in every order that matters */
  orders: boolean;
  trials: number | null;
  seed: number | null;
}

export interface TestResult {
  title: string;
  line: number;
  tags: string[];
  state: 'passed' | 'failed' | 'skipped';
  /** what went wrong, with the shrunk input for a property */
  message?: string;
  /** pass this to `--replay` to run exactly the failing input again */
  replay?: string;
  /** how many inputs a property tried */
  note?: string;
  reason?: string;
  /** passed before, and nothing it uses has changed since */
  cached?: boolean;
  output: string[];
}

export interface TestOptions {
  modules?: Record<string, string>;
  run: (code: string) => Promise<{ output: string[]; error?: string }>;
  cache?: { get: (key: string) => boolean; set: (key: string) => void };
  /** only tests whose title contains this */
  match?: string;
  tag?: string;
  skipTag?: string;
  /** only tests with these titles */
  only?: string[];
  seed?: number;
  trials?: number;
  replay?: string;
  listOnly?: boolean;
}

const MARK = /^@@sdev-test (\d+) (start|pass|fail) ?([\s\S]*)$/;
const unescape = (s: string) => s.replace(/\\(\\|n)/g, (_, c: string) => (c === 'n' ? '\n' : '\\'));

export const hasTestBlocks = (source: string): boolean => /^[ \t]*test[ \t]+(?:"|')/m.test(source);

/** 53-bit string hash (cyrb53) — good enough to tell versions of one test apart */
function hash(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** For each function of a canonical program its text; everything else is under ''. */
function functionTexts(code: string): Map<string, string> {
  const out = new Map<string, string>();
  let name = '';
  for (const line of code.split('\n')) {
    const m = /^to (\S+)/.exec(line);
    if (m) name = m[1];
    out.set(name, (out.get(name) ?? '') + line + '\n');
    // lowered top-level blocks all end at column one, so a nested `end` may fall
    // outside its function here; it then counts as shared text, which is safe
    if (/^set (?:_sv_|_fx_)/.test(line)) name = '';
  }
  return out;
}

/** a key that changes when anything the test can reach changes; null when it reads the outside world */
function cacheKey(code: string, test: TestInfo, seed: number, trials: number): string | null {
  const texts = functionTexts(code);
  const seen = new Set<string>(['']);
  const queue = [`_test_${test.index}`, ...(test.orders ? ['_fx_orders'] : [])];
  // methods of kinds and top-level values are shared by every test
  queue.push(...(texts.get('') ?? '').match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? []);
  let all = texts.get('') ?? '';
  while (queue.length) {
    const n = queue.pop()!;
    if (seen.has(n) || !texts.has(n)) continue;
    seen.add(n);
    const text = texts.get(n)!;
    all += text;
    queue.push(...(text.match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? []));
  }
  if (/\b(?:read_file|write_file|http_get|random)\(/.test(all)) return null;
  // titles are numbered by position: the number must not matter
  return hash(all.split(`_test_${test.index}`).join('_test') + `|${seed}|${trials}`);
}

export async function runTests(source: string, options: TestOptions): Promise<TestResult[]> {
  const { text, lines } = linkTyped(source, (p: string) => {
    const m = options.modules?.[p] ?? (defaultReadModule(p) || undefined); // shapes ask for a library themselves
    if (m === undefined) throw new Error(`cannot find the module "${p}"`);
    return m;
  }) as { text: string; lines: number[] };
  const seedOf = (t: TestInfo) => options.seed ?? t.seed ?? 1;
  const trialsOf = (t: TestInfo) => options.trials ?? t.trials ?? (t.orders ? 5000 : 100);
  const lower = (pick: (t: TestInfo) => boolean) => lowerExtended(text, {
    mode: 'test',
    lines,
    calls: (tests: TestInfo[]) => tests.filter(pick).map((t) => (t.orders
      ? `_fx_orders(${t.index}, ref _test_${t.index}, ${trialsOf(t)}, "${(options.replay ?? '').replace(/[^\d.]/g, '')}")`
      : t.property
      ? `_fx_property(${t.index}, ref _test_${t.index}, ${trialsOf(t)}, ${seedOf(t)}, "${(options.replay ?? '').replace(/[^\d.]/g, '')}")`
      : `_fx_test(${t.index}, ref _test_${t.index})`)),
  }) as { source: string; tests: TestInfo[] };

  // what decides the order of tasks counts too
  const plain = lower((t) => t.orders);
  const chosen = plain.tests.filter((t) =>
    (!options.match || t.title.toLowerCase().includes(options.match.toLowerCase()))
    && (!options.tag || t.tags.includes(options.tag))
    && (!options.skipTag || !t.tags.includes(options.skipTag))
    && (!options.only || options.only.includes(t.title)));
  const blank = (t: TestInfo): TestResult => ({ title: t.title, line: t.line, tags: t.tags, state: 'passed', output: [] });
  if (options.listOnly) return chosen.map(blank);
  if (options.replay && (chosen.length !== 1 || !(chosen[0].property || chosen[0].orders))) throw new Error('--replay needs one test with `given` or `in any order` — choose it with -k');

  const results = new Map<number, TestResult>();
  const keys = new Map<number, string>();
  for (const t of chosen) {
    if (t.skip !== null) { results.set(t.index, { ...blank(t), state: 'skipped', reason: t.skip }); continue; }
    const key = options.cache ? cacheKey(plain.source, t, seedOf(t), trialsOf(t)) : null;
    if (!key) continue;
    keys.set(t.index, key);
    if (options.cache!.get(key)) results.set(t.index, { ...blank(t), cached: true });
  }

  for (;;) {
    const left = chosen.filter((t) => !results.has(t.index));
    if (!left.length) break;
    const wanted = new Set(left.map((t) => t.index));
    const { output, error } = await options.run(lower((t) => wanted.has(t.index)).source);
    let open: TestResult | null = null;
    let openIndex = -1;
    let before: string[] = [];
    for (const line of output) {
      const m = MARK.exec(line);
      if (!m) { (open?.output ?? before).push(line); continue; }
      const t = chosen.find((x) => x.index === Number(m[1]))!;
      if (m[2] === 'start') { open = { ...blank(t), output: before }; before = []; openIndex = t.index; continue; }
      if (!open) continue;
      const said = unescape(m[3]);
      if (m[2] === 'pass') {
        if (said) open.note = said;
        const key = keys.get(openIndex);
        if (key) options.cache!.set(key);
      } else {
        open.state = 'failed';
        const at = said.lastIndexOf('\nreplay ');
        open.message = at < 0 ? said : said.slice(0, at);
        if (at >= 0) open.replay = said.slice(at + 8);
      }
      results.set(openIndex, open);
      open = null;
    }
    if (open) results.set(openIndex, { ...(open as TestResult), state: 'failed', message: error ?? 'the program stopped during this test' });
    else if (error !== undefined || chosen.filter((t) => !results.has(t.index)).length === left.length) {
      // nothing was running when it stopped: the program itself does not start
      throw new Error(error ?? 'the tests did not run');
    }
  }
  return chosen.map((t) => results.get(t.index)!);
}
