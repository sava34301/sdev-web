import {studio,m} from './kit-audio.mjs';const A=studio(6),v=process.argv[3]||'b1',k={b1:0,b2:3,b3:-2}[v];
A.pad(0,2.5,[52,59,64].map(n=>m(n+k)),.03,.4);A.typing(.25,{b1:24,b2:28,b3:17}[v],v=='b2'?17:16,.12);A.rise(1.5,.9,.14);A.kick(2.4,1.1);A.clap(2.4,.3);A.bass(2.4,m(28+k),1.2,.3);[76,80,83,88].forEach((n,i)=>A.pluck(2.4+i*.06,m(n+k),.18,.9));A.pad(2.4,1.6,[52,59,64,68].map(n=>m(n+k)),.05,.1);
A.kick(3.75,.9);A.pad(3.75,2.25,[52,59,64,68,71].map(n=>m(n+k)),.05,.15);[64,68,71,76].forEach((n,i)=>A.bell(3.8+i*.1,m(n+12+k),.1,1.6));A.bell(4.55,m(88+k),.1,1.4);A.save(process.argv[2]);
