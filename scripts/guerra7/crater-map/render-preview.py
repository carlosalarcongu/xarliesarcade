#!/usr/bin/env python3
"""Vista previa en PNG de alta resolución del mapa «El Cráter».

    python3 scripts/guerra7/crater-map/render-preview.py [--scale 2]

Lee docs/guerra7/mapa-crater/preview-data.json (lo escribe generate.js) y
genera docs/guerra7/mapa-crater/crater-map-preview.png con leyenda. Solo
necesita Pillow; dibuja a 4× y reduce para suavizar los bordes.
"""

import argparse
import json
import math
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
DOCS = os.path.join(ROOT, 'docs/guerra7/mapa-crater')
FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'
FONT_ITALIC = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf'
FONT_REGULAR = '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf'


def hex_rgb(value, alpha=255):
    value = value.lstrip('#')
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16), alpha)


def font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--scale', type=float, default=2.0)
    parser.add_argument('--out', default=os.path.join(DOCS, 'crater-map-preview.png'))
    args = parser.parse_args()

    with open(os.path.join(DOCS, 'preview-data.json'), encoding='utf-8') as handle:
        data = json.load(handle)

    ss = 2  # supermuestreo
    k = args.scale * ss
    size = data['size']
    legend_w = 560
    width = int((size + legend_w) * k)
    height = int(size * k)

    def P(points):
        return [(x * k, y * k) for x, y in points]

    img = Image.new('RGBA', (width, height), hex_rgb('#0b1314'))

    # Mar con degradado radial.
    sea = Image.new('RGBA', (int(size * k), height))
    sd = ImageDraw.Draw(sea)
    cx = cy = size / 2 * k
    steps = 40
    for i in range(steps, 0, -1):
        t = i / steps
        r = t * size * 0.75 * k
        c0, c1 = hex_rgb('#1b2d31'), hex_rgb('#080f10')
        col = tuple(int(c0[j] + (c1[j] - c0[j]) * t) for j in range(3)) + (255,)
        sd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)
    img.alpha_composite(sea)

    def layer():
        return Image.new('RGBA', (width, height), (0, 0, 0, 0))

    # Ondas concéntricas de costa.
    coast = P(data['coast'])
    for w, a in [(92, 15), (62, 23), (36, 33), (16, 51)]:
        lay = layer()
        ImageDraw.Draw(lay).line(coast + [coast[0]], fill=hex_rgb('#3f6a6c', a), width=int(w * k), joint='curve')
        img.alpha_composite(lay)

    lay = layer()
    d = ImageDraw.Draw(lay)
    for x, y, s in data['waves']:
        pts = []
        for i in range(21):
            u = i / 20
            pts.append(((x - 14 * s + 28 * s * u) * k, (y - 4 * s * math.sin(u * 2 * math.pi)) * k))
        d.line(pts, fill=hex_rgb('#5c8a87', 82), width=int(1.6 * k))
    img.alpha_composite(lay)

    # Sombra y tierra.
    shadow = layer()
    ImageDraw.Draw(shadow).polygon([(x + 7 * k, y + 10 * k) for x, y in coast], fill=(0, 0, 0, 140))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(9 * k)))
    lay = layer()
    ImageDraw.Draw(lay).polygon(coast, fill=hex_rgb('#30281f'), outline=hex_rgb('#120f0b'))
    img.alpha_composite(lay)

    # Cráter.
    lay = layer()
    d = ImageDraw.Draw(lay)
    d.polygon(P(data['crater']), fill=hex_rgb('#2a1c15'))
    for i, ring in enumerate(data['craterRings']):
        pr = P(ring)
        d.polygon(pr, fill=hex_rgb(['#22160f', '#1b110c', '#150d09'][i]))
        d.line(pr + [pr[0]], fill=hex_rgb('#090504', 215), width=int((6 - i) * k))
        d.line([(x - 1.6 * k, y - 1.8 * k) for x, y in pr] + [(pr[0][0] - 1.6 * k, pr[0][1] - 1.8 * k)],
               fill=hex_rgb('#6b5140', 150), width=max(1, int((2.2 - 0.4 * i) * k)))
    for x, y, r, tone in data['scoria']:
        d.ellipse([(x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k], fill=hex_rgb('#46332a' if tone else '#2b1d16'))
    img.alpha_composite(lay)

    glow = layer()
    d = ImageDraw.Draw(glow)
    for crack in data['cracks']:
        d.line(P(crack), fill=hex_rgb('#c94a17', 200), width=int(2.6 * k), joint='curve')
    d.polygon(P(data['lava']), fill=hex_rgb('#e8641e', 220))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(5 * k)))
    img.alpha_composite(glow)
    lay = layer()
    d = ImageDraw.Draw(lay)
    lava = data['lava']
    lcx = sum(p[0] for p in lava) / len(lava)
    lcy = sum(p[1] for p in lava) / len(lava)
    for t, col in [(0.7, '#f08a32'), (0.4, '#ffbf5e')]:
        d.polygon([((lcx + (x - lcx) * t) * k, (lcy + (y - lcy) * t) * k) for x, y in lava], fill=hex_rgb(col, 200))
    for crack in data['cracks']:
        d.line(P(crack), fill=hex_rgb('#ffb067', 120), width=max(1, int(0.8 * k)))
    img.alpha_composite(lay)

    # Provincias (relleno al 86 %).
    lay = layer()
    d = ImageDraw.Draw(lay)
    for prov in data['provinces']:
        d.polygon(P(prov['polygon']), fill=hex_rgb(prov['color'], 220))
    img.alpha_composite(lay)

    # Rayado de los países neutrales.
    hatch = layer()
    hd = ImageDraw.Draw(hatch)
    spacing = 14 * k
    for off in range(int(-height), int(width), int(spacing)):
        hd.line([(off, 0), (off + height, height)], fill=hex_rgb('#e8d5a6', 56), width=max(1, int(2.2 * k)))
    mask = Image.new('L', (width, height), 0)
    md = ImageDraw.Draw(mask)
    for prov in data['provinces']:
        if prov['neutral']:
            md.polygon(P(prov['polygon']), fill=255)
    img.paste(hatch, (0, 0), Image.composite(hatch, Image.new('RGBA', (width, height)), mask).split()[3])

    # Relieve.
    lay = layer()
    d = ImageDraw.Draw(lay)
    for x, y, kind, s in data['relief']:
        if kind == 'hill':
            arc = [((x - 10 * s + 20 * s * u / 10) * k, (y + 3 * s - 12 * s * math.sin(math.pi * u / 10)) * k) for u in range(11)]
            d.line(arc, fill=hex_rgb('#f1e0b6', 88), width=int(1.6 * k))
        else:
            top = 11 if kind == 'peak' else 8
            d.polygon([(x * k, (y - top * s) * k), ((x + 12 * s) * k, (y + 6 * s) * k), ((x + 2 * s) * k, (y + 6 * s) * k)], fill=(0, 0, 0, 52))
            d.line([((x - 12 * s) * k, (y + 6 * s) * k), (x * k, (y - top * s) * k), ((x + 12 * s) * k, (y + 6 * s) * k)],
                   fill=hex_rgb('#f1e0b6', 88), width=int(1.6 * k), joint='curve')
            if kind == 'cone':
                d.line([((x - 3 * s) * k, (y - 8 * s) * k), ((x + 3 * s) * k, (y - 8 * s) * k)], fill=hex_rgb('#ff8a3c', 115), width=int(1.6 * k))
    img.alpha_composite(lay)

    # Fronteras.
    lay = layer()
    d = ImageDraw.Draw(lay)
    for prov in data['provinces']:
        pts = P(prov['polygon'])
        d.line(pts + [pts[0]], fill=hex_rgb(data['borderColor']), width=int(2.4 * k), joint='curve')
    crater = P(data['crater'])
    d.line(crater + [crater[0]], fill=(0, 0, 0, 115), width=int(15 * k), joint='curve')
    d.line(crater + [crater[0]], fill=hex_rgb('#6f5543'), width=int(8 * k), joint='curve')
    d.line([(x - 1.2 * k, y - 1.6 * k) for x, y in crater] + [(crater[0][0] - 1.2 * k, crater[0][1] - 1.6 * k)],
           fill=hex_rgb('#b9936b', 190), width=int(2.2 * k))
    img.alpha_composite(lay)

    # Textos: mares, rosa de los vientos y título.
    lay = layer()
    d = ImageDraw.Draw(lay)
    f_sea = font(FONT_ITALIC, int(25 * k))
    for sea_label in data['seaLabels']:
        d.text((sea_label['x'] * k, sea_label['y'] * k), sea_label['name'], font=f_sea, fill=hex_rgb('#8fb1ad', 128), anchor='mm')
    comp = data['compass']
    for i in range(8):
        a = -math.pi / 2 + i * math.pi / 4
        length = comp['r'] if i % 2 == 0 else comp['r'] * 0.55
        tip = ((comp['x'] + length * math.cos(a)) * k, (comp['y'] + length * math.sin(a)) * k)
        left = ((comp['x'] + comp['r'] * 0.16 * math.cos(a - math.pi / 4)) * k, (comp['y'] + comp['r'] * 0.16 * math.sin(a - math.pi / 4)) * k)
        right = ((comp['x'] + comp['r'] * 0.16 * math.cos(a + math.pi / 4)) * k, (comp['y'] + comp['r'] * 0.16 * math.sin(a + math.pi / 4)) * k)
        center = (comp['x'] * k, comp['y'] * k)
        d.polygon([center, left, tip], fill=hex_rgb('#c8b48a', 140))
        d.polygon([center, right, tip], fill=hex_rgb('#5c4f3a', 180))
    d.text((comp['x'] * k, (comp['y'] - comp['r'] - 8) * k), 'N', font=font(FONT_BOLD, int(16 * k)), fill=hex_rgb('#c8b48a', 180), anchor='ms')
    d.text((size / 2 * k, (size - 34) * k), 'ELDORIA · EL CRÁTER', font=font(FONT_REGULAR, int(20 * k)), fill=hex_rgb('#c8b48a', 140), anchor='ms')
    img.alpha_composite(lay)

    # Etiquetas y capitales.
    lay = layer()
    d = ImageDraw.Draw(lay)
    f_label = font(FONT_BOLD, int(16 * k))
    f_neutral = font(FONT_ITALIC, int(16 * k))
    for prov in data['provinces']:
        x, y = prov['label']
        d.text((x * k, y * k), prov['name'], font=f_neutral if prov['neutral'] else f_label,
               fill=hex_rgb('#e4dcc8' if prov['neutral'] else '#fff3d4'), anchor='mm',
               stroke_width=int(2.2 * k), stroke_fill=(12, 10, 8, 235))
        if prov['capital']:
            mx, my = x * k, (y - 26) * k
            r = 17 * k
            d.ellipse([mx - r, my - r, mx + r, my + r], fill=(16, 13, 10, 235), outline=hex_rgb('#f0d7a1'), width=int(2.5 * k))
            u = k
            castle = [(-10, 9), (-10, -4), (-12, -4), (-12, -10), (-8, -10), (-8, -7), (-5, -7), (-5, -10), (-3, -10),
                      (-3, -13), (0, -13), (0, -10), (3, -10), (3, -13), (3, -10), (5, -10), (5, -7), (8, -7), (8, -10),
                      (12, -10), (12, -4), (10, -4), (10, 9), (3, 9), (3, 3), (0, 1), (-3, 3), (-3, 9)]
            d.polygon([(mx + px * u, my + py * u) for px, py in castle], fill=hex_rgb('#f5dfac'))
    img.alpha_composite(lay)

    # Leyenda.
    lay = layer()
    d = ImageDraw.Draw(lay)
    x0 = size * k + 24 * k
    d.rectangle([size * k, 0, width, height], fill=hex_rgb('#14110e'))
    d.text((x0, 50 * k), 'ELDORIA · EL CRÁTER', font=font(FONT_BOLD, int(28 * k)), fill=hex_rgb('#f0d7a1'))
    d.text((x0, 92 * k), '40 provincias · 12 países · 6 jugadores', font=font(FONT_REGULAR, int(17 * k)), fill=hex_rgb('#cbbf9f'))
    y = 150
    f_head = font(FONT_BOLD, int(18 * k))
    f_row = font(FONT_REGULAR, int(17 * k))
    for kind, heading in [('player', 'Países elegibles (8 × 4)'), ('neutral', 'Países neutrales (4 × 2)')]:
        d.text((x0, y * k), heading, font=f_head, fill=hex_rgb('#f0e5d0'))
        y += 38
        for item in [c for c in data['legend'] if c['type'] == kind]:
            d.rounded_rectangle([x0, (y - 2) * k, x0 + 46 * k, (y + 24) * k], radius=4 * k,
                                fill=hex_rgb(item['color']), outline=hex_rgb(data['borderColor']), width=int(2 * k))
            d.text((x0 + 60 * k, y * k), f"{item['name']}  {item['color'].upper()}", font=f_row, fill=hex_rgb('#f0e5d0'))
            d.text((x0 + 60 * k, (y + 22) * k), f"Capital: {item['capital']}", font=font(FONT_ITALIC, int(14 * k)), fill=hex_rgb('#b5a98b'))
            y += 56
        y += 16
    d.text((x0, (y + 10) * k), '♜ Capital (una por país)', font=font('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', int(17 * k)), fill=hex_rgb('#f5dfac'))
    d.text((x0, (y + 40) * k), 'Rayado: territorio neutral', font=f_row, fill=hex_rgb('#cbbf9f'))
    d.text((x0, (y + 70) * k), 'El cráter no es provincia ni se atraviesa', font=f_row, fill=hex_rgb('#cbbf9f'))
    img.alpha_composite(lay)

    out = img.resize((int(width / ss), int(height / ss)), Image.LANCZOS).convert('RGB')
    out.save(args.out, optimize=True)
    print(f'✔ {os.path.relpath(args.out, ROOT)} ({out.width}×{out.height})')


if __name__ == '__main__':
    main()
