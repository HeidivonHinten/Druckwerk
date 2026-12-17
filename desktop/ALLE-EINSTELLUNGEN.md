# Alle Einstellungen und Slicer wählen

Stand: DruckWerk Desktop 1.2.1

## Ehrliche Zählung

Der Expertenkatalog wird aus den mitgelieferten Anycubic/Orca-Engine-Profilen
generiert (`tools/generate-settings-catalog.py`, AGPL-Quellen in der Android-App):

- Prozess: 300 Einstellungen
- Filament: 116 Einstellungen
- Drucker: 109 Einstellungen
- **Gesamt: 525 Einstellungen**

Metadaten wie Name, Vererbung, Kompatibilitätslisten und interne IDs zählen nicht mit.
Die Standardansicht zeigt weiterhin 115 Schnell-Einstellungen; der Expertenmodus zeigt alle 525.

Gemeinsame Datei Desktop + Android:
`src/renderer/shared/settings-catalog.js` bzw. Android `assets/www/settings-catalog.js`.

## Reiter „Slicer wählen“

Nachgebildete Bedienung in DruckWerk, keine eingebetteten Originalfenster und
keine fremden Logos/Assets:

- Orca-Familie mit Reitern Qualität/Stärke/Geschwindigkeit/Stützen/
  Multimaterial/Sonstiges: Anycubic Slicer Next, Bambu Studio, OrcaSlicer,
  Creality Print, Elegoo Slicer, Qidi Studio, Snapmaker Orca, Orca-Flashforge.
- PrusaSlicer: Bereiche Druckeinstellungen/Filament/Drucker über dieselben
  Prozess-/Filament-/Drucker-Kategorien.
- UltiMaker Cura: Kategorie-Namen in der Auswahl; Einstellungen laufen über
  dieselbe Orca-Engine-Pipeline, deshalb sind Cura-spezifische Spezialkeys
  nicht 1:1 enthalten. „Im Original öffnen“ übergibt die Datei an Cura.

Alle Auswahl-Slicer haben in DruckWerk: Drucker/Filament/Modell, Druckplatte,
Suche, Gruppen, Expertenmodus, geänderte Werte, Zurücksetzen, Mein Profil,
JSON-Export, Slice-Knopf und „Im Original öffnen“. Installationsstatus kommt
aus dem Bereich „Original-Slicer“.

## Pipeline

Geänderte Expertenwerte werden getrennt als Prozess-, Filament- und
Drucker-Werte an die Orca-Engine gegeben. Die Desktop-Pipeline erzeugt
vollständige Profile aus Katalog-Defaults plus Nutzerwerten (`from=user`),
damit die echte Engine sie annimmt. Leere/`nil`-Defaults werden ausgelassen.

Verifiziert mit Host-Orca: Slice mit `seam_position=back`,
`pressure_advance=0.056` und `z_offset=0.02` erzeugt G-Code und die Werte
stehen im Ergebnis.
