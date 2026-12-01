#!/usr/bin/env python3
"""Drop 1.10: the road to 150,000 stores. Shopify stores straight from Common Crawl's index, checked live.

Every Shopify store keeps its <handle>.myshopify.com address. Common Crawl's URL index lists every such address its
crawls saw, sorted, so the part of the index for "com,myshopify," is a few dozen compressed blocks per crawl, read
with HTTP range requests from data.commoncrawl.org (index.commoncrawl.org, the CDX server, is not needed). Each handle
is then asked for /meta.json (name, country, currency, its own domain) and /products.json?limit=8 (a live catalogue
with real products, prices and pictures), with an adaptive rate (it slows down on 429s), and kept only if it is a real,
open, public store that sells real things (no password page, closed, empty, test or dev store, no adult, gambling,
weapons, drugs, tobacco or vape, no services, clubs or dues, no junk names). Every step checkpoints to files in OUT,
so any step can be stopped and rerun to resume.

  python3 -I scripts/stores/myshopify.py collect OUT [--crawls 6]     # handles from the newest crawls -> OUT/handles.tsv
  python3 -I scripts/stores/myshopify.py probe OUT [--threads 24] [--rate 20]   # -> OUT/probe.jsonl (append, resumable)
  python3 -I scripts/stores/myshopify.py build OUT [--out OUT/new-stores.txt]   # -> stores-more lines, deduped against the directory
  python3 -I scripts/stores/myshopify.py stats OUT                    # counts, rate and ETA
  python3 -I scripts/stores/myshopify.py run OUT [--crawls 12]        # collect and probe together, round after round

The lines are in the src/stores-more.txt format (Name|domain|cat|countries; every one is Shopify). Generic client name StoreDirectoryCheck, one
request at a time per store, gzip, no cookies. Run it from a scratch folder; OUT can be anywhere.
"""
import collections, gzip, json, os, random, re, subprocess, sys, threading, time, urllib.error, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
UA = 'StoreDirectoryCheck/1.0'
CC = 'https://data.commoncrawl.org'

# the shop rules shared with build-ext.py and post.py (one source of truth): what is not a shop, categories, names
_ns = {'__name__': 'shared'}
_src = open(os.path.join(HERE, 'build-ext.py'), encoding='utf-8').read()
exec('import sys, json, re, html, unicodedata, collections\n' + _src[_src.index('def reg(h):'):_src.index('PSEARCH =')], _ns)
_post = open(os.path.join(HERE, 'post.py'), encoding='utf-8').read()
exec('import re\n' + '\n'.join(l for l in _post.split('\n') if re.match(r'^(GAMB|NONRETAIL|BADPROD) = ', l)), _ns)
BAD, NOT_SHOP, GAMB, NONRETAIL, BADPROD = _ns['BAD'], _ns['NOT_SHOP'], _ns['GAMB'], _ns['NONRETAIL'], _ns['BADPROD']
category, asc, norm, CUR, GENERIC, LEGAL = _ns['category'], _ns['ascii'], _ns['norm'], _ns['CUR'], _ns['GENERIC'], _ns['LEGAL']
TESTY = re.compile(r'\b(test|testing|tester|dev|develop\w*|staging|stage|sandbox|demo|sample|example|dummy|my store|my shop|my first store|untitled|template|theme|playground|practice|trial|copy of|clone|preview|lorem|ipsum|asdf|qwerty|zzz|xxx)\b', re.I)
EXTRA_BAD = re.compile(r'\b(vape\w*|vaping|smoke ?shop|smoking (pipes?|accessories|supplies)|smokeless tobacco|kratom|delta ?[89]|thc\w*|cbd|420|stoned|dispensary|ammo|ammunition|(?<!glue )(?<!nerf )(?<!heat )(?<!spray )(?<!water )(?<!massage )(?<!paint )(?<!caulk )(?<!grease )(?<!foam )(?<!bubble )(?<!toy )guns?|firearms?|brass knuckles|sex|sexy|xxx|nsfw|erotic\w*|escort\w*|casino\w*|betting|sportsbook|slots? (online|gacor|machines?)|gambl\w*|lottery|counterfeit|fake (bags|watches)|steroids?|research peptides?|peptides? for sale|sarms|nootropic\w*|psychedelic\w*|magic mushrooms?|shrooms|mushroom (gummies|chocolates?)|nicotine|tobacco|cigars?|cigarettes?|hookah|shisha|bongs?)\b', re.I)


def arg(name, default=None, cast=str):
    return cast(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default


def get(url, timeout=30, headers=None, tries=6):
    h = {'User-Agent': UA, 'Accept-Encoding': 'gzip'}
    h.update(headers or {})
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout) as r:
                b = r.read()
                return gzip.decompress(b) if r.headers.get('Content-Encoding') == 'gzip' else b
        except urllib.error.HTTPError as e:
            if e.code in (404, 403):
                raise
            time.sleep(min(60, 3 * 2 ** t) + random.random())
        except Exception:
            time.sleep(min(60, 3 * 2 ** t) + random.random())
    raise RuntimeError('gave up on ' + url)


# ---------------------------------------------------------------- 1. collect
def crawls(out, n):
    """the newest crawls that have a URL index: CC-MAIN-YYYY-WW, found by asking for each week's cc-index.paths.gz
    (404: no such crawl; a 503 means busy, so that week is asked again next time)"""
    f = os.path.join(out, 'crawls.json')
    known = json.load(open(f)) if os.path.exists(f) else {}
    year = time.gmtime().tm_year
    for y in (year, year - 1, year - 2):
        for w in range(53, 0, -1):
            c = f'CC-MAIN-{y}-{w:02d}'
            if c in known: continue
            if sum(1 for v in known.values() if v) >= n: break
            try:
                urllib.request.urlopen(urllib.request.Request(f'{CC}/crawl-data/{c}/cc-index.paths.gz', method='HEAD', headers={'User-Agent': UA}), timeout=30)
                known[c] = True
            except urllib.error.HTTPError as e:
                if e.code == 404: known[c] = False
            except Exception:
                pass
            json.dump(known, open(f, 'w'))
            time.sleep(0.3)
    return sorted([c for c, ok in known.items() if ok], reverse=True)[:n]


def collect(out):
    n = arg('--crawls', 6, int)
    os.makedirs(out, exist_ok=True)
    done_f = os.path.join(out, 'collected.json')
    done = json.load(open(done_f)) if os.path.exists(done_f) else {}
    hf = os.path.join(out, 'handles.tsv')
    seen = {}
    if os.path.exists(hf):
        for l in open(hf):
            p = l.rstrip('\n').split('\t')
            if len(p) >= 2: seen[p[0]] = p[1]
    for c in crawls(out, n):
        if done.get(c) == 'all':
            continue
        print('crawl', c, flush=True)
        idx_f = os.path.join(out, f'cluster-{c}.idx')
        if not os.path.exists(idx_f):
            lines, prev = [], None
            raw = get(f'{CC}/cc-index/collections/{c}/indexes/cluster.idx', timeout=300).decode('utf-8', 'replace').split('\n')
            for l in raw:
                if l.startswith('com,myshopify,'):
                    if prev and not lines: lines.append(prev)
                    lines.append(l)
                elif lines:
                    lines.append(l); break  # the block after the last one may still start with our prefix's tail
                prev = l
            open(idx_f, 'w').write('\n'.join(lines))
        blocks = [l.split('\t') for l in open(idx_f).read().split('\n') if l]
        got = set(done.get(c, []) if isinstance(done.get(c), list) else [])
        f = open(hf, 'a')
        for i, b in enumerate(blocks):
            key = b[1] + ':' + b[2]
            if key in got: continue
            try: data = get(f'{CC}/cc-index/collections/{c}/indexes/{b[1]}', headers={'Range': f'bytes={b[2]}-{int(b[2]) + int(b[3]) - 1}'}, timeout=90)
            except Exception as e:  # Common Crawl is busy: leave this block for the next run
                print(f'  block {i + 1}/{len(blocks)} skipped for now: {e}', flush=True); time.sleep(30); continue
            text = zlib.decompress(data, 16 + zlib.MAX_WBITS).decode('utf-8', 'replace')
            new = 0
            for l in text.split('\n'):
                m = re.match(r'com,myshopify,([a-z0-9][a-z0-9-]{0,62})\)\S* \d+ (.*)', l)
                if not m: continue
                h = m.group(1)
                try: st = str(json.loads(m.group(2)).get('status', ''))
                except Exception: st = ''
                # remember the best status seen: 200 beats a redirect beats anything else
                rank = {'200': 3, '301': 2, '302': 2}.get(st, 1)
                if h not in seen or rank > {'200': 3, '301': 2, '302': 2}.get(seen[h], 1):
                    if h not in seen: new += 1
                    seen[h] = st; f.write(f'{h}\t{st}\t{c}\n')
            f.flush(); got.add(key)
            done[c] = sorted(got); json.dump(done, open(done_f, 'w'))
            print(f'  block {i + 1}/{len(blocks)}: {new} new handles, {len(seen)} in all', flush=True)
            time.sleep(0.5)
        if len(got) == len(blocks): done[c] = 'all'; json.dump(done, open(done_f, 'w'))
    print('handles', len(seen), flush=True)


# ---------------------------------------------------------------- 2. probe
class Rate:
    """an adaptive request rate: halves on a 429 or a burst of failures, creeps back up while answers are good"""
    def __init__(self, rate, top):
        self.rate, self.top, self.lock, self.next = rate, top, threading.Lock(), time.time()
    def wait(self):
        with self.lock:
            now = time.time(); t = max(now, self.next); self.next = t + 1 / self.rate
        if t > now: time.sleep(t - now)
    def ok(self):
        with self.lock: self.rate = min(self.top, self.rate * 1.01)
    def slow(self):
        with self.lock: self.rate = max(1.0, self.rate * 0.6); self.next = time.time() + 2


def fetch_json(url, rate, timeout=20):
    rate.wait()
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json', 'Accept-Encoding': 'gzip'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            b = r.read(3_000_000)
            if r.headers.get('Content-Encoding') == 'gzip': b = gzip.decompress(b)
            final = r.geturl()
            try: return 200, json.loads(b), final
            except Exception: return 200, None, final  # HTML: a password page or a theme page
    except urllib.error.HTTPError as e:
        return e.code, None, url
    except Exception as e:
        return 0, None, type(e).__name__


def probe_one(h, rate):
    base = f'https://{h}.myshopify.com'
    st, meta, _ = fetch_json(base + '/meta.json', rate)
    if st == 429: rate.slow(); return {'h': h, 'r': 'retry', 'st': 429}
    if st == 0: return {'h': h, 'r': 'retry', 'st': 0}
    if st != 200 or not isinstance(meta, dict):
        return {'h': h, 'r': 'closed', 'st': st}  # 402 frozen, 404 gone, 423 locked, HTML
    rate.ok()
    st2, prods, final = fetch_json(base + '/products.json?limit=8', rate)
    if st2 == 429: rate.slow(); return {'h': h, 'r': 'retry', 'st': 429}
    if st2 == 0: return {'h': h, 'r': 'retry', 'st': 0}
    m = {k: meta.get(k) for k in ('name', 'country', 'currency', 'domain', 'description', 'published_products_count')}
    if st2 in (401, 403) or (st2 == 200 and prods is None) or '/password' in str(final):
        return {'h': h, 'r': 'password', 'm': m}
    if st2 != 200: return {'h': h, 'r': 'closed', 'st': st2, 'm': m}
    ps = []
    for p in (prods or {}).get('products', [])[:8]:
        vs = p.get('variants') or []
        prices = [float(v.get('price') or 0) for v in vs if v.get('price')]
        ps.append({'t': str(p.get('title', ''))[:120], 'y': str(p.get('product_type', ''))[:60], 'g': (p.get('tags') or [])[:8] if isinstance(p.get('tags'), list) else str(p.get('tags', ''))[:200],
                   'v': str(p.get('vendor', ''))[:60], 'p': max(prices) if prices else 0, 'i': 1 if p.get('images') else 0, 'a': 1 if any(v.get('available') for v in vs) else 0})
    return {'h': h, 'r': 'ok' if ps else 'empty', 'm': m, 'p': ps}


def probe(out):
    threads, rate0 = arg('--threads', 24, int), arg('--rate', 20.0, float)
    hf, pf = os.path.join(out, 'handles.tsv'), os.path.join(out, 'probe.jsonl')
    done, tries = set(), collections.Counter()
    if os.path.exists(pf):
        for l in open(pf):
            try: r = json.loads(l)
            except Exception: continue
            if r.get('r') == 'retry': tries[r['h']] += 1
            else: done.add(r['h'])
    handles = {}
    for l in open(hf):
        p = l.rstrip('\n').split('\t')
        if len(p) >= 2: handles[p[0]] = p[1]
    # the most promising first: a myshopify address that redirected in a crawl (to the store's own domain), then the
    # rest, and last those that answered 200 there (no domain of their own then: in 1.10 most of those were left out)
    order = sorted((h for h in handles if h not in done and tries[h] < 3), key=lambda h: ({'301': 0, '302': 0, '200': 2}.get(handles[h], 1), h))
    print(f'{len(done)} probed, {len(order)} to go', flush=True)
    rate = Rate(rate0, max(rate0 * 2, 40))
    lock, f, t0, n = threading.Lock(), open(pf, 'a'), time.time(), [0]

    def one(h):
        try: r = probe_one(h, rate)
        except Exception as e: r = {'h': h, 'r': 'retry', 'st': type(e).__name__}
        r['t'] = int(time.time())
        with lock:
            f.write(json.dumps(r, ensure_ascii=False) + '\n'); n[0] += 1
            if n[0] % 500 == 0:
                f.flush(); el = time.time() - t0
                print(f'{n[0]} probed in {el:.0f}s ({n[0] / el:.1f}/s, rate {rate.rate:.1f} req/s)', flush=True)

    with ThreadPoolExecutor(threads) as ex:
        list(ex.map(one, order))
    f.close()
    print('probe finished', flush=True)


# ---------------------------------------------------------------- 3. build
def codes():
    js = "const S=require(%r);const L=S.STORES.filter(s=>!s.mono);process.stdout.write(JSON.stringify({c:Object.keys(S.COUNTRIES),d:L.map(s=>s.domain),n:L.map(s=>s.name)}))" % os.path.join(ROOT, 'src', 'stores.js')
    return json.loads(subprocess.check_output(['node', '-e', js]))


def host_of(d):
    return re.sub(r'^www\.', '', str(d or '').lower().strip().split('/')[0])


def verdict(r, CODES):
    """(line fields, None) for a store Drop keeps, or (None, why) for one it leaves out"""
    if r.get('r') != 'ok': return None, r.get('r')
    m, ps = r.get('m') or {}, r.get('p') or []
    host = host_of(m.get('domain')) or f"{r['h']}.myshopify.com"
    own = not host.endswith('.myshopify.com')
    raw = str(m.get('name') or '')
    for a, b in (('ø', 'o'), ('Ø', 'O'), ('æ', 'ae'), ('Æ', 'AE'), ('ß', 'ss'), ('ł', 'l'), ('Ł', 'L'), ('đ', 'd'), ('Đ', 'D'), ('œ', 'oe'), ('&amp;', '&')):
        raw = raw.replace(a, b)
    name = asc(raw)
    # a name in another script: the store's own domain, as a word ("nanatako.net" -> "Nanatako")
    if len(re.sub(r'[^A-Za-z]', '', name)) < 2 or len(name) < len(raw.strip()) * 0.5:
        lab = host.split('.')[0] if not host.startswith(('shop.', 'store.', 'www.')) else host.split('.')[1]
        name = ' '.join(w.capitalize() for w in lab.split('-') if w)
    if name.islower() and ' ' not in name and len(name) > 3: name = name[0].upper() + name[1:]
    if name.isupper() and len(name) > 5: name = ' '.join(w.capitalize() if len(w) > 3 else w for w in name.split())
    name = LEGAL.sub('', re.sub(r'\s+', ' ', name.replace('|', ' '))).strip(' -.,:\'"')
    name = re.sub(r'\s*\(\s*\)', ' ', name)  # empty brackets left by another script
    name = re.sub(r'\s*[\(\[][^\)\]]*[\)\]]?\s*$', '', name).strip(' -.,:')  # "(MI)", "(.com)" or a cut-off "(MI" at the end
    name = re.sub(r'\s+', ' ', name).strip().lstrip('#@*!~.-_ ')
    real = [p for p in ps if p['p'] > 0 and p['i']]
    if len(real) < 3: return None, 'fewer than 3 real products with prices and pictures'
    if not own: return None, 'no domain of its own (myshopify.com only)'
    if not name or len(name) < 2 or len(name) > 48 or GENERIC.match(name) or re.match(r'^[\W\d_]+$', name) or re.match(r'^[a-z0-9]{6}-[a-z0-9]{2}$', name.lower()):
        return None, 'junk name'
    if TESTY.search(name) or TESTY.search(host.split('.')[0].replace('-', ' ')): return None, 'test or dev store'
    ptext = ' '.join(' '.join([p['t'], p['y'], ' '.join(p['g']) if isinstance(p['g'], list) else p['g']]) for p in ps)
    text = asc(name + ' ' + str(m.get('description') or '') + ' ' + host.replace('-', ' ').replace('.', ' '))
    if BAD.search(text) or BAD.search(asc(ptext)) or EXTRA_BAD.search(text) or EXTRA_BAD.search(asc(ptext)):
        return None, 'adult, gambling, weapons, drugs, tobacco or vape'
    if len(GAMB.findall(text)) >= 2: return None, 'gambling front'
    if NOT_SHOP.search(asc(name)) or NONRETAIL.search(asc(name)): return None, 'service, club or media, not a shop'
    if sum(bool(BADPROD.search(asc(p['t']))) for p in ps) * 2 >= len(ps): return None, 'sells dues, tickets, classes or services'
    if re.search(r'\.(org|edu|gov|mil|int)(\.[a-z]{2})?$', host): return None, 'organisation'
    if _ns['SKETCHY_TLD'].search(host): return None, 'sketchy domain'
    if max(p['p'] for p in real) > 1e6: return None, 'junk prices'
    cat = category(text, asc(ptext), host.split('.')[0]) or 'indie'
    cty = str(m.get('country') or '').upper()
    cur = str(m.get('currency') or '').upper()
    cs = [c for c in dict.fromkeys([cty, CUR.get(cur, '')]) if c and c in CODES][:2] or ['WW']
    return [name, host, cat, ','.join(cs)], None


def build(out):
    pf = os.path.join(out, 'probe.jsonl')
    dest = arg('--out', os.path.join(out, 'new-stores.txt'))
    C = codes()
    CODES = set(C['c'])
    have = {host_of(d) for d in C['d']}
    names = {norm(n) for n in C['n']}
    rows = {}
    for l in open(pf):
        try: r = json.loads(l)
        except Exception: continue
        if r.get('r') != 'retry' or r['h'] not in rows: rows[r['h']] = r
    why, keep, seen_host, seen_name = collections.Counter(), [], set(), set()
    for h, r in rows.items():
        line, w = verdict(r, CODES)
        if not line: why[w] += 1; continue
        host, nn = line[1], norm(line[0])
        if host in have or host in seen_host: why['already in the directory'] += 1; continue
        if nn in seen_name and len(nn) < 6: why['same name as another store'] += 1; continue
        seen_host.add(host); seen_name.add(nn)
        keep.append(line)
    keep.sort(key=lambda x: (x[0].lower(), x[1]))
    open(dest, 'w').write('\n'.join('|'.join(x) for x in keep) + '\n')
    print(f'{len(rows)} probed, {len(keep)} kept -> {dest}')
    for w, n in why.most_common(): print(f'  left out {n}: {w}')
    return keep


def stats(out):
    pf, hf = os.path.join(out, 'probe.jsonl'), os.path.join(out, 'handles.tsv')
    nh = sum(1 for _ in open(hf)) if os.path.exists(hf) else 0
    rs, ts = collections.Counter(), []
    seen = set()
    for l in open(pf):
        try: r = json.loads(l)
        except Exception: continue
        if r.get('r') != 'retry': seen.add(r['h'])
        rs[r.get('r')] += 1; ts.append(r.get('t', 0))
    ts = [t for t in ts if t]
    el = (max(ts) - min(ts)) if len(ts) > 1 else 0
    rate = len(ts) / el if el else 0
    print(f'handles {nh}, probed {len(seen)}, results {dict(rs)}')
    if rate:
        print(f'rate {rate:.1f} stores/s; {nh - len(seen)} left, about {(nh - len(seen)) / rate / 3600:.1f} h')


def run(out):
    """collect and probe together: the collector keeps adding handles while the prober works through them, round after
    round, until every crawl is read and every handle asked (stop it any time; rerun to resume)"""
    t = threading.Thread(target=collect, args=(out,), daemon=True); t.start()
    while True:
        while not os.path.exists(os.path.join(out, 'handles.tsv')): time.sleep(5)
        probe(out)
        if not t.is_alive():
            probe(out); break
        time.sleep(30)
    stats(out)


if __name__ == '__main__':
    cmd, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    {'collect': collect, 'probe': probe, 'build': build, 'stats': stats, 'run': run}[cmd](out)
