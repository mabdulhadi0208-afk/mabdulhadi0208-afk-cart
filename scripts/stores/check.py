# liveness + shop check of candidate store sites. input: json list of [host, url]; output: json lines
import json, sys, re, ssl, urllib.request, urllib.parse, concurrent.futures as cf, threading
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
PARK_HOSTS = re.compile(r'(sedo\.|dan\.com|afternic|hugedomains|bodis|parkingcrew|above\.com|domainmarket|buydomains|undeveloped|parklogic|sedoparking|domainnameshop|godaddy|uniregistry|squadhelp|atom\.com|brandbucket|namebright|epik\.com|perfectdomain|domainlore|expireddomains|dnparking|parkingpage)', re.I)
PARK_TXT = re.compile(r'(domain (name )?(is|may be) for sale|buy this domain|this domain is (parked|for sale|available)|domain parking|parked (free|domain)|inquire about this domain|make an offer on this domain|domain has expired|this site can.t be reached|account (has been )?suspended|website is (currently )?under construction|coming soon|default web page|welcome to nginx|it works!|index of /)', re.I)
CART = re.compile(r'(add[ -]to[ -](cart|bag|basket)|shopping[ -]?(cart|bag|basket)|/cart\b|cart-count|minicart|mini-cart|checkout|warenkorb|panier|carrito|carrinho|carrello|winkelwagen|varukorg|handlekurv|indkøbskurv|ostoskori|koszyk|košík|kosár|coș|sepet|καλάθι|корзин|кошик|カート|買い物かご|购物车|購物車|장바구니|ตะกร้า|keranjang|troli|giỏ hàng|סל קניות|عربة التسوق|سلة|woocommerce|shopify|magento|prestashop|shopware|bigcommerce|salesforce commerce|demandware|"@type"\s*:\s*"(Product|Offer)"|og:type" content="product|/shop\b|/store\b|webshop|e-?shop|online ?shop|tienda|boutique en ligne|shop online|buy online|shop now|kaufen|acheter|comprar|acquista|koop|köp)', re.I)
SHOPIFY = re.compile(r'(cdn\.shopify\.com|Shopify\.theme|shopify-section|myshopify\.com)', re.I)
ctx = ssl.create_default_context()
class NoRedir(urllib.request.HTTPRedirectHandler): pass
opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx))
def one(item):
    host, url = item
    urls = [url] if url else []
    urls += ['https://www.' + host + '/', 'https://' + host + '/'] if host.count('.') == 1 or re.search(r'\.(co|com|net|org)\.[a-z]{2}$', host) and host.count('.') == 2 else ['https://' + host + '/', 'https://www.' + host + '/']
    res = {'host': host, 'ok': False}
    for u in list(dict.fromkeys(x for x in urls if x.startswith('https://'))):
        try:
            req = urllib.request.Request(u, headers={'User-Agent': UA, 'Accept': 'text/html,*/*', 'Accept-Language': 'en'})
            with opener.open(req, timeout=9) as r:
                body = r.read(400_000).decode('utf-8', 'ignore'); fin = r.geturl(); code = r.status
                hd = str(r.headers)
        except urllib.error.HTTPError as e:
            code = e.code; fin = e.geturl() or u; hd = str(e.headers or '')
            try: body = e.read(100_000).decode('utf-8', 'ignore')
            except Exception: body = ''
            if code in (401, 403, 429, 503, 202, 999, 451):
                res.update(ok=True, code=code, final=fin, wall=True, shopify=bool(SHOPIFY.search(body) or 'x-shopid' in hd.lower()), cart=bool(CART.search(body)), title='')
                return res
            res.update(code=code); continue
        except Exception as e:
            res.update(err=type(e).__name__ + ':' + str(e)[:80]); continue
        fh = (urllib.parse.urlparse(fin).hostname or '').lower()
        title = (re.search(r'<title[^>]*>(.*?)</title>', body, re.I | re.S) or [None, ''])[1].strip()[:120]
        parked = bool(PARK_HOSTS.search(fh)) or (len(body) < 60000 and bool(PARK_TXT.search(body[:20000])))
        res.update(ok=not parked and len(body) > 300, parked=parked, code=code, final=fin, size=len(body), title=re.sub(r'\s+', ' ', title),
                   shopify=bool(SHOPIFY.search(body) or 'x-shopid' in hd.lower() or 'x-shopify' in hd.lower()), cart=len(set(m.lower() for m in CART.findall(body[:400000]) if isinstance(m, str))) if False else len({m[0].lower() for m in CART.findall(body)}))
        if res['ok'] and not res['shopify']: res['shopify'] = pj(fin)
        return res
    return res
def pj(fin):
    try:
        u = urllib.parse.urljoin(fin, '/products.json?limit=1')
        req = urllib.request.Request(u, headers={'User-Agent': UA, 'Accept': 'application/json'})
        with opener.open(req, timeout=6) as r:
            d = json.loads(r.read(200_000).decode('utf-8', 'ignore'))
            return isinstance(d, dict) and isinstance(d.get('products'), list)
    except Exception: return False
if __name__ == '__main__':
    items = json.load(open(sys.argv[1])); done = set()
    try: done = {json.loads(l)['host'] for l in open(sys.argv[2])}
    except Exception: pass
    items = [x for x in items if x[0] not in done]
    lock = threading.Lock(); n = 0
    with open(sys.argv[2], 'a') as out, cf.ThreadPoolExecutor(int(sys.argv[3]) if len(sys.argv) > 3 else 200) as ex:
        for r in ex.map(one, items):
            out.write(json.dumps(r, ensure_ascii=False) + '\n'); n += 1
            if n % 1000 == 0: print(n, file=sys.stderr, flush=True); out.flush()
