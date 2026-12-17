'use strict';
// Handshake zum Handy: DruckWerk-Android-Server (PIN-Login, Cookie-Sitzung).
// Wichtig: Android-Sitzungstoken sind Base64URL (A-Za-z0-9_-), nicht nur
// Hex. Die alte Prüfung [a-f0-9]+ kürzte das Cookie und die Bibliothek
// antwortete danach mit 401 – genau des Nutzers Fehler.

const DEFAULT_PORT = 8765;

function isPrivateHost(host) {
  host = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  const p = host.split('.');
  if (p.length !== 4 || p.some(x => !/^\d+$/.test(x) || +x > 255)) return false;
  const a = +p[0], b = +p[1];
  return a === 10 || a === 127 || (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254);
}

/** Adresse aus Eingabe/QR-Text robust normalisieren:
 *  "192.168.1.10", "10.11.128.105:8765/login",
 *  "http://192.168.1.10:8765/#/bibliothek" -> "http://…:8765". */
function normalizePhoneBase(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Bitte die Handy-Adresse aus dem Server-Reiter eintragen, z. B. http://192.168.1.10:8765.');
  // Aus eingefügtem QR-/Textblock die erste Adresse herausziehen.
  const found = s.match(/(?:https?:\/\/)?(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?(?:\/[^\s]*)?/i) ||
    s.match(/https?:\/\/[^\s]+/i);
  if (found) s = found[0];
  s = s.replace(/[\s,;]+$/g, '');
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  let u;
  try { u = new URL(s); } catch {
    throw new Error('Diese Handy-Adresse kann ich nicht lesen. Bitte genau die Adresse aus dem Server-Reiter übernehmen, z. B. http://192.168.1.10:8765.');
  }
  if (u.username || u.password)
    throw new Error('Bitte keine PIN in die Adresse schreiben. Adresse und PIN gehören in getrennte Felder.');
  if (!isPrivateHost(u.hostname))
    throw new Error('Das ist keine Heimnetz-/Hotspot-Adresse. Bitte die Adresse aus dem Server-Reiter der Handy-App nehmen (192.168…, 10… oder …local), nicht eine Internet-Adresse.');
  const port = u.port ? Number(u.port) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Der Port in der Handy-Adresse stimmt nicht. Normal ist 8765.');
  // Android-Server spricht HTTP im Heimnetz/Hotspot. https:// würde sonst
  // kommentarlos scheitern, deshalb ehrlich auf http normalisieren.
  const host = u.hostname.includes(':') ? '[' + u.hostname + ']' : u.hostname;
  return 'http://' + host + ':' + port;
}

function parseSessionCookie(headers) {
  let values = [];
  try {
    if (headers && typeof headers.getSetCookie === 'function') values = headers.getSetCookie() || [];
  } catch {}
  if (!values.length && headers && typeof headers.get === 'function') {
    const one = headers.get('set-cookie');
    if (one) values = [one];
  }
  for (const v of values) {
    const m = /(?:^|[,;]\s*)(druckwerk_session|druckarchiv_session)=([A-Za-z0-9_-]+)/.exec(String(v));
    if (m) return m[1] + '=' + m[2];
  }
  return null;
}

function networkDiagnosis(err, base) {
  const code = String((err && err.cause && err.cause.code) || (err && err.code) || '');
  const msg = String((err && err.message) || err || '');
  if ((err && err.name === 'AbortError') || /abort|timeout/i.test(msg))
    return 'Zeitüberschreitung: Das Handy antwortet nicht. Prüfe: Server in der Handy-App eingeschaltet, PC und Handy im selben WLAN oder PC im Handy-Hotspot, Adresse aktuell (sie ändert sich bei Netzwechsel), Windows-Netzwerk auf „Privat“ und DruckWerk in der Windows-Firewall erlaubt.';
  if (/ECONNREFUSED/.test(code + msg))
    return 'Verbindung abgelehnt: Unter ' + base + ' läuft kein DruckWerk-Server. Bitte in der Handy-App den Server-Reiter öffnen, Server einschalten und die dort angezeigte Adresse übernehmen.';
  if (/ENOTFOUND|EAI_AGAIN/.test(code + msg))
    return 'Adresse nicht gefunden. Bitte die IP-Adresse aus dem Server-Reiter eintragen (z. B. 192.168.1.10:8765), keinen Namen raten.';
  if (/EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|ECONNRESET/.test(code + msg))
    return 'Handy nicht erreichbar – vermutlich falsches Netz. PC und Handy müssen im selben WLAN sein oder der PC im Hotspot des Handys. Adresse im Server-Reiter neu ablesen, Windows-Netzwerk auf „Privat“ stellen und DruckWerk in der Firewall erlauben.';
  return 'Handy nicht erreichbar (' + (code || msg || 'Netzwerkfehler') + '). Server in der Handy-App einschalten, gleiches WLAN/Hotspot prüfen und Adresse neu übernehmen.';
}

async function fetchTimeout(url, opts = {}, ms = 8000) {
  const ctl = new AbortController();
  /* Frist gilt für Kopf UND Körper: Timer erst nach Ablauf
     feuern lassen (unref, hält nichts fest), sonst hängt ein
     abgebrochener Download/Kamera-Body endlos. */
  const timer = setTimeout(() => ctl.abort(), ms);
  if (timer.unref) timer.unref();
  return fetch(url, { ...opts, signal: ctl.signal });
}
function checkSize(res, maxBytes, what) {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > maxBytes)
    throw new Error(what + ' ist zu groß (' +
      Math.round(len / 1048576) + ' MB). Nichts übernommen.');
}

async function serverErrorText(res) {
  try {
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      if (j && j.error) return String(j.error);
    } catch {}
    const clean = text.replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return clean.slice(0, 300);
  } catch { return ''; }
}

class PhoneClient {
  constructor() { this.base = null; this.cookie = null; this.connectedAt = null; }

  /** Nur Erreichbarkeit prüfen, ohne PIN zu senden. */
  async test(input) {
    const base = normalizePhoneBase(input);
    let res;
    try {
      res = await fetchTimeout(base + '/login', { redirect: 'manual',
        headers: { Accept: 'text/html' } }, 6000);
    } catch (e) { throw new Error(networkDiagnosis(e, base)); }
    const text = await res.text().catch(() => '');
    const isDruckWerk = /DruckWerk/i.test(text) || res.status === 401 || res.status === 429;
    if (!isDruckWerk)
      throw new Error('Unter ' + base + ' antwortet etwas, aber es sieht nicht nach DruckWerk aus (Status ' + res.status + '). Bitte Adresse und Port 8765 im Server-Reiter prüfen.');
    if (res.status === 503)
      throw new Error('Handy erreicht, aber dort ist noch keine PIN festgelegt. Bitte in der Handy-App im Server-Reiter eine PIN setzen.');
    return { ok: true, base, status: res.status,
      message: 'Handy erreicht: DruckWerk-Server antwortet unter ' + base + '. Jetzt PIN eingeben und verbinden.' };
  }

  async connect(input, pin) {
    const base = normalizePhoneBase(input);
    pin = String(pin || '').trim();
    if (!/^\d{4,10}$/.test(pin))
      throw new Error('Bitte die PIN aus dem Server-Reiter der Handy-App eingeben (4 bis 10 Ziffern).');
    // Erst Erreichbarkeit ehrlich prüfen, damit „Server aus/falsches Netz“
    // nicht als PIN-Fehler erscheint.
    await this.test(base);
    /* Alte Verbindung erst ersetzen, wenn die neue steht. */
    const prev = { base: this.base, cookie: this.cookie,
      connectedAt: this.connectedAt };
    this.base = base; this.cookie = null;
    try {
      return await this.connectChecked(base, pin);
    } catch (e) {
      this.base = prev.base; this.cookie = prev.cookie;
      this.connectedAt = prev.connectedAt;
      throw e;
    }
  }

  async connectChecked(base, pin) {
    let res;
    try {
      res = await fetchTimeout(base + '/login', {
        method: 'POST', redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json, text/html',
          Origin: base, Referer: base + '/login' },
        body: 'pin=' + encodeURIComponent(pin)
      }, 10000);
    } catch (e) { throw new Error(networkDiagnosis(e, base)); }
    this.cookie = parseSessionCookie(res.headers);
    if (res.status === 401)
      throw new Error('PIN stimmt nicht. Bitte PIN im Server-Reiter der Handy-App prüfen und noch einmal eingeben.');
    if (res.status === 403)
      throw new Error('Anmeldung vom Handy abgelehnt. Bitte Adresse neu aus dem Server-Reiter übernehmen (Netzwechsel WLAN/Hotspot ändert sie) und erneut verbinden.');
    if (res.status === 429) {
      const t = await serverErrorText(res);
      throw new Error(t || 'Zu viele falsche PIN-Versuche. Bitte kurz warten und dann erneut versuchen.');
    }
    if (res.status === 503)
      throw new Error('Auf dem Handy ist noch keine PIN festgelegt. Bitte im Server-Reiter eine PIN setzen.');
    if (res.status >= 400) {
      const t = await serverErrorText(res);
      throw new Error('Handy-Server antwortet mit Fehler ' + res.status + (t ? ': ' + t : '.'));
    }
    // Erfolg: Android = 302/303 mit Cookie, PC-Server = 200 JSON mit Cookie,
    // PIN-Schutz aus = Weiterleitung ohne Cookie. Bibliothek entscheidet.
    let lib;
    try { lib = await this.library(); }
    catch (e) {
      if (/Sitzung|PIN|angemeldet/i.test(e.message) && !this.cookie)
        throw new Error('Anmeldung hat keine Sitzung ergeben. Bitte Server in der Handy-App neu einschalten, Adresse/PIN prüfen und erneut verbinden.');
      throw e;
    }
    this.connectedAt = Date.now();
    const files = Array.isArray(lib.files) ? lib.files : [];
    return { ok: true, base, files: files.length,
      counts: lib.counts || countFiles(files),
      allowUpload: lib.allowUpload !== false,
      pinProtection: lib.pinProtection !== false,
      connectedAt: this.connectedAt };
  }

  requireBase() {
    if (!this.base) throw new Error('Noch nicht mit dem Handy verbunden. Bitte zuerst Adresse und PIN eingeben und „Verbinden“ drücken.');
  }

  async request(pathname, opts = {}, ms = 15000) {
    this.requireBase();
    try {
      return await fetchTimeout(this.base + pathname, {
        ...opts,
        headers: { Cookie: this.cookie || '', ...(opts.headers || {}) }
      }, ms);
    } catch (e) { throw new Error(networkDiagnosis(e, this.base)); }
  }

  async getJson(pathname, ms) {
    const res = await this.request(pathname, { headers: { Accept: 'application/json' } }, ms);
    if (res.status === 401 || res.status === 403)
      throw new Error('Sitzung abgelaufen oder nicht angemeldet. Bitte erneut mit PIN verbinden.');
    if (!res.ok) {
      const t = await serverErrorText(res);
      throw new Error('Handy-Server Fehler ' + res.status + (t ? ': ' + t : '.'));
    }
    try { return await res.json(); }
    catch { throw new Error('Handy-Server hat keine lesbaren Daten geschickt. Bitte Verbindung erneut aufbauen.'); }
  }

  library() { return this.getJson('/api/bibliothek'); }
  printer() { return this.getJson('/api/drucker'); }

  async download(rel, src) {
    const q = new URLSearchParams({ path: rel || '' });
    if (src) q.set('src', src);
    const res = await this.request('/datei?' + q, {}, 120000);
    if (res.status === 401 || res.status === 403)
      throw new Error('Sitzung abgelaufen. Bitte erneut mit PIN verbinden.');
    if (!res.ok) {
      const t = await serverErrorText(res);
      throw new Error('Download vom Handy fehlgeschlagen (' + res.status + ')' + (t ? ': ' + t : '. Datei eventuell nicht mehr vorhanden, Bibliothek neu laden.'));
    }
    checkSize(res, 512 * 1024 * 1024, 'Datei vom Handy');
    return Buffer.from(await res.arrayBuffer());
  }

  async camera(entity) {
    const q = entity ? '?entity=' + encodeURIComponent(entity) : '';
    const res = await this.request('/drucker/kamera' + q, {}, 20000);
    if (!res.ok) {
      const t = await serverErrorText(res);
      throw new Error('Kein Kamerabild vom Handy (' + res.status + ')' + (t ? ': ' + t : '. Kamera in der Handy-App/Home Assistant prüfen.'));
    }
    checkSize(res, 32 * 1024 * 1024, 'Kamerabild');
    return Buffer.from(await res.arrayBuffer());
  }

  async upload(name, buffer) {
    const safeName = String(name || 'datei.stl').replace(/["\r\n]/g, '_');
    const boundary = '----DruckWerk' + Date.now().toString(36);
    const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="datei"; filename="${safeName}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const res = await this.request('/upload', {
      method: 'POST',
      headers: { Origin: this.base, Referer: this.base + '/upload',
        Accept: 'application/json',
        'Content-Type': 'multipart/form-data; boundary=' + boundary },
      body: Buffer.concat([head, buffer, tail])
    }, 180000);
    if (res.status === 401)
      throw new Error('Sitzung abgelaufen. Bitte erneut mit PIN verbinden.');
    if (res.status === 403) {
      const t = await serverErrorText(res);
      throw new Error(t || 'Upload ist auf dem Handy ausgeschaltet. Bitte im Server-Reiter „Upload erlauben“ einschalten.');
    }
    if (!res.ok) {
      const t = await serverErrorText(res);
      throw new Error('Upload ans Handy fehlgeschlagen (' + res.status + ')' + (t ? ': ' + t : '.'));
    }
    return { ok: true, name: safeName };
  }
  /* ---- Lokaler Sync (kanonisch file/meta/status, Alias-Fallback
     datei/eintrag bei 404/405/501 oder HTML-Antwort alter Server) ---- */
  async syncStatus() {
    const res = await this.request('/api/sync/status',
      { headers: { Accept: 'application/json' } }, 15000);
    if (res.status === 404 || res.status === 405 || res.status === 501)
      return { ok: false, legacy: true,
        hinweis: 'Anderes Gerät kennt /api/sync/status noch nicht (ältere Version).' };
    if (!res.ok) {
      const t = await serverErrorText(res);
      throw new Error('Sync-Status fehlgeschlagen (' + res.status + ')' +
        (t ? ': ' + t : '.'));
    }
    try { return await res.json(); } catch { return { ok: true }; }
  }
  async syncManifest() {
    try {
      return await this.getJson('/api/sync/manifest', 60000);
    } catch (e) {
      if (!/404|501|nicht gefunden/i.test(e.message)) throw e;
      /* Ältere Handy-App ohne Sync-Endpunkt: Manifest aus der
         Bibliothek bauen. Hash ist dann unbekannt (hashKnown:false),
         Gleichheit wird nur über Name+Größe angenommen und in der
         Vorschau als solche markiert. */
      const lib = await this.library();
      const crypto = require('crypto');
      const files = Array.isArray(lib.files) ? lib.files : [];
      const now = Date.now();
      return { app: 'druckwerk', kind: 'sync-manifest', version: 1,
        deviceId: 'handy-alt',
        deviceName: 'Handy (ältere DruckWerk-Version)',
        updatedAt: new Date(now).toISOString(), updatedAtMs: now,
        fallback: true,
        entries: files.map(f => {
          const rel = String(f.rel || f.path || f.name || '');
          const name = rel.split('/').pop();
          const folder = f.folder ||
            (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
          const kind = /\.(gcode|gco|bgcode)$/i.test(name)
            ? 'gcode' : 'file';
          const canonFolder = (kind === 'file' &&
              folder.toLowerCase() === 'importiert') ||
            (kind === 'gcode' &&
              ['gesliceter g-code', 'g-code', 'gcode']
                .includes(folder.toLowerCase())) ? '' : folder;
          return { id: kind + ':' +
              (canonFolder ? canonFolder.toLowerCase() + '/' : '') +
              name.toLowerCase(),
            kind, name, rel: canonFolder ? canonFolder + '/' + name : name,
            path: rel,
            hash: crypto.createHash('sha256')
              .update('unbekannt:' + rel + ':' + (f.size || 0)).digest('hex'),
            hashKnown: false, size: f.size || 0,
            updatedAt: f.mtime ? new Date(f.mtime).toISOString()
              : new Date(now).toISOString(),
            updatedAtMs: f.mtime || now,
            deleted: false, folder, favorite: !!f.favorite,
            tags: [], notes: '', src: f.src || '' };
        }).filter(e => e.name) };
    }
  }
  /* Kanonisch versuchen, bei 404/405/501/HTML auf Alias ausweichen.
     makeRequest(pathname) muss wiederholbar sein (Buffer/Datei). */
  async syncRequest(canonical, alias, makeRequest) {
    let res = await makeRequest(canonical);
    const ct = String(res.headers.get('content-type') || '');
    if ([404, 405, 501].includes(res.status) ||
        (res.status === 200 && /text\/html/i.test(ct))) {
      await res.arrayBuffer().catch(() => {});
      res = await makeRequest(alias);
    }
    return res;
  }
  async syncDownload(entry) {
    const rel = entry.rel || entry.name || '';
    const q = new URLSearchParams();
    if (entry.id) q.set('id', entry.id);
    if (entry.path || rel) q.set('path', entry.path || rel);
    if (rel) q.set('rel', rel);
    if (entry.kind) q.set('kind', entry.kind);
    if (entry.name) q.set('name', entry.name.split('/').pop());
    if (entry.folder) q.set('folder', entry.folder);
    let res = await this.syncRequest('/api/sync/file?' + q,
      '/api/sync/datei?' + q,
      p => this.request(p, { headers: {
        Accept: 'application/octet-stream',
        'X-DruckWerk-Sync': '1' } }, 180000));
    if (res.status === 404 && entry.src) {
      /* Uralt-Fallback: Bibliotheks-Download mit src+internem Pfad. */
      const lq = new URLSearchParams({ path: entry.path || rel,
        src: entry.src });
      res = await this.request('/datei?' + lq, {}, 180000);
    }
    if (res.status === 401 || res.status === 403)
      throw new Error('Sitzung abgelaufen. Bitte erneut mit PIN verbinden.');
    if (!res.ok) {
      const t = await serverErrorText(res);
      throw new Error('Sync-Download fehlgeschlagen (' + res.status + ')' +
        (t ? ': ' + t : '. Datei eventuell nicht mehr vorhanden, Vorschau neu laden.'));
    }
    checkSize(res, 512 * 1024 * 1024, 'Sync-Datei');
    return Buffer.from(await res.arrayBuffer());
  }
  async syncUploadFile(rel, buffer, opts = {}) {
    const crypto = require('crypto');
    const hash = opts.hash ||
      crypto.createHash('sha256').update(buffer).digest('hex');
    const name = String(rel).split('/').pop();
    const folder = opts.folder !== undefined ? opts.folder
      : (String(rel).includes('/')
        ? String(rel).slice(0, String(rel).lastIndexOf('/')) : '');
    const kind = opts.kind ||
      (/\.(gcode|gco|bgcode)$/i.test(name) ? 'gcode' : 'file');
    const action = opts.action ||
      (opts.overwrite ? 'overwrite' : opts.keepBoth ? 'keepBoth' : 'add');
    const q = new URLSearchParams({ id: opts.id ||
        kind + ':' + (folder && !(kind === 'file' &&
          folder.toLowerCase() === 'importiert') &&
          !(kind === 'gcode' && ['gesliceter g-code', 'g-code', 'gcode']
            .includes(folder.toLowerCase()))
          ? folder.toLowerCase() + '/' : '') + name.toLowerCase(),
      kind, name, folder, rel: String(rel), path: String(rel),
      action, hash });
    if (action === 'overwrite') q.set('overwrite', '1');
    const send = p => this.request(p, {
      method: 'POST',
      headers: { Origin: this.base, Referer: this.base + '/',
        Accept: 'application/json',
        'Content-Type': 'application/octet-stream',
        'X-DruckWerk-Sync': '1', 'X-Sync-Hash': hash,
        'X-Content-SHA256': hash },
      body: buffer
    }, 180000);
    const res = await this.syncRequest('/api/sync/file?' + q,
      '/api/sync/datei?' + q, send);
    if (res.status === 409) {
      const t = await serverErrorText(res);
      throw new Error(t || ('Konflikt: ' + rel +
        ' gibt es dort schon mit anderem Inhalt. Nichts wurde geändert – bitte „Beide behalten“ oder „Überschreiben“ wählen.'));
    }
    if (res.status === 404 || res.status === 501) {
      /* Fallback alte App: normaler Upload in „Importiert“,
         Unterordner bleibt dann ehrlich nicht erhalten. */
      const r = await this.upload(name, buffer);
      return { ...r, fallback: true,
        hinweis: 'Handy-App ist älter: Datei liegt in „Importiert“, Unterordner nicht übernommen.' };
    }
    if (!res.ok) {
      const t = await serverErrorText(res);
      throw new Error(t || ('Sync-Senden fehlgeschlagen (' + res.status + ').'));
    }
    try { return await res.json(); } catch { return { ok: true, name: rel }; }
  }
  async syncSendEntry(entry, opts = {}) {
    const syncLib = require('./sync');
    const action = opts.action || entry.action || 'add';
    const data = syncLib.stripSecrets(
      entry.data !== undefined ? entry.data
        : entry.kind === 'folder' ? { name: entry.name } : {});
    const { hash } = syncLib.dataHash(data);
    const cleanEntry = { id: entry.id, kind: entry.kind,
      name: entry.name, hash, size: Buffer.byteLength(
        syncLib.canonicalStringify(data), 'utf8'),
      updatedAt: entry.updatedAt || new Date().toISOString(),
      updatedAtMs: entry.updatedAtMs || Date.now(),
      deleted: false, data };
    /* Beide Payload-Formen in einem Body: neu {kind,action,data},
       alt {entry:{...}} – jeder Server liest seine Form. */
    const body = JSON.stringify({ kind: entry.kind, action,
      id: entry.id, name: entry.name, hash, hashCanonical: true,
      data, entry: cleanEntry });
    const send = p => this.request(p, {
      method: 'POST',
      headers: { Origin: this.base, Referer: this.base + '/',
        Accept: 'application/json', 'Content-Type': 'application/json',
        'X-DruckWerk-Sync': '1', 'X-Sync-Hash': hash },
      body
    }, 30000);
    const res = await this.syncRequest('/api/sync/meta',
      '/api/sync/eintrag', send);
    if (res.status === 404 || res.status === 501)
      throw new Error('Die Handy-App kann Sync-Daten (Profile/Einstellungen/Favoriten) noch nicht übernehmen. Bitte DruckWerk auf dem Handy aktualisieren. Dateien gehen trotzdem.');
    if (res.status === 409) {
      const t = await serverErrorText(res);
      throw new Error(t || 'Konflikt bei Sync-Daten. Nichts wurde geändert.');
    }
    if (!res.ok) {
      const t = await serverErrorText(res);
      throw new Error(t || ('Sync-Eintrag abgelehnt (' + res.status + ').'));
    }
    try { return await res.json(); } catch { return { ok: true }; }
  }

}

function countFiles(files) {
  const counts = { total: files.length };
  for (const f of files) {
    const k = String(f.format || f.type || 'Sonstige').toUpperCase();
    counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
}

module.exports = { PhoneClient, normalizePhoneBase, parseSessionCookie,
  networkDiagnosis, isPrivateHost, DEFAULT_PORT };
