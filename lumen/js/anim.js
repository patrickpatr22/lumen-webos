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
    b.classList.toggle('a-ambient', m && a.ambient);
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
    n.classList.remove('pending', 'play', 'skip', 'exit', 'short');
    n.classList.toggle('short', st === STYLES.short);
    document.body.classList.toggle('quick', st === STYLES.short);
    void n.offsetWidth;
    n.classList.add('play');
    L.timing && L.timing.mark('boot');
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

  function decide(cold) {
    var a = L.prefs.anim;
    if (!on() || a.boot === 'off') { woke(); return Promise.resolve('build'); }
    if (!cold) return Promise.resolve(woke() ? 'boot' : 'build');
    if (a.boot === 'always') return Promise.resolve('boot');
    if (!Luna.available()) return Promise.resolve('boot');
    return withTimeout(Luna.exec('cat /proc/sys/kernel/random/boot_id; cat /proc/uptime'), 300)
      .then(function (out) {
        var lines = String(out || '').trim().split('\n'), id = (lines[0] || '').trim(), old = null;
        var up = parseFloat(lines[1]);
        if (L.timing && !isNaN(up)) L.timing.uptime(up);
        try { old = localStorage.getItem(BOOT_KEY); localStorage.setItem(BOOT_KEY, id); } catch (e) { /* ignorieren */ }
        return id && id === old ? 'build' : 'boot';
      })
      .catch(function () { return 'boot'; });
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
    decide: decide, markHidden: markHidden, watchWake: watchWake,
    playing: function () { return B.playing; },
    styleOf: function () { return L.prefs.anim.bootStyle === 'long' ? 'long' : 'short'; }
  };
})(window.Lumen);
