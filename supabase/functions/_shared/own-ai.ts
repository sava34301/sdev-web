import { aiUrl, aiHeaders, aiModel } from './ai.ts';

export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export const canonicalFormat = {
  type: 'json_schema' as const,
  name: 'canonical_sdev',
  strict: true,
  schema: {
    type: 'object', additionalProperties: false,
    properties: {
      canonical: { type: 'string', description: 'the whole program as canonical sdev' },
      notes: { type: ['string', 'null'], description: 'one short sentence about what was assumed' },
    },
    required: ['canonical', 'notes'],
  },
};

export class AiProviderError extends Error {
  constructor(public status: number) { super(`AI provider request failed (${status}). Check your server AI configuration.`); }
}

export async function ownChat(messages: AiMessage[]): Promise<Response> {
  const response = await fetch(aiUrl('/chat/completions'), {
    method: 'POST', headers: aiHeaders(),
    body: JSON.stringify({ model: aiModel('', 'fast', 'chat'), messages, stream: true }),
  });
  if (!response.ok || !response.body) throw new AiProviderError(response.status || 502);
  return response;
}

/** Consume to completion, including split chunks and a final frame without a newline. */
export async function readAiText(response: Response, surface: 'chat' | 'responses'): Promise<string> {
  if (!response.ok || !response.body) throw new AiProviderError(response.status || 502);
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const json = await response.json();
    if (json.error) throw new AiProviderError(502);
    return surface === 'chat' ? json.choices?.[0]?.message?.content ?? ''
      : json.output_text ?? json.output?.flatMap((item: { content?: { text?: string }[] }) => item.content ?? []).map((item: { text?: string }) => item.text ?? '').join('') ?? '';
  }
  let answer = '', buffer = '';
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  function frame(line: string) {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    const event = JSON.parse(data);
    if (event.error || event.type === 'error' || event.type === 'response.failed' || event.type === 'response.incomplete') throw new AiProviderError(502);
    if (surface === 'chat') answer += event.choices?.[0]?.delta?.content ?? '';
    else if (event.type === 'response.output_text.delta') answer += event.delta ?? '';
  }
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) frame(line.replace(/\r$/, ''));
    if (done) { frame(buffer); break; }
  }
  return answer;
}

export async function ownUnderstanding(system: string, input: string): Promise<string> {
  const configured = (Deno.env.get('SDEV_AI_AGENT_API') ?? 'chat').trim();
  if (configured !== 'chat' && configured !== 'responses') throw new Error('SDEV_AI_AGENT_API must be chat or responses.');
  const responses = configured === 'responses';
  const reasoning = Deno.env.get('SDEV_AI_REASONING');
  const result = await fetch(aiUrl(responses ? '/responses' : '/chat/completions'), {
    method: 'POST', headers: aiHeaders(),
    body: JSON.stringify({
      model: aiModel('', 'fast', 'agent'), stream: true,
      ...(responses ? {
        instructions: system, input, text: { format: canonicalFormat },
        ...(reasoning ? { reasoning: { effort: reasoning } } : {}),
      } : {
        messages: [
          { role: 'system', content: system + '\nReturn JSON only with canonical (the entire program) and notes (string or null).' },
          { role: 'user', content: input },
        ],
      }),
    }),
  });
  return readAiText(result, configured);
}