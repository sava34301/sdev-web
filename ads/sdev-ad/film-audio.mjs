// Score for "Three stars": slow and quiet, each country has its own small tune, and they join at the end.
import {studio,vo,m} from './kit-audio.mjs';const {dur,cues:Q}=vo('film'),A=studio(dur),B={s:2.35,m1:Q.send.s+.5,k:Q.tokyo.s-.35,m2:Q.two.e+2.1,o:Q.cairo.s-.35,y:Q.kids.s-.4,z:Q.one.s-.15,g:Q.name.s-1.3};
const bed=(a,z,ch,g=.03)=>{const n=Math.max(1,Math.round((z-a)/3.6)),d=(z-a)/n;for(let i=0;i<n;i++)A.pad(a+i*d,d+.9,ch[i%ch.length].map(m),g,.9)};
const mel=(a,z,ns,st,g,f)=>{for(let i=0,t=a;t<z;i++,t+=st)if(ns[i%ns.length])f(t,m(ns[i%ns.length]),g,i%2?.35:-.35)};const bell=(t,f,g,p)=>A.bell(t,f,g,2.2,p),plk=(t,f,g,p)=>A.pluck(t,f,g,1.2,p);
A.bell(.3,m(69),.09,3);A.bell(1.1,m(76),.07,3);
bed(B.s,B.m1,[[45,57,60,64],[41,57,60,65],[48,55,60,64],[43,55,59,62]]);mel(B.s+.8,B.m1-.5,[69,0,72,76,0,74,72,0],.62,.05,bell);A.typing(Q.some.s+.3,80,22,.05);[76,81,88].forEach((n,i)=>A.bell(Q.three.s-.2+i*.35,m(n),.15,2.6));
A.pad(B.m1,B.k-B.m1+.6,[53,60,65,69].map(m),.035,.6);for(let i=0;i<14;i++)A.pluck(B.m1+.5+i*.17,m([65,69,72,76][i%4]+12*(i/7|0)),.06,.7,i/7-1);
bed(B.k,B.m2,[[45,57,64,69],[43,55,62,67]]);mel(B.k+.8,B.m2-.4,[81,0,76,74,0,69,72,0,74,76],.62,.055,plk);for(let i=0;i<4;i++)A.bell(Q.needn.s-.1+i*.22,m(76+i*3),.07,1.4);A.bell(Q.word.s+1.6,m(81),.08,2.4);A.tick(Q.two.e-.35,.2);[76,81,88,91,93].forEach((n,i)=>A.bell(Q.two.e+.15+i*.2,m(n),.12,2.4));
A.pad(B.m2,B.o-B.m2+.6,[50,57,62,65].map(m),.035,.5);for(let i=0;i<9;i++)A.pluck(B.m2+.2+i*.16,m([86,81,77,74][i%4]),.06,.7,1-i/4.5);
bed(B.o,B.y,[[45,57,61,64],[46,58,62,65]]);mel(B.o+.5,B.y-.4,[69,70,73,0,74,73,70,0],.5,.055,plk);for(let i=0;i<4;i++)A.bell(Q.cairo.s+.7+i*.22,m(73+i*3),.06,1.4);[69,76,81,85,88,93,97].forEach((n,i)=>A.bell(Q.cairo.e+.5+i*.2,m(n),.11,2.4));
[0,.5,1].forEach((d,i)=>{A.kick(B.y+d,.5);A.pluck(B.y+d,m([69,76,81][i]),.14,1.4)});bed(B.y,B.z,[[45,57,60,64]],.035);A.rise(B.z-1.2,1.2,.08);
A.kick(B.z,.9);bed(B.z,B.g,[[41,57,60,65,72],[43,59,62,67,74],[45,60,64,69,76]],.045);mel(B.z+.2,B.g-.3,[69,72,76,81,84,81,76,72,71,74,79,83,86,83,79,74],.31,.045,bell);for(let i=0;i<40;i++)A.bell(B.z+.8+i*.125,m([81,84,88,91,93][i%5]),.018,.9,i%2?.6:-.6);
A.kick(B.g+.2,.8);A.pad(B.g+.1,dur-B.g,[48,55,60,64,67].map(m),.042,.5);[60,64,67,72,76].forEach((n,i)=>A.bell(B.g+.3+i*.14,m(n+12),.08,2.5));A.bell(Q.tag.e+.1,m(84),.11,2.6);
A.save(process.argv[2],'film',1,.5);
