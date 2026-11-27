import json, sys
from sq import q
# brand-like classes: generic brand, clothing/cosmetics brands, fashion label, private label, bicycle brand
CL = 'Q431289 Q133459332 Q55315112 Q722080 Q117826820 Q2519914'.split()
rows = []
for c in CL:
    s = """SELECT ?i ?w ?sl (GROUP_CONCAT(DISTINCT ?c; separator=",") AS ?cs) (GROUP_CONCAT(DISTINCT ?ind; separator=",") AS ?inds)
      (GROUP_CONCAT(DISTINCT ?cty; separator=",") AS ?ctys) (SAMPLE(?d) AS ?dead) WHERE {
      ?i wdt:P31 wd:%s . ?i wdt:P856 ?w . ?i wikibase:sitelinks ?sl .
      OPTIONAL { ?i wdt:P31 ?c } OPTIONAL { ?i wdt:P452 ?ind }
      OPTIONAL { { ?i wdt:P17 ?cty } UNION { ?i wdt:P495 ?cty } UNION { ?i wdt:P159/wdt:P17 ?cty } }
      OPTIONAL { { ?i wdt:P576 ?d } UNION { ?i wdt:P582 ?d } }
    } GROUP BY ?i ?w ?sl""" % c
    r = q(s, 600)
    rows += [{k: v['value'].replace('http://www.wikidata.org/entity/', '') for k, v in b.items()} for b in r]
    print(c, len(rows), file=sys.stderr)
json.dump(rows, open('raw_brand.json', 'w'))
