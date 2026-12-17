'use strict';
/* Regressionen Claude-Uebergabe (2.10.16): G-Code-Metadaten,
   Luefter!=Kammer, Fehlermeldung, Kamera-src, PIN 6-10,
   XSS ueber Sicherungs-IDs, Generator-Grenzwerte. */
const fs = require('fs');
const path = require('path');
const lib = require('../assets/www/library.js');
const ha = require('../assets/www/ha.js');
const server = require('../assets/www/server.js');
const gen = require('../assets/www/generator.js');
let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

/* XSS: boese IDs aus Sicherung werden ersetzt/verworfen */
const evil = JSON.stringify({ app: 'druckarchiv', kind: 'sicherung',
  version: 1, data: {
    myFolders: [{ id: '"><svg onload=alert(1)>', name: 'x' },
      { id: 'ordner-1', name: 'ok' }],
    myFiles: [{ id: 'a" onclick="alert(1)', name: 'm.stl',
      folderId: '"><script>alert(1)</script>' }],
    filamentSpools: [{ id: 's"><img src=x onerror=alert(1)>' }],
    printHistory: [{ id: 'h"><svg onload=alert(1)>' }],
    favFolders: ['myfolder:"><svg>', 'myfolder:ordner-1'],
    favFiles: ['my:a"><svg>', 'my:datei_1'],
    fileMeta: { 'my:"><svg>': { tags: ['x'] },
      'my:datei_1': { tags: ['ok'] } }
  } });
const parsed = lib.parseBackup(evil);
check('XSS: Sicherung parst', !parsed.error);
const d = parsed.backup.data;
check('XSS: Ordner-ID ersetzt, gute bleibt',
  /^[A-Za-z0-9_-]+$/.test(d.myFolders[0].id) &&
  d.myFolders[1].id === 'ordner-1');
check('XSS: Datei-/Ordner-ID sicher',
  /^[A-Za-z0-9_-]+$/.test(d.myFiles[0].id) &&
  /^[A-Za-z0-9_-]+$/.test(d.myFiles[0].folderId));
check('XSS: Spulen-/Verlauf-ID sicher',
  /^[A-Za-z0-9_-]+$/.test(d.filamentSpools[0].id) &&
  /^[A-Za-z0-9_-]+$/.test(d.printHistory[0].id));
check('XSS: Favoriten gefiltert',
  JSON.stringify(d.favFolders) === '["myfolder:ordner-1"]' &&
  JSON.stringify(d.favFiles) === '["my:datei_1"]');
check('XSS: fileMeta-Schluessel gefiltert',
  Object.keys(d.fileMeta).join() === 'my:datei_1');
check('XSS: kein Markup in IDs',
  [d.myFolders[0].id, d.myFiles[0].id, d.myFiles[0].folderId,
    d.filamentSpools[0].id, d.printHistory[0].id]
    .every(id => !/[<>"']/.test(id)));
/* esc() an Render-Stellen (Defense in Depth) */
const libSrc = read('assets/www/library.js');
check('XSS: esc(spool.id/entry.id/routeHash)',
  libSrc.includes('esc(spool.id)') &&
  libSrc.includes('esc(entry.id)') &&
  libSrc.includes('esc(routeHash)') &&
  !libSrc.includes('data-spool-edit="\' + spool.id') &&
  !libSrc.includes('data-history-delete="\' + entry.id'));

/* Luefterstufe ist nie Kammertemperatur */
const fanStates = [
  { entity_id: 'sensor.charlies_s1_status', state: 'available',
    attributes: { friendly_name: 'Mein S1 Status' } },
  { entity_id: 'number.charlies_s1_boxlufterstufe', state: '3',
    attributes: { friendly_name: 'Mein S1 Boxlüfterstufe' } }
];
const fanStatus = ha.haParseStatus(fanStates,
  { chamber: 'number.charlies_s1_boxlufterstufe' }, 's1');
check('Kammer: boxlufterstufe nicht als Temperatur',
  !fanStatus || fanStatus.chamber === null ||
  fanStatus.chamber === undefined);
const haSrc = read('assets/www/ha.js');
check('Kammer: Fan-Guard im Code',
  haSrc.includes('boxlufterstufe') &&
  /fan\|lüfter\|luefter\|lufter/.test(haSrc));

/* Verstaendliche Meldung G-Code-Fehler */
const err1 = ha.haErrorText({ ok: false, status: 500,
  error: 'Failed to fetch project gcode data.' });
check('Fehlertext fetch project gcode',
  /Filamentdaten/.test(err1.full) && /neu slicen/.test(err1.full));
const err2 = ha.haErrorText({ ok: false, status: 500,
  error: 'x', errorBody: 'AMS paint info missing' });
check('Fehlertext AMS paint info', /paint_info/.test(err2.full));

/* Kamera-Vollbild src per Code, nicht im HTML */
check('Kamera: src per Code gesetzt',
  haSrc.includes('fullImg.src = cam.dataUrl') &&
  !haSrc.includes('src="\' +\n    cam.dataUrl'));

/* PIN 6-10 in JS und Java */
check('PIN JS: 4/5 Ziffern abgelehnt',
  !!server.serverPinFormatError('1234') &&
  !!server.serverPinFormatError('12345'));
check('PIN JS: 6 Ziffern ok, 11 abgelehnt',
  server.serverPinFormatError('483920') === null &&
  !!server.serverPinFormatError('48392017465'));
const serverLogic = read('src/de/oskar/druckarchiv/ServerLogic.java');
check('PIN Java: 6-10 erzwungen',
  serverLogic.includes('pin.length() < 6') &&
  serverLogic.includes('Die PIN braucht 6 bis 10 Ziffern.'));
check('PIN Java: Rate-Limit vorhanden',
  serverLogic.includes('MAX_FAILS_BEFORE_LOCK = 5') &&
  read('src/de/oskar/druckarchiv/LocalHttpServer.java')
    .includes('rateLimiter.waitMs'));
check('HA-Token: Keystore AES-GCM',
  read('src/de/oskar/druckarchiv/HaStore.java')
    .includes('AndroidKeyStore') &&
  read('src/de/oskar/druckarchiv/HaStore.java')
    .includes('AES/GCM/NoPadding'));
const manifest = read('AndroidManifest.xml');
check('Manifest: nur noetige Berechtigungen',
  (manifest.match(/uses-permission/g) || []).length === 7 &&
  !/CAMERA|RECORD_AUDIO|READ_EXTERNAL|ACCESS_FINE_LOCATION/
    .test(manifest));

/* G-Code-Metadaten verdrahtet */
check('G-Code: GcodeMeta im Slicer aufgerufen',
  read('src/de/oskar/druckarchiv/Slicer.java')
    .includes('GcodeMeta.apply(gcode, material, printerModel'));
check('G-Code: paint_info-Format im Code',
  read('src/de/oskar/druckarchiv/GcodeMeta.java')
    .includes('paint_index'));
check('G-Code: Listen-Parser library',
  lib.parseGcodeMeta('; filament used [g] = [12.34]\n' +
    '; filament used [mm] = [4100.5]').filamentG === 12.34);

/* Generator-Grenzwerte */
const hinge = gen.generatePart('scharnier', { stift: 10 }, 's1');
check('Generator scharnier Stift=10 blockiert',
  !hinge.ok && /Stiftloch/.test(hinge.errors.join(' ')));
const hingeOk = gen.generatePart('scharnier', { stift: 7 }, 's1');
check('Generator scharnier ok manifold',
  hingeOk.ok && hingeOk.manifold.ok);
const clip = gen.generatePart('filament-clip',
  { fussDicke: 6 }, 's1');
check('Generator filament-clip Fussdicke blockiert', !clip.ok);
const coaster = gen.generatePart('untersetzer',
  { randHoehe: 3, dicke: 3 }, 's1');
check('Generator untersetzer Rand=Boden manifold',
  coaster.ok && coaster.manifold.ok &&
  !coaster.warnings.some(w => w.code === 'nicht-manifold'));
check('Generator: Manifold-Warnung verdrahtet',
  read('assets/www/generator.js').includes('nicht-manifold'));

if (failures) { console.log(failures + ' Fehler'); process.exit(1); }
console.log('Alle Claude-2.10.16-Tests ok');
