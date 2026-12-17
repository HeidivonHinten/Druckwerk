'use strict';
/* 1.8.7: Ausgewählter Drucker (Kobra S1 Combo) verbindlich,
   Kandidaten je Drucker über Entität/Gerätename/Modell/Registry,
   Auswahl-Assistent + Auswahl gespeichert, uploaded_gcode_file
   aus Upload-Antwort/Dateiname, Drucker-Menü Vorheizen/Abkühlen,
   Kamera je Drucker (Küche nie Standard, cloud_kamera idle
   schlägt kamera unavailable), Kamera 500/Stream/entity_picture,
   Charlies-S1-Entitätsmuster, Diagnose in Einstellungen.
   Nur Mocks, kein echter Token/Drucker. */
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const disc = require('../src/lib/ha-discovery');
const controls = require('../src/lib/ha-controls');
const haStatus = require('../src/lib/ha-status');
const { HaClient, formatDiagnosis } = require('../src/lib/ha');
const S = (entity_id, state, attributes = {}) =>
  ({ entity_id, state, attributes });
const TOKEN = 'test-token-darf-nie-auftauchen';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from('bild'), Buffer.from([0xff, 0xd9])]);

const CHARLIE_STATES = [
  S('sensor.charlies_s1_aktueller_status', 'idle',
    { friendly_name: 'Mein S1 Aktueller Status' }),
  S('sensor.charlies_s1_betttemperatur', '23.5',
    { friendly_name: 'Mein S1 Betttemperatur',
      unit_of_measurement: '°C' }),
  S('sensor.charlies_s1_duesentemperatur', '24',
    { friendly_name: 'Mein S1 Düsentemperatur',
      unit_of_measurement: '°C' }),
  S('number.charlies_s1_bett_einstellen', '85',
    { friendly_name: 'Mein S1 Bett einstellen', min: 0, max: 110 }),
  S('number.charlies_s1_duese_einstellen', '250',
    { friendly_name: 'Mein S1 Düse einstellen', min: 0, max: 320 }),
  S('camera.charlies_s1_cloud_kamera', 'idle',
    { friendly_name: 'Mein S1 Cloud Kamera',
      entity_picture: '/api/camera_proxy/' +
        'camera.charlies_s1_cloud_kamera?token=signiert-geheim' }),
  S('camera.charlies_s1_kamera', 'unavailable',
    { friendly_name: 'Mein S1 Kamera' }),
  S('camera.kueche', 'idle', { friendly_name: 'Küche' }),
  S('sensor.charlies_s1_ace_fach_1', 'PETG',
    { friendly_name: 'Mein S1 ACE Fach 1',
      filament_type: 'PETG' }),
  S('sensor.charlies_s1_ace_fach_2', 'PLA',
    { friendly_name: 'Mein S1 ACE Fach 2' }),
  S('camera.kobra_3_v2', 'idle', { friendly_name: 'Kobra 3 V2' }),
  S('sensor.kobra_3_v2_status', 'idle',
    { friendly_name: 'Kobra 3 V2 Status' })
];
const REGISTRIES = {
  configEntries: [{ entry_id: 'entry-1', domain: 'anycubic',
    title: 'Anycubic' }],
  devices: [
    { id: 'dev-s1', name: 'Mein S1', model: 'Kobra S1 Combo',
      manufacturer: 'Anycubic', config_entries: ['entry-1'],
      identifiers: [['anycubic', 'printer-s1']] },
    { id: 'dev-ace-s1', name: 'ACE Pro Mein S1',
      model: 'ACE Pro', manufacturer: 'Anycubic',
      config_entries: ['entry-1'], via_device_id: 'dev-s1',
      identifiers: [['anycubic', 'ace-s1']] },
    { id: 'dev-k3', name: 'Kobra 3 V2', model: 'Kobra 3 V2',
      manufacturer: 'Anycubic', config_entries: ['entry-1'],
      identifiers: [['anycubic', 'printer-k3']] }
  ],
  entities: [
    { entity_id: 'camera.charlies_s1_cloud_kamera',
      platform: 'anycubic', device_id: 'dev-s1',
      config_entry_id: 'entry-1' },
    { entity_id: 'sensor.charlies_s1_ace_fach_1',
      platform: 'anycubic', device_id: 'dev-ace-s1',
      config_entry_id: 'entry-1' },
    { entity_id: 'camera.kobra_3_v2', platform: 'anycubic',
      device_id: 'dev-k3', config_entry_id: 'entry-1' }
  ]
};
const SERVICES = [{ domain: 'anycubic', services: {
  print_and_upload_save_in_cloud: {
    response: { optional: true },
    fields: {
      config_entry: { required: true },
      printer_id: { required: true, selector: { select: { options: [
        { value: 'printer-s1', label: 'Mein Drucker' },
        { value: 'printer-k3', label: 'Anderer Drucker' }] } } },
      device_id: { required: true, selector: { device: {} } },
      uploaded_gcode_file: { required: true },
      file_name: { required: true },
      file_content: { required: false }
    } }
} }];

function serve(handler) {
  return new Promise(resolve => {
    const srv = http.createServer(handler);
    srv.listen(0, '127.0.0.1', () =>
      resolve({ srv, base: 'http://127.0.0.1:' + srv.address().port }));
  });
}

(async () => {
  /* 1) S1 ausgewählt: ACE macht device_id nicht mehrdeutig,
        K3 erzeugt keine Mehrdeutigkeit, IDs eindeutig je Drucker */
  {
    const d = disc.discoverFromData({
      states: CHARLIE_STATES, services: SERVICES,
      registries: REGISTRIES,
      selectedPrinterKey: 'kobra-s1',
      selectedPrinterLabel: 'Kobra S1 Combo' });
    const s1 = d.printers['kobra-s1'];
    assert.strictEqual(s1.label, 'Kobra S1 Combo');
    assert.strictEqual(s1.configEntry, 'entry-1');
    assert.strictEqual(s1.printerId, 'printer-s1');
    assert.strictEqual(s1.deviceId, 'dev-s1',
      'ACE-Gerät ist nicht die Drucker-device_id');
    assert.deepStrictEqual(s1.candidates, {});
    assert.strictEqual(d.printers['kobra-3'].deviceId, 'dev-k3');
    assert.ok(!d.notes.some(n => /Kobra 3/.test(n)),
      'keine K3-Mehrdeutigkeit für ausgewählten S1: ' + d.notes);
    assert.strictEqual(d.selectedPrinterKey, 'kobra-s1');
    /* uploaded_gcode_file = file_id aus Upload, kein Dateiname */
    const built = disc.buildPrintAndUploadData(d.service, s1,
      { name: 'C:\\Druck\\test.gcode', content: 'G28\n',
        uploaded: true, uploadResponse: { file_id: 'file-1' } });
    assert.strictEqual(built.ok, true, JSON.stringify(built));
    assert.strictEqual(built.data.uploaded_gcode_file, 'file-1');
    assert.strictEqual(built.needsUpload, false);
  }

  /* 2) Ausschluss: generisches S1-Gerät + bekannter K3-Wert aus
        vollständiger Liste -> eindeutig für ausgewählten S1 */
  {
    const d = disc.discoverFromData({
      selectedPrinterKey: 'kobra-s1',
      states: [S('camera.charlies_s1_cloud_kamera', 'idle',
          { friendly_name: 'Mein S1 Cloud Kamera' }),
        S('camera.kobra_3_v2', 'idle')],
      registries: { devices: [
        { id: 'dev-unbekannt', name: 'Anycubic Drucker',
          model: 'Anycubic', manufacturer: 'Anycubic',
          config_entries: ['entry-1'],
          identifiers: [['anycubic', 'printer-s1']] },
        { id: 'dev-k3', name: 'Kobra 3 V2', model: 'Kobra 3 V2',
          manufacturer: 'Anycubic', config_entries: ['entry-1'],
          identifiers: [['anycubic', 'printer-k3']] }],
        entities: [{ entity_id: 'camera.kobra_3_v2',
          platform: 'anycubic', device_id: 'dev-k3',
          config_entry_id: 'entry-1' }] },
      services: SERVICES });
    const s1 = d.printers['kobra-s1'];
    assert.strictEqual(s1.printerId, 'printer-s1');
    assert.strictEqual(s1.deviceId, 'dev-unbekannt');
    assert.strictEqual(s1.configEntry, 'entry-1',
      'geteilter config_entry auch für S1');
    assert.ok(/Ausschluss/.test(s1.sources.printerId));
    assert.deepStrictEqual(s1.candidates, {});
  }

  /* 3) Wirklich mehrdeutig innerhalb S1: Kandidaten mit Namen,
        Auswahl speichern, Auswahl überlebt Merge, falscher
        Kandidat wird abgelehnt */
  {
    const d = disc.discoverFromData({
      selectedPrinterKey: 'kobra-s1',
      states: [S('camera.charlies_s1_cloud_kamera', 'idle',
        { friendly_name: 'Mein S1 Cloud Kamera' })],
      registries: { entities: [
        { entity_id: 'camera.charlies_s1_cloud_kamera',
          platform: 'anycubic', device_id: 'dev-a',
          config_entry_id: 'entry-1' },
        { entity_id: 'sensor.charlies_s1_status',
          platform: 'anycubic', device_id: 'dev-b',
          config_entry_id: 'entry-1' }] } });
    const s1 = d.printers['kobra-s1'];
    assert.strictEqual(s1.deviceId, null, 'nicht geraten');
    assert.strictEqual(s1.candidates.deviceId.length, 2);
    assert.ok(s1.candidates.deviceId.every(c => c.label &&
      c.source), 'Kandidaten mit verständlichem Namen/Quelle');
    let saved = disc.mergeDiscovery(null, d);
    assert.throws(() => disc.saveChoice(
      saved, 'kobra-s1', 'deviceId', 'dev-k3'), /Kandidaten/);
    saved = disc.saveChoice(saved, 'kobra-s1', 'deviceId', 'dev-b');
    assert.strictEqual(
      disc.effectivePrinter(saved.printers['kobra-s1']).deviceId,
      'dev-b');
    saved = disc.mergeDiscovery(saved,
      disc.discoverFromData({ states: [] }));
    assert.strictEqual(
      disc.effectivePrinter(saved.printers['kobra-s1']).deviceId,
      'dev-b', 'Auswahl bleibt gespeichert');
    assert.strictEqual(saved.selectedPrinterKey, 'kobra-s1');
    const diag = disc.formatDiscoveryDiagnosis(saved).join('\n');
    assert.ok(/Auswahl-Assistenten gewählt, gespeichert/.test(diag));
  }

  /* 4) uploaded_gcode_file: Start-Aktion vor Upload nicht als
        fehlende Start-Angabe, nach Upload aus Antwort */
  {
    const svc = { domain: 'anycubic', name: 'start_print',
      kind: 'start', target: [],
      fields: [{ name: 'printer_id', required: true },
        { name: 'device_id', required: true },
        { name: 'uploaded_gcode_file', required: true }] };
    const printer = { configEntry: 'entry-1',
      printerId: 'printer-s1', deviceId: 'dev-s1' };
    const before = disc.buildPrintAndUploadData(svc, printer,
      { name: 'a.gcode', phase: 'before-upload' });
    assert.strictEqual(before.needsUpload, true);
    assert.ok(!before.missing.some(m =>
      /uploaded_gcode_file/.test(m) && /fehlt|eintragen/.test(m) &&
      !/kommt aus/.test(m)), JSON.stringify(before.missing));
    assert.ok(before.pendingUpload.length,
      'Upload als Schritt, nicht als fehlende Angabe');
    const after = disc.buildPrintAndUploadData(svc, printer,
      { name: 'a.gcode', uploaded: true,
        uploadResponse: { service_response:
          { file_id: 'file-a1' } } });
    assert.strictEqual(after.ok, true);
    assert.strictEqual(after.data.uploaded_gcode_file, 'file-a1');
    assert.strictEqual(disc.extractUploadedGcodeFile(
      { changed_states: [], service_response:
        { file_name: 'x.gcode' } }, 'y.gcode'), null,
      'Dateiname ist keine file_id');
  }

  /* 5) Charlies-S1-Muster: Status/Bett-Ist/Düse-Ist, Soll
        einstellen, cloud_kamera idle, ACE Fach PETG, Küche raus */
  {
    const a = haStatus.analyzePrinters(CHARLIE_STATES, {});
    const s1 = a.printers.find(p => p.key === 'kobra-s1');
    assert.ok(s1, 'Mein S1 erkannt');
    assert.strictEqual(s1.statusLabel, 'Bereit');
    assert.strictEqual(s1.sources.status.entity,
      'sensor.charlies_s1_aktueller_status');
    assert.strictEqual(s1.temps.bed, 23.5);
    assert.strictEqual(s1.sources.bed.entity,
      'sensor.charlies_s1_betttemperatur');
    assert.strictEqual(s1.temps.nozzle, 24);
    assert.strictEqual(s1.sources.camera.entity,
      'camera.charlies_s1_cloud_kamera',
      'cloud_kamera idle statt kamera unavailable');
    assert.ok(!JSON.stringify(a).includes('camera.kueche'),
      'Küchenkamera nirgends zugeordnet');
    assert.strictEqual(haStatus.isRelevantEntity(
      S('camera.kueche', 'idle', { friendly_name: 'Küche' })), false);

    const d = disc.discoverFromData({
      states: CHARLIE_STATES, services: SERVICES,
      registries: REGISTRIES, selectedPrinterKey: 'kobra-s1' });
    const c = controls.analyzeControls({
      states: CHARLIE_STATES, services: SERVICES,
      registries: REGISTRIES, printers: d.printers,
      selectedPrinterKey: 'kobra-s1' });
    const s1c = c.controls['kobra-s1'];
    assert.strictEqual(s1c.camera,
      'camera.charlies_s1_cloud_kamera');
    assert.strictEqual(s1c.heat.bed.entity,
      'number.charlies_s1_bett_einstellen');
    assert.strictEqual(s1c.heat.nozzle.entity,
      'number.charlies_s1_duese_einstellen');
    assert.deepStrictEqual(
      s1c.aceSlots.map(x => [x.slot, x.material]),
      [[1, 'PETG'], [2, 'PLA']]);
    const kitchen = c.allCameras.find(x =>
      x.entity === 'camera.kueche');
    assert.strictEqual(kitchen.printerKey, null);
    assert.ok(/nie automatisch/.test(kitchen.reason));

    /* Vorheizen nur mit Bestätigung, Grenzen, Abkühlen */
    assert.throws(() => controls.buildHeatCalls(
      s1c, d.printers['kobra-s1'], 'both',
      { nozzle: 250, bed: 85 }, false), /bestätigen/);
    assert.throws(() => controls.buildHeatCalls(
      s1c, d.printers['kobra-s1'], 'nozzle',
      { nozzle: 400 }, true), /zwischen 150 und 320/);
    assert.strictEqual(controls.buildHeatCalls(
      s1c, d.printers['kobra-s1'], 'bed',
      { bed: 115 }, true).calls[0].data.value, 110,
      'Bett über Entitäts-Max wird geclampt statt 400');
    const heat = controls.buildHeatCalls(
      s1c, d.printers['kobra-s1'], 'both',
      { nozzle: 250, bed: 85 }, true);
    /* Bett zuerst (85 °C PETG), dann Düse: ein Bett-Fehler
       darf die Düse nicht allein heizen lassen. */
    assert.deepStrictEqual(heat.calls.map(x =>
      [x.domain, x.service, x.data.entity_id, x.data.value]), [
      ['number', 'set_value',
        'number.charlies_s1_bett_einstellen', 85],
      ['number', 'set_value',
        'number.charlies_s1_duese_einstellen', 250]]);
    const cool = controls.buildHeatCalls(
      s1c, d.printers['kobra-s1'], 'cooldown', {}, false);
    assert.ok(cool.calls.every(x => x.data.value === 0));
    /* Keine Heiz-Aktion = ehrlich */
    assert.throws(() => controls.buildHeatCalls(
      { key: 'kobra-s1', label: 'Kobra S1 Combo',
        heat: {}, cameras: [] },
      {}, 'both', { nozzle: 250, bed: 85 }, true),
      /Bett-Ziel nicht gesetzt/);
  }

  /* 5b) Vorheizen Düse+Bett (Nutzer): betttemperatur_
        einstellen nutzen, Bett-Ziel 85 °C PETG, Ziel/Ist-
        Rückmeldung, Fehler wenn Bett nicht gesetzt */
  {
    const heatStates = [
      S('number.charlies_s1_bett_einstellen', '0',
        { friendly_name: 'Mein S1 Bett einstellen',
          min: 0, max: 110 }),
      S('number.charlies_s1_betttemperatur_einstellen', '0',
        { friendly_name: 'Mein S1 Betttemperatur einstellen',
          min: 0, max: 110 }),
      S('number.charlies_s1_duesentemperatur_einstellen', '0',
        { friendly_name: 'Mein S1 Düsentemperatur einstellen',
          min: 0, max: 320 }),
      S('sensor.charlies_s1_betttemperatur', '23.5',
        { friendly_name: 'Mein S1 Betttemperatur' }),
      S('sensor.charlies_s1_duesentemperatur', '24',
        { friendly_name: 'Mein S1 Düsentemperatur' })];
    const c = controls.analyzeControls({
      states: heatStates,
      printers: { 'kobra-s1': { key: 'kobra-s1',
        label: 'Kobra S1 Combo' } },
      selectedPrinterKey: 'kobra-s1' });
    const s1c = c.controls['kobra-s1'];
    assert.strictEqual(s1c.heat.bed.entity,
      'number.charlies_s1_betttemperatur_einstellen',
      'exakte Bett-Ziel-Entität schlägt bett_einstellen');
    assert.strictEqual(s1c.heat.nozzle.entity,
      'number.charlies_s1_duesentemperatur_einstellen');
    assert.strictEqual(s1c.heat.actual.bed.value, 23.5);
    assert.strictEqual(s1c.heat.actual.nozzle.value, 24);
    const built = controls.buildHeatCalls(s1c, {},
      'both', { nozzle: 250, bed: 85 }, true);
    assert.deepStrictEqual(built.calls.map(x =>
      [x.role, x.data.entity_id, x.data.value]), [
      ['bed', 'number.charlies_s1_betttemperatur_einstellen', 85],
      ['nozzle',
        'number.charlies_s1_duesentemperatur_einstellen', 250]],
      'Vorheizen setzt Bett 85 und Düse 250, Bett zuerst');
    /* Ziel/Ist-Rücklesen: gesetzt = ok mit Ziel/Ist-Zeilen */
    const after = [
      S('number.charlies_s1_betttemperatur_einstellen', '85',
        { friendly_name: 'Mein S1 Betttemperatur einstellen' }),
      S('number.charlies_s1_duesentemperatur_einstellen', '250',
        { friendly_name: 'Mein S1 Düsentemperatur einstellen' }),
      S('sensor.charlies_s1_betttemperatur', '23.5',
        { friendly_name: 'Mein S1 Betttemperatur' }),
      S('sensor.charlies_s1_duesentemperatur', '24',
        { friendly_name: 'Mein S1 Düsentemperatur' })];
    const fb = controls.verifyHeatReadback(
      s1c, built.wanted, after);
    assert.strictEqual(fb.ok, true, fb.failures.join('|'));
    assert.ok(fb.lines.some(l =>
      /Bett Ziel 85 °C.*eingestellt: 85 °C.*Ist 23,5 °C/.test(l)),
      fb.lines.join('|'));
    assert.ok(fb.lines.some(l =>
      /Düse Ziel 250 °C.*Ist 24 °C/.test(l)), fb.lines.join('|'));
    /* Bett steht nicht in HA = Fehler, kein Teil-Erfolg */
    const notSet = after.map(x =>
      x.entity_id.includes('betttemperatur_einstellen')
        ? { ...x, state: '0' } : x);
    const fbBad = controls.verifyHeatReadback(
      s1c, built.wanted, notSet);
    assert.strictEqual(fbBad.ok, false);
    assert.ok(/Bett-Ziel nicht gesetzt: Ziel 85 °C.*meldet.*0 °C/
      .test(fbBad.failures.join('|')), fbBad.failures.join('|'));

    /* Generische number.betttemperatur_einstellen ohne
       Drucker-Präfix: einziger Kandidat + K3 hat eigenes
       Bett -> ausgewählter S1. Braucht K3 sie auch, wird
       nicht geraten und Vorheizen meldet Bett-Fehler. */
    const genericStates = [
      S('number.charlies_s1_duesentemperatur_einstellen', '0',
        { friendly_name: 'Mein S1 Düsentemperatur einstellen',
          min: 0, max: 320 }),
      S('number.betttemperatur_einstellen', '0',
        { friendly_name: 'Betttemperatur einstellen',
          min: 0, max: 110 }),
      S('number.kobra_3_v2_betttemperatur_einstellen', '0',
        { friendly_name: 'Kobra 3 V2 Betttemperatur einstellen',
          min: 0, max: 110 })];
    const printers2 = {
      'kobra-s1': { key: 'kobra-s1', label: 'Kobra S1 Combo' },
      'kobra-3': { key: 'kobra-3', label: 'Kobra 3 V2' } };
    const cg = controls.analyzeControls({
      states: genericStates, printers: printers2,
      selectedPrinterKey: 'kobra-s1' });
    assert.strictEqual(cg.controls['kobra-s1'].heat.bed.entity,
      'number.betttemperatur_einstellen',
      'generische Bett-Entität eindeutig zugeordnet');
    const cgAmb = controls.analyzeControls({
      states: genericStates.slice(0, 2), printers: printers2,
      selectedPrinterKey: 'kobra-s1' });
    assert.strictEqual(cgAmb.controls['kobra-s1'].heat.bed, null,
      'mehrdeutige generische Bett-Entität nicht geraten');
    assert.throws(() => controls.buildHeatCalls(
      cgAmb.controls['kobra-s1'], {}, 'both',
      { nozzle: 250, bed: 85 }, true),
      /Bett-Ziel nicht gesetzt.*betttemperatur_einstellen.*nichts gesendet/s);

    /* Nur Düse + Vorheiz-Button: „Beide“ ist Fehler, der
       Button setzt kein Bett-Ziel 85 °C. */
    assert.throws(() => controls.buildHeatCalls(
      { key: 'kobra-s1', label: 'Kobra S1 Combo',
        heat: { nozzle: s1c.heat.nozzle, bed: null,
          preheatButton: { entity: 'button.vorheizen',
            label: 'Vorheizen', domain: 'button', role: 'both' },
          service: null, actual: {} } },
      {}, 'both', { nozzle: 250, bed: 85 }, true),
      /Bett-Ziel nicht gesetzt/);
    /* HA-Aktion nur mit Düsen-Feld deckt Bett nicht ab. */
    assert.throws(() => controls.buildHeatCalls(
      { key: 'kobra-s1', label: 'Kobra S1 Combo',
        heat: { nozzle: s1c.heat.nozzle, bed: null,
          preheatButton: null, actual: {},
          service: { domain: 'anycubic', name: 'preheat',
            target: [],
            fields: [{ name: 'nozzle_temp', required: true }] } } },
      {}, 'both', { nozzle: 250, bed: 85 }, true),
      /Bett-Ziel nicht gesetzt.*kein Bett-Temperaturfeld/);

    /* Mock-HA: beide set_value-Aufrufe in Reihenfolge
       senden, danach Ziel/Ist zurücklesen. */
    const posts = [];
    const { srv, base } = await serve((req, res) => {
      let body = '';
      req.on('data', ch => body += ch);
      req.on('end', () => {
        if (req.method === 'POST') {
          posts.push(req.url + ' ' + body);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end('[]');
        }
        if (req.url === '/api/states') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(after));
        }
        res.writeHead(404); res.end('{}');
      });
    });
    try {
      const ha = new HaClient(base, TOKEN,
        { timeouts: { gesamtMs: 5000 } });
      for (const call of built.calls)
        await ha.service(call.domain, call.service, call.data);
      assert.strictEqual(posts.length, 2);
      assert.ok(posts[0].includes(
        'number.charlies_s1_betttemperatur_einstellen') &&
        posts[0].includes('"value":85'),
        'Bett 85 zuerst gesendet: ' + posts[0]);
      assert.ok(posts[1].includes(
        'number.charlies_s1_duesentemperatur_einstellen') &&
        posts[1].includes('"value":250'),
        'Düse 250 danach gesendet: ' + posts[1]);
      const states = await ha.states();
      const check = controls.verifyHeatReadback(
        s1c, built.wanted, states);
      assert.strictEqual(check.ok, true, check.failures.join('|'));
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 6) Kamera Mock: Erfolg, 500 -> Stream, 500 -> entity_picture,
        500 überall deutsch + erneut laden, Timeout, falsche
        Kamera (404), entity_picture-Fremd-URL abgelehnt */
  {
    const calls = [];
    const { srv, base } = await serve((req, res) => {
      calls.push(req.url);
      if (req.url.startsWith('/api/camera_proxy_stream/')) {
        res.writeHead(200, { 'Content-Type':
          'multipart/x-mixed-replace; boundary=frame' });
        return res.end(Buffer.concat([
          Buffer.from('--frame\r\nContent-Type: image/jpeg\r\n\r\n'),
          JPEG, Buffer.from('\r\n--frame--\r\n')]));
      }
      if (req.url.includes('token=signiert')) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        return res.end(JPEG);
      }
      res.writeHead(500); res.end('Internal Server Error');
    });
    try {
      const ha = new HaClient(base, TOKEN,
        { timeouts: { kameraMs: 3000 } });
      const img = await ha.camera(
        'camera.charlies_s1_cloud_kamera');
      assert.ok(img.equals(JPEG), '500 Standbild -> Stream-Bild');
      assert.ok(calls.some(u =>
        u.startsWith('/api/camera_proxy_stream/')));
    } finally { srv.closeAllConnections(); srv.close(); }
  }
  {
    const { srv, base } = await serve((req, res) => {
      if (req.url.includes('token=signiert')) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        return res.end(JPEG);
      }
      res.writeHead(500); res.end('Internal Server Error');
    });
    try {
      const ha = new HaClient(base, TOKEN,
        { timeouts: { kameraMs: 3000 } });
      const img = await ha.camera(
        'camera.charlies_s1_cloud_kamera',
        { entityPicture: '/api/camera_proxy/' +
            'camera.charlies_s1_cloud_kamera?token=signiert' });
      assert.ok(img.equals(JPEG), '500 -> entity_picture-Bild');
      /* Fremd-URL wird nie geholt */
      await assert.rejects(ha.camera(
        'camera.charlies_s1_cloud_kamera',
        { entityPicture: 'https://example.invalid/bild.jpg' }),
        e => /internen Fehler \(HTTP 500\)/.test(e.message) &&
          /Kamera erneut laden/.test(e.message) &&
          /Standbild/.test(e.message));
      const fallbacks = HaClient.cameraFallbacks(CHARLIE_STATES);
      assert.ok(fallbacks['camera.charlies_s1_cloud_kamera']
        .includes('token=signiert-geheim'));
      assert.deepStrictEqual(HaClient.cameraFallbacks([
        S('camera.x', 'idle',
          { entity_picture: 'https://example.invalid/x.jpg' })]),
        {}, 'Fremd-entity_picture verworfen');
    } finally { srv.closeAllConnections(); srv.close(); }
  }
  {
    const { srv, base } = await serve((req, res) => {
      if (req.url.includes('camera.kueche')) {
        res.writeHead(404); return res.end('{}');
      }
      /* hängt: Timeout muss greifen, kein Endlos-Laden */
    });
    try {
      const ha = new HaClient(base, TOKEN,
        { timeouts: { kameraMs: 400 } });
      const started = Date.now();
      await assert.rejects(
        ha.camera('camera.charlies_s1_cloud_kamera'),
        e => e.code === 'timeout' &&
          /Kamera erneut laden/.test(e.message));
      assert.ok(Date.now() - started < 3000, 'harte Frist');
      await assert.rejects(ha.camera('camera.kueche'),
        e => /gibt es in Home Assistant nicht/.test(e.message));
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 7) Mock-HA komplett über HaClient: Discovery+Controls+
        Diagnose ohne Token/signierte URL, Küche ausgeschlossen */
  {
    const { srv, base } = await serve((req, res) => {
      if (req.headers.authorization !== 'Bearer ' + TOKEN) {
        res.writeHead(401); return res.end('{}');
      }
      if (req.url === '/api/') return res.end('{"message":"ok"}');
      if (req.url === '/api/states')
        return res.end(JSON.stringify(CHARLIE_STATES));
      if (req.url === '/api/services')
        return res.end(JSON.stringify(SERVICES));
      res.writeHead(404); res.end('{}');
    });
    try {
      const ha = new HaClient(base, TOKEN, {
        timeouts: { gesamtMs: 5000 },
        selectedPrinterKey: 'kobra-s1',
        selectedPrinterLabel: 'Kobra S1 Combo',
        registryImpl: async () => REGISTRIES });
      const ps = await ha.printerStatus({});
      assert.strictEqual(ps.discovery.printers['kobra-s1'].deviceId,
        'dev-s1');
      assert.strictEqual(
        ps.discovery.controls['kobra-s1'].camera,
        'camera.charlies_s1_cloud_kamera');
      assert.ok(ps.cameraFallbacks[
        'camera.charlies_s1_cloud_kamera']);
      const saved = disc.mergeDiscovery(null, ps.discovery);
      assert.ok(!JSON.stringify(saved).includes('signiert-geheim'),
        'signierte entity_picture-URL nie gespeichert');
      assert.ok(!JSON.stringify(saved).includes(TOKEN));
      const d = await HaClient.diagnose(base, TOKEN, {
        timeouts: { gesamtMs: 5000 },
        selectedPrinterKey: 'kobra-s1',
        registryImpl: async () => REGISTRIES });
      const text = formatDiagnosis(d,
        disc.mergeDiscovery(null, d.discovery));
      for (const must of ['Kobra S1 Combo (ausgewählt',
          'Drucker-Menü (Kamera/Vorheizen)',
          'Mein S1 Cloud Kamera',
          'ACE: Fach 1 PETG',
          'Nicht automatisch genommene Kameras: Küche'])
        assert.ok(text.includes(must), 'Diagnose fehlt: ' + must);
      assert.ok(!text.includes(TOKEN));
      assert.ok(!text.includes('signiert-geheim'));
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 8) UI-Verdrahtung: Normalweg einfach, Diagnose in
        Einstellungen, Kamera/Heizen/Auswahl gespeichert */
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(
    path.join(root, 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const preload = fs.readFileSync(
    path.join(root, 'src/preload.js'), 'utf8');
  for (const s of ['Drucker wählen', 'Vorheizen / Abkühlen',
      'Ich bin am Drucker, Bett ist frei',
      'Einstellungen → Diagnose', 'renderSettingsHaDiagnose',
      'settings-diagnose', 'haSavePrinterCamera',
      'haSaveDiscoveryChoice', 'Kamera erneut laden',
      'letztes Bild, Cache', 'ACE:',
      'Status wird automatisch geladen',
      'Vorheizen: Düse + Bett', 'PETG: Bett-Ziel 85 °C',
      'betttemperatur_einstellen', 'Aktuell:'])
    assert.ok(app.includes(s), 'Renderer fehlt: ' + s);
  /* Technische Listen nicht im Drucker-Template: HA-Karte mit
     Token/Entitäten steht nur in Einstellungen → Diagnose. */
  const printerTpl = app.slice(
    app.indexOf('v.innerHTML = `<h1 id="printer-status">'),
    app.indexOf('const collect = () => {',
      app.indexOf('v.innerHTML = `<h1 id="printer-status">')));
  for (const bad of ['set-ha-token', 'Entitäten zuordnen',
      'ha-discovery', 'Long-Lived Token'])
    assert.ok(!printerTpl.includes(bad),
      'Technik im Normalweg: ' + bad);
  for (const s of ["H('ha:heat'", "H('ha:saveDiscoveryChoice'",
      "H('ha:savePrinterCamera'", "H('ha:selectDiscoveryPrinter'",
      'haCameraPictures', 'captureCameraFallbacks',
      'gehört nicht zum ausgewählten', 'Bett-Ziel nicht gesetzt',
      'verifyHeatReadback', 'Vorheizen gesetzt'])
    assert.ok(main.includes(s), 'Main fehlt: ' + s);
  for (const s of ['haHeat', 'haSaveDiscoveryChoice',
      'haSavePrinterCamera', 'haSelectDiscoveryPrinter'])
    assert.ok(preload.includes(s), 'Preload fehlt: ' + s);
  const pkg = JSON.parse(fs.readFileSync(
    path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '1.8.15');
  assert.ok(pkg.scripts.test.includes(
    'test-ha-controls-camera.js'));

  console.log('HA-Controls/Kamera OK: S1 verbindlich, ACE/K3 ' +
    'keine Mehrdeutigkeit, Auswahl gespeichert, ' +
    'Vorheizen Düse+Bett 85 °C PETG mit Ziel/Ist + Bett-Fehler, ' +
    'uploaded_gcode_file, cloud_kamera, ' +
    'Küche ausgeschlossen, 500/Stream/entity_picture/Timeout, ' +
    'Diagnose in Einstellungen');
})().catch(e => { console.error(e); process.exit(1); });
