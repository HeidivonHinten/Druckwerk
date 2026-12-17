# DruckWerk Sync-Protokoll v1 (vereinheitlicht)

Gilt ab Android **2.10.2** und Desktop **1.8.1**; ab Android **2.10.3** und Desktop **1.8.2** zusätzlich `appVersion` im Manifest und `expectedHash` gegen veraltete Vorschau (409 `stale-preview`). Referenz für beide
Repos (`druckarchiv-android`, `druckwerk-desktop`); Änderungen nur
hier und in beiden Implementierungen gleichzeitig.

## Endpunkte

Kanonisch (Clients versuchen zuerst diese):

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/sync/manifest` | Sync-Stand (JSON) |
| GET | `/api/sync/file?id=…&path=…&rel=…&kind=…&name=…&folder=…` | Datei laden |
| POST | `/api/sync/file?id=…&kind=…&name=…&folder=…&rel=…&action=…&hash=…` | Datei senden (Body = Bytes) |
| POST | `/api/sync/meta` | Daten-Eintrag senden (JSON, s. u.) |
| GET | `/api/sync/status` | `{ok,app,kind:"sync-status",version,deviceId,deviceName,allowUpload,endpoints[]}` |

Aliase (beide Server akzeptieren sie gleichwertig):

- `/api/sync/datei` = `/api/sync/file`
- `/api/sync/eintrag` = `/api/sync/meta`

Clients fallen bei **404/405/501** oder einer **HTML-Antwort**
(alter Desktop lieferte für unbekannte Pfade die Web-Shell mit 200)
von kanonisch auf den Alias zurück. Bei **409** wird nie
wiederholt/überschrieben. Unbekannte `/api/sync/*`-Pfade geben
404 JSON `{error, code:"not-found"}`.

## Zugang

- Nur private Netze (Heimnetz/Hotspot/VPN), nur `http://` im LAN.
- PIN-Sitzung Pflicht (Login `POST /login`, Formular `pin=…`,
  Antwort Cookie `druckwerk_session`, Android 303 / Desktop 200 JSON).
- Senden (POST file/meta) nur, wenn am Zielgerät Upload erlaubt ist,
  sonst 403 JSON `{error}`.
- Header: `Cookie`, bei POST `Origin: <Basis>`, `X-DruckWerk-Sync: 1`,
  Datei-Hash zusätzlich als `X-Sync-Hash`/`X-Content-SHA256`.
  Download-Antwort trägt `Content-Length`, `X-Sync-Hash`,
  `X-Content-SHA256`, `ETag: "<hash>"`, `Cache-Control: no-store`.

## Manifest

```json
{ "app": "druckwerk", "kind": "sync-manifest", "version": 1,
  "deviceId": "…", "deviceName": "…",
  "updatedAt": 1700000000000, "updatedAtMs": 1700000000000,
  "endpoints": ["/api/sync/manifest", "/api/sync/file", "…"],
  "entries": [ … ] }
```

`updatedAt` darf ms-Zahl (Android) oder ISO-String (Desktop) sein;
Empfänger normalisieren auf ms + ISO. Alte Manifeste ohne
`app`/`kind` werden akzeptiert, solange `version` + `entries` stimmen.

Eintrag:

```json
{ "id": "file:werkstatt/halter.stl", "kind": "file",
  "name": "halter.stl", "rel": "Werkstatt/halter.stl",
  "path": "Werkstatt/halter.stl", "folder": "Werkstatt",
  "hash": "<sha256-hex>", "size": 123,
  "updatedAt": …, "updatedAtMs": …, "deleted": false,
  "favorite": false, "tags": [], "notes": "",
  "meta": { "folder": "Werkstatt", "tags": [], "note": "",
            "favorite": false },
  "data": { } }
```

- `kind`: `file | gcode | folder | favorite | meta | settings | profile`.
  `.gcode/.gco/.bgcode` ist immer `gcode`, sonst `file`.
- `name` ist der Basename, `rel` der kanonische Zielpfad,
  `path` der tatsächliche Quellpfad, `folder` der Anzeige-Ordner.
  Alt-Form (`name` = Pfad, kein `rel`) wird normalisiert.
- Datei-ID kanonisch klein: `kind + ":" + [ordner "/"] + name`.
  Standard-Ordner fallen in ID/`rel` weg: `file` → „Importiert“,
  `gcode` → „Gesliceter G-Code“/„G-Code“. So ist dieselbe Datei im
  Handy-Import-Bucket und im PC-Hauptordner gleich.
- Daten-IDs: `meta:druckwerk`, `settings:druckwerk`,
  `profile:druckwerk` (Android-Gesamtprofil) bzw. `profile:<name>`
  (Desktop-Teilprofile), `favorite:<rel klein>`, `folder:<ordner klein>`.
  Alt `settings:einstellungen` wird auf `settings:druckwerk` normalisiert.
- `hash`: Datei-Bytes bzw. kanonisches JSON der bereinigten `data`
  (Schlüssel sortiert, kein Leerraum, UTF-8, ganze Zahlen ohne `.0`,
  String-Escaping wie `JSON.stringify`).
- `data` enthält nie Secret-Felder (token/passw/secret/api-key/
  pin/cookie/session/credential/authorization/… werden rekursiv
  entfernt, tokenartige Strings geschwärzt/entfernt).

## Datei senden/laden

- Laden: `id` bevorzugt, sonst `path`/`rel`/`name`+`folder`.
  Nicht gefunden → 404 JSON. Client prüft Größe + SHA-256 vor
  Übernahme, sonst verworfen (nichts überschrieben).
- Senden Query: `id, kind, name, folder, rel, path, action, hash`
  (`overwrite=1` als Alt-Alias für `action=overwrite`).
  `action`: `add | keepBoth | overwrite`.
  - Gleicher Inhalt schon vorhanden → 200 `{ok, vorhanden:true}`.
  - Anderer Inhalt + `add` → **409** `{error, code:"conflict", id, hash}`,
    nichts geändert.
  - `keepBoth` → Kopie mit Sync-/Konflikt-Namen, Original bleibt.
  - `overwrite` → nur mit Sicherungskopie (Desktop) bzw. atomarem
    Ersetzen nach vollständiger Übertragung (Android).
  - Hash-Mismatch (Query/Header) → 400 `{code:"hash-mismatch"}`,
    nichts übernommen.
- Antwort 200 JSON: `{ok, id, kind, name, folder, rel, hash, size,
  action, vorhanden?|kopie?|backup?}`.
- Limits: Android max. 64 MB je Datei (STL/3MF/G-Code),
  Desktop max. 256 MB (zusätzlich CAD-Endungen). Zu große/nicht
  unterstützte Dateien geben eine klare Fehlermeldung, kein Teil-Import.

## Daten senden (meta/eintrag)

Beide Payload-Formen werden von beiden Servern akzeptiert; neue
Clients senden beide in einem Body:

```json
{ "kind": "settings", "action": "add|keepBoth|overwrite",
  "id": "settings:druckwerk", "name": "Einstellungen",
  "hash": "<sha256 kanonisches data>", "hashCanonical": true,
  "data": { },
  "entry": { "id": "…", "kind": "settings", "name": "…",
             "hash": "…", "deleted": false, "data": { } } }
```

- `kind`: `meta | settings | profile | favorite | folder`.
  Alt-Android (≤2.10.1) kennt nur `meta|settings|profile` und
  antwortet sonst ehrlich mit 400.
- Hash wird nur bei `hashCanonical:true` streng geprüft
  (Alt-Payloads ohne kanonischen Hash bleiben lesbar).
- Antwort 200 JSON `{ok, id, kind, name, hash, action}`.
- Übernahme: gemeinsame Schlüssel werden gemappt
  (z. B. `theme`/`uiMode`), fremde Formate (Android-Meta/Profil auf
  PC, Desktop-Teilprofile auf Handy) als Import-Kopie gemerkt statt
  native Daten still zu ersetzen. `keepBoth` = immer Kopie.

## Konflikte / Löschen

- Gleicher Eintrag, anderer Hash = Konflikt. Standard in der
  Vorschau: überspringen. Nur ausdrückliche Wahl
  beide-behalten/überschreiben überträgt.
- `deleted:true` wird nie als Löschen übernommen, sondern als
  Konflikt mit Standard überspringen gezeigt. Sync löscht nie.
- Kein stilles Überschreiben: s. 409/Sicherungskopie oben.

## Kompatibilität

- Neu ↔ Neu: kanonisch.
- Neuer Client ↔ alter Desktop 1.8.0: Manifest ohne `kind` ok,
  Datei/Meta fallen per HTML-/404-Erkennung auf `datei`/`eintrag`
  zurück, beide Meta-Formen im Body.
- Neuer Client ↔ altes Android 2.10.1: kanonisch `file`/`meta`
  geht schon; `favorite`/`folder`-Einträge werden ehrlich abgelehnt.
- Alter Client ↔ neuer Server: Aliase + beide Payload-Formen +
  Query-Alternativen (`path`, `name`, `overwrite=1`) werden bedient.
- Uralte Handy-App ohne Sync-Endpunkt: Desktop baut ein
  Bibliotheks-Fallback-Manifest mit `hashKnown:false` (ehrlich
  markiert, Gleichheit nur über Name+Größe).
