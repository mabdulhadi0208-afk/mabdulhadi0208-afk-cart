import json, glob, re, unicodedata, urllib.parse, collections
L = json.load(open('q_labels.json')); ISO = json.load(open('iso.json'))
rows = {}
src = {}
for f in glob.glob('raw_*.json'):
    for r in json.load(open(f)):
        o = rows.setdefault(r['i'], {'i': r['i'], 'web': set(), 'cs': set(), 'inds': set(), 'ctys': set(), 'sl': int(r.get('sl') or 0), 'dead': False})
        o['web'].add(r['w']); o['dead'] |= 'dead' in r
        for k in ('cs', 'inds', 'ctys'): o[k] |= {x for x in (r.get(k) or '').split(',') if x.startswith('Q')}
        src.setdefault(r['i'], set()).add(f[4:-5])
NI = json.load(open('nsi_info.json')); NS = {}
for o in json.load(open('nsi_shop.json')):
    if o['q']: NS.setdefault(o['q'], o)
for qid, r in NI.items():
    if not r.get('web'): continue
    o = rows.setdefault(qid, {'i': qid, 'web': set(), 'cs': set(), 'inds': set(), 'ctys': set(), 'sl': int(r.get('sl') or 0), 'dead': False})
    o['web'].add(r['web']); o['dead'] |= 'dead' in r
    for k in ('cs', 'inds', 'ctys'): o[k] |= {x for x in (r.get(k) or '').split(',') if x.startswith('Q')}
    o['en'] = r.get('en'); o['any'] = r.get('any'); src.setdefault(qid, set()).add('nsi')
# names for wikidata items: fetched separately into names.json
try: NAMES = json.load(open('names.json'))
except Exception: NAMES = {}
need = [q for q in rows if q not in NAMES and not rows[q].get('en')]
json.dump(need, open('need_names.json', 'w'))
EXCL = re.compile(r'\b(pub|restaurant|inn|hotel|caf[eé]|bar|nightclub|venue|cinema|movie theater|gas station|fuel|fitness|bakery|bakehouse|pizzeria|brewpub|shipyard|theatre|bed and breakfast|art gallery|museum|dating|video game developer|video game publisher|software|oil company|shopping cent(er|re)|mall|building|house\b|geographical|salon|tattoo|hair|car wash|repair|travel|library|bank|streaming|adult|camming|social network|online community|film|record label|cultural|concert|club|tavern|diner|izakaya|tea house|mountain hut|ice cream|sandwich|fast food|multi-level|charging|classified|comparison shopping|app marketplace|shopping cart software|mineral water|pharmaceutical product|model series|human|storage|pawn|money|lend|bookmaker|lottery|gambl|funeral|dry clean|laundr|car dealer|automobile manufacturer|car brand|airline|insurance|telecom|internet service|hosting|food delivery|ride|taxi|real estate|holding company|trade association|beer|brewery|winery|microbrewery|drink brand|food brand|cigarette|tobacco|record company|publishing house|book publisher|rental|garage|vending|wholesale|business-to-business|mail$|logistics|courier|postal|optician chain|optician|hearing|estaminet|gasthaus|buschenschank|ryōtei|wagashi|sushi|ramen|steakhouse|brasserie|bistro|cocktail|discoth|cabaret|jazz|lounge|micropub|beer garden|pension|vegan|vegetarian|coffee house|beach club|infoshop|historic|heritage|former entity|defunct)\b', re.I)
POS = re.compile(r'shop|store|retail|market|e-commerce|ecommerce|commerce|online|brand|fashion|label|perfum|boutique|vendor|seller|chain|cloth|apparel|cosmetic|jewel|watch|toy|sporting|footwear|shoe|furnitur|grocer|drug|pharmac|mail order|bookselling|consumer|supplement|outlet', re.I)
CATS = [
  ('games', r'video game (retail|store|shop)|game (store|shop)|digital distribution|games? retailer|comics shop|comic'),
  ('pets', r'\bpet\b|pet store|pet industry|pet food'),
  ('kids', r'\btoy|baby|child|kids?\b|nursery'),
  ('shoes', r'shoe|footwear|sneaker'),
  ('jewelry', r'jewel|watch|horology|clock'),
  ('luxury', r'luxury|haute couture|fashion house|niche perfume'),
  ('beauty', r'cosmetic|perfum|beauty|fragrance|personal care|toiletr|skin ?care|make-?up'),
  ('health', r'pharmac|drug ?store|drugstore|chemist|medical|supplement|health|optic|eyewear|nutrition|vitamin'),
  ('sport', r'sport|outdoor|fishing|hunting|golf|\bski|camping|surf|fitness equipment|athlet'),
  ('auto', r'car parts|automotive|tyre|tire|motorcycle|bicycle|bike|\bauto\b|motor'),
  ('tech', r'electronic|computer|mobile phone|camera|photo|appliance|hi-?fi|telephone|audio|gadget'),
  ('diy', r'hardware|doityourself|diy|do it yourself|garden|paint|\btool|building material|home improvement|tiles|trade\b|agricultur|farm'),
  ('home', r'furnitur|home|houseware|kitchen|interior|\bbed\b|household|lighting|carpet|decor|mattress|homeware'),
  ('office', r'stationery|office|craft|art supplies|sewing|fabric|party|gift|hobby|music store|musical instrument|florist|flower'),
  ('books', r'book|music|record|media|newsagent|dvd|vinyl|magazine'),
  ('grocery', r'supermarket|grocer|food|convenience|liquor|wine|alcohol|beverage|butcher|delicatessen|greengrocer|confection|chocolate|\btea\b|coffee|health food|deli\b|cheese|organic|hypermarket'),
  ('fashion', r'cloth|fashion|apparel|textile|lingerie|boutique|\bbag|accessor|garment|wear\b|denim|underwear|swimwear|fast fashion|tailor|label'),
  ('dept', r'department store|variety store|discount store|general store|outlet|mass-market|non-specialised|non-specialized|dollar store|variety'),
  ('market', r'marketplace|auction|e-commerce|ecommerce|online shop|online retail|online shopping|mail order|dot-com'),
]
CATS = [(c, re.compile(p, re.I)) for c, p in CATS]
NSI_CAT = {'clothes': 'fashion', 'supermarket': 'grocery', 'convenience': 'grocery', 'shoes': 'shoes', 'furniture': 'home', 'electronics': 'tech', 'mobile_phone': 'tech', 'doityourself': 'diy', 'books': 'books', 'jewelry': 'jewelry', 'department_store': 'dept', 'alcohol': 'grocery', 'variety_store': 'dept', 'cosmetics': 'beauty', 'chemist': 'health', 'sports': 'sport', 'pet': 'pets', 'houseware': 'home', 'toys': 'kids', 'car_parts': 'auto', 'bed': 'home', 'confectionery': 'grocery', 'tyres': 'auto', 'beauty': 'beauty', 'outdoor': 'sport', 'stationery': 'office', 'hardware': 'diy', 'bicycle': 'auto', 'gift': 'office', 'kitchen': 'home', 'interior_decoration': 'home', 'garden_centre': 'diy', 'watches': 'jewelry', 'perfumery': 'beauty', 'beverages': 'grocery', 'paint': 'diy', 'motorcycle': 'auto', 'baby_goods': 'kids', 'tea': 'grocery', 'computer': 'tech', 'fashion_accessories': 'fashion', 'chocolate': 'grocery', 'bag': 'fashion', 'deli': 'grocery', 'photo': 'tech', 'health_food': 'grocery', 'tiles': 'diy', 'household_linen': 'home', 'greengrocer': 'grocery', 'second_hand': 'dept', 'video_games': 'games', 'games': 'games', 'music': 'books', 'craft': 'office', 'fabric': 'office', 'art': 'office', 'medical_supply': 'health', 'nutrition_supplements': 'health', 'lighting': 'home', 'boutique': 'fashion', 'wine': 'grocery', 'butcher': 'grocery', 'frozen_food': 'grocery', 'party': 'office', 'musical_instrument': 'office', 'florist': 'office', 'electrical': 'diy', 'appliance': 'tech', 'hifi': 'tech', 'carpet': 'home', 'flooring': 'diy', 'agrarian': 'diy', 'farm': 'grocery', 'general': 'dept', 'wholesale': None, 'trade': 'diy', 'optician': None, 'car': None, 'car_repair': None}
NSI_BAD = {'car_repair', 'hairdresser', 'telecommunication', 'travel_agency', 'money_lender', 'storage_rental', 'pawnbroker', 'bookmaker', 'dry_cleaning', 'kiosk', 'lottery', 'laundry', 'funeral_directors', 'tool_hire', 'mall', 'outpost', 'car', 'optician', 'hearing_aids', 'wholesale', 'bakery', 'pastry', 'e-cigarette', 'cannabis', 'tobacco', 'massage', 'tattoo', 'rental', 'copyshop', 'vacuum_cleaner', 'ticket', 'pyrotechnics', 'weapons', 'erotic', 'gas', 'fuel', 'newsagent', 'charity', 'beauty_salon', 'nails', 'estate_agent', 'insurance', 'bank'}
SHARED = re.compile(r'(^|\.)(facebook|instagram|twitter|x|linktr|wikipedia|google|youtube|blogspot|wordpress|tumblr|linkedin|tiktok|pinterest|vk|weibo|github|apple|microsoft|myshopify|wix|squarespace|bigcartel|etsy|ebay|amazon|t|bit|goo|tinyurl|archive|web\.archive|jimdo|weebly|webnode|business\.site|sites\.google)\.[a-z.]+$', re.I)
CCTLD = {'uk': 'GB'}
def ascii_name(s):
    if not s: return ''
    s = unicodedata.normalize('NFKD', s.replace('&', ' and ').replace('ß', 'ss').replace('ø', 'o').replace('æ', 'ae').replace('Ø', 'O').replace('ł', 'l').replace('Ł', 'L').replace('đ', 'd'))
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r'\s*\((company|retailer|store|brand|shop|chain|[A-Z][a-z]+ company)\)$', '', s)
    s = s.replace('|', ' ').replace('`', "'")
    s = re.sub(r'\s+', ' ', s).strip().replace(' and ', ' & ') if False else re.sub(r'\s+', ' ', s).strip()
    if re.search(r'[^\x20-\x7e]', s): return ''
    return s[:60]
def hostname(u):
    try: h = (urllib.parse.urlparse(u.strip()).hostname or '').lower()
    except Exception: return ''
    h = h.removeprefix('www.')
    if not re.match(r'^[a-z0-9.-]+\.[a-z]{2,}$', h): return ''
    return h
existing = {}
import subprocess
for line in subprocess.check_output(['node', '-e', "for (const s of require('/home/user/mabdulhadi0208-afk-cart/src/stores').STORES) console.log(s.domain)"], text=True).split():
    existing[line.split('/')[0].removeprefix('www.')] = 1
out = {}
stats = collections.Counter()
for qid, o in rows.items():
    if o['dead']: stats['dead'] += 1; continue
    labels = [L.get(x, '') for x in o['cs']] ; ilabels = [L.get(x, '') for x in o['inds']]
    ns = NS.get(qid); shop = ns['shop'] if ns else ''
    text = ' ; '.join(labels + ilabels + [shop.replace('_', ' ')])
    if shop in NSI_BAD: stats['nsibad'] += 1; continue
    bad = [l for l in labels if EXCL.search(l)]
    good = [l for l in labels + ilabels if POS.search(l) and not EXCL.search(l)]
    if bad and not good: stats['excl'] += 1; continue
    if not good and not ns: stats['nopos'] += 1; continue
    cat = NSI_CAT.get(shop) if shop else None
    if not cat:
        t2 = ' ; '.join(l for l in labels + ilabels if not EXCL.search(l))
        cat = next((c for c, rx in CATS if rx.search(t2)), None)
    hosts = [h for h in (hostname(u) for u in o['web']) if h and not SHARED.search(h)]
    if not hosts: stats['nohost'] += 1; continue
    name = ascii_name(o.get('en') or NAMES.get(qid, {}).get('en') or '') or ascii_name(o.get('any') or NAMES.get(qid, {}).get('any') or '') or ascii_name(ns['name'] if ns else '')
    host = sorted(hosts, key=len)[0]
    if not name:
        lab = host.split('.')[0]; name = lab.capitalize() if len(lab) > 2 else lab.upper()
    ctys = sorted({ISO[c] for c in o['ctys'] if c in ISO})
    if not ctys and ns:
        ctys = sorted({x.upper() for x in ns['loc'] if re.match(r'^[a-z]{2}$', x)}) or (['WW'] if '001' in ns['loc'] else [])
    if not ctys:
        tld = host.rsplit('.', 1)[1]; ctys = [CCTLD.get(tld, tld.upper())] if len(tld) == 2 else ['WW']
    if len(ctys) > 4: ctys = ['WW']
    # manufacturers / brands / plain businesses must prove they sell online (cart on the home page)
    strong = any(re.search(r'online shop|online retail|online marketplace|e-commerce|ecommerce|online shopping|dot-com|mail order|online bookshop|online music store', l, re.I) for l in labels + ilabels)
    stats['cand'] += 1
    rec = {'q': qid, 'name': name, 'host': host, 'cat': cat or ('market' if strong else 'indie' if re.search('brand|label', text, re.I) else 'dept'), 'cats_guess': cat is None, 'ctys': ctys, 'sl': o['sl'], 'strong': strong, 'src': sorted(src.get(qid, []))}
    if host in existing: stats['existing'] += 1; continue
    if host in out and out[host]['sl'] >= rec['sl']: continue
    out[host] = rec
print(stats, len(out), len(need))
json.dump(list(out.values()), open('cands.json', 'w'))
print(collections.Counter(r['cat'] for r in out.values()))
