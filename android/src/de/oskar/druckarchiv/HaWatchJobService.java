package de.oskar.druckarchiv;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Begrenzter Hintergrund-Check (Etappe C), nur wenn Nutzer ihn in der
 * App ausdrücklich einschaltet und nur während eines laufenden Drucks:
 * Android erlaubt periodische Jobs frühestens alle 15 Minuten, öfter
 * geht ohne Vordergrund-Dienst nicht – das sagt die Oberfläche ehrlich.
 * Der Job endet von selbst, sobald kein Druck mehr läuft (spätestens
 * nach 96 Prüfungen ≈ 24 Std.), und Nutzer kann ihn jederzeit in der
 * App stoppen. Kein Neustart nach Handy-Neustart (keine zusätzliche
 * Berechtigung dafür). Gelesen wird nur /api/states von Home
 * Assistant, bei Netzwerkfehlern über die gespeicherte
 * Ausweich-Adresse (zuhause <-> fern); der Token bleibt in Java
 * (HaStore/Keystore). Grenzen und Berechtigungen unverändert.
 */
public class HaWatchJobService extends JobService {
    static final int JOB_ID = 47110;
    private static final int MAX_CHECKS = 96;
    private Thread worker;
    private volatile boolean stopped;

    static void schedule(Context context) {
        try {
            JobScheduler scheduler = (JobScheduler) context
                    .getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            JobInfo info = new JobInfo.Builder(JOB_ID,
                    new ComponentName(context, HaWatchJobService.class))
                    .setPeriodic(15L * 60L * 1000L)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .build();
            scheduler.schedule(info);
        } catch (Exception ignored) { }
    }

    static void cancel(Context context) {
        try {
            JobScheduler scheduler = (JobScheduler) context
                    .getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler != null) scheduler.cancel(JOB_ID);
        } catch (Exception ignored) { }
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        stopped = false;
        worker = new Thread(new Runnable() {
            @Override public void run() {
                boolean keepGoing = checkOnce();
                jobFinished(params, keepGoing && !stopped);
                if (!keepGoing) cancel(getApplicationContext());
            }
        });
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        stopped = true;
        return false;
    }

    /** true = weiter prüfen (Druck läuft noch), false = Job beenden. */
    private boolean checkOnce() {
        try {
            HaStore store = new HaStore(this);
            if (!store.isConfigured()) return false;
            String raw = store.watchConfig();
            if (raw.isEmpty()) return false;
            JSONObject config = new JSONObject(raw);
            if (!config.optBoolean("enabled", false)) return false;
            JSONArray printers = config.optJSONArray("printers");
            if (printers == null || printers.length() == 0) return false;
            int checks = config.optInt("checks", 0) + 1;
            config.put("checks", checks);

            JSONArray states = fetchStates(store);
            if (states == null) {
                store.saveWatchConfig(config.toString());
                return checks < MAX_CHECKS;
            }
            JSONArray events = parseArray(store.watchEvents());
            boolean anyActive = false;
            for (int i = 0; i < printers.length(); i++) {
                JSONObject p = printers.getJSONObject(i);
                String entity = p.optString("statusEntity", "");
                String prev = p.optString("lastClass", "unknown");
                String next = "unknown";
                for (int j = 0; j < states.length(); j++) {
                    JSONObject s = states.optJSONObject(j);
                    if (s != null && entity.equals(
                            s.optString("entity_id"))) {
                        next = HaLogic.stateClass(s.optString("state"));
                        break;
                    }
                }
                String event = HaLogic.transitionEvent(prev, next);
                if (event != null) {
                    String printerName = p.optString("name", "Drucker");
                    String fileName = p.optString("fileName", "");
                    String title = "fertig".equals(event)
                            ? "Druck fertig: " + printerName
                            : "pausiert".equals(event)
                            ? "Druck pausiert: " + printerName
                            : "Druck-Problem: " + printerName;
                    String text = (fileName.isEmpty() ? "" : fileName + " · ")
                            + ("fertig".equals(event)
                            ? "Der Druck ist fertig. Bitte Teil vom Bett "
                              + "nehmen und Bett sauber machen."
                            : "pausiert".equals(event)
                            ? "Der Druck ist pausiert."
                            : "Der Druck meldet einen Fehler oder wurde "
                              + "abgebrochen. Bitte am Drucker schauen.");
                    JSONObject notifyEvents =
                            config.optJSONObject("notifyEvents");
                    if (notifyEvents == null
                            || notifyEvents.optBoolean(event, true)) {
                        HaClient.showNotification(this, title, text,
                                1000 + i);
                    }
                    JSONObject ev = new JSONObject();
                    ev.put("key", p.optString("key", ""));
                    ev.put("event", event);
                    ev.put("result", HaLogic.historyResultFor(event));
                    ev.put("historyId", p.optString("historyId", ""));
                    ev.put("printerName", printerName);
                    ev.put("fileName", fileName);
                    ev.put("ts", System.currentTimeMillis());
                    events.put(ev);
                }
                if (!"unknown".equals(next)) p.put("lastClass", next);
                if ("printing".equals(next) || "paused".equals(next)) {
                    anyActive = true;
                }
            }
            store.saveWatchEvents(events.toString());
            store.saveWatchConfig(config.toString());
            return anyActive && checks < MAX_CHECKS;
        } catch (Exception e) {
            return false;
        }
    }

    private static JSONArray parseArray(String raw) {
        try {
            return raw == null || raw.isEmpty()
                    ? new JSONArray() : new JSONArray(raw);
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    /**
     * Nur lesend: GET /api/states, zuletzt erreichte Adresse zuerst,
     * dann die andere (zuhause <-> fern, falls gespeichert).
     * Ausweichen nur bei Netzwerkfehlern ohne Antwort: Antwortet
     * Home Assistant (z. B. 401 Token falsch), ist die andere
     * Adresse derselbe Server – kein zweiter Versuch.
     */
    private JSONArray fetchStates(HaStore store) {
        String token = store.tokenForRequest();
        if (token == null) return null;
        for (String base : HaLogic.orderedBases(store.activeUrl(),
                store.localUrl(), store.remoteUrl())) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(base + "/api/states")
                        .openConnection();
                conn.setRequestProperty("Authorization", "Bearer " + token);
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(30000);
                if (conn.getResponseCode() != 200) return null;
                try (InputStream in = conn.getInputStream();
                     ByteArrayOutputStream out =
                             new ByteArrayOutputStream()) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (out.size() + n > 10 * 1024 * 1024) return null;
                        out.write(buf, 0, n);
                    }
                    store.setActiveUrl(base);
                    return new JSONArray(new String(out.toByteArray(),
                            StandardCharsets.UTF_8));
                }
            } catch (Exception e) {
                // nächste Adresse versuchen (nur lesend)
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }
}
