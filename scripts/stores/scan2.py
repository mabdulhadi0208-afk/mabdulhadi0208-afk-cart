#!/usr/bin/env python3
# Drop 1.8 store scan: find real, live online shops in a list of domains, politely.
# Per host, strictly one request at a time: robots.txt (honoured for our client name and *), the home page, and for
# Shopify stores /products.json?limit=3 (which is what gives Drop native product pages). Nothing else is fetched.
# The client name is generic and sends no personal data.
#
# usage: python3 -I scan2.py LIST OUTDIR WORKER WORKERS THREADS [SKIPFILE...]
#   LIST: one domain per line, or "rank,domain" CSV (Tranco, Majestic and Umbrella style; the last field is the domain)
#   OUTDIR/done<W>.txt and OUTDIR/hits<W>.jsonl are appended; a rerun of the same command resumes where it stopped.
#   SKIPFILE: more done-lists to skip (an earlier scan of the same list).
import sys, os, re, json, ssl, socket, urllib.request, urllib.parse, urllib.robotparser, concurrent.futures as cf, time

UA = 'Mozilla/5.0 (compatible; StoreDirectoryCheck/1.0)'
UA_TOKEN = 'StoreDirectoryCheck'
SKIP = re.compile(r'(^|\.)(gov|mil|edu|int|ac|gob|gouv|govt|nic|police|nhs|k12|sch|school|univ|uni)\.|\.(gov|mil|edu|int|arpa|local|onion|xxx|adult|porn|sex|casino|bet|poker|sexy|cam|dating|loan|bank)$|cdn|akamai|amazonaws|cloudfront|googleapis|gstatic|doubleclick|analytics|tracking|adservice|adsystem|adnxs|pixel|metric|telemetry|dns|ntp|^api\.|^\d+\.\d+\.\d+\.\d+$|cloudflare|azure|msedge|windowsupdate|apple-dns|icloud-content|fbcdn|whatsapp\.net|edgekey|edgesuite|fastly|llnwd|footprint|wpengine|hosting|vpn|proxy|torrent|porn|xxx|sex|casino|betting|escort|hentai|nude|xvideo|onlyfans|camgirl|bitcoin|crypto|forex|kratom|cbd|vape|gambl|slot|lottery|lotto|warez|crack|keygen|iptv|togel|gacor|judi|maxwin|sabung|pragmatic|jackpot|lotere|bandar|toto\d|sbobet|pkv|qq\d', re.I)
PLAT = [
  ('shopify', ('cdn.shopify.com', 'shopify.theme', 'myshopify.com', 'shopify-section')),
  ('woocommerce', ('woocommerce', 'wc-cart-fragments', 'wc-block')),
  ('bigcommerce', ('bigcommerce.com/s-', 'cdn11.bigcommerce.com', 'stencil-utils')),
  ('magento', ('magento_', 'mage/cookies', 'mage-init', '"magento')),
  ('sfcc', ('demandware.static', '/on/demandware.store', 'dwanalytics')),
  ('prestashop', ('prestashop',)),
  ('shopware', ('shopware',)),
  ('wixstores', ('wixstores', 'wix-ecommerce')),
  ('squarespace', ('sqs-cart', '"iscommerce":true', 'squarespace-commerce')),
  ('opencart', ('route=checkout/cart', 'route=product/', 'catalog/view/theme')),
  ('ecwid', ('app.ecwid.com',)),
  ('vtex', ('vteximg', 'vtexassets', 'vtexcommerce')),
  ('nuvemshop', ('nuvemshop', 'tiendanube')),
  ('cafe24', ('cafe24', 'echosting')),
  ('salla', ('cdn.salla.', 'salla.sa', 'zid.store', 'zidstatic')),
  ('shoptet', ('shoptet',)),
  ('lightspeed', ('seoshop', 'webshopapp.com', 'lightspeedhq')),
  ('bigcartel', ('bigcartel',)),
  ('jtl', ('jtl-shop', 'gambio', 'plentymarkets', 'oxid-esales')),
  ('other', ('volusion', 'shift4shop', '3dcart', 'nopcommerce', 'jumpseller', 'w-commerce', 'shopline', 'shopbase', 'shoplazza', 'ekm.net', 'shopwired', 'makeshop', 'colorme', 'storenvy', 'sellfy', 'square.site', 'weebly.com/commerce', 'mercadoshops', 'loja integrada', 'lojaintegrada', 'tray.com.br', 'ideris', 'yampi', 'wake.tech', 'oscommerce', 'zen-cart', 'cs-cart', 'ueeshop', 'shopyy', 'youcan.shop', 'expandcart', 'storehippo', 'dukaan', 'instamojo', 'shopmatic', 'webnode', 'mystore', 'eshop-rychle', 'upgates', 'shopsys', 'idosell', 'iai-shop', 'shoper.pl', 'sky-shop', 'unas.', 'shoprenter', 'websale', 'xt:commerce', 'oxid', 'ccvshop', 'mijnwebwinkel', 'mycashflow', 'vilkas', 'quickbutik', 'abicart', 'textalk', 'wikinggruppen', 'jimdo', 'ankorstore')),
]
CARTS = ('add to cart', 'add-to-cart', 'add_to_cart', 'addtocart', 'add to bag', 'add-to-bag', 'add to basket', '/cart"', '/cart/', 'minicart', 'mini-cart', 'cart-count', 'shopping cart', 'shopping bag', 'warenkorb', 'panier', 'carrito', 'carrinho', 'carrello', 'winkelwagen', 'varukorg', 'koszyk', 'sepet', 'корзин', 'カート', '购物车', '購物車', '장바구니', 'keranjang', 'kosik', 'košík', 'kurv', 'ostoskori', 'kosár', 'coș', 'καλάθι', 'giỏ hàng', 'ตะกร้า', 'سلة', 'עגלת')
SCHEMA = re.compile(r'"@type"\s*:\s*"(Product|Offer|AggregateOffer|OnlineStore|Store|ClothingStore|ShoeStore|JewelryStore|ElectronicsStore|BookStore|PetStore|SportingGoodsStore|ToyStore|HomeGoodsStore|FurnitureStore|HardwareStore|GardenStore|BikeStore|AutoPartsStore|OfficeEquipmentStore|DepartmentStore|GroceryStore)"|schema\.org/(Product|Offer|OnlineStore|Store)"|property="og:type"\s+content="product|content="product"\s+property="og:type', re.I)
PARK = re.compile(r'domain (name )?(is|may be) for sale|buy this domain|this domain is (parked|for sale|available)|domain parking|parked (free|domain)|inquire about this domain|make an offer on this domain|domain has expired|account (has been )?suspended|password protected|enter store using password|opening soon|coming soon|under construction|store is unavailable|this store does not exist|shop is unavailable|store is closed|closed permanently|we are closed|no longer trading|ceased trading|website expired|hosting expired|default web page|welcome to nginx|it works!', re.I)
PARK_HOSTS = re.compile(r'(sedo\.|dan\.com|afternic|hugedomains|bodis|parkingcrew|above\.com|domainmarket|buydomains|undeveloped|parklogic|sedoparking|uniregistry|squadhelp|atom\.com|brandbucket|namebright|epik\.com|perfectdomain|dnparking|parkingpage|domainnamesales|godaddysites|afternic)', re.I)
BAD = re.compile(r'\b(porn\w*|xxx|sex ?toys?|sex ?shop|sexshop|adult (toys|store|shop|products|content)|erotic\w*|escort\w*|casino\w*|betting|gambl\w*|sportsbook|cbd|thc|delta[- ]?8|cannabis|marijuana|weed|hemp flower|vape\w*|e-?cig\w*|e-?liquid|kratom|kava|psilocybin|magic mushrooms?|firearms?|ammo|ammunition|guns?|rifles?|pistols?|handguns?|airsoft|tactical gear|knives? for sale|replica\w*|1:1 (copy|quality)|aaa quality|nicotine|tobacco|cigar\w*|hookah|shisha|fetish|bdsm|dildo\w*|vibrators?|onlyfans|viagra|cialis|steroids?|sarms|peptides|research chemicals|poppers|nootropics|iptv|togel|toto|gacor|slots?|judi|bandar|maxwin|lottery|lotto|jackpot|sabung|poker|sbobet|dropshipping course|forex|crypto\w*|bitcoin|nft|lingerie sexy|sexy)\b', re.I)
CLASSES = re.compile(r'<link[^>]+rel=["\']?(?:apple-touch-icon|icon)', re.I)

ctx = ssl.create_default_context()
op = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx))

def meta(body, name):
    m = re.search(r'<meta[^>]+(?:name|property)\s*=\s*["\']%s["\'][^>]*content\s*=\s*["\']([^"\']*)' % name, body, re.I) or re.search(r'<meta[^>]+content\s*=\s*["\']([^"\']*)["\'][^>]*(?:name|property)\s*=\s*["\']%s["\']' % name, body, re.I)
    return m.group(1).strip()[:300] if m else ''

# One kept-alive connection per site (robots.txt, the home page and the JSON share it), gzip, redirects by hand.
import http.client, threading, zlib
_tl = threading.local()
_px = urllib.parse.urlparse(os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy') or '')
def _conn(netloc, timeout):
    pool = _tl.__dict__.setdefault('pool', {})
    c = pool.get(netloc)
    if c is None:
        host, _, port = netloc.partition(':')
        if _px.hostname:
            c = http.client.HTTPSConnection(_px.hostname, _px.port or 80, timeout=timeout, context=ctx); c.set_tunnel(host, int(port or 443))
        else:
            c = http.client.HTTPSConnection(host, int(port or 443), timeout=timeout, context=ctx)
        pool[netloc] = c
    else:
        c.timeout = timeout
        if c.sock: c.sock.settimeout(timeout)
    return c
def _drop(netloc):
    c = _tl.__dict__.setdefault('pool', {}).pop(netloc, None)
    if c:
        try: c.close()
        except Exception: pass
def reset():
    for k in list(_tl.__dict__.get('pool', {})): _drop(k)
def get(u, accept, limit, timeout=8):
    for hop in range(6):
        pu = urllib.parse.urlsplit(u)
        if pu.scheme != 'https': raise urllib.error.URLError('not https')
        path = (pu.path or '/') + ('?' + pu.query if pu.query else '')
        for attempt in (0, 1):
            c = _conn(pu.netloc, timeout)
            try:
                c.request('GET', path, headers={'User-Agent': UA, 'Accept': accept, 'Accept-Language': 'en', 'Accept-Encoding': 'gzip'})
                r = c.getresponse(); break
            except (http.client.RemoteDisconnected, BrokenPipeError, ConnectionResetError, http.client.CannotSendRequest, http.client.ResponseNotReady) as e:
                _drop(pu.netloc)
                if attempt: raise
            except Exception:
                _drop(pu.netloc); raise
        st, hd = r.status, r.headers
        if st in (301, 302, 303, 307, 308) and hd.get('location'):
            try: r.read(20000)
            except Exception: _drop(pu.netloc)
            if r.will_close: _drop(pu.netloc)
            u = urllib.parse.urljoin(u, hd.get('location').strip()); continue
        gz = 'gzip' in (hd.get('content-encoding') or '').lower()
        try:
            if gz:
                d = zlib.decompressobj(16 + zlib.MAX_WBITS); raw = b''; got = 0
                while len(raw) < limit and got < limit * 4:
                    ch = r.read(16384)
                    if not ch: break
                    got += len(ch); raw += d.decompress(ch, limit - len(raw))
                done = not ch if got < limit * 4 else False
            else:
                raw = r.read(limit); done = r.isclosed() or r.length == 0
        except Exception:
            _drop(pu.netloc); raise
        if not done or r.will_close:
            _drop(pu.netloc)
        if st >= 400:
            raise urllib.error.HTTPError(u, st, r.reason, hd, None)
        return raw, u, hd, st
    raise urllib.error.URLError('too many redirects')

def robots(base):
    """None = cannot connect at all; else a can_fetch(path) function."""
    try:
        raw, fin, hd, st = get(base + 'robots.txt', 'text/plain,*/*', 200_000, 6)
        text = raw.decode('utf-8', 'ignore')
        if '<html' in text[:500].lower(): return lambda p: True
        rp = urllib.robotparser.RobotFileParser(); rp.parse(text.splitlines())
        return lambda p: rp.can_fetch(UA_TOKEN, base + p.lstrip('/'))
    except urllib.error.HTTPError as e:
        return lambda p: True            # 4xx / 5xx robots: no rules
    except Exception:
        return None

def products(base, can):
    if not can('/products.json'): return None
    try:
        raw, fin, hd, st = get(base + 'products.json?limit=3', 'application/json', 400_000, 8)
        d = json.loads(raw.decode('utf-8', 'ignore'))
        ps = d.get('products') if isinstance(d, dict) else None
        if not isinstance(ps, list): return None
        out = []
        for p in ps[:3]:
            v = (p.get('variants') or [{}])[0]
            out.append({'t': str(p.get('title', ''))[:80], 'ty': str(p.get('product_type', ''))[:40], 'v': str(p.get('vendor', ''))[:40], 'tags': (p.get('tags') if isinstance(p.get('tags'), list) else str(p.get('tags', '')).split(','))[:8], 'pr': v.get('price'), 'img': bool(p.get('images'))})
        return out
    except Exception:
        return None

PRICE = re.compile(r'(?:[$\u00a3\u20ac\u00a5\u20b9\u20a9\u20ba\u20bd\u0e3f\u20ab]|R\$|kr\.?|z\u0142|Rs\.?|AED|SAR|RM|CHF|Kč|lei|zł)\s?\d{1,6}(?:[.,]\d{2})?|\d{1,6}(?:[.,]\d{2})?\s?(?:[$\u00a3\u20ac\u00a5\u20b9\u20ba\u20bd]|kr|z\u0142|Kč|lei|zł|TL|руб|円)')
PRODLINK = re.compile(r'href=["\'][^"\']*(?:/products?/|/p/|/dp/|/item/|/artikel/|/produkt/|/produit/|/producto/|/prodotto/|/produto/|-p-\d|/sku/|\?product_id=|route=product/product|/shop/[^"\']+)', re.I)
def jget(u, limit=300_000):
    raw, fin, hd, st = get(u, 'application/json', limit, 8)
    return json.loads(raw.decode('utf-8', 'ignore'))
def shopmeta(base, can):
    if not can('/meta.json'): return None
    try:
        d = jget(base + 'meta.json', 60_000)
        if not isinstance(d, dict) or not d.get('myshopify_domain'): return None
        return {k: (str(d.get(k))[:120] if d.get(k) is not None else '') for k in ('name', 'country', 'currency', 'published_products_count', 'description', 'domain')}
    except Exception: return None
def wooproducts(base, can):
    if not can('/wp-json/wc/store/v1/products'): return None
    try:
        d = jget(base + 'wp-json/wc/store/v1/products?per_page=3', 300_000)
        if not isinstance(d, list): return None
        out = []
        for p in d[:3]:
            pr = p.get('prices') or {}
            out.append({'t': html_strip(str(p.get('name', '')))[:80], 'ty': ' '.join(c.get('name', '') for c in (p.get('categories') or [])[:3] if isinstance(c, dict))[:60], 'tags': [t.get('name', '') for t in (p.get('tags') or [])[:6] if isinstance(t, dict)], 'pr': pr.get('price'), 'cur': pr.get('currency_code', ''), 'buy': bool(p.get('is_purchasable'))})
        return out
    except Exception: return None
def html_strip(s): return re.sub(r'<[^>]+>', '', s)
def one(host):
    try: return one_(host)
    finally: reset()
def one_(host):
    for base in ('https://' + host + '/', 'https://www.' + host + '/'):
        can = robots(base)
        if can is None: continue
        if not can('/'): return {'host': host, 'robots': 'disallow'}
        try:
            raw, fin, hd, st = get(base, 'text/html,application/xhtml+xml', 300_000, 9)
        except Exception:
            continue
        ctype = (hd.get('content-type') or 'html').lower()
        if 'html' not in ctype: return None
        body = raw.decode('utf-8', 'ignore'); lb = body.lower(); hs = str(hd).lower()
        plats = [p for p, keys in PLAT if any(k in lb for k in keys)]
        if 'x-shopid' in hs or 'x-shopify' in hs or 'powered-by: shopify' in hs: plats = ['shopify'] + [p for p in plats if p != 'shopify']
        carts = sorted({k for k in CARTS if k in lb})
        if not plats and not carts: return None
        schema = bool(SCHEMA.search(body))
        if not plats and not (schema and carts): return None
        if plats and plats[0] != 'shopify' and not carts: return None
        fu = urllib.parse.urlparse(fin); fh = (fu.hostname or '').lower().removeprefix('www.')
        r = {'host': host, 'final': fin, 'plat': plats[:3], 'schema': schema, 'carts': len(carts), 'prices': len(PRICE.findall(body)), 'plinks': len(set(PRODLINK.findall(body)))}
        if fh != host and not fh.endswith('.' + host) and not host.endswith('.' + fh) and fh.split('.')[0] != host.split('.')[0]:
            r['moved'] = fh; return r
        if '/password' in fu.path or PARK_HOSTS.search(fh) or PARK.search(body[:40000] if len(body) < 80000 else body[:15000]):
            r['parked'] = True; return r
        r['title'] = re.sub(r'\s+', ' ', (re.search(r'<title[^>]*>(.*?)</title>', body, re.I | re.S) or [None, ''])[1]).strip()[:200]
        r['site'] = meta(body, 'og:site_name'); r['desc'] = meta(body, 'description') or meta(body, 'og:description'); r['kw'] = meta(body, 'keywords')[:200]
        r['lang'] = (re.search(r'<html[^>]*\slang\s*=\s*["\']?([A-Za-z-]+)', body) or [None, ''])[1]
        m = re.search(r'"@type"\s*:\s*"(?:Organization|Store|OnlineStore|WebSite)"[^{}]{0,300}?"name"\s*:\s*"([^"]{2,80})"', body); r['ldname'] = m.group(1) if m else ''
        m = re.search(r'Shopify\.shop\s*=\s*"([^"]+)"', body); r['myshop'] = m.group(1) if m else ''
        m = re.search(r'Shopify\.country\s*=\s*"([A-Z]{2})"', body); r['scountry'] = m.group(1) if m else ''
        m = re.search(r'Shopify\.currency\s*=\s*\{"active":"([A-Z]{3})"', body) or re.search(r'"priceCurrency"\s*:\s*"([A-Z]{3})"', body) or re.search(r'og:price:currency"\s+content="([A-Z]{3})', body) or re.search(r'"currency(?:Code)?"\s*:\s*"([A-Z]{3})"', body); r['cur'] = m.group(1) if m else ''
        r['bad'] = bool(BAD.search(r['title'] + ' ' + r['desc'] + ' ' + r['kw'] + ' ' + r['site']))
        if 'shopify' in plats and not r['bad']:
            ps = products(base if fh == host or fh == 'www.' + host else fu.scheme + '://' + fu.netloc + '/', can)
            r['pj'] = ps is not None
            if ps is not None: r['prods'] = ps
            sm = shopmeta(base if fh == host or fh == 'www.' + host else fu.scheme + '://' + fu.netloc + '/', can)
            if sm: r['meta'] = sm
        elif 'woocommerce' in plats and not r['bad']:
            ps = wooproducts(base if fh == host or fh == 'www.' + host else fu.scheme + '://' + fu.netloc + '/', can)
            r['wj'] = ps is not None
            if ps is not None: r['prods'] = ps
        return r
    return None

def main():
    lst, outd, wi, wn, th = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
    os.makedirs(outd, exist_ok=True)
    donef = os.path.join(outd, 'done%d.txt' % wi); hitf = os.path.join(outd, 'hits%d.jsonl' % wi)
    done = set(open(donef).read().split()) if os.path.exists(donef) else set()
    for f in sys.argv[6:]:
        if os.path.exists(f): done |= set(open(f).read().split())
    hosts, seen = [], set()
    for i, line in enumerate(open(lst, encoding='utf-8', errors='ignore')):
        if i % wn != wi: continue
        h = line.strip().split(',')[-1].strip().lower().removeprefix('www.')
        if not h or h in seen or h in done or SKIP.search(h) or not re.match(r'^[a-z0-9.-]+\.[a-z]{2,}$', h): continue
        seen.add(h); hosts.append(h)
    print('worker', wi, 'todo', len(hosts), flush=True)
    socket.setdefaulttimeout(12)
    t0 = time.time()
    with open(donef, 'a') as D, open(hitf, 'a') as H, cf.ThreadPoolExecutor(th) as ex:
        n = 0
        pend = set(); it = iter(hosts)
        def fill():
            for h in it:
                f = ex.submit(one, h); f.h = h; pend.add(f)
                if len(pend) >= th * 2: break
        fill()
        while pend:
            fin, _ = cf.wait(pend, return_when=cf.FIRST_COMPLETED)
            for f in fin:
                pend.discard(f)
                try: r = f.result()
                except Exception: r = None
                if r: H.write(json.dumps(r, ensure_ascii=False) + '\n')
                D.write(f.h + '\n'); n += 1
                if n % 500 == 0:
                    D.flush(); H.flush(); print('worker', wi, n, '%.0f/s' % (n / (time.time() - t0)), flush=True)
            fill()
    print('worker', wi, 'finished', flush=True)

if __name__ == '__main__': main()
