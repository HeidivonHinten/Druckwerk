'use strict';
/* Experten-Katalog v2.5.0: 525 Einstellungen (Prozess 300,
   Filament 116, Drucker 109), Gruppen, Suche Label+Key,
   geänderte Werte, Zurücksetzen-Logik, Engine-Trennung
   (Prozess/Filament an Engine, Drucker nur Export),
   Profil-Export/Import, keine falschen Keys. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const catalog = require('../assets/www/settings-catalog.js');
global.SETTINGS_CATALOG = catalog.SETTINGS_CATALOG;
global.SETTINGS_COUNTS = catalog.SETTINGS_COUNTS;
const S = require('../assets/www/slicer.js');

/* Zählung ehrlich: 525 = 300 + 116 + 109 */
assert.deepStrictEqual(catalog.SETTINGS_COUNTS,
  { process: 300, filament: 116, machine: 109, total: 525 });
assert.deepStrictEqual(S.expertCounts(),
  { process: 300, filament: 116, machine: 109, total: 525 });
assert.strictEqual(S.SLICER_FIELDS.length, 115,
  'Standard-Ansicht bleibt 115');

/* Keine doppelten Keys, jeder Eintrag vollständig */
const allKeys = new Set();
for (const sec of ['process', 'filament', 'machine']) {
  for (const e of catalog.SETTINGS_CATALOG[sec]) {
    assert.ok(e.key && e.label && e.group && e.type, sec + '/' + e.key);
    assert.ok(!allKeys.has(e.key), 'doppelter Key ' + e.key);
    allKeys.add(e.key);
    if (e.type === 'select') assert.ok(e.options.length >= 1, e.key);
  }
}
assert.strictEqual(allKeys.size, 525);

/* Gruppen wie Anycubic/Orca */
assert.deepStrictEqual(S.expertGroups('process'),
  ['Qualität', 'Stärke', 'Geschwindigkeit', 'Stützen',
   'Multimaterial', 'Sonstiges']);
assert.ok(S.expertGroups('filament').includes('Temperaturen'));
assert.ok(S.expertGroups('filament').includes('Kühlung'));
assert.ok(S.expertGroups('machine').includes('Bauraum & Düse'));
assert.ok(S.expertGroups('machine').includes('Maschinengrenzen'));
for (const sec of ['process', 'filament', 'machine']) {
  const n = S.expertGroups(sec).reduce((sum, g) => sum +
    catalog.SETTINGS_CATALOG[sec]
      .filter(e => e.group === g).length, 0);
  assert.strictEqual(n, catalog.SETTINGS_CATALOG[sec].length, sec);
}

/* Suche über Label + Key, Umlaute egal */
assert.ok(S.expertSearch(null, 'seam_position')
  .some(h => h.entry.key === 'seam_position'));
assert.ok(S.expertSearch(null, 'Naht')
  .some(h => h.entry.key === 'seam_position'));
assert.ok(S.expertSearch('machine', 'z_offset')
  .every(h => h.section === 'machine'));
assert.strictEqual(S.expertSearch(null, '').length, 525);
assert.strictEqual(
  S.expertSearch(null, 'gibts-nicht-xyz').length, 0);

/* Normalisieren/Validieren */
const lh = S.expertEntry('process', 'layer_height');
assert.strictEqual(S.expertNormalize(lh, '0,28'), '0.28');
assert.strictEqual(S.expertNormalize(lh, 'abc'), null);
const dens = S.expertEntry('process', 'sparse_infill_density');
assert.strictEqual(S.expertNormalize(dens, '20%'), '20%');
assert.ok(S.expertSameValue(dens, '15', '15%') === false,
  'Prozent-Flag zählt beim Katalog-Vergleich');
const brim = S.expertEntry('process', 'brim_type');
assert.ok(S.expertOptions(brim).includes('inner_only'),
  'reichere Standard-Optionen bleiben wählbar');
assert.strictEqual(S.expertNormalize(brim, 'inner_only'),
  'inner_only');
assert.strictEqual(S.expertNormalize(brim, 'bogus'), null);

/* Engine-Trennung: nur geänderte Zusatzwerte, Standard-Keys
   nicht doppelt, Drucker getrennt, post_process nie Engine */
const expert = {
  process: {
    // Zusatz-Key (nicht in Standard-115), geändert -> Engine
    accel_to_decel_factor: '60%',
    // Standard-Key darf hier nicht doppelt raus
    layer_height: '0.28',
    // unverändert (Katalog-Standard) -> nicht senden
    bridge_angle: '0',
    // unbekannter Key -> nie an Engine
    voellig_falsch: '1',
    // Skript-Aufruf -> blockiert, nur Export
    post_process: 'mein-skript.sh'
  },
  filament: {
    filament_type: 'PETG',
    nozzle_temperature: '260' // Standard-Key, kein Doppel
  },
  machine: {
    z_offset: '0.05',
    printable_area: '0x0,240x0,240x240,0x240'
  }
};
const ov = S.buildExpertOverrides(expert);
assert.strictEqual(ov.process.accel_to_decel_factor, '60%');
assert.strictEqual(ov.process.layer_height, undefined);
assert.strictEqual(ov.process.bridge_angle, undefined);
assert.strictEqual(ov.process.voellig_falsch, undefined);
assert.strictEqual(ov.process.post_process, undefined);
assert.strictEqual(ov.blocked.post_process, 'mein-skript.sh');
assert.strictEqual(ov.filament.filament_type, 'PETG');
assert.strictEqual(ov.filament.nozzle_temperature, undefined);
assert.strictEqual(ov.machine.z_offset, '0.05');
assert.ok(S.validateExpertValues(expert)
  .some(e => e.includes('voellig_falsch')));

/* Geändert-Zählung inkl. Standard-Abweichungen */
const counts = S.expertChangedCounts(
  { process: { accel_to_decel_factor: '60%' },
    filament: {}, machine: { z_offset: '0.05' } },
  { wall_loops: '3', nozzle_temperature: '260' },
  { wall_loops: '2', nozzle_temperature: '250' });
assert.deepStrictEqual(counts,
  { process: 2, filament: 1, machine: 1, total: 4 });

/* Zurücksetzen pro Bereich/gesamt (Logik wie in app.js) */
const combo = { expert: JSON.parse(JSON.stringify(expert)) };
S.ensureExpert(combo);
combo.expert.machine = {};
assert.deepStrictEqual(
  S.buildExpertOverrides(combo.expert).machine, {});
combo.expert = S.emptyExpert();
assert.strictEqual(
  S.expertChangedCounts(combo.expert, {}, {}).total, 0);

/* Export: getrennt, Orca-Stil, nur Geändertes, keine Secrets */
const profile = S.expertExportObject(
  { version: '2.5.0', printer: 's1', material: 'PETG',
    preset: '0,28 schnell' },
  expert,
  { wall_loops: '3', sparse_infill_density: '20',
    nozzle_temperature: '260' },
  { wall_loops: '2', sparse_infill_density: '15',
    nozzle_temperature: '250' });
assert.strictEqual(profile.process.accel_to_decel_factor, '60%');
assert.strictEqual(profile.process.wall_loops, '3');
assert.strictEqual(profile.process.sparse_infill_density, '20%');
assert.strictEqual(profile.process.post_process, 'mein-skript.sh');
assert.deepStrictEqual(profile.filament.nozzle_temperature,
  ['260']);
assert.deepStrictEqual(profile.filament.filament_type, ['PETG']);
assert.strictEqual(profile.machine.z_offset, '0.05');
assert.deepStrictEqual(profile.machine.printable_area,
  ['0x0', '240x0', '240x240', '0x240']);
assert.ok(!JSON.stringify(profile).match(/token|passwort/i));

/* Import: Export wieder einlesen (Roundtrip) + G-Code-Block */
const imp = S.parseProfileImport(JSON.stringify(profile),
  'profil.json');
assert.strictEqual(imp.values.wall_loops, '3');
assert.strictEqual(imp.values.nozzle_temperature, '260');
assert.strictEqual(imp.expert.process.accel_to_decel_factor,
  '60%');
assert.strictEqual(imp.expert.machine.z_offset, '0.05');
assert.ok(imp.expertCount >= 3 && imp.count > imp.expertCount);
const gcode = '; CONFIG_BLOCK_START\n' +
  '; layer_height = 0.28\n; accel_to_decel_factor = 60%\n' +
  '; z_offset = 0.05\n; api_key = geheim\n' +
  '; CONFIG_BLOCK_END\nG1 X10\n';
const gimp = S.parseProfileImport(gcode, 'test.gcode');
assert.strictEqual(gimp.values.layer_height, '0.28');
assert.strictEqual(gimp.expert.process.accel_to_decel_factor,
  '60%');
assert.strictEqual(gimp.expert.machine.z_offset, '0.05');
assert.strictEqual(gimp.ignoredSecret, 1);

/* Java-Allowlisten decken den Katalog exakt ab */
const java = fs.readFileSync(path.join(__dirname, '..', 'src',
  'de', 'oskar', 'druckarchiv', 'Slicer.java'), 'utf8');
for (const sec of ['process', 'filament', 'machine']) {
  for (const e of catalog.SETTINGS_CATALOG[sec]) {
    assert.ok(java.includes('"' + e.key + '"'),
      'Java-Allowlist fehlt ' + sec + '/' + e.key);
  }
}
assert.ok(java.includes('machineOverrides'),
  'Druckerwerte getrennt an Java');
assert.ok(java.includes('expertMachineIgnored'),
  'ehrliche Rückmeldung zu Druckerwerten');
assert.ok(!/setSelection[\s\S]{0,400}machineOverrides/.test(
  java.split('setSelection')[1] || ''),
  'Druckerwerte nicht in setSelection');

/* Skript-Reihenfolge: Katalog vor slicer.js vor app.js */
const index = fs.readFileSync(path.join(__dirname, '..',
  'assets', 'www', 'index.html'), 'utf8');
assert.ok(index.indexOf('settings-catalog.js') <
  index.indexOf('slicer.js'));
assert.ok(index.indexOf('slicer.js') < index.indexOf('app.js'));
assert.ok(index.includes('Version 2.10.16'));


/* Alle 525 Hauptlabels Deutsch. Englischer Fachbegriff darf nur
   in Klammern dahinter stehen (z. B. „Randstreifen (Brim)“),
   der technische Schlüssel steht klein darunter. Ausnahmen
   ohne Klammern nur echte Eigennamen/Abkürzungen: G-Code,
   ACE, PETG, PEI, MMU, HS, HRC, SSL, BBL, M73, XY/Z/E/P2, Firmware (eingebürgerter Fachbegriff). */
const ENGLISH_WORDS = ('accel decel enable alternate extra wall ' +
  'bottom solid infill flow ratio surface bridge angle density ' +
  'support brim ears detection length counterbore hole bridging ' +
  'detect narrow internal overhang dont filter bridges draft ' +
  'shield elefant foot compensation layers arc fitting prime ' +
  'tower enforce ensure vertical shell thickness exclude object ' +
  'perimeters extrusion rate smoothing external perimeter only ' +
  'filename out gap fill flush into objects fuzzy skin ' +
  'first layer noise type octaves persistence point distance ' +
  'scale gcode comments label polyhole independent anchor ' +
  'combination direction jerk overlap initial travel speed inner ' +
  'interface shells interlocking beam count width boundary ' +
  'avoidance depth orientation ironing inset pattern spacing ' +
  'lattice make printable size max detour volumetric slope ' +
  'segment min bead feature factor skirt top minimum sparse ' +
  'area segmented region notes ooze prevention outer reverse ' +
  'threshold post process precise height preheat steps time rib ' +
  'fillet flat volume print order sequence raft contact ' +
  'expansion reduce crossing retraction role based wipe rotate ' +
  'scarf joint seam conditional entire loop walls single ' +
  'multi priming closing slicing slow down curled small ' +
  'model smooth discontinuity staggered seams standby temperature ' +
  'base critical regions remove thick timelapse tree branch ' +
  'diameter organic tip distribution transition deviation before ' +
  'wiping volumes activate air filtration chamber temp control ' +
  'adaptive pressure advance additional cooling fan bed plate ' +
  'cool colour default during exhaust eng engineering brass ' +
  'after adhesiveness category change final cost deretraction ' +
  'loading long retractions when cut minimal purge multitool ' +
  'ramming parameters retract lift above below restart changing ' +
  'distances soluble stamping toolchange delay unloading vendor ' +
  'hop full idle range high low pellet coefficient required ' +
  'nozzle freq vitrification textured supertack auxiliary use ' +
  'printhost mesh probe tube disable emit machine limits to ' +
  'move clearance lid rod offset kickstart speedup flavor head ' +
  'wrap zone current swap host parking pos modded printer ' +
  'preferred printable structure technology variant ignore ' +
  'revoke printing by template custom thumbnails switch lapse')
  .split(' ');
function mainLabel(label) {
  return label.replace(/\([^)]*\)/g, ' ')
    .replace(/G-Code/g, ' ').toLowerCase();
}
let checkedLabels = 0;
for (const sec of ['process', 'filament', 'machine']) {
  for (const e of catalog.SETTINGS_CATALOG[sec]) {
    checkedLabels++;
    const words = mainLabel(e.label).split(/[^a-zäöüß]+/)
      .filter(Boolean);
    const bad = words.filter(w => ENGLISH_WORDS.includes(w));
    assert.deepStrictEqual(bad, [],
      'englisches Hauptlabel ' + sec + '/' + e.key + ': ' +
      e.label);
    if (e.en) assert.notStrictEqual(e.label, e.en, e.key);
    assert.ok(!/Flow &|Retraction/.test(e.group),
      'englische Gruppe ' + e.key + ': ' + e.group);
  }
}
assert.strictEqual(checkedLabels, 525,
  'alle 525 Hauptlabels geprüft');
/* Screenshot-Beispiele + Suche Deutsch/Englisch/Schlüssel */
assert.strictEqual(
  S.expertEntry('process', 'gcode_add_line_number').label,
  'G-Code: Zeilennummern hinzufügen');
assert.strictEqual(
  S.expertEntry('process', 'lattice_angle_1').label,
  'Gitterwinkel 1');
assert.strictEqual(
  S.expertEntry('filament', 'cool_plate_temp').label,
  'Bett: kalte Platte (Cool Plate)');
for (const q of ['Zeilennummern', 'Gcode add line number',
    'gcode_add_line_number']) {
  assert.ok(S.expertSearch(null, q)
    .some(h => h.entry.key === 'gcode_add_line_number'),
    'Suche findet ' + q);
}
for (const q of ['Gitterwinkel', 'Lattice angle',
    'lattice_angle_1']) {
  assert.ok(S.expertSearch(null, q)
    .some(h => h.entry.key === 'lattice_angle_1'),
    'Suche findet ' + q);
}
for (const q of ['kalte Platte', 'Cool plate temp',
    'cool_plate_temp']) {
  assert.ok(S.expertSearch(null, q)
    .some(h => h.entry.key === 'cool_plate_temp'),
    'Suche findet ' + q);
}
/* Schnellfelder (Teilmenge) ebenfalls deutsch im Hauptlabel */
for (const f of S.SLICER_FIELDS) {
  const words = mainLabel(f[1]).split(/[^a-zäöüß]+/)
    .filter(Boolean);
  assert.deepStrictEqual(
    words.filter(w => ENGLISH_WORDS.includes(w)), [],
    'englisches Schnell-Label ' + f[0] + ': ' + f[1]);
}
/* Auswahlwerte deutsch anzeigen, Engine-Wert unverändert;
   Eigennamen Klipper/Marlin/OctoPrint/Gyroid/CoreXY bleiben. */
assert.strictEqual(S.expertOptionLabel('no_brim'),
  'Kein Randstreifen');
assert.strictEqual(S.expertOptionLabel('rectilinear'),
  'Geradlinig');
assert.strictEqual(S.expertOptionLabel('klipper'), 'Klipper');
const appJs = fs.readFileSync(path.join(__dirname, '..',
  'assets', 'www', 'app.js'), 'utf8');
assert.ok(appJs.includes('expertOptionLabel(o)'),
  'Experten-Auswahl zeigt deutsche Optionslabels');
assert.ok(appJs.includes('class="expert-key"'),
  'technischer Schlüssel klein unter dem Label');

console.log('Alle Experten-Tests ok (525 = 300 + 116 + 109)');
