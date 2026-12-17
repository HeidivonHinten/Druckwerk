'use strict';
/* 1.8.11 Regressionen aus des Nutzers HA-Diagnose 16.12.2026:
   - HTTP 400 print_and_upload_save_in_cloud: optionales
     printer_id weglassen, uploaded_gcode_file nur als echte
     file_id, slot_number Liste oder weglassen, keine
     Zusatzfelder, richtiger Drucker (Mein S1 vs.
     Mein Kobra 3).
   - Rollen strikt je Drucker-Präfix, Ziel != Ist,
     ACE-Trocknung != Restzeit, Lüfter != Druckgeschwindigkeit.
   - Falsche Alt-Zuordnungen werden verworfen/neu zugeordnet.
   - Kamera unavailable -> Cloud-idle-Fallback.
   - Diagnose-Export ohne Token-Feld/Wert, IDs maskiert.
   Nur Mocks, kein echtes Home Assistant. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const disc = require('../src/lib/ha-discovery');
const haStatus = require('../src/lib/ha-status');
const controls = require('../src/lib/ha-controls');
const haTest = require('../src/lib/ha-testprint');
const { sanitizeHaPayload, formatLastHaError } =
  require('../src/lib/ha');
const S = (entity_id, state, attributes = {}) =>
  ({ entity_id, state, attributes });
const FID = '0123456789abcdef0123456789abcdef';
const TOKEN = 'test-token-darf-nie-auftauchen';

const STATES = [
  S('sensor.charlies_s1_aktueller_status', 'printing',
    { friendly_name: 'Mein S1 Aktueller Status' }),
  S('binary_sensor.charlies_s1_druck_lauft', 'on',
    { friendly_name: 'Mein S1 Druck läuft' }),
  S('sensor.charlies_s1_betttemperatur', '85',
    { friendly_name: 'Mein S1 Betttemperatur' }),
  S('number.charlies_s1_betttemperatur_einstellen', '85',
    { friendly_name: 'Mein S1 Betttemperatur einstellen',
      min: 0, max: 110, step: 1 }),
  S('sensor.charlies_s1_duesentemperatur', '250'),
  S('number.charlies_s1_duesentemperatur_einstellen', '250',
    { min: 0, max: 320, step: 1 }),
  S('sensor.charlies_s1_ace_trocknung_restzeit', '3600',
    { friendly_name: 'Mein S1 ACE Trocknung Restzeit' }),
  S('sensor.charlies_s1_restzeit', '1800'),
  S('sensor.charlies_s1_aktuelle_schicht', '3'),
  S('sensor.charlies_s1_schichten_gesamt', '20'),
  S('sensor.charlies_s1_druckgeschwindigkeit', '200'),
  S('camera.charlies_s1_kamera', 'unavailable'),
  S('camera.charlies_s1_cloud_kamera', 'idle'),
  S('sensor.charlie_druck_aktueller_status', 'idle',
    { friendly_name: 'Mein Kobra 3 Aktueller Status' }),
  S('sensor.charlie_druck_betttemperatur', '24'),
  S('number.charlie_druck_betttemperatur_einstellen', '0',
    { min: 0, max: 80, step: 1 }),
  S('sensor.charlie_druck_aktuelle_schicht', '9'),
  S('sensor.charlie_druck_schichten_gesamt', '30'),
  S('sensor.charlie_druck_druckgeschwindigkeit', '120'),
  S('number.charlie_druck_luftergeschwindigkeit_einstellen', '50',
    { min: 0, max: 100, step: 1 }),
  S('camera.charlie_druck_kamera', 'unavailable'),
  S('camera.charlie_druck_cloud_kamera', 'idle')
];

/* 1) Rollen je Drucker exakt wie in der Diagnose gefordert */
{
  const a = haStatus.analyzePrinters(STATES, {});
  const s1 = a.printers.find(p => p.key === 'kobra-s1');
  const k3 = a.printers.find(p => p.key === 'kobra-3');
  assert.ok(s1 && k3, 'beide Drucker erkannt');
  assert.strictEqual(s1.sources.bed.entity,
    'sensor.charlies_s1_betttemperatur',
    'S1 Bett Ist, nicht …_einstellen (Ziel)');
  assert.strictEqual(s1.sources.remaining.entity,
    'sensor.charlies_s1_restzeit',
    'S1 Druck-Restzeit, keine ACE-Trocknung');
  assert.strictEqual(s1.remaining, 1800);
  assert.strictEqual(s1.sources.layer.entity,
    'sensor.charlies_s1_aktuelle_schicht',
    'S1 Schicht nicht von charlie_druck');
  assert.strictEqual(s1.sources.totalLayers.entity,
    'sensor.charlies_s1_schichten_gesamt');
  assert.strictEqual(s1.layer, 3);
  assert.strictEqual(s1.totalLayers, 20);
  assert.strictEqual(s1.sources.camera.entity,
    'camera.charlies_s1_cloud_kamera',
    'S1 Kamera-Fallback: cloud idle statt unavailable');
  assert.strictEqual(k3.sources.status.entity,
    'sensor.charlie_druck_aktueller_status',
    'K3 Status nicht binary_sensor.charlies_s1_druck_lauft');
  assert.strictEqual(k3.phase, 'bereit');
  assert.strictEqual(k3.sources.speed.entity,
    'sensor.charlie_druck_druckgeschwindigkeit',
    'K3 Druckgeschwindigkeit, kein Lüfter-Ziel');
  assert.strictEqual(k3.speed, 120);
  assert.strictEqual(k3.sources.layer.entity,
    'sensor.charlie_druck_aktuelle_schicht');
  assert.strictEqual(k3.sources.camera.entity,
    'camera.charlie_druck_cloud_kamera',
    'K3 Kamera-Fallback cloud idle');
  /* ACE-Trocknung/Lüfter nur als Kandidat mit Grund */
  assert.ok(s1.candidates.remaining.some(c =>
    c.entity === 'sensor.charlies_s1_ace_trocknung_restzeit' &&
    /ACE-Trocknung/.test(c.reason)));
  assert.ok(k3.candidates.speed.some(c =>
    /Lüfter/.test(c.reason)));
  const diag = haStatus.formatPrinterDiagnosis(a).join('\n');
  assert.ok(diag.includes('Restzeit: sensor.charlies_s1_restzeit'));
  assert.ok(diag.includes(
    'Druckgeschwindigkeit: ' +
    'sensor.charlie_druck_druckgeschwindigkeit'));
}

/* 2) Falsche gespeicherte Zuordnungen verwerfen + neu zuordnen */
{
  const falsch = {
    bed: 'number.charlies_s1_betttemperatur_einstellen',
    remaining: 'sensor.charlies_s1_ace_trocknung_restzeit',
    layer: 'sensor.charlie_druck_aktuelle_schicht',
    totalLayers: 'sensor.charlie_druck_schichten_gesamt',
    status: 'sensor.charlies_s1_aktueller_status' };
  const cleanS1 = haStatus.sanitizeManualRoles(falsch, 'kobra-s1');
  assert.deepStrictEqual(cleanS1.manual,
    { status: 'sensor.charlies_s1_aktueller_status' });
  assert.strictEqual(cleanS1.dropped.length, 4);
  const a = haStatus.analyzePrinters(STATES, falsch,
    { selectedPrinterKey: 'kobra-s1' });
  const s1 = a.printers.find(p => p.key === 'kobra-s1');
  assert.strictEqual(s1.sources.bed.entity,
    'sensor.charlies_s1_betttemperatur',
    'Alt-Ziel verworfen, Ist neu zugeordnet');
  assert.strictEqual(s1.sources.layer.entity,
    'sensor.charlies_s1_aktuelle_schicht');
  const cleanK3 = haStatus.sanitizeManualRoles({
    status: 'binary_sensor.charlies_s1_druck_lauft',
    speed: 'number.charlie_druck_luftergeschwindigkeit_einstellen'
  }, 'kobra-3');
  assert.deepStrictEqual(cleanK3.manual, {});
  assert.strictEqual(cleanK3.dropped.length, 2);
  const sug = haTest.suggestEntities(
    STATES.map(s => ({ id: s.entity_id, state: s.state,
      name: (s.attributes || {}).friendly_name || s.entity_id,
      attrs: s.attributes || {} })), falsch,
    { selectedPrinterKey: 'kobra-s1' });
  assert.strictEqual(sug.byPrinter['kobra-s1'].bed,
    'sensor.charlies_s1_betttemperatur');
  assert.strictEqual(sug.byPrinter['kobra-3'].status,
    'sensor.charlie_druck_aktueller_status');
  assert.strictEqual(sug.byPrinter['kobra-3'].speed,
    'sensor.charlie_druck_druckgeschwindigkeit');
}

/* 3) Controls/Migration: Alt-Stand mit Ziel-als-Ist,
      Fremd-Drucker und unavailable-Kamera wird bereinigt */
{
  const c = controls.analyzeControls({ states: STATES,
    printers: { 'kobra-s1': { key: 'kobra-s1',
        label: 'Kobra S1 Combo' },
      'kobra-3': { key: 'kobra-3',
        label: 'Mein Kobra 3 (Kobra 3 V2)' } },
    selectedPrinterKey: 'kobra-s1' });
  assert.strictEqual(c.controls['kobra-s1'].camera,
    'camera.charlies_s1_cloud_kamera');
  assert.strictEqual(c.controls['kobra-3'].camera,
    'camera.charlie_druck_cloud_kamera');
  assert.strictEqual(
    c.controls['kobra-s1'].heat.actual.bed.entity,
    'sensor.charlies_s1_betttemperatur');
  assert.strictEqual(c.controls['kobra-s1'].heat.bed.entity,
    'number.charlies_s1_betttemperatur_einstellen',
    'Ziel-Entität bleibt Ziel (Vorheizen)');
  const alt = { 'kobra-s1': { key: 'kobra-s1',
    label: 'Kobra S1 Combo',
    camera: 'camera.charlies_s1_kamera',
    cameras: [
      { entity: 'camera.charlies_s1_kamera',
        state: 'unavailable', score: -10 },
      { entity: 'camera.charlies_s1_cloud_kamera',
        state: 'idle', score: 7 },
      { entity: 'camera.charlie_druck_cloud_kamera',
        state: 'idle', score: 7 }],
    aceSlots: [],
    heat: { nozzle: null,
      bed: { entity: 'sensor.charlies_s1_betttemperatur' },
      actual: { nozzle: null,
        bed: { entity:
          'number.charlies_s1_betttemperatur_einstellen' } } },
    notes: [] } };
  const merged = disc.mergeControls(alt, null);
  assert.strictEqual(merged['kobra-s1'].camera,
    'camera.charlies_s1_cloud_kamera',
    'Migration: Cloud-Fallback statt unavailable');
  assert.ok(!merged['kobra-s1'].cameras.some(x =>
    /charlie_druck/.test(x.entity)),
    'Fremd-Drucker-Kamera entfernt');
  assert.strictEqual(merged['kobra-s1'].heat.actual.bed, null,
    'Ziel-als-Ist verworfen');
  assert.strictEqual(merged['kobra-s1'].heat.bed, null,
    'Ist-als-Ziel verworfen');
}

/* 4) Payload print_and_upload_save_in_cloud exakt (400-Fix) */
{
  const svc = disc.slimService({ domain: 'anycubic_cloud',
    name: 'print_and_upload_save_in_cloud', def: { fields: {
      config_entry: { required: true,
        selector: { config_entry: { integration: 'anycubic_cloud' } } },
      device_id: { required: false,
        selector: { device: { integration: 'anycubic_cloud' } } },
      printer_id: { required: false,
        selector: { number: { min: 0, step: 1 } } },
      slot_number: { required: false, example: [1, 2],
        selector: { object: {} } },
      uploaded_gcode_file: { required: true,
        selector: { file: { accept: '.gcode' } } } } } });
  const s1 = { key: 'kobra-s1', label: 'Mein S1',
    configEntry: 'entry-1', deviceId: 'dev-s1',
    printerId: '999888-123456' }; /* verbundene Registry-Kennung */
  const built = disc.buildPrintAndUploadData(svc, s1,
    { uploaded: true, uploadResponse: { file_id: FID }, slot: '1' });
  assert.strictEqual(built.ok, true, JSON.stringify(built));
  assert.deepStrictEqual(built.data, {
    config_entry: 'entry-1', device_id: 'dev-s1',
    slot_number: [1], uploaded_gcode_file: FID },
    'kein optionales/verbundenes printer_id, keine Zusatzfelder');
  assert.deepStrictEqual(
    disc.validateServicePayload(svc, built.data), []);
  /* Ohne Fach: slot_number weglassen statt raten */
  const ohneSlot = disc.buildPrintAndUploadData(svc, s1,
    { uploaded: true, uploadResponse: { file_id: FID } });
  assert.ok(!('slot_number' in ohneSlot.data));
  /* Dateiname/media-source statt file_id: Upload-Schritt meldet */
  for (const bad of ['box.gcode', 'media-source://local/box.gcode',
      'file-1']) {
    const b = disc.buildPrintAndUploadData(svc, s1,
      { uploaded: true, uploadedName: bad, slot: '1' });
    assert.strictEqual(b.ok, false, bad);
    assert.ok(!('uploaded_gcode_file' in b.data), bad);
    assert.ok(b.missing.some(m => /Upload-Schritt/.test(m)),
      bad + ': ' + b.missing.join('|'));
  }
  /* Kobra 3: eigene device_id, kein S1-Wert */
  const k3 = disc.buildPrintAndUploadData(svc,
    { key: 'kobra-3', label: 'Mein Kobra 3 (Kobra 3 V2)',
      configEntry: 'entry-1', deviceId: 'dev-k3',
      printerId: '222' },
    { uploaded: true, uploadResponse: { file_id: FID },
      slot: '2' });
  assert.deepStrictEqual(k3.data, {
    config_entry: 'entry-1', device_id: 'dev-k3',
    slot_number: [2], uploaded_gcode_file: FID });
  assert.ok(disc.isHaFileId(FID) &&
    !disc.isHaFileId('box.gcode'));
  assert.ok(disc.isValidPrinterId('123') &&
    !disc.isValidPrinterId('999-123'));
}

/* 5) Diagnose-Export: kein Token-Feld/Wert, IDs maskiert */
{
  const payload = sanitizeHaPayload({
    config_entry: 'entry-123456789', device_id: 'dev-s1-abcdef',
    slot_number: [1], uploaded_gcode_file: FID,
    token: TOKEN, access_token: TOKEN, secret: TOKEN }, TOKEN);
  const text = JSON.stringify(payload);
  assert.ok(!text.includes(TOKEN) && !/token|secret/i.test(text),
    'Token-Feld vollständig weggelassen: ' + text);
  assert.ok(!text.includes(FID) &&
    !text.includes('entry-123456789'), 'IDs maskiert');
  assert.deepStrictEqual(payload.slot_number, [1]);
  const lines = formatLastHaError({ action: 'Schritt 2 ' +
      '(Start-Aktion anycubic_cloud.' +
      'print_and_upload_save_in_cloud)',
    httpStatus: 400, message: 'HTTP 400 token=' + TOKEN,
    payloadFields: ['token', 'config_entry', 'slot_number'],
    payload: { token: TOKEN, config_entry: 'entry-1',
      slot_number: [1] } }).join('\n');
  assert.ok(!lines.includes(TOKEN));
  assert.ok(!/Gesendete Felder:.*token/.test(lines));
  assert.ok(lines.includes('Schritt 2 (Start-Aktion'));
}

/* 6) Verdrahtung + Version 1.8.11 */
{
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(
    path.join(root, 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(
    path.join(root, 'src/main.js'), 'utf8');
  for (const s of ['haRoleValid', 'byPrinter',
      'Fallback: gespeicherte Kamera unavailable',
      'Restzeit (Druck, keine ACE-Trocknung)',
      'Druckgeschwindigkeit (kein Lüfter)'])
    assert.ok(app.includes(s), 'Renderer fehlt: ' + s);
  for (const s of ['sanitizeManualRoles', 'Schritt 1 (Upload',
      'Schritt 2 (Start-Aktion', 'isHaFileId'])
    assert.ok(main.includes(s), 'Main fehlt: ' + s);
  const pkg = JSON.parse(fs.readFileSync(
    path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '1.8.15');
  assert.ok(pkg.scripts['pack:win']
    .includes('--app-version=1.8.15'));
  assert.ok(pkg.scripts.test.includes('test-ha-roles-1811.js'));
}

console.log('HA-Rollen/Payload 1.8.11 OK: S1/K3 strikt getrennt, ' +
  'Ziel!=Ist, ACE-Trocknung/Lüfter raus, Kamera-Cloud-Fallback, ' +
  'Payload ohne optionales printer_id + echte file_id, ' +
  'Diagnose ohne Token-Feld');
