'use strict';
/* HA-Status-Erkennung 1.8.3: Attribute alternativer Entitäten,
   100 % ohne Status, offline, Kandidaten mit Gründen, keine
   Fehlzuordnung, manuelle Zuordnung gewinnt. Nur Mock-Daten. */
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { analyzePrinters, formatPrinterDiagnosis,
  entityRole, normEntity, parseStatus, isReadyPhase,
  readyBlocker } =
  require('../src/lib/ha-status');
const { HaClient, formatDiagnosis } = require('../src/lib/ha');
const haTest = require('../src/lib/ha-testprint');
const S = (entity_id, state, attributes = {}) =>
  ({ entity_id, state, attributes });
const byName = (a, name) => a.printers.find(p => p.name === name);

(async () => {
  /* 1) des Nutzers Fall: S1 nur Kamera-Attribute + 100 %, K3 offline */
  {
    const a = analyzePrinters([
      S('camera.kobra_s1_combo', 'idle', {
        friendly_name: 'Kobra S1 Combo Kamera',
        access_token: 'darf-nicht-auftauchen',
        print_status: 'idle', nozzle_temp: 24, bed_temperature: 23,
        chamber_temp: 22, progress: 100 }),
      S('sensor.kobra_3_v2_status', 'unavailable',
        { friendly_name: 'Kobra 3 V2 Status' }),
      S('sensor.kobra_3_v2_nozzle_temperature', 'unavailable',
        { unit_of_measurement: '°C' })
    ]);
    const s1 = byName(a, 'Kobra S1 Combo');
    assert.strictEqual(s1.statusLabel, 'Bereit');
    assert.deepStrictEqual(s1.temps,
      { nozzle: 24, bed: 23, chamber: 22 });
    assert.ok(s1.display.includes('letzter Druck 100 %'), s1.display);
    assert.ok(!s1.display.includes('Fortschritt 100'), s1.display);
    assert.strictEqual(s1.sources.status.source,
      'Attribut print_status');
    const k3 = byName(a, 'Kobra 3 V2');
    assert.strictEqual(k3.offline, true);
    assert.ok(k3.display.startsWith('Kobra 3 V2: Offline'), k3.display);
    assert.deepStrictEqual(k3.temps,
      { nozzle: null, bed: null, chamber: null });
    assert.ok(!JSON.stringify(a).includes('darf-nicht-auftauchen'),
      'access_token nie in Analyse');
  }

  /* 2) Attribut-Varianten: binary_sensor/sensor, state/status,
        extruder/heated_bed/enclosure, Anteil 0..1 */
  {
    const a = analyzePrinters([
      S('binary_sensor.kobra_s1_printing', 'on', {
        state: 'printing', extruder_temperature: 210,
        heated_bed_temp: 85, enclosure_temp: 31,
        print_progress: 0.42 }),
      S('sensor.kobra_3_v2_info', 'unknown', {
        status: 'paused', nozzle_temperature: '205',
        bed_temp: 60, chamber_temperature: 28,
        progress_percent: 55 })
    ]);
    const s1 = byName(a, 'Kobra S1');
    assert.strictEqual(s1.phase, 'druckt');
    assert.strictEqual(s1.progress, 42);
    assert.deepStrictEqual(s1.temps,
      { nozzle: 210, bed: 85, chamber: 31 });
    const k3 = byName(a, 'Kobra 3 V2');
    assert.strictEqual(k3.phase, 'pausiert');
    assert.strictEqual(k3.progress, 55);
    assert.strictEqual(k3.temps.nozzle, 205);
  }

  /* 3) Eigene Entitäten; Sollwert/Durchmesser nie Istwert */
  {
    const a = analyzePrinters([
      S('sensor.kobra_s1_print_status', 'printing'),
      S('sensor.kobra_s1_nozzle_temperature', '250',
        { unit_of_measurement: '°C' }),
      S('sensor.kobra_s1_nozzle_target_temperature', '250',
        { unit_of_measurement: '°C' }),
      S('sensor.kobra_s1_nozzle_diameter', '0.4',
        { unit_of_measurement: 'mm' }),
      S('sensor.kobra_s1_bed_temperature', '85',
        { unit_of_measurement: '°C' }),
      S('sensor.kobra_s1_progress', '42',
        { unit_of_measurement: '%' })
    ]);
    const s1 = byName(a, 'Kobra S1');
    assert.strictEqual(s1.temps.nozzle, 250);
    assert.strictEqual(s1.progress, 42);
    assert.ok(s1.candidates.nozzle.some(c =>
      /Sollwert/.test(c.reason)), 'Sollwert als Kandidat mit Grund');
    assert.ok(!JSON.stringify(s1.sources).includes('diameter'));
    const sug = haTest.suggestEntities([
      { id: 'sensor.kobra_s1_nozzle_temperature', name: 'Nozzle',
        state: '250', attrs: { unit_of_measurement: '°C' } },
      { id: 'sensor.kobra_s1_print_status', name: 'Status',
        state: 'idle', attrs: {} }]);
    assert.deepStrictEqual(sug.nozzle,
      ['sensor.kobra_s1_nozzle_temperature']);
    assert.deepStrictEqual(sug.status,
      ['sensor.kobra_s1_print_status'],
      'Temperatur-Sensor ist kein Status-Vorschlag');
  }

  /* 4) Keine Fehlzuordnung: generisch bei 2 Druckern = Kandidat
        bei beiden, bei 1 Drucker sicher zugeordnet */
  {
    const generic = S('sensor.anycubic_status', 'printing');
    const two = analyzePrinters([generic,
      S('camera.kobra_s1', 'idle', { print_status: 'idle' }),
      S('camera.kobra_3_v2', 'idle', { print_status: 'idle' })]);
    for (const p of two.printers) {
      assert.strictEqual(p.phase, 'bereit',
        'generisches printing darf keinen Drucker überschreiben');
      assert.ok(p.candidates.status.some(c =>
        c.entity === 'sensor.anycubic_status' &&
        /nicht eindeutig/.test(c.reason)), p.name);
    }
    assert.strictEqual(two.unassigned.length, 1);
    const one = analyzePrinters([generic,
      S('sensor.kobra_s1_nozzle_temperature', '24',
        { unit_of_measurement: '°C' })]);
    assert.strictEqual(byName(one, 'Kobra S1').phase, 'druckt',
      'einziger Drucker: generische Entität sicher zugeordnet');
  }

  /* 5) 100 % ohne Status unterdrückt; mit Drucken gezeigt */
  {
    const noStatus = analyzePrinters([
      S('camera.kobra_s1', 'idle', { progress: 100, nozzle_temp: 24 })]);
    const p = noStatus.printers[0];
    assert.strictEqual(p.progress, null);
    assert.ok(!p.display.includes('100 %'), p.display);
    assert.ok(p.candidates.progress.some(c =>
      /100 % ohne Status/.test(c.reason)));
    const printing = analyzePrinters([
      S('camera.kobra_s1', 'streaming',
        { print_status: 'printing', progress: 100 })]);
    assert.strictEqual(printing.printers[0].progress, 100);
    assert.ok(printing.printers[0].display
      .includes('Fortschritt 100 %'));
  }

  /* 6) Offline-Varianten + unbekannt ist nicht offline */
  {
    const explicit = analyzePrinters([
      S('sensor.kobra_s1_status', 'offline', { nozzle_temp: 24 })]);
    assert.strictEqual(explicit.printers[0].offline, true);
    const onlineOff = analyzePrinters([
      S('binary_sensor.kobra_3_v2_online', 'off'),
      S('sensor.kobra_3_v2_status', 'unknown')]);
    assert.strictEqual(onlineOff.printers[0].offline, true,
      'Online-Sensor aus + kein Live-Wert = offline');
    const unknown = analyzePrinters([
      S('sensor.kobra_s1_status', 'unknown'),
      S('sensor.kobra_s1_nozzle_temperature', '24',
        { unit_of_measurement: '°C' })]);
    assert.strictEqual(unknown.printers[0].offline, false);
    assert.ok(unknown.printers[0].display
      .includes('Status unbekannt · Düse 24 °C'));
    assert.ok(unknown.printers[0].candidates.status
      .some(c => /unknown/.test(c.reason)));
  }

  /* 7) Manuelle Zuordnung gewinnt + bleibt; mehrdeutig manuell
        wird keinem Modell angedichtet */
  {
    const states = [
      S('sensor.kobra_s1_print_status', 'idle'),
      S('sensor.mein_status', 'printing'),
      S('sensor.kobra_s1_nozzle_temperature', '24',
        { unit_of_measurement: '°C' }),
      S('sensor.meine_duese', '99', { unit_of_measurement: '°C' })
    ];
    const a = analyzePrinters(states,
      { status: 'sensor.mein_status', nozzle: 'sensor.meine_duese' });
    const s1 = byName(a, 'Kobra S1');
    assert.strictEqual(s1.phase, 'druckt', 'manueller Status gewinnt');
    assert.strictEqual(s1.temps.nozzle, 99, 'manuelle Düse gewinnt');
    assert.strictEqual(s1.sources.status.manual, true);
    assert.ok(s1.candidates.status.some(c =>
      /Manuelle Zuordnung/.test(c.reason)));
    const amb = analyzePrinters([
      S('camera.kobra_s1', 'idle', { print_status: 'idle' }),
      S('camera.kobra_3_v2', 'idle', { print_status: 'idle' }),
      S('sensor.anycubic_status', 'printing')
    ], { status: 'sensor.anycubic_status' });
    assert.ok(byName(amb, 'Manuell zugeordnet'),
      'manuell mehrdeutig = eigener Eintrag');
    assert.strictEqual(byName(amb, 'Kobra S1').phase, 'bereit');
    assert.strictEqual(byName(amb, 'Kobra 3 V2').phase, 'bereit');
  }

  /* 8) Widerspruch/ungültig = Kandidat; ACE-Feuchte keine Kammer */
  {
    const a = analyzePrinters([
      S('sensor.kobra_s1_nozzle_temperature', '210',
        { unit_of_measurement: '°C' }),
      S('camera.kobra_s1', 'idle', { nozzle_temp: 24,
        chamber_humidity: 40, bed_temp: 'kaputt' }),
      S('sensor.kobra_s1_chamber_temperature', '999',
        { unit_of_measurement: '°C' })
    ]);
    const s1 = byName(a, 'Kobra S1');
    assert.strictEqual(s1.temps.nozzle, 210,
      'eigene Entität schlägt Kamera-Attribut');
    assert.ok(s1.candidates.nozzle.some(c =>
      /widerspricht/.test(c.reason)));
    assert.strictEqual(s1.temps.chamber, null);
    assert.ok(s1.candidates.chamber.some(c =>
      /plausiblen Bereichs/.test(c.reason)));
    assert.ok(s1.candidates.bed.some(c => /nicht|fehlt/.test(c.reason)));
  }

  /* 9) Diagnose über Mock-HA: Kandidaten je Drucker/Rolle im
        kopierbaren Text, nie Token/access_token */
  {
    const TOKEN = 'test-token-darf-nie-auftauchen';
    const states = [
      S('camera.kobra_s1_combo', 'idle', {
        friendly_name: 'Kobra S1 Combo', access_token: 'geheim-xyz',
        progress: 100, nozzle_temp: 24 }),
      S('sensor.kobra_3_v2_status', 'unavailable'),
      S('sensor.anycubic_status', 'printing')
    ];
    const srv = http.createServer((req, res) => {
      if (req.headers.authorization !== 'Bearer ' + TOKEN) {
        res.writeHead(401); return res.end('{}');
      }
      if (req.url === '/api/') return res.end('{"message":"ok"}');
      if (req.url === '/api/states')
        return res.end(JSON.stringify(states));
      res.writeHead(404); res.end('{}');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    try {
      const base = 'http://127.0.0.1:' + srv.address().port;
      const d = await HaClient.diagnose(base, TOKEN,
        { timeouts: { gesamtMs: 2000 } });
      assert.strictEqual(d.ok, true);
      assert.ok(d.drucker && d.drucker.printers.length === 2);
      const text = formatDiagnosis(d);
      for (const must of ['Kobra S1 Combo', 'Kobra 3 V2: Offline',
          'Kandidaten', 'sensor.anycubic_status',
          'nicht eindeutig', '100 % ohne Status',
          'Drucker-Erkennung'])
        assert.ok(text.includes(must), 'Diagnose fehlt: ' + must);
      assert.ok(!text.includes(TOKEN) && !text.includes('geheim-xyz'),
        'keine Secrets in Diagnose');
      const { entities, analysis } =
        await new HaClient(base, TOKEN).printerStatus({});
      assert.ok(!JSON.stringify(entities).includes('geheim-xyz'),
        'access_token nicht an Renderer/Cache');
      assert.strictEqual(analysis.printers.length, 2);
    } finally { srv.close(); }
  }

  /* 10) UI-Verdrahtung: Karten, Kandidaten, manuelle Felder */
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(
    path.join(root, 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  for (const s of ['haPrinterCards', 'Kandidaten / warum nicht zugeordnet',
      'Düse-Temperatur (auch Attribut-Quelle)',
      'Kammer-Temperatur (auch Attribut-Quelle)',
      'Fortschritt (auch Attribut-Quelle)', 'Cache, nicht live',
      'keine Live-Werte'])
    assert.ok(app.includes(s), 'Renderer fehlt: ' + s);
  for (const s of ['printerStatus(manual)', 'manual: haManual()',
      'analysis'])
    assert.ok(main.includes(s), 'Main fehlt: ' + s);
  assert.ok(formatPrinterDiagnosis(null)[0].includes('kein Drucker'));


  /* Diagnose-Fall: Rollen vertauscht / Bett-Ist war number /
     Kamera unavailable statt cloud idle. Strikt je Drucker. */
  const S2 = (id, state, friendly) => ({ entity_id: id, state,
    attributes: { friendly_name: friendly || id } });
  const swap = analyzePrinters([
    S2('sensor.charlies_s1_aktueller_status', 'idle',
      'Mein S1 Aktueller Status'),
    S2('sensor.charlie_druck_aktueller_status', 'printing',
      'Mein Kobra 3 Aktueller Status'),
    S2('sensor.charlies_s1_betttemperatur', '24',
      'Mein S1 Betttemperatur'),
    S2('number.charlies_s1_betttemperatur', '85',
      'Mein S1 Betttemperatur'),
    S2('camera.charlies_s1_kamera', 'unavailable',
      'Mein S1 Kamera'),
    S2('camera.charlies_s1_cloud_kamera', 'idle',
      'Mein S1 Cloud-Kamera'),
    /* friendly_name des anderen Druckers zieht nicht um */
    S2('sensor.charlie_druck_fortschritt', '55',
      'Mein S1 Fortschritt'),
  ]);
  const s1p = swap.printers.find(x => x.key === 'kobra-s1');
  const k3p = swap.printers.find(x => x.key === 'kobra-3');
  assert.ok(s1p && k3p, 'beide Drucker getrennt erkannt');
  assert.strictEqual(s1p.sources.status.entity,
    'sensor.charlies_s1_aktueller_status');
  assert.strictEqual(k3p.sources.status.entity,
    'sensor.charlie_druck_aktueller_status');
  assert.strictEqual(s1p.temps.bed, 24,
    'Bett-Ist vom sensor, nicht von number (85)');
  assert.strictEqual(s1p.sources.camera.entity,
    'camera.charlies_s1_cloud_kamera',
    'cloud_kamera idle statt kamera unavailable');
  assert.strictEqual(entityRole(
    normEntity(S2('number.charlies_s1_betttemperatur', '85'))),
    'target:bed', 'number ist immer Bett-Ziel');

  for (const x of ['available','finished','idle','bereit'])
    assert.ok(isReadyPhase(parseStatus(x).phase), x + ' bereit');
  for (const x of ['printing','paused','offline','unavailable'])
    assert.ok(!isReadyPhase(parseStatus(x).phase), x + ' blockiert');
  assert.ok(readyBlocker('Mein S1',
    { phase: 'druckt', raw: 'printing' })
    .includes('Mein S1 ist nicht bereit (Status: printing)'));
  console.log('HA-Status OK: Attribute, 100% ohne Status, offline, ' +
    'Kandidaten mit Gründen, keine Fehlzuordnung, manuell gewinnt');
})().catch(e => { console.error(e); process.exit(1); });
