package de.oskar.druckarchiv;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import app.orcaandroid.core.OrcaNative;
import app.orcaandroid.core.ProgressListener;

/**
 * Echte Orca-Slicer-Engine (libslic3r) in der App.
 * Alle Engine-Aufrufe laufen auf einem einzigen Hintergrund-Thread,
 * die Engine ist nicht re-entrant. Ressourcen/Profile werden beim
 * ersten Slicen aus den Assets entpackt.
 */
public class Slicer implements ProgressListener {
    public interface Callback {
        void onProgress(int percent, String text);
        void onDone(String resultJson);
    }

    private static final String ENGINE_VERSION = "orca-0.1.9-v1";

    /* Standard-Keys (115) mit strengen Wertregeln wie bisher.
       Experten-Keys (Katalog unten) dürfen längere Werte haben
       (G-Code, Vorlagen, Listen), aber keine Steuerzeichen. */
    private static final java.util.Set<String> STRICT_PROCESS_KEYS =
        new java.util.HashSet<>(java.util.Arrays.asList(
            "layer_height",
            "wall_loops",
            "sparse_infill_density",
            "sparse_infill_pattern",
            "enable_support",
            "support_type",
            "brim_type",
            "initial_layer_print_height",
            "initial_layer_line_width",
            "line_width",
            "outer_wall_line_width",
            "inner_wall_line_width",
            "sparse_infill_line_width",
            "top_surface_line_width",
            "support_line_width",
            "wall_generator",
            "wall_sequence",
            "seam_position",
            "precise_outer_wall",
            "gap_fill_target",
            "detect_thin_wall",
            "resolution",
            "top_shell_layers",
            "bottom_shell_layers",
            "top_shell_thickness",
            "bottom_shell_thickness",
            "top_surface_pattern",
            "bottom_surface_pattern",
            "only_one_wall_top",
            "only_one_wall_first_layer",
            "ironing_type",
            "ironing_flow",
            "ironing_spacing",
            "ironing_speed",
            "ironing_pattern",
            "infill_wall_overlap",
            "top_bottom_infill_wall_overlap",
            "infill_direction",
            "infill_combination",
            "minimum_sparse_infill_area",
            "internal_solid_infill_pattern",
            "support_style",
            "support_threshold_angle",
            "support_on_build_plate_only",
            "support_top_z_distance",
            "support_bottom_z_distance",
            "support_object_xy_distance",
            "support_interface_top_layers",
            "support_interface_bottom_layers",
            "support_interface_pattern",
            "support_interface_spacing",
            "tree_support_wall_count",
            "tree_support_branch_angle",
            "tree_support_branch_distance",
            "brim_width",
            "brim_object_gap",
            "skirt_loops",
            "skirt_distance",
            "skirt_height",
            "raft_layers",
            "raft_expansion",
            "initial_layer_speed",
            "initial_layer_infill_speed",
            "outer_wall_speed",
            "inner_wall_speed",
            "sparse_infill_speed",
            "internal_solid_infill_speed",
            "top_surface_speed",
            "support_speed",
            "support_interface_speed",
            "bridge_speed",
            "gap_infill_speed",
            "travel_speed",
            "default_acceleration",
            "initial_layer_acceleration",
            "outer_wall_acceleration",
            "inner_wall_acceleration",
            "sparse_infill_acceleration",
            "top_surface_acceleration",
            "travel_acceleration",
            "default_jerk",
            "elefant_foot_compensation",
            "xy_contour_compensation",
            "xy_hole_compensation",
            "is_infill_first",
            "fuzzy_skin",
            "fuzzy_skin_thickness",
            "fuzzy_skin_point_distance",
            "spiral_mode",
            "print_flow_ratio",
            "curr_bed_type"));
    private static final java.util.Set<String> STRICT_FILAMENT_KEYS =
        new java.util.HashSet<>(java.util.Arrays.asList(
            "nozzle_temperature",
            "hot_plate_temp",
            "nozzle_temperature_initial_layer",
            "hot_plate_temp_initial_layer",
            "fan_min_speed",
            "fan_max_speed",
            "overhang_fan_speed",
            "enable_overhang_bridge_fan",
            "close_fan_the_first_x_layers",
            "full_fan_speed_layer",
            "slow_down_layer_time",
            "slow_down_min_speed",
            "filament_flow_ratio",
            "enable_pressure_advance",
            "pressure_advance",
            "filament_max_volumetric_speed",
            "filament_retraction_length",
            "filament_retraction_speed",
            "filament_z_hop",
            "filament_diameter",
            "filament_density",
            "filament_shrink",
            "cool_plate_temp",
            "textured_plate_temp"));


    /* Experten-Katalog v2.5.0 (settings-catalog.js, generiert aus
       den echten Anycubic/Orca-Profilen): Prozess 300 Keys plus
       curr_bed_type aus der Standard-Ansicht, Filament 116,
       Drucker 109. Nur diese Keys dürfen als Overrides kommen;
       alles andere wird abgelehnt statt an die Engine gereicht. */
    /* Prozess: 300 Katalog-Keys + curr_bed_type */
    private static final java.util.Set<String> PROCESS_KEYS =
        new java.util.HashSet<>(java.util.Arrays.asList(
            "accel_to_decel_enable", "accel_to_decel_factor", "alternate_extra_wall",
            "bottom_shell_layers", "bottom_shell_thickness", "bottom_solid_infill_flow_ratio",
            "bottom_surface_filament_id", "bottom_surface_pattern", "bridge_acceleration",
            "bridge_angle", "bridge_density", "bridge_flow",
            "bridge_no_support", "bridge_speed", "brim_ears_detection_length",
            "brim_ears_max_angle", "brim_object_gap", "brim_type",
            "brim_width", "counterbore_hole_bridging", "default_acceleration",
            "default_jerk", "detect_narrow_internal_solid_infill", "detect_overhang_wall",
            "detect_thin_wall", "dont_filter_internal_bridges", "draft_shield",
            "elefant_foot_compensation", "elefant_foot_compensation_layers", "enable_arc_fitting",
            "enable_extra_bridge_layer", "enable_overhang_speed", "enable_prime_tower",
            "enable_support", "enforce_support_layers", "ensure_vertical_shell_thickness",
            "exclude_object", "extra_perimeters_on_overhangs", "extrusion_rate_smoothing_external_perimeter_only",
            "filename_format", "filter_out_gap_fill", "flush_into_infill",
            "flush_into_objects", "flush_into_support", "fuzzy_skin",
            "fuzzy_skin_first_layer", "fuzzy_skin_noise_type", "fuzzy_skin_octaves",
            "fuzzy_skin_persistence", "fuzzy_skin_point_distance", "fuzzy_skin_scale",
            "fuzzy_skin_thickness", "gap_fill_target", "gap_infill_speed",
            "gcode_add_line_number", "gcode_comments", "gcode_label_objects",
            "hole_to_polyhole", "hole_to_polyhole_threshold", "hole_to_polyhole_twisted",
            "independent_support_layer_height", "infill_anchor", "infill_anchor_max",
            "infill_combination", "infill_combination_max_layer_height", "infill_direction",
            "infill_jerk", "infill_wall_overlap", "initial_layer_acceleration",
            "initial_layer_infill_speed", "initial_layer_jerk", "initial_layer_line_width",
            "initial_layer_min_bead_width", "initial_layer_print_height", "initial_layer_speed",
            "initial_layer_travel_speed", "inner_wall_acceleration", "inner_wall_filament_id",
            "inner_wall_jerk", "inner_wall_line_width", "inner_wall_speed",
            "interface_shells", "interlocking_beam", "interlocking_beam_layer_count",
            "interlocking_beam_width", "interlocking_boundary_avoidance", "interlocking_depth",
            "interlocking_orientation", "internal_bridge_angle", "internal_bridge_density",
            "internal_bridge_flow", "internal_bridge_speed", "internal_solid_filament_id",
            "internal_solid_infill_acceleration", "internal_solid_infill_line_width", "internal_solid_infill_pattern",
            "internal_solid_infill_speed", "ironing_angle", "ironing_flow",
            "ironing_inset", "ironing_pattern", "ironing_spacing",
            "ironing_speed", "ironing_type", "is_infill_first",
            "lattice_angle_1", "lattice_angle_2", "layer_height",
            "line_width", "make_overhang_printable", "make_overhang_printable_angle",
            "make_overhang_printable_hole_size", "max_bridge_length", "max_travel_detour_distance",
            "max_volumetric_extrusion_rate_slope", "max_volumetric_extrusion_rate_slope_segment_length", "min_bead_width",
            "min_feature_size", "min_length_factor", "min_skirt_length",
            "min_width_top_surface", "minimum_sparse_infill_area", "mmu_segmented_region_interlocking_depth",
            "mmu_segmented_region_max_width", "notes", "only_one_wall_first_layer",
            "only_one_wall_top", "ooze_prevention", "outer_wall_acceleration",
            "outer_wall_filament_id", "outer_wall_jerk", "outer_wall_line_width",
            "outer_wall_speed", "overhang_1_4_speed", "overhang_2_4_speed",
            "overhang_3_4_speed", "overhang_4_4_speed", "overhang_reverse",
            "overhang_reverse_internal_only", "overhang_reverse_threshold", "post_process",
            "precise_outer_wall", "precise_z_height", "preheat_steps",
            "preheat_time", "prime_tower_brim_width", "prime_tower_extra_rib_length",
            "prime_tower_fillet_wall", "prime_tower_flat_ironing", "prime_tower_infill_gap",
            "prime_tower_max_speed", "prime_tower_rib_wall", "prime_tower_rib_width",
            "prime_tower_skip_points", "prime_tower_width", "prime_volume",
            "print_flow_ratio", "print_order", "print_sequence",
            "raft_contact_distance", "raft_expansion", "raft_first_layer_density",
            "raft_first_layer_expansion", "raft_layers", "reduce_crossing_wall",
            "reduce_infill_retraction", "resolution", "role_based_wipe_speed",
            "rotate_solid_infill_direction", "scarf_angle_threshold", "scarf_joint_flow_ratio",
            "scarf_joint_speed", "scarf_overhang_threshold", "seam_gap",
            "seam_position", "seam_slope_conditional", "seam_slope_entire_loop",
            "seam_slope_inner_walls", "seam_slope_min_length", "seam_slope_start_height",
            "seam_slope_steps", "seam_slope_type", "single_extruder_multi_material_priming",
            "single_loop_draft_shield", "skirt_distance", "skirt_height",
            "skirt_loops", "skirt_speed", "skirt_start_angle",
            "skirt_type", "slice_closing_radius", "slicing_mode",
            "slow_down_layers", "slowdown_for_curled_perimeters", "small_area_infill_flow_compensation",
            "small_area_infill_flow_compensation_model", "small_perimeter_speed", "small_perimeter_threshold",
            "smooth_speed_discontinuity_area", "solid_infill_direction", "solid_infill_filament",
            "solid_infill_rotate_template", "sparse_infill_acceleration", "sparse_infill_density",
            "sparse_infill_filament", "sparse_infill_filament_id", "sparse_infill_line_width",
            "sparse_infill_pattern", "sparse_infill_speed", "spiral_finishing_flow_ratio",
            "spiral_mode", "spiral_mode_max_xy_smoothing", "spiral_mode_smooth",
            "spiral_starting_flow_ratio", "staggered_inner_seams", "standby_temperature_delta",
            "support_angle", "support_base_pattern", "support_base_pattern_spacing",
            "support_bottom_interface_spacing", "support_bottom_z_distance", "support_critical_regions_only",
            "support_expansion", "support_filament", "support_interface_bottom_layers",
            "support_interface_filament", "support_interface_loop_pattern", "support_interface_not_for_body",
            "support_interface_pattern", "support_interface_spacing", "support_interface_speed",
            "support_interface_top_layers", "support_line_width", "support_object_first_layer_gap",
            "support_object_xy_distance", "support_on_build_plate_only", "support_remove_small_overhang",
            "support_speed", "support_style", "support_threshold_angle",
            "support_threshold_overlap", "support_top_z_distance", "support_type",
            "thick_bridges", "thick_internal_bridges", "timelapse_type",
            "top_bottom_infill_wall_overlap", "top_shell_layers", "top_shell_thickness",
            "top_solid_infill_flow_ratio", "top_surface_acceleration", "top_surface_filament_id",
            "top_surface_jerk", "top_surface_line_width", "top_surface_pattern",
            "top_surface_speed", "travel_acceleration", "travel_jerk",
            "travel_speed", "travel_speed_z", "tree_support_adaptive_layer_height",
            "tree_support_angle_slow", "tree_support_auto_brim", "tree_support_branch_angle",
            "tree_support_branch_angle_organic", "tree_support_branch_diameter", "tree_support_branch_diameter_angle",
            "tree_support_branch_diameter_double_wall", "tree_support_branch_diameter_organic", "tree_support_branch_distance",
            "tree_support_branch_distance_organic", "tree_support_brim_width", "tree_support_tip_diameter",
            "tree_support_top_rate", "tree_support_wall_count", "wall_direction",
            "wall_distribution_count", "wall_filament", "wall_generator",
            "wall_infill_order", "wall_loops", "wall_sequence",
            "wall_transition_angle", "wall_transition_filter_deviation", "wall_transition_length",
            "wipe_before_external_loop", "wipe_on_loops", "wipe_speed",
            "wipe_tower_bridging", "wipe_tower_cone_angle", "wipe_tower_extra_flow",
            "wipe_tower_extra_spacing", "wipe_tower_extruder", "wipe_tower_filament",
            "wipe_tower_max_purge_speed", "wipe_tower_no_sparse_layers", "wipe_tower_rotation_angle",
            "wiping_volumes_extruders", "xy_contour_compensation", "xy_hole_compensation",
            "curr_bed_type"));
    /* Filament: 116 Katalog-Keys */
    private static final java.util.Set<String> FILAMENT_KEYS =
        new java.util.HashSet<>(java.util.Arrays.asList(
            "activate_air_filtration", "activate_chamber_temp_control", "adaptive_pressure_advance",
            "adaptive_pressure_advance_bridges", "adaptive_pressure_advance_model", "adaptive_pressure_advance_overhangs",
            "additional_cooling_fan_speed", "bed_type", "chamber_temperature",
            "close_fan_the_first_x_layers", "complete_print_exhaust_fan_speed", "cool_plate_temp",
            "cool_plate_temp_initial_layer", "default_filament_colour", "dont_slow_down_outer_wall",
            "during_print_exhaust_fan_speed", "enable_overhang_bridge_fan", "enable_pressure_advance",
            "eng_plate_temp", "eng_plate_temp_initial_layer", "fan_cooling_layer_time",
            "fan_cooling_layer_time_BRASS", "fan_cooling_layer_time_HS", "fan_max_speed",
            "fan_max_speed_BRASS", "fan_max_speed_HS", "fan_min_speed",
            "fan_min_speed_BRASS", "fan_min_speed_HS", "fan_p2_after_x_layers",
            "fan_p2_before_x_layers", "fan_p2_speed_before_x_layers", "fan_speed_after_x_layers",
            "filament_adhesiveness_category", "filament_change_length", "filament_cooling_final_speed",
            "filament_cooling_initial_speed", "filament_cooling_moves", "filament_cost",
            "filament_density", "filament_deretraction_speed", "filament_diameter",
            "filament_end_gcode", "filament_flow_ratio", "filament_flush_temp",
            "filament_flush_volumetric_speed", "filament_is_support", "filament_loading_speed",
            "filament_loading_speed_start", "filament_long_retractions_when_cut", "filament_max_volumetric_speed",
            "filament_minimal_purge_on_wipe_tower", "filament_multitool_ramming", "filament_multitool_ramming_flow",
            "filament_multitool_ramming_volume", "filament_notes", "filament_prime_volume",
            "filament_ramming_parameters", "filament_ramming_volumetric_speed", "filament_retract_before_wipe",
            "filament_retract_lift_above", "filament_retract_lift_below", "filament_retract_lift_enforce",
            "filament_retract_restart_extra", "filament_retract_when_changing_layer", "filament_retraction_distances_when_cut",
            "filament_retraction_length", "filament_retraction_minimum_travel", "filament_retraction_speed",
            "filament_shrink", "filament_shrinkage_compensation_z", "filament_soluble",
            "filament_stamping_distance", "filament_stamping_loading_speed", "filament_start_gcode",
            "filament_toolchange_delay", "filament_type", "filament_unloading_speed",
            "filament_unloading_speed_start", "filament_vendor", "filament_wipe",
            "filament_wipe_distance", "filament_z_hop", "filament_z_hop_types",
            "full_fan_speed_layer", "hot_plate_temp", "hot_plate_temp_initial_layer",
            "idle_temperature", "internal_bridge_fan_speed", "nozzle_temperature",
            "nozzle_temperature_BRASS", "nozzle_temperature_HS", "nozzle_temperature_initial_layer",
            "nozzle_temperature_initial_layer_BRASS", "nozzle_temperature_initial_layer_HS", "nozzle_temperature_range_high",
            "nozzle_temperature_range_low", "overhang_fan_speed", "overhang_fan_threshold",
            "pellet_flow_coefficient", "pressure_advance", "reduce_fan_stop_start_freq",
            "required_nozzle_HRC", "slow_down_for_layer_cooling", "slow_down_layer_time",
            "slow_down_layer_time_BRASS", "slow_down_layer_time_HS", "slow_down_min_speed",
            "supertack_plate_temp", "supertack_plate_temp_initial_layer", "support_material_interface_fan_speed",
            "temperature_vitrification", "textured_cool_plate_temp", "textured_cool_plate_temp_initial_layer",
            "textured_plate_temp", "textured_plate_temp_initial_layer"));
    /* Drucker: 109 Katalog-Keys (nur Validierung/Export) */
    private static final java.util.Set<String> MACHINE_KEYS =
        new java.util.HashSet<>(java.util.Arrays.asList(
            "adaptive_bed_mesh_margin", "auxiliary_fan", "bbl_use_printhost",
            "bed_exclude_area", "bed_mesh_max", "bed_mesh_min",
            "bed_mesh_probe_distance", "before_layer_change_gcode", "change_extrusion_role_gcode",
            "change_filament_gcode", "cooling_tube_length", "cooling_tube_retraction",
            "deretraction_speed", "disable_m73", "emit_machine_limits_to_gcode",
            "enable_filament_ramming", "enable_long_retraction_when_cut", "extra_loading_move",
            "extruder_clearance_height_to_lid", "extruder_clearance_height_to_rod", "extruder_clearance_radius",
            "extruder_colour", "extruder_offset", "fan_kickstart",
            "fan_speedup_overhangs", "fan_speedup_time", "gcode_flavor",
            "head_wrap_detect_zone", "high_current_on_filament_swap", "host_type",
            "layer_change_gcode", "long_retractions_when_cut", "machine_end_gcode",
            "machine_load_filament_time", "machine_max_acceleration_e", "machine_max_acceleration_extruding",
            "machine_max_acceleration_retracting", "machine_max_acceleration_travel", "machine_max_acceleration_x",
            "machine_max_acceleration_y", "machine_max_acceleration_z", "machine_max_jerk_e",
            "machine_max_jerk_x", "machine_max_jerk_y", "machine_max_jerk_z",
            "machine_max_junction_deviation", "machine_max_speed_e", "machine_max_speed_x",
            "machine_max_speed_y", "machine_max_speed_z", "machine_min_extruding_rate",
            "machine_min_travel_rate", "machine_pause_gcode", "machine_start_gcode",
            "machine_tool_change_time", "machine_unload_filament_time", "manual_filament_change",
            "max_layer_height", "min_layer_height", "nozzle_diameter",
            "nozzle_height", "nozzle_hrc", "nozzle_type",
            "nozzle_volume", "parking_pos_retraction", "pellet_modded_printer",
            "preferred_orientation", "printable_area", "printable_height",
            "printer_flush_multiplier", "printer_model", "printer_notes",
            "printer_structure", "printer_technology", "printer_variant",
            "printhost_ssl_ignore_revoke", "printing_by_object_gcode", "purge_in_prime_tower",
            "retract_before_wipe", "retract_length_toolchange", "retract_lift_above",
            "retract_lift_below", "retract_lift_enforce", "retract_on_top_layer",
            "retract_restart_extra", "retract_restart_extra_toolchange", "retract_when_changing_layer",
            "retraction_distances_when_cut", "retraction_length", "retraction_minimum_travel",
            "retraction_speed", "scan_first_layer", "single_extruder_multi_material",
            "support_air_filtration", "support_chamber_temp_control", "support_multi_bed_types",
            "template_custom_gcode", "thumbnails_internal", "thumbnails_internal_switch",
            "time_cost", "time_lapse_gcode", "travel_slope",
            "use_firmware_retraction", "use_relative_e_distances", "wipe",
            "wipe_distance", "z_hop", "z_hop_types",
            "z_offset"));

    /* Erlaubte Engine-Preset-Namen pro Drucker (aus slicer-presets.js). */
    private static final java.util.Map<String, String[]> PROCESS_PRESETS =
        new java.util.HashMap<>();
    private static final java.util.Map<String, String[]> FILAMENT_PRESETS =
        new java.util.HashMap<>();
    static {
        PROCESS_PRESETS.put("s1", new String[]{
            "0.20mm Standard @Anycubic Kobra S1 0.4 nozzle"});
        PROCESS_PRESETS.put("k3v2", new String[]{
            "0.08mm Standard @Anycubic Kobra 3 V2 0.4 nozzle",
            "0.12mm Standard @Anycubic Kobra 3 V2 0.4 nozzle",
            "0.12mm High Quality @Anycubic Kobra 3 V2 0.4 nozzle",
            "0.16mm Standard @Anycubic Kobra 3 V2 0.4 nozzle",
            "0.16mm High Quality @Anycubic Kobra 3 V2 0.4 nozzle",
            "0.20mm Standard @Anycubic Kobra 3 V2 0.4 nozzle",
            "0.20mm High Quality @Anycubic Kobra 3 V2 0.4 nozzle",
            "0.24mm Standard @Anycubic Kobra 3 V2 0.4 nozzle",
            "0.28mm Standard @Anycubic Kobra 3 V2 0.4 nozzle"});
        PROCESS_PRESETS.put("i3", new String[]{
            "0.15mm Optimal @Anycubic i3MegaS",
            "0.20mm Standard @Anycubic i3MegaS",
            "0.30mm Draft @Anycubic i3MegaS"});
        FILAMENT_PRESETS.put("s1", new String[]{
            "Anycubic PETG @Anycubic Kobra S1 0.4 nozzle",
            "Anycubic PLA @Anycubic Kobra S1 0.4 nozzle",
            "Anycubic ABS @Anycubic Kobra S1 0.4 nozzle",
            "Anycubic TPU @Anycubic Kobra S1 0.4 nozzle"});
        FILAMENT_PRESETS.put("k3v2", new String[]{
            "Anycubic PETG @Anycubic Kobra 3 V2 0.4 nozzle",
            "Anycubic PLA @Anycubic Kobra 3 V2 0.4 nozzle",
            "Anycubic ABS @Anycubic Kobra 3 V2 0.4 nozzle",
            "Anycubic TPU @Anycubic Kobra 3 V2 0.4 nozzle"});
        FILAMENT_PRESETS.put("i3", new String[]{
            "Generic PETG @System", "Generic PLA @System",
            "Generic ABS @System", "Generic TPU @System"});
    }
    private final MainActivity activity;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean initialized = false;
    private Callback currentCallback;
    private volatile boolean busy = false;

    public Slicer(MainActivity activity) {
        this.activity = activity;
    }

    public boolean isBusy() { return busy; }

    public void cancel() {
        try { OrcaNative.cancel(); } catch (Throwable ignored) {}
    }

    /** modelPath: Asset-Pfad (models/.../box.stl) oder importierte
     *  Datei aus dem internen Speicher (imports/<internalName>). */
    public void slice(final String modelPath, final String modelName,
                      final String settingsJson, final Callback cb) {
        if (busy) {
            cb.onDone(errorJson("Es läuft schon ein Slice-Vorgang."));
            return;
        }
        busy = true;
        executor.execute(new SliceTask(this, modelPath, modelName, settingsJson, cb));
    }

    private static class SliceTask implements Runnable {
        private final Slicer slicer;
        private final String modelPath;
        private final String modelName;
        private final String settingsJson;
        private final Callback callback;
        SliceTask(Slicer slicer, String modelPath, String modelName,
                  String settingsJson, Callback callback) {
            this.slicer = slicer;
            this.modelPath = modelPath;
            this.modelName = modelName;
            this.settingsJson = settingsJson;
            this.callback = callback;
        }
        @Override public void run() {
            try {
                JSONObject result = slicer.doSlice(modelPath, modelName,
                        new JSONObject(settingsJson), callback);
                callback.onDone(result.toString());
            } catch (Throwable e) {
                callback.onDone(errorJson(friendly(e)));
            } finally {
                slicer.busy = false;
            }
        }
    }

    private JSONObject doSlice(String modelPath, String modelName,
                               JSONObject s, Callback cb) throws Exception {
        cb.onProgress(1, "Engine wird vorbereitet …");
        ensureResources();
        if (!initialized) {
            File resources = new File(activity.getFilesDir(), "resources");
            File data = new File(activity.getFilesDir(), "data");
            File tmp = new File(activity.getCacheDir(), "tmp");
            tmp.mkdirs();
            check(new JSONObject(OrcaNative.init(
                    resources.getAbsolutePath(), data.getAbsolutePath(),
                    tmp.getAbsolutePath())));
            check(call("loadPresets", new JSONObject()));
            initialized = true;
        }

        String printerKey = s.optString("printer", "s1");
        String material = s.optString("material", "PETG");
        String printerPreset;
        String processPreset;
        String filamentPreset;
        switch (printerKey) {
            case "k3v2":
                printerPreset = "Anycubic Kobra 3 V2 0.4 nozzle";
                processPreset = "0.28mm Standard @Anycubic Kobra 3 V2 0.4 nozzle";
                filamentPreset = "Anycubic " + material + " @Anycubic Kobra 3 V2 0.4 nozzle";
                break;
            case "i3":
                printerPreset = "Anycubic i3 Mega S 0.4 nozzle";
                processPreset = null; // aus der Engine-Liste wählen
                filamentPreset = "Generic " + material + " @System";
                break;
            default:
                printerPreset = "Anycubic Kobra S1 0.4 nozzle";
                processPreset = "0.20mm Standard @Anycubic Kobra S1 0.4 nozzle";
                filamentPreset = "Anycubic " + material + " @Anycubic Kobra S1 0.4 nozzle";
                break;
        }

        /* v1.5: Preset-Namen kommen aus der Oberfläche (Preset-Auswahl
           wie in Slicer Next), werden aber gegen die Allowlist geprüft. */
        String wantedProcess = s.optString("processPreset", "");
        if (isAllowed(PROCESS_PRESETS.get(printerKey), wantedProcess)) {
            processPreset = wantedProcess;
        }
        String wantedFilament = s.optString("filamentPreset", "");
        if (isAllowed(FILAMENT_PRESETS.get(printerKey), wantedFilament)) {
            filamentPreset = wantedFilament;
        }

        cb.onProgress(3, "Druckerprofil wird geladen …");
        JSONObject setup = check(call("selectPrinter",
                new JSONObject().put("printer", printerPreset)));
        if (processPreset == null) {
            processPreset = pickPreset(setup.optJSONArray("prints"),
                    new String[]{"0.28", "0.20", "Standard"});
            if (processPreset == null) {
                throw new IllegalStateException(
                        "Für den i3 Mega S ist kein Prozessprofil in der Engine.");
            }
        }
        if (!presetExists(setup.optJSONArray("filaments"), filamentPreset)) {
            String alt = pickPreset(setup.optJSONArray("filaments"),
                    new String[]{material});
            if (alt != null) filamentPreset = alt;
        }

        // Modell als echte Datei in den Cache (Loader entscheidet per Endung)
        File modelDir = new File(activity.getCacheDir(), "models");
        modelDir.mkdirs();
        String safeModelName = new File(modelName).getName()
                .replaceAll("[^A-Za-z0-9._-]", "_");
        File modelFile = new File(modelDir, safeModelName);
        byte[] modelBytes;
        if (modelPath != null && modelPath.startsWith("imports/")) {
            String internalName = modelPath.substring(8);
            if (!internalName.matches("[A-Za-z0-9._-]+")
                    || internalName.contains("..")) {
                throw new IllegalArgumentException("Ungültige Datei");
            }
            File root = activity.importsDir().getCanonicalFile();
            File src = new File(root, internalName).getCanonicalFile();
            if (!src.getPath().startsWith(root.getPath() + File.separator)
                    || !src.isFile()) {
                throw new IllegalArgumentException(
                        "Importierte Datei fehlt auf diesem Gerät.");
            }
            modelBytes = java.nio.file.Files.readAllBytes(src.toPath());
        } else {
            modelBytes = activity.readAsset(modelPath);
        }
        try (FileOutputStream fos = new FileOutputStream(modelFile)) {
            fos.write(modelBytes);
        }
        cb.onProgress(5, "Modell wird geladen …");
        check(call("loadModels", new JSONObject()
                .put("paths", new JSONArray().put(modelFile.getAbsolutePath()))
                .put("append", false)
                .put("plate", 0)));

        // Einstellungen als Orca-Overrides (Werte als Strings, wie in Presets).
        // v1.5: Die Oberfläche schickt nur Abweichungen vom Preset;
        // Keys und Werte werden hier gegen die Allowlist geprüft.
        JSONObject overrides;
        JSONObject filamentOverrides;
        int machineIgnored = 0;
        double layer;
        if (s.has("overrides") || s.has("filamentOverrides")) {
            overrides = validatedOverrides(
                    s.optJSONObject("overrides"), PROCESS_KEYS,
                    STRICT_PROCESS_KEYS);
            filamentOverrides = validatedOverrides(
                    s.optJSONObject("filamentOverrides"), FILAMENT_KEYS,
                    STRICT_FILAMENT_KEYS);
            /* Drucker-Expertenwerte: Die JNI-Schnittstelle
               (setSelection) nimmt nur Prozess-Preset, Prozess-
               Overrides und Filament-Overrides an – keine
               Maschinen-Overrides. Werte werden hier gegen den
               Katalog validiert und gezählt, aber ehrlich NICHT
               an die Engine gegeben (Maschinenprofil gilt).
               Gespeichert/exportierbar sind sie in der App. */
            JSONObject machineOverrides = validatedOverrides(
                    s.optJSONObject("machineOverrides"), MACHINE_KEYS,
                    java.util.Collections.<String>emptySet());
            machineIgnored = machineOverrides.length();
            layer = clamp(s.optDouble("layerHeight", 0.28), 0.04, 0.6);
        } else {
            // Älteres Einstellungsformat (v1.2–v1.4) weiter unterstützen
            overrides = new JSONObject();
            layer = clamp(s.optDouble("layerHeight", 0.28), 0.08, 0.32);
            overrides.put("layer_height", num(layer));
            overrides.put("initial_layer_print_height",
                    num(Math.min(0.2, layer)));
            overrides.put("wall_loops", Integer.toString(
                    (int) clamp(s.optInt("walls", 3), 1, 8)));
            overrides.put("sparse_infill_density",
                    (int) clamp(s.optInt("infill", 15), 0, 100) + "%");
            overrides.put("sparse_infill_pattern",
                    s.optString("infillPattern", "crosshatch"));
            boolean support = s.optBoolean("support", false);
            overrides.put("enable_support", support ? "1" : "0");
            if (support) {
                overrides.put("support_type",
                        s.optString("supportType", "tree(auto)"));
            }
            String brim = s.optString("brim", "none");
            if ("brim".equals(brim)) {
                overrides.put("brim_type", "outer_only");
                overrides.put("brim_width", "5");
                overrides.put("skirt_loops", "0");
            } else if ("skirt".equals(brim)) {
                overrides.put("brim_type", "no_brim");
                overrides.put("skirt_loops", "2");
            } else {
                overrides.put("brim_type", "no_brim");
                overrides.put("skirt_loops", "0");
            }
            if (s.has("outerSpeed")) {
                overrides.put("outer_wall_speed",
                        num(s.optDouble("outerSpeed")));
            }
            if (s.has("innerSpeed")) {
                overrides.put("inner_wall_speed",
                        num(s.optDouble("innerSpeed")));
            }
            if (s.has("infillSpeed")) {
                overrides.put("sparse_infill_speed",
                        num(s.optDouble("infillSpeed")));
            }
            filamentOverrides = new JSONObject();
            if (s.has("nozzleTemp")) {
                String t = Integer.toString(s.optInt("nozzleTemp"));
                filamentOverrides.put("nozzle_temperature", t);
                filamentOverrides.put("nozzle_temperature_initial_layer", t);
            }
            if (s.has("bedTemp")) {
                String t = Integer.toString(s.optInt("bedTemp"));
                filamentOverrides.put("hot_plate_temp", t);
                filamentOverrides.put("hot_plate_temp_initial_layer", t);
            }
        }

        JSONObject filament = new JSONObject()
                .put("name", filamentPreset)
                .put("color", "#2E7D6B")
                .put("overrides", filamentOverrides);
        check(call("setSelection", new JSONObject()
                .put("print", processPreset)
                .put("filaments", new JSONArray().put(filament))
                .put("overrides", overrides)));

        File outDir = new File(activity.getFilesDir(), "gcode");
        outDir.mkdirs();
        String base = modelName.replaceAll("(?i)\\.(stl|3mf)$", "");
        String gcodeName = base + "_" + printerKey + "_" + material + "_"
                + num(layer) + "mm.gcode";
        File gcode = new File(outDir, gcodeName);
        File preview = new File(activity.getCacheDir(), "out/preview");
        preview.mkdirs();

        cb.onProgress(8, "Slicen läuft …");
        currentCallback = cb;
        String raw = OrcaNative.slice(0, gcode.getAbsolutePath(),
                preview.getAbsolutePath(), this);
        currentCallback = null;
        JSONObject result = check(new JSONObject(raw));
        /* Anycubic-Metadaten (paint_info + filament used als
           Liste ans Ende, Kopf-Angaben in den HEADER_BLOCK),
           sonst startet HA/Cloud den Druck nicht (2.10.16). */
        String printerModel = "k3v2".equals(printerKey)
                ? "Anycubic Kobra 3 V2"
                : "i3".equals(printerKey)
                        ? "Anycubic i3 Mega S" : "Anycubic Kobra S1";
        try {
            GcodeMeta.apply(gcode, material, printerModel,
                    s.optString("aceSlot", ""));
            result.put("gcodeMeta", true);
        } catch (Exception e) {
            throw new IllegalStateException(
                    "G-Code wurde erzeugt, aber die Anycubic-"
                    + "Filamentdaten (paint_info) konnten nicht "
                    + "ans Dateiende geschrieben werden: "
                    + friendly(e));
        }
        result.put("gcodePath", gcode.getAbsolutePath());
        result.put("gcodeName", gcodeName);
        result.put("gcodeSize", gcode.length());
        result.put("printerPreset", printerPreset);
        result.put("processPreset", processPreset);
        result.put("filamentPreset", filamentPreset);
        if (machineIgnored > 0) {
            result.put("expertMachineIgnored", machineIgnored);
        }
        enrichFromGcode(result, gcode);
        return result;
    }

    private static boolean isAllowed(String[] allowed, String value) {
        if (allowed == null || value == null || value.isEmpty()) return false;
        for (String a : allowed) if (a.equals(value)) return true;
        return false;
    }

    /** Overrides prüfen: nur Katalog-Keys, nur harmlose Werte.
     *  Standard-Keys streng wie bisher; Experten-Keys dürfen
     *  G-Code/Vorlagen/Listen sein (bis 2000 Zeichen, keine
     *  Steuerzeichen außer Zeilenumbruch/Tab). post_process
     *  wird nie an die Engine gegeben (Skript-Aufruf). */
    private static JSONObject validatedOverrides(JSONObject in,
            java.util.Set<String> allowed,
            java.util.Set<String> strict) throws Exception {
        JSONObject out = new JSONObject();
        if (in == null) return out;
        java.util.Iterator<String> it = in.keys();
        while (it.hasNext()) {
            String key = it.next();
            if (!allowed.contains(key)) {
                throw new IllegalStateException(
                        "Unbekannte Slicer-Einstellung: " + key);
            }
            if ("post_process".equals(key)) {
                throw new IllegalStateException(
                        "post_process wird aus Sicherheitsgründen "
                        + "nicht an die Engine gegeben.");
            }
            String value = in.optString(key, "");
            if (strict.contains(key)) {
                if (value.isEmpty() || value.length() > 64
                        || !value.matches(
                            "[A-Za-z0-9 ._/%()+\\-]+")) {
                    throw new IllegalStateException(
                            "Ungültiger Wert für " + key + ": "
                            + value);
                }
            } else if (value.length() > 2000
                    || value.matches(
                        "(?s).*[\\x00-\\x08\\x0b\\x0c"
                        + "\\x0e-\\x1f\\x7f].*")) {
                throw new IllegalStateException(
                        "Ungültiger Wert für " + key);
            }
            out.put(key, value);
        }
        return out;
    }

    /** Schichten + Filamentlänge/-gewicht aus dem G-Code lesen,
     *  falls die Engine sie nicht schon im Ergebnis liefert. */
    private static void enrichFromGcode(JSONObject result, File gcode) {
        try {
            int layers = 0;
            double filamentMm = -1, filamentG = -1;
            try (java.io.BufferedReader reader = new java.io.BufferedReader(
                    new java.io.InputStreamReader(
                            new java.io.FileInputStream(gcode), "UTF-8"))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    if (line.contains("AFTER_LAYER_CHANGE")
                            || line.startsWith(";LAYER_CHANGE")) {
                        layers++;
                    } else if (line.startsWith("; total layer number:")) {
                        layers = Integer.parseInt(
                                line.substring(21).trim());
                    } else if (line.startsWith("; filament used [mm]")) {
                        filamentMm = parseAfterEquals(line);
                    } else if (line.startsWith("; filament used [g]")) {
                        filamentG = parseAfterEquals(line);
                    }
                }
            }
            if (layers > 0) result.put("layers", layers);
            if (filamentMm > 0) result.put("filament_mm", filamentMm);
            if (filamentG > 0 && result.optDouble("filament_g", 0) <= 0) {
                result.put("filament_g", filamentG);
            }
        } catch (Exception ignored) {
            // Ergebnis bleibt auch ohne Zusatzwerte gültig
        }
    }

    private static double parseAfterEquals(String line) {
        int eq = line.indexOf('=');
        if (eq < 0) return -1;
        String rest = line.substring(eq + 1).trim()
                .replace("[", "").split("[, ]")[0];
        try { return Double.parseDouble(rest); }
        catch (NumberFormatException e) { return -1; }
    }

    @Override
    public void onProgress(int percent, String text) {
        Callback cb = currentCallback;
        if (cb != null) {
            cb.onProgress(Math.max(8, Math.min(99, percent)),
                    text == null || text.isEmpty() ? "Slicen läuft …" : text);
        }
    }

    private JSONObject call(String method, JSONObject args) throws Exception {
        return new JSONObject(OrcaNative.call(method, args.toString()));
    }

    private JSONObject check(JSONObject o) {
        String err = o.optString("error", "");
        if (!err.isEmpty()) throw new IllegalStateException(err);
        return o;
    }

    private boolean presetExists(JSONArray arr, String name) {
        if (arr == null) return false;
        for (int i = 0; i < arr.length(); i++) {
            if (name.equals(arr.optJSONObject(i) == null ? null
                    : arr.optJSONObject(i).optString("name"))) return true;
        }
        return false;
    }

    private String pickPreset(JSONArray arr, String[] needles) {
        if (arr == null) return null;
        for (String needle : needles) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && o.optString("name").contains(needle)) {
                    return o.optString("name");
                }
            }
        }
        JSONObject first = arr.optJSONObject(0);
        return first == null ? null : first.optString("name", null);
    }

    /** Ressourcen + Anycubic-Profile einmalig aus den Assets entpacken. */
    private void ensureResources() throws Exception {
        File marker = new File(activity.getFilesDir(), "orca-engine.version");
        File resources = new File(activity.getFilesDir(), "resources");
        File system = new File(activity.getFilesDir(), "data/system");
        if (marker.isFile() && resources.isDirectory()
                && new File(system, "Anycubic.json").isFile()) {
            return;
        }
        deleteRecursively(resources);
        unzipAsset("orca/resources.zip", resources);
        system.mkdirs();
        unzipAsset("orca/Anycubic.zip", system);
        unzipAsset("orca/OrcaFilamentLibrary.zip", system);
        try (FileOutputStream fos = new FileOutputStream(marker)) {
            fos.write(ENGINE_VERSION.getBytes("UTF-8"));
        }
    }

    private void unzipAsset(String asset, File target) throws Exception {
        String root = target.getCanonicalPath();
        try (InputStream in = activity.getAssets().open(asset);
             ZipInputStream zip = new ZipInputStream(in)) {
            ZipEntry entry;
            byte[] buf = new byte[65536];
            while ((entry = zip.getNextEntry()) != null) {
                File out = new File(target, entry.getName()).getCanonicalFile();
                if (!out.getPath().startsWith(root + File.separator)) {
                    throw new IllegalStateException("Ungültiger ZIP-Eintrag");
                }
                if (entry.isDirectory()) {
                    out.mkdirs();
                } else {
                    out.getParentFile().mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        int n;
                        while ((n = zip.read(buf)) > 0) fos.write(buf, 0, n);
                    }
                }
            }
        }
    }

    private void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteRecursively(k);
        f.delete();
    }

    private static double clamp(double v, double lo, double hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    private static String num(double v) {
        if (v == Math.floor(v)) return Long.toString((long) v);
        return Double.toString(v);
    }

    private static String friendly(Throwable e) {
        String m = e.getMessage();
        if (m == null || m.isEmpty()) m = e.getClass().getSimpleName();
        return m;
    }

    private static String errorJson(String message) {
        try {
            return new JSONObject().put("error", message).toString();
        } catch (Exception e) {
            return "{\"error\":\"Unbekannter Fehler\"}";
        }
    }
}
