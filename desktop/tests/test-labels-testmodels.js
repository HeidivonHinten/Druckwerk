'use strict';
/* 1.8.3 Zusatz: alle 525 Hauptlabels Deutsch + eigene
   Kalibrier-/Testmodelle (Geometrie, Manifold, Slice-Vorbereitung). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { SETTINGS_CATALOG, SETTINGS_COUNTS } =
  require('../src/renderer/shared/settings-catalog');
const { SETTINGS_LABELS_DE, settingLabelDe, settingGroupDe } =
  require('../src/renderer/shared/settings-labels-de');
const gen = require('../src/renderer/shared/generator');
const { parseStl, bounds } = require('../src/lib/stl');

/* --- 525 Labels deutsch --- */
const all = [];
for (const cat of Object.keys(SETTINGS_CATALOG))
  for (const f of SETTINGS_CATALOG[cat]) all.push({ cat, f });
assert.strictEqual(all.length, 525);
assert.strictEqual(SETTINGS_COUNTS.total, 525);
assert.strictEqual(Object.keys(SETTINGS_LABELS_DE).length, 525,
  'genau 525 deutsche Labels, keine Lücke/kein Extra');
/* Ausnahmen (begründet): Eigennamen/Abkürzungen G-Code, ACE-Fach/
   MMU, PEI, HRC, HS-Düse, Supertack-Platte, ID, XY/Z/E, M73, SSL,
   P2-Lüfter, etablierter Begriff Pressure Advance in Klammern,
   deutsche Fachwörter Filament/Extruder/Standard/Modell. */
const AUSNAHMEN = ['g-code', 'ace', 'ams', 'mmu', 'pei', 'hrc', 'hs',
  'supertack', 'id', 'xy', 'z', 'e', 'm73', 'ssl', 'p2',
  'pressure advance', 'filament', 'extruder', 'standard', 'modell'];
const ENGLISCH = new Set(('enable disable speed temperature temp layer ' +
  'wall walls infill bridge bridges support fan cooling flow pressure ' +
  'advance retraction nozzle bed chamber plate angle length width ' +
  'height density pattern surface bottom top inner outer first ' +
  'initial travel jerk acceleration lattice gcode add line number ' +
  'cool hot textured eng skirt brim raft prime wipe tower seam ' +
  'overhang shell solid sparse fuzzy skin ironing gap fill target ' +
  'detection ears max min factor alternate extra detect thin narrow ' +
  'internal dont draft shield foot compensation arc fitting ' +
  'enforce ensure vertical exclude object perimeters extrusion rate ' +
  'smoothing external perimeter only filename flush into ' +
  'objects hole polyhole threshold twisted independent anchor ' +
  'combination direction overlap interface shells interlocking beam ' +
  'count boundary avoidance depth orientation make printable size ' +
  'detour distance volumetric slope segment feature skirt notes ' +
  'only one ooze prevention reverse post process precise preheat ' +
  'steps time rib fillet flat skip points volume print order ' +
  'sequence contact expansion layers reduce crossing role based ' +
  'rotate scarf joint threshold conditional entire loop slope steps ' +
  'type single multi material priming closing slicing mode slow ' +
  'down curled small area compensation smooth discontinuity ' +
  'template staggered seams standby delta base spacing critical ' +
  'regions remove thick timelapse generator transition deviation ' +
  'before loops bridging cone purge sparse rotation volumes ' +
  'contour compensation activate air filtration chamber control ' +
  'adaptive additional default colour during exhaust complete ' +
  'adhesiveness category change final moves cost deretraction ' +
  'diameter flush soluble loading unloading long when cut minimal ' +
  'multitool ramming notes prime parameters before lift above below ' +
  'enforce restart changing distances minimum shrink shrinkage ' +
  'stamping toolchange delay vendor hop types full idle range high ' +
  'low pellet coefficient freq required slowdown textured mesh ' +
  'margin auxiliary use printhost exclude probe before role ' +
  'cooling tube emit machine limits extra clearance lid rod ' +
  'offset kickstart speedup wrap zone current swap host long cut ' +
  'load tool unload manual preferred printable printer ' +
  'structure technology variant ignore revoke printing object ' +
  'technology orientation area multiplier notes').split(' '));
for (const { f } of all) {
  const label = settingLabelDe(f);
  assert.ok(label && label.length > 2, f.key + ' Label fehlt');
  let pruef = label.toLowerCase();
  for (const a of AUSNAHMEN)
    pruef = pruef.replace(new RegExp('\\b' +
      a.replace(/[-]/g, '\\-') + '\\b', 'g'), ' ');
  const woerter = pruef.split(/[^a-zäöüß]+/).filter(Boolean);
  const englisch = woerter.filter(w => ENGLISCH.has(w));
  assert.deepStrictEqual(englisch, [],
    f.key + ' englisches Hauptlabel: „' + label + '“');
}
/* des Nutzers Beispiele */
assert.strictEqual(SETTINGS_LABELS_DE.gcode_add_line_number,
  'G-Code: Zeilennummern einfügen');
assert.strictEqual(SETTINGS_LABELS_DE.lattice_angle_1, 'Gitter-Winkel 1');
assert.strictEqual(SETTINGS_LABELS_DE.cool_plate_temp,
  'Bett-Temperatur kühle Platte');
assert.strictEqual(settingGroupDe('Retraction'), 'Rückzug');
assert.strictEqual(settingGroupDe('Flow & Pressure Advance'),
  'Materialfluss & Druckvorschub');
/* Suche Deutsch + Schlüssel + Original */
const hay = f => (settingLabelDe(f) + ' ' + f.label + ' ' + f.key +
  ' ' + f.group).toLowerCase();
const find = q => all.filter(({ f }) => hay(f).includes(q))
  .map(({ f }) => f.key);
assert.ok(find('gitter-winkel').includes('lattice_angle_1'));
assert.ok(find('lattice_angle_1').includes('lattice_angle_1'));
assert.ok(find('kühle platte').includes('cool_plate_temp'));
assert.ok(find('zeilennummern').includes('gcode_add_line_number'));
assert.ok(find('naht').includes('seam_position'));
assert.ok(find('seam').includes('seam_position'),
  'englisches Original bleibt suchbar');
/* UI-Verdrahtung */
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'),
  'utf8');
const index = fs.readFileSync(
  path.join(root, 'src/renderer/index.html'), 'utf8');
assert.ok(index.includes('settings-labels-de.js'));
assert.ok(app.includes('settingLabelDe(f)'));
assert.ok(app.includes('deutscher Name oder Schlüssel'));
assert.ok(app.includes('Kalibrier- &amp; Testmodelle'));

/* --- Testmodelle --- */
const IDS = ['test-xyz-wuerfel', 'test-boot', 'test-temperaturturm',
  'test-rueckzug', 'test-bruecken', 'test-ueberhang',
  'test-toleranz', 'test-erste-schicht', 'test-fluss',
  'test-druckvorschub', 'test-fadenziehen', 'test-masshaltigkeit'];
assert.strictEqual(gen.GEN_TEMPLATES.length, 70);
assert.strictEqual(gen.GEN_CATALOG.length, 1060);
for (const id of IDS) {
  const tpl = gen.genTemplateById(id);
  assert.ok(tpl, id + ' Vorlage fehlt');
  assert.ok(tpl.note.length > 60, id + ' Anleitung fehlt');
  const r = gen.generatePart(id, {}, 's1');
  assert.ok(r.ok, id + ' ' + r.errors);
  assert.ok(r.volume > 0, id + ' Volumen');
  assert.ok(gen.genCheckManifold(r.mesh).ok, id + ' manifold');
  assert.ok(gen.genPrintability(r).ok,
    id + ' druckbar (Bett/Manifold/Wand)');
  assert.ok(r.name.endsWith('.stl'), id + ' Dateiname');
  /* Slice-Vorbereitung: STL schreiben/lesen, Maße stimmen */
  const stl = gen.genStlAscii(r.mesh, id);
  const tris = parseStl(Buffer.from(stl));
  assert.strictEqual(tris.length, r.mesh.tris.length, id + ' STL');
  const b = bounds(tris);
  for (let a = 0; a < 3; a++)
    assert.ok(Math.abs(b.size[a] - r.size[a]) < 0.01,
      id + ' STL-Maß Achse ' + a);
  assert.ok(r.size[0] <= 250 && r.size[1] <= 250,
    id + ' passt aufs Kobra-S1-Bett');
}
/* Maße konkret */
const xyz = gen.generatePart('test-xyz-wuerfel', {}, 's1');
assert.deepStrictEqual(xyz.size.slice(0, 2), [20, 20],
  'XYZ-Würfel X/Y exakt 20 mm');
assert.ok(xyz.size[2] > 20 && xyz.size[2] < 21,
  'Z 20 mm + Buchstabe');
assert.deepStrictEqual(
  gen.generatePart('test-xyz-wuerfel', { groesse: 30 }, 's1')
    .size.slice(0, 2), [30, 30], 'XYZ parametrisch');
const boot = gen.generatePart('test-boot', {}, 's1');
assert.strictEqual(Math.round(boot.size[0]), 60);
assert.ok(gen.genTemplateById('test-boot').note
  .includes('kein kopiertes Fremdmodell'));
const tol = gen.generatePart('test-toleranz', {}, 's1');
assert.strictEqual(tol.holes.length, 5);
assert.deepStrictEqual(tol.holes.map(h =>
  Math.round(h.d * 10) / 10), [8, 8.1, 8.2, 8.3, 8.4],
  'Toleranz-Spiel 0 bis 0,4 mm');
/* Auffindbar in Bibliothek/Generator-Suche */
for (const [q, id] of [['benchy', 'kalibrierung-test-boot'],
    ['xyz', 'kalibrierung-test-xyz-wuerfel'],
    ['temperaturturm', 'kalibrierung-test-temperaturturm'],
    ['toleranz', 'kalibrierung-test-toleranz'],
    ['kalibrierung', null]]) {
  const hits = gen.genCatalogSearch(q, 'Alle');
  assert.ok(hits.length >= (id ? 1 : 12), 'Suche ' + q);
  if (id) assert.ok(hits.some(v => v.id === id), 'Suche ' + q);
}
assert.strictEqual(gen.genCatalogSearch('', '3D-Druck & Filament')
  .filter(v => v.sub === 'Kalibrierung & Testmodelle').length, 12);

console.log('Labels/Testmodelle OK: 525 Hauptlabels Deutsch, ' +
  'Suche Deutsch+Schlüssel, 12 Testmodelle manifold/slice-bereit');
