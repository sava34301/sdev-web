/**
 * Errors in the reader's language and dialect (`src/lang/diagnostics/messages.ts`).
 * Run with: npm run test:messages
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  MESSAGE_IDS, MESSAGE_LANGS, messageTemplate, describeError, renderMessage, localizeError, chooseMessageLanguage, catalogMessage,
} from '../src/lang/diagnostics/messages';
import { EXTENDED_MESSAGES } from '../src/lang/diagnostics/extended-messages';
import { findPreset } from '../src/lang/dialect/presets';
import { lintEditorSource } from '../src/components/ide/lintSdev';
// @ts-expect-error plain JS module
import { compile as oracleCompile } from '../src/lang-bridge/oracle/compile.mjs';

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); }
};

// 1. Every message exists in every language, with the same placeholders.
const placeholders = (t: string) => [...t.matchAll(/\{[^}]+\}/g)].map((m) => m[0]).sort().join(' ');
for (const id of MESSAGE_IDS) {
  const en = renderMessage(id, {}, { lang: 'en' });
  for (const lang of MESSAGE_LANGS) {
    const text = renderMessage(id, { fn: 'f', want: 1, got: 2, word: 'else', path: 'p', name: 'x', detail: 'd', line: 3, count: 2, closer: ';;', s: 's' }, { lang });
    check(`${id}/${lang}: rendered`, text.length > 0 && !/\{[a-z]/.test(text), text);
  }
  check(`${id}: en is a real message`, en.length > 0);
}
// same placeholders (arguments and dialect keywords) in every language
for (const id of MESSAGE_IDS) {
  const en = placeholders(messageTemplate(id, 'en'));
  for (const lang of MESSAGE_LANGS) {
    const t = messageTemplate(id, lang);
    // English may add a plural `{s}` the other languages phrase around
    check(`${id}/${lang}: same placeholders as English`, placeholders(t) === en.replace(/(^| )\{s\}/g, '').trim() || placeholders(t) === en, `${t}`);
  }
}

// 2. The compilers' real messages are recognised.
const bad: Array<[string, string]> = [
  ['#!sdev v2\nelse\n  say 1\nend\n', 'unexpected-else'],
  ['#!sdev v2\nif 1 is 1\n  say 1\nend\nend\n', 'unexpected-end'],
  ['#!sdev v2\nsay (1 + 2\n', 'expected-before-eol'],
  ['#!sdev v2\nif 1 is 1\n  say 1\n', 'missing-end'],
  ['#!sdev v2\nsay len(1, 2)\n', 'wrong-arg-count'],
  ['#!sdev v2\nset l to [1] + [2]\n', 'list-join-needs-library'],
  ['#!sdev v2\nbreak\n', 'outside-loop'],
  ['#!sdev v2\nset m to [[[[0.5]]]]\nsay m[0][0][0][0] + 1.5\n', 'untyped-float-math'],
  ['#!sdev v2\nset seed to 1\nto roll\n  set seed to seed * 3\n  return seed\nend\nsay roll()\n', 'local-shadows-top-level'],
];
for (const [src, id] of bad) {
  let msg = '';
  try { oracleCompile(src, {}); } catch (e) { msg = (e as Error).message; }
  const d = describeError(msg);
  check(`reference compiler: ${id}`, d?.id === id, `${JSON.stringify(msg)} -> ${d?.id}`);
}
check('self-hosted: unknown function', describeError('unknown function nope')?.id === 'unknown-function');
check('wrapped reason is explained on its own', describeError('the self-hosted sdev compiler cannot compile this yet: bootstrap: unexpected KW:else')?.id === 'unexpected-else');
check('unknown wrapped reason keeps the wrapper', describeError('the self-hosted sdev compiler cannot compile this yet: weird')?.id === 'not-compiled');
check('v1 runtime: undefined variable', describeError("[line 2] Undefined variable: 'y'")?.id === 'undefined-variable');
check('v1 runtime: line read', describeError("[line 2] Undefined variable: 'y'")?.line === 2);
check('divide by zero', describeError('divide by zero')?.id === 'divide-by-zero');
check('unknown message', describeError('something else entirely') === null);
check('unknown message unchanged', localizeError('something else entirely', { lang: 'bg' }) === 'something else entirely');

// 2b. Every message of the extended v2 checker is recognised by its own English
// text, and says the same things in every language.
const own = { t: 0 };
for (const row of EXTENDED_MESSAGES) {
  const slots = (t: string) => [...new Set([...t.matchAll(/\{(\d)\}/g)].map((m) => m[1]))].sort().join('');
  const sample = row[0].replace(/\{(\d)\}/g, (_a, n: string) => `Part${n}`);
  MESSAGE_LANGS.forEach((lang) => {
    const template = row[['en', 'bg', 'es', 'fr', 'de'].indexOf(lang)];
    check(`extended/${lang}: same parts — ${row[0]}`, slots(template) === slots(row[0]), template);
    const want = template.replace(/\{(\d)\}/g, (_a, n: string) => `Part${n}`).replace(/\{kw:([a-z]+)\}/g, '$1');
    const got = localizeError(`line 3: ${sample}`, { lang }).replace(/^\S+ 3 ?: /, '');
    // the older entries win where both know a message
    check(`extended/${lang}: recognised — ${row[0]}`, Boolean(describeError(sample)) || got === want, `${got}\n  ${want}`);
  });
  own.t++;
}
check('extended: the table is there', own.t > 100);
check('extended: Сдев keywords', localizeError('line 2: expected then: write `if a then b else c`', { lang: 'bg', dialect: findPreset('sdev-bg')!.spec }).includes('`ако a then b иначе c`'));
// every message the checker can throw has a row (or an entry of its own)
{
  const { ERRORS } = await import('./extended/errors.mjs') as { ERRORS: [string, string, string][] };
  for (const [name, , text] of ERRORS) check(`extended: ${name} is translated`, localizeError(text, { lang: 'de' }) !== text.replace(/^line /, 'Zeile '), text);
}

// 3. Keywords come back in the dialect.
const bg = findPreset('sdev-bg')!.spec;
check('Сдев end', localizeError('bootstrap: unexpected EOF:null', { lang: 'bg', dialect: bg }) === 'програмата свърши вътре в блок — липсва ли „край“?');
check('Сдев else / if', localizeError('[sdev v2] line 3: bootstrap: unexpected KW:else', { lang: 'bg', dialect: bg }) === 'ред 3: „иначе“ няма съответно „ако“ над себе си');
check('Сдев break', localizeError('break outside of a loop', { lang: 'bg', dialect: bg }) === '„спри“ може да се ползва само в цикъл');
check('Сдев use', localizeError('joining lists with + needs use "lang/stdlib/v2/list.sdev"', { lang: 'bg', dialect: bg }).includes('„ползвай "lang/stdlib/v2/list.sdev"“'));
check('German text, Сдев words', localizeError('bootstrap: unexpected KW:end', { lang: 'de', dialect: bg }) === 'ein „край“ zu viel – hier ist kein offener Block zu schließen');
check('function line found when the compiler had none',
  localizeError('len: expected 1 args, got 2', { lang: 'fr', dialect: bg, source: 'a\nb\nsay 1\nsay len(1, 2)\n', lineOffset: 2 }) === 'ligne 2 : len attend 1 argument(s), mais en a reçu 2');

// 4. Which language: the dialect's, then explicit, then the site's.
check('Сдев picks Bulgarian', chooseMessageLanguage({ dialect: bg, preferred: 'en' }) === 'bg');
check('explicit wins', chooseMessageLanguage({ dialect: bg, explicit: 'fr' }) === 'fr');
check('site language without a dialect', chooseMessageLanguage({ preferred: 'es' }) === 'es');
check('terminal locale form', chooseMessageLanguage({ explicit: 'de_DE.UTF-8' }) === 'de');
check('fallback English', chooseMessageLanguage({ preferred: 'ja' }) === 'en');

// 5. The editor linter speaks through the catalogue (English text unchanged).
const probs = lintEditorSource('кажи (1 + 2\nкажи "абв\n', { dialectActive: true });
const paren = probs.find((p) => p.messageId === 'unclosed-parens');
check('lint: id attached', !!paren && paren.message === catalogMessage('unclosed-parens', { count: 1 }) && paren.message === '1 unclosed parenthesis', JSON.stringify(probs));
check('lint: renders in Bulgarian', !!paren && renderMessage(paren.messageId!, paren.messageArgs, { lang: 'bg', dialect: bg }) === 'незатворени скоби „(“: 1');
check('lint: unterminated string id', probs.some((p) => p.messageId === 'unterminated-string' && p.message === 'Unterminated string starting on line 2.'));

// 6. `sdev run --dialect`: a Сдев error in Bulgarian, with Сдев keywords and the author's line.
const home = mkdtempSync(join(tmpdir(), 'sdev-msg-'));
mkdirSync(home, { recursive: true });
const env = { ...process.env, HOME: home, USERPROFILE: home, SDEV_LANG: '' };
const cli = resolve('bin/sdev.mjs');
execFileSync('node', [cli, 'dialect', 'preset', 'sdev-bg'], { env, cwd: home, stdio: 'pipe' });
const run = (code: string, ...extra: string[]) => {
  writeFileSync(join(home, 'p.sdev'), code);
  try {
    execFileSync('node', [cli, 'run', 'p.sdev', '--dialect', 'sdev-bg', ...extra], { env, cwd: home, stdio: 'pipe' });
    return '';
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? '').trim();
  }
};
const r1 = run('ако 1 е 1\n  кажи 1\nкрай\nкрай\n');
check('cli: extra end in Bulgarian', r1 === 'error: ред 4: излишно „край“ — тук няма отворен блок за затваряне', r1);
const r2 = run('на поздрав с кой\n  кажи "здравей, " + кой\nкрай\nпоздрав(1, 2)\n');
check('cli: argument count on the calling line', r2 === 'error: ред 4: поздрав приема 1 аргумент(а), а получи 2', r2);
const r3 = run('кажи 1\nспри\n', '--messages', 'es');
check('cli: --messages es', r3 === 'error: línea 2: «спри» solo se puede usar dentro de un bucle', r3);
writeFileSync(join(home, 'c.sdev'), '#!sdev v2\nsay nope(2)\n');
let r4 = '';
try { execFileSync('node', [cli, 'run', 'c.sdev', '--dialect', 'none'], { env, cwd: home, stdio: 'pipe' }); } catch (e) { r4 = String((e as { stderr?: Buffer }).stderr ?? '').trim(); }
check('cli: plain English sdev keeps the compiler wording', r4 === 'error: unknown function nope', r4);

console.log(`test:messages — ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
