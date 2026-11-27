# fetch label, website, sitelinks, classes, industries, countries, dead flag for a list of QIDs (batched VALUES)
import json, sys, time
from sq import q
qids = json.load(open(sys.argv[1])); out = {}
try: out = json.load(open(sys.argv[2]))
except Exception: pass
qids = [x for x in dict.fromkeys(qids) if x not in out]
B = 400
for i in range(0, len(qids), B):
    vals = ' '.join('wd:' + x for x in qids[i:i+B])
    s = """SELECT ?i ?sl (SAMPLE(?w) AS ?web) (SAMPLE(?len) AS ?en) (SAMPLE(?lany) AS ?any) (GROUP_CONCAT(DISTINCT ?c; separator=",") AS ?cs) (GROUP_CONCAT(DISTINCT ?ind; separator=",") AS ?inds)
      (GROUP_CONCAT(DISTINCT ?cty; separator=",") AS ?ctys) (SAMPLE(?d) AS ?dead) WHERE { VALUES ?i { %s }
      ?i wikibase:sitelinks ?sl .
      OPTIONAL { ?i wdt:P856 ?w } OPTIONAL { ?i rdfs:label ?len FILTER(lang(?len)="en") } OPTIONAL { ?i rdfs:label ?lany FILTER(lang(?lany) IN ("mul","de","fr","es","it","nl","pt","sv","pl","ja","zh","ko","ru")) }
      OPTIONAL { ?i wdt:P31 ?c } OPTIONAL { ?i wdt:P452 ?ind }
      OPTIONAL { { ?i wdt:P17 ?cty } UNION { ?i wdt:P495 ?cty } UNION { ?i wdt:P159/wdt:P17 ?cty } }
      OPTIONAL { { ?i wdt:P576 ?d } UNION { ?i wdt:P582 ?d } }
    } GROUP BY ?i ?sl""" % vals
    for a in range(4):
        try: rows = q(s, 300); break
        except Exception as e: print('retry', e, file=sys.stderr); time.sleep(10)
    else: continue
    for r in rows:
        r = {k: v['value'].replace('http://www.wikidata.org/entity/', '') for k, v in r.items()}
        out[r['i']] = r
    print(i, len(out), file=sys.stderr)
    if i % 4000 == 0: json.dump(out, open(sys.argv[2], 'w'))
json.dump(out, open(sys.argv[2], 'w'))
