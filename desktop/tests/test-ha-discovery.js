'use strict';
/* HA-Discovery 1.8.7: config_entry/printer_id/device_id automatisch
   aus States (rekursiv), /api/services (Optionen/default/example)
   und WebSocket-Registry. Mehrdeutig = nicht geraten, device_id
   nie aus printer_id kopiert, manuell nur Fallback und gewinnt.
   Nur Mock-HA (HTTP + WebSocket), kein echter Token/Drucker. */
const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const disc = require('../src/lib/ha-discovery');
const { HaClient, formatDiagnosis } = require('../src/lib/ha');
const haTest = require('../src/lib/ha-testprint');
const S = (entity_id, state, attributes = {}) =>
  ({ entity_id, state, attributes });
const TOKEN = 'test-token-darf-nie-auftauchen';

const SERVICES = [{
  domain: 'anycubic',
  services: {
    print_and_upload_save_in_cloud: {
      name: 'Print and upload',
      fields: {
        config_entry: { required: true, selector: { select: {
          options: [{ value: 'entry-aaa', label: 'Anycubic Konto' }] } } },
        printer_id: { required: true, selector: { select: { options: [
          { value: 'printer-s1-111', label: 'Kobra S1 Combo' },
          { value: 'printer-k3-222', label: 'Kobra 3 V2' }] } } },
        device_id: { required: true, selector: { device: {} } },
        file_name: { required: true, selector: { text: {} } },
        file_content: { required: false, selector: { text: {} } },
        slot: { required: false, default: 1, selector: { number: {} } }
      }
    }
  }
}];
const REGISTRIES = {
  configEntries: [{ entry_id: 'entry-aaa', domain: 'anycubic',
    title: 'Anycubic' }],
  devices: [
    { id: 'ha-device-s1', name: 'Kobra S1 Combo', model: 'Kobra S1',
      manufacturer: 'Anycubic', config_entries: ['entry-aaa'],
      identifiers: [['anycubic', 'printer-s1-111']] },
    { id: 'ha-device-k3', name: 'Kobra 3 V2', model: 'Kobra 3 V2',
      manufacturer: 'Anycubic', config_entries: ['entry-aaa'],
      identifiers: [['anycubic', 'printer-k3-222']] }
  ],
  entities: [
    { entity_id: 'camera.kobra_s1_combo', platform: 'anycubic',
      device_id: 'ha-device-s1', config_entry_id: 'entry-aaa' },
    { entity_id: 'sensor.kobra_3_v2_status', platform: 'anycubic',
      device_id: 'ha-device-k3', config_entry_id: 'entry-aaa' }
  ]
};
const STATES = [
  S('camera.kobra_s1_combo', 'idle', {
    friendly_name: 'Kobra S1 Combo', print_status: 'idle',
    printer: { id: 'printer-s1-111' },
    config_entry: { id: 'entry-aaa' } }),
  S('sensor.kobra_3_v2_status', 'idle', {
    friendly_name: 'Kobra 3 V2 Status', printer_id: 'printer-k3-222',
    nested: { deep: { device_id: 'ha-device-k3' } } })
];

/* --- Mock-WebSocket-Server (HA-Registry-Protokoll) --- */
function wsSend(socket, obj) {
  const data = Buffer.from(JSON.stringify(obj), 'utf8');
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x81, data.length]);
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  }
  socket.write(Buffer.concat([header, data]));
}
function attachRegistry(srv, { authOk = true, commands = [] } = {}) {
  srv.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1')
      .update(req.headers['sec-websocket-key'] +
        '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    let buf = Buffer.alloc(0);
    wsSend(socket, { type: 'auth_required', ha_version: '2026.1' });
    socket.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (buf.length < 2) return;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { len = buf.readUInt16BE(off); off += 2; }
        const masked = !!(buf[1] & 0x80);
        const mask = masked ? buf.subarray(off, off + 4) : null;
        if (masked) off += 4;
        if (buf.length < off + len) return;
        const payload = Buffer.from(buf.subarray(off, off + len));
        if (mask) for (let i = 0; i < payload.length; i++)
          payload[i] ^= mask[i % 4];
        buf = buf.subarray(off + len);
        let msg;
        try { msg = JSON.parse(payload.toString('utf8')); }
        catch { continue; }
        if (msg.type === 'auth') {
          assert.strictEqual(msg.access_token, TOKEN,
            'Token nur im WS-Auth-Frame');
          wsSend(socket, authOk ? { type: 'auth_ok' }
            : { type: 'auth_invalid', message: 'Invalid' });
        } else if (msg.id) {
          commands.push(msg.type);
          const result = {
            'config_entries/get': REGISTRIES.configEntries,
            'config/device_registry/list': REGISTRIES.devices,
            'config/entity_registry/list': REGISTRIES.entities
          }[msg.type];
          wsSend(socket, result
            ? { id: msg.id, type: 'result', success: true, result }
            : { id: msg.id, type: 'result', success: false,
                error: { code: 'unknown_command' } });
        }
      }
    });
    socket.on('error', () => {});
  });
}
function serveHa({ authOk = true, commands = [], calls = [] } = {}) {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      calls.push(req.method + ' ' + req.url);
      if (req.headers.authorization !== 'Bearer ' + TOKEN) {
        res.writeHead(401); return res.end('{}');
      }
      if (req.url === '/api/') return res.end('{"message":"ok"}');
      if (req.url === '/api/states')
        return res.end(JSON.stringify(STATES));
      if (req.url === '/api/services')
        return res.end(JSON.stringify(SERVICES));
      res.writeHead(404); res.end('{}');
    });
    attachRegistry(srv, { authOk, commands });
    srv.listen(0, '127.0.0.1', () =>
      resolve({ srv, base: 'http://127.0.0.1:' + srv.address().port }));
  });
}

(async () => {
  /* 1) Alles zusammen: S1/K3 getrennt, IDs aus Registry/States/
        Service-Optionen, config_entry geteilt, device_id != printer_id */
  {
    const d = disc.discoverFromData(
      { states: STATES, services: SERVICES, registries: REGISTRIES });
    const s1 = d.printers['kobra-s1'], k3 = d.printers['kobra-3'];
    assert.ok(s1 && k3, 'beide Drucker erkannt');
    assert.strictEqual(s1.configEntry, 'entry-aaa');
    assert.strictEqual(k3.configEntry, 'entry-aaa',
      'ein config_entry für beide Drucker');
    assert.strictEqual(s1.printerId, 'printer-s1-111');
    assert.strictEqual(k3.printerId, 'printer-k3-222');
    assert.strictEqual(s1.deviceId, 'ha-device-s1');
    assert.strictEqual(k3.deviceId, 'ha-device-k3');
    assert.notStrictEqual(s1.deviceId, s1.printerId);
    assert.strictEqual(d.service.domain, 'anycubic');
    assert.strictEqual(d.service.name,
      'print_and_upload_save_in_cloud');
    assert.ok(!JSON.stringify(d).includes(TOKEN));
  }

  /* 2) Nur States, rekursiv verschachtelt; fremde device_id
        (Licht) wird nicht übernommen */
  {
    const d = disc.discoverFromData({ states: [
      S('camera.kobra_s1', 'idle', { printer: { id: 'p-s1' },
        device: { id: 'dev-s1' }, config_entry_id: 'entry-1',
        access_token: 'geheim-xyz' }),
      S('light.wohnzimmer', 'on', { device_id: 'licht-device' })
    ] });
    const s1 = d.printers['kobra-s1'];
    assert.strictEqual(s1.printerId, 'p-s1');
    assert.strictEqual(s1.deviceId, 'dev-s1');
    assert.strictEqual(s1.configEntry, 'entry-1');
    assert.ok(!JSON.stringify(d).includes('licht-device'));
    assert.ok(!JSON.stringify(d).includes('geheim-xyz'));
    assert.ok(d.notes.some(n => /print_and_upload/.test(n)),
      'fehlende Aktion als Hinweis');
  }

  /* 3) Service-Optionen ohne Modell bei 2 Druckern = mehrdeutig,
        nicht geraten; default geht, Platzhalter-example nicht */
  {
    const svc = [{ domain: 'anycubic', services: {
      print_and_upload_x: { fields: {
        printer_id: { required: true, selector: { select: {
          options: ['printer-a', 'printer-b'] } } },
        config_entry: { required: true, default: 'entry-default' },
        device_id: { required: true, example: 'your_device_id' }
      } } } }];
    const d = disc.discoverFromData({ states: STATES, services: svc });
    assert.strictEqual(d.printers['kobra-s1'].configEntry, 'entry-aaa',
      'States-Wert schlägt Service-default');
    assert.strictEqual(d.printers['kobra-3'].configEntry,
      'entry-default', 'ein default-config_entry für beide');
    assert.strictEqual(d.printers['kobra-s1'].deviceId, null,
      'Platzhalter-example verworfen');
    assert.strictEqual(d.printers['kobra-3'].deviceId, 'ha-device-k3',
      'device_id aus verschachtelten States-Attributen');
    /* printer_id kommt hier aus States (eindeutig je Drucker),
       die generischen Optionen dürfen sie nicht überschreiben. */
    assert.strictEqual(d.printers['kobra-s1'].printerId,
      'printer-s1-111');
    const onlySvc = disc.discoverFromData({
      states: [S('camera.kobra_s1', 'idle'),
        S('camera.kobra_3_v2', 'idle')], services: svc });
    assert.strictEqual(onlySvc.printers['kobra-s1'].printerId, null);
    assert.strictEqual(onlySvc.printers['kobra-3'].printerId, null);
    assert.ok(onlySvc.notes.some(n =>
      /printer_id gefunden, aber/.test(n)), onlySvc.notes.join('|'));
  }

  /* 4) example als letzte Quelle bei einem Drucker */
  {
    const svc = [{ domain: 'anycubic', services: {
      print_and_upload_x: { fields: {
        printer_id: { required: true, example: 'printer-example-9' }
      } } } }];
    const d = disc.discoverFromData({
      states: [S('camera.kobra_s1', 'idle')], services: svc });
    assert.strictEqual(d.printers['kobra-s1'].printerId,
      'printer-example-9');
    assert.ok(/Beispielwert/.test(
      d.printers['kobra-s1'].sources.printerId));
  }

  /* 5) Mehrdeutigkeit gleiche Priorität = kein Wert + Kandidaten;
        schwächere eindeutige Quelle bestätigt eine Auswahl */
  {
    const amb = disc.discoverFromData({
      states: [S('camera.kobra_s1', 'idle')],
      registries: { entities: [
        { entity_id: 'camera.kobra_s1', platform: 'anycubic',
          device_id: 'dev-1', config_entry_id: 'entry-1' },
        { entity_id: 'sensor.kobra_s1_status', platform: 'anycubic',
          device_id: 'dev-2', config_entry_id: 'entry-1' }
      ] } });
    assert.strictEqual(amb.printers['kobra-s1'].deviceId, null);
    assert.deepStrictEqual(
      amb.printers['kobra-s1'].ambiguous.deviceId.sort(),
      ['dev-1', 'dev-2']);
    assert.ok(amb.notes.some(n => /Auswahl-Assistenten/.test(n)));
    const confirmed = disc.discoverFromData({
      states: [S('camera.kobra_s1', 'idle', { device_id: 'dev-2' })],
      registries: { entities: [
        { entity_id: 'camera.kobra_s1', platform: 'anycubic',
          device_id: 'dev-1', config_entry_id: 'entry-1' },
        { entity_id: 'sensor.kobra_s1_status', platform: 'anycubic',
          device_id: 'dev-2', config_entry_id: 'entry-1' }
      ] } });
    assert.strictEqual(confirmed.printers['kobra-s1'].deviceId, 'dev-2');
  }

  /* 6) device_id == printer_id wird nie kopiert/übernommen */
  {
    const d = disc.discoverFromData({ states: [
      S('camera.kobra_s1', 'idle',
        { printer_id: 'gleich-1', device_id: 'gleich-1' })] });
    assert.strictEqual(d.printers['kobra-s1'].printerId, 'gleich-1');
    assert.strictEqual(d.printers['kobra-s1'].deviceId, null);
    assert.ok(d.notes.some(n => /nicht kopiert/.test(n)));
  }

  /* 7) print_and_upload-Daten: getrennt, nur deklarierte Felder,
        fehlend/unbekannt ehrlich, Target-device_id */
  {
    const d = disc.discoverFromData(
      { states: STATES, services: SERVICES, registries: REGISTRIES });
    const built = disc.buildPrintAndUploadData(
      d.service, d.printers['kobra-s1'],
      { name: 'test.gcode', content: 'G28\n' });
    assert.strictEqual(built.ok, true, JSON.stringify(built));
    assert.strictEqual(built.data.config_entry, 'entry-aaa');
    assert.strictEqual(built.data.printer_id, 'printer-s1-111');
    assert.strictEqual(built.data.device_id, 'ha-device-s1');
    assert.strictEqual(built.data.file_name, 'test.gcode');
    assert.strictEqual(built.data.file_content, 'G28\n');
    assert.ok(!('slot' in built.data),
      'optionales Default-Feld nicht gesendet (Zusatzfeld)');
    const noIds = disc.buildPrintAndUploadData(d.service,
      { key: 'kobra-s1', label: 'Kobra S1' }, { name: 't.gcode' });
    assert.strictEqual(noIds.ok, false);
    assert.ok(noIds.missing.some(m => /device_id/.test(m)));
    assert.ok(!('device_id' in noIds.data),
      'device_id nicht aus printer_id kopiert');
    const equal = disc.buildPrintAndUploadData(d.service,
      { configEntry: 'e', printerId: 'x', deviceId: 'x' },
      { name: 't.gcode', content: 'G28' });
    assert.strictEqual(equal.ok, false);
    assert.ok(!('device_id' in equal.data));
    const targetSvc = { domain: 'anycubic', name: 'print_and_upload_y',
      target: ['device'],
      fields: [{ name: 'printer_id', required: true },
        { name: 'file_path', required: true }] };
    const t = disc.buildPrintAndUploadData(targetSvc,
      { printerId: 'p1', deviceId: 'dev1' }, { name: 't.gcode' });
    assert.strictEqual(t.data.device_id, 'dev1',
      'device_id als Target getrennt');
    assert.strictEqual(t.ok, false);
    assert.ok(t.unknownRequired.some(u => /file_path/.test(u)),
      'HA-Pfad ehrlich als nicht nutzbar');
  }

  /* 8) Merge: manuell gewinnt + bleibt, alte Auto-Werte bleiben
        bei leerer neuer Discovery */
  {
    const d1 = disc.discoverFromData(
      { states: STATES, services: SERVICES, registries: REGISTRIES });
    let saved = disc.mergeDiscovery(null, d1);
    saved.printers['kobra-s1'].manual = { deviceId: 'dev-manuell' };
    const eff = disc.effectivePrinter(saved.printers['kobra-s1']);
    assert.strictEqual(eff.deviceId, 'dev-manuell');
    assert.deepStrictEqual(eff.manualFields, ['deviceId']);
    saved = disc.mergeDiscovery(saved,
      disc.discoverFromData({ states: [], notes: ['Registry weg'] }));
    assert.strictEqual(saved.printers['kobra-s1'].printerId,
      'printer-s1-111', 'alter Wert bleibt');
    assert.strictEqual(
      saved.printers['kobra-s1'].manual.deviceId, 'dev-manuell');
    assert.ok(saved.service, 'Service bleibt gespeichert');
    const lines = disc.formatDiscoveryDiagnosis(saved).join('\n');
    for (const must of ['Kobra S1', 'config_entry: entry-aaa',
        'printer_id: printer-s1-111',
        'device_id: dev-manuell (manuell eingetragen)',
        'HA-Start-Aktion: anycubic.'])
      assert.ok(lines.includes(must), 'Diagnose fehlt: ' + must);
    assert.ok(!lines.includes(TOKEN));
  }

  /* 9) Tore: Service-Start nur mit einer Bestätigung + Datei,
         keine Checkliste */
  {
    assert.ok(haTest.validateServiceStart({}).length >= 5);
    assert.deepStrictEqual(haTest.validateServiceStart({
      connected: true, file: 'x.gcode',
      confirmed: true, printerKey: 'kobra-s1',
      service: { domain: 'anycubic', name: 'print_and_upload_x' }
    }), []);
    const errs = haTest.validateServiceStart({
      connected: true, file: 'x.gcode',
      confirmed: false, printerKey: 'kobra-s1',
      service: {} });
    assert.ok(errs.some(e =>
      /Bett frei, richtiger Drucker, Filament passt/.test(e)));
    assert.ok(!errs.some(e => /Checkliste/.test(e)));
  }

  /* 10) Mock-HA komplett: test/printers/diagnose entdecken mit,
         Registry-Kommandos, kein Token in Ergebnis/Diagnose */
  {
    const commands = [], calls = [];
    const { srv, base } = await serveHa({ commands, calls });
    try {
      const ha = new HaClient(base, TOKEN,
        { timeouts: { gesamtMs: 5000 } });
      const t = await ha.test();
      assert.strictEqual(
        t.discovery.printers['kobra-s1'].deviceId, 'ha-device-s1');
      assert.strictEqual(
        t.discovery.printers['kobra-3'].printerId, 'printer-k3-222');
      const ps = await ha.printerStatus({});
      assert.strictEqual(
        ps.discovery.service.name, 'print_and_upload_save_in_cloud');
      const d = await HaClient.diagnose(base, TOKEN,
        { timeouts: { gesamtMs: 5000 } });
      assert.strictEqual(d.ok, true);
      const text = formatDiagnosis(d);
      for (const must of ['Automatische Erkennung',
          'config_entry: entry-aaa', 'device_id: ha-device-s1',
          'HA-Start-Aktion: anycubic.'])
        assert.ok(text.includes(must), 'Diagnose fehlt: ' + must);
      assert.ok(!text.includes(TOKEN));
      assert.ok(!JSON.stringify(t).includes(TOKEN));
      for (const cmd of ['config_entries/get',
          'config/device_registry/list',
          'config/entity_registry/list'])
        assert.ok(commands.includes(cmd), 'WS-Kommando fehlt: ' + cmd);
      assert.ok(calls.includes('GET /api/services'));
      assert.ok(!calls.some(c => c.startsWith('POST')),
        'Discovery sendet nichts (kein Upload/Start)');
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 11) Registry verweigert (auth_invalid): Status geht trotzdem,
         Hinweis statt Fehler, Werte aus States/Service */
  {
    const { srv, base } = await serveHa({ authOk: false });
    try {
      const ha = new HaClient(base, TOKEN,
        { timeouts: { gesamtMs: 5000 } });
      const ps = await ha.printerStatus({});
      assert.ok(ps.entities.length >= 2);
      assert.strictEqual(
        ps.discovery.printers['kobra-s1'].printerId,
        'printer-s1-111');
      assert.ok(ps.discovery.notes.some(n =>
        /Registry nicht verfügbar/.test(n)),
        ps.discovery.notes.join('|'));
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 13) Mein S1 + anderer Drucker + ACE (Mock): alle
        Service-Labels des S1 zuordnen, Registry-Identifier/
        config_entry, Entitäten desselben Geräts, ACE raus,
        anderer Drucker blockiert S1 nicht */
  {
    for (const label of ['Mein S1', 'S1', 'Kobra S1',
        'Kobra S1 Combo'])
      assert.strictEqual(disc.modelKeyOfText(label).key,
        'kobra-s1', 'Label nicht zugeordnet: ' + label);
    const charlieStates = [
      S('camera.charlies_s1_cloud_kamera', 'idle',
        { friendly_name: 'Mein S1 Cloud Kamera' }),
      S('sensor.charlies_s1_aktueller_status', 'idle',
        { friendly_name: 'Mein S1 Aktueller Status' }),
      S('sensor.charlies_s1_ace_fach_1', 'PETG',
        { friendly_name: 'Mein S1 ACE Fach 1' }),
      S('camera.kobra_3_v2', 'idle',
        { friendly_name: 'Kobra 3 V2' })];
    const charlieRegs = {
      configEntries: [{ entry_id: 'entry-1', domain: 'anycubic',
        title: 'Anycubic' }],
      devices: [
        { id: 'dev-charlie', name: 'Mein S1',
          model: 'Kobra S1 Combo', manufacturer: 'Anycubic',
          config_entries: ['entry-1'],
          identifiers: [['anycubic', 'printer-charlie']] },
        { id: 'dev-ace', name: 'Mein S1 Zusatz',
          model: 'Anycubic Color Engine',
          manufacturer: 'Anycubic',
          config_entries: ['entry-1'],
          via_device_id: 'dev-charlie',
          identifiers: [['anycubic', 'ace-charlie']] },
        { id: 'dev-k3', name: 'Kobra 3 V2', model: 'Kobra 3 V2',
          manufacturer: 'Anycubic',
          config_entries: ['entry-1'],
          identifiers: [['anycubic', 'printer-k3']] }],
      entities: [
        { entity_id: 'camera.charlies_s1_cloud_kamera',
          platform: 'anycubic', device_id: 'dev-charlie',
          config_entry_id: 'entry-1' },
        { entity_id: 'sensor.charlies_s1_ace_fach_1',
          platform: 'anycubic', device_id: 'dev-ace',
          config_entry_id: 'entry-1' },
        /* Umbenannte Entität am K3-Gerät: gehört zum K3,
           darf keine K3-device_id als S1-Kandidat erzeugen. */
        { entity_id: 'sensor.charlies_s1_status_alt',
          platform: 'anycubic', device_id: 'dev-k3',
          config_entry_id: 'entry-1' },
        { entity_id: 'camera.kobra_3_v2', platform: 'anycubic',
          device_id: 'dev-k3', config_entry_id: 'entry-1' }] };
    const svcFor = label => [{ domain: 'anycubic', services: {
      print_and_upload_save_in_cloud: { fields: {
        config_entry: { required: true, selector: { select: {
          options: [{ value: 'entry-1', label: 'Anycubic' }] } } },
        printer_id: { required: true, selector: { select: {
          options: [
            { value: 'printer-charlie', label },
            { value: 'printer-k3', label: 'Werkstatt' },
            { value: 'ace-charlie',
              label: 'Mein S1 ACE' }] } } },
        device_id: { required: true, selector: { device: {} } }
      } } } }];
    const full = disc.discoverFromData({
      states: charlieStates, services: svcFor('Mein S1'),
      registries: charlieRegs, selectedPrinterKey: 'kobra-s1',
      selectedPrinterLabel: 'Kobra S1 Combo' });
    assert.strictEqual(full.printers['kobra-s1'].printerId,
      'printer-charlie', 'Identifier des S1-Geräts');
    assert.strictEqual(full.printers['kobra-s1'].deviceId,
      'dev-charlie', 'ACE-Gerät ist nicht die device_id');
    assert.strictEqual(full.printers['kobra-s1'].configEntry,
      'entry-1');
    assert.deepStrictEqual(
      full.printers['kobra-s1'].candidates, {},
      'ACE/K3 erzeugen keine S1-Mehrdeutigkeit');
    assert.strictEqual(full.printers['kobra-3'].deviceId,
      'dev-k3');
    assert.ok(!full.notes.some(n =>
      /Auswahl-Assistenten/.test(n)), full.notes.join('|'));
    /* Label-Varianten ohne Identifier: S1 direkt über Label,
       anderer Drucker per Ausschluss, ACE-Option ignoriert. */
    const regsNoIdent = { ...charlieRegs,
      devices: charlieRegs.devices.map(d =>
        ({ ...d, identifiers: [] })) };
    for (const label of ['Mein S1', 'S1', 'Kobra S1']) {
      const d = disc.discoverFromData({
        states: charlieStates, services: svcFor(label),
        registries: regsNoIdent,
        selectedPrinterKey: 'kobra-s1' });
      assert.strictEqual(d.printers['kobra-s1'].printerId,
        'printer-charlie', 'Service-Label: ' + label);
      assert.strictEqual(d.printers['kobra-3'].printerId,
        'printer-k3', 'anderer Drucker per Ausschluss: ' + label);
      assert.deepStrictEqual(
        d.printers['kobra-s1'].candidates, {},
        'keine Mehrdeutigkeit bei Label: ' + label);
    }
    /* Wirklich zwei S1-Kandidaten: verständliche Namen für
       den Assistenten, Auswahl speichern + bleibt. */
    const dupSvc = [{ domain: 'anycubic', services: {
      print_and_upload_x: { fields: {
        printer_id: { required: true, selector: { select: {
          options: [
            { value: 'printer-a', label: 'Mein S1' },
            { value: 'printer-b', label: 'Mein S1 Werkstatt' },
            { value: 'printer-k3', label: 'Kobra 3 V2' }] } } }
      } } } }];
    const dup = disc.discoverFromData({
      states: charlieStates, services: dupSvc,
      selectedPrinterKey: 'kobra-s1' });
    assert.strictEqual(dup.printers['kobra-s1'].printerId, null,
      'zwei S1-Kandidaten werden nicht geraten');
    assert.deepStrictEqual(
      dup.printers['kobra-s1'].candidates.printerId
        .map(c => c.label),
      ['Mein S1', 'Mein S1 Werkstatt'],
      'Kandidaten mit verständlichen Druckernamen');
    let savedDup = disc.mergeDiscovery(null, dup);
    savedDup = disc.saveChoice(
      savedDup, 'kobra-s1', 'printerId', 'printer-b');
    assert.strictEqual(disc.effectivePrinter(
      savedDup.printers['kobra-s1']).printerId, 'printer-b');
    savedDup = disc.mergeDiscovery(savedDup,
      disc.discoverFromData({ states: [] }));
    assert.strictEqual(disc.effectivePrinter(
      savedDup.printers['kobra-s1']).printerId, 'printer-b',
      'Assistenten-Auswahl bleibt gespeichert');
    /* Nur EIN Kandidat: Assistent muss ihn anbieten und
       speichern können (kein ID-Eintragen als Normalweg). */
    const oneSvc = [{ domain: 'anycubic', services: {
      print_and_upload_x: { fields: {
        printer_id: { required: true, selector: { select: {
          options: [{ value: 'printer-x',
            label: 'Mein Drucker' }] } } } } } } }];
    const one = disc.discoverFromData({
      states: charlieStates, services: oneSvc,
      selectedPrinterKey: 'kobra-s1' });
    assert.strictEqual(one.printers['kobra-s1'].printerId, null);
    assert.strictEqual(
      one.printers['kobra-s1'].candidates.printerId.length, 1);
    assert.strictEqual(
      one.printers['kobra-s1'].candidates.printerId[0].label,
      'Mein Drucker');
    const savedOne = disc.saveChoice(
      disc.mergeDiscovery(null, one),
      'kobra-s1', 'printerId', 'printer-x');
    assert.strictEqual(disc.effectivePrinter(
      savedOne.printers['kobra-s1']).printerId, 'printer-x',
      'einziger Kandidat ist speicherbar');
  }

  /* 12) Verdrahtung UI/Main/Preload: Auto-Anzeige, Fallback
         eingeklappt, Speichern in Settings, Service nur gated */
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(
    path.join(root, 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const preload = fs.readFileSync(
    path.join(root, 'src/preload.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(
    path.join(root, 'package.json'), 'utf8'));
  for (const s of ['Automatisch erkannt (',
      'Manueller Fallback',
      'haSaveDiscoveryManual', 'usePrintAndUploadService',
      'applyHaDiscovery', 'haSaveDiscoveryChoice',
      'Einstellungen → Diagnose', 'renderSettingsHaDiagnose',
      'Drucker wählen', 'Vorheizen / Abkühlen',
      'uploaded_gcode_file kommt aus Upload/Dateiname',
      'ha-start-assistant', 'data-ha-start-choice-save',
      'Auswahl-Assistent direkt hier',
      'direkt über dem Start-Knopf im Auswahl-Assistenten',
      'cands.length >= 1', 'keine ID eintragen',
      'Auswahl speichern'])
    assert.ok(app.includes(s), 'Renderer fehlt: ' + s);
  for (const s of ["H('ha:saveDiscoveryManual'", 'haDiscoverySave',
      'haPrinterDiscovery', 'validateServiceStart',
      'buildPrintAndUploadData', 'Es wurde nichts gesendet'])
    assert.ok(main.includes(s), 'Main fehlt: ' + s);
  assert.ok(preload.includes('haSaveDiscoveryManual'));
  assert.ok(!app.includes('cands.length > 1'),
    'Assistent auch bei nur einem Kandidaten');
  const assistantChunk = app.slice(
    app.indexOf('const drawHaStartAssistant'),
    app.indexOf('const updateHaStart'));
  assert.ok(assistantChunk.includes('Auswahl speichern') &&
    assistantChunk.includes('haSaveDiscoveryChoice'));
  assert.ok(!assistantChunk.includes('data-ha-manual'),
    'kein manuelles ID-Eintragen im Start-Assistenten');
  assert.strictEqual(pkg.version, '1.8.15');
  assert.ok(pkg.scripts['pack:win'].includes('--app-version=1.8.15'));
  assert.ok(pkg.scripts.test.includes('test-ha-discovery.js'));

  console.log('HA-Discovery OK: Mein S1/S1/Kobra S1/Charlie ' +
    'Druck, ACE+anderer Drucker blockieren S1 nicht, ' +
    'Assistent direkt am Start auch bei 1 Kandidat, ' +
    'device_id getrennt, kein Auto-Upload/Start');
})().catch(e => { console.error(e); process.exit(1); });
