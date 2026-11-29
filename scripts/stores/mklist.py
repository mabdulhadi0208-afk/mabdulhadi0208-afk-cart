#!/usr/bin/env python3
# Merge open domain lists into one scan queue, best first, deduped by host, minus the stores Drop already has.
# usage: python3 -I mklist.py OUT.txt EXISTING_HOSTS.txt SPEC...   where SPEC is kind:path, kind one of
#   tranco (rank,domain), majestic (CSV, 3rd field), crux (origin,rank; gz ok), umbrella (rank,host), plain (one host per line), wd (cands.json)
import sys, gzip, json, re
def reg(h):
    p = h.split('.')
    return '.'.join(p[-3:]) if len(p) >= 3 and len(p[-1]) == 2 and p[-2] in ('co', 'com', 'net', 'org', 'ne', 'or', 'gr', 'ltd', 'plc', 'ac', 'gov', 'edu', 'gob', 'gv', 'go', 'nic') else '.'.join(p[-2:])
def rd(path):
    return (gzip.open(path, 'rt', encoding='utf-8', errors='ignore') if path.endswith('.gz') else open(path, encoding='utf-8', errors='ignore'))
def hosts(kind, path):
    if kind == 'wd':
        for r in json.load(open(path)): yield r['host']
        return
    for i, line in enumerate(rd(path)):
        line = line.strip()
        if not line or line.startswith('#'): continue
        f = line.split(',')
        if kind == 'majestic':
            if i == 0: continue
            yield f[2]
        elif kind == 'crux':
            if i == 0: continue
            yield re.sub(r'^https?://', '', f[0]).split(':')[0].split('/')[0]
        elif kind == 'umbrella':
            h = f[-1]
            if reg(h) == h.removeprefix('www.'): yield h
        elif kind == 'ccrev':          # Common Crawl domain ranks: reversed host in the 5th tab field
            f = line.split('\t')
            if len(f) > 4: yield '.'.join(reversed(f[4].split('.')))
        else:
            yield f[-1]
out, ex = sys.argv[1], sys.argv[2]
seen = {l.strip() for l in open(ex) if l.strip()}
seenreg = {reg(h) for h in seen}
n = 0
with open(out, 'w') as o:
    for spec in sys.argv[3:]:
        kind, path = spec.split(':', 1); k = 0
        for h in hosts(kind, path):
            h = h.strip().lower().removeprefix('www.')
            if not re.match(r'^[a-z0-9.-]+\.[a-z]{2,}$', h) or h in seen: continue
            r = reg(h)
            if r in seenreg and r != h and kind != 'crux': continue
            seen.add(h); seenreg.add(r); o.write(h + '\n'); n += 1; k += 1
        print(spec, k, file=sys.stderr)
print('total', n, file=sys.stderr)
