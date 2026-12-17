'use strict';
/* Handbuch (v2.4): alle Anleitungen offline in der App.
   Inhalte sind lokale Daten (MANUAL_CHAPTERS), Suche ist eine
   reine Funktion (manualSearch, Node-testbar in
   tests/test_manual.js). Keine Tokens/Secrets in den Texten –
   Zugangsdaten gehören nur in die jeweiligen Eingabefelder.
   Oberfläche nutzt nur vorhandene Klassen aus style.css
   (card/menu-card/search/printer-card/btn/back/small-note/
   plate-warn/ha-diag-title …), damit Original/Hell/Dunkel
   ohne neue CSS-Regeln funktionieren.
   Hooks für den Koordinator (siehe Bericht):
   - index.html: <script src="manual.js"></script> vor app.js
   - Seitenmenü: data-drawer-nav="#/handbuch" „Handbuch“
   - Einstellungen: Link/Knopf data-nav="#/handbuch"
   - Route in app.js: parts[0]==='handbuch' ->
     parts[1] ? renderManualChapter(parts[1]) : renderManual()
   Zurück-Verhalten wie andere Ansichten: Kapitel zeigt
   „‹ Handbuch“ mit history.back(), Übersicht „‹ Mehr“. */

var MANUAL_VERSION = '2.4.5';

var MANUAL_CHAPTERS = [
{
  id: 'modi', icon: '🧭', title: 'Modi: Einfach, Normal, Experte, Maximal',
  kurz: 'Modus nur in den Einstellungen wählen, keine Funktion geht verloren',
  sections: [
    { t: 'Die vier Modi',
      list: [
        'Einfach: geführt Schritt für Schritt, große Karten, ' +
          'wenige Knöpfe. Nur Beschreibung, Beispiele, ' +
          'Suche, Unterordner und große Vorschau in der Teile-Bibliothek.',
        'Normal: Hauptfunktionen übersichtlich – ' +
          'Teile-Bibliothek mit Suche, Varianten und ' +
          'Unterordnern, extrem große Teile-Bibliothek für alles, ' +
          'Slicer mit 115 Standard-Einstellungen. ' +
          'Standard bei Neuinstallation.',
        'Experte: alle Bereiche, alle 525 ' +
          'Slicer-Einstellungen, Original-Slicer, alle ' +
          'Druckerwege und Server.',
        'Maximal: alles aus Experte plus freier Baukasten ' +
          'und Freiform, Server-Parameter (Modell-Erkennung, ' +
          'Temperatur, Warteschlange abbrechen) und Diagnose.'],
      note: 'Der Modus wird nur in den Einstellungen gewählt ' +
        '(und einmal in der Ersteinrichtung) – kein Schalter ' +
        'auf Start, im Seitenmenü, im Slicer oder in der Teile-Bibliothek. ' +
        'Er wird gespeichert und wirkt sofort. Keine ' +
        'Funktion geht verloren: höhere Stufen zeigen alles ' +
        'der niedrigeren, Werte bleiben gespeichert. Bestand: ' +
        'wer vorher Einfach oder Experte hatte, behält das.' },
    { t: 'Hilfe ist immer da',
      p: ['Das Handbuch erklärt jeden Bereich. Suchen geht ' +
        'oben im Handbuch, z. B. nach Modus, Brim, PIN ' +
        'oder Teile-Bibliothek.'] }
  ]
},
{
  id: 'erste-schritte', icon: '▦', title: 'Erste Schritte',
  kurz: 'Bibliothek, Import, Favoriten, Ordner und Tags',
  sections: [
    { t: 'So findest du dich zurecht',
      p: ['Alles läuft über das Seitenmenü oben links (☰). ' +
        'Eine untere Navigation gibt es nicht. Die Bibliothek ' +
        'ist der Start: deine Projektordner und Dateien als ' +
        'Karten, Liste oder Raster.'],
      steps: [
        'Menü öffnen (☰ oben links) und Bereich wählen, z. B. ' +
          'Bibliothek, Drucker oder Mehr.',
        'In der Bibliothek zwischen „Ordner“ und „Dateien“ ' +
          'umschalten und mit der Suche nach Name, Ordner, ' +
          'Tags oder Notizen filtern.',
        'Karte antippen öffnet den Ordner bzw. die 3D-Ansicht ' +
          'der Datei. Dort kannst du drehen, zoomen und zum ' +
          'Slicer weitergehen.',
        'Zurück geht immer über den „‹“-Knopf oben oder die ' +
          'Zurück-Taste des Handys.'] },
    { t: 'Dateien importieren',
      steps: [
        'Im Seitenmenü „Datei importieren“ antippen (oder den ' +
          'Import-Knopf in der Bibliothek).',
        'STL-, 3MF- oder G-Code-Datei auf dem Handy auswählen. ' +
          'Du kannst auch mehrere Dateien auf einmal nehmen.',
        'Zielordner wählen oder einen eigenen Ordner neu ' +
          'anlegen, dann bestätigen.',
        'Die Datei liegt danach in der Bibliothek und bleibt ' +
          'lokal auf dem Handy – auch offline verfügbar.'],
      note: 'Importierte Dateien kannst du umbenennen, in ' +
        'einen anderen Ordner verschieben oder löschen. Die ' +
        'mitgelieferten Projektdateien bleiben unverändert.' },
    { t: 'Favoriten',
      steps: [
        'Bei Ordner oder Datei auf den Stern ☆ tippen – er ' +
          'wird ★ und der Eintrag taucht unter „Favoriten“ ' +
          'im Seitenmenü auf.',
        'Nochmal auf den Stern tippen entfernt den Favoriten. ' +
          'Die Datei selbst wird nicht gelöscht.'] },
    { t: 'Eigene Ordner, Tags und Notizen',
      steps: [
        'Eigenen Ordner in der Bibliothek anlegen und ' +
          'importierte Dateien hineinsortieren.',
        'Bei einer Datei Tags (Stichworte) und eine Notiz ' +
          'eintragen, z. B. „PETG, Wand 3, passt ans Regal“.',
        'Tags und Notizen werden von der Suche gefunden – ' +
          'so findest du Teile auch ohne den Dateinamen.'],
      note: 'Ordner, Tags, Notizen und Favoriten stecken in ' +
        'der Sicherung (Kapitel „Sicherung“), die ' +
        'Modelldateien selbst nicht.' }
  ]
},
{
  id: 'slicer', icon: '⚙', title: 'Slicer',
  kurz: 'Einstellungen wie Anycubic Slicer Next, Presets, ' +
    '„Mein Profil“, Ergebnis und Kosten',
  sections: [
    { t: 'Slicen Schritt für Schritt',
      steps: [
        'Datei in der Bibliothek öffnen und „Slicen“ antippen ' +
          '(oder ein Teil aus dem Generator / von der ' +
          'Druckplatte slicen).',
        'Drucker wählen: Im Katalog stehen 236 Modelle ' +
          'aller Marken mit Suche, Marken-/Bauraum-Filter, ' +
          'Favoriten und eigenen Druckern. Dazu Filament ' +
          'aus 249 Profilen (44 Typen, Markenprofile, ' +
          'Suche/Filter) und beim ACE den Slot. ' +
          'Ehrlich markiert: „engine“ = echtes Profil in ' +
          'der App (Anycubic), „profil“ = offenes Profil, ' +
          '„abgeleitet“ = Bauraum bekannt, Werte generisch. ' +
          'Katalogdrucker slicen am PC/Desktop oder extern, ' +
          'Filamentwerte wirken bei Anycubic in der App.',
        'Schichthöhe prüfen – dein Schnellprofil ist 0,28 mm. ' +
          'Wände, Infill und Stützen bei Bedarf anpassen.',
        '„Slicen“ antippen und warten. Die echte ' +
          'Orca-Engine rechnet auf dem Handy, ganz offline.',
        'Ergebnis prüfen (Zeit, Filament, Schichten), dann ' +
          'G-Code speichern/teilen oder direkt einen ' +
          'Druckweg wählen (Cloud, Home Assistant, LAN).'] },
    { t: 'Einstellungen und Presets',
      p: ['Die Einstellungen sind wie in Anycubic Slicer Next ' +
        'gruppiert: Qualität, Wände/Oberflächen/Ironing, ' +
        'Infill, Stützen, Haftung, Geschwindigkeiten/' +
        'Beschleunigung, Kühlung/Filament und Sonstiges. ' +
        'Geänderte Werte sind markiert.'],
      list: [
        'Presets: Anycubic-Voreinstellungen pro Drucker und ' +
          'Filament. Antippen lädt sie, deine Änderungen ' +
          'bleiben pro Drucker/Filament-Kombination gespeichert.',
        'Brim ist standardmäßig aus – kein Brim, wenn das ' +
          'Teil flächig steht. Nur einschalten, wenn ein Teil ' +
          'wirklich wenig Auflage hat.',
        'Druckplatte: Standard ist die High Temp Plate (PEI), ' +
          'damit PETG seine Bett-Temperatur (z. B. 70 °C) ' +
          'erreicht statt zu kalt zu laufen.',
        'Ehrlich: Manche S1-Schichthöhen außer 0,20 mm sind ' +
          'aus dem Standardprofil abgeleitet und so markiert. ' +
          'Im Zweifel am Drucker gegenchecken.'] },
    { t: '„Mein Profil“ importieren',
      steps: [
        'In Anycubic Slicer Next ein Teil mit deinem Profil ' +
          'slicen und die kleine G-Code-Datei aufs Handy ' +
          'bringen (oder das Profil als JSON exportieren).',
        'Im Slicer der App „Mein Profil aus Datei ' +
          'importieren“ öffnen und die Datei wählen.',
        'Die App liest die Einstellungen daraus und speichert ' +
          'sie als „Mein Profil“ für diesen Drucker.'],
      note: 'Dafür ist kein Token nötig – importiert werden ' +
        'nur Slicer-Einstellungen aus der Datei.' },
    { t: 'Ergebnis und Kosten',
      list: [
        'Das Ergebnis zeigt Druckzeit, Filament in Gramm und ' +
          'Metern, Schichten und die G-Code-Größe.',
        'Kosten: Filamentpreis in €/kg eintragen (Slicer oder ' +
          'Einstellungen), dann zeigt das Ergebnis die ' +
          'geschätzten Materialkosten. Leer = keine Anzeige.',
        'Schicht-Vorschau: G-Code Schicht für Schicht ' +
          'ansehen, bevor du druckst.',
        'Engine-Warnungen stehen auf Deutsch im Ergebnis. ' +
          'Eine harmlose Warnung (z. B. zur precise-wall-' +
          'Option) heißt nicht, dass der Druck kaputt ist – ' +
          'lies sie, entscheide dann.'] }
  ]
},
{
  id: 'generator', icon: '✚', title: 'Teile-Generator',
  kurz: 'Vorlagen-Karten, Schieberegler, Voreinstellungen, ' +
    'Warnungen, Speichern/Slicen/Teilen',
  sections: [
    { t: 'Teil erzeugen Schritt für Schritt',
      steps: [
        'Generator öffnen und eine Vorlagen-Karte antippen, ' +
          'z. B. Box mit Deckel, L-Winkel / Halterung, ' +
          'Wandhaken, Knopf / Drehgriff, Abstandshalter, ' +
          'Kabelclip, Platte mit Löchern oder Rohrschelle.',
        'Maße mit Schieberegler einstellen oder exakt ins ' +
          'Zahlenfeld tippen – alle Maße in mm.',
        'Vorschau und Maße prüfen: Passt das Teil aufs Bett ' +
          'deines Druckers (S1/K3 V2 ca. 250 mm, i3 210 mm)?',
        'Dann: Speichern (in die Bibliothek), Slicen, ' +
          '„Auf Platte“ legen oder Teilen (STL weitergeben).'] },
    { t: 'Voreinstellungen',
      list: [
        'Jede Vorlage hat Voreinstellungen wie Klein, Mittel, ' +
          'Groß, Stabil oder Sparsam – ein Tipp setzt die ' +
          'Werte, danach kannst du feinjustieren.',
        'Eigene Voreinstellung speichern, wenn du ein Maß ' +
          'öfter brauchst, z. B. „Für M5“.',
        'Favoriten und zuletzt genutzte Vorlagen stehen oben, ' +
          'damit du nicht jedes Mal suchen musst.'] },
    { t: 'Teile-Bibliothek: Kategorien und Varianten',
      p: ['Ab Normal zeigt der Generator die ganze ' +
        'Teile-Bibliothek: 70 Vorlagen und 1060 Varianten in ' +
        '48 Kategorien und 199 Unterordnern – Haken (Wand, Klebe, ' +
        'Doppel, Kopfhörer, Werkzeug, Garderobe, S-Haken, ' +
        'Karabiner), Halter, Boxen und Organizer, Winkel, ' +
        'Knöpfe und Griffe, Kabel, Werkstatt, Zuhause, Bad ' +
        'und Küche, Garten, Auto und Fahrrad, Elektronik, ' +
        'Ersatzteile, Schrauben und Verbindung, Schilder ' +
        'und Text, Spiel und Figuren. Jede Variante hat ein ' +
        'Vorschaubild; Suche, Favoriten (Stern) und Zuletzt ' +
        'stehen oben. Maße und Presets stellst du danach ' +
        'wie gewohnt ein.'],
      list: [
        'Wandhaken-Standard: schmale Platte 28 × 72 mm, ' +
          '5,5 mm dick, Arm 44 mm tief, 22 mm breit, 8 mm ' +
          'stark, Spitze/Lippe, zwei Senklöcher Ø 4,5 mm ' +
          'übereinander (oben Zug, unten Scher), ' +
          'Dreiecksrippe an der Armwurzel. Keine Riesenplatte.',
        'Kopfhörer-Variante: Platte 46 × 60 mm, Arm 48 mm, ' +
          'Auflage 25 mm breit, zwei Löcher. Auch als ' +
          'Unter-Tisch-Variante.',
        'Funktionsteile am besten PETG, 4–5 Wände bei ' +
          'Haken/Haltern, 15–35 % Infill, Last entlang der ' +
          'Schichten, Überhang höchstens 45 Grad – steht ' +
          'als Hinweis an den Vorlagen.',
        'Ehrlich: Die Raster-Box nutzt 42-mm-Rastermaß, ist ' +
          'aber kein Gridfinity-Original. Das Code-Schild ' +
          'ist ein Muster, kein echter QR-Code. Der ' +
          'Karabiner ist nicht zum Klettern oder für ' +
          'schwere Lasten.'],
      note: 'Formen und Maße sind eigene Umsetzungen nach ' +
        'üblichen Maßen aus der Praxis (u. a. alpaco.it, ' +
        'MakerWorld Parametric Wall Hook, CoveHook, ' +
        'MadeGoodDesigns, Vuolti, 3d-scan.online, ' +
        'Genstrio, 3dstisk, speakcad) – nichts kopiert.' },
    { t: 'Freundliche Warnungen',
      p: ['Der Generator warnt in Klartext, statt heimlich ' +
        'Unsinn zu bauen, z. B. wenn eine Wand zu dünn wird, ' +
        'ein Loch zu nah am Rand sitzt oder das Teil größer ' +
        'als das Druckbett ist.'],
      steps: [
        'Warnung lesen – sie sagt, welcher Wert das Problem ' +
          'ist.',
        'Entweder Wert von Hand korrigieren oder den ' +
          'vorgeschlagenen Fix antippen.',
        'Erst speichern/slicen, wenn keine Warnung mehr ' +
          'offen ist oder du sie bewusst akzeptierst.'],
      note: 'Die Teile sind einteilig, mit geraden Kanten und ' +
        'flacher Auflage gebaut – sauber druckbar ohne ' +
        'Stützen und ohne Brim, PETG-tauglich. Trotzdem gilt: ' +
        'Maße am echten Objekt nachmessen, der Generator ' +
        'kennt deine Wand nicht.' }
  ]
},
{
  id: 'druckplatte-ace', icon: '▦', title: 'Druckplatte und ACE-Farben',
  kurz: 'Mehrere Objekte anordnen, Farben zuweisen – und ' +
    'die ehrliche Grenze beim Mehrfarbdruck',
  sections: [
    { t: 'Echte 3D-Ansicht der Druckplatte', p: ['Das Bett ist perspektivisch mit Dicke, Raster, vorne/hinten und Schatten. Modelle stehen als 3D-Körper darauf. Knöpfe: 3D, Von oben, Seitlich, Vorne. Modell ziehen verschiebt es, leere Fläche ziehen dreht die Ansicht, zwei Finger oder Mausrad zoomen. Große Pfeile, Drehen und Größe bleiben unter jedem Modell.'] },
    { t: 'Objekte auf der Platte',
      steps: [
        '„Druckplatte“ im Seitenmenü öffnen und Objekte ' +
          'hinzufügen (aus Bibliothek oder Generator: ' +
          '„Auf Platte“).',
        'Objekt antippen, dann ziehen zum Verschieben. ' +
          'Drehen und Skalieren über die Regler am Objekt.',
        'Warnungen beachten: Überlappung oder Objekt ragt ' +
          'über den Bettrand – dann neu anordnen.',
        'Alles zusammen slicen: ein G-Code für die ganze ' +
          'Platte, mit Gesamtzeit und Gesamtfilament.'] },
    { t: 'ACE-Farben zuweisen',
      steps: [
        'Pro Objekt den ACE-Slot (S1/K3 V2) oder ' +
          '„Extern / Spule“ wählen.',
        'Die Farbe am Objekt zeigt, welcher Slot gemeint ' +
          'ist. Prüfe, dass im Slot wirklich diese Farbe und ' +
          'dieses Material steckt.',
        'Beim Slicen/Starten wird die Zuordnung mitgegeben, ' +
          'damit der Drucker den richtigen Slot nimmt.'] },
    { t: 'Ehrliche Grenze: Mehrfarbdruck',
      warn: 'Objektfarben ja, echter Mehrfarbdruck innerhalb ' +
        'eines Teils nein: Jedes Objekt bekommt genau eine ' +
        'Farbe/einen Slot. Farbwechsel mitten im Teil (z. B. ' +
        'Schrift in anderer Farbe auf gleicher Schicht) kann ' +
        'diese App nicht slicen – dafür nimm Anycubic Slicer ' +
        'Next am Rechner und importiere die fertige Datei.',
      list: [
        'Geht: mehrere Teile, jedes in eigener Farbe, in ' +
          'einem Druckjob.',
        'Geht nicht: ein Teil mit mehreren Farben pro ' +
          'Schicht, Farbmalerei, Purge-Tower-Feintuning.',
        'Der i3 Mega S hat kein ACE – dort immer externe ' +
          'Spule.'] }
  ]
},
{
  id: 'home-assistant', icon: '🏠', title: 'Home Assistant einrichten',
  kurz: 'Eigener Benutzer, Long-Lived Token, Adressen, ' +
    'Zuordnung, Kamera, Diagnose, ACE über HA',
  sections: [
    { t: 'Voraussetzung',
      p: ['In Home Assistant läuft die Integration „Anycubic ' +
        'Cloud“ und deine Drucker (S1, K3 V2) sind dort zu ' +
        'sehen. Der Vorteil dieses Wegs: Die Drucker bleiben ' +
        'im Anycubic-Konto, kein LAN-Modus nötig.'] },
    { t: 'Einrichtung Schritt für Schritt',
      steps: [
        'Eigenen Benutzer anlegen: In Home Assistant unter ' +
          'Einstellungen → Personen → Benutzer einen Benutzer ' +
          'nur für diese App anlegen, wenn es geht ohne ' +
          'Admin-Rechte. So kannst du den Zugang getrennt ' +
          'abschalten.',
        'Mit diesem Benutzer in Home Assistant anmelden, aufs ' +
          'Profil tippen → Reiter „Sicherheit“ → „Long-Lived ' +
          'Access Tokens“ → „Token erstellen“ (Name z. B. ' +
          '„Druckarchiv“). Der Token wird nur einmal angezeigt.',
        'Token kopieren und nur hier in der App ins ' +
          'Token-Feld einfügen – nie in einen Chat, nie in ' +
          'eine Notiz-App. Er wird verschlüsselt auf dem ' +
          'Handy gespeichert, nie angezeigt und ist nicht in ' +
          'der Sicherung.',
        'Adresse zuhause eintragen: die Heimnetz-Adresse ' +
          'deines Home Assistant mit Port 8123. Adresse von ' +
          'fern ist optional und geht nur per https ' +
          '(unterwegs ohne Heim-WLAN, siehe unten).',
        '„Speichern & Verbindung testen“ antippen. Die App ' +
          'sagt dir, ob Home Assistant erreichbar ist, der ' +
          'Token stimmt und Anycubic-Entitäten gefunden wurden.'],
      warn: 'Ein Long-Lived Token ist wie ein Passwort für ' +
        'dein Home Assistant. Wer ihn hat, kommt rein. Bei ' +
        'Verdacht: Token in Home Assistant löschen und einen ' +
        'neuen erstellen.' },
    { t: 'Unterwegs: Fern-Adresse oder WireGuard',
      p: ['Ohne Heim-WLAN (mobile Daten, fremdes WLAN, ' +
        'Hotspot) erreicht die App dein Home Assistant auf ' +
        'zwei Wegen. Der Verbindungstest sagt ehrlich, ob ' +
        'die Verbindung über zuhause oder über fern lief; ' +
        'geht eine Adresse nicht, nimmt die App die andere ' +
        'als Ersatz.'],
      steps: [
        'Weg 1 – Fern-Adresse: In der Home-Assistant-' +
          'Ansicht unter „Adresse von fern“ deine https-' +
          'Adresse eintragen (eigene Domain mit Zertifikat ' +
          'oder Home Assistant Cloud). Nur https, nie http ' +
          'ins Internet. Token bleibt derselbe und nur in ' +
          'der App.',
        'Weg 2 – WireGuard-VPN: VPN am Handy einschalten ' +
          '(z. B. zur FRITZ!Box nach Hause), dann gilt die ' +
          'Zuhause-Adresse wie im Heim-WLAN. Kein offener ' +
          'Port ins Internet nötig.',
        '„Verbindung testen“ antippen: Die App zeigt, ob ' +
          'zuhause oder fern erreichbar war. Geht beides ' +
          'nicht, sagt sie das ehrlich – dann VPN/Fern-' +
          'Adresse prüfen, nicht den Token neu schicken.',
        'Mobile Daten können Datenvolumen verbrauchen, ' +
          'besonders Kamera und große G-Code-Uploads. ' +
          'Unterwegs sparsam nutzen.'],
      warn: 'Token nie in einen Chat, nie per Mail und ' +
        'nicht in fremde Apps eintragen – nur hier in ' +
        'DruckWerk und in Home Assistant selbst.' },
    { t: 'Zuordnung, Kamera und ACE über HA',
      steps: [
        'Zuordnung: Die App erkennt die Entitäten der ' +
          'Anycubic-Integration automatisch. Sind S1 und ' +
          'K3 V2 vertauscht, in der „Entitäten-Zuordnung“ ' +
          'unter dem Drucker korrigieren – deine Auswahl ' +
          'gewinnt immer.',
        'Kamera: Kamera-Entität auswählen, dann zeigt die ' +
          'App das Standbild (antippen für groß). Ohne ' +
          'Kamera-Entität in Home Assistant gibt es ehrlich ' +
          'kein Bild.',
        'ACE über HA: Slot-Belegung und aktive Farbe kommen ' +
          'aus Home Assistant, wenn die Integration sie ' +
          'liefert. Leere Anzeige heißt meist: Integration ' +
          'liefert nichts – siehe Diagnose und ' +
          'Fehlerbehebung.'] },
    { t: 'Diagnose: „Was Home Assistant liefert“',
      steps: [
        'In der Home-Assistant-Ansicht die Diagnose öffnen: ' +
          '„Was Home Assistant liefert“.',
        'Dort siehst du gefundene Entitäten, Kamera-Entitäten ' +
          'und ob die Upload+Start-Aktion der Integration ' +
          'vorhanden ist.',
        'Fehlt etwas, zuerst in Home Assistant prüfen, ob ' +
          'die Integration läuft und der Drucker dort online ' +
          'ist – die App kann nur anzeigen, was HA liefert.'],
      note: 'config_entry/printer_id/device_id erkennt DruckWerk ' +
        'automatisch aus Home Assistant (Entitäten, Aktionen und ' +
        'Registry) und zeigt sie unter „Automatisch gefunden“. ' +
        'Manuell eintragen nur im eingeklappten Fallback, wenn ' +
        'etwas fehlt oder mehrdeutig ist. device_id ist die ' +
        'HA-Geräte-ID und etwas anderes als die printer_id.' }
  ]
},
{
  id: 'cloud-lan', icon: '☁', title: 'Anycubic Cloud-Weg und LAN-Weg',
  kurz: 'Beide Wege mit Warnungen plus einer Bestätigung ' +
    'vor jedem Druckstart',
  sections: [
    { t: 'Cloud-Weg (empfohlen)',
      steps: [
        'Im Slice-Ergebnis „Über Cloud drucken“ antippen.',
        'Die App stellt den G-Code bereit und öffnet die ' +
          'offizielle Anycubic-Cloud-Seite. Dort meldest du ' +
          'dich selbst an – die App kennt dein Passwort nicht.',
        'Datei in der Cloud hochladen (Me → Management → ' +
          'Cloud Space → Printable → +) und dort starten.'],
      p: ['Warum so umständlich? Direkter Cloud-Zugriff in ' +
        'der App bräuchte ein eingebettetes Anycubic-App-' +
        'Secret – ein fremdes Geheimnis, das dein Konto ' +
        'gefährden könnte. Das baut die App bewusst nicht ' +
        'ein. Vorteil des Cloud-Wegs: Drucker bleibt im ' +
        'Konto und in Home Assistant.'] },
    { t: 'LAN-Weg (nur zuhause, mit Warnung)',
      steps: [
        'Am Drucker den LAN-Modus einschalten, Handy im ' +
          'selben WLAN.',
        'In der Drucker-Ansicht „LAN (zuhause)“ wählen, ' +
          'Status kommt dann direkt vom Drucker.',
        'G-Code per LAN senden und erst nach der ' +
          'Sicherheitsabfrage starten. Pause/Abbruch gehen ' +
          'ebenfalls per LAN.'],
      warn: 'Achtung: LAN-Modus wirft den Drucker aus dem ' +
        'Anycubic-Konto und aus Home Assistant. Cloud, ' +
        'Handy-App und KI-Fehlererkennung sind dann für ihn ' +
        'aus. LAN-Modus wieder aus heißt nicht automatisch ' +
        'zurück im Konto – Neu-Kopplung ist nötig. Wenn du ' +
        'das nicht willst, nimm den Cloud-Weg oder Home ' +
        'Assistant.',
      note: 'Der i3 Mega S kann weder Cloud noch LAN. Für ' +
        'ihn: G-Code speichern und per SD-Karte/USB drucken.' },
    { t: 'Eine Bestätigung vor Druckstart',
      p: ['Vor jedem Start, egal über welchen Weg, einmal ' +
        'bestätigen: „Bett frei, richtiger Drucker, Filament ' +
        'passt, ich beobachte die erste Schicht.“ Keine ' +
        'Checkliste, nur dieser eine Haken, dann „Druck ' +
        'starten“. Dahinter steht:'],
      list: [
        'Bett frei und sauber? Kein altes Teil, keine ' +
          'Filamentreste, Platte sitzt richtig.',
        'Richtiger Drucker ausgewählt (S1 vs. K3 V2 vs. i3)?',
        'Filament passt: Material und Farbe im gewählten ' +
          'ACE-Slot / auf der Spule stimmen mit dem Slice ' +
          'überein, genug Rest auf der Spule?',
        'Erste Schicht beobachten: Haftet sie, keine ' +
          'Spaghetti, keine Kollision? Erst dann weggehen.',
        'Bei Fernstart über Cloud/HA: Kamera-Bild prüfen, ' +
          'ob das Bett wirklich leer ist.'] }
  ]
},
{
  id: 'lokaler-server', icon: '⌂', title: 'Lokaler Server',
  kurz: 'Standardmäßig aus – nur bei Bedarf einschalten: ' +
    'PIN, Adresse im Heimnetz, Upload, Akku/Xiaomi, Grenzen',
  sections: [
    { t: 'Standardmäßig aus – nur bei Bedarf an',
      p: ['Der lokale Server ist standardmäßig AUS und ' +
        'startet nicht von selbst – auch nicht nach einem ' +
        'Handy-Neustart. Das schont schwache Handys: Kein ' +
        'Server im Hintergrund heißt kein Akkuverbrauch, ' +
        'keine Wärme und kein Dienst, den Android/Xiaomi ' +
        'beenden kann. Empfehlung: nur bei Bedarf ' +
        'einschalten, Dateien übertragen, danach wieder ' +
        'ausschalten.'],
      steps: [
        'Lokalen Server in der App ausdrücklich einschalten ' +
          'und eine PIN ' +
          'festlegen. Die PIN ist der Schlüssel – nicht ' +
          'weitergeben, nicht dieselbe wie überall sonst.',
        'Die App zeigt die Adresse im Heimnetz an ' +
          '(http-Adresse mit der IP deines Handys und einem ' +
          'Port). Diese Adresse im Browser am Rechner oder ' +
          'Tablet im selben WLAN öffnen.',
        'PIN eingeben – dann siehst du Bibliothek und ' +
          'Dateien und kannst sie herunterladen.',
        'Upload erlauben nur einschalten, wenn du wirklich ' +
          'Dateien vom Rechner aufs Handy schieben willst. ' +
          'Danach wieder ausschalten.'],
      warn: 'Nur Heimnetz oder dein eigenes VPN – den ' +
        'Server niemals ins Internet freigeben (keine ' +
        'Portfreigabe im Router). Die PIN schützt im ' +
        'Heimnetz, sie ist kein Internet-Schutz.' },
    { t: 'Unterwegs ohne WLAN: Hotspot/mobile Daten',
      p: ['Unterwegs hast du oft kein WLAN. Dafür gibt es ' +
        'in den Server-Einstellungen den Schalter „Auch ' +
        'über Hotspot/mobile Daten erlauben“ (Standard: ' +
        'aus). Eingeschaltet läuft der Server auch über ' +
        'den Hotspot deines Handys: Laptop verbindet sich ' +
        'mit dem Hotspot, DruckWerk zeigt Adresse und ' +
        'QR-Code des Hotspot-Netzes an. Darunter stellst ' +
        'du ein, wo der Server läuft: nur WLAN, nur ' +
        'Hotspot oder WLAN und Hotspot. Die Wahl ist ' +
        'gespeichert und wirkt sofort; bei Netzwechsel ' +
        'aktualisiert der Dienst Adresse und QR-Code von ' +
        'selbst.'],
      steps: [
        'Hotspot am Handy einschalten: Android-' +
          'Einstellungen → Hotspot/Tethering → WLAN-Hotspot ' +
          'an (Name und Passwort dort festlegen). Die App ' +
          'schaltet den Hotspot nicht selbst ein und ' +
          'braucht dafür keine neue Berechtigung.',
        'Laptop mit dem Hotspot deines Handys verbinden.',
        'In DruckWerk: Einstellungen → Lokaler Server → ' +
          '„Auch über Hotspot/mobile Daten erlauben“ an ' +
          '(oder „Server läuft in: Nur Hotspot“ / „WLAN ' +
          'und Hotspot“), PIN festlegen, Server ' +
          'einschalten.',
        'Adresse/QR-Code des Hotspot-Netzes am Laptop ' +
          'öffnen bzw. scannen, PIN eingeben, Dateien ' +
          'herunter- oder hochladen.',
        'Danach Server in DruckWerk und Hotspot am Handy ' +
          'wieder ausschalten.'],
      warn: 'Kann mobiles Datenvolumen verbrauchen, ' +
        'besonders große Dateien und Uploads. Nur im ' +
        'eigenen Hotspot-Netz nutzen, nicht offen ins ' +
        'Internet freigeben. PIN bleibt Pflicht – ohne ' +
        'PIN-Schutz kann jeder im Hotspot-Netz mitlesen. ' +
        'Standard ist aus, damit unterwegs nichts ' +
        'ungewollt Datenvolumen frisst.' },
    { t: 'Akku, Wärme und Xiaomi-Einstellungen',
      p: ['Kein Autostart ohne ausdrückliches Einschalten: ' +
        'Der Server läuft nur, wenn du ihn in der App ' +
        'einschaltest. Solange er läuft, braucht er Akku ' +
        'und kann das Handy warm machen, besonders bei ' +
        'großen Übertragungen und auf schwachen Geräten. ' +
        'Darum: nur bei Bedarf an, danach wieder aus.'],
      steps: [
        'Nur wenn der Server während einer Übertragung ' +
          'ständig weg ist: Akku-Optimierung für diese App ' +
          'aus („Keine Einschränkungen“), sonst beendet ' +
          'Android ihn im Hintergrund.',
        'Xiaomi/HyperOS zusätzlich nur bei Bedarf: In den ' +
          'App-Einstellungen Akku-Sparmodus für die App aus ' +
          'und „Im Hintergrund ausführen“ erlauben. Autostart ' +
          'brauchst du nicht – der Server startet bewusst ' +
          'nicht von selbst.',
        'Nach dem Einstellen einmal testen: App schließen, ' +
          'paar Minuten warten, Adresse erneut öffnen. Geht ' +
          'es nicht, Server in der App neu einschalten.'] },
    { t: 'Ehrliche Grenzen',
      list: [
        'Hintergrunddienste können von Android/Xiaomi ' +
          'trotzdem beendet werden – dann Server in der App ' +
          'einmal aus- und wieder einschalten. Das ist ' +
          'normal und kein Fehler deiner Dateien.',
        'Läuft der Server lange, kostet das Akku und kann ' +
          'Wärme erzeugen. Standardmäßig aus ist der ' +
          'Normalzustand, nicht die Ausnahme.',
        'Die Adresse ändert sich, wenn das Handy eine neue ' +
          'IP bekommt. Feste IP im Router hilft.',
        'Große Dateien über WLAN dauern; der Server ist für ' +
          'Bibliothek und G-Code gedacht, nicht als ' +
          'NAS-Ersatz.',
        'Server aus heißt aus: Ohne eingeschalteten Server ' +
          'ist von außen nichts erreichbar.'] }
  ]
},
{
  id: 'filament-verlauf-meldungen', icon: '◉',
  title: 'Filament, Verlauf und Benachrichtigungen',
  kurz: 'Spulen pflegen, Druck-Verlauf lesen, Meldungen – ' +
    'mit ehrlichen Hintergrund-Grenzen',
  sections: [
    { t: 'Filament-Verwaltung',
      steps: [
        '„Filament-Spulen“ im Seitenmenü öffnen und Spule ' +
          'anlegen: Material (z. B. PETG), Farbe, Gewicht ' +
          'und Preis pro kg.',
        'Restmenge pflegen: Nach einem Druck zieht die App ' +
          'die geslicten Gramm ab, wenn du die Spule ' +
          'zuordnest. Von Hand korrigieren geht jederzeit.',
        'Vor dem Druck prüfen: Reicht die Restmenge für die ' +
          'Gramm aus dem Slice-Ergebnis – mit Reserve?'],
      note: 'Die Restmenge ist eine Schätzung aus deinen ' +
        'Angaben und den Slice-Werten, keine Waage. Bei ' +
        'knappen Spulen lieber wiegen oder Reserve lassen.' },
    { t: 'Druck-Verlauf',
      list: [
        'Der Verlauf sammelt Slices, Senden und Starts mit ' +
          'Datum, Datei, Drucker und Ergebnis.',
        'So siehst du später, mit welchen Einstellungen ein ' +
          'Teil gut wurde – und was schiefging.',
        'Verlauf löschen geht in den Einstellungen unter ' +
          '„Daten“. Das lässt sich nicht rückgängig machen.'] },
    { t: 'Benachrichtigungen',
      steps: [
        'Meldungen in den Einstellungen bzw. in der ' +
          'Home-Assistant-Ansicht einschalten und die ' +
          'Android-Berechtigung für Benachrichtigungen ' +
          'erteilen.',
        'Ereignisse wählen, z. B. Druck fertig, Druck ' +
          'pausiert oder Fehler.',
        'Hintergrund-Meldungen nur einschalten, wenn du sie ' +
          'wirklich brauchst – sie kosten Akku.'],
      warn: 'Ehrliche Grenze: Meldungen kommen über Home ' +
        'Assistant. Ist die App zu und Android/Xiaomi ' +
        'beendet sie im Hintergrund, kann eine Meldung ' +
        'verspätet oder gar nicht kommen. Für kritische ' +
        'Drucke zusätzlich die HA-App oder Kamera nutzen, ' +
        'nicht allein auf diese Meldungen verlassen.' }
  ]
},
{
  id: 'sicherung', icon: '⛨', title: 'Sicherung exportieren/importieren',
  kurz: 'Eine Datei mit Einstellungen und Metadaten – ' +
    'ausdrücklich ohne Tokens',
  sections: [
    { t: 'Sicherung exportieren',
      steps: [
        '„Sicherung“ im Seitenmenü öffnen. Oben steht, was ' +
          'in der Sicherung ist: Favoriten, eigene Ordner/' +
          'Dateien (nur Metadaten), Tags und Notizen, ' +
          'Slicer-Einstellungen inkl. „Mein Profil“, ' +
          'Filament-Spulen, Druck-Verlauf und Design.',
        '„Sicherung teilen / speichern“ antippen und die ' +
          'JSON-Datei an einem sicheren Ort ablegen, z. B. ' +
          'auf dem Rechner oder in deinem NAS.',
        'Regelmäßig sichern, spätestens vor einem Handywechsel.'],
      warn: 'Nicht in der Sicherung: keine Tokens, keine ' +
        'Passwörter, keine Zugangsdaten (HA-Token und ' +
        'Server-PIN werden herausgefiltert) und ' +
        'nicht die importierten Modelldateien selbst – die ' +
        'sind zu groß und müssen extra gesichert werden.' },
    { t: 'Sicherung importieren',
      steps: [
        '„Sicherungsdatei auswählen“ antippen und die ' +
          'JSON-Datei wählen.',
        'Zusammenfassung lesen: Favoriten, Slicer-' +
          'Einstellungen, Spulen und Verlauf überschreiben ' +
          'die aktuellen Werte. Eigene Ordner/Dateien werden ' +
          'zusammengeführt, es wird nichts gelöscht.',
        'Erst nach ausdrücklicher Bestätigung wird ' +
          'wiederhergestellt.',
        'Fehlende Modelldateien zeigt die App ehrlich an – ' +
          'die dann erneut importieren. Danach den HA-Token ' +
          'neu eintragen, er war ja bewusst nicht in der ' +
          'Sicherung.'] }
  ]
},
{
  id: 'einstellungen', icon: '⚙', title: 'Einstellungen erklärt',
  kurz: 'Darstellung, Drucker-Standards, Slicer-Standards, ' +
    'Meldungen und Daten',
  sections: [
    { t: 'Eigene Auswahlfelder ohne Textmarkierung', p: ['Alle Auswahlfelder öffnen als großes DruckWerk-Blatt mit Zurück und Abbrechen. Kein natives Popup, keine Auswahlgriffe, kein Hängen. Lange Listen haben Suche.'] },
    { t: 'Letzten Zustand merken', p: ['DruckWerk merkt sich Ansicht, Einstellungen-Abschnitt, Scrollposition, Modus/Design, Generator-Kategorie/Unterordner/Suche und Slicer-Auswahl. Nach Schließen geht es dort weiter, nicht zum Start. Keine Tokens oder Passwörter in diesem Zustand.'] },
    { t: 'Darstellung',
      list: [
        'Design: Original (Standard), Hell oder Dunkel ' +
          '(echtes Schwarz). Wirkt sofort, auch im Handbuch.',
        'Vorschaubilder an/aus und Standard-Ansicht der ' +
          'Bibliothek: Liste oder Raster.'] },
    { t: 'Drucker-Standards',
      list: [
        'Standard-Drucker (S1 Combo, K3 V2, i3 Mega S), ' +
          'Standard-Filament (bei dir PETG), Standard-' +
          'Schichthöhe (dein Schnellprofil: 0,28 mm) und ' +
          'ACE-Standard-Slot.',
        'Reihenfolge der Druckwege: In dieser Reihenfolge ' +
          'stehen Cloud/HA/LAN-Knöpfe im Slice-Ergebnis, der ' +
          'erste ist der Hauptknopf.',
        '„Drucker-Verbindungen (Cloud/LAN)“ führt zur ' +
          'Drucker-Ansicht mit Anycubic- und Ohne-Verbindung-Weg.'] },
    { t: 'Slicer-Standards',
      list: [
        'Wände, Infill und Filamentpreis (€/kg, leer = keine ' +
          'Kostenanzeige) als Standard fürs Schnellprofil.',
        'Brim standardmäßig an/aus – bei dir aus, Brim macht ' +
          'an flächig stehenden Teilen nur Schäden.',
        'Engine-Warnungen im Slice-Ergebnis anzeigen an/aus. ' +
          'An lassen ist ehrlicher; ausblendbar, wenn dich ' +
          'die harmlose precise-wall-Warnung nervt.'] },
    { t: 'Home Assistant, Meldungen, Daten',
      list: [
        'Home Assistant: Verbindungsstatus, Sprung zu ' +
          'Adresse/Token, Zuordnung, Kamera und Diagnose. ' +
          'Der Token wird nie angezeigt.',
        'Meldungen: Benachrichtigungen und Hintergrund-' +
          'Meldungen an/aus, Ereignisse wählen (Kapitel ' +
          '„Filament, Verlauf und Benachrichtigungen“).',
        'Daten: Speicher-Schätzung, Sicherung exportieren/' +
          'importieren und Verlauf löschen.',
        'Über die App: Version, letzter App-Fehler mit ' +
          'Fehlerbericht teilen und Lizenzen. Von hier geht ' +
          'es auch ins Handbuch.'] },
    { t: 'Wichtig zu wissen',
      p: ['Alle Einstellungen wirken sofort und bleiben lokal ' +
        'auf dem Handy. Es gibt kein Konto für diese App und ' +
        'keine Synchronisation – für ein neues Handy nimm ' +
        'die Sicherung.'] }
  ]
},
{
  id: 'fehlerbehebung', icon: '🛠', title: 'Fehlerbehebung',
  kurz: 'App startet nicht, Verbindung geht nicht, ACE leer, ' +
    'Slice-Warnungen, Druck startet nicht, Datei zu groß',
  sections: [
    { t: 'App startet nicht / stürzt ab',
      steps: [
        'Handy neu starten und App erneut öffnen. Hilft das ' +
          'nicht: App-Daten nicht sofort löschen – erst ' +
          'Sicherung, falls du noch reinkommst.',
        'Nach einem Absturz: Einstellungen → „Über die App“ ' +
          '→ „Fehlerbericht teilen“. Der Bericht enthält ' +
          'Version, Zeit und Fehlermeldung, keine Tokens.',
        'Download-Name prüfen: Heißt die APK-Datei wie ' +
          '„Druckarchiv.apk (2)“, erkennt das Handy sie nicht ' +
          'als App. Datei mit Versionsnummer umbenennen, ' +
          'z. B. DruckWerk-2.4.5.apk, dann installieren.'] },
    { t: 'Verbindung geht nicht',
      list: [
        'Home Assistant: Adresse zuhause stimmt (IP + Port ' +
          '8123), Handy im Heimnetz oder VPN, HA läuft? ' +
          'Verbindungstest antippen und Meldung lesen. Token ' +
          'abgelaufen/gelöscht: neuen Long-Lived Token in HA ' +
          'erstellen und hier neu eintragen.',
        'Anycubic LAN: LAN-Modus am Drucker an, gleiches ' +
          'WLAN, IP stimmt noch? Denk dran: LAN wirft den ' +
          'Drucker aus Konto und HA (Kapitel „Cloud-Weg und ' +
          'LAN-Weg“).',
        'Lokaler Server nicht erreichbar: Server in der App ' +
          'noch an, Adresse/PIN aktuell, Handy im selben ' +
          'WLAN? Xiaomi beendet Hintergrunddienste gern – ' +
          'Server einmal neu einschalten (Kapitel „Lokaler ' +
          'Server“).'] },
    { t: 'ACE leer oder falsche Farben',
      steps: [
        'Am Drucker prüfen: ACE an, Spulen richtig ' +
          'eingefädelt, Material/Farbe am Drucker erkannt?',
        'In Home Assistant prüfen, ob die Integration die ' +
          'ACE-Daten liefert (Diagnose „Was Home Assistant ' +
          'liefert“). Liefert HA nichts, kann die App nichts ' +
          'anzeigen.',
        'Zuordnung der Entitäten prüfen – S1 und K3 V2 ' +
          'vertauscht zeigt das falsche ACE.',
        'Notfalls Slot von Hand wählen und Farbe am Objekt ' +
          'mit der echten Spule abgleichen.'] },
    { t: 'Slice-Warnungen und Druck startet nicht',
      list: [
        'Slice-Warnungen stehen auf Deutsch im Ergebnis. ' +
          'Harmlos ist z. B. die precise-wall-Warnung. Ernst ' +
          'nehmen: Objekt außerhalb des Betts, Stützen nötig, ' +
          'zu dünne Wände – dann Einstellungen ändern und ' +
          'neu slicen.',
        'Druck startet nicht über HA: Upload+Start-Aktion ' +
          'in der Diagnose vorhanden? Drucker in HA online ' +
          'und nicht schon am Drucken? Bett frei (eine ' +
          'Bestätigung im Kapitel „Cloud-Weg und LAN-Weg“)?',
        'Druck startet nicht per LAN: Drucker an, LAN-Modus ' +
          'an, G-Code vollständig gesendet, keine alte Datei ' +
          'mit gleichem Namen im Weg?',
        'Datei zu groß für HA: Home Assistant nimmt je nach ' +
          'Einstellung nur etwa 10–16 MB an. Große G-Code-' +
          'Dateien über den Cloud-Weg oder per LAN senden, ' +
          'oder gröber slicen (0,28 mm statt fein) und ' +
          'Infill senken.'] }
  ]
},
{
  id: 'ohne-home-assistant', icon: '🧭',
  title: 'Ohne Home Assistant drucken',
  kurz: 'Alle Wege ohne HA: Heimnetz, Hersteller-App, SD/USB, nur slicen',
  sections: [
    { t: 'Wie druckst du?',
      p: ['Die App läuft vollständig ohne Home Assistant und ' +
        'ohne Konto: Bibliothek, Import, Teile-Generator, ' +
        'Slicer mit allen Profilen, Druckplatte, ' +
        'G-Code-Vorschau, Filament, Verlauf, Sicherung, ' +
        'Handbuch und lokaler Server (standardmäßig aus). ' +
        'In der Drucker-Ansicht und in den Einstellungen ' +
        'wählst du deinen Weg: Home Assistant, direkt im ' +
        'Heimnetz, Hersteller-App/Cloud, G-Code auf ' +
        'SD-Karte/USB oder nur slicen. Nichts wird erzwungen.'] },
    { t: 'Direkt im Heimnetz',
      list: [
        'Anycubic LAN: Status, Upload, Start/Pause/Abbrechen ' +
          'mit einer Bestätigung. Achtung: LAN-Modus ' +
          'entfernt den Drucker aus dem Anycubic-Konto.',
        'ACE ohne Home Assistant: Status über LAN, ' +
          'sonst manuell wählen – die App zeigt ehrlich an, ' +
          'wenn keine Slot-Daten da sind.'] },
    { t: 'Deine Drucker und G-Code',
      p: ['Profile gibt es für deine drei Anycubic-Drucker: ' +
        'Kobra S1 Combo, Kobra 3 V2 und i3 Mega S. ' +
        'G-Code speichern, ' +
        'teilen oder auf SD-Karte kopieren geht immer – ' +
        'ohne USB/SD am Handy über den lokalen Server am PC ' +
        'herunterladen (QR-Code in den Einstellungen).'] },
    { t: 'Sprachen',
      p: ['Einstellungen → Darstellung → Sprache: Deutsch, ' +
        'Englisch, Spanisch, Französisch, Italienisch, ' +
        'Polnisch, Niederländisch, Türkisch oder ' +
        'Systemsprache. Wirkt sofort. Lange ' +
        'Handbuch-Texte bleiben auf Deutsch.'] }
  ]
},
{
  id: 'teile-bibliothek', icon: '🧩', title: 'Extrem große Teile-Bibliothek',
  kurz: '1060 Varianten für alles: Zuhause, Möbel, Werkstatt, Büro, Garage, Auto, Fahrrad, Garten, Bad, Küche, Kinder, Tiere, Elektronik, Modellbau, Camping, Sport, Schule, Reise, Musik, Gaming, Reparatur, Saison und Baukasten',
  sections: [
    { t: 'So findest du ein Teil',
      p: ['Im Teile-Generator stehen die wichtigsten Grundmodelle groß direkt oben: Haken, Halter, Box, Winkel, Knopf/Griff, Kabelclip, Schild, Handyhalter und Werkzeughalter. Oder du suchst nach einem Wort wie „Kopfhörer“. Alle 48 Kategorien mit Unterordnern stehen klein unten zum Ausklappen. Favoriten merkst du mit dem Stern.'],
      steps: ['Grundmodell direkt antippen oder oben suchen.',
        'Für alles Weitere unten „Alle Kategorien“ ausklappen, z. B. Garage, Fahrrad oder Küche, dann Unterordner wählen.',
        'Karte antippen, Maße mit Schieberegler und Zahlenfeld prüfen.',
        'Vorschau und Druckbarkeit ansehen, dann speichern, auf die Druckplatte legen oder slicen.'],
      note: 'Ehrlich gezählt: 70 Vorlagen und 1060 Varianten in 48 Kategorien mit 199 Unterordnern. Varianten sind geprüfte Presets mit sinnvollen Maßen, keine fremden Modelle. Alle Maße bleiben änderbar.' },
    { t: 'Haken-Auswahl und Proportionen',
      p: ['Haken gibt es als Wand-, Doppel-, Klebe-, S-, Peg-, J-, L-, Knopf-, Kopfhörer-, Handtuch-, Werkzeug- und Garderobenhaken. Die Rückplatte bleibt schmal und passend zum Arm, keine Riesenplatte. Schraublöcher, Lippe, Armstärke und Auflage stellst du in der Detailansicht ein.'] },
    { t: 'Anmeldung in der App und verbunden bleiben', p: ['Ohne Kategorien: einfach oben suchen. Printables sucht direkt in DruckWerk. Andere Plattformen öffnen ihre offizielle Seite in einem DruckWerk-Browser. Einmal dort anmelden, Sitzung bleibt pro Plattform erhalten. Kein Passwort wird gespeichert oder protokolliert. Sitzung löschen geht auf jeder Plattform-Karte.'] },
    { t: 'Slicer trennen und Einstellungen einfach', p: ['Menü Slicen: Schneller Slicer (Modell, Drucker, Filament, ACE, Preset, Schnell-Felder und 115 Grund-Einstellungen in Gruppen, direkt slicen, Druckplatte 3D), Alle 525 Einstellungen (getrennter Experten-Editor: Reiter Prozess 300, Filament 116, Drucker 109, Gruppen, Suche über alle 525, Reset/Export – ohne Schnell-Formular oben; Auswahl kommt aus dem Schnellen Slicer), Slicer auswählen (Anycubic Slicer Next, OrcaSlicer) und G-Code. App-Einstellungen enthalten nur App, Modus, Design, Sprache, Server und Handbuch; Drucker, Filament, Schichthöhe und ACE stellst du nur im Slicer ein. Auswahlfelder öffnen als eigenes Blatt ohne Textmarkierung, Zurück/Abbrechen geht immer.'] },
    { t: 'Sicherheit',
      warn: 'Für Auto, Fahrrad, Kinder, Tiere, Sport und Camping gilt: keine sicherheitskritischen Teile drucken. Maße am Original messen, Material und Belastung selbst prüfen. Karabiner sind nicht zum Klettern.' }
  ]
},
{
  id: 'ueber-die-app', icon: 'ℹ', title: 'Über die App',
  kurz: 'Version 2.4.5, Android 16, Lizenzen und Grenzen',
  sections: [
    { t: 'Version und Gerät',
      list: [
        'DruckWerk Version 2.4.5 (Weiterentwicklung von ' +
          'Druckarchiv), gebaut für Android 16 ' +
          '(API 36).',
        'Deine Drucker: Anycubic Kobra S1 Combo, Kobra 3 V2 ' +
          'und i3 Mega S.',
        'Designs: Original, Hell und Dunkel (echtes ' +
          'Schwarz). Navigation nur über das Seitenmenü.',
        'Offline: Bibliothek, Generator, Slicer und dieses ' +
          'Handbuch laufen ohne Internet. Nur Cloud/HA-' +
          'Funktionen brauchen Netz.'] },
    { t: 'Lizenzen',
      p: ['Der Slicer nutzt die OrcaSlicer-Engine ' +
        '(libslic3r) mit Anycubic-Profilen, wie in Anycubic ' +
        'Slicer Next. OrcaSlicer steht unter der AGPL-3.0; ' +
        'der Quellcode der Engine ist unter dieser Lizenz ' +
        'verfügbar (Projekt OrcaSlicer, Android-Port der ' +
        'Engine). Diese App enthält kein Anycubic-Secret und ' +
        'keine fremden Zugangsdaten.'],
      note: 'Deine Daten bleiben lokal: Archiv, Einstellungen ' +
        'und Verlauf auf dem Handy, Tokens verschlüsselt im ' +
        'Android Keystore und nie in der Sicherung.' },
    { t: 'Ehrliche Grenzen auf einen Blick',
      list: [
        'Kein direkter Anycubic-Cloud-Zugriff in der App ' +
          '(kein eingebettetes Secret) – Cloud über die ' +
          'offizielle Seite oder über Home Assistant.',
        'Kein echter Mehrfarbdruck innerhalb eines Teils, ' +
          'nur Objektfarben per ACE-Slot.',
        'Hintergrunddienste (Meldungen, lokaler Server) ' +
          'können von Android/Xiaomi beendet werden.',
        'Der lokale Server ist standardmäßig aus und nur ' +
          'für Heimnetz/VPN gedacht, nicht fürs Internet.'] }
  ]
}
];

/* ---------- Reine Logik (Node-testbar) ---------- */

function manualEsc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;',
        '"': '&quot;' }[c];
    });
}
function manualChapterById(id, chapters) {
  var list = chapters || MANUAL_CHAPTERS;
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) return list[i];
  }
  return null;
}
/* Umlaute/ß und Groß-/Kleinschreibung egal: „Sicherung“,
   „sicherung“ und „SICHERUNG“ finden dasselbe. */
function manualNormalize(s) {
  return String(s || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue').replace(/ß/g, 'ss');
}
function manualSectionText(section) {
  var parts = [section.t || ''];
  (section.p || []).forEach(function (x) { parts.push(x); });
  (section.steps || []).forEach(function (x) { parts.push(x); });
  (section.list || []).forEach(function (x) { parts.push(x); });
  if (section.warn) parts.push(section.warn);
  if (section.note) parts.push(section.note);
  return parts.join(' ');
}
function manualChapterText(chapter) {
  return [chapter.title, chapter.kurz || '']
    .concat((chapter.sections || []).map(manualSectionText))
    .join(' ');
}
function manualSnippet(text, term) {
  var norm = manualNormalize(text);
  var at = norm.indexOf(term);
  if (at < 0) return text.slice(0, 140);
  var start = Math.max(0, at - 55);
  var end = Math.min(text.length, at + term.length + 85);
  return (start > 0 ? '… ' : '') + text.slice(start, end) +
    (end < text.length ? ' …' : '');
}
/* Suche in Titel + Text. Alle Suchworte müssen im Kapitel
   vorkommen. Treffer: Kapitel + Abschnitt + Textausschnitt,
   Titel-Treffer zuerst. Leere Suche -> keine Treffer. */
function manualSearch(query, chapters) {
  var terms = manualNormalize(query).split(/\s+/)
    .filter(function (t) { return t.length > 0; });
  if (!terms.length) return [];
  var list = chapters || MANUAL_CHAPTERS;
  var hits = [];
  list.forEach(function (chapter) {
    var titleNorm = manualNormalize(
      chapter.title + ' ' + (chapter.kurz || ''));
    var fullNorm = manualNormalize(manualChapterText(chapter));
    var all = terms.every(function (t) {
      return fullNorm.indexOf(t) >= 0;
    });
    if (!all) return;
    var score = 0;
    terms.forEach(function (t) {
      if (titleNorm.indexOf(t) >= 0) score += 10;
    });
    var section = null;
    var snippet = '';
    (chapter.sections || []).forEach(function (sec) {
      if (section) return;
      var text = manualSectionText(sec);
      var norm = manualNormalize(text);
      var hit = terms.some(function (t) {
        return norm.indexOf(t) >= 0;
      });
      if (hit) {
        section = sec;
        var term = terms.filter(function (t) {
          return norm.indexOf(t) >= 0;
        })[0];
        snippet = manualSnippet(text, term);
        score += 1;
      }
    });
    if (!section && chapter.sections && chapter.sections[0]) {
      section = chapter.sections[0];
      snippet = manualSnippet(
        chapter.title + ' – ' + (chapter.kurz || ''), terms[0]);
    }
    hits.push({
      id: chapter.id, title: chapter.title,
      icon: chapter.icon,
      section: section ? section.t : '',
      snippet: snippet, score: score
    });
  });
  hits.sort(function (a, b) { return b.score - a.score; });
  return hits;
}

/* ---------- Darstellung (nur vorhandene CSS-Klassen) ---------- */

var manualQuery = '';
var MANUAL_TEXT_STYLE =
  'font-size:17px;line-height:1.6;margin:8px 0';
var MANUAL_LIST_STYLE =
  'font-size:17px;line-height:1.6;margin:8px 0 8px 24px;padding:0';

function manualCardHtml(chapter, meta) {
  return '<a class="card menu-card" href="#/handbuch/' +
    manualEsc(chapter.id) + '" style="text-decoration:none;' +
    'min-height:76px">' +
    '<span class="thumb thumb-placeholder">' +
    '<span class="thumb-icon">' + manualEsc(chapter.icon) +
    '</span></span><span class="body">' +
    '<span class="title" style="font-size:18px">' +
    manualEsc(chapter.title) + '</span>' +
    '<span class="meta" style="font-size:15px;line-height:1.5">' +
    manualEsc(meta || chapter.kurz || '') + '</span>' +
    '</span></a>';
}
function manualSearchHtml(query) {
  var q = String(query || '').trim();
  if (!q) return '';
  var hits = manualSearch(q);
  if (!hits.length) {
    return '<div class="empty" style="font-size:16.5px">' +
      'Nichts gefunden für „' + manualEsc(q) + '“. Versuch ' +
      'es mit einem anderen Wort, z. B. Token, PIN, Brim, ' +
      'ACE oder Sicherung.</div>';
  }
  return '<div class="section-head"><h2>Treffer</h2></div>' +
    '<div class="cards">' + hits.map(function (hit) {
      var chapter = manualChapterById(hit.id);
      var meta = (hit.section
        ? 'Kapitel „' + hit.title + '“ · ' + hit.section +
          ' – ' : '') + hit.snippet;
      return manualCardHtml(chapter, meta);
    }).join('') + '</div>';
}
function manualTocHtml(query) {
  return '<header class="top"><div class="eyebrow">Handbuch' +
    '</div><h1><img class="app-icon" src="icon.png" alt=""> ' +
    'Handbuch</h1>' +
    '<div class="sub" style="font-size:16px;line-height:1.55">' +
    'Alle Anleitungen zur App, offline auf dem Handy. ' +
    'Version ' + MANUAL_VERSION + ' · Android 16.</div>' +
    '</header>' +
    '<input class="search" id="manual-search" type="search" ' +
    'style="min-height:58px;font-size:17px" ' +
    'placeholder="Im Handbuch suchen: Token, PIN, Brim, ' +
    'ACE, Sicherung …" value="' + manualEsc(query || '') +
    '" autocomplete="off" aria-label="Im Handbuch suchen">' +
    '<div id="manual-results">' + manualSearchHtml(query) +
    '</div>' +
    '<div class="section-head"><h2>Inhaltsverzeichnis</h2>' +
    '</div><div class="cards">' +
    MANUAL_CHAPTERS.map(function (chapter, i) {
      return manualCardHtml(chapter,
        (i + 1) + '. ' + (chapter.kurz || ''));
    }).join('') + '</div>' +
    '<p class="local-note">Handbuch bleibt offline · keine ' +
    'Tokens oder Zugangsdaten in den Texten</p>';
}
function manualSectionHtml(section) {
  var html = '<section class="printer-card">' +
    '<h2 style="font-size:20px">' + manualEsc(section.t) +
    '</h2>';
  (section.p || []).forEach(function (para) {
    html += '<p style="' + MANUAL_TEXT_STYLE + '">' +
      manualEsc(para) + '</p>';
  });
  if (section.steps && section.steps.length) {
    html += '<ol style="' + MANUAL_LIST_STYLE + '">' +
      section.steps.map(function (step) {
        return '<li style="margin-bottom:10px">' +
          manualEsc(step) + '</li>';
      }).join('') + '</ol>';
  }
  if (section.list && section.list.length) {
    html += '<ul style="' + MANUAL_LIST_STYLE + '">' +
      section.list.map(function (item) {
        return '<li style="margin-bottom:10px">' +
          manualEsc(item) + '</li>';
      }).join('') + '</ul>';
  }
  if (section.warn) {
    html += '<p class="plate-warn" style="' +
      MANUAL_TEXT_STYLE + '">⚠ ' + manualEsc(section.warn) +
      '</p>';
  }
  if (section.note) {
    html += '<p class="small-note" style="font-size:15.5px;' +
      'line-height:1.55">' + manualEsc(section.note) + '</p>';
  }
  return html + '</section>';
}
function manualChapterHtml(id) {
  var chapter = manualChapterById(id);
  if (!chapter) {
    return '<button class="back" id="back">‹ Handbuch</button>' +
      '<div class="empty" style="font-size:16.5px">Dieses ' +
      'Kapitel gibt es nicht. Zurück zum Inhaltsverzeichnis ' +
      'über „‹ Handbuch“.</div>';
  }
  var index = MANUAL_CHAPTERS.indexOf(chapter);
  var prev = MANUAL_CHAPTERS[index - 1];
  var next = MANUAL_CHAPTERS[index + 1];
  var navBtn = function (target, label) {
    return '<a class="btn" href="#/handbuch/' +
      manualEsc(target.id) + '" style="text-decoration:none;' +
      'display:flex;align-items:center;justify-content:center;' +
      'text-align:center;min-height:58px;font-size:16.5px">' +
      label + '</a>';
  };
  return '<button class="back" id="back" ' +
    'style="min-height:54px;font-size:17.5px">‹ Handbuch' +
    '</button>' +
    '<header class="top"><div class="eyebrow">Handbuch · ' +
    'Kapitel ' + (index + 1) + ' von ' +
    MANUAL_CHAPTERS.length + '</div>' +
    '<h1>' + manualEsc(chapter.icon) + ' ' +
    manualEsc(chapter.title) + '</h1>' +
    '<div class="sub" style="font-size:16px;line-height:1.55">' +
    manualEsc(chapter.kurz || '') + '</div></header>' +
    (chapter.sections || []).map(manualSectionHtml).join('') +
    '<div class="actions">' +
    (prev ? navBtn(prev, '‹ ' + manualEsc(prev.title)) : '') +
    (next ? navBtn(next, manualEsc(next.title) + ' ›') : '') +
    '</div>' +
    '<p class="local-note">Handbuch · Version ' +
    MANUAL_VERSION + ' · offline</p>';
}
function manualAppEl() {
  if (typeof app !== 'undefined' && app) return app;
  if (typeof document !== 'undefined' && document.getElementById) {
    return document.getElementById('app');
  }
  return null;
}
/* Übersicht: Suche + Inhaltsverzeichnis.
   Route-Hook: #/handbuch -> renderManual() */
function renderManual() {
  var el = manualAppEl();
  if (!el) return;
  el.innerHTML =
    '<button class="back" id="back" ' +
    'style="min-height:54px;font-size:17.5px">‹ Mehr</button>' +
    manualTocHtml(manualQuery);
  var back = document.getElementById('back');
  if (back) back.addEventListener('click', function () {
    if (typeof history !== 'undefined' && history.back) {
      history.back();
    } else {
      location.hash = '#/mehr';
    }
  });
  var input = document.getElementById('manual-search');
  if (input) input.addEventListener('input', function () {
    manualQuery = input.value;
    var results = document.getElementById('manual-results');
    if (results) results.innerHTML = manualSearchHtml(manualQuery);
  });
}
/* Kapitelansicht. Route-Hook:
   #/handbuch/<id> -> renderManualChapter(parts[1])
   Zurück wie andere Ansichten: history.back() zum
   Inhaltsverzeichnis (bzw. zur vorherigen Ansicht). */
function renderManualChapter(id) {
  var el = manualAppEl();
  if (!el) return;
  el.innerHTML = manualChapterHtml(id);
  var back = document.getElementById('back');
  if (back) back.addEventListener('click', function () {
    if (typeof history !== 'undefined' && history.back) {
      history.back();
    } else {
      location.hash = '#/handbuch';
    }
  });
  if (typeof window !== 'undefined' && window.scrollTo) {
    window.scrollTo(0, 0);
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MANUAL_VERSION: MANUAL_VERSION,
    MANUAL_CHAPTERS: MANUAL_CHAPTERS,
    manualChapterById: manualChapterById,
    manualNormalize: manualNormalize,
    manualChapterText: manualChapterText,
    manualSearch: manualSearch,
    manualTocHtml: manualTocHtml,
    manualChapterHtml: manualChapterHtml,
    manualSearchHtml: manualSearchHtml,
    renderManual: renderManual,
    renderManualChapter: renderManualChapter
  };
}
