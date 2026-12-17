package de.oskar.druckarchiv;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Lokaler Sync Handy/Tablet/PC ohne fremde Cloud (Protokoll v1).
 *
 * Vereinheitlichtes Protokoll v1 (Android 2.10.2/Desktop 1.8.1,
 * SYNC-PROTOKOLL.md ist die Referenz): Endpunkte kanonisch
 * GET /api/sync/manifest, GET|POST /api/sync/file, POST
 * /api/sync/meta, GET /api/sync/status; Aliase datei=file,
 * eintrag=meta (Server akzeptieren beide, Clients fallen bei
 * 404/405/501/HTML darauf zurück).
 * Manifest {app:"druckwerk", kind:"sync-manifest", version:1,
 *  deviceId, deviceName, updatedAt (ms), updatedAtMs,
 *  endpoints:[...], entries:[
 *   {id, kind:file|gcode|folder|favorite|meta|settings|profile,
 *    name (Basename), rel (kanonischer Zielpfad), path, folder?,
 *    hash (SHA-256 hex), size, updatedAt (ms), updatedAtMs,
 *    deleted:false, favorite?, tags?, notes?,
 *    internalName? (geräteintern, nur Hinweis),
 *    meta? {folder,tags,note,favorite}, data? (ohne Secrets)}]}
 * Datei-ID kanonisch klein kind + ":" + [Ordner "/"] + Name,
 * Standard-Ordner fallen weg (file "Importiert", gcode
 * "Gesliceter G-Code"), damit Handy-Bucket und PC-Hauptordner
 * dieselbe Datei meinen. .gcode/.gco/.bgcode immer kind gcode.
 * Hash über Datei-Bytes bzw. kanonisches JSON (Schlüssel
 * sortiert, kein Leerraum, UTF-8). Desktop spiegelt exakt das.
 * Gelöscht wird nie synchronisiert: deleted ist immer false,
 * ein fremdes deleted:true wird als Konflikt behandelt und
 * standardmäßig übersprungen (JS syncDiff).
 */
public final class SyncLogic {
    public static final int VERSION = 1;
    public static final String APP_VERSION = "2.10.3";
    public static final long MAX_FILE_BYTES = 64L * 1024 * 1024;
    public static final int MAX_MANIFEST_BYTES = 4 * 1024 * 1024;

    private static final Pattern SECRET_KEY = Pattern.compile(
            "(?i)token|passw|secret|api[_-]?key|authorization|cookie"
                    + "|credential|private[_-]?key|session"
                    + "|(^|_)pin($|_)|pincode");

    private SyncLogic() { }

    public static boolean isSecretKey(String key) {
        return key != null && SECRET_KEY.matcher(key).find();
    }

    /** Secret-Felder rekursiv entfernen (nie syncen/exportieren). */
    public static Object sanitize(Object value) throws Exception {
        if (value instanceof JSONObject) {
            JSONObject in = (JSONObject) value;
            JSONObject out = new JSONObject();
            Iterator<String> keys = in.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                if (isSecretKey(key)) continue;
                out.put(key, sanitize(in.opt(key)));
            }
            return out;
        }
        if (value instanceof JSONArray) {
            JSONArray in = (JSONArray) value;
            JSONArray out = new JSONArray();
            for (int i = 0; i < in.length(); i++) {
                out.put(sanitize(in.opt(i)));
            }
            return out;
        }
        if (value instanceof String) {
            return ServerLogic.scrubSecrets((String) value);
        }
        return value == null ? JSONObject.NULL : value;
    }

    /** Kanonisches JSON: Schlüssel sortiert, kein Leerraum. */
    public static String canonical(Object value) throws Exception {
        if (value == null || value == JSONObject.NULL) return "null";
        if (value instanceof JSONObject) {
            JSONObject obj = (JSONObject) value;
            List<String> keys = new ArrayList<String>();
            Iterator<String> it = obj.keys();
            while (it.hasNext()) keys.add(it.next());
            Collections.sort(keys);
            StringBuilder sb = new StringBuilder("{");
            boolean first = true;
            for (String key : keys) {
                if (!first) sb.append(',');
                first = false;
                sb.append(quote(key)).append(':')
                        .append(canonical(obj.opt(key)));
            }
            return sb.append('}').toString();
        }
        if (value instanceof JSONArray) {
            JSONArray arr = (JSONArray) value;
            StringBuilder sb = new StringBuilder("[");
            for (int i = 0; i < arr.length(); i++) {
                if (i > 0) sb.append(',');
                sb.append(canonical(arr.opt(i)));
            }
            return sb.append(']').toString();
        }
        if (value instanceof Boolean) return String.valueOf(value);
        if (value instanceof Number) {
            double d = ((Number) value).doubleValue();
            if (Double.isNaN(d) || Double.isInfinite(d)) return "null";
            if (d == Math.rint(d) && Math.abs(d) < 1e15) {
                return String.valueOf((long) d);
            }
            return String.valueOf(value);
        }
        return quote(String.valueOf(value));
    }

    /** JSON-String wie JS JSON.stringify (Umlaute bleiben). */
    public static String quote(String s) {
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format(Locale.ROOT,
                                "\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        return sb.append('"').toString();
    }

    public static String sha256Hex(byte[] data) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        return hex(md.digest(data));
    }

    public static String sha256File(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return hex(md.digest());
    }

    private static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    /** Standard-Ordner fallen in ID/rel weg (s. Protokoll). */
    public static String canonicalFolder(String kind, String folder) {
        String f = folder == null ? "" : folder.trim();
        String low = f.toLowerCase(Locale.ROOT);
        if ("file".equals(kind) && "importiert".equals(low)) return "";
        if ("gcode".equals(kind) && ("gesliceter g-code".equals(low)
                || "g-code".equals(low) || "gcode".equals(low))) {
            return "";
        }
        return f;
    }

    public static String entryId(String kind, String folder,
                                 String name) {
        if ("settings".equals(kind) || "meta".equals(kind)) {
            return kind + ":druckwerk";
        }
        String f = canonicalFolder(kind, folder)
                .toLowerCase(Locale.ROOT);
        String n = name == null ? "" : name.trim()
                .toLowerCase(Locale.ROOT);
        if ("file".equals(kind) || "gcode".equals(kind)) {
            return kind + ":" + (f.isEmpty() ? "" : f + "/") + n;
        }
        return kind + ":" + n;
    }

    public static String canonicalRel(String kind, String folder,
                                      String name) {
        String f = canonicalFolder(kind, folder);
        return f.isEmpty() ? name : f + "/" + name;
    }

    public static boolean isFileKind(String kind) {
        return "file".equals(kind) || "gcode".equals(kind);
    }

    public static boolean isDataKind(String kind) {
        return "meta".equals(kind) || "settings".equals(kind)
                || "profile".equals(kind) || "favorite".equals(kind)
                || "folder".equals(kind);
    }

    /**
     * Sync-Adresse prüfen: nur http, nur private IP/localhost/
     * *.local (Heimnetz/Hotspot/VPN), kein Userinfo/Query.
     * Liefert normalisierte Basis-URL oder null.
     */
    public static String normalizeSyncBase(String raw) {
        if (raw == null) return null;
        String s = raw.trim();
        if (s.isEmpty() || s.contains(" ") || s.contains("@")
                || s.contains("?") || s.contains("#")) return null;
        if (!s.toLowerCase(Locale.ROOT).startsWith("http://")) {
            if (s.contains("://")) return null;
            s = "http://" + s;
        }
        String rest = s.substring("http://".length());
        int slash = rest.indexOf('/');
        String authority = slash >= 0 ? rest.substring(0, slash)
                : rest;
        String path = slash >= 0 ? rest.substring(slash) : "";
        if (!path.isEmpty() && !"/".equals(path)) return null;
        String host = authority;
        int port = ServerLogic.PORT;
        int colon = authority.lastIndexOf(':');
        if (colon > 0) {
            host = authority.substring(0, colon);
            try {
                port = Integer.parseInt(
                        authority.substring(colon + 1));
            } catch (Exception e) {
                return null;
            }
            if (port < 1 || port > 65535) return null;
        }
        host = host.toLowerCase(Locale.ROOT);
        if (host.endsWith(".")) host = host.substring(0,
                host.length() - 1);
        boolean ok = "localhost".equals(host)
                || host.endsWith(".local")
                || ServerLogic.isAllowedClientIp(host);
        if (!ok) return null;
        return "http://" + host + ":" + port;
    }

    /**
     * Manifest bauen. libraryMeta ist der Spiegel aus der App
     * (files/favorites/gcodes/sync), sync darin enthält
     * meta/settings/profile + Zeitstempel (ohne Secrets).
     */
    public static JSONObject buildManifest(File importsDir,
            File gcodeDir, JSONObject libraryMeta, String deviceId,
            String deviceName, long nowMs) throws Exception {
        JSONObject meta = libraryMeta == null ? new JSONObject()
                : libraryMeta;
        JSONArray entries = new JSONArray();
        java.util.Map<String, JSONObject> metaByInternal =
                new java.util.HashMap<String, JSONObject>();
        JSONArray filesMeta = meta.optJSONArray("files");
        if (filesMeta != null) {
            for (int i = 0; i < filesMeta.length(); i++) {
                JSONObject f = filesMeta.optJSONObject(i);
                if (f != null) {
                    metaByInternal.put(
                            f.optString("internalName", ""), f);
                }
            }
        }
        addFiles(entries, importsDir, "file", metaByInternal);
        addFiles(entries, gcodeDir, "gcode", metaByInternal);

        JSONObject sync = meta.optJSONObject("sync");
        if (sync != null) {
            addDataEntry(entries, sync, "meta", "Bibliothek-Metadaten");
            addDataEntry(entries, sync, "settings", "Einstellungen");
            addDataEntry(entries, sync, "profile", "Slicer-Profile");
        }
        JSONObject out = new JSONObject();
        out.put("app", "druckwerk");
        out.put("kind", "sync-manifest");
        out.put("version", VERSION);
        out.put("appVersion", APP_VERSION);
        out.put("deviceId", deviceId == null ? "" : deviceId);
        out.put("deviceName", deviceName == null ? "Handy"
                : deviceName);
        out.put("updatedAt", nowMs);
        out.put("updatedAtMs", nowMs);
        JSONArray endpoints = new JSONArray();
        for (String ep : new String[] {"/api/sync/manifest",
                "/api/sync/file", "/api/sync/meta",
                "/api/sync/status", "/api/sync/datei",
                "/api/sync/eintrag"}) {
            endpoints.put(ep);
        }
        out.put("endpoints", endpoints);
        out.put("entries", entries);
        return out;
    }

    private static void addFiles(JSONArray entries, File dir,
            String kind,
            java.util.Map<String, JSONObject> metaByInternal)
            throws Exception {
        if (dir == null) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        List<File> sorted = new ArrayList<File>();
        Collections.addAll(sorted, files);
        Collections.sort(sorted, (a, b) -> a.getName()
                .compareToIgnoreCase(b.getName()));
        for (File f : sorted) {
            String internal = f.getName();
            if (!f.isFile() || internal.endsWith(".thumb.jpg")
                    || internal.startsWith("plate_")
                    || internal.startsWith(".sync-")
                    || !ServerLogic.isSafeFileName(internal)
                    || ServerLogic.detectFormat(internal) == null
                    || f.length() > MAX_FILE_BYTES) {
                continue;
            }
            JSONObject m = metaByInternal.get(internal);
            String name = m != null
                    && !m.optString("name", "").isEmpty()
                    ? m.optString("name") : displayName(internal);
            String folder = m != null
                    ? m.optString("folder", "Importiert")
                    : ("gcode".equals(kind) ? "Gesliceter G-Code"
                            : "Importiert");
            JSONObject e = new JSONObject();
            e.put("id", entryId(kind, folder, name));
            e.put("kind", kind);
            e.put("name", name);
            e.put("rel", canonicalRel(kind, folder, name));
            e.put("path", canonicalRel(kind, folder, name));
            e.put("folder", folder);
            e.put("hash", sha256File(f));
            e.put("size", f.length());
            e.put("updatedAt", f.lastModified());
            e.put("updatedAtMs", f.lastModified());
            e.put("deleted", false);
            e.put("internalName", internal);
            JSONArray tags = m != null
                    && m.optJSONArray("tags") != null
                    ? m.optJSONArray("tags") : new JSONArray();
            String note = m != null ? m.optString("note", "") : "";
            boolean favorite = m != null
                    && m.optBoolean("favorite", false);
            e.put("favorite", favorite);
            e.put("tags", tags);
            e.put("notes", note);
            JSONObject em = new JSONObject();
            em.put("folder", folder);
            em.put("tags", tags);
            em.put("note", note);
            em.put("favorite", favorite);
            e.put("meta", sanitize(em));
            entries.put(e);
        }
    }

    private static void addDataEntry(JSONArray entries,
            JSONObject sync, String kind, String name)
            throws Exception {
        JSONObject holder = sync.optJSONObject(kind);
        if (holder == null) return;
        Object data = sanitize(holder.opt("data"));
        if (data == null || data == JSONObject.NULL) return;
        String canon = canonical(data);
        byte[] bytes = canon.getBytes(StandardCharsets.UTF_8);
        JSONObject e = new JSONObject();
        e.put("id", kind + ":druckwerk");
        e.put("kind", kind);
        e.put("name", name);
        e.put("hash", sha256Hex(bytes));
        e.put("size", bytes.length);
        e.put("updatedAt", holder.optLong("updatedAt", 0));
        e.put("updatedAtMs", holder.optLong("updatedAt", 0));
        e.put("deleted", false);
        e.put("data", data);
        entries.put(e);
    }

    public static String displayName(String internalName) {
        int underscore = internalName.indexOf('_');
        return underscore > 0 ? internalName.substring(underscore + 1)
                : internalName;
    }

    /** Eintrag per ID (klein verglichen) oder rel/path finden. */
    public static JSONObject findEntry(JSONObject manifest,
                                       String id) {
        JSONArray entries = manifest == null ? null
                : manifest.optJSONArray("entries");
        if (entries == null || id == null) return null;
        String want = id.trim().toLowerCase(Locale.ROOT);
        for (int i = 0; i < entries.length(); i++) {
            JSONObject e = entries.optJSONObject(i);
            if (e != null && want.equals(e.optString("id", "")
                    .toLowerCase(Locale.ROOT))) {
                return e;
            }
        }
        return null;
    }

    public static JSONObject findEntryByRel(JSONObject manifest,
                                            String rel) {
        JSONArray entries = manifest == null ? null
                : manifest.optJSONArray("entries");
        if (entries == null || rel == null) return null;
        String want = rel.trim().replace('\\', '/')
                .toLowerCase(Locale.ROOT);
        for (int i = 0; i < entries.length(); i++) {
            JSONObject e = entries.optJSONObject(i);
            if (e == null || !isFileKind(e.optString("kind", ""))) {
                continue;
            }
            if (want.equals(e.optString("rel", "")
                    .toLowerCase(Locale.ROOT))
                    || want.equals(e.optString("path", "")
                            .toLowerCase(Locale.ROOT))
                    || want.equals((canonicalFolder(
                            e.optString("kind", ""),
                            e.optString("folder", "")) + "/"
                            + e.optString("name", ""))
                            .toLowerCase(Locale.ROOT))) {
                return e;
            }
        }
        return null;
    }
}
