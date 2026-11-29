# Lumen – Launcher für gerootete LG-webOS-Fernseher

Eigener Startbildschirm für gerootete LG-Fernseher mit Homebrew Channel. Er arbeitet mit dem Paket **tvclean** zusammen, das die Home- und Source-Taste auf Lumen umlegt.

- **Galerie**: dein Bild bildschirmfüllend, Uhr oben links, schlankes Menü oben rechts (Eingänge | Hintergrund, Alle Apps, Einstellungen, Anpassen), unten eine matte, leicht durchsichtige Leiste mit weißen Logos (oder senkrecht links), Raster „Alle Apps“. Eine helle Fläche gleitet von Auswahl zu Auswahl, der Name steht darüber.
- Einstellungen, App-Menü und Dialoge im selben Glas: dein Hintergrundbild weichgezeichnet hinter der Fläche, feine Lichtkante, Auswahl hell und durchscheinend.
- Weiße Logos automatisch aus dem App-Symbol – pixelgenau in der Größe gezeichnet, in der sie erscheinen – oder eigene aus dem Web-Backend; pro App auch das farbige Symbol.
- Sparsam: kein WebGL, kein backdrop-filter, keine Dauer-Animationen. Bewegt werden nur `transform` und `opacity`; nichts mit Schrift wird skaliert oder auf halbe Pixel geschoben (bleibt auf dem 4K-Bild scharf).
- Start-Animation mit dem Lumen-Logo nach dem Einschalten: Blitz (ca. 0,8 s), kurz (ca. 1,4 s, Standard) oder lang (ca. 4,5 s). Die Startseite steht mit dem Stand vom letzten Mal sofort bereit, die App-Liste wird danach abgeglichen.
- Home-Taste aus einer App: Lumen ist sofort wieder da, genau wie du es verlassen hast.
- Eingänge (HDMI 1–4) mit eigenen Namen und Symbolen.
- WLED-LEDs leuchten in Zonen in der Farbe der gewählten App.
- Optional: Source zeigt über einer laufenden App bzw. einem HDMI-Eingang die **Lumen Leiste** (eigene kleine App, sieht aus wie die Leiste von Lumen), die Einstellungen-Taste ihre Schnelleinstellungen.
- Optionales Web-Backend: eigene Hintergrundbilder und Logos vom PC oder Handy aus hochladen.
- Bildschirmschoner mit wandernder Uhr auf Schwarz, um das OLED-Panel vor Einbrennen zu schützen.
- Keine Werbung, keine Konten. Lumen spricht nur mit dem Fernseher selbst und, falls eingerichtet, mit dem WLED-Controller im eigenen Netz.

Seit 1.14 gibt es nur noch diese Darstellung; die klassische Startseite (Reihen, Vorschaukarte, Begrüßung) ist entfernt.

## Bedienung

| Taste | Funktion |
|---|---|
| Pfeiltasten | bewegen (Leiste ↔ Menü oben; runter in der Leiste: Alle Apps) |
| OK | App öffnen bzw. Eingang umschalten |
| OK gedrückt halten | App: verschieben, Logo (weiß/farbig), ausblenden, deinstallieren · Eingang: umbenennen |
| Zurück | Menü schließen bzw. zur ersten App springen |
| Home (mit tvclean) | aus einer App: Startseite, wie du sie verlassen hast · in Lumen: erste App |
| Source (mit tvclean) | Startseite, erster Eingang (umstellbar auf „Apps“ oder „Leiste über dem Bild“) |
| Magic Remote | zeigen und klicken; Auswahl und Logo lehnen sich zum Zeiger, Mausrad blättert |
| beliebige Taste während der Start-Animation | überspringen |

## Einstellungen („Anpassen“)

Links stehen die Kategorien, rechts die Optionen. Bei Auswahlfeldern öffnet OK eine Liste mit Häkchen. Mit Hoch/Runter wählst du, OK übernimmt, Zurück bricht ab.

| Kategorie | Inhalt |
|---|---|
| Allgemein | Home-Taste (letzte Auswahl oder erste App), Source-Taste (Lumen · Eingänge, Lumen · Apps, Leiste über dem Bild), Bildschirmschoner, Lumen als Startseite von webOS, Version, IP des Fernsehers, Lumen neu laden |
| Darstellung | Leiste unten/links, Apps in der Leiste 4–8, Glas dunkel/hell, Logos weiß/farbig, Hintergrund (3 eingebaute Bilder, 6 Lumen-Designs, eigene Bilder; Adresse zum Hochladen) |
| Animationen | Hauptschalter, Start-Animation (wann und wie lang, mit gemessener Startzeit), Rückkehr mit Home (sofort oder sanft), Magic-Remote-Effekt, Messwerte, Ausprobieren |
| Apps | ausgeblendete Apps zurückholen, Reihenfolge zurücksetzen, App-Liste neu laden |
| Eingänge | welche HDMI-Eingänge erscheinen |
| Licht (WLED) | Lichtsync, Adresse, Aufteilung, Effekt (Standard: Spot atmet + funkelt), Tempo, Restliche Zonen, Zonen einrichten, Beim Verlassen, Verbindung testen |
| Web-Backend | Ein/Aus, Adresse für den Browser, Status |

## Source-Taste: Leiste über dem Bild

Lumen ist eine normale App: Öffnet sie sich, tritt die laufende App bzw. der HDMI-Eingang in den Hintergrund. Ein echtes Overlay geht nur mit einem anderen Fenstertyp. Dafür gibt es die kleine Zusatz-App **Lumen Leiste** (`de.lumenhome.leiste`, eigenes Paket `lumen-leiste.ipk`). Sie nutzt den Fenstertyp `overlay` (`defaultWindowType` in `appinfo.json`), den webOS über die laufende App legt.

- Einschalten: **Anpassen → Allgemein → Source-Taste → Leiste über dem Bild**. Lumen legt dann `leiste.on` im gemeinsamen Ordner an.
- `go-inputs` (tvclean) öffnet die Leiste nur, wenn gerade eine App oder ein HDMI-Eingang läuft und die Leiste installiert ist. Sonst öffnet sich wie gewohnt Lumen.
- Die Leiste sieht aus wie Lumens Leiste. Lumen teilt dafür Glas, Logo-Wahl und Hintergrundbild (`look.json`), die Namen der Eingänge (`inputs.json`) und die App-Liste (`apps.json`).
- Die Einstellungen-Taste öffnet links die Schnelleinstellungen der Leiste (`go-settings`). Details im README der Leiste.

## Licht (WLED)

Lumen teilt den LED-Streifen in fünf Zonen: unten links, links, oben, rechts, unten rechts. Mit „Fein“ werden daraus 12 Abschnitte. Die kräftige Zone leuchtet in der Farbe der gewählten App (aus ihrem Symbol gelesen). „Restliche Zonen“ legt fest, wie stark die übrigen Bereiche gedimmt werden.

Einrichten unter **Licht → Zonen einrichten**:

1. **Anfang** und **Richtung** des Streifens einstellen, von vorne gesehen.
2. **Automatisch aufteilen** verteilt die LED-Anzahl des Controllers nach Bildschirmmaßen. Einzelne Zonen lassen sich danach korrigieren.
3. **Zonen testen** färbt jede Zone 8 s lang: unten links rot, links orange, oben grün, rechts blau, unten rechts lila.

Effekte:

- **Spot atmet + funkelt** (Standard): Die kräftige Zone funkelt (WLED „Sparkle“: einzelne LEDs blitzen heller über der App-Farbe). Lumen lässt ihre Helligkeit zusätzlich langsam zwischen 100 % und etwa 60 % gleiten (Atem über `tt`). Die übrigen Zonen bleiben ruhig.
- Statisch, Alles atmet (WLED „Breathe“), Alles funkelt („Twinkle“), Atmen + Funkeln (die kräftige Zone atmet, die anderen funkeln).
- Das Tempo gilt für Funkeln und Atem. Lumen legt dafür Segmente über die JSON-API an (`/json/state`). Vor der ersten Änderung sichert es den bisherigen Zustand. Beim Verlassen stellt es ihn wieder her oder schaltet je nach Einstellung aus bzw. hält die Farbe. Antwortet der Controller dem Browser nicht direkt, sendet Lumen über den Homebrew Channel (`curl`/`wget`).

## Web-Backend

Ist es unter **Web-Backend** eingeschaltet, startet Lumen einen kleinen Node-Server auf Port 8484 (`backend/server.js`). Die Einstellungen zeigen die Adresse, z. B. `http://192.168.178.45:8484`.

- Startseite im Browser: Status, **Hintergrund** (eingebaute Bilder, Designs, eigene Bilder hochladen, wählen, löschen) und alle Apps. Pro App: **Logo** (weiß automatisch oder farbiges Symbol) und eigenes Logo hochladen oder entfernen (PNG, am besten mit durchsichtigem Grund; wird im Browser zugeschnitten).
- Lumen fragt alle 4 s den Änderungszähler ab und übernimmt Änderungen von selbst.
- API: `GET /api/status`, `GET /api/rev`, `GET /api/tiles`, `PUT /api/tiles/<app-id>` (`{"logo":"auto"|"icon"}`), `PUT|DELETE /api/logo/<app-id>`, `PUT|DELETE /api/background/<datei>`, `PUT /api/ui` (`{"bg":…}`), `GET /media/logos|backgrounds|walls/…`, `GET /icon/<datei>`.
- Keine Anmeldung. Es ist nur für das eigene Heimnetz gedacht, deshalb ist es ab Werk aus.

## Startparameter

| Parameter | Wirkung |
|---|---|
| `{"focus":"apps"}` | Home-Taste: aus einer App zurück → Auswahl bleibt; in Lumen → erste App |
| `{"focus":"inputs","key":"source"}` | ersten Eingang auswählen (Source-Taste, umstellbar) |

Beispiel:

    luna-send -n 1 luna://com.webos.applicationManager/launch '{"id":"de.lumenhome.launcher","params":{"focus":"inputs"}}'

Ist Lumen schon sichtbar, springt nur die Auswahl. Kommt Lumen aus dem Hintergrund, bleibt alles stehen, wie es war: webOS zeigt beim Wechsel zuerst das letzte Bild von Lumen, deshalb blendet Lumen beim Verlassen nichts aus. Kommt der Fernseher aus dem Standby oder wurde er neu gestartet, läuft die Start-Animation. Den Neustart erkennt Lumen an `/proc/sys/kernel/random/boot_id`, den Standby an einem Sprung der monotonen Uhr.

## Aufbau des Codes

| Datei | Aufgabe |
|---|---|
| `js/luna.js` | Zugriff auf den webOS-Bus und den Homebrew-Channel-Dienst |
| `js/core.js` | Einstellungen (mit Übernahme alter Stände), Zustand, Farben, Symbole, Logo |
| `js/data.js` | App-Liste, Symbole, Eingänge, Zwischenspeicher |
| `js/bg.js` | Hintergrund: eingebaute Bilder, Designs, eigene Bilder |
| `js/preview.js` | gemeinsame Dateien mit dem Web-Backend: eigene Logos, Hintergründe, `tiles.json`, `ui.json` |
| `js/logos.js` | weiße Logos: aus dem App-Symbol (Plattenfarbe heraus, Otsu-Schwelle, Kantenglättung bleibt) oder eigenes Logo; Zeichnen in Zielgröße über ein Abstandsfeld. Dieselbe Datei nutzt die Lumen Leiste |
| `js/galerie.js` | Startseite: Leiste, Menü, Alle Apps, Milchglas (auch für Einstellungen und Dialoge), Navigation, Verschieben, Starten |
| `img/walls/*.jpg` | eingebaute Hintergründe (erzeugt mit `scripts/walls.py`) |
| `js/anim.js` | Start-Animation, sanfter Aufbau, Neustart-/Standby-Erkennung |
| `js/system.js` | Apps deinstallieren, Lumen als Startseite von webOS (über tvclean) |
| `js/timing.js` | Start- und Rückkehrzeiten messen, nächster webOS-Neustart (Anzeige in den Einstellungen, `start.log`) |
| `js/wled.js` | Zonen, Effekte, Sichern und Wiederherstellen |
| `js/settings.js` | Einstellungen, Auswahllisten, Regler, Kontextmenüs, Texteingabe |
| `js/bar.js` | Schalter für die Lumen Leiste (Source über dem Bild) |
| `js/backend.js`, `backend/` | Web-Backend; `look.json` für die Leiste |
| `js/main.js` | Start, Tasten, Sichtbarkeit, Bildschirmschoner |
| `css/*.css` | `base`, `settings`, `galerie`, `boot` |

Außerhalb von webOS (`index.html` im Browser) läuft ein Demo-Modus mit Beispiel-Apps.

## Zusammenspiel mit tvclean

- Den Ersatz für den webOS-Home-Screen übernimmt der Home-Wächter von tvclean (`HOME_REDIRECT=1`).
- LG Input Hook ruft für die Tasten `sh /home/root/go-home`, `sh /home/root/go-inputs` und `sh /home/root/go-settings` auf.
- go-inputs öffnet die Lumen Leiste nur, wenn `leiste.on` existiert und eine App bzw. ein HDMI-Eingang läuft.
- Bildschirmfotos beim Verlassen einer App (für die frühere Vorschaukarte) nimmt go-home nicht mehr auf: Lumen entfernt den Schalter `autoshot.on`.

## Hintergrund

Anpassen → Darstellung → Hintergrund, oder im Web-Backend unter „Hintergrund“:

- **Eingebaute Bilder** – Gipfel (Standard), Abendsonne, Sternennacht.
- **Lumen-Designs** – Polarlicht, Tiefsee, Abendrot, Nebel, Graphit, Mitternacht. Reines CSS, kostet keine Leistung; die Leiste ist dann nur getönt.
- **Eigene Bilder** – im Web-Backend hochladen (JPEG/PNG, max. 12 MB, am besten 1920×1080), dort auswählen oder löschen. Sie liegen in `/var/lib/webosbrew/lumen/backgrounds` und überstehen Updates.

Die Auswahl im Web-Backend landet in `ui.json`, Lumen übernimmt sie beim nächsten Abgleich. Die jeweils neuere Wahl (TV oder Web-Backend) gilt.

## Versionen

- **1.14.0** – Nur noch die Galerie: klassische Startseite, Vorschaukarte, Begrüßung, App-Farbe als Hintergrund und ihre Einstellungen entfernt (weniger Code und Stylesheets). Einstellungen, App-Menü, Auswahllisten und Texteingabe im Glas der Startseite. Web-Backend nur noch für Hintergründe und Logos.
- **1.13.1** – Galerie: Leiste unten 28 % breiter, Logos 25 % größer (bei vielen Apps auf Bildschirmbreite begrenzt).
- **1.13.2** – Galerie: Bildqualität – Logos pixelgenau und glatt, Milchglas ohne Körnung in voller Auflösung, Schrift und Symbole scharf.
- **1.13.3** – Teilt Glas, Logo-Wahl und Hintergrundbild mit der Lumen Leiste (look.json), damit sie aussieht wie der Startbildschirm.
- **1.13.0** – Galerie: Zahl der Apps in der Leiste einstellbar (weniger = schlanker und etwas größer), lebendigere Bewegung (gleitende, sich dehnende Fläche mit Lichtstreif, Nachfedern, Zeiger-Magnet, Mausrad, gestaffeltes Alle Apps).
- **1.12.0** – Darstellung „Galerie“ ersetzt „Glas“ (das ruckelte): Bild bildschirmfüllend, matte Leiste mit weißen Logos (unten oder links), Menü oben rechts, Alle Apps; weiße Logos automatisch oder eigene aus dem Web-Backend; drei eingebaute Hintergründe.
- **1.11.0** – Glas überarbeitet: gerades Dock ohne Wölbung, gewählte App als Kachel mit Glanz und Schein, Leiste mit Eingängen links und Einstellungen rechts (Trennstrich), Glas mit Spiegelungen, Glaslinse am Zeiger mit Regenbogensaum, Symbole mit eigenem Hintergrund nahtlos.
- **1.10.0** – Darstellung „Glas“: eigener Aufbau mit Bühne, Dock auf Glas mit flüssiger Wölbung, Kapseln, Raster und Glas mit echter Lichtbrechung (WebGL). Hintergrund-Upload über das Web-Backend wird vorab zugeschnitten.
- **1.9.2** – Startseiten-Modus hält Lumen zusätzlich zur LG-Startseite im Speicher, damit man beim Einschalten nicht mehr kurz die LG-Startseite sieht (tvclean Update 12).
- **1.9.1** – Startseiten-Modus: genauer Grund unter dem Schalter, wenn etwas nicht klappt; braucht tvclean Update 11 (trägt den Modus richtig ein und prüft ihn direkt bei webOS).
- **1.9.0** – Apps deinstallieren (lange drücken → Deinstallieren …). Schalter „Lumen als Startseite von webOS“ (Anpassen → Allgemein → System, mit tvclean Update 10): webOS beendet Lumen dann nicht mehr im Hintergrund und lädt es beim Hochfahren vor. appinfo wie eine Startseite (supportQuickStart, ohne Splash).
- **1.8.3** – Messung: Nur echte Rückkehr aus einer App zählt (mit Zeit in der App); Neustarts von Lumen werden nach „Update“ und „von webOS beendet“ getrennt und gezählt.
- **1.8.2** – Weiche Schatten als fertige Bilder statt großer box-shadows (gleiches Aussehen, Neuzeichnen nach der Rückkehr aus einer App etwa halb so teuer). Kein Anhalten der Animationen nach der Rückkehr mehr, Hintergrundfarbe dann ohne Überblenden. Die Messung sagt pro Ruckler, ob Lumen gerechnet oder der Fernseher gezeichnet hat.
- **1.8.1** – Abgleich nach der Rückkehr erst im Leerlauf (App-Liste höchstens alle 10 Minuten). Die Messung nennt jeden Ruckler mit Zeitpunkt, Dauer und Ursache und unterscheidet Kaltstart des Fernsehers und Neustart von Lumen.
- **1.8.0** – Flüssiger und schneller: Der Grafikchip zeichnet pro Bild nur noch etwa halb so viel (eine undurchsichtige Hintergrundebene mit eingezeichneter Abdunklung statt drei, Dock ohne clip-path-Maske, die Seite ist nicht mehr 2508 px breit, unsichtbare Ebenen werden nicht gezeichnet). Nach der Rückkehr aus einer App ruhen Dauer-Animationen und Gruß kurz, geänderter Eingangsstatus baut keine Kacheln mehr neu, die App-Liste kommt mit wenigen Feldern, Vorschaubilder werden nur selten neu eingelesen. Ein/Aus meldet webOS direkt (tvpower): Start-Animation sofort, beim Ausschalten schwarz abgedeckt. Neue Länge „Blitz“ (ca. 0,8 s). Gebündelt und verkleinert, Schrift vorgeladen. Anpassen → Animationen zeigt zusätzlich die letzte Rückkehr aus einer App (flüssig ab, Ruckler) und wann webOS das nächste Mal neu startet.
- **1.7.0** – Schneller Start: kurze Start-Animation als Standard (lang weiter wählbar), kein Warten aufs Laden, Einschalten aus dem Standby nach höchstens 0,5 s erkannt, Hintergrundarbeit erst nach dem Start. Anpassen → Animationen zeigt die gemessene Startzeit, Protokoll in `/var/lib/webosbrew/lumen/start.log`.
- **1.6.2** – Läuft jetzt auch auf webOS 22/23 vollständig: „Vorschau atmet“, Start- und Aufbau-Animationen sowie das Kippen zum Zeiger nutzen `transform` statt der Einzel-Eigenschaften `translate`/`rotate`/`scale` (die gibt es erst ab Chromium 104). Keine persönlichen Vorgaben mehr im Code.
- **1.6.1** – Für neue Fernseher ohne fest eingetragenen Namen und ohne WLED-Adresse. Bestehende Einstellungen bleiben.
- **1.6**
  - Hintergrund wählbar: App-Farbe, sechs Lumen-Designs, eigene Bilder aus dem Web-Backend (Hochladen, Auswählen, Löschen).
  - Design „Mono“ entfernt, Lumen ist nur noch Glas (alte Einstellung wird übernommen).
  - App-Reihe: nicht ausgewählte Kacheln kleiner (92 %), ausgewählte größer (107 %), mit Abstand zum Dock-Rand.
  - Vorschaukarte etwas größer (640 × 384).

- **1.5.1** – Ausgewählte Kachel stößt nicht mehr oben an den Dock-Rand. Die Erkennung der Lumen Leiste prüft jetzt App-Liste, Installationsordner und Application Manager. Lumen teilt die App-Liste mit Symbolen (`apps.json`), damit die Leiste offene Apps zeigen kann.
- **1.5**
  - Vorschaukarte: leicht gekippte Glasplatte, Spotlicht, Rahmen und Zusatztexte entfernt, Inhalt pro App wählbar (TV und Web-Backend).
  - App-Reihe wieder 5 Kacheln (Mono 6). Größerer Titel ohne „App“, darunter eine Eigenschaft.
  - Tempo-Regler für App-Reihe und Vorschaukarte (Standard 80 %). Neuer Vorschau-Wechsel „Aufsteigen“.
  - Flüssiger beim Durchklicken: gestaffelte Arbeit, vorab dekodierte Bilder, keine Masken- oder Neuzeichen-Effekte mehr. Bei gedrosselter CPU: Median 16,7 statt 33 ms pro Bild, lange Bilder von 9 auf 1.
  - Start-Animation ausgebaut: Lichtspalt, Lichtstreifen, Zündung mit Druckwellen und Strahlen, Flug durch den Lichtpunkt. Sie verdeckt die Ladezeit.
  - Home: kein Schwarzbild und kein Neuaufbau mehr, die Auswahl bleibt erhalten.
  - WLED-Effekt „Spot atmet + funkelt“.
  - Test: Lumen Leiste für Source über dem laufenden Bild.

- **1.4** – In Module aufgeteilt.
  - Source-Taste führt direkt ins Hauptmenü, ohne Overlay.
  - Start-Animation mit neuem Logo; strukturierter Aufbau bei Home.
  - Größere 3D-Vorschaukarte mit Spotlicht und Tiefe. Sie zeigt den letzten Bildschirm, eigene Bilder oder HDMI live. Beim Wechsel fliegt sie von unten ein und dreht sich.
  - Kacheln 15–17 % kleiner (Glas 6, Mono 7 im Dock). Kacheln mit Auswahl-Animation; sie drehen sich zum Magic-Remote-Zeiger.
  - Einstellungen in Kategorien mit Auswahllisten. Jede Animation lässt sich einzeln abschalten oder austauschen.
  - WLED-Zonen mit Spotlicht und Effekten Atmen/Funkeln.
  - Meme-Zitate in der Begrüßung, kleiner und dezenter.
  - Web-Backend für eigene Vorschaubilder.
- **1.3** – Source-Overlay, WLED-Lichtsync, stärker atmende Vorschaukarte, App-Reihe mit ganzen Kacheln, Eingänge umbenennen.
- **1.2** – Glas-Design überarbeitet, Design „Mono“, Schalter „Bewegung“, wechselnde Begrüßungen, HDMI-Status, schneller Start durch Zwischenspeicher.
- **1.1.1** – behoben: Lumen kam nach dem ersten Start nicht mehr in den Vordergrund.
- **1.1** – deutlich flüssiger, Startparameter.
- **1.0** – erste Version.

## Lizenzen und Dank

- Schrift: Inter (SIL Open Font License, siehe `fonts/Inter-LICENSE.txt`).
- Angeregt von zwei Uiverse-Elementen (MIT-Lizenz), nachgebaut statt kopiert:
  - „witty-deer-12“ von kennyotsu: das Kippen zum Zeiger.
  - „bright-lizard-8“ von dexter-st: Kugel mit kreisenden Lichtern und pulsierenden Buchstaben in der Start-Animation.
- Die Zitate sind kurze, bekannte Sprüche aus Fernsehen, Fußball und Internet.
