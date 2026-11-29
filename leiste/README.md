# Lumen Leiste

Zusatz-App zu Lumen mit zwei Ansichten, die als `overlay`-Fenster über der laufenden App bzw.
dem HDMI-Bild liegen (`"defaultWindowType": "overlay"`, `"transparent": true`, unsichtbar im
App-Menü). App-ID `de.lumenhome.leiste`.

## Aussehen

Beide Ansichten sehen aus wie Lumens Startbildschirm: Glas mit feiner Lichtkante, weiße Symbole und
Logos (dieselbe `logos.js` wie Lumen, eigene Logos und die Logo-Wahl pro App gelten auch hier), eine
helle Fläche, die mit Nachfedern und Lichtstreif von Auswahl zu Auswahl gleitet.

- Über Lumen (Schnelleinstellungen) liegt hinter dem Glas Lumens Hintergrundbild, weichgezeichnet wie
  in Lumens Leiste. Über einer laufenden App oder einem HDMI-Bild ist das Glas hell und milchig (bei
  „Glas der Leiste: Hell“ noch heller): das Videobild liegt auf einer eigenen Ebene des Fernsehers,
  die eine App nicht lesen und deshalb nicht weichzeichnen kann – ein heller Schleier nimmt dem Bild
  darunter den Kontrast, so wirkt es wie mattes Glas.
- Lumen schreibt dafür `/var/lib/webosbrew/lumen/look.json` (`tint`, `logos`, `wall`); die Leiste
  kopiert das Hintergrundbild in ihren Zwischenspeicher und merkt sich alles für das nächste Öffnen.
- Nichts mit Schrift wird skaliert oder auf halbe Pixel geschoben (bleibt auf dem 4K-Bild scharf),
  bewegt werden nur `transform` und `opacity`.

## Source-Taste: Leiste unten (`go-inputs`)

- Inhalt: Eingänge (Namen aus Lumen) · im Hintergrund offene Apps · „Andere schließen“ – gleich große
  Plätze mit denselben Maßen wie Lumens Leiste unten; der Name der Auswahl steht darüber, bei Apps
  daneben „Schließen“. Nicht verbundene Eingänge sind blass, was gerade läuft, hat einen Punkt.
- Bedienung: Links/Rechts wählt, OK wechselt, **Hoch auf einer App → „Schließen“**, Zurück schließt,
  nochmal Source → nächster Eintrag. Magic Remote: zeigen und klicken. Nach 10 s ohne Taste schließt sie sich.
- Verbunden-Punkt: `com.webos.service.eim/getAllInputStatus`, das erste vorhandene Feld entscheidet
  (`hdmiPlugIn` vor `connected` – wie in Lumen).
- Offene Apps: `applicationManager/running`, gefiltert auf echte Apps aus Lumens `apps.json`.
  Vorgeladene Apps (Feld `preload…`) zählen nicht.
- Schließen per `closeByAppId` (als root über den Homebrew Channel). Danach prüft die Leiste, ob die App
  noch läuft, und versucht es sonst ein zweites Mal. Hält webOS die App trotzdem vorgeladen (YouTube,
  Netflix …), merkt sich die Leiste sie als geschlossen (`localStorage leiste.closed`) und zeigt sie erst
  wieder, wenn die App das nächste Mal vorne läuft. Protokoll: `/tmp/leiste-close.log`.

## Einstellungen-Taste: Schnelleinstellungen links (`go-settings`)

Ersetzt LGs Seitenleiste mit denselben Funktionen:

| Element | Funktion |
|---|---|
| ⚙ / KI / Barrierefreiheit / Netzwerk | öffnet die jeweilige Seite der TV-Einstellungen (KI nur, wenn die App vorhanden ist) |
| ✎ Anpassen | Kacheln ein- oder ausblenden |
| Zuletzt geändert | springt zur zuletzt geänderten Einstellung |
| OLED-Helligkeit | Regler mit der Magic Remote ziehen oder antippen, Knöpfe ☀0 / ☀100 springen ans Ende; mit Tasten OK, dann ◀ ▶ (`picture/backlight`) |
| Bildmodus, Klangmodus | Auswahlliste mit den Modi, die der Fernseher gerade anbietet (`getSystemSettingDesc`) |
| Augenschonend | OK schaltet um (`picture/eyeComfortMode`) |
| Audioausgabe | Auswahlliste (`apiadapter/audio/changeSoundOutput`, sonst `sound/soundOutput`) |
| Schlummerfunktion | öffnet LGs Schlummer-Menü (`com.webos.app.tvhotkey`, `activateType: sleep`) |
| Bildschirm aus | `tvpower/power/turnOffScreen` – jede Taste schaltet ihn wieder ein |
| Multi View | startet `com.webos.app.multiview` (nur wenn vorhanden) |

Magic Remote: Zeigen wählt aus, Klicken löst aus – wie in der Source-Leiste.

Zurück oder die Einstellungen-Taste nochmal schließt sie. Nach 20 s ohne Taste schließt sie sich.

Ob webOS den Fenstertyp „overlay“ für selbst installierte Apps zulässt, ist nicht offiziell
dokumentiert (Hinweis im webOS-Homebrew-Wiki).

Schrift: Inter (SIL Open Font License, siehe `fonts/Inter-LICENSE.txt`).

## Versionen

- **1.3.1** – Über laufendem Bild helles Milchglas statt dunkler Tönung (wie die Leiste auf dem Startbildschirm), Schatten darunter schwächer.
- **1.3.0** – Neues Aussehen wie Lumens Startbildschirm: Source-Leiste mit Plätzen, weißen Logos und gleitender Fläche, Name über der Auswahl; Schnelleinstellungen im selben Glas, über Lumen mit dem weichgezeichneten Hintergrundbild. Altes Aussehen entfernt.
- **1.2.4** – Gebündelt: eine CSS- und eine JS-Datei (verkleinert), die Schrift wird vorgeladen – die Leiste ist schneller da.
- **1.2.3** – Der Helligkeitsregler heißt auf LCD-Fernsehern „Helligkeit“ (Hintergrundbeleuchtung), auf OLED-Fernsehern weiter „OLED-Helligkeit“.
- **1.2.2** – Geschlossene Apps bleiben weg, auch wenn webOS sie Sekunden später wieder vorlädt. Die Leiste trägt die App hinter sich selbst in den Verlauf ein.
- **1.2.1** – Offen ist nur, was seit dem Einschalten wirklich vorne lief (Verlauf vom tvclean-Home-Wächter in `/tmp/tvclean-foreground.log`). Von webOS vorgeladene Apps wie YouTube, Netflix oder LG Channels erscheinen nicht mehr. Geschlossene Apps bleiben weg, bis du sie wieder öffnest.
- **1.2** – Lumen-Eintrag und Hinweiszeile entfernt. Schließen wird nachgeprüft, geschlossene Apps tauchen
  nicht wieder auf. Schnelleinstellungen im Design der Leiste, Magic-Remote-Bedienung, Helligkeitsregler
  zum Ziehen mit 0-%- und 100-%-Knopf.
- **1.1** – Offene Apps in der Leiste, Schnelleinstellungen für die Einstellungen-Taste.
- **1.0** – Source-Leiste über dem laufenden Bild.
