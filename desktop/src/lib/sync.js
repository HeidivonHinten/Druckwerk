'use strict';
/* Lokaler Sync PC <-> Handy/Tablet, keine fremde Cloud.
   Vereinheitlichtes Protokoll v1 (Android 2.10.2 / Desktop 1.8.2,
   SYNC-PROTOKOLL.md in beiden Repos ist die Referenz):
   Endpunkte kanonisch: GET /api/sync/manifest, GET|POST
   /api/sync/file, POST /api/sync/meta, GET /api/sync/status.
   Aliase (Server akzeptieren beide, Clients fallen bei
   404/405/501/HTML-Antwort darauf zurück): datei=file,
   eintrag=meta.
   Manifest {app:"druckwerk", kind:"sync-manifest", version:1,
     deviceId, deviceName, updatedAt (ISO), updatedAtMs,
     endpoints:[...], entries:[...]}
   Eintrag {id, kind, name (Basename bzw. Daten-Name), rel
     (kanonischer Zielpfad), path (tatsächlicher Quellpfad),
     folder, hash (SHA-256 hex), size, updatedAt (ISO),
     updatedAtMs, deleted:false, favorite?, tags?, notes?,
     meta?{folder,tags,note,favorite}, data? (ohne Secrets)}
   kind: file | gcode | folder | favorite | meta | profile |
         settings.  .gcode/.gco/.bgcode => immer kind gcode.
   Datei-ID kanonisch klein: kind + ":" + [ordner "/"] + name,
   wobei Standard-Ordner wegfallen (file: "Importiert",
   gcode: "Gesliceter G-Code"/"G-Code"), damit dieselbe Datei
   auf Handy (Importiert-Bucket) und PC (Hauptordner) gleich
   erkannt wird. Daten-IDs: meta:druckwerk, settings:druckwerk,
   profile:druckwerk (Android) bzw. profile:<name> (Desktop),
   favorite:<rel klein>, folder:<ordner klein>.
   Hash: Datei-Bytes bzw. kanonisches JSON der bereinigten
   Daten (Schlüssel sortiert, kein Leerraum, UTF-8, ganze
   Zahlen ohne ".0") – Java SyncLogic.canonical spiegelt exakt.
   Regeln: PIN-Sitzung + nur private Netze (Server), kein
   stilles Löschen (deleted:true = Konflikt, Standard
   überspringen), kein stilles Überschreiben (409 bzw.
   Sicherungskopie nur bei ausdrücklichem Überschreiben). */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { scanLibrary } = require('./scan');

const SYNC_VERSION = 1;
const SYNC_ENDPOINTS = ['/api/sync/manifest', '/api/sync/file',
  '/api/sync/meta', '/api/sync/status', '/api/sync/datei',
  '/api/sync/eintrag'];
const FILE_KINDS = ['file', 'gcode'];
const DATA_KINDS = ['meta', 'settings', 'profile', 'favorite', 'folder'];
const SECRET_KEY = /(token|secret|password|passwort|passwd|passw|pin|api[-_]?key|access[-_]?code|cookie|session|credential|authorization|auth[-_]?key|private[-_]?key|bearer)/i;
/* Einstellungen, die syncen dürfen. Alles andere (haBase, phoneBase,
   enginePath, serverPort/-Upload, uiState, libraryRoot …) bleibt lokal:
   gerätespezifisch oder Zugangsdaten-nah. */
const SETTINGS_ALLOW = ['uiMode', 'theme', 'language', 'menuGroups',
  'generatorFavs', 'generatorRecent', 'filamentSpools', 'modelSort',
  'modelLicense', 'modelFormat', 'modelSource', 'chosenSlicer',
  'favoritePrinters', 'favoriteFilaments', 'printWay'];
const PROFILE_KEYS = {
  'expertenwerte': 'expertValues',
  'mein-profil-experte': 'myExpertProfile',
  'mein-profil-schnell': 'myFastProfile',
  'mein-maschinenprofil': 'myMachineProfileId',
  'slicer-auswahl': null, /* zusammengesetzt, s. u. */
  'slicer-werte': 'slicerValuesByKey',
  'eigene-filamente': 'customFilaments',
  'standard-slicer': 'defaultSlicerByPrinter'
};
const SLICER_SELECTION_KEYS = ['printer', 'filamentId', 'slicerPreset',
  'nozzle', 'aceSlot', 'layerHeight', 'walls', 'infill', 'printerKind'];
const FILE_EXT = /\.(stl|3mf|gcode|gco|bgcode|step|stp|obj|amf|scad|f3d)$/i;
const GCODE_EXT = /\.(gcode|gco|bgcode)$/i;

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}
function hashFile(full) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(full);
    rs.on('data', c => h.update(c));
    rs.on('end', () => resolve(h.digest('hex')));
    rs.on('error', reject);
  });
}
const hashCache = new Map();
async function hashFileCached(full, size, mtime) {
  const key = full + '|' + size + '|' + Math.round(mtime);
  const hit = hashCache.get(key);
  if (hit) return hit;
  const hash = await hashFile(full);
  if (hashCache.size > 8000) hashCache.clear();
  hashCache.set(key, hash);
  return hash;
}
function isSecretKey(k) {
  const key = String(k);
  /* 'pin' nur als eigenes Wortteil, nicht in 'mapping'/'spindle'. */
  if (/(^|[_\-])pin([_\-]|$)/i.test(key) || /Pin$/.test(key))
    return true;
  return /(token|secret|password|passwort|passwd|passw|api[-_]?key|access[-_]?code|cookie|session|credential|authorization|auth[-_]?key|private[-_]?key|bearer)/i
    .test(key);
}
function stripSecrets(value, depth = 0) {
  if (depth > 12) return undefined;
  if (Array.isArray(value))
    return value.map(v => stripSecrets(v, depth + 1))
      .filter(v => v !== undefined);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (isSecretKey(k)) continue;
      const clean = stripSecrets(v, depth + 1);
      if (clean !== undefined) out[k] = clean;
    }
    return out;
  }
  if (typeof value === 'string') {
    const s = value.trim();
    if (/^(bearer\s+|eyJ[A-Za-z0-9_-]{10,}\.)/i.test(s))
      return undefined; /* tokenartig, nie syncen */
    /* Wie Android scrubSecrets: "token=…" in Texten schwärzen. */
    return value.replace(
      /(access_token|token|password|passwd|secret|authorization|cookie|api[_-]?key)(\s*[:=]\s*)[^\s&,;"']+/gi,
      '$1$2•••').replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer •••');
  }
  return value;
}
function hasSecretKey(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 12) return false;
  return Object.entries(value).some(([k, v]) =>
    isSecretKey(k) || hasSecretKey(v, depth + 1));
}
/* Kanonisches JSON, exakt wie Java SyncLogic.canonical. */
function canonicalStringify(value) {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value))
    return '[' + value.map(canonicalStringify).join(',') + ']';
  if (typeof value === 'object')
    return '{' + Object.keys(value).sort().map(k =>
      JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'null';
    return Number.isInteger(value) ? String(value) : String(value);
  }
  return JSON.stringify(value);
}
function dataHash(data) {
  const clean = stripSecrets(data === undefined ? null : data);
  const text = canonicalStringify(clean === undefined ? null : clean);
  return { clean, text, hash: sha256(text),
    size: Buffer.byteLength(text, 'utf8') };
}
const iso = ms => new Date(ms || Date.now()).toISOString();
function toMs(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const n = Date.parse(String(v || ''));
  return Number.isFinite(n) ? n : 0;
}
function safeRel(rel) {
  const clean = String(rel || '').replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!clean || clean.includes('\0')) return null;
  const parts = clean.split('/');
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
  if (parts.some(p => p === '..' || p === '.' || p === '' ||
      /[<>:"|?*\u0000-\u001f]/.test(p) || /[. ]$/.test(p) ||
      reserved.test(p))) return null;
  return parts.join('/');
}
function safeJoinSync(root, rel) {
  const clean = safeRel(rel);
  if (!root || !clean) return null;
  const full = path.resolve(root, ...clean.split('/'));
  const base = path.resolve(root);
  return full === base || full.startsWith(base + path.sep) ? full : null;
}
/* Standard-Ordner fallen in ID/rel weg (s. Protokoll oben). */
function canonicalFolder(kind, folder) {
  const f = String(folder || '').trim();
  const low = f.toLowerCase();
  if (kind === 'file' && low === 'importiert') return '';
  if (kind === 'gcode' &&
      ['gesliceter g-code', 'g-code', 'gcode'].includes(low)) return '';
  return f;
}
function kindForName(name, kind) {
  if (GCODE_EXT.test(String(name || ''))) return 'gcode';
  return kind === 'gcode' ? 'file' : (kind || 'file');
}
function entryId(kind, folder, name) {
  if (FILE_KINDS.includes(kind)) {
    const f = canonicalFolder(kind, folder).toLowerCase();
    return kind + ':' + (f ? f + '/' : '') +
      String(name || '').trim().toLowerCase();
  }
  if (kind === 'settings' || kind === 'meta') return kind + ':druckwerk';
  return kind + ':' + String(name || '').trim().toLowerCase();
}
function canonicalRel(kind, folder, name) {
  const f = canonicalFolder(kind, folder);
  return f ? f + '/' + name : String(name || '');
}
function dataEntry(kind, name, data, updatedAt) {
  const { clean, hash, size } = dataHash(data);
  const ms = toMs(updatedAt) || Date.now();
  return { id: entryId(kind, '', name), kind, name, hash, size,
    updatedAt: iso(ms), updatedAtMs: ms, deleted: false, data: clean };
}

/* Manifest aus lokalem Zustand bauen. store = App-Store (ohne Secrets
   im Ergebnis), opts: { deviceId, deviceName, onProgress, isCancelled } */
async function buildManifest(store, opts = {}) {
  const st = store || {};
  const settings = st.settings || {};
  const meta = st.libraryMeta || {};
  const favorites = new Set(st.favorites || []);
  const entries = [];
  const root = st.libraryRoot || null;
  let files = [];
  if (root && fs.existsSync(root)) files = scanLibrary(root).files;
  const folders = new Set();
  const seenFileIds = new Map();
  let done = 0;
  for (const f of files) {
    /* Nur syncbare Modell-/G-Code-/CAD-Dateien: 'Sonstige'
       (.txt, Bilder, .exe) lehnt der Empfänger sonst ab. */
    if (!FILE_EXT.test(f.name)) continue;
    if (opts.isCancelled && opts.isCancelled())
      throw new Error('Sync abgebrochen.');
    const rel = safeRel(f.rel);
    if (!rel) continue;
    if (f.folder) {
      const parts = f.folder.split('/');
      for (let i = 1; i <= parts.length; i++)
        folders.add(parts.slice(0, i).join('/'));
    }
    const full = safeJoinSync(root, rel);
    let hash = '';
    try { hash = await hashFileCached(full, f.size, f.mtime); }
    catch { continue; /* Datei gerade weg: ehrlich überspringen */ }
    const m = meta[rel] || {};
    const kind = kindForName(f.name, 'file');
    const folder = f.folder || '';
    const tags = Array.isArray(m.tags) ? m.tags.slice(0, 30) : [];
    const notes = typeof m.notes === 'string' ? m.notes.slice(0, 2000) : '';
    const favorite = favorites.has(rel);
    const entry = { id: entryId(kind, folder, f.name), kind,
      name: f.name, rel: canonicalRel(kind, folder, f.name), path: rel,
      hash, size: f.size, updatedAt: iso(f.mtime),
      updatedAtMs: Math.round(f.mtime || 0), deleted: false,
      folder, favorite, tags, notes,
      meta: { folder, tags, note: notes, favorite } };
    /* Kanonische ID nur einmal (Importiert/x.stl vs. x.stl):
       die Datei am kanonischen Ort gewinnt. */
    const prevIdx = seenFileIds.get(entry.id);
    if (prevIdx !== undefined) {
      if (entries[prevIdx].path !== entries[prevIdx].rel &&
          entry.path === entry.rel) entries[prevIdx] = entry;
    } else {
      seenFileIds.set(entry.id, entries.length);
      entries.push(entry);
    }
    done++;
    if (opts.onProgress && (done % 25 === 0 || done === files.length))
      opts.onProgress({ phase: 'manifest', done, total: files.length });
  }
  for (const folder of [...folders].sort())
    entries.push({ id: entryId('folder', '', folder), kind: 'folder',
      name: folder, hash: sha256('folder:' + folder.toLowerCase()),
      size: 0, updatedAt: iso(), updatedAtMs: Date.now(),
      deleted: false, data: { name: folder } });
  /* Favoriten/Tags/Notizen auch als eigene Einträge: so syncen sie,
     selbst wenn die Datei selbst unverändert ist oder fehlt. */
  const metaRels = new Set([...favorites, ...Object.keys(meta)]);
  for (const rel of [...metaRels].sort()) {
    const clean = safeRel(rel);
    if (!clean) continue;
    const m = meta[clean] || {};
    entries.push(dataEntry('favorite', clean, {
      rel: clean, favorite: favorites.has(clean),
      tags: Array.isArray(m.tags) ? m.tags.slice(0, 30) : [],
      notes: typeof m.notes === 'string' ? m.notes.slice(0, 2000) : '',
      folder: clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/')) : ''
    }, m.updatedAt || undefined));
  }
  const settingsData = {};
  for (const k of SETTINGS_ALLOW)
    if (settings[k] !== undefined) settingsData[k] = settings[k];
  entries.push(dataEntry('settings', 'Einstellungen', settingsData));
  for (const [name, key] of Object.entries(PROFILE_KEYS)) {
    let data;
    if (key === null) {
      data = {};
      for (const k of SLICER_SELECTION_KEYS)
        if (settings[k] !== undefined) data[k] = settings[k];
    } else data = settings[key];
    if (data === undefined || data === null) continue;
    if (typeof data === 'object' && !Object.keys(data).length) continue;
    entries.push(dataEntry('profile', name, data));
  }
  entries.sort((a, b) => a.id.localeCompare(b.id));
  const now = Date.now();
  return { app: 'druckwerk', kind: 'sync-manifest',
    version: SYNC_VERSION,
    appVersion: String(opts.appVersion || ''),
    deviceId: String(opts.deviceId || 'desktop'),
    deviceName: String(opts.deviceName || 'DruckWerk Desktop'),
    updatedAt: iso(now), updatedAtMs: now,
    endpoints: SYNC_ENDPOINTS.slice(), entries };
}

/* Fremdes Manifest (Handy alt/neu, PC alt/neu) auf kanonische
   Einträge normalisieren. Unbrauchbares/Traversal fliegt raus,
   deleted bleibt erhalten (wird Konflikt, nie Löschbefehl). */
function validateManifest(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.entries))
    throw new Error('Sync-Daten vom anderen Gerät sind nicht lesbar. Bitte dort DruckWerk aktualisieren und erneut versuchen.');
  if (Number(m.version) > SYNC_VERSION)
    throw new Error('Das andere Gerät nutzt ein neueres Sync-Format (Version ' + m.version + '). Bitte DruckWerk hier aktualisieren.');
  const entries = [];
  const seen = new Set();
  for (const e of m.entries.slice(0, 30000)) {
    if (!e || typeof e !== 'object') continue;
    let kind = String(e.kind || '');
    if (![...FILE_KINDS, ...DATA_KINDS].includes(kind)) continue;
    const hash = /^[a-f0-9]{64}$/i.test(String(e.hash || ''))
      ? String(e.hash).toLowerCase() : '';
    if (!hash) continue;
    const ms = toMs(e.updatedAtMs) || toMs(e.updatedAt) || Date.now();
    const clean = { kind, hash,
      size: Math.max(0, Number(e.size) || 0),
      updatedAt: iso(ms), updatedAtMs: ms,
      deleted: e.deleted === true };
    if (e.hashKnown === false) clean.hashKnown = false;
    if (FILE_KINDS.includes(kind)) {
      /* name kann Basename (neu) oder rel-Pfad (Desktop alt) sein;
         folder kann fehlen und dann aus dem Pfad kommen. */
      const rawPath = safeRel(e.path || e.rel || e.name);
      if (!rawPath) continue;
      const base = rawPath.split('/').pop();
      if (!FILE_EXT.test(base)) continue;
      kind = kindForName(base, kind);
      clean.kind = kind;
      let folder = typeof e.folder === 'string' && e.folder
        ? (safeRel(e.folder) || '') : '';
      if (!folder && rawPath.includes('/'))
        folder = rawPath.slice(0, rawPath.lastIndexOf('/'));
      if (e.meta && typeof e.meta === 'object' &&
          typeof e.meta.folder === 'string' && e.meta.folder && !folder)
        folder = safeRel(e.meta.folder) || '';
      clean.name = base;
      clean.folder = folder;
      clean.rel = canonicalRel(kind, folder, base);
      clean.path = rawPath;
      clean.id = entryId(kind, folder, base);
      const em = (e.meta && typeof e.meta === 'object') ? e.meta : {};
      clean.favorite = !!(e.favorite || em.favorite);
      clean.tags = (Array.isArray(e.tags) ? e.tags
        : Array.isArray(em.tags) ? em.tags : [])
        .map(t => String(t).slice(0, 60)).slice(0, 30);
      clean.notes = typeof e.notes === 'string' ? e.notes.slice(0, 2000)
        : typeof em.note === 'string' ? em.note.slice(0, 2000) : '';
      clean.meta = { folder, tags: clean.tags, note: clean.notes,
        favorite: clean.favorite };
      if (typeof e.internalName === 'string' &&
          /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(e.internalName))
        clean.internalName = e.internalName;
      if (typeof e.src === 'string') clean.src = e.src;
    } else if (kind === 'folder' || kind === 'favorite') {
      const name = safeRel(e.name ||
        (e.data && (e.data.name || e.data.rel)));
      if (!name) continue;
      clean.name = name;
      clean.id = entryId(kind, '', name);
      clean.data = stripSecrets(e.data !== undefined ? e.data
        : kind === 'folder' ? { name } : { rel: name });
    } else {
      /* meta/settings/profile: Name Anzeige, ID kanonisch bzw.
         profile:<name> (Desktop-Teilprofile bleiben getrennt). */
      const name = String(e.name || kind).slice(0, 120);
      clean.name = name;
      clean.id = kind === 'profile' &&
          !['druckwerk', 'Slicer-Profile'].includes(name) &&
          !String(e.id || '').endsWith(':druckwerk')
        ? entryId('profile', '', name) : kind + ':druckwerk';
      if (e.data !== undefined) clean.data = stripSecrets(e.data);
    }
    if (seen.has(clean.id)) continue;
    seen.add(clean.id);
    entries.push(clean);
  }
  const ms = toMs(m.updatedAtMs) || toMs(m.updatedAt) || Date.now();
  return { app: 'druckwerk', kind: 'sync-manifest',
    version: SYNC_VERSION,
    appVersion: String(m.appVersion || '').slice(0, 40),
    deviceId: String(m.deviceId || 'unbekannt').slice(0, 80),
    deviceName: String(m.deviceName || 'Anderes Gerät').slice(0, 80),
    updatedAt: iso(ms), updatedAtMs: ms, entries };
}

function diffManifests(local, remote) {
  const l = new Map(local.entries.map(e => [e.id, e]));
  const r = new Map(remote.entries.map(e => [e.id, e]));
  const onlyRemote = [], onlyLocal = [], conflicts = [];
  let same = 0;
  for (const [id, re] of r) {
    const le = l.get(id);
    if (!le && !re.deleted) onlyRemote.push(re);
    else if (le && !le.deleted && !re.deleted && le.hash === re.hash) same++;
    else if (le && !le.deleted && !re.deleted &&
        (le.hashKnown === false || re.hashKnown === false) &&
        le.size === re.size && FILE_KINDS.includes(le.kind)) same++;
    else conflicts.push({ id, kind: re.kind, name: re.name,
      local: le || null, remote: re,
      newer: toMs(re.updatedAtMs || re.updatedAt) >
          toMs(le && (le.updatedAtMs || le.updatedAt)) ? 'remote'
        : toMs(le && (le.updatedAtMs || le.updatedAt)) >
          toMs(re.updatedAtMs || re.updatedAt) ? 'local' : 'gleich' });
  }
  for (const [id, le] of l) {
    if (r.has(id)) continue;
    if (le.deleted) conflicts.push({ id, kind: le.kind, name: le.name,
      local: le, remote: null, newer: 'local' });
    else onlyLocal.push(le);
  }
  const byName = (a, b) => a.id.localeCompare(b.id);
  return { onlyRemote: onlyRemote.sort(byName),
    onlyLocal: onlyLocal.sort(byName),
    conflicts: conflicts.sort(byName), same,
    summary: { nurAufAnderemGeraet: onlyRemote.length,
      nurHier: onlyLocal.length, konflikte: conflicts.length,
      gleich: same } };
}

const CHOICE_ALIASES = { 'keep-both': 'keep-both', 'keepBoth': 'keep-both',
  beide: 'keep-both', 'beide-behalten': 'keep-both',
  overwrite: 'overwrite', ueberschreiben: 'overwrite',
  'überschreiben': 'overwrite', skip: 'skip',
  ueberspringen: 'skip', 'überspringen': 'skip' };
function normalizeChoice(c) {
  return CHOICE_ALIASES[String(c || '')] ||
    CHOICE_ALIASES[String(c || '').toLowerCase()] || 'skip';
}
function conflictCopyName(name, deviceName, when) {
  const stamp = (when || new Date()).toISOString().slice(0, 16)
    .replace(/[:T]/g, '-');
  const who = String(deviceName || 'anderes-geraet')
    .replace(/[^\w\- ]/g, '').trim().replace(/\s+/g, '-') || 'anderes-geraet';
  const ext = path.posix.extname(name);
  const base = ext ? name.slice(0, -ext.length) : name;
  return base + ' (Konflikt ' + who + ' ' + stamp + ')' + ext;
}

function planSync(diff, choices = {}, opts = {}) {
  const direction = opts.direction || 'beide';
  const actions = [];
  if (direction === 'holen' || direction === 'beide')
    for (const e of diff.onlyRemote)
      actions.push({ type: 'holen', entry: e });
  if (direction === 'senden' || direction === 'beide')
    for (const e of diff.onlyLocal)
      actions.push({ type: 'senden', entry: e });
  for (const c of diff.conflicts) {
    const choice = normalizeChoice(choices[c.id]);
    const senden = opts.conflictDirection === 'senden';
    /* deleted-Konflikt ohne Gegenseite: nie löschen/übertragen. */
    if (!c.local || !c.remote || c.local.deleted || c.remote.deleted) {
      actions.push({ type: 'ueberspringen',
        entry: c.remote || c.local, conflict: c });
    } else if (choice === 'skip') {
      actions.push({ type: 'ueberspringen', entry: c.remote, conflict: c });
    } else if (choice === 'overwrite') {
      actions.push({ type: senden ? 'senden-ueberschreiben' : 'ueberschreiben',
        entry: senden ? c.local : c.remote,
        conflict: c, backupName: FILE_KINDS.includes(c.kind)
          ? conflictCopyName(c.remote.rel || c.name,
              senden ? 'vorher-handy' : 'vorher-lokal') : null });
    } else {
      actions.push({ type: senden ? 'senden-beide' : 'beide-behalten',
        entry: senden ? c.local : c.remote,
        conflict: c, copyName: FILE_KINDS.includes(c.kind)
          ? conflictCopyName(c.remote.rel || c.name,
              senden ? opts.localName : opts.remoteName) : null });
    }
  }
  return actions;
}

/* Daten-Eintrag in den Store übernehmen. Gibt Patch zurück,
   mutiert nichts. Fremde Formate (Android meta/profile/settings)
   werden gemappt bzw. als Import-Kopie gemerkt – nie still
   native Profile/Einstellungen komplett ersetzt. */

/* IDs aus fremden Daten (Sicherung/Sync-Import) nur
   [A-Za-z0-9_-]: Eine manipulierte ID darf nie ungefiltert
   ins HTML gelangen (XSS). Array-Einträge mit ungültiger ID
   fallen raus, einzelne ungültige id-Felder werden entfernt.
   Zusätzlich rendert die App jede ID mit esc(). */
const SAFE_ID_RE = /^[A-Za-z0-9_-]+$/;
function sanitizeImportedIds(value, depth = 0) {
  if (depth > 12 || value === null || typeof value !== 'object')
    return value;
  if (Array.isArray(value)) {
    return value.filter(item => !(item && typeof item === 'object' &&
      'id' in item && !SAFE_ID_RE.test(String(item.id))))
      .map(item => sanitizeImportedIds(item, depth + 1));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === 'id' && !SAFE_ID_RE.test(String(v))) continue;
    out[k] = sanitizeImportedIds(v, depth + 1);
  }
  return out;
}
function parseBackup(text) {
  let obj;
  try { obj = JSON.parse(String(text || '')); }
  catch { throw new Error('Sicherung ist kein gültiges JSON.'); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    throw new Error('Sicherung hat ein unerwartetes Format.');
  return sanitizeImportedIds(stripSecrets(obj));
}

function applyDataEntry(store, entry, opts = {}) {
  const st = store || {};
  const settings = { ...(st.settings || {}) };
  const patch = {};
  const data = sanitizeImportedIds(stripSecrets(entry.data));
  const keepBoth = opts.action === 'keepBoth' ||
    opts.action === 'keep-both' || opts.action === 'beide';
  if (entry.kind === 'settings' && data && typeof data === 'object') {
    if (keepBoth) {
      settings.syncImportedSettings = data;
    } else {
      for (const k of SETTINGS_ALLOW)
        if (data[k] !== undefined) settings[k] = data[k];
      /* Android-Form: {appSettings, theme, uiMode, sort, view} */
      if (data.theme !== undefined) settings.theme = data.theme;
      if (data.uiMode !== undefined) settings.uiMode = data.uiMode;
      if (data.appSettings && typeof data.appSettings === 'object')
        settings.syncImportedAppSettings =
          stripSecrets(data.appSettings);
    }
    patch.settings = settings;
  } else if (entry.kind === 'profile') {
    const key = PROFILE_KEYS[entry.name];
    if (entry.name === 'slicer-auswahl' && data && typeof data === 'object') {
      for (const k of SLICER_SELECTION_KEYS)
        if (data[k] !== undefined) settings[k] = data[k];
      patch.settings = settings;
    } else if (key && data !== undefined && !keepBoth) {
      settings[key] = data;
      patch.settings = settings;
    } else if (data !== undefined) {
      /* Android-Profil (sliceProfilesV15) oder keepBoth: Kopie. */
      settings.syncImportedProfile = data;
      patch.settings = settings;
    }
  } else if (entry.kind === 'meta' && data && typeof data === 'object') {
    /* Android-Bibliothek-Metadaten: Ordner anlegen macht der
       Aufrufer (libraryRoot), hier Import-Kopie + Ordnerliste. */
    settings.syncImportedMeta = data;
    patch.settings = settings;
    patch.syncFolders = (Array.isArray(data.folders) ? data.folders : [])
      .map(f => safeRel(f && f.name)).filter(Boolean).slice(0, 200);
  } else if (entry.kind === 'favorite' && data && typeof data === 'object') {
    const rel = safeRel(data.rel || entry.name);
    if (!rel) return patch;
    const favorites = new Set(st.favorites || []);
    if (data.favorite) favorites.add(rel); else favorites.delete(rel);
    patch.favorites = [...favorites];
    const meta = { ...(st.libraryMeta || {}) };
    meta[rel] = { tags: Array.isArray(data.tags) ? data.tags : [],
      notes: typeof data.notes === 'string' ? data.notes
        : typeof data.note === 'string' ? data.note : '',
      updatedAt: entry.updatedAt || iso() };
    patch.libraryMeta = meta;
  } else if (entry.kind === 'folder') {
    const name = safeRel((data && data.name) || entry.name);
    if (name) patch.syncFolders = [name];
  }
  return patch;
}

module.exports = { SYNC_VERSION, SYNC_ENDPOINTS, FILE_KINDS, DATA_KINDS, FILE_EXT,
  SETTINGS_ALLOW, PROFILE_KEYS, SLICER_SELECTION_KEYS, sha256, hashFile,
  stripSecrets, hasSecretKey, isSecretKey, safeRel, safeJoinSync,
  canonicalStringify, canonicalFolder, canonicalRel, kindForName,
  dataHash, buildManifest, validateManifest, diffManifests, planSync,
  SAFE_ID_RE, sanitizeImportedIds, parseBackup,
  normalizeChoice, conflictCopyName, applyDataEntry, entryId, toMs };
