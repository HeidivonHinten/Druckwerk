'use strict';
/* Slicer-Einstellungen wie in Anycubic Slicer Next / OrcaSlicer.
   Schema + Logik (Presets stehen in slicer-presets.js, generiert aus
   den Anycubic-Profilen der Engine). Werte sind Strings wie in den
   Orca-Preset-JSONs; Prozent-Felder werden ohne % angezeigt und
   mit % an die Engine geschickt. Leerer Wert = Profilwert gilt. */

var SLICER_GROUPS = [
  ['quick', 'Schnell'],
  ['quality', 'Qualität'],
  ['walls', 'Wände & Oberflächen'],
  ['infill', 'Füllung (Infill)'],
  ['support', 'Stützen'],
  ['adhesion', 'Haftung (Brim / Skirt / Raft)'],
  ['speed', 'Geschwindigkeiten & Beschleunigung'],
  ['filament', 'Kühlung & Filament'],
  ['other', 'Sonstiges']
];

/* ---------- Enum-Werte: gegen die echte Engine belegt ----------
   Jeder Wert unten wurde am 2026-12-15 einzeln mit der Host-Orca-
   Engine (tools/orca-host, gleiche libslic3r-Generation 2.5 wie
   die eingebettete arm64-Engine, ORCA-ENGINE.md) gesliced:
   Gültig = Wert steht unverändert im Config-Block des G-Codes,
   ungültig = Engine fällt still aufs Preset zurück oder bricht
   mit „invalid value“ ab (so geprüft, u. a. mit einem Bogus-Wert).
   Labels/Klassen zusätzlich in den Strings von
   jniLibs/arm64-v8a/liborca_jni.so gefunden (z. B. „Cross Zag“,
   „Lateral Lattice“, FillTpmsD/FillTpmsFK, „Aligned back“,
   „Brim ears“, „Supertack Plate“).
   Ergebnisse, die von der alten UI abweichen:
   - Oberfläche oben/unten + Voll-Infill innen kennen genau
     8 Muster (SURFACE_PATTERNS). „zig-zag“ ist dort nur ein
     alter Alias, den die Engine auf „rectilinear“ abbildet;
     er bleibt als ehrlich beschrifteter Eintrag wählbar, weil
     Anycubic-Presets ihn speichern (internal_solid_infill_pattern).
   - Sparse-Infill kennt 25 Muster (SPARSE_PATTERNS) inkl.
     quartercubic, lateral-honeycomb, lateral-lattice, crosszag,
     lockedzag, tpmsd, tpmsfk. monotonic/monotonicline sind dort
     UNGÜLTIG (Engine bricht ab) und fliegen raus; octet/cross/
     cross3d kennt die Engine nicht und werden nicht
     angeboten.
   - Ironing-Muster nimmt die Engine alle 27 Muster an
     (Oberfläche + Sparse), nicht nur Zig-Zag/Concentric.
   - Stütz-Schnittstelle: auto/rectilinear/concentric/grid/
     rectilinear_interlaced. Das alte „rectilinear-grid“ war
     ungültig (stiller Rückfall auf auto) -> Alias-Mapping unten.
   - Ironing-Typ „all“ war ungültig (stiller Rückfall auf
     „no ironing“), echt heißt er „solid“ -> Alias-Mapping unten.
   - Neu belegt: seam_position „aligned_back“, brim_type
     „brim_ears“, curr_bed_type „Supertack Plate“ und
     „Textured Cool Plate“ (deren Temperaturen stehen in keinem
     App-Feld, sie kommen aus dem Filamentprofil der Engine).
   Gespeicherte Werte bleiben kompatibel: Engine-Keys unverändert,
   Altwerte werden über LEGACY_VALUE_ALIASES übersetzt. */
var SURFACE_PATTERNS = [
  ['monotonic', 'Monoton (Monotonic)'],
  ['monotonicline', 'Monotone Linie (Monotonic Line)'],
  ['rectilinear', 'Geradlinig (Rectilinear)'],
  ['alignedrectilinear', 'Ausgerichtet geradlinig (Aligned Rectilinear)'],
  ['concentric', 'Konzentrisch (Concentric)'],
  ['hilbertcurve', 'Hilbert-Kurve (Hilbert Curve)'],
  ['archimedeanchords', 'Archimedische Spirale (Archimedean Chords)'],
  ['octagramspiral', 'Oktagramm-Spirale (Octagram Spiral)'],
  ['zig-zag', 'Zickzack (alter Wert = geradlinig)']
];
var SPARSE_PATTERNS = [
  ['grid', 'Gitter (Grid)'],
  ['line', 'Linien (Line)'],
  ['triangles', 'Dreiecke (Triangles)'],
  ['tri-hexagon', 'Tri-Hexagon'],
  ['cubic', 'Kubisch (Cubic)'],
  ['adaptivecubic', 'Adaptiv kubisch (Adaptive Cubic)'],
  ['quartercubic', 'Viertel-kubisch (Quarter Cubic)'],
  ['concentric', 'Konzentrisch (Concentric)'],
  ['gyroid', 'Gyroid'],
  ['honeycomb', 'Waben (Honeycomb)'],
  ['3dhoneycomb', '3D-Waben (3D Honeycomb)'],
  ['lateral-honeycomb', 'Seitliche Waben (Lateral Honeycomb)'],
  ['lateral-lattice', 'Seitliches Gitter (Lateral Lattice)'],
  ['supportcubic', 'Stütz-kubisch (Support Cubic)'],
  ['lightning', 'Blitz (Lightning)'],
  ['rectilinear', 'Geradlinig (Rectilinear)'],
  ['alignedrectilinear', 'Ausgerichtet geradlinig (Aligned Rectilinear)'],
  ['crosszag', 'Kreuz-Zickzack (Cross Zag)'],
  ['lockedzag', 'Gesperrtes Zickzack (Locked Zag)'],
  ['crosshatch', 'Kreuzschraffur (Crosshatch)'],
  ['hilbertcurve', 'Hilbert-Kurve (Hilbert Curve)'],
  ['archimedeanchords', 'Archimedische Spirale (Archimedean Chords)'],
  ['octagramspiral', 'Oktagramm-Spirale (Octagram Spiral)'],
  ['tpmsd', 'TPMS-D'],
  ['tpmsfk', 'TPMS-FK'],
  ['zig-zag', 'Zickzack (alter Wert = geradlinig)']
];
/* Ironing: Engine nimmt alle Muster an; Zig-Zag/Concentric zuerst
   (das sind die zwei aus der Orca-Oberfläche), Rest danach. */
var IRONING_PATTERNS = [
  ['zig-zag', 'Zickzack (Zig-Zag)'],
  ['concentric', 'Konzentrisch (Concentric)']
].concat(SPARSE_PATTERNS.filter(function (o) {
  return o[0] !== 'zig-zag' && o[0] !== 'concentric';
})).concat([
  ['monotonic', 'Monoton (Monotonic)'],
  ['monotonicline', 'Monotone Linie (Monotonic Line)']
]);

/* Feld: [key, Label, Gruppe, Typ, Einheit, Optionen/MinMax]
   Typ: num | pct | accel (Zahl oder %) | check | select
   Ziel: Prozess, außer FILAMENT_KEYS. */
var SLICER_FIELDS = [
  /* --- Schnell --- */
  ['layer_height', 'Schichthöhe', 'quick', 'num', 'mm', [0.04, 0.6, 0.01]],
  ['wall_loops', 'Wände', 'quick', 'num', '', [1, 1000, 1]],
  ['sparse_infill_density', 'Dichte lockere Füllung', 'quick', 'pct', '%', [0, 100, 1]],
  ['sparse_infill_pattern', 'Muster lockere Füllung', 'quick', 'select', '',
    SPARSE_PATTERNS],
  ['enable_support', 'Stützen erzeugen', 'quick', 'check', '', null],
  ['support_type', 'Stützen-Typ', 'quick', 'select', '', [
    ['tree(auto)', 'Baum (auto)'], ['tree(manual)', 'Baum (manuell)'],
    ['normal(auto)', 'Normal (auto)'], ['normal(manual)', 'Normal (manuell)']]],
  ['brim_type', 'Randstreifen (Brim)', 'quick', 'select', '', [
    ['no_brim', 'Kein Randstreifen (Brim)'], ['auto_brim', 'Randstreifen automatisch (Auto-Brim)'],
    ['outer_only', 'Nur außen'], ['inner_only', 'Nur innen'],
    ['outer_and_inner', 'Außen + innen'],
    ['brim_ears', 'Randstreifen-Ohren (nur an Ecken)']]],
  ['nozzle_temperature', 'Düse', 'quick', 'num', '°C', [140, 330, 1]],
  ['hot_plate_temp', 'Bett', 'quick', 'num', '°C', [0, 130, 1]],

  /* --- Qualität --- */
  ['initial_layer_print_height', 'Erste Schicht: Höhe', 'quality', 'num', 'mm', [0.04, 0.6, 0.01]],
  ['initial_layer_line_width', 'Erste Schicht: Linienbreite', 'quality', 'num', 'mm', [0.1, 1.2, 0.01]],
  ['line_width', 'Linienbreite (Standard)', 'quality', 'num', 'mm', [0.1, 1.2, 0.01]],
  ['outer_wall_line_width', 'Linienbreite Außenwand', 'quality', 'num', 'mm', [0.1, 1.2, 0.01]],
  ['inner_wall_line_width', 'Linienbreite Innenwand', 'quality', 'num', 'mm', [0.1, 1.2, 0.01]],
  ['sparse_infill_line_width', 'Linienbreite lockere Füllung', 'quality', 'num', 'mm', [0.1, 1.2, 0.01]],
  ['top_surface_line_width', 'Linienbreite Oberfläche', 'quality', 'num', 'mm', [0.1, 1.2, 0.01]],
  ['support_line_width', 'Linienbreite Stützen', 'quality', 'num', 'mm', [0.1, 1.2, 0.01]],
  ['wall_generator', 'Wandgenerator', 'quality', 'select', '', [
    ['classic', 'Klassisch (Classic)'], ['arachne', 'Arachne']]],
  ['wall_sequence', 'Wandreihenfolge', 'quality', 'select', '', [
    ['inner wall/outer wall', 'Innen → Außen'],
    ['outer wall/inner wall', 'Außen → Innen'],
    ['inner-outer-inner wall', 'Innen → Außen → Innen']]],
  ['seam_position', 'Nahtposition', 'quality', 'select', '', [
    ['nearest', 'Nächste (Nearest)'], ['aligned', 'Ausgerichtet (Aligned)'],
    ['aligned_back', 'Ausgerichtet hinten (Aligned Back)'],
    ['back', 'Hinten (Back)'], ['random', 'Zufällig (Random)']]],
  ['precise_outer_wall', 'Präzise Wand', 'quality', 'check', '', null],
  ['gap_fill_target', 'Lücken füllen: Ziel', 'quality', 'select', '', [
    ['everywhere', 'Überall'], ['topbottom', 'Nur oben/unten'],
    ['nowhere', 'Nirgends']]],
  ['detect_thin_wall', 'Dünne Wände erkennen', 'quality', 'check', '', null],
  ['resolution', 'Auflösung', 'quality', 'num', 'mm', [0, 1, 0.001]],

  /* --- Wände & Oberflächen --- */
  ['top_shell_layers', 'Obere Schichten', 'walls', 'num', '', [0, 20, 1]],
  ['bottom_shell_layers', 'Untere Schichten', 'walls', 'num', '', [0, 20, 1]],
  ['top_shell_thickness', 'Obere Schalendicke (0 = Schichten)', 'walls', 'num', 'mm', [0, 5, 0.05]],
  ['bottom_shell_thickness', 'Untere Schalendicke (0 = Schichten)', 'walls', 'num', 'mm', [0, 5, 0.05]],
  ['top_surface_pattern', 'Muster obere Oberfläche', 'walls', 'select', '', SURFACE_PATTERNS],
  ['bottom_surface_pattern', 'Muster untere Oberfläche', 'walls', 'select', '', SURFACE_PATTERNS],
  ['only_one_wall_top', 'Nur eine Wand oben', 'walls', 'check', '', null],
  ['only_one_wall_first_layer', 'Nur eine Wand in erster Schicht', 'walls', 'check', '', null],
  ['ironing_type', 'Bügeln: Art (Ironing)', 'walls', 'select', '', [
    ['no ironing', 'Aus'], ['top', 'Obere Oberflächen'],
    ['topmost', 'Nur oberste Schicht'],
    ['solid', 'Alle Oberflächen']]],
  ['ironing_flow', 'Bügeln: Fördermenge (Ironing)', 'walls', 'pct', '%', [0, 60, 1]],
  ['ironing_spacing', 'Bügeln: Abstand (Ironing)', 'walls', 'num', 'mm', [0.01, 1, 0.01]],
  ['ironing_speed', 'Bügeln: Geschwindigkeit (Ironing)', 'walls', 'num', 'mm/s', [5, 200, 1]],
  ['ironing_pattern', 'Bügeln: Muster (Ironing)', 'walls', 'select', '',
    IRONING_PATTERNS],

  /* --- Infill --- */
  ['infill_wall_overlap', 'Überlappung Wand/Füllung', 'infill', 'pct', '%', [0, 100, 1]],
  ['top_bottom_infill_wall_overlap', 'Überlappung Oberfläche/Wand', 'infill', 'pct', '%', [0, 100, 1]],
  ['infill_direction', 'Richtung der Füllung', 'infill', 'num', '°', [0, 180, 5]],
  ['infill_combination', 'Füllschichten kombinieren', 'infill', 'check', '', null],
  ['minimum_sparse_infill_area', 'Mindestfläche für lockere Füllung', 'infill', 'num', 'mm²', [0, 500, 1]],
  ['internal_solid_infill_pattern', 'Muster innere Vollfüllung', 'infill',
    'select', '', SURFACE_PATTERNS],

  /* --- Stützen --- */
  ['support_style', 'Stützen-Stil', 'support', 'select', '', [
    ['default', 'Standard (Gitter/organisch)'], ['grid', 'Gitter (Grid)'],
    ['snug', 'Eng anliegend (Snug)'], ['organic', 'Organisch (Organic)'],
    ['tree_strong', 'Baum stark'], ['tree_slim', 'Baum schlank'],
    ['tree_hybrid', 'Baum gemischt (Hybrid)']]],
  ['support_threshold_angle', 'Überhang-Schwelle (0 = auto)', 'support', 'num', '°', [0, 90, 1]],
  ['support_on_build_plate_only', 'Stützen nur auf dem Bett', 'support', 'check', '', null],
  ['support_top_z_distance', 'Z-Abstand oben', 'support', 'num', 'mm', [0, 1, 0.01]],
  ['support_bottom_z_distance', 'Z-Abstand unten', 'support', 'num', 'mm', [0, 1, 0.01]],
  ['support_object_xy_distance', 'XY-Abstand zum Objekt', 'support', 'num', 'mm', [0, 3, 0.01]],
  ['support_interface_top_layers', 'Schnittstelle oben: Schichten', 'support', 'num', '', [0, 10, 1]],
  ['support_interface_bottom_layers', 'Schnittstelle unten: Schichten (-1 = auto)', 'support', 'num', '', [-1, 10, 1]],
  ['support_interface_pattern', 'Schnittstelle: Muster', 'support', 'select', '', [
    ['auto', 'Automatisch'], ['rectilinear', 'Geradlinig (Rectilinear)'],
    ['concentric', 'Konzentrisch (Concentric)'],
    ['grid', 'Gitter (Grid)'],
    ['rectilinear_interlaced',
     'Geradlinig verschränkt (Rectilinear Interlaced)']]],
  ['support_interface_spacing', 'Schnittstelle: Abstand', 'support', 'num', 'mm', [0, 3, 0.05]],
  ['tree_support_wall_count', 'Baumstützen: Wände', 'support', 'num', '', [0, 4, 1]],
  ['tree_support_branch_angle', 'Baumstützen: Astwinkel', 'support', 'num', '°', [5, 85, 1]],
  ['tree_support_branch_distance', 'Baumstützen: Astabstand', 'support', 'num', 'mm', [0.5, 30, 0.5]],

  /* --- Haftung --- */
  ['brim_width', 'Breite Randstreifen (Brim)', 'adhesion', 'num', 'mm', [0, 30, 0.5]],
  ['brim_object_gap', 'Abstand Randstreifen zum Objekt (Brim)', 'adhesion', 'num', 'mm', [0, 2, 0.01]],
  ['skirt_loops', 'Saumlinie: Schleifen (Skirt)', 'adhesion', 'num', '', [0, 10, 1]],
  ['skirt_distance', 'Saumlinie: Abstand (Skirt)', 'adhesion', 'num', 'mm', [0, 30, 0.5]],
  ['skirt_height', 'Saumlinie: Höhe in Schichten (Skirt)', 'adhesion', 'num', '', [0, 20, 1]],
  ['raft_layers', 'Floßbasis: Schichten (Raft)', 'adhesion', 'num', '', [0, 10, 1]],
  ['raft_expansion', 'Floßbasis: Erweiterung (Raft)', 'adhesion', 'num', 'mm', [0, 10, 0.1]],

  /* --- Geschwindigkeiten & Beschleunigung --- */
  ['initial_layer_speed', 'Erste Schicht', 'speed', 'num', 'mm/s', [5, 200, 1]],
  ['initial_layer_infill_speed', 'Erste Schicht: Geschwindigkeit Füllung', 'speed', 'num', 'mm/s', [5, 300, 1]],
  ['outer_wall_speed', 'Außenwand', 'speed', 'num', 'mm/s', [5, 500, 1]],
  ['inner_wall_speed', 'Innenwand', 'speed', 'num', 'mm/s', [5, 600, 1]],
  ['sparse_infill_speed', 'Geschwindigkeit lockere Füllung', 'speed', 'num', 'mm/s', [5, 600, 1]],
  ['internal_solid_infill_speed', 'Geschwindigkeit innere Vollfüllung', 'speed', 'num', 'mm/s', [5, 600, 1]],
  ['top_surface_speed', 'Obere Oberfläche', 'speed', 'num', 'mm/s', [5, 500, 1]],
  ['support_speed', 'Stützen', 'speed', 'num', 'mm/s', [5, 500, 1]],
  ['support_interface_speed', 'Stütz-Schnittstelle', 'speed', 'num', 'mm/s', [5, 400, 1]],
  ['bridge_speed', 'Brücken', 'speed', 'num', 'mm/s', [5, 300, 1]],
  ['gap_infill_speed', 'Lückenfüllung', 'speed', 'num', 'mm/s', [5, 500, 1]],
  ['travel_speed', 'Leerfahrt', 'speed', 'num', 'mm/s', [20, 800, 5]],
  ['default_acceleration', 'Beschleunigung Standard', 'speed', 'accel', 'mm/s²', [100, 30000, 100]],
  ['initial_layer_acceleration', 'Beschleunigung erste Schicht', 'speed', 'accel', 'mm/s²', [50, 20000, 50]],
  ['outer_wall_acceleration', 'Beschleunigung Außenwand', 'speed', 'accel', 'mm/s²', [100, 30000, 100]],
  ['inner_wall_acceleration', 'Beschleunigung Innenwand', 'speed', 'accel', 'mm/s²', [100, 30000, 100]],
  ['sparse_infill_acceleration', 'Beschleunigung lockere Füllung', 'speed', 'accel', 'mm/s²', [100, 30000, 100]],
  ['top_surface_acceleration', 'Beschleunigung Oberfläche', 'speed', 'accel', 'mm/s²', [100, 30000, 100]],
  ['travel_acceleration', 'Beschleunigung Leerfahrt', 'speed', 'accel', 'mm/s²', [100, 40000, 100]],
  ['default_jerk', 'Ruck (Standard)', 'speed', 'num', 'mm/s', [0, 30, 0.5]],

  /* --- Kühlung & Filament --- */
  ['curr_bed_type', 'Druckplatte', 'filament', 'select', '', [
    ['Cool Plate', 'Kalte Platte (Cool Plate)'],
    ['Engineering Plate', 'Technische Platte (Engineering Plate, Temp. aus Filamentprofil)'],
    ['High Temp Plate', 'Hochtemperatur-Platte (High Temp Plate, PEI)'],
    ['Textured PEI Plate', 'Strukturierte PEI-Platte (Textured PEI Plate)'],
    ['Supertack Plate', 'Stark haftende Platte (Supertack, Temp. aus Filamentprofil)'],
    ['Textured Cool Plate',
     'Strukturierte kalte Platte (Textured Cool Plate, Temp. aus Filamentprofil)']]],
  ['cool_plate_temp', 'Bett: kalte Platte (Cool Plate)', 'filament', 'num', '°C', [0, 130, 1]],
  ['textured_plate_temp', 'Bett: strukturierte PEI-Platte', 'filament', 'num', '°C', [0, 130, 1]],
  ['nozzle_temperature_initial_layer', 'Düse erste Schicht', 'filament', 'num', '°C', [140, 330, 1]],
  ['hot_plate_temp_initial_layer', 'Bett erste Schicht', 'filament', 'num', '°C', [0, 130, 1]],
  ['fan_min_speed', 'Bauteillüfter: mindestens', 'filament', 'pct', '%', [0, 100, 1]],
  ['fan_max_speed', 'Bauteillüfter: höchstens', 'filament', 'pct', '%', [0, 100, 1]],
  ['overhang_fan_speed', 'Lüfter bei Überhängen/Brücken', 'filament', 'pct', '%', [0, 100, 1]],
  ['enable_overhang_bridge_fan', 'Brückenlüfter aktiv', 'filament', 'check', '', null],
  ['close_fan_the_first_x_layers', 'Lüfter aus für erste Schichten', 'filament', 'num', '', [0, 10, 1]],
  ['full_fan_speed_layer', 'Volle Lüfterdrehzahl ab Schicht (0 = auto)', 'filament', 'num', '', [0, 999, 1]],
  ['slow_down_layer_time', 'Mindest-Schichtzeit', 'filament', 'num', 's', [0, 120, 1]],
  ['slow_down_min_speed', 'Mindestgeschwindigkeit beim Verlangsamen', 'filament', 'num', 'mm/s', [0, 100, 1]],
  ['filament_flow_ratio', 'Fördermenge (Verhältnis)', 'filament', 'num', '', [0.5, 1.5, 0.005]],
  ['enable_pressure_advance', 'Druckvorlauf aktiv (Pressure Advance)', 'filament', 'check', '', null],
  ['pressure_advance', 'Druckvorlauf (Pressure Advance)', 'filament', 'num', '', [0, 0.5, 0.001]],
  ['filament_max_volumetric_speed', 'Größte volumetrische Geschwindigkeit', 'filament', 'num', 'mm³/s', [1, 60, 0.5]],
  ['filament_retraction_length', 'Rückzug: Länge', 'filament', 'num', 'mm', [0, 10, 0.1]],
  ['filament_retraction_speed', 'Rückzug: Geschwindigkeit', 'filament', 'num', 'mm/s', [5, 150, 1]],
  ['filament_z_hop', 'Z-Anhebung (leer = Druckerprofil)', 'filament', 'num', 'mm', [0, 3, 0.05]],
  ['filament_diameter', 'Filament-Durchmesser', 'filament', 'num', 'mm', [1, 3.5, 0.01]],
  ['filament_density', 'Filament-Dichte', 'filament', 'num', 'g/cm³', [0.5, 3, 0.01]],

  /* --- Sonstiges --- */
  ['elefant_foot_compensation', 'Elefantenfuß-Kompensation', 'other', 'num', 'mm', [0, 0.5, 0.005]],
  ['xy_contour_compensation', 'XY-Kompensation Kontur', 'other', 'num', 'mm', [-1, 1, 0.005]],
  ['xy_hole_compensation', 'XY-Kompensation Löcher', 'other', 'num', 'mm', [-1, 1, 0.005]],
  ['filament_shrink', 'Schrumpfung (100 % = keine)', 'other', 'pct', '%', [90, 110, 0.1]],
  ['is_infill_first', 'Füllung vor Wänden drucken', 'other', 'check', '', null],
  ['fuzzy_skin', 'Raue Oberfläche (Fuzzy Skin)', 'other', 'select', '', [
    ['none', 'Aus'], ['external', 'Nur außen'], ['all', 'Alle Wände']]],
  ['fuzzy_skin_thickness', 'Raue Oberfläche: Dicke (Fuzzy Skin)', 'other', 'num', 'mm', [0, 2, 0.05]],
  ['fuzzy_skin_point_distance', 'Raue Oberfläche: Punktabstand (Fuzzy Skin)', 'other', 'num', 'mm', [0.1, 3, 0.05]],
  ['spiral_mode', 'Spiralvase-Modus', 'other', 'check', '', null],
  ['print_flow_ratio', 'Fördermenge Druck gesamt (Verhältnis)', 'other', 'num', '', [0.5, 1.5, 0.005]]
];

var FILAMENT_KEYS = {};
['nozzle_temperature', 'hot_plate_temp', 'nozzle_temperature_initial_layer',
 'hot_plate_temp_initial_layer', 'cool_plate_temp', 'textured_plate_temp',
 'fan_min_speed', 'fan_max_speed',
 'overhang_fan_speed', 'enable_overhang_bridge_fan',
 'close_fan_the_first_x_layers', 'full_fan_speed_layer',
 'slow_down_layer_time', 'slow_down_min_speed', 'filament_flow_ratio',
 'enable_pressure_advance', 'pressure_advance',
 'filament_max_volumetric_speed', 'filament_retraction_length',
 'filament_retraction_speed', 'filament_z_hop', 'filament_diameter',
 'filament_density', 'filament_shrink'
].forEach(function (k) { FILAMENT_KEYS[k] = true; });

var FIELD_BY_KEY = {};
SLICER_FIELDS.forEach(function (f) {
  FIELD_BY_KEY[f[0]] = {
    key: f[0], label: f[1], group: f[2], type: f[3], unit: f[4],
    options: f[3] === 'select' ? f[5] : null,
    range: f[3] === 'select' || f[3] === 'check' ? null : f[5],
    filament: !!FILAMENT_KEYS[f[0]]
  };
});

/* Altwerte aus früheren App-Versionen, die die
   Orca-Engine so nicht kennt. Sie werden auf den echten Engine-
   Wert übersetzt, statt still aufs Preset zurückzufallen:
   ironing_type „all“ -> „solid“ (alle Oberflächen),
   support_interface_pattern „rectilinear-grid“ (alter Name) ->
   „rectilinear_interlaced“. „zig-zag“ braucht kein Mapping, den
   Alias bildet die Engine selbst auf „rectilinear“ ab. */
var LEGACY_VALUE_ALIASES = {
  ironing_type: { all: 'solid' },
  support_interface_pattern: { 'rectilinear-grid': 'rectilinear_interlaced' }
};
function engineAliasValue(key, value) {
  var map = LEGACY_VALUE_ALIASES[key];
  return (map && map[value]) || value;
}

/* Wert normalisieren: Arrays -> erstes Element, nil -> leer,
   Prozent-Felder ohne %, Zahlen ohne überflüssige Nullen. */
function normalizeValue(field, raw) {
  if (raw === null || raw === undefined) return '';
  if (Array.isArray(raw)) raw = raw.length ? raw[0] : '';
  var v = String(raw).trim();
  if (v === '' || v === 'nil' || v === 'null') return '';
  if (field.type === 'pct') v = v.replace(/%$/, '');
  if (field.type === 'check') {
    return (v === '1' || v.toLowerCase() === 'true') ? '1' : '0';
  }
  if (field.type === 'num' || field.type === 'pct') {
    var n = parseFloat(v.replace(',', '.'));
    if (isNaN(n)) return '';
    return String(n);
  }
  if (field.type === 'select') return engineAliasValue(field.key, v);
  return v;
}

/* Wert so formatieren, wie die Engine ihn im Override erwartet. */
function engineValue(field, value) {
  if (field.type === 'pct') return value + '%';
  return value;
}

function validateValues(values) {
  var errors = [];
  SLICER_FIELDS.forEach(function (f) {
    var field = FIELD_BY_KEY[f[0]];
    var v = values[field.key];
    if (v === undefined || v === '') return;
    if (field.type === 'select') {
      var ev = engineAliasValue(field.key, v);
      var ok = field.options.some(function (o) { return o[0] === ev; });
      if (!ok) errors.push(field.label + ': „' + v + '“ kennt die Engine nicht');
    } else if (field.type === 'accel') {
      if (!/^\d+(\.\d+)?%?$/.test(v)) {
        errors.push(field.label + ': Zahl oder Prozentwert nötig');
      }
    } else if (field.type === 'num' || field.type === 'pct') {
      var n = parseFloat(v);
      if (isNaN(n)) errors.push(field.label + ': keine Zahl');
      else if (field.range && (n < field.range[0] || n > field.range[1])) {
        errors.push(field.label + ': ' + String(n).replace('.', ',') +
          ' liegt außerhalb von ' + String(field.range[0]).replace('.', ',') +
          '–' + String(field.range[1]).replace('.', ',') +
          (field.unit ? ' ' + field.unit : ''));
      }
    }
  });
  return errors;
}

/* Overrides = nur Abweichungen vom Engine-Baseline-Preset.
   So bleibt alles Übrige exakt wie im Anycubic-Profil. */
function buildOverrides(values, baseValues) {
  var process = {}, filament = {};
  SLICER_FIELDS.forEach(function (f) {
    var field = FIELD_BY_KEY[f[0]];
    var v = values[field.key];
    if (v === undefined || v === '') return;
    if (field.type === 'select') v = engineAliasValue(field.key, String(v));
    var base = baseValues[field.key];
    if (base !== undefined && String(base) === String(v)) return;
    (field.filament ? filament : process)[field.key] =
      engineValue(field, String(v));
  });
  return { process: process, filament: filament };
}

function countAdapted(values, presetValues) {
  var n = 0;
  SLICER_FIELDS.forEach(function (f) {
    var key = f[0];
    var v = values[key], base = presetValues[key];
    if (v === undefined || v === '') return;
    if (base === undefined || String(base) !== String(v)) n++;
  });
  return n;
}


/* ---------- Experten-Katalog (v2.5.0): alle 525 Einstellungen ----------
   Quelle: settings-catalog.js (generiert aus den echten
   Anycubic/Orca-Profilen): Prozess 300, Filament 116, Drucker
   109, gesamt 525. Gemeinsame Logik mit Desktop (gleicher
   Katalog, gleiche Keys). Gespeichert wird pro Drucker+Filament
   (combo.expert in app.js), nur geänderte Werte.
   - Keys, die es schon in der Standard-Ansicht (115) gibt,
     bleiben dort gespeichert (combo.values) und werden im
     Experten-Modus nur gespiegelt – kein Doppelwert, Standard-
     und Experten-Ansicht zeigen immer denselben Wert.
   - Zusätzliche Prozess-/Filament-Keys gehen als Overrides
     zusätzlich zu den Standardwerten an die Orca-Engine
     (JNI setSelection: overrides + filament overrides).
   - Drucker-Keys (machine) nimmt die JNI-Schnittstelle nicht
     an (setSelection kennt nur Prozess-Preset, Filament-
     Overrides und Prozess-Overrides, kein Maschinen-Override).
     Sie werden gespeichert und als Profil exportiert, wirken
     aber ehrlich nicht beim Slicen in der App (Maschinenprofil
     der Engine gilt). post_process wird aus Sicherheitsgründen
     nie an die Engine geschickt (wäre ein Skript-Aufruf). */
var EXPERT_SECTIONS = [
  ['process', 'Prozess', 300],
  ['filament', 'Filament', 116],
  ['machine', 'Drucker', 109]
];
var EXPERT_GROUP_ORDER = {
  process: ['Qualität', 'Stärke', 'Geschwindigkeit', 'Stützen',
    'Multimaterial', 'Sonstiges'],
  filament: ['Filament allgemein', 'Temperaturen',
    'Flow & Pressure Advance', 'Kühlung', 'Retraction',
    'Filamentwechsel', 'G-Code'],
  machine: ['Bauraum & Düse', 'Drucker allgemein',
    'Maschinengrenzen', 'Lüfter', 'Retraction', 'G-Code']
};
var EXPERT_ENGINE_BLOCKED = { post_process: true };

function expertCatalog() {
  return (typeof SETTINGS_CATALOG !== 'undefined' &&
    SETTINGS_CATALOG) ? SETTINGS_CATALOG : null;
}
function expertCounts() {
  var cat = expertCatalog();
  if (!cat) return { process: 0, filament: 0, machine: 0, total: 0 };
  var counts = { process: cat.process.length,
    filament: cat.filament.length, machine: cat.machine.length };
  counts.total = counts.process + counts.filament + counts.machine;
  return counts;
}
var expertIndexCache = null;
function expertIndex() {
  if (expertIndexCache) return expertIndexCache;
  var cat = expertCatalog();
  var idx = { process: {}, filament: {}, machine: {} };
  if (cat) {
    EXPERT_SECTIONS.forEach(function (sec) {
      (cat[sec[0]] || []).forEach(function (e) {
        idx[sec[0]][e.key] = e;
      });
    });
  }
  expertIndexCache = idx;
  return idx;
}
function expertEntry(section, key) {
  var idx = expertIndex();
  return (idx[section] && idx[section][key]) || null;
}
function expertGroups(section) {
  var cat = expertCatalog();
  if (!cat || !cat[section]) return [];
  var seen = {};
  cat[section].forEach(function (e) { seen[e.group] = true; });
  var order = (EXPERT_GROUP_ORDER[section] || [])
    .filter(function (g) { return seen[g]; });
  Object.keys(seen).forEach(function (g) {
    if (order.indexOf(g) < 0) order.push(g);
  });
  return order;
}
/* Katalog-Standard als einzelner Anzeigewert: Filament-Listen
   haben genau einen Wert (pro Extruder), Maschinen-Listen mit
   mehreren Werten (z. B. Grenzen je Extruder, printable_area)
   werden kommagetrennt gezeigt und so auch gespeichert. */
function expertDefault(entry) {
  var d = entry ? entry.default : '';
  if (Array.isArray(d)) return d.join(',');
  return d === null || d === undefined ? '' : String(d);
}
function expertIsStandardKey(key) { return !!FIELD_BY_KEY[key]; }
/* Wert prüfen/normalisieren. Rückgabe: String oder null
   (ungültig). Prozent darf mit oder ohne % kommen, Komma als
   Dezimalzeichen wird zu Punkt. Select: nur Katalog-Optionen
   plus – bei Standard-Keys – die reicheren Optionen der
   Standard-Ansicht (gegen die Engine belegt). */
function expertOptions(entry) {
  var opts = (entry.options || []).slice();
  var field = FIELD_BY_KEY[entry.key];
  if (field && field.options) {
    field.options.forEach(function (o) {
      if (opts.indexOf(o[0]) < 0) opts.push(o[0]);
    });
  }
  return opts;
}
function expertNormalize(entry, raw) {
  if (raw === null || raw === undefined) return null;
  if (Array.isArray(raw)) raw = raw.join(',');
  var v = String(raw).trim();
  if (entry.type === 'check') {
    if (v === '1' || v.toLowerCase() === 'true') return '1';
    if (v === '0' || v.toLowerCase() === 'false') return '0';
    return null;
  }
  if (entry.type === 'select') {
    v = engineAliasValue(entry.key, v);
    return expertOptions(entry).indexOf(v) >= 0 ? v : null;
  }
  if (entry.type === 'num') {
    var m = v.replace(',', '.')
      .match(/^-?\d+(\.\d+)?(%|mm|mm\/s)?$/);
    return m ? v.replace(',', '.') : null;
  }
  /* text/list: G-Code, Vorlagen, Listen – Länge begrenzt,
     keine Steuerzeichen außer Zeilenumbruch/Tab. */
  if (v.length > 2000) return null;
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)) return null;
  return v;
}
/* Vergleich für „geändert“: Zahlen ohne überflüssige Nullen,
   Prozent-Standardfelder in combo.values stehen ohne %. */
function expertSameValue(entry, a, b) {
  var na = expertNormalize(entry, a);
  var nb = expertNormalize(entry, b);
  if (na === null || nb === null) return String(a) === String(b);
  var pa = parseFloat(na), pb = parseFloat(nb);
  if (entry.type === 'num' && !isNaN(pa) && !isNaN(pb)) {
    return pa === pb &&
      (na.indexOf('%') >= 0) === (nb.indexOf('%') >= 0);
  }
  return na === nb;
}
function emptyExpert() {
  return { process: {}, filament: {}, machine: {} };
}
function ensureExpert(combo) {
  if (!combo.expert || typeof combo.expert !== 'object') {
    combo.expert = emptyExpert();
  }
  EXPERT_SECTIONS.forEach(function (sec) {
    if (!combo.expert[sec[0]] ||
        typeof combo.expert[sec[0]] !== 'object') {
      combo.expert[sec[0]] = {};
    }
  });
  return combo.expert;
}
/* Nur geänderte Expertenwerte, getrennt nach Bereich.
   Prozess/Filament = Engine-Overrides (zusätzlich zu den
   Standardwerten, Standard-Keys kommen von dort und werden
   hier nie doppelt geschickt). Drucker = nur Speicher/Export. */
function buildExpertOverrides(expert) {
  var out = { process: {}, filament: {}, machine: {},
    blocked: {} };
  if (!expert) return out;
  EXPERT_SECTIONS.forEach(function (sec) {
    var stored = expert[sec[0]] || {};
    Object.keys(stored).forEach(function (key) {
      var entry = expertEntry(sec[0], key);
      if (!entry) return; /* kein falscher Key an die Engine */
      if (expertIsStandardKey(key)) return; /* Standardweg */
      var v = expertNormalize(entry, stored[key]);
      if (v === null) return;
      if (expertSameValue(entry, v, expertDefault(entry))) return;
      if (EXPERT_ENGINE_BLOCKED[key]) {
        out.blocked[key] = v; /* nur Export, nie Engine */
        return;
      }
      out[sec[0]][key] = v;
    });
  });
  return out;
}
function validateExpertValues(expert) {
  var errors = [];
  if (!expert) return errors;
  EXPERT_SECTIONS.forEach(function (sec) {
    var stored = expert[sec[0]] || {};
    Object.keys(stored).forEach(function (key) {
      var entry = expertEntry(sec[0], key);
      if (!entry) {
        errors.push('Unbekannte Experten-Einstellung: ' + key);
      } else if (expertNormalize(entry, stored[key]) === null) {
        errors.push(entry.label + ' (' + key +
          '): Wert kennt die Engine so nicht');
      }
    });
  });
  return errors;
}
/* Geänderte Werte je Bereich: Experten-Extras plus abweichende
   Standardwerte des Bereichs (gegen das Preset). */
function expertChangedCounts(expert, values, presetValues) {
  var counts = { process: 0, filament: 0, machine: 0, total: 0 };
  var ov = buildExpertOverrides(expert);
  counts.process += Object.keys(ov.process).length +
    Object.keys(ov.blocked).length;
  counts.filament += Object.keys(ov.filament).length;
  counts.machine += Object.keys(ov.machine).length;
  SLICER_FIELDS.forEach(function (f) {
    var field = FIELD_BY_KEY[f[0]];
    var v = values ? values[field.key] : undefined;
    if (v === undefined || v === '') return;
    var base = presetValues ? presetValues[field.key] : undefined;
    if (base !== undefined && String(base) === String(v)) return;
    counts[field.filament ? 'filament' : 'process']++;
  });
  counts.total = counts.process + counts.filament + counts.machine;
  return counts;
}

/* Auswahlwerte deutsch anzeigen, Engine-Wert bleibt unverändert.
   Eigennamen (Klipper, Marlin, OctoPrint, Gyroid, CoreXY, i3,
   FFF) bleiben als solche stehen. */
var EXPERT_OPTION_LABELS_DE = {
  'aligned': 'Ausgerichtet', 'all': 'Alle',
  'auto': 'Automatisch',
  'auto_brim': 'Randstreifen automatisch',
  'brass': 'Messing', 'by layer': 'Nach Schichten',
  'ccw': 'Gegen den Uhrzeigersinn', 'classic': 'Klassisch',
  'combined': 'Kombiniert', 'corexy': 'CoreXY (Bauart)',
  'crosshatch': 'Kreuzschraffur', 'cw': 'Im Uhrzeigersinn',
  'default': 'Standard', 'disabled': 'Deaktiviert',
  'ensure_all': 'Alle sicherstellen',
  'ensure_moderate': 'Mäßig sicherstellen', 'external': 'Außen',
  'grid': 'Gitter', 'gyroid': 'Gyroid (Mustername)',
  'hardened_steel': 'Gehärteter Stahl', 'i3': 'i3 (Bauart)',
  'inner wall/outer wall': 'Innenwand/Außenwand',
  'inner wall/outer wall/infill': 'Innenwand/Außenwand/Füllung',
  'klipper': 'Klipper', 'marlin': 'Marlin', 'marlin2': 'Marlin 2',
  'monotonic': 'Monoton', 'monotonicline': 'Monotone Linie',
  'no ironing': 'Kein Bügeln',
  'no_brim': 'Kein Randstreifen', 'none': 'Keine',
  'normal(auto)': 'Normal (automatisch)',
  'octoprint': 'OctoPrint',
  'outer wall/inner wall': 'Außenwand/Innenwand',
  'outer_only': 'Nur außen', 'perobject': 'Nach Objekten',
  'rectilinear': 'Geradlinig', 'regular': 'Normal',
  'topbottom': 'Oben/unten', 'tree(auto)': 'Baum (automatisch)',
  'undefine': 'Nicht festgelegt', 'zig-zag': 'Zickzack',
  '3dhoneycomb': '3D-Waben', 'FFF': 'FFF (Verfahren)',
  'Normal Lift': 'Normales Anheben',
  'Spiral Lift': 'Spiralförmiges Anheben', 'PAUSE': 'Pause',
  'inner_only': 'Nur innen',
  'outer_and_inner': 'Außen + innen',
  'brim_ears': 'Randstreifen-Ohren'
};
function expertOptionLabel(value) {
  var v = String(value === null || value === undefined ? '' : value);
  return EXPERT_OPTION_LABELS_DE[v] || v;
}
/* Suche über deutsches Label + englisches Original + Key +
   Gruppe, Umlaute egal, alle Wörter
   müssen treffen. Ohne Bereich: alle 525. */
function expertSearch(section, query) {
  var cat = expertCatalog();
  if (!cat) return [];
  var tokens = selectSearchNorm(query).split(/\s+/)
    .filter(Boolean);
  var sections = section ? [section]
    : EXPERT_SECTIONS.map(function (s) { return s[0]; });
  var hits = [];
  sections.forEach(function (sec) {
    (cat[sec] || []).forEach(function (e) {
      if (!tokens.length) {
        hits.push({ section: sec, entry: e });
        return;
      }
      var hay = selectSearchNorm(
        e.label + ' ' + (e.en || '') + ' ' + e.key + ' ' + e.group);
      if (tokens.every(function (t) {
        return hay.indexOf(t) >= 0;
      })) hits.push({ section: sec, entry: e });
    });
  });
  return hits;
}
/* Exportierbares Profil: nur geänderte Werte, getrennt
   Prozess/Filament/Drucker, im Orca-JSON-Stil (Filament- und
   Maschinen-Listen als Array). Keine Secrets: sicherheits-
   relevante Keys werden nie exportiert. */
function expertExportObject(meta, expert, values, presetValues) {
  var ov = buildExpertOverrides(expert);
  var out = {
    druckwerk: 'Expertenprofil',
    version: (meta && meta.version) || '2.10.16',
    printer: (meta && meta.printer) || '',
    material: (meta && meta.material) || '',
    preset: (meta && meta.preset) || '',
    process: {}, filament: {}, machine: {}
  };
  Object.keys(ov.process).forEach(function (k) {
    out.process[k] = ov.process[k];
  });
  Object.keys(ov.blocked).forEach(function (k) {
    out.process[k] = ov.blocked[k];
  });
  Object.keys(ov.filament).forEach(function (k) {
    out.filament[k] = [ov.filament[k]];
  });
  Object.keys(ov.machine).forEach(function (k) {
    var entry = expertEntry('machine', k);
    if (entry && Array.isArray(entry.default) &&
        entry.default.length > 1) {
      out.machine[k] = ov.machine[k].split(',')
        .map(function (x) { return x.trim(); });
    } else if (entry && Array.isArray(entry.default)) {
      out.machine[k] = [ov.machine[k]];
    } else {
      out.machine[k] = ov.machine[k];
    }
  });
  /* Abweichende Standardwerte gehören mit ins Profil. */
  SLICER_FIELDS.forEach(function (f) {
    var field = FIELD_BY_KEY[f[0]];
    var v = values ? values[field.key] : undefined;
    if (v === undefined || v === '') return;
    var base = presetValues ? presetValues[field.key] : undefined;
    if (base !== undefined && String(base) === String(v)) return;
    if (typeof SECRET_KEY_RE !== 'undefined' &&
        SECRET_KEY_RE.test(field.key)) return;
    var ev = engineValue(field, String(v));
    if (field.filament) out.filament[field.key] = [ev];
    else out.process[field.key] = ev;
  });
  return out;
}

/* ---------- Profil-Import (JSON / G-Code) ---------- */
var SECRET_KEY_RE =
  /token|passw|secret|api[_-]?key|authorization|cookie|credential|printhost|access[_-]?key|private[_-]?key/i;

function importFromObject(obj, out, section) {
  if (!obj || typeof obj !== 'object') return;
  Object.keys(obj).forEach(function (key) {
    var raw = obj[key];
    if (SECRET_KEY_RE.test(key)) { out.ignoredSecret++; return; }
    if (raw && typeof raw === 'object' && !Array.isArray(raw) &&
        (key === 'process' || key === 'filament' || key === 'printer' ||
         key === 'machine' || key === 'print')) {
      importFromObject(raw, out,
        key === 'printer' ? 'machine'
          : key === 'print' ? 'process' : key);
      return;
    }
    var field = FIELD_BY_KEY[key];
    if (!field) {
      if (key === 'filament_type' || key === 'filament_settings_id' ||
          key === 'print_settings_id' || key === 'printer_settings_id' ||
          key === 'name' || key === 'druckwerk' || key === 'version' ||
          key === 'printer' || key === 'material' || key === 'preset') {
        out.meta[key] = Array.isArray(raw) ? String(raw[0] || '') : String(raw);
        return;
      }
      /* Experten-Katalog (525): zusätzliche Prozess-/Filament-/
         Drucker-Keys landen getrennt in out.expert, damit sie
         wie in der Experten-Ansicht gespeichert werden. */
      var sec = section;
      var entry = sec ? expertEntry(sec, key) : null;
      if (!entry) {
        EXPERT_SECTIONS.forEach(function (cand) {
          if (!entry && expertEntry(cand[0], key)) {
            sec = cand[0];
            entry = expertEntry(sec, key);
          }
        });
      }
      if (entry) {
        var rawVal = raw;
        if (Array.isArray(rawVal)) {
          rawVal = (Array.isArray(entry.default) &&
            entry.default.length > 1)
            ? rawVal.join(',') : rawVal[0];
        }
        if (sec === 'filament' && typeof rawVal === 'string' &&
            rawVal.indexOf(',') >= 0 &&
            !/gcode|model|parameters|template/.test(key)) {
          rawVal = rawVal.split(',')[0].trim();
        }
        var ev = expertNormalize(entry, rawVal);
        if (ev === null) {
          if (out.unknown.indexOf(key + ' = ' + rawVal) < 0) {
            out.unknown.push(key + ' = ' + rawVal);
          }
          return;
        }
        if (!expertSameValue(entry, ev, expertDefault(entry))) {
          out.expert[sec][key] = ev;
        }
        return;
      }
      if (out.unknown.indexOf(key) < 0) out.unknown.push(key);
      return;
    }
    var v = normalizeValue(field, raw);
    if (v === '') { out.unknown.push(key + ' (leer)'); return; }
    if (field.type === 'select' &&
        !field.options.some(function (o) { return o[0] === v; })) {
      out.unknown.push(key + ' = ' + v);
      return;
    }
    out.values[key] = v;
  });
}

function parseProfileImport(text, fileName) {
  var out = { values: {}, expert: emptyExpert(), unknown: [],
              ignoredSecret: 0, meta: {}, source: fileName || '' };
  var trimmed = String(text || '').trim();
  if (!trimmed) { out.error = 'Die Datei ist leer.'; return out; }
  if (trimmed.charAt(0) === '{') {
    var obj;
    try { obj = JSON.parse(trimmed); }
    catch (e) { out.error = 'JSON konnte nicht gelesen werden.'; return out; }
    importFromObject(obj, out);
  } else {
    /* G-Code: Konfigurationsblock + Kopf-Kommentare „; key = value“ */
    var lines = trimmed.split(/\r?\n/);
    var inBlock = false, sawBlock = false;
    var collected = {};
    lines.forEach(function (line) {
      if (/CONFIG_BLOCK_START/.test(line)) { inBlock = true; sawBlock = true; return; }
      if (/CONFIG_BLOCK_END/.test(line)) { inBlock = false; return; }
      var m = line.match(/^;\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (!m) return;
      if (inBlock || !sawBlock) collected[m[1]] = m[2];
    });
    /* Array-Werte im G-Code stehen kommagetrennt: erstes Element zählt */
    Object.keys(collected).forEach(function (key) {
      var field = FIELD_BY_KEY[key];
      if (field && field.filament && collected[key].indexOf(',') >= 0) {
        collected[key] = collected[key].split(',')[0].trim();
      }
    });
    importFromObject(collected, out);
  }
  out.expertCount = EXPERT_SECTIONS.reduce(function (n, sec) {
    return n + Object.keys(out.expert[sec[0]]).length;
  }, 0);
  out.count = Object.keys(out.values).length + out.expertCount;
  if (!out.count && !out.error) {
    out.error = 'Keine bekannten Slicer-Einstellungen in der Datei gefunden.';
  }
  return out;
}

/* ---------- Mein Profil: des Nutzers persönliche Presets ----------
   Daten: personal-profiles.js (8 Maschine, 23 Filament,
   38 Prozess aus seinem Anycubic Slicer Next, bereinigt).
   Vorauswahl ist Kobra S1 Combo + PETG (250/85, Flow 0,95) +
   0,28 mm (3 Wände, 10 % Infill), wird aber NIE automatisch
   angewendet: erst „Mein Profil übernehmen“ (app.js) oder die
   ausdrückliche Preset-Wahl aktiviert sie, sonst bleiben
   des Nutzers bisherige Standards unverändert. Auswahl wird in
   app.js gespeichert (sliceState.personalSelection).
   Anwendung: Prozess-/Filamentwerte gehen als Standardwerte
   (115) plus Experten-Overrides an die Engine, Baseline ist
   das nächste Engine-Preset gleicher Schichthöhe (die Engine
   kennt z. B. kein S1-0,28-Standardprofil, nur 0,20).
   Maschinenwerte nimmt die Engine-Schnittstelle nicht an:
   gespeichert/exportierbar wie Experten-Druckerwerte.
   Keys, die weder Standard- noch Expertenkatalog kennen
   (neuere Slicer-Next-Keys), bleiben im gebündelten Profil
   erhalten, werden gezählt und ehrlich als nicht übernommen
   gemeldet statt still an die Engine geschickt zu werden. */
var PERSONAL_KINDS = ['machine', 'filament', 'process'];
var PERSONAL_KIND_LABELS = { machine: 'Maschine',
  filament: 'Filament', process: 'Prozess' };

function personalData() {
  return (typeof PERSONAL_PROFILES !== 'undefined' &&
    PERSONAL_PROFILES && PERSONAL_PROFILES.profiles)
    ? PERSONAL_PROFILES : null;
}
function personalProfileList(kind) {
  var data = personalData();
  return (data && data.profiles[kind]) || [];
}
function personalById(kind, id) {
  var list = personalProfileList(kind);
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) return list[i];
  }
  return null;
}
function personalDefaultSelection() {
  var data = personalData();
  var out = {};
  PERSONAL_KINDS.forEach(function (kind) {
    var list = personalProfileList(kind);
    var wanted = data && data.defaults && data.defaults[kind];
    out[kind] = (wanted && personalById(kind, wanted))
      ? wanted : (list[0] ? list[0].id : '');
  });
  return out;
}
/* Gespeicherte Auswahl prüfen: unbekannte IDs fallen auf die
   Vorauswahl zurück, nichts wird dabei angewendet. */
function personalNormalizeSelection(sel) {
  var defaults = personalDefaultSelection();
  var out = {};
  PERSONAL_KINDS.forEach(function (kind) {
    var id = sel && sel[kind];
    out[kind] = (id && personalById(kind, id)) ? id : defaults[kind];
  });
  return out;
}
function personalResolveSelection(sel) {
  var norm = personalNormalizeSelection(sel);
  return {
    selection: norm,
    machine: personalById('machine', norm.machine),
    filament: personalById('filament', norm.filament),
    process: personalById('process', norm.process)
  };
}
function personalSameSelection(a, b) {
  var na = personalNormalizeSelection(a);
  var nb = personalNormalizeSelection(b);
  return PERSONAL_KINDS.every(function (kind) {
    return na[kind] === nb[kind];
  });
}
/* Ziel-Drucker/-Material der Auswahl + ehrliche Warnungen bei
   gemischten Profilen (z. B. K3-Filament am S1). */
function personalTarget(sel) {
  var r = personalResolveSelection(sel);
  var printer = (r.machine && r.machine.printer) ||
    (r.filament && r.filament.printer) ||
    (r.process && r.process.printer) || 's1';
  var material = (r.filament && r.filament.material) ||
    (r.process && r.process.material) || 'PETG';
  var warnings = [];
  var printerName = { s1: 'Kobra S1 Combo', k3v2: 'Kobra 3 V2' };
  PERSONAL_KINDS.forEach(function (kind) {
    var p = r[kind];
    if (p && p.printer && p.printer !== printer) {
      warnings.push(PERSONAL_KIND_LABELS[kind] + ' „' + p.label +
        '“ ist für ' + (printerName[p.printer] || p.printer) +
        ', gewählt ist ' + (printerName[printer] || printer) + '.');
    }
  });
  if (r.filament && r.process && r.filament.material &&
      r.process.material &&
      r.filament.material !== r.process.material) {
    warnings.push('Filament ist ' + r.filament.material +
      ', Prozess heißt ' + r.process.material + '.');
  }
  var nozzles = PERSONAL_KINDS.map(function (kind) {
    return r[kind] && r[kind].nozzle;
  }).filter(Boolean);
  if (nozzles.some(function (n) { return n !== nozzles[0]; })) {
    warnings.push('Unterschiedliche Düsen in der Auswahl: ' +
      nozzles.join(' / ') + ' mm.');
  }
  return { printer: printer, material: material,
    layer: (r.process && r.process.layer) || '',
    warnings: warnings, resolved: r };
}
/* Einstellungen der drei Profile zu Standardwerten (115) +
   Expertenwerten zusammenführen. Reihenfolge Prozess ->
   Filament -> Maschine, Filament-Temperaturen gewinnen.
   *_BRASS-Werte (des Nutzers 250 °C Düse) werden zusätzlich auf
   den Standard-Key abgebildet, *_HS bleibt Expertenwert. */
function personalMergedSettings(sel) {
  var r = personalResolveSelection(sel);
  var values = {};
  var expert = emptyExpert();
  var unknown = [];
  var counts = { standard: 0, expert: 0, machine: 0, unknown: 0 };
  function putStandard(key, raw) {
    var field = FIELD_BY_KEY[key];
    if (!field) return false;
    var v = normalizeValue(field, raw);
    if (v === '') return false;
    if (field.type === 'select' &&
        !field.options.some(function (o) { return o[0] === v; })) {
      return false;
    }
    values[key] = v;
    return true;
  }
  function putExpert(section, key, raw) {
    /* Standard-Keys leben in values, nicht doppelt im Experten-
       Speicher (buildExpertOverrides wuerde sie eh ueberspringen). */
    if (expertIsStandardKey(key)) return true;
    var entry = expertEntry(section, key);
    if (!entry) return false;
    var rawVal = raw;
    if (Array.isArray(rawVal)) {
      rawVal = (Array.isArray(entry.default) &&
        entry.default.length > 1)
        ? rawVal.join(',') : rawVal[0];
    }
    var v = expertNormalize(entry, rawVal);
    if (v === null) return false;
    if (!expertSameValue(entry, v, expertDefault(entry))) {
      expert[section][key] = v;
    }
    return true;
  }
  ['process', 'filament', 'machine'].forEach(function (kind) {
    var profile = r[kind];
    if (!profile) return;
    Object.keys(profile.settings || {}).forEach(function (key) {
      var raw = profile.settings[key];
      if (SECRET_KEY_RE.test(key) || key === 'post_process') {
        unknown.push(key);
        return;
      }
      var brassBase = /_BRASS$/.test(key)
        ? key.replace(/_BRASS$/, '') : null;
      var handled = false;
      if (FIELD_BY_KEY[key]) handled = putStandard(key, raw);
      if (!handled && brassBase && FIELD_BY_KEY[brassBase]) {
        handled = putStandard(brassBase, raw);
      }
      if (putExpert(kind, key, raw)) handled = true;
      if (!handled && unknown.indexOf(key) < 0) unknown.push(key);
    });
  });
  /* Schichthöhe steht oft nur im Prozessnamen (Vererbung). */
  if (values.layer_height === undefined && r.process &&
      r.process.layer) {
    values.layer_height = String(parseFloat(r.process.layer));
  }
  /* Bett-Temperatur: des Nutzers Profile pflegen die Textured-PEI-
     Temperatur (PETG 85 °C). Platte passend wählen und den
     Schnell-Wert „Bett“ gleichziehen, wenn das Profil keine
     eigene Hot-Plate-Temperatur setzt. */
  var filSettings = (r.filament && r.filament.settings) || {};
  if (values.textured_plate_temp !== undefined) {
    values.curr_bed_type = 'Textured PEI Plate';
    if (filSettings.hot_plate_temp === undefined) {
      values.hot_plate_temp = values.textured_plate_temp;
    }
    if (values.textured_plate_temp_initial_layer !== undefined &&
        filSettings.hot_plate_temp_initial_layer === undefined) {
      values.hot_plate_temp_initial_layer =
        values.textured_plate_temp_initial_layer;
    }
  } else if (values.curr_bed_type === undefined) {
    values.curr_bed_type = 'High Temp Plate';
  }
  counts.standard = Object.keys(values).length;
  counts.expert = Object.keys(expert.process).length +
    Object.keys(expert.filament).length;
  counts.machine = Object.keys(expert.machine).length;
  counts.unknown = unknown.length;
  return { values: values, expert: expert, unknown: unknown,
    counts: counts, resolved: r };
}
/* Nächstes Engine-Prozess-Preset zur Schichthöhe als Baseline
   (Overrides = Abweichungen davon, wie bei allen Presets). */
function personalBaselinePreset(printer, layer) {
  var presets = (typeof SLICER_PRESETS !== 'undefined' &&
    SLICER_PRESETS[printer]) || null;
  if (!presets || !presets.process || !presets.process.length) {
    return null;
  }
  var wanted = parseFloat(layer);
  if (!isNaN(wanted)) {
    var best = null, bestDiff = Infinity;
    presets.process.forEach(function (p) {
      var diff = Math.abs(
        parseFloat(p.values.layer_height) - wanted);
      if (diff < bestDiff) { bestDiff = diff; best = p; }
    });
    if (best) return best;
  }
  return presets.process.filter(function (p) {
    return p.id === presets.defaultPreset;
  })[0] || presets.process[0];
}
/* Wie comboReference in app.js, aber für Mein Profil:
   presetValues = Baseline + persönliche Werte, baseValues =
   reine Engine-Baseline (daraus entstehen die Overrides). */
function personalReference(sel, printer, material) {
  var target = personalTarget(sel);
  printer = printer || target.printer;
  material = material || target.material;
  var merged = personalMergedSettings(sel);
  var presets = (typeof SLICER_PRESETS !== 'undefined' &&
    SLICER_PRESETS[printer]) || null;
  var baseline = personalBaselinePreset(printer,
    merged.values.layer_height || target.layer);
  var fil = presets && presets.filaments &&
    (presets.filaments[material] || presets.filaments.PETG);
  var presetValues = Object.assign({},
    baseline ? baseline.values : {},
    fil ? fil.values : {}, merged.values);
  var baseValues = Object.assign({},
    baseline ? baseline.baseValues : {}, fil ? fil.values : {});
  var r = merged.resolved;
  return {
    label: 'Mein Profil: ' + (r.process ? r.process.label : ''),
    engineName: baseline ? baseline.engineName : '',
    filamentEngineName: fil ? fil.engineName : '',
    presetValues: presetValues,
    baseValues: baseValues,
    personal: {
      selection: r.selection,
      machine: r.machine ? r.machine.label : '',
      filament: r.filament ? r.filament.label : '',
      process: r.process ? r.process.label : '',
      counts: merged.counts,
      unknown: merged.unknown,
      warnings: target.warnings,
      expert: merged.expert
    }
  };
}

/* ---------- Ergebnis / Warnungen ---------- */
function translateSlicerWarning(w) {
  var s = String(w);
  if (/precise wall/i.test(s)) {
    return '„Präzise Wand“ wird bei dieser Wandreihenfolge ignoriert (unkritisch).';
  }
  if (/support/i.test(s) && /(tree|organic)/i.test(s)) {
    return 'Hinweis zu den Baumstützen: ' + s;
  }
  if (/volumetric|flow/i.test(s)) {
    return 'Hinweis zu Flow/Volumenstrom: ' + s;
  }
  if (/layer height/i.test(s)) {
    return 'Hinweis zur Schichthöhe: ' + s;
  }
  if (/brim|skirt/i.test(s)) {
    return 'Hinweis zu Brim/Skirt: ' + s;
  }
  if (/overhang|bridge/i.test(s)) {
    return 'Hinweis zu Überhängen/Brücken: ' + s;
  }
  return 'Hinweis der Engine: ' + s;
}

function estimateCostEur(grams, pricePerKg) {
  var g = parseFloat(grams), p = parseFloat(pricePerKg);
  if (!g || !p || g <= 0 || p <= 0) return null;
  return g / 1000 * p;
}

/* ---------- Eigene Auswahl statt System-Dropdown ----------
   app.js rendert native <select>-Elemente; Android zeigt dafür
   ein weißes System-Menü, das nicht zum Design (Original/Hell/
   Dunkel-schwarz) passt. Deshalb legt slicer.js eine eigene
   Auswahl darüber: Das native Select bleibt versteckt im DOM
   (app.js-Listener und Werte bleiben unverändert gültig), ein
   Button im App-Design öffnet ein Bottom-Sheet mit großen
   Touch-Zielen, Suche bei langen Listen, markiertem aktuellem
   Wert und Abbrechen/Zurück. Gilt für alle Slicer-Selects
   inkl. Drucker (nur Anycubic), Filament, Prozess-Preset
   und ACE-Slot – ohne app.js anzufassen. Keine neuen
   Berechtigungen. Reine Logik unten ist per Node testbar. */
var SELECT_SEARCH_MIN = 9; /* ab so vielen Einträgen: Suche zeigen */

function selectSearchNorm(s) {
  return String(s === null || s === undefined ? '' : s)
    .toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u')
    .replace(/ß/g, 'ss');
}
/* Optionen [Wert, Label] nach Suchtext filtern: Label und
   Engine-Wert zählen, mehrere Wörter müssen alle treffen,
   Umlaute egal („waben“, „hilbert“, „tpms“). */
function filterSelectOptions(options, query) {
  var tokens = selectSearchNorm(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return options.slice();
  return options.filter(function (o) {
    var hay = selectSearchNorm(o[1] + ' ' + o[0]);
    return tokens.every(function (t) { return hay.indexOf(t) >= 0; });
  });
}
function selectNeedsSearch(options) {
  return options.length >= SELECT_SEARCH_MIN;
}
function optionLabelFor(options, value) {
  for (var i = 0; i < options.length; i++) {
    if (String(options[i][0]) === String(value)) return options[i][1];
  }
  return null;
}
/* Modell fürs Sheet: Einträge mit Markierung, plus ehrlicher
   Hinweis, wenn der gespeicherte Wert nicht (mehr) in der Liste
   steht (z. B. altes sparse „monotonic“, das die Engine nicht
   kennt) – dann muss Nutzer aktiv neu wählen. */
function slicerSelectModel(options, current, query) {
  var label = optionLabelFor(options, current);
  var filtered = filterSelectOptions(options, query);
  var shown = filtered.slice(0, 120);
  /* Gewählter Eintrag darf durch die Begrenzung nie verschwinden. */
  var selectedShown = shown.some(function (o) {
    return String(o[0]) === String(current);
  });
  if (!selectedShown) {
    var selectedOpt = filtered.filter(function (o) {
      return String(o[0]) === String(current);
    })[0];
    if (selectedOpt) shown = [selectedOpt].concat(shown.slice(0, 119));
  }
  return {
    total: filtered.length,
    truncated: filtered.length > shown.length,
    entries: shown.map(function (o) {
      return { value: o[0], label: o[1],
               selected: String(o[0]) === String(current) };
    }),
    currentLabel: label,
    unknownCurrent: (current === '' || current === null ||
                     current === undefined || label !== null)
      ? null : String(current),
    needsSearch: selectNeedsSearch(options)
  };
}

/* --- DOM-Teil (nur im Browser/WebView, nicht in Node) --- */
var slicerSheetState = null; /* {close: fn} solange Sheet offen */

function closeSlicerSheet() {
  if (!slicerSheetState) return false;
  slicerSheetState.close(false);
  return true;
}

function openSlicerSheet(title, options, current, onPick) {
  closeSlicerSheet();
  var doc = document;
  var backdrop = doc.createElement('div');
  backdrop.className = 'slicer-sheet-backdrop';
  var sheet = doc.createElement('div');
  sheet.className = 'slicer-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', title);
  var head = doc.createElement('div');
  head.className = 'slicer-sheet-head';
  var titleEl = doc.createElement('div');
  titleEl.className = 'slicer-sheet-title';
  titleEl.textContent = title;
  var cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'slicer-sheet-cancel';
  cancelBtn.textContent = 'Abbrechen';
  head.appendChild(titleEl);
  head.appendChild(cancelBtn);
  sheet.appendChild(head);

  var model = slicerSelectModel(options, current, '');
  var searchEl = null;
  if (model.needsSearch) {
    searchEl = doc.createElement('input');
    searchEl.type = 'search';
    searchEl.className = 'slicer-sheet-search';
    searchEl.placeholder = 'Suchen, z. B. Waben oder Hilbert';
    searchEl.setAttribute('aria-label', title + ' suchen');
    searchEl.autocomplete = 'off';
    sheet.appendChild(searchEl);
  }
  if (model.unknownCurrent !== null) {
    var warn = doc.createElement('div');
    warn.className = 'slicer-sheet-warn';
    warn.textContent = 'Gespeicherter Wert „' + model.unknownCurrent +
      '“ ist für diese Einstellung nicht gültig – bitte neu wählen.';
    sheet.appendChild(warn);
  }
  var list = doc.createElement('div');
  list.className = 'slicer-sheet-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', title);
  sheet.appendChild(list);
  backdrop.appendChild(sheet);
  doc.body.appendChild(backdrop);
  doc.body.classList.add('slicer-sheet-open');

  var pushed = false;
  var closed = false;
  function onPopState() { close(true); }
  function onKeyDown(e) {
    if (e.key === 'Escape') close(false);
  }
  function close(fromPopState) {
    if (closed) return;
    closed = true;
    slicerSheetState = null;
    window.removeEventListener('popstate', onPopState);
    doc.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    doc.body.classList.remove('slicer-sheet-open');
    /* Eigenen History-Eintrag wieder abbauen, damit die
       Zurück-Taste danach normal in der App zurückgeht.
       Kam das Schließen selbst von Zurück (popstate), ist
       der Eintrag schon weg. */
    /* Kein history.back(): Das riss die Route mit und wirkte
       wie Absturz/Zurück aus der App. __dwHandleBack schließt. */
  }
  slicerSheetState = { close: close };
  /* Zurück-Taste (Android/WebView goBack) schließt das Sheet,
     statt in der App zurückzunavigieren. Auf file:// kann
     pushState in manchen WebViews werfen – dann geht nur
     Abbrechen/Außen-Tippen, das Sheet selbst läuft weiter. */
  pushed = false; /* Zurück schließt über __dwHandleBack */
  doc.addEventListener('keydown', onKeyDown, true);
  cancelBtn.addEventListener('click', function () { close(false); });
  backdrop.addEventListener('click', function (e) {
    if (e.target === backdrop) close(false);
  });

  function renderList(query) {
    var m = slicerSelectModel(options, current, query);
    list.innerHTML = '';
    if (!m.entries.length) {
      var empty = doc.createElement('div');
      empty.className = 'slicer-sheet-empty';
      empty.textContent = 'Kein Eintrag gefunden.';
      list.appendChild(empty);
      return;
    }
    var frag = doc.createDocumentFragment
      ? doc.createDocumentFragment() : list;
    m.entries.forEach(function (entry) {
      var btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'slicer-sheet-option' +
        (entry.selected ? ' selected' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', entry.selected ? 'true' : 'false');
      var label = doc.createElement('span');
      label.className = 'slicer-sheet-option-label';
      label.textContent = entry.label;
      var check = doc.createElement('span');
      check.className = 'slicer-sheet-check';
      check.textContent = entry.selected ? '✓' : '';
      btn.appendChild(label);
      btn.appendChild(check);
      btn.addEventListener('click', function () {
        close(false);
        try { onPick(entry.value); }
        catch (e) { /* Auswahl darf App nie abstürzen lassen */ }
      });
      frag.appendChild(btn);
    });
    if (frag !== list) list.appendChild(frag);
    if (m.truncated) {
      var more = doc.createElement('div');
      more.className = 'slicer-sheet-empty';
      more.textContent = 'Erste 120 von ' + m.total +
        ' – oben suchen zum Eingrenzen.';
      list.appendChild(more);
    }
    var sel = list.querySelector('.slicer-sheet-option.selected');
    if (sel && !query) sel.scrollIntoView({ block: 'center' });
  }
  renderList('');
  if (searchEl) {
    var searchTimer = 0;
    searchEl.addEventListener('input', function () {
      if (searchTimer) clearTimeout(searchTimer);
      /* Entprellt: nicht bei jedem Zeichen 600 Einträge bauen. */
      searchTimer = setTimeout(function () {
        searchTimer = 0; renderList(searchEl.value);
      }, 90);
    });
  }
}

/* Ein natives Select durch Button + Sheet ersetzen. Der Wert
   wird ins native Select zurückgeschrieben und als input- +
   change-Event gemeldet, genau wie beim System-Menü – so
   laufen alle app.js-Handler unverändert weiter. */
function enhanceSlicerSelect(sel) {
  if (!sel || sel.dataset.slicerEnhanced) return;
  var isPrinter = sel.id === 'f-printer';
  /* Alle Selects im Slicer-Formular (auch Modell/Drucker/
     Filament/Qualität) über genau dieses Blatt. */
  /* Drucker-Auswahl: nur die 3 Anycubic-Profile. */
  if (isPrinter && typeof slicerPrinterOptions === 'function') {
    slicerPrinterOptions().forEach(function (o) {
      var exists = Array.prototype.some.call(sel.options, function (op) {
        return op.value === o[0];
      });
      if (!exists) {
        var op = document.createElement('option');
        op.value = o[0];
        op.textContent = o[1];
        sel.appendChild(op);
      }
    });
    /* Echten Wert aus dem App-Zustand nachziehen, sonst
       lügt der Button. */
    if (typeof sliceState === 'function') {
      try {
        var saved = sliceState().printer;
        var known = Array.prototype.some.call(sel.options, function (op) {
          return op.value === saved;
        });
        if (known && sel.value !== saved) sel.value = saved;
      } catch (e) { /* Zustand nicht lesbar: Anzeige wie bisher */ }
    }
  }
  sel.dataset.slicerEnhanced = '1';
  sel.classList.add('slicer-native-select');
  sel.setAttribute('aria-hidden', 'true');
  sel.tabIndex = -1;

  var field = sel.closest ? sel.closest('.field') : null;
  var labelEl = field ? field.querySelector('label') : null;
  var title = labelEl ? labelEl.textContent.replace(/●/g, '').trim() : '';
  if (!title && sel.dataset.key && FIELD_BY_KEY[sel.dataset.key]) {
    title = FIELD_BY_KEY[sel.dataset.key].label;
  }
  if (!title) title = 'Auswahl';

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'slicer-select-btn';
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-label', title);
  var btnLabel = document.createElement('span');
  btnLabel.className = 'slicer-select-btn-label';
  var chevron = document.createElement('span');
  chevron.className = 'slicer-select-chevron';
  chevron.textContent = '▾';
  btn.appendChild(btnLabel);
  btn.appendChild(chevron);
  sel.parentNode.insertBefore(btn, sel.nextSibling);

  function currentOptions() {
    return Array.prototype.map.call(sel.options, function (op) {
      return [op.value, op.textContent];
    });
  }
  function syncLabel() {
    var label = optionLabelFor(currentOptions(), sel.value);
    btnLabel.textContent = label !== null ? label :
      (sel.value ? sel.value + ' (ungültig)' : 'Profilwert');
    btn.classList.toggle('invalid', label === null && !!sel.value);
  }
  syncLabel();
  sel.addEventListener('change', syncLabel);
  sel.addEventListener('input', syncLabel);
  btn.addEventListener('click', function () {
    openSlicerSheet(title, currentOptions(), sel.value, function (value) {
      if (String(sel.value) === String(value)) { syncLabel(); return; }
      sel.value = value;
      syncLabel();
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
}

function enhanceSlicerSelectsIn(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('.slice-form select').forEach(enhanceSlicerSelect);
}

/* app.js rendert die Slicer-Ansicht per innerHTML neu; ein
   Observer hängt die eigene Auswahl an jedes neue Select.
   Er reagiert nur, wenn wirklich ein unbearbeitetes Slicer-
   Select auftaucht (Fortschritts-Updates lösen nichts aus). */
function initSlicerSelectUi() {
  if (typeof document === 'undefined' || !document.body) return;
  enhanceSlicerSelectsIn(document);
  if (typeof MutationObserver === 'undefined') return;
  var observer = new MutationObserver(function (mutations) {
    /* Nur neue Knoten prüfen, nicht das ganze Dokument bei
       jeder Änderung (Hänger-Schutz). */
    for (var i = 0; i < mutations.length; i++) {
      var nodes = mutations[i].addedNodes;
      for (var j = 0; j < nodes.length; j++) {
        var n = nodes[j];
        if (n.nodeType !== 1) continue;
        if (n.matches && n.matches(
            '.slice-form select:not([data-slicer-enhanced])')) {
          enhanceSlicerSelect(n);
        } else if (n.querySelector &&
            n.querySelector(
              '.slice-form select:not([data-slicer-enhanced])')) {
          enhanceSlicerSelectsIn(n);
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

/* Drucker-Auswahl: nur des Nutzers Anycubic-Drucker. Der i3 Mega S
   ist nur Profil (keine Drucker-Ansicht, kein Netzwerk). */
function slicerPrinterOptions() {
  return [['s1', 'Kobra S1 Combo'], ['k3v2', 'Kobra 3 V2'],
    ['i3', 'i3 Mega S']];
}

/* Eigene Slicer-Auswahl aktivieren (nur Browser/WebView;
   in Node-Tests gibt es kein document). Läuft nach dem
   Drucker-Abschnitt, damit slicerPrinterOptions() existiert. */
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSlicerSelectUi);
  } else {
    initSlicerSelectUi();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SLICER_GROUPS: SLICER_GROUPS, SLICER_FIELDS: SLICER_FIELDS,
    FIELD_BY_KEY: FIELD_BY_KEY, FILAMENT_KEYS: FILAMENT_KEYS,
    normalizeValue: normalizeValue, validateValues: validateValues,
    buildOverrides: buildOverrides, countAdapted: countAdapted,
    EXPERT_SECTIONS: EXPERT_SECTIONS,
    EXPERT_GROUP_ORDER: EXPERT_GROUP_ORDER,
    expertCatalog: expertCatalog, expertCounts: expertCounts,
    expertEntry: expertEntry, expertGroups: expertGroups,
    expertDefault: expertDefault, expertOptions: expertOptions,
    expertNormalize: expertNormalize,
    expertSameValue: expertSameValue,
    expertIsStandardKey: expertIsStandardKey,
    emptyExpert: emptyExpert, ensureExpert: ensureExpert,
    buildExpertOverrides: buildExpertOverrides,
    validateExpertValues: validateExpertValues,
    expertChangedCounts: expertChangedCounts,
    expertSearch: expertSearch,
    expertOptionLabel: expertOptionLabel,
    EXPERT_OPTION_LABELS_DE: EXPERT_OPTION_LABELS_DE,
    expertExportObject: expertExportObject,
    parseProfileImport: parseProfileImport,
    PERSONAL_KINDS: PERSONAL_KINDS,
    PERSONAL_KIND_LABELS: PERSONAL_KIND_LABELS,
    personalData: personalData,
    personalProfileList: personalProfileList,
    personalById: personalById,
    personalDefaultSelection: personalDefaultSelection,
    personalNormalizeSelection: personalNormalizeSelection,
    personalResolveSelection: personalResolveSelection,
    personalSameSelection: personalSameSelection,
    personalTarget: personalTarget,
    personalMergedSettings: personalMergedSettings,
    personalBaselinePreset: personalBaselinePreset,
    personalReference: personalReference,
    translateSlicerWarning: translateSlicerWarning,
    estimateCostEur: estimateCostEur,
    SURFACE_PATTERNS: SURFACE_PATTERNS,
    SPARSE_PATTERNS: SPARSE_PATTERNS,
    IRONING_PATTERNS: IRONING_PATTERNS,
    LEGACY_VALUE_ALIASES: LEGACY_VALUE_ALIASES,
    engineAliasValue: engineAliasValue,
    SELECT_SEARCH_MIN: SELECT_SEARCH_MIN,
    filterSelectOptions: filterSelectOptions,
    selectNeedsSearch: selectNeedsSearch,
    optionLabelFor: optionLabelFor,
    slicerSelectModel: slicerSelectModel,
    slicerPrinterOptions: slicerPrinterOptions
  };
}
