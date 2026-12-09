/* Thai fund backtest engine: pure calculations shared by index.html and the Node test (scripts/test_thai_funds_backtest.js).
   Optimizer math is ported from the ETF/Thai page (index.html): Ledoit-Wolf shrinkage, projected-gradient min-variance,
   max Sharpe, risk parity (ERC), HRP, Rockafellar-Uryasev mean-CVaR, max diversification. The changes here: every
   optimizer takes per-fund min/max bounds ({lo,hi}) instead of one cap, and min max-drawdown is new. */
(function(root){
"use strict";
const E = {};
const YR = 365.25*864e5;

/* ---------- series ----------
   grid = {dates:[...'YYYY-MM-DD'], ts:[...ms]}. A fund series = {s, e, v} with v[i-s] the value at grid index i (s..e). */
E.periodKey = (d,mode) => mode==='M' ? d.slice(0,7) : mode==='Q' ? d.slice(0,4)+'Q'+Math.floor((+d.slice(5,7)-1)/3) : mode==='Y' ? d.slice(0,4) : null;
E.at = (s,i) => (i>=s.s && i<=s.e) ? s.v[i-s.s] : null;
E.idxOnOrBefore = (dates, d) => { let lo=0, hi=dates.length-1, r=-1; while(lo<=hi){ const m=(lo+hi)>>1; if(dates[m]<=d){ r=m; lo=m+1; } else hi=m-1; } return r; };
/* Portfolio value (starts at 100) from grid index a to b. w sums to 1. Rebalance to w at the last point of each period
   (mode 'M','Q','Y'); 'N' = buy and hold. */
E.simulate = function(grid, series, w, a, b, mode){
  const n=w.length, out=new Float64Array(b-a+1);
  let units=w.map((x,j)=>x*100/E.at(series[j],a)); out[0]=100;
  for(let i=a+1;i<=b;i++){
    let V=0; for(let j=0;j<n;j++) if(units[j]) V+=units[j]*E.at(series[j],i);
    out[i-a]=V;
    if(mode && mode!=='N' && i<b && E.periodKey(grid.dates[i],mode)!==E.periodKey(grid.dates[i+1],mode)) units=w.map((x,j)=>x*V/E.at(series[j],i));
  }
  return out;
};
E.commonRange = function(series){ let a=-Infinity, b=Infinity; for(const s of series){ a=Math.max(a,s.s); b=Math.min(b,s.e); } return [a,b]; };
E.covers = (s,a,b) => s && s.s<=a && s.e>=b;

/* ---------- stats on a value path P over grid indices a..a+P.length-1 ---------- */
E.cagr = (t0,t1,v0,v1) => { const y=(t1-t0)/YR; return y>0 ? Math.pow(v1/v0,1/y)-1 : null; };
E.years = (t0,t1) => (t1-t0)/YR;
E.maxDD = function(dates, P, a){ // dates indexed by grid index; returns depth (<=0) with peak, trough and recovery dates
  let pk=P[0], pi=0, dd=0, peak=0, trough=0;
  for(let i=1;i<P.length;i++){ if(P[i]>pk){ pk=P[i]; pi=i; } const x=P[i]/pk-1; if(x<dd){ dd=x; peak=pi; trough=i; } }
  let rec=-1; if(dd<0) for(let i=trough+1;i<P.length;i++) if(P[i]>=P[peak]){ rec=i; break; }
  return {dd, peak:dates[a+peak], trough:dates[a+trough], rec: rec>=0 ? dates[a+rec] : null};
};
E.ddPath = P => { let pk=-Infinity; return Array.from(P, v=>{ if(v>pk) pk=v; return v/pk-1; }); };
E.stdev = x => { const n=x.length; if(n<2) return null; let m=0; for(const v of x) m+=v; m/=n; let q=0; for(const v of x) q+=(v-m)*(v-m); return Math.sqrt(q/(n-1)); };
/* Period returns used for volatility, Sharpe and CVaR. Annual mode ('db'): calendar-year returns between the YYYY-12-31
   points only. Daily mode: every step. */
E.periodRets = function(dates, P, a, kind){
  const r=[];
  if(kind==='db'){ let last=-1; for(let i=0;i<P.length;i++) if(dates[a+i].endsWith('-12-31')){ if(last>=0) r.push(P[i]/P[last]-1); last=i; } }
  else for(let i=1;i<P.length;i++) r.push(P[i]/P[i-1]-1);
  return r;
};
E.cvar = (r,alpha) => { if(!r.length) return null; const s=r.slice().sort((x,y)=>x-y), k=Math.max(1,Math.ceil((1-alpha)*s.length)); let c=0; for(let i=0;i<k;i++) c+=s[i]; return c/k; };
E.stats = function(grid, P, a, kind, ppy, rf, alpha){
  const b=a+P.length-1, g=E.cagr(grid.ts[a],grid.ts[b],P[0],P[P.length-1]);
  const r=E.periodRets(grid.dates,P,a,kind), f=kind==='db'?1:ppy, sd=E.stdev(r), vol=sd==null?null:sd*Math.sqrt(f);
  return {cagr:g, vol, sharpe: (g!=null && vol) ? (g-rf)/vol : null, dd:E.maxDD(grid.dates,P,a), cvar:E.cvar(r,alpha||0.95), nRets:r.length,
          total:P[P.length-1]/P[0]-1, years:E.years(grid.ts[a],grid.ts[b])};
};

/* ---------- optimizer math (ported from index.html) ---------- */
E.covMatrix = function(R){ const T=R.length, n=R[0].length, mu=new Array(n).fill(0);
  for(const r of R) for(let j=0;j<n;j++) mu[j]+=r[j]/T;
  const S=[...Array(n)].map(()=>new Array(n).fill(0));
  for(const r of R) for(let i=0;i<n;i++){ const di=r[i]-mu[i]; for(let j=i;j<n;j++) S[i][j]+=di*(r[j]-mu[j]); }
  for(let i=0;i<n;i++) for(let j=i;j<n;j++){ S[i][j]/=(T-1); S[j][i]=S[i][j]; }
  return {mu,S}; };
E.ledoitWolf = function(R, mu, S){ const T=R.length, n=S.length; let m=0; for(let i=0;i<n;i++) m+=S[i][i]; m/=n;
  let d2=0; for(let i=0;i<n;i++) for(let j=0;j<n;j++){ const x=S[i][j]-(i===j?m:0); d2+=x*x; }
  let b2=0; for(const r of R){ const x=r.map((v,j)=>v-mu[j]); let s=0; for(let i=0;i<n;i++) for(let j=0;j<n;j++){ const y=x[i]*x[j]-S[i][j]; s+=y*y; } b2+=s; }
  b2/=T*T; b2=Math.min(b2,d2); const delta = d2>0 ? b2/d2 : 1;
  return {C:S.map((row,i)=>row.map((v,j)=>delta*(i===j?m:0)+(1-delta)*v)), delta}; };
E.ledoitWolfCC = function(R, mu){ const T=R.length, n=mu.length, z=()=>[...Array(n)].map(()=>new Array(n).fill(0));
  const X=R.map(r=>r.map((v,j)=>v-mu[j])), S=z(), P=z(), TH=z();
  for(const x of X) for(let i=0;i<n;i++) for(let j=0;j<n;j++) S[i][j]+=x[i]*x[j]/T;
  const sd=S.map((r,i)=>Math.sqrt(r[i]));
  let rbar=0; for(let i=0;i<n;i++) for(let j=i+1;j<n;j++) rbar+=S[i][j]/(sd[i]*sd[j]||1); rbar = n>1 ? 2*rbar/(n*(n-1)) : 0;
  const F=S.map((r,i)=>r.map((v,j)=>i===j?v:rbar*sd[i]*sd[j]));
  for(const x of X) for(let i=0;i<n;i++){ const a=x[i]*x[i]-S[i][i]; for(let j=0;j<n;j++){ const y=x[i]*x[j]-S[i][j]; P[i][j]+=y*y/T; TH[i][j]+=a*y/T; } }
  let pi=0, rho=0, gam=0;
  for(let i=0;i<n;i++) for(let j=0;j<n;j++){ pi+=P[i][j]; gam+=(F[i][j]-S[i][j])**2; if(i===j) rho+=P[i][i]; else rho+=rbar/2*(Math.sqrt(S[j][j]/S[i][i])*TH[i][j]+Math.sqrt(S[i][i]/S[j][j])*TH[j][i]); }
  const delta = gam>0 ? Math.max(0,Math.min(1,(pi-rho)/gam/T)) : 1;
  return {C:S.map((r,i)=>r.map((v,j)=>delta*F[i][j]+(1-delta)*v)), delta, rbar}; };
const mv=(A,x)=>A.map(r=>r.reduce((s,v,j)=>s+v*x[j],0)); E.mv=mv;
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0); E.dot=dot;
/* Projection onto {sum w = 1, lo_i <= w_i <= hi_i} (generalizes projCapSimplex). */
E.projBox = function(v, B){ const n=v.length; let lo=Infinity, hi=-Infinity;
  for(let i=0;i<n;i++){ lo=Math.min(lo,v[i]-B.hi[i]); hi=Math.max(hi,v[i]-B.lo[i]); } lo-=1; hi+=1;
  const f=t=>{ let s=0; for(let i=0;i<n;i++) s+=Math.min(B.hi[i],Math.max(B.lo[i],v[i]-t)); return s; };
  for(let k=0;k<100;k++){ const t=(lo+hi)/2; if(f(t)>1) lo=t; else hi=t; }
  const t=(lo+hi)/2; return v.map((x,i)=>Math.min(B.hi[i],Math.max(B.lo[i],x-t))); };
E.bounds = function(n, lo, hi){ // arrays of fractions; repaired so a feasible point exists
  lo=lo.map(x=>Math.max(0,Math.min(1,x||0))); hi=hi.map((x,i)=>Math.max(lo[i],Math.min(1,x==null?1:x)));
  const msgs=[]; let sl=lo.reduce((a,b)=>a+b,0), sh=hi.reduce((a,b)=>a+b,0);
  if(sl>1){ lo=lo.map(x=>x/sl); msgs.push('The minimum weights add up to more than 100%, so they were scaled down to fit.'); }
  if(sh<1){ hi=hi.map(()=>1); msgs.push('The maximum weights add up to less than 100%, so the caps were lifted.'); }
  return {lo,hi,msgs}; };
function maxEig(A){ let x=A.map(()=>1), l=0; for(let k=0;k<60;k++){ const y=mv(A,x); l=Math.sqrt(dot(y,y)); x=y.map(v=>v/(l||1)); } return l; }
E.minVar = function(C, B, tilt){ const n=C.length, L=2*maxEig(C)||1; let w=E.projBox(new Array(n).fill(1/n),B);
  for(let k=0;k<4000;k++){ const g=mv(C,w).map((v,i)=>2*v-(tilt?tilt[i]:0)); const nw=E.projBox(w.map((x,i)=>x-g[i]/L),B); let d=0; for(let i=0;i<n;i++) d=Math.max(d,Math.abs(nw[i]-w[i])); w=nw; if(d<1e-10) break; }
  return w; };
E.maxRatio = function(C, num, rf, B, starts){ const f=w=>(dot(num,w)-rf)/Math.sqrt(dot(w,mv(C,w)));
  let best=null, bf=-Infinity;
  for(const w0 of starts){ let w=E.projBox(w0,B), fw=f(w), step=0.5;
    for(let k=0;k<3000 && step>1e-9;k++){ const Cw=mv(C,w), s2=dot(w,Cw), s=Math.sqrt(s2), e=dot(num,w)-rf;
      const g=num.map((m,i)=>(m*s - e*Cw[i]/s)/s2); const nw=E.projBox(w.map((x,i)=>x+step*g[i]),B), fn=f(nw);
      if(fn>fw+1e-14){ w=nw; fw=fn; step*=1.2; } else step*=0.5; }
    if(fw>bf){ bf=fw; best=w; } }
  return best; };
E.riskParity = function(C){ const n=C.length; let x=C.map((r,i)=>1/Math.sqrt(r[i]));
  for(let it=0;it<500;it++){ let mx=0;
    for(let i=0;i<n;i++){ let c=0; for(let j=0;j<n;j++) if(j!==i) c+=C[i][j]*x[j]; const nx=(-c+Math.sqrt(c*c+4*C[i][i]*(1/n)))/(2*C[i][i]); mx=Math.max(mx,Math.abs(nx-x[i])); x[i]=nx; }
    if(mx<1e-12) break; }
  const s=x.reduce((a,b)=>a+b,0); return x.map(v=>v/s); };
E.hrp = function(C){ const n=C.length; const sd=C.map((r,i)=>Math.sqrt(r[i]));
  const dist=C.map((r,i)=>r.map((v,j)=>Math.sqrt(Math.max(0,0.5*(1-v/(sd[i]*sd[j]))))));
  const dd=dist.map((ri)=>dist.map((rj)=>Math.sqrt(ri.reduce((s,v,k)=>s+(v-rj[k])**2,0))));
  let clusters=[...Array(n)].map((_,i)=>({items:[i]}));
  const cd=(A,Bc)=>{ let m=Infinity; for(const a of A.items) for(const b of Bc.items) m=Math.min(m,dd[a][b]); return m; };
  while(clusters.length>1){ let bi=0,bj=1,bm=Infinity;
    for(let i=0;i<clusters.length;i++) for(let j=i+1;j<clusters.length;j++){ const d=cd(clusters[i],clusters[j]); if(d<bm){ bm=d; bi=i; bj=j; } }
    const merged={items:[...clusters[bi].items,...clusters[bj].items], l:clusters[bi], r:clusters[bj]};
    clusters=clusters.filter((_,k)=>k!==bi&&k!==bj); clusters.push(merged); }
  const order=[]; (function walk(c){ if(c.l){ walk(c.l); walk(c.r); } else order.push(c.items[0]); })(clusters[0]);
  const w=new Array(n).fill(1);
  const cv=items=>{ const iv=items.map(i=>1/C[i][i]); const s=iv.reduce((a,b)=>a+b,0); const ww=iv.map(v=>v/s); let v=0; items.forEach((i,a)=>items.forEach((j,b)=>{ v+=ww[a]*ww[b]*C[i][j]; })); return v; };
  let stack=[order];
  while(stack.length){ const nxt=[]; for(const c of stack){ if(c.length<2) continue; const h=c.length>>1, L=c.slice(0,h), R=c.slice(h); const vl=cv(L), vr=cv(R), a=1-vl/(vl+vr); L.forEach(i=>w[i]*=a); R.forEach(i=>w[i]*=1-a); nxt.push(L,R); } stack=nxt; }
  return w; };
E.meanCVaR = function(R, alpha, B, target, iters, w0){ const T=R.length, n=R[0].length, k=Math.max(1,Math.ceil((1-alpha)*T));
  const mud=new Array(n).fill(0); for(const r of R) for(let j=0;j<n;j++) mud[j]+=r[j]/T;
  let w=E.projBox(w0||new Array(n).fill(1/n),B), best=w, bf=Infinity; const pen=400, L=new Float64Array(T), idx=new Uint32Array(T);
  for(let it=0;it<iters;it++){
    for(let t=0;t<T;t++){ const r=R[t]; let s=0; for(let j=0;j<n;j++) s+=r[j]*w[j]; L[t]=-s; idx[t]=t; }
    idx.sort((a,b)=>L[b]-L[a]);
    const g=new Array(n).fill(0); let cv=0;
    for(let q=0;q<k;q++){ const t=idx[q], r=R[t]; cv+=L[t]; for(let j=0;j<n;j++) g[j]-=r[j]/k; }
    cv/=k; const short = target==null ? 0 : Math.max(0, target-dot(mud,w));
    const f=cv+pen*short; if(f<bf){ bf=f; best=w; }
    if(short>0) for(let j=0;j<n;j++) g[j]-=pen*mud[j];
    const gn=Math.sqrt(dot(g,g))||1, step=0.06/Math.sqrt(it+1);
    w=E.projBox(w.map((x,j)=>x-step*g[j]/gn),B); }
  return best; };
E.mulberry32 = function(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; };
/* New: minimize the backtest's maximum drawdown (path-dependent, so a seeded local search over the bounded simplex:
   pairwise weight transfers with a shrinking step, from several starting portfolios). Ties go to the higher end value. */
E.minMaxDD = function(pathFn, B, starts, iters, seed){
  const rnd=E.mulberry32(seed||7), n=B.lo.length;
  const score=w=>{ const P=pathFn(w); let pk=P[0], dd=0; for(let i=1;i<P.length;i++){ if(P[i]>pk) pk=P[i]; const x=P[i]/pk-1; if(x<dd) dd=x; } return -dd - 1e-6*Math.log(P[P.length-1]/P[0]); };
  let best=null, bf=Infinity;
  for(const w0 of starts){ let w=E.projBox(w0,B), f=score(w);
    for(let k=0;k<iters;k++){ const step=0.3*Math.pow(0.002/0.3,k/iters);
      const i=Math.floor(rnd()*n); let j=Math.floor(rnd()*(n-1)); if(j>=i) j++;
      const d=step*rnd(); const nw=w.slice(); nw[i]+=d; nw[j]-=d; const p=E.projBox(nw,B); const fp=score(p);
      if(fp<f){ w=p; f=fp; } }
    if(f<bf){ bf=f; best=w; } }
  return best; };

root.ENGINE = E;
if(typeof module!=='undefined') module.exports=E;
})(typeof window!=='undefined' ? window : globalThis);

/* ---------- data assembly (fund database first, daily feed only after it) ---------- */
(function(E){
"use strict";
/* Grid for the database mode: one point per year-end from (first year - 1)-12-31 to the last database year-end, then every
   daily NAV date after that year-end (the extension). */
E.dbGrid = function(years, dailyDates){
  const ye=[]; for(let y=years[0]-1;y<=years[years.length-1];y++) ye.push(y+'-12-31');
  const last=ye[ye.length-1], ext=(dailyDates||[]).filter(d=>d>last), dates=ye.concat(ext);
  return {dates, ts:dates.map(d=>Date.parse(d+'T00:00:00Z')), nYE:ye.length, lastYE:last, extFrom:(dailyDates||[]).length-ext.length};
};
/* One fund in database mode. yr = calendar-year returns in percent (null = none). daily = {s,e,v} on dailyDates or null.
   Uses the most recent unbroken run of calendar years. Daily NAVs are used only after the last database year-end, as ratios
   chained onto the database value, so they never replace a database number. */
E.dbSeries = function(yr, years, grid, opt){
  opt=opt||{}; const info={};
  let j1=-1; for(let j=yr.length-1;j>=0;j--) if(yr[j]!=null){ j1=j; break; }
  let j0=j1; if(j1>=0){ while(j0>0 && yr[j0-1]!=null) j0--; for(let j=0;j<j0-1;j++) if(yr[j]!=null){ info.gap=years[j]+'–'+years[j0-2]; break; } }
  if(j1>=0 && opt.incYear && opt.dropLaunch && years[j0]===opt.incYear){ info.launchDropped=years[j0]; j0++; }
  if(j1>=0 && opt.incYear && years[j0]<opt.incYear) info.beforeLaunch=true;
  const vals={}; let s=null, e=null;
  if(j1>=j0 && j1>=0){ s=j0; let v=100; vals[s]=v; for(let k=j0;k<=j1;k++){ v*=1+yr[k]/100; vals[k+1]=v; } e=j1+1; info.first=years[j0]; info.last=years[j1]; }
  const lastIdx=grid.nYE-1, d=opt.daily;
  if(d && (e===lastIdx || e===null)){
    const ia=grid.extFrom-1; // daily index of the last daily date on or before the last database year-end
    let base, start;
    if(e===lastIdx){ if(d.s<=ia && d.e>=ia){ base=vals[e]/d.v[ia-d.s]; start=ia+1; } }
    else if(d.s<=ia && d.e>=ia){ s=lastIdx; vals[s]=100; base=100/d.v[ia-d.s]; start=ia+1; info.dailyOnly=true; }
    else if(d.s>ia){ base=null; start=d.s; info.dailyOnly=true; info.newFund=true; }
    if(start!==undefined && d.e>=start){
      for(let i=start;i<=d.e;i++){ const g=grid.nYE+(i-grid.extFrom); if(base===null){ base=100/d.v[i-d.s]; s=g; } vals[g]=base*d.v[i-d.s]; e=g; }
      info.ext=true;
    }
  }
  if(s===null || e===null || e<=s) return {s:0,e:-1,v:[],info,empty:true};
  const v=new Float64Array(e-s+1); for(let i=s;i<=e;i++) v[i-s]=vals[i];
  return {s,e,v,info};
};
E.constSeries = grid => ({s:0, e:grid.dates.length-1, v:new Float64Array(grid.dates.length).fill(100), info:{}});
/* Buy-and-hold portfolio return over the database's trailing window (exact when no rebalancing happens inside it).
   tr = per-fund trailing returns in percent; ann = true if the database figure is annualized (3Y, 5Y, 10Y). */
E.trailingBH = function(tr, w, n, ann){ let g=0; for(let i=0;i<w.length;i++){ if(!w[i]) continue; if(tr[i]==null) return null; g+=w[i]*(ann?Math.pow(1+tr[i]/100,n):1+tr[i]/100); }
  return {ret:g-1, annRet: n>1 ? Math.pow(g,1/n)-1 : (n===1 ? g-1 : null)}; };
})(globalThis.ENGINE || module.exports);
