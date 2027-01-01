// node narrate.mjs doc --voice bf_emma --speed .92 --music music.wav --video silent-or-old.mp4 --out new.mp4 --ffmpeg PATH --py PYTHON --say say_lines.py --tmp DIR
// Reads <film>.narration.json ([scene, seconds into scene, text]), speaks it, lowers the music under the voice and keeps the picture untouched.
import fs from 'node:fs';import path from 'node:path';import {execFileSync as X} from 'node:child_process';
const film=process.argv[2],arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i<0?d:process.argv[i+1]},here=import.meta.dirname,ff=arg('ffmpeg','ffmpeg'),tmp=arg('tmp'),R=48000;fs.mkdirSync(tmp,{recursive:true});
const LG=new Function('window',fs.readFileSync(path.join(here,'long-scenes.js'),'utf8')+';return window.LONG')({}),at={};let T=0;for(const [id,d] of LG[film]){at[id]=T;T+=d}
const L=JSON.parse(fs.readFileSync(path.join(here,film+'.narration.json'),'utf8')).map(([s,q,text,speed],i)=>({id:String(i).padStart(2,'0'),t:at[s]+q,text,...(speed?{speed}:{})}));
if(!process.argv.includes('--keep')){fs.writeFileSync(tmp+'/lines.json',JSON.stringify(L));console.log(X(arg('py'),[arg('say'),arg('voice'),arg('speed','.92'),tmp+'/lines.json',tmp],{env:{...process.env,PYTHONUTF8:'1'}}).toString())}
const pcm=(f,ch,af='anull')=>{const b=X(ff,['-v','error','-i',f,'-af',af,'-ar',R,'-ac',ch,'-f','f32le','-'],{maxBuffer:1<<30});return new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length))};
const N=Math.round(T*R),vo=new Float32Array(N),duck=new Float32Array(N).fill(0),M=pcm(arg('music'),2);let bad=0,prev=null;
for(const l of L){let x=pcm(`${tmp}/${l.id}.wav`,1,'highpass=f=70,equalizer=f=3200:t=q:w=1.2:g=1.5,acompressor=threshold=-22dB:ratio=2.5:attack=6:release=120');
 const W=480,r=[];for(let i=0;i+W<=x.length;i+=W){let e=0;for(let j=0;j<W;j++)e+=x[i+j]**2;r.push(Math.sqrt(e/W))}const top=Math.max(...r),on=r.map((v,i)=>v>top*.015?i:-1).filter(i=>i>=0),a=Math.max(0,on[0]-3),z=Math.min(r.length,on.at(-1)+10);x=x.slice(a*W,z*W);
 const ld=r.filter(v=>v>top*.15),g=.15/Math.sqrt(ld.reduce((s,v)=>s+v*v,0)/ld.length),s=Math.round(l.t*R),e=s+x.length;for(let i=0;i<x.length&&s+i<N;i++)vo[s+i]+=x[i]*g*Math.min(1,i/240,(x.length-i)/1500);
 for(let i=Math.max(0,s-.25*R);i<Math.min(N,e+.3*R);i++)duck[i|0]=1;l.e=e/R;const gap=prev?l.t-prev.e:9;if(gap<.3||l.e>T){bad++;console.log('TIGHT',l.id,gap.toFixed(2),l.text)}prev=l}
// music sits 10 dB lower while Emma speaks; 0.3 s down, 0.8 s back up
let d=0;const out=new Float32Array(N*2);for(let i=0;i<N;i++){d+=(duck[i]-d)/(R*(duck[i]>d?.1:.3));const k=10**(-10*d/20);for(const c of [0,1])out[i*2+c]=(M[i*2+c]||0)*k*.8+vo[i]}
fs.writeFileSync(tmp+'/mix.f32',Buffer.from(out.buffer));fs.writeFileSync(tmp+'/vo.f32',Buffer.from(vo.buffer));fs.writeFileSync(tmp+'/cues.json',JSON.stringify(L));
X(ff,['-y','-v','error','-i',arg('video'),'-f','f32le','-ar',R,'-ac',2,'-i',tmp+'/mix.f32','-map','0:v','-map','1:a','-c:v','copy','-af','volume=3.5dB,aresample=192000,alimiter=limit=0.75:attack=2:release=60:level=false,aresample=48000','-c:a','aac','-b:a','256k','-movflags','+faststart',arg('out')]);
for(const l of L)console.log(l.t.toFixed(1),l.e.toFixed(1),l.text);console.log(film,T+'s',L.length+' lines',bad+' tight');
