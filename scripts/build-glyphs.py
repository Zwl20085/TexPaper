#!/usr/bin/env python3
"""Outlines of symbols that the TeX text fonts lack, and the font that draws typed spaces as dots.
Only maintainers run it: python3 scripts/build-glyphs.py. Needs fontTools and DejaVu Sans."""
import json, os
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.colorLib.builder import buildCOLR, buildCPAL

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
CHARS = ('„‹›‽␣①②③④⑤⑥⑦⑧⑨⑩❶❷❸❹❺❻❼❽❾❿➀➁➂➃➄➅➆➇➈➉'
  '☀☁☂☃☄☆☎☏☑☒☕☘☝☠☢☣☮☯☹☺☻♔♕♖♗♘♙♚♛♜♝♞♟♠♡♢♣♤♥♦♧♩♪♫♬♭♮♯♲♻⚀⚁⚂⚃⚄⚅⚐⚑⚒⚓⚔⚖⚗⚙⚛⚜⚠⚡'
  '✂✈✉✌✍✎✏✐✒✗✘✚✦✧✩✪✶✿❀❄❅❆❉❋❤❥➔➜➤➡⟳⟲⟵⟹⌀⌁⌂⌘⏎∿◀◁◎●◐◑◉⬆⬇⬅😀😁😂😃😉😊😍😎😐😢😭😮℧№℗℠↺↻⇄⇌⇆↗↘↙↖⇑⇓⇕⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚♂♀☐♨☼☾☽✱✲✳✴✵✷✸✹❖▪▫▬►◄◊◌◯◦☛☞☚☜✆✇✝✠❏❐❑❒❝❞❣❦❧➥➨➲➽')
font = TTFont(SRC); gs = font.getGlyphSet(); cmap = font.getBestCmap()

def contours(ch):
    pen = DecomposingRecordingPen(gs); gs[cmap[ord(ch)]].draw(pen); out = []
    for op, a in pen.value:
        if op == 'moveTo' or not out or out[-1][-1][0] == 'closePath': out.append([(op, a)])
        else: out[-1].append((op, a))
    return out
def box(cs):
    p = [q for c in cs for _, a in c for q in a if q]; xs = [x for x, _ in p]; ys = [y for _, y in p]; return min(xs), min(ys), max(xs), max(ys)
def fit(cs, to):
    a, b = box(cs), to; sx = (b[2] - b[0]) / (a[2] - a[0]); sy = (b[3] - b[1]) / (a[3] - a[1])
    return [[(op, tuple(q and ((q[0] - a[0]) * sx + b[0], (q[1] - a[1]) * sy + b[1]) for q in ar)) for op, ar in c] for c in cs]
f = lambda v: (f'{v * 100 / 2048:.1f}'.rstrip('0').rstrip('.') or '0').replace('-0', '0') if abs(v) < 1 else f'{v * 100 / 2048:.1f}'.rstrip('0').rstrip('.')
def path(cs):
    o = []
    for c in cs:
        cur = start = None
        for op, a in c:
            if op == 'moveTo': cur = start = a[0]; o.append(f'{f(cur[0])} {f(cur[1])} m')
            elif op == 'lineTo': cur = a[0]; o.append(f'{f(cur[0])} {f(cur[1])} l')
            elif op == 'qCurveTo':
                pts = list(a)
                if pts[-1] is None:  # a contour without an on-curve point
                    pts = pts[:-1]; cur = tuple((pts[-1][i] + pts[0][i]) / 2 for i in (0, 1)); o.append(f'{f(cur[0])} {f(cur[1])} m'); pts.append(cur)
                for i, q in enumerate(pts[:-1]):
                    end = pts[-1] if i == len(pts) - 2 else tuple((q[k] + pts[i + 1][k]) / 2 for k in (0, 1))
                    c1 = tuple(cur[k] + 2 / 3 * (q[k] - cur[k]) for k in (0, 1)); c2 = tuple(end[k] + 2 / 3 * (q[k] - end[k]) for k in (0, 1))
                    o.append(' '.join(f(v) for v in (*c1, *c2, *end)) + ' c'); cur = end
            elif op == 'closePath': o.append('h')
    return ' '.join(o)

out = {}
for ch in dict.fromkeys(CHARS):
    if ord(ch) not in cmap: print('missing', ch); continue
    out[f'{ord(ch):X}'] = [round(gs[cmap[ord(ch)]].width / 2048, 3), path(contours(ch))]
# 11 to 20 and 0 are put together from the circle and the digits of the others.
w = round(gs[cmap[ord('⑩')]].width / 2048, 3); ten = sorted(contours('⑩'), key=lambda c: -(box([c])[2] - box([c])[0]) * (box([c])[3] - box([c])[1]))
ring, ink = ten[:2], ten[2:]; mid = (box(ring)[0] + box(ring)[2]) / 2; one = [c for c in ink if box([c])[2] <= mid + 60]; zero = [c for c in ink if c not in one]
digit = lambda d: zero if d == 0 else sorted(contours(chr(0x2460 + d - 1)), key=lambda c: -(box([c])[2] - box([c])[0]) * (box([c])[3] - box([c])[1]))[2:]
b1, b0 = box(one), box(zero)
for n in range(11, 21):
    r = digit(n % 10); bb = box(one) if n % 10 == 1 else b0
    second = fit(r, (b0[0] + 30, b0[1], b0[0] + 30 + b1[2] - b1[0], b0[3])) if n % 10 == 1 else fit(r, b0)
    first = one if n < 20 else fit(digit(2), (b1[0] - 90, b1[1], b1[2] + 10, b1[3]))
    out[f'{0x2460 + n - 1:X}'] = [w, path(ring + first + second)]
k = box(digit(1)); out['24EA'] = [w, path(ring + fit(zero, (mid - 230, k[1], mid + 230, k[3])))]
json.dump(out, open(os.path.join(ROOT, 'src/data/glyphs.json'), 'w'), separators=(',', ':'), sort_keys=True); print(len(out), 'glyphs')

# Marks: a space is a dot, a no-break space a ring, an em space an arrow, all as wide as the characters they stand for.
def glyph(draw):
    p = TTGlyphPen(None); draw(p); return p.glyph()
def disc(p, x, y, r, rev=False):
    s = -1 if rev else 1; k = r * 0.4142
    p.moveTo((x + r, y)); 
    for a, b in (((r, -s * k), (k, -s * r)), ((-k, -s * r), (-r, -s * k)), ((-r, s * k), (-k, s * r)), ((k, s * r), (r, s * k))):
        p.lineTo((x + a[0], y + a[1])); p.lineTo((x + b[0], y + b[1]))
    p.closePath()
def poly(p, pts):
    p.moveTo(pts[0]); [p.lineTo(q) for q in pts[1:]]; p.closePath()
def arrow(p): poly(p, [(120, 300), (740, 300), (740, 400), (880, 270), (740, 140), (740, 240), (120, 240)])
def ring2(p): disc(p, 125, 520, 90); disc(p, 125, 520, 50, True)
G = {'.notdef': (500, lambda p: None), 'space': (250, lambda p: disc(p, 125, 290, 48)), 'nbsp': (250, ring2), 'emsp': (1000, arrow)}
order = list(G) + [n + '.c' for n in list(G)[1:]]
fb = FontBuilder(1000, isTTF=True); fb.setupGlyphOrder(order); fb.setupCharacterMap({0x20: 'space', 0xA0: 'nbsp', 0x2003: 'emsp'})
fb.setupGlyf({n: glyph(G[n.replace('.c', '')][1]) for n in order}); fb.setupHorizontalMetrics({n: (G[n.replace('.c', '')][0], 0) for n in order})
fb.setupHorizontalHeader(ascent=891, descent=-216); fb.setupNameTable({'familyName': 'TexPaper Marks', 'styleName': 'Regular'}); fb.setupOS2(sTypoAscender=891, sTypoDescender=-216, usWinAscent=891, usWinDescent=216); fb.setupPost()
fb.font['COLR'] = buildCOLR({n: [(n + '.c', 0)] for n in list(G)[1:]}, version=0); fb.font['CPAL'] = buildCPAL([[(0.42, 0.58, 0.80, 1.0)]]); fb.save(os.path.join(ROOT, 'src/data/marks.ttf'))
