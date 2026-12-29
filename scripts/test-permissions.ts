/**
 * Permissions for shared programs: the `needs` header, the static check before
 * a run, and the runtime guard — in the browser engine, the executor and the CLI.
 *   npm run test:permissions
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkPermissions, permissionOf, readNeeds, refusalFor, scanUses } from '../src/lang/permissions';
import { execute, executeAsync } from '../src/lang/runtime/executor';
import { runSdev, runSdevAsync } from '../src/components/home/engine';
import { findApi } from '../src/lang/registry/api-registry';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n       got:      ${a}\n       expected: ${e}`); }
}

// ── the header ──
check('// header', readNeeds('// needs net, files\nspeak(1)').needs, ['files', 'net']);
check('# header', readNeeds('#!sdev v2\n# needs net\nsay 1').needs, ['net']);
check('header after !#ai and a comment', readNeeds('// my game\n!#ai\n// needs: ai\np(1)').needs, ['ai']);
check('header line number', readNeeds('#!sdev v2\n\n# needs files').line, 3);
check('no header after code', readNeeds('speak(1)\n// needs net').needs, []);
check('unknown words reported', readNeeds('// needs net, everything').unknown, ['everything']);
check('no header = nothing', readNeeds('speak(1)'), { needs: [], line: null, unknown: [] });

// ── what a program uses ──
const uses = (s: string) => scanUses(s).map((u) => `${u.permission}:${u.what}@${u.line}`);
check('calls found', uses('forge a be http_get("u")\nwrite_file("x", a)'), ['net:http_get@1', 'files:write_file@2']);
check('strings and comments ignored', uses('speak("http_get(1)")\n# read_file("x")\n// invoke(1)'), []);
check('methods and own names ignored', uses('obj.http_get(1)\nmy_http_get(2)'), []);
check('board block needs serial', uses('board "uno" {\n}'), ['serial:board "uno"@1']);
check('!#agent:online needs ai', uses('!#agent:online\nspeak(1)'), ['ai:!#agent:online@1']);
check('link reads a local file', uses('link "helpers.sdev"'), ['files:link "helpers.sdev"@1']);
check('v2 use of a local file needs files, stdlib/registry do not', uses('#!sdev v2\nuse "lang/stdlib/v2/list.sdev"\nuse "@ana/math@1.0.0"\nuse "secret-local.sdev"'), ['files:use "secret-local.sdev"@4']);
check('v2 HTTP and WebSocket libraries need net', uses('#!sdev v2\nuse "lang/stdlib/v2/http.sdev"\nuse "./lang/stdlib/v2/websocket.sdev"\nset c to _fx_net_open("x", 80, 0)'), ['net:use "lang/stdlib/v2/http.sdev"@2', 'net:use "./lang/stdlib/v2/websocket.sdev"@3', 'net:_fx_net_open@4']);
check('expanded host functions classified', [permissionOf('append_file'), permissionOf('file_exists'), permissionOf('crawl'), permissionOf('teacher_query')], ['files', 'files', 'net', 'ai']);
check('ffi needs native', uses('forge h be ffi_open("libc.so")'), ['native:ffi_open@1']);
check('registry classifies host functions', [findApi('http_get')?.needs, findApi('read_file')?.needs, findApi('speak')?.needs ?? null], ['net', 'files', null]);
check('py_ variants count', permissionOf('py_read_file'), 'files');
check('report ok when declared', checkPermissions('// needs net\nhttp_get("u")').ok, true);
check('report not ok when undeclared', checkPermissions('http_get("u")').missing.map((u) => u.permission), ['net']);
check('refusal names the header line', /\/\/ needs net/.test(refusalFor('http_get("u")', []) ?? ''), true);
check('v2 refusal suggests # header', /# needs files/.test(refusalFor('#!sdev v2\nset t to read_file("x")', []) ?? ''), true);

// ── executor (IDE / CLI v1) ──
const net = 'speak("start")\nforge p be http_get("https://example.com")\nspeak(p)';
const refused = execute(net, { agent: false, permissions: [] });
check('executor: refused before it runs (no output)', [refused.success, refused.output], [false, []]);
check('executor: says why', /use the network/.test(refused.error ?? ''), true);
const indirect = execute('forge g be http_get\nspeak("before")\nspeak(g("u"))', { agent: false, permissions: [] });
check('executor: runtime guard stops an indirect call', [indirect.success, indirect.output, /needs the "net" permission/.test(indirect.error ?? '')], [false, ['before'], true]);
const fileGuard = execute('forge f be write_file\nf("x.txt", "y")', { agent: false, permissions: ['net'] });
check('executor: other groups stay closed', /needs the "files" permission/.test(fileGuard.error ?? ''), true);
check('executor: sealed program runs', execute('speak(1 + 1)', { agent: false, permissions: [] }).output, ['2']);
const own = execute('forge g be http_get\nspeak("own")', { agent: false });
check('executor: own programs are not checked', [own.success, own.output], [true, ['own']]);
const asyncRefused = await executeAsync(net, { agent: false, permissions: [] });
check('executeAsync: refused before it runs', [asyncRefused.success, asyncRefused.output], [false, []]);

// ── browser engine (/g/<slug>, /explore) ──
const page = runSdev(net, { permissions: [] });
check('engine: shared program refused before it runs', [page.lines, /use the network/.test(page.error ?? '')], [[], true]);
const pageIndirect = runSdev('forge g be read_file\nspeak("a")\nspeak(g("x"))', { permissions: [] });
check('engine: runtime guard', [pageIndirect.lines, /needs the "files" permission/.test(pageIndirect.error ?? '')], [['a'], true]);
check('engine: declared + sealed run', runSdev('// needs net\nspeak("ok")', { permissions: ['net'] }).lines, ['ok']);
const pageAi = runSdev('!#ai\np("ai " + 1)', { permissions: [] });
check('engine: !#ai runs sealed', pageAi.lines, ['ai 1']);
const asyncPage = await runSdevAsync(net, { permissions: [] });
check('engine async: refused', asyncPage.lines, []);
check('engine: own code unchanged', runSdev('forge g be http_get\nspeak("mine")').lines, ['mine']);

// ── CLI ──
const root = resolve(import.meta.dirname ?? process.cwd(), '..');
execFileSync(process.execPath, [resolve(root, 'scripts/build-cli.mjs')], { stdio: 'ignore' });
const dir = mkdtempSync(join(tmpdir(), 'sdev-perm-'));
const cli = (file: string, body: string, ...args: string[]) => {
  writeFileSync(join(dir, file), body);
  const r = spawnSync(process.execPath, [resolve(root, 'bin/sdev.mjs'), 'run', ...args, file], { cwd: dir, encoding: 'utf8', env: { ...process.env, SDEV_NO_UPDATE_CHECK: '1' }, timeout: 120000 });
  return { status: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};
writeFileSync(join(dir, 'secret.txt'), 'secret');
const c1 = cli('net.sdev', net, '--shared');
check('cli: refused, exit 1, nothing printed', [c1.status, c1.out, /line 2: http_get needs "net"/.test(c1.err)], [1, '', true]);
const c2 = cli('ok.sdev', 'speak("sealed")', '--shared');
check('cli: sealed run', [c2.status, c2.out, /runs sealed/.test(c2.err)], [0, 'sealed', true]);
const c3 = cli('sneaky.sdev', 'forge g be read_file\nspeak(g("secret.txt"))', '--shared');
check('cli: runtime guard', [c3.status, c3.out, /needs the "files" permission/.test(c3.err)], [1, '', true]);
const c4 = cli('v2.sdev', '#!sdev v2\nset t to read_file("secret.txt")\nsay t', '--shared');
check('cli v2: refused before it runs', [c4.status, c4.out, /# needs files/.test(c4.err)], [1, '', true]);
const c5 = cli('v2ok.sdev', '#!sdev v2\n# needs files\nset t to read_file("secret.txt")\nsay t', '--shared');
check('cli v2: declared files can be read', [c5.status, c5.out], [0, 'secret']);
const c6 = cli('mine.sdev', '#!sdev v2\nset t to read_file("secret.txt")\nsay t');
check('cli: own file without --shared is unchanged', [c6.status, c6.out], [0, 'secret']);
const c7 = cli('link.sdev', 'link "secret.sdev"\nspeak(1)', '--shared');
check('cli: link of a local file needs files', [c7.status, /link "secret.sdev" needs "files"/.test(c7.err)], [1, true]);
// a registry name hides nothing: the connection itself is refused
const c8 = cli('net2.sdev', '#!sdev v2\nset r to read_file("sdev:net:c80 0 127.0.0.1")\nsay r', '--shared');
check('cli v2: raw network requests need files to be written down', [c8.status, c8.out], [1, '']);
const c9 = cli('net3.sdev', '#!sdev v2\n# needs files\nset r to read_file("sdev:net:c80 0 127.0.0.1")\nsay r', '--shared');
check('cli v2: the network itself is refused without net', [c9.status, c9.out, /the network\(\) needs the "net" permission/.test(c9.err)], [1, '', true]);
const c10 = cli('http.sdev', '#!sdev v2\n# needs net\nto shown with t: text returns text\n  return "[" + t + "]"\nend\nset server to _fx_net_listen("127.0.0.1", 0)\nset c to _fx_net_open("127.0.0.1", _fx_net_port(server), 0)\nsay shown(_fx_net_why(c))', '--shared');
check('cli v2: declared network works', [c10.status, c10.out], [0, '[]']);
rmSync(dir, { recursive: true, force: true });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
