#!/usr/bin/env python3
"""Drop 1.9.2: which brands each Shopify store in the directory sells, for search (src/stockists.json).

Asks every Shopify store for its newest products (/products.json?limit=N, gzip, one request per store, a few stores at
a time, generic client name) and keeps the vendors (brands) it sells. Resumable: answers are appended to
OUT/vendors.jsonl; rerun the same command to carry on. Then `--build` writes src/stockists.json: for every brand sold
by two or more stores, the stores that sell it (multi-brand stores only: a store that only sells its own brand is left
out), which src/search.js uses to ask the right stores first.

  python3 scripts/stores/vendors.py OUT [--threads 16] [--limit 60]
  python3 scripts/stores/vendors.py OUT --build
"""
import gzip, json, os, re, subprocess, sys, threading, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
UA = 'StoreDirectoryCheck/1.0'


def stores():
    js = "const S=require(%r).STORES;process.stdout.write(JSON.stringify(S.map((s,i)=>[i,s.domain,s.name,!!s.shopify])))" % os.path.join(ROOT, 'src', 'stores.js')
    return json.loads(subprocess.check_output(['node', '-e', js]))


def norm(s):
    s = unicodedata.normalize('NFD', str(s or '')).encode('ascii', 'ignore').decode().lower().replace('&', ' and ')
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


def fetch(domain, limit):
    base = 'https://' + (domain if '.' in domain.split('/')[0] else domain)
    req = urllib.request.Request(f'{base}/products.json?limit={limit}', headers={'User-Agent': UA, 'Accept': 'application/json', 'Accept-Encoding': 'gzip'})
    with urllib.request.urlopen(req, timeout=20) as r:
        b = r.read(8_000_000)
        if r.headers.get('Content-Encoding') == 'gzip':
            b = gzip.decompress(b)
    j = json.loads(b)
    out = {}
    for p in j.get('products', []):
        v = str(p.get('vendor') or '').strip()
        if v:
            out[v] = out.get(v, 0) + 1
    return out


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    log = os.path.join(out, 'vendors.jsonl')
    if '--build' in sys.argv:
        return build(log)
    threads = int(sys.argv[sys.argv.index('--threads') + 1]) if '--threads' in sys.argv else 16
    limit = int(sys.argv[sys.argv.index('--limit') + 1]) if '--limit' in sys.argv else 60
    done = set()
    if os.path.exists(log):
        for line in open(log):
            try: done.add(json.loads(line)['d'])
            except Exception: pass
    todo = [s for s in stores() if s[3] and s[1] not in done]
    print(f'{len(done)} done, {len(todo)} to go', flush=True)
    lock = threading.Lock()
    f = open(log, 'a')

    def one(s):
        try: v = fetch(s[1], limit); e = None
        except Exception as ex: v = None; e = type(ex).__name__
        with lock:
            f.write(json.dumps({'d': s[1], 'v': v, 'e': e}) + '\n'); f.flush()

    with ThreadPoolExecutor(threads) as ex:
        list(ex.map(one, todo))
    print('finished', flush=True)


def build(log):
    rows = {}
    for line in open(log):
        try: r = json.loads(line)
        except Exception: continue
        if r.get('v'): rows[r['d']] = r['v']
    names = {s[1]: s[2] for s in stores()}
    by = {}
    for d, vs in rows.items():
        own = norm(names.get(d, ''))
        label = norm(d.split('.')[0])
        brands = {norm(v): n for v, n in vs.items() if norm(v) and norm(v) not in (own, label) and not own.startswith(norm(v)) and len(norm(v)) <= 40}
        if len(brands) < 3:  # a one-brand store: its own products only
            continue
        for v, n in brands.items():
            by.setdefault(v, []).append((n, d))
    out = {v: [d for n, d in sorted(l, key=lambda x: -x[0])[:40]] for v, l in by.items() if len(l) >= 2}
    path = os.path.join(ROOT, 'src', 'stockists.json')
    json.dump(dict(sorted(out.items())), open(path, 'w'), separators=(',', ':'))
    print(f'{len(rows)} stores answered, {len(out)} brands sold by two or more stores -> {path} ({os.path.getsize(path)} bytes)')


if __name__ == '__main__':
    main()
