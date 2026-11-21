/*
 * Lumen – Darstellung „Glas“: eigener Aufbau der Startseite.
 *
 *   Bühne     bildschirmfüllend: Bild der gewählten App (letzter Bildschirm / eigenes Bild)
 *             oder dein Hintergrund; links darüber Kategorie, Name und „Zuletzt geöffnet“
 *   Dock      die ersten sechs Apps auf einer geraden Glasplatte. Die gewählte App hebt sich
 *             heraus: größer, Glaskante, Lichtreflex, Schein in ihrer Farbe, weicher Schatten
 *   Leiste    eine Glasleiste: Eingänge linksbündig, TV-Einstellungen und Anpassen rechtsbündig,
 *             dazwischen ein Trennstrich. Die Auswahl ist eine helle Glaspille, die von Eintrag
 *             zu Eintrag fließt
 *   Raster    alle weiteren Apps in Reihen zu sechst (unter der Leiste, beim Blättern)
 *   Uhr       Glaskapsel oben rechts, Begrüßung oben links
 *   Zeiger    mit der Magic Remote: eine klare Linse folgt dem Zeiger und bricht, was darunter
 *             liegt, mit Regenbogensaum; Glaskanten in der Nähe fangen das Licht
 *
 * Glas und Bühne zeichnet glassfx.js (WebGL), die Linse ist ein CSS-backdrop-filter mit SVG-
 * Verschiebung (bricht auch die Kacheln darunter). Ohne WebGL bleibt alles bedienbar.
 *
 * Die Auswahl bleibt im gemeinsamen Modell S.focus (Reihe 0 = Apps in Reihenfolge, Reihe 1 =
 * Eingänge und Aktionen). Dieses Modul bietet dieselben Funktionen wie home.js (L.home) und
 * wird beim Umschalten an dessen Stelle gesetzt (L.layout).
 */
(function (L) {
  'use strict';
  var S = L.S, clamp = L.clamp;

  // ------------------------------------------------------------------
  // Maße (1920 × 1080)
  // ------------------------------------------------------------------
  var SIDE = 112, COLS = 6, GAPX = 36;
  var TW = Math.floor((1920 - 2 * SIDE - (COLS - 1) * GAPX) / COLS);    // 252
  var TH = Math.round(TW * 0.625);                                       // 158 (16:10)
  var DOCK_Y = 682, PAD = 22;
  var PLATE = { x: SIDE - PAD, y: DOCK_Y - PAD, w: COLS * TW + (COLS - 1) * GAPX + 2 * PAD, h: TH + 2 * PAD, r: 44 };
  var BAR = { x: PLATE.x, y: 908, w: PLATE.w, h: 76, r: 38 };
  var ITEM_H = 60, ITEM_PAD = 8;
  var GRID_Y = 1190, PITCH = TH + 88, GRID_FOCUS_Y = 260, FADE_TOP = 150;
  var CLOCK_Y = 54, CLOCK_H = 60;

  // Glas-Stärken (Anpassen → Darstellung → Glas)
  var LOOKS = {
    clear: { trans: 0.93, frost: 0.38, refr: 40, disp: 0.30 },
    regular: { trans: 0.87, frost: 0.70, refr: 34, disp: 0.24 },
    frosted: { trans: 0.80, frost: 0.94, refr: 26, disp: 0.18 }
  };
  function look() { return LOOKS[(L.prefs.glass || {}).look] || LOOKS.regular; }
  function stageMode() { return (L.prefs.glass || {}).stage || 'app'; }

  var D = null;
  var tiles = [], items = [], itemRects = [], sepEl = null, clockRect = null;
  var active = false, glOk = false, moving = null;

  // ------------------------------------------------------------------
  // Federn: Seite, Glaspille, Glasplatte unter Menüs, Zeiger – eine Schleife, damit Glas
  // und Seite im selben Bild stehen
  // ------------------------------------------------------------------
  function Spring(x, k, z) { this.x = x; this.v = 0; this.t = x; this.k = k || 230; this.z = z || 0.86; }
  Spring.prototype.step = function (dt) {
    if (this.x === this.t && !this.v) return false;
    var n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n, c = 2 * Math.sqrt(this.k) * this.z;
    for (var i = 0; i < n; i++) {
      var a = -this.k * (this.x - this.t) - c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.x - this.t) < 0.05 && Math.abs(this.v) < 0.5) { this.x = this.t; this.v = 0; return false; }
    return true;
  };
  Spring.prototype.to = function (t, k) { this.t = t; if (k) this.k = k; };
  Spring.prototype.jump = function (t) { this.x = this.t = t; this.v = 0; };

  var scroll = new Spring(0, 170, 0.92);
  var pill = { l: new Spring(0), r: new Spring(0), a: new Spring(0, 200, 1) };
  var modal = { kind: '', rect: null, a: new Spring(0, 200, 1) };
  var ptr = { x: new Spring(960, 520, 0.9), y: new Spring(540, 520, 0.9), a: new Spring(0, 140, 1), idle: 0 };
  var springs = [scroll, pill.l, pill.r, pill.a, modal.a, ptr.x, ptr.y, ptr.a];

  // Leistungswächter: Schafft der Fernseher beim Bewegen keine ~40 Bilder pro Sekunde, rechnet das
  // Glas mit weniger Pixeln (die Grafik streckt es auf Bildschirmgröße). Gemerkt fürs nächste Mal.
  var QKEY = 'lumen.glscale', perf = { list: [] };
  function loadScale() { var v = 1; try { v = parseFloat(localStorage.getItem(QKEY)) || 1; } catch (e) { /* egal */ } return v; }
  function notePerf(ms) {
    if (!glOk || !L.gfx.ok()) return;
    if (ms > 120) { perf.list = []; return; }
    perf.list.push(ms);
    if (perf.list.length < 36) return;
    var a = perf.list.slice().sort(function (x, y) { return x - y; }), med = a[a.length >> 1];
    perf.list = [];
    var cur = L.gfx.scale();
    if (med > 25 && cur > 0.67) {
      var nx = cur > 0.9 ? 0.834 : 0.667;
      L.gfx.scale(nx);
      try { localStorage.setItem(QKEY, String(nx)); } catch (e) { /* egal */ }
      if (L.timing && L.timing.note) L.timing.note('Glas sparsamer (' + Math.round(nx * 100) + ' %)');
    }
  }

  var raf = 0, last = 0;
  function kick() {
    if (raf || !active) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = 0;
    if (!active) return;
    if (last) notePerf(now - last);
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    var busy = false;
    for (var i = 0; i < springs.length; i++) if (springs[i].step(dt)) busy = true;
    applyScroll();
    applyLens();
    if (glOk && L.gfx.ok()) { if (L.gfx.draw(scene(), Date.now())) busy = true; }
    if (busy) raf = requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------
  // DOM
  // ------------------------------------------------------------------
  function ensureDom() {
    if (D) return;
    var root = document.createElement('div');
    root.id = 'gl';
    root.innerHTML =
      '<canvas id="gl-cv" width="1920" height="1080"></canvas>' +
      '<div id="gl-fb"><div class="gl-fb-a"></div><div class="gl-fb-b"></div></div>' +
      '<div id="gl-top"></div>' +
      '<div id="gl-clockbg" class="gl-css"></div>' +
      '<div id="gl-page">' +
      '  <div id="gl-info"><div class="gl-over"></div><div class="gl-title"></div><div class="gl-meta"></div></div>' +
      '  <div id="gl-plate" class="gl-css"></div>' +
      '  <div id="gl-barbg" class="gl-css"></div>' +
      '  <div id="gl-tiles"></div>' +
      '  <div id="gl-bar"></div>' +
      '  <div id="gl-hint">Weitere Apps<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></div>' +
      '  <div id="gl-more">Weitere Apps</div>' +
      '</div>' +
      '<div id="gl-lens"></div>';
    var before = document.getElementById('settings');
    document.body.insertBefore(root, before);
    D = {
      root: root, cv: root.querySelector('#gl-cv'), fb: root.querySelector('#gl-fb'),
      fbA: root.querySelector('.gl-fb-a'), fbB: root.querySelector('.gl-fb-b'),
      top: root.querySelector('#gl-top'), clockbg: root.querySelector('#gl-clockbg'),
      page: root.querySelector('#gl-page'), info: root.querySelector('#gl-info'),
      over: root.querySelector('.gl-over'), title: root.querySelector('.gl-title'), meta: root.querySelector('.gl-meta'),
      plate: root.querySelector('#gl-plate'), barbg: root.querySelector('#gl-barbg'), tiles: root.querySelector('#gl-tiles'),
      bar: root.querySelector('#gl-bar'), hint: root.querySelector('#gl-hint'), more: root.querySelector('#gl-more'),
      lens: root.querySelector('#gl-lens')
    };
    place(D.plate, PLATE);
    place(D.barbg, BAR);
    D.more.style.top = (GRID_Y - 58) + 'px';
    glOk = L.gfx.init(D.cv);
    if (glOk) L.gfx.scale(loadScale());
    document.body.classList.toggle('gl-nogl', !glOk);
    L.gfx.on(function (ev) {
      if (ev === 'lost') { document.body.classList.add('gl-nogl'); fbStage(); }
      if (ev === 'restored') { document.body.classList.toggle('gl-nogl', !L.gfx.ok()); stageNow(true); }
      kick();
    });
    lensSetup();
  }
  function place(el, r) {
    var s = el.style;
    s.left = r.x + 'px'; s.top = r.y + 'px'; s.width = r.w + 'px'; s.height = r.h + 'px';
  }

  // Begrüßung und Uhr wandern beim Umschalten mit (sie werden von greet.js / main.js gefüllt)
  var homeSlots = null;
  function adopt() {
    var g = document.getElementById('greet'), t = document.getElementById('time');
    if (!homeSlots) homeSlots = { parent: g.parentNode };
    D.top.appendChild(g);
    D.top.appendChild(t);
  }
  function release() {
    if (!homeSlots) return;
    var g = document.getElementById('greet'), t = document.getElementById('time');
    homeSlots.parent.insertBefore(g, homeSlots.parent.firstChild);
    homeSlots.parent.appendChild(t);
  }

  // ------------------------------------------------------------------
  // Positionen
  // ------------------------------------------------------------------
  function apps() { return S.rows[0].items; }
  function acts() { return S.rows[1].items; }
  function dockN() { return Math.min(COLS, apps().length); }
  function slot(i) {
    if (i < COLS) return { x: SIDE + i * (TW + GAPX), y: DOCK_Y, dock: true };
    var g = i - COLS, r = Math.floor(g / COLS), c = g % COLS;
    return { x: SIDE + c * (TW + GAPX), y: GRID_Y + r * PITCH, dock: false };
  }
  function gridRows() { return Math.max(0, Math.ceil((apps().length - COLS) / COLS)); }

  // ------------------------------------------------------------------
  // Kacheln
  // ------------------------------------------------------------------
  function makeTile(item, i) {
    var t = document.createElement('div');
    t.className = 'gt';
    t.innerHTML = '<div class="gt-glow"></div><div class="gt-sh"></div>' +
      '<div class="gt-face"><img class="gt-icon" alt="" decoding="async"><div class="gt-gloss"></div><div class="gt-rim"></div></div>' +
      '<div class="gt-label"></div>';
    t.querySelector('.gt-label').textContent = item.title;
    var face = t.querySelector('.gt-face'), img = t.querySelector('.gt-icon');
    paintFace(face, item, t);
    glowOf(t, item);
    if (item.iconSrc) {
      img.onload = function () {
        if (!S.colors[item.id]) {
          var sampled = L.sampleColors(img);
          if (sampled) { S.colors[item.id] = sampled; L.data.saveCache(); }
        }
        paintFace(face, item, t);
        glowOf(t, item);
        var c = S.colors[item.id], cv = c && c.bg ? bleed(img) : null;
        if (cv) { cv.className = 'gt-icon gt-bleed ready'; face.replaceChild(cv, img); }
        else img.classList.add('ready');
      };
      img.onerror = function () { img.remove(); face.insertBefore(letter(item.title), face.firstChild); };
      img.src = item.iconSrc;
    } else {
      img.remove();
      face.insertBefore(letter(item.title), face.firstChild);
    }
    bindPointer(t, 0, i);
    return t;
  }
  // Symbol mit eigenem Hintergrund: Symbol in voller Höhe, seine äußersten Spalten nach links und
  // rechts verlängert – so geht es nahtlos in die Kachelbreite über (auch bei Verläufen)
  function bleed(img) {
    try {
      var nw = img.naturalWidth, nh = img.naturalHeight;
      if (!nw || !nh) return null;
      var W2 = TW * 2, H2 = TH * 2, iw = Math.round(nw * H2 / nh), x0 = Math.round((W2 - iw) / 2);
      if (iw >= W2) return null;
      var cv = document.createElement('canvas');
      cv.width = W2; cv.height = H2;
      var x = cv.getContext('2d');
      x.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in x) x.imageSmoothingQuality = 'high';
      var e = Math.min(2, nw >> 6);           // Randspalte etwas innen: kantengeglättete Ränder nicht strecken
      x.drawImage(img, e, 0, 1, nh, 0, 0, x0 + 2, H2);
      x.drawImage(img, nw - 1 - e, 0, 1, nh, x0 + iw - 2, 0, W2 - x0 - iw + 2, H2);
      x.drawImage(img, x0, 0, iw, H2);
      return cv;
    } catch (e) { return null; }
  }
  // Schein unter der gewählten Kachel in der Farbe der App
  function glowOf(tile, item) {
    var c = L.itemAccent(item) || L.DEFAULT_ACCENT;
    var g = L.mix(c, [255, 255, 255], 0.12).map(Math.round);
    tile.style.setProperty('--glow', 'rgba(' + g[0] + ',' + g[1] + ',' + g[2] + ',0.55)');
  }
  function letter(title) {
    var s = document.createElement('div');
    s.className = 'gt-letter';
    s.textContent = (title || '?').trim().charAt(0).toUpperCase();
    return s;
  }
  function paintFace(face, item, tile) {
    if (L.classic) return L.classic.paintFace(face, item, tile);
  }

  function makeItem(it, j) {
    var c = document.createElement('div');
    c.className = 'gb' + (it.kind === 'action' ? ' act' : '');
    c.innerHTML = L.svg(it.glyph, 'plain') + '<span class="gb-t"></span>' +
      (it.kind === 'input' ? '<i class="gb-dot' + (it.connected === true ? ' on' : '') + '"></i>' : '');
    c.querySelector('.gb-t').textContent = it.title;
    bindPointer(c, 1, j);
    return c;
  }

  function renderRows() {
    ensureDom();
    var list = apps();
    D.tiles.textContent = '';
    tiles = [];
    if (!S.loaded && !list.length) {
      for (var k = 0; k < COLS; k++) {
        var sk = document.createElement('div');
        sk.className = 'gt skel';
        var s0 = slot(k);
        sk.style.left = s0.x + 'px'; sk.style.top = s0.y + 'px';
        sk.innerHTML = '<div class="gt-face"></div>';
        D.tiles.appendChild(sk);
      }
    }
    list.forEach(function (a, i) {
      var t = makeTile(a, i), s = slot(i);
      t.style.left = s.x + 'px';
      t.style.top = s.y + 'px';
      if (!s.dock) t.classList.add('grid');
      D.tiles.appendChild(t);
      tiles.push(t);
    });
    D.bar.textContent = '';
    items = acts().map(function (it, j) { var c = makeItem(it, j); D.bar.appendChild(c); return c; });
    sepEl = document.createElement('div');
    sepEl.className = 'gb-sep';
    D.bar.appendChild(sepEl);
    D.more.hidden = list.length <= COLS;
    D.hint.hidden = list.length <= COLS;
    lastFade = ''; lastSy = -1;
    measure();
    S.focusedEl = null;
  }

  // Leiste: Eingänge von links, Aktionen von rechts, Trennstrich mittig in der Lücke
  function measure() {
    if (!D) return;
    var list = acts(), ws = items.map(function (c) { return Math.ceil(c.offsetWidth) || 180; });
    var left = [], right = [];
    list.forEach(function (it, j) { (it.kind === 'action' ? right : left).push(j); });
    var x = BAR.x + ITEM_PAD, y = BAR.y + (BAR.h - ITEM_H) / 2;
    itemRects = [];
    left.forEach(function (j) { itemRects[j] = { x: x, y: y, w: ws[j], h: ITEM_H, r: ITEM_H / 2 }; x += ws[j] + 4; });
    var leftEnd = x - 4, xr = BAR.x + BAR.w - ITEM_PAD;
    for (var i = right.length - 1; i >= 0; i--) {
      var j = right[i];
      xr -= ws[j];
      itemRects[j] = { x: xr, y: y, w: ws[j], h: ITEM_H, r: ITEM_H / 2 };
      xr -= 4;
    }
    var rightStart = xr + 4;
    if (rightStart < leftEnd + 30) {            // passt nicht: Aktionen direkt anhängen
      x = leftEnd + 30;
      right.forEach(function (j) { itemRects[j].x = x; x += ws[j] + 4; });
      rightStart = itemRects[right[0]] ? itemRects[right[0]].x : x;
    }
    items.forEach(function (c, j) { var r = itemRects[j]; c.style.left = r.x + 'px'; c.style.top = r.y + 'px'; });
    if (sepEl) {
      sepEl.hidden = !left.length || !right.length;
      sepEl.style.left = Math.round((leftEnd + rightStart) / 2 - 1) + 'px';
      sepEl.style.top = (BAR.y + (BAR.h - 36) / 2) + 'px';
    }
    var t = document.getElementById('time');
    if (t && t.parentNode === D.top) {
      var w = Math.ceil(t.offsetWidth) || 280;
      clockRect = { x: 1920 - SIDE - w, y: CLOCK_Y, w: w, h: CLOCK_H, r: CLOCK_H / 2 };
      place(D.clockbg, clockRect);
    }
    if (S.focus.row === 1) aimPill(true, 0);
    kick();
  }

  function updateInputs() {
    var list = acts();
    if (items.length !== list.length) return false;
    list.forEach(function (it, j) {
      var d = items[j].querySelector('.gb-dot');
      if (d) d.classList.toggle('on', it.connected === true);
    });
    if (S.focus.row === 1) updateInfo();
    return true;
  }

  // ------------------------------------------------------------------
  // Auswahl
  // ------------------------------------------------------------------
  function currentItem() {
    var r = S.rows[S.focus.row];
    return r ? r.items[S.focus.col] : null;
  }
  function clampFocus() {
    if (!S.rows[S.focus.row] || !S.rows[S.focus.row].items.length) S.focus.row = apps().length ? 0 : 1;
    var n = S.rows[S.focus.row].items.length;
    S.focus.col = clamp(S.focus.col, 0, Math.max(0, n - 1));
  }
  function focusedNode() { return S.focus.row === 0 ? tiles[S.focus.col] : items[S.focus.col]; }
  function vrow() {
    if (S.focus.row === 1) return 'bar';
    return S.focus.col < COLS ? 'dock' : Math.floor((S.focus.col - COLS) / COLS);
  }

  var stageTimer = null, decoTimer = null, lastMove = 0;
  function applyFocus(instant, dir) {
    if (!D) return;
    clampFocus();
    var n = focusedNode(), now = Date.now(), rapid = !instant && now - lastMove < 170;
    lastMove = now;
    if (S.focusedEl && S.focusedEl !== n) S.focusedEl.classList.remove('f', 'lit');
    if (n) n.classList.add('f');
    S.focusedEl = n;
    var vr = vrow(), target = 0;
    if (typeof vr === 'number') {
      var maxS = Math.max(0, GRID_Y + (gridRows() - 1) * PITCH + TH + 120 - 1080);
      target = clamp(GRID_Y + vr * PITCH - GRID_FOCUS_Y, 0, Math.max(maxS, GRID_Y - GRID_FOCUS_Y));
    }
    if (instant) scroll.jump(target); else scroll.to(target);
    aimPill(instant, dir);
    updateInfo(instant);
    clearTimeout(decoTimer);
    if (instant) decorate(true);
    else decoTimer = setTimeout(function () { decorate(false); }, rapid ? 200 : 140);
    kick();
  }

  // Helle Glaspille hinter dem gewählten Eintrag der Leiste. Die führende Kante läuft voraus,
  // die hintere folgt – die Pille zieht sich kurz lang und fließt in die neue Form.
  var lastItem = 0;
  function aimPill(instant, dir) {
    var on = S.focus.row === 1;
    var j = on ? S.focus.col : clamp(lastItem, 0, Math.max(0, itemRects.length - 1));
    if (on) lastItem = j;
    var r = itemRects[j];
    if (!r) return;
    if (instant || pill.a.x < 0.02) { pill.l.jump(r.x); pill.r.jump(r.x + r.w); }
    else {
      pill.l.to(r.x, dir < 0 ? 420 : 170);
      pill.r.to(r.x + r.w, dir > 0 ? 420 : 170);
    }
    if (instant) pill.a.jump(on ? 1 : 0); else pill.a.to(on ? 1 : 0);
  }

  // Seite verschieben, Reihen oben ausblenden
  var lastSy = -1, lastFade = '';
  function applyScroll() {
    var sy = scroll.x;
    if (sy !== lastSy) {
      lastSy = sy;
      D.page.style.transform = Math.abs(sy) >= 0.5 ? 'translate3d(0,' + (-sy).toFixed(1) + 'px,0)' : '';
      var k = clamp((sy - 60) / 420, 0, 1);
      D.info.style.opacity = String(1 - clamp(sy / 260, 0, 1));
      if (!glOk || !L.gfx.ok()) D.fb.style.opacity = String(1 - k * 0.55);
    }
    var fade = [], st = scroll.t;
    for (var i = 0; i < tiles.length; i++) {
      var top = slot(i).y - st;
      if (top < FADE_TOP || top > 1080) fade.push(i);
    }
    var key = fade.join(',') + '|' + (st > 0 ? 1 : 0);
    if (key !== lastFade) {
      lastFade = key;
      for (var j = 0; j < tiles.length; j++) tiles[j].classList.toggle('away', fade.indexOf(j) >= 0);
      D.bar.classList.toggle('away', BAR.y - st < FADE_TOP);
      D.more.classList.toggle('on', st > 200);
      D.hint.classList.toggle('off', st > 0);
    }
  }

  // ------------------------------------------------------------------
  // Glas-Szene für glassfx.js
  // ------------------------------------------------------------------
  function scene() {
    var sy = scroll.x, lk = look(), groups = [];
    var k = clamp((sy - 60) / 420, 0, 1), m = modal.rect ? modal.a.x : 0, keep = 1 - m;
    var base = { bevel: 28, refr: lk.refr, disp: lk.disp, frost: lk.frost, trans: lk.trans, tc: [0.92, 0.94, 1.0],
      sat: 1.5, spec: 1.0, sheen: 0.07, iri: 0.65, shadow: 0.2, shy: 16, shb: 30 };
    function g(o) { var r = {}; for (var a in base) r[a] = base[a]; for (var b in o) r[b] = o[b]; return r; }
    if (apps().length || !S.loaded) {
      var da = 1 - clamp((sy - 280) / 260, 0, 1);
      groups.push(g({ rects: [{ x: PLATE.x, y: PLATE.y - sy, w: PLATE.w, h: PLATE.h, r: PLATE.r }], alpha: da * keep }));
    }
    if (itemRects.length) {
      var ba = 1 - clamp((sy - 120) / 180, 0, 1);
      // Leiste trägt Text: etwas milchiger und dunkler, damit die Schrift auf jedem Bild lesbar bleibt
      groups.push(g({ rects: [{ x: BAR.x, y: BAR.y - sy, w: BAR.w, h: BAR.h, r: BAR.r }], bevel: 22,
        frost: Math.max(0.88, lk.frost), dark: 0.16, alpha: ba * keep }));
      var pa = pill.a.x * ba * keep;
      if (pa > 0.01) {
        var pl = pill.l.x, pr = Math.max(pl + 2, pill.r.x), py = BAR.y + (BAR.h - ITEM_H) / 2 - sy;
        groups.push(g({ rects: [{ x: pl, y: py, w: pr - pl, h: ITEM_H, r: ITEM_H / 2 }], bevel: 14, refr: 14, disp: 0.2,
          frost: 0.9, trans: 0.10, tc: [0.98, 0.98, 1.0], sat: 1.2, spec: 1.0, sheen: 0.05, shadow: 0.16, shy: 6, shb: 14,
          alpha: pa }));
      }
    }
    if (clockRect) groups.push(g({ rects: [clockRect], bevel: 18, refr: lk.refr * 0.7, frost: Math.max(0.88, lk.frost), dark: 0.12,
      shadow: 0.14, shy: 8, shb: 18, alpha: keep }));
    if (m > 0.01) {
      groups.push(g({ rects: [modal.rect], bevel: 36, refr: 40, disp: 0.18, frost: 0.96, trans: 0.92, dark: 0.48,
        sat: 1.3, spec: 0.9, sheen: 0.07, shadow: 0.34, shy: 34, shb: 56, alpha: m, noPtr: true }));
    }
    return { blur: Math.max(k, 0.85 * m), dim: Math.max(k * 0.42, 0.28 * m), grade: 1, groups: groups,
      ptr: { x: ptr.x.x, y: ptr.y.x, a: ptr.a.x * keep } };
  }

  // Einstellungen oder Menü offen: die Startseite tritt zurück, die Platte darunter ist Glas
  function overlay(el, kind) {
    if (!active || !D) return;
    var b = document.body;
    b.classList.remove('gl-modal', 'gl-modal-settings', 'gl-modal-sheet');
    if (el) {
      var w = el.offsetWidth, h = el.offsetHeight;
      var r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 52;
      modal.rect = { x: Math.round((1920 - w) / 2), y: Math.round((1080 - h) / 2), w: w, h: h, r: r };
      modal.kind = kind || 'settings';
      b.classList.add('gl-modal', 'gl-modal-' + modal.kind);
      hideLens();
    } else modal.kind = '';
    modal.a.to(el ? 1 : 0);
    kick();
  }

  // ------------------------------------------------------------------
  // Kategorie, Name und Zeit links auf der Bühne
  // ------------------------------------------------------------------
  var infoKey = '', infoFlip = false;
  function ago(t) {
    if (!t) return '';
    var m = Math.round((Date.now() - t) / 60000);
    if (m < 2) return 'gerade eben';
    if (m < 60) return 'vor ' + m + ' Min.';
    var h = Math.round(m / 60);
    if (h < 24) return 'vor ' + h + ' Std.';
    var d = Math.round(h / 24);
    return d === 1 ? 'gestern' : 'vor ' + d + ' Tagen';
  }
  function updateInfo(instant) {
    var it = currentItem(), over = '', title = '', meta = '';
    if (!it) title = S.loaded ? 'Keine Apps' : 'Wird geladen …';
    else if (it.kind === 'action') {
      over = 'System';
      title = it.id === 'settings' ? 'Einstellungen' : 'Anpassen';
      meta = it.id === 'settings' ? 'Bild, Ton und alles rund um den Fernseher' : 'Lumen nach deinem Geschmack einrichten';
    } else if (it.kind === 'input') {
      over = 'Eingang';
      title = it.title;
      meta = it.connected === true ? 'Verbunden' : it.connected === false ? 'Kein Gerät angeschlossen' : '';
    } else {
      over = L.data.tagFor(it);
      title = it.title;
      var p = S.previews[it.id];
      if (p && p.shot && p.shot.t) meta = 'Zuletzt geöffnet ' + ago(p.shot.t);
    }
    var key = over + '|' + title + '|' + meta;
    if (key === infoKey) return;
    infoKey = key;
    D.over.textContent = over;
    D.title.textContent = title;
    D.meta.textContent = meta;
    fitTitle();
    if (instant) return;
    infoFlip = !infoFlip;
    D.info.classList.remove(infoFlip ? 'sw-b' : 'sw-a');
    D.info.classList.add(infoFlip ? 'sw-a' : 'sw-b');
  }
  function fitTitle() {
    if (!D) return;
    var n = D.title;
    n.style.fontSize = '';
    var max = 1240, w = n.scrollWidth;
    if (w > max) {
      var base = parseFloat(getComputedStyle(n).fontSize) || 96;
      n.style.fontSize = Math.max(56, Math.floor(base * max / w)) + 'px';
    }
  }

  // ------------------------------------------------------------------
  // Bühne: Bild der App oder Hintergrund (eigenes Bild, Design, App-Farbe)
  // ------------------------------------------------------------------
  function stageSpec(item) {
    if (item && item.kind === 'app' && stageMode() === 'app') {
      var p = L.preview.shotFor(item);
      if (p) return { key: 'img:' + p.src, src: p.src };
    }
    var v = L.bg.current(), kind = v.split(':')[0];
    if (kind === 'image') {
      var file = v.slice(6), b = null;
      S.bgImages.forEach(function (x) { if (x.file === file) b = x; });
      if (b) return { key: 'img:' + b.src, src: b.src };
      if (!S.bgLoaded) return null;
    }
    if (kind === 'design') return { key: v, paint: function () { return L.glassBg.design(v.slice(7)); } };
    var c = L.ambientOf((item && item.kind === 'app' && L.itemAccent(item)) || S.accent || L.DEFAULT_ACCENT);
    var ck = c.map(function (x) { return Math.round(x / 8) * 8; });
    return { key: 'accent:' + ck.join(','), paint: function () { return L.glassBg.accent(ck); } };
  }

  var fbFlip = false, fbKey = '';
  function fbStage(spec) {
    spec = spec || stageSpec(currentItem());
    if (!spec || spec.key === fbKey) return;
    fbKey = spec.key;
    var url = spec.src;
    if (!url && spec.paint) { try { url = spec.paint().toDataURL('image/jpeg', 0.85); } catch (e) { url = ''; } }
    fbFlip = !fbFlip;
    var on = fbFlip ? D.fbA : D.fbB, off = fbFlip ? D.fbB : D.fbA;
    on.style.backgroundImage = url ? 'url("' + url + '")' : '';
    on.classList.add('on');
    off.classList.remove('on');
  }
  function loaderOf(spec) {
    return spec.src ? function () { return L.gfx.loadImage(spec.src); } : function () { return spec.paint(); };
  }
  function stageNow(instant) {
    var spec = stageSpec(currentItem());
    if (!spec) return;
    if (!glOk || !L.gfx.ok()) { fbStage(spec); return; }
    L.gfx.stage(spec.key, loaderOf(spec), instant).then(function (res) {
      if (res === 'error') {
        var alt = stageSpec(null);
        if (alt && alt.key !== spec.key) {
          L.gfx.stage(alt.key, loaderOf(alt), !L.gfx.stageKey()).then(function (r2) {
            if (r2 === 'error') {
              var c = { key: 'accent:fallback', paint: function () { return L.glassBg.accent(L.DEFAULT_ACCENT); } };
              L.gfx.stage(c.key, loaderOf(c), true).then(kick);
            }
            kick();
          });
        }
      }
      kick();
    });
  }

  function decorate(instant) {
    var item = currentItem();
    S.accent = item && item.kind === 'app' ? L.itemAccent(item) : null;
    if (L.wled) L.wled.color(S.accent);
    clearTimeout(stageTimer);
    if (instant) stageNow(true);
    else stageTimer = setTimeout(function () { stageNow(false); }, 60);
    if (S.focusedEl && S.focus.row === 0) S.focusedEl.classList.add('lit');
  }

  // ------------------------------------------------------------------
  // Navigation
  // ------------------------------------------------------------------
  function nearest(list, x) {
    var best = 0, bd = Infinity;
    list.forEach(function (c, i) { var d = Math.abs(c - x); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function itemCenters() { return itemRects.map(function (r) { return r.x + r.w / 2; }); }
  function centerX() {
    if (S.focus.row === 1) { var r = itemRects[S.focus.col]; return r ? r.x + r.w / 2 : SIDE; }
    return slot(S.focus.col).x + TW / 2;
  }
  function move(dx, dy) {
    S.userMoved = true;
    hideLens();
    if (moving) { moveApp(dx, dy); return; }
    var n = apps().length, vr = vrow(), x = centerX();
    if (dx) {
      if (S.focus.row === 1) {
        var nc = S.focus.col + dx;
        if (nc < 0 || nc >= acts().length) return bump(dx);
        S.focus.col = nc;
      } else {
        var i = S.focus.col, j = i + dx;
        var lo = vr === 'dock' ? 0 : COLS + vr * COLS, hi = vr === 'dock' ? dockN() - 1 : Math.min(n - 1, lo + COLS - 1);
        if (j < lo || j > hi) return bump(dx);
        S.focus.col = j;
      }
      applyFocus(false, dx);
      return;
    }
    if (dy > 0) {
      if (vr === 'dock') { if (!acts().length) return; S.focus = { row: 1, col: nearest(itemCenters(), x) }; }
      else if (vr === 'bar') { if (n <= COLS) return; S.focus = { row: 0, col: COLS + pickInRow(0, x) }; }
      else { if (vr + 1 >= gridRows()) return; S.focus = { row: 0, col: COLS + (vr + 1) * COLS + pickInRow(vr + 1, x) }; }
    } else {
      if (vr === 'dock') return;
      if (vr === 'bar') { if (!n) return; S.focus = { row: 0, col: clamp(nearestDock(x), 0, dockN() - 1) }; }
      else if (vr === 0) S.focus = { row: 1, col: nearest(itemCenters(), x) };
      else S.focus = { row: 0, col: COLS + (vr - 1) * COLS + pickInRow(vr - 1, x) };
    }
    applyFocus(false, 0);
  }
  function nearestDock(x) {
    var xs = [];
    for (var i = 0; i < dockN(); i++) xs.push(slot(i).x + TW / 2);
    return nearest(xs, x);
  }
  function pickInRow(r, x) {
    var n = apps().length, start = COLS + r * COLS, xs = [];
    for (var i = start; i < Math.min(n, start + COLS); i++) xs.push(slot(i).x + TW / 2);
    return nearest(xs, x);
  }
  function bump(dir) {
    var n = focusedNode();
    if (!n) return;
    n.classList.remove('bump-l', 'bump-r');
    void n.offsetWidth;
    n.classList.add(dir < 0 ? 'bump-l' : 'bump-r');
  }

  // ------------------------------------------------------------------
  // Verschieben (OK lange drücken → Verschieben): Kachel wackelt, Pfeile tragen sie
  // ------------------------------------------------------------------
  function startMove(app) {
    var i = apps().indexOf(app);
    if (i < 0) return;
    moving = app.id;
    S.focus = { row: 0, col: i };
    applyFocus(false, 0);
    D.tiles.classList.add('moving');
    tiles[i].classList.add('mv');
    L.toast('Mit den Pfeiltasten verschieben · OK legt ab', 3200);
  }
  function moveApp(dx, dy) {
    var list = apps(), ids = list.map(function (a) { return a.id; });
    var i = ids.indexOf(moving);
    if (i < 0) { endMove(); return; }
    var j = clamp(i + dx + dy * COLS, 0, ids.length - 1);
    if (j === i) return bump(dx || dy);
    ids.splice(i, 1);
    ids.splice(j, 0, moving);
    L.prefs.order = ids;
    L.savePrefs();
    L.data.rebuild();
    var byId = {};
    list.forEach(function (a, k) { byId[a.id] = tiles[k]; });
    tiles = apps().map(function (a) { return byId[a.id]; });
    tiles.forEach(function (t, k) {
      var s = slot(k);
      t.style.left = s.x + 'px';
      t.style.top = s.y + 'px';
      t.classList.toggle('grid', !s.dock);
      rebind(t, 0, k);
    });
    D.more.hidden = D.hint.hidden = apps().length <= COLS;
    S.focus = { row: 0, col: j };
    lastFade = '';
    applyFocus(false, dx);
  }
  function endMove() {
    if (!moving) return false;
    moving = null;
    D.tiles.classList.remove('moving');
    tiles.forEach(function (t) { t.classList.remove('mv'); });
    L.toast('Abgelegt');
    if (L.backend) L.backend.writeApps();
    return true;
  }

  // ------------------------------------------------------------------
  // Zeiger (Magic Remote): Auswahl folgt, die gewählte Kachel neigt sich, eine Glaslinse folgt
  // dem Zeiger und die Glaskanten in der Nähe fangen das Licht
  // ------------------------------------------------------------------
  function bindPointer(node, row, col) {
    node.dataset.row = String(row);
    node.dataset.col = String(col);
    node.addEventListener('mouseenter', function () {
      if (S.mode !== 'home' || moving) return;
      var r = +node.dataset.row, c = +node.dataset.col;
      if (S.focus.row === r && S.focus.col === c) return;
      S.focus = { row: r, col: c };
      S.userMoved = true;
      applyFocus(false, 0);
    });
    node.addEventListener('click', function () {
      if (S.mode !== 'home') return;
      if (moving) { endMove(); return; }
      S.focus = { row: +node.dataset.row, col: +node.dataset.col };
      applyFocus(false, 0);
      activate(currentItem());
    });
  }
  function rebind(node, row, col) { node.dataset.row = String(row); node.dataset.col = String(col); }

  var LW = 220, LH = 136, lensOn = false, lensOk = false;
  function lensSetup() {
    // Verschiebungskarte für die Linse: Mitte leicht vergrößert, zum Rand hin stark gebogen
    try {
      var c = document.createElement('canvas');
      c.width = LW; c.height = LH;
      var x = c.getContext('2d'), img = x.createImageData(LW, LH), dta = img.data;
      // Profil ohne Überschlag: Der Blick wird zum Rand hin immer stärker nach innen gezogen (Rand vergrößert
      // mehr als die Mitte, wie bei einer Kugellinse), die Abbildung faltet sich aber nie – sonst entstehen an
      // der Faltkante grelle, riesig vergrößerte Streifen. Steigung entlang der Normalen bleibt ≥ ~0,3.
      var R = LH / 2, B = 60, MAXO = 19, POW = 1.8, MAG = 0.13;
      var hw = LW / 2, hh = LH / 2;
      function sd(px, py) {
        var qx = Math.abs(px) - hw + R, qy = Math.abs(py) - hh + R;
        return Math.min(Math.max(qx, qy), 0) + Math.sqrt(Math.max(qx, 0) * Math.max(qx, 0) + Math.max(qy, 0) * Math.max(qy, 0)) - R;
      }
      for (var yy = 0; yy < LH; yy++) {
        for (var xx = 0; xx < LW; xx++) {
          var px = xx + 0.5 - hw, py = yy + 0.5 - hh, d = sd(px, py), ox = 0, oy = 0;
          if (d < 0) {
            var gx = sd(px + 1, py) - d, gy = sd(px, py + 1) - d, gl = Math.sqrt(gx * gx + gy * gy) || 1;
            gx /= gl; gy /= gl;
            var bend = Math.pow(Math.max(0, 1 + d / B), POW);   // 0 innen … 1 am Rand
            ox = -px * MAG - gx * MAXO * bend;
            oy = -py * MAG - gy * MAXO * bend;
          }
          var k = (yy * LW + xx) * 4;
          dta[k] = clamp(Math.round(128 + ox / 48 * 127), 0, 255);
          dta[k + 1] = clamp(Math.round(128 + oy / 48 * 127), 0, 255);
          dta[k + 2] = 128;
          dta[k + 3] = 255;
        }
      }
      x.putImageData(img, 0, 0);
      var url = c.toDataURL('image/png'), S0 = 96;
      var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.position = 'absolute';
      var f = '<filter id="gl-lens-f" x="0" y="0" width="' + LW + '" height="' + LH + '" filterUnits="userSpaceOnUse" ' +
        'primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">' +
        '<feImage href="' + url + '" x="0" y="0" width="' + LW + '" height="' + LH + '" preserveAspectRatio="none" result="m"/>';
      // Rot, Grün und Blau unterschiedlich weit verschoben → Regenbogensaum an Kanten
      [['r', 1.0, '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0'], ['g', 1.045, '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0'],
        ['b', 1.09, '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0']].forEach(function (ch) {
        f += '<feDisplacementMap in="SourceGraphic" in2="m" scale="' + (S0 * ch[1]).toFixed(1) + '" xChannelSelector="R" yChannelSelector="G" result="d' + ch[0] + '"/>' +
          '<feColorMatrix in="d' + ch[0] + '" type="matrix" values="' + ch[2] + '" result="' + ch[0] + '"/>';
      });
      f += '<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/></filter>';
      svg.innerHTML = f;
      document.body.appendChild(svg);
      var fi = svg.querySelector('feImage');
      if (fi) fi.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', url);
      lensOk = !!(window.CSS && CSS.supports && (CSS.supports('backdrop-filter', 'url(#gl-lens-f)') || CSS.supports('-webkit-backdrop-filter', 'url(#gl-lens-f)')));
    } catch (e) { lensOk = false; }
    document.body.classList.toggle('gl-nolens', !lensOk);
  }

  function lensAllowed() {
    return active && S.mode === 'home' && !moving && document.body.classList.contains('a-pointer') && !modal.kind;
  }
  function onPointer(e) {
    if (!active) return;
    if (!lensAllowed()) { hideLens(); return; }
    var first = ptr.a.t < 0.5;
    if (first) { ptr.x.jump(e.clientX); ptr.y.jump(e.clientY); }
    ptr.x.to(e.clientX); ptr.y.to(e.clientY);
    ptr.a.to(1, 140);                       // weich auftauchen …
    lensOn = true;
    clearTimeout(ptr.idle);
    ptr.idle = setTimeout(hideLens, 1800);
    tiltTo(e.clientX, e.clientY);
    kick();
  }
  function hideLens() {
    if (!lensOn && ptr.a.t === 0) return;
    lensOn = false;
    clearTimeout(ptr.idle);
    ptr.a.to(0, 320);                       // … und bei Tastendruck zügig weg
    kick();
  }
  function pointerIdle() { hideLens(); untilt(); }

  var lensKey = '';
  function applyLens() {
    if (!D) return;
    var a = ptr.a.x;
    var vx = ptr.x.v, vy = ptr.y.v;
    var sx = 1 + clamp(Math.abs(vx) / 3200, 0, 0.24) - clamp(Math.abs(vy) / 7000, 0, 0.1);
    var sy = 1 + clamp(Math.abs(vy) / 3200, 0, 0.24) - clamp(Math.abs(vx) / 7000, 0, 0.1);
    var grow = 0.82 + 0.18 * a;
    var key = a.toFixed(3) + '|' + ptr.x.x.toFixed(1) + '|' + ptr.y.x.toFixed(1) + '|' + sx.toFixed(3) + '|' + sy.toFixed(3);
    if (key === lensKey) return;
    lensKey = key;
    var st = D.lens.style;
    st.opacity = a < 0.01 ? '0' : a.toFixed(3);
    st.transform = 'translate3d(' + (ptr.x.x - LW / 2).toFixed(1) + 'px,' + (ptr.y.x - LH / 2).toFixed(1) + 'px,0) scale(' +
      (sx * grow).toFixed(3) + ',' + (sy * grow).toFixed(3) + ')';
    st.visibility = a < 0.01 ? 'hidden' : 'visible';
  }

  var tilt = { node: null };
  function tiltTo(x, y) {
    var n = S.focus.row === 0 ? tiles[S.focus.col] : null;
    if (tilt.node && tilt.node !== n) untilt();
    tilt.node = n;
    if (!n) return;
    var r = n.getBoundingClientRect();
    var nx = clamp((x - (r.left + r.width / 2)) / (r.width / 2), -1.4, 1.4);
    var ny = clamp((y - (r.top + r.height / 2)) / (r.height / 2), -1.4, 1.4);
    var near = Math.abs(nx) < 1.4 && Math.abs(ny) < 1.4;
    n.style.setProperty('--rx', (near ? (-ny * 6).toFixed(2) : 0) + 'deg');
    n.style.setProperty('--ry', (near ? (nx * 8).toFixed(2) : 0) + 'deg');
    n.style.setProperty('--gx', (near ? (50 + nx * 42).toFixed(1) : 30) + '%');
    n.style.setProperty('--gy', (near ? (ny * 30 - 20).toFixed(1) : -30) + '%');
  }
  function untilt() {
    var n = tilt.node;
    if (n) ['--rx', '--ry', '--gx', '--gy'].forEach(function (p) { n.style.removeProperty(p); });
    tilt.node = null;
  }

  // ------------------------------------------------------------------
  // Schnittstelle wie home.js
  // ------------------------------------------------------------------
  function activate(item) {
    if (moving) { endMove(); return; }
    if (L.classic) L.classic.activate(item);
  }
  function longPress(item) {
    if (moving) return;
    if (L.classic) L.classic.longPress(item);
  }
  function launch(id, title, quiet) { return L.classic.launch(id, title, quiet); }
  function focusById(row, id) {
    var i = S.rows[row].items.findIndex(function (x) { return x.id === id; });
    if (i >= 0) S.focus = { row: row, col: i };
  }
  function rerender(keepId) {
    var row = S.focus.row;
    L.data.rebuild();
    renderRows();
    if (keepId) focusById(row, keepId);
    applyFocus(true);
  }
  function relayout() { measure(); applyFocus(true); fitTitle(); }
  function goFirst(row) {
    if (endMove()) return;
    S.focus = { row: S.rows[row].items.length ? row : (row ? 0 : 1), col: 0 };
    applyFocus(true);
  }
  function updateArt(item, force, instant, soft) {
    if (!active) return;
    if (item !== currentItem()) return;
    clearTimeout(stageTimer);
    if (instant) stageNow(true);
    else stageTimer = setTimeout(function () { stageNow(false); }, soft ? 0 : 60);
    updateInfo(instant);
  }
  function setAmbient(color) {
    if (L.wled) L.wled.color(color);
    if (active && L.bg.current() === 'accent') updateArt(currentItem(), true, false, true);
  }
  function visibleImages() {
    return tiles.slice(0, COLS).map(function (t) { return t.querySelector('img.gt-icon'); }).filter(Boolean);
  }
  function onBg() { if (active) { fbKey = ''; updateArt(currentItem(), true, false, true); } }

  function enter() {
    ensureDom();
    active = true;
    adopt();
    D.root.hidden = false;
    lastSy = -1; lastFade = '';
    kick();
  }
  function leave() {
    document.body.classList.remove('gl-modal', 'gl-modal-settings', 'gl-modal-sheet');
    modal.rect = null; modal.kind = ''; modal.a.jump(0);
    hideLens(); ptr.a.jump(0);
    active = false;
    cancelAnimationFrame(raf); raf = 0;
    endMove();
    if (D) { D.root.hidden = true; D.lens.style.visibility = 'hidden'; }
    release();
  }
  function onVisible() { if (active) { lastSy = -1; kick(); } }

  L.glass = {
    renderRows: renderRows, updateInputs: updateInputs, measure: measure, applyFocus: applyFocus, decorate: decorate,
    currentItem: currentItem, tileEl: function (row, col) { return row === 0 ? tiles[col] : items[col]; },
    move: move, activate: activate, longPress: longPress, launch: launch, focusById: focusById, rerender: rerender,
    relayout: relayout, goFirst: goFirst, updateArt: updateArt, replayArt: function () {}, setAmbient: setAmbient,
    fitTitle: fitTitle, onPointer: onPointer, pointerIdle: pointerIdle, magReset: function () { pointerIdle(); }, paintFace: paintFace,
    refreshInfo: function () { infoKey = ''; updateInfo(); updateArt(currentItem(), false, false, true); },
    visibleImages: visibleImages, onBg: onBg, startMove: startMove, moving: function () { return moving; }, overlay: overlay,
    enter: enter, leave: leave, onVisible: onVisible, glOk: function () { return glOk && L.gfx.ok(); },
    lensOk: function () { return lensOk; }, lensShown: function () { return ptr.a.t > 0; },
    COLS: COLS
  };

  // ------------------------------------------------------------------
  // Umschalten zwischen den Darstellungen
  // ------------------------------------------------------------------
  function current() { return L.prefs.layout === 'glass' ? 'glass' : 'classic'; }
  function apply(initial) {
    var name = current();
    if (!L.classic) L.classic = L.home;
    if (name === 'glass') {
      L.home = L.glass;
      document.body.classList.add('layout-glass');
      L.glass.enter();
      if (!initial && S.mode === 'settings') {
        setTimeout(function () { L.glass.overlay(document.querySelector('#settings .set-panel'), 'settings'); }, 0);
      }
    } else {
      if (active) L.glass.leave();
      L.home = L.classic;
      document.body.classList.remove('layout-glass');
    }
    if (!initial) {
      if (L.main && L.main.tick) L.main.tick();
      L.home.renderRows();
      L.home.applyFocus(true);
      L.bg.apply();
      if (name === 'classic') { S.ambKey = ''; L.home.setAmbient(S.accent); L.home.updateArt(L.home.currentItem(), true, true); }
    }
  }
  function set(name) {
    L.prefs.layout = name === 'glass' ? 'glass' : 'classic';
    L.savePrefs();
    apply(false);
  }
  L.layout = { current: current, apply: apply, set: set };
})(window.Lumen);
