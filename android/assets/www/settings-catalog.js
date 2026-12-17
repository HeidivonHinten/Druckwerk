'use strict';
/* Experten-Einstellungskatalog: generiert aus den echten
   Anycubic/Orca-Engine-Profilen. Prozess 300, Filament 116,
   Drucker 109, gesamt 525 Einstellungen. Hauptlabels Deutsch
   (tools/settings-labels-de.json); "en" ist nur Such-Alias,
   angezeigt wird Deutsch + technischer Schlüssel klein. */
var SETTINGS_CATALOG = {
 "process": [
  {
   "key": "accel_to_decel_enable",
   "label": "Beschleunigung zu Verzögerung aktiv",
   "en": "Accel to decel enable",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "accel_to_decel_factor",
   "label": "Faktor Beschleunigung zu Verzögerung",
   "en": "Accel to decel factor",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "alternate_extra_wall",
   "label": "Abwechselnde Zusatzwand",
   "en": "Alternate extra wall",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "bottom_shell_layers",
   "label": "Untere Schichten",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "3"
  },
  {
   "key": "bottom_shell_thickness",
   "label": "Untere Schalendicke (0 = Schichten)",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "bottom_solid_infill_flow_ratio",
   "label": "Fördermenge untere Vollfüllung (Verhältnis)",
   "en": "Bottom solid infill flow ratio",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "bottom_surface_filament_id",
   "label": "Filamentnummer untere Oberfläche",
   "en": "Bottom surface filament id",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "bottom_surface_pattern",
   "label": "Muster untere Oberfläche",
   "group": "Qualität",
   "type": "select",
   "options": [
    "monotonic"
   ],
   "default": "monotonic"
  },
  {
   "key": "bridge_acceleration",
   "label": "Beschleunigung Brücken",
   "en": "Bridge acceleration",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "bridge_angle",
   "label": "Brückenwinkel",
   "en": "Bridge angle",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "bridge_density",
   "label": "Brückendichte",
   "en": "Bridge density",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "bridge_flow",
   "label": "Fördermenge Brücken",
   "en": "Bridge flow",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "bridge_no_support",
   "label": "Brücken ohne Stützen",
   "en": "Bridge no support",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "bridge_speed",
   "label": "Geschwindigkeit Brücken",
   "en": "Brücken",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50"
  },
  {
   "key": "brim_ears_detection_length",
   "label": "Erkennungslänge Randstreifen-Ohren (Brim)",
   "en": "Brim ears detection length",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "brim_ears_max_angle",
   "label": "Größter Winkel Randstreifen-Ohren (Brim)",
   "en": "Brim ears max angle",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "125"
  },
  {
   "key": "brim_object_gap",
   "label": "Abstand Randstreifen zum Objekt (Brim)",
   "en": "Brim-Abstand zum Objekt",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0.1"
  },
  {
   "key": "brim_type",
   "label": "Randstreifen (Brim)",
   "en": "Brim",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "auto_brim",
    "no_brim",
    "outer_only"
   ],
   "default": "auto_brim"
  },
  {
   "key": "brim_width",
   "label": "Breite Randstreifen (Brim)",
   "en": "Brim-Breite",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "counterbore_hole_bridging",
   "label": "Senkbohrungen überbrücken",
   "en": "Counterbore hole bridging",
   "group": "Qualität",
   "type": "select",
   "options": [
    "none"
   ],
   "default": "none"
  },
  {
   "key": "default_acceleration",
   "label": "Beschleunigung Standard",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "1000"
  },
  {
   "key": "default_jerk",
   "label": "Ruck (Standard)",
   "en": "Ruck (Jerk)",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "detect_narrow_internal_solid_infill",
   "label": "Schmale innere Vollfüllung erkennen",
   "en": "Detect narrow internal solid infill",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "detect_overhang_wall",
   "label": "Überhangwand erkennen",
   "en": "Detect overhang wall",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "detect_thin_wall",
   "label": "Dünne Wände erkennen",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "dont_filter_internal_bridges",
   "label": "Innere Brücken nicht filtern",
   "en": "Dont filter internal bridges",
   "group": "Stärke",
   "type": "select",
   "options": [
    "disabled"
   ],
   "default": "disabled"
  },
  {
   "key": "draft_shield",
   "label": "Windschutz",
   "en": "Draft shield",
   "group": "Stützen",
   "type": "select",
   "options": [
    "disabled"
   ],
   "default": "disabled"
  },
  {
   "key": "elefant_foot_compensation",
   "label": "Elefantenfuß-Kompensation",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "elefant_foot_compensation_layers",
   "label": "Elefantenfuß-Kompensation: Schichten",
   "en": "Elefant foot compensation layers",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "enable_arc_fitting",
   "label": "Bogenanpassung aktiv",
   "en": "Enable arc fitting",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "enable_extra_bridge_layer",
   "label": "Zusätzliche Brückenschicht aktiv",
   "en": "Enable extra bridge layer",
   "group": "Stärke",
   "type": "select",
   "options": [
    "disabled"
   ],
   "default": "disabled"
  },
  {
   "key": "enable_overhang_speed",
   "label": "Überhang-Geschwindigkeit aktiv",
   "en": "Enable overhang speed",
   "group": "Geschwindigkeit",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "enable_prime_tower",
   "label": "Reinigungsturm aktiv (Prime Tower)",
   "en": "Enable prime tower",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "enable_support",
   "label": "Stützen erzeugen",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "enforce_support_layers",
   "label": "Stützschichten erzwingen",
   "en": "Enforce support layers",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "ensure_vertical_shell_thickness",
   "label": "Senkrechte Schalendicke sicherstellen",
   "en": "Ensure vertical shell thickness",
   "group": "Stärke",
   "type": "select",
   "options": [
    "ensure_all",
    "ensure_moderate"
   ],
   "default": "ensure_all"
  },
  {
   "key": "exclude_object",
   "label": "Objekt ausschließen",
   "en": "Exclude object",
   "group": "Sonstiges",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "extra_perimeters_on_overhangs",
   "label": "Zusätzliche Wandlinien bei Überhängen",
   "en": "Extra perimeters on overhangs",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "extrusion_rate_smoothing_external_perimeter_only",
   "label": "Förderrate glätten: nur äußere Wandlinie",
   "en": "Extrusion rate smoothing external perimeter only",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "filename_format",
   "label": "Format des Dateinamens",
   "en": "Filename format",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "{if plate_name==\"\" then input_filename_base+\"_plate\" else plate_name endif}{\"(\"+plate_number+\")\"}_{filament_type[initial_tool]}_{layer_height}_{print_time}.gcode",
    "{input_filename_base}_{filament_type[0]}_{layer_height}_{print_time}.gcode",
    "{input_filename_base}_{filament_type[initial_tool]}_{layer_height}_{print_time}.gcode",
    "{input_filename_base}_{filament_type[initial_tool]}_{print_time}.gcode",
    "{timestamp}-{if plate_name==\"\" then input_filename_base+\"_plate\" else plate_name endif}{\"(\"+plate_number+\")\"}_{filament_type[initial_tool]}_{layer_height}_{print_time}.gcode",
    "{input_filename_base}_{filament_type[0]}_{print_time}.gcode"
   ],
   "default": "{input_filename_base}_{filament_type[initial_tool]}_{print_time}.gcode"
  },
  {
   "key": "filter_out_gap_fill",
   "label": "Lückenfüllung herausfiltern",
   "en": "Filter out gap fill",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "flush_into_infill",
   "label": "In die Füllung spülen",
   "en": "Flush into infill",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "flush_into_objects",
   "label": "In Objekte spülen",
   "en": "Flush into objects",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "flush_into_support",
   "label": "In Stützen spülen",
   "en": "Flush into support",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "fuzzy_skin",
   "label": "Raue Oberfläche (Fuzzy Skin)",
   "en": "Fuzzy Skin",
   "group": "Qualität",
   "type": "select",
   "options": [
    "none"
   ],
   "default": "none"
  },
  {
   "key": "fuzzy_skin_first_layer",
   "label": "Raue Oberfläche: erste Schicht (Fuzzy Skin)",
   "en": "Fuzzy skin first layer",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "fuzzy_skin_noise_type",
   "label": "Raue Oberfläche: Rauschtyp (Fuzzy Skin)",
   "en": "Fuzzy skin noise type",
   "group": "Qualität",
   "type": "select",
   "options": [
    "classic"
   ],
   "default": "classic"
  },
  {
   "key": "fuzzy_skin_octaves",
   "label": "Raue Oberfläche: Oktaven (Fuzzy Skin)",
   "en": "Fuzzy skin octaves",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "4"
  },
  {
   "key": "fuzzy_skin_persistence",
   "label": "Raue Oberfläche: Beharrlichkeit (Fuzzy Skin)",
   "en": "Fuzzy skin persistence",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.5"
  },
  {
   "key": "fuzzy_skin_point_distance",
   "label": "Raue Oberfläche: Punktabstand (Fuzzy Skin)",
   "en": "Fuzzy Skin: Punktabstand",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.8"
  },
  {
   "key": "fuzzy_skin_scale",
   "label": "Raue Oberfläche: Maßstab (Fuzzy Skin)",
   "en": "Fuzzy skin scale",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "fuzzy_skin_thickness",
   "label": "Raue Oberfläche: Dicke (Fuzzy Skin)",
   "en": "Fuzzy Skin: Dicke",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.3"
  },
  {
   "key": "gap_fill_target",
   "label": "Lücken füllen: Ziel",
   "en": "Lücken füllen (Gap Fill)",
   "group": "Stärke",
   "type": "select",
   "options": [
    "topbottom"
   ],
   "default": "topbottom"
  },
  {
   "key": "gap_infill_speed",
   "label": "Geschwindigkeit Lückenfüllung",
   "en": "Lückenfüllung",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "30"
  },
  {
   "key": "gcode_add_line_number",
   "label": "G-Code: Zeilennummern hinzufügen",
   "en": "Gcode add line number",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "gcode_comments",
   "label": "G-Code: Kommentare",
   "en": "Gcode comments",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "gcode_label_objects",
   "label": "G-Code: Objekte beschriften",
   "en": "Gcode label objects",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "hole_to_polyhole",
   "label": "Loch als Polygonloch (Polyhole)",
   "en": "Hole to polyhole",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "hole_to_polyhole_threshold",
   "label": "Polygonloch: Schwelle (Polyhole)",
   "en": "Hole to polyhole threshold",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.01"
  },
  {
   "key": "hole_to_polyhole_twisted",
   "label": "Polygonloch: verdreht (Polyhole)",
   "en": "Hole to polyhole twisted",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "independent_support_layer_height",
   "label": "Eigene Schichthöhe für Stützen",
   "en": "Independent support layer height",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "infill_anchor",
   "label": "Verankerung der Füllung",
   "en": "Infill anchor",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "400%"
  },
  {
   "key": "infill_anchor_max",
   "label": "Verankerung der Füllung: höchstens",
   "en": "Infill anchor max",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "20"
  },
  {
   "key": "infill_combination",
   "label": "Füllschichten kombinieren",
   "en": "Infill-Schichten kombinieren",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "infill_combination_max_layer_height",
   "label": "Füllschichten kombinieren: größte Schichthöhe",
   "en": "Infill combination max layer height",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "infill_direction",
   "label": "Richtung der Füllung",
   "en": "Infill-Richtung",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "infill_jerk",
   "label": "Ruck Füllung",
   "en": "Infill jerk",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "infill_wall_overlap",
   "label": "Überlappung Wand/Füllung",
   "en": "Überlappung Wand/Infill",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "25%"
  },
  {
   "key": "initial_layer_acceleration",
   "label": "Beschleunigung erste Schicht",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "500"
  },
  {
   "key": "initial_layer_infill_speed",
   "label": "Erste Schicht: Geschwindigkeit Füllung",
   "en": "Erste Schicht Infill",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "initial_layer_jerk",
   "label": "Erste Schicht: Ruck",
   "en": "Initial layer jerk",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "initial_layer_line_width",
   "label": "Erste Schicht: Linienbreite",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.5"
  },
  {
   "key": "initial_layer_min_bead_width",
   "label": "Erste Schicht: kleinste Raupenbreite",
   "en": "Initial layer min bead width",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "85%"
  },
  {
   "key": "initial_layer_print_height",
   "label": "Erste Schicht: Höhe",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.2"
  },
  {
   "key": "initial_layer_speed",
   "label": "Erste Schicht: Geschwindigkeit",
   "en": "Erste Schicht",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "initial_layer_travel_speed",
   "label": "Erste Schicht: Geschwindigkeit Leerfahrt",
   "en": "Initial layer travel speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "inner_wall_acceleration",
   "label": "Beschleunigung Innenwand",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "900"
  },
  {
   "key": "inner_wall_filament_id",
   "label": "Filamentnummer Innenwand",
   "en": "Inner wall filament id",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "inner_wall_jerk",
   "label": "Ruck Innenwand",
   "en": "Inner wall jerk",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "inner_wall_line_width",
   "label": "Linienbreite Innenwand",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0.45"
  },
  {
   "key": "inner_wall_speed",
   "label": "Geschwindigkeit Innenwand",
   "en": "Innenwand",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "80"
  },
  {
   "key": "interface_shells",
   "label": "Kontaktschalen",
   "en": "Interface shells",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "interlocking_beam",
   "label": "Verzahnungsbalken",
   "en": "Interlocking beam",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "interlocking_beam_layer_count",
   "label": "Verzahnungsbalken: Schichtzahl",
   "en": "Interlocking beam layer count",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "interlocking_beam_width",
   "label": "Verzahnungsbalken: Breite",
   "en": "Interlocking beam width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0.8"
  },
  {
   "key": "interlocking_boundary_avoidance",
   "label": "Verzahnung: Grenze meiden",
   "en": "Interlocking boundary avoidance",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "interlocking_depth",
   "label": "Verzahnungstiefe",
   "en": "Interlocking depth",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "interlocking_orientation",
   "label": "Verzahnung: Ausrichtung",
   "en": "Interlocking orientation",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "22.5"
  },
  {
   "key": "internal_bridge_angle",
   "label": "Innere Brücken: Winkel",
   "en": "Internal bridge angle",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "internal_bridge_density",
   "label": "Innere Brücken: Dichte",
   "en": "Internal bridge density",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "internal_bridge_flow",
   "label": "Innere Brücken: Fördermenge",
   "en": "Internal bridge flow",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "internal_bridge_speed",
   "label": "Innere Brücken: Geschwindigkeit",
   "en": "Internal bridge speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "150%"
  },
  {
   "key": "internal_solid_filament_id",
   "label": "Filamentnummer innere Vollfüllung",
   "en": "Internal solid filament id",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "internal_solid_infill_acceleration",
   "label": "Beschleunigung innere Vollfüllung",
   "en": "Internal solid infill acceleration",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "5000"
  },
  {
   "key": "internal_solid_infill_line_width",
   "label": "Linienbreite innere Vollfüllung",
   "en": "Internal solid infill line width",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0.4"
  },
  {
   "key": "internal_solid_infill_pattern",
   "label": "Muster innere Vollfüllung",
   "en": "Muster Voll-Infill innen",
   "group": "Stärke",
   "type": "select",
   "options": [
    "monotonic",
    "zig-zag"
   ],
   "default": "monotonic"
  },
  {
   "key": "internal_solid_infill_speed",
   "label": "Geschwindigkeit innere Vollfüllung",
   "en": "Voll-Infill innen",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "150"
  },
  {
   "key": "ironing_angle",
   "label": "Bügeln: Winkel (Ironing)",
   "en": "Ironing angle",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "ironing_flow",
   "label": "Bügeln: Fördermenge (Ironing)",
   "en": "Ironing-Flow",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "10%"
  },
  {
   "key": "ironing_inset",
   "label": "Bügeln: Einzug (Ironing)",
   "en": "Ironing inset",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "ironing_pattern",
   "label": "Bügeln: Muster (Ironing)",
   "en": "Ironing-Muster",
   "group": "Qualität",
   "type": "select",
   "options": [
    "zig-zag"
   ],
   "default": "zig-zag"
  },
  {
   "key": "ironing_spacing",
   "label": "Bügeln: Abstand (Ironing)",
   "en": "Ironing-Abstand",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.15"
  },
  {
   "key": "ironing_speed",
   "label": "Bügeln: Geschwindigkeit (Ironing)",
   "en": "Ironing-Geschwindigkeit",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "30"
  },
  {
   "key": "ironing_type",
   "label": "Bügeln: Art (Ironing)",
   "en": "Ironing (Bügeln)",
   "group": "Qualität",
   "type": "select",
   "options": [
    "no ironing"
   ],
   "default": "no ironing"
  },
  {
   "key": "is_infill_first",
   "label": "Füllung vor Wänden drucken",
   "en": "Infill vor Wänden drucken",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "lattice_angle_1",
   "label": "Gitterwinkel 1",
   "en": "Lattice angle 1",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "-45"
  },
  {
   "key": "lattice_angle_2",
   "label": "Gitterwinkel 2",
   "en": "Lattice angle 2",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "layer_height",
   "label": "Schichthöhe",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.2"
  },
  {
   "key": "line_width",
   "label": "Linienbreite (Standard)",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.4"
  },
  {
   "key": "make_overhang_printable",
   "label": "Überhang druckbar machen",
   "en": "Make overhang printable",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "make_overhang_printable_angle",
   "label": "Überhang druckbar machen: Winkel",
   "en": "Make overhang printable angle",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "55"
  },
  {
   "key": "make_overhang_printable_hole_size",
   "label": "Überhang druckbar machen: Lochgröße",
   "en": "Make overhang printable hole size",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "max_bridge_length",
   "label": "Größte Brückenlänge",
   "en": "Max bridge length",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "max_travel_detour_distance",
   "label": "Größter Umweg bei Leerfahrt",
   "en": "Max travel detour distance",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "max_volumetric_extrusion_rate_slope",
   "label": "Größte Änderung der volumetrischen Förderrate",
   "en": "Max volumetric extrusion rate slope",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "max_volumetric_extrusion_rate_slope_segment_length",
   "label": "Segmentlänge für Änderung der volumetrischen Förderrate",
   "en": "Max volumetric extrusion rate slope segment length",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "3"
  },
  {
   "key": "min_bead_width",
   "label": "Kleinste Raupenbreite",
   "en": "Min bead width",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "85%"
  },
  {
   "key": "min_feature_size",
   "label": "Kleinste Merkmalsgröße",
   "en": "Min feature size",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "25%"
  },
  {
   "key": "min_length_factor",
   "label": "Kleinster Längenfaktor",
   "en": "Min length factor",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0.5"
  },
  {
   "key": "min_skirt_length",
   "label": "Kleinste Länge Saumlinie (Skirt)",
   "en": "Min skirt length",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "min_width_top_surface",
   "label": "Kleinste Breite obere Oberfläche",
   "en": "Min width top surface",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "300%"
  },
  {
   "key": "minimum_sparse_infill_area",
   "label": "Mindestfläche für lockere Füllung",
   "en": "Mindestfläche für Infill",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "15"
  },
  {
   "key": "mmu_segmented_region_interlocking_depth",
   "label": "MMU-Bereiche: Verzahnungstiefe",
   "en": "Mmu segmented region interlocking depth",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "mmu_segmented_region_max_width",
   "label": "MMU-Bereiche: größte Breite",
   "en": "Mmu segmented region max width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "notes",
   "label": "Notizen",
   "en": "Notes",
   "group": "Sonstiges",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "only_one_wall_first_layer",
   "label": "Nur eine Wand in erster Schicht",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "only_one_wall_top",
   "label": "Nur eine Wand oben",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "ooze_prevention",
   "label": "Nachlaufen verhindern",
   "en": "Ooze prevention",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "outer_wall_acceleration",
   "label": "Beschleunigung Außenwand",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "700"
  },
  {
   "key": "outer_wall_filament_id",
   "label": "Filamentnummer Außenwand",
   "en": "Outer wall filament id",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "outer_wall_jerk",
   "label": "Ruck Außenwand",
   "en": "Outer wall jerk",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "outer_wall_line_width",
   "label": "Linienbreite Außenwand",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0.4"
  },
  {
   "key": "outer_wall_speed",
   "label": "Geschwindigkeit Außenwand",
   "en": "Außenwand",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "overhang_1_4_speed",
   "label": "Überhang 1/4: Geschwindigkeit",
   "en": "Overhang 1 4 speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "overhang_2_4_speed",
   "label": "Überhang 2/4: Geschwindigkeit",
   "en": "Overhang 2 4 speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50"
  },
  {
   "key": "overhang_3_4_speed",
   "label": "Überhang 3/4: Geschwindigkeit",
   "en": "Overhang 3 4 speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "30"
  },
  {
   "key": "overhang_4_4_speed",
   "label": "Überhang 4/4: Geschwindigkeit",
   "en": "Overhang 4 4 speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "overhang_reverse",
   "label": "Überhang umkehren",
   "en": "Overhang reverse",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "overhang_reverse_internal_only",
   "label": "Überhang umkehren: nur innen",
   "en": "Overhang reverse internal only",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "overhang_reverse_threshold",
   "label": "Überhang umkehren: Schwelle",
   "en": "Overhang reverse threshold",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "post_process",
   "label": "Nachbearbeitungs-Skript",
   "en": "Post process",
   "group": "Sonstiges",
   "type": "list",
   "options": null,
   "default": []
  },
  {
   "key": "precise_outer_wall",
   "label": "Präzise Außenwand",
   "en": "Präzise Wand",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "precise_z_height",
   "label": "Präzise Z-Höhe",
   "en": "Precise z height",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "preheat_steps",
   "label": "Vorheizen: Schritte",
   "en": "Preheat steps",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "preheat_time",
   "label": "Vorheizen: Zeit",
   "en": "Preheat time",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "prime_tower_brim_width",
   "label": "Reinigungsturm: Breite Randstreifen",
   "en": "Prime tower brim width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "prime_tower_extra_rib_length",
   "label": "Reinigungsturm: zusätzliche Rippenlänge",
   "en": "Prime tower extra rib length",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "prime_tower_fillet_wall",
   "label": "Reinigungsturm: abgerundete Wand",
   "en": "Prime tower fillet wall",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "prime_tower_flat_ironing",
   "label": "Reinigungsturm: flach bügeln",
   "en": "Prime tower flat ironing",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "prime_tower_infill_gap",
   "label": "Reinigungsturm: Lücke zur Füllung",
   "en": "Prime tower infill gap",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "150%"
  },
  {
   "key": "prime_tower_max_speed",
   "label": "Reinigungsturm: größte Geschwindigkeit",
   "en": "Prime tower max speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "90"
  },
  {
   "key": "prime_tower_rib_wall",
   "label": "Reinigungsturm: Rippenwand",
   "en": "Prime tower rib wall",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "prime_tower_rib_width",
   "label": "Reinigungsturm: Rippenbreite",
   "en": "Prime tower rib width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "8"
  },
  {
   "key": "prime_tower_skip_points",
   "label": "Reinigungsturm: Punkte überspringen",
   "en": "Prime tower skip points",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "prime_tower_width",
   "label": "Reinigungsturm: Breite",
   "en": "Prime tower width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "60"
  },
  {
   "key": "prime_volume",
   "label": "Vorfördermenge",
   "en": "Prime volume",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "20"
  },
  {
   "key": "print_flow_ratio",
   "label": "Fördermenge Druck gesamt (Verhältnis)",
   "en": "Druck-Flow (gesamt)",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "print_order",
   "label": "Druckreihenfolge",
   "en": "Print order",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "default"
   ],
   "default": "default"
  },
  {
   "key": "print_sequence",
   "label": "Druckablauf",
   "en": "Print sequence",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "by layer"
   ],
   "default": "by layer"
  },
  {
   "key": "raft_contact_distance",
   "label": "Floßbasis: Kontaktabstand (Raft)",
   "en": "Raft contact distance",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.1"
  },
  {
   "key": "raft_expansion",
   "label": "Floßbasis: Erweiterung (Raft)",
   "en": "Raft-Erweiterung",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "1.5"
  },
  {
   "key": "raft_first_layer_density",
   "label": "Floßbasis: Dichte erste Schicht (Raft)",
   "en": "Raft first layer density",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "90%"
  },
  {
   "key": "raft_first_layer_expansion",
   "label": "Floßbasis: Erweiterung erste Schicht (Raft)",
   "en": "Raft first layer expansion",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "raft_layers",
   "label": "Floßbasis: Schichten (Raft)",
   "en": "Raft-Schichten",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "reduce_crossing_wall",
   "label": "Wandkreuzungen verringern",
   "en": "Reduce crossing wall",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "reduce_infill_retraction",
   "label": "Rückzug in der Füllung verringern",
   "en": "Reduce infill retraction",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "resolution",
   "label": "Auflösung",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.012"
  },
  {
   "key": "role_based_wipe_speed",
   "label": "Abstreifgeschwindigkeit nach Rolle",
   "en": "Role based wipe speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "rotate_solid_infill_direction",
   "label": "Richtung Vollfüllung drehen",
   "en": "Rotate solid infill direction",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "scarf_angle_threshold",
   "label": "Schrägnaht: Winkelschwelle (Scarf)",
   "en": "Scarf angle threshold",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "155"
  },
  {
   "key": "scarf_joint_flow_ratio",
   "label": "Schrägnaht: Fördermenge (Verhältnis)",
   "en": "Scarf joint flow ratio",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "scarf_joint_speed",
   "label": "Schrägnaht: Geschwindigkeit",
   "en": "Scarf joint speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "35"
  },
  {
   "key": "scarf_overhang_threshold",
   "label": "Schrägnaht: Überhang-Schwelle",
   "en": "Scarf overhang threshold",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "40%"
  },
  {
   "key": "seam_gap",
   "label": "Nahtlücke",
   "en": "Seam gap",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "10%"
  },
  {
   "key": "seam_position",
   "label": "Nahtposition",
   "group": "Qualität",
   "type": "select",
   "options": [
    "aligned"
   ],
   "default": "aligned"
  },
  {
   "key": "seam_slope_conditional",
   "label": "Nahtneigung: bedingt",
   "en": "Seam slope conditional",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "seam_slope_entire_loop",
   "label": "Nahtneigung: ganze Schleife",
   "en": "Seam slope entire loop",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "seam_slope_inner_walls",
   "label": "Nahtneigung: Innenwände",
   "en": "Seam slope inner walls",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "seam_slope_min_length",
   "label": "Nahtneigung: kleinste Länge",
   "en": "Seam slope min length",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "seam_slope_start_height",
   "label": "Nahtneigung: Starthöhe",
   "en": "Seam slope start height",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "seam_slope_steps",
   "label": "Nahtneigung: Schritte",
   "en": "Seam slope steps",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "seam_slope_type",
   "label": "Nahtneigung: Art",
   "en": "Seam slope type",
   "group": "Qualität",
   "type": "select",
   "options": [
    "none",
    "external",
    "all"
   ],
   "default": "none"
  },
  {
   "key": "single_extruder_multi_material_priming",
   "label": "Ein Extruder, mehrere Materialien: Vorfördern",
   "en": "Single extruder multi material priming",
   "group": "Sonstiges",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "single_loop_draft_shield",
   "label": "Windschutz mit einer Schleife",
   "en": "Single loop draft shield",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "skirt_distance",
   "label": "Saumlinie: Abstand (Skirt)",
   "en": "Skirt-Abstand",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "skirt_height",
   "label": "Saumlinie: Höhe in Schichten (Skirt)",
   "en": "Skirt-Höhe (Schichten)",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "skirt_loops",
   "label": "Saumlinie: Schleifen (Skirt)",
   "en": "Skirt-Schleifen",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "skirt_speed",
   "label": "Saumlinie: Geschwindigkeit (Skirt)",
   "en": "Skirt speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50"
  },
  {
   "key": "skirt_start_angle",
   "label": "Saumlinie: Startwinkel (Skirt)",
   "en": "Skirt start angle",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "-135"
  },
  {
   "key": "skirt_type",
   "label": "Saumlinie: Art (Skirt)",
   "en": "Skirt type",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "combined",
    "perobject"
   ],
   "default": "combined"
  },
  {
   "key": "slice_closing_radius",
   "label": "Schließradius beim Slicen",
   "en": "Slice closing radius",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0.049"
  },
  {
   "key": "slicing_mode",
   "label": "Modus beim Slicen",
   "en": "Slicing mode",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "regular"
   ],
   "default": "regular"
  },
  {
   "key": "slow_down_layers",
   "label": "Schichten verlangsamen",
   "en": "Slow down layers",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "slowdown_for_curled_perimeters",
   "label": "Verlangsamen bei hochgebogenen Wandlinien",
   "en": "Slowdown for curled perimeters",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "small_area_infill_flow_compensation",
   "label": "Fördermengen-Ausgleich bei kleiner Füllfläche",
   "en": "Small area infill flow compensation",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "small_area_infill_flow_compensation_model",
   "label": "Modell für Fördermengen-Ausgleich bei kleiner Füllfläche",
   "en": "Small area infill flow compensation model",
   "group": "Stärke",
   "type": "list",
   "options": null,
   "default": [
    "0,0",
    "\n0.2,0.4444",
    "\n0.4,0.6145",
    "\n0.6,0.7059",
    "\n0.8,0.7619",
    "\n1.5,0.8571",
    "\n2,0.8889",
    "\n3,0.9231",
    "\n5,0.9520",
    "\n10,1"
   ]
  },
  {
   "key": "small_perimeter_speed",
   "label": "Geschwindigkeit kleine Wandlinien",
   "en": "Small perimeter speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "small_perimeter_threshold",
   "label": "Schwelle kleine Wandlinien",
   "en": "Small perimeter threshold",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "smooth_speed_discontinuity_area",
   "label": "Fläche für geglättete Geschwindigkeitswechsel",
   "en": "Smooth speed discontinuity area",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "solid_infill_direction",
   "label": "Richtung Vollfüllung",
   "en": "Solid infill direction",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "solid_infill_filament",
   "label": "Filament Vollfüllung",
   "en": "Solid infill filament",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "solid_infill_rotate_template",
   "label": "Vorlage Vollfüllung drehen",
   "en": "Solid infill rotate template",
   "group": "Stärke",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "sparse_infill_acceleration",
   "label": "Beschleunigung lockere Füllung",
   "en": "Beschleunigung Infill",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "sparse_infill_density",
   "label": "Dichte lockere Füllung",
   "en": "Infill-Dichte",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "15%"
  },
  {
   "key": "sparse_infill_filament",
   "label": "Filament lockere Füllung",
   "en": "Sparse infill filament",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "sparse_infill_filament_id",
   "label": "Filamentnummer lockere Füllung",
   "en": "Sparse infill filament id",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "sparse_infill_line_width",
   "label": "Linienbreite lockere Füllung",
   "en": "Linienbreite Infill",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0.45"
  },
  {
   "key": "sparse_infill_pattern",
   "label": "Muster lockere Füllung",
   "en": "Infill-Muster",
   "group": "Stärke",
   "type": "select",
   "options": [
    "3dhoneycomb",
    "crosshatch",
    "grid",
    "gyroid"
   ],
   "default": "crosshatch"
  },
  {
   "key": "sparse_infill_speed",
   "label": "Geschwindigkeit lockere Füllung",
   "en": "Infill",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "150"
  },
  {
   "key": "spiral_finishing_flow_ratio",
   "label": "Spiralvase: Fördermenge Abschluss (Verhältnis)",
   "en": "Spiral finishing flow ratio",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "spiral_mode",
   "label": "Spiralvase-Modus",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "spiral_mode_max_xy_smoothing",
   "label": "Spiralvase: größte XY-Glättung",
   "en": "Spiral mode max xy smoothing",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "200%"
  },
  {
   "key": "spiral_mode_smooth",
   "label": "Spiralvase: glätten",
   "en": "Spiral mode smooth",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "spiral_starting_flow_ratio",
   "label": "Spiralvase: Fördermenge Start (Verhältnis)",
   "en": "Spiral starting flow ratio",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "staggered_inner_seams",
   "label": "Versetzte innere Nähte",
   "en": "Staggered inner seams",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "standby_temperature_delta",
   "label": "Bereitschaft: Temperaturunterschied",
   "en": "Standby temperature delta",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "-5"
  },
  {
   "key": "support_angle",
   "label": "Stützen: Winkel",
   "en": "Support angle",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_base_pattern",
   "label": "Stützen: Grundmuster",
   "en": "Support base pattern",
   "group": "Stützen",
   "type": "select",
   "options": [
    "default",
    "rectilinear"
   ],
   "default": "rectilinear"
  },
  {
   "key": "support_base_pattern_spacing",
   "label": "Stützen: Abstand Grundmuster",
   "en": "Support base pattern spacing",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "2.5"
  },
  {
   "key": "support_bottom_interface_spacing",
   "label": "Stützen: Abstand Kontaktfläche unten",
   "en": "Support bottom interface spacing",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.5"
  },
  {
   "key": "support_bottom_z_distance",
   "label": "Z-Abstand unten",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.2"
  },
  {
   "key": "support_critical_regions_only",
   "label": "Stützen nur in kritischen Bereichen",
   "en": "Support critical regions only",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_expansion",
   "label": "Stützen: Erweiterung",
   "en": "Support expansion",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_filament",
   "label": "Filament Stützen",
   "en": "Support filament",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_interface_bottom_layers",
   "label": "Schnittstelle unten: Schichten (-1 = auto)",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "support_interface_filament",
   "label": "Filament Kontaktfläche der Stützen",
   "en": "Support interface filament",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_interface_loop_pattern",
   "label": "Kontaktfläche der Stützen: Schleifenmuster",
   "en": "Support interface loop pattern",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_interface_not_for_body",
   "label": "Kontaktfläche der Stützen nicht für den Körper",
   "en": "Support interface not for body",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "support_interface_pattern",
   "label": "Schnittstelle: Muster",
   "group": "Stützen",
   "type": "select",
   "options": [
    "auto"
   ],
   "default": "auto"
  },
  {
   "key": "support_interface_spacing",
   "label": "Schnittstelle: Abstand",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.5"
  },
  {
   "key": "support_interface_speed",
   "label": "Geschwindigkeit Kontaktfläche der Stützen",
   "en": "Stütz-Schnittstelle",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "80"
  },
  {
   "key": "support_interface_top_layers",
   "label": "Schnittstelle oben: Schichten",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "support_line_width",
   "label": "Linienbreite Stützen",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.4"
  },
  {
   "key": "support_object_first_layer_gap",
   "label": "Stützen: Lücke zur ersten Objektschicht",
   "en": "Support object first layer gap",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.2"
  },
  {
   "key": "support_object_xy_distance",
   "label": "XY-Abstand zum Objekt",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.35"
  },
  {
   "key": "support_on_build_plate_only",
   "label": "Stützen nur auf dem Bett",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_remove_small_overhang",
   "label": "Kleine Überhänge bei Stützen entfernen",
   "en": "Support remove small overhang",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "support_speed",
   "label": "Geschwindigkeit Stützen",
   "en": "Stützen",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "150"
  },
  {
   "key": "support_style",
   "label": "Stützen-Stil",
   "group": "Stützen",
   "type": "select",
   "options": [
    "default",
    "grid"
   ],
   "default": "default"
  },
  {
   "key": "support_threshold_angle",
   "label": "Überhang-Schwelle (0 = auto)",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "30"
  },
  {
   "key": "support_threshold_overlap",
   "label": "Stützen: Schwellen-Überlappung",
   "en": "Support threshold overlap",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "support_top_z_distance",
   "label": "Z-Abstand oben",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.2"
  },
  {
   "key": "support_type",
   "label": "Stützen-Typ",
   "group": "Stützen",
   "type": "select",
   "options": [
    "normal(auto)",
    "tree(auto)"
   ],
   "default": "normal(auto)"
  },
  {
   "key": "thick_bridges",
   "label": "Dicke Brücken",
   "en": "Thick bridges",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "thick_internal_bridges",
   "label": "Dicke innere Brücken",
   "en": "Thick internal bridges",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "timelapse_type",
   "label": "Zeitraffer: Art",
   "en": "Timelapse type",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "top_bottom_infill_wall_overlap",
   "label": "Überlappung Oberfläche/Wand",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "25%"
  },
  {
   "key": "top_shell_layers",
   "label": "Obere Schichten",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "4"
  },
  {
   "key": "top_shell_thickness",
   "label": "Obere Schalendicke (0 = Schichten)",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0.8"
  },
  {
   "key": "top_solid_infill_flow_ratio",
   "label": "Fördermenge obere Vollfüllung (Verhältnis)",
   "en": "Top solid infill flow ratio",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0.97"
  },
  {
   "key": "top_surface_acceleration",
   "label": "Beschleunigung Oberfläche",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "800"
  },
  {
   "key": "top_surface_filament_id",
   "label": "Filamentnummer obere Oberfläche",
   "en": "Top surface filament id",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "top_surface_jerk",
   "label": "Ruck obere Oberfläche",
   "en": "Top surface jerk",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "top_surface_line_width",
   "label": "Linienbreite Oberfläche",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.4"
  },
  {
   "key": "top_surface_pattern",
   "label": "Muster obere Oberfläche",
   "group": "Qualität",
   "type": "select",
   "options": [
    "monotonic",
    "monotonicline"
   ],
   "default": "monotonicline"
  },
  {
   "key": "top_surface_speed",
   "label": "Geschwindigkeit obere Oberfläche",
   "en": "Obere Oberfläche",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50"
  },
  {
   "key": "travel_acceleration",
   "label": "Beschleunigung Leerfahrt",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "1000"
  },
  {
   "key": "travel_jerk",
   "label": "Ruck Leerfahrt",
   "en": "Travel jerk",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "travel_speed",
   "label": "Geschwindigkeit Leerfahrt",
   "en": "Leerfahrt",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "200"
  },
  {
   "key": "travel_speed_z",
   "label": "Geschwindigkeit Leerfahrt Z",
   "en": "Travel speed z",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "tree_support_adaptive_layer_height",
   "label": "Baumstützen: angepasste Schichthöhe",
   "en": "Tree support adaptive layer height",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "tree_support_angle_slow",
   "label": "Baumstützen: langsamer Winkel",
   "en": "Tree support angle slow",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "25"
  },
  {
   "key": "tree_support_auto_brim",
   "label": "Baumstützen: Randstreifen automatisch",
   "en": "Tree support auto brim",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "tree_support_branch_angle",
   "label": "Baumstützen: Astwinkel",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "30"
  },
  {
   "key": "tree_support_branch_angle_organic",
   "label": "Baumstützen: Astwinkel organisch",
   "en": "Tree support branch angle organic",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "40"
  },
  {
   "key": "tree_support_branch_diameter",
   "label": "Baumstützen: Astdurchmesser",
   "en": "Tree support branch diameter",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "tree_support_branch_diameter_angle",
   "label": "Baumstützen: Winkel Astdurchmesser",
   "en": "Tree support branch diameter angle",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "tree_support_branch_diameter_double_wall",
   "label": "Baumstützen: Astdurchmesser Doppelwand",
   "en": "Tree support branch diameter double wall",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "3"
  },
  {
   "key": "tree_support_branch_diameter_organic",
   "label": "Baumstützen: Astdurchmesser organisch",
   "en": "Tree support branch diameter organic",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "tree_support_branch_distance",
   "label": "Baumstützen: Astabstand",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "tree_support_branch_distance_organic",
   "label": "Baumstützen: Astabstand organisch",
   "en": "Tree support branch distance organic",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "tree_support_brim_width",
   "label": "Baumstützen: Breite Randstreifen",
   "en": "Tree support brim width",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "3"
  },
  {
   "key": "tree_support_tip_diameter",
   "label": "Baumstützen: Spitzendurchmesser",
   "en": "Tree support tip diameter",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.8"
  },
  {
   "key": "tree_support_top_rate",
   "label": "Baumstützen: Anteil oben",
   "en": "Tree support top rate",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "30%"
  },
  {
   "key": "tree_support_wall_count",
   "label": "Baumstützen: Wände",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "wall_direction",
   "label": "Wandrichtung",
   "en": "Wall direction",
   "group": "Stärke",
   "type": "select",
   "options": [
    "auto",
    "ccw",
    "cw"
   ],
   "default": "auto"
  },
  {
   "key": "wall_distribution_count",
   "label": "Anzahl Wandverteilung",
   "en": "Wall distribution count",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "wall_filament",
   "label": "Filament Wände",
   "en": "Wall filament",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "wall_generator",
   "label": "Wandgenerator",
   "group": "Stärke",
   "type": "select",
   "options": [
    "classic"
   ],
   "default": "classic"
  },
  {
   "key": "wall_infill_order",
   "label": "Reihenfolge Wand/Füllung",
   "en": "Wall infill order",
   "group": "Stärke",
   "type": "select",
   "options": [
    "inner wall/outer wall/infill"
   ],
   "default": "inner wall/outer wall/infill"
  },
  {
   "key": "wall_loops",
   "label": "Wände",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "3"
  },
  {
   "key": "wall_sequence",
   "label": "Wandreihenfolge",
   "group": "Stärke",
   "type": "select",
   "options": [
    "inner wall/outer wall",
    "outer wall/inner wall"
   ],
   "default": "outer wall/inner wall"
  },
  {
   "key": "wall_transition_angle",
   "label": "Wandübergang: Winkel",
   "en": "Wall transition angle",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "wall_transition_filter_deviation",
   "label": "Wandübergang: Filterabweichung",
   "en": "Wall transition filter deviation",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "25%"
  },
  {
   "key": "wall_transition_length",
   "label": "Wandübergang: Länge",
   "en": "Wall transition length",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "wipe_before_external_loop",
   "label": "Abstreifen vor äußerer Schleife",
   "en": "Wipe before external loop",
   "group": "Sonstiges",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_on_loops",
   "label": "Abstreifen auf Schleifen",
   "en": "Wipe on loops",
   "group": "Sonstiges",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_speed",
   "label": "Abstreifgeschwindigkeit",
   "en": "Wipe speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "80%"
  },
  {
   "key": "wipe_tower_bridging",
   "label": "Abstreifturm: Überbrückung",
   "en": "Wipe tower bridging",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "wipe_tower_cone_angle",
   "label": "Abstreifturm: Kegelwinkel",
   "en": "Wipe tower cone angle",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "15"
  },
  {
   "key": "wipe_tower_extra_flow",
   "label": "Abstreifturm: zusätzliche Fördermenge",
   "en": "Wipe tower extra flow",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "wipe_tower_extra_spacing",
   "label": "Abstreifturm: zusätzlicher Abstand",
   "en": "Wipe tower extra spacing",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "120%"
  },
  {
   "key": "wipe_tower_extruder",
   "label": "Abstreifturm: Extruder",
   "en": "Wipe tower extruder",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_tower_filament",
   "label": "Abstreifturm: Filament",
   "en": "Wipe tower filament",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_tower_max_purge_speed",
   "label": "Abstreifturm: größte Spülgeschwindigkeit",
   "en": "Wipe tower max purge speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "90"
  },
  {
   "key": "wipe_tower_no_sparse_layers",
   "label": "Abstreifturm: keine lockeren Schichten",
   "en": "Wipe tower no sparse layers",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_tower_rotation_angle",
   "label": "Abstreifturm: Drehwinkel",
   "en": "Wipe tower rotation angle",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wiping_volumes_extruders",
   "label": "Abstreifmengen der Extruder",
   "en": "Wiping volumes extruders",
   "group": "Sonstiges",
   "type": "list",
   "options": null,
   "default": [
    "70",
    "70",
    "70",
    "70",
    "70",
    "70",
    "70",
    "70",
    "70",
    "70"
   ]
  },
  {
   "key": "xy_contour_compensation",
   "label": "XY-Kompensation Kontur",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "xy_hole_compensation",
   "label": "XY-Kompensation Löcher",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  }
 ],
 "filament": [
  {
   "key": "activate_air_filtration",
   "label": "Luftfilterung aktiv",
   "en": "Activate air filtration",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "activate_chamber_temp_control",
   "label": "Kammer-Temperaturregelung aktiv",
   "en": "Activate chamber temp control",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "adaptive_pressure_advance",
   "label": "Adaptiver Druckvorlauf (Pressure Advance)",
   "en": "Adaptive pressure advance",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "adaptive_pressure_advance_bridges",
   "label": "Adaptiver Druckvorlauf: Brücken",
   "en": "Adaptive pressure advance bridges",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "adaptive_pressure_advance_model",
   "label": "Adaptiver Druckvorlauf: Modell",
   "en": "Adaptive pressure advance model",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "0,0,0\n0,0,0"
   ]
  },
  {
   "key": "adaptive_pressure_advance_overhangs",
   "label": "Adaptiver Druckvorlauf: Überhänge",
   "en": "Adaptive pressure advance overhangs",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "additional_cooling_fan_speed",
   "label": "Zusätzliche Lüftergeschwindigkeit",
   "en": "Additional cooling fan speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "bed_type",
   "label": "Bettart",
   "en": "Bed type",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "Cool Plate"
   ]
  },
  {
   "key": "chamber_temperature",
   "label": "Kammertemperatur",
   "en": "Chamber temperature",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "close_fan_the_first_x_layers",
   "label": "Lüfter aus für erste Schichten",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "3"
   ]
  },
  {
   "key": "complete_print_exhaust_fan_speed",
   "label": "Abluftlüfter nach Druckende: Geschwindigkeit",
   "en": "Complete print exhaust fan speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "70"
   ]
  },
  {
   "key": "cool_plate_temp",
   "label": "Bett: kalte Platte (Cool Plate)",
   "en": "Bett Cool Plate",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "cool_plate_temp_initial_layer",
   "label": "Bett erste Schicht: kalte Platte (Cool Plate)",
   "en": "Cool plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "default_filament_colour",
   "label": "Standardfarbe Filament",
   "en": "Default filament colour",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    ""
   ]
  },
  {
   "key": "dont_slow_down_outer_wall",
   "label": "Außenwand nicht verlangsamen",
   "en": "Dont slow down outer wall",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "during_print_exhaust_fan_speed",
   "label": "Abluftlüfter während des Drucks: Geschwindigkeit",
   "en": "During print exhaust fan speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "70"
   ]
  },
  {
   "key": "enable_overhang_bridge_fan",
   "label": "Brückenlüfter aktiv",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "enable_pressure_advance",
   "label": "Druckvorlauf aktiv (Pressure Advance)",
   "en": "Pressure Advance aktiv",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "eng_plate_temp",
   "label": "Bett: technische Platte (Engineering Plate)",
   "en": "Eng plate temp",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "eng_plate_temp_initial_layer",
   "label": "Bett erste Schicht: technische Platte",
   "en": "Eng plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "fan_cooling_layer_time",
   "label": "Lüfter: Kühlzeit je Schicht",
   "en": "Fan cooling layer time",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "fan_cooling_layer_time_BRASS",
   "label": "Lüfter: Kühlzeit je Schicht (Messingdüse)",
   "en": "Fan cooling layer time brass",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "30"
   ]
  },
  {
   "key": "fan_cooling_layer_time_HS",
   "label": "Lüfter: Kühlzeit je Schicht (HS-Düse)",
   "en": "Fan cooling layer time hs",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "30"
   ]
  },
  {
   "key": "fan_max_speed",
   "label": "Bauteillüfter: höchstens",
   "en": "Bauteillüfter max",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "100"
   ]
  },
  {
   "key": "fan_max_speed_BRASS",
   "label": "Bauteillüfter: höchstens (Messingdüse)",
   "en": "Fan max speed brass",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "fan_max_speed_HS",
   "label": "Bauteillüfter: höchstens (HS-Düse)",
   "en": "Fan max speed hs",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "fan_min_speed",
   "label": "Bauteillüfter: mindestens",
   "en": "Bauteillüfter min",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "35"
   ]
  },
  {
   "key": "fan_min_speed_BRASS",
   "label": "Bauteillüfter: mindestens (Messingdüse)",
   "en": "Fan min speed brass",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "40"
   ]
  },
  {
   "key": "fan_min_speed_HS",
   "label": "Bauteillüfter: mindestens (HS-Düse)",
   "en": "Fan min speed hs",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "40"
   ]
  },
  {
   "key": "fan_p2_after_x_layers",
   "label": "Lüfter P2 nach X Schichten",
   "en": "Fan p2 after x layers",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "fan_p2_before_x_layers",
   "label": "Lüfter P2 vor X Schichten",
   "en": "Fan p2 before x layers",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "fan_p2_speed_before_x_layers",
   "label": "Lüfter P2: Geschwindigkeit vor X Schichten",
   "en": "Fan p2 speed before x layers",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "50"
   ]
  },
  {
   "key": "fan_speed_after_x_layers",
   "label": "Lüftergeschwindigkeit nach X Schichten",
   "en": "Fan speed after x layers",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_adhesiveness_category",
   "label": "Filament: Haftungskategorie",
   "en": "Filament adhesiveness category",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "200"
   ]
  },
  {
   "key": "filament_change_length",
   "label": "Filamentwechsel: Länge",
   "en": "Filament change length",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "10"
   ]
  },
  {
   "key": "filament_cooling_final_speed",
   "label": "Filamentkühlung: Endgeschwindigkeit",
   "en": "Filament cooling final speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_cooling_initial_speed",
   "label": "Filamentkühlung: Startgeschwindigkeit",
   "en": "Filament cooling initial speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_cooling_moves",
   "label": "Filamentkühlung: Bewegungen",
   "en": "Filament cooling moves",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_cost",
   "label": "Filamentkosten",
   "en": "Filament cost",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_density",
   "label": "Filament-Dichte",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_deretraction_speed",
   "label": "Wiedervorschub: Geschwindigkeit",
   "en": "Filament deretraction speed",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_diameter",
   "label": "Filament-Durchmesser",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "1.75"
   ]
  },
  {
   "key": "filament_end_gcode",
   "label": "Filament-End-G-Code",
   "group": "G-Code",
   "type": "list",
   "options": null,
   "default": [
    "; filament end gcode \n"
   ]
  },
  {
   "key": "filament_flow_ratio",
   "label": "Fördermenge (Verhältnis)",
   "en": "Flow-Verhältnis",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "filament_flush_temp",
   "label": "Filament spülen: Temperatur",
   "en": "Filament flush temp",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_flush_volumetric_speed",
   "label": "Filament spülen: volumetrische Geschwindigkeit",
   "en": "Filament flush volumetric speed",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_is_support",
   "label": "Filament ist Stützmaterial",
   "en": "Filament is support",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_loading_speed",
   "label": "Filament laden: Geschwindigkeit",
   "en": "Filament loading speed",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_loading_speed_start",
   "label": "Filament laden: Startgeschwindigkeit",
   "en": "Filament loading speed start",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_long_retractions_when_cut",
   "label": "Lange Rückzüge beim Schneiden",
   "en": "Filament long retractions when cut",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_max_volumetric_speed",
   "label": "Größte volumetrische Geschwindigkeit",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "12"
   ]
  },
  {
   "key": "filament_minimal_purge_on_wipe_tower",
   "label": "Kleinste Spülmenge am Abstreifturm",
   "en": "Filament minimal purge on wipe tower",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "15"
   ]
  },
  {
   "key": "filament_multitool_ramming",
   "label": "Mehrere Werkzeuge: Verdichten",
   "en": "Filament multitool ramming",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_multitool_ramming_flow",
   "label": "Mehrere Werkzeuge: Fördermenge Verdichten",
   "en": "Filament multitool ramming flow",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_multitool_ramming_volume",
   "label": "Mehrere Werkzeuge: Menge Verdichten",
   "en": "Filament multitool ramming volume",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_notes",
   "label": "Filament-Notizen",
   "en": "Filament notes",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    ""
   ]
  },
  {
   "key": "filament_prime_volume",
   "label": "Filament: Vorfördermenge",
   "en": "Filament prime volume",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "45"
   ]
  },
  {
   "key": "filament_ramming_parameters",
   "label": "Verdichten: Parameter",
   "en": "Filament ramming parameters",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "120 100 6.6 6.8 7.2 7.6 7.9 8.2 8.7 9.4 9.9 10.0| 0.05 6.6 0.45 6.8 0.95 7.8 1.45 8.3 1.95 9.7 2.45 10 2.95 7.6 3.45 7.6 3.95 7.6 4.45 7.6 4.95 7.6"
   ]
  },
  {
   "key": "filament_ramming_volumetric_speed",
   "label": "Verdichten: volumetrische Geschwindigkeit",
   "en": "Filament ramming volumetric speed",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "-1"
   ]
  },
  {
   "key": "filament_retract_before_wipe",
   "label": "Rückzug vor dem Abstreifen",
   "en": "Filament retract before wipe",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_lift_above",
   "label": "Rückzug mit Anheben: oberhalb",
   "en": "Filament retract lift above",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_lift_below",
   "label": "Rückzug mit Anheben: unterhalb",
   "en": "Filament retract lift below",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_lift_enforce",
   "label": "Rückzug mit Anheben erzwingen",
   "en": "Filament retract lift enforce",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_restart_extra",
   "label": "Rückzug: zusätzlicher Neustart-Vorschub",
   "en": "Filament retract restart extra",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_when_changing_layer",
   "label": "Rückzug beim Schichtwechsel",
   "en": "Filament retract when changing layer",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retraction_distances_when_cut",
   "label": "Rückzugsstrecken beim Schneiden",
   "en": "Filament retraction distances when cut",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retraction_length",
   "label": "Rückzug: Länge",
   "en": "Retraction-Länge",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retraction_minimum_travel",
   "label": "Rückzug: kleinste Leerfahrt",
   "en": "Filament retraction minimum travel",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retraction_speed",
   "label": "Rückzug: Geschwindigkeit",
   "en": "Retraction-Geschwindigkeit",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_shrink",
   "label": "Schrumpfung (100 % = keine)",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "100%"
   ]
  },
  {
   "key": "filament_shrinkage_compensation_z",
   "label": "Schrumpfungsausgleich Z",
   "en": "Filament shrinkage compensation z",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "100%"
   ]
  },
  {
   "key": "filament_soluble",
   "label": "Filament löslich",
   "en": "Filament soluble",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_stamping_distance",
   "label": "Aufdrücken: Abstand",
   "en": "Filament stamping distance",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_stamping_loading_speed",
   "label": "Aufdrücken beim Laden: Geschwindigkeit",
   "en": "Filament stamping loading speed",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_start_gcode",
   "label": "Filament-Start-G-Code",
   "group": "G-Code",
   "type": "list",
   "options": null,
   "default": [
    "; Filament gcode\n"
   ]
  },
  {
   "key": "filament_toolchange_delay",
   "label": "Werkzeugwechsel: Verzögerung",
   "en": "Filament toolchange delay",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_type",
   "label": "Filamenttyp",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "PLA"
   ]
  },
  {
   "key": "filament_unloading_speed",
   "label": "Filament entladen: Geschwindigkeit",
   "en": "Filament unloading speed",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_unloading_speed_start",
   "label": "Filament entladen: Startgeschwindigkeit",
   "en": "Filament unloading speed start",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_vendor",
   "label": "Filament-Hersteller",
   "en": "Filament vendor",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "Generic"
   ]
  },
  {
   "key": "filament_wipe",
   "label": "Abstreifen",
   "en": "Filament wipe",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_wipe_distance",
   "label": "Abstreifen: Abstand",
   "en": "Filament wipe distance",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_z_hop",
   "label": "Z-Anhebung (leer = Druckerprofil)",
   "en": "Z-Hop (leer = Druckerprofil)",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_z_hop_types",
   "label": "Z-Anhebung: Arten",
   "en": "Filament z hop types",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "full_fan_speed_layer",
   "label": "Volle Lüfterdrehzahl ab Schicht (0 = auto)",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "hot_plate_temp",
   "label": "Betttemperatur (heiße Platte/PEI)",
   "en": "Betttemperatur (PEI)",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "hot_plate_temp_initial_layer",
   "label": "Bett erste Schicht (heiße Platte/PEI)",
   "en": "Bett erste Schicht",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "idle_temperature",
   "label": "Temperatur im Leerlauf",
   "en": "Idle temperature",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "internal_bridge_fan_speed",
   "label": "Lüfter innere Brücken: Geschwindigkeit",
   "en": "Internal bridge fan speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "-1"
   ]
  },
  {
   "key": "nozzle_temperature",
   "label": "Düsentemperatur",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "200"
   ]
  },
  {
   "key": "nozzle_temperature_BRASS",
   "label": "Düsentemperatur (Messingdüse)",
   "en": "Nozzle temperature brass",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "270"
   ]
  },
  {
   "key": "nozzle_temperature_HS",
   "label": "Düsentemperatur (HS-Düse)",
   "en": "Nozzle temperature hs",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "270"
   ]
  },
  {
   "key": "nozzle_temperature_initial_layer",
   "label": "Düse erste Schicht",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "200"
   ]
  },
  {
   "key": "nozzle_temperature_initial_layer_BRASS",
   "label": "Düse erste Schicht (Messingdüse)",
   "en": "Nozzle temperature initial layer brass",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "270"
   ]
  },
  {
   "key": "nozzle_temperature_initial_layer_HS",
   "label": "Düse erste Schicht (HS-Düse)",
   "en": "Nozzle temperature initial layer hs",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "270"
   ]
  },
  {
   "key": "nozzle_temperature_range_high",
   "label": "Düsentemperatur: oberer Bereich",
   "en": "Nozzle temperature range high",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "260"
   ]
  },
  {
   "key": "nozzle_temperature_range_low",
   "label": "Düsentemperatur: unterer Bereich",
   "en": "Nozzle temperature range low",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "220"
   ]
  },
  {
   "key": "overhang_fan_speed",
   "label": "Lüfter bei Überhängen/Brücken",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "100"
   ]
  },
  {
   "key": "overhang_fan_threshold",
   "label": "Lüfter bei Überhängen: Schwelle",
   "en": "Overhang fan threshold",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "95%"
   ]
  },
  {
   "key": "pellet_flow_coefficient",
   "label": "Granulat: Förderkoeffizient",
   "en": "Pellet flow coefficient",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "0.4157"
   ]
  },
  {
   "key": "pressure_advance",
   "label": "Druckvorlauf (Pressure Advance)",
   "en": "Pressure Advance",
   "group": "Fördermenge & Druckvorlauf",
   "type": "list",
   "options": null,
   "default": [
    "0.056"
   ]
  },
  {
   "key": "reduce_fan_stop_start_freq",
   "label": "Lüfter: Stopp-Start-Häufigkeit verringern",
   "en": "Reduce fan stop start freq",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "required_nozzle_HRC",
   "label": "Nötige Düsenhärte (HRC)",
   "en": "Required nozzle hrc",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "3"
   ]
  },
  {
   "key": "slow_down_for_layer_cooling",
   "label": "Für Schichtkühlung verlangsamen",
   "en": "Slow down for layer cooling",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "slow_down_layer_time",
   "label": "Mindest-Schichtzeit",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "8"
   ]
  },
  {
   "key": "slow_down_layer_time_BRASS",
   "label": "Mindest-Schichtzeit (Messingdüse)",
   "en": "Slow down layer time brass",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "12"
   ]
  },
  {
   "key": "slow_down_layer_time_HS",
   "label": "Mindest-Schichtzeit (HS-Düse)",
   "en": "Slow down layer time hs",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "6"
   ]
  },
  {
   "key": "slow_down_min_speed",
   "label": "Mindestgeschwindigkeit beim Verlangsamen",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "10"
   ]
  },
  {
   "key": "supertack_plate_temp",
   "label": "Bett: stark haftende Platte (Supertack)",
   "en": "Supertack plate temp",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "35"
   ]
  },
  {
   "key": "supertack_plate_temp_initial_layer",
   "label": "Bett erste Schicht: stark haftende Platte (Supertack)",
   "en": "Supertack plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "35"
   ]
  },
  {
   "key": "support_material_interface_fan_speed",
   "label": "Lüfter Kontaktfläche Stützmaterial: Geschwindigkeit",
   "en": "Support material interface fan speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "-1"
   ]
  },
  {
   "key": "temperature_vitrification",
   "label": "Glasübergangstemperatur",
   "en": "Temperature vitrification",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "100"
   ]
  },
  {
   "key": "textured_cool_plate_temp",
   "label": "Bett: strukturierte kalte Platte",
   "en": "Textured cool plate temp",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "40"
   ]
  },
  {
   "key": "textured_cool_plate_temp_initial_layer",
   "label": "Bett erste Schicht: strukturierte kalte Platte",
   "en": "Textured cool plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "40"
   ]
  },
  {
   "key": "textured_plate_temp",
   "label": "Bett: strukturierte PEI-Platte",
   "en": "Bett Textured PEI",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "70"
   ]
  },
  {
   "key": "textured_plate_temp_initial_layer",
   "label": "Bett erste Schicht: strukturierte PEI-Platte",
   "en": "Textured plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "70"
   ]
  }
 ],
 "machine": [
  {
   "key": "adaptive_bed_mesh_margin",
   "label": "Bett-Raster angepasst: Rand (Bed Mesh)",
   "en": "Adaptive bed mesh margin",
   "group": "Bauraum & Düse",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "auxiliary_fan",
   "label": "Zusatzlüfter",
   "en": "Auxiliary fan",
   "group": "Lüfter",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "bbl_use_printhost",
   "label": "Druckserver verwenden (BBL)",
   "en": "Bbl use printhost",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "bed_exclude_area",
   "label": "Bett: ausgeschlossener Bereich",
   "en": "Bed exclude area",
   "group": "Bauraum & Düse",
   "type": "list",
   "options": null,
   "default": []
  },
  {
   "key": "bed_mesh_max",
   "label": "Bett-Raster: größter Wert (Bed Mesh)",
   "en": "Bed mesh max",
   "group": "Bauraum & Düse",
   "type": "select",
   "options": [
    "0,0",
    "99999,99999"
   ],
   "default": "0,0"
  },
  {
   "key": "bed_mesh_min",
   "label": "Bett-Raster: kleinster Wert (Bed Mesh)",
   "en": "Bed mesh min",
   "group": "Bauraum & Düse",
   "type": "select",
   "options": [
    "-99999,-99999",
    "0,0"
   ],
   "default": "0,0"
  },
  {
   "key": "bed_mesh_probe_distance",
   "label": "Bett-Raster: Abstand der Messpunkte",
   "en": "Bed mesh probe distance",
   "group": "Bauraum & Düse",
   "type": "select",
   "options": [
    "0,0",
    "50,50"
   ],
   "default": "0,0"
  },
  {
   "key": "before_layer_change_gcode",
   "label": "G-Code vor Schichtwechsel",
   "en": "Before layer change gcode",
   "group": "G-Code",
   "type": "select",
   "options": [
    "; BEFORE_LAYER_CHANGE [layer_num] @ [layer_z]mm",
    ";BEFORE_LAYER_CHANGE\n;G92 E0.0\n;[layer_z]\n\n",
    ";BEFORE_LAYER_CHANGE\n;[layer_z]",
    ";BEFORE_LAYER_CHANGE\n;[layer_z]\nG92 E0\n",
    ";BEFORE_LAYER_CHANGE\nG92 E0.0\n;[layer_z]\n\n",
    ";BEFORE_LAYER_CHANGE\n[layer_num] @ [layer_z]mm\nG92 E0",
    "G92 E0 ; zero the extruded length again\n; BEFORE_LAYER_CHANGE [layer_num] @ [layer_z]mm",
    "{if layer_num==0} ; PURGE LINE\nM204 P500\nSET_VELOCITY_LIMIT SQUARE_CORNER_VELOCITY=9\nG1 Z0.75 F900 ; for object exclusion\nG1 X135 Y352 F18000\nG1 Z.25 F900\nG1 E0.8 F2400\nG1 E0.6 F2400\nG1 F3000\nG1 X205 Y352 E3.72454\nG1 X205 Y352.45 E.0252\nG1 X135 Y352.45 E3.72454\nG1 X135 Y352.02 E.02305\nG1 Z0.5 F600\n{endif}\n"
   ],
   "default": ";BEFORE_LAYER_CHANGE\n;[layer_z]\nG92 E0\n"
  },
  {
   "key": "change_extrusion_role_gcode",
   "label": "G-Code bei Wechsel der Förderrolle",
   "en": "Change extrusion role gcode",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "change_filament_gcode",
   "label": "Filamentwechsel-G-Code",
   "group": "G-Code",
   "type": "select",
   "options": [
    "; FLUSH_START\n;;; M400 P0\nT[next_extruder] ; change extruder\n; 1\n;;; G1 E-2 F2400\n;;; G1 Z{max(toolchange_z+0.6, 5.0)} F600\n;;; G1 X271.5 F12000\n;;; G1 E-5 F600\n;;; G1 X278 F600\n;;; M400 P3530\n;;; G1 E-1 F600\n;;; G1 Z{max(toolchange_z+2.6, 7.0)}  F600\n;;; G1 X278 F18000\n;;; G1 X271.5 F1200\n;;; G1 E2 F300\n;;; M400 P31050\n;;; M400 P17510\n; 2\n;;; G1 X278 F18000\n;;; G1 X271.5 F1200\n;;; G1 E2 F300\n;;; M400 P0\n;;; G1 X250 F1200\n;;; M400 P0\n;;; G1 X278 F18000\n;;; G1 X271.5 F1200\n;;; G1 E2 F300\n;;; M400 P0\n; 3.1\n;;; M106 S255\n;;; G1 X36 Y260 Z-0.8 F9600\n;;; G1 X50 Y260 Z1 F9600\n;;; G1 X86 Y260 Z1 F9600\n;;; G1 X90 Y260 Z-0.8 F9600\n;;; G1 X90 Y259 Z-0.8 F9600\n;;; G1 X86 Y259 Z1 F9600\n;;; G1 X50 Y259 Z1 F9600\n;;; G1 X36 Y259 Z-0.8 F9600\n; 3.2\n;;; G1 X36 Y260 Z-0.8 F9600\n;;; G1 X50 Y260 Z1 F9600\n;;; G1 X86 Y260 Z1 F9600\n;;; G1 X90 Y260 Z-0.8 F9600\n;;; G1 X90 Y259 Z-0.8 F9600\n;;; G1 X86 Y259 Z1 F9600\n;;; G1 X50 Y259 Z1 F9600\n;;; G1 X36 Y259 Z-0.8 F9600\n; 3.3\n;;; G1 X36 Y260 Z-0.8 F9600\n;;; G1 X50 Y260 Z1 F9600\n;;; G1 X86 Y260 Z1 F9600\n;;; G1 X90 Y260 Z-0.8 F9600\n;;; G1 X90 Y259 Z-0.8 F9600\n;;; G1 X86 Y259 Z1 F9600\n;;; G1 X50 Y259 Z1 F9600\n;;; G1 X36 Y259 Z-0.8 F9600\n;;; G1 Z{toolchange_z}\n;;; M400 P0\n; FLUSH_END",
    "; FLUSH_START\n;;; M400 P0\nT[next_extruder] ; change extruder\n; 1\n;;; G1 E-2 F2400\n;;; G1 Z{max(toolchange_z+0.6, 5.0)} F600\n;;; G1 X445.0 F12000\n;;; G1 E-5 F600\n;;; G1 X472.7 F600\n;;; M400 P3530\n;;; G1 E-1 F600\n;;; G1 Z{max(toolchange_z+2.6, 7.0)}  F600\n;;; G1 X445 F18000\n;;; G1 X457 F1200\n;;; G1 X445 F1200\n;;; G1 E2 F300\n;;; M400 P31050\n;;; M400 P17510\n; 2\n;;; G1 X445 F18000\n;;; G1 X457 F1200\n;;; G1 X445 F1200\n;;; G1 E2 F300\n;;; M400 P0\n;;; G1 X420 F6000\n;;; M400 P0\n;;; G1 X445 F18000\n;;; G1 X457 F1200\n;;; G1 X445 F1200\n;;; G1 E2 F300\n;;; M400 P0\n; 3.1\n;;; M106 S255\n;;; G1 X42 Y430.5 Z-0.8 F9600\n;;; G1 X46 Y430.5 Z1 F9600\n;;; G1 X98 Y430.5 Z1 F9600\n;;; G1 X102 Y430.5 Z-0.8 F9600\n;;; G1 X102 Y428 Z-0.8 F9600\n;;; G1 X98 Y428 Z1 F9600\n;;; G1 X48 Y428 Z1 F9600\n;;; G1 X42 Y428 Z-0.8 F9600\n; 3.2\n;;; G1 X42 Y430.5 Z-0.8 F9600\n;;; G1 X46 Y430.5 Z1 F9600\n;;; G1 X98 Y430.5 Z1 F9600\n;;; G1 X102 Y430.5 Z-0.8 F9600\n;;; G1 X102 Y428 Z-0.8 F9600\n;;; G1 X98 Y428 Z1 F9600\n;;; G1 X48 Y428 Z1 F9600\n;;; G1 X42 Y428 Z-0.8 F9600\n; 3.3\n;;; G1 X42 Y430.5 Z-0.8 F9600\n;;; G1 X46 Y430.5 Z1 F9600\n;;; G1 X98 Y430.5 Z1 F9600\n;;; G1 X102 Y430.5 Z-0.8 F9600\n;;; G1 X102 Y428 Z-0.8 F9600\n;;; G1 X98 Y428 Z1 F9600\n;;; G1 X48 Y428 Z1 F9600\n;;; G1 X42 Y428 Z-0.8 F9600\n;;; G1 Z{toolchange_z}\n;;; M400 P0\n; FLUSH_END",
    "; FLUSH_START\n;;; M400 P0\nT[next_extruder] ; change extruder\n; 1\n;;; G90\n;;; G1 Z{toolchange_z+2} F480\n;;; G1 X261 Y25 F12000\n;;; G1 Y1 F600\n;;; M400 P2730\n;;; G1 Y25 F3000\n;;; M400 P76250\n;;; M400 P35780\n; 2.1\n;;; G90\n;;; G1 Z{toolchange_z+2} F480\n;;; G1 X47 Y230 F12000\n;;; M400 P0\n; 2.2\n;;; G1 X47 Y276 F600\n;;; G1 X47 Y230 F12000\n;;; G1 X47 Y276 F600\n;;; G1 X47 Y230 F12000\n; 3.1\n;;; G1 F36000\n;;; G1 Y250\n;;; G1 F8000\n;;; G1 X81\n;;; G1 Y273\n; 3.2\n;;; G1 F8000\n;;; G1 X96\n;;; G1 X81\n;;; G1 F8000\n;;; G1 X96\n;;; G1 X81\n;;; G1 F8000\n;;; G1 X96\n;;; G1 X81\n;;; G1 X96\n;;; G1 X81\n;;; G1 X96\n;;; G1 X81\n;;; G1 X96\n;;; G1 X81\n; 3.3\n;;; G1 X72\n;;; G1 X77\n;;; G1 Z{toolchange_z}\n;;; M400 P0\n; FLUSH_END",
    "; FLUSH_START\n;@2026-04-03 17:46:45 3+n换料gcode，包括7=3+4，19=3+4×4\n;_GP_INLINE_ESTIMATED_PRINTING_TIME_PLACEHOLDER\n;;; SET_VELOCITY_LIMIT VELOCITY=350 ACCEL=10000\n;;; G1 E-2 F4800\n;;; G1 Z{toolchange_z+0.6} F1800\n;;; M106 S0\n;;; G1 X265 F21000\n;;; M400 P370\n;;; G1 X277.5 F600\n;;; G1 E-2 F300\n;;; M400 P361\n;;; G1 Z{toolchange_z+3} F1200\n;;; G1 X0 F21000\n;;; G1 X-17.5 F5250\n;;; M400 P1569\n\n{local minimal_extrude_ = 5.0}\n{if one_of(filament_type[current_extruder], \"TPU\", \"PVA\")}\n{local minimal_extrude_ = 8.0}\n{endif}\n;;; G1 E{minimal_extrude_} F300\n;;; G1 E-33 F600\n\n{ local curr_t = current_extruder; local next_t = next_extruder;}\n{ local tab_step_time_   = (0, 850, 1350, 850, 850, 0, 1350, 1350, 1350, 1350, 0, 850, 850, 1350, 850, 0)};\n{ if (0 <= curr_t && curr_t < 3) then local step_from_=curr_t else local step_from_=3 endif}; from {step_from_}\n{ if (0 <= next_t && next_t < 3) then local step_into_=next_t else local step_into_=3 endif}; from {step_into_}\n;;; M400 P{tab_step_time_[step_from_ * 4 + step_into_]}\n\n\nT[next_extruder]\n\n;;; G1 E8 F300\n;;; M400 P3643\n;;; G1 E13 F1200\n;;; M400 P1000\n\n{local flush_length_= flush_length}\n{local loops_=max(1,int((flush_length_-70+150) / 150))}\n{local extrude_length_=flush_length_ / loops_}\n{local EXTRUDE_SPEED_ = 5 * 60}\n{local UNWIND_SPEED_ = 20 *60}\n{local index_ = 0}\n\n{ if (loops_ > 0)  }\n{ local loops_ = loops_ - 1}\n{ local index_ = index_ + 1}\n; {index_} + {loops_}\n;;; M106 S0\n;;; M400 P1000\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; M400 P{extrude_length_/0.03}\n;;; G1 E0.000001\n;;; M106 S255\n;;; M400 P2005\n;;; G1 E-2 F{UNWIND_SPEED_}\n;;; M400 P414\n{endif}\n{ if (loops_ > 0)  }\n{ loops_ = loops_ - 1}\n{ index_ = index_ + 1}\n; {index_} + {loops_}\n;;; M106 S0\n;;; M400 P1000\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; M400 P{extrude_length_/0.03}\n;;; M106 S255\n;;; M400 P2005\n;;; G1 E-2 F{UNWIND_SPEED_}\n;;; M400 P414\n{endif}\n{ if (loops_ > 0)  }\n{ loops_ = loops_ - 1}\n{ index_ = index_ + 1}\n; {index_} + {loops_}\n;;; M106 S0\n;;; M400 P1000\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.18} F{EXTRUDE_SPEED_}\n;;; G1 E{extrude_length_*0.02} F{EXTRUDE_SPEED_}\n;;; M400 P{extrude_length_/0.03}\n;;; M106 S255\n;;; M400 P2005\n;;; G1 E-2 F{UNWIND_SPEED_}\n;;; M400 P414\n{endif}\n\n; G1 X{x_after_toolchange} Y{y_after_toolchange} F12000\n; G1 Z{toolchange_z} F1200\n;;; G1 E2 F1800\n; SET_VELOCITY_LIMIT VELOCITY=450 ACCEL=10000\n;;; M400 P0\n;_GP_INLINE_ESTIMATED_PRINTING_TIME_PLACEHOLDER\n; FLUSH_END",
    "; FLUSH_START\n;@2026-04-03 S1M\n;;; M400 P0\n;_GP_INLINE_ESTIMATED_PRINTING_TIME_PLACEHOLDER\n{local flush_length_= flush_length}\n{local loops_=max(1,int((flush_length_+89.9) / 90))}\n{local extrude_length_=flush_length_ / loops_}\n{local time_flush_=int(extrude_length_ * loops_ * 300)}\n;;; M400 P{time_flush_} ; ={flush_length_}*300\n\n; retract and z hop\n; G1 E-0.4 F2400\n; G1 Z{toolchange_z+0.6} F600\n\n; MOVE_TO_IMPACT_POSITION\n;;; G1 X352 Y23 F18000\n;;; G1 X356.5 F6000\n;;; M400\n\n; cut filament\n;;; G1 Y13\n;;; G1 Y23 F600\n;;; M400 P76250\n;;; M400 P35780\n\nT[next_extruder] ; change extruder\n\n; MOVE_TO_PRE_SWEEP_POSITION_SAFE\n;;; G1 Y0 F12000\n;;; G1 X0 F12000\n\n\n; MOVE_TO_PRE_SWEEP_POSITION\n;;; G1 Y375 F12000\n;;; G1 X105 F12000\n;;; M400\n\n; MOVE_TO_SWEEP_POSITION\n;;; G1 X87 F6000\n;;; G1 Y375 F12000\n;;; M400\n\n; MOVE_TO_PRE_SWEEP_POSITION\n;;; G1 Y375 F12000\n;;; G1 X105 F12000\n;;; M400\n\n; MOVE_TO_SWEEP_POSITION\n;;; G1 X87 F6000\n;;; G1 Y375 F12000\n;;; M400\n\n; MOVE_TO_PRE_SWEEP_POSITION\n;;; G1 Y375 F12000\n;;; G1 X105 F12000\n;;; M400\n\n; MOVE_TO_SWEEP_POSITION\n;;; G1 X87 F6000\n;;; G1 Y375 F12000\n;;; M400\n\n; MOVE_TO_PRE_SWEEP_POSITION\n;;; G1 Y375 F12000\n;;; G1 X105 F12000\n;;; M400\n\n; MOVE_TO_SWEEP_POSITION\n;;; G1 X87 F6000\n;;; G1 Y375 F12000\n;;; M400\n\n; MOVE_TO_PRE_SWEEP_POSITION\n;;; G1 Y375 F12000\n;;; G1 X105 F12000\n;;; M400\n\n; MOVE_TO_SWEEP_POSITION\n;;; G1 X87 F6000\n;;; G1 Y375 F12000\n;;; M400\n\n; EXIT_THROW_POSITION\n;;; G1 Z{toolchange_z+2.1} F6000\n;;; G1 X105 F12000\n;;; G1 Y352 F12000\n;;; G1 Z{toolchange_z} F600\n;;; G1 E0.4 F2400\n;;; M400\n;_GP_INLINE_ESTIMATED_PRINTING_TIME_PLACEHOLDER\n; FLUSH_END\n",
    "M600"
   ],
   "default": ""
  },
  {
   "key": "cooling_tube_length",
   "label": "Kühlrohr: Länge",
   "en": "Cooling tube length",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "cooling_tube_retraction",
   "label": "Kühlrohr: Rückzug",
   "en": "Cooling tube retraction",
   "group": "Rückzug",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "deretraction_speed",
   "label": "Wiedervorschub: Geschwindigkeit",
   "en": "Deretraction speed",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "30"
   ]
  },
  {
   "key": "disable_m73",
   "label": "M73 deaktivieren",
   "en": "Disable m73",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "emit_machine_limits_to_gcode",
   "label": "Maschinengrenzen in G-Code schreiben",
   "en": "Emit machine limits to gcode",
   "group": "G-Code",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "enable_filament_ramming",
   "label": "Filament verdichten aktiv",
   "en": "Enable filament ramming",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "enable_long_retraction_when_cut",
   "label": "Langer Rückzug beim Schneiden aktiv",
   "en": "Enable long retraction when cut",
   "group": "Rückzug",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "extra_loading_move",
   "label": "Zusätzliche Ladebewegung",
   "en": "Extra loading move",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "extruder_clearance_height_to_lid",
   "label": "Extruder-Freiraum: Höhe zum Deckel",
   "en": "Extruder clearance height to lid",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "140"
  },
  {
   "key": "extruder_clearance_height_to_rod",
   "label": "Extruder-Freiraum: Höhe zur Stange",
   "en": "Extruder clearance height to rod",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "36"
  },
  {
   "key": "extruder_clearance_radius",
   "label": "Extruder-Freiraum: Radius",
   "en": "Extruder clearance radius",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "65"
  },
  {
   "key": "extruder_colour",
   "label": "Extruderfarbe",
   "en": "Extruder colour",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "#018001"
   ]
  },
  {
   "key": "extruder_offset",
   "label": "Extruder-Versatz",
   "en": "Extruder offset",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0x0"
   ]
  },
  {
   "key": "fan_kickstart",
   "label": "Lüfter: Anlaufstoß",
   "en": "Fan kickstart",
   "group": "Lüfter",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "fan_speedup_overhangs",
   "label": "Lüfter bei Überhängen beschleunigen",
   "en": "Fan speedup overhangs",
   "group": "Lüfter",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "fan_speedup_time",
   "label": "Lüfter: Beschleunigungszeit",
   "en": "Fan speedup time",
   "group": "Lüfter",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "gcode_flavor",
   "label": "G-Code-Dialekt",
   "en": "G-Code-Flavor",
   "group": "G-Code",
   "type": "select",
   "options": [
    "klipper",
    "marlin",
    "marlin2"
   ],
   "default": "marlin"
  },
  {
   "key": "head_wrap_detect_zone",
   "label": "Erkennungszone: Filament am Druckkopf",
   "en": "Head wrap detect zone",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": []
  },
  {
   "key": "high_current_on_filament_swap",
   "label": "Hoher Strom beim Filamentwechsel",
   "en": "High current on filament swap",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "host_type",
   "label": "Druckserver: Art",
   "en": "Host type",
   "group": "Drucker allgemein",
   "type": "select",
   "options": [
    "octoprint"
   ],
   "default": "octoprint"
  },
  {
   "key": "layer_change_gcode",
   "label": "Schichtwechsel-G-Code",
   "group": "G-Code",
   "type": "select",
   "options": [
    "; AFTER_LAYER_CHANGE [layer_num] @ [layer_z]mm",
    "; layer num/total_layer_count: {layer_num+1}/[total_layer_count]\n; update layer progress\nM73 L{layer_num+1}\nM991 S0 P{layer_num} ;notify layer change",
    ";AFTER_LAYER_CHANGE\n;[layer_z]",
    ";AFTER_LAYER_CHANGE\n[layer_num] @ [layer_z]mm"
   ],
   "default": ";AFTER_LAYER_CHANGE\n;[layer_z]"
  },
  {
   "key": "long_retractions_when_cut",
   "label": "Lange Rückzüge beim Schneiden",
   "en": "Long retractions when cut",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "machine_end_gcode",
   "label": "End-G-Code",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "machine_load_filament_time",
   "label": "Filament laden: Zeit",
   "en": "Machine load filament time",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "126.423"
  },
  {
   "key": "machine_max_acceleration_e",
   "label": "Größte Beschleunigung E",
   "en": "Machine max acceleration e",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "5000",
    "5000"
   ]
  },
  {
   "key": "machine_max_acceleration_extruding",
   "label": "Größte Beschleunigung beim Fördern",
   "en": "Machine max acceleration extruding",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "2000",
    "2000"
   ]
  },
  {
   "key": "machine_max_acceleration_retracting",
   "label": "Größte Beschleunigung beim Rückzug",
   "en": "Machine max acceleration retracting",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "5000",
    "5000"
   ]
  },
  {
   "key": "machine_max_acceleration_travel",
   "label": "Größte Beschleunigung Leerfahrt",
   "en": "Machine max acceleration travel",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "3000",
    "3000"
   ]
  },
  {
   "key": "machine_max_acceleration_x",
   "label": "Größte Beschleunigung X",
   "en": "Machine max acceleration x",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "2000",
    "2000"
   ]
  },
  {
   "key": "machine_max_acceleration_y",
   "label": "Größte Beschleunigung Y",
   "en": "Machine max acceleration y",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "2000",
    "2000"
   ]
  },
  {
   "key": "machine_max_acceleration_z",
   "label": "Größte Beschleunigung Z",
   "en": "Machine max acceleration z",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "300",
    "200"
   ]
  },
  {
   "key": "machine_max_jerk_e",
   "label": "Größter Ruck E",
   "en": "Machine max jerk e",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "2.5",
    "2.5"
   ]
  },
  {
   "key": "machine_max_jerk_x",
   "label": "Größter Ruck X",
   "en": "Machine max jerk x",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "9",
    "9"
   ]
  },
  {
   "key": "machine_max_jerk_y",
   "label": "Größter Ruck Y",
   "en": "Machine max jerk y",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "9",
    "9"
   ]
  },
  {
   "key": "machine_max_jerk_z",
   "label": "Größter Ruck Z",
   "en": "Machine max jerk z",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "0.2",
    "0.4"
   ]
  },
  {
   "key": "machine_max_junction_deviation",
   "label": "Größte Übergangstoleranz",
   "en": "Machine max junction deviation",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "0.028",
    "0"
   ]
  },
  {
   "key": "machine_max_speed_e",
   "label": "Größte Geschwindigkeit E",
   "en": "Machine max speed e",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "25",
    "25"
   ]
  },
  {
   "key": "machine_max_speed_x",
   "label": "Größte Geschwindigkeit X",
   "en": "Machine max speed x",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "300",
    "200"
   ]
  },
  {
   "key": "machine_max_speed_y",
   "label": "Größte Geschwindigkeit Y",
   "en": "Machine max speed y",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "300",
    "200"
   ]
  },
  {
   "key": "machine_max_speed_z",
   "label": "Größte Geschwindigkeit Z",
   "en": "Machine max speed z",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "12",
    "12"
   ]
  },
  {
   "key": "machine_min_extruding_rate",
   "label": "Kleinste Förderrate",
   "en": "Machine min extruding rate",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "0",
    "0"
   ]
  },
  {
   "key": "machine_min_travel_rate",
   "label": "Kleinste Leerfahrt-Geschwindigkeit",
   "en": "Machine min travel rate",
   "group": "Maschinengrenzen",
   "type": "list",
   "options": null,
   "default": [
    "0",
    "0"
   ]
  },
  {
   "key": "machine_pause_gcode",
   "label": "G-Code bei Pause",
   "en": "Machine pause gcode",
   "group": "G-Code",
   "type": "select",
   "options": [
    "M25",
    "M400 U1\n",
    "M600",
    "M601",
    "PAUSE"
   ],
   "default": "M400 U1\n"
  },
  {
   "key": "machine_start_gcode",
   "label": "Start-G-Code",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "machine_tool_change_time",
   "label": "Werkzeugwechsel: Zeit",
   "en": "Machine tool change time",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "machine_unload_filament_time",
   "label": "Filament entladen: Zeit",
   "en": "Machine unload filament time",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "manual_filament_change",
   "label": "Filamentwechsel von Hand",
   "en": "Manual filament change",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "max_layer_height",
   "label": "Größte Schichthöhe",
   "en": "Max layer height",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0.3"
   ]
  },
  {
   "key": "min_layer_height",
   "label": "Kleinste Schichthöhe",
   "en": "Min layer height",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0.08"
   ]
  },
  {
   "key": "nozzle_diameter",
   "label": "Düsendurchmesser",
   "group": "Bauraum & Düse",
   "type": "list",
   "options": null,
   "default": [
    "0.4"
   ]
  },
  {
   "key": "nozzle_height",
   "label": "Düsenhöhe",
   "en": "Nozzle height",
   "group": "Bauraum & Düse",
   "type": "num",
   "options": null,
   "default": "4"
  },
  {
   "key": "nozzle_hrc",
   "label": "Düsenhärte (HRC)",
   "en": "Nozzle hrc",
   "group": "Bauraum & Düse",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "nozzle_type",
   "label": "Düsenart",
   "en": "Nozzle type",
   "group": "Bauraum & Düse",
   "type": "select",
   "options": [
    "brass",
    "hardened_steel",
    "undefine"
   ],
   "default": "brass"
  },
  {
   "key": "nozzle_volume",
   "label": "Düsenvolumen",
   "en": "Nozzle volume",
   "group": "Bauraum & Düse",
   "type": "num",
   "options": null,
   "default": "71.6"
  },
  {
   "key": "parking_pos_retraction",
   "label": "Parkposition: Rückzug",
   "en": "Parking pos retraction",
   "group": "Rückzug",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "pellet_modded_printer",
   "label": "Drucker für Granulat umgebaut",
   "en": "Pellet modded printer",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "preferred_orientation",
   "label": "Bevorzugte Ausrichtung",
   "en": "Preferred orientation",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "printable_area",
   "label": "Druckbereich",
   "en": "Printable area",
   "group": "Bauraum & Düse",
   "type": "list",
   "options": null,
   "default": [
    "0x0",
    "250x0",
    "250x250",
    "0x250"
   ]
  },
  {
   "key": "printable_height",
   "label": "Bauraumhöhe",
   "group": "Bauraum & Düse",
   "type": "num",
   "options": null,
   "default": "250"
  },
  {
   "key": "printer_flush_multiplier",
   "label": "Drucker: Spül-Faktor",
   "en": "Printer flush multiplier",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "printer_model",
   "label": "Druckermodell",
   "en": "Printer model",
   "group": "Drucker allgemein",
   "type": "text",
   "options": null,
   "default": "Anycubic Kobra S1"
  },
  {
   "key": "printer_notes",
   "label": "Drucker-Notizen",
   "en": "Printer notes",
   "group": "Drucker allgemein",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "printer_structure",
   "label": "Drucker-Bauart",
   "en": "Printer structure",
   "group": "Drucker allgemein",
   "type": "select",
   "options": [
    "corexy",
    "i3"
   ],
   "default": "corexy"
  },
  {
   "key": "printer_technology",
   "label": "Druckverfahren",
   "en": "Printer technology",
   "group": "Drucker allgemein",
   "type": "select",
   "options": [
    "FFF"
   ],
   "default": "FFF"
  },
  {
   "key": "printer_variant",
   "label": "Druckervariante",
   "en": "Printer variant",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0.4"
  },
  {
   "key": "printhost_ssl_ignore_revoke",
   "label": "Druckserver SSL: Widerruf ignorieren",
   "en": "Printhost ssl ignore revoke",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "printing_by_object_gcode",
   "label": "G-Code beim Drucken nach Objekten",
   "en": "Printing by object gcode",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "purge_in_prime_tower",
   "label": "Im Reinigungsturm spülen",
   "en": "Purge in prime tower",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "retract_before_wipe",
   "label": "Rückzug vor dem Abstreifen",
   "en": "Retract before wipe",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "70%"
   ]
  },
  {
   "key": "retract_length_toolchange",
   "label": "Rückzugslänge beim Werkzeugwechsel",
   "en": "Retract length toolchange",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "2"
   ]
  },
  {
   "key": "retract_lift_above",
   "label": "Rückzug mit Anheben: oberhalb",
   "en": "Retract lift above",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "0.3"
   ]
  },
  {
   "key": "retract_lift_below",
   "label": "Rückzug mit Anheben: unterhalb",
   "en": "Retract lift below",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "249"
   ]
  },
  {
   "key": "retract_lift_enforce",
   "label": "Rückzug mit Anheben erzwingen",
   "en": "Retract lift enforce",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "All Surfaces"
   ]
  },
  {
   "key": "retract_on_top_layer",
   "label": "Rückzug auf oberster Schicht",
   "en": "Retract on top layer",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "retract_restart_extra",
   "label": "Rückzug: zusätzlicher Neustart-Vorschub",
   "en": "Retract restart extra",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "retract_restart_extra_toolchange",
   "label": "Rückzug: zusätzlicher Neustart-Vorschub beim Werkzeugwechsel",
   "en": "Retract restart extra toolchange",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "retract_when_changing_layer",
   "label": "Rückzug beim Schichtwechsel",
   "en": "Retract when changing layer",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "retraction_distances_when_cut",
   "label": "Rückzugsstrecken beim Schneiden",
   "en": "Retraction distances when cut",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "18"
   ]
  },
  {
   "key": "retraction_length",
   "label": "Rückzug: Länge",
   "en": "Retraction-Länge",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "0.8"
   ]
  },
  {
   "key": "retraction_minimum_travel",
   "label": "Rückzug: kleinste Leerfahrt",
   "en": "Retraction minimum travel",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "retraction_speed",
   "label": "Rückzug: Geschwindigkeit",
   "en": "Retraction-Geschwindigkeit",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "30"
   ]
  },
  {
   "key": "scan_first_layer",
   "label": "Erste Schicht abtasten",
   "en": "Scan first layer",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "single_extruder_multi_material",
   "label": "Ein Extruder, mehrere Materialien",
   "en": "Single extruder multi material",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "support_air_filtration",
   "label": "Luftfilterung unterstützt",
   "en": "Support air filtration",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "support_chamber_temp_control",
   "label": "Kammer-Temperaturregelung unterstützt",
   "en": "Support chamber temp control",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_multi_bed_types",
   "label": "Mehrere Bettarten unterstützt",
   "en": "Support multi bed types",
   "group": "Bauraum & Düse",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "template_custom_gcode",
   "label": "Vorlage für eigenen G-Code",
   "en": "Template custom gcode",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "thumbnails_internal",
   "label": "Vorschaubilder intern",
   "en": "Thumbnails internal",
   "group": "Drucker allgemein",
   "type": "select",
   "options": [
    "512x512/PNG/top"
   ],
   "default": "512x512/PNG/top"
  },
  {
   "key": "thumbnails_internal_switch",
   "label": "Vorschaubilder intern: Schalter",
   "en": "Thumbnails internal switch",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "time_cost",
   "label": "Zeitkosten",
   "en": "Time cost",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "time_lapse_gcode",
   "label": "G-Code für Zeitraffer",
   "en": "Time lapse gcode",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "travel_slope",
   "label": "Leerfahrt: Neigung",
   "en": "Travel slope",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "3"
   ]
  },
  {
   "key": "use_firmware_retraction",
   "label": "Rückzug über Firmware",
   "en": "Use firmware retraction",
   "group": "Rückzug",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "use_relative_e_distances",
   "label": "Relative E-Werte verwenden",
   "en": "Use relative e distances",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "wipe",
   "label": "Abstreifen",
   "en": "Wipe",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "wipe_distance",
   "label": "Abstreifen: Abstand",
   "en": "Wipe distance",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "z_hop",
   "label": "Z-Anhebung",
   "en": "Z-Hop",
   "group": "Rückzug",
   "type": "list",
   "options": null,
   "default": [
    "0.4"
   ]
  },
  {
   "key": "z_hop_types",
   "label": "Z-Anhebung: Arten",
   "en": "Z hop types",
   "group": "Rückzug",
   "type": "select",
   "options": [
    "Normal Lift",
    "Spiral Lift"
   ],
   "default": "Normal Lift"
  },
  {
   "key": "z_offset",
   "label": "Z-Versatz",
   "en": "Z offset",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  }
 ]
};
var SETTINGS_COUNTS = {"process": 300, "filament": 116, "machine": 109, "total": 525};
if (typeof module !== 'undefined') module.exports = { SETTINGS_CATALOG, SETTINGS_COUNTS };
