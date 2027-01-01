export interface CodeTestResult { success: boolean; output: string[]; error?: string }
export function testAssistantCode(code: string, signal?: AbortSignal): Promise<CodeTestResult> {
  return new Promise((resolve,reject) => {
    if(signal?.aborted) {reject(new DOMException('Stopped','AbortError')); return;}
    const worker = new Worker(new URL('./assistant-test.worker.ts',import.meta.url),{type:'module'});
    const finish = () => {clearTimeout(timer);worker.terminate();signal?.removeEventListener('abort',stop);};
    const stop = () => {finish();reject(new DOMException('Stopped','AbortError'));};
    const timer=setTimeout(()=> {finish();resolve({success:false,output:[],error:'Test stopped after 12 seconds. Open the code in the IDE to investigate.'});},12000);
    signal?.addEventListener('abort',stop,{once:true});
    worker.onmessage = e => {finish();resolve(e.data);};
    worker.onerror = () => {finish();resolve({success:false,output:[],error:'This program could not be tested in the isolated browser runner. Try it in the IDE.'});};
    worker.postMessage(code);
  });
}
