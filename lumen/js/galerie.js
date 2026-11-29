/*
 * Lumen – Startseite („Galerie“): dein Bild bildschirmfüllend, darauf nur das Nötigste.
 *
 *   Uhr        oben links (Leiste links: oben rechts)
 *   Menü       oben rechts: Eingänge, Trennstrich, Hintergrund, Alle Apps, Einstellungen (TV),
 *              Anpassen (Lumen). Nur Linien-Symbole; das gewählte bekommt einen hellen Kreis und
 *              darunter seinen Namen
 *   Leiste     unten mittig (oder links): bis zu acht Apps als weiße Logos auf mattem Glas.
 *              Die Auswahl ist eine helle Fläche, die von Logo zu Logo gleitet
 *   Alle Apps  alle Apps im Raster (Menü „Alle Apps“ oder Pfeil runter in der Leiste)
 *
 * Sparsam für den Fernseher: kein WebGL, kein backdrop-filter, keine Dauer-Animationen. Das
 * matte Glas ist dein Hintergrund, einmal pro Bild weichgezeichnet (nur der Ausschnitt hinter der
 * Leiste, in voller Auflösung). Bewegt werden ausschließlich transform und opacity.
 *
 * Die Auswahl liegt im Modell S.focus: Reihe 0 = Apps in Reihenfolge (Leiste: die ersten acht,
 * Raster: alle), Reihe 1 = Menü. main.js setzt L.home = L.galerie.
 */
(function (L) {
  'use strict';
  var S = L.S, clamp = L.clamp;

  // ------------------------------------------------------------------
  // Maße (1920 × 1080)
  // ------------------------------------------------------------------
  // Grundmaße der Leiste; tatsächlich gilt Z (siehe dims): je nach Zahl der Apps etwas größer
  var DOCK_MAX = 8, DOCK_MAX_V = 7, DOCK_B = 74, DOCK_L = 76;
  var Z = null;
  var COLS = 6, GW = 248, GH = 152, GGAP = 32, GTOP = 232, GPITCH = GH + 78;
  var GLEFT = Math.round((1920 - (COLS * GW + (COLS - 1) * GGAP)) / 2);
  var GLOGO = { w: 150, h: 78, area: 5600, cell: { w: 248, h: 152 }, pop: 1.06 };

  function prefs() { return L.prefs.galerie || (L.prefs.galerie = { dock: 'bottom', tint: 'dark', logos: 'auto', count: 8 }); }
  function vertical() { return prefs().dock === 'left'; }

  var D = null, active = false, moving = null, allOpen = false, gridDirty = true;
  var dockEls = [], gridEls = [], menuEls = [], menuList = [];
  var lastDock = 0, lastMenu = 0, geo = { x: 0, y: 0, w: 0, h: 0 };

  function apps() { return S.rows[0].items; }
  function countPref() { var c = +prefs().count; return c >= 4 && c <= 8 ? c : 8; }
  function maxDock() { return Math.min(countPref(), vertical() ? DOCK_MAX_V : DOCK_MAX); }
  function dockN() { return Math.min(maxDock(), apps().length); }
  // Weniger Apps → etwas größere Leiste: volle Leiste +6 %, je App weniger +2,5 % (bei vier Apps +16 %)
  function scaleFor(n) { return 1.06 + Math.max(0, (vertical() ? DOCK_MAX_V : DOCK_MAX) - Math.max(4, n)) * 0.025; }
  // Leiste unten (seit 1.13.1): Plätze 28 % breiter, Logos 25 % größer als in 1.13. Passt die Leiste
  // so nicht mehr auf den Bildschirm (viele Apps), schrumpfen Plätze und Logos gemeinsam (k)
  var WIDE = { slot: 184 * 1.28, t: 173, logoW: 124 * 1.25, logoH: 70 * 1.25, area: 4400 * 1.5625, maxW: 1800 };
  function dims() {
    var n = dockN() || maxDock(), s = scaleFor(n), v = vertical(), r = function (x) { return Math.round(x * s); };
    if (v) {
      Z = { s: s, k: 1, slot: r(184), slotV: r(114), t: r(156), pad: r(16), radius: r(40), hlR: r(30) };
      Z.logo = { w: 112 * s, h: 60 * s, area: 3600 * s * s };
    } else {
      var pad = r(16), k = Math.min(1, (WIDE.maxW - 2 * pad) / Math.max(1, n) / (WIDE.slot * s));
      Z = { s: s, k: k, slot: Math.round(WIDE.slot * s * k), slotV: r(114), t: r(WIDE.t), pad: pad, radius: r(44), hlR: r(33) };
      Z.logo = { w: WIDE.logoW * s * k, h: WIDE.logoH * s * k, area: WIDE.area * s * s * k * k };
    }
    Z.hlW = Z.slot - r(26); Z.hlH = Z.t - r(30); Z.hlWV = Z.t - r(30); Z.hlHV = Z.slotV - r(12);
    Z.logo.cell = v ? { w: Z.t, h: Z.slotV } : { w: Z.slot, h: Z.t };
    Z.logo.pop = 1.1;
    return Z;
  }
  function dockLogo() { return (Z || dims()).logo; }

  // ------------------------------------------------------------------
  // DOM
  // ------------------------------------------------------------------
  function ensureDom() {
    if (D) return;
    var root = document.createElement('div');
    root.id = 'ga';
    root.hidden = true;
    root.innerHTML =
      '<div id="ga-top"></div>' +
      '<div id="ga-menu"></div>' +
      '<div id="ga-dock"><div id="ga-frost"><canvas width="480" height="270"></canvas></div><div id="ga-tint"></div>' +
      '<div id="ga-dhl"><i class="ga-hlb"></i></div><div id="ga-items"></div></div>' +
      '<div id="ga-label"><span><b></b></span></div>' +
      '<div id="ga-all" hidden><canvas width="960" height="540"></canvas><div id="ga-all-tint"></div>' +
      '<div id="ga-all-head">Alle Apps</div><div id="ga-grid"></div></div>';
    document.body.insertBefore(root, document.getElementById('settings'));
    document.addEventListener('wheel', onWheel, { passive: true });
    D = {
      root: root, top: root.querySelector('#ga-top'), menu: root.querySelector('#ga-menu'),
      dock: root.querySelector('#ga-dock'), frost: root.querySelector('#ga-frost canvas'),
      hl: root.querySelector('#ga-dhl'), items: root.querySelector('#ga-items'), label: root.querySelector('#ga-label'),
      labelText: root.querySelector('#ga-label b'),
      all: root.querySelector('#ga-all'), allCv: root.querySelector('#ga-all canvas'), grid: root.querySelector('#ga-grid')
    };
  }

  // Die Uhr (main.js füllt sie) sitzt oben links bzw. bei der Leiste links oben rechts
  function adopt() { D.top.appendChild(document.getElementById('time')); }

  // ------------------------------------------------------------------
  // Logos
  // ------------------------------------------------------------------
  function logoInto(box, item, size) {
    box.textContent = '';
    var p = L.logos.get(item);
    p.then(function (lg) {
      if (!box.isConnected && !box.parentNode) return;
      box.textContent = '';
      sampleAccent(item);
      if (!lg) { box.appendChild(letter(item.title)); return; }
      if (lg.white) {
        // genau in Bildschirmpixeln zeichnen; Breite/Höhe so, dass das Logo mittig auf ganzen Pixeln
        // sitzt (ungerade Reste würden es um einen halben Pixel verschieben und weichzeichnen)
        var f = L.logos.fit(lg.w, lg.h, size.w, size.h, size.area), cell = size.cell || { w: 0, h: 0 };
        var w = Math.max(1, Math.round(f.w)), h = Math.max(1, Math.round(f.h));
        if (cell.w && (cell.w - w) % 2) w -= 1;
        if (cell.h && (cell.h - h) % 2) h -= 1;
        // zweite, um den Fokus-Zoom größer gerechnete Fassung: vergrößert landet sie 1 : 1 auf dem Schirm,
        // statt dass der Zoom das kleine Bild hochzieht
        var wrap = document.createElement('span');
        wrap.className = 'ga-lw';
        wrap.style.width = w + 'px'; wrap.style.height = h + 'px';
        wrap.appendChild(paint('ga-lg', L.logos.render(lg, w, h, lg.key), w, h));
        if (size.pop) {
          var pw = Math.round(w * size.pop), ph = Math.round(h * size.pop);
          wrap.appendChild(paint('ga-lg2', L.logos.render(lg, pw, ph, lg.key), w, h));
        }
        box.appendChild(wrap);
      } else {
        var im = document.createElement('img');
        im.className = 'ga-ico';
        im.alt = '';
        im.src = lg.img.src;
        box.appendChild(im);
      }
    });
  }
  function paint(cls, src, w, h) {
    var c = document.createElement('canvas');
    c.className = cls;
    c.width = src.width; c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    c.style.width = w + 'px'; c.style.height = h + 'px';
    return c;
  }
  // Farbe der App (für das WLED-Licht) einmal aus dem Symbol ablesen und merken
  function sampleAccent(item) {
    if (!item || item.kind !== 'app' || S.colors[item.id] || !item.iconSrc) return;
    var im = L.logos.image(item.iconSrc);
    if (!im || !im.complete || !im.naturalWidth) return;
    var c = L.sampleColors(im);
    if (c) { S.colors[item.id] = c; L.data.saveCache(); }
  }
  function letter(title) {
    var s = document.createElement('span');
    s.className = 'ga-letter';
    s.textContent = (title || '?').trim().charAt(0).toUpperCase();
    return s;
  }

  // ------------------------------------------------------------------
  // Aufbau
  // ------------------------------------------------------------------
  var EXTRA = [
    { kind: 'action', id: 'bg', title: 'Hintergrund', glyph: 'image' },
    { kind: 'action', id: 'allapps', title: 'Alle Apps', glyph: 'grid' }
  ];
  function buildMenu() {
    var r1 = S.rows[1].items;
    menuList = r1.filter(function (x) { return x.kind === 'input'; })
      .concat(EXTRA, r1.filter(function (x) { return x.kind === 'action'; }));
  }

  function makeMenuItem(it, j) {
    var n = document.createElement('div');
    n.className = 'ga-mi' + (it.kind === 'input' ? ' in' : '') + (it.kind === 'input' && it.connected === false ? ' off' : '');
    n.innerHTML = '<span class="ga-mc">' + L.svg(it.glyph, 'plain') + (it.kind === 'input' ? '<i class="ga-dot"></i>' : '') +
      '</span><span class="ga-ml"></span>';
    n.querySelector('.ga-ml').textContent = it.title;
    if (it.kind === 'input') n.querySelector('.ga-dot').classList.toggle('on', it.connected === true);
    bind(n, 1, j);
    return n;
  }

  function makeDockItem(item, i) {
    var n = document.createElement('div');
    n.className = 'ga-di';
    var box = document.createElement('div');
    box.className = 'ga-lbox';
    n.appendChild(box);
    logoInto(box, item, dockLogo());
    bind(n, 0, i);
    return n;
  }

  function renderRows() {
    ensureDom();
    buildMenu();
    dims();
    D.menu.textContent = '';
    menuEls = [];
    var sepDone = false, hasIn = menuList.some(function (x) { return x.kind === 'input'; });
    menuList.forEach(function (it, j) {
      if (hasIn && !sepDone && it.kind !== 'input') {
        var sep = document.createElement('div');
        sep.className = 'ga-sep';
        D.menu.appendChild(sep);
        sepDone = true;
      }
      var n = makeMenuItem(it, j);
      D.menu.appendChild(n);
      menuEls.push(n);
    });
    D.items.textContent = '';
    dockEls = apps().slice(0, maxDock()).map(function (a, i) {
      var n = makeDockItem(a, i);
      D.items.appendChild(n);
      return n;
    });
    if (!S.loaded && !apps().length) {
      for (var k = 0; k < 5; k++) {
        var sk = document.createElement('div');
        sk.className = 'ga-di skel';
        D.items.appendChild(sk);
        dockEls.push(sk);
      }
    }
    gridDirty = true;
    if (allOpen) buildGrid();
    S.focusedEl = null;
    measure();
    warm();
  }

  // Logos der übrigen Apps in Leerlauf-Momenten vorberechnen, eins nach dem anderen – dann ist
  // „Alle Apps“ beim ersten Öffnen sofort da, statt auf dem Fernseher kurz zu stocken
  var warmTimer = null;
  function warm() {
    clearTimeout(warmTimer);
    var list = apps().slice(maxDock()), i = 0;
    var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 60); };
    function next() {
      if (!active || i >= list.length) return;
      L.logos.get(list[i++]).then(function () { idle(next, { timeout: 1500 }); });
    }
    warmTimer = setTimeout(function () { idle(next, { timeout: 1500 }); }, 2500);
  }

  // Raster erst bei Bedarf bauen (spart beim Start)
  function buildGrid() {
    D.grid.textContent = '';
    gridEls = apps().map(function (a, i) {
      var t = document.createElement('div');
      t.className = 'ga-gt';
      t.innerHTML = '<div class="ga-gf"><div class="ga-lbox"></div></div><div class="ga-gn"></div>';
      t.querySelector('.ga-gn').textContent = a.title;
      logoInto(t.querySelector('.ga-lbox'), a, GLOGO);
      t.style.setProperty('--i', String(Math.min(i, 17)));
      placeGrid(t, i);
      bind(t, 0, i);
      D.grid.appendChild(t);
      return t;
    });
    gridDirty = false;
  }
  function gridPos(i) { return { x: GLEFT + (i % COLS) * (GW + GGAP), y: GTOP + Math.floor(i / COLS) * GPITCH }; }
  function placeGrid(t, i) { var p = gridPos(i); t.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0)'; }

  // Leiste ausmessen und alles platzieren (auch das matte Glas passend zum Hintergrund)
  function measure() {
    if (!D) return;
    var v = vertical(), n = Math.max(1, dockEls.length);
    dims();
    D.root.classList.toggle('v', v);
    D.root.classList.toggle('light', prefs().tint === 'light');
    if (v) geo = { w: Z.t, h: n * Z.slotV + 2 * Z.pad, x: DOCK_L, y: 0 };
    else geo = { w: n * Z.slot + 2 * Z.pad, h: Z.t, x: 0, y: 1080 - DOCK_B - Z.t };
    if (v) geo.y = Math.round((1080 - geo.h) / 2);
    else geo.x = Math.round((1920 - geo.w) / 2);
    var s = D.dock.style;
    s.left = geo.x + 'px'; s.top = geo.y + 'px'; s.width = geo.w + 'px'; s.height = geo.h + 'px'; s.borderRadius = Z.radius + 'px';
    paintDockFrost();
    dockEls.forEach(function (el, i) { placeDock(el, i); });
    var hs = D.hl.style;
    hs.width = (v ? Z.hlWV : Z.hlW) + 'px'; hs.height = (v ? Z.hlHV : Z.hlH) + 'px'; hs.borderRadius = Z.hlR + 'px';
    applyFocus(true);
  }
  function slotOf(i) {
    var z = Z || dims();
    return vertical() ? { x: 0, y: z.pad + i * z.slotV, w: z.t, h: z.slotV } : { x: z.pad + i * z.slot, y: 0, w: z.slot, h: z.t };
  }
  function placeDock(el, i) {
    var sl = slotOf(i), st = el.style;
    st.width = sl.w + 'px'; st.height = sl.h + 'px';
    st.transform = 'translate3d(' + sl.x + 'px,' + sl.y + 'px,0)';
  }

  function updateInputs() {
    var before = menuList.map(function (x) { return x.id; }).join(',');
    buildMenu();
    if (before !== menuList.map(function (x) { return x.id; }).join(',') || menuEls.length !== menuList.length) return false;
    menuList.forEach(function (it, j) {
      if (it.kind !== 'input') return;
      menuEls[j].classList.toggle('off', it.connected === false);
      var dot = menuEls[j].querySelector('.ga-dot');
      if (dot) dot.classList.toggle('on', it.connected === true);
    });
    return true;
  }

  // ------------------------------------------------------------------
  // Mattes Glas: dein Hintergrund, klein weichgezeichnet – einmal pro Bild
  // ------------------------------------------------------------------
  var frostKey = '', frostImg = null, dockFrostKey = '', allFrostKey = '';
  function updateFrost() {
    if (!D) return;
    var url = L.bg.imageUrl(), key = url || 'none:' + L.bg.current();
    if (key === frostKey) return;
    frostKey = key;
    if (!url) { setFrost(null); return; }
    var im = new Image();
    im.onload = function () { if (frostKey === key) setFrost(im); };
    im.onerror = function () { if (frostKey === key) setFrost(null); };
    im.src = url;
  }
  function setFrost(im) {
    frostImg = im;
    dockFrostKey = allFrostKey = '';
    D.root.classList.toggle('frosted', !!im);
    if (!im) return;
    paintDockFrost();
    var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 200); };
    idle(paintAllFrost, { timeout: 3000 });
  }
  // Hintergrund deckungsgleich (wie #bg-image: „cover“ auf 1920 × 1080) in eine Leinwand zeichnen,
  // k = Auflösung, ox/oy = Ausschnitt, grow = etwas größer zeichnen (nur wo es nicht deckungsgleich sein muss)
  function drawCover(x, im, k, ox, oy, blurPx, grow) {
    var iw = im.naturalWidth, ih = im.naturalHeight, s0 = Math.max(1920 / iw, 1080 / ih) * (grow || 1);
    var dw = iw * s0, dh = ih * s0, dx = (1920 - dw) / 2 - ox, dy = (1080 - dh) / 2 - oy;
    x.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in x) x.imageSmoothingQuality = 'high';
    if ('filter' in x) {
      x.filter = 'blur(' + (blurPx * k).toFixed(1) + 'px) saturate(1.12)';
      x.drawImage(im, dx * k, dy * k, dw * k, dh * k);
      x.filter = 'none';
    } else {
      // ohne Canvas-Filter: stark verkleinern und weich wieder strecken
      var cw = x.canvas.width, ch = x.canvas.height, t = document.createElement('canvas');
      t.width = Math.max(2, Math.round(cw / 12)); t.height = Math.max(2, Math.round(ch / 12));
      t.getContext('2d').drawImage(im, dx * k / 12, dy * k / 12, dw * k / 12, dh * k / 12);
      x.drawImage(t, 0, 0, t.width, t.height, 0, 0, cw, ch);
    }
    dither(x);
  }
  // unsichtbares Rauschen (±1,5 Stufen): verhindert Treppen im weichen Verlauf, ohne Körnung zu zeigen
  function dither(x) {
    try {
      var cw = x.canvas.width, ch = x.canvas.height, id = x.getImageData(0, 0, cw, ch), d = id.data;
      for (var i = 0; i < d.length; i += 4) {
        var n = (Math.random() + Math.random() - 1) * 1.5;
        d[i] += n; d[i + 1] += n; d[i + 2] += n;
      }
      x.putImageData(id, 0, 0);
    } catch (e) { /* gesperrt: dann eben ohne */ }
  }
  function paintDockFrost() {
    if (!frostImg || !D || !geo.w) return;
    var key = frostKey + '|' + geo.x + ',' + geo.y + ',' + geo.w + ',' + geo.h;
    if (key === dockFrostKey) return;
    dockFrostKey = key;
    var k = 1, cv = D.frost;
    cv.width = Math.ceil(geo.w * k); cv.height = Math.ceil(geo.h * k);
    cv.style.width = geo.w + 'px'; cv.style.height = geo.h + 'px';
    drawCover(cv.getContext('2d', { alpha: false }), frostImg, k, geo.x, geo.y, 26, 1);
  }
  // Milchglas für eine andere Fläche (Einstellungen, Menüs): Hintergrund deckungsgleich und weich in
  // eine eigene Leinwand; x/y/w/h = Lage der Fläche im Ruhezustand. Einmal pro Bild und Lage.
  function frostInto(el, x, y, w, h) {
    if (!el) return false;
    var cv = el.querySelector('canvas.frost');
    if (!frostImg) { el.classList.remove('frosted'); return false; }
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); x = Math.round(x); y = Math.round(y);
    if (!cv) { cv = document.createElement('canvas'); cv.className = 'frost'; el.insertBefore(cv, el.firstChild); }
    var key = frostKey + '|' + x + ',' + y + ',' + w + ',' + h;
    if (cv.dataset.key !== key) {
      cv.dataset.key = key;
      cv.width = w; cv.height = h;
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      drawCover(cv.getContext('2d', { alpha: false }), frostImg, 1, x, y, 30, 1);
    }
    el.classList.add('frosted');
    return true;
  }
  function paintAllFrost() {
    if (!frostImg || !D || allFrostKey === frostKey) return;
    allFrostKey = frostKey;
    drawCover(D.allCv.getContext('2d', { alpha: false }), frostImg, 0.5, 0, 0, 26, 1.05);
  }

  // ------------------------------------------------------------------
  // Auswahl
  // ------------------------------------------------------------------
  function currentItem() {
    if (S.focus.row === 1) return menuList[S.focus.col] || null;
    return apps()[S.focus.col] || null;
  }
  function clampFocus() {
    if (S.focus.row === 1 && !menuList.length) S.focus = { row: 0, col: 0 };
    if (S.focus.row === 0 && !apps().length && menuList.length) S.focus = { row: 1, col: 0 };
    if (S.focus.row === 1) S.focus.col = clamp(S.focus.col, 0, Math.max(0, menuList.length - 1));
    else S.focus.col = clamp(S.focus.col, 0, Math.max(0, (allOpen ? apps().length : dockN()) - 1));
  }
  function focusedNode() {
    if (S.focus.row === 1) return menuEls[S.focus.col];
    return allOpen ? gridEls[S.focus.col] : dockEls[S.focus.col];
  }

  var decoTimer = null, lastHl = '', hlFlip = false, txtFlip = false, lastLabel = '';
  function applyFocus(instant, dir) {
    if (!D) return;
    clampFocus();
    var n = focusedNode(), prev = S.focusedEl;
    if (prev && prev !== n) { prev.classList.remove('f'); magReset(); }
    if (n) n.classList.add('f');
    S.focusedEl = n;
    var inDock = S.focus.row === 0 && !allOpen && S.focus.col < dockEls.length;
    if (S.focus.row === 0 && !allOpen) lastDock = S.focus.col;
    if (S.focus.row === 1) lastMenu = S.focus.col;
    // Nachbarn der gewählten App wölben sich ein wenig mit
    dockEls.forEach(function (el, i) { el.classList.toggle('nb', inDock && Math.abs(i - S.focus.col) === 1); });
    // helle Fläche in der Leiste: gleitet, dehnt sich unterwegs kurz und ein Lichtstreif läuft darüber
    var z = Z || dims(), v = vertical(), sl = slotOf(clamp(inDock ? S.focus.col : lastDock, 0, Math.max(0, dockEls.length - 1)));
    var hx = v ? (z.t - z.hlWV) / 2 : sl.x + (z.slot - z.hlW) / 2, hy = v ? sl.y + (z.slotV - z.hlHV) / 2 : (z.t - z.hlH) / 2;
    var key = hx + ',' + hy, wasOn = D.hl.classList.contains('on');
    D.hl.classList.toggle('instant', !!instant || !wasOn);
    if (!instant && wasOn && inDock && key !== lastHl) {
      hlFlip = !hlFlip;
      D.hl.classList.remove(hlFlip ? 'sb' : 'sa');
      D.hl.classList.add(hlFlip ? 'sa' : 'sb');
      D.hl.classList.toggle('rev', (dir || 0) < 0);
    }
    lastHl = key;
    hx = Math.round(hx); hy = Math.round(hy);
    D.hl.style.transform = 'translate3d(' + hx + 'px,' + hy + 'px,0)';
    D.hl.classList.toggle('on', inDock);
    D.hl.classList.toggle('mv', !!moving && inDock);
    // Name der App: gleitet mit, neuer Name taucht kurz auf
    var it = currentItem(), labelOn = D.label.classList.contains('on');
    if (inDock && it) {
      if (it.title !== lastLabel) {
        D.labelText.textContent = lastLabel = it.title;
        if (!instant) {
          txtFlip = !txtFlip;
          D.labelText.classList.remove(txtFlip ? 'tb' : 'ta');
          D.labelText.classList.add(txtFlip ? 'ta' : 'tb');
        }
      }
      // Name in einem festen, mittig ausgerichteten Kasten auf ganzen Pixeln (kein translate(-50 %))
      var lx = Math.round(v ? geo.x + geo.w + 26 : geo.x + sl.x + z.slot / 2 - 400), ly = Math.round(v ? geo.y + sl.y + z.slotV / 2 - 15 : geo.y - 58);
      D.label.classList.toggle('instant', !!instant || !labelOn);
      D.label.style.transform = 'translate3d(' + lx + 'px,' + ly + 'px,0)';
      D.label.classList.add('on');
    } else { D.label.classList.remove('on'); lastLabel = ''; }
    if (allOpen) scrollGrid(instant);
    clearTimeout(decoTimer);
    if (instant) decorate();
    else decoTimer = setTimeout(decorate, 140);
  }

  function decorate() {
    var item = currentItem();
    S.accent = item && item.kind === 'app' ? L.itemAccent(item) : null;
    if (L.wled) L.wled.color(S.accent);
  }

  var gridY = -1;
  function scrollGrid(instant) {
    var rows = Math.ceil(apps().length / COLS), r = S.focus.row === 0 ? Math.floor(S.focus.col / COLS) : 0;
    var maxTop = Math.max(0, GTOP + rows * GPITCH + 40 - 1080);
    var y = clamp(GTOP + r * GPITCH - 380, 0, maxTop);
    if (y === gridY) return;
    gridY = y;
    D.grid.classList.toggle('instant', !!instant);
    D.grid.style.transform = y ? 'translate3d(0,' + (-y) + 'px,0)' : '';
  }

  // ------------------------------------------------------------------
  // Navigation
  // ------------------------------------------------------------------
  function move(dx, dy) {
    S.userMoved = true;
    magReset();
    if (moving) { moveApp(dx, dy); return; }
    if (allOpen) { gridMove(dx, dy); return; }
    var v = vertical();
    if (S.focus.row === 0) {
      var along = v ? dy : dx;
      if (along) {
        var j = S.focus.col + along;
        if (j < 0 || j >= dockN()) return bump(along);
        S.focus.col = j;
        applyFocus(false, along);
        return;
      } else if ((!v && dy < 0) || (v && dx > 0)) {
        if (!menuList.length) return;
        S.focus = { row: 1, col: clamp(lastMenu, 0, menuList.length - 1) };
      } else if (!v && dy > 0) {
        openAll();
        return;
      } else return;
    } else {
      var a2 = v ? dy : dx;
      if (a2) {
        var k = S.focus.col + a2;
        if (k < 0 || k >= menuList.length) return bump(a2);
        S.focus.col = k;
      } else if ((!v && dy > 0) || (v && dx < 0)) {
        if (!dockN()) return;
        S.focus = { row: 0, col: clamp(lastDock, 0, dockN() - 1) };
      } else return;
    }
    applyFocus(false);
  }

  function gridMove(dx, dy) {
    var n = apps().length, i = S.focus.col;
    if (dx) {
      var j = i + dx;
      if (j < 0 || j >= n || Math.floor(j / COLS) !== Math.floor(i / COLS)) return bump(dx);
      S.focus.col = j;
    } else if (dy < 0) {
      if (i < COLS) { closeAll(); return; }
      S.focus.col = i - COLS;
    } else if (dy > 0) {
      var last = Math.floor((n - 1) / COLS);
      if (Math.floor(i / COLS) >= last) return bump(1);
      S.focus.col = Math.min(n - 1, i + COLS);
    }
    applyFocus(false);
  }

  function bump(dir) {
    var n = focusedNode();
    if (!n) return;
    n.classList.remove('bump-a', 'bump-b');
    void n.offsetWidth;
    n.classList.add(dir < 0 ? 'bump-a' : 'bump-b');
  }

  // ------------------------------------------------------------------
  // Alle Apps
  // ------------------------------------------------------------------
  function openAll(col) {
    if (!apps().length) return;
    if (gridDirty) buildGrid();
    paintAllFrost();
    allOpen = true;
    if (S.focusedEl) S.focusedEl.classList.remove('f');
    S.focusedEl = null;
    S.focus = { row: 0, col: col != null ? col : (S.focus.row === 0 ? S.focus.col : 0) };
    D.all.hidden = false;
    D.root.classList.add('all');
    D.all.classList.remove('enter');
    void D.all.offsetWidth;
    D.all.classList.add('in', 'enter');
    clearTimeout(openAll.t);
    openAll.t = setTimeout(function () { D.all.classList.remove('enter'); }, 1100);
    gridY = -1;
    applyFocus(true);
  }
  function closeAll(instant) {
    if (!allOpen) return;
    allOpen = false;
    D.root.classList.remove('all');
    D.all.classList.remove('in');
    if (S.focusedEl) S.focusedEl.classList.remove('f');
    S.focusedEl = null;
    var c = S.focus.row === 0 ? S.focus.col : lastDock;
    S.focus = { row: 0, col: c < dockN() ? c : clamp(lastDock, 0, Math.max(0, dockN() - 1)) };
    if (instant) D.all.hidden = true;
    else setTimeout(function () { if (!allOpen) D.all.hidden = true; }, 260);
    applyFocus(!!instant);
  }

  // ------------------------------------------------------------------
  // Verschieben (OK lange drücken → Verschieben)
  // ------------------------------------------------------------------
  function startMove(app) {
    var i = apps().indexOf(app);
    if (i < 0) return;
    if (!allOpen && i >= dockN()) openAll(i);
    moving = app.id;
    S.focus = { row: 0, col: i };
    D.root.classList.add('moving');
    applyFocus(false);
    L.toast('Mit den Pfeiltasten verschieben · OK legt ab', 3200);
  }
  function moveApp(dx, dy) {
    var list = apps(), ids = list.map(function (a) { return a.id; }), i = ids.indexOf(moving);
    if (i < 0) { endMove(); return; }
    var step, j;
    if (allOpen) {
      step = dx + dy * COLS;
      j = i + step;
      if (dx && Math.floor(j / COLS) !== Math.floor(i / COLS)) return bump(dx);
      if (j < 0 || j >= ids.length) return bump(step);
    } else {
      step = vertical() ? dy : dx;
      if (!step) return bump(dx || dy);
      j = i + step;
      if (j < 0 || j >= dockN()) return bump(step);
    }
    ids.splice(i, 1);
    ids.splice(j, 0, moving);
    L.prefs.order = ids;
    L.savePrefs();
    L.data.rebuild();
    buildMenu();
    // Elemente mitnehmen statt neu bauen: sie gleiten an ihren neuen Platz
    var byId = {};
    list.forEach(function (a, k) { byId[a.id] = { d: dockEls[k], g: gridEls[k] }; });
    var now = apps();
    if (allOpen) {
      gridEls = now.map(function (a) { return byId[a.id].g; });
      gridEls.forEach(function (t, k) { placeGrid(t, k); rebind(t, 0, k); });
      gridDirty = false;
      D.items.textContent = '';
      dockEls = now.slice(0, maxDock()).map(function (a, k) { var n = makeDockItem(a, k); D.items.appendChild(n); return n; });
      dockEls.forEach(function (el, k) { placeDock(el, k); });
    } else {
      dockEls = now.slice(0, maxDock()).map(function (a) { return byId[a.id].d; });
      dockEls.forEach(function (el, k) { placeDock(el, k); rebind(el, 0, k); });
      gridDirty = true;
    }
    S.focus = { row: 0, col: j };
    applyFocus(false);
  }
  function endMove() {
    if (!moving) return false;
    moving = null;
    D.root.classList.remove('moving');
    applyFocus(false);
    L.toast('Abgelegt');
    if (L.backend) L.backend.writeApps();
    return true;
  }

  // ------------------------------------------------------------------
  // Zeiger (Magic Remote): Auswahl folgt, Klick startet
  // ------------------------------------------------------------------
  function bind(node, row, col) {
    rebind(node, row, col);
    node.addEventListener('mouseenter', function () {
      if (S.mode !== 'home' || moving) return;
      var r = +node.dataset.row, c = +node.dataset.col;
      if (r === 0 && !allOpen && c >= dockN()) return;
      if (S.focus.row === r && S.focus.col === c) return;
      S.focus = { row: r, col: c };
      S.userMoved = true;
      applyFocus(false);
    });
    node.addEventListener('click', function () {
      if (S.mode !== 'home') return;
      if (moving) { endMove(); return; }
      S.focus = { row: +node.dataset.row, col: +node.dataset.col };
      applyFocus(false);
      activate(currentItem());
    });
  }
  function rebind(node, row, col) { node.dataset.row = String(row); node.dataset.col = String(col); }

  // Magnetischer Zeiger: das gewählte Logo (und die helle Fläche) lehnt sich ein paar Pixel zum
  // Magic-Remote-Zeiger hin – höchstens einmal pro Bild, nur transform über CSS-Variablen
  var magEv = null, magRaf = 0, magEl = null;
  function onPointer(e) {
    if (!active) return;
    magEv = e;
    if (!magRaf) magRaf = requestAnimationFrame(magFrame);
  }
  function magFrame() {
    magRaf = 0;
    var e = magEv, n = S.focusedEl;
    if (!e || !n || S.mode !== 'home' || moving || !document.body.classList.contains('anim')) { magReset(); return; }
    var r = n.getBoundingClientRect();
    if (!r.width) { magReset(); return; }
    var mx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), my = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    if (Math.abs(mx) > 1.2 || Math.abs(my) > 1.2) { magReset(); return; }
    if (magEl && magEl !== n) magReset();
    magEl = n;
    var x = clamp(mx, -1, 1).toFixed(3), y = clamp(my, -1, 1).toFixed(3);
    n.classList.add('mag');
    n.style.setProperty('--mx', x); n.style.setProperty('--my', y);
    if (n.classList.contains('ga-di')) {
      D.hl.classList.add('mag');
      D.hl.style.setProperty('--mx', x); D.hl.style.setProperty('--my', y);
    }
  }
  function magReset() {
    if (magEl) { magEl.classList.remove('mag'); magEl.style.removeProperty('--mx'); magEl.style.removeProperty('--my'); magEl = null; }
    if (D) { D.hl.classList.remove('mag'); D.hl.style.removeProperty('--mx'); D.hl.style.removeProperty('--my'); }
  }

  // Mausrad der Magic Remote: blättert durch Leiste, Menü und Raster
  var wheelAcc = 0, wheelAt = 0;
  function onWheel(e) {
    if (!active || S.mode !== 'home' || moving) return;
    var now = Date.now();
    if (now - wheelAt > 450) wheelAcc = 0;
    wheelAcc += e.deltaY || e.deltaX || 0;
    if (Math.abs(wheelAcc) < 40 || now - wheelAt < 110) return;
    var d = wheelAcc > 0 ? 1 : -1;
    wheelAcc = 0; wheelAt = now;
    S.userMoved = true;
    if (allOpen) { if (d < 0 && S.focus.col < COLS) { bump(-1); return; } gridMove(0, d); return; }
    var v = vertical(), menuV = v && S.focus.row === 1;
    move(v || menuV ? 0 : d, v || menuV ? d : 0);
  }

  // OK: das Logo gibt kurz nach, als würde man es antippen
  function press(n) {
    if (!n) return;
    n.classList.remove('press');
    void n.offsetWidth;
    n.classList.add('press');
    setTimeout(function () { n.classList.remove('press'); }, 400);
  }

  // ------------------------------------------------------------------
  // Starten, Menüs
  // ------------------------------------------------------------------
  // Liefert ein Promise (true = gestartet)
  function launch(id, title, quiet) {
    if (!Luna.available()) {
      L.toast('Vorschau: würde „' + title + '“ öffnen');
      return Promise.resolve(false);
    }
    if (!quiet) L.toast('„' + title + '“ wird geöffnet …');
    return Luna.call('luna://com.webos.applicationManager/launch', { id: id })
      .catch(function () {
        return Luna.exec('luna-send -n 1 luna://com.webos.applicationManager/launch ' + Luna.shq(JSON.stringify({ id: id })));
      })
      .then(function () { return true; })
      .catch(function () { L.toast('„' + title + '“ konnte nicht geöffnet werden'); return false; });
  }
  function activate(item) {
    if (moving) { endMove(); return; }
    if (!item) return;
    if (item.id === 'allapps') { openAll(0); return; }
    if (item.id === 'bg') { L.ui.openSettings('look', 'Hintergrund'); return; }
    var fromGrid = allOpen && item.kind === 'app';
    press(S.focusedEl);
    if (item.kind === 'app' || item.kind === 'input') launch(item.id, item.title);
    else if (item.id === 'settings') launch('com.palm.app.settings', 'Einstellungen');
    else if (item.id === 'customize') L.ui.openSettings();
    // nach dem Start einer App aus dem Raster: bei der Rückkehr wieder die Leiste
    if (fromGrid) setTimeout(function () { closeAll(true); }, 700);
  }
  function longPress(item) {
    if (moving || !item) return;
    if (item.id === 'allapps' || item.id === 'bg') { activate(item); return; }
    if (item.kind === 'app') L.ui.openAppMenu(item);
    else if (item.kind === 'input') L.ui.openInputMenu(item);
    else if (item.id === 'customize') L.ui.openSettings();
  }
  function focusById(row, id) {
    var list = row === 1 ? menuList : apps();
    var i = list.findIndex(function (x) { return x.id === id; });
    if (i >= 0) S.focus = { row: row, col: i };
  }
  function rerender(keepId) {
    var row = S.focus.row;
    L.data.rebuild();
    renderRows();
    if (keepId) focusById(row, keepId);
    applyFocus(true);
  }
  // Leiste umgestellt (unten/links, Glas): neu aufbauen – links passen weniger Apps
  function relayout() { if (D) { renderRows(); applyFocus(true); } }
  function goFirst(row) {
    if (endMove()) return;
    if (allOpen) { closeAll(); if (row === 0) return; }
    buildMenu();
    if (row === 1 && menuList.length) S.focus = { row: 1, col: 0 };
    else S.focus = { row: apps().length ? 0 : 1, col: 0 };
    applyFocus(true);
  }
  function overlay(el) {
    if (!D) return;
    D.root.classList.toggle('modal', !!el);
  }
  var logoSig = '';
  function refreshLogos() {
    var sig = L.logos.signature();
    if (sig === logoSig) return;
    logoSig = sig;
    dockEls.forEach(function (el, i) { var b = el.querySelector('.ga-lbox'); if (b && apps()[i]) logoInto(b, apps()[i], dockLogo()); });
    if (allOpen) buildGrid(); else gridDirty = true;
  }
  function visibleImages() {
    return apps().slice(0, maxDock()).map(function (a) { return L.logos.image(L.logos.sourceOf(a)); }).filter(Boolean);
  }

  function enter() {
    ensureDom();
    active = true;
    adopt();
    D.root.hidden = false;
    logoSig = L.logos.signature();
    updateFrost();
  }

  L.galerie = {
    renderRows: renderRows, updateInputs: updateInputs, measure: measure, applyFocus: applyFocus, decorate: decorate,
    currentItem: currentItem, tileEl: function (row, col) { return row === 1 ? menuEls[col] : dockEls[col]; },
    move: move, activate: activate, longPress: longPress, launch: launch, focusById: focusById, rerender: rerender,
    relayout: relayout, goFirst: goFirst,
    onPointer: onPointer, pointerIdle: magReset, magReset: magReset,
    refreshInfo: refreshLogos, visibleImages: visibleImages,
    onBg: function () { if (active) updateFrost(); }, startMove: startMove, moving: function () { return moving; },
    overlay: overlay, enter: enter, onVisible: function () {}, frost: frostInto,
    allOpen: function () { return allOpen; }, openAll: openAll, closeAll: closeAll, menu: function () { return menuList; },
    maxDock: maxDock, scale: function () { return (Z || dims()).s; }, geom: function () { return Z || dims(); }
  };

})(window.Lumen);
