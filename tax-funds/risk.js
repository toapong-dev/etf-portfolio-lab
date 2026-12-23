/* Tax Funds Lab: aligned calendar-year risk and editable deterministic stress tests.
   No external requests, and no assumptions about the FX hedging of individual funds. */
(function(root){
  "use strict";
  const finite=n=>typeof n==="number"&&Number.isFinite(n);
  const code=s=>String(s??"").trim().toUpperCase();
  const clamp=(n,l,u)=>Math.max(l,Math.min(u,n));
  const classes=["Global / foreign equity","Thai equity","Thai bonds","Foreign bonds / income","Gold / commodities","Other"];
  const presets={
    "Global equity downturn":[-30,-20,0,-5,5,-10,0,0],
    "THB strengthens":[0,0,0,0,0,0,-10,0],
    "Interest rates fall":[4,4,6,6,3,2,0,0],
    "Custom":[0,0,0,0,0,0,0,0]
  };
  const states=new WeakMap();
  const bucket=c=>{
    c=String(c??"");
    if(c==="Cash")return "Unallocated cash";
    if(/^EQ : Thai/i.test(c))return classes[1];
    if(/^EQ/i.test(c))return classes[0];
    if(/^Thai Bond/i.test(c))return classes[2];
    if(/^(Foreign Bond|Income)/i.test(c))return classes[3];
    if(/^(Commodity|Gold)/i.test(c))return classes[4];
    return classes[5];
  };
  function positions(FD,holdings){
    const db=new Map((FD?.funds||[]).map(f=>[code(f[0]),f]));
    return (holdings||[]).filter(h=>Array.isArray(h)&&finite(h[3])&&h[3]>0).map(h=>{
      const fund=db.get(code(h[0]));
      return {code:String(h[0]),value:h[3],category:h[2]||FD?.cats?.[fund?.[1]]||"Unknown",
        annual:fund?.[8]||[]};
    });
  }
  const totalOf=ps=>ps.reduce((s,p)=>s+p.value,0);
  function concentration(ps,by){
    const d=new Map();let total=totalOf(ps);
    ps.forEach(p=>{const k=by(p);d.set(k,(d.get(k)||0)+p.value);});
    return [...d].sort((a,b)=>b[1]-a[1]).map(([name,v])=>({name,value:v,share:total?v/total:0}));
  }
  function historical(FD,ps){
    const all=FD?.years||[],total=totalOf(ps);
    if(!total)return null;
    // Select the longest contiguous completed-year window ending in the latest
    // database calendar year with at least 80% of the current holdings covered.
    // Keep the exact eligible fund set and weights constant in all years.
    const valid=r=>finite(r)&&r>=-100;
    let best=null;
    for(let start=all.length-3;start>=0;start--){
      const idx=Array.from({length:all.length-start},(_,i)=>start+i);
      if(!idx.every((j,i)=>i===0||Number(all[j])===Number(all[j-1])+1))continue;
      const included=ps.filter(p=>idx.every(j=>valid(p.annual[j])));
      const value=totalOf(included);
      if(value/total>=.8) best={idx,included,value,coverage:value/total};
    }
    if(!best)return null;
    const returns=best.idx.map(j=>best.included.reduce((sum,p)=>sum+p.value/best.value*p.annual[j]/100,0));
    const mean=returns.reduce((a,b)=>a+b,0)/returns.length;
    const vol=Math.sqrt(returns.reduce((s,r)=>s+(r-mean)**2,0)/(returns.length-1));
    let wealth=1,peak=1,mdd=0;
    returns.forEach(r=>{wealth*=1+r;peak=Math.max(peak,wealth);mdd=Math.min(mdd,wealth/peak-1);});
    return {years:best.idx.map(j=>all[j]),returns,vol,mdd,coverage:best.coverage,
      omitted:ps.filter(p=>!best.included.includes(p)).map(p=>p.code)};
  }
  function stress(ps,inputs){
    const total=totalOf(ps);
    if(!total)return null;
    const by=concentration(ps,p=>bucket(p.category));
    const shocks=inputs.slice(0,6).map(n=>clamp(Number(n)||0,-100,1000)/100);
    const market=by.reduce((s,b)=>s+b.value*(classes.includes(b.name)?shocks[classes.indexOf(b.name)]:0),0);
    const fx=clamp(Number(inputs[6])||0,-100,1000)/100;
    const exposure=clamp(Number(inputs[7])||0,0,100)/100;
    const fxDelta=(total+market)*exposure*fx;
    return {total,market,fxDelta,delta:market+fxDelta,after:total+market+fxDelta};
  }
  function render(container,ctx){
    if(!container)return;
    const D=container.ownerDocument||document;
    const money=typeof ctx.fmt==="function"?ctx.fmt:n=>Math.round(n).toLocaleString("en-GB");
    const pct=(v,dp=1)=>Number.isFinite(v)?(v*100).toFixed(dp)+"%":"—";
    const saved=ctx.settings;
    const restored=saved&&Object.hasOwn(presets,saved.preset)&&Array.isArray(saved.inputs)&&saved.inputs.length===8?{preset:saved.preset,inputs:saved.inputs.map((x,i)=>clamp(Number(x)||0,i===7?0:-100,i===7?100:1000))}:null;
    const state=states.get(container)||restored||{preset:"Global equity downturn",inputs:presets["Global equity downturn"].slice()};
    states.set(container,state);
    const save=()=>ctx.onChange?.({preset:state.preset,inputs:state.inputs.slice()});
    const alternatives=ctx.alternatives&&typeof ctx.alternatives==="object"?ctx.alternatives:{};
    const plans=[["Hold",positions(ctx.FD,ctx.holdings)],...Object.entries(alternatives).filter(([k,v])=>k!=="Hold"&&Array.isArray(v)).map(([k,v])=>[k,positions(ctx.FD,v)])];
    const el=(t,txt,cn)=>{const n=D.createElement(t);if(txt!==undefined)n.textContent=txt;if(cn)n.className=cn;return n;};
    function table(headers,rows){
      const wrap=el("div",undefined,"scroll"),tbl=el("table"),head=el("thead"),tr=el("tr");
      headers.forEach(h=>tr.append(el("th",h)));head.append(tr);tbl.append(head);const body=el("tbody");
      rows.forEach(row=>{const r=el("tr");row.forEach(c=>r.append(el("td",c)));body.append(r);});
      tbl.append(body);wrap.append(tbl);return wrap;
    }
    container.replaceChildren();
    container.append(el("h3","Historical risk, concentration and stress tests"));
    container.append(el("p","Historical figures recalculate the current mix at constant weights each calendar year. They use only fund-level observations from the database (no invented proxy returns). Not a forecast.","small mute"));
    const hist=plans.map(([name,ps])=>{
      const h=historical(ctx.FD,ps),a=concentration(ps,p=>code(p.code)),c=concentration(ps,p=>p.category);
      return [name,h?h.years[0]+"–"+h.years.at(-1)+" ("+h.years.length+")":"Insufficient data",h?pct(h.coverage):"—",h?pct(h.vol):"—",
        h?pct(h.mdd):"—",a[0]?a[0].name+" "+pct(a[0].share):"—",c[0]?c[0].name+" "+pct(c[0].share):"—"];
    });
    container.append(table(["Strategy","Years (observations)","Covered value","Annual volatility","Year-end drawdown","Largest fund","Largest category"],hist));
    container.append(el("p","Risk requires at least 3 contiguous years ending at the database’s latest completed year, with at least 80% of portfolio value covered throughout. Volatility is the sample standard deviation of calendar-year returns. Drawdown uses year-end values only, so it can miss larger intra-year losses. Different historical windows or coverage are not directly comparable. Unallocated cash has no modeled market shock.","small mute"));
    container.append(el("h3","What-if stress test"));
    const select=el("select");Object.keys(presets).forEach(k=>{const o=el("option",k);o.value=k;select.append(o);});select.value=state.preset;
    const p=el("p"),lbl=el("label","Scenario ");lbl.append(select);p.append(lbl);container.append(p);
    const grid=el("div");grid.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;";
    const fields=[...classes,"FX return vs THB (%)","Post-shock effective unhedged share (%)"];
    function updateResults(){
      const rows=plans.map(([name,ps])=>{const r=stress(ps,state.inputs);if(!r)return [name,"—","—","—","—","—"];
        return [name,money(r.total),money(r.market),money(r.fxDelta),money(r.after),pct(r.delta/r.total)];});
      output.replaceChildren(table(["Strategy","Start (THB)","Market change (THB)","FX change (THB)","After shock (THB)","Change"],rows));
    }
    const inputs=fields.map((name,i)=>{
      const lab=el("label",undefined,"small");lab.append(el("span",i<6?name+" (%)":name));const inp=el("input");inp.type="number";inp.step="1";inp.min=i===7?"0":"-100";inp.max=i===7?"100":"1000";inp.value=state.inputs[i];inp.style.cssText="display:block;width:100%;box-sizing:border-box;";
      inp.addEventListener("input",()=>{state.inputs[i]=clamp(Number(inp.value)||0,i===7?0:-100,i===7?100:1000);state.preset="Custom";select.value="Custom";save();updateResults();});lab.append(inp);grid.append(lab);return inp;
    });
    container.append(grid);
    const output=el("div");container.append(output);
    select.addEventListener("change",()=>{state.preset=select.value;state.inputs=presets[state.preset].slice();inputs.forEach((inp,i)=>inp.value=state.inputs[i]);save();updateResults();});
    updateResults();
    container.append(el("p","Presets are illustrative user-editable percentage shocks, not estimates of actual duration or market sensitivity. Mixed / unknown assets are in Other; assigning bond shocks directly does not model duration. FX is an additional, optional shock on the user-entered effective unhedged share of post-market-shock value (0% by default; same share across plans for comparison). Set this share yourself from fact sheets; a stronger THB means a negative FX return. Set FX to zero if your market-return shocks already include currency effects. No contributions, fees or tax effects are modeled by this instantaneous stress test.","small mute"));
  }
  root.TaxFundsRisk={render,positions,historical,stress,concentration,bucket};
})(typeof window==="undefined"?globalThis:window);
