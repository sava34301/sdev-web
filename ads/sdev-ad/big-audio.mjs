// Music for "Small words. Big things.": 120 bpm, every picture change lands on a beat.
import {studio,m} from './kit-audio.mjs';const A=studio(50);const pr=[[40,59,64,67],[36,60,64,67],[43,59,62,67],[38,57,62,66]];
A.pluck(.5,m(88),.07,.5);A.tick(1,.08);A.tick(1.5,.08);A.kick(2,1.1);A.clap(2,.35);A.bass(2,m(28),1.6,.35);A.pad(2,2,[52,59,64,67].map(m),.06,.05);A.rise(3,1,.15);
for(let k=8;k<84;k++){const t=k/2,c=pr[Math.floor((t-4)/2)%4],brk=(t>=12&&t<13)||(t>=19&&t<20)||(t>=29&&t<30)||t>=41.5;if(!brk){A.kick(t);if(k%2)A.clap(t)}A.hat(t+.25);A.hat(t+.125,.03,-.3);A.hat(t+.375,.03,-.3);
 if(k%4==0)A.pad(t,2,c.slice(1).map(m),.035,.2);[.12,.25,.375].forEach((o,j)=>A.bass(t+o,m(c[0]-(j==1?0:12)),.11,.2));[0,.125,.25,.375].forEach((o,j)=>A.pluck(t+o,m(c[1+(k*3+j*2)%3]+12+(j==3?12:0)),.05,.3,j%2?.5:-.5));
 if(t>=13&&k%2==0)A.pluck(t,m([83,86,88,91,88,86,83,79][(k/2)%8]),.09,.9)}
A.typing(4.3,17,15,.12);[6,6.5,7].forEach((t,i)=>{A.pluck(t,m([76,79,88][i]),.2,.7);A.kick(t,.6)});A.typing(10.2,190,68,.05);for(let i=0;i<71;i++)A.pluck(13+4*(i/71)**.45,m([64,67,71,74,76][i%5]+12*(i/24|0)),.03,.2,i%2?.6:-.6);A.rise(16,1,.13);A.kick(17.4,.8);
A.typing(20.2,125,46,.06);[24,26,28].forEach(t=>A.bell(t,m(88),.14,1.5));A.rise(27,1,.1);A.typing(30.9,100,48,.06);for(let i=0;i<7;i++)A.bell(34+i*.125,m([76,79,83,86,88,91,95][i]),.08,.8);A.pluck(36,m(88),.14,1);
[38,39,40,41].forEach((t,i)=>{A.clap(t,.35);A.pluck(t,m([76,79,83,88][i]),.22,.8);A.pluck(t,m([64,67,71,76][i]),.16,.8)});A.rise(41,1,.17);
A.kick(42,1.1);A.bass(42,m(28),1.6,.25);A.pad(42,7.8,[52,59,64,68,71].map(m),.05,.15);[64,68,71,76,80].forEach((n,i)=>A.pluck(42.1+i*.12,m(n+12),.12,1.3));A.kick(42.9,.7);A.kick(45.5,.8);A.bell(45.5,m(88),.14,2.5);A.bell(46.6,m(95),.08,2.5);
A.save(process.argv[2]);
