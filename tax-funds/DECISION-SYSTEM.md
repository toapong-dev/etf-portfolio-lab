# Tax Funds Decision System

This upgrade preserves the existing rebalancing, CSV import, local portfolio storage, and fund database. The public repository contains only source and fictional demo data.

## What's new

- **Decision comparison:** four plans using the same current holdings (or holdings + pending orders), horizon, selected Bear/Base/Bull/Custom category return assumptions and shared cash flows. Initial new money is allocated pro rata for the Hold/Switch baselines and toward eligible target gaps for the target-buy plans. Cash not allocated stays in a zero-return cash bucket. Net ending values reflect one-time switching fees and modeled out-of-market days; the optional incremental TER adjustment applies to switched amounts only if assumed returns are gross of ongoing expenses. This comparison models drift, not future repeated switches or a staggered execution schedule. The original single-mix projection is retained and labeled gross of one-off switching costs.
- **Risk/stress:** matched complete calendar-year observations, 80% covered-value minimum, at least three years; volatility and year-end drawdown (not intra-year drawdown). Editable deterministic market/FX shocks, with effective unhedged exposure entered by the user. No estimate of actual fund duration or hedge ratio is invented.
- **Eligible fund ranking:** candidate matching still requires the same AMC and tax wrapper for switches. Rank by matched 3–5 year history risk/consistency, optional known expense data, and available master-fund overlap. Missing fees are neutral, not zero. Manually override eligible destinations. Ranking does not predict future performance.
- **Execution tracker:** explicitly save a proposed plan and mark each switch submitted/settled/cancelled. Holdings movements and pending orders are only evidence to reconcile; verify against actual broker confirmations. No execution or automatic modification of holdings/quota.
- **History and backups:** save dated holdings and distinct pending orders, target allocations and assumptions, plus execution history in local browser storage. Compare snapshots, restore plan settings, or export/import a private per-portfolio decision backup. Restore a full backup into an existing user portfolio; the fictional Demo is not a destination for real portfolio restoration. Keep backups private.
- **Snapshot history:** every snapshot records all tax funds, whichever view is open, and the page shows the change since the previous one. Export it as CSV files (`Snapshots`, one row each; `Snapshot holdings`, one row per fund; `Snapshot switches`, one row per suggested switch) or copy the latest rows to paste into Google Sheets. Nothing is sent anywhere by the page.
- **Saved plans:** save the targets, tolerance band and manual fund picks under a name, reopen any plan, and compare plans side by side (projected value, switches, fees, past risk, target mix). All plans use the same holdings, new money and return assumptions, and the comparison follows the Plan C route (switches plus new money). Each snapshot records the suggested switches of the plan on screen and of every saved plan, so filter by `Plan` before adding amounts up. Plans are kept in the browser per portfolio and are part of the private backup.

A tax deduction, contribution eligibility and fund restrictions must be verified against current provider records before transactions. No actual orders are placed.

## Test

From the repository root: `node tax-funds/test.cjs`.

Tests use the public fund database and the in-page fictional Demo, a synthetic DOM, and an independent fictional ฿100,000 hold/switch example. The one-year gross/fee-adjusted expected results are ฿105,200 and ฿104,980 (Hold ฿102,000). Includes scope and fee input behavior, backup and checklist logic. Open the demo in a real browser before merging/deploying; browser-local data remains private and is not part of the test.
