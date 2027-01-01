// Music for "Hello, human": lonely and electronic until the computer learns to listen, then warm. 96 bpm after that.
import {studio,vo,m} from './kit-audio.mjs';const {dur,cues:Q}=vo('hello'),A=studio(dur),b=.625;
for(let i=0;i<3;i++)A.tick(i*.4+.1,.1);A.pluck(Q.hi.s-.75,m(76),.08,.4);A.pluck(Q.hi.s-.65,m(83),.08,.5);
A.pad(.5,Q.brackets.s-.5,[38,45,53].map(m),.035,1.5);for(let t=Q.years.s,i=0;t<Q.years.e-.4;t+=.1,i++)A.tick(t,.06);A.bell(Q.hard.s-.4,m(62),.05);
A.pad(Q.brackets.s-.3,Q.error.s-Q.brackets.s,[37,38,44].map(m),.05,.8);for(let i=0;i<14;i++)A.kick(Q.brackets.s+i*.075,.22);for(let i=0;i<22;i++)A.tick(Q.semis.s+i*.05,.12);for(let i=0;i<15;i++)A.kick(Q.english.s+i*.09,.3);A.rise(Q.brackets.s,Q.english.e-Q.brackets.s,.12);A.typing(Q.dot.s-.15,25,28,.09);
A.buzz(Q.error.s-.04,.75,.12);A.kick(Q.error.s-.04,1);
A.pad(Q.sorry.s-.6,Q.listen.s-Q.sorry.s+.6,[50,57,62,65].map(m),.03,.7);A.bell(Q.sorry.s-.4,m(77),.05,2);A.bell(Q.sorry.e+.2,m(74),.05,2);A.rise(Q.listen.s-.9,.7,.1);
const t0=Q.listen.s-.2,end=Q.name.s-1.1,pr=[[50,62,66,69],[47,59,62,66],[43,59,62,67],[45,61,64,69]];A.kick(t0,1);A.bell(t0,m(86),.1,2);
for(let i=0,t=t0;t<end-.3;i++,t=t0+i*b){const c=pr[Math.floor(i/4)%4],full=t>Q.write.s-.4&&t<Q.anymore.s-.5;if(i%4==0)A.pad(t,b*4,c.slice(1).map(m),.032,.4);if(full){A.kick(t,.55);if(i%2)A.clap(t,.14);A.hat(t+b/2,.05);A.hat(t+b/4,.02,-.3);A.bass(t,m(c[0]-12),b*.45,.2);A.bass(t+b*.5,m(c[0]),b*.3,.14)}
 [0,.25,.5,.75].forEach((o,j)=>A.pluck(t+o*b,m(c[1+(i+j*2)%3]+12+(j==2?12:0)),full?.05:.035,.45,j%2?.5:-.5))}
A.typing(Q.write.s+.7,43,20,.08);A.typing(Q.orbg.s+.9,42,20,.08);A.typing(Q.led.s+.2,125,46,.05);A.typing(Q.draw.s+.1,190,85,.05);
[[Q.maya.s,81],[Q.mayabg.s,81],[Q.langs.s+.7,78],[Q.langs.s+2.05,81],[Q.langs.s+3.4,86]].forEach(([t,n])=>{A.pluck(t-.05,m(n),.13,.8);A.pluck(t+.03,m(n+7),.09,.8)});for(let i=0;i<26;i++)A.pluck(Q.n26.s-.12+i*.03,m([62,66,69,74][i%4]+(i>>3)*12),.04,.25,i%2?.4:-.4);
A.bell(Q.ledon.s+.25,m(90),.16,2);for(let i=0;i<36;i++)A.pluck(Q.drawn.s-.2+1.9*(.5+.5*Math.sin(Math.PI*(i/35-.5))),m([62,66,69,74,78][i%5]+12*(i/12|0)),.04,.35,i%2?.5:-.5);
A.kick(Q.likeyou.s-.12,.9);A.bell(Q.likeyou.s-.12,m(86),.1,2.5);A.rise(end-1,1,.1);
A.kick(end,1);A.bass(end,m(38),1.4,.18);A.pad(end,dur-end,[50,57,62,66,74].map(m),.04,.5);[62,66,69,74,78].forEach((n,i)=>A.bell(end+.1+i*.12,m(n+12),.07,2));A.bell(Q.tag.e+.1,m(86),.12,2.5);A.bell(Q.tag.e+.25,m(93),.07,2.5);
A.save(process.argv[2],'hello');
