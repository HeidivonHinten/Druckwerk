package de.oskar.druckarchiv;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * Kleiner HTTP-Server nur fürs Heimnetz (keine Fremd-Bibliothek).
 * Hauptweg ohne USB/SD am Handy: echte PC-Weboberfläche
 * (Desktop-Layout mit Seitenleiste, Designs Original/Hell/
 * Dunkel, Sprachen wie die App) mit „Letzte G-Codes“ zuerst,
 * Bibliothek/Favoriten, Suche, großen Download-Knöpfen, STL-3D-
 * und G-Code-Schichtvorschau im Browser, Drucker-Status/Kamera
 * über Home Assistant (nur ansehen), Teile-Generator am PC
 * (generator.js der App) und optional Upload mit Drag-and-drop.
 * Die Oberfläche ist server.js, Daten kommen als JSON-API
 * (Allowlist-Felder, keine Tokens).
 *
 * Läuft nur, wenn Nutzer ihn in den Einstellungen ausdrücklich
 * einschaltet (LocalServerService). Standardmäßig aus – für
 * schwache Handys entsteht ohne Einschalten keinerlei Last: kein
 * Dienst, kein WakeLock, kein Polling.
 *
 * Sicherheit:
 * - Bindet nur an die übergebene private WLAN-/Heimnetz-Adresse
 *   (nie 0.0.0.0) und nimmt nur Verbindungen aus dem privaten Netz
 *   an; öffentliche Adressen (Port-Forwarding) werden abgewiesen.
 * - PIN als Sitzungs-Cookie (HttpOnly, SameSite=Strict, Ablauf),
 *   Rate-Limit gegen PIN-Raten, Origin-Prüfung bei POST.
 * - Nur Allowlist-Routen und -Dateien (Bibliothek), Pfad-Traversal-
 *   Schutz, keine Verzeichnisliste außerhalb der Bibliothek.
 * - Upload nur wenn eingestellt, max. 64 MB, Typprüfung
 *   (Endung + Inhalt), Dateinamen gesäubert, Inhalt wird nie
 *   ausgeführt. Ziel ist der vorhandene Import-Ordner; die
 *   Oberfläche übernimmt die Metadaten (Ordner „Importiert“).
 * - Drucker-Status/Kamera nur lesend über Home Assistant; der
 *   HA-Token bleibt in Java (HaStore/Keystore) und taucht nie in
 *   HTML, Fehlern oder Logs auf (es wird nichts geloggt).
 * - Kein Druckstart über Web: bewusst nicht angeboten (siehe
 *   Drucker-Seite), weil ein Start Bestätigung in der App und die
 *   gewählte Druckroute braucht.
 *
 * Ressourcenschonend: max. 4 gleichzeitige Verbindungen, kurze
 * Timeouts, Vorschaubilder mit Cache-Header, HA-Status kurz
 * gecacht, keine Dauer-Schleifen außer dem Accept-Warten.
 */
public final class LocalHttpServer {
    private static final int MAX_WORKERS = 4;
    private static final int MAX_HEADER_BYTES = 16 * 1024;
    private static final int SOCKET_TIMEOUT_MS = 15000;
    private static final int UPLOAD_TIMEOUT_MS = 120000;
    private static final long HA_CACHE_MS = 15000;
    private static final int HA_MAX_BYTES = 8 * 1024 * 1024;
    private static final int CAMERA_MAX_BYTES = 5 * 1024 * 1024;

    private final Context context;
    private final ServerStore store;
    private final String bindIp;
    private final ServerLogic.Sessions sessions =
            new ServerLogic.Sessions();
    private final ServerLogic.RateLimiter rateLimiter =
            new ServerLogic.RateLimiter();

    private ServerSocket serverSocket;
    private Thread acceptThread;
    private ThreadPoolExecutor workers;
    private volatile boolean running;
    private volatile long seenPinChangedAt = -1;

    // Gebündelte Modelle sind statisch: einmal einlesen, dann Cache.
    private List<Entry> bundledCache;
    private Set<String> bundledPaths;

    // HA-Status kurz cachen, damit die Drucker-Seite HA nicht flutet.
    private JSONArray haStatesCache;
    private long haStatesAtMs;
    private String haErrorCache;

    private static final class Entry {
        String src;        // bundled | import | gcode
        String path;       // Asset-Pfad oder interner Dateiname
        String name;
        String folder;
        String format;
        long size;
        long modified;     // Änderungszeit (0 = unbekannt)
        String thumbUrl;   // oder null
        String tags;
        String note;
        boolean favorite;
        boolean folderFavorite;
        String printer;    // nur G-Code, wenn aus Verlauf bekannt
        String material;
        long estTimeSec;
        double filamentG;
    }

    public LocalHttpServer(Context context, ServerStore store,
                           String bindIp) {
        this.context = context.getApplicationContext();
        this.store = store;
        this.bindIp = bindIp;
    }

    public String bindIp() {
        return bindIp;
    }

    public synchronized void start() throws IOException {
        if (running) return;
        ServerSocket socket = new ServerSocket();
        socket.setReuseAddress(true);
        socket.bind(new InetSocketAddress(
                InetAddress.getByName(bindIp), ServerLogic.PORT), 16);
        serverSocket = socket;
        workers = new ThreadPoolExecutor(1, MAX_WORKERS, 30,
                TimeUnit.SECONDS, new ArrayBlockingQueue<Runnable>(8),
                new ThreadPoolExecutor.AbortPolicy());
        running = true;
        seenPinChangedAt = store.pinChangedAt();
        acceptThread = new Thread(new Runnable() {
            @Override public void run() {
                acceptLoop();
            }
        }, "druckarchiv-server");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    public synchronized void stop() {
        running = false;
        sessions.invalidateAll();
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (Exception ignored) { }
        serverSocket = null;
        if (workers != null) workers.shutdownNow();
        workers = null;
        acceptThread = null;
    }

    public boolean isAlive() {
        return running && serverSocket != null
                && !serverSocket.isClosed()
                && acceptThread != null && acceptThread.isAlive();
    }

    private void acceptLoop() {
        while (running) {
            final Socket socket;
            try {
                socket = serverSocket.accept();
            } catch (IOException e) {
                // Socket zu (Stopp) oder Fehler: Schleife endet,
                // der Watchdog im Dienst startet bei Bedarf neu.
                if (running) {
                    try {
                        Thread.sleep(500);
                    } catch (InterruptedException ignored) { }
                    if (serverSocket == null
                            || serverSocket.isClosed()) {
                        running = false;
                    }
                }
                continue;
            }
            try {
                workers.execute(new Runnable() {
                    @Override public void run() {
                        handle(socket);
                    }
                });
            } catch (RejectedExecutionException e) {
                // Zu viele gleichzeitige Verbindungen: ehrlich
                // abweisen statt das Handy zu überlasten.
                try {
                    writeSimple(socket, 503, "Zu viele gleichzeitige "
                            + "Verbindungen. Bitte kurz warten.");
                } catch (Exception ignored) { }
                closeQuietly(socket);
            }
        }
    }

    /* ---------- Anfrage lesen ---------- */

    private static final class Request {
        String method = "";
        String path = "/";
        Map<String, String> query =
                new LinkedHashMap<String, String>();
        Map<String, String> headers =
                new HashMap<String, String>();
        String clientIp = "";
        String localAuthority = "";
        BufferedInputStream in;

        String header(String name) {
            String v = headers.get(name);
            return v == null ? "" : v;
        }
    }

    private void handle(Socket socket) {
        try {
            socket.setSoTimeout(SOCKET_TIMEOUT_MS);
            String clientIp = socket.getInetAddress() == null ? ""
                    : socket.getInetAddress().getHostAddress();
            if (!ServerLogic.isAllowedClientIp(clientIp)) {
                // Öffentliche Adresse (z. B. Port-Forwarding):
                // gar nicht erst bedienen.
                writeSimple(socket, 403, "DruckWerk ist nur im eigenen "
                            + "WLAN oder Hotspot erreichbar. "
                            + "Bitte Laptop und Handy ins "
                            + "gleiche Netz bringen und die "
                            + "Adresse aus der App erneut "
                            + "öffnen.");
                return;
            }
            Request req = readRequest(socket);
            if (req == null) return;
            req.clientIp = clientIp;
            // Tatsächliche Server-Adresse dieser Verbindung
            // (Heim-WLAN- oder Hotspot-IP) für die Origin-Prüfung.
            String localIp = socket.getLocalAddress() == null
                    ? bindIp
                    : socket.getLocalAddress().getHostAddress();
            req.localAuthority = localIp + ":"
                    + socket.getLocalPort();
            route(socket, req);
        } catch (Exception ignored) {
            // Keine Fehlerdetails/Logs mit Inhalten nach außen.
            try {
                writeSimple(socket, 500, "DruckWerk konnte diese "
                            + "Anfrage nicht bearbeiten. "
                            + "Bitte Seite neu laden; läuft "
                            + "der Server in der App noch?");
            } catch (Exception ignored2) { }
        } finally {
            closeQuietly(socket);
        }
    }

    private Request readRequest(Socket socket) throws IOException {
        BufferedInputStream in = new BufferedInputStream(
                socket.getInputStream(), 8192);
        String head = readHeaderBlock(in);
        if (head == null) return null;
        String[] lines = head.split("\r\n|\n");
        if (lines.length == 0) return null;
        String[] first = lines[0].split(" ");
        if (first.length < 2) return null;
        Request req = new Request();
        req.method = first[0].toUpperCase(Locale.ROOT);
        String target = first[1];
        int q = target.indexOf('?');
        String rawPath = q >= 0 ? target.substring(0, q) : target;
        req.path = ServerLogic.urlDecode(rawPath, false);
        if (req.path.isEmpty()) req.path = "/";
        req.query = ServerLogic.parseQuery(
                q >= 0 ? target.substring(q + 1) : "");
        for (int i = 1; i < lines.length && i < 64; i++) {
            int colon = lines[i].indexOf(':');
            if (colon <= 0) continue;
            String name = lines[i].substring(0, colon).trim()
                    .toLowerCase(Locale.ROOT);
            String value = lines[i].substring(colon + 1).trim();
            if (!req.headers.containsKey(name)) {
                req.headers.put(name, value);
            }
        }
        req.in = in;
        if (req.header("expect").toLowerCase(Locale.ROOT)
                .contains("100-continue")) {
            OutputStream out = socket.getOutputStream();
            out.write("HTTP/1.1 100 Continue\r\n\r\n"
                    .getBytes(StandardCharsets.US_ASCII));
            out.flush();
        }
        return req;
    }

    private String readHeaderBlock(BufferedInputStream in)
            throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int state = 0; // Fortschritt bei \r\n\r\n bzw. \n\n
        int b;
        while ((b = in.read()) >= 0) {
            buf.write(b);
            if (buf.size() > MAX_HEADER_BYTES) return null;
            if (b == '\r') {
                if (state == 0 || state == 2) state++;
                else state = 1;
            } else if (b == '\n') {
                if (state == 1 || state == 3) {
                    state++;
                    if (state == 4) break;
                } else if (state == 0) {
                    state = 5; // mögliches \n\n
                } else if (state == 5) {
                    break;
                } else {
                    state = 0;
                }
            } else {
                state = 0;
            }
        }
        if (buf.size() == 0) return null;
        return new String(buf.toByteArray(), StandardCharsets.UTF_8);
    }

    private byte[] readBody(Request req, long maxBytes)
            throws IOException {
        long length = contentLength(req);
        if (length < 0) return null;
        if (length > maxBytes) return null;
        ByteArrayOutputStream out = new ByteArrayOutputStream(
                (int) Math.min(length, 8192));
        byte[] buf = new byte[8192];
        long remaining = length;
        while (remaining > 0) {
            int n = req.in.read(buf, 0,
                    (int) Math.min(buf.length, remaining));
            if (n < 0) break;
            out.write(buf, 0, n);
            remaining -= n;
        }
        return out.toByteArray();
    }

    private long contentLength(Request req) {
        try {
            String v = req.header("content-length");
            if (v.isEmpty()) return -1;
            return Long.parseLong(v.trim());
        } catch (Exception e) {
            return -1;
        }
    }

    /* ---------- Routing + Anmeldung ---------- */

    private void route(Socket socket, Request req) throws Exception {
        ServerLogic.Settings settings = store.loadSettings();
        // PIN geändert -> alte Sitzungen sofort ungültig.
        long pinChangedAt = store.pinChangedAt();
        if (seenPinChangedAt >= 0 && pinChangedAt != seenPinChangedAt) {
            sessions.invalidateAll();
        }
        seenPinChangedAt = pinChangedAt;

        String path = req.path;
        boolean post = "POST".equals(req.method);
        if (post && !ServerLogic.postAllowed(req.header("origin"),
                req.header("referer"), req.header("host"),
                req.localAuthority)) {
            writeHtml(socket, 403, page(
                    "Anmeldung nicht möglich",
                    "<p>Diese Anfrage kam nicht von der "
                    + "DruckWerk-Seite. Das passiert z. B., wenn "
                    + "sich die Adresse nach einem Netzwechsel "
                    + "(WLAN/Hotspot) geändert hat.</p>"
                    + "<p>Bitte die aktuelle Adresse aus der App "
                    + "(Einstellungen → Lokaler Server) am Laptop "
                    + "neu öffnen und die PIN dort eingeben.</p>"
                    + "<p><a class=\"web-btn web-btn-primary\" "
                    + "href=\"/login\">Zur PIN-Eingabe</a></p>"),
                    null);
            return;
        }

        if ("/login".equals(path)) {
            if (post) doLogin(socket, req, settings);
            else writeHtml(socket, 200, loginPage(settings,
                    "sitzung".equals(req.query.get("hinweis"))
                            ? "Sitzung abgelaufen. Bitte PIN "
                                    + "erneut eingeben."
                            : ""), null);
            return;
        }
        if ("/druckstart".equals(path)
                || path.startsWith("/druckstart/")) {
            writeHtml(socket, 403, page("Kein Druckstart über Web",
                    "<p>Druckstart über die Web-Oberfläche gibt es "
                    + "bewusst nicht. Ein Druck startet nur in der "
                    + "App, mit Bestätigung und gewählter "
                    + "Druckroute.</p>"), null);
            return;
        }
        // Web-Skripte (Allowlist): server.js/i18n.js auch für die
        // PIN-Seite (Design/Sprache), Generator erst angemeldet.
        if (path.startsWith("/web/")) {
            String name = path.substring("/web/".length());
            if (!ServerLogic.isWebAsset(name)
                    || !"GET".equals(req.method)) {
                writeHtml(socket, 404, page("Seite nicht gefunden",
                        "<p>Diese Seite gibt es hier nicht. "
                        + "Bitte Adresse prüfen oder zur "
                        + "Startseite gehen.</p><p>"
                        + "<a class=\"web-btn\" href=\"/\">"
                        + "Zur Startseite</a></p>"),
                        null);
                return;
            }
            if ("generator.js".equals(name)
                    && !isAuthenticated(req, settings)) {
                redirect(socket, "/login");
                return;
            }
            webAsset(socket, name);
            return;
        }

        if (!isAuthenticated(req, settings)) {
            if (!store.hasPin()) {
                writeHtml(socket, 503, page("Server nicht bereit",
                        "<p>Es ist noch keine PIN festgelegt. Bitte "
                        + "in der App unter Einstellungen → Lokaler "
                        + "Server eine PIN setzen.</p>"), null);
                return;
            }
            if (path.startsWith("/api/")) {
                writeJson(socket, 401,
                        "{\"error\":\"Sitzung abgelaufen oder "
                                + "noch nicht angemeldet. Bitte "
                                + "Seite neu laden und PIN "
                                + "eingeben.\"}");
                return;
            }
            redirect(socket, hasSessionCookie(req)
                    ? "/login?hinweis=sitzung" : "/login");
            return;
        }

        String shellView = shellViewFor(path);
        if (shellView != null) {
            if (!"GET".equals(req.method)) {
                methodNotAllowed(socket);
                return;
            }
            writeHtml(socket, 200, shellPage(shellView), null);
        } else if (path.startsWith("/api/sync/")) {
            // Sync immer nur mit PIN-Sitzung (PIN ist Pflicht).
            if (!store.hasPin()
                    || !sessions.isValid(sessionToken(req),
                            System.currentTimeMillis())) {
                writeJson(socket, 403, "{\"error\":\"Sync braucht "
                        + "PIN-Schutz an und eine gültige "
                        + "PIN-Anmeldung.\"}");
                return;
            }
            // Kanonisch file/meta/status + Aliase datei/eintrag.
            String syncPath = "/api/sync/datei".equals(path)
                    ? "/api/sync/file"
                    : "/api/sync/eintrag".equals(path)
                            ? "/api/sync/meta" : path;
            if ("/api/sync/status".equals(syncPath)
                    && "GET".equals(req.method)) {
                JSONObject status = new JSONObject();
                status.put("ok", true);
                status.put("app", "druckwerk");
                status.put("kind", "sync-status");
                status.put("version", SyncLogic.VERSION);
                status.put("deviceId", store.syncDeviceId());
                status.put("deviceName", "Handy/Tablet");
                status.put("allowUpload", settings.allowUpload);
                JSONArray eps = new JSONArray();
                for (String ep : new String[] {
                        "/api/sync/manifest", "/api/sync/file",
                        "/api/sync/meta", "/api/sync/status",
                        "/api/sync/datei", "/api/sync/eintrag"}) {
                    eps.put(ep);
                }
                status.put("endpoints", eps);
                writeJson(socket, 200, status.toString());
            } else if ("/api/sync/manifest".equals(syncPath)
                    && "GET".equals(req.method)) {
                writeJson(socket, 200, SyncLogic.buildManifest(
                        store.importsDir(), store.gcodeDir(),
                        store.libraryMeta(), store.syncDeviceId(),
                        "Handy/Tablet",
                        System.currentTimeMillis()).toString());
            } else if ("/api/sync/file".equals(syncPath)
                    && "GET".equals(req.method)) {
                syncFileDownload(socket, req);
            } else if ("/api/sync/file".equals(syncPath) && post) {
                syncFileUpload(socket, req, settings);
            } else if ("/api/sync/meta".equals(syncPath) && post) {
                syncMetaUpload(socket, req, settings);
            } else if ("/api/sync/manifest".equals(syncPath)
                    || "/api/sync/file".equals(syncPath)
                    || "/api/sync/meta".equals(syncPath)
                    || "/api/sync/status".equals(syncPath)) {
                methodNotAllowed(socket);
            } else {
                writeJson(socket, 404, "{\"error\":\"Sync-"
                        + "Endpunkt nicht gefunden. Bitte beide "
                        + "Geräte aktualisieren.\",\"code\":"
                        + "\"not-found\"}");
            }
        } else if ("/api/bibliothek".equals(path)) {
            if (!"GET".equals(req.method)) {
                methodNotAllowed(socket);
                return;
            }
            apiLibrary(socket, settings);
        } else if ("/api/drucker".equals(path)) {
            if (!"GET".equals(req.method)) {
                methodNotAllowed(socket);
                return;
            }
            apiPrinter(socket);
        } else if ("/datei".equals(path)) {
            download(socket, req);
        } else if ("/vorschau".equals(path)) {
            thumb(socket, req);
        } else if ("/upload".equals(path)) {
            if (post) doUpload(socket, req, settings);
            else writeHtml(socket, 200, shellPage("upload"), null);
        } else if ("/drucker/kamera".equals(path)) {
            cameraImage(socket, req);
        } else if ("/logout".equals(path) && post) {
            sessions.invalidate(sessionToken(req));
            redirectWithCookie(socket, "/login",
                    ServerLogic.clearCookieHeader());
        } else {
            writeHtml(socket, 404, page("Seite nicht gefunden",
                    "<p>Diese Seite gibt es hier nicht. "
                    + "Bitte Adresse prüfen oder zur "
                    + "Startseite gehen.</p><p>"
                    + "<a class=\"web-btn\" href=\"/\">"
                    + "Zur Startseite</a></p>"), null);
        }
    }

    /** PC-Ansichten der Shell (Hash-Routing im Browser). */
    private static String shellViewFor(String path) {
        if ("/".equals(path)) return "start";
        if ("/bibliothek".equals(path)) return "bibliothek";
        if ("/favoriten".equals(path)) return "favoriten";
        if ("/gcode".equals(path)) return "gcode";
        if ("/drucker".equals(path)) return "drucker";
        if ("/generator".equals(path)) return "generator";
        return null;
    }

    private boolean hasSessionCookie(Request req) {
        return sessionToken(req) != null;
    }

    private String sessionToken(Request req) {
        String token = ServerLogic.cookieValue(req.header("cookie"),
                ServerLogic.SESSION_COOKIE);
        if (token == null) {
            token = ServerLogic.cookieValue(req.header("cookie"),
                    ServerLogic.LEGACY_SESSION_COOKIE);
        }
        return token;
    }

    private boolean isAuthenticated(Request req,
                                    ServerLogic.Settings settings) {
        // PIN ist immer Pflicht, keine Ausnahme.
        if (!store.hasPin()) return false;
        String token = sessionToken(req);
        return sessions.isValid(token, System.currentTimeMillis());
    }

    private void doLogin(Socket socket, Request req,
                         ServerLogic.Settings settings)
            throws Exception {
        long now = System.currentTimeMillis();
        long wait = rateLimiter.waitMs(req.clientIp, now);
        if (wait > 0) {
            writeHtml(socket, 429, loginPage(settings,
                    "Zu viele falsche Versuche. Bitte "
                    + Math.max(1, wait / 1000)
                    + " Sekunden warten und dann die PIN "
                    + "erneut eingeben."), null);
            return;
        }
        byte[] body = readBody(req, 4096);
        Map<String, String> form = ServerLogic.parseQuery(body == null
                ? "" : new String(body, StandardCharsets.UTF_8));
        String pin = form.get("pin");
        if (pin != null && store.verifyPin(pin)) {
            rateLimiter.recordSuccess(req.clientIp);
            String token = sessions.create(now);
            redirectWithCookie(socket, "/",
                    ServerLogic.sessionCookieHeader(token));
        } else {
            rateLimiter.recordFailure(req.clientIp, now);
            writeHtml(socket, 401, loginPage(settings,
                    "PIN stimmt nicht. Bitte PIN aus der App "
                    + "prüfen und noch einmal eingeben."), null);
        }
    }

    /* ---------- Bibliothek ---------- */

    private synchronized List<Entry> bundledEntries() {
        if (bundledCache != null) return bundledCache;
        List<Entry> out = new ArrayList<Entry>();
        Set<String> paths = new HashSet<String>();
        try {
            String[] projects = context.getAssets().list("models");
            if (projects != null) {
                for (String project : projects) {
                    String[] files = context.getAssets()
                            .list("models/" + project);
                    if (files == null) continue;
                    Set<String> thumbs = new HashSet<String>();
                    String[] thumbFiles = context.getAssets()
                            .list("www/thumbs/" + project);
                    if (thumbFiles != null) {
                        Collections.addAll(thumbs, thumbFiles);
                    }
                    for (String file : files) {
                        String format = ServerLogic
                                .detectFormat(file);
                        if (format == null) continue;
                        Entry e = new Entry();
                        e.src = "bundled";
                        e.path = "models/" + project + "/" + file;
                        e.name = file;
                        e.folder = prettyFolder(project);
                        e.format = format;
                        e.size = assetSize(e.path);
                        int dot = file.lastIndexOf('.');
                        String thumbName = (dot > 0
                                ? file.substring(0, dot) : file)
                                + "-" + file.substring(dot + 1)
                                        .toLowerCase(Locale.ROOT)
                                + ".png";
                        if (thumbs.contains(thumbName)) {
                            e.thumbUrl = "/vorschau?src=bundled&path="
                                    + ServerLogic.urlEncode(
                                            "www/thumbs/" + project
                                                    + "/" + thumbName);
                        }
                        out.add(e);
                        paths.add(e.path);
                    }
                }
            }
        } catch (Exception ignored) { }
        bundledCache = out;
        bundledPaths = paths;
        return out;
    }

    private long assetSize(String path) {
        try {
            return context.getAssets().openFd(path).getLength();
        } catch (Exception ignored) { }
        try (InputStream in = context.getAssets().open(path)) {
            long total = 0;
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) total += n;
            return total;
        } catch (Exception e) {
            return 0;
        }
    }

    private static String prettyFolder(String dir) {
        String s = dir.replace('-', ' ').replace('_', ' ').trim();
        if (s.isEmpty()) return dir;
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    private List<Entry> allEntries() {
        List<Entry> out = new ArrayList<Entry>(bundledEntries());
        // Metadaten-Spiegel aus der App (Allowlist, keine Tokens):
        // eigene Dateien, Favoriten, G-Code-Meta aus dem Verlauf.
        Map<String, JSONObject> metaByInternal =
                new HashMap<String, JSONObject>();
        Map<String, JSONObject> gcodeMetaByName =
                new HashMap<String, JSONObject>();
        Set<String> favBundled = new HashSet<String>();
        Set<String> favFolders = new HashSet<String>();
        try {
            JSONObject libraryMeta = store.libraryMeta();
            JSONArray files = libraryMeta.optJSONArray("files");
            if (files != null) {
                for (int i = 0; i < files.length(); i++) {
                    JSONObject f = files.optJSONObject(i);
                    if (f != null) {
                        metaByInternal.put(
                                f.optString("internalName", ""), f);
                    }
                }
            }
            JSONObject favorites =
                    libraryMeta.optJSONObject("favorites");
            if (favorites != null) {
                JSONArray bundled = favorites.optJSONArray("bundled");
                if (bundled != null) {
                    for (int i = 0; i < bundled.length(); i++) {
                        favBundled.add(bundled.optString(i, ""));
                    }
                }
                JSONArray folders = favorites.optJSONArray("folders");
                if (folders != null) {
                    for (int i = 0; i < folders.length(); i++) {
                        favFolders.add(folders.optString(i, ""));
                    }
                }
            }
            JSONArray gcodesMeta = libraryMeta.optJSONArray("gcodes");
            if (gcodesMeta != null) {
                for (int i = 0; i < gcodesMeta.length(); i++) {
                    JSONObject g = gcodesMeta.optJSONObject(i);
                    if (g != null) {
                        gcodeMetaByName.put(
                                g.optString("name", ""), g);
                    }
                }
            }
        } catch (Exception ignored) { }
        for (Entry e : out) {
            e.favorite = favBundled.contains(e.path);
            e.folderFavorite = isFavFolder(e, favFolders);
        }
        File[] imports = store.importsDir().listFiles();
        if (imports != null) {
            for (File f : imports) {
                String name = f.getName();
                if (!f.isFile() || name.endsWith(".thumb.jpg")
                        || name.startsWith("plate_")) {
                    continue;
                }
                String format = ServerLogic.detectFormat(name);
                if (format == null
                        || !ServerLogic.isSafeFileName(name)) {
                    continue;
                }
                Entry e = new Entry();
                e.src = "import";
                e.path = name;
                e.format = format;
                e.size = f.length();
                e.modified = f.lastModified();
                JSONObject meta = metaByInternal.get(name);
                if (meta != null
                        && !meta.optString("name", "").isEmpty()) {
                    e.name = meta.optString("name", name);
                    e.folder = meta.optString("folder", "Importiert");
                    e.note = meta.optString("note", "");
                    e.favorite = meta.optBoolean("favorite", false);
                    JSONArray tags = meta.optJSONArray("tags");
                    if (tags != null && tags.length() > 0) {
                        StringBuilder sb = new StringBuilder();
                        for (int i = 0; i < tags.length(); i++) {
                            if (sb.length() > 0) sb.append(", ");
                            sb.append(tags.optString(i, ""));
                        }
                        e.tags = sb.toString();
                    }
                } else {
                    int underscore = name.indexOf('_');
                    e.name = underscore > 0
                            ? name.substring(underscore + 1) : name;
                    e.folder = "Importiert";
                }
                e.folderFavorite = isFavFolder(e, favFolders);
                if ("GCODE".equals(format)) {
                    applyGcodeMeta(e, gcodeMetaByName.get(e.name));
                }
                String id = name.split("_", 2)[0];
                if (id.matches("[A-Za-z0-9]+")
                        && new File(store.importsDir(),
                                id + ".thumb.jpg").isFile()) {
                    e.thumbUrl = "/vorschau?src=import&id="
                            + ServerLogic.urlEncode(id);
                }
                out.add(e);
            }
        }
        // Gesliceter G-Code aus der App: „Letzte G-Codes“ sortiert
        // die Oberfläche/API nach Änderungszeit (neueste oben).
        File[] gcodes = store.gcodeDir().listFiles();
        if (gcodes != null) {
            for (File f : gcodes) {
                String name = f.getName();
                if (!f.isFile()
                        || !"GCODE".equals(
                                ServerLogic.detectFormat(name))
                        || !ServerLogic.isSafeFileName(name)) {
                    continue;
                }
                Entry e = new Entry();
                e.src = "gcode";
                e.path = name;
                e.name = name;
                e.folder = "Gesliceter G-Code";
                e.format = "GCODE";
                e.size = f.length();
                e.modified = f.lastModified();
                applyGcodeMeta(e, gcodeMetaByName.get(name));
                out.add(e);
            }
        }
        Collections.sort(out, new Comparator<Entry>() {
            @Override public int compare(Entry a, Entry b) {
                int byFolder = a.folder.compareToIgnoreCase(b.folder);
                return byFolder != 0 ? byFolder
                        : a.name.compareToIgnoreCase(b.name);
            }
        });
        return out;
    }

    private boolean isFavFolder(Entry e, Set<String> favFolders) {
        if (favFolders.contains(e.folder)) return true;
        // Gebündelte Projekte: Favorit-Schlüssel ist die Projekt-ID
        // (Ordnername im Asset-Pfad), Anzeige ist hübscher.
        if ("bundled".equals(e.src) && e.path != null) {
            String[] parts = e.path.split("/");
            if (parts.length >= 3 && favFolders.contains(parts[1])) {
                return true;
            }
        }
        return false;
    }

    private void applyGcodeMeta(Entry e, JSONObject meta) {
        if (meta == null) return;
        e.printer = meta.optString("printer", "");
        e.material = meta.optString("material", "");
        e.estTimeSec = meta.optLong("estTimeSec", 0);
        e.filamentG = meta.optDouble("filamentG", 0);
    }

    /* ---------- PC-Weboberfläche: Shell + JSON-API ----------
       Die Oberfläche selbst ist server.js (Desktop-Layout mit
       Seitenleiste, Designs Original/Hell/Dunkel, Sprachen);
       hier kommen nur Shell und Daten (Allowlist, keine Tokens).
       „Letzte G-Codes“ sortiert der Client nach modified, die
       API liefert G-Codes zusätzlich schon neueste-zuerst. */

    private String shellPage(String view) {
        return "<!DOCTYPE html><html lang=\"de\" "
                + "data-theme=\"original\"><head>"
                + "<meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width="
                + "device-width, initial-scale=1\">"
                + "<title>DruckWerk · Lokaler Server</title>"
                + "<link rel=\"icon\" href=\"/web/icon.png\">"
                + "<style>" + CSS + "</style></head><body>"
                + "<div id=\"srv-web-app\" data-view=\""
                + ServerLogic.htmlEscape(view) + "\">"
                + "<noscript><main class=\"web-main\">"
                + "<h1>DruckWerk</h1><p>Diese PC-Oberfläche "
                + "braucht JavaScript im Browser (Bibliothek, "
                + "letzte G-Codes, Downloads). Bitte JavaScript "
                + "für diese Heimnetz-Adresse erlauben.</p>"
                + "</main></noscript></div>"
                + "<script src=\"/web/i18n.js\"></script>"
                + "<script src=\"/web/generator.js\"></script>"
                + "<script src=\"/web/server.js\"></script>"
                + "</body></html>";
    }

    private void writeJson(Socket socket, int status, String json)
            throws IOException {
        writeBytes(socket, status, "application/json; charset=utf-8",
                json.getBytes(StandardCharsets.UTF_8), "no-store");
    }

    private String entryJson(Entry e) {
        StringBuilder sb = new StringBuilder();
        sb.append("{\"src\":").append(ServerLogic.jsonString(e.src));
        sb.append(",\"path\":").append(ServerLogic.jsonString(e.path));
        sb.append(",\"name\":").append(ServerLogic.jsonString(e.name));
        sb.append(",\"folder\":")
                .append(ServerLogic.jsonString(e.folder));
        sb.append(",\"format\":")
                .append(ServerLogic.jsonString(e.format));
        sb.append(",\"size\":").append(e.size);
        sb.append(",\"modified\":").append(e.modified);
        sb.append(",\"thumb\":").append(e.thumbUrl == null
                ? "null" : ServerLogic.jsonString(e.thumbUrl));
        sb.append(",\"tags\":").append(ServerLogic.jsonString(
                e.tags == null ? "" : e.tags));
        sb.append(",\"note\":").append(ServerLogic.jsonString(
                e.note == null ? "" : e.note));
        sb.append(",\"favorite\":").append(e.favorite);
        sb.append(",\"folderFavorite\":").append(e.folderFavorite);
        sb.append(",\"printer\":").append(ServerLogic.jsonString(
                e.printer == null ? "" : e.printer));
        sb.append(",\"material\":").append(ServerLogic.jsonString(
                e.material == null ? "" : e.material));
        sb.append(",\"estTimeSec\":").append(e.estTimeSec);
        sb.append(",\"filamentG\":").append(e.filamentG);
        sb.append('}');
        return sb.toString();
    }

    private void apiLibrary(Socket socket,
                            ServerLogic.Settings settings)
            throws IOException {
        List<Entry> entries = allEntries();
        List<Entry> recent = new ArrayList<Entry>();
        for (Entry e : entries) {
            if ("GCODE".equals(e.format)) recent.add(e);
        }
        Collections.sort(recent, new Comparator<Entry>() {
            @Override public int compare(Entry a, Entry b) {
                return ServerLogic.compareRecentGcode(
                        a.modified, a.name, b.modified, b.name);
            }
        });
        StringBuilder sb = new StringBuilder();
        sb.append("{\"allowUpload\":").append(settings.allowUpload);
        sb.append(",\"pinProtection\":")
                .append(settings.pinProtection);
        sb.append(",\"files\":[");
        for (int i = 0; i < entries.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(entryJson(entries.get(i)));
        }
        sb.append("],\"recentGcodes\":[");
        for (int i = 0; i < recent.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(entryJson(recent.get(i)));
        }
        sb.append("]}");
        writeJson(socket, 200, sb.toString());
    }

    /* Drucker-Status über HA, nur lesend, Allowlist-Felder.
       Token bleibt in Java und taucht hier nie auf. */
    private void apiPrinter(Socket socket) throws IOException {
        HaStore ha = new HaStore(context);
        if (!ha.isConfigured()) {
            writeJson(socket, 200,
                    "{\"configured\":false,\"entities\":[],"
                            + "\"cameras\":[]}");
            return;
        }
        JSONArray states = haStates(ha);
        if (states == null) {
            writeJson(socket, 200,
                    "{\"configured\":true,\"error\":true,"
                            + "\"entities\":[],\"cameras\":[]}");
            return;
        }
        StringBuilder entities = new StringBuilder();
        StringBuilder cameras = new StringBuilder();
        int shown = 0;
        for (int i = 0; i < states.length(); i++) {
            JSONObject e = states.optJSONObject(i);
            if (e == null) continue;
            String entity = e.optString("entity_id", "");
            JSONObject attrs = e.optJSONObject("attributes");
            String name = attrs == null ? entity
                    : attrs.optString("friendly_name", entity);
            if (entity.startsWith("camera.")) {
                if (!HaLogic.isEntityId(entity)) continue;
                if (cameras.length() > 0) cameras.append(',');
                cameras.append("{\"entity\":")
                        .append(ServerLogic.jsonString(entity))
                        .append(",\"name\":")
                        .append(ServerLogic.jsonString(name))
                        .append('}');
            } else if (isPrinterEntity(e) && shown < 80) {
                shown++;
                String unit = attrs == null ? ""
                        : attrs.optString("unit_of_measurement", "");
                if (entities.length() > 0) entities.append(',');
                entities.append("{\"entity\":")
                        .append(ServerLogic.jsonString(entity))
                        .append(",\"name\":")
                        .append(ServerLogic.jsonString(name))
                        .append(",\"state\":")
                        .append(ServerLogic.jsonString(
                                e.optString("state", "")))
                        .append(",\"unit\":")
                        .append(ServerLogic.jsonString(unit))
                        .append('}');
            }
        }
        writeJson(socket, 200, "{\"configured\":true,\"entities\":["
                + entities + "],\"cameras\":[" + cameras + "]}");
    }

    /* App-Skripte für den PC-Browser (Allowlist). server.js und
       i18n.js auch für die PIN-Seite (Design/Sprache), der
       Generator erst nach Anmeldung. Keine Tokens in den
       Dateien; Cache kurz, damit Updates ankommen. */
    private void webAsset(Socket socket, String name)
            throws IOException {
        byte[] bytes;
        try (InputStream in = context.getAssets().open("www/" + name);
             ByteArrayOutputStream out =
                     new ByteArrayOutputStream()) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            bytes = out.toByteArray();
        } catch (Exception e) {
            writeSimple(socket, 404, "Nicht gefunden. Bitte "
                    + "Seite neu laden.");
            return;
        }
        writeBytes(socket, 200,
                name.endsWith(".png") ? "image/png"
                        : "text/javascript; charset=utf-8",
                bytes, "private, max-age=300");
    }

    /* ---------- Lokaler Sync (PIN-Sitzung, private Netze) ----
       Protokoll v1 siehe SyncLogic. Upload/Senden nur, wenn
       Nutzer Upload erlaubt hat; Download nur per Manifest-ID;
       Überschreiben nur mit action=overwrite, sonst neue Datei. */

    private JSONObject currentSyncManifest() throws Exception {
        return SyncLogic.buildManifest(store.importsDir(),
                store.gcodeDir(), store.libraryMeta(),
                store.syncDeviceId(), "Handy/Tablet",
                System.currentTimeMillis());
    }

    private void syncFileDownload(Socket socket, Request req)
            throws Exception {
        JSONObject manifest = currentSyncManifest();
        JSONObject entry = SyncLogic.findEntry(manifest,
                req.query.get("id"));
        if (entry == null) {
            String rel = req.query.get("path");
            if (rel == null) rel = req.query.get("rel");
            if (rel == null && req.query.get("name") != null) {
                String folder = req.query.get("folder");
                rel = (folder == null || folder.isEmpty() ? ""
                        : folder + "/") + req.query.get("name");
            }
            entry = SyncLogic.findEntryByRel(manifest, rel);
        }
        if (entry == null
                || !SyncLogic.isFileKind(entry.optString("kind", ""))) {
            writeJson(socket, 404, "{\"error\":\"Datei nicht im "
                    + "Sync-Stand gefunden. Bitte Sync-Stand neu "
                    + "prüfen.\",\"code\":\"not-found\"}");
            return;
        }
        String kind = entry.optString("kind", "");
        File dir = "gcode".equals(kind) ? store.gcodeDir()
                : store.importsDir();
        String internal = entry.optString("internalName", "");
        File file = ServerLogic.isSafeFileName(internal)
                ? ServerLogic.resolveWithin(dir, internal) : null;
        if (file == null || !file.isFile()) {
            writeJson(socket, 404, "{\"error\":\"Datei fehlt auf "
                    + "diesem Gerät.\"}");
            return;
        }
        try (InputStream in = new FileInputStream(file)) {
            writeDownload(socket, entry.optString("name",
                    file.getName()), file.length(), in,
                    entry.optString("hash", ""));
        }
    }

    private void syncFileUpload(Socket socket, Request req,
            ServerLogic.Settings settings) throws Exception {
        if (!settings.allowUpload) {
            writeJson(socket, 403, "{\"error\":\"Upload ist auf "
                    + "dem anderen Gerät ausgeschaltet. Dort unter "
                    + "Server → Handy Upload erlauben.\"}");
            return;
        }
        // Ziel aus rel/path, sonst folder+name, sonst name (alt).
        String rel = req.query.get("rel");
        if (rel == null) rel = req.query.get("path");
        String nameParam = req.query.get("name");
        String folder = req.query.get("folder");
        if (rel == null && nameParam != null) {
            rel = nameParam.contains("/") ? nameParam
                    : (folder == null || folder.isEmpty()
                            ? nameParam : folder + "/" + nameParam);
        }
        String name = ServerLogic.sanitizeDisplayName(
                rel == null ? nameParam : rel);
        if (folder == null || folder.isEmpty()) {
            folder = rel != null && rel.contains("/")
                    ? rel.substring(0, rel.lastIndexOf('/'))
                    : "Importiert";
        }
        String kind = req.query.get("kind");
        if (kind == null || kind.isEmpty()) {
            kind = name != null && (name.toLowerCase(Locale.ROOT)
                    .endsWith(".gcode") || name.toLowerCase(Locale.ROOT)
                    .endsWith(".gco") || name.toLowerCase(Locale.ROOT)
                    .endsWith(".bgcode")) ? "gcode" : "file";
        }
        if (!SyncLogic.isFileKind(kind)) {
            writeJson(socket, 400,
                    "{\"error\":\"Unbekannte Datei-Art.\"}");
            return;
        }
        long length = contentLength(req);
        if (name == null || length <= 0
                || length > SyncLogic.MAX_FILE_BYTES) {
            writeJson(socket, 400, "{\"error\":\"Datei fehlt oder "
                    + "ist zu groß (max. 64 MB).\"}");
            return;
        }
        String action = req.query.get("action");
        if (action == null || action.isEmpty()) {
            action = "1".equals(req.query.get("overwrite"))
                    ? "overwrite" : "add";
        }
        if ("keep-both".equals(action)) action = "keepBoth";
        socket.setSoTimeout(UPLOAD_TIMEOUT_MS);
        File dir = "gcode".equals(kind) ? store.gcodeDir()
                : store.importsDir();
        if (!dir.exists()) dir.mkdirs();
        File tmp = new File(dir, ".sync-up-"
                + System.currentTimeMillis() + ".tmp");
        long written = 0;
        try {
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] buf = new byte[65536];
                long remaining = length;
                while (remaining > 0) {
                    int n = req.in.read(buf, 0,
                            (int) Math.min(buf.length, remaining));
                    if (n < 0) break;
                    written += n;
                    out.write(buf, 0, n);
                    remaining -= n;
                }
            }
            if (written != length) {
                writeJson(socket, 400, "{\"error\":\"Übertragung "
                        + "unvollständig – nichts übernommen.\"}");
                return;
            }
            byte[] head = readSlice(tmp, 0,
                    (int) Math.min(written, 4096));
            String error = ServerLogic.validateUpload(name, written,
                    head);
            if (error != null) {
                writeJson(socket, 400, "{\"error\":"
                        + ServerLogic.jsonString(error) + "}");
                return;
            }
            String hash = SyncLogic.sha256File(tmp);
            String expectedHash = req.query.get("hash");
            if (expectedHash == null || expectedHash.isEmpty()) {
                expectedHash = req.header("x-sync-hash");
            }
            if (expectedHash == null || expectedHash.isEmpty()) {
                expectedHash = req.header("x-content-sha256");
            }
            if (expectedHash != null && !expectedHash.isEmpty()
                    && !expectedHash.equalsIgnoreCase(hash)) {
                writeJson(socket, 400, "{\"error\":\"Prüfsumme "
                        + "(SHA-256) stimmt nicht – nichts "
                        + "übernommen.\",\"code\":\"hash-mismatch\"}");
                return;
            }
            String id = req.query.get("id");
            if (id == null || id.isEmpty()) {
                id = SyncLogic.entryId(kind, folder, name);
            }
            JSONObject manifest = currentSyncManifest();
            JSONObject existing = SyncLogic.findEntry(manifest, id);
            if (existing == null) {
                existing = SyncLogic.findEntryByRel(manifest,
                        SyncLogic.canonicalRel(kind, folder, name));
            }
            JSONObject reply = new JSONObject();
            reply.put("ok", true);
            reply.put("id", id);
            reply.put("kind", kind);
            reply.put("name", name);
            reply.put("folder", folder);
            reply.put("rel", SyncLogic.canonicalRel(kind, folder,
                    name));
            reply.put("hash", hash);
            reply.put("size", written);
            reply.put("action", action);
            if (existing != null
                    && kind.equals(existing.optString("kind"))
                    && hash.equalsIgnoreCase(
                            existing.optString("hash", ""))) {
                reply.put("vorhanden", true);
                writeJson(socket, 200, reply.toString());
                return;
            }
            if (existing != null
                    && kind.equals(existing.optString("kind"))
                    && !"overwrite".equals(action)
                    && !"keepBoth".equals(action)) {
                JSONObject conflict = new JSONObject();
                conflict.put("error", "Datei gibt es schon mit "
                        + "anderem Inhalt: " + name + ". Bitte im "
                        + "Sync „Beide behalten“ oder "
                        + "„Überschreiben“ wählen – nichts wurde "
                        + "geändert.");
                conflict.put("code", "conflict");
                conflict.put("id", existing.optString("id", id));
                conflict.put("hash", existing.optString("hash", ""));
                writeJson(socket, 409, conflict.toString());
                return;
            }
            String staleHash = req.query.get("expectedHash");
            if ("overwrite".equals(action) && existing != null
                    && staleHash != null && !staleHash.isEmpty()
                    && !staleHash.equalsIgnoreCase(
                            existing.optString("hash", ""))) {
                JSONObject stale = new JSONObject();
                stale.put("error", "Die Datei auf diesem Gerät "
                        + "hat sich seit der Vorschau verändert. "
                        + "Nichts überschrieben – bitte Sync-Stand "
                        + "erneut prüfen.");
                stale.put("code", "stale-preview");
                writeJson(socket, 409, stale.toString());
                return;
            }
            if ("overwrite".equals(action) && existing != null
                    && kind.equals(existing.optString("kind"))) {
                String internal = existing.optString(
                        "internalName", "");
                File target = ServerLogic.isSafeFileName(internal)
                        ? ServerLogic.resolveWithin(dir, internal)
                        : null;
                if (target == null) {
                    writeJson(socket, 500, "{\"error\":"
                            + "\"Ziel nicht sicher.\"}");
                    return;
                }
                File staging = new File(dir, ".sync-move-"
                        + System.currentTimeMillis() + ".tmp");
                copySlice(tmp, 0, written, staging);
                File backup = new File(dir, ".sync-old-"
                        + System.currentTimeMillis() + ".tmp");
                boolean had = target.exists();
                if (had && !target.renameTo(backup)) {
                    staging.delete();
                    writeJson(socket, 500, "{\"error\":"
                            + "\"Überschreiben hat nicht geklappt "
                            + "– alte Datei bleibt.\"}");
                    return;
                }
                if (!staging.renameTo(target)) {
                    if (had) backup.renameTo(target);
                    staging.delete();
                    writeJson(socket, 500, "{\"error\":"
                            + "\"Überschreiben hat nicht geklappt "
                            + "– alte Datei bleibt.\"}");
                    return;
                }
                backup.delete();
            } else {
                String display = "keepBoth".equals(action)
                        && existing != null
                        ? SyncClient.keepBothName(name) : name;
                String newId = "f" + Long.toString(
                        System.currentTimeMillis(), 36)
                        + Integer.toString((int) (Math.random()
                                * 1679616), 36);
                String internal = ServerLogic.internalNameFor(newId,
                        display);
                File target = ServerLogic.resolveWithin(dir,
                        internal);
                if (target == null) {
                    writeJson(socket, 500, "{\"error\":"
                            + "\"Ziel nicht sicher.\"}");
                    return;
                }
                copySlice(tmp, 0, written, target);
                if ("file".equals(kind)) {
                    store.appendPendingImport(newId, display,
                            ServerLogic.detectFormat(display),
                            written, internal);
                }
                reply.put("name", display);
                if (!display.equals(name)) {
                    reply.put("kopie", display);
                }
            }
            writeJson(socket, 200, reply.toString());
        } finally {
            tmp.delete();
        }
    }

    private void syncMetaUpload(Socket socket, Request req,
            ServerLogic.Settings settings) throws Exception {
        if (!settings.allowUpload) {
            writeJson(socket, 403, "{\"error\":\"Upload ist auf "
                    + "dem anderen Gerät ausgeschaltet. Dort unter "
                    + "Server → Handy Upload erlauben.\"}");
            return;
        }
        byte[] body = readBody(req, 2 * 1024 * 1024);
        if (body == null || body.length == 0) {
            writeJson(socket, 400,
                    "{\"error\":\"Sync-Daten zu groß oder leer.\"}");
            return;
        }
        JSONObject in;
        try {
            in = new JSONObject(new String(body,
                    StandardCharsets.UTF_8));
        } catch (Exception e) {
            writeJson(socket, 400,
                    "{\"error\":\"Sync-Daten nicht lesbar.\"}");
            return;
        }
        // Beide Formen: {entry:{kind,name,data}} (Desktop alt)
        // und {kind,action,data,name,id,hash} (kanonisch).
        JSONObject entry = in.optJSONObject("entry");
        JSONObject raw = entry != null ? entry : in;
        String kind = raw.optString("kind", in.optString("kind", ""));
        if (!SyncLogic.isDataKind(kind)) {
            writeJson(socket, 400,
                    "{\"error\":\"Unbekannte Sync-Art.\"}");
            return;
        }
        Object data = raw.has("data") ? raw.opt("data")
                : in.opt("data");
        if (data == null || data == JSONObject.NULL) {
            if ("folder".equals(kind)) {
                JSONObject folderData = new JSONObject();
                folderData.put("name", raw.optString("name",
                        in.optString("name", "")));
                data = folderData;
            } else {
                writeJson(socket, 400,
                        "{\"error\":\"Sync-Daten fehlen.\"}");
                return;
            }
        }
        Object clean = SyncLogic.sanitize(data);
        String hash = SyncLogic.sha256Hex(SyncLogic.canonical(clean)
                .getBytes(StandardCharsets.UTF_8));
        String expected = in.optString("hash",
                raw.optString("hash", ""));
        if (in.optBoolean("hashCanonical", false)
                && !expected.isEmpty()
                && !expected.equalsIgnoreCase(hash)) {
            writeJson(socket, 400, "{\"error\":\"Prüfsumme "
                    + "(SHA-256) der Sync-Daten stimmt nicht – "
                    + "nichts übernommen.\",\"code\":"
                    + "\"hash-mismatch\"}");
            return;
        }
        JSONObject pending = new JSONObject();
        pending.put("kind", kind);
        pending.put("action", in.optString("action",
                raw.optString("action", "add")));
        pending.put("id", raw.optString("id",
                in.optString("id", "")));
        pending.put("name", raw.optString("name",
                in.optString("name", "")));
        pending.put("hash", hash);
        pending.put("data", clean);
        store.appendPendingSync(pending);
        JSONObject reply = new JSONObject();
        reply.put("ok", true);
        reply.put("id", pending.optString("id"));
        reply.put("kind", kind);
        reply.put("name", pending.optString("name"));
        reply.put("hash", hash);
        reply.put("action", pending.optString("action"));
        writeJson(socket, 200, reply.toString());
    }

    /* ---------- Download / Vorschaubild ---------- */

    private void download(Socket socket, Request req)
            throws Exception {
        String src = req.query.get("src");
        String path = req.query.get("path");
        if (src == null || path == null) {
            writeHtml(socket, 404, page("Nicht gefunden",
                    "<p>Datei nicht gefunden.</p>"), null);
            return;
        }
        if ("bundled".equals(src)) {
            bundledEntries();
            if (bundledPaths == null || !bundledPaths.contains(path)
                    || ServerLogic.detectFormat(path) == null) {
                writeHtml(socket, 404, page("Datei nicht gefunden",
                        "<p>Diese Datei gibt es auf dem Handy "
                        + "nicht (mehr). Bitte Bibliothek neu "
                        + "laden.</p><p><a class=\"web-btn\" "
                        + "href=\"/\">Zur Bibliothek</a></p>"), null);
                return;
            }
            byte[] bytes;
            try (InputStream in = context.getAssets().open(path);
                 ByteArrayOutputStream out =
                         new ByteArrayOutputStream()) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                bytes = out.toByteArray();
            }
            String name = path.substring(path.lastIndexOf('/') + 1);
            writeDownload(socket, name, bytes.length,
                    new java.io.ByteArrayInputStream(bytes));
            return;
        }
        File root = "import".equals(src) ? store.importsDir()
                : "gcode".equals(src) ? store.gcodeDir() : null;
        if (root == null || !ServerLogic.isSafeFileName(path)
                || ServerLogic.detectFormat(path) == null) {
            writeHtml(socket, 404, page("Nicht gefunden",
                    "<p>Datei nicht gefunden.</p>"), null);
            return;
        }
        File file = ServerLogic.resolveWithin(root, path);
        if (file == null || !file.isFile()) {
            writeHtml(socket, 404, page("Nicht gefunden",
                    "<p>Datei nicht gefunden.</p>"), null);
            return;
        }
        String display = path;
        if ("import".equals(src)) {
            int underscore = path.indexOf('_');
            if (underscore > 0) {
                display = path.substring(underscore + 1);
            }
        }
        try (InputStream in = new FileInputStream(file)) {
            writeDownload(socket, display, file.length(), in);
        }
    }

    private void thumb(Socket socket, Request req) throws Exception {
        String src = req.query.get("src");
        if ("bundled".equals(src)) {
            String path = req.query.get("path");
            if (path == null || !path.matches(
                    "www/thumbs/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\\.png")) {
                writeSimple(socket, 404, "Nicht gefunden. Bitte "
                    + "Seite neu laden.");
                return;
            }
            byte[] bytes;
            try (InputStream in = context.getAssets().open(path);
                 ByteArrayOutputStream out =
                         new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                bytes = out.toByteArray();
            } catch (Exception e) {
                writeSimple(socket, 404, "Nicht gefunden. Bitte "
                    + "Seite neu laden.");
                return;
            }
            writeBytes(socket, 200, "image/png", bytes,
                    "private, max-age=3600");
            return;
        }
        if ("import".equals(src)) {
            String id = req.query.get("id");
            if (id == null || !id.matches("[A-Za-z0-9]+")) {
                writeSimple(socket, 404, "Nicht gefunden. Bitte "
                    + "Seite neu laden.");
                return;
            }
            File file = ServerLogic.resolveWithin(store.importsDir(),
                    id + ".thumb.jpg");
            if (file == null || !file.isFile()
                    || file.length() > 1024 * 1024) {
                writeSimple(socket, 404, "Nicht gefunden. Bitte "
                    + "Seite neu laden.");
                return;
            }
            byte[] bytes = java.nio.file.Files.readAllBytes(
                    file.toPath());
            writeBytes(socket, 200, "image/jpeg", bytes,
                    "private, max-age=3600");
            return;
        }
        writeSimple(socket, 404, "Nicht gefunden. Bitte "
                    + "Seite neu laden.");
    }

    /* ---------- Upload (nur wenn eingestellt) ---------- */

    /* Upload-Antwort: JSON für Drag-and-drop/Generator in der
       PC-Oberfläche (Accept: application/json), sonst einfache
       HTML-Seite mit Weg zurück in die Oberfläche. */
    private boolean wantsJson(Request req) {
        return req.header("accept").contains("application/json");
    }

    private void uploadError(Socket socket, Request req, int status,
                             String error) throws IOException {
        if (wantsJson(req)) {
            writeJson(socket, status, "{\"error\":"
                    + ServerLogic.jsonString(error) + "}");
        } else {
            writeHtml(socket, status, page("Upload",
                    "<p class=\"web-warn\">"
                    + ServerLogic.htmlEscape(error)
                    + "</p><p><a class=\"web-btn\" "
                    + "href=\"/#/upload\">Zurück zum Upload</a></p>"),
                    null);
        }
    }

    private void doUpload(Socket socket, Request req,
                          ServerLogic.Settings settings)
            throws Exception {
        if (!settings.allowUpload) {
            uploadError(socket, req, 403,
                    "Upload ist in den Einstellungen "
                    + "ausgeschaltet (nur lesend). Einschalten "
                    + "geht in der App unter Einstellungen → "
                    + "Lokaler Server.");
            return;
        }
        String contentType = req.header("content-type");
        String boundary = null;
        for (String part : contentType.split(";")) {
            String p = part.trim();
            if (p.startsWith("boundary=")) {
                boundary = p.substring("boundary=".length())
                        .replace("\"", "");
            }
        }
        long length = contentLength(req);
        if (boundary == null || boundary.isEmpty() || length < 0) {
            uploadError(socket, req, 400, "Upload konnte nicht "
                    + "gelesen werden. Bitte Datei erneut "
                    + "auswählen.");
            return;
        }
        if (length > ServerLogic.MAX_UPLOAD_BYTES + 2 * 1024 * 1024) {
            uploadError(socket, req, 413, "Die Datei ist zu groß (max. 64 MB).");
            return;
        }
        socket.setSoTimeout(UPLOAD_TIMEOUT_MS);
        File tmp = File.createTempFile("server-upload-", ".tmp",
                context.getCacheDir());
        try {
            long written = 0;
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] buf = new byte[65536];
                long remaining = length;
                while (remaining > 0) {
                    int n = req.in.read(buf, 0,
                            (int) Math.min(buf.length, remaining));
                    if (n < 0) break;
                    written += n;
                    if (written > ServerLogic.MAX_UPLOAD_BYTES
                            + 2 * 1024 * 1024) {
                        uploadError(socket, req, 413, "Die Datei ist zu groß "
                                + "(max. 64 MB).");
                        return;
                    }
                    out.write(buf, 0, n);
                    remaining -= n;
                }
            }
            MultipartPart part = parseMultipart(tmp, boundary);
            if (part == null) {
                uploadError(socket, req, 400, "Keine Datei im "
                    + "Upload gefunden. Bitte Datei erneut "
                    + "auswählen.");
                return;
            }
            String displayName = ServerLogic.sanitizeDisplayName(
                    part.fileName);
            long size = part.end - part.start;
            byte[] head = readSlice(tmp, part.start,
                    (int) Math.min(size, 4096));
            String error = displayName == null
                    ? "Der Dateiname ist nicht brauchbar."
                    : ServerLogic.validateUpload(displayName, size,
                            head);
            if (error != null) {
                uploadError(socket, req, 400, error);
                return;
            }
            String format = ServerLogic.detectFormat(displayName);
            String id = "f" + Long.toString(
                    System.currentTimeMillis(), 36)
                    + Integer.toString(
                            (int) (Math.random() * 1679616), 36);
            String internalName = ServerLogic.internalNameFor(id,
                    displayName);
            File target = ServerLogic.resolveWithin(
                    store.importsDir(), internalName);
            if (target == null) {
                uploadError(socket, req, 500, "Speichern auf dem "
                        + "Handy hat nicht geklappt. Bitte "
                        + "noch einmal versuchen.");
                return;
            }
            copySlice(tmp, part.start, size, target);
            store.appendPendingImport(id, displayName, format, size,
                    internalName);
            if (wantsJson(req)) {
                writeJson(socket, 200, "{\"ok\":true,\"name\":"
                        + ServerLogic.jsonString(displayName)
                        + ",\"size\":" + size + "}");
            } else {
                writeHtml(socket, 200, page("Upload fertig",
                        "<p>✓ <strong>"
                        + ServerLogic.htmlEscape(displayName)
                        + "</strong> ("
                        + ServerLogic.formatSizeDe(size)
                        + ") ist auf dem Handy und erscheint im "
                        + "Ordner „Importiert“, sobald du die App "
                        + "öffnest.</p><p>"
                        + "<a class=\"web-btn\" href=\"/\">Zur "
                        + "Bibliothek</a> "
                        + "<a class=\"web-btn\" href=\"/#/upload\">"
                        + "Noch eine Datei</a></p>"), null);
            }
        } finally {
            tmp.delete();
        }
    }

    private static final class MultipartPart {
        String fileName;
        long start;
        long end;
    }

    /**
     * Ersten Datei-Teil eines multipart/form-data-Bodys finden.
     * Nur Dateiname + Byte-Bereich; ausgeführt wird nichts.
     */
    private MultipartPart parseMultipart(File bodyFile,
                                         String boundary)
            throws IOException {
        byte[] data = readSlice(bodyFile, 0,
                (int) Math.min(bodyFile.length(),
                        2 * 1024 * 1024));
        // Kopfbereich (Teil-Header) liegt am Anfang; die eigentliche
        // Datei kann groß sein, deshalb Bereich statt Kopie.
        String headText = new String(data, StandardCharsets.UTF_8);
        int nameIdx = headText.indexOf("filename=");
        if (nameIdx < 0) return null;
        int quoteStart = headText.indexOf('"', nameIdx);
        int quoteEnd = quoteStart < 0 ? -1
                : headText.indexOf('"', quoteStart + 1);
        if (quoteStart < 0 || quoteEnd < 0) return null;
        String fileName = headText.substring(quoteStart + 1,
                quoteEnd);
        // Browser schicken bei Windows-Pfaden teils den ganzen Pfad;
        // sanitizeDisplayName schneidet ihn später weg. Manche
        // Browser kodieren UTF-8 im Dateinamen roh – der Kopf wurde
        // als UTF-8 gelesen, das passt.
        int headerEnd = headText.indexOf("\r\n\r\n", quoteEnd);
        int sepLen = 4;
        if (headerEnd < 0) {
            headerEnd = headText.indexOf("\n\n", quoteEnd);
            sepLen = 2;
        }
        if (headerEnd < 0) return null;
        long contentStart = headText.substring(0,
                headerEnd + sepLen)
                .getBytes(StandardCharsets.UTF_8).length;
        byte[] endMarker = ("\r\n--" + boundary)
                .getBytes(StandardCharsets.US_ASCII);
        long contentEnd = findInFile(bodyFile, endMarker,
                contentStart);
        if (contentEnd < 0) {
            byte[] altMarker = ("\n--" + boundary)
                    .getBytes(StandardCharsets.US_ASCII);
            contentEnd = findInFile(bodyFile, altMarker,
                    contentStart);
        }
        if (contentEnd < contentStart) return null;
        MultipartPart part = new MultipartPart();
        part.fileName = fileName;
        part.start = contentStart;
        part.end = contentEnd;
        return part;
    }

    private byte[] readSlice(File file, long start, int length)
            throws IOException {
        byte[] out = new byte[Math.max(0, length)];
        try (java.io.RandomAccessFile raf =
                new java.io.RandomAccessFile(file, "r")) {
            raf.seek(start);
            int off = 0;
            while (off < out.length) {
                int n = raf.read(out, off, out.length - off);
                if (n < 0) break;
                off += n;
            }
            if (off < out.length) {
                byte[] trimmed = new byte[off];
                System.arraycopy(out, 0, trimmed, 0, off);
                return trimmed;
            }
            return out;
        }
    }

    private void copySlice(File src, long start, long size, File dst)
            throws IOException {
        try (java.io.RandomAccessFile raf =
                new java.io.RandomAccessFile(src, "r");
             FileOutputStream out = new FileOutputStream(dst)) {
            raf.seek(start);
            byte[] buf = new byte[65536];
            long remaining = size;
            while (remaining > 0) {
                int n = raf.read(buf, 0,
                        (int) Math.min(buf.length, remaining));
                if (n < 0) break;
                out.write(buf, 0, n);
                remaining -= n;
            }
        }
    }

    private long findInFile(File file, byte[] needle, long from)
            throws IOException {
        try (java.io.RandomAccessFile raf =
                new java.io.RandomAccessFile(file, "r")) {
            raf.seek(from);
            byte[] buf = new byte[65536 + needle.length];
            long pos = from;
            int carry = 0;
            while (true) {
                int n = raf.read(buf, carry, 65536);
                if (n < 0) return -1;
                int total = carry + n;
                for (int i = 0; i + needle.length <= total; i++) {
                    boolean hit = true;
                    for (int j = 0; j < needle.length; j++) {
                        if (buf[i + j] != needle[j]) {
                            hit = false;
                            break;
                        }
                    }
                    if (hit) return pos - carry + i;
                }
                carry = Math.min(needle.length - 1, total);
                System.arraycopy(buf, total - carry, buf, 0, carry);
                pos += n;
            }
        }
    }

    /* ---------- Drucker-Status / Kamera über Home Assistant ---- */

    private boolean isPrinterEntity(JSONObject e) {
        String entity = e.optString("entity_id", "")
                .toLowerCase(Locale.ROOT);
        JSONObject attrs = e.optJSONObject("attributes");
        String name = attrs == null ? ""
                : attrs.optString("friendly_name", "")
                        .toLowerCase(Locale.ROOT);
        String hay = entity + " " + name;
        return hay.contains("anycubic") || hay.contains("kobra")
                || hay.contains("printer") || hay.contains("drucker")
                || hay.contains("ace");
    }

    private synchronized JSONArray haStates(HaStore ha) {
        long now = System.currentTimeMillis();
        if (haStatesAtMs > 0 && now - haStatesAtMs < HA_CACHE_MS) {
            // Auch Fehler kurz cachen: HA nicht fluten, wenn es weg ist.
            return haStatesCache;
        }
        byte[] body = haGet(ha, "/api/states", HA_MAX_BYTES);
        if (body == null) {
            haStatesCache = null;
            haStatesAtMs = now;
            return null;
        }
        try {
            haStatesCache = new JSONArray(new String(body,
                    StandardCharsets.UTF_8));
            haStatesAtMs = now;
            return haStatesCache;
        } catch (Exception e) {
            return null;
        }
    }

    private void cameraImage(Socket socket, Request req)
            throws Exception {
        String entity = req.query.get("entity");
        if (entity == null || !entity.startsWith("camera.")
                || !HaLogic.isEntityId(entity)) {
            writeSimple(socket, 404, "Kamera nicht gefunden. "
                    + "Bitte in der App prüfen, ob eine "
                    + "Kamera ausgewählt ist.");
            return;
        }
        HaStore ha = new HaStore(context);
        if (!ha.isConfigured()) {
            writeSimple(socket, 503, "Home Assistant nicht "
                    + "verbunden.");
            return;
        }
        HaResponse response = haGetFull(ha,
                "/api/camera_proxy/" + entity, CAMERA_MAX_BYTES);
        if (response == null || response.bytes == null
                || response.bytes.length == 0
                || response.contentType == null
                || !response.contentType.startsWith("image/")) {
            writeSimple(socket, 502, "Kein Kamera-Bild bekommen. "
                    + "Bitte kurz warten und Seite neu "
                    + "laden.");
            return;
        }
        writeBytes(socket, 200,
                response.contentType.split(";")[0].trim(),
                response.bytes, "no-store");
    }

    private static final class HaResponse {
        byte[] bytes;
        String contentType;
    }

    private byte[] haGet(HaStore ha, String path, int maxBytes) {
        HaResponse r = haGetFull(ha, path, maxBytes);
        return r == null ? null : r.bytes;
    }

    /**
     * Nur lesendes GET an Home Assistant. Token nur im Header,
     * Adressen und Token gehen nie in Antworten/Fehler. Ausweichen
     * auf die andere Adresse nur bei Netzwerkfehlern (wie HaClient).
     */
    private HaResponse haGetFull(HaStore ha, String path,
                                 int maxBytes) {
        String token = ha.tokenForRequest();
        if (token == null) return null;
        for (String base : HaLogic.orderedBases(ha.activeUrl(),
                ha.localUrl(), ha.remoteUrl())) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(base + path)
                        .openConnection();
                conn.setRequestProperty("Authorization",
                        "Bearer " + token);
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(10000);
                int status = conn.getResponseCode();
                if (status != 200) {
                    // HA hat geantwortet (z. B. Token falsch):
                    // andere Adresse ist derselbe Server.
                    return null;
                }
                try (InputStream in = conn.getInputStream();
                     ByteArrayOutputStream out =
                             new ByteArrayOutputStream()) {
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (out.size() + n > maxBytes) return null;
                        out.write(buf, 0, n);
                    }
                    ha.setActiveUrl(base);
                    HaResponse response = new HaResponse();
                    response.bytes = out.toByteArray();
                    response.contentType = conn.getContentType();
                    return response;
                }
            } catch (Exception e) {
                // Netzwerkfehler: nächste Adresse versuchen.
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }

    /* ---------- Seiten (PIN + einfache Meldungen) ---------- */

    /* PIN-Anmeldung einfach: großes Zahlenfeld, Enter meldet an,
       Design/Sprache wie in der PC-Oberfläche (server.js). */
    private String loginPage(ServerLogic.Settings settings,
                             String error) {
        StringBuilder body = new StringBuilder();
        body.append("<div id=\"srv-login\" class=\"web-login\">")
                .append("<h1>DruckWerk</h1>")
                .append("<p class=\"web-meta\" data-de=\"Lokaler "
                        + "Server · nur Heimnetz\">Lokaler Server · "
                        + "nur Heimnetz</p>")
                .append("<div id=\"web-login-prefs\"></div>")
                .append("<p data-de=\"Bitte PIN eingeben. Die "
                        + "Sitzung gilt 12 Stunden auf diesem "
                        + "Gerät.\">Bitte PIN eingeben. Die Sitzung "
                        + "gilt 12 Stunden auf diesem Gerät.</p>");
        if (error != null && !error.isEmpty()) {
            body.append("<p class=\"web-warn\" data-de=\"")
                    .append(ServerLogic.htmlEscape(error))
                    .append("\">")
                    .append(ServerLogic.htmlEscape(error))
                    .append("</p>");
        }
        body.append("<form method=\"post\" action=\"/login\">")
                .append("<input class=\"web-pin\" type=\"password\" "
                        + "id=\"web-pin\" name=\"pin\" "
                        + "inputmode=\"numeric\" "
                        + "pattern=\"[0-9]*\" autocomplete=\""
                        + "current-password\" maxlength=\"10\" "
                        + "required autofocus aria-label=\"PIN\" "
                        + "placeholder=\"PIN\">")
                .append("<button class=\"web-btn web-btn-primary "
                        + "web-btn-huge\" type=\"submit\" "
                        + "data-de=\"Anmelden\">Anmelden</button>"
                        + "</form>")
                .append("<p class=\"web-meta\" data-de=\"Nur "
                        + "Heimnetz: Diese Seite ist "
                        + "unverschlüsselt (HTTP), die PIN geht "
                        + "also nur im eigenen WLAN/Hotspot über die Luft. "
                        + "Nicht ins Internet freigeben (kein "
                        + "Port-Forwarding).\">Nur Heimnetz: Diese "
                        + "Seite ist unverschlüsselt (HTTP), die "
                        + "PIN geht also nur im eigenen WLAN über "
                        + "die Luft. Nicht ins Internet freigeben "
                        + "(kein Port-Forwarding).</p></div>")
                .append("<script src=\"/web/i18n.js\"></script>")
                .append("<script src=\"/web/server.js\"></script>");
        return "<!DOCTYPE html><html lang=\"de\" "
                + "data-theme=\"original\"><head>"
                + "<meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width="
                + "device-width, initial-scale=1\">"
                + "<title>Anmelden · DruckWerk</title>"
                + "<link rel=\"icon\" href=\"/web/icon.png\">"
                + "<style>"
                + CSS + "</style></head><body>"
                + body + "</body></html>";
    }

    private String page(String title, String bodyHtml) {
        return "<!DOCTYPE html><html lang=\"de\" "
                + "data-theme=\"original\"><head>"
                + "<meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width="
                + "device-width, initial-scale=1\">"
                + "<title>" + ServerLogic.htmlEscape(title)
                + " · DruckWerk</title>"
                + "<link rel=\"icon\" href=\"/web/icon.png\">"
                + "<style>"
                + CSS + "</style></head><body>"
                + "<main class=\"web-main web-main-narrow\">"
                + "<h1>DruckWerk</h1>"
                + "<p class=\"web-meta\">Lokaler Server · nur "
                + "Heimnetz</p>"
                + "<h2>" + ServerLogic.htmlEscape(title) + "</h2>"
                + bodyHtml
                + "</main></body></html>";
    }

    /* Desktop-Layout wie die App (Seitenleiste), responsiv bis
       Tablet/Handy. Designs Original/Hell/Dunkel über
       html[data-theme], Auswahl speichert der Browser. */
    private static final String CSS =
            "*{box-sizing:border-box}"
            + ":root{--bg:#f5f3e8;--bg2:#ecefe0;--card:#fdfaf0;"
            + "--text:#2e2a22;--muted:#7a7462;--border:#e0d9c4;"
            + "--accent:#b96a28;--accent-bg:#e8710a;--warn:#b23c2a;"
            + "color-scheme:light}"
            + "html[data-theme=hell]{--bg:#ffffff;--bg2:#f4f4f4;"
            + "--card:#ffffff;--text:#1c1c1c;--muted:#666;"
            + "--border:#dddddd;--accent:#b96a28}"
            + "html[data-theme=dunkel]{--bg:#000000;--bg2:#0a0a0a;"
            + "--card:#171717;--text:#f2f2f2;--muted:#aaaaaa;"
            + "--border:#333333;--accent:#ff8a1e;--warn:#ff8a75;"
            + "color-scheme:dark}"
            + "body{font-family:system-ui,Roboto,'Segoe UI',"
            + "sans-serif;margin:0;line-height:1.45;color:var(--text);"
            + "background:linear-gradient(180deg,var(--bg),"
            + "var(--bg2));min-height:100vh}"
            + "#srv-web-app{display:flex;min-height:100vh}"
            + ".web-sidebar{width:248px;flex:none;padding:22px 16px;"
            + "border-right:1px solid var(--border);"
            + "background:var(--card);display:flex;"
            + "flex-direction:column;gap:16px;position:sticky;"
            + "top:0;height:100vh;overflow:auto}"
            + ".web-brand h1{margin:0;font-size:27px}"
            + ".web-nav{display:flex;flex-direction:column;gap:4px}"
            + ".web-nav a{padding:11px 14px;border-radius:12px;"
            + "color:inherit;text-decoration:none;font-weight:600}"
            + ".web-nav a:hover{background:var(--bg2)}"
            + ".web-nav a.web-nav-active{background:var(--accent-bg);"
            + "color:#fff}"
            + ".web-prefs{display:flex;flex-direction:column;gap:8px;"
            + "font-size:14px}"
            + ".web-prefs label{display:flex;justify-content:"
            + "space-between;align-items:center;gap:8px}"
            + ".web-main{flex:1;min-width:0;padding:26px 30px 48px;"
            + "max-width:1280px;margin:0 auto;width:100%}"
            + ".web-main-narrow{max-width:720px}"
            + ".web-main h2{font-size:25px;margin:22px 0 12px}"
            + ".web-main h2:first-child{margin-top:0}"
            + ".web-hero{background:var(--card);border:1px solid "
            + "var(--border);border-radius:16px;padding:18px 20px}"
            + ".web-hero h2{margin-top:0}"
            + ".web-meta{color:var(--muted);font-size:13.5px}"
            + ".web-warn{color:var(--warn);font-weight:600}"
            + ".web-grid{display:grid;grid-template-columns:repeat("
            + "auto-fill,minmax(230px,1fr));gap:14px}"
            + ".web-card{background:var(--card);border:1px solid "
            + "var(--border);border-radius:14px;padding:12px;"
            + "display:flex;flex-direction:column}"
            + ".web-card img{width:100%;height:150px;"
            + "object-fit:cover;border-radius:8px;background:#1b2b31}"
            + ".web-card-big img{height:170px}"
            + ".web-no-thumb{height:150px;display:flex;align-items:"
            + "center;justify-content:center;background:var(--bg2);"
            + "border-radius:8px;font-weight:700}"
            + ".web-no-thumb-small{height:56px;width:76px;flex:none}"
            + ".web-card h3{font-size:15px;margin:8px 0 2px;"
            + "word-break:break-word;flex:1}"
            + ".web-card-actions{display:flex;gap:8px;flex-wrap:wrap;"
            + "margin-top:8px}"
            + ".web-btn{display:inline-block;padding:9px 16px;"
            + "border:1px solid var(--border);border-radius:10px;"
            + "background:var(--card);color:inherit;"
            + "text-decoration:none;font-size:15px;cursor:pointer}"
            + ".web-btn:hover{border-color:var(--accent)}"
            + ".web-btn-primary{background:var(--accent-bg);"
            + "border-color:var(--accent-bg);color:#fff;"
            + "font-weight:700}"
            + ".web-btn-big{padding:13px 20px;font-size:16px;"
            + "flex:1;text-align:center}"
            + ".web-btn-huge{display:block;width:100%;padding:16px;"
            + "font-size:18px;text-align:center;margin:12px 0}"
            + ".web-btn-active{background:var(--accent-bg);color:#fff;"
            + "border-color:var(--accent-bg)}"
            + ".web-btn:disabled{opacity:.5;cursor:not-allowed}"
            + ".web-list{display:flex;flex-direction:column;gap:8px}"
            + ".web-row{display:flex;gap:12px;align-items:center;"
            + "background:var(--card);border:1px solid var(--border);"
            + "border-radius:12px;padding:10px 12px}"
            + ".web-row img{width:76px;height:56px;object-fit:cover;"
            + "border-radius:8px;background:#1b2b31;flex:none}"
            + ".web-row-main{flex:1;min-width:0;word-break:break-word}"
            + ".web-toolbar{display:flex;gap:8px;flex-wrap:wrap;"
            + "margin:12px 0;align-items:center}"
            + ".web-toolbar input[type=search]{flex:1;"
            + "min-width:220px}"
            + "input,select{font-size:16px;padding:10px 12px;"
            + "border:1px solid var(--border);border-radius:10px;"
            + "background:var(--card);color:inherit}"
            + "input:focus,select:focus,button:focus-visible,"
            + "a:focus-visible{outline:2px solid var(--accent);"
            + "outline-offset:2px}"
            + ".web-layout-toggle{display:flex;gap:4px}"
            + ".web-table{border-collapse:collapse;width:100%;"
            + "margin:8px 0 16px}"
            + ".web-table th,.web-table td{text-align:left;"
            + "padding:7px 10px;border-bottom:1px solid "
            + "var(--border);vertical-align:top}"
            + ".web-table th{width:220px}"
            + ".web-camera{max-width:100%;border-radius:12px}"
            + ".web-detail{position:fixed;inset:0;background:"
            + "rgba(0,0,0,.55);overflow:auto;padding:28px 16px;"
            + "z-index:10}"
            + ".web-detail-card{background:var(--card);"
            + "border-radius:16px;max-width:760px;margin:0 auto;"
            + "padding:20px 22px;position:relative}"
            + ".web-detail-close{position:absolute;top:14px;"
            + "right:14px}"
            + ".web-detail-thumb{max-width:100%;max-height:300px;"
            + "border-radius:10px;background:#1b2b31}"
            + ".web-detail canvas{max-width:100%;background:"
            + "var(--bg2);border-radius:10px;touch-action:none}"
            + ".web-layer-label{display:block;margin:10px 0}"
            + ".web-layer-label input{width:100%}"
            + ".web-gen-layout{display:grid;grid-template-columns:"
            + "340px 1fr;gap:22px;align-items:start}"
            + ".web-field{display:block;margin:10px 0;font-weight:600}"
            + ".web-field input,.web-field select{display:block;"
            + "width:100%;margin-top:4px;font-weight:400}"
            + ".web-gen-layout canvas{max-width:100%;background:"
            + "var(--bg2);border-radius:10px}"
            + ".web-drop{border:2px dashed var(--border);"
            + "border-radius:16px;padding:34px 20px;text-align:center;"
            + "background:var(--card)}"
            + ".web-drop-active{border-color:var(--accent-bg);"
            + "background:var(--bg2)}"
            + ".web-login{max-width:440px;margin:8vh auto;padding:26px;"
            + "background:var(--card);border:1px solid var(--border);"
            + "border-radius:18px}"
            + ".web-login h1{margin:0 0 4px}"
            + ".web-pin{display:block;width:100%;font-size:34px;"
            + "letter-spacing:8px;text-align:center;padding:16px;"
            + "margin:14px 0}"
            + "@media (max-width:900px){"
            + "#srv-web-app{flex-direction:column}"
            + ".web-sidebar{width:auto;height:auto;position:static;"
            + "border-right:none;border-bottom:1px solid var(--border)}"
            + ".web-nav{flex-direction:row;flex-wrap:wrap}"
            + ".web-prefs{flex-direction:row;flex-wrap:wrap}"
            + ".web-main{padding:18px 14px 40px}"
            + ".web-gen-layout{grid-template-columns:1fr}"
            + ".web-row{flex-wrap:wrap}"
            + ".web-table th{width:auto}}";


    /* ---------- Antworten ---------- */

    private void writeHtml(Socket socket, int status, String html,
                           String setCookie) throws IOException {
        byte[] bytes = html.getBytes(StandardCharsets.UTF_8);
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 ").append(status).append(' ')
                .append(statusText(status)).append("\r\n");
        appendSecurityHeaders(head);
        head.append("Content-Type: text/html; charset=utf-8\r\n");
        head.append("Cache-Control: no-store\r\n");
        if (setCookie != null) {
            head.append("Set-Cookie: ").append(setCookie)
                    .append("\r\n");
        }
        head.append("Content-Length: ").append(bytes.length)
                .append("\r\nConnection: close\r\n\r\n");
        OutputStream out = socket.getOutputStream();
        out.write(head.toString().getBytes(StandardCharsets.US_ASCII));
        out.write(bytes);
        out.flush();
    }

    private void writeBytes(Socket socket, int status,
                            String contentType, byte[] bytes,
                            String cacheControl) throws IOException {
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 ").append(status).append(' ')
                .append(statusText(status)).append("\r\n");
        appendSecurityHeaders(head);
        head.append("Content-Type: ").append(contentType)
                .append("\r\n");
        head.append("Cache-Control: ").append(cacheControl)
                .append("\r\n");
        head.append("Content-Length: ").append(bytes.length)
                .append("\r\nConnection: close\r\n\r\n");
        OutputStream out = socket.getOutputStream();
        out.write(head.toString().getBytes(StandardCharsets.US_ASCII));
        out.write(bytes);
        out.flush();
    }

    private void writeDownload(Socket socket, String displayName,
                               long length, InputStream in)
            throws IOException {
        writeDownload(socket, displayName, length, in, null);
    }

    private void writeDownload(Socket socket, String displayName,
                               long length, InputStream in,
                               String hash)
            throws IOException {
        String ascii = displayName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (ascii.isEmpty()) ascii = "datei";
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 200 OK\r\n");
        appendSecurityHeaders(head);
        head.append("Content-Type: ")
                .append(ServerLogic.contentTypeFor(displayName))
                .append("\r\n");
        head.append("Content-Disposition: attachment; filename=\"")
                .append(ascii).append("\"; filename*=UTF-8''")
                .append(ServerLogic.urlEncode(displayName))
                .append("\r\n");
        head.append("Cache-Control: no-store\r\n");
        if (hash != null && !hash.isEmpty()) {
            head.append("X-DruckWerk-Sync: 1\r\n");
            head.append("X-Sync-Hash: ").append(hash)
                    .append("\r\n");
            head.append("X-Content-SHA256: ").append(hash)
                    .append("\r\n");
            head.append("ETag: \"").append(hash)
                    .append("\"\r\n");
        }
        head.append("Content-Length: ").append(length)
                .append("\r\nConnection: close\r\n\r\n");
        OutputStream out = socket.getOutputStream();
        out.write(head.toString().getBytes(StandardCharsets.US_ASCII));
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        out.flush();
    }

    private void writeSimple(Socket socket, int status, String text)
            throws IOException {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 " + status + " " + statusText(status)
                + "\r\nContent-Type: text/plain; charset=utf-8\r\n"
                + "X-Content-Type-Options: nosniff\r\n"
                + "Cache-Control: no-store\r\n"
                + "Content-Length: " + bytes.length
                + "\r\nConnection: close\r\n\r\n";
        OutputStream out = socket.getOutputStream();
        out.write(head.getBytes(StandardCharsets.US_ASCII));
        out.write(bytes);
        out.flush();
    }

    private void redirect(Socket socket, String location)
            throws IOException {
        redirectWithCookie(socket, location, null);
    }

    private void redirectWithCookie(Socket socket, String location,
                                    String setCookie)
            throws IOException {
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 303 See Other\r\n");
        appendSecurityHeaders(head);
        head.append("Location: ").append(location).append("\r\n");
        if (setCookie != null) {
            head.append("Set-Cookie: ").append(setCookie)
                    .append("\r\n");
        }
        head.append("Cache-Control: no-store\r\n");
        head.append("Content-Length: 0\r\nConnection: close\r\n\r\n");
        OutputStream out = socket.getOutputStream();
        out.write(head.toString().getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private void methodNotAllowed(Socket socket) throws IOException {
        writeSimple(socket, 405, "Diese Aktion geht hier "
                + "nicht. Bitte Seite neu laden.");
    }

    private static void appendSecurityHeaders(StringBuilder head) {
        head.append("X-Content-Type-Options: nosniff\r\n");
        head.append("X-Frame-Options: DENY\r\n");
        head.append("Referrer-Policy: no-referrer\r\n");
        // Nur eigene Skripte (server.js/i18n.js/generator.js von
        // diesem Server), kein Inline-JS, kein CDN, keine fremden
        // Bilder/Verbindungen. blob: für den Generator-Download.
        head.append("Content-Security-Policy: default-src 'self'; "
                + "script-src 'self'; connect-src 'self'; "
                + "img-src 'self' blob:; style-src 'unsafe-inline'; "
                + "form-action 'self'; base-uri 'none'; "
                + "frame-ancestors 'none'\r\n");
    }

    private static String statusText(int status) {
        switch (status) {
            case 200: return "OK";
            case 303: return "See Other";
            case 400: return "Bad Request";
            case 401: return "Unauthorized";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 409: return "Conflict";
            case 413: return "Payload Too Large";
            case 429: return "Too Many Requests";
            case 500: return "Internal Server Error";
            case 502: return "Bad Gateway";
            case 503: return "Service Unavailable";
            default: return "OK";
        }
    }

    private static void closeQuietly(Socket socket) {
        try {
            socket.close();
        } catch (Exception ignored) { }
    }
}
