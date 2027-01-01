import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => String(input) === '/wasm/sdev-seed.wasm' ? new Response(new Uint8Array(readFileSync('public/wasm/sdev-seed.wasm')), {headers:{'Content-Type':'application/wasm'}}) : originalFetch(input,init)) as typeof fetch;
import { LANGUAGE_SHOWCASE } from '../src/data/language-showcase';
import { executeAsync } from '../src/lang/runtime/executor';
for(const example of LANGUAGE_SHOWCASE){
 const result=await executeAsync(example.code,{agent:false,permissions:[]});
 assert.equal(result.success,true,`${example.title}: ${result.error}`);
 assert.deepEqual(result.output,example.output,example.title);
 console.log(`PASS: ${example.title} produces its documented output`);
}
