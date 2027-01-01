// --from 208.5 --dur 9 renders only that part, without sound, for repairing a long film.
// Extra: --w 1080 --h 1920 for vertical, --variant b1 for one of several versions of a page.
// node render.mjs [--page ad-v2.html --audio audio-v2.mjs --dur 31 --out sdev-ad-v2.mp4] --ffmpeg <path> --tmp <dir> [--fps 60] [--stills 1,2.5,...] [--out sdev-ad.mp4]
import fs from 'node:fs';import path from 'node:path';import {spawn,execFileSync} from 'node:child_process';import {fileURLToPath,pathToFileURL} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i<0?d:process.argv[i+1]};
const tmp=path.resolve(arg('tmp',path.join(here,'.tmp'))),fps=+arg('fps',60),ff=arg('ffmpeg','ffmpeg'),stills=arg('stills'),out=path.resolve(arg('out',path.join(here,'sdev-ad.mp4')));
const chrome=arg('chrome','C:/Program Files/Google/Chrome/Application/chrome.exe'),DUR=+arg('dur',28.5),page=arg('page','ad.html'),audio=arg('audio','audio.mjs'),W=+arg('w',1920),H=+arg('h',1080),variant=arg('variant','');
const dir=path.join(tmp,stills?'stills':'frames');fs.mkdirSync(dir,{recursive:true});
const jobs=stills?stills.split(',').map((t,i)=>[+t,`s${String(i).padStart(2,'0')}.jpg`]):Array.from({length:Math.round(DUR*fps)},(_,i)=>[(i+Math.round(+arg('from',0)*fps))/fps,`f${String(i).padStart(5,'0')}.jpg`]);
let next=0;
async function worker(id){
 const p=spawn(chrome,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${path.join(tmp,'chrome'+id)}`,'--no-first-run','--hide-scrollbars','--force-device-scale-factor=1',`--window-size=${W},${H}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
 try{
 const ws=await new Promise((r,j)=>{let s='';p.stderr.on('data',d=>{s+=d;const m=s.match(/ws:\/\/[^\s]+/);m&&r(m[0])});setTimeout(()=>j(Error('chrome did not start')),20000).unref()});
 const list=await (await fetch(`http://${new URL(ws).host}/json`)).json(),c=new WebSocket(list.find(x=>x.type==='page').webSocketDebuggerUrl);await new Promise(r=>c.onopen=r);
 let n=0;const wait=new Map();c.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){wait.get(m.id)(m);wait.delete(m.id)}};
 const send=(method,params={})=>new Promise((r,j)=>{wait.set(++n,m=>m.error?j(Error(m.error.message)):r(m.result));c.send(JSON.stringify({id:n,method,params}))});
 const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value};
 await send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:pathToFileURL(path.join(here,page)).href+'#render'+variant});
 for(let i=0;i<100&&!await ev('!!window.DUR');i++)await new Promise(r=>setTimeout(r,100));await ev('window.ready');
 while(next<jobs.length){const [t,f]=jobs[next++];await ev(`render(${t})`);const s=await send('Page.captureScreenshot',{format:'jpeg',quality:95});fs.writeFileSync(path.join(dir,f),Buffer.from(s.data,'base64'))}
 await Promise.race([send('Browser.close').catch(()=>{}),new Promise(r=>setTimeout(r,1500))]);
 }finally{p.kill()}
}
await Promise.all(Array.from({length:stills?1:6},(_,i)=>worker(i)));
if(!stills){const wav=path.join(tmp,'audio.wav');const part=process.argv.includes('--from');if(!part)execFileSync(process.execPath,[path.join(here,audio),wav,variant]);
 execFileSync(ff,['-y','-v','error','-framerate',String(fps),'-i',path.join(dir,'f%05d.jpg'),...(part?[]:['-i',wav]),'-vf','scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv','-c:v','libx264','-preset','medium','-crf','16','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',...(part?[]:['-c:a','aac','-b:a','256k','-af','loudnorm=I=-14:TP=-1.5:LRA=11','-ar','48000']),'-movflags','+faststart','-shortest',out],{stdio:'inherit'});}
// remove only what this run made: the Chrome profiles, and the frames once the video exists
await new Promise(r=>setTimeout(r,1500));for(let i=0;i<6;i++)try{fs.rmSync(path.join(tmp,'chrome'+i),{recursive:true,force:true,maxRetries:8,retryDelay:400})}catch(e){console.log('left behind:',e.path||e.message)}if(!stills)fs.rmSync(path.join(tmp,'frames'),{recursive:true,force:true});
console.log('done',jobs.length);
