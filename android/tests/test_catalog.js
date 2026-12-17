'use strict';
/* Anycubic-only: kein Drucker-Katalog, Filamente nur generisch
   + Anycubic. des Nutzers Drucker stehen im Slicer, nicht hier. */
const assert = require('assert');
const c = require('../assets/www/catalog');
const counts = c.catalogCounts();
assert.strictEqual(counts.extraPrinters, 0, 'keine Katalogdrucker');
assert.strictEqual(counts.printerBrands, 0, 'keine Druckermarken');
assert.strictEqual(c.CATALOG_PRINTERS.length, 0);
assert.deepStrictEqual(c.CATALOG_PRINTER_BY_KEY, {});
assert.strictEqual(counts.nozzleVariantsPerPrinter, 5);
assert.strictEqual(counts.filamentTypes, 44, '44 generische Typen');
assert.strictEqual(counts.filamentProfiles, 51, '51 Profile');
assert.strictEqual(counts.filamentBrands, 2, 'Generisch + Anycubic');
const ids = c.FILAMENT_CATALOG.map(f => f.id);
assert.strictEqual(new Set(ids).size, ids.length, 'Filament-IDs eindeutig');
for (const t of ['PLA','PETG','ABS','ASA','TPU 95A','PA-CF','PC','HIPS',
  'PVA','BVOH','PEEK','PEKK','PP','POM']) {
  assert.ok(c.CATALOG_TYPE_BY_ID[t], 'Typ ' + t);
}
assert.deepStrictEqual(
  [...new Set(c.FILAMENT_CATALOG.map(f => f.brand))].sort(),
  ['Anycubic', 'Generisch'], 'nur Generisch + Anycubic');
assert.strictEqual(c.catalogSearchPrinters(c.CATALOG_PRINTERS, 'kobra')
  .length, 0, 'keine Katalogdrucker-Suche');
assert.ok(c.catalogSearchFilaments('petg').length >= 3);
assert.ok(c.catalogSearchFilaments('', { type: 'PETG', maxTemp: 245 })
  .every(f => f.type === 'PETG' && f.nozzle <= 245));
const vals = c.filamentCatalogValues('gen-petg', '0.8');
assert.strictEqual(vals.nozzle_temperature, '240');
assert.strictEqual(vals.filament_retraction_length, '0.8');
assert.ok(c.filamentWarnings('gen-abs', { enclosed: false }).length);
assert.ok(c.filamentWarnings('gen-pa-cf', { enclosed: true })
  .some(w => w.includes('gehärtete')));
assert.ok(c.validateCustomFilament({ label: 'X', type: 'PETG',
  nozzle: 999, bed: 80 }));
const custom = c.customFilamentObject(
  { label: 'Meine Spule', type: 'PETG', nozzle: 245, bed: 75 });
assert.strictEqual(custom.quality, 'eigen');
console.log('Katalog Anycubic-only OK:', JSON.stringify(counts));
