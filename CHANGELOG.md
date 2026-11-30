# Änderungen

## 2026-11-30 – Lumen Installer 1.1, Anleitung und Projektseite

- **Neue `ANLEITUNG.txt`** (ersetzt `LIESMICH.txt`, liegt in `Lumen-Komplett.zip` und einzeln unter
  Releases): was zu beachten ist, was am Fernseher vorzubereiten ist, womit sich die Pakete
  installieren lassen (Lumen Installer, webOS Dev Manager, SSH), welche Fernseher und webOS-Versionen
  sicher, wahrscheinlich oder nicht kompatibel sind, Updates, Entfernen, Hilfe bei Problemen.
- **Installer 1.1:** Link „Anleitung öffnen“ (die `ANLEITUNG.txt` neben der `.exe`, sonst die
  Anleitung auf GitHub), Version im Fenster, Hinweis nach der Komplettinstallation ohne die entfernte
  Begrüßung. Bei Fehlern verweist das Konsolenfenster auf die Anleitung und die Issues.
- README als Projektseite neu geschrieben (Funktionen, Download, Installation, Kompatibilität,
  Hinweis zum Hobbyprojekt), Bilder mit dem aktuellen Design, Installation um den webOS Dev Manager
  und das Entfernen per `luna-send` ergänzt.

## 2026-11-29 – Lumen Leiste 1.3.1: helles Glas über dem laufenden Bild

- Über einer App oder HDMI war das Glas dunkel getönt und wirkte schwer. Jetzt helles, milchiges
  Glas (heller Schleier, der dem Bild darunter den Kontrast nimmt) mit kräftigerer Lichtkante – wie
  die Leiste auf dem Startbildschirm. Bei „Glas der Leiste: Hell“ eine Stufe heller.
- Abdunklung unter der Source-Leiste bzw. neben den Schnelleinstellungen etwa halbiert.

## 2026-11-29 – Lumen 1.14.0: nur noch die Galerie

- **Klassische Startseite entfernt** (App-Reihe, Vorschaukarte mit Bildschirmfotos und HDMI live,
  Begrüßung und Zitate, Hintergrund „App-Farbe“, Umschalter der Darstellung) samt Einstellungen und
  Animationen dazu. Weg sind `home.js`, `greet.js`, `quotes.js`, `home.css`, `motion.css`, die
  Schattenbilder und `scripts/make-shadows.py`; `preview.js` ist nur noch der Abgleich der gemeinsamen
  Dateien (eigene Logos, Hintergründe, `tiles.json`, `ui.json`). Lumen lädt deutlich weniger.
- **Einstellungen, App-Menü, Auswahllisten, Texteingabe und Hinweise im Glas der Startseite**: dein
  Hintergrundbild weichgezeichnet hinter der Fläche (einmal pro Bild und Fläche), feine Lichtkante,
  Auswahl hell und durchscheinend statt weiß; keine skalierte Schrift, Flächen mittig auf ganzen Pixeln.
- Kategorien: Allgemein, Darstellung (Leiste, Glas, Logos, Hintergrund), Animationen (Start-Animation,
  Rückkehr sofort/sanft, Magic-Remote-Effekt), Apps, Eingänge, Licht, Web-Backend. „Vorschau“ entfällt.
- Nach der Start-Animation bzw. bei „Rückkehr: Sanft“ gleiten Uhr, Menü und Leiste herein.
- Alte Einstellungen werden übernommen: klassisch → Galerie, „App-Farbe“ → Bild „Gipfel“ (auch neuer
  Standard), entfernte Schalter fallen weg. Der Schalter `autoshot.on` für Bildschirmfotos beim
  Verlassen einer App wird gelöscht.
- WLED: Die App-Farbe kommt jetzt aus dem Symbol, das die Galerie ohnehin lädt.
- **Web-Backend** nur noch für Hintergründe und Logos (Vorschaubilder, „Inhalt der Kachel“ und
  „Eigenschaft“ entfernt).
- Tests auf die Galerie umgestellt.

## 2026-11-29 – Lumen Leiste 1.3.0, Lumen 1.13.3: Leiste im Stil des Startbildschirms

- **Source-Leiste** sieht aus wie Lumens Leiste unten: gleich große Plätze (dieselbe Rechnung für
  Größe und Breite), weiße Symbole für die Eingänge (verbunden: Punkt, nicht verbunden: blass), weiße
  Logos für offene Apps – pixelgenau, mit eigener Fassung für den Fokus-Zoom –, die helle Fläche
  gleitet mit Nachfedern, Dehnen und Lichtstreif. Der Name der Auswahl steht darüber, bei Apps
  daneben „Schließen“ (Hoch färbt es rot). Was gerade läuft, trägt einen kleinen Punkt.
- **Schnelleinstellungen** im selben Glas: helle Flächen wie unter „Alle Apps“, gewählt heller mit
  Lichtkante (nur die Fläche federt, Schrift bleibt unskaliert), Symbolleiste wie Lumens Menü,
  Schalter und Regler weiß. Über Lumen liegt das weichgezeichnete Hintergrundbild hinter dem Glas.
- Über einer laufenden App oder HDMI ist das Glas getönt (kein Milchglas möglich: das Videobild liegt
  auf einer eigenen Ebene, die eine App nicht lesen kann).
- Lumen 1.13.3 schreibt `look.json` (Glas, Logo-Wahl, Pfad des Hintergrundbilds); die Leiste liest
  dazu `tiles.json` und die eigenen Logos. `logos.js` ist in beiden Apps dieselbe Datei.
- Das alte Aussehen der Leiste ist entfernt.

## 2026-11-29 – Lumen 1.13.2: Galerie – Bildqualität

Die Oberfläche läuft auf dem Fernseher in Full HD und wird auf 4K hochgerechnet; jede Unschärfe
oder Treppe in Full HD sieht man dort doppelt so groß. Behoben:
- **Logos:** wurden in der Größe des App-Symbols (oft nur 80–130 px) erzeugt und per CSS auf das
  1,5- bis 3-Fache gestreckt – daher Treppen und Matsch. Jetzt wird jedes Logo in genau der
  Pixelgröße gezeichnet, in der es erscheint: aus der Kontur wird ein Abstandsfeld mit
  Unterpixel-Genauigkeit gerechnet, weich vergrößert und die Kante in Zielgröße neu gezogen (glatt
  wie eine Vektorgrafik). Die Kantenglättung des Symbols bleibt beim Weißfärben erhalten (Deckkraft
  linear aus dem Farbabstand statt hart an der Schwelle), dadurch auch zweifarbige Marken mit
  Abstufung (z. B. Wiedergabe-Dreieck in der Fläche). Für den Fokus-Zoom (1,1×, im Raster 1,06×)
  gibt es eine eigene, größer gerechnete Fassung, die vergrößert 1 : 1 auf dem Schirm landet.
  Die Nachbarn werden nicht mehr skaliert (nur heller).
- **Milchglas der Leiste:** statt eines 480 × 270-Bilds, das auf 1920 × 1080 gestreckt und mit
  einem Körnungsbild überzogen war, wird nur der Ausschnitt hinter der Leiste in voller Auflösung
  weichgezeichnet (deckungsgleich mit dem Hintergrund, weniger Sättigung). Ein unsichtbares Rauschen
  von ±1,5 Stufen verhindert Farbstufen im Verlauf. Das Körnungsbild ist entfernt. „Alle Apps“ mit
  960 × 540 statt 480 × 270.
- **Schrift und Symbole:** App-Name und helle Fläche sitzen auf ganzen Pixeln (kein
  `translate(-50 %)` mehr, das Text auf halbe Pixel schob). Im Menü oben rechts wächst beim Fokus nur
  die Kreisfläche, das Symbol bleibt unskaliert; Linien etwas kräftiger (2 px), ohne Schattenfilter.
- Tests: Logos pixelgenau, Glas in voller Auflösung ohne Körnung, ganze Pixel, Menü-Symbol
  unskaliert – 286 Prüfungen.

## 2026-11-29 – Lumen 1.13.1: Galerie – breitere Leiste, größere Logos

Nach Mockup (Vorschlag B, abgeschwächt):
- Leiste unten: Plätze 28 % breiter, Logos 25 % größer als in 1.13; Höhe und Rundungen wachsen leicht
  mit (Höhe +11 %). Die Logobreite bleibt an die Platzbreite gekoppelt, breite Wortmarken behalten
  in der hellen Fläche Abstand, auch vergrößert.
- Bei vielen Apps wird die Leiste auf 1800 px begrenzt; Plätze und Logos schrumpfen dann gemeinsam.
- Leiste links unverändert.

## 2026-11-29 – Lumen 1.13.0: Galerie – Leiste in der Größe einstellbar, lebendigere Bewegung

- **Apps in der Leiste** (Anpassen → Darstellung): 4 bis 8 Apps (Leiste links: 4 bis 7). Die übrigen
  stehen unter „Alle Apps“. Je weniger Apps, desto größer die Leiste – behutsam: volle Leiste +6 %
  gegenüber 1.12, je App weniger +2,5 %, bei vier Apps +16 %. Logos, Abstände und Rundungen wachsen mit.
- **Mehr Bewegung, aus einem Guss** (nur `transform`/`opacity`, kurze Einmal-Animationen, im
  Ruhezustand läuft weiterhin nichts; „Animationen aus“ schaltet alles ab):
  - die helle Fläche gleitet mit leichtem Nachfedern, dehnt sich unterwegs kurz wie ein Tropfen und
    ein Lichtstreif läuft in Bewegungsrichtung darüber
  - das gewählte Logo springt mit Nachfedern auf, die Nachbarn wölben sich ein wenig mit
  - der App-Name gleitet mit der Fläche, ein neuer Name taucht kurz auf
  - Menü oben rechts: Kreis federt auf, Symbol zuckt kurz, Name gleitet herein
  - Alle Apps baut sich gestaffelt auf, die Auswahl federt
  - OK: das Logo gibt kurz nach, wie angetippt; am Ende der Reihe federt es zurück
  - Magic Remote: das gewählte Logo, die Fläche und die Kachel lehnen sich ein paar Pixel zum
    Zeiger hin; das Mausrad blättert durch Leiste, Menü und Raster
- Tests: Zahl der Apps und Größe, Bewegung, Mausrad, Zeiger, gestaffeltes Raster, Animationen aus –
  282 Prüfungen.

## 2026-11-29 – Lumen 1.12.0: Darstellung „Galerie“ statt „Glas“

Rückmeldung: Das Glas ruckelt auf dem Fernseher und braucht zu viel Leistung. Gewünscht: ein ruhiger,
aufgeräumter Aufbau – Bild bildschirmfüllend, weiße Logos, eine matte, leicht durchsichtige Leiste.

- **„Glas“ entfernt** (WebGL-Renderer, Linse am Zeiger, Leistungswächter). Wer Glas eingestellt hatte,
  landet automatisch in der Galerie.
- **Neue Darstellung „Galerie“:** dein Hintergrund bildschirmfüllend und scharf, oben links die Uhr,
  oben rechts ein schlankes Menü aus Linien-Symbolen – Eingänge, Trennstrich, Hintergrund, Alle Apps,
  Einstellungen (TV), Anpassen (Lumen). Das gewählte Symbol bekommt einen hellen Kreis und darunter
  seinen Namen.
- **Leiste:** bis zu acht Apps als weiße Logos auf mattem Glas, unten mittig – oder senkrecht links
  (dann bis zu sieben, Uhr rechts, Menü als Liste unten rechts). Die Auswahl ist eine helle Fläche,
  die von Logo zu Logo gleitet; darüber steht der Name der App. Glas dunkel getönt oder hell.
- **Mattes Glas ohne Leistungskosten:** der Hintergrund wird einmal pro Bild klein weichgezeichnet
  (480 × 270) und vom Grafikchip nur noch gestreckt; feine Körnung wie Milchglas. Kein WebGL, kein
  `backdrop-filter`, keine Dauer-Animationen – bewegt werden nur `transform` und `opacity`.
- **Weiße Logos:** entstehen automatisch aus den App-Symbolen (Plattenfarbe wird herausgerechnet,
  Löcher bleiben Löcher, Abzeichen werden ausgestanzt; Foto-Symbole bleiben farbig). Eigene Logos lädt
  man im Web-Backend hoch (Apps → Logo, wird vorab zugeschnitten) – sie erscheinen ebenfalls weiß.
  Pro App oder für alle umstellbar auf das farbige App-Symbol.
- **Alle Apps:** Raster mit allen Apps auf mattem Glas (Menü „Alle Apps“ oder Pfeil runter in der
  Leiste). Verschieben geht in der Leiste und im Raster (OK lange drücken → Verschieben).
- **Drei eingebaute Hintergründe** (Gipfel, Abendsonne, Sternennacht), selbst gerendert mit
  `scripts/walls.py`; auch in der klassischen Ansicht und im Web-Backend wählbar. Wer die Galerie mit
  „App-Farbe“ wählt, bekommt gleich „Gipfel“.
- Menü „Hintergrund“ springt direkt zur Zeile Hintergrund in Anpassen › Darstellung.
- Web-Backend: Datei-Felder sauber getrennt (bisher hängte jedes Neuzeichnen dem Hintergrund-Upload
  einen weiteren Handler an).
- Tests: Galerie (Aufbau, Logos weiß, eigenes Logo, Navigation, Menü-Ausrichtung, Alle Apps,
  Verschieben, Leiste links, Sparsamkeit, Umstellung von Glas), Backend (Logos, eingebaute
  Hintergründe) – 277 Prüfungen.

## 2026-11-21 – Lumen 1.11.0: Glas überarbeitet

Rückmeldung zu 1.10: zu wenig „Liquid Glass“, die Wölbung um die gewählte App im Dock wirkt wie eine
Beule, Eingänge und Einstellungen sollen wieder in eine gemeinsame Leiste.

- **Dock:** gerade Glasplatte ohne Wölbung. Die gewählte App hebt sich als Kachel ab – etwas größer,
  mit Glanz, hellem Glasrand, weichem Schatten und einem Schein in ihrer Farbe. Mit dem Magic-Remote-
  Zeiger kippt sie leicht zum Zeiger, das Glanzlicht wandert mit.
- **Leiste** wie in der klassischen Ansicht: Eingänge linksbündig, TV-Einstellungen und Anpassen
  rechtsbündig, dazwischen ein feiner Trennstrich. Die Auswahl ist eine helle Glaspille, die beim
  Wechsel flüssig von Eintrag zu Eintrag fließt (vordere Kante läuft voraus, hintere folgt).
- **Glas mit Spiegelungen:** neuer Shader – Fresnel-Glanz zum Rand hin, scharfe Lichtkante auf beiden
  Diagonalen, innerer Lichtstreifen, diagonaler Glanzstreifen und Glanz oben, leichte Tönung und
  kräftigere Farben des Hintergrunds durchs Glas. Die Lichtbrechung am Rand mit Farbsäumen bleibt.
- **Linse am Zeiger:** Wo der Magic-Remote-Zeiger steht, liegt eine kleine Glaslinse. Sie vergrößert
  den Hintergrund, bricht ihn zum Rand hin und hat einen Regenbogensaum (Rot, Grün und Blau werden
  unterschiedlich stark abgelenkt). Sie folgt dem Zeiger weich, dehnt sich bei schneller Bewegung und
  verschwindet bei Tastendruck oder nach 1,8 s Ruhe. Auf den Glasflächen leuchtet zusätzlich die Kante
  in Zeigernähe in Regenbogenfarben auf. Technik: `backdrop-filter` mit SVG-Filter
  (`feDisplacementMap`) – das kann nur Chromium, also auch die Web-Engine von webOS; sonst erscheint
  eine schlichte Milchglas-Linse.
- **Aufgeräumter:** Überzeile über dem Titel (Kategorie, „Eingang“ oder „System“), „Weitere Apps ⌄“
  unter der Leiste; Leiste und Uhr etwas milchiger, damit die Schrift auf jedem Bild lesbar bleibt.
- **Symbole mit eigenem Hintergrund** füllen die Kachel jetzt nahtlos (ihre äußersten Spalten werden
  verlängert), statt an den Seiten auszublenden.
- Tests: Leiste (Ausrichtung, Trennstrich mittig), Linse (erscheint, bunter Saum, verschwindet bei
  Tastendruck), 270 Prüfungen.

## 2026-11-21 – Lumen 1.10.0: Darstellung „Glas“

Zweite Darstellung mit eigenem Aufbau (Anpassen → Darstellung → Darstellung: „Glas – neuer Aufbau“).
Die klassische Ansicht bleibt unverändert und ist weiter Standard.

- **Bühne:** bildschirmfüllend das Bild der gewählten App (letzter Bildschirm oder eigenes Bild aus
  dem Web-Backend), sonst dein Hintergrund (eigenes Bild, Lumen-Design oder App-Farbe). Links darüber
  Name, Eigenschaft und „Zuletzt geöffnet vor …“.
- **Dock:** die ersten sechs Apps auf einer Glasplatte. Um die gewählte App wölbt sich die Platte; beim
  Weiterblättern läuft die führende Kante voraus und die hintere folgt – die Wölbung fließt wie ein
  Tropfen mit.
- **Kapseln** für Eingänge, TV-Einstellungen und Anpassen; die gewählte wird zu hellem Glas, ein
  Lichttropfen fließt beim Wechsel von Kapsel zu Kapsel.
- **Raster** aller weiteren Apps in Reihen zu sechst; beim Hineinblättern rückt die Seite nach oben, die
  Bühne wird weich und dunkler, oben laufende Reihen blenden aus.
- **Uhr** als Glaskapsel oben rechts (kurzes Datum), Begrüßung oben links.
- **Verschieben** wie gewohnt per OK lange drücken → „Verschieben“: die Kachel wackelt, die Pfeiltasten
  tragen sie durch Dock und Raster, OK legt ab.
- **Einstellungen und Menüs** liegen auf einer großen Glasplatte über der weichgezeichneten Bühne.
- **Glas (WebGL):** echte Lichtbrechung statt Transparenz – die Oberfläche fällt zum Rand rund ab, dort
  wird der Blick nach außen abgelenkt (was neben der Fläche liegt, wird hineingezogen), mit feinen
  Farbsäumen, leichtem Milchglas in der Mitte, Glanzlicht auf der Kante zum Licht hin und weichem
  Schatten. Flächen fließen über „smooth union“ ineinander. Gezeichnet wird nur bei Bewegung; ein
  Leistungswächter senkt die interne Auflösung, wenn der Fernseher keine ~40 Bilder/s schafft.
  Kontextverlust (webOS gibt die Grafik frei) wird abgefangen. Ohne WebGL: ruhige halbtransparente
  Flächen. Wahlweise Glas „Klar“, „Ausgewogen“ oder „Matt“; Bühne „Bild der App“ oder „Immer der
  Hintergrund“.
- **Hintergrund hochladen:** Darstellung zeigt die Adresse des Web-Backends bzw. schaltet es ein. Das
  Web-Backend schneidet Fotos vor dem Hochladen im Browser auf 1920×1080 zu (spart dem Fernseher das
  Auspacken riesiger Handyfotos) und wählt ein einzelnes Bild gleich als Hintergrund.
- Neue Dateien: `js/glass.js` (Aufbau, Navigation, Federn), `js/glassfx.js` (WebGL-Renderer),
  `js/glassbg.js` (Designs/App-Farbe als Leinwand), `css/glass.css`.
- Tests: Glas-Darstellung mit WebGL (SwiftShader) und ohne, Navigation, Verschieben, Umschalten,
  Kontextverlust, Hintergründe (266 Prüfungen).

## 2026-11-21 – Lumen 1.9.2, tvclean Update 12: LG-Startseite bleibt bereit

Vom Testgerät: Seit dem Startseiten-Modus sah man beim Einschalten 2–3 s die LG-Startseite, vorher gar
nicht. webOS startet beim Einschalten immer seine eigene Startseite; der Home-Wächter schaltet dann auf
Lumen um. War die LG-Startseite im Speicher, geschah das, während das Bild noch schwarz war. Update 10/11
hatten sie aber (wie AltHome) aus dem Speicher und der Vorladeliste verdrängt und geschlossen – also
musste webOS sie beim Einschalten erst neu starten, und sie war sichtbar, bevor umgeschaltet wurde.

### tvclean Update 12
- `homeapp on` fügt Lumen **zusätzlich** ein: KeepOnLaunchEx und HomeGroup behalten die LG-Startseite,
  in der Vorladeliste steht Lumen (partial) direkt hinter ihr. Die LG-Startseite wird nicht mehr
  geschlossen; der Neustart des Vorlademanagers lädt beide wieder vor.
- Neuer Zustand `replaced` (Einrichtung nach Update 10/11). `homeapp on` stellt um – mit den LG-Werten
  aus der Sicherung, ersatzweise aus der Systemschicht.
- Beim Einspielen (`install`/`apply`) wird mit `HOMEAPP=1` gleich umgestellt.

### Lumen 1.9.2
- Texte unter dem Schalter passend dazu; der alte Zustand wird erkannt und erklärt.

## 2026-11-21 – Lumen 1.9.1, tvclean Update 11: Startseiten-Modus repariert

Vom Testgerät: Der Schalter meldete „hat nicht geklappt“, obwohl das Protokoll zweimal „Lumen ist jetzt
die Startseite“ zeigte. Ursache, nachgelesen im Quelltext von configd (github.com/webosose/configd):

- `setConfigs` ändert `/var/preferences/configd_db.json` nicht – die gesetzten Werte stehen in
  `configd_factory_db.json`, gültig ist beides zusammen. Die Kontrolle las nur die erste Datei und sah
  deshalb immer „aus“.
- `setConfigs` teilt jeden Namen am letzten Punkt in Kategorie und Schlüssel. Update 10 setzte (wie
  AltHome) `com.webos.memorymanager` als ganzes Objekt – das landete als Schlüssel `memorymanager` der
  Kategorie `com.webos`, die Speicherverwaltung sah nichts davon. Das Vorladen (voller Name
  `…preloadmanager.supportAppList`) war dagegen schon richtig.

### tvclean Update 11
- Schlüssel einzeln mit vollem Namen (`com.webos.memorymanager.KeepOnLaunchEx`, `….HomeGroup`).
- Zustand wie configd: Systemschicht + gesetzte Werte, bevorzugt direkt über `getConfigs`
  (`src=live`), sonst aus beiden Dateien (`src=files`).
- Nach dem Setzen wird nachgeprüft; bleibt webOS beim alten Wert, ist das ein Fehler (vorher: „erledigt“).
- Der Fehleintrag aus Update 10 wird entfernt (`homeapp on`/`off`).
- `off` löscht die eigenen Einträge, wo die Sicherung den LG-Werten entspricht – dann gilt wieder genau
  die Systemeinstellung.
- Letzter Fehler in `state/homeapp.err`; `homeapp status` gibt ihn als `error=…` aus, ins Protokoll kommt
  derselbe Fehler nur einmal.
- Tests: configd-Attrappe nach dem OSE-Quelltext (Factory-Datei, Teilung am letzten Punkt, null löscht,
  getConfigs) – die alte Fassung fällt damit durch, genau wie auf dem Fernseher.

### Lumen 1.9.1
- Unter dem Schalter steht jetzt der genaue Grund, wenn etwas nicht klappt („Letzter Fehler: …“);
  die Meldung verweist darauf. Ein zu altes tvclean wird erkannt (Hinweis auf Update 11).
- Ist der Modus an und direkt bei webOS geprüft, steht das dabei.

## 2026-11-21 – Lumen 1.9.0, tvclean Update 10: Lumen als Startseite von webOS, Apps deinstallieren

### Lumen 1.9.0
- **Apps deinstallieren:** Kachel lange drücken → „Deinstallieren …“ (mit Rückfrage, Auswahl steht auf
  „Abbrechen“). Nutzt denselben Weg wie das LG-Menü; Apps, die webOS als nicht entfernbar meldet,
  bietet Lumen gar nicht an.
- **Schalter „Lumen als Startseite von webOS“** unter Anpassen → Allgemein → System (braucht tvclean
  Update 10).
- appinfo: `supportQuickStart`, `noSplashOnLaunch`, `spinnerOnLaunch: false` – wie eine Startseite.
- Wird Lumen beim Hochfahren unsichtbar vorgeladen, kommt die Start-Animation erst beim ersten Zeigen.

### tvclean Update 10
- **`HOMEAPP` / `tvclean.sh homeapp on|off|status`:** Lumen tritt in der Speicherverwaltung von webOS
  (`com.webos.memorymanager`: KeepOnLaunchEx, HomeGroup) und beim Vorladen
  (`com.webos.service.preloadmanager`) an die Stelle der LG-Startseite. webOS beendet Lumen dann nicht
  mehr, wenn eine andere App startet, und lädt es beim Hochfahren vor. Die Originalwerte werden
  gesichert; `off` und `uninstall` schreiben sie zurück. Nach jedem Start prüft
  `init.d/60-tvclean-homeapp`, ob es noch so eingestellt ist. Vorbild für die Schlüssel: AltHome.

## 2026-11-20 – Lumen 1.8.3: Messung trennt Rückkehr, Update und Beenden durch webOS

Messwerte vom Testgerät (1.8.2): „Rückkehr: erstes Bild nach 1,7 s“ – genau so lange wie das erste
Bild beim Neustart von Lumen. Lumen war nach dem Update unsichtbar gestartet und dann gezeigt worden;
das wurde fälschlich als Rückkehr aus einer App gezählt.

- Als Rückkehr zählt nur noch, wenn Lumen vorher sichtbar war und dann in den Hintergrund ging. Dazu
  steht, wie lange man in der App war.
- Ein Neustart von Lumen wird eingeordnet: nach einem Update oder weil webOS Lumen im Hintergrund
  beendet hatte – Letzteres wird seit dem letzten Kaltstart gezählt.

## 2026-11-20 – Lumen 1.8.2: halb so viel Neuzeichnen nach der Rückkehr

Messwerte vom Testgerät (1.8.1): Rückkehr „flüssig nach 1,6 s, 2 Ruckler: bei 0,0 s 1226 ms, bei
1,2 s 352 ms (Animationen laufen wieder)“. Der erste Ruckler beginnt sofort mit der Rückkehr – webOS
hat die Grafik von Lumen freigegeben und alles muss neu gezeichnet werden. Der zweite kam vom
Wiederanlaufen der angehaltenen Animationen.

- **Weiche Schatten als Bild:** Die großen box-shadows (Glas-Dock und Uhr 70 px, Vorschaukarte
  58 px, Eingänge 30 px, Kacheln 24 px) kosteten mehr als die Hälfte der Zeichenzeit. Jetzt sind es
  fertige 9-Slice-Bilder (`scripts/make-shadows.py`, gezeichnet als `border-image` mit outset) –
  gleiches Aussehen, komplettes Neuzeichnen im Test 66 statt 129 ms.
- Kein Anhalten der Dauer-Animationen nach der Rückkehr mehr (das Wiederanlaufen ruckelte).
- Gleich nach der Rückkehr wechselt die Hintergrundfarbe ohne Überblenden (sonst zwei
  bildschirmgroße Ebenen, während ohnehin alles neu gezeichnet wird).
- Messung: Zu jedem Ruckler steht jetzt, ob Lumen gerechnet hat oder der Fernseher gezeichnet hat
  (lange Aufgaben im Hauptfaden), und alles, was Lumen in dem Moment angestoßen hat.

## 2026-11-20 – Lumen 1.8.1: Abgleich nach der Rückkehr im Leerlauf, genauere Messung

Erste Messwerte vom Testgerät: Rückkehr aus einer App „flüssig nach 2,8 s (3 Ruckler)“, der letzte
Ruckler fiel genau auf Lumens eigenen Abgleich 2,5 s nach der Rückkehr. Die 72-h-Grenze für den
webOS-Neustart greift (qbd meldet 4320 min).

- Der Abgleich nach der Rückkehr kommt erst nach 3,2 s und im Leerlauf (requestIdleCallback). Die
  App-Liste wird dabei höchstens alle 10 Minuten geladen, sonst nur der Eingangsstatus.
- Die Messung der Rückkehr läuft 3 s und nennt jeden Ruckler mit Zeitpunkt, Dauer und dem, was
  Lumen kurz davor angestoßen hat (Gruß, neues Vorschaubild, Abgleich, Neuaufbau …).
- Ein Start von Lumen wird eingeordnet: Kaltstart des Fernsehers (mit webOS-Zeit) oder nur Lumen neu
  gestartet – auch wenn die Start-Animation aus ist.
- Anpassen → Animationen: Messwerte in einem eigenen Abschnitt „Messung“, „Länge“ nur bei
  eingeschalteter Start-Animation. Der Gruß ist vom Rest der Seite entkoppelt (`contain`).

## 2026-11-20 – Lumen 1.8.0, Leiste 1.2.4, tvclean Update 9: flüssiger und schneller

### Lumen 1.8.0
- **Weniger Arbeit für den Grafikchip:** Pro Bild sind nur noch etwa 8 statt 15 Megapixel Ebenen zu
  zeichnen. Licht und Abdunklung des Hintergrunds stecken in einer undurchsichtigen Mini-Leinwand
  (eine Ebene statt drei, alles darunter fällt weg). Das Dock schneidet mit `overflow` statt `clip-path`
  ab, die Seite ist nicht mehr 2508 px breit. Zeigerlicht, Bild-Hintergrund und Hilfslinien werden nicht
  gezeichnet, solange man sie nicht sieht.
- **Ruhige Rückkehr aus einer App:** Die ersten 1,2 s ruhen Atmen, Schweben und Licht, der neue Gruß
  kommt nach 0,7 s, der Abgleich nach 2,5 s. Ändert sich nur der Verbunden-Status eines Eingangs,
  werden die Punkte angepasst statt alle Kacheln neu gebaut. Die App-Liste kommt mit wenigen Feldern
  (statt mehrerer hundert KB JSON), die Vorschaubilder werden höchstens alle 5 Minuten neu eingelesen.
- **Ein/Aus direkt von webOS** (`tvpower/getPowerState`): Beim Ausschalten deckt Lumen schwarz ab, beim
  Einschalten startet die Animation sofort – auch ohne Tiefschlaf. Ohne Antwort des Dienstes bleibt die
  Erkennung über die Uhr.
- **Neue Länge „Blitz“** (ca. 0,8 s) unter Anpassen → Animationen → Länge.
- **Gebündelt:** eine CSS- und eine JS-Datei (verkleinert auf 99 statt 208 KB), Schrift vorgeladen.
- **Messen:** Anpassen → Animationen zeigt auch die letzte Rückkehr aus einer App (ab wann flüssig, wie
  viele Ruckler) und wann webOS das nächste Mal neu startet. Alles auch in `start.log`.

### Lumen Leiste 1.2.4
- Gebündelt und verkleinert, Schrift vorgeladen.

### tvclean Update 9
- **Weniger Kaltstarts:** webOS startet den Fernseher beim Ausschalten neu, sobald er 24 h in Betrieb
  war; das Einschalten danach dauert ~20 s. tvclean setzt die Grenze auf 72 h (`REFRESH_HOURS`,
  `0` = webOS-Vorgabe), bei jedem Start neu (`init.d/50-tvclean-refresh`).
- **Home-Taste schneller (go-home):** Die Vordergrund-App kommt aus dem Verlauf des Wächters (kein
  luna-Aufruf), ein Bild jünger als 60 s wird nicht neu aufgenommen, der zuletzt funktionierende
  Aufnahme-Dienst wird zuerst gefragt, Lumen startet vor dem dauerhaften Speichern.
- Die bereinigte Konfiguration bleibt liegen, bis sich `tvclean.conf` ändert.

## 2026-11-20 – Lumen 1.7.0: schneller Start

### Lumen 1.7.0
- **Kurze Start-Animation als Standard** (ca. 0,8 s + 0,55 s Flug statt 3,5 s + 1 s). Die lange
  Version gibt es weiter unter Anpassen → Animationen → Länge.
- **Kein Warten mehr aufs Laden:** Die Startseite steht mit dem Stand vom letzten Mal sofort, die
  App-Liste wird danach im Hintergrund abgeglichen. Nur beim allerersten Start wartet Lumen höchstens 1,5 s.
- **Einschalten aus dem Standby wird nach spätestens 0,5 s bemerkt** (vorher bis zu 3 s mit altem Bild).
- Die Kaltstart-Prüfung wartet höchstens 0,3 s auf den Homebrew-Dienst (vorher 0,7 s) und läuft als
  Erstes. Web-Backend, Leiste-/Autoshot-Schalter und App-Abgleich starten erst, wenn Lumen bedienbar ist.
- **Startzeiten messen:** Anpassen → Animationen zeigt, wie lange der letzte Start bis „bedienbar“
  gedauert hat; die letzten 50 Starts stehen in `/var/lib/webosbrew/lumen/start.log`.

## 2026-11-15 – erste Veröffentlichung

| Teil | Version |
|---|---|
| Lumen | 1.6.2 (aktuell: 1.7.0) |
| Lumen Leiste | 1.2.3 |
| tvclean | Update 8 |
| Lumen Installer | 1.0 |

### Lumen 1.6.2
- Läuft auf webOS 22/23 vollständig. „Vorschau atmet“, Start- und Aufbau-Animationen und das Kippen
  zum Magic-Remote-Zeiger nutzen `transform` statt der erst ab Chromium 104 verfügbaren Einzel-Eigenschaften.
- Keine Vorgaben für Name und WLED-Adresse: Neue Fernseher starten neutral.

### Lumen 1.6
- Hintergrund wählbar: App-Farbe, sechs Lumen-Designs (Polarlicht, Tiefsee, Abendrot, Nebel, Graphit,
  Mitternacht) oder eigene Bilder, die du im Web-Backend hochlädst und verwaltest.
- Nur noch das Glas-Design; ausgewählte App größer, übrige kleiner; Vorschaukarte größer.

### Lumen Leiste 1.2.x
- Offen ist nur, was seit dem Einschalten wirklich vorne lief. Von webOS vorgeladene Apps (YouTube,
  Netflix, LG Channels …) erscheinen nicht mehr; geschlossene Apps bleiben weg, bis du sie wieder öffnest.
- Schnelleinstellungen im Design der Leiste, voll mit der Magic Remote bedienbar, Helligkeitsregler mit
  Knöpfen für 0 % und 100 %; auf LCD-Fernsehern heißt er „Helligkeit“.
- Lumen-Eintrag und Hinweiszeile aus der Source-Leiste entfernt.

### tvclean Update 8
- Der Home-Wächter schreibt mit, welche App vorne läuft (`/tmp/tvclean-foreground.log`).
- Der Home-Wächter überlebt das Ende der SSH-Sitzung, aus der er gestartet wurde (`setsid`).
- Kurzbefehl `go-settings` für die Einstellungen-Taste.

### Lumen Installer 1.0
- Pakete wählen oder ins Fenster ziehen, Name und Version werden angezeigt.
- Fernseher im Netz suchen (SSDP), SSH-Erreichbarkeit prüfen.
- Update oder Komplettinstallation auf einem neuen Fernseher (legt die tvclean-Einstellung an, startet neu).

Ältere Versionen: siehe [lumen/README.md](lumen/README.md#versionen) und [leiste/README.md](leiste/README.md#versionen).
