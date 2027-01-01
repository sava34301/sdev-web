// Bright, light music for the lesson: 104 bpm.
import {studio,vo,m} from './kit-audio.mjs';const {cues:Q,dur}=vo('learn'),g=Q.try.e+.25,D=Math.max(dur,g+4.5),A=studio(D),b=60/104,pr=[[48,60,64,67],[43,59,62,67],[45,60,64,69],[41,60,65,69]];
for(let i=0,t=.2;t<g-.2;i++,t=.2+i*b){const c=pr[Math.floor(i/4)%4],on=t>Q.w1.s-.4;if(i%4==0)A.pad(t,Math.min(b*4,g-t),c.slice(1).map(m),.025,.3);[0,.5].forEach((o,j)=>A.pluck(t+o*b,m(c[1+(i*2+j)%3]+12),.055,.4,j?.4:-.4));if(on){A.kick(t,.42);if(i%2)A.clap(t,.09);A.hat(t+b/2,.04);A.bass(t,m(c[0]-12+(i%2?12:0)),b*.45,.13)}}
['w1','w2','w3','w4','w5'].forEach((k,i)=>{A.bell(Q[k].s-.3,m([72,76,79,84,88][i]),.12,1.6);A.kick(Q[k].s-.3,.6)});A.typing(Q.w1b.s,12,14,.1);A.typing(Q.w2b.s-.4,40,30,.07);A.typing(Q.w3.e-.1,78,34,.06);A.typing(Q.w4.e-.3,70,30,.07);A.typing(Q.w5b.s-.3,50,30,.07);A.typing(Q.all.s-.1,190,46,.05);
[[Q.w1b.e+.1,84],[Q.w2b.e+.1,84],[Q.win.s-.1,88],[Q.r42.s-.1,91]].forEach(([t,n])=>{A.pluck(t,m(n),.15,.8);A.pluck(t+.08,m(n+7),.1,.8)});A.pluck(Q.lose.s-.1,m(67),.14,.6);A.pluck(Q.lose.s,m(63),.12,.7);[0,.28,.56].forEach((d,i)=>A.pluck(Q.w4b.e+.1+d,m(79+i*4),.14,.7));
const r=Math.max(Q.all2.e+.1,Q.all.s-.1+190/46+.2);[0,.45,.9].forEach((d,i)=>A.pluck(r+d,m([84,88,79][i]),.15,.8));const d=(Q.five.e-Q.five.s)/5;for(let i=0;i<5;i++)A.bell(Q.five.s+i*d,m([72,76,79,84,88][i]),.09,1.2);
A.kick(g,1);A.bass(g,m(36),1.3,.18);A.pad(g,D-g,[48,60,64,67,72].map(m),.04,.3);[60,64,67,72,76].forEach((n,i)=>A.bell(g+.1+i*.12,m(n+12),.08,2));A.bell(g+1.9,m(91),.1,2);
A.save(process.argv[2],'learn');
