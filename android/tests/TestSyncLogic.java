import de.oskar.druckarchiv.ServerLogic;
import de.oskar.druckarchiv.SyncLogic;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/** Sync-Logik ohne Android: Adresse, ID, Hash, Secret-Keys. */
public class TestSyncLogic {
    private static void check(String name, boolean cond) {
        System.out.println((cond ? "OK  " : "FEHLER ") + name);
        if (!cond) System.exit(1);
    }

    public static void main(String[] args) throws Exception {
        check("Adresse privat ok",
                "http://192.168.1.10:8765".equals(
                        SyncLogic.normalizeSyncBase(
                                "192.168.1.10:8765")));
        check("Adresse Hotspot 10.x ok",
                SyncLogic.normalizeSyncBase(
                        "http://10.11.128.105:8765/") != null);
        check("Adresse .local ok",
                SyncLogic.normalizeSyncBase(
                        "tablet.local") != null);
        check("Adresse öffentlich abgelehnt",
                SyncLogic.normalizeSyncBase(
                        "http://8.8.8.8:8765") == null);
        check("Adresse Domain abgelehnt",
                SyncLogic.normalizeSyncBase(
                        "https://example.de") == null);
        check("Adresse Userinfo abgelehnt",
                SyncLogic.normalizeSyncBase(
                        "http://user@192.168.1.2:8765") == null);
        check("Adresse Pfad abgelehnt",
                SyncLogic.normalizeSyncBase(
                        "192.168.1.2:8765/api") == null);
        check("ID stabil/klein",
                "file:werkstatt/box.stl".equals(SyncLogic.entryId(
                        "file", "Werkstatt", "Box.STL")));
        check("ID Importiert = Hauptordner",
                "file:box.stl".equals(SyncLogic.entryId(
                        "file", "Importiert", "Box.STL")));
        check("ID G-Code Standard-Ordner weg",
                "gcode:teil.gcode".equals(SyncLogic.entryId(
                        "gcode", "Gesliceter G-Code", "Teil.gcode")));
        check("ID Settings kanonisch",
                "settings:druckwerk".equals(SyncLogic.entryId(
                        "settings", "", "Einstellungen")));
        check("rel kanonisch",
                "box.stl".equals(SyncLogic.canonicalRel(
                        "file", "Importiert", "box.stl"))
                        && "Werkstatt/box.stl".equals(
                                SyncLogic.canonicalRel(
                                        "file", "Werkstatt",
                                        "box.stl")));
        check("Kanonisch String wie JS",
                "\"ü\\\"x\\n\"".equals(
                        SyncLogic.canonical("ü\"x\n")));
        check("Kanonisch ganze Zahl ohne .0",
                "1".equals(SyncLogic.canonical(
                        Double.valueOf(1.0)))
                        && "2.5".equals(SyncLogic.canonical(
                                Double.valueOf(2.5))));
        check("Secret-Keys erkannt",
                SyncLogic.isSecretKey("ha_token")
                        && SyncLogic.isSecretKey("pin")
                        && SyncLogic.isSecretKey("apiKey")
                        && !SyncLogic.isSecretKey("theme"));
        check("SHA-256 leer bekannt",
                "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
                        .equals(SyncLogic.sha256Hex(new byte[0])));
        File tmp = File.createTempFile("sync-test", ".stl");
        try {
            Files.write(tmp.toPath(),
                    "solid test".getBytes(StandardCharsets.UTF_8));
            check("SHA-256 Datei = Bytes",
                    SyncLogic.sha256File(tmp).equals(
                            SyncLogic.sha256Hex(Files.readAllBytes(
                                    tmp.toPath()))));
        } finally {
            tmp.delete();
        }
        check("Server-Port Standard",
                SyncLogic.normalizeSyncBase("192.168.1.2")
                        .endsWith(":" + ServerLogic.PORT));
        System.out.println("SyncLogic-Test ok");
    }
}
