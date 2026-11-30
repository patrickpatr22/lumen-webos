# Lumen – ein neues Hauptmenü für gerootete LG-Fernseher

[![Neueste Version](https://img.shields.io/github/v/release/patrickpatr22/lumen-webos?label=Version)](https://github.com/patrickpatr22/lumen-webos/releases/latest)
![webOS 22+](https://img.shields.io/badge/webOS-22%2B-a50034)
![Root nötig](https://img.shields.io/badge/Root-n%C3%B6tig-orange)
![Gebaut mit Claude Code](https://img.shields.io/badge/gebaut%20mit-Claude%20Code-d97757)
[![Lizenz: MIT](https://img.shields.io/badge/Lizenz-MIT-blue)](LICENSE)

Lumen ersetzt den Startbildschirm von webOS durch ein ruhiges, eigenes Hauptmenü: dein Bild
bildschirmfüllend, darauf eine matte Glasleiste mit weißen App-Logos. Keine Werbung, keine
Empfehlungs-Kacheln, keine Konten. Dazu gibt es eine Leiste über dem laufenden Bild für die
Source-Taste, eigene Schnelleinstellungen für die Zahnrad-Taste und ein kleines Windows-Programm,
das alles mit ein paar Klicks auf den Fernseher bringt.

![Lumen-Hauptmenü](docs/images/hauptmenue.jpg)

> [!NOTE]
> **Ein Hobbyprojekt, komplett mit KI gebaut.** Lumen ist ein privates Hobbyprojekt von mir.
> Der gesamte Code, das Design, die Grafiken, der Installer und die Anleitungen sind mit
> **Claude** entstanden, der KI von Anthropic (über [Claude Code](https://claude.com/claude-code)),
> nach meinen einfachen Prompts: Ich habe beschrieben, was ich möchte, auf meinem Fernseher
> getestet und Rückmeldung gegeben. Es ist kein offizielles LG-Produkt und kommt ohne
> Support-Versprechen – Nutzung auf eigene Gefahr.

> [!IMPORTANT]
> **Der Fernseher muss gerootet sein** (Homebrew Channel mit „Root status: ok“). Lumen rootet
> nicht selbst. Ob deiner sich rooten lässt, hängt von der genauen Firmware ab – vorher auf
> [CanI.RootMy.TV](https://cani.rootmy.tv/) nachsehen und **keine Firmware-Updates** einspielen.

## Was Lumen kann

- **Hauptmenü** mit deinem Hintergrundbild (drei eingebaute Bilder, sechs Designs oder eigene
  Fotos), Uhr, Leiste unten oder links mit 4–8 Apps und „Alle Apps“ als Raster.
- **Weiße Logos** automatisch aus den App-Symbolen, gestochen scharf auf dem 4K-Bild – pro App
  wahlweise farbig oder ein eigenes Logo.
- **Eingänge** (HDMI 1–4) mit eigenen Namen und Symbolen, verbundene Geräte mit Punkt.
- **Source-Taste:** Leiste über dem laufenden Bild – Eingang wechseln, offene Apps wechseln oder
  schließen, ohne die laufende App zu verlassen.
- **Zahnrad-Taste:** eigene Schnelleinstellungen – Helligkeit als Regler, Bild- und Klangmodus,
  Augenschonend, Audioausgabe, Schlummerfunktion, Bildschirm aus, Multi View.
- **Home-Taste:** sofort zurück ins Hauptmenü, genau wie du es verlassen hast.
- **Alles im selben Glas-Design:** Einstellungen, App-Menü und Dialoge mit weichgezeichnetem
  Hintergrund; über laufendem Video ein helles Milchglas.
- **Optional:** WLED-LED-Streifen leuchten in der Farbe der gewählten App · Web-Backend zum
  Hochladen eigener Hintergründe und Logos vom Handy oder PC · Bildschirmschoner gegen Einbrennen.
- **tvclean** sperrt Werbung, Tracking und Firmware-Updates und blendet ungenutzte Apps aus –
  alles umkehrbar.
- Sparsam gebaut (nur CSS-Bewegung, kein WebGL), damit es auch auf dem Fernseher flüssig läuft.

| Source-Leiste über dem Bild | Schnelleinstellungen |
|---|---|
| ![Source-Leiste](docs/images/source-leiste.jpg) | ![Schnelleinstellungen](docs/images/schnelleinstellungen.jpg) |
| **Einstellungen („Anpassen“)** | **Web-Backend im Browser** |
| ![Einstellungen](docs/images/einstellungen-hintergrund.jpg) | ![Web-Backend](docs/images/web-backend-hintergrund.jpg) |

![Hintergründe: drei Bilder und drei der sechs Designs](docs/images/hintergruende.jpg)

<sub>Die Bilder zeigen Platzhalter-Apps statt echter App-Logos.</sub>

## Download

Alles liegt unter **[Releases](https://github.com/patrickpatr22/lumen-webos/releases/latest)**:

| Datei | Wofür |
|---|---|
| **`Lumen-Komplett.zip`** | **Für die Erstinstallation:** Installer, alle Pakete und die Anleitung in einem Ordner |
| `ANLEITUNG.txt` | Schritt-für-Schritt-Anleitung zum Lesen vorab (liegt auch im ZIP) |
| `Lumen-Installer.exe` | nur der Windows-Installer |
| `lumen.ipk` · `lumen-leiste.ipk` · `tvclean-update12.zip` | einzelne Pakete für Updates oder andere Installationsprogramme |

## Installation in Kürze

1. **Kompatibilität prüfen** (unten) und den Fernseher rooten – Anleitungen auf
   [webosbrew.org](https://www.webosbrew.org/rooting).
2. Im **Homebrew Channel → Einstellungen**: „Root status: ok“ prüfen und **SSH Server** einschalten.
3. **`Lumen-Komplett.zip`** herunterladen, entpacken, **`Lumen-Installer.exe`** starten.
4. „Neuer Fernseher – Komplettinstallation“ → **Fernseher suchen** → **Auf den Fernseher installieren**.
   Im schwarzen Fenster zweimal das Root-Passwort eingeben (Standard: `alpine`).
5. Nach dem Neustart am Fernseher den **Einschaltbildschirm auf „Home“** stellen und mit
   **LG Input Hook** (aus dem Homebrew Channel) die Tasten Home, Source und Zahnrad belegen.

Ohne Windows (macOS, Linux) geht es mit dem
[webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) oder per SSH von Hand.

**Ausführlich:** [ANLEITUNG.txt](docs/ANLEITUNG.txt) (was zu beachten ist, was am Fernseher zu tun
ist, welche Programme gehen, Kompatibilität, Hilfe bei Problemen) · [Installation](docs/INSTALLATION.md)
(mit allen Befehlen).

## Kompatibilität

| | Fernseher / webOS-Version |
|---|---|
| ✅ **getestet** | **LG OLED55B39LA** (OLED B3, 2023) mit **webOS 25** (Firmware 33.31.75), gerootet |
| 🟢 **sehr wahrscheinlich** | andere Größen der OLED-B3-Serie mit webOS 25 |
| 🟡 **wahrscheinlich** | LG-Fernseher mit **webOS 22, 23, 24 oder 25** (meist Modelljahre 2022–2025: OLED B2/C2/G2, A3/B3/C3/G3, B4/C4/G4, B5/C5/G5, QNED, NanoCell, UHD) – **wenn sie sich rooten lassen** |
| ❔ **unklar** | LG Smart Monitore und StanbyME mit webOS 22+, Fernseher anderer Marken mit webOS Hub |
| 🔴 **nicht** | webOS 6 und älter (meist 2021 und früher: OLED C1/B1, CX/BX, C9 …) – die eingebaute Browser-Engine ist zu alt · Fernseher, die sich nicht rooten lassen |

Maßgeblich ist die webOS-Version, die gerade auf dem Fernseher läuft (Einstellungen →
„TV-Informationen“), nicht das Kaufjahr. Alle Details zu Software, Systemdiensten und Hardware:
**[docs/KOMPATIBILITAET.md](docs/KOMPATIBILITAET.md)**.

Lumen auf einem anderen Fernseher ausprobiert? Ein
[Issue](https://github.com/patrickpatr22/lumen-webos/issues) mit Modell, webOS-Version und was
(nicht) geht hilft allen.

## Gut zu wissen

- Rooten und Eingriffe ins System geschehen **auf eigene Gefahr**.
- **Keine Firmware-Updates** installieren und die **LG-Developer-Mode-App nicht** installieren,
  solange der Fernseher gerootet ist – beides kann den Root-Zugang kosten. tvclean sperrt die Updates.
- Deine Einstellungen bleiben bei Updates erhalten. Entfernen geht jederzeit (siehe Anleitung),
  ein Werksreset setzt ohnehin alles zurück.
- Die Oberfläche ist auf Deutsch.
- Lumen hat nichts mit LG Electronics zu tun. „LG“, „webOS“ und „Magic Remote“ sind Marken von
  LG Electronics.

## Dokumentation

- [ANLEITUNG.txt](docs/ANLEITUNG.txt) – die Anleitung für Einsteiger
- [Installation](docs/INSTALLATION.md) – Installer, Dev Manager, SSH-Befehle, Tastenbelegung, Entfernen
- [Kompatibilität](docs/KOMPATIBILITAET.md) – webOS-Versionen, Fernseher, Systemdienste
- [Änderungen](CHANGELOG.md) – was sich in welcher Version getan hat
- Einzelheiten je Teil: [Lumen](lumen/README.md) · [Lumen Leiste](leiste/README.md) ·
  [tvclean](tvclean/README.md) · [Installer](installer/README.md)
- [Entwicklung](docs/ENTWICKLUNG.md) – Aufbau, Bauen, Tests

## English summary

Lumen is a calm, custom home screen for **rooted** LG webOS TVs (Homebrew Channel required): your
picture full-screen with a frosted-glass dock of white app logos. It comes with an overlay bar for
the Source key (switch inputs, switch or close running apps), a quick-settings panel for the
Settings key, root scripts that replace the webOS home screen and block ads, tracking and firmware
updates, and a small Windows installer. Tested on an LG OLED55B39LA running webOS 25; expected to
work on webOS 22 and newer if the TV can be rooted. webOS 6 and older are not supported. The UI is
German only.

This is a personal hobby project. All code, design, graphics, the installer and the docs were
written by **Claude** (Anthropic's AI, via Claude Code) from my simple prompts. Not affiliated
with LG. Use at your own risk.

## Lizenz

[MIT](LICENSE). Schrift: Inter (SIL Open Font License).
