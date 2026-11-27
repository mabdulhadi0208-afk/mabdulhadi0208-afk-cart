import json, sys, time
from sq import q
ROOTS = sys.argv[1:]
for root in ROOTS:
    s = """SELECT ?i ?w ?sl (GROUP_CONCAT(DISTINCT ?c; separator=",") AS ?cs) (GROUP_CONCAT(DISTINCT ?ind; separator=",") AS ?inds)
      (GROUP_CONCAT(DISTINCT ?cty; separator=",") AS ?ctys) (SAMPLE(?d) AS ?dead) WHERE {
      ?i wdt:P31/wdt:P279* wd:%s . ?i wdt:P856 ?w . ?i wikibase:sitelinks ?sl .
      OPTIONAL { ?i wdt:P31 ?c } OPTIONAL { ?i wdt:P452 ?ind }
      OPTIONAL { { ?i wdt:P17 ?cty } UNION { ?i wdt:P495 ?cty } UNION { ?i wdt:P159/wdt:P17 ?cty } }
      OPTIONAL { { ?i wdt:P576 ?d } UNION { ?i wdt:P582 ?d } UNION { ?i wdt:P31 wd:Q18534390 . BIND(1 AS ?d) } }
    } GROUP BY ?i ?w ?sl""" % root
    for a in range(3):
        try:
            rows = q(s, 600); break
        except Exception as e:
            print(root, 'retry', e, file=sys.stderr); time.sleep(20)
    else: continue
    out = [{k: v['value'].replace('http://www.wikidata.org/entity/', '') for k, v in r.items()} for r in rows]
    json.dump(out, open('raw_%s.json' % root, 'w'))
    print(root, len(out), file=sys.stderr)
