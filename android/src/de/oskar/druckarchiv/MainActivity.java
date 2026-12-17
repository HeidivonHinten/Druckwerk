package de.oskar.druckarchiv;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

public class MainActivity extends Activity {
    public static final String EXTRA_IMPORT_URI = "platform_import_uri";
    private WebView webView;
    /* WICHTIG: Keine Context-Nutzung in Feld-Initialisierern!
       Feld-Initialisierer laufen im Konstruktor, bevor Android
       attachBaseContext aufruft – getSharedPreferences() & Co.
       stürzen dann mit NullPointerException ab (genau der
       v2.1/v2.1.1-Startabsturz: HaStore -> HaClient ->
       MainActivity.<init>). Deshalb Lazy-Initialisierung bei
       erster Nutzung bzw. in onCreate mit gültigem Context. */
    private Slicer slicer;
    private LanClient lanClient;
    private HaClient haClient;

    synchronized Slicer slicer() {
        if (slicer == null) slicer = new Slicer(this);
        return slicer;
    }

    synchronized LanClient lanClient() {
        if (lanClient == null) lanClient = new LanClient(this);
        return lanClient;
    }

    synchronized HaClient haClient() {
        if (haClient == null) haClient = new HaClient(this);
        return haClient;
    }

    /* Absturz-Diagnose: letzten Fehler lokal speichern (nur
       Fehlerklasse, Meldung und Stacktrace der App, keine Tokens
       oder persönlichen Daten) und beim nächsten Start anzeigen. */
    private void installCrashHandler() {
        try {
            final Thread.UncaughtExceptionHandler previous =
                    Thread.getDefaultUncaughtExceptionHandler();
            Thread.setDefaultUncaughtExceptionHandler(
                    new Thread.UncaughtExceptionHandler() {
                        @Override public void uncaughtException(
                                Thread thread, Throwable error) {
                            try {
                                java.io.StringWriter sw =
                                        new java.io.StringWriter();
                                error.printStackTrace(
                                        new java.io.PrintWriter(sw));
                                String text = sw.toString();
                                if (text.length() > 8000) {
                                    text = text.substring(0, 8000);
                                }
                                java.io.FileOutputStream out =
                                        new java.io.FileOutputStream(
                                                new File(getFilesDir(),
                                                        "last_crash.txt"));
                                out.write(("Druckarchiv 2.2, Android "
                                        + android.os.Build.VERSION.RELEASE
                                        + " (API "
                                        + android.os.Build.VERSION.SDK_INT
                                        + "), " + android.os.Build.MANUFACTURER
                                        + " " + android.os.Build.MODEL
                                        + "\n" + text).getBytes("UTF-8"));
                                out.close();
                            } catch (Throwable ignored) {
                            }
                            if (previous != null) {
                                previous.uncaughtException(thread, error);
                            }
                        }
                    });
        } catch (Throwable ignored) {
        }
    }

    private void showLastCrashIfAny() {
        try {
            final File file = new File(getFilesDir(), "last_crash.txt");
            if (!file.exists()) return;
            byte[] buf = new byte[(int) Math.min(file.length(), 8000)];
            java.io.FileInputStream in = new java.io.FileInputStream(file);
            int n = in.read(buf);
            in.close();
            final String text = new String(buf, 0, Math.max(n, 0), "UTF-8");
            new android.app.AlertDialog.Builder(this)
                    .setTitle("Letzter Absturz")
                    .setMessage(text.length() > 1500
                            ? text.substring(0, 1500) : text)
                    .setPositiveButton("Teilen",
                            new android.content.DialogInterface
                                    .OnClickListener() {
                                @Override public void onClick(
                                        android.content.DialogInterface d,
                                        int which) {
                                    try {
                                        Intent share = new Intent(
                                                Intent.ACTION_SEND);
                                        share.setType("text/plain");
                                        share.putExtra(Intent.EXTRA_TEXT,
                                                text);
                                        startActivity(Intent.createChooser(
                                                share, "Absturzbericht teilen"));
                                    } catch (Throwable ignored) {
                                    }
                                    file.delete();
                                }
                            })
                    .setNegativeButton("Schließen",
                            new android.content.DialogInterface
                                    .OnClickListener() {
                                @Override public void onClick(
                                        android.content.DialogInterface d,
                                        int which) {
                                    file.delete();
                                }
                            })
                    .show();
        } catch (Throwable ignored) {
        }
    }

    /** Neue System-Funktionen dürfen nie den Start beenden. */
    private interface SafeBlock { void run() throws Throwable; }
    private static void safe(SafeBlock block) {
        try {
            block.run();
        } catch (Throwable ignored) {
        }
    }

    void sliceProgress(int percent, String text) {
        runOnUiThread(new ProgressTask(this, percent, text));
    }

    void sliceDone(String resultJson) {
        runOnUiThread(new DoneTask(this, resultJson));
    }

    void lanDone(String printerKey, String resultJson) {
        runOnUiThread(new LanTask(this, printerKey, resultJson));
    }

    void lanUploadProgress(int percent, String text) {
        runOnUiThread(new JsTask(this,
                "window.__lanUploadProgress && "
                        + "window.__lanUploadProgress(" + percent + ","
                        + org.json.JSONObject.quote(text) + ")"));
    }

    void lanUploadDone(String resultJson) {
        runOnUiThread(new JsTask(this,
                "window.__lanUploadDone && window.__lanUploadDone("
                        + org.json.JSONObject.quote(resultJson) + ")"));
    }

    void lanCommandDone(String printerKey, String resultJson) {
        runOnUiThread(new JsTask(this,
                "window.__lanCommandDone && window.__lanCommandDone("
                        + org.json.JSONObject.quote(printerKey) + ","
                        + org.json.JSONObject.quote(resultJson) + ")"));
    }

    void findPrintablesDone(String resultJson) {
        runOnUiThread(new JsTask(this,
                "window.__findPrintables && window.__findPrintables("
                        + org.json.JSONObject.quote(resultJson) + ")"));
    }

    private static class JsTask implements Runnable {
        private final MainActivity activity;
        private final String script;
        JsTask(MainActivity activity, String script) {
            this.activity = activity;
            this.script = script;
        }
        @Override public void run() {
            if (activity.webView != null) {
                activity.webView.evaluateJavascript(script, null);
            }
        }
    }

    private static class LanTask implements Runnable {
        private final MainActivity activity;
        private final String printerKey;
        private final String resultJson;
        LanTask(MainActivity activity, String printerKey, String resultJson) {
            this.activity = activity;
            this.printerKey = printerKey;
            this.resultJson = resultJson;
        }
        @Override public void run() {
            if (activity.webView != null) {
                activity.webView.evaluateJavascript(
                        "window.__lanStatus && window.__lanStatus("
                                + org.json.JSONObject.quote(printerKey) + ","
                                + org.json.JSONObject.quote(resultJson) + ")",
                        null);
            }
        }
    }

    private static class ProgressTask implements Runnable {
        private final MainActivity activity;
        private final int percent;
        private final String text;
        ProgressTask(MainActivity activity, int percent, String text) {
            this.activity = activity;
            this.percent = percent;
            this.text = text;
        }
        @Override public void run() {
            if (activity.webView != null) {
                activity.webView.evaluateJavascript(
                        "window.__sliceProgress && window.__sliceProgress("
                                + percent + ","
                                + org.json.JSONObject.quote(text) + ")",
                        null);
            }
        }
    }

    private static class DoneTask implements Runnable {
        private final MainActivity activity;
        private final String resultJson;
        DoneTask(MainActivity activity, String resultJson) {
            this.activity = activity;
            this.resultJson = resultJson;
        }
        @Override public void run() {
            if (activity.webView != null) {
                activity.webView.evaluateJavascript(
                        "window.__sliceDone && window.__sliceDone("
                                + org.json.JSONObject.quote(resultJson) + ")",
                        null);
            }
        }
    }


    /* Systemleisten-/Tastatur-Abstaende als CSS-Variablen an die
       Oberflaeche geben, damit Kopfbereich unter der Statusleiste
       und untere Navigation ueber der Navigationsleiste liegt. */
    private int insetTopDp, insetRightDp, insetBottomDp, insetLeftDp;
    private boolean insetsKnown;

    private void applyInsetsToJs() {
        if (webView == null || !insetsKnown) return;
        try {
            webView.evaluateJavascript(
                    "(function(){var r=document.documentElement.style;"
                    + "r.setProperty('--inset-top','" + insetTopDp + "px');"
                    + "r.setProperty('--inset-right','" + insetRightDp
                    + "px');"
                    + "r.setProperty('--inset-bottom','" + insetBottomDp
                    + "px');"
                    + "r.setProperty('--inset-left','" + insetLeftDp
                    + "px');})()",
                    null);
        } catch (Throwable ignored) {
        }
    }

    private int pxToDp(int px) {
        try {
            float density = getResources().getDisplayMetrics().density;
            if (density <= 0) density = 1f;
            return Math.round(px / density);
        } catch (Throwable ignored) {
            return px;
        }
    }

    void setDarkMode(final boolean dark) {
        safe(new SafeBlock() {
            @Override public void run() {
                int bg = Color.parseColor(dark ? "#000000" : "#f5f3e8");
                if (webView != null) webView.setBackgroundColor(bg);
            }
        });
        // Edge-to-Edge: Leisten transparent, Symbolfarbe ans Design.
        // Defensiv: Fehler hier dürfen nie die App beenden.
        safe(new SafeBlock() {
            @Override public void run() {
                getWindow().setStatusBarColor(Color.TRANSPARENT);
                getWindow().setNavigationBarColor(Color.TRANSPARENT);
            }
        });
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            safe(new SafeBlock() {
                @Override public void run() {
                    android.view.WindowInsetsController c =
                            getWindow().getInsetsController();
                    if (c != null) {
                        int mask = android.view.WindowInsetsController
                                .APPEARANCE_LIGHT_STATUS_BARS
                                | android.view.WindowInsetsController
                                .APPEARANCE_LIGHT_NAVIGATION_BARS;
                        c.setSystemBarsAppearance(dark ? 0 : mask, mask);
                    }
                }
            });
        }
    }

    /** Sync-Ergebnis an die Oberfläche (ohne PIN/Cookie). */
    void syncResult(String id, String resultJson) {
        runOnUiThread(new JsTask(this,
                "window.__syncResult && window.__syncResult("
                        + org.json.JSONObject.quote(id) + ","
                        + org.json.JSONObject.quote(resultJson)
                        + ")"));
    }

    void syncProgress(String resultJson) {
        runOnUiThread(new JsTask(this,
                "window.__syncProgress && window.__syncProgress("
                        + org.json.JSONObject.quote(resultJson)
                        + ")"));
    }

    /** Ergebnis eines HA-Aufrufs an die Oberfläche (ohne Token). */
    void haResult(String id, String resultJson) {
        runOnUiThread(new JsTask(this,
                "window.__haResult && window.__haResult("
                        + org.json.JSONObject.quote(id) + ","
                        + org.json.JSONObject.quote(resultJson) + ")"));
    }

    private static final int REQUEST_NOTIFICATIONS = 4714;

    /** Nur auf des Nutzers ausdrückliches Einschalten der Meldungen. */
    void requestNotificationPermission() {
        if (HaClient.notificationsAllowed(this)
                || android.os.Build.VERSION.SDK_INT < 33) {
            notificationPermissionResult(true);
            return;
        }
        requestPermissions(
                new String[]{"android.permission.POST_NOTIFICATIONS"},
                REQUEST_NOTIFICATIONS);
    }

    private void notificationPermissionResult(boolean granted) {
        runOnUiThread(new JsTask(this,
                "window.__notificationPermission && "
                        + "window.__notificationPermission(" + granted + ")"));
    }

    @Override
    public void onRequestPermissionsResult(int requestCode,
            String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions,
                grantResults);
        if (requestCode == REQUEST_NOTIFICATIONS) {
            boolean granted = grantResults.length > 0
                    && grantResults[0]
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
            notificationPermissionResult(granted);
        }
    }

    private static final int REQUEST_PROFILE = 4711;
    private static final int REQUEST_IMPORT = 4712;
    private static final int REQUEST_BACKUP = 4713;
    /* Importierte Dateien nur im App-internen Speicher
       (filesDir/imports), keine Storage-Berechtigung nötig:
       Auswahl läuft über ACTION_OPEN_DOCUMENT. */
    static final long MAX_IMPORT_BYTES = 64L * 1024 * 1024;
    static final long MAX_BACKUP_BYTES = 8L * 1024 * 1024;

    File importsDir() {
        File dir = new File(getFilesDir(), "imports");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** Eigene Datei (STL/3MF/G-Code) importieren lassen. */
    void pickImportFile() {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            startActivityForResult(intent, REQUEST_IMPORT);
        } catch (Exception e) {
            fileImported("{\"error\":\"Dateiauswahl konnte nicht "
                    + "geöffnet werden.\"}");
        }
    }

    void fileImported(String json) {
        runOnUiThread(new JsTask(this,
                "window.__fileImported && window.__fileImported("
                        + org.json.JSONObject.quote(json) + ")"));
    }

    /** Sicherungsdatei (JSON) auswählen lassen. */
    void pickBackupFile() {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            startActivityForResult(intent, REQUEST_BACKUP);
        } catch (Exception e) {
            backupPicked("", "",
                    "Dateiauswahl konnte nicht geöffnet werden.");
        }
    }

    void backupPicked(String name, String text, String error) {
        runOnUiThread(new JsTask(this,
                "window.__backupPicked && window.__backupPicked("
                        + org.json.JSONObject.quote(name) + ","
                        + org.json.JSONObject.quote(text) + ","
                        + org.json.JSONObject.quote(error) + ")"));
    }

    private String displayName(Uri uri, String fallback) {
        String name = fallback;
        try (Cursor c = getContentResolver().query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME},
                null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null && !n.isEmpty()) name = n;
            }
        } catch (Exception ignored) { }
        return name;
    }

    private static String importErrorJson(String message) {
        try {
            return new org.json.JSONObject()
                    .put("error", message).toString();
        } catch (Exception e) {
            return "{\"error\":\"Import hat nicht geklappt.\"}";
        }
    }

    private static class ImportTask implements Runnable {
        private final MainActivity activity;
        private final Uri uri;
        ImportTask(MainActivity activity, Uri uri) {
            this.activity = activity;
            this.uri = uri;
        }
        @Override public void run() {
            String name = activity.displayName(uri, "Datei");
            String lower = name.toLowerCase(java.util.Locale.ROOT);
            String format = lower.endsWith(".stl") ? "STL"
                    : lower.endsWith(".3mf") ? "3MF"
                    : (lower.endsWith(".gcode") || lower.endsWith(".gco"))
                            ? "GCODE" : null;
            if (format == null) {
                activity.fileImported(importErrorJson(
                        "Nur STL-, 3MF- und G-Code-Dateien gehen. "
                        + "Ausgewählt war: " + name));
                return;
            }
            String id = "f" + Long.toString(System.currentTimeMillis(), 36)
                    + Integer.toString(
                            (int) (Math.random() * 1679616), 36);
            String safeName = name.replaceAll("[^A-Za-z0-9._-]", "_");
            String internalName = id + "_" + safeName;
            File out = new File(activity.importsDir(), internalName);
            long size = 0;
            try (InputStream in = activity.getContentResolver()
                        .openInputStream(uri);
                 FileOutputStream fos = new FileOutputStream(out)) {
                if (in == null) throw new IllegalStateException(
                        "Datei konnte nicht gelesen werden.");
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    size += n;
                    if (size > MAX_IMPORT_BYTES) {
                        fos.close();
                        out.delete();
                        activity.fileImported(importErrorJson(
                                "Datei ist zu groß (max. 64 MB)."));
                        return;
                    }
                    fos.write(buf, 0, n);
                }
            } catch (Exception e) {
                out.delete();
                String msg = e.getMessage();
                activity.fileImported(importErrorJson(msg == null
                        ? "Datei konnte nicht gelesen werden." : msg));
                return;
            }
            if (size == 0) {
                out.delete();
                activity.fileImported(importErrorJson(
                        "Die Datei ist leer."));
                return;
            }
            try {
                activity.fileImported(new org.json.JSONObject()
                        .put("id", id)
                        .put("name", name)
                        .put("format", format)
                        .put("size", size)
                        .put("internalName", internalName)
                        .toString());
            } catch (Exception e) {
                activity.fileImported(importErrorJson(
                        "Import hat nicht geklappt."));
            }
        }
    }

    private static class BackupReadTask implements Runnable {
        private final MainActivity activity;
        private final Uri uri;
        BackupReadTask(MainActivity activity, Uri uri) {
            this.activity = activity;
            this.uri = uri;
        }
        @Override public void run() {
            String name = activity.displayName(uri, "Sicherung");
            try (InputStream in = activity.getContentResolver()
                        .openInputStream(uri);
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                if (in == null) throw new IllegalStateException(
                        "Datei konnte nicht gelesen werden.");
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    if (out.size() > MAX_BACKUP_BYTES) {
                        throw new IllegalStateException(
                                "Datei ist zu groß für eine Sicherung "
                                + "(max. 8 MB).");
                    }
                }
                activity.backupPicked(name,
                        new String(out.toByteArray(), "UTF-8"), "");
            } catch (Exception e) {
                String msg = e.getMessage();
                activity.backupPicked(name, "", msg == null
                        ? "Datei konnte nicht gelesen werden." : msg);
            }
        }
    }

    /** Dateiauswahl für Profil-Import (JSON/G-Code aus Slicer Next). */
    void pickProfileFile() {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            startActivityForResult(intent, REQUEST_PROFILE);
        } catch (Exception e) {
            profileImported("", "", "Dateiauswahl konnte nicht geöffnet werden.");
        }
    }

    void profileImported(String name, String text, String error) {
        runOnUiThread(new JsTask(this,
                "window.__profileImported && window.__profileImported("
                        + org.json.JSONObject.quote(name) + ","
                        + org.json.JSONObject.quote(text) + ","
                        + org.json.JSONObject.quote(error) + ")"));
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode,
                                    Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        boolean ok = resultCode == RESULT_OK && data != null
                && data.getData() != null;
        if (requestCode == REQUEST_IMPORT) {
            if (!ok) {
                fileImported(importErrorJson("Keine Datei ausgewählt."));
                return;
            }
            new Thread(new ImportTask(this, data.getData())).start();
            return;
        }
        if (requestCode == REQUEST_BACKUP) {
            if (!ok) {
                backupPicked("", "", "Keine Datei ausgewählt.");
                return;
            }
            new Thread(new BackupReadTask(this, data.getData())).start();
            return;
        }
        if (requestCode != REQUEST_PROFILE) return;
        if (!ok) {
            profileImported("", "", "Keine Datei ausgewählt.");
            return;
        }
        final Uri uri = data.getData();
        Thread t = new Thread(new ProfileReadTask(this, uri));
        t.start();
    }

    private static class ProfileReadTask implements Runnable {
        private final MainActivity activity;
        private final Uri uri;
        ProfileReadTask(MainActivity activity, Uri uri) {
            this.activity = activity;
            this.uri = uri;
        }
        @Override public void run() {
            String name = "Profil";
            try {
                try (Cursor c = activity.getContentResolver().query(uri,
                        new String[]{OpenableColumns.DISPLAY_NAME},
                        null, null, null)) {
                    if (c != null && c.moveToFirst()) {
                        String n = c.getString(0);
                        if (n != null && !n.isEmpty()) name = n;
                    }
                }
                byte[] bytes;
                try (InputStream in = activity.getContentResolver()
                        .openInputStream(uri);
                     ByteArrayOutputStream out =
                             new ByteArrayOutputStream()) {
                    if (in == null) throw new IllegalStateException(
                            "Datei konnte nicht gelesen werden.");
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        if (out.size() > 32 * 1024 * 1024) {
                            throw new IllegalStateException(
                                    "Datei ist zu groß (max. 32 MB). "
                                    + "Bitte eine kleine G-Code-Datei "
                                    + "oder den Profil-Export wählen.");
                        }
                    }
                    bytes = out.toByteArray();
                }
                String text = new String(bytes, "UTF-8");
                activity.profileImported(name, extractSettings(text), "");
            } catch (Exception e) {
                String msg = e.getMessage();
                activity.profileImported(name, "",
                        msg == null ? "Datei konnte nicht gelesen werden."
                                : msg);
            }
        }

        /** JSON unverändert (gedeckelt), aus G-Code nur den
         *  Konfigurationsblock + Kopf-Kommentare übernehmen.
         *  Token-/Passwort-ähnliche Zeilen werden hier schon
         *  entfernt und erreichen die Oberfläche gar nicht erst. */
        private static String extractSettings(String text) {
            String trimmed = text.trim();
            if (trimmed.startsWith("{")) {
                return trimmed.length() > 4000000
                        ? trimmed.substring(0, 4000000) : trimmed;
            }
            StringBuilder sb = new StringBuilder();
            boolean inBlock = false;
            for (String line : text.split("\r?\n")) {
                if (line.contains("CONFIG_BLOCK_START")) {
                    inBlock = true;
                    sb.append(line).append('\n');
                    continue;
                }
                if (line.contains("CONFIG_BLOCK_END")) {
                    inBlock = false;
                    sb.append(line).append('\n');
                    continue;
                }
                if (!line.startsWith(";")) continue;
                String lower = line.toLowerCase();
                if (lower.contains("token") || lower.contains("passw")
                        || lower.contains("secret")
                        || lower.contains("api_key")
                        || lower.contains("api-key")
                        || lower.contains("authorization")
                        || lower.contains("cookie")
                        || lower.contains("credential")
                        || lower.contains("printhost")) {
                    continue;
                }
                if (inBlock || line.matches(
                        ";\\s*[A-Za-z0-9_]+\\s*=.*")) {
                    sb.append(line).append('\n');
                    if (sb.length() > 500000) break;
                }
            }
            return sb.toString();
        }
    }

    void requestBatteryExemption() {
        try {
            android.content.Intent intent = new android.content.Intent(
                    android.provider.Settings
                            .ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    android.net.Uri.parse("package:" + getPackageName()));
            startActivity(intent);
        } catch (Exception e) {
            try {
                startActivity(new android.content.Intent(
                        android.provider.Settings
                                .ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            } catch (Exception ignored) { }
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        installCrashHandler();
        super.onCreate(savedInstanceState);
        // Erst hier hat die Activity einen gültigen Basis-Context.
        slicer();
        lanClient();
        haClient();
        LocalServerService.syncWithSettings(this);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#f5f3e8"));
        final WebSettings settings = webView.getSettings();
        // Jede Einstellung einzeln abgesichert: Eine nicht
        // unterstützte Option darf nie den Start beenden.
        safe(new SafeBlock() { @Override public void run() {
            settings.setJavaScriptEnabled(true); } });
        safe(new SafeBlock() { @Override public void run() {
            settings.setDomStorageEnabled(true); } });
        safe(new SafeBlock() { @Override public void run() {
            settings.setAllowFileAccess(true); } });
        safe(new SafeBlock() { @Override public void run() {
            settings.setAllowContentAccess(false); } });
        // WICHTIG: Die App-Oberfläche lädt aus file:///android_asset/
        // und braucht ihre lokalen Skripte/Styles. AllowFileAccess-
        // FromFileURLs=false (v2.1) blockiert genau diese Dateien.
        // Deshalb wie in v2.0 erlaubt; Universal-Zugriff bleibt aus.
        safe(new SafeBlock() { @Override public void run() {
            settings.setAllowFileAccessFromFileURLs(true); } });
        safe(new SafeBlock() { @Override public void run() {
            settings.setAllowUniversalAccessFromFileURLs(false); } });
        safe(new SafeBlock() { @Override public void run() {
            settings.setMixedContentMode(
                    WebSettings.MIXED_CONTENT_NEVER_ALLOW); } });
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            safe(new SafeBlock() { @Override public void run() {
                settings.setSafeBrowsingEnabled(true); } });
        }
        safe(new SafeBlock() { @Override public void run() {
            settings.setBuiltInZoomControls(false); } });
        safe(new SafeBlock() { @Override public void run() {
            settings.setSupportZoom(false); } });
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view,
                    String url) {
                applyInsetsToJs();
            }
        });
        webView.addJavascriptInterface(new Bridge(this), "Android");
        // Edge-to-Edge mit Fallback: Schlägt es fehl, bleibt die
        // normale Anzeige wie in v2.0.
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            safe(new SafeBlock() {
                @Override public void run() {
                    getWindow().setDecorFitsSystemWindows(false);
                    webView.setOnApplyWindowInsetsListener(
                            new android.view.View
                                    .OnApplyWindowInsetsListener() {
                                @Override
                                public android.view.WindowInsets
                                        onApplyWindowInsets(
                                                android.view.View v,
                                                android.view.WindowInsets
                                                        insets) {
                                    try {
                                        android.graphics.Insets bars =
                                                insets.getInsets(
                                                        android.view
                                                        .WindowInsets.Type
                                                        .systemBars()
                                                        | android.view
                                                        .WindowInsets.Type
                                                        .displayCutout());
                                        android.graphics.Insets ime =
                                                insets.getInsets(
                                                        android.view
                                                        .WindowInsets.Type
                                                        .ime());
                                        // Kein WebView-Padding:
                                        // fixed-Elemente (Kopf,
                                        // untere Navigation) wuerden
                                        // sonst unter den System-
                                        // leisten liegen. Stattdessen
                                        // CSS-Variablen setzen.
                                        v.setPadding(0, 0, 0, 0);
                                        insetLeftDp = pxToDp(bars.left);
                                        insetTopDp = pxToDp(bars.top);
                                        insetRightDp = pxToDp(bars.right);
                                        insetBottomDp = pxToDp(Math.max(
                                                bars.bottom, ime.bottom));
                                        insetsKnown = true;
                                        applyInsetsToJs();
                                    } catch (Throwable ignored) {
                                    }
                                    return insets;
                                }
                            });
                }
            });
        }
        setDarkMode(false);
        // Vorhersage-Zurück-Geste nur, wenn sicher registrierbar.
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            safe(new SafeBlock() {
                @Override public void run() {
                    getOnBackInvokedDispatcher()
                            .registerOnBackInvokedCallback(
                                    android.window.OnBackInvokedDispatcher
                                            .PRIORITY_DEFAULT,
                                    new android.window
                                            .OnBackInvokedCallback() {
                                        @Override
                                        public void onBackInvoked() {
                                            handleBack();
                                        }
                                    });
                }
            });
        }
        setContentView(webView);
        webView.loadUrl("file:///android_asset/www/index.html");
        showLastCrashIfAny();
        handlePlatformImport(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handlePlatformImport(intent);
    }

    /* Download aus einer Modellplattform direkt importieren.
       Die Datei liegt in Downloads; Import läuft über denselben
       geprüften Weg wie die Dateiauswahl (Format/Größe). */
    private void handlePlatformImport(Intent intent) {
        if (intent == null) return;
        String uriText = intent.getStringExtra(EXTRA_IMPORT_URI);
        if (uriText == null || uriText.length() == 0) return;
        intent.removeExtra(EXTRA_IMPORT_URI);
        try {
            final Uri uri = Uri.parse(uriText);
            /* Oberfläche kurz laden lassen, dann Import melden. */
            if (webView != null) {
                webView.postDelayed(new Runnable() {
                    @Override public void run() {
                        new Thread(new ImportTask(
                                MainActivity.this, uri)).start();
                    }
                }, 600);
            }
        } catch (Exception e) {
            fileImported(importErrorJson(
                    "Download konnte nicht importiert werden. "
                    + "Bitte über „Datei importieren“ wählen."));
        }
    }

    private void handleBack() {
        // Offenes Aufklapp-Menue zuerst schliessen.
        if (webView != null) {
            try {
                webView.evaluateJavascript(
                        "(window.__dwHandleBack"
                        + " && window.__dwHandleBack())"
                        + " || (window.__closeCameraFullscreen"
                        + " && window.__closeCameraFullscreen())"
                        + " || (window.__drawerOpen"
                        + " && window.__drawerOpen()"
                        + " ? (window.__closeDrawer(), true) : false)",
                        new android.webkit.ValueCallback<String>() {
                            @Override public void onReceiveValue(
                                    String value) {
                                if (!"true".equals(value)) {
                                    goBackOrFinish();
                                }
                            }
                        });
                return;
            } catch (Throwable ignored) {
            }
        }
        goBackOrFinish();
    }

    private void goBackOrFinish() {
        // JS-Verlauf meldet false nur auf der Startseite; WebView-
        // Verlauf nur als letzte Sicherung, sonst App verlassen.
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            finish();
        }
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    byte[] readAsset(String path) throws Exception {
        // Nur Dateien aus den eigenen Assets, kein Ausbrechen per ../
        if (path == null || path.contains("..") || path.startsWith("/")) {
            throw new IllegalArgumentException("Ungültiger Pfad");
        }
        try (InputStream in = getAssets().open(path);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

}
