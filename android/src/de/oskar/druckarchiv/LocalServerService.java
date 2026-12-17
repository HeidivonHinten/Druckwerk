package de.oskar.druckarchiv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;

/**
 * Vordergrund-Dienst des lokalen Servers – kümmert sich selbst,
 * aber nur, wenn Nutzer den Server in den Einstellungen ausdrücklich
 * eingeschaltet hat. Standardmäßig aus: Dann läuft kein Dienst,
 * kein Watchdog, kein WakeLock und es entsteht keine Last (wichtig
 * für schwache Handys).
 *
 * Solange eingeschaltet:
 * - Dauerhafte Benachrichtigung mit Adresse und Stopp-Knopf.
 * - Watchdog (alle 20 s, leichte Prüfung): HTTP-Teil abgestürzt ->
 *   neu starten; IP geändert -> neu binden; eingestelltes Netz
 *   (WLAN / Hotspot / beides) fehlt -> pausieren und von selbst
 *   weiter, sobald es zurück ist. Hotspot zählt nur, wenn Nutzer
 *   „Auch über Hotspot/mobile Daten erlauben“ eingeschaltet hat
 *   (Standard aus); den Hotspot selbst schaltet er in den
 *   Android-Einstellungen ein, die App braucht dafür keine
 *   neue Berechtigung.
 * - Auto-Aus nach eingestellter Zeit / bei niedrigem Akku.
 * - WakeLock nur, wenn eingestellt und nur solange der Server
 *   wirklich läuft.
 * - START_STICKY: Android startet den Dienst nach Prozess-Kill neu,
 *   solange der Server eingeschaltet ist. Trotzdem kann
 *   Android/Xiaomi Hintergrunddienste beenden – das sagt die
 *   Einstellungen-Oberfläche ehrlich (Autostart/Akku-Ausnahme nur
 *   auf des Nutzers Einschalten hin).
 *
 * FGS-Typ specialUse: dataSync hätte ab Android 15 ein
 * 6-Stunden-Limit und dürfte nicht vom BootReceiver starten;
 * specialUse ist der ehrliche Typ für einen nutzergestarteten
 * Heimnetz-Server ohne passendere Kategorie.
 */
public class LocalServerService extends Service {
    static final String ACTION_START =
            "de.oskar.druckarchiv.SERVER_START";
    static final String ACTION_STOP =
            "de.oskar.druckarchiv.SERVER_STOP";
    private static final int NOTIFICATION_ID = 47120;
    private static final String CHANNEL_ID = "local_server";
    private static final long WATCHDOG_MS = 20000;

    private static volatile boolean runningFlag;

    // Kein Context in Feld-Initialisierern (Startabsturz-Regel):
    // alles Lazy in onCreate/onStartCommand.
    private ServerStore store;
    private LocalHttpServer http;
    private Handler handler;
    private PowerManager.WakeLock wakeLock;
    private ConnectivityManager.NetworkCallback networkCallback;
    private String lastNotificationText;
    private int bindFailures;
    private int bindSkipTicks;
    private boolean stopping;

    public static boolean isRunning() {
        return runningFlag;
    }

    /**
     * Einstellungen anwenden: eingeschaltet -> Dienst starten,
     * ausgeschaltet -> Dienst stoppen. Wird von der Bridge nach
     * jedem Speichern aufgerufen (Hook im Bericht).
     */
    public static void syncWithSettings(Context context) {
        ServerStore store = new ServerStore(context);
        ServerLogic.Settings settings = store.loadSettings();
        if (settings.enabled) {
            start(context);
        } else {
            stop(context);
        }
    }

    public static void start(Context context) {
        Intent intent = new Intent(context, LocalServerService.class);
        intent.setAction(ACTION_START);
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Exception e) {
            // Z. B. Hintergrund-Start nicht erlaubt (Boot/Xiaomi):
            // ehrlich vermerken statt still zu scheitern.
            new ServerStore(context).setRuntime(
                    ServerStore.STATE_ERROR, "",
                    "Server konnte nicht gestartet werden. Bitte "
                    + "App öffnen und erneut einschalten; bei "
                    + "Xiaomi ggf. Autostart für Druckarchiv "
                    + "erlauben (Einstellungen → Lokaler Server).",
                    0);
        }
    }

    public static void stop(Context context) {
        if (runningFlag) {
            Intent intent = new Intent(context,
                    LocalServerService.class);
            intent.setAction(ACTION_STOP);
            try {
                context.startService(intent);
                return;
            } catch (Exception ignored) { }
        }
        ServerStore store = new ServerStore(context);
        if (!ServerStore.STATE_OFF.equals(store.runtimeState())) {
            store.setRuntime(ServerStore.STATE_OFF, "", "", 0);
        }
        // Sonst Auto-Aus-/Fehlermeldung für die Anzeige behalten.
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        store = new ServerStore(this);
        handler = new Handler(Looper.getMainLooper());
        registerNetworkCallback();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (store == null) store = new ServerStore(this);
        if (handler == null) {
            handler = new Handler(Looper.getMainLooper());
        }
        String action = intent == null ? null : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            // Stopp-Knopf in der Benachrichtigung: auch die
            // Einstellung aus, damit Watchdog/Boot nicht neu starten.
            ServerLogic.Settings settings = store.loadSettings();
            settings.enabled = false;
            store.saveSettings(settings);
            shutdown("");
            return START_NOT_STICKY;
        }
        ServerLogic.Settings settings = store.loadSettings();
        if (!settings.enabled) {
            // Sticky-Neustart, obwohl inzwischen aus: nichts tun.
            shutdown("");
            return START_NOT_STICKY;
        }
        stopping = false;
        runningFlag = true;
        // Vordergrund sofort (Android-Frist), Adresse folgt gleich.
        showNotification("Lokaler Server startet …", true);
        evaluate();
        scheduleWatchdog();
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // App aus „Letzte Apps“ gewischt: Server läuft weiter,
        // solange er eingeschaltet ist (Benachrichtigung bleibt).
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        stopping = true;
        runningFlag = false;
        if (handler != null) handler.removeCallbacksAndMessages(null);
        unregisterNetworkCallback();
        stopHttp();
        releaseWakeLock();
        super.onDestroy();
    }

    /* ---------- Watchdog / Zustandsmaschine ---------- */

    private final Runnable watchdog = new Runnable() {
        @Override public void run() {
            if (stopping) return;
            evaluate();
            scheduleWatchdog();
        }
    };

    private void scheduleWatchdog() {
        if (handler == null || stopping) return;
        handler.removeCallbacks(watchdog);
        handler.postDelayed(watchdog, WATCHDOG_MS);
    }

    private synchronized void evaluate() {
        if (stopping) return;
        ServerLogic.Settings settings = store.loadSettings();
        if (!settings.enabled) {
            shutdown("");
            return;
        }
        String block = ServerLogic.startBlockReason(settings,
                store.hasPin());
        if (block != null) {
            // Fail closed: ohne PIN (und Schutz an) kein Server.
            settings.enabled = false;
            store.saveSettings(settings);
            shutdown(block);
            return;
        }
        long now = System.currentTimeMillis();
        long startedAt = store.runtimeStartedAt();
        if (startedAt <= 0) {
            startedAt = now;
            store.setRuntime(store.runtimeState(),
                    store.runtimeAddress(), store.runtimeMessage(),
                    startedAt);
        }
        String autoStop = ServerLogic.autoStopReason(settings,
                startedAt, now, batteryPercent(), isCharging());
        if (autoStop != null) {
            settings.enabled = false;
            store.saveSettings(settings);
            shutdown(ServerLogic.autoStopText(autoStop));
            return;
        }

        List<String[]> candidates = interfaceCandidates();
        String bindIp = ServerLogic.chooseBindAddress(candidates,
                settings);
        if (bindIp == null) {
            stopHttp();
            releaseWakeLock();
            store.setRuntimeKind("");
            String message = ServerLogic.waitingMessage(settings);
            store.setRuntime(ServerStore.STATE_WAITING, "", message,
                    startedAt);
            showNotification(message);
            return;
        }
        String bindKind = ServerLogic.bindNetworkKind(candidates,
                bindIp);

        boolean needRestart = http == null || !http.isAlive()
                || !bindIp.equals(http.bindIp());
        if (needRestart) {
            if (bindSkipTicks > 0) {
                bindSkipTicks--;
                return;
            }
            stopHttp();
            LocalHttpServer next = new LocalHttpServer(this, store,
                    bindIp);
            try {
                next.start();
                http = next;
                bindFailures = 0;
            } catch (Exception e) {
                http = null;
                bindFailures++;
                // Backoff: 20 s, 40 s, 80 s … (Watchdog-Takte).
                bindSkipTicks = Math.min(1 << Math.min(bindFailures,
                        4), 16);
                String message = "Server konnte auf " + bindIp + ":"
                        + ServerLogic.PORT + " nicht starten "
                        + "(Port belegt?). Neuer Versuch läuft "
                        + "automatisch.";
                store.setRuntime(ServerStore.STATE_ERROR, "",
                        message, startedAt);
                showNotification(message);
                return;
            }
        }

        updateWakeLock(settings);
        String address = bindIp;
        store.setRuntimeKind(bindKind);
        String message = "Läuft über "
                + ServerLogic.networkKindLabel(bindKind)
                + ": http://" + address + ":" + ServerLogic.PORT
                + (settings.pinProtection ? " (PIN-Schutz an)"
                        : " (ohne PIN!)")
                + (settings.allowUpload ? ", Upload erlaubt"
                        : ", nur lesend")
                + ("hotspot".equals(bindKind)
                        ? ". Achtung: kann mobiles Datenvolumen "
                                + "verbrauchen – danach Server und "
                                + "Hotspot wieder aus."
                        : "");
        store.setRuntime(ServerStore.STATE_RUNNING, address, message,
                startedAt);
        showNotification(message);
    }

    private void shutdown(String message) {
        stopping = true;
        runningFlag = false;
        if (handler != null) handler.removeCallbacksAndMessages(null);
        stopHttp();
        releaseWakeLock();
        if (store != null) {
            store.setRuntimeKind("");
            store.setRuntime(ServerStore.STATE_OFF, "",
                    message == null ? "" : message, 0);
        }
        try {
            stopForeground(true);
        } catch (Exception ignored) { }
        stopSelf();
    }

    private void stopHttp() {
        if (http != null) {
            http.stop();
            http = null;
        }
    }

    /* ---------- Netzwerk ---------- */

    private List<String[]> interfaceCandidates() {
        List<String[]> out = new ArrayList<String[]>();
        try {
            Enumeration<NetworkInterface> ifaces =
                    NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback()) continue;
                Enumeration<InetAddress> addresses =
                        iface.getInetAddresses();
                while (addresses.hasMoreElements()) {
                    InetAddress address = addresses.nextElement();
                    if (address instanceof Inet4Address) {
                        out.add(new String[] { iface.getName(),
                                address.getHostAddress() });
                    }
                }
            }
        } catch (Exception ignored) { }
        return out;
    }

    private boolean hasWifi(List<String[]> candidates) {
        for (String[] c : candidates) {
            if (ServerLogic.isWifiClientInterface(c[0])
                    && ServerLogic.isLanIpv4(c[1])) {
                return true;
            }
        }
        // Fallback über ConnectivityManager (z. B. WLAN-Schnittstelle
        // heißt anders): aktiver Transport WLAN?
        try {
            ConnectivityManager cm = (ConnectivityManager)
                    getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network network = cm.getActiveNetwork();
            if (network == null) return false;
            NetworkCapabilities caps =
                    cm.getNetworkCapabilities(network);
            return caps != null && caps.hasTransport(
                    NetworkCapabilities.TRANSPORT_WIFI);
        } catch (Exception e) {
            return false;
        }
    }

    private void registerNetworkCallback() {
        try {
            ConnectivityManager cm = (ConnectivityManager)
                    getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network network) {
                    postEvaluate();
                }
                @Override public void onLost(Network network) {
                    postEvaluate();
                }
                @Override public void onCapabilitiesChanged(
                        Network network, NetworkCapabilities caps) {
                    postEvaluate();
                }
            };
            cm.registerNetworkCallback(
                    new NetworkRequest.Builder().build(),
                    networkCallback);
        } catch (Exception ignored) {
            networkCallback = null;
        }
    }

    private void postEvaluate() {
        if (handler == null || stopping) return;
        // Kurz sammeln (Netzwechsel feuert mehrfach), dann prüfen:
        // IP-Wechsel wird so fast sofort übernommen.
        handler.removeCallbacks(evaluateSoon);
        handler.postDelayed(evaluateSoon, 1000);
    }

    private final Runnable evaluateSoon = new Runnable() {
        @Override public void run() {
            if (!stopping && runningFlag) evaluate();
        }
    };

    private void unregisterNetworkCallback() {
        try {
            if (networkCallback != null) {
                ConnectivityManager cm = (ConnectivityManager)
                        getSystemService(
                                Context.CONNECTIVITY_SERVICE);
                if (cm != null) {
                    cm.unregisterNetworkCallback(networkCallback);
                }
            }
        } catch (Exception ignored) { }
        networkCallback = null;
    }

    /* ---------- Akku / WakeLock ---------- */

    private Intent batteryIntent() {
        try {
            return registerReceiver(null, new IntentFilter(
                    Intent.ACTION_BATTERY_CHANGED));
        } catch (Exception e) {
            return null;
        }
    }

    private int batteryPercent() {
        Intent intent = batteryIntent();
        if (intent == null) return -1;
        int level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL,
                -1);
        int scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE,
                -1);
        if (level < 0 || scale <= 0) return -1;
        return Math.round(level * 100f / scale);
    }

    private boolean isCharging() {
        Intent intent = batteryIntent();
        if (intent == null) return false;
        int status = intent.getIntExtra(BatteryManager.EXTRA_STATUS,
                -1);
        return status == BatteryManager.BATTERY_STATUS_CHARGING
                || status == BatteryManager.BATTERY_STATUS_FULL;
    }

    private void updateWakeLock(ServerLogic.Settings settings) {
        if (settings.wakeLock && http != null && http.isAlive()) {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(
                        Context.POWER_SERVICE);
                if (pm == null) return;
                wakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "Druckarchiv:LokalerServer");
                wakeLock.setReferenceCounted(false);
            }
            if (!wakeLock.isHeld()) {
                // Obergrenze als Notbremse; Watchdog hält ihn bei
                // Bedarf, Stopp gibt ihn immer frei.
                wakeLock.acquire(24L * 60 * 60 * 1000);
            }
        } else {
            releaseWakeLock();
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) { }
    }

    /* ---------- Benachrichtigung ---------- */

    private void showNotification(String text) {
        showNotification(text, false);
    }

    private void showNotification(String text, boolean force) {
        // force bei jedem startForegroundService: Android verlangt
        // startForeground() innerhalb weniger Sekunden, sonst Kill.
        if (!force && text != null
                && text.equals(lastNotificationText) && runningFlag) {
            return; // Watchdog: nicht alle 20 s neu setzen
        }
        lastNotificationText = text;
        try {
            NotificationManager nm = (NotificationManager)
                    getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && Build.VERSION.SDK_INT >= 26) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID, "Lokaler Server",
                        NotificationManager.IMPORTANCE_LOW);
                channel.setDescription("Läuft nur, wenn der lokale "
                        + "Server in den Einstellungen eingeschaltet "
                        + "ist.");
                nm.createNotificationChannel(channel);
            }
            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent openIntent = PendingIntent.getActivity(
                    this, 0, open,
                    PendingIntent.FLAG_UPDATE_CURRENT
                            | PendingIntent.FLAG_IMMUTABLE);
            Intent stop = new Intent(this, LocalServerService.class);
            stop.setAction(ACTION_STOP);
            PendingIntent stopIntent = PendingIntent.getService(
                    this, 1, stop,
                    PendingIntent.FLAG_UPDATE_CURRENT
                            | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(this, CHANNEL_ID)
                    : new Notification.Builder(this);
            Notification notification = builder
                    .setSmallIcon(
                            android.R.drawable.stat_sys_upload)
                    .setContentTitle("Lokaler Server")
                    .setContentText(text)
                    .setStyle(new Notification.BigTextStyle()
                            .bigText(text))
                    .setContentIntent(openIntent)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .addAction(new Notification.Action.Builder(
                            android.R.drawable.ic_menu_close_clear_cancel,
                            "Stopp", stopIntent).build())
                    .build();
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFICATION_ID, notification,
                        ServiceInfo
                                .FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, notification, 0);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            // Benachrichtigung/FGS darf den Dienst nicht crashen;
            // Status steht zusätzlich in den Einstellungen.
            if (store != null) {
                store.setRuntime(ServerStore.STATE_ERROR,
                        store.runtimeAddress(),
                        "Vordergrund-Dienst konnte nicht gestartet "
                        + "werden. Bitte App öffnen und Server "
                        + "erneut einschalten.",
                        store.runtimeStartedAt());
            }
        }
    }
}
