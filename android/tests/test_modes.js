'use strict';
/* Modi Einfach/Normal/Experte/Maximal: Migration,
   Sichtbarkeit, Schalter nur in Einstellungen +
   Ersteinrichtung, Katalog/Haken, KI-UI-Logik. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const www = path.join(__dirname, '..', 'assets', 'www');
const modes = require(path.join(www, 'modes.js'));
const gen = require(path.join(www, 'generator.js'));

assert.deepStrictEqual(modes.UI_MODE_IDS,
  ['einfach', 'normal', 'experte', 'maximal']);
assert.strictEqual(modes.normalizeUiMode('easy'), 'einfach');
assert.strictEqual(modes.normalizeUiMode('expert'), 'experte');
assert.strictEqual(modes.normalizeUiMode(null, false), 'normal');
assert.strictEqual(modes.normalizeUiMode(null, true), 'einfach');
for (const f of Object.keys(modes.MODE_FEATURES)) {
  assert.ok(modes.modeCan('maximal', f), f);
}
assert.ok(!('kiServer' in modes.MODE_FEATURES));
assert.ok(!modes.modeCan('experte', 'baukasten'));
assert.ok(modes.modeCan('maximal', 'serverParameter'));

/* Schalter nur in Einstellungen (library renderSettings)
   und Ersteinrichtung (data-onboard-mode) */
const read = n => fs.readFileSync(path.join(www, n), 'utf8');
const app = read('app.js'), lib = read('library.js'),
  index = read('index.html'), easy = read('easy.js'),
  generator = read('generator.js');
assert.ok(!index.includes('data-drawer-mode'),
  'kein Modus-Schalter im Seitenmenü');
assert.ok(!app.includes('modeSwitchHtml()'),
  'kein Modus-Schalter im Slicer/Start');
assert.ok(!app.includes("data-drawer-mode"),
  'keine Drawer-Modus-Handler');
assert.strictEqual(
  (lib.match(/modeSwitchHtml\(\)/g) || []).length, 1,
  'modeSwitch nur einmal (Einstellungen)');
assert.ok(lib.includes('data-onboard-mode'),
  'Ersteinrichtung fragt Modus');
assert.ok(lib.includes("'Modus', 'Fertig'") ||
  lib.includes("'Modus'"), 'Modus-Schritt vorhanden');
assert.ok(!easy.includes('help-mode-btn'),
  'kein Modus-Schalter in Hilfe-Leiste');
assert.ok(!generator.includes('kiUiEnhancePanel'), 'keine KI-Oberfläche');
assert.ok(generator.includes("modeAtLeastHere('maximal')"),
  'Baukasten-Gate Maximal');
const manual = read('manual.js');
assert.ok(manual.includes("id: 'modi'"), 'Handbuch Modi');
assert.ok(manual.includes('1060 Varianten'), 'Handbuch Katalog');
assert.ok(manual.includes('Extrem große Teile-Bibliothek'), 'Handbuch Bibliothek');

/* Katalog + Haken wie Desktop */
assert.strictEqual(gen.GEN_TEMPLATES.length, 70);
assert.strictEqual(gen.GEN_CATALOG.length, 1060);
assert.strictEqual(
  Object.keys(gen.genCatalogCounts()).length, 49);
for (const vv of gen.GEN_CATALOG) {
  const r = gen.generatePart(vv.template, vv.params || {}, 's1');
  assert.ok(r.ok, vv.id);
  assert.ok(r.size[0] <= 250 && r.size[1] <= 250, vv.id);
}
const hook = gen.generatePart('haken', {}, 's1');
assert.deepStrictEqual(hook.size.map(v => Math.round(v)),
  [28, 72, 50]);
console.log('test_modes ok');
