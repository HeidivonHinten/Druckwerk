'use strict';
/* Hänger-Schutz: schwere Wege messen + Lazy/Begrenzungen prüfen. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const www = path.join(__dirname, '..', 'assets', 'www');
const read = f => fs.readFileSync(path.join(www, f), 'utf8');
const gen = require(path.join(www, 'generator.js'));

function ms(label, fn) {
  const t0 = process.hrtime.bigint();
  const r = fn();
  const dt = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(label + ': ' + dt.toFixed(1) + ' ms');
  return { r, dt };
}

/* 1060 Varianten durchsuchen muss schnell bleiben. */
const search = ms('Suche 1060 Varianten', () =>
  gen.genCatalogSearch('haken', 'Alle'));
assert.ok(search.dt < 250, 'Varianten-Suche zu langsam');
assert.strictEqual(gen.GEN_CATALOG.length, 1060);

/* Grundmodelle + erste Varianten erzeugen (mit Cache 2. Lauf). */
const basic = ms('12 Grundmodelle erzeugen', () =>
  ['haken','werkzeug-halter','box','winkel','knopf','griff',
   'kabelclip','schild','handy-stand','deckel','rohrschelle',
   'regalstift'].map(id =>
    gen.genDefaultResult(gen.genTemplateById(id))));
assert.ok(basic.dt < 3000, 'Grundmodelle zu langsam');
const basic2 = ms('12 Grundmodelle aus Cache', () =>
  ['haken','box','winkel'].map(id =>
    gen.genDefaultResult(gen.genTemplateById(id))));
assert.ok(basic2.dt < 50, 'Generator-Cache wirkt nicht');

/* Strukturelle Bremsen gegen Hänger. */
const i18n = read('i18n.js');
assert.ok(i18n.includes("if (lang === 'de') return;"),
  'Deutsch ohne Übersetzungs-Observer');
const ui = read('ui-state.js');
assert.ok(ui.includes('shown >= 120') &&
  ui.includes('enhanceRoots') &&
  !ui.includes("document.querySelectorAll('select[data-dw-enhanced]')"),
  'Auswahlblatt begrenzt, Enhance nur neue Selects');
const app = read('app.js');
assert.ok(app.includes('data-expert-lazy') &&
  app.includes('hits.slice(0, 80)') &&
  app.includes('allVisible.slice(0, 80)'),
  'Experte/Bibliothek lazy bzw. begrenzt');
const slicer = read('slicer.js');
assert.ok(slicer.includes('mutations[i].addedNodes'),
  'Slicer-Observer nur neue Knoten');
const generator = read('generator.js');
assert.ok(generator.includes('genResultCache') &&
  generator.includes('variants.slice(0, 36)'),
  'Generator Cache + 36 Karten');

/* Auswahl mit 600 Einträgen: Modell begrenzt auf 120, gewählter
   Eintrag bleibt sichtbar, Suche schnell. */
const slicerMod = require(path.join(www, 'slicer.js'));
const options600 = Array.from({ length: 600 }, (_, i) =>
  ['wert' + i, 'Eintrag ' + i + (i % 7 === 0 ? ' Waben' : '')]);
const sel = ms('Auswahl 600 filtern+begrenzen', () =>
  slicerMod.slicerSelectModel(options600, 'wert599', ''));
assert.strictEqual(sel.r.entries.length, 120);
assert.strictEqual(sel.r.total, 600);
assert.ok(sel.r.entries.some(e => e.selected),
  'Gewählter Eintrag darf nicht wegfallen');
assert.ok(sel.dt < 100, 'Auswahl 600 zu langsam');
const selSearch = ms('Auswahl 600 suchen', () =>
  slicerMod.slicerSelectModel(options600, 'wert0', 'waben'));
assert.ok(selSearch.r.total > 80 && selSearch.dt < 100);

/* Experten-Katalog 525: Suche über alle Bereiche. */
const catalog = require(path.join(www, 'settings-catalog.js'));
const allExpert = [].concat(...Object.values(
  catalog.SETTINGS_CATALOG || catalog.EXPERT_CATALOG || {}));
const expert = ms('Experte 525 durchsuchen', () =>
  allExpert.filter(e =>
    (e.label + ' ' + e.key).toLowerCase().includes('wand')));
console.log('Experten-Einträge gesamt: ' + allExpert.length +
  ', Treffer Wand: ' + expert.r.length);
assert.ok(allExpert.length >= 500, 'Experten-Katalog unvollständig');
assert.ok(expert.dt < 100, 'Experten-Suche zu langsam');

/* Sync-Diff mit 1000 Einträgen. */
const srv = require(path.join(www, 'server.js'));
function manifest(n, hashSuffix) {
  return { kind: 'sync-manifest', version: 1, entries:
    Array.from({ length: n }, (_, i) => ({
      id: 'file:importiert/datei' + i + '.stl', kind: 'file',
      name: 'datei' + i + '.stl', hash: 'h' + i + hashSuffix,
      size: 100, updatedAt: 1, deleted: false })) };
}
const syncDiffMs = ms('Sync-Diff 1000 Einträge', () =>
  srv.syncDiff(manifest(1000, ''), manifest(1000, '')));
assert.strictEqual(srv.syncDiffSummary(syncDiffMs.r).same, 1000);
assert.ok(syncDiffMs.dt < 250, 'Sync-Diff zu langsam');

/* Start/Route: Kern-Skripte parsen (Host-Proxy für Startlast). */
const parse = ms('Kern-Skripte parsen (Start)', () => {
  ['app.js', 'library.js', 'ha.js', 'server.js', 'generator.js',
   'slicer.js', 'ui-state.js'].forEach(f =>
    new Function(read(f)));
});
assert.ok(parse.dt < 2000, 'Start-Parse zu langsam');

/* Entprellung + Begrenzungen strukturell. */
assert.ok(read('ui-state.js').includes('enhanceRoots.splice(0, 40)'),
  'Observer-Warteschlange verwirft nichts');
assert.ok(read('slicer.js').includes('slice(0, 120)') ||
  read('slicer.js').includes('shown'),
  'Slicer-Auswahl begrenzt');
console.log('Performance/Hänger-Schutz ok');
