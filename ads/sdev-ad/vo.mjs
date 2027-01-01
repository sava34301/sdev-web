// node vo.mjs <ad> --ffmpeg <path> --tail 3.5
// Reads <ad>.lines.json, speaks every line with the voices installed in Windows, cleans the sound,
// places the lines one after another ("gap" = seconds of quiet before a line) and writes
// vo/<ad>/<id>.wav plus <ad>-vo.js (start/end of every line and a 60 fps loudness curve for the animation).
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),ad=process.argv[2],arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i<0?d:process.argv[i+1]};
const lines=JSON.parse(fs.readFileSync(path.join(here,ad+'.lines.json'),'utf8')).map(l=>({rate:.95,pitch:1,...l})),dir=path.join(here,'vo',ad),raw=path.join(dir,'raw');fs.mkdirSync(raw,{recursive:true});
fs.writeFileSync(path.join(raw,'lines.json'),JSON.stringify(lines));
execFileSync('powershell',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(here,'speak.ps1'),path.join(raw,'lines.json')],{stdio:'inherit'});
const R=48000;let t=0;const cues={},all=[];
for(const l of lines){
 const b=execFileSync(arg('ffmpeg','ffmpeg'),['-v','error','-i',path.join(raw,l.id+'.wav'),'-af','highpass=f=75,equalizer=f=250:t=q:w=1:g=-2,equalizer=f=3000:t=q:w=1.2:g=3,acompressor=threshold=-22dB:ratio=3:attack=4:release=90,aresample=48000','-ac','1','-f','f32le','-'],{maxBuffer:1<<28});
 let x=new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length));
 const W=480,rms=[];for(let i=0;i+W<=x.length;i+=W){let e=0;for(let j=0;j<W;j++)e+=x[i+j]**2;rms.push(Math.sqrt(e/W))}
 const top=Math.max(...rms),on=rms.map((v,i)=>v>top*.02?i:-1).filter(i=>i>=0),a=Math.max(0,on[0]-2),z=Math.min(rms.length,on.at(-1)+6);x=x.slice(a*W,z*W);
 const loud=rms.filter(v=>v>top*.15),lv=Math.sqrt(loud.reduce((s,v)=>s+v*v,0)/loud.length),g=.16/lv;x=x.map((v,i)=>Math.tanh(v*g)*Math.min(1,i/240,(x.length-i)/960));
 t+=l.gap;cues[l.id]={s:+t.toFixed(3),e:+(t+x.length/R).toFixed(3)};all.push([t,x]);t+=x.length/R;
 fs.writeFileSync(path.join(dir,l.id+'.f32'),Buffer.from(x.buffer));
}
const dur=Math.ceil((t+ +arg('tail',3.5))*2)/2,env=new Array(Math.round(dur*60)+1).fill(0);
for(const [s,x] of all)for(let i=0;i<x.length;i+=800){let e=0,n=0;for(let j=i;j<Math.min(x.length,i+800);j++,n++)e+=x[j]**2;const k=Math.round((s+i/R)*60);if(k<env.length)env[k]=Math.max(env[k],+Math.min(1,Math.sqrt(e/n)*4).toFixed(2))}
fs.writeFileSync(path.join(here,ad+'-vo.js'),'window.VO='+JSON.stringify({dur,cues,env})+'\n');fs.rmSync(raw,{recursive:true});
console.log(ad,dur+'s');for(const k in cues)console.log(k.padEnd(10),cues[k].s.toFixed(2),cues[k].e.toFixed(2));
