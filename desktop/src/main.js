'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Menu,
  clipboard, session } = require('electron');
const { resolveEditLang, buildContextMenuTemplate, buildEditSubmenu,
  EDIT_LABELS } = require('./lib/edit-menu');
const fs = require('fs'), path = require('path'), os = require('os');
const { scanLibrary, scanLibraryAsync } = require('./lib/scan');
const { parseGcodeMeta } = require('./lib/gcode');
const { parseStl, parseStlPreview, zipEntry } = require('./lib/stl');
const { PcServer, hashPin, serverPinFormatError } = require('./lib/server');
const { PhoneClient } = require('./lib/phone');
const { HaClient, formatDiagnosis, sanitizeHaErrorBody,
  sanitizeHaPayload } =
  require('./lib/ha');
const syncLib = require('./lib/sync');
const haTest = require('./lib/ha-testprint');
const haDiscovery = require('./lib/ha-discovery');
const haControls = require('./lib/ha-controls');
const haStatus = require('./lib/ha-status');
const { PLATFORM_DOMAINS, platformPartition, platformUrlAllowed,
  platformPopupAllowed, platformNavigationAllowed, chromeUserAgent,
  downloadFileName, isImportableDownload } = require('./lib/platforms');
const { stlTo3mf } = require('./lib/threemf');
const { findEngine, sliceWithEngine } = require('./lib/slicer-cli');
const { printablesSearch, SOURCES } = require('./lib/models');
const { CATALOG: ORIGINAL_CATALOG, detectSlicers, fetchRegistryEntries,
  downloadInstaller, openSlicer, isOfficialUrl } = require('./lib/original-slicers');

const storeFile = () => path.join(app.getPath('userData'), 'druckwerk.json');
let store = { settings: {}, favorites: [], libraryRoot: null };
store.settings = store.settings || {};
try { store = { ...store, ...JSON.parse(fs.readFileSync(storeFile(), 'utf8')) }; } catch {}
function saveStore() {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  const tmp = storeFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, storeFile()); /* atomar: kein halber Store bei Absturz */
}
function uniquePath(full) {
  if (!fs.existsSync(full)) return full;
  const ext = path.extname(full);
  const base = full.slice(0, full.length - ext.length);
  let n = 2;
  while (fs.existsSync(base + ' (' + n + ')' + ext)) n++;
  return base + ' (' + n + ')' + ext;
}
const phone = new PhoneClient();
let pcServer = null, serverPort = 8765, mainWindow = null;

const editLang = () => resolveEditLang(
  store.settings && store.settings.language, app.getLocale());

function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 980, minHeight: 640,
    title: 'DruckWerk', backgroundColor: '#f3efe6', autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  /* Rechtsklick-Menü für alle Textfelder (Token/PIN/Adresse/Suche/Zahlen):
     Electron bringt von Haus aus keins mit – ohne dieses Menü geht
     Einfügen per Rechtsklick gar nicht. Inhalte werden nie protokolliert. */
  win.webContents.on('context-menu', (_event, params) => {
    const template = buildContextMenuTemplate(params, editLang());
    if (template.length) Menu.buildFromTemplate(template).popup({ window: win });
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow = win;
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  return win;
}
app.whenReady().then(() => {
  /* Eigenes Bearbeiten-Menü statt Electron-Standard: Rollen für
     Rückgängig/Ausschneiden/Kopieren/Einfügen/Alles auswählen sind damit
     immer registriert (Menüleiste bleibt versteckt). Die Tastenkürzel
     selbst bedient der Renderer über die IPC-Zwischenablage, damit
     Strg+V / Umschalt+Einfg auf jedem System sicher ankommen. */
  const lang = editLang();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: EDIT_LABELS[lang].edit, submenu: buildEditSubmenu(lang) }
  ]));
  createWindow();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

const H = (name, fn) => ipcMain.handle(name, async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; }
  catch (e) { return { ok: false, error: e.message || String(e) }; }
});

/* Zwischenablage für Einfügen-Knopf + Strg+V/Umschalt+Einfg im Renderer.
   Nur auf ausdrückliche Nutzeraktion, Inhalte werden nie protokolliert. */
H('clipboard:readText', () => clipboard.readText());
H('clipboard:writeText', text => { clipboard.writeText(String(text ?? '')); return true; });
/* PIN-Hash nie an den Renderer geben; Klartext-PIN aus alten
   Versionen beim Start aus dem Store entfernen. */
if (store.settings && store.settings.serverPin) {
  if (!store.serverPinHash)
    store.serverPinHash = hashPin(store.settings.serverPin);
  delete store.settings.serverPin; saveStore();
}
let haTokenMemory = '';
function encryptSecretEarly(value) {
  if (!value || !safeStorage.isEncryptionAvailable()) return null;
  return safeStorage.encryptString(String(value)).toString('base64');
}
/* HA-Token aus alten Versionen (Klartext in settings) migrieren:
   verschlüsselt ablegen oder nur im Arbeitsspeicher behalten.
   Nie wieder Klartext in der Datei. */
if (store.settings && store.settings.haToken) {
  const enc = encryptSecretEarly(store.settings.haToken);
  if (enc) store.haTokenEnc = enc;
  else haTokenMemory = store.settings.haToken;
  delete store.settings.haToken; saveStore();
}
if (!store.deviceId) {
  store.deviceId = 'desktop-' +
    require('crypto').randomBytes(6).toString('hex');
  saveStore();
}
const publicStore = () => {
  const { serverPinHash, haTokenEnc, ...rest } = store;
  const out = { ...rest, settings: { ...(rest.settings || {}) },
    hasHaToken: !!(haTokenEnc || haTokenMemory) };
  delete out.settings.haToken; delete out.settings.serverPin;
  if (out.printerSetup) {
    out.printerSetup = Object.fromEntries(
      Object.entries(out.printerSetup)
        .filter(([k]) => ['anycubic', 'offline'].includes(k))
        .map(([k, cfg]) => [k, { ...cfg, secret: undefined }]));
  }
  return out;
};
H('store:get', () => publicStore());
H('store:set', patch => {
  const { serverPinHash, haTokenEnc, hasHaToken, ...safe } = patch || {};
  if (safe.settings) {
    delete safe.settings.serverPin; delete safe.settings.haToken;
    /* Discovery schreibt nur der Hauptprozess (ha:test/ha:printers/
       ha:diagnose/ha:saveDiscoveryManual); ein veralteter Renderer-
       Stand darf gefundene IDs/manuelle Fallbacks nicht löschen. */
    if (store.settings && store.settings.haPrinterDiscovery)
      safe.settings.haPrinterDiscovery =
        store.settings.haPrinterDiscovery;
    else delete safe.settings.haPrinterDiscovery;
    if (store.settings && store.settings.haPrinterCameras)
      safe.settings.haPrinterCameras =
        store.settings.haPrinterCameras;
    else delete safe.settings.haPrinterCameras;
  }
  if (safe.printerSetup) delete safe.printerSetup; /* nur über printer:saveSetup */
  delete safe.haCache; /* nur der Hauptprozess schreibt den HA-Cache */
  delete safe.haLastError; /* letzter HA-Fehler nur aus dem Main */
  store = { ...store, ...safe }; saveStore(); return publicStore();
});
H('dialog:folder', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'],
    title: 'Bibliotheks-Ordner wählen (z. B. C:\\3D Druck)' });
  return r.canceled ? null : r.filePaths[0];
});
H('dialog:file', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openFile'],
    filters: [{ name: '3D-Dateien', extensions: ['stl','3mf','gcode','step','stp','obj'] }] });
  return r.canceled ? null : r.filePaths[0];
});
H('library:scan', async root => { store.libraryRoot = root; saveStore(); return scanLibraryAsync(root); });
H('file:meta', full => {
  const ext = path.extname(full).toLowerCase();
  if (ext === '.gcode' || ext === '.bgcode') return { kind: 'gcode', meta: parseGcodeMeta(full) };
  if (ext === '.stl') {
    const r = parseStlPreview(fs.readFileSync(full));
    return { kind: 'stl', triangles: r.triangles, bounds: r.bounds,
      volumeCm3: r.volumeCm3, preview: r.preview };
  }
  if (ext === '.3mf') {
    const buf = fs.readFileSync(full);
    const thumb = zipEntry(buf, /(thumbnail|plate_1).*\.png$/i);
    return { kind: '3mf', thumb: thumb ? 'data:image/png;base64,' + thumb.toString('base64') : null };
  }
  return { kind: 'other' };
});
H('file:stlTris', full => {
  if (path.extname(String(full || '')).toLowerCase() !== '.stl')
    throw new Error('Bitte eine STL-Datei wählen.');
  const tris = parseStl(fs.readFileSync(full));
  if (!tris.length) throw new Error('STL enthält keine Dreiecke.');
  if (tris.length > 2000000)
    throw new Error('STL ist für die Druckplatte zu groß (über 2 Mio. Dreiecke). Bitte im Slicer öffnen.');
  return tris;
});
H('file:openExternal', full => shell.openPath(full));
H('file:reveal', full => shell.showItemInFolder(full));
H('file:saveText', async (name, text) => {
  const r = await dialog.showSaveDialog({ defaultPath: name });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, text); return r.filePath;
});
H('file:save3mf', async (name, stlText) => {
  const r = await dialog.showSaveDialog({ defaultPath: name,
    filters: [{ name: '3MF', extensions: ['3mf'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, stlTo3mf(stlText, name)); return r.filePath;
});
H('file:saveToLibrary', (name, text) => {
  const dir = path.join(store.libraryRoot || app.getPath('documents'), 'Generator');
  fs.mkdirSync(dir, { recursive: true });
  const full = uniquePath(path.join(dir, path.basename(name)));
  fs.writeFileSync(full, text); return full;
});
H('slicer:findEngine', custom => findEngine(custom));
H('slicer:openIn', (engine, file) => {
  if (!engine || !fs.existsSync(engine))
    throw new Error('Slicer nicht gefunden. Bitte OrcaSlicer/Anycubic Slicer Next installieren oder Pfad eintragen.');
  if (!file || !fs.existsSync(file))
    throw new Error('Modelldatei nicht gefunden. Bitte erneut wählen.');
  const { spawn } = require('child_process');
  const child = spawn(engine, [file], { detached: true, stdio: 'ignore' });
  child.on('error', () => {}); /* nie Hauptprozess reißen */
  child.unref();
  return true;
});
H('slicer:slice', async opts => {
  const outDir = path.join(app.getPath('documents'), 'DruckWerk', 'G-Code');
  return sliceWithEngine({ ...opts, outDir });
});
// Handy-Handshake
H('phone:test', base => phone.test(base));
H('phone:connect', (base, pin) => phone.connect(base, pin));
H('phone:library', () => phone.library());
H('phone:printer', () => phone.printer());
H('phone:camera', async entity => 'data:image/jpeg;base64,' + (await phone.camera(entity)).toString('base64'));
H('phone:download', async (rel, src) => {
  const buf = await phone.download(rel, src);
  const dir = path.join(store.libraryRoot || app.getPath('documents'), 'Vom Handy');
  fs.mkdirSync(dir, { recursive: true });
  const full = uniquePath(path.join(dir, path.basename(rel)));
  fs.writeFileSync(full, buf); return full;
});
H('phone:upload', async full => {
  const st = fs.statSync(full);
  if (st.size > 256 * 1024 * 1024)
    throw new Error('Datei ist größer als 256 MB und wird nicht ans Handy gesendet. Bitte kleinere Datei wählen.');
  return phone.upload(path.basename(full), fs.readFileSync(full));
});
H('server:start', async (pin, allowUpload, port) => {
  serverPort = port || 8765;
  if (pin) {
    const pinErr = serverPinFormatError(pin);
    if (pinErr) throw new Error(pinErr);
  }
  if (pin) { store.serverPinHash = hashPin(String(pin)); saveStore(); }
  if (!store.serverPinHash)
    throw new Error('Bitte PIN mit 6 bis 10 Ziffern festlegen.');
  if (pcServer) await pcServer.stop();
  pcServer = new PcServer(() => ({
    pinHash: store.serverPinHash,
    allowUpload: !!(store.settings && store.settings.serverUpload),
    libraryRoot: store.libraryRoot,
    favorites: store.favorites || [],
    toggleFavorite: rel => {
      store.favorites = store.favorites || [];
      const i = store.favorites.indexOf(rel);
      if (i >= 0) store.favorites.splice(i, 1);
      else store.favorites.push(rel);
      saveStore(); return store.favorites;
    },
    deviceId: store.deviceId,
    deviceName: os.hostname() || 'DruckWerk Desktop',
    getSyncStore: () => store,
    applySyncEntry: (entry, action) => {
      const patch = syncLib.applyDataEntry(store, entry, { action });
      const folders = patch.syncFolders || [];
      delete patch.syncFolders;
      store = { ...store, ...patch }; saveStore();
      if (store.libraryRoot) for (const f of folders) {
        const dir = syncLib.safeJoinSync(store.libraryRoot, f);
        if (dir) fs.mkdirSync(dir, { recursive: true });
      }
    }
  }));
  const addrs = await pcServer.start(serverPort);
  return { addresses: addrs, port: serverPort, hasPin: true };
});
H('server:stop', async () => { if (pcServer) await pcServer.stop(); pcServer = null; return true; });
H('server:info', () => ({ running: !!pcServer, port: serverPort,
  hasPin: !!store.serverPinHash,
  allowUpload: !!(store.settings && store.settings.serverUpload),
  sessions: pcServer ? pcServer.sessionCount() : 0,
  addresses: pcServer ? pcServer.addresses(serverPort) : [] }));

// Drucker-Auswahl/Einrichtung: nur Anycubic oder Ohne Verbindung.
// Fremde Verbindungswege (LAN-Tests anderer Marken) gibt es nicht
// mehr; alte gespeicherte Einträge werden ignoriert/entfernt.
function decryptSecret(value) {
  if (!value) return '';
  try { return safeStorage.decryptString(Buffer.from(value, 'base64')); }
  catch { return ''; }
}
H('printer:getSetup', () => {
  const setup = store.printerSetup || {};
  const out = {};
  for (const kind of ['anycubic', 'offline'])
    if (setup[kind]) out[kind] = { ...setup[kind], secret: undefined };
  const selected = ['anycubic', 'offline'].includes(store.printerKind)
    ? store.printerKind : 'anycubic';
  return { selected, setup: out };
});
H('printer:saveSetup', (kind, cfg = {}) => {
  if (!['anycubic', 'offline'].includes(kind))
    throw new Error('Nur Anycubic oder Ohne Verbindung.');
  store.printerKind = kind;
  store.printerSetup = store.printerSetup || {};
  const old = store.printerSetup[kind] || {};
  const { secret, apiKey, host, serial, ...rest } = cfg || {};
  store.printerSetup[kind] = { ...old, ...rest };
  delete store.printerSetup[kind].secret;
  saveStore();
  return { selected: kind };
});
// Home Assistant: Token nur verschlüsselt (safeStorage/DPAPI) oder
// im Arbeitsspeicher, nie Klartext-Datei, nie Log, nie Renderer.
function haTokenSaved() {
  if (haTokenMemory) return haTokenMemory;
  return store.haTokenEnc ? decryptSecret(store.haTokenEnc) : '';
}
/* Ausgewählter Drucker ist verbindlich: Startweg-Auswahl
   (gespeichert) vor Modell-Auswahl in der Einrichtung
   (z. B. Kobra S1 Combo). Discovery/Controls/Kamera/Heizen
   filtern darauf – der andere Drucker macht nichts mehrdeutig. */
function haSelectedPrinter() {
  const saved = store.settings.haPrinterDiscovery || {};
  const model = ((store.printerSetup || {}).anycubic || {}).model || '';
  const m = haDiscovery.modelKeyOfText(model);
  const key = saved.selectedPrinterKey || (m && m.key) || null;
  const entry = key && saved.printers && saved.printers[key];
  return { key,
    label: (entry && entry.label) ||
      (key === (m && m.key) ? model : '') ||
      haDiscovery.PRINTER_LABEL[key] || model || '' };
}
function haClient(base, token) {
  const useBase = base || store.settings.haBase || '';
  const useToken = token || haTokenSaved();
  const sel = haSelectedPrinter();
  return new HaClient(useBase, useToken,
    { selectedPrinterKey: sel.key,
      selectedPrinterLabel: sel.label });
}
H('ha:saveCreds', (base, token) => {
  if (base) store.settings.haBase = String(base).trim();
  if (token) {
    const enc = encryptSecretEarly(String(token).trim());
    if (enc) { store.haTokenEnc = enc; haTokenMemory = ''; }
    else haTokenMemory = String(token).trim();
  }
  delete store.settings.haToken;
  saveStore();
  return { hasToken: !!(store.haTokenEnc || haTokenMemory),
    base: store.settings.haBase || '' };
});
/* Letzter erfolgreicher HA-Stand als Cache (ohne Token, schlank):
   Bei Fehler/Timeout zeigt die UI ihn mit Zeitstempel statt leer
   oder endlos „Lädt …“. Cache gilt nie als „verbunden“. */
function haCacheSave(patch) {
  store.haCache = { ...(store.haCache || {}), ...patch,
    at: new Date().toISOString() };
  saveStore();
  return store.haCache;
}
/* Cache schlank, aber mit (bereinigten) Attributen + Analyse,
   damit Status/Temperaturen auch beim ersten Start als Cache
   sichtbar sind statt „Unbekannt · Düse –“. Keine Tokens:
   Attribute sind in ha-status bereits bereinigt. */
const haCacheSlim = list => (list || []).slice(0, 500)
  .map(e => ({ id: e.id, name: e.name, state: e.state,
    attrs: e.attrs || {} }));
const haManual = () => {
  /* Falsche Alt-Zuordnungen (Ziel- statt Ist-Entität, anderer
     Drucker charlies_s1/charlie_druck, ACE-Trocknung, Lüfter)
     für den ausgewählten Drucker verwerfen – die Erkennung
     ordnet die Rolle dann neu zu. */
  const sel0 = haSelectedPrinter();
  const manual = haStatus.sanitizeManualRoles(
    { ...((store.settings && store.settings.haEntities) || {}) },
    sel0.key).manual;
  /* Alte globale Kamera-Zuordnung (evtl. Küchenkamera) gilt nur,
     wenn sie ausdrücklich als Kamera des ausgewählten Druckers
     gespeichert ist – sonst wird sie ignoriert, nicht geraten. */
  const sel = haSelectedPrinter();
  const chosen = (store.settings.haPrinterCameras || {})[sel.key];
  if (manual.camera && manual.camera !== chosen) delete manual.camera;
  if (chosen) manual.camera = chosen;
  return manual;
};
/* Discovery-Ergebnis pro Drucker in Settings speichern
   (configEntry/printerId/deviceId getrennt, keine Secrets,
   manuelle Fallbacks bleiben). Rückgabe = gespeicherter Stand. */
function haDiscoverySave(discovery) {
  if (!discovery) return store.settings.haPrinterDiscovery || null;
  store.settings.haPrinterDiscovery = haDiscovery.mergeDiscovery(
    store.settings.haPrinterDiscovery, discovery);
  saveStore();
  return store.settings.haPrinterDiscovery;
}
/* Letzten HA-Fehler (Status + bereinigter Body, nie Token)
   speichern: Einstellungen → Diagnose zeigt ihn kopierbar.
   Nur Feldnamen der Payload, keine Werte/Dateiinhalte. */
function haRecordError(action, e, payloadFields, payload) {
  if (!e || (!e.httpStatus && !e.haBody)) return;
  store.haLastError = {
    at: new Date().toISOString(), action: String(action || 'HA'),
    httpStatus: e.httpStatus || null,
    body: e.haBody ? sanitizeHaErrorBody(e.haBody) : '',
    message: sanitizeHaErrorBody(e.message || String(e)),
    payloadFields: Array.isArray(payloadFields)
      ? payloadFields.slice(0, 30) : [],
    /* Gesendete Payload bereinigt (Werte ohne Token/Secrets/
       Dateiinhalt) – erklärt einen 400 direkt in der Diagnose. */
    payload: payload ? sanitizeHaPayload(payload) : null };
  saveStore();
}
/* Manueller Fallback (eingeklappt in der UI): leer = automatisch. */
H('ha:saveDiscoveryManual', (printerKey, manual) => {
  const key = String(printerKey || '');
  if (!/^[a-z0-9-]{1,40}$/.test(key))
    throw new Error('Unbekannter Drucker für manuelle Angaben.');
  const saved = store.settings.haPrinterDiscovery ||
    { printers: {}, service: null, notes: [] };
  saved.printers = saved.printers || {};
  const entry = saved.printers[key] ||
    { key, label: key, configEntry: null, printerId: null,
      deviceId: null, sources: {}, ambiguous: {} };
  entry.manual = haDiscovery.sanitizeManual(manual || {});
  saved.printers[key] = entry;
  store.settings.haPrinterDiscovery = saved;
  saveStore();
  return saved;
});
/* Auswahl-Assistent: nur echte Kandidaten des ausgewählten
   Druckers speichern (verständliche Namen in der UI, Wert hier
   geprüft). Auswahl bleibt in den Settings erhalten. */
H('ha:saveDiscoveryChoice', (printerKey, field, value) => {
  const saved = haDiscovery.saveChoice(
    store.settings.haPrinterDiscovery || {}, printerKey, field, value);
  store.settings.haPrinterDiscovery = saved;
  saveStore();
  return saved;
});
/* Ausgewählten Drucker verbindlich speichern (Startweg-Menü). */
H('ha:selectDiscoveryPrinter', printerKey => {
  const key = String(printerKey || '');
  if (!/^[a-z0-9-]{1,40}$/.test(key))
    throw new Error('Unbekannter Drucker.');
  const saved = store.settings.haPrinterDiscovery ||
    { printers: {}, service: null, notes: [] };
  saved.selectedPrinterKey = key;
  store.settings.haPrinterDiscovery = saved;
  saveStore();
  return saved;
});
/* Kamera je Drucker speichern (ausdrückliche Wahl; automatisch
   wird nie eine fremde/Küchenkamera genommen). */
H('ha:savePrinterCamera', (printerKey, entity) => {
  const key = String(printerKey || '');
  if (!/^[a-z0-9-]{1,40}$/.test(key))
    throw new Error('Unbekannter Drucker für die Kamera.');
  const cam = String(entity || '');
  if (cam && !/^camera\.[a-z0-9_]+$/i.test(cam))
    throw new Error('Bitte eine Kamera-Entität auswählen (camera.…).');
  const map = { ...(store.settings.haPrinterCameras || {}) };
  if (cam) map[key] = cam; else delete map[key];
  store.settings.haPrinterCameras = map;
  saveStore();
  return map;
});
/* Vorheizen/Abkühlen für den ausgewählten Drucker. Heizen nur
   mit ausdrücklicher Bestätigung, Zielwerte in Grenzen, genau
   ein Aufruf je Entität/Aktion, kein Retry. „Beide“ setzt
   Bett (85 °C bei PETG, betttemperatur_einstellen) UND Düse,
   Bett zuerst; danach Ziel/Ist zurücklesen – steht das
   Bett-Ziel nicht in HA, ist das ein Fehler, kein Erfolg.
   Fehlt eine Heiz-Aktion, ehrlicher Fehler, nichts gesendet. */
H('ha:heat', async (opts = {}) => {
  const sel = haSelectedPrinter();
  const key = String(opts.printerKey || sel.key || '');
  if (!key || (sel.key && key !== sel.key))
    throw new Error('Bitte zuerst den Drucker auswählen' +
      (sel.label ? ' (ausgewählt ist ' + sel.label + ')' : '') +
      '. Es wurde nichts gesendet.');
  if (!opts.connected)
    throw new Error('Home Assistant ist noch nicht verbunden. ' +
      'Zuerst „Verbindung prüfen“. Es wurde nichts gesendet.');
  const saved = store.settings.haPrinterDiscovery || {};
  const control = saved.controls && saved.controls[key];
  const entry = (saved.printers || {})[key];
  if (!control)
    throw new Error('Drucker-Menü noch nicht geladen. Zuerst ' +
      '„Drucker-Entitäten laden“. Es wurde nichts gesendet.');
  const built = haControls.buildHeatCalls(control, entry,
    String(opts.mode || 'both'),
    { nozzle: opts.nozzle, bed: opts.bed }, !!opts.confirmed);
  const client = haClient(opts.base, opts.token);
  const done = [];
  for (const call of built.calls) {
    try {
      await client.service(call.domain, call.service, call.data);
      done.push(call.label);
    } catch (e) {
      haRecordError('Vorheizen/Abkühlen ' + call.domain + '.' +
        call.service + ' (' + call.label + ')', e,
        Object.keys(call.data || {}), call.data);
      throw new Error(((call.role || '').includes('bed')
          ? 'Bett-Ziel nicht gesetzt (' + call.label + '): '
          : 'Heizen nicht gesendet (' + call.label + '): ') +
        e.message +
        (done.length
          ? ' Bereits gesendet: ' + done.join('; ') + '.'
          : ' Es wurde sonst nichts gesendet – die Düse heizt ' +
            'nicht allein.') +
        ' Kein automatischer zweiter Versuch.');
    }
  }
  /* Ziel/Ist-Rückmeldung: Ziel-Entitäten zurücklesen (HA darf
     kurz brauchen, deshalb wenige Versuche). Bett-Ziel steht
     nicht in HA = Fehler mit Ziel/Ist, kein „Erfolg“. */
  const hasTargetEntity = ['bed', 'nozzle'].some(role =>
    built.wanted[role] !== undefined &&
    control.heat && control.heat[role]);
  let feedback = null, readError = null;
  if (hasTargetEntity) {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt)
        await new Promise(r => setTimeout(r, 700));
      try {
        const states = await client.states();
        feedback = haControls.verifyHeatReadback(
          control, built.wanted, states);
        readError = null;
        if (feedback.ok) break;
      } catch (e) { readError = e; }
    }
    if (feedback && !feedback.ok)
      throw new Error(feedback.failures.join('; ') +
        '. Gesendet: ' + done.join('; ') +
        '. Bitte Bett-Entität in Home Assistant prüfen, ' +
        'kein automatischer zweiter Versuch.');
    if (!feedback)
      throw new Error('Heiz-Ziele gesendet (' + done.join('; ') +
        '), aber Ziel/Ist konnte nicht zurückgelesen werden: ' +
        (readError ? readError.message : 'keine Antwort') +
        ' Bitte Temperaturen im Drucker-Menü prüfen – ' +
        'besonders, ob das Bett-Ziel gesetzt ist.');
  }
  return { ok: true, printerKey: key,
    wanted: built.wanted,
    feedback: feedback ? feedback.lines : [],
    message: built.label + ': ' +
      (String(opts.mode || 'both') === 'cooldown'
        ? 'Abkühlen gesetzt – ' : 'Vorheizen gesetzt – ') +
      (feedback && feedback.lines.length
        ? feedback.lines.join(' · ')
        : done.join('; ')) +
      '. Temperaturen beobachten, Drucker nicht ' +
      'unbeaufsichtigt heizen lassen.' };
});
H('ha:test', async (base, token) => {
  const client = haClient(base, token);
  const r = captureCameraFallbacks(await client.test());
  const discovery = haDiscoverySave(r.discovery);
  const cache = haCacheSave({ base: client.base,
    counts: { entities: r.entities, anycubic: r.anycubic,
      cameras: r.cameras } });
  return { ...r, discovery, cache };
});
H('ha:printers', async (base, token) => {
  const client = haClient(base, token);
  const manual = haManual();
  const statusResult = captureCameraFallbacks(
    await client.printerStatus(manual));
  const { entities: list, analysis, discovery: found } =
    statusResult;
  const discovery = haDiscoverySave(found);
  const cache = haCacheSave({ base: client.base,
    entities: haCacheSlim(list), analysis });
  const suggestions = haTest.suggestEntities(list, manual,
    { selectedPrinterKey: haSelectedPrinter().key });
  return { entities: list, suggestions, analysis, discovery,
    checkedAt: cache.at, cache };
});
/* Diagnose: wirft nicht, trennt erreichbar/Token/Entitäten,
   kopierbarer Text ohne Token. Aktualisiert bei Erfolg den Cache. */
H('ha:diagnose', async (base, token) => {
  const useBase = base || store.settings.haBase || '';
  const useToken = token || haTokenSaved();
  const selDiag = haSelectedPrinter();
  const d = await HaClient.diagnose(useBase, useToken,
    { manual: haManual(),
      selectedPrinterKey: selDiag.key,
      selectedPrinterLabel: selDiag.label });
  captureCameraFallbacks(d);
  let cache = store.haCache || null;
  let discovery = store.settings.haPrinterDiscovery || null;
  if (d.ok) {
    discovery = haDiscoverySave(d.discovery);
    cache = haCacheSave({ base: d.base,
      counts: { entities: d.entitaeten, anycubic: d.anycubic,
        cameras: d.kameras }, analysis: d.drucker });
  }
  return { diagnosis: d, discovery,
    lastError: store.haLastError || null,
    text: formatDiagnosis(d, discovery, store.haLastError),
    cache };
});
/* Letztes Kamerabild je Entität (nur Arbeitsspeicher) mit
   Zeitstempel – bei Fehler zeigt die UI es als Cache statt
   endlos zu laden. Guard: nur Kamera des ausgewählten Druckers
   (gespeicherte Wahl oder erkannte Druckerkamera); eine
   Küchenkamera geht nur nach ausdrücklicher Auswahl. */
const haCameraCache = new Map();
/* entity_picture-Fallbacks nur im Arbeitsspeicher (signierte
   URLs nie in Store/Settings/Diagnose/Renderer). */
const haCameraPictures = new Map();
function captureCameraFallbacks(obj) {
  const map = obj && obj.cameraFallbacks;
  if (map && typeof map === 'object')
    for (const [entity, pic] of Object.entries(map))
      haCameraPictures.set(entity, pic);
  if (obj) delete obj.cameraFallbacks;
  return obj;
}
H('ha:camera', async (base, token, entity, printerKey) => {
  const sel = haSelectedPrinter();
  const key = String(printerKey || sel.key || '');
  const saved = store.settings.haPrinterDiscovery || {};
  const chosen = (store.settings.haPrinterCameras || {})[key];
  const control = saved.controls && saved.controls[key];
  const known = new Set([
    ...(chosen ? [chosen] : []),
    ...((control && control.cameras) || []).map(c => c.entity),
    ...(control && control.camera ? [control.camera] : [])]);
  if (key && known.size && !known.has(entity))
    throw new Error('Diese Kamera gehört nicht zum ausgewählten ' +
      'Drucker' + (sel.label ? ' (' + sel.label + ')' : '') +
      ' und wird nicht geladen. Bitte im Drucker-Menü die ' +
      'Druckerkamera wählen (Auswahl wird gespeichert).');
  /* Fallback nur Kameras desselben Druckers: verfügbare
     Kamera zuerst (Cloud idle schlägt lokale unavailable),
     unter verfügbaren lokale vor Cloud. */
  const camState = e => {
    const hit = ((control && control.cameras) || [])
      .find(c => c.entity === e);
    return hit ? String(hit.state || '') : '';
  };
  const camRank = e =>
    (/^(unavailable|unknown)$/i.test(camState(e)) ? 10 : 0) +
    (/cloud/.test(e) ? 1 : 0);
  const candidates = [...known].sort((a, b) =>
    camRank(a) - camRank(b) ||
    (a === entity ? -1 : b === entity ? 1 : 0));
  if (!candidates.includes(entity)) candidates.unshift(entity);
  let lastError = null;
  for (const candidate of candidates) {
    try {
      const buf = await haClient(base, token).camera(candidate,
        { entityPicture: haCameraPictures.get(candidate) || '' });
      const mime = buf[0] === 0x89 ? 'image/png'
        : buf.length > 12 &&
            buf.toString('ascii', 8, 12) === 'WEBP'
          ? 'image/webp' : 'image/jpeg';
      const result = { dataUrl: 'data:' + mime + ';base64,' +
          buf.toString('base64'),
        entity: candidate, printerKey: key, cached: false,
        at: new Date().toISOString() };
      haCameraCache.set(entity, result);
      haCameraCache.set(candidate, result);
      return result;
    } catch (e) { lastError = e; }
  }
  const cached = haCameraCache.get(entity);
  if (cached)
    return { ...cached, cached: true,
      error: lastError && lastError.message };
  throw lastError;
});
/* Drucker-Aktion über HA: nur zugeordnete Button-/Switch-Entität,
   Start nur mit einer Bestätigung + Upload.
   Kein Auto-Start, kein Retry: genau ein Service-Aufruf. */
H('ha:action', async (action, entity, opts = {}) => {
  /* Upload und Start strikt getrennt:
     - action=upload + HA-Upload-Aktion: nur hochladen, startet
       keinen Druck, keine Bestätigung nötig.
     - action=start + reine HA-Start-Aktion: Upload muss vorher
       getrennt erledigt sein, Start nur nach einer
       Bestätigung.
     - Nur wenn HA keine reine Start-Aktion anbietet, bleibt die
       kombinierte print_and_upload-Aktion der Startweg (ebenfalls
       nur nach einer Bestätigung, genau ein Aufruf).
     Payload exakt aus der /api/services-Beschreibung
     (buildPrintAndUploadData), kein Auto-Retry. HA-Fehler
     (Status + bereinigter Body) landen in der Diagnose. */
  const useService = (action === 'start' &&
      opts.usePrintAndUploadService) ||
    (action === 'upload' && opts.useUploadService);
  if (useService) {
    const saved = store.settings.haPrinterDiscovery || {};
    /* Alt-Stand <=1.8.9 kann print_local_file/change_print_*
       als Start-Aktion enthalten: nie senden, nur echte
       print_and_upload_*- bzw. reine Start-/Upload-Aktion. */
    const valid = haDiscovery.validStoredService;
    const service = action === 'upload'
      ? valid(saved.uploadService, ['upload']) ||
        valid(saved.combinedService, ['print_and_upload']) ||
        valid(saved.service, ['upload', 'print_and_upload'])
      : valid(saved.startService, ['start']) ||
        valid(saved.combinedService, ['print_and_upload']) ||
        valid(saved.service, ['start', 'print_and_upload']);
    const sel = haSelectedPrinter();
    if (sel.key && opts.printerKey && opts.printerKey !== sel.key)
      throw new Error('Ausgewählt ist ' + (sel.label || sel.key) +
        ' – ' + (action === 'upload' ? 'Upload' : 'Start') +
        ' für einen anderen Drucker wird nicht gesendet. ' +
        'Bitte Drucker-Auswahl prüfen.');
    if (!service)
      throw new Error(action === 'upload'
        ? 'Keine reine HA-Upload-Aktion in Home Assistant ' +
          'gefunden. Upload über Handy/Upload-Entität erledigen; ' +
          'die kombinierte print_and_upload-Aktion startet ' +
          'gleich mit und ist deshalb kein Upload-Schritt. ' +
          'Es wurde nichts gesendet.'
        : 'Keine HA-Start-Aktion in Home Assistant gefunden. ' +
          'Es wurde nichts gesendet.');
    const uploadedName = haDiscovery.extractUploadedGcodeFile(
      opts.uploadResponse,
      opts.uploadedGcodeFile || opts.uploadedName ||
      (opts.uploaded && opts.file
        ? path.basename(String(opts.file)) : ''));
    if (action === 'start') {
      const errors = haTest.validateServiceStart({
        connected: !!opts.connected, file: opts.file || '',
        uploadedName: opts.uploaded ? uploadedName : '',
        confirmed: !!opts.confirmed,
        printerKey: opts.printerKey || '', service });
      if (!opts.uploaded || !uploadedName ||
          !haDiscovery.isHaFileId(uploadedName))
        errors.push('Schritt 1 (Upload) zuerst getrennt ' +
          'erledigen – uploaded_gcode_file braucht die ' +
          'file_id aus /api/file_upload, keinen Dateinamen.');
      if (errors.length) throw new Error(errors.join(' '));
    } else {
      if (!opts.connected)
        throw new Error('Home Assistant ist noch nicht verbunden. ' +
          'Zuerst „Verbindung prüfen“. Es wurde nichts gesendet.');
      if (!opts.printerKey)
        throw new Error('Kein Drucker für den Upload ausgewählt. ' +
          'Es wurde nichts gesendet.');
      if (!opts.file)
        throw new Error('Keine G-Code-Datei gewählt. ' +
          'Es wurde nichts gesendet.');
    }
    const entry = (saved.printers || {})[opts.printerKey];
    if (!entry)
      throw new Error('Drucker-Angaben für den ausgewählten ' +
        'Drucker nicht gefunden. Zuerst „Drucker-Entitäten ' +
        'laden“ (automatische Erkennung/Auswahl-Assistent). ' +
        'Es wurde nichts gesendet.');
    const filePath = String(opts.file || '');
    const localOk = /\.gcode$/i.test(filePath) &&
      fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    const fileName = localOk ? path.basename(filePath)
      : uploadedName || path.basename(filePath);
    const fileArg = { name: fileName,
      uploaded: !!opts.uploaded,
      uploadedName: opts.uploaded ? uploadedName : '',
      slot: opts.aceSlot,
      entityId: opts.entityId || entity || '',
      uploadResponse: opts.uploadResponse || null };
    /* Kombinierte print_and_upload-Aktion ist kein Upload-
       Schritt: Upload getrennt über /api/file_upload, Start
       danach mit file_id als uploaded_gcode_file. */
    if (action === 'upload' && service.kind !== 'upload') {
      if (!localOk)
        throw new Error('Bitte eine vorhandene .gcode-Datei ' +
          'wählen. Es wurde nichts gesendet.');
      const size = fs.statSync(filePath).size;
      if (size > 16 * 1024 * 1024)
        throw new Error('G-Code-Datei ist größer als 16 MB und ' +
          'wird von Home Assistant über diesen Weg abgelehnt. ' +
          'Es wurde nichts gesendet.');
      let up;
      try {
        up = await haClient(opts.base, opts.token)
          .uploadFile(fileName, fs.readFileSync(filePath));
      } catch (e) {
        haRecordError('Schritt 1 (Upload an Home Assistant, ' +
          '/api/file_upload) für ' +
          (entry.label || opts.printerKey), e, ['file'],
          { file: fileName });
        throw new Error('Schritt 1 (Upload an Home Assistant) ' +
          'fehlgeschlagen: ' + e.message +
          ' Es wurde kein Druck gestartet.');
      }
      return { ok: true, action, entity: null,
        uploadedGcodeFile: up.fileId,
        message: 'Datei an Home Assistant hochgeladen (' +
          fileName + '). Das hat keinen Druck gestartet – ' +
          'Dann bestätigen und „Druck starten“ drücken.' };
    }
    let built = haDiscovery.buildPrintAndUploadData(
      service, entry, fileArg);
    if (built.needsContent) {
      if (!localOk)
        throw new Error('Bitte eine vorhandene .gcode-Datei ' +
          'wählen. Es wurde nichts gesendet.');
      const size = fs.statSync(filePath).size;
      if (size > 64 * 1024 * 1024)
        throw new Error('G-Code-Datei ist größer als 64 MB und ' +
          'wird nicht über die HA-Aktion gesendet. Bitte Button-' +
          'Entität/Handy-Weg nehmen. Es wurde nichts gesendet.');
      built = haDiscovery.buildPrintAndUploadData(service, entry,
        { ...fileArg, content: fs.readFileSync(filePath, 'utf8') });
    } else if (!localOk && !opts.uploaded) {
      throw new Error('Bitte eine vorhandene .gcode-Datei wählen ' +
        'oder erst den Upload erledigen. Es wurde nichts gesendet.');
    }
    if (!built.ok)
      throw new Error('HA-' +
        (action === 'upload' ? 'Upload' : 'Start') +
        '-Aktion noch nicht nutzbar: ' +
        [...built.missing.map(m => 'fehlt: ' + m),
         ...built.unknownRequired.map(u =>
           'unbekanntes Pflichtfeld: ' + u)].join('; ') +
        '. Es wurde nichts gesendet.');
    let r;
    try {
      r = await haClient(opts.base, opts.token)
        .service(service.domain, service.name, built.data,
          { returnResponse: !!service.response });
    } catch (e) {
      haRecordError((action === 'upload'
          ? 'Schritt 1 (Upload' : 'Schritt 2 (Start-Aktion') +
        ' über HA-Aktion ' + service.domain + '.' + service.name +
        ') für ' + (entry.label || opts.printerKey), e,
        built.payloadFields, built.data);
      throw new Error((action === 'upload'
          ? 'Schritt 1 (Upload über HA-Aktion ' +
            service.domain + '.' + service.name +
            ') fehlgeschlagen: '
          : 'Schritt 2 (Start-Aktion ' + service.domain + '.' +
            service.name + ' für ' +
            (entry.label || opts.printerKey) +
            ') fehlgeschlagen – der Upload (Schritt 1) war ' +
            'erledigt, der Druck wurde nicht gestartet und ' +
            'nicht automatisch wiederholt: ') + e.message);
    }
    const uploadedGcodeFile =
      haDiscovery.extractUploadedGcodeFile(r && r.data,
        built.uploadedGcodeFile || fileName);
    return { ok: true, action, entity: null, uploadedGcodeFile,
      message: action === 'upload'
        ? 'Datei über Home Assistant hochgeladen (' +
          uploadedGcodeFile + ', ' + service.domain + '.' +
          service.name + '). Das hat keinen Druck gestartet – ' +
          'Dann bestätigen und „Druck starten“ drücken.'
        : service.kind === 'start'
          ? 'Druck über Home Assistant gestartet (' +
            uploadedGcodeFile + ', ' + service.domain + '.' +
            service.name + '). Jetzt erste Schicht beobachten.'
          : 'Datei über Home Assistant an den Drucker gesendet ' +
            'und Druck gestartet (' + uploadedGcodeFile + ', ' +
            service.domain + '.' + service.name +
            '). Jetzt erste Schicht beobachten.' };
  }
  if (action === 'start') {
    const errors = haTest.validateStart({
      connected: !!opts.connected, uploaded: !!opts.uploaded,
      confirmed: !!opts.confirmed,
      startEntity: entity });
    if (errors.length) throw new Error(errors.join(' '));
  }
  if (['pause', 'cancel', 'resume'].includes(action) && !opts.confirmed)
    throw new Error('Bitte die Aktion am Drucker bestätigen. Es wurde nichts gesendet.');
  const svc = haTest.serviceForAction(action, entity);
  try {
    await haClient(opts.base, opts.token)
      .service(svc.domain, svc.service, svc.data);
  } catch (e) {
    haRecordError('HA-Aktion ' + action + ' (' + entity + ')', e,
      Object.keys(svc.data || {}), svc.data);
    throw e;
  }
  return { ok: true, action, entity,
    message: { start: 'Start an Home Assistant gesendet. Jetzt erste Schicht beobachten.',
      pause: 'Pause an Home Assistant gesendet.',
      resume: 'Fortsetzen an Home Assistant gesendet.',
      cancel: 'Abbruch an Home Assistant gesendet. Drucker am Gerät prüfen.',
      upload: 'Upload-Entität in Home Assistant ausgelöst. Das startet keinen Druck.' }[action] };
});
H('ha:testModel', () => {
  const model = haTest.testModelStl();
  const dir = path.join(store.libraryRoot || app.getPath('documents'),
    'Generator');
  fs.mkdirSync(dir, { recursive: true });
  const full = uniquePath(path.join(dir, model.name));
  fs.writeFileSync(full, model.text);
  return { path: full, name: path.basename(full), sizeMm: model.sizeMm };
});
H('url:open', url => { if (/^https:\/\//.test(url)) return shell.openExternal(url); throw new Error('Nur https-Links.'); });
H('file:importToLibrary', full => {
  const dir = path.join(store.libraryRoot || app.getPath('documents'), 'Importiert');
  fs.mkdirSync(dir, { recursive: true });
  const dest = uniquePath(path.join(dir, path.basename(full)));
  fs.copyFileSync(full, dest); return dest;
});

/* Modell-Plattformen: In-App-Browser mit dauerhafter Sitzung.
   Jede Plattform hat eine eigene persistente Electron-Partition
   (Cookies/LocalStorage der offiziellen Seite bleiben erhalten,
   auch nach App-Neustart). DruckWerk speichert oder protokolliert
   kein Passwort. Login-Popups der Plattform (z. B. Google/Apple)
   laufen als echtes Popup in derselben Sitzung – früher wurden
   sie ins Hauptfenster gezwungen und die Anmeldung brach ab.
   Zurück/Weiter/Neu laden/Startseite/Abmelden stehen im Menü des
   Plattform-Fensters. Downloads landen im Import-Ordner der
   Bibliothek und werden der Hauptansicht gemeldet. */
const platformWindows = new Map();
const platformDownloadSessions = new Set();
function platformSession(platform) {
  const ses = session.fromPartition(platformPartition(platform));
  ses.setUserAgent(chromeUserAgent(process.versions.chrome,
    process.platform));
  /* Keine Kamera/Mikro/Standort für Modellseiten. */
  ses.setPermissionRequestHandler((_wc, _perm, callback) =>
    callback(false));
  if (!platformDownloadSessions.has(platform)) {
    platformDownloadSessions.add(platform);
    ses.on('will-download', (_event, item) => {
      const dir = path.join(store.libraryRoot ||
        app.getPath('documents'), 'Importiert');
      fs.mkdirSync(dir, { recursive: true });
      const safeName = downloadFileName(item.getFilename());
      const dest = uniquePath(path.join(dir, safeName));
      item.setSavePath(dest);
      item.once('done', (_e, state) => {
        const name = path.basename(dest);
        if (mainWindow && !mainWindow.isDestroyed())
          mainWindow.webContents.send('platform:download',
            { platform, name, path: dest, state,
              importable: isImportableDownload(name) });
        if (state === 'completed') {
          if (store.libraryRoot) { /* Bibliothek liest neu ein */ }
          dialog.showMessageBox({
            type: 'info', title: 'Download fertig',
            message: name + ' ist in DruckWerk importiert.',
            detail: dest + (isImportableDownload(name)
              ? '\nDie Datei steht jetzt in der Bibliothek (Ordner Importiert).'
              : '\nHinweis: Das ist keine STL/3MF/G-Code-Datei – zum Drucken bitte die Modelldatei von der Plattform laden.'),
            buttons: ['OK', 'Ordner öffnen']
          }).then(r => {
            if (r.response === 1) shell.showItemInFolder(dest);
          }).catch(() => {});
        } else if (state !== 'cancelled') {
          dialog.showMessageBox({
            type: 'warning', title: 'Download nicht fertig',
            message: 'Der Download von ' + name +
              ' wurde nicht abgeschlossen (' + state + ').',
            detail: 'Bitte auf der Plattform erneut herunterladen. ' +
              'Angemeldet bleibst du in diesem Fenster.'
          }).catch(() => {});
        }
      });
    });
  }
  return ses;
}
function platformMenu(platform, name, homeUrl, win) {
  const wc = win.webContents;
  const nav = () => wc.navigationHistory || wc;
  const canBack = () => nav().canGoBack ? nav().canGoBack()
    : wc.canGoBack && wc.canGoBack();
  const canFwd = () => nav().canGoForward ? nav().canGoForward()
    : wc.canGoForward && wc.canGoForward();
  return Menu.buildFromTemplate([
    { label: String(name || platform), submenu: [
      { label: 'Zurück', accelerator: 'Alt+Left',
        click: () => { if (canBack()) nav().goBack(); } },
      { label: 'Weiter', accelerator: 'Alt+Right',
        click: () => { if (canFwd()) nav().goForward(); } },
      { label: 'Neu laden', accelerator: 'CmdOrCtrl+R',
        click: () => wc.reload() },
      { label: 'Startseite der Plattform',
        click: () => win.loadURL(homeUrl) },
      { type: 'separator' },
      { label: 'Im Systembrowser öffnen (eigene Sitzung dort)',
        click: () => shell.openExternal(wc.getURL() || homeUrl) },
      { label: 'Abmelden / Sitzung löschen',
        click: async () => {
          await clearPlatformSession(platform);
          win.loadURL(homeUrl);
        } },
      { type: 'separator' },
      { label: 'Fenster schließen', accelerator: 'CmdOrCtrl+W',
        click: () => win.close() }
    ] },
    { label: 'Bearbeiten', submenu: buildEditSubmenu(editLang()) }
  ]);
}
function openPlatformBrowser(platform, name, url) {
  if (!platformUrlAllowed(platform, url))
    throw new Error('Adresse nicht erlaubt.');
  const existing = platformWindows.get(platform);
  if (existing && !existing.isDestroyed()) {
    existing.loadURL(url);
    existing.focus();
    return true;
  }
  const ses = platformSession(platform);
  const win = new BrowserWindow({
    width: 1180, height: 860, minWidth: 760, minHeight: 560,
    title: String(name || platform) +
      ' · Anmeldung bleibt in DruckWerk gespeichert',
    autoHideMenuBar: false,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      partition: platformPartition(platform),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  platformWindows.set(platform, win);
  win.on('closed', () => platformWindows.delete(platform));
  win.setMenu(platformMenu(platform, name, url, win));
  /* Login-Popups als echtes Popup in derselben Sitzung erlauben,
     damit Anmeldung über Google/Apple & Co. durchläuft. Andere
     https-Ziele im selben Fenster, Nicht-https ablehnen. */
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (platformPopupAllowed(platform, target)) {
      return { action: 'allow',
        overrideBrowserWindowOptions: {
          width: 560, height: 720, autoHideMenuBar: true,
          title: String(name || platform) + ' · Anmeldung',
          webPreferences: {
            partition: platformPartition(platform),
            contextIsolation: true, nodeIntegration: false,
            sandbox: true
          }
        } };
    }
    if (platformNavigationAllowed(target)) win.loadURL(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, target) => {
    if (!platformNavigationAllowed(target)) event.preventDefault();
  });
  win.webContents.on('did-create-window', child => {
    child.webContents.setWindowOpenHandler(({ url: target }) => {
      if (platformPopupAllowed(platform, target))
        return { action: 'allow',
          overrideBrowserWindowOptions: {
            webPreferences: {
              partition: platformPartition(platform),
              contextIsolation: true, nodeIntegration: false,
              sandbox: true } } };
      return { action: 'deny' };
    });
    child.webContents.on('will-navigate', (event, target) => {
      if (!platformNavigationAllowed(target)) event.preventDefault();
    });
  });
  win.loadURL(url);
  return true;
}
async function clearPlatformSession(platform) {
  const ses = platformSession(platform);
  await ses.clearStorageData({
    storages: ['cookies', 'localstorage', 'indexdb', 'websql',
      'serviceworkers', 'cachestorage', 'shadercache']
  });
  await ses.clearCache();
  await ses.clearAuthCache();
  return true;
}
H('platform:open', (platform, name, url) =>
  openPlatformBrowser(platform, name, url));
H('platform:openExternal', (platform, url) => {
  if (!platformUrlAllowed(platform, url))
    throw new Error('Adresse nicht erlaubt.');
  return shell.openExternal(url);
});
H('platform:sessionInfo', async platform => {
  const ses = platformSession(platform);
  const cookies = await ses.cookies.get({}).catch(() => []);
  const domains = PLATFORM_DOMAINS[platform] || [];
  const own = cookies.filter(c => {
    const host = String(c.domain || '').replace(/^\./, '');
    return domains.some(d => host === d || host.endsWith('.' + d));
  });
  return { platform, cookies: own.length,
    hasSession: own.length > 0,
    open: !!(platformWindows.get(platform) &&
      !platformWindows.get(platform).isDestroyed()) };
});
H('platform:clearSession', async platform => {
  await clearPlatformSession(platform);
  const win = platformWindows.get(platform);
  if (win && !win.isDestroyed()) win.webContents.reload();
  return true;
});

H('models:sources', () => SOURCES);
H('models:search', q => printablesSearch(q));
H('file:readText', full => {
  const fd = fs.openSync(full, 'r');
  const buf = Buffer.alloc(32 * 1024 * 1024);
  const n = fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);
  return buf.toString('utf8', 0, n);
});

// Original-Slicer (Hersteller-Slicer finden, öffnen, offiziell laden)
async function originalList() {
  const registryEntries = await fetchRegistryEntries().catch(() => []);
  return detectSlicers({ customPaths: store.settings.originalSlicerPaths || {},
    registryEntries });
}
async function originalResolve(id) {
  const list = await originalList();
  const found = list.find(x => x.id === id);
  if (!found) throw new Error('Unbekannter Slicer.');
  return found;
}
H('original:list', () => originalList());
H('original:pickPath', async id => {
  const entry = ORIGINAL_CATALOG.find(x => x.id === id);
  if (!entry) throw new Error('Unbekannter Slicer.');
  const r = await dialog.showOpenDialog({ properties: ['openFile'],
    title: entry.name + ' – Programmdatei (.exe) wählen',
    filters: [{ name: 'Programm', extensions: ['exe'] }] });
  if (r.canceled) return null;
  store.settings.originalSlicerPaths = { ...(store.settings.originalSlicerPaths || {}),
    [id]: r.filePaths[0] };
  saveStore();
  return originalList();
});
H('original:clearPath', async id => {
  const paths = { ...(store.settings.originalSlicerPaths || {}) };
  delete paths[id];
  store.settings.originalSlicerPaths = paths; saveStore();
  return originalList();
});
H('original:open', async (id, file) => {
  const found = await originalResolve(id);
  if (!found.installed) throw new Error(found.name + ' wurde nicht gefunden. ' +
    'Bitte installieren oder Pfad manuell wählen.');
  if (file && !fs.existsSync(file)) throw new Error('Datei nicht gefunden: ' + file);
  return openSlicer(found.path, file || null);
});
H('original:downloadPage', async id => {
  const entry = ORIGINAL_CATALOG.find(x => x.id === id);
  if (!entry || !isOfficialUrl(entry.downloadPage))
    throw new Error('Keine offizielle Download-Seite hinterlegt.');
  await shell.openExternal(entry.downloadPage);
  return entry.downloadPage;
});
H('original:downloadInstaller', async id => {
  const dir = path.join(app.getPath('downloads'), 'DruckWerk-Original-Slicer');
  const r = await downloadInstaller(id, dir);
  if (r.kind === 'page') await shell.openExternal(r.url);
  return r; // gestartet wird nichts – Nutzer startet den Installer selbst
});
H('original:openInstaller', async full => {
  const dir = path.join(app.getPath('downloads'), 'DruckWerk-Original-Slicer');
  const resolved = path.resolve(full);
  if (!resolved.startsWith(path.resolve(dir) + path.sep) || !/\.(exe|msi)$/i.test(resolved))
    throw new Error('Nur heruntergeladene Installationsdateien aus dem DruckWerk-Ordner öffnen.');
  const err = await shell.openPath(resolved);
  if (err) throw new Error(err);
  return resolved;
});
H('original:revealInstaller', full => shell.showItemInFolder(full));
H('original:setDefault', (printerKey, slicerId) => {
  if (!['s1', 'k3v2', 'i3'].includes(printerKey) ||
      !ORIGINAL_CATALOG.some(x => x.id === slicerId))
    throw new Error('Standard nur für deine Anycubic-Drucker mit Anycubic Slicer Next oder OrcaSlicer.');
  store.settings.defaultSlicerByPrinter = {
    ...(store.settings.defaultSlicerByPrinter || {}), [printerKey]: slicerId };
  saveStore();
  return store.settings.defaultSlicerByPrinter;
});

/* ---- Lokaler Sync PC <-> Handy/Tablet (keine fremde Cloud) ---- */
let syncPreviewCache = null; /* {at, local, remote, diff} */
let syncJob = null; /* {running, cancelled, done, total, log[], error, result} */
async function localManifest(onProgress, isCancelled) {
  return syncLib.buildManifest(store, { appVersion: app.getVersion(),
    deviceId: store.deviceId,
    deviceName: os.hostname() || 'DruckWerk Desktop',
    onProgress, isCancelled });
}
H('sync:preview', async () => {
  const local = await localManifest();
  const remoteRaw = await phone.syncManifest();
  const remote = syncLib.validateManifest(remoteRaw);
  if (remoteRaw.fallback) remote.fallback = true;
  /* src aus Fallback-Manifest für Download erhalten */
  if (remoteRaw.entries) {
    const srcById = new Map(remoteRaw.entries.map(e => [e.id, e.src]));
    remote.entries.forEach(e => { if (srcById.get(e.id)) e.src = srcById.get(e.id); });
  }
  const diff = syncLib.diffManifests(local, remote);
  syncPreviewCache = { at: Date.now(), local, remote, diff };
  const slim = e => !e ? null : ({ id: e.id, kind: e.kind, name: e.name,
    rel: e.rel || e.name, size: e.size, updatedAt: e.updatedAt,
    hashKnown: e.hashKnown !== false,
    favorite: !!e.favorite, folder: e.folder || '' });
  return { remoteName: remote.deviceName, remoteId: remote.deviceId,
    remoteAppVersion: remote.appVersion || '',
    remoteProtocol: remote.version || 1,
    remoteUpdatedAt: remote.updatedAt || '',
    localAppVersion: app.getVersion(),
    fallback: !!remote.fallback, summary: diff.summary,
    onlyRemote: diff.onlyRemote.map(slim),
    onlyLocal: diff.onlyLocal.map(slim),
    conflicts: diff.conflicts.map(c => ({ id: c.id, kind: c.kind,
      name: c.name, newer: c.newer,
      local: slim(c.local), remote: slim(c.remote) })),
    localCount: local.entries.length, remoteCount: remote.entries.length };
});
H('sync:status', () => syncJob
  ? { running: syncJob.running, cancelled: syncJob.cancelled,
      done: syncJob.done, total: syncJob.total,
      current: syncJob.current || '', log: syncJob.log.slice(-30),
      error: syncJob.error || null, result: syncJob.result || null }
  : { running: false, done: 0, total: 0, log: [] });
H('sync:cancel', () => {
  if (syncJob && syncJob.running) syncJob.cancelled = true;
  return { ok: true };
});
H('sync:apply', async (choices = {}, direction = 'beide') => {
  if (syncJob && syncJob.running)
    throw new Error('Sync läuft schon. Bitte warten oder abbrechen.');
  if (!syncPreviewCache || Date.now() - syncPreviewCache.at > 15 * 60 * 1000)
    throw new Error('Sync-Vorschau ist alt oder fehlt. Bitte zuerst „Unterschiede prüfen“ drücken, damit nichts Falsches überschrieben wird.');
  const { diff, remote } = syncPreviewCache;
  const actions = syncLib.planSync(diff, choices, { direction,
    conflictDirection: direction === 'senden' ? 'senden' : 'holen',
    remoteName: remote.deviceName, localName: os.hostname() || 'PC' });
  syncJob = { running: true, cancelled: false, done: 0,
    total: actions.length, current: '', log: [], error: null, result: null };
  const job = syncJob;
  const report = { geholt: 0, gesendet: 0, beideBehalten: 0,
    ueberschrieben: 0, uebersprungen: 0, fehler: [] };
  (async () => {
    try {
      for (const action of actions) {
        if (job.cancelled) {
          job.log.push('Sync abgebrochen. Bereits übertragene Dateien bleiben, nichts wurde gelöscht.');
          break;
        }
        const entry = action.entry;
        job.current = entry.name;
        try {
          if (action.type === 'ueberspringen') {
            report.uebersprungen++;
            job.log.push('Übersprungen: ' + entry.name);
          } else if (action.type === 'holen' ||
              action.type === 'ueberschreiben' ||
              action.type === 'beide-behalten') {
            await syncFetchEntry(action, report);
            job.log.push((action.type === 'holen' ? 'Geholt: '
              : action.type === 'beide-behalten' ? 'Beide behalten, Kopie: '
              : 'Überschrieben (Sicherung bleibt): ') + entry.name);
          } else if (action.type === 'senden' ||
              action.type === 'senden-ueberschreiben' ||
              action.type === 'senden-beide') {
            await syncSendEntry(action, report);
            job.log.push('Gesendet: ' + entry.name);
          }
        } catch (e) {
          report.fehler.push(entry.name + ': ' + e.message);
          job.log.push('Fehler bei ' + entry.name + ': ' + e.message);
        }
        job.done++;
      }
      job.result = report;
      if (store.libraryRoot) { /* Bibliothek danach neu einlesen lassen */ }
    } catch (e) {
      job.error = e.message;
    } finally {
      job.running = false; job.current = '';
      syncPreviewCache = null; /* Vorschau verbraucht, neu prüfen */
    }
  })();
  return { ok: true, total: actions.length };
});
async function syncFetchEntry(action, report) {
  const entry = action.entry;
  if (entry.kind === 'folder') {
    const dir = syncLib.safeJoinSync(store.libraryRoot, entry.name);
    if (!dir) throw new Error('Ordnerpfad nicht erlaubt.');
    fs.mkdirSync(dir, { recursive: true });
    report.geholt++; return;
  }
  if (!syncLib.FILE_KINDS.includes(entry.kind)) {
    const patch = syncLib.applyDataEntry(store, entry,
      { action: action.type === 'beide-behalten' ? 'keepBoth'
        : action.type === 'ueberschreiben' ? 'overwrite' : 'add' });
    const folders = patch.syncFolders || [];
    delete patch.syncFolders;
    store = { ...store, ...patch }; saveStore();
    if (store.libraryRoot) for (const f of folders) {
      const dir = syncLib.safeJoinSync(store.libraryRoot, f);
      if (dir) fs.mkdirSync(dir, { recursive: true });
    }
    if (action.type === 'ueberschreiben') report.ueberschrieben++;
    else if (action.type === 'beide-behalten') report.beideBehalten++;
    else report.geholt++;
    return;
  }
  if (!store.libraryRoot)
    throw new Error('Kein Bibliotheks-Ordner am PC gewählt.');
  const buf = await phone.syncDownload(entry);
  if (entry.hashKnown !== false && syncLib.sha256(buf) !== entry.hash)
    throw new Error('Datei ist unterwegs verändert worden (Hash stimmt nicht). Nichts geschrieben, bitte Sync erneut prüfen.');
  const rel = action.type === 'beide-behalten' ? action.copyName
    : (entry.rel || entry.name);
  const full = syncLib.safeJoinSync(store.libraryRoot, rel);
  if (!full) throw new Error('Dateipfad nicht erlaubt.');
  fs.mkdirSync(path.dirname(full), { recursive: true });
  if (action.type === 'ueberschreiben' && fs.existsSync(full) &&
      action.backupName) {
    const backup = syncLib.safeJoinSync(store.libraryRoot, action.backupName);
    if (backup && !fs.existsSync(backup)) {
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.copyFileSync(full, backup);
    }
  }
  if (action.type === 'ueberschreiben' && fs.existsSync(full) &&
      action.conflict && action.conflict.local &&
      action.conflict.local.hash &&
      syncLib.sha256(fs.readFileSync(full)) !==
        action.conflict.local.hash)
    throw new Error('Die Datei hier hat sich seit der Vorschau verändert. ' +
      'Nichts überschrieben – bitte „Unterschiede prüfen“ erneut drücken.');
  const target = action.type === 'beide-behalten' ? uniquePath(full) : full;
  const tmp = target + '.druckwerk-sync-tmp';
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, target);
  /* Favorit/Tags/Notizen der Datei mit übernehmen */
  if (entry.favorite || (entry.tags && entry.tags.length) || entry.notes) {
    const patch = syncLib.applyDataEntry(store, { kind: 'favorite',
      name: rel, updatedAt: entry.updatedAt,
      data: { rel, favorite: !!entry.favorite,
        tags: entry.tags || [], notes: entry.notes || '' } });
    store = { ...store, ...patch }; saveStore();
  }
  if (action.type === 'beide-behalten') report.beideBehalten++;
  else if (action.type === 'ueberschreiben') report.ueberschrieben++;
  else report.geholt++;
}
async function syncSendEntry(action, report) {
  const entry = action.entry;
  if (entry.kind === 'folder') {
    await phone.syncSendEntry(entry); report.gesendet++; return;
  }
  if (!syncLib.FILE_KINDS.includes(entry.kind)) {
    await phone.syncSendEntry(entry,
      { action: action.type === 'senden-beide' ? 'keepBoth'
        : action.type === 'senden-ueberschreiben' ? 'overwrite'
        : 'add' });
    if (action.type === 'senden-ueberschreiben') report.ueberschrieben++;
    else report.gesendet++;
    return;
  }
  const full = syncLib.safeJoinSync(store.libraryRoot,
    entry.path || entry.rel || entry.name);
  if (!full || !fs.existsSync(full))
    throw new Error('Datei am PC nicht mehr gefunden. Vorschau neu laden.');
  const buf = fs.readFileSync(full);
  const rel = action.type === 'senden-beide' ? action.copyName
    : (entry.rel || entry.name);
  const r = await phone.syncUploadFile(rel, buf,
    { id: entry.id, kind: entry.kind, name: entry.name,
      folder: entry.folder || '', hash: entry.hash,
      action: action.type === 'senden-ueberschreiben' ? 'overwrite'
        : action.type === 'senden-beide' ? 'keepBoth' : 'add' });
  if (r && r.hinweis) report.fehler.push(entry.name + ': ' + r.hinweis);
  if (action.type === 'senden-beide') report.beideBehalten++;
  else if (action.type === 'senden-ueberschreiben') report.ueberschrieben++;
  else report.gesendet++;
}

H('app:info', () => ({ version: app.getVersion(), platform: process.platform,
  home: os.homedir(), documents: app.getPath('documents') }));
