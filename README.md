# DruckWerk

**Eine App statt vieler – für 3D-Druck auf Handy, Tablet und Windows-PC.**
*[English version below](#english)*

> **Hinweis:** DruckWerk ist ein Projekt, kein fertiges Produkt. Es kann Fehler enthalten und ist nicht für jeden Drucker getestet. Bitte erste Drucke beobachten und auf eigene Verantwortung nutzen.

DruckWerk ist aus einem einfachen Wunsch entstanden: Nicht für jeden Schritt eine andere App öffnen müssen – Modelle sortieren, finden, erstellen, slicen und drucken soll an einem Ort gehen, schnell auf dem Handy und ausführlich auf dem Desktop.

## Was DruckWerk kann

- **Bibliothek:** STL-, 3MF- und G-Code-Dateien sortieren, suchen, Favoriten, Ordner, Tags, Notizen und 3D-Vorschau.
- **Modelle finden:** Printables direkt in der App durchsuchen; MakerWorld, Thingiverse, MyMiniFactory, Cults3D, Thangs und GrabCAD über ihre offiziellen Seiten mit Anmeldung in der App und Import.
- **Modelle erstellen:** Großer Teile-Generator mit Vorlagen, Varianten und Kategorien für Zuhause, Werkstatt, Garage, Büro und mehr – plus Baukasten und Testdrucken.
- **Slicen:** Schneller Slicer mit den grundsätzlichen Einstellungen und Experten-Slicer mit allen 525 Einstellungen (Prozess, Filament, Drucker), auf Deutsch, mit echter Orca-Engine auf Android und installierter Engine auf dem Desktop.
- **Drucken:** Über Home Assistant (Status, Temperaturen, Vorheizen von Düse und Bett, Druckerkamera, Upload und Start getrennt mit einer klaren Bestätigung), über die offizielle Hersteller-App/Cloud oder per LAN/SD/USB.
- **Eigene lokale Cloud:** Handy, Tablet und PC als gegenseitige Server im Heimnetz oder Hotspot – Bibliothek, Profile und Einstellungen synchronisieren, mit PIN, ohne fremde Cloud und ohne stilles Überschreiben.
- **Für normale Menschen gebaut:** Ausgewählter Drucker heißt ausgewählter Drucker. Normalweg: Drucker wählen, Status und Temperaturen sehen, vorheizen, Kamera, drucken. Diagnose und Entitäten stehen nur in den Einstellungen.
- **Designs und Sprachen:** Original, Hell und Dunkel (echtes Schwarz), mehrere Sprachen, Deutsch vollständig, Tablet-Layout mit Seitenleiste.

## Was DruckWerk ausmacht

DruckWerk wurde in wenigen Tagen im engen Austausch mit einem echten Nutzer gebaut und an echten Druckern getestet – Fehler wurden mit Screenshots gemeldet und direkt repariert. Dabei sind Regeln entstanden, die bis heute gelten: Eine als gut befundene Ansicht bleibt unverändert, nur der genannte Teil wird geändert. Keine künstlichen Grenzen – Funktion geht vor Größe. Ehrliche Grenzen statt vorgetäuschter Funktionen. Keine Hersteller-Cloud-Secrets in der App, keine Tokens im Code.

## Das ursprüngliche Ziel – und die Erkenntnis

Das ursprüngliche Ziel war eine einzige, maximale App für **alle** Drucker und alle Anbindungen: alle Marken, alle Slicer, sogar eine eingebaute KI, die Teile aus Beschreibungen erstellt.

Die Erkenntnis nach dem Bauen: **Ohne jeden Drucker selbst testen zu können, kann man niemals alle Drucker zuverlässig unterstützen.** Ungetestete Fremddrucker bedeuten Fehler bei anderen Menschen. Deshalb wurde DruckWerk zuerst ehrlich auf die Drucker reduziert, die wirklich getestet werden konnten (Anycubic Kobra S1 Combo und Kobra 3 V2 über Home Assistant), und die KI wurde entfernt, weil sie auf dem Handy hing – ersetzt durch eine extrem große Teile-Bibliothek.

Genau deshalb gehört DruckWerk jetzt der Community: **Bitte helft mit, daraus etwas zu machen, das am Ende für alle Drucker läuft.** Wer einen anderen Drucker hat, kann ihn testen, Profile und Anbindungen beitragen und Fehler mit Screenshots melden. So wächst DruckWerk ehrlich – getestet statt geraten.

## Downloads

- [Aktuelle Version: DruckWerk 2.10.17 / Desktop 1.8.16](https://github.com/HeidivonHinten/Druckwerk/releases/tag/v2.10.17)
- [Alle Frühversionen](https://github.com/HeidivonHinten/Druckwerk/releases/tag/Fr%C3%BChversionen) – unfertige Entwicklungsstände von v1.2.1 bis v2.10.17, Nutzung auf eigene Verantwortung. Reihenfolge und Inhalt aller Etappen stehen in [HISTORY.md](HISTORY.md). 

## Stand und Historie

- Aktuell: Android 2.10.17, Windows-Desktop 1.8.16 (persönliche Anycubic-Max-App, Seitenaufbau als perfekt befunden).
- Frühere Etappen mit KI und allen Druckern sind als Releases dokumentiert (siehe `HISTORY.md`), damit gute Ideen nicht verloren gehen.
- Bekannte Grenzen stehen offen in `ROADMAP.md`.

## Mitmachen

Siehe `CONTRIBUTING.md`. Besonders gesucht: Tester und Profile für andere Druckermarken, Anbindungen (Moonraker, OctoPrint, PrusaLink, Bambu LAN), Übersetzungen und Fehlerberichte mit Screenshot, Drucker und Version.

## Lizenz

AGPL-3.0 (siehe `LICENSE`), wegen der Orca-Engine. DruckWerk ist kein offizielles Produkt von Anycubic, Bambu Lab oder anderen Herstellern; Markennamen gehören ihren Eigentümern.

---

## English

**One app instead of many – for 3D printing on phone, tablet and Windows PC.**

> **Note:** DruckWerk is a project, not a finished product. It may contain bugs and is not tested with every printer. Please watch first prints and use it at your own responsibility.

DruckWerk started from a simple wish: stop opening a different app for every step. Organize, find, create, slice and print models in one place – fast on the phone, detailed on the desktop.

### What it can do

- **Library:** Organize STL, 3MF and G-code files with search, favorites, folders, tags, notes and 3D preview.
- **Find models:** Search Printables directly in the app; MakerWorld, Thingiverse, MyMiniFactory, Cults3D, Thangs and GrabCAD via their official pages with in-app sign-in and import.
- **Create models:** A large part generator with templates, variants and categories for home, workshop, garage and office, plus a building-block editor and test prints.
- **Slice:** A quick slicer with the essential settings and an expert slicer with all 525 settings (process, filament, printer), using the real Orca engine on Android and an installed engine on desktop.
- **Print:** Via Home Assistant (status, temperatures, nozzle and bed preheat, printer camera, upload and start kept separate with one clear confirmation), via the official vendor app/cloud, or LAN/SD/USB.
- **Your own local cloud:** Phone, tablet and PC serve each other on your home network or hotspot – sync library, profiles and settings with a PIN, no third-party cloud, no silent overwrites.
- **Built for normal people:** The selected printer is the selected printer. Normal path: pick printer, see status and temperatures, preheat, camera, print. Diagnostics live in settings only.
- **Themes and languages:** Original, Light and Dark (true black), several languages, tablet layout with sidebar.

### What makes it special

DruckWerk was built in a few days in close exchange with a real user and tested on real printers – bugs were reported with screenshots and fixed directly. Rules from that process still hold: a view that works stays unchanged, only the named part changes. No artificial limits – function before size. Honest limits instead of pretend features. No vendor cloud secrets in the app, no tokens in the code.

### The original goal – and the lesson

The original goal was one maximum app for **all** printers and integrations: every brand, every slicer, even a built-in AI that creates parts from descriptions.

The lesson after building it: **without being able to test every printer yourself, you can never reliably support all of them.** Untested third-party printers mean bugs for other people. So DruckWerk was first honestly reduced to the printers that could really be tested (Anycubic Kobra S1 Combo and Kobra 3 V2 via Home Assistant), and the AI was removed because it hung on the phone – replaced by a very large part library.

That is exactly why DruckWerk now belongs to the community: **please help turn it into something that eventually runs with every printer.** If you own another printer, test it, contribute profiles and integrations, and report bugs with screenshots. That is how DruckWerk grows honestly – tested, not guessed.

### Status and history

- Current: Android 2.10.17, Windows desktop 1.8.16.
- Earlier stages with AI and all printers are documented as releases (see `HISTORY.md`) so good ideas are not lost.
- Known limits are listed openly in `ROADMAP.md`.

### Contributing

See `CONTRIBUTING.md`. Especially wanted: testers and profiles for other printer brands, integrations (Moonraker, OctoPrint, PrusaLink, Bambu LAN), translations and bug reports with screenshot, printer and version.

### License

AGPL-3.0 (see `LICENSE`), because of the Orca engine. DruckWerk is not an official product of Anycubic, Bambu Lab or any other vendor; trademarks belong to their owners.
