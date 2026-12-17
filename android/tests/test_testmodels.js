'use strict';
/* Kalibrier-/Testmodelle: eigene Geometrie in Bibliothek (STL)
   und Generator, Suche, Maße/Anleitung, Slice-Vorbereitung. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.join(__dirname, '..');
const gen = require(path.join(root, 'assets/www/generator.js'));
const app = fs.readFileSync(path.join(root, 'assets/www/app.js'), 'utf8');

global.window = {};
require(path.join(root, 'assets/www/models.js'));
const projects = global.window.MODELS.projects;
const proj = projects.find(p => p.id === 'testmodelle');
assert.ok(proj, 'Bibliotheksordner Kalibrier- & Testmodelle');
assert.strictEqual(proj.name, 'Kalibrier- & Testmodelle');
assert.strictEqual(proj.files.length, 12, '12 Testmodelle');
assert.ok(proj.description.includes('Testboot') &&
  proj.description.includes('Benchy'), 'Ordnerbeschreibung deutsch');
const total = projects.reduce((n, p) => n + p.files.length, 0);
assert.strictEqual(total, 46, '46 Bibliotheksmodelle gesamt');

const EXPECTED = [
  ['test-xyz', 'XYZ', [20, 20, 20]],
  ['test-boot', 'Testboot', [60, 31, 48]],
  ['test-temperaturturm', 'Temperaturturm', [30, 36, 48]],
  ['test-retraction', 'Retraction', [50, 10, 30]],
  ['test-bruecken', 'Brücken', [52, 52, 25]],
  ['test-ueberhang', 'Überhang', [57, 25, 40]],
  ['test-toleranz', 'Toleranz', [80, 44, 14]],
  ['test-erste-schicht', 'Erste-Schicht', [60, 60, 1]],
  ['test-flow', 'Flow', [30, 30, 30]],
  ['test-pressure-advance', 'Pressure-Advance', [80, 40, 4]],
  ['test-stringing', 'Stringing', [46, 46, 30]],
  ['test-masshaltigkeit', 'Maßhaltigkeit', [50, 30, 15]]
];

function parseStl(file) {
  const buf = fs.readFileSync(file);
  assert.ok(buf.length >= 84, file + ' STL-Kopf');
  const n = buf.readUInt32LE(80);
  assert.strictEqual(84 + n * 50, buf.length,
    file + ' binäre STL vollständig');
  const tris = [];
  for (let i = 0; i < n; i++) {
    const base = 84 + i * 50 + 12;
    const tri = [];
    for (let v = 0; v < 3; v++) {
      tri.push([buf.readFloatLE(base + v * 12),
        buf.readFloatLE(base + v * 12 + 4),
        buf.readFloatLE(base + v * 12 + 8)]);
    }
    tris.push(tri);
  }
  return { tris };
}

EXPECTED.forEach(([id, word, size], i) => {
  const tpl = gen.genTemplateById(id);
  assert.ok(tpl, 'Generator-Vorlage ' + id);
  assert.strictEqual(tpl.category, 'Kalibrierung & Test', id);
  assert.ok(tpl.note.includes('Anleitung:'), id + ' Anleitung');
  const r = gen.generatePart(id, {}, 's1');
  assert.ok(r.ok, id + ' erzeugen: ' + r.errors);
  assert.ok(gen.genCheckManifold(r.mesh).ok, id + ' manifold');
  assert.ok(r.volume > 100, id + ' Volumen');
  assert.strictEqual(r.warnings.length, 0, id + ' keine Warnung');
  r.size.forEach((v, axis) => assert.ok(
    Math.abs(v - size[axis]) <= 1.2,
    id + ' Maß Achse ' + axis + ': ' + v + ' statt ' + size[axis]));
  assert.ok(r.size[0] <= 250 && r.size[1] <= 250, id + ' passt aufs Bett');

  const f = proj.files[i];
  assert.ok(f.title.includes(word), 'Bibliothekstitel ' + word);
  assert.ok(f.desc.includes('Anleitung:'), word + ' Anleitung in Bibliothek');
  assert.ok(f.desc.includes('mm'), word + ' Maße in Beschreibung');
  assert.ok(f.tags && f.tags.length > 5, word + ' Suchbegriffe');
  const stlPath = path.join(root, 'testmodelle-src', f.name);
  assert.ok(fs.existsSync(stlPath), 'Quelle ' + f.name);
  const mesh = parseStl(stlPath);
  const stats = gen.genMeshStats(mesh);
  assert.ok(stats.volume > 100, word + ' STL Volumen');
  assert.ok(gen.genCheckManifold(mesh).ok, word + ' STL manifold');
  stats.size.forEach((v, axis) => assert.ok(
    Math.abs(v - size[axis]) <= 1.2,
    word + ' STL Maß Achse ' + axis + ': ' + v));
  assert.ok(Math.abs(stats.min[2]) < 0.01, word + ' liegt auf dem Bett');
});

/* Suche: Bibliothek (Titel/Beschreibung/Tags) und Generator */
const hay = proj.files.map(f =>
  (f.name + ' ' + f.title + ' ' + f.desc + ' ' + f.tags)
    .toLowerCase()).join('\n');
for (const q of ['xyz', 'benchy', 'testboot', 'temperaturturm',
    'retraction', 'rückzug', 'brücken', 'überhang', 'toleranz',
    'erste schicht', 'flow', 'pressure advance', 'stringing',
    'maßhaltigkeit']) {
  assert.ok(hay.includes(q), 'Bibliothekssuche findet ' + q);
}
assert.ok(app.includes('e.f.title') && app.includes('e.f.desc') &&
  app.includes('e.f.tags') && app.includes('e.p.description'),
  'entrySearchText nutzt Titel/Beschreibung/Tags');
for (const q of ['xyz', 'benchy', 'temperaturturm', 'retraction',
    'brücken', 'überhang', 'toleranz', 'erste schicht', 'flow',
    'pressure advance', 'stringing', 'maßhaltigkeit']) {
  assert.ok(gen.genCatalogSearch(q).length >= 1,
    'Generator-Suche findet ' + q);
}
assert.strictEqual(
  gen.genCatalogSearch('', 'Kalibrierung & Test').length, 12,
  'Generator-Kategorie Kalibrierung & Test mit 12 Varianten');
assert.strictEqual(gen.GEN_TEMPLATES.length, 70);
assert.strictEqual(gen.GEN_CATALOG.length, 1060);

/* Slice-Vorbereitung: jedes Testmodell ist Slicer-Modelloption
   (Route #/s/testmodelle/<i>), STL parsebar und betttauglich. */
assert.ok(app.includes('function slicerModelOptions()') &&
  app.includes("route: '#/s/' + pr.id + '/' + i") &&
  app.includes('f.title || f.name'),
  'Slicer-Modellauswahl enthält Bibliotheksmodelle mit Titel');
proj.files.forEach((f, i) => {
  assert.ok(/\.stl$/i.test(f.name), f.name + ' slicebar (STL)');
  const route = '#/s/testmodelle/' + i;
  assert.ok(route.startsWith('#/s/testmodelle/'), route);
});

/* Eigenes Testboot, kein Fremdmodell kopiert */
const boot = proj.files[1];
assert.ok(boot.desc.includes('kein Benchy') ||
  boot.desc.includes('statt Benchy'), 'Testboot ehrlich beschriftet');

/* v2.10.11: Testdrucke prominent + Suche Test/XYZ */
const ha = fs.readFileSync(path.join(root, 'assets/www/ha.js'), 'utf8');
const genSrc = fs.readFileSync(
  path.join(root, 'assets/www/generator.js'), 'utf8');
const index = fs.readFileSync(
  path.join(root, 'assets/www/index.html'), 'utf8');
assert.ok(hay.includes('test'), 'Bibliothekssuche findet Test');
assert.ok(gen.genCatalogSearch('test').length >= 1,
  'Generator-Suche findet Test');
assert.ok(gen.genCatalogSearch('xyz').some(
  v => v.template === 'test-xyz'),
  'Generator-Suche XYZ findet XYZ-Wuerfel');
assert.ok(gen.genSearchTemplates('test').some(
  x => x.id === 'test-xyz'), 'Vorlagen-Suche Test findet XYZ');
assert.ok(ha.includes('function xyzTestCardHtml') &&
  ha.includes('data-testdruck-xyz') &&
  ha.includes('XYZ-Würfel-Testdruck (geführt)'),
  'XYZ-Testdruck-Karte mit gefuehrtem Knopf');
assert.ok(app.includes("xyzTestCardHtml('library')"),
  'Bibliothek oben: Testdrucke-Karte');
assert.ok(genSrc.includes("xyzTestCardHtml('generator')"),
  'Modell erstellen oben: Testdrucke-Karte');
assert.ok(app.includes("xyzTestCardHtml('slicer')") &&
  app.includes('function renderTestPrints()') &&
  app.includes("parts[0] === 'testdrucke'"),
  'Slicer unten + Testdrucke-Seite');
assert.ok(index.indexOf('Testdrucke · XYZ-Würfel') >
    index.indexOf('data-drawer-nav="#/gcode"') &&
  index.indexOf('Testdrucke · XYZ-Würfel') <
    index.indexOf('data-menu-group="teile"'),
  'Menue Slicen ganz unten: Testdrucke');
assert.ok(!ha.includes('data-ha-start-check') &&
  !ha.includes('data-ha-test-check') &&
  !ha.includes('Checkliste offen') &&
  ha.includes("confirmLabel: 'Druck starten'") &&
  ha.includes('Bett frei, richtiger Drucker, Filament passt'),
  'Start-Dialog: eine Bestätigung, ein Knopf, keine Haken');

console.log('Testmodelle ok: 12 STL + 12 Generator-Vorlagen, ' +
  'Geometrie/manifold/Maße, Suche, Slice-Vorbereitung');
