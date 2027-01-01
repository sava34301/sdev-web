// "Silent Night" (Franz Xaver Gruber, 1818, public domain) on a synthesised music box, new arrangement.
import {studio,m} from './kit-audio.mjs';const A=studio(30),b=.4,t0=.6;
const M=[[67,1.5],[69,.5],[67,1],[64,3],[67,1.5],[69,.5],[67,1],[64,3],[74,2],[74,1],[71,3],[72,2],[72,1],[67,3],[69,2],[69,1],[72,1.5],[71,.5],[69,1],[67,1.5],[69,.5],[67,1],[64,3],[69,2],[69,1],[72,1.5],[71,.5],[69,1],[67,1.5],[69,.5],[67,1],[64,3],[74,2],[74,1],[77,1.5],[74,.5],[71,1],[72,3],[76,3],[72,1.5],[67,.5],[64,1],[67,1.5],[65,.5],[62,1],[60,4]];
let t=t0;for(const [n,d] of M){A.bell(t,m(n+12),.17,2);A.bell(t,m(n+24),.035,1.2);t+=d*b}
const C={C:[48,55,64],G:[43,55,62],F:[41,57,65]},ch='CCCCGGCCFFCCFFCCGGCCCGC'.split('');ch.forEach((c,i)=>{const s=t0+i*3*b;A.pad(s,3*b+.35,C[c].map(m),.032,.3);[0,1,2].forEach(j=>A.pluck(s+j*b,m(C[c][j]+(j?0:0)),.07,.9,j-1?(j-1)*.4:0))});
for(let i=0;i<22;i++)A.bell(9.6+i*.8,m([88,91,96][i%3]),.022,1.2,i%2?.6:-.6);A.save(process.argv[2]);
