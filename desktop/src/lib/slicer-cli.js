'use strict';
// Slicer-Pipeline: Profile/Einstellungen wie Android-App, Engine austauschbar.
// v0.1 slicet echt über eine installierte Orca-Engine (OrcaSlicer oder
// Anycubic Slicer Next, AGPL-3.0) im CLI-Modus; ohne Engine wird ehrlich
// gemeldet und Öffnen im Slicer angeboten statt falschen G-Code zu erzeugen.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const { SETTINGS_CATALOG } = require('../renderer/shared/settings-catalog');

const CANDIDATES = [
  'C:\\Program Files\\OrcaSlicer\\orca-slicer.exe',
  'C:\\Program Files\\OrcaSlicer\\OrcaSlicer.exe',
  'C:\\Program Files\\AnycubicSlicerNext\\AnycubicSlicerNext.exe',
  'C:\\Program Files\\Anycubic Slicer Next\\AnycubicSlicerNext.exe',
  '/usr/bin/orca-slicer', '/usr/local/bin/orca-slicer', 'orca-slicer'
];
function findEngine(customPath) {
  const list = [customPath, ...CANDIDATES].filter(Boolean);
  for (const p of list) {
    try {
      if (p.includes(path.sep) || p.includes('\\')) {
        if (fs.existsSync(p)) return p;
      } else {
        /* Bloßer Name nur, wenn wirklich im PATH auffindbar –
           sonst meldete die App eine Engine, die es nicht gibt. */
        const dirs = String(process.env.PATH || '')
          .split(path.delimiter).filter(Boolean);
        const exts = process.platform === 'win32'
          ? String(process.env.PATHEXT || '.EXE;.CMD;.BAT')
              .split(';').filter(Boolean) : [''];
        for (const d of dirs) for (const ext of exts) {
          const full = path.join(d, p + ext.toLowerCase());
          try { fs.accessSync(full, fs.constants.X_OK); return full; }
          catch {}
          const full2 = path.join(d, p + ext);
          try { fs.accessSync(full2, fs.constants.X_OK); return full2; }
          catch {}
        }
      }
    } catch {}
  }
  return null;
}

/* Echte Anycubic-Maschinenpresets (OrcaSlicer-Profile, AGPL-3.0,
   resources/profiles/Anycubic/machine). Vorher lief die Engine nur
   mit fdm_machine_common-Defaults: kein machine_start_gcode
   (G9111 …), kein End-/Wechsel-G-Code, keine Thumbnails,
   printer_model = App-Label („Kobra S1 Combo“) statt
   „Anycubic Kobra S1“. Genau diese Angaben erwartet die
   Anycubic-Firmware/Cloud im G-Code-Kopf und CONFIG_BLOCK.
   Expertenwerte (values) überschreiben das Preset weiterhin. */
const ANYCUBIC_MACHINE_PRESETS = {
 "s1": {
  "printer_model": "Anycubic Kobra S1",
  "printer_settings_id": "Anycubic Kobra S1 0.4 nozzle",
  "thumbnails": "230x110/PNG",
  "gcode_flavor": "klipper",
  "host_type": "octoprint",
  "layer_change_gcode": "; AFTER_LAYER_CHANGE [layer_num] @ [layer_z]mm",
  "before_layer_change_gcode": "; BEFORE_LAYER_CHANGE [layer_num] @ [layer_z]mm",
  "change_filament_gcode": "; FLUSH_START\n;;; M400 P0\nT[next_extruder] ; change extruder\n; 1\n;;; G90\n;;; G1 Z{toolchange_z+2} F480\n;;; G1 X261 Y25 F12000\n;;; G1 Y1 F600\n;;; M400 P2730\n;;; G1 Y25 F3000\n;;; M400 P76250\n;;; M400 P35780\n; 2.1\n;;; G90\n;;; G1 Z{toolchange_z+2} F480\n;;; G1 X47 Y230 F12000\n;;; M400 P0\n; 2.2\n;;; G1 X47 Y276 F600\n;;; G1 X47 Y230 F12000\n;;; G1 X47 Y276 F600\n;;; G1 X47 Y230 F12000\n; 3.1\n;;; G1 F36000\n;;; G1 Y250\n;;; G1 F8000\n;;; G1 X81\n;;; G1 Y273\n; 3.2\n;;; G1 F8000\n;;; G1 X96\n;;; G1 X81\n;;; G1 F8000\n;;; G1 X96\n;;; G1 X81\n;;; G1 F8000\n;;; G1 X96\n;;; G1 X81\n;;; G1 X96\n;;; G1 X81\n;;; G1 X96\n;;; G1 X81\n;;; G1 X96\n;;; G1 X81\n; 3.3\n;;; G1 X72\n;;; G1 X77\n;;; G1 Z{toolchange_z}\n;;; M400 P0\n; FLUSH_END",
  "machine_start_gcode": "G9111 bedTemp=[first_layer_bed_temperature] extruderTemp=[first_layer_temperature[initial_tool]]\nM117",
  "machine_end_gcode": "G92 E0\nG1 E-2 F3000\n{if max_layer_z < max_print_height-1}G1 Z{z_offset+min(max_layer_z+2, max_print_height)} F900 ; Move print head further up{endif} \nG1 F12000; present print\nG1 X44;  throw_position_x\nG1 Y270; throw_position_y\nM140 S0 ; turn off heatbed\nM104 S0 ; turn off temperature\nM106 P1 S0 ; turn off fan\nM106 P2 S0\nM106 P3 S0\nM84; disable motors                  \n; disable stepper motors",
  "machine_pause_gcode": "M601",
  "default_filament_profile": [
   "Anycubic PLA @Anycubic Kobra S1 0.4 nozzle"
  ],
  "default_print_profile": "0.20mm Standard @Anycubic Kobra S1 0.4 nozzle",
  "single_extruder_multi_material": "1",
  "use_relative_e_distances": "1",
  "printer_variant": "0.4",
  "nozzle_diameter": [
   "0.4"
  ],
  "printable_area": [
   "0x0",
   "250x0",
   "250x250",
   "0x250"
  ],
  "printable_height": "250",
  "retraction_length": [
   "0.8"
  ],
  "retraction_speed": [
   "40"
  ],
  "deretraction_speed": [
   "0"
  ],
  "z_offset": "0",
  "bed_exclude_area": [],
  "extruder_colour": [
   "#FF4D4F"
  ],
  "emit_machine_limits_to_gcode": "1",
  "auxiliary_fan": "1",
  "scan_first_layer": "0",
  "nozzle_type": "brass",
  "max_layer_height": [
   "0.28"
  ],
  "min_layer_height": [
   "0.08"
  ],
  "machine_max_acceleration_e": [
   "5000",
   "5000"
  ],
  "machine_max_acceleration_extruding": [
   "20000",
   "20000"
  ],
  "machine_max_acceleration_retracting": [
   "5000",
   "5000"
  ],
  "machine_max_acceleration_travel": [
   "20000",
   "20000"
  ],
  "machine_max_acceleration_x": [
   "10000",
   "10000"
  ],
  "machine_max_acceleration_y": [
   "10000",
   "10000"
  ],
  "machine_max_acceleration_z": [
   "500",
   "500"
  ],
  "machine_max_speed_e": [
   "80",
   "80"
  ],
  "machine_max_speed_x": [
   "600",
   "600"
  ],
  "machine_max_speed_y": [
   "600",
   "600"
  ],
  "machine_max_speed_z": [
   "15",
   "15"
  ],
  "machine_max_jerk_e": [
   "2.5",
   "2.5"
  ],
  "machine_max_jerk_x": [
   "9",
   "9"
  ],
  "machine_max_jerk_y": [
   "9",
   "9"
  ],
  "machine_max_jerk_z": [
   "3",
   "3"
  ],
  "retraction_minimum_travel": [
   "1"
  ],
  "retract_before_wipe": [
   "0%"
  ],
  "retract_length_toolchange": [
   "0"
  ]
 },
 "k3v2": {
  "printer_model": "Anycubic Kobra 3 V2",
  "printer_settings_id": "Anycubic Kobra 3 V2 0.4 nozzle",
  "thumbnails": "230x110/PNG",
  "gcode_flavor": "klipper",
  "host_type": "octoprint",
  "layer_change_gcode": "; AFTER_LAYER_CHANGE [layer_num] @ [layer_z]mm",
  "before_layer_change_gcode": "; BEFORE_LAYER_CHANGE [layer_num] @ [layer_z]mm",
  "change_filament_gcode": "; FLUSH_START\n;;; M400 P0\nT[next_extruder] ; change extruder\n; 1\n;;; G1 E-2 F2400\n;;; G1 Z{max(toolchange_z+0.6, 5.0)} F600\n;;; G1 X271.5 F12000\n;;; G1 E-5 F600\n;;; G1 X278 F600\n;;; M400 P3530\n;;; G1 E-1 F600\n;;; G1 Z{max(toolchange_z+2.6, 7.0)}  F600\n;;; G1 X278 F18000\n;;; G1 X271.5 F1200\n;;; G1 E2 F300\n;;; M400 P31050\n;;; M400 P17510\n; 2\n;;; G1 X278 F18000\n;;; G1 X271.5 F1200\n;;; G1 E2 F300\n;;; M400 P0\n;;; G1 X250 F1200\n;;; M400 P0\n;;; G1 X278 F18000\n;;; G1 X271.5 F1200\n;;; G1 E2 F300\n;;; M400 P0\n; 3.1\n;;; M106 S255\n;;; G1 X36 Y260 Z-0.8 F9600\n;;; G1 X50 Y260 Z1 F9600\n;;; G1 X86 Y260 Z1 F9600\n;;; G1 X90 Y260 Z-0.8 F9600\n;;; G1 X90 Y259 Z-0.8 F9600\n;;; G1 X86 Y259 Z1 F9600\n;;; G1 X50 Y259 Z1 F9600\n;;; G1 X36 Y259 Z-0.8 F9600\n; 3.2\n;;; G1 X36 Y260 Z-0.8 F9600\n;;; G1 X50 Y260 Z1 F9600\n;;; G1 X86 Y260 Z1 F9600\n;;; G1 X90 Y260 Z-0.8 F9600\n;;; G1 X90 Y259 Z-0.8 F9600\n;;; G1 X86 Y259 Z1 F9600\n;;; G1 X50 Y259 Z1 F9600\n;;; G1 X36 Y259 Z-0.8 F9600\n; 3.3\n;;; G1 X36 Y260 Z-0.8 F9600\n;;; G1 X50 Y260 Z1 F9600\n;;; G1 X86 Y260 Z1 F9600\n;;; G1 X90 Y260 Z-0.8 F9600\n;;; G1 X90 Y259 Z-0.8 F9600\n;;; G1 X86 Y259 Z1 F9600\n;;; G1 X50 Y259 Z1 F9600\n;;; G1 X36 Y259 Z-0.8 F9600\n;;; G1 Z{toolchange_z}\n;;; M400 P0\n; FLUSH_END",
  "machine_start_gcode": "G9111 bedTemp=[first_layer_bed_temperature] extruderTemp=[first_layer_temperature[initial_tool]]\nM117\nM900 K0.051\n; print_bed_min = {print_bed_min[0]},{print_bed_min[1]}\n; print_bed_max = {print_bed_max[0]},{print_bed_max[1]}\n; print_bed_size = {print_bed_size[0]},{print_bed_size[1]}\n; first_layer_print_min = {first_layer_print_min[0]},{first_layer_print_min[1]}\n; first_layer_print_max = {first_layer_print_max[0]},{first_layer_print_max[1]}\n; first_layer_print_size = {first_layer_print_size[0]},{first_layer_print_size[1]}",
  "machine_end_gcode": "M400\nG92 E0 ; zero the extruder\nG1 E-2 F3600\n{if max_layer_z < max_print_height-1}G1 Z{max_layer_z+2} F900 ; Move print head further up{endif}\nG1 X250 Y220 F12000 ; present print\nM140 S0 ; turn off heatbed\nM104 S0 ; turn off temperature\nM107;turn off fan\nM84; disable motors\n; disable stepper motors",
  "machine_pause_gcode": "M600",
  "default_filament_profile": [
   "Anycubic PLA @Anycubic Kobra 3 V2 0.4 nozzle"
  ],
  "default_print_profile": "0.20mm Standard @Anycubic Kobra 3 V2 0.4 nozzle",
  "single_extruder_multi_material": "1",
  "use_relative_e_distances": "1",
  "printer_variant": "0.4",
  "nozzle_diameter": [
   "0.4"
  ],
  "printable_area": [
   "0x0",
   "255x0",
   "255x255",
   "0x255"
  ],
  "printable_height": "260",
  "retraction_length": [
   "1"
  ],
  "retraction_speed": [
   "60"
  ],
  "deretraction_speed": [
   "60"
  ],
  "z_offset": "0",
  "bed_exclude_area": [],
  "extruder_colour": [
   "FF4D4F"
  ],
  "emit_machine_limits_to_gcode": "1",
  "auxiliary_fan": "0",
  "scan_first_layer": "0",
  "nozzle_type": "brass",
  "max_layer_height": [
   "0.28"
  ],
  "min_layer_height": [
   "0.08"
  ],
  "machine_max_acceleration_e": [
   "20000",
   "20000"
  ],
  "machine_max_acceleration_extruding": [
   "20000",
   "20000"
  ],
  "machine_max_acceleration_retracting": [
   "20000",
   "20000"
  ],
  "machine_max_acceleration_travel": [
   "20000",
   "20000"
  ],
  "machine_max_acceleration_x": [
   "20000",
   "20000"
  ],
  "machine_max_acceleration_y": [
   "20000",
   "20000"
  ],
  "machine_max_acceleration_z": [
   "1000",
   "1000"
  ],
  "machine_max_speed_e": [
   "600",
   "300"
  ],
  "machine_max_speed_x": [
   "600",
   "300"
  ],
  "machine_max_speed_y": [
   "600",
   "300"
  ],
  "machine_max_speed_z": [
   "15",
   "10"
  ],
  "machine_max_jerk_e": [
   "20",
   "20"
  ],
  "machine_max_jerk_x": [
   "20",
   "20"
  ],
  "machine_max_jerk_y": [
   "20",
   "20"
  ],
  "machine_max_jerk_z": [
   "20",
   "20"
  ],
  "retraction_minimum_travel": [
   "1"
  ],
  "retract_before_wipe": [
   "0%"
  ],
  "retract_length_toolchange": [
   "0"
  ]
 },
 "i3": {
  "printer_model": "Anycubic i3 Mega S",
  "printer_settings_id": "Anycubic i3 Mega S 0.4 nozzle",
  "layer_change_gcode": ";AFTER_LAYER_CHANGE\n;[layer_z]",
  "before_layer_change_gcode": ";BEFORE_LAYER_CHANGE\nG92 E0.0\n;[layer_z]\n\n",
  "change_filament_gcode": "M600",
  "machine_start_gcode": "G90 ; use absolute coordinates\nM83 ; extruder relative mode\nM204 P[machine_max_acceleration_extruding] R[machine_max_acceleration_retracting] T[machine_max_acceleration_travel]\nM104 S[nozzle_temperature_initial_layer] ; set extruder temp\nM140 S[bed_temperature_initial_layer_single] ; set bed temp\nG28 ; home all\nG1 Y1.0 Z0.3 F{travel_speed*60} ; move print head up\nM190 S[bed_temperature_initial_layer_single] ; wait for bed temp\nM109 S[nozzle_temperature_initial_layer] ; wait for extruder temp\nG92 E0.0\n; initial load\nG1 X205.0 E19 F1000\nG1 Y1.6\nG1 X5.0 E19 F1000\nG92 E0.0\n; intro line\nG1 Y2.0 Z0.2 F1000\nG1 X65.0 E9.0 F1000\nG1 X105.0 E12.5 F1000\nG92 E0.0",
  "machine_end_gcode": "G1 E-1.0 F2100 ; retract\nG92 E0.0\nG1 X0{if max_layer_z < printable_height} Z{z_offset+min(max_layer_z+30, printable_height)}{endif} E-34.0 F{travel_speed*60} ; move print head up & retract filament\nG4 ; wait\nM104 S0 ; turn off temperature\nM140 S0 ; turn off heatbed\nM107 ; turn off fan\nG1 X0 Y105 F{travel_speed*60} ; park print head\nM84 ; disable motors",
  "machine_pause_gcode": "M25",
  "default_filament_profile": [
   "Generic PLA @Anycubic"
  ],
  "default_print_profile": "0.20mm Standard @Anycubic i3MegaS",
  "single_extruder_multi_material": "1",
  "nozzle_diameter": [
   "0.4"
  ],
  "printable_area": [
   "0x0",
   "210x0",
   "210x210",
   "0x210"
  ],
  "printable_height": "205",
  "retraction_length": [
   "6"
  ],
  "retraction_speed": [
   "40"
  ],
  "deretraction_speed": [
   "50"
  ],
  "auxiliary_fan": "0",
  "scan_first_layer": "0",
  "nozzle_type": "undefine",
  "max_layer_height": [
   "0.36"
  ],
  "min_layer_height": [
   "0.08"
  ],
  "machine_max_acceleration_e": [
   "10000",
   "10000"
  ],
  "machine_max_acceleration_extruding": [
   "1250",
   "1250"
  ],
  "machine_max_acceleration_retracting": [
   "1250",
   "1250"
  ],
  "machine_max_acceleration_travel": [
   "1000",
   "1000"
  ],
  "machine_max_acceleration_x": [
   "3000",
   "3000"
  ],
  "machine_max_acceleration_y": [
   "2000",
   "2000"
  ],
  "machine_max_acceleration_z": [
   "60",
   "60"
  ],
  "machine_max_speed_e": [
   "30",
   "30"
  ],
  "machine_max_speed_x": [
   "500",
   "500"
  ],
  "machine_max_speed_y": [
   "500",
   "500"
  ],
  "machine_max_speed_z": [
   "8",
   "8"
  ],
  "machine_max_jerk_e": [
   "5",
   "5"
  ],
  "machine_max_jerk_x": [
   "10",
   "10"
  ],
  "machine_max_jerk_y": [
   "10",
   "10"
  ],
  "machine_max_jerk_z": [
   "0.4",
   "0.4"
  ],
  "machine_max_junction_deviation": [
   "0.013",
   "0"
  ],
  "retraction_minimum_travel": [
   "1.5"
  ],
  "retract_before_wipe": [
   "60%"
  ],
  "retract_length_toolchange": [
   "1"
  ],
  "thumbnails": "230x110/PNG"
 }
};
function machinePresetFor(printer) {
  const key = String((printer && (printer.key ||
    printer.enginePrinter || printer.label)) || '');
  if (/kobra\s*s1|\bs1\b/i.test(key)) return ANYCUBIC_MACHINE_PRESETS.s1;
  if (/kobra\s*3\s*v2|k3v2/i.test(key)) return ANYCUBIC_MACHINE_PRESETS.k3v2;
  if (/i3\s*mega/i.test(key)) return ANYCUBIC_MACHINE_PRESETS.i3;
  return {};
}
const FILAMENT_DENSITY = { PLA: '1.24', PETG: '1.27', ABS: '1.04',
  ASA: '1.07', TPU: '1.21', PA: '1.14', PC: '1.20', PVA: '1.23' };

function mergeValues(out, values) {
  for (const [k,v] of Object.entries(values || {})) {
    if (Array.isArray(v)) out[k] = v.map(String);
    else if (Array.isArray(out[k])) out[k] = [String(v)];
    else out[k] = String(v);
  }
  return out;
}
function catalogDefaults(cat) {
  const out = {};
  for (const f of SETTINGS_CATALOG[cat] || []) {
    const v = f.default;
    if (v === '' || v === 'nil' || v == null) continue;
    if (Array.isArray(v) && (!v.length || v.every(x => x === '' || x === 'nil'))) continue;
    out[f.key] = v;
  }
  return out;
}
function fullConfig(cat, name, base, values) {
  // Vollständiges Profil wie Orca-CLI es verlangt: alle Katalog-Defaults
  // (echte Engine-Keys), from=user, dann Basis + Nutzerwerte darüber.
  const out = { type: cat, name, from: 'user', instantiation: 'true',
    ...catalogDefaults(cat) };
  mergeValues(out, base || {});
  mergeValues(out, values || {});
  out.type = cat; out.name = name; out.from = 'user';
  return out;
}
function machineConfig(printer, values) {
  const preset = machinePresetFor(printer);
  return fullConfig('machine', printer.enginePrinter || printer.label, {
    ...preset,
    printer_model: preset.printer_model || printer.label,
    printer_settings_id: printer.enginePrinter ||
      preset.printer_settings_id || printer.label,
    nozzle_diameter: [String(printer.nozzle || 0.4)],
    printable_area: ['0x0', `${printer.bedW}x0`, `${printer.bedW}x${printer.bedD}`, `0x${printer.bedD}`],
    printable_height: String(printer.bedH || preset.printable_height || 250),
    gcode_flavor: printer.flavor || preset.gcode_flavor || 'marlin',
    thumbnails: preset.thumbnails || '230x110/PNG',
    ...(printer.retraction ? { retract_length: [String(printer.retraction)],
      retraction_length: [String(printer.retraction)] } : {}),
    ...(printer.startGcode ? { machine_start_gcode: printer.startGcode } : {}),
    ...(printer.endGcode ? { machine_end_gcode: printer.endGcode } : {})
  }, values);
}
function processConfig(values, name) {
  return fullConfig('process', name || 'DruckWerk Prozess',
    { print_settings_id: name || 'DruckWerk Prozess' }, values);
}
function filamentConfig(filament, values) {
  const ftype = filament.type || 'PETG';
  return fullConfig('filament', filament.label || 'DruckWerk Filament', {
    filament_type: [ftype],
    filament_settings_id: [filament.engineName || filament.label ||
      ('Anycubic ' + ftype)],
    filament_vendor: [filament.vendor || 'Anycubic'],
    filament_colour: [filament.colour || filament.color || '#FF4D4F'],
    filament_diameter: [String(filament.diameter || 1.75)],
    /* Dichte nie 0: sonst schreibt die Engine filament used [g] = 0
       und die Anycubic-Cloud kann den Verbrauch nicht auswerten. */
    filament_density: [String(filament.density ||
      FILAMENT_DENSITY[String(ftype).toUpperCase()] || 1.24)],
    nozzle_temperature: [String(filament.nozzle || 250)],
    nozzle_temperature_initial_layer: [String(filament.nozzleFirst || filament.nozzle || 250)],
    hot_plate_temp: [String(filament.bed || 70)],
    hot_plate_temp_initial_layer: [String(filament.bed || 70)],
    filament_flow_ratio: [String(filament.flow || 0.96)],
    filament_max_volumetric_speed: [String(filament.maxVol || 12)]
  }, values);
}

/* ---------- Anycubic-G-Code-Fuß (paint_info) ----------
   anycubic-cloud-api (Nino6689/hass-anycubic) liest beim
   ACE-Start ohne Cloud-Speichern die Datei selbst: Ab der
   ersten Zeile „; filament used“ sammelt sie alle
   „; key = value“-Zeilen, spätere überschreiben frühere.
   material_list verlangt paint_info (JSON-Liste) und
   filament_used_g als LISTE (paint_index = Listenplatz).
   Orca schreibt bei einem Filament nur Skalare
   („; filament used [g] = 12.34“) und gar kein paint_info –
   das endete in „Cannot load AMS paint info from gcode“ /
   HTTP 500 „Failed to fetch project gcode data“.
   Anycubic Slicer Next schreibt Listen + paint_info ans
   Dateiende; genau das ergänzen wir hier nach dem Slicen,
   mit den echten Werten aus den Orca-Statistikzeilen.
   ACE-Fach steht nicht im G-Code: Es geht als slot_number
   an den HA-Service und wird über paint_index zugeordnet. */
const FOOTER_START = '; DruckWerk Anycubic-Metadaten';
function parseUsedList(text, unit) {
  const re = new RegExp('; filament used \\[' + unit +
    '\\] = \\[?([0-9.,\\s]+)\\]?', 'g');
  let m, last = null;
  while ((m = re.exec(text))) {
    const vals = m[1].split(',').map(x => parseFloat(x))
      .filter(x => Number.isFinite(x));
    if (vals.length) last = vals;
  }
  return last;
}
function appendAnycubicFooter(gcodeText, filaments) {
  const list = (filaments && filaments.length ? filaments :
    [{ type: 'PETG' }]).map(f =>
    typeof f === 'string' ? { type: f } : f);
  let text = String(gcodeText || '');
  /* Eigenen alten Fuß entfernen (idempotent, kein Stapel). */
  const cut = text.indexOf(FOOTER_START);
  if (cut >= 0) text = text.slice(0, cut).replace(/\s+$/, '') + '\n';
  const n = list.length;
  const pad = vals => {
    const out = (vals || []).slice(0, n);
    while (out.length < n) out.push(0);
    return out;
  };
  let mm = pad(parseUsedList(text, 'mm'));
  let cm3 = pad(parseUsedList(text, 'cm3'));
  let g = pad(parseUsedList(text, 'g'));
  list.forEach((f, i) => {
    const dia = Number(f.diameter || 1.75);
    const dens = Number(f.density ||
      FILAMENT_DENSITY[String(f.type || 'PETG').toUpperCase()] || 1.24);
    if (!cm3[i] && mm[i]) cm3[i] = mm[i] * Math.PI * (dia / 2) ** 2 / 1000;
    if (!g[i] && cm3[i]) g[i] = cm3[i] * dens;
    if (!mm[i] && cm3[i]) mm[i] = cm3[i] * 1000 / (Math.PI * (dia / 2) ** 2);
    if (!cm3[i] && g[i] && dens) cm3[i] = g[i] / dens;
  });
  const fmt = vals => '[' + vals.map(v =>
    String(Math.round(v * 100) / 100)).join(', ') + ']';
  const paint = list.map((f, i) => ({
    paint_index: i,
    material_type: String(f.type || 'PETG').toUpperCase()
  }));
  if (!text.endsWith('\n')) text += '\n';
  return text + FOOTER_START + '\n' +
    '; filament used [g] = ' + fmt(g) + '\n' +
    '; filament used [mm] = ' + fmt(mm) + '\n' +
    '; filament used [cm3] = ' + fmt(cm3) + '\n' +
    '; paint_info = ' + JSON.stringify(paint) + '\n';
}

function sliceWithEngine({ engine, modelFile, printer, processValues, processName, filament, filamentValues, machineValues, outDir }) {
  return new Promise((resolve, reject) => {
    if (!engine) return reject(new Error('Keine Orca-Engine gefunden. Bitte OrcaSlicer oder Anycubic Slicer Next installieren oder Pfad in den Einstellungen eintragen.'));
    if (!modelFile || !fs.existsSync(modelFile))
      return reject(new Error('Modelldatei nicht gefunden. Bitte Modell erneut wählen.'));
    fs.mkdirSync(outDir, { recursive: true });
    /* Eigener Ordner pro Lauf: kein alter G-Code als Ergebnis,
       keine Kollision bei parallelen Läufen. */
    const runDir = fs.mkdtempSync(path.join(outDir, 'lauf-'));
    const m = path.join(runDir, 'druckwerk-machine.json');
    const p = path.join(runDir, 'druckwerk-process.json');
    const f = path.join(runDir, 'druckwerk-filament.json');
    fs.writeFileSync(m, JSON.stringify(machineConfig(printer, machineValues), null, 2));
    fs.writeFileSync(p, JSON.stringify(processConfig(processValues, processName), null, 2));
    fs.writeFileSync(f, JSON.stringify(filamentConfig(filament, filamentValues), null, 2));
    const args = ['--load-settings', `${m};${p}`, '--load-filaments', f,
      '--slice', '0', '--outputdir', runDir, modelFile];
    execFile(engine, args, { timeout: 30 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const log = String(stdout || '') + String(stderr || '');
        let gcodes = [];
        try {
          gcodes = fs.readdirSync(runDir)
            .filter(x => /\.gcode$/i.test(x))
            .map(x => path.join(runDir, x))
            .filter(x => { try { return fs.statSync(x).size > 0; }
              catch { return false; } })
            .sort((a, b) => fs.statSync(b).mtimeMs -
              fs.statSync(a).mtimeMs);
        } catch {}
        if (err)
          return reject(new Error('Engine ist fehlgeschlagen. ' +
            (log || err.message || '').slice(0, 600)));
        if (gcodes.length) {
          /* Anycubic-Fuß mit paint_info/Listen ans Dateiende
             (siehe appendAnycubicFooter). Fehler hier dürfen
             einen guten Slice nicht verwerfen, werden aber
             im Log ehrlich gemeldet. */
          try {
            const raw = fs.readFileSync(gcodes[0], 'utf8');
            const fils = (filament && filament.filaments) ||
              [{ type: (filament && filament.type) || 'PETG',
                 density: filament && filament.density,
                 diameter: filament && filament.diameter }];
            fs.writeFileSync(gcodes[0],
              appendAnycubicFooter(raw, fils));
          } catch (e) {
            return resolve({ gcode: gcodes[0],
              log: log + '\nDruckWerk: paint_info-Fuß konnte ' +
                'nicht ergänzt werden: ' + e.message });
          }
          return resolve({ gcode: gcodes[0], log });
        }
        reject(new Error('Engine hat keinen G-Code erzeugt. ' +
          log.slice(0, 600)));
      });
  });
}
module.exports = { findEngine, machineConfig, processConfig, filamentConfig, sliceWithEngine, mergeValues, catalogDefaults, fullConfig, CANDIDATES, ANYCUBIC_MACHINE_PRESETS, machinePresetFor, appendAnycubicFooter, parseUsedList, FILAMENT_DENSITY };
