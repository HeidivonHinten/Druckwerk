> Historisch / entfernt in v2.10.9: DruckWerk ist nur noch für des Nutzers Anycubic-Drucker. Dieses Dokument beschreibt den alten Stand und keine aktuelle Funktion.

# Bambu Lab in der Druckarchiv-App — Herkunft, Umfang, Grenzen

Stand: 15. Dezember 2026 (v2.3 in Arbeit, kein Versionswechsel
durch diesen Strang). Nutzer nutzt die App allein; seine
Anycubic-Drucker (Kobra S1, Kobra 3 V2, i3 Mega S) und ihre
Profile sind unverändert. Keine Bambu-Cloud, kein geheimer
Schlüssel, keine neuen Berechtigungen.

## Was geht

### Slicer-Profile (assets/www/slicer.js)

Profile für **A1, A1 mini, P1S, P1P, X1 Carbon, H2D**, Düse
0,4 mm, Prozesshöhen 0,08/0,12/0,16/0,20/0,24/0,28 (0,20 als
Basis, andere Höhen daraus abgeleitet und als `derived`
markiert), Filamente PLA/PETG/ABS/TPU mit Temperaturen für
Cool Plate / Engineering Plate / High Temp Plate (PEI) /
Textured PEI Plate. Eingetragen in `SLICER_PRESETS` (slicer.js
läuft nach slicer-presets.js, vor app.js) und in die
Druckplatte mit Bettgröße (Eintrag in ha.js, weil plate.js
vor ha.js lädt; die Platten-Auswahl zeigt sie automatisch).

Bauraum (verifiziert, Herstellerangaben/Orca-Profile):
A1 256×256×256, A1 mini 180×180×180, P1S/P1P/X1C
256×256×256 (Orca-Profilhöhe 250 mm, vorne links 18×28 mm
Purge-Ausschluss), H2D 350×320×325 gesamt (eine Düse ca.
325 mm in X, beide ca. 300 mm – steht so in der App).

**Ehrliche Grenze Slicen:** In den App-Assets liegt kein
Bambu-Maschinenprofil (kein BBL-Presetpaket; `resources.zip`
enthält nur Bambu-Modell-Infos wie `printers/N2S.json` = A1,
`C12` = P1S, `O1D` = H2D und `bambu_filament_ids.json`,
`OrcaFilamentLibrary.zip` Bambu-Filamente, aber keine
Maschinen-/Prozessprofile). Die eingebettete Engine kennt die
Bambu-Keys (`machine_start_gcode`, `machine_end_gcode`,
`printable_area`, `bed_exclude_area`, AMS-/Filamentwechsel-
Keys – in der `.so` geprüft), kann aber ohne Maschinenprofil
kein sicheres Bambu-Start-/End-G-Code erzeugen. Deshalb:
Profile vollständig beschrieben und per Host-Orca geprüft
(`tests/host_slice_bambu.py`: A1/PETG 0,28, P1S/PETG 0,20,
A1 mini/PLA 0,20 – Schichten, Gramm, Bettgrenzen,
Temperaturen ok, kein Anycubic-G9111), aber **Slicen in der
App wird ehrlich blockiert** (`Bridge.sliceModel`-Hook +
`BambuLogic.sliceBlockReason`, deutsche Meldung), statt
Anycubic-G-Code für einen Bambu-Drucker auszugeben. Das
Host-Test-Maschinenprofil ist generisch und wird nicht
ausgeliefert.

Freigabe-Hook (Koordinator): BBL-Profilpaket als Asset
(`assets/orca/BBL.zip` o. ä. aus dem offenen OrcaSlicer,
AGPL-3.0) + Extraktion in `Slicer.ensureResources` +
Allowlisten/Preset-Namen in `Slicer.java` (Maschinen-,
Prozess- und Filamentnamen stehen in slicer.js:
`enginePrinter`, `processEngine`, Filament `Generic … @System`
existiert schon in der Filament-Library) + `sliceableInApp`
auf true. Vorher an echter Hardware testen (Startsequenz,
AMS, Bett-Ausschluss).

### LAN-Entwicklermodus (bambu.js + BambuClient/Logic/Store)

Protokoll-Fakten aus der Community-Doku OpenBambuAPI
(Doridian/OpenBambuAPI, MQTT-/FTPS-Doku), eigene
Implementierung, kein Code kopiert:

- MQTT über TLS, Port 8883, Benutzer `bblp`, Passwort =
  Zugangscode aus dem Drucker-Display, Topics
  `device/<Seriennummer>/request|report`, Status per
  `pushing.pushall` (Delta-Nachrichten der P1-Serie werden
  gemergt), Steuerung `print.pause|resume|stop` (QoS 1).
- Status/Fortschritt/Schicht/Restzeit/Temperaturen/Lüfter/
  AMS-Slots (Material, Farbe, Restmenge, aktiver Slot,
  externe Spule) in der Bambu-Karte der Drucker-Ansicht.
- FTPS (implizites TLS, Port 990) Upload nach `/cache`,
  Start per `print.project_file`
  (`param: Metadata/plate_1.gcode`,
  `url: file:///sdcard/cache/<datei>`, `ams_mapping`
  5er-Liste, H2D zusätzlich `ams_mapping2`, `bed_type` aus
  der Druckplatten-Wahl). Upload und Start strikt getrennt,
  Start nur nach Sicherheitscheckliste, Pause/Fortsetzen/
  Abbrechen je mit Bestätigung, **kein Auto-Retry** bei
  gesendeten Aktionen (QoS-1-Bestätigung abwarten, sonst
  „nicht nochmal tippen, Status prüfen“). Vor Upload und
  Start Statusprüfung: Läuft ein Druck, wird nichts
  gesendet/gestartet.
- Importierte `.gcode.3mf` (Bambu Studio/OrcaSlicer) direkt
  aus der Bambu-Karte sendbar. Plain `.gcode` wird in eine
  minimale `.gcode.3mf` verpackt – experimentell, steht so
  in der UI, Firmware kann sie ablehnen.
- Deutsche Anleitung in der App: LAN-Modus + Entwicklermodus
  am Drucker einschalten (Cloud/Handy-App dann aus), IP/
  Seriennummer/Zugangscode aus dem Display nur in der App
  eintragen.

**Ehrliche Grenzen LAN:** An echter Bambu-Hardware noch
ungetestet (Nutzer hat keinen Bambu-Drucker in der App
eingerichtet). FTPS kann an der TLS-Session-Reuse-Forderung
mancher Firmware scheitern (Android kann das nicht immer) –
dann deutscher Fehler mit Alternativen (SD/USB, Bambu
Studio), kein Scheinerfolg. Kamera, AMS-Filamentwechsel,
Kalibrierung und Mehrfarbdruck sind nicht enthalten.

### Zugangsdaten + TLS

IP, Seriennummer und Zugangscode liegen als ein Blob
AES-256-GCM-verschlüsselt im Android Keystore
(`BambuStore`, wie `HaStore`), werden nie angezeigt, nie
exportiert, nie geloggt (Fehlertexte scrubben sie) und
kommen in keine Sicherung. Die Oberfläche bekommt nur
„eingerichtet + Modell“. Trennen löscht Zugangsdaten,
Zertifikat-Pin und Keystore-Schlüssel.

Das selbstsignierte Drucker-Zertifikat wird per
TOFU-Pinning geprüft: Beim ersten Verbinden merkt sich die
App den SHA-256-Fingerabdruck genau dieses Druckers (nur für
die eingegebene Heimnetz-Adresse, **kein globales Trust-All**
für andere Verbindungen; gespeichert erst nach erfolgreicher
Anmeldung). Später wird ein anderes Zertifikat abgelehnt
(deutscher Fehler, Trennen + neu einrichten). Erklärt in der
App-Anleitung. Restrisiko erstes Verbinden im Heimnetz ist
damit benannt, nicht versteckt.

### Home Assistant (ha.js)

Bambu-Entitäten der Community-Integration ha-bambulab
(greghesp) werden erkannt (`print_status`, `print_progress`,
Schichten, Restzeit, Temperaturen, `task_name`, AMS-Tray-
Sensoren mit Material/Farbe/Restmenge), Status/AMS stehen
lesend in der Home-Assistant-Karte der Drucker-Ansicht, die
Diagnose zählt Bambu-Entitäten/-Geräte/AMS-Slots mit.
Steuerung/Start über HA ist bewusst nicht verdrahtet
(ungetestet) – dafür LAN-Entwicklermodus.

## Herkunft / Lizenz

- Prozess-/Filamentwerte: offene OrcaSlicer-/
  Bambu-Studio-Profile als Grundlage (AGPL-3.0), Werte in
  slicer.js zusammengefasst und als abgeleitet markiert, wo
  sie nicht 1:1 aus einem Profil stammen. Engine-Ressourcen
  und Modell-IDs aus den vorhandenen App-Assets
  (Orca-Android-Port, AGPL-3.0, siehe ORCA-ENGINE.md).
- Protokoll-Fakten: OpenBambuAPI-Doku (Community,
  Reverse-Engineering), eigene Implementierung.
- „Bambu Lab“, „Bambu Studio“ sind Marken der jeweiligen
  Inhaber; diese App ist kein offizielles Produkt. Private
  Nutzung ohne Weitergabe; bei Weitergabe AGPL-Pflichten wie
  in ORCA-ENGINE.md.

## Hooks für den Koordinator (nicht selbst geändert)

1. `index.html`: `<script src="bambu.js"></script>` vor
   `app.js` einfügen (bis dahin lädt printers.js sie lazy
   nach – funktioniert, ist aber der sauberere Weg).
2. `app.js` Slicer-Drucker-Auswahl und `library.js`
   Einstellungen-Standard-Drucker: Optionen aus
   `slicerPrinterOptions()` (slicer.js) statt der festen
   Anycubic-Liste; Bambu-Einträge sind mit „Profil, Slicen
   extern“ beschriftet. Bis dahin: Standard-Drucker über die
   Bambu-Karte setzbar, Druckplatte zeigt Bambu schon.
   Achtung Slicer-Ansicht mit Bambu-Key: ACE-Beschriftung
   müsste AMS heißen, Slice-Knopf führt zur ehrlichen
   Blockade-Meldung aus der Bridge.
3. Slicen freigeben: BBL-Asset + `Slicer.java` (siehe oben),
   danach `sliceableInApp` in slicer.js umstellen und
   Bridge-Blockade entfernen. Erst Hardware-Test.
4. Optional `library.js`: Sende-Knopf in der Import-Ansicht
   für `.gcode.3mf` → `startBambuSendFlow(gcode, cfg)`
   (printers.js) bzw. Verlauf-Typen `bambu-upload/-start/
   -pause/-resume/-stop` hübsch beschriften.
5. Kein Menü-Eintrag nötig: Bambu-Karte hängt in der
   vorhandenen Drucker-Ansicht (Seitenmenü unverändert).

## Tests

- `tests/test_bambu.js`: Profile/Bauraum/Anycubic unverändert,
  Validierung, Kommandos, Status/AMS-Mock, HA-Mock, Diagnose.
- `tests/TestBambuLogic.java`: JVM-Logik, Delta-Merge,
  FTPS-Hilfen, Pinning, Store-Krypto (Testschlüssel).
- `tests/host_slice_bambu.py`: Host-Orca-Slice A1/P1S/A1 mini.
- Context-Regressionstest (`test_no_context_in_field_init.py`)
  grün; BambuClient wird lazy erzeugt.
- `build.sh` nur um diese Tests ergänzt; kein APK-Build,
  keine Versionsänderung durch diesen Strang.
