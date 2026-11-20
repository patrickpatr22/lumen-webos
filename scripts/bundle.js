#!/usr/bin/env node
/*
 * Bündelt eine Web-App für den Fernseher:   node scripts/bundle.js <quelle> <ziel>
 *
 * Kopiert den Ordner und fasst alle Stylesheets bzw. Skripte, die index.html einbindet, zu je
 * einer Datei zusammen (css/app.css, js/app.js). Der Fernseher muss beim Start dann nur zwei
 * statt zwanzig Dateien laden. Ist terser installiert (npm i terser), wird das Skript zusätzlich
 * verkleinert (ES5, ohne Kommentare) – das spart Zeit beim Einlesen. Ohne terser: nur zusammengefügt.
 * Die Schrift wird früh vorgeladen (rel=preload), damit der Text nicht auf sie warten muss.
 */
'use strict';
var fs = require('fs'), path = require('path');
var src = process.argv[2], dst = process.argv[3];
if (!src || !dst) { console.error('Aufruf: node scripts/bundle.js <quelle> <ziel>'); process.exit(2); }

// cache/ entsteht erst auf dem Fernseher (bzw. in den Tests) und gehört nicht ins Paket
var SKIP = ['cache', '.DS_Store', 'Thumbs.db'];
function copyDir(a, b) {
  fs.mkdirSync(b, { recursive: true });
  fs.readdirSync(a, { withFileTypes: true }).forEach(function (e) {
    if (SKIP.indexOf(e.name) >= 0) return;
    var pa = path.join(a, e.name), pb = path.join(b, e.name);
    if (e.isDirectory()) copyDir(pa, pb);
    else if (e.isFile()) fs.copyFileSync(pa, pb);
  });
}

function loadTerser() {
  var tries = [process.env.TERSER_PATH, 'terser'];
  for (var i = 0; i < tries.length; i++) {
    if (!tries[i]) continue;
    try { return require(tries[i]); } catch (e) { /* weiter */ }
  }
  return null;
}

// Kommentare raus und Leerraum zusammenziehen (ohne Umbauten an den Regeln)
function slimCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .replace(/^[ \t]+/gm, '');
}

async function main() {
  fs.rmSync(dst, { recursive: true, force: true });
  copyDir(src, dst);
  var htmlPath = path.join(dst, 'index.html');
  var html = fs.readFileSync(htmlPath, 'utf8');

  var cssFiles = [], jsFiles = [];
  html.replace(/<link rel="stylesheet" href="([^"]+)">/g, function (m, f) { cssFiles.push(f); return m; });
  html.replace(/<script src="([^"]+)"><\/script>/g, function (m, f) { jsFiles.push(f); return m; });
  if (!cssFiles.length || !jsFiles.length) throw new Error('keine Stylesheets/Skripte in ' + htmlPath);

  // Stylesheets: Pfade (url(...)) beziehen sich auf den Ordner der Datei → auf css/ umrechnen
  var css = cssFiles.map(function (f) {
    var text = fs.readFileSync(path.join(src, f), 'utf8');
    var dir = path.posix.dirname(f);
    text = text.replace(/url\((['"]?)(?!data:|https?:|\/)([^'")]+)\1\)/g, function (m, q, u) {
      var abs = path.posix.normalize(path.posix.join(dir, u));
      return 'url(' + q + path.posix.relative('css', abs) + q + ')';
    });
    return '/* ' + f + ' */\n' + text;
  }).join('\n');
  css = slimCss(css);

  var js = jsFiles.map(function (f) { return ';' + fs.readFileSync(path.join(src, f), 'utf8'); }).join('\n');
  var terser = loadTerser(), minified = false;
  if (terser) {
    var out = await terser.minify(js, { ecma: 5, compress: { ecma: 5, passes: 1 }, mangle: true, format: { ecma: 5, comments: false } });
    if (!out.code) throw new Error('terser lieferte nichts');
    js = out.code;
    minified = true;
  }

  // alte Einzeldateien entfernen, neue schreiben
  cssFiles.concat(jsFiles).forEach(function (f) { fs.rmSync(path.join(dst, f), { force: true }); });
  fs.mkdirSync(path.join(dst, 'css'), { recursive: true });
  fs.mkdirSync(path.join(dst, 'js'), { recursive: true });
  fs.writeFileSync(path.join(dst, 'css/app.css'), css);
  fs.writeFileSync(path.join(dst, 'js/app.js'), js);
  ['css', 'js'].forEach(function (d) {
    var p = path.join(dst, d);
    if (fs.existsSync(p) && !fs.readdirSync(p).length) fs.rmdirSync(p);
  });

  var firstLink = true, firstScript = true;
  html = html.replace(/[ \t]*<link rel="stylesheet" href="[^"]+">\n?/g, function () {
    if (!firstLink) return '';
    firstLink = false;
    return '  <link rel="stylesheet" href="css/app.css">\n';
  });
  html = html.replace(/[ \t]*<script src="[^"]+"><\/script>\n?/g, function () {
    if (!firstScript) return '';
    firstScript = false;
    return '  <script src="js/app.js"></script>\n';
  });
  fs.writeFileSync(htmlPath, html);
  console.log(path.basename(src) + ': ' + cssFiles.length + ' Stylesheets → css/app.css (' + Math.round(css.length / 1024) + ' KB), ' +
    jsFiles.length + ' Skripte → js/app.js (' + Math.round(js.length / 1024) + ' KB' + (minified ? ', verkleinert' : ', nicht verkleinert – terser fehlt') + ')');
}

main().catch(function (e) { console.error('bundle: ' + e.message); process.exit(1); });
