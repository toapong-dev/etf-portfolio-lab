/* Tax Funds: deterministic eligible-destination ranking. No network or private data storage. */
(function (root) {
  "use strict";
  const valid = v => typeof v === "number" && Number.isFinite(v);
  const mean = arr => arr.reduce((sum, v) => sum + v, 0) / arr.length;
  const normalize = v => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  const masterKey = v => {
    const key = normalize(v);
    // Generic no-master descriptions must never be treated as a match.
    return !key || /^(-|n\/?a|none|null|not applicable|direct|direct investment|ลงทุนเองโดยตรง|ไม่มี)$/i.test(key) ? "" : key;
  };
  function peerPercentile(value, values) {
    if (!valid(value) || !values.length) return 50;
    if (values.length === 1 || values.every(v => v === value)) return 50;
    const below = values.filter(v => v < value).length, equal = values.filter(v => v === value).length;
    return (below + (equal - 1) / 2) / (values.length - 1) * 100;
  }
  function rank(candidates, context = {}) {
    const FD = context.FD || {}, years = FD.years || [], rows = FD.funds || [];
    const cols = FD.cols || ["t","cat","style","type","div","amc","mf","tr","yr"];
    const ci = name => cols.indexOf(name);
    const byCode = new Map(rows.map(r => [r[ci("t")], r]));
    const holdings = Array.isArray(context.holdings) ? context.holdings : [];
    const sourceCode = context.sourceCode;
    const source = byCode.get(sourceCode);
    const preferences = context.preferences || {};
    const fees = preferences.fees || preferences.feeByCode || {};
    const feeFor = code => {
      const value = fees[code];
      if (value === null || value === undefined || String(value).trim() === "") return null;
      const n = Number(value); return valid(n) && n >= 0 && n <= 100 ? n : null;
    };
    const holdingValue = code => holdings.filter(h => h[0] === code).reduce((s,h) => s + Math.max(0, Number(h[3]) || 0),0);
    const total = holdings.reduce((s,h) => s + Math.max(0, Number(h[3]) || 0),0);
    const codeRow = c => byCode.get(c.code);
    const yearPairs = years.map((y,i) => ({year: Number(y), index:i})).filter(y=>Number.isInteger(y.year)).sort((a,b)=>a.year-b.year);
    // Cohort is the largest set of candidates with the same recent consecutive 3 to 5 calendar years.
    // A candidate's missing calendar return is never assumed to be zero.
    const eligible = candidates.filter(c => c && typeof c.code === "string").filter(c => {
      if (sourceCode && c.code === sourceCode) return false;
      // Existing app supplies already eligible candidates. Optional explicit source record additionally guards wrapper/AMC.
      if (context.source && ((context.source.wrap && c.wrap !== context.source.wrap) || (context.source.amc && c.amc !== context.source.amc))) return false;
      return true;
    });
    const current = eligible.map(c => ({
      c, row: codeRow(c),
      master: masterKey(codeRow(c)?.[ci("mf")]),
      fee: feeFor(c.code),
      held: holdingValue(c.code)
    }));
    let selected = [], matched = [];
    const windows = [5,4,3].map(n=>yearPairs.slice(-n)).filter(w => w.length >= 3 && w.every((y,i)=>!i||y.year===w[i-1].year+1));
    for (const w of windows) {
      const cohort = current.filter(x=>w.every(y=>{const v=x.row?.[ci("yr")]?.[y.index];return valid(v)&&v>=-100;}));
      // Prefer a genuinely comparable cohort, with equal coverage favoring a longer period.
      if (cohort.length > selected.length) {selected=cohort;matched=w;}
    }
    const matchedCodes = new Set(selected.map(x=>x.c.code));
    const yearsLabel = matched.length ? matched[0].year + "–" + matched[matched.length-1].year : "";
    for (const x of current) {
      const overlap = x.master ? holdings.filter(h => h[0] !== x.c.code && h[0] !== sourceCode &&
        masterKey(byCode.get(h[0])?.[ci("mf")]) === x.master && Number(h[3]) > 0) : [];
      const overlapValue = overlap.reduce((s,h)=>s+Number(h[3]),0);
      const masterKnownValue = holdings.filter(h => h[0] !== sourceCode && h[0] !== x.c.code &&
        masterKey(byCode.get(h[0])?.[ci("mf")])).reduce((s,h)=>s+Math.max(0,Number(h[3])||0),0);
      const overlapPct = x.master && total>0 ? 100*overlapValue/total : null;
      const coveragePct = total>0 ? 100*masterKnownValue/total : null;
      let annualReturn = null, volatility = null, positiveYears = null, riskAdjusted = null, matchedYears = [];
      if (matchedCodes.has(x.c.code)) {
        const rr = matched.map(y => x.row[ci("yr")][y.index]), avg = mean(rr);
        annualReturn = (Math.pow(rr.reduce((p,v)=>p*(1+v/100),1),1/rr.length)-1)*100;
        volatility = Math.sqrt(rr.reduce((s,v)=>s+(v-avg)**2,0)/(rr.length-1));
        positiveYears = rr.filter(v=>v>0).length/rr.length*100;
        // Risk penalty, not Sharpe ratio: no risk-free assumption and only calendar-year observations.
        riskAdjusted = annualReturn - 0.5*volatility;
        matchedYears = matched.map(y=>y.year);
      }
      x.metrics = {annualReturn, volatility, positiveYears, riskAdjusted, matchedYears,
        feePct: x.fee, overlapPct, overlapCodes:[...new Set(overlap.map(h=>h[0]))],
        masterFund: x.row?.[ci("mf")] || null, masterCoveragePct: coveragePct,
        heldValue:x.held, matchedPeerCount:selected.length, sourceMaster:source?.[ci("mf")]||null};
    }
    const risks = current.map(x=>x.metrics.riskAdjusted).filter(valid);
    const consistency = current.map(x=>x.metrics.positiveYears).filter(valid);
    const knownFees = selected.map(x=>x.fee).filter(valid);
    const f = x => valid(x) ? x.toFixed(2) + "%" : "unknown";
    for (const x of current) {
      const m=x.metrics, scored=matchedCodes.has(x.c.code) && selected.length >= 2;
      // Historical series drive 80%; known fee and duplicate-master exposure are separate preference checks.
      // Unknown expense and absent master coverage are neutral, not treated as zero cost or zero overlap.
      const knownFeeScore = valid(x.fee) && knownFees.length>=2 ? peerPercentile(-x.fee,knownFees.map(v=>-v)) : 50;
      const overlapScore=valid(m.overlapPct) && m.overlapPct>0 ? Math.max(0,50-m.overlapPct) : 50;
      const score = scored ? Math.round((60*peerPercentile(m.riskAdjusted,risks)+20*peerPercentile(m.positiveYears,consistency)+10*knownFeeScore+10*overlapScore)/100*10)/10 : null;
      x.score=score;
      x.explanation=(score===null ? "Insufficient matched peer history for a comparative score." :
        yearsLabel+" CAGR "+f(m.annualReturn)+", annual-observation volatility "+f(m.volatility)+", positive years "+f(m.positiveYears)+".")+
        " Expense "+(valid(m.feePct)?f(m.feePct)+" (user entered; not deducted again from published returns).":"unknown; not assumed free.")+
        (m.overlapCodes.length?" Same listed master fund also in "+m.overlapCodes.join(", ")+" ("+f(m.overlapPct)+" of current holdings, excluding source and destination).":
        " No duplicate master fund detected in available holdings metadata; not proof of diversification.");
    }
    return current.sort((a,b)=>(b.score??-1)-(a.score??-1) || b.held-a.held || a.c.code.localeCompare(b.c.code))
      .map(x=>({...x.c,score:x.score,explanation:x.explanation,metrics:x.metrics}));
  }
  root.TaxFundsRanking = {rank};
})(typeof window !== "undefined" ? window : globalThis);
