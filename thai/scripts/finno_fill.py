"""Fill recent Thai NAV gaps from Finnomena's public API.

The SEC daily-info feed can lag or stall (in Dec 2026 it stopped at 26 Nov).
Finnomena usually has the latest 1–2 business days. This adds any missing
(fund, date) rows for the current and previous month and does not overwrite
a NAV already stored from the SEC.

Usage: python3 -I finno_fill.py <datadir>
"""
import os, sys, json, gzip, csv, io, time, datetime as dt, urllib.request, urllib.error
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed

DATA = sys.argv[1]
LIST_URL = 'https://www.finnomena.com/fn3/api/fund/public/list'
NAV_URL = 'https://www.finnomena.com/fn3/api/fund/v2/public/funds/{id}/nav/q?range=3M'
UA = {'User-Agent': 'etf-portfolio-lab/thai (NAV backfill)', 'Accept': 'application/json'}
T0 = time.time()
WORKERS = 8


def get_json(url, retries=5):
    last = None
    for i in range(retries):
        req = urllib.request.Request(url, headers=UA)
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                b = r.read()
                return json.loads(b) if b else {}
        except urllib.error.HTTPError as e:
            body = e.read()[:200]
            last = e
            if e.code in (401, 404, 422) or (400 <= e.code < 500 and e.code not in (403, 429, 421)):
                raise RuntimeError(f'HTTP {e.code} {url}: {body.decode("utf8", "replace")[:160]}')
            time.sleep(min(30, 1.5 * (i + 1)))
        except Exception as e:
            last = e
            time.sleep(min(30, 1.5 * (i + 1)))
    raise RuntimeError(f'failed {url}: {last}')


def norm(s):
    return ''.join(ch for ch in (s or '').upper() if ch.isalnum())


def load_map(profiles):
    by_class, by_abbr, by_norm = defaultdict(list), defaultdict(list), defaultdict(list)
    for p in profiles:
        cn = (p.get('fund_class_name') or '').strip()
        ab = (p.get('proj_abbr_name') or '').strip()
        if cn and cn.lower() != 'main':
            by_class[cn.upper()].append(p)
            by_norm[norm(cn)].append(p)
        if ab:
            by_abbr[ab.upper()].append(p)
            by_norm[norm(ab)].append(p)

    def pick(hits):
        if not hits:
            return None
        reg = [p for p in hits if p.get('fund_status') == 'Registered']
        use = reg or hits
        keys = {(p['proj_id'], p.get('fund_class_name') or 'main') for p in use}
        return next(iter(keys)) if len(keys) == 1 else None

    def lookup(short_code):
        sc = (short_code or '').strip()
        return pick(by_class.get(sc.upper())) or pick(by_abbr.get(sc.upper())) or pick(by_norm.get(norm(sc)))
    return lookup


def load_month(path):
    rows = {}
    if not os.path.exists(path):
        return rows
    with gzip.open(path, 'rt', encoding='utf8') as f:
        for r in csv.reader(f):
            if len(r) < 4:
                continue
            rows[(r[0], r[1], r[2])] = (r[3], r[4] if len(r) > 4 else '')
    return rows


def save_month(path, rows):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    items = sorted(rows.items(), key=lambda kv: (kv[0][0], kv[0][1], kv[0][2]))
    buf = io.StringIO()
    w = csv.writer(buf)
    for (pid, cls, day), (nav, aum) in items:
        w.writerow((pid, cls, day, nav, aum))
    tmp = path + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf8', compresslevel=9) as f:
        f.write(buf.getvalue())
    os.replace(tmp, path)


def max_date(navdir):
    latest = ''
    if not os.path.isdir(navdir):
        return latest
    for name in os.listdir(navdir):
        if not name.endswith('.csv.gz'):
            continue
        with gzip.open(os.path.join(navdir, name), 'rt', encoding='utf8') as f:
            for r in csv.reader(f):
                if len(r) >= 3 and r[2] > latest:
                    latest = r[2]
    return latest


pp = os.path.join(DATA, 'profiles.json.gz')
if not os.path.exists(pp):
    print('no profiles.json.gz; nothing to fill.'); sys.exit(0)

today = dt.date.today()
cur_m = today.strftime('%Y-%m')
prev_m = (today.replace(day=1) - dt.timedelta(days=1)).strftime('%Y-%m')
months = {cur_m, prev_m}
print(f'Finnomena fill for {prev_m} and {cur_m}; SEC latest {max_date(os.path.join(DATA, "nav")) or "none"}', flush=True)

lookup = load_map(json.load(gzip.open(pp, 'rt', encoding='utf8')))
funds = get_json(LIST_URL)
if not isinstance(funds, list):
    funds = (funds or {}).get('data') or []
mapped, skipped = [], 0
for f in funds:
    key = lookup(f.get('short_code') or '')
    if key:
        mapped.append((f['id'], key))
    else:
        skipped += 1
print(f'Finnomena funds {len(funds)}; mapped {len(mapped)}; unmatched {skipped}', flush=True)

existing = {m: load_month(os.path.join(DATA, 'nav', f'{m}.csv.gz')) for m in months}
added = {m: 0 for m in months}
failed = 0
done = 0

def navs_for(fid):
    j = get_json(NAV_URL.format(id=fid))
    return ((j.get('data') or {}).get('navs') or [])

with ThreadPoolExecutor(WORKERS) as ex:
    futs = {ex.submit(navs_for, fid): (fid, key) for fid, key in mapped}
    for fut in as_completed(futs):
        fid, (pid, cls) = futs[fut]
        done += 1
        try:
            navs = fut.result()
        except Exception as e:
            failed += 1
            if failed <= 5:
                print(f'  skip {fid}: {e}', flush=True)
            continue
        for it in navs:
            day = (it.get('date') or '')[:10]
            if day[:7] not in existing:
                continue
            k = (pid, cls, day)
            if k in existing[day[:7]]:
                continue
            val = it.get('value')
            if val in (None, ''):
                continue
            aum = it.get('amount')
            existing[day[:7]][k] = (val, '' if aum in (None, '') else aum)
            added[day[:7]] += 1
        if done % 500 == 0:
            print(f'  {done}/{len(mapped)} funds…', flush=True)

for m, rows in existing.items():
    if added[m] or not os.path.exists(os.path.join(DATA, 'nav', f'{m}.csv.gz')):
        save_month(os.path.join(DATA, 'nav', f'{m}.csv.gz'), rows)

latest = max_date(os.path.join(DATA, 'nav'))
state_p = os.path.join(DATA, 'state.json')
state = json.load(open(state_p)) if os.path.exists(state_p) else {}
state['fetched_utc'] = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
state['finno_fill'] = {'added': added, 'failed': failed, 'latest': latest, 'at': state['fetched_utc']}
json.dump(state, open(state_p, 'w'))
print(f'added {added}; failed {failed}; latest NAV {latest or "none"}; {int(time.time()-T0)}s', flush=True)
