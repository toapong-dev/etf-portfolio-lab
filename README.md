# ETF Portfolio Lab

A light-theme, single-page dashboard for comparing US-listed ETFs and testing portfolio allocations.

- Pick any of ~5,700 US ETFs. See a total-return chart (1D to ALL) and a performance table (1M to 20Y, volatility, max drawdown).
- Track each fund and the whole portfolio. The default portfolio is VT 40, QQQ 5, SMH 5, VDC 10, XLV 10, SCHD 10, SGOV 15, Optionality 5. Thai feeder fund labels are optional.
- Optimize the weights in the browser with these models:
  - equal weight and inverse volatility
  - Ledoit-Wolf shrinkage min-variance and max Sharpe
  - Black-Litterman with your own views
  - risk parity (ERC) and hierarchical risk parity (HRP)
  - Mean-CVaR and max diversification
- Compare the models side by side and stress-test them in the simulator (return estimation noise, correlation spikes).

Everything runs client-side. There is no server and no build step for the page.

## Layout

| Path | What it is |
| --- | --- |
| `index.html` | The whole app (HTML, CSS, JS; Chart.js from cdnjs). |
| `scripts/refresh.py` | Rebuilds the dataset into `<workdir>/out/` (`etfs.json` plus `d/<k>.json` shards). |
| `thai/scripts/sec_fetch.py` | Downloads Thai fund NAV, dividends and fund profiles from the SEC Thailand Open API. |
| `thai/scripts/finno_fill.py` | Fills recent NAV gaps from Finnomena when the SEC daily-info feed lags. |
| `thai/scripts/build.py` | Turns that into the same `etfs.json` + shards format for the Thai page. |
| `thai/scripts/make_page.py` | Generates `thai/index.html` from `index.html`, so both pages share one codebase. |
| `scripts/build_thai_fund_db.py` | Converts the monthly Thai fund database `.xlsx` in `data/thai-fund-db/` into `thai-funds-backtest/funddb.json`. |
| `thai-funds-backtest/` | The Thai fund backtest page (`index.html`, `engine.js`, `funddb.json`). |
| `tax-funds/` | The Thai tax fund rebalancing page (`index.html`). |
| `.github/workflows/refresh-and-deploy.yml` | Rebuilds both datasets Tue–Sat at 10:47 Bangkok time and deploys to GitHub Pages. |

The data files (~31 MB) are generated, not committed.

## Data

- Prices and dividends come from the public Yahoo mirror at [`alm0421/alm0421`](https://github.com/alm0421/alm0421) (`data/prices/<TICKER>.csv`, `data/funds_meta.json`).
- Total return is rebuilt from close plus dividend, because the mirror's `adj_close` lags recent payouts. A few missing dividends (SGOV, VT, QQQ, SMH) are filled from `a23882005/LivingWaterAI`.
- Data cleaning:
  - One-day spikes greater than 1.6× that reverse the next day are removed as bad ticks.
  - Funds with no data for more than 35 days are dropped.
- **VHYA** (Vanguard FTSE All-World High Dividend Yield UCITS, USD Acc) is not US-listed, so it is a **proxy**:
  - 38.5% VYM plus 61.5% VYMI, rebalanced monthly
  - minus a 0.16%/yr fee gap
  - Further proxies are added in `PROXIES` in `refresh.py`.

This is for research and education, not investment advice.

## Thai fund version (`/thai`)

This page has the same charts, table, optimizers and simulator as the US page, but uses Thai mutual funds: every class, including RMF, SSF and Thai ESG.

- **Data:** daily NAV and dividends since 2016, from the [SEC Thailand Open API](https://api-portal.sec.or.th). If that feed lags, recent missing days are filled from [Finnomena](https://www.finnomena.com)'s public fund API. Total return reinvests each dividend on the day the NAV goes ex-dividend. Returns are in baht.
- **Key:** set it up once by saving a free SEC Open API key as the repository secret `SEC_API_KEY` (or `InvestorBotFundNAV`). The key needs the fund general-info, factsheet and daily-info products.
- **History:** stored on the `thai-data` branch.
  - The first run downloads about 10 years of NAV, which takes a few hours. The page fills in as it goes.
  - Later runs only fetch the latest two months from the SEC, then fill any remaining recent gaps from Finnomena.
- **Other conventions:**
  - **Cash and Sharpe ratio:** "Optionality" cash and the Sharpe ratio use the largest Thai money-market fund.
  - **Annualizing:** uses the number of Thai NAV days per year.

## Thai fund backtest (`/thai-funds-backtest`)

A backtest and optimizer page for Thai mutual funds that uses the monthly **fund database** (`.xlsx`) as its main history.

- **Picker:** search any of the ~5,400 funds in the database by code, master fund, category or AMC, set weights, and normalize to 100%. The default portfolio is **Fund1** (SCBRMWORLD(A) 30, SCBRMGHC 10, SCBRMSEMI 10, SCBRMAXJ 10, SCBRMEU 10, SCBGOLDHRMF 10, SCBRM1 20, Optionality 0% earning B-TNTV).
- **Backtest:** growth of 100, drawdown chart, CAGR, volatility, Sharpe (risk-free rate editable, default 1.5%), max drawdown with peak, trough and recovery dates. Rebalancing: none, monthly, quarterly or yearly. Optional benchmark, default K-WORLDX.
- **Periods:** YTD, 1Y, 3Y, 5Y, 10Y, since the common start and every calendar year, each with return, annualized return and max drawdown. A period is N/A when any fund lacks data for all of it.
- **Short history:** either start when every fund has data, or exclude funds with under 1/3/5/10 years (the page lists what it excluded and rescales the rest).
- **Optimizer:** the same models as the ETF/Thai page (equal weight, inverse volatility, Ledoit-Wolf shrinkage min-variance, max Sharpe, risk parity ERC, HRP, mean-CVaR, max diversification) plus per-fund min/max limits, **min max-drawdown**, an efficient frontier chart and "Apply" buttons. Results are in-sample.

### How the two data sources combine

1. **Fund database first.** Each fund's calendar-year returns (2014 onward) are chained into year-end values exactly as published. The database's trailing 1Y/3Y/5Y/10Y returns (3Y+ are annualized in the file) feed the 1Y–10Y rows, combined as buy-and-hold.
2. **Daily NAV only after it.** The SEC Thailand + Finnomena daily NAVs that power `/thai` are used only after the database's last year-end (for example 31 Dec 2025), as day-to-day ratios chained onto the last database value. They never replace a database number. Funds missing from the daily feed simply stop at the last database year-end.
3. Optional **Daily NAV** source: the whole backtest on the daily feed (2016 onward), for true monthly/quarterly rebalancing and intra-year drawdowns. The period table in database mode also shows a daily-NAV max drawdown column where every fund has daily data.

The `/thai` page itself is unchanged: its charts and optimizer work on daily NAVs, and the database has only one return per fund per year, so it cannot be spliced into a daily series without inventing the in-between days.

### Monthly update

1. Put the new workbook in `data/thai-fund-db/` (any file name ending in `.xlsx`). The data sheet must be named with its date as `DDMMYYYY`, as in `30112026`; the newest sheet date wins, so you can delete old files or keep them.
2. Commit and push to `main`. The **Refresh data and deploy** workflow runs `scripts/build_thai_fund_db.py` and publishes the new `funddb.json`.
3. Optional, to update the committed JSON too: `python3 -I scripts/build_thai_fund_db.py data/thai-fund-db thai-funds-backtest/funddb.json`.

Only the fund table is exported. Other sheets (such as the "Fund Data" holdings template) are ignored. The script uses the Python standard library only.

To preview locally, copy `thai-funds-backtest/` into a folder next to a `thai/` folder holding `etfs.json` and `d/` (from the live site or a local build), then serve that folder with `python3 -m http.server`. Without `thai/`, the page still works on the database alone.

## Tax fund rebalancing (`/tax-funds`)

Compares a portfolio of Thai tax-saving funds (RMF, ThaiESG, ThaiESGX, SSF, SSFX) with a target mix, then lists same-AMC switches, new-money buys, projections and the top 5 funds per category. Categories, fund houses and returns come from `thai-funds-backtest/funddb.json`.

**Never commit holdings.** The page ships with a made-up 10M THB demo only. Real holdings are uploaded as a CSV, pasted in or loaded from a backup file. The files are read in the browser, and holdings are kept in the browser's `localStorage`; nothing is sent to a server.

The CSV needs a fund column and a value column; wrapper, category, profit/loss and as-of date are optional. Rows that are not tax funds are skipped, and the page shows the changes before saving.

## Run locally

```bash
python3 -I scripts/refresh.py ./work      # ~2 min, needs curl and internet
cp index.html work/out/
cd work/out && python3 -m http.server 8000
# open http://localhost:8000
```

The page has to be served over HTTP, not opened as a file, because it fetches `etfs.json` and its shards.

## Deploy on GitHub Pages

1. Go to **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Go to **Actions → Refresh data and deploy** and click **Run workflow**. It also runs on every push to `main` and on the daily schedule.

On Pages, the **Refresh data** button checks for a newer published dataset. The Action is what rebuilds it.
