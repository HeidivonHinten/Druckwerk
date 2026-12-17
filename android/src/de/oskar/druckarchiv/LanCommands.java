package de.oskar.druckarchiv;

/**
 * Reine Hilfslogik für LAN-Upload und Drucksteuerung (Etappe 4),
 * ohne Android-Abhängigkeiten, damit sie als JVM-Mock-Test läuft.
 * Protokoll-Fakten: siehe DRUCKER-VERBINDUNG.md. Keine Secrets.
 */
public final class LanCommands {
    private LanCommands() { }

    /** Maximale G-Code-Größe für den LAN-Upload (Schutz vor Versehen). */
    public static final long MAX_GCODE_BYTES = 200L * 1024 * 1024;

    /**
     * Dateiname für den Drucker sicher machen: nur ASCII-Buchstaben,
     * Ziffern, Punkt, Minus, Unterstrich; keine Pfade, keine
     * Sonderzeichen, Länge begrenzt, Endung .gcode bleibt erhalten.
     */
    public static String sanitizeFileName(String name) {
        String base = name == null ? "" : name;
        int slash = Math.max(base.lastIndexOf('/'),
                base.lastIndexOf('\\'));
        if (slash >= 0) base = base.substring(slash + 1);
        base = base.replaceAll("(?i)\\.gcode$", "");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < base.length(); i++) {
            char c = base.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
                    || (c >= '0' && c <= '9') || c == '-' || c == '_'
                    || c == '.') {
                sb.append(c);
            } else {
                sb.append('_');
            }
        }
        String clean = sb.toString().replaceAll("^\\.+", "")
                .replaceAll("\\.+$", "");
        if (clean.length() == 0) clean = "druck";
        if (clean.length() > 60) clean = clean.substring(0, 60);
        return clean + ".gcode";
    }

    /**
     * Darf ein neuer Druck gestartet / eine Datei hochgeladen werden?
     * Nur wenn der Drucker bereit ist. Läuft, pausiert oder bereitet
     * er etwas vor, ist er belegt.
     */
    public static boolean isReadyState(String state) {
        return "idle".equals(state) || "finished".equals(state)
                || "stopped".equals(state);
    }

    public static boolean isBusyState(String state) {
        return state != null && !isReadyState(state)
                && !"offline".equals(state);
    }

    /** Deutsche Erklärung, warum gerade nicht gestartet werden kann. */
    public static String busyMessage(String stateLabel, String fileName) {
        StringBuilder sb = new StringBuilder();
        sb.append("Der Drucker ist gerade beschäftigt");
        if (stateLabel != null && stateLabel.length() > 0) {
            sb.append(" (").append(stateLabel).append(")");
        }
        if (fileName != null && fileName.length() > 0) {
            sb.append(": ").append(fileName);
        }
        sb.append(". Es wurde nichts gesendet und nichts gestartet. "
                + "Warte, bis der Druck fertig ist, oder brich ihn "
                + "im Drucker-Tab ab.");
        return sb.toString();
    }

    /** ACE-Slot (1-4) -> ams_index (0-basiert) im Start-Kommando. */
    public static int amsIndex(String aceSlot) {
        try {
            int slot = Integer.parseInt(aceSlot);
            if (slot >= 1 && slot <= 4) return slot - 1;
        } catch (Exception ignored) { }
        return -1; // extern / unbekannt
    }

    /** "#rrggbb" -> [r,g,b], sonst Schwarz. */
    public static int[] parseColor(String hex) {
        int[] rgb = new int[]{0, 0, 0};
        if (hex != null && hex.matches("#[0-9a-fA-F]{6}")) {
            rgb[0] = Integer.parseInt(hex.substring(1, 3), 16);
            rgb[1] = Integer.parseInt(hex.substring(3, 5), 16);
            rgb[2] = Integer.parseInt(hex.substring(5, 7), 16);
        }
        return rgb;
    }

    public static String escapeJson(String value) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '"' || c == '\\') sb.append('\\').append(c);
            else if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
            else sb.append(c);
        }
        return sb.toString();
    }

    /**
     * data-Objekt für den Druckstart, S1-validierte Minimalform
     * (Nino6689/anycubic-lan, MIT, Protokoll-Fakten): Datei liegt
     * schon im Druckerspeicher (filetype 1), ams_settings ist Pflicht,
     * sonst lehnt der S1 mit Code 10115 ab. Externe Spule:
     * use_ams false und leeres Mapping.
     */
    public static String startDataJson(String fileName, String aceSlot,
                                       String material, String colorHex) {
        int index = amsIndex(aceSlot);
        StringBuilder sb = new StringBuilder();
        sb.append("{\"taskid\":\"-1\"");
        sb.append(",\"filename\":\"").append(escapeJson(fileName))
                .append("\"");
        sb.append(",\"filepath\":\"/\"");
        sb.append(",\"filetype\":1");
        sb.append(",\"file_key\":\"\"");
        sb.append(",\"file_name\":\"\"");
        sb.append(",\"project_type\":1");
        sb.append(",\"task_settings\":{\"ai_detect\":0,"
                + "\"camera_timelapse\":0}");
        if (index >= 0) {
            int[] rgb = parseColor(colorHex);
            String color = "[" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "]";
            sb.append(",\"ams_settings\":{\"use_ams\":true,"
                    + "\"ams_box_mapping\":[{\"paint_index\":0,"
                    + "\"ams_index\":").append(index)
                    .append(",\"paint_color\":").append(color)
                    .append(",\"ams_color\":").append(color)
                    .append(",\"material_type\":\"")
                    .append(escapeJson(material == null ? "" : material))
                    .append("\"}]}");
        } else {
            sb.append(",\"ams_settings\":{\"use_ams\":false,"
                    + "\"ams_box_mapping\":[]}");
        }
        sb.append("}");
        return sb.toString();
    }

    /** Deutsche Erklärung zu bekannten Start-Fehlercodes des Druckers. */
    public static String startErrorMessage(int code) {
        switch (code) {
            case 10101:
                return "Der Drucker hat noch einen aktiven oder alten "
                        + "Job (Code 10101). Es wurde nichts gestartet. "
                        + "Prüfe am Drucker, ob ein Druck läuft oder "
                        + "abgebrochen wurde, und versuche es dann "
                        + "einmal erneut.";
            case 10110:
                return "Der Drucker hat das Start-Kommando abgelehnt "
                        + "(Code 10110, ungültige Daten). Nichts "
                        + "gestartet. Bitte Datei erneut hochladen und "
                        + "noch einmal versuchen.";
            case 10111:
                return "Der Drucker findet die Datei nicht oder der "
                        + "Job ist sofort abgebrochen (Code 10111). "
                        + "Datei erneut hochladen und noch einmal "
                        + "versuchen.";
            case 10115:
                return "Der Drucker kann die Datei nicht lesen "
                        + "(Code 10115). Prüfe, ob ACE-Slot und "
                        + "Filamenttyp stimmen, und lade die Datei "
                        + "gegebenenfalls erneut hoch.";
            case 11503:
                return "Der Drucker meldet keinen Filament-Hub "
                        + "(Code 11503). Ist das ACE angeschlossen und "
                        + "eingeschaltet? Sonst als externe Spule "
                        + "slicen.";
            default:
                return "Der Drucker hat den Start abgelehnt (Code "
                        + code + "). Es wurde nichts gestartet.";
        }
    }
}
