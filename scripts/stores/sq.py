import sys, json, time, urllib.request, urllib.parse
def q(s, timeout=300, tries=5):
    data = urllib.parse.urlencode({'query': s, 'format': 'json'}).encode()
    for a in range(tries):
        try:
            req = urllib.request.Request('https://query.wikidata.org/sparql', data=data, headers={'User-Agent': 'DropStoreDirectoryBuilder/1.0 (open-source shopping app; store list research)', 'Accept': 'application/sparql-results+json'})
            with urllib.request.urlopen(req, timeout=timeout) as r: return json.load(r)['results']['bindings']
        except Exception as e:
            if a == tries - 1: raise
            print('sparql retry', e, file=sys.stderr); time.sleep(5 + 10 * a)
if __name__ == '__main__':
    for b in q(sys.stdin.read()): print('\t'.join(v['value'].replace('http://www.wikidata.org/entity/','') for v in b.values()))
