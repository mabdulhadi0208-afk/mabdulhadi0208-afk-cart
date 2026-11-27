# Scan a domain list for real online shops: fetch the home page once and look for store-platform / product signals.
# How to resume: python3 scan.py top-1m.csv OUT i n threads for each worker i of n (e.g. 4 workers x 200 threads); done<i>.txt makes a rerun skip what is done.
# usage: scan.py LIST.csv OUTDIR WORKER_INDEX WORKERS THREADS
import sys, os, re, json, ssl, urllib.request, urllib.parse, concurrent.futures as cf
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
SKIP = re.compile(r'(^|\.)(gov|mil|edu|int|ac|gob|gouv|govt|nic)\.|\.(gov|mil|edu|int|arpa|local|onion|xxx|adult|porn|sex|casino|bet|poker)$|cdn|akamai|amazonaws|cloudfront|googleapis|gstatic|doubleclick|analytics|tracking|adservice|adsystem|adnxs|pixel|metric|telemetry|dns|ntp|api\.|^\d+\.\d+\.\d+\.\d+$|cloudflare|azure|msedge|windowsupdate|apple-dns|icloud-content|fbcdn|whatsapp\.net|edgekey|edgesuite|fastly|llnwd|footprint|wpengine|hosting|vpn|proxy|torrent|porn|xxx|sex|casino|betting|escort|hentai|nude', re.I)
PLAT = [
  ('shopify', ('cdn.shopify.com', 'shopify.theme', 'myshopify.com')),
  ('woocommerce', ('woocommerce', 'wc-cart-fragments')),
  ('bigcommerce', ('bigcommerce.com/s-', 'cdn11.bigcommerce.com')),
  ('magento', ('magento_', 'mage/cookies', '/static/version')),
  ('sfcc', ('demandware.static', '/on/demandware.store')),
  ('prestashop', ('prestashop',)),
  ('shopware', ('shopware',)),
  ('wixstores', ('wixstores', 'wix-ecommerce')),
  ('squarespace', ('sqs-cart', '"iscommerce":true', 'squarespace-commerce')),
  ('opencart', ('route=checkout/cart', 'route=product/')),
  ('ecwid', ('app.ecwid.com',)),
  ('vtex', ('vteximg', 'vtexassets')),
  ('nuvemshop', ('nuvemshop', 'tiendanube')),
  ('cafe24', ('cafe24', 'echosting')),
  ('salla', ('cdn.salla.', 'salla.sa', 'zid.store', 'zidstatic')),
  ('shoptet', ('shoptet',)),
  ('lightspeed', ('seoshop', 'webshopapp.com')),
  ('bigcartel', ('bigcartel',)),
  ('jtl', ('jtl-shop', 'gambio', 'plentymarkets', 'oxid-esales')),
  ('other', ('volusion', 'shift4shop', '3dcart', 'nopcommerce', 'jumpseller', 'w-commerce', 'shopline', 'shopbase', 'shoplazza', 'ekm.net', 'shopwired', 'makeshop', 'colorme')),
]
CARTS = ('add to cart', 'add-to-cart', 'add_to_cart', 'addtocart', 'add to bag', 'add-to-bag', 'add to basket', '/cart"', '/cart/', 'minicart', 'mini-cart', 'cart-count', 'shopping cart', 'shopping bag', 'warenkorb', 'panier', 'carrito', 'carrinho', 'carrello', 'winkelwagen', 'varukorg', 'koszyk', 'sepet', 'корзин', 'カート', '购物车', '장바구니', 'keranjang')
SCHEMA = re.compile(r'"@type"\s*:\s*"(Product|Offer|AggregateOffer|OnlineStore|Store)"|schema\.org/(Product|Offer|OnlineStore|Store)"|property="og:type"\s+content="product|content="product"\s+property="og:type', re.I)
CART = re.compile(r'add[ -_]?to[ -_]?(cart|bag|basket)|/cart\b|minicart|mini-cart|cart-count|shopping[ -]?(cart|bag|basket)|warenkorb|panier|carrito|carrinho|carrello|winkelwagen|varukorg|koszyk|sepet|корзин|カート|购物车|장바구니|keranjang|checkout', re.I)
PARK = re.compile(r'domain (name )?(is|may be) for sale|buy this domain|this domain is (parked|for sale)|domain parking|inquire about this domain|make an offer on this domain|password protected|enter store using password|opening soon|store is unavailable|this store does not exist|shop is unavailable', re.I)
BAD = re.compile(r'\b(porn|xxx|sex toys?|adult|erotic|escort|casino|betting|gambl|cbd|cannabis|marijuana|weed|vape|e-?cig|kratom|firearm|ammo|ammunition|guns?|replica|nicotine|tobacco|sexy|lingerie sex|fetish|bdsm|onlyfans|viagra|steroid)\b', re.I)
ctx = ssl.create_default_context()
op = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx))
def meta(body, name):
    m = re.search(r'<meta[^>]+(?:name|property)\s*=\s*["\']%s["\'][^>]*content\s*=\s*["\']([^"\']*)' % name, body, re.I) or re.search(r'<meta[^>]+content\s*=\s*["\']([^"\']*)["\'][^>]*(?:name|property)\s*=\s*["\']%s["\']' % name, body, re.I)
    return m.group(1).strip()[:300] if m else ''
def fetch(u):
    req = urllib.request.Request(u, headers={'User-Agent': UA, 'Accept': 'text/html', 'Accept-Language': 'en'})
    with op.open(req, timeout=7) as r:
        if 'html' not in (r.headers.get('content-type') or 'html'): return None, None, None
        return r.read(250_000).decode('utf-8', 'ignore'), r.geturl(), str(r.headers)
def one(host):
    for u in ('https://' + host + '/', 'https://www.' + host + '/'):
        try: body, fin, hd = fetch(u)
        except Exception: continue
        if body is None: return None
        lb = body.lower()
        plats = [p for p, keys in PLAT if any(k in lb for k in keys)]
        if 'x-shopid' in hd.lower() or 'x-shopify' in hd.lower(): plats = ['shopify'] + [p for p in plats if p != 'shopify']
        schema = bool(SCHEMA.search(body)) if ('schema.org' in lb or '@type' in lb or 'og:type' in lb) else False; cart = any(k in lb for k in CARTS)
        if not plats and not (schema and cart): return None
        if plats and plats[0] != 'shopify' and not cart: return None
        fh = (urllib.parse.urlparse(fin).hostname or '').lower().removeprefix('www.')
        if fh != host and not fh.endswith('.' + host) and fh.split('.')[0] != host.split('.')[0]: return None
        if PARK.search(body[:30000]): return None
        title = re.sub(r'\s+', ' ', (re.search(r'<title[^>]*>(.*?)</title>', body, re.I | re.S) or [None, ''])[1]).strip()[:200]
        r = {'host': host, 'final': fin, 'plat': plats[:2], 'schema': schema, 'title': title,
             'site': meta(body, 'og:site_name'), 'desc': meta(body, 'description') or meta(body, 'og:description'), 'kw': meta(body, 'keywords')[:200],
             'lang': (re.search(r'<html[^>]*\slang\s*=\s*["\']?([A-Za-z-]+)', body) or [None, ''])[1]}
        m = re.search(r'Shopify\.country\s*=\s*"([A-Z]{2})"', body); r['scountry'] = m.group(1) if m else ''
        m = re.search(r'Shopify\.currency\s*=\s*\{"active":"([A-Z]{3})"', body) or re.search(r'"priceCurrency"\s*:\s*"([A-Z]{3})"', body) or re.search(r'og:price:currency"\s+content="([A-Z]{3})', body); r['cur'] = m.group(1) if m else ''
        r['bad'] = bool(BAD.search(title + ' ' + r['desc'] + ' ' + r['kw']))
        return r
    return None
def main():
    lst, outd, wi, wn, th = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
    hosts = []
    for i, line in enumerate(open(lst)):
        if i % wn != wi: continue
        h = line.strip().split(',')[-1].lower()
        if h and not SKIP.search(h): hosts.append(h)
    donef = os.path.join(outd, 'done%d.txt' % wi); hitf = os.path.join(outd, 'hits%d.jsonl' % wi)
    done = set(open(donef).read().split()) if os.path.exists(donef) else set()
    hosts = [h for h in hosts if h not in done]
    print('worker', wi, 'todo', len(hosts), flush=True)
    with open(donef, 'a') as D, open(hitf, 'a') as H, cf.ThreadPoolExecutor(th) as ex:
        n = 0
        for h, r in zip(hosts, ex.map(one, hosts, chunksize=1)):
            if r: H.write(json.dumps(r, ensure_ascii=False) + '\n')
            D.write(h + '\n'); n += 1
            if n % 500 == 0: D.flush(); H.flush()
    print('worker', wi, 'finished', flush=True)
if __name__ == '__main__': main()
