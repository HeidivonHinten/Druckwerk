package de.oskar.druckarchiv;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;

/** Brücke zwischen der Web-Oberfläche und Android (Dateien lesen/teilen). */
public class Bridge implements Runnable, Slicer.Callback {
    private final MainActivity activity;

    public Bridge(MainActivity activity) {
        this.activity = activity;
    }

    private String sharePath;
    private String shareName;
    private String gcodeSource;
    private String shareTextContent;

    /** Importierte Datei sicher im internen Import-Ordner auflösen.
     *  internalName ist nur ein Dateiname, kein Pfad. */
    private File importedFile(String internalName) throws Exception {
        if (internalName == null
                || !internalName.matches("[A-Za-z0-9._-]+")
                || internalName.contains("..")) {
            throw new IllegalArgumentException("Ungültiger Dateiname");
        }
        File root = activity.importsDir().getCanonicalFile();
        File f = new File(root, internalName).getCanonicalFile();
        if (!f.getPath().startsWith(root.getPath() + File.separator)) {
            throw new IllegalArgumentException("Ungültiger Dateiname");
        }
        return f;
    }

    /** Eigene Datei (STL/3MF/G-Code) über die Dateiauswahl importieren.
     *  Ergebnis per window.__fileImported(json). Keine Berechtigung. */
    @JavascriptInterface
    public void pickImportFile() {
        activity.runOnUiThread(new PickTask(activity, PickTask.IMPORT));
    }

    /** Sicherungsdatei auswählen; Ergebnis per
     *  window.__backupPicked(name, text, error). */
    @JavascriptInterface
    public void pickBackupFile() {
        activity.runOnUiThread(new PickTask(activity, PickTask.BACKUP));
    }

    private static class PickTask implements Runnable {
        static final int IMPORT = 1;
        static final int BACKUP = 2;
        private final MainActivity activity;
        private final int kind;
        PickTask(MainActivity activity, int kind) {
            this.activity = activity;
            this.kind = kind;
        }
        @Override public void run() {
            if (kind == IMPORT) activity.pickImportFile();
            else activity.pickBackupFile();
        }
    }

    /** Importierte Datei als Base64 lesen (3D-Vorschau, Etappe B). */
    @JavascriptInterface
    public String readImportedFile(String internalName) {
        try {
            File f = importedFile(internalName);
            if (!f.isFile()) return "";
            return Base64.encodeToString(
                    java.nio.file.Files.readAllBytes(f.toPath()),
                    Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    /** Textausschnitt einer importierten Datei: Anfang + Ende
     *  (G-Code-Metadaten stehen an beiden Stellen). */
    @JavascriptInterface
    public String readImportedText(String internalName) {
        try {
            File f = importedFile(internalName);
            if (!f.isFile()) return "";
            long len = f.length();
            int headMax = 128 * 1024;
            int tailMax = 384 * 1024;
            try (java.io.RandomAccessFile raf =
                    new java.io.RandomAccessFile(f, "r")) {
                if (len <= headMax + tailMax) {
                    byte[] all = new byte[(int) len];
                    raf.readFully(all);
                    return new String(all, "UTF-8");
                }
                byte[] head = new byte[headMax];
                raf.readFully(head);
                byte[] tail = new byte[tailMax];
                raf.seek(len - tailMax);
                raf.readFully(tail);
                return new String(head, "UTF-8")
                        + "\n; ... [Mitte ausgelassen] ...\n"
                        + new String(tail, "UTF-8");
            }
        } catch (Exception e) {
            return "";
        }
    }

    /** Häppchen einer importierten Datei als Base64 (Etappe B:
     *  G-Code-Vorschau großer Dateien ohne Einfrieren). */
    @JavascriptInterface
    public String readImportedChunk(String internalName, int offset,
                                    int length) {
        try {
            return readChunkBase64(importedFile(internalName),
                    offset, length);
        } catch (Exception e) {
            return "";
        }
    }

    /** Größe einer gesliceten G-Code-Datei in Bytes (Etappe B/C). */
    @JavascriptInterface
    public long gcodeFileSize(String path) {
        try {
            File f = gcodeFile(path);
            return f.isFile() ? f.length() : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    /** Häppchen einer gesliceten G-Code-Datei als Base64.
     *  Nur Dateien aus filesDir/gcode (Etappe B Vorschau,
     *  Etappe C HA-Brücke liest damit den gesliceten G-Code). */
    @JavascriptInterface
    public String readGcodeChunk(String path, int offset, int length) {
        try {
            return readChunkBase64(gcodeFile(path), offset, length);
        } catch (Exception e) {
            return "";
        }
    }

    private File gcodeFile(String path) throws Exception {
        File root = new File(activity.getFilesDir(), "gcode")
                .getCanonicalFile();
        File f = new File(path).getCanonicalFile();
        if (!f.getPath().startsWith(root.getPath() + File.separator)) {
            throw new IllegalArgumentException("Ungültige Datei");
        }
        return f;
    }

    private static String readChunkBase64(File f, int offset,
                                          int length) throws Exception {
        if (!f.isFile() || offset < 0 || offset >= f.length()) return "";
        int len = (int) Math.min(Math.max(1, length),
                Math.min(1024 * 1024, f.length() - offset));
        byte[] buf = new byte[len];
        try (java.io.RandomAccessFile raf =
                new java.io.RandomAccessFile(f, "r")) {
            raf.seek(offset);
            raf.readFully(buf);
        }
        return Base64.encodeToString(buf, Base64.NO_WRAP);
    }

    /**
     * Zusammengeführte Druckplatten-STL (Base64 aus der Oberfläche)
     * im Import-Ordner ablegen, damit der normale Slicer-Ablauf sie
     * über imports/<internalName> slicen kann. Ältere Platten-
     * Dateien werden aufgeräumt (neueste 3 bleiben).
     * Ergebnis: JSON {internalName, size} oder {error}.
     */
    @JavascriptInterface
    public String savePlateModel(String base64Stl, String name) {
        try {
            if (base64Stl == null
                    || base64Stl.length() > 128 * 1024 * 1024) {
                return "{\"error\":\"Platten-Datei zu groß.\"}";
            }
            byte[] bytes = Base64.decode(base64Stl, Base64.DEFAULT);
            if (bytes.length < 84 || bytes.length > 96 * 1024 * 1024) {
                return "{\"error\":\"Platten-Datei ungültig.\"}";
            }
            File dir = activity.importsDir();
            dir.mkdirs();
            String internalName = "plate_" + System.currentTimeMillis()
                    + ".stl";
            File out = new File(dir, internalName);
            try (FileOutputStream fos = new FileOutputStream(out)) {
                fos.write(bytes);
            }
            File[] plates = dir.listFiles(
                    (d, n) -> n.startsWith("plate_") && n.endsWith(".stl"));
            if (plates != null && plates.length > 3) {
                java.util.Arrays.sort(plates,
                        (a, b) -> Long.compare(b.lastModified(),
                                a.lastModified()));
                for (int i = 3; i < plates.length; i++) plates[i].delete();
            }
            return "{\"internalName\":\"" + internalName
                    + "\",\"size\":" + bytes.length + "}";
        } catch (Exception e) {
            return "{\"error\":\"Platten-Datei konnte nicht "
                    + "gespeichert werden.\"}";
        }
    }

    @JavascriptInterface
    public boolean importedFileExists(String internalName) {
        try {
            return importedFile(internalName).isFile();
        } catch (Exception e) {
            return false;
        }
    }

    /** Importierte Datei + Vorschaubild löschen. */
    @JavascriptInterface
    public boolean deleteImportedFile(String internalName) {
        try {
            File f = importedFile(internalName);
            boolean ok = !f.exists() || f.delete();
            String id = internalName.split("_", 2)[0];
            if (id.matches("[A-Za-z0-9]+")) {
                new File(activity.importsDir(), id + ".thumb.jpg").delete();
            }
            return ok;
        } catch (Exception e) {
            return false;
        }
    }

    /** Erzeugtes Vorschaubild (JPEG, Base64) lokal ablegen. */
    @JavascriptInterface
    public void saveImportedThumb(String id, String base64Jpeg) {
        try {
            if (id == null || !id.matches("[A-Za-z0-9]+")
                    || base64Jpeg == null
                    || base64Jpeg.length() > 700000) return;
            byte[] bytes = Base64.decode(base64Jpeg, Base64.DEFAULT);
            if (bytes.length > 512 * 1024) return;
            File out = new File(activity.importsDir(), id + ".thumb.jpg");
            try (FileOutputStream fos = new FileOutputStream(out)) {
                fos.write(bytes);
            }
        } catch (Exception ignored) { }
    }

    /** Vorschaubild als Data-URL oder leerer String. */
    @JavascriptInterface
    public String readImportedThumb(String id) {
        try {
            if (id == null || !id.matches("[A-Za-z0-9]+")) return "";
            File f = new File(activity.importsDir(), id + ".thumb.jpg");
            if (!f.isFile()) return "";
            return "data:image/jpeg;base64," + Base64.encodeToString(
                    java.nio.file.Files.readAllBytes(f.toPath()),
                    Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    /** Textdatei teilen/speichern (Sicherung als JSON). */
    @JavascriptInterface
    public void shareText(String name, String text) {
        sharePath = null;
        shareName = name;
        gcodeSource = null;
        shareTextContent = text;
        activity.runOnUiThread(this);
    }

    @JavascriptInterface
    public String readModel(String path) {
        try {
            return Base64.encodeToString(activity.readAsset(path), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    @JavascriptInterface
    public void shareModel(String path, String name) {
        sharePath = path;
        shareName = name;
        gcodeSource = null;
        shareTextContent = null;
        activity.runOnUiThread(this);
    }

    /** Slicen mit der eingebauten Engine; Ergebnis per JS-Callback.
     *  Nur des Nutzers Anycubic-Drucker (s1/k3v2/i3) sind erlaubt. */
    @JavascriptInterface
    public void sliceModel(String path, String name, String settingsJson) {
        String printerKey = "";
        try {
            printerKey = new org.json.JSONObject(
                    settingsJson == null ? "{}" : settingsJson)
                    .optString("printer", "");
        } catch (Exception ignored) {
        }
        if (!printerKey.isEmpty()
                && !"s1".equals(printerKey)
                && !"k3v2".equals(printerKey)
                && !"i3".equals(printerKey)) {
            activity.sliceDone("{\"error\":"
                    + org.json.JSONObject.quote(
                            "DruckWerk ist nur für deine Anycubic-"
                            + "Drucker eingerichtet (Kobra S1 Combo, "
                            + "Kobra 3 V2, i3 Mega S als Profil). "
                            + "Bitte einen davon im Slicer wählen.")
                    + "}");
            return;
        }
        activity.slicer().slice(path, name, settingsJson, this);
    }

    /* ---------- Lokaler Server (standardmäßig aus) ---------- */

    private ServerStore serverStore() {
        return new ServerStore(activity);
    }

    @JavascriptInterface
    public String serverConfig() {
        return serverStore().statusJson(null);
    }

    @JavascriptInterface
    public String serverSaveSettings(String json) {
        ServerStore store = serverStore();
        store.saveSettings(store.settingsFromJson(json));
        LocalServerService.syncWithSettings(activity);
        return store.statusJson(null);
    }

    @JavascriptInterface
    public String serverSetPin(String oldPin, String newPin) {
        ServerStore store = serverStore();
        return store.statusJson(store.setPin(oldPin, newPin));
    }

    @JavascriptInterface
    public String serverSetPinProtection(boolean enabled, String pin) {
        ServerStore store = serverStore();
        return store.statusJson(
                store.setPinProtection(enabled, pin));
    }

    @JavascriptInterface
    public String serverPendingImports() {
        return serverStore().drainPendingImportsJson();
    }

    @JavascriptInterface
    public void serverMirrorLibraryMeta(String json) {
        serverStore().saveLibraryMeta(json);
    }

    @JavascriptInterface
    public String serverPendingSync() {
        return serverStore().drainPendingSyncJson();
    }

    /* ---------- Lokaler Sync (PIN nur durchreichen) ----------
       Adresse+PIN kommen aus der Oberfläche, werden hier nur
       für diesen einen Vorgang benutzt und nie gespeichert
       oder geloggt. Ergebnis per __syncResult(id, json),
       Fortschritt per __syncProgress(json). */

    private final SyncClient syncClient = new SyncClient();
    private final java.util.concurrent.ExecutorService syncExecutor =
            java.util.concurrent.Executors.newSingleThreadExecutor();

    @JavascriptInterface
    public void syncCancel() {
        syncClient.cancel();
    }

    @JavascriptInterface
    public void syncLocalManifest(final String id) {
        syncExecutor.execute(new Runnable() {
            @Override public void run() {
                try {
                    ServerStore store = serverStore();
                    org.json.JSONObject manifest =
                            SyncLogic.buildManifest(
                                    store.importsDir(),
                                    store.gcodeDir(),
                                    store.libraryMeta(),
                                    store.syncDeviceId(),
                                    "Dieses Gerät",
                                    System.currentTimeMillis());
                    org.json.JSONObject out =
                            new org.json.JSONObject();
                    out.put("ok", true);
                    out.put("manifest", manifest);
                    activity.syncResult(id, out.toString());
                } catch (Exception e) {
                    activity.syncResult(id, syncErrorJson(e));
                }
            }
        });
    }

    @JavascriptInterface
    public void syncRemoteManifest(final String id,
            final String address, final String pin) {
        syncExecutor.execute(new Runnable() {
            @Override public void run() {
                try {
                    org.json.JSONObject manifest =
                            syncClient.fetchManifest(address, pin);
                    org.json.JSONObject out =
                            new org.json.JSONObject();
                    out.put("ok", true);
                    out.put("manifest", manifest);
                    activity.syncResult(id, out.toString());
                } catch (Exception e) {
                    activity.syncResult(id, syncErrorJson(e));
                }
            }
        });
    }

    @JavascriptInterface
    public void syncApply(final String id, final String address,
            final String pin, final String planJson) {
        syncExecutor.execute(new Runnable() {
            @Override public void run() {
                try {
                    final ServerStore store = serverStore();
                    org.json.JSONObject plan =
                            new org.json.JSONObject(
                                    planJson == null ? "{}" : planJson);
                    org.json.JSONObject result = syncClient.apply(
                            address, pin, plan, store.importsDir(),
                            store.gcodeDir(),
                            new SyncClient.PendingImports() {
                                @Override public void append(
                                        String pid, String name,
                                        String format, long size,
                                        String internalName) {
                                    store.appendPendingImport(pid,
                                            name, format, size,
                                            internalName);
                                }
                            },
                            new SyncClient.Progress() {
                                @Override public void onProgress(
                                        int done, int total,
                                        String label) {
                                    try {
                                        org.json.JSONObject p =
                                                new org.json.JSONObject();
                                        p.put("done", done);
                                        p.put("total", total);
                                        p.put("label", label);
                                        activity.syncProgress(
                                                p.toString());
                                    } catch (Exception ignored) { }
                                }
                            });
                    result.put("ok", result.optBoolean("ok", false));
                    activity.syncResult(id, result.toString());
                } catch (Exception e) {
                    activity.syncResult(id, syncErrorJson(e));
                }
            }
        });
    }

    private static String syncErrorJson(Exception e) {
        try {
            org.json.JSONObject out = new org.json.JSONObject();
            out.put("ok", false);
            String message = e.getMessage();
            out.put("error", ServerLogic.scrubSecrets(
                    message == null || message.isEmpty()
                            ? "Sync hat nicht geklappt. Adresse, "
                                    + "PIN und Server am anderen "
                                    + "Gerät prüfen."
                            : message));
            return out.toString();
        } catch (Exception ignored) {
            return "{\"ok\":false,\"error\":\"Sync hat nicht "
                    + "geklappt.\"}";
        }
    }

    @JavascriptInterface
    public void serverRequestBatteryExemption() {
        activity.requestBatteryExemption();
    }

    @Override
    public void onProgress(int percent, String text) {
        activity.sliceProgress(percent, text);
    }

    @Override
    public void onDone(String resultJson) {
        activity.sliceDone(resultJson);
    }

    /**
     * Offizielle Anycubic-Cloud-Seite im Browser öffnen. Nutzer meldet
     * sich dort selbst an; die App speichert keine Cloud-Zugangsdaten
     * und enthält kein Anycubic-App-Secret.
     */
    @JavascriptInterface
    public void openAnycubicCloud() {
        activity.runOnUiThread(new CloudTask(activity));
    }

    private static class CloudTask implements Runnable {
        private final MainActivity activity;
        CloudTask(MainActivity activity) { this.activity = activity; }
        @Override public void run() {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW,
                        Uri.parse("https://cloud-universe.anycubic.com/file"));
                activity.startActivity(intent);
            } catch (Exception e) {
                Toast.makeText(activity,
                        "Browser konnte nicht geöffnet werden.",
                        Toast.LENGTH_SHORT).show();
            }
        }
    }

    /**
     * Offizielle Modell-Plattform im Browser öffnen (Link-Reiter
     * „Modelle finden“).  Nur https (Plattformen und eigene Links des
     * Nutzers), niemals file:/javascript: oder andere Schemata.
     */
    @JavascriptInterface
    public void openExternalUrl(final String url) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Uri uri = Uri.parse(url == null ? "" : url);
                    String host = uri.getHost() == null ? ""
                            : uri.getHost().toLowerCase(java.util.Locale.ROOT);
                    boolean allowed = "https".equals(uri.getScheme())
                            && host.length() > 0;
                    if (!allowed) throw new IllegalArgumentException(
                            "Adresse nicht erlaubt");
                    activity.startActivity(
                            new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e) {
                    Toast.makeText(activity,
                            "Browser konnte nicht geöffnet werden.",
                            Toast.LENGTH_SHORT).show();
                }
            }
        });
    }

    @JavascriptInterface
    public void openPlatformBrowser(final String platform,
            final String name, final String url) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                Class<?> cls = PlatformBrowserActivity
                        .activityClassFor(platform);
                if (cls == null || !PlatformBrowserActivity
                        .isAllowedInitialUrl(platform, url)) {
                    Toast.makeText(activity, "Adresse nicht erlaubt.",
                            Toast.LENGTH_SHORT).show();
                    return;
                }
                Intent intent = new Intent(activity, cls);
                intent.putExtra(PlatformBrowserActivity.EXTRA_PLATFORM,
                        platform);
                intent.putExtra(PlatformBrowserActivity.EXTRA_NAME, name);
                intent.putExtra(PlatformBrowserActivity.EXTRA_URL, url);
                activity.startActivity(intent);
            }
        });
    }

    /* Sitzung im eigenen Plattform-Prozess löschen, damit nur
       diese Plattform getroffen wird. */
    @JavascriptInterface
    public void clearPlatformSession(final String platform,
            final String name) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                Class<?> cls = PlatformBrowserActivity
                        .activityClassFor(platform);
                if (cls == null) {
                    Toast.makeText(activity,
                            "Plattform nicht bekannt.",
                            Toast.LENGTH_SHORT).show();
                    return;
                }
                Intent intent = new Intent(activity, cls);
                intent.putExtra(PlatformBrowserActivity.EXTRA_PLATFORM,
                        platform);
                intent.putExtra(PlatformBrowserActivity.EXTRA_NAME, name);
                intent.putExtra(PlatformBrowserActivity.EXTRA_URL,
                        PlatformBrowserActivity.homeUrlFor(platform));
                intent.putExtra(PlatformBrowserActivity.EXTRA_CLEAR, true);
                activity.startActivity(intent);
            }
        });
    }

    /**
     * Printables direkt durchsuchen (öffentliche GraphQL-API,
     * kein Konto, kein Scraping). Ergebnis per
     * window.__findPrintables(json). Andere Plattformen haben
     * keine freie API ohne eigenen Schlüssel und laufen ehrlich
     * über die offizielle Seite im Browser.
     */
    @JavascriptInterface
    public void printablesSearch(final String query) {
        final String q = query == null ? "" : query.trim();
        new Thread(new Runnable() {
            @Override public void run() {
                String out;
                try {
                    if (q.length() == 0 || q.length() > 120) {
                        throw new IllegalArgumentException(
                                "Bitte Suchbegriff eingeben.");
                    }
                    org.json.JSONObject vars = new org.json.JSONObject();
                    vars.put("q", q);
                    vars.put("limit", 24);
                    org.json.JSONObject body = new org.json.JSONObject();
                    body.put("query",
                        "query($q:String!,$limit:Int){"
                        + "searchPrints2(query:$q,limit:$limit){items{"
                        + "id name downloadCount likesCount datePublished "
                        + "user{publicUsername} license{name} "
                        + "image{filePath} category{name}}}}");
                    body.put("variables", vars);
                    java.net.HttpURLConnection conn =
                        (java.net.HttpURLConnection) new java.net.URL(
                            "https://api.printables.com/graphql/")
                            .openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(12000);
                    conn.setReadTimeout(20000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type",
                            "application/json");
                    conn.setRequestProperty("User-Agent",
                            "DruckWerk/2.5.3 (Android)");
                    byte[] payload = body.toString().getBytes("UTF-8");
                    java.io.OutputStream os = conn.getOutputStream();
                    os.write(payload);
                    os.close();
                    int code = conn.getResponseCode();
                    java.io.InputStream in = code >= 200 && code < 300
                            ? conn.getInputStream()
                            : conn.getErrorStream();
                    StringBuilder sb = new StringBuilder();
                    if (in != null) {
                        java.io.BufferedReader br =
                            new java.io.BufferedReader(
                                new java.io.InputStreamReader(in, "UTF-8"));
                        char[] buf = new char[8192];
                        int n;
                        while ((n = br.read(buf)) > 0
                                && sb.length() < 2000000) {
                            sb.append(buf, 0, n);
                        }
                        br.close();
                    }
                    if (code < 200 || code >= 300) {
                        throw new IllegalStateException(
                            "Printables antwortet gerade nicht ("
                            + code + ").");
                    }
                    out = sb.toString();
                } catch (Exception e) {
                    try {
                        org.json.JSONObject err =
                            new org.json.JSONObject();
                        err.put("error", e.getMessage() == null
                                ? "Suche fehlgeschlagen."
                                : e.getMessage());
                        out = err.toString();
                    } catch (Exception ignored) {
                        out = "{\"error\":\"Suche fehlgeschlagen.\"}";
                    }
                }
                activity.findPrintablesDone(out);
            }
        }, "druckwerk-printables").start();
    }

    /** Status-/Navigationsleiste ans Design anpassen. */
    @JavascriptInterface
    public void setDarkMode(final boolean dark) {
        activity.runOnUiThread(new DarkModeTask(activity, dark));
    }

    private static class DarkModeTask implements Runnable {
        private final MainActivity activity;
        private final boolean dark;
        DarkModeTask(MainActivity activity, boolean dark) {
            this.activity = activity;
            this.dark = dark;
        }
        @Override public void run() { activity.setDarkMode(dark); }
    }

    /** Drucker-Status lokal per LAN abfragen. */
    @JavascriptInterface
    public void lanRefresh(String printerKey, String ip) {
        activity.lanClient().refresh(printerKey, ip);
    }

    /**
     * Geslicete G-Code-Datei per LAN an den Drucker hochladen.
     * Startet NICHT automatisch: Der Druckstart ist ein eigener
     * Schritt mit Sicherheitsabfrage in der Oberfläche.
     */
    @JavascriptInterface
    public void lanUpload(String printerKey, String ip,
                          String gcodePath, String gcodeName) {
        activity.lanClient().upload(printerKey, ip, gcodePath, gcodeName);
    }

    @JavascriptInterface
    public void lanCancelUpload() {
        activity.lanClient().cancelUpload();
    }

    /**
     * Druck einer bereits hochgeladenen Datei starten. Wird von der
     * Oberfläche erst nach ausdrücklicher Sicherheitsbestätigung
     * aufgerufen.
     */
    @JavascriptInterface
    public void lanStartPrint(String printerKey, String ip,
                              String fileName, String aceSlot,
                              String material) {
        activity.lanClient().startPrint(printerKey, ip, fileName,
                aceSlot, material);
    }

    /** Pause/Fortsetzen/Abbrechen, je nach Bestätigung in der UI. */
    @JavascriptInterface
    public void lanControl(String printerKey, String ip, String action) {
        activity.lanClient().control(printerKey, ip, action);
    }

    /* ---------- Home-Assistant-Brücke (Etappe C) ----------
       Der Token wird hier nur entgegengenommen und sofort
       verschlüsselt abgelegt (HaStore/Keystore). Er wird nie an die
       Oberfläche zurückgegeben; alle HA-Aufrufe laufen in Java
       (HaClient), Ergebnis per window.__haResult(id, json). */

    /** Verbindung speichern; token leer = vorhandenen behalten.
     *  Liefert JSON {ok, error, configured, localUrl, remoteUrl}. */
    @JavascriptInterface
    public String haSave(String localUrl, String remoteUrl, String token) {
        String error = activity.haClient().store.save(
                localUrl, remoteUrl, token);
        return haConfigJson(error);
    }

    /** Nur Verbindungs-Info ohne Token: {configured, localUrl, remoteUrl,
     *  notificationsAllowed}. */
    @JavascriptInterface
    public String haConfig() {
        return haConfigJson(null);
    }

    private String haConfigJson(String error) {
        try {
            org.json.JSONObject out = new org.json.JSONObject();
            out.put("ok", error == null);
            if (error != null) out.put("error", error);
            out.put("configured", activity.haClient().store.isConfigured());
            out.put("localUrl", activity.haClient().store.localUrl());
            out.put("remoteUrl", activity.haClient().store.remoteUrl());
            out.put("notificationsAllowed",
                    HaClient.notificationsAllowed(activity));
            return out.toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"Hat nicht geklappt.\"}";
        }
    }

    /** Trennen: Token + Adressen + Hintergrund-Check löschen. */
    @JavascriptInterface
    public String haDisconnect() {
        HaWatchJobService.cancel(activity);
        activity.haClient().store.clear();
        return haConfigJson(null);
    }

    /** HA-Aufruf (Allowlist in HaClient): kind = test|states|services|discovery|
     *  camera|upload|callService. Antwort per __haResult(id, json). */
    @JavascriptInterface
    public void haRequest(String id, String kind, String payloadJson) {
        activity.haClient().request(id, kind, payloadJson);
    }

    /** Benachrichtigungs-Berechtigung anfragen – wird von der
     *  Oberfläche nur aufgerufen, wenn Nutzer Meldungen einschaltet.
     *  Ergebnis per window.__notificationPermission(granted). */
    @JavascriptInterface
    public void requestNotificationPermission() {
        activity.runOnUiThread(new NotifyTask(activity));
    }

    private static class NotifyTask implements Runnable {
        private final MainActivity activity;
        NotifyTask(MainActivity activity) { this.activity = activity; }
        @Override public void run() {
            activity.requestNotificationPermission();
        }
    }

    @JavascriptInterface
    public boolean notificationsAllowed() {
        return HaClient.notificationsAllowed(activity);
    }

    /** Meldung anzeigen (nur wenn Nutzer sie eingeschaltet hat und die
     *  Berechtigung da ist; sonst passiert nichts). */
    @JavascriptInterface
    public void showNotification(String title, String text, int id) {
        HaClient.showNotification(activity,
                title == null ? "Druckarchiv" : title,
                text == null ? "" : text, id);
    }

    /** Hintergrund-Check konfigurieren/starten/stoppen. configJson
     *  enthält nur Entitäten + letzten Zustand, nie den Token.
     *  enabled=false oder leer = stoppen. */
    @JavascriptInterface
    public void haWatchConfigure(String configJson) {
        try {
            org.json.JSONObject config = configJson == null
                    || configJson.isEmpty()
                    ? new org.json.JSONObject()
                    : new org.json.JSONObject(configJson);
            // Nur bekannte Felder übernehmen, nichts anderes speichern.
            org.json.JSONObject clean = new org.json.JSONObject();
            clean.put("enabled", config.optBoolean("enabled", false));
            clean.put("checks", 0);
            org.json.JSONArray printers = new org.json.JSONArray();
            org.json.JSONArray in = config.optJSONArray("printers");
            if (in != null) {
                for (int i = 0; i < in.length() && i < 4; i++) {
                    org.json.JSONObject p = in.optJSONObject(i);
                    if (p == null) continue;
                    String entity = p.optString("statusEntity", "");
                    if (!HaLogic.isEntityId(entity)) continue;
                    org.json.JSONObject q = new org.json.JSONObject();
                    q.put("key", p.optString("key", "").substring(0,
                            Math.min(20, p.optString("key", "").length())));
                    q.put("name", p.optString("name", "Drucker"));
                    q.put("statusEntity", entity);
                    q.put("lastClass", p.optString("lastClass", "unknown"));
                    q.put("historyId", p.optString("historyId", ""));
                    q.put("fileName", p.optString("fileName", ""));
                    printers.put(q);
                }
            }
            clean.put("printers", printers);
            // Meldungs-Filter (fertig/pausiert/fehler) aus den
            // Einstellungen, nur diese drei Schalter uebernehmen.
            org.json.JSONObject events = new org.json.JSONObject();
            org.json.JSONObject inEvents =
                    config.optJSONObject("notifyEvents");
            for (String ev : new String[] {"fertig", "pausiert",
                    "fehler"}) {
                events.put(ev, inEvents == null
                        || inEvents.optBoolean(ev, true));
            }
            clean.put("notifyEvents", events);
            activity.haClient().store.saveWatchConfig(clean.toString());
            if (clean.optBoolean("enabled") && printers.length() > 0) {
                HaWatchJobService.schedule(activity);
            } else {
                HaWatchJobService.cancel(activity);
            }
        } catch (Exception ignored) { }
    }

    /** Ereignisse des Hintergrund-Checks abholen (und leeren), damit
     *  die Oberfläche Verlauf/Status aktualisieren kann. */
    @JavascriptInterface
    public String haWatchEvents() {
        String events = activity.haClient().store.watchEvents();
        activity.haClient().store.saveWatchEvents("");
        return events == null || events.isEmpty() ? "[]" : events;
    }


    @JavascriptInterface
    public void cancelSlice() {
        activity.slicer().cancel();
    }

    /**
     * Profil-/G-Code-Datei aus Anycubic Slicer Next auswählen lassen.
     * Ergebnis kommt per window.__profileImported(name, text, error).
     * Es werden nur Slicer-Einstellungen gelesen, keine Zugangsdaten.
     */
    @JavascriptInterface
    public void pickProfileFile() {
        activity.runOnUiThread(new ProfilePickTask(activity));
    }

    private static class ProfilePickTask implements Runnable {
        private final MainActivity activity;
        ProfilePickTask(MainActivity activity) { this.activity = activity; }
        @Override public void run() { activity.pickProfileFile(); }
    }

    /** Erzeugte G-Code-Datei teilen/speichern. */
    @JavascriptInterface
    public void shareGcode(String path, String name) {
        sharePath = null;
        shareName = name;
        gcodeSource = path;
        shareTextContent = null;
        activity.runOnUiThread(this);
    }

    @Override
    public void run() {
        try {
            File dir = new File(activity.getCacheDir(), "shared");
            if (!dir.exists()) dir.mkdirs();
            String safeName = shareName.replaceAll("[^A-Za-z0-9._-]", "_");
            File out = new File(dir, safeName);
            byte[] bytes;
            if (shareTextContent != null) {
                bytes = shareTextContent.getBytes("UTF-8");
            } else if (sharePath != null
                    && sharePath.startsWith("imports/")) {
                // Importierte Datei aus dem internen Speicher
                File src = importedFile(sharePath.substring(8));
                if (!src.isFile()) {
                    throw new IllegalArgumentException("Datei fehlt");
                }
                bytes = java.nio.file.Files.readAllBytes(src.toPath());
            } else if (gcodeSource != null) {
                // Geslicete Datei liegt im App-Speicher, nicht in Assets.
                File src = new File(gcodeSource).getCanonicalFile();
                File root = new File(activity.getFilesDir(), "gcode")
                        .getCanonicalFile();
                if (!src.getPath().startsWith(root.getPath()
                        + File.separator) || !src.isFile()) {
                    throw new IllegalArgumentException("Ungültige Datei");
                }
                bytes = java.nio.file.Files.readAllBytes(src.toPath());
            } else {
                bytes = activity.readAsset(sharePath);
            }
            try (FileOutputStream fos = new FileOutputStream(out)) {
                fos.write(bytes);
            }
            Uri uri = new Uri.Builder()
                    .scheme("content")
                    .authority(ShareProvider.AUTHORITY)
                    .appendPath(safeName)
                    .build();
            Intent intent = new Intent(Intent.ACTION_SEND);
            intent.setType("application/octet-stream");
            intent.putExtra(Intent.EXTRA_STREAM, uri);
            intent.putExtra(Intent.EXTRA_SUBJECT, shareName);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(Intent.createChooser(intent, "Datei teilen"));
        } catch (Exception e) {
            Toast.makeText(activity,
                    "Teilen hat nicht geklappt.", Toast.LENGTH_SHORT).show();
        }
    }

}
