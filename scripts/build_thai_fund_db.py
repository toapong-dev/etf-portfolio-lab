"""Convert the monthly Thai fund database (.xlsx) into the compact JSON the /thai-funds-backtest page loads.

Usage: python3 -I scripts/build_thai_fund_db.py <xlsx file or folder> <out.json>

- Given a folder, it uses the workbook whose data sheet has the latest date. The data sheet is the one named
  DDMMYYYY (for example 30112026 = 30 Nov 2026); that date is the database's "as of" date.
- Only the fund table is exported (category, style, type, dividend, AMC, code, master fund, trailing 1M..10Y
  returns and calendar-year returns). Other sheets, such as the "Fund Data" holdings template, are ignored.
- Values are kept exactly as in the file (percent). "-" or blank becomes null. Nothing is filled in.
- Standard library only (zipfile + XML), like the other scripts in this repo.
"""
import json, os, re, sys, zipfile, datetime
import xml.etree.ElementTree as ET

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
TRAIL = ['1M', '3M', '6M', '1Y', '3Y', '5Y', '10Y']

def col_index(ref):
    n = 0
    for ch in re.match(r'[A-Z]+', ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1

def read_sheets(path):
    z = zipfile.ZipFile(path)
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', NS):
            shared.append(''.join(t.text or '' for t in si.iter('{%s}t' % NS['m'])))
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    target = {r.get('Id'): r.get('Target') for r in rels}
    out = {}
    for s in wb.find('m:sheets', NS):
        t = target[s.get('{%s}id' % NS['r'])].lstrip('/')
        out[s.get('name')] = (z, t if t.startswith('xl/') else 'xl/' + t, shared)
    return out

def rows_of(z, part, shared):
    rows = []
    for row in ET.fromstring(z.read(part)).iter('{%s}row' % NS['m']):
        vals = {}
        for c in row.findall('m:c', NS):
            t, v = c.get('t'), c.find('m:v', NS)
            if t == 'inlineStr':
                x = ''.join(e.text or '' for e in c.iter('{%s}t' % NS['m']))
            elif v is None:
                continue
            elif t == 's':
                x = shared[int(v.text)]
            elif t in ('str', 'e'):
                x = v.text
            elif t == 'b':
                x = v.text == '1'
            else:
                f = float(v.text); x = int(f) if f.is_integer() else f
            vals[col_index(c.get('r'))] = x
        if vals:
            rows.append([vals.get(i) for i in range(max(vals) + 1)])
    return rows

def data_sheet(path):
    sh = read_sheets(path)
    dated = [(datetime.date(int(n[4:]), int(n[2:4]), int(n[:2])), n) for n in sh if re.fullmatch(r'\d{8}', n.strip())]
    if not dated:
        sys.exit(f'{path}: no sheet named DDMMYYYY')
    d, name = max(dated)
    return d, name, sh[name]

def num(x):
    if x is None or isinstance(x, bool): return None
    if isinstance(x, (int, float)): return round(float(x), 4)
    s = str(x).strip().replace(',', '')
    if s in ('', '-', '–', 'N/A', 'n/a'): return None
    try: return round(float(s), 4)
    except ValueError: return None

def build(src, out):
    files = [src] if os.path.isfile(src) else [os.path.join(src, f) for f in os.listdir(src) if f.lower().endswith('.xlsx') and not f.startswith('~$')]
    if not files: sys.exit(f'no .xlsx in {src}')
    best = max((data_sheet(f) + (f,) for f in files), key=lambda x: x[0])
    asof, name, (z, part, shared), path = best
    rows = rows_of(z, part, shared)
    head = [str(h).replace('\xa0', ' ').strip() if h is not None else '' for h in rows[0]]
    def find(label):
        for i, h in enumerate(head):
            if h.lower() == label.lower(): return i
        sys.exit(f'column {label!r} not found in sheet {name}; header is {head}')
    ci = {k: find(k) for k in ['AVP Category', 'Style', 'Fund Type', 'Dividend', 'AMC', 'Fund Code', 'Master Fund']}
    ti = [find(k) for k in TRAIL]
    years = sorted(int(float(h)) for h in head if re.fullmatch(r'(19|20)\d\d(\.0)?', h))
    yi = [head.index(str(y)) if str(y) in head else head.index(f'{y}.0') for y in years]
    cats, amcs, funds, seen, problems = [], [], [], set(), []
    def ix(lst, v):
        if v not in lst: lst.append(v)
        return lst.index(v)
    for r in rows[1:]:
        r = r + [None] * (len(head) - len(r))
        code = (str(r[ci['Fund Code']]).strip() if r[ci['Fund Code']] is not None else '')
        if not code: continue
        if code in seen: problems.append(f'duplicate code {code} (kept first)'); continue
        seen.add(code)
        mf = r[ci['Master Fund']]
        funds.append([code, ix(cats, str(r[ci['AVP Category']] or '').strip()), str(r[ci['Style']] or ''), str(r[ci['Fund Type']] or ''),
                      str(r[ci['Dividend']] or ''), ix(amcs, str(r[ci['AMC']] or '').strip()), str(mf).strip() if mf else '',
                      [num(r[i]) for i in ti], [num(r[i]) for i in yi]])
    doc = {'asof': asof.isoformat(), 'sheet': name, 'file': os.path.basename(path),
           'built': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
           'note': 'Returns in percent, as published in the fund database. Trailing 3Y/5Y/10Y are annualized. null = no data.',
           'trailing': TRAIL, 'years': years, 'cats': cats, 'amcs': amcs,
           'cols': ['t', 'cat', 'style', 'type', 'div', 'amc', 'mf', 'tr', 'yr'], 'funds': funds, 'problems': problems}
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, 'w', encoding='utf8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{os.path.basename(path)} sheet {name}: {len(funds)} funds, years {years[0]}-{years[-1]}, as of {asof} -> {out} ({os.path.getsize(out)//1024} KB)')
    for p in problems: print('  ', p)

if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    build(sys.argv[1], sys.argv[2])
