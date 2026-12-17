package de.oskar.druckarchiv;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.PowerManager;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/**
 * Ablage des lokalen Servers: Einstellungen, PIN und Laufzeit-Status
 * in privaten SharedPreferences, Import-Warteschlange und
 * Bibliotheks-Metadaten als Dateien im App-Speicher.
 *
 * PIN: Gespeichert wird nur der PBKDF2-Hash-Datensatz
 * (ServerLogic.hashPinRecord), zusätzlich mit einem Schlüssel aus
 * dem Android Keystore verschlüsselt (wie der HA-Token in HaStore).
 * Die PIN selbst wird nie gespeichert, nie angezeigt und nie
 * exportiert; Änderung und Ausstellen des Schutzes nur mit alter
 * PIN. Ist der Datensatz nicht lesbar, bleibt der Server zu
 * (fail closed) statt still ohne Schutz zu starten.
 */
public final class ServerStore {
    private static final String PREFS = "local_server";
    private static final String KEY_ALIAS = "druckarchiv_server_pin";

    private static final String P_ENABLED = "enabled";
    private static final String P_PIN_PROTECTION = "pin_protection";
    private static final String P_ALLOW_UPLOAD = "allow_upload";
    private static final String P_BOOT_START = "boot_start";
    private static final String P_WIFI_ONLY = "wifi_only";
    private static final String P_NETWORK_MODE = "network_mode";
    private static final String P_ALLOW_HOTSPOT = "allow_hotspot";
    private static final String P_KIND = "runtime_network_kind";
    private static final String P_WAKE_LOCK = "wake_lock";
    private static final String P_LOW_BATTERY_STOP = "low_battery_stop";
    private static final String P_AUTO_OFF_HOURS = "auto_off_hours";
    private static final String P_LOW_BATTERY_PERCENT =
            "low_battery_percent";
    private static final String P_PIN_RECORD = "pin_record_enc";
    private static final String P_STATE = "runtime_state";
    private static final String P_ADDRESS = "runtime_address";
    private static final String P_MESSAGE = "runtime_message";
    private static final String P_STARTED_AT = "runtime_started_at";

    /** Laufzeit-Zustände für die Einstellungen-Anzeige. */
    public static final String STATE_OFF = "aus";
    public static final String STATE_RUNNING = "laeuft";
    public static final String STATE_WAITING = "wartet";
    public static final String STATE_ERROR = "fehler";

    private final Context context;
    private final SharedPreferences prefs;

    public ServerStore(Context context) {
        this.context = context.getApplicationContext();
        prefs = this.context.getSharedPreferences(PREFS,
                Context.MODE_PRIVATE);
    }

    /* ---------- Einstellungen ---------- */

    public ServerLogic.Settings loadSettings() {
        ServerLogic.Settings s = ServerLogic.defaultSettings();
        s.enabled = prefs.getBoolean(P_ENABLED, s.enabled);
        s.pinProtection = prefs.getBoolean(P_PIN_PROTECTION,
                s.pinProtection);
        s.allowUpload = prefs.getBoolean(P_ALLOW_UPLOAD, s.allowUpload);
        s.bootStart = prefs.getBoolean(P_BOOT_START, s.bootStart);
        s.wifiOnly = prefs.getBoolean(P_WIFI_ONLY, s.wifiOnly);
        // Migration: Alt-Einstellung wifiOnly=false hieß „auch
        // andere Heimnetze“ -> Modus "both". Neu gilt networkMode.
        s.networkMode = prefs.getString(P_NETWORK_MODE,
                s.wifiOnly ? "wifi" : "both");
        s.allowHotspot = prefs.getBoolean(P_ALLOW_HOTSPOT,
                !"wifi".equals(s.networkMode));
        s.wakeLock = prefs.getBoolean(P_WAKE_LOCK, s.wakeLock);
        s.lowBatteryStop = prefs.getBoolean(P_LOW_BATTERY_STOP,
                s.lowBatteryStop);
        s.autoOffHours = prefs.getInt(P_AUTO_OFF_HOURS, s.autoOffHours);
        s.lowBatteryPercent = prefs.getInt(P_LOW_BATTERY_PERCENT,
                s.lowBatteryPercent);
        return s.sanitized();
    }

    public void saveSettings(ServerLogic.Settings raw) {
        ServerLogic.Settings s = raw == null
                ? ServerLogic.defaultSettings() : raw.sanitized();
        prefs.edit()
                .putBoolean(P_ENABLED, s.enabled)
                .putBoolean(P_PIN_PROTECTION, s.pinProtection)
                .putBoolean(P_ALLOW_UPLOAD, s.allowUpload)
                .putBoolean(P_BOOT_START, s.bootStart)
                .putBoolean(P_WIFI_ONLY, s.wifiOnly)
                .putString(P_NETWORK_MODE, s.networkMode)
                .putBoolean(P_ALLOW_HOTSPOT, s.allowHotspot)
                .putBoolean(P_WAKE_LOCK, s.wakeLock)
                .putBoolean(P_LOW_BATTERY_STOP, s.lowBatteryStop)
                .putInt(P_AUTO_OFF_HOURS, s.autoOffHours)
                .putInt(P_LOW_BATTERY_PERCENT, s.lowBatteryPercent)
                .apply();
    }

    /** Einstellungen aus JSON der Oberfläche übernehmen (Allowlist,
     *  PIN-Felder werden hier grundsätzlich ignoriert). */
    public ServerLogic.Settings settingsFromJson(String json) {
        ServerLogic.Settings s = loadSettings();
        try {
            JSONObject in = json == null || json.isEmpty()
                    ? new JSONObject() : new JSONObject(json);
            if (in.has("enabled")) {
                s.enabled = in.optBoolean("enabled", s.enabled);
            }
            if (in.has("allowUpload")) {
                s.allowUpload = in.optBoolean("allowUpload",
                        s.allowUpload);
            }
            if (in.has("bootStart")) {
                s.bootStart = in.optBoolean("bootStart", s.bootStart);
            }
            if (in.has("networkMode")) {
                s.networkMode = in.optString("networkMode",
                        s.networkMode);
            } else if (in.has("allowHotspot")) {
                // Schalter „Auch über Hotspot/mobile Daten
                // erlauben“: an -> WLAN+Hotspot, aus -> nur WLAN.
                s.networkMode = in.optBoolean("allowHotspot", false)
                        ? "both" : "wifi";
            } else if (in.has("wifiOnly")) {
                s.networkMode = in.optBoolean("wifiOnly", true)
                        ? "wifi" : "both";
            }
            if (in.has("wakeLock")) {
                s.wakeLock = in.optBoolean("wakeLock", s.wakeLock);
            }
            if (in.has("lowBatteryStop")) {
                s.lowBatteryStop = in.optBoolean("lowBatteryStop",
                        s.lowBatteryStop);
            }
            if (in.has("autoOffHours")) {
                s.autoOffHours = in.optInt("autoOffHours",
                        s.autoOffHours);
            }
            if (in.has("lowBatteryPercent")) {
                s.lowBatteryPercent = in.optInt("lowBatteryPercent",
                        s.lowBatteryPercent);
            }
            // pinProtection absichtlich NICHT hier: Umschalten läuft
            // über setPinProtection() mit alter PIN.
        } catch (Exception ignored) { }
        return s.sanitized();
    }

    public static JSONObject settingsToJson(ServerLogic.Settings s)
            throws Exception {
        JSONObject out = new JSONObject();
        out.put("enabled", s.enabled);
        out.put("pinProtection", s.pinProtection);
        out.put("allowUpload", s.allowUpload);
        out.put("bootStart", s.bootStart);
        out.put("wifiOnly", s.wifiOnly);
        out.put("networkMode", s.networkMode);
        out.put("allowHotspot", s.allowHotspot);
        out.put("wakeLock", s.wakeLock);
        out.put("lowBatteryStop", s.lowBatteryStop);
        out.put("autoOffHours", s.autoOffHours);
        out.put("lowBatteryPercent", s.lowBatteryPercent);
        out.put("port", ServerLogic.PORT);
        return out;
    }

    /* ---------- PIN (nur Hash, Keystore-verschlüsselt) ---------- */

    public boolean hasPin() {
        String v = prefs.getString(P_PIN_RECORD, "");
        return v != null && !v.isEmpty();
    }

    private SecretKey keystoreKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS,
                    null)).getSecretKey();
        }
        KeyGenerator gen = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT
                        | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(
                        KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return gen.generateKey();
    }

    /** Entschlüsselter Hash-Datensatz oder null (keine PIN / nicht
     *  lesbar). Verlässt diese Klasse nie Richtung Oberfläche/Web. */
    private String pinRecord() {
        try {
            String enc = prefs.getString(P_PIN_RECORD, "");
            if (enc == null || enc.isEmpty()) return null;
            return HaStore.decryptWith(keystoreKey(),
                    Base64.decode(enc, Base64.NO_WRAP));
        } catch (Exception e) {
            return null;
        }
    }

    public boolean verifyPin(String pin) {
        String record = pinRecord();
        return record != null
                && ServerLogic.verifyPinRecord(pin, record);
    }

    /**
     * PIN setzen/ändern. Ist schon eine PIN da, muss die alte
     * stimmen. Liefert null (ok) oder deutschen Fehlertext. Nach
     * Änderung sind alle Web-Sitzungen ungültig (LocalHttpServer
     * prüft das über pinChangedAt bzw. Service-Neustart der
     * Sitzungen – hier wird der Zeitstempel festgehalten).
     */
    public String setPin(String oldPin, String newPin) {
        String formatError = ServerLogic.pinFormatError(newPin);
        if (formatError != null) return formatError;
        if (hasPin()) {
            if (pinRecord() == null) {
                return "Die gespeicherte PIN ist auf diesem Handy "
                        + "nicht mehr lesbar (Keystore). Der Server "
                        + "bleibt zum Schutz aus; bitte in der App "
                        + "melden, statt dass er ohne PIN startet.";
            }
            if (!verifyPin(oldPin)) {
                return "Die alte PIN stimmt nicht.";
            }
        }
        try {
            String record = ServerLogic.hashPinRecord(newPin);
            byte[] blob = HaStore.encryptWith(keystoreKey(), record);
            prefs.edit()
                    .putString(P_PIN_RECORD, Base64.encodeToString(
                            blob, Base64.NO_WRAP))
                    .putLong("pin_changed_at",
                            System.currentTimeMillis())
                    .apply();
            return null;
        } catch (Exception e) {
            return "Die PIN konnte auf diesem Handy nicht sicher "
                    + "gespeichert werden (Keystore). Es wurde "
                    + "nichts gespeichert.";
        }
    }

    public long pinChangedAt() {
        return prefs.getLong("pin_changed_at", 0);
    }

    /**
     * PIN ist immer Pflicht und kann nicht ausgestellt werden.
     * Einschalten speichert nur den Pflicht-Zustand; ohne
     * gesetzte PIN bleibt der Start blockiert.
     */
    public String setPinProtection(boolean enabled, String pin) {
        if (!enabled) {
            return "PIN ist Pflicht und kann nicht ausgestellt "
                    + "werden.";
        }
        ServerLogic.Settings s = loadSettings();
        s.pinProtection = true;
        saveSettings(s);
        return null;
    }

    /* ---------- Laufzeit-Status (für Einstellungen + Meldung) --- */

    public void setRuntime(String state, String address,
                           String message, long startedAtMs) {
        SharedPreferences.Editor ed = prefs.edit();
        ed.putString(P_STATE, state == null ? STATE_OFF : state);
        ed.putString(P_ADDRESS, address == null ? "" : address);
        ed.putString(P_MESSAGE, ServerLogic.scrubSecrets(
                message == null ? "" : message));
        if (startedAtMs > 0) ed.putLong(P_STARTED_AT, startedAtMs);
        if (STATE_OFF.equals(state)) ed.putLong(P_STARTED_AT, 0);
        ed.apply();
    }

    public String runtimeState() {
        String v = prefs.getString(P_STATE, STATE_OFF);
        return v == null ? STATE_OFF : v;
    }

    public String runtimeAddress() {
        String v = prefs.getString(P_ADDRESS, "");
        return v == null ? "" : v;
    }

    public String runtimeMessage() {
        String v = prefs.getString(P_MESSAGE, "");
        return v == null ? "" : v;
    }

    public void setRuntimeKind(String kind) {
        prefs.edit().putString(P_KIND, kind == null ? "" : kind)
                .apply();
    }

    public String runtimeKind() {
        String v = prefs.getString(P_KIND, "");
        return v == null ? "" : v;
    }

    public long runtimeStartedAt() {
        return prefs.getLong(P_STARTED_AT, 0);
    }

    public boolean batteryExemptionGranted() {
        try {
            PowerManager pm = (PowerManager) context
                    .getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(
                    context.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Status für die Einstellungen-Oberfläche als JSON. Enthält
     * Einstellungen, Adresse und Zustände – niemals PIN, Hash,
     * Token oder Zugangsdaten.
     */
    public String statusJson(String error) {
        try {
            ServerLogic.Settings s = loadSettings();
            boolean running = LocalServerService.isRunning();
            String state = runtimeState();
            if (!running && (STATE_RUNNING.equals(state)
                    || STATE_WAITING.equals(state))) {
                // Prozess war weg (Android/Xiaomi hat ihn beendet):
                // ehrlich „aus“ anzeigen statt veraltet „läuft“.
                state = STATE_OFF;
            }
            JSONObject out = new JSONObject();
            out.put("ok", error == null);
            if (error != null) out.put("error", error);
            out.put("settings", settingsToJson(s));
            out.put("hasPin", hasPin());
            out.put("running", running);
            out.put("state", state);
            String address = running ? runtimeAddress() : "";
            out.put("address", address);
            out.put("url", address.isEmpty() ? ""
                    : "http://" + address + ":" + ServerLogic.PORT);
            out.put("message", runtimeMessage());
            out.put("networkKind", running ? runtimeKind() : "");
            out.put("startedAt", running ? runtimeStartedAt() : 0);
            out.put("batteryExemption", batteryExemptionGranted());
            out.put("notificationsAllowed",
                    HaClient.notificationsAllowed(context));
            out.put("pendingImports", pendingImportCount());
            return out.toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"Server-Status konnte "
                    + "nicht gelesen werden.\"}";
        }
    }

    /* ---------- Ordner (wie vorhandene Import-Mechanik) ---------- */

    public File importsDir() {
        File dir = new File(context.getFilesDir(), "imports");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    public File gcodeDir() {
        File dir = new File(context.getFilesDir(), "gcode");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File serverDir() {
        File dir = new File(context.getFilesDir(), "server");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /* ---------- Upload-Warteschlange für die Bibliothek ----------
       Der Web-Upload legt die Datei schon im Import-Ordner ab
       (internalName wie beim App-Import). Die Metadaten (Name,
       Ordner „Importiert“) pflegt die Oberfläche in localStorage;
       sie holt diese Warteschlange beim Start/Routenwechsel ab
       (server.js drainPendingServerImports, Hook im Bericht). */

    private File pendingFile() {
        return new File(serverDir(), "pending_imports.json");
    }

    public synchronized void appendPendingImport(String id,
            String name, String format, long size,
            String internalName) {
        try {
            JSONArray arr = readPending();
            JSONObject entry = new JSONObject();
            entry.put("id", id);
            entry.put("name", name);
            entry.put("format", format);
            entry.put("size", size);
            entry.put("internalName", internalName);
            entry.put("importedAt", System.currentTimeMillis());
            entry.put("source", "server");
            arr.put(entry);
            writeText(pendingFile(), arr.toString());
        } catch (Exception ignored) { }
    }

    private JSONArray readPending() {
        try {
            String text = readText(pendingFile());
            return text.isEmpty() ? new JSONArray()
                    : new JSONArray(text);
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public synchronized int pendingImportCount() {
        return readPending().length();
    }

    /** Warteschlange abholen und leeren (JSON-Array als Text). */
    public synchronized String drainPendingImportsJson() {
        JSONArray arr = readPending();
        try {
            writeText(pendingFile(), "[]");
        } catch (Exception ignored) { }
        return arr.toString();
    }

    /* ---------- Bibliotheks-Metadaten-Spiegel ----------
       Ordner/Tags/Notizen eigener Dateien stehen nur im
       localStorage der Oberfläche. server.js spiegelt sie hierher
       (Hook), damit die Web-Bibliothek echte Namen/Ordner zeigt.
       Nur Allowlist-Felder werden übernommen, keine Tokens. */

    private File libraryMetaFile() {
        return new File(serverDir(), "library_meta.json");
    }

    public synchronized void saveLibraryMeta(String json) {
        try {
            if (json == null || json.length() > 2 * 1024 * 1024) {
                return;
            }
            JSONObject in = new JSONObject(json);
            JSONArray filesIn = in.optJSONArray("files");
            JSONArray filesOut = new JSONArray();
            if (filesIn != null) {
                for (int i = 0; i < filesIn.length()
                        && i < 2000; i++) {
                    JSONObject f = filesIn.optJSONObject(i);
                    if (f == null) continue;
                    String internalName = f.optString(
                            "internalName", "");
                    if (!ServerLogic.isSafeFileName(internalName)) {
                        continue;
                    }
                    JSONObject clean = new JSONObject();
                    clean.put("internalName", internalName);
                    clean.put("name", clip(f.optString("name", ""),
                            160));
                    clean.put("folder", clip(
                            f.optString("folder", "Importiert"), 80));
                    JSONArray tagsIn = f.optJSONArray("tags");
                    JSONArray tagsOut = new JSONArray();
                    if (tagsIn != null) {
                        for (int j = 0; j < tagsIn.length()
                                && j < 12; j++) {
                            tagsOut.put(clip(tagsIn.optString(j, ""),
                                    40));
                        }
                    }
                    clean.put("tags", tagsOut);
                    clean.put("note", clip(f.optString("note", ""),
                            500));
                    clean.put("favorite",
                            f.optBoolean("favorite", false));
                    filesOut.put(clean);
                }
            }
            JSONObject out = new JSONObject();
            out.put("files", filesOut);
            /* Favoriten/G-Code-Meta/Sync-Stand erhalten (früher
               verworfen): nur bereinigt, nie Secrets. */
            if (in.optJSONObject("favorites") != null) {
                out.put("favorites", SyncLogic.sanitize(
                        in.optJSONObject("favorites")));
            }
            if (in.optJSONArray("gcodes") != null) {
                out.put("gcodes", SyncLogic.sanitize(
                        in.optJSONArray("gcodes")));
            }
            if (in.optJSONObject("sync") != null) {
                out.put("sync", SyncLogic.sanitize(
                        in.optJSONObject("sync")));
            }
            writeText(libraryMetaFile(), out.toString());
        } catch (Exception ignored) { }
    }

    /** Gespiegelte Metadaten oder leeres Objekt. */
    public synchronized JSONObject libraryMeta() {
        try {
            String text = readText(libraryMetaFile());
            return text.isEmpty() ? new JSONObject()
                    : new JSONObject(text);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /* ---------- Sync: Geräte-ID + eingehende Metadaten ---------- */

    /** Stabile, zufällige Geräte-ID fürs Sync-Manifest. */
    public synchronized String syncDeviceId() {
        String id = prefs.getString("sync_device_id", "");
        if (id == null || id.isEmpty()) {
            id = "dw-" + Long.toString(System.currentTimeMillis(), 36)
                    + Integer.toString((int) (Math.random()
                            * 1679616), 36);
            prefs.edit().putString("sync_device_id", id).apply();
        }
        return id;
    }

    private File pendingSyncFile() {
        return new File(serverDir(), "pending_sync.json");
    }

    /** Eingehende Sync-Metadaten/Einstellungen/Profile ablegen;
     *  die Oberfläche übernimmt sie beim nächsten Öffnen
     *  (Zusammenführen statt Löschen, siehe server.js). */
    public synchronized void appendPendingSync(JSONObject entry) {
        try {
            String text = readText(pendingSyncFile());
            JSONArray arr = text.isEmpty() ? new JSONArray()
                    : new JSONArray(text);
            JSONObject clean = new JSONObject();
            clean.put("kind", clip(entry.optString("kind", ""), 20));
            clean.put("action", clip(
                    entry.optString("action", "skip"), 20));
            clean.put("data", SyncLogic.sanitize(
                    entry.optJSONObject("data")));
            clean.put("receivedAt", System.currentTimeMillis());
            arr.put(clean);
            while (arr.length() > 20) arr.remove(0);
            writeText(pendingSyncFile(), arr.toString());
        } catch (Exception ignored) { }
    }

    public synchronized String drainPendingSyncJson() {
        try {
            String text = readText(pendingSyncFile());
            writeText(pendingSyncFile(), "[]");
            return text.isEmpty() ? "[]" : text;
        } catch (Exception e) {
            return "[]";
        }
    }

    private static String clip(String s, int max) {
        if (s == null) return "";
        String clean = ServerLogic.scrubSecrets(s);
        return clean.length() > max ? clean.substring(0, max) : clean;
    }

    private static String readText(File file) {
        try {
            if (!file.isFile() || file.length() > 4 * 1024 * 1024) {
                return "";
            }
            byte[] buf = new byte[(int) file.length()];
            try (FileInputStream in = new FileInputStream(file)) {
                int off = 0;
                int n;
                while (off < buf.length
                        && (n = in.read(buf, off, buf.length - off))
                                > 0) {
                    off += n;
                }
                return new String(buf, 0, off, StandardCharsets.UTF_8);
            }
        } catch (Exception e) {
            return "";
        }
    }

    private static void writeText(File file, String text)
            throws Exception {
        File tmp = new File(file.getParentFile(),
                file.getName() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
        if (!tmp.renameTo(file)) {
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            tmp.delete();
        }
    }
}
