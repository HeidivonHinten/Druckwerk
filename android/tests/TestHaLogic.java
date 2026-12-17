import de.oskar.druckarchiv.HaLogic;
import de.oskar.druckarchiv.HaStore;

import java.util.Arrays;
import java.util.List;

import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/**
 * JVM-Test der Home-Assistant-Logik (Etappe C): Adress-Regeln,
 * deutsche Fehlertexte, Statuswechsel und die AES-GCM-Ver-
 * schlüsselung des Tokens (mit Testschlüssel statt Keystore,
 * keine echten Zugangsdaten).
 */
public class TestHaLogic {
    public static void main(String[] args) throws Exception {
        // Adressen: http nur Heimnetz, fern nur https
        check("LAN http ok", "http://192.168.1.10:8123".equals(
                HaLogic.normalizeBaseUrl("http://192.168.1.10:8123/")));
        check("ohne Schema Heimnetz", "http://192.168.1.10:8123".equals(
                HaLogic.normalizeBaseUrl("192.168.1.10:8123")));
        check("local ok", HaLogic.normalizeBaseUrl(
                "http://homeassistant.local:8123") != null);
        check("oeffentlich http abgelehnt", HaLogic.normalizeBaseUrl(
                "http://ha.example.de:8123") == null);
        check("fern https ok", "https://ha.example.de".equals(
                HaLogic.normalizeBaseUrl("https://ha.example.de/")));
        check("Zugangsdaten in URL abgelehnt", HaLogic.normalizeBaseUrl(
                "https://user:pass@ha.example.de") == null);
        check("Query abgelehnt", HaLogic.normalizeBaseUrl(
                "http://192.168.1.10:8123/?x=1") == null);
        check("Unsinn abgelehnt",
                HaLogic.normalizeBaseUrl("keine adresse") == null);

        // Entity-/Service-Format
        check("Entity ok", HaLogic.isEntityId("sensor.kobra_s1_status"));
        check("Entity mit Pfad abgelehnt",
                !HaLogic.isEntityId("sensor.x/../api"));
        check("Service ok", HaLogic.isServicePart(
                "print_and_upload_save_in_cloud"));
        check("Service mit Slash abgelehnt",
                !HaLogic.isServicePart("a/b"));

        // Fehlertexte deutsch, ohne Token
        String secret = "test-token-nicht-echt";
        check("401 Token-Text", HaLogic.httpErrorText(401, "test")
                .contains("Token abgelehnt"));
        check("404 Kamera-Text", HaLogic.httpErrorText(404, "camera")
                .contains("Kamera"));
        check("404 Service-Text", HaLogic.httpErrorText(404, "start")
                .contains("Integration"));
        check("413 Groessen-Text", HaLogic.httpErrorText(413, "upload")
                .contains("zu groß"));
        check("500 kein Retry-Text", HaLogic.httpErrorText(500, "start")
                .contains("nichts automatisch wiederholt"));
        check("scrub entfernt Token",
                !HaLogic.scrub("Fehler " + secret, secret).contains(secret));
        // v2.10.8: 400-Body für Diagnose, bereinigt ohne Token
        String body400 = "{\"message\":\"required key not provided "
                + "@ data[printer_id]\",\"token\":\"" + secret
                + "\",\"authorization\":\"Bearer " + secret + "\"}";
        String clean400 = HaLogic.sanitizeErrorBody(body400, secret);
        check("400-Body Diagnose ohne Token",
                clean400.contains("required key not provided")
                && !clean400.contains(secret));
        check("400-Body Diagnose ohne Token-Feld",
                !clean400.toLowerCase().contains("token")
                && !clean400.toLowerCase().contains("authorization"));
        check("400-Body gekappt",
                HaLogic.sanitizeErrorBody(
                        new String(new char[5000]).replace('\0', 'x'),
                        secret).length() <= 2000);

        // Ausweich-Regeln: nur Netzwerkfehler ohne Antwort; Aktionen
        // nur bei nachweislich nicht gesendeter Anfrage
        check("Lesend darf ausweichen", HaLogic.fallbackAllowed(
                "read", 0, true, true));
        check("Aktion nicht gesendet darf ausweichen",
                HaLogic.fallbackAllowed("start", 0, false, true)
                && HaLogic.fallbackAllowed("upload", 0, false, true)
                && HaLogic.fallbackAllowed("control", 0, false, true));
        check("Gesendete Aktion nie wiederholen", !HaLogic
                .fallbackAllowed("start", 0, true, true)
                && !HaLogic.fallbackAllowed("upload", 0, true, true)
                && !HaLogic.fallbackAllowed("control", 0, true, true));
        check("Kein Ausweichen bei 401/403", !HaLogic.fallbackAllowed(
                "read", 401, false, false)
                && !HaLogic.fallbackAllowed("start", 403, false, false));
        check("Kein Ausweichen bei 404/500", !HaLogic.fallbackAllowed(
                "read", 404, false, false)
                && !HaLogic.fallbackAllowed("read", 500, false, false));
        check("Kein Ausweichen ohne Netzwerkfehler", !HaLogic
                .fallbackAllowed("read", 0, false, false));

        // Adress-Reihenfolge + via-Bezeichnung (nie die Adresse selbst)
        check("Reihenfolge aktive zuerst", HaLogic.orderedBases(
                "https://fern.example", "http://192.168.1.10:8123",
                "https://fern.example").equals(Arrays.asList(
                "https://fern.example", "http://192.168.1.10:8123")));
        check("Reihenfolge ohne Fern-Adresse", HaLogic.orderedBases(
                "http://192.168.1.10:8123", "http://192.168.1.10:8123",
                "").size() == 1);
        check("via zuhause/fern/leer", "zuhause".equals(HaLogic.viaOf(
                "http://192.168.1.10:8123", "http://192.168.1.10:8123",
                "https://fern.example"))
                && "fern".equals(HaLogic.viaOf("https://fern.example",
                "http://192.168.1.10:8123", "https://fern.example"))
                && "".equals(HaLogic.viaOf("", "http://x", "https://y")));

        // errorKind-Zuordnung
        check("errorKind auth", "auth".equals(
                HaLogic.errorKindFor(401, "test"))
                && "auth".equals(HaLogic.errorKindFor(403, "status")));
        check("errorKind unreachable", "unreachable".equals(
                HaLogic.errorKindFor(0, "status")));
        check("errorKind not_found Kamera", "not_found".equals(
                HaLogic.errorKindFor(404, "camera")));
        check("errorKind integration Aktion", "integration".equals(
                HaLogic.errorKindFor(404, "start"))
                && "integration".equals(
                        HaLogic.errorKindFor(404, "control")));
        check("errorKind too_large", "too_large".equals(
                HaLogic.errorKindFor(413, "upload")));
        check("errorKind server", "server".equals(
                HaLogic.errorKindFor(500, "start")));
        check("errorKind invalid", "invalid".equals(
                HaLogic.errorKindFor(400, "control")));

        // Fehlertexte: Fern-Adresse fehlt / beide geprüft, ohne Token
        String noRemote = HaLogic.unreachableText("Zeitüberschreitung",
                true, false, false);
        check("Text Fern-Adresse fehlt", noRemote.contains(
                "Fern-Adresse ist nicht eingetragen")
                && !noRemote.contains(secret));
        String bothTried = HaLogic.unreachableText(null, true, true,
                true);
        check("Text beide Adressen geprüft", bothTried.contains(
                "beide geprüft") && !bothTried.contains(secret));
        check("Text Integration fehlt", HaLogic
                .integrationMissingText().contains("print_and_upload"));
        check("Text Entitaeten fehlen", HaLogic.entitiesMissingText()
                .contains("Keine Anycubic-Entitäten"));
        check("Alle HTTP-Texte ohne Token",
                !HaLogic.httpErrorText(401, "test").contains(secret)
                && !HaLogic.httpErrorText(404, "start").contains(secret)
                && !HaLogic.httpErrorText(413, "upload").contains(secret)
                && !HaLogic.httpErrorText(500, "start").contains(secret));

        // Zeitbudget: gesamt 10 s, nicht 8+30 s je Adresse
        check("Zeitbudget Status 10s gesamt",
                HaLogic.HA_READ_BUDGET_MS == 10000
                && HaLogic.connectTimeoutMs(10000)
                        + HaLogic.readTimeoutMs(10000) <= 10000
                && HaLogic.connectTimeoutMs(2000) >= 1200
                && HaLogic.readTimeoutMs(2000) >= 1500);

        // Discovery: nur lesende Registry-Kommandos per WebSocket
        check("WS-Allowlist nur Registry lesend",
                HaLogic.isAllowedWsCommand("config_entries/get")
                && HaLogic.isAllowedWsCommand(
                        "config/device_registry/list")
                && HaLogic.isAllowedWsCommand(
                        "config/entity_registry/list")
                && !HaLogic.isAllowedWsCommand("call_service")
                && !HaLogic.isAllowedWsCommand(
                        "config/device_registry/update")
                && !HaLogic.isAllowedWsCommand(null)
                && HaLogic.HA_DISCOVERY_BUDGET_MS == 24000);

        // ACE-Erkennung aus Beispiel-States (Format wie HaClient)
        List<String> aceSensors = Arrays.asList(
                "sensor.kobra_s1_ace_slot_1 Kobra S1 ACE Slot 1\n"
                        + "state=PETG #112233\nattrs={}",
                "sensor.kobra_s1_ace_slot_2 Kobra S1 ACE Slot 2\n"
                        + "state=PLA #ff0000\nattrs={}",
                "sensor.kobra_s1_status Kobra S1 Status\n"
                        + "state=idle\nattrs={}");
        check("ACE Slot-Sensoren erkannt",
                HaLogic.aceSlotCount(aceSensors) == 2
                && HaLogic.aceDetailsPresent(aceSensors));
        List<String> aceAttrs = Arrays.asList(
                "sensor.anycubic_kobra_s1 Anycubic Kobra S1\n"
                        + "state=idle\nattrs={\"ace_slots\":["
                        + "{\"slot\":1,\"material\":\"PETG\","
                        + "\"color\":\"#112233\"},"
                        + "{\"slot\":3,\"material\":\"ABS\","
                        + "\"remaining_percent\":40}]}");
        check("ACE Attribute erkannt",
                HaLogic.aceSlotCount(aceAttrs) == 2);
        List<String> noAce = Arrays.asList(
                "sensor.kobra_s1_status Kobra S1 Status\n"
                        + "state=printing\nattrs={}",
                "sensor.kobra_s1_ace_humidity Kobra S1 ACE Humidity\n"
                        + "state=35\nattrs={}",
                "sensor.kobra_s1_ace_slot_1 Kobra S1 ACE Slot 1\n"
                        + "state=unknown\nattrs={}");
        check("Keine ACE-Details ehrlich leer",
                HaLogic.aceSlotCount(noAce) == 0
                && !HaLogic.aceDetailsPresent(noAce));
        check("Fremde ACE-Entitaet zaehlt nicht",
                HaLogic.aceSlotCount(Arrays.asList(
                        "sensor.ace_slot_1 ACE Slot 1\n"
                                + "state=PETG\nattrs={}")) == 0);

        // Drucker online ja/nein/nicht erkennbar
        check("Online ueber Status", Boolean.TRUE.equals(
                HaLogic.printerOnline(Arrays.asList(
                        "sensor.kobra_s1_status Kobra S1 Status\n"
                                + "state=idle\nattrs={}"))));
        check("Offline ueber unavailable", Boolean.FALSE.equals(
                HaLogic.printerOnline(Arrays.asList(
                        "sensor.kobra_s1_status Kobra S1 Status\n"
                                + "state=unavailable\nattrs={}"))));
        check("Online ueber Binary-Sensor", Boolean.TRUE.equals(
                HaLogic.printerOnline(Arrays.asList(
                        "binary_sensor.anycubic_kobra_s1_online Online\n"
                                + "state=on\nattrs={}"))));
        check("Online nicht erkennbar", HaLogic.printerOnline(
                Arrays.asList("sensor.kobra_s1_nozzle_temp Temp\n"
                        + "state=210\nattrs={}")) == null);

        // Statuswechsel
        check("druckt->fertig", "fertig".equals(
                HaLogic.transitionEvent("printing", "finished")));
        check("druckt->bereit ist fertig", "fertig".equals(
                HaLogic.transitionEvent("printing", "idle")));
        check("druckt->pausiert", "pausiert".equals(
                HaLogic.transitionEvent("printing", "paused")));
        check("pausiert->fehler", "fehler".equals(
                HaLogic.transitionEvent("paused", "failed")));
        check("kein Fehlalarm", HaLogic.transitionEvent(
                "idle", "finished") == null);
        check("Zustandsklassen", "printing".equals(
                HaLogic.stateClass("Printing"))
                && "paused".equals(HaLogic.stateClass("paused"))
                && "unknown".equals(HaLogic.stateClass("unavailable")));

        // Token-Verschluesselung (AES-GCM, Testschluessel)
        KeyGenerator gen = KeyGenerator.getInstance("AES");
        gen.init(256);
        SecretKey key = gen.generateKey();
        byte[] blob = HaStore.encryptWith(key, secret);
        check("Chiffretext enthaelt kein Klartext-Token",
                !new String(blob, "ISO-8859-1").contains(secret));
        check("Entschluesselung ok",
                secret.equals(HaStore.decryptWith(key, blob)));
        byte[] blob2 = HaStore.encryptWith(key, secret);
        check("zufaelliger IV", !java.util.Arrays.equals(blob, blob2));
        boolean tamperFailed = false;
        try {
            byte[] bad = blob.clone();
            bad[bad.length - 1] ^= 1;
            HaStore.decryptWith(key, bad);
        } catch (Exception e) {
            tamperFailed = true;
        }
        check("Manipulation wird erkannt (GCM)", tamperFailed);

        // Kamera-Fallbacks: entity_picture + JPEG aus Live-Stream
        check("entity_picture gueltig", HaLogic.isValidEntityPicture(
                "/api/camera_proxy/camera.s1?token=abc",
                "camera.s1"));
        check("entity_picture fremde Entitaet raus",
                !HaLogic.isValidEntityPicture(
                        "/api/camera_proxy/camera.kueche?token=abc",
                        "camera.s1"));
        check("entity_picture Host raus",
                !HaLogic.isValidEntityPicture(
                        "https://example.de/api/camera_proxy/camera.s1",
                        "camera.s1"));
        byte[] stream = new byte[] {0x2d, 0x2d, 0x62, 0x0d, 0x0a,
                (byte) 0xff, (byte) 0xd8, 0x01, 0x02,
                (byte) 0xff, (byte) 0xd9, 0x2d, 0x2d};
        byte[] jpeg = HaLogic.extractJpeg(stream);
        check("JPEG aus MJPEG-Stream", jpeg != null
                && jpeg.length == 6
                && (jpeg[0] & 0xff) == 0xff
                && (jpeg[5] & 0xff) == 0xd9);
        check("Kein JPEG im Stream", HaLogic.extractJpeg(
                new byte[] {1, 2, 3}) == null);
        check("Kamera 500 Text deutsch",
                HaLogic.cameraServerErrorText(500)
                        .contains("internen Fehler (500)")
                && HaLogic.cameraServerErrorText(500)
                        .contains("Erneut laden")
                && "camera_500".equals(
                        HaLogic.errorKindFor(500, "camera")));

        System.out.println("HA-Logik-Test: alle Prüfungen ok");
    }

    private static void check(String name, boolean ok) {
        System.out.println((ok ? "OK  " : "FEHLER ") + name);
        if (!ok) System.exit(1);
    }
}
