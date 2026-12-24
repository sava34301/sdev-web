import { chatResponse, understandingText } from './ai-stream.ts';

Deno.test('hosted chat and understanding use separate non-Astra models through the SDK', async () => {
  const keys = ['SDEV_AI_API_KEY', 'SDEV_AI_PROVIDER', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'GOOGLE_API_KEY', 'SDEV_AI_MODEL', 'SDEV_AI_MODEL_FAST', 'SDEV_AI_MODEL_CHAT', 'SDEV_AI_MODEL_AGENT', 'SDEV_AI_REASONING', 'LOVABLE_API_KEY'];
  const before = new Map(keys.map((key) => [key, Deno.env.get(key)]));
  for (const key of keys) Deno.env.delete(key);
  Deno.env.set('LOVABLE_API_KEY', 'test-only-key');
  const originalFetch = globalThis.fetch;
  const models: string[] = [];
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body));
    models.push(request.model);
    const event = request.model === 'openai/gpt-5.4-mini'
      ? { type: 'response.output_text.delta', delta: '{"canonical":"speak(42)","notes":null}' }
      : { choices: [{ delta: { content: 'Hello' } }] };
    return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
  };
  try {
    const chat = await chatResponse([{ role: 'user', content: 'hello' }]);
    if (!(await chat.text()).includes('Hello')) throw new Error('Chat stream lost its output.');
    const answer = await understandingText('Return canonical SDEV JSON.', 'print 42');
    if (answer !== '{"canonical":"speak(42)","notes":null}') throw new Error('Understanding stream lost its JSON.');
    if (JSON.stringify(models) !== JSON.stringify(['google/gemini-3-flash-preview', 'openai/gpt-5.4-mini'])) throw new Error('Wrong default models.');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of before) {
      if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value);
    }
  }
});