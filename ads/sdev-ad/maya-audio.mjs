// Music for the Maya ad: a small music-box tune, 100 bpm.
import {studio,vo,m} from './kit-audio.mjs';const {dur,cues:Q}=vo('maya'),A=studio(dur),b=.6;
const pr=[[48,64,67,72],[45,60,64,69],[41,60,65,69],[43,62,67,71]],mel=[76,79,84,79,76,72,74,76,77,81,84,81,79,74,71,74];
const tune=(a,z,g,beat)=>{for(let i=0,t=a;t<z-.2;i++,t=a+i*b){const c=pr[Math.floor(i/4)%4];if(i%4==0)A.pad(t,Math.min(b*4,z-t),c.slice(1).map(m),.028,.35);A.bell(t,m(mel[i%16]),g,1.3,i%2?.35:-.35);A.pluck(t+b/2,m(c[1+i%3]+12),g*.55,.4,i%2?-.4:.4);A.bass(t,m(c[0]-(i%2?0:12)),b*.5,beat?.16:.07);if(beat){A.kick(t,.45);if(i%2)A.clap(t,.11);A.hat(t+b/2,.045)}}};
const s=Q.sees.s-.15,w=Q.whatif.s-.35,l=Q.l1.s-.45,g=Q.name.s-1.1;
tune(.3,Q.lesson.e-.4,.085,false);A.pad(s-.3,w-s+.3,[38,45,46].map(m),.045,.5);A.kick(s,.9);for(let i=0;i<17;i++)A.tick(Q.english.s-.1+i*.045,.13);for(let i=0;i<17;i++)A.pluck(Q.learning.s+i*.035,m(70-i),.05,.15);
A.pad(w,l-w,[53,57,60,64].map(m),.03,.5);A.bell(Q.whatif.s-.1,m(84),.07,2);A.bell(Q.whatif.e-.1,m(88),.07,2);
tune(l,g-.1,.06,true);A.typing(Q.l1.s-.05,15,11,.1);A.typing(Q.l2.s,14,9,.1);A.typing(Q.l3.s-.1,15,15,.1);A.typing(Q.snow.s-.2,70,24,.06);A.typing(Q.friends.s-.2,72,30,.06);
const r=Q.l3.e+.45;[72,76,79,84].forEach((n,i)=>A.bell(r+i*.07,m(n+12),.12,1.6));A.clap(r,.3);
[0,.45,.9].forEach((d,i)=>A.bell(Q.snow.e+.1+d,m([96,91,88][i]),.1,1.8));[0,.4,.8].forEach((d,i)=>{A.pluck(Q.friends.e+.15+d,m([79,84,88][i]),.16,.7);A.kick(Q.friends.e+.15+d,.5)});A.bell(Q.already.s,m(91),.1,2);A.rise(g-.9,.9,.1);
A.kick(g,1);A.bass(g,m(36),1.4,.18);A.pad(g,dur-g,[48,60,64,67,72].map(m),.038,.5);[60,64,67,72,76].forEach((n,i)=>A.bell(g+.1+i*.12,m(n+12),.08,2));A.bell(Q.tag.e+.1,m(84),.12,2.5);A.bell(Q.tag.e+.25,m(91),.08,2.5);
A.save(process.argv[2],'maya');
