/**
 * `test "…"` blocks (`src/lang/tools/tests.ts`) and the CLI around them:
 * shrinking, replay, tags, results kept from the last run, and a test that
 * takes the program down. Run with: npm run test:extended-tests
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests, type TestOptions } from '../src/lang/tools/tests';
import { lintEditorFile } from '../src/components/ide/lintSdev';
import { runWasm } from '../src/lang-bridge/wasm-runtime';

const seed = readFileSync('public/wasm/sdev-seed.wasm');
globalThis.fetch = (async () => new Response(seed)) as typeof fetch; // the page's own copy of the VM

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}\n  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); }
};
const run: TestOptions['run'] = async (code) => {
  const r = await runWasm(code, {});
  return { output: r.output, error: r.success ? undefined : r.error ?? 'stopped' };
};

const source = `#!sdev v2
to total with xs: list of number returns number
  set t to 0
  for x in xs
    set t to t + x
  end
  return t
end
say "the program itself"
test "adds" tagged quick
  assert total([1, 2]) is 3
end
test "is wrong"
  say "a clue"
  assert total([1, 2]) is 4
end
test "stays small" given t
  set xs to t.list(10, 0, 50)
  assert total(xs) < 40
end
test "never drops" given t
  assert total(t.list(10, 0, 50)) >= 0
end
test "not yet" skip "later"
  assert 1 is 2
end
test "runs away" tagged slow
  set forever to "a long piece of text to fill the memory"
  while true
    set forever to forever + forever
  end
end
test "after the crash"
  assert total([]) is 0
end
`;
const kept = new Set<string>();
const cache = { get: (k: string) => kept.has(k), set: (k: string) => { kept.add(k); } };
const results = await runTests(source, { run, cache });
const by = (title: string) => results.find((r) => r.title === title)!;
check('every test is reported', results.length === 7, results.map((r) => r.title));
check('a passing test', by('adds').state === 'passed' && by('adds').tags.join() === 'quick', by('adds'));
check('what was compared', by('is wrong').message === 'line 15: total([1, 2]) is 4 — got 3 and 4', by('is wrong').message);
check('its output is kept', by('is wrong').output.join() === 'a clue', by('is wrong').output);
const small = by('stays small');
check('a property fails', small.state === 'failed' && Boolean(small.replay), small);
check('the input is made small', /\[40\]|= 40\b|40/.test(small.message ?? ''), small.message);
check('a property that holds', by('never drops').state === 'passed' && /100/.test(by('never drops').note ?? ''), by('never drops'));
check('a skipped test', by('not yet').state === 'skipped' && by('not yet').reason === 'later', by('not yet'));
check('a test that ran out of memory', by('runs away').state === 'failed', by('runs away'));
check('the test after it still runs', by('after the crash').state === 'passed', by('after the crash'));
check('the program itself does not run', !results.some((r) => r.output.includes('the program itself')));

const again = await runTests(source, { run, cache, skipTag: 'slow' });
check('unchanged tests are not run again', again.filter((r) => r.cached).map((r) => r.title).join() === 'adds,never drops,after the crash', again.filter((r) => r.cached).map((r) => r.title));
check('--skip-tag', !again.some((r) => r.title === 'runs away'));
const edited = await runTests(source.replace('set t to t + x', 'set t to t + x + 0'), { run, cache, tag: 'quick' });
check('a change to what it calls runs it again', edited.length === 1 && !edited[0].cached, edited);
const replayed = await runTests(source, { run, match: 'stays small', replay: small.replay });
check('--replay gives the same failure', replayed[0].message === small.message, [replayed[0].message, small.message]);
check('the same seed gives the same result', (await runTests(source, { run, match: 'stays small' }))[0].replay === small.replay);

// `in any order`: every order in which tasks can take turns, as far as it makes a difference.
const parallel = `#!sdev v2
to pass_on with from: channel of number, to_: channel of number
  set v to from.receive() ?? 0
  to_.send(v)
end
to dine with left: channel of number, right: channel of number
  set a to left.receive() ?? 0
  set b to right.receive() ?? 0
  left.send(a)
  right.send(b)
end
to fork returns channel of number
  set f to channel of number
  f.send(1)
  return f
end
test "round table" in any order
  set forks to [fork(), fork(), fork()]
  together
    start dine(forks[0], forks[1])
    start dine(forks[1], forks[2])
    start dine(forks[2], forks[0])
  end
end
test "lowest first" in any order
  set forks to [fork(), fork(), fork()]
  together
    start dine(forks[0], forks[1])
    start dine(forks[1], forks[2])
    start dine(forks[0], forks[2])
  end
end
test "get and set" in any order
  set hits to shared(0)
  together
    start hits.set(hits.get() + 1)
    start hits.set(hits.get() + 1)
  end
  one_by_one(hits.get())
end
test "change" in any order
  set hits to shared(0)
  together
    start hits.change(n => n + 1)
    start hits.change(n => n + 1)
  end
  one_by_one(hits.get())
end
test "two that belong together" in any order
  set a to shared(0)
  set b to shared(0)
  together
    start
      a.set(1)
      b.set(1)
    end
    start
      a.set(2)
      b.set(2)
    end
  end
  one_by_one(a.get())
  one_by_one(b.get())
end
test "three senders" in any order
  set c to channel of number
  together
    for each i in 1..3
      start c.send(i)
    end
  end
  assert c.waiting() is 3
end
test "who comes first" in any order
  set c to channel of number
  together
    start c.send(1)
    start c.send(2)
  end
  assert c.receive() is Some(1)
end
test "apart" in any order
  set a to channel of number
  set b to channel of number
  together
    start
      a.send(1)
      a.send(2)
    end
    start
      b.send(1)
      b.send(2)
    end
  end
end
test "told to stop" in any order
  set s to shared(0)
  together
    set t to start
      wait 5
      s.set(1)
      return 1
    end
    t.cancel()
  end
  assert s.get() is 0
end
test "too many" in any order trials 10
  set c to channel of number
  together
    for each i in 1..4
      start
        c.send(i)
        c.send(i)
      end
    end
  end
end
test "asks for ever" in any order
  set going to shared(true)
  set n to shared(0)
  together
    start
      while going.get()
        n.change(x => x + 1)
      end
    end
    start going.set(false)
  end
end
test "an ordinary one next to them"
  set c to channel of number limit 1
  together
    start c.send(1)
    start c.send(2)
    say c.receive()
    say c.receive()
  end
end
`;
const orders = await runTests(parallel, { run, cache });
const order = (title: string) => orders.find((r) => r.title === title)!;
check('any order: tasks that wait for each other', order('round table').state === 'failed' && /^every task is waiting[\s\S]*line 7: task 1 receives[\s\S]*and now:[\s\S]*line 8: task 3 \(started on line 22\) waits to receive, but the channel is empty/.test(order('round table').message ?? ''), order('round table'));
check('any order: with an order of its own nobody waits for ever', order('lowest first').state === 'passed' && order('lowest first').note === 'all 6 orders', order('lowest first'));
check('any order: a lost change', order('get and set').state === 'failed' && /^the result 1 only comes out when tasks get in each other's way — one by one it is 2\n/.test(order('get and set').message ?? ''), order('get and set'));
check('any order: change loses nothing', order('change').state === 'passed', order('change'));
check('any order: several values are one result', / only comes out when tasks get in each other's way — one by one it is (1 and 1 or 2 and 2|2 and 2 or 1 and 1)\n/.test(order('two that belong together').message ?? ''), order('two that belong together'));
check('any order: three senders have 3! orders', order('three senders').note === 'all 6 orders', order('three senders'));
check('any order: an assert that fails in one order', /^line 80: [\s\S]*got Some\(2\) and Some\(1\)\nin this order:/.test(order('who comes first').message ?? ''), order('who comes first'));
check('any order: what does not meet is tried once', order('apart').note === 'the only order', order('apart'));
check('any order: cancelling', order('told to stop').state === 'passed', order('told to stop'));
check('any order: too many orders are said to be', /^\d+ orders, there are more$/.test(order('too many').note ?? ''), order('too many'));
check('any order: a loop that keeps asking', /^this order still goes on after 2000 steps/.test(order('asks for ever').message ?? ''), order('asks for ever'));
check('any order: other tests run as ever', order('an ordinary one next to them').output.join() === 'Some(1),Some(2)', order('an ordinary one next to them'));
for (const title of ['round table', 'get and set', 'who comes first']) {
  const once = (await runTests(parallel, { run, match: title, replay: order(title).replay }))[0];
  check(`any order: --replay repeats "${title}"`, once.message === order(title).message, [once.message, order(title).message]);
}
check('any order: unchanged tests are not run again', (await runTests(parallel, { run, cache })).filter((r) => r.cached).length === 7);

// The editor finds the mistakes the compiler would, and leaves ordinary programs alone.
const live = await lintEditorFile('#!sdev v2\nrecord P\n  x is number\nend\nsay P(1).y\n', {});
check('editor: checker message', live.length === 1 && live[0].line === 5 && live[0].message === 'P has no field called y', live);
check('editor: tests are checked too', (await lintEditorFile('#!sdev v2\ntest "a"\n  assert missing(1)\nend\n', {}))[0]?.line === 3);
check('editor: this file is fine', (await lintEditorFile(source, {})).length === 0, await lintEditorFile(source, {}));

// `sdev test` and `sdev run … -- arguments`.
const dir = mkdtempSync(join(tmpdir(), 'sdev-tests-'));
const env = { ...process.env, SDEV_HOME: join(dir, 'home'), SDEV_LANG: '' };
const sdev = (...args: string[]) => spawnSync(process.execPath, [resolve('bin/sdev.mjs'), ...args], { cwd: dir, env, encoding: 'utf8' });
writeFileSync(join(dir, 't.sdev'), source.replace(/test "runs away"[\s\S]*?\nend\n/, ''));
const first = sdev('test', 't.sdev', '--json');
const json = JSON.parse(first.stdout || '{}') as { passed?: number; failed?: number; skipped?: number };
check('sdev test --json', json.passed === 3 && json.failed === 2 && json.skipped === 1, first.stdout + first.stderr);
const onlyFailed = sdev('test', 't.sdev', '--failed').stdout;
check('sdev test --failed', onlyFailed.includes('is wrong') && !onlyFailed.includes('adds'), onlyFailed);
check('sdev test --list', sdev('test', 't.sdev', '--list').stdout.includes('line 10: adds  [quick]'));
writeFileSync(join(dir, 'args.sdev'), '#!sdev v2\nrecord Options deriving cli, show\n  name is text or "nobody"\n  loud is truth or false\n  times is number or 1\nend\nsay from_args(Options)?\n');
const args = sdev('run', 'args.sdev', '--', '--name', 'Ana', '--loud', '--times=3');
check('arguments reach the program', args.stdout.trim() === 'Options(name: Ana, loud: true, times: 3)' || /Ana.*true.*3/.test(args.stdout), args.stdout + args.stderr);
writeFileSync(join(dir, 'bad.sdev'), '#!sdev v2\nrecord P\n  x is number\nend\nsay P(1).y\n');
check('mistakes name their line', sdev('run', 'bad.sdev', '--dialect', 'none').stderr.includes('error: line 5: P has no field called y'));
check('mistakes in German', sdev('run', 'bad.sdev', '--dialect', 'none', '--messages', 'de').stderr.includes('Zeile 5: P hat kein Feld namens y'));
check('sdev check finds it', sdev('check', 'bad.sdev').stderr.includes('line 5: P has no field called y'), sdev('check', 'bad.sdev').stderr);
check('sdev check passes a good file', sdev('check', 't.sdev').stdout.includes('OK'), sdev('check', 't.sdev').stderr);
check('sdev lint reads the new syntax', sdev('lint', 't.sdev').status === 0, sdev('lint', 't.sdev').stdout);
check('sdev fmt keeps v2 indentation', sdev('fmt', 't.sdev').stdout.includes('\n  for x in xs\n    set t to t + x\n'), sdev('fmt', 't.sdev').stdout.slice(0, 200));
rmSync(dir, { recursive: true, force: true });

console.log(`\nextended tests: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
