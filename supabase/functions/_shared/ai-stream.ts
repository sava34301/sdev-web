import type {} from './ai-gateway/models.d.ts';
import { streamChatCompletion, streamResponse, GatewayError } from 'npm:@lovable.dev/ai-gateway@0.3.8';
import { aiModel, usingOwnProvider } from './ai.ts';
import { canonicalFormat, ownChat, ownUnderstanding, AiProviderError, type AiMessage } from './own-ai.ts';

const chatModels = ['google/gemini-3-flash-preview', 'google/gemini-3.1-flash-lite', 'google/gemini-3.8-flash', 'openai/gpt-5.4-mini'] as const;
function isChatModel(model: string): model is typeof chatModels[number] {
  return chatModels.some((item) => item === model);
}
const responseModels = ['openai/gpt-5.4-mini', 'openai/gpt-6-astra'] as const;
function isResponseModel(model: string): model is typeof responseModels[number] {
  return responseModels.some((item) => item === model);
}

export async function chatResponse(messages: AiMessage[]): Promise<Response> {
  if (usingOwnProvider()) return ownChat(messages);
  const model = aiModel('google/gemini-3-flash-preview', 'fast', 'chat');
  if (!isChatModel(model)) throw new Error('Unsupported hosted chat model. Use a supported Chat Completions model listed in the AI environment guide.');
  // Every selected model uses the same documented messages/stream contract.
  const stream = await streamChatCompletion({ model, messages });
  return stream.toResponse();
}

export async function understandingText(system: string, input: string): Promise<string> {
  if (usingOwnProvider()) return ownUnderstanding(system, input);
  const model = aiModel('openai/gpt-5.4-mini', 'fast', 'agent');
  if (!isResponseModel(model)) throw new Error('Unsupported hosted understanding model. Use openai/gpt-5.4-mini or openai/gpt-6-astra, or configure your own provider.');
  const effort = (Deno.env.get('SDEV_AI_REASONING') ?? 'low').trim();
  if (effort !== 'low' && effort !== 'medium' && effort !== 'high') throw new Error('SDEV_AI_REASONING must be low, medium or high.');
  const stream = await streamResponse({
    model, instructions: system, input,
    reasoning: { effort }, text: { format: canonicalFormat },
  });
  let answer = '';
  for await (const event of stream) {
    if (event.type === 'response.output_text.delta') answer += event.delta;
    if (event.type === 'response.refusal.delta') throw new Error('The AI model declined to understand this file.');
    // Failed responses throw GatewayError during SDK iteration.
    if (event.type === 'response.incomplete') throw new Error('The AI response did not finish. Your source has been preserved.');
  }
  return answer;
}

export function aiFailure(error: unknown): { message: string; status: number } {
  if (error instanceof GatewayError) {
    // IDs and codes are safe diagnostics; never log raw provider bodies or credentials.
    console.error('AI request failed', { code: error.code, ids: error.ids, outcome: error.outcome });
    const message = error.httpStatus === 402 ? 'AI usage limit reached. Add credits before trying again.'
      : error.httpStatus === 429 ? 'AI is rate limited. Please try again later.'
      : error.httpStatus === 403 ? 'This AI model is not permitted. Check workspace AI access settings.'
      : 'AI could not complete the request. Your input is preserved; check the AI request log before trying again.';
    return { message, status: error.httpStatus ?? 502 };
  }
  if (error instanceof AiProviderError) return { message: error.message, status: error.status };
  return { message: error instanceof Error ? error.message : 'AI request failed.', status: 500 };
}