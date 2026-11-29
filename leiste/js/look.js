/*
 * Lumen Leiste – gleiches Aussehen wie Lumen: Glas (dunkel/hell), weiße Logos, Hintergrundbild.
 *
 * Lumen schreibt /var/lib/webosbrew/lumen/look.json ({tint, logos, wall}). Eigene Logos aus dem
 * Web-Backend liegen unter …/logos/<appId>.png, die Logo-Wahl pro App in …/tiles.json – dieselben
 * Dateien, die Lumen liest. Das Hintergrundbild (wall) kopiert die Leiste in ihren Zwischenspeicher:
 * liegt sie über Lumen, zeichnet sie es weich hinter ihr Glas – wie Lumens Leiste.
 * Die Leiste merkt sich das Ergebnis (localStorage) und lädt beim Öffnen still nach.
 *
 * Die weißen Logos rechnet logos.js – dieselbe Datei wie in Lumen (Tests prüfen das).
 */
(function () {
  'use strict';
  var DATA = '/var/lib/webosbrew/lumen', KEY = 'leiste.look';
  var q = function (s) { return Luna.shq(s); };
  // Grundlage für logos.js (in Lumen sind das Lumen.S und Lumen.prefs)
  var Lumen = window.Lumen = { S: { logos: {}, tiles: {} }, prefs: { galerie: { logos: 'auto' } } };
  var cur = read(), sig = cur ? JSON.stringify(cur) : '';
  if (cur) use(cur);

  function read() {
    try { var j = JSON.parse(localStorage.getItem(KEY) || 'null'); return j && j.v === 2 ? j : null; } catch (e) { return null; }
  }
  function use(l) {
    cur = l;
    if (document.body) document.body.classList.toggle('light', l.tint === 'light');
    Lumen.prefs.galerie.logos = l.logos === 'icon' ? 'icon' : 'auto';
    Lumen.S.tiles = l.tiles || {};
    Lumen.S.logos = l.custom || {};
  }
  function selfDir() {
    try { return decodeURIComponent(location.pathname).replace(/\/[^/]*$/, ''); } catch (e) { return ''; }
  }
  function parseJson(t, fallback) { try { var j = JSON.parse(String(t || '').trim() || 'null'); return j || fallback; } catch (e) { return fallback; } }

  // nachladen; liefert true, wenn sich etwas geändert hat, das man sieht
  function load() {
    var p;
    if (!Luna.available()) p = Promise.resolve(window.LEISTE_DEMO_LOOK || null);
    else {
      var C = selfDir() + '/cache';
      var cmd = [
        'cat ' + q(DATA + '/look.json') + ' 2>/dev/null', 'echo', 'echo @@',
        'cat ' + q(DATA + '/tiles.json') + ' 2>/dev/null', 'echo', 'echo @@',
        'mkdir -p ' + q(C + '/logos'),
        'for f in ' + q(DATA + '/logos') + '/*.png; do [ -f "$f" ] || continue; b=${f##*/}; [ ' + q(C + '/logos') + '/"$b" -nt "$f" ] || cp -f "$f" ' +
          q(C + '/logos') + '/; echo "logos/$b $(stat -c %Y "$f" 2>/dev/null || date -r "$f" +%s 2>/dev/null)"; done',
        'echo end'
      ].join('; ');
      p = Luna.exec(cmd).then(function (out) {
        var parts = String(out || '').split('@@');
        var base = parseJson(parts[0], null);
        if (!base) return null;
        var tiles = {}, t = parseJson(parts[1], {}), custom = {};
        Object.keys(t).forEach(function (id) { if (t[id] && (t[id].logo === 'icon' || t[id].logo === 'auto')) tiles[id] = { logo: t[id].logo }; });
        String(parts[2] || '').split('\n').forEach(function (line) {
          var m = line.trim().match(/^logos\/(.+)\.png (\d+)$/);
          if (m) custom[m[1]] = { src: 'cache/logos/' + encodeURIComponent(m[1]) + '.png?t=' + m[2], t: +m[2] * 1000 };
        });
        var l = { tint: base.tint, logos: base.logos, tiles: tiles, custom: custom, wall: null };
        var W = typeof base.wall === 'string' && /^\/[^'"\n]+\.(jpe?g|png|webp)$/i.test(base.wall) ? base.wall : '';
        if (!W) return l;
        // Hintergrundbild aus Lumen übernehmen (nur wenn neuer)
        var ext = W.replace(/^.*\./, '').toLowerCase(), dst = C + '/wall.' + ext;
        return Luna.exec('[ -f ' + q(W) + ' ] || { echo none; exit 0; }; [ ' + q(dst) + ' -nt ' + q(W) + ' ] || cp -f ' + q(W) + ' ' + q(dst) +
          '; stat -c %Y ' + q(W) + ' 2>/dev/null || date -r ' + q(W) + ' +%s').then(function (o) {
          var m = String(o || '').match(/(\d{6,})/);
          if (m) l.wall = 'cache/wall.' + ext + '?t=' + m[1];
          return l;
        }, function () { return l; });
      });
    }
    return p.then(function (l) {
      if (!l) { if (!cur) use({ v: 2, tint: 'dark', logos: 'auto' }); return false; }
      l = { v: 2, tint: l.tint === 'light' ? 'light' : 'dark', logos: l.logos === 'icon' ? 'icon' : 'auto',
        tiles: l.tiles || {}, custom: l.custom || {}, wall: l.wall || null };
      var s = JSON.stringify(l);
      if (s === sig) return false;
      sig = s;
      try { localStorage.setItem(KEY, s); } catch (e) { /* egal */ }
      use(l);
      return true;
    }).catch(function () { if (!cur) use({ v: 2, tint: 'dark', logos: 'auto' }); return false; });
  }

  // ------------------------------------------------------------------
  // Milchglas: das Hintergrundbild von Lumen, deckungsgleich („cover“ auf 1920 × 1080) und
  // weichgezeichnet hinter eine Fläche – dieselbe Rechnung wie Lumens Leiste
  // ------------------------------------------------------------------
  var wallP = null, wallSrc = '';
  function wall() {
    var src = cur && cur.wall;
    if (!src) return Promise.resolve(null);
    if (src !== wallSrc) {
      wallSrc = src;
      wallP = new Promise(function (res) {
        var im = new Image();
        im.onload = function () { res(im); };
        im.onerror = function () { res(null); };
        im.src = src;
      });
    }
    return wallP;
  }
  function frost(el, x, y, w, h) {
    return wall().then(function (im) {
      if (!im || !el) { if (el) el.classList.remove('frosted'); return false; }
      var cv = el.querySelector('canvas.frost');
      if (!cv) { cv = document.createElement('canvas'); cv.className = 'frost'; el.insertBefore(cv, el.firstChild); }
      w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
      cv.width = w; cv.height = h;
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      drawCover(cv.getContext('2d', { alpha: false }), im, x, y, 26);
      el.classList.add('frosted');
      return true;
    });
  }
  function unfrost(el) { if (el) el.classList.remove('frosted'); }
  function drawCover(x, im, ox, oy, blur) {
    var iw = im.naturalWidth, ih = im.naturalHeight, s0 = Math.max(1920 / iw, 1080 / ih);
    var dw = iw * s0, dh = ih * s0, dx = (1920 - dw) / 2 - ox, dy = (1080 - dh) / 2 - oy;
    x.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in x) x.imageSmoothingQuality = 'high';
    if ('filter' in x) {
      x.filter = 'blur(' + blur + 'px) saturate(1.12)';
      x.drawImage(im, dx, dy, dw, dh);
      x.filter = 'none';
    } else {
      var cw = x.canvas.width, ch = x.canvas.height, t = document.createElement('canvas');
      t.width = Math.max(2, Math.round(cw / 12)); t.height = Math.max(2, Math.round(ch / 12));
      t.getContext('2d').drawImage(im, dx / 12, dy / 12, dw / 12, dh / 12);
      x.drawImage(t, 0, 0, t.width, t.height, 0, 0, cw, ch);
    }
    // unsichtbares Rauschen (±1,5 Stufen) gegen Farbstufen im weichen Verlauf
    try {
      var id = x.getImageData(0, 0, x.canvas.width, x.canvas.height), d = id.data;
      for (var i = 0; i < d.length; i += 4) {
        var n = (Math.random() + Math.random() - 1) * 1.5;
        d[i] += n; d[i + 1] += n; d[i + 2] += n;
      }
      x.putImageData(id, 0, 0);
    } catch (e) { /* gesperrt: dann eben ohne */ }
  }

  window.LeisteLook = {
    load: load, frost: frost, unfrost: unfrost,
    known: function () { return !!cur; },
    current: function () { return cur; }
  };
})();
