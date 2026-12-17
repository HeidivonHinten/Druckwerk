# DruckWerk Desktop 1.8.15 (Windows)

des Nutzers persönliche App, nur Anycubic – Schwester-App der
DruckWerk-Android-App mit gleicher Logik: seine drei Drucker
(Kobra S1 Combo, Kobra 3 V2, i3 Mega S) plus seine 69 persönlichen
Profile, 115 Slicer-Einstellungen mit vollständigen Auswahllisten,
alle 525 Einstellungen auf Deutsch, Teile-Generator, Handbuch,
8 Sprachen, 3 Designs. Keine Veröffentlichung, keine fremden
Druckermarken, kein Drucker-Katalog.

## Start auf Windows
1. ZIP entpacken (z. B. nach `C:\DruckWerk`).
2. `DruckWerk.exe` doppelklicken. Kein Installer nötig, keine
   Administrator-Rechte. Windows-SmartScreen kann bei der ersten
   unsignierten Version warnen: „Weitere Informationen“ →
   „Trotzdem ausführen“.
3. Ersteinrichtung „Wie druckst du?“ folgen, Bibliotheks-Ordner wählen
   (z. B. `C:\3D Druck`).

## Was geht
- Seitenleiste: Start, Bibliothek, Slicen, Modell erstellen,
  Modell suchen, Server (Handy/Sync/PC), Drucker (inkl. HA-Testdruck), Mehr;
  Unterordner erhalten.
- Bibliothek wie originales Druckarchiv: Zähler, Suche, Filter,
  Ordner/Dateien, Favoriten, 3MF-Vorschaubilder, STL-3D-Vorschau mit
  Perspektive/Licht/Schatten/Druckbett, G-Code-Metadaten, Drag-and-drop-Import.
- Modelle finden als Bündelung: Printables direkt über öffentliche API
  (ohne Konto kann sie leer antworten), MakerWorld, Thingiverse,
  MyMiniFactory, Cults3D, Thangs, GrabCAD über offizielle Suche im
  Browser. Download/Konto/Bezahlung nur dort, Lizenz respektieren,
  Import-Verlauf mit Quelle/Autor/Lizenz.
- Slicer für des Nutzers Anycubic-Drucker: echt gesliced wird über die installierte
  Orca-Engine (OrcaSlicer oder Anycubic Slicer Next, AGPL-3.0) im
  CLI-Modus. Ohne installierte Engine ehrlich kein G-Code – dann
  Öffnen im Slicer oder Profil-Export. Engine-Pfad in Einstellungen.
- Druckplatte: mehrere Objekte anordnen/drehen/skalieren/spiegeln/
  kopieren, zusammen speichern/slicen. G-Code-Vorschau mit Schichtregler.
- Teile-Generator maximiert: 70 Vorlagen in Kategorien plus freier
  Baukasten (Quader/Zylinder/Kugel/Kegel/Torus/Text, Löcher, Muster,
  Boss, Spiegeln, Skalieren), Suche/Favoriten/Zuletzt, Schieberegler +
  Zahlenfeld, Live-3D mit Bett, Presets, Rückgängig, Warnungen mit
  Übernehmen, Druckbarkeitsprüfung, STL/3MF, slicen, Druckplatte,
  Handy, Teilen. Alle Default-Meshes manifold getestet.
- Handy-Handshake: Verbindungstest mit ehrlicher Diagnose, Adresse aus
  QR-Code übernehmen, Bibliothek vom Handy, Download/Upload,
  Drucker-Status/Kamera. PIN wird auf dem PC nicht gespeichert.
- PC als Server (standardmäßig aus, PIN nur als Hash, nur
  Heimnetz/Hotspot): Bibliothek für Handy/Browser bereitstellen.
- Keine KI in der App.
- Home Assistant: Verbindungstest, Drucker-/Kamera-Entitäten, Kamera.
- Slicer auswählen: Anycubic Slicer Next und OrcaSlicer (Orca-Engine). Erkennung über Windows-Installationsordner und
  Registry, Version wenn lesbar, Öffnen, Datei darin öffnen (aus
  Bibliothek, Slicer und Teile-Generator), Pfad manuell wählen,
  Standard-Slicer pro Drucker. Downloads nur von offizieller Quelle
  (Herstellerseite oder offizielles GitHub-Release); keine stille
  Installation – den Windows-Installer startest du selbst.
- Schneller Slicer groß wie in den ersten Apps: Modell, Drucker,
  Filament, ACE-Fach und Preset oben, Schnell-Felder
  (Schichthöhe/Wände/Infill/Muster/Stützen/Brim/Temperaturen) und
  alle 115 grundsätzlichen Einstellungen in den Gruppen Qualität,
  Wände & Oberflächen, Füllung, Stützen, Haftung,
  Geschwindigkeiten, Kühlung & Filament, Sonstiges, dazu Mein
  Profil (speichern/laden, JSON/G-Code importieren) und die
  ausführliche Druckplatte 3D. Keine 525er-Reiter und keine
  Reset/Export-Expertenleiste hier. Werte werden pro Drucker +
  Preset gespeichert.
- Mein Profil (1.7.7): des Nutzers persönliche Anycubic-Slicer-Next-
  Presets eingebaut – 8 Drucker-, 23 Filament- und 38
  Prozessprofile, bereinigt ohne Pfade/Tokens/Secrets. In den
  Auswahlen als „Mein Profil · …“ (Filament-Marke „Mein Profil“),
  Druckerprofil in der Karte „Mein Profil“. Standard-Kombi
  (einmalig übernommen, danach gilt die gespeicherte Auswahl):
  Kobra S1 + „Anycubic PETG @Anycubic Kobra S1 0.4 nozzle - Petg“
  (250 °C/85 °C) + „0.28mm Standard @AC KS1 - PETG“ (0,28 mm,
  3 Wände, 10 % Infill, Brim außen 1,5 mm wie im Anycubic-
  Profil). Profile sind Diffs über den Systempresets und liegen
  beim Slicen auf der DruckWerk-Basis; eingebaute Presets
  bleiben unverändert (kein Brim, 15 % Crosshatch, 250/70 °C).
  Erzeugt mit tools/generate-my-profiles.py aus der bereinigten
  Profil-Datei.
- Alle 525 Einstellungen (getrennt vom Schnellen Slicer, kein
  Schnell-Formular oben): reiner Experten-Editor mit Reitern
  Prozess (300), Filament (116) und Drucker (109) als echten
  Buttons, Gruppen-Reitern (nur gewählte Gruppe geladen) und
  Suche über alle 525. Reiter wechseln sofort in der Ansicht
  (kein Neuaufbau), geänderte Werte werden markiert und sofort
  gespeichert, Reset (Bereich/alles), Mein Profil, Export und
  Slicen mit der Auswahl aus dem Schnellen Slicer direkt dort. Anycubic
  Slicer Next und OrcaSlicer stehen unter „Slicer auswählen“;
  „Im Original öffnen“ übergibt die Datei. Keine fremden
  Logos/Assets.
- Tastaturkürzel: B Bibliothek, F Favoriten, M Modelle, S Slicer,
  P Druckplatte, G Generator, D Drucker, H Handy, V Server, E Einstellungen,
  O Original-Slicer.

## Ehrliche Grenzen v1
- Eingebaute Orca-Engine-Binary ist noch nicht gebündelt; Slicen nutzt
  die installierte Engine. Nächste Etappe: Engine mitliefern.
- Stützen bemalen, Naht-/Farb-Bereiche, Schneiden: Architektur
  vorbereitet, noch nicht in der Oberfläche.
- Drucken läuft über Home Assistant, Handy oder die offizielle
  Anycubic-App; Anycubic-LAN nur mit Konto-/HA-Warnung.
- Keine Hersteller-Cloud-Secrets, keine Telemetrie, kein Konto-Zwang.
- Linux/macOS: Code ist plattformübergreifend (Electron), Pakete folgen.

## Neu in 1.8.15

- Drucken ohne Checkliste: nur noch EINE Bestätigung
  „Bett frei, richtiger Drucker, Filament passt, ich
  beobachte die erste Schicht.“ plus Knopf „Druck starten“.
  Kein „Checkliste offen“-Dialog mehr. Der Haken bleibt bei
  Rerender und Upload stehen (Stand in der App, nicht nur im
  Bild); zurückgesetzt nur bei Drucker-/Dateiwechsel und
  nach erfolgreichem Start. Upload/Start bleiben getrennt,
  kein Auto-Start/Retry, Diagnose wird nicht erzwungen.

## Neu in 1.8.12

- Audit-Fixes, Seitenaufbau unverändert: Generator speichert/
  slicet wieder (Absturz behoben), Dezimalkomma und Rückgängig
  korrekt, „Speichern + slicen“ führt in den Schnellen Slicer.
- Slicen ehrlich: eigener Lauf-Ordner, kein alter G-Code als
  Ergebnis, Engine nur gemeldet wenn wirklich gefunden,
  Kühlung-/Filament-Felder landen im Filamentprofil,
  Prozentwerte mit %, Doppelklick-Schutz. Experten-Editor:
  deutsche Auswahllabels, Listen/G-Code werden nicht mehr an
  Kommas zerissen, Dezimalkomma geht.
- Druckplatte nutzt das Bett des gewählten Druckers
  (S1 250, Kobra 3 V2 255, i3 210 mm), Objekte sitzen auf
  Z=0 und gespeichert wird die volle Geometrie statt der
  Vorschau.
- Bibliothek: Hauptordner-Filter geht, Import-Fehler als
  Meldung. Modelle: Import-Verlauf eintragbar, ShareAlike-
  Lizenzfilter geht, Sitzungsanzeige ehrlich.
- Server-Weboberfläche: Ordnerfilter zeigt Namen statt
  [object Object], Hauptordner filterbar, Download von
  Ordnern/Emoji-Dateinamen sicher, Konfliktkopien
  überschreiben nichts mehr, Port-Prüfung, Kontrast.
- Sync: nur syncbare Dateien im Manifest, keine doppelten
  kanonischen IDs, Windows-sichere Pfade, „mapping“ wird
  nicht mehr als PIN-Secret entfernt. Handy: Zeitlimit gilt
  auch für den Download-Körper, alte Verbindung bleibt bei
  fehlgeschlagenem Neuverbinden.
- HA: Upload gilt nur für den Drucker, für den er lief
  (Wechsel setzt zurück), Checkliste nach Start leer,
  geführter Testdruck mit Profil des Zieldruckers, Kamera-
  Fehler ohne 5-Sekunden-Stau. Upload/Start bleiben getrennt.
- Einstellungen-Suche/Gruppen bei jedem Besuch, Auswahl-
  Knöpfe zeigen aktuellen Wert, Escape im Feld verlässt nur
  das Feld, Text/Pfade wieder markier- und kopierbar,
  Hell-Kontrast besser.

## Neu in 1.8.11

- HA-Fixes aus der Diagnose vom 16.12.2026: Start-Payload
  `print_and_upload_save_in_cloud` ohne optionales
  `printer_id` (verbundene Registry-Kennung = HTTP 400),
  `uploaded_gcode_file` nur als echte `file_id` aus
  `/api/file_upload`, `slot_number` als Fach-Liste oder
  weggelassen, Fehler nennen den Schritt (Upload vs. Start).
- Rollen strikt je Drucker (Mein S1 = Kobra S1 Combo,
  Mein Kobra 3 = Kobra 3 V2): Bett-Ist statt Ziel-Entität,
  Druck-Restzeit statt ACE-Trocknung, Schicht/Gesamt und
  Druckgeschwindigkeit (kein Lüfter) vom eigenen Drucker,
  Kamera-Fallback Cloud-idle statt unavailable. Falsche
  Alt-Zuordnungen werden verworfen und neu zugeordnet.
- Diagnose-Export ohne Token-Feld/Wert, IDs maskiert.

## Neu in 1.8.8

- Nur noch Anycubic: Drucker-Katalog (236 Modelle), fremde
  Druckerprofile/Marken, fremde Original-Slicer und fremde
  Verbindungswege sind entfernt. Bleiben: Kobra S1 Combo,
  Kobra 3 V2, i3 Mega S, des Nutzers 69 persönliche Profile,
  Bibliothek, Generator/Testmodelle, Schneller Slicer (115),
  alle 525 Einstellungen auf Deutsch, 3D-Platte, Modelle suchen,
  Server/Sync mit Handy/Tablet, HA mit Vorheizen Düse+Bett und
  Kamera, Seitenleiste/Symbol unverändert. Slicer: Anycubic
  Slicer Next + Orca-Engine.
- Modellplattformen bleiben (Printables direkt, MakerWorld,
  Thingiverse, MyMiniFactory, Cults3D, Thangs, GrabCAD):
  eigene dauerhafte Sitzung pro Plattform, Login-Popups in
  derselben Sitzung, Zurück/Weiter/Neu laden/Startseite/
  Abmelden im Plattform-Fenster, Sitzungsstatus auf den Karten,
  Download landet automatisch im Import-Ordner und wird in der
  Hauptansicht gemeldet, Systembrowser als ehrlicher Ausweg.
  Keine Passwörter in DruckWerk, keine Schranken-Umgehung.
- Server/Sync gestärkt: Server startet nie ohne PIN,
  standardmäßig aus, nur private Netze (Heimnetz/Hotspot/VPN),
  Ausschalten beendet alle Sitzungen, Adressen und angemeldete
  Geräte sichtbar. Sync wie bisher mit Vorschau, Konfliktwahl
  (beide behalten/überschreiben mit Sicherung/überspringen),
  Fortschritt und Abbrechen, ohne Secrets, ohne Löschen.

## Neu in 1.8.7

- HA-400-Fix Upload/Start: Die Payload wird exakt aus der
  echten Service-Beschreibung (`/api/services`) gebaut –
  Feldnamen, Required und Selector-Typen/Optionen werden
  übernommen (z. B. `printer_id` als Zahl, wenn die Option
  „Mein S1“ eine Zahl ist), optionale Felder/Defaults
  werden nicht als Zusatzfelder gesendet, Werte außerhalb
  der Optionen blockieren ehrlich statt HTTP 400 zu
  provozieren. Upload-Aktion und Start-Aktion werden getrennt
  gefunden und genutzt (reine Start-Aktion schlägt kombinierte
  `print_and_upload_*`); Start weiterhin nur nach Checkliste
  und ausdrücklicher Bestätigung, kein Auto-Retry.
- Vorheizen Kobra 3 V2 und S1: `number.set_value` exakt mit
  `entity_id` + `value` als Zahl, Entitäten je ausgewähltem
  Drucker (keine S1-Entitäten für den Kobra 3),
  Min/Max/Step der number-Entität werden geclampt/gerundet
  (z. B. Bett 85 °C bei Max 80 → 80), unverfügbare Entitäten
  melden sich vor dem Senden statt mit 400.
- HA-Fehlerantwort (HTTP-Status + bereinigter Body) steht in
  **Einstellungen → Diagnose** und in der kopierbaren
  Diagnose – niemals mit Token/Secrets.

## Neu in 1.8.6

- Drucker-Ansicht radikal vereinfacht: Normalweg ist nur noch
  Drucker wählen, Status, Temperaturen, ACE-Fächer, Kamera,
  Vorheizen und Drucken. Home-Assistant-Einrichtung, Diagnose,
  automatische Erkennung/Auswahl-Assistent und
  Entitäten-Zuordnung stehen in **Einstellungen → Diagnose**,
  nicht mehr im Drucker-Normalweg. Status lädt automatisch,
  wenn Home Assistant eingerichtet ist.
- Ausgewählter Drucker ist verbindlich (z. B. Kobra S1 Combo):
  Kandidaten des anderen Druckers (Kobra 3 V2) erzeugen keine
  Mehrdeutigkeit mehr. Zuordnung über Entität, Gerätename,
  Modell und Registry-Beziehungen (Entität → Gerät →
  config_entry, ACE als Zubehör statt Drucker-Gerät);
  übrige Werte vollständiger Listen werden per Ausschluss
  zugeordnet. Nur wenn innerhalb des ausgewählten Druckers
  wirklich mehrere gleichwertige Kandidaten bleiben, fragt
  der Auswahl-Assistent mit verständlichen Druckernamen statt
  IDs – Auswahl wird gespeichert, geraten wird nie.
- `uploaded_gcode_file` ist keine Start-Angabe zum Eintragen:
  Sie kommt aus der Upload-Antwort bzw. dem Dateinamen und
  fehlt vor dem Upload nicht mehr als Start-Angabe. Upload
  und Start bleiben getrennt, Start nur nach Checkliste und
  ausdrücklicher Bestätigung.
- Drucker-Menü mit Vorheizen (Düse/Bett, Zielwerte aus
  Filament/Profil, z. B. PETG 250/85 °C) und Abkühlen, nur
  mit Bestätigung „Ich bin am Drucker, Bett ist frei“ und
  festen Grenzen. Bietet Home Assistant keine Heiz-Aktion,
  steht das ehrlich da statt zu raten.
- Kamera eindeutig je ausgewähltem Drucker, Auswahl wird
  gespeichert; Küchenkamera ist nie Standard. Verfügbare
  Druckerkamera (z. B. `cloud_kamera` idle) schlägt eine
  `unavailable`-Kamera. Laden über Standbild, Live-Stream
  und `entity_picture` als Fallback, höchstens 20 Sekunden,
  HTTP 500 als verständlicher deutscher Fehler mit „Kamera
  erneut laden“, letztes Bild als Cache mit Zeitstempel.
  Signierte `entity_picture`-URLs werden nie gespeichert
  oder angezeigt.
- Entitätsmuster wie bei Mein S1 werden automatisch
  erkannt: `betttemperatur` = Bett-Ist, `bett_einstellen`/
  `duese_einstellen` = Sollwerte zum Vorheizen,
  `aktueller_status` = Status, `cloud_kamera` = Kamera,
  ACE-Fach mit Material (z. B. Fach 1 · PETG).

## Neu in 1.8.4

- Home Assistant: `config_entry`/`printer_id`/`device_id` werden
  jetzt automatisch entdeckt und pro Drucker (Kobra S1 / Kobra 3 V2,
  soweit erkennbar) in den Einstellungen gespeichert – nichts mehr
  manuell eintragen. Quellen: Entitäten-Attribute (rekursiv),
  Aktionenliste (`/api/services`, Auswahloptionen/Standard-/
  Beispielwerte der `print_and_upload_*`-Aktion) und – soweit die
  HA-API es erlaubt – die WebSocket-Registry
  (`config_entries/get`, Geräte-/Entitäten-Registry; Token nur im
  Hauptprozess, Zeitlimit, http nur im privaten Netz). Discovery
  läuft bei „Verbindung prüfen“, „Drucker-Entitäten laden“ und
  „Diagnose“ mit und steht in der HA-Karte unter „Automatisch
  gefunden“ inkl. Quelle; die kopierbare Diagnose enthält sie
  ebenfalls (ohne Token). `device_id` (HA-Gerät) und `printer_id`
  (Anycubic) bleiben getrennt und werden nie voneinander kopiert;
  Mehrdeutiges wird nicht geraten, sondern mit Kandidaten gezeigt.
  Manuelle Eingabe gibt es nur noch als eingeklappten Fallback und
  gewinnt dann gegen die Automatik.
- Ist eine `print_and_upload_*`-Aktion vorhanden, ist sie im
  HA-Testdruck als Startweg wählbar (Upload+Start in einem
  HA-Aufruf) – aber nur nach Sicherheits-Checkliste +
  ausdrücklicher Bestätigung + gewählter G-Code-Datei, genau ein
  Aufruf, kein Auto-Upload/Start und kein Retry. Fehlen Angaben
  oder verlangt die Aktion unbekannte Pflichtfelder (z. B. einen
  Pfad auf dem HA-Rechner), wird nichts gesendet und der Grund
  steht im Klartext da. Ohne Aktion läuft der Start wie bisher
  über die Button-Entität.

## Neu in 1.8.3

- Home-Assistant-Status-Erkennung wie Android: Status, Fortschritt
  und Düse-/Bett-/Kammer-Temperaturen werden auch aus Attributen
  alternativer Entitäten gelesen (sensor/binary_sensor/camera,
  z. B. `print_status`/`state`/`status`, `nozzle_temp`-/
  `bed_temp`-/`chamber_temp`-Varianten, `progress`), nicht nur aus
  eigenen Status-Sensoren. Drucker-Karten zeigen z. B.
  „Kobra S1 Combo: Bereit · Düse 24 °C · Bett 23 °C · Kammer 22 °C“
  statt „Unbekannt · Düse – · Bett – · Kammer –“.
- 100 % ohne Status wird nicht mehr als Fortschritt angezeigt
  (vermutlich alter Stand; bei „Bereit“ als „letzter Druck 100 %“
  beschriftet). Offline-Drucker stehen klar als „Offline · keine
  Live-Werte“ da statt „Unbekannt (offline)“ mit Strichen.
- Keine Fehlzuordnung: Soll-/Zieltemperaturen, Düsendurchmesser,
  Feuchte u. ä. zählen nie als Istwerte; Entitäten ohne Modell im
  Namen werden bei mehreren Druckern nicht geraten. Alles
  Unsichere steht als Kandidat je Drucker/Rolle mit Grund in der
  Karte und in der kopierbaren Diagnose (ohne Token, auch ohne
  Kamera-`access_token`). Manuelle Zuordnung (jetzt auch
  Fortschritt/Düse/Bett/Kammer, inkl. Attribut-Quellen) gewinnt
  immer gegen die Automatik und bleibt gespeichert.

- Alle 525 Experten-Einstellungen auf Deutsch: deutsches
  Hauptlabel (z. B. „G-Code: Zeilennummern einfügen“,
  „Gitter-Winkel 1“, „Bett-Temperatur kühle Platte“), technischer
  Schlüssel klein darunter, Suche findet Deutsch + Schlüssel +
  englisches Original. Ausnahmen nur Eigennamen/Abkürzungen
  (G-Code, ACE/AMS/MMU, PEI, HRC, HS-Düse, Supertack, ID, XY/Z,
  M73, SSL, P2, Pressure Advance in Klammern).
- Kalibrier-/Testmodelle im Generator (eigene parametrische
  Teile, keine fremden Modelle): XYZ-Würfel, eigenes Testboot
  als Benchy-Alternative, Temperaturturm, Rückzug-Test,
  Brücken-Test, Überhang-Test, Toleranz-Test, Erste-Schicht-Test,
  Materialfluss-Test, Druckvorschub-Test, Fadenzieh-Test und
  Maßhaltigkeit – in „Kalibrier- & Testmodelle“ direkt sichtbar,
  in der Teile-Bibliothek suchbar (z. B. „Benchy“, „XYZ“),
  mit Maßen/kurzer deutscher Anleitung, speicher- und slice-bar.
  Jetzt 70 Vorlagen, 1060 Varianten, 48 Kategorien, 199 Unterordner.

## Neu in 1.8.2

- Home Assistant lädt nie endlos: Zeitlimit (12 s gesamt für
  Verbindung prüfen/Entitäten/Diagnose, 20 s Kamera) gilt jetzt
  für die ganze Antwort inkl. Körper, nicht nur bis zu den
  Kopfzeilen. Fehler stehen als klarer deutscher Text in der
  HA-Karte mit „Erneut versuchen“ und „Diagnose öffnen“ statt
  nur als Toast; Bibliothek/UI bleiben nutzbar. Letzter
  erfolgreicher Stand wird als Cache mit Zeitstempel gezeigt
  (nicht live, Druckstart bleibt bis zur echten Prüfung zu).
- Neue HA-Diagnose (Drucker → Home Assistant → 🔍 Diagnose):
  getrennt erreichbar ja/nein, Adresse ohne Token, Token
  eingetragen/gültig ja/nein, Entitäten-/Anycubic-/Kamera-
  Anzahl, HTTP-Status, Dauer/Zeitlimit, nächster Schritt.
  Kopierbarer Text ohne Token/Zugangsdaten.
- Audit-Fixes: Sync-Vorschau stürzt bei einseitigem
  `deleted:true` nicht mehr ab (wird als übersprungen
  gezeigt, nie gelöscht), zeigt Gerät/App-Version/
  Protokoll/Stand beider Seiten, Überschreiben nur mit
  Sicherungskopie-Label bei Dateien, veraltete Vorschau
  überschreibt geänderte Datei nicht. HA-Checkliste an
  Zuordnung/Adresse/Datei gebunden (Änderung setzt sie
  zurück), Handy-/Entitäts-Upload markiert „Datei am
  Drucker“ nicht mehr automatisch. Server-PIN mindestens
  4 Zeichen erzwungen. Manifest mit appVersion.

## Neu in 1.8.1

- Sync-Kompatibilität Handy↔PC echt vereinheitlicht
  (SYNC-PROTOKOLL.md): kanonisch /api/sync/manifest|file|meta|status
  plus Aliase datei=file, eintrag=meta auf beiden Servern, Clients
  fallen bei 404/405/501/HTML-Antwort alter Server auf den Alias
  zurück; Manifest-Form (app/kind, name=Basename, rel/path/folder,
  gcode-Kind, settings:druckwerk), IDs, Hash (Datei + kanonisches
  JSON), Zeit (ms/ISO) und Meta-Payload (beide Formen) kompatibel,
  Konflikt 409 statt stillem Überschreiben, deleted bleibt Konflikt
  (nie Löschen), Cross-Tests tests/test-sync-cross.js (echter
  PC-Server + Mock-Android neu/alt + Mock-Desktop alt).

## Neu in 1.8.0

- Stabilität/Geschwindigkeit: Render-Rennen behoben (neueste Ansicht
  gewinnt), Scroll-Verhalten (neue Ansicht oben, Zurück stellt Position
  wieder her, Suche behält Position), Einstellungen entprellt gespeichert,
  Katalog-/525-/Generator-/Platten-Caches, Bibliotheks-Suchindex,
  Async-Scan großer Bibliotheken, STL-Vorschau gesampelt, Zeitlimits
  für Home Assistant/Printables, freundliche deutsche Fehler ohne
  Tokens/Pfade, Doppelklick-Schutz. KI-Reste entfernt (Serverstart
  stürzte über eine fehlende KI-Funktion ab). HA-Token nur noch
  verschlüsselt (DPAPI), nie Klartext, nie im Sync.
- HA-Testdruck (Drucker → 🧪 HA-Testdruck): Verbindung prüfen →
  Testmodell 20×20×10 mm mit eigenem Profil slicen → Upload getrennt
  (Handy / HA-Upload-Entität / manuell geprüft) → Entitäten zuordnen
  (Vorschläge, keine geratenen Aktionen) → Sicherheits-Checkliste
  (Bett frei/sauber, richtiger Drucker, Filament/ACE, erste Schicht,
  Datei) → erst nach ausdrücklicher Bestätigung Start → Status/
  Kamera alle 5 s, Pause/Fortsetzen/Abbrechen mit Zwei-Schritt-
  Bestätigung. Kein Auto-Start, kein Retry. Echter Druck nur zuhause.
- Lokaler Sync PC↔Handy/Tablet (Server → 🔄 Sync): JSON-Manifest
  (SHA-256, updatedAt, deviceId/-Name, entries id/kind/name/hash/
  size/updatedAt/deleted=false), Bibliothek inkl. Favoriten/Tags/
  Notizen/Ordner, Profile/Einstellungen ohne Secret-Felder, Vorschau
  der Unterschiede, Konfliktwahl beide behalten/überschreiben (mit
  Sicherungskopie)/überspringen, kein stilles Löschen/Überschreiben,
  Fortschritt + Abbrechen, nur private Netze, PIN-Pflicht. Server-
  Endpunkte kanonisch /api/sync/manifest, /api/sync/file,
  /api/sync/meta, /api/sync/status (Aliase datei/eintrag, s.
  SYNC-PROTOKOLL.md); ältere Handy-App: Datei-Fallback über Bibliothek
  (Hash unbekannt, ehrlich markiert).
- Tags/Notizen je Bibliotheksdatei (Details), syncen mit.
- Upload/Import überschreibt nie still: gleiche Namen bekommen
  „ (2)“ usw.

## Neu in 1.4.1

- Seitenmenü mit ausklappbaren Unterordnern: Start, Bibliothek
  (Alle/Favoriten/Importieren/Verlauf), Modelle finden
  (Plattformen/Verlauf), Teile erstellen (Generator/Baukasten/KI),
  Slicen (Slicer wählen/Einstellungen/Druckplatte/G-Code/
  Original-Slicer), Drucker (Status/Home Assistant/Anycubic/Bambu/
  Klipper/OctoPrint/PrusaLink/Ohne Verbindung), Server (Handy/PC),
  Mehr (Filament-Spulen/Einstellungen/Handbuch/Über die App).
  Zustand gespeichert, aktive Gruppe offen, Einfach wenige
  Hauptpunkte, Experte alles. Dazu Politur: ruhigere Karten,
  große Ziele, Bibliothek begrenzt + „Mehr anzeigen“,
  Vorschaubilder zwischengespeichert und erst sichtbar geladen,
  Suche/Generator-Vorschau entprellt.

## Neu in 1.3.1

- „Modelle finden“ als Link-Reiter neu geordnet: ein Suchfeld, große Kategorie-Karten (Halter, Boxen, Werkstatt, Zuhause, Figuren, Ersatzteile), Quellen-Chips und große Plattform-Karten. Printables ist direkt verbunden (öffentliche API, Treffer mit Bild/Autor/Lizenz in der App; alte Abfrage lieferte leer und wurde korrigiert). MakerWorld, Thingiverse, MyMiniFactory, Cults3D, Thangs und GrabCAD öffnen die offizielle Suche mit Suchbegriff, danach Datei importieren oder per Drag-and-drop hereinziehen. Experte: Filter Quelle/Lizenz/Format/Sortierung, eigene Links, Import-Verlauf.

## Neu in 1.3.0

- Großer Katalog: 236 Druckermodelle (192 neue Katalogmodelle plus 44 bisherige Profile, über 50 Marken, je 5 abgeleitete Düsen-Varianten 0,2/0,25/0,4/0,6/0,8 mm) und 249 Filamentprofile (44 Typen, 36 Marken inkl. Generisch) mit Suche, Filtern (Marke/Bauraum bzw. Typ/Marke/Temperatur), Favoriten und eigenen Druckern/Filamenten. Ehrlich markiert: „engine“ = echtes Profil, „profil“ = offenes Profil, „abgeleitet“ = Bauraum bekannt, Prozess/Filament generisch. Details: KATALOG-DRUCKER-FILAMENTE.md.

## Neu in 1.2.1
- Einfügen repariert: Rechtsklick-Menü (Ausschneiden/Kopieren/Einfügen/
  Alles auswählen/Rückgängig/Wiederholen) in allen Textfeldern,
  Strg+V, Umschalt+Einfg, Strg+C/X/A/Z/Y und „📋 Einfügen“-Knopf neben
  Token-, PIN- und Adressfeldern.

## Neu in 1.2.0
- Untermenü „Original-Slicer“ mit Erkennung, Öffnen, Dateiübergabe,
  offiziellen Downloads und Standard-Slicer pro Drucker.

## Neu in 1.0.0
- Startansicht und Ersteinrichtung „Wie druckst du?“ sichtbar,
  Seitenmenü mit allen Bereichen, Deutsch vorausgewählt,
  Original-Design hell/creme, Hauptbereich nie leer.

## Entwicklung
`npm install`, `npm test`, `npm start`, `npm run pack:win`.
Gemeinsame Logik liegt in `src/renderer/shared/` (aus der Android-App).
Lizenz: AGPL-3.0 (Orca-Engine/Profile offen, Quelle dokumentiert).
