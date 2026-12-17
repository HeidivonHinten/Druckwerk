'use strict';
/* 1.8.7: HA 400 Upload/Start + Vorheizen Kobra 3 V2/S1.
   Payload exakt gegen /api/services-Beschreibung (Feldnamen,
   Required, Selector-Typen/Optionen, keine Zusatzfelder),
   Mein S1 korrekt zugeordnet, Upload/Start getrennt,
   number.set_value exakt (entity_id + value als Zahl),
   Min/Max/Step clampen/runden, HA-Fehlerantwort 400 bereinigt
   in der Diagnose kopierbar, nie Token. Nur Mocks. */
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const disc = require('../src/lib/ha-discovery');
const controls = require('../src/lib/ha-controls');
const { HaClient, formatDiagnosis, sanitizeHaErrorBody,
  sanitizeHaPayload, formatLastHaError } =
  require('../src/lib/ha');
const S = (entity_id, state, attributes = {}) =>
  ({ entity_id, state, attributes });
const TOKEN = 'test-token-darf-nie-auftauchen';

/* Echte /api/services-Form: printer_id als Zahl-Optionen mit
   Label „Mein S1“, optionale Felder mit Default, multiple,
   boolean, number mit min/max/step. */
const SERVICES = [{ domain: 'anycubic', services: {
  upload_gcode_file: {
    response: { optional: true },
    fields: {
      config_entry: { required: true,
        selector: { select: { options: [
          { value: 'entry-1', label: 'Anycubic' }] } } },
      printer_id: { required: true,
        selector: { select: { options: [
          { value: 111, label: 'Mein S1' },
          { value: 222, label: 'Kobra 3 V2' }] } } },
      device_id: { required: false, selector: { device: {} } },
      file_name: { required: true, selector: { text: {} } },
      file_content: { required: true, selector: { text: {} } },
      slot: { required: false, default: 1,
        selector: { number: { min: 1, max: 4, step: 1 } } },
      save_in_cloud: { required: false, default: true,
        selector: { boolean: {} } }
    } },
  start_print: {
    fields: {
      printer_id: { required: true,
        selector: { select: { options: [
          { value: 111, label: 'Mein S1' },
          { value: 222, label: 'Kobra 3 V2' }] } } },
      uploaded_gcode_file: { required: true,
        selector: { text: {} } },
      file_content: { required: false, selector: { text: {} } },
      device_id: { required: false, selector: { device: {} } }
    } },
  print_and_upload_save_in_cloud: {
    fields: {
      printer_id: { required: true,
        selector: { select: { options: [
          { value: 111, label: 'Mein S1' },
          { value: 222, label: 'Kobra 3 V2' }] } } },
      file_name: { required: true, selector: { text: {} } },
      file_content: { required: false, selector: { text: {} } }
    } }
} }];
const CHARLIE = { key: 'kobra-s1', label: 'Mein S1',
  configEntry: 'entry-1', printerId: '111', deviceId: 'dev-s1' };
const K3 = { key: 'kobra-3', label: 'Kobra 3 V2',
  configEntry: 'entry-1', printerId: '222', deviceId: 'dev-k3' };

function serve(handler) {
  return new Promise(resolve => {
    const srv = http.createServer(handler);
    srv.listen(0, '127.0.0.1', () =>
      resolve({ srv, base: 'http://127.0.0.1:' + srv.address().port }));
  });
}

(async () => {
  /* 1) Upload/Start getrennt gefunden, reine Start-Aktion
        schlägt kombinierte print_and_upload-Aktion */
  const found = disc.findPrinterServices(SERVICES);
  assert.strictEqual(found.upload[0].name, 'upload_gcode_file');
  assert.strictEqual(found.start[0].name, 'start_print');
  assert.strictEqual(found.combined[0].name,
    'print_and_upload_save_in_cloud');
  const d = disc.discoverFromData({ states: [
    S('camera.charlies_s1_cloud_kamera', 'idle',
      { friendly_name: 'Mein S1 Cloud Kamera' }),
    S('camera.kobra_3_v2', 'idle',
      { friendly_name: 'Kobra 3 V2' })],
    services: SERVICES, selectedPrinterKey: 'kobra-s1' });
  assert.strictEqual(d.uploadService.name, 'upload_gcode_file');
  assert.strictEqual(d.startService.name, 'start_print');
  assert.strictEqual(d.service.name, 'start_print',
    'reine Start-Aktion statt kombinierter');
  assert.strictEqual(d.printers['kobra-s1'].printerId, '111',
    'Mein S1 über Option-Label zugeordnet');
  assert.strictEqual(d.printers['kobra-3'].printerId, '222');

  /* 2) Upload-Payload exakt: Required da, Typen exakt
        (printer_id Zahl 111, nicht "111"), keine Zusatzfelder
        (kein optionales device_id/slot/save_in_cloud) */
  const up = disc.buildPrintAndUploadData(d.uploadService,
    CHARLIE, { name: 'test.gcode', content: 'G28\n' });
  assert.strictEqual(up.ok, true, JSON.stringify(up));
  assert.deepStrictEqual(up.data, {
    config_entry: 'entry-1', printer_id: 111, device_id: 'dev-s1',
    file_name: 'test.gcode', file_content: 'G28\n' });
  assert.strictEqual(typeof up.data.printer_id, 'number');
  assert.deepStrictEqual(
    disc.validateServicePayload(d.uploadService, up.data), []);

  /* 3) Start-Payload exakt: nur printer_id (Zahl, Kobra 3 =
        222) + uploaded_gcode_file, kein file_content/device_id */
  const st = disc.buildPrintAndUploadData(d.startService, K3,
    { name: 'test.gcode', uploaded: true,
      uploadedName: 'file-test-1', content: 'G28\n' });
  assert.strictEqual(st.ok, true, JSON.stringify(st));
  assert.deepStrictEqual(st.data, { config_entry: 'entry-1',
    device_id: 'dev-k3', printer_id: 222,
    uploaded_gcode_file: 'file-test-1' });
  /* Start vor Upload: needsUpload, kein Raten */
  const before = disc.buildPrintAndUploadData(d.startService,
    CHARLIE, { name: 'test.gcode', phase: 'before-upload' });
  assert.strictEqual(before.needsUpload, true);
  assert.ok(before.pendingUpload.length);

  /* 4) Falscher Wert nicht in Optionen = blockieren statt
        400; Charlies-S1-Label rettet falsche ID eindeutig */
  const wrong = disc.buildPrintAndUploadData(d.startService,
    { key: 'kobra-3', label: 'Kobra 3 V2', printerId: '999' },
    { uploaded: true, uploadedName: 'file-a' });
  assert.strictEqual(wrong.data.printer_id, 222,
    'Kobra-3-Label-Option statt falscher ID');
  const unknown = disc.buildPrintAndUploadData(d.startService,
    { key: 'unbekannt', label: 'Unbekannt', printerId: '999' },
    { uploaded: true, uploadedName: 'file-a' });
  assert.strictEqual(unknown.ok, false);
  assert.ok(!('printer_id' in unknown.data),
    'Wert außerhalb der Optionen wird nicht gesendet');

  /* 5) Selector-Typen: multiple/boolean/number min/max/step */
  const svc2 = disc.slimService({ domain: 'anycubic',
    name: 'start_x', def: { fields: {
      printer_id: { required: true,
        selector: { select: { multiple: true, options: [
          { value: 111, label: 'Mein S1' }] } } },
      copies: { required: true,
        selector: { number: { min: 1, max: 3, step: 1 } } },
      confirm: { required: true, selector: { boolean: {} } },
      uploaded_gcode_file: { required: true,
        selector: { text: {} } } } } });
  const b2 = disc.buildPrintAndUploadData(svc2, CHARLIE,
    { uploaded: true, uploadedName: 'file-a' });
  assert.deepStrictEqual(b2.data.printer_id, [111],
    'multiple = Liste mit Zahl');
  assert.strictEqual(b2.ok, false,
    'unbekannte Pflichtfelder copies/confirm blockieren');
  assert.ok(b2.unknownRequired.some(u => /copies/.test(u)));
  assert.deepStrictEqual(disc.coerceServiceValue(
    { name: 'copies', selector: 'number',
      selectorConfig: { min: 1, max: 3, step: 1 } }, '9'),
    { ok: true, value: 3 }, 'number clampen');
  assert.deepStrictEqual(disc.coerceServiceValue(
    { name: 'confirm', selector: 'boolean',
      selectorConfig: {} }, 'true'),
    { ok: true, value: true }, 'boolean als boolean');

  /* 6) Kobra 3 V2 Vorheizen Düse+Bett: eigene Entitäten
        (keine S1-Entitäten), number.set_value exakt
        entity_id + value als Zahl, Min/Max/Step */
  const heatStates = [
    S('number.charlies_s1_betttemperatur_einstellen', '0',
      { friendly_name: 'Mein S1 Betttemperatur einstellen',
        min: 0, max: 110, step: 1 }),
    S('number.charlies_s1_duesentemperatur_einstellen', '0',
      { friendly_name: 'Mein S1 Düsentemperatur einstellen',
        min: 0, max: 320, step: 1 }),
    S('number.kobra_3_v2_betttemperatur_einstellen', '0',
      { friendly_name: 'Kobra 3 V2 Betttemperatur einstellen',
        min: 0, max: 80, step: 5 }),
    S('number.kobra_3_v2_duesentemperatur_einstellen', '0',
      { friendly_name: 'Kobra 3 V2 Düsentemperatur einstellen',
        min: 0, max: 300, step: 5 }),
    S('sensor.kobra_3_v2_betttemperatur', '23',
      { friendly_name: 'Kobra 3 V2 Betttemperatur' }),
    S('sensor.kobra_3_v2_duesentemperatur', '24',
      { friendly_name: 'Kobra 3 V2 Düsentemperatur' })];
  const printers = {
    'kobra-s1': { key: 'kobra-s1', label: 'Mein S1' },
    'kobra-3': { key: 'kobra-3', label: 'Kobra 3 V2' } };
  const c = controls.analyzeControls({ states: heatStates,
    printers, selectedPrinterKey: 'kobra-3' });
  const k3c = c.controls['kobra-3'];
  assert.strictEqual(k3c.heat.bed.entity,
    'number.kobra_3_v2_betttemperatur_einstellen',
    'Kobra-3-Bett, keine S1-Entität');
  assert.strictEqual(k3c.heat.nozzle.entity,
    'number.kobra_3_v2_duesentemperatur_einstellen');
  assert.strictEqual(c.controls['kobra-s1'].heat.bed.entity,
    'number.charlies_s1_betttemperatur_einstellen');
  /* Bett 85 -> max 80 geclampt, Düse 252 -> Step 5 gerundet */
  const heat = controls.buildHeatCalls(k3c, K3, 'both',
    { nozzle: 252, bed: 85 }, true);
  assert.deepStrictEqual(heat.calls.map(x =>
    [x.domain, x.service, x.data]), [
    ['number', 'set_value', {
      entity_id: 'number.kobra_3_v2_betttemperatur_einstellen',
      value: 80 }],
    ['number', 'set_value', {
      entity_id: 'number.kobra_3_v2_duesentemperatur_einstellen',
      value: 250 }]]);
  assert.ok(heat.calls.every(x =>
    typeof x.data.value === 'number' &&
    Object.keys(x.data).sort().join(',') === 'entity_id,value'),
    'Payload exakt entity_id + value (Zahl)');
  /* S1 unverändert: 85/250 ohne Clamp */
  const heatS1 = controls.buildHeatCalls(
    c.controls['kobra-s1'], CHARLIE, 'both',
    { nozzle: 250, bed: 85 }, true);
  assert.deepStrictEqual(heatS1.calls.map(x => x.data.value),
    [85, 250]);
  /* Min/Step direkt + 0 bei min>0 ehrlich statt 400 */
  assert.strictEqual(controls.validateTemp('bed', 87,
    { min: 0, max: 110, step: 5 }), 85);
  assert.strictEqual(controls.validateTemp('bed', 40,
    { min: 50, max: 110, step: 1 }), 50, 'Min clampen');
  assert.throws(() => controls.validateTemp('bed', 0,
    { min: 30, max: 110 }), /kein Aus/);
  /* Unverfügbare Entität: Fehler vor dem Senden statt 400 */
  const unavail = controls.analyzeControls({
    states: heatStates.map(x =>
      x.entity_id.includes('kobra_3_v2_betttemperatur_einstellen')
        ? { ...x, state: 'unavailable' } : x),
    printers, selectedPrinterKey: 'kobra-3' });
  assert.throws(() => controls.buildHeatCalls(
    unavail.controls['kobra-3'], K3, 'both',
    { nozzle: 250, bed: 85 }, true), /Bett-Ziel nicht gesetzt/);

  /* 7) Mock-HA: Kobra-3-Vorheizen senden (Bett zuerst),
        dann 400 mit Fehlerbody -> bereinigt, kein Token,
        genau ein Versuch je Aufruf (kein Auto-Retry) */
  const posts = [];
  let failNext = false;
  const { srv, base } = await serve((req, res) => {
    let body = '';
    req.on('data', ch => body += ch);
    req.on('end', () => {
      if (req.method === 'POST') {
        posts.push(req.url + ' ' + body);
        if (failNext) {
          failNext = false;
          res.writeHead(400,
            { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ message:
            'Invalid value for printer_id, token=' + TOKEN +
            ' Bearer ' + TOKEN }));
        }
        res.writeHead(200,
          { 'Content-Type': 'application/json' });
        return res.end('[]');
      }
      res.writeHead(404); res.end('{}');
    });
  });
  try {
    const ha = new HaClient(base, TOKEN,
      { timeouts: { gesamtMs: 5000 } });
    for (const call of heat.calls)
      await ha.service(call.domain, call.service, call.data);
    assert.strictEqual(posts.length, 2);
    assert.ok(posts[0].startsWith(
      '/api/services/number/set_value ') &&
      posts[0].includes('"value":80'), posts[0]);
    assert.ok(posts[1].includes('"value":250'), posts[1]);
    failNext = true;
    let err = null;
    try {
      await ha.service('anycubic', 'start_print', st.data);
    } catch (e) { err = e; }
    assert.ok(err, '400 wirft');
    assert.strictEqual(err.httpStatus, 400);
    assert.ok(/HTTP 400/.test(err.message) &&
      /Invalid value for printer_id/.test(err.message),
      err.message);
    assert.ok(!err.message.includes(TOKEN),
      'Token nie in Fehlermeldung');
    assert.ok(err.haBody && !err.haBody.includes(TOKEN),
      'Body bereinigt');
    assert.strictEqual(posts.length, 3,
      'genau ein Versuch, kein Auto-Retry');
    /* Diagnose kopierbar mit letztem 400-Fehler, ohne Token */
    const text = formatDiagnosis({
      checkedAt: new Date().toISOString(), base,
      erreichbar: true, tokenVorhanden: true, tokenGueltig: true,
      entitaeten: 1, anycubic: 1, kameras: 0, httpStatus: 200,
      dauerMs: 10, zeitlimitMs: 12000, meldung: 'ok',
      naechsterSchritt: '-', drucker: null, discovery: null },
      disc.mergeDiscovery(null, d),
      { at: new Date().toISOString(),
        action: 'Start über HA-Aktion anycubic.start_print',
        httpStatus: err.httpStatus, body: err.haBody,
        message: err.message,
        payloadFields: Object.keys(st.data) });
    for (const must of ['Letzter Home-Assistant-Fehler',
        'HTTP-Status: 400', 'Invalid value for printer_id',
        'printer_id, uploaded_gcode_file',
        'HA-Upload-Aktion (getrennt'])
      assert.ok(text.includes(must), 'Diagnose fehlt: ' + must);
    assert.ok(!text.includes(TOKEN));
  } finally { srv.closeAllConnections(); srv.close(); }
  assert.ok(!sanitizeHaErrorBody(
    'x access_token=geheim123 y', '').includes('geheim123'));

  /* 7b) Mein Kobra 3 = Kobra 3: Kamera lokal vor Cloud,
        Vorheizen eigene number-Entitäten, Target-Payload */
  assert.strictEqual(disc.modelKeyOfText('Mein Kobra 3').key,
    'kobra-3');
  assert.strictEqual(disc.modelKeyOfText('Mein S1').key,
    'kobra-s1');
  const charlieDruckStates = [
    S('camera.charlie_druck_cloud_kamera', 'idle',
      { friendly_name: 'Mein Kobra 3 Cloud-Kamera' }),
    S('camera.charlie_druck_kamera', 'idle',
      { friendly_name: 'Mein Kobra 3 Kamera' }),
    S('number.charlie_druck_set_nozzle_temperature', '0',
      { friendly_name: 'Mein Kobra 3 Set Nozzle Temperature',
        min: 0, max: 300, step: 1 }),
    S('number.charlie_druck_set_bed_temperature', '0',
      { friendly_name: 'Mein Kobra 3 Set Bed Temperature',
        min: 0, max: 80, step: 1 }),
    S('number.charlies_s1_set_nozzle_temperature', '0',
      { friendly_name: 'Mein S1 Set Nozzle Temperature',
        min: 0, max: 300, step: 1 }),
    S('number.charlies_s1_set_bed_temperature', '0',
      { friendly_name: 'Mein S1 Set Bed Temperature',
        min: 0, max: 110, step: 1 })];
  const cdControls = controls.analyzeControls({
    states: charlieDruckStates,
    printers: { 'kobra-s1': CHARLIE, 'kobra-3': K3 },
    selectedPrinterKey: 'kobra-3' }).controls['kobra-3'];
  assert.strictEqual(cdControls.camera,
    'camera.charlie_druck_cloud_kamera',
    'cloud_kamera idle vor lokaler Kamera');
  assert.deepStrictEqual(cdControls.cameras.map(c => c.entity),
    ['camera.charlie_druck_cloud_kamera',
     'camera.charlie_druck_kamera']);
  const cdHeat = controls.buildHeatCalls(cdControls, K3, 'both',
    { nozzle: 250, bed: 85 }, true);
  assert.deepStrictEqual(cdHeat.calls.map(c =>
    [c.domain, c.service, c.data]), [
    ['number', 'set_value', {
      entity_id: 'number.charlie_druck_set_bed_temperature',
      value: 80 }],
    ['number', 'set_value', {
      entity_id: 'number.charlie_druck_set_nozzle_temperature',
      value: 250 }]]);
  const realSvc = disc.slimService({ domain: 'anycubic_cloud',
    name: 'print_and_upload_save_in_cloud', def: { fields: {
      config_entry: { required: true,
        selector: { config_entry: {} } },
      device_id: { selector: { device: {} } },
      printer_id: { selector: { number: { min: 0, step: 1 } } },
      slot_number: { example: [1, 2], selector: { object: {} } },
      uploaded_gcode_file: { required: true,
        selector: { file: {} } } } } });
  const realBuilt = disc.buildPrintAndUploadData(realSvc, K3,
    { name: 'box.gcode', uploaded: true,
      uploadResponse: { file_id: '0123456789abcdef0123456789abcdef' }, slot: '1' });
  assert.strictEqual(realBuilt.ok, true, JSON.stringify(realBuilt));
  /* 1.8.11: optionales printer_id wird weggelassen (400-Gefahr),
     device_id ist das Ziel, slot_number Liste, file_id echt. */
  assert.deepStrictEqual(realBuilt.data, {
    config_entry: 'entry-1', device_id: 'dev-k3',
    slot_number: [1],
    uploaded_gcode_file: '0123456789abcdef0123456789abcdef' });
  const printerOnly = disc.buildPrintAndUploadData(realSvc,
    { key: 'kobra-3', label: 'Kobra 3 V2',
      configEntry: 'entry-1', printerId: '222' },
    { uploaded: true, uploadResponse: { file_id: '0123456789abcdef0123456789abcdef' } });
  assert.strictEqual(printerOnly.ok, false);
  assert.ok(printerOnly.missing.some(m => /device_id/.test(m)),
    'printer_id allein blockiert');


  /* 7c) 1.8.10 Echte hass-anycubic-Service-Liste: keine reine
        Start-Aktion. print_local_file/change_print_* dürfen
        nie Start sein (HA-400-Ursache <=1.8.9), Alt-Stand wird
        bereinigt, Payload exakt wie Android. */
  const realFields = {
    config_entry: { required: true,
      selector: { config_entry: { integration: 'anycubic_cloud' } } },
    device_id: { required: false,
      selector: { device: { integration: 'anycubic_cloud' } } },
    printer_id: { required: false,
      selector: { number: { min: 0, step: 1 } } } };
  const realServices = [{ domain: 'anycubic_cloud', services: {
    change_print_fan_speed: { fields: { ...realFields,
      speed: { required: true, selector: { number: {} } } } },
    print_and_upload_no_cloud_save: { fields: { ...realFields,
      slot_number: { required: false, example: [1, 2],
        selector: { object: {} } },
      uploaded_gcode_file: { required: true,
        selector: { file: { accept: '.gcode' } } } } },
    print_local_file: { fields: { ...realFields,
      filename: { required: true, selector: { text: {} } } } },
    print_and_upload_save_in_cloud: { fields: { ...realFields,
      slot_number: { required: false, example: [1, 2],
        selector: { object: {} } },
      uploaded_gcode_file: { required: true,
        selector: { file: { accept: '.gcode' } } } } },
    delete_file_cloud: { fields: { ...realFields,
      file_id: { required: true, selector: { number: {} } } } }
  } }];
  const realFound = disc.findPrinterServices(realServices);
  assert.deepStrictEqual(realFound.start, [],
    'print_local_file/change_print_* ist keine Start-Aktion');
  assert.deepStrictEqual(realFound.upload, []);
  assert.strictEqual(realFound.combined[0].name,
    'print_and_upload_save_in_cloud',
    'save_in_cloud vor no_cloud_save wie Android');
  const realDisc = disc.discoverFromData(
    { states: [], services: realServices });
  assert.strictEqual(realDisc.service.name,
    'print_and_upload_save_in_cloud');
  assert.strictEqual(realDisc.startService, null);
  const bogusOld = { printers: {},
    service: { domain: 'anycubic_cloud', name: 'print_local_file',
      kind: 'start', fields: [] },
    startService: { domain: 'anycubic_cloud',
      name: 'print_local_file', kind: 'start', fields: [] },
    combinedService: realDisc.combinedService };
  const merged = disc.mergeDiscovery(bogusOld, realDisc);
  assert.strictEqual(merged.startService, null,
    'falsche Alt-Start-Aktion wird nicht wiederbelebt');
  assert.strictEqual(merged.service.name,
    'print_and_upload_save_in_cloud');
  const realPayload = disc.buildPrintAndUploadData(
    merged.service, K3,
    { name: 'box.gcode', uploaded: true,
      uploadResponse: { file_id: '0123456789abcdef0123456789abcdef' }, slot: '2' });
  assert.deepStrictEqual(realPayload.data, {
    config_entry: 'entry-1', device_id: 'dev-k3',
    slot_number: [2],
    uploaded_gcode_file: '0123456789abcdef0123456789abcdef' },
    'Payload exakt: config+device+slot-Liste+file_id, ' +
    'kein optionales printer_id');
  /* Diagnose: gesendete Payload bereinigt + HA-Antwort */
  const diagPayload = formatLastHaError({
    action: 'Start über HA-Aktion ' +
      'anycubic_cloud.print_and_upload_save_in_cloud',
    httpStatus: 400, body: '{"message":"bad"}',
    message: 'HTTP 400', payloadFields: Object.keys(realPayload.data),
    payload: { ...realPayload.data, token: TOKEN,
      file_content: 'G28 GEHEIM' } }).join('\n');
  assert.ok(diagPayload.includes('"slot_number":[2]') &&
    diagPayload.includes('"uploaded_gcode_file":"0123…ef#') &&
    diagPayload.includes('Antwort von Home Assistant'));
  assert.ok(!diagPayload.includes(TOKEN) &&
    !diagPayload.includes('GEHEIM') &&
    !diagPayload.includes('0123456789abcdef0123456789abcdef') &&
    !/"token"/.test(diagPayload),
    'Payload-Diagnose ohne Token/Dateiinhalt/volle IDs');
  assert.ok(!('secret' in sanitizeHaPayload(
    { a: 1, secret: TOKEN })), 'Secret-Feld weggelassen');

  /* 8) Verdrahtung: Upload getrennt in UI/Main, Fehler in
        Einstellungen → Diagnose, Version 1.8.7 */
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(
    path.join(root, 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(
    path.join(root, 'src/main.js'), 'utf8');
  for (const s of ['ha-upload-service', 'useUploadService',
      'Letzter Home-Assistant-Fehler', 'data-ha-heat-diag',
      'data-ha-copy-diag', 'Diagnose kopieren',
      'ha-guided-testprint', 'test-xyz-wuerfel',
      'Geführter Testdruck: XYZ-Würfel',
      'testmodelle-prominent', 'data-testprint-direct',
      'data-testmodel-xyz', 'Suchen: Test, XYZ-Würfel',
      'slicer-testdrucke', 'data-testmodel-open'])
    assert.ok(app.includes(s), 'Renderer fehlt: ' + s);
  for (const s of ['haRecordError', 'haLastError',
      'useUploadService', 'startService', 'payloadFields',
      'validStoredService', 'sanitizeHaPayload'])
    assert.ok(main.includes(s), 'Main fehlt: ' + s);
  const pkg = JSON.parse(fs.readFileSync(
    path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '1.8.15');
  assert.ok(pkg.scripts['pack:win'].includes('--app-version=1.8.15'));
  assert.ok(pkg.scripts.test.includes('test-ha-payload-heat.js'));

  console.log('HA-Payload/Heizen OK: Upload/Start getrennt, ' +
    'Payload exakt (Mein S1 printer_id Zahl, keine ' +
    'Zusatzfelder), Kobra 3 Vorheizen Düse+Bett mit ' +
    'Min/Max/Step, 400-Body bereinigt in Diagnose, kein Token');
})().catch(e => { console.error(e); process.exit(1); });
