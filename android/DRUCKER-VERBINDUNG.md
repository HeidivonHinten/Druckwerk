> Historisch / entfernt in v2.10.9: DruckWerk ist nur noch für des Nutzers Anycubic-Drucker. Dieses Dokument beschreibt den alten Stand und keine aktuelle Funktion.

# Drucker-Verbindung – Herkunft und Grenzen

Stand: 15. Dezember 2026. Etappe 3 (v1.3) war nur lesend;
Etappe 4 (v1.4) ergänzt Cloud-Druckweg und LAN-Senden/Steuern,
siehe Abschnitt am Ende.

## Anycubic Cloud: kein direkter API-Zugriff in der App

Geprüft im Quellcode der Community-Projekte
`ljschmitt/hass-anycubic_cloud_v3` (GPL-3.0), `bloodf/kobracontrol`
(GPL-3.0), `Nino6689/hass-anycubic` (GPL-3.0-or-later) und
`0xnolanyu/anycubic-mcp` (MIT):

- Jeder REST-Request an die inoffizielle Workbench-API
  (`cloud-universe.anycubic.com/p/p/workbench/api`) muss mit einer
  MD5-Signatur versehen werden, die ein statisches Anycubic-App-Secret
  enthält. Alle geprüften Projekte haben dieses Secret hartcodiert
  eingebettet; Herkunft ist das offizielle Slicer-Binary
  (`libcloud_sdk_cpp`) bzw. Vorgängerprojekte.
- Auch der Token aus Anycubic Slicer Next allein reicht nicht: Der
  Austausch gegen den eigentlichen API-Token braucht dieselbe
  Signatur. Cloud-MQTT braucht in der HA-Linie zusätzlich ein
  mitgeliefertes Anycubic-Client-Zertifikat samt privatem Schlüssel.
- Es gibt keinen belegten secret-freien Weg und keine offizielle API.

Entscheidung: **Kein fremdes App-Secret und kein Fleet-Zertifikat in
der APK.** Das wäre ein fremdes Geheimnis in des Nutzers App und könnte
sein Konto gefährden (inoffizielle API, Anycubic kann sie jederzeit
ändern oder Konten einschränken). Stattdessen öffnet die App die
offizielle Anycubic-Cloud-Seite (`https://cloud-universe.anycubic.com/`)
im Browser; Nutzer meldet sich dort selbst an und sieht seine
Cloud-Drucker mit Status/Fortschritt. Die App speichert keine
Cloud-Zugangsdaten und keinen Token.

Falls Anycubic eine offizielle API mit eigenen Zugangsdaten anbietet,
kann der direkte Cloud-Status nachgerüstet werden; Protokoll und
Feldnamen sind aus den Community-Projekten dokumentiert
(Endpunkte u. a. `getPrinters`, `printer/info`, `getProjects`;
Statusfelder wie `device_status`, `is_printing`, `parameter`,
`multi_color_box`, Job-Felder wie `progress`, `remain_time`,
`settings.curr_layer/total_layers`).

## LAN (lokal im Heimnetz): direkter Status in der App

Protokoll-Fakten aus den Community-Projekten
`chrisfore/anycubic_ha_local` (Handshake zuerst öffentlich
dokumentiert) und `Nino6689/anycubic-lan` (MIT, Protokoll-Doku aus
Mitschnitten an Kobra S1/Kobra X); eigene Java-Implementierung in
`LanClient.java` / `LanProtocol.java` / `MqttClient.java`, kein Code
kopiert:

1. `GET http://<ip>:18910/info` – `ctrlType: "lan"` = LAN-Modus an,
   `"cloud"` = LAN-Modus aus (App meldet das auf Deutsch).
2. Signierter POST an die `ctrlInfoUrl` (MD5-Signatur aus dem
   Token des Druckers), Antwort AES-128-CBC-verschlüsselt mit den
   MQTT-Zugangsdaten, die der Drucker selbst herausgibt.
   **Kein eingebettetes Anycubic-Secret, kein Fleet-Zertifikat.**
3. MQTT 3.1.1 über TLS zum Drucker-Broker (Port 9883,
   selbstsigniertes Zertifikat ohne Prüfung, Verbindung bleibt
   verschlüsselt im Heimnetz), Status-Anfragen `info`, `tempature`
   (Firmware-Schreibweise), `multiColorBox` (`getInfo`),
   `peripherie`; Antworten werden gesammelt und angezeigt:
   Online/Status, Fortschritt, Schicht, Restzeit, Dateiname,
   Düsen-/Bett-Temperaturen (Kammer nur wenn > 0 gemeldet),
   ACE-Slots mit Material/Farbe/Restmenge wenn gemeldet.

Sicherheits-Entscheidungen:

- Zugangsdaten/Token nur im Speicher, nie gespeichert, nie geloggt.
  Die signierte Upload-URL aus der Discovery-Antwort wird nicht
  verwendet und nirgends angezeigt.
- Broker- und Control-Host werden auf die eingegebene IP gezwungen;
  der Drucker kann die App nicht auf eine andere Adresse schicken.
- In v1.3 nur lesend; Upload/Steuerung ab v1.4, siehe Etappe 4.
- Kamera (HTTP-FLV auf Port 18088, kein MJPEG) ist nicht enthalten
  und für eine spätere Etappe vorgesehen.

Der LAN-Modus am Drucker schaltet Cloud/App/KI-Fehlererkennung aus;
ein Drucker kann nicht gleichzeitig in beiden Modi sein. Nach
Community-Berichten entfernt der LAN-Modus den Drucker aus dem
Anycubic-Konto, und Ausschalten stellt ihn nicht automatisch wieder
her (Neu-Kopplung nötig) – die App warnt davor. Gleiches Protokoll
für die ganze Generation (Kobra S1 = Modell-ID 20025, Kobra 3 V2 =
20027); S1 und K3 V2 sind in den Community-Projekten nutzervalidiert,
auf des Nutzers Geräten ist es noch nicht getestet. Der Drucker lässt nur
eine LAN-Verbindung zur Zeit zu (Slicer Next/Home Assistant können
die App verdrängen) – die App meldet das auf Deutsch. Lizenzen der
geprüften Projekte: anycubic_ha_local und anycubic-kobra-s1-cli
AGPL-3.0-or-later, kobracontrol GPL-3.0, kobra-lan-monitor und
anycubic-lan MIT; übernommen wurden nur Protokoll-Fakten, kein Code.

## Berechtigungen

- `INTERNET`: Cloud-Seite öffnen, LAN-Verbindung zum Drucker.
- `ACCESS_NETWORK_STATE`: Verbindungsfehler verständlich melden.
- Klartext-HTTP nur für den lokalen LAN-Handshake mit dem Drucker
  (private IP); Cloud nur per HTTPS im Browser.
- Netzwerk nur bei geöffneter Drucker-Ansicht (Aktualisieren alle
  30 s), beim Senden/Steuern auf Antippen, kein Hintergrund-Polling.

## Etappe 4 (v1.4): Drucken – Cloud zuerst, LAN als Alternative

Nutzer will möglichst über die Cloud drucken, weil der LAN-Modus den
Drucker aus dem Anycubic-Konto und damit aus Home Assistant wirft.
Reihenfolge in der App deshalb: **Cloud = Empfehlung, LAN =
Alternative zuhause mit deutlicher Warnung.**

### Cloud-Weg in der App (kein Secret, keine Zugangsdaten)

Recherche-Stand 15. Dezember 2026:

- **Anycubic-Handy-App ist der belegte Weg** für Upload + Start +
  ACE-Zuordnung ohne LAN: Me → Management → Cloud Space →
  Printable → + → eigene `.gcode` hochladen (bis 200 MB), Drucker
  wählen, Filament prüfen, „Start Now“. Offizieller App-Printing-
  Guide (Beispiel Kobra S1) + Community-Pfade. Stolperstein: Der
  Filamenttyp im G-Code muss zum ACE-Eintrag passen (z. B. PETG vs.
  PETG-HS), sonst bleibt „Start Now“ deaktiviert.
- **Offizielle Cloud-Webseite** `https://cloud-universe.anycubic.com/file`
  (nicht das alte cloud.anycubic.com): Upload eigener Dateien ist
  belegt (offizielle Doku alt/Resin + Community aktuell), Dateien
  synchronisieren in die App. Druckstart/Pause/Abbruch/Kamera für
  FDM (S1/K3 V2) auf der Webseite sind **nicht offiziell belegt**
  (nur Community-Indizien). Die App beschriftet die Webseite
  deshalb ehrlich als Upload-Weg und lässt Nutzer in der
  Anycubic-App starten, bis ein Test von ihm das Gegenteil zeigt.
- App-Ablauf „☁ Über Cloud drucken“ nach dem Slicen: Anleitung auf
  Deutsch (Datei speichern → Anycubic-App-Upload → Drucker/Filament
  prüfen → Bett frei/sauber → Start Now → erste Schicht
  beobachten), G-Code speichern/teilen mit klarem Dateinamen,
  danach Knopf zur offiziellen Cloud-Webseite. Plain `.gcode`
  (kein `.gcode.3mf`, das der S1 nicht zuverlässig druckt).
  Kein eingebettetes Anycubic-Secret, keine gespeicherten
  Zugangsdaten; Anmeldung nur in Anycubic-App/Webseite selbst.

### Home-Assistant-Brücke: tragfähig, aber erst Spike, dann Bau

Geprüft: `ljschmitt/hass-anycubic_cloud_v3` (GPL-3.0, Domain
`anycubic_ha_integration`). Die Integration kann Status,
Pause/Fortsetzen/Abbrechen (Button-Entities) und sogar
Upload+Start (`print_and_upload_save_in_cloud` /
`print_and_upload_no_cloud_save` mit Datei über HAs
`/api/file_upload`, optional `slot_number`). Kein Start einer
bereits in der Cloud liegenden Datei per file_id. Die App könnte
über des Nutzers HA-REST-API mit Long-Lived Token steuern (Token nur in
der App, Android Keystore), ganz ohne Anycubic-Secret in der App;
Discovery von `config_entry`/`printer_id` per HA-WebSocket-API
(Entity Registry), sonst manuelle Eingabe.

**In v1.4 bewusst nicht eingebaut:** Die Integration ist jung,
S1 nur mit Basisfunktionen bestätigt (K3 V2 besser getestet),
Anycubic-Token-/API-Änderungen brechen sie erfahrungsgemäß immer
wieder, HA-`file_upload` hat ein Größenlimit (10–16 MB, zu
prüfen), und ein HA-Token gibt Zugriff aufs ganze Home Assistant.
Nächste Etappe: erst Spike an des Nutzers echtem HA (Discovery, Status,
Pause/Abbruch am Testdruck, kleiner G-Code Upload+Start,
Slot-Zuordnung, S1 gesondert), dann als optionale Verbindung mit
eigenem HA-User, Keystore-Ablage, Trennen-Knopf und klaren
Fehlermeldungen bauen. Cloud-App-Weg bleibt Fallback, Kamera über
HA-REST nicht versprechen (keine camera-Entity).

### LAN-Senden/Steuern in v1.4 (mit Warnung)

Protokoll-Fakten aus `Nino6689/anycubic-lan` (MIT, S1
hardware-validiert), `dimartin/anycubic-kobra-s1-cli`
(AGPL-3.0-or-later, S1 getestet), `chrisfore/anycubic_ha_local`
(AGPL-3.0-or-later, S1/S1 Max); eigene Implementierung, kein Code
kopiert:

- Upload: `fileUploadurl` frisch aus `GET :18910/info`, Host auf
  eingegebene IP gezwungen, `POST /gcode_upload?s=<token>`
  (Token nie anzeigen/loggen), Multipart `filename` + `gcode`,
  `X-File-Length`, Fortschritt client-seitig, Abbrechen per
  Verbindungskappung. Antwort `code:200`, `data.gcode` =
  gespeicherter Name. Kein druckerseitiges Größenlimit belegt;
  App deckelt bei 200 MB.
- Start: MQTT `web/printer/<modelId>/<deviceId>/print`,
  `type:"print"`, `action:"start"`, S1-validierte Minimalform
  (`taskid:"-1"`, `filepath:"/"`, `filetype:1`, reduzierte
  `task_settings`, `ams_settings` mit `ams_index = Slot-1`,
  Material/Farbe aus ACE-Status wenn gemeldet; externe Spule
  `use_ams:false` + leeres Mapping). Ohne `ams_settings` lehnt
  der S1 mit 10115 ab. Fehlercodes 10101/10110/10111/10115/11503
  werden auf Deutsch erklärt. Start-Rückmeldung wird abgewartet;
  keine Bestätigung heißt „prüfen, nicht nochmal starten“.
  Nie automatischer Start nach Upload, nie automatischer Retry.
- Pause/Fortsetzen/Abbrechen: gleiches Topic, `action`
  pause/resume/stop, `data:{taskid:"-1"}`, je mit
  Bestätigungsdialog (Abbrechen besonders deutlich).
- Vor Upload und vor Start Bereit-Prüfung per Status: Nur positiv
  gemeldeter freier Drucker ohne Job zählt; läuft/pausiert er,
  wird nichts gesendet/gestartet (abgelehnter Start kann sonst
  den Job-Datensatz des laufenden Drucks überschreiben, 10101).
- **Kobra 3 V2:** Upload/Start dort in keinem Community-Projekt
  hardware-validiert (S1/S1 Max/K3 Max/X belegt, K3 nur
  Status/Steuerung). Gleiches Protokoll ist plausibel, muss auf
  des Nutzers K3 V2 erst mit Wegwerf-Test verifiziert werden.
- Warnung in App und hier: **LAN-Modus entfernt den Drucker aus
  Anycubic-Konto und Home Assistant**, Neu-Kopplung nötig, nur
  eine LAN-Verbindung zur Zeit (Slicer Next/HA verdrängen die App).

## Etappe C: Home-Assistant-Brücke, Meldungen, Kamera

Die App steuert die Drucker über des Nutzers eigenes Home Assistant
(REST-API + Integration `hass-anycubic_cloud_v3`, Domain
`anycubic_ha_integration`) – ganz ohne Anycubic-Secret in der App
und ohne LAN-Modus: Die Drucker bleiben im Anycubic-Konto und in
Home Assistant. Cloud-Weg bleibt Empfehlung, HA-Weg daneben,
LAN mit Warnung zuletzt.

- **Einrichtung:** eigener HA-Benutzer empfohlen, Long-Lived Token
  (Profil → Sicherheit) nur in der App ins Passwort-Feld eingeben.
  Ablage verschlüsselt mit Android Keystore (AES-256-GCM, HaStore);
  alle HA-Aufrufe laufen in Java (HaClient, Allowlist: `/api/`,
  `/api/states`, `/api/services`, `/api/services/<domain>/<service>`,
  `/api/file_upload`, `/api/camera_proxy/<entity>`). Die Oberfläche
  bekommt den Token nie zurück; er steht nie in Sicherung, Verlauf,
  Log oder Fehlermeldungen. Trennen-Knopf löscht Token + Adressen.
  http nur zu Heimnetz-Adressen (private IP/.local), fern nur https.
- **Status/Steuerung:** Entitäten der Integration werden über
  `/api/states` entdeckt (sensor/binary_sensor/button/camera,
  Namens-Heuristik für S1/K3 V2), Nutzer kann die Zuordnung pro
  Drucker korrigieren (seine Wahl gewinnt). Pause/Fortsetzen/
  Abbrechen über Button-Entitäten (`button.press`), sonst über
  Integrations-Aktionen, jeweils mit Bestätigungsdialog.
- **Upload+Start strikt getrennt:** erst G-Code über HAs
  `/api/file_upload` hochladen (startet nichts), dann ausdrückliche
  Start-Bestätigung mit Sicherheitscheckliste, dann genau ein
  `print_and_upload_save_in_cloud` bzw.
  `print_and_upload_no_cloud_save` mit file_id und Slot-Liste
  (Felder werden an die von HA gemeldeten Service-Felder angepasst;
  config_entry/printer_id nur eintragen, wenn die Integration sie
  verlangt). Kein automatischer Start, kein Retry; bei
  Verbindungsabbruch heißt es „prüfen, nicht nochmal starten“.
  Vorher Status-Prüfung: Druckt der Drucker schon, wird nichts
  gesendet. HA nimmt über file_upload nur etwa 10–16 MB an:
  Warnung über 10 MB, ehrliche Ablehnung über 15,5 MB mit
  Cloud-Empfehlung. Kein Start per file_id aus der Cloud.
- **Meldungen:** fertig/pausiert/Fehler aus Statuswechseln (HA,
  bei LAN-Drucken LAN), Verlauf-Eintrag wird aktualisiert, wenn das
  Ergebnis beobachtet wurde. POST_NOTIFICATIONS wird nur beim
  Einschalten angefragt, abschaltbar. Solange die App offen ist,
  Prüfung jede Minute; Hintergrund-Check nur nach ausdrücklichem
  Einschalten, nur während eines laufenden HA-Drucks, per
  JobScheduler frühestens alle 15 Minuten (Android-Grenze, in der
  UI ehrlich erklärt), endet nach dem Druck, Stopp-Knopf vorhanden,
  kein Neustart nach Handy-Neustart.
- **Kamera:** Standbild einer auswählbaren HA-Kamera-Entität über
  `/api/camera_proxy/<entity>` (Token nur in Java), Aktualisieren
  und Auto-Aktualisieren nur bei offener Ansicht. Keine LAN-Kamera
  (HTTP-FLV) – dafür wäre der LAN-Modus nötig. Findet HA keine
  Kamera-Entität (S1 in der Integration offen), sagt die App das
  ehrlich.
- **Grenzen:** Nicht an des Nutzers echtem HA getestet (Mocks + JVM-Tests).
  S1 in der Integration nur Basisfunktionen bestätigt, K3 V2 besser
  getestet. Erster Test zuhause: Verbindungstest, Zuordnung prüfen,
  kleiner Testdruck über HA, erste Schicht beobachten.
