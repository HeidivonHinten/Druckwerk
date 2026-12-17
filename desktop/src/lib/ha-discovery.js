'use strict';
/* HA-Discovery: config_entry / printer_id / device_id automatisch
   aus Home Assistant entdecken, statt sie manuell eintragen zu
   müssen. Quellen, in dieser Rangfolge:
   1. WebSocket-Registry (config_entries/get,
      config/device_registry/list, config/entity_registry/list)
      inkl. Beziehungen Entität -> Gerät -> Config-Eintrag und
      via_device_id (ACE-Zubehör gehört zum Drucker, ist aber
      nicht das Drucker-Gerät), soweit die HA-API es erlaubt –
      Fehler sind nur Hinweise, sie blockieren Status nie.
   2. /api/states: Attribute rekursiv, über die Entitäten-
      Registry dem richtigen Gerät/Drucker zugeordnet.
   3. /api/services: print_and_upload-/Start-Aktion, Felder mit
      Selektor-Optionen / default / example; Optionen werden per
      Label UND per bekanntem Wert (Registry/States) zugeordnet.
   Ausgewählter Drucker (z. B. Kobra S1 Combo) ist verbindlich:
   Kandidaten des anderen Druckers (Kobra 3 V2) erzeugen für ihn
   keine Mehrdeutigkeit; ein übriger Wert einer vollständigen
   Liste wird per Ausschluss zugeordnet, wenn der andere Wert
   nachweislich zum anderen Drucker gehört. Bleiben innerhalb
   des ausgewählten Druckers wirklich mehrere gleichwertige
   Kandidaten, gibt es Kandidaten mit verständlichem Namen für
   den Auswahl-Assistenten – geraten wird nie.
   uploaded_gcode_file ist keine Start-Angabe zum Eintragen:
   sie kommt aus der Upload-Antwort bzw. dem Dateinamen.
   device_id (HA-Geräteregistry) und printer_id (Anycubic) sind
   getrennte Werte und werden nie voneinander kopiert.
   Token: nur im Main-Prozess, nur im WS-Auth-Frame, nie in
   Ergebnis/Diagnose/Log. http nur im privaten Netz (wie ha.js). */
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { isPrivateHost } = require('./phone');
const haStatus = require('./ha-status');

const FIELDS = ['configEntry', 'printerId', 'deviceId'];
const FIELD_LABEL = { configEntry: 'config_entry',
  printerId: 'printer_id', deviceId: 'device_id' };
const PRINTER_LABEL = { 'kobra-s1': 'Kobra S1 Combo',
  'kobra-3': 'Kobra 3 V2', 'i3-mega-s': 'Anycubic i3 Mega S',
  anycubic: 'Anycubic-Drucker' };
const SENSITIVE = /(token|password|passwd|secret|api[_-]?key|credential|auth)/i;
const PLACEHOLDER = /^(x+|example|beispiel|your[_-].*|dein.*|placeholder|dummy|test|123456|abcdef|0+|none|null|unknown|unavailable|n\/a|-+)$/i;

const flat = s => String(s || '').toLowerCase()
  .replace(/[äöü]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue' }[c]))
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/* Drucker-Modell aus beliebigem Text (ID/Name/Modell/Label).
   des Nutzers S1 heißt „Mein S1“; „Mein Kobra 3“ ist dagegen
   sein Kobra 3 V2. Explizites S1 gewinnt gegen Mein Kobra 3. */
function modelKeyOfText(text) {
  const h = '_' + flat(text) + '_';
  /* Gerätename schlägt loses s1/k3 im Resttext. */
  if (/charlie_druck/.test(h) && !/charlies_s1/.test(h))
    return { key: 'kobra-3', label: 'Mein Kobra 3 (Kobra 3 V2)' };
  if (/charlies_s1/.test(h) && !/charlie_druck/.test(h))
    return { key: 'kobra-s1', label: 'Kobra S1 Combo' };
  if (/kobra_?s1|kobra_s1|s1_combo|ks1/.test(h) &&
      /(kobra|anycubic|s1_combo|ks1)/.test(h))
    return { key: 'kobra-s1',
      label: /combo/.test(h) ? 'Kobra S1 Combo' : 'Kobra S1' };
  if (/kobra_?3|kobra3|k3_v2/.test(h))
    return { key: 'kobra-3',
      label: /v2/.test(h) ? 'Kobra 3 V2' : 'Kobra 3' };
  if (/i3_mega|mega_s/.test(h))
    return { key: 'i3-mega-s', label: 'Anycubic i3 Mega S' };
  /* „Mein S1 Kamera“ / s1_betttemperatur /
     s1_aktueller_status und auch das bloße Service-Label „S1“:
     S1 als eigenes Wort ist der Kobra S1, auch ohne „Kobra“. */
  if (/_s1_/.test(h))
    return { key: 'kobra-s1',
      label: /(charlie|combo|kamera|camera|cloud)/.test(h)
        ? 'Kobra S1 Combo' : 'Kobra S1' };
  /* „Mein Kobra 3“ ohne S1 im Label = Kobra 3 V2. */
  if (/charlie_druck/.test(h))
    return { key: 'kobra-3', label: 'Mein Kobra 3 (Kobra 3 V2)' };
  if (/charlie/.test(h) && /(drucker|printer|print)/.test(h))
    return { key: 'kobra-s1', label: 'Mein S1' };
  return null;
}
/* Zubehör (ACE/Filament-Box/Trockner) ist nicht der Drucker:
   seine device_id darf nie als Drucker-device_id gelten.
   ACE heißt ausgeschrieben Anycubic Color Engine. */
function isAccessoryText(text) {
  const h = '_' + flat(text) + '_';
  return /ace(_|pro|2|box)|color_engine|filament_(box|dryer|trockner)|dryer|trockner|spool|ams(_|lite)/.test(h) &&
    !/kobra_s1_combo_$/.test(h);
}
function cleanValue(v) {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s.length > 200 || PLACEHOLDER.test(s)) return null;
  if (/^(unknown|unavailable)$/i.test(s)) return null;
  return s;
}
const cleanLabel = (v, fallback) => {
  const s = String(v || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  return s && !PLACEHOLDER.test(s) ? s : (fallback || '');
};

/* ---------- Services (/api/services) ---------- */
/* Formate: [{domain, services:{name:def}}] oder {domain:{name:def}} */
function normalizeServices(input) {
  const out = [];
  if (Array.isArray(input)) {
    for (const entry of input) {
      if (!entry || typeof entry !== 'object') continue;
      const domain = String(entry.domain || '');
      const svcs = entry.services || {};
      for (const [name, def] of Object.entries(svcs))
        out.push({ domain, name, def: def || {} });
    }
  } else if (input && typeof input === 'object') {
    for (const [domain, svcs] of Object.entries(input)) {
      if (!svcs || typeof svcs !== 'object') continue;
      for (const [name, def] of Object.entries(svcs))
        out.push({ domain, name, def: def || {} });
    }
  }
  return out;
}
/* Service-Beschreibung aus /api/services EXAKT genug erhalten:
   Feldname, required, Selector-Art + Selector-Konfiguration
   (Optionen mit ihrem echten Typ, multiple, number min/max/step),
   default/example mit Typ, Target-Arten. Früher ging das alles
   verloren (nur Selector-Name) – IDs wurden immer als String und
   optionale Default-Felder mitgesendet, HA antwortete mit 400.
   Keine Secrets: Default/Example sensibler Felder werden verworfen,
   Optionen sind die von HA selbst angebotenen Werte. */
function slimScalar(v) {
  return ['string', 'number', 'boolean'].includes(typeof v) &&
    !(typeof v === 'string' && v.length > 500) ? v : undefined;
}
function slimSelectorConfig(kind, cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const out = {};
  if (c.multiple !== undefined) out.multiple = !!c.multiple;
  if (c.mode !== undefined) out.mode = String(c.mode).slice(0, 30);
  for (const k of ['min', 'max', 'step'])
    if (Number.isFinite(Number(c[k])) && c[k] !== null &&
        c[k] !== undefined && c[k] !== '')
      out[k] = Number(c[k]);
  if (c.unit_of_measurement)
    out.unit_of_measurement =
      String(c.unit_of_measurement).slice(0, 20);
  if (Array.isArray(c.options))
    out.options = c.options.slice(0, 100).map(o => {
      if (o && typeof o === 'object')
        return { value: slimScalar(
            o.value !== undefined ? o.value : o.id),
          label: String(o.label || o.name || '').slice(0, 120) };
      return { value: slimScalar(o), label: '' };
    }).filter(o => o.value !== undefined && o.value !== '');
  for (const k of ['domain', 'integration', 'manufacturer',
      'model', 'device_class'])
    if (c[k] !== undefined)
      out[k] = Array.isArray(c[k])
        ? c[k].slice(0, 20).map(x => String(x).slice(0, 60))
        : String(c[k]).slice(0, 60);
  return out;
}
function slimFields(fieldsDef, depth = 0) {
  const out = [];
  if (!fieldsDef || typeof fieldsDef !== 'object' || depth > 3)
    return out;
  for (const [name, f] of Object.entries(fieldsDef)) {
    const fd = f && typeof f === 'object' ? f : {};
    /* Feld-Abschnitte (collapsed + verschachtelte fields):
       HA erwartet die inneren Felder flach in der Payload. */
    if (fd.fields && typeof fd.fields === 'object' &&
        !fd.selector) {
      out.push(...slimFields(fd.fields, depth + 1));
      continue;
    }
    const selObj = fd.selector && typeof fd.selector === 'object'
      ? fd.selector : {};
    const selector = Object.keys(selObj)[0] || '';
    const sensitive = SENSITIVE.test(name);
    const def = sensitive ? undefined : slimScalar(fd.default);
    const ex = sensitive ? undefined : slimScalar(fd.example);
    out.push({ name, required: !!fd.required, selector,
      selectorConfig: slimSelectorConfig(selector,
        selObj[selector]),
      ...(def !== undefined ? { default: def } : {}),
      ...(ex !== undefined ? { example: ex } : {}) });
  }
  return out;
}
/* 1.8.10, exakt hass-anycubic (Nino6689): Die Integration hat
   KEINE reine Start-/Upload-Aktion. print_local_file und
   change_print_* sind keine Start-Aktion – sie so zu deuten
   war die HA-400-Ursache: Start ging an print_local_file
   (filename) statt an print_and_upload_save_in_cloud
   (uploaded_gcode_file=file_id, slot_number als Liste).
   Wie Android gilt nur print_and_upload_* als Druck-Aktion;
   reine Aktionen nur bei eindeutigem Namen + Upload-Feld. */
function serviceKind(name) {
  const n = String(name || '');
  if (/^print_and_upload/i.test(n)) return 'print_and_upload';
  if (/^(upload|upload_gcode|gcode_upload)(_|$)/i.test(n) &&
      !/print/i.test(n)) return 'upload';
  if (/^(start_print|print_start|start)(_|$)/i.test(n) &&
      !/(pause|resume|cancel|stop|abort|local|change)/i.test(n))
    return 'start';
  return 'other';
}
function validStoredService(svc, kinds) {
  if (!svc || !svc.domain || !svc.name ||
      !Array.isArray(svc.fields)) return null;
  const kind = serviceKind(svc.name);
  if (!kinds.includes(kind)) return null;
  return { ...svc, kind };
}
function slimService(svc) {
  if (!svc) return null;
  if (svc.fields && Array.isArray(svc.fields) && svc.domain)
    /* Gespeicherter Stand: Art immer aus dem Namen neu
       bestimmen (alter falscher kind darf nicht weiterleben). */
    return { ...svc, kind: serviceKind(svc.name) };
  const def = svc.def || {};
  const target = def.target && typeof def.target === 'object'
    ? Object.keys(def.target) : [];
  return { domain: svc.domain, name: svc.name,
    fields: slimFields(def.fields), target,
    kind: serviceKind(svc.name),
    /* HA-Aktionen mit deklarierter Antwort dürfen mit
       ?return_response=true aufgerufen werden (uploaded_gcode_file
       aus der Antwort); ohne Deklaration kein Antwort-Lesen. */
    response: !!(def.response &&
      (def.response.optional || def.response.only ||
       def.response === true)) };
}
const UPLOADED_FIELD = /^(uploaded_gcode_file|uploaded_file|uploaded_filename|uploaded_gcode|gcode_file|print_file|start_file)$/;
/* printer_id ist eine reine positive Zahl (cv.positive_int).
   Die Registry-Kennung „<user_id>-<printer_id>“ oder eine
   gerundete Riesenzahl lehnt HA mit HTTP 400 ab – auch wenn
   das Feld optional ist. Darum: optionales printer_id bei
   print_and_upload_* gar nicht senden (device_id ist das
   Ziel), Pflicht-printer_id nur als reine Zahl. */
const isValidPrinterId = v =>
  /^[1-9]\d*$/.test(String(v === null || v === undefined
    ? '' : v).trim());
/* uploaded_gcode_file ist ein file-Selektor: HA erwartet die
   file_id aus POST /api/file_upload (32 Hex-Zeichen bzw.
   UUID), nie Dateiname/media-source://… (das wäre 400). */
const isHaFileId = v => {
  const t = String(v || '').trim();
  return /^[0-9a-f]{32}$/i.test(t) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(t);
};
/* Upload und Start getrennt finden: reine Upload-Aktion, reine
   Start-Aktion (Upload vorher getrennt) und kombinierte
   print_and_upload-Aktion sind drei verschiedene Dinge. */
function findPrinterServices(services) {
  const all = normalizeServices(services);
  const printerish = s =>
    /anycubic|kobra|printer|drucker/i.test(s.domain + ' ' + s.name);
  const fieldNames = s => slimFields((s.def || {}).fields)
    .map(f => flat(f.name));
  const sortAnycubic = list => list.sort((a, b) =>
    (/anycubic/i.test(b.domain) ? 1 : 0) -
    (/anycubic/i.test(a.domain) ? 1 : 0));
  /* print_and_upload_save_in_cloud vor _no_cloud_save,
     unabhängig von der Reihenfolge in /api/services. */
  const combined = sortAnycubic(all.filter(s =>
    /^print_and_upload/i.test(s.name))).sort((a, b) =>
    (/save_in_cloud/i.test(b.name) ? 1 : 0) -
    (/save_in_cloud/i.test(a.name) ? 1 : 0));
  const upload = sortAnycubic(all.filter(s =>
    printerish(s) && serviceKind(s.name) === 'upload' &&
    fieldNames(s).some(f => UPLOADED_FIELD.test(f) ||
      /^(file_name|filename|file_content|content|gcode|printer_id|device_id|config_entry|config_entry_id)$/.test(f))));
  /* Reine Start-Aktion nur mit uploaded_gcode_file-Feld:
     print_local_file (filename) und change_print_* fallen
     damit sicher heraus. */
  const start = sortAnycubic(all.filter(s =>
    printerish(s) && serviceKind(s.name) === 'start' &&
    fieldNames(s).some(f => UPLOADED_FIELD.test(f))));
  return { combined, upload, start };
}
function findPrintAndUploadServices(services) {
  const f = findPrinterServices(services);
  const list = f.combined.concat(f.start, f.upload);
  /* Kompatibilität: ohne kombinierte Aktion war früher nur die
     Start-Aktion der Fallback. */
  return f.combined.length ? list : f.start.concat(f.upload);
}
function serviceOptions(fieldDef) {
  const fd = fieldDef || {};
  let opts = null;
  const sel = fd.selector && typeof fd.selector === 'object'
    ? fd.selector : {};
  for (const kind of Object.values(sel)) {
    if (kind && Array.isArray(kind.options)) { opts = kind.options; break; }
  }
  if (!opts && Array.isArray(fd.options)) opts = fd.options;
  if (!opts) return [];
  return opts.map(o => {
    if (o && typeof o === 'object')
      return { value: cleanValue(o.value !== undefined ? o.value : o.id),
        rawValue: slimScalar(o.value !== undefined ? o.value : o.id),
        /* Kein Label = kein Name; die rohe ID ist kein
           verständlicher Kandidatenname. */
        label: String(o.label || o.name || '') };
    return { value: cleanValue(o), rawValue: slimScalar(o), label: '' };
  }).filter(o => o.value);
}
const FIELD_BY_NAME = name => {
  const n = flat(name);
  if (/^(config_entry|config_entry_id|entry_id)$/.test(n))
    return 'configEntry';
  if (/^(printer_id|anycubic_printer_id)$/.test(n)) return 'printerId';
  if (n === 'device_id') return 'deviceId';
  return null;
};

/* ---------- Kandidaten sammeln + auflösen ---------- */
function discoverFromData(input = {}) {
  const states = Array.isArray(input.states) ? input.states : [];
  const reg = input.registries || {};
  const configEntries = Array.isArray(reg.configEntries)
    ? reg.configEntries : [];
  const devices = Array.isArray(reg.devices) ? reg.devices : [];
  const regEntities = Array.isArray(reg.entities) ? reg.entities : [];
  const notes = [...(input.notes || [])];
  const selectedKey = cleanValue(input.selectedPrinterKey) &&
    /^[a-z0-9-]{1,40}$/.test(input.selectedPrinterKey)
    ? input.selectedPrinterKey : null;
  const selectedLabel = cleanLabel(input.selectedPrinterLabel,
    PRINTER_LABEL[selectedKey] || '');

  const printers = new Map(); /* key -> {key,label,cands:{field:[]}} */
  const generic = { configEntry: [], printerId: [], deviceId: [] };
  const ensure = (key, label) => {
    if (!printers.has(key))
      printers.set(key, { key, label: label || PRINTER_LABEL[key] || key,
        cands: { configEntry: [], printerId: [], deviceId: [] },
        genericCands: { configEntry: [], printerId: [], deviceId: [] } });
    const p = printers.get(key);
    if (label && /Combo|V2/.test(label)) p.label = label;
    return p;
  };
  if (selectedKey) ensure(selectedKey, selectedLabel);
  /* meta: {display: verständlicher Name, completeSet: Quelle ist
     eine vollständige Liste (Ausschluss-Logik erlaubt)} */
  const add = (key, label, field, value, source, prio, meta = {}) => {
    const v = cleanValue(value);
    if (!v || !FIELDS.includes(field)) return;
    const list = key ? ensure(key, label).cands[field] : generic[field];
    const cand = { value: v, source, prio,
      display: cleanLabel(meta.display,
        key ? (label || PRINTER_LABEL[key] || key) : ''),
      completeSet: meta.completeSet || null };
    const old = list.find(c => c.value === v && c.source === source);
    if (old) {
      if (!old.completeSet && cand.completeSet)
        old.completeSet = cand.completeSet;
      if ((!old.display || old.display === cand.value) && cand.display)
        old.display = cand.display;
      return;
    }
    list.push(cand);
  };
  const noteFor = (key, msg) => {
    /* Andere Drucker erzeugen keine Mehrdeutigkeit für den
       ausgewählten Drucker (Nutzer: S1 ausgewählt, K3 egal). */
    if (selectedKey && key && key !== selectedKey) return;
    if (!notes.includes(msg)) notes.push(msg);
  };

  /* Registry-Beziehungen zuerst aufbauen. */
  const deviceById = new Map(devices.filter(d => d && d.id)
    .map(d => [String(d.id), d]));
  const entryById = new Map(configEntries.filter(e => e && e.entry_id)
    .map(e => [String(e.entry_id), e]));
  const regEntityById = new Map(regEntities
    .filter(e => e && e.entity_id).map(e => [String(e.entity_id), e]));
  const entitiesByDevice = new Map();
  for (const e of regEntities) {
    if (!e.device_id) continue;
    const list = entitiesByDevice.get(String(e.device_id)) || [];
    list.push(e); entitiesByDevice.set(String(e.device_id), list);
  }
  const deviceText = d => [d.name_by_user, d.name, d.model,
    d.manufacturer].filter(Boolean).join(' ');
  const deviceInfo = new Map(); /* id -> {key,label,accessory,anycubic,score,display} */
  const infoOfDevice = (d, depth = 0) => {
    if (!d || !d.id) return null;
    const id = String(d.id);
    if (deviceInfo.has(id)) return deviceInfo.get(id);
    const text = deviceText(d);
    const m = modelKeyOfText(text);
    const identAccessory = Array.isArray(d.identifiers) &&
      d.identifiers.some(i => Array.isArray(i) &&
        /(ace|color_engine|filament)/i.test(String(i[0])));
    let accessory = identAccessory || isAccessoryText(
      [d.name_by_user, d.name, d.model].filter(Boolean).join(' '));
    const anycubic = /anycubic|kobra/i.test(text) ||
      (Array.isArray(d.identifiers) && d.identifiers.some(
        i => Array.isArray(i) && /anycubic/i.test(String(i[0]))));
    let key = m && m.key, label = m && m.label;
    if (!key && d.via_device_id && depth < 3) {
      const parent = infoOfDevice(
        deviceById.get(String(d.via_device_id)), depth + 1);
      if (parent) {
        key = parent.key; label = parent.label;
        /* Untergerät ohne eigenes Drucker-Modell (ACE & Co.
           hängt per via_device_id am Drucker): gehört zum
           Drucker (config_entry), ist aber nie selbst der
           Drucker – keine device_id-/printer_id-Kandidatur. */
        if (key) accessory = true;
      }
    }
    const ents = entitiesByDevice.get(id) || [];
    let score = 0;
    if (m) score += 3;
    if (d.name_by_user && modelKeyOfText(d.name_by_user)) score += 2;
    if (Array.isArray(d.identifiers) && d.identifiers.some(
        i => Array.isArray(i) && /anycubic/i.test(String(i[0]))))
      score += 2;
    if (ents.some(e => /^camera\./.test(e.entity_id || ''))) score += 2;
    if (ents.some(e => /^(button|switch)\./.test(e.entity_id || '') &&
        /(start|print|druck)/i.test(e.entity_id))) score += 1;
    if (ents.length) score += 1;
    const info = { key, label, accessory, anycubic, score,
      display: cleanLabel(d.name_by_user || d.name || d.model,
        label || 'Anycubic-Gerät') };
    deviceInfo.set(id, info);
    return info;
  };
  for (const d of devices) {
    const info = infoOfDevice(d);
    if (info && info.key) ensure(info.key, info.label);
  }

  /* Drucker-Universum: Modelle aus States/Einträgen/Auswahl. */
  const stateModel = s => {
    const a = s.attributes || {};
    return modelKeyOfText([a.model, a.printer_model, a.device_name,
      a.printer_name, a.friendly_name].filter(Boolean).join(' '));
  };
  for (const s of states) {
    const n = haStatus.normEntity(s);
    if (!n) continue;
    const pk = haStatus.printerKeyOf(n);
    if (pk && pk.specific) ensure(pk.key, pk.label);
    else { const m = stateModel(s); if (m) ensure(m.key, m.label); }
    const re = regEntityById.get(n.id);
    if (re && re.device_id) {
      const info = infoOfDevice(deviceById.get(String(re.device_id)));
      if (info && info.key) ensure(info.key, info.label);
    }
  }
  for (const e of configEntries) {
    const m = modelKeyOfText(e.title || '');
    if (m) ensure(m.key, m.label);
  }

  /* 1) Registry: Config-Einträge (nur Anycubic/Kobra). */
  for (const e of configEntries) {
    if (!/anycubic|kobra/i.test(
        String(e.domain || '') + ' ' + String(e.title || ''))) continue;
    const m = modelKeyOfText(e.title || '');
    add(m && m.key, m && m.label, 'configEntry', e.entry_id,
      'Registry: config_entries/get', 85,
      { display: cleanLabel(e.title, m && m.label),
        completeSet: 'config-entries' });
  }
  /* 2) Registry: Geräte. id = HA-device_id; identifiers der
        Anycubic-Integration tragen die printer_id (getrennt!).
        ACE/Zubehör: kein device_id-/printer_id-Kandidat, aber
        sein config_entry gehört zum Drucker. Geräte ohne Modell
        im Namen werden generisch gesammelt (Ausschluss/Assistent)
        statt geraten. */
  for (const d of devices) {
    const info = infoOfDevice(d);
    if (!info || (!info.key && !info.anycubic)) continue;
    const key = info.key, label = info.label;
    if (!info.accessory)
      add(key, label, 'deviceId', d.id,
        'Registry: Geräteregistry (' + info.display + ')',
        key ? 88 + Math.min(info.score, 9) : 88,
        { display: info.display, completeSet: 'device-registry' });
    for (const ce of d.config_entries || [])
      add(key, label, 'configEntry', ce,
        'Registry: Geräteregistry (' + info.display + ')', 90,
        { display: info.display, completeSet: 'device-registry' });
    if (info.accessory) continue;
    for (const ident of d.identifiers || []) {
      if (!Array.isArray(ident) ||
          !/anycubic/i.test(String(ident[0])) ||
          /(ace|color_engine|filament)/i.test(String(ident[0])))
        continue;
      const v = cleanValue(ident[1]);
      if (v && v !== cleanValue(d.id))
        add(key, label, 'printerId', v,
          'Registry: Geräte-Identifier (' + info.display + ')', 80,
          { display: info.display, completeSet: 'device-registry' });
    }
  }
  /* 3) Registry: Entitäten (platform anycubic). Entitäten
        desselben Geräts gehören zu diesem Gerät: die
        Registry-Beziehung entity -> device_id schlägt den
        Entitätsnamen (ein umbenannter Sensor am K3-Gerät darf
        keine K3-device_id als S1-Kandidat erzeugen). Erst ohne
        Geräte-Modell zählen entity_id/Name, dann der
        config_entry-Titel. ACE-Entitäten liefern keine
        Drucker-device_id. */
  for (const e of regEntities) {
    if (!/anycubic|kobra/i.test(String(e.platform || '') + ' ' +
        String(e.entity_id || ''))) continue;
    const dev = e.device_id
      ? deviceById.get(String(e.device_id)) : null;
    const info = dev ? infoOfDevice(dev) : null;
    const m = modelKeyOfText(
      String(e.entity_id || '') + ' ' +
      String(e.name || e.original_name || ''));
    const entryTitle = e.config_entry_id &&
      entryById.get(String(e.config_entry_id));
    const em = entryTitle && modelKeyOfText(entryTitle.title || '');
    const key = (info && info.key) || (m && m.key) ||
      (em && em.key) || null;
    const label = (info && info.key && info.label) ||
      (m && m.label) || (em && em.label);
    const display = cleanLabel(
      (info && info.display) || e.name || e.original_name ||
      e.entity_id, label);
    const accessory = (info && info.accessory) ||
      isAccessoryText(String(e.entity_id || '') + ' ' +
        String(e.name || e.original_name || ''));
    if (!accessory)
      add(key, label, 'deviceId', e.device_id,
        'Registry: Entitäten-Registry (' + e.entity_id + ')',
        info && !info.accessory ? 92 : 88,
        { display, completeSet: 'entity-registry' });
    add(key, label, 'configEntry', e.config_entry_id,
      'Registry: Entitäten-Registry (' + e.entity_id + ')', 90,
      { display, completeSet: 'entity-registry' });
  }

  /* 4) States: Attribute rekursiv. Zuordnung über Modell/Name,
        sonst über Entitäten-Registry (entity_id -> Gerät).
        Verschachtelte Drucker-Objekte (Name/Modell + id) werden
        ihrem eigenen Drucker zugeordnet, nicht der Entität. */
  const walkAttrs = (obj, key, label, entityId, path, depth, display) => {
    if (!obj || typeof obj !== 'object' || depth > 5) return;
    let objKey = key, objLabel = label, objDisplay = display;
    const nameText = [obj.model, obj.printer_model, obj.printer_name,
      obj.device_name, obj.name, obj.friendly_name]
      .filter(v => typeof v === 'string').join(' ');
    const om = nameText && modelKeyOfText(nameText);
    if (om && depth > 0) {
      objKey = om.key; objLabel = om.label;
      objDisplay = cleanLabel(obj.printer_name || obj.device_name ||
        obj.name || obj.friendly_name, om.label);
    }
    for (const [rawK, v] of Object.entries(obj)) {
      if (SENSITIVE.test(rawK)) continue;
      const k = flat(rawK);
      const here = path ? path + '.' + rawK : rawK;
      let field = FIELD_BY_NAME(k);
      if (!field && (k === 'id' || k === 'entry_id')) {
        const parent = flat(path.split('.').pop() || '');
        if (parent === 'printer' || om) field = 'printerId';
        else if (parent === 'device') field = 'deviceId';
        else if (parent === 'config_entry') field = 'configEntry';
        if (k === 'entry_id' && parent === 'config_entry')
          field = 'configEntry';
      }
      if (field && (typeof v === 'string' || typeof v === 'number'))
        add(objKey, objLabel, field, v,
          'Entität ' + entityId + ', Attribut ' + here, 80,
          { display: objDisplay });
      else if (Array.isArray(v)) {
        for (const item of v)
          if (item && typeof item === 'object')
            walkAttrs(item, objKey, objLabel, entityId, here,
              depth + 1, objDisplay);
      } else if (v && typeof v === 'object')
        walkAttrs(v, objKey, objLabel, entityId, here, depth + 1,
          objDisplay);
    }
  };
  for (const s of states) {
    const n = haStatus.normEntity(s);
    if (!n) continue;
    const pk = haStatus.printerKeyOf(n);
    let key = pk && pk.specific ? pk.key : null;
    let label = pk && pk.label;
    if (!key) {
      const m = stateModel(s);
      if (m) { key = m.key; label = m.label; }
    }
    const re = regEntityById.get(n.id);
    const dev = re && re.device_id
      ? deviceById.get(String(re.device_id)) : null;
    const info = dev ? infoOfDevice(dev) : null;
    /* Registry-Gerät schlägt Entitätsname: Attribute einer
       Entität gehören zum Drucker ihres Geräts, auch wenn der
       Name (umbenannt/ACE) nach einem anderen Drucker klingt. */
    if (info && info.key) { key = info.key; label = info.label; }
    if (!key && re) {
      const m = modelKeyOfText(String(re.entity_id || '') + ' ' +
        String(re.name || re.original_name || ''));
      if (m) { key = m.key; label = m.label; }
    }
    if (!key && !pk &&
        !/anycubic|kobra/i.test(n.id + ' ' + n.name) && !re) {
      /* Fremde Entität: nur weiter, wenn Attribute Drucker-IDs
         tragen (sonst z. B. device_id eines Lichts übernehmen). */
      const probe = JSON.stringify(s.attributes || {});
      if (!/config_entry|printer_id/i.test(probe)) continue;
    }
    const accessory = (info && info.accessory) ||
      isAccessoryText(n.id + ' ' + n.name);
    const attrs = { ...(s.attributes || {}) };
    if (accessory) {
      /* ACE-Entität: printer_id/config_entry gehören zum
         Drucker, device_id wäre das ACE-Gerät – weglassen. */
      delete attrs.device_id;
      if (attrs.device && typeof attrs.device === 'object')
        delete attrs.device;
    }
    walkAttrs(attrs, key, label, n.id, '', 0,
      cleanLabel((info && info.display) || n.name, label));
  }

  /* Bekannte Werte je Feld -> Drucker (für Service-Optionen ohne
     Modell im Label: Wert selbst identifiziert den Drucker). */
  const knownValueKey = { configEntry: new Map(),
    printerId: new Map(), deviceId: new Map() };
  for (const p of printers.values())
    for (const field of FIELDS)
      for (const c of p.cands[field])
        if (!knownValueKey[field].has(c.value))
          knownValueKey[field].set(c.value, p.key);

  /* 5) Services: Optionen/default/example. Option wird über
        Label-Modell, sonst über bekannten Wert zugeordnet;
        sonst generisch (vollständige Liste -> Ausschluss). */
  const foundServices = findPrinterServices(input.services);
  const uploadServices = foundServices.combined
    .concat(foundServices.start, foundServices.upload);
  /* Getrennt: reine Start-Aktion schlägt kombinierte
     print_and_upload-Aktion (Upload vorher eigener Schritt);
     kombinierte bleibt Fallback, wenn es keine reine gibt. */
  const startService = foundServices.start.length
    ? slimService(foundServices.start[0]) : null;
  const combinedService = foundServices.combined.length
    ? slimService(foundServices.combined[0]) : null;
  const uploadService = foundServices.upload.length
    ? slimService(foundServices.upload[0]) : null;
  const service = startService || combinedService || uploadService;
  for (const [list, label] of [[foundServices.start, 'Start'],
      [foundServices.combined, 'print_and_upload'],
      [foundServices.upload, 'Upload']])
    if (list.length > 1)
      notes.push('Mehrere ' + label + '-Aktionen gefunden (' +
        list.map(x => x.domain + '.' + x.name).join(', ') +
        '); verwendet wird ' + list[0].domain + '.' +
        list[0].name + '.');
  for (const svc of uploadServices) {
    const svcModel = modelKeyOfText(svc.name);
    for (const [fname, fdef] of Object.entries(svc.def.fields || {})) {
      const field = FIELD_BY_NAME(fname);
      if (!field) continue;
      for (const opt of serviceOptions(fdef)) {
        /* ACE/Zubehör-Option ist kein Drucker-Kandidat. */
        if (field !== 'configEntry' && isAccessoryText(opt.label))
          continue;
        const m = modelKeyOfText(opt.label) || svcModel;
        const knownKey = knownValueKey[field].get(opt.value);
        const key = (m && m.key) || knownKey || null;
        const label = (m && m.label) ||
          (knownKey && printers.get(knownKey) &&
            printers.get(knownKey).label);
        add(key, label, field, opt.value,
          'Aktion ' + svc.domain + '.' + svc.name +
          ', Feld ' + fname + ' (Auswahloption)', 70,
          { display: cleanLabel(opt.label, label),
            completeSet: 'service-options' });
      }
      const scalar = v => (typeof v === 'string' ||
        typeof v === 'number') ? v : null;
      const def = scalar((fdef || {}).default);
      if (def !== null)
        add(svcModel && svcModel.key, svcModel && svcModel.label,
          field, def, 'Aktion ' + svc.domain + '.' + svc.name +
          ', Feld ' + fname + ' (Standardwert)', 60,
          { display: svcModel && svcModel.label });
      const ex = scalar((fdef || {}).example);
      if (ex !== null)
        add(svcModel && svcModel.key, svcModel && svcModel.label,
          field, ex, 'Aktion ' + svc.domain + '.' + svc.name +
          ', Feld ' + fname + ' (Beispielwert)', 40,
          { display: svcModel && svcModel.label });
    }
  }

  /* Generische Kandidaten zuordnen:
     - Werte, die nachweislich zu einem Drucker gehören, sind
       für die anderen keine Kandidaten mehr.
     - config_entry: ein einziger Wert gilt für alle Drucker.
     - printer_id/device_id: bleibt aus einer vollständigen
       Liste genau ein Wert für genau einen Drucker ohne Wert
       übrig (z. B. K3-Wert bekannt, S1 ausgewählt), ist das
       per Ausschluss eindeutig – kein Raten.
     - Sonst: Kandidaten mit Namen für den Auswahl-Assistenten
       des betroffenen (ausgewählten) Druckers speichern. */
  const keys = [...printers.keys()];
  if (!keys.length && FIELDS.some(f => generic[f].length)) {
    ensure('anycubic', 'Anycubic-Drucker');
    keys.push('anycubic');
  }
  for (const field of FIELDS) {
    let list = generic[field];
    if (!list.length || !keys.length) continue;
    const known = knownValueKey[field];
    const knownValues = [...known.keys()];
    list = list.filter(c => !known.has(c.value));
    if (!list.length) {
      /* config_entry darf geteilt sein: einziger bekannter Wert
         gilt auch für den ausgewählten Drucker ohne Wert. */
      if (field === 'configEntry' && knownValues.length === 1)
        for (const k of keys)
          if (!printers.get(k).cands[field].length)
            printers.get(k).cands[field].push({
              value: knownValues[0], prio: 75,
              display: printers.get(k).label, completeSet: null,
              source: 'Registry/Aktion (ein config_entry für ' +
                'alle Drucker, auch ' + printers.get(k).label + ')' });
      continue;
    }
    const distinct = [...new Set(list.map(c => c.value))];
    const lacking = keys.filter(k =>
      !printers.get(k).cands[field].length);
    if (keys.length === 1) {
      printers.get(keys[0]).cands[field].push(...list);
    } else if (field === 'configEntry' && distinct.length === 1) {
      for (const k of keys)
        printers.get(k).cands[field].push(...list.map(c =>
          ({ ...c, source: c.source +
            ' (ein Eintrag für alle Drucker)' })));
    } else if (distinct.length === 1 && lacking.length === 1 &&
        list.some(c => c.completeSet)) {
      const target = printers.get(lacking[0]);
      const others = keys.filter(k => k !== lacking[0])
        .map(k => printers.get(k).label).join(', ');
      target.cands[field].push(...list.map(c => ({ ...c,
        prio: Math.max(c.prio, 75),
        display: target.label,
        source: c.source + ' (per Ausschluss für ' + target.label +
          ': übriger Wert der vollständigen Liste, ' +
          (others || 'anderer Drucker') + ' ist bereits zugeordnet)' })));
    } else {
      const targets = lacking.length ? lacking : keys;
      for (const k of targets)
        printers.get(k).genericCands[field].push(...list);
      const focus = selectedKey && targets.includes(selectedKey)
        ? selectedKey : (!selectedKey ? targets[0] : null);
      if (focus)
        noteFor(focus, FIELD_LABEL[field] + ' gefunden, aber ohne ' +
          'Modell im Namen bei ' + keys.length + ' Druckern nicht ' +
          'eindeutig zugeordnet – nicht geraten. Bitte im ' +
          'Auswahl-Assistenten für ' + printers.get(focus).label +
          ' wählen (Auswahl wird gespeichert).');
    }
  }

  /* Auflösen: höchste Priorität gewinnt; Gleichstand mit
     verschiedenen Werten = Kandidaten für den Assistenten. */
  /* Kandidatenname = verständlicher Geräte-/Druckername
     (z. B. „Mein S1“, „Mein Kobra 3“), nie die rohe ID
     und möglichst nicht nur das generische Modell. Dafür darf
     auch eine schwächere Quelle den Namen liefern, während
     die stärkste Quelle als Herkunft stehen bleibt. */
  const GENERIC_LABEL = /^(Kobra S1( Combo)?|Kobra 3( V2)?|Anycubic( i3 Mega S|-Drucker|-Gerät)?|Möglichkeit)$/;
  const candOut = cands => {
    const byValue = new Map();
    for (const c of cands) {
      if (!byValue.has(c.value)) byValue.set(c.value, []);
      byValue.get(c.value).push(c);
    }
    const rows = [...byValue.entries()].map(([value, list]) => {
      const strongest = [...list].sort((a, b) => b.prio - a.prio)[0];
      const named = list.filter(c => c.display &&
        c.display !== value && !GENERIC_LABEL.test(c.display))
        .sort((a, b) => b.prio - a.prio)[0];
      const generic = list.filter(c => c.display &&
        c.display !== value).sort((a, b) => b.prio - a.prio)[0];
      return { value, prio: strongest.prio,
        label: cleanLabel((named || generic || {}).display,
          'Möglichkeit'),
        source: strongest.source };
    }).sort((a, b) => b.prio - a.prio);
    const counts = {};
    for (const r of rows) counts[r.label] = (counts[r.label] || 0) + 1;
    return rows.map((r, i) => {
      let label = r.label === 'Möglichkeit'
        ? 'Möglichkeit ' + (i + 1) : r.label;
      if (counts[r.label] > 1) {
        const detail = /\(([^)]+)\)/.exec(r.source || '');
        if (detail && !label.includes(detail[1]))
          label += ' (' + detail[1] + ')';
      }
      return { value: r.value, label, source: r.source };
    });
  };
  const outPrinters = {};
  for (const p of printers.values()) {
    const entry = { key: p.key, label: p.label,
      configEntry: null, printerId: null, deviceId: null,
      sources: {}, ambiguous: {}, candidates: {} };
    for (const field of FIELDS) {
      const cands = p.cands[field];
      if (!cands.length) {
        const gen = p.genericCands[field];
        if (gen.length) {
          entry.candidates[field] = candOut(gen);
          entry.ambiguous[field] =
            entry.candidates[field].map(c => c.value);
        }
        continue;
      }
      const top = Math.max(...cands.map(c => c.prio));
      const best = cands.filter(c => c.prio === top);
      let values = [...new Set(best.map(c => c.value))];
      /* Mehrdeutig oben, aber eine schwächere Quelle nennt
         eindeutig einen der Werte: bestätigt, nicht geraten. */
      let corroborated = null;
      if (values.length > 1) {
        const lower = cands.filter(c => c.prio < top &&
          values.includes(c.value));
        const lowerValues = [...new Set(lower.map(c => c.value))];
        if (lowerValues.length === 1) {
          corroborated = lower.find(c => c.value === lowerValues[0]);
          values = lowerValues;
        }
      }
      if (values.length === 1) {
        entry[field] = values[0];
        entry.sources[field] = corroborated
          ? corroborated.source + ' (bestätigt Registry-Auswahl)'
          : best.find(c => c.value === values[0]).source;
      } else {
        entry.candidates[field] = candOut(
          cands.filter(c => values.includes(c.value)));
        entry.ambiguous[field] = values;
        noteFor(p.key, p.label + ': ' + FIELD_LABEL[field] +
          ' hat mehrere gleichwertige Kandidaten – nicht geraten. ' +
          'Bitte im Auswahl-Assistenten für ' + p.label +
          ' wählen (Auswahl wird gespeichert).');
      }
    }
    if (entry.deviceId && entry.printerId &&
        entry.deviceId === entry.printerId) {
      entry.ambiguous.deviceId = [entry.deviceId];
      entry.candidates.deviceId = [{ value: entry.deviceId,
        label: p.label,
        source: 'wäre gleich printer_id – wird nicht kopiert' }];
      noteFor(p.key, p.label + ': device_id wäre gleich ' +
        'printer_id – das wird nicht kopiert; device_id bitte ' +
        'im Auswahl-Assistenten/manuell prüfen.');
      entry.deviceId = null;
      delete entry.sources.deviceId;
    }
    outPrinters[p.key] = entry;
  }
  if (!service)
    notes.push('Keine print_and_upload-/Start-Aktion in Home ' +
      'Assistant gefunden – Start läuft weiter über die ' +
      'Button-Entität.');
  return { printers: outPrinters, service, startService,
    combinedService, uploadService, notes,
    selectedPrinterKey: selectedKey,
    checkedAt: new Date().toISOString() };
}

/* ---------- Speichern (Settings, keine Secrets) ---------- */
function sanitizeCandidates(candidates) {
  const out = {};
  for (const field of FIELDS) {
    const list = candidates && Array.isArray(candidates[field])
      ? candidates[field] : [];
    const seen = new Set(), rows = [];
    for (const c of list) {
      const value = cleanValue(c && c.value);
      if (!value || seen.has(value)) continue;
      seen.add(value);
      rows.push({ value,
        label: cleanLabel(c.label, 'Möglichkeit'),
        source: String(c.source || '').slice(0, 200) });
      if (rows.length >= 12) break;
    }
    if (rows.length) out[field] = rows;
  }
  return out;
}
function sanitizeChoice(choice) {
  const out = {};
  for (const field of FIELDS) {
    const v = cleanValue(choice && choice[field]);
    if (v) out[field] = v;
  }
  return out;
}
/* Controls: liefert eine Runde keine Heiz-/Kamera-Entitäten
   (z. B. Registry weg), bleibt der letzte bekannte Stand je
   Drucker statt leer – sonst funktioniert Vorheizen für den
   Kobra 3 plötzlich gar nicht mehr. Neue Werte gewinnen. */
/* Alt-Stand bereinigen: falsche gespeicherte Zuordnungen
   (Ziel- statt Ist-Entität, Entität des anderen Druckers
   charlies_s1 vs. charlie_druck, unavailable-Kamera trotz
   verfügbarer Cloud-Kamera) verwerfen statt weiterleben
   lassen. Neue Erkennung füllt die Rolle dann neu. */
function sanitizeControl(key, c) {
  if (!c || typeof c !== 'object') return c;
  const out = { ...c, heat: { ...(c.heat || {}) },
    cameras: [...(c.cameras || [])],
    aceSlots: [...(c.aceSlots || [])] };
  const otherPrinter = entity => {
    const m = modelKeyOfText(String(entity || ''));
    return !!(m && m.key !== key);
  };
  const isTarget = entity =>
    /^(number|input_number)\./.test(String(entity || '')) ||
    /(einstellen|target|soll|ziel|set_bed|set_nozzle)/.test(
      flat(entity));
  out.cameras = out.cameras.filter(x =>
    x && x.entity && !otherPrinter(x.entity));
  out.aceSlots = out.aceSlots.filter(x =>
    x && x.entity && !otherPrinter(x.entity));
  if (out.camera && otherPrinter(out.camera)) out.camera = null;
  const camState = entity => {
    const hit = out.cameras.find(x => x.entity === entity);
    return hit ? String(hit.state || '') : '';
  };
  const available = out.cameras
    .filter(x => !/^(unavailable|unknown)$/i.test(
      String(x.state || '')))
    .sort((a, b) => (b.score || 0) - (a.score || 0))[0];
  if (available && (!out.camera ||
      /^(unavailable|unknown)$/i.test(camState(out.camera))))
    out.camera = available.entity; /* Cloud-idle schlägt unavailable */
  for (const role of ['nozzle', 'bed']) {
    const ent = out.heat[role];
    if (ent && ent.entity &&
        (otherPrinter(ent.entity) ||
         /^sensor\./.test(ent.entity)))
      out.heat[role] = null; /* Ziel muss number/climate sein */
  }
  const actual = { ...((out.heat || {}).actual || {}) };
  for (const role of ['nozzle', 'bed']) {
    const ent = actual[role];
    if (ent && ent.entity &&
        (otherPrinter(ent.entity) || isTarget(ent.entity)))
      actual[role] = null; /* Ist nie …_einstellen */
  }
  out.heat.actual = actual;
  for (const role of ['preheatButton', 'cooldownButton']) {
    const ent = out.heat[role];
    if (ent && ent.entity && otherPrinter(ent.entity))
      out.heat[role] = null;
  }
  return out;
}
function mergeControls(prev, neu) {
  if (!neu && !prev) return null;
  if (!neu) {
    const out = {};
    for (const [key, c] of Object.entries(prev))
      out[key] = sanitizeControl(key, c);
    return out;
  }
  if (!prev) {
    const out = {};
    for (const [key, c] of Object.entries(neu))
      out[key] = sanitizeControl(key, c);
    return out;
  }
  const out = {};
  for (const [key, c] of Object.entries(prev))
    out[key] = sanitizeControl(key, c);
  for (const [key, rawC] of Object.entries(neu)) {
    const c = sanitizeControl(key, rawC);
    const old = out[key];
    if (!old) { out[key] = c; continue; }
    const heat = { ...(old.heat || {}), ...(c.heat || {}) };
    for (const role of ['nozzle', 'bed', 'preheatButton',
        'cooldownButton', 'service'])
      if (!heat[role] && old.heat && old.heat[role])
        heat[role] = old.heat[role];
    heat.actual = { ...((old.heat || {}).actual || {}),
      ...((c.heat || {}).actual || {}) };
    out[key] = sanitizeControl(key, { ...old, ...c, heat,
      cameras: c.cameras && c.cameras.length ? c.cameras
        : old.cameras || [],
      camera: c.camera || old.camera || null,
      aceSlots: c.aceSlots && c.aceSlots.length ? c.aceSlots
        : old.aceSlots || [] });
  }
  return out;
}
/* Vorherige Auto-Werte bleiben, wenn eine Quelle diesmal nichts
   liefert. Manuell und gespeicherte Auswahl bleiben immer. */
function mergeDiscovery(previous, discovery) {
  const prev = previous && typeof previous === 'object' ? previous : {};
  const prevPrinters = prev.printers || {};
  const printers = {};
  const allKeys = new Set([...Object.keys(prevPrinters),
    ...Object.keys((discovery && discovery.printers) || {})]);
  for (const key of allKeys) {
    const old = prevPrinters[key] || {};
    const neu = (discovery && discovery.printers &&
      discovery.printers[key]) || null;
    const entry = { key, label: (neu && neu.label) || old.label || key,
      configEntry: null, printerId: null, deviceId: null,
      sources: {},
      ambiguous: (neu && neu.ambiguous) || old.ambiguous || {},
      candidates: sanitizeCandidates(
        (neu && neu.candidates &&
          Object.keys(neu.candidates).length)
          ? neu.candidates : old.candidates),
      manual: { ...(old.manual || {}) },
      choice: sanitizeChoice(old.choice) };
    for (const field of FIELDS) {
      if (neu && neu[field]) {
        entry[field] = neu[field];
        entry.sources[field] = (neu.sources || {})[field] ||
          'automatisch gefunden';
      } else if (old[field]) {
        entry[field] = old[field];
        entry.sources[field] = ((old.sources || {})[field] ||
          'automatisch gefunden') + ' (zuletzt gefunden)';
      }
    }
    printers[key] = entry;
  }
  /* Gespeicherte Aktionen aus <=1.8.9 bereinigen: falsche
     Start-Aktion (print_local_file/change_print_*) wird
     verworfen statt aus dem Alt-Stand wiederbelebt. */
  const pickSvc = (neu, alt, kinds) =>
    validStoredService(neu, kinds) ||
    validStoredService(alt, kinds);
  const startService = pickSvc(discovery && discovery.startService,
    prev.startService, ['start']);
  const combinedService = pickSvc(
    discovery && discovery.combinedService,
    prev.combinedService, ['print_and_upload']);
  const uploadService = pickSvc(
    discovery && discovery.uploadService,
    prev.uploadService, ['upload']);
  return { printers,
    service: startService || combinedService || uploadService ||
      pickSvc(discovery && discovery.service, prev.service,
        ['start', 'print_and_upload', 'upload']),
    startService, combinedService, uploadService,
    controls: mergeControls(prev.controls,
      discovery && discovery.controls),
    allCameras: (discovery && discovery.allCameras) ||
      prev.allCameras || [],
    selectedPrinterKey: (discovery &&
      discovery.selectedPrinterKey) ||
      prev.selectedPrinterKey || null,
    notes: (discovery && discovery.notes) || prev.notes || [],
    checkedAt: (discovery && discovery.checkedAt) ||
      prev.checkedAt || null };
}
function effectivePrinter(entry) {
  if (!entry) return { configEntry: null, printerId: null,
    deviceId: null, manualFields: [], choiceFields: [] };
  const manual = entry.manual || {};
  const choice = sanitizeChoice(entry.choice);
  const out = { manualFields: [], choiceFields: [] };
  for (const field of FIELDS) {
    const mv = cleanValue(manual[field]);
    out[field] = mv || choice[field] || entry[field] || null;
    if (mv) out.manualFields.push(field);
    else if (choice[field]) out.choiceFields.push(field);
  }
  return out;
}
function sanitizeManual(manual) {
  const out = {};
  for (const field of FIELDS) {
    const v = cleanValue(manual && manual[field]);
    if (v) out[field] = v;
  }
  return out;
}
/* Auswahl-Assistent: nur echte Kandidaten speichern, nie frei
   geraten. Auswahl gilt verbindlich für diesen Drucker. */
function saveChoice(saved, printerKey, field, value) {
  const key = String(printerKey || '');
  if (!/^[a-z0-9-]{1,40}$/.test(key) || !FIELDS.includes(field))
    throw new Error('Unbekannter Drucker oder unbekannte Angabe ' +
      'für die Auswahl.');
  const out = JSON.parse(JSON.stringify(saved || {}));
  out.printers = out.printers || {};
  const entry = out.printers[key];
  if (!entry)
    throw new Error('Drucker noch nicht erkannt. Zuerst ' +
      '„Drucker-Entitäten laden“. Es wurde nichts gespeichert.');
  const v = cleanValue(value);
  const allowed = new Set([
    ...(((entry.candidates || {})[field]) || []).map(c => c.value),
    ...(((entry.ambiguous || {})[field]) || [])]);
  if (!v || !allowed.has(v))
    throw new Error('Diese Möglichkeit gehört nicht zu den ' +
      'erkannten Kandidaten für ' + (entry.label || key) +
      '. Bitte „Drucker-Entitäten laden“ und dann auswählen. ' +
      'Es wurde nichts gespeichert.');
  entry.choice = { ...sanitizeChoice(entry.choice), [field]: v };
  out.selectedPrinterKey = key;
  return out;
}

/* ---------- uploaded_gcode_file ableiten ---------- */
const baseName = p => String(p || '').split(/[\\/]/).pop().trim();
/* uploaded_gcode_file ist ein file-Selektor: HA erwartet die
   file_id aus /api/file_upload, keinen Dateinamen. */
function extractUploadedGcodeFile(response, fallbackName) {
  let fileId = null;
  const walkId = (obj, depth) => {
    if (fileId || !obj || depth > 6) return;
    if (Array.isArray(obj)) {
      for (const item of obj) walkId(item, depth + 1);
      return;
    }
    if (typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      if (SENSITIVE.test(k)) continue;
      if (/^(file_id|upload_id)$/.test(flat(k)) &&
          (typeof v === 'string' || typeof v === 'number') &&
          String(v).trim()) {
        fileId = String(v).trim(); return;
      }
    }
    for (const v of Object.values(obj)) walkId(v, depth + 1);
  };
  walkId(response, 0);
  if (fileId) return fileId;
  if (typeof fallbackName === 'string' &&
      fallbackName.trim() && !/\.gcode$/i.test(fallbackName.trim()))
    return fallbackName.trim();
  let found = null;
  const walk = (obj, depth) => {
    if (found || !obj || depth > 6) return;
    if (Array.isArray(obj)) {
      for (const item of obj) walk(item, depth + 1);
      return;
    }
    if (typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      if (SENSITIVE.test(k)) continue;
      if (UPLOADED_FIELD.test(flat(k)) &&
          typeof v === 'string' && v.trim() &&
          !/\.gcode$/i.test(v.trim())) {
        found = v.trim(); return;
      }
    }
    for (const v of Object.values(obj)) walk(v, depth + 1);
  };
  walk(response, 0);
  return found;
}
function deriveUploadedGcodeFile(file = {}) {
  return extractUploadedGcodeFile(file.uploadResponse,
    file.uploadedGcodeFile || file.uploadedName ||
    (typeof file.uploaded === 'string' ? file.uploaded : '') ||
    file.name || '');
}

/* ---------- Service-Payload exakt aus /api/services ----------
   Regeln gegen HA 400 „ungültige Anfrage“:
   - Nur deklarierte Felder (+ deklarierte Target-Schlüssel),
     keine Zusatzfelder. Optionale Felder werden NICHT gesendet
     (keine Defaults, keine optionalen IDs) – Ausnahme nur die
     Datei selbst (file_name/file_content bei Upload-Aktionen,
     uploaded_gcode_file bei reiner Start-Aktion).
   - Typ exakt nach Selector: select-Option mit ihrem echten
     Wert/Typ (Zahl bleibt Zahl, „Mein S1“ wird über das
     Option-Label dem ausgewählten Drucker zugeordnet),
     number als Zahl mit min/max/step, boolean als boolean,
     multiple als Liste, Text/IDs als String.
   - Wert nicht in den Select-Optionen = nicht senden, ehrlich
     melden statt 400 provozieren.
   - Pflichtfeld ohne bekannten Wert: nur eindeutiger
     Default/einzige Option, sonst unknownRequired. */
const FILE_NAME_FIELD = /^(file_name|filename|gcode_name|name)$/;
const FILE_CONTENT_FIELD =
  /^(file_content|content|gcode|gcode_content|file_data|data)$/;
const FILE_PATH_FIELD = /^(file_path|filepath|path)$/;
const TARGET_KEYS = { entity: 'entity_id', device: 'device_id',
  area: 'area_id', label: 'label_id' };
function fieldSelector(field) {
  const f = field || {};
  const cfg = f.selectorConfig && typeof f.selectorConfig === 'object'
    ? f.selectorConfig : {};
  const options = Array.isArray(cfg.options) ? cfg.options
    : Array.isArray(f.options) ? f.options.map(o =>
        o && typeof o === 'object'
          ? { value: o.value !== undefined ? o.value : o.id,
              label: String(o.label || o.name || '') }
          : { value: o, label: '' }) : [];
  return { kind: String(f.selector || ''), cfg, options };
}
function roundToStep(value, min, step) {
  if (!Number.isFinite(step) || step <= 0) return value;
  const base = Number.isFinite(min) ? min : 0;
  const rounded = base + Math.round((value - base) / step) * step;
  const decimals = Math.min(6,
    (String(step).split('.')[1] || '').length);
  return Number(rounded.toFixed(decimals));
}
function coerceServiceValue(field, value) {
  const fail = error => ({ ok: false, error });
  if (value === undefined || value === null || value === '')
    return fail('kein Wert');
  const { kind, cfg, options } = fieldSelector(field);
  const multiple = !!cfg.multiple;
  const one = v => {
    if (kind === 'select') {
      if (options.length) {
        const hit = options.find(o =>
          String(o.value) === String(v)) ||
          options.filter(o => o.label &&
            flat(o.label) === flat(v)).length === 1
          ? options.find(o => String(o.value) === String(v)) ||
            options.find(o => o.label &&
              flat(o.label) === flat(v)) : null;
        if (!hit)
          return fail('Wert steht nicht in den Optionen der ' +
            'HA-Beschreibung (' +
            options.map(o => o.label || o.value).join(', ') + ')');
        return { ok: true, value: hit.value };
      }
      return { ok: true, value: String(v) };
    }
    if (kind === 'number') {
      let n = Number(v);
      if (!Number.isFinite(n)) return fail('keine Zahl');
      if (Number.isFinite(cfg.min)) n = Math.max(cfg.min, n);
      if (Number.isFinite(cfg.max)) n = Math.min(cfg.max, n);
      n = roundToStep(n, cfg.min, cfg.step);
      if (Number.isFinite(cfg.min)) n = Math.max(cfg.min, n);
      if (Number.isFinite(cfg.max)) n = Math.min(cfg.max, n);
      return { ok: true, value: n };
    }
    if (kind === 'boolean') {
      if (typeof v === 'boolean') return { ok: true, value: v };
      if (/^(true|1|ja|on)$/i.test(String(v)))
        return { ok: true, value: true };
      if (/^(false|0|nein|off)$/i.test(String(v)))
        return { ok: true, value: false };
      return fail('kein Wahr/Falsch-Wert');
    }
    if (['text', 'device', 'config_entry', 'area', 'label',
        'file', 'icon', 'date', 'time', 'datetime'].includes(kind)) {
      if (typeof v === 'object') return fail('kein Textwert');
      return { ok: true, value: String(v) };
    }
    if (kind === 'entity') {
      const id = String(v);
      if (!/^[a-z_]+\.[a-z0-9_]+$/i.test(id))
        return fail('keine gültige Entitäts-ID');
      return { ok: true, value: id };
    }
    if (kind === 'media') {
      if (v && typeof v === 'object' && v.media_content_id)
        return { ok: true, value: v };
      return fail('kein Medien-Objekt');
    }
    if (kind === 'object') {
      if (v && typeof v === 'object') return { ok: true, value: v };
      return fail('kein Objekt');
    }
    if (kind) { /* unbekannter Selector: nur Skalar unverändert */
      if (typeof v === 'object') return fail('unbekannter Selector');
      return { ok: true, value: v };
    }
    /* Kein Selector: Typ aus default/example übernehmen. */
    const hint = field.default !== undefined ? field.default
      : field.example;
    if (typeof hint === 'number') {
      const n = Number(v);
      return Number.isFinite(n) ? { ok: true, value: n }
        : fail('keine Zahl');
    }
    if (typeof hint === 'boolean')
      return coerceServiceValue(
        { ...field, selector: 'boolean' }, v);
    if (typeof v === 'object') return fail('kein Skalarwert');
    return { ok: true, value: String(v) };
  };
  if (multiple) {
    const list = Array.isArray(value) ? value : [value];
    const out = [];
    for (const item of list) {
      const r = one(item);
      if (!r.ok) return r;
      out.push(r.value);
    }
    return { ok: true, value: out };
  }
  if (Array.isArray(value)) {
    if (value.length !== 1)
      return fail('Liste, aber Selector ist nicht multiple');
    return one(value[0]);
  }
  return one(value);
}
/* Payload gegen die Beschreibung prüfen: keine Zusatzfelder,
   alle Required da, Typen/Optionen exakt. */
function validateServicePayload(service, data) {
  const errors = [];
  const fields = (service && service.fields) || [];
  const byName = new Map(fields.map(f => [f.name, f]));
  const targetKeys = new Set(((service && service.target) || [])
    .map(t => TARGET_KEYS[t]).filter(Boolean));
  for (const key of Object.keys(data || {}))
    if (!byName.has(key) && !targetKeys.has(key) &&
        !(/anycubic/i.test(service.domain || '') &&
          ['config_entry', 'device_id'].includes(key)))
      errors.push(key + ' ist kein deklariertes Feld');
  for (const f of fields) {
    const present = data && data[f.name] !== undefined &&
      data[f.name] !== null && data[f.name] !== '';
    if (f.required && !present) {
      errors.push(f.name + ' fehlt (Pflichtfeld)');
      continue;
    }
    if (!present) continue;
    const v = data[f.name];
    const { kind, cfg, options } = fieldSelector(f);
    if (cfg.multiple && !Array.isArray(v))
      errors.push(f.name + ' muss eine Liste sein (multiple)');
    if (!cfg.multiple && Array.isArray(v) &&
        !(f.name === 'slot_number' && kind === 'object'))
      errors.push(f.name + ' darf keine Liste sein');
    const items = Array.isArray(v) ? v : [v];
    for (const item of items) {
      if (kind === 'select' && options.length &&
          !options.some(o => o.value === item))
        errors.push(f.name + ': Wert/Typ steht nicht exakt in ' +
          'den Optionen der Beschreibung');
      else if (kind === 'number' &&
          !(f.name === 'printer_id' && isValidPrinterId(item)) &&
          (typeof item !== 'number' || !Number.isFinite(item) ||
           (Number.isFinite(cfg.min) && item < cfg.min) ||
           (Number.isFinite(cfg.max) && item > cfg.max)))
        errors.push(f.name + ' muss eine Zahl im Bereich der ' +
          'Beschreibung sein');
      else if (f.name === 'slot_number' &&
          (!Number.isInteger(item) || item < 1 || item > 8))
        errors.push('slot_number muss eine Liste positiver ' +
          'Fachnummern (1–8) sein');
      else if (kind === 'boolean' && typeof item !== 'boolean')
        errors.push(f.name + ' muss true/false sein');
      else if (['text', 'device', 'config_entry', 'entity',
          'area', 'label', 'file'].includes(kind) &&
          typeof item !== 'string')
        errors.push(f.name + ' muss ein Textwert sein');
    }
  }
  return errors;
}
/* Eindeutige Option für den ausgewählten Drucker über das
   Label (z. B. „Mein S1“ für kobra-s1), sonst einzige
   Option überhaupt. Nie raten bei mehreren Treffern. */
function optionForPrinter(field, printerKey, printerLabel) {
  const { options } = fieldSelector(field);
  if (!options.length) return null;
  const byLabel = options.filter(o => {
    const m = o.label && modelKeyOfText(o.label);
    return (printerKey && m && m.key === printerKey) ||
      (printerLabel && o.label &&
        flat(o.label) === flat(printerLabel));
  });
  if (byLabel.length === 1) return byLabel[0].value;
  if (byLabel.length > 1) return null;
  return options.length === 1 ? options[0].value : null;
}
function buildPrintAndUploadData(service, printer, file = {}) {
  const missing = [], unknownRequired = [], pendingUpload = [];
  const data = {};
  if (!service)
    return { ok: false, data, missing: ['Start-Aktion'],
      unknownRequired, needsContent: false, needsUpload: false,
      uploadedGcodeFile: null, pendingUpload };
  const eff = printer && printer.manualFields !== undefined
    ? printer : effectivePrinter(printer);
  const printerKey = (printer && printer.key) || eff.key || null;
  const printerLabel = (printer && printer.label) ||
    PRINTER_LABEL[printerKey] || '';
  const uploadedGcodeFile = deriveUploadedGcodeFile(file);
  const fields = service.fields || [];
  const kind = service.kind || serviceKind(service.name || '');
  const hasContentField = fields.some(f =>
    FILE_CONTENT_FIELD.test(flat(f.name)));
  const uploadedField = fields.find(f =>
    UPLOADED_FIELD.test(flat(f.name)));
  const alreadyUploaded = file.uploaded === true ||
    !!file.uploadedName || !!file.uploadedGcodeFile ||
    !!extractUploadedGcodeFile(file.uploadResponse, '');
  /* Reine Start-Aktion: Upload muss vorher getrennt passiert
     sein. Upload/print_and_upload laden selbst hoch. */
  const needsUpload = kind === 'start' && !!uploadedField &&
    uploadedField.required && !alreadyUploaded;
  /* Datei-Inhalt nur, wenn Pflicht oder die Aktion selbst
     hochlädt – bei reiner Start-Aktion wäre er ein Zusatzfeld. */
  const needsContent = hasContentField &&
    (fields.some(f => FILE_CONTENT_FIELD.test(flat(f.name)) &&
       f.required) || kind !== 'start');
  const put = (f, value, label) => {
    const r = coerceServiceValue(f, value);
    if (!r.ok) {
      missing.push(label + ' (' + f.name + ': ' + r.error + ')');
      return false;
    }
    data[f.name] = r.value;
    return true;
  };
  const isAnycubicPrint = /anycubic/i.test(service.domain || '') &&
    /^print_and_upload/i.test(service.name || '');
  for (const f of fields) {
    const n = flat(f.name);
    const field = FIELD_BY_NAME(f.name);
    if (field) {
      /* hass-anycubic: config_entry Pflicht, device_id ist das
         Entity-Service-Ziel (auch optional deklariert Pflicht,
         printer_id allein = 400). printer_id ist nur Zusatz:
         bei print_and_upload_* optional weglassen – ein
         falsches/verbundenes printer_id („<user>-<printer>“)
         kippt sonst die ganze Anfrage mit 400, obwohl
         device_id/config_entry stimmen. */
      const anycubic = /anycubic/i.test(service.domain || '');
      if (field === 'printerId' && isAnycubicPrint && !f.required)
        continue;
      if (!f.required && !(anycubic &&
          (field === 'deviceId' || field === 'configEntry' ||
           (field === 'printerId' && eff.printerId)))) continue;
      let value = eff[field];
      const { options } = fieldSelector(f);
      if (options.length &&
          (!value || !options.some(o =>
            String(o.value) === String(value)))) {
        const byPrinter = optionForPrinter(
          f, printerKey, printerLabel);
        if (byPrinter !== null && byPrinter !== undefined)
          value = byPrinter;
      }
      if (field === 'printerId' && value !== null &&
          value !== undefined && value !== '' &&
          (f.selector === 'number' ||
           (isAnycubicPrint && f.selector !== 'select')) &&
          !isValidPrinterId(value)) {
        if (f.required)
          missing.push('printer_id für ' +
            (printerLabel || 'diesen Drucker') +
            ' ist keine reine Zahl (Registry-Kennung?) – ' +
            'wird nicht gesendet, sonst HTTP 400. ' +
            'Drucker-Entitäten neu laden.');
        /* optional: einfach weglassen */
      } else if (field === 'printerId' && value !== null &&
          value !== undefined && value !== '' &&
          (f.selector === 'number' ||
           (isAnycubicPrint && f.selector !== 'select')) &&
          String(value).trim().length > 15) {
        /* Große printer_id nicht als JS-Zahl runden. */
        data[f.name] = String(value).trim();
      } else if (field === 'deviceId' && eff.deviceId &&
          eff.printerId &&
          String(eff.deviceId) === String(eff.printerId))
        missing.push('device_id (war gleich printer_id – ' +
          'wird nicht kopiert)');
      else if (value === null || value === undefined || value === '')
        missing.push(FIELD_LABEL[field] + ' für ' +
          (printerLabel || 'diesen Drucker') +
          ' (Auswahl-Assistent, nicht eintragen)');
      else put(f, value, FIELD_LABEL[field] + ' für ' +
        (printerLabel || 'diesen Drucker'));
    } else if (n === 'slot_number') {
      const slots = [...new Set((Array.isArray(file.slots)
        ? file.slots
        : file.slot !== undefined && file.slot !== null &&
            file.slot !== '' ? [file.slot] : [])
        .map(Number).filter(x => Number.isInteger(x) &&
          x >= 1 && x <= 8))];
      if (slots.length) {
        /* hass-anycubic: slot_number object-Selektor mit
           Beispiel [1, 2] = Liste positiver Zahlen; ohne
           gewähltes Fach wird das Feld weggelassen. */
        if (f.selector === 'number' ||
            (f.selector === 'select' &&
             !(f.selectorConfig || {}).multiple))
          put(f, slots[0], 'ACE-Slot');
        else data[f.name] = slots;
      } else if (f.required) missing.push('ACE-Slot');
    } else if (UPLOADED_FIELD.test(n)) {
      if (!f.required && kind !== 'start') continue;
      if (!f.required && !alreadyUploaded) continue;
      if (uploadedGcodeFile && f.selector === 'file' &&
          !isHaFileId(uploadedGcodeFile)) {
        /* Schritt 1 (Upload) ist das Problem, nicht der Start:
           Dateiname/media-source statt file_id = HTTP 400. */
        missing.push('Upload-Schritt: uploaded_gcode_file ist ' +
          'keine file_id aus /api/file_upload (Dateiname zählt ' +
          'nicht) – Datei erneut über „HA-Upload-Aktion“ ' +
          'hochladen, dann erst starten');
      } else if (uploadedGcodeFile) put(f, uploadedGcodeFile,
        'hochgeladene G-Code-Datei');
      else if (f.required)
        missing.push(f.selector === 'file' && alreadyUploaded
          ? 'Upload-Schritt: keine file_id aus ' +
            '/api/file_upload vorhanden (Dateiname zählt ' +
            'nicht) – Datei erneut über „HA-Upload-Aktion“ ' +
            'hochladen, dann erst starten'
          : 'G-Code-Datei wählen ' +
            '(uploaded_gcode_file kommt aus dem Upload)');
      if (needsUpload) {
        if (file.phase === 'before-upload')
          pendingUpload.push('Upload erledigen – ' +
            'uploaded_gcode_file wird aus Upload/Dateiname ' +
            'übernommen, nichts eintragen');
        else
          missing.push('Upload erledigen – ' +
            'uploaded_gcode_file kommt aus dem Upload, ' +
            'nichts eintragen');
      }
    } else if (FILE_NAME_FIELD.test(n)) {
      if (!f.required && !needsContent) continue;
      const name = baseName(file.name) || uploadedGcodeFile;
      if (name) put(f, name, 'Dateiname der G-Code-Datei');
      else if (f.required)
        missing.push('Dateiname der G-Code-Datei');
    } else if (FILE_CONTENT_FIELD.test(n)) {
      if (!needsContent) continue;
      if (file.content !== undefined && file.content !== null)
        put(f, file.content, 'G-Code-Inhalt der Datei');
      else if (f.required || kind !== 'start')
        missing.push('G-Code-Inhalt der Datei');
    } else if (FILE_PATH_FIELD.test(n)) {
      if (f.required)
        unknownRequired.push(f.name +
          ' (Pfad auf dem Home-Assistant-Rechner – DruckWerk kennt ' +
          'keinen HA-Pfad für deine lokale Datei)');
    } else if (f.required) {
      /* Unbekanntes Pflichtfeld: nur eindeutiger Default oder
         einzige Option – sonst ehrlich blockieren statt 400. */
      const single = optionForPrinter(f, printerKey, printerLabel);
      if (f.default !== undefined) put(f, f.default, f.name);
      else if (single !== null && single !== undefined)
        put(f, single, f.name);
      else unknownRequired.push(f.name);
    }
    /* Optionale unbekannte Felder: weglassen, HA nimmt Default. */
  }
  if (/anycubic/i.test(service.domain || '')) {
    if (data.config_entry === undefined) {
      if (eff.configEntry) data.config_entry = String(eff.configEntry);
      else if (!missing.some(m => /config_entry/.test(m)))
        missing.push('config_entry für ' +
          (printerLabel || 'diesen Drucker'));
    }
    if (data.device_id === undefined) {
      if (eff.deviceId &&
          String(eff.deviceId) !== String(eff.printerId || ''))
        data.device_id = String(eff.deviceId);
      else if (!missing.some(m => /device_id/.test(m)))
        missing.push('device_id für ' +
          (printerLabel || 'diesen Drucker') +
          ' (Ziel-Gerät, Auswahl-Assistent)');
    }
  }
  /* Deklarierte Targets: device_id/entity_id nur als Target,
     wenn sie kein eigenes Feld sind. device_id nie aus
     printer_id kopieren. */
  const targets = service.target || [];
  if (targets.includes('device') && data.device_id === undefined &&
      !fields.some(f => flat(f.name) === 'device_id')) {
    if (eff.deviceId && String(eff.deviceId) !==
        String(eff.printerId || ''))
      data.device_id = String(eff.deviceId);
    else missing.push('device_id für ' +
      (printerLabel || 'diesen Drucker') +
      ' (Auswahl-Assistent)');
  }
  if (targets.includes('entity') && data.entity_id === undefined &&
      !fields.some(f => flat(f.name) === 'entity_id')) {
    const entity = file.entityId || (printer && printer.entityId) ||
      eff.entityId || '';
    if (entity && /^[a-z_]+\.[a-z0-9_]+$/i.test(entity))
      data.entity_id = entity;
    else if (!fields.some(f => FIELD_BY_NAME(f.name) && f.required))
      missing.push('entity_id (Ziel-Entität der HA-Aktion)');
  }
  if (data.device_id && data.printer_id &&
      String(data.device_id) === String(data.printer_id)) {
    delete data.device_id;
    missing.push('device_id (war gleich printer_id – wird nicht kopiert)');
  }
  const payloadErrors = validateServicePayload(service, data)
    .filter(e => !/fehlt \(Pflichtfeld\)/.test(e) ||
      !missing.length);
  for (const e of payloadErrors)
    if (!missing.some(m => m.includes(e.split(' ')[0])))
      unknownRequired.push(e);
  return { ok: !missing.length && !unknownRequired.length,
    data, missing, unknownRequired, needsContent, needsUpload,
    uploadedGcodeFile, pendingUpload,
    payloadFields: Object.keys(data) };
}

/* ---------- Diagnose-Text (ohne Token) ---------- */
function formatDiscoveryDiagnosis(saved) {
  if (!saved || !saved.printers ||
      !Object.keys(saved.printers).length)
    return ['Automatische Erkennung (config_entry/printer_id/' +
      'device_id): noch keine Drucker-Angaben gefunden. ' +
      '„Verbindung prüfen“ oder „Drucker-Entitäten laden“ ausführen.'];
  const selected = saved.selectedPrinterKey;
  const lines = ['Automatische Erkennung ' +
    '(config_entry/printer_id/device_id, kein Token):'];
  const entries = Object.values(saved.printers).sort((a, b) =>
    (b.key === selected) - (a.key === selected));
  for (const p of entries) {
    const eff = effectivePrinter(p);
    const isSel = selected && p.key === selected;
    lines.push('- ' + p.label +
      (isSel ? ' (ausgewählt – diese Angaben gelten)' :
        selected ? ' (nicht ausgewählt – für die aktuelle ' +
          'Auswahl nicht relevant)' : '') + ':');
    for (const field of FIELDS) {
      const manual = eff.manualFields.includes(field);
      const choice = (eff.choiceFields || []).includes(field);
      lines.push('  ' + FIELD_LABEL[field] + ': ' +
        (eff[field] || 'nicht gefunden') +
        (eff[field]
          ? ' (' + (manual ? 'manuell eingetragen'
              : choice ? 'im Auswahl-Assistenten gewählt, gespeichert'
              : (p.sources || {})[field] ||
                'automatisch gefunden') + ')'
          : ''));
      const cands = ((p.candidates || {})[field]) || [];
      if (cands.length && !eff[field])
        lines.push('    Kandidaten für den Auswahl-Assistenten: ' +
          cands.map(c => c.label + ' [' + c.source + ']').join(' · ') +
          (isSel || !selected ? ' – bitte dort wählen, nicht geraten'
            : ' – anderer Drucker, keine Mehrdeutigkeit für die Auswahl'));
    }
  }
  lines.push(saved.service
    ? 'HA-Start-Aktion: ' + saved.service.domain + '.' +
      saved.service.name + ' gefunden (nur nach einer ' +
      'Bestätigung nutzbar, kein Auto-Start; ' +
      'uploaded_gcode_file kommt aus Upload/Dateiname).'
    : 'HA-Start-Aktion: nicht gefunden – Start über ' +
      'Button-Entität.');
  if (saved.uploadService)
    lines.push('HA-Upload-Aktion (getrennt, startet keinen ' +
      'Druck): ' + saved.uploadService.domain + '.' +
      saved.uploadService.name + '.');
  if (saved.startService && saved.combinedService)
    lines.push('HA-Aktionen getrennt: Start ' +
      saved.startService.domain + '.' + saved.startService.name +
      ' wird verwendet, nicht die kombinierte ' +
      saved.combinedService.domain + '.' +
      saved.combinedService.name + '.');
  for (const svc of [saved.uploadService, saved.service])
    if (svc && svc.fields)
      lines.push('HA-Aktion ' + svc.domain + '.' + svc.name +
        ' Felder laut /api/services: ' + svc.fields.map(f =>
          f.name + (f.required ? ' (Pflicht' : ' (optional') +
          (f.selector ? ', ' + f.selector : '') + ')')
          .join(', ') + '.');
  for (const note of saved.notes || []) lines.push('Hinweis: ' + note);
  return lines;
}

/* ---------- WebSocket-Registry (manuell, ohne Abhängigkeit) --
   Electron/Node-Versionen ohne globales WebSocket im
   Main-Prozess: RFC-6455-Client nur für HA /api/websocket.
   Token nur im Auth-Frame, nie in Fehlern/Ergebnissen. */
function wsEncode(payload, opcode = 1) {
  const data = Buffer.isBuffer(payload) ? payload
    : Buffer.from(String(payload), 'utf8');
  const mask = crypto.randomBytes(4);
  let header;
  if (data.length < 126) {
    header = Buffer.alloc(2);
    header[1] = 0x80 | data.length;
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  header[0] = 0x80 | opcode;
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++)
    masked[i] = data[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}
function fetchRegistry(base, token, opts = {}) {
  const timeoutMs = opts.timeoutMs || 5000;
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(String(base || '')); }
    catch {
      return reject(new Error('Registry: Adresse nicht lesbar.'));
    }
    if (url.protocol === 'http:' && !isPrivateHost(url.hostname))
      return reject(new Error(
        'Registry über http nur im Heimnetz/Hotspot/VPN.'));
    if (!token)
      return reject(new Error('Registry: kein Token eingetragen.'));
    const secure = url.protocol === 'https:';
    const key = crypto.randomBytes(16).toString('base64');
    const req = (secure ? https : http).request({
      hostname: url.hostname,
      port: url.port || (secure ? 443 : 80),
      path: '/api/websocket', method: 'GET',
      headers: { Connection: 'Upgrade', Upgrade: 'websocket',
        'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' }
    });
    const result = { configEntries: [], devices: [], entities: [],
      errors: [] };
    const commands = [
      [1, 'config_entries/get', 'configEntries',
        'Config-Einträge'],
      [2, 'config/device_registry/list', 'devices', 'Geräteregistry'],
      [3, 'config/entity_registry/list', 'entities',
        'Entitäten-Registry']];
    const pending = new Map(commands.map(c => [c[0], c]));
    let settled = false, authed = false, buffer = Buffer.alloc(0);
    let wsSocket = null;
    let fragments = [];
    const timer = setTimeout(() => {
      finish(new Error('Registry: Zeitüberschreitung nach ' +
        Math.round(timeoutMs / 1000) + ' Sekunden.'));
    }, timeoutMs);
    function finish(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { if (wsSocket) wsSocket.destroy(); } catch { /* egal */ }
      try { req.destroy(); } catch { /* egal */ }
      if (err && !authed) reject(err);
      else {
        if (err) result.errors.push(err.message);
        resolve(result);
      }
    }
    req.on('error', () => finish(new Error(
      'Registry über WebSocket nicht erreichbar.')));
    req.on('response', res => {
      res.resume();
      finish(new Error('Registry: Home Assistant hat die ' +
        'WebSocket-Verbindung abgelehnt (HTTP ' + res.statusCode + ').'));
    });
    req.on('upgrade', (res, socket, head) => {
      wsSocket = socket;
      const accept = crypto.createHash('sha1')
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64');
      if (res.headers['sec-websocket-accept'] !== accept)
        return finish(new Error(
          'Registry: WebSocket-Handshake ungültig.'));
      const send = obj => {
        try { socket.write(wsEncode(JSON.stringify(obj))); }
        catch { finish(new Error('Registry: Verbindung verloren.')); }
      };
      socket.on('error', () => finish(new Error(
        'Registry: Verbindung verloren.')));
      socket.on('close', () => {
        if (!settled)
          finish(authed && !pending.size ? null
            : new Error('Registry: Verbindung geschlossen' +
              (authed ? ', Registry unvollständig.' :
                ' (Token/Anmeldung abgelehnt?).')));
      });
      const onData = chunk => {
        buffer = Buffer.concat([buffer, chunk]);
        if (buffer.length > 32 * 1024 * 1024)
          return finish(new Error('Registry: Antwort zu groß.'));
        for (;;) {
          if (buffer.length < 2) return;
          const fin = !!(buffer[0] & 0x80);
          const opcode = buffer[0] & 0x0f;
          let len = buffer[1] & 0x7f;
          let off = 2;
          if (len === 126) {
            if (buffer.length < off + 2) return;
            len = buffer.readUInt16BE(off); off += 2;
          } else if (len === 127) {
            if (buffer.length < off + 8) return;
            len = Number(buffer.readBigUInt64BE(off)); off += 8;
          }
          if (buffer.length < off + len) return;
          const payload = buffer.subarray(off, off + len);
          buffer = buffer.subarray(off + len);
          if (opcode === 9) { /* Ping -> Pong */
            try { socket.write(wsEncode(payload, 10)); } catch {}
            continue;
          }
          if (opcode === 8)
            return finish(authed && !pending.size ? null
              : new Error('Registry: Verbindung von Home Assistant ' +
                'geschlossen.'));
          if (opcode !== 1 && opcode !== 0) continue;
          fragments.push(payload);
          if (!fin) continue;
          const text = Buffer.concat(fragments).toString('utf8');
          fragments = [];
          let msg;
          try { msg = JSON.parse(text); } catch { continue; }
          if (msg.type === 'auth_required') {
            send({ type: 'auth', access_token: token });
          } else if (msg.type === 'auth_invalid') {
            return finish(new Error(
              'Registry: Token für WebSocket abgelehnt.'));
          } else if (msg.type === 'auth_ok') {
            authed = true;
            for (const [id, type] of commands) send({ id, type });
          } else if (msg.type === 'result' && pending.has(msg.id)) {
            const [, , keyName, label] = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.success && Array.isArray(msg.result))
              result[keyName] = msg.result;
            else
              result.errors.push(label + ' nicht verfügbar' +
                (msg.error && msg.error.code
                  ? ' (' + String(msg.error.code).slice(0, 40) + ')'
                  : '') + '.');
            if (!pending.size) return finish(null);
          }
        }
      };
      socket.on('data', onData);
      /* Erstes Frame (auth_required) kann schon im head-Puffer
         des Upgrade-Events stecken statt als data-Event. */
      if (head && head.length) onData(head);
    });
    req.end();
  });
}

module.exports = { FIELDS, FIELD_LABEL, PRINTER_LABEL,
  discoverFromData, mergeDiscovery, effectivePrinter,
  sanitizeManual, sanitizeChoice, saveChoice,
  buildPrintAndUploadData, formatDiscoveryDiagnosis, slimService,
  findPrinterServices, coerceServiceValue, validateServicePayload,
  roundToStep,
  findPrintAndUploadServices, normalizeServices, fetchRegistry,
  modelKeyOfText, isAccessoryText, extractUploadedGcodeFile,
  deriveUploadedGcodeFile, UPLOADED_FIELD, serviceKind,
  validStoredService, isValidPrinterId, isHaFileId,
  sanitizeControl, mergeControls };
