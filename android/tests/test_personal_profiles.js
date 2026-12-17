'use strict';
/* v2.9.8: des Nutzers persönliche Anycubic-Presets (Mein Profil).
   69 Profile, Vorauswahl S1/PETG/0,28, keine Secrets/Pfade,
   Anwendung nur ausdrücklich (app.js), Werte gegen Engine-
   Baseline als Overrides. Host-Slice: tests/host_slice_test.py
   Variante mein-profil-028-petg. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const ctx = { console, module: { exports: {} } };
vm.createContext(ctx);
['slicer-presets.js', 'settings-catalog.js',
 'personal-profiles.js', 'slicer.js'].forEach(f => {
  vm.runInContext(read('assets/www/' + f), ctx, { filename: f });
});
const s = ctx.module.exports;
const data = ctx.PERSONAL_PROFILES;

/* Bestand: 8 + 23 + 38 = 69, eindeutige IDs, doppelte Namen
   ehrlich unterschieden */
assert.strictEqual(
  [data.counts.machine, data.counts.filament, data.counts.process]
    .join(','), '8,23,38',
  '69 Profile: 8 Maschine, 23 Filament, 38 Prozess');
const ids = new Set();
s.PERSONAL_KINDS.forEach(kind => {
  assert.strictEqual(s.personalProfileList(kind).length,
    data.counts[kind], kind + ' vollständig');
  s.personalProfileList(kind).forEach(p => {
    assert.ok(!ids.has(p.id), 'ID eindeutig: ' + p.id);
    ids.add(p.id);
    assert.ok(p.label && p.settings, 'Label + Einstellungen: ' + p.id);
  });
});
const labels = s.PERSONAL_KINDS.flatMap(kind =>
  s.personalProfileList(kind).map(p => kind + '|' + p.label));
assert.strictEqual(new Set(labels).size, labels.length,
  'Alle Labels eindeutig (Duplikate gekennzeichnet)');

/* Keine Secrets, keine Pfade/Konto-IDs, kein post_process */
const raw = read('assets/www/personal-profiles.js');
assert.ok(!/token|passw|secret|api[_-]?key|authorization|cookie|credential/i
  .test(raw.replace(/Keine Pfade[^*]*/, '')),
  'Keine Secret-Keys in personal-profiles.js');
assert.ok(!raw.includes('user/') && !raw.includes('"path"'),
  'Keine Quellpfade/Konto-IDs übernommen');
s.PERSONAL_KINDS.forEach(kind =>
  s.personalProfileList(kind).forEach(p => {
    assert.ok(!('post_process' in p.settings),
      'post_process nie übernommen: ' + p.label);
  }));

/* Vorauswahl: Kobra S1 Combo + PETG 250/85 Flow 0,95 +
   0,28 mm, 3 Wände, 10 % Infill */
const sel = s.personalDefaultSelection();
const resolved = s.personalResolveSelection(sel);
assert.strictEqual(resolved.machine.name,
  'Anycubic Kobra S1 0.4 nozzle -Petg');
assert.strictEqual(resolved.filament.name,
  'Anycubic PETG @Anycubic Kobra S1 0.4 nozzle - Petg');
assert.strictEqual(resolved.process.name,
  '0.28mm Standard @AC KS1 - PETG');
const target = s.personalTarget(sel);
assert.strictEqual(target.printer, 's1');
assert.strictEqual(target.material, 'PETG');
assert.strictEqual(target.warnings.length, 0);
const ref = s.personalReference(sel, 's1', 'PETG');
const v = ref.presetValues;
assert.strictEqual(v.layer_height, '0.28');
assert.strictEqual(v.wall_loops, '3');
assert.strictEqual(v.sparse_infill_density, '10');
assert.strictEqual(v.nozzle_temperature, '250');
assert.strictEqual(v.hot_plate_temp, '85');
assert.strictEqual(v.textured_plate_temp, '85');
assert.strictEqual(v.curr_bed_type, 'Textured PEI Plate');
assert.strictEqual(v.filament_flow_ratio, '0.95');
assert.strictEqual(ref.personal.counts.unknown, 0,
  'Vorauswahl: alle Werte enginebekannt');
assert.ok(ref.personal.counts.standard >= 20 &&
  ref.personal.counts.expert >= 15 &&
  ref.personal.counts.machine >= 1,
  'Standard- + Experten- + Maschinenwerte gezählt');
assert.strictEqual(s.validateValues(v).length, 0);
assert.strictEqual(
  s.validateExpertValues(ref.personal.expert).length, 0);

/* Overrides gegen Engine-Baseline (0,20-Standard + Layer):
   genau die Abweichungen gehen an die Engine */
const ov = s.buildOverrides(v, ref.baseValues);
assert.strictEqual(ov.process.layer_height, '0.28');
assert.strictEqual(ov.process.wall_loops, '3');
assert.strictEqual(ov.process.sparse_infill_density, '10%');
assert.strictEqual(ov.filament.hot_plate_temp, '85');
assert.strictEqual(ov.filament.filament_flow_ratio, '0.95');
const exOv = s.buildExpertOverrides(ref.personal.expert);
assert.ok(Object.keys(exOv.process).length >= 1 &&
  Object.keys(exOv.filament).length >= 10,
  'Experten-Overrides Prozess + Filament');
assert.strictEqual(exOv.machine.nozzle_type, 'hardened_steel',
  'Maschinenwert gespeichert (Engine nimmt ihn nicht an)');

/* Alle 69 Profile einzeln anwendbar: kein Absturz, Werte
   valide (inkl. 1000 Wände SchnellMassiv, slow_down 0) */
s.PERSONAL_KINDS.forEach(kind => {
  s.personalProfileList(kind).forEach(p => {
    const one = Object.assign({}, sel, { [kind]: p.id });
    const t = s.personalTarget(one);
    const r = s.personalReference(one, t.printer, t.material);
    assert.strictEqual(s.validateValues(r.presetValues).length, 0,
      kind + ' ' + p.label + ': Standardwerte valide');
    assert.strictEqual(
      s.validateExpertValues(r.personal.expert).length, 0,
      kind + ' ' + p.label + ': Expertenwerte valide');
  });
});

/* Gemischte Auswahl warnt, unbekannte IDs fallen auf
   Vorauswahl zurück, Auswahl-Vergleich für „geändert“ */
const k3Filament = s.personalProfileList('filament')
  .find(p => p.printer === 'k3v2');
const mixed = s.personalTarget(
  Object.assign({}, sel, { filament: k3Filament.id }));
assert.ok(mixed.warnings.length >= 1,
  'K3-Filament am S1 wird gewarnt');
assert.strictEqual(JSON.stringify(
  s.personalNormalizeSelection({ machine: 'nope' })),
  JSON.stringify(sel),
  'Unbekannte ID -> Vorauswahl, nichts angewendet');
assert.ok(s.personalSameSelection(sel, sel));
assert.ok(!s.personalSameSelection(sel,
  Object.assign({}, sel, { filament: k3Filament.id })));

/* App-Integration: klar als Mein Profil wählbar, Auswahl
   gespeichert, Übernehmen explizit, Standards sonst gleich */
const app = read('assets/www/app.js');
const index = read('assets/www/index.html');
assert.ok(index.includes('personal-profiles.js') &&
  index.indexOf('personal-profiles.js') <
  index.indexOf('slicer.js'),
  'personal-profiles.js vor slicer.js geladen');
assert.ok(app.includes("'Mein Profil (persönliche Presets)'") &&
  app.includes("presetId === '__personal'"),
  'Mein Profil im Preset-Menü wählbar');
['Maschine (8)', 'Filament (23)', 'Prozess (38)'].forEach(label =>
  assert.ok(app.includes("fieldWrap('" + label + "'"),
    'Auswahlfeld: ' + label));
assert.ok(app.includes('id="personal-apply"') &&
  app.includes('Mein Profil übernehmen') &&
  app.includes('Die Auswahl ') &&
  app.includes('allein ändert nichts'),
  'Übernehmen explizit, Auswahl allein ändert nichts');
assert.ok(app.includes('st.personalSelection =') &&
  app.includes('c.personalSelection =') &&
  app.includes("c.presetId = '__personal'"),
  'Auswahl + übernommene Auswahl gespeichert');
assert.ok(app.includes('Auswahl geändert, noch nicht übernommen'),
  'Geänderte Auswahl ehrlich markiert');
/* Bisherige Standards unverändert (kein Auto-Übernehmen) */
assert.ok(app.includes("wall_loops: String(defaults.slicer.walls)") &&
  app.includes("sparse_infill_pattern: 'crosshatch'") &&
  app.includes("curr_bed_type: 'High Temp Plate'"),
  'Bisherige Standards in getCombo unverändert');
assert.ok(!/personalSelection[\s\S]{0,200}applyPersonalProfile\(\)/
  .test(app), 'Kein automatisches Übernehmen beim Laden');

console.log('test_personal_profiles.js: ok (v2.9.8, 69 Profile)');
