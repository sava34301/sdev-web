import assert from 'node:assert/strict';
import { usesSelfHostedGoogle, googleReturnUrl } from '../src/lib/google-sign-in';
import { wordsNeedReading, senseFile } from '../src/lang/agent/sense';
import { understandAsync, emptyMemory, setMemoryStore } from '../src/lang/agent';
import { MESSAGE_LANGS, renderMessage } from '../src/lang/diagnostics/messages';
import { execute } from '../src/lang';

assert.equal(usesSelfHostedGoogle('sdev.codes', 'https://api.sdev.codes'), true);
assert.equal(usesSelfHostedGoogle('www.sdev.codes', 'https://api.sdev.codes'), true);
assert.equal(usesSelfHostedGoogle('web.sdev.codes', 'https://api.sdev.codes'), false);
assert.equal(usesSelfHostedGoogle('sdev.codes', 'https://cloud.example.com'), false);
assert.equal(usesSelfHostedGoogle('id-preview--example.lovable.app', 'https://api.sdev.codes'), false);
assert.equal(usesSelfHostedGoogle('sdev.codes', 'https://api.sdev.codes.evil.example'), false);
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
console.log('PASS No-Syntax translation on both targets and localized sign-in notice');

// Unknown foreign prose may parse as an expression. That must neither freeze
// it as a successful cached reading nor beat a meaningful AI-written program.
const prose = 'Направи поздрав за потребителя';
const unresolved = await understandAsync(prose, { brain: 'none', fresh: true });
assert.ok(unresolved.unresolved.length > 0);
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