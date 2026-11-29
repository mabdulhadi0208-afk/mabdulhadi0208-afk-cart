#!/usr/bin/env python3
# Turn scan2.py hits into Drop's extended store directory (src/ui/stores-ext.txt): only real, live shops, deduped by
# domain and by brand, each with a plain name, a category and countries where known.
#
# usage: python3 -I build-ext.py OUT.txt EXISTING_HOSTS.txt QUEUE.txt HITS.jsonl... [--report REPORT.json]
#   QUEUE.txt is the scan queue (mklist.py), used for the order: the more popular a site, the earlier its line.
# Line format (see src/stores-ext.js): Name|domain|cat|countries|search|flags
#   search: S (/search?q={q}, Shopify), W (WooCommerce), M (Magento), B (BigCommerce), O (OpenCart), SW (Shopware), or empty
#   flags: sh = Shopify with a public /products.json (native store and product pages in Drop)
import sys, json, re, html, unicodedata, collections, random

args = [a for a in sys.argv[1:] if not a.startswith('--')]
REPORT = sys.argv[sys.argv.index('--report') + 1] if '--report' in sys.argv else None
if REPORT in args: args.remove(REPORT)
OUT, EXIST, QUEUE, HITS = args[0], args[1], args[2], args[3:]

def reg(h):
    p = h.split('.')
    return '.'.join(p[-3:]) if len(p) >= 3 and len(p[-1]) == 2 and p[-2] in ('co', 'com', 'net', 'org', 'ne', 'or', 'gr', 'ltd', 'plc', 'ac') else '.'.join(p[-2:])

# ---- what is not a shop for Drop -------------------------------------------------------------------------------
BAD = re.compile(r'\b(porn\w*|xxx|sex ?toys?|sex ?shop|sexshop|adult (toys|store|shop|products|content|novelt\w+)|erotic\w*|escort\w*|casino\w*|betting|gambl\w*|sportsbook|cbd|thc|delta[- ]?[89]|hhc|cannabis|marijuana|weed|hemp flower|hemp pre-?rolls|vape\w*|vaping|e-?cig\w*|e-?liquids?|kratom|kava|psilocybin|mushroom gummies|magic mushrooms?|amanita|firearms?|ammo|ammunition|gun ?shop|gun store|firearm|rifles?|pistols?|handguns?|shotguns?|airsoft|tactical gear|combat knives|switchblades?|butterfly knives|swords?|crossbows?|replica (watches|bags|handbags|designer)|aaa quality|super ?clone|nicotine|tobacco|cigars?|cigarettes?|hookah|shisha|snus|fetish|bdsm|dildos?|vibrators?|lingerie sexy|sexy|onlyfans|viagra|cialis|steroids?|sarms|research peptides|peptides for sale|research chemicals?|poppers|nootropics?|iptv|forex|crypto\w*|bitcoin|nfts?|seeds bank|grow shop|growshop|headshop|smoke shop|bongs?|pipes and|rolling papers|togel|toto|gacor|slots?|judi|bandar|maxwin|lottery|lotto|lotteries|jackpot|sabung|poker|sbobet|pharmacy without|prescription free|no prescription|essay writing|buy followers|buy likes)\b', re.I)
# not a retailer: software, services, media, institutions, B2B
NOT_SHOP = re.compile(r'\b(wordpress themes?|themes? (and|&) plugins?|premium themes?|shopify themes?|website templates?|html templates?|plugins?|saas|software (company|solutions?|development)|web ?hosting|hosting|domain names?|domains? registration|vps|cloud (platform|hosting)|app for|mobile app|download (the|our) app|api|developers?|platform for|ecommerce platform|e-commerce platform|ecommerce research|marketing (agency|platform|software)|seo|agency|consult\w+|news\b|newsletters?|economics|newspaper|magazine|journal|blog\b|podcasts?|radio|tv channel|broadcast\w*|university|college|school|academy|online learning|e-?learning|church|ministry|charity|foundation|non-?profit|donat\w+|fundrais\w+|tickets?|ticketing|museum|theat(re|er)|cinema|hotels?|resorts?|flights?|airlines?|car rental|restaurants?|takeaway|food delivery|order online for (pickup|delivery)|catering|bank\w*|insurance|loans?|mortgage|credit cards?|investing|investment|real estate|realtor|propert(y|ies) for|law firm|lawyers?|attorneys?|dentist|dental clinic|clinic|hospital|doctors?|medical center|telecom\w*|mobile plans?|phone plans?|wireless plans?|prepaid|sim only|esim|pricing plans|free trial|start (your )?free|book a demo|request a demo|sign up (for )?free|generator|analytics|attribution|automation|crm|dashboards?|integrations?|shopify apps?|apps? for shopify|no-?code|white[- ]label|broadband|internet provider|energy supplier|electricity|utilities|government|city of|county|municipal\w*|police|recruit\w+|jobs?|careers|staffing|freelanc\w+|dating|wedding venue|photograph(er|y) services|printing services|print on demand services|web design|graphic design services|stock (photos?|footage|video|music)|royalty[- ]free|fonts?|mockups?|presets?|lightroom|game studio|esports|subscription box service|sports? club|football club|league|teams? store|fan ?club|musician|artist (website|portfolio)|portfolio|author website|official website of|wholesale only|b2b|trade only|distributors?|manufactur\w+|industrial|oem|suppliers? of|bulk orders?|for businesses|enterprise|procurement|laborator(y|ies)|scientific|machinery|equipment rental|parts? catalog(ue)?|spare parts for (industry|machines)|pcb|fabrication|packaging solutions|logistics|freight|shipping company|courier|marketplace for sellers|sell on|seller (central|portal)|affiliate|coupons?|promo codes?|deals site|price comparison|compare prices|cashback|vouchers?|gift cards? only|forums?|wiki|directory|classifieds|auctions?|second[- ]hand marketplace)\b', re.I)
SKETCHY_TLD = re.compile(r'\.(top|xyz|icu|buzz|vip|club|work|click|link|loan|win|bid|date|racing|review|stream|trade|party|science|cricket|faith|accountant|men|gq|cf|tk|ml|ga|cyou|sbs|cfd|monster|rest|bar|lol|quest|beauty|hair|makeup|skin|boats|autos|homes|motorcycles|yachts|mom|pics|mov|zip)$', re.I)
SALE = re.compile(r'(\d{2}% off|up to \d{2}%|clearance|outlet|cheap|discount|factory|wholesale price|free shipping worldwide|limited time|flash sale|sale online)', re.I)
BRANDS = 'nike adidas puma reebok newbalance asics converse vans jordan yeezy gucci prada chanel louisvuitton lv dior hermes balenciaga versace fendi burberry rolex omega cartier pandora tiffany michaelkors coach katespade ugg crocs skechers clarks timberland drmartens northface thenorthface patagonia canadagoose moncler lululemon underarmour levis ray-ban rayban oakley apple samsung dyson lego disney pokemon stanley yeti owala hoka on-running salomon arcteryx carhartt stussy supreme bape offwhite ralphlauren tommyhilfiger calvinklein hugoboss lacoste zara hm uniqlo shein temu ikea'.split()
PLATFORM_SUB = re.compile(r'\.(myshopify\.com|bigcartel\.com|square\.site|wixsite\.com|ecwid\.com|mercadoshops\.[a-z.]+|tiendanube\.com|nuvemshop\.com\.br|company\.site|storenvy\.com|sellfy\.store|myshoplaza\.com|shopbase\.com|webnode\.[a-z.]+|jimdosite\.com|weebly\.com|blogspot\.com|wordpress\.com|github\.io|netlify\.app|vercel\.app|pages\.dev|onrender\.com|herokuapp\.com|business\.site|ueniweb\.com|godaddysites\.com|mystrikingly\.com|carrd\.co|lojaintegrada\.com\.br|mybigcommerce\.com|shopee\.[a-z.]+|etsy\.com|amazon\.[a-z.]+|ebay\.[a-z.]+)$', re.I)
STRONG = {'shopify', 'woocommerce', 'bigcommerce', 'magento', 'sfcc', 'prestashop', 'shopware', 'wixstores', 'squarespace', 'opencart', 'ecwid', 'vtex', 'nuvemshop', 'cafe24', 'salla', 'shoptet', 'lightspeed', 'bigcartel', 'jtl', 'other'}

# ---- categories (English plus the common shop words of other languages) ----------------------------------------
CATS = [
  ('shoes', r'shoes?|calcados?|calzados?|sapatilhas|chinelos|tenis|sneakers?|trainers|boots?|footwear|sandals?|heels|loafers|slippers|schuhe|chaussures|zapatos|zapatillas|scarpe|sapatos|schoenen|skor|buty|ayakkab\w+'),
  ('jewelry', r'jewel(le)?ry|jewels?|necklaces?|rings?|earrings?|bracelets?|pendants?|diamonds?|gold jewel\w*|silver jewel\w*|sterling silver|watches?|watch straps?|schmuck|bijoux|joyas|gioielli|joias|sieraden|smycken|bi[zż]uteria|uhren|montres|relojes|orologi'),
  ('luxury', r'luxury|luxe|haute couture|maison|atelier|couture|designer (fashion|bags|clothing)|lusso|lujo'),
  ('beauty', r'beauty|cosmetics?|make-?up|skin ?care|skincare|serums?|moisturi[sz]er|fragrances?|perfumes?|parfums?|nail polish|nails|lashes|hair ?care|shampoo|haircare|salon|barber|grooming|beard|kosmetik|cosm[eé]ticos?|cosmetica|bellezza|belleza|beaut[eé]|maquillage|soins'),
  ('health', r'health|vitamins?|supplements?|protein|nutrition|wellness|pharmacy|chemist|apotheke|pharmacie|farmacia|drogerie|drogisterij|drogist|drugstore|drogeria|parafarmacia|medical supplies|first aid|mobility aids|hearing|contact lenses|optician|spectacles|prescription glasses|probiotics?|collagen|herbal|ayurved\w*|organic remedies|sexual wellness'),
  ('kids', r'kids|children|child|baby|babies|toddlers?|infant|nursery|maternity|toys?|plush|dolls?|prams?|strollers?|kinder|spielzeug|jouets?|juguetes|giocattoli|brinquedos|speelgoed|leksaker|zabawki|b[eé]b[eé]'),
  ('pets', r'pets?|dogs?|cats?|puppy|puppies|kittens?|aquarium|aquatics|fish tanks?|reptiles?|birds? (food|seed)|horse|equestrian|saddlery|tierbedarf|haustier|hunde|animalerie|mascotas|animali|huisdier|zoo ?shop|pet ?food'),
  ('sport', r'sports?|sportswear|athletic|fitness|gym|yoga|running|cycling|bikes?|bicycles?|outdoors?|camping|hiking|climbing|fishing|tackle|angling|golf|tennis|padel|football|soccer|basketball|baseball|hockey|ski|skiing|snowboard\w*|surf\w*|skate\w*|swim\w*|martial arts|boxing|mma|hunting|archery|kayak\w*|paddle|triathlon|deportes?|sportivi?|esporte|wandern|angeln|velo|fahrr[aä]d\w*'),
  ('auto', r'auto ?parts|car parts|car care|cars?\b|automotive|tyres?|tires?|wheels|rims|motorcycles?|motorbike|moto\w*|scooters?|e-?bikes?|truck|4x4|off-?road|detailing|car accessories|autoteile|pi[eè]ces auto|repuestos|ricambi|pe[cç]as|caravan|camper|rv parts|boat(ing)? (parts|supplies)|marine supplies'),
  ('tech', r'electronics?|computers?|laptops?|pcs?\b|gaming pcs?|components|phones?|smartphones?|mobile accessories|phone cases?|chargers?|cables?|headphones?|earbuds|speakers?|audio|hi-?fi|cameras?|drones?|smart home|gadgets?|tech\b|technology|tablets?|monitors?|printers?|toner|networking|3d print\w*|electronic components|arduino|raspberry|keyboards?|mice|elektronik|[eé]lectronique|electr[oó]nica|elettronica|informatique|inform[aá]tica|computer'),
  ('games', r'video ?games?|games?\b|gaming|consoles?|playstation|xbox|nintendo|board ?games?|tabletop|card games?|trading cards?|tcg|pok[eé]mon cards|magic the gathering|miniatures|wargam\w+|puzzles?|jigsaw|collectibles?|figures?|anime|manga figures|retro games?|spiele|jeux|juegos|giochi'),
  ('books', r'books?|bookstore|bookshop|novels?|comics?|manga|magazines? subscriptions|vinyl|records?|music store|cds?|dvds?|blu-?ray|sheet music|instruments?|guitars?|pianos?|drums|synth\w*|audio books?|b[uü]cher|livres?|libros?|libri|livros?|boeken|b[oö]cker|ksi[aą][zż]ki|buchhandlung|librair\w+|librer[ií]a|libreria|musikinstrumente'),
  ('office', r'office supplies|stationery|paper\w*|notebooks?|planners?|journals?|pens?|pencils?|fountain pens?|art supplies|craft\w*|sewing|fabrics?|yarn|knitting|quilting|beads|scrapbook\w*|embroidery|cross ?stitch|paint(ing)? supplies|canvas|printing|labels|calendars?|greeting cards|cards and gifts|party supplies|b[uü]robedarf|papeterie|papeler[ií]a|cartoleria|papelaria|kantoor|basteln|loisirs cr[eé]atifs|manualidades'),
  ('diy', r'diy|hardware|tools?|power tools|hand tools|garden\w*|gardening|plants?|seeds?|nursery plants|bulbs|lawn|outdoor living|building materials|timber|lumber|plumbing|electrical supplies|lighting|lamps?|paint|wallpaper|flooring|tiles?|bathrooms?|kitchens? (fitted|units)|doors?|windows?|heating|solar|baumarkt|werkzeug|garten|bricolage|jardin\w*|ferreter[ií]a|bricolaje|giardin\w+|ferramenta|jardinagem|tuin|gereedschap|tr[aä]dg[aå]rd'),
  ('home', r'home ?decor|homeware|home goods|furniture|sofas?|beds?|mattress(es)?|bedding|linens?|towels?|rugs?|carpets?|curtains?|blinds|cushions?|kitchen\w*|cookware|tableware|dinnerware|glassware|ceramics?|pottery|candles?|diffusers?|vases?|decor|d[eé]coration|interior\w*|lighting|wall art|prints|posters?|frames?|storage|organi[sz]\w+|appliances?|vacuums?|coffee machines?|m[oö]bel|wohnen|meubles?|maison|muebles|hogar|mobili|casa|m[oó]veis|meubels|wonen|m[oö]bler|inredning|meble'),
  ('grocery', r'grocer\w*|groceries|supermarkets?|food|foods|snacks?|sweets|candy|chocolates?|confectionery|tea|teas|coffee|coffee beans|roasters?|spices?|sauces?|honey|olive oil|bakery|bread|cakes?|cheese|meat|butcher|seafood|organic food|vegan|gourmet|delicatessen|deli|hampers?|lebensmittel|[eé]picerie|alimentaci[oó]n|alimentari|mercearia|boodschappen|livsmedel|kaffee|wines?|wine shop|enoteca|vini|vinos|weine|vins|spirits|liquors?|beers?|craft beer|brewery|distillery|whisk(e)?y|gin|rum|bottle shop|caviar|olive|pasta|organic'),
  ('fashion', r'fashion|clothing|clothes|apparel|wear\b|dresses?|tops|t-?shirts?|tees|shirts?|hoodies?|jackets?|coats?|jeans|denim|pants|trousers|skirts?|knitwear|sweaters?|swimwear|bikinis?|lingerie|underwear|bras?|socks|hosiery|activewear|streetwear|menswear|womenswear|bags?|handbags?|backpacks?|wallets?|leather goods|accessories|hats?|caps?|scarves|belts|ties|sunglasses|eyewear|oculos|occhiali|lunettes|gafas|brillen|modest wear|abayas?|hijabs?|sarees?|kurtis?|mode|moda|bekleidung|vetements?|ropa|abbigliamento|roupas?|kleding|klader|odziez|giyim|boutique'),
  ('dept', r'department stores?|everything you need|all your needs|online shopping (for|in)|wide range of products|electronics, fashion|fashion, (home|beauty)|home, (garden|fashion)|hypermarket|discount store|variety store|general store|warenhaus|kaufhaus|grands magasins|grandes almacenes|lojas de departamento'),
  ('market', r'marketplace|thousands of sellers|millions of products|buy and sell'),
]
CAT_RE = [(c, re.compile(r'\b(' + p + r')\b', re.I)) for c, p in CATS]

HINTS = [('bike', 'sport'), ('cycl', 'sport'), ('velo', 'sport'), ('golf', 'sport'), ('fish', 'sport'), ('outdoor', 'sport'), ('sport', 'sport'), ('fitness', 'sport'), ('shoe', 'shoes'), ('sneaker', 'shoes'), ('boot', 'shoes'), ('schuh', 'shoes'),
         ('hund', 'pets'), ('pferd', 'pets'), ('toy', 'kids'), ('baby', 'kids'), ('kids', 'kids'), ('book', 'books'), ('buch', 'books'), ('livre', 'books'), ('music', 'books'), ('guitar', 'books'),
         ('beauty', 'beauty'), ('cosmetic', 'beauty'), ('skin', 'beauty'), ('hair', 'beauty'), ('parfum', 'beauty'), ('perfum', 'beauty'), ('jewel', 'jewelry'), ('joia', 'jewelry'), ('watch', 'jewelry'), ('fashion', 'fashion'), ('wear', 'fashion'), ('cloth', 'fashion'), ('apparel', 'fashion'), ('mode', 'fashion'), ('moda', 'fashion'),
         ('home', 'home'), ('furnitur', 'home'), ('mobel', 'home'), ('decor', 'home'), ('garden', 'diy'), ('tool', 'diy'), ('auto', 'auto'), ('moto', 'auto'), ('tyre', 'auto'), ('tire', 'auto'),
         ('coffee', 'grocery'), ('kaffee', 'grocery'), ('wine', 'grocery'), ('food', 'grocery'), ('sweet', 'grocery'), ('choco', 'grocery'), ('game', 'games'), ('tech', 'tech'), ('phone', 'tech'), ('comput', 'tech'), ('electr', 'tech'),
         ('drogist', 'health'), ('drogeri', 'health'), ('apothek', 'health'), ('pharma', 'health'), ('farma', 'health'), ('vitamin', 'health'), ('health', 'health'), ('craft', 'office'), ('yarn', 'office'), ('paper', 'office')]
def category(text, ptext, label=''):
    sc = collections.Counter()
    for k, c in HINTS:
        if k in label and (len(k) >= 4 or label.startswith(k)): sc[c] += 2
    for c, rx in CAT_RE:
        n = len(rx.findall(text)) * 2 + len(rx.findall(ptext))
        if n: sc[c] += n
    if not sc: return ''
    best = sc.most_common()
    # a shop mostly about one thing; dept only when several big kinds tie
    top, n = best[0]
    if top in ('luxury',) and n < 4: top = best[1][0] if len(best) > 1 else 'fashion'
    big = [c for c, k in best if k >= max(3, n * .6) and c in ('fashion', 'home', 'tech', 'beauty', 'kids', 'sport', 'grocery', 'diy')]
    if (len(big) >= 3 or sc.get('dept', 0) >= 2) and top not in ('market',): return 'dept'
    return top

# ---- countries --------------------------------------------------------------------------------------------------
CC_TLD = {'uk': 'GB', 'gb': 'GB'}
EU_LANG = {'de': 'DE', 'fr': 'FR', 'es': 'ES', 'it': 'IT', 'nl': 'NL', 'pt': 'PT', 'pl': 'PL', 'cs': 'CZ', 'sk': 'SK', 'sv': 'SE', 'da': 'DK', 'nb': 'NO', 'no': 'NO', 'fi': 'FI', 'el': 'GR', 'ro': 'RO', 'hu': 'HU', 'bg': 'BG', 'hr': 'HR', 'sl': 'SI', 'et': 'EE', 'lv': 'LV', 'lt': 'LT', 'tr': 'TR', 'ja': 'JP', 'ko': 'KR', 'th': 'TH', 'vi': 'VN', 'id': 'ID', 'he': 'IL', 'uk': 'UA', 'ru': 'RU'}
CUR = {'USD': 'US', 'CAD': 'CA', 'MXN': 'MX', 'BRL': 'BR', 'ARS': 'AR', 'CLP': 'CL', 'COP': 'CO', 'PEN': 'PE', 'UYU': 'UY', 'GBP': 'GB', 'CHF': 'CH', 'SEK': 'SE', 'NOK': 'NO', 'DKK': 'DK', 'PLN': 'PL', 'CZK': 'CZ', 'HUF': 'HU', 'RON': 'RO', 'BGN': 'BG', 'TRY': 'TR', 'AED': 'AE', 'SAR': 'SA', 'QAR': 'QA', 'KWD': 'KW', 'BHD': 'BH', 'OMR': 'OM', 'EGP': 'EG', 'ILS': 'IL', 'INR': 'IN', 'PKR': 'PK', 'BDT': 'BD', 'LKR': 'LK', 'NPR': 'NP', 'CNY': 'CN', 'JPY': 'JP', 'KRW': 'KR', 'TWD': 'TW', 'HKD': 'HK', 'SGD': 'SG', 'MYR': 'MY', 'IDR': 'ID', 'THB': 'TH', 'VND': 'VN', 'PHP': 'PH', 'AUD': 'AU', 'NZD': 'NZ', 'ZAR': 'ZA', 'NGN': 'NG', 'KES': 'KE', 'MAD': 'MA', 'UAH': 'UA', 'RUB': 'RU', 'KZT': 'KZ', 'GEL': 'GE', 'ISK': 'IS', 'RSD': 'RS', 'GHS': 'GH', 'JOD': 'JO', 'LBP': 'LB', 'TND': 'TN', 'DZD': 'DZ'}
VANITY = {'io', 'co', 'me', 'tv', 'ai', 'gg', 'fm', 'ly', 'so', 'to', 'cc', 'ws', 'st', 'la', 'sh', 'ac', 'vc', 'nu', 'pw', 'am', 'gs', 'eu', 'su', 'cx', 'tk', 'ml', 'ga', 'cf', 'gq', 're', 'im', 'je', 'gl', 'ms', 'tc', 'bz'}
ALL_CC = set(json.load(open(sys.argv[sys.argv.index('--codes') + 1]))) if '--codes' in sys.argv else None

def countries(r, host):
    out = []
    tld = host.rsplit('.', 1)[-1]
    if r.get('scountry'): out.append(r['scountry'])
    if len(tld) == 2 and tld not in VANITY:
        out.append(CC_TLD.get(tld, tld.upper()))
    cur = r.get('cur', '')
    if cur in CUR and not (cur == 'USD' and out): out.append(CUR[cur])
    if cur == 'EUR' and not out:
        lang = (r.get('lang') or '').lower()
        m = re.match(r'([a-z]{2})-([a-z]{2})', lang)
        if m and m.group(2).upper() not in ('US', 'GB'): out.append(m.group(2).upper())
        elif lang[:2] in EU_LANG: out.append(EU_LANG[lang[:2]])
    if not out:
        lang = (r.get('lang') or '').lower(); m = re.match(r'([a-z]{2})-([a-z]{2})$', lang)
        if m and m.group(2) not in ('us',) and m.group(1) != 'en': out.append(m.group(2).upper())
        elif lang[:2] in EU_LANG and lang[:2] != 'en': out.append(EU_LANG[lang[:2]])
    if not out and cur == 'USD': out.append('US')
    out = [c for c in dict.fromkeys(out) if re.match(r'^[A-Z]{2}$', c) and (ALL_CC is None or c in ALL_CC)]
    return out[:3]

# ---- names ------------------------------------------------------------------------------------------------------
def ascii(s):
    s = html.unescape(html.unescape(s or ''))
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    s = re.sub(r'[™®©]|\(r\)|\(tm\)', '', s)
    s = re.sub(r'[^\x20-\x7e]', '', s)
    return re.sub(r'\s+', ' ', s).strip(' -|:,.')
def norm(s): return re.sub(r'[^a-z0-9]', '', s.lower())
GENERIC = re.compile(r'^(home|home ?page|shop|store|online ?(shop|store)|welcome|official (site|website|store)|index|startseite|accueil|inicio|boutique|default|untitled|my store|my shop|products?|collections?|all|catalog|e-?shop|webshop|tienda|loja|negozio|winkel|sklep)$', re.I)
LEGAL = re.compile(r'[ ,]+(GmbH( & Co\.? KG)?|AG|S\.?A\.?|S\.p\.A\.|SpA|Inc\.?|Ltd\.?|Limited|LLC|B\.V\.|BV|N\.V\.|AB|A/S|Oy|SAS|SARL|SRL|S\.r\.l\.|Pty Ltd|Pvt Ltd|Co\.)$', re.I)
def pick_name(r, host):
    lab = host.split('.')[0] if host.count('.') == 1 or reg(host) == host and host.count('.') == 2 and len(host.split('.')[-1]) == 2 and host.split('.')[-2] in ('co', 'com', 'net', 'org') else reg(host).split('.')[0]
    nl = norm(lab)
    cands = []
    for src in (r.get('site', ''), r.get('ldname', ''), r.get('title', '')):
        s = ascii(src)
        for part in re.split(r'\s+[|–—·•:\-–—]+\s+|\s*\|\s*|\s+-\s+', s):
            part = LEGAL.sub('', part.strip(' -|:,.'))
            part = re.sub(r'^(welcome to|shop|buy)\s+', '', part, flags=re.I)
            part = re.sub(r'\s+(official (online )?(store|shop|site|website)|online (store|shop)|official|store|shop|e-?shop|webshop|\.com|\.co\.uk)$', '', part, flags=re.I).strip()
            if 2 <= len(part) <= 34 and not GENERIC.match(part): cands.append(part)
    def tidy(c):
        c = re.sub(r'^www\.', '', c, flags=re.I)
        c = re.sub(r'\.(com|net|org|shop|store|co|io|de|fr|it|es|nl|be|ch|at|pl|cz|se|dk|no|fi|pt|br|au|ca|uk|co\.uk|com\.au|com\.br|in|jp|us)$', '', c, flags=re.I)
        c = re.sub(r'\s*\((global|us|usa|uk|eu|international|official|intl|ww)?\)$', '', c, flags=re.I)
        c = re.sub(r'\s*[\[(][^\])]*[\])]\s*$', '', c)
        if re.search(r'black friday|cyber monday|\bsale\b|ofertas|promo|\d{2}% off|\b20\d\d\b', c, re.I): return ''
        if re.search(r'\s[A-Z]{2}$', c) and len(c) > 6: c = c[:-3]
        c = re.sub(r'\s+(us|usa|uk|eu|global|international|india|australia|canada|europe|online|official)$', '', c, flags=re.I)
        c = re.sub(r'[ ,]+(a\.s\.?|s\.r\.o\.?|sp\. z o\.o\.?|ltda\.?|s\.l\.?|e\.k\.?|kg)$', '', c, flags=re.I).strip(' -|:,.')
        if re.match(r'^[a-z0-9]+(-[a-z0-9]+)+$', c): c = ' '.join(w.capitalize() for w in c.split('-') if w not in ('store', 'shop', 'global', 'official'))
        if c.islower() and len(c) > 3 and ' ' not in c: c = c[0].upper() + c[1:]
        return c
    cands = [tidy(c) for c in cands]
    cands = [c for c in cands if 2 <= len(c) <= 34 and not GENERIC.match(c)]
    for c in cands:
        nc = norm(c)
        if not nc: continue
        if nc == nl or (len(nc) >= 3 and (nc in nl or nl in nc)) or (len(nc) >= 4 and len(nl) >= 4 and nc[:4] == nl[:4]):
            return c if not c.isupper() or len(c) <= 5 else c.title()
        toks = [norm(t) for t in re.split(r'[\s\-&.]+', c) if len(norm(t)) >= 3]
        if toks and ''.join(toks)[:6] == nl[:6] and len(nl) >= 6: return c
    # fall back to the domain: brand words if a candidate spells them out, else the label as one capitalised word
    if re.match(r'^[a-z0-9]+$', lab) and len(lab) >= 2:
        return lab.upper() if len(lab) <= 3 else lab[0].upper() + lab[1:]
    parts = [p for p in re.split(r'[-_]', lab) if p]
    return ' '.join(p[0].upper() + p[1:] for p in parts) if parts else ''

PSEARCH = {'shopify': 'S', 'woocommerce': 'W', 'magento': 'M', 'bigcommerce': 'B', 'opencart': 'O', 'shopware': 'SW'}

def main():
    exist = {l.strip() for l in open(EXIST) if l.strip()}
    exreg = {reg(h) for h in exist}
    order = {}
    for i, l in enumerate(open(QUEUE)):
        h = l.strip()
        if h and h not in order: order[h] = i
    hits = {}
    for f in HITS:
        for l in open(f, encoding='utf-8', errors='ignore'):
            try: r = json.loads(l)
            except Exception: continue
            if isinstance(r, dict) and r.get('host'): hits[r['host']] = r
    why = collections.Counter(); rows = []
    for host, r in sorted(hits.items(), key=lambda x: order.get(x[0], 9e9)):
        if 'robots' in r: why['robots.txt asks not to'] += 1; continue
        if r.get('moved'): why['redirects to another site'] += 1; continue
        if r.get('parked'): why['parked, for sale, closed or password'] += 1; continue
        if r.get('bad'): why['adult, drugs, weapons, gambling, tobacco or similar'] += 1; continue
        if PLATFORM_SUB.search(host) or re.search(r'(^|\.)(shopify|bigcommerce|woocommerce|wix|squarespace|ecwid|magento|prestashop|shopware|vtex|salla|zid)\.', host):
            why['platform or marketplace page, not a shop'] += 1; continue
        plats = [p for p in r.get('plat', []) if p in STRONG]; carts = r.get('carts', 0)
        prods = r.get('prods') or []
        sh = bool(r.get('pj')) and len(prods) > 0
        if 'shopify' in plats and r.get('pj') and not prods: why['Shopify store with no products'] += 1; continue
        meta = r.get('meta') or {}
        if 'prices' not in r: why['not rescanned yet'] += 1; continue
        npc = int(meta.get('published_products_count') or 0) if str(meta.get('published_products_count') or '0').isdigit() else 0
        if sh and meta and npc < 3: why['Shopify store with no products'] += 1; continue
        woo = r.get('wj') and sum(1 for p in prods if p.get('buy')) >= 2
        if 'woocommerce' in plats and r.get('wj') and not woo: why['no products for sale'] += 1; continue
        if not (sh or woo or (plats and carts >= 2 and (r['prices'] >= 4 or r.get('plinks', 0) >= 3 or r.get('schema'))) or (r.get('schema') and carts >= 3 and r['prices'] >= 4)):
            why['no real store signals'] += 1; continue
        ptext = ' '.join(' '.join([p.get('t', ''), p.get('ty', ''), ' '.join(p.get('tags') or [])]) for p in prods)
        text = ascii(' '.join([r.get('title', ''), r.get('site', ''), r.get('desc', ''), r.get('kw', '')]))
        full = html.unescape(' '.join([r.get('title', ''), r.get('site', ''), r.get('desc', ''), r.get('kw', ''), host]))
        if BAD.search(full) or BAD.search(ptext.replace('nerf gun', '').replace('glue gun', '').replace('massage gun', '')) or BAD.search(host.replace('-', ' ').replace('.', ' ')):
            why['adult, drugs, weapons, gambling, tobacco or similar'] += 1; continue
        if NOT_SHOP.search(html.unescape(r.get('title', '') + ' ' + r.get('desc', '')[:160] + ' ' + r.get('site', ''))):
            why['not a retailer (software, services, media, B2B)'] += 1; continue
        hn = norm(host.split('.')[0])
        if (SKETCHY_TLD.search(host) and (SALE.search(text) or any(b in hn for b in BRANDS))) or (any(b in hn and b != hn for b in BRANDS if len(b) >= 4) and re.search(r'outlet|sale|cheap|discount|deals|factory|official|online|store|shop|uk|us|au|ca', hn)):
            why['looks like a counterfeit or copycat shop'] += 1; continue
        if r.get('lang', '').lower()[:2] in ('zh',) and SALE.search(text) and SKETCHY_TLD.search(host):
            why['looks like a counterfeit or copycat shop'] += 1; continue
        if not (r.get('title') or r.get('site')): why['no name or description'] += 1; continue
        if meta.get('name'): r = dict(r, site=meta['name'])
        if meta.get('country'): r = dict(r, scountry=meta['country'].upper()[:2] if len(meta['country']) == 2 else r.get('scountry', ''))
        if meta.get('currency'): r = dict(r, cur=meta['currency'])
        if not meta: r = dict(r, scountry='')   # Shopify.country on the page is the visitor's market, not the shop's
        name = pick_name(r, host)
        if not name or len(name) < 2 or '|' in name: why['no sensible name'] += 1; continue
        cat = category(text, ptext, norm(reg(host).split('.')[0])) or ('indie' if sh or 'shopify' in plats or 'squarespace' in plats or 'bigcartel' in plats else '')
        if not cat: cat = 'indie' if carts >= 2 else ''
        if not cat: why['no category'] += 1; continue
        rows.append({'host': host, 'name': name, 'cat': cat, 'ctys': countries(r, host), 'sh': sh, 'search': 'S' if sh else PSEARCH.get(plats[0] if plats else '', ''), 'final': r.get('final', ''), 'plat': plats[0] if plats else 'schema'})
    # dedupe: existing directory, registrable domain, redirect target, brand name (first = most popular wins)
    seen_reg, seen_brand, out = set(exreg), set(), []
    for h in exist: seen_brand.add(norm(reg(h).split('.')[0]))
    for row in rows:
        h = row['host']; rg = reg(h)
        if h in exist or rg in seen_reg: why['duplicate domain'] += 1; continue
        lab = norm(rg.split('.')[0]); b = norm(row['name'])
        key = b if len(b) >= 4 else lab + '|' + b
        if lab in seen_brand or key in seen_brand: why['duplicate brand'] += 1; continue
        seen_reg.add(rg); seen_brand.add(lab); seen_brand.add(key); out.append(row)
    with open(OUT, 'w') as o:
        o.write('# Drop extended store directory: real, live online shops found by scripts/stores/scan2.py and kept by build-ext.py.\n')
        o.write('# Name|domain|cat|countries|search|flags   (search S W M B O SW: see src/stores-ext.js; flags sh = Shopify)\n')
        for row in out:
            o.write('%s|%s|%s|%s|%s|%s\n' % (row['name'], row['host'], row['cat'], ','.join(row['ctys']), row['search'], 'sh' if row['sh'] else ''))
    rep = {'kept': len(out), 'hits': len(hits), 'rejected': dict(why.most_common()),
           'cats': dict(collections.Counter(r['cat'] for r in out).most_common()), 'plats': dict(collections.Counter(r['plat'] for r in out).most_common()),
           'shopify': sum(r['sh'] for r in out), 'no_country': sum(not r['ctys'] for r in out)}
    print(json.dumps(rep, indent=1))
    if REPORT: json.dump(rep, open(REPORT, 'w'), indent=1)

if __name__ == '__main__': main()
