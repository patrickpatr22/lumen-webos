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
        if (w) return { cv: w, w: w.width, h: w.height, white: true, key: key };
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

    // Deckkraft linear aus dem Farbabstand (Mischpixel an der Kante = Kantenglättung bleibt erhalten),
    // Farbe der Schrift = oberes Viertel der Abstände; unterhalb der Schwelle sanft ausblenden (Rauschen der Platte)
    var lo = o.t * 0.6, top = 0, seen = 0;
    for (i = 255; i > o.t; i--) { seen += hist[i]; if (seen >= fg * 0.25) { top = i; break; } }
    top = Math.max(top, o.t * 1.3, o.t + 10);
    var alpha = new Float32Array(n), minX = w, minY = h, maxX = -1, maxY = -1;
    for (i = 0; i < n; i++) {
      k = i * 4;
      var al = d[k + 3] / 255, a = al;
      if (split) {
        var dd = dist(k), t = Math.min(1, dd / top) * smooth(lo * 0.5, lo, dd);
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

  // Logo in genau der Pixelgröße zeichnen, in der es erscheint. Die Silhouette ist oft klein (viele
  // webOS-Apps liefern nur 80 × 80 px); einfach strecken gäbe Treppen und Matsch. Deshalb wird aus der
  // Deckkraft ein Abstandsfeld gerechnet (wie weit ist jeder Punkt von der Kante entfernt, mit
  // Unterpixel-Genauigkeit aus der Kantenglättung), das Feld weich vergrößert und die Kante in der
  // Zielgröße neu gezogen: glatte, saubere Konturen wie bei einer Vektorgrafik.
  // Verkleinern übernimmt der Canvas (hohe Qualität).
  var sized = {}, INF = 1e20, PAD = 3;
  function render(lg, tw, th, key) {
    tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
    var ck = key ? key + '|' + tw + 'x' + th : null;
    if (ck && sized[ck]) return sized[ck];
    var src = lg.cv, sw = src.width, sh = src.height, f = Math.min(tw / sw, th / sh);
    var out = document.createElement('canvas');
    out.width = tw; out.height = th;
    var ox = out.getContext('2d');
    ox.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ox) ox.imageSmoothingQuality = 'high';
    if (f <= 1.05) { ox.drawImage(src, 0, 0, tw, th); return keep(ck, out); }
    var sdf;
    try { sdf = field(src.getContext('2d').getImageData(0, 0, sw, sh).data, sw, sh); }
    catch (e) { ox.drawImage(src, 0, 0, tw, th); return keep(ck, out); }
    var gw = sw + 2 * PAD, gh = sh + 2 * PAD, fx = sw / tw, fy = sh / th;
    // erst waagrecht, dann senkrecht mit Catmull-Rom auf Zielgröße
    var tmp = new Float32Array(tw * gh);
    for (var x = 0; x < tw; x++) {
      var sx = (x + 0.5) * fx - 0.5 + PAD, x0 = Math.floor(sx), w4 = weights(sx - x0);
      for (var y = 0; y < gh; y++) {
        var row = y * gw, v = 0;
        for (var k = 0; k < 4; k++) v += w4[k] * sdf[row + clampI(x0 - 1 + k, gw)];
        tmp[y * tw + x] = v;
      }
    }
    var od = ox.createImageData(tw, th), q = od.data, sc = (tw / sw + th / sh) / 2;
    for (var yy = 0; yy < th; yy++) {
      var sy = (yy + 0.5) * fy - 0.5 + PAD, y0 = Math.floor(sy), h4 = weights(sy - y0);
      for (var xx = 0; xx < tw; xx++) {
        var d = 0;
        for (var j = 0; j < 4; j++) d += h4[j] * tmp[clampI(y0 - 1 + j, gh) * tw + xx];
        // Abstand in Zielpixeln; Kante 1,1 px breit geglättet, ein Hauch fetter (dünne Striche bleiben)
        var a = 0.5 - (d - 0.06) * sc / 1.1, i4 = (yy * tw + xx) * 4;
        q[i4] = q[i4 + 1] = q[i4 + 2] = 255;
        q[i4 + 3] = a <= 0 ? 0 : a >= 1 ? 255 : Math.round(a * 255);
      }
    }
    ox.putImageData(od, 0, 0);
    return keep(ck, out);
  }
  function keep(ck, cv) { if (ck) sized[ck] = cv; return cv; }
  function clampI(i, n) { return i < 0 ? 0 : i >= n ? n - 1 : i; }
  function weights(t) { return [cr(t + 1), cr(t), cr(1 - t), cr(2 - t)]; }
  function cr(x) {
    x = Math.abs(x);
    return x < 1 ? 1.5 * x * x * x - 2.5 * x * x + 1 : x < 2 ? -0.5 * x * x * x + 2.5 * x * x - 4 * x + 2 : 0;
  }
  // Abstandsfeld (positiv außen, negativ innen) mit Rand; Kante bei Deckkraft 0,5
  function field(px, sw, sh) {
    var gw = sw + 2 * PAD, gh = sh + 2 * PAD, n = gw * gh, outer = new Float64Array(n), inner = new Float64Array(n);
    for (var i = 0; i < n; i++) { outer[i] = INF; inner[i] = 0; }
    for (var y = 0; y < sh; y++) for (var x = 0; x < sw; x++) {
      var a = px[(y * sw + x) * 4 + 3] / 255, g = (y + PAD) * gw + x + PAD;
      if (a >= 1) { outer[g] = 0; inner[g] = INF; }
      else if (a > 0) { var d = 0.5 - a; outer[g] = d > 0 ? d * d : 0; inner[g] = d < 0 ? d * d : 0; }
    }
    edt(outer, gw, gh); edt(inner, gw, gh);
    var out = new Float32Array(n);
    for (var j = 0; j < n; j++) out[j] = Math.sqrt(outer[j]) - Math.sqrt(inner[j]);
    return out;
  }
  // exakte euklidische Abstandstransformation (Felzenszwalb & Huttenlocher), getrennt nach Spalten und Zeilen
  function edt(g, w, h) {
    var len = Math.max(w, h), f = new Float64Array(len), v = new Uint16Array(len), z = new Float64Array(len + 1);
    for (var x = 0; x < w; x++) edt1(g, x, w, h, f, v, z);
    for (var y = 0; y < h; y++) edt1(g, y * w, 1, w, f, v, z);
  }
  function edt1(g, off, stride, n, f, v, z) {
    v[0] = 0; z[0] = -INF; z[1] = INF; f[0] = g[off];
    for (var q = 1, k = 0, s = 0; q < n; q++) {
      f[q] = g[off + q * stride];
      var q2 = q * q;
      do { var r = v[k]; s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    for (var p = 0, kk = 0; p < n; p++) {
      while (z[kk + 1] < p) kk++;
      var rr = v[kk], d = p - rr;
      g[off + p * stride] = f[rr] + d * d;
    }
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

  L.logos = { get: get, image: image, sourceOf: sourceOf, modeOf: modeOf, whiten: whiten, render: render, fit: fit, OPTS: OPTS, signature: signature };
})(window.Lumen);
