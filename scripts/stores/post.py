#!/usr/bin/env python3
# Extra quality pass over build-ext.py output (1.9.1, batch 2): gambling fronts, clubs, unions, services and the like.
# usage: python3 -I post.py EXT.txt OUT.txt HITS.jsonl...
import sys, json, re, html, collections, unicodedata
EXT, OUT, HITS = sys.argv[1], sys.argv[2], sys.argv[3:]
hits = {}
for f in HITS:
    for l in open(f, encoding='utf-8', errors='ignore'):
        try: r = json.loads(l)
        except Exception: continue
        if isinstance(r, dict) and r.get('host'): hits[r['host']] = r
def asc(s):
    s = html.unescape(html.unescape(s or '')); s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'\s+', ' ', s)
GAMB = re.compile(r'\b(pragmatic|hiburan|permainan|situs|daftar|terpercaya|resmi|link alternatif|rtp|gacor|slots?|toto|togel|judi|maxwin|scatter|mahjong|zeus|olympus|game online|online game platform|platform game|bandar|deposit|withdraw|bonus new member|akses|alternatif|jackpot|casino|bet|betting|sportsbook|lottery|lotto|taruhan|agen|jp|hoki|cuan|menang|kemenangan|pemain|terbaik|terpopuler|terlengkap)\b', re.I)
NONRETAIL = re.compile(r'\b(boosters?|local \d+|labou?r union|unions?|dues|association|asociaci\w+|associa\w+|societ(y|e|a)|federation|church|parish|ministr\w+|schools?|academy|dance studio|yoga studio|photo studio|tattoo studio|design studio|festival|team store|league|f\.?c\.?|s\.?k\.?|verein|e\.\s?v\b|weekly|daily|productions|historians|temple|monaster\w+|dharma|buddhist|sangha|veterans|freelanc\w+|internet|broadband|marketing|firm|agency|media company|news|journal|consult\w+|solutions|services|law|clinic|therapy|counsel\w+|coaching|retreats?|tours?|travel|conference|summit|events?|museum|library|foundation|charity|council|chamber|institute|university|college|campus|camp|scouts?|club|clubs|podcast|blog|recipes?|magazine|wedding|photography|real estate|rentals?|hotel|resort|restaurant|cafe|bar|pub|gym|fitness center|church)\b', re.I)
BADPROD = re.compile(r'\b(dues|membership|member|donat\w+|tickets?|registration|tuition|fee|fees|course|courses|class|classes|workshop|lessons?|booking|appointment|deposit|session|sponsor\w*|entry|admission|subscription|gift aid|raffle|camp|seminar|webinar|consultation|service|tour)\b', re.I)
def orgish(h): return re.search(r'\.(org|edu|gov|mil|int|ac|gob)(\.[a-z]{2})?$', h)
why = collections.Counter(); keep = []
lines = [l.rstrip('\n') for l in open(EXT)]
head = [l for l in lines if l.startswith('#')]
for l in lines:
    if l.startswith('#') or not l.strip(): continue
    name, host, cat, ctys, search, flags = l.split('|')
    r = hits.get(host, {})
    sh = flags == 'sh'
    text = asc(' '.join([name, r.get('title', ''), r.get('site', ''), r.get('desc', ''), r.get('kw', '')]))
    head200 = asc(' '.join([name, r.get('title', ''), r.get('site', ''), (r.get('desc') or '')[:200]]))
    prods = [asc(p.get('t', '')) for p in (r.get('prods') or [])]
    lab = host.split('.')[0]
    lang = (r.get('lang') or '').lower()
    if len(GAMB.findall(text)) >= 2 or (re.search(r'[a-z]\d{2,4}[a-z]*$', lab) and (lang.startswith('id') or 'ID' in ctys.split(',') or GAMB.search(text) or cat == 'games')) or r.get('site', '').lower() == 'themeforest':
        why['gambling front'] += 1; continue
    if orgish(host) and not sh: why['organisation, not a shop'] += 1; continue
    if not sh and NONRETAIL.search(head200): why['club, union, service or media, not a shop'] += 1; continue
    if prods and sum(bool(BADPROD.search(p)) for p in prods) * 2 >= len(prods): why['sells dues, tickets, classes or services'] += 1; continue
    if re.search(r'^(nk|fk|fc|sk|sv|tsv|cd|ud|ssd|asd|kk|hk|ks)\b', head200, re.I) and not sh: why['club, union, service or media, not a shop'] += 1; continue
    if re.search(r'\b(slaves?|kinky|nsfw|hentai|lewd)\b', text + ' ' + host.replace('-', ' '), re.I) or re.search(r'slave|kink|hentai', host): why['adult'] += 1; continue
    name = re.sub(r'\\u([0-9a-fA-F]{4})', lambda m: chr(int(m.group(1), 16)), name)   # names that came through JSON twice
    name = re.sub(r'\s+', ' ', re.sub(r'[^\x20-\x7e]', '', asc(name).replace('|', ' '))).replace("\\'", "'").replace('\\"', '').replace('\\', '').strip(' -.,:\'"()')
    l = '|'.join([name, host, cat, ctys, search, flags])
    if re.search(r'https?:|://|www\.', name, re.I) or len(name) < 2 or not re.search(r'[A-Za-z]', name):
        lab2 = re.sub(r'[^a-z0-9-]', '', lab); name = ' '.join(w.capitalize() for w in lab2.split('-') if w)
        l = '|'.join([name, host, cat, ctys, search, flags])
    keep.append(l)
open(OUT, 'w').write('\n'.join(head + keep) + '\n')
print(len(keep), dict(why))
