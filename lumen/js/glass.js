/*
 * Lumen – Darstellung „Glas“: eigener Aufbau der Startseite.
 *
 *   Bühne        bildschirmfüllend: Bild der gewählten App (letzter Bildschirm / eigenes Bild)
 *                oder dein Hintergrund; links darüber Name und Eigenschaft der App
 *   Dock         die ersten sechs Apps auf einer Glasplatte, die sich um die gewählte App
 *                wölbt und beim Weiterblättern wie Flüssigkeit mitwandert
 *   Kapseln      Eingänge, TV-Einstellungen, Anpassen – die gewählte wird zu hellem Glas,
 *                ein Lichttropfen fließt beim Wechsel von Kapsel zu Kapsel
 *   Raster       alle weiteren Apps in Reihen zu sechst; beim Hineinblättern rückt die Seite
 *                nach oben, die Bühne wird weich und dunkler
 *   Uhr          Glaskapsel oben rechts, Begrüßung oben links
 *
 * Gezeichnet wird das Glas von glassfx.js (WebGL). Ohne WebGL bleibt alles bedienbar, das
 * Glas ist dann eine ruhige, halbtransparente Fläche ohne Lichtbrechung.
 *
 * Die Auswahl bleibt im gemeinsamen Modell S.focus (Reihe 0 = Apps in Reihenfolge, Reihe 1 =
 * Eingänge und Aktionen) – deshalb funktionieren Home-/Source-Taste, Menüs, Abgleich und
 * Messung unverändert. Dieses Modul bietet dieselben Funktionen wie home.js (L.home) und wird
 * beim Umschalten an dessen Stelle gesetzt (L.layout).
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
  var TR = 26, FOCUS = 1.10;
  var DOCK_Y = 700, PLATE_PAD = 22;
  var PLATE = { x: SIDE - PLATE_PAD, y: DOCK_Y - PLATE_PAD, w: 1920 - 2 * (SIDE - PLATE_PAD), h: TH + 2 * PLATE_PAD, r: 46 };
  function plateW() { var n = Math.max(1, dockN()); return n * TW + (n - 1) * GAPX + 2 * PLATE_PAD; }
  var CHIP_Y = 924, CHIP_H = 72, CHIP_GAP = 20;
  var GRID_Y = 1062, PITCH = TH + 88, GRID_FOCUS_Y = 250, FADE_TOP = 150;
  var CLOCK_Y = 52, CLOCK_H = 64;

  var LOOKS = {
    clear: { frost: 0.55, refr: 40, tint: 0.05, sat: 1.32 },
    regular: { frost: 0.84, refr: 34, tint: 0.07, sat: 1.30 },
    frosted: { frost: 0.97, refr: 24, tint: 0.10, sat: 1.22 }
  };
  function look() { return LOOKS[(L.prefs.glass || {}).look] || LOOKS.regular; }
  function stageMode() { return (L.prefs.glass || {}).stage || 'app'; }

  var D = null;               // DOM
  var tiles = [], chips = [], chipRects = [], clockRect = null;
  var active = false, glOk = false, moving = null;

  // ------------------------------------------------------------------
  // Federn (alles, was das Glas und die Seite bewegt, läuft über eine Schleife –
  // so bleiben Glas und Kacheln im selben Bild)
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
  var bulge = { l: new Spring(0), r: new Spring(0), t: new Spring(0), b: new Spring(0) };
  var blob = { l: new Spring(0), r: new Spring(0), t: new Spring(CHIP_Y), b: new Spring(CHIP_Y + CHIP_H), tint: new Spring(0, 160, 1) };
  var modal = { kind: '', rect: null, a: new Spring(0, 200, 1) };   // Glasplatte unter Einstellungen/Menü
  var springs = [scroll, bulge.l, bulge.r, bulge.t, bulge.b, blob.l, blob.r, blob.t, blob.b, blob.tint, modal.a];

  // Leistungswächter: Schafft der Fernseher beim Bewegen keine ~40 Bilder pro Sekunde, rechnet das
  // Glas mit weniger Pixeln (die Grafik streckt es auf Bildschirmgröße). Gemerkt fürs nächste Mal.
  var QKEY = 'lumen.glscale', perf = { list: [], streak: 0 };
  function loadScale() { var v = 1; try { v = parseFloat(localStorage.getItem(QKEY)) || 1; } catch (e) { /* egal */ } return v; }
  function notePerf(ms) {
    if (!glOk || !L.gfx.ok()) return;
    if (ms > 120) { perf.list = []; return; }               // Pause zwischen zwei Bewegungen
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
    if (glOk && L.gfx.ok()) { if (L.gfx.draw(scene(), Date.now())) busy = true; }
    if (busy) { raf = requestAnimationFrame(frame); }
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
      '  <div id="gl-info"><div class="gl-title"></div><div class="gl-meta"></div></div>' +
      '  <div id="gl-plate" class="gl-css"></div>' +
      '  <div id="gl-tiles"></div>' +
      '  <div id="gl-chips"></div>' +
      '  <div id="gl-more">Weitere Apps</div>' +
      '</div>';
    var before = document.getElementById('settings');
    document.body.insertBefore(root, before);
    D = {
      root: root, cv: root.querySelector('#gl-cv'), fb: root.querySelector('#gl-fb'),
      fbA: root.querySelector('.gl-fb-a'), fbB: root.querySelector('.gl-fb-b'),
      top: root.querySelector('#gl-top'), clockbg: root.querySelector('#gl-clockbg'),
      page: root.querySelector('#gl-page'), info: root.querySelector('#gl-info'),
      title: root.querySelector('.gl-title'), meta: root.querySelector('.gl-meta'),
      plate: root.querySelector('#gl-plate'), tiles: root.querySelector('#gl-tiles'),
      chips: root.querySelector('#gl-chips'), more: root.querySelector('#gl-more')
    };
    var p = D.plate.style;
    p.left = PLATE.x + 'px'; p.top = PLATE.y + 'px'; p.width = PLATE.w + 'px'; p.height = PLATE.h + 'px';
    glOk = L.gfx.init(D.cv);
    if (glOk) L.gfx.scale(loadScale());
    document.body.classList.toggle('gl-nogl', !glOk);
    L.gfx.on(function (ev) {
      if (ev === 'lost') { document.body.classList.add('gl-nogl'); fbStage(); }
      if (ev === 'restored') { document.body.classList.toggle('gl-nogl', !L.gfx.ok()); stageNow(true); }
      kick();
    });
  }

  // Begrüßung und Uhr wandern beim Umschalten mit (sie werden von greet.js / main.js gefüllt)
  var homeSlots = null;
  function adopt() {
    var g = document.getElementById('greet'), t = document.getElementById('time');
    if (!homeSlots) homeSlots = { parent: g.parentNode, next: g.nextSibling };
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
  function slot(i) {                      // Kachel i der Apps → Position auf der Seite
    if (i < COLS) return { x: SIDE + i * (TW + GAPX), y: DOCK_Y, dock: true, row: -1, col: i };
    var g = i - COLS, r = Math.floor(g / COLS), c = g % COLS;
    return { x: SIDE + c * (TW + GAPX), y: GRID_Y + r * PITCH, dock: false, row: r, col: c };
  }
  function gridRows() { return Math.max(0, Math.ceil((apps().length - COLS) / COLS)); }

  // ------------------------------------------------------------------
  // Kacheln
  // ------------------------------------------------------------------
  function makeTile(item, i) {
    var t = document.createElement('div');
    t.className = 'gt';
    t.innerHTML = '<div class="gt-sh"></div><div class="gt-face"><img class="gt-icon" alt="" decoding="async">' +
      '<div class="gt-gloss"></div></div><div class="gt-label"></div>';
    t.querySelector('.gt-label').textContent = item.title;
    var face = t.querySelector('.gt-face'), img = t.querySelector('.gt-icon');
    paintFace(face, item, t);
    if (item.iconSrc) {
      img.onload = function () {
        if (!S.colors[item.id]) {
          var sampled = L.sampleColors(img);
          if (sampled) { S.colors[item.id] = sampled; L.data.saveCache(); }
        }
        paintFace(face, item, t);
        var c = S.colors[item.id];
        if (c && c.bg) img.classList.add('opaque');
        img.classList.add('ready');
        if (currentItem() === item) decorate(false);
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
  function letter(title) {
    var s = document.createElement('div');
    s.className = 'gt-letter';
    s.textContent = (title || '?').trim().charAt(0).toUpperCase();
    return s;
  }
  function paintFace(face, item, tile) {
    if (L.classic) return L.classic.paintFace(face, item, tile);
  }

  function makeChip(item, j) {
    var c = document.createElement('div');
    c.className = 'gc' + (item.kind === 'action' ? ' act' : '');
    c.innerHTML = L.svg(item.glyph, 'plain') + '<span class="gc-t"></span>' +
      (item.kind === 'input' ? '<i class="gc-dot' + (item.connected === true ? ' on' : '') + '"></i>' : '');
    c.querySelector('.gc-t').textContent = item.title;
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
    D.chips.textContent = '';
    chips = acts().map(function (it, j) { var c = makeChip(it, j); D.chips.appendChild(c); return c; });
    D.more.style.top = (GRID_Y - 58) + 'px';
    D.more.hidden = list.length <= COLS;
    D.plate.style.width = (S.loaded ? plateW() : PLATE.w) + 'px';
    lastFade = ''; lastSy = -1;              // neue Knoten: Ausblenden neu setzen
    measure();
    S.focusedEl = null;
  }

  // Kapseln nebeneinander (Breite aus dem Text) und Uhr ausmessen
  function measure() {
    if (!D) return;
    var x = SIDE;
    chipRects = chips.map(function (c) {
      c.style.left = x + 'px';
      c.style.top = CHIP_Y + 'px';
      var w = Math.ceil(c.offsetWidth) || 160;
      var r = { x: x, y: CHIP_Y, w: w, h: CHIP_H, r: CHIP_H / 2 };
      x += w + CHIP_GAP;
      return r;
    });
    var t = document.getElementById('time');
    if (t && t.parentNode === D.top) {
      var w = Math.ceil(t.offsetWidth) || 280;
      clockRect = { x: 1920 - SIDE - w, y: CLOCK_Y, w: w, h: CLOCK_H, r: CLOCK_H / 2 };
      var cs = D.clockbg.style;
      cs.left = clockRect.x + 'px'; cs.top = clockRect.y + 'px'; cs.width = w + 'px'; cs.height = CLOCK_H + 'px';
    }
    kick();
  }

  function updateInputs() {
    var items = acts();
    if (chips.length !== items.length) return false;
    items.forEach(function (it, j) {
      var d = chips[j].querySelector('.gc-dot');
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
  function focusedNode() {
    return S.focus.row === 0 ? tiles[S.focus.col] : chips[S.focus.col];
  }
  // Sichtbare Reihe der Auswahl: 'dock' | 'chips' | Rasterreihe (Zahl)
  function vrow() {
    if (S.focus.row === 1) return 'chips';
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
    var vr = vrow();
    // Seite: Dock und Kapseln auf der ersten Seite, im Raster die Reihe ins obere Drittel
    var target = 0;
    if (typeof vr === 'number') {
      var maxS = Math.max(0, GRID_Y + (gridRows() - 1) * PITCH + TH + 120 - 1080);
      target = clamp(GRID_Y + vr * PITCH - GRID_FOCUS_Y, 0, Math.max(maxS, GRID_Y - GRID_FOCUS_Y));
    }
    if (instant) scroll.jump(target); else scroll.to(target);
    aimBulge(instant, dir);
    aimBlob(instant, dir);
    updateInfo(instant);
    clearTimeout(decoTimer);
    if (instant) decorate(true);
    else decoTimer = setTimeout(function () { decorate(false); }, rapid ? 200 : 140);
    kick();
  }

  // Wölbung der Dockplatte um die gewählte App (sonst zieht sie sich in die Platte zurück)
  function aimBulge(instant, dir) {
    var inDock = S.focus.row === 0 && S.focus.col < COLS;
    var i = inDock ? S.focus.col : clamp(lastDockCol, 0, Math.max(0, dockN() - 1));
    if (inDock) lastDockCol = i;
    var s = slot(i), grow = inDock ? (FOCUS - 1) / 2 : -0.02, pad = inDock ? 20 : 0;
    var l = s.x - TW * grow - pad, r = s.x + TW + TW * grow + pad;
    var t = s.y - TH * grow - pad, b = s.y + TH + TH * grow + pad;
    if (!inDock) { t = s.y + 8; b = s.y + TH - 8; l = s.x + 8; r = s.x + TW - 8; }
    var fast = 430, slow = 170;
    if (instant) { bulge.l.jump(l); bulge.r.jump(r); bulge.t.jump(t); bulge.b.jump(b); return; }
    // Die führende Kante läuft voraus, die hintere folgt – das zieht die Wölbung lang wie einen Tropfen
    bulge.l.to(l, dir < 0 ? fast : slow);
    bulge.r.to(r, dir > 0 ? fast : slow);
    bulge.t.to(t, 260); bulge.b.to(b, 260);
  }
  var lastDockCol = 0, lastChip = 0;

  function aimBlob(instant, dir) {
    var on = S.focus.row === 1;
    var j = on ? S.focus.col : clamp(lastChip, 0, Math.max(0, chipRects.length - 1));
    if (on) lastChip = j;
    var r = chipRects[j];
    if (!r) return;
    var pad = on ? 7 : -4;
    var l = r.x - pad, rr = r.x + r.w + pad, t = r.y - pad * 0.8, b = r.y + r.h + pad * 0.8;
    if (instant) { blob.l.jump(l); blob.r.jump(rr); blob.t.jump(t); blob.b.jump(b); blob.tint.jump(on ? 1 : 0); return; }
    blob.l.to(l, dir < 0 ? 420 : 160);
    blob.r.to(rr, dir > 0 ? 420 : 160);
    blob.t.to(t, 260); blob.b.to(b, 260);
    blob.tint.to(on ? 1 : 0);
  }

  // Seite verschieben, Bühne weich/dunkel, Reihen oben ausblenden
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
    // Reihen, die über die Kopfzeile laufen würden, verschwinden (nach Ziel, nicht nach Zwischenstand)
    var fade = [];
    var st = scroll.t;
    for (var i = 0; i < tiles.length; i++) {
      var s = slot(i), top = s.y - st;
      if (top < FADE_TOP || top > 1080) fade.push(i);
    }
    var key = fade.join(',');
    if (key !== lastFade) {
      lastFade = key;
      for (var j = 0; j < tiles.length; j++) tiles[j].classList.toggle('away', fade.indexOf(j) >= 0);
      var chipTop = CHIP_Y - st;
      D.chips.classList.toggle('away', chipTop < FADE_TOP);
      D.more.classList.toggle('on', st > 200);
    }
  }

  // ------------------------------------------------------------------
  // Glas-Szene für glassfx.js
  // ------------------------------------------------------------------
  function scene() {
    var sy = scroll.x, lk = look(), groups = [];
    var k = clamp((sy - 60) / 420, 0, 1), m = modal.rect ? modal.a.x : 0, keep = 1 - m;
    if (apps().length || !S.loaded) {
      var plate = { x: PLATE.x, y: PLATE.y - sy, w: S.loaded ? plateW() : PLATE.w, h: PLATE.h, r: PLATE.r };
      var bl = { x: bulge.l.x, y: bulge.t.x - sy, w: Math.max(1, bulge.r.x - bulge.l.x), h: Math.max(1, bulge.b.x - bulge.t.x), r: 40 };
      var da = 1 - clamp((sy - 280) / 260, 0, 1);
      groups.push({ rects: [plate, bl], k: 34, bevel: 28, refr: lk.refr, disp: 0.06, frost: lk.frost, tint: lk.tint,
        sat: lk.sat, spec: 0.7, shadow: 0.16, shy: 14, shb: 26, alpha: da * keep, blob: bl, btint: 0.05 });
    }
    if (chipRects.length) {
      var ca = 1 - clamp((sy - 120) / 180, 0, 1), rs = [];
      chipRects.forEach(function (r) { rs.push({ x: r.x, y: r.y - sy, w: r.w, h: r.h, r: r.r }); });
      var tb = blob.tint.x;
      var bb = { x: blob.l.x, y: blob.t.x - sy, w: Math.max(1, blob.r.x - blob.l.x), h: Math.max(1, blob.b.x - blob.t.x), r: 42 };
      if (tb > 0.01) rs.push(bb);
      groups.push({ rects: rs, k: 18, bevel: 20, refr: lk.refr * 0.7, disp: 0.07, frost: Math.min(0.98, lk.frost + 0.04),
        tint: lk.tint + 0.02, sat: lk.sat, spec: 0.8, shadow: 0.14, shy: 8, shb: 18, alpha: ca * keep,
        blob: tb > 0.01 ? bb : null, btint: 0.9 * tb });
    }
    if (clockRect) {
      groups.push({ rects: [clockRect], k: 1, bevel: 18, refr: lk.refr * 0.65, disp: 0.07, frost: Math.min(0.98, lk.frost + 0.04),
        tint: lk.tint + 0.01, sat: lk.sat, spec: 0.8, shadow: 0.12, shy: 8, shb: 16, alpha: keep });
    }
    if (m > 0.01) {
      groups.push({ rects: [modal.rect], k: 1, bevel: 36, refr: 38, disp: 0.06, frost: 0.96, tint: 0.035, dark: 0.46,
        sat: 1.25, spec: 0.75, shadow: 0.32, shy: 34, shb: 56, alpha: m });
    }
    return { blur: Math.max(k, 0.85 * m), dim: Math.max(k * 0.42, 0.28 * m), grade: 1, groups: groups };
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
    } else modal.kind = '';
    modal.a.to(el ? 1 : 0);
    kick();
  }

  // ------------------------------------------------------------------
  // Name und Eigenschaft links auf der Bühne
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
    var it = currentItem(), title = '', meta = '';
    if (!it) title = S.loaded ? 'Keine Apps' : 'Wird geladen …';
    else {
      title = it.kind === 'action' ? (it.id === 'settings' ? 'Einstellungen' : 'Anpassen') : it.title;
      meta = it.kind === 'action' ? (it.id === 'settings' ? 'Einstellungen des Fernsehers' : 'Lumen einrichten') : L.data.tagFor(it);
      if (it.kind === 'app') {
        var p = S.previews[it.id];
        if (p && p.shot && p.shot.t) meta += ' · Zuletzt geöffnet ' + ago(p.shot.t);
      }
    }
    var key = title + '|' + meta;
    if (key === infoKey) return;
    infoKey = key;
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
      if (!S.bgLoaded) return null;                 // Bilderliste kommt gleich (preview.sync)
    }
    if (kind === 'design') return { key: v, paint: function () { return L.glassBg.design(v.slice(7)); } };
    var c = L.ambientOf((item && item.kind === 'app' && L.itemAccent(item)) || S.accent || L.DEFAULT_ACCENT);
    var ck = c.map(function (x) { return Math.round(x / 8) * 8; });
    return { key: 'accent:' + ck.join(','), paint: function () { return L.glassBg.accent(ck); } };
  }

  var fbFlip = false, fbKey = '';
  function fbStage(spec) {             // ohne WebGL: zwei Ebenen mit CSS überblenden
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
        // Bild fehlt (z. B. gelöscht): Hintergrund bzw. App-Farbe als Ersatz
        var alt = stageSpec(null);
        if (alt && alt.key !== spec.key) {
          if (!alt.src) L.gfx.stage(alt.key, loaderOf(alt), !L.gfx.stageKey()).then(kick);
          else L.gfx.stage(alt.key, loaderOf(alt), !L.gfx.stageKey()).then(function (r2) {
            if (r2 === 'error') { var c = { key: 'accent:fallback', paint: function () { return L.glassBg.accent(L.DEFAULT_ACCENT); } }; L.gfx.stage(c.key, loaderOf(c), true).then(kick); }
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
    if (L.preview) L.preview.preloadAround && L.preview.preloadAround(apps(), S.focus.row === 0 ? S.focus.col : 0);
  }

  // ------------------------------------------------------------------
  // Navigation
  // ------------------------------------------------------------------
  function nearest(list, x) {
    var best = 0, bd = Infinity;
    list.forEach(function (c, i) { var d = Math.abs(c - x); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function centerX() {
    if (S.focus.row === 1) { var r = chipRects[S.focus.col]; return r ? r.x + r.w / 2 : SIDE; }
    var s = slot(S.focus.col);
    return s.x + TW / 2;
  }

  function move(dx, dy) {
    S.userMoved = true;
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
      if (vr === 'dock') {
        if (!acts().length) return;
        S.focus = { row: 1, col: nearest(chipRects.map(function (r) { return r.x + r.w / 2; }), x) };
      } else if (vr === 'chips') {
        if (n <= COLS) return;
        S.focus = { row: 0, col: COLS + pickInRow(0, x) };
      } else {
        if (vr + 1 >= gridRows()) return;
        S.focus = { row: 0, col: COLS + (vr + 1) * COLS + pickInRow(vr + 1, x) };
      }
    } else {
      if (vr === 'dock') return;
      if (vr === 'chips') { if (!n) return; S.focus = { row: 0, col: clamp(nearestDock(x), 0, dockN() - 1) }; }
      else if (vr === 0) S.focus = { row: 1, col: nearest(chipRects.map(function (r) { return r.x + r.w / 2; }), x) };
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
  // Am Rand: kurz anstoßen (Rückmeldung statt nichts)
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
    // Kacheln an ihre neuen Plätze gleiten lassen (gleiche Knoten, neue Reihenfolge)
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
    D.more.hidden = apps().length <= COLS;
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
  // Zeiger (Magic Remote): Auswahl folgt dem Zeiger, die gewählte Kachel neigt sich zu ihm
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

  var tilt = { raf: 0, x: 0, y: 0, node: null };
  function onPointer(e) {
    if (!active || S.mode !== 'home' || !document.body.classList.contains('a-pointer')) return;
    tilt.x = e.clientX; tilt.y = e.clientY;
    if (!tilt.raf) tilt.raf = requestAnimationFrame(tiltFrame);
  }
  function tiltFrame() {
    tilt.raf = 0;
    var n = S.focus.row === 0 ? tiles[S.focus.col] : null;
    if (tilt.node && tilt.node !== n) { tilt.node.style.removeProperty('--rx'); tilt.node.style.removeProperty('--ry'); tilt.node.style.removeProperty('--gx'); }
    tilt.node = n;
    if (!n) return;
    var r = n.getBoundingClientRect();
    var nx = clamp((tilt.x - (r.left + r.width / 2)) / (r.width / 2), -1.4, 1.4);
    var ny = clamp((tilt.y - (r.top + r.height / 2)) / (r.height / 2), -1.4, 1.4);
    var near = Math.abs(nx) < 1.4 && Math.abs(ny) < 1.4;
    n.style.setProperty('--rx', (near ? (-ny * 7).toFixed(2) : 0) + 'deg');
    n.style.setProperty('--ry', (near ? (nx * 9).toFixed(2) : 0) + 'deg');
    n.style.setProperty('--gx', (near ? (50 + nx * 40).toFixed(1) : 50) + '%');
  }
  function pointerIdle() {
    if (tilt.node) { tilt.node.style.removeProperty('--rx'); tilt.node.style.removeProperty('--ry'); tilt.node.style.removeProperty('--gx'); }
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
    modal.rect = null; modal.a.jump(0);
    active = false;
    cancelAnimationFrame(raf); raf = 0;
    endMove();
    if (D) D.root.hidden = true;
    release();
  }
  function onVisible() { if (active) { lastSy = -1; kick(); } }

  L.glass = {
    renderRows: renderRows, updateInputs: updateInputs, measure: measure, applyFocus: applyFocus, decorate: decorate,
    currentItem: currentItem, tileEl: function (row, col) { return row === 0 ? tiles[col] : chips[col]; },
    move: move, activate: activate, longPress: longPress, launch: launch, focusById: focusById, rerender: rerender,
    relayout: relayout, goFirst: goFirst, updateArt: updateArt, replayArt: function () {}, setAmbient: setAmbient,
    fitTitle: fitTitle, onPointer: onPointer, pointerIdle: pointerIdle, magReset: function () {}, paintFace: paintFace,
    refreshInfo: function () { infoKey = ''; updateInfo(); updateArt(currentItem(), false, false, true); },
    visibleImages: visibleImages, onBg: onBg, startMove: startMove, moving: function () { return moving; }, overlay: overlay,
    enter: enter, leave: leave, onVisible: onVisible, glOk: function () { return glOk && L.gfx.ok(); },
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
