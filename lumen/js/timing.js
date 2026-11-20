/*
 * Lumen – Startzeiten messen.
 *
 * Misst bei jedem Start, wie lange es bis „bedienbar“ dauert, und merkt sich die letzten zehn:
 *   - Kaltstart: Laufzeit des Systems, als Lumen startete (/proc/uptime), dann Lumens eigene Zeit
 *     bis zum ersten Bild, bis zur Animation und bis bedienbar.
 *   - Aufwachen aus dem Standby: wie schnell Lumen es bemerkt hat (höchstens), dann bis bedienbar.
 *   - Rückkehr aus einer App: erstes Bild, ab wann es flüssig läuft, Zahl der Ruckler (> 50 ms).
 * Anzeige unter Anpassen → Animationen, Protokoll in /var/lib/webosbrew/lumen/start.log.
 */
(function (L) {
  'use strict';
  var KEY = 'lumen.times', RKEY = 'lumen.returns';
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }

  // Kaltstart: Seitenstart ist performance.now() = 0
  var rec = { kind: 'cold', t0: 0, marks: {} };

  function list(k) {
    try { var a = JSON.parse(localStorage.getItem(k || KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function push(k, r) {
    var a = list(k);
    a.unshift(r);
    try { localStorage.setItem(k, JSON.stringify(a.slice(0, 10))); } catch (e) { /* ignorieren */ }
  }
  function writeLog(r) {
    // Protokoll für die Fehlersuche – erst, wenn alles steht, und ohne auf die Antwort zu warten
    setTimeout(function () {
      if (!Luna.available()) return;
      var f = Luna.shq(L.DATA_DIR + '/start.log');
      Luna.exec('mkdir -p ' + Luna.shq(L.DATA_DIR) + '; echo ' + Luna.shq(line(r)) + ' >> ' + f +
        '; tail -n 50 ' + f + ' > ' + f + '.t && mv -f ' + f + '.t ' + f).catch(function () {});
    }, 2500);
  }

  // Rückkehr aus einer App: wie schnell kommt das erste Bild, ab wann läuft alles flüssig?
  // Zählt 2,5 s lang die Bildabstände (requestAnimationFrame); über 50 ms = sichtbarer Ruckler.
  var watching = false, cancelled = false;
  function watchReturn() {
    if (watching || !window.requestAnimationFrame) return;
    watching = true;
    cancelled = false;
    var t0 = now(), last = t0, first = null, janks = 0, smooth = 0, worst = 0;
    requestAnimationFrame(function f() {
      var n = now(), d = n - last;
      last = n;
      if (first === null) first = Math.round(n - t0);
      else if (d > 50) { janks++; smooth = Math.round(n - t0); worst = Math.max(worst, Math.round(d)); }
      if (n - t0 < 2500 && !document.hidden && !cancelled) { requestAnimationFrame(f); return; }
      watching = false;
      if (cancelled || n - t0 < 2500) return;           // doch Start-Animation oder wieder weg
      var r = { at: Date.now(), kind: 'return', first: first, smooth: Math.max(first, smooth), janks: janks, worst: worst };
      push(RKEY, r);
      writeLog(r);
    });
  }

  function mark(name) {
    if (!rec || rec.marks[name] != null) return;
    rec.marks[name] = Math.round(now() - rec.t0);
    if (name === 'usable') done();
  }

  function done() {
    var m = rec.marks, r = {
      at: Date.now(),
      kind: rec.kind,
      total: m.usable,
      anim: m.boot != null ? m.usable - m.boot : 0,
      frame: m.frame,
      sys: rec.sys,
      detect: rec.detect
    };
    rec = null;
    push(KEY, r);
    writeLog(r);
  }

  function sec(ms) { return (Math.round(ms / 100) / 10).toFixed(1).replace('.', ',') + ' s'; }

  function line(r) {
    var d = new Date(r.at), p = function (n) { return (n < 10 ? '0' : '') + n; };
    if (r.kind === 'return') {
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) +
        ' return erstesBild=' + r.first + 'ms fluessigAb=' + r.smooth + 'ms ruckler=' + r.janks + ' schlimmster=' + r.worst + 'ms';
    }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) +
      ' ' + r.kind + ' bedienbar=' + r.total + 'ms animation=' + r.anim + 'ms' +
      (r.frame != null ? ' erstesBild=' + r.frame + 'ms' : '') +
      (r.sys != null ? ' systemVorher=' + r.sys + 'ms' : '') +
      (r.detect != null ? ' erkanntNach<=' + r.detect + 'ms' : '');
  }

  function describeReturn() {
    var r = list(RKEY)[0];
    if (!r) return '';
    return 'Letzte Rückkehr aus einer App: flüssig nach ' + sec(r.smooth) +
      (r.janks ? ' (' + r.janks + ' Ruckler)' : ' (ohne Ruckler)') + '.';
  }

  // Lesbare Zusammenfassung des letzten Starts für die Einstellungen
  function describe() {
    var r = list()[0];
    if (!r) return 'Noch keine Messung – schalte den Fernseher einmal aus und wieder ein.';
    if (r.kind === 'wake') {
      return 'Letztes Einschalten aus dem Standby: bedienbar nach ' + sec(r.total) + ' (bemerkt nach höchstens ' +
        sec(r.detect || 0) + ', Animation ' + sec(r.anim) + ').';
    }
    if (r.kind === 'cold') {
      return 'Letzter Kaltstart: ' + (r.sys != null ? 'webOS brauchte ' + sec(r.sys) + ', dann ' : '') +
        'Lumen bedienbar nach ' + sec(r.total) + ' (' + (r.frame != null ? 'erstes Bild ' + sec(r.frame) + ', ' : '') + 'Animation ' + sec(r.anim) + ').';
    }
    return 'Letzter Start: bedienbar nach ' + sec(r.total) + '.';
  }

  L.timing = {
    mark: mark,
    // System lief schon so lange, bevor Lumens Seite zu laden begann
    uptime: function (s) { if (rec && rec.kind === 'cold') rec.sys = Math.max(0, Math.round(s * 1000 - now())); },
    // Aufwachen erkannt; seit dem Aufwachen sind höchstens sinceMs vergangen
    wake: function (sinceMs) {
      sinceMs = Math.max(0, Math.min(sinceMs || 0, 10000));
      rec = { kind: 'wake', t0: now() - sinceMs, marks: {}, detect: Math.round(sinceMs) };
    },
    list: function () { return list(KEY); },
    returns: function () { return list(RKEY); },
    watchReturn: watchReturn,
    cancelReturn: function () { cancelled = true; },
    describe: describe,
    describeReturn: describeReturn
  };

  // ------------------------------------------------------------------
  // Wann startet webOS das nächste Mal neu? webOS startet den Fernseher beim Ausschalten neu,
  // sobald er seit dem letzten Neustart eine Zeit lang in Betrieb war (Standard 24 h, mit
  // tvclean 72 h; Standby zählt nicht). Danach ist das nächste Einschalten ein Kaltstart.
  // Wird beim Öffnen von „Animationen“ gelesen (höchstens alle 30 s).
  // ------------------------------------------------------------------
  var sys = { info: null, at: 0, busy: false };
  function hours(h) {
    if (h < 1) return Math.max(1, Math.round(h * 60)) + ' min';
    return (h < 10 ? (Math.round(h * 10) / 10).toFixed(1).replace('.', ',') : String(Math.round(h))) + ' h';
  }
  function loadSys() {
    if (sys.busy || Date.now() - sys.at < 30000 || !Luna.available()) return;
    sys.busy = true;
    Luna.exec("cat /proc/uptime; echo @@; luna-send -n 1 luna://com.webos.service.qbd/getResetTime '{}' </dev/null 2>/dev/null", 6000)
      .then(function (out) {
        var parts = String(out || '').split('@@'), up = parseFloat(parts[0]);
        var m = /[Tt]ime[A-Za-z]*"\s*:\s*(\d+)/.exec(parts[1] || '');
        if (isNaN(up)) return;
        sys.info = { up: up, limit: m ? +m[1] : null };
        sys.at = Date.now();
        if (L.ui && L.ui.refreshOpen) L.ui.refreshOpen();
      })
      .catch(function () { sys.at = Date.now(); })
      .then(function () { sys.busy = false; });
  }
  L.sysinfo = {
    load: loadSys,
    info: function () { return sys.info; },
    text: function () {
      loadSys();
      var i = sys.info;
      if (!i) return '';
      var h = i.up / 3600, t = 'webOS läuft seit ' + hours(h) + ' Betrieb (Standby zählt nicht).';
      if (i.limit) {
        var left = i.limit / 60 - h;
        t += left > 0.05
          ? ' Nach weiteren ' + hours(left) + ' startet webOS beim Ausschalten neu – das Einschalten danach ist ein Kaltstart.'
          : ' Beim nächsten Ausschalten startet webOS neu – das Einschalten danach ist ein Kaltstart.';
      }
      return t;
    }
  };
})(window.Lumen);
