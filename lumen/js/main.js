/*
 * Lumen – Start und Steuerung: Tasten, Startparameter (Home/Source), Aufwachen und
 * Schlafen (Vorder-/Hintergrund), Uhr, Bildschirmschoner.
 *
 * Startparameter:
 *   {"focus":"apps"}                     Home-Taste → zurück zur letzten Auswahl (oder erste App)
 *   {"focus":"inputs","key":"source"}    Source-Taste → Eingänge (oder Apps, je nach Einstellung)
 *   {"shot":"<appId>","t":<Sekunden>}    go-home hat gerade ein Vorschaubild aufgenommen
 *
 * Verlassen und Zurückkehren: Lumen bleibt im Hintergrund unverändert stehen. webOS zeigt
 * beim Zurückkommen zuerst das letzte Bild von Lumen – deshalb wird nichts ausgeblendet oder
 * neu aufgebaut, und die Auswahl bleibt, wo sie war. So sieht man keinen Wechsel.
 */
(function (L) {
  'use strict';
  var S = L.S, el = L.el, KEY = L.KEY;

  // ------------------------------------------------------------------
  // Uhr
  // ------------------------------------------------------------------
  var lastTime = '', clockFlip = false;
  function tick() {
    var d = new Date(), time = L.pad(d.getHours()) + ':' + L.pad(d.getMinutes());
    if (time === lastTime) return;
    lastTime = time;
    el.clock.textContent = time;
    el.saverClock.textContent = time;
    el.date.textContent = L.prefs.layout === 'glass'
      ? L.WEEKDAYS[d.getDay()].slice(0, 2) + '., ' + d.getDate() + '. ' + L.MONTHS[d.getMonth()].slice(0, 3) + (L.MONTHS[d.getMonth()].length > 4 ? '.' : '')
      : L.WEEKDAYS[d.getDay()] + ', ' + d.getDate() + '. ' + L.MONTHS[d.getMonth()];
    clockFlip = !clockFlip;
    el.clock.classList.remove(clockFlip ? 'tick-b' : 'tick-a');
    el.clock.classList.add(clockFlip ? 'tick-a' : 'tick-b');
  }

  // ------------------------------------------------------------------
  // Bildschirmschoner (OLED-Schutz)
  // ------------------------------------------------------------------
  var idleTimer = null, saverTimer = null;
  function bumpIdle() {
    clearTimeout(idleTimer);
    if (document.hidden) return;
    var m = +L.prefs.saverMin;
    if (m > 0) idleTimer = setTimeout(startSaver, m * 60000);
  }
  function placeSaverClock() {
    var c = el.saverClock;
    c.classList.add('hide');
    setTimeout(function () {
      var w = c.offsetWidth || 420, h = c.offsetHeight || 180;
      c.style.left = Math.round(80 + Math.random() * (1920 - 160 - w)) + 'px';
      c.style.top = Math.round(80 + Math.random() * (1080 - 160 - h)) + 'px';
      c.classList.remove('hide');
    }, 1400);
  }
  function startSaver() {
    if (S.mode === 'prompt' || S.mode === 'boot') return;
    closeLayers();
    L.wled.leave();
    L.preview.stopLive();
    S.mode = 'saver';
    el.saver.hidden = false;
    document.body.classList.add('saver');
    tick();
    placeSaverClock();
    clearInterval(saverTimer);
    saverTimer = setInterval(placeSaverClock, 30000);
  }
  function stopSaver() {
    S.mode = 'home';
    el.saver.hidden = true;
    document.body.classList.remove('saver');
    clearInterval(saverTimer);
    bumpIdle();
    L.wled.color(S.accent);
  }

  function closeLayers() {
    L.ui.closePop();
    if (S.mode === 'prompt') L.ui.closePrompt();
    if (S.mode === 'settings') L.ui.closeSettings();
    if (S.mode === 'sheet') L.ui.closeSheet();
    if (S.mode === 'saver') stopSaver();
  }

  function applyTheme() {
    S.theme = 'glas';                                  // seit 1.6 nur noch Glas
    document.body.setAttribute('data-theme', S.theme);
    L.bg.apply();
  }

  // ------------------------------------------------------------------
  // Tasten
  // ------------------------------------------------------------------
  var ok = { down: false, long: false, timer: null, at: 0 };

  function onKeyDown(e) {
    var k = e.keyCode;
    if (L.anim.covered()) L.anim.uncover();       // abgedeckt fürs Einschalten, aber doch bedient
    var back = k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE;
    if (S.mode === 'boot') {                       // jede Taste überspringt die Start-Animation
      e.preventDefault();
      ok.down = false;
      L.anim.skip();
      return;
    }
    if (L.ui.key(e, k, back)) return;
    bumpIdle();
    if (S.mode === 'saver') { e.preventDefault(); stopSaver(); ok.down = false; return; }

    if (k === KEY.OK) {
      e.preventDefault();
      if (ok.down && Date.now() - ok.at < 3000) return; // Tastenwiederholung
      ok.down = true; ok.long = false; ok.at = Date.now();
      clearTimeout(ok.timer);
      ok.timer = setTimeout(function () {
        if (!ok.down) return;
        ok.long = true;
        if (S.mode === 'home') L.home.longPress(L.home.currentItem());
      }, L.LONG_PRESS_MS);
      return;
    }
    if (S.mode !== 'home') return;
    switch (k) {
      case KEY.LEFT: e.preventDefault(); L.home.move(-1, 0); break;
      case KEY.RIGHT: e.preventDefault(); L.home.move(1, 0); break;
      case KEY.UP: e.preventDefault(); L.home.move(0, -1); break;
      case KEY.DOWN: e.preventDefault(); L.home.move(0, 1); break;
      default:
        if (back) {
          e.preventDefault();
          // Launcher nie verlassen – stattdessen zurück zur ersten Kachel
          L.home.goFirst(0);
        }
    }
  }

  function onKeyUp(e) {
    if (e.keyCode !== KEY.OK || S.mode === 'prompt') return;
    e.preventDefault();
    if (!ok.down) return;
    ok.down = false;
    clearTimeout(ok.timer);
    if (ok.long) return;
    if (L.ui.ok()) return;
    if (S.mode === 'home') L.home.activate(L.home.currentItem());
  }

  function onPointer(e) {
    if (S.mode === 'saver') { stopSaver(); return; }
    if (S.mode === 'boot') return;
    var now = Date.now();
    if (now - (onPointer.bumped || 0) > 1000) { onPointer.bumped = now; bumpIdle(); }
    L.home.onPointer(e);
  }

  // ------------------------------------------------------------------
  // Startparameter
  // ------------------------------------------------------------------
  function launchParams() {
    try {
      var p = window.PalmSystem && window.PalmSystem.launchParams;
      if (!p) return {};
      return (typeof p === 'string' ? JSON.parse(p) : p) || {};
    } catch (e) {
      return {};
    }
  }

  // returning: Lumen kommt gerade aus dem Hintergrund zurück
  function applyLaunchParams(p, returning) {
    if (p.shot) L.preview.noteShot(p.shot, p.t);
    var before = L.home.currentItem();
    if (p.focus === 'inputs') {
      S.userMoved = true;
      L.home.goFirst(L.prefs.sourceFocus === 'apps' ? 0 : 1);
    } else if (p.focus === 'apps') {
      // Home: aus einer App zurück → die Auswahl bleibt (nahtlos); in Lumen selbst → erste App
      if (!(returning && L.prefs.homeFocus !== 'first' && before)) L.home.goFirst(0);
    }
    var cur = L.home.currentItem();
    if (p.shot && cur && cur.id === p.shot) {
      if (L.timing) L.timing.note('neues Vorschaubild');
      L.home.updateArt(cur, true, false, true);   // neues Bild weich überblenden
    }
  }

  // Bei einem erneuten Start (Home-Taste, App-Symbol) sicher in den Vordergrund kommen.
  function bringToFront() {
    try {
      var sys = window.webOSSystem || window.PalmSystem;
      if (sys && typeof sys.activate === 'function') sys.activate();
    } catch (e) { /* ignorieren */ }
  }

  // ------------------------------------------------------------------
  // Sichtbar werden / verschwinden
  // ------------------------------------------------------------------
  var wakeTimer = null, laterTimer = null;

  function afterShow() {
    if (L.timing) L.timing.mark('usable');
    bumpIdle();
    L.wled.color(S.accent);
    // Neuer Gruß erst, wenn sich alles gesetzt hat: das Tippen ändert sonst genau in den
    // ersten Momenten nach der Rückkehr laufend Text, während der Fernseher noch alles neu zeichnet
    clearTimeout(greetTimer);
    greetTimer = setTimeout(function () { if (!document.hidden) { if (L.timing) L.timing.note('Gruß'); L.greet.next(); } }, 700);
    if (deferred) { var d = deferred; deferred = null; setTimeout(d, 1200); }
  }
  var greetTimer = null;

  // Beim Start nicht Nötiges (Web-Backend, Leiste-/Autoshot-Schalter, Abgleich der App-Liste)
  // läuft erst, wenn Lumen steht – vorher würde es mit der Animation um den Homebrew-Dienst konkurrieren
  var deferred = null;

  // Arbeit, die nach dem Zurückkommen nicht sofort sein muss, kommt erst, wenn alles steht:
  // Eingangsstatus (und höchstens einmal pro Minute die App-Liste). Den Bestand an Vorschaubildern
  // braucht es nur selten neu – neue Bildschirmfotos bringt go-home direkt mit, Änderungen im
  // Web-Backend meldet backend.watch.
  // Erst nach 3,2 s und wenn nichts anderes ansteht (requestIdleCallback): auf dem Fernseher
  // blockierte der Abgleich sonst genau dann, wenn man nach der Rückkehr gleich weiterbedient.
  // Die App-Liste höchstens alle 10 Minuten – sie ändert sich praktisch nur durch Installieren.
  var lastSync = 0;
  function whenIdle(fn) {
    if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout: 2000 });
    else setTimeout(fn, 0);
  }
  function later() {
    clearTimeout(laterTimer);
    laterTimer = setTimeout(function () {
      whenIdle(function () {
        if (document.hidden) return;
        if (L.timing) L.timing.note('Abgleich');
        L.data.refresh(false, false, 600000);
        if (Date.now() - lastSync < 300000) return;
        lastSync = Date.now();
        L.preview.sync().then(function () {
          var it = L.home.currentItem();
          if (it) L.home.updateArt(it, false, false, true);
        });
      });
    }, 3200);
  }

  // Lumen kommt aus dem Hintergrund zurück: nach dem Einschalten Start-Animation,
  // sonst (Standard) einfach weiter wie vorher – optional mit sanftem Aufbau
  function wake() {
    clearTimeout(wakeTimer);
    if (!S.away) return;
    S.away = false;
    document.body.classList.remove('paused');     // falls das Sichtbar-Ereignis erst später kommt
    if (S.bootOnShow) {
      S.bootOnShow = false;
      if (L.timing) L.timing.cancelReturn();
      L.anim.playBoot(afterShow, decodeVisible());
      return;
    }
    L.anim.decide(false).then(function (kind) {
      if (kind === 'boot') {
        L.anim.playBoot(afterShow, Promise.resolve(L.data.refresh(false)).then(decodeVisible));
      } else {
        L.anim.build();                       // „Keiner“: macht nichts
        afterShow();
        later();
      }
    });
  }

  function replayBoot() {
    if (S.mode !== 'home') closeLayers();
    L.anim.playBoot(afterShow, decodeVisible());
  }

  function onRelaunch() {
    var returning = !!S.away || !!document.hidden;
    bringToFront();
    closeLayers();
    applyLaunchParams(launchParams(), returning);
    if (returning) {
      S.away = true;
      S.returnAt = Date.now();
      // nur echte Rückkehr messen: Lumen war schon einmal sichtbar und ist dann in den Hintergrund
      if (L.timing && S.hiddenAt) L.timing.watchReturn(Date.now() - S.hiddenAt);
      wake();
    }
    else bumpIdle();                              // war schon zu sehen: nur die Auswahl springt
  }

  function onVisibility() {
    document.body.classList.toggle('paused', document.hidden);
    if (document.hidden) {
      clearTimeout(idleTimer);
      clearTimeout(wakeTimer);
      clearTimeout(laterTimer);
      S.away = true;
      S.hiddenAt = Date.now();
      L.anim.markHidden();
      L.anim.uncover();
      clearTimeout(greetTimer);
      L.wled.leave();
      L.preview.stopLive();
      closeLayers();
      return;
    }
    // Die ersten Momente zeichnet der Fernseher alles neu (er gibt die Grafik einer App im
    // Hintergrund frei). Das kurze Anhalten der Dauer-Animationen (1.8.0/1.8.1) hat nichts
    // gebracht – das Wiederanlaufen kostete auf dem Fernseher selbst einen Ruckler (352 ms).
    S.returnAt = Date.now();
    if (L.home.onVisible) L.home.onVisible();
    // Startet Lumen unsichtbar und wird dann gezeigt (frischer Start), ist das keine Rückkehr
    if (L.timing && S.hiddenAt) L.timing.watchReturn(Date.now() - S.hiddenAt);
    // Kurz warten: kommt gleich ein webOSRelaunch (Home/Source), übernimmt der
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(wake, 150);
  }

  // Bereit, wenn die sichtbaren Symbole und das Bild der Karte dekodiert sind
  function decodeVisible() {
    var imgs = L.home.visibleImages ? L.home.visibleImages()
      : (S.nodes[0] || []).slice(0, 7).map(function (t) { return t.querySelector('img.tile-icon'); }).filter(Boolean);
    return Promise.all(imgs.map(function (i) {
      return (i.decode ? i.decode() : Promise.resolve()).catch(function () {});
    })).then(function () { return L.preview.prepare(L.home.currentItem(), 2500); });
  }

  // ------------------------------------------------------------------
  // Start
  // ------------------------------------------------------------------
  function init() {
    window.LUMEN_VERSION = L.VERSION;
    applyTheme();
    L.anim.apply();

    // Sofort mit dem Stand vom letzten Mal starten, im Hintergrund aktualisieren
    var cache = Luna.available() ? L.data.loadCache() : null;
    if (cache) {
      S.allApps = cache.apps;
      S.appSig = cache.sig || '';
      S.colors = cache.colors || {};
      S.inputStatus = cache.inputStatus || {};
      S.statusSig = JSON.stringify(S.inputStatus);
      S.loaded = true;
      if (cache.ver !== L.VERSION) S.iconsStale = true;   // nach einem Update fehlt der Symbol-Ordner
    }

    tick();
    setInterval(tick, 5000);
    L.layout.apply(true);            // Darstellung (Lumen oder Glas) – setzt L.home
    L.data.rebuild();
    L.home.renderRows();
    S.focus = { row: S.rows[0].items.length ? 0 : 1, col: 0 };
    L.home.applyFocus(true);
    applyLaunchParams(launchParams(), false);
    if (window.requestAnimationFrame) requestAnimationFrame(function () { if (L.timing) L.timing.mark('frame'); });

    // Zuerst klären, ob gerade eingeschaltet wurde – davon hängt ab, was als Erstes zu sehen ist
    var decided = L.anim.decide(true);

    // Mit gespeichertem Stand muss nichts abgewartet werden: die Startseite steht schon.
    // Die App-Liste wird erst abgeglichen, wenn Lumen bedienbar ist (nach einem Update sofort,
    // weil dann die Symbole neu abgelegt werden müssen).
    var early = !cache || S.iconsStale || L.anim.styleOf() === 'long';

    // Laden läuft hinter der Start-Animation: Liste, Vorschaubilder, Schrift, Symbole
    var synced = L.preview.sync().then(function () { L.home.updateArt(L.home.currentItem(), true, true); });
    var refreshed = early ? new Promise(function (res) {
      setTimeout(function () { Promise.resolve(L.data.refresh(false)).then(res, res); }, cache ? 300 : 0);
    }) : Promise.resolve();
    var fonts = document.fonts && document.fonts.ready ? document.fonts.ready.then(function () {
      L.home.measure(); L.home.applyFocus(true); L.home.fitTitle();
    }) : Promise.resolve();
    var ready = Promise.all([synced, refreshed, fonts].map(function (p) { return p.catch(function () {}); }))
      .then(decodeVisible);

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('mousemove', onPointer);
    document.addEventListener('webOSRelaunch', onRelaunch);
    document.addEventListener('visibilitychange', onVisibility);
    // webOS blendet den Zeiger aus, sobald Pfeiltasten benutzt werden
    document.addEventListener('cursorStateChange', function (e) {
      if (e && e.detail && e.detail.visibility === false) L.home.pointerIdle();
    });

    L.greet.start();
    var onPowerOn = function () { if (S.mode === 'home' || S.mode === 'settings') replayBoot(); };
    L.anim.watchWake(onPowerOn);
    L.anim.watchPower(onPowerOn);
    deferred = function () {
      lastSync = Date.now();
      L.anim.probeBoot();          // für die Messung: Fernseher frisch gestartet oder nur Lumen? (Animation aus)
      if (!early) L.data.refresh(false);
      L.preview.syncAutoshot();
      L.bar.sync(false);
      if (L.prefs.backend.on) L.backend.start();
      L.backend.watch();
    };

    decided.then(function (kind) {
      // Beim Hochfahren vorgeladen (Startseiten-Modus): noch unsichtbar – die Start-Animation
      // kommt erst, wenn Lumen das erste Mal gezeigt wird
      if (kind === 'boot' && document.hidden) {
        S.away = true;
        S.bootOnShow = true;
        L.anim.hideCover();
        L.anim.build('none');
        return;
      }
      if (kind === 'boot') L.anim.playBoot(afterShow, ready);
      else {
        // Lumen wurde nur neu gestartet: mit gespeichertem Stand sofort, sonst kurz aufs Wichtigste warten
        Promise.race([ready, new Promise(function (r) { setTimeout(r, cache ? 0 : 1200); })]).then(function () {
          L.anim.hideCover(); L.anim.build(L.prefs.anim.on ? 'reveal' : 'none'); afterShow();
        });
      }
    });
  }

  L.main = { bumpIdle: bumpIdle, applyTheme: applyTheme, replayBoot: replayBoot, startSaver: startSaver, decodeVisible: decodeVisible,
    tick: function () { lastTime = ''; tick(); } };
  init();
})(window.Lumen);
