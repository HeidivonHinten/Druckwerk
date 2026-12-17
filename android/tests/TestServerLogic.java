import de.oskar.druckarchiv.ServerLogic;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;

/**
 * JVM-Test des lokalen Heimnetz-Servers: Standardwerte (aus, kein
 * Autostart – schwache Handys), PIN-Hash/Vergleich, Sitzungen,
 * Rate-Limit, Pfad-Schutz, Upload-Grenzen/Typprüfung, keine
 * Token-Ausgabe, Heimnetz-/Bind-Regeln, Auto-Aus/WLAN/Boot.
 * Keine echten PINs/Tokens/Adressen von Nutzer.
 */
public class TestServerLogic {
    public static void main(String[] args) throws Exception {
        /* Standardwerte: aus, kein Autostart, nur lesend */
        ServerLogic.Settings d = ServerLogic.defaultSettings();
        check("Standard: Server aus", !d.enabled);
        check("Standard: kein Autostart", !d.bootStart);
        check("Standard: PIN-Schutz an", d.pinProtection);
        check("Standard: nur lesend (kein Upload)", !d.allowUpload);
        check("Standard: nur WLAN", d.wifiOnly);
        check("Standard: Hotspot/mobile Daten aus",
                !d.allowHotspot && "wifi".equals(d.networkMode));
        check("Standard: kein WakeLock", !d.wakeLock);
        check("Standard: kein Auto-Aus", d.autoOffHours == 0
                && !d.lowBatteryStop);
        check("Start ohne Einschalten blockiert",
                ServerLogic.startBlockReason(d, true) != null);
        d.enabled = true;
        check("Start mit PIN-Schutz ohne PIN blockiert",
                ServerLogic.startBlockReason(d, false) != null);
        check("Start mit PIN ok",
                ServerLogic.startBlockReason(d, true) == null);
        d.pinProtection = false;
        check("PIN Pflicht: Start ohne PIN immer blockiert",
                ServerLogic.startBlockReason(d, false) != null);
        check("PIN Pflicht: sanitized erzwingt Schutz an",
                d.sanitized().pinProtection);

        /* BootReceiver: ohne Einschalten inaktiv */
        ServerLogic.Settings boot = ServerLogic.defaultSettings();
        check("Boot: Standard tut nichts",
                !ServerLogic.shouldStartOnBoot(boot, false, false));
        boot.enabled = true;
        check("Boot: ohne Autostart nichts",
                !ServerLogic.shouldStartOnBoot(boot, true, false));
        check("App-Update: eingeschaltet startet wieder",
                ServerLogic.shouldStartOnBoot(boot, true, true));
        boot.bootStart = true;
        check("Boot: mit Autostart + PIN startet",
                ServerLogic.shouldStartOnBoot(boot, true, false));
        check("Boot: Autostart ohne PIN blockiert",
                !ServerLogic.shouldStartOnBoot(boot, false, false));
        boot.enabled = false;
        check("Boot: aus bleibt aus",
                !ServerLogic.shouldStartOnBoot(boot, true, false)
                        && !ServerLogic.shouldStartOnBoot(boot, true,
                                true));

        /* Einstellungen säubern */
        ServerLogic.Settings s = ServerLogic.defaultSettings();
        s.autoOffHours = 7;
        s.lowBatteryPercent = 99;
        s = s.sanitized();
        check("Auto-Aus nur 0/1/4/12", s.autoOffHours == 0);
        check("Akku-Schwelle gedeckelt", s.lowBatteryPercent == 50);

        /* PIN-Format + Hash */
        check("PIN ok", ServerLogic.isValidPin("483920"));
        check("PIN zu kurz", !ServerLogic.isValidPin("123"));
        check("PIN Trivial abgelehnt",
                !ServerLogic.isValidPin("0000")
                        && !ServerLogic.isValidPin("1234")
                        && !ServerLogic.isValidPin("4321"));
        check("PIN nur Ziffern", !ServerLogic.isValidPin("12a456"));
        String record = ServerLogic.hashPinRecord("483920");
        check("Hash enthält keine PIN", !record.contains("483920"));
        check("PIN-Vergleich ok",
                ServerLogic.verifyPinRecord("483920", record));
        check("PIN-Vergleich falsch abgelehnt",
                !ServerLogic.verifyPinRecord("483921", record));
        check("Kaputter Datensatz abgelehnt",
                !ServerLogic.verifyPinRecord("483920", "unsinn")
                        && !ServerLogic.verifyPinRecord("483920",
                                null));
        String record2 = ServerLogic.hashPinRecord("483920");
        check("Zufalls-Salz", !record.equals(record2));

        /* Sitzungen */
        ServerLogic.Sessions sessions = new ServerLogic.Sessions();
        long now = 1000000L;
        String token = sessions.create(now);
        check("Sitzung gültig", sessions.isValid(token, now + 1000));
        check("Sitzung abgelaufen",
                !sessions.isValid(token,
                        now + ServerLogic.SESSION_TTL_MS + 1));
        String token2 = sessions.create(now);
        sessions.invalidateAll();
        check("PIN-Wechsel: Sitzungen ungültig",
                !sessions.isValid(token2, now + 1000));
        check("Cookie HttpOnly + SameSite + Ablauf",
                ServerLogic.sessionCookieHeader("abc")
                        .contains("HttpOnly")
                        && ServerLogic.sessionCookieHeader("abc")
                                .contains("SameSite=Strict")
                        && ServerLogic.sessionCookieHeader("abc")
                                .contains("Max-Age="));
        check("Cookie lesen", "xyz".equals(ServerLogic.cookieValue(
                "a=1; druckwerk_session=xyz; b=2",
                ServerLogic.SESSION_COOKIE)));

        /* Rate-Limit */
        ServerLogic.RateLimiter limiter =
                new ServerLogic.RateLimiter();
        for (int i = 0; i < 4; i++) {
            limiter.recordFailure("192.168.1.50", now);
        }
        check("4 Fehler noch erlaubt",
                limiter.waitMs("192.168.1.50", now) == 0);
        limiter.recordFailure("192.168.1.50", now);
        check("5 Fehler: Sperre",
                limiter.waitMs("192.168.1.50", now) > 0);
        check("Andere Adresse nicht gesperrt",
                limiter.waitMs("192.168.1.51", now) == 0);
        check("Sperre läuft ab",
                limiter.waitMs("192.168.1.50", now + 31000) == 0);
        limiter.recordSuccess("192.168.1.50");
        check("Erfolg setzt zurück",
                limiter.waitMs("192.168.1.50", now) == 0);

        /* Heimnetz-Adressen */
        check("LAN-IPs", ServerLogic.isLanIpv4("192.168.1.10")
                && ServerLogic.isLanIpv4("10.0.0.5")
                && ServerLogic.isLanIpv4("172.16.0.5")
                && ServerLogic.isLanIpv4("100.64.0.5"));
        check("Öffentlich keine LAN-IP",
                !ServerLogic.isLanIpv4("8.8.8.8")
                && !ServerLogic.isLanIpv4("172.32.0.5")
                && !ServerLogic.isLanIpv4("keine ip"));
        check("Client nur privat",
                ServerLogic.isAllowedClientIp("192.168.1.50")
                        && ServerLogic.isAllowedClientIp("127.0.0.1")
                        && !ServerLogic.isAllowedClientIp("8.8.8.8")
                        && !ServerLogic.isAllowedClientIp("203.0.113.9"));

        /* Bind-Adresse wählen */
        List<String[]> candidates = Arrays.asList(
                new String[] { "rmnet0", "10.20.30.40" },
                new String[] { "wlan0", "192.168.1.42" },
                new String[] { "tun0", "100.64.0.5" });
        check("WLAN vor VPN, Mobilfunk nie",
                "192.168.1.42".equals(ServerLogic.chooseBindAddress(
                        candidates, true)));
        check("Ohne WLAN + wifiOnly: warten statt falsch binden",
                ServerLogic.chooseBindAddress(Arrays.<String[]>asList(
                        new String[] { "rmnet0", "10.20.30.40" },
                        new String[] { "tun0", "100.64.0.5" }),
                        true) == null);
        check("VPN erlaubt wenn nicht nur WLAN",
                "100.64.0.5".equals(ServerLogic.chooseBindAddress(
                        Arrays.<String[]>asList(
                                new String[] { "tun0",
                                        "100.64.0.5" }),
                        false)));
        check("Öffentliche IP nie binden",
                ServerLogic.chooseBindAddress(Arrays.<String[]>asList(
                        new String[] { "wlan0", "8.8.8.8" }),
                        false) == null);

        /* Auto-Aus / WLAN-Pause */
        ServerLogic.Settings auto = ServerLogic.defaultSettings();
        auto.autoOffHours = 1;
        check("Auto-Aus Zeit",
                "zeit".equals(ServerLogic.autoStopReason(auto, now,
                        now + 60L * 60 * 1000, 90, false)));
        check("Vor Zeit kein Auto-Aus",
                ServerLogic.autoStopReason(auto, now,
                        now + 30L * 60 * 1000, 90, false) == null);
        auto.autoOffHours = 0;
        auto.lowBatteryStop = true;
        auto.lowBatteryPercent = 20;
        check("Auto-Aus Akku",
                "akku".equals(ServerLogic.autoStopReason(auto, now,
                        now, 15, false)));
        check("Beim Laden kein Akku-Aus",
                ServerLogic.autoStopReason(auto, now, now, 15,
                        true) == null);
        check("WLAN-Pause nur wenn eingestellt",
                ServerLogic.shouldPauseForWifi(auto, false)
                        && !ServerLogic.shouldPauseForWifi(auto, true));
        auto.networkMode = "both";
        check("Beides: Pause nur ohne WLAN und Hotspot",
                ServerLogic.shouldPauseForNetwork(auto, false, false)
                && !ServerLogic.shouldPauseForNetwork(auto, false,
                        true)
                && !ServerLogic.shouldPauseForNetwork(auto, true,
                        false));

        /* Hotspot unterwegs (v2.4.3): Modi + Schnittstellen */
        check("Hotspot-Schnittstellen erkannt",
                ServerLogic.isHotspotInterface("ap0")
                && ServerLogic.isHotspotInterface("swlan0")
                && ServerLogic.isHotspotInterface("wlan1")
                && ServerLogic.isHotspotInterface("rndis0")
                && !ServerLogic.isHotspotInterface("wlan0")
                && ServerLogic.isWifiClientInterface("wlan0")
                && !ServerLogic.isWifiClientInterface("ap0"));
        List<String[]> hotspotOnly = Arrays.asList(
                new String[] { "rmnet0", "10.20.30.40" },
                new String[] { "ap0", "192.168.43.1" });
        ServerLogic.Settings wifiMode =
                ServerLogic.defaultSettings();
        check("Nur WLAN: Hotspot wird NICHT gebunden (Standard aus)",
                ServerLogic.chooseBindAddress(hotspotOnly,
                        wifiMode) == null);
        ServerLogic.Settings hotspotMode =
                ServerLogic.defaultSettings();
        hotspotMode.networkMode = "hotspot";
        check("Nur Hotspot: Hotspot-Adresse gebunden",
                "192.168.43.1".equals(ServerLogic.chooseBindAddress(
                        hotspotOnly, hotspotMode)));
        check("Nur Hotspot: WLAN allein reicht nicht",
                ServerLogic.chooseBindAddress(candidates,
                        hotspotMode) == null);
        ServerLogic.Settings bothMode =
                ServerLogic.defaultSettings();
        bothMode.networkMode = "both";
        check("Beides: WLAN vor Hotspot",
                "192.168.1.42".equals(ServerLogic.chooseBindAddress(
                        Arrays.<String[]>asList(
                                new String[] { "ap0",
                                        "192.168.43.1" },
                                new String[] { "wlan0",
                                        "192.168.1.42" }),
                        bothMode)));
        check("Beides ohne WLAN: Hotspot gebunden",
                "192.168.43.1".equals(ServerLogic.chooseBindAddress(
                        hotspotOnly, bothMode)));
        check("Modus säubert Ableitungen",
                bothMode.sanitized().allowHotspot
                && !bothMode.sanitized().wifiOnly
                && !wifiMode.sanitized().allowHotspot
                && wifiMode.sanitized().wifiOnly);
        check("Ungültiger Modus -> nur WLAN",
                "wifi".equals(ServerLogic.defaultSettings()
                        .sanitized().networkMode));
        check("Bind-Art Hotspot für Anzeige",
                "hotspot".equals(ServerLogic.bindNetworkKind(
                        hotspotOnly, "192.168.43.1")));
        check("Wartemeldung nennt Hotspot-Schalter",
                ServerLogic.waitingMessage(wifiMode)
                        .contains("Hotspot/mobile Daten")
                && ServerLogic.waitingMessage(hotspotMode)
                        .contains("Wartet auf Hotspot"));

        /* Pfad-Schutz */
        File root = new File(System.getProperty("java.io.tmpdir"),
                "druckarchiv-server-test");
        root.mkdirs();
        check("Normaler Pfad ok",
                ServerLogic.resolveWithin(root, "datei.stl") != null);
        check("Traversal abgelehnt",
                ServerLogic.resolveWithin(root, "../geheim") == null
                        && ServerLogic.resolveWithin(root,
                                "a/../../geheim") == null
                        && ServerLogic.resolveWithin(root,
                                "/etc/passwd") == null
                        && ServerLogic.resolveWithin(root,
                                "a\\b") == null);
        check("Interner Name sicher",
                ServerLogic.isSafeFileName("f123_halter.stl")
                        && !ServerLogic.isSafeFileName("../x.stl")
                        && !ServerLogic.isSafeFileName("a/b.stl"));

        /* Upload-Namen + Typprüfung + Grenzen */
        check("Upload-Name Pfad weg", "halter.stl".equals(
                ServerLogic.sanitizeDisplayName(
                        "C:\\Users\\x\\halter.stl")));
        check("Upload-Name Traversal weg", "boese.stl".equals(
                ServerLogic.sanitizeDisplayName("../../boese.stl")));
        check("Interner Name wie App-Import",
                ServerLogic.internalNameFor("f1", "Mein Halter.stl")
                        .equals("f1_Mein_Halter.stl"));
        byte[] zipHead = new byte[] { 'P', 'K', 3, 4, 0, 0 };
        check("3MF ok", ServerLogic.validateUpload("box.3mf", 1000,
                zipHead) == null);
        check("3MF falscher Inhalt abgelehnt",
                ServerLogic.validateUpload("box.3mf", 1000,
                        "kein zip".getBytes(
                                StandardCharsets.UTF_8)) != null);
        check("STL ASCII ok", ServerLogic.validateUpload("a.stl",
                500, "solid test\n facet".getBytes(
                        StandardCharsets.UTF_8)) == null);
        byte[] binaryStl = new byte[84];
        binaryStl[80] = 2; // 2 Dreiecke -> 84 + 100 = 184 Byte
        check("STL binär ok", ServerLogic.validateUpload("a.stl",
                184, binaryStl) == null);
        check("STL falscher Inhalt abgelehnt",
                ServerLogic.validateUpload("a.stl", 500,
                        "hallo welt, kein modell".getBytes(
                                StandardCharsets.UTF_8)) != null);
        check("G-Code ok", ServerLogic.validateUpload("d.gcode",
                500, "; Kommentar\nG28\nM104 S200".getBytes(
                        StandardCharsets.UTF_8)) == null);
        check("Falsche Endung abgelehnt",
                ServerLogic.validateUpload("boese.html", 100,
                        "<html>".getBytes(StandardCharsets.UTF_8))
                        != null
                        && ServerLogic.validateUpload("a.stl.exe",
                                100, zipHead) != null);
        check("Zu groß abgelehnt", ServerLogic.validateUpload(
                "a.stl", ServerLogic.MAX_UPLOAD_BYTES + 1,
                "solid".getBytes(StandardCharsets.UTF_8)) != null);
        check("Leer abgelehnt", ServerLogic.validateUpload("a.stl",
                0, zipHead) != null);

        /* Keine Token-Ausgabe in Antworten/Fehlern */
        String dirty = "Fehler Authorization: Bearer abcdef123456 "
                + "access_token=geheim123 token=xyz password=hunter2";
        String clean = ServerLogic.scrubSecrets(dirty);
        check("scrub entfernt Token/Passwort",
                !clean.contains("abcdef123456")
                        && !clean.contains("geheim123")
                        && !clean.contains("hunter2"));
        check("HTML-Escape", "&lt;script&gt;".equals(
                ServerLogic.htmlEscape("<script>")));
        check("Origin-Prüfung",
                ServerLogic.originAllowed(
                        "http://192.168.1.42:8765",
                        "192.168.1.42:8765")
                        && !ServerLogic.originAllowed(
                                "http://boese.example",
                                "192.168.1.42:8765")
                        && ServerLogic.originAllowed("",
                                "192.168.1.42:8765"));

        /* Regression v2.4.3 (des Nutzers echter Web-Test): PIN-Seite
           über Handy-Hotspot 10.11.x.x:8765 erreicht, nach
           PIN-Eingabe kam „Abgelehnt“. Login muss über wechselnde
           private IPs (Heim-WLAN, Hotspot, Netzwechsel) gehen,
           öffentliche Origins bleiben draußen. */
        check("Login Heim-WLAN exakt",
                ServerLogic.postAllowed(
                        "http://192.168.1.10:8765",
                        "http://192.168.1.10:8765/login",
                        "192.168.1.10:8765",
                        "192.168.1.10:8765"));
        check("Login Hotspot 10.x exakt (des Nutzers Fall)",
                ServerLogic.postAllowed(
                        "http://10.11.128.105:8765",
                        "http://10.11.128.105:8765/login",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765"));
        check("Login Host ohne Port (Browser-Eigenheit)",
                ServerLogic.postAllowed(
                        "http://10.11.128.105:8765",
                        "http://10.11.128.105:8765/login",
                        "10.11.128.105",
                        "10.11.128.105:8765"));
        check("Login Origin ohne Port",
                ServerLogic.postAllowed(
                        "http://192.168.43.1",
                        "http://192.168.43.1:8765/login",
                        "192.168.43.1:8765",
                        "192.168.43.1:8765"));
        check("Login mDNS-Name statt IP",
                ServerLogic.postAllowed(
                        "http://handy.local:8765",
                        "http://handy.local:8765/login",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765"));
        check("Login Netzwechsel alte private IP + Referer passt",
                ServerLogic.postAllowed(
                        "http://192.168.1.10:8765",
                        "http://192.168.1.10:8765/login",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765"));
        check("Login Origin null + Referer eigene Seite",
                ServerLogic.postAllowed("null",
                        "http://10.11.128.105:8765/login",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765"));
        check("Login ohne Origin/Referer (Privacy) + PIN",
                ServerLogic.postAllowed("", "",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765"));
        check("Öffentliche Origin bleibt draußen",
                !ServerLogic.postAllowed(
                        "https://boese.example",
                        "https://boese.example/angriff",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765")
                && !ServerLogic.postAllowed(
                        "http://8.8.8.8:8765",
                        "http://8.8.8.8:8765/login",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765"));
        check("Fremder privater Port bleibt draußen",
                !ServerLogic.postAllowed(
                        "http://192.168.1.10:9999",
                        "http://192.168.1.10:9999/login",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765"));
        check("Referer fremd + Origin fremd draußen",
                !ServerLogic.postAllowed(
                        "http://192.168.1.10:8765",
                        "https://boese.example/",
                        "10.11.128.105:8765",
                        "10.11.128.105:8765"));

        /* Login-Flow als Mock-Integration: falsche PIN, richtige
           PIN -> Cookie -> Upload/Download erlaubt, Sitzung
           abgelaufen -> wieder PIN. */
        ServerLogic.Sessions loginSessions =
                new ServerLogic.Sessions();
        String pinRecord = ServerLogic.hashPinRecord("483920");
        check("Flow: falsche PIN keine Sitzung",
                !ServerLogic.verifyPinRecord("000001", pinRecord)
                && loginSessions.size(now) == 0);
        String loginToken = ServerLogic.verifyPinRecord(
                "483920", pinRecord)
                ? loginSessions.create(now) : null;
        String cookie = ServerLogic.sessionCookieHeader(loginToken);
        check("Flow: Cookie DruckWerk + HttpOnly + SameSite",
                cookie.startsWith("druckwerk_session=")
                && cookie.contains("HttpOnly")
                && cookie.contains("SameSite=Strict")
                && cookie.contains("Path=/"));
        String sentBack = ServerLogic.cookieValue(
                "druckwerk_session=" + loginToken,
                ServerLogic.SESSION_COOKIE);
        check("Flow: nach Login Upload-Typprüfung ok",
                loginSessions.isValid(sentBack, now + 1000)
                && ServerLogic.validateUpload("halter.stl", 500,
                        "solid test\n facet".getBytes(
                                StandardCharsets.UTF_8)) == null);
        check("Flow: nach Login Download-Pfad ok",
                loginSessions.isValid(sentBack, now + 1000)
                && ServerLogic.resolveWithin(root,
                        "halter.stl") != null
                && ServerLogic.resolveWithin(root,
                        "../geheim") == null);
        check("Flow: Sitzung abgelaufen -> PIN erneut",
                !loginSessions.isValid(sentBack,
                        now + ServerLogic.SESSION_TTL_MS + 1));
        check("Flow: altes Cookie wird noch gelesen",
                "alt123".equals(ServerLogic.cookieValue(
                        "druckarchiv_session=alt123",
                        ServerLogic.LEGACY_SESSION_COOKIE)));

        /* PC-Weboberfläche: letzte G-Codes, API, Allowlist */
        check("Letzte G-Codes neueste zuerst",
                ServerLogic.compareRecentGcode(3000, "neu.gcode",
                        1000, "alt.gcode") < 0
                && ServerLogic.compareRecentGcode(1000, "alt.gcode",
                        3000, "neu.gcode") > 0);
        check("Letzte G-Codes Gleichstand Name",
                ServerLogic.compareRecentGcode(3000, "a.gcode",
                        3000, "b.gcode") < 0);
        check("Datum deutsch / leer bei unbekannt",
                ServerLogic.formatDateTimeDe(0).isEmpty()
                && ServerLogic.formatDateTimeDe(1765800000000L)
                        .matches("\\d{2}\\.\\d{2}\\.\\d{4} "
                                + "\\d{2}:\\d{2}"));
        check("Web-Asset-Allowlist",
                ServerLogic.isWebAsset("server.js")
                && ServerLogic.isWebAsset("i18n.js")
                && ServerLogic.isWebAsset("generator.js")
                && !ServerLogic.isWebAsset("app.js")
                && !ServerLogic.isWebAsset("../server.js")
                && !ServerLogic.isWebAsset("bridge.js"));
        check("JSON-String quotet sicher",
                "\"a\\\"b\\\\c\\nd\"".equals(
                        ServerLogic.jsonString("a\"b\\c\nd"))
                && "\"\"".equals(ServerLogic.jsonString(null)));
        check("JSON ohne Token-Felder (Allowlist-Prinzip)",
                !ServerLogic.jsonString("Bibliothek")
                        .contains("token"));

        System.out.println("Server-Logik-Test: alle Prüfungen ok");
    }

    private static void check(String name, boolean ok) {
        System.out.println((ok ? "OK  " : "FEHLER ") + name);
        if (!ok) System.exit(1);
    }
}
