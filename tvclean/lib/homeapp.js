/*
 * tvclean – Lumen als Startseite von webOS (Home-App-Modus)
 *
 *   node homeapp.js status <appId> <statusdatei>
 *   node homeapp.js on     <appId> <sicherung>     → gibt die neuen Werte als setConfigs-JSON aus
 *   node homeapp.js off    <appId> <sicherung>     → gibt die alten Werte als setConfigs-JSON aus
 *
 * webOS behandelt seine eigene Startseite (com.webos.app.home) besonders:
 *   - com.webos.memorymanager → KeepOnLaunchEx: Apps, die beim Öffnen anderer Apps nicht beendet
 *     werden; HomeGroup: die Gruppe der Startseite
 *   - com.webos.service.preloadmanager → supportAppList: Apps, die beim Hochfahren vorgeladen werden
 * Hier tritt Lumen an diese Stelle. Gelesen wird die zusammengeführte Konfiguration aus
 * /var/preferences/configd_db.json, geschrieben über luna://com.webos.service.config/setConfigs.
 * Vorbild für die Schlüssel: das Homebrew-Projekt AltHome (github.com/kitsuned/AltHome).
 *
 * Ausgabe für status: eine Zeile  key=wert ...  (für tvclean.sh und Lumen)
 */
'use strict';
var fs = require('fs');

var HOME = 'com.webos.app.home';
var DB = process.env.TVC_CONFIGD_DB || '/var/preferences/configd_db.json';
var mode = process.argv[2], app = process.argv[3], file = process.argv[4];

function fail(code, msg) { process.stderr.write(msg + '\n'); process.exit(code); }
function clone(x) { return JSON.parse(JSON.stringify(x)); }

if (!app || !/^[A-Za-z0-9._-]+$/.test(app)) fail(2, 'ungültige App-ID');

var db;
try { db = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (e) { fail(3, 'configd_db.json nicht lesbar: ' + e.message); }

var mm = db['com.webos.memorymanager'];
var pre = db['com.webos.service.preloadmanager'];
var list = pre && Array.isArray(pre.supportAppList) ? pre.supportAppList : null;
var keep = mm && Array.isArray(mm.KeepOnLaunchEx) ? mm.KeepOnLaunchEx : null;

function has(arr, id) { return !!arr && arr.indexOf(id) >= 0; }
function entry(id) { return list ? list.filter(function (a) { return a && a.id === id; })[0] : null; }

if (mode === 'status') {
  var st = !keep ? 'unsupported' : has(keep, app) && !has(keep, HOME) ? 'on' : has(keep, app) ? 'partial' : 'off';
  var pa = entry(app), ph = entry(HOME);
  console.log([
    'state=' + st,
    'keep=' + (keep ? (has(keep, app) ? 'lumen' : has(keep, HOME) ? 'lg' : 'none') : 'missing'),
    'group=' + (mm && Array.isArray(mm.HomeGroup) ? (mm.HomeGroup.join(',') || '-') : 'missing'),
    'preload=' + (pa ? 'lumen:' + (pa.preloadMode || '?') : ph ? 'lg:' + (ph.preloadMode || '?') : list ? 'none' : 'missing'),
    'backup=' + (file && fs.existsSync(file) ? 'yes' : 'no')
  ].join(' '));
  process.exit(0);
}

if (mode === 'on') {
  if (!keep) fail(3, 'com.webos.memorymanager.KeepOnLaunchEx nicht gefunden – dieses webOS kennt den Weg nicht');
  // Sicherung nur beim ersten Mal (sonst würde ein zweites „an“ die schon geänderten Werte sichern)
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify({
      KeepOnLaunchEx: keep, HomeGroup: mm.HomeGroup === undefined ? null : mm.HomeGroup, supportAppList: list
    }));
  }
  var nmm = clone(mm);
  nmm.KeepOnLaunchEx = keep.map(function (id) { return id === HOME ? app : id; })
    .filter(function (id, i, a) { return a.indexOf(id) === i; });
  if (nmm.KeepOnLaunchEx.indexOf(app) < 0) nmm.KeepOnLaunchEx.push(app);
  if (Array.isArray(nmm.HomeGroup)) nmm.HomeGroup = [app];
  var configs = { 'com.webos.memorymanager': nmm };
  if (list && (entry(HOME) || entry(app))) {
    configs['com.webos.service.preloadmanager.supportAppList'] = list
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
  var bak;
  try { bak = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { fail(4, 'keine Sicherung vorhanden'); }
  var omm = clone(mm || {});
  if (Array.isArray(bak.KeepOnLaunchEx)) omm.KeepOnLaunchEx = bak.KeepOnLaunchEx;
  if (Array.isArray(bak.HomeGroup)) omm.HomeGroup = bak.HomeGroup;
  var out = { 'com.webos.memorymanager': omm };
  if (Array.isArray(bak.supportAppList)) out['com.webos.service.preloadmanager.supportAppList'] = bak.supportAppList;
  console.log(JSON.stringify({ configs: out }));
  process.exit(0);
}

fail(2, 'Aufruf: node homeapp.js status|on|off <appId> <datei>');
