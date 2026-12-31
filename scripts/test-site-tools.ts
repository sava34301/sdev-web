import assert from 'node:assert/strict';
import { rankSearch, rememberSearch, type SearchEntry } from '../src/lib/spotlight-search';
import { messageParts, runnableCode, executableCode, readChatStream } from '../src/lib/assistant-message';
import { sortPrograms } from '../src/lib/community-sort';
const entries: SearchEntry[] = [
 {id:'record',title:'Records',description:'Types and safety',scope:'Docs'},
 {id:'action',title:'Run active program',description:'Editor action',scope:'Workspace'},
 {id:'page',title:'Learn records',description:'Records introduction',scope:'Pages & Actions'},
];
assert.deepEqual(rankSearch(entries,'records','All').map(e=>e.id),['record','page']);
assert.deepEqual(rankSearch(entries,'records','Docs').map(e=>e.id),['record']);
assert.deepEqual(rankSearch(entries,'run action','Workspace').map(e=>e.id),['action']);
assert.deepEqual(rankSearch(entries,'nonexistent','All'),[]);
assert.deepEqual(rememberSearch(['records','run'],' records '),['records','run']);
assert.equal(rememberSearch(Array.from({length:10},(_,i)=>String(i)),'new').length,8);
console.log('PASS: scoped search, ranking, multi-word matching, bounded recent searches');
const parts=messageParts('Hello\n```sdev v2\nsay "Hi"\n```\n```python\nprint("hello")\n```\nDone');
assert.equal(parts.filter(runnableCode).length,1);
assert.equal(executableCode(parts[1]),'#!sdev v2\nsay "Hi"');
assert.equal(runnableCode({type:'code',language:'text',text:'outputs'}),false);
assert.equal(messageParts('```sdev\nunfinished').filter(runnableCode).length,0);
console.log('PASS: only complete SDEV snippets are executable; edition headers preserved');
const encoder=new TextEncoder();const chunks=['data: {"choices":[{"delta":{"content":"Hel','lo"}}]}\r\n\ndata: {"choices":[{"delta":{"content":"!"}}]}'];
const body=new ReadableStream<Uint8Array>({start(controller){for(const chunk of chunks)controller.enqueue(encoder.encode(chunk));controller.close();}});
const visible:string[]=[];
assert.equal(await readChatStream(body,text=>visible.push(text)),'Hello!');assert.deepEqual(visible,['Hello','Hello!']);
const errorBody=new ReadableStream<Uint8Array>({start(c){c.enqueue(encoder.encode('data: {"error":"quota"}\n'));c.close();}});
await assert.rejects(readChatStream(errorBody,()=>{}),/could not finish/);
console.log('PASS: split streaming chunks, final frames, terminal errors');
const programs=[{title:'Beta',featured:true,views:2},{title:'Alpha',featured:false,views:20}];
assert.equal(sortPrograms(programs,'featured')[0].title,'Beta');assert.equal(sortPrograms(programs,'popular')[0].title,'Alpha');assert.equal(sortPrograms(programs,'az')[0].title,'Alpha');assert.equal(programs[0].title,'Beta');
console.log('PASS: featured, popular and alphabetical sorting without mutating input');
