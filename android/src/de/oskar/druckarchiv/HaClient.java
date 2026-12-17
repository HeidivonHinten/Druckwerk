package de.oskar.druckarchiv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Home-Assistant-REST-Aufrufe (Etappe C), komplett in Java, damit der
 * Long-Lived Token die Web-Oberfläche nie erreicht: Er wird hier aus
 * dem Keystore (HaStore) nur für den Authorization-Header
 * entschlüsselt, nie geloggt und nie in Antworten/Fehlertexte kopiert.
 *
 * Erlaubte Aufrufe (Allowlist, nichts anderes geht):
 *   GET  /api/                         Verbindungstest
 *   GET  /api/states                   Entitäten + Status
 *   GET  /api/services                 Aktionen der Integration finden
 *   POST /api/services/<domain>/<svc>  Pause/Fortsetzen/Abbrechen,
 *                                      Upload+Start der Integration
 *   POST /api/file_upload              G-Code an HA übergeben (startet
 *                                      noch nichts)
 *   GET  /api/camera_proxy/<entity>    Kamera-Standbild
 *   WS   /api/websocket                nur lesend: Registry für
 *                                      die Start-Angaben-Discovery
 *                                      (config_entries/get,
 *                                      config/device_registry/list,
 *                                      config/entity_registry/list)
 *
 * Ausweich-Regeln (v2.3, HaLogic.fallbackAllowed): Zuerst die
 * zuletzt erfolgreich erreichte Adresse, dann die andere (zuhause
 * <-> fern). Ausweichen nur bei Netzwerkfehlern ohne Antwort –
 * antwortet Home Assistant (401/403/404/500 …), wird nicht die
 * andere Adresse versucht. Lesende Aufrufe dürfen immer ausweichen;
 * Steuer-/Upload-/Start-Aktionen nur, wenn die Anfrage nachweislich
 * nicht gesendet wurde (Verbindungsaufbau gescheitert). Ist sie
 * schon raus und die Antwort bleibt aus, gibt es ehrlich einen
 * Fehler mit maybeSent statt einer Wiederholung.
 *
 * Jedes Ergebnis an die Oberfläche trägt zusätzlich zu den bisherigen
 * Feldern (ok/error/states/services/camera …): via
 * ("zuhause"|"fern"|""), fallbackUsed (bool) und errorKind
 * (HaLogic.errorKindFor, "" bei Erfolg). Adressen selbst und der
 * Token gehen nie an die Oberfläche.
 */
public final class HaClient {
    private final MainActivity activity;
    final HaStore store;

    HaClient(MainActivity activity) {
        this.activity = activity;
        this.store = new HaStore(activity);
    }

    /* ---------- Einstieg von der Bridge ---------- */

    void request(final String id, final String kind,
                 final String payloadJson) {
        new Thread(new Runnable() {
            @Override public void run() {
                JSONObject result;
                try {
                    JSONObject payload = payloadJson == null
                            || payloadJson.isEmpty()
                            ? new JSONObject()
                            : new JSONObject(payloadJson);
                    result = execute(kind, payload);
                } catch (Exception e) {
                    result = error(0, "Die Anfrage an Home Assistant hat "
                            + "nicht geklappt. Es wurde nichts automatisch "
                            + "wiederholt.", "", "", false);
                }
                activity.haResult(id, result.toString());
            }
        }).start();
    }

    private JSONObject execute(String kind, JSONObject payload)
            throws Exception {
        if (!store.isConfigured()) {
            return error(0, "Home Assistant ist noch nicht verbunden. "
                    + "Bitte zuerst Adresse und Token eintragen und die "
                    + "Verbindung testen.", "invalid", "", false);
        }
        if ("test".equals(kind)) return doTest();
        if ("states".equals(kind)) {
            return wrap(getWithFallback("/api/states", "status"));
        }
        if ("services".equals(kind)) {
            return wrap(getWithFallback("/api/services", "status"));
        }
        if ("discovery".equals(kind)) return doDiscovery(payload);
        if ("camera".equals(kind)) return doCamera(payload);
        if ("upload".equals(kind)) return doUpload(payload);
        if ("callService".equals(kind)) return doCallService(payload);
        return error(0, "Unbekannte Anfrage.", "invalid", "", false);
    }

    /* ---------- Verbindungstest ---------- */

    private JSONObject doTest() throws Exception {
        Response api = getWithFallback("/api/", "test");
        JSONArray checks = new JSONArray();
        if (api.error != null) {
            // Ehrlich aufschlüsseln: Antwortet der Server mit 401, ist
            // er erreichbar, aber der Token falsch; antwortet gar
            // nichts, wurde der Token nicht geprüft.
            boolean answered = api.status != 0;
            checks.put(check("Home Assistant erreichbar", answered,
                    answered ? "über " + api.via
                            + " geantwortet (HTTP " + api.status + ")"
                            : api.error));
            checks.put(check("Token in Ordnung", false,
                    answered ? api.error
                            : "Nicht geprüft – Home Assistant war nicht "
                              + "erreichbar."));
            JSONObject out = wrap(api);
            out.put("reachable", answered);
            out.put("tokenOk", false);
            out.put("checks", checks);
            return out;
        }
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("reachable", true);
        out.put("tokenOk", true);
        out.put("via", api.via);
        out.put("fallbackUsed", api.fallbackUsed);
        out.put("errorKind", "");
        checks.put(check("Home Assistant erreichbar", true,
                "über " + api.via
                        + (api.fallbackUsed
                           ? " (Ausweich-Adresse, die erste hat nicht "
                             + "geantwortet)" : "")));
        checks.put(check("Token in Ordnung", true,
                "Home Assistant hat den Token angenommen."));
        // Entitäten + Aktionen gleich mit prüfen (nur lesend).
        Response states = getWithFallback("/api/states", "test");
        java.util.List<String> blobs = new java.util.ArrayList<>();
        if (states.error == null && states.body != null) {
            JSONArray arr = new JSONArray(states.body);
            out.put("states", arr);
            blobs = entityBlobs(arr);
            int anycubic = 0;
            int cameras = 0;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject e = arr.optJSONObject(i);
                if (e == null) continue;
                if (e.optString("entity_id").startsWith("camera.")) {
                    cameras++;
                }
            }
            for (String blob : blobs) {
                if (HaLogic.isAnycubicEntityText(blob)) anycubic++;
            }
            out.put("entityCount", arr.length());
            out.put("anycubicCount", anycubic);
            out.put("cameraCount", cameras);
            checks.put(check("Anycubic-Entitäten gefunden",
                    anycubic > 0,
                    anycubic > 0 ? anycubic + " gefunden"
                            : HaLogic.entitiesMissingText()));
            checks.put(check("Kamera-Entitäten", cameras > 0,
                    cameras > 0 ? cameras + " gefunden"
                            : "Keine Kamera-Entität in Home Assistant "
                              + "gefunden."));
            int aceSlots = HaLogic.aceSlotCount(blobs);
            checks.put(check("ACE-Slot-Details vorhanden", aceSlots > 0,
                    aceSlots > 0
                            ? aceSlots + " Slot(s) mit Material/Farbe/"
                              + "Restmenge erkannt"
                            : "Nein – die Integration liefert keine "
                              + "Slot-Details (Material/Farbe) in den "
                              + "Entitäten."));
            Boolean online = HaLogic.printerOnline(blobs);
            checks.put(check("Drucker online",
                    Boolean.TRUE.equals(online),
                    online == null ? "Nicht erkennbar (kein Online-/"
                            + "Status-Sensor mit eindeutigem Zustand)"
                            : online ? "Ja, mindestens ein Drucker "
                                    + "meldet sich"
                            : "Nein, der Drucker meldet sich nicht "
                              + "(offline/unavailable)"));
        } else {
            String detail = states.error != null ? states.error
                    : "Entitäten konnten nicht gelesen werden.";
            checks.put(check("Anycubic-Entitäten gefunden", false,
                    detail));
            checks.put(check("Kamera-Entitäten", false, detail));
            checks.put(check("ACE-Slot-Details vorhanden", false,
                    "Nicht geprüft – Entitäten konnten nicht gelesen "
                    + "werden."));
            checks.put(check("Drucker online", false,
                    "Nicht erkennbar – Entitäten konnten nicht gelesen "
                    + "werden."));
        }
        Response services = getWithFallback("/api/services", "test");
        if (services.error == null && services.body != null) {
            JSONArray arr = new JSONArray(services.body);
            out.put("services", arr);
            String action = findUploadStartAction(arr);
            checks.put(check("Upload+Start-Aktion gefunden",
                    !action.isEmpty(),
                    !action.isEmpty() ? action
                            : HaLogic.integrationMissingText()));
        } else {
            checks.put(check("Upload+Start-Aktion gefunden", false,
                    services.error != null ? services.error
                            : HaLogic.integrationMissingText()));
        }
        // Start-Angaben-Discovery: Registry nur lesend mit holen,
        // damit die Oberfläche config_entry/printer_id/device_id
        // automatisch finden und speichern kann.
        long registryDeadline = System.currentTimeMillis()
                + 10000;
        RegistryResult registry = fetchRegistry(
                new java.util.HashSet<String>(), registryDeadline);
        out.put("registry", registry.registry);
        out.put("registryErrors", registry.errors);
        int registryCount = registry.registry
                .optJSONArray("configEntries").length()
                + registry.registry.optJSONArray("devices").length()
                + registry.registry.optJSONArray("entities").length();
        checks.put(check("Start-Angaben automatisch gesucht",
                registry.anyPart,
                registry.anyPart
                        ? "Registry lesbar (" + registryCount
                          + " Anycubic-Einträge) – config_entry/"
                          + "printer_id/device_id werden automatisch "
                          + "gesucht und gespeichert."
                        : "Registry nicht lesbar (z. B. Benutzer "
                          + "kein Admin) – Angaben werden aus "
                          + "Entitäten/Auswahlfeldern gesucht, "
                          + "manuell geht als Fallback."));
        out.put("checks", checks);
        return out;
    }

    private static JSONObject check(String label, boolean ok,
                                    String detail) throws Exception {
        return new JSONObject().put("label", label).put("ok", ok)
                .put("detail", detail == null ? "" : detail);
    }

    /** Entitäten als Textblöcke für die HaLogic-Heuristik
     *  (entity_id + friendly_name / state= / attrs=). */
    private static java.util.List<String> entityBlobs(JSONArray states) {
        java.util.List<String> out = new java.util.ArrayList<>();
        for (int i = 0; i < states.length(); i++) {
            JSONObject e = states.optJSONObject(i);
            if (e == null) continue;
            JSONObject attrs = e.optJSONObject("attributes");
            out.add(e.optString("entity_id") + " "
                    + (attrs == null ? ""
                       : attrs.optString("friendly_name"))
                    + "\nstate=" + e.optString("state")
                    + "\nattrs=" + (attrs == null ? "{}"
                                    : attrs.toString()));
        }
        return out;
    }

    /** Upload+Start-Aktion der Integration suchen (wie haFindServices
     *  in der Oberfläche). Liefert "domain.service" oder "". */
    private static String findUploadStartAction(JSONArray services) {
        String found = "";
        for (int i = 0; i < services.length(); i++) {
            JSONObject entry = services.optJSONObject(i);
            if (entry == null) continue;
            String domain = entry.optString("domain");
            JSONObject svcs = entry.optJSONObject("services");
            if (svcs == null) continue;
            java.util.Iterator<String> names = svcs.keys();
            while (names.hasNext()) {
                String name = names.next();
                if (!name.startsWith("print_and_upload")) continue;
                if (!domain.contains("anycubic") && found.isEmpty()) {
                    found = domain + "." + name;
                }
                if (domain.contains("anycubic")) {
                    if ("print_and_upload_save_in_cloud".equals(name)) {
                        return domain + "." + name;
                    }
                    if (found.isEmpty()
                            || !found.startsWith(domain + ".")) {
                        found = domain + "." + name;
                    }
                }
            }
        }
        return found;
    }

    /* ---------- Start-Angaben automatisch suchen (Discovery) ----------
     * Nur lesend: /api/states + /api/services (REST) und die
     * Registry über die HA-WebSocket-API (config_entries/get,
     * config/device_registry/list, config/entity_registry/list).
     * Lädt nichts hoch und startet nichts. Die Registry wird hier
     * auf Anycubic-relevante Einträge gefiltert und von allen
     * nicht benötigten Feldern befreit (keine Konfigurations-
     * daten, keine unique_ids, kein Token), bevor sie an die
     * Oberfläche geht. Ist die Registry für den Benutzer nicht
     * erlaubt (kein Admin), bleibt es bei Entitäten/Auswahl-
     * feldern – ehrlich als registryErrors gemeldet. */

    private JSONObject doDiscovery(JSONObject payload)
            throws Exception {
        long deadline = System.currentTimeMillis()
                + HaLogic.HA_DISCOVERY_BUDGET_MS;
        java.util.Set<String> wantedEntities =
                new java.util.HashSet<>();
        JSONArray wanted = payload.optJSONArray("entityIds");
        if (wanted != null) {
            for (int i = 0; i < wanted.length() && i < 100; i++) {
                String id = wanted.optString(i, "");
                if (HaLogic.isEntityId(id)) wantedEntities.add(id);
            }
        }
        Response states = getWithFallback("/api/states", "status",
                false, budgetLeft(deadline, 8000));
        if (states.error != null) return wrap(states);
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("status", states.status);
        out.put("reachable", true);
        out.put("tokenOk", true);
        out.put("via", states.via);
        out.put("fallbackUsed", states.fallbackUsed);
        out.put("errorKind", "");
        out.put("states", new JSONArray(states.body));
        Response services = getWithFallback("/api/services",
                "status", false, budgetLeft(deadline, 8000));
        JSONArray registryErrors = new JSONArray();
        if (services.error == null && services.body != null) {
            out.put("services", new JSONArray(services.body));
        } else {
            registryErrors.put("Aktionen (Auswahlfelder) konnten "
                    + "nicht gelesen werden.");
        }
        RegistryResult registry = fetchRegistry(wantedEntities,
                deadline);
        out.put("registry", registry.registry);
        for (int i = 0; i < registry.errors.length(); i++) {
            registryErrors.put(registry.errors.optString(i));
        }
        out.put("registryErrors", registryErrors);
        return out;
    }

    private static int budgetLeft(long deadline, int capMs) {
        long left = deadline - System.currentTimeMillis();
        if (left < 800) return 800;
        return (int) Math.min(capMs, left);
    }

    private static final class RegistryResult {
        JSONObject registry = emptyRegistry();
        JSONArray errors = new JSONArray();
        boolean anyPart;
    }

    private static JSONObject emptyRegistry() {
        JSONObject out = new JSONObject();
        try {
            out.put("configEntries", new JSONArray());
            out.put("devices", new JSONArray());
            out.put("entities", new JSONArray());
        } catch (Exception ignored) { }
        return out;
    }

    /** Registry lesend holen; Ausweichen auf die andere Adresse
     *  ist erlaubt (keine Wirkung), außer bei abgelehntem Token. */
    private RegistryResult fetchRegistry(
            java.util.Set<String> wantedEntities, long deadline) {
        RegistryResult last = new RegistryResult();
        java.util.List<String> bases = HaLogic.orderedBases(
                store.activeUrl(), store.localUrl(),
                store.remoteUrl());
        for (String base : bases) {
            if (System.currentTimeMillis() > deadline - 800) break;
            String token = store.tokenForRequest();
            if (token == null) {
                last.errors.put("Registry konnte nicht gelesen "
                        + "werden (Token nicht lesbar).");
                return last;
            }
            try {
                RegistryResult result = wsRegistryOnce(base, token,
                        deadline, wantedEntities);
                last = result;
                if (result.anyPart) {
                    store.setActiveUrl(base);
                    return result;
                }
                // Keine Teilantwort (z. B. nicht erlaubt): andere
                // Adresse ist derselbe Server, kein Ausweichen.
                return result;
            } catch (WsAuthException e) {
                last = new RegistryResult();
                last.errors.put("Registry nicht lesbar: Home "
                        + "Assistant hat den Token abgelehnt.");
                return last;
            } catch (Exception e) {
                // Netzwerkfehler ohne Antwort: nächste Adresse darf
                // ran (nur lesend). Fehlertext ohne Inhalte/Token.
                last = new RegistryResult();
                last.errors.put("Registry über diese Adresse nicht "
                        + "erreichbar.");
            }
        }
        return last;
    }

    private static final class WsAuthException extends Exception { }

    private static final String[] WS_COMMANDS = {
        "config_entries/get", "config/device_registry/list",
        "config/entity_registry/list"
    };

    /**
     * Minimaler WebSocket-Client (RFC 6455) nur für die drei
     * lesenden Registry-Kommandos. Gleiche Adress-Regeln wie REST
     * (HaLogic.normalizeBaseUrl: http nur Heimnetz, fern https
     * mit Zertifikats- und Hostnamen-Prüfung). Token geht nur in
     * der Auth-Nachricht an Home Assistant, nie in Logs/Fehler.
     */
    private RegistryResult wsRegistryOnce(String base, String token,
            long deadline, java.util.Set<String> wantedEntities)
            throws Exception {
        String normalized = HaLogic.normalizeBaseUrl(base);
        if (normalized == null) {
            throw new IllegalArgumentException("Adresse ungültig");
        }
        java.net.URI uri = new java.net.URI(normalized);
        boolean secure = "https".equalsIgnoreCase(uri.getScheme());
        String host = uri.getHost();
        int port = uri.getPort() > 0 ? uri.getPort()
                : (secure ? 443 : 80);
        String prefix = uri.getPath() == null ? "" : uri.getPath();
        java.net.Socket socket;
        if (secure) {
            javax.net.ssl.SSLSocket ssl =
                    (javax.net.ssl.SSLSocket) javax.net.ssl
                            .SSLSocketFactory.getDefault()
                            .createSocket();
            javax.net.ssl.SSLParameters params =
                    ssl.getSSLParameters();
            params.setEndpointIdentificationAlgorithm("HTTPS");
            if (!host.matches("[0-9.]+") && !host.contains(":")) {
                params.setServerNames(java.util.Collections
                        .singletonList(
                                new javax.net.ssl.SNIHostName(host)));
            }
            ssl.setSSLParameters(params);
            socket = ssl;
        } else {
            socket = new java.net.Socket();
        }
        try {
            int connectMs = budgetLeft(deadline, 5000);
            socket.connect(new java.net.InetSocketAddress(host, port),
                    connectMs);
            if (socket instanceof javax.net.ssl.SSLSocket) {
                ((javax.net.ssl.SSLSocket) socket).startHandshake();
            }
            java.io.InputStream in = new java.io.BufferedInputStream(
                    socket.getInputStream());
            java.io.OutputStream out = socket.getOutputStream();
            byte[] keyBytes = new byte[16];
            new java.security.SecureRandom().nextBytes(keyBytes);
            String wsKey = Base64.encodeToString(keyBytes,
                    Base64.NO_WRAP);
            String hostHeader = host.contains(":")
                    ? "[" + host + "]" : host;
            if (uri.getPort() > 0) hostHeader += ":" + port;
            String origin = uri.getScheme() + "://" + hostHeader;
            String request = "GET " + prefix + "/api/websocket"
                    + " HTTP/1.1\r\n"
                    + "Host: " + hostHeader + "\r\n"
                    + "Upgrade: websocket\r\n"
                    + "Connection: Upgrade\r\n"
                    + "Sec-WebSocket-Key: " + wsKey + "\r\n"
                    + "Sec-WebSocket-Version: 13\r\n"
                    + "Origin: " + origin + "\r\n\r\n";
            out.write(request.getBytes(StandardCharsets.UTF_8));
            out.flush();
            String headers = readHttpHeaders(socket, in, deadline);
            if (!headers.startsWith("HTTP/1.1 101")
                    && !headers.startsWith("HTTP/1.0 101")) {
                if (headers.contains(" 401")
                        || headers.contains(" 403")) {
                    throw new WsAuthException();
                }
                throw new java.io.IOException(
                        "WebSocket nicht angenommen");
            }
            String expectedAccept = wsAccept(wsKey);
            if (!headers.toLowerCase(java.util.Locale.ROOT).contains(
                    "sec-websocket-accept: "
                            + expectedAccept.toLowerCase(
                                    java.util.Locale.ROOT))) {
                throw new java.io.IOException(
                        "WebSocket-Antwort ungültig");
            }
            // Auth: erst auth_required abwarten, dann Token senden.
            JSONObject first = wsReadJson(socket, in, out, deadline);
            if (first == null || !"auth_required".equals(
                    first.optString("type"))) {
                throw new java.io.IOException(
                        "WebSocket-Auth unerwartet");
            }
            JSONObject auth = new JSONObject();
            auth.put("type", "auth");
            auth.put("access_token", token);
            wsSendText(out, auth.toString());
            JSONObject authResult = wsReadJson(socket, in, out,
                    deadline);
            if (authResult == null || !"auth_ok".equals(
                    authResult.optString("type"))) {
                throw new WsAuthException();
            }
            for (int i = 0; i < WS_COMMANDS.length; i++) {
                if (!HaLogic.isAllowedWsCommand(WS_COMMANDS[i])) {
                    throw new IllegalStateException("Kommando");
                }
                JSONObject cmd = new JSONObject();
                cmd.put("id", i + 1);
                cmd.put("type", WS_COMMANDS[i]);
                wsSendText(out, cmd.toString());
            }
            JSONArray rawEntries = new JSONArray();
            JSONArray rawDevices = new JSONArray();
            JSONArray rawEntities = new JSONArray();
            RegistryResult result = new RegistryResult();
            int answered = 0;
            while (answered < WS_COMMANDS.length) {
                JSONObject msg = wsReadJson(socket, in, out, deadline);
                if (msg == null) break;
                if (!"result".equals(msg.optString("type"))) continue;
                int id = msg.optInt("id", 0);
                if (id < 1 || id > WS_COMMANDS.length) continue;
                answered++;
                if (!msg.optBoolean("success", false)) {
                    String code = "";
                    JSONObject err = msg.optJSONObject("error");
                    if (err != null) {
                        code = err.optString("code", "")
                                .replaceAll("[^a-z_]", "");
                    }
                    if ("unauthorized".equals(code)) {
                        result.errors.put("Registry-Teil nicht "
                                + "erlaubt (Benutzer ist vermutlich "
                                + "kein Admin) – Entitäten und "
                                + "Auswahlfelder werden trotzdem "
                                + "genutzt.");
                    } else {
                        result.errors.put("Registry-Teil konnte "
                                + "nicht gelesen werden"
                                + (code.isEmpty() ? "."
                                        : " (" + code + ")."));
                    }
                    continue;
                }
                result.anyPart = true;
                Object value = msg.opt("result");
                JSONArray arr = value instanceof JSONArray
                        ? (JSONArray) value : new JSONArray();
                if (id == 1) rawEntries = arr;
                else if (id == 2) rawDevices = arr;
                else rawEntities = arr;
            }
            try {
                wsSendFrame(out, 0x8, new byte[0]);
            } catch (Exception ignored) { }
            result.registry = sanitizeRegistry(rawEntries,
                    rawDevices, rawEntities, wantedEntities);
            return result;
        } finally {
            try { socket.close(); } catch (Exception ignored) { }
        }
    }

    private static String wsAccept(String wsKey) throws Exception {
        java.security.MessageDigest sha1 =
                java.security.MessageDigest.getInstance("SHA-1");
        byte[] digest = sha1.digest((wsKey
                + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
                .getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(digest, Base64.NO_WRAP);
    }

    private static String readHttpHeaders(java.net.Socket socket,
            java.io.InputStream in, long deadline) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int matched = 0;
        byte[] end = {'\r', '\n', '\r', '\n'};
        while (buf.size() < 16384) {
            socket.setSoTimeout(budgetLeft(deadline, 8000));
            int b = in.read();
            if (b < 0) break;
            buf.write(b);
            matched = b == end[matched] ? matched + 1
                    : (b == '\r' ? 1 : 0);
            if (matched == 4) break;
        }
        return new String(buf.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void wsSendText(java.io.OutputStream out,
            String text) throws Exception {
        wsSendFrame(out, 0x1, text.getBytes(StandardCharsets.UTF_8));
    }

    /** Client-Frame, immer maskiert (RFC 6455). */
    private static void wsSendFrame(java.io.OutputStream out,
            int opcode, byte[] payload) throws Exception {
        ByteArrayOutputStream frame = new ByteArrayOutputStream();
        frame.write(0x80 | opcode);
        byte[] mask = new byte[4];
        new java.security.SecureRandom().nextBytes(mask);
        if (payload.length < 126) {
            frame.write(0x80 | payload.length);
        } else if (payload.length <= 65535) {
            frame.write(0x80 | 126);
            frame.write((payload.length >> 8) & 0xff);
            frame.write(payload.length & 0xff);
        } else {
            frame.write(0x80 | 127);
            for (int i = 7; i >= 0; i--) {
                frame.write((int) ((payload.length >> (8 * i))
                        & 0xff));
            }
        }
        frame.write(mask);
        for (int i = 0; i < payload.length; i++) {
            frame.write(payload[i] ^ mask[i % 4]);
        }
        out.write(frame.toByteArray());
        out.flush();
    }

    /** Eine komplette Text-Nachricht lesen (Fragmentierung, Ping). */
    private static JSONObject wsReadJson(java.net.Socket socket,
            java.io.InputStream in, java.io.OutputStream out,
            long deadline) throws Exception {
        ByteArrayOutputStream message = new ByteArrayOutputStream();
        while (true) {
            socket.setSoTimeout(budgetLeft(deadline, 8000));
            int b0 = in.read();
            if (b0 < 0) return null;
            int b1 = in.read();
            if (b1 < 0) return null;
            boolean fin = (b0 & 0x80) != 0;
            int opcode = b0 & 0x0f;
            boolean masked = (b1 & 0x80) != 0;
            long length = b1 & 0x7f;
            if (length == 126) {
                length = ((long) readByte(in) << 8) | readByte(in);
            } else if (length == 127) {
                length = 0;
                for (int i = 0; i < 8; i++) {
                    length = (length << 8) | readByte(in);
                }
            }
            if (length < 0 || length > 16 * 1024 * 1024) {
                throw new java.io.IOException(
                        "WebSocket-Nachricht zu groß");
            }
            byte[] mask = new byte[4];
            if (masked) readFully(in, mask);
            byte[] payload = new byte[(int) length];
            readFully(in, payload);
            if (masked) {
                for (int i = 0; i < payload.length; i++) {
                    payload[i] = (byte) (payload[i] ^ mask[i % 4]);
                }
            }
            if (opcode == 0x9) { // Ping -> Pong
                wsSendFrame(out, 0xA, payload);
                continue;
            }
            if (opcode == 0xA) continue; // Pong
            if (opcode == 0x8) return null; // Close
            if (opcode == 0x1 || opcode == 0x2 || opcode == 0x0) {
                message.write(payload);
                if (message.size() > 16 * 1024 * 1024) {
                    throw new java.io.IOException(
                            "WebSocket-Nachricht zu groß");
                }
                if (fin) {
                    return new JSONObject(new String(
                            message.toByteArray(),
                            StandardCharsets.UTF_8));
                }
            }
        }
    }

    private static int readByte(java.io.InputStream in)
            throws Exception {
        int b = in.read();
        if (b < 0) throw new java.io.EOFException();
        return b;
    }

    private static void readFully(java.io.InputStream in, byte[] buf)
            throws Exception {
        int off = 0;
        while (off < buf.length) {
            int n = in.read(buf, off, buf.length - off);
            if (n < 0) throw new java.io.EOFException();
            off += n;
        }
    }

    /** Registry auf Anycubic-Relevantes filtern + Felder-Whitelist.
     *  Keine Konfigurationsdaten, keine unique_ids, keine
     *  fremden Geräte/Entitäten an die Oberfläche. */
    private static JSONObject sanitizeRegistry(JSONArray rawEntries,
            JSONArray rawDevices, JSONArray rawEntities,
            java.util.Set<String> wantedEntities) throws Exception {
        java.util.Set<String> anyEntryIds = new java.util.HashSet<>();
        for (int i = 0; i < rawEntries.length(); i++) {
            JSONObject e = rawEntries.optJSONObject(i);
            if (e == null) continue;
            String text = (e.optString("domain") + " "
                    + e.optString("title")).toLowerCase(
                            java.util.Locale.ROOT);
            if (text.contains("anycubic") || text.contains("kobra")) {
                anyEntryIds.add(e.optString("entry_id"));
            }
        }
        java.util.Set<String> keepDeviceIds =
                new java.util.HashSet<>();
        java.util.Set<String> keepEntityIds =
                new java.util.HashSet<>(wantedEntities);
        // Zwei Durchläufe: Verknüpfungen Entität <-> Gerät/Entry.
        for (int pass = 0; pass < 2; pass++) {
            for (int i = 0; i < rawEntities.length(); i++) {
                JSONObject e = rawEntities.optJSONObject(i);
                if (e == null) continue;
                String text = (e.optString("entity_id") + " "
                        + e.optString("platform") + " "
                        + e.optString("name") + " "
                        + e.optString("original_name"))
                        .toLowerCase(java.util.Locale.ROOT);
                boolean keep = keepEntityIds.contains(
                        e.optString("entity_id"))
                        || text.contains("anycubic")
                        || text.contains("kobra")
                        || anyEntryIds.contains(
                                e.optString("config_entry_id"))
                        || keepDeviceIds.contains(
                                e.optString("device_id"));
                if (keep) {
                    keepEntityIds.add(e.optString("entity_id"));
                    if (!e.optString("device_id").isEmpty()) {
                        keepDeviceIds.add(e.optString("device_id"));
                    }
                    if (!e.optString("config_entry_id").isEmpty()
                            && text.contains("anycubic")) {
                        anyEntryIds.add(
                                e.optString("config_entry_id"));
                    }
                }
            }
            for (int i = 0; i < rawDevices.length(); i++) {
                JSONObject d = rawDevices.optJSONObject(i);
                if (d == null) continue;
                String text = (d.optString("name") + " "
                        + d.optString("name_by_user") + " "
                        + d.optString("manufacturer") + " "
                        + d.optString("model")).toLowerCase(
                                java.util.Locale.ROOT);
                boolean keep = keepDeviceIds.contains(
                        d.optString("id"))
                        || text.contains("anycubic")
                        || text.contains("kobra");
                JSONArray entries = d.optJSONArray("config_entries");
                if (!keep && entries != null) {
                    for (int j = 0; j < entries.length(); j++) {
                        if (anyEntryIds.contains(
                                entries.optString(j))) {
                            keep = true;
                            break;
                        }
                    }
                }
                JSONArray identifiers = d.optJSONArray("identifiers");
                if (!keep && identifiers != null) {
                    for (int j = 0; j < identifiers.length(); j++) {
                        JSONArray ident = identifiers.optJSONArray(j);
                        if (ident != null && ident.optString(0)
                                .toLowerCase(java.util.Locale.ROOT)
                                .contains("anycubic")) {
                            keep = true;
                            break;
                        }
                    }
                }
                if (keep) keepDeviceIds.add(d.optString("id"));
            }
        }
        JSONObject out = emptyRegistry();
        JSONArray entriesOut = out.getJSONArray("configEntries");
        for (int i = 0; i < rawEntries.length(); i++) {
            JSONObject e = rawEntries.optJSONObject(i);
            if (e == null || !anyEntryIds.contains(
                    e.optString("entry_id"))) continue;
            JSONObject clean = new JSONObject();
            clean.put("entry_id", e.optString("entry_id"));
            clean.put("domain", e.optString("domain"));
            clean.put("title", e.optString("title"));
            clean.put("state", e.optString("state"));
            entriesOut.put(clean);
        }
        JSONArray devicesOut = out.getJSONArray("devices");
        for (int i = 0; i < rawDevices.length(); i++) {
            JSONObject d = rawDevices.optJSONObject(i);
            if (d == null || !keepDeviceIds.contains(
                    d.optString("id"))) continue;
            JSONObject clean = new JSONObject();
            clean.put("id", d.optString("id"));
            clean.put("name", d.optString("name"));
            clean.put("name_by_user", d.optString("name_by_user"));
            clean.put("manufacturer", d.optString("manufacturer"));
            clean.put("model", d.optString("model"));
            // hass-anycubic: serial_number = printer_id,
            // hw_version = "Printer ID: <printer_id>".
            clean.put("serial_number",
                    d.optString("serial_number"));
            clean.put("hw_version", d.optString("hw_version"));
            // Beziehung Zubehör (ACE) -> Drucker-Gerät, damit die
            // Oberfläche Kandidaten eindeutig zuordnen kann.
            clean.put("via_device_id",
                    d.optString("via_device_id"));
            JSONArray cleanEntries = new JSONArray();
            JSONArray entries = d.optJSONArray("config_entries");
            if (entries != null) {
                for (int j = 0; j < entries.length(); j++) {
                    cleanEntries.put(entries.optString(j));
                }
            }
            clean.put("config_entries", cleanEntries);
            JSONArray cleanIdents = new JSONArray();
            JSONArray identifiers = d.optJSONArray("identifiers");
            if (identifiers != null) {
                for (int j = 0; j < identifiers.length(); j++) {
                    JSONArray ident = identifiers.optJSONArray(j);
                    if (ident == null || !ident.optString(0)
                            .toLowerCase(java.util.Locale.ROOT)
                            .contains("anycubic")) continue;
                    JSONArray pair = new JSONArray();
                    pair.put(ident.optString(0));
                    pair.put(ident.optString(1));
                    cleanIdents.put(pair);
                }
            }
            clean.put("identifiers", cleanIdents);
            devicesOut.put(clean);
        }
        JSONArray entitiesOut = out.getJSONArray("entities");
        for (int i = 0; i < rawEntities.length(); i++) {
            JSONObject e = rawEntities.optJSONObject(i);
            if (e == null || !keepEntityIds.contains(
                    e.optString("entity_id"))) continue;
            JSONObject clean = new JSONObject();
            clean.put("entity_id", e.optString("entity_id"));
            clean.put("device_id", e.optString("device_id"));
            clean.put("config_entry_id",
                    e.optString("config_entry_id"));
            clean.put("platform", e.optString("platform"));
            clean.put("name", e.optString("name"));
            clean.put("original_name",
                    e.optString("original_name"));
            entitiesOut.put(clean);
        }
        return out;
    }

    /* ---------- Kamera-Standbild ---------- */

    /* Kamera-Standbild mit Fallbacks: 1) /api/camera_proxy
     * (Standbild), 2) /api/camera_proxy_stream (Live/MJPEG,
     * erstes JPEG), 3) entity_picture der Entität. „Mein S1
     * Kamera“ liefert in HA oft nur „Live view“ und Standbild
     * 500 – dann greift der Stream. Token nur im Header bzw.
     * in der von HA signierten entity_picture-Query zurück an
     * HA, nie in Logs/Fehlern. Gesamtbudget bleibt unter dem
     * UI-Zeitlimit (12 Sek.), kein Endlos-Laden. */
    private JSONObject doCamera(JSONObject payload) throws Exception {
        String entity = payload.optString("entityId", "");
        if (!HaLogic.isEntityId(entity)
                || !entity.startsWith("camera.")) {
            return error(0, "Bitte zuerst eine Kamera-Entität auswählen.",
                    "camera", "", false);
        }
        String entityPicture = payload.optString("entityPicture", "");
        if (!HaLogic.isValidEntityPicture(entityPicture, entity)) {
            entityPicture = "";
        }
        long deadline = System.currentTimeMillis() + 11000;
        Response last = null;
        String[] paths = {"/api/camera_proxy/" + entity,
            "/api/camera_proxy_stream/" + entity, entityPicture};
        String[] sources = {"standbild", "live-stream",
            "entity-picture"};
        for (int i = 0; i < paths.length; i++) {
            if (paths[i] == null || paths[i].isEmpty()) continue;
            long left = deadline - System.currentTimeMillis();
            if (left < 1200 && last != null) break;
            int budget = (int) Math.max(1200,
                    Math.min(i == 0 ? 4000 : 3500, left));
            Response r;
            if (i == 1) {
                r = cameraStreamOnce(paths[i], budget);
            } else {
                r = getWithFallback(paths[i], "camera", true, budget);
            }
            if (r.error == null && r.bytes != null
                    && r.bytes.length > 0
                    && (r.contentType == null
                        || r.contentType.isEmpty()
                        || r.contentType.startsWith("image/"))) {
                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("via", r.via);
                out.put("fallbackUsed", r.fallbackUsed || i > 0);
                out.put("errorKind", "");
                out.put("source", sources[i]);
                String mime = r.contentType != null
                        && r.contentType.startsWith("image/")
                        ? r.contentType.split(";")[0].trim()
                        : "image/jpeg";
                out.put("dataUrl", "data:" + mime + ";base64,"
                        + Base64.encodeToString(r.bytes,
                                Base64.NO_WRAP));
                return out;
            }
            if (r.error == null) {
                r.error = "Home Assistant hat für diese Kamera "
                        + "kein Bild geliefert (nur Platzhalter/"
                        + "„Live view“).";
                r.errorKind = "camera";
            }
            /* 500 merken: verständlichster Fehler gewinnt. */
            if (last == null || r.status >= 500
                    || last.status < 500) {
                last = r;
            }
            /* Token abgelehnt / Entität fehlt: Fallbacks helfen
               nicht, ehrlich sofort melden. */
            if (r.status == 401 || r.status == 403
                    || r.status == 404) break;
        }
        if (last != null && last.status >= 500) {
            JSONObject out = error(last.status,
                    HaLogic.cameraServerErrorText(last.status),
                    "camera_500", last.via, last.fallbackUsed);
            out.put("source", "none");
            return out;
        }
        if (last != null) return wrap(last);
        return error(0, "Kamera-Bild konnte nicht geladen werden.",
                "camera", "", false);
    }

    /** Live-Stream (MJPEG) lesen, bis das erste JPEG komplett
     *  ist, dann Verbindung schließen. */
    private Response cameraStreamOnce(String path, int budgetMs) {
        Response last = null;
        long deadline = System.currentTimeMillis() + budgetMs;
        for (String base : HaLogic.orderedBases(store.activeUrl(),
                store.localUrl(), store.remoteUrl())) {
            long left = deadline - System.currentTimeMillis();
            if (left < 800 && last != null) break;
            String token = store.tokenForRequest();
            if (token == null) return tokenMissing();
            HttpURLConnection conn = null;
            try {
                conn = open(base + path, token);
                conn.setRequestMethod("GET");
                int budget = (int) Math.max(800, left);
                conn.setConnectTimeout(
                        HaLogic.connectTimeoutMs(budget));
                conn.setReadTimeout(HaLogic.readTimeoutMs(budget));
                conn.connect();
                Response r = new Response();
                r.status = conn.getResponseCode();
                r.contentType = conn.getContentType();
                r.via = viaOf(base);
                if (r.status < 200 || r.status >= 300) {
                    r.error = HaLogic.httpErrorText(r.status,
                            "camera");
                    r.errorKind = HaLogic.errorKindFor(r.status,
                            "camera");
                    return r;
                }
                InputStream in = new java.io.BufferedInputStream(
                        conn.getInputStream());
                ByteArrayOutputStream buf =
                        new ByteArrayOutputStream();
                byte[] chunk = new byte[32768];
                byte[] jpeg = null;
                while (buf.size() < 3 * 1024 * 1024
                        && System.currentTimeMillis() < deadline) {
                    int n = in.read(chunk);
                    if (n < 0) break;
                    buf.write(chunk, 0, n);
                    jpeg = HaLogic.extractJpeg(buf.toByteArray());
                    if (jpeg != null) break;
                }
                if (jpeg != null && jpeg.length > 0) {
                    r.bytes = jpeg;
                    r.contentType = "image/jpeg";
                    store.setActiveUrl(base);
                    return r;
                }
                r.error = "Der Live-Stream der Druckerkamera hat "
                        + "kein Bild geliefert.";
                r.errorKind = "camera";
                last = r;
            } catch (Exception e) {
                last = unreachable(e, true);
            } finally {
                if (conn != null) conn.disconnect();
            }
            if (last != null && last.status != 0) return last;
        }
        return last != null ? last
                : errorResponseCamera();
    }

    private Response errorResponseCamera() {
        Response r = new Response();
        r.status = 0;
        r.networkError = true;
        r.errorKind = "unreachable";
        r.error = HaLogic.unreachableText(null);
        return r;
    }

    /* ---------- G-Code an HA hochladen (startet nichts) ---------- */

    private JSONObject doUpload(JSONObject payload) throws Exception {
        String path = payload.optString("gcodePath", "");
        String name = payload.optString("gcodeName", "druck.gcode");
        File root = new File(activity.getFilesDir(), "gcode")
                .getCanonicalFile();
        File file = new File(path).getCanonicalFile();
        if (!file.getPath().startsWith(root.getPath() + File.separator)
                || !file.isFile()) {
            return error(0, "Die G-Code-Datei wurde nicht gefunden. "
                    + "Bitte erneut slicen.", "invalid", "", false);
        }
        if (file.length() > HaLogic.HA_UPLOAD_MAX_BYTES) {
            return error(413, HaLogic.httpErrorText(413, "upload")
                    + " Diese Datei hat "
                    + Math.round(file.length() / 104857.6) / 10.0
                    + " MB.", "too_large", "", false);
        }
        String safeName = name.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!safeName.toLowerCase().endsWith(".gcode")) {
            safeName += ".gcode";
        }
        // Ausweichen nur, wenn der Verbindungsaufbau scheitert und
        // die Datei nachweislich nicht gesendet wurde (withFallback).
        final File uploadFile = file;
        final String uploadName = safeName;
        Response last = withFallback("upload", 0, new Attempt() {
            @Override public Response run(String base, int budgetMs) {
                return uploadOnce(base, uploadFile, uploadName);
            }
        });
        if (last.error != null) return wrap(last);
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("via", last.via);
        out.put("fallbackUsed", last.fallbackUsed);
        out.put("errorKind", "");
        try {
            JSONObject body = new JSONObject(last.body);
            out.put("fileId", body.optString("file_id", ""));
        } catch (Exception e) {
            out.put("fileId", "");
        }
        // /api/file_upload antwortet exakt {"file_id": "<32 Hex>"}.
        // uploaded_gcode_file der Aktion ist diese file_id,
        // nie der Dateiname (Dateiname = HA 400).
        out.put("uploadedGcodeFile", out.optString("fileId"));
        out.put("uploadedFileName", uploadName);
        if (out.optString("fileId").isEmpty()) {
            return error(0, "Home Assistant hat die Datei "
                    + "angenommen, aber keine Datei-ID "
                    + "zurückgegeben. Der Druck wurde nicht "
                    + "gestartet. Bitte „Über Cloud drucken“ "
                    + "nehmen oder es später erneut versuchen.",
                    "integration", last.via, last.fallbackUsed);
        }
        return out;
    }

    private Response uploadOnce(String base, File file, String safeName) {
        String token = store.tokenForRequest();
        if (token == null) return tokenMissing();
        HttpURLConnection conn = null;
        boolean sent = false;
        try {
            String boundary = "----Druckarchiv" + System.currentTimeMillis();
            conn = open(base + "/api/file_upload", token);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(120000);
            conn.setRequestProperty("Content-Type",
                    "multipart/form-data; boundary=" + boundary);
            byte[] head = ("--" + boundary + "\r\n"
                    + "Content-Disposition: form-data; name=\"file\"; "
                    + "filename=\"" + safeName + "\"\r\n"
                    + "Content-Type: application/octet-stream\r\n\r\n")
                    .getBytes(StandardCharsets.UTF_8);
            byte[] tail = ("\r\n--" + boundary + "--\r\n")
                    .getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(
                    head.length + file.length() + tail.length);
            // Erst nur verbinden: Scheitert das, wurde nachweislich
            // nichts gesendet und die andere Adresse darf ran.
            conn.connect();
            sent = true;
            try (OutputStream out = conn.getOutputStream();
                 InputStream in = new FileInputStream(file)) {
                out.write(head);
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                out.write(tail);
            }
            return readResponse(conn, "upload", token, false, true);
        } catch (Exception e) {
            return unreachable(e, sent);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /* ---------- Service-Aufruf (kein Retry nach dem Senden) ---------- */

    private JSONObject doCallService(JSONObject payload) throws Exception {
        final String domain = payload.optString("domain", "");
        final String service = payload.optString("service", "");
        if (!HaLogic.isServicePart(domain)
                || !HaLogic.isServicePart(service)) {
            return error(0, "Diese Aktion ist nicht gültig.",
                    "invalid", "", false);
        }
        JSONObject data = payload.optJSONObject("data");
        if (data == null) data = new JSONObject();
        // Nur "start" oder "control" – alles andere ist Steuerung.
        // (Nie "read": Das würde Wiederholen nach dem Senden erlauben.)
        final String kind = "start".equals(payload.optString("kind"))
                ? "start" : "control";
        final byte[] body = data.toString()
                .getBytes(StandardCharsets.UTF_8);
        // Ausweichen nur, wenn der Verbindungsaufbau scheitert und
        // der Befehl nachweislich nicht gesendet wurde. Ist er raus
        // und die Antwort bleibt aus: maybeSent, keine Wiederholung
        // (withFallback + HaLogic.fallbackAllowed).
        Response r = withFallback(kind, 0, new Attempt() {
            @Override public Response run(String base, int budgetMs) {
                return callOnce(base, domain, service, kind, body);
            }
        });
        return wrap(r);
    }

    private Response callOnce(String base, String domain, String service,
                              String kind, byte[] body) {
        String token = store.tokenForRequest();
        if (token == null) return tokenMissing();
        HttpURLConnection conn = null;
        boolean sent = false;
        try {
            conn = open(base + "/api/services/" + domain + "/" + service,
                    token);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(10000);
            // Upload+Start kann dauern (Integration lädt in die Cloud).
            conn.setReadTimeout(180000);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setFixedLengthStreamingMode(body.length);
            conn.connect();
            sent = true;
            try (OutputStream out = conn.getOutputStream()) {
                out.write(body);
            }
            return readResponse(conn, kind, token, false, true);
        } catch (Exception e) {
            return unreachable(e, sent);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /* ---------- Ausweich-Adresse (zuhause <-> fern) ---------- */

    private interface Attempt {
        Response run(String base, int budgetMs);
    }

    /**
     * Einen Aufruf über die Adressen versuchen: zuletzt erreichte
     * zuerst, dann die andere. Weiter geht es nur, wenn
     * HaLogic.fallbackAllowed es erlaubt (Netzwerkfehler ohne
     * Antwort; Aktionen nur bei nachweislich nicht gesendeter
     * Anfrage). Setzt via/fallbackUsed und den endgültigen
     * deutschen Fehlertext (mit Hinweis, ob die Fern-Adresse fehlt
     * oder schon geprüft wurde).
     */
    private Response withFallback(String actionKind, int totalBudgetMs,
                                  Attempt attempt) {
        long deadline = totalBudgetMs > 0
                ? System.currentTimeMillis() + totalBudgetMs : 0;
        java.util.List<String> bases = HaLogic.orderedBases(
                store.activeUrl(), store.localUrl(), store.remoteUrl());
        Response last = null;
        int attempts = 0;
        for (String base : bases) {
            int budgetMs = 0;
            if (deadline > 0) {
                long remaining = deadline - System.currentTimeMillis();
                if (remaining < 800 && attempts > 0) break;
                budgetMs = (int) Math.max(800, remaining);
            }
            attempts++;
            last = attempt.run(base, budgetMs);
            last.fallbackUsed = attempts > 1;
            if (last.error == null) {
                store.setActiveUrl(base);
                last.via = viaOf(base);
                last.errorKind = "";
                return last;
            }
            if (last.status != 0) {
                // Home Assistant hat geantwortet (auch 401/500):
                // Die andere Adresse ist derselbe Server.
                last.via = viaOf(base);
                return last;
            }
            boolean mayRetry = attempts < bases.size()
                    && HaLogic.fallbackAllowed(actionKind, last.status,
                            last.maybeSent, last.networkError);
            if (!mayRetry) break;
        }
        if (last == null) {
            last = new Response();
            last.status = 0;
            last.networkError = true;
            last.errorKind = "unreachable";
        }
        last.via = "";
        if (last.networkError) {
            if (!"timeout".equals(last.errorKind)) {
                last.errorKind = "unreachable";
            }
            String text = HaLogic.unreachableText(last.detail,
                    store.hasLocalAddress(), store.hasRemoteAddress(),
                    attempts > 1);
            if (last.maybeSent && !"read".equals(actionKind)) {
                text += "upload".equals(actionKind)
                        ? " Wichtig: Der Upload wurde nicht wiederholt"
                          + " – die Datei könnte schon angekommen sein."
                          + " Gestartet wurde dadurch nichts; bitte"
                          + " zuerst den Druckerstatus prüfen."
                        : " Wichtig: Der Befehl wurde nicht wiederholt"
                          + " – er könnte schon angekommen sein. Bitte"
                          + " zuerst den Druckerstatus prüfen statt"
                          + " erneut zu tippen.";
            }
            last.error = text;
        }
        return last;
    }

    private Response getWithFallback(final String path, final String kind)
            throws Exception {
        return getWithFallback(path, kind, false);
    }

    private Response getWithFallback(final String path, final String kind,
                                     final boolean binary)
            throws Exception {
        return getWithFallback(path, kind, binary, 0);
    }

    private Response getWithFallback(final String path, final String kind,
                                     final boolean binary,
                                     final int budgetOverrideMs)
            throws Exception {
        // Lesend: Ausweichen ist immer erlaubt (keine Wirkung),
        // aber nur innerhalb des Gesamt-Zeitbudgets.
        int budget = budgetOverrideMs > 0 ? budgetOverrideMs
                : binary ? HaLogic.HA_CAMERA_BUDGET_MS
                : HaLogic.HA_READ_BUDGET_MS;
        return withFallback("read", budget, new Attempt() {
            @Override public Response run(String base, int budgetMs) {
                return getOnce(base, path, kind, binary, budgetMs);
            }
        });
    }

    private Response getOnce(String base, String path, String kind,
                             boolean binary, int budgetMs) {
        String token = store.tokenForRequest();
        if (token == null) return tokenMissing();
        HttpURLConnection conn = null;
        boolean sent = false;
        try {
            conn = open(base + path, token);
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(HaLogic.connectTimeoutMs(budgetMs));
            conn.setReadTimeout(HaLogic.readTimeoutMs(budgetMs));
            conn.connect();
            sent = true;
            return readResponse(conn, kind, token, binary, false);
        } catch (Exception e) {
            return unreachable(e, sent);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private String viaOf(String base) {
        return HaLogic.viaOf(base, store.localUrl(), store.remoteUrl());
    }

    private HttpURLConnection open(String url, String token)
            throws Exception {
        HttpURLConnection conn =
                (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("Accept", "application/json, image/*");
        conn.setInstanceFollowRedirects(false);
        return conn;
    }

    /* ---------- Antworten ---------- */

    private static final class Response {
        int status;
        String body;
        byte[] bytes;
        String contentType;
        String error;
        /** Bereinigte HA-Fehlerantwort (ohne Token) für Diagnose. */
        String errorBody = "";
        String via = "";
        String errorKind = "";
        String detail;
        boolean fallbackUsed;
        /** Anfrage war schon raus, Antwort blieb aus (Aktionen). */
        boolean maybeSent;
        /** Netzwerkfehler ohne Antwort (Ausweichen ggf. erlaubt). */
        boolean networkError;
    }

    /** Antwort zu groß (Kamera/Status) – kein Netzwerkfehler. */
    private static final class ResponseTooLarge extends Exception { }

    private Response readResponse(HttpURLConnection conn, String kind,
                                  String token, boolean binary,
                                  boolean actionSent) {
        Response r = new Response();
        try {
            r.status = conn.getResponseCode();
            r.contentType = conn.getContentType();
            InputStream in = r.status >= 200 && r.status < 300
                    ? conn.getInputStream() : conn.getErrorStream();
            byte[] data = readCapped(in, binary ? 6 * 1024 * 1024
                    : 10 * 1024 * 1024);
            if (r.status >= 200 && r.status < 300) {
                if (binary) {
                    r.bytes = data;
                } else {
                    r.body = new String(data, StandardCharsets.UTF_8);
                }
            } else {
                // Deutscher Text plus bereinigte HA-Antwort für
                // Einstellungen → Diagnose (kopierbar, ohne
                // Token/Secrets, gekappt). Ohne den Body ist ein
                // 400 nicht zu reparieren. Kamera-Binärdaten nie.
                r.error = HaLogic.scrub(
                        HaLogic.httpErrorText(r.status, kind), token);
                r.errorKind = HaLogic.errorKindFor(r.status, kind);
                if (!binary && data != null && data.length > 0) {
                    r.errorBody = HaLogic.sanitizeErrorBody(
                            new String(data, StandardCharsets.UTF_8),
                            token);
                }
            }
        } catch (ResponseTooLarge e) {
            r.errorKind = "too_large";
            r.error = "camera".equals(kind)
                    ? "Das Kamerabild ist unerwartet groß und wurde "
                      + "nicht geladen. Bitte eine andere Kamera-"
                      + "Entität wählen oder es später erneut versuchen."
                    : "Die Antwort von Home Assistant ist unerwartet "
                      + "groß und wurde nicht geladen.";
        } catch (Exception e) {
            // Verbindung stand schon; bei Aktionen könnte die Anfrage
            // angekommen sein -> maybeSent, keine Wiederholung.
            r.status = 0;
            r.networkError = true;
            r.maybeSent = actionSent;
            r.detail = detailOf(e);
            r.errorKind = "Zeitüberschreitung".equals(r.detail)
                    ? "timeout" : "unreachable";
            r.error = HaLogic.unreachableText(r.detail);
        }
        return r;
    }

    private static byte[] readCapped(InputStream in, int cap)
            throws Exception {
        if (in == null) return new byte[0];
        try (InputStream stream = in;
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = stream.read(buf)) > 0) {
                if (out.size() + n > cap) {
                    throw new ResponseTooLarge();
                }
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }

    /** Kurzer deutscher Grund zu einem Netzwerkfehler, ohne Inhalte. */
    private static String detailOf(Exception e) {
        String name = e.getClass().getSimpleName();
        if ("SocketTimeoutException".equals(name)) {
            return "Zeitüberschreitung";
        }
        if ("ConnectException".equals(name)) {
            return "Verbindung abgelehnt";
        }
        if ("UnknownHostException".equals(name)) {
            return "Adresse nicht gefunden";
        }
        if ("SSLException".equals(name)
                || "SSLHandshakeException".equals(name)) {
            return "HTTPS-Zertifikat nicht in Ordnung";
        }
        if ("NoRouteToHostException".equals(name)
                || "SocketException".equals(name)) {
            return "Netzwerk nicht erreichbar";
        }
        return null;
    }

    /**
     * Netzwerkfehler. sent == false heißt: Verbindungsaufbau
     * gescheitert, nachweislich nichts gesendet (Ausweichen ok).
     * sent == true: Anfrage war schon raus (maybeSent).
     */
    private Response unreachable(Exception e, boolean sent) {
        Response r = new Response();
        r.status = 0;
        r.networkError = true;
        r.maybeSent = sent;
        r.detail = detailOf(e);
        r.errorKind = "Zeitüberschreitung".equals(r.detail)
                ? "timeout" : "unreachable";
        r.error = HaLogic.unreachableText(r.detail);
        return r;
    }

    private Response tokenMissing() {
        Response r = new Response();
        r.status = 0;
        r.errorKind = "auth";
        r.error = "Der gespeicherte Token konnte nicht gelesen werden. "
                + "Bitte die Verbindung trennen und neu einrichten.";
        return r;
    }

    private JSONObject wrap(Response r) throws Exception {
        if (r == null) {
            return error(0, HaLogic.unreachableText(null,
                    store.hasLocalAddress(), store.hasRemoteAddress(),
                    false), "unreachable", "", false);
        }
        if (r.error != null) {
            JSONObject out = error(r.status, r.error, r.errorKind,
                    r.via, r.fallbackUsed);
            if (r.errorBody != null && !r.errorBody.isEmpty()) {
                out.put("errorBody", r.errorBody);
                out.put("httpStatus", r.status);
            }
            if (r.maybeSent) out.put("maybeSent", true);
            return out;
        }
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("status", r.status);
        out.put("reachable", true);
        out.put("tokenOk", true);
        out.put("via", r.via);
        out.put("fallbackUsed", r.fallbackUsed);
        out.put("errorKind", "");
        if (r.body != null && !r.body.isEmpty()) {
            String trimmed = r.body.trim();
            if (trimmed.startsWith("[")) {
                out.put("body", new JSONArray(trimmed));
            } else if (trimmed.startsWith("{")) {
                out.put("body", new JSONObject(trimmed));
            } else {
                out.put("body", trimmed);
            }
        }
        return out;
    }

    static JSONObject error(int status, String message, String errorKind,
                            String via, boolean fallbackUsed) {
        try {
            JSONObject out = new JSONObject()
                    .put("ok", false)
                    .put("status", status)
                    .put("reachable", status != 0)
                    .put("error", message)
                    .put("errorKind", errorKind == null ? "" : errorKind)
                    .put("via", via == null ? "" : via)
                    .put("fallbackUsed", fallbackUsed);
            // Token nur bewerten, wenn HA geantwortet hat.
            if (status != 0) {
                out.put("tokenOk", status != 401 && status != 403);
            }
            return out;
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /* ---------- Benachrichtigungen ---------- */

    static final String CHANNEL_ID = "druck_status";

    static boolean notificationsAllowed(Context context) {
        if (Build.VERSION.SDK_INT >= 33) {
            return context.checkSelfPermission(
                    "android.permission.POST_NOTIFICATIONS")
                    == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    /** Meldung anzeigen; ohne Berechtigung passiert nichts (kein Crash). */
    static void showNotification(Context context, String title,
                                 String text, int id) {
        try {
            if (!notificationsAllowed(context)) return;
            NotificationManager nm = (NotificationManager)
                    context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID, "Druck-Status",
                        NotificationManager.IMPORTANCE_DEFAULT);
                channel.setDescription("Fertig, pausiert oder Fehler "
                        + "beim Drucken");
                nm.createNotificationChannel(channel);
            }
            Intent intent = new Intent(context, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pending = PendingIntent.getActivity(
                    context, 0, intent, flags);
            Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(context, CHANNEL_ID)
                    : new Notification.Builder(context);
            Notification notification = builder
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setStyle(new Notification.BigTextStyle()
                            .bigText(text))
                    .setContentIntent(pending)
                    .setAutoCancel(true)
                    .build();
            nm.notify(id, notification);
        } catch (Exception ignored) { }
    }
}
