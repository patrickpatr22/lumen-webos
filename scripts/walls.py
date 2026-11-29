#!/usr/bin/env python3
"""Eingebaute Hintergründe für Lumen (lumen/img/walls/*.jpg), 1920 × 1080.

Alles prozedural, keine fremden Fotos: eine Höhenkarte aus spektral erzeugtem Rauschen
(kachelbar, scharfe Grate), gerendert wie ein Flug darüber (Voxel-Space: pro Bildspalte von
vorn nach hinten, was höher ragt, verdeckt das Dahinter). Licht von der Seite, Schnee nach Höhe
und Steilheit, Dunst nach Entfernung und in den Tälern, dazu Himmel und feines Korn.

    python3 scripts/walls.py lumen/img/walls            # alle
    python3 scripts/walls.py /tmp/w gipfel --preview    # einer, halbe Auflösung zum Abstimmen

Braucht numpy und Pillow.
"""
import sys, os
import numpy as np
from PIL import Image, ImageFilter

W, H = 1920, 1080


def band_noise(n, f0, rng, width=0.55):
    """Kachelbares Rauschen mit Frequenzen um f0 (Zyklen pro Kartenbreite), Werte etwa −1 … 1."""
    white = rng.standard_normal((n, n)).astype(np.float32)
    F = np.fft.rfft2(white)
    fy = np.fft.fftfreq(n)[:, None] * n
    fx = np.fft.rfftfreq(n)[None, :] * n
    f = np.sqrt(fx * fx + fy * fy) + 1e-6
    ring = np.exp(-(np.log(f / f0) ** 2) / (2 * width * width))
    out = np.fft.irfft2(F * ring, s=(n, n)).astype(np.float32)
    return out / (np.abs(out).max() + 1e-6)


def heightmap(n, rng, f0=3.0, octaves=8, ridged=True, sharp=1.7, warp=0.0, gain=0.52, rw=1.6):
    h = np.zeros((n, n), np.float32)
    amp, tot, f = 1.0, 0.0, f0
    weight = np.ones((n, n), np.float32)
    for _ in range(octaves):
        b = band_noise(n, f, rng)
        if ridged:
            r = (1.0 - np.abs(b)) ** 2
            r *= weight
            weight = np.clip(r * rw, 0.0, 1.0)
            h += amp * r
        else:
            h += amp * (b * 0.5 + 0.5)
        tot += amp
        amp *= gain
        f *= 2.05
    h /= tot
    h = (h - h.min()) / (h.max() - h.min() + 1e-6)
    if warp:
        # leichtes Verbiegen der Koordinaten: weniger „Rauschen“, mehr Gebirge
        wx = band_noise(n, 2.0, rng) * warp
        wy = band_noise(n, 2.0, rng) * warp
        yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
        h = sample(h, xx + wx, yy + wy)
    return h ** sharp


def sample(a, x, y):
    """Bilinear mit Umbruch an den Rändern (die Karte ist kachelbar)."""
    n0, n1 = a.shape
    x0 = np.floor(x).astype(np.int64)
    y0 = np.floor(y).astype(np.int64)
    fx = (x - x0).astype(np.float32)
    fy = (y - y0).astype(np.float32)
    x0 %= n1
    y0 %= n0
    x1 = (x0 + 1) % n1
    y1 = (y0 + 1) % n0
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x1] * fx * (1 - fy) +
            a[y1, x0] * (1 - fx) * fy + a[y1, x1] * fx * fy)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def blur_tile(a, sigma):
    """Gauß-Weichzeichnen über FFT (kachelbar wie die Karte)."""
    n0, n1 = a.shape
    fy = np.fft.fftfreq(n0)[:, None]
    fx = np.fft.rfftfreq(n1)[None, :]
    g = np.exp(-2 * (np.pi * sigma) ** 2 * (fx * fx + fy * fy))
    return np.fft.irfft2(np.fft.rfft2(a) * g, s=a.shape).astype(np.float32)


def sample3(a, x, y):
    return np.stack([sample(a[..., i], x, y) for i in range(a.shape[-1])], axis=-1)


def render(spec, w, h, seed):
    rng = np.random.default_rng(seed)
    n = spec.get('map', 2048)
    hm = heightmap(n, rng, f0=spec.get('f0', 3.0), octaves=spec.get('oct', 8), ridged=spec.get('ridged', True),
                   sharp=spec.get('sharp', 1.7), warp=spec.get('warp', 0.0), gain=spec.get('gain', 0.52), rw=spec.get('rw', 1.6))
    hscale = spec['hscale']
    detail = band_noise(n, spec.get('detf', 26.0), rng) * 0.5 + 0.5   # Fleckigkeit für Schnee und Fels

    # Farbe pro Kartenpunkt vorab: Licht aus geglätteten Normalen (keine kantigen Facetten), Fels, Schnee
    hs = blur_tile(hm, spec.get('nblur', 1.4))
    gy, gx = np.gradient(hs * hscale)
    nl = np.sqrt(gx * gx + gy * gy + 1.0)
    L = np.array(spec['light'], np.float32)
    L /= np.linalg.norm(L)
    lam = np.clip((-gx * L[0] - gy * L[1] + L[2]) / nl, 0.0, 1.0)
    steep = 1.0 - 1.0 / nl
    rock = np.array(spec['rock'], np.float32)
    rock2 = np.array(spec.get('rock2', spec['rock']), np.float32)
    shade = np.array(spec['shadow'], np.float32)
    snow = np.array(spec['snow'], np.float32)
    base = mix(rock2, rock, smooth(0.1, 0.6, hm)[..., None])
    sn = smooth(spec['snowline'] - 0.06, spec['snowline'] + 0.06, hm + (detail - 0.5) * 0.16)
    sn *= 1.0 - smooth(0.55, 0.85, steep)
    tex = mix(base, snow, sn[..., None])
    amb = spec.get('amb', 0.35)
    tex = mix(shade, tex, np.clip(amb + (1 - amb) * lam, 0, 1)[..., None]).astype(np.float32)
    # feine Felsstruktur: Rinnen etwas dunkler, Kanten etwas heller (nur wo kein Schnee liegt)
    grain = band_noise(n, spec.get('grainf', 170.0), rng)
    tex *= (1.0 + grain * spec.get('grain', 0.10) * (1.0 - 0.7 * sn))[..., None]
    del hs, gx, gy, nl, lam, steep, base, sn, grain

    cam_x, cam_y, cam_h = spec['cam']
    horizon = spec['horizon'] * h
    focal = spec['focal'] * w
    fov = spec.get('fov', 0.62)
    # Tiefenschritte gleichmäßig auf dem Bildschirm: nah fein (sonst Treppenstufen), fern grob
    C = cam_h * focal
    zs = [spec.get('znear', 6.0)]
    while zs[-1] < spec['zfar']:
        z = zs[-1]
        zs.append(z + max(1.6 * z * z / C, 0.02))
    zs = np.array(zs, np.float32)
    K = len(zs)
    haze = np.array(spec['haze'], np.float32)
    mist = np.array(spec.get('mist', spec['haze']), np.float32)
    fog = np.clip((1.0 - np.exp(-zs / spec['fogdist'])) * spec.get('fogmax', 1.0), 0, 1)[:, None]
    mistz = (1.0 - np.exp(-zs / spec.get('mistdist', 400.0)))[:, None]
    cols = np.linspace(-1, 1, w, dtype=np.float32)
    img = np.empty((h, w, 3), np.float32)
    sky = sky_gradient(spec, w, h)
    rows = np.arange(h, dtype=np.float32) + 0.5
    CH = 160
    for c0 in range(0, w, CH):
        cc = cols[c0:c0 + CH][None, :]
        Z = zs[:, None]
        PX = cam_x + cc * Z * np.tan(fov)
        PY = np.broadcast_to(cam_y + Z, PX.shape)
        hh = sample(hm, PX, PY)
        ys = horizon + (cam_h - hh * hscale) * focal / Z
        c = sample3(tex, PX, PY)
        vm = smooth(spec.get('misttop', 0.3), spec.get('mistlow', 0.05), hh) * spec.get('miststr', 0.0) * mistz
        c = mix(c, mist, np.clip(vm, 0, 1)[..., None])
        c = mix(c, haze, np.broadcast_to(fog, hh.shape)[..., None])
        # Sichtbarkeit: pro Spalte deckt die nächste Tiefe, deren laufendes Minimum die Zeile erreicht
        m = np.minimum.accumulate(ys, axis=0)
        for j in range(cc.shape[1]):
            k = np.searchsorted(-m[:, j], -rows, side='left')
            hit = k < K
            img[:, c0 + j] = sky[:, c0 + j]
            img[hit, c0 + j] = c[k[hit], j]
    return img


def sky_gradient(spec, w, h):
    y = (np.arange(h, dtype=np.float32) / h)[:, None]
    x = (np.arange(w, dtype=np.float32) / w)[None, :]
    stops = spec['sky']
    out = np.zeros((h, w, 3), np.float32)
    ys = [s[0] for s in stops]
    for ch in range(3):
        out[..., ch] = np.interp(y[:, 0], ys, [s[1][ch] for s in stops])[:, None]
    if 'sun' in spec:
        sx, sy, r, col, power = spec['sun']
        d = np.sqrt(((x - sx) * w / h) ** 2 + (y - sy) ** 2)
        glow = np.exp(-d / r)[..., None] * np.array(col, np.float32)[None, None, :] * power
        out = out + glow
        disc = smooth(0.012, 0.009, d)[..., None]
        out = mix(out, np.array([255, 250, 235], np.float32), disc * 0.95)
    return out


def stars(img, rng, density, top, bottom):
    h, w, _ = img.shape
    n = int(w * h * density)
    xs = rng.integers(0, w, n)
    ys = rng.integers(int(top * h), int(bottom * h), n)
    b = rng.random(n) ** 3 * 220
    for x, y, v in zip(xs, ys, b):
        img[y, x] = np.maximum(img[y, x], [v, v, v * 1.05])
    return img


def finish(img, spec, rng, out_w, out_h):
    if 'stars' in spec:
        img = stars(img, rng, *spec['stars'])
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    im = im.resize((out_w, out_h), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32)
    # Vignette und Korn: wirkt fotografischer und verhindert Streifen in Verläufen
    yy, xx = np.mgrid[0:out_h, 0:out_w].astype(np.float32)
    d = np.sqrt(((xx / out_w - 0.5) * 1.2) ** 2 + ((yy / out_h - 0.5)) ** 2)
    a *= (1.0 - spec.get('vignette', 0.18) * smooth(0.35, 0.85, d))[..., None]
    a += rng.normal(0, 2.2, a.shape).astype(np.float32)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


SPECS = {
    # blaue Bergketten aus der Luft, Dunst in den Tälern (wie ein Morgenflug über die Alpen)
    'gipfel': dict(
        seed=11, map=2048, f0=1.5, oct=9, sharp=1.15, warp=50.0, gain=0.48, rw=1.2, hscale=540.0, nblur=1.2, grain=0.13,
        cam=(700.0, 120.0, 900.0), horizon=0.20, focal=0.60, fov=0.62, znear=70.0, zfar=2900.0, zstep=0.0018,
        light=(-0.8, -0.25, 0.5), amb=0.2, detf=30.0,
        rock=(40, 88, 172), rock2=(18, 50, 128), shadow=(10, 30, 92), snow=(236, 244, 253),
        snowline=0.64, haze=(170, 204, 244), mist=(206, 226, 250), fogdist=2300.0, fogmax=0.88,
        misttop=0.40, mistlow=0.12, miststr=0.72, mistdist=420.0,
        sky=[(0.0, (92, 146, 214)), (0.12, (150, 190, 236)), (0.24, (192, 218, 248))], vignette=0.16),
    # Hügel im Gegenlicht der Abendsonne
    'abend': dict(
        seed=23, map=2048, f0=1.6, oct=7, sharp=1.25, warp=40.0, hscale=420.0, ridged=False,
        cam=(1000.0, 300.0, 300.0), horizon=0.56, focal=0.7, fov=0.62, znear=18.0, zfar=2900.0, zstep=0.0020,
        light=(0.2, 0.9, 0.25), amb=0.55,
        rock=(92, 62, 58), rock2=(36, 26, 30), shadow=(26, 18, 24), snow=(92, 62, 58), snowline=9.0,
        haze=(255, 196, 120), mist=(255, 180, 110), fogdist=1050.0, fogmax=0.97,
        misttop=0.28, mistlow=0.02, miststr=0.55, mistdist=380.0,
        sky=[(0.0, (54, 104, 190)), (0.22, (120, 150, 200)), (0.42, (250, 200, 120)), (0.56, (255, 176, 84))],
        sun=(0.38, 0.47, 0.11, (255, 170, 70), 1.1), vignette=0.24),
    # Gebirge unter dem Sternenhimmel, Mondlicht von rechts
    'nacht': dict(
        seed=37, map=2048, f0=1.8, oct=8, sharp=1.2, warp=40.0, gain=0.47, rw=1.2, hscale=480.0,
        cam=(400.0, 60.0, 720.0), horizon=0.40, focal=0.64, fov=0.62, znear=60.0, zfar=2900.0, zstep=0.0018,
        light=(0.85, -0.15, 0.4), amb=0.24, detf=22.0,
        rock=(46, 60, 104), rock2=(20, 28, 56), shadow=(10, 14, 32), snow=(176, 192, 228),
        snowline=0.52, haze=(38, 50, 96), mist=(56, 70, 122), fogdist=1500.0, fogmax=0.9,
        misttop=0.36, mistlow=0.08, miststr=0.7, mistdist=420.0,
        sky=[(0.0, (6, 8, 22)), (0.25, (14, 20, 48)), (0.42, (42, 54, 102))],
        sun=(0.78, 0.17, 0.05, (140, 160, 220), 0.55), stars=(0.0009, 0.0, 0.38), vignette=0.28),
}


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    names = [a for a in sys.argv[2:] if not a.startswith('--')] or list(SPECS)
    prev = '--preview' in sys.argv
    os.makedirs(out, exist_ok=True)
    for name in names:
        spec = SPECS[name]
        k = 1 if prev else 2
        rw, rh = (W // 2, H // 2) if prev else (int(W * k), int(H * k))
        img = render(spec, rw, rh, spec['seed'])
        im = finish(img, spec, np.random.default_rng(spec['seed'] + 1), W // (2 if prev else 1), H // (2 if prev else 1))
        p = os.path.join(out, name + '.jpg')
        im.save(p, quality=86, optimize=True, progressive=True)
        print(p, os.path.getsize(p) // 1024, 'KB')


if __name__ == '__main__':
    main()
