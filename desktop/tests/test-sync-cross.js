'use strict';
/* Cross-Tests Sync-Kompatibilität Handy<->PC (1.8.2/2.10.2):
   kanonisch file/meta/status + Aliase datei/eintrag, beide
   Richtungen, alte Server (Android 2.10.1, Desktop 1.8.0),
   Konflikt 409, Hash, Meta-Payload beide Formen, kein Löschen. */
const assert = require('assert'), fs = require('fs'), os = require('os'),
  path = require('path'), http = require('http'), crypto = require('crypto');
const sync = require('../src/lib/sync');
const { PcServer } = require('../src/lib/server');
const { PhoneClient } = require('../src/lib/phone');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const H = 'a'.repeat(64);

function readReq(req) {
  return new Promise(r => { const c = [];
    req.on('data', x => c.push(x));
    req.on('end', () => r(Buffer.concat(c))); });
}
function jsonRes(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
async function listen(srv, port) {
  await new Promise(r => srv.listen(port, '127.0.0.1', r));
  return 'http://127.0.0.1:' + port;
}
function loginLib(req, res, url) {
  if (url.pathname === '/login' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<title>DruckWerk</title>PIN'); return true;
  }
  if (url.pathname === '/login') {
    res.writeHead(302, { 'Set-Cookie':
      'druckwerk_session=abc_DEF-123; Path=/' }); res.end();
    return true;
  }
  if (url.pathname === '/api/bibliothek') {
    jsonRes(res, 200, { allowUpload: true, files: [] }); return true;
  }
  return false;
}

(async () => {
  /* ---- Kanonischer Daten-Hash: Vektoren wie Java ---- */
  assert.strictEqual(sync.canonicalStringify(
    { b: 1.0, a: 'ü"x\n', c: [true, null, 2.5] }),
    '{"a":"ü\\"x\\n","b":1,"c":[true,null,2.5]}');
  assert.strictEqual(sync.entryId('file', 'Importiert', 'Box.STL'),
    'file:box.stl');
  assert.strictEqual(sync.entryId('gcode', 'Gesliceter G-Code', 'A.gcode'),
    'gcode:a.gcode');
  assert.strictEqual(sync.entryId('settings', '', 'Einstellungen'),
    'settings:druckwerk');

  /* ---- Android-Manifest -> Desktop validate/diff ---- */
  const androidManifest = { app: 'druckwerk', kind: 'sync-manifest',
    version: 1, deviceId: 'handy', deviceName: 'Handy/Tablet',
    updatedAt: 1700000000000, entries: [
      { id: 'file:box.stl', kind: 'file', name: 'box.stl',
        rel: 'box.stl', folder: 'Importiert', hash: sha('box'),
        size: 3, updatedAt: 1700000000000, deleted: false,
        internalName: 'f1_box.stl',
        meta: { folder: 'Importiert', tags: ['a'], note: 'n',
          favorite: true } },
      { id: 'gcode:teil.gcode', kind: 'gcode', name: 'teil.gcode',
        folder: 'Gesliceter G-Code', hash: sha('g'), size: 1,
        updatedAt: 1700000000000, deleted: false },
      { id: 'meta:druckwerk', kind: 'meta',
        name: 'Bibliothek-Metadaten', hash: H, size: 2,
        updatedAt: 1700000000000, deleted: false,
        data: { folders: [{ id: 'x', name: 'Werkstatt' }],
          favFiles: [], token: 'GEHEIM' } },
      { id: 'settings:druckwerk', kind: 'settings',
        name: 'Einstellungen', hash: H, size: 2,
        updatedAt: 1700000000000, deleted: false,
        data: { theme: 'hell', uiMode: 'einfach', pin: '1234' } },
      { id: 'profile:druckwerk', kind: 'profile',
        name: 'Slicer-Profile', hash: H, size: 2,
        updatedAt: 1700000000000, deleted: false,
        data: { sliceProfilesV15: [{ name: 'PETG' }] } },
      { id: 'file:weg.stl', kind: 'file', name: 'weg.stl',
        folder: 'Importiert', hash: sha('w'), size: 1,
        updatedAt: 1700000000000, deleted: true }
    ] };
  const remote = sync.validateManifest(androidManifest);
  assert.ok(!JSON.stringify(remote).includes('GEHEIM'));
  assert.ok(remote.entries.some(e => e.kind === 'meta'));
  assert.ok(remote.entries.some(e => e.kind === 'gcode' &&
    e.id === 'gcode:teil.gcode'));
  const box = remote.entries.find(e => e.id === 'file:box.stl');
  assert.ok(box.favorite && box.notes === 'n' && box.rel === 'box.stl');
  const localSame = { entries: [
    { id: 'file:box.stl', kind: 'file', name: 'box.stl', rel: 'box.stl',
      hash: sha('box'), size: 3, updatedAtMs: 1, deleted: false },
    { id: 'gcode:teil.gcode', kind: 'gcode', name: 'teil.gcode',
      rel: 'teil.gcode', hash: sha('g'), size: 1, updatedAtMs: 1,
      deleted: false } ] };
  const diff = sync.diffManifests(localSame, remote);
  assert.strictEqual(diff.summary.gleich, 2,
    'Importiert/Gesliceter = Hauptordner: gleich erkannt');
  assert.ok(diff.conflicts.some(c => c.id === 'file:weg.stl'),
    'deleted:true ist Konflikt');
  const plan = sync.planSync(diff,
    { 'file:weg.stl': 'overwrite' }, { direction: 'beide' });
  assert.ok(plan.some(a => a.type === 'ueberspringen' &&
    a.entry.id === 'file:weg.stl'), 'deleted wird nie übertragen/gelöscht');
  /* Android-Daten anwenden: Mapping + Import-Kopie, keine Secrets */
  let patch = sync.applyDataEntry({ settings: {} },
    remote.entries.find(e => e.kind === 'settings'));
  assert.strictEqual(patch.settings.theme, 'hell');
  assert.ok(!JSON.stringify(patch).includes('1234'));
  patch = sync.applyDataEntry({ settings: {} },
    remote.entries.find(e => e.kind === 'meta'));
  assert.deepStrictEqual(patch.syncFolders, ['Werkstatt']);
  patch = sync.applyDataEntry({ settings: {} },
    remote.entries.find(e => e.kind === 'profile'));
  assert.ok(patch.settings.syncImportedProfile.sliceProfilesV15);
  console.log('Cross Manifest/Diff/Meta OK');

  /* ---- Echter PC-Server: kanonisch + Aliase ---- */
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-cross-'));
  fs.mkdirSync(path.join(root, 'Werkstatt'));
  fs.writeFileSync(path.join(root, 'Werkstatt', 'halter.stl'), 'solid a');
  fs.writeFileSync(path.join(root, 'box.gcode'), ';g\n');
  let store = { libraryRoot: root, favorites: [], libraryMeta: {},
    settings: { theme: 'original' } };
  const srv = new PcServer(() => ({ pin: '1234', allowUpload: true,
    libraryRoot: root, favorites: store.favorites,
    deviceId: 'pc-1', deviceName: 'Test-PC',
    getSyncStore: () => store,
    applySyncEntry: (entry, action) => {
      const p = sync.applyDataEntry(store, entry, { action });
      delete p.syncFolders;
      store = { ...store, ...p };
    } }));
  await srv.start(18771);
  try {
    const phone = new PhoneClient();
    await phone.connect('http://127.0.0.1:18771', '1234');
    const status = await phone.syncStatus();
    assert.ok(status.ok && status.kind === 'sync-status' &&
      status.endpoints.includes('/api/sync/file'));
    const man = await phone.syncManifest();
    assert.strictEqual(man.kind, 'sync-manifest');
    /* Download kanonisch per id + Alias per path (roh) */
    const dl = await phone.syncDownload({ id: 'file:werkstatt/halter.stl',
      kind: 'file', name: 'halter.stl', rel: 'Werkstatt/halter.stl',
      folder: 'Werkstatt' });
    assert.strictEqual(dl.toString(), 'solid a');
    let res = await phone.request(
      '/api/sync/datei?path=' + encodeURIComponent('Werkstatt/halter.stl'));
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('x-sync-hash'), sha('solid a'));
    assert.strictEqual((await res.text()), 'solid a');
    res = await phone.request('/api/sync/gibtsnicht');
    assert.strictEqual(res.status, 404);
    assert.ok((await res.json()).error);
    /* Upload kanonisch: add, idempotent, 409, keepBoth, overwrite */
    let r = await phone.syncUploadFile('Neu/teil.stl',
      Buffer.from('solid neu'), { action: 'add' });
    assert.ok(r.ok && r.hash === sha('solid neu') &&
      fs.existsSync(path.join(root, 'Neu', 'teil.stl')));
    r = await phone.syncUploadFile('Neu/teil.stl',
      Buffer.from('solid neu'), { action: 'add' });
    assert.ok(r.vorhanden, 'gleicher Hash idempotent');
    await assert.rejects(() => phone.syncUploadFile('Neu/teil.stl',
      Buffer.from('anders'), { action: 'add' }), /anderem Inhalt/);
    assert.strictEqual(fs.readFileSync(
      path.join(root, 'Neu', 'teil.stl'), 'utf8'), 'solid neu');
    r = await phone.syncUploadFile('Neu/teil.stl',
      Buffer.from('anders'), { action: 'keepBoth' });
    assert.ok(r.kopie && fs.existsSync(path.join(root, r.kopie)));
    r = await phone.syncUploadFile('Neu/teil.stl',
      Buffer.from('version2'), { action: 'overwrite' });
    assert.ok(r.backup && fs.existsSync(path.join(root, r.backup)));
    /* Hash-Mismatch roh: 400, nichts geschrieben */
    res = await phone.request('/api/sync/file?rel=' +
      encodeURIComponent('Neu/boese.stl') + '&kind=file&name=boese.stl' +
      '&action=add&hash=' + '0'.repeat(64),
      { method: 'POST', headers: { Origin: phone.base },
        body: Buffer.from('x') });
    assert.strictEqual(res.status, 400);
    assert.ok(!fs.existsSync(path.join(root, 'Neu', 'boese.stl')));
    /* Meta kanonisch (Client) + Alias mit alter entry-Form (roh) */
    await phone.syncSendEntry({ id: 'settings:druckwerk',
      kind: 'settings', name: 'Einstellungen',
      data: { theme: 'hell', haToken: 'GEHEIM' } });
    assert.strictEqual(store.settings.theme, 'hell');
    res = await phone.request('/api/sync/eintrag', { method: 'POST',
      headers: { 'Content-Type': 'application/json',
        Origin: phone.base },
      body: JSON.stringify({ entry: { kind: 'favorite',
        name: 'Werkstatt/halter.stl',
        data: { rel: 'Werkstatt/halter.stl', favorite: true,
          tags: ['x'], notes: 'n' } } }) });
    assert.strictEqual(res.status, 200);
    assert.ok(store.favorites.includes('Werkstatt/halter.stl'));
    await phone.syncSendEntry({ id: 'meta:druckwerk', kind: 'meta',
      name: 'Bibliothek-Metadaten',
      data: { folders: [{ name: 'VomHandy' }] } });
    assert.ok(store.settings.syncImportedMeta);
    console.log('Cross PC-Server kanonisch+Alias OK');
  } finally { await srv.stop(); }

  /* ---- Mock-Android NEU (2.10.2-Spec) <-> PhoneClient ---- */
  const handyFiles = new Map([['file:box.stl',
    { name: 'box.stl', folder: 'Importiert', body: Buffer.from('box') }]]);
  const handyMeta = [];
  const androidNew = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (loginLib(req, res, url)) return;
    const p = { '/api/sync/datei': '/api/sync/file',
      '/api/sync/eintrag': '/api/sync/meta' }[url.pathname] || url.pathname;
    if (p === '/api/sync/status')
      return jsonRes(res, 200, { ok: true, kind: 'sync-status',
        version: 1, allowUpload: true });
    if (p === '/api/sync/manifest') return jsonRes(res, 200,
      { app: 'druckwerk', kind: 'sync-manifest', version: 1,
        deviceId: 'handy', deviceName: 'Handy/Tablet',
        updatedAt: Date.now(),
        entries: [...handyFiles.entries()].map(([id, f]) => ({
          id, kind: 'file', name: f.name, rel: f.name,
          folder: f.folder, hash: sha(f.body), size: f.body.length,
          updatedAt: Date.now(), deleted: false })) });
    if (p === '/api/sync/file' && req.method === 'GET') {
      const f = handyFiles.get(url.searchParams.get('id'));
      if (!f) return jsonRes(res, 404, { error: 'nicht gefunden' });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream',
        'X-Sync-Hash': sha(f.body) });
      return res.end(f.body);
    }
    if (p === '/api/sync/file' && req.method === 'POST') {
      const body = await readReq(req);
      const q = url.searchParams;
      if (q.get('hash') !== sha(body))
        return jsonRes(res, 400, { error: 'Hash falsch' });
      const id = q.get('id');
      const existing = handyFiles.get(id);
      if (existing && sha(existing.body) !== sha(body) &&
          q.get('action') === 'add')
        return jsonRes(res, 409, { error: 'Konflikt', code: 'conflict' });
      handyFiles.set(id, { name: q.get('name'),
        folder: q.get('folder'), body });
      return jsonRes(res, 200, { ok: true, id, hash: sha(body) });
    }
    if (p === '/api/sync/meta' && req.method === 'POST') {
      const payload = JSON.parse((await readReq(req)).toString());
      const raw = payload.entry || payload;
      if (!['meta', 'settings', 'profile', 'favorite', 'folder']
          .includes(raw.kind))
        return jsonRes(res, 400, { error: 'Art unbekannt' });
      handyMeta.push(payload);
      return jsonRes(res, 200, { ok: true, kind: raw.kind });
    }
    return jsonRes(res, 404, { error: 'nicht gefunden' });
  });
  const baseNew = await listen(androidNew, 18772);
  try {
    const phone = new PhoneClient();
    await phone.connect(baseNew, '1234');
    assert.ok((await phone.syncStatus()).ok);
    const man = sync.validateManifest(await phone.syncManifest());
    assert.strictEqual(man.entries[0].id, 'file:box.stl');
    assert.strictEqual((await phone.syncDownload(man.entries[0]))
      .toString(), 'box');
    await phone.syncUploadFile('Werkstatt/neu.stl',
      Buffer.from('solid neu'), { action: 'add' });
    assert.ok(handyFiles.has('file:werkstatt/neu.stl'));
    await assert.rejects(() => phone.syncUploadFile('box.stl',
      Buffer.from('anders'), { action: 'add' }), /Konflikt/);
    await phone.syncUploadFile('box.stl', Buffer.from('anders'),
      { action: 'overwrite' });
    for (const kind of ['settings', 'profile', 'favorite', 'folder',
        'meta']) {
      await phone.syncSendEntry({ id: kind + ':x', kind,
        name: kind === 'folder' ? 'Werkstatt' : 'Test',
        data: kind === 'folder' ? { name: 'Werkstatt' }
          : { theme: 'hell', token: 'GEHEIM' } });
    }
    assert.strictEqual(handyMeta.length, 5);
    assert.ok(!JSON.stringify(handyMeta).includes('GEHEIM'),
      'Secrets nie im Meta-Payload');
    assert.ok(handyMeta.every(m => m.entry && m.kind && m.hashCanonical),
      'beide Payload-Formen + Hash');
    console.log('Cross Mock-Android neu OK');
  } finally { androidNew.close(); }

  /* ---- Mock-Android ALT 2.10.1: nur file/meta, id-Download,
         Upload braucht kind/name/hash/action, Meta nur
         meta/settings/profile als {kind,action,data} ---- */
  const oldHandy = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (loginLib(req, res, url)) return;
    if (url.pathname === '/api/sync/manifest')
      return jsonRes(res, 200, androidManifest);
    if (url.pathname === '/api/sync/file' && req.method === 'GET') {
      if (url.searchParams.get('id') !== 'file:box.stl')
        return jsonRes(res, 404, { error: 'nicht gefunden' });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end('box');
    }
    if (url.pathname === '/api/sync/file' && req.method === 'POST') {
      const body = await readReq(req);
      const q = url.searchParams;
      if (!q.get('kind') || !q.get('name') || q.get('hash') !== sha(body))
        return jsonRes(res, 400, { error: 'Hash/Art fehlt' });
      return jsonRes(res, 200, { ok: true });
    }
    if (url.pathname === '/api/sync/meta' && req.method === 'POST') {
      const payload = JSON.parse((await readReq(req)).toString());
      if (!['meta', 'settings', 'profile'].includes(payload.kind) ||
          !payload.data || typeof payload.data !== 'object')
        return jsonRes(res, 400, { error: 'Unbekannte Sync-Art.' });
      return jsonRes(res, 200, { ok: true });
    }
    res.writeHead(405); res.end('nicht erlaubt');
  });
  const baseOld = await listen(oldHandy, 18773);
  try {
    const phone = new PhoneClient();
    await phone.connect(baseOld, '1234');
    const man = sync.validateManifest(await phone.syncManifest());
    assert.strictEqual((await phone.syncDownload(
      man.entries.find(e => e.id === 'file:box.stl'))).toString(), 'box');
    await phone.syncUploadFile('neu.stl', Buffer.from('solid'),
      { action: 'add' });
    await phone.syncSendEntry({ id: 'settings:druckwerk',
      kind: 'settings', name: 'Einstellungen', data: { theme: 'hell' } });
    await assert.rejects(() => phone.syncSendEntry(
      { id: 'favorite:x.stl', kind: 'favorite', name: 'x.stl',
        data: { rel: 'x.stl', favorite: true } }),
      /Unbekannte Sync-Art/);
    console.log('Cross Mock-Android alt (2.10.1) OK');
  } finally { oldHandy.close(); }

  /* ---- Mock-Desktop ALT 1.8.0: nur datei/eintrag/status,
         Manifest ohne kind, unbekannt = 200 HTML-Shell ---- */
  const oldPcMeta = [];
  const oldPc = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (loginLib(req, res, url)) return;
    if (url.pathname === '/api/sync/status')
      return jsonRes(res, 200, { ok: true, version: 1 });
    if (url.pathname === '/api/sync/manifest')
      return jsonRes(res, 200, { version: 1, deviceId: 'pc-alt',
        deviceName: 'PC alt', updatedAt: new Date().toISOString(),
        entries: [{ id: 'file:Werkstatt/halter.stl', kind: 'file',
          name: 'Werkstatt/halter.stl', hash: sha('solid a'),
          size: 7, updatedAt: new Date().toISOString(),
          deleted: false, folder: 'Werkstatt', favorite: false,
          tags: [], notes: '' },
        { id: 'settings:einstellungen', kind: 'settings',
          name: 'einstellungen', hash: H, size: 2,
          updatedAt: new Date().toISOString(), deleted: false,
          data: { theme: 'hell' } }] });
    if (url.pathname === '/api/sync/datei' && req.method === 'GET') {
      if (!url.searchParams.get('path'))
        return jsonRes(res, 404, { error: 'nicht gefunden' });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end('solid a');
    }
    if (url.pathname === '/api/sync/datei' && req.method === 'POST') {
      await readReq(req);
      return jsonRes(res, 200, { ok: true,
        name: url.searchParams.get('name') });
    }
    if (url.pathname === '/api/sync/eintrag' && req.method === 'POST') {
      const payload = JSON.parse((await readReq(req)).toString());
      if (!payload.entry) return jsonRes(res, 400, { error: 'entry fehlt' });
      oldPcMeta.push(payload.entry);
      return jsonRes(res, 200, { ok: true });
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>DruckWerk</title>Shell');
  });
  const baseOldPc = await listen(oldPc, 18774);
  try {
    const phone = new PhoneClient();
    await phone.connect(baseOldPc, '1234');
    const man = sync.validateManifest(await phone.syncManifest());
    assert.strictEqual(man.entries[0].id, 'file:werkstatt/halter.stl');
    assert.strictEqual(man.entries[1].id, 'settings:druckwerk');
    assert.strictEqual((await phone.syncDownload(man.entries[0]))
      .toString(), 'solid a', 'HTML-Antwort -> Alias datei');
    await phone.syncUploadFile('neu.stl', Buffer.from('solid'),
      { action: 'add' });
    await phone.syncSendEntry({ id: 'settings:druckwerk',
      kind: 'settings', name: 'Einstellungen', data: { theme: 'hell' } });
    assert.strictEqual(oldPcMeta.length, 1);
    console.log('Cross Mock-Desktop alt (1.8.0) OK');
  } finally { oldPc.close(); }

  console.log('Sync-Cross-Test OK: beide Richtungen, Aliase, Alt-Server');
})().catch(e => { console.error(e); process.exit(1); });
