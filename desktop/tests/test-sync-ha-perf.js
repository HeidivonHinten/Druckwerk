'use strict';
/* 1.8.2: Sync-Protokoll/Konflikte, HA-Testdruck-Sicherheit,
   Performance-Messungen (Host) und Regressions-Wächter. */
const assert = require('assert'), fs = require('fs'), os = require('os'),
  path = require('path'), http = require('http'), vm = require('vm');
const sync = require('../src/lib/sync');
const haTest = require('../src/lib/ha-testprint');
const { HaClient } = require('../src/lib/ha');
const { PcServer } = require('../src/lib/server');
const { PhoneClient } = require('../src/lib/phone');
const { scanLibraryAsync } = require('../src/lib/scan');
const { parseStlPreview } = require('../src/lib/stl');

const perf = [];
async function measure(name, budgetMs, fn) {
  const t0 = Date.now();
  const r = await fn();
  const ms = Date.now() - t0;
  perf.push(name + ': ' + ms + ' ms (Budget ' + budgetMs + ' ms)');
  assert.ok(ms < budgetMs, name + ' zu langsam: ' + ms + ' ms');
  return r;
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-sync-'));
  fs.mkdirSync(path.join(root, 'Werkstatt'));
  fs.writeFileSync(path.join(root, 'Werkstatt', 'halter.stl'), 'solid a');
  fs.writeFileSync(path.join(root, 'box.gcode'), '; gcode\nG1 X1\n');
  const store = {
    libraryRoot: root, favorites: ['Werkstatt/halter.stl'],
    libraryMeta: { 'Werkstatt/halter.stl': { tags: ['werkstatt'],
      notes: 'PETG', updatedAt: '2026-12-16T00:00:00.000Z' } },
    settings: { uiMode: 'normal', theme: 'original',
      haToken: 'GEHEIM-NICHT-SYNCEN', haBase: 'http://192.168.1.5:8123',
      serverPin: '1234', phoneBase: 'http://192.168.1.9:8765',
      expertValues: { process: { wall_loops: '3', api_key: 'GEHEIM2' } },
      myMachineProfileId: 'mein-s1', printer: 's1', filamentId: 'petg',
      customPrinters: [{ name: 'Eigenbau', token: 'GEHEIM3' }] }
  };
  const manifest = await sync.buildManifest(store,
    { deviceId: 'pc-1', deviceName: 'Test-PC' });
  const manifestText = JSON.stringify(manifest);
  assert.ok(!manifestText.includes('GEHEIM'), 'keine Secrets im Manifest');
  assert.ok(!manifestText.includes('192.168'), 'keine Geräte-Adressen im Manifest');
  assert.strictEqual(manifest.version, 1);
  assert.ok(manifest.deviceId && manifest.deviceName && manifest.updatedAt);
  for (const e of manifest.entries) {
    assert.ok(e.id && e.kind && e.name, 'entry id/kind/name');
    assert.ok(/^[a-f0-9]{64}$/.test(e.hash), 'SHA-256 ' + e.id);
    assert.ok(typeof e.size === 'number' && e.updatedAt &&
      e.deleted === false, 'entry size/updatedAt/deleted=false');
  }
  assert.strictEqual(manifest.app, 'druckwerk');
  assert.strictEqual(manifest.kind, 'sync-manifest');
  const fileEntry = manifest.entries.find(
    e => e.id === 'file:werkstatt/halter.stl');
  assert.ok(fileEntry.favorite && fileEntry.tags.includes('werkstatt') &&
    fileEntry.notes === 'PETG' && fileEntry.folder === 'Werkstatt' &&
    fileEntry.name === 'halter.stl' &&
    fileEntry.rel === 'Werkstatt/halter.stl' &&
    fileEntry.meta.note === 'PETG');
  assert.ok(manifest.entries.some(e => e.id === 'gcode:box.gcode' &&
    e.kind === 'gcode'), 'G-Code immer kind gcode');
  assert.ok(manifest.entries.some(e => e.id === 'settings:druckwerk'));
  assert.ok(manifest.entries.some(e => e.kind === 'folder'));
  assert.ok(manifest.entries.some(e => e.kind === 'favorite'));
  assert.ok(manifest.entries.some(e => e.kind === 'settings'));
  assert.ok(manifest.entries.some(e => e.kind === 'profile' &&
    e.name === 'expertenwerte'));
  console.log('Sync-Manifest OK:', manifest.entries.length, 'Einträge, keine Secrets');

  /* Diff + Konfliktwahl */
  const remote = sync.validateManifest(JSON.parse(JSON.stringify(manifest)));
  remote.entries = remote.entries.filter(e => e.id !== 'gcode:box.gcode');
  const conflictFile = remote.entries.find(e => e.id === 'file:werkstatt/halter.stl');
  conflictFile.hash = sync.sha256('andere version');
  conflictFile.updatedAt = '2026-12-16T01:00:00.000Z';
  remote.entries.push({ id: 'file:neu.stl', kind: 'file', name: 'neu.stl',
    hash: sync.sha256('neu'), size: 3,
    updatedAt: '2026-12-16T01:00:00.000Z', deleted: false });
  remote.entries.push({ id: 'file:../boese.stl', kind: 'file',
    name: '../boese.stl', hash: sync.sha256('x'), size: 1,
    updatedAt: '2026-12-16T01:00:00.000Z', deleted: false });
  const cleanRemote = sync.validateManifest(remote);
  assert.ok(!cleanRemote.entries.some(e => e.name.includes('..')),
    'Pfad-Traversal wird verworfen');
  const diff = sync.diffManifests(manifest, cleanRemote);
  assert.strictEqual(diff.summary.konflikte, 1);
  assert.ok(diff.onlyRemote.some(e => e.name === 'neu.stl'));
  assert.ok(diff.onlyLocal.some(e => e.name === 'box.gcode' && e.kind === 'gcode'));
  for (const [choice, type] of [['keep-both', 'beide-behalten'],
      ['overwrite', 'ueberschreiben'], ['skip', 'ueberspringen'],
      ['beide', 'beide-behalten'], ['ueberschreiben', 'ueberschreiben']]) {
    const plan = sync.planSync(diff,
      { 'file:werkstatt/halter.stl': choice }, { direction: 'beide' });
    assert.ok(plan.some(a => a.type === type), choice + ' -> ' + type);
    assert.ok(!plan.some(a => /loesch|delete/i.test(a.type)),
      'Plan löscht nie');
  }
  const bothPlan = sync.planSync(diff,
    { 'file:werkstatt/halter.stl': 'keep-both' }, { remoteName: 'Handy' });
  assert.ok(bothPlan.find(a => a.type === 'beide-behalten').copyName
    .includes('(Konflikt Handy'));
  const sendPlan = sync.planSync(diff,
    { 'file:werkstatt/halter.stl': 'overwrite' },
    { direction: 'senden', conflictDirection: 'senden' });
  assert.ok(sendPlan.some(a => a.type === 'senden-ueberschreiben'));
  assert.ok(!sendPlan.some(a => a.type === 'holen'),
    'Nur senden holt nichts');
  /* Daten-Eintrag anwenden, Secrets bleiben draußen */
  const patch = sync.applyDataEntry(store, { kind: 'settings',
    name: 'einstellungen', data: { theme: 'dunkel', haToken: 'X',
      uiMode: 'experte' } });
  assert.strictEqual(patch.settings.theme, 'dunkel');
  assert.ok(!JSON.stringify(patch).includes('"X"'));
  console.log('Sync-Diff/Konflikte OK: beide/überschreiben/überspringen, kein Löschen');

  /* Server-Endpunkte + PhoneClient (echtes HTTP, PIN) */
  let serverStore = JSON.parse(JSON.stringify(store));
  const srv = new PcServer(() => ({ pin: '1234', allowUpload: true,
    libraryRoot: root, favorites: serverStore.favorites,
    deviceId: 'pc-1', deviceName: 'Test-PC',
    getSyncStore: () => serverStore,
    applySyncEntry: entry => {
      serverStore = { ...serverStore,
        ...sync.applyDataEntry(serverStore, entry) };
    } }));
  await srv.start(18767);
  try {
    const phone = new PhoneClient();
    await phone.connect('http://127.0.0.1:18767', '1234');
    const remoteManifest = await phone.syncManifest();
    assert.ok(remoteManifest.entries.length >= 5, 'Server-Manifest');
    const dl = await phone.syncDownload({ id: 'file:werkstatt/halter.stl',
      kind: 'file', name: 'halter.stl', rel: 'Werkstatt/halter.stl',
      folder: 'Werkstatt' });
    assert.strictEqual(dl.toString(), 'solid a');
    /* Konflikt: gleiche Datei, anderer Inhalt -> 409, nichts geändert */
    await assert.rejects(
      () => phone.syncUploadFile('Werkstatt/halter.stl', Buffer.from('neu')),
      /anderen Inhalt|Beide behalten/);
    assert.strictEqual(fs.readFileSync(
      path.join(root, 'Werkstatt', 'halter.stl'), 'utf8'), 'solid a');
    /* Beide behalten: Kopie */
    const copy = await phone.syncUploadFile(
      'Werkstatt/halter (Konflikt Handy 2026-12-16-01-00).stl',
      Buffer.from('neu'));
    assert.ok(copy.ok && fs.existsSync(path.join(root, 'Werkstatt',
      'halter (Konflikt Handy 2026-12-16-01-00).stl')));
    /* Überschreiben nur mit Sicherungskopie */
    const ow = await phone.syncUploadFile('Werkstatt/halter.stl',
      Buffer.from('version2'), { overwrite: true });
    assert.ok(ow.backup && fs.existsSync(path.join(root, ow.backup)),
      'Sicherungskopie bleibt');
    assert.strictEqual(fs.readFileSync(
      path.join(root, 'Werkstatt', 'halter.stl'), 'utf8'), 'version2');
    /* Settings-Eintrag ohne Secrets */
    await phone.syncSendEntry({ id: 'settings:druckwerk',
      kind: 'settings', name: 'Einstellungen',
      hash: sync.sha256('x'), size: 2, updatedAt: new Date().toISOString(),
      deleted: false, data: { theme: 'hell', haToken: 'GEHEIM' } });
    assert.strictEqual(serverStore.settings.theme, 'hell');
    /* Upload überschreibt nicht still */
    const up1 = await phone.upload('gleich.stl', Buffer.from('1'));
    const up2 = await phone.upload('gleich.stl', Buffer.from('2'));
    assert.ok(fs.existsSync(path.join(root, 'Importiert', 'gleich.stl')));
    assert.ok(fs.existsSync(path.join(root, 'Importiert', 'gleich (2).stl')),
      'zweiter Upload wird umbenannt statt überschrieben');
    console.log('Sync-Server/Phone OK: Manifest, Download, 409, Kopie, Sicherung, Eintrag');
  } finally { await srv.stop(); }

  /* Fallback ältere Handy-App ohne Sync-Endpunkt */
  const old = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/login' && req.method === 'GET') {
      res.writeHead(200); return res.end('<title>DruckWerk</title>PIN');
    }
    if (url.pathname === '/login') {
      res.writeHead(302, { 'Set-Cookie': 'druckwerk_session=abc_DEF-123; Path=/' });
      return res.end();
    }
    if (url.pathname === '/api/bibliothek') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ allowUpload: true, files: [
        { rel: 'alt.stl', name: 'alt.stl', folder: '', format: 'STL', size: 10 }] }));
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{"error":"nicht gefunden"}');
  });
  await new Promise(r => old.listen(18768, '127.0.0.1', r));
  try {
    const phone = new PhoneClient();
    await phone.connect('http://127.0.0.1:18768', '1234');
    const fb = await phone.syncManifest();
    assert.ok(fb.fallback && fb.entries[0].hashKnown === false,
      'Fallback ehrlich markiert');
    console.log('Sync-Fallback alte Handy-App OK');
  } finally { old.close(); }

  /* HA-Testdruck Sicherheit */
  const entities = [
    { id: 'button.kobra_s1_start_print', name: 'Kobra Start', state: 'unknown' },
    { id: 'button.kobra_s1_pause_print', name: 'Kobra Pause', state: 'unknown' },
    { id: 'button.kobra_s1_cancel_print', name: 'Kobra Cancel', state: 'unknown' },
    { id: 'sensor.kobra_s1_print_status', name: 'Kobra Status', state: 'idle' },
    { id: 'camera.kobra_s1', name: 'Kobra Kamera', state: 'idle' },
    { id: 'light.wohnzimmer', name: 'Licht', state: 'on' }
  ];
  const sug = haTest.suggestEntities(entities);
  assert.deepStrictEqual(sug.start, ['button.kobra_s1_start_print']);
  assert.deepStrictEqual(sug.pause, ['button.kobra_s1_pause_print'],
    'pause_print ist kein Start');
  assert.deepStrictEqual(sug.cancel, ['button.kobra_s1_cancel_print']);
  assert.deepStrictEqual(sug.cameras, ['camera.kobra_s1']);
  assert.strictEqual(haTest.serviceForAction('start',
    'button.kobra_s1_start_print').service, 'press');
  assert.throws(() => haTest.serviceForAction('start',
    'sensor.kobra_s1_print_status'), /nicht sicher/);
  assert.throws(() => haTest.serviceForAction('start', ''), /auswählen/);
  assert.ok(haTest.validateStart({}).length >= 4, 'alle Tore zu');
  /* Keine Checkliste mehr: eine Bestätigung reicht. */
  assert.deepStrictEqual(haTest.validateStart({ connected: true,
    uploaded: true, confirmed: true,
    startEntity: 'button.kobra_s1_start_print' }), []);
  assert.ok(haTest.validateStart({ connected: true, uploaded: false,
    confirmed: true,
    startEntity: 'button.x' }).some(e => /hochgeladen/.test(e)),
    'Upload getrennt vom Start');
  const noConfirm = haTest.validateStart({ connected: true,
    uploaded: true, confirmed: false,
    startEntity: 'button.x' });
  assert.ok(noConfirm.some(e => /Bett frei, richtiger Drucker, Filament passt/.test(e)),
    'fehlende Bestätigung nennt die konkreten Punkte');
  assert.ok(!noConfirm.some(e => /Checkliste/.test(e)),
    'kein Checkliste-offen-Dialog');
  assert.strictEqual(haTest.interpretStatus(
    { state: 'printing', attrs: { progress: 42 } }).phase, 'druckt');
  const model = haTest.testModelStl();
  assert.ok(model.text.includes('solid') && model.triangles === 12);
  assert.throws(() => new HaClient('http://example.com:8123', 'x'),
    /https/);
  console.log('HA-Testdruck OK: Vorschläge, Tore, eine Bestätigung, kein Raten');

  /* HA gegen Mock-Server: genau ein Service-Aufruf, Fehler ohne Token */
  const calls = [];
  const haSrv = http.createServer((req, res) => {
    calls.push(req.method + ' ' + req.url);
    if (req.url === '/api/') { res.end('{"message":"ok"}'); return; }
    if (req.url === '/api/states') {
      res.end(JSON.stringify(entities.map(e => ({
        entity_id: e.id, state: e.state,
        attributes: { friendly_name: e.name } })))); return;
    }
    if (req.url.startsWith('/api/services/')) { res.end('[]'); return; }
    res.writeHead(404); res.end('{}');
  });
  await new Promise(r => haSrv.listen(18769, '127.0.0.1', r));
  try {
    const ha = new HaClient('http://127.0.0.1:18769', 'test-token-nicht-ausgeben');
    const t = await ha.test();
    assert.ok(t.anycubic >= 4 && t.cameras === 1);
    const svc = haTest.serviceForAction('pause', 'button.kobra_s1_pause_print');
    await ha.service(svc.domain, svc.service, svc.data);
    assert.strictEqual(calls.filter(c => c.includes('/api/services/')).length, 1,
      'genau ein Aufruf, kein Retry');
  } finally { haSrv.close(); }

  /* ---- Performance-Messungen Host ---- */
  const big = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-perf-'));
  for (let d = 0; d < 30; d++) {
    fs.mkdirSync(path.join(big, 'Ordner' + d));
    for (let i = 0; i < 100; i++)
      fs.writeFileSync(path.join(big, 'Ordner' + d, 'teil' + i + '.stl'),
        'solid x\nendsolid x\n');
  }
  const scanned = await measure('Scan 3000 Dateien (async)', 4000,
    () => scanLibraryAsync(big));
  assert.strictEqual(scanned.counts.total, 3000);
  const bigStore = { libraryRoot: big, favorites: [], settings: {} };
  await measure('Manifest 3000 Dateien (Hash, kalt)', 8000,
    () => sync.buildManifest(bigStore, {}));
  await measure('Manifest 3000 Dateien (Hash-Cache)', 3000,
    () => sync.buildManifest(bigStore, {}));
  const m1 = await sync.buildManifest(bigStore, {});
  await measure('Diff 3000+ Einträge', 500,
    async () => sync.diffManifests(m1, m1));
  /* 525-Suche + Generator-Suche über echte Kataloge */
  global.window = global;
  global.document = { addEventListener() {}, querySelectorAll: () => [],
    getElementById: () => null, documentElement: {}, body: {} };
  global.localStorage = { getItem: () => null, setItem() {} };
  const shared = path.join(__dirname, '..', 'src', 'renderer', 'shared');
  for (const f of ['generator.js', 'settings-catalog.js'])
    vm.runInThisContext(fs.readFileSync(path.join(shared, f), 'utf8'),
      { filename: f });
  await measure('525-Suche (Index+Query)', 200, async () => {
    const idx = [];
    for (const cat of Object.keys(SETTINGS_CATALOG))
      for (const f of SETTINGS_CATALOG[cat])
        idx.push((f.label + ' ' + f.key + ' ' + f.group).toLowerCase());
    assert.strictEqual(idx.length, 525);
    return idx.filter(h => h.includes('seam'));
  });
  await measure('Generator-Suche 1060 Varianten', 300,
    async () => genCatalogSearch('haken', 'Alle'));
  /* STL-Vorschau 200k Dreiecke binär */
  const triCount = 200000;
  const buf = Buffer.alloc(84 + triCount * 50);
  buf.writeUInt32LE(triCount, 80);
  for (let i = 0; i < triCount; i++) {
    const o = 84 + i * 50;
    buf.writeFloatLE(10, o + 12 + 12); buf.writeFloatLE(10, o + 12 + 25);
  }
  const prev = await measure('STL-Vorschau 200k Dreiecke (Sample)', 3000,
    async () => parseStlPreview(buf));
  assert.strictEqual(prev.triangles, triCount);
  assert.ok(prev.preview.length <= 4000);
  console.log('PERF ' + perf.join(' · '));

  /* Regressions-Wächter (statisch, ehrlich als solche) */
  const app = fs.readFileSync(path.join(__dirname, '..',
    'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, '..',
    'src/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '..',
    'src/preload.js'), 'utf8');
  assert.ok(!main.includes('kiConfig') && !preload.includes('ki:'),
    'keine KI-Reste (Serverstart-Regression)');
  assert.ok(app.includes('deskPasteInto') && app.includes('data-paste-for'),
    'Einfügen Rechtsklick/Strg+V/Knopf erhalten');
  assert.ok(app.includes('dwViewStack') && app.includes('dw-back'),
    'Escape/Zurück erhalten');
  assert.ok(app.includes('Schneller Slicer') &&
    app.includes('Alle 525 Einstellungen'), 'Slicer-Trennung 115/525');
  assert.ok(app.includes('plateTransformCache'), 'Platten-Cache');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'icon.ico')),
    'Werkstatt-Symbol vorhanden');
  assert.ok(!app.includes("setting('haToken'"),
    'HA-Token nicht in Renderer-Settings');
  /* Audit-Regressionen 1.8.2 */
  const delDiff = sync.diffManifests(
    { entries: [] },
    sync.validateManifest({ version: 1, appVersion: '2.10.3',
      deviceName: 'Handy', entries: [{ kind: 'file',
        name: 'weg.stl', hash: 'a'.repeat(64), size: 1,
        deleted: true, updatedAt: 1 }] }));
  assert.strictEqual(delDiff.conflicts.length, 1);
  assert.strictEqual(delDiff.conflicts[0].local, null,
    'einseitiges deleted = Konflikt ohne Gegenseite');
  assert.ok(main.includes('!e ? null'),
    'Sync-Vorschau slim() null-sicher (kein Crash)');
  assert.ok(app.includes('c.local ?') && app.includes('c.remote ?'),
    'Konflikt-Anzeige null-sicher');
  assert.ok(main.includes('serverPinFormatError(pin)') &&
    main.includes('6 bis 10 Ziffern'),
    'PIN 6–10 Ziffern erzwungen');
  assert.ok(sync.validateManifest({ version: 1,
    appVersion: '2.10.3', entries: [] }).appVersion === '2.10.3',
    'appVersion bleibt im Manifest erhalten');
  assert.ok(!app.includes("haWizard.uploaded = haWizard.file"),
    'Handy-Upload markiert Datei-am-Drucker nicht automatisch');
  console.log('Sync/HA/Perf/Regression OK');
})().catch(e => { console.error(e); process.exit(1); });
