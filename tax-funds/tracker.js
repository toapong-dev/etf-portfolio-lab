/* Tax Funds execution and snapshots. User-entered records; no transactions, networking or NAV reconciliation. */
(function(root){
'use strict';
const VERSION=1, PREFIX='tax-funds:decision:v1:';
const statuses=['proposed','submitted','settled','cancelled'];
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const clone=x=>JSON.parse(JSON.stringify(x));
const num=x=>Number.isFinite(Number(x))?Number(x):0;
const text=x=>String(x??'').slice(0,250);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const now=()=>new Date().toISOString();
const key=(fund,wrapper)=>JSON.stringify([text(fund),text(wrapper)]);
const amount=x=>Math.round(num(x)*100)/100;
const portfolioKey=c=>PREFIX+encodeURIComponent(c.portfolioId||c.portfolioName||'unknown');
const empty=()=>({version:VERSION,items:[],snapshots:[]});
function load(c){try{const raw=root.localStorage.getItem(portfolioKey(c));return raw?validateState(JSON.parse(raw)):empty()}catch(e){return empty()}}
function save(c,s){root.localStorage.setItem(portfolioKey(c),JSON.stringify(s))}
function currentHoldings(c){return (c.actualHoldings||c.holdings||[]).filter(r=>Array.isArray(r)&&r[0]&&r[1]).map(r=>[text(r[0]),text(r[1]),text(r[2]),Math.max(0,num(r[3])-(c.actualHoldings?0:Math.max(0,num(r[5])))),r[4]==null?null:num(r[4]),0])}
function currentPending(c){return (c.pending||[]).filter(r=>Array.isArray(r)&&r[0]&&r[2]).map(r=>[text(r[0]),Math.max(0,num(r[1])),text(r[2]),text(r[3])])}
function valueOf(h,f,w){return h.reduce((s,r)=>s+(r[0]===f&&r[1]===w?num(r[3]):0),0)}
function normalizeSwitches(c){
 const h=currentHoldings(c), map=new Map();
 for(const x of c.switches||[]){
   if(!x||!x.from||!x.to||!x.to.f||amount(x.amt)<=0)continue;
   const wrappers=[...new Set(h.filter(r=>r[0]===x.from).map(r=>r[1]))];
   const wrapper=text(x.wrapper||x.wrap||x.w||(wrappers.length===1?wrappers[0]:''));
   if(!wrapper)continue;
   const from=text(x.from),to=text(x.to.f),amc=text(x.amc||''),scope=text(c.scope||'all');
   const k=JSON.stringify([wrapper,from,to,amc,scope]),p=map.get(k);
   if(p)p.amount=amount(p.amount+x.amt);
   else map.set(k,{route:k,wrapper,from,to,amc,scope,amount:amount(x.amt),toCategory:text(x.to.cat||x.tk),fromCategory:text(x.fromCategory||x.fk)});
 }
 return [...map.values()];
}
function itemID(x){return JSON.stringify([x.route,amount(x.amount)])}
function addPlan(c,s){
 const h=currentHoldings(c);
 for(const x of normalizeSwitches(c)){
   const id=itemID(x);
   if(s.items.some(i=>i.id===id))continue;
   // A refreshed plan is not evidence that a previously submitted switch has settled.
   // Do not create an overlapping instruction on the same route while one is submitted.
   if(s.items.some(i=>i.wrapper===x.wrapper&&i.from===x.from&&i.to===x.to&&i.status==='submitted'))continue;
   s.items.push({...x,id,status:'proposed',createdAt:now(),updatedAt:now(),sourceBefore:valueOf(h,x.from,x.wrapper),destinationBefore:valueOf(h,x.to,x.wrapper),note:''});
 }
 return s;
}
function inspect(c,i){
 const h=currentHoldings(c),p=currentPending(c),source=valueOf(h,i.from,i.wrapper),dest=valueOf(h,i.to,i.wrapper);
 const incoming=p.reduce((s,r)=>s+(r[0]===i.to&&r[2]===i.wrapper?num(r[1]):0),0);
 const sourceDelta=source-num(i.sourceBefore),destDelta=dest-num(i.destinationBefore);
 return {source,dest,incoming,sourceDelta,destDelta,possible:sourceDelta<=-i.amount*.8&&destDelta>=i.amount*.8};
}
// Suggested switches kept with a snapshot: one record per switch, for the plan on screen and each saved plan.
function cleanSwitches(a){return (Array.isArray(a)?a:[]).slice(0,2000).filter(x=>isObj(x)&&x.from&&x.to&&num(x.amt)>0).map(x=>({plan:text(x.plan),on:x.on===true,view:text(x.view),wrapper:text(x.wrapper),amc:text(x.amc),from:text(x.from),fromType:text(x.fromType),fromValue:amount(x.fromValue),to:text(x.to),toType:text(x.toType),toValue:amount(x.toValue),amt:amount(x.amt),held:x.held===true,score:x.score==null?null:num(x.score),best:text(x.best),rFrom:amount(x.rFrom),rTo:amount(x.rTo),scenario:text(x.scenario),fee:amount(x.fee)}))}
function validateState(raw){
 if(!isObj(raw)||raw.version!==VERSION||!Array.isArray(raw.items)||!Array.isArray(raw.snapshots))throw new Error('Unsupported tracker backup.');
 const items=raw.items.slice(0,5000).filter(i=>isObj(i)&&i.id&&i.from&&i.to&&i.wrapper&&num(i.amount)>0).map(i=>({
 id:text(i.id).length===250?String(i.id).slice(0,1500):text(i.id),route:String(i.route||'').slice(0,1200),from:text(i.from),to:text(i.to),wrapper:text(i.wrapper),amc:text(i.amc),scope:text(i.scope),amount:amount(i.amount),status:statuses.includes(i.status)?i.status:'proposed',createdAt:text(i.createdAt),updatedAt:text(i.updatedAt),sourceBefore:Math.max(0,num(i.sourceBefore)),destinationBefore:Math.max(0,num(i.destinationBefore)),toCategory:text(i.toCategory),fromCategory:text(i.fromCategory),note:text(i.note)
 }));
 const snapshots=raw.snapshots.slice(0,200).filter(s=>isObj(s)&&s.id&&s.at&&Array.isArray(s.holdings)&&Array.isArray(s.pending)).map(s=>({id:text(s.id),at:text(s.at),label:text(s.label),scope:text(s.scope),holdings:currentHoldings({actualHoldings:s.holdings}),pending:currentPending({pending:s.pending}),...(isObj(s.all)&&Array.isArray(s.all.holdings)&&Array.isArray(s.all.pending)?{all:{holdings:currentHoldings({actualHoldings:s.all.holdings}),pending:currentPending({pending:s.all.pending})}}:{}),...(Array.isArray(s.switches)?{switches:cleanSwitches(s.switches)}:{}),settings:isObj(s.settings)?clone(s.settings):{}}));
 return {version:VERSION,items,snapshots};
}
const total=h=>h.reduce((s,r)=>s+num(r[3]),0);
const pendingTotal=p=>p.reduce((s,r)=>s+num(r[1]),0);
const scopedHoldings=c=>currentHoldings(c).filter(r=>c.scope!=='R'||r[1]==='RMF');
const scopedPending=c=>currentPending(c).filter(r=>c.scope!=='R'||r[2]==='RMF');
function snapshot(c,label){return {id:now()+'-'+Math.random().toString(36).slice(2,8),at:now(),label:text(label),scope:text(c.scope||'all'),holdings:scopedHoldings(c),pending:scopedPending(c),all:{holdings:currentHoldings(c),pending:currentPending(c)},...(c.planSwitches?{switches:cleanSwitches(c.planSwitches())}:{}),settings:clone(c.settings||{})}}
function diffHoldings(a,b){const m=new Map(); for(const r of a||[])m.set(key(r[0],r[1]),{fund:r[0],wrapper:r[1],before:num(r[3]),after:0});for(const r of b||[]){const k=key(r[0],r[1]);if(!m.has(k))m.set(k,{fund:r[0],wrapper:r[1],before:0,after:0});m.get(k).after=num(r[3])}return [...m.values()].map(x=>({...x,delta:x.after-x.before})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))}
function exportData(c){return {app:'tax-funds-decision-backup',version:VERSION,exportedAt:now(),portfolio:{id:text(c.portfolioId),name:text(c.portfolioName),scope:text(c.scope),holdings:currentHoldings(c),pending:currentPending(c),settings:clone(c.settings||{})},tracker:load(c),myPlans:c.myPlans?clone(c.myPlans()):[]}}
function parseBackup(raw){if(!isObj(raw)||raw.app!=='tax-funds-decision-backup'||raw.version!==VERSION||!isObj(raw.portfolio)||!Array.isArray(raw.portfolio.holdings)||!Array.isArray(raw.portfolio.pending)||!isObj(raw.portfolio.settings))throw new Error('This is not a decision-system backup.');return {portfolio:{id:text(raw.portfolio.id),name:text(raw.portfolio.name),scope:text(raw.portfolio.scope),holdings:currentHoldings({actualHoldings:raw.portfolio.holdings}),pending:currentPending({pending:raw.portfolio.pending}),settings:clone(raw.portfolio.settings)},tracker:validateState(raw.tracker),myPlans:Array.isArray(raw.myPlans)?raw.myPlans:[]}}
// ---- snapshot history: one summary row per snapshot, one row per fund and one row per suggested switch, in the columns of the "Snapshots", "Snapshot holdings" and "Snapshot switches" sheet tabs ----
const SUM_HEAD=['Date','Portfolio','Label','RMF (THB)','ThaiESG (THB)','ThaiESGX (THB)','SSF and SSFX (THB)','Tax funds total (THB)','Profit/loss (THB)','Pending orders (THB)','Total with pending (THB)','Total assets (THB)','Data as of','Snapshot ID'];
const FUND_HEAD=['Date','Portfolio','Label','Fund','Wrapper','Fund type','Value (THB)','Profit/loss (THB)','Share of tax funds (%)','Target for fund type (%)','Snapshot ID'];
const SWITCH_HEAD=['Date','Portfolio','Label','Plan','On screen','View','Wrapper','AMC','From fund','From fund type','From fund value (THB)','To fund','To fund type','To fund value (THB)','Switch amount (THB)','To fund already held','Score of To fund','Best-scoring fund','Assumed return, From (% a year)','Assumed return, To (% a year)','Scenario','Switch fee (THB)','Snapshot ID'];
const KINDS={sum:['Snapshots','snapshots',SUM_HEAD],funds:['Snapshot holdings','snapshot-holdings',FUND_HEAD],switches:['Snapshot switches','snapshot-switches',SWITCH_HEAD]};
const stamp=d=>{const t=new Date(d);if(isNaN(t))return text(d);const z=n=>String(n).padStart(2,'0');return t.getFullYear()+'-'+z(t.getMonth()+1)+'-'+z(t.getDate())+' '+z(t.getHours())+':'+z(t.getMinutes())};
// Snapshots taken in the RMF view before this history existed hold RMF only, so they can't be compared with the rest.
const historySnaps=s=>s.snapshots.filter(x=>x.all||x.scope!=='R').slice().sort((a,b)=>a.at.localeCompare(b.at));
function historyRows(name,snaps){
 const sum=[],funds=[],switches=[];
 for(const x of snaps){
  const {holdings:h,pending:p}=x.all||x,by=(...w)=>amount(total(h.filter(r=>w.includes(r[1])))),all=amount(total(h)),pend=amount(pendingTotal(p)),when=stamp(x.at),v=x.settings?.values||{};
  const plan=Array.isArray(v.planX)?v.planX:[],ps=plan.reduce((a,t)=>a+num(t.pct),0),pl=h.length&&h.every(r=>r[4]!=null)?amount(h.reduce((a,r)=>a+num(r[4]),0)):'';
  const target=cat=>ps>0?amount(num(plan.find(t=>t.type===cat)?.pct)/ps*100):'';
  sum.push([when,name,x.label,by('RMF'),by('ThaiESG'),by('ThaiESGX'),by('SSF','SSFX'),all,pl,pend,amount(all+pend),'',text(x.settings?.asof),x.id]);
  for(const r of h.slice().sort((a,b)=>b[3]-a[3]))funds.push([when,name,x.label,r[0],r[1],r[2],amount(r[3]),r[4]==null?'':amount(r[4]),all?amount(r[3]/all*100):0,target(r[2]),x.id]);
  for(const w of x.switches||[])switches.push([when,name,x.label,w.plan,w.on?'Yes':'No',w.view,w.wrapper,w.amc,w.from,w.fromType,w.fromValue,w.to,w.toType,w.toValue,w.amt,w.held?'Yes':'No',w.score??'',w.best,w.rFrom,w.rTo,w.scenario,w.fee,x.id]);
 }
 return {sum,funds,switches};
}
// Text that a spreadsheet would run as a formula gets a leading apostrophe.
const cell=v=>typeof v==='string'&&/^[=+\-@\t\r]/.test(v)?"'"+v:String(v);
const toCSV=rows=>'\ufeff'+rows.map(r=>r.map(v=>{const t=cell(v);return /[",\r\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t}).join(',')).join('\r\n')+'\r\n';
const toTSV=rows=>rows.map(r=>r.map(v=>cell(v).replace(/[\t\r\n]+/g,' ')).join('\t')).join('\n');
function historyHTML(c,s,money){
 const snaps=historySnaps(s),older=s.snapshots.length-snaps.length;
 const note=older?'<p class="tf-note">'+older+' older RMF-only snapshot'+(older>1?'s are':' is')+' left out of this history.</p>':'';
 if(!snaps.length)return note;
 const rows=historyRows(text(c.portfolioName),snaps).sum,mx=Math.max(1,...rows.map(r=>r[7])),last=rows.map((r,i)=>({r,p:rows[i-1]})).slice(-12),chg=(a,b)=>{const d=a-b;return (d<0?'−':'+')+money(Math.abs(d))};
 return '<h3>Snapshot history</h3><div class="tf-hist">'+last.map(({r})=>'<div><span>'+esc(r[0])+'</span><i><b style="width:'+r[7]/mx*100+'%"></b></i><span>'+money(r[7])+'</span></div>').join('')+'</div>'+
 '<div class="tf-scroll"><table><thead><tr><th>Date</th><th>Label</th><th>Tax funds (THB)</th><th>Change</th><th>Pending</th></tr></thead><tbody>'+last.slice().reverse().map(({r,p})=>'<tr><td style="white-space:nowrap">'+esc(r[0])+'</td><td>'+esc(r[2])+'</td><td>'+money(r[7])+'</td><td>'+(p?chg(r[7],p[7]):'—')+'</td><td>'+money(r[9])+'</td></tr>').join('')+'</tbody></table></div>'+
 '<p class="tf-note">'+(rows.length>12?'Showing the last 12 of '+rows.length+'. ':'')+'All tax funds, whichever view is open. Change includes new money and market moves together.</p>'+note+
 '<h3>Keep the history in Google Sheets</h3><p class="tf-note">First time: download the files and import each one into its own tab (File, Import, Insert new sheets). After that, copy the latest snapshot and paste it in the first empty row of each tab.</p>'+
 [['sum','Snapshots','one row per snapshot'],['funds','Snapshot holdings','one row per fund'],['switches','Snapshot switches','one row per suggested switch, for each plan']].map(([k,n,d])=>'<div class="tf-controls"><span><b>'+n+'</b> <span class="tf-note">'+d+'</span></span><button type="button" class="ghost" data-action="csv" data-kind="'+k+'">Download CSV</button><button type="button" class="ghost" data-action="copy" data-kind="'+k+'">Copy latest</button></div>').join('');
}
function importData(c,raw){const b=parseBackup(raw);save(c,b.tracker);return b}
function dl(name,data,type='application/json'){
 const url=URL.createObjectURL(new Blob([typeof data==='string'?data:JSON.stringify(data,null,2)],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function render(container,c){
 if(typeof container==='string')container=document.querySelector(container);
 if(!container)return;
 let s=load(c),selected=null,waiting=null,message='',near=false;
 const f=c.fmt||((n)=>num(n).toLocaleString('en-US',{maximumFractionDigits:2}));
 const money=n=>esc(f(num(n))), date=d=>esc(new Date(d).toLocaleString()||d),signed=n=>(n>0?'+':'')+money(n);
 const persist=()=>{try{save(c,s);return true}catch(e){message='Browser could not save the change. Export a backup or free local storage.';return false}};
 function paint(){
 const plan=normalizeSwitches(c),ids=new Set(plan.map(itemID)),scope=text(c.scope||'all');
 const items=s.items.filter(i=>i.scope===scope||i.status==='submitted');
 const h=scopedHoldings(c),p=scopedPending(c);
 const snaps=s.snapshots.filter(x=>x.scope===scope).slice().sort((a,b)=>b.at.localeCompare(a.at));
 if(!selected||!snaps.some(x=>x.id===selected))selected=snaps[0]?.id||null;
 const prev=snaps.find(x=>x.id===selected),delta=prev?diffHoldings(prev.holdings,h):[];
 container.innerHTML='<div class="tf-tracker"><style>.tf-tracker .tf-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}.tf-tracker label{font-size:13px}.tf-tracker .tf-row{padding:10px;border-bottom:1px solid #8883}.tf-tracker .tf-row p{margin:4px 0}.tf-tracker input,.tf-tracker select{max-width:100%;min-height:34px}.tf-tracker .tf-note{font-size:12px;opacity:.8}.tf-tracker .tf-scroll{overflow-x:auto}.tf-tracker .tf-scroll table{min-width:420px}.tf-tracker .tf-figs{display:flex;gap:15px;flex-wrap:wrap}.tf-tracker .tf-figs b{display:block}.tf-tracker .tf-message{font-weight:600}.tf-tracker .tf-hist>div{display:grid;grid-template-columns:9.5em minmax(0,1fr) 6.5em;gap:10px;align-items:center;font-size:14px;margin-bottom:6px}.tf-tracker .tf-hist i{height:14px;border-radius:7px;background:var(--line);overflow:hidden}.tf-tracker .tf-hist b{display:block;height:100%;background:var(--dusk)}.tf-tracker .tf-hist span:last-child{text-align:right}</style>'+
 '<h3>Execution checklist</h3><p class="tf-note">A private, manual checklist, not an order. Proposed, submitted and settled are user-confirmed states only. It never adjusts holdings or tax quota; import actual settled holdings and remove settled pending orders when verified.</p>'+
 '<div class="tf-controls"><button type="button" data-action="plan">Save current switch plan ('+plan.length+')</button></div>'+
 '<p class="tf-note">Confirmed holdings: '+money(total(h))+' THB · Provisional pending orders: '+money(pendingTotal(p))+' THB (separate).</p>'+
 (items.length?items.map(i=>{
  const r=inspect(c,i), active=ids.has(i.id), v=i.status==='settled'&&r.incoming>0?'This settled switch still has a matching pending destination. Check the broker record and remove only confirmed settled pending amounts from the imported portfolio.':i.status==='submitted'?(r.possible?'Holdings movements are compatible with settlement; verify the actual confirmation (market prices may change).':r.incoming>0?'Destination has pending orders; not proof of settlement.':'No matching pending destination or clear holdings movement; verify broker records.'):'';
  return '<div class="tf-row"><b>'+esc(i.from)+' → '+esc(i.to)+'</b> · '+money(i.amount)+' THB <span class="tf-note">'+esc(i.wrapper)+(i.amc?' · '+esc(i.amc):'')+'</span><p class="tf-note">'+(!active?'Not on current plan. ': '')+'Saved '+date(i.createdAt)+' · Status updated '+date(i.updatedAt)+'</p><div class="tf-controls"><label>Status <select data-i="'+esc(i.id)+'">'+statuses.map(x=>'<option value="'+x+'"'+(i.status===x?' selected':'')+'>'+x+'</option>').join('')+'</select></label><label>Note <input data-note="'+esc(i.id)+'" value="'+esc(i.note)+'" placeholder="broker reference / date"></label></div><p class="tf-note">Since saved: source '+signed(r.sourceDelta)+' THB · destination '+signed(r.destDelta)+' THB · pending destination '+money(r.incoming)+' THB. '+esc(v)+'</p></div>'
 }).join(''):'<p class="mute">No saved switches for this scope. Save your current plan to start.</p>')+
 '<h3>Portfolio history and plan archive</h3><p class="tf-note">Snapshots retain confirmed holdings, separate pending orders, target allocations and assumptions. Difference in value is not investment return: contributions and market effects are mixed.</p>'+
 '<div class="tf-controls"><label>Snapshot label <input data-label placeholder="e.g. December rebalance"></label><button type="button" data-action="snapshot">Save dated snapshot</button></div>'+(message&&near?'<p class="tf-message" role="status">'+esc(message)+'</p>':'')+historyHTML(c,s,money)+(snaps.length?'<h3>Compare with a snapshot</h3>':'')+
 (snaps.length?'<div class="tf-controls"><label>Compare with <select data-compare>'+snaps.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===selected?' selected':'')+'>'+date(x.at)+' · '+esc(x.label||'Snapshot')+'</option>').join('')+'</select></label>'+(c.onRestoreSettings?'<button type="button" data-action="restore">Restore selected plan settings</button>':'')+'</div>':'')+
 (prev?'<div class="tf-figs"><div><b>'+money(total(prev.holdings))+'</b>Previous confirmed</div><div><b>'+money(total(h))+'</b>Current confirmed</div><div><b>'+signed(total(h)-total(prev.holdings))+'</b>Value change (THB)</div><div><b>'+money(pendingTotal(prev.pending))+' → '+money(pendingTotal(p))+'</b>Pending (separate)</div></div><details><summary>Holdings changes ('+delta.filter(x=>Math.abs(x.delta)>=.01).length+')</summary><div class="tf-scroll"><table><thead><tr><th>Fund</th><th>Previous</th><th>Current</th><th>Change</th></tr></thead><tbody>'+delta.filter(x=>Math.abs(x.delta)>=.01).map(x=>'<tr><td>'+esc(x.fund)+' · '+esc(x.wrapper)+'</td><td>'+money(x.before)+'</td><td>'+money(x.after)+'</td><td>'+signed(x.delta)+'</td></tr>').join('')+'</tbody></table></div></details><details><summary>Archived targets and assumptions</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify(prev.settings,null,2))+'</pre></details>':'')+
 '<h3>Private decision backup</h3><p class="tf-note">Contains portfolio holdings, pending orders, targets, assumptions, checklist and snapshots. Keep it private; this dashboard sends nothing to a server.</p><div class="tf-controls"><button type="button" data-action="export">Export full backup</button><label>Read backup <input type="file" data-import accept=".json,application/json"></label></div>'+
 (waiting?'<p>Backup from <b>'+esc(waiting.portfolio.name)+'</b> · '+waiting.portfolio.holdings.length+' holdings · '+waiting.tracker.items.length+' switch records · '+waiting.tracker.snapshots.length+' snapshots. Import replaces this portfolio’s checklist/history'+(c.onRestorePortfolio?' and holdings/settings':' only; current holdings are unchanged')+'.</p><div class="tf-controls"><button type="button" data-action="import">Confirm import</button><button type="button" data-action="cancel">Cancel</button></div>':'')+
 (message&&!near?'<p class="tf-message" role="status">'+esc(message)+'</p>':'')+'</div>';
 }
 container.onclick=e=>{
 const a=e.target.closest('[data-action]')?.dataset.action;if(!a)return;near=['snapshot','csv','copy'].includes(a);
 if(a==='plan'){let old=s.items.length;addPlan(c,s);if(persist())message=(s.items.length-old)+' new proposed switches saved. Existing statuses preserved.'}
 if(a==='snapshot'){s.snapshots.unshift(snapshot(c,container.querySelector('[data-label]').value));s.snapshots=s.snapshots.slice(0,200);selected=s.snapshots[0].id;if(persist()){const n=s.snapshots[0].switches?.length||0;message='Snapshot saved, with '+(n?n+' suggested switch'+(n>1?'es':''):'no suggested switches')+'.'}}
 if(a==='restore'){const x=s.snapshots.find(v=>v.id===selected);if(x&&root.confirm('Restore the selected target allocations and assumptions? Current holdings remain unchanged.'))c.onRestoreSettings?.(clone(x.settings));return}
 if(a==='export'){try{dl('tax-funds-decision-backup.json',exportData(c));message='Backup exported. Keep the file private.'}catch(e){message=e.message}}
 if(a==='csv'||a==='copy'){const k=e.target.closest('[data-kind]').dataset.kind,snaps=historySnaps(s),[tab,name,head]=KINDS[k];
  if(a==='csv'){dl('tax-funds-'+name+'.csv',toCSV([head,...historyRows(text(c.portfolioName),snaps)[k]]),'text/csv;charset=utf-8');message='File downloaded. It holds your figures, so keep it private.'}
  else{const rows=historyRows(text(c.portfolioName),snaps.slice(-1))[k];if(!rows.length){message='The latest snapshot has no suggested switches.';paint();return}Promise.resolve().then(()=>root.navigator.clipboard.writeText(toTSV(rows))).then(()=>{message='Copied '+rows.length+' row'+(rows.length>1?'s':'')+'. Paste into the '+tab+' tab.';paint()},()=>{message='The browser blocked copying. Download the CSV instead.';paint()});return}}
 if(a==='cancel'){waiting=null;message='Import cancelled.'}
 if(a==='import'&&waiting){try{s=waiting.tracker;if(!persist()){paint();return}let restore=waiting.portfolio;c.onImportPlans?.(waiting.myPlans);waiting=null;selected=null;message='Backup imported.';if(c.onRestorePortfolio){c.onRestorePortfolio(clone(restore));return}else if(c.onRestoreSettings){c.onRestoreSettings(clone(restore.settings));return}else message+=' Current holdings and settings unchanged.'}catch(e){message=e.message}}
 paint();
 };
 container.onchange=async e=>{near=false;
 const el=e.target;if(el.hasAttribute('data-i')){const i=s.items.find(v=>v.id===el.dataset.i);if(i){const next=el.value;if(next==='settled'&&i.status!=='settled'&&!root.confirm('Confirm you have verified the switch settlement with your broker or statement? This does not alter holdings or pending orders.')){paint();return}i.status=next;i.updatedAt=now();persist();paint()}}
 else if(el.hasAttribute('data-note')){const i=s.items.find(v=>v.id===el.dataset.note);if(i){i.note=text(el.value);i.updatedAt=now();persist()}}
 else if(el.hasAttribute('data-compare')){selected=el.value;paint()}
 else if(el.hasAttribute('data-import')){try{let file=el.files[0];if(!file)return;if(file.size>10*1024*1024)throw new Error('Backup file is larger than 10 MB.');waiting=parseBackup(JSON.parse(await file.text()));message='Review the import before confirming.'}catch(e){waiting=null;message=e.message}paint()}
 };
 paint();
}
root.TaxFundsTracker={render,exportData,importData,normalizeSwitches,addPlan,inspect,currentHoldings,currentPending,snapshot,diffHoldings,validateState,parseBackup,historySnaps,historyRows,toCSV,toTSV};
if(typeof module!=='undefined'&&module.exports)module.exports=root.TaxFundsTracker;
})(typeof window!=='undefined'?window:globalThis);
