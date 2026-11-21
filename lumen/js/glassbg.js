/*
 * Lumen – Hintergründe für die Darstellung „Glas“ als Leinwand (für den Glas-Renderer):
 * die Lumen-Designs (gleiche Verläufe wie in base.css) und „App-Farbe“ als ruhiges Licht.
 * Weiche Verläufe reichen in halber Auflösung (die Grafik streckt sie verlustfrei);
 * nur der Sternenhimmel braucht volle Auflösung.
 */
(function (L) {
  'use strict';
  var W = 960, H = 540;

  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function canvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  // Wie CSS: radial-gradient(rx% ry% at cx% cy%, farbe, transparent stop%)
  function radial(x, w, h, rx, ry, cx, cy, col, a, stop) {
    var px = cx * w, py = cy * h, sx = Math.max(1e-3, rx * w), sy = Math.max(1e-3, ry * h);
    x.save();
    x.translate(px, py);
    x.scale(sx, sy);
    var g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, rgba(col, a));
    g.addColorStop(stop == null ? 1 : stop, rgba(col, 0));
    x.fillStyle = g;
    x.fillRect(-px / sx, -py / sy, w / sx, h / sy);
    x.restore();
  }
  // linear-gradient mit Winkel (0deg = nach oben, 180deg = nach unten)
  function linear(x, w, h, deg, stops) {
    var r = (deg - 90) * Math.PI / 180, cx = w / 2, cy = h / 2;
    var len = Math.abs(w * Math.cos(r)) / 2 + Math.abs(h * Math.sin(r)) / 2;
    var g = x.createLinearGradient(cx - Math.cos(r) * len, cy - Math.sin(r) * len, cx + Math.cos(r) * len, cy + Math.sin(r) * len);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }

  var DESIGNS = {
    aurora: function (x, w, h) {
      linear(x, w, h, 180, [[0, '#0a1a24'], [1, '#05070d']]);
      radial(x, w, h, 0.70, 0.45, 0.50, 0.00, [80, 200, 255], 0.22, 0.7);
      radial(x, w, h, 0.55, 0.60, 0.84, 0.18, [130, 90, 255], 0.58, 0.7);
      radial(x, w, h, 0.60, 0.55, 0.16, 0.08, [40, 220, 170], 0.62, 0.7);
    },
    deepsea: function (x, w, h) {
      linear(x, w, h, 180, [[0, '#0d3a55'], [0.45, '#072238'], [1, '#030b14']]);
      radial(x, w, h, 0.50, 0.60, 0.10, 0.60, [0, 160, 170], 0.30, 0.7);
      radial(x, w, h, 0.90, 0.60, 0.50, -0.10, [110, 210, 255], 0.50, 0.7);
    },
    sunset: function (x, w, h) {
      linear(x, w, h, 180, [[0, '#24123a'], [0.45, '#3a1530'], [1, '#120812']]);
      radial(x, w, h, 0.80, 0.50, 0.50, -0.05, [90, 60, 170], 0.55, 0.7);
      radial(x, w, h, 0.55, 0.50, 0.22, 0.36, [235, 60, 120], 0.50, 0.7);
      radial(x, w, h, 0.70, 0.55, 0.78, 0.46, [255, 140, 60], 0.62, 0.7);
    },
    nebula: function (x, w, h) {
      linear(x, w, h, 160, [[0, '#120e2a'], [1, '#05050c']]);
      radial(x, w, h, 0.22, 0.25, 0.54, 0.42, [255, 170, 225], 0.32, 0.7);
      radial(x, w, h, 0.50, 0.55, 0.28, 0.58, [60, 110, 255], 0.50, 0.7);
      radial(x, w, h, 0.40, 0.45, 0.70, 0.30, [190, 90, 255], 0.60, 0.7);
    },
    graphite: function (x, w, h) {
      linear(x, w, h, 180, [[0, '#2a2c33'], [0.55, '#17191e'], [1, '#0b0c0f']]);
      radial(x, w, h, 0.90, 0.80, 0.50, 0.00, [255, 255, 255], 0.12, 0.65);
    },
    midnight: function (x, w, h) {
      linear(x, w, h, 180, [[0, '#070a18'], [1, '#020205']]);
      radial(x, w, h, 0.60, 0.40, 0.50, 1.20, [40, 70, 170], 0.40, 0.7);
      radial(x, w, h, 0.90, 0.22, 0.50, 0.56, [90, 140, 255], 0.34, 0.75);
      var stars = [[44, 12, 2, 0.55], [9, 7, 2.5, 0.9], [49, 40, 1.5, 0.55], [30, 5, 1.5, 0.7], [56, 7, 1.5, 0.9], [73, 30, 1.5, 0.55],
        [18, 17, 2.5, 0.55], [77, 6, 2.5, 0.55], [53, 6, 1.5, 0.9], [74, 11, 2, 0.7], [21, 37, 1.5, 0.55], [42, 38, 2.5, 0.9],
        [16, 40, 2.5, 0.55], [27, 26, 1.5, 0.55], [94, 7, 2.5, 0.9], [82, 16, 2, 0.55]];
      // dazu ein paar hundert schwache Sterne (fester Zufall, damit es jedes Mal gleich aussieht)
      var seed = 7;
      function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
      for (var i = 0; i < 260; i++) stars.push([rnd() * 100, rnd() * 52, 0.8 + rnd() * 1.2, 0.18 + rnd() * 0.5]);
      stars.forEach(function (s) {
        var px = s[0] / 100 * w, py = s[1] / 100 * h, r = s[2] * w / 1920 * 1.4;
        var g = x.createRadialGradient(px, py, 0, px, py, r * 2);
        g.addColorStop(0, 'rgba(255,255,255,' + s[3] + ')');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g;
        x.fillRect(px - r * 2, py - r * 2, r * 4, r * 4);
      });
    }
  };

  var memo = {};
  function design(id) {
    var key = 'd:' + id;
    if (memo[key]) return memo[key];
    var full = id === 'midnight', w = full ? 1920 : W, h = full ? 1080 : H;
    var c = canvas(w, h), x = c.getContext('2d');
    (DESIGNS[id] || DESIGNS.graphite)(x, w, h);
    c.lumenSmooth = !full;
    memo[key] = c;
    return c;
  }

  // App-Farbe: dunkler Grund, großes Licht oben rechts, Gegenlicht unten links
  function accent(c) {
    var key = 'a:' + c.join(',');
    if (memo[key]) return memo[key];
    var cv = canvas(W, H), x = cv.getContext('2d');
    var c2 = L.mix(c, [60, 80, 255], 0.45).map(Math.round), deep = L.mix(c, [0, 0, 0], 0.82).map(Math.round);
    linear(x, W, H, 180, [[0, rgba(deep, 1)], [1, '#05060a']]);
    radial(x, W, H, 0.72, 0.80, 0.82, 0.12, c, 0.85, 0.75);
    radial(x, W, H, 0.62, 0.70, 0.04, 1.00, c2, 0.50, 0.75);
    radial(x, W, H, 0.42, 0.45, 0.46, 0.50, c, 0.16, 0.8);
    cv.lumenSmooth = true;
    var keys = Object.keys(memo).filter(function (k) { return k.charAt(0) === 'a'; });
    if (keys.length > 12) delete memo[keys[0]];
    memo[key] = cv;
    return cv;
  }

  L.glassBg = { design: design, accent: accent };
})(window.Lumen);
