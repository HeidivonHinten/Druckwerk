'use strict';
// PC-als-Server: nur private Netze, PIN-Pflicht, standardmäßig aus.
const http = require('http'), fs = require('fs'), path = require('path'),
  crypto = require('crypto'), os = require('os');
const { scanLibrary, scanLibraryAsync } = require('./scan');
const syncLib = require('./sync');

function isPrivateIp(ip) {
  ip = String(ip || '').replace('::ffff:', '').toLowerCase().split('%')[0];
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (ip.startsWith('fe80:') || ip.startsWith('fc') && ip.includes(':') ||
      ip.startsWith('fd') && ip.includes(':')) return true;
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(isNaN)) return false;
  return p[0] === 10 || p[0] === 192 && p[1] === 168 ||
    p[0] === 172 && p[1] >= 16 && p[1] <= 31 ||
    p[0] === 100 && p[1] >= 64 && p[1] <= 127 ||
    p[0] === 169 && p[1] === 254;
}
function localAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const a of list || [])
      if (a.family === 'IPv4' && !a.internal && isPrivateIp(a.address))
        out.push({ name, address: a.address });
  return out;
}
/* PIN nur als gesalzener Hash vergleichen, nie Klartext loggen/
   speichern. st.pin (Alt-Tests) oder st.pinHash 'salz:hash'. */
function pinOk(st, pin) {
  if (!pin) return false;
  if (st.pinHash) {
    const [salt, hash] = String(st.pinHash).split(':');
    if (!salt || !hash) return false;
    const got = crypto.createHash('sha256')
      .update(salt + ':' + pin).digest('hex');
    return got.length === hash.length &&
      crypto.timingSafeEqual(Buffer.from(got), Buffer.from(hash));
  }
  if (!st.pin) return false;
  return crypto.timingSafeEqual(
    Buffer.from(crypto.createHash('sha256').update(pin).digest('hex')),
    Buffer.from(crypto.createHash('sha256').update(st.pin).digest('hex')));
}
function downloadHeader(full) {
  const name = path.basename(full);
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '_');
  return 'attachment; filename="' + ascii +
    '"; filename*=UTF-8\'\'' + encodeURIComponent(name);
}
function uniqueSibling(full) {
  if (!fs.existsSync(full)) return full;
  const ext = path.extname(full);
  const base = full.slice(0, full.length - ext.length);
  let n = 2;
  while (fs.existsSync(base + ' (' + n + ')' + ext)) n++;
  return base + ' (' + n + ')' + ext;
}
/* Neue PINs: 6–10 Ziffern, nicht alle gleich. Eine schon
   gesetzte alte PIN bleibt gültig (kein Aussperren), nur
   Neuvergabe wird geprüft. Rate-Limit: pinFails unten
   (10 Fehlversuche je IP -> 5 Minuten Sperre). */
function serverPinFormatError(pin) {
  pin = String(pin || '');
  if (pin.length < 6 || pin.length > 10)
    return 'Die PIN braucht 6 bis 10 Ziffern.';
  if (!/^\d+$/.test(pin))
    return 'Die PIN darf nur aus Ziffern bestehen.';
  if (pin.split('').every(c => c === pin[0]))
    return 'Die PIN darf nicht aus lauter gleichen Ziffern bestehen.';
  return null;
}
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.createHash('sha256')
    .update(salt + ':' + pin).digest('hex');
}
class PcServer {
  constructor(getState, opts = {}) {
    this.getState = getState; this.server = null;
    this.sessions = new Map();
    this.pinFails = new Map(); /* IP -> {count, until} */
    this.fetchImpl = opts.fetchImpl || null;
  }
  pinRateLimited(ip) {
    const e = this.pinFails.get(ip);
    return !!(e && e.count >= 10 && e.until > Date.now());
  }
  pinFailed(ip) {
    const now = Date.now();
    const e = this.pinFails.get(ip) || { count: 0, until: 0 };
    if (e.until < now) e.count = 0;
    e.count++; e.until = now + 5 * 60 * 1000;
    this.pinFails.set(ip, e);
    if (this.pinFails.size > 200) this.pinFails.clear();
  }
  pruneSessions() {
    const now = Date.now();
    for (const [token, exp] of this.sessions)
      if (exp <= now) this.sessions.delete(token);
    while (this.sessions.size > 50)
      this.sessions.delete(this.sessions.keys().next().value);
  }
  sessionCount() { this.pruneSessions(); return this.sessions.size; }
  start(port) {
    port = Number(port);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      return Promise.reject(new Error(
        'Port muss eine ganze Zahl von 1 bis 65535 sein, z. B. 8765.'));
    /* PIN-Pflicht hart: ohne gesetzte PIN startet der Server
       gar nicht (standardmäßig aus, nur privates Netz). */
    const st = this.getState() || {};
    if (!st.pinHash && !(st.pin && String(st.pin).length >= 4))
      return Promise.reject(new Error(
        'Bitte zuerst eine PIN mit 6 bis 10 Ziffern festlegen. ' +
        'Der Server startet nie ohne PIN.'));
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this.handle(req, res).catch(e => {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Fehler: ' + e.message);
      }));
      this.server.once('error', reject);
      this.server.listen(port, '0.0.0.0', () => resolve(this.addresses(port)));
    });
  }
  stop() {
    /* Ausschalten heißt: Sitzungen weg, Verbindungen zu. */
    this.sessions.clear(); this.pinFails.clear();
    return new Promise(r => {
      if (!this.server) return r();
      const srv = this.server; this.server = null;
      if (srv.closeAllConnections) srv.closeAllConnections();
      srv.close(() => r());
    });
  }
  addresses(port) { return localAddresses().map(a => ({ ...a, url: `http://${a.address}:${port}/` })); }
  authed(req) {
    const m = /(?:^|;\s*)druckwerk_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
    if (!m) return false;
    const exp = this.sessions.get(m[1]);
    return exp && exp > Date.now();
  }
  async handle(req, res) {
    const st = this.getState();
    const url = new URL(req.url, 'http://x');
    const ip = req.socket.remoteAddress;
    if (!isPrivateIp(ip)) { res.writeHead(403); return res.end('Nur privates Netz: Heimnetz, Hotspot oder VPN.'); }
    const json = (code, obj) => { res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store' });
      res.end(JSON.stringify(obj)); };
    this.pruneSessions();
    if (this.pinRateLimited(ip) &&
url.pathname === '/login')
      return json(429, { error: 'Zu viele falsche PIN-Versuche. ' +
        'Bitte 5 Minuten warten.' });
    if (url.pathname === '/login' && req.method === 'POST') {
      const body = await readBody(req, 4096);
      const pin = new URLSearchParams(body.toString()).get('pin') || '';
      const ok = pinOk(st, pin);
      if (!ok) { this.pinFailed(ip);
        return json(401, { error: 'PIN stimmt nicht.' }); }
      this.pinFails.delete(ip);
      const token = crypto.randomBytes(32).toString('base64url'); // wie Android
      this.sessions.set(token, Date.now() + 12 * 3600 * 1000);
      res.writeHead(200, { 'Content-Type': 'application/json',
        'Set-Cookie': `druckwerk_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${12*3600}` });
      return res.end('{"ok":true}');
    }
    if (!this.authed(req)) {
      if (url.pathname.startsWith('/api/')) return json(401, { error: 'Bitte PIN eingeben.' });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(loginPage());
    }
    if (url.pathname === '/api/bibliothek') {
      if (!st.libraryRoot) return json(200, { files: [], folders: [],
        counts: { total: 0 }, allowUpload: !!st.allowUpload,
        hinweis: 'Kein Bibliotheks-Ordner gewählt. In DruckWerk Desktop unter Bibliothek wählen.' });
      const lib = await scanLibraryAsync(st.libraryRoot);
      const favs = new Set(st.favorites || []);
      return json(200, { counts: lib.counts, folders: lib.folders,
        allowUpload: !!st.allowUpload,
        files: lib.files.map(f => ({ name: f.name, rel: f.rel,
          folder: f.folder, type: f.type, size: f.size,
          favorite: favs.has(f.rel) })) });
    }
    if (url.pathname === '/api/favorit' && req.method === 'POST') {
      const body = await readBody(req, 4096);
      let rel = '';
      try { rel = JSON.parse(body.toString()).rel || ''; } catch {}
      if (!rel || !safeJoin(st.libraryRoot, rel))
        return json(400, { error: 'Datei nicht gefunden.' });
      const favorites = typeof st.toggleFavorite === 'function'
        ? st.toggleFavorite(rel) : (st.favorites || []);
      return json(200, { ok: true, favorites });
    }
    /* Sync kanonisch file/meta/status + Aliase datei/eintrag. */
    const syncPath = { '/api/sync/datei': '/api/sync/file',
      '/api/sync/eintrag': '/api/sync/meta' }[url.pathname] ||
      url.pathname;
    if (syncPath === '/api/sync/status' && req.method === 'GET') {
      return json(200, { ok: true, app: 'druckwerk',
        kind: 'sync-status', version: syncLib.SYNC_VERSION,
        deviceId: st.deviceId || 'desktop',
        deviceName: st.deviceName || 'DruckWerk Desktop',
        allowUpload: !!st.allowUpload,
        endpoints: syncLib.SYNC_ENDPOINTS });
    }
    if (syncPath === '/api/sync/manifest' && req.method === 'GET') {
      const store = typeof st.getSyncStore === 'function'
        ? st.getSyncStore() : { libraryRoot: st.libraryRoot,
            favorites: st.favorites || [], settings: {} };
      const manifest = await syncLib.buildManifest(store, {
        deviceId: st.deviceId || 'desktop',
        deviceName: st.deviceName || 'DruckWerk Desktop' });
      return json(200, manifest);
    }
    if (syncPath === '/api/sync/file' && req.method === 'GET') {
      /* id (kanonisch) bevorzugt, sonst path/rel/name+folder. */
      let rel = url.searchParams.get('path') ||
        url.searchParams.get('rel') || '';
      const id = url.searchParams.get('id') || '';
      if (id && st.libraryRoot) {
        const store = typeof st.getSyncStore === 'function'
          ? st.getSyncStore() : { libraryRoot: st.libraryRoot,
              favorites: st.favorites || [], settings: {} };
        const manifest = await syncLib.buildManifest(store, {
          deviceId: st.deviceId || 'desktop',
          deviceName: st.deviceName || 'DruckWerk Desktop' });
        const entry = manifest.entries.find(e => e.id ===
          id.toLowerCase());
        if (entry && syncLib.FILE_KINDS.includes(entry.kind))
          rel = entry.path || entry.rel;
        else if (!rel)
          return json(404, { error: 'Datei nicht im Sync-Stand gefunden. Bitte Sync-Vorschau neu laden.', code: 'not-found', id });
      }
      if (!rel && url.searchParams.get('name')) {
        const folder = url.searchParams.get('folder') || '';
        rel = (folder ? folder + '/' : '') +
          url.searchParams.get('name');
      }
      const full = safeJoin(st.libraryRoot, rel);
      if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile())
        return json(404, { error: 'Datei nicht gefunden. Sync-Vorschau neu laden.', code: 'not-found' });
      const hash = await syncLib.hashFile(full);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream',
        'Content-Length': fs.statSync(full).size,
        'X-DruckWerk-Sync': '1', 'X-Sync-Hash': hash,
        'X-Content-SHA256': hash, ETag: '"' + hash + '"',
        'Cache-Control': 'no-store',
        'Content-Disposition': downloadHeader(full) });
      const stream = fs.createReadStream(full);
      stream.on('error', () => res.destroy());
      return stream.pipe(res);
    }
    if (syncPath === '/api/sync/file' && req.method === 'POST') {
      if (!st.allowUpload)
        return json(403, { error: 'Upload/Sync-Senden ist in DruckWerk Desktop ausgeschaltet. Bitte am PC im Server-Reiter „Upload erlauben“ einschalten.' });
      if (!st.libraryRoot)
        return json(400, { error: 'Kein Bibliotheks-Ordner am PC gewählt.' });
      /* Ziel: rel/path, sonst folder+name, sonst name (alt). */
      let relRaw = url.searchParams.get('rel') ||
        url.searchParams.get('path') || '';
      const nameParam = url.searchParams.get('name') || '';
      const folderParam = url.searchParams.get('folder') || '';
      if (!relRaw && nameParam)
        relRaw = nameParam.includes('/') ? nameParam
          : (folderParam && folderParam.toLowerCase() !== 'importiert'
              ? folderParam + '/' + nameParam : nameParam);
      const rel = syncLib.safeRel(relRaw);
      if (!rel || !/\.(stl|3mf|gcode|gco|bgcode|step|stp|obj|amf|scad|f3d)$/i.test(rel))
        return json(400, { error: 'Ungültiger Dateiname für Sync. Nur STL, 3MF, G-Code oder CAD in Unterordnern der Bibliothek.' });
      const kind = syncLib.kindForName(rel,
        url.searchParams.get('kind') || 'file');
      const action = url.searchParams.get('action') ||
        (url.searchParams.get('overwrite') === '1' ? 'overwrite' : 'add');
      let body = await readBody(req, 256 * 1024 * 1024);
      const ct = String(req.headers['content-type'] || '');
      const bm = /boundary=(.+)$/.exec(ct);
      if (ct.includes('multipart/form-data') && bm) {
        const boundary = bm[1].replace(/^"|"$/g, '');
        const headEnd = body.indexOf('\r\n\r\n');
        const tail = body.lastIndexOf('\r\n--' + boundary);
        if (headEnd < 0 || tail <= headEnd)
          return json(400, { error: 'Keine Datei im Sync-Upload gefunden.' });
        body = body.slice(headEnd + 4, tail);
      }
      if (!body.length)
        return json(400, { error: 'Datei ist leer – nichts übernommen.' });
      const hash = syncLib.sha256(body);
      const expected = (url.searchParams.get('hash') ||
        req.headers['x-sync-hash'] ||
        req.headers['x-content-sha256'] || '').toLowerCase();
      if (expected && expected !== hash)
        return json(400, { error: 'Prüfsumme (SHA-256) stimmt nicht – nichts übernommen.', code: 'hash-mismatch' });
      const base = rel.split('/').pop();
      const folder = rel.includes('/')
        ? rel.slice(0, rel.lastIndexOf('/')) : folderParam;
      const id = url.searchParams.get('id') ||
        syncLib.entryId(kind, folder, base);
      const full = safeJoin(st.libraryRoot, rel);
      if (!full) return json(400, { error: 'Dateipfad ist nicht erlaubt.' });
      const reply = (extra) => json(200, { ok: true, id, kind,
        name: base, folder, rel, hash, size: body.length,
        action, ...extra });
      if (fs.existsSync(full)) {
        const oldHash = await syncLib.hashFile(full);
        if (oldHash === hash)
          return reply({ vorhanden: true });
        if (action === 'keepBoth' || action === 'keep-both') {
          let copyRel = syncLib.conflictCopyName(rel, 'sync');
          let copyFull = uniqueSibling(safeJoin(st.libraryRoot, copyRel));
          copyRel = path.relative(st.libraryRoot, copyFull)
            .split(path.sep).join('/');
          fs.mkdirSync(path.dirname(copyFull), { recursive: true });
          fs.writeFileSync(copyFull, body);
          return reply({ rel: copyRel, kopie: copyRel });
        }
        if (action !== 'overwrite')
          return json(409, { error: 'Datei gibt es schon mit anderem Inhalt: ' + rel + '. Bitte im Sync „Beide behalten“ oder „Überschreiben“ wählen – nichts wurde geändert.',
            code: 'conflict', id, rel, hash: oldHash });
        /* Überschreiben nur mit Sicherungskopie der alten Datei. */
        let backupRel = syncLib.conflictCopyName(rel, 'vorher-pc');
        const backupFull = uniqueSibling(
          safeJoin(st.libraryRoot, backupRel));
        backupRel = path.relative(st.libraryRoot, backupFull)
          .split(path.sep).join('/');
        fs.mkdirSync(path.dirname(backupFull), { recursive: true });
        fs.copyFileSync(full, backupFull);
        const tmp = full + '.druckwerk-sync-tmp';
        fs.writeFileSync(tmp, body);
        fs.renameSync(tmp, full);
        return reply({ backup: backupRel });
      }
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const tmp = full + '.druckwerk-sync-tmp';
      fs.writeFileSync(tmp, body);
      fs.renameSync(tmp, full);
      return reply({});
    }
    if (syncPath === '/api/sync/meta' && req.method === 'POST') {
      if (!st.allowUpload)
        return json(403, { error: 'Sync-Senden ist in DruckWerk Desktop ausgeschaltet (Upload erlauben).' });
      const body = await readBody(req, 2 * 1024 * 1024);
      let payload = null;
      try { payload = JSON.parse(body.toString()); } catch {}
      if (!payload || typeof payload !== 'object')
        return json(400, { error: 'Sync-Daten nicht lesbar.' });
      /* Beide Formen: {entry:{kind,name,data}} (alt) und
         {kind,action,data,name,id,hash} (kanonisch). */
      const raw = payload.entry && typeof payload.entry === 'object'
        ? payload.entry : payload;
      const kind = String(raw.kind || payload.kind || '');
      if (!syncLib.DATA_KINDS.includes(kind))
        return json(400, { error: 'Sync-Eintrag nicht lesbar oder nicht erlaubt.' });
      const action = String(payload.action || raw.action || 'add');
      let data = raw.data !== undefined ? raw.data : payload.data;
      if (data === undefined && kind === 'folder')
        data = { name: raw.name || payload.name || '' };
      if (data === undefined)
        return json(400, { error: 'Sync-Daten fehlen.' });
      const cleanData = syncLib.stripSecrets(data);
      const hashInfo = syncLib.dataHash(cleanData);
      const expected = String(payload.hash || raw.hash ||
        req.headers['x-sync-hash'] || '').toLowerCase();
      if (payload.hashCanonical && expected &&
          expected !== hashInfo.hash)
        return json(400, { error: 'Prüfsumme (SHA-256) der Sync-Daten stimmt nicht – nichts übernommen.', code: 'hash-mismatch' });
      const entry = { id: raw.id || payload.id ||
          syncLib.entryId(kind, '', raw.name || payload.name || kind),
        kind, name: String(raw.name || payload.name || kind),
        hash: hashInfo.hash, size: hashInfo.size,
        updatedAt: raw.updatedAt || new Date().toISOString(),
        updatedAtMs: raw.updatedAtMs || Date.now(),
        deleted: false, data: cleanData };
      if (kind === 'folder') {
        const dir = safeJoin(st.libraryRoot, entry.name);
        if (dir) fs.mkdirSync(dir, { recursive: true });
        return json(200, { ok: true, id: entry.id, kind,
          name: entry.name, hash: entry.hash, action });
      }
      if (typeof st.applySyncEntry !== 'function')
        return json(501, { error: 'Dieser PC kann Sync-Daten noch nicht übernehmen.' });
      st.applySyncEntry(entry, action);
      return json(200, { ok: true, id: entry.id, kind,
        name: entry.name, hash: entry.hash, action });
    }
    if (url.pathname.startsWith('/api/sync/'))
      return json(404, { error: 'Sync-Endpunkt nicht gefunden. Bitte beide Geräte aktualisieren.', code: 'not-found',
        endpoints: syncLib.SYNC_ENDPOINTS });
    if (url.pathname === '/datei') {
      const rel = url.searchParams.get('path') || '';
      const full = safeJoin(st.libraryRoot, rel);
      if (!full || !fs.existsSync(full) ||
          !fs.statSync(full).isFile()) {
        res.writeHead(404); return res.end('Datei nicht gefunden.'); }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream',
        'Content-Length': fs.statSync(full).size,
        'Content-Disposition': downloadHeader(full) });
      const stream = fs.createReadStream(full);
      stream.on('error', () => res.destroy());
      return stream.pipe(res);
    }
    if (url.pathname === '/upload' && req.method === 'POST') {
      if (!st.allowUpload) return json(403, { error: 'Upload ist in DruckWerk Desktop ausgeschaltet.' });
      const name = path.basename(url.searchParams.get('name') || 'datei.stl')
        .replace(/[^\w.\- äöüÄÖÜß]/g, '_');
      if (!/\.(stl|3mf|gcode|bgcode|step|stp|obj)$/i.test(name))
        return json(400, { error: 'Nur STL, 3MF, G-Code oder CAD.' });
      const dir = path.join(st.libraryRoot || os.tmpdir(), 'Importiert');
      fs.mkdirSync(dir, { recursive: true });
      let body = await readBody(req, 256 * 1024 * 1024);
      let outName = name;
      const ct = String(req.headers['content-type'] || '');
      const bm = /boundary=(.+)$/.exec(ct);
      if (ct.includes('multipart/form-data') && bm) {
        const boundary = bm[1].replace(/^"|"$/g, '');
        const headEnd = body.indexOf('\r\n\r\n');
        const tail = body.lastIndexOf('\r\n--' + boundary);
        const fn = /filename="([^"]+)"/.exec(body.slice(0, Math.max(headEnd,0)).toString('utf8'));
        if (headEnd < 0 || tail <= headEnd || !fn)
          return json(400, { error: 'Keine Datei im Upload gefunden.' });
        outName = path.basename(fn[1]).replace(/[^\w.\- äöüÄÖÜß]/g, '_');
        if (!/\.(stl|3mf|gcode|bgcode|step|stp|obj)$/i.test(outName))
          return json(400, { error: 'Nur STL, 3MF, G-Code oder CAD.' });
        body = body.slice(headEnd + 4, tail);
      }
      let finalName = outName, n = 2;
      while (fs.existsSync(path.join(dir, finalName))) {
        const ext = path.extname(outName);
        finalName = outName.slice(0, outName.length - ext.length) +
          ' (' + n++ + ')' + ext;
      }
      fs.writeFileSync(path.join(dir, finalName), body);
      return json(200, { ok: true, name: finalName,
        umbenannt: finalName !== outName });
    }
    if (url.pathname === '/api/drucker') return json(200, { hinweis: 'Drucker-Status zeigt die Desktop-App über Home Assistant.' });
    if (url.pathname.startsWith('/api/'))
      return json(404, { error: 'Endpunkt nicht gefunden.', code: 'not-found' });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(shellPage());
  }
}
function safeJoin(root, rel) {
  if (!root || !rel) return null;
  const full = path.resolve(root, rel);
  return full.startsWith(path.resolve(root) + path.sep) ? full : null;
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { req.destroy(); reject(new Error('Datei zu groß.')); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function loginPage() {
  return `<!doctype html><html lang="de"><meta charset="utf-8"><title>DruckWerk</title>
<body style="font-family:system-ui;background:#0a0a0a;color:#f5f5f5;display:grid;place-items:center;height:100vh;margin:0">
<form id="f" style="background:#161616;padding:32px;border-radius:16px;max-width:340px;width:90%">
<h1>DruckWerk</h1><p>Lokaler Server · nur Heimnetz/Hotspot. Bitte PIN eingeben.</p>
<input id="pin" type="password" inputmode="numeric" placeholder="PIN" style="width:100%;padding:14px;font-size:20px;border-radius:10px;border:1px solid #333;background:#000;color:#fff;box-sizing:border-box">
<button style="width:100%;padding:14px;margin-top:12px;background:#f97316;color:#111;border:0;border-radius:10px;font-size:17px;font-weight:700">Anmelden</button>
<p id="e" style="color:#f87171"></p></form>
<script>f.onsubmit=async ev=>{ev.preventDefault();const r=await fetch('/login',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'pin='+encodeURIComponent(pin.value)});if(r.ok)location.reload();else e.textContent='PIN stimmt nicht.'};</script></body></html>`;
}
function shellPage() {
  return `<!doctype html><html lang="de"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DruckWerk Modellbibliothek</title>
<body style="font-family:system-ui;background:#0a0a0a;color:#f5f5f5;margin:0;padding:20px;max-width:900px;margin:auto">
<h1>DruckWerk · Modellbibliothek</h1>
<p> Eigene Bibliothek im Verbindungsnetz: Heimnetz, Hotspot oder VPN.
Keine fremde Cloud. Server läuft nur, wenn er in DruckWerk eingeschaltet ist.</p>
<p id="info">Lädt …</p>
<div style="display:flex;gap:8px;flex-wrap:wrap">
<input id="q" placeholder="Suchen (Name, Ordner, Typ)" style="flex:1;min-width:200px;padding:12px;border-radius:10px;border:1px solid #333;background:#161616;color:#fff">
<select id="folder" style="padding:12px;border-radius:10px;background:#161616;color:#fff;border:1px solid #333"><option value="">Alle Ordner</option></select>
<button id="favonly" style="padding:12px;border-radius:10px;border:1px solid #333;background:#161616;color:#fff">☆ Favoriten</button>
</div>
<div id="up" style="margin:16px 0"></div>
<div id="list"></div>
<script>
let D={files:[],folders:[]}, favOnly=false;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load(){const r=await fetch('/api/bibliothek');D=await r.json();
info.textContent=(D.counts?D.counts.total:0)+' Dateien'+(D.hinweis?' · '+D.hinweis:'');
folder.innerHTML='<option value="">Alle Ordner</option>'+(D.folders||[]).map(f=>{const n=typeof f==='string'?f:f.name;const v=n==='(Hauptordner)'?'__hauptordner__':n;return '<option value="'+esc(v)+'">'+esc(n)+(f.count?' ('+f.count+')':'')+'</option>'}).join('');
up.innerHTML=D.allowUpload?'<form id="uf"><input type="file" id="uf-file" multiple accept=".stl,.3mf,.gcode,.bgcode,.step,.stp,.obj"> <button style="padding:10px 14px;border-radius:10px;border:0;background:#f97316;color:#111;font-weight:700">Hochladen</button> <span id="uf-msg"></span></form>':'<p>Upload ist in DruckWerk Desktop ausgeschaltet.</p>';
const uf=document.getElementById('uf');
if(uf)uf.onsubmit=async ev=>{ev.preventDefault();const files=document.getElementById('uf-file').files;
for(const f of files){const r=await fetch('/upload?name='+encodeURIComponent(f.name),{method:'POST',body:f});
document.getElementById('uf-msg').textContent=r.ok?f.name+' hochgeladen':'Upload abgelehnt';}
load();};
draw();}
function draw(){const needle=q.value.toLowerCase();
const rows=D.files.filter(f=>(!favOnly||f.favorite)&&(!folder.value||(folder.value==='__hauptordner__'?!f.folder:f.folder===folder.value))&&
(!needle||(f.name+' '+f.folder+' '+f.type).toLowerCase().includes(needle)));
list.innerHTML=rows.slice(0,180).map(f=>'<div style="background:#161616;border:1px solid #2a2a2a;border-radius:12px;padding:12px;margin:8px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap">'+
'<button data-fav="'+esc(f.rel)+'" style="background:none;border:0;color:#fb923c;font-size:22px">'+(f.favorite?'★':'☆')+'</button>'+
'<span style="flex:1;min-width:180px"><b>'+esc(f.name)+'</b><br><small>'+esc(f.folder||'Hauptordner')+' · '+esc(f.type)+' · '+Math.round(f.size/1024)+' KB</small></span>'+
'<a style="color:#fb923c;font-weight:700" href="/datei?path='+encodeURIComponent(f.rel)+'">⬇ Herunterladen</a></div>').join('')
+(rows.length>180?'<p>Erste 180 von '+rows.length+' gezeigt – Suche eingrenzen.</p>':'')||'<p>Keine Datei gefunden.</p>';
list.querySelectorAll('[data-fav]').forEach(b=>b.onclick=async()=>{
await fetch('/api/favorit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rel:b.dataset.fav})});load();});}
let qt; q.oninput=()=>{clearTimeout(qt);qt=setTimeout(draw,120)};folder.onchange=draw;
favonly.onclick=()=>{favOnly=!favOnly;favonly.textContent=favOnly?'★ Favoriten':'☆ Favoriten';draw();};
load();
</script></body></html>`;
}
module.exports = { PcServer, isPrivateIp, localAddresses, safeJoin, pinOk, hashPin, serverPinFormatError, downloadHeader, uniqueSibling, shellPage };
