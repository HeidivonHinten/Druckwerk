package de.oskar.druckarchiv;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Drucker lokal per LAN: Status lesen, G-Code hochladen, Druck
 * starten/pausieren/fortsetzen/abbrechen (Etappe 4).
 *
 * Ablauf nach dem Community-Protokoll (Nino6689/anycubic-lan MIT,
 * dimartin/anycubic-kobra-s1-cli AGPL, chrisfore/anycubic_ha_local
 * AGPL; eigene Implementierung, nur Protokoll-Fakten):
 * 1. GET http://<ip>:18910/info – ctrlType "lan"/"cloud", Token,
 *    ctrlInfoUrl, fileUploadurl.
 * 2. Signierter POST an die ctrlInfoUrl, Antwort AES-verschlüsselt
 *    mit den MQTT-Zugangsdaten des Druckers selbst.
 * 3. MQTT über TLS (selbstsigniertes Drucker-Zertifikat, daher ohne
 *    Prüfung – Verbindung bleibt verschlüsselt im Heimnetz).
 * 4. Upload: POST fileUploadurl (Multipart filename + gcode,
 *    X-File-Length), Antwort nennt den gespeicherten Dateinamen.
 * 5. Start/Pause/Fortsetzen/Abbruch: MQTT print-Kommandos.
 *
 * Sicherheit: Hochladen und Starten sind getrennte Schritte; der
 * Start kommt nur nach ausdrücklicher Bestätigung in der Oberfläche
 * und nur bei positiv geprüftem Bereit-Zustand (keine Antwort heißt
 * nicht bereit). Kein automatischer Start, kein automatischer
 * Wiederholungsversuch. Zugangsdaten/Token nur im Speicher, nie
 * gespeichert oder geloggt. Broker-/Upload-Host wird auf die
 * eingegebene IP gezwungen.
 *
 * Achtung für Nutzer: LAN-Modus entfernt den Drucker aus dem
 * Anycubic-Konto und aus Home Assistant; Cloud ist der Standardweg,
 * LAN die Alternative zuhause.
 */
public class LanClient {
    private final MainActivity activity;
    private final ExecutorService executor =
            Executors.newSingleThreadExecutor();
    private final Set<String> running = new HashSet<String>();
    private final SecureRandom random = new SecureRandom();
    private volatile boolean uploadCancelled = false;
    private volatile HttpURLConnection uploadConnection = null;

    public LanClient(MainActivity activity) {
        this.activity = activity;
    }

    public void refresh(final String printerKey, final String ipRaw) {
        synchronized (running) {
            if (running.contains(printerKey)) return;
            running.add(printerKey);
        }
        executor.execute(new RefreshTask(this, printerKey,
                ipRaw == null ? "" : ipRaw.trim()));
    }

    /** G-Code hochladen. Startet NICHT automatisch. */
    public void upload(final String printerKey, final String ipRaw,
                       final String gcodePath, final String gcodeName) {
        uploadCancelled = false;
        executor.execute(new UploadTask(this, printerKey,
                ipRaw == null ? "" : ipRaw.trim(), gcodePath, gcodeName));
    }

    public void cancelUpload() {
        uploadCancelled = true;
        HttpURLConnection conn = uploadConnection;
        if (conn != null) conn.disconnect();
    }

    /** Druck starten, nur nach Sicherheitsbestätigung in der UI. */
    public void startPrint(final String printerKey, final String ipRaw,
                           final String fileName, final String aceSlot,
                           final String material) {
        executor.execute(new CommandTask(this, printerKey,
                ipRaw == null ? "" : ipRaw.trim(), "start",
                fileName, aceSlot, material));
    }

    /** pause/resume/stop, je nach Bestätigung in der UI. */
    public void control(final String printerKey, final String ipRaw,
                        final String action) {
        executor.execute(new CommandTask(this, printerKey,
                ipRaw == null ? "" : ipRaw.trim(), action,
                null, null, null));
    }

    private static class RefreshTask implements Runnable {
        private final LanClient client;
        private final String printerKey;
        private final String ip;
        RefreshTask(LanClient client, String printerKey, String ip) {
            this.client = client;
            this.printerKey = printerKey;
            this.ip = ip;
        }
        @Override public void run() {
            String result;
            try {
                result = client.fetchStatus(ip);
            } catch (LanException e) {
                result = errorJson(e.getMessage());
            } catch (Exception e) {
                result = errorJson("Unerwarteter Fehler bei der "
                        + "LAN-Verbindung. Bitte noch einmal versuchen.");
            } finally {
                synchronized (client.running) {
                    client.running.remove(printerKey);
                }
            }
            client.activity.lanDone(printerKey, result);
        }
    }

    private static class UploadTask implements Runnable {
        private final LanClient client;
        private final String printerKey;
        private final String ip;
        private final String gcodePath;
        private final String gcodeName;
        UploadTask(LanClient client, String printerKey, String ip,
                   String gcodePath, String gcodeName) {
            this.client = client;
            this.printerKey = printerKey;
            this.ip = ip;
            this.gcodePath = gcodePath;
            this.gcodeName = gcodeName;
        }
        @Override public void run() {
            String result;
            try {
                String stored = client.doUpload(ip, gcodePath, gcodeName);
                JSONObject root = new JSONObject();
                root.put("fileName", stored);
                result = root.toString();
            } catch (LanException e) {
                result = errorJson(e.getMessage());
            } catch (Exception e) {
                result = errorJson(client.uploadCancelled
                        ? "Upload abgebrochen. Es wurde nichts "
                                + "gestartet."
                        : "Upload hat nicht geklappt. Prüfe, ob der "
                                + "Drucker an ist, im selben WLAN hängt "
                                + "und der LAN-Modus eingeschaltet ist.");
            }
            client.activity.lanUploadDone(result);
        }
    }

    private static class CommandTask implements Runnable {
        private final LanClient client;
        private final String printerKey;
        private final String ip;
        private final String action;
        private final String fileName;
        private final String aceSlot;
        private final String material;
        CommandTask(LanClient client, String printerKey, String ip,
                    String action, String fileName, String aceSlot,
                    String material) {
            this.client = client;
            this.printerKey = printerKey;
            this.ip = ip;
            this.action = action;
            this.fileName = fileName;
            this.aceSlot = aceSlot;
            this.material = material;
        }
        @Override public void run() {
            String result;
            try {
                String message = client.doCommand(ip, action, fileName,
                        aceSlot, material);
                JSONObject root = new JSONObject();
                root.put("message", message);
                result = root.toString();
            } catch (LanException e) {
                result = errorJson(e.getMessage());
            } catch (Exception e) {
                result = errorJson("Kommando konnte nicht gesendet "
                        + "werden. Prüfe Drucker, WLAN und LAN-Modus "
                        + "und schau im Drucker-Tab nach dem Status.");
            }
            client.activity.lanCommandDone(printerKey, result);
        }
    }

    private static class LanException extends Exception {
        LanException(String message) { super(message); }
    }

    private static String errorJson(String message) {
        try {
            JSONObject root = new JSONObject();
            root.put("error", message);
            return root.toString();
        } catch (Exception e) {
            return "{\"error\":\"Fehler bei der LAN-Verbindung.\"}";
        }
    }

    /** Handshake-Ergebnis, nur im Speicher. */
    private static class Session {
        String ip;
        String modelId;
        String deviceId;
        String uploadUrl;
        MqttClient.Options mqttOptions;
        String queryTopic() {
            return "anycubic/anycubicCloud/v1/web/printer/" + modelId
                    + "/" + deviceId + "/";
        }
        String reportTopic() {
            return "anycubic/anycubicCloud/v1/printer/+/" + modelId
                    + "/" + deviceId + "/#";
        }
    }

    private Session openSession(String ip) throws Exception {
        if (!ip.matches("[A-Za-z0-9][A-Za-z0-9.\\-]*")) {
            throw new LanException("Bitte die IP-Adresse des Druckers "
                    + "eintragen, zum Beispiel 192.168.1.50. Die IP "
                    + "findest du im Router oder am Drucker unter "
                    + "Netzwerk.");
        }

        // 1. Discovery
        JSONObject info = httpJson("GET",
                "http://" + ip + ":18910/info");
        String ctrlType = info.optString("ctrlType", "");
        if ("cloud".equals(ctrlType)) {
            throw new LanException("Der Drucker ist erreichbar, aber "
                    + "der LAN-Modus ist aus (er ist in der Cloud). "
                    + "Am Drucker unter Einstellungen → Netzwerk → "
                    + "LAN-Modus einschalten. Achtung: Das entfernt "
                    + "den Drucker aus deinem Anycubic-Konto und aus "
                    + "Home Assistant. Für den Cloud-Weg stattdessen "
                    + "„Über Cloud drucken“ nehmen.");
        }
        String token = info.optString("token", "");
        String ctrlInfoUrl = info.optString("ctrlInfoUrl", "");
        String modelId = info.optString("modelId", "");
        if (token.length() != 32 || ctrlInfoUrl.length() == 0
                || modelId.length() == 0) {
            throw new LanException("Der Drucker antwortet, aber ohne "
                    + "LAN-Handshake. Dieses Modell oder diese Firmware "
                    + "wird für die LAN-Verbindung nicht unterstützt.");
        }

        Session session = new Session();
        session.ip = ip;
        session.modelId = modelId;
        // Upload-URL frisch aus der Discovery, Host auf IP gezwungen.
        // Sie enthält ein Token: nie anzeigen, nie loggen.
        String uploadUrl = info.optString("fileUploadurl", "");
        if (uploadUrl.length() > 0) {
            session.uploadUrl = forceHostKeepQuery(uploadUrl, ip);
        }

        // 2. Signierter Control-Request -> verschlüsselte Zugangsdaten
        long ts = System.currentTimeMillis();
        String nonce = randomString(
                "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", 6);
        String did = randomString(
                "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", 32);
        String ctrlUrl = forceHost(ctrlInfoUrl, ip)
                + "?ts=" + ts + "&nonce=" + nonce
                + "&sign=" + LanProtocol.sign(token, ts, nonce)
                + "&did=" + did;
        JSONObject ctrl = httpJson("POST", ctrlUrl);
        if (ctrl.optInt("code", 0) != 200) {
            throw new LanException("Der Drucker hat den LAN-Handshake "
                    + "abgelehnt. Ist der LAN-Modus eingeschaltet? "
                    + "Sonst Drucker neu starten und noch einmal "
                    + "versuchen.");
        }
        JSONObject data = ctrl.optJSONObject("data");
        String cipher = data == null ? "" : data.optString("info", "");
        String ivSource = data == null ? "" : data.optString("token", "");
        if (cipher.length() == 0 || ivSource.length() == 0) {
            throw new LanException("Unerwartete Antwort vom Drucker "
                    + "beim LAN-Handshake.");
        }
        JSONObject creds;
        try {
            creds = new JSONObject(LanProtocol.decryptCredentials(
                    token, ivSource, cipher));
        } catch (Exception e) {
            throw new LanException("Die Zugangsdaten vom Drucker "
                    + "konnten nicht entschlüsselt werden. Bitte noch "
                    + "einmal versuchen.");
        }
        String broker = creds.optString("broker", "");
        String username = creds.optString("username", "");
        String password = creds.optString("password", "");
        String deviceId = creds.optString("deviceId", "");
        if (broker.length() == 0 || deviceId.length() == 0) {
            throw new LanException("Unerwartete Antwort vom Drucker "
                    + "beim LAN-Handshake.");
        }
        session.deviceId = deviceId;
        String modeId = creds.optString("modeId", "");
        if (modeId.length() > 0) session.modelId = modeId;
        boolean tls = broker.startsWith("mqtts://");
        int brokerPort = 9883;
        String brokerRest = broker.replaceFirst("^mqtts?://", "");
        int colon = brokerRest.lastIndexOf(':');
        if (colon > 0) {
            try {
                brokerPort = Integer.parseInt(
                        brokerRest.substring(colon + 1).split("/")[0]);
            } catch (NumberFormatException ignored) { }
        }

        MqttClient.Options opt = new MqttClient.Options();
        opt.host = ip; // nie dem Drucker eine andere Adresse glauben
        opt.port = brokerPort;
        opt.tls = tls;
        opt.trustAllCerts = tls; // selbstsigniert, nur im Heimnetz
        opt.clientId = "druckarchiv-" + randomString(
                "0123456789abcdef", 12);
        opt.username = username.length() == 0 ? null : username;
        opt.password = password.length() == 0 ? null : password;
        opt.connectTimeoutMs = 8000;
        opt.keepAliveSec = 30;
        session.mqttOptions = opt;
        return session;
    }

    private MqttClient connectMqtt(Session session, Collector collector)
            throws Exception {
        MqttClient mqtt = new MqttClient(session.mqttOptions, collector);
        try {
            mqtt.connect();
        } catch (Exception e) {
            String msg = e.getMessage() == null ? "" : e.getMessage();
            if (msg.contains("Code 4") || msg.contains("Code 5")) {
                throw new LanException("Der Drucker hat die Anmeldung "
                        + "abgelehnt. Vermutlich hält ein anderes "
                        + "Programm die LAN-Verbindung (zum Beispiel "
                        + "Anycubic Slicer Next oder Home Assistant) – "
                        + "dort die Geräteseite schließen und noch "
                        + "einmal versuchen.");
            }
            throw new LanException("Verbindung zum Drucker-Broker "
                    + "fehlgeschlagen. Ist der LAN-Modus eingeschaltet "
                    + "und die IP richtig?");
        }
        mqtt.subscribe(session.reportTopic());
        return mqtt;
    }

    private void publishQuery(MqttClient mqtt, String topic,
                              String type, String action) throws Exception {
        JSONObject msg = new JSONObject();
        msg.put("type", type);
        msg.put("action", action);
        msg.put("timestamp", System.currentTimeMillis());
        msg.put("msgid", java.util.UUID.randomUUID().toString());
        msg.put("data", new JSONObject());
        mqtt.publish(topic, msg.toString().getBytes(StandardCharsets.UTF_8));
    }

    private void publishPrint(MqttClient mqtt, Session session,
                              String action, JSONObject data)
            throws Exception {
        JSONObject msg = new JSONObject();
        msg.put("type", "print");
        msg.put("action", action);
        msg.put("timestamp", System.currentTimeMillis());
        msg.put("msgid", java.util.UUID.randomUUID().toString());
        msg.put("data", data);
        mqtt.publish(session.queryTopic() + "print",
                msg.toString().getBytes(StandardCharsets.UTF_8));
    }

    /** Status-Anfragen senden und Antworten sammeln. */
    private void queryStatus(MqttClient mqtt, Session session,
                             Collector collector, long waitMs)
            throws Exception {
        String queryTopic = session.queryTopic();
        publishQuery(mqtt, queryTopic + "info", "info", "query");
        publishQuery(mqtt, queryTopic + "tempature",
                "tempature", "query");
        publishQuery(mqtt, queryTopic + "multiColorBox",
                "multiColorBox", "getInfo");
        publishQuery(mqtt, queryTopic + "peripherie",
                "peripherie", "query");

        long deadline = System.currentTimeMillis() + waitMs;
        long infoAt = 0;
        while (System.currentTimeMillis() < deadline) {
            synchronized (collector.collected) {
                boolean hasInfo = collector.collected.has("info");
                boolean hasTemp = collector.collected.has("tempature");
                boolean hasAce = collector.collected.has("multiColorBox");
                if (hasInfo && infoAt == 0) {
                    infoAt = System.currentTimeMillis();
                }
                if (hasInfo && hasTemp && hasAce) break;
                if (hasInfo && hasTemp && infoAt > 0
                        && System.currentTimeMillis() - infoAt > 2500) {
                    break;
                }
            }
            Thread.sleep(150);
        }
    }

    private String fetchStatus(String ip) throws Exception {
        Session session = openSession(ip);
        Collector collector = new Collector();
        MqttClient mqtt = connectMqtt(session, collector);
        try {
            queryStatus(mqtt, session, collector, 9000);
        } finally {
            mqtt.close();
        }
        JSONObject infoReport;
        synchronized (collector.collected) {
            infoReport = collector.collected.optJSONObject("info");
        }
        if (infoReport == null) {
            throw new LanException("Der Drucker hat keine Statusdaten "
                    + "gesendet. Bitte noch einmal versuchen; wenn es "
                    + "bleibt, Drucker neu starten.");
        }
        JSONObject status = buildStatus(collector.collected);
        JSONObject root = new JSONObject();
        root.put("status", status);
        return root.toString();
    }

    /**
     * Bereit-Prüfung vor Upload/Start: Nur ein positiv gemeldeter
     * freier Drucker ohne Job zählt. Keine Antwort = nicht bereit.
     * Liefert den gesammelten Status (für ACE-Farbe/Material).
     */
    private JSONObject requireReady(Session session) throws Exception {
        Collector collector = new Collector();
        MqttClient mqtt = connectMqtt(session, collector);
        try {
            queryStatus(mqtt, session, collector, 9000);
        } finally {
            mqtt.close();
        }
        JSONObject info;
        synchronized (collector.collected) {
            info = collector.collected.optJSONObject("info");
        }
        if (info == null) {
            throw new LanException("Der Drucker hat seinen Status "
                    + "nicht gemeldet, deshalb wurde nichts gesendet "
                    + "und nichts gestartet. Bitte im Drucker-Tab "
                    + "aktualisieren und noch einmal versuchen.");
        }
        JSONObject status = buildStatus(collector.collected);
        String state = status.optString("state", "idle");
        String rawState = info.optString("state", "");
        boolean hasProject = info.optJSONObject("project") != null;
        if (!LanCommands.isReadyState(state)
                || ("busy".equals(rawState) && hasProject)) {
            throw new LanException(LanCommands.busyMessage(
                    status.optString("stateLabel", ""),
                    status.optString("fileName", "")));
        }
        return status;
    }

    private String doUpload(String ip, String gcodePath,
                            String gcodeName) throws Exception {
        File file = new File(gcodePath == null ? "" : gcodePath)
                .getCanonicalFile();
        File root = new File(activity.getFilesDir(), "gcode")
                .getCanonicalFile();
        if (!file.getPath().startsWith(root.getPath() + File.separator)
                || !file.isFile()) {
            throw new LanException("Die geslicete Datei wurde nicht "
                    + "gefunden. Bitte noch einmal slicen.");
        }
        long size = file.length();
        if (size <= 0) {
            throw new LanException("Die geslicete Datei ist leer. "
                    + "Bitte noch einmal slicen.");
        }
        if (size > LanCommands.MAX_GCODE_BYTES) {
            throw new LanException("Die Datei ist zu groß für den "
                    + "LAN-Upload (über 200 MB). Nimm den Cloud-Weg "
                    + "oder teile das Modell auf.");
        }
        String safeName = LanCommands.sanitizeFileName(gcodeName);

        activity.lanUploadProgress(1, "Prüfe Drucker …");
        Session session = openSession(ip);
        if (session.uploadUrl == null) {
            throw new LanException("Der Drucker bietet keinen "
                    + "LAN-Upload an (keine Upload-Adresse in der "
                    + "Antwort). Firmware aktuell? Sonst den "
                    + "Cloud-Weg nehmen.");
        }
        requireReady(session);
        if (uploadCancelled) {
            throw new LanException("Upload abgebrochen. Es wurde "
                    + "nichts gestartet.");
        }

        String boundary = "----Druckarchiv"
                + randomString("0123456789abcdef", 16);
        byte[] head = ("--" + boundary + "\r\n"
                + "Content-Disposition: form-data; name=\"filename\""
                + "\r\n\r\n" + safeName + "\r\n"
                + "--" + boundary + "\r\n"
                + "Content-Disposition: form-data; name=\"gcode\"; "
                + "filename=\"" + safeName + "\"\r\n"
                + "Content-Type: application/octet-stream\r\n\r\n")
                .getBytes(StandardCharsets.UTF_8);
        byte[] tail = ("\r\n--" + boundary + "--\r\n")
                .getBytes(StandardCharsets.UTF_8);

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(session.uploadUrl)
                    .openConnection();
            uploadConnection = conn;
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            // Drucker schreibt/prüft die Datei vor der Antwort.
            conn.setReadTimeout(180000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type",
                    "multipart/form-data; boundary=" + boundary);
            conn.setRequestProperty("X-File-Length",
                    Long.toString(size));
            conn.setFixedLengthStreamingMode(
                    head.length + size + tail.length);
            OutputStream out = conn.getOutputStream();
            out.write(head);
            long sent = 0;
            int lastPercent = -1;
            byte[] buf = new byte[65536];
            try (FileInputStream in = new FileInputStream(file)) {
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (uploadCancelled) {
                        conn.disconnect();
                        throw new LanException("Upload abgebrochen. "
                                + "Es wurde nichts gestartet.");
                    }
                    out.write(buf, 0, n);
                    sent += n;
                    int percent = (int) Math.min(99,
                            sent * 100 / Math.max(1, size));
                    if (percent != lastPercent) {
                        lastPercent = percent;
                        activity.lanUploadProgress(percent,
                                "Lade hoch …");
                    }
                }
            }
            out.write(tail);
            out.flush();
            out.close();
            activity.lanUploadProgress(99,
                    "Drucker speichert die Datei …");
            int code = conn.getResponseCode();
            InputStream stream = code >= 200 && code < 300
                    ? conn.getInputStream() : conn.getErrorStream();
            String body = readAll(stream);
            if (code < 200 || code >= 300) {
                throw new LanException("Upload abgelehnt (HTTP "
                        + code + "). Ist genug Speicher auf dem "
                        + "Drucker frei? Sonst den Cloud-Weg nehmen.");
            }
            String stored = safeName;
            try {
                JSONObject answer = new JSONObject(body);
                int answerCode = answer.optInt("code", 200);
                if (answerCode != 200 && answerCode != 0) {
                    throw new LanException(uploadErrorMessage(answerCode));
                }
                JSONObject answerData = answer.optJSONObject("data");
                if (answerData != null) {
                    String gcode = answerData.optString("gcode", "");
                    if (gcode.length() > 0) {
                        stored = LanCommands.sanitizeFileName(gcode);
                    }
                }
            } catch (LanException e) {
                throw e;
            } catch (Exception ignored) {
                // Keine lesbare Antwort, aber HTTP 200: Dateiname
                // wie gesendet annehmen.
            }
            activity.lanUploadProgress(100, "Fertig");
            return stored;
        } catch (LanException e) {
            throw e;
        } catch (java.net.SocketTimeoutException e) {
            throw new LanException(uploadCancelled
                    ? "Upload abgebrochen. Es wurde nichts gestartet."
                    : "Zeitüberschreitung beim Upload. Die Verbindung "
                            + "ist abgerissen; die Datei auf dem "
                            + "Drucker kann unvollständig sein. Bitte "
                            + "nicht starten, sondern erneut hochladen.");
        } catch (Exception e) {
            throw new LanException(uploadCancelled
                    ? "Upload abgebrochen. Es wurde nichts gestartet."
                    : "Verbindung während des Uploads abgerissen. "
                            + "Die Datei auf dem Drucker kann "
                            + "unvollständig sein. Bitte nicht starten, "
                            + "sondern erneut hochladen.");
        } finally {
            uploadConnection = null;
            if (conn != null) conn.disconnect();
        }
    }

    private String uploadErrorMessage(int code) {
        if (code == 19010) {
            return "Auf dem Drucker ist nicht genug Speicher frei "
                    + "(Code 19010). Alte Dateien am Drucker löschen "
                    + "oder den Cloud-Weg nehmen.";
        }
        if (code == 19007) {
            return "Der Drucker hat Dateiname oder Dateityp "
                    + "abgelehnt (Code 19007).";
        }
        return "Der Drucker hat den Upload abgelehnt (Code " + code
                + "). Es wurde nichts gestartet.";
    }

    private String doCommand(String ip, String action, String fileName,
                             String aceSlot, String material)
            throws Exception {
        Session session = openSession(ip);
        if ("start".equals(action)) {
            JSONObject status = requireReady(session);
            String color = aceColorFor(status, aceSlot);
            String slotMaterial = aceMaterialFor(status, aceSlot);
            String useMaterial = slotMaterial.length() > 0
                    ? slotMaterial : material;
            Collector collector = new Collector();
            MqttClient mqtt = connectMqtt(session, collector);
            try {
                JSONObject data = new JSONObject(
                        LanCommands.startDataJson(
                                LanCommands.sanitizeFileName(fileName),
                                aceSlot, useMaterial, color));
                publishPrint(mqtt, session, "start", data);
                return awaitStart(collector);
            } finally {
                mqtt.close();
            }
        }
        if (!"pause".equals(action) && !"resume".equals(action)
                && !"stop".equals(action)) {
            throw new LanException("Unbekanntes Kommando.");
        }
        Collector collector = new Collector();
        MqttClient mqtt = connectMqtt(session, collector);
        try {
            JSONObject data = new JSONObject();
            data.put("taskid", "-1");
            publishPrint(mqtt, session, action, data);
            return awaitControl(collector, action);
        } finally {
            mqtt.close();
        }
    }

    private String aceColorFor(JSONObject status, String aceSlot) {
        JSONArray slots = status.optJSONArray("aceSlots");
        int wanted = LanCommands.amsIndex(aceSlot) + 1;
        if (slots != null && wanted >= 1) {
            for (int i = 0; i < slots.length(); i++) {
                JSONObject slot = slots.optJSONObject(i);
                if (slot != null && slot.optInt("slot", 0) == wanted) {
                    return slot.optString("color", "");
                }
            }
        }
        return "";
    }

    private String aceMaterialFor(JSONObject status, String aceSlot) {
        JSONArray slots = status.optJSONArray("aceSlots");
        int wanted = LanCommands.amsIndex(aceSlot) + 1;
        if (slots != null && wanted >= 1) {
            for (int i = 0; i < slots.length(); i++) {
                JSONObject slot = slots.optJSONObject(i);
                if (slot != null && slot.optInt("slot", 0) == wanted) {
                    return slot.optString("material", "");
                }
            }
        }
        return "";
    }

    /** Auf Start-Rückmeldung warten; nie automatisch wiederholen. */
    private String awaitStart(Collector collector) throws Exception {
        long deadline = System.currentTimeMillis() + 12000;
        while (System.currentTimeMillis() < deadline) {
            JSONObject report = collector.nextPrintReport();
            if (report != null) {
                int code = report.optInt("code", 0);
                JSONObject data = report.optJSONObject("data");
                String state = data == null ? ""
                        : data.optString("state", "");
                if ("failed".equals(state) || code > 200) {
                    throw new LanException(
                            LanCommands.startErrorMessage(
                                    code > 0 ? code : 10115));
                }
                if ("preheating".equals(state)
                        || "printing".equals(state)
                        || "downloading".equals(state)
                        || "checking".equals(state)
                        || "auto_leveling".equals(state)) {
                    return "Druck gestartet – der Drucker heizt vor. "
                            + "Beobachte die erste Schicht. Im "
                            + "Drucker-Tab siehst du Fortschritt und "
                            + "kannst pausieren oder abbrechen.";
                }
                if ("stoped".equals(state) || "stopped".equals(state)) {
                    throw new LanException(
                            LanCommands.startErrorMessage(
                                    code > 0 && code != 200 ? code : 10111));
                }
            }
            Thread.sleep(200);
        }
        return "Start wurde gesendet, aber der Drucker hat noch "
                + "keine Bestätigung geschickt. Schau im Drucker-Tab "
                + "oder am Drucker nach, ob er heizt – nicht "
                + "noch einmal starten.";
    }

    private String awaitControl(Collector collector, String action)
            throws Exception {
        String wanted = "pause".equals(action) ? "paused"
                : "resume".equals(action) ? "resumed" : "stoped";
        long deadline = System.currentTimeMillis() + 10000;
        while (System.currentTimeMillis() < deadline) {
            JSONObject report = collector.nextPrintReport();
            if (report != null) {
                JSONObject data = report.optJSONObject("data");
                String state = data == null ? ""
                        : data.optString("state", "");
                if (wanted.equals(state)
                        || ("stop".equals(action)
                                && "stopped".equals(state))
                        || ("resume".equals(action)
                                && "printing".equals(state))) {
                    if ("pause".equals(action)) {
                        return "Druck pausiert.";
                    }
                    if ("resume".equals(action)) {
                        return "Druck läuft weiter.";
                    }
                    return "Druck abgebrochen.";
                }
                if ("failed".equals(state)) {
                    throw new LanException("Der Drucker hat das "
                            + "Kommando abgelehnt. Schau im "
                            + "Drucker-Tab nach dem aktuellen Status.");
                }
            }
            Thread.sleep(200);
        }
        if ("pause".equals(action)) {
            return "Pause wurde gesendet, aber noch nicht "
                    + "bestätigt. Schau im Drucker-Tab nach.";
        }
        if ("resume".equals(action)) {
            return "Fortsetzen wurde gesendet, aber noch nicht "
                    + "bestätigt. Schau im Drucker-Tab nach.";
        }
        return "Abbrechen wurde gesendet, aber noch nicht "
                + "bestätigt. Schau im Drucker-Tab nach.";
    }

    private static class Collector implements MqttClient.Listener {
        final JSONObject collected = new JSONObject();
        private final List<JSONObject> printReports =
                new ArrayList<JSONObject>();
        private int printIndex = 0;

        @Override public void onMessage(String topic, byte[] payload) {
            try {
                JSONObject msg = new JSONObject(
                        new String(payload, StandardCharsets.UTF_8));
                String type = msg.optString("type", "");
                if ("print".equals(type)) {
                    synchronized (printReports) {
                        printReports.add(msg);
                    }
                }
                if (type.length() == 0) return;
                JSONObject data = msg.optJSONObject("data");
                if (data == null) return;
                synchronized (collected) {
                    collected.put(type, data);
                }
            } catch (Exception ignored) {
                // Ein kaputter Bericht darf die anderen nicht verwerfen.
            }
        }

        JSONObject nextPrintReport() {
            synchronized (printReports) {
                if (printIndex < printReports.size()) {
                    return printReports.get(printIndex++);
                }
                return null;
            }
        }
    }

    private String readAll(InputStream stream) {
        if (stream == null) return "";
        try {
            StringBuilder sb = new StringBuilder();
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(stream, StandardCharsets.UTF_8));
            String line;
            while ((line = reader.readLine()) != null) sb.append(line);
            reader.close();
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Einheitliches Status-Objekt für die Drucker-Ansicht. */
    private JSONObject buildStatus(JSONObject collected) throws Exception {
        JSONObject info;
        JSONObject tempReport;
        JSONObject aceReport;
        synchronized (collected) {
            info = collected.optJSONObject("info");
            tempReport = collected.optJSONObject("tempature");
            aceReport = collected.optJSONObject("multiColorBox");
        }
        if (info == null) info = new JSONObject();
        JSONObject temp = info.optJSONObject("temp");
        if (temp == null) temp = new JSONObject();
        if (tempReport != null) temp = tempReport;

        JSONObject status = new JSONObject();
        status.put("online", true);

        JSONObject project = info.optJSONObject("project");
        if (project == null) {
            JSONObject printReport;
            synchronized (collected) {
                printReport = collected.optJSONObject("print");
            }
            if (printReport != null && printReport.has("progress")) {
                project = printReport;
            }
        }
        String infoState = info.optString("state", "");
        String state = "idle";
        String label = "Bereit";
        if (project != null) {
            String projectState = project.optString("state", "");
            int pause = project.optInt("pause", 0);
            if (pause == 1 || pause == 2
                    || "paused".equals(projectState)
                    || "pausing".equals(projectState)) {
                state = "paused";
                label = "Pausiert";
            } else if (pause == 3 || "resuming".equals(projectState)
                    || "resumed".equals(projectState)) {
                state = "printing";
                label = "Druckt weiter";
            } else if (pause == 4 || "stopping".equals(projectState)
                    || "stoped".equals(projectState)) {
                state = "stopped";
                label = "Abgebrochen";
            } else if ("vibrating".equals(projectState)) {
                state = "preparing";
                label = "Kalibriert (Vibration)";
            } else if ("flow_calibrating".equals(projectState)) {
                state = "preparing";
                label = "Kalibriert (Fluss)";
            } else if ("finished".equals(projectState)) {
                state = "finished";
                label = "Fertig";
            } else if ("preheating".equals(projectState)
                    || project.optInt("print_status", 0) == 6) {
                state = "preheating";
                label = "Heizt vor";
            } else if ("auto_leveling".equals(projectState)
                    || project.optInt("print_status", 0) == 9) {
                state = "leveling";
                label = "Nivelliert";
            } else {
                state = "printing";
                label = "Druckt";
            }
            if (project.has("progress")) {
                status.put("progress", project.optDouble("progress"));
            }
            if (project.has("curr_layer")) {
                status.put("layer", project.optInt("curr_layer"));
            }
            if (project.has("total_layers")) {
                status.put("totalLayers", project.optInt("total_layers"));
            }
            if (project.has("remain_time")) {
                status.put("remainingSec",
                        project.optInt("remain_time") * 60);
            }
            String filename = project.optString("filename", "");
            if (filename.length() > 0) {
                status.put("fileName", baseName(filename));
            }
        } else if ("busy".equals(infoState)) {
            state = "busy";
            label = "Beschäftigt";
        }
        status.put("state", state);
        status.put("stateLabel", label);

        putTemp(status, "nozzle", temp, "curr_nozzle_temp");
        putTemp(status, "nozzleTarget", temp, "target_nozzle_temp");
        putTemp(status, "bed", temp, "curr_hotbed_temp");
        putTemp(status, "bedTarget", temp, "target_hotbed_temp");
        double chamber = temp.optDouble("curr_chamber_temp", 0);
        if (chamber > 0) status.put("chamber", chamber);

        JSONArray slots = new JSONArray();
        if (aceReport != null) {
            JSONArray boxes = aceReport.optJSONArray("multi_color_box");
            if (boxes != null) {
                for (int b = 0; b < boxes.length(); b++) {
                    JSONObject box = boxes.optJSONObject(b);
                    if (box == null) continue;
                    JSONArray boxSlots = box.optJSONArray("slots");
                    if (boxSlots == null) continue;
                    for (int i = 0; i < boxSlots.length(); i++) {
                        JSONObject slot = boxSlots.optJSONObject(i);
                        if (slot == null) continue;
                        JSONObject out = new JSONObject();
                        out.put("slot", slot.optInt("index", i) + 1
                                + b * 4);
                        String material = slot.optString("type", "");
                        if (material.length() > 0) {
                            out.put("material", material);
                        }
                        JSONArray color = slot.optJSONArray("color");
                        if (color != null && color.length() >= 3) {
                            int r = color.optInt(0, -1);
                            int g = color.optInt(1, -1);
                            int bl = color.optInt(2, -1);
                            if (r >= 0 && g >= 0 && bl >= 0) {
                                out.put("color", String.format(
                                        "#%02x%02x%02x", r, g, bl));
                            }
                        }
                        if (slot.has("consumables_percent")
                                && !slot.isNull("consumables_percent")) {
                            out.put("remaining",
                                    slot.optInt("consumables_percent"));
                        }
                        slots.put(out);
                    }
                }
            }
        }
        status.put("aceSlots", slots);
        return status;
    }

    private void putTemp(JSONObject status, String key,
                         JSONObject temp, String field) throws Exception {
        if (temp.has(field) && !temp.isNull(field)) {
            status.put(key, temp.optDouble(field));
        }
    }

    private String baseName(String filename) {
        String name = filename;
        int slash = name.lastIndexOf('/');
        if (slash >= 0) name = name.substring(slash + 1);
        if (name.endsWith(".gcode.3mf")) {
            name = name.substring(0, name.length() - 10);
        } else if (name.endsWith(".gcode")) {
            name = name.substring(0, name.length() - 6);
        }
        return name;
    }

    /**
     * Wie forceHost, behält aber die Query (Upload-URL mit Token).
     * Die Query wird nie angezeigt oder geloggt.
     */
    private String forceHostKeepQuery(String url, String ip) {
        try {
            URL parsed = new URL(url);
            int port = parsed.getPort() > 0 ? parsed.getPort() : 18910;
            String path = parsed.getPath();
            if (path == null || path.length() == 0) path = "/gcode_upload";
            String query = parsed.getQuery();
            return "http://" + ip + ":" + port + path
                    + (query == null || query.length() == 0
                            ? "" : "?" + query);
        } catch (Exception e) {
            return null;
        }
    }

    /** Host der vom Drucker genannten URL auf die eingegebene IP zwingen. */
    private String forceHost(String url, String ip) {
        try {
            URL parsed = new URL(url);
            int port = parsed.getPort() > 0 ? parsed.getPort() : 18910;
            String path = parsed.getPath();
            if (path == null || path.length() == 0) path = "/ctrl";
            return "http://" + ip + ":" + port + path;
        } catch (Exception e) {
            return "http://" + ip + ":18910/ctrl";
        }
    }

    private JSONObject httpJson(String method, String urlString)
            throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setRequestProperty("Accept", "application/json");
            if ("POST".equals(method)) {
                conn.setDoOutput(true);
                conn.getOutputStream().write(new byte[0]);
            }
            int code = conn.getResponseCode();
            InputStream stream = code >= 200 && code < 300
                    ? conn.getInputStream() : conn.getErrorStream();
            if (stream == null) {
                throw new LanException("Der Drucker antwortet nicht "
                        + "wie erwartet (HTTP " + code + ").");
            }
            StringBuilder sb = new StringBuilder();
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(stream, StandardCharsets.UTF_8));
            String line;
            while ((line = reader.readLine()) != null) sb.append(line);
            reader.close();
            try {
                return new JSONObject(sb.toString());
            } catch (Exception e) {
                throw new LanException("Unerwartete Antwort vom "
                        + "Drucker. Läuft dort wirklich ein Anycubic-"
                        + "Drucker im LAN-Modus?");
            }
        } catch (LanException e) {
            throw e;
        } catch (java.net.SocketTimeoutException e) {
            throw new LanException("Drucker nicht erreichbar "
                    + "(Zeitüberschreitung). Prüfe IP-Adresse, ob der "
                    + "Drucker an ist und ob Handy und Drucker im "
                    + "selben WLAN sind.");
        } catch (java.net.ConnectException e) {
            throw new LanException("Drucker nicht erreichbar "
                    + "(Verbindung abgelehnt). Ist der LAN-Modus am "
                    + "Drucker eingeschaltet und die IP richtig?");
        } catch (java.net.UnknownHostException e) {
            throw new LanException("Adresse nicht gefunden. Bitte "
                    + "die IP-Adresse des Druckers prüfen.");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private String randomString(String alphabet, int length) {
        StringBuilder sb = new StringBuilder(length);
        for (int i = 0; i < length; i++) {
            sb.append(alphabet.charAt(random.nextInt(alphabet.length())));
        }
        return sb.toString();
    }
}
