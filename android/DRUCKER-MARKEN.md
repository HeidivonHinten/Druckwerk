> Historisch / entfernt in v2.10.9: DruckWerk ist nur noch für des Nutzers Anycubic-Drucker. Dieses Dokument beschreibt den alten Stand und keine aktuelle Funktion.

# Weitere Drucker: Profile, Verbindungen, ohne Home Assistant

Stand: v2.4 in Arbeit. G-Code bleibt immer der universelle Weg.
Anycubic S1/K3 V2/i3 und Bambu (siehe `BAMBU.md`) sind unverändert.

## Ohne Home Assistant (des Nutzers Frage)

Die App ist ohne Home Assistant und ohne Konto vollständig nutzbar.
In der Drucker-Ansicht steht oben „Wie druckst du?“ mit fünf Wegen
(Home Assistant / direkt im Heimnetz / Hersteller-App-Cloud-Weg /
G-Code auf SD-Karte-USB / nur slicen). Auswahl wird gespeichert
(store `druckweg`), ist jederzeit änderbar, kein Weg wird erzwungen.
Ohne HA-Wahl/-Einrichtung ist die Home-Assistant-Karte eingeklappt
(keine nervenden Hinweise); ACE/AMS dann über LAN oder manuell im
Slicer – ohne HA gibt es ehrlich keine ACE-Statusanzeige aus der Cloud.

Kernfunktionen ohne HA/Konto: Bibliothek, Import, Generator, Slicer
alle Profile, Druckplatte, G-Code-Vorschau, Filament, Verlauf,
Sicherung (ohne Zugangsdaten), Handbuch, lokaler Server
(standardmäßig aus). Drucken ohne HA: direkte LAN-Verbindungen
(Anycubic LAN, Bambu LAN, Moonraker, OctoPrint, PrusaLink) mit
Status/Upload/Start/Pause/Abbrechen + Sicherheitscheckliste,
Anycubic-Cloud-Weg über die offizielle App, G-Code speichern/teilen
mit sicherem Dateinamen.

## Profile (`assets/www/printer-profiles.js`)

34 Modelle + „Generischer FDM-Drucker“ (Bauraum/Düse 0,25/0,4/0,6/0,8/
Flavor Marlin-Klipper-RepRap/Verbindung einstellbar, store
`genericFdmProfile`). Pro Drucker: verifizierter Bauraum, Düse 0,4,
Filamente PLA/PETG/ABS/TPU, Prozesshöhen 0,08–0,28, Druckplatte aus
dem Profil (`PLATE_PRINTERS`), Datenformat wie `SLICER_PRESETS`
(selbst-registrierend, überschreibt Anycubic/Bambu nie).

**Ehrliche Grenze wie bei Bambu:** In den App-Assets liegt nur das
Anycubic-Maschinenprofilpaket. Ohne Maschinenprofil der Marke wäre
In-App-G-Code falsch (falsche Start-/End-Sequenz, Bett-Ausschlüsse,
Kalibrierung) – deshalb sind alle diese Profile
`sliceableInApp: false` mit deutschem Grund („extern slicen,
G-Code importieren“). Klipper-Profile nennen `PRINT_START`/
`PRINT_END` nur mit Makro-Warnung; Marlin/RepRap erfinden keine
Start-Sequenz (generische Sequenzen stehen nur im generischen
Profil). Freigabe für In-App-Slicen = Profilpaket der Marke als
Asset + Allowlist in `Slicer.java` + Slice-Blockade entfernen
(Hook unten). Achtung: `Slicer.java` fällt bei unbekanntem
`printerKey` sonst auf das Kobra-S1-Profil zurück – die
Bridge-Blockade (Hook) ist deshalb Pflicht, nicht Kosmetik.

| Modell | Bauraum (mm) | Flavor | Verbindung in der App |
|---|---|---|---|
| Prusa MK4 / MK4S | 250×210×220 | marlin | PrusaLink |
| Prusa MINI / MINI+ | 180×180×180 | marlin | PrusaLink |
| Prusa XL | 360×360×360 | marlin | PrusaLink |
| Creality Ender-3 V3 | 220×220×250 | klipper | G-Code SD/USB |
| Creality Ender-3 V3 KE | 220×220×240 | klipper | G-Code SD/USB |
| Creality Ender-3 V3 SE | 220×220×250 | marlin | OctoPrint |
| Creality Ender-3 V3 Plus | 300×300×330 | klipper | G-Code SD/USB |
| Creality K1 | 220×220×250 | klipper | G-Code SD/USB |
| Creality K1C | 220×220×250 | klipper | G-Code SD/USB |
| Creality K1 Max | 300×300×300 | klipper | G-Code SD/USB |
| Elegoo Neptune 4 / 4 Pro | 225×225×265 | klipper | Moonraker |
| Elegoo Neptune 4 Plus | 320×320×385 | klipper | Moonraker |
| Elegoo Neptune 4 Max | 420×420×480 | klipper | Moonraker |
| Elegoo Neptune 3 Pro | 225×225×280 | marlin | OctoPrint |
| Flashforge Adventurer 5M | 220×220×220 | klipper | G-Code SD/USB |
| Flashforge Adventurer 5M Pro | 220×220×220 | klipper | G-Code SD/USB |
| Flashforge Adventurer 3 | 150×150×150 | marlin | G-Code SD/USB |
| Qidi Q1 Pro | 245×245×240 | klipper | Moonraker |
| Qidi X-Plus 3 | 280×280×270 | klipper | Moonraker |
| Qidi X-Max 3 | 325×325×315 | klipper | Moonraker |
| Qidi X-Smart 3 | 175×180×170 | klipper | Moonraker |
| Snapmaker Artisan | 400×400×400 | marlin | G-Code SD/USB |
| Snapmaker J1 | 300×200×200 | marlin | G-Code SD/USB |
| Snapmaker 2.0 A350 | 320×350×325 | marlin | G-Code SD/USB |
| Snapmaker 2.0 A250 | 230×250×230 | marlin | G-Code SD/USB |
| Sovol SV06 | 220×220×250 | marlin | OctoPrint |
| Sovol SV06 Plus | 300×300×340 | marlin | OctoPrint |
| Sovol SV07 | 220×220×250 | klipper | Moonraker |
| Sovol SV08 | 350×350×345 | klipper | Moonraker |
| Voron 2.4 (250) | 250×250×225 | klipper | Moonraker |
| Voron 2.4 (300) | 300×300×275 | klipper | Moonraker |
| Voron 2.4 (350) | 350×350×325 | klipper | Moonraker |
| Voron Trident (300) | 300×300×250 | klipper | Moonraker |
| Klipper-Drucker (generisch) | 235×235×250 | klipper | Moonraker |

Ehrliche Modell-Hinweise stehen am Profil (`note`/`connectionNote`):
Creality-Klipper und Flashforge haben Moonraker ab Werk nicht offen
(kein direktes Senden versprochen, G-Code/HA/Hersteller-App),
Elegoo Neptune 4 Moonraker über Port 80 statt 7125, Neptune 4 Max
Bett max. ~85 °C, Adventurer 3 Düse max. ~240 °C (ABS-Warnung),
Snapmaker Doppeldüse/Module (Artisan gemeinsam schmaler, J1
Copy/Mirror schmaler), Voron-Höhen wie Orca-Profil.

## Quelle / Lizenz

Profil-Grundlage sind die offenen OrcaSlicer-Druckerprofile
(OrcaSlicer, AGPL-3.0; Marken-Ordner im Host-Orca unter
`resources/profiles/`), Bauraum zusätzlich gegen Herstellerangaben
geprüft. Übernommen sind nur Fakten (Bauraum, Düse, Flavor,
Verbindungsweg) und generische Prozess-/Filamentwerte im gleichen
Format wie die Bambu-Profile – kein kopiertes Maschinenprofil,
keine Hersteller-Start-Sequenzen. Verbindungs-APIs nach öffentlicher
Doku: Moonraker (GPL-3.0, Doku-Fakten), OctoPrint REST-API
(AGPL-3.0, Doku-Fakten), PrusaLink v1-OpenAPI (Doku-Fakten).
Implementierung ist eigenständig (`PrinterLinkLogic.java`,
`MoonrakerClient.java`, `OctoPrintClient.java` inkl.
`PrusaLinkClient`).

## Verbindungen (wirklich eingebaut)

- **Home Assistant, alle Marken lesend** (`ha.js`): Entitäten von
  Prusa, Creality, Elegoo, Flashforge, Qidi, Snapmaker, Sovol,
  Voron, OctoPrint, Klipper/Moonraker werden erkannt (Anycubic/Bambu
  eigene Abschnitte, keine Doppelzählung), Status/Temperaturen/
  Fortschritt/Restzeit/Schicht/Datei in der HA-Karte, Diagnose zählt
  Marken + Geräte + Entitäten. Steuern/Start für diese Marken läuft
  direkt (unten) oder per G-Code, nicht über ungeprüfte HA-Buttons.
- **Klipper/Moonraker lokal** (Port 7125, Neptune 4: 80): Status,
  Kamera-Standbild wenn Moonraker eine kennt, Upload (Multipart,
  `print=false`), Start/Pause/Fortsetzen/Abbrechen strikt getrennt,
  Start nur nach Sicherheitscheckliste, Busy-Check vor Upload/Start,
  optionaler API-Schlüssel nur Keystore. IP/Port in der App, nur
  Heimnetz-Adressen.
- **OctoPrint lokal** (Port 5000, OctoPi oft 80): Status, Upload
  (`select=false, print=false`), Start (auswählen + starten)/
  Pause/Fortsetzen/Abbrechen mit Checkliste. API-Schlüssel Pflicht,
  nur App/Keystore, nie loggen/exportieren/anzeigen.
- **PrusaLink lokal** (Port 80): sauber machbar und eingebaut –
  HTTP Digest Auth (MD5, RFC 7616; MD5-sess/SHA-256 ehrlich nicht
  unterstützt), Benutzer meist `maker`, Passwort nur Keystore.
  Status, Upload per PUT (`Print-After-Upload:?0`, gleichnamige
  Datei wird ersetzt – steht in der Bestätigung), Start/Pause/
  Fortsetzen/Abbrechen über Job-ID, alles getrennt mit Checkliste.
  Digest-Challenge wird nur bei Lesezugriffen neu gelernt; Aktionen
  werden genau einmal gesendet, kein Auto-Retry.
- **Generisch immer:** G-Code speichern/teilen/SD-Karte/USB in der
  Drucker-Ansicht erklärt, sicherer Dateiname (Umlaute ausgeschrieben,
  nur `A–Z a–z 0–9 . _ -`, max. 60 Zeichen Basis; `.gcode.3mf` wird
  für diese Wege abgelehnt bzw. zu `.gcode`).

Gemeinsam: keine Hersteller-Clouds mit geheimen Schlüsseln, keine
neuen Berechtigungen, kein Auto-Retry bei gesendeten Aktionen,
Trennen löscht die Zugangsdaten (Keystore-Eintrag; ohne Einträge
auch der Keystore-Schlüssel). Zugangsdaten kommen nie an die
Oberfläche zurück (Konfig-JSON enthält nur `configured` + Port),
stehen in keinem Log/Export/Backup und werden in Fehlertexten
geschrubbt. An echter Fremd-Hardware ist das noch ungetestet
(Mock-Tests + Host-Slice, siehe Tests).

## UI (`printers.js`)

„Wie druckst du?“ oben, danach Anycubic/Bambu/HA (HA ggf.
eingeklappt), „Weitere Drucker“ mit Marken-Karten (Modell, Bauraum,
„Profil, Slicen extern“, Verbindungsweg, Standard-Drucker setzen),
Generisch-Formular, Verbindungs-Karten Moonraker/OctoPrint/PrusaLink
mit deutscher Kurzanleitung, Status, Kamera (Moonraker), Upload
importierter G-Code-Dateien, Start mit Checkliste, Trennen mit
Bestätigung; danach G-Code-universell-Karte und i3-Karte.
`printer-profiles.js` wird bis zum index.html-Hook lazy geladen
(wie `bambu.js`).

## Tests

- `node tests/test_printer_profiles.js`: Marken/Bauraum/Presets,
  Anycubic unverändert, Bambu nicht doppelt, `validateValues`,
  Generisch-Validierung, sicherer Dateiname, Ersteinrichtung/Wege +
  Kernfunktionen ohne HA, HA-Marken-Mocks + Diagnose-Zählung.
- `tests/TestPrinterLinkLogic.java` (JVM, in `build.sh`): Mock-Status
  Moonraker/OctoPrint/PrusaLink, Steuerungs-/Upload-Pfade, Digest-
  Testvektor RFC 7616, Validierung, Scrub, AES-GCM-Testschlüssel.
- Host-Slice ad-hoc (generisches Test-Maschinenprofil wie
  `tests/host_slice_bambu.py`, nicht ausgeliefert): Prusa MK4 PETG
  0,20 → 161 Schichten/35,5 g; Creality K1 PLA 0,28 → 116/37,7 g;
  Generisch PETG 0,28 → 116/37,0 g; alle >1 MB, kein G9111, XY im
  Bett. Das prüft Prozess-/Filamentwerte, ersetzt kein
  Maschinenprofil in der App.
- Context-Regressionstest (`test_no_context_in_field_init.py`) grün;
  Java-Gesamt-Compile grün. Kein APK-Build in diesem Strang.

## Hooks für den Koordinator (exakt)

1. `index.html`: `<script src="printer-profiles.js"></script>` nach
   `ha.js`, vor `app.js` (dann existieren `SLICER_PRESETS` +
   `PLATE_PRINTERS`; Lazy-Load in `printers.js` wird dann überflüssig,
   schadet aber nicht).
2. `slicer.js`: `printerProfileOptions()` in `slicerPrinterOptions()`
   aufnehmen (liefert `[key, label]` wie Bambu) und Profil-Keys in
   der Slice-Blockade wie Bambu behandeln (`sliceableInApp: false` +
   `sliceBlockReason` stehen schon im Preset).
3. `app.js`: Slicer-Dropdown-Quelle auf `slicerPrinterOptions()`
   umstellen (statt fest verdrahtet), unbekannter Key nicht still
   auf `s1` fallen lassen, wenn es ein Profil-Key ist.
4. `library.js` (Einstellungen): Standard-Drucker-Auswahl um
   `printerProfileOptions()` erweitern (statt fest `[s1,k3v2,i3]`)
   und „Wie druckst du?“-Auswahl dort anbieten
   (`printPathChoices()`/`printPathSectionHtml()`/
   `setPrintPathChoice()` aus `printers.js` wiederverwenden).
5. `Bridge.java` `sliceModel`: Slice-Blockade für Profil-Keys
   analog Bambu (eine Prüfung mit `isPrinterProfileKey`-Liste aus
   `printer-profiles.js`; Liste ggf. als Java-Konstante spiegeln),
   sonst fällt `Slicer.java` auf das S1-Profil zurück = falscher
   G-Code. In diesem Strang bewusst nicht eingebaut (Bridge nur
   Client-Hooks).
6. `manual.js`: Kapitel „Ohne Home Assistant drucken“ (Koordinator)
   + „Weitere Drucker“ (Profile extern slicen, Moonraker/OctoPrint/
   PrusaLink einrichten, G-Code SD/USB, sicherer Dateiname).
7. In-App-Slicen für eine Marke freigeben erst mit: Profilpaket als
   Asset + Allowlist in `Slicer.java` + Blockade für diese Keys
   entfernen + Host-/Gerätetest.
