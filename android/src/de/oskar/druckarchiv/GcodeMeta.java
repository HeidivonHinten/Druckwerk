package de.oskar.druckarchiv;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

/**
 * Anycubic-Metadaten im G-Code (Claude-Fund, 2.10.16).
 *
 * Die Orca-Engine schreibt Filamentverbrauch nur als einzelne
 * Zahl ans Dateiende und filament_type/printer_model nur in den
 * CONFIG_BLOCK. Die Anycubic-Integration in Home Assistant
 * (Nino6689/hass-anycubic bzw. anycubic-cloud-api) verlangt beim
 * Start ohne Cloud-Speichern dagegen Listen plus paint_info und
 * scheitert sonst mit "Failed to fetch project gcode data" /
 * AMS-paint-info-Fehler. Deshalb werden nach jedem Slice ans
 * Dateiende (NACH den Orca-Zeilen, die spaetere Zeile gewinnt)
 * exakt geschrieben:
 *
 *   ; filament used [g] = [12.34]
 *   ; filament used [mm] = [4100.5]
 *   ; filament used [cm3] = [9.86]
 *   ; paint_info = [{"paint_index":0,"material_type":"PETG"}]
 *
 * Auch bei einem Filament als Liste; bei mehreren Filamenten je
 * ein Listenwert und ein paint_info-Eintrag. Zusaetzlich kommen
 * dieselben Angaben (Drucker, Filamenttyp, Schicht, Zeit,
 * Verbrauch, paint_info) in den HEADER_BLOCK am Dateianfang,
 * weil Cloud/Firmware den Kopf der Datei auswerten. Ein
 * Thumbnail kann die Engine ohne GUI nicht rendern; ein
 * vorhandener THUMBNAIL_BLOCK bleibt unveraendert erhalten.
 *
 * Reine Logik ohne Android, JVM-testbar (TestGcodeMeta).
 */
public final class GcodeMeta {
    private GcodeMeta() { }

    public static final class Meta {
        public final List<String> grams = new ArrayList<String>();
        public final List<String> mm = new ArrayList<String>();
        public final List<String> cm3 = new ArrayList<String>();
        public final List<String> types = new ArrayList<String>();
        public String printerModel = "";
        public String printerSettingsId = "";
        public String printSettingsId = "";
        public String filamentSettingsId = "";
        public String layerHeight = "";
        public String estimatedTime = "";
        public String totalLayers = "";
    }

    /** Werte aus Orca-Footer/CONFIG_BLOCK lesen (letzte Zeile gewinnt). */
    public static Meta parse(List<String> lines, String material,
                             String printerModel) {
        Meta m = new Meta();
        m.printerModel = printerModel == null ? "" : printerModel;
        for (String line : lines) {
            if (line.startsWith("; filament used [g]")) {
                setList(m.grams, valueAfterEquals(line));
            } else if (line.startsWith("; filament used [mm]")) {
                setList(m.mm, valueAfterEquals(line));
            } else if (line.startsWith("; filament used [cm3]")) {
                setList(m.cm3, valueAfterEquals(line));
            } else if (line.startsWith("; filament_type =")) {
                setList(m.types, valueAfterEquals(line));
            } else if (line.startsWith("; printer_model =")) {
                m.printerModel = valueAfterEquals(line);
            } else if (line.startsWith("; printer_settings_id =")) {
                m.printerSettingsId = valueAfterEquals(line);
            } else if (line.startsWith("; print_settings_id =")) {
                m.printSettingsId = valueAfterEquals(line);
            } else if (line.startsWith("; filament_settings_id =")) {
                m.filamentSettingsId = valueAfterEquals(line);
            } else if (line.startsWith("; layer_height =")) {
                m.layerHeight = valueAfterEquals(line);
            } else if (line.startsWith(
                    "; estimated printing time (normal mode) =")) {
                m.estimatedTime = valueAfterEquals(line);
            } else if (line.startsWith("; total layer number:")) {
                m.totalLayers = line.substring(21).trim();
            } else if (line.startsWith("; total layers count =")) {
                m.totalLayers = valueAfterEquals(line);
            }
        }
        int count = Math.max(1, Math.max(m.grams.size(),
                Math.max(m.mm.size(), Math.max(m.cm3.size(),
                        m.types.size()))));
        padNumbers(m.grams, count);
        padNumbers(m.mm, count);
        padNumbers(m.cm3, count);
        while (m.types.size() < count) {
            m.types.add(m.types.isEmpty()
                    ? safeMaterial(material) : m.types.get(0));
        }
        for (int i = 0; i < m.types.size(); i++) {
            m.types.set(i, safeMaterial(m.types.get(i)));
        }
        return m;
    }

    /** Die vier Pflichtzeilen ans Dateiende, exakt im Listenformat. */
    public static List<String> footerLines(Meta m) {
        List<String> out = new ArrayList<String>();
        out.add("; filament used [g] = [" + join(m.grams) + "]");
        out.add("; filament used [mm] = [" + join(m.mm) + "]");
        out.add("; filament used [cm3] = [" + join(m.cm3) + "]");
        out.add("; paint_info = [" + paintInfo(m) + "]");
        return out;
    }

    /** Kopf-Angaben fuer Cloud/Firmware (nur Kommentare). */
    public static List<String> headerLines(Meta m, String aceSlot) {
        List<String> out = new ArrayList<String>();
        out.add("; druckwerk_metadata = 1");
        if (!m.printerModel.isEmpty()) {
            out.add("; printer_model = " + m.printerModel);
        }
        if (!m.printerSettingsId.isEmpty()) {
            out.add("; printer_settings_id = " + m.printerSettingsId);
        }
        if (!m.printSettingsId.isEmpty()) {
            out.add("; print_settings_id = " + m.printSettingsId);
        }
        out.add("; filament_type = " + joinTypes(m.types));
        if (!m.filamentSettingsId.isEmpty()) {
            out.add("; filament_settings_id = " + m.filamentSettingsId);
        }
        if (!m.layerHeight.isEmpty()) {
            out.add("; layer_height = " + m.layerHeight);
        }
        if (!m.totalLayers.isEmpty()) {
            out.add("; total layers count = " + m.totalLayers);
        }
        if (!m.estimatedTime.isEmpty()) {
            out.add("; estimated printing time (normal mode) = "
                    + m.estimatedTime);
        }
        out.addAll(footerLines(m));
        String slot = aceSlot == null ? "" : aceSlot.trim();
        if (slot.matches("[1-4]")) {
            out.add("; druckwerk_ace_slot = " + slot);
        }
        return out;
    }

    /**
     * Datei anreichern. Idempotent: steht paint_info schon am
     * Ende, bleibt die Datei unveraendert. Liefert true, wenn
     * geschrieben wurde.
     */
    public static boolean apply(File gcode, String material,
                                String printerModel, String aceSlot)
            throws Exception {
        List<String> lines = Files.readAllLines(gcode.toPath(),
                StandardCharsets.UTF_8);
        for (int i = lines.size() - 1; i >= 0
                && i >= lines.size() - 8; i--) {
            if (lines.get(i).startsWith("; paint_info")) return false;
        }
        Meta meta = parse(lines, material, printerModel);
        List<String> header = headerLines(meta, aceSlot);
        int insertAt = -1;
        for (int i = 0; i < Math.min(lines.size(), 200); i++) {
            if (lines.get(i).startsWith("; HEADER_BLOCK_END")) {
                insertAt = i;
                break;
            }
        }
        List<String> out = new ArrayList<String>(lines.size() + 24);
        if (insertAt >= 0) {
            out.addAll(lines.subList(0, insertAt));
            out.addAll(header);
            out.addAll(lines.subList(insertAt, lines.size()));
        } else {
            out.add("; HEADER_BLOCK_START");
            out.addAll(header);
            out.add("; HEADER_BLOCK_END");
            out.addAll(lines);
        }
        out.addAll(footerLines(meta));
        StringBuilder sb = new StringBuilder();
        for (String line : out) sb.append(line).append('\n');
        Files.write(gcode.toPath(),
                sb.toString().getBytes(StandardCharsets.UTF_8));
        return true;
    }

    private static String paintInfo(Meta m) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < m.types.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append("{\"paint_index\":").append(i)
                    .append(",\"material_type\":\"")
                    .append(m.types.get(i)).append("\"}");
        }
        return sb.toString();
    }

    private static String join(List<String> values) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(values.get(i));
        }
        return sb.toString();
    }

    private static String joinTypes(List<String> values) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) sb.append(';');
            sb.append(values.get(i));
        }
        return sb.toString();
    }

    private static String valueAfterEquals(String line) {
        int eq = line.indexOf('=');
        return eq < 0 ? "" : line.substring(eq + 1).trim();
    }

    private static void setList(List<String> target, String raw) {
        String v = raw.trim();
        if (v.startsWith("[")) v = v.substring(1);
        if (v.endsWith("]")) v = v.substring(0, v.length() - 1);
        List<String> parts = new ArrayList<String>();
        for (String part : v.split("[,;]")) {
            String t = part.trim().replace("\"", "");
            if (!t.isEmpty()) parts.add(t);
        }
        if (!parts.isEmpty()) {
            target.clear();
            target.addAll(parts);
        }
    }

    private static void padNumbers(List<String> values, int count) {
        for (int i = 0; i < values.size(); i++) {
            values.set(i, number(values.get(i)));
        }
        while (values.size() < count) values.add("0");
    }

    private static String number(String raw) {
        try {
            double d = Double.parseDouble(raw.trim());
            if (d == Math.floor(d) && Math.abs(d) < 1e15) {
                return Long.toString((long) d);
            }
            return Double.toString(d);
        } catch (NumberFormatException e) {
            return "0";
        }
    }

    private static String safeMaterial(String raw) {
        String v = raw == null ? "" : raw.trim().toUpperCase();
        return v.matches("[A-Z0-9+_-]{1,20}") ? v : "PETG";
    }
}
