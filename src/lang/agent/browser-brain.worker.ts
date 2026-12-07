/**
 * Runs the built-in AI (WebLLM) off the main thread, so downloading the model
 * and generating text never freeze the editor.
 */
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => {
  handler.onmessage(msg);
};
