'use strict';
/* Mein Profil: 69 persönliche Anycubic-Presets, Standard-Kombi,
   Diff-auf-Basis-Logik, keine Secrets/Pfade, alte Standards. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../src/renderer/shared/my-profiles');
const { MY_PROFILES } = m;
const SLICER_PRESETS = require('../src/renderer/shared/slicer-presets');
const { machineConfig, processConfig, filamentConfig } =
  require('../src/lib/slicer-cli');

assert.deepStrictEqual(MY_PROFILES.counts,
  { machine: 8, filament: 23, process: 38 }, '8/23/38 Profile');
assert.strictEqual(MY_PROFILES.profiles.length, 69);
const ids = MY_PROFILES.profiles.map(p => p.id);
assert.strictEqual(new Set(ids).size, 69, 'IDs eindeutig (Duplikat-Namen)');
for (const p of MY_PROFILES.profiles) {
  assert.ok(!('path' in p), 'kein Pfad (Konto-ID) bei ' + p.name);
  for (const k of Object.keys(p.values))
    assert.ok(!/token|passw|secret|cookie|session|credential|api[_-]?key/i
      .test(k), 'kein Secret-Key ' + k);
}
const src = fs.readFileSync(path.join(__dirname, '..', 'src',
  'renderer', 'shared', 'my-profiles.js'), 'utf8');
assert.ok(!/user\/\d+\//.test(src), 'keine Konto-ID im Quelltext');

/* Standard-Kombi exakt wie vorgegeben */
const d = MY_PROFILES.defaults;
assert.strictEqual(d.printer, 's1');
assert.strictEqual(m.myProfileById(d.filament).name,
  'Anycubic PETG @Anycubic Kobra S1 0.4 nozzle - Petg');
assert.strictEqual(m.myProfileById(d.process).name,
  '0.28mm Standard @AC KS1 - PETG');
assert.strictEqual(m.myProfileById(d.machine).name,
  'Anycubic Kobra S1 0.4 nozzle -Petg');

/* Filament: Anzeige + Engine-Werte (BRASS gespiegelt) */
const filEntry = m.myFilamentEntry(m.myProfileById(d.filament));
assert.strictEqual(filEntry.brand, 'Mein Profil');
assert.strictEqual(filEntry.type, 'PETG');
assert.strictEqual(filEntry.nozzle, 250);
assert.strictEqual(filEntry.bed, 85);
const baseFil = SLICER_PRESETS.s1.filaments.PETG.values;
const filVals = m.myFilamentEngineValues(filEntry, baseFil);
assert.deepStrictEqual(filVals.nozzle_temperature, ['250'],
  'BRASS-Düse auf Basis-Key');
assert.deepStrictEqual(filVals.nozzle_temperature_initial_layer, ['255']);
assert.deepStrictEqual(filVals.textured_plate_temp, ['85']);
assert.deepStrictEqual(filVals.filament_flow_ratio, ['0.95']);
assert.strictEqual(filVals.hot_plate_temp, '70',
  'Basis-Bett bleibt, wenn Profil nur Textured setzt');
assert.ok(filVals.pressure_advance, 'Basiswerte bleiben erhalten');
const fc = filamentConfig({ label: filEntry.product, type: 'PETG',
  nozzle: 250, bed: 85 }, filVals);
assert.strictEqual(fc.name, filEntry.product);
assert.deepStrictEqual(fc.nozzle_temperature, ['250']);

/* Prozess: Diff auf 0,28-Basis, des Nutzers Werte gewinnen */
const baseProc = SLICER_PRESETS.s1.process
  .find(p => p.id === 's1-028').values;
const preset = m.myProcessPreset(m.myProfileById(d.process), baseProc);
assert.strictEqual(preset.myProfile, true);
assert.strictEqual(preset.values.layer_height, '0.28');
assert.strictEqual(preset.values.wall_loops, '3');
assert.strictEqual(preset.values.sparse_infill_density, '10',
  '10 % aus Profil, ohne %-Zeichen für App-Felder');
assert.strictEqual(preset.values.brim_type, 'outer_only');
assert.strictEqual(preset.values.brim_width, '1.5');
assert.strictEqual(preset.values.sparse_infill_pattern, 'crosshatch',
  'Basiswert bleibt');
const pc = processConfig(preset.values, '0.28mm Standard @AC KS1 - PETG');
assert.strictEqual(pc.name, '0.28mm Standard @AC KS1 - PETG');
assert.strictEqual(pc.layer_height, '0.28');

/* Alter Standard unverändert vorhanden */
assert.strictEqual(baseProc.layer_height, '0.28');
assert.strictEqual(baseProc.sparse_infill_density, '15');

/* Maschine: Diff + Config-Name */
const machVals = m.myMachineValues(m.myProfileById(d.machine));
assert.strictEqual(machVals.nozzle_type, 'hardened_steel');
const mc = machineConfig({ label: 'Kobra S1 Combo',
  enginePrinter: m.myProfileById(d.machine).name,
  bedW: 250, bedD: 250, bedH: 250, nozzle: 0.4 }, machVals);
assert.strictEqual(mc.name, 'Anycubic Kobra S1 0.4 nozzle -Petg');
assert.strictEqual(mc.nozzle_type, 'hardened_steel');
assert.deepStrictEqual(mc.printable_area[2], '250x250');

/* Alle Profile: Druckerzuordnung + Schichthöhen lesbar */
for (const p of m.myProfilesByKind('process'))
  assert.ok(m.myProfileLayerHeight(p), 'Schichthöhe: ' + p.name);
assert.ok(m.myProfilesByKind('process')
  .filter(p => p.printerKey === 's1').length >= 10);
assert.ok(m.myProfilesByKind('process')
  .filter(p => p.printerKey === 'k3v2').length >= 20);
for (const e of m.myFilamentEntries()) {
  assert.ok(e.nozzle >= 180 && e.nozzle <= 320, e.product);
  assert.ok(e.bed >= 0 && e.bed <= 130, e.product);
  assert.ok(e.flags === '' && e.quality === 'mein Profil');
}
console.log('Mein Profil OK: 69 Presets (8/23/38), Standard ' +
  'Kobra S1 + PETG 250/85 + 0,28/3 Wände/10 %/Brim außen, ' +
  'alte Basis unverändert, keine Secrets/Pfade');
