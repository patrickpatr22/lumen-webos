/*
 * Lumen – gemeinsame Dateien mit dem Web-Backend (und der Lumen Leiste).
 *
 * Ablage: dauerhaft unter /var/lib/webosbrew/lumen, gespiegelt in den App-Ordner (cache/…),
 * weil die App Bilder nur von dort sicher laden kann.
 *   logos/<appId>.png        eigenes Logo (Web-Backend) – erscheint weiß in der Leiste
 *   backgrounds/<datei>      eigene Hintergrundbilder (Web-Backend)
 *   tiles.json               pro App: {"logo": auto|icon}
 *   ui.json                  Hintergrund, im Web-Backend gewählt ({bg, stamp})
 */
(function (L) {
  'use strict';
  var S = L.S, q = function (s) { return Luna.shq(s); };

  function appCache() { return L.selfDir() + '/cache'; }
  function exec(cmd) { return Luna.available() ? Luna.exec(cmd) : Promise.resolve(''); }

  // Bestand lesen (und nach einem Lumen-Update aus dem dauerhaften Ordner zurückholen)
  function sync() {
    if (!Luna.available()) {
      if (window.LUMEN_DEMO_TILES) S.tiles = window.LUMEN_DEMO_TILES;
      if (window.LUMEN_DEMO_LOGOS) S.logos = window.LUMEN_DEMO_LOGOS;
      if (L.bg) L.bg.fromSync(window.LUMEN_DEMO_BGS || [], window.LUMEN_DEMO_UI || null);
      return Promise.resolve();
    }
    var A = appCache(), D = L.DATA_DIR;
    var cmd = [
      'mkdir -p ' + ['/backgrounds', '/logos'].map(function (x) { return q(A + x) + ' ' + q(D + x); }).join(' '),
      'cd ' + q(D),
      'for f in backgrounds/*.jpg backgrounds/*.png logos/*.png; do [ -f "$f" ] || continue; [ ' + q(A) + '/"$f" -nt "$f" ] || cp -f "$f" ' + q(A) + '/"$f"; done',
      'for f in backgrounds/*.jpg backgrounds/*.png logos/*.png; do [ -f "$f" ] && echo "$f $(stat -c %Y "$f" 2>/dev/null || date -r "$f" +%s 2>/dev/null)"; done',
      'echo @@tiles', 'cat tiles.json 2>/dev/null', 'echo', 'echo @@ui', 'cat ui.json 2>/dev/null', 'echo', 'echo end'
    ].join('; ');
    return Luna.exec(cmd).then(function (out) {
      out = String(out || '');
      var i = out.indexOf('@@tiles'), u = out.indexOf('@@ui');
      var list = i >= 0 ? out.slice(0, i) : out;
      S.logos = parseLogos(list);
      S.tiles = parseTiles(i >= 0 ? out.slice(i + 7, u > i ? u : undefined).replace(/\n?end\s*$/, '') : '');
      var ui = null;
      if (u >= 0) { try { ui = JSON.parse(out.slice(u + 4).replace(/\n?end\s*$/, '').trim() || 'null'); } catch (e) { ui = null; } }
      if (L.bg) L.bg.fromSync(parseBgs(list), ui);
    }).catch(function () {});
  }

  // "logos/<id>.png <Sekunden>" → { id: {src, t} }
  function parseLogos(out) {
    var map = {};
    String(out || '').split('\n').forEach(function (line) {
      var m = line.trim().match(/^logos\/(.+)\.png (\d+)$/);
      if (m) map[m[1]] = { src: 'cache/logos/' + encodeURIComponent(m[1]) + '.png?t=' + m[2], t: +m[2] * 1000 };
    });
    return map;
  }

  // "backgrounds/<datei> <Sekunden>" → [{file, name, src, t}], neueste zuerst
  function parseBgs(out) {
    var list = [];
    String(out || '').split('\n').forEach(function (line) {
      var m = line.trim().match(/^backgrounds\/([A-Za-z0-9._ -]+\.(jpg|png)) (\d+)$/);
      if (m) list.push({ file: m[1], name: m[1].replace(/\.(jpg|png)$/, ''), t: +m[3] * 1000,
        src: 'cache/backgrounds/' + encodeURIComponent(m[1]) + '?t=' + m[3] });
    });
    return list.sort(function (a, b) { return b.t - a.t; });
  }

  function parseTiles(txt) {
    try {
      var j = JSON.parse(String(txt || '').trim() || '{}');
      return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
    } catch (e) { return {}; }
  }

  // Einstellung pro App ändern (gleiche Datei wie das Web-Backend)
  function setTile(id, patch) {
    var t = Object.assign({}, S.tiles[id] || {}, patch);
    Object.keys(t).forEach(function (k) { if (t[k] === '' || t[k] == null) delete t[k]; });
    if (Object.keys(t).length) S.tiles[id] = t; else delete S.tiles[id];
    var D = L.DATA_DIR;
    return exec('mkdir -p ' + q(D) + '; printf %s ' + q(JSON.stringify(S.tiles)) + ' > ' + q(D + '/tiles.json.tmp') +
      ' && mv -f ' + q(D + '/tiles.json.tmp') + ' ' + q(D + '/tiles.json') + '; echo ok');
  }

  // Bis 1.13 nahm go-home beim Verlassen einer App ein Bildschirmfoto für die Vorschaukarte auf
  // (Schalter autoshot.on). Die Karte gibt es nicht mehr: Schalter und Kopien im App-Ordner weg.
  function cleanup() {
    var A = appCache();
    return exec('rm -f ' + q(L.DATA_DIR + '/autoshot.on') + '; rm -rf ' + q(A + '/shots') + ' ' + q(A + '/previews') + '; echo ok')
      .catch(function () {});
  }

  L.preview = { sync: sync, setTile: setTile, cleanup: cleanup, parseLogos: parseLogos };
})(window.Lumen);
