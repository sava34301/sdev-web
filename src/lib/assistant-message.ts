export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface CodePart { type: 'text' | 'code'; text: string; language?: string }
export function messageParts(content: string): CodePart[] {
  const parts: CodePart[] = []; let last = 0;
  for (const match of content.matchAll(/```([^\n`]*)\n([\s\S]*?)```/g)) {
    if (match.index! > last) parts.push({type:'text',text:content.slice(last,match.index)});
    parts.push({type:'code',language:match[1].trim().toLowerCase(),text:match[2].trimEnd()}); last=match.index!+match[0].length;
  }
  if(last < content.length) parts.push({type:'text',text:content.slice(last)});
  return parts;
}
export function runnableCode(part: CodePart): boolean {
  return part.type === 'code' && /^(sdev(?:\s+(?:v2|classic|ai|cortex))?|sdev:ai)$/.test(part.language ?? '');
}
export function executableCode(part: CodePart): string {
  if (/^#!|^!#/.test(part.text.trimStart())) return part.text;
  if (part.language === 'sdev v2') return '#!sdev v2\n'+part.text;
  if (part.language === 'sdev ai' || part.language === 'sdev:ai') return '!#ai\n'+part.text;
  if (part.language === 'sdev cortex') return '#!sdev cortex\n'+part.text;
  return part.text;
}
/** Browser transport processes split SSE chunks and the final unterminated frame. */
export async function readChatStream(body: ReadableStream<Uint8Array>, delta: (text: string) => void): Promise<string> {
  const {chatStreamDelta} = await import('./chat-stream');
  const reader = body.getReader(); const decoder = new TextDecoder(); let buffer='', text='', doneFrame=false;
  const frame = (line: string) => { if (!line.startsWith('data:')) return; const data=line.slice(5).trim(); if(data === '[DONE]') {doneFrame=true;return;} if (!data) return; const next=chatStreamDelta(data); text+=next; if(next) delta(text); };
  try { while (!doneFrame) { const {done,value}=await reader.read(); buffer+= done ? decoder.decode() : decoder.decode(value,{stream:true}); let end; while((end=buffer.indexOf('\n'))>=0) {frame(buffer.slice(0,end).replace(/\r$/,''));buffer=buffer.slice(end+1);if(doneFrame)break;} if(done) {if(buffer.trim() && !doneFrame) frame(buffer);break;} } return text; }
  finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
}
