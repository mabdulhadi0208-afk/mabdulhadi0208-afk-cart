import json, sys
from sq import q
IND = 'Q126793 Q484847 Q11828862 Q12752882 Q12684 Q1601153 Q161439 Q57262277 Q41767 Q5915560 Q11990434 Q57264543 Q73768396 Q17018236 Q998426 Q15825471 Q1295201 Q331814 Q425779 Q212930 Q56604188 Q3246832 Q645858 Q56573357 Q85792903 Q3231404 Q97616144 Q111944788 Q136954271 Q59095968 Q1260046 Q216107 Q180846 Q4382945 Q3390477 Q29584705 Q29585561 Q269415'.split()
rows = []
for i in range(0, len(IND), 6):
    s = """SELECT ?i ?w ?sl (GROUP_CONCAT(DISTINCT ?c; separator=",") AS ?cs) (GROUP_CONCAT(DISTINCT ?ind; separator=",") AS ?inds)
      (GROUP_CONCAT(DISTINCT ?cty; separator=",") AS ?ctys) (SAMPLE(?d) AS ?dead) WHERE {
      VALUES ?x { %s } ?i wdt:P452 ?x . ?i wdt:P856 ?w . ?i wikibase:sitelinks ?sl .
      OPTIONAL { ?i wdt:P31 ?c } OPTIONAL { ?i wdt:P452 ?ind }
      OPTIONAL { { ?i wdt:P17 ?cty } UNION { ?i wdt:P495 ?cty } UNION { ?i wdt:P159/wdt:P17 ?cty } }
      OPTIONAL { { ?i wdt:P576 ?d } UNION { ?i wdt:P582 ?d } }
    } GROUP BY ?i ?w ?sl""" % ' '.join('wd:' + x for x in IND[i:i+6])
    r = q(s, 600)
    rows += [{k: v['value'].replace('http://www.wikidata.org/entity/', '') for k, v in b.items()} for b in r]
    print(i, len(rows), file=sys.stderr)
json.dump(rows, open('raw_ind.json', 'w'))
