# DruckWerk (Android-App, Paket de.oskar.druckarchiv)

Echte, installierbare Android-App (APK, Sideload) mit des Nutzers 3D-Druckdateien.
Archiv offline. Slicer mit echter Orca-Engine (siehe ORCA-ENGINE.md).
Drucker-Verbindung: Cloud-Druckweg (empfohlen), Home-Assistant-Brücke
(Status/Steuerung/Upload+Start/Kamera/Meldungen) + LAN-Senden/Steuern
mit Konto-/HA-Warnung (siehe DRUCKER-VERBINDUNG.md).
Neu in v2.10.9: Nur des Nutzers Anycubic-Drucker (Kobra S1 Combo,
Kobra 3 V2, i3 Mega S nur Profil). Fremde Drucker/Marken aus
Normalweg, Katalog, Slicer-Auswahl und Verbindungen entfernt
(kein 236er-Druckerkatalog, keine fremden Original-Slicer,
keine Moonraker-/OctoPrint-/PrusaLink-/Bambu-LAN-Verbindung;
Filamente nur generisch + Anycubic, 44 Typen/51 Profile).
Layout/Seitenleiste unverändert. Modellplattformen bleiben:
Printables direkt, MakerWorld/Thingiverse/MyMiniFactory/
Cults3D/Thangs/GrabCAD per Link + Anmeldung auf offizieller
Seite, Sitzung pro Plattform getrennt/persistent (eigener
Prozess + WebView-Datenverzeichnis, Cookies), Popup-Fenster,
Zurück/Weiter, Sitzung löschen nur diese Plattform,
Download-Fertig-Erkennung mit Import-Angebot, kein Passwort
in DruckWerk, keine Schranken-Umgehung (Social Login kann
vom Anbieter blockiert werden). Server/Sync gestärkt:
PIN immer Pflicht (ohne PIN kein Start, auch nicht per Boot),
nur private Netze, standardmäßig aus, Hotspot/mobile Daten
optional, Konfliktwahl, Fortschritt in Prozent + Abbruch,
letzte Sync-Adresse gemerkt (nie PIN), Sync mit Bibliothek/
Profilen/Einstellungen inkl. eigenen Filamenten/Spulen/
Favoriten/Links (Secrets gefiltert).
Davor v2.10.8: HA-400 repariert – Upload/Start-Payload wird
exakt aus der Service-Beschreibung von Home Assistant
(/api/services) gebaut: nur deren Feldnamen, Required,
Selektor-Typen (printer_id/Slot als Zahl, wenn so beschrieben),
verschachtelte Abschnitte flach, target als device_id/
entity_id, keine Zusatz-/Leerfelder, ohne Beschreibung kein
Raten. Vorheizen Kobra 3 V2 + Mein S1: number.set_value
exakt (entity_id + value als Zahl), nur Entitäten des
ausgewählten Druckers, Min/Max/Step der Entität geklemmt/
gerundet. HA-Fehlerantwort (Status + Body bereinigt, ohne
Token) steht kopierbar in Einstellungen → Diagnose.
Upload/Start weiter strikt getrennt, kein Auto-Retry.
Neu in v2.10.7: HA-Start-Angaben repariert + Drucker-Menü –
ausgewählter Drucker (z. B. Kobra S1 Combo) ist verbindlich,
Kandidaten werden nur für ihn gefiltert, der andere Drucker
erzeugt keine Mehrdeutigkeit. ACE-/Zubehör-Geräte („Kobra S1
Combo ACE“) zählen nicht mehr als Drucker-Gerät, Registry-
Beziehungen Entität->Gerät->via_device_id und Geräte-/
Entitätsnamen ordnen config_entry/printer_id/device_id
eindeutig zu. Bleibt es innerhalb des ausgewählten Druckers
wirklich mehrdeutig, hilft ein Auswahl-Assistent mit
verständlichen Druckernamen statt IDs (Auswahl gespeichert).
uploaded_gcode_file kommt aus der Upload-Antwort bzw. dem
Dateinamen und gilt vor dem Upload nicht als fehlend.
Drucker-Menü je Drucker: Status/Temperaturen, Vorheizen
Düse/Bett mit Zielwerten aus Filament/Profil, Abkühlen,
Bestätigung vor Heizen, ehrliche Grenze ohne HA-Heiz-Aktion.
Kamera eindeutig je Drucker (Küchenkamera nie automatisch,
auswählbar und gespeichert), Standbild mit 12-Sek.-Zeitlimit,
deutschem Fehler, „Erneut laden“, letztes Bild mit
Zeitstempel aus dem Cache, kein Endlos-Laden. Upload und
Start bleiben strikt getrennt (Checkliste/Bestätigung).
Normale Ansicht radikal einfach: Drucker wählen, Status,
Temperaturen, Vorheizen, Kamera, Drucken – Diagnose und
Entitäten nur in Einstellungen → Diagnose. Charlies-S1-
Muster werden automatisch erkannt (aktueller_status,
betttemperatur/duesentemperatur Ist, number einstellen
Soll, cloud_kamera idle statt kamera unavailable, ACE Fach
mit Material). Kamera-Fallbacks Standbild -> Live-Stream
(erstes JPEG) -> entity_picture, 500 deutsch mit erneut
laden.
Neu in v2.10.4: HA-Status-Erkennung verbessert – Status,
Fortschritt und Temperaturen werden auch aus Attributen
alternativer Entitäten gelesen (sensor/binary_sensor/camera,
print_status/state, nozzle/bed/chamber-Varianten, verschachtelt),
Temperatur-Rollen auch ohne „temp“ im Namen (Einheit/exakter
Name). Kein Fortschritt mehr bei unbekannt/offline/leer (keine
alte 100-%-Anzeige, auch nicht aus dem Cache), unavailable/
Online-aus zeigt klar „Offline“ ohne Alt-Werte. Diagnose zeigt
Kandidaten je Drucker/Rolle inkl. Grund, warum nicht zugeordnet
(Doppeltreffer, Drucker unklar, kein Anycubic-Merkmal, manuell
fehlend), kopierbar ohne Token. Keine Fehlzuordnung: unsichere
Entitäten nur als Kandidaten/manuelle Wahl, manuelle Zuordnung
(auch „– keine –“) bleibt erhalten. Alle 525 Einstellungen mit
deutschen Hauptlabels (technischer Schlüssel klein darunter,
englisches Original nur als Such-Alias; Suche Deutsch, Englisch
und Schlüssel, Auswahlwerte deutsch angezeigt, Engine-Werte
unverändert). 12 eigene Kalibrier-/Testmodelle (XYZ-Würfel,
eigenes Testboot statt Benchy, Temperaturturm, Retraction,
Brücken, Überhang, Toleranz, erste Schicht, Flow, Pressure
Advance, Stringing, Maßhaltigkeit) als STL in der Bibliothek
(Ordner „Kalibrier- & Testmodelle“, Maße/Anleitung deutsch)
und parametrisch im Generator (Kategorie „Kalibrierung &
Test“, jetzt 70 Vorlagen/1060 Varianten/49 Kategorien/204
Unterordner, 46 Bibliotheksmodelle).
Neu in v2.10.3: HA-Endlos-Laden behoben – antwortet Home
Assistant, findet die App aber keine passende Status-Entität,
steht das jetzt ehrlich da (statt „wird geladen …“) mit
Entitäten-Zahlen, Zuordnung prüfen, Erneut laden und kopierbarer
Diagnose (Adresse ohne Token, erreichbar/Token ja/nein, HTTP,
Zeitlimit 10 Sek., Rollen, unsichere Entitäten). Status-Zeitlimit
10 Sek. gesamt (UI + Java, beide Adressen), letzter bekannter
Stand mit Zeitstempel, Bibliothek bleibt nutzbar. Audit-Fixes – HA-Testdruck-Checkliste an
genau diese Auswahl gebunden (Änderung/Upload setzt sie
zurück), Start nur bei frisch geprüftem Status „Bereit“
(unbekannt/offline/Fehler blockiert, frischer Check direkt
vor Start), Upload zählt nur für diese Datei+diesen Drucker.
Sync-Vorschau zeigt Gerät/App-Version/Protokoll/Stand,
über 200 Unterschiede nur mit ausdrücklichem Haken,
veraltete Vorschau überschreibt nichts (Ziel-Hash, 409).
Auswahlblatt: gewählter Eintrag zuerst, ehrlicher
Treffer-Hinweis. Manifest mit appVersion.
Neu in v2.10.2: Sync-Kompatibilität Handy↔PC echt vereinheitlicht
(SYNC-PROTOKOLL.md): kanonisch /api/sync/manifest|file|meta|status
plus Aliase datei=file, eintrag=meta auf beiden Servern, Clients
fallen bei 404/405/501/HTML auf Alias zurück; Manifest/IDs/Hash/
Zeit/Meta-Payload (beide Formen) kompatibel, Konflikt 409 statt
stillem Überschreiben, deleted bleibt Konflikt, Cross-Tests
Desktop tests/test-sync-cross.js + Android test_sync.js.
Neu in v2.10.1: Stabilität/Geschwindigkeit (Auswahlblätter
begrenzt auf 120 + entprellt, gewählter Eintrag bleibt sichtbar,
Observer-Warteschlange verwirft nichts mehr, Suchen entprellt,
Host-Messungen in tests/test_performance.js: Suche 1060,
Grundmodelle, Auswahl 600, Experte 525, Sync-Diff 1000,
Start-Parse). Geführter HA-Testdruck in Drucker/Home
Assistant: Verbindung prüfen → Test-G-Code wählen/slicen →
Upload getrennt → Sicherheitscheckliste (Bett frei/sauber,
richtiger Drucker, Filament/ACE, erste Schicht) → Start erst
nach ausdrücklicher Bestätigung → erste Schicht mit
Status/Kamera/Pause/Abbruch; kein Auto-Start/Retry, echter
Druck erst zuhause. Lokaler Sync Handy/Tablet/PC ohne fremde
Cloud (Server → PC): Manifest v1 (JSON, SHA-256, updatedAt,
deviceId/name, entries[] id/kind/name/hash/size/updatedAt/
deleted=false, meta/settings/profile ohne Secret-Felder),
Endpunkte GET /api/sync/manifest, GET/POST /api/sync/file,
POST /api/sync/meta, GET /api/sync/status (Aliase datei/eintrag)
hinter PIN-Sitzung + nur private Netze,
Senden nur bei erlaubtem Upload; Vorschau Unterschiede,
Konfliktwahl beide behalten/überschreiben/überspringen
(Standard überspringen), kein stilles Löschen/Überschreiben,
Fortschritt + Abbruch, Hash-Prüfung vor Übernahme. Desktop
spiegelt dasselbe Protokoll (SYNC-PROTOKOLL.md).
Tests: tests/test_sync.js, tests/TestSyncLogic.java,
erweiterte HA-/Performance-Tests.
Neu in v2.10.0: Neues DruckWerk-Symbol (orange
Werkstatt mit geschlossenem Drucker, Filamentspulen und
Werkzeug) als adaptives Launcher-Icon mit Monochrome-
Silhouette, Legacy-Mipmaps und In-App-/Handbuch-Icon;
keine Funktionsänderung.
Neu in v2.9.9: Seitenleiste sortiert: Bibliothek, Slicen,
Modell erstellen, Modell suchen, Server, Drucker, Mehr;
Unterordner und Tablet-Seitenleiste erhalten.
Neu in v2.9.8: Mein Profil mit des Nutzers persönlichen Anycubic-
Presets (69: 8 Maschine, 23 Filament, 38 Prozess;
assets/www/personal-profiles.js, erzeugt von
gen_personal_profiles.py aus dem bereinigten Export, keine
Pfade/Secrets). Im Schnellen Slicer wählbar, Auswahl
gespeichert, Übernehmen nur ausdrücklich (Vorauswahl Kobra
S1 Combo + PETG 250/85 Flow 0,95 + 0,28 mm/3 Wände/10 %),
bisherige Standards bleiben sonst unverändert. Dazu
Tablet-Optimierung: ab 700 px Bibliothek/Generator/Slicer
zweispaltig, ab 1024 px dauerhafte einklappbare
Seitenleiste, Handy-Layout erhalten. Tests:
tests/test_personal_profiles.js, tests/test_tablet.js,
Host-Slice-Variante mein-profil-028-petg.
Neu in v2.6.0: DruckWerk KI für Fortgeschrittene plus
Einfach-KI für alle. Oben bei „Teile erstellen“ (und über
Menü → Teile erstellen → KI): „Beschreibe dein Teil“ mit
Beispielen zum Antippen, Offline-Regel-Assistent Deutsch +
englische Stichworte (`assets/www/ki.js`,
`parseDescription(text)` -> Vorlage/Parameter/Sicherheit/
Warnungen/Erklärung, gemeinsame Logik mit Desktop, alle
30 Generator-Vorlagen, mm/cm, „90x60x32“, Durchmesser,
M4, Zahlwörter, Schild-Text). Einfach-Modus: nur
Beschreibung, Vorschau, Maße sichtbar und änderbar,
Warnungen in einfacher Sprache, sichere Vorgaben
(Wandstärke mind. 1,6 mm), Druckbarkeit (Bett/Wand/
geschlossen) muss bestehen, sonst Speichern/Slicen
freundlich blockiert; bei niedriger Sicherheit Rückfrage
statt still erzeugen; kein Server/Modell/Parameter
sichtbar. Experte: zusätzlich KI-Server-Anbindung ans
eigene PC-DruckWerk (Handy = Fernbedienung, PC rechnet;
Adresse + PIN in der App, nur private Netze
Heimnetz/Hotspot/VPN, POST `/ki/erstellen` mit
`X-DruckWerk-PIN`, Status/Warteschlange über
GET `/ki/status/:id`, Ergebnis Vorlage/Maße/STL-Import
nach Prüfung, ehrliche Fehler), optional lokales Modell
(Ollama/OpenAI-kompatibel, Standard aus, nur private
Netze), Verlauf und Freiform/Baukasten nur dort. Kein
Konto-Zwang, keine fremde Cloud als Standard, PIN/
Schlüssel nur in der App (nicht in der Sicherung, nicht
im Log), lokaler Server weiter standardmäßig aus, keine
neuen Berechtigungen. Handbuch-Kapitel „KI: Teil
beschreiben“, Tests `tests/test_ki.js` (inkl. Mock-Server
PIN/Warteschlange/Status). Dazu aufklappbares
Gruppen-Seitenmenü (Bibliothek/Modelle/Teile/Slicen/
Drucker/Server/Mehr) mit gespeicherten Unterordnern,
aktiver Gruppe offen, Einfach wenige Hauptpunkte und
Experte alles. Dazu Politur: ruhigere Karten, große
Touch-Ziele, Suche/Experten-Suche entprellt,
Generator-Vorschau pro Bild, Karten außerhalb des
Bildschirms überspringbar, Bilder lazy/async.

Davor v2.5.3: Großer Katalog mit 236 Druckermodellen und 249 Filamentprofilen (44 Typen, Suche/Filter/Favoriten/eigene Einträge, ehrlich als engine/profil/abgeleitet markiert; Katalogdrucker slicen am PC/extern, Filamentwerte wirken bei Anycubic in der App). Details: KATALOG-DRUCKER-FILAMENTE.md. Dazu Scroll-Korrektur Startseite Einfach-Modus: sticky deckende Kopfzeile mit Höhen-Ausgleich beim Schrumpfen (kein Springen/Flackern, Schritte/Suche/Karten scrollen sauber darunter durch, alle Designs). Dazu übersichtlicher: Druckplatte geführt erklärt (Modell drauflegen → Anordnen mit großen Verschieben-/Größe-Knöpfen → Zusammen slicen, ACE/Hinweise eingeklappt), Teile-Generator neu geordnet (Kategorie → Vorlage → Maße → Vorschau → Speichern/Slicen/Platte, Baukasten getrennt), „Modelle finden“ als Link-Reiter zu den Plattformen (ein Suchfeld, Kategorie-Karten Halter/Boxen/Werkstatt/Zuhause/Figuren/Ersatzteile, Quellen-Chips und große Karten MakerWorld/Printables/Thingiverse/MyMiniFactory/Cults3D/Thangs/GrabCAD; Printables direkt verbunden über öffentliche API mit Bild/Autor/Lizenz, andere öffnen die offizielle Suche mit Suchbegriff und danach Import; Experte mit Filter Quelle/Lizenz/Format/Sortierung, eigenen Links und Verlauf). Seitenmenü: Hauptreiter heißt wieder „Server“ mit Unterpunkten „Handy“ (Server einschalten/Adresse/QR/PIN/Hotspot) und „PC“ (PC verbinden/Handshake/PC-Server); Startkarte erklärt weiter „Handy/PC verbinden“.

Neu in v2.5.2: Deutlich übersichtlicher – Einfach-Modus
als Standard (große Karten, wenige Knöpfe, geführte
Schritte Modell wählen → Drucker/Filament → Slicen →
Drucken, einfache Sprache, freundliche Warnungen mit
Lösung), Experten-Modus für alle Einstellungen/
Oberflächen (115/525 im Slicer wie bisher), Umschalter
überall erreichbar (Start, Seitenmenü, Einstellungen,
Slicer, Hilfe-Leiste) und gespeichert, Startseite mit
Hauptwegen (Bibliothek, Modelle finden, Teile erstellen,
Slicen, Drucker, Handy/PC verbinden), Hilfe/Handbuch an
jeder Stelle, große Schrift/Touch-Ziele, gute Kontraste
in Original/Hell/Dunkel. Keine Funktion verloren,
Server weiter standardmäßig aus, keine neuen
Berechtigungen. Handbuch-Kapitel „Einfach oder Experte“.
Davor v2.5.1: Teile-Generator maximiert (gemeinsame
Logik mit Desktop): 70 Vorlagen in Kategorien (Boxen &
Deckel, Halter & Mechanik, Mechanik, Schrauben & Muttern,
Schilder & Text, Haushalt) plus freier Baukasten
(Quader/Zylinder/Kugel/Kegel/Torus/Text, Bohrungen,
Muster, Boss, Spiegeln, Skalieren). Suche, Kategorie-
Filter, Favoriten/Zuletzt, Schieberegler+Zahlenfeld,
Text- und Auswahl-Parameter, Live-3D mit Bett,
Voreinstellungen (inkl. eigener), Rückgängig, Warnungen
mit Übernehmen-Knopf, Druckbarkeits-Anzeige
(Bett/Wand/manifold), Speichern/Slicen/Platte/Teilen
wie bisher. Alle Standard-Meshes manifold getestet.
Neu in v2.5.0: Experten-Modus im Slicer mit allen 525
Einstellungen wie Anycubic Slicer Next/OrcaSlicer
(Prozess 300, Filament 116, Drucker 109, Katalog
settings-catalog.js, gemeinsame Logik mit Desktop):
Umschalter Standard (115)/Experte (525), Bereiche und
Gruppen, Suche über Name+Key, geänderte Werte markiert,
Zurücksetzen pro Bereich/gesamt, Werte pro
Drucker+Filament gespeichert, Presets/„Mein Profil"
bleiben. Geänderte Prozess-/Filamentwerte gehen
zusätzlich zu den Standardwerten an die Orca-Engine
(JNI setSelection); Druckerwerte nimmt die JNI-
Schnittstelle nicht an – gespeichert + als
Expertenprofil (JSON) exportierbar/importierbar,
beim Slicen gilt das Maschinenprofil. post_process
wird nie an die Engine gegeben.
Neu in v2.4.5: Eigener Reiter „Server“ im Seitenmenü (plus
Schnellzugriff-Karte in Mehr) mit großem Ein/Aus-Schalter,
Status (aus/läuft/wartet), Adresse + QR-Code groß, Netzart
WLAN/Hotspot, PIN, Upload, Hotspot/mobile Daten, „Server
läuft in“ und Autostart/Akku/Auto-Aus als aufklappbare
erweiterte Einstellungen; in den Einstellungen nur noch
Verweis-Karte. „Wie druckst du?“ ist jetzt echte
Ersteinrichtung (Assistent: Willkommen, Sprache/Design,
Drucker, Druckweg, passende Einrichtung, Server optional,
Zusammenfassung; überspringen jederzeit) – automatisch nur
bei neuer Installation ohne Daten, Bestandskunden (HA/Daten)
sehen ihn nicht; Neustart in den Einstellungen.
Neu in v2.4.4: Fix aus echtem Web-Test – PIN-Login des lokalen Servers geht jetzt auch über Hotspot-Adresse (10.x) und nach Netzwechsel (Origin/Referer normalisiert gegen Host + Bind-Adresse geprüft, öffentliche Origins bleiben draußen), Weboberfläche heißt überall DruckWerk, freundliche Fehler (PIN falsch, Sitzung abgelaufen, Seite neu laden).
Neu in v2.4.3: Lokaler Server unterwegs ohne WLAN – Schalter
„Auch über Hotspot/mobile Daten erlauben“ (Standard aus) +
Netzwerkmodus nur WLAN / nur Hotspot / WLAN und Hotspot,
Hotspot-Adresse/QR, Datenvolumen-Warnung, PIN bleibt Pflicht,
keine neue Berechtigung (Hotspot schaltet Nutzer in Android ein).
HA unterwegs über Fern-Adresse (https) oder WireGuard gestärkt.
Davor v2.4.2: Menü-Knopf in sticky Kopfzeile. Neu in v2.2.2: Design-Schalter in eigener Einstellungen-Ansicht
(Seitenmenü unten + Karte in Mehr), dort auch Meldungen,
Verbindungs-Verweise und App-Info. ACE-Status wird zuerst über
Home Assistant geladen (Slot-Sensoren/Attribute der Integration;
liefert sie keine Slot-Details, sagt die App das ehrlich), LAN
bleibt Alternative, Cloud direkt geht nicht ohne Anycubic-Secret. Davor v2.2.1: untere
Navigation entfernt, Navigation nur noch über Aufklapp-Menü
oben links (Seitenleiste wie Muse) mit Schnellzugriffen. Edge-to-Edge-Insets werden nativ als
CSS-Variablen an die Oberfläche gegeben (Kopf unter Statusleiste,
Inhalte über Navigationsleiste). Davor v2.1: Android 16 (API 36, compileSdk/targetSdk 36,
minSdk weiter 29), Edge-to-Edge mit Insets in allen Designs,
Vorhersage-Zurück-Geste, WebView-Härtung. Funktionen wie v2.0:
Import eigener STL/3MF/G-Code-Dateien mit Ordnern/Tags/ Import eigener STL/3MF/G-Code-Dateien mit Ordnern/Tags/
Notizen, G-Code-Schichtvorschau, mehrere Objekte auf der Druckplatte
mit ACE-Objektfarben, Filament-Verwaltung, Druck-Verlauf,
Benachrichtigungen, Sicherung Export/Import (ohne Tokens).

- Paket: `de.oskar.druckarchiv`, Version 2.6.0 (versionCode 28), minSdk 29 (Android 10+, nur arm64), targetSdk/compileSdk 36 (Android 16)
- Fertige APK: `~/workspace/your_files/druckarchiv-app/DruckWerk-2.6.0.apk`
  (eindeutiger Dateiname mit Version; `Druckarchiv.apk` ist dieselbe Datei)
- Berechtigungen: INTERNET + ACCESS_NETWORK_STATE + POST_NOTIFICATIONS
  (Anfrage nur beim Einschalten der Druck-Meldungen; LAN-/HA-Status/
  Upload/Steuerung, Cloud-Seite öffnen). Netzwerk nur bei geöffneter
  Drucker-Ansicht (Aktualisieren alle 30 s) bzw. auf Antippen beim
  Senden/Steuern, kein Hintergrund-Polling. Klartext-HTTP nur für
  den LAN-Handshake/Upload mit dem Drucker im Heimnetz.
- Inhalt: 34 Modelldateien (33 STL + 1 3MF) in 5 Projekten, 3D-Ansicht
  (drehen/zoomen/verschieben), Suche, Maße in mm, Datei teilen/exportieren
- Slicer v1.5 (Etappe 5): echte Orca/libslic3r-Engine in der App,
  Einstellungen so nah wie möglich 1:1 an Anycubic Slicer Next:
  115 Einstellungen in Gruppen (Schnell, Qualität, Wände &
  Oberflächen inkl. Ironing, Infill, Stützen, Haftung,
  Geschwindigkeiten & Beschleunigung, Kühlung & Filament,
  Sonstiges), Suche in den Einstellungen, Anycubic-Prozess-Presets
  pro Drucker (Kobra S1: 0,12–0,28, nur 0,20 echt im Profilpaket,
  Rest daraus abgeleitet und markiert; Kobra 3 V2: 0,08–0,28 inkl.
  High Quality; i3 Mega S: 0,15/0,20/0,30) und Filament-Presets
  PETG/PLA/ABS/TPU mit echten Anycubic-Werten, „angepasst“-
  Markierung + Zurücksetzen, eigene Einstellungen pro
  Drucker+Filament gespeichert, Profil-Import aus Slicer Next
  (Profil-JSON oder kleine G-Code-Datei mit Konfigurationsblock;
  Token-/Passwort-Felder werden ignoriert und nie gespeichert),
  Ergebnis mit Druckzeit, Filament g + m, Schichten, optionalen
  Kosten (€/kg einstellbar, Standard aus) und deutschen Warnungen.
  Schema: assets/www/slicer.js, Presets generiert per
  gen_slicer_presets.py nach assets/www/slicer-presets.js.
  ACE-Slot-Auswahl (gespeichert, Mehrfarbe später), G-Code teilen.
  Herkunft/Lizenz: ORCA-ENGINE.md.
  APK dadurch ca. 33 MB. Backup der v1.1: Druckarchiv-v1.1-backup.apk.
  Drucker-Verbindung v1.3 (Etappe 3, nur lesend): Tab „Drucker" mit
  Modus pro Drucker (Cloud oder LAN), LAN-Status direkt vom Drucker.
  Etappe 4 (v1.4): „Über Cloud drucken" als empfohlener Weg (G-Code
  bereitstellen, Upload/Start in der Anycubic-App, Webseite als
  Upload-Alternative; kein Anycubic-Secret in der App) und
  LAN-Senden/Steuern als Alternative mit Warnung (LAN-Modus wirft
  den Drucker aus Konto und Home Assistant): Upload mit Fortschritt,
  Druckstart nur nach Sicherheitsbestätigung und Bereit-Prüfung,
  Pause/Fortsetzen/Abbrechen mit Bestätigungsdialog. Home-Assistant-
  Brücke ist tragfähig, braucht aber erst einen Spike an des Nutzers HA
  und ist in v1.4 nicht eingebaut. Details/Grenzen:
  DRUCKER-VERBINDUNG.md.
- Designs v1.5: Umschalter in den Einstellungen mit drei Designs –
  „Original“ (Standard, helles Creme/Salbei wie druckarchiv.com),
  „Hell“ (neutrales Weiß/Hellgrau) und „Dunkel“ (echtes Schwarz/
  neutrales Dunkelgrau seit v1.5.1, Akzent Orange, 3D-Modell heller
  gezeichnet, Statusleiste schwarz).
  Auswahl wird gespeichert, ohne Flackern beim Start.
- Design v1.1: helle Oberfläche angelehnt ans Original von druckarchiv.com
  (warmes Off-White/Salbei, cremefarbene Karten, Braun/Orange als Akzent),
  Statistik-Leiste, Tabs Ordner/Dateien, Format-Filter, Sortierung,
  Grid/List-Umschalter, Favoriten (Stern, lokal gespeichert),
  echte Modell-Vorschaubilder auf den Karten

## Neu bauen

```sh
./build.sh
```

Das Skript kopiert die Modelle frisch aus den Originalordnern und rendert
die Vorschaubilder aus der Geometrie (`prepare_assets.py`, braucht Pillow),
prüft die JS-Syntax und die UI-Logik (`tests/test_ui.js`) und baut/signiert
die APK mit aapt2 + javac + d8 + zipalign + apksigner (kein Gradle).
JDK und Android-SDK liegen unter `tools/` (Temurin JDK 21,
Android Build-Tools 36.0.0 (zipalign -P 16 fuer 16-KB-Seiten), Plattform android-36 (beides direkt von dl.google.com in tools/sdk gelegt)).

`keystore.jks` + `keystore.pass` nicht löschen und nicht weitergeben:
Nur mit derselben Signatur lassen sich Updates über die installierte
App installieren. Für ein Update `versionCode`/`versionName` im
`AndroidManifest.xml` erhöhen und neu bauen. Favoriten und Einstellungen
liegen im App-Speicher (WebView DOM Storage) und bleiben bei einem
Update über die installierte Version erhalten.

## Tests

```sh
python3 prepare_assets.py
node tests/test_parser.js
node tests/test_ui.js
node tests/test_printers.js
node tests/test_slicer.js
node tests/test_import.js
python3 tests/host_slice_test.py   # echte Orca-Engine auf dem Host
```

`test_parser.js` testet STL- (binär + ASCII) und 3MF-Parser gegen alle
34 echten Dateien, `test_ui.js` die UI-Logik (Startseite, Favoriten,
Ordneransicht, Vorschaubilder, Drucker- und Slicer-Ansicht) mit einem
DOM-Stub in Node, `test_printers.js` Status-Anzeige, Steuerknöpfe,
Sende-Prüfung, Sicherheitsliste und Cloud-Schritte mit Mock-Daten,
`test_slicer.js` Schema/Presets/Overrides/Profil-Import (inkl.
Secret-Filter). LAN-Handshake und Kommandos haben JVM-Tests
(TestLanProtocol, TestLanCommands), die build.sh mitlaufen lässt.
`host_slice_test.py` sliced die Aufbewahrungsbox mit OrcaSlicer für
Linux (tools/orca-host, nur Testwerkzeug, nicht in der APK) in fünf
Varianten (0,28 schnell PETG ohne Brim, 0,20 Standard, Arachne,
Baumstützen, Ironing) mit denselben Profilen/Overrides wie die App
und prüft G9111, Temperaturen, Schichtzahl und Filament.

## Etappe A (v2.0-Vorbereitung, Version bleibt 1.5.1)

- **Eigene Dateien importieren**: STL/3MF/G-Code über die
  Android-Dateiauswahl (`ACTION_OPEN_DOCUMENT`, keine
  Storage-Berechtigung, max. 64 MB). Kopie nur im App-internen
  Speicher (`filesDir/imports/<id>_<name>`, Vorschaubild
  `<id>.thumb.jpg` aus der Geometrie erzeugt). Importierte
  STL/3MF laufen in 3D-Vorschau und Slicer wie eingebaute Modelle
  (Slicer-/Share-Pfad `imports/<internalName>`); G-Code zeigt
  Metadaten + Textausschnitt (Kopf/Ende) und lässt sich
  teilen/speichern (Schicht-Vorschau: Etappe B).
- **Eigene Ordner** anlegen/umbenennen/löschen. Beim Löschen fallen
  Dateien in den Sammelordner „Importiert“ zurück (werden nicht
  mitgelöscht, Bestätigung sagt das). Datei verschieben/löschen mit
  Bestätigung. **Tags/Notizen** pro Datei, auch für eingebaute
  Modelle (dort nur Metadaten). Suche/Filter über Name, Ordner,
  Tags, Notizen; Formatfilter inkl. G-Code. Eigene Dateien/Ordner
  können Favoriten sein.
- **Filament** (Tab „Mehr“ → Filament-Spulen): Spulen mit Material,
  Farbe, Hersteller, Gesamt-/Restgewicht, optional ACE-Slot;
  Suche, Restmenge manuell anpassbar (±10 g, Bearbeiten). Nach
  Slice/Cloud/LAN-Start und im Verlauf gibt es „Filament abziehen“
  mit Gramm-Vorschlag – abgezogen wird nur nach Bestätigung.
- **Druck-Verlauf** („Mehr“ → Druck-Verlauf, max. 500, nur lokal):
  Slice-Ergebnisse, Cloud-Anleitung (Ergebnis ehrlich
  „unbekannt“), LAN-Upload/-Start/-Steuerung (Ergebnis nur, wenn
  beobachtet). Einträge einzeln oder alles löschen (Bestätigung).
  JS-API für Etappe C: `window.DruckVerlauf.add({type, fileName,
  printer, material, estTimeSec, filamentG, result, source, note})`
  (type z. B. `ha-upload`/`ha-start`; result `gesliced|gesendet|
  gestartet|pausiert|fortgesetzt|abgebrochen|fertig|fehler|
  unbekannt`), plus `.list()/.remove(id)/.clear()/
  .markFilamentDeducted(id, spoolId, grams)`.
  Für Etappe B: `window.EigeneDateien.open(id)` →
  `{file, slicePath, readBase64(), readText(), share()}`.
- **Sicherung** („Mehr“ → Sicherung): Export/Import als eine
  JSON-Datei (teilen/speichern bzw. Dateiauswahl) mit Favoriten,
  Ordnern, Tags/Notizen, Slicer-Einstellungen/Profilen inkl.
  „Mein Profil“, Filament, Verlauf, Design. Importierte
  Modelldateien selbst sind **nicht** enthalten (nur Metadaten);
  fehlende Dateien werden vor/nach dem Wiederherstellen ehrlich
  angezeigt und in der Bibliothek markiert. Wiederherstellen nur
  mit Zusammenfassung + Bestätigung; eigene Ordner/Dateien werden
  zusammengeführt (nichts wird gelöscht), Favoriten/Slicer/
  Filament/Verlauf werden überschrieben. Token-/Passwort-ähnliche
  Felder werden beim Export und Import herausgefiltert
  (`sanitizeSecrets`, mit Test in `tests/test_import.js`).
- Datenmodell (localStorage, Präfix `druckarchiv.`): `myFolders`,
  `myFiles`, `fileMeta` (Schlüssel: Asset-Pfad oder `my:<id>`),
  `filamentSpools`, `printHistory`; dazu die bestehenden
  `favFolders`/`favFiles`/`sliceProfilesV15`/`theme`.
- Keine neuen Berechtigungen, kein Brim-Standard geändert,
  Version/Dateiname unverändert (1.5.1).
