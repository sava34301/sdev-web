/** sdev.lock — build, pin, detect changes.   npm run test:lockfile */
import { bareAddress, buildLock, checkLock, formatLock, lockPins, parseLock, stableJson } from '../src/lang/dialect/lockfile';
import { presetList } from '../src/lang/dialect/presets';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n       got:      ${a}\n       expected: ${e}`); }
}

const lib = { address: '@ana/geo@1.2.0', version: '1.2.0', modules: { 'main.sdev': 'to area with r\n  return r * r * 3\nend\n', 'util.sdev': 'x' }, fetchedAt: 1 };
const dialect = presetList()[0].spec;

check('stable JSON ignores key order', stableJson({ b: 1, a: { d: 2, c: 3 } }), stableJson({ a: { c: 3, d: 2 }, b: 1 }));
check('bare address', [bareAddress('@ana/geo@1.2.0'), bareAddress('@ana/geo')], ['@ana/geo', '@ana/geo']);

const lock = await buildLock([lib, { ...lib, fetchedAt: 2 }], dialect);
check('one entry per library', lock.libraries.length, 1);
check('entry address + version', [lock.libraries[0].address, lock.libraries[0].version], ['@ana/geo', '1.2.0']);
check('sha256 hash', /^sha256-[0-9a-f]{64}$/.test(lock.libraries[0].hash), true);
check('dialect locked', lock.dialect?.slug, dialect.meta.slug);
check('round-trips through text', parseLock(formatLock(lock)), lock);
check('pins unversioned references', lockPins(lock), { '@ana/geo': '1.2.0' });

check('same content → no problems', await checkLock(lock, [{ ...lib, fetchedAt: 99 }], dialect), []);
check('module order does not matter', await checkLock(lock, [{ ...lib, modules: { 'util.sdev': 'x', 'main.sdev': lib.modules['main.sdev'] } }], dialect), []);
check('changed content detected', (await checkLock(lock, [{ ...lib, modules: { ...lib.modules, 'util.sdev': 'y' } }], dialect)).map((p) => p.kind), ['changed']);
check('other version detected', (await checkLock(lock, [{ ...lib, version: '1.3.0' }], dialect)).map((p) => p.kind), ['version']);
check('unlocked library detected', (await checkLock(lock, [lib, { ...lib, address: '@bo/x', version: '1.0.0' }], dialect)).map((p) => p.kind), ['missing-from-lock']);
check('changed dialect detected', (await checkLock(lock, [lib], { ...dialect, synonyms: { ...dialect.synonyms, zzz: 'say' } })).map((p) => p.kind), ['dialect']);

check('missing dialect detected', (await checkLock(lock, [lib], null)).map((p) => p.kind), ['dialect']);

let threw = false;
try { parseLock('{"format":"other"}'); } catch { threw = true; }
check('rejects non-lock JSON', threw, true);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
