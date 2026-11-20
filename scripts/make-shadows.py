#!/usr/bin/env python3
"""
Lumen – weiche Schatten als fertige Bilder (9-Slice) statt CSS box-shadow mit großem Weichzeichner.

Warum: Kommt Lumen aus einer App zurück, hat webOS die Grafik freigegeben und alles muss neu
gezeichnet werden. Die großen weichen Schatten (Glas-Dock 70 px, Vorschaukarte 58 px …) kosteten
dabei mehr als die Hälfte der Zeichenzeit. Als Bild ist es nur noch ein paar Kopiervorgänge.

Erzeugt lumen/img/shadow-*.png und gibt die passenden CSS-Werte aus. Die Bilder bilden die
CSS-Schatten nach der Spezifikation nach (Gauß mit σ = Weichzeichner/2, außen nur außerhalb der
Fläche, innen nur innerhalb; erster Schatten liegt oben).

    python3 scripts/make-shadows.py
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'lumen', 'img')
SS = 4  # Kantenglättung der Formen


def rrect_mask(w, h, x0, y0, x1, y1, r):
    """Abgerundetes Rechteck als Deckung 0..1 (geglättet), Koordinaten in Pixeln."""
    im = Image.new('L', (w * SS, h * SS), 0)
    if x1 > x0 and y1 > y0:
        rr = max(0.0, min(r, (x1 - x0) / 2, (y1 - y0) / 2))
        ImageDraw.Draw(im).rounded_rectangle(
            [x0 * SS, y0 * SS, x1 * SS - 1, y1 * SS - 1], radius=rr * SS, fill=255)
    im = im.resize((w, h), Image.BOX)
    return np.asarray(im, dtype=np.float64) / 255.0


def blur(a, sigma):
    if sigma <= 0:
        return a
    rad = int(math.ceil(sigma * 3))
    x = np.arange(-rad, rad + 1)
    k = np.exp(-(x * x) / (2 * sigma * sigma))
    k /= k.sum()
    a = np.apply_along_axis(lambda m: np.convolve(m, k, mode='same'), 1, a)
    a = np.apply_along_axis(lambda m: np.convolve(m, k, mode='same'), 0, a)
    return a


def make(name, bw, bh, r, shadows):
    """shadows: Liste wie in CSS (erster oben): (inset, ox, oy, blur, spread, (r,g,b,a))"""
    # Ränder je Seite (außen), getrennt, damit das Bild nicht unnötig groß wird
    L = T = R = B = 0
    for inset, ox, oy, bl, sp, col in shadows:
        if inset:
            continue
        e = 1.5 * bl + max(sp, 0) + 2
        L = max(L, int(math.ceil(e - ox)))
        R = max(R, int(math.ceil(e + ox)))
        T = max(T, int(math.ceil(e - oy)))
        B = max(B, int(math.ceil(e + oy)))
    W, H = bw + L + R, bh + T + B
    box = rrect_mask(W, H, L, T, L + bw, T + bh, r)
    rgb = np.zeros((H, W, 3))
    alpha = np.zeros((H, W))
    for inset, ox, oy, bl, sp, col in reversed(shadows):      # unterster zuerst
        cr, cg, cb, ca = col
        if inset:
            hole = rrect_mask(W, H, L + ox + sp, T + oy + sp, L + bw + ox - sp, T + bh + oy - sp, max(0, r - sp))
            a = blur(1.0 - hole, bl / 2.0) * box * ca
        else:
            s = rrect_mask(W, H, L + ox - sp, T + oy - sp, L + bw + ox + sp, T + bh + oy + sp, max(0, r + sp))
            a = blur(s, bl / 2.0) * (1.0 - box) * ca
        a = np.clip(a, 0, 1)
        # „über“ zusammensetzen (vormultipliziert)
        for i, c in enumerate((cr, cg, cb)):
            rgb[..., i] = c / 255.0 * a + rgb[..., i] * (1 - a)
        alpha = a + alpha * (1 - a)
    out = np.zeros((H, W, 4), dtype=np.uint8)
    safe = np.where(alpha > 1e-6, alpha, 1)
    out[..., :3] = np.clip(rgb / safe[..., None] * 255 + 0.5, 0, 255).astype(np.uint8)
    out[..., 3] = np.clip(alpha * 255 + 0.5, 0, 255).astype(np.uint8)
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, 'shadow-%s.png' % name)
    Image.fromarray(out, 'RGBA').save(path, optimize=True)
    # Schnitte: in der Mitte der Fläche, 2 px dehnbar
    sl = L + bw // 2 - 1
    sr = R + bw - bw // 2 - 1
    st = T + bh // 2 - 1
    sb = B + bh - bh // 2 - 1
    print('%-6s %dx%d (%d KB)  außen T%d R%d B%d L%d  slice %d %d %d %d' %
          (name, W, H, os.path.getsize(path) // 1024, T, R, B, L, st, sr, sb, sl))
    return dict(T=T, R=R, B=B, L=L, st=st, sr=sr, sb=sb, sl=sl)


BLACK = lambda a: (0, 0, 0, a)
WHITE = lambda a: (255, 255, 255, a)

if __name__ == '__main__':
    GLASS = [
        (False, 0, 30, 70, 0, BLACK(0.36)),               # 0 30px 70px rgba(0,0,0,.36)
        (True, 0, -18, 30, -18, WHITE(0.10)),             # inset 0 -18px 30px -18px rgba(255,255,255,.10)
    ]
    make('dock', 400, 262, 50, GLASS)
    make('pill', 300, 62, 31, GLASS)
    make('card', 400, 384, 40, [
        (False, 6, 5, 0, -1, (132, 144, 196, 0.50)),      # Kante = Dicke der Platte
        (False, 7, 7, 0, 0, (6, 8, 16, 0.32)),
        (False, 24, 36, 58, 0, BLACK(0.44)),
        (False, 0, 8, 22, 0, BLACK(0.22)),
    ])
    make('chip', 200, 86, 43, [(False, 0, 14, 30, 0, BLACK(0.30))])
    make('tile', 200, 182, 36, [(False, 0, 12, 24, 0, BLACK(0.42))])
    sys.exit(0)
