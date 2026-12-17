package de.oskar.druckarchiv;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * Sync-Client: verbindet sich nur mit privaten Adressen
 * (SyncLogic.normalizeSyncBase), meldet sich mit der PIN des
 * anderen Geräts an (Sitzungs-Cookie, PIN wird nie gespeichert
 * oder geloggt) und führt nur den ausdrücklich bestätigten
 * Plan aus der Vorschau aus. Jeder Download wird per SHA-256
 * geprüft, bevor er in die Bibliothek wandert; Überschreiben
 * nur bei action=overwrite, sonst neue Datei (beide behalten).
 * Abbruch über cancel() zwischen und während Dateien.
 */
public final class SyncClient {
    public interface Progress {
        void onProgress(int done, int total, String label);
    }

    public interface PendingImports {
        void append(String id, String name, String format, long size,
                    String internalName);
    }

    private volatile boolean cancelled;
    private volatile HttpURLConnection active;

    public void cancel() {
        cancelled = true;
        HttpURLConnection conn = active;
        if (conn != null) {
            try { conn.disconnect(); } catch (Exception ignored) { }
        }
    }

    public boolean isCancelled() { return cancelled; }

    private static final class Session {
        String base;
        String cookie;
    }

    private Session login(String address, String pin)
            throws Exception {
        String base = SyncLogic.normalizeSyncBase(address);
        if (base == null) {
            throw new Exception("Adresse geht nicht: Sync geht nur "
                    + "im eigenen WLAN/Hotspot (private Adresse "
                    + "wie 192.168.… oder ….local), nicht über "
                    + "das Internet.");
        }
        if (pin == null || pin.trim().isEmpty()) {
            throw new Exception("PIN fehlt: Sync braucht immer "
                    + "die PIN des anderen Geräts.");
        }
        HttpURLConnection conn = open(base + "/login", "POST", null,
                10000, 15000);
        byte[] body = ("pin=" + URLEncoder.encode(pin.trim(),
                "UTF-8")).getBytes(StandardCharsets.UTF_8);
        conn.setRequestProperty("Content-Type",
                "application/x-www-form-urlencoded");
        conn.setFixedLengthStreamingMode(body.length);
        try (OutputStream out = conn.getOutputStream()) {
            out.write(body);
        }
        int code = conn.getResponseCode();
        String cookie = null;
        for (int i = 1;; i++) {
            String key = conn.getHeaderFieldKey(i);
            if (key == null) break;
            if ("Set-Cookie".equalsIgnoreCase(key)) {
                String value = conn.getHeaderField(i);
                if (value != null && value.contains("=")) {
                    cookie = value.split(";", 2)[0].trim();
                }
            }
        }
        drain(conn);
        conn.disconnect();
        if (code == 401 || code == 429) {
            throw new Exception("PIN stimmt nicht oder zu viele "
                    + "Versuche. Bitte PIN am anderen Gerät prüfen "
                    + "und kurz warten.");
        }
        if (cookie == null || cookie.isEmpty()) {
            throw new Exception("Das andere Gerät hat keine "
                    + "PIN-Sitzung gegeben. Sync braucht PIN-"
                    + "Schutz an + richtige PIN (Server dort "
                    + "einschalten, Upload für Senden erlauben).");
        }
        Session session = new Session();
        session.base = base;
        session.cookie = cookie;
        return session;
    }

    /** Manifest des anderen Geräts holen (nur lesen). */
    public JSONObject fetchManifest(String address, String pin)
            throws Exception {
        cancelled = false;
        Session session = login(address, pin);
        HttpURLConnection conn = open(
                session.base + "/api/sync/manifest", "GET",
                session.cookie, 10000, 30000);
        int code = conn.getResponseCode();
        byte[] body = readLimited(conn, SyncLogic.MAX_MANIFEST_BYTES);
        conn.disconnect();
        if (code != 200) {
            throw new Exception("Sync-Stand konnte nicht gelesen "
                    + "werden (HTTP " + code + "). Läuft DruckWerk "
                    + "dort mit eingeschaltetem Server und "
                    + "aktueller Version?");
        }
        JSONObject manifest = new JSONObject(
                new String(body, StandardCharsets.UTF_8));
        // Alt-Desktop ohne kind-Feld akzeptieren, solange
        // version+entries stimmen (Normalisierung in JS).
        String manifestKind = manifest.optString("kind", "");
        if ((!"sync-manifest".equals(manifestKind)
                        && !manifestKind.isEmpty())
                || manifest.optInt("version", 0) > SyncLogic.VERSION
                || manifest.optJSONArray("entries") == null) {
            throw new Exception("Antwort ist kein DruckWerk-Sync-"
                    + "Stand (oder zu neu). Bitte beide Geräte "
                    + "aktualisieren.");
        }
        return manifest;
    }

    /**
     * Bestätigten Plan ausführen. plan = {items:[{direction,
     * kind,id,name,hash,size,action,localInternalName?,data?}]}
     * Ergebnis {ok,done,skipped,errors:[],pulledData:[],added:[]}
     */
    public JSONObject apply(String address, String pin,
            JSONObject plan, File importsDir, File gcodeDir,
            PendingImports pending, Progress progress)
            throws Exception {
        cancelled = false;
        Session session = login(address, pin);
        JSONArray items = plan == null ? new JSONArray()
                : plan.optJSONArray("items");
        if (items == null) items = new JSONArray();
        JSONObject result = new JSONObject();
        JSONArray errors = new JSONArray();
        JSONArray pulledData = new JSONArray();
        JSONArray added = new JSONArray();
        int done = 0;
        int skipped = 0;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            String label = item.optString("name", "Eintrag");
            if (progress != null) {
                progress.onProgress(i, items.length(), label);
            }
            if (cancelled) {
                errors.put("Abgebrochen – Rest wurde nicht "
                        + "übertragen. Nichts wurde gelöscht.");
                break;
            }
            String action = item.optString("action", "skip");
            if ("skip".equals(action)) { skipped++; continue; }
            try {
                if ("pull".equals(item.optString("direction"))) {
                    pullOne(session, item, importsDir, gcodeDir,
                            pending, pulledData, added);
                } else if ("push".equals(
                        item.optString("direction"))) {
                    pushOne(session, item, importsDir, gcodeDir);
                } else {
                    skipped++;
                    continue;
                }
                done++;
            } catch (Exception e) {
                if (cancelled) {
                    errors.put("Abgebrochen bei " + label
                            + " – Datei wurde nicht übernommen.");
                    break;
                }
                errors.put(label + ": " + friendly(e));
            }
        }
        if (progress != null) {
            progress.onProgress(items.length(), items.length(),
                    "Fertig");
        }
        result.put("ok", errors.length() == 0 && !cancelled);
        result.put("cancelled", cancelled);
        result.put("done", done);
        result.put("skipped", skipped);
        result.put("errors", errors);
        result.put("pulledData", pulledData);
        result.put("added", added);
        return result;
    }

    private void pullOne(Session session, JSONObject item,
            File importsDir, File gcodeDir, PendingImports pending,
            JSONArray pulledData, JSONArray added) throws Exception {
        String kind = item.optString("kind", "");
        if (SyncLogic.isDataKind(kind)) {
            Object data = item.opt("data");
            if (data == null || data == JSONObject.NULL) {
                if ("folder".equals(kind)) {
                    JSONObject folderData = new JSONObject();
                    folderData.put("name",
                            item.optString("name", ""));
                    data = folderData;
                } else {
                    throw new Exception(
                            "Keine Daten im Sync-Stand.");
                }
            }
            JSONObject out = new JSONObject();
            out.put("kind", kind);
            out.put("action", item.optString("action"));
            out.put("name", item.optString("name", ""));
            out.put("id", item.optString("id", ""));
            out.put("data", SyncLogic.sanitize(data));
            pulledData.put(out);
            return;
        }
        if (!"file".equals(kind) && !"gcode".equals(kind)) {
            throw new Exception("Unbekannte Art: " + kind);
        }
        String id = item.optString("id", "");
        String rel = item.optString("rel", "");
        if (rel.isEmpty()) {
            String folder = item.optString("folder", "");
            rel = SyncLogic.canonicalRel(kind, folder,
                    item.optString("name", ""));
        }
        String query = "?id=" + URLEncoder.encode(id, "UTF-8")
                + "&path=" + URLEncoder.encode(rel, "UTF-8")
                + "&rel=" + URLEncoder.encode(rel, "UTF-8")
                + "&kind=" + URLEncoder.encode(kind, "UTF-8")
                + "&name=" + URLEncoder.encode(
                        item.optString("name", ""), "UTF-8")
                + "&folder=" + URLEncoder.encode(
                        item.optString("folder", ""), "UTF-8");
        HttpURLConnection conn = open(session.base
                + "/api/sync/file" + query, "GET",
                session.cookie, 10000, 120000);
        conn.setRequestProperty("X-DruckWerk-Sync", "1");
        active = conn;
        int code = conn.getResponseCode();
        String contentType = conn.getContentType();
        if (code == 404 || code == 405 || code == 501
                || (code == 200 && contentType != null
                        && contentType.contains("text/html"))) {
            // Alter Server kennt nur /api/sync/datei.
            drain(conn);
            conn.disconnect();
            conn = open(session.base + "/api/sync/datei" + query,
                    "GET", session.cookie, 10000, 120000);
            conn.setRequestProperty("X-DruckWerk-Sync", "1");
            active = conn;
            code = conn.getResponseCode();
        }
        if (code != 200) {
            String text = new String(readLimited(conn, 65536),
                    StandardCharsets.UTF_8);
            conn.disconnect();
            active = null;
            throw new Exception(serverError(text, code));
        }
        File dir = "gcode".equals(kind) ? gcodeDir : importsDir;
        if (!dir.exists()) dir.mkdirs();
        File tmp = new File(dir, ".sync-" + System.currentTimeMillis()
                + ".tmp");
        long written = 0;
        try {
            try (InputStream in = conn.getInputStream();
                 FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (cancelled) throw new Exception("abgebrochen");
                    written += n;
                    if (written > SyncLogic.MAX_FILE_BYTES) {
                        throw new Exception("Datei zu groß "
                                + "(max. 64 MB).");
                    }
                    out.write(buf, 0, n);
                }
            }
        } finally {
            conn.disconnect();
            active = null;
        }
        try {
            long expectedSize = item.optLong("size", -1);
            if (expectedSize >= 0 && written != expectedSize) {
                throw new Exception("Größe stimmt nicht ("
                        + written + " statt " + expectedSize
                        + ") – Datei verworfen.");
            }
            String hash = SyncLogic.sha256File(tmp);
            if (!hash.equalsIgnoreCase(item.optString("hash", ""))) {
                throw new Exception("Prüfsumme (SHA-256) stimmt "
                        + "nicht – Datei verworfen, nichts "
                        + "überschrieben.");
            }
            String name = ServerLogic.sanitizeDisplayName(
                    item.optString("name", "sync-datei"));
            if (name == null) {
                throw new Exception("Dateiname nicht brauchbar.");
            }
            String action = item.optString("action", "add");
            String localInternal = item.optString(
                    "localInternalName", "");
            File target;
            String internalName;
            String displayName = name;
            if ("overwrite".equals(action)
                    && ServerLogic.isSafeFileName(localInternal)) {
                internalName = localInternal;
                target = ServerLogic.resolveWithin(dir, internalName);
                if (target == null) {
                    throw new Exception("Ziel nicht sicher.");
                }
            } else {
                if ("keepBoth".equals(action)) {
                    displayName = keepBothName(name);
                }
                String newId = "f" + Long.toString(
                        System.currentTimeMillis(), 36)
                        + Integer.toString((int) (Math.random()
                                * 1679616), 36);
                internalName = ServerLogic.internalNameFor(newId,
                        displayName);
                target = ServerLogic.resolveWithin(dir, internalName);
                if (target == null) {
                    throw new Exception("Ziel nicht sicher.");
                }
                if (pending != null && "file".equals(kind)) {
                    pending.append(newId, displayName,
                            ServerLogic.detectFormat(displayName),
                            written, internalName);
                }
                JSONObject add = new JSONObject();
                add.put("internalName", internalName);
                add.put("name", displayName);
                add.put("folder", item.optString("folder",
                        "Importiert"));
                if (item.optJSONObject("meta") != null) {
                    add.put("meta", item.optJSONObject("meta"));
                } else if (item.has("favorite") || item.has("tags")
                        || item.has("notes")) {
                    JSONObject meta = new JSONObject();
                    meta.put("folder", item.optString("folder",
                            "Importiert"));
                    meta.put("tags", item.optJSONArray("tags") == null
                            ? new JSONArray()
                            : item.optJSONArray("tags"));
                    meta.put("note", item.optString("notes", ""));
                    meta.put("favorite",
                            item.optBoolean("favorite", false));
                    add.put("meta", meta);
                }
                added.put(add);
            }
            /* Veraltete Vorschau: Ziel darf sich seit der
               Vorschau nicht verändert haben. */
            String targetHash = item.optString("targetHash", "");
            if ("overwrite".equals(action) && target.isFile()
                    && !targetHash.isEmpty()
                    && !SyncLogic.sha256File(target)
                            .equalsIgnoreCase(targetHash)) {
                throw new Exception("Die Datei hier hat sich "
                        + "seit der Vorschau verändert. Nichts "
                        + "überschrieben – bitte Sync-Stand erneut "
                        + "prüfen.");
            }
            moveAtomic(tmp, target);
            tmp = null;
        } finally {
            if (tmp != null) tmp.delete();
        }
    }

    private void pushOne(Session session, JSONObject item,
            File importsDir, File gcodeDir) throws Exception {
        String kind = item.optString("kind", "");
        if (SyncLogic.isDataKind(kind)) {
            Object data = item.opt("data");
            if (data == null || data == JSONObject.NULL) {
                if ("folder".equals(kind)) {
                    JSONObject folderData = new JSONObject();
                    folderData.put("name",
                            item.optString("name", ""));
                    data = folderData;
                } else {
                    throw new Exception("Keine Daten zum Senden.");
                }
            }
            Object clean = SyncLogic.sanitize(data);
            String hash = SyncLogic.sha256Hex(
                    SyncLogic.canonical(clean)
                            .getBytes(StandardCharsets.UTF_8));
            JSONObject entry = new JSONObject();
            entry.put("id", item.optString("id", ""));
            entry.put("kind", kind);
            entry.put("name", item.optString("name", ""));
            entry.put("hash", hash);
            entry.put("deleted", false);
            entry.put("data", clean);
            // Beide Payload-Formen: neu {kind,action,data},
            // alt {entry:{...}}.
            JSONObject payload = new JSONObject();
            payload.put("kind", kind);
            payload.put("action", item.optString("action", "add"));
            payload.put("id", item.optString("id", ""));
            payload.put("name", item.optString("name", ""));
            payload.put("hash", hash);
            payload.put("hashCanonical", true);
            payload.put("data", clean);
            payload.put("entry", entry);
            byte[] body = payload.toString()
                    .getBytes(StandardCharsets.UTF_8);
            int code = -1;
            String text = "";
            for (String path : new String[] {"/api/sync/meta",
                    "/api/sync/eintrag"}) {
                HttpURLConnection conn = open(session.base + path,
                        "POST", session.cookie, 10000, 30000);
                conn.setRequestProperty("Content-Type",
                        "application/json; charset=utf-8");
                conn.setRequestProperty("Origin", session.base);
                conn.setRequestProperty("X-DruckWerk-Sync", "1");
                conn.setRequestProperty("X-Sync-Hash", hash);
                conn.setFixedLengthStreamingMode(body.length);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(body);
                }
                code = conn.getResponseCode();
                String contentType = conn.getContentType();
                text = new String(readLimited(conn, 65536),
                        StandardCharsets.UTF_8);
                conn.disconnect();
                boolean html = contentType != null
                        && contentType.contains("text/html");
                if (code != 404 && code != 405 && code != 501
                        && !(code == 200 && html)) {
                    break;
                }
            }
            if (code != 200) throw new Exception(serverError(text,
                    code));
            return;
        }
        String internal = item.optString("localInternalName", "");
        if (!ServerLogic.isSafeFileName(internal)) {
            throw new Exception("Lokale Datei nicht gefunden.");
        }
        File dir = "gcode".equals(kind) ? gcodeDir : importsDir;
        File source = ServerLogic.resolveWithin(dir, internal);
        if (source == null || !source.isFile()) {
            throw new Exception("Lokale Datei fehlt.");
        }
        String hash = SyncLogic.sha256File(source);
        String folder = item.optString("folder", "Importiert");
        String rel = item.optString("rel", "");
        if (rel.isEmpty()) {
            rel = SyncLogic.canonicalRel(kind, folder,
                    item.optString("name", source.getName()));
        }
        String action = item.optString("action", "add");
        String query = "?id=" + URLEncoder.encode(
                item.optString("id", ""), "UTF-8")
                + "&kind=" + URLEncoder.encode(kind, "UTF-8")
                + "&name=" + URLEncoder.encode(
                        item.optString("name", source.getName()),
                        "UTF-8")
                + "&folder=" + URLEncoder.encode(folder, "UTF-8")
                + "&rel=" + URLEncoder.encode(rel, "UTF-8")
                + "&path=" + URLEncoder.encode(rel, "UTF-8")
                + "&action=" + URLEncoder.encode(action, "UTF-8")
                + ("overwrite".equals(action) ? "&overwrite=1" : "")
                + ("overwrite".equals(action)
                        && !item.optString("targetHash", "").isEmpty()
                        ? "&expectedHash=" + URLEncoder.encode(
                                item.optString("targetHash", ""),
                                "UTF-8") : "")
                + "&hash=" + hash;
        int code = -1;
        String text = "";
        for (String path : new String[] {"/api/sync/file",
                "/api/sync/datei"}) {
            HttpURLConnection conn = open(session.base + path + query,
                    "POST", session.cookie, 10000, 120000);
            active = conn;
            conn.setRequestProperty("Content-Type",
                    "application/octet-stream");
            conn.setRequestProperty("Origin", session.base);
            conn.setRequestProperty("X-DruckWerk-Sync", "1");
            conn.setRequestProperty("X-Sync-Hash", hash);
            conn.setRequestProperty("X-Content-SHA256", hash);
            conn.setFixedLengthStreamingMode(source.length());
            try {
                try (InputStream in = new FileInputStream(source);
                     OutputStream out = conn.getOutputStream()) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (cancelled) {
                            throw new Exception("abgebrochen");
                        }
                        out.write(buf, 0, n);
                    }
                }
                code = conn.getResponseCode();
                String contentType = conn.getContentType();
                text = new String(readLimited(conn, 65536),
                        StandardCharsets.UTF_8);
                boolean html = contentType != null
                        && contentType.contains("text/html");
                if (code != 404 && code != 405 && code != 501
                        && !(code == 200 && html)) {
                    break;
                }
            } finally {
                conn.disconnect();
                active = null;
            }
        }
        if (code != 200) throw new Exception(serverError(text, code));
    }

    static String keepBothName(String name) {
        int dot = name.lastIndexOf('.');
        String stamp = new java.text.SimpleDateFormat(
                "yyyy-MM-dd HH-mm", java.util.Locale.GERMANY)
                .format(new java.util.Date());
        if (dot > 0) {
            return name.substring(0, dot) + " (Sync " + stamp + ")"
                    + name.substring(dot);
        }
        return name + " (Sync " + stamp + ")";
    }

    private static void moveAtomic(File tmp, File target)
            throws Exception {
        File staging = new File(target.getParentFile(),
                ".sync-move-" + System.currentTimeMillis() + ".tmp");
        try (InputStream in = new FileInputStream(tmp);
             FileOutputStream out = new FileOutputStream(staging)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
        if (!staging.renameTo(target)) {
            // Ziel existiert (overwrite): erst ersetzen, wenn die
            // neue Datei vollständig daneben liegt.
            File backup = new File(target.getParentFile(),
                    ".sync-old-" + System.currentTimeMillis()
                            + ".tmp");
            boolean hadTarget = target.exists();
            if (hadTarget && !target.renameTo(backup)) {
                staging.delete();
                throw new Exception("Überschreiben hat nicht "
                        + "geklappt – alte Datei bleibt.");
            }
            if (!staging.renameTo(target)) {
                if (hadTarget) backup.renameTo(target);
                staging.delete();
                throw new Exception("Überschreiben hat nicht "
                        + "geklappt – alte Datei bleibt.");
            }
            backup.delete();
        }
        tmp.delete();
    }

    private HttpURLConnection open(String url, String method,
            String cookie, int connectMs, int readMs)
            throws Exception {
        HttpURLConnection conn = (HttpURLConnection)
                new URL(url).openConnection();
        conn.setRequestMethod(method);
        conn.setConnectTimeout(connectMs);
        conn.setReadTimeout(readMs);
        conn.setInstanceFollowRedirects(false);
        conn.setRequestProperty("Accept", "application/json");
        if (cookie != null) {
            conn.setRequestProperty("Cookie", cookie);
        }
        if ("POST".equals(method)) conn.setDoOutput(true);
        return conn;
    }

    private static byte[] readLimited(HttpURLConnection conn,
                                      int max) throws Exception {
        InputStream in = conn.getResponseCode() >= 400
                ? conn.getErrorStream() : conn.getInputStream();
        if (in == null) return new byte[0];
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        try (InputStream input = in) {
            while ((n = input.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > max) {
                    throw new Exception("Antwort zu groß.");
                }
            }
        }
        return out.toByteArray();
    }

    private static void drain(HttpURLConnection conn) {
        try { readLimited(conn, 65536); } catch (Exception ignored) { }
    }

    private static String serverError(String text, int code) {
        try {
            JSONObject obj = new JSONObject(text);
            String error = obj.optString("error", "");
            if (!error.isEmpty()) return error;
        } catch (Exception ignored) { }
        return "Anderes Gerät hat abgelehnt (HTTP " + code
                + "). Upload dort erlaubt? Server läuft?";
    }

    private static String friendly(Exception e) {
        String message = e.getMessage();
        if (message == null || message.isEmpty()) {
            return "Hat nicht geklappt. Verbindung/Adresse prüfen.";
        }
        return ServerLogic.scrubSecrets(message);
    }
}
