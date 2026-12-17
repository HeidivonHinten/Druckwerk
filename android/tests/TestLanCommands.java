import de.oskar.druckarchiv.LanCommands;

/**
 * Mock-Tests für LAN-Upload/Steuerung (Etappe 4): sicherer Dateiname,
 * Bereit-Prüfung, Start-Payload (S1-validierte Form), Fehlertexte.
 * Keine echten Drucker, keine echten Zugangsdaten.
 */
public class TestLanCommands {
    public static void main(String[] args) {
        // Dateiname sicher machen
        check("Name: Pfad weg",
                "box.gcode".equals(
                        LanCommands.sanitizeFileName("/tmp/box.gcode")));
        check("Name: Sonderzeichen ersetzt",
                "t_rme__1_.gcode".equals(
                        LanCommands.sanitizeFileName("türme (1).gcode")));
        check("Name: leer -> druck.gcode",
                "druck.gcode".equals(LanCommands.sanitizeFileName("")));
        check("Name: Punkte am Anfang weg",
                "hidden.gcode".equals(
                        LanCommands.sanitizeFileName("..hidden")));
        String longName = LanCommands.sanitizeFileName(
                "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
                        + "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.gcode");
        check("Name: Länge begrenzt", longName.length() <= 66
                && longName.endsWith(".gcode"));

        // Bereit / beschäftigt
        check("Bereit: idle", LanCommands.isReadyState("idle"));
        check("Bereit: finished", LanCommands.isReadyState("finished"));
        check("Bereit: stopped", LanCommands.isReadyState("stopped"));
        check("Belegt: printing", LanCommands.isBusyState("printing"));
        check("Belegt: paused", LanCommands.isBusyState("paused"));
        check("Belegt: preheating", LanCommands.isBusyState("preheating"));
        check("Nicht belegt: offline", !LanCommands.isBusyState("offline"));
        check("Busy-Text deutsch + nichts gesendet",
                LanCommands.busyMessage("Druckt", "box.gcode")
                        .contains("nichts gesendet"));

        // ACE-Index
        check("ACE Slot 1 -> 0", LanCommands.amsIndex("1") == 0);
        check("ACE Slot 4 -> 3", LanCommands.amsIndex("4") == 3);
        check("ACE extern -> -1", LanCommands.amsIndex("extern") == -1);
        check("ACE Unsinn -> -1", LanCommands.amsIndex("9") == -1);

        // Start-Payload mit ACE
        String start = LanCommands.startDataJson(
                "box_s1_PETG_0.28mm.gcode", "2", "PETG", "#ff8000");
        check("Start: taskid -1", start.contains("\"taskid\":\"-1\""));
        check("Start: Dateiname + filepath Ordner",
                start.contains("\"filename\":\"box_s1_PETG_0.28mm.gcode\"")
                        && start.contains("\"filepath\":\"/\""));
        check("Start: filetype Druckerspeicher",
                start.contains("\"filetype\":1"));
        check("Start: ACE-Mapping Slot 2",
                start.contains("\"use_ams\":true")
                        && start.contains("\"ams_index\":1")
                        && start.contains("\"paint_index\":0")
                        && start.contains("\"material_type\":\"PETG\"")
                        && start.contains("[255,128,0]"));
        check("Start: task_settings Minimalform",
                start.contains("\"ai_detect\":0")
                        && start.contains("\"camera_timelapse\":0"));

        // Start-Payload externe Spule: kein Mapping
        String extern = LanCommands.startDataJson(
                "box.gcode", "extern", "PLA", null);
        check("Start extern: use_ams false, leeres Mapping",
                extern.contains("\"use_ams\":false")
                        && extern.contains("\"ams_box_mapping\":[]"));

        // Fehlercodes deutsch erklärt
        check("Fehler 10101 erklärt",
                LanCommands.startErrorMessage(10101).contains("10101"));
        check("Fehler 10115 ACE-Hinweis",
                LanCommands.startErrorMessage(10115).contains("ACE"));
        check("Fehler unbekannt",
                LanCommands.startErrorMessage(9999).contains("9999"));

        System.out.println("LAN-Kommandos-Test: alle Prüfungen ok");
    }

    private static void check(String name, boolean ok) {
        System.out.println((ok ? "OK  " : "FEHLER ") + name);
        if (!ok) System.exit(1);
    }
}
