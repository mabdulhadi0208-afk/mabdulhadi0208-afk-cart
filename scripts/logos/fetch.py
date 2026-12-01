#!/usr/bin/env python3
"""Fetch a sharp logo for every store in src/stores.js into src/ui/logos/<domain>.webp (512 x 512 by default).

Two steps, so the slow part runs once:
  1. fetch: for every store, download every candidate picture into a cache (default /tmp/drop-logos-cache/<domain>/):
       the store's own big icons: apple-touch-icon, the web app manifest icons, <link rel=icon sizes=...>,
       and for Shopify stores the theme's header logo on the Shopify CDN (asked for at width=1024),
       og:image only when its URL says it is a logo; then the icon services that serve big sizes
       (Google s2/favicons sz=256, gstatic faviconV2 size=256).
  2. pick: rank the cached candidates by the resolution they really have (an icon a service blew up from 32 px
     counts as 32 px), skip pictures that are a host's generic icon (the same picture for 3 or more brands) or
     that vanish on the white tile, prefer square icons over wide wordmarks, trim and re-centre the mark the way
     tidy.py does, and save a 512 px WebP. A store whose best real source is under 96 px is left out, so
     monogram.py gives it a crisp letter tile instead of a blurry upscale.

Usage: python3 scripts/logos/fetch.py [--all] [--pick-only] [--size N] [--threads N] [--cache DIR]
  --all        redo every store (default: only stores with no logo yet)
  --pick-only  skip the download and pick from the cache again
Needs Python 3 with Pillow. Prints how many logos came from each source.
"""
import io, os, re, sys, json, collections, urllib.request, urllib.parse, concurrent.futures as cf
from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'src', 'ui', 'logos')
def arg(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default
SIZE = int(arg('--size', 512))
CACHE = arg('--cache', '/tmp/drop-logos-cache')
THREADS = int(arg('--threads', 64))
MIN_REAL = 96          # below this, a monogram reads better than the picture
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

def stores():
    out = json.loads(subprocess_out("process.stdout.write(JSON.stringify(require('./src/stores').STORES.filter(s => !s.mono).map(s => [s.domain, s.name, !!s.shopify])))"))
    seen = {}
    for d, n, sh in out:
        h = d.lower().split('/')[0].removeprefix('www.')
        seen.setdefault(h, (n, sh))
    return seen

def subprocess_out(js):
    import subprocess
    return subprocess.check_output(['node', '-e', js], cwd=ROOT)

def get(url, limit=4_000_000, timeout=12):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*', 'Accept-Language': 'en'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(limit), r.geturl()

# ---------------------------------------------------------------- step 1: candidates
def attr(tag, name):
    m = re.search(r'\b' + name + r'\s*=\s*["\']([^"\']*)', tag, re.I)
    return m.group(1).replace('&amp;', '&') if m else ''

def bigger(u, w=1024):
    """Shopify CDN pictures take a width: ask for a large one (Shopify never upscales past the original)."""
    if u.startswith('//'): u = 'https:' + u
    u = re.sub(r'([?&])width=\d+', r'\1width=%d' % w, u)
    u = re.sub(r'([?&])height=\d+', r'\1height=%d' % w, u)
    if 'width=' not in u and ('cdn.shopify.com' in u or '/cdn/shop/' in u): u += ('&' if '?' in u else '?') + 'width=%d' % w
    return re.sub(r'_(\d+x\d*|\d*x\d+)(?=\.(png|jpe?g|webp|gif)\b)', '', u)

def logo_file(url, dom):
    """A file named like the store's logo (logo.png, challenger-logo.png), not a product shot that says logo somewhere
    in a long name (nitro-...-wp-logo-obsidian-black-01.png)."""
    fn = url.lower().split('?')[0].rsplit('/', 1)[-1]
    return bool(re.search(r'(^|[_-])logo', fn)) and (len(fn) <= 32 or brand(dom) in fn)

def page_candidates(dom):
    out = []
    for base in ('https://www.' + dom, 'https://' + dom):
        try: html, final = get(base + '/', limit=1_500_000)
        except Exception: continue
        html = html.decode('utf-8', 'ignore')
        manifest = ''
        for tag in re.findall(r'<link\b[^>]*>', html, re.I):
            rel, href = attr(tag, 'rel').lower(), attr(tag, 'href')
            if not href: continue
            u = urllib.parse.urljoin(final, href)
            if 'manifest' in rel: manifest = u
            elif 'icon' in rel and 'mask' not in rel and not u.lower().split('?')[0].endswith('.svg'):
                if '/cdn/shop/' in u or 'cdn.shopify.com' in u: u = bigger(u, 512)   # Shopify icons take a size: ask for 512
                out.append(('apple' if 'apple' in rel else 'icon', u))
        out.append(('apple', urllib.parse.urljoin(final, '/apple-touch-icon.png')))
        if manifest:
            try:
                mj = json.loads(get(manifest, limit=200_000)[0].decode('utf-8', 'ignore'))
                for ic in mj.get('icons', []) if isinstance(mj, dict) else []:
                    s = ic.get('src', '')
                    if s and not s.lower().split('?')[0].endswith('.svg'): out.append(('manifest', urllib.parse.urljoin(manifest, s)))
            except Exception: pass
        # the theme's header logo (Shopify themes: header__heading-logo, site-header__logo-image, logo__image, ...)
        for tag in re.findall(r'<img\b[^>]*>', html, re.I):
            cls, alt, src = attr(tag, 'class').lower(), attr(tag, 'alt').lower(), attr(tag, 'src') or attr(tag, 'data-src')
            if not src or not ('logo' in cls or logo_file(src, dom)): continue
            if src.lower().split('?')[0].endswith('.svg'): continue
            if 'cdn.shopify.com' in src or '/cdn/shop/' in src or '/files/' in src:
                out.append(('shopify-logo', urllib.parse.urljoin(final, bigger(src))))
                if len([1 for k, _ in out if k == 'shopify-logo']) >= 2: break
        for tag in re.findall(r'<meta\b[^>]*>', html, re.I):
            if attr(tag, 'property').lower() == 'og:image':
                u = attr(tag, 'content')
                if 'logo' in u.lower(): out.append(('og-logo', urllib.parse.urljoin(final, bigger(u))))
        break
    return out

def services(dom):
    # icon.horse and favicone serve up to 256 (icon.horse sometimes blows small icons up: real_size catches that)
    return [('icon.horse', 'https://icon.horse/icon/%s?size=256' % dom), ('favicone', 'https://favicone.com/%s?s=256' % dom)]

def fetch_one(dom):
    d = os.path.join(CACHE, dom)
    ix = os.path.join(d, 'index.json')
    if os.path.exists(ix):
        # a cache from an older run: add the sources it did not have (Shopify icons asked for at 512, more services)
        index = json.load(open(ix))
        if any(c.get('v') == 2 for c in index): return
        have = {c['url'] for c in index}
        extra = [('icon', bigger(c['url'], 512)) for c in index if c['kind'] in ('icon', 'apple') and ('/cdn/shop/' in c['url'] or 'cdn.shopify.com' in c['url'])] + services(dom)
        for kind, u in extra:
            if u in have: continue
            have.add(u)
            try: buf, _ = get(u)
            except Exception: continue
            if len(buf) < 60: continue
            f = '%02d.bin' % len(index)
            with open(os.path.join(d, f), 'wb') as fh: fh.write(buf)
            index.append({'kind': kind, 'url': u, 'file': f})
        index.append({'kind': 'mark', 'url': '', 'file': '', 'v': 2})
        with open(ix, 'w') as fh: json.dump(index, fh)
        return
    os.makedirs(d, exist_ok=True)
    cands = page_candidates(dom) + [('apple', 'https://www.%s/apple-touch-icon.png' % dom),
        ('google', 'https://www.google.com/s2/favicons?domain=%s&sz=256' % dom),
        ('gstatic', 'https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=256&url=https://%s' % dom)] + services(dom)
    index, seen = [], set()
    for kind, u in cands:
        if u in seen or len(index) >= 14: continue
        seen.add(u)
        try: buf, _ = get(u)
        except Exception: continue
        if len(buf) < 60: continue
        f = '%02d.bin' % len(index)
        with open(os.path.join(d, f), 'wb') as fh: fh.write(buf)
        index.append({'kind': kind, 'url': u, 'file': f})
    index.append({'kind': 'mark', 'url': '', 'file': '', 'v': 2})
    with open(os.path.join(d, 'index.json'), 'w') as fh: json.dump(index, fh)

# ---------------------------------------------------------------- step 2: pick
def load(path):
    try:
        im = Image.open(path)
        if im.format == 'ICO':
            im.size = max(im.ico.sizes(), key=lambda s: s[0] * s[1])
        im.load()
        return im.convert('RGBA')
    except Exception:
        return None

def on_white(im):
    flat = Image.new('RGBA', im.size, (255, 255, 255, 255)); flat.alpha_composite(im)
    return flat.convert('RGB')

def content_box(im):
    diff = ImageChops.difference(on_white(im), Image.new('RGB', im.size, (255, 255, 255))).convert('L').point(lambda v: 255 if v > 24 else 0)
    return diff.getbbox(), diff

def real_size(im):
    """The resolution a picture really has. A crisp picture steps from one colour to the next within a pixel; one blown
    up k times from a small icon spreads every edge over about k pixels. So the steepest edges (99th percentile of the
    neighbour differences, over the picture's contrast) say how far it was blown up. Calibrated by eye on 1.6.1's
    candidates: 0.45 or more reads crisp (anti-aliased curves never reach 1), an icon blown up 8 times scores about 0.07."""
    import numpy as np
    w, h = im.size; s0 = min(w, h)
    a = np.asarray(on_white(im).convert('L'), dtype=np.float32)
    if s0 > 512:
        k = 512 / s0; a = np.asarray(on_white(im).convert('L').resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS), dtype=np.float32)
    d = np.concatenate([np.abs(np.diff(a, axis=1)).ravel(), np.abs(np.diff(a, axis=0)).ravel()])
    C = float(np.percentile(a, 99.5) - np.percentile(a, 0.5))
    edges = d[d > 8]
    if C < 20 or edges.size < 8: return s0
    r = float(np.percentile(edges, 99)) / C
    return round(s0 * min(1.0, r / 0.45))

def fingerprint(im):
    return on_white(im).convert('L').resize((16, 16)).point(lambda v: v // 32).tobytes()

def brand(dom):
    parts = dom.split('.')
    return parts[-3] if len(parts) >= 3 and parts[-2] in ('co', 'com', 'net', 'org') else parts[-2] if len(parts) >= 2 else dom

def candidates(dom):
    d = os.path.join(CACHE, dom)
    try: index = json.load(open(os.path.join(d, 'index.json')))
    except Exception: return []
    out = []
    for c in index:
        if not c.get('file'): continue
        im = load(os.path.join(d, c['file']))
        if im is None: continue
        w, h = im.size
        if max(w, h) > 3 * min(w, h) or min(w, h) < 16: continue
        box, diff = content_box(im)
        if not box: continue
        ink = diff.resize((64, 64), Image.NEAREST).histogram()[255] / 4096
        if ink < 0.01: continue          # white-on-clear logos made for a dark header vanish on the white tile
        if c['kind'] in ('shopify-logo', 'og-logo'):
            if c['kind'] == 'shopify-logo' and not logo_file(c['url'], dom) and '/files/logo' not in c['url'].lower(): continue
            im = im.crop(box); w, h = im.size
            if max(w, h) > 3 * min(w, h): continue
        out.append({'dom': dom, 'kind': c['kind'], 'im': im, 'real': real_size(im), 'square': max(w, h) <= 1.3 * min(w, h), 'fp': fingerprint(im)})
    return out

def choose(cs, generic):
    cs = [c for c in cs if c['fp'] not in generic and c['real'] >= MIN_REAL]
    sq = [c for c in cs if c['square']]
    pool = sq or cs
    return max(pool, key=lambda c: (c['real'], c['kind'] in ('apple', 'manifest', 'icon'))) if pool else None

def tile(im):
    """Square it, trim a mark that fills under 70% of its square, re-centre it, save at SIZE."""
    box, _ = content_box(im)
    w, h = im.size
    if box and max(box[2] - box[0], box[3] - box[1]) < 0.7 * max(w, h):
        im = im.crop(box); w, h = im.size
        inner = round(SIZE * 112 / 128)
    else:
        inner = SIZE
    k = inner / max(w, h)
    mark = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    c = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0)); c.paste(mark, ((SIZE - mark.size[0]) // 2, (SIZE - mark.size[1]) // 2), mark)
    return c

def pick(todo):
    with cf.ThreadPoolExecutor(os.cpu_count() or 4) as ex:
        allc = dict(zip(todo, ex.map(candidates, todo)))
    groups = collections.defaultdict(set)
    for dom, cs in allc.items():
        for c in cs: groups[c['fp']].add(brand(dom))
    generic = {fp for fp, b in groups.items() if len(b) >= 3}
    stats, miss = collections.Counter(), []
    chosen = {dom: choose(allc[dom], generic) for dom in todo}
    # the same brand in another country (amazon.co.uk, ebay.de): its sister site's logo, when that one has a real one
    best = {}
    for dom, c in chosen.items():
        if c and (brand(dom) not in best or c['real'] > best[brand(dom)]['real']): best[brand(dom)] = c
    for dom in todo:
        if not chosen[dom] and brand(dom) in best: chosen[dom] = {**best[brand(dom)], 'kind': 'sister-site'}
    def write(dom):
        c, p = chosen[dom], os.path.join(OUT, dom + '.webp')
        if c: tile(c['im']).save(p, 'WEBP', quality=85, method=6)
        elif os.path.exists(p): os.unlink(p)
    with cf.ThreadPoolExecutor(os.cpu_count() or 4) as ex: list(ex.map(write, todo))
    for dom in todo:
        c = chosen[dom]
        if not c:
            miss.append(dom); continue
        stats[c['kind'] + (' %d+' % (256 if c['real'] >= 256 else 180 if c['real'] >= 180 else 128 if c['real'] >= 128 else 96))] += 1
    print('logos by source and real size:'); [print('  %-22s %d' % kv) for kv in sorted(stats.items())]
    print('by source:', dict(collections.Counter(k.split(' ')[0] for k in stats.elements())))
    print('generic pictures skipped:', len(generic))
    print('no real source of %d px or more (monogram.py fills these): %d' % (MIN_REAL, len(miss)))
    print(' '.join(miss))

def main():
    os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)
    every = '--all' in sys.argv
    todo = [d for d in stores() if every or not os.path.exists(os.path.join(OUT, d + '.webp'))]
    if '--pick-only' not in sys.argv:
        with cf.ThreadPoolExecutor(THREADS) as ex:
            for i, _ in enumerate(ex.map(fetch_one, todo)):
                if i % 100 == 0: print('fetched', i, 'of', len(todo), flush=True)
    pick(todo)

if __name__ == '__main__': main()
