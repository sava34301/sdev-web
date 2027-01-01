// Synthesises the ad's soundtrack from scratch (no samples, nothing to license). 120 bpm.
import fs from 'node:fs';
const R=48000,D=31,N=R*D|0,l=new Float32Array(N),r=new Float32Array(N);let seed=7;const ns=()=>(seed=(seed*16807)%2147483647)/1073741823.5-1;
const add=(t,d,f,pan=0)=>{const s=t*R|0;for(let i=0;i<d*R&&s+i<N;i++){const v=f(i/R);l[s+i]+=v*(1-Math.max(0,pan));r[s+i]+=v*(1+Math.min(0,pan))}};
const S=(f,t)=>Math.sin(2*Math.PI*f*t);
const kick=(t,g=.75)=>add(t,.35,x=>g*Math.sin(2*Math.PI*(48*x+9*(1-Math.exp(-x*32))))*Math.exp(-x*11));
const clap=(t,g=.22)=>{let p=0;add(t,.2,x=>{const n=ns(),h=n-p;p=n;return g*h*Math.exp(-x*24)})};
const hat=(t,g=.06,pan=.3)=>{let p=0;add(t,.05,x=>{const n=ns(),h=n-p;p=n;return g*h*Math.exp(-x*90)},pan)};
const tick=(t,g=.07)=>add(t,.03,x=>g*(S(2100,x)+ns()*.6)*Math.exp(-x*190),rndPan());const rndPan=()=>ns()*.4;
const pluck=(t,f,g=.13,d=.6,pan=0)=>add(t,d,x=>g*(S(f,x)+.4*S(2*f,x)*Math.exp(-x*9)+.18*S(3*f,x)*Math.exp(-x*15))*Math.exp(-x*6)*Math.min(1,x*400),pan);
const bass=(t,f,d=.23,g=.24)=>add(t,d,x=>g*Math.tanh(2*(S(f,x)+.35*S(2*f,x)))*Math.min(1,x*200)*Math.min(1,(d-x)*60));
const pad=(t,d,fs,g=.035)=>fs.forEach((f,i)=>add(t,d,x=>g*(S(f,x)+S(f*1.004,x)+.3*S(2*f,x))*Math.min(1,x*3)*Math.min(1,(d-x)*3),i%2?.3:-.3));
const rise=(t,d,g=.13)=>{let y=0;add(t,d,x=>{const a=.02+.5*(x/d)**2;y+=a*(ns()-y);return g*y*(x/d)**2})};
const m=n=>440*2**((n-69)/12);
// close-up, then pull out to the wall
for(let i=0;i<5;i++){kick(i*.5,.55);tick(i*.5,.16);tick(i*.5+.25,.06)}rise(.9,1.9);kick(2.9,1);for(let i=0;i<26;i++)tick(3+i*.027,.08);
pad(3.75,4,[45,52,57,64].map(m),.05);kick(3.75,1);pluck(3.75,m(45),.3,1.4);for(let i=0;i<17;i++)tick(3.95+i/15,.06);rise(6,1);kick(7,.9);pluck(7.25,m(81),.2);rise(7.4,.6);
const prog=[[45,57,60,64],[41,57,60,65],[48,55,60,64],[43,55,59,62]];
for(let b=16;b<50;b++){const t=b/2,c=prog[Math.floor((t-8)/2)%4];kick(t);if(b%2)clap(t);hat(t+.25);hat(t+.125,.03,-.3);hat(t+.375,.03,-.3);
 if(b%4===0)pad(t,2,c.slice(1).map(m));[0,.25].forEach(o=>bass(t+o+(o?0:.12),m(c[0]-12+(o?12:0)),.13));[0,.125,.25,.375].forEach((o,i)=>pluck(t+o,m(c[1+(b*4+i*2)%3]+12+(i===3?12:0)),.045,.3,i%2?.5:-.5))}
[8,9,9.5,10,10.5,11,11.5,12,12.25,12.375,12.5,12.625,12.75,12.875].forEach((t,i)=>pluck(t,m(69+[0,3,5,7,10][i%5]),.13,.35));pluck(13,m(81),.2);pluck(13.2,m(88),.13);
for(let i=0;i<19;i++)tick(15+i*.048,.05);for(let i=0;i<9;i++)tick(18.5+i*.048,.05);[16,17,18].forEach(t=>{for(let i=0;i<5;i++)tick(t+i*.03,.1)});pluck(19,m(81),.2);pluck(19.06,m(88),.14);
[21,21.5].forEach((t,i)=>pluck(t,m(76+i*5),.16));for(let i=0;i<30;i++)tick(24+i*.03,.06);rise(24.4,1.1,.17);
kick(25.6,1);pad(25.6,5.3,[60,64,67,72,79].map(m),.045);bass(25.6,m(36),1.3,.2);[60,64,67,72,79].forEach((n,i)=>pluck(25.7+i*.12,m(n+12),.1,1.3));kick(26.5,.7);
[27,27.5,28,28.5].forEach((t,i)=>{pluck(t,m([72,76,79,84][i]),.13,.5);tick(t,.1)});kick(29,1);pluck(29,m(88),.17,1.8);pluck(29,m(72),.14,1.8);
let pk=0;for(let i=0;i<N;i++){const f=Math.min(1,(N-i)/R/.8);l[i]=Math.tanh(l[i]*1.1)*f;r[i]=Math.tanh(r[i]*1.1)*f;pk=Math.max(pk,Math.abs(l[i]),Math.abs(r[i]))}
const b=Buffer.alloc(44+N*4);b.write('RIFF',0);b.writeUInt32LE(36+N*4,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(R,24);b.writeUInt32LE(R*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(N*4,40);
for(let i=0;i<N;i++){b.writeInt16LE(l[i]/pk*.89*32767|0,44+i*4);b.writeInt16LE(r[i]/pk*.89*32767|0,46+i*4)}fs.writeFileSync(process.argv[2],b);
