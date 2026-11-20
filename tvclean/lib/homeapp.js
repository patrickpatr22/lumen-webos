/*
 * tvclean – Lumen als Startseite von webOS (Home-App-Modus)
 *
 *   node homeapp.js status  <appId> <sicherung>   → eine Zeile  key=wert ...
 *   node homeapp.js on      <appId> <sicherung>   → setConfigs-JSON mit den neuen Werten
 *   node homeapp.js off     <appId> <sicherung>   → setConfigs-JSON, das den alten Zustand herstellt
 *   node homeapp.js cleanup <appId> <sicherung>   → setConfigs-JSON, das den Fehleintrag aus
 *                                                  Update 10 entfernt (Exit 1: nichts zu tun)
 *
 * webOS behandelt seine eigene Startseite (com.webos.app.home) besonders:
 *   - com.webos.memorymanager.KeepOnLaunchEx: Apps, die beim Öffnen anderer Apps nicht beendet
 *     werden; com.webos.memorymanager.HomeGroup: die Gruppe der Startseite
 *   - com.webos.service.preloadmanager.supportAppList: Apps, die beim Hochfahren vorgeladen werden
 * Hier tritt Lumen an diese Stelle (Idee: Homebrew-Projekt AltHome, github.com/kitsuned/AltHome).
 *
 * Wie configd speichert (Quelltext: github.com/webosose/configd, Manager.cpp / JsonDB.cpp):
 *   - /var/preferences/configd_db.json         – die Werte aus den Systemschichten. setConfigs
 *                                                ändert diese Datei NICHT.
 *   - /var/preferences/configd_factory_db.json – was per setConfigs gesetzt wurde
 *   - gültig ist beides zusammen (Schlüssel für Schlüssel, die zweite Datei gewinnt)
 *   - setConfigs teilt jeden Namen am LETZTEN Punkt in Kategorie und Schlüssel. Wer also wie
 *     AltHome „com.webos.memorymanager“ mit einem ganzen Objekt setzt, schreibt in Wahrheit den
 *     Schlüssel „memorymanager“ der Kategorie „com.webos“ – die Speicherverwaltung sieht davon nichts.
 *     Deshalb setzen wir jeden Schlüssel einzeln mit vollem Namen; null löscht einen Eintrag wieder.
 *
 * Wenn verfügbar, liest status zusätzlich die Antwort von getConfigs (Datei in TVC_HA_LIVE) – das
 * ist genau das, was die Dienste von configd bekommen.
 */
'use strict';
var fs = require('fs');

var HOME = 'com.webos.app.home';
var MM = 'com.webos.memorymanager', PM = 'com.webos.service.preloadmanager';
var K_KEEP = MM + '.KeepOnLaunchEx', K_GROUP = MM + '.HomeGroup', K_LIST = PM + '.supportAppList';
var JUNK = MM;                         // von Update 10 geschrieben: Kategorie com.webos, Schlüssel memorymanager
var DB = process.env.TVC_CONFIGD_DB || '/var/preferences/configd_db.json';
var FACTORY = process.env.TVC_CONFIGD_FACTORY || DB.replace(/configd_db\.json$/, 'configd_factory_db.json');
var LIVE = process.env.TVC_HA_LIVE || '';
var mode = process.argv[2], app = process.argv[3], file = process.argv[4];

function fail(code, msg) { process.stderr.write(msg + '\n'); process.exit(code); }
function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function readJson(path) { try { return JSON.parse(fs.readFileSync(path, 'utf8')); } catch (e) { return null; } }
function split(full) { var i = full.lastIndexOf('.'); return [full.slice(0, i), full.slice(i + 1)]; }
function get(db, full) { var s = split(full); return db && db[s[0]] && Object.prototype.hasOwnProperty.call(db[s[0]], s[1]) ? db[s[0]][s[1]] : undefined; }

if (!app || !/^[A-Za-z0-9._-]+$/.test(app)) fail(2, 'ungültige App-ID');

var main = readJson(DB);
if (!main) fail(3, 'configd_db.json nicht lesbar: ' + DB);
var factory = readJson(FACTORY) || {};

// gültige Werte = Systemschicht, überschrieben von setConfigs
function merged(full) { var f = get(factory, full); return f !== undefined ? f : get(main, full); }

// Antwort von getConfigs, falls vorhanden und brauchbar
var live = null;
if (LIVE) {
  var raw = readJson(LIVE);
  if (raw && raw.configs && Array.isArray(raw.configs[K_KEEP])) live = raw.configs;
}
function current(full) { return live && live[full] !== undefined ? live[full] : merged(full); }

var keep = current(K_KEEP), group = current(K_GROUP), list = current(K_LIST);
if (!Array.isArray(keep)) keep = null;
if (!Array.isArray(list)) list = null;
var junk = get(factory, JUNK) !== undefined;

function has(arr, id) { return !!arr && arr.indexOf(id) >= 0; }
function entry(id) { return list ? list.filter(function (a) { return a && a.id === id; })[0] : null; }

if (mode === 'status') {
  var st = !keep ? 'unsupported' : has(keep, app) && !has(keep, HOME) ? 'on' : has(keep, app) ? 'partial' : 'off';
  var pa = entry(app), ph = entry(HOME);
  console.log([
    'state=' + st,
    'keep=' + (keep ? (has(keep, app) ? 'lumen' : has(keep, HOME) ? 'lg' : 'none') : 'missing'),
    'group=' + (Array.isArray(group) ? (group.join(',') || '-') : 'missing'),
    'preload=' + (pa ? 'lumen:' + (pa.preloadMode || '?') : ph ? 'lg:' + (ph.preloadMode || '?') : list ? 'none' : 'missing'),
    'backup=' + (file && fs.existsSync(file) ? 'yes' : 'no'),
    'src=' + (live ? 'live' : 'files'),
    'junk=' + (junk ? 'yes' : 'no')
  ].join(' '));
  process.exit(0);
}

if (mode === 'cleanup') {
  if (!junk) process.exit(1);
  var c = {}; c[JUNK] = null;
  console.log(JSON.stringify({ configs: c }));
  process.exit(0);
}

if (mode === 'on') {
  if (!keep) fail(3, K_KEEP + ' nicht gefunden – dieses webOS kennt den Weg nicht');
  // Sicherung nur beim ersten Mal (sonst würde ein zweites „an“ die schon geänderten Werte sichern)
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify({
      KeepOnLaunchEx: keep, HomeGroup: group === undefined ? null : group, supportAppList: list
    }));
  }
  var configs = {};
  var nkeep = keep.map(function (id) { return id === HOME ? app : id; })
    .filter(function (id, i, a) { return a.indexOf(id) === i; });
  if (nkeep.indexOf(app) < 0) nkeep.push(app);
  configs[K_KEEP] = nkeep;
  if (Array.isArray(group)) configs[K_GROUP] = [app];
  if (list && (entry(HOME) || entry(app))) {
    configs[K_LIST] = list
      .filter(function (a) { return !(a && a.id === app && entry(HOME)); })
      .map(function (a) {
        if (!a || a.id !== HOME) return a;
        var b = clone(a);
        b.id = app;
        b.preloadMode = 'partial';           // wie AltHome: nur vorbereiten, nicht ganz starten
        return b;
      });
  }
  console.log(JSON.stringify({ configs: configs }));
  process.exit(0);
}

if (mode === 'off') {
  var bak = readJson(file);
  if (!bak) fail(4, 'keine Sicherung vorhanden');
  // Wo die Sicherung dem Wert der Systemschicht entspricht, den eigenen Eintrag löschen (null) –
  // dann gilt wieder genau das, was LG vorgesehen hat. Sonst den gesicherten Wert zurückschreiben.
  var out = {};
  [[K_KEEP, bak.KeepOnLaunchEx], [K_GROUP, bak.HomeGroup], [K_LIST, bak.supportAppList]].forEach(function (p) {
    var k = p[0], v = p[1] === undefined ? null : p[1], sys = get(main, k);
    if (v === null || same(v, sys)) { if (get(factory, k) !== undefined) out[k] = null; }
    else out[k] = v;
  });
  if (!Object.keys(out).length) { out[K_KEEP] = null; }   // setConfigs braucht mindestens einen Eintrag
  console.log(JSON.stringify({ configs: out }));
  process.exit(0);
}

fail(2, 'Aufruf: node homeapp.js status|on|off|cleanup <appId> <datei>');
