import json, sys
from sq import q
ids = [l.split('\t')[0].strip() for l in open(sys.argv[1]) if l.strip()]
out = {}
for i in range(0, len(ids), 500):
    vals = ' '.join('wd:' + x for x in ids[i:i+500] if x.startswith('Q'))
    for r in q('SELECT ?i ?l WHERE { VALUES ?i { %s } ?i rdfs:label ?l FILTER(lang(?l)="en") }' % vals):
        out[r['i']['value'].split('/')[-1]] = r['l']['value']
json.dump(out, open(sys.argv[2], 'w'))
print(len(out))
