package de.oskar.druckarchiv;

import java.net.URI;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reine Logik der Home-Assistant-Brücke (Etappe C), ohne Android-
 * Abhängigkeiten und damit per JVM-Test prüfbar: Adress-Prüfung,
 * deutsche Fehlertexte, Statuswechsel für Benachrichtigungen.
 *
 * Sicherheitsregeln:
 * - Der Long-Lived Token lebt nur verschlüsselt im Android Keystore
 *   (HaStore) und wird nur in Java für den Authorization-Header
 *   entschlüsselt. Er geht nie an die Web-Oberfläche, nie in Logs,
 *   nie in Fehlermeldungen, nie in die Sicherung.
 * - http (unverschlüsselt) nur zu Adressen im Heimnetz (private IP,
 *   .local, localhost, einfacher Hostname ohne Punkt). Für fern
 *   (Domain/DDNS) ist https Pflicht, sonst ginge der Token im
 *   Klartext durchs Internet.
 */
public final class HaLogic {
    private HaLogic() { }

    /** HA nimmt über /api/file_upload nur begrenzt große Dateien an
     *  (aiohttp-Standard client_max_size 16 MB für die ganze Anfrage).
     *  Ab 10 MB warnen, über 15,5 MB ehrlich ablehnen. */
    public static final long HA_UPLOAD_WARN_BYTES = 10L * 1024 * 1024;
    public static final long HA_UPLOAD_MAX_BYTES =
            15L * 1024 * 1024 + 512L * 1024;

    /** Gesamt-Zeitbudget für lesende HA-Aufrufe (Status/Services),
     *  über beide Adressen zusammen – nicht je Adresse. Vorher:
     *  8 s Verbinden + 30 s Lesen je Adresse, also bis ~76 s
     *  „wird geladen …“. Die Oberfläche bricht zusätzlich nach
     *  10 s ab (HA_STATUS_TIMEOUT_MS in ha.js). */
    public static final int HA_READ_BUDGET_MS = 10000;
    public static final int HA_CAMERA_BUDGET_MS = 12000;
    /** Gesamt-Zeitbudget der lesenden Start-Angaben-Discovery
     *  (Entitäten + Aktionen + Registry per WebSocket). */
    public static final int HA_DISCOVERY_BUDGET_MS = 24000;

    /** Nur diese drei lesenden Registry-Kommandos gehen über die
     *  HA-WebSocket-API – nichts anderes (Allowlist). */
    public static boolean isAllowedWsCommand(String type) {
        return "config_entries/get".equals(type)
                || "config/device_registry/list".equals(type)
                || "config/entity_registry/list".equals(type);
    }

    /** Verbindungs-Timeout aus dem Restbudget ableiten. */
    public static int connectTimeoutMs(int budgetMs) {
        if (budgetMs <= 0) return 4000;
        return Math.max(1200, Math.min(4000, budgetMs / 3));
    }

    /** Lese-Timeout aus dem Restbudget ableiten. */
    public static int readTimeoutMs(int budgetMs) {
        if (budgetMs <= 0) return 8000;
        return Math.max(1500, Math.min(8000,
                budgetMs - connectTimeoutMs(budgetMs)));
    }

    /**
     * Adresse normalisieren und prüfen. Liefert die normalisierte
     * Basis-URL (ohne Schrägstrich am Ende) oder null, wenn ungültig.
     * Erlaubt: http://192.168.1.10:8123, http://homeassistant.local:8123,
     * https://ha.example.de (ggf. mit Pfad-Prefix hinter Reverse-Proxy).
     * Verboten: Zugangsdaten in der URL, Query/Fragment, http zu
     * öffentlichen Adressen.
     */
    public static String normalizeBaseUrl(String raw) {
        if (raw == null) return null;
        String s = raw.trim();
        if (s.isEmpty() || s.length() > 300) return null;
        if (s.indexOf(' ') >= 0 || s.indexOf('?') >= 0
                || s.indexOf('#') >= 0) return null;
        String lower = s.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            // Ohne Schema: nur Heimnetz-Adressen als http annehmen,
            // alles andere muss Nutzer ausdrücklich mit https:// angeben.
            s = "http://" + s;
            lower = s.toLowerCase(Locale.ROOT);
        }
        URI uri;
        try {
            uri = new URI(s);
        } catch (Exception e) {
            return null;
        }
        String scheme = uri.getScheme() == null ? ""
                : uri.getScheme().toLowerCase(Locale.ROOT);
        String host = uri.getHost();
        if (host == null || host.isEmpty()) return null;
        if (uri.getUserInfo() != null) return null;
        int port = uri.getPort();
        if (port == 0 || port > 65535) return null;
        host = host.toLowerCase(Locale.ROOT);
        if ("http".equals(scheme) && !isLocalHost(host)) return null;
        if (!"http".equals(scheme) && !"https".equals(scheme)) return null;
        String path = uri.getPath() == null ? "" : uri.getPath();
        while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
        if (path.contains("..")) return null;
        StringBuilder out = new StringBuilder();
        out.append(scheme).append("://").append(host);
        if (port > 0) out.append(':').append(port);
        out.append(path);
        return out.toString();
    }

    /** Heimnetz-Host? Private/Loopback-IP, .local, .lan/.home/.internal,
     *  localhost oder einfacher Name ohne Punkt (z. B. "homeassistant"). */
    public static boolean isLocalHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        if (h.equals("localhost") || h.endsWith(".local")
                || h.endsWith(".lan") || h.endsWith(".home")
                || h.endsWith(".internal") || h.indexOf('.') < 0) {
            return true;
        }
        int[] ip = parseIpv4(h);
        if (ip == null) return false;
        if (ip[0] == 10 || ip[0] == 127) return true;
        if (ip[0] == 172 && ip[1] >= 16 && ip[1] <= 31) return true;
        if (ip[0] == 192 && ip[1] == 168) return true;
        if (ip[0] == 169 && ip[1] == 254) return true; // link-local
        if (ip[0] == 100 && ip[1] >= 64 && ip[1] <= 127) return true; // CGNAT/Tailscale
        return false;
    }

    private static int[] parseIpv4(String h) {
        String[] parts = h.split("\\.");
        if (parts.length != 4) return null;
        int[] ip = new int[4];
        for (int i = 0; i < 4; i++) {
            if (parts[i].isEmpty() || parts[i].length() > 3) return null;
            for (int j = 0; j < parts[i].length(); j++) {
                if (!Character.isDigit(parts[i].charAt(j))) return null;
            }
            ip[i] = Integer.parseInt(parts[i]);
            if (ip[i] > 255) return null;
        }
        return ip;
    }

    /** Entity-ID-Format prüfen (domain.name), bevor sie in eine URL geht. */
    public static boolean isEntityId(String id) {
        return id != null && id.matches("[a-z0-9_]+\\.[a-z0-9_]+");
    }

    /** Service-Domain/-Name prüfen, bevor sie in eine URL gehen. */
    public static boolean isServicePart(String s) {
        return s != null && s.matches("[a-z0-9_]{1,64}");
    }

    /**
     * Deutscher Fehlertext zu einem HTTP-Status von Home Assistant.
     * kind: "test" | "status" | "control" | "upload" | "start" | "camera".
     * Enthält nie Antwort-Inhalte und nie den Token.
     */
    public static String httpErrorText(int status, String kind) {
        if (status == 401 || status == 403) {
            return "Home Assistant hat den Token abgelehnt ("
                    + status + "). Er ist falsch, abgelaufen oder wurde "
                    + "in Home Assistant gelöscht. Bitte in Home Assistant "
                    + "unter Profil → Sicherheit einen neuen Long-Lived "
                    + "Token erstellen und hier neu eintragen.";
        }
        if (status == 404) {
            if ("camera".equals(kind)) {
                return "Diese Kamera-Entität gibt es in Home Assistant "
                        + "nicht (mehr). Bitte unten eine andere Kamera "
                        + "auswählen.";
            }
            if ("start".equals(kind) || "control".equals(kind)) {
                return "Home Assistant kennt diese Aktion nicht (404). "
                        + "Die Anycubic-Integration fehlt oder ist eine "
                        + "andere Version als erwartet. Bitte in Home "
                        + "Assistant prüfen, ob die Integration "
                        + "„Anycubic Cloud“ eingerichtet ist.";
            }
            return "Home Assistant hat die Anfrage nicht gefunden (404). "
                    + "Stimmt die Adresse (Port 8123)?";
        }
        if (status == 400) {
            return "Home Assistant hat die Anfrage als ungültig abgelehnt "
                    + "(400). Vermutlich fehlt eine Zuordnung (Drucker/"
                    + "Entität) oder die Integration erwartet andere "
                    + "Angaben. Bitte Zuordnung unten prüfen.";
        }
        if (status == 413) {
            return "Die Datei ist für Home Assistant zu groß (413). "
                    + "Home Assistant nimmt über diesen Weg nur etwa "
                    + "10–16 MB an. Bitte stattdessen „Über Cloud "
                    + "drucken“ nehmen.";
        }
        if (status >= 500 && "camera".equals(kind)) {
            return cameraServerErrorText(status);
        }
        if (status >= 500) {
            return "Home Assistant meldet einen internen Fehler ("
                    + status + "). Bitte in Home Assistant ins Protokoll "
                    + "schauen und es später erneut versuchen. Es wurde "
                    + "nichts automatisch wiederholt.";
        }
        if (status >= 300 && status < 400) {
            return "Die eingetragene Adresse leitet auf eine andere "
                    + "Adresse um (" + status + "). Bitte die Adresse "
                    + "eintragen, unter der Home Assistant direkt "
                    + "antwortet (von fern mit https://).";
        }
        return "Home Assistant hat unerwartet geantwortet (" + status
                + "). Es wurde nichts automatisch wiederholt.";
    }

    /** Verständlicher deutscher Text, wenn die Druckerkamera in
     *  Home Assistant mit internem Fehler (500) antwortet – z. B.
     *  „Live view“-Platzhalter ohne Standbild. */
    public static String cameraServerErrorText(int status) {
        return "Home Assistant meldet einen internen Fehler ("
                + status + ") bei der Druckerkamera. Die "
                + "Live-Ansicht der Integration liefert gerade "
                + "kein Standbild (in Home Assistant steht dann "
                + "oft nur „Live view“). Standbild, Live-Stream "
                + "und entity_picture wurden versucht. Bitte "
                + "„Erneut laden“ tippen; bleibt es dabei, in "
                + "Home Assistant prüfen, ob die Druckerkamera "
                + "dort ein Bild zeigt, und ggf. die Integration "
                + "neu laden. Eine andere Kamera wird nicht "
                + "automatisch genommen.";
    }

    /** entity_picture nur als relativer HA-Kamera-Pfad zur
     *  selben Entität akzeptieren (kein fremder Host, kein
     *  Pfad-Ausbruch). Der signierte Token in der Query wird
     *  nie geloggt/angezeigt, nur an HA zurückgeschickt. */
    public static boolean isValidEntityPicture(String path,
            String entityId) {
        if (path == null || entityId == null) return false;
        String prefix = "/api/camera_proxy/" + entityId;
        if (!path.startsWith(prefix)) return false;
        String rest = path.substring(prefix.length());
        if (rest.isEmpty()) return true;
        if (!rest.startsWith("?")) return false;
        return !rest.contains("..") && !rest.contains("\\")
                && !rest.contains(" ") && rest.length() < 512;
    }

    /** Erstes vollständiges JPEG aus einem MJPEG-Live-Stream
     *  (multipart) schneiden, sonst null. */
    public static byte[] extractJpeg(byte[] data) {
        if (data == null) return null;
        int start = -1;
        for (int i = 0; i + 1 < data.length; i++) {
            if ((data[i] & 0xff) == 0xff
                    && (data[i + 1] & 0xff) == 0xd8) {
                start = i;
                break;
            }
        }
        if (start < 0) return null;
        for (int i = start + 2; i + 1 < data.length; i++) {
            if ((data[i] & 0xff) == 0xff
                    && (data[i + 1] & 0xff) == 0xd9) {
                int len = i + 2 - start;
                byte[] out = new byte[len];
                System.arraycopy(data, start, out, 0, len);
                return out;
            }
        }
        return null;
    }

    /**
     * Maschinenlesbare Fehlerart für die Oberfläche (Vertrag v2.3):
     * "unreachable" | "auth" | "not_found" | "integration" |
     * "too_large" | "server" | "invalid" | "camera" | "".
     * kind wie bei httpErrorText. Status 0 heißt: keine Antwort
     * (Netzwerk) – lokale Prüf-Fehler setzt HaClient ausdrücklich
     * auf "invalid"/"camera", statt diese Zuordnung zu nutzen.
     */
    public static String errorKindFor(int status, String kind) {
        if (status == 401 || status == 403) return "auth";
        if (status == 413) return "too_large";
        if (status == 404) {
            if ("start".equals(kind) || "control".equals(kind)) {
                return "integration";
            }
            return "not_found";
        }
        if (status >= 500) {
            return "camera".equals(kind) ? "camera_500" : "server";
        }
        if (status == 0) return "unreachable";
        return "invalid";
    }

    /**
     * Darf nach einem Fehlschlag die andere Adresse versucht werden?
     * Nur bei Netzwerkfehlern ohne Antwort des Servers: Hat Home
     * Assistant geantwortet (401/403/404/500 …), hilft die andere
     * Adresse nicht – gleicher Server, gleicher Token. Lesende
     * Aufrufe (actionKind "read": Status, Kamera, Test) dürfen immer
     * ausweichen. Steuer-/Upload-/Start-Aktionen nur, wenn die
     * Anfrage nachweislich nicht gesendet wurde (Verbindungsaufbau
     * gescheitert, maybeSent == false) – sonst könnte der Befehl
     * schon angekommen sein und ein zweiter Versuch ihn doppelt
     * auslösen.
     */
    public static boolean fallbackAllowed(String actionKind, int status,
                                          boolean maybeSent,
                                          boolean networkError) {
        if (!networkError || status != 0) return false;
        if ("read".equals(actionKind)) return true;
        return !maybeSent;
    }

    /** Adressen in Versuchsreihenfolge: zuletzt erreichte zuerst,
     *  dann die andere; ohne Dubletten und ohne leere Einträge. */
    public static List<String> orderedBases(String active, String local,
                                            String remote) {
        List<String> out = new ArrayList<>();
        String[] all = {active, local, remote};
        for (String base : all) {
            if (base != null && !base.isEmpty() && !out.contains(base)) {
                out.add(base);
            }
        }
        return out;
    }

    /** "zuhause" | "fern" | "" zu einer Adresse (nie die Adresse selbst
     *  an die Oberfläche geben, nur diese Bezeichnung). */
    public static String viaOf(String base, String local, String remote) {
        if (base == null || base.isEmpty()) return "";
        if (base.equals(remote) && !base.equals(local)) return "fern";
        if (base.equals(local)) return "zuhause";
        return "";
    }

    /** Deutscher Text, wenn HA gar nicht antwortet (Netzwerk/Timeout). */
    public static String unreachableText(String detail) {
        return unreachableText(detail, true, true, false);
    }

    /**
     * Wie oben, mit ehrlichem Hinweis zur Ausweich-Adresse: Wurde die
     * andere Adresse schon geprüft, oder fehlt sie ganz (dann kann die
     * App von unterwegs bzw. zuhause gar nicht ausweichen)?
     */
    public static String unreachableText(String detail, boolean hasLocal,
                                         boolean hasRemote,
                                         boolean fallbackTried) {
        String base = "Home Assistant ist nicht erreichbar. Läuft er, "
                + "stimmt die Adresse (z. B. http://192.168.1.10:8123) "
                + "und bist du im selben WLAN?";
        if (fallbackTried) {
            base += " Zuhause- und Fern-Adresse wurden beide geprüft, "
                    + "keine von beiden hat geantwortet.";
        } else if (hasLocal && !hasRemote) {
            base += " Eine Fern-Adresse ist nicht eingetragen – von "
                    + "unterwegs kann die App Home Assistant so nicht "
                    + "erreichen. Du kannst sie unten bei der "
                    + "Verbindung ergänzen (nur mit https://).";
        } else if (!hasLocal && hasRemote) {
            base += " Eine Zuhause-Adresse ist nicht eingetragen – "
                    + "zuhause kann die App so nicht auf die lokale "
                    + "Adresse ausweichen.";
        }
        if (detail != null && !detail.isEmpty()) {
            base += " (" + detail + ")";
        }
        return base;
    }

    /** Text, wenn die Anycubic-Integration/Aktion in HA fehlt. */
    public static String integrationMissingText() {
        return "Die Upload+Start-Aktion (print_and_upload_…) der "
                + "Anycubic-Integration wurde in Home Assistant nicht "
                + "gefunden. Bitte prüfen, ob die Integration "
                + "„Anycubic Cloud“ eingerichtet und aktuell ist.";
    }

    /** Text, wenn keine Anycubic-Entitäten in HA gefunden wurden. */
    public static String entitiesMissingText() {
        return "Keine Anycubic-Entitäten in Home Assistant gefunden. "
                + "Bitte prüfen, ob die Integration „Anycubic Cloud“ "
                + "eingerichtet ist und der Drucker dort auftaucht.";
    }

    /**
     * Druckzustand auf wenige Klassen eindampfen, damit HA- und
     * LAN-Status gleich behandelt werden können:
     * printing | paused | finished | failed | idle | offline | unknown.
     */
    public static String stateClass(String raw) {
        if (raw == null) return "unknown";
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if (s.isEmpty() || s.equals("unknown") || s.equals("unavailable")
                || s.equals("none")) return "unknown";
        if (s.contains("paus")) return "paused";
        if (s.contains("print") || s.contains("druck")
                || s.equals("busy") || s.equals("preheating")
                || s.equals("heating") || s.equals("leveling")
                || s.equals("preparing") || s.equals("downloading")
                || s.equals("checking") || s.equals("resuming")) {
            return "printing";
        }
        if (s.contains("finish") || s.contains("complete")
                || s.contains("done") || s.contains("fertig")) {
            return "finished";
        }
        if (s.contains("fail") || s.contains("error")
                || s.contains("fehler") || s.contains("abort")
                || s.contains("cancel") || s.contains("stopped")
                || s.contains("stoped")) {
            return "failed";
        }
        if (s.equals("offline") || s.equals("off")) return "offline";
        if (s.equals("idle") || s.equals("ready") || s.equals("bereit")
                || s.equals("standby") || s.equals("on")) return "idle";
        return "unknown";
    }

    /**
     * Benachrichtigungs-würdiger Wechsel? Liefert "fertig", "pausiert",
     * "fehler" oder null. Nur wenn vorher wirklich gedruckt/pausiert
     * wurde – kein Fehlalarm beim ersten Hinsehen.
     */
    public static String transitionEvent(String prevClass, String nextClass) {
        if (prevClass == null || nextClass == null) return null;
        boolean wasActive = "printing".equals(prevClass)
                || "paused".equals(prevClass);
        if (!wasActive || prevClass.equals(nextClass)) return null;
        if ("finished".equals(nextClass)) return "fertig";
        if ("idle".equals(nextClass) && "printing".equals(prevClass)) {
            // Drucker meldet nach dem Druck oft nur noch „bereit“.
            return "fertig";
        }
        if ("paused".equals(nextClass)) return "pausiert";
        if ("failed".equals(nextClass)) return "fehler";
        return null;
    }

    /** Ergebnis für den Druck-Verlauf zu einem Wechsel. */
    public static String historyResultFor(String event) {
        if ("fertig".equals(event)) return "fertig";
        if ("pausiert".equals(event)) return "pausiert";
        if ("fehler".equals(event)) return "fehler";
        return "unbekannt";
    }

    /* ---------- Entitäten auswerten (Verbindungstest) ----------
     * HaClient übergibt je Entität einen Textblock:
     *   "<entity_id> <friendly_name>\nstate=<Zustand>\nattrs=<JSON>"
     * So bleibt die Heuristik ohne org.json per JVM-Test prüfbar und
     * folgt derselben Logik wie haParseAce in der Oberfläche. */

    private static String entityHead(String blob) {
        if (blob == null) return "";
        int cut = blob.indexOf('\n');
        return (cut < 0 ? blob : blob.substring(0, cut))
                .toLowerCase(Locale.ROOT);
    }

    private static String entityState(String blob) {
        if (blob == null) return "";
        for (String line : blob.split("\n")) {
            if (line.startsWith("state=")) {
                return line.substring(6).trim().toLowerCase(Locale.ROOT);
            }
        }
        return "";
    }

    private static String entityAttrs(String blob) {
        if (blob == null) return "";
        int at = blob.indexOf("\nattrs=");
        return at < 0 ? "" : blob.substring(at + 7)
                .toLowerCase(Locale.ROOT);
    }

    /** Anycubic-Entität? (wie haIsAnycubicEntity in der Oberfläche) */
    public static boolean isAnycubicEntityText(String blob) {
        String head = entityHead(blob);
        return head.contains("anycubic") || head.contains("kobra");
    }

    private static final Pattern ACE_SLOT_HEAD = Pattern.compile(
            "(?:ace|filament|spool|ams)[^0-9]*slot[^0-9]*([1-4])\\b");
    private static final Pattern SLOT_HEAD = Pattern.compile(
            "slot[^0-9]*([1-4])\\b");
    private static final Pattern ACE_ATTR_DETAIL = Pattern.compile(
            "\"(material|material_type|filament_type|filament|type|color"
            + "|colour|filament_color|filament_colour|remaining"
            + "|remaining_percent|consumables_percent|percent|percentage"
            + "|fill_level|level)\"\\s*:\\s*(\"[^\"]*\""
            + "|-?[0-9]+(?:\\.[0-9]+)?)");
    private static final Pattern ACE_ATTR_SLOT = Pattern.compile(
            "\"(?:slot|slot_number|index)\"\\s*:\\s*\"?([1-4])\"?\\b");
    private static final Pattern HEX_COLOR = Pattern.compile(
            "#?[0-9a-f]{6}\\b");

    private static boolean meaningfulValue(String raw) {
        String v = raw == null ? "" : raw.trim()
                .replaceAll("^\"|\"$", "").trim();
        return !v.isEmpty() && !v.equals("unknown")
                && !v.equals("unavailable") && !v.equals("none")
                && !v.equals("leer") && !v.equals("empty")
                && !v.equals("-") && !v.equals("null");
    }

    /**
     * Anzahl ACE-Slots mit echten Details (Material/Farbe/Restmenge)
     * aus den Entitäten, gleiche Heuristik wie haParseAce: Slot-
     * Sensoren („ACE Slot 1“ mit Zustand „PETG #112233“), getrennte
     * Farb-/Restmengen-Sensoren oder Attribute (slots/spools/ams/…)
     * an Anycubic-Entitäten. Liefert die Integration keine Details,
     * bleibt das ehrlich 0 – nichts wird erfunden.
     */
    public static int aceSlotCount(List<String> entityBlobs) {
        Set<Integer> slots = new HashSet<>();
        if (entityBlobs == null) return 0;
        for (String blob : entityBlobs) {
            if (!isAnycubicEntityText(blob)) continue;
            String head = entityHead(blob);
            String attrs = entityAttrs(blob);
            boolean isAce = head.contains("ace")
                    || head.contains("multi_color")
                    || head.contains("filament") || head.contains("spool")
                    || head.contains("ams")
                    || attrs.contains("loaded_slot")
                    || attrs.contains("ace_slots")
                    || attrs.contains("\"slots\"")
                    || attrs.contains("\"spools\"")
                    || attrs.contains("\"ams\"")
                    || attrs.contains("multi_color_box");
            if (!isAce) continue;
            Integer headSlot = null;
            Matcher sm = ACE_SLOT_HEAD.matcher(head);
            if (!sm.find()) sm = SLOT_HEAD.matcher(head);
            if (sm.find()) headSlot = Integer.valueOf(sm.group(1));

            // Details in den Attributen (Listen/Objekte oder flach).
            boolean attrDetail = false;
            Matcher dm = ACE_ATTR_DETAIL.matcher(attrs);
            while (dm.find()) {
                if (meaningfulValue(dm.group(2))) {
                    attrDetail = true;
                    break;
                }
            }
            if (attrDetail) {
                boolean numbered = false;
                Matcher nm = ACE_ATTR_SLOT.matcher(attrs);
                while (nm.find()) {
                    slots.add(Integer.valueOf(nm.group(1)));
                    numbered = true;
                }
                if (!numbered) {
                    // Detail ohne Slot-Nummer: ehrlich als ein Slot
                    // zählen (Platzhalter 0, siehe unten).
                    slots.add(headSlot != null ? headSlot : 0);
                }
            }

            // Slot-Sensor: Zustand trägt Material/Farbe/Restmenge.
            if (headSlot != null) {
                String state = entityState(blob);
                boolean detail;
                if (head.contains("color") || head.contains("colour")
                        || head.contains("farbe")) {
                    detail = HEX_COLOR.matcher(state).find();
                } else if (head.contains("remaining")
                        || head.contains("percent")
                        || head.contains("level") || head.contains("rest")
                        || head.contains("füll") || head.contains("fuell")) {
                    detail = state.matches("-?[0-9]+(?:\\.[0-9]+)?");
                } else {
                    detail = meaningfulValue(state)
                            && !state.equals("on") && !state.equals("off");
                }
                if (detail) slots.add(headSlot);
            }
        }
        if (slots.size() > 1) slots.remove(0);
        return slots.size();
    }

    /** ACE-Slot-Details vorhanden? (aceSlotCount > 0) */
    public static boolean aceDetailsPresent(List<String> entityBlobs) {
        return aceSlotCount(entityBlobs) > 0;
    }

    /**
     * Drucker online, wenn erkennbar: true/false, sonst null
     * („nicht erkennbar“ ehrlich melden statt raten). Erkennung wie
     * in der Oberfläche: Online-/Verbunden-Sensor, Druckt-Sensor
     * oder Status-Sensor mit echtem Zustand; „unavailable“/
     * „unknown“ am Status heißt offline.
     */
    public static Boolean printerOnline(List<String> entityBlobs) {
        if (entityBlobs == null) return null;
        boolean offlineEvidence = false;
        for (String blob : entityBlobs) {
            if (!isAnycubicEntityText(blob)) continue;
            String head = entityHead(blob);
            String state = entityState(blob);
            if (head.startsWith("binary_sensor.")
                    && (head.contains("online")
                        || head.contains("connected")
                        || head.contains("verbunden"))) {
                if (state.equals("on") || state.equals("true")) {
                    return Boolean.TRUE;
                }
                if (state.equals("off") || state.equals("false")) {
                    offlineEvidence = true;
                }
                continue;
            }
            if (head.startsWith("binary_sensor.")
                    && (head.contains("printing")
                        || head.contains("druckt")
                        || head.contains("is_print"))) {
                if (state.equals("on")) return Boolean.TRUE;
                continue;
            }
            String entityId = head.split(" ")[0];
            boolean statusEntity = entityId.startsWith("sensor.")
                    && (entityId.contains("status")
                        || entityId.contains("state")
                        || entityId.contains("zustand"))
                    && !entityId.contains("ace")
                    && !entityId.contains("slot")
                    && !entityId.contains("material")
                    && !entityId.contains("filament")
                    && !entityId.contains("humidity")
                    && !entityId.contains("feuchtigkeit");
            if (statusEntity) {
                if (state.equals("unavailable")
                        || state.equals("unknown") || state.isEmpty()) {
                    offlineEvidence = true;
                } else if (!"unknown".equals(stateClass(state))) {
                    return Boolean.TRUE;
                }
            }
        }
        return offlineEvidence ? Boolean.FALSE : null;
    }

    /** Token aus einem Text entfernen (letzte Sicherung vor Anzeige). */
    public static String scrub(String text, String secret) {
        if (text == null) return "";
        if (secret == null || secret.isEmpty()) return text;
        return text.replace(secret, "•••");
    }

    /**
     * HA-Fehlerantwort für die Diagnose bereinigen: Status-Body
     * (z. B. die 400-Begründung der Integration) darf kopierbar
     * in Einstellungen → Diagnose stehen, aber niemals mit
     * Token/Secrets. Entfernt den echten Token, Bearer-Werte,
     * Secret-Felder in JSON/Text, Token-Query-Parameter und
     * Zugangsdaten in URLs; kappt auf 2000 Zeichen und wirft
     * Steuerzeichen raus. Kein Log, nur Anzeige/Kopieren.
     */
    public static String sanitizeErrorBody(String body, String secret) {
        if (body == null) return "";
        String out = scrub(body, secret);
        // Zugangsdaten-Felder vollständig entfernen, nicht nur
        // den Wert redigieren (kein Token-Feld in der Diagnose).
        out = out.replaceAll(
                "(?i)\"(?:token|access_token|refresh_token|password|"
                + "passwort|secret|api[_-]?key|authorization|cookie|"
                + "credential)\"\\s*:\\s*\"[^\"]*\"\\s*,?",
                "");
        out = out.replaceAll("(?i)Bearer\\s+[^\\s\"']+",
                "[entfernt]");
        out = out.replaceAll(
                "(?im)^\\s*(?:token|access_token|refresh_token|"
                + "password|passwort|secret|api[_-]?key|authorization|"
                + "cookie|credential)\\b[^\\n]*\\n?",
                "");
        out = out.replaceAll(
                "(?i)\\b(?:token|access_token|passwort|password|"
                + "secret|api[_-]?key|authorization|cookie)\\b"
                + "\\s*[:=]\\s*[^\\s,;}\"']+",
                "[entfernt]");
        out = out.replaceAll(
                "(?i)([?&])(?:token|access_token|api_key|password)="
                + "[^&\\s\"']+&?",
                "$1");
        out = out.replaceAll("(?i)(https?://)[^/@\\s\"']+@", "$1");
        StringBuilder clean = new StringBuilder();
        for (int i = 0; i < out.length() && clean.length() < 2000; i++) {
            char c = out.charAt(i);
            if (c == '\n' || c == '\t' || c >= 0x20) clean.append(c);
        }
        return clean.toString().trim();
    }
}
