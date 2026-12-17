'use strict';
/* Lokaler Sync v1: Diff/Vorschau/Konflikte, keine Secrets,
   kein stilles Löschen/Überschreiben. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const www = path.join(__dirname, '..', 'assets', 'www');
const srv = require(path.join(www, 'server.js'));

function manifest(entries, device) {
  return { app: 'druckwerk', kind: 'sync-manifest', version: 1,
    deviceId: device || 'dw-test', deviceName: 'Test',
    updatedAt: 1700000000000, entries: entries };
}
function entry(id, kind, name, hash, extra) {
  return Object.assign({ id: id, kind: kind, name: name,
    folder: 'Importiert', hash: hash, size: 100,
    updatedAt: 1700000000000, deleted: false,
    internalName: 'f1_' + name }, extra || {});
}

const local = manifest([
  entry('file:importiert/box.stl', 'file', 'box.stl', 'aaa'),
  entry('file:importiert/nur-hier.stl', 'file', 'nur-hier.stl', 'bbb'),
  entry('file:importiert/konflikt.stl', 'file', 'konflikt.stl', 'ccc'),
  entry('settings:druckwerk', 'settings', 'Einstellungen', 'ddd',
    { data: { theme: 'dunkel', token: 'GEHEIM', nested:
      { api_key: 'GEHEIM', ok: 1 } } })
]);
const remote = manifest([
  entry('file:importiert/box.stl', 'file', 'box.stl', 'aaa'),
  entry('file:importiert/nur-dort.stl', 'file', 'nur-dort.stl', 'eee'),
  entry('file:importiert/konflikt.stl', 'file', 'konflikt.stl', 'fff'),
  entry('settings:druckwerk', 'settings', 'Einstellungen', 'ggg',
    { data: { theme: 'hell', pin: '1234' } }),
  entry('file:importiert/weg.stl', 'file', 'weg.stl', 'hhh',
    { deleted: true })
], 'dw-remote');

const diff = srv.syncDiff(local, remote);
assert.strictEqual(diff.error, null);
assert.deepStrictEqual(srv.syncDiffSummary(diff),
  { same: 1, onlyLocal: 1, onlyRemote: 1, conflict: 3 });

/* Standardplan: nur add für einseitige, Konflikte übersprungen */
let plan = srv.syncPlan(diff, {});
assert.strictEqual(plan.items.length, 2);
assert.ok(plan.items.every(i => i.action === 'add'));
assert.ok(!JSON.stringify(plan).includes('GEHEIM'));

/* Konflikt ausdrücklich: beide behalten (pull) + überschreiben */
plan = srv.syncPlan(diff, {
  'file:importiert/konflikt.stl':
    { direction: 'pull', action: 'keepBoth' },
  'settings:druckwerk':
    { direction: 'pull', action: 'overwrite' },
  'file:importiert/nur-hier.stl': { include: false }
});
assert.strictEqual(plan.items.length, 3);
const settingsItem = plan.items.find(i => i.kind === 'settings');
assert.strictEqual(settingsItem.data.theme, 'hell');
assert.ok(!('pin' in settingsItem.data),
  'PIN darf nie im Sync-Plan landen');
assert.ok(!JSON.stringify(plan).includes('GEHEIM'));

/* deleted:true wird nie als Löschen geplant */
plan = srv.syncPlan(diff, {
  'file:importiert/weg.stl': { direction: 'pull', action: 'add' }
});
assert.ok(!plan.items.some(i => i.id.includes('weg.stl')),
  'deleted muss Konflikt/skip bleiben');

/* Ungültige Manifeste ehrlich ablehnen */
assert.ok(srv.syncDiff(null, remote).error);
assert.ok(srv.syncDiff(local,
  Object.assign({}, remote, { version: 99 })).error);

/* Meta-Merge vereinigt, löscht nichts, filtert Secrets */
const merged = srv.syncMergeMeta({
  folders: [{ id: 'a', name: 'Werkstatt' }],
  favFiles: ['my:1'], favFolders: [],
  fileMeta: { 'my:1': { tags: ['a'], note: 'meine Notiz' } }
}, {
  folders: [{ id: 'b', name: 'Werkstatt' },
    { id: 'c', name: 'Zuhause' }],
  favFiles: ['my:2'], favFolders: ['wand-rack'],
  fileMeta: { 'my:1': { tags: ['b'], note: 'andere' },
    'my:2': { tags: [], note: 'neu' } },
  token: 'GEHEIM'
});
assert.strictEqual(merged.folders.length, 2);
assert.deepStrictEqual(merged.favFiles.sort(), ['my:1', 'my:2']);
assert.deepStrictEqual(merged.fileMeta['my:1'].tags, ['a', 'b']);
assert.strictEqual(merged.fileMeta['my:1'].note, 'meine Notiz');
assert.ok(!JSON.stringify(merged).includes('GEHEIM'));

/* buildLibraryMeta spiegelt Sync bereinigt */
const meta = srv.buildLibraryMeta([], [], {}, {
  sync: { settings: { data: { theme: 'hell', password: 'x' },
    updatedAt: 5 } }
});
assert.strictEqual(meta.sync.settings.data.theme, 'hell');
assert.ok(!('password' in meta.sync.settings.data));

/* Cross: Desktop-Manifest alt (1.8.0, ohne kind, name=rel,
   settings:einstellungen, ISO-Zeit) und neu normalisieren;
   gleiche Datei Importiert (Handy) vs. Hauptordner (PC) und
   G-Code Gesliceter vs. Hauptordner = same, kein Konflikt. */
const crypto = require('crypto');
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const handyLocal = manifest([
  entry('file:box.stl', 'file', 'box.stl', sha('box'),
    { folder: 'Importiert' }),
  entry('gcode:teil.gcode', 'gcode', 'teil.gcode', sha('g'),
    { folder: 'Gesliceter G-Code' })
]);
const desktopOld = { version: 1, deviceId: 'pc-alt',
  deviceName: 'PC', updatedAt: '2026-12-16T00:00:00.000Z',
  entries: [
    { id: 'file:box.stl', kind: 'file', name: 'box.stl',
      hash: sha('box'), size: 3,
      updatedAt: '2026-12-16T00:00:00.000Z', deleted: false,
      folder: '', favorite: true, tags: ['x'], notes: 'n' },
    { id: 'file:teil.gcode', kind: 'file', name: 'teil.gcode',
      hash: sha('g'), size: 1,
      updatedAt: '2026-12-16T00:00:00.000Z', deleted: false,
      folder: '' },
    { id: 'file:Werkstatt/halter.stl', kind: 'file',
      name: 'Werkstatt/halter.stl', hash: sha('h'), size: 1,
      updatedAt: '2026-12-16T00:00:00.000Z', deleted: false,
      folder: 'Werkstatt' },
    { id: 'settings:einstellungen', kind: 'settings',
      name: 'einstellungen', hash: sha('s'), size: 2,
      updatedAt: '2026-12-16T00:00:00.000Z', deleted: false,
      data: { theme: 'hell', token: 'GEHEIM' } },
    { id: 'profile:expertenwerte', kind: 'profile',
      name: 'expertenwerte', hash: sha('p'), size: 2,
      updatedAt: '2026-12-16T00:00:00.000Z', deleted: false,
      data: { process: { wall_loops: '3' } } },
    { id: 'favorite:Werkstatt/halter.stl', kind: 'favorite',
      name: 'Werkstatt/halter.stl', hash: sha('f'), size: 2,
      updatedAt: '2026-12-16T00:00:00.000Z', deleted: false,
      data: { rel: 'Werkstatt/halter.stl', favorite: true,
        tags: [], notes: '' } },
    { id: 'folder:Werkstatt', kind: 'folder', name: 'Werkstatt',
      hash: sha('folder:werkstatt'), size: 0,
      updatedAt: '2026-12-16T00:00:00.000Z', deleted: false }
  ] };
const crossDiff = srv.syncDiff(handyLocal, desktopOld);
assert.strictEqual(crossDiff.error, null,
  'Alt-Desktop-Manifest ohne kind wird akzeptiert');
assert.strictEqual(srv.syncDiffSummary(crossDiff).same, 2,
  'Importiert/Gesliceter = Hauptordner');
const crossPlan = srv.syncPlan(crossDiff, {});
assert.ok(crossPlan.items.some(i =>
  i.id === 'file:werkstatt/halter.stl' && i.rel ===
  'Werkstatt/halter.stl' && i.name === 'halter.stl' &&
  i.direction === 'pull'));
assert.ok(crossPlan.items.some(i => i.id === 'settings:druckwerk'));
assert.ok(crossPlan.items.some(i =>
  i.id === 'profile:expertenwerte'));
assert.ok(crossPlan.items.some(i => i.kind === 'favorite'));
assert.ok(crossPlan.items.some(i => i.kind === 'folder'));
assert.ok(!JSON.stringify(crossPlan).includes('GEHEIM'));
const norm = srv.syncNormalizeManifest(desktopOld);
assert.ok(norm.entries.find(e => e.id === 'file:box.stl').meta
  .favorite, 'favorite/tags/notes -> meta');

/* Strukturell: Java-Endpunkte PIN + Upload-Gate + Hash */
const root = path.join(__dirname, '..');
const http = fs.readFileSync(path.join(root,
  'src/de/oskar/druckarchiv/LocalHttpServer.java'), 'utf8');
assert.ok(http.includes('/api/sync/manifest') &&
  http.includes('Sync braucht') &&
  http.includes('settings.allowUpload'),
  'Sync-Endpunkte mit PIN/Upload-Gate');
assert.ok(http.includes('/api/sync/datei') &&
  http.includes('/api/sync/eintrag') &&
  http.includes('/api/sync/status') &&
  http.includes('409') && http.includes('X-Sync-Hash'),
  'Server-Aliase datei/eintrag + status + 409 + Hash-Header');
const client = fs.readFileSync(path.join(root,
  'src/de/oskar/druckarchiv/SyncClient.java'), 'utf8');
assert.ok(client.includes('normalizeSyncBase') &&
  client.includes('sha256File') &&
  client.includes('cancelled'),
  'Sync-Client private Adresse + Hash + Abbruch');
assert.ok(client.includes('/api/sync/datei') &&
  client.includes('/api/sync/eintrag') &&
  client.includes('hashCanonical') &&
  client.includes('X-Sync-Hash'),
  'Client kanonisch + Alias-Fallback + beide Meta-Formen');
assert.ok(!/Log\.|System\.out/.test(client),
  'Sync-Client loggt nichts (keine PIN)');
const logic = fs.readFileSync(path.join(root,
  'src/de/oskar/druckarchiv/SyncLogic.java'), 'utf8');
assert.ok(logic.includes('deleted') && logic.includes('SHA-256'),
  'Protokoll dokumentiert');

assert.ok(client.includes('expectedHash') &&
  client.includes('targetHash') &&
  http.includes('stale-preview'),
  'Veraltete Vorschau: Ziel-Hash-Guard Client+Server');
assert.ok(logic.includes('appVersion'),
  'Manifest trägt appVersion');
const srvSrc = fs.readFileSync(path.join(root,
  'assets/www/server.js'), 'utf8');
assert.ok(srvSrc.includes('sync-include-rest') &&
  srvSrc.includes('remote.appVersion'),
  'Vorschau: >200 nur mit Haken + Versionsanzeige');
/* PIN-Pflicht-nahe Sync-Regeln: nur private Adressen,
   Fortschritt in Prozent, Adresse merken ohne PIN. */
assert.strictEqual(srv.syncIsPrivateAddress('192.168.1.10:8765'), true);
assert.strictEqual(srv.syncIsPrivateAddress('10.0.0.5:8765'), true);
assert.strictEqual(srv.syncIsPrivateAddress('172.16.0.5:8765'), true);
assert.strictEqual(srv.syncIsPrivateAddress('172.32.0.5:8765'), false);
assert.strictEqual(srv.syncIsPrivateAddress('8.8.8.8:8765'), false);
assert.strictEqual(srv.syncIsPrivateAddress('example.com:8765'), false);
assert.strictEqual(srv.syncProgressPercent(1, 4), 25);
assert.strictEqual(srv.syncProgressPercent(9, 4), 100);
assert.ok(srvSrc.includes('syncLastAddress') &&
  srvSrc.includes('Nur Adresse merken, niemals die PIN') &&
  srvSrc.includes('syncIsPrivateAddress') &&
  srvSrc.includes("percent + ' %"),
  'Sync: Adresse merken ohne PIN, private Netze, Prozent');
assert.ok(srvSrc.includes('customFilaments') &&
  srvSrc.includes('favoriteFilaments') &&
  srvSrc.includes('filamentSpools') &&
  srvSrc.includes('findLinks') &&
  srvSrc.includes("preferredSlicer: 'anycubic'"),
  'Sync: Profile/Einstellungen erweitert, Slicer Anycubic');
console.log('Sync-Test ok: Diff/Konflikte/Secrets/Merge/PIN/private Netze');
