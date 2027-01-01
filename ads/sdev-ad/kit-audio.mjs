// Synthesised instruments (no samples, nothing to license) and a voice mixer that turns the music down under speech.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),R=48000;
export const m=n=>440*2**((n-69)/12);
export const vo=ad=>JSON.parse(fs.readFileSync(path.join(here,ad+'-vo.js'),'utf8').replace('window.VO=',''));
export function studio(D){
 const N=R*D|0,l=new Float32Array(N),r=new Float32Array(N);let seed=7;const ns=()=>(seed=(seed*16807)%2147483647)/1073741823.5-1,S=(f,t)=>Math.sin(2*Math.PI*f*t);
 const add=(t,d,f,pan=0)=>{const s=Math.max(0,t*R|0);for(let i=0;i<d*R&&s+i<N;i++){const v=f(i/R);l[s+i]+=v*(1-Math.max(0,pan));r[s+i]+=v*(1+Math.min(0,pan))}};
 const noise=(d,k,g)=>{let p=0;return x=>{const n=ns(),h=n-p;p=n;return g*h*Math.exp(-x*k)}};
 const I={
  kick:(t,g=.75)=>add(t,.35,x=>g*Math.sin(2*Math.PI*(48*x+9*(1-Math.exp(-x*32))))*Math.exp(-x*11)),
  clap:(t,g=.22)=>add(t,.2,noise(.2,24,g)),hat:(t,g=.06,pan=.3)=>add(t,.05,noise(.05,90,g),pan),
  tick:(t,g=.07)=>{const p=ns()*.4;add(t,.03,x=>g*(S(2100,x)+ns()*.6)*Math.exp(-x*190),p)},
  pluck:(t,f,g=.13,d=.6,pan=0)=>add(t,d,x=>g*(S(f,x)+.4*S(2*f,x)*Math.exp(-x*9)+.18*S(3*f,x)*Math.exp(-x*15))*Math.exp(-x*3.6/d)*Math.min(1,x*400)*Math.min(1,(d-x)*40),pan),
  bell:(t,f,g=.1,d=1.6,pan=0)=>add(t,d,x=>g*(S(f,x)*Math.exp(-x*3)+.5*S(f*2.76,x)*Math.exp(-x*7)+.25*S(f*5.4,x)*Math.exp(-x*14))*Math.min(1,x*600),pan),
  bass:(t,f,d=.23,g=.24)=>add(t,d,x=>g*Math.tanh(2*(S(f,x)+.35*S(2*f,x)))*Math.min(1,x*200)*Math.min(1,(d-x)*60)),
  pad:(t,d,fs,g=.035,at=.6)=>fs.forEach((f,i)=>add(t,d,x=>g*(S(f,x)+S(f*1.004,x)+.3*S(2*f,x))*Math.min(1,x/at)*Math.min(1,(d-x)/at),i%2?.3:-.3)),
  rise:(t,d,g=.13)=>{let y=0;add(t,d,x=>{const a=.02+.5*(x/d)**2;y+=a*(ns()-y);return g*y*(x/d)**2})},
  sq:(t,f,g=.06,d=.16,pan=0)=>add(t,d,x=>{const p=(f*x)%1;return g*Math.tanh(6*(S(f,x)+.33*S(3*f,x)+.2*S(5*f,x)))*Math.exp(-x*5)*Math.min(1,x*600)*Math.min(1,(d-x)*200)},pan),
  buzz:(t,d,g=.12)=>add(t,d,x=>g*(Math.sign(S(98,x))*.6+Math.sign(S(104,x))*.4)*Math.min(1,x*200)*Math.min(1,(d-x)*30)),
  typing:(t,n,cps,g=.05)=>{for(let i=0;i<n;i+=2)I.tick(t+i/cps,g)},
 };
 I.save=(file,ad,voiceGain=1,duck=.62)=>{
  const v=new Float32Array(N);if(ad){const c=vo(ad).cues;for(const id in c){const b=fs.readFileSync(path.join(here,'vo',ad,id+'.f32')),x=new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length)),s=c[id].s*R|0;for(let i=0;i<x.length&&s+i<N;i++)v[s+i]+=x[i]*voiceGain}}
  let e=0,pk=0;for(let i=0;i<N;i++){const a=Math.abs(v[Math.min(N-1,i+2400)]);e+=(a>e?.004:.00004)*(a-e);const g=1-duck*Math.min(1,e*9),f=Math.min(1,(N-i)/R/.9);
   const w=v[i]+(i>1100?.1*v[i-1100]:0)+(i>3100?.06*v[i-3100]:0),w2=v[i]+(i>1500?.1*v[i-1500]:0)+(i>3700?.06*v[i-3700]:0);
   l[i]=Math.tanh(l[i]*g*1.1+w)*f;r[i]=Math.tanh(r[i]*g*1.1+w2)*f;pk=Math.max(pk,Math.abs(l[i]),Math.abs(r[i]))}
  const b=Buffer.alloc(44+N*4);b.write('RIFF',0);b.writeUInt32LE(36+N*4,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(R,24);b.writeUInt32LE(R*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(N*4,40);
  for(let i=0;i<N;i++){b.writeInt16LE(l[i]/pk*.89*32767|0,44+i*4);b.writeInt16LE(r[i]/pk*.89*32767|0,46+i*4)}fs.writeFileSync(file,b)};
 return I;
}
