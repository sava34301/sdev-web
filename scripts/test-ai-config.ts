import assert from 'node:assert/strict';
import { aiKey, aiModel, aiUrl, aiHeaders, usingOwnProvider } from '../supabase/functions/_shared/ai.ts';
import { ownChat, ownUnderstanding, readAiText, AiProviderError } from '../supabase/functions/_shared/own-ai.ts';
import { chatStreamDelta } from '../src/lib/chat-stream';

const environment: Record<string, string> = {};
Object.assign(globalThis, { Deno: { env: { get: (name: string) => environment[name] } } });
function reset(values: Record<string, string> = {}) {
  for (const key of Object.keys(environment)) delete environment[key];
  Object.assign(environment, values);
}
let passed = 0;
async function test(name: string, run: () => void | Promise<void>) {
  reset(); await run(); passed++; console.log(`ok ${name}`);
}
await test('no own provider: chat and understanding have separate inexpensive defaults', () => {
  assert.equal(aiModel('google/gemini-3-flash-preview', 'fast', 'chat'), 'google/gemini-3-flash-preview');
  assert.equal(aiModel('openai/gpt-5.4-mini', 'fast', 'agent'), 'openai/gpt-5.4-mini');
  assert.equal(usingOwnProvider(), false);
});
await test('task overrides take precedence and do not leak into other tasks', () => {
  reset({ SDEV_AI_MODEL: 'shared', SDEV_AI_MODEL_FAST: 'fast', SDEV_AI_MODEL_STRONG: 'strong', SDEV_AI_MODEL_CHAT: 'chat', SDEV_AI_MODEL_AGENT: 'understanding' });
  assert.equal(aiModel('fallback', 'fast', 'chat'), 'chat');
  assert.equal(aiModel('fallback', 'fast', 'agent'), 'understanding');
  assert.equal(aiModel('fallback', 'fast'), 'fast');
  assert.equal(aiModel('fallback', 'strong'), 'strong');
  assert.equal(aiModel('fallback'), 'shared');
});
await test('named OpenAI key is private and usable without SDEV-specific key', () => {
  reset({ OPENAI_API_KEY: 'test-only-key', LOVABLE_API_KEY: 'test-hosted-key' });
  assert.equal(usingOwnProvider(), true);
  assert.equal(aiKey(), 'test-only-key');
  assert.equal(aiUrl('/chat/completions'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(aiHeaders().Authorization, 'Bearer test-only-key');
  assert.equal(aiHeaders()['Lovable-API-Key'], undefined);
});
await test('provider selection chooses the matching named key and base URL', () => {
  reset({ SDEV_AI_PROVIDER: 'openrouter', OPENAI_API_KEY: 'test-openai', OPENROUTER_API_KEY: 'test-router' });
  assert.equal(aiKey(), 'test-router');
  assert.equal(aiUrl('/chat/completions'), 'https://openrouter.ai/api/v1/chat/completions');
  reset({ SDEV_AI_PROVIDER: 'google', GOOGLE_API_KEY: 'test-google' });
  assert.equal(aiUrl('/chat/completions'), 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
});
await test('custom key and URL override named provider; trailing slash is normalized', () => {
  reset({ OPENAI_API_KEY: 'test-named', SDEV_AI_API_KEY: 'test-custom', SDEV_AI_BASE_URL: 'http://127.0.0.1:1234/v1///' });
  assert.equal(aiKey(), 'test-custom');
  assert.equal(aiUrl('chat/completions'), 'http://127.0.0.1:1234/v1/chat/completions');
});
await test('legacy disable prevents hosted fallback but does not disable own keys', () => {
  reset({ SDEV_AI_DISABLE_LEGACY: '1', LOVABLE_API_KEY: 'test-hosted' });
  assert.equal(aiKey(), undefined);
  environment.OPENAI_API_KEY = 'test-own';
  assert.equal(aiKey(), 'test-own');
});
const originalFetch = globalThis.fetch;
await test('own-provider chat and understanding use distinct models and compatible APIs', async () => {
  reset({ OPENAI_API_KEY: 'test-own', SDEV_AI_MODEL_CHAT: 'my-chat', SDEV_AI_MODEL_AGENT: 'my-code' });
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response('data: {"choices":[{"delta":{"content":"{\\"canonical\\":\\"speak(42)\\",\\"notes\\":null}"}}]}\n\ndata: [DONE]', { headers: { 'content-type': 'text/event-stream' } });
  };
  await ownChat([{ role: 'user', content: 'help' }]);
  assert.equal(await ownUnderstanding('system', 'speak 42'), '{"canonical":"speak(42)","notes":null}');
  assert.deepEqual(calls.map((c) => c.body.model), ['my-chat', 'my-code']);
  assert.ok(calls.every((c) => c.url.endsWith('/chat/completions')));
  assert.ok(calls.every((c) => c.body.stream === true));
  assert.equal(calls[1].body.reasoning, undefined);
});
await test('Responses is explicit and keeps structured output', async () => {
  reset({ OPENAI_API_KEY: 'test-own', SDEV_AI_AGENT_API: 'responses', SDEV_AI_MODEL_AGENT: 'my-responses', SDEV_AI_REASONING: 'low' });
  globalThis.fetch = async (url, init) => {
    assert.ok(String(url).endsWith('/responses'));
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'my-responses');
    assert.equal(body.text.format.type, 'json_schema');
    assert.equal(body.reasoning.effort, 'low');
    return new Response('data: {"type":"response.output_text.delta","delta":"answer"}', { headers: { 'content-type': 'text/event-stream' } });
  };
  assert.equal(await ownUnderstanding('system', 'input'), 'answer');
});
await test('split SSE chunks and final unterminated frame are consumed', async () => {
  const chunks = ['data: {"choices":[{"delta":{"content":"hel', 'lo"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":" world"}}]}'];
  const body = new ReadableStream({ start(c) { chunks.forEach((chunk) => c.enqueue(new TextEncoder().encode(chunk))); c.close(); } });
  assert.equal(await readAiText(new Response(body), 'chat'), 'hello world');
});
await test('own provider failure never falls back or automatically replays', async () => {
  reset({ OPENAI_API_KEY: 'test-own', LOVABLE_API_KEY: 'test-hosted' });
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('private provider error body', { status: 403 }); };
  await assert.rejects(() => ownUnderstanding('system', 'input'), AiProviderError);
  assert.equal(calls, 1);
});
await test('stream errors and incomplete Responses cannot be treated as successful output', async () => {
  await assert.rejects(() => readAiText(new Response('data: {"error":{"message":"failure"}}'), 'chat'), AiProviderError);
  await assert.rejects(() => readAiText(new Response('data: {"type":"response.incomplete"}'), 'responses'), AiProviderError);
});
globalThis.fetch = originalFetch;
await test('assistant surfaces terminal stream errors instead of reporting a complete reply', () => {
  assert.equal(chatStreamDelta('{"choices":[{"delta":{"content":"hello"}}]}'), 'hello');
  assert.equal(chatStreamDelta('[DONE]'), '');
  assert.throws(() => chatStreamDelta('{"error":{"message":"provider failure"}}'), /partial reply are preserved/);
});
console.log(`${passed} AI configuration and transport tests passed.`);