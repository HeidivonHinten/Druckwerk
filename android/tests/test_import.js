'use strict';
/* Etappe A: Ordner/Tags/Suche, Filament, Verlauf, Sicherung
   (inkl. Token-Filter), G-Code-Metadaten, Vorschaubild-Projektion. */
const lib = require('../assets/www/library.js');

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}

/* Formate + Tags */
check('Format erkennen', lib.detectFormat('a.STL') === 'STL' &&
  lib.detectFormat('a.3mf') === '3MF' &&
  lib.detectFormat('a.gcode') === 'GCODE' &&
  lib.detectFormat('a.gco') === 'GCODE' &&
  lib.detectFormat('a.png') === null);
check('Tags parsen + deduplizieren',
  JSON.stringify(lib.parseTagsInput(' PETG, werkstatt; petg ,, Ersatzteil ')) ===
  JSON.stringify(['PETG', 'werkstatt', 'Ersatzteil']));
check('Tags leer', lib.parseTagsInput('').length === 0);

/* Ordner anlegen/umbenennen/löschen */
let folders = [];
let r = lib.addFolderTo(folders, ' Ersatzteile ', 'ord1', 1000);
check('Ordner anlegen', !r.error && r.folder.name === 'Ersatzteile');
folders = r.folders;
check('Ordner doppelt abgelehnt',
  !!lib.addFolderTo(folders, 'ersatzteile', 'ord2', 1000).error);
check('Ordner „Importiert“ reserviert',
  !!lib.addFolderTo(folders, 'Importiert', 'ord2', 1000).error);
check('Ordner leer abgelehnt', !!lib.addFolderTo(folders, '  ', 'x', 1).error);
r = lib.renameFolderIn(folders, 'ord1', 'Werkstatt');
check('Ordner umbenennen', !r.error && r.folders[0].name === 'Werkstatt');
folders = r.folders;

let files = [
  { id: 'f1', name: 'halter.stl', format: 'STL', size: 10, folderId: 'ord1',
    internalName: 'f1_halter.stl' },
  { id: 'f2', name: 'box.3mf', format: '3MF', size: 20, folderId: null,
    internalName: 'f2_box.3mf' },
  { id: 'f3', name: 'druck.gcode', format: 'GCODE', size: 30, folderId: 'ord1',
    internalName: 'f3_druck.gcode' }
];
const deleted = lib.deleteFolderFrom(folders, files, 'ord1');
check('Ordner löschen: Dateien fallen in „Importiert“ zurück',
  deleted.folders.length === 0 && deleted.movedCount === 2 &&
  deleted.files.every(f => f.folderId === null) &&
  deleted.files.length === 3);
check('Datei verschieben',
  lib.moveFileIn(files, 'f2', 'ord1').files[1].folderId === 'ord1' &&
  lib.moveFileIn(files, 'f1', null).files[0].folderId === null &&
  !!lib.moveFileIn(files, 'nope', null).error);
check('Ordnername Fallback', lib.folderNameOf([], null) === 'Importiert' &&
  lib.folderNameOf(folders, 'ord1') === 'Werkstatt');

/* Suche über Name/Tags/Ordner/Notiz + Formatfilter */
const meta = {
  'my:f1': { tags: ['Ersatzteil', 'PETG'], note: 'Nur mit Stützen' },
  'my:f3': { tags: ['fertig'], note: '' }
};
check('Suche nach Tag',
  lib.filterMyFiles(files, folders, meta, 'ersatzteil', 'Alle')
    .map(f => f.id).join() === 'f1');
check('Suche nach Ordnername',
  lib.filterMyFiles(files, folders, meta, 'werkstatt', 'Alle').length === 2);
check('Suche nach Notiz (mehrere Wörter)',
  lib.filterMyFiles(files, folders, meta, 'nur stützen', 'Alle')
    .map(f => f.id).join() === 'f1');
check('Suche nach Name + Formatfilter',
  lib.filterMyFiles(files, folders, meta, 'druck', 'GCODE').length === 1 &&
  lib.filterMyFiles(files, folders, meta, 'druck', 'STL').length === 0 &&
  lib.filterMyFiles(files, folders, meta, '', 'Alle').length === 3);
check('Suche ohne Treffer',
  lib.filterMyFiles(files, folders, meta, 'gibtsnicht', 'Alle').length === 0);

/* Filament */
let spool = lib.validateSpool({ material: 'PETG', colorName: 'Schwarz',
  colorHex: '#111111', manufacturer: 'Anycubic', totalG: '1000',
  remainingG: '750,5', aceSlot: '2' });
check('Spule gültig', !spool.error && spool.spool.remainingG === 750.5 &&
  spool.spool.aceSlot === '2');
check('Spule Rest > Gesamt abgelehnt',
  !!lib.validateSpool({ material: 'PLA', totalG: 500, remainingG: 600 }).error);
check('Spule ohne Material abgelehnt',
  !!lib.validateSpool({ material: '', totalG: 500, remainingG: 1 }).error);
check('Spule kaputte Farbe/ACE normalisiert', (() => {
  const v = lib.validateSpool({ material: 'ABS', colorHex: 'rot',
    totalG: 1000, remainingG: 10, aceSlot: '9' });
  return v.spool.colorHex === '#888888' && v.spool.aceSlot === '';
})());
let spools = [Object.assign({ id: 'sp1' }, spool.spool)];
let deducted = lib.deductFromSpools(spools, 'sp1', '55,9');
check('Filament abziehen', !deducted.error &&
  deducted.deducted === 55.9 && deducted.remainingG === 694.6 &&
  deducted.spools[0].remainingG === 694.6 && spools[0].remainingG === 750.5);
check('Abziehen über Rest wird gedeckelt', (() => {
  const d = lib.deductFromSpools(spools, 'sp1', 99999);
  return d.deducted === 750.5 && d.remainingG === 0;
})());
check('Abziehen ungültig abgelehnt',
  !!lib.deductFromSpools(spools, 'sp1', 0).error &&
  !!lib.deductFromSpools(spools, 'nope', 10).error);
check('Spulen-Suche',
  lib.searchSpools(spools, 'schwarz').length === 1 &&
  lib.searchSpools(spools, 'ace slot 2').length === 1 &&
  lib.searchSpools(spools, 'pla').length === 0);

/* Verlauf */
const entry = lib.normalizeHistoryEntry({ type: 'cloud',
  fileName: 'box.gcode', printer: 'Kobra S1 Combo', material: 'PETG',
  estTimeSec: 4560, filamentG: 55.9, result: 'unbekannt',
  source: 'cloud' }, 123, 'h1');
check('Verlauf-Eintrag normalisiert', entry.id === 'h1' && entry.ts === 123 &&
  entry.result === 'unbekannt' && entry.filamentG === 55.9);
check('Verlauf: unbekanntes Ergebnis wird ehrlich „unbekannt“',
  lib.normalizeHistoryEntry({ result: 'fertig!!!' }, 1, 'h2').result ===
    'unbekannt' &&
  lib.normalizeHistoryEntry({ result: 'fertig' }, 1, 'h3').result === 'fertig');
check('Verlauf: Deckel 500, neueste zuerst', (() => {
  let list = [];
  for (let i = 0; i < 510; i++) {
    list = lib.addHistoryEntryTo(list, { id: 'h' + i }, 500);
  }
  return list.length === 500 && list[0].id === 'h509';
})());

/* G-Code-Metadaten */
const gcode = [
  '; generated by OrcaSlicer',
  '; printer_model = Anycubic Kobra S1',
  '; filament_type = PETG',
  '; nozzle_temperature = 250',
  '; hot_plate_temp = 70',
  '; total layer number: 114',
  '; estimated printing time (normal mode) = 1h 16m 5s',
  'G1 X10 Y10',
  '; filament used [mm] = 18765.43',
  '; filament used [g] = 55.90'
].join('\n');
const gm = lib.parseGcodeMeta(gcode);
check('G-Code-Metadaten', gm.filamentG === 55.9 &&
  Math.abs(gm.filamentMm - 18765.43) < 0.01 &&
  gm.estTimeSec === 4565 && gm.layers === 114 &&
  gm.nozzleTemp === 250 && gm.bedTemp === 70 &&
  gm.material === 'PETG' && gm.printerModel === 'Anycubic Kobra S1');
check('G-Code-Metadaten leer ehrlich null',
  lib.parseGcodeMeta('G1 X1').filamentG === null);

/* Sicherung: Export ohne Modelldateien + Token-Filter */
const backup = lib.buildBackup({
  favFolders: ['wand-rack'], favFiles: ['my:f1'],
  myFolders: folders, myFiles: files, fileMeta: meta,
  filamentSpools: spools, printHistory: [entry],
  sliceProfilesV15: { printer: 's1', material: 'PETG', combos: {},
    imports: { s1: { name: 'Mein Profil', values: { layer_height: '0.28',
      anycubic_token: 'GEHEIM1', api_key: 'GEHEIM2' } } },
    token: 'GEHEIM3', password: 'GEHEIM4' },
  theme: 'dunkel',
  printerSettings: { s1: { ip: '192.168.1.2' } },
  accessToken: 'GEHEIM5'
}, '2026-12-15T12:00:00.000Z');
const backupText = JSON.stringify(backup);
check('Sicherung: keine Geheimnisse im Export',
  !/GEHEIM/.test(backupText) && !/token|passw|api_key/i.test(backupText));
check('Sicherung: keine Modelldatei-Inhalte, nur Metadaten',
  backup.data.myFiles.length === 3 &&
  backup.data.myFiles[0].internalName === 'f1_halter.stl' &&
  !('content' in backup.data.myFiles[0]) &&
  !('thumb' in backup.data.myFiles[0]));
check('Sicherung: Whitelist (keine Drucker-IPs)',
  !('printerSettings' in backup.data) && backup.data.theme === 'dunkel');
check('sanitizeSecrets tief verschachtelt', (() => {
  const clean = lib.sanitizeSecrets({ a: [{ sessionId: 'x', ok: 1 }],
    Authorization: 'y', nested: { cookie: 'z', keep: 'ja' } });
  return JSON.stringify(clean) ===
    JSON.stringify({ a: [{ ok: 1 }], nested: { keep: 'ja' } });
})());

const parsed = lib.parseBackup(backupText);
check('Sicherung Import parsen', !parsed.error &&
  parsed.backup.data.favFiles[0] === 'my:f1' &&
  parsed.backup.data.sliceProfilesV15.imports.s1.values.layer_height === '0.28');
check('Sicherung Import: kaputte Datei abgelehnt',
  !!lib.parseBackup('kein json').error &&
  !!lib.parseBackup('{"app":"andere"}').error &&
  !!lib.parseBackup(JSON.stringify({ app: 'druckarchiv',
    kind: 'sicherung', version: 99, data: {} })).error);
check('Sicherung Import: eingeschleuste Geheimnisse gefiltert', (() => {
  const evil = JSON.stringify({ app: 'druckarchiv', kind: 'sicherung',
    version: 1, data: { theme: 'hell', token: 'GEHEIM',
      sliceProfilesV15: { combos: {}, myPassword: 'GEHEIM' } } });
  const p = lib.parseBackup(evil);
  return !p.error && !/GEHEIM/.test(JSON.stringify(p.backup.data));
})());
const summary = lib.backupSummary(backup.data);
check('Sicherungs-Zusammenfassung', summary.myFiles === 3 &&
  summary.filamentSpools === 1 && summary.printHistory === 1 &&
  summary.slicerImports === 1 && summary.theme === 'dunkel');
check('Fehlende importierte Dateien ehrlich melden',
  JSON.stringify(lib.missingImportedFiles(backup.data,
    ['f1_halter.stl'])) === JSON.stringify(['box.3mf', 'druck.gcode']) &&
  lib.missingImportedFiles(backup.data,
    files.map(f => f.internalName)).length === 0);

/* Vorschaubild-Projektion */
const geo = {
  positions: new Float32Array([
    0, 0, 0, 10, 0, 0, 10, 10, 0,
    0, 0, 10, 10, 10, 10, 0, 10, 10]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1,
    0, 0, 1, 0, 0, 1, 0, 0, 1]),
  triangles: 2, size: [10, 10, 10], center: [5, 5, 5]
};
const polys = lib.projectTriangles(geo, 320, 240, 12000);
check('Projektion: Polygone im Bild, Schattierung gültig',
  polys.length === 2 && polys.every(p =>
    p.pts.length === 3 && p.shade > 0 && p.shade <= 1 &&
    p.pts.every(pt => pt[0] > -50 && pt[0] < 370 &&
      pt[1] > -50 && pt[1] < 290)));

console.log('Import-Test: ' +
  (failures ? failures + ' Fehler' : 'alle Prüfungen ok'));
if (failures) process.exit(1);
