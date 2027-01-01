import { executeAsync } from '@/lang/runtime/executor';
self.onmessage = async (event: MessageEvent<string>) => {
  try {
    const result = await executeAsync(event.data, { agent: false, permissions: [] });
    self.postMessage({ success: result.success, output: result.output.slice(0,100), error: result.error });
  } catch (error) { self.postMessage({ success:false, output:[], error:error instanceof Error ? error.message : String(error) }); }
};
