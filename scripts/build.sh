#!/bin/sh
# Baut alle Pakete nach dist/:
#   lumen.ipk, lumen-leiste.ipk   (ares-package aus @webos-tools/cli; vorher gebündelt mit
#                                  scripts/bundle.js – mit terser verkleinert, falls installiert)
#   tvclean-update<N>.zip         (tvclean ohne deine tvclean.conf, mit Vorlage)
#   Lumen-Installer.exe           (Mono, siehe installer/build.sh)
#   ANLEITUNG.txt                 (Anleitung für Windows-Editor: UTF-8 mit BOM, CRLF)
#   Lumen-Komplett.zip            (alles zusammen + ANLEITUNG.txt für einen neuen Fernseher)
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"
TVCLEAN_N="${TVCLEAN_N:-12}"
rm -rf "$DIST"; mkdir -p "$DIST"
TMP=$(mktemp -d)

command -v ares-package >/dev/null || { echo "ares-package fehlt: npm install -g @webos-tools/cli"; exit 1; }
# Bündeln: eine CSS- und eine JS-Datei pro App (schneller Start auf dem Fernseher).
# terser (npm install -g terser) verkleinert zusätzlich; ohne ihn wird nur zusammengefügt.
if [ -z "${TERSER_PATH:-}" ] && command -v npm >/dev/null; then
    G=$(npm root -g 2>/dev/null); [ -d "$G/terser" ] && export TERSER_PATH="$G/terser"
fi
node "$ROOT/scripts/bundle.js" "$ROOT/lumen" "$TMP/app/lumen"
node "$ROOT/scripts/bundle.js" "$ROOT/leiste" "$TMP/app/leiste"
rm -f "$TMP/app/lumen/README.md" "$TMP/app/leiste/README.md"
ares-package "$TMP/app/lumen" -o "$TMP" >/dev/null
ares-package "$TMP/app/leiste" -o "$TMP" >/dev/null
cp "$TMP"/de.lumenhome.launcher_*_all.ipk "$DIST/lumen.ipk"
cp "$TMP"/de.lumenhome.leiste_*_all.ipk "$DIST/lumen-leiste.ipk"

# tvclean: tvclean.conf wird zur Vorlage, damit ein Update deine Einstellungen nicht überschreibt
mkdir -p "$TMP/tv"
cp -r "$ROOT/tvclean" "$TMP/tv/"
rm -rf "$TMP/tv/tvclean/state"
mv "$TMP/tv/tvclean/tvclean.conf" "$TMP/tv/tvclean/tvclean.conf.beispiel"
(cd "$TMP/tv" && zip -qr "$DIST/tvclean-update$TVCLEAN_N.zip" tvclean)

sh "$ROOT/installer/build.sh" >/dev/null
cp "$ROOT/installer/Lumen-Installer.exe" "$DIST/"

mkdir -p "$TMP/k/Lumen"
cp "$DIST/lumen.ipk" "$DIST/lumen-leiste.ipk" "$DIST/tvclean-update$TVCLEAN_N.zip" "$DIST/Lumen-Installer.exe" "$TMP/k/Lumen/"
# Anleitung mit BOM und Windows-Zeilenenden, damit jeder Editor Umlaute und Zeilen richtig zeigt
{ printf '\357\273\277'; sed 's/$/\r/' "$ROOT/docs/ANLEITUNG.txt"; } > "$DIST/ANLEITUNG.txt"
cp "$DIST/ANLEITUNG.txt" "$TMP/k/Lumen/"
(cd "$TMP/k" && zip -qr "$DIST/Lumen-Komplett.zip" Lumen)

rm -rf "$TMP"
ls -la "$DIST"
