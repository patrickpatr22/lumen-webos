/*
 * Lumen – Startzeiten messen.
 *
 * Misst bei jedem Start, wie lange es bis „bedienbar“ dauert, und merkt sich die letzten zehn:
 *   - Kaltstart: Laufzeit des Systems, als Lumen startete (/proc/uptime), dann Lumens eigene Zeit
 *     bis zum ersten Bild, bis zur Animation und bis bedienbar.
 *   - Aufwachen aus dem Standby: wie schnell Lumen es bemerkt hat (höchstens), dann bis bedienbar.
 * Anzeige unter Anpassen → Animationen, Protokoll in /var/lib/webosbrew/lumen/start.log.
 */
(function (L) {
  'use strict';
  var KEY = 'lumen.times';
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }

  // Kaltstart: Seitenstart ist performance.now() = 0
  var rec = { kind: 'cold', t0: 0, marks: {} };

  function list() {
    try { var a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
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
    var a = list();
    a.unshift(r);
    try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, 10))); } catch (e) { /* ignorieren */ }
    // Protokoll für die Fehlersuche – erst, wenn alles steht, und ohne auf die Antwort zu warten
    setTimeout(function () {
      if (!Luna.available()) return;
      var f = Luna.shq(L.DATA_DIR + '/start.log');
      Luna.exec('mkdir -p ' + Luna.shq(L.DATA_DIR) + '; echo ' + Luna.shq(line(r)) + ' >> ' + f +
        '; tail -n 50 ' + f + ' > ' + f + '.t && mv -f ' + f + '.t ' + f).catch(function () {});
    }, 2500);
  }

  function sec(ms) { return (Math.round(ms / 100) / 10).toFixed(1).replace('.', ',') + ' s'; }

  function line(r) {
    var d = new Date(r.at), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) +
      ' ' + r.kind + ' bedienbar=' + r.total + 'ms animation=' + r.anim + 'ms' +
      (r.frame != null ? ' erstesBild=' + r.frame + 'ms' : '') +
      (r.sys != null ? ' systemVorher=' + r.sys + 'ms' : '') +
      (r.detect != null ? ' erkanntNach<=' + r.detect + 'ms' : '');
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
        'Lumen bedienbar nach ' + sec(r.total) + ' (erstes Bild ' + sec(r.frame || 0) + ', Animation ' + sec(r.anim) + ').';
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
    list: list,
    describe: describe
  };
})(window.Lumen);
