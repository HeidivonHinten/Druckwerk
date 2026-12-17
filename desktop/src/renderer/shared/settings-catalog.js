'use strict';
/* Experten-Einstellungskatalog: generiert aus den echten
   Anycubic/Orca-Engine-Profilen (tools/generate-settings-catalog.py).
   Prozess 300, Filament 116, Drucker 109, gesamt 525 Einstellungen. */
var SETTINGS_CATALOG = {
 "process": [
  {
   "key": "accel_to_decel_enable",
   "label": "Accel to decel enable",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "accel_to_decel_factor",
   "label": "Accel to decel factor",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "alternate_extra_wall",
   "label": "Alternate extra wall",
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
   "label": "Bottom solid infill flow ratio",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "bottom_surface_filament_id",
   "label": "Bottom surface filament id",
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
   "label": "Bridge acceleration",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "bridge_angle",
   "label": "Bridge angle",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "bridge_density",
   "label": "Bridge density",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "bridge_flow",
   "label": "Bridge flow",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "bridge_no_support",
   "label": "Bridge no support",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "bridge_speed",
   "label": "Brücken",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50"
  },
  {
   "key": "brim_ears_detection_length",
   "label": "Brim ears detection length",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "brim_ears_max_angle",
   "label": "Brim ears max angle",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "125"
  },
  {
   "key": "brim_object_gap",
   "label": "Brim-Abstand zum Objekt",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0.1"
  },
  {
   "key": "brim_type",
   "label": "Brim",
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
   "label": "Brim-Breite",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "counterbore_hole_bridging",
   "label": "Counterbore hole bridging",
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
   "label": "Ruck (Jerk)",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "detect_narrow_internal_solid_infill",
   "label": "Detect narrow internal solid infill",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "detect_overhang_wall",
   "label": "Detect overhang wall",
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
   "label": "Dont filter internal bridges",
   "group": "Stärke",
   "type": "select",
   "options": [
    "disabled"
   ],
   "default": "disabled"
  },
  {
   "key": "draft_shield",
   "label": "Draft shield",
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
   "label": "Elefant foot compensation layers",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "enable_arc_fitting",
   "label": "Enable arc fitting",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "enable_extra_bridge_layer",
   "label": "Enable extra bridge layer",
   "group": "Stärke",
   "type": "select",
   "options": [
    "disabled"
   ],
   "default": "disabled"
  },
  {
   "key": "enable_overhang_speed",
   "label": "Enable overhang speed",
   "group": "Geschwindigkeit",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "enable_prime_tower",
   "label": "Enable prime tower",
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
   "label": "Enforce support layers",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "ensure_vertical_shell_thickness",
   "label": "Ensure vertical shell thickness",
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
   "label": "Exclude object",
   "group": "Sonstiges",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "extra_perimeters_on_overhangs",
   "label": "Extra perimeters on overhangs",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "extrusion_rate_smoothing_external_perimeter_only",
   "label": "Extrusion rate smoothing external perimeter only",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "filename_format",
   "label": "Filename format",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "{if plate_name==\"\" then input_filename_base+\"_plate\" else plate_name endif}{\"(\"+plate_number+\")\"}_{filament_type[initial_tool]}_{layer_height}_{print_time}.gcode",
    "{input_filename_base}_{filament_type[0]}_{layer_height}_{print_time}.gcode",
    "{input_filename_base}_{filament_type[initial_tool]}_{layer_height}_{print_time}.gcode",
    "{input_filename_base}_{filament_type[initial_tool]}_{print_time}.gcode",
    "{timestamp}-{if plate_name==\"\" then input_filename_base+\"_plate\" else plate_name endif}{\"(\"+plate_number+\")\"}_{filament_type[initial_tool]}_{layer_height}_{print_time}.gcode"
   ],
   "default": "{input_filename_base}_{filament_type[initial_tool]}_{print_time}.gcode"
  },
  {
   "key": "filter_out_gap_fill",
   "label": "Filter out gap fill",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "flush_into_infill",
   "label": "Flush into infill",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "flush_into_objects",
   "label": "Flush into objects",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "flush_into_support",
   "label": "Flush into support",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "fuzzy_skin",
   "label": "Fuzzy Skin",
   "group": "Qualität",
   "type": "select",
   "options": [
    "none"
   ],
   "default": "none"
  },
  {
   "key": "fuzzy_skin_first_layer",
   "label": "Fuzzy skin first layer",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "fuzzy_skin_noise_type",
   "label": "Fuzzy skin noise type",
   "group": "Qualität",
   "type": "select",
   "options": [
    "classic"
   ],
   "default": "classic"
  },
  {
   "key": "fuzzy_skin_octaves",
   "label": "Fuzzy skin octaves",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "4"
  },
  {
   "key": "fuzzy_skin_persistence",
   "label": "Fuzzy skin persistence",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.5"
  },
  {
   "key": "fuzzy_skin_point_distance",
   "label": "Fuzzy Skin: Punktabstand",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.8"
  },
  {
   "key": "fuzzy_skin_scale",
   "label": "Fuzzy skin scale",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "fuzzy_skin_thickness",
   "label": "Fuzzy Skin: Dicke",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.3"
  },
  {
   "key": "gap_fill_target",
   "label": "Lücken füllen (Gap Fill)",
   "group": "Stärke",
   "type": "select",
   "options": [
    "topbottom"
   ],
   "default": "topbottom"
  },
  {
   "key": "gap_infill_speed",
   "label": "Lückenfüllung",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "30"
  },
  {
   "key": "gcode_add_line_number",
   "label": "Gcode add line number",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "gcode_comments",
   "label": "Gcode comments",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "gcode_label_objects",
   "label": "Gcode label objects",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "hole_to_polyhole",
   "label": "Hole to polyhole",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "hole_to_polyhole_threshold",
   "label": "Hole to polyhole threshold",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.01"
  },
  {
   "key": "hole_to_polyhole_twisted",
   "label": "Hole to polyhole twisted",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "independent_support_layer_height",
   "label": "Independent support layer height",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "infill_anchor",
   "label": "Infill anchor",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "400%"
  },
  {
   "key": "infill_anchor_max",
   "label": "Infill anchor max",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "20"
  },
  {
   "key": "infill_combination",
   "label": "Infill-Schichten kombinieren",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "infill_combination_max_layer_height",
   "label": "Infill combination max layer height",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "infill_direction",
   "label": "Infill-Richtung",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "infill_jerk",
   "label": "Infill jerk",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "infill_wall_overlap",
   "label": "Überlappung Wand/Infill",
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
   "label": "Erste Schicht Infill",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "initial_layer_jerk",
   "label": "Initial layer jerk",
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
   "label": "Initial layer min bead width",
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
   "label": "Erste Schicht",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "initial_layer_travel_speed",
   "label": "Initial layer travel speed",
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
   "label": "Inner wall filament id",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "inner_wall_jerk",
   "label": "Inner wall jerk",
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
   "label": "Innenwand",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "80"
  },
  {
   "key": "interface_shells",
   "label": "Interface shells",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "interlocking_beam",
   "label": "Interlocking beam",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "interlocking_beam_layer_count",
   "label": "Interlocking beam layer count",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "interlocking_beam_width",
   "label": "Interlocking beam width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0.8"
  },
  {
   "key": "interlocking_boundary_avoidance",
   "label": "Interlocking boundary avoidance",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "interlocking_depth",
   "label": "Interlocking depth",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "interlocking_orientation",
   "label": "Interlocking orientation",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "22.5"
  },
  {
   "key": "internal_bridge_angle",
   "label": "Internal bridge angle",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "internal_bridge_density",
   "label": "Internal bridge density",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "internal_bridge_flow",
   "label": "Internal bridge flow",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "internal_bridge_speed",
   "label": "Internal bridge speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "150%"
  },
  {
   "key": "internal_solid_filament_id",
   "label": "Internal solid filament id",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "internal_solid_infill_acceleration",
   "label": "Internal solid infill acceleration",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "5000"
  },
  {
   "key": "internal_solid_infill_line_width",
   "label": "Internal solid infill line width",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0.4"
  },
  {
   "key": "internal_solid_infill_pattern",
   "label": "Muster Voll-Infill innen",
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
   "label": "Voll-Infill innen",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "150"
  },
  {
   "key": "ironing_angle",
   "label": "Ironing angle",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "ironing_flow",
   "label": "Ironing-Flow",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "10%"
  },
  {
   "key": "ironing_inset",
   "label": "Ironing inset",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "ironing_pattern",
   "label": "Ironing-Muster",
   "group": "Qualität",
   "type": "select",
   "options": [
    "zig-zag"
   ],
   "default": "zig-zag"
  },
  {
   "key": "ironing_spacing",
   "label": "Ironing-Abstand",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0.15"
  },
  {
   "key": "ironing_speed",
   "label": "Ironing-Geschwindigkeit",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "30"
  },
  {
   "key": "ironing_type",
   "label": "Ironing (Bügeln)",
   "group": "Qualität",
   "type": "select",
   "options": [
    "no ironing"
   ],
   "default": "no ironing"
  },
  {
   "key": "is_infill_first",
   "label": "Infill vor Wänden drucken",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "lattice_angle_1",
   "label": "Lattice angle 1",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "-45"
  },
  {
   "key": "lattice_angle_2",
   "label": "Lattice angle 2",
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
   "label": "Make overhang printable",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "make_overhang_printable_angle",
   "label": "Make overhang printable angle",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "55"
  },
  {
   "key": "make_overhang_printable_hole_size",
   "label": "Make overhang printable hole size",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "max_bridge_length",
   "label": "Max bridge length",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "max_travel_detour_distance",
   "label": "Max travel detour distance",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "max_volumetric_extrusion_rate_slope",
   "label": "Max volumetric extrusion rate slope",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "max_volumetric_extrusion_rate_slope_segment_length",
   "label": "Max volumetric extrusion rate slope segment length",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "3"
  },
  {
   "key": "min_bead_width",
   "label": "Min bead width",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "85%"
  },
  {
   "key": "min_feature_size",
   "label": "Min feature size",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "25%"
  },
  {
   "key": "min_length_factor",
   "label": "Min length factor",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0.5"
  },
  {
   "key": "min_skirt_length",
   "label": "Min skirt length",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "min_width_top_surface",
   "label": "Min width top surface",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "300%"
  },
  {
   "key": "minimum_sparse_infill_area",
   "label": "Mindestfläche für Infill",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "15"
  },
  {
   "key": "mmu_segmented_region_interlocking_depth",
   "label": "Mmu segmented region interlocking depth",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "mmu_segmented_region_max_width",
   "label": "Mmu segmented region max width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "notes",
   "label": "Notes",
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
   "label": "Ooze prevention",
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
   "label": "Outer wall filament id",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "outer_wall_jerk",
   "label": "Outer wall jerk",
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
   "label": "Außenwand",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "overhang_1_4_speed",
   "label": "Overhang 1 4 speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "overhang_2_4_speed",
   "label": "Overhang 2 4 speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50"
  },
  {
   "key": "overhang_3_4_speed",
   "label": "Overhang 3 4 speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "30"
  },
  {
   "key": "overhang_4_4_speed",
   "label": "Overhang 4 4 speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "overhang_reverse",
   "label": "Overhang reverse",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "overhang_reverse_internal_only",
   "label": "Overhang reverse internal only",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "overhang_reverse_threshold",
   "label": "Overhang reverse threshold",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "post_process",
   "label": "Post process",
   "group": "Sonstiges",
   "type": "list",
   "options": null,
   "default": []
  },
  {
   "key": "precise_outer_wall",
   "label": "Präzise Wand",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "precise_z_height",
   "label": "Precise z height",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "preheat_steps",
   "label": "Preheat steps",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "preheat_time",
   "label": "Preheat time",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "prime_tower_brim_width",
   "label": "Prime tower brim width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "prime_tower_extra_rib_length",
   "label": "Prime tower extra rib length",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "prime_tower_fillet_wall",
   "label": "Prime tower fillet wall",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "prime_tower_flat_ironing",
   "label": "Prime tower flat ironing",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "prime_tower_infill_gap",
   "label": "Prime tower infill gap",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "150%"
  },
  {
   "key": "prime_tower_max_speed",
   "label": "Prime tower max speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "90"
  },
  {
   "key": "prime_tower_rib_wall",
   "label": "Prime tower rib wall",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "prime_tower_rib_width",
   "label": "Prime tower rib width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "8"
  },
  {
   "key": "prime_tower_skip_points",
   "label": "Prime tower skip points",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "prime_tower_width",
   "label": "Prime tower width",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "60"
  },
  {
   "key": "prime_volume",
   "label": "Prime volume",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "20"
  },
  {
   "key": "print_flow_ratio",
   "label": "Druck-Flow (gesamt)",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "print_order",
   "label": "Print order",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "default"
   ],
   "default": "default"
  },
  {
   "key": "print_sequence",
   "label": "Print sequence",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "by layer"
   ],
   "default": "by layer"
  },
  {
   "key": "raft_contact_distance",
   "label": "Raft contact distance",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.1"
  },
  {
   "key": "raft_expansion",
   "label": "Raft-Erweiterung",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "1.5"
  },
  {
   "key": "raft_first_layer_density",
   "label": "Raft first layer density",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "90%"
  },
  {
   "key": "raft_first_layer_expansion",
   "label": "Raft first layer expansion",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "raft_layers",
   "label": "Raft-Schichten",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "reduce_crossing_wall",
   "label": "Reduce crossing wall",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "reduce_infill_retraction",
   "label": "Reduce infill retraction",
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
   "label": "Role based wipe speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "rotate_solid_infill_direction",
   "label": "Rotate solid infill direction",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "scarf_angle_threshold",
   "label": "Scarf angle threshold",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "155"
  },
  {
   "key": "scarf_joint_flow_ratio",
   "label": "Scarf joint flow ratio",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "scarf_joint_speed",
   "label": "Scarf joint speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "35"
  },
  {
   "key": "scarf_overhang_threshold",
   "label": "Scarf overhang threshold",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "40%"
  },
  {
   "key": "seam_gap",
   "label": "Seam gap",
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
   "label": "Seam slope conditional",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "seam_slope_entire_loop",
   "label": "Seam slope entire loop",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "seam_slope_inner_walls",
   "label": "Seam slope inner walls",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "seam_slope_min_length",
   "label": "Seam slope min length",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "seam_slope_start_height",
   "label": "Seam slope start height",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "seam_slope_steps",
   "label": "Seam slope steps",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "seam_slope_type",
   "label": "Seam slope type",
   "group": "Qualität",
   "type": "select",
   "options": [
    "none"
   ],
   "default": "none"
  },
  {
   "key": "single_extruder_multi_material_priming",
   "label": "Single extruder multi material priming",
   "group": "Sonstiges",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "single_loop_draft_shield",
   "label": "Single loop draft shield",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "skirt_distance",
   "label": "Skirt-Abstand",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "skirt_height",
   "label": "Skirt-Höhe (Schichten)",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "skirt_loops",
   "label": "Skirt-Schleifen",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "skirt_speed",
   "label": "Skirt speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50"
  },
  {
   "key": "skirt_start_angle",
   "label": "Skirt start angle",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "-135"
  },
  {
   "key": "skirt_type",
   "label": "Skirt type",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "combined"
   ],
   "default": "combined"
  },
  {
   "key": "slice_closing_radius",
   "label": "Slice closing radius",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0.049"
  },
  {
   "key": "slicing_mode",
   "label": "Slicing mode",
   "group": "Sonstiges",
   "type": "select",
   "options": [
    "regular"
   ],
   "default": "regular"
  },
  {
   "key": "slow_down_layers",
   "label": "Slow down layers",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "slowdown_for_curled_perimeters",
   "label": "Slowdown for curled perimeters",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "small_area_infill_flow_compensation",
   "label": "Small area infill flow compensation",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "small_area_infill_flow_compensation_model",
   "label": "Small area infill flow compensation model",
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
   "label": "Small perimeter speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "50%"
  },
  {
   "key": "small_perimeter_threshold",
   "label": "Small perimeter threshold",
   "group": "Sonstiges",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "smooth_speed_discontinuity_area",
   "label": "Smooth speed discontinuity area",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "solid_infill_direction",
   "label": "Solid infill direction",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "45"
  },
  {
   "key": "solid_infill_filament",
   "label": "Solid infill filament",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "solid_infill_rotate_template",
   "label": "Solid infill rotate template",
   "group": "Stärke",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "sparse_infill_acceleration",
   "label": "Beschleunigung Infill",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "sparse_infill_density",
   "label": "Infill-Dichte",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "15%"
  },
  {
   "key": "sparse_infill_filament",
   "label": "Sparse infill filament",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "sparse_infill_filament_id",
   "label": "Sparse infill filament id",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "sparse_infill_line_width",
   "label": "Linienbreite Infill",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "0.45"
  },
  {
   "key": "sparse_infill_pattern",
   "label": "Infill-Muster",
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
   "label": "Infill",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "150"
  },
  {
   "key": "spiral_finishing_flow_ratio",
   "label": "Spiral finishing flow ratio",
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
   "label": "Spiral mode max xy smoothing",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "200%"
  },
  {
   "key": "spiral_mode_smooth",
   "label": "Spiral mode smooth",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "spiral_starting_flow_ratio",
   "label": "Spiral starting flow ratio",
   "group": "Qualität",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "staggered_inner_seams",
   "label": "Staggered inner seams",
   "group": "Qualität",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "standby_temperature_delta",
   "label": "Standby temperature delta",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "-5"
  },
  {
   "key": "support_angle",
   "label": "Support angle",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_base_pattern",
   "label": "Support base pattern",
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
   "label": "Support base pattern spacing",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "2.5"
  },
  {
   "key": "support_bottom_interface_spacing",
   "label": "Support bottom interface spacing",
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
   "label": "Support critical regions only",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_expansion",
   "label": "Support expansion",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_filament",
   "label": "Support filament",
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
   "label": "Support interface filament",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_interface_loop_pattern",
   "label": "Support interface loop pattern",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_interface_not_for_body",
   "label": "Support interface not for body",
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
   "label": "Stütz-Schnittstelle",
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
   "label": "Support object first layer gap",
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
   "label": "Support remove small overhang",
   "group": "Stützen",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "support_speed",
   "label": "Stützen",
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
   "label": "Support threshold overlap",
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
   "label": "Thick bridges",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "thick_internal_bridges",
   "label": "Thick internal bridges",
   "group": "Stärke",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "timelapse_type",
   "label": "Timelapse type",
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
   "label": "Top solid infill flow ratio",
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
   "label": "Top surface filament id",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "top_surface_jerk",
   "label": "Top surface jerk",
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
   "label": "Obere Oberfläche",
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
   "label": "Travel jerk",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "9"
  },
  {
   "key": "travel_speed",
   "label": "Leerfahrt",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "200"
  },
  {
   "key": "travel_speed_z",
   "label": "Travel speed z",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "tree_support_adaptive_layer_height",
   "label": "Tree support adaptive layer height",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "tree_support_angle_slow",
   "label": "Tree support angle slow",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "25"
  },
  {
   "key": "tree_support_auto_brim",
   "label": "Tree support auto brim",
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
   "label": "Tree support branch angle organic",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "40"
  },
  {
   "key": "tree_support_branch_diameter",
   "label": "Tree support branch diameter",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "2"
  },
  {
   "key": "tree_support_branch_diameter_angle",
   "label": "Tree support branch diameter angle",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "5"
  },
  {
   "key": "tree_support_branch_diameter_double_wall",
   "label": "Tree support branch diameter double wall",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "3"
  },
  {
   "key": "tree_support_branch_diameter_organic",
   "label": "Tree support branch diameter organic",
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
   "label": "Tree support branch distance organic",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "tree_support_brim_width",
   "label": "Tree support brim width",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "3"
  },
  {
   "key": "tree_support_tip_diameter",
   "label": "Tree support tip diameter",
   "group": "Stützen",
   "type": "num",
   "options": null,
   "default": "0.8"
  },
  {
   "key": "tree_support_top_rate",
   "label": "Tree support top rate",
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
   "label": "Wall direction",
   "group": "Stärke",
   "type": "select",
   "options": [
    "auto"
   ],
   "default": "auto"
  },
  {
   "key": "wall_distribution_count",
   "label": "Wall distribution count",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "wall_filament",
   "label": "Wall filament",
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
   "label": "Wall infill order",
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
   "label": "Wall transition angle",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "wall_transition_filter_deviation",
   "label": "Wall transition filter deviation",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "25%"
  },
  {
   "key": "wall_transition_length",
   "label": "Wall transition length",
   "group": "Stärke",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "wipe_before_external_loop",
   "label": "Wipe before external loop",
   "group": "Sonstiges",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_on_loops",
   "label": "Wipe on loops",
   "group": "Sonstiges",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_speed",
   "label": "Wipe speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "80%"
  },
  {
   "key": "wipe_tower_bridging",
   "label": "Wipe tower bridging",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "10"
  },
  {
   "key": "wipe_tower_cone_angle",
   "label": "Wipe tower cone angle",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "15"
  },
  {
   "key": "wipe_tower_extra_flow",
   "label": "Wipe tower extra flow",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "100%"
  },
  {
   "key": "wipe_tower_extra_spacing",
   "label": "Wipe tower extra spacing",
   "group": "Multimaterial",
   "type": "num",
   "options": null,
   "default": "120%"
  },
  {
   "key": "wipe_tower_extruder",
   "label": "Wipe tower extruder",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_tower_filament",
   "label": "Wipe tower filament",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_tower_max_purge_speed",
   "label": "Wipe tower max purge speed",
   "group": "Geschwindigkeit",
   "type": "num",
   "options": null,
   "default": "90"
  },
  {
   "key": "wipe_tower_no_sparse_layers",
   "label": "Wipe tower no sparse layers",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wipe_tower_rotation_angle",
   "label": "Wipe tower rotation angle",
   "group": "Multimaterial",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "wiping_volumes_extruders",
   "label": "Wiping volumes extruders",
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
   "label": "Activate air filtration",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "activate_chamber_temp_control",
   "label": "Activate chamber temp control",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "adaptive_pressure_advance",
   "label": "Adaptive pressure advance",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "adaptive_pressure_advance_bridges",
   "label": "Adaptive pressure advance bridges",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "adaptive_pressure_advance_model",
   "label": "Adaptive pressure advance model",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "0,0,0\n0,0,0"
   ]
  },
  {
   "key": "adaptive_pressure_advance_overhangs",
   "label": "Adaptive pressure advance overhangs",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "additional_cooling_fan_speed",
   "label": "Additional cooling fan speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "bed_type",
   "label": "Bed type",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "Cool Plate"
   ]
  },
  {
   "key": "chamber_temperature",
   "label": "Chamber temperature",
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
   "label": "Complete print exhaust fan speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "70"
   ]
  },
  {
   "key": "cool_plate_temp",
   "label": "Bett Cool Plate",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "cool_plate_temp_initial_layer",
   "label": "Cool plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "default_filament_colour",
   "label": "Default filament colour",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    ""
   ]
  },
  {
   "key": "dont_slow_down_outer_wall",
   "label": "Dont slow down outer wall",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "during_print_exhaust_fan_speed",
   "label": "During print exhaust fan speed",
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
   "label": "Pressure Advance aktiv",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "eng_plate_temp",
   "label": "Eng plate temp",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "eng_plate_temp_initial_layer",
   "label": "Eng plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "fan_cooling_layer_time",
   "label": "Fan cooling layer time",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "fan_cooling_layer_time_BRASS",
   "label": "Fan cooling layer time brass",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "30"
   ]
  },
  {
   "key": "fan_cooling_layer_time_HS",
   "label": "Fan cooling layer time hs",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "30"
   ]
  },
  {
   "key": "fan_max_speed",
   "label": "Bauteillüfter max",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "100"
   ]
  },
  {
   "key": "fan_max_speed_BRASS",
   "label": "Fan max speed brass",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "fan_max_speed_HS",
   "label": "Fan max speed hs",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "fan_min_speed",
   "label": "Bauteillüfter min",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "35"
   ]
  },
  {
   "key": "fan_min_speed_BRASS",
   "label": "Fan min speed brass",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "40"
   ]
  },
  {
   "key": "fan_min_speed_HS",
   "label": "Fan min speed hs",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "40"
   ]
  },
  {
   "key": "fan_p2_after_x_layers",
   "label": "Fan p2 after x layers",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "fan_p2_before_x_layers",
   "label": "Fan p2 before x layers",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "fan_p2_speed_before_x_layers",
   "label": "Fan p2 speed before x layers",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "50"
   ]
  },
  {
   "key": "fan_speed_after_x_layers",
   "label": "Fan speed after x layers",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_adhesiveness_category",
   "label": "Filament adhesiveness category",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "200"
   ]
  },
  {
   "key": "filament_change_length",
   "label": "Filament change length",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "10"
   ]
  },
  {
   "key": "filament_cooling_final_speed",
   "label": "Filament cooling final speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_cooling_initial_speed",
   "label": "Filament cooling initial speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_cooling_moves",
   "label": "Filament cooling moves",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_cost",
   "label": "Filament cost",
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
   "label": "Filament deretraction speed",
   "group": "Retraction",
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
   "label": "Flow-Verhältnis",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "filament_flush_temp",
   "label": "Filament flush temp",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_flush_volumetric_speed",
   "label": "Filament flush volumetric speed",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_is_support",
   "label": "Filament is support",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_loading_speed",
   "label": "Filament loading speed",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_loading_speed_start",
   "label": "Filament loading speed start",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_long_retractions_when_cut",
   "label": "Filament long retractions when cut",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_max_volumetric_speed",
   "label": "Max. volumetrische Geschwindigkeit",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "12"
   ]
  },
  {
   "key": "filament_minimal_purge_on_wipe_tower",
   "label": "Filament minimal purge on wipe tower",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "15"
   ]
  },
  {
   "key": "filament_multitool_ramming",
   "label": "Filament multitool ramming",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_multitool_ramming_flow",
   "label": "Filament multitool ramming flow",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_multitool_ramming_volume",
   "label": "Filament multitool ramming volume",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_notes",
   "label": "Filament notes",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    ""
   ]
  },
  {
   "key": "filament_prime_volume",
   "label": "Filament prime volume",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "45"
   ]
  },
  {
   "key": "filament_ramming_parameters",
   "label": "Filament ramming parameters",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "120 100 6.6 6.8 7.2 7.6 7.9 8.2 8.7 9.4 9.9 10.0| 0.05 6.6 0.45 6.8 0.95 7.8 1.45 8.3 1.95 9.7 2.45 10 2.95 7.6 3.45 7.6 3.95 7.6 4.45 7.6 4.95 7.6"
   ]
  },
  {
   "key": "filament_ramming_volumetric_speed",
   "label": "Filament ramming volumetric speed",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "-1"
   ]
  },
  {
   "key": "filament_retract_before_wipe",
   "label": "Filament retract before wipe",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_lift_above",
   "label": "Filament retract lift above",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_lift_below",
   "label": "Filament retract lift below",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_lift_enforce",
   "label": "Filament retract lift enforce",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_restart_extra",
   "label": "Filament retract restart extra",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retract_when_changing_layer",
   "label": "Filament retract when changing layer",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retraction_distances_when_cut",
   "label": "Filament retraction distances when cut",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retraction_length",
   "label": "Retraction-Länge",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retraction_minimum_travel",
   "label": "Filament retraction minimum travel",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_retraction_speed",
   "label": "Retraction-Geschwindigkeit",
   "group": "Retraction",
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
   "label": "Filament shrinkage compensation z",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "100%"
   ]
  },
  {
   "key": "filament_soluble",
   "label": "Filament soluble",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_stamping_distance",
   "label": "Filament stamping distance",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_stamping_loading_speed",
   "label": "Filament stamping loading speed",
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
   "label": "Filament toolchange delay",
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
   "label": "Filament unloading speed",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_unloading_speed_start",
   "label": "Filament unloading speed start",
   "group": "Filamentwechsel",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "filament_vendor",
   "label": "Filament vendor",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "Generic"
   ]
  },
  {
   "key": "filament_wipe",
   "label": "Filament wipe",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_wipe_distance",
   "label": "Filament wipe distance",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_z_hop",
   "label": "Z-Hop (leer = Druckerprofil)",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "nil"
   ]
  },
  {
   "key": "filament_z_hop_types",
   "label": "Filament z hop types",
   "group": "Retraction",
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
   "label": "Betttemperatur (PEI)",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "hot_plate_temp_initial_layer",
   "label": "Bett erste Schicht",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "60"
   ]
  },
  {
   "key": "idle_temperature",
   "label": "Idle temperature",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "internal_bridge_fan_speed",
   "label": "Internal bridge fan speed",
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
   "label": "Nozzle temperature brass",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "270"
   ]
  },
  {
   "key": "nozzle_temperature_HS",
   "label": "Nozzle temperature hs",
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
   "label": "Nozzle temperature initial layer brass",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "270"
   ]
  },
  {
   "key": "nozzle_temperature_initial_layer_HS",
   "label": "Nozzle temperature initial layer hs",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "270"
   ]
  },
  {
   "key": "nozzle_temperature_range_high",
   "label": "Nozzle temperature range high",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "260"
   ]
  },
  {
   "key": "nozzle_temperature_range_low",
   "label": "Nozzle temperature range low",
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
   "label": "Overhang fan threshold",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "95%"
   ]
  },
  {
   "key": "pellet_flow_coefficient",
   "label": "Pellet flow coefficient",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "0.4157"
   ]
  },
  {
   "key": "pressure_advance",
   "label": "Pressure Advance",
   "group": "Flow & Pressure Advance",
   "type": "list",
   "options": null,
   "default": [
    "0.056"
   ]
  },
  {
   "key": "reduce_fan_stop_start_freq",
   "label": "Reduce fan stop start freq",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "required_nozzle_HRC",
   "label": "Required nozzle hrc",
   "group": "Filament allgemein",
   "type": "list",
   "options": null,
   "default": [
    "3"
   ]
  },
  {
   "key": "slow_down_for_layer_cooling",
   "label": "Slow down for layer cooling",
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
   "label": "Slow down layer time brass",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "12"
   ]
  },
  {
   "key": "slow_down_layer_time_HS",
   "label": "Slow down layer time hs",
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
   "label": "Supertack plate temp",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "35"
   ]
  },
  {
   "key": "supertack_plate_temp_initial_layer",
   "label": "Supertack plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "35"
   ]
  },
  {
   "key": "support_material_interface_fan_speed",
   "label": "Support material interface fan speed",
   "group": "Kühlung",
   "type": "list",
   "options": null,
   "default": [
    "-1"
   ]
  },
  {
   "key": "temperature_vitrification",
   "label": "Temperature vitrification",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "100"
   ]
  },
  {
   "key": "textured_cool_plate_temp",
   "label": "Textured cool plate temp",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "40"
   ]
  },
  {
   "key": "textured_cool_plate_temp_initial_layer",
   "label": "Textured cool plate temp initial layer",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "40"
   ]
  },
  {
   "key": "textured_plate_temp",
   "label": "Bett Textured PEI",
   "group": "Temperaturen",
   "type": "list",
   "options": null,
   "default": [
    "70"
   ]
  },
  {
   "key": "textured_plate_temp_initial_layer",
   "label": "Textured plate temp initial layer",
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
   "label": "Adaptive bed mesh margin",
   "group": "Bauraum & Düse",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "auxiliary_fan",
   "label": "Auxiliary fan",
   "group": "Lüfter",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "bbl_use_printhost",
   "label": "Bbl use printhost",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "bed_exclude_area",
   "label": "Bed exclude area",
   "group": "Bauraum & Düse",
   "type": "list",
   "options": null,
   "default": []
  },
  {
   "key": "bed_mesh_max",
   "label": "Bed mesh max",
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
   "label": "Bed mesh min",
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
   "label": "Bed mesh probe distance",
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
   "label": "Before layer change gcode",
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
   "label": "Change extrusion role gcode",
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
   "label": "Cooling tube length",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "cooling_tube_retraction",
   "label": "Cooling tube retraction",
   "group": "Retraction",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "deretraction_speed",
   "label": "Deretraction speed",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "30"
   ]
  },
  {
   "key": "disable_m73",
   "label": "Disable m73",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "emit_machine_limits_to_gcode",
   "label": "Emit machine limits to gcode",
   "group": "G-Code",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "enable_filament_ramming",
   "label": "Enable filament ramming",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "enable_long_retraction_when_cut",
   "label": "Enable long retraction when cut",
   "group": "Retraction",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "extra_loading_move",
   "label": "Extra loading move",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "extruder_clearance_height_to_lid",
   "label": "Extruder clearance height to lid",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "140"
  },
  {
   "key": "extruder_clearance_height_to_rod",
   "label": "Extruder clearance height to rod",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "36"
  },
  {
   "key": "extruder_clearance_radius",
   "label": "Extruder clearance radius",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "65"
  },
  {
   "key": "extruder_colour",
   "label": "Extruder colour",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "#018001"
   ]
  },
  {
   "key": "extruder_offset",
   "label": "Extruder offset",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0x0"
   ]
  },
  {
   "key": "fan_kickstart",
   "label": "Fan kickstart",
   "group": "Lüfter",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "fan_speedup_overhangs",
   "label": "Fan speedup overhangs",
   "group": "Lüfter",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "fan_speedup_time",
   "label": "Fan speedup time",
   "group": "Lüfter",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "gcode_flavor",
   "label": "G-Code-Flavor",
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
   "label": "Head wrap detect zone",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": []
  },
  {
   "key": "high_current_on_filament_swap",
   "label": "High current on filament swap",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "host_type",
   "label": "Host type",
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
   "label": "Long retractions when cut",
   "group": "Retraction",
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
   "label": "Machine load filament time",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "126.423"
  },
  {
   "key": "machine_max_acceleration_e",
   "label": "Machine max acceleration e",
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
   "label": "Machine max acceleration extruding",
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
   "label": "Machine max acceleration retracting",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "5000",
    "5000"
   ]
  },
  {
   "key": "machine_max_acceleration_travel",
   "label": "Machine max acceleration travel",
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
   "label": "Machine max acceleration x",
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
   "label": "Machine max acceleration y",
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
   "label": "Machine max acceleration z",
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
   "label": "Machine max jerk e",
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
   "label": "Machine max jerk x",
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
   "label": "Machine max jerk y",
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
   "label": "Machine max jerk z",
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
   "label": "Machine max junction deviation",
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
   "label": "Machine max speed e",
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
   "label": "Machine max speed x",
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
   "label": "Machine max speed y",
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
   "label": "Machine max speed z",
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
   "label": "Machine min extruding rate",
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
   "label": "Machine min travel rate",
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
   "label": "Machine pause gcode",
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
   "label": "Machine tool change time",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "machine_unload_filament_time",
   "label": "Machine unload filament time",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "manual_filament_change",
   "label": "Manual filament change",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "max_layer_height",
   "label": "Max layer height",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "0.3"
   ]
  },
  {
   "key": "min_layer_height",
   "label": "Min layer height",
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
   "label": "Nozzle height",
   "group": "Bauraum & Düse",
   "type": "num",
   "options": null,
   "default": "4"
  },
  {
   "key": "nozzle_hrc",
   "label": "Nozzle hrc",
   "group": "Bauraum & Düse",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "nozzle_type",
   "label": "Nozzle type",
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
   "label": "Nozzle volume",
   "group": "Bauraum & Düse",
   "type": "num",
   "options": null,
   "default": "71.6"
  },
  {
   "key": "parking_pos_retraction",
   "label": "Parking pos retraction",
   "group": "Retraction",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "pellet_modded_printer",
   "label": "Pellet modded printer",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "preferred_orientation",
   "label": "Preferred orientation",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "printable_area",
   "label": "Printable area",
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
   "label": "Printer flush multiplier",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "printer_model",
   "label": "Printer model",
   "group": "Drucker allgemein",
   "type": "text",
   "options": null,
   "default": "Anycubic Kobra S1"
  },
  {
   "key": "printer_notes",
   "label": "Printer notes",
   "group": "Drucker allgemein",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "printer_structure",
   "label": "Printer structure",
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
   "label": "Printer technology",
   "group": "Drucker allgemein",
   "type": "select",
   "options": [
    "FFF"
   ],
   "default": "FFF"
  },
  {
   "key": "printer_variant",
   "label": "Printer variant",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0.4"
  },
  {
   "key": "printhost_ssl_ignore_revoke",
   "label": "Printhost ssl ignore revoke",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "printing_by_object_gcode",
   "label": "Printing by object gcode",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "purge_in_prime_tower",
   "label": "Purge in prime tower",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "retract_before_wipe",
   "label": "Retract before wipe",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "70%"
   ]
  },
  {
   "key": "retract_length_toolchange",
   "label": "Retract length toolchange",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "2"
   ]
  },
  {
   "key": "retract_lift_above",
   "label": "Retract lift above",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "0.3"
   ]
  },
  {
   "key": "retract_lift_below",
   "label": "Retract lift below",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "249"
   ]
  },
  {
   "key": "retract_lift_enforce",
   "label": "Retract lift enforce",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "All Surfaces"
   ]
  },
  {
   "key": "retract_on_top_layer",
   "label": "Retract on top layer",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "retract_restart_extra",
   "label": "Retract restart extra",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "retract_restart_extra_toolchange",
   "label": "Retract restart extra toolchange",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "0"
   ]
  },
  {
   "key": "retract_when_changing_layer",
   "label": "Retract when changing layer",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "retraction_distances_when_cut",
   "label": "Retraction distances when cut",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "18"
   ]
  },
  {
   "key": "retraction_length",
   "label": "Retraction-Länge",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "0.8"
   ]
  },
  {
   "key": "retraction_minimum_travel",
   "label": "Retraction minimum travel",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "retraction_speed",
   "label": "Retraction-Geschwindigkeit",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "30"
   ]
  },
  {
   "key": "scan_first_layer",
   "label": "Scan first layer",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "single_extruder_multi_material",
   "label": "Single extruder multi material",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "support_air_filtration",
   "label": "Support air filtration",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "support_chamber_temp_control",
   "label": "Support chamber temp control",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "support_multi_bed_types",
   "label": "Support multi bed types",
   "group": "Bauraum & Düse",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "template_custom_gcode",
   "label": "Template custom gcode",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "thumbnails_internal",
   "label": "Thumbnails internal",
   "group": "Drucker allgemein",
   "type": "select",
   "options": [
    "512x512/PNG/top"
   ],
   "default": "512x512/PNG/top"
  },
  {
   "key": "thumbnails_internal_switch",
   "label": "Thumbnails internal switch",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "1"
  },
  {
   "key": "time_cost",
   "label": "Time cost",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  },
  {
   "key": "time_lapse_gcode",
   "label": "Time lapse gcode",
   "group": "G-Code",
   "type": "text",
   "options": null,
   "default": ""
  },
  {
   "key": "travel_slope",
   "label": "Travel slope",
   "group": "Drucker allgemein",
   "type": "list",
   "options": null,
   "default": [
    "3"
   ]
  },
  {
   "key": "use_firmware_retraction",
   "label": "Use firmware retraction",
   "group": "Retraction",
   "type": "check",
   "options": null,
   "default": "0"
  },
  {
   "key": "use_relative_e_distances",
   "label": "Use relative e distances",
   "group": "Drucker allgemein",
   "type": "check",
   "options": null,
   "default": "1"
  },
  {
   "key": "wipe",
   "label": "Wipe",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "wipe_distance",
   "label": "Wipe distance",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "1"
   ]
  },
  {
   "key": "z_hop",
   "label": "Z-Hop",
   "group": "Retraction",
   "type": "list",
   "options": null,
   "default": [
    "0.4"
   ]
  },
  {
   "key": "z_hop_types",
   "label": "Z hop types",
   "group": "Retraction",
   "type": "select",
   "options": [
    "Normal Lift"
   ],
   "default": "Normal Lift"
  },
  {
   "key": "z_offset",
   "label": "Z offset",
   "group": "Drucker allgemein",
   "type": "num",
   "options": null,
   "default": "0"
  }
 ]
};
var SETTINGS_COUNTS = {"process": 300, "filament": 116, "machine": 109, "total": 525};
if (typeof module !== 'undefined') module.exports = { SETTINGS_CATALOG, SETTINGS_COUNTS };
