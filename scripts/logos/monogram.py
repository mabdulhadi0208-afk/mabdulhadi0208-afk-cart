#!/usr/bin/env python3
"""Give every store that still has no logo in src/ui/logos a monogram: the first letter of its name on a gradient
tile, coloured the same way Drop colours its letter tiles (hue from the domain), drawn at 512 px (no downscale) so
it is crisp on Retina screens. Run it after fetch.py and tidy.py: fetch.py leaves out every store whose best real
picture is under 96 px, and this gives it a monogram instead of a blurry upscale. `fetch.py --all` redoes every store,
monograms included.

Usage: python3 scripts/logos/monogram.py [--size N]   (needs Pillow and a bold font, Inter Display Bold by default)
"""
import os, re, sys, json, subprocess, colorsys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIR = os.path.join(ROOT, 'src', 'ui', 'logos')
FONTS = ['/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf', '/usr/share/fonts/opentype/inter/Inter-Bold.otf',
         '/System/Library/Fonts/SFNS.ttf', '/Library/Fonts/Arial Bold.ttf']

def hue(s):
    h = 0
    for c in s: h = (h * 31 + ord(c)) & 0xFFFFFFFF
    return h % 360

def hsl(h, s, l):
    r, g, b = colorsys.hls_to_rgb(h / 360, l, s)
    return (round(r * 255), round(g * 255), round(b * 255), 255)

SIZE = int(sys.argv[sys.argv.index('--size') + 1]) if '--size' in sys.argv else 512

def tile(host, name):
    S = SIZE
    h = hue(host)
    a, b = hsl(h, .74, .62), hsl((h + 36) % 360, .70, .44)
    im = Image.new('RGBA', (S, S))
    px = im.load()
    for y in range(S):
        for x in range(S):
            t = (x + y) / (2 * S - 2)
            px[x, y] = tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(4))
    gloss = Image.new('RGBA', (S, S), (0, 0, 0, 0)); gd = ImageDraw.Draw(gloss)
    for y in range(S // 2): gd.line([(0, y), (S, y)], fill=(255, 255, 255, round(70 * (1 - y / (S / 2)))))
    im.alpha_composite(gloss)
    mask = Image.new('L', (S, S), 0); ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=round(S * .24), fill=255)
    im.putalpha(mask)
    ch = (re.search(r'[A-Za-z0-9]', name) or re.search(r'[A-Za-z0-9]', host)).group(0).upper()
    font = ImageFont.truetype(next(f for f in FONTS if os.path.exists(f)), round(S * .56))
    d = ImageDraw.Draw(im)
    box = d.textbbox((0, 0), ch, font=font)
    x, y = (S - (box[2] - box[0])) / 2 - box[0], (S - (box[3] - box[1])) / 2 - box[1]
    d.text((x, y + S * .012), ch, font=font, fill=(0, 0, 0, 50))
    d.text((x, y), ch, font=font, fill=(255, 255, 255, 255))
    return im

def main():
    stores = json.loads(subprocess.check_output(['node', '-e', "process.stdout.write(JSON.stringify(require('./src/stores').STORES.map(s => [s.domain, s.name])))"], cwd=ROOT))
    made = []
    for dom, name in stores:
        host = dom.split('/')[0].lower()
        host = host[4:] if host.startswith('www.') else host
        p = os.path.join(DIR, host + '.webp')
        if os.path.exists(p): continue
        tile(host, name).save(p, 'WEBP', quality=85, method=6); made.append(host)
    print('monograms made:', len(made), ' '.join(made))

if __name__ == '__main__': main()
