import json,collections,urllib.parse,subprocess,re,random
chk={json.loads(l)['host']:json.loads(l) for l in open('check_out.jsonl')}
c=json.load(open('cands.json')); c.sort(key=lambda r:-r['sl'])
ex=[d.split('/')[0].removeprefix('www.') for d in subprocess.check_output(['node','-e',"for (const s of require('/home/user/mabdulhadi0208-afk-cart/src/stores').STORES) console.log(s.domain)"],text=True).split()]
seen=set(ex); sel=[]; why=collections.Counter()
NOPE=re.compile(r'\b(kfc|burger|pizza|restaurant|food service|fast food|coffee|cafe|crypto|blockchain|bitcoin|bank|insurance|telecom|mobile network|internet fibre|forfait|real estate|organization|organisation|airline|hotel|casino|bet|porn|sex|cannabis|vape|tobacco|weapon|gun|oil|petrol|gas station|speedway|energy|about us|corporate|investor|our brands|group website|hungry jack|printing services|provider|prepaid|phone plans|pita pit|groupe)\b', re.I)
LEGAL=re.compile(r'[ ,]+(GmbH( & Co\.? KG)?|AG|S\.?A\.?|S\.p\.A\.|SpA|Inc\.?|Ltd\.?|Limited|Group|Corporation|Corp\.?|Company|Co\.|plc|PLC|LLC|Holdings?|Industries|B\.V\.|N\.V\.|AB|ASA|A/S|Oyj|K\.K\.|Co\., Ltd\.|SE|SAS|SRL|S\.r\.l\.|Pty Ltd)$')
def norm(s): return re.sub(r'[^a-z0-9]','',s.lower())
for r in c:
    k=chk.get(r['host'])
    if not k: continue
    if not k['ok']: why['dead']+=1; continue
    fh=(urllib.parse.urlparse(k.get('final','')).hostname or '').lower().removeprefix('www.')
    if fh and fh!=r['host'] and not fh.endswith('.'+r['host']) and not r['host'].endswith('.'+fh) and fh.split('.')[0]!=r['host'].split('.')[0]: why['redirect']+=1; continue
    if fh in seen and fh!=r['host']: why['dupe']+=1; continue
    cart=k.get('cart',0); sh=bool(k.get('shopify'))
    if not (sh or cart>=2 or (r['strong'] and (cart>=1 or k.get('wall')))): why['nocart']+=1; continue
    if NOPE.search(r['host']+' '+r['name']+' '+k.get('title','')): why['nope']+=1; continue
    name=r['name']
    for _ in range(2): name=LEGAL.sub('',name).strip()
    lab=norm(r['host'].split('.')[0]); nn=norm(name); toks=[norm(t) for t in re.split(r'[\s\-&.]+',name) if len(norm(t))>=3]
    if not (lab[:4] in nn or nn[:4] in lab or any(t[:4] in lab for t in toks) or (len(nn)<4 and lab.startswith(nn))): why['namemismatch']+=1; continue
    r['name']=name; r['sh']=sh; seen.add(r['host']); sel.append(r)
print(why,len(sel))
sel=sel[:1000]
print(collections.Counter(r['cat'] for r in sel), sum(r['sh'] for r in sel))
json.dump(sel,open('sel.json','w'))
json.dump([h for h in ex if chk.get(h,{}).get('shopify')],open('exsh.json','w'))
random.seed(2)
for r in random.sample(sel,50): print(r['name'],'|',r['host'],r['cat'],r['ctys'],chk[r['host']].get('cart'),chk[r['host']].get('title','')[:40])
