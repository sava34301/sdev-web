// Shared helpers for the sdev ads. Everything is a pure function of the time t, so any frame can be drawn on its own.
const $=i=>document.getElementById(i),cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),lerp=(a,b,p)=>a+(b-a)*p,P=(t,s,d)=>cl((t-s)/d);
const out=p=>1-(1-p)**4,io=p=>p<.5?8*p**4:1-(-2*p+2)**4/2,back=p=>1+2.9*(p-1)**3+1.9*(p-1)**2,rnd=s=>{const x=Math.sin(s*127.1+11.7)*43758.5;return x-Math.floor(x)};
const KW=new Set('set to say if is end for each in while use board setup loop turn on off wait make an output нека е ако кажи докато за всеки в иначе hablar 言う قل'.split(' '));
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
const hl=s=>[...s.matchAll(/("[^"]*"?)|(#[^\n]*)|([\p{L}_]+)|(\d+)|([\s\S])/gu)].map(m=>m[1]?`<span class=s>${esc(m[1])}</span>`:m[2]?`<span class=c>${m[2]}</span>`:m[3]?(KW.has(m[3])?`<span class=k>${m[3]}</span>`:m[3]):m[4]?`<span class=n>${m[4]}</span>`:esc(m[0])).join('');
const N=(s,t,t0,cps)=>Math.floor(cl((t-t0)*cps,0,s.length));
function code(el,s,n,cur=true){const k=s+n+cur;if(el._k===k)return;el._k=k;el.innerHTML=hl(s.slice(0,n))+(cur?'<i class=cur></i>':'')}
function html(el,s){if(el._h!==s){el._h=s;el.innerHTML=s}}
const rich=s=>s.replace(/\*(.+?)\*/g,'<span class=serif style="font-size:1.1em">$1</span>');
// words rise in one after another
function rise(el,s,t,t0,g=.09,d=.35){if(el._r!==s){el._r=s;el.innerHTML=s.split('|').map(l=>l.split(' ').map(w=>`<span class="w${/^\*/.test(w)?' serif':''}">${w.replace(/\*/g,'')}</span>`).join(' ')).join('<br>');el._w=[...el.querySelectorAll('.w')]}
 el._w.forEach((w,i)=>{const p=P(t,t0+i*g,d);w.style.opacity=p>0?1:0;w.style.transform=`translateY(${(1-out(p))*60}px)`})}
function pop(el,t,t0,d=.32,from=.6){const p=P(t,t0,d);el.style.opacity=p>0?1:0;el.style.transform=`scale(${from+(1-from)*back(p)})`}
function fade(el,t,a,b,d=.25){el.style.opacity=out(P(t,a,d))*(1-P(t,b-d,d))}
function show(list,t){const on={};list.forEach(([k,a,b])=>{on[k]=on[k]||(t>=a&&t<b)});for(const k in on)$(k).style.display=on[k]?'block':'none'}
// line drawing from sdev's own output
function sketch(svg,L,w,color='#c8ff29'){const x=L.flatMap(l=>[l[0],l[2]]),y=L.flatMap(l=>[l[1],l[3]]),p=w,a=Math.min(...x)-p,b=Math.min(...y)-p;svg.setAttribute('viewBox',`${a} ${b} ${Math.max(...x)-a+p} ${Math.max(...y)-b+p}`);svg.innerHTML=L.map(()=>`<line stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`).join('');svg._L=L;const len=L.map(l=>Math.hypot(l[2]-l[0],l[3]-l[1]));svg._c=len.reduce((c,v)=>[...c,c.at(-1)+v],[0])}
function draw(svg,p){const T=svg._c.at(-1)*p;[...svg.children].forEach((e,i)=>{const l=svg._L[i],a=svg._c[i],q=cl((T-a)/(svg._c[i+1]-a));e.style.display=q>0?'':'none';e.setAttribute('x1',l[0]);e.setAttribute('y1',l[1]);e.setAttribute('x2',lerp(l[0],l[2],q));e.setAttribute('y2',lerp(l[1],l[3],q))})}
// closing logo
function endCard(el){el.innerHTML=`<svg viewBox="0 0 32 32" style="position:absolute;top:200px;width:420px;height:420px;overflow:visible"><path d="M21 10.5h-6.5a2.9 2.9 0 0 0 0 5.8h3a2.9 2.9 0 0 1 0 5.8H11" fill="none" stroke="#f7f6f2" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><rect width="3.4" height="3.4" rx=".7" fill="#c8ff29"/></svg><div class="abs big" style="left:870px;top:285px;font-size:260px;line-height:.95">sdev</div><div class="abs big mid" style="top:660px;font-size:100px;line-height:1.2;font-weight:700"></div><div class="abs mono mid" style="top:850px;font-size:50px;color:var(--lime)">web.sdev.codes</div>`}
function end(el,t,t0,tag,tagAt,urlAt){const [svg,nm,tg,url]=el.children,sp=svg.children[0],sq=svg.children[1],mv=io(P(t,t0+.8,.45));svg.style.left=lerp(750,470,mv)+'px';const len=sp.getTotalLength(),p=io(P(t,t0+.05,.6)),pt=sp.getPointAtLength(len*p),st=out(P(t,t0+.6,.3));sp.style.strokeDasharray=len;sp.style.strokeDashoffset=len*(1-p);sp.style.opacity=t>t0+.05?1:0;sq.setAttribute('x',lerp(pt.x-1.7,20.6,st));sq.setAttribute('y',lerp(pt.y-1.7,19.4,st)-Math.sin(Math.PI*st)*3);
 const g=out(P(t,t0+.9,.4));nm.style.clipPath=`inset(-20% ${100-110*g}% -20% 0)`;nm.style.transform=`translateX(${(1-g)*-80}px)`;rise(tg,tag,t,tagAt,.1);const q=out(P(t,urlAt,.35));url.style.opacity=q;url.style.transform=`translateY(${30*(1-q)}px)`}
const loadFonts=async()=>{for(const f of['800 50px "Bricolage Grotesque"','700 50px "Bricolage Grotesque"','italic 50px "Instrument Serif"','500 50px "Geist Mono"','700 50px Caveat'])await document.fonts.load(f,'aжЖśăčğőñ');await document.fonts.load('500 50px "Geist Mono"','abc');await document.fonts.load('500 50px "JetBrains Mono"','αжλ');await document.fonts.ready};
function start(){window.ready=loadFonts().then(()=>{render(0);return true});if(!location.hash.includes('render'))ready.then(()=>{const s=performance.now();(function f(){render(((performance.now()-s)/1000)%DUR);requestAnimationFrame(f)})()})}
// 7 star positions, a star shape and small helpers used by the film and the shorts
const STAR='M0,-50 C5,-12 12,-5 50,0 C12,5 5,12 0,50 C-5,12 -12,5 -50,0 C-12,-5 -5,-12 0,-50Z';
const pix=(el,rows,s,ox,oy,col)=>{const c=[];rows.forEach((r,y)=>[...r].forEach((ch,x)=>{if(col[ch]){const d=document.createElement('i');d.style.cssText=`position:absolute;width:${s+.5}px;height:${s+.5}px;left:${ox+x*s}px;top:${oy+y*s}px;background:${col[ch]}`;el.append(d);d._x=x;d._y=y;c.push(d)}}));return c};
