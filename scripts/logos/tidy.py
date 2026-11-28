#!/usr/bin/env python3
"""Tidy the store logos in src/ui/logos after fetch.py:

1. Generic icons: a picture shared by 3 or more stores of different brands is a host's default icon (an empty-shop
   placeholder and the like), not the store's logo, so those copies are dropped and the store is fetched again later.
2. Tiny marks: a logo that fills less than 70% of its square is cropped to its mark and re-centred, so it reads at
   the size Drop draws it. Logos are kept at their own size (512 px since 1.6.1); the mark is re-centred at 112/128
   of it. fetch.py already does both while it picks, so this is for logos added by hand.

Usage: python3 scripts/logos/tidy.py
"""
import os, collections
from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIR = os.path.join(ROOT, 'src', 'ui', 'logos')

def brand(dom):
    parts = dom.split('.')
    return parts[-3] if len(parts) >= 3 and parts[-2] in ('co', 'com', 'net', 'org') else parts[-2] if len(parts) >= 2 else dom

def key(path):
    im = Image.open(path).convert('RGBA').resize((16, 16))
    bg = Image.new('RGBA', im.size, (255, 255, 255, 255)); bg.alpha_composite(im)
    return bg.convert('L').point(lambda v: v // 32).tobytes()

def generic():
    groups = collections.defaultdict(list)
    for f in os.listdir(DIR):
        if f.endswith('.webp'): groups[key(os.path.join(DIR, f))].append(f[:-5])
    dropped = []
    for doms in groups.values():
        if len(doms) >= 3 and len({brand(d) for d in doms}) >= 3:
            for d in doms:
                os.unlink(os.path.join(DIR, d + '.webp')); dropped.append(d)
    return dropped

def trim():
    n = 0
    for f in os.listdir(DIR):
        if not f.endswith('.webp'): continue
        p = os.path.join(DIR, f)
        im = Image.open(p).convert('RGBA')
        flat = Image.new('RGBA', im.size, (255, 255, 255, 255)); flat.alpha_composite(im)
        diff = ImageChops.difference(flat.convert('RGB'), Image.new('RGB', im.size, (255, 255, 255))).convert('L').point(lambda v: 255 if v > 24 else 0)
        box = diff.getbbox()
        if not box: continue
        w, h = box[2] - box[0], box[3] - box[1]
        if max(w, h) >= 0.7 * im.size[0]: continue
        mark = im.crop(box)
        S = im.size[0]
        k = round(S * 112 / 128) / max(w, h)
        mark = mark.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
        c = Image.new('RGBA', (S, S), (0, 0, 0, 0)); c.paste(mark, ((S - mark.size[0]) // 2, (S - mark.size[1]) // 2), mark)
        c.save(p, 'WEBP', quality=85, method=6); n += 1
    return n

if __name__ == '__main__':
    d = generic()
    print('generic icons dropped:', len(d), ' '.join(sorted(d)))
    print('tiny marks re-centred:', trim())
