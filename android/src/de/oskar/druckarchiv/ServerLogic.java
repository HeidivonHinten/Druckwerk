package de.oskar.druckarchiv;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/**
 * Reine Logik des lokalen Heimnetz-Servers (kein Android, JVM-testbar):
 * PIN-Hash (PBKDF2, nur der Hash wird gespeichert, nie die PIN),
 * Sitzungen, Rate-Limit für PIN-Versuche, Pfad-/Upload-Schutz,
 * Heimnetz-Adressregeln und Auto-Aus-/WLAN-Entscheidungen.
 *
 * Sicherheitslinie: Der Server bindet nur an eine private
 * WLAN-/Heimnetz- oder (nur nach ausdrücklichem Einschalten)
 * Hotspot-Adresse (nie 0.0.0.0, nie Mobilfunk-Schnittstelle), nimmt nur
 * Verbindungen aus dem privaten Netz an (Port-Forwarding ins
 * Internet läuft damit ins Leere), gibt keine Tokens/Zugangsdaten
 * aus und führt hochgeladene Inhalte nie aus.
 */
public final class ServerLogic {
    private ServerLogic() { }

    public static final int PORT = 8765;
    public static final long MAX_UPLOAD_BYTES = 64L * 1024 * 1024;
    /** Sitzungsdauer nach PIN-Eingabe (absolut, danach neu anmelden). */
    public static final long SESSION_TTL_MS = 12L * 60 * 60 * 1000;
    public static final String SESSION_COOKIE = "druckwerk_session";
    /** Alter Cookie-Name (vor Umbenennung), wird noch gelesen. */
    public static final String LEGACY_SESSION_COOKIE =
            "druckarchiv_session";

    private static final int PIN_ITERATIONS = 120000;
    private static final int PIN_SALT_BYTES = 16;
    private static final int PIN_HASH_BITS = 256;

    /* ---------- Einstellungen (Standardwerte + Säuberung) ---------- */

    /**
     * Alle Server-Einstellungen. Standard ist bewusst vorsichtig:
     * aus, PIN-Schutz an, nur lesend (kein Upload), kein Boot-Start,
     * nur WLAN (Hotspot/mobile Daten standardmäßig aus), kein
     * WakeLock, kein Auto-Aus.
     */
    public static final class Settings {
        public boolean enabled = false;
        public boolean pinProtection = true;
        public boolean allowUpload = false;
        public boolean bootStart = false;
        public boolean wifiOnly = true;
        /** "wifi" (Standard) | "hotspot" | "both". */
        public String networkMode = "wifi";
        /** Abgeleitet: Hotspot erlaubt, sobald Modus != "wifi". */
        public boolean allowHotspot = false;
        public boolean wakeLock = false;
        public boolean lowBatteryStop = false;
        /** 0 = nie, sonst 1, 4 oder 12 Stunden. */
        public int autoOffHours = 0;
        /** Schwelle für Auto-Aus bei niedrigem Akku (Prozent). */
        public int lowBatteryPercent = 20;

        public Settings copy() {
            Settings s = new Settings();
            s.enabled = enabled;
            s.pinProtection = pinProtection;
            s.allowUpload = allowUpload;
            s.bootStart = bootStart;
            s.wifiOnly = wifiOnly;
            s.networkMode = networkMode;
            s.allowHotspot = allowHotspot;
            s.wakeLock = wakeLock;
            s.lowBatteryStop = lowBatteryStop;
            s.autoOffHours = autoOffHours;
            s.lowBatteryPercent = lowBatteryPercent;
            return s;
        }

        /** Nur bekannte Werte übernehmen, alles andere auf Standard. */
        public Settings sanitized() {
            Settings s = copy();
            if (s.autoOffHours != 1 && s.autoOffHours != 4
                    && s.autoOffHours != 12) {
                s.autoOffHours = 0;
            }
            if (s.lowBatteryPercent < 5) s.lowBatteryPercent = 5;
            if (s.lowBatteryPercent > 50) s.lowBatteryPercent = 50;
            if (!"hotspot".equals(s.networkMode)
                    && !"both".equals(s.networkMode)) {
                s.networkMode = "wifi";
            }
            // PIN ist immer Pflicht (Nutzer): alte Einstellung
            // „aus“ wird nicht übernommen.
            s.pinProtection = true;
            // Eine Wahrheit: Modus bestimmt Hotspot-Erlaubnis und
            // das alte wifiOnly-Feld (Kompatibilität).
            s.allowHotspot = !"wifi".equals(s.networkMode);
            s.wifiOnly = "wifi".equals(s.networkMode);
            return s;
        }
    }

    public static Settings defaultSettings() {
        return new Settings();
    }

    /**
     * Darf der Server mit diesen Einstellungen starten? Liefert null
     * (ok) oder einen ehrlichen deutschen Grund. PIN ist immer
     * Pflicht: ohne gesetzte PIN startet der Server nie.
     */
    public static String startBlockReason(Settings s, boolean hasPin) {
        if (s == null || !s.enabled) return "Der Server ist aus.";
        if (!hasPin) {
            return "Erst eine PIN festlegen – PIN ist Pflicht, "
                    + "ohne PIN startet der Server nicht.";
        }
        return null;
    }

    /**
     * BootReceiver-Entscheidung (Standard: nichts tun). Start nach
     * Handy-Neustart nur, wenn Server UND Autostart ausdrücklich
     * eingeschaltet sind; nach App-Update nur, wenn der Server
     * eingeschaltet war. PIN-Regeln gelten immer.
     */
    public static boolean shouldStartOnBoot(Settings s, boolean hasPin,
                                            boolean packageReplaced) {
        if (s == null || !s.enabled) return false;
        if (!packageReplaced && !s.bootStart) return false;
        return startBlockReason(s, hasPin) == null;
    }

    /* ---------- PIN: nur Hash, nie Klartext ---------- */

    /** 6–10 Ziffern, keine Trivial-PIN (000000, 123456 …).
     *  Gilt nur fuer NEUE PINs; eine bestehende kuerzere PIN
     *  bleibt gueltig (verifyPinRecord prueft kein Format). */
    public static boolean isValidPin(String pin) {
        if (pin == null || pin.length() < 6 || pin.length() > 10) {
            return false;
        }
        boolean allSame = true;
        boolean ascending = true;
        boolean descending = true;
        for (int i = 0; i < pin.length(); i++) {
            char c = pin.charAt(i);
            if (c < '0' || c > '9') return false;
            if (i > 0) {
                if (c != pin.charAt(0)) allSame = false;
                if (c != pin.charAt(i - 1) + 1) ascending = false;
                if (c != pin.charAt(i - 1) - 1) descending = false;
            }
        }
        return !allSame && !ascending && !descending;
    }

    public static String pinFormatError(String pin) {
        if (pin == null || pin.length() < 6 || pin.length() > 10) {
            return "Die PIN braucht 6 bis 10 Ziffern.";
        }
        for (int i = 0; i < pin.length(); i++) {
            char c = pin.charAt(i);
            if (c < '0' || c > '9') return "Die PIN darf nur aus "
                    + "Ziffern bestehen.";
        }
        if (!isValidPin(pin)) {
            return "Diese PIN ist zu leicht zu erraten (z. B. 000000 "
                    + "oder 1234). Bitte eine andere wählen.";
        }
        return null;
    }

    /**
     * PIN als PBKDF2-Hash mit Zufalls-Salz. Ergebnis ist ein
     * Datensatz "v1:<Iterationen>:<Salz>:<Hash>" (Base64) – daraus
     * lässt sich die PIN nicht zurückrechnen. ServerStore legt
     * zusätzlich nur die Keystore-verschlüsselte Form ab.
     */
    public static String hashPinRecord(String pin) throws Exception {
        byte[] salt = new byte[PIN_SALT_BYTES];
        new SecureRandom().nextBytes(salt);
        byte[] hash = pbkdf2(pin, salt, PIN_ITERATIONS);
        return "v1:" + PIN_ITERATIONS + ":"
                + Base64.getEncoder().encodeToString(salt) + ":"
                + Base64.getEncoder().encodeToString(hash);
    }

    public static boolean verifyPinRecord(String pin, String record) {
        try {
            if (pin == null || record == null) return false;
            String[] parts = record.split(":");
            if (parts.length != 4 || !"v1".equals(parts[0])) return false;
            int iterations = Integer.parseInt(parts[1]);
            if (iterations < 10000 || iterations > 2000000) return false;
            byte[] salt = Base64.getDecoder().decode(parts[2]);
            byte[] expected = Base64.getDecoder().decode(parts[3]);
            if (salt.length < 8 || expected.length < 16) return false;
            byte[] actual = pbkdf2(pin, salt, iterations);
            // Zeitkonstanter Vergleich, keine frühe Rückmeldung.
            return MessageDigest.isEqual(expected, actual);
        } catch (Exception e) {
            return false;
        }
    }

    private static byte[] pbkdf2(String pin, byte[] salt, int iterations)
            throws Exception {
        PBEKeySpec spec = new PBEKeySpec(pin.toCharArray(), salt,
                iterations, PIN_HASH_BITS);
        try {
            return SecretKeyFactory
                    .getInstance("PBKDF2WithHmacSHA256")
                    .generateSecret(spec).getEncoded();
        } finally {
            spec.clearPassword();
        }
    }

    /* ---------- Sitzungen (nur im Arbeitsspeicher) ---------- */

    public static final class Sessions {
        private static final int MAX_SESSIONS = 16;
        private final Map<String, Long> expiryByToken =
                new HashMap<String, Long>();
        private final SecureRandom random = new SecureRandom();

        /** Neue Sitzung; Token ist Zufall, enthält keine PIN. */
        public synchronized String create(long nowMs) {
            prune(nowMs);
            while (expiryByToken.size() >= MAX_SESSIONS) {
                String oldest = null;
                long oldestExpiry = Long.MAX_VALUE;
                for (Map.Entry<String, Long> e
                        : expiryByToken.entrySet()) {
                    if (e.getValue() < oldestExpiry) {
                        oldestExpiry = e.getValue();
                        oldest = e.getKey();
                    }
                }
                if (oldest == null) break;
                expiryByToken.remove(oldest);
            }
            byte[] raw = new byte[32];
            random.nextBytes(raw);
            String token = Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(raw);
            expiryByToken.put(token, nowMs + SESSION_TTL_MS);
            return token;
        }

        public synchronized boolean isValid(String token, long nowMs) {
            if (token == null || token.isEmpty()) return false;
            Long expiry = expiryByToken.get(token);
            if (expiry == null) return false;
            if (nowMs >= expiry) {
                expiryByToken.remove(token);
                return false;
            }
            return true;
        }

        public synchronized void invalidate(String token) {
            if (token != null) expiryByToken.remove(token);
        }

        /** Nach PIN-Änderung: alle alten Sitzungen ungültig. */
        public synchronized void invalidateAll() {
            expiryByToken.clear();
        }

        public synchronized int size(long nowMs) {
            prune(nowMs);
            return expiryByToken.size();
        }

        private void prune(long nowMs) {
            List<String> dead = new ArrayList<String>();
            for (Map.Entry<String, Long> e : expiryByToken.entrySet()) {
                if (nowMs >= e.getValue()) dead.add(e.getKey());
            }
            for (String token : dead) expiryByToken.remove(token);
        }
    }

    /** Set-Cookie-Wert: HttpOnly, SameSite=Strict, Ablauf. Kein
     *  Secure-Flag, weil Heimnetz-HTTP – das sagt die UI ehrlich. */
    public static String sessionCookieHeader(String token) {
        return SESSION_COOKIE + "=" + token + "; Path=/; HttpOnly; "
                + "SameSite=Strict; Max-Age=" + (SESSION_TTL_MS / 1000);
    }

    public static String clearCookieHeader() {
        return SESSION_COOKIE + "=; Path=/; HttpOnly; "
                + "SameSite=Strict; Max-Age=0";
    }

    public static String cookieValue(String cookieHeader, String name) {
        if (cookieHeader == null || name == null) return null;
        for (String part : cookieHeader.split(";")) {
            String p = part.trim();
            int eq = p.indexOf('=');
            if (eq > 0 && p.substring(0, eq).trim().equals(name)) {
                return p.substring(eq + 1).trim();
            }
        }
        return null;
    }

    /* ---------- Rate-Limit für PIN-Versuche ---------- */

    /**
     * Nach 5 Fehlversuchen pro Adresse wird gesperrt (30 s, dann
     * verdoppelnd bis max. 15 Min.). Erfolg setzt zurück.
     */
    public static final class RateLimiter {
        static final int MAX_FAILS_BEFORE_LOCK = 5;
        static final long BASE_LOCK_MS = 30L * 1000;
        static final long MAX_LOCK_MS = 15L * 60 * 1000;

        private static final class Entry {
            int fails;
            long lockUntilMs;
            long lastFailMs;
        }

        private final Map<String, Entry> byIp =
                new HashMap<String, Entry>();

        /** 0 = Versuch erlaubt, sonst Wartezeit in Millisekunden. */
        public synchronized long waitMs(String ip, long nowMs) {
            Entry e = byIp.get(key(ip));
            if (e == null) return 0;
            prune(nowMs);
            return Math.max(0, e.lockUntilMs - nowMs);
        }

        public synchronized void recordFailure(String ip, long nowMs) {
            Entry e = byIp.get(key(ip));
            if (e == null) {
                e = new Entry();
                byIp.put(key(ip), e);
            }
            // Alte Fehler verfallen nach einer Stunde Ruhe.
            if (nowMs - e.lastFailMs > 60L * 60 * 1000) e.fails = 0;
            e.fails++;
            e.lastFailMs = nowMs;
            if (e.fails >= MAX_FAILS_BEFORE_LOCK) {
                int over = e.fails - MAX_FAILS_BEFORE_LOCK;
                long lock = BASE_LOCK_MS << Math.min(over, 10);
                e.lockUntilMs = nowMs + Math.min(lock, MAX_LOCK_MS);
            }
            prune(nowMs);
        }

        public synchronized void recordSuccess(String ip) {
            byIp.remove(key(ip));
        }

        private String key(String ip) {
            return ip == null ? "?" : ip;
        }

        private void prune(long nowMs) {
            if (byIp.size() <= 64) return;
            List<String> dead = new ArrayList<String>();
            for (Map.Entry<String, Entry> e : byIp.entrySet()) {
                if (nowMs - e.getValue().lastFailMs > 60L * 60 * 1000
                        && e.getValue().lockUntilMs <= nowMs) {
                    dead.add(e.getKey());
                }
            }
            for (String k : dead) byIp.remove(k);
        }
    }

    /* ---------- Heimnetz-Adressen ---------- */

    private static int[] parseIpv4(String ip) {
        if (ip == null) return null;
        String[] parts = ip.trim().split("\\.");
        if (parts.length != 4) return null;
        int[] out = new int[4];
        for (int i = 0; i < 4; i++) {
            try {
                if (parts[i].isEmpty() || parts[i].length() > 3) {
                    return null;
                }
                out[i] = Integer.parseInt(parts[i]);
            } catch (NumberFormatException e) {
                return null;
            }
            if (out[i] < 0 || out[i] > 255) return null;
        }
        return out;
    }

    /** Private Heimnetz-Adresse (10/8, 172.16/12, 192.168/16) oder
     *  CGNAT/VPN-Bereich (100.64/10, z. B. Tailscale). */
    public static boolean isLanIpv4(String ip) {
        int[] p = parseIpv4(ip);
        if (p == null) return false;
        if (p[0] == 10) return true;
        if (p[0] == 172 && p[1] >= 16 && p[1] <= 31) return true;
        if (p[0] == 192 && p[1] == 168) return true;
        if (p[0] == 100 && p[1] >= 64 && p[1] <= 127) return true;
        return false;
    }

    /**
     * Darf eine Verbindung von dieser Adresse kommen? Nur privates
     * Netz, Loopback, Link-Local und CGNAT/VPN – öffentliche
     * Adressen (z. B. durch Port-Forwarding) werden abgewiesen.
     */
    public static boolean isAllowedClientIp(String ip) {
        if (ip == null) return false;
        String s = ip.trim().toLowerCase(Locale.ROOT);
        int zone = s.indexOf('%');
        if (zone >= 0) s = s.substring(0, zone);
        if (s.equals("::1")) return true;
        if (s.startsWith("fe80:")) return true;      // Link-Local v6
        if (s.startsWith("fc") || s.startsWith("fd")) {
            // Unique-Local v6 fc00::/7 grob prüfen
            if (s.length() > 2 && s.charAt(2) == ':') return true;
            if (s.contains(":")) {
                String head = s.substring(0, s.indexOf(':'));
                if (head.length() <= 4) return true;
            }
            return false;
        }
        int[] p = parseIpv4(s);
        if (p == null) return false;
        if (p[0] == 127) return true;
        if (p[0] == 169 && p[1] == 254) return true;
        return isLanIpv4(s);
    }

    /** Mobilfunk-Schnittstellen nie als Server-Adresse nutzen. */
    public static boolean isMobileInterface(String name) {
        if (name == null) return false;
        String n = name.toLowerCase(Locale.ROOT);
        return n.startsWith("rmnet") || n.startsWith("ccmni")
                || n.startsWith("pdp") || n.startsWith("wwan")
                || n.startsWith("cellular") || n.startsWith("radio");
    }

    /**
     * Hotspot-/Tethering-Schnittstelle des Handys selbst (Handy
     * macht den Hotspot für den Laptop auf): ap0 (Xiaomi/Pixel),
     * swlan0 (Samsung), wlan1+ (zweite WLAN-Schnittstelle),
     * p2p (Wi-Fi Direct), rndis/ncm/usb (USB-Tethering),
     * bt-pan/pan (Bluetooth-Tethering).
     */
    public static boolean isHotspotInterface(String name) {
        if (name == null) return false;
        String n = name.toLowerCase(Locale.ROOT);
        if (n.startsWith("ap") || n.startsWith("swlan")
                || n.startsWith("p2p") || n.startsWith("rndis")
                || n.startsWith("ncm") || n.startsWith("usb")
                || n.startsWith("bt-pan") || n.startsWith("pan")) {
            return true;
        }
        if (n.startsWith("wlan") && n.length() > 4) {
            char last = n.charAt(4);
            return last >= '1' && last <= '9';
        }
        return false;
    }

    /** WLAN als Client im Heimnetz (nicht der eigene Hotspot). */
    public static boolean isWifiClientInterface(String name) {
        if (name == null || isHotspotInterface(name)) return false;
        String n = name.toLowerCase(Locale.ROOT);
        return n.startsWith("wlan") || n.startsWith("wifi");
    }

    public static boolean isWifiInterface(String name) {
        return isWifiClientInterface(name)
                || isHotspotInterface(name);
    }

    /** "wifi" | "hotspot" | "ethernet" | "vpn" | "mobile" |
     *  "andere" – für Anzeige und Bind-Wahl. */
    public static String networkKind(String name) {
        if (isMobileInterface(name)) return "mobile";
        if (isHotspotInterface(name)) return "hotspot";
        if (isWifiClientInterface(name)) return "wifi";
        String n = name == null ? ""
                : name.toLowerCase(Locale.ROOT);
        if (n.startsWith("eth") || n.startsWith("en")) {
            return "ethernet";
        }
        if (n.startsWith("tun") || n.startsWith("ppp")
                || n.startsWith("wg")) {
            return "vpn";
        }
        return "andere";
    }

    public static String networkKindLabel(String kind) {
        if ("hotspot".equals(kind)) return "Hotspot";
        if ("wifi".equals(kind)) return "WLAN (Heimnetz)";
        if ("ethernet".equals(kind)) return "Kabelnetz";
        if ("vpn".equals(kind)) return "VPN";
        return "Heimnetz";
    }

    /**
     * Bind-Adresse aus Kandidaten {Schnittstelle, IPv4} wählen,
     * nach eingestelltem Netzwerkmodus:
     * - "wifi" (Standard): nur WLAN-Client im Heimnetz. Der
     *   eigene Hotspot zählt hier NICHT – unterwegs ohne WLAN
     *   wartet der Server ehrlich, statt sich ans mobile Netz
     *   zu hängen.
     * - "hotspot": nur die Hotspot-/Tethering-Schnittstelle
     *   (Handy macht Hotspot für Laptop auf oder beide sind im
     *   selben Hotspot-Netz).
     * - "both": WLAN vor Hotspot vor Ethernet vor VPN.
     * Immer nur private Adressen, nie Mobilfunk-Schnittstelle,
     * nie öffentlich, nie 0.0.0.0. Liefert null, wenn es keine
     * geeignete Adresse gibt (Server wartet dann ehrlich).
     */
    public static String chooseBindAddress(List<String[]> candidates,
                                           Settings settings) {
        String mode = settings == null ? "wifi"
                : settings.sanitized().networkMode;
        String best = null;
        int bestScore = -1;
        if (candidates == null) return null;
        for (String[] c : candidates) {
            if (c == null || c.length < 2) continue;
            String iface = c[0];
            String ip = c[1];
            if (!isLanIpv4(ip) || isMobileInterface(iface)) continue;
            String kind = networkKind(iface);
            int score;
            if ("wifi".equals(mode)) {
                if (!"wifi".equals(kind)) continue;
                score = 100;
            } else if ("hotspot".equals(mode)) {
                if (!"hotspot".equals(kind)) continue;
                score = 100;
            } else {
                if ("wifi".equals(kind)) score = 100;
                else if ("hotspot".equals(kind)) score = 90;
                else if ("ethernet".equals(kind)) score = 80;
                else if ("vpn".equals(kind)) score = 60;
                else score = 40;
            }
            if (score > bestScore) {
                bestScore = score;
                best = ip;
            }
        }
        return best;
    }

    /** Alt-Signatur: wifiOnly=true -> nur WLAN, false -> beides. */
    public static String chooseBindAddress(List<String[]> candidates,
                                           boolean wifiOnly) {
        Settings s = defaultSettings();
        s.networkMode = wifiOnly ? "wifi" : "both";
        return chooseBindAddress(candidates, s);
    }

    /** Schnittstellen-Art zur gewählten Bind-Adresse (Anzeige). */
    public static String bindNetworkKind(List<String[]> candidates,
                                         String bindIp) {
        if (candidates == null || bindIp == null) return "";
        for (String[] c : candidates) {
            if (c != null && c.length >= 2
                    && bindIp.equals(c[1])) {
                return networkKind(c[0]);
            }
        }
        return "";
    }

    /* ---------- Auto-Aus / WLAN-Pause ---------- */

    /**
     * Grund zum Beenden ("zeit" / "akku") oder null. WLAN-Verlust
     * beendet nicht, sondern pausiert (shouldPauseForWifi), damit
     * der Server von selbst weiterläuft, sobald WLAN zurück ist.
     */
    public static String autoStopReason(Settings s, long startedAtMs,
            long nowMs, int batteryPercent, boolean charging) {
        if (s == null) return null;
        if (s.autoOffHours > 0 && startedAtMs > 0
                && nowMs - startedAtMs
                        >= s.autoOffHours * 60L * 60 * 1000) {
            return "zeit";
        }
        if (s.lowBatteryStop && !charging && batteryPercent >= 0
                && batteryPercent <= s.lowBatteryPercent) {
            return "akku";
        }
        return null;
    }

    public static boolean shouldPauseForWifi(Settings s,
                                             boolean wifiConnected) {
        return shouldPauseForNetwork(s, wifiConnected, false);
    }

    /**
     * Pause, wenn das eingestellte Netz fehlt: nur WLAN -> ohne
     * WLAN pausieren; nur Hotspot -> ohne Hotspot pausieren;
     * beides -> nur pausieren, wenn weder WLAN noch Hotspot da
     * ist. Weiter geht es von selbst (Watchdog/Netzwechsel).
     */
    public static boolean shouldPauseForNetwork(Settings s,
            boolean wifiConnected, boolean hotspotConnected) {
        if (s == null) return false;
        String mode = s.sanitized().networkMode;
        if ("hotspot".equals(mode)) return !hotspotConnected;
        if ("both".equals(mode)) {
            return !wifiConnected && !hotspotConnected;
        }
        return !wifiConnected;
    }

    /** Ehrliche Wartemeldung je Netzwerkmodus (Deutsch). */
    public static String waitingMessage(Settings s) {
        String mode = s == null ? "wifi"
                : s.sanitized().networkMode;
        if ("hotspot".equals(mode)) {
            return "Wartet auf Hotspot (nur Hotspot eingestellt). "
                    + "Hotspot am Handy einschalten und Laptop "
                    + "damit verbinden – dann läuft der Server "
                    + "von selbst weiter.";
        }
        if ("both".equals(mode)) {
            return "Wartet auf WLAN oder Hotspot. Sobald das "
                    + "Handy im Heim-WLAN ist oder sein Hotspot "
                    + "läuft, läuft der Server von selbst weiter.";
        }
        return "Wartet auf WLAN (nur im WLAN eingestellt). "
                + "Unterwegs ohne WLAN: In den Einstellungen "
                + "„Auch über Hotspot/mobile Daten erlauben“ "
                + "einschalten. Läuft von selbst weiter, sobald "
                + "WLAN zurück ist.";
    }

    public static String autoStopText(String reason) {
        if ("zeit".equals(reason)) {
            return "Automatisch beendet (eingestellte Laufzeit um).";
        }
        if ("akku".equals(reason)) {
            return "Automatisch beendet (Akku niedrig).";
        }
        return "";
    }

    /* ---------- Dateien: Namen, Typen, Pfade ---------- */

    /** STL / 3MF / GCODE aus der Endung, sonst null. */
    public static String detectFormat(String name) {
        if (name == null) return null;
        String n = name.trim().toLowerCase(Locale.ROOT);
        if (n.endsWith(".stl")) return "STL";
        if (n.endsWith(".3mf")) return "3MF";
        if (n.endsWith(".gcode") || n.endsWith(".gco")) return "GCODE";
        return null;
    }

    /**
     * Anzeigename aus einem Upload säubern: Pfadteile und
     * Steuerzeichen weg, Länge gedeckelt. Umlaute bleiben. Liefert
     * null, wenn nichts Brauchbares übrig ist.
     */
    public static String sanitizeDisplayName(String raw) {
        if (raw == null) return null;
        String s = raw.replace('\\', '/');
        int slash = s.lastIndexOf('/');
        if (slash >= 0) s = s.substring(slash + 1);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7f) continue;
            sb.append(c);
        }
        s = sb.toString().trim();
        while (s.startsWith(".")) s = s.substring(1).trim();
        if (s.isEmpty() || s.equals("..")) return null;
        if (s.length() > 120) {
            String format = detectFormat(s);
            String ext = format == null ? ""
                    : s.substring(s.lastIndexOf('.'));
            s = s.substring(0, 120 - ext.length()).trim() + ext;
        }
        return s.isEmpty() ? null : s;
    }

    /**
     * Interner Dateiname wie beim normalen Import in der App
     * (<id>_<sicherer Name>), damit die vorhandene Import-Mechanik
     * (filesDir/imports, Bridge, Vorschaubild) unverändert greift.
     */
    public static String internalNameFor(String id, String displayName) {
        String safe = displayName == null ? "datei"
                : displayName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.isEmpty() || safe.startsWith(".")) safe = "datei" + safe;
        if (safe.length() > 100) {
            String ext = "";
            int dot = safe.lastIndexOf('.');
            if (dot > 0) ext = safe.substring(dot);
            safe = safe.substring(0, 100 - ext.length()) + ext;
        }
        return id + "_" + safe;
    }

    /** Interner Name darf nur ein Dateiname sein, kein Pfad. */
    public static boolean isSafeFileName(String name) {
        return name != null
                && name.matches("[A-Za-z0-9][A-Za-z0-9._-]*")
                && !name.contains("..");
    }

    /**
     * Relativen Pfad sicher unter root auflösen (Pfad-Traversal-
     * Schutz). Liefert null bei Ausbruchsversuchen, absoluten
     * Pfaden, Backslashes oder NUL.
     */
    public static File resolveWithin(File root, String relative) {
        try {
            if (root == null || relative == null
                    || relative.isEmpty()
                    || relative.indexOf('\\') >= 0
                    || relative.indexOf(0) >= 0
                    || relative.startsWith("/")) {
                return null;
            }
            for (String seg : relative.split("/")) {
                if (seg.isEmpty() || seg.equals(".")
                        || seg.equals("..")) {
                    return null;
                }
            }
            File canonicalRoot = root.getCanonicalFile();
            File f = new File(canonicalRoot, relative)
                    .getCanonicalFile();
            String rootPath = canonicalRoot.getPath();
            if (!f.getPath().startsWith(rootPath + File.separator)) {
                return null;
            }
            return f;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Upload prüfen: Endung, Größe und Inhalts-Anfang (Magic).
     * Liefert null (ok) oder deutschen Fehlertext. Ausgeführt wird
     * hochgeladener Inhalt nie – er landet nur als Datei im Import.
     */
    public static String validateUpload(String displayName, long size,
                                        byte[] head) {
        String format = detectFormat(displayName);
        if (format == null) {
            return "Nur STL-, 3MF- und G-Code-Dateien gehen "
                    + "(.stl, .3mf, .gcode).";
        }
        if (size <= 0) return "Die Datei ist leer.";
        if (size > MAX_UPLOAD_BYTES) {
            return "Die Datei ist zu groß (max. 64 MB).";
        }
        if (head == null || head.length == 0) {
            return "Die Datei konnte nicht gelesen werden.";
        }
        if ("3MF".equals(format)) {
            // 3MF ist ein ZIP-Container.
            if (head.length < 4 || head[0] != 'P' || head[1] != 'K'
                    || head[2] != 3 || head[3] != 4) {
                return "Das sieht nicht nach einer echten "
                        + "3MF-Datei aus.";
            }
            return null;
        }
        if ("STL".equals(format)) {
            String start = new String(head, 0,
                    Math.min(head.length, 5), StandardCharsets.US_ASCII)
                    .toLowerCase(Locale.ROOT);
            if (start.startsWith("solid")) return null;
            // Binäres STL: 84 Byte Kopf + 50 Byte je Dreieck, die
            // Dreieckszahl steht als uint32 LE bei Byte 80.
            if (size >= 84 && head.length >= 84) {
                long triangles = (head[80] & 0xffL)
                        | ((head[81] & 0xffL) << 8)
                        | ((head[82] & 0xffL) << 16)
                        | ((head[83] & 0xffL) << 24);
                if (84 + triangles * 50 == size) return null;
            }
            return "Das sieht nicht nach einer echten STL-Datei aus.";
        }
        // G-Code: Text ohne NUL-Bytes, mit G-/M-Befehlen oder
        // Kommentarzeilen am Anfang.
        int check = Math.min(head.length, 4096);
        String text = new String(head, 0, check,
                StandardCharsets.UTF_8);
        for (int i = 0; i < check; i++) {
            if (head[i] == 0) {
                return "Das sieht nicht nach einer G-Code-Textdatei "
                        + "aus.";
            }
        }
        for (String line : text.split("\\r?\\n")) {
            String t = line.trim();
            if (t.startsWith(";") || t.matches("[GM]\\d+.*")
                    || t.matches("[A-Za-z_]+\\s*=.*")) {
                return null;
            }
        }
        return "Das sieht nicht nach einer G-Code-Datei aus "
                + "(keine G-/M-Befehle gefunden).";
    }

    public static String contentTypeFor(String name) {
        String format = detectFormat(name);
        if ("STL".equals(format)) return "model/stl";
        if ("3MF".equals(format)) return "model/3mf";
        if ("GCODE".equals(format)) {
            return "text/plain; charset=utf-8";
        }
        String n = name == null ? ""
                : name.toLowerCase(Locale.ROOT);
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) {
            return "image/jpeg";
        }
        return "application/octet-stream";
    }

    /* ---------- HTTP-Helfer ---------- */

    public static String htmlEscape(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;")
                .replace(">", "&gt;").replace("\"", "&quot;")
                .replace("'", "&#39;");
    }

    public static String urlEncode(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xff;
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
                    || (c >= '0' && c <= '9') || c == '-' || c == '_'
                    || c == '.' || c == '~') {
                sb.append((char) c);
            } else {
                sb.append('%');
                sb.append(Character.toUpperCase(
                        Character.forDigit(c >> 4, 16)));
                sb.append(Character.toUpperCase(
                        Character.forDigit(c & 0xf, 16)));
            }
        }
        return sb.toString();
    }

    /** URL-Dekodierung (+ = Leerzeichen nur in Query/Formular). */
    public static String urlDecode(String s, boolean plusAsSpace) {
        if (s == null) return "";
        java.io.ByteArrayOutputStream out =
                new java.io.ByteArrayOutputStream();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '%' && i + 2 < s.length()) {
                int hi = Character.digit(s.charAt(i + 1), 16);
                int lo = Character.digit(s.charAt(i + 2), 16);
                if (hi >= 0 && lo >= 0) {
                    out.write((hi << 4) + lo);
                    i += 2;
                    continue;
                }
            }
            if (c == '+' && plusAsSpace) {
                out.write(' ');
            } else if (c < 128) {
                out.write(c);
            } else {
                byte[] bytes = String.valueOf(c)
                        .getBytes(StandardCharsets.UTF_8);
                out.write(bytes, 0, bytes.length);
            }
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    public static Map<String, String> parseQuery(String query) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        if (query == null || query.isEmpty()) return out;
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq < 0) {
                out.put(urlDecode(pair, true), "");
            } else {
                out.put(urlDecode(pair.substring(0, eq), true),
                        urlDecode(pair.substring(eq + 1), true));
            }
        }
        return out;
    }

    /**
     * CSRF-Schutz für POST-Formulare (Login, Upload, Abmelden).
     *
     * Echter Test (v2.4.3, Laptop über Handy-Hotspot
     * 10.11.x.x:8765): Die alte Prüfung verglich den Origin starr
     * Zeichen für Zeichen mit dem Host-Header und lehnte die
     * eigene PIN-Seite ab („Abgelehnt“), z. B. wenn der Browser
     * den Port im Host weglässt, einen anderen Namen für dieselbe
     * private Adresse nutzt (mDNS/.local statt IP) oder sich die
     * Adresse nach Netzwechsel geändert hat.
     *
     * Darum jetzt normalisiert vergleichen und die tatsächliche
     * Server-Adresse (Bind-IP:Port der Verbindung) mitprüfen:
     * Erlaubt ist ein Origin/Referer, wenn er exakt zu Host oder
     * Bind-Adresse passt ODER wenn er selbst eine private
     * Heimnetz-/Hotspot-Adresse (10/172.16-31/192.168/100.64-127,
     * Loopback, *.local) mit dem Server-Port ist und der Referer
     * (falls vorhanden) zu ihm passt. Öffentliche Origins bleiben
     * immer draußen. Zusammen mit PIN-Pflicht, Sitzungs-Cookie
     * (HttpOnly, SameSite=Strict) und „nur private Client-IPs“
     * bleibt die Sicherheit bestehen: Eine fremde Internet-Seite
     * kann weder Origin fälschen noch das Cookie mitschicken.
     */
    public static boolean originAllowed(String origin, String host) {
        return postAllowed(origin, null, host, null);
    }

    public static boolean postAllowed(String origin, String referer,
                                      String host,
                                      String localAuthority) {
        String serverPort = authorityPort(localAuthority);
        if (serverPort == null) serverPort = authorityPort(host);
        if (serverPort == null) serverPort = String.valueOf(PORT);
        String[] trusted = new String[] {
                normalizeAuthority(host, serverPort),
                normalizeAuthority(localAuthority, serverPort) };
        String o = normalizeAuthority(origin, serverPort);
        String r = normalizeAuthority(referer, serverPort);
        if (o == null) {
            // Kein Origin (manche Browser/Privacy-Modi) oder
            // Origin: null -> Referer entscheidet, sonst zulassen
            // (PIN + SameSite-Cookie schützen weiter).
            return r == null || authorityTrusted(r, trusted,
                    serverPort, null);
        }
        if (authorityTrusted(o, trusted, serverPort, r)) return true;
        // Origin passt nicht, aber der Referer ist nachweislich
        // unsere eigene Seite (Browser mit eigenwilligem Origin).
        return r != null && authorityTrusted(r, trusted,
                serverPort, null);
    }

    private static boolean authorityTrusted(String authority,
                                            String[] trusted,
                                            String serverPort,
                                            String referer) {
        if (authority == null) return false;
        for (String t : trusted) {
            if (t != null && t.equals(authority)) return true;
        }
        // Dieselbe private Server-Adresse unter anderem Namen /
        // anderer privater IP nach Netzwechsel: nur mit
        // Server-Port, nur privat/.local, Referer muss passen.
        if (!serverPort.equals(authorityPort(authority))) {
            return false;
        }
        if (!isPrivateAuthorityHost(authorityHost(authority))) {
            return false;
        }
        return referer == null || referer.equals(authority);
    }

    /**
     * "http://10.11.128.105:8765/login" / "10.11.128.105" ->
     * "10.11.128.105:8765" (fehlender Port = Server-Port,
     * Kleinschreibung, Punkt am Host-Ende und Userinfo weg).
     * null bei leer/"null"/unbrauchbar.
     */
    static String normalizeAuthority(String value,
                                     String defaultPort) {
        if (value == null) return null;
        String v = value.trim();
        if (v.isEmpty() || "null".equalsIgnoreCase(v)) return null;
        int scheme = v.indexOf("://");
        if (scheme >= 0) v = v.substring(scheme + 3);
        int slash = v.indexOf('/');
        if (slash >= 0) v = v.substring(0, slash);
        int query = v.indexOf('?');
        if (query >= 0) v = v.substring(0, query);
        int at = v.lastIndexOf('@');
        if (at >= 0) v = v.substring(at + 1);
        v = v.trim().toLowerCase(Locale.ROOT);
        if (v.isEmpty() || v.contains(" ") || v.contains("_")) {
            // Unterstrich ist in Hostnamen unzulässig; IP/Namen
            // unserer Server-Adressen enthalten ihn nie.
            if (!v.matches("[0-9.]+(:[0-9]+)?")) return null;
        }
        String hostPart;
        String portPart = null;
        if (v.startsWith("[")) {
            int close = v.indexOf(']');
            if (close < 0) return null;
            hostPart = v.substring(0, close + 1);
            if (close + 1 < v.length()) {
                if (v.charAt(close + 1) != ':') return null;
                portPart = v.substring(close + 2);
            }
        } else {
            int colon = v.lastIndexOf(':');
            if (colon >= 0 && v.indexOf(':') == colon) {
                hostPart = v.substring(0, colon);
                portPart = v.substring(colon + 1);
            } else {
                hostPart = v;
            }
        }
        if (hostPart.endsWith(".")) {
            hostPart = hostPart.substring(0, hostPart.length() - 1);
        }
        if (hostPart.isEmpty()) return null;
        if (portPart == null || portPart.isEmpty()) {
            portPart = defaultPort;
        }
        if (portPart == null || !portPart.matches("[0-9]{1,5}")) {
            return null;
        }
        int port;
        try {
            port = Integer.parseInt(portPart);
        } catch (NumberFormatException e) {
            return null;
        }
        if (port < 1 || port > 65535) return null;
        return hostPart + ":" + port;
    }

    private static String authorityHost(String authority) {
        if (authority == null) return null;
        int colon = authority.lastIndexOf(':');
        return colon >= 0 ? authority.substring(0, colon)
                : authority;
    }

    private static String authorityPort(String authority) {
        String n = normalizeAuthority(authority,
                String.valueOf(PORT));
        if (n == null) return null;
        return n.substring(n.lastIndexOf(':') + 1);
    }

    private static boolean isPrivateAuthorityHost(String host) {
        if (host == null) return false;
        String h = host;
        if (h.startsWith("[") && h.endsWith("]")) {
            h = h.substring(1, h.length() - 1);
        }
        if ("localhost".equals(h) || h.endsWith(".local")) {
            return true;
        }
        return isAllowedClientIp(h);
    }

    /**
     * Geheimnisse aus Texten entfernen, bevor sie in Antworten,
     * Fehlern oder Logs landen könnten: Bearer-Token, access_token,
     * token=/password=/secret=/authorization=/cookie=-Werte.
     */
    public static String scrubSecrets(String text) {
        if (text == null) return "";
        String out = text;
        out = out.replaceAll("(?i)Bearer\\s+[A-Za-z0-9._~+/=-]+",
                "Bearer •••");
        out = out.replaceAll(
                "(?i)(access_token|token|password|passwd|secret|"
                        + "authorization|cookie|api[_-]?key)"
                        + "(\\s*[:=]\\s*)[^\\s&,;\"']+",
                "$1$2•••");
        return out;
    }

    /* ---------- PC-Weboberfläche: Sortierung/API ---------- */

    /**
     * „Letzte G-Codes“: neueste zuerst (Änderungszeit absteigend),
     * bei Gleichstand Name aufsteigend. Negativ = a vor b.
     */
    public static int compareRecentGcode(long modifiedA, String nameA,
                                         long modifiedB, String nameB) {
        if (modifiedA != modifiedB) {
            return modifiedA > modifiedB ? -1 : 1;
        }
        String a = nameA == null ? "" : nameA;
        String b = nameB == null ? "" : nameB;
        return a.compareToIgnoreCase(b);
    }

    /** Datum für die Web-Ansicht, z. B. "15.12.2026 14:30". */
    public static String formatDateTimeDe(long ms) {
        if (ms <= 0) return "";
        return new java.text.SimpleDateFormat("dd.MM.yyyy HH:mm",
                Locale.GERMANY).format(new java.util.Date(ms));
    }

    /**
     * Nur diese App-Skripte darf der Server an den PC-Browser
     * ausliefern (Allowlist, kein Verzeichnis-Zugriff): die
     * Weboberfläche selbst, Sprachen und Teile-Generator.
     * Kein Token/Zugangsdaten in diesen Dateien.
     */
    public static boolean isWebAsset(String name) {
        return "server.js".equals(name) || "i18n.js".equals(name)
                || "generator.js".equals(name)
                || "icon.png".equals(name);
    }

    /** JSON-String sicher quoten (API-Antworten ohne Fremd-Lib). */
    public static String jsonString(String s) {
        if (s == null) return "\"\"";
        StringBuilder sb = new StringBuilder(s.length() + 2);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format(Locale.ROOT,
                                "\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        sb.append('"');
        return sb.toString();
    }

    public static String formatSizeDe(long bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) {
            return (Math.round(bytes / 102.4) / 10.0 + " KB")
                    .replace('.', ',');
        }
        return (Math.round(bytes / 104857.6) / 10.0 + " MB")
                .replace('.', ',');
    }
}
