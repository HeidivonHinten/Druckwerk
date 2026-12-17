'use strict';
/* Lokaler Server: Standardwerte (aus, kein Autostart – schwache
   Handys), Einstellungen-Speicherung/Säuberung, UI-Texte/Grenzen,
   PIN-Regeln, Status, Upload-Übernahme in „Importiert“. */
const srv = require('../assets/www/server.js');

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}

/* Standardwerte: alles aus/vorsichtig */
const d = srv.defaultServerSettings();
check('Standard: Server aus', d.enabled === false);
check('Standard: kein Autostart', d.bootStart === false);
check('Standard: PIN-Schutz an', d.pinProtection === true);
check('PIN Pflicht: alte Aus-Einstellung wird ignoriert',
  srv.normalizeServerSettings({ pinProtection: false })
    .pinProtection === true);
check('PIN Pflicht: UI-Schalter deaktiviert + immer an',
  (() => { const html = srv.renderServerSettings({
      settings: Object.assign({}, d, { pinProtection: false }),
      hasPin: false, running: false, state: 'aus' });
    return html.includes('PIN ist immer Pflicht') &&
      html.includes('nicht abschaltbar') &&
      html.includes('id="srv-pin-protection" checked disabled') &&
      html.includes('ohne PIN startet der Server nicht'); })());
check('Standard: nur lesend', d.allowUpload === false);
check('Standard: nur WLAN', d.wifiOnly === true);
check('Standard: Hotspot/mobile Daten aus',
  d.allowHotspot === false && d.networkMode === 'wifi');
check('Hotspot-Schalter an -> beides',
  srv.normalizeServerSettings({ allowHotspot: true })
    .networkMode === 'both');
check('Modus nur Hotspot abgeleitet',
  (() => { const x = srv.normalizeServerSettings(
    { networkMode: 'hotspot' });
    return x.allowHotspot === true && x.wifiOnly === false; })());
check('Modus aus -> nur WLAN',
  srv.normalizeServerSettings({ allowHotspot: false })
    .networkMode === 'wifi');
check('Migration wifiOnly=false -> beides',
  srv.normalizeServerSettings({ wifiOnly: false })
    .networkMode === 'both');
check('Ungültiger Modus -> nur WLAN',
  srv.normalizeServerSettings({ networkMode: 'internet' })
    .networkMode === 'wifi');
const hotspotHtml = srv.renderServerSettings({
  settings: Object.assign({}, d, { enabled: true,
    networkMode: 'both', allowHotspot: true, wifiOnly: false }),
  hasPin: true, running: true, state: 'laeuft',
  url: 'http://192.168.43.1:8765', networkKind: 'hotspot'
});
check('UI: Hotspot-Schalter + Modus-Auswahl',
  hotspotHtml.indexOf('Auch über Hotspot/mobile Daten erlauben') >= 0 &&
  hotspotHtml.indexOf('id="srv-network-mode"') >= 0 &&
  hotspotHtml.indexOf('Nur WLAN (Heimnetz)') >= 0 &&
  hotspotHtml.indexOf('Nur Hotspot') >= 0 &&
  hotspotHtml.indexOf('WLAN und Hotspot') >= 0);
check('UI: Hotspot-Warnung Datenvolumen + PIN + danach aus',
  hotspotHtml.indexOf('mobiles Datenvolumen') >= 0 &&
  hotspotHtml.indexOf('PIN bleibt immer Pflicht') >= 0 &&
  hotspotHtml.indexOf('Server und Hotspot') >= 0 &&
  hotspotHtml.indexOf('nicht offen ins Internet') >= 0);
check('UI: Hotspot-Adresse + QR + Netz-Anzeige',
  hotspotHtml.indexOf('192.168.43.1:8765') >= 0 &&
  hotspotHtml.indexOf('srv-qr') >= 0 &&
  hotspotHtml.indexOf('>Hotspot<') >= 0);
check('Standard: kein WakeLock', d.wakeLock === false);
check('Standard: kein Auto-Aus', d.autoOffHours === 0 &&
  d.lowBatteryStop === false);
check('Port 8765', d.port === 8765);

/* Säuberung: nur bekannte Werte */
const n = srv.normalizeServerSettings({
  enabled: true, autoOffHours: 7, lowBatteryPercent: 99,
  allowUpload: 'ja', fremd: true
});
check('Auto-Aus nur 0/1/4/12', n.autoOffHours === 0);
check('Akku-Schwelle gedeckelt', n.lowBatteryPercent === 50);
check('Nur echte Booleans', n.allowUpload === false &&
  n.enabled === true);
check('Unbekannte Felder weg', !('fremd' in n));
check('Auto-Aus 4 Std. ok',
  srv.normalizeServerSettings({ autoOffHours: 4 }).autoOffHours === 4);

/* PIN-Regeln */
check('PIN ok', srv.serverPinFormatError('483920') === null);
check('PIN trivial abgelehnt',
  !!srv.serverPinFormatError('0000') &&
  !!srv.serverPinFormatError('1234'));
check('PIN-Änderung braucht alte PIN',
  !!srv.validatePinChange('', '483920', '483920', true));
check('PIN-Wiederholung muss stimmen',
  !!srv.validatePinChange('111222', '483920', '483921', true));
check('PIN setzen ohne alte ok',
  srv.validatePinChange('', '483920', '483920', false) === null);

/* Status klar: aus/an/Adresse/seit wann */
const off = srv.serverStatusText({ settings: d, state: 'aus' });
check('Status aus', off.label === 'Aus' &&
  off.detail.indexOf('keine Last') >= 0);
const on = srv.serverStatusText({
  settings: Object.assign({}, d, { enabled: true }),
  running: true, state: 'laeuft', url: 'http://192.168.1.42:8765',
  startedAt: 1000000
}, 1000000 + 30 * 60000);
check('Status an mit Adresse + Laufzeit', on.label === 'An' &&
  on.detail === 'http://192.168.1.42:8765' &&
  on.since.indexOf('30 Min.') >= 0);
const waiting = srv.serverStatusText({
  settings: Object.assign({}, d, { enabled: true }),
  running: true, state: 'wartet', message: 'Wartet auf WLAN'
});
check('Status wartet ehrlich', waiting.label.indexOf('wartet') >= 0);

/* UI: Standard aus, Stopp-Knopf wenn an, keine PIN-Anzeige */
const htmlOff = srv.renderServerSettings({
  settings: d, hasPin: false, state: 'aus'
});
check('UI: Einschalten-Knopf + Standard-aus-Text',
  htmlOff.indexOf('Server einschalten') >= 0 &&
  htmlOff.indexOf('Standardmäßig aus') >= 0);
check('UI: schwache Handys Hinweis',
  htmlOff.indexOf('schwache') >= 0);
check('UI: Grenzen ehrlich (Xiaomi, Port-Forwarding, Druckstart)',
  htmlOff.indexOf('Xiaomi') >= 0 &&
  htmlOff.indexOf('Port-Forwarding') >= 0 &&
  htmlOff.indexOf('Druckstart über die Web-Oberfläche gibt es ' +
    'bewusst nicht') >= 0);
check('UI: PIN-Felder sind Passwortfelder',
  htmlOff.indexOf('type="password" id="srv-pin-new"') >= 0);
const htmlOn = srv.renderServerSettings({
  settings: Object.assign({}, d, { enabled: true }),
  hasPin: true, running: true, state: 'laeuft',
  url: 'http://192.168.1.42:8765', startedAt: Date.now()
});
check('UI: Stopp-Knopf + Adresse wenn an',
  htmlOn.indexOf('Server stoppen') >= 0 &&
  htmlOn.indexOf('http://192.168.1.42:8765') >= 0);
check('UI: gesetzte PIN wird nie angezeigt',
  htmlOn.indexOf('wird nie angezeigt') >= 0 &&
  htmlOn.indexOf('483920') < 0);
check('UI: Autostart-Standard aus beschriftet',
  htmlOff.indexOf('Beim Handy-Start automatisch starten ' +
    '(Standard: aus)') >= 0);
check('UI: Upload-Standard aus beschriftet',
  htmlOff.indexOf('aus = nur lesend, Standard') >= 0);

/* Upload-Übernahme in „Importiert“, keine Dubletten */
const drained = srv.drainPendingServerImports({
  pending: [
    { id: 'f1', name: 'halter.stl', format: 'STL', size: 10,
      internalName: 'f1_halter.stl', importedAt: 5 },
    { id: 'f2', name: 'box.3mf', format: '3MF', size: 20,
      internalName: 'f2_box.3mf', importedAt: 6 }
  ],
  files: [{ id: 'f1', name: 'halter.stl', internalName: 'f1_halter.stl' }]
});
check('Web-Upload übernommen, Dublette übersprungen',
  drained.added.length === 1 && drained.files.length === 2 &&
  drained.added[0].folderId === null);

/* Metadaten-Spiegel: Allowlist, Ordnername/Importiert */
const meta = srv.buildLibraryMeta(
  [{ id: 'f1', name: 'a.stl', folderId: 'ord1',
     internalName: 'f1_a.stl', token: 'geheim' },
   { id: 'f2', name: 'b.stl', folderId: null,
     internalName: 'f2_b.stl' }],
  [{ id: 'ord1', name: 'Werkstatt' }],
  { 'my:f1': { tags: ['PETG'], note: 'Nur mit Stützen' } });
check('Meta-Spiegel Ordner/Tags, kein Token',
  meta.files[0].folder === 'Werkstatt' &&
  meta.files[1].folder === 'Importiert' &&
  meta.files[0].tags[0] === 'PETG' &&
  JSON.stringify(meta).indexOf('geheim') < 0);

/* QR-Code: fester Vektor (Byte-Modus, M, Maske 0) für die
   Beispiel-Adresse, Struktur + keine PIN im QR */
const QR_VECTOR = [
  '1111111000011001101111111',
  '1000001011010111001000001',
  '1011101000010011001011101',
  '1011101000110000001011101',
  '1011101011110001101011101',
  '1000001001111001101000001',
  '1111111010101010101111111',
  '0000000000100101000000000',
  '1010101001010110000010010',
  '1110110000111010001100001',
  '1111011100001110101110111',
  '0000100110110100111110010',
  '0000001111011111101101011',
  '0110010011011010011101001',
  '1011001101011010110110111',
  '0111110010101101011101010',
  '1001101001011111111111000',
  '0000000011110110100011111',
  '1111111000100101101010011',
  '1000001001001111100011000',
  '1011101010111110111110000',
  '1011101000100111110010100',
  '1011101011100101110011001',
  '1000001001111100110011010',
  '1111111011100110111100011'
];
const qr = srv.qrEncodeMatrix('http://192.168.1.42:8765/', 0);
check('QR Vektor Version 2 / 25×25',
  qr.version === 2 && qr.size === 25 && qr.mask === 0);
check('QR Vektor Matrix exakt',
  qr.modules.map(row => row.map(c => c ? '1' : '0').join(''))
    .join('\n') === QR_VECTOR.join('\n'));
check('QR Finder-Muster + Ruhezone im SVG',
  srv.qrSvg('http://192.168.1.42:8765/').indexOf('viewBox="0 0 33 33"') >= 0);
check('QR zu lang/leer -> null',
  srv.qrEncodeMatrix('x'.repeat(300)) === null &&
  srv.qrEncodeMatrix('') === null);
check('QR-Adresse ohne PIN/Query/Pfad',
  srv.serverQrUrl({ url: 'http://192.168.1.42:8765' }) ===
    'http://192.168.1.42:8765/' &&
  srv.serverQrUrl({ url: 'http://192.168.1.42:8765/?pin=483920' }) === '' &&
  srv.serverQrUrl({ url: 'http://user:483920@192.168.1.42:8765/' }) === '' &&
  srv.serverQrUrl({ url: 'https://example.com:8765/' }) === '' &&
  srv.serverQrUrl({}) === '');
const htmlQr = srv.renderServerSettings({
  settings: Object.assign({}, d, { enabled: true }),
  hasPin: true, running: true, state: 'laeuft',
  url: 'http://192.168.1.42:8765', startedAt: Date.now()
});
check('UI: QR + Weg ohne USB/SD + keine PIN im QR-Text',
  htmlQr.indexOf('srv-qr') >= 0 &&
  htmlQr.indexOf('Ohne USB/SD: so geht es') >= 0 &&
  htmlQr.indexOf('Hauptweg ohne USB/SD') >= 0 &&
  htmlQr.indexOf('keine PIN') >= 0 &&
  htmlQr.indexOf('Letzte G-Codes') >= 0);
check('UI: QR-Hinweis auch wenn aus',
  htmlOff.indexOf('QR-Code mit der Adresse') >= 0);

/* Spiegel: Favoriten + G-Code-Meta, keine Tokens/Pfade */
const meta2 = srv.buildLibraryMeta(
  [{ id: 'f1', name: 'a.stl', folderId: 'ord1',
     internalName: 'f1_a.stl' }],
  [{ id: 'ord1', name: 'Werkstatt' }],
  { 'my:f1': { tags: ['PETG'], note: 'Notiz' } },
  { favFiles: ['my:f1', 'models/wand-rack/wand_rack_einteilig.stl'],
    favFolders: ['myfolder:ord1', 'wand-rack'],
    history: [
      { fileName: 'box_s1_PETG.gcode', printer: 'Kobra S1',
        material: 'PETG', estTimeSec: 3600, filamentG: 12.5,
        ts: 200, gcodePath: '/data/geheim/box.gcode',
        token: 'geheim123' },
      { fileName: 'box_s1_PETG.gcode', printer: 'Alt', ts: 100 },
      { fileName: 'modell.stl', printer: 'Kobra S1', ts: 300 }
    ] });
check('Spiegel Favoriten (Datei/gebündelt/Ordner)',
  meta2.files[0].favorite === true &&
  meta2.favorites.bundled[0].indexOf('models/wand-rack/') === 0 &&
  meta2.favorites.folders.indexOf('Werkstatt') >= 0 &&
  meta2.favorites.folders.indexOf('wand-rack') >= 0);
check('Spiegel G-Code-Meta neuester gewinnt, kein Pfad/Token',
  meta2.gcodes.length === 1 &&
  meta2.gcodes[0].printer === 'Kobra S1' &&
  meta2.gcodes[0].filamentG === 12.5 &&
  JSON.stringify(meta2).indexOf('geheim') < 0 &&
  JSON.stringify(meta2).indexOf('/data/') < 0);

/* PC-Web: letzte G-Codes, Suche/Filter, Ordner, Download-URL */
const webFiles = [
  { src: 'gcode', path: 'alt.gcode', name: 'alt.gcode',
    folder: 'Gesliceter G-Code', format: 'GCODE', size: 10,
    modified: 1000, printer: 'Kobra S1' },
  { src: 'gcode', path: 'neu.gcode', name: 'neu.gcode',
    folder: 'Gesliceter G-Code', format: 'GCODE', size: 20,
    modified: 3000, printer: 'Kobra 3 V2' },
  { src: 'gcode', path: 'mitte.gcode', name: 'mitte.gcode',
    folder: 'Gesliceter G-Code', format: 'GCODE', size: 30,
    modified: 3000 },
  { src: 'bundled', path: 'models/wand-rack/x.stl', name: 'x.stl',
    folder: 'Wand rack', format: 'STL', size: 40, modified: 0,
    favorite: true, tags: 'PETG, Wand', note: 'Halter' }
];
check('Letzte G-Codes neueste zuerst, Gleichstand Name',
  srv.srvWebSortRecentGcodes(webFiles)
    .map(f => f.name).join(',') === 'mitte.gcode,neu.gcode,alt.gcode');
check('Web-Suche Name/Tag/Notiz/Drucker',
  srv.srvWebFilterFiles(webFiles, { q: 'petg halter' }).length === 1 &&
  srv.srvWebFilterFiles(webFiles, { q: 'kobra s1' }).length === 1 &&
  srv.srvWebFilterFiles(webFiles, { favoritesOnly: true }).length === 1 &&
  srv.srvWebFilterFiles(webFiles, { modelsOnly: true }).length === 1 &&
  srv.srvWebFilterFiles(webFiles, { folder: 'Wand rack' }).length === 1);
check('Web-Ordner mit Anzahl',
  srv.srvWebFolders(webFiles).length === 2);
check('Download-URL kodiert',
  srv.srvWebDownloadUrl({ src: 'gcode', path: 'a b.gcode' }) ===
    '/datei?src=gcode&path=a%20b.gcode');

/* Designs/Sprachen */
check('Designs Original/Hell/Dunkel, sonst Original',
  srv.srvWebNormalizeTheme('dunkel') === 'dunkel' &&
  srv.srvWebNormalizeTheme('hell') === 'hell' &&
  srv.srvWebNormalizeTheme('kaputt') === 'original');
check('Sprachen wie App, System-Fallback Deutsch',
  srv.srvWebNormalizeLang('es', 'de') === 'es' &&
  srv.srvWebNormalizeLang('system', 'fr-FR') === 'fr' &&
  srv.srvWebNormalizeLang('xx', 'xx') === 'de');
check('Englisch vollständig für Kerntexte',
  srv.SRV_WEB_EN['Letzte G-Codes'] === 'Recent G-codes' &&
  srv.SRV_WEB_EN['Herunterladen'] === 'Download' &&
  !!srv.SRV_WEB_EN['Ohne USB/SD am Handy']);

/* Upload-Vorprüfung (Server prüft immer selbst) */
check('Upload-Check Endung/Größe',
  srv.srvWebUploadCheck('a.stl', 100) === null &&
  !!srv.srvWebUploadCheck('a.html', 100) &&
  !!srv.srvWebUploadCheck('a.gcode', 65 * 1024 * 1024));

/* Drucker-Gruppen (Status/Fortschritt/Temp/ACE) */
const groups = srv.srvWebPrinterGroups([
  { entity: 'sensor.kobra_status', name: 'Kobra Status', state: 'printing' },
  { entity: 'sensor.kobra_progress', name: 'Fortschritt', state: '42', unit: '%' },
  { entity: 'sensor.nozzle_temp', name: 'Nozzle Temperatur', state: '210', unit: '°C' },
  { entity: 'sensor.ace_slot_1', name: 'ACE Slot 1', state: 'PETG' }
]);
check('Drucker-Gruppen',
  groups.status.length === 1 && groups.progress.length === 1 &&
  groups.temps.length === 1 && groups.ace.length === 1);

/* STL-Vorschau-Logik: binär + ASCII + Projektion */
const stlBuffer = new ArrayBuffer(84 + 50);
const stlView = new DataView(stlBuffer);
stlView.setUint32(80, 1, true);
[[0, 0, 0], [10, 0, 0], [0, 10, 5]].forEach((p, vi) => {
  p.forEach((v, a) => stlView.setFloat32(84 + 12 + vi * 12 + a * 4, v, true));
});
const stlParsed = srv.srvWebParseStl(stlBuffer);
check('STL binär gelesen (Maße)',
  stlParsed.totalCount === 1 &&
  stlParsed.size.join(',') === '10,10,5');
const stlAscii = srv.srvWebParseStl(new TextEncoder().encode(
  'solid x\n facet normal 0 0 1\n  outer loop\n' +
  '   vertex 0 0 0\n   vertex 4 0 0\n   vertex 0 4 0\n' +
  '  endloop\n endfacet\nendsolid\n'));
check('STL ASCII gelesen', stlAscii.totalCount === 1 &&
  stlAscii.size[0] === 4);
const faces = srv.srvWebProjectTriangles(stlParsed, -0.9, 0.7, 640, 420);
check('STL-Projektion Fläche im Bild',
  faces.length === 1 && faces[0].points.every(p =>
    p[0] >= 0 && p[0] <= 640 && p[1] >= 0 && p[1] <= 420));

/* G-Code-Schichtvorschau-Logik: Meta + Schichten */
const gcode = srv.srvWebParseGcode([
  '; filament used [g] = 12.34',
  '; estimated printing time (normal mode) = 1h 2m 3s',
  '; printer_model = Kobra S1',
  '; filament_type = PETG',
  'M82', 'G1 Z0.2 F600', 'G1 X10 Y10 E1.0', 'G1 X20 Y10 E2.0',
  'G1 Z0.4', 'G1 X20 Y20 E3.0', 'G1 X10 Y20 E4.0',
  'G1 X0 Y0 F3000'
].join('\n'));
check('G-Code Meta (Gramm/Zeit/Drucker/Material)',
  gcode.meta.filamentG === 12.34 &&
  gcode.meta.estTimeSec === 3723 &&
  gcode.meta.printerModel === 'Kobra S1' &&
  gcode.meta.material === 'PETG');
check('G-Code Schichten + Segmente',
  gcode.layers.length === 2 && gcode.layers[0].z === 0.2 &&
  gcode.layers[1].segments.length === 2 &&
  gcode.segmentCount === 4);

/* Server-Web-Mock: server.js + i18n.js + generator.js wie im
   PC-Browser laden (kein DOM-Start, keine Tokens), Sprachen und
   Generator-Logik der Weboberfläche prüfen. */
const fs = require('fs');
const vm = require('vm');
const webContext = {
  console,
  window: { location: { protocol: 'http:' } },
  document: {
    readyState: 'complete',
    getElementById: () => null,
    documentElement: { dataset: {} }
  },
  navigator: { language: 'de-DE' },
  localStorage: {
    getItem: () => null, setItem: () => {}
  }
};
webContext.window.document = webContext.document;
vm.createContext(webContext);
['i18n.js', 'generator.js', 'server.js'].forEach(file => {
  vm.runInContext(
    fs.readFileSync(__dirname + '/../assets/www/' + file, 'utf8'),
    webContext, { filename: file });
});
check('Web-Mock: Generator-Vorlagen verfügbar',
  Array.isArray(webContext.GEN_TEMPLATES) &&
  webContext.GEN_TEMPLATES.length > 3 &&
  typeof webContext.generatePart === 'function');
const genResult = webContext.generatePart(
  webContext.GEN_TEMPLATES[0].id,
  webContext.genDefaultParams(webContext.GEN_TEMPLATES[0]), 's1');
check('Web-Mock: Generator erzeugt STL-fähiges Teil',
  genResult.ok === true && genResult.mesh.tris.length > 0 &&
  webContext.genStlBinary(genResult.mesh).byteLength ===
    84 + genResult.mesh.tris.length * 50);
check('Web-Mock: Sprache Englisch/Spanisch über i18n',
  typeof webContext.translateText === 'function' &&
  webContext.translateText('Bibliothek', 'en') === 'Library' &&
  webContext.translateText('Bibliothek', 'es') === 'Biblioteca');
check('Web-Mock: keine Token-Schlüssel in Web-Logik',
  JSON.stringify(Object.keys(webContext))
    .toLowerCase().indexOf('token') < 0);

/* SPA-Render-Mock: Shell mit Seitenleiste, Start mit letzten
   G-Codes, große Download-Knöpfe, Designs/Sprachen-Auswahl. */
const spaRoot = { innerHTML: '', getAttribute: () => 'start' };
const spaContext = {
  console,
  window: { location: { protocol: 'http:', hash: '' },
    addEventListener: () => {} },
  navigator: { language: 'de-DE' },
  localStorage: { getItem: () => null, setItem: () => {} },
  document: {
    readyState: 'complete',
    documentElement: { dataset: {} },
    activeElement: { tagName: 'BODY' },
    getElementById: id => (id === 'srv-web-app' ? spaRoot : null),
    querySelectorAll: () => [],
    addEventListener: () => {}
  },
  fetch: () => Promise.resolve({
    ok: true, status: 200,
    json: () => Promise.resolve({
      allowUpload: true, pinProtection: true,
      files: webFiles
    })
  })
};
spaContext.window.document = spaContext.document;
vm.createContext(spaContext);
['i18n.js', 'generator.js', 'server.js'].forEach(file => {
  vm.runInContext(
    fs.readFileSync(__dirname + '/../assets/www/' + file, 'utf8'),
    spaContext, { filename: file });
});

/* Regression v2.4.3 Web-Test: Weboberfläche heißt DruckWerk,
   freundliche Fehler statt „Abgelehnt“/„Hat nicht geklappt“. */
const fs2 = require('fs');
const webSources = [
  '../src/de/oskar/druckarchiv/LocalHttpServer.java',
  '../assets/www/server.js',
  '../assets/www/i18n.js'
].map(f => fs2.readFileSync(__dirname + '/' + f, 'utf8')).join('\n');
check('Web: DruckWerk statt Druckarchiv',
  webSources.indexOf('Druckarchiv') < 0 &&
  webSources.indexOf('DruckWerk') >= 0);
check('Web: keine unfreundlichen Fehler',
  webSources.indexOf('Abgelehnt') < 0 &&
  webSources.indexOf('Hat nicht geklappt.') < 0 &&
  webSources.indexOf('Anmeldung nicht möglich') >= 0 &&
  webSources.indexOf('Sitzung abgelaufen') >= 0);
check('Web: Favicon + Titel DruckWerk',
  webSources.indexOf('/web/icon.png') >= 0 &&
  webSources.indexOf('DruckWerk · Lokaler Server') >= 0);

setTimeout(() => {
  check('SPA: Seitenleiste + Start + letzte G-Codes',
    spaRoot.innerHTML.indexOf('web-sidebar') >= 0 &&
    spaRoot.innerHTML.indexOf('Letzte G-Codes') >= 0 &&
    spaRoot.innerHTML.indexOf('neu.gcode') >= 0);
  check('SPA: große Download-Knöpfe + Design/Sprache',
    spaRoot.innerHTML.indexOf('web-btn-big') >= 0 &&
    spaRoot.innerHTML.indexOf('id="web-theme"') >= 0 &&
    spaRoot.innerHTML.indexOf('id="web-lang"') >= 0 &&
    spaRoot.innerHTML.indexOf('Teile-Generator') >= 0);
  check('SPA: keine Tokens im HTML',
    spaRoot.innerHTML.toLowerCase().indexOf('token') < 0 &&
    spaRoot.innerHTML.indexOf('483920') < 0);
  if (failures) {
    console.log(failures + ' Prüfung(en) fehlgeschlagen');
    process.exit(1);
  }
  console.log('Server-Test: alle Prüfungen ok');
}, 50);
