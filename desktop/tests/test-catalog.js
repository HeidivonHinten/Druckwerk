'use strict';
/* Filament-Katalog + nur Anycubic: kein Drucker-Katalog mehr. */
const assert = require('assert');
const c = require('../src/renderer/shared/catalog');
const counts = c.catalogCounts();
assert.strictEqual(counts.printers, 3, 'drei Anycubic-Drucker');
assert.strictEqual(counts.printerBrands, 1);
assert.strictEqual(counts.nozzleVariantsPerPrinter, 5);
assert.ok(counts.filamentTypes >= 40);
assert.ok(counts.filamentProfiles >= 180, 'Filamentprofile ' + counts.filamentProfiles);
assert.ok(counts.filamentBrands >= 25);
assert.strictEqual(c.CATALOG_PRINTERS, undefined, 'kein Drucker-Katalog');
assert.strictEqual(c.validateCustomPrinter, undefined, 'kein eigener Drucker');
const ids = c.FILAMENT_CATALOG.map(f => f.id);
assert.strictEqual(new Set(ids).size, ids.length, 'Filament-IDs eindeutig');
for (const t of ['PLA','PETG','ABS','ASA','TPU 95A','PA-CF','PC','HIPS',
  'PVA','BVOH','PEEK','PEKK','PP','POM']) {
  assert.ok(c.CATALOG_TYPE_BY_ID[t], 'Typ ' + t);
}
for (const b of ['Anycubic','eSUN','Polymaker','Sunlu','Overture',
  'Hatchbox','MatterHackers']) {
  assert.ok(c.FILAMENT_CATALOG.some(f => f.brand === b), 'Marke ' + b);
}
for (const b of ['Bambu Lab','Prusament','Elegoo','Creality',
  'Flashforge','Qidi','Snapmaker']) {
  assert.ok(!c.FILAMENT_CATALOG.some(f => f.brand === b),
    'keine fremde Druckermarke ' + b);
}
const mine = [
  { key:'s1', brand:'Anycubic', label:'Kobra S1 Combo', bedW:250, bedD:250 },
  { key:'k3v2', brand:'Anycubic', label:'Kobra 3 V2', bedW:255, bedD:255 },
  { key:'i3', brand:'Anycubic', label:'i3 Mega S', bedW:210, bedD:210 }];
assert.strictEqual(c.catalogSearchPrinters(mine, 'kobra').length, 2);
assert.ok(c.catalogSearchPrinters(mine, '', { brand: 'Anycubic', minBed: 250 })
  .every(p => p.brand === 'Anycubic' && Math.min(p.bedW, p.bedD) >= 250));
assert.ok(c.catalogSearchFilaments('petg').length >= 15);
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
console.log('Katalog OK (nur Anycubic + Filamente):', JSON.stringify(counts));
