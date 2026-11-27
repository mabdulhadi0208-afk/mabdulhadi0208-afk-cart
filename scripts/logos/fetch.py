#!/usr/bin/env python3
"""Fetch a logo for every store in src/stores.js into src/ui/logos/<domain>.webp (128 x 128).

For each store it tries, and keeps the sharpest square-ish result of at least 48 px:
  the store's own apple-touch-icon, the icons its home page links to, then the favicone, DuckDuckGo and Google icon services.
Run it again to fill in stores added later (existing logos are kept unless --all is given).
Needs Python 3 with Pillow.  Usage: python3 scripts/logos/fetch.py [--all] [--small] [--fast]  (--small accepts 32 px icons for stores with nothing bigger)
"""
import io, os, re, sys, urllib.request, urllib.parse, concurrent.futures as cf
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'src', 'ui', 'logos')
MIN = 32 if '--small' in sys.argv else 48
FAST = '--fast' in sys.argv   # skip the slow home-page scrape: the store's apple-touch-icon, then the icon services
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

def domains():
    import json, subprocess
    doms = json.loads(subprocess.check_output(['node', '-e', "process.stdout.write(JSON.stringify(require('./src/stores').STORES.map(s => s.domain)))"], cwd=ROOT))
    return list(dict.fromkeys(d.lower().split('/')[0].removeprefix('www.') for d in doms))

def get(url, limit=3_000_000, timeout=8 if '--fast' in sys.argv else 12):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*', 'Accept-Language': 'en'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(limit), r.geturl()

def image(buf):
    try:
        im = Image.open(io.BytesIO(buf))
        if getattr(im, 'n_frames', 1) > 1 or im.format == 'ICO':
            # the largest frame of an .ico
            best = None
            for s in sorted(getattr(im, 'ico', None).sizes() if im.format == 'ICO' else [], reverse=True)[:1]:
                im.size = s
            im.load(); best = im
            im = best
        im = im.convert('RGBA')
        w, h = im.size
        if min(w, h) < MIN or max(w, h) > 3 * min(w, h): return None
        return im
    except Exception:
        return None

def page_icons(dom):
    out = []
    for base in ('https://www.' + dom, 'https://' + dom):
        try:
            html, final = get(base + '/', limit=400_000)
        except Exception:
            continue
        html = html.decode('utf-8', 'ignore')
        for tag in re.findall(r'<link\b[^>]*>', html, re.I):
            rel = re.search(r'rel\s*=\s*["\']([^"\']+)', tag, re.I); href = re.search(r'href\s*=\s*["\']([^"\']+)', tag, re.I)
            if not rel or not href or 'icon' not in rel.group(1).lower() or 'mask' in rel.group(1).lower(): continue
            u = urllib.parse.urljoin(final, href.group(1).replace('&amp;', '&'))
            if u.startswith('http') and not u.lower().endswith('.svg'): out.append(u)
        out += [urllib.parse.urljoin(final, '/apple-touch-icon.png')]
        break
    return out

def best_for(dom):
    cands = ([] if FAST else page_icons(dom)) + ['https://www.%s/apple-touch-icon.png' % dom,
        'https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=256&url=https://%s' % dom,
        'https://favicone.com/%s?s=256' % dom,
        'https://icons.duckduckgo.com/ip3/%s.ico' % dom, 'https://www.google.com/s2/favicons?domain=%s&sz=256' % dom]
    best = None
    for u in list(dict.fromkeys(cands)):
        try: buf, _ = get(u)
        except Exception: continue
        im = image(buf)
        if im and (best is None or min(im.size) > min(best.size)): best = im
        if best and min(best.size) >= 180: break
    return best

def save(dom, im):
    im = im.copy(); im.thumbnail((128, 128), Image.LANCZOS)
    c = Image.new('RGBA', (128, 128), (0, 0, 0, 0)); c.paste(im, ((128 - im.size[0]) // 2, (128 - im.size[1]) // 2), im)
    c.save(os.path.join(OUT, dom + '.webp'), 'WEBP', quality=88, method=6)

def main():
    os.makedirs(OUT, exist_ok=True)
    every = '--all' in sys.argv
    todo = [d for d in domains() if every or not os.path.exists(os.path.join(OUT, d + '.webp'))]
    miss = []
    with cf.ThreadPoolExecutor(96 if FAST else 32) as ex:
        for dom, im in zip(todo, ex.map(best_for, todo)):
            if im:
                try: save(dom, im)
                except Exception: miss.append(dom)
            else: miss.append(dom)
    print('fetched', len(todo) - len(miss), 'missing', len(miss)); print('\n'.join(miss))

if __name__ == '__main__': main()
