/*
 * Lumen – Animationen: Schalter (Körper-Klassen), Start-Animation mit Logo,
 * strukturierter Aufbau bei Home und die Erkennung „Fernseher wurde gerade eingeschaltet“.
 *
 * Start-Animation „Nach dem Einschalten“:
 *   - Kaltstart von Lumen: nur, wenn sich die boot_id des Systems geändert hat
 *     (also das erste Mal nach einem echten Neustart),
 *   - Fernseher aus dem Standby (Quick Start+): Die Systemzeit ist dann weitergelaufen,
 *     die monotone Uhr (performance.now) nicht – der Sprung verrät das Aufwachen.
 */
(function (L) {
  'use strict';
  var S = L.S, el = L.el;
  // Intro bis zum ruhenden Logo, danach Halten (bis alles geladen ist, höchstens bis max),
  // dann Flug in die Startseite (exit); die Startseite taucht ab reveal dahinter auf.
  // Kurz (Standard): kein Halten – die Startseite steht schon mit dem Stand vom letzten Mal,
  // was noch fehlt, kommt danach. Nur beim allerersten Start (nichts gespeichert) höchstens 1,5 s.
  var STYLES = {
    blitz: { intro: 380, max: 380, maxCold: 1200, exit: 420, reveal: 110 },
    short: { intro: 800, max: 800, maxCold: 1500, exit: 560, reveal: 180 },
    long: { intro: 3500, max: 5000, maxCold: 9000, exit: 1000, reveal: 360 }
  };
  var BOOT_KEY = 'lumen.bootid';
  function style() { return STYLES[L.prefs.anim.bootStyle] || STYLES.short; }

  function on() { return !!L.prefs.anim.on; }

  // ------------------------------------------------------------------
  // Schalter → Klassen am body (das CSS hängt alles daran)
  // ------------------------------------------------------------------
  function apply() {
    var a = L.prefs.anim, b = document.body, m = on();
    // Tempo-Regler (Prozent) → Zeitfaktoren fürs CSS
    var root = document.documentElement.style;
    root.setProperty('--tk', String(+(100 / L.clamp(+a.tileSpeed || 100, 30, 200)).toFixed(3)));
    root.setProperty('--ck', String(+(100 / L.clamp(+a.cardSpeed || 100, 30, 200)).toFixed(3)));
    b.classList.toggle('anim', m);
    b.classList.toggle('a-float', m && a.float);
    b.classList.toggle('a-breathe', m && a.breathe);
    b.classList.toggle('a-pointer', m && a.pointer);
    var amb = b.classList.contains('a-ambient');
    b.classList.toggle('a-ambient', m && a.ambient);
    if (amb !== b.classList.contains('a-ambient')) { S.ambKey = ''; L.home.setAmbient(S.accent); }  // Abdunklung wandert in/aus der Leinwand
    b.setAttribute('data-swap', m ? a.swap : 'off');
    b.setAttribute('data-select', m ? a.select : 'off');
    if (!m || !a.pointer) L.home.pointerIdle();
  }

  // ------------------------------------------------------------------
  // Aufbau beim Öffnen (Home-Taste): schnell, Stück für Stück
  // ------------------------------------------------------------------
  // none: Lumen ist sofort da (nichts wird ausgeblendet und neu aufgebaut)
  var buildTimer = null, BUILDS = ['structured', 'stagger', 'soft', 'reveal'];
  function build(style) {
    var b = document.body;
    clearTimeout(buildTimer);
    b.classList.remove('building');
    BUILDS.forEach(function (s) { b.classList.remove('build-' + s); });
    style = style || L.prefs.anim.build;
    if (!on() || BUILDS.indexOf(style) < 0) return;
    void b.offsetWidth;                         // Animationen neu starten
    b.classList.add('building', 'build-' + style);
    if (style !== 'soft') L.home.replayArt();
    buildTimer = setTimeout(function () {
      b.classList.remove('building', 'build-' + style);
    }, style === 'reveal' ? 1300 : 1500);
  }

  // ------------------------------------------------------------------
  // Start-Animation
  // ------------------------------------------------------------------
  var B = { playing: false, timer: null, reveal: null, cap: null, done: null, revealed: false, exiting: false, run: 0 };

  function hideCover() {
    el.boot.classList.remove('pending', 'play', 'skip', 'exit');
    el.boot.hidden = true;
  }

  // ready: Promise, das erfüllt ist, wenn Apps, Bilder und Symbole bereit sind –
  // bis dahin hält das Logo an (verdeckt die Ladezeit), höchstens bis st.max (Kurz: gar nicht, wenn
  // der Stand vom letzten Mal schon da ist).
  function playBoot(done, ready) {
    var n = el.boot, run = ++B.run, st = style();
    B.st = st;
    clearTimeout(B.timer);
    clearTimeout(B.reveal);
    clearTimeout(B.cap);
    B.done = done || null;
    B.revealed = false;
    B.exiting = false;
    B.playing = true;
    S.mode = 'boot';
    n.hidden = false;
    clearTimeout(B.coverTimer);
    B.covered = false;
    B.wokeAt = Date.now();
    n.classList.remove('pending', 'play', 'skip', 'exit', 'short', 'blitz');
    n.classList.toggle('short', st !== STYLES.long);          // Blitz baut auf Kurz auf
    n.classList.toggle('blitz', st === STYLES.blitz);
    document.body.classList.toggle('quick', st !== STYLES.long);
    void n.offsetWidth;
    n.classList.add('play');
    if (L.timing) { L.timing.mark('boot'); L.timing.cancelReturn(); }
    var introDone = new Promise(function (res) { B.timer = setTimeout(res, st.intro); });
    var cap = new Promise(function (res) { B.cap = setTimeout(res, Math.max(st.intro, S.loaded ? st.max : st.maxCold)); });
    Promise.race([Promise.all([introDone, Promise.resolve(ready).catch(function () {})]), cap]).then(function () {
      if (run === B.run && !window.LUMEN_BOOT_HOLD) exit();       // HOLD: nur für Bild-für-Bild-Tests
    });
  }

  // Flug durch den Lichtpunkt; die Startseite taucht dahinter auf
  function exit() {
    if (!B.playing || B.exiting) return;
    B.exiting = true;
    clearTimeout(B.cap);
    el.boot.classList.add('exit');
    if (window.LUMEN_BOOT_HOLD) return;
    B.reveal = setTimeout(reveal, (B.st || style()).reveal);
    B.timer = setTimeout(finish, (B.st || style()).exit);
  }

  function reveal() {
    if (B.revealed) return;
    B.revealed = true;
    build('reveal');
  }

  function skip() {
    if (!B.playing) return;
    B.run++;
    clearTimeout(B.timer);
    clearTimeout(B.reveal);
    clearTimeout(B.cap);
    el.boot.classList.add('skip');
    reveal();
    B.timer = setTimeout(finish, 320);
  }

  function finish() {
    if (!B.playing) return;
    B.playing = false;
    clearTimeout(B.timer);
    clearTimeout(B.reveal);
    clearTimeout(B.cap);
    hideCover();
    if (S.mode === 'boot') S.mode = 'home';
    L.timing && L.timing.mark('usable');
    var d = B.done;
    B.done = null;
    if (d) d();
  }

  // ------------------------------------------------------------------
  // Welche Animation? 'boot' oder 'build'
  // ------------------------------------------------------------------
  function drift() {
    var p = window.performance;
    return p && p.now ? Date.now() - p.now() : NaN;
  }
  var drift0 = drift();
  function markHidden() { drift0 = drift(); lastCheck = window.performance && performance.now ? performance.now() : 0; }
  // true, wenn das System seit dem letzten Aufruf schlief (Standby)
  var lastCheck = window.performance && performance.now ? performance.now() : 0;
  function woke() {
    var d = drift(), p = window.performance && performance.now ? performance.now() : 0;
    var since = p - lastCheck;
    lastCheck = p;
    if (isNaN(d) || isNaN(drift0)) return false;
    var jump = d - drift0;
    drift0 = d;
    // performance.now steht im Standby: seit dem Aufwachen ist höchstens „since“ vergangen
    if (jump > 60000 && L.timing) L.timing.wake(since);
    return jump > 60000;
  }

  function withTimeout(p, ms) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error('timeout')); }, ms);
      p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }

  // Ist der Fernseher seit dem letzten Start von Lumen neu gestartet? (einmal pro Seitenstart)
  var bootCheck = null;
  function readBoot() {
    if (bootCheck) return bootCheck;
    if (!Luna.available()) return Promise.reject(new Error('kein Luna'));
    bootCheck = Luna.exec('cat /proc/sys/kernel/random/boot_id; cat /proc/uptime').then(function (out) {
      var lines = String(out || '').trim().split('\n'), id = (lines[0] || '').trim(), old = null;
      try { old = localStorage.getItem(BOOT_KEY); if (id) localStorage.setItem(BOOT_KEY, id); } catch (e) { /* ignorieren */ }
      var fresh = !(id && id === old);
      if (L.timing) L.timing.coldInfo(fresh, parseFloat(lines[1]));
      return fresh;
    });
    return bootCheck;
  }

  function decide(cold) {
    var a = L.prefs.anim;
    if (!on() || a.boot === 'off') { woke(); return Promise.resolve('build'); }
    if (!cold) return Promise.resolve(woke() ? 'boot' : 'build');
    if (a.boot === 'always') return Promise.resolve('boot');
    if (!Luna.available()) return Promise.resolve('boot');
    return withTimeout(readBoot(), 300)
      .then(function (fresh) { return fresh ? 'boot' : 'build'; })
      .catch(function () { return 'boot'; });
  }

  // ------------------------------------------------------------------
  // Ein/Aus direkt von webOS (tvpower): beim Ausschalten schon schwarz abdecken, damit nach dem
  // Einschalten nicht kurz das alte Menü aufblitzt, und beim Einschalten sofort starten – ohne auf
  // die nächste Uhr-Abfrage zu warten. Erkennt auch ein Einschalten ohne echten Tiefschlaf
  // (Active Standby), bei dem die Uhr nicht springt. Ohne Antwort des Dienstes bleibt es bei watchWake.
  // „Screen Off“ (Bild aus, Ton läuft) zählt nicht als Ausschalten.
  // ------------------------------------------------------------------
  var power = { armed: false, state: '' };
  function isOff(r) {
    var st = String(r.state || ''), pr = String(r.processing || '');
    if (/screen ?off|screen ?saver/i.test(st) && !/standby|suspend|power ?off/i.test(pr)) return false;
    return /standby|suspend|power ?off|warm/i.test(st) || /active standby|suspend|power ?off|prepare/i.test(pr);
  }
  function cover() {
    if (B.playing || document.hidden || !on() || L.prefs.anim.boot === 'off') return;
    if (S.mode !== 'home' && S.mode !== 'settings') return;
    B.covered = true;
    el.boot.classList.remove('play', 'skip', 'exit');
    el.boot.classList.add('pending');
    el.boot.hidden = false;
    clearTimeout(B.coverTimer);
    // Sicherheit: kam doch kein Einschalten (oder es wurde nicht gemeldet), nach 8 s wieder frei –
    // im Standby sieht man davon nichts, beim echten Einschalten startet ohnehin die Animation
    B.coverTimer = setTimeout(uncover, 8000);
  }
  function uncover() {
    clearTimeout(B.coverTimer);
    if (!B.covered || B.playing) return;
    B.covered = false;
    hideCover();
  }
  function watchPower(onWake) {
    if (!Luna.available() || !Luna.subscribe) return;
    Luna.subscribe('luna://com.webos.service.tvpower/power/getPowerState', {}, function (r) {
      if (!r || r.returnValue === false) return;
      if (!r.state && !r.processing) return;
      power.state = String(r.state || '');
      if (isOff(r)) {
        power.armed = true;
        cover();
        return;
      }
      if (!/^active$/i.test(power.state) || r.processing || !power.armed) return;
      power.armed = false;
      // gleich nach einer Erkennung über die Uhr (oder umgekehrt) nicht doppelt starten
      if (B.playing || Date.now() - (B.wokeAt || 0) < 4000) { uncover(); return; }
      if (document.hidden) { uncover(); return; }        // wird Lumen sichtbar, übernimmt wake() in main.js
      drift0 = drift();                                   // den Uhrsprung verbrauchen: watchWake startet nicht nochmal
      lastCheck = window.performance && performance.now ? performance.now() : 0;
      if (L.timing) L.timing.wake(0);
      if (on() && L.prefs.anim.boot !== 'off' && (S.mode === 'home' || S.mode === 'settings')) onWake();
      else { uncover(); if (L.timing) L.timing.mark('usable'); }
    });
  }

  // Lumen war beim Ausschalten vorne? Dann merkt das hier den Sprung beim Einschalten.
  function watchWake(onWake) {
    setInterval(function () {
      if (document.hidden || B.playing) return;
      if (!woke()) return;
      if (on() && L.prefs.anim.boot !== 'off') onWake();
      else if (L.timing) L.timing.mark('usable');    // ohne Animation ist Lumen sofort bedienbar
    }, 500);   // kostet nur eine Uhr-Abfrage; vorher 3 s, so lange stand nach dem Einschalten noch das alte Bild
  }

  L.anim = {
    apply: apply, build: build, playBoot: playBoot, skip: skip, hideCover: hideCover, exit: exit,
    decide: decide, probeBoot: function () { if (Luna.available()) readBoot().catch(function () {}); }, markHidden: markHidden, watchWake: watchWake, watchPower: watchPower, uncover: uncover,
    playing: function () { return B.playing; },
    covered: function () { return !!B.covered; },
    styleOf: function () { var s = L.prefs.anim.bootStyle; return s === 'long' || s === 'blitz' ? s : 'short'; }
  };
})(window.Lumen);
