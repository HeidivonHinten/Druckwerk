'use strict';
/* HA-Druckerstatus: Status/Temperaturen/Fortschritt sicher erkennen.
   Quellen: eigene Entitäten UND Attribute alternativer Entitäten
   (sensor/binary_sensor/camera), z. B. camera.… mit Attributen
   print_status / nozzle_temp / bed_temp / chamber_temp / progress.
   Keine Fehlzuordnung: nur eindeutige Heuristiken werden zugeordnet,
   alles Unsichere landet als Kandidat mit Grund in der Diagnose.
   Manuelle Zuordnung (haEntities) gewinnt immer gegen Automatik.
   Keine Tokens/Secrets: sensitive Attribut-Schlüssel werden verworfen. */

const ROLES = ['status', 'progress', 'nozzle', 'bed', 'chamber',
  'remaining', 'layer', 'totalLayers', 'speed'];
const ROLE_LABEL = { status: 'Status', progress: 'Fortschritt',
  nozzle: 'Düse', bed: 'Bett', chamber: 'Kammer', camera: 'Kamera',
  remaining: 'Restzeit', layer: 'Aktuelle Schicht',
  totalLayers: 'Schichten gesamt', speed: 'Druckgeschwindigkeit' };
const SENSITIVE = /(token|password|passwd|secret|api[_-]?key|entity_picture|access|credential|auth)/i;
const PRINTER_WORD = /(anycubic|kobra|drucker|printer)/i;

function sanitizeAttrs(attrs, depth = 0) {
  if (!attrs || typeof attrs !== 'object' || depth > 2) return {};
  const out = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (SENSITIVE.test(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v))
      out[k] = sanitizeAttrs(v, depth + 1);
    else if (Array.isArray(v))
      out[k] = v.slice(0, 20).filter(x =>
        x === null || ['string', 'number', 'boolean'].includes(typeof x));
    else if (['string', 'number', 'boolean'].includes(typeof v) || v === null)
      out[k] = typeof v === 'string' ? v.slice(0, 300) : v;
  }
  return out;
}
/* HA-State {entity_id,state,attributes} oder App-Form {id,name,state,attrs} */
function normEntity(e) {
  if (!e) return null;
  const id = String(e.entity_id || e.id || '');
  if (!/^[a-z_]+\.[a-z0-9_]+$/i.test(id)) return null;
  const attrs = sanitizeAttrs(e.attributes || e.attrs || {});
  return { id, domain: id.split('.')[0].toLowerCase(),
    objectId: id.split('.').slice(1).join('.'),
    name: String(attrs.friendly_name || e.name || id),
    state: e.state === undefined || e.state === null ? '' : String(e.state),
    attrs };
}
const flat = s => String(s || '').toLowerCase()
  .replace(/[äöü]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue' }[c]))
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const hayOf = e => flat(e.objectId + ' ' + e.name);

/* Drucker-Identität aus ID/Name. specific=false heißt: Marke/Rolle
   erkennbar, aber kein Modell – bei mehreren Druckern nicht raten. */
function printerKeyOf(e) {
  /* Strikt je Drucker: entity_id entscheidet zuerst, der
     friendly_name darf eine Entität nie zum anderen Drucker
     ziehen (vertauschte Rollen). Nur wenn die ID nichts
     hergibt, zählt ID+Name zusammen. */
  const idOnly = { ...e, name: e.objectId };
  if (flat(e.objectId) !== flat(e.name)) {
    const fromId = printerKeyOfText('_' + flat(e.objectId) + '_', e);
    if (fromId && fromId.specific) return fromId;
  }
  return printerKeyOfText('_' + hayOf(e) + '_', e);
}
function printerKeyOfText(h, e) {
  /* „Mein Kobra 3“ = Kobra 3 V2, „Mein S1“ = S1. Ein
     loses s1 im Resttext zieht Mein Kobra 3 nie zum S1. */
  if (/charlie_druck/.test(h) && !/charlies_s1/.test(h))
    return { key: 'kobra-3', specific: true,
      label: 'Mein Kobra 3 (Kobra 3 V2)' };
  if (/charlies_s1/.test(h) && !/charlie_druck/.test(h))
    return { key: 'kobra-s1', specific: true,
      label: 'Kobra S1 Combo' };
  if (/kobra_?s1|s1_combo/.test(h) && /(kobra|anycubic|s1_combo)/.test(h))
    return { key: 'kobra-s1', specific: true,
      label: /combo/.test(h) ? 'Kobra S1 Combo' : 'Kobra S1' };
  if (/_s1_/.test(h) &&
      /(kamera|camera|drucker|printer|status|bett|bed|nozzle|duese|ace|temperatur|temp|cloud|charlie|fach|filament)/.test(h))
    return { key: 'kobra-s1', specific: true,
      label: 'Kobra S1 Combo' };
  if (/kobra_?3|kobra3/.test(h) ||
      (/charlie_druck/.test(h) && !/_s1_/.test(h)))
    return { key: 'kobra-3', specific: true,
      label: /charlie_druck/.test(h)
        ? 'Mein Kobra 3 (Kobra 3 V2)' : /v2/.test(h)
          ? 'Kobra 3 V2' : 'Kobra 3' };
  if (/i3_mega|mega_s/.test(h))
    return { key: 'i3-mega-s', specific: true, label: 'Anycubic i3 Mega S' };
  if (/(anycubic|kobra)/.test(h))
    return { key: 'anycubic', specific: false, label: 'Anycubic-Drucker' };
  if (PRINTER_WORD.test(h)) {
    /* Basis = Objekt-ID ohne Rollen-Wörter, z. B.
       sensor.voron_24_nozzle_temp -> voron_24 (eindeutig genug),
       sensor.printer_status -> printer (nicht eindeutig). */
    const base = flat(e.objectId).split('_').filter(w => w &&
      !/^(nozzle|extruder|hotend|bed|heatbed|chamber|enclosure|temp|temperature|status|state|print|printer|drucker|progress|percent|percentage|fortschritt|camera|kamera|online|connected|printing|target|current|heated|duese|bett|kammer)$/.test(w)
    ).join('_');
    if (base && base !== 'printer' && base !== 'drucker' &&
        /[a-z]/.test(base) && base.length >= 3)
      return { key: 'drucker-' + base, specific: true,
        label: base.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) };
    return { key: 'drucker', specific: false, label: 'Drucker' };
  }
  return null;
}

/* Attribut-Schlüssel -> Rolle (oder 'target:<rolle>' für Sollwerte). */
function attrRole(rawKey) {
  const k = flat(rawKey);
  const target = /(target|setpoint|soll|desired|goal)/.test(k);
  let role = null;
  if (/(nozzle|extruder|hotend|duese)/.test(k) &&
      /(temp|temperature|current|ist)/.test(k) &&
      !/(diameter|type|fan|power|heater_power)/.test(k)) role = 'nozzle';
  else if (/(^|_)(bed|heatbed|heated_bed|bett|build_plate|platform)(_|$)/.test(k) &&
      /(temp|temperature|current|ist)/.test(k) &&
      !/(level|mesh|fan)/.test(k)) role = 'bed';
  else if (/(chamber|enclosure|kammer|bauraum)/.test(k) &&
      /(temp|temperature|current|ist)/.test(k) &&
      !/(fan|light|heater_power|humidity|feuchtigkeit)/.test(k)) role = 'chamber';
  else if (/(ace|trocknung|drying|dryer|filament)/.test(k))
    role = null; /* ACE-Trocknung ist keine Druck-Restzeit */
  else if (/(restzeit|remaining|verbleibend|restdauer)/.test(k))
    role = 'remaining';
  else if (/(gesamt.*schicht|schicht.*gesamt|total.*layer|layer.*total|schichten_gesamt)/.test(k))
    role = 'totalLayers';
  else if (/(aktuelle_schicht|current_layer|schicht_aktuell|layer_current|aktuelle.*layer)/.test(k))
    role = 'layer';
  else if (/(druckgeschwindigkeit|print_speed|printing_speed)/.test(k) &&
      !/(lue?fter|fan)/.test(k)) role = 'speed';
  else if (/(progress|fortschritt|percentage|percent|prozent|completion)/.test(k) &&
      !/(remaining|rest|layer|time|zeit)/.test(k)) role = 'progress';
  else if (/^(print_status|printer_status|print_state|printer_state|job_status|job_state|current_status|aktueller_status|status|state|druckstatus|zustand)$/.test(k))
    role = 'status';
  if (!role) return null;
  return target && !['status', 'progress', 'remaining', 'layer',
    'totalLayers'].includes(role) ? 'target:' + role : role;
}
/* Attribute flach (1 Ebene verschachtelt), sensitive raus. */
function flatAttrs(attrs) {
  const out = [];
  for (const [k, v] of Object.entries(attrs || {})) {
    if (SENSITIVE.test(k) || k === 'friendly_name') continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v)) {
        if (SENSITIVE.test(k2)) continue;
        if (v2 === null || ['string', 'number', 'boolean'].includes(typeof v2))
          out.push([k + '.' + k2, v2]);
      }
    } else if (v === null || ['string', 'number', 'boolean'].includes(typeof v))
      out.push([k, v]);
  }
  return out;
}
function hasStrongAttrs(e) {
  const roles = new Set(flatAttrs(e.attrs)
    .map(([k]) => attrRole(k)).filter(Boolean)
    .map(r => r.replace('target:', '')));
  return roles.has('status') || roles.has('nozzle') ||
    (roles.has('bed') && roles.has('progress'));
}
function isRelevantEntity(e) {
  const n = normEntity(e); if (!n) return false;
  /* Kamera nur, wenn sie erkennbar zum Drucker gehört (Modell/
     Marke im Namen oder Drucker-Attribute). Eine Küchenkamera
     ist keine Drucker-Entität und wird nie automatisch genommen. */
  if (n.domain === 'camera')
    return !!printerKeyOf(n) || hasStrongAttrs(n);
  return !!printerKeyOf(n) || hasStrongAttrs(n);
}
function isPrinterCamera(e) {
  const n = normEntity(e);
  return !!n && n.domain === 'camera' && isRelevantEntity(e);
}

/* Rolle aus Entitäts-ID/Name (eigene Sensor-Entität). */
function entityRole(e) {
  const h = '_' + hayOf(e) + '_';
  const unit = String(e.attrs.unit_of_measurement || '');
  const isTempUnit = /°[CF]|deg/i.test(unit);
  /* number/input_number ist immer Sollwert, nie Bett-/Düsen-Ist. */
  const target = e.domain === 'number' ||
    e.domain === 'input_number' ||
    /(target|setpoint|sollwert|soll|ziel|desired|einstellen)/.test(h);
  const tempish = /(temp|temperature|temperatur)/.test(h) || isTempUnit;
  let role = null;
  if (/(nozzle|extruder|hotend|duese)/.test(h) &&
      !/(diameter|durchmesser|type|typ|fan|lue?fter|power)/.test(h) &&
      (tempish || /(nozzle|extruder|hotend)_$/.test(h.trim() + '_') ||
       /_(nozzle|extruder|hotend)_/.test(h) && e.domain === 'sensor' &&
       !/(status|state)/.test(h))) role = 'nozzle';
  else if (/(heatbed|heated_bed|bed|bett|build_plate)/.test(h) &&
      !/(level|mesh|fan|size|groesse)/.test(h) &&
      (tempish || /_(bed|bett)_/.test(h) && e.domain === 'sensor'))
    role = 'bed';
  else if (/(chamber|enclosure|kammer|bauraum)/.test(h) &&
      !/(fan|lue?fter|light|licht|humidity|feuchtigkeit|heater)/.test(h) &&
      (tempish || /_(chamber|kammer)_/.test(h) && e.domain === 'sensor'))
    role = 'chamber';
  else if (/(ace|trocknung|drying|dryer)/.test(h) &&
      /(restzeit|remaining|verbleibend)/.test(h))
    return 'invalid:remaining'; /* ACE-Trocknung != Druck-Restzeit */
  else if (/(restzeit|remaining_time|remaining|verbleibende_zeit|restdauer)/.test(h) &&
      !/(ace|trocknung|drying|dryer|filament)/.test(h))
    role = 'remaining';
  else if (/(gesamt.*schicht|schichten_gesamt|schicht.*gesamt|total.*layer|layer.*total)/.test(h))
    role = 'totalLayers';
  else if (/(aktuelle_schicht|current_layer|schicht_aktuell|layer_current)/.test(h))
    role = 'layer';
  else if (/(lue?ftergeschwindigkeit|fan_speed|lue?fter|fan)/.test(h) &&
      /(geschwindigkeit|speed)/.test(h))
    return 'invalid:speed'; /* Lüfter ist keine Druckgeschwindigkeit */
  else if (/(druckgeschwindigkeit|print_speed|printing_speed)/.test(h))
    role = 'speed';
  else if (/(progress|fortschritt|percentage|percent|prozent|completion)/.test(h) &&
      !/(remaining|restzeit|layer|schicht)/.test(h)) role = 'progress';
  else if (/(print_status|printer_status|druckstatus|aktueller_status|status|zustand)/.test(h) ||
      /(^|_)state(_|$)/.test(h)) role = 'status';
  else if (e.domain === 'binary_sensor' &&
      /(printing|is_printing|druckt|druckend|druck_lauft|druck_laeuft|is_printing)/.test(h))
    role = 'status';
  if (!role) return null;
  return target && ['nozzle', 'bed', 'chamber', 'speed'].includes(role)
    ? 'target:' + role : role;
}

const STATUS_MAP = [
  [/offline|disconnected|nicht_erreichbar|unavailable/, 'offline', 'Offline'],
  [/error|fehler|fail|alarm|fault/, 'fehler', 'Fehler am Drucker'],
  [/paus/, 'pausiert', 'Pausiert'],
  [/cancel|abort|abgebrochen|stopped|gestoppt/, 'abgebrochen', 'Abgebrochen'],
  [/finish|complete|done|fertig|completed/, 'fertig', 'Fertig'],
  [/heat|warm|aufheiz|preheat/, 'heizt', 'Heizt auf'],
  [/print|druckt|printing|running|busy|druckend/, 'druckt', 'Druckt'],
  [/prepar|vorbereit|starting|startet|homing|leveling|kalibrier/, 'vorbereitung', 'Bereitet vor'],
  [/^(available|idle|ready|standby|bereit|ruhezustand)$|online|connected|verbunden/, 'bereit', 'Bereit'],
  [/^off$|^aus$/, 'aus', 'Aus']
];
function parseStatus(value) {
  const raw = flat(value);
  if (!raw || raw === 'unknown' || raw === 'unbekannt' || raw === 'none' ||
      raw === 'null') return null;
  if (/^\d+$/.test(raw)) return null; /* Zahlencode nicht raten */
  for (const [re, phase, label] of STATUS_MAP)
    if (re.test(raw)) return { phase, label, raw: String(value) };
  return null;
}
function isReadyPhase(phase) {
  return ['bereit', 'fertig'].includes(phase) ||
    ['available', 'idle', 'ready', 'bereit', 'finished']
      .includes(String(phase || '').toLowerCase());
}
function readyBlocker(printerName, status) {
  const name = printerName || 'Drucker';
  const phase = status && (status.phase || status.state);
  if (status && isReadyPhase(phase)) return '';
  const raw = status && (status.raw || status.statusLabel ||
    status.label || phase);
  return name + ' ist nicht bereit (Status: ' +
    (raw || 'unbekannt') + '). Es wurde nichts hochgeladen ' +
    'und nichts gestartet.';
}
const TEMP_RANGE = { nozzle: [-10, 400], bed: [-10, 180], chamber: [-10, 120] };
function parseTemp(role, value, unit) {
  if (typeof value !== 'number' && !/\d/.test(String(value))) return null;
  let n = typeof value === 'number' ? value
    : Number(String(value).replace(',', '.').replace(/[^\d.\-]/g, ''));
  if (!Number.isFinite(n)) return null;
  if (/°?F|fahrenheit/i.test(String(unit || ''))) n = (n - 32) * 5 / 9;
  const [lo, hi] = TEMP_RANGE[role];
  return n >= lo && n <= hi ? Math.round(n * 10) / 10 : null;
}
function parseProgress(value, keyHint, unit) {
  if (typeof value !== 'number' && !/\d/.test(String(value))) return null;
  let n = typeof value === 'number' ? value
    : Number(String(value).replace(',', '.').replace(/[^\d.\-]/g, ''));
  if (!Number.isFinite(n)) return null;
  const hint = flat(keyHint || '');
  /* 0..1 = Anteil, % = Prozent. */
  if (n > 0 && n <= 1 && !/%|percent|percentage|prozent/.test(hint + unit))
    n = n * 100;
  if (n < 0 || n > 100) return null;
  return Math.round(n * 10) / 10;
}
function parseCount(value) {
  const n = typeof value === 'number' ? value
    : Number(String(value).replace(',', '.').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) && n >= 0 && n <= 100000
    ? Math.round(n) : null;
}
function parseSpeed(value) {
  const n = typeof value === 'number' ? value
    : Number(String(value).replace(',', '.').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) && n >= 0 && n <= 2000
    ? Math.round(n * 10) / 10 : null;
}
/* Restzeit als Sekunden (Zahl) oder Text (z. B. "1:23:45",
   "01:23", ISO-Dauer) – Anzeige formatiert sie deutsch. */
function parseRemaining(value, unit) {
  if (typeof value === 'string') {
    const t = value.trim();
    const clock = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(t);
    if (clock)
      return clock[3] !== undefined
        ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 +
          Number(clock[3])
        : Number(clock[1]) * 60 + Number(clock[2]);
    const iso = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i
      .exec(t);
    if (iso && /[DHMS]/i.test(t))
      return Number(iso[1] || 0) * 86400 + Number(iso[2] || 0) * 3600 +
        Number(iso[3] || 0) * 60 + Number(iso[4] || 0);
  }
  const n = typeof value === 'number' ? value
    : Number(String(value).replace(',', '.').replace(/[^\d.\-]/g, ''));
  if (!Number.isFinite(n) || n < 0) return null;
  const u = String(unit || '').toLowerCase();
  if (/^(h|std|hour)/.test(u)) return Math.round(n * 3600);
  if (/^(min|m$)/.test(u)) return Math.round(n * 60);
  return Math.round(n);
}
function fmtRemaining(sec) {
  if (sec === null || sec === undefined) return '';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h > 0 ? 'Restzeit ' + h + ' Std. ' + m + ' Min.'
    : 'Restzeit ' + m + ' Min.';
}
const fmtNum = n => String(Math.round(n * 10) / 10).replace('.', ',')
  .replace(/,0$/, '');
const shortVal = v => String(v === undefined ? '' : v).slice(0, 60);

/* Alle Wert-Kandidaten einer Entität sammeln (Zustand + Attribute). */
function collectValues(e) {
  const out = []; /* {role, value, source, prio, invalid?, reason?} */
  const unit = e.attrs.unit_of_measurement || '';
  const push = (role, raw, source, prio, keyHint) => {
    if (role.startsWith('target:')) {
      out.push({ role: role.slice(7), raw, source, prio: 0,
        invalid: 'Ziel-/Sollwert, kein Istwert – nicht zugeordnet' });
      return;
    }
    let value = null, reason = null;
    if (role === 'status') {
      value = parseStatus(raw);
      if (!value) reason = /unknown|unbekannt/i.test(String(raw))
        ? 'Status unbekannt (unknown) – kein Live-Wert'
        : 'Statuswert „' + shortVal(raw) + '“ nicht eindeutig lesbar';
    } else if (role === 'progress') {
      value = parseProgress(raw, keyHint, unit);
      if (value === null)
        reason = 'Fortschritt „' + shortVal(raw) + '“ nicht als 0–100 % lesbar';
    } else if (role === 'remaining') {
      value = parseRemaining(raw, unit);
      if (value === null)
        reason = 'Restzeit „' + shortVal(raw) + '“ nicht lesbar';
    } else if (role === 'layer' || role === 'totalLayers') {
      value = parseCount(raw);
      if (value === null)
        reason = 'Schichtzahl „' + shortVal(raw) + '“ nicht lesbar';
    } else if (role === 'speed') {
      value = parseSpeed(raw);
      if (value === null)
        reason = 'Druckgeschwindigkeit „' + shortVal(raw) +
          '“ nicht lesbar';
    } else {
      value = parseTemp(role, raw, unit);
      if (value === null)
        reason = 'Temperatur „' + shortVal(raw) +
          '“ fehlt oder außerhalb des plausiblen Bereichs';
    }
    out.push({ role, value, raw, source, prio,
      invalid: value === null || value === undefined ? reason : null });
  };
  /* 1) Eigene Entität (Zustand) */
  const er = entityRole(e);
  if (er && er.startsWith('invalid:')) {
    out.push({ role: er.slice(8), raw: e.state, source: 'Zustand',
      prio: 0, invalid: er === 'invalid:remaining'
        ? 'ACE-Trocknungs-Restzeit, keine Druck-Restzeit – ' +
          'nicht zugeordnet'
        : 'Lüftergeschwindigkeit, keine Druckgeschwindigkeit – ' +
          'nicht zugeordnet' });
  } else if (er && er.startsWith('target:') &&
      ['number', 'input_number', 'sensor'].includes(e.domain)) {
    /* Ziel-Entität (…_einstellen) nie als Istwert, aber als
       Kandidat mit Grund in der Diagnose sichtbar. */
    push(er, e.state, 'Zustand', 0, e.objectId);
  } else if (er && ['sensor', 'binary_sensor'].includes(e.domain)) {
    if (er === 'status' && e.domain === 'binary_sensor' &&
        /(printing|druckt|druck_lauft|druck_laeuft)/.test(hayOf(e))) {
      if (/^(on|true)$/i.test(e.state))
        out.push({ role: 'status', prio: 70, source: 'Zustand',
          value: { phase: 'druckt', label: 'Druckt', raw: e.state } });
      else if (/^(off|false)$/i.test(e.state))
        out.push({ role: 'status', prio: 0, source: 'Zustand',
          raw: e.state, invalid: '„druckt“ ist aus – daraus folgt ' +
            'kein genauer Status (bereit/pausiert/offline möglich)' });
      else push('status', e.state, 'Zustand', 70);
    } else push(er, e.state, 'Zustand', 80, e.objectId);
  } else if (e.domain === 'sensor' && parseStatus(e.state) &&
             printerKeyOf(e)) {
    /* sensor.kobra_s1 mit Zustand „printing“ o. ä. */
    push('status', e.state, 'Zustand', 40);
  }
  /* 2) Attribute alternativer Entitäten */
  if (['sensor', 'binary_sensor', 'camera'].includes(e.domain)) {
    const basePrio = e.domain === 'camera' ? 45
      : e.domain === 'binary_sensor' ? 50 : 55;
    for (const [k, v] of flatAttrs(e.attrs)) {
      const role = attrRole(k);
      if (!role) continue;
      /* Eigenes Status-Attribut einer Status-Entität ist stärker. */
      const prio = er === 'status' && role === 'status' ? 60 : basePrio;
      push(role, v, 'Attribut ' + k, prio, k);
    }
  }
  return out;
}

/* Gespeicherte (manuelle/Alt-)Zuordnung prüfen: Ziel- statt
   Ist-Entität, ACE-Trocknung als Restzeit, Lüfter als
   Druckgeschwindigkeit oder Entität des anderen Druckers
   (charlies_s1 vs. charlie_druck) wird verworfen und neu
   zugeordnet statt weiter falsch angezeigt. */
function validateManualRole(role, entityId, selectedKey) {
  const id = String(entityId || '');
  if (!id) return null;
  const domain = id.split('.')[0] || '';
  const h = '_' + flat(id) + '_';
  const pseudo = normEntity({ entity_id: id, state: '',
    attributes: {} });
  const pk = pseudo && printerKeyOf(pseudo);
  if (selectedKey && pk && pk.specific && pk.key !== selectedKey)
    return 'Entität gehört zum anderen Drucker (' + pk.label +
      '), nicht zum ausgewählten – Zuordnung verworfen';
  if (['bed', 'nozzle', 'chamber', 'speed', 'remaining', 'layer',
      'totalLayers', 'progress', 'status'].includes(role) &&
      ['number', 'input_number'].includes(domain))
    return 'Ziel-Entität (number, …_einstellen), kein Istwert – ' +
      'Zuordnung verworfen';
  if (['bed', 'nozzle', 'chamber', 'speed'].includes(role) &&
      /(einstellen|target|sollwert|soll|ziel|set_bed|set_nozzle|set_hotbed)/.test(h))
    return 'Ziel-/Sollwert-Entität, kein Istwert – ' +
      'Zuordnung verworfen';
  if (role === 'remaining' &&
      /(ace|trocknung|drying|dryer)/.test(h))
    return 'ACE-Trocknungs-Restzeit, keine Druck-Restzeit – ' +
      'Zuordnung verworfen';
  if (role === 'chamber' && /(lue?fter|fan)/.test(h))
    return 'Lüfterstufe (z. B. boxlufterstufe), keine ' +
      'Kammertemperatur – Zuordnung verworfen';
  if (role === 'speed' && /(lue?fter|fan)/.test(h))
    return 'Lüftergeschwindigkeit, keine Druckgeschwindigkeit – ' +
      'Zuordnung verworfen';
  if (role === 'layer' && /(gesamt|total)/.test(h))
    return 'Gesamt-Schichtzahl, keine aktuelle Schicht – ' +
      'Zuordnung verworfen';
  if (role === 'totalLayers' && /(aktuelle|current)/.test(h) &&
      !/(gesamt|total)/.test(h))
    return 'Aktuelle Schicht, keine Gesamt-Schichtzahl – ' +
      'Zuordnung verworfen';
  if (role === 'camera' && domain !== 'camera')
    return 'Keine Kamera-Entität – Zuordnung verworfen';
  return null;
}
function sanitizeManualRoles(manual, selectedKey) {
  const out = {}, dropped = [];
  for (const [role, id] of Object.entries(manual || {})) {
    if (!id) continue;
    const reason = validateManualRole(role, id, selectedKey);
    if (reason) dropped.push({ role, entity: String(id), reason });
    else out[role] = String(id);
  }
  return { manual: out, dropped };
}

function analyzePrinters(input, manual = {}, opts = {}) {
  const selectedKey = opts.selectedPrinterKey || null;
  manual = sanitizeManualRoles(manual, selectedKey).manual;
  const entities = (input || []).map(normEntity).filter(Boolean);
  const byId = new Map(entities.map(e => [e.id, e]));
  const manualIds = {};
  for (const r of [...ROLES, 'camera'])
    if (manual && manual[r]) manualIds[r] = String(manual[r]);

  /* Drucker-Gruppen bestimmen (nur spezifische zuerst). */
  const groups = new Map();
  const ensure = (key, label, specific) => {
    if (!groups.has(key)) groups.set(key, { key, label, specific,
      entities: [], values: [], candidates: Object.fromEntries(
        [...ROLES, 'camera'].map(r => [r, []])),
      onlineOff: false, explicitOffline: false });
    const g = groups.get(key);
    if (label && /Combo/.test(label)) g.label = label;
    return g;
  };
  const entityGroup = new Map();
  for (const e of entities) {
    const pk = printerKeyOf(e);
    if (pk && pk.specific) {
      const g = ensure(pk.key, pk.label, true);
      g.entities.push(e); entityGroup.set(e.id, g);
    }
  }
  const specific = [...groups.values()];
  const unassigned = [];
  const addCandidate = (g, role, e, source, raw, reason) => {
    const list = g.candidates[role] || (g.candidates[role] = []);
    const item = { entity: e.id, source, value: shortVal(raw), reason };
    if (!list.some(c => c.entity === item.entity &&
        c.source === item.source && c.reason === item.reason))
      list.push(item);
  };

  for (const e of entities) {
    const pk = printerKeyOf(e);
    const values = collectValues(e);
    const isManual = Object.values(manualIds).includes(e.id);
    let g = entityGroup.get(e.id) || null;
    if (!g && pk && !pk.specific) {
      if (specific.length === 1) g = specific[0];
      else if (specific.length === 0)
        g = ensure(pk.key, pk.label, false);
      /* sonst: mehrdeutig -> Kandidat bei jedem Drucker */
    }
    if (!g && !pk && hasStrongAttrs(e)) {
      const base = flat(e.objectId);
      g = ensure('entitaet-' + base, e.name, true);
      specific.push(g);
    }
    if (g && !g.entities.includes(e)) g.entities.push(e);
    if (g) entityGroup.set(e.id, g);

    /* Online/Verbunden-Binary: Offline-Hinweis, kein Status. */
    if (e.domain === 'binary_sensor' &&
        /(online|connected|verbindung|erreichbar)/.test(hayOf(e)) &&
        !/(printing|druckt)/.test(hayOf(e))) {
      const targets = g ? [g] : specific;
      for (const t of targets) {
        if (/^(off|false)$/i.test(e.state) && g) t.onlineOff = true;
        else if (/^(off|false)$/i.test(e.state))
          addCandidate(t, 'status', e, 'Zustand', e.state,
            'Online-Sensor ist aus, aber ohne Modell im Namen – ' +
            'bei mehreren Druckern nicht eindeutig zugeordnet');
      }
    }
    if (!values.length && e.domain !== 'camera') continue;
    if (!g) {
      if (!values.length && !isManual) continue;
      const reason = pk && !pk.specific && specific.length > 1
        ? 'Kein Modell im Namen – bei ' + specific.length +
          ' Druckern nicht eindeutig, nicht geraten (manuell zuordnen)'
        : 'Kein Drucker im Namen erkennbar – nicht geraten ' +
          '(manuell zuordnen)';
      for (const v of values) {
        unassigned.push({ entity: e.id, role: v.role,
          source: v.source, value: shortVal(v.raw), reason });
        for (const t of specific)
          addCandidate(t, v.role, e, v.source, v.raw, reason);
      }
      continue;
    }
    for (const v of values)
      g.values.push({ ...v, entity: e.id, manual: isManual &&
        manualIds[v.role] === e.id });
  }

  /* Manuelle Zuordnung: gewinnt immer; bei mehrdeutiger Entität
     eigener Eintrag statt falscher Modell-Zuordnung. */
  for (const role of ROLES) {
    const id = manualIds[role]; if (!id) continue;
    const e = byId.get(id);
    if (!e) {
      unassigned.push({ entity: id, role, source: 'manuell',
        value: '', reason: 'Manuell zugeordnet, aber Entität ist ' +
          'gerade nicht in Home Assistant vorhanden' });
      continue;
    }
    let g = entityGroup.get(id);
    if (!g && specific.length === 1) g = specific[0];
    if (!g) {
      g = ensure('manuell', 'Manuell zugeordnet', true);
      if (!g.entities.includes(e)) g.entities.push(e);
      entityGroup.set(id, g);
    }
    if (!g.values.some(v => v.entity === id && v.role === role)) {
      /* Manuell gewählte Entität auch ohne Rollen-Wort auswerten. */
      const vals = collectValues(e).filter(v => v.role === role);
      if (vals.length) g.values.push(...vals.map(v =>
        ({ ...v, entity: id, manual: true })));
      else if (validateManualRole(role, id, selectedKey)) {
        unassigned.push({ entity: id, role, source: 'manuell',
          value: '', reason: validateManualRole(role, id,
            selectedKey) });
      } else {
        const unit = e.attrs.unit_of_measurement || '';
        let value = role === 'status' ? parseStatus(e.state)
          : role === 'progress' ? parseProgress(e.state, e.objectId, unit)
          : role === 'remaining' ? parseRemaining(e.state, unit)
          : role === 'layer' || role === 'totalLayers'
            ? parseCount(e.state)
          : role === 'speed' ? parseSpeed(e.state)
          : parseTemp(role, e.state, unit);
        g.values.push({ role, entity: id, source: 'Zustand (manuell)',
          raw: e.state, value, manual: true, prio: 100,
          invalid: value === null || value === undefined
            ? 'Manuell zugeordnet, Wert aber nicht lesbar' : null });
      }
    }
    for (const v of g.values)
      if (v.entity === id && v.role === role) { v.manual = true; v.prio = 100; }
    /* Manuell zugeordnet ist nicht mehr „nicht zugeordnet“. */
    for (let i = unassigned.length - 1; i >= 0; i--)
      if (unassigned[i].entity === id && unassigned[i].role === role)
        unassigned.splice(i, 1);
    for (const grp of groups.values())
      if (grp.candidates[role])
        grp.candidates[role] = grp.candidates[role]
          .filter(c => c.entity !== id);
  }

  const printers = [];
  const suggestions = Object.fromEntries(
    [...ROLES, 'camera'].map(r => [r, []]));
  for (const g of groups.values()) {
    const chosen = {}, sources = {};
    for (const role of ROLES) {
      const vals = g.values.filter(v => v.role === role)
        .sort((a, b) => (b.prio || 0) - (a.prio || 0));
      const manualVal = vals.find(v => v.manual && !v.invalid);
      const best = manualVal || vals.find(v => !v.invalid);
      if (best) {
        chosen[role] = best.value;
        sources[role] = { entity: best.entity, source: best.source,
          manual: !!best.manual };
        if (!suggestions[role].includes(best.entity))
          suggestions[role].push(best.entity);
      }
      for (const v of vals) {
        if (v === best) continue;
        if (v.invalid) {
          addCandidate(g, role, { id: v.entity }, v.source, v.raw,
            v.invalid);
        } else if (best) {
          const differs = role === 'status'
            ? v.value.phase !== best.value.phase
            : Math.abs(v.value - best.value) > (role === 'progress' ? 1 : 2);
          if (differs)
            addCandidate(g, role, { id: v.entity }, v.source, v.raw,
              (best.manual
                ? 'Manuelle Zuordnung (' + best.entity + ') hat Vorrang'
                : 'Weitere Quelle widerspricht der bevorzugten Quelle ' +
                  best.entity + ' (' + best.source + ')') +
              ' – nicht verwendet');
        }
      }
      if (!best && manualIds[role] &&
          g.entities.some(e => e.id === manualIds[role]))
        addCandidate(g, role, { id: manualIds[role] }, 'manuell', '',
          'Manuell zugeordnet, aber aktuell kein lesbarer Wert');
    }
    /* Kamera: spezifisch zugeordnet, manuell gewinnt. */
    const cams = g.entities.filter(e => e.domain === 'camera');
    const manualCam = manualIds.camera &&
      cams.find(e => e.id === manualIds.camera);
    /* cloud_kamera (idle) schlägt kamera (unavailable):
       verfügbare Kamera gewinnt, unavailable nie automatisch. */
    const camScore = e =>
      (/^(unavailable|unknown)$/i.test(e.state) ? -10 : 10) +
      (/cloud/.test(hayOf(e)) ? 3 : 0);
    const ranked = [...cams].sort((a, b) => camScore(b) - camScore(a));
    const cam = manualCam || (ranked.length &&
      camScore(ranked[0]) > 0 &&
      (ranked.length === 1 || camScore(ranked[0]) > camScore(ranked[1]))
      ? ranked[0] : null);
    if (cam) {
      sources.camera = { entity: cam.id, source: 'Zustand',
        manual: !!manualCam };
      if (!suggestions.camera.includes(cam.id))
        suggestions.camera.push(cam.id);
    }
    for (const c of cams)
      if (c !== cam)
        addCandidate(g, 'camera', c, 'Zustand', c.state,
          manualCam ? 'Manuelle Kamera-Zuordnung hat Vorrang'
            : cam ? 'Verfügbare Druckerkamera wird genommen; andere Kamera nur per Auswahl im Drucker-Menü' : 'Mehrere Kameras für diesen Drucker – bitte manuell wählen');

    /* Offline: explizit oder alle Entitäten unavailable. */
    const states = g.entities.map(e => e.state.toLowerCase());
    const allUnavailable = states.length > 0 &&
      states.every(s => s === 'unavailable');
    const hasLive = !!(chosen.status &&
      chosen.status.phase !== 'offline') ||
      chosen.nozzle !== undefined || chosen.bed !== undefined;
    let offline = false, offlineReason = '';
    if (chosen.status && chosen.status.phase === 'offline' &&
        (chosen.status.raw !== 'unavailable' ||
         (chosen.nozzle === undefined && chosen.bed === undefined))) {
      offline = true; offlineReason = 'Status meldet offline';
    } else if (chosen.status && chosen.status.phase === 'offline') {
      addCandidate(g, 'status',
        { id: sources.status ? sources.status.entity : '' },
        sources.status ? sources.status.source : '', 'unavailable',
        'Status-Entität unavailable, aber Live-Temperaturen ' +
        'vorhanden – nicht als offline gewertet');
      chosen.status = null; delete sources.status;
    } else if (allUnavailable) {
      offline = true;
      offlineReason = 'Alle Entitäten dieses Druckers sind unavailable';
    } else if (g.onlineOff && !hasLive) {
      offline = true; offlineReason = 'Online-Sensor ist aus';
    } else if (g.onlineOff && hasLive) {
      addCandidate(g, 'status', { id: '(online-sensor)' }, 'Zustand',
        'off', 'Online-Sensor aus, aber Live-Werte vorhanden – ' +
        'Widerspruch, nicht als offline gewertet');
    }
    const status = offline
      ? { phase: 'offline', label: 'Offline' }
      : chosen.status || null;
    let progress = offline ? null
      : chosen.progress === undefined ? null : chosen.progress;
    let progressNote = '';
    if (progress !== null && progress >= 100) {
      if (!status) {
        progressNote = '100 % ohne Status – vermutlich alter Stand, ' +
          'deshalb nicht als Fortschritt angezeigt';
        addCandidate(g, 'progress',
          { id: sources.progress ? sources.progress.entity : '' },
          sources.progress ? sources.progress.source : '', '100',
          progressNote);
        progress = null;
      } else if (status.phase === 'bereit' || status.phase === 'aus') {
        progressNote = 'letzter Druck 100 %';
      }
    } else if (progress !== null && !status && progress > 0) {
      progressNote = 'ohne Status';
    }
    const temps = { nozzle: offline ? null
        : chosen.nozzle === undefined ? null : chosen.nozzle,
      bed: offline ? null
        : chosen.bed === undefined ? null : chosen.bed,
      chamber: offline ? null
        : chosen.chamber === undefined ? null : chosen.chamber };
    const tempText = r => temps[r] === null ? '–'
      : fmtNum(temps[r]) + ' °C';
    const extra = r => offline || chosen[r] === undefined
      ? null : chosen[r];
    const remaining = extra('remaining'), layer = extra('layer'),
      totalLayers = extra('totalLayers'), speed = extra('speed');
    const parts = [status ? status.label : 'Status unbekannt'];
    if (progress !== null)
      parts.push(progressNote === 'letzter Druck 100 %'
        ? 'letzter Druck 100 %'
        : 'Fortschritt ' + fmtNum(progress) + ' %' +
          (progressNote ? ' (' + progressNote + ')' : ''));
    parts.push('Düse ' + tempText('nozzle'),
      'Bett ' + tempText('bed'), 'Kammer ' + tempText('chamber'));
    if (layer !== null)
      parts.push('Schicht ' + layer +
        (totalLayers !== null ? ' von ' + totalLayers : ''));
    else if (totalLayers !== null)
      parts.push('Schichten gesamt ' + totalLayers);
    if (remaining !== null) parts.push(fmtRemaining(remaining));
    if (speed !== null)
      parts.push('Druckgeschwindigkeit ' + fmtNum(speed) + ' mm/s');
    for (const r of Object.keys(g.candidates))
      g.candidates[r] = g.candidates[r].slice(0, 8);
    printers.push({ key: g.key, name: g.label, specific: g.specific,
      offline, offlineReason,
      phase: status ? status.phase : 'unbekannt',
      statusLabel: status ? status.label : 'Status unbekannt',
      progress, progressNote, temps, remaining, layer,
      totalLayers, speed, sources,
      candidates: g.candidates,
      entityIds: g.entities.map(e => e.id),
      display: g.label + ': ' + parts.join(' · ') +
        (offline ? ' · keine Live-Werte' : '') });
  }
  printers.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { printers, unassigned: unassigned.slice(0, 40), suggestions };
}

/* Diagnose-Zeilen je Drucker/Rolle inkl. Kandidaten-Gründen. */
function formatPrinterDiagnosis(analysis) {
  if (!analysis || !analysis.printers || !analysis.printers.length)
    return ['Drucker-Erkennung: kein Drucker erkannt. ' +
      'Ist die Anycubic-/Drucker-Integration in Home Assistant ' +
      'eingerichtet? Kandidaten unten prüfen / manuell zuordnen.'];
  const lines = ['Drucker-Erkennung (Status/Temperaturen):'];
  for (const p of analysis.printers) {
    lines.push('- ' + p.display);
    const src = Object.entries(p.sources || {})
      .map(([r, s]) => ROLE_LABEL[r] + ': ' + s.entity +
        ' (' + s.source + (s.manual ? ', manuell' : '') + ')');
    lines.push('  Zugeordnet: ' +
      (src.length ? src.join('; ') : 'nichts sicher zugeordnet'));
    for (const role of [...ROLES, 'camera']) {
      const cands = (p.candidates || {})[role] || [];
      if (!cands.length) continue;
      lines.push('  Kandidaten ' + ROLE_LABEL[role] +
        ' (nicht zugeordnet):');
      for (const c of cands)
        lines.push('    · ' + c.entity + ' [' + c.source +
          (c.value ? ' = ' + c.value : '') + '] – ' + c.reason);
    }
  }
  if (analysis.unassigned && analysis.unassigned.length) {
    lines.push('Nicht zugeordnete Kandidaten (kein Drucker sicher):');
    for (const c of analysis.unassigned.slice(0, 20))
      lines.push('  · ' + ROLE_LABEL[c.role] + ': ' + c.entity +
        ' [' + c.source + (c.value ? ' = ' + c.value : '') +
        '] – ' + c.reason);
  }
  return lines;
}

module.exports = { analyzePrinters, formatPrinterDiagnosis,
  sanitizeAttrs, normEntity, isRelevantEntity, printerKeyOf,
  entityRole, attrRole, parseStatus, parseTemp, parseProgress,
  parseRemaining, parseCount, parseSpeed, fmtRemaining,
  validateManualRole, sanitizeManualRoles,
  collectValues, ROLES, ROLE_LABEL, isPrinterCamera,
  isReadyPhase, readyBlocker };
