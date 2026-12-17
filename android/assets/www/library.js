'use strict';
/* Etappe A (v2.0-Vorbereitung, Version bleibt 1.5.1):
   Eigene Dateien importieren (STL/3MF/G-Code), eigene Ordner,
   Tags/Notizen, Filament-Spulen, Druck-Verlauf, Sicherung.
   Alles nur lokal: Metadaten in localStorage (store aus app.js),
   importierte Dateien im App-internen Speicher (filesDir/imports,
   Zugriff nur über die Bridge). Keine neuen Berechtigungen.

   APIs für spätere Etappen:
   - window.DruckVerlauf.add({type, fileName, printer, material,
       estTimeSec, filamentG, result, source, note})
     type z. B. 'slice' | 'cloud' | 'lan-upload' | 'lan-start' |
       'lan-control' | 'ha-upload' | 'ha-start' (Etappe C)
     result: 'gesliced' | 'gesendet' | 'gestartet' | 'pausiert' |
       'fortgesetzt' | 'abgebrochen' | 'fertig' | 'fehler' |
       'unbekannt' (nur eintragen, was wirklich beobachtet wurde)
     Liefert den gespeicherten Eintrag inkl. id zurück.
     Außerdem: .list(), .remove(id), .clear(),
     .markFilamentDeducted(id, spoolId, grams).
   - window.EigeneDateien.list() / .get(id) / .open(id)
     open(id) -> {file, slicePath, readBase64(), readText(), share()}
     readText() liefert Kopf+Ende der Datei (für G-Code-Metadaten),
     slicePath geht an Android.sliceModel, readBase64 an den Parser.
     Etappe B: readChunk(offset, länge) -> Base64-Häppchen für die
     G-Code-Vorschau großer Dateien, size = Dateigröße in Bytes.
   Ordner löschen: Dateien darin fallen in „Importiert“ zurück,
   sie werden nicht mitgelöscht (Bestätigung sagt das ausdrücklich).
   Sicherung: nur Metadaten/Einstellungen, keine Modelldateien,
   keine Token-/Passwort-ähnlichen Felder (sanitizeSecrets). */

/* ---------- Reine Logik (Node-testbar) ---------- */

function detectFormat(name) {
  var n = String(name || '').toLowerCase();
  if (/\.stl$/.test(n)) return 'STL';
  if (/\.3mf$/.test(n)) return '3MF';
  if (/\.(gcode|gco)$/.test(n)) return 'GCODE';
  return null;
}

function parseTagsInput(text) {
  var out = [], seen = {};
  String(text || '').split(/[,;]/).forEach(function (raw) {
    var tag = raw.trim().replace(/\s+/g, ' ').slice(0, 30);
    var key = tag.toLowerCase();
    if (tag && !seen[key] && out.length < 12) { seen[key] = 1; out.push(tag); }
  });
  return out;
}

function folderNameOf(folders, folderId) {
  if (!folderId) return 'Importiert';
  var f = (folders || []).filter(function (x) { return x.id === folderId; })[0];
  return f ? f.name : 'Importiert';
}

function addFolderTo(folders, name, id, now) {
  name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!name) return { error: 'Bitte einen Ordnernamen eintragen.' };
  if (name.toLowerCase() === 'importiert') {
    return { error: '„Importiert“ gibt es schon als Sammelordner.' };
  }
  var dup = (folders || []).some(function (f) {
    return f.name.toLowerCase() === name.toLowerCase();
  });
  if (dup) return { error: 'Einen Ordner mit diesem Namen gibt es schon.' };
  var folder = { id: id, name: name, createdAt: now || Date.now() };
  return { folders: (folders || []).concat([folder]), folder: folder };
}

function renameFolderIn(folders, id, name) {
  name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!name) return { error: 'Bitte einen Ordnernamen eintragen.' };
  if (name.toLowerCase() === 'importiert') {
    return { error: '„Importiert“ gibt es schon als Sammelordner.' };
  }
  var dup = (folders || []).some(function (f) {
    return f.id !== id && f.name.toLowerCase() === name.toLowerCase();
  });
  if (dup) return { error: 'Einen Ordner mit diesem Namen gibt es schon.' };
  var found = false;
  var out = (folders || []).map(function (f) {
    if (f.id === id) { found = true; return Object.assign({}, f, { name: name }); }
    return f;
  });
  if (!found) return { error: 'Ordner nicht gefunden.' };
  return { folders: out };
}

/* Ordner löschen: Dateien fallen in „Importiert“ zurück (folderId null),
   nichts wird still mitgelöscht. */
function deleteFolderFrom(folders, files, id) {
  var moved = 0;
  var outFiles = (files || []).map(function (f) {
    if (f.folderId === id) { moved++; return Object.assign({}, f, { folderId: null }); }
    return f;
  });
  return {
    folders: (folders || []).filter(function (f) { return f.id !== id; }),
    files: outFiles, movedCount: moved
  };
}

function moveFileIn(files, id, folderId) {
  var found = false;
  var out = (files || []).map(function (f) {
    if (f.id === id) { found = true; return Object.assign({}, f, { folderId: folderId || null }); }
    return f;
  });
  return found ? { files: out } : { error: 'Datei nicht gefunden.' };
}

function searchTextOf(parts) {
  return (parts || []).filter(Boolean).join(' ').toLowerCase();
}
function matchesSearch(text, query) {
  var q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  var hay = String(text || '').toLowerCase();
  return q.split(/\s+/).every(function (word) { return hay.indexOf(word) >= 0; });
}

function myFileSearchText(file, folders, metaMap) {
  var meta = (metaMap || {})['my:' + file.id] || {};
  return searchTextOf([file.name, file.format, folderNameOf(folders, file.folderId),
    (meta.tags || []).join(' '), meta.note || '']);
}
function filterMyFiles(files, folders, metaMap, query, format) {
  return (files || []).filter(function (f) {
    if (format && format !== 'Alle' && f.format !== format) return false;
    return matchesSearch(myFileSearchText(f, folders, metaMap), query);
  });
}

/* ---------- Filament ---------- */
function validateSpool(input) {
  var material = String(input.material || '').trim().slice(0, 30);
  if (!material) return { error: 'Bitte ein Material auswählen.' };
  var total = parseFloat(String(input.totalG).replace(',', '.'));
  var remaining = parseFloat(String(input.remainingG).replace(',', '.'));
  if (!isFinite(total) || total <= 0 || total > 10000) {
    return { error: 'Gesamtgewicht bitte als Zahl über 0 eintragen (Gramm).' };
  }
  if (!isFinite(remaining) || remaining < 0 || remaining > 10000) {
    return { error: 'Restgewicht bitte als Zahl ab 0 eintragen (Gramm).' };
  }
  if (remaining > total) {
    return { error: 'Restgewicht kann nicht größer sein als das Gesamtgewicht.' };
  }
  var ace = String(input.aceSlot || '');
  if (['', '1', '2', '3', '4', 'extern'].indexOf(ace) < 0) ace = '';
  var hex = String(input.colorHex || '');
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) hex = '#888888';
  return { spool: {
    material: material,
    colorName: String(input.colorName || '').trim().slice(0, 40),
    colorHex: hex,
    manufacturer: String(input.manufacturer || '').trim().slice(0, 40),
    totalG: Math.round(total * 10) / 10,
    remainingG: Math.round(remaining * 10) / 10,
    aceSlot: ace
  } };
}
function deductFromSpools(spools, id, grams) {
  var g = parseFloat(String(grams).replace(',', '.'));
  if (!isFinite(g) || g <= 0) return { error: 'Bitte eine Grammzahl über 0 eintragen.' };
  var found = null;
  var out = (spools || []).map(function (s) {
    if (s.id !== id) return s;
    var deducted = Math.min(g, s.remainingG);
    found = { spool: s, deducted: Math.round(deducted * 10) / 10,
      remainingG: Math.round((s.remainingG - deducted) * 10) / 10 };
    return Object.assign({}, s, { remainingG: found.remainingG });
  });
  if (!found) return { error: 'Spule nicht gefunden.' };
  return { spools: out, deducted: found.deducted, remainingG: found.remainingG,
    spool: found.spool };
}
function searchSpools(spools, query) {
  return (spools || []).filter(function (s) {
    return matchesSearch(searchTextOf([s.material, s.colorName, s.manufacturer,
      s.aceSlot ? 'ace slot ' + s.aceSlot : '']), query);
  });
}

/* ---------- Druck-Verlauf ---------- */
var HISTORY_RESULTS = ['gesliced', 'gesendet', 'gestartet', 'pausiert',
  'fortgesetzt', 'abgebrochen', 'fertig', 'fehler', 'unbekannt'];
var HISTORY_TYPE_LABELS = {
  'slice': 'Gesliced', 'cloud': 'Cloud-Anleitung',
  'lan-upload': 'Per LAN gesendet', 'lan-start': 'Per LAN gestartet',
  'lan-control': 'Drucker-Steuerung', 'gcode-vorschau': 'G-Code-Vorschau', 'ha-upload': 'Über Home Assistant gesendet',
  'ha-start': 'Über Home Assistant gestartet', 'ha-control': 'Home-Assistant-Steuerung',
  'ha-pause': 'Über Home Assistant pausiert',
  'ha-resume': 'Über Home Assistant fortgesetzt',
  'ha-cancel': 'Über Home Assistant abgebrochen'
};
var HISTORY_RESULT_LABELS = {
  'gesliced': 'gesliced', 'gesendet': 'gesendet', 'gestartet': 'gestartet',
  'pausiert': 'pausiert', 'fortgesetzt': 'fortgesetzt',
  'abgebrochen': 'abgebrochen', 'fertig': 'fertig', 'fehler': 'Fehler',
  'unbekannt': 'Ergebnis unbekannt'
};
function normalizeHistoryEntry(entry, now, id) {
  entry = entry || {};
  var result = HISTORY_RESULTS.indexOf(entry.result) >= 0 ? entry.result : 'unbekannt';
  var num = function (v) {
    var n = parseFloat(v);
    return isFinite(n) && n > 0 ? n : null;
  };
  return {
    id: id,
    ts: entry.ts || now || Date.now(),
    type: String(entry.type || 'unbekannt').slice(0, 40),
    fileName: String(entry.fileName || '').slice(0, 200),
    printer: String(entry.printer || '').slice(0, 60),
    material: String(entry.material || '').slice(0, 30),
    estTimeSec: num(entry.estTimeSec),
    filamentG: num(entry.filamentG),
    result: result,
    source: String(entry.source || '').slice(0, 40),
    note: String(entry.note || '').slice(0, 300),
    filamentDeducted: !!entry.filamentDeducted,
    /* Schnellstart-Felder (keine Geheimnisse) */
    printerKey: ['s1', 'k3v2'].indexOf(entry.printerKey) >= 0
      ? entry.printerKey : '',
    aceSlot: String(entry.aceSlot || '').slice(0, 20),
    modelName: String(entry.modelName || '').slice(0, 200),
    gcodePath: String(entry.gcodePath || '').slice(0, 300),
    gcodeSize: num(entry.gcodeSize)
  };
}
function addHistoryEntryTo(list, entry, cap) {
  var out = [entry].concat(list || []);
  return out.slice(0, cap || 500);
}

/* ---------- G-Code-Metadaten (Kopf/Ende reicht) ---------- */
function parseGcodeMeta(text) {
  var t = String(text || '');
  var meta = { filamentG: null, filamentMm: null, estTimeSec: null,
    layers: null, nozzleTemp: null, bedTemp: null, material: '', printerModel: '' };
  var m;
  if ((m = /;\s*filament used \[g\]\s*=\s*\[?([\d.]+)/i.exec(t))) meta.filamentG = parseFloat(m[1]);
  if ((m = /;\s*filament used \[mm\]\s*=\s*\[?([\d.]+)/i.exec(t))) meta.filamentMm = parseFloat(m[1]);
  if (meta.filamentMm === null &&
      (m = /;\s*Filament used:\s*([\d.]+)\s*m\b/i.exec(t))) {
    meta.filamentMm = parseFloat(m[1]) * 1000;
  }
  if ((m = /estimated printing time[^=]*=\s*(?:(\d+)\s*d\s*)?(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s)?/i.exec(t))) {
    meta.estTimeSec = (parseInt(m[1] || 0, 10) * 86400) +
      (parseInt(m[2] || 0, 10) * 3600) + (parseInt(m[3] || 0, 10) * 60) +
      parseInt(m[4] || 0, 10);
    if (!meta.estTimeSec) meta.estTimeSec = null;
  }
  if (meta.estTimeSec === null && (m = /;\s*TIME:\s*(\d+)/i.exec(t))) {
    meta.estTimeSec = parseInt(m[1], 10);
  }
  if ((m = /;\s*total layer number:\s*(\d+)/i.exec(t))) meta.layers = parseInt(m[1], 10);
  if (meta.layers === null) {
    var count = (t.match(/LAYER_CHANGE/g) || []).length;
    if (count > 0) meta.layers = count;
  }
  if ((m = /;\s*nozzle_temperature\s*=\s*(\d+)/i.exec(t))) meta.nozzleTemp = parseInt(m[1], 10);
  if ((m = /;\s*(?:hot_plate_temp|bed_temperature)\s*=\s*(\d+)/i.exec(t))) meta.bedTemp = parseInt(m[1], 10);
  if ((m = /;\s*filament_type\s*=\s*([^\n;]+)/i.exec(t))) meta.material = m[1].trim().slice(0, 30);
  if ((m = /;\s*printer_model\s*=\s*([^\n;]+)/i.exec(t))) meta.printerModel = m[1].trim().slice(0, 60);
  return meta;
}

/* Speicher-Schätzung ohne Berechtigung: localStorage-Einträge
   (Zeichen × 2 Byte, UTF-16-Näherung) + Größen importierter
   Dateien. Ehrlich nur eine Schätzung, kein Bridge-Wert. */
function storageEstimate(localEntries, files) {
  var settingsBytes = 0;
  (localEntries || []).forEach(function (entry) {
    settingsBytes += (String(entry.key || '').length +
      String(entry.value || '').length) * 2;
  });
  var importBytes = (files || []).reduce(function (sum, f) {
    return sum + (f && !f.missing ? Number(f.size) || 0 : 0);
  }, 0);
  return { settingsBytes: settingsBytes, importBytes: importBytes,
    totalBytes: settingsBytes + importBytes };
}

/* ---------- Sicherung: Geheimnisse nie exportieren ---------- */
var BACKUP_SECRET_KEY_RE = /token|passw|secret|api[_-]?key|authorization|bearer|cookie|credential|private[_-]?key|session|(^|_)pin($|_)|pincode|kiSettings|kiHistory/i;
/* camelCase-PIN (serverPin) case-sensitiv, sonst wuerde /i auch
   harmlose Keys wie wiping-/stamping-Keys loeschen. */
var BACKUP_CAMEL_PIN_RE = /[a-z]Pin($|[A-Z_])/;
function sanitizeSecrets(value) {
  if (typeof value === 'string') {
    /* Gespeicherte Links duerfen keine Zugangsdaten mit exportieren. */
    return value
      .replace(/Bearer\s+[^\s"']+/gi, '[entfernt]')
      .replace(/([?&])(?:token|access_token|refresh_token|api_key|password|pin)=[^&\s"']+&?/gi, '$1')
      .replace(/(https?:\/\/)[^/@\s"']+@/gi, '$1');
  }
  if (Array.isArray(value)) return value.map(sanitizeSecrets);
  if (value && typeof value === 'object') {
    var out = {};
    Object.keys(value).forEach(function (key) {
      if (BACKUP_SECRET_KEY_RE.test(key) ||
          BACKUP_CAMEL_PIN_RE.test(key)) return;
      out[key] = sanitizeSecrets(value[key]);
    });
    return out;
  }
  return value;
}
var BACKUP_DATA_KEYS = ['favFolders', 'favFiles', 'myFolders', 'myFiles',
  'fileMeta', 'filamentSpools', 'printHistory', 'sliceProfilesV15',
  'theme', 'sort', 'view', 'appSettings', 'uiMode',
  'customFilaments', 'favoriteFilaments', 'findLinks'];
function buildBackup(data, exportedAt) {
  var clean = {};
  BACKUP_DATA_KEYS.forEach(function (key) {
    if (data && data[key] !== undefined) clean[key] = data[key];
  });
  /* Importierte Modelldateien selbst kommen NICHT in die Sicherung
     (zu groß), nur ihre Metadaten. */
  if (Array.isArray(clean.myFiles)) {
    clean.myFiles = clean.myFiles.map(function (f) {
      return { id: f.id, name: f.name, format: f.format, size: f.size,
        folderId: f.folderId || null, internalName: f.internalName,
        importedAt: f.importedAt };
    });
  }
  return sanitizeSecrets({
    app: 'druckarchiv', kind: 'sicherung', version: 1,
    exportedAt: exportedAt || new Date().toISOString(), data: clean
  });
}
/* IDs aus einer Sicherungsdatei sind Fremddaten: nur
   [A-Za-z0-9_-] (plus bekannte Praefixe my:/myfolder: bei
   Favoriten/fileMeta). Alles andere wird ersetzt bzw.
   verworfen, damit kein HTML/JS aus der Datei in die
   Oberflaeche gelangt (XSS-Fund Claude, 2.10.16). Zusaetzlich
   esc() an allen Render-Stellen (Defense in Depth). */
var BACKUP_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
function backupSafeId(value, fallback) {
  var v = String(value == null ? '' : value);
  return BACKUP_ID_RE.test(v) ? v : fallback;
}
function sanitizeBackupIds(data) {
  var cleanList = function (list, idFields) {
    if (!Array.isArray(list)) return list;
    return list.filter(function (item) {
      return item && typeof item === 'object';
    }).map(function (item, i) {
      var out = Object.assign({}, item);
      idFields.forEach(function (field) {
        if (out[field] === null || out[field] === undefined ||
            out[field] === '') return;
        out[field] = backupSafeId(out[field],
          'wiederhergestellt-' + i);
      });
      return out;
    });
  };
  data.myFolders = cleanList(data.myFolders, ['id']);
  data.myFiles = cleanList(data.myFiles, ['id', 'folderId']);
  data.filamentSpools = cleanList(data.filamentSpools, ['id']);
  data.printHistory = cleanList(data.printHistory, ['id']);
  data.customFilaments = cleanList(data.customFilaments, ['id']);
  var cleanKeys = function (list) {
    if (!Array.isArray(list)) return list;
    return list.map(function (k) { return String(k); })
      .filter(function (k) {
        return /^(my:|myfolder:)?[A-Za-z0-9_-]{1,80}$/.test(k) ||
          /^[A-Za-z0-9_\/-]{1,160}$/.test(k);
      });
  };
  data.favFolders = cleanKeys(data.favFolders);
  data.favFiles = cleanKeys(data.favFiles);
  data.favoriteFilaments = cleanKeys(data.favoriteFilaments);
  if (data.fileMeta && typeof data.fileMeta === 'object' &&
      !Array.isArray(data.fileMeta)) {
    var meta = {};
    Object.keys(data.fileMeta).forEach(function (k) {
      if (/^(my:|myfolder:)?[A-Za-z0-9_-]{1,80}$/.test(k) ||
          /^[A-Za-z0-9_\/-]{1,160}$/.test(k)) {
        meta[k] = data.fileMeta[k];
      }
    });
    data.fileMeta = meta;
  }
  return data;
}
function parseBackup(text) {
  var obj;
  try { obj = JSON.parse(String(text || '')); } catch (e) {
    return { error: 'Die Datei ist keine gültige Sicherungsdatei (kein JSON).' };
  }
  if (!obj || obj.app !== 'druckarchiv' || obj.kind !== 'sicherung' ||
      !obj.data || typeof obj.data !== 'object') {
    return { error: 'Die Datei ist keine Druckarchiv-Sicherung.' };
  }
  if (obj.version > 1) {
    return { error: 'Die Sicherung stammt aus einer neueren App-Version.' };
  }
  var data = {};
  BACKUP_DATA_KEYS.forEach(function (key) {
    if (obj.data[key] !== undefined) data[key] = obj.data[key];
  });
  return { backup: { version: obj.version, exportedAt: obj.exportedAt || '',
    data: sanitizeBackupIds(sanitizeSecrets(data)) } };
}
function backupSummary(data) {
  data = data || {};
  var len = function (v) { return Array.isArray(v) ? v.length : 0; };
  var slicer = data.sliceProfilesV15 || {};
  return {
    favFolders: len(data.favFolders), favFiles: len(data.favFiles),
    myFolders: len(data.myFolders), myFiles: len(data.myFiles),
    fileMeta: data.fileMeta ? Object.keys(data.fileMeta).length : 0,
    filamentSpools: len(data.filamentSpools),
    printHistory: len(data.printHistory),
    slicerCombos: slicer.combos ? Object.keys(slicer.combos).length : 0,
    slicerImports: slicer.imports ? Object.keys(slicer.imports).length : 0,
    theme: data.theme || ''
  };
}
function missingImportedFiles(data, existingInternalNames) {
  var existing = {};
  (existingInternalNames || []).forEach(function (n) { existing[n] = 1; });
  return ((data && data.myFiles) || []).filter(function (f) {
    return !existing[f.internalName];
  }).map(function (f) { return f.name; });
}

/* ---------- Vorschaubild: Dreiecke projizieren (2D, Maler-Algorithmus) ---------- */
function projectTriangles(geo, width, height, maxTris) {
  var pos = geo.positions, nrm = geo.normals;
  var total = geo.triangles;
  var step = Math.max(1, Math.ceil(total / (maxTris || 12000)));
  var yaw = -0.6, pitch = 0.55;
  var cy = Math.cos(yaw), sy = Math.sin(yaw);
  var cp = Math.cos(pitch), sp = Math.sin(pitch);
  function rot(x, y, z) {
    /* Z bleibt oben: erst um Z (yaw), dann um X (pitch) kippen */
    var x1 = x * cy - y * sy, y1 = x * sy + y * cy;
    return [x1, y1 * cp - z * sp, y1 * sp + z * cp];
  }
  var radius = Math.max(geo.size[0], geo.size[1], geo.size[2]) / 2 || 1;
  var scale = Math.min(width, height) * 0.42 / radius;
  var polys = [];
  for (var t = 0; t < total; t += step) {
    var pts = [], depth = 0;
    for (var k = 0; k < 3; k++) {
      var o = t * 9 + k * 3;
      var r = rot(pos[o] - geo.center[0], pos[o + 1] - geo.center[1],
        pos[o + 2] - geo.center[2]);
      pts.push([width / 2 + r[0] * scale, height / 2 - r[2] * scale]);
      depth += r[1];
    }
    var no = t * 9;
    var n = rot(nrm[no], nrm[no + 1], nrm[no + 2]);
    var light = Math.abs(n[0] * 0.4 - n[1] * 0.75 + n[2] * 0.55);
    polys.push({ pts: pts, depth: depth / 3,
      shade: Math.max(0.18, Math.min(1, 0.3 + light * 0.85)) });
  }
  polys.sort(function (a, b) { return b.depth - a.depth; });
  return polys;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    detectFormat: detectFormat, parseTagsInput: parseTagsInput,
    folderNameOf: folderNameOf, addFolderTo: addFolderTo,
    renameFolderIn: renameFolderIn, deleteFolderFrom: deleteFolderFrom,
    moveFileIn: moveFileIn, matchesSearch: matchesSearch,
    myFileSearchText: myFileSearchText, filterMyFiles: filterMyFiles,
    validateSpool: validateSpool, deductFromSpools: deductFromSpools,
    searchSpools: searchSpools, normalizeHistoryEntry: normalizeHistoryEntry,
    addHistoryEntryTo: addHistoryEntryTo, parseGcodeMeta: parseGcodeMeta,
    sanitizeSecrets: sanitizeSecrets, buildBackup: buildBackup,
    parseBackup: parseBackup, backupSummary: backupSummary,
    sanitizeBackupIds: sanitizeBackupIds,
    missingImportedFiles: missingImportedFiles,
    storageEstimate: storageEstimate,
    projectTriangles: projectTriangles,
    HISTORY_RESULTS: HISTORY_RESULTS
  };
}

/* ---------- Datenzugriff (localStorage über store aus app.js) ---------- */
function myFolders() { return store.get('myFolders', []); }
function saveMyFolders(v) { store.set('myFolders', v); }
function myFiles() { return store.get('myFiles', []); }
function saveMyFiles(v) { store.set('myFiles', v); }
function fileMetaMap() { return store.get('fileMeta', {}); }
function saveFileMetaMap(v) { store.set('fileMeta', v); }
function metaForKey(key) { return fileMetaMap()[key] || { tags: [], note: '' }; }
function filamentSpools() { return store.get('filamentSpools', []); }
function saveFilamentSpools(v) { store.set('filamentSpools', v); }
function printHistory() { return store.get('printHistory', []); }
function savePrintHistory(v) { store.set('printHistory', v); }
function newId(prefix) {
  return prefix + Date.now().toString(36) +
    Math.floor(Math.random() * 1679616).toString(36);
}
function myFileById(id) {
  return myFiles().filter(function (f) { return f.id === id; })[0] || null;
}
function fmtGrams(g) {
  if (g === null || g === undefined || isNaN(g)) return '–';
  return (Math.round(g * 10) / 10).toString().replace('.', ',') + ' g';
}
function fmtDateTime(ts) {
  try {
    return new Date(ts).toLocaleString('de-DE',
      { day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit' }) + ' Uhr';
  } catch (e) { return ''; }
}

/* ---------- API für Etappe B/C ---------- */
var DruckVerlauf = {
  add: function (entry) {
    var normalized = normalizeHistoryEntry(entry, Date.now(), newId('h'));
    savePrintHistory(addHistoryEntryTo(printHistory(), normalized, 500));
    return normalized;
  },
  list: function () { return printHistory(); },
  remove: function (id) {
    savePrintHistory(printHistory().filter(function (e) { return e.id !== id; }));
  },
  clear: function () { savePrintHistory([]); },
  /* Etappe C: Ergebnis nachtragen, wenn es wirklich beobachtet
     wurde (fertig/pausiert/fehler über HA oder LAN). */
  updateResult: function (id, result, note) {
    if (!id || HISTORY_RESULTS.indexOf(result) < 0) return;
    savePrintHistory(printHistory().map(function (e) {
      return e.id === id ? Object.assign({}, e, {
        result: result,
        note: note ? String(note).slice(0, 300) : e.note
      }) : e;
    }));
  },
  markFilamentDeducted: function (id, spoolId, grams) {
    savePrintHistory(printHistory().map(function (e) {
      return e.id === id ? Object.assign({}, e,
        { filamentDeducted: true, spoolId: spoolId, deductedG: grams }) : e;
    }));
  }
};
var EigeneDateien = {
  list: function () { return myFiles(); },
  get: function (id) { return myFileById(id); },
  open: function (id) {
    var file = myFileById(id);
    if (!file) return null;
    return {
      file: file,
      slicePath: 'imports/' + file.internalName,
      readBase64: function () {
        return (window.Android && Android.readImportedFile)
          ? Android.readImportedFile(file.internalName) : '';
      },
      readText: function () {
        return (window.Android && Android.readImportedText)
          ? Android.readImportedText(file.internalName) : '';
      },
      size: file.size || 0,
      readChunk: function (offset, length) {
        return (window.Android && Android.readImportedChunk)
          ? Android.readImportedChunk(file.internalName, offset, length)
          : '';
      },
      share: function () {
        if (window.Android && Android.shareModel) {
          Android.shareModel('imports/' + file.internalName, file.name);
        }
      }
    };
  }
};
if (typeof window !== 'undefined') {
  window.DruckVerlauf = DruckVerlauf;
  window.EigeneDateien = EigeneDateien;
}

/* ---------- Import ---------- */
var pendingImportFolderId = null;
var showFolderForm = false;
var libraryNotice = '';

function startImport(folderId) {
  pendingImportFolderId = folderId || null;
  if (window.Android && Android.pickImportFile) {
    Android.pickImportFile();
  } else {
    showInfo('Import', '<p>Dateiauswahl ist in dieser Umgebung ' +
      'nicht verfügbar.</p>');
  }
}

if (typeof window !== 'undefined') {
  window.__fileImported = function (json) {
    var data;
    try { data = JSON.parse(json); } catch (e) { data = { error: 'Unlesbare Antwort.' }; }
    if (data.error) {
      showInfo('Import hat nicht geklappt', '<p>' + esc(data.error) + '</p>');
      return;
    }
    var file = {
      id: data.id, name: data.name, format: data.format, size: data.size,
      folderId: pendingImportFolderId, internalName: data.internalName,
      importedAt: Date.now()
    };
    pendingImportFolderId = null;
    saveMyFiles(myFiles().concat([file]));
    libraryNotice = 'Importiert: ' + file.name + ' (Ordner: ' +
      folderNameOf(myFolders(), file.folderId) + ')';
    if (file.format === 'STL' || file.format === '3MF') {
      generateThumb(file);
    }
    route(true);
  };
}

/* Vorschaubild aus der Geometrie erzeugen und lokal ablegen
   (filesDir/imports/<id>.thumb.jpg über die Bridge). */
async function generateThumb(file) {
  try {
    if (!window.Android || !Android.readImportedFile ||
        !Android.saveImportedThumb) return;
    var buffer = base64ToBuffer(Android.readImportedFile(file.internalName));
    if (!buffer.byteLength) return;
    var geo = await parseModel(buffer, file.name);
    var canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 240;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1b2b31';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    projectTriangles(geo, canvas.width, canvas.height, 12000)
      .forEach(function (poly) {
        var s = poly.shade;
        ctx.fillStyle = 'rgb(' + Math.round(28 + 70 * s) + ',' +
          Math.round(105 + 95 * s) + ',' + Math.round(115 + 90 * s) + ')';
        ctx.beginPath();
        ctx.moveTo(poly.pts[0][0], poly.pts[0][1]);
        ctx.lineTo(poly.pts[1][0], poly.pts[1][1]);
        ctx.lineTo(poly.pts[2][0], poly.pts[2][1]);
        ctx.closePath();
        ctx.fill();
      });
    var dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    Android.saveImportedThumb(file.id, dataUrl.split(',')[1] || '');
    route(true);
  } catch (e) { /* ohne Vorschaubild geht es auch */ }
}

function myThumbHtml(file) {
  var badge = file.format === 'GCODE' ? 'G-Code' : file.format;
  if (typeof appSettings === 'function' && !appSettings().thumbs) {
    return '<span class="thumb thumb-compact">' +
      '<span class="fmt-badge">' + badge + '</span></span>';
  }
  var src = '';
  if (file.format !== 'GCODE' && typeof window !== 'undefined' &&
      window.Android && Android.readImportedThumb) {
    src = Android.readImportedThumb(file.id) || '';
  }
  if (src) {
    return '<span class="thumb"><span class="fmt-badge">' + badge +
      '</span><img src="' + src + '" alt="Vorschau: ' + esc(file.name) +
      '" loading="lazy" decoding="async"></span>';
  }
  return '<span class="thumb thumb-placeholder"><span class="fmt-badge">' +
    badge + '</span><span class="thumb-icon">' +
    (file.format === 'GCODE' ? '≣' : '◆') + '</span></span>';
}

function tagsChipsHtml(key) {
  var meta = metaForKey(key);
  if (!meta.tags || !meta.tags.length) return '';
  return meta.tags.map(function (t) {
    return '<span class="chip tag-chip">#' + esc(t) + '</span>';
  }).join('');
}

function myFileCard(file, showFolder) {
  var meta = metaForKey('my:' + file.id);
  var routeHash = file.format === 'GCODE'
    ? '#/g/my/' + file.id : '#/v/my/' + file.id;
  return '<article class="card file-card" data-open-my="' + esc(routeHash) +
    '" tabindex="0">' + myThumbHtml(file) +
    '<span class="body"><span class="title-row"><span class="title">' +
    esc(prettyName(file.name)) + '</span>' +
    starButton('file', 'my:' + file.id, favFiles.has('my:' + file.id)) +
    '</span><span class="meta">' + esc(file.name) + ' · ' +
    fmtSize(file.size) +
    (file.missing ? '<br><span class="missing-note">Datei fehlt auf ' +
      'diesem Gerät (nur Metadaten aus der Sicherung)</span>' : '') +
    (showFolder ? '<br>' + esc(folderNameOf(myFolders(), file.folderId)) : '') +
    (meta.note ? '<br>' + esc(meta.note.slice(0, 80)) : '') + '</span>' +
    '<span class="badges"><span class="chip">' +
    (file.format === 'GCODE' ? 'G-Code' : file.format) + '</span>' +
    tagsChipsHtml('my:' + file.id) + '</span></span></article>';
}

function ownFolderCard(folder, count, size) {
  var isImportiert = !folder;
  var id = isImportiert ? 'importiert' : folder.id;
  var name = isImportiert ? 'Importiert' : folder.name;
  var files = myFiles().filter(function (f) {
    return isImportiert ? !f.folderId : f.folderId === folder.id;
  });
  var firstModel = files.filter(function (f) { return f.format !== 'GCODE'; })[0];
  var thumb = firstModel ? myThumbHtml(firstModel)
    : '<span class="thumb thumb-placeholder"><span class="fmt-badge">STL</span>' +
      '<span class="thumb-icon">▦</span></span>';
  return '<article class="card" data-myfolder="' + esc(id) + '" tabindex="0">' +
    thumb +
    '<span class="body"><span class="title-row"><span class="title">' +
    esc(name) + '</span>' +
    (isImportiert ? '' : starButton('folder', 'myfolder:' + folder.id,
      favFolders.has('myfolder:' + folder.id))) +
    '</span><span class="meta">' + count +
    (count === 1 ? ' Datei' : ' Dateien') + ' · ' + fmtSize(size) +
    '</span><span class="badges"><span class="badge-folder">MEIN ORDNER</span>' +
    '</span></span></article>';
}

/* Eigene Ordner + Importiert für die Ordnerübersicht (Suche/Filter
   gelten auch hier: Ordnername, Dateinamen, Tags, Notizen). */
function ownFolderCardsHtml() {
  var files = myFiles();
  if (!files.length && !myFolders().length) return '';
  var cards = [];
  var visible = function (folder) {
    var inFolder = files.filter(function (f) {
      return folder ? f.folderId === folder.id : !f.folderId;
    });
    if (state.format !== 'Alle' &&
        !inFolder.some(function (f) { return f.format === state.format; })) {
      return null;
    }
    var name = folder ? folder.name : 'Importiert';
    var searchHit = !state.query || matchesSearch(name, state.query) ||
      filterMyFiles(inFolder, myFolders(), fileMetaMap(), state.query, 'Alle').length > 0;
    if (!searchHit) return null;
    return ownFolderCard(folder, inFolder.length,
      inFolder.reduce(function (a, f) { return a + (f.size || 0); }, 0));
  };
  myFolders().forEach(function (folder) {
    var card = visible(folder);
    if (card) cards.push(card);
  });
  var imported = visible(null);
  var importedCount = files.filter(function (f) { return !f.folderId; }).length;
  if (imported && importedCount > 0) cards.push(imported);
  return cards.join('');
}

function importedFileCardsHtml() {
  var files = filterMyFiles(myFiles(), myFolders(), fileMetaMap(),
    state.query, state.format);
  var byName = function (a, b) {
    return a.name.localeCompare(b.name, 'de', { numeric: true });
  };
  if (state.sort === 'size-desc') files.sort(function (a, b) { return b.size - a.size || byName(a, b); });
  else if (state.sort === 'size-asc') files.sort(function (a, b) { return a.size - b.size || byName(a, b); });
  else files.sort(byName);
  return files.slice(0, 80).map(function (f) { return myFileCard(f, true); }).join('') +
    (files.length > 80 ? '<p class="guide-note">' + files.length + ' eigene Dateien – erste 80 gezeigt. Suche eingrenzen.</p>' : '');
}

function importActionsHtml(folderId) {
  var html = '<div class="actions import-actions">' +
    '<button class="btn primary" id="import-file">⬆ Datei importieren</button>' +
    (folderId === undefined
      ? '<button class="btn" id="new-folder">＋ Ordner</button>' : '') +
    '</div>' +
    '<p class="form-note">STL, 3MF oder G-Code vom Handy auswählen. ' +
    'Die Datei wird nur in den App-Speicher kopiert, keine ' +
    'Speicher-Berechtigung nötig.</p>';
  if (libraryNotice) {
    html += '<div class="info notice-info"><div class="row">' +
      '<span class="k">✓</span><span class="v">' + esc(libraryNotice) +
      '</span></div></div>';
  }
  if (showFolderForm && folderId === undefined) {
    html += '<section class="slice-form folder-form">' +
      '<div class="field"><label for="folder-name">Name für den neuen Ordner</label>' +
      '<input type="text" id="folder-name" maxlength="60" ' +
      'placeholder="z. B. Ersatzteile" autocomplete="off"></div>' +
      '<div id="folder-error"></div>' +
      '<div class="actions" style="margin-top:0">' +
      '<button class="btn primary" id="folder-create">Ordner anlegen</button>' +
      '<button class="btn" id="folder-cancel">Abbrechen</button></div></section>';
  }
  return html;
}

function bindImportActions(folderId) {
  var importBtn = document.getElementById('import-file');
  if (importBtn) importBtn.addEventListener('click', function () {
    libraryNotice = '';
    startImport(folderId || null);
  });
  var newBtn = document.getElementById('new-folder');
  if (newBtn) newBtn.addEventListener('click', function () {
    showFolderForm = !showFolderForm;
    route(true);
  });
  var cancel = document.getElementById('folder-cancel');
  if (cancel) cancel.addEventListener('click', function () {
    showFolderForm = false;
    route(true);
  });
  var create = document.getElementById('folder-create');
  if (create) create.addEventListener('click', function () {
    var input = document.getElementById('folder-name');
    var result = addFolderTo(myFolders(), input ? input.value : '',
      newId('ord'), Date.now());
    if (result.error) {
      document.getElementById('folder-error').innerHTML =
        '<div class="error">' + esc(result.error) + '</div>';
      return;
    }
    saveMyFolders(result.folders);
    showFolderForm = false;
    libraryNotice = 'Ordner angelegt: ' + result.folder.name;
    route(true);
  });
}

/* ---------- Eigener Ordner ---------- */
function renderMyFolder(id) {
  var isImportiert = id === 'importiert';
  var folder = isImportiert ? null
    : myFolders().filter(function (f) { return f.id === id; })[0];
  if (!isImportiert && !folder) { location.hash = '#/'; return; }
  var name = isImportiert ? 'Importiert' : folder.name;
  var inFolder = myFiles().filter(function (f) {
    return isImportiert ? !f.folderId : f.folderId === folder.id;
  });
  var visible = filterMyFiles(inFolder, myFolders(), fileMetaMap(),
    state.query, state.format);
  var html = '<button class="back" id="back">‹ Bibliothek</button>' +
    '<header class="top"><div class="eyebrow">Mein Ordner</div>' +
    '<h1 style="font-size:28px">' + esc(name) + '</h1>' +
    '<div class="sub">' + inFolder.length +
    (inFolder.length === 1 ? ' Datei' : ' Dateien') +
    (isImportiert ? ' · Sammelordner für Importe ohne eigenen Ordner' : '') +
    '</div></header>' +
    importActionsHtml(isImportiert ? null : folder.id) +
    toolbarHtml('In diesem Ordner suchen (Name, Tags, Notizen) …');
  html += visible.length
    ? '<div class="cards' + (state.view === 'grid' ? ' grid' : '') + '">' +
      visible.map(function (f) { return myFileCard(f, false); }).join('') + '</div>'
    : '<div class="empty">' + (inFolder.length
      ? 'Keine Datei gefunden. Versuch es mit einem anderen Begriff oder Filter.'
      : 'Noch leer. Oben auf „Datei importieren“ tippen.') + '</div>';
  if (!isImportiert) {
    html += '<section class="slice-form folder-admin">' +
      '<h3 class="slice-group-title">Ordner verwalten</h3>' +
      '<div class="field"><label for="folder-rename">Ordner umbenennen</label>' +
      '<input type="text" id="folder-rename" maxlength="60" value="' +
      esc(folder.name) + '" autocomplete="off"></div>' +
      '<div id="folder-admin-error"></div>' +
      '<div class="actions" style="margin-top:0">' +
      '<button class="btn" id="folder-rename-btn">Umbenennen</button>' +
      '<button class="btn danger" id="folder-delete-btn">Ordner löschen</button>' +
      '</div></section>';
  }
  html += '<p class="local-note">Eigene Dateien bleiben nur auf diesem Handy</p>' +
    bottomNav('library');
  app.innerHTML = html;
  document.getElementById('back').addEventListener('click', function () {
    location.hash = '#/';
  });
  bindCommon();
  bindImportActions(isImportiert ? null : folder.id);
  if (!isImportiert) {
    document.getElementById('folder-rename-btn')
      .addEventListener('click', function () {
        var input = document.getElementById('folder-rename');
        var result = renameFolderIn(myFolders(), folder.id,
          input ? input.value : '');
        if (result.error) {
          document.getElementById('folder-admin-error').innerHTML =
            '<div class="error">' + esc(result.error) + '</div>';
          return;
        }
        saveMyFolders(result.folders);
        libraryNotice = 'Ordner umbenannt.';
        route(true);
      });
    document.getElementById('folder-delete-btn')
      .addEventListener('click', function () {
        showConfirm({
          title: 'Ordner löschen?',
          bodyHtml: '<p>Der Ordner <strong>' + esc(folder.name) +
            '</strong> wird gelöscht.</p><p>Die ' + inFolder.length +
            (inFolder.length === 1 ? ' Datei darin geht' : ' Dateien darin gehen') +
            ' <strong>nicht verloren</strong>: ' +
            (inFolder.length === 1 ? 'sie fällt' : 'sie fallen') +
            ' in den Sammelordner „Importiert“ zurück.</p>',
          confirmLabel: 'Ja, Ordner löschen',
          danger: true,
          onConfirm: function () {
            var result = deleteFolderFrom(myFolders(), myFiles(), folder.id);
            saveMyFolders(result.folders);
            saveMyFiles(result.files);
            favFolders.delete('myfolder:' + folder.id);
            saveFavs();
            libraryNotice = 'Ordner gelöscht, ' + result.movedCount +
              ' Datei(en) sind jetzt in „Importiert“.';
            location.hash = '#/';
          }
        });
      });
  }
}

/* ---------- Tags & Notizen (auch für eingebaute Modelle) ---------- */
function metaEditorHtml(key) {
  var meta = metaForKey(key);
  return '<section class="slice-form meta-editor">' +
    '<h3 class="slice-group-title">Tags &amp; Notizen</h3>' +
    '<div class="field"><label for="meta-tags">Tags (mit Komma trennen)</label>' +
    '<input type="text" id="meta-tags" maxlength="200" value="' +
    esc((meta.tags || []).join(', ')) +
    '" placeholder="z. B. ersatzteil, petg, werkstatt" autocomplete="off"></div>' +
    '<div class="field"><label for="meta-note">Notiz</label>' +
    '<textarea id="meta-note" rows="3" maxlength="1000" ' +
    'placeholder="z. B. passt nur mit Stützen, 0,28 schnell">' +
    esc(meta.note || '') + '</textarea></div>' +
    '<div class="actions" style="margin-top:0">' +
    '<button class="btn" id="meta-save">Tags &amp; Notiz speichern</button></div>' +
    '<div id="meta-saved"></div></section>';
}
function bindMetaEditor(key) {
  var btn = document.getElementById('meta-save');
  if (!btn) return;
  btn.addEventListener('click', function () {
    var tags = parseTagsInput(document.getElementById('meta-tags').value);
    var note = document.getElementById('meta-note').value.trim().slice(0, 1000);
    var map = fileMetaMap();
    if (!tags.length && !note) delete map[key];
    else map[key] = { tags: tags, note: note };
    saveFileMetaMap(map);
    document.getElementById('meta-saved').innerHTML =
      '<p class="small-note">✓ Gespeichert (nur lokal).</p>';
  });
}

/* ---------- Importierte Datei: Verschieben / Löschen ---------- */
function myFileAdminHtml(file) {
  var options = ['<option value="">Importiert</option>'].concat(
    myFolders().map(function (f) {
      return '<option value="' + esc(f.id) + '"' +
        (file.folderId === f.id ? ' selected' : '') + '>' +
        esc(f.name) + '</option>';
    })).join('');
  return '<section class="slice-form folder-admin">' +
    '<h3 class="slice-group-title">Datei verwalten</h3>' +
    '<div class="field"><label for="move-folder">In Ordner verschieben</label>' +
    '<select id="move-folder">' + options + '</select></div>' +
    '<div class="actions" style="margin-top:0">' +
    '<button class="btn" id="move-btn">Verschieben</button>' +
    '<button class="btn danger" id="delete-file-btn">Datei löschen</button>' +
    '</div><div id="admin-note"></div></section>';
}
function bindMyFileAdmin(file) {
  var moveBtn = document.getElementById('move-btn');
  if (moveBtn) moveBtn.addEventListener('click', function () {
    var select = document.getElementById('move-folder');
    var result = moveFileIn(myFiles(), file.id,
      select && select.value ? select.value : null);
    if (result.error) return;
    saveMyFiles(result.files);
    libraryNotice = file.name + ' ist jetzt in „' +
      folderNameOf(myFolders(), select && select.value ? select.value : null) + '“.';
    route(true);
  });
  var deleteBtn = document.getElementById('delete-file-btn');
  if (deleteBtn) deleteBtn.addEventListener('click', function () {
    showConfirm({
      title: 'Datei wirklich löschen?',
      bodyHtml: '<p><strong>' + esc(file.name) + '</strong> wird aus ' +
        'der App gelöscht (inklusive Vorschaubild, Tags und Notiz).</p>' +
        '<p>Die Originaldatei auf deinem Handy bleibt unverändert.</p>',
      confirmLabel: 'Ja, löschen',
      danger: true,
      onConfirm: function () {
        if (window.Android && Android.deleteImportedFile) {
          Android.deleteImportedFile(file.internalName);
        }
        saveMyFiles(myFiles().filter(function (f) { return f.id !== file.id; }));
        var map = fileMetaMap();
        delete map['my:' + file.id];
        saveFileMetaMap(map);
        favFiles.delete('my:' + file.id);
        saveFavs();
        libraryNotice = 'Gelöscht: ' + file.name;
        location.hash = '#/';
      }
    });
  });
}

function missingFileHtml(file) {
  return '<button class="back" id="back">‹ Bibliothek</button>' +
    '<header class="top"><div class="eyebrow">Eigene Datei</div>' +
    '<h1 style="font-size:26px">' + esc(prettyName(file.name)) + '</h1>' +
    '<div class="sub">' + esc(file.name) + '</div></header>' +
    '<div class="empty">Diese Datei fehlt auf diesem Gerät. In der ' +
    'Sicherung waren nur die Metadaten (Name, Ordner, Tags, Notiz), ' +
    'nicht die Modelldatei selbst.<br><br>Importiere die Datei ' +
    'erneut, oder lösche diesen Eintrag unten.</div>' +
    metaEditorHtml('my:' + file.id) + myFileAdminHtml(file) +
    bottomNav('library');
}

/* ---------- Importiertes Modell: 3D-Vorschau ---------- */
async function renderImportedViewer(id) {
  var file = myFileById(id);
  /* Generator-Teil: Datei ggf. aus Parametern neu erzeugen. */
  if (file && typeof ensureGeneratorFile === 'function') {
    file = ensureGeneratorFile(file);
  }
  if (!file) { location.hash = '#/'; return; }
  if (file.missing) {
    app.innerHTML = missingFileHtml(file);
    document.getElementById('back').addEventListener('click', function () {
      history.back();
    });
    bindCommon();
    bindMetaEditor('my:' + file.id);
    bindMyFileAdmin(file);
    return;
  }
  app.innerHTML =
    '<section class="viewer-window">' +
    '<div class="viewer-head"><span class="grow">' +
    '<div class="eyebrow">Eigene Datei · Vorschau</div>' +
    '<h2>' + esc(prettyName(file.name)) + '</h2>' +
    '<div class="meta">' + esc(file.name) + ' · ' +
    esc(folderNameOf(myFolders(), file.folderId)) + '</div></span>' +
    starButton('file', 'my:' + file.id, favFiles.has('my:' + file.id), 'icon-btn') +
    '<button class="icon-btn" id="close" aria-label="Vorschau schließen">✕</button></div>' +
    '<div class="viewer-wrap"><canvas id="gl"></canvas>' +
    '<div class="hint">Ziehen: drehen · Pinch: zoomen · Zwei Finger: verschieben</div></div>' +
    '</section>' +
    '<div class="info" id="info"><div class="row"><span class="k">Modell wird geladen …</span></div></div>' +
    '<div class="actions"><button class="btn" id="reset">Ansicht zurücksetzen</button>' +
    '<button class="btn" id="share">Datei teilen</button></div>' +
    '<div class="actions"><button class="btn primary easy-big-btn" id="slice">Weiter: Slicen</button></div>' +
    '<div class="actions"><button class="btn" id="to-plate">3D-Ansicht</button></div>' +
    metaEditorHtml('my:' + file.id) + myFileAdminHtml(file) +
    (typeof helpBarHtml === 'function'
      ? helpBarHtml('slicer') : '') +
    bottomNav('library');
  document.getElementById('close').addEventListener('click', function () {
    history.back();
  });
  document.getElementById('share').addEventListener('click', function () {
    EigeneDateien.open(file.id).share();
  });
  document.getElementById('slice').addEventListener('click', function () {
    location.hash = '#/s/my/' + file.id;
  });
  document.getElementById('to-plate').addEventListener('click', function () {
    addToPlate({ kind: 'my', id: file.id, name: file.name });
  });
  bindCommon();
  if (typeof bindHelpBar === 'function') bindHelpBar();
  bindMetaEditor('my:' + file.id);
  bindMyFileAdmin(file);
  try {
    if (!window.Android || !Android.readImportedFile) {
      throw new Error('Dateizugriff nicht verfügbar.');
    }
    var buffer = base64ToBuffer(Android.readImportedFile(file.internalName));
    if (!buffer.byteLength) throw new Error('Datei ist leer oder fehlt.');
    var geo = await parseModel(buffer, file.name);
    var infoEl = document.getElementById('info');
    var glEl = document.getElementById('gl');
    if (!infoEl || !glEl) return; /* weg navigiert */
    var mm = function (v) { return v.toFixed(1).replace('.', ','); };
    infoEl.innerHTML =
      '<div class="row"><span class="k">Maße (B × T × H)</span><span class="v">' +
        mm(geo.size[0]) + ' × ' + mm(geo.size[1]) + ' × ' + mm(geo.size[2]) + ' mm</span></div>' +
      '<div class="row"><span class="k">Format</span><span class="v">' + file.format + '</span></div>' +
      '<div class="row"><span class="k">Dateigröße</span><span class="v">' + fmtSize(file.size) + '</span></div>' +
      '<div class="row"><span class="k">Dreiecke</span><span class="v">' +
        geo.triangles.toLocaleString('de-DE') + '</span></div>' +
      '<div class="row"><span class="k">Ordner</span><span class="v">' +
        esc(folderNameOf(myFolders(), file.folderId)) + '</span></div>';
    viewer = createViewer(glEl, geo);
    var resetEl = document.getElementById('reset');
    if (resetEl) resetEl.addEventListener('click', function () {
      if (viewer) viewer.reset();
    });
    /* Vorschaubild nachholen, falls es beim Import nicht geklappt hat */
    if (window.Android && Android.readImportedThumb &&
        !Android.readImportedThumb(file.id)) {
      generateThumb(file);
    }
  } catch (err) {
    var infoErr = document.getElementById('info');
    if (!infoErr) return;
    infoErr.innerHTML =
      '<div class="error">Das Modell konnte nicht angezeigt werden: ' +
      esc(err.message || err) + '</div>';
  }
}

/* ---------- Importierter G-Code: Metadaten + Textausschnitt ---------- */
function renderImportedGcode(id) {
  var file = myFileById(id);
  if (!file) { location.hash = '#/'; return; }
  if (file.missing) {
    app.innerHTML = missingFileHtml(file);
    document.getElementById('back').addEventListener('click', function () {
      history.back();
    });
    bindCommon();
    bindMetaEditor('my:' + file.id);
    bindMyFileAdmin(file);
    return;
  }
  var text = '';
  if (window.Android && Android.readImportedText) {
    text = Android.readImportedText(file.internalName) || '';
  }
  var meta = parseGcodeMeta(text);
  var row = function (k, v) {
    return v ? '<div class="row"><span class="k">' + k +
      '</span><span class="v">' + esc(v) + '</span></div>' : '';
  };
  var excerpt = text.length > 6000 ? text.slice(0, 6000) + '\n…' : text;
  app.innerHTML =
    '<button class="back" id="back">‹ Bibliothek</button>' +
    '<header class="top"><div class="eyebrow">Eigene Datei · G-Code</div>' +
    '<h1 style="font-size:26px">' + esc(prettyName(file.name)) + '</h1>' +
    '<div class="sub">' + esc(file.name) + ' · ' +
    esc(folderNameOf(myFolders(), file.folderId)) + '</div></header>' +
    '<div class="info">' +
    row('Dateigröße', fmtSize(file.size)) +
    row('Druckzeit (Schätzung)', meta.estTimeSec ? fmtDuration(meta.estTimeSec) : '') +
    row('Filament', meta.filamentG ? fmtGrams(meta.filamentG) +
      (meta.filamentMm ? ' · ' +
        (meta.filamentMm / 1000).toFixed(2).replace('.', ',') + ' m' : '') : '') +
    row('Schichten', meta.layers ? String(meta.layers) : '') +
    row('Material', meta.material) +
    row('Drucker (laut Datei)', meta.printerModel) +
    row('Düse / Bett', (meta.nozzleTemp || meta.bedTemp)
      ? (meta.nozzleTemp ? meta.nozzleTemp + ' °C' : '–') + ' / ' +
        (meta.bedTemp ? meta.bedTemp + ' °C' : '–') : '') +
    '</div>' +
    '<p class="form-note">Schicht für Schicht ansehen: Linienarten ' +
    'farbig, mit Schieberegler und Zoom. Große Dateien werden in ' +
    'Häppchen gelesen und für die Vorschau ggf. vereinfacht.</p>' +
    '<div class="actions"><button class="btn primary" id="preview-gcode">' +
    'Schicht-Vorschau ansehen</button></div>' +
    '<div class="actions"><button class="btn" id="share-gcode-file">' +
    'G-Code teilen / speichern</button>' +
    (meta.filamentG
      ? '<button class="btn" id="deduct-gcode">Filament abziehen</button>' : '') +
    '</div>' +
    '<details class="slice-group"><summary>Textausschnitt ansehen</summary>' +
    '<pre class="gcode-excerpt">' + esc(excerpt || 'Kein Text lesbar.') +
    '</pre></details>' +
    metaEditorHtml('my:' + file.id) + myFileAdminHtml(file) +
    bottomNav('library');
  document.getElementById('back').addEventListener('click', function () {
    history.back();
  });
  document.getElementById('share-gcode-file').addEventListener('click', function () {
    EigeneDateien.open(file.id).share();
  });
  document.getElementById('preview-gcode').addEventListener('click', function () {
    var opened = EigeneDateien.open(file.id);
    openGcodePreview({
      title: file.name, size: opened.size,
      material: meta.material || '',
      readChunk: function (offset, length) {
        return opened.readChunk(offset, length);
      }
    });
  });
  var deduct = document.getElementById('deduct-gcode');
  if (deduct) deduct.addEventListener('click', function () {
    showFilamentDeduct(meta.filamentG, file.name, meta.material, null);
  });
  bindCommon();
  bindMetaEditor('my:' + file.id);
  bindMyFileAdmin(file);
}

/* ---------- Formular-Dialog (bleibt bei Fehlern offen) ---------- */
function showFormModal(opts) {
  closeFormModal();
  var backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.id = 'form-modal';
  backdrop.innerHTML = '<div class="modal-card" role="dialog" aria-modal="true">' +
    '<h2>' + esc(opts.title) + '</h2>' + opts.bodyHtml +
    '<div id="form-modal-error"></div>' +
    '<div class="actions"><button class="btn" id="form-modal-no">' +
    esc(opts.cancelLabel || 'Abbrechen') + '</button>' +
    '<button class="btn ' + (opts.danger ? 'danger' : 'primary') +
    '" id="form-modal-yes">' + esc(opts.confirmLabel) + '</button></div></div>';
  document.body.appendChild(backdrop);
  document.getElementById('form-modal-no')
    .addEventListener('click', closeFormModal);
  backdrop.addEventListener('click', function (e) {
    if (e.target === backdrop) closeFormModal();
  });
  document.getElementById('form-modal-yes').addEventListener('click', function () {
    var error = opts.onConfirm ? opts.onConfirm(backdrop) : null;
    if (error) {
      document.getElementById('form-modal-error').innerHTML =
        '<div class="error">' + esc(error) + '</div>';
    } else {
      closeFormModal();
    }
  });
  if (opts.onOpen) opts.onOpen(backdrop);
}
function closeFormModal() {
  var el = document.getElementById('form-modal');
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

/* ---------- Filament-Verwaltung ---------- */
var filamentQuery = '';
var filamentEditId = null; /* null | 'new' | Spulen-id */

function spoolCard(spool) {
  var pct = spool.totalG > 0
    ? Math.max(0, Math.min(100, Math.round(spool.remainingG / spool.totalG * 100)))
    : 0;
  var title = spool.material + (spool.colorName ? ' · ' + spool.colorName : '');
  var meta = [spool.manufacturer,
    spool.aceSlot === 'extern' ? 'Externe Spule'
      : spool.aceSlot ? 'ACE-Slot ' + spool.aceSlot : '']
    .filter(Boolean).join(' · ');
  return '<section class="printer-card spool-card">' +
    '<h2><span class="ace-color spool-color" style="background:' +
    esc(spool.colorHex) + '"></span>' + esc(title) + '</h2>' +
    (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') +
    '<div class="progress-line"><div style="width:' + pct + '%"></div></div>' +
    '<div class="meta"><strong>' + fmtGrams(spool.remainingG) +
    '</strong> von ' + fmtGrams(spool.totalG) + ' übrig (' + pct + ' %)' +
    (spool.remainingG > 0 && spool.remainingG < 100
      ? ' · <span class="missing-note">wird knapp</span>' : '') +
    (spool.remainingG <= 0 ? ' · <span class="missing-note">leer</span>' : '') +
    '</div>' +
    '<div class="actions spool-actions">' +
    '<button class="btn small" data-spool-adjust="' + esc(spool.id) +
    '" data-delta="-10">−10 g</button>' +
    '<button class="btn small" data-spool-adjust="' + esc(spool.id) +
    '" data-delta="10">+10 g</button>' +
    '<button class="btn small" data-spool-edit="' + esc(spool.id) + '">Bearbeiten</button>' +
    '<button class="btn small danger" data-spool-delete="' + esc(spool.id) +
    '">Löschen</button></div></section>';
}

function spoolFormHtml(spool) {
  var s = spool || { material: 'PETG', colorName: '', colorHex: '#2e7d6b',
    manufacturer: '', totalG: 1000, remainingG: 1000, aceSlot: '' };
  var materials = ['PETG', 'PLA', 'ABS', 'ASA', 'TPU', 'PC', 'Andere'];
  if (materials.indexOf(s.material) < 0) materials.push(s.material);
  var matOptions = materials.map(function (m) {
    return '<option value="' + esc(m) + '"' +
      (m === s.material ? ' selected' : '') + '>' + esc(m) + '</option>';
  }).join('');
  var aceOptions = [['', 'Kein ACE-Slot'], ['1', 'ACE-Slot 1'],
    ['2', 'ACE-Slot 2'], ['3', 'ACE-Slot 3'], ['4', 'ACE-Slot 4'],
    ['extern', 'Extern / Spule']].map(function (o) {
    return '<option value="' + o[0] + '"' +
      (o[0] === (s.aceSlot || '') ? ' selected' : '') + '>' + o[1] + '</option>';
  }).join('');
  return '<section class="slice-form spool-form">' +
    '<h3 class="slice-group-title">' +
    (spool ? 'Spule bearbeiten' : 'Neue Spule') + '</h3>' +
    '<div class="grid2">' +
    '<div class="field"><label for="sp-material">Material</label>' +
    '<select id="sp-material">' + matOptions + '</select></div>' +
    '<div class="field"><label for="sp-color-name">Farbe (Name)</label>' +
    '<input type="text" id="sp-color-name" maxlength="40" value="' +
    esc(s.colorName) + '" placeholder="z. B. Schwarz" autocomplete="off"></div>' +
    '<div class="field"><label for="sp-color-hex">Farbe (Anzeige)</label>' +
    '<input type="color" id="sp-color-hex" value="' + esc(s.colorHex) + '"></div>' +
    '<div class="field"><label for="sp-manufacturer">Hersteller</label>' +
    '<input type="text" id="sp-manufacturer" maxlength="40" value="' +
    esc(s.manufacturer) + '" placeholder="z. B. Anycubic" autocomplete="off"></div>' +
    '<div class="field"><label for="sp-total">Gesamtgewicht (g)</label>' +
    '<input type="number" id="sp-total" min="1" max="10000" step="1" ' +
    'inputmode="decimal" value="' + esc(s.totalG) + '"></div>' +
    '<div class="field"><label for="sp-remaining">Restgewicht (g)</label>' +
    '<input type="number" id="sp-remaining" min="0" max="10000" step="1" ' +
    'inputmode="decimal" value="' + esc(s.remainingG) + '"></div>' +
    '<div class="field"><label for="sp-ace">ACE-Slot (optional)</label>' +
    '<select id="sp-ace">' + aceOptions + '</select></div>' +
    '</div><div id="spool-error"></div>' +
    '<div class="actions" style="margin-top:0">' +
    '<button class="btn primary" id="spool-save">Spule speichern</button>' +
    '<button class="btn" id="spool-cancel">Abbrechen</button></div></section>';
}

function renderFilament() {
  var spools = searchSpools(filamentSpools(), filamentQuery);
  var html = '<button class="back" id="back">‹ Mehr</button>' +
    '<header class="top"><div class="eyebrow">Filament</div>' +
    '<h1>Filament-Spulen</h1>' +
    '<div class="sub">Deine Spulen mit Restmenge. Nur lokal gespeichert. ' +
    'Abgezogen wird nur, wenn du es bestätigst – nie automatisch.</div></header>' +
    '<input class="search" id="filament-search" type="search" ' +
    'placeholder="Spulen suchen (Material, Farbe, Hersteller, ACE) …" value="' +
    esc(filamentQuery) + '" autocomplete="off">' +
    '<div class="actions import-actions">' +
    '<button class="btn primary" id="spool-new">＋ Neue Spule</button></div>';
  if (libraryNotice) {
    html += '<div class="info notice-info"><div class="row"><span class="k">✓</span>' +
      '<span class="v">' + esc(libraryNotice) + '</span></div></div>';
  }
  if (typeof haState !== 'undefined' && haState.ace &&
      typeof haAceSectionInnerHtml === 'function' &&
      typeof PRINTERS !== 'undefined') {
    PRINTERS.forEach(function (printer) {
      var ace = haState.ace[printer.key];
      if (ace && ace.slots.length) {
        html += '<section class="printer-card"><h2>ACE ' +
          esc(printer.name) + ' (Home Assistant)</h2>' +
          haAceSectionInnerHtml(printer.key) + '</section>';
      }
    });
  }
  if (filamentEditId) {
    var editing = filamentEditId === 'new' ? null
      : filamentSpools().filter(function (s) { return s.id === filamentEditId; })[0];
    html += spoolFormHtml(editing || null);
  }
  if (!filamentSpools().length && !filamentEditId) {
    html += '<div class="empty">Noch keine Spulen.<br>Tippe auf ' +
      '„＋ Neue Spule“ und trage Material, Farbe und Gewicht ein.</div>';
  } else if (!spools.length) {
    html += '<div class="empty">Keine Spule für diese Suche gefunden.</div>';
  } else {
    html += spools.map(spoolCard).join('');
  }
  html += '<p class="local-note">Restmengen sind deine Schätzung, ' +
    'die App wiegt nichts</p>' + bottomNav('mehr');
  app.innerHTML = html;
  document.getElementById('back').addEventListener('click', function () {
    location.hash = '#/mehr';
  });
  bindCommon();
  if (typeof bindHaDynamicButtons === 'function') {
    bindHaDynamicButtons();
  }
  var search = document.getElementById('filament-search');
  if (search) {
    var filamentTimer = 0;
    search.addEventListener('input', function () {
      filamentQuery = search.value;
      if (filamentTimer) clearTimeout(filamentTimer);
      filamentTimer = setTimeout(function () {
        var pos = search.selectionStart;
        renderFilament();
        var again = document.getElementById('filament-search');
        if (again) {
          again.focus();
          try { again.setSelectionRange(pos, pos); } catch (e) {}
        }
      }, 120);
    });
  }
  document.getElementById('spool-new').addEventListener('click', function () {
    filamentEditId = 'new';
    libraryNotice = '';
    renderFilament();
  });
  var cancel = document.getElementById('spool-cancel');
  if (cancel) cancel.addEventListener('click', function () {
    filamentEditId = null;
    renderFilament();
  });
  var save = document.getElementById('spool-save');
  if (save) save.addEventListener('click', function () {
    var val = function (id) { return document.getElementById(id).value; };
    var result = validateSpool({
      material: val('sp-material'), colorName: val('sp-color-name'),
      colorHex: val('sp-color-hex'), manufacturer: val('sp-manufacturer'),
      totalG: val('sp-total'), remainingG: val('sp-remaining'),
      aceSlot: val('sp-ace')
    });
    if (result.error) {
      document.getElementById('spool-error').innerHTML =
        '<div class="error">' + esc(result.error) + '</div>';
      return;
    }
    var list = filamentSpools();
    if (filamentEditId === 'new') {
      list = list.concat([Object.assign({ id: newId('sp') }, result.spool)]);
      libraryNotice = 'Spule angelegt: ' + result.spool.material;
    } else {
      list = list.map(function (s) {
        return s.id === filamentEditId
          ? Object.assign({}, s, result.spool) : s;
      });
      libraryNotice = 'Spule gespeichert.';
    }
    saveFilamentSpools(list);
    filamentEditId = null;
    renderFilament();
  });
  app.querySelectorAll('[data-spool-edit]').forEach(function (el) {
    el.addEventListener('click', function () {
      filamentEditId = el.getAttribute('data-spool-edit');
      libraryNotice = '';
      renderFilament();
      window.scrollTo(0, 0);
    });
  });
  app.querySelectorAll('[data-spool-adjust]').forEach(function (el) {
    el.addEventListener('click', function () {
      var id = el.getAttribute('data-spool-adjust');
      var delta = parseFloat(el.getAttribute('data-delta'));
      saveFilamentSpools(filamentSpools().map(function (s) {
        if (s.id !== id) return s;
        var remaining = Math.max(0, Math.min(s.totalG,
          Math.round((s.remainingG + delta) * 10) / 10));
        return Object.assign({}, s, { remainingG: remaining });
      }));
      libraryNotice = '';
      renderFilament();
    });
  });
  app.querySelectorAll('[data-spool-delete]').forEach(function (el) {
    el.addEventListener('click', function () {
      var id = el.getAttribute('data-spool-delete');
      var spool = filamentSpools().filter(function (s) { return s.id === id; })[0];
      if (!spool) return;
      showConfirm({
        title: 'Spule löschen?',
        bodyHtml: '<p>Die Spule <strong>' + esc(spool.material) +
          (spool.colorName ? ' · ' + esc(spool.colorName) : '') +
          '</strong> (' + fmtGrams(spool.remainingG) +
          ' übrig) wird aus der Liste gelöscht.</p>',
        confirmLabel: 'Ja, löschen',
        danger: true,
        onConfirm: function () {
          saveFilamentSpools(filamentSpools().filter(function (s) {
            return s.id !== id;
          }));
          if (filamentEditId === id) filamentEditId = null;
          libraryNotice = 'Spule gelöscht.';
          renderFilament();
        }
      });
    });
  });
}

/* Filament nach einem Druck abziehen: Gramm werden vorgeschlagen,
   abgezogen wird erst nach ausdrücklicher Bestätigung. */
function showFilamentDeduct(suggestedGrams, contextLabel, material, historyId) {
  var spools = filamentSpools();
  if (!spools.length) {
    showInfo('Filament abziehen', '<p>Noch keine Spulen angelegt. ' +
      'Lege unter „Mehr → Filament“ zuerst eine Spule an, dann kannst ' +
      'du hier Gramm abziehen.</p>');
    return;
  }
  var sorted = spools.slice().sort(function (a, b) {
    var am = material && a.material.toUpperCase() ===
      String(material).toUpperCase() ? 0 : 1;
    var bm = material && b.material.toUpperCase() ===
      String(material).toUpperCase() ? 0 : 1;
    return am - bm;
  });
  var options = sorted.map(function (s) {
    return '<option value="' + esc(s.id) + '">' + esc(s.material) +
      (s.colorName ? ' · ' + esc(s.colorName) : '') +
      (s.manufacturer ? ' (' + esc(s.manufacturer) + ')' : '') +
      ' – ' + fmtGrams(s.remainingG) + ' übrig' +
      (s.aceSlot ? ', ACE ' + esc(s.aceSlot) : '') + '</option>';
  }).join('');
  showFormModal({
    title: 'Filament abziehen?',
    bodyHtml: '<p>' + (contextLabel
        ? 'Für <strong>' + esc(contextLabel) + '</strong> ' : '') +
      'werden <strong>' + fmtGrams(suggestedGrams) +
      '</strong> vorgeschlagen (Schätzung aus dem Slicer). ' +
      'Prüfe Spule und Grammzahl – abgezogen wird nur nach deiner ' +
      'Bestätigung.</p>' +
      '<div class="field"><label for="deduct-spool">Spule</label>' +
      '<select id="deduct-spool">' + options + '</select></div>' +
      '<div class="field"><label for="deduct-grams">Gramm abziehen</label>' +
      '<input type="number" id="deduct-grams" min="0" step="0.1" ' +
      'inputmode="decimal" value="' +
      esc(suggestedGrams ? Math.round(suggestedGrams * 10) / 10 : '') +
      '"></div>',
    confirmLabel: 'Ja, abziehen',
    onConfirm: function () {
      var spoolId = document.getElementById('deduct-spool').value;
      var grams = document.getElementById('deduct-grams').value;
      var result = deductFromSpools(filamentSpools(), spoolId, grams);
      if (result.error) return result.error;
      saveFilamentSpools(result.spools);
      if (historyId) {
        DruckVerlauf.markFilamentDeducted(historyId, spoolId, result.deducted);
      }
      libraryNotice = fmtGrams(result.deducted) + ' abgezogen, noch ' +
        fmtGrams(result.remainingG) + ' auf der Spule.';
      if ((location.hash || '').indexOf('#/verlauf') === 0) renderHistory();
      else if ((location.hash || '').indexOf('#/filament') === 0) renderFilament();
      else showInfo('Filament', '<p>✓ ' + esc(libraryNotice) + '</p>');
      return null;
    }
  });
}

/* ---------- Druck-Verlauf ---------- */
function historyEntryHtml(entry) {
  var typeLabel = HISTORY_TYPE_LABELS[entry.type] || entry.type;
  var resultLabel = HISTORY_RESULT_LABELS[entry.result] || entry.result;
  var details = [
    entry.printer, entry.material,
    entry.estTimeSec ? 'ca. ' + fmtDuration(entry.estTimeSec) : '',
    entry.filamentG ? fmtGrams(entry.filamentG) : '',
    entry.filamentDeducted ? 'Filament abgezogen ✓' : ''
  ].filter(Boolean).join(' · ');
  return '<section class="printer-card history-card">' +
    '<div class="meta">' + esc(fmtDateTime(entry.ts)) + ' · ' +
    esc(typeLabel) + '</div>' +
    '<h2 style="font-size:17px">' + esc(entry.fileName || '(ohne Dateiname)') +
    '</h2>' +
    (details ? '<div class="meta">' + esc(details) + '</div>' : '') +
    (entry.note ? '<div class="meta">' + esc(entry.note) + '</div>' : '') +
    '<span class="badges" style="display:flex;gap:6px;margin-top:9px">' +
    '<span class="chip">' + esc(resultLabel) + '</span></span>' +
    '<div class="actions spool-actions">' +
    (entry.fileName
      ? '<button class="btn small" data-history-quickstart="' +
        esc(entry.id) + '">↻ Erneut senden / slicen …</button>' : '') +
    (entry.filamentG && !entry.filamentDeducted
      ? '<button class="btn small" data-history-deduct="' + esc(entry.id) +
        '">Filament abziehen</button>' : '') +
    '<button class="btn small danger" data-history-delete="' + esc(entry.id) +
    '">Eintrag löschen</button></div></section>';
}

function renderHistory() {
  var entries = printHistory();
  var html = '<button class="back" id="back">‹ Mehr</button>' +
    '<header class="top"><div class="eyebrow">Verlauf</div>' +
    '<h1>Druck-Verlauf</h1>' +
    '<div class="sub">Was die App weiß: Slice-Ergebnisse und Sende-/ ' +
    'Start-Aktionen. „Ergebnis unbekannt“ heißt ehrlich: Die App hat ' +
    'nicht gesehen, ob der Druck lief (z. B. Start in der ' +
    'Anycubic-App). „Erneut senden / slicen“ geht nur, wenn die ' +
    'Datei noch auf dem Handy ist, und immer über die ' +
    'einen Bestätigung (Bett frei, richtiger Drucker, Filament passt, erste Schicht beobachten).</div></header>';
  if (libraryNotice) {
    html += '<div class="info notice-info"><div class="row"><span class="k">✓</span>' +
      '<span class="v">' + esc(libraryNotice) + '</span></div></div>';
  }
  if (!entries.length) {
    html += '<div class="empty">Noch nichts im Verlauf.<br>Sobald du ' +
      'sliced oder einen Druck sendest/startest, steht es hier.</div>';
  } else {
    html += entries.map(historyEntryHtml).join('') +
      '<div class="actions"><button class="btn danger" id="history-clear">' +
      'Gesamten Verlauf löschen</button></div>';
  }
  html += '<p class="local-note">Verlauf bleibt nur auf diesem Handy ' +
    '(max. 500 Einträge)</p>' + bottomNav('mehr');
  app.innerHTML = html;
  document.getElementById('back').addEventListener('click', function () {
    location.hash = '#/mehr';
  });
  bindCommon();
  app.querySelectorAll('[data-history-delete]').forEach(function (el) {
    el.addEventListener('click', function () {
      var id = el.getAttribute('data-history-delete');
      showConfirm({
        title: 'Eintrag löschen?',
        bodyHtml: '<p>Dieser Verlauf-Eintrag wird gelöscht.</p>',
        confirmLabel: 'Ja, löschen',
        danger: true,
        onConfirm: function () {
          DruckVerlauf.remove(id);
          libraryNotice = '';
          renderHistory();
        }
      });
    });
  });
  app.querySelectorAll('[data-history-quickstart]').forEach(function (el) {
    el.addEventListener('click', function () {
      if (typeof haHistoryQuickStartUi === 'function') {
        haHistoryQuickStartUi(el.getAttribute('data-history-quickstart'));
      }
    });
  });
  app.querySelectorAll('[data-history-deduct]').forEach(function (el) {
    el.addEventListener('click', function () {
      var id = el.getAttribute('data-history-deduct');
      var entry = printHistory().filter(function (e) { return e.id === id; })[0];
      if (entry) {
        showFilamentDeduct(entry.filamentG, entry.fileName,
          entry.material, entry.id);
      }
    });
  });
  var clear = document.getElementById('history-clear');
  if (clear) clear.addEventListener('click', function () {
    showConfirm({
      title: 'Gesamten Verlauf löschen?',
      bodyHtml: '<p>Alle ' + entries.length + ' Einträge werden ' +
        'gelöscht. Das lässt sich nicht rückgängig machen.</p>',
      confirmLabel: 'Ja, alles löschen',
      danger: true,
      onConfirm: function () {
        DruckVerlauf.clear();
        libraryNotice = 'Verlauf gelöscht.';
        renderHistory();
      }
    });
  });
}

/* ---------- Ersteinrichtung (Assistent, v2.4.5) ----------
   „Wie druckst du?“ als echte Ersteinrichtung: Willkommen,
   Sprache/Design, Drucker, Druckweg, passende Einrichtung,
   Server optional, Zusammenfassung. Überspringen jederzeit.
   Auto-Show NUR bei neuer Installation ohne Daten: kein
   druckweg, keine HA-Verbindung, keine Favoriten/Importe/
   Einstellungen. Bestandskunden sehen ihn nie automatisch;
   Neustart über Einstellungen („Ersteinrichtung erneut
   starten“). Auswahl: store „druckweg“ (wie bisher) plus
   store „ersteinrichtung“ {status: started|done|skipped,
   brand, printerKey, path}. Zugangsdaten (HA-Token) gehen
   nur an die vorhandene HA-Einrichtung (Android.haSave,
   Keystore), nie in den Store, nie ins Log, nie exportiert. */

var ONBOARDING_STEPS = ['Willkommen', 'Sprache & Design',
  'Drucker', 'Wie druckst du?', 'Einrichtung', 'Server',
  'Modus', 'Fertig'];
var onboardingStep = 0;
var onboardingNotice = '';

function onboardingState() {
  var raw = (typeof store !== 'undefined' && store.get)
    ? store.get('ersteinrichtung', null) : null;
  return (raw && typeof raw === 'object') ? raw : null;
}
function onboardingSave(patch) {
  var next = Object.assign({}, onboardingState() || {},
    patch || {});
  if (typeof store !== 'undefined' && store.set) {
    store.set('ersteinrichtung', next);
  }
  return next;
}
function markOnboardingStarted() {
  var cur = onboardingState();
  if (cur && (cur.status === 'done' || cur.status === 'skipped')) {
    return cur;
  }
  return onboardingSave({ status: 'started' });
}
function startOnboarding() {
  var cur = onboardingState() || {};
  onboardingStep = 0;
  onboardingNotice = '';
  onboardingSave({ status: 'started',
    previous: cur.status || '' });
  if ((typeof location !== 'undefined' && location.hash) ===
      '#/ersteinrichtung') {
    renderOnboarding();
  } else if (typeof location !== 'undefined') {
    location.hash = '#/ersteinrichtung';
  }
}

/* Reine Entscheidung (testbar): Snapshot -> automatisch zeigen?
   started = Assistent wurde schon gezeigt/begonnen (z. B. App
   mittendrin geschlossen) -> wieder zeigen, auch wenn dabei
   schon Sprache/Design gespeichert wurde. done/skipped -> nie.
   Sonst nur zeigen, wenn wirklich keine Daten da sind. */
function shouldAutoShowOnboarding(snapshot) {
  var snap = snapshot || onboardingSnapshot();
  var state = snap.ersteinrichtung;
  if (state && state.status === 'started') return true;
  if (state && (state.status === 'done' ||
      state.status === 'skipped')) return false;
  if (snap.druckweg) return false;
  if (snap.haConfigured || snap.serverConfigured) {
    return false;
  }
  if (snap.favCount > 0 || snap.importCount > 0 ||
      snap.myFolderCount > 0) return false;
  if (snap.settingsPresent || snap.otherKeys > 0) return false;
  return true;
}

/* Bestand aus den vorhandenen Store-Keys + Android-Konfigs
   lesen. Jeder vorhandene Einstellungs-Key zählt als Bestand
   (die App schreibt sie nur nach echter Nutzung/Auswahl). */
function onboardingSnapshot() {
  var get = function (key) {
    return (typeof store !== 'undefined' && store.get)
      ? store.get(key, null) : null;
  };
  var arrLen = function (v) {
    return Array.isArray(v) ? v.length : 0;
  };
  var settingKeys = ['favFolders', 'favFiles', 'myFolders',
    'myFiles', 'appSettings', 'theme', 'view', 'sort', 'uiMode',
    'sliceProfilesV15', 'sliceSettings', 'printerSettings',
    'haSettings', 'fileMeta', 'filamentSpools', 'printHistory',
    'plateV1', 'serverHintSeen',
    'activePrints', 'haWatchLast', 'lastAppError'];
  var settingsPresent = settingKeys.some(function (key) {
    return get(key) !== null;
  });
  try {
    if (typeof localStorage !== 'undefined' &&
        localStorage.getItem('druckarchiv.language') !== null) {
      settingsPresent = true;
    }
  } catch (e) { /* egal */ }
  var otherKeys = 0;
  if (typeof localStorageEntries === 'function') {
    otherKeys = localStorageEntries().filter(function (entry) {
      return entry.key !== 'druckarchiv.ersteinrichtung';
    }).length;
  }
  var serverConfigured = false;
  try {
    if (typeof srvConfig === 'function') {
      var cfg = srvConfig();
      serverConfigured = !!(cfg && (cfg.hasPin ||
        (cfg.settings && cfg.settings.enabled) || cfg.running));
    }
  } catch (e) { serverConfigured = false; }
  return {
    ersteinrichtung: onboardingState(),
    druckweg: typeof printPathChoice === 'function'
      ? printPathChoice() : '',
    haConfigured: typeof haConfigured === 'function' &&
      haConfigured(),
    serverConfigured: serverConfigured,
    favCount: arrLen(get('favFolders')) + arrLen(get('favFiles')),
    importCount: arrLen(get('myFiles')),
    myFolderCount: arrLen(get('myFolders')),
    settingsPresent: settingsPresent,
    otherKeys: otherKeys
  };
}

function onboardingBrandForPrinter(key) {
  return 'anycubic';
}
function onboardingPrinterOptions(brand) {
  return [['s1', 'Anycubic Kobra S1 Combo'],
    ['k3v2', 'Anycubic Kobra 3 V2'],
    ['i3', 'Anycubic i3 Mega S']];
}
function onboardingPrinterLabel(key) {
  var fallback = { s1: 'Anycubic Kobra S1 Combo',
    k3v2: 'Anycubic Kobra 3 V2', i3: 'Anycubic i3 Mega S' };
  return fallback[key] || 'Anycubic Kobra S1 Combo';
}
function onboardingCurrentPrinter() {
  var saved = onboardingState() || {};
  if (saved.printerKey) return saved.printerKey;
  try {
    if (typeof sliceState === 'function') {
      return sliceState().printer || 's1';
    }
  } catch (e) { /* Standard unten */ }
  return 's1';
}
function onboardingApplyPrinter(key) {
  var brand = onboardingBrandForPrinter(key);
  var cur = onboardingState() || {};
  onboardingSave({ brand: brand, printerKey: key,
    status: cur.status === 'done' ? 'done' : 'started' });
  /* Standard-Drucker-Einstellung wie in den Einstellungen:
     sliceState.printer, aber nur wenn das Profil bekannt ist
     (sonst würde sliceState() auf s1 zurückfallen). */
  try {
    if (typeof sliceState === 'function' &&
        typeof SLICER_PRESETS !== 'undefined' &&
        SLICER_PRESETS[key]) {
      var st = sliceState();
      st.printer = key;
      saveSliceState(st);
      if (typeof haRememberChoice === 'function') {
        haRememberChoice(key, null, st.material);
      }
    }
  } catch (e) { /* Auswahl bleibt im Assistenten gespeichert */ }
}
function onboardingPathLabel(key) {
  if (typeof printPathChoices !== 'function') return key || '–';
  var hit = printPathChoices().filter(function (c) {
    return c.key === key;
  })[0];
  return hit ? hit.label : (key || '–');
}
function onboardingFinish(targetHash) {
  var cur = onboardingState() || {};
  onboardingSave({ status: 'done', ts: Date.now(),
    path: (typeof printPathChoice === 'function' &&
      printPathChoice()) || cur.path || '' });
  onboardingStep = 0;
  onboardingNotice = '';
  if (typeof location !== 'undefined') {
    location.hash = targetHash || '#/';
  }
}
function onboardingSkip() {
  var cur = onboardingState() || {};
  onboardingSave({ status: 'skipped', ts: Date.now(),
    path: (typeof printPathChoice === 'function' &&
      printPathChoice()) || cur.path || '' });
  onboardingStep = 0;
  onboardingNotice = '';
  if (typeof location !== 'undefined') location.hash = '#/';
}

function onboardingStepHtml(step) {
  var saved = onboardingState() || {};
  var printerKey = onboardingCurrentPrinter();
  var brand = saved.brand || onboardingBrandForPrinter(printerKey);
  var path = (typeof printPathChoice === 'function' &&
    printPathChoice()) || saved.path || '';

  if (step === 0) {
    return '<div class="onboarding-head">' +
      '<img class="app-icon app-icon-big" src="icon.png" ' +
      'alt="DruckWerk-Symbol">' +
      '<h2>Willkommen bei DruckWerk</h2></div>' +
      '<p class="small-note">Deine 3D-Druckdateien, Slicer und ' +
      'Drucker-Steuerung in einer App – alles lokal auf diesem ' +
      'Handy, ohne Konto.</p>' +
      '<p class="small-note">Die Ersteinrichtung führt dich ' +
      'kurz durch Sprache und Design, deinen Drucker und die ' +
      'Frage: <strong>Wie druckst du?</strong> Du kannst jeden ' +
      'Schritt überspringen und alles später in den ' +
      'Einstellungen ändern.</p>' +
      '<ul class="check">' +
      '<li>Bibliothek, Generator und Slicer gehen immer – ' +
      'auch ganz ohne Drucker-Verbindung.</li>' +
      '<li>Home Assistant ist optional, kein Zwang.</li>' +
      '<li>Zugangsdaten bleiben nur in dieser App.</li></ul>';
  }
  if (step === 1) {
    return '<h2>Sprache &amp; Design</h2>' +
      '<p class="small-note">Wirkt sofort und bleibt ' +
      'gespeichert. Später änderbar in den Einstellungen ' +
      'unter „Darstellung“.</p>' +
      (typeof languageOptions === 'function'
        ? settingsSelect('onboard-language',
            (typeof t === 'function'
              ? t('settings.language') : 'Sprache'),
            languageOptions(), currentLanguageChoice())
        : '') +
      (typeof themeSwitchHtml === 'function'
        ? themeSwitchHtml() : '');
  }
  if (step === 2) {
    var brands = [['anycubic', 'Anycubic']];
    var options = onboardingPrinterOptions(brand);
    if (!options.some(function (o) { return o[0] === printerKey; })) {
      printerKey = options[0][0];
    }
    return '<h2>Welchen Drucker hast du?</h2>' +
      '<p class="small-note">Wird dein Standard-Drucker für ' +
      'Slicer und Druckplatte. Ändern geht jederzeit in den ' +
      'Einstellungen.</p>' +
      brands.map(function (b) {
        return '<div class="actions"><button class="btn ' +
          'onboarding-choice' + (brand === b[0] ? ' primary' : '') +
          '" data-onboard-brand="' + b[0] + '">' +
          (brand === b[0] ? '✓ ' : '') + esc(b[1]) +
          '</button></div>';
      }).join('') +
      settingsSelect('onboard-printer', 'Modell', options,
        printerKey) +
      '<p class="small-note">Kobra S1 Combo und Kobra 3 V2 ' +
      'mit Drucker-Ansicht, i3 Mega S nur als Profil.</p>';
  }
  if (step === 3) {
    var choices = (typeof printPathChoices === 'function')
      ? printPathChoices() : [];
    return '<h2>Wie druckst du?</h2>' +
      '<p class="small-note">Wähle deinen Weg – gespeichert, ' +
      'jederzeit änderbar, keiner wird erzwungen. ' +
      '<strong>Home Assistant ist optional.</strong></p>' +
      choices.map(function (c) {
        return '<div class="actions"><button class="btn ' +
          'onboarding-choice' + (path === c.key ? ' primary' : '') +
          '" data-onboard-path="' + c.key + '">' +
          (path === c.key ? '✓ ' : '') + esc(c.label) +
          '</button></div><p class="small-note">' + esc(c.text) +
          '</p>';
      }).join('') +
      (path ? '' : '<p class="small-note">Bitte einen Weg ' +
        'antippen – oder unten überspringen.</p>');
  }
  if (step === 4) {
    return onboardingSetupHtml(path, brand, printerKey);
  }
  if (step === 6) {
    var curMode = (typeof uiMode === 'function')
      ? uiMode() : 'normal';
    var modes = (typeof uiModesList === 'function')
      ? uiModesList() : [];
    return '<h2>Wie viel willst du sehen?</h2>' +
      '<p class="small-note">Wähle deinen Modus. Ändern ' +
      'kannst du ihn danach nur in den Einstellungen – ' +
      'keine Funktion geht verloren, höhere Stufen zeigen ' +
      'alles der niedrigeren. Normal ist ein guter Start.</p>' +
      modes.map(function (m) {
        return '<div class="actions"><button class="btn ' +
          'onboarding-choice' +
          (curMode === m.id ? ' primary' : '') +
          '" data-onboard-mode="' + esc(m.id) + '">' +
          (curMode === m.id ? '✓ ' : '') + esc(m.icon || '') +
          ' ' + esc(m.label) + '</button></div>' +
          '<p class="small-note">' + esc(m.desc || '') + '</p>';
      }).join('');
  }
  if (step === 5) {
    return '<h2>Server (optional)</h2>' +
      '<p class="small-note">Der lokale Server zeigt deine ' +
      'Bibliothek und letzte G-Codes am PC im eigenen WLAN ' +
      'oder über den Handy-Hotspot – herunterladen ohne ' +
      'USB/SD am Handy.</p>' +
      '<ul class="check">' +
      '<li><strong>Standardmäßig aus</strong> – er läuft nur, ' +
      'wenn du ihn im Server-Reiter einschaltest.</li>' +
      '<li><strong>PIN ist Pflicht</strong>, Upload ist ' +
      'standardmäßig aus (nur lesend).</li>' +
      '<li>Auf schwachen Handys kostet er Akku und Wärme, ' +
      'solange er läuft – nur bei Bedarf an, danach aus.</li>' +
      '<li>Über Hotspot/mobile Daten kann er Datenvolumen ' +
      'verbrauchen (Standard: aus).</li></ul>' +
      '<div class="actions"><button class="btn" ' +
      'data-nav="#/server">Server-Reiter öffnen …</button></div>' +
      '<p class="small-note">Du kannst das auch später machen: ' +
      'Seitenmenü (☰) → „Server“.</p>';
  }
  /* Fertig: Zusammenfassung */
  var haText = (typeof haConfigured === 'function' &&
    haConfigured()) ? 'verbunden' : 'nicht verbunden';
  var themeLabel = { original: 'Original', hell: 'Hell',
    dunkel: 'Dunkel' }[
    (typeof currentTheme === 'function' && currentTheme()) ||
    'original'] || 'Original';
  var langLabel = (typeof currentLanguageChoice === 'function')
    ? currentLanguageChoice() : 'de';
  var row = function (k, v) {
    return '<div class="row"><span class="k">' + k +
      '</span><span class="v">' + esc(v) + '</span></div>';
  };
  return '<div class="onboarding-head">' +
    '<img class="app-icon app-icon-big" src="icon.png" ' +
    'alt="DruckWerk-Symbol"><h2>Fertig</h2></div>' +
    '<p class="small-note">Alles gespeichert. Ändern geht ' +
    'jederzeit in den Einstellungen und in der ' +
    'Drucker-Ansicht.</p>' +
    '<div class="info" style="margin-top:8px">' +
    row('Sprache', langLabel) +
    row('Design', themeLabel) +
    row('Drucker', onboardingPrinterLabel(printerKey)) +
    row('Wie druckst du?', onboardingPathLabel(path)) +
    row('Home Assistant', haText) +
    row('Server', 'aus (eigener Reiter im Seitenmenü)') +
    row('Modus', (typeof uiMode === 'function' &&
      typeof modeInfo === 'function')
      ? modeInfo(uiMode()).label : 'Normal') +
    '</div>' +
    '<div class="actions"><button class="btn" ' +
    'data-onboard-finish-nav="#/server">Server-Reiter ' +
    'ansehen</button>' +
    '<button class="btn" data-onboard-finish-nav="#/printers">' +
    'Drucker-Ansicht öffnen</button></div>';
}

function onboardingSetupHtml(path, brand, printerKey) {
  if (!path) {
    return '<h2>Einrichtung</h2>' +
      '<p class="small-note">Du hast noch keinen Druckweg ' +
      'gewählt. Geh einen Schritt zurück und tippe einen Weg ' +
      'an – oder überspringe die Ersteinrichtung und richte ' +
      'alles später in der Drucker-Ansicht ein.</p>';
  }
  if (path === 'ha') {
    if (typeof haConfigured === 'function' && haConfigured()) {
      return '<h2>Home Assistant</h2>' +
        '<p class="small-note">✓ Home Assistant ist schon ' +
        'verbunden. Weiter geht es mit dem Server-Schritt.</p>';
    }
    var cfg = (typeof haConfig === 'function') ? haConfig() : {};
    var settings = (typeof haSettings === 'function')
      ? haSettings() : {};
    return '<h2>Home Assistant einrichten</h2>' +
      '<p class="small-note">Adresse und Long-Lived Token ' +
      'nur hier in der App eintragen – der Token wird ' +
      'verschlüsselt auf diesem Handy gespeichert, nie ' +
      'angezeigt und nie exportiert. Token erstellen: in ' +
      'Home Assistant auf dein Profil → Sicherheit → ' +
      'Long-Lived Token. Du kannst das auch überspringen ' +
      'und später in der Home-Assistant-Ansicht machen.</p>' +
      '<div class="field"><label for="onboard-ha-local">' +
      'Adresse zuhause (Heimnetz)</label>' +
      '<input type="text" id="onboard-ha-local" inputmode="url" ' +
      'autocomplete="off" autocapitalize="off" ' +
      'placeholder="http://192.168.1.10:8123" value="' +
      esc(cfg.localUrl || settings.localUrl || '') + '"></div>' +
      '<div class="field"><label for="onboard-ha-remote">' +
      'Adresse von fern (optional, nur https)</label>' +
      '<input type="text" id="onboard-ha-remote" inputmode="url" ' +
      'autocomplete="off" autocapitalize="off" ' +
      'placeholder="https://ha.deine-domain.de" value="' +
      esc(cfg.remoteUrl || settings.remoteUrl || '') + '"></div>' +
      '<div class="field"><label for="onboard-ha-token">' +
      'Long-Lived Token</label>' +
      '<input type="password" id="onboard-ha-token" ' +
      'autocomplete="off" autocapitalize="off" ' +
      'placeholder="Token hier einfügen"></div>' +
      '<div class="actions"><button class="btn primary" ' +
      'id="onboard-ha-save">Speichern &amp; Verbindung ' +
      'testen</button></div>' +
      '<div id="onboard-ha-result"></div>';
  }
  if (path === 'lan') {
    if (brand === 'anycubic' &&
        (printerKey === 's1' || printerKey === 'k3v2')) {
      var ps = (typeof printerSettings === 'function')
        ? printerSettings() : {};
      var ip = (ps[printerKey] && ps[printerKey].ip) || '';
      return '<h2>Direkt im Heimnetz (Anycubic LAN)</h2>' +
        '<p class="small-note">IP-Adresse deines Druckers im ' +
        'Heimnetz eintragen (steht am Drucker-Display). ' +
        '<strong>Achtung:</strong> Der LAN-Modus am Drucker ' +
        'entfernt ihn aus dem Anycubic-Konto und aus Home ' +
        'Assistant – nur einschalten, wenn du das willst. ' +
        'Ohne IP geht es später in der Drucker-Ansicht ' +
        'weiter.</p>' +
        '<div class="field"><label for="onboard-lan-ip">' +
        'IP-Adresse (' +
        esc(onboardingPrinterLabel(printerKey)) + ')</label>' +
        '<input type="text" id="onboard-lan-ip" ' +
        'inputmode="decimal" autocomplete="off" ' +
        'autocapitalize="off" placeholder="192.168.1.50" ' +
        'value="' + esc(ip) + '"></div>' +
        '<div class="actions"><button class="btn primary" ' +
        'id="onboard-lan-save">Adresse speichern</button></div>' +
        '<div id="onboard-lan-result"></div>';
    }
    return '<h2>Direkt im Heimnetz</h2>' +
      '<p class="small-note">Der i3 Mega S hat kein Netzwerk. ' +
      'Für ihn G-Code auf SD-Karte oder USB kopieren. ' +
      'Kobra S1 Combo und Kobra 3 V2 richtest du in der ' +
      'Drucker-Ansicht ein.</p>' +
      '<div class="actions"><button class="btn" ' +
      'data-nav="#/printers">Drucker-Ansicht öffnen …</button>' +
      '</div>' +
      '<p class="small-note">Oder hier mit „Weiter“ ' +
      'abschließen und später einrichten.</p>';
  }
  if (path === 'hersteller') {
    return '<h2>Anycubic-App / Cloud-Weg</h2>' +
      '<p class="small-note">Du slicest hier, stellst die ' +
      'Datei bereit und lädst sie in der offiziellen ' +
      'Anycubic-App hoch oder öffnest die offizielle ' +
      'Cloud-Seite. Diese App baut keine Cloud mit geheimen ' +
      'Schlüsseln ein – deine Anmeldung bleibt in der ' +
      'Anycubic-App. Nichts weiter ' +
      'einzurichten.</p>';
  }
  if (path === 'sd') {
    return '<h2>G-Code auf SD-Karte / USB</h2>' +
      '<p class="small-note">Der universelle Weg: hier ' +
      'slicen, G-Code speichern/teilen, auf SD-Karte oder ' +
      'USB kopieren, am Drucker starten. Geht immer, auch ' +
      'ohne Netzwerk. Der optionale Server im nächsten ' +
      'Schritt hilft, den G-Code am PC herunterzuladen – ' +
      'ohne USB/SD am Handy. Nichts weiter einzurichten.</p>';
  }
  return '<h2>Nur slicen</h2>' +
    '<p class="small-note">Bibliothek, Generator und Slicer ' +
    'nutzen und G-Code exportieren. Eine Drucker-Verbindung ' +
    'kannst du jederzeit später in der Drucker-Ansicht ' +
    'nachrüsten. Nichts weiter einzurichten.</p>';
}

function renderOnboarding() {
  var step = Math.max(0, Math.min(ONBOARDING_STEPS.length - 1,
    onboardingStep));
  onboardingStep = step;
  var pct = Math.round((step + 1) / ONBOARDING_STEPS.length * 100);
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Ersteinrichtung' +
    '</div><h1>' + esc(ONBOARDING_STEPS[step]) + '</h1>' +
    '<div class="sub">Kurz einrichten – überspringen geht ' +
    'jederzeit.</div></header>' +
    '<div class="onboarding-progress">' +
    '<div class="onboarding-step-label">Schritt ' + (step + 1) +
    ' von ' + ONBOARDING_STEPS.length + ': ' +
    esc(ONBOARDING_STEPS[step]) + '</div>' +
    '<div class="progress-wrap on"><div class="progress-bar">' +
    '<div class="progress-fill" style="width:' + pct + '%">' +
    '</div></div></div></div>' +
    (onboardingNotice
      ? '<p class="warn-text">' + esc(onboardingNotice) + '</p>'
      : '') +
    '<section class="printer-card" id="onboarding-card">' +
    onboardingStepHtml(step) + '</section>' +
    '<div class="onboarding-nav">' +
    '<button class="btn" id="onboard-back"' +
    (step === 0 ? ' disabled' : '') + '>Zurück</button>' +
    '<button class="btn onboarding-skip" id="onboard-skip">' +
    'Überspringen</button>' +
    '<button class="btn primary" id="onboard-next">' +
    (step === ONBOARDING_STEPS.length - 1
      ? 'Fertig – zum Start' : 'Weiter') + '</button></div>' +
    '<p class="local-note">Alles bleibt lokal auf diesem ' +
    'Handy</p>';
  bindCommon();
  bindOnboarding(step);
}

function bindOnboarding(step) {
  var on = function (id, event, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener(event, function () { fn(el); });
  };
  if (typeof bindThemeSwitch === 'function') bindThemeSwitch();
  on('onboard-language', 'change', function (el) {
    if (typeof setLanguage === 'function') {
      setLanguage(el.value);
    }
    renderOnboarding();
  });
  app.querySelectorAll('[data-onboard-brand]').forEach(
    function (el) {
      el.addEventListener('click', function () {
        var brand = el.getAttribute('data-onboard-brand');
        var options = onboardingPrinterOptions(brand);
        onboardingApplyPrinter(options[0][0]);
        onboardingNotice = '';
        renderOnboarding();
      });
    });
  on('onboard-printer', 'change', function (el) {
    onboardingApplyPrinter(el.value);
    onboardingNotice = '';
  });
  app.querySelectorAll('[data-onboard-path]').forEach(
    function (el) {
      el.addEventListener('click', function () {
        var key = el.getAttribute('data-onboard-path');
        if (typeof setPrintPathChoice === 'function') {
          setPrintPathChoice(key);
        }
        var cur = onboardingState() || {};
        onboardingSave({ path: key,
          status: cur.status === 'done' ? 'done' : 'started' });
        onboardingNotice = '';
        renderOnboarding();
      });
    });
  on('onboard-ha-save', 'click', function () {
    var localEl = document.getElementById('onboard-ha-local');
    var remoteEl = document.getElementById('onboard-ha-remote');
    var tokenEl = document.getElementById('onboard-ha-token');
    var resultEl = document.getElementById('onboard-ha-result');
    var show = function (text) {
      if (resultEl) {
        resultEl.innerHTML = '<p class="small-note">' +
          esc(text) + '</p>';
      }
    };
    var local = localEl ? localEl.value : '';
    var remote = remoteEl ? remoteEl.value : '';
    var problem = null;
    if (typeof haUrlProblem === 'function') {
      problem = haUrlProblem(local, 'Adresse zuhause') ||
        haUrlProblem(remote, 'Adresse von fern');
    }
    if (!problem && !local.trim() && !remote.trim()) {
      problem = 'Bitte mindestens eine Adresse eintragen.';
    }
    if (problem) { show(problem); return; }
    if (typeof haSettings !== 'function' ||
        typeof window === 'undefined' || !window.Android ||
        !Android.haSave) {
      show('Speichern ist in dieser Umgebung nicht verfügbar. ' +
        'Später in der Home-Assistant-Ansicht einrichten.');
      return;
    }
    var settings = haSettings();
    settings.localUrl = haNormalizeUrl(local);
    settings.remoteUrl = haNormalizeUrl(remote);
    saveHaSettings(settings);
    /* Token nur hier, einmalig an Java; Feld sofort leeren. */
    var result = JSON.parse(Android.haSave(
      settings.localUrl, settings.remoteUrl,
      tokenEl ? tokenEl.value : ''));
    if (tokenEl) tokenEl.value = '';
    if (!result.ok) {
      show(result.error || 'Speichern hat nicht geklappt.');
      return;
    }
    show('Gespeichert. Verbindung wird getestet …');
    if (typeof haRequest === 'function') {
      haRequest('test', {}, function (res) {
        show(res && res.ok
          ? '✓ Home Assistant erreichbar, Token in Ordnung. ' +
            'Weiter mit „Weiter“.'
          : 'Gespeichert, aber der Test ging nicht: ' +
            ((res && res.error) || 'keine Antwort') +
            ' Adresse/Token prüfen oder später in der ' +
            'Home-Assistant-Ansicht testen.');
      });
    } else {
      show('✓ Gespeichert. Weiter mit „Weiter“.');
    }
  });
  on('onboard-lan-save', 'click', function () {
    var ipEl = document.getElementById('onboard-lan-ip');
    var resultEl = document.getElementById('onboard-lan-result');
    var ip = ipEl ? ipEl.value.trim() : '';
    var show = function (text) {
      if (resultEl) {
        resultEl.innerHTML = '<p class="small-note">' +
          esc(text) + '</p>';
      }
    };
    if (!/^[A-Za-z0-9.-]+$/.test(ip) || ip.indexOf('..') >= 0) {
      show('Bitte nur die IP-Adresse eintragen, z. B. ' +
        '192.168.1.50 – ohne http:// und ohne Port.');
      return;
    }
    var key = onboardingCurrentPrinter();
    if (typeof printerSettings === 'function' &&
        typeof savePrinterSettings === 'function' &&
        (key === 's1' || key === 'k3v2')) {
      var ps = printerSettings();
      ps[key] = Object.assign({}, ps[key],
        { mode: 'lan', ip: ip });
      savePrinterSettings(ps);
      show('✓ Adresse gespeichert. Status und Senden stehen ' +
        'in der Drucker-Ansicht bereit.');
    } else {
      show('Adresse notiert – Einrichtung in der ' +
        'Drucker-Ansicht abschließen.');
    }
  });
  app.querySelectorAll('[data-onboard-mode]').forEach(
    function (el) {
      el.addEventListener('click', function () {
        if (typeof setUiMode === 'function') {
          setUiMode(el.getAttribute('data-onboard-mode'));
        }
        onboardingNotice = '';
        renderOnboarding();
      });
    });
  app.querySelectorAll('[data-onboard-finish-nav]').forEach(
    function (el) {
      el.addEventListener('click', function () {
        onboardingFinish(el.getAttribute(
          'data-onboard-finish-nav'));
      });
    });
  on('onboard-back', 'click', function () {
    onboardingNotice = '';
    onboardingStep = Math.max(0, step - 1);
    renderOnboarding();
  });
  on('onboard-skip', 'click', function () {
    onboardingSkip();
  });
  on('onboard-next', 'click', function () {
    onboardingNotice = '';
    if (step === 2) {
      var sel = document.getElementById('onboard-printer');
      if (sel && sel.value) onboardingApplyPrinter(sel.value);
    }
    if (step === 3 &&
        !(typeof printPathChoice === 'function' &&
          printPathChoice())) {
      onboardingNotice = 'Bitte einen Weg antippen – oder ' +
        'unten „Überspringen“.';
      renderOnboarding();
      return;
    }
    if (step >= ONBOARDING_STEPS.length - 1) {
      onboardingFinish('#/');
      return;
    }
    onboardingStep = step + 1;
    renderOnboarding();
  });
}


/* ---------- Mehr (Filament / Verlauf / Sicherung / Einstellungen) ---------- */
function renderMore() {
  var spools = filamentSpools();
  var entries = printHistory();
  var menuCard = function (hash, icon, title, sub) {
    return '<article class="card menu-card" data-nav="' + hash +
      '" tabindex="0"><span class="thumb thumb-placeholder">' +
      '<span class="thumb-icon">' + icon + '</span></span>' +
      '<span class="body"><span class="title">' + title + '</span>' +
      '<span class="meta">' + sub + '</span></span></article>';
  };
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Mehr</div>' +
    '<h1>Mehr</h1>' +
    '<div class="sub">Alles auf einen Blick. Die wichtigsten Wege stehen auf der Startseite. Modus ändern: Einstellungen.</div></header>' +
    '<div class="cards">' +
    menuCard('#/generator', '✚', 'Teile-Generator',
      'Box, Winkel, Haken, Knopf, Kabelclip und mehr nach Maß ' +
      'erzeugen – Vorschau, Speichern, Slicen, ein Tipp bis ' +
      'zum Druck') +
    menuCard('#/verlauf', '≣', 'Druck-Verlauf',
      entries.length + (entries.length === 1 ? ' Eintrag' : ' Einträge') +
      ' · Slices, Senden und Starts') +
    menuCard('#/plate', '▦', '3D-Ansicht',
      plateState().objects.length +
      (plateState().objects.length === 1 ? ' Objekt' : ' Objekte') +
      ' · nur angucken, drehen und zoomen; ausführliche Druckplatte am Desktop') +
    menuCard('#/homeassistant', '🏠', 'Home Assistant',
      (typeof haConfigured === 'function' && haConfigured()
        ? 'Verbunden · Status, Steuerung, Kamera und Meldungen'
        : 'Drucker ohne LAN-Modus steuern und starten · Einrichtung ' +
          'mit Anleitung')) +
    menuCard('#/server', '🌐', 'Server',
      (typeof srvConfig === 'function' &&
       typeof serverStatusText === 'function'
        ? 'Status: ' + serverStatusText(srvConfig()).label +
          (srvConfig().url ? ' · ' + srvConfig().url : '') +
          ' · eigener Reiter, standardmäßig aus, PIN Pflicht'
        : 'Lokaler Server im Heimnetz/Hotspot · eigener Reiter, ' +
          'standardmäßig aus, PIN Pflicht')) +
    menuCard('#/sicherung', '⛨', 'Sicherung',
      'Favoriten, Ordner, Tags, Slicer-Profile, Filament und Verlauf ' +
      'als eine Datei sichern oder wiederherstellen') +
    menuCard('#/einstellungen', '⚙', 'Einstellungen',
      'App, Modus, Design, Sprache, Server, Handbuch') +
    '</div>' +
    '<p class="local-note">Alles bleibt lokal auf diesem Handy</p>' +
    bottomNav('mehr');
  bindCommon();
}

/* ---------- Einstellungen (v2.3: gruppiert, alle wirksam) ----------
   Jede Einstellung schreibt den Wert, den die App wirklich nutzt:
   Design -> store theme, Ansicht -> store view, Standard-Drucker/
   -Filament/-Slot -> sliceState, Slicer-Standards -> appSettings
   (+ aktuelle Combo), Meldungen -> haSettings.notify. */
function settingsSelect(id, label, options, value) {
  return '<div class="field"><label for="' + id + '">' + label +
    '</label><select id="' + id + '">' + options.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' +
        (String(o[0]) === String(value) ? ' selected' : '') + '>' +
        esc(o[1]) + '</option>';
    }).join('') + '</select></div>';
}
function settingsToggle(id, label, checked) {
  return '<label class="gp-toggle"><input type="checkbox" id="' +
    id + '"' + (checked ? ' checked' : '') + '> ' + label + '</label>';
}
function localStorageEntries() {
  var out = [];
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key && key.indexOf('druckarchiv.') === 0) {
        out.push({ key: key, value: localStorage.getItem(key) || '' });
      }
    }
  } catch (e) { /* Schätzung bleibt 0 */ }
  return out;
}
function renderSettings() {
  var settings = appSettings();
  var st = sliceState();
  var combo = getCombo(st, st.printer, st.material);
  var haConnected = typeof haConfigured === 'function' && haConfigured();
  var haCfg = typeof haConfig === 'function' ? haConfig() : {};
  var estimate = storageEstimate(localStorageEntries(), myFiles());
  var lastError = store.get('lastAppError', null);
  var routeLabels = { cloud: '☁ Cloud', ha: '🏠 Home Assistant',
    lan: '⌂ LAN' };
  var routeRows = settings.routeOrder.map(function (key, i) {
    return '<div class="ha-ace-row"><span><strong>' + (i + 1) +
      '. ' + routeLabels[key] + '</strong></span><span>' +
      '<button class="btn small" data-route-move="' + key +
      ':-1"' + (i === 0 ? ' disabled' : '') +
      ' aria-label="' + routeLabels[key] + ' nach oben">↑</button> ' +
      '<button class="btn small" data-route-move="' + key +
      ':1"' + (i === settings.routeOrder.length - 1
        ? ' disabled' : '') +
      ' aria-label="' + routeLabels[key] +
      ' nach unten">↓</button></span></div>';
  }).join('');

  app.innerHTML =
    '<header class="top"><div class="eyebrow">Einstellungen</div>' +
    '<h1>Einstellungen</h1>' +
    '<div class="sub">Alles wirkt sofort und bleibt auf diesem ' +
    'Handy gespeichert.</div></header>' +
    (typeof modeSwitchHtml === 'function' ? modeSwitchHtml() : '') +

    '<section class="printer-card"><h2>🎨 Darstellung</h2>' +
    themeSwitchHtml() +
    (typeof languageOptions === 'function'
      ? settingsSelect('set-language', t('settings.language'),
          languageOptions(), currentLanguageChoice()) +
        '<p class="small-note">' + t('settings.language.note') +
        ' ' + t('settings.language.manualNote') + '</p>'
      : '') +
    settingsToggle('set-thumbs',
      'Vorschaubilder in der Bibliothek anzeigen', settings.thumbs) +
    settingsSelect('set-view', 'Standard-Ansicht in der Bibliothek',
      [['list', 'Liste (Karten untereinander)'],
       ['grid', 'Raster (Karten nebeneinander)']], state.view) +
    '</section>' +

    '<section class="printer-card"><h2>🏠 Home Assistant</h2>' +
    '<p class="small-note">' + (haConnected
      ? '✓ Verbunden' +
        (haCfg.localUrl ? ' · zuhause: ' + esc(haCfg.localUrl) : '') +
        (haCfg.remoteUrl ? ' · fern: ' + esc(haCfg.remoteUrl) : '') +
        '. Token ist gespeichert und wird nie angezeigt.'
      : 'Noch nicht verbunden. Einrichtung mit Anleitung in der ' +
        'Home-Assistant-Ansicht.') + '</p>' +
    '<div class="actions">' +
    '<button class="btn" data-ha-goto="ha-connection">Adresse, ' +
    'Token &amp; Verbindungstest …</button>' +
    '<button class="btn" data-nav="#/einstellungen/diagnose">' +
    'Diagnose &amp; Entitäten …</button>' +
    (haConnected
      ? '<button class="btn danger" data-ha-goto="ha-connection">' +
        'Verbindung trennen …</button>' : '') +
    '</div></section>' +

    (typeof haNotifyHtml === 'function' ? haNotifyHtml() : '') +
    (typeof haSettingsDiagnoseHtml === 'function'
      ? haSettingsDiagnoseHtml() : '') +
    /* Server hat einen eigenen Reiter (#/server): hier nur
       Verweis-Karte, keine Schalter doppelt pflegen. */
    (typeof serverReferenceHtml === 'function'
      ? serverReferenceHtml()
      : '<section class="printer-card" id="server-reference">' +
        '<h2>🌐 Server</h2>' +
        '<p class="small-note">Der lokale Server hat einen ' +
        'eigenen Reiter im Seitenmenü – dort schaltest du ihn ' +
        'ein/aus und stellst PIN, Upload und Hotspot ein. ' +
        'Standardmäßig aus, PIN Pflicht.</p>' +
        '<div class="actions"><button class="btn primary" ' +
        'data-nav="#/server">Server öffnen …</button></div>' +
        '</section>') +
    (typeof printPathSectionHtml === 'function'
      ? '<section class="printer-card"><h2>🧭 Wie druckst du?</h2>' +
        printPathSectionHtml() +
        '<div class="actions"><button class="btn" ' +
        'id="restart-onboarding">Ersteinrichtung erneut ' +
        'starten</button></div>' +
        '<p class="small-note">Der Assistent führt Schritt für ' +
        'Schritt durch Sprache/Design, Drucker, Druckweg, ' +
        'Einrichtung und Server. Überspringen geht jederzeit, ' +
        'deine bisherigen Daten bleiben.</p></section>' : '') +

    '<section class="printer-card"><h2>🗂 Daten</h2>' +
    '<div class="info" style="margin-top:8px">' +
    '<div class="row"><span class="k">Speicher (Schätzung)</span>' +
    '<span class="v">ca. ' + fmtSize(estimate.totalBytes) +
    '</span></div>' +
    '<div class="row"><span class="k">davon Einstellungen/' +
    'Verlauf (localStorage)</span><span class="v">ca. ' +
    fmtSize(estimate.settingsBytes) + '</span></div>' +
    '<div class="row"><span class="k">davon importierte Dateien' +
    '</span><span class="v">ca. ' + fmtSize(estimate.importBytes) +
    ' (' + myFiles().length + ' Dateien)</span></div>' +
    '<div class="row"><span class="k">Druck-Verlauf</span>' +
    '<span class="v">' + printHistory().length +
    ' Einträge</span></div></div>' +
    '<p class="small-note">Schätzung aus den gespeicherten Daten ' +
    'dieser App, ohne zusätzliche Berechtigung. Die App selbst ' +
    'und ihre Engine kommen noch dazu.</p>' +
    '<div class="actions">' +
    '<button class="btn" data-nav="#/sicherung">Sicherung ' +
    'exportieren / importieren …</button>' +
    '<button class="btn danger" id="set-history-clear">' +
    'Verlauf löschen …</button></div></section>' +

    '<section class="printer-card" id="settings-about"><h2>ℹ Über die App</h2>' +
    '<p><img class="app-icon app-icon-big" src="icon.png" alt="DruckWerk-Symbol"></p>' +
    '<div class="info" style="margin-top:8px">' +
    '<div class="row"><span class="k">App</span>' +
    '<span class="v">DruckWerk</span></div>' +
    '<div class="row"><span class="k">Untertitel</span>' +
    '<span class="v">3D-Drucken, slicen und steuern</span></div>' +
    '<p class="small-note">DruckWerk ist die Weiterentwicklung ' +
    'von Druckarchiv. Paket und Daten bleiben gleich, ein Update ' +
    'über die alte Version behält Favoriten und Verbindungen.</p>' +
    '<div class="row"><span class="k">Version</span>' +
    '<span class="v">2.10.16 · Android 16 (API 36)</span></div>' +
    '<div class="row"><span class="k">Design</span>' +
    '<span class="v">' + ({ original: 'Original', hell: 'Hell',
      dunkel: 'Dunkel' }[currentTheme()] || currentTheme()) +
    '</span></div></div>' +
    (lastError
      ? '<p class="small-note"><strong>Letzter App-Fehler:</strong> ' +
        esc(fmtDateTime(lastError.ts)) + ' – ' +
        esc(lastError.message) + '</p>' +
        '<div class="actions">' +
        '<button class="btn" id="set-error-share">Fehlerbericht ' +
        'teilen</button>' +
        '<button class="btn" id="set-error-clear">Bericht ' +
        'löschen</button></div>'
      : '<p class="small-note">Kein Absturz-/Fehlerbericht ' +
        'vorhanden.</p>') +
    '<p class="small-note"><strong>Lizenzen:</strong> Der Slicer ' +
    'nutzt die OrcaSlicer-Engine (libslic3r, AGPL-3.0) mit ' +
    'Anycubic-Profilen. Der Quellcode der Engine steht unter der ' +
    'AGPL; diese App enthält kein Anycubic-Secret und keine ' +
    'fremden Zugangsdaten.</p>' +
    '<div class="actions"><button class="btn" ' +
    'data-ha-goto="ha-diag">Diagnose: Was Home Assistant liefert ' +
    '…</button>' +
    '<button class="btn" data-nav="#/handbuch">📖 Handbuch ' +
    'öffnen …</button></div>' +
    '<p class="local-note">Archiv und Einstellungen bleiben lokal ' +
    'auf diesem Handy</p></section>' +
    bottomNav('mehr');
  if (window.DWSettingsSimple) {
    window.DWSettingsSimple.enhance(app,
      typeof uiMode === 'function' ? uiMode() : 'normal');
  }
  bindCommon();
  if (typeof bindModeSwitch === 'function') bindModeSwitch();
  bindThemeSwitch();
  bindSettings();
  if (typeof bindHaNotify === 'function') bindHaNotify();
  if (typeof bindHaSettingsDiagnose === 'function') {
    bindHaSettingsDiagnose();
  }
  if ((location.hash || '').indexOf(
      '#/einstellungen/diagnose') === 0) {
    var diagEl = document.getElementById('settings-diagnose');
    if (diagEl && diagEl.scrollIntoView) diagEl.scrollIntoView();
  }
  if (typeof bindPrintPath === 'function') {
    bindPrintPath(renderSettings);
  }
}
function bindSettings() {
  var restartEl = document.getElementById('restart-onboarding');
  if (restartEl) {
    restartEl.addEventListener('click', function () {
      startOnboarding();
    });
  }
  var langEl = document.getElementById('set-language');
  if (langEl && typeof setLanguage === 'function') {
    langEl.addEventListener('change', function () {
      setLanguage(langEl.value); renderSettings();
    });
  }
  var on = function (id, event, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener(event, function () { fn(el); });
  };
  on('set-thumbs', 'change', function (el) {
    saveAppSettings({ thumbs: !!el.checked });
  });
  on('set-view', 'change', function (el) {
    state.view = el.value === 'grid' ? 'grid' : 'list';
    store.set('view', state.view);
  });
  var applyComboDefaults = function () {
    var st = sliceState();
    var combo = getCombo(st, st.printer, st.material);
    var settings = appSettings();
    combo.values.wall_loops = String(settings.slicer.walls);
    combo.values.sparse_infill_density =
      String(settings.slicer.infill);
    combo.values.brim_type = settings.slicer.brim
      ? 'outer_only' : 'no_brim';
    combo.pricePerKg = settings.slicer.pricePerKg || '';
    saveSliceState(st);
  };
  on('set-printer', 'change', function (el) {
    var st = sliceState();
    st.printer = el.value;
    saveSliceState(st);
    if (typeof haRememberChoice === 'function') {
      haRememberChoice(el.value, null, st.material);
    }
    renderSettings();
  });
  on('set-material', 'change', function (el) {
    var st = sliceState();
    st.material = el.value;
    saveSliceState(st);
    if (typeof haRememberChoice === 'function') {
      haRememberChoice(st.printer, null, el.value);
    }
    renderSettings();
  });
  on('set-layer', 'change', function (el) {
    var layer = parseFloat(el.value);
    saveAppSettings({ defaultLayerHeight: layer });
    var st = sliceState();
    Object.keys(st.combos).forEach(function (key) {
      st.combos[key].values.layer_height = String(layer);
    });
    saveSliceState(st);
  });
  on('set-ace', 'change', function (el) {
    var st = sliceState();
    getCombo(st, st.printer, st.material).aceSlot = el.value;
    saveSliceState(st);
    if (typeof haRememberChoice === 'function') {
      haRememberChoice(st.printer, el.value, st.material);
    }
  });
  app.querySelectorAll('[data-route-move]').forEach(function (el) {
    el.addEventListener('click', function () {
      var parts = el.getAttribute('data-route-move').split(':');
      var order = appSettings().routeOrder.slice();
      var i = order.indexOf(parts[0]);
      var j = i + Number(parts[1]);
      if (i < 0 || j < 0 || j >= order.length) return;
      order[i] = order[j];
      order[j] = parts[0];
      saveAppSettings({ routeOrder: order });
      renderSettings();
    });
  });
  on('set-walls', 'change', function (el) {
    saveAppSettings({ slicer: { walls: el.value } });
    applyComboDefaults();
    el.value = appSettings().slicer.walls;
  });
  on('set-infill', 'change', function (el) {
    saveAppSettings({ slicer: { infill: el.value } });
    applyComboDefaults();
    el.value = appSettings().slicer.infill;
  });
  on('set-price', 'change', function (el) {
    saveAppSettings({ slicer: {
      pricePerKg: el.value.replace(',', '.') } });
    applyComboDefaults();
  });
  on('set-brim', 'change', function (el) {
    saveAppSettings({ slicer: { brim: !!el.checked } });
    applyComboDefaults();
  });
  on('set-warnings', 'change', function (el) {
    saveAppSettings({ slicer: { showWarnings: !!el.checked } });
  });
  app.querySelectorAll('[data-ha-goto]').forEach(function (el) {
    el.addEventListener('click', function () {
      if (typeof gotoHaSection === 'function') {
        gotoHaSection(el.getAttribute('data-ha-goto'));
      } else {
        location.hash = '#/homeassistant';
      }
    });
  });
  on('set-history-clear', 'click', function () {
    showConfirm({
      title: 'Verlauf löschen?',
      bodyHtml: '<p>Alle ' + printHistory().length +
        ' Verlauf-Einträge werden gelöscht. Das lässt sich nicht ' +
        'rückgängig machen.</p>',
      confirmLabel: 'Ja, Verlauf löschen',
      danger: true,
      onConfirm: function () {
        DruckVerlauf.clear();
        renderSettings();
      }
    });
  });
  on('set-error-share', 'click', function () {
    var lastError = store.get('lastAppError', null);
    if (!lastError) return;
    var text = 'DruckWerk Fehlerbericht\nVersion 2.10.16 · ' +
      'Android 16\n' + fmtDateTime(lastError.ts) + '\n' +
      lastError.message +
      (lastError.source ? '\nQuelle: ' + lastError.source : '');
    if (window.Android && Android.shareText) {
      Android.shareText('druckarchiv-fehlerbericht.txt', text);
    } else {
      showInfo('Fehlerbericht', '<p>' + esc(text) + '</p>');
    }
  });
  on('set-error-clear', 'click', function () {
    store.set('lastAppError', null);
    renderSettings();
  });
}

/* ---------- Sicherung Export / Import ---------- */
var backupNotice = '';

function currentBackupData() {
  return {
    favFolders: Array.from(favFolders),
    favFiles: Array.from(favFiles),
    myFolders: myFolders(),
    myFiles: myFiles(),
    fileMeta: fileMetaMap(),
    filamentSpools: filamentSpools(),
    printHistory: printHistory(),
    sliceProfilesV15: store.get('sliceProfilesV15', null),
    customFilaments: store.get('customFilaments', []),
    favoriteFilaments: store.get('favoriteFilaments', []),
    findLinks: store.get('findLinks', []),
    appSettings: typeof appSettings === 'function'
      ? appSettings() : null,
    theme: currentTheme(),
    uiMode: typeof uiMode === 'function' ? uiMode() : 'einfach',
    sort: state.sort,
    view: state.view
  };
}

function renderBackup() {
  var summary = backupSummary(currentBackupData());
  var row = function (k, v) {
    return '<div class="row"><span class="k">' + k +
      '</span><span class="v">' + esc(v) + '</span></div>';
  };
  app.innerHTML =
    '<button class="back" id="back">‹ Mehr</button>' +
    '<header class="top"><div class="eyebrow">Sicherung</div>' +
    '<h1>Sicherung</h1>' +
    '<div class="sub">Eine Datei mit deinen Einstellungen und ' +
    'Metadaten – zum Aufbewahren oder für ein neues Handy.</div></header>' +
    (backupNotice
      ? '<div class="info notice-info"><div class="row"><span class="k">✓</span>' +
        '<span class="v">' + esc(backupNotice) + '</span></div></div>' : '') +
    '<section class="printer-card"><h2>Was in der Sicherung ist</h2>' +
    '<div class="info" style="margin-top:8px">' +
    row('Favoriten', summary.favFolders + ' Ordner, ' + summary.favFiles + ' Dateien') +
    row('Eigene Ordner / Dateien', summary.myFolders + ' Ordner, ' +
      summary.myFiles + ' Dateien (nur Metadaten)') +
    row('Tags & Notizen', summary.fileMeta + ' Einträge') +
    row('Slicer-Einstellungen', summary.slicerCombos + ' Kombinationen, ' +
      summary.slicerImports + '× „Mein Profil“') +
    row('Filament-Spulen', summary.filamentSpools) +
    row('Druck-Verlauf', summary.printHistory + ' Einträge') +
    row('Design', { original: 'Original', hell: 'Hell',
      dunkel: 'Dunkel' }[summary.theme] || summary.theme) +
    '</div>' +
    '<p class="small-note"><strong>Nicht</strong> in der Sicherung: ' +
    'die importierten Modelldateien selbst (zu groß) und keine ' +
    'Tokens, Passwörter oder Zugangsdaten – die werden ausdrücklich ' +
    'herausgefiltert. Fehlende Modelldateien zeigt die App nach dem ' +
    'Wiederherstellen ehrlich an.</p>' +
    '<div class="actions"><button class="btn primary" id="backup-export">' +
    'Sicherung teilen / speichern</button></div></section>' +
    '<section class="printer-card"><h2>Wiederherstellen</h2>' +
    '<p class="small-note">Sicherungsdatei auswählen. Vorher siehst du ' +
    'eine Zusammenfassung und bestätigst ausdrücklich, was ' +
    'überschrieben wird. Eigene Dateien werden zusammengeführt – ' +
    'es wird nichts gelöscht.</p>' +
    '<div class="actions"><button class="btn" id="backup-import">' +
    'Sicherungsdatei auswählen</button></div>' +
    '<div id="backup-result"></div></section>' +
    bottomNav('mehr');
  document.getElementById('back').addEventListener('click', function () {
    location.hash = '#/mehr';
  });
  bindCommon();
  document.getElementById('backup-export').addEventListener('click', function () {
    var backup = buildBackup(currentBackupData(), new Date().toISOString());
    var date = new Date().toISOString().slice(0, 10);
    var name = 'druckarchiv-sicherung-' + date + '.json';
    if (window.Android && Android.shareText) {
      Android.shareText(name, JSON.stringify(backup, null, 2));
    } else {
      showInfo('Sicherung', '<p>Teilen/Speichern ist in dieser ' +
        'Umgebung nicht verfügbar.</p>');
    }
  });
  document.getElementById('backup-import').addEventListener('click', function () {
    if (window.Android && Android.pickBackupFile) {
      Android.pickBackupFile();
    } else {
      showInfo('Sicherung', '<p>Dateiauswahl ist in dieser Umgebung ' +
        'nicht verfügbar.</p>');
    }
  });
}

function existingInternalNames() {
  var names = myFiles().map(function (f) { return f.internalName; });
  if (typeof window !== 'undefined' && window.Android &&
      Android.importedFileExists) {
    names = names.filter(function (n) { return Android.importedFileExists(n); });
  }
  return names;
}

function applyBackup(data) {
  var missing = missingImportedFiles(data, existingInternalNames());
  if (Array.isArray(data.favFolders)) {
    favFolders.clear();
    data.favFolders.forEach(function (k) { favFolders.add(k); });
  }
  if (Array.isArray(data.favFiles)) {
    favFiles.clear();
    data.favFiles.forEach(function (k) { favFiles.add(k); });
  }
  saveFavs();
  /* Eigene Ordner/Dateien zusammenführen statt löschen */
  if (Array.isArray(data.myFolders)) {
    var folderIds = {};
    myFolders().forEach(function (f) { folderIds[f.id] = 1; });
    saveMyFolders(myFolders().concat(data.myFolders.filter(function (f) {
      return f && f.id && !folderIds[f.id];
    })));
  }
  if (Array.isArray(data.myFiles)) {
    var existing = {};
    existingInternalNames().forEach(function (n) { existing[n] = 1; });
    var localById = {};
    myFiles().forEach(function (f) { localById[f.id] = f; });
    var merged = myFiles().slice();
    data.myFiles.forEach(function (f) {
      if (!f || !f.id || localById[f.id]) return;
      merged.push(Object.assign({}, f,
        { missing: !existing[f.internalName] }));
    });
    saveMyFiles(merged);
  }
  if (data.fileMeta && typeof data.fileMeta === 'object') {
    saveFileMetaMap(Object.assign({}, fileMetaMap(), data.fileMeta));
  }
  if (Array.isArray(data.filamentSpools)) saveFilamentSpools(data.filamentSpools);
  if (Array.isArray(data.printHistory)) savePrintHistory(data.printHistory);
  if (data.sliceProfilesV15) store.set('sliceProfilesV15', data.sliceProfilesV15);
  if (Array.isArray(data.customFilaments)) {
    store.set('customFilaments', data.customFilaments);
  }
  if (Array.isArray(data.favoriteFilaments)) {
    store.set('favoriteFilaments', data.favoriteFilaments);
  }
  if (Array.isArray(data.findLinks)) store.set('findLinks', data.findLinks);
  if (data.sort) { state.sort = data.sort; store.set('sort', data.sort); }
  if (data.view) { state.view = data.view; store.set('view', data.view); }
  if (data.theme) setTheme(data.theme);
  if (data.uiMode && typeof setUiMode === 'function') {
    setUiMode(data.uiMode);
  }
  if (data.appSettings && typeof saveAppSettings === 'function') {
    saveAppSettings(data.appSettings);
  }
  if (data.view) state.view = data.view;
  return missing;
}

if (typeof window !== 'undefined') {
  window.__backupPicked = function (name, text, error) {
    if (error) {
      showInfo('Sicherung', '<p>' + esc(error) + '</p>');
      return;
    }
    var result = parseBackup(text);
    if (result.error) {
      showInfo('Sicherung', '<p>' + esc(result.error) + '</p>');
      return;
    }
    var data = result.backup.data;
    var s = backupSummary(data);
    var missing = missingImportedFiles(data, existingInternalNames());
    var missingHtml = missing.length
      ? '<p class="warn">' + missing.length + ' importierte Datei(en) ' +
        'fehlen auf diesem Gerät und werden nur als Metadaten ' +
        'übernommen (erneut importieren nötig):<br>' +
        esc(missing.slice(0, 10).join(', ')) +
        (missing.length > 10 ? ' …' : '') + '</p>'
      : '<p>Alle importierten Dateien aus der Sicherung sind auf ' +
        'diesem Gerät vorhanden.</p>';
    showConfirm({
      title: 'Sicherung wiederherstellen?',
      bodyHtml: '<p>Datei: <strong>' + esc(name) + '</strong>' +
        (result.backup.exportedAt
          ? '<br>Erstellt: ' + esc(fmtDateTime(
              Date.parse(result.backup.exportedAt))) : '') + '</p>' +
        '<ul class="check">' +
        '<li>Favoriten: ' + s.favFolders + ' Ordner, ' + s.favFiles +
          ' Dateien <strong>(überschreibt die aktuellen)</strong></li>' +
        '<li>Eigene Ordner/Dateien: ' + s.myFolders + ' / ' + s.myFiles +
          ' (wird zusammengeführt, nichts gelöscht)</li>' +
        '<li>Tags &amp; Notizen: ' + s.fileMeta + ' Einträge</li>' +
        '<li>Slicer: ' + s.slicerCombos + ' Kombinationen, ' +
          s.slicerImports + '× „Mein Profil“ <strong>(überschreibt ' +
          'die aktuellen Einstellungen)</strong></li>' +
        '<li>Filament-Spulen: ' + s.filamentSpools +
          ' <strong>(überschreibt die aktuellen)</strong></li>' +
        '<li>Verlauf: ' + s.printHistory + ' Einträge ' +
          '<strong>(überschreibt den aktuellen)</strong></li>' +
        (s.theme ? '<li>Design: ' + esc({ original: 'Original',
          hell: 'Hell', dunkel: 'Dunkel' }[s.theme] || s.theme) +
          '</li>' : '') +
        '</ul>' + missingHtml,
      confirmLabel: 'Ja, wiederherstellen',
      onConfirm: function () {
        var stillMissing = applyBackup(data);
        backupNotice = 'Sicherung wiederhergestellt.' +
          (stillMissing.length
            ? ' ' + stillMissing.length + ' importierte Datei(en) fehlen ' +
              'noch auf diesem Gerät (in der Bibliothek markiert).'
            : '');
        libraryNotice = '';
        renderBackup();
      }
    });
  };
}
