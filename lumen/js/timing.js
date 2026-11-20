/*
 * Lumen – Startzeiten messen.
 *
 * Misst bei jedem Start, wie lange es bis „bedienbar“ dauert, und merkt sich die letzten zehn:
 *   - Kaltstart: Laufzeit des Systems, als Lumen startete (/proc/uptime), dann Lumens eigene Zeit
 *     bis zum ersten Bild, bis zur Animation und bis bedienbar.
 *   - Aufwachen aus dem Standby: wie schnell Lumen es bemerkt hat (höchstens), dann bis bedienbar.
 *   - Rückkehr aus einer App: erstes Bild, ab wann es flüssig läuft, jeder Ruckler (> 50 ms) mit
 *     Zeitpunkt, Dauer und dem, was Lumen gerade getan hat (note()) – damit sich Ruckler zuordnen lassen.
 *   - Start von Lumen: ob der Fernseher dabei frisch gestartet ist (boot_id) oder nur Lumen.
 * Anzeige unter Anpassen → Animationen, Protokoll in /var/lib/webosbrew/lumen/start.log.
 */
(function (L) {
  'use strict';
  var KEY = 'lumen.times', RKEY = 'lumen.returns';
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }

  // Start von Lumen: Seitenstart ist performance.now() = 0
  var PAGE = Math.random().toString(36).slice(2, 8);
  var rec = { kind: 'cold', t0: 0, marks: {}, page: PAGE };
  // Nach einem Update startet Lumen neu – das ist kein Beenden durch webOS
  var VKEY = 'lumen.ver', KILLS = 'lumen.kills', prevVer = null;
  try { prevVer = localStorage.getItem(VKEY); localStorage.setItem(VKEY, L.VERSION); } catch (e) { /* ignorieren */ }
  var afterUpdate = prevVer !== L.VERSION;
  var hiddenStart = !!document.hidden;        // vorgeladen (Startseiten-Modus) statt geöffnet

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
  // Zählt 3 s lang die Bildabstände (requestAnimationFrame); über 50 ms = Ruckler. Zu jedem
  // Ruckler wird gemerkt, was Lumen kurz davor angestoßen hat (note): Vorschau, Gruß, Abgleich …
  // Lange Aufgaben (> 50 ms) im Hauptfaden sagen, ob in einem Ruckler Lumen selbst gerechnet hat
  // (Skript, Stil, Layout) – oder ob der Fernseher gezeichnet hat und Lumen nur warten musste.
  var WATCH_MS = 3000;
  var watching = false, cancelled = false, w0 = 0, notes = [], tasks = [], obs = null;
  function note(label) {
    if (watching) notes.push([Math.round(now() - w0), label]);
  }
  function cause(start, end) {
    var busy = 0, hits = [];
    tasks.forEach(function (t) { busy += Math.max(0, Math.min(end, t[0] + t[1]) - Math.max(start, t[0])); });
    notes.forEach(function (n) { if (n[0] <= end && n[0] >= start - 250 && hits.indexOf(n[1]) < 0) hits.push(n[1]); });
    var who = !obs ? '' : busy >= (end - start) * 0.5 ? 'Lumen rechnet' : 'Fernseher zeichnet';
    return [who].concat(hits.length ? ['dabei: ' + hits.join(', ')] : []).filter(Boolean).join('; ');
  }
  function observeTasks() {
    tasks = [];
    if (obs || !window.PerformanceObserver) return;
    try {
      obs = new PerformanceObserver(function (l) {
        l.getEntries().forEach(function (e) { if (watching) tasks.push([Math.round(e.startTime - w0), Math.round(e.duration)]); });
      });
      obs.observe({ entryTypes: ['longtask'] });
    } catch (e) { obs = null; }
  }
  function watchReturn(awayMs) {
    if (watching || !window.requestAnimationFrame) return;
    watching = true;
    cancelled = false;
    notes = [];
    var away = awayMs > 0 ? Math.round(awayMs) : null;
    var t0 = w0 = now(), last = t0, first = null, list2 = [], smooth = 0, worst = 0;
    observeTasks();
    requestAnimationFrame(function f() {
      var n = now(), d = n - last;
      last = n;
      if (first === null) first = Math.round(n - t0);
      else if (d > 50) {
        smooth = Math.round(n - t0);
        worst = Math.max(worst, Math.round(d));
        if (list2.length < 8) list2.push([Math.round(n - d - t0), Math.round(d)]);
      }
      if (n - t0 < WATCH_MS && !document.hidden && !cancelled) { requestAnimationFrame(f); return; }
      watching = false;
      if (cancelled || n - t0 < WATCH_MS) return;           // doch Start-Animation oder wieder weg
      var r = { at: Date.now(), kind: 'return', first: first, smooth: Math.max(first, smooth), janks: list2.length, worst: worst,
        list: list2.map(function (j) { return [j[0], j[1], cause(j[0], j[0] + j[1])]; }),
        busy: tasks.reduce(function (a, t) { return a + t[1]; }, 0), away: away };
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
      page: rec.page,
      boot: rec.boot,
      update: rec.update,
      preload: hiddenStart,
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

  function dur(ms) {
    var s = Math.round(ms / 1000);
    if (s < 90) return s + ' s';
    var m = Math.round(s / 60);
    return m < 90 ? m + ' min' : (Math.round(m / 6) / 10).toFixed(1).replace('.', ',') + ' h';
  }
  function kills() { return list(KILLS); }
  function sec(ms) { return (Math.round(ms / 100) / 10).toFixed(1).replace('.', ',') + ' s'; }

  function line(r) {
    var d = new Date(r.at), p = function (n) { return (n < 10 ? '0' : '') + n; };
    if (r.kind === 'return') {
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) +
        ' return erstesBild=' + r.first + 'ms fluessigAb=' + r.smooth + 'ms ruckler=' + r.janks + ' schlimmster=' + r.worst + 'ms' +
        (r.busy != null ? ' lumenRechnet=' + r.busy + 'ms' : '') + (r.away != null ? ' weg=' + Math.round(r.away / 1000) + 's' : '') +
        (r.list && r.list.length ? ' [' + r.list.map(function (j) { return j[0] + '+' + j[1] + (j[2] ? ':' + j[2] : ''); }).join(' ') + ']' : '');
    }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) +
      ' ' + (r.kind === 'cold' ? (r.boot === true ? 'kaltstart' : r.boot === false ? (r.update ? 'lumen-update' : 'lumen-beendet') : 'lumen-start') : r.kind) +
      ' bedienbar=' + r.total + 'ms animation=' + r.anim + 'ms' +
      (r.frame != null ? ' erstesBild=' + r.frame + 'ms' : '') +
      (r.sys != null ? ' systemVorher=' + r.sys + 'ms' : '') +
      (r.detect != null ? ' erkanntNach<=' + r.detect + 'ms' : '');
  }

  function describeReturn() {
    var r = list(RKEY)[0];
    if (!r) return '';
    var t = 'Letzte Rückkehr aus einer App' + (r.away != null ? ' (nach ' + dur(r.away) + ' in der App)' : '') + ': erstes Bild nach ' + sec(r.first) + ', ';
    if (!r.janks) return t + 'ohne Ruckler.';
    t += 'flüssig nach ' + sec(r.smooth) + ', ' + r.janks + ' Ruckler';
    if (r.list && r.list.length) {
      t += ': ' + r.list.map(function (j) { return 'bei ' + sec(j[0]) + ' ' + j[1] + ' ms' + (j[2] ? ' (' + j[2] + ')' : ''); }).join(', ');
    }
    return t + '.';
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
      var parts = '(' + (r.frame != null ? 'erstes Bild ' + sec(r.frame) + (r.anim ? ', ' : '') : '') + (r.anim ? 'Animation ' + sec(r.anim) : '') + ')';
      if (parts === '()') parts = '';
      var lum = r.preload ? 'Lumen war vorgeladen und erschien beim ersten Zeigen sofort'
        : 'Lumen bedienbar nach ' + sec(r.total) + (parts ? ' ' + parts : '');
      if (r.boot === true) return 'Letzter Kaltstart des Fernsehers: ' + (r.sys != null ? 'webOS brauchte ' + sec(r.sys) + ', dann ' : '') + lum + '.';
      if (r.boot === false && r.update) return 'Letzter Neustart von Lumen (nach dem Update auf ' + L.VERSION + '): ' + lum + '.';
      if (r.boot === false) {
        var k = kills();
        return 'Letzter Neustart von Lumen: webOS hatte Lumen im Hintergrund beendet (seit dem letzten Kaltstart ' +
          k.length + '×, zuletzt vor ' + dur(Date.now() - (k[0] || Date.now())) + '). ' + lum + '.';
      }
      return 'Letzter Start von Lumen: ' + lum + '.';
    }
    return 'Letzter Start: bedienbar nach ' + sec(r.total) + '.';
  }

  L.timing = {
    mark: mark,
    // System lief schon so lange, bevor Lumens Seite zu laden begann
    uptime: function (s) { if (rec && rec.kind === 'cold') rec.sys = Math.max(0, Math.round(s * 1000 - now())); },
    // Ergebnis der boot_id-Prüfung: frisch gestartet (true) oder nur Lumen neu (false).
    // Kommt sie erst nach „bedienbar“ (Animation aus), wird der gespeicherte Eintrag ergänzt.
    coldInfo: function (fresh, uptimeSec) {
      var sysMs = isNaN(uptimeSec) ? null : Math.max(0, Math.round(uptimeSec * 1000 - now()));
      // Beenden durch webOS zählen (seit dem letzten Kaltstart)
      try {
        if (fresh) localStorage.setItem(KILLS, '[]');
        else if (!afterUpdate) push(KILLS, Date.now());
      } catch (e) { /* ignorieren */ }
      if (rec && rec.kind === 'cold') { rec.boot = fresh; rec.update = afterUpdate; if (fresh && sysMs != null) rec.sys = sysMs; return; }
      var a = list(KEY);
      if (!a[0] || a[0].page !== PAGE || a[0].kind !== 'cold') return;
      a[0].boot = fresh;
      a[0].update = afterUpdate;
      if (fresh && sysMs != null) a[0].sys = sysMs;
      try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) { /* ignorieren */ }
    },
    note: note,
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
