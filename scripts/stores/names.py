import json, sys
from sq import q
c = json.load(open('cands.json')); ids = [r['q'] for r in c]
try: out = json.load(open('names.json'))
except Exception: out = {}
ids = [x for x in ids if x not in out]
for i in range(0, len(ids), 1000):
    vals = ' '.join('wd:' + x for x in ids[i:i+1000])
    s = '''SELECT ?i (SAMPLE(?en) AS ?e) (SAMPLE(?a) AS ?y) WHERE { VALUES ?i { %s }
      OPTIONAL { ?i rdfs:label ?en FILTER(lang(?en) IN ("en")) } OPTIONAL { ?i rdfs:label ?a FILTER(lang(?a) IN ("mul","de","fr","es","it","nl","pt","sv","pl","da","nb","fi","cs","tr","id")) } } GROUP BY ?i''' % vals
    for r in q(s):
        out[r['i']['value'].split('/')[-1]] = {'en': r.get('e', {}).get('value', ''), 'any': r.get('y', {}).get('value', '')}
    print(i, file=sys.stderr)
json.dump(out, open('names.json', 'w')); print(len(out))
