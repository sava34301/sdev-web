/** Native Chat Completions frames, including SDK-forwarded terminal errors. */
export function chatStreamDelta(data: string): string {
  if (data === '[DONE]') return '';
  const event = JSON.parse(data);
  if (event.error || event.type === 'error') {
    throw new Error('AI could not finish this reply. Your message and any partial reply are preserved.');
  }
  return event.choices?.[0]?.delta?.content ?? '';
}