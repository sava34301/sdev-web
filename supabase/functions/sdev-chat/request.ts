import { z } from 'npm:zod@3.25.76';
// History may contain assistant replies, never caller-supplied system prompts.
export const chatRequest = z.object({ messages: z.array(z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(8000),
}).strict()).min(1).max(50) }).strict();
