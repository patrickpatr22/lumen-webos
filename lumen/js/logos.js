/*
 * Lumen – weiße Logos (Darstellung „Galerie“).
 *
 * Quelle: ein eigenes Logo aus dem Web-Backend (S.logos, cache/logos/<appId>.png), sonst das
 * App-Symbol. Daraus wird eine weiße Silhouette:
 *   Symbol mit Platte (deckt die Fläche fast ganz): die Farbe am Rand der Platte ist der
 *     Hintergrund; was sich davon abhebt, ist das Logo (Schwelle nach Otsu, weiche Kanten).
 *     Löcher im Logo in Plattenfarbe bleiben Löcher – so wird z. B. ein Play-Knopf richtig.
 *   freie Form (durchsichtiger Hintergrund, auch jedes eigene Logo mit durchsichtigem Grund): der
 *     Umriss. Hat die Form einen einfarbigen Rand und ein abgesetztes Inneres (Abzeichen), wird das
 *     Innere ausgestanzt.
 *   keine klare Trennung (Foto, bunter Verlauf): null → die Galerie zeigt das farbige Symbol.
 * Ergebnis zugeschnitten auf das Logo, höchstens 256 px. Alles einmal pro Bildquelle.
 */
(function (L) {
  'use strict';
  var S = L.S;
  var MAX = 256;
  var imgs = {}, done = {};

  // Bild einmal laden (gleiche Quelle → dasselbe Bild; dient auch dem Dekodieren beim Start)
  function image(src) {
    if (!src) return null;
    var im = imgs[src];
    if (!im) {
      im = imgs[src] = new Image();
      im.decoding = 'async';
      im.src = src;
    }
    return im;
  }
  function loaded(im) {
    return new Promise(function (res) {
      if (im.complete && im.naturalWidth) { res(im); return; }
      if (im.complete) { res(null); return; }
      im.addEventListener('load', function () { res(im); }, { once: true });
      im.addEventListener('error', function () { res(null); }, { once: true });
    });
  }

  function custom(item) { return (S.logos && S.logos[item.id]) || null; }
  // auto: weiß · icon: farbiges App-Symbol (pro App in tiles.json, sonst Anpassen → Darstellung)
  function modeOf(item) {
    var t = S.tiles[item.id], m = t && t.logo;
    if (m === 'icon' || m === 'auto') return m;
    return (L.prefs.galerie || {}).logos === 'icon' ? 'icon' : 'auto';
  }
  function sourceOf(item) {
    var c = custom(item);
    return c ? c.src : item.iconSrc || '';
  }

  // {cv|img, w, h, white} – cv: weiße Silhouette, img: farbiges Symbol (Ersatz)
  function get(item) {
    var src = sourceOf(item), mode = custom(item) ? 'auto' : modeOf(item), key = src + '|' + mode;
    if (!src) return Promise.resolve(null);
    if (!done[key]) {
      done[key] = loaded(image(src)).then(function (im) {
        if (!im) return null;
        var w = mode === 'auto' ? whiten(im, !!custom(item)) : null;
        if (w) return { cv: w, w: w.width, h: w.height, white: true };
        return { img: im, w: im.naturalWidth, h: im.naturalHeight, white: false };
      });
    }
    return done[key];
  }

  function smooth(e0, e1, x) {
    var t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }
  function median(list) {
    if (!list.length) return 0;
    list.sort(function (a, b) { return a - b; });
    return list[list.length >> 1];
  }
  // Schwelle nach Otsu; sep = Anteil der Streuung, den die Trennung erklärt (0 … 1). Ist die Trennung
  // über einen ganzen Bereich gleich gut (z. B. einfarbige Platte: alle Hintergrund-Pixel bei 0), zählt
  // die Mitte dieses Bereichs – sonst läge die Schwelle direkt am Hintergrund.
  function otsu(hist, total) {
    var sum = 0, sq = 0, i;
    for (i = 0; i < 256; i++) { sum += i * hist[i]; sq += i * i * hist[i]; }
    var mean = sum / total, varT = sq / total - mean * mean;
    var wB = 0, sumB = 0, best = -1, t0 = 0, t1 = 0;
    for (i = 0; i < 256; i++) {
      wB += hist[i];
      sumB += i * hist[i];
      if (!wB) continue;
      var wF = total - wB;
      if (!wF) break;
      var mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) * (mB - mF) / (total * total);
      if (between > best * (1 + 1e-6) + 1e-9) { best = between; t0 = t1 = i; }
      else if (between >= best * (1 - 1e-6)) t1 = i;
    }
    return { t: Math.round((t0 + t1) / 2), sep: varT > 0 ? Math.max(0, best) / varT : 0 };
  }

  // custom: eigenes Logo aus dem Web-Backend – eng zugeschnitten, deckt seine Fläche oft zu mehr als
  // der Hälfte; als Platte gilt es nur, wenn es gar keinen durchsichtigen Grund hat
  function whiten(img, custom) {
    var nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return null;
    var sc = Math.min(1, MAX / Math.max(nw, nh));
    var w = Math.max(8, Math.round(nw * sc)), h = Math.max(8, Math.round(nh * sc));
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var cx = cv.getContext('2d');
    cx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in cx) cx.imageSmoothingQuality = 'high';
    cx.drawImage(img, 0, 0, w, h);
    var px;
    try { px = cx.getImageData(0, 0, w, h); } catch (e) { return null; }   // Canvas gesperrt → farbig
    var d = px.data, n = w * h, i, k, x, y;
    var opaque = 0;
    for (i = 0; i < n; i++) if (d[i * 4 + 3] > 128) opaque++;
    if (opaque < n * 0.01) return null;
    var plate = custom ? opaque / n > 0.97 : opaque / n >= 0.5;

    // Randfarbe der deckenden Fläche: je Zeile und Spalte das erste und letzte deckende Pixel, 2 px innen
    var R = [], G = [], B = [], ring = [];
    function take(xx, yy) {
      var j = (yy * w + xx) * 4;
      if (d[j + 3] > 200) { R.push(d[j]); G.push(d[j + 1]); B.push(d[j + 2]); ring.push(j); }
    }
    for (y = 0; y < h; y++) {
      var x0 = -1, x1 = -1;
      for (x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 200) { if (x0 < 0) x0 = x; x1 = x; }
      if (x0 >= 0) { take(Math.min(x1, x0 + 2), y); take(Math.max(x0, x1 - 2), y); }
    }
    for (x = 0; x < w; x++) {
      var y0 = -1, y1 = -1;
      for (y = 0; y < h; y++) if (d[(y * w + x) * 4 + 3] > 200) { if (y0 < 0) y0 = y; y1 = y; }
      if (y0 >= 0) { take(x, Math.min(y1, y0 + 2)); take(x, Math.max(y0, y1 - 2)); }
    }
    if (ring.length < 8) return null;
    var bg = [median(R), median(G), median(B)];
    function dist(j) {
      var dr = d[j] - bg[0], dg = d[j + 1] - bg[1], db = d[j + 2] - bg[2];
      return Math.min(255, Math.sqrt((2 * dr * dr + 4 * dg * dg + 3 * db * db) / 9));
    }
    // Ist der Rand einfarbig? (bei bunten Schriftzügen nicht – dann nur der Umriss)
    var rs = 0;
    for (i = 0; i < ring.length; i++) rs += dist(ring[i]);
    var ringDev = rs / ring.length;

    var hist = new Uint32Array(256), cnt = 0;
    for (i = 0; i < n; i++) {
      k = i * 4;
      if (d[k + 3] < 128) continue;
      hist[Math.round(dist(k))]++;
      cnt++;
    }
    var o = otsu(hist, cnt), fg = 0;
    for (i = o.t + 1; i < 256; i++) fg += hist[i];
    var frac = fg / cnt;
    // Platte: Rand ruhig (einfarbig oder sanfter Verlauf) und klar getrennt – sonst (Foto) farbig zeigen
    var split = o.sep > 0.75 && o.t >= 16 && frac > 0.02 && frac < (plate ? 0.72 : 0.6) && ringDev < (plate ? 34 : 22);
    if (plate && !split) return null;

    var lo = o.t * 0.6, hi = Math.max(o.t * 1.3, o.t + 10);
    var alpha = new Float32Array(n), minX = w, minY = h, maxX = -1, maxY = -1;
    for (i = 0; i < n; i++) {
      k = i * 4;
      var al = d[k + 3] / 255, a = al;
      if (split) {
        var t = smooth(lo, hi, dist(k));
        a = plate ? al * t : al * (1 - t);
      }
      alpha[i] = a;
      if (a > 0.08) {
        x = i % w; y = (i - x) / w;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    var bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (bw < w * 0.06 && bh < h * 0.06) return null;            // nur ein Krümel übrig
    var out = document.createElement('canvas');
    out.width = bw + 2; out.height = bh + 2;
    var ox = out.getContext('2d'), od = ox.createImageData(out.width, out.height), q = od.data;
    for (y = 0; y < bh; y++) {
      for (x = 0; x < bw; x++) {
        var a2 = alpha[(y + minY) * w + x + minX], j2 = ((y + 1) * out.width + x + 1) * 4;
        q[j2] = q[j2 + 1] = q[j2 + 2] = 255;
        q[j2 + 3] = Math.round(a2 * 255);
      }
    }
    ox.putImageData(od, 0, 0);
    return out;
  }

  // Größe im Platz: gleiches optisches Gewicht (Fläche), begrenzt durch Breite und Höhe
  function fit(w, h, boxW, boxH, area) {
    var ar = w / h, hh = Math.sqrt(area / ar), ww = ar * hh;
    var s = Math.min(1, boxW / ww, boxH / hh);
    return { w: Math.round(ww * s), h: Math.round(hh * s) };
  }

  var OPTS = [['auto', 'Weiß (automatisch)'], ['icon', 'App-Symbol in Farbe']];
  function signature() {
    var s = [];
    Object.keys(S.logos || {}).sort().forEach(function (id) { s.push(id + '=' + S.logos[id].src); });
    Object.keys(S.tiles || {}).sort().forEach(function (id) { if (S.tiles[id] && S.tiles[id].logo) s.push(id + ':' + S.tiles[id].logo); });
    return s.join(';') + '|' + ((L.prefs.galerie || {}).logos || '');
  }

  L.logos = { get: get, image: image, sourceOf: sourceOf, modeOf: modeOf, whiten: whiten, fit: fit, OPTS: OPTS, signature: signature };
})(window.Lumen);
