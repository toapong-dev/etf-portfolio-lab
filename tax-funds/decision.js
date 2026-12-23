/* Pure, deterministic comparison engine. All values THB, rates annual decimal. No network or storage. */
(function(root){
"use strict";
const num=x=>Number.isFinite(+x)?+x:0, positive=x=>Math.max(0,num(x)), sum=a=>a.reduce((s,x)=>s+x.value,0);
const CASH="__CASH__", names=["Hold","Plan A · switch","Plan B · target buys","Plan C · switch + target buys"];
function compare(o){
  const base=(o.holdings||[]).filter(r=>positive(r[3])>0).map(r=>({fund:r[0],wrapper:r[1],category:r[2],key:o.keyOf(r[2]),value:positive(r[3]),delay:0,fee:0,ter:0}));
  const starting=sum(base), horizon=Math.min(30,Math.max(.01,num(o.years))), yearly=positive(o.annual), fee=Math.min(1,positive(o.feePct)/100), days=positive(o.days)/365, ter=o.applyTer?num(o.terDifference)/100:0;
  const contributions=Object.entries(o.contributions||{}).filter(([w,v])=>positive(v)>0), initial=contributions.reduce((s,[w,v])=>s+positive(v),0);
  const target=o.target||{}, targetTotal=Object.values(target).reduce((a,b)=>a+positive(b),0);
  const agg=lots=>{const a={};lots.forEach(l=>a[l.key]=(a[l.key]||0)+l.value);return a};
  const drift=lots=>{const a=agg(lots),v=sum(lots);if(!v||!targetTotal)return null;return 50*[...new Set([...Object.keys(a),...Object.keys(target)])].reduce((s,k)=>s+Math.abs((a[k]||0)/v-positive(target[k])/targetTotal),0)};
  const rate=l=>l.key===CASH?0:Math.max(-1,num(o.rate(l.key,l.fund))-l.ter);
  function add(lots,p,value){if(value>1e-8)lots.push({...p,value,delay:0,fee:0,ter:0})}
  function cash(lots,value){add(lots,{fund:"Unallocated cash",wrapper:"Cash",category:"Cash",key:CASH},value)}
  function buy(lots,w,value,gap){
    let left=value;
    if(gap&&targetTotal){
      const a=agg(lots), total=starting+initial;
      const opts=Object.keys(target).map(k=>({k,gap:Math.max(0,positive(target[k])/targetTotal*total-(a[k]||0)),p:o.candidateFor(w,k)})).filter(x=>x.gap>1e-8&&x.p).sort((a,b)=>b.gap-a.gap);
      const need=opts.reduce((s,x)=>s+x.gap,0),use=Math.min(left,need);
      for(const x of opts){const n=use*x.gap/need;add(lots,{fund:x.p.code,wrapper:w,category:x.p.cat,key:x.k},n);left-=n}
    }
    // Equal external contributions across plans: buy current mix for baseline; spare cash stays visible.
    if(!gap&&left>1e-8){
      const h=lots.filter(l=>l.wrapper===w&&l.key!==CASH),total=sum(h);
      if(total>0){const amount=left;h.forEach(l=>add(lots,l,amount*l.value/total));left=0}
    }
    cash(lots,left);
  }
  return names.map((name,i)=>{
    const lots=base.map(l=>({...l})), switched=i===1||i===3, gap=i>=2;let switchedAmount=0, fees=0;
    if(switched)for(const x of o.switches||[]){
      let left=positive(x.amt), moved=0;const sources=lots.filter(l=>l.fund===x.from&&l.key===x.fk&&(!x.wrapper||l.wrapper===x.wrapper)&&l.delay===0);
      for(const l of sources){const v=Math.min(left,l.value);l.value-=v;left-=v;moved+=v;if(left<=1e-8)break}
      if(moved>0){const source=sources[0],charge=moved*fee;switchedAmount+=moved;fees+=charge;
        lots.push({fund:x.to.f,wrapper:x.wrapper||source.wrapper,category:x.to.cat,key:x.tk,value:moved-charge,fee:charge,delay:days,ter});}
    }
    for(const [w,v] of contributions) buy(lots,w,positive(v),gap);
    const initialHoldings=lots.filter(l=>l.value>1e-8).map(l=>[l.fund,l.wrapper,l.category,l.value,null,0]);
    const immediateDrift=drift(lots),cashAtStart=lots.filter(l=>l.key===CASH).reduce((s,l)=>s+l.value,0);
    // Future inputs are illustrative new money, same amount/schedule for all strategies.
    // Allocate pro rata to the initial investable RMF/ThaiESG holdings, not restricted old wrappers.
    const allocation=lots.filter(l=>["RMF","ThaiESG"].includes(l.wrapper)&&l.key!==CASH&&l.value>0).map(l=>({...l})), allocTotal=sum(allocation);
    let t=0,put=initial,missed=0;const series=[{year:0,value:sum(lots)}];
    while(t<horizon-1e-9){
      const dt=Math.min(1,horizon-t);
      for(const l of lots){const delay=Math.min(dt,l.delay),r=rate(l),full=l.value*Math.pow(1+r,dt),actual=l.value*Math.pow(1+r,dt-delay);missed+=full-actual;l.value=actual;l.delay-=delay;}
      const amount=yearly*dt;put+=amount;
      if(amount>0){if(allocTotal>0){allocation.forEach(l=>{const v=amount*l.value/allocTotal;add(lots,l,v)})}else cash(lots,amount)}
      t+=dt;series.push({year:t,value:sum(lots)});
    }
    const end=sum(lots),gain=end-starting-put;
    return {name,starting,put,fees,switchedAmount,missed,end,gain,immediateDrift,drift:drift(lots),cashAtStart,series,initialHoldings,ending:agg(lots)};
  });
}
root.TaxFundsDecision={compare};
if(typeof module==="object"&&module.exports)module.exports=root.TaxFundsDecision;
})(typeof window!=="undefined"?window:globalThis);
