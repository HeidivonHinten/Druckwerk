> Historisch / entfernt in v2.10.9: DruckWerk ist nur noch für des Nutzers Anycubic-Drucker. Dieses Dokument beschreibt den alten Stand und keine aktuelle Funktion.

# DruckWerk Katalog: Drucker und Filamente

Stand: Desktop 1.3.0 / Android 2.5.3. Gemeinsame Datei
`catalog.js` (Desktop `src/renderer/shared/`, Android
`assets/www/`, identisch).

## Ehrliche Zahlen

- **236 Druckermodelle**: 44 bisherige Profile (Anycubic 3,
  Bambu Lab 6, weitere Marken 34, generischer FDM 1) plus
  **192 neue Katalogmodelle**, zusammen über 50 Marken.
- Je Modell **5 Düsen-Varianten** (0,2 / 0,25 / 0,4 / 0,6 /
  0,8 mm) als abgeleitete Auswahl – das sind keine 1.180
  eigenen Herstellerprofile, Linienbreiten skalieren mit.
- **249 Filamentprofile**: **44 Typen** (PLA … PEEK/PEKK/PEI)
  als generische Profile plus Markenprodukte von
  **36 Marken** (inkl. „Generisch“), u. a. Anycubic,
  Bambu Lab, Prusament, eSUN, Polymaker, Sunlu, Overture,
  Elegoo, Creality, Flashforge, Qidi, Snapmaker, Hatchbox,
  MatterHackers, Fiberlogy, Extrudr, Fillamentum, BASF
  Ultrafuse, 3DXTech.
- Suche und Filter: Drucker nach Name/Marke/Mindest-Bauraum,
  Filament nach Name/Typ/Marke/max. Düsentemperatur.
  Favoriten und eigene Drucker/Filamente werden lokal
  gespeichert (keine Cloud, kein Konto).

## Markierung (ehrlich)

- **engine** – echtes Maschinenprofil in der App
  (Anycubic Kobra S1 Combo, Kobra 3 V2, i3 Mega S).
  Nur diese slicen auf dem Handy mit der eingebauten Engine.
- **profil** – offenes Orca-/Bambu-/Prusa-Profil als
  Grundlage (bisherige 44). Desktop slicet über die
  installierte Orca-Engine, Handy blockiert ehrlich.
- **abgeleitet** – Katalogeintrag: Marke/Modell/Bauraum/
  Flavor bekannt, Prozess- und Filamentwerte generisch
  abgeleitet. Desktop slicet mit abgeleitetem
  Maschinenprofil über die installierte Engine;
  Startsequenz und Temperaturen vor dem ersten Druck
  prüfen. Handy: Profil/Druckplatte nutzbar, Slicen am
  PC/extern, G-Code importieren.
- **eigen** – selbst angelegter Drucker/das eigene Filament.
- Filament-Markenprodukte ohne offenes Markenprofil sind
  aus den Typ-Startwerten abgeleitet („abgeleitet“),
  Herstellerwerte auf der Spule haben Vorrang.
- Warnungen im UI: geschlossener Drucker nötig, gehärtete
  Düse (CF/GF/abrasiv), Trocknen (PA/PC/PVA …),
  Hochtemperatur (PEEK/PEKK/PEI), Dämpfe (ABS/ASA/POM),
  flexibel, Stützmaterial, Haftung, Verstopfungsgefahr.

## Quellen und Lizenzen

Modell-/Bauraumangaben aus offenen OrcaSlicer-,
Bambu-Studio- und PrusaSlicer-Profilen (AGPL-3.0) und
Herstellerangaben; Filament-Startwerte aus generischen
Orca-Profilen (Generic @System) und Hersteller-Richtwerten.
Keine fremden Logos oder Assets; Markennamen nur zur
Auswahl/Identifikation. AGPL-3.0 wie die übrige App.
