const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8'),db=JSON.parse(fs.readFileSync(path.join(__dirname,'../thai-funds-backtest/funddb.json'),'utf8'));
class E{constructor(tag='div'){this.tag=tag;this.children=[];this.listeners={};this.style={};this.dataset={};this.parentElement={};this.ownerDocument=doc;this.value='';this.checked=false;this.textContent='';this.innerHTML='';this.attributes={}}addEventListener(k,fn){(this.listeners[k]||=[]).push(fn)}setAttribute(k,v){this.attributes[k]=v}append(...n){this.children.push(...n)}replaceChildren(...n){this.children=n}querySelectorAll(){return[]}querySelector(){return null}remove(){}appendChild(n){this.append(n)}}
const elements={},doc={getElementById(id){return elements[id]||null},createElement(tag){return new E(tag)},querySelectorAll(){return[]},activeElement:null};
for(const m of html.matchAll(/id="([\w-]+)"/g))elements[m[1]]=new E();
for(let i=0;i<1000;i++){elements['pa'+i]=new E();elements['pt'+i]=new E();elements['pp'+i]=new E()}
const storage={};const localStorage={getItem(k){return Object.hasOwn(storage,k)?storage[k]:null},setItem(k,v){storage[k]=v},removeItem(k){delete storage[k]}};
const errors=[];const context=vm.createContext({document:doc,localStorage,console:{error:(...x)=>errors.push(x.map(String).join(' ')),log:console.log},fetch:async()=>({ok:true,json:async()=>db}),location:{reload(){}},setTimeout,clearTimeout,Blob,URL,Date,Intl,TextDecoder,confirm:()=>true});
context.self=context;context.window=context;
(async()=>{for(const n of ['decision','ranking','risk','tracker'])vm.runInContext(fs.readFileSync(path.join(__dirname,n+'.js'),'utf8'),context);
let inline=html.slice(html.indexOf('(async()=>{'),html.indexOf('</script>',html.indexOf('(async()=>{')));

await vm.runInContext(inline,context);
console.log('head',elements.headline.textContent,'routes',context.PJ.sw.length);
assert.ok(elements.decisionOut.innerHTML.includes('Plan C'));
assert.ok(elements.trackerPanel.innerHTML.includes('Execution checklist'));
assert.ok(elements.riskPanel.children.length>3);
let old=elements.decisionOut.innerHTML;elements.scFee.value='.5';for(const fn of elements.scFee.listeners.input)fn({target:elements.scFee});
assert.notEqual(elements.decisionOut.innerHTML,old);
assert.ok(elements.swA.innerHTML.includes('data-rank-key'));
const D=context.TaxFundsDecision, opts={holdings:[["A","RMF","A",100000]],switches:[{from:"A",fk:"A",to:{f:"B",cat:"B"},tk:"B",amt:40000,wrapper:"RMF"}],contributions:{},annual:0,years:1,feePct:.5,days:0,keyOf:x=>x,rate:k=>k==="A"?.02:.1,target:{A:60,B:40},candidateFor:(w,k)=>({code:k,cat:k})};
let r=D.compare(opts);assert.equal(r[0].end,102000);assert.equal(r[1].end,104980);assert.equal(r[1].fees,200);assert.equal(r[1].gain,4980);
assert.ok(Math.abs(D.compare({...opts,years:.5})[1].end-102339.6217873445)<.01);
D.compare({...opts,rate:()=>0,feePct:0,annual:10000,contributions:{RMF:10000}}).forEach(x=>{assert.equal(x.end,120000);assert.equal(x.gain,0);assert.equal(x.put,20000)});
const R=context.TaxFundsRisk,stressed=R.stress([{category:"EQ : US",value:100000}],[-30,-20,0,-5,5,-10,0,0]);assert.equal(stressed.after,70000);
const tracker=context.TaxFundsTracker,tc={portfolioId:"test",scope:"R",holdings:[["A","RMF","A",100000],["C","ThaiESG","C",20000]],pending:[["B",40000,"RMF","B"]],switches:opts.switches,settings:{test:true}};
const backup=tracker.exportData(tc);assert.equal(backup.portfolio.holdings.length,2);assert.equal(tracker.snapshot(tc,"Test").holdings.length,1);
let ts={version:1,items:[],snapshots:[]};tracker.addPlan(tc,ts);tracker.addPlan(tc,ts);assert.equal(ts.items.length,1);
assert.equal(tracker.inspect(tc,ts.items[0]).possible,false);
assert.equal(tracker.parseBackup(backup).portfolio.holdings.length,2);
for(const f of elements.sR.listeners.click)f({target:elements.sR});
assert.ok(elements.decisionOut.innerHTML.includes('Plan C'));
console.log('errors',errors.filter(e=>!e.includes("before initialization")));
assert.equal(errors.filter(e=>!e.includes("before initialization")).length,0);
console.log('Demo entrypoint, comparison engine, stress, tracking, backup and fee/scope input tests passed');
})().catch(e=>{console.error(e);process.exit(1)});
