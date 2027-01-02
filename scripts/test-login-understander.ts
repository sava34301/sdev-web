import assert from 'node:assert/strict';
import { usesSelfHostedGoogle, googleReturnUrl, googleConfigurationError, googleCloudBrokerUrl } from '../src/lib/google-sign-in';
import { wordsNeedReading, senseFile } from '../src/lang/agent/sense';
import { understandAsync, emptyMemory, setMemoryStore } from '../src/lang/agent';
import { MESSAGE_LANGS, renderMessage } from '../src/lang/diagnostics/messages';
import { execute } from '../src/lang';
import { unfinishedReading } from '../src/lib/understander-status';
import { loadBrowserBrain, browserBrainStatus } from '../src/lang/agent/browser-brain';

assert.equal(usesSelfHostedGoogle('sdev.codes', 'https://api.sdev.codes'), true);
assert.equal(usesSelfHostedGoogle('www.sdev.codes', 'https://api.sdev.codes'), true);
assert.equal(usesSelfHostedGoogle('server.sdev.codes', 'https://api.sdev.codes'), true);
assert.equal(usesSelfHostedGoogle('SERVER.SDEV.CODES', 'https://api.sdev.codes/'), true);
assert.equal(googleConfigurationError('server.sdev.codes', 'https://api.sdev.codes'), null);
assert.equal(usesSelfHostedGoogle('server.sdev.codes', 'https://api.sdev.codes.evil.example'), false);
assert.equal(usesSelfHostedGoogle('web.sdev.codes', 'https://api.sdev.codes'), false);
assert.equal(usesSelfHostedGoogle('sdev.codes', 'https://cloud.example.com'), false);
assert.equal(usesSelfHostedGoogle('id-preview--example.lovable.app', 'https://api.sdev.codes'), false);
assert.equal(usesSelfHostedGoogle('sdev.codes', 'https://api.sdev.codes.evil.example'), false);
assert.ok(googleConfigurationError('sdev.codes', 'https://cloud.example.com'));
assert.equal(googleConfigurationError('sdev.codes', 'https://api.sdev.codes'), null);
assert.equal(googleConfigurationError('web.sdev.codes', 'https://cloud.example.com'), null);
assert.ok(googleConfigurationError('www.sdev.codes', ''));
const cloudUrl = 'https://ygzqjekxzvsrkhuqhqbp.supabase.co';
assert.ok(googleConfigurationError('server.sdev.codes', cloudUrl));
assert.equal(googleCloudBrokerUrl('server.sdev.codes', cloudUrl), null);
assert.equal(googleReturnUrl('https://server.sdev.codes', '/account'), 'https://server.sdev.codes/auth?next=%2Faccount');
for (const hostname of ['sdev.codes', 'www.sdev.codes', 'SDEV.CODES']) {
  assert.equal(googleConfigurationError(hostname, cloudUrl), null);
  assert.equal(googleCloudBrokerUrl(hostname, cloudUrl), 'https://web.sdev.codes/~oauth/initiate');
  assert.equal(usesSelfHostedGoogle(hostname, cloudUrl), false);
}
for (const hostname of ['web.sdev.codes', 'administator.lovable.app', 'id-preview--example.lovable.app', 'sdev.codes.evil.example']) {
  assert.equal(googleCloudBrokerUrl(hostname, cloudUrl), null);
}
for (const backend of ['https://api.sdev.codes', '', 'not a URL', cloudUrl + '.evil.example', cloudUrl.replace('https:', 'http:')]) {
  assert.equal(googleCloudBrokerUrl('sdev.codes', backend), null);
}
console.log('PASS external site retains Cloud accounts; hosted site retains its default broker');
assert.equal(googleReturnUrl('https://sdev.codes', '/ide'), 'https://sdev.codes/auth?next=%2Fide');
assert.equal(googleReturnUrl('https://sdev.codes', '//evil.example'), 'https://sdev.codes/auth?next=%2Faccount');
assert.equal(googleReturnUrl('https://sdev.codes', '/\\evil.example'), 'https://sdev.codes/auth?next=%2Faccount');
console.log('PASS self-hosted isolation and public same-origin return');

const bulgarian = 'Добави рандом\nНаправи число да е рандом число от 1 до 10\nкажи "Здравей"';
assert.equal(wordsNeedReading(bulgarian), true);
assert.equal(senseFile(bulgarian).suspicious, true);
assert.equal(wordsNeedReading('кажи "Здравей"'), true);
assert.equal(wordsNeedReading('set число to 3\nsay число'), false);
assert.equal(wordsNeedReading('to привет with име\n  say име\nend\nпривет("Здравей")'), false);
assert.equal(wordsNeedReading('# Добави рандом\nsay "Направи число"'), false);
assert.equal(wordsNeedReading('record Example\n  число is number\nend'), false);
console.log('PASS multilingual intent is read; identifiers and literals stay untouched');

let memory = emptyMemory();
setMemoryStore({ load: () => memory, save: value => { memory = value; } });
for (const target of ['v1', 'v2'] as const) {
  const read = await understandAsync('кажи "Здравей"', { target, brain: 'none', fresh: true });
  assert.notEqual(read.source.trim(), 'кажи "Здравей"');
  assert.deepEqual(execute(read.source, { agent: false }).output, ['Здравей']);
  const clean = 'set число to 3\nsay число';
  assert.equal((await understandAsync(clean, { target, brain: 'none', fresh: true })).source, clean);
}
for (const lang of MESSAGE_LANGS) assert.ok(renderMessage('understander-sign-in', {}, { lang }).length > 40);
for (const lang of MESSAGE_LANGS) assert.ok(renderMessage('understander-incomplete', {}, { lang }).length > 40);
console.log('PASS No-Syntax translation on both targets and localized sign-in notice');

// Unknown foreign prose may parse as an expression. That must neither freeze
// it as a successful cached reading nor beat a meaningful AI-written program.
const prose = 'Направи поздрав за потребителя';
const unresolved = await understandAsync(prose, { brain: 'none', fresh: true });
assert.ok(unresolved.unresolved.length > 0);
assert.equal(unfinishedReading(unresolved), true);
assert.equal(unfinishedReading({ unresolved: [] }), false);
assert.equal(unfinishedReading({}), false);
console.log('PASS unfinished readings stop before compilation and successful caching');
const fetchBefore = globalThis.fetch;
let calls = 0;
globalThis.fetch = async () => {
  calls++;
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ canonical: 'say "Hello user"' }) } }] }), { status: 200 });
};
try {
  const read = await understandAsync(prose, { brain: 'local', localUrl: 'http://127.0.0.1:1234/v1/chat/completions' });
  assert.ok(calls > 0);
  assert.equal(read.brainUsed, 'local');
  assert.deepEqual(execute(read.source, { agent: false }).output, ['Hello user']);
} finally { globalThis.fetch = fetchBefore; }
console.log('PASS unresolved foreign expressions do not beat meaningful AI output or get cached');

// Retrying after a missing GPU must probe again, not reuse a null engine promise.
const navBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const winBefore = Object.getOwnPropertyDescriptor(globalThis, 'window');
let adapterProbes = 0;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { gpu: { requestAdapter: async () => { adapterProbes++; return null; } } } });
Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
try {
  assert.equal(await loadBrowserBrain(), null);
  assert.equal(browserBrainStatus().state, 'unsupported');
  assert.equal(await loadBrowserBrain(), null);
  assert.equal(adapterProbes, 2);
} finally {
  if (navBefore) Object.defineProperty(globalThis, 'navigator', navBefore); else Reflect.deleteProperty(globalThis, 'navigator');
  if (winBefore) Object.defineProperty(globalThis, 'window', winBefore); else Reflect.deleteProperty(globalThis, 'window');
}
console.log('PASS browser AI retry rechecks unavailable graphics hardware');