'use strict';
/* Etappe C: Home-Assistant-Brücke + Benachrichtigungen + Kamera.
   Nutzer druckt über die Cloud (Drucker bleibt im Anycubic-Konto und
   in Home Assistant); diese Brücke steuert über sein eigenes Home
   Assistant (Integration hass-anycubic_cloud_v3, Domain
   anycubic_ha_integration) statt über LAN – kein LAN-Modus nötig.
   Kein Anycubic-Secret in der App.

   Token-Sicherheit: Der Long-Lived Token wird nur hier ins
   Passwort-Feld getippt und sofort an Java übergeben
   (Android.haSave). Dort liegt er verschlüsselt im Android Keystore;
   alle HA-Aufrufe laufen in Java (HaClient). Diese Oberfläche
   bekommt den Token nie zurück, speichert ihn nicht (kein
   localStorage), zeigt ihn nie an und er kommt nie in Sicherung,
   Verlauf oder Fehlermeldungen.

   Ablauf Upload+Start strikt getrennt: 1) G-Code an Home Assistant
   hochladen (/api/file_upload, startet nichts), 2) ausdrückliche
   Start-Bestätigung (eine Bestaetigung, keine Haken), dann ein
   print_and_upload-Aufruf der Integration. Kein Auto-Start/Retry. */

/* ---------- Reine Logik (Node-testbar) ---------- */

var HA_UPLOAD_WARN_BYTES = 10 * 1024 * 1024;
var HA_UPLOAD_MAX_BYTES = 15 * 1024 * 1024 + 512 * 1024;
var HA_DOMAIN = 'anycubic_ha_integration';
/* Zeitlimit für lesende HA-Aufrufe in der Oberfläche. Ohne dieses
   Limit blieb „wird geladen …“ stehen, wenn die Java-Antwort nie
   ankam. Aktionen (Upload/Start/Steuerung) bekommen bewusst kein
   kurzes UI-Zeitlimit, weil sie schon angekommen sein könnten. */
var HA_STATUS_TIMEOUT_MS = 10000;
var HA_REQUEST_TIMEOUTS_MS = { states: HA_STATUS_TIMEOUT_MS,
  services: 10000, camera: 12000, test: 32000, discovery: 30000 };

function haNormalizeUrl(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  return s.replace(/\/+$/, '');
}

/* Gleiche Regel wie in Java (HaLogic): http nur im Heimnetz. */
function haUrlProblem(raw, label) {
  var s = String(raw || '').trim();
  if (!s) return null;
  var url = haNormalizeUrl(s);
  var m = /^(https?):\/\/([^\/:?#@\s]+)(?::(\d+))?(\/\S*)?$/i.exec(url);
  if (!m) {
    return label + ': Bitte eine gültige Adresse eintragen, z. B. ' +
      'http://192.168.1.10:8123 oder https://ha.deine-domain.de.';
  }
  if (m[3] && (Number(m[3]) < 1 || Number(m[3]) > 65535)) {
    return label + ': Der Port stimmt nicht.';
  }
  if (m[1].toLowerCase() === 'http' && !haIsLocalHost(m[2])) {
    return label + ': http geht nur zuhause im Heimnetz. Für eine ' +
      'Adresse von fern bitte https:// nehmen, sonst ginge der Token ' +
      'unverschlüsselt durchs Internet.';
  }
  return null;
}
function haIsLocalHost(host) {
  var h = String(host || '').toLowerCase();
  if (h === 'localhost' || /\.(local|lan|home|internal)$/.test(h) ||
      h.indexOf('.') < 0) return true;
  var parts = h.split('.').map(Number);
  if (parts.length !== 4 || parts.some(function (n) {
    return isNaN(n) || n < 0 || n > 255;
  })) return false;
  return parts[0] === 10 || parts[0] === 127 ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127);
}

function haStateClass(raw) {
  var s = String(raw === null || raw === undefined ? '' : raw)
    .trim().toLowerCase();
  /* Enum-Schreibweisen wie „PrintStatus.PRINTING“ / „state: idle“. */
  s = s.replace(/^(print|printer|device|machine|job)?_?(status|state)[.:\s_-]+/, '');
  if (!s || s === 'unknown' || s === 'none' || s === 'null' ||
      s === '-' || s === 'online' || s === 'connected' ||
      s === 'verbunden') {
    return 'unknown';
  }
  /* unavailable heißt in HA: Entität/Gerät meldet sich nicht –
     das ist ehrlich „Offline“, nicht nur „Unbekannt“. */
  if (s === 'unavailable' || /^(offline|off|disconnected|not_connected|unreachable|power_off|ausgeschaltet|getrennt)$/.test(s)) {
    return 'offline';
  }
  if (/paus/.test(s)) return 'paused';
  if (/finish|complete|completed|done|fertig|success|succeeded|erfolgreich/.test(s)) return 'finished';
  if (/fail|error|fehler|abort|cancel|stopped|stoped|gestoppt|abgebrochen/.test(s)) {
    return 'failed';
  }
  if (s.indexOf('print') >= 0 || s.indexOf('druck') >= 0 ||
      ['busy', 'preheating', 'heating', 'leveling', 'preparing',
       'downloading', 'checking', 'resuming', 'in_progress',
       'working', 'active',
       /* print_status-Werte der Integration */
       'running', 'prepare', 'slicing'].indexOf(s) >= 0) {
    return 'printing';
  }
  if (['available', 'idle', 'ready', 'bereit', 'standby', 'on', 'free', 'frei',
       'waiting', 'wartet'].indexOf(s) >= 0) {
    return 'idle';
  }
  return 'unknown';
}
/* Fortschritt nur mit sicherem Status anzeigen: bei
   unbekannt/offline/leer ist eine Zahl (z. B. alte 100 %)
   irreführend und wird verworfen. */
function haProgressUsable(state) {
  return ['printing', 'paused', 'finished', 'failed']
    .indexOf(state) >= 0;
}
function haIsReadyState(state) {
  return ['idle', 'finished'].indexOf(haStateClass(state)) >= 0 ||
    ['idle', 'finished'].indexOf(state) >= 0;
}
function haReadyBlocker(printerName, status) {
  var name = printerName || 'Drucker';
  var raw = status && (status.rawState || status.stateLabel || status.state);
  if (status && haIsReadyState(status.state)) return '';
  return name + ' ist nicht bereit (Status: ' +
    (raw || 'unbekannt') + '). Es wurde nichts hochgeladen ' +
    'und nichts gestartet.';
}
function haSanitizeStatus(status) {
  if (!status || typeof status !== 'object') return status;
  var out = Object.assign({}, status);
  if (!haProgressUsable(out.state)) {
    out.progress = null;
    out.remainingSec = null;
    out.etaTs = null;
  }
  if (out.state === 'offline') {
    out.online = false;
    out.stateLabel = 'Offline';
    out.nozzle = null; out.nozzleTarget = null;
    out.bed = null; out.bedTarget = null;
    out.chamber = null; out.chamberTarget = null;
    out.layer = null; out.totalLayers = null;
    out.fileName = '';
  }
  return out;
}
var HA_STATE_LABELS = {
  printing: 'Druckt', paused: 'Pausiert', finished: 'Fertig',
  failed: 'Fehler / abgebrochen', idle: 'Bereit', offline: 'Offline',
  unknown: 'Unbekannt'
};

/* Benachrichtigungs-würdiger Wechsel (wie HaLogic.transitionEvent). */
function haTransitionEvent(prevClass, nextClass) {
  if (!prevClass || !nextClass || prevClass === nextClass) return null;
  if (prevClass !== 'printing' && prevClass !== 'paused') return null;
  if (nextClass === 'finished') return 'fertig';
  if (nextClass === 'idle' && prevClass === 'printing') return 'fertig';
  if (nextClass === 'paused') return 'pausiert';
  if (nextClass === 'failed') return 'fehler';
  return null;
}

function haEntityText(e) {
  var attrs = (e && e.attributes) || {};
  /* Nur harmlose Namensfelder: manche Integrationen legen Hersteller/
     Modell/Gerätename in Attribute, auch wenn die Entität umbenannt
     wurde. Keine Token-/Zugangsdaten-Felder übernehmen. */
  var extra = [attrs.friendly_name, attrs.manufacturer, attrs.brand,
    attrs.model, attrs.device_name, attrs.printer_name,
    attrs.printer_model, attrs.device_model, attrs.model_name,
    attrs.printer_type, attrs.device_type].filter(Boolean).join(' ');
  return (String((e && e.entity_id) || '') + ' ' + extra).toLowerCase();
}
function haIsAnycubicEntity(e) {
  var t = haEntityText(e);
  if (/anycubic|kobra/.test(t)) return true;
  /* Umbenannte Geräte („S1 Status“, „K3 V2 Fortschritt“,
     „Mein S1 …“, „Mein Kobra 3 …“): nur mit eindeutigem
     Drucker-Wort, damit z. B. ein Raum-Sensor „S1 Temperatur“
     nicht als Drucker gilt. „Mein S1“ ist des Nutzers S1,
     „Mein Kobra 3“ dagegen sein Kobra 3 V2. */
  var model = /(^|[ _.-])s[ _-]?1([ _.-]|$)|(^|[ _.-])k[ _-]?3[ _-]?v[ _-]?2([ _.-]|$)|(^|[ _.-])3[ _-]?v[ _-]?2([ _.-]|$)|charlie/.test(t);
  var printerWord = /status|state|print|druck|progress|fortschritt|nozzle|hotend|bed|bett|chamber|kammer|online|camera|kamera|ace|filament|pause|resume|cancel|einstellen|soll|schicht|layer|restzeit|remaining|geschwindigkeit|speed|isttemperatur|betttemperatur|duesentemperatur|düse|duese|fach|cloud/.test(t);
  return model && printerWord;
}
function haGuessPrinterText(t) {
  /* „Mein Kobra 3“ ist der Kobra 3 V2, „Mein S1“ der S1.
     Steht beides im Text (z. B. friendly_name/Modell-Attribut
     des anderen Druckers), entscheidet der Gerätename, nicht
     ein loses „s1“ irgendwo im Rest. */
  var charlieDruck = /charlie[ _-]+druck/.test(t);
  var charliesS1 = /charlies[ _-]+s[ _-]?1/.test(t);
  if (charlieDruck && !charliesS1) return 'k3v2';
  if (charliesS1 && !charlieDruck) return 's1';
  var s1 = /kobra[ _-]?s[ _-]?1|(^|[ _.-])s[ _-]?1([ _.-]|$)/.test(t);
  var k3 = /kobra[ _-]?3|kobra3|(^|[ _.-])k[ _-]?3[ _-]?v[ _-]?2([ _.-]|$)/.test(t) ||
    (/anycubic|kobra/.test(t) &&
      /(^|[ _.-])3[ _-]?v[ _-]?2([ _.-]|$)/.test(t));
  if (k3 && !s1) return 'k3v2';
  if (s1 && !k3) return 's1';
  if (k3 && s1) return ''; /* widersprüchlich: nicht raten */
  if (/charlie/.test(t)) return 's1';
  return '';
}
function haGuessPrinter(e) {
  /* Strikt je Drucker: die entity_id entscheidet zuerst.
     friendly_name/Modell-Attribute dürfen eine Entität nie
     zum anderen Drucker ziehen (vertauschte Rollen). Nur wenn
     die ID nichts hergibt, zählt der übrige Text. */
  var id = String((e && e.entity_id) || '').toLowerCase();
  var fromId = haGuessPrinterText(id);
  if (fromId) return fromId;
  return haGuessPrinterText(haEntityText(e));
}
/* Passt eine gespeicherte Zuordnung strikt zu Drucker+Rolle?
   Klar fremder Drucker oder klar falsche Rolle (z. B. number-
   Ziel als Bett-Ist) ist falsch und wird korrigiert, auch wenn
   sie früher automatisch gespeichert wurde. Unklar = behalten
   (manuelle Zuordnung gewinnt weiter). */
function haMappingEntryOk(entityId, printerKey, role, entity) {
  if (!entityId) return true;
  var e = entity || { entity_id: entityId, attributes: {} };
  var guess = haGuessPrinter(e);
  if (guess && printerKey && guess !== printerKey) return false;
  var detected = haEntityRole(e);
  if (!role || detected === role) return true;
  var idName = String(entityId).toLowerCase();
  /* ACE-Trocknung ist nie Druck-Restzeit/Ende, Lüfter nie
     Druckgeschwindigkeit, binary_sensor nie Status-Ist. */
  if ((role === 'remaining' || role === 'eta') &&
      /ace|trocknung|drying|trockner/.test(idName)) return false;
  if (role === 'speed' &&
      /lufter|luefter|lüfter|fan|cooling/.test(idName)) return false;
  if (role === 'status' &&
      idName.indexOf('binary_sensor.') === 0) return false;
  if (!detected) return true;
  /* Kamera als Attribut-Träger bleibt erlaubt. */
  if (detected === 'camera') return true;
  if ((role === 'speed' && detected === 'fan') ||
      (role === 'fan' && detected === 'speed')) return false;
  /* Ist/Ziel-Vertauschung (number als Bett-Ist) ist falsch. */
  var temps = ['nozzle', 'nozzleTarget', 'bed', 'bedTarget',
    'chamber', 'chamberTarget'];
  if (temps.indexOf(role) >= 0 && temps.indexOf(detected) >= 0)
    return false;
  var core = ['status', 'progress', 'layer', 'totalLayers',
    'remaining', 'eta', 'fileName'];
  if (core.indexOf(role) >= 0 && core.indexOf(detected) >= 0)
    return false;
  return true;
}

/* ---------- Werte aus Attributen alternativer Entitäten ----------
   Manche Integrationen legen Status/Temperaturen/Fortschritt nicht
   als eigene Sensoren an, sondern als Attribute an einer anderen
   Entität (sensor/binary_sensor/camera/…). Gelesen werden nur
   klar benannte Schlüssel und nur an Entitäten, die sicher zum
   Drucker gehören (manuell zugeordnet oder eindeutig erkannt).
   Unsichere Träger landen als Kandidaten in der Diagnose. */
var HA_ATTR_KEYS = {
  status: ['print_status', 'printer_status', 'device_status',
    'machine_status', 'job_status', 'current_status', 'print_state',
    'printer_state', 'device_state', 'machine_state', 'job_state',
    'current_state', 'status', 'state'],
  progress: ['print_progress', 'job_progress', 'progress_percent',
    'progress_percentage', 'percent_complete', 'print_percentage',
    'completion_percentage', 'progress', 'percentage', 'percent',
    'completion'],
  nozzle: ['nozzle_temperature', 'nozzle_temp',
    'nozzle_current_temperature', 'current_nozzle_temperature',
    'hotend_temperature', 'hotend_temp', 'extruder_temperature',
    'extruder_temp', 'tool_temperature', 'tool_temp', 'nozzle',
    'hotend'],
  nozzleTarget: ['nozzle_target_temperature',
    'target_nozzle_temperature', 'nozzle_target_temp',
    'nozzle_temperature_target', 'nozzle_target', 'nozzle_setpoint',
    'hotend_target_temperature', 'target_hotend_temperature',
    'hotend_target', 'extruder_target_temperature',
    'target_extruder_temperature', 'extruder_target'],
  bed: ['bed_temperature', 'bed_temp', 'bed_current_temperature',
    'current_bed_temperature', 'hotbed_temperature', 'hotbed_temp',
    'heated_bed_temperature', 'build_plate_temperature',
    'platform_temperature', 'bed', 'hotbed'],
  bedTarget: ['bed_target_temperature', 'target_bed_temperature',
    'bed_target_temp', 'bed_temperature_target', 'bed_target',
    'bed_setpoint', 'hotbed_target_temperature',
    'target_hotbed_temperature', 'hotbed_target',
    'heated_bed_target_temperature'],
  chamber: ['chamber_temperature', 'chamber_temp',
    'chamber_current_temperature', 'current_chamber_temperature',
    'enclosure_temperature', 'enclosure_temp', 'chamber'],
  chamberTarget: ['chamber_target_temperature',
    'target_chamber_temperature', 'chamber_target_temp',
    'chamber_target', 'chamber_setpoint',
    'enclosure_target_temperature'],
  remaining: ['remaining_time', 'time_remaining', 'print_time_left',
    'time_left', 'remaining', 'eta_seconds'],
  eta: ['eta', 'finish_time', 'end_time', 'completion_time',
    'estimated_finish_time', 'estimated_end_time'],
  layer: ['current_layer', 'layer_current', 'current_layer_number',
    'layer'],
  totalLayers: ['total_layers', 'total_layer', 'layer_count',
    'total_layer_count', 'total_layer_number'],
  fileName: ['file_name', 'filename', 'job_name', 'task_name',
    'current_file', 'print_file', 'gcode_file'],
  fan: ['fan_speed', 'fan_percentage', 'part_cooling_fan',
    'cooling_fan_speed', 'fan'],
  speed: ['print_speed', 'speed_factor', 'speed_percentage', 'speed'],
  flow: ['flow_rate', 'flow_percentage', 'extrusion_rate', 'flow'],
  online: ['online', 'is_online', 'connected', 'is_connected',
    'device_online', 'printer_online']
};
var HA_ATTR_NESTED = ['printer', 'device', 'current_job', 'job',
  'print', 'data', 'status_info', 'temperatures', 'temperature'];
var HA_SECRET_KEY_RE =
  /token|passw|secret|api[_-]?key|authorization|cookie|credential|access/i;
/* Einen Attributwert holen, auch aus einem verschachtelten Objekt
   (z. B. attributes.printer.nozzle_temp) oder einem Wert-Objekt
   (z. B. nozzle_temperature: {current: 210, target: 250}). */
function haAttrRaw(attrs, keys, depth) {
  if (!attrs || typeof attrs !== 'object' || depth > 2) return undefined;
  for (var i = 0; i < keys.length; i++) {
    var v = attrs[keys[i]];
    if (v !== undefined && v !== null && v !== '' &&
        !HA_SECRET_KEY_RE.test(keys[i])) return v;
  }
  for (var j = 0; j < HA_ATTR_NESTED.length; j++) {
    var nested = attrs[HA_ATTR_NESTED[j]];
    if (nested && typeof nested === 'object' &&
        !Array.isArray(nested)) {
      var found = haAttrRaw(nested, keys, (depth || 0) + 1);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}
/* Generische Schlüssel nur verschachtelt (printer.status,
   job.progress) – dort ist der Zusammenhang eindeutig. */
function haAttrNestedRaw(attrs, keys) {
  if (!attrs || typeof attrs !== 'object') return undefined;
  for (var j = 0; j < HA_ATTR_NESTED.length; j++) {
    var nested = attrs[HA_ATTR_NESTED[j]];
    if (nested && typeof nested === 'object' &&
        !Array.isArray(nested)) {
      var found = haAttrRaw(nested, keys, 1);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}
function haAttrScalar(v, target) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    var keys = target
      ? ['target', 'setpoint', 'goal', 'target_temperature']
      : ['current', 'value', 'temperature', 'temp', 'actual'];
    for (var i = 0; i < keys.length; i++) {
      if (v[keys[i]] !== undefined && v[keys[i]] !== null) {
        return v[keys[i]];
      }
    }
    return undefined;
  }
  return v;
}
function haProgressNum(v, unit) {
  var n = haNum(haAttrScalar(v));
  if (n === null) return null;
  if (String(unit || '') !== '%' && n > 0 && n < 1) n = n * 100;
  if (n < 0 || n > 100) return null;
  return Math.round(n * 10) / 10;
}
function haTempNum(v, role) {
  var target = /Target$/.test(role || '');
  var n = haNum(haAttrScalar(v, target));
  if (n === null) return null;
  var max = /nozzle/.test(role || '') ? 400 : 200;
  return (n >= -20 && n <= max) ? n : null;
}
/* Alle Rollen, für die diese Entität Attributwerte trägt. */
function haAttrRoles(e) {
  var attrs = (e && e.attributes) || {};
  var roles = [];
  Object.keys(HA_ATTR_KEYS).forEach(function (role) {
    var v = haAttrRaw(attrs, HA_ATTR_KEYS[role], 0);
    if (v === undefined) return;
    if (role === 'status') {
      if (haStateClass(haAttrScalar(v)) !== 'unknown' ||
          String(haAttrScalar(v) || '').trim()) roles.push(role);
    } else if (role === 'progress') {
      if (haProgressNum(v) !== null) roles.push(role);
    } else if (/nozzle|bed|chamber/.test(role)) {
      if (haTempNum(v, role) !== null) roles.push(role);
    } else if (role === 'online') {
      if (haBoolValue(v) !== null) roles.push(role);
    } else {
      roles.push(role);
    }
  });
  return roles;
}
function haBoolValue(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  var s = String(v === null || v === undefined ? '' : v)
    .trim().toLowerCase();
  if (['on', 'true', 'yes', 'ja', 'online', 'connected',
       'verbunden'].indexOf(s) >= 0) return true;
  if (['off', 'false', 'no', 'nein', 'offline', 'disconnected',
       'unavailable', 'getrennt'].indexOf(s) >= 0) return false;
  return null;
}

/* Rolle einer Entität erkennen, robust gegen Namensunterschiede.
   Temperatur-Rollen auch ohne „temp“ im Namen, wenn Einheit/
   Geräteklasse oder der exakte Name („…_nozzle“, „Düse“) es
   eindeutig macht – aber nie bei ACE/Slot/Feuchtigkeit/Lüfter. */
function haEntityRole(e) {
  var id = String((e && e.entity_id) || '');
  var domain = id.split('.')[0];
  var name = id.slice(domain.length + 1);
  var t = haEntityText(e);
  var attrs = (e && e.attributes) || {};
  var unit = String(attrs.unit_of_measurement || '');
  var isTempUnit = /°\s*c|°\s*f|celsius|fahrenheit/i.test(unit) ||
    attrs.device_class === 'temperature';
  if (domain === 'camera') return 'camera';
  if (domain === 'button') {
    if (/resume|continue|fortsetz|weiter/.test(t)) return 'resume';
    if (/pause|pausier/.test(t)) return 'pause';
    if (/cancel|stop|abort|abbrech/.test(t)) return 'cancel';
    return '';
  }
  if (domain === 'binary_sensor') {
    if (/printing|druckt|druck_lauft|druck_laeuft|druck_läuft|druck läuft|is_print|print_status|printer_status/.test(t)) {
      return 'printing';
    }
    if (/online|connected|verbunden|connectivity/.test(t) ||
        attrs.device_class === 'connectivity') return 'online';
    return '';
  }
  if (domain === 'fan') return 'fan';
  if (domain !== 'sensor' && domain !== 'number' &&
      domain !== 'input_number') return '';
  var aceLike = /ace|slot|fach|filament|spool|humidity|feuchtigkeit|trocknung|drying|trockner/.test(name);
  if (!aceLike &&
      /progress|fortschritt|percent_complete|print_percentage|job_percentage|completion_percentage|progress_percent/.test(t)) {
    return 'progress';
  }
  /* number/input_number ist in HA immer ein einstellbarer
     Sollwert, nie ein Ist-Sensor – auch wenn er nur
     „…_betttemperatur“ heißt. Ist kommt nur vom sensor. */
  var isTarget = domain === 'number' || domain === 'input_number' ||
    (/target|setpoint|set_point|ziel|goal|einstellen|soll|set_(nozzle|bed|hotbed)_temperature/.test(t) &&
    !/isttemperatur|ist_temperatur/.test(t));
  var fanLike = /fan|lüfter|luefter|lufter|cooling/.test(name) ||
    /lüfter|luefter|lufter/.test(t);
  if (!fanLike && !aceLike) {
    var nozzleWord = /nozzle|hotend|extruder|düse|duese|duesen/.test(t);
    var bedWord = /hotbed|heated_bed|build_plate|bed|bett/.test(t) &&
      !/bed_level|leveling|mesh/.test(name);
    var chamberWord = /chamber|kammer|enclosure/.test(t);
    var tempWord = /temp|temperatur|einstellen|soll|ist/.test(t);
    var exactTemp = /(^|_)(nozzle|hotend|extruder|bed|hotbed|chamber|bett|duese|düse)(_target|_setpoint|_einstellen|_soll|_ist)?$/
      .test(name) || /einstellen|soll|isttemperatur|betttemperatur|duesentemperatur/.test(name);
    if ((nozzleWord || bedWord || chamberWord) &&
        (tempWord || isTempUnit || exactTemp || isTarget)) {
      if (nozzleWord) return isTarget ? 'nozzleTarget' : 'nozzle';
      if (bedWord) return isTarget ? 'bedTarget' : 'bed';
      return isTarget ? 'chamberTarget' : 'chamber';
    }
  }
  if (fanLike && !/temp/.test(name)) return 'fan';
  /* number.*_einstellen ist Sollwert, nie Ist-Geschwindigkeit/
     Flow/Restzeit/Schicht. */
  if (isTarget && domain !== 'sensor') return '';
  if (!aceLike && /flow|extrusion.*rate|fluss/.test(name)) return 'flow';
  if (!aceLike && /speed|geschwindigkeit/.test(name)) return 'speed';
  if (!aceLike &&
      /eta|finish|end_time|completion|fertig.*zeit|ende/.test(name) &&
      /time|zeit|eta|at$/.test(name)) return 'eta';
  if (!aceLike && /remaining|remain|time_left|restzeit/.test(name)) {
    return 'remaining';
  }
  if (!aceLike &&
      /total.*layer|layer.*total|schichten_gesamt|gesamt.*schicht|schicht.*gesamt/.test(name)) {
    return 'totalLayers';
  }
  if (!aceLike && /current.*layer|layer|schicht/.test(name)) {
    return 'layer';
  }
  if (/(file|job|task|datei)/.test(name) &&
      (/name/.test(name) || /current_file|gcode_file/.test(name))) {
    return 'fileName';
  }
  if (!aceLike &&
      /print_status|printer_status|device_status|machine_status|job_status|current_state|print_state|printer_state|device_state|status|state|zustand/.test(t)) {
    return 'status';
  }
  if (!aceLike && /(^|_)(current_stage|print_stage|stage)$/.test(name) &&
      haStateClass(e && e.state) !== 'unknown') {
    return 'status';
  }
  if (/(^|_)(online|connected|is_online|is_connected)$/.test(name)) {
    return 'online';
  }
  if (/(^|_)(printing|is_printing)$/.test(name)) return 'printing';
  return '';
}

/* Kandidaten je Drucker/Rolle für die Diagnose: was käme infrage,
   wurde aber (noch) nicht zugeordnet – und warum. Automatisch
   zugeordnet wird nur, was sicher Anycubic + sicher dieser
   Drucker + eindeutige Rolle ist. Alles andere bleibt Kandidat
   für die manuelle Zuordnung (keine Fehlzuordnung). */
var HA_CORE_ROLES = ['status', 'progress', 'nozzle', 'nozzleTarget',
  'bed', 'bedTarget', 'chamber', 'chamberTarget', 'online',
  'printing', 'camera', 'remaining', 'eta', 'layer', 'totalLayers',
  'fileName'];
function haCandidateInfo(states, mapping) {
  var map = mapping || {};
  var discovered = haDiscoverEntities(states || []);
  var details = [];
  var byPrinterRole = { s1: {}, k3v2: {}, unclear: {} };
  var addDetail = function (d) {
    details.push(d);
    var bucket = byPrinterRole[d.printer || 'unclear'];
    d.roles.forEach(function (role) {
      if (!bucket[role]) bucket[role] = [];
      bucket[role].push(d);
    });
  };
  (states || []).forEach(function (e) {
    if (!e || !e.entity_id) return;
    var role = haEntityRole(e);
    var attrRoles = haAttrRoles(e);
    var roles = [];
    if (role) roles.push(role);
    attrRoles.forEach(function (r) {
      if (roles.indexOf(r) < 0) roles.push(r);
    });
    var isAny = haIsAnycubicEntity(e);
    var printer = isAny ? haGuessPrinter(e) : '';
    var t = haEntityText(e);
    var printerLike = /print|druck|nozzle|hotend|bed|bett|chamber|kammer|ace|filament|kobra|anycubic/.test(t) ||
      attrRoles.some(function (r) {
        return ['status', 'progress', 'nozzle', 'bed', 'chamber']
          .indexOf(r) >= 0;
      });
    if (!roles.length || (!isAny && !printerLike)) return;
    if (!isAny && !role && !attrRoles.length) return;
    var manualFor = '';
    var manualRole = '';
    ['s1', 'k3v2'].forEach(function (key) {
      Object.keys(map[key] || {}).forEach(function (r) {
        if (map[key][r] === e.entity_id) {
          manualFor = key; manualRole = r;
        }
      });
    });
    var assignedRole = '';
    if (printer && role &&
        discovered.byPrinter[printer][role] === e.entity_id) {
      assignedRole = role;
    }
    var state = String(e.state === undefined ? '' : e.state);
    var reasons = [];
    if (manualFor) {
      reasons.push('manuell zugeordnet (' +
        (manualFor === 's1' ? 'Kobra S1 Combo' : 'Kobra 3 V2') +
        ', Rolle ' + manualRole + ')');
    } else if (assignedRole) {
      reasons.push('automatisch zugeordnet (Rolle ' +
        assignedRole + ')');
    } else if (!isAny) {
      reasons.push('kein Anycubic-/Kobra-Merkmal – nur manuell ' +
        'zuordnen, wenn es wirklich dieser Drucker ist');
    } else if (!printer) {
      reasons.push('Anycubic erkannt, aber Drucker unklar ' +
        '(S1 oder K3 V2 steht nirgends) – nur manuell zuordnen');
    } else if (role && discovered.byPrinter[printer][role]) {
      reasons.push('Rolle ' + role + ' schon an ' +
        discovered.byPrinter[printer][role] +
        ' vergeben – Doppeltreffer, nur manuell wechseln');
    } else if (!role && attrRoles.length) {
      reasons.push('keine eigene Rolle, trägt aber Werte in ' +
        'Attributen (' + attrRoles.join(', ') +
        ') – werden gelesen, solange sie eindeutig sind');
    } else {
      reasons.push('Rolle nicht sicher erkannt – nur manuell ' +
        'zuordnen');
    }
    if (state === 'unavailable') {
      reasons.push('Zustand unavailable (meldet sich nicht)');
    } else if (state === 'unknown' || state === '') {
      reasons.push('Zustand unknown/leer (kein aktueller Wert)');
    }
    if (attrRoles.length && role &&
        attrRoles.some(function (r) { return r !== role; })) {
      reasons.push('zusätzliche Attribut-Werte: ' +
        attrRoles.filter(function (r) { return r !== role; })
          .join(', '));
    }
    addDetail({
      entityId: e.entity_id,
      name: String((e.attributes &&
        e.attributes.friendly_name) || e.entity_id),
      printer: printer, role: role, attrRoles: attrRoles,
      roles: roles, state: state.slice(0, 80),
      assigned: !!(manualFor || assignedRole),
      manual: !!manualFor,
      reason: reasons.join('; ')
    });
  });
  return { details: details, byPrinterRole: byPrinterRole,
    discovered: discovered };
}

/* Entitäten entdecken: Anycubic-Kandidaten + alle Kameras. */
function haDiscoverEntities(states) {
  var out = { anycubic: [], cameras: [], candidates: [],
    byPrinter: { s1: {}, k3v2: {} }, uncertain: [] };
  (states || []).forEach(function (e) {
    if (!e || !e.entity_id) return;
    var role = haEntityRole(e);
    if (e.entity_id.indexOf('camera.') === 0) {
      out.cameras.push(e);
      if (!haIsAnycubicEntity(e)) {
        /* Kamera mit Drucker-Attributen als Kandidat vormerken,
           aber nie automatisch zuordnen. */
        if (haAttrRoles(e).length &&
            /print|druck|nozzle|kobra|anycubic/.test(haEntityText(e))) {
          out.candidates.push(e);
        }
        return;
      }
    } else if (!haIsAnycubicEntity(e)) {
      /* Für die manuelle Zuordnung vormerken, wenn es nach Drucker
         aussieht – aber nicht automatisch zuordnen (Fehlzuordnung). */
      if ((role || haAttrRoles(e).length) &&
          /print|druck|nozzle|hotend|bed|bett|chamber|kammer|ace|filament/.test(
              haEntityText(e))) out.candidates.push(e);
      else if (haAttrRoles(e).some(function (r) {
          return ['status', 'nozzle', 'bed', 'chamber']
            .indexOf(r) >= 0;
        }) && /drucker|printer/.test(haEntityText(e))) {
        out.candidates.push(e);
      }
      return;
    }
    out.anycubic.push(e);
    out.candidates.push(e);
    if (!role) return;
    var printer = haGuessPrinter(e);
    if (!printer) {
      if (role !== 'camera') out.uncertain.push(e.entity_id);
      return;
    }
    /* Bewertung statt Reihenfolge: verfügbare Entität schlägt
       unavailable, cloud_kamera (idle) schlägt kamera
       (unavailable), sensor-Ist schlägt number, exakte Namen
       (aktueller_status, aktuelle_schicht/current_layer,
       betttemperatur) schlagen generische. */
    var score = haRoleScore(e, role);
    var slot = out.byPrinter[printer];
    var best = slot._score || (slot._score = {});
    if (!slot[role] || score > (best[role] === undefined
        ? -Infinity : best[role])) {
      if (slot[role] && slot[role] !== e.entity_id)
        out.uncertain.push(slot[role]);
      slot[role] = e.entity_id;
      best[role] = score;
    } else if (slot[role] !== e.entity_id) {
      out.uncertain.push(e.entity_id);
    }
  });
  ['s1', 'k3v2'].forEach(function (key) {
    delete out.byPrinter[key]._score;
  });
  return out;
}
function haRoleScore(e, role) {
  var id = String((e && e.entity_id) || '').toLowerCase();
  var domain = id.split('.')[0];
  var state = String((e && e.state) || '').toLowerCase();
  var score = 0;
  if (state === 'unavailable' || state === 'unknown') score -= 50;
  else if (state) score += 10;
  if (role === 'camera') {
    if (/cloud[_-]?kamera|cloud[_-]?camera/.test(id)) score += 30;
    if (state === 'idle' || state === 'streaming') score += 10;
  }
  if (/Target$/.test(role)) {
    if (domain === 'number' || domain === 'input_number')
      score += 20;
    if (/einstellen|set_.*_temperature|target|soll/.test(id))
      score += 10;
  } else if (['nozzle', 'bed', 'chamber'].indexOf(role) >= 0) {
    if (domain === 'sensor') score += 20;
    if (/betttemperatur|duesentemperatur|nozzle_temperature|bed_temperature/.test(id) &&
        !/einstellen|target|soll/.test(id)) score += 10;
  }
  if (role === 'status' &&
      /aktueller_status|current_status|print_status/.test(id))
    score += 20;
  if (role === 'layer' &&
      /aktuelle_schicht|current_layer/.test(id)) score += 20;
  if (role === 'totalLayers' &&
      /schichten_gesamt|total_layers/.test(id)) score += 20;
  if (role === 'remaining' && /restzeit|remaining_time/.test(id) &&
      !/ace|trocknung/.test(id)) score += 20;
  if (role === 'speed' &&
      /druckgeschwindigkeit|print_speed/.test(id)) score += 20;
  if (role === 'speed' && domain === 'sensor') score += 10;
  return score;
}

/* Auto-Erkennung nur in wirklich leere Felder; des Nutzers Zuordnung
   gewinnt – auch ein ausdrückliches „– keine –“ (''). */
function haMergeMapping(mapping, discovered) {
  var out = JSON.parse(JSON.stringify(mapping || {}));
  ['s1', 'k3v2'].forEach(function (key) {
    out[key] = out[key] || {};
    var found = (discovered && discovered.byPrinter[key]) || {};
    /* Strikt je Drucker: eine gespeicherte Entität, die klar
       zum anderen Drucker gehört oder klar die falsche Rolle
       hat (vertauschte Rollen aus alter Auto-Erkennung), wird
       durch die korrekt erkannte ersetzt statt ewig zu bleiben.
       Ausdrückliches „– keine –“ ('') bleibt. */
    Object.keys(out[key]).forEach(function (role) {
      /* Kamera: erkannte Cloud-Kamera (idle, beste Bewertung)
         ersetzt gespeicherte Nicht-Cloud-Kamera. */
      if (role === 'camera' && out[key][role] && found[role] &&
          out[key][role] !== found[role] &&
          /cloud/.test(found[role]) &&
          !/cloud/.test(out[key][role])) {
        out[key][role] = found[role];
        return;
      }
      if (out[key][role] &&
          !haMappingEntryOk(out[key][role], key, role)) {
        if (found[role]) out[key][role] = found[role];
        else delete out[key][role];
      }
    });
    Object.keys(found).forEach(function (role) {
      if (!(role in out[key])) out[key][role] = found[role];
    });
  });
  return out;
}

function haNum(v) {
  var n = parseFloat(v);
  return isFinite(n) ? n : null;
}

/* ACE-Slots aus Home Assistant: Slot-Sensoren (z. B. „ACE Slot 1“
   mit Zustand „PETG #112233“), getrennte Typ-/Farb-Sensoren oder
   Attribute (slots/spools/ams/…) an Anycubic-Entitäten. Liefert die
   Integration keine Slot-Details, bleibt die Liste ehrlich leer. */
function haAceColor(raw) {
  if (Array.isArray(raw) && raw.length >= 3) {
    return '#' + raw.slice(0, 3).map(function (n) {
      var v = Math.max(0, Math.min(255, Math.round(Number(n) || 0)));
      return ('0' + v.toString(16)).slice(-2);
    }).join('');
  }
  if (typeof raw === 'number' && isFinite(raw)) {
    return '#' + ('000000' + (raw >>> 0).toString(16)).slice(-6);
  }
  var s = String(raw || '').trim();
  var m = /#?([0-9a-fA-F]{6})\b/.exec(s);
  return m ? '#' + m[1].toLowerCase() : '';
}
function haAceMaterial(raw) {
  var s = String(raw || '').trim();
  if (!s || /^(unknown|unavailable|none|leer|empty|-)$/i.test(s)) return '';
  s = s.replace(/#[0-9a-fA-F]{6}\b/g, '').replace(/\s+/g, ' ').trim();
  return s.slice(0, 40);
}
function haAceRemaining(obj) {
  if (!obj || typeof obj !== 'object') return null;
  var keys = ['remaining', 'remaining_percent', 'consumables_percent',
    'percent', 'percentage', 'fill_level', 'level'];
  for (var i = 0; i < keys.length; i++) {
    if (obj[keys[i]] !== undefined && obj[keys[i]] !== null &&
        obj[keys[i]] !== '') {
      var n = haNum(obj[keys[i]]);
      if (n !== null) return Math.round(n * 10) / 10;
    }
  }
  return null;
}
function haAceSlotFromObject(obj, fallbackSlot) {
  if (!obj || typeof obj !== 'object') return null;
  var slot = parseInt(obj.slot !== undefined ? obj.slot
    : obj.slot_number !== undefined ? obj.slot_number
    : obj.index !== undefined ? obj.index : fallbackSlot, 10);
  if (!(slot >= 1 && slot <= 4)) return null;
  var material = haAceMaterial(obj.material || obj.material_type ||
    obj.type || obj.filament_type || obj.filament || obj.name || '');
  var color = haAceColor(obj.color || obj.colour ||
    obj.filament_color || obj.filament_colour || obj.rgb || '');
  var remaining = haAceRemaining(obj);
  if (!material && !color && remaining === null) return null;
  return { slot: String(slot), material: material, color: color,
    remaining: remaining, source: 'ha',
    active: obj.active === true || obj.loaded === true ||
      obj.selected === true || obj.is_active === true };
}
function haAceCollect(value, out, depth) {
  if (!value || depth > 4) return;
  if (Array.isArray(value)) {
    value.forEach(function (item, i) {
      var slot = haAceSlotFromObject(item, i + 1);
      if (slot) out[slot.slot] = Object.assign({}, out[slot.slot], slot);
      else haAceCollect(item, out, depth + 1);
    });
    return;
  }
  if (typeof value === 'object') {
    Object.keys(value).forEach(function (key) {
      if (/^(slots?|spools?|ams|ace|multi_?color_?box|box|filaments?)$/i
          .test(key)) {
        haAceCollect(value[key], out, depth + 1);
      } else if (/^[1-4]$/.test(key)) {
        var slot = haAceSlotFromObject(value[key], Number(key));
        if (slot) out[slot.slot] = Object.assign({}, out[slot.slot], slot);
      }
    });
  }
}
function haAceActiveFromAttrs(attrs) {
  if (!attrs) return '';
  var keys = ['loaded_slot', 'active_slot', 'current_slot',
    'selected_slot', 'loaded_filament_slot'];
  for (var i = 0; i < keys.length; i++) {
    var v = attrs[keys[i]];
    if (v !== undefined && v !== null && v !== '') {
      var n = parseInt(v, 10);
      if (n >= 1 && n <= 4) return String(n);
    }
  }
  return '';
}
function haParseAce(states, printerKey) {
  var bySlot = {};
  var entitiesFound = 0;
  var loadedSlot = '';
  (states || []).forEach(function (e) {
    if (!e || !e.entity_id || !haIsAnycubicEntity(e)) return;
    var guessed = haGuessPrinter(e);
    if (printerKey && guessed && guessed !== printerKey) return;
    var text = haEntityText(e);
    var attrs = e.attributes || {};
    var isAce = /ace|multi_?color|filament|spool|ams|fach/.test(text);
    var activeFromAttrs = haAceActiveFromAttrs(attrs);
    if (activeFromAttrs) { loadedSlot = activeFromAttrs; isAce = true; }
    if (/(active|loaded|current|selected)[^0-9]*slot/.test(text) &&
        !/slot[^0-9]*[1-4]\b/.test(text)) {
      var av = parseInt(e.state, 10);
      if (av >= 1 && av <= 4) loadedSlot = String(av);
      isAce = true;
    }
    if (!isAce && !attrs.ace_slots && !attrs.slots && !attrs.spools &&
        !attrs.ams && !attrs.multi_color_box) return;
    entitiesFound++;
    /* Attribute-Listen/-Objekte auswerten. */
    haAceCollect(attrs, bySlot, 0);
    var slotMatch = /(?:ace|filament|spool|ams)[^0-9]*(?:slot|fach)[^0-9]*([1-4])\b/
      .exec(text) || /(?:slot|fach)[^0-9]*([1-4])\b/.exec(text) ||
      /fach[_ ]?([1-4])\b/.exec(text);
    if (!slotMatch) return;
    var slotNo = slotMatch[1];
    var cur = bySlot[slotNo] || { slot: slotNo, material: '',
      color: '', remaining: null, source: 'ha' };
    var state = String(e.state || '').trim();
    if (/color|colour|farbe/.test(text)) {
      cur.color = haAceColor(state) || cur.color;
    } else if (/remaining|percent|level|rest|füll|fuell/.test(text)) {
      var n = haNum(state);
      if (n !== null) cur.remaining = Math.round(n * 10) / 10;
    } else if (state && !/^(unknown|unavailable|none|on|off)$/i
        .test(state)) {
      cur.material = haAceMaterial(state) || cur.material;
      cur.color = haAceColor(state) || cur.color;
    }
    if (attrs.active === true || attrs.loaded === true ||
        attrs.selected === true || attrs.is_active === true ||
        (e.entity_id.indexOf('binary_sensor.') === 0 &&
         e.state === 'on' && /active|loaded|selected/.test(text))) {
      loadedSlot = slotNo;
    }
    var fromAttrs = haAceSlotFromObject(attrs, Number(slotNo));
    if (fromAttrs) {
      cur.material = fromAttrs.material || cur.material;
      cur.color = fromAttrs.color || cur.color;
      if (fromAttrs.remaining !== null) {
        cur.remaining = fromAttrs.remaining;
      }
    }
    if (cur.material || cur.color || cur.remaining !== null) {
      bySlot[slotNo] = cur;
    }
  });
  if (!loadedSlot) {
    Object.keys(bySlot).forEach(function (k) {
      if (bySlot[k].active) loadedSlot = String(bySlot[k].slot);
    });
  }
  var slots = Object.keys(bySlot).sort().map(function (k) {
    var slot = bySlot[k];
    slot.active = !!loadedSlot && String(slot.slot) === loadedSlot;
    return slot;
  });
  return { slots: slots, loadedSlot: loadedSlot,
    activeSlot: loadedSlot,
    entitiesFound: entitiesFound, details: slots.length > 0 };
}
function haParseAceSlots(states, printerKey) {
  return haParseAce(states, printerKey).slots;
}

/* Dauer aus HA: Sekunden/Minuten/Stunden (Einheit), "1:23:45",
   "01:23" (Std:Min) oder Text wie "1h 20m". Sonst null. */
function haParseDurationSec(value, unit) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    var t = value.trim();
    var clock = /^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/.exec(t);
    if (clock) {
      return clock[3] !== undefined
        ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 +
            Number(clock[3])
        : Number(clock[1]) * 3600 + Number(clock[2]) * 60;
    }
    var hm = /(?:(\d+(?:[.,]\d+)?)\s*h)?\s*(?:(\d+(?:[.,]\d+)?)\s*m(?:in)?)?\s*(?:(\d+)\s*s)?$/i
      .exec(t);
    if (hm && (hm[1] || hm[2] || hm[3]) && /[hms]/i.test(t)) {
      return Math.round((parseFloat(String(hm[1] || 0).replace(',', '.')) * 3600) +
        (parseFloat(String(hm[2] || 0).replace(',', '.')) * 60) +
        Number(hm[3] || 0));
    }
  }
  var n = haNum(value);
  if (n === null || n < 0) return null;
  var u = String(unit || '').toLowerCase();
  if (u === 'h' || /hour|std/.test(u)) return Math.round(n * 3600);
  if (/min/.test(u)) return Math.round(n * 60);
  return Math.round(n); /* Sekunden (HA-Standard) */
}
function haParseEtaTs(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || /^\d{10,13}$/.test(String(value).trim())) {
    var n = Number(value);
    if (n > 1e12) return n;
    if (n > 1e9) return n * 1000;
    return null;
  }
  var parsed = Date.parse(String(value));
  return isFinite(parsed) ? parsed : null;
}
function haAttrNum(attrs, keys) {
  if (!attrs) return null;
  for (var i = 0; i < keys.length; i++) {
    if (attrs[keys[i]] !== undefined && attrs[keys[i]] !== null &&
        attrs[keys[i]] !== '') {
      var n = haNum(attrs[keys[i]]);
      if (n !== null) return n;
    }
  }
  return null;
}

/* Einheitliches Status-Objekt wie beim LAN (printerStatusHtml).
   Quellen in dieser Reihenfolge: 1) manuell zugeordnete Entität,
   2) eindeutig automatisch erkannte Entität, 3) Attribute an
   Entitäten, die sicher zu diesem Drucker gehören (auch
   binary_sensor/camera oder eine andere Sensor-Entität).
   Widersprechen sich mehrere Attribut-Träger, wird der Wert
   verworfen statt geraten. Alles, was HA nicht liefert, bleibt
   null und wird ehrlich als „liefert Home Assistant nicht“
   gezeigt. Fortschritt nur bei sicherem Status (kein Alt-100 %). */
function haParseStatus(states, mappingForPrinter, printerKey, nowTs) {
  var map = mappingForPrinter || {};
  var byId = {};
  (states || []).forEach(function (e) {
    if (e && e.entity_id) byId[e.entity_id] = e;
  });
  var discovered = haDiscoverEntities(states || []);
  var auto = (printerKey && discovered.byPrinter[printerKey]) || {};
  /* Manuelle Zuordnung gewinnt und wird erhalten: steht eine
     Entität in der Zuordnung, wird keine andere automatisch
     genommen (auch wenn sie in HA fehlt); steht '' drin
     („– keine –“), bleibt die Rolle leer. */
  var getAny = function (role) {
    var found = getAnyRaw(role);
    /* Eine Luefterstufe (z. B. boxlufterstufe) ist nie eine
       Kammertemperatur (Claude-Fund 2.10.16). */
    if (found && /^chamber/.test(role) &&
        /fan|lüfter|luefter|lufter/i.test(found.entity_id)) return null;
    return found;
  };
  var getAnyRaw = function (role) {
    if (role in map) {
      var mapped = map[role] && byId[map[role]]
        ? byId[map[role]] : null;
      /* Strikt je Drucker: klar fremde/falsche gespeicherte
         Entität nie lesen, stattdessen korrekt erkannte nehmen. */
      if (mapped && printerKey &&
          !haMappingEntryOk(map[role], printerKey, role, mapped))
        return auto[role] && byId[auto[role]]
          ? byId[auto[role]] : null;
      return mapped;
    }
    return auto[role] && byId[auto[role]] ? byId[auto[role]] : null;
  };
  var roleDisabled = function (role) {
    return role in map && !map[role];
  };
  /* Sichere Attribut-Träger: manuell zugeordnete Entitäten plus
     eindeutig diesem Drucker zugeordnete Anycubic-Entitäten.
     Nie fremde/unklare Drucker (keine Fehlzuordnung). */
  var carriers = [];
  var carrierSeen = {};
  var addCarrier = function (e, priority) {
    if (!e || carrierSeen[e.entity_id]) return;
    carrierSeen[e.entity_id] = 1;
    carriers.push({ e: e, priority: priority });
  };
  Object.keys(map).forEach(function (role) {
    if (map[role] && byId[map[role]] &&
        (!printerKey || haMappingEntryOk(map[role], printerKey,
          role, byId[map[role]])))
      addCarrier(byId[map[role]], 0);
  });
  Object.keys(auto).forEach(function (role) {
    if (byId[auto[role]]) addCarrier(byId[auto[role]], 1);
  });
  if (printerKey) {
    (states || []).forEach(function (e) {
      if (e && e.entity_id && haIsAnycubicEntity(e) &&
          haGuessPrinter(e) === printerKey) addCarrier(e, 2);
    });
  }
  carriers.sort(function (a, b) { return a.priority - b.priority; });
  /* Attributwert für eine Rolle: höchste Priorität gewinnt;
     innerhalb gleicher Priorität nur bei eindeutigem Wert. */
  var attrFor = function (role) {
    if (roleDisabled(role)) return undefined;
    var allKeys = HA_ATTR_KEYS[role] || [];
    /* Generische Schlüssel (percent/state/…) nur an zugeordneten
       Entitäten lesen, nicht an irgendeinem Drucker-Träger –
       sonst wäre z. B. ein ACE-Prozentwert der Fortschritt. */
    var generic = ['percent', 'percentage', 'completion', 'status',
      'state', 'remaining', 'layer', 'fan', 'speed', 'flow'];
    for (var prio = 0; prio <= 2; prio++) {
      var keys = prio < 2 ? allKeys : allKeys.filter(function (k) {
        return generic.indexOf(k) < 0;
      });
      var values = [];
      carriers.forEach(function (c) {
        if (c.priority !== prio) return;
        var v = haAttrRaw(c.e.attributes || {}, keys, 0);
        if (v === undefined && prio === 2) {
          v = haAttrNestedRaw(c.e.attributes || {}, allKeys);
        }
        if (v !== undefined) values.push(haAttrScalar(v,
          /Target$/.test(role)));
      });
      if (!values.length) continue;
      var first = values[0];
      var unique = values.every(function (v) {
        return String(v) === String(first);
      });
      return unique ? first : undefined;
    }
    return undefined;
  };
  var statusEnt = getAny('status');
  var printingEnt = getAny('printing');
  var onlineEnt = getAny('online');
  var attrStatus = attrFor('status');
  var hasTempCarrier = ['nozzle', 'bed', 'chamber'].some(
    function (role) {
      return !!getAny(role) || attrFor(role) !== undefined;
    });
  if (!statusEnt && !printingEnt && !getAny('progress') &&
      attrStatus === undefined && !hasTempCarrier &&
      !onlineEnt) return null;

  /* Status: Entitäts-Zustand, sonst Attribut. Kamera-/Binary-
     Zustände („idle“/„streaming“/on/off) sind kein Druckerstatus
     und werden nicht als solcher gelesen. */
  var rawState = '';
  var cls = 'unknown';
  var statusDomain = statusEnt
    ? statusEnt.entity_id.split('.')[0] : '';
  if (statusEnt && statusDomain !== 'camera' &&
      statusDomain !== 'binary_sensor') {
    rawState = String(statusEnt.state === undefined
      ? '' : statusEnt.state);
    cls = haStateClass(rawState);
  }
  if (cls === 'unknown' && attrStatus !== undefined) {
    var attrCls = haStateClass(attrStatus);
    if (attrCls !== 'unknown') {
      cls = attrCls;
      rawState = String(attrStatus);
    } else if (!rawState || rawState === 'unknown' ||
        rawState === 'unavailable') {
      rawState = String(attrStatus);
    }
  }
  if (statusEnt && statusEnt.state === 'unavailable' &&
      cls === 'unknown') {
    cls = 'offline';
    rawState = 'unavailable';
  }
  /* Online/Offline aus eigener Entität oder Attribut. */
  var online = null;
  if (onlineEnt) {
    online = haBoolValue(onlineEnt.state);
    if (online === null && onlineEnt.state === 'unavailable') {
      online = false;
    }
  }
  if (online === null) {
    var attrOnline = attrFor('online');
    if (attrOnline !== undefined) online = haBoolValue(attrOnline);
  }
  if (printingEnt && !roleDisabled('printing')) {
    var printing = haBoolValue(printingEnt.state);
    if (printing === true && cls !== 'paused' &&
        cls !== 'offline') cls = 'printing';
    if (printing === false && cls === 'printing') cls = 'idle';
  }
  if (online === false) cls = 'offline';
  if (statusEnt && statusEnt.state === 'unavailable' &&
      online !== true) {
    cls = 'offline';
    rawState = 'unavailable';
  }
  if (cls === 'offline') online = false;
  if (online === null) {
    online = cls !== 'offline' && cls !== 'unknown';
  }
  var numRole = function (role) {
    if (roleDisabled(role)) return null;
    var ent = getAny(role);
    var unit = ent && ent.attributes
      ? String(ent.attributes.unit_of_measurement || '') : '';
    var convert = function (v) {
      if (role === 'progress') return haProgressNum(v, unit);
      if (/nozzle|bed|chamber/.test(role)) {
        return haTempNum(v, role);
      }
      return haNum(haAttrScalar(v, /Target$/.test(role)));
    };
    if (ent) {
      var n = convert(ent.state);
      if (n !== null) return n;
      /* Eigene Attribute der zugeordneten Entität zählen auch. */
      var own = haAttrRaw(ent.attributes || {},
        HA_ATTR_KEYS[role] || [], 0);
      if (own !== undefined) {
        n = convert(own);
        if (n !== null) return n;
      }
    }
    var attr = attrFor(role);
    return attr === undefined ? null : convert(attr);
  };
  var unitOf = function (role) {
    var ent = getAny(role);
    return ent && ent.attributes
      ? String(ent.attributes.unit_of_measurement || '') : '';
  };
  /* Temperaturen, die wirklich melden, heißen: Drucker meldet
     sich – auch wenn der Status selbst unbekannt bleibt. */
  var nozzle = numRole('nozzle');
  var bed = numRole('bed');
  var chamber = numRole('chamber');
  if (cls === 'unknown' && online !== true &&
      (nozzle !== null || bed !== null || chamber !== null)) {
    online = true;
  }
  var remainingEnt = getAny('remaining');
  var remaining = null;
  if (!roleDisabled('remaining')) {
    if (remainingEnt) {
      remaining = haParseDurationSec(remainingEnt.state,
        unitOf('remaining'));
    }
    if (remaining === null) {
      var attrRemaining = attrFor('remaining');
      if (attrRemaining !== undefined) {
        remaining = haParseDurationSec(attrRemaining, 's');
      }
    }
  }
  var etaEnt = getAny('eta');
  var etaTs = null;
  if (!roleDisabled('eta')) {
    if (etaEnt) etaTs = haParseEtaTs(etaEnt.state);
    if (!etaTs) {
      var attrEta = attrFor('eta');
      if (attrEta !== undefined) etaTs = haParseEtaTs(attrEta);
    }
  }
  var now = nowTs || Date.now();
  if (!etaTs && remaining !== null && remaining > 0 &&
      (cls === 'printing' || cls === 'paused')) {
    etaTs = now + remaining * 1000;
  }
  if (remaining === null && etaTs && etaTs > now &&
      haProgressUsable(cls)) {
    remaining = Math.round((etaTs - now) / 1000);
  }
  var fileEnt = getAny('fileName');
  var fileName = '';
  if (!roleDisabled('fileName')) {
    if (fileEnt && fileEnt.state !== 'unknown' &&
        fileEnt.state !== 'unavailable') {
      fileName = String(fileEnt.state);
    }
    if (!fileName) {
      var attrFile = attrFor('fileName');
      if (attrFile !== undefined &&
          String(attrFile) !== 'unknown' &&
          String(attrFile) !== 'unavailable') {
        fileName = String(attrFile);
      }
    }
  }
  var tempTarget = function (role, tempRole) {
    var n = numRole(role);
    if (n !== null) return n;
    if (roleDisabled(role)) return null;
    var ent = getAny(tempRole);
    if (ent) {
      var own = haAttrNum(ent.attributes,
        ['target_temperature', 'temperature_target', 'target',
         'setpoint', 'goal_temperature']);
      if (own !== null) return haTempNum(own, role);
    }
    return null;
  };
  var fanEnt = getAny('fan');
  var fan = null, fanUnit = '%';
  if (!roleDisabled('fan') && fanEnt) {
    if (fanEnt.entity_id.indexOf('fan.') === 0) {
      fan = haAttrNum(fanEnt.attributes, ['percentage', 'percent']);
      if (fan === null && fanEnt.state === 'on') fan = 100;
      if (fan === null && fanEnt.state === 'off') fan = 0;
    } else {
      fan = haNum(fanEnt.state);
      fanUnit = unitOf('fan') || '%';
    }
  }
  if (fan === null && !roleDisabled('fan')) {
    var attrFan = attrFor('fan');
    if (attrFan !== undefined) fan = haNum(attrFan);
  }
  var ace = haParseAce(states, printerKey);
  var status = {
    online: !!online,
    state: cls,
    stateLabel: HA_STATE_LABELS[cls] || 'Unbekannt',
    rawState: ['unknown', 'unavailable', '']
        .indexOf(rawState) >= 0 && cls !== 'offline'
      ? '' : rawState,
    source: 'ha',
    autoRefreshSec: 15,
    progress: haProgressUsable(cls) ? numRole('progress') : null,
    nozzle: nozzle,
    nozzleTarget: tempTarget('nozzleTarget', 'nozzle'),
    bed: bed,
    bedTarget: tempTarget('bedTarget', 'bed'),
    chamber: chamber,
    chamberTarget: tempTarget('chamberTarget', 'chamber'),
    layer: haProgressUsable(cls) ? numRole('layer') : null,
    totalLayers: haProgressUsable(cls)
      ? numRole('totalLayers') : null,
    remainingSec: haProgressUsable(cls) ? remaining : null,
    etaTs: haProgressUsable(cls) ? etaTs : null,
    fileName: cls === 'offline' ? '' : fileName,
    fan: fan, fanUnit: fanUnit,
    speed: numRole('speed'),
    speedUnit: unitOf('speed') || '%',
    flow: numRole('flow'),
    flowUnit: unitOf('flow') || '%',
    aceSlots: ace.slots,
    aceActiveSlot: ace.activeSlot,
    aceSource: 'ha'
  };
  return haSanitizeStatus(status);
}

/* Aktionen der Integration in /api/services finden. */
function haFindServices(services) {
  var out = { domain: '', printSave: null, printNoSave: null,
    control: {} };
  (services || []).forEach(function (entry) {
    if (!entry || !entry.domain || !entry.services) return;
    var names = Object.keys(entry.services);
    var isAnycubic = entry.domain === HA_DOMAIN ||
      /anycubic/.test(entry.domain) ||
      names.some(function (n) { return n.indexOf('print_and_upload') === 0; });
    if (!isAnycubic) return;
    out.domain = entry.domain;
    names.forEach(function (name) {
      var svcDef = entry.services[name] || {};
      var svc = { domain: entry.domain, service: name,
        fields: svcDef.fields !== undefined ? svcDef.fields : null,
        target: svcDef.target || null };
      if (name === 'print_and_upload_save_in_cloud') out.printSave = svc;
      else if (name === 'print_and_upload_no_cloud_save') {
        out.printNoSave = svc;
      } else if (name.indexOf('print_and_upload') === 0 && !out.printSave) {
        out.printSave = svc;
      }
      if (/pause/.test(name) && !/resume/.test(name)) {
        out.control.pause = svc;
      }
      if (/resume|continue/.test(name)) out.control.resume = svc;
      if (/cancel|stop|abort/.test(name)) out.control.cancel = svc;
    });
  });
  return out;
}

/* Slot-Liste aus Slice-Ergebnis: Objekt-Slots sonst ACE-Slot.
   Externe Spule -> leere Liste (Feld wird weggelassen). */
function haSlotList(objects, aceSlot) {
  var slots = [];
  if (Array.isArray(objects) && objects.length) {
    objects.forEach(function (o) {
      var n = parseInt(o && o.slot, 10);
      if (n >= 1 && n <= 8 && slots.indexOf(n) < 0) slots.push(n);
    });
    if (slots.length) return slots;
  }
  var single = parseInt(aceSlot, 10);
  return single >= 1 && single <= 8 ? [single] : [];
}

/* ---------- Service-Payload exakt aus /api/services ----------
   Feldnamen, Required, Selektor und Typ kommen nur aus der
   Beschreibung der Aktion, die Home Assistant selbst meldet
   (/api/services). Nichts wird erfunden und kein Zusatzfeld
   gesendet, das dort nicht steht – falsche/überzählige Felder
   und falsche Typen (z. B. printer_id als Text statt Zahl)
   lehnt HA sonst mit 400 ab. Verschachtelte Abschnitte
   (fields in fields, eingeklappte Gruppen) werden flach
   gesendet, wie HA es erwartet. Ein target der Beschreibung
   (device/entity) wird als device_id/entity_id mitgesendet. */
function haFlattenServiceFields(fields) {
  var out = [];
  if (!fields || typeof fields !== 'object') return out;
  Object.keys(fields).forEach(function (key) {
    var def = fields[key] || {};
    if (def && typeof def === 'object' && def.fields &&
        typeof def.fields === 'object' && !def.selector) {
      haFlattenServiceFields(def.fields).forEach(function (sub) {
        out.push(sub);
      });
    } else {
      out.push({ key: key, def: def || {} });
    }
  });
  return out;
}
function haSelectorKind(def) {
  var sel = (def && def.selector) || {};
  var kinds = Object.keys(sel);
  return kinds.length ? kinds[0] : '';
}
/* Wert auf den Typ bringen, den Selektor/Optionen/Example der
   Beschreibung vorgeben. Optionen gewinnen exakt (Zahl bleibt
   Zahl), number-Selektor klemmt auf min/max und rundet auf
   step, boolean/text/config_entry/device/entity/file werden
   sauber typisiert. */
function haCoerceServiceValue(value, def) {
  var d = def || {};
  var sel = d.selector || {};
  if (value === null || value === undefined || value === '') {
    return value;
  }
  if (sel.select && Array.isArray(sel.select.options)) {
    var match = function (v) {
      var hit = v;
      sel.select.options.forEach(function (opt) {
        var optValue = opt && typeof opt === 'object'
          ? opt.value : opt;
        if (String(optValue) === String(v)) hit = optValue;
      });
      return hit;
    };
    if (sel.select.multiple) {
      return (Array.isArray(value) ? value : [value]).map(match);
    }
    return match(Array.isArray(value) ? value[0] : value);
  }
  if (sel.number) {
    var n = Number(Array.isArray(value) ? value[0] : value);
    if (!isFinite(n)) return value;
    return haClampNumberValue(n, sel.number);
  }
  if (sel.boolean) {
    if (typeof value === 'boolean') return value;
    return /^(true|1|ja|yes|on)$/i.test(String(value).trim());
  }
  if (sel.text || sel.config_entry || sel.device || sel.file ||
      sel.area || sel.entity) {
    if (Array.isArray(value)) {
      var multi = (sel.entity && sel.entity.multiple) ||
        (sel.device && sel.device.multiple) ||
        (sel.text && sel.text.multiple);
      return multi ? value.map(String) : String(value[0]);
    }
    return String(value);
  }
  if (sel.object) return value;
  /* Kein Selektor: Typ aus Example/Default der Beschreibung. */
  var hint = d.example !== undefined ? d.example : d.default;
  if (typeof hint === 'number' && typeof value === 'string' &&
      /^-?\d+(\.\d+)?$/.test(value.trim())) {
    return Number(value);
  }
  if (typeof hint === 'boolean' && typeof value === 'string') {
    return /^(true|1|ja|yes|on)$/i.test(value.trim());
  }
  if (Array.isArray(hint) && !Array.isArray(value)) return [value];
  return value;
}
/* Min/Max/Step einer number-Entität bzw. eines number-
   Selektors respektieren: klemmen und auf Step runden
   (relativ zu min, sonst 0). Außerhalb lehnt HA mit 400 ab. */
function haClampNumberValue(value, limits) {
  var n = Number(value);
  if (!isFinite(n)) return value;
  var lim = limits || {};
  var min = lim.min !== undefined && lim.min !== null &&
    isFinite(Number(lim.min)) ? Number(lim.min) : null;
  var max = lim.max !== undefined && lim.max !== null &&
    isFinite(Number(lim.max)) ? Number(lim.max) : null;
  var step = lim.step !== undefined && lim.step !== null &&
    Number(lim.step) > 0 ? Number(lim.step) : null;
  if (min !== null && n < min) n = min;
  if (max !== null && n > max) n = max;
  if (step) {
    var base = min !== null ? min : 0;
    n = base + Math.round((n - base) / step) * step;
    if (min !== null && n < min) n = min;
    if (max !== null && n > max) n = max;
  }
  /* Gleitkomma-Reste (0.30000000004) glätten. */
  return Math.round(n * 1000000) / 1000000;
}
function haServiceDescriptionLines(service) {
  if (!service) return [];
  var lines = ['Aktion: ' + (service.domain || '?') + '.' +
    (service.service || '?')];
  if (service.target) {
    lines.push('  target: ' +
      Object.keys(service.target).join(', '));
  }
  if (!service.fields) {
    lines.push('  Felder: keine Beschreibung von HA erhalten');
    return lines;
  }
  haFlattenServiceFields(service.fields).forEach(function (f) {
    var kind = haSelectorKind(f.def);
    lines.push('  Feld ' + f.key +
      (f.def.required ? ' (Pflicht)' : ' (optional)') +
      (kind ? ' Selektor ' + kind : '') +
      (f.def.default !== undefined ? ' mit Vorgabewert' : ''));
  });
  return lines;
}

/* printer_id der Anycubic-Integration ist eine reine Zahl
   (cv.positive_int). Alles andere – z. B. die Geräte-Kennung
   „<user_id>-<printer_id>“ aus der Registry – lehnt HA mit
   HTTP 400 (leerer Body, Schema-Fehler) ab, auch wenn das Feld
   optional ist und device_id/config_entry stimmen. */
function haIsValidPrinterId(value) {
  return /^[1-9]\d*$/.test(String(value === null ||
    value === undefined ? '' : value).trim());
}
/* uploaded_gcode_file ist ein file-Selektor: HA erwartet die
   file_id aus POST /api/file_upload (32 Hex-Zeichen,
   secure_uuid_hex; FileSelector prüft UUID-Format), nie den
   Dateinamen. */
function haIsHaFileId(value) {
  var v = String(value || '').trim();
  return /^[0-9a-f]{32}$/i.test(v) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(v);
}
/* ID für die Diagnose kürzen + Hash, damit man Werte
   vergleichen kann, ohne sie vollständig zu teilen. */
function haMaskIdForDiag(value) {
  var v = String(value === null || value === undefined
    ? '' : value);
  if (!v) return '(leer)';
  var h = 5381;
  for (var i = 0; i < v.length; i++) {
    h = ((h << 5) + h + v.charCodeAt(i)) >>> 0;
  }
  var hash = ('0000000' + h.toString(16)).slice(-8);
  if (v.length <= 8) return v.slice(0, 2) + '…#' + hash +
    ' (' + v.length + ' Zeichen)';
  return v.slice(0, 4) + '…' + v.slice(-2) + '#' + hash +
    ' (' + v.length + ' Zeichen)';
}
/* Gesendete Payload für die Diagnose bereinigen: Feldnamen,
   Typen und Slot-Werte ja; IDs nur gekürzt/Hash, Secrets nie. */
function haSanitizePayloadForDiag(domain, service, data) {
  var out = { service: String(domain || '?') + '.' +
    String(service || '?'), data: {} };
  Object.keys(data || {}).sort().forEach(function (key) {
    if (/token|passw|secret|api[_-]?key|authorization|cookie|credential/i
        .test(key)) {
      out.data[key] = '[entfernt]';
      return;
    }
    var v = data[key];
    if (/config_entry|device_id|entity_id|uploaded_gcode_file|file_id|printer_id/i
        .test(key)) {
      out.data[key] = Array.isArray(v)
        ? v.map(haMaskIdForDiag) : haMaskIdForDiag(v);
    } else if (Array.isArray(v)) {
      out.data[key] = v.map(function (x) {
        return typeof x === 'number' || typeof x === 'boolean'
          ? x : haMaskIdForDiag(x);
      });
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out.data[key] = v;
    } else if (v && typeof v === 'object') {
      out.data[key] = '{' + Object.keys(v).join(', ') + '}';
    } else {
      out.data[key] = haScrubDiagText(String(v)).slice(0, 80);
    }
  });
  return out;
}
function haPayloadDiagLines(payloadDiag) {
  if (!payloadDiag) return [];
  var lines = ['Gesendete Payload (bereinigt, IDs gekürzt/Hash):',
    '  Aktion: ' + payloadDiag.service];
  Object.keys(payloadDiag.data || {}).sort().forEach(function (key) {
    var v = payloadDiag.data[key];
    lines.push('  ' + key + ': ' +
      (Array.isArray(v) ? '[' + v.join(', ') + ']' : String(v)) +
      ' (' + (Array.isArray(v) ? 'Liste' : typeof v) + ')');
  });
  return lines;
}

/* Service-Daten passend zu den Feldern, die die Integration meldet.
   Nur Felder aus der Beschreibung, Required ehrlich gemeldet,
   optionale leere Felder weggelassen (kein Zusatz, kein Leerwert). */
function haBuildPrintData(service, mappingForPrinter, fileId, slots,
    uploadInfo) {
  var map = mappingForPrinter || {};
  var upload = uploadInfo && typeof uploadInfo === 'object'
    ? uploadInfo : {};
  var uploadedFile = String(upload.uploadedGcodeFile ||
    upload.uploaded_gcode_file || upload.uploadedFile ||
    upload.fileName || upload.filename ||
    (typeof uploadInfo === 'string' ? uploadInfo : '') || '');
  if (!service || !service.fields ||
      typeof service.fields !== 'object') {
    /* Ohne echte Beschreibung nichts raten: Eine erfundene
       Payload ist genau der 400-Fehler. Erst /api/services
       frisch laden (Discovery tut das vor dem Upload). */
    return { data: {}, missing: ['service_beschreibung'] };
  }
  var flat = haFlattenServiceFields(service.fields);
  var data = {};
  var missing = [];
  /* hass-anycubic (Nino6689) print_and_upload_*: Schema ist
     config_entry (Pflicht, Text) + device_id (Entity-Ziel,
     Pflicht in der Praxis) + uploaded_gcode_file (Pflicht,
     file_id) + slot_number (optional, Liste positiver Zahlen)
     + printer_id (optional, positive Zahl). printer_id wird
     als Zahl mitgesendet, wenn sie gültig ist (reine Ziffern,
     strikt diesem Drucker zugeordnet): Der Handler braucht
     sie ggf. zur Drucker-Identifizierung, Weglassen kann
     trotz „optional“ im Selektor mit 400 enden. Ungültiges
     Format („<user>-<printer>“) wird nie gesendet. */
  var isAnycubicPrint = /anycubic/.test(
      String(service.domain || '')) &&
    /^print_and_upload_/.test(String(service.service || ''));
  var semantic = function (key, def) {
    var k = String(key || '').toLowerCase();
    var sel = (def && def.selector) || {};
    if (/slot/.test(k)) return 'slots';
    /* uploaded_gcode_file ist bei hass-anycubic ein file-
       Selektor: HA erwartet die file_id aus /api/file_upload,
       keinen Dateinamen (Dateiname = 400). Nur ein echtes
       filename-Feld (print_local_file) bekommt den Namen. */
    if (k === 'uploaded_gcode_file' || sel.file) return 'fileId';
    if (/uploaded|gcode_file|file_?name|filename/.test(k)) {
      return 'uploadedFile';
    }
    if (k === 'file_id' || k === 'upload_id' || k === 'file') {
      return 'fileId';
    }
    if (sel.config_entry || /config|entry/.test(k)) {
      return 'configEntry';
    }
    if (sel.device || k === 'device_id' || k === 'device') {
      return 'deviceId';
    }
    if (sel.entity || k === 'entity_id' || k === 'entity') {
      return 'entityId';
    }
    if (/printer/.test(k)) return 'printerId';
    if (/device/.test(k)) return 'deviceId';
    return '';
  };
  var rawFor = function (sem, def) {
    if (sem === 'fileId') return fileId;
    if (sem === 'uploadedFile') {
      return uploadedFile || upload.fileName || '';
    }
    if (sem === 'configEntry') return map.configEntry || '';
    if (sem === 'printerId') return map.printerId || '';
    if (sem === 'deviceId') return map.deviceId || '';
    if (sem === 'entityId') return map.entityId || map.status || '';
    if (sem === 'slots') {
      if (!slots || !slots.length) return '';
      var sel = (def && def.selector) || {};
      if (sel.number) return slots[0];
      if (sel.select && !sel.select.multiple) return slots[0];
      if (sel.text && !sel.text.multiple) return String(slots[0]);
      return slots.slice();
    }
    return undefined;
  };
  flat.forEach(function (f) {
    var sem = semantic(f.key, f.def);
    var value = sem ? rawFor(sem, f.def) : undefined;
    if ((sem === 'configEntry' || sem === 'deviceId') && value &&
        (/^[a-z0-9_]+\.[a-z0-9_]+$/i.test(String(value).trim()) ||
         /^(anycubic_cloud|anycubic_ha_integration)$/i
           .test(String(value).trim()))) {
      /* Entitäts-ID/Domain ist keine Registry-ID: nicht senden
         (400), ehrlich als fehlend melden. */
      missing.push(f.key);
      return;
    }
    if (sem === 'printerId' && value !== undefined &&
        value !== '' && value !== null &&
        !haIsValidPrinterId(value)) {
      /* Ungültiges Format nie senden (400): optional weglassen,
         als Pflicht ehrlich als fehlend melden. */
      if (f.def.required) missing.push(f.key);
      return;
    }
    if (isAnycubicPrint && f.key === 'uploaded_gcode_file' &&
        value && !haIsHaFileId(value)) {
      /* Dateiname statt file_id = 400. Nicht senden, ehrlich
         melden (Upload muss eine echte file_id liefern). */
      missing.push(f.key);
      return;
    }
    if (sem === 'slots' && Array.isArray(value)) {
      value = value.filter(function (n) {
        return Number.isInteger(n) && n >= 1 && n <= 8;
      });
    }
    if ((value === undefined || value === '' || value === null) &&
        f.def.default !== undefined) {
      value = f.def.default;
    }
    if (value === undefined || value === '' || value === null ||
        (Array.isArray(value) && !value.length)) {
      /* hass-anycubic: config_entry ist Pflicht, device_id ist
         das Entity-Service-Ziel und muss auch dann mit, wenn
         HA es optional markiert – printer_id allein wird mit
         400 abgelehnt. printer_id ist dagegen nur Zusatz und
         darf fehlen, wenn device_id da ist. */
      if (f.def.required || ['configEntry', 'deviceId',
          'fileId', 'uploadedFile'].indexOf(sem) >= 0) {
        missing.push(f.key);
      }
      return;
    }
    if (sem === 'printerId') {
      /* printer_id immer als Zahl (number-Selektor), nie Text.
         Über 15 Ziffern wäre eine JS-Zahl ungenau: dann optional
         weglassen statt gerundet/falsch zu senden. */
      if (String(value).trim().length > 15) {
        if (f.def.required) missing.push(f.key);
      } else {
        data[f.key] = Number(String(value).trim());
      }
    } else {
      data[f.key] = haCoerceServiceValue(value, f.def);
    }
  });
  /* Entity-Service-Ziel der Anycubic-Aktionen: In der REST-
     Payload steht das Ziel flach als device_id (wie entity_id
     bei light.turn_on), dazu config_entry als Feld. Fehlt
     eines in der Beschreibung, trotzdem exakt so senden;
     fehlt der Wert, blockieren statt printer_id allein. */
  if (/anycubic/.test(String(service.domain || ''))) {
    if (!('config_entry' in data)) {
      if (map.configEntry) data.config_entry = String(map.configEntry);
      else if (missing.indexOf('config_entry') < 0) {
        missing.push('config_entry');
      }
    }
    if (!('device_id' in data)) {
      if (map.deviceId) data.device_id = String(map.deviceId);
      else if (missing.indexOf('device_id') < 0) {
        missing.push('device_id');
      }
    }
  }
  /* target der Beschreibung: device_id/entity_id gehören in
     die REST-Payload, auch wenn sie nicht als Feld stehen.
     Fehlt das Ziel und identifiziert sonst kein Feld den
     Drucker, ist es Pflicht – sonst nur mitgeben, wenn da. */
  var target = service.target || null;
  if (target && typeof target === 'object') {
    var identifies = flat.some(function (f) {
      return ['configEntry', 'printerId', 'deviceId', 'entityId']
        .indexOf(semantic(f.key, f.def)) >= 0;
    });
    if (target.device && !('device_id' in data)) {
      if (map.deviceId) data.device_id = String(map.deviceId);
      else if (!identifies) missing.push('device_id');
    }
    if (target.entity && !('entity_id' in data) &&
        !('device_id' in data)) {
      /* Kein zusätzliches entity_id-Ziel, wenn device_id den
         Drucker schon identifiziert (Ziel-Konflikt = 400). */
      var ent = map.entityId || map.status || '';
      if (ent) data.entity_id = String(ent);
      else if (!identifies) missing.push('entity_id');
    }
  }
  return { data: data, missing: missing };
}

/* ---------- Start-Angaben automatisch finden (v2.10.7, Payload v2.10.12) ----------
   config_entry / printer_id / device_id werden aus Home Assistant
   gelesen statt manuell eingetragen: 1) Attribute der Entitäten
   (/api/states, rekursiv), 2) Auswahlfelder/Optionen/Default/
   Example der Start-Aktion (/api/services), 3) Registry über die
   HA-WebSocket-API (config_entries/get, config/device_registry/
   list, config/entity_registry/list; Java liefert sie gefiltert).
   Zugeordnet wird nur eindeutig über Modell/Name/Entität/Gerät:
   Widersprechen sich gleich starke Quellen oder bleibt der
   Drucker unklar, wird nichts geraten (kein Start am falschen
   Drucker) – dann hilft der Auswahl-Assistent mit verständlichen
   Druckernamen (Auswahl wird gespeichert), sonst der manuelle
   Fallback. Ist ein Drucker ausgewählt (Schneller Slicer), ist
   diese Auswahl verbindlich: Kandidaten des anderen Druckers
   (z. B. Kobra 3 V2 bei ausgewähltem Kobra S1 Combo) erzeugen
   keine Mehrdeutigkeit für den ausgewählten Drucker. Nur lesend:
   Discovery lädt nichts hoch und startet nichts. */
var HA_PRINT_ID_FIELDS = [
  ['configEntry', 'config_entry'], ['printerId', 'printer_id'],
  ['deviceId', 'device_id']
];
function haPrintIdFieldForKey(key) {
  var k = String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (k === 'configentry' || k === 'configentryid' ||
      k === 'entryid') return 'configEntry';
  if (k === 'printerid') return 'printerId';
  if (k === 'deviceid') return 'deviceId';
  return '';
}
function haIdScalar(value, allowExample) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    var keys = ['id', 'value', 'entry_id', 'config_entry',
      'config_entry_id', 'printer_id', 'printerId', 'device_id',
      'deviceId'];
    for (var i = 0; i < keys.length; i++) {
      if (value[keys[i]] !== undefined && value[keys[i]] !== null) {
        return haIdScalar(value[keys[i]], allowExample);
      }
    }
    return '';
  }
  if (typeof value === 'number') {
    return isFinite(value) ? String(value) : '';
  }
  if (typeof value !== 'string') return '';
  var s = value.trim();
  if (!s || s.length > 200 || /\s/.test(s)) return '';
  if (/^(unknown|unavailable|none|null|leer|empty|-)$/i.test(s)) {
    return '';
  }
  /* Entitäts-ID ist keine Geräte-/Drucker-ID. */
  if (/^[a-z0-9_]+\.[a-z0-9_]+$/i.test(s) &&
      !/^\d+\.\d+$/.test(s)) return '';
  if (!allowExample &&
      /example|beispiel|placeholder|platzhalter|xxx|your[_-]|<|>/i
        .test(s)) return '';
  return s;
}
function haTextPrinterKey(text) {
  var t = String(text || '').toLowerCase();
  var k3 = /kobra[ _-]?3|kobra3|(^|[^a-z0-9])k[ _-]?3([ _-]?v[ _-]?2)?([^a-z0-9]|$)|anycubic[^a-z0-9]+3[ _-]?v[ _-]?2/.test(t);
  var s1 = /kobra[ _-]?s[ _-]?1|kobras1|(^|[^a-z0-9])s[ _-]?1([^a-z0-9]|$)/.test(t);
  /* des Nutzers S1 heißt in HA „Mein S1“. „Mein Kobra 3“ ist
     dagegen sein Kobra 3 V2. Ein loses „s1“ im Resttext
     (Modell-Attribut/friendly_name) zieht Mein Kobra 3 nie
     zum S1; widersprüchlicher Text bleibt unklar. */
  var charlie = /charlie/.test(t);
  var charlieDruck = /charlie[ _-]+druck/.test(t);
  var charliesS1 = /charlies[ _-]+s[ _-]?1/.test(t);
  if (charlieDruck && !charliesS1) return 'k3v2';
  if (charliesS1 && !charlieDruck) return 's1';
  if (k3 && s1) return '';
  if (k3) return 'k3v2';
  if (s1 || charlie) return 's1';
  return '';
}
function haObjectContextText(obj) {
  if (!obj || typeof obj !== 'object') return '';
  var keys = ['friendly_name', 'name', 'name_by_user',
    'original_name', 'model', 'manufacturer', 'brand', 'title',
    'printer_name', 'device_name', 'printer_model', 'device_model',
    'model_name', 'domain', 'platform'];
  return keys.map(function (k) {
    return typeof obj[k] === 'string' ? obj[k] : '';
  }).join(' ');
}
/* Verständlicher Name eines Kandidaten für den Auswahl-
   Assistenten – nie die rohe ID als Beschriftung. Eine
   Entitäts-ID als einzige Beschriftung wird lesbar gemacht
   („sensor.charlies_s1_aktueller_status“ -> „Mein S1
   Aktueller Status“), statt sie roh zu zeigen. */
function haCandidateLabel(label, value) {
  var text = String(label || '').replace(/\s+/g, ' ').trim()
    .slice(0, 80);
  if (!text || text === String(value || '')) return '';
  if (/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/i.test(text)) {
    text = text.slice(text.indexOf('.') + 1)
      .replace(/_+/g, ' ').trim();
    text = text.split(' ').map(function (word) {
      if (/^s1$/i.test(word)) return 'S1';
      if (/^k3$/i.test(word)) return 'K3';
      if (/^v2$/i.test(word)) return 'V2';
      if (/^ace$/i.test(word)) return 'ACE';
      return word.charAt(0).toUpperCase() + word.slice(1);
    }).join(' ');
  }
  if (!text || text === String(value || '')) return '';
  return text.slice(0, 80);
}
/* Wie aussagekräftig ist eine Kandidaten-Beschriftung?
   Geräte-/Druckernamen („Mein S1“, „Kobra 3 V2“) schlagen
   generische Herkunft („Anycubic Cloud“). */
function haCandidateLabelScore(label) {
  var t = String(label || '').toLowerCase();
  if (!t) return 0;
  var score = 1;
  if (/charlie|kobra|s[ _-]?1|k[ _-]?3|3[ _-]?v[ _-]?2/.test(t)) {
    score += 4;
  }
  if (/status|drucker|printer|combo/.test(t)) score += 1;
  if (/^anycubic cloud$/.test(t)) score = 1;
  return score;
}
function haObjectLabel(obj) {
  if (!obj || typeof obj !== 'object') return '';
  var name = obj.name_by_user || obj.friendly_name || obj.name ||
    obj.original_name || obj.printer_name || obj.device_name ||
    obj.title || '';
  var model = obj.model || obj.printer_model || obj.device_model ||
    obj.model_name || '';
  var parts = [];
  [name, model].forEach(function (part) {
    part = String(part || '').trim();
    if (part && parts.join(' ').toLowerCase()
        .indexOf(part.toLowerCase()) < 0) parts.push(part);
  });
  return parts.join(' · ').slice(0, 80);
}
/* ACE/Zubehör ist nicht der Drucker – auch wenn im Namen
   „Kobra S1 Combo ACE“ steht. Genau das machte device_id und
   printer_id vorher mehrdeutig. */
function haIsAccessoryText(text) {
  return /\bace\b|ace[ _-]?\d|multi[ _-]?color|filament[ _-]?(box|hub)|ams\b/
    .test(String(text || '').toLowerCase());
}
function haDiscoverPrintIds(input, mapping, selectedPrinter) {
  /* Ausgewählter Drucker (Schneller Slicer) ist verbindlich:
     Kandidaten/Mehrdeutigkeit werden für ihn gefiltert
     (selectedCandidates), der andere Drucker blockiert ihn nie.
     Intern wird trotzdem beides berechnet, damit ein sicher
     zugeordneter Wert des anderen Druckers per Ausschluss den
     Rest eindeutig machen kann. */
  var selected = selectedPrinter && typeof selectedPrinter ===
      'object' ? selectedPrinter.selectedPrinter : selectedPrinter;
  if (selected !== 's1' && selected !== 'k3v2') selected = '';
  var data = input || {};
  var states = Array.isArray(data.states) ? data.states : [];
  var services = Array.isArray(data.services) ? data.services : [];
  var registry = data.registry || {};
  var configEntries = registry.configEntries ||
    registry.config_entries || data.configEntries || [];
  var devices = registry.devices || registry.deviceRegistry ||
    data.devices || [];
  var entityRegistry = registry.entities ||
    registry.entityRegistry || registry.entity_registry ||
    data.entityRegistry || [];
  if (!Array.isArray(configEntries)) configEntries = [];
  if (!Array.isArray(devices)) devices = [];
  if (!Array.isArray(entityRegistry)) entityRegistry = [];

  var candidates = { s1: {}, k3v2: {} };
  var pool = {};
  var present = {};
  /* Bester bekannter Name je Feld+Wert aus allen Quellen
     (Entität, Gerät, Service-Option). Damit bekommen auch
     unbeschriftete Pool-Werte der Start-Aktion einen
     Druckernamen („Mein S1“) statt nur einer ID. */
  var valueLabels = {};
  HA_PRINT_ID_FIELDS.forEach(function (f) {
    candidates.s1[f[0]] = [];
    candidates.k3v2[f[0]] = [];
    pool[f[0]] = [];
    valueLabels[f[0]] = {};
  });
  var rememberLabel = function (field, value, label) {
    var clean = haCandidateLabel(label, value);
    if (!clean || !valueLabels[field]) return;
    /* ACE-Beschriftung nie als Druckername übernehmen. */
    if (field !== 'configEntry' && haIsAccessoryText(clean)) {
      return;
    }
    var old = valueLabels[field][value] || '';
    if (haCandidateLabelScore(clean) >
        haCandidateLabelScore(old)) {
      valueLabels[field][value] = clean;
    }
  };
  var addCandidate = function (printer, field, value, source,
      strength, label) {
    var v = haIdScalar(value);
    if (field === 'printerId' && v && !haIsValidPrinterId(v)) {
      var tail = /^(\d+)-(\d+)$/.exec(v);
      v = tail ? tail[2] : '';
    }
    if (!v || !candidates[printer] || !candidates[printer][field]) {
      return;
    }
    present[printer] = true;
    rememberLabel(field, v, label);
    candidates[printer][field].push({ value: v, source: source,
      strength: strength || 3,
      label: haCandidateLabel(label, v) });
  };
  var addPool = function (field, value, source, strength,
      exhaustive, label) {
    var v = haIdScalar(value);
    if (field === 'printerId' && v && !haIsValidPrinterId(v)) {
      var tail = /^(\d+)-(\d+)$/.exec(v);
      v = tail ? tail[2] : '';
    }
    if (!v || !pool[field]) return;
    rememberLabel(field, v, label);
    pool[field].push({ value: v, source: source,
      strength: strength || 3, exhaustive: !!exhaustive,
      label: haCandidateLabel(label, v) });
  };
  /* Manuell zugeordnete Entitäten zählen sicher zu ihrem Drucker,
     auch wenn sie umbenannt wurden. */
  var manualEntityPrinter = {};
  ['s1', 'k3v2'].forEach(function (key) {
    Object.keys((mapping || {})[key] || {}).forEach(function (role) {
      var v = mapping[key][role];
      if (typeof v === 'string' &&
          /^[a-z0-9_]+\.[a-z0-9_]+$/i.test(v)) {
        manualEntityPrinter[v] = key;
      }
    });
  });

  /* Rekursiv in einem Objekt nach ID-Schlüsseln suchen. Der
     Zusammenhang (Modell/Name im selben Teilobjekt) entscheidet
     über den Drucker, z. B. attributes.printers = [{model:
     „Kobra 3 V2“, printer_id: …}, {model: „Kobra S1“, …}]. */
  var walkIds = function (obj, printer, source, strength, depth,
      label, onlyConfigEntry) {
    if (!obj || typeof obj !== 'object' || depth > 6) return;
    if (Array.isArray(obj)) {
      obj.forEach(function (item) {
        walkIds(item, printer, source, strength, depth + 1,
          label, onlyConfigEntry);
      });
      return;
    }
    var ctxKey = haTextPrinterKey(haObjectContextText(obj));
    var effective = ctxKey || printer;
    var ownLabel = haObjectLabel(obj) || label;
    Object.keys(obj).forEach(function (key) {
      if (HA_SECRET_KEY_RE.test(key) || key === 'entity_id' ||
          key === 'context' || key === 'last_changed' ||
          key === 'last_updated') return;
      var field = haPrintIdFieldForKey(key);
      var value = obj[key];
      /* ACE-/Zubehör-Unterbaum trägt eigene IDs – nie als
         Drucker-Angaben übernehmen (Hauptursache für falsche
         Mehrdeutigkeit bei „Kobra S1 Combo ACE“). */
      if (!field && value && typeof value === 'object' &&
          /^(ace|ace_box|filament_box|multi_color|accessory|zubehoer|zubehör)/i
            .test(key)) return;
      if (field) {
        if (onlyConfigEntry && field !== 'configEntry') return;
        var values = Array.isArray(value) ? value : [value];
        values.forEach(function (v) {
          var vKey = (v && typeof v === 'object')
            ? haTextPrinterKey(haObjectContextText(v)) : '';
          var target = vKey || effective;
          var vLabel = (v && typeof v === 'object')
            ? haObjectLabel(v) : '';
          if (target) {
            addCandidate(target, field, v, source, strength,
              vLabel || ownLabel);
          } else {
            addPool(field, v, source, strength, false,
              vLabel || ownLabel);
          }
        });
        return;
      }
      if (value && typeof value === 'object') {
        walkIds(value, effective, source, strength, depth + 1,
          ownLabel, onlyConfigEntry);
      }
    });
  };

  /* 1) /api/states: Attribute (rekursiv) an Anycubic-Entitäten
     bzw. manuell zugeordneten Entitäten. Fremde Entitäten mit
     printer_id & Co. werden nie übernommen. */
  states.forEach(function (e) {
    if (!e || !e.entity_id) return;
    var manual = manualEntityPrinter[e.entity_id] || '';
    var isAny = haIsAnycubicEntity(e);
    if (!manual && !isAny) return;
    var printer = manual || haGuessPrinter(e);
    if (printer) present[printer] = true;
    var entLabel = String((e.attributes &&
      e.attributes.friendly_name) || e.entity_id);
    var aceEnt = /ace|slot|fach|filament_box|multi_color/.test(
      (e.entity_id + ' ' + entLabel).toLowerCase());
    walkIds(e.attributes || {}, printer,
      'Entitäten in Home Assistant', 3, 0, entLabel, aceEnt);
    /* Manche Mocks/Integrationen legen IDs direkt an die Entität. */
    ['config_entry', 'config_entry_id', 'entry_id', 'printer_id',
     'printerId', 'device_id', 'deviceId'].forEach(function (key) {
      if (e[key] === undefined) return;
      var field = haPrintIdFieldForKey(key);
      if (aceEnt && field !== 'configEntry') return;
      if (printer) {
        addCandidate(printer, field, e[key],
          'Entitäten in Home Assistant', 3, entLabel);
      } else {
        addPool(field, e[key], 'Entitäten in Home Assistant', 3,
          false, entLabel);
      }
    });
  });

  /* 2) /api/services: Auswahlfelder der Anycubic-Aktionen.
     Optionen mit Modell-Beschriftung ordnen eindeutig zu;
     Optionen ohne Beschriftung sind ein Pool (siehe unten).
     Default zählt schwächer, Example am schwächsten und nur
     ohne Platzhalter-Werte. */
  services.forEach(function (entry) {
    if (!entry || !entry.services) return;
    var domainAny = /anycubic/.test(String(entry.domain || ''));
    Object.keys(entry.services).forEach(function (name) {
      var isPrint = name.indexOf('print_and_upload') === 0;
      if (!domainAny && !isPrint) return;
      var fields = (entry.services[name] || {}).fields || {};
      Object.keys(fields).forEach(function (fieldName) {
        var fieldDef = fields[fieldName] || {};
        var selector = fieldDef.selector || {};
        var field = haPrintIdFieldForKey(fieldName);
        if (!field && selector.config_entry) field = 'configEntry';
        if (!field && selector.device) field = 'deviceId';
        if (!field && /printer/.test(fieldName)) field = 'printerId';
        if (!field && /device/.test(fieldName)) field = 'deviceId';
        if (!field && /config|entry/.test(fieldName)) {
          field = 'configEntry';
        }
        if (!field) return;
        var source = 'Auswahlfeld der Start-Aktion';
        var options = null;
        if (selector.select && selector.select.options) {
          options = selector.select.options;
        } else if (selector.options) {
          options = selector.options;
        } else if (fieldDef.options) {
          options = fieldDef.options;
        }
        /* Optionen als Liste ({value,label} oder nackte Werte)
           oder als Zuordnung Wert -> Beschriftung. Beschriftet
           („Mein S1“, „S1“, „Kobra S1“, „Mein Kobra 3“,
           „Kobra 3 V2“) ordnet eindeutig zu; unbeschriftet ist
           ein Pool, der unten über Geräte-/Entitätsnamen
           angereichert und zugeordnet wird. ACE-Optionen sind
           nie der Drucker und fallen ganz raus. */
        var optionList = [];
        if (Array.isArray(options)) {
          optionList = options;
        } else if (options && typeof options === 'object') {
          optionList = Object.keys(options).map(function (k) {
            return { value: k, label: String(options[k] || '') };
          });
        }
        optionList.forEach(function (opt) {
          var value = opt;
          var label = '';
          if (opt && typeof opt === 'object') {
            value = opt.value !== undefined ? opt.value
              : opt.id !== undefined ? opt.id
              : opt.printer_id !== undefined ? opt.printer_id
              : opt.device_id !== undefined ? opt.device_id
              : opt.config_entry;
            label = String(opt.label || opt.name ||
              opt.friendly_name || opt.printer_name ||
              opt.device_name || opt.title || opt.model || '');
            if (!label) label = haObjectLabel(opt);
          }
          if (field !== 'configEntry' &&
              haIsAccessoryText(label)) return;
          var printer = haTextPrinterKey(label);
          if (printer) {
            addCandidate(printer, field, value, source, 3,
              label);
          } else {
            addPool(field, value, source, 3, true, label);
          }
        });
        var descKey = haTextPrinterKey(
          String(fieldDef.name || '') + ' ' +
          String(fieldDef.description || ''));
        if (fieldDef.default !== undefined &&
            fieldDef.default !== null && fieldDef.default !== '') {
          if (descKey) {
            addCandidate(descKey, field, fieldDef.default,
              'Vorgabewert der Start-Aktion', 2);
          } else {
            addPool(field, fieldDef.default,
              'Vorgabewert der Start-Aktion', 2, false);
          }
        }
        if (fieldDef.example !== undefined &&
            fieldDef.example !== null && fieldDef.example !== '') {
          var ex = haIdScalar(fieldDef.example);
          if (ex) {
            if (descKey) {
              addCandidate(descKey, field, ex,
                'Beispielwert der Start-Aktion', 1);
            } else {
              addPool(field, ex, 'Beispielwert der Start-Aktion',
                1, false);
            }
          }
        }
      });
    });
  });

  /* 3) Registry (WebSocket, nur lesend, von Java gefiltert).
     Geräte zuerst als Map: Entität -> Gerät (Name/Modell) und
     Zubehör -> via_device_id -> Drucker-Gerät sind die
     Beziehungen, die Kandidaten eindeutig zuordnen. */
  var deviceMap = {};
  devices.forEach(function (dev) {
    if (!dev || typeof dev !== 'object') return;
    var id = haIdScalar(dev.id || dev.device_id || dev.deviceId);
    if (!id) return;
    var text = haObjectContextText(dev);
    var identAny = (Array.isArray(dev.identifiers)
      ? dev.identifiers : []).some(function (ident) {
        var domain = Array.isArray(ident)
          ? String(ident[0] || '')
          : String((ident && ident.domain) || '');
        return /anycubic|kobra/i.test(domain);
      });
    deviceMap[id] = { dev: dev, text: text,
      label: haObjectLabel(dev),
      printer: haTextPrinterKey(text),
      accessory: haIsAccessoryText(text),
      identifiersAny: identAny,
      entries: (Array.isArray(dev.config_entries)
        ? dev.config_entries : []).map(haIdScalar)
        .filter(Boolean),
      via: haIdScalar(dev.via_device_id || dev.viaDeviceId) };
  });
  var entryDeviceLabels = {};
  Object.keys(deviceMap).forEach(function (id) {
    var info = deviceMap[id];
    if (info.accessory || !info.label) return;
    var entries = Array.isArray(info.dev.config_entries)
      ? info.dev.config_entries : [];
    entries.forEach(function (entryId) {
      var key = haIdScalar(entryId);
      if (!key) return;
      entryDeviceLabels[key] = entryDeviceLabels[key] || [];
      if (entryDeviceLabels[key].indexOf(info.label) < 0) {
        entryDeviceLabels[key].push(info.label);
      }
    });
  });
  var anycubicEntryIds = {};
  configEntries.forEach(function (entry) {
    if (!entry || typeof entry !== 'object') return;
    var id = haIdScalar(entry.entry_id || entry.entryId || entry.id);
    var text = String(entry.domain || '') + ' ' +
      String(entry.title || '');
    var isAny = /anycubic|kobra/i.test(text);
    var printer = haTextPrinterKey(text);
    if (id && isAny) anycubicEntryIds[id] = true;
    var entryLabel = String(entry.title || 'Anycubic Cloud');
    if (id && entryDeviceLabels[id]) {
      entryLabel += ' (' + entryDeviceLabels[id].join(', ') + ')';
    }
    if (id && isAny && printer) {
      addCandidate(printer, 'configEntry', id,
        'Konfigurations-Einträge in Home Assistant', 3,
        entryLabel);
    } else if (id && isAny) {
      addPool('configEntry', id,
        'Konfigurations-Einträge in Home Assistant', 3, true,
        entryLabel);
    }
    if (isAny || printer) {
      walkIds(entry, printer,
        'Konfigurations-Einträge in Home Assistant', 3, 0);
    }
  });
  /* Gerät ist Anycubic-Gerät, wenn Name/Modell, Kennung oder
     sein config_entry dazu gehört – auch bei umbenanntem
     Gerät („Mein Kobra 3“) ohne Modell im Namen. */
  Object.keys(deviceMap).forEach(function (id) {
    var info = deviceMap[id];
    info.isAny = /anycubic|kobra|charlie/i.test(info.text) ||
      info.identifiersAny || info.entries.some(function (e) {
        return anycubicEntryIds[e];
      });
  });
  var entityIsAny = function (ent) {
    if (!ent || !ent.entity_id) return false;
    if (manualEntityPrinter[ent.entity_id]) return true;
    var text = ent.entity_id + ' ' + haObjectContextText(ent);
    if (/anycubic|kobra|charlie/i.test(text) ||
        /anycubic/i.test(String(ent.platform || ''))) return true;
    var devId = haIdScalar(ent.device_id || ent.deviceId);
    if (devId && deviceMap[devId] && deviceMap[devId].isAny) {
      return true;
    }
    var entryId = haIdScalar(ent.config_entry_id ||
      ent.configEntryId || ent.config_entry);
    return !!(entryId && anycubicEntryIds[entryId]);
  };
  var entityPrinterGuess = function (ent) {
    var text = ent.entity_id + ' ' + haObjectContextText(ent);
    var devId = haIdScalar(ent.device_id || ent.deviceId);
    var dev = devId ? deviceMap[devId] : null;
    return manualEntityPrinter[ent.entity_id] ||
      haTextPrinterKey(text) || (dev ? dev.printer : '') ||
      haGuessPrinter({ entity_id: ent.entity_id, attributes: {
        friendly_name: ent.name || ent.original_name || '' } });
  };
  var entityTargetDevice = function (ent) {
    var devId = haIdScalar(ent.device_id || ent.deviceId);
    var dev = devId ? deviceMap[devId] : null;
    if (dev && dev.accessory) return dev.via || '';
    return devId || '';
  };
  /* Vorlauf über alle Registry-Entitäten: Welcher Drucker
     hängt an welchem Gerät? So erben auch Entitäten/Geräte
     ohne eigenen Modellnamen („Mein Kobra 3“, opake Namen)
     die Zuordnung ihrer Schwester-Entitäten desselben
     Geräts. ACE-Entitäten zeigen über via_device_id aufs
     Drucker-Gerät, nie auf sich selbst. */
  var devicePrinters = {};
  entityRegistry.forEach(function (ent) {
    if (!entityIsAny(ent)) return;
    var printer = entityPrinterGuess(ent);
    var target = entityTargetDevice(ent);
    if (!printer || !target) return;
    devicePrinters[target] = devicePrinters[target] || {};
    devicePrinters[target][printer] = true;
  });
  var linkedPrinterForDevice = function (deviceId) {
    var linked = deviceId && devicePrinters[deviceId]
      ? Object.keys(devicePrinters[deviceId]) : [];
    return linked.length === 1 ? linked[0] : '';
  };
  entityRegistry.forEach(function (ent) {
    if (!ent || !ent.entity_id) return;
    var text = ent.entity_id + ' ' + haObjectContextText(ent);
    if (!entityIsAny(ent)) return;
    var entDeviceId = haIdScalar(ent.device_id || ent.deviceId);
    var entDevice = entDeviceId ? deviceMap[entDeviceId] : null;
    /* Zuordnung notfalls von Schwester-Entitäten desselben
       Geräts erben (Vorlauf oben). */
    var printer = entityPrinterGuess(ent) ||
      linkedPrinterForDevice(entityTargetDevice(ent));
    if (printer) present[printer] = true;
    var entRegLabel = String(ent.name || ent.original_name ||
      ent.entity_id);
    var aceRegEnt = haIsAccessoryText(text) ||
      /slot|humidity|feuchtigkeit/.test(text.toLowerCase());
    var role = haEntityRole({ entity_id: ent.entity_id,
      attributes: { friendly_name: ent.name ||
        ent.original_name || '' } });
    /* Geräte-ID der Status-/Temperatur-Entitäten ist das
       Drucker-Gerät; ACE-/Kamera-Entitäten können an einem
       eigenen Gerät hängen und zählen schwächer. */
    var deviceStrength = ['status', 'progress', 'nozzle', 'bed',
      'chamber', 'online', 'printing'].indexOf(role) >= 0 ? 3 : 2;
    var deviceId = entDeviceId;
    /* Hängt die Entität am ACE-Gerät, ist dessen via_device_id
       das Drucker-Gerät – die ACE-Geräte-ID selbst nie nehmen. */
    if (deviceId && entDevice && entDevice.accessory) {
      deviceId = entDevice.via || '';
      deviceStrength = 3;
    } else if (deviceId && aceRegEnt && !entDevice) {
      deviceId = '';
    }
    var devLabel = (deviceId && deviceMap[deviceId] &&
      deviceMap[deviceId].label) || entRegLabel;
    if (deviceId && printer) {
      devicePrinters[deviceId] = devicePrinters[deviceId] || {};
      devicePrinters[deviceId][printer] = true;
      addCandidate(printer, 'deviceId', deviceId,
        'Entitäten-Registry in Home Assistant', deviceStrength,
        devLabel);
    } else if (deviceId) {
      addPool('deviceId', deviceId,
        'Entitäten-Registry in Home Assistant', deviceStrength,
        false, devLabel);
    }
    var entryId = haIdScalar(ent.config_entry_id ||
      ent.configEntryId || ent.config_entry);
    /* Fremder config_entry (andere Integration am selben
       Gerät) ist nie der Anycubic-Eintrag. */
    if (entryId && Object.keys(anycubicEntryIds).length &&
        !anycubicEntryIds[entryId]) entryId = '';
    var entryRegLabel = entryId && entryDeviceLabels[entryId]
      ? 'Anycubic Cloud (' + entryDeviceLabels[entryId].join(', ') +
        ')' : devLabel || entRegLabel;
    if (entryId && printer) {
      addCandidate(printer, 'configEntry', entryId,
        'Entitäten-Registry in Home Assistant', 3, entryRegLabel);
    } else if (entryId) {
      addPool('configEntry', entryId,
        'Entitäten-Registry in Home Assistant', 3, false,
        entryRegLabel);
    }
    var entRest = Object.assign({}, ent);
    delete entRest.device_id; delete entRest.deviceId;
    delete entRest.config_entry_id; delete entRest.configEntryId;
    delete entRest.config_entry;
    walkIds(entRest, printer,
      'Entitäten-Registry in Home Assistant', 3, 0, entRegLabel,
      aceRegEnt);
  });
  devices.forEach(function (dev) {
    if (!dev || typeof dev !== 'object') return;
    var text = haObjectContextText(dev);
    var deviceId = haIdScalar(dev.id || dev.device_id ||
      dev.deviceId);
    var linked = deviceId && devicePrinters[deviceId]
      ? Object.keys(devicePrinters[deviceId]) : [];
    var devInfo = deviceId ? deviceMap[deviceId] : null;
    var isAny = /anycubic|kobra|charlie/i.test(text) ||
      linked.length > 0 || (devInfo && devInfo.isAny);
    if (!isAny) return;
    var printer = haTextPrinterKey(text);
    if (!printer && linked.length === 1) printer = linked[0];
    if (linked.length > 1) printer = '';
    if (printer) present[printer] = true;
    /* ACE-/Zubehör-Gerät ist nie das Drucker-Gerät – auch nicht
       als „Kobra S1 Combo ACE“. Seine Geräte-ID/Kennung nie als
       device_id/printer_id nehmen; via_device_id zeigt dagegen
       aufs echte Drucker-Gerät. */
    var accessory = haIsAccessoryText(text);
    var devLabel2 = haObjectLabel(dev);
    var viaId = haIdScalar(dev.via_device_id || dev.viaDeviceId);
    if (accessory && viaId && printer) {
      var viaInfo = deviceMap[viaId];
      addCandidate(printer, 'deviceId', viaId,
        'Geräte-Registry in Home Assistant (ACE hängt am Drucker)',
        3, (viaInfo && viaInfo.label) || '');
    }
    if (deviceId && printer && !accessory) {
      addCandidate(printer, 'deviceId', deviceId,
        'Geräte-Registry in Home Assistant', 3, devLabel2);
    } else if (deviceId && !accessory) {
      addPool('deviceId', deviceId,
        'Geräte-Registry in Home Assistant', 3, false, devLabel2);
    }
    var entryIds = (Array.isArray(dev.config_entries)
      ? dev.config_entries : []).map(haIdScalar).filter(Boolean);
    var anyEntryIds = entryIds.filter(function (id) {
      return anycubicEntryIds[id];
    });
    /* Sind Anycubic-Einträge bekannt, zählen nur sie; sonst
       (Registry nur teilweise lesbar) die Einträge des Geräts. */
    var useEntryIds = anyEntryIds.length ? anyEntryIds
      : Object.keys(anycubicEntryIds).length ? [] : entryIds;
    if (printer && useEntryIds.length === 1 && !accessory) {
      addCandidate(printer, 'configEntry', useEntryIds[0],
        'Geräte-Registry in Home Assistant', 3, devLabel2);
    } else if (!accessory) {
      useEntryIds.forEach(function (id) {
        addPool('configEntry', id,
          'Geräte-Registry in Home Assistant', 3, false,
          entryDeviceLabels[id]
            ? 'Anycubic Cloud (' +
              entryDeviceLabels[id].join(', ') + ')'
            : devLabel2);
      });
    }
    /* Geräte-Kennung der Integration kann die printer_id sein –
       nur schwacher Kandidat, nie gegen stärkere Quellen. */
    var identifiers = Array.isArray(dev.identifiers)
      ? dev.identifiers : [];
    identifiers.forEach(function (ident) {
      var identDomain = '';
      var identValue = '';
      if (Array.isArray(ident) && ident.length >= 2) {
        identDomain = String(ident[0] || '');
        identValue = ident[1];
      } else if (ident && typeof ident === 'object') {
        identDomain = String(ident.domain || '');
        identValue = ident.identifier !== undefined
          ? ident.identifier : ident.id;
      }
      if (accessory) return;
      if (!/anycubic|kobra/i.test(identDomain)) return;
      var v = haIdScalar(identValue);
      if (!v || v === deviceId) return;
      /* ACE-Kennung am Drucker-Gerät ist nicht die printer_id. */
      if (haIsAccessoryText(v)) return;
      /* hass-anycubic: Drucker-Kennung ist
         „<user_id>-<printer_id>“, ACE „…-ace0“ (oben raus).
         Nur der Zahlenteil hinten ist die printer_id – die
         ganze Kennung als printer_id war der 400-Fehler. */
      var userPrinter = /^(\d+)-(\d+)$/.exec(v);
      if (userPrinter) {
        v = userPrinter[2];
      } else if (!/^\d+$/.test(v)) {
        /* Kennung wie „kobra_s1_12345“ / „charlies_s1_12345“:
           nur die reine Nummer am Ende kann die printer_id
           sein, schwacher Kandidat (Pool bestätigt sie unten). */
        var tail = /(\d{3,})$/.exec(v);
        if (!tail) return;
        v = tail[1];
      }
      if (printer) {
        addCandidate(printer, 'printerId', v,
          'Geräte-Kennung in Home Assistant', 1, devLabel2);
      } else {
        addPool('printerId', v,
          'Geräte-Kennung in Home Assistant', 1, false, devLabel2);
      }
    });
    /* hass-anycubic legt die printer_id direkt ans Gerät:
       serial_number = printer_id, hw_version =
       „Printer ID: <printer_id>“. Starker, eindeutiger Beleg. */
    if (!accessory) {
      var serialId = '';
      var hwMatch = /printer\s*id\s*:\s*(\d+)/i
        .exec(String(dev.hw_version || ''));
      if (hwMatch) serialId = hwMatch[1];
      else if (haIsValidPrinterId(dev.serial_number)) {
        serialId = String(dev.serial_number).trim();
      }
      if (serialId && printer) {
        addCandidate(printer, 'printerId', serialId,
          'Geräte-Registry in Home Assistant (Printer ID am Gerät)',
          3, devLabel2);
      } else if (serialId) {
        addPool('printerId', serialId,
          'Geräte-Registry in Home Assistant (Printer ID am Gerät)',
          3, false, devLabel2);
      }
    }
    var devRest = Object.assign({}, dev);
    delete devRest.id; delete devRest.device_id;
    delete devRest.deviceId; delete devRest.config_entries;
    delete devRest.identifiers;
    walkIds(devRest, printer, 'Geräte-Registry in Home Assistant',
      3, 0, devLabel2, accessory);
  });

  /* Pool ohne Drucker-Beschriftung auflösen – nur eindeutig:
     config_entry ist der Integrations-Eintrag (für beide
     Drucker derselbe), wenn es genau einen gibt. printer_id/
     device_id ohne Beschriftung nur, wenn Home Assistant nur
     einen der beiden Drucker kennt, oder per Ausschluss aus
     einer vollständigen Optionsliste (genau zwei Werte, einer
     ist schon sicher zugeordnet). Sonst mehrdeutig. */
  var candidateList = function (list, field) {
    var byValue = {};
    var order = [];
    (list || []).forEach(function (c) {
      if (!byValue[c.value]) {
        byValue[c.value] = { value: c.value, label: '',
          source: c.source, sources: [] };
        order.push(c.value);
      }
      var item = byValue[c.value];
      /* Pool-Kandidaten mit Geräte-/Entitätsnamen anreichern:
         bester bekannter Name zu diesem Wert gewinnt. */
      var enriched = field && valueLabels[field]
        ? valueLabels[field][c.value] || '' : '';
      [c.label || '', enriched].forEach(function (label) {
        if (haCandidateLabelScore(label) >
            haCandidateLabelScore(item.label)) {
          item.label = label;
        }
      });
      if (item.sources.indexOf(c.source) < 0) {
        item.sources.push(c.source);
      }
    });
    return order.map(function (v) { return byValue[v]; });
  };
  var exhaustivePoolValues = function (field) {
    var values = [];
    pool[field].forEach(function (c) {
      if (c.exhaustive && values.indexOf(c.value) < 0) {
        values.push(c.value);
      }
    });
    return values;
  };
  var resolveField = function (printer, field) {
    var list = candidates[printer][field];
    if (!list.length) return null;
    /* Vollständige Optionsliste der Start-Aktion ist die
       Liste gültiger Werte: Kandidaten außerhalb sind keine
       gültige Angabe (z. B. Geräte-Seriennummer statt
       printer_id). Steht gar kein Kandidat darin, sind die
       Pool-Werte selbst die Auswahl für den Assistenten –
       mit Geräte-/Entitätsnamen angereichert, nicht geraten. */
    var exhaustiveValues = exhaustivePoolValues(field);
    if (exhaustiveValues.length) {
      var inPoolList = list.filter(function (c) {
        return exhaustiveValues.indexOf(c.value) >= 0;
      });
      if (!inPoolList.length) {
        var poolCands = candidateList(pool[field].filter(
          function (c) { return c.exhaustive; }), field);
        return { ambiguous: true, poolOnly: true,
          values: poolCands.map(function (c) { return c.value; }),
          candidates: poolCands,
          sources: poolCands.map(function (c) {
            return c.source;
          }) };
      }
      list = inPoolList;
    }
    var maxStrength = Math.max.apply(null, list.map(function (c) {
      return c.strength;
    }));
    var top = list.filter(function (c) {
      return c.strength === maxStrength;
    });
    var cands = candidateList(top, field);
    var values = cands.map(function (c) { return c.value; });
    if (values.length === 1) {
      var confirmed = exhaustiveValues.length &&
        candidates[printer][field].some(function (c) {
          return exhaustiveValues.indexOf(c.value) < 0;
        });
      return { value: values[0],
        source: top[0].source + (confirmed
          ? ' (durch Auswahlfeld der Start-Aktion bestätigt)'
          : ''),
        strength: maxStrength, candidates: cands };
    }
    /* Mehrere unabhängige Quellen für genau einen Wert
       (z. B. Entitäten + Registry) schlagen einen Einzeltreffer. */
    var multi = cands.filter(function (c) {
      return c.sources.length >= 2;
    });
    if (multi.length === 1 && cands.every(function (c) {
      return c === multi[0] || c.sources.length < 2;
    })) {
      return { value: multi[0].value, source: multi[0].source,
        strength: maxStrength, candidates: cands };
    }
    return { ambiguous: true, values: values, candidates: cands,
      sources: top.map(function (c) { return c.source; }) };
  };
  /* Unbeschrifteter Pool-Wert, der über eine andere Quelle
     (Geräte-Kennung, Entität, Gerätename) genau einem Drucker
     gehört, wird diesem zugeordnet – z. B. Optionsliste
     [111, 222] ohne Labels + Registry-Kennung 111 am Gerät
     „Mein S1“ und 222 am „Kobra 3 V2“. Der andere Drucker
     blockiert den ausgewählten damit nicht. */
  HA_PRINT_ID_FIELDS.forEach(function (f) {
    var field = f[0];
    if (field === 'configEntry') return;
    var seenValues = [];
    pool[field].slice().forEach(function (poolCand) {
      if (seenValues.indexOf(poolCand.value) >= 0) return;
      seenValues.push(poolCand.value);
      var owners = ['s1', 'k3v2'].filter(function (printer) {
        return candidates[printer][field].some(function (c) {
          return c.value === poolCand.value;
        });
      });
      var label = valueLabels[field][poolCand.value] ||
        poolCand.label || '';
      var labelKey = haTextPrinterKey(label);
      if (!owners.length && labelKey &&
          !haIsAccessoryText(label)) owners = [labelKey];
      if (owners.length !== 1) return;
      addCandidate(owners[0], field, poolCand.value,
        poolCand.source +
          ' (über Geräte-/Entitätsname zugeordnet)',
        Math.max(poolCand.strength, 2), label);
    });
  });
  var presentKeys = Object.keys(present);
  HA_PRINT_ID_FIELDS.forEach(function (f) {
    var field = f[0];
    var poolValues = [];
    pool[field].forEach(function (c) {
      if (poolValues.indexOf(c.value) < 0) poolValues.push(c.value);
    });
    if (!poolValues.length) return;
    var maxPool = Math.max.apply(null, pool[field].map(
      function (c) { return c.strength; }));
    var topPool = pool[field].filter(function (c) {
      return c.strength === maxPool;
    });
    var topValues = [];
    topPool.forEach(function (c) {
      if (topValues.indexOf(c.value) < 0) topValues.push(c.value);
    });
    if (field === 'configEntry' && topValues.length === 1) {
      ['s1', 'k3v2'].forEach(function (printer) {
        if (!candidates[printer][field].length) {
          addCandidate(printer, field, topValues[0],
            topPool[0].source, maxPool,
            valueLabels[field][topValues[0]] || topPool[0].label);
        }
      });
      return;
    }
    if (field !== 'configEntry' && topValues.length === 1 &&
        presentKeys.length === 1) {
      var only = presentKeys[0];
      if (!candidates[only][field].length) {
        addCandidate(only, field, topValues[0], topPool[0].source,
          maxPool,
          valueLabels[field][topValues[0]] || topPool[0].label);
      }
      return;
    }
    /* Ausschluss: vollständige Optionsliste mit genau zwei
       Werten, ein Drucker ist schon sicher zugeordnet. */
    var exhaustive = topPool.some(function (c) {
      return c.exhaustive;
    });
    if (field !== 'configEntry' && exhaustive &&
        topValues.length === 2) {
      var resolved = { s1: resolveField('s1', field),
        k3v2: resolveField('k3v2', field) };
      ['s1', 'k3v2'].forEach(function (printer) {
        var other = printer === 's1' ? 'k3v2' : 's1';
        if (!resolved[printer] && resolved[other] &&
            resolved[other].value &&
            topValues.indexOf(resolved[other].value) >= 0) {
          var rest = topValues.filter(function (v) {
            return v !== resolved[other].value;
          });
          if (rest.length === 1) {
            var restCand = topPool.filter(function (c) {
              return c.value === rest[0];
            })[0] || {};
            addCandidate(printer, field, rest[0],
              'Auswahlfeld der Start-Aktion (Ausschluss)', 3,
              valueLabels[field][rest[0]] || restCand.label);
          }
        }
      });
    }
  });

  var out = { s1: { sources: {} }, k3v2: { sources: {} },
    ambiguous: { s1: {}, k3v2: {} },
    pool: {},
    selectedPrinter: selected,
    selectedCandidates: {},
    present: Object.keys(present),
    searched: { states: states.length > 0,
      services: services.length > 0,
      registry: configEntries.length > 0 || devices.length > 0 ||
        entityRegistry.length > 0 } };
  HA_PRINT_ID_FIELDS.forEach(function (f) {
    out.pool[f[0]] = candidateList(pool[f[0]], f[0]);
  });
  ['s1', 'k3v2'].forEach(function (printer) {
    HA_PRINT_ID_FIELDS.forEach(function (f) {
      var field = f[0];
      var other = printer === 's1' ? 'k3v2' : 's1';
      /* Werte, die nur dem anderen Drucker gehören, gehören
         nicht in die Auswahl für diesen Drucker. */
      var otherOnlyValues = candidates[other][field]
        .map(function (c) { return c.value; })
        .filter(function (v) {
          return !candidates[printer][field].some(function (c) {
            return c.value === v;
          });
        });
      var poolForPrinter = out.pool[field].filter(function (c) {
        return otherOnlyValues.indexOf(c.value) < 0;
      });
      var resolved = resolveField(printer, field);
      if (resolved && resolved.value) {
        out[printer][field] = resolved.value;
        out[printer].sources[field] = resolved.source;
      } else if (resolved && resolved.ambiguous) {
        out.ambiguous[printer][field] = {
          values: resolved.values, sources: resolved.sources,
          candidates: resolved.candidates,
          poolCandidates: poolForPrinter.length
            ? poolForPrinter : out.pool[field] };
      } else if (out.pool[field].length &&
          (present[printer] || selected === printer)) {
        /* Nichts zugeordnet, aber Pool-Werte da: Auswahl-
           Assistent statt Sackgasse – auch bei nur einem
           Kandidaten und auch, wenn die gefilterte
           Kandidatenliste leer ist, aber Pool-Werte existieren
           (dann zeigt der Assistent die Pool-Werte mit ihren
           Druckernamen). Ausgewählter Drucker zählt auch ohne
           erkannte Entitäten, der andere blockiert ihn nicht. */
        out.ambiguous[printer][field] = {
          values: poolForPrinter.map(function (c) {
            return c.value;
          }),
          candidates: poolForPrinter,
          poolCandidates: out.pool[field],
          sources: pool[field].map(function (c) {
            return c.source;
          }) };
      }
    });
  });
  /* Verbindliche Auswahl: Nur Kandidaten des ausgewählten
     Druckers zählen für ihn – der andere erzeugt keine
     Mehrdeutigkeit und taucht in seiner Auswahl nicht auf. */
  if (selected) {
    out.selectedCandidates = out.ambiguous[selected] || {};
  }
  return out;
}

/* Gefundene Angaben in die Zuordnung übernehmen: manuelle Werte
   gewinnen immer, automatisch gefüllte dürfen bei eindeutigem
   neuen Fund aktualisiert werden. Herkunft steht in
   <feld>Source („auto:…“ oder „manuell“). */
function haMergePrintIds(mapping, discovered) {
  var out = JSON.parse(JSON.stringify(mapping || {}));
  var info = { s1: {}, k3v2: {} };
  var changed = false;
  ['s1', 'k3v2'].forEach(function (printer) {
    out[printer] = out[printer] || {};
    HA_PRINT_ID_FIELDS.forEach(function (f) {
      var field = f[0];
      var disc = discovered && discovered[printer]
        ? discovered[printer][field] : '';
      var discSource = discovered && discovered[printer] &&
        discovered[printer].sources
        ? discovered[printer].sources[field] || '' : '';
      var current = out[printer][field] || '';
      var sourceKey = field + 'Source';
      var currentSource = out[printer][sourceKey] || '';
      var isAuto = /^auto/.test(currentSource);
      var isChoice = /^auswahl/.test(currentSource);
      /* Alt gespeichertes printer_id im falschen Format
         (z. B. „<user>-<printer>“) ist beweisbar ungültig und
         kippte jeden Start mit 400: durch gültigen Fund
         ersetzen, sonst löschen – auch bei manueller Herkunft. */
      var invalidStored = field === 'printerId' && current &&
        !haIsValidPrinterId(current);
      if (invalidStored && !disc) {
        delete out[printer][field];
        delete out[printer][sourceKey];
        changed = true;
        current = '';
        currentSource = '';
        isAuto = false;
        isChoice = false;
      }
      if (disc && (!current || isAuto || invalidStored)) {
        var newSource = 'auto:' + discSource;
        if (current !== disc || currentSource !== newSource) {
          out[printer][field] = disc;
          out[printer][sourceKey] = newSource;
          changed = true;
          current = disc;
          currentSource = newSource;
          isAuto = true;
        }
      }
      var amb = discovered && discovered.ambiguous &&
        discovered.ambiguous[printer]
        ? discovered.ambiguous[printer][field] : null;
      var poolCandidates = (amb && amb.poolCandidates) ||
        (discovered && discovered.pool
          ? discovered.pool[field] : null) || [];
      info[printer][field] = {
        value: current || '',
        origin: current ? (isAuto ? 'auto'
          : isChoice ? 'auswahl' : 'manuell') : '',
        source: current
          ? (isAuto ? currentSource.replace(/^auto:/, '')
            : isChoice ? 'von dir ausgewählt (Assistent)'
            : 'manuell eingetragen') : '',
        ambiguousCandidates: amb && amb.candidates
          ? amb.candidates : [],
        /* Pool-Werte bleiben für den Assistenten erhalten,
           auch wenn die Kandidatenliste leer ist. */
        poolCandidates: poolCandidates,
        discoveredValue: disc || '',
        discoveredSource: discSource,
        ambiguous: !!amb,
        ambiguousCount: amb
          ? Math.max(amb.values ? amb.values.length : 0,
              amb.candidates ? amb.candidates.length : 0,
              poolCandidates.length ? 1 : 0) : 0
      };
    });
  });
  return { mapping: out, changed: changed, info: info };
}
function haPrintIdSummary(infoForPrinter) {
  var info = infoForPrinter || {};
  return HA_PRINT_ID_FIELDS.map(function (f) {
    var item = info[f[0]] || {};
    var state = item.value
      ? (item.origin === 'auto' ? 'automatisch gefunden'
        : item.origin === 'auswahl'
          ? 'von dir ausgewählt (Assistent)'
          : 'manuell eingetragen')
      : item.ambiguous
        ? 'mehrdeutig (Auswahl-Assistent hilft)' : 'fehlt';
    return f[1] + ': ' + state;
  }).join(' · ');
}

/* Auswahl-Assistent: direkt im Fehler, sobald für den
   ausgewählten Drucker Kandidaten oder Pool-Werte da sind –
   auch bei nur einem Kandidaten (bestätigen statt Sackgasse)
   und auch, wenn die Kandidatenliste leer ist, aber
   Pool-Werte existieren. Gezeigt werden verständliche
   Drucker-/Gerätenamen und die Herkunft – keine rohen IDs
   als Beschriftung. Die Auswahl wird gespeichert (Herkunft
   „auswahl“, gewinnt wie manuell), gilt nur für diesen
   Drucker und danach geht es weiter. Kein manuelles
   ID-Eintragen im Normalweg. */
function haPrintIdCandidateLabel(printerKey, field, cand, index) {
  var printerName = printerKey === 'k3v2' ? 'Kobra 3 V2'
    : 'Kobra S1 Combo';
  var label = cand && cand.label
    ? haCandidateLabel(cand.label, cand.value) : '';
  if (!label) {
    label = printerName + ' – Kandidat ' + (index + 1) +
      ' (ohne Namen in Home Assistant)';
  }
  var source = cand && cand.source ? ' · ' + cand.source : '';
  return label + source;
}
function haPrintIdWizardCandidates(item) {
  if (!item) return [];
  if (item.ambiguousCandidates &&
      item.ambiguousCandidates.length) {
    return item.ambiguousCandidates;
  }
  return item.poolCandidates || [];
}
function haPrintIdWizardHtml(printerKey, infoForPrinter,
    missingFields) {
  var printerName = printerKey === 'k3v2' ? 'Kobra 3 V2'
    : 'Kobra S1 Combo';
  var fields = HA_PRINT_ID_FIELDS.filter(function (f) {
    var item = infoForPrinter && infoForPrinter[f[0]];
    if (!item || item.value) return false;
    if (missingFields && missingFields.indexOf(f[1]) < 0) {
      return false;
    }
    return haPrintIdWizardCandidates(item).length >= 1;
  });
  if (!fields.length) return '';
  var total = fields.reduce(function (sum, f) {
    return sum + haPrintIdWizardCandidates(
      infoForPrinter[f[0]]).length;
  }, 0);
  var html = '<div class="send-status"><strong>Welcher Eintrag ' +
    'gehört zu deinem ' + esc(printerName) + '?</strong><br>' +
    'Du hast den ' + esc(printerName) + ' ausgewählt – dafür ' +
    'habe ich in Home Assistant ' +
    (total === 1
      ? 'einen möglichen Eintrag gefunden. Bitte bestätige, ' +
        'dass er zu deinem Drucker gehört'
      : 'mehrere mögliche Einträge gefunden und rate nicht, ' +
        'damit nichts am falschen Drucker startet. Wähle bitte ' +
        'den passenden Eintrag') +
    '; deine Auswahl wird für diesen Drucker gespeichert und ' +
    'danach geht es weiter. Du musst keine ID eintragen. ' +
    'Es wurde noch nichts hochgeladen und nichts ' +
    'gestartet.</div>';
  fields.forEach(function (f) {
    var item = infoForPrinter[f[0]];
    html += '<div class="field"><label for="ha-choose-' + f[0] +
      '">' + f[1] + ' für ' + esc(printerName) + '</label>' +
      '<select id="ha-choose-' + f[0] + '" data-ha-choose-field="' +
      f[0] + '">' +
      haPrintIdWizardCandidates(item).map(function (cand, i) {
        return '<option value="' + esc(cand.value) + '">' +
          esc(haPrintIdCandidateLabel(printerKey, f[0], cand, i)) +
          '</option>';
      }).join('') + '</select></div>';
  });
  html += '<div class="actions"><button class="btn primary" ' +
    'id="ha-choose-save">Auswahl speichern und weiter</button>' +
    '<button class="btn" id="ha-choose-cancel">Abbrechen</button>' +
    '</div>';
  return html;
}
function haSavePrintIdChoice(printerKey, choices) {
  var settings = haSettings();
  settings.mapping[printerKey] = settings.mapping[printerKey] || {};
  var saved = [];
  HA_PRINT_ID_FIELDS.forEach(function (f) {
    var value = choices && choices[f[0]];
    if (!value) return;
    settings.mapping[printerKey][f[0]] = String(value);
    settings.mapping[printerKey][f[0] + 'Source'] =
      'auswahl:Assistent';
    saved.push(f[0]);
    if (haState.printIdInfo && haState.printIdInfo[printerKey] &&
        haState.printIdInfo[printerKey][f[0]]) {
      var item = haState.printIdInfo[printerKey][f[0]];
      item.value = String(value);
      item.origin = 'auswahl';
      item.source = 'von dir ausgewählt (Assistent)';
      item.ambiguous = false;
      item.ambiguousCandidates = [];
      item.poolCandidates = [];
    }
  });
  if (saved.length) saveHaSettings(settings);
  return saved;
}
function haShowPrintIdWizard(printerKey, missingFields) {
  var info = haState.printIdInfo &&
    haState.printIdInfo[printerKey];
  var html = haPrintIdWizardHtml(printerKey, info, missingFields);
  if (!html) return false;
  setSendHtml(html);
  var save = document.getElementById('ha-choose-save');
  if (save) save.addEventListener('click', function () {
    var choices = {};
    document.querySelectorAll('[data-ha-choose-field]')
      .forEach(function (el) {
        choices[el.getAttribute('data-ha-choose-field')] = el.value;
      });
    haSavePrintIdChoice(printerKey, choices);
    /* Frisch prüfen (Status + Angaben) – Upload erst danach,
       Start weiter nur nach eigener Bestätigung. */
    haPrepareUpload();
  });
  var cancel = document.getElementById('ha-choose-cancel');
  if (cancel) cancel.addEventListener('click', function () {
    haSendError('Abgebrochen. Es wurde nichts hochgeladen und ' +
      'nichts gestartet. Die Auswahl kannst du jederzeit hier ' +
      'oder unter „Home Assistant“ beim Drucker treffen.');
  });
  return true;
}
/* uploaded_gcode_file aus der Upload-Antwort ableiten: erst
   ausdrückliche Felder der Antwort, sonst der hochgeladene
   Dateiname. */
function haUploadedFileFromResponse(res, fallbackName) {
  var r = res || {};
  var value = r.uploadedGcodeFile || r.uploaded_gcode_file ||
    r.uploadedFile || r.gcodeFile || r.fileName || r.filename ||
    r.name || '';
  value = String(value || '').trim();
  if (!value && r.body && typeof r.body === 'object') {
    value = String(r.body.uploaded_gcode_file ||
      r.body.uploaded_file || r.body.gcode_file ||
      r.body.filename || r.body.file_name || '').trim();
  }
  return value || String(fallbackName || '');
}
function haSizeProblem(bytes) {
  if (!bytes) return null;
  if (bytes > HA_UPLOAD_MAX_BYTES) {
    return 'Die G-Code-Datei ist ' +
      (Math.round(bytes / 104857.6) / 10).toString().replace('.', ',') +
      ' MB groß. Home Assistant nimmt über diesen Weg nur etwa ' +
      '10–16 MB an – das würde abgelehnt. Bitte stattdessen ' +
      '„Über Cloud drucken“ nehmen (dort gehen bis 200 MB).';
  }
  return null;
}
function haSizeWarning(bytes) {
  if (bytes > HA_UPLOAD_WARN_BYTES && !haSizeProblem(bytes)) {
    return 'Die Datei ist über 10 MB groß. Home Assistant nimmt je ' +
      'nach Einstellung nur 10–16 MB an – wenn der Upload abgelehnt ' +
      'wird, nimm „Über Cloud drucken“.';
  }
  return null;
}


/* ---------- Fehlertexte je errorKind (Java liefert errorKind,
   via, fallbackUsed defensiv – fehlen sie, wie bisher) ---------- */
function haErrorKindOf(res) {
  if (!res) return '';
  var kind = String(res.errorKind || res.kind || '').toLowerCase();
  if (kind) return kind;
  var status = Number(res.status || 0);
  if (status === 401 || status === 403) return 'auth';
  if (status === 413) return 'too_large';
  if ('status' in res && status === 0 && res.ok === false) {
    return 'unreachable';
  }
  return '';
}
function haErrorText(res) {
  var kind = haErrorKindOf(res);
  var original = res && res.error ? String(res.error) : '';
  var detail = original + ' ' + String((res && res.errorBody) || '');
  if (/fetch project gcode data|AMS paint info/i.test(detail)) {
    /* Seit 2.10.16 schreibt DruckWerk paint_info + filament used
       als Liste ans G-Code-Ende; bleibt der Fehler, ist es meist
       eine alte/fremde Datei oder der Cloud-Weg der Integration. */
    var why = 'Die Anycubic-Integration kann die Filamentdaten ' +
      'dieser G-Code-Datei nicht lesen (paint_info fehlt oder ' +
      'die Cloud liefert keine Projektdaten).';
    var todo = 'Die Datei wurde nicht gestartet. Datei in ' +
      'DruckWerk neu slicen (ab 2.10.16 mit Filamentdaten am ' +
      'Dateiende) und erneut senden; bleibt es dabei, ' +
      '„Über Cloud drucken“ nehmen.';
    return { kind: kind, text: why, next: todo,
      full: why + ' ' + todo };
  }
  var known = [
    [/timeout|timed_out/,
      'Home Assistant hat nicht innerhalb von ' +
      Math.round(HA_STATUS_TIMEOUT_MS / 1000) + ' Sekunden geantwortet ' +
      '(Zeitlimit).',
      'Die Bibliothek bleibt nutzbar. Prüfe WLAN/Adresse und tippe ' +
      '„Erneut versuchen“ oder „Verbindung prüfen“.'],
    [/unreach|network|offline|connect|dns|host/,
      'Home Assistant ist nicht erreichbar.',
      'Prüfe: Läuft Home Assistant, bist du im richtigen WLAN ' +
      '(zuhause) bzw. stimmt die Fern-Adresse (https)? ' +
      'Unterwegs hilft auch dein WireGuard-VPN nach Hause. ' +
      'Dann „Verbindung testen“ tippen – er sagt, ob zuhause ' +
      'oder fern erreichbar war.'],
    [/auth|token|unauthor|forbidden|401|403|credential/,
      'Der Token wird von Home Assistant abgelehnt.',
      'Erstelle in Home Assistant unter Profil → Sicherheit einen ' +
      'neuen Long-Lived Token und trage ihn hier neu ein.'],
    [/integration|service|print_and_upload|no_service|missing_service/,
      'Die Anycubic-Integration in Home Assistant meldet die ' +
      'nötige Aktion nicht.',
      'Prüfe in Home Assistant, ob „Anycubic Cloud“ ' +
      '(hass-anycubic_cloud_v3) eingerichtet und aktuell ist und ' +
      'die Drucker dort zu sehen sind.'],
    [/entit|no_entities|missing_entities|not_found|404/,
      'Die nötigen Drucker-Entitäten fehlen in Home Assistant.',
      'Prüfe in Home Assistant, ob die Drucker in der ' +
      'Anycubic-Integration auftauchen, und dann hier die ' +
      'Entitäten-Zuordnung unter dem Drucker.'],
    [/too_large|too_big|size|413|large/,
      'Die Datei ist für Home Assistant zu groß.',
      'Home Assistant nimmt über diesen Weg nur etwa 10–16 MB an. ' +
      'Nimm stattdessen „Über Cloud drucken“ (bis 200 MB).'],
    [/not_configured|no_config|unconfigured/,
      'Home Assistant ist noch nicht eingerichtet.',
      'Trage unten Adresse und Long-Lived Token ein und tippe ' +
      '„Speichern & Verbindung testen“.'],
    [/camera/,
      'Das Kamerabild hat nicht geklappt.',
      'Wähle unten eine andere Kamera-Entität oder prüfe in Home ' +
      'Assistant, ob die Kamera dort ein Bild zeigt.']
  ];
  for (var i = 0; i < known.length; i++) {
    if (known[i][0].test(kind)) {
      return { kind: kind, text: known[i][1], next: known[i][2],
        full: known[i][1] + ' ' + known[i][2] };
    }
  }
  var text = original || 'Home Assistant hat nicht geantwortet.';
  var next = 'Bitte Status aktualisieren und es dann erneut ' +
    'versuchen. Bleibt es dabei, „Verbindung testen“ tippen.';
  var bodyText = res && res.errorBody
    ? haScrubDiagText(String(res.errorBody)).slice(0, 400) : '';
  if (bodyText) {
    next += ' Home Assistant meldet: ' + bodyText +
      ' (vollständig kopierbar in Einstellungen → Diagnose).';
  } else if (Number(res && res.status || 0) >= 400) {
    next += ' Details stehen kopierbar in Einstellungen → ' +
      'Diagnose.';
  }
  return { kind: kind, text: text, next: next,
    full: text + ' ' + next };
}
/* Welcher Schritt ist fehlgeschlagen: Upload (Schritt 1,
   startet nichts) oder Start-Aktion (Schritt 2, Upload war
   schon ok)? Klar auf Deutsch, inkl. HTTP-Status. */
function haStepErrorText(step, res) {
  var status = Number(res && (res.status || res.httpStatus) || 0);
  var base = haErrorText(res || {}).full;
  if (step === 'upload') {
    return 'Schritt 1 (Upload an Home Assistant) ist ' +
      'fehlgeschlagen' + (status ? ' (HTTP ' + status + ')' : '') +
      ': ' + base + ' Es wurde nichts gestartet.';
  }
  if (step === 'start') {
    return 'Schritt 2 (Start-Aktion in Home Assistant) ist ' +
      'fehlgeschlagen' + (status ? ' (HTTP ' + status + ')' : '') +
      ': Der Upload (Schritt 1) war in Ordnung, aber Home ' +
      'Assistant hat den Start abgelehnt. ' + base +
      (status === 400
        ? ' Bitte Drucker-Zuordnung und Start-Angaben prüfen ' +
          'und die Diagnose kopieren – nicht automatisch ' +
          'erneut starten.'
        : '');
  }
  return base;
}
function haHttpText(status) {
  status = Number(status || 0);
  if (!status) return 'Keine HTTP-Antwort (nicht erreichbar oder ' +
    'Zeitlimit überschritten).';
  if (status === 401 || status === 403) return 'HTTP ' + status +
    ': Home Assistant erreichbar, aber Token abgelehnt.';
  if (status === 404) return 'HTTP 404: Adresse/Entität/Aktion ' +
    'nicht gefunden – Adresse (Port 8123) und Integration prüfen.';
  if (status === 400) return 'HTTP 400: Anfrage ungültig – ' +
    'Zuordnung/Angaben prüfen.';
  if (status === 413) return 'HTTP 413: Datei für Home Assistant ' +
    'zu groß.';
  if (status >= 300 && status < 400) return 'HTTP ' + status +
    ': Adresse leitet um – direkte HA-Adresse eintragen.';
  if (status >= 500) return 'HTTP ' + status + ': Interner Fehler ' +
    'in Home Assistant – dort ins Protokoll schauen.';
  if (status >= 200 && status < 300) return 'HTTP ' + status +
    ': Home Assistant hat geantwortet.';
  return 'HTTP ' + status + ': Unerwartete Antwort von Home Assistant.';
}
function haScrubDiagText(text) {
  /* Zugangsdaten-Felder vollständig entfernen, nicht nur den
     Wert redigieren: kein Token-Feld im Diagnose-Export. */
  return String(text || '')
    .replace(/"(?:token|access_token|refresh_token|password|passwort|secret|api[_-]?key|authorization|cookie|credential)"\s*:\s*"[^"]*"\s*,?/gi,
      '')
    .replace(/Bearer\s+[^\s"']+/gi, '[entfernt]')
    .replace(/([?&])(?:token|access_token|api_key|password)=[^&\s"']+&?/gi,
      '$1')
    .replace(/(https?:\/\/)[^/@\s"']+@/gi, '$1')
    .replace(/^\s*(?:token|access_token|refresh_token|password|passwort|secret|api[_-]?key|authorization|cookie|credential)\b[^\n]*\n?/gim,
      '')
    .replace(/\b(?:token|access_token|passwort|password|secret|api[_-]?key|authorization|cookie)\b\s*[:=]\s*[^\s,;}"']+/gi,
      '[entfernt]');
}
/* HA-Fehlerantwort für die Diagnose: Status + Body bereinigt
   und gekappt. Niemals Token/Secrets – Java bereinigt schon,
   hier wird noch einmal bereinigt (doppelt hält besser). */
function haLastErrorFromResponse(res, context, payloadDiag) {
  if (!res || res.ok) return null;
  var body = res.errorBody !== undefined && res.errorBody !== null
    ? String(res.errorBody)
    : (res.body && typeof res.body === 'string' ? res.body : '');
  return { at: Date.now(),
    status: Number(res.status || res.httpStatus || 0),
    context: String(context || ''),
    errorKind: String(res.errorKind || ''),
    error: haScrubDiagText(String(res.error || '')).slice(0, 500),
    errorBody: haScrubDiagText(body).slice(0, 2000),
    payload: payloadDiag || null };
}
function haYesNoUnknown(v) {
  return v === true ? 'ja' : v === false ? 'nein' : 'nicht geprüft';
}
function haDiagTime(ts) {
  if (!ts) return '–';
  var d = new Date(ts);
  return isNaN(d.getTime()) ? '–' : d.toLocaleString('de-DE');
}
/* Kopierbare Diagnose ohne Token/Secrets. input ist ein reines
   Datenobjekt (UI sammelt es), damit das in Node testbar ist. */
function haDiagnosisText(input) {
  var d = input || {};
  var counts = d.counts || {};
  var lines = ['DruckWerk – Home-Assistant-Diagnose',
    'Zeit: ' + haDiagTime(d.at || Date.now()),
    'Eingerichtet: ' + (d.configured ? 'ja' : 'nein'),
    'Adresse zuhause: ' + (d.localUrl || '–'),
    'Adresse fern: ' + (d.remoteUrl || '–'),
    'Verbindungsweg: ' + (d.via || 'unbekannt') +
      (d.fallbackUsed ? ' (Ausweich-Adresse)' : ''),
    'Home Assistant erreichbar: ' + haYesNoUnknown(d.reachable),
    'HTTP: ' + haHttpText(d.httpStatus),
    'Zeitlimit Status: ' + Math.round((d.timeoutMs ||
      HA_STATUS_TIMEOUT_MS) / 1000) + ' Sekunden',
    'Letzter Versuch: ' + haDiagTime(d.lastAttemptAt),
    'Letzter Erfolg: ' + haDiagTime(d.lastSuccessAt),
    'Entitäten gesamt: ' + (counts.total == null ? 'unbekannt'
      : counts.total),
    'Anycubic-Entitäten: ' + (counts.anycubic == null ? 'unbekannt'
      : counts.anycubic),
    'Kamera-Entitäten: ' + (counts.cameras == null ? 'unbekannt'
      : counts.cameras)];
  if (d.missingPrinters && d.missingPrinters.length) {
    lines.push('Keine passende Status-Entität gefunden/zugeordnet ' +
      'für: ' + d.missingPrinters.join(', '));
  }
  if (d.error) lines.push('Fehler: ' + d.error);
  if (d.errorKind) lines.push('Fehlerart: ' + d.errorKind);
  ['s1', 'k3v2'].forEach(function (key) {
    var roles = (d.rolesByPrinter || {})[key] || {};
    var names = Object.keys(roles).filter(function (r) {
      return roles[r];
    }).map(function (r) { return r + '=' + roles[r]; });
    lines.push('Rollen ' + key + ': ' +
      (names.length ? names.join(', ') : 'keine'));
  });
  if (d.uncertain && d.uncertain.length) {
    lines.push('Unsichere Entitäten: ' + d.uncertain.join(', '));
  }
  var candidateLines = d.candidateLines || d.candidates || [];
  if (candidateLines.length) {
    lines.push('Kandidaten je Drucker/Rolle (warum zugeordnet ' +
      'oder nicht):');
    candidateLines.forEach(function (line) {
      lines.push('  ' + String(line));
    });
  }
  if (d.printIds) {
    ['s1', 'k3v2'].forEach(function (key) {
      if (d.printIds[key]) {
        lines.push('Start-Angaben ' + key +
          ' (automatisch gesucht, Werte nicht angezeigt): ' +
          d.printIds[key]);
      }
    });
  }
  (d.checks || []).forEach(function (c) {
    lines.push((c.ok ? '✓ ' : '✗ ') + c.label +
      (c.detail ? ': ' + c.detail : ''));
  });
  if (d.serviceLines && d.serviceLines.length) {
    lines.push('Start-Aktion laut Home Assistant ' +
      '(/api/services, nur Feldnamen/Typen, keine Werte):');
    d.serviceLines.forEach(function (line) { lines.push(line); });
  }
  if (d.lastError) {
    var le = d.lastError;
    lines.push('Letzter HA-Fehler: HTTP ' + (le.status || 0) +
      (le.context ? ' bei ' + le.context : '') +
      ' um ' + haDiagTime(le.at));
    if (le.error) lines.push('Fehlermeldung: ' + le.error);
    haPayloadDiagLines(le.payload).forEach(function (line) {
      lines.push(line);
    });
    if (le.errorBody) {
      lines.push('HA-Antwort (bereinigt): ' + le.errorBody);
    } else if (le.status === 400) {
      lines.push('HA-Antwort: (leer – HTTP 400 ohne Nachricht ' +
        'heißt bei HA meist: Schema/Payload-Feld ungültig, ' +
        'siehe gesendete Payload oben)');
    }
  }
  lines.push('Zugangsdaten: werden nicht angezeigt.');
  return haScrubDiagText(lines.join('\n'));
}
function haViaText(res) {
  if (!res || (res.via !== 'zuhause' && res.via !== 'fern')) return '';
  var text = res.via === 'fern'
    ? 'Verbindung über fern (https)'
    : 'Verbindung über zuhause (Heimnetz)';
  if (res.fallbackUsed) {
    text += ' – die andere Adresse ging nicht, diese wurde als ' +
      'Ersatz genommen';
  }
  return text;
}
function haNormalizeChecks(res) {
  if (!res || !Array.isArray(res.checks)) return [];
  return res.checks.filter(function (c) {
    return c && c.label;
  }).map(function (c) {
    return { label: String(c.label).slice(0, 120), ok: !!c.ok,
      detail: String(c.detail || '').slice(0, 240) };
  });
}

/* ---------- Diagnose: „Was Home Assistant liefert“ ---------- */
var HA_ROLE_LABELS = {
  status: 'Status', progress: 'Fortschritt', nozzle: 'Düse (Ist)',
  nozzleTarget: 'Düse (Ziel)', bed: 'Bett (Ist)',
  bedTarget: 'Bett (Ziel)', chamber: 'Kammer (Ist)',
  chamberTarget: 'Kammer (Ziel)', remaining: 'Restzeit',
  eta: 'Voraussichtliches Ende', layer: 'Schicht aktuell',
  totalLayers: 'Schichten gesamt', fileName: 'Dateiname',
  fan: 'Lüfter', speed: 'Geschwindigkeit', flow: 'Flow',
  pause: 'Pause-Knopf', resume: 'Fortsetzen-Knopf',
  cancel: 'Abbrechen-Knopf', printing: 'Druckt (ja/nein)',
  online: 'Online (ja/nein)', camera: 'Kamera'
};
var HA_SECRET_ATTR_RE =
  /token|passw|secret|api[_-]?key|authorization|cookie|credential|entity_picture|access/i;

/* Kopierbare Kandidaten-Zeilen je Drucker/Rolle inkl. Grund,
   warum etwas nicht zugeordnet wurde. Ohne Token/Secrets:
   nur Entitäts-IDs, Zustände und Gründe. */
function haCandidateLines(states, mapping) {
  var map = mapping || {};
  var info = haCandidateInfo(states || [], map);
  var byId = {};
  (states || []).forEach(function (e) {
    if (e && e.entity_id) byId[e.entity_id] = e;
  });
  var printerLabels = { s1: 'Kobra S1 Combo', k3v2: 'Kobra 3 V2',
    unclear: 'Drucker unklar' };
  var lines = [];
  ['s1', 'k3v2', 'unclear'].forEach(function (key) {
    HA_CORE_ROLES.forEach(function (role) {
      var list = (info.byPrinterRole[key] || {})[role] || [];
      var manual = key !== 'unclear' && map[key] &&
        (role in map[key]) ? map[key][role] : undefined;
      if (!list.length && manual === undefined) return;
      var head = printerLabels[key] + ' · ' +
        (HA_ROLE_LABELS[role] || role) + ': ';
      if (manual === '') {
        lines.push(head + 'ausdrücklich „– keine –“ gewählt ' +
          '(wird nicht automatisch ersetzt)');
      } else if (manual && !byId[manual]) {
        lines.push(head + 'manuell zugeordnet ' + manual +
          ', in Home Assistant nicht gefunden – wird nicht ' +
          'automatisch durch eine andere Entität ersetzt');
      }
      if (!list.length) {
        if (manual === undefined) {
          lines.push(head + 'kein Kandidat gefunden');
        }
        return;
      }
      list.slice(0, 8).forEach(function (d) {
        lines.push(head + d.entityId + ' = ' +
          (d.state || 'leer') + ' – ' + d.reason);
      });
      if (list.length > 8) {
        lines.push(head + '… und ' + (list.length - 8) +
          ' weitere Kandidaten');
      }
    });
  });
  return lines;
}
function haSafeAttrValue(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.length + ' Einträge';
  if (typeof value === 'object') {
    var keys = Object.keys(value).filter(function (k) {
      return !HA_SECRET_ATTR_RE.test(k);
    });
    return keys.length ? '{' + keys.slice(0, 6).join(', ') + '}' : '';
  }
  return String(value).slice(0, 120);
}
function haDiagnosticList(states, services, resMeta, mapping) {
  var discovered = haDiscoverEntities(states || []);
  var found = services ? haFindServices(services) : null;
  var describe = function (e) {
    var attrs = e.attributes || {};
    var important = [];
    Object.keys(attrs).forEach(function (key) {
      if (key === 'friendly_name' || HA_SECRET_ATTR_RE.test(key)) return;
      if (!/unit|device_class|target|loaded|active|slot|material|color|remaining|progress|percent|layer|file|temp|nozzle|bed|chamber|status|state|online|connected|print|eta|finish|speed|flow|fan/i
          .test(key)) return;
      var v = haSafeAttrValue(attrs[key]);
      if (v !== '') important.push({ key: key, value: v });
    });
    var role = haEntityRole(e);
    return {
      entityId: e.entity_id,
      name: String(attrs.friendly_name || e.entity_id),
      role: role,
      roleLabel: HA_ROLE_LABELS[role] || 'keine bekannte Rolle',
      printer: haGuessPrinter(e),
      state: String(e.state === undefined ? '' : e.state).slice(0, 80),
      attrRoles: haAttrRoles(e),
      attrs: important.slice(0, 10)
    };
  };
  var cand = haCandidateInfo(states || [], mapping || {});
  return {
    candidates: cand.details,
    candidateLines: haCandidateLines(states || [], mapping || {}),
    candidatesByPrinterRole: cand.byPrinterRole,
    entities: discovered.anycubic.map(describe),
    cameras: discovered.cameras.map(describe),
    uncertain: discovered.uncertain.slice(),
    uploadStart: found && (found.printSave || found.printNoSave)
      ? { found: true,
          label: (found.printSave || found.printNoSave).domain + '.' +
            (found.printSave || found.printNoSave).service }
      : { found: false, label: '' },
    via: resMeta && resMeta.via ? resMeta.via : '',
    fallbackUsed: !!(resMeta && resMeta.fallbackUsed),
    viaText: haViaText(resMeta || {}),
    checks: haNormalizeChecks(resMeta || {})
  };
}

/* ---------- ACE-Slots in Filament-Verwaltung übernehmen ----------
   Nur Vorschlag; angewendet wird erst nach Bestätigung. Bestehende
   Spulen werden nie ungefragt überschrieben: Hersteller und
   Gesamtgewicht bleiben, Restmenge wird aus der Prozentzahl und
   dem bekannten Gesamtgewicht geschätzt. */
function haAceSyncProposal(slots, spools, slotToSpool) {
  var map = slotToSpool || {};
  return (slots || []).filter(function (slot) {
    return slot && (slot.material || slot.color ||
      slot.remaining !== null && slot.remaining !== undefined);
  }).map(function (slot) {
    var existing = null;
    (spools || []).forEach(function (spool) {
      if (map[slot.slot] && spool.id === map[slot.slot]) existing = spool;
    });
    if (!existing) {
      (spools || []).forEach(function (spool) {
        if (!existing && String(spool.aceSlot || '') ===
            String(slot.slot)) existing = spool;
      });
    }
    var changes = [];
    if (!existing) {
      changes.push('neue Spule anlegen (Gesamtgewicht 1000 g ' +
        'angenommen – bitte danach prüfen)');
    } else {
      if (slot.material && existing.material !== slot.material) {
        changes.push('Material ' + existing.material + ' → ' +
          slot.material);
      }
      if (slot.color && existing.colorHex !== slot.color) {
        changes.push('Farbe → ' + slot.color);
      }
      if (String(existing.aceSlot || '') !== String(slot.slot)) {
        changes.push('ACE-Slot → ' + slot.slot);
      }
      if (slot.remaining !== null && slot.remaining !== undefined) {
        changes.push('Restmenge auf ca. ' +
          String(slot.remaining).replace('.', ',') +
          ' % des Gesamtgewichts setzen');
      }
    }
    return {
      slot: String(slot.slot), material: slot.material || '',
      color: slot.color || '',
      remaining: slot.remaining === undefined ? null : slot.remaining,
      active: !!slot.active,
      spoolId: existing ? existing.id : '',
      action: existing ? 'aktualisieren' : 'neu anlegen',
      changes: changes,
      conflict: !!(existing && slot.material &&
        existing.material &&
        existing.material.toUpperCase() !==
          String(slot.material).toUpperCase())
    };
  });
}
function haApplyAceSync(spools, proposal, makeId) {
  var out = (spools || []).map(function (s) {
    return Object.assign({}, s);
  });
  var slotToSpool = {};
  (proposal || []).forEach(function (item) {
    var spool = null;
    out.forEach(function (s) {
      if (item.spoolId && s.id === item.spoolId) spool = s;
    });
    if (!spool) {
      spool = { id: makeId(), material: item.material || 'PETG',
        colorName: '', colorHex: item.color || '#888888',
        manufacturer: '', totalG: 1000, remainingG: 1000,
        aceSlot: item.slot };
      out.push(spool);
    }
    if (item.material) spool.material = item.material;
    if (item.color) spool.colorHex = item.color;
    spool.aceSlot = item.slot;
    if (item.remaining !== null && item.remaining !== undefined &&
        spool.totalG > 0) {
      spool.remainingG = Math.round(spool.totalG *
        Math.max(0, Math.min(100, item.remaining))) / 100;
      spool.remainingG = Math.round(spool.remainingG * 10) / 10;
    }
    slotToSpool[item.slot] = spool.id;
  });
  return { spools: out, slotToSpool: slotToSpool };
}

/* ---------- Kamera-Auswahl je Drucker ----------
   Automatisch zählt nur eine Kamera, die eindeutig zum
   ausgewählten Drucker gehört (Name/Modell/Entität). Eine
   Küchenkamera oder die Kamera des anderen Druckers wird nie
   automatisch genommen – nur wenn Nutzer sie für genau diesen
   Drucker ausdrücklich auswählt (Auswahl wird gespeichert). */
function haCameraCandidates(cameras, printerKey) {
  var list = (cameras || []).filter(function (c) {
    return c && c.entity_id &&
      c.entity_id.indexOf('camera.') === 0;
  });
  var matching = list.filter(function (c) {
    return printerKey ? haGuessPrinter(c) === printerKey
      : haIsAnycubicEntity(c) && !!haGuessPrinter(c);
  });
  var other = list.filter(function (c) {
    return matching.indexOf(c) < 0;
  });
  return { matching: matching, other: other, all: list };
}
function haChooseCamera(cameras, selected, printerKey) {
  var cand = haCameraCandidates(cameras, printerKey);
  var list = cand.all;
  var selectedEnt = selected ? list.filter(function (c) {
    return c.entity_id === selected;
  })[0] : null;
  if (selectedEnt) {
    /* Gespeicherte unavailable-Kamera nicht ewig behalten,
       wenn die Cloud-Kamera desselben Druckers idle ist. */
    var selState = String(selectedEnt.state || '').toLowerCase();
    var cloudIdle = cand.matching.filter(function (c) {
      return c.entity_id !== selected &&
        /cloud/.test(haEntityText(c)) &&
        ['idle', 'streaming'].indexOf(
          String(c.state || '').toLowerCase()) >= 0;
    })[0];
    if ((selState === 'unavailable' || selState === 'unknown') &&
        cloudIdle) {
      return { entityId: cloudIdle.entity_id,
        missingSelected: false, auto: true, candidates: cand,
        fallbacks: [cloudIdle.entity_id, selected] };
    }
    return { entityId: selected, missingSelected: false,
      explicit: true, candidates: cand };
  }
  if (selected && list.length) {
    /* Gewählte Kamera gibt es in HA nicht mehr: ehrlich melden,
       nicht still eine andere (z. B. Küche) nehmen. */
    return { entityId: '', missingSelected: true,
      selected: selected, candidates: cand };
  }
  if (selected) {
    return { entityId: selected, missingSelected: false,
      explicit: true, candidates: cand };
  }
  if (cand.matching.length === 1) {
    return { entityId: cand.matching[0].entity_id,
      missingSelected: false, auto: true, candidates: cand };
  }
  if (cand.matching.length > 1) {
    /* Cloud-Kamera (idle) zuerst, unavailable zuletzt.
       haLoadCamera versucht bei Fehler die nächste Kamera
       desselben Druckers als Fallback. */
    var ranked = cand.matching.slice().sort(function (a, b) {
      var score = function (c) {
        var st = String(c.state || '').toLowerCase();
        var s = (st === 'unavailable' || st === 'unknown')
          ? -50 : 10;
        if (/cloud/.test(haEntityText(c))) s += 30;
        if (st === 'idle' || st === 'streaming') s += 10;
        return s;
      };
      return score(b) - score(a);
    });
    return { entityId: ranked[0].entity_id,
      missingSelected: false, auto: true, candidates: cand,
      fallbacks: ranked.map(function (c) { return c.entity_id; }) };
  }
  return { entityId: '', missingSelected: false,
    noneForPrinter: true, candidates: cand };
}

/* ---------- Vorheizen / Abkühlen ----------
   Zielwerte aus Filament/Profil, sonst Material-Standard.
   Gesendet wird nur, was Home Assistant wirklich bietet:
   Heiz-Aktion der Anycubic-Integration, Zieltemperatur-
   Nummern (number.*) oder Vorheiz-/Abkühl-Knöpfe des
   ausgewählten Druckers. Bietet HA nichts, ehrliche Grenze
   statt erfundener Aktion. */
var HA_PREHEAT_DEFAULTS = {
  PETG: [250, 85], PLA: [210, 60], ABS: [250, 100],
  ASA: [250, 100], TPU: [220, 50], 'PETG-CF': [260, 85],
  PA: [260, 100], PC: [270, 110]
};
function haPreheatTargets(material, printerKey, profileSettings) {
  var mat = String(material || 'PETG').toUpperCase();
  var base = HA_PREHEAT_DEFAULTS[mat] || [220, 60];
  var out = { material: mat, nozzle: base[0], bed: base[1],
    source: 'Material-Standard für ' + mat };
  var settings = profileSettings || null;
  if (!settings) {
    try {
      if (typeof personalResolveSelection === 'function' &&
          typeof sliceState === 'function') {
        var st = sliceState();
        var resolved = personalResolveSelection(
          st.personalSelection);
        var fil = resolved && resolved.filament;
        if (fil && (!fil.printer || !printerKey ||
            fil.printer === printerKey) &&
            (!fil.material ||
             String(fil.material).toUpperCase() === mat)) {
          settings = fil.settings || {};
          out.source = 'dein Filament-Profil „' +
            (fil.label || mat) + '“';
        }
      }
    } catch (e) { settings = null; }
  } else {
    out.source = 'Filament-Profil';
  }
  if (settings) {
    var firstNum = function (keys) {
      for (var i = 0; i < keys.length; i++) {
        var v = settings[keys[i]];
        if (Array.isArray(v)) v = v[0];
        var n = parseFloat(v);
        if (isFinite(n) && n > 0) return Math.round(n);
      }
      return null;
    };
    var nozzle = firstNum(['nozzle_temperature',
      'nozzle_temperature_BRASS', 'hotend_temperature']);
    var bed = firstNum(['hot_plate_temp', 'textured_plate_temp',
      'bed_temperature', 'cool_plate_temp']);
    if (nozzle) out.nozzle = nozzle;
    if (bed) out.bed = bed;
  }
  return out;
}
/* Welchen Teil setzt ein Service-Feld? Deutsch und Englisch:
   bett/betttemperatur zählt genauso wie bed/hot_plate. */
function haHeatingFieldPart(key, serviceName) {
  var k = String(key || '').toLowerCase();
  var svc = String(serviceName || '').toLowerCase();
  if (/config|printer|device|entry|slot|file|chamber|kammer/
      .test(k)) return '';
  if (/nozzle|hotend|extruder|duese|düse/.test(k)) {
    return 'nozzle';
  }
  if (/bed|bett|hotbed|heatbed|heated|build_plate|hot_plate|plate|platform/
      .test(k)) return 'bed';
  if (/temp|temperatur|target|ziel|soll/.test(k)) {
    if (/bed|bett|plate/.test(svc)) return 'bed';
    if (/nozzle|hotend|extruder|duese|düse/.test(svc)) {
      return 'nozzle';
    }
    return 'generic';
  }
  return '';
}
function haHeatingServiceFields(svc) {
  var out = { nozzle: '', bed: '', generic: '',
    unknownBoth: false };
  if (!svc) return out;
  if (!svc.fields) return out; /* nichts erfinden (400) */
  haFlattenServiceFields(svc.fields).forEach(function (f) {
    var part = haHeatingFieldPart(f.key, svc.service);
    if (part && !out[part]) out[part] = f.key;
  });
  if (out.generic) {
    if (!out.nozzle && !out.bed) out.nozzle = out.generic;
    else if (!out.bed) out.bed = out.generic;
    else if (!out.nozzle) out.nozzle = out.generic;
    out.generic = '';
  }
  /* Vorheiz-Aktion ohne Temperaturfelder (nur printer_id):
     heizt mit Drucker-Vorgaben – Zielwerte danach prüfen. */
  if (!out.nozzle && !out.bed &&
      /preheat|vorheiz|heat|heiz/.test(
        String(svc.service || '').toLowerCase()) &&
      !/cool|abkuehl|abkühl/.test(
        String(svc.service || '').toLowerCase())) {
    out.unknownBoth = true;
  }
  return out;
}
function haFindHeating(states, services, mapping, printerKey) {
  var map = (mapping && mapping[printerKey]) || {};
  var out = { kind: 'none', service: null, services: [],
    nozzleEntity: '', bedEntity: '', preheatButton: '',
    coolButton: '', printerKey: printerKey,
    nozzleLimits: null, bedLimits: null };
  var nozzleCands = [];
  var bedCands = [];
  (states || []).forEach(function (e) {
    if (!e || !e.entity_id) return;
    var domain = e.entity_id.split('.')[0];
    var text = haEntityText(e);
    var guessed = haGuessPrinter(e);
    /* Entität des anderen Druckers ist nie „meine“ – auch
       nicht über eine (falsche) Zuordnung. Keine S1-Nummer
       für den Kobra 3 und umgekehrt. */
    if (guessed && guessed !== printerKey) return;
    var mine = guessed === printerKey ||
      Object.keys(map).some(function (role) {
        return map[role] === e.entity_id;
      });
    if (!mine) return;
    if (domain === 'number') {
      /* ACE/Kammer/Lüfter sind nie Düse oder Bett. */
      if (/ace|slot|fach|filament|chamber|kammer|humidity|feuchtigkeit|fan|lüfter|luefter/
          .test(text)) return;
      var role = haEntityRole(e);
      var isNozzle = role === 'nozzleTarget' ||
        role === 'nozzle' ||
        /nozzle|hotend|extruder|düse|duese/.test(text);
      var isBed = role === 'bedTarget' || role === 'bed' ||
        /bed|bett|hotbed|heatbed|heated_bed|build_plate|hot_plate/
          .test(text);
      if (isNozzle && isBed) {
        if (role === 'nozzleTarget' || role === 'nozzle') {
          isBed = false;
        } else if (role === 'bedTarget' || role === 'bed') {
          isNozzle = false;
        } else return;
      }
      /* „…_betttemperatur_einstellen“ / „…_duese_einstellen“
         sind die Ziel-Nummern und schlagen generische
         Temperatur-Nummern, egal in welcher Reihenfolge HA
         sie liefert. */
      var score = 0;
      if (/einstellen|target|setpoint|ziel|soll|set_(nozzle|bed|hotbed)_temperature/.test(text)) {
        score = 3;
      } else if (role === 'nozzleTarget' ||
          role === 'bedTarget') score = 2;
      else if (/temp|temperatur/.test(text)) score = 1;
      if (!score) return;
      /* Unavailable/unknown: number.set_value würde 400 geben. */
      if (/^(unavailable|unknown)$/i.test(String(e.state || ''))) {
        return;
      }
      var attrs = e.attributes || {};
      var cand = { entityId: e.entity_id, score: score,
        limits: { min: attrs.min, max: attrs.max,
          step: attrs.step },
        mapped: map.nozzleTarget === e.entity_id ||
          map.bedTarget === e.entity_id };
      if (isNozzle) nozzleCands.push(cand);
      if (isBed) bedCands.push(cand);
    }
    if (domain === 'button') {
      if (/ace|slot|fach/.test(text)) return;
      if (/preheat|vorheiz|heat|heizen|warm/.test(text) &&
          !/cool|abkühl|abkuehl/.test(text) &&
          !out.preheatButton) out.preheatButton = e.entity_id;
      if (/cool|cooldown|abkühl|abkuehl|heater.*off|heat.*off/
          .test(text) && !out.coolButton) {
        out.coolButton = e.entity_id;
      }
    }
  });
  var pick = function (cands) {
    cands.sort(function (a, b) {
      if (a.mapped !== b.mapped) return a.mapped ? -1 : 1;
      return b.score - a.score;
    });
    return cands.length ? cands[0].entityId : '';
  };
  out.nozzleEntity = pick(nozzleCands);
  out.bedEntity = pick(bedCands);
  var limitsFor = function (cands, entityId) {
    var hit = cands.filter(function (c) {
      return c.entityId === entityId;
    })[0];
    return hit ? hit.limits : null;
  };
  out.nozzleLimits = limitsFor(nozzleCands, out.nozzleEntity);
  out.bedLimits = limitsFor(bedCands, out.bedEntity);
  /* Manuelle Ziel-Nummer nur, wenn sie nicht erkennbar zum
     anderen Drucker gehört. */
  var mappedOk = function (entityId) {
    if (!entityId ||
        String(entityId).indexOf('number.') !== 0) return false;
    var g = haGuessPrinter({ entity_id: entityId,
      attributes: {} });
    var hit = (states || []).filter(function (e) {
      return e && e.entity_id === entityId;
    })[0];
    if (hit && /^(unavailable|unknown)$/i.test(
        String(hit.state || ''))) return false;
    return !g || g === printerKey;
  };
  if (mappedOk(map.nozzleTarget)) {
    out.nozzleEntity = map.nozzleTarget;
    out.nozzleLimits = limitsFor(nozzleCands, out.nozzleEntity) ||
      out.nozzleLimits;
  }
  if (mappedOk(map.bedTarget)) {
    out.bedEntity = map.bedTarget;
    out.bedLimits = limitsFor(bedCands, out.bedEntity) ||
      out.bedLimits;
  }
  (services || []).forEach(function (entry) {
    if (!entry || !entry.services) return;
    var isAny = /anycubic/.test(String(entry.domain || '')) ||
      Object.keys(entry.services).some(function (n) {
        return n.indexOf('print_and_upload') === 0;
      });
    if (!isAny) return;
    Object.keys(entry.services).forEach(function (name) {
      if (!/preheat|vorheiz|heat|heiz|set_.*temp|temperature|temperatur|cool|abkuehl|target_temp/
          .test(name)) return;
      if (/pause|resume|cancel|print_and_upload|chamber|kammer|fan/
          .test(name)) return;
      var svcDef2 = entry.services[name] || {};
      var svc = { domain: entry.domain, service: name,
        fields: svcDef2.fields !== undefined ? svcDef2.fields
          : null,
        target: svcDef2.target || null };
      var cover = haHeatingServiceFields(svc);
      if (!cover.nozzle && !cover.bed && !cover.unknownBoth) {
        return;
      }
      svc.coverage = cover;
      svc.score = (cover.nozzle && cover.bed ? 4
        : cover.unknownBoth ? 2 : 2) +
        (/preheat|vorheiz/.test(name) ? 1 : 0) -
        (/cool|abkuehl/.test(name) ? 1 : 0);
      out.services.push(svc);
    });
  });
  out.services.sort(function (a, b) { return b.score - a.score; });
  out.service = out.services.length ? out.services[0] : null;
  /* Beide Ziel-Nummern schlagen jede Integrations-Aktion:
     Eine Aktion, die nur die Düse setzt, darf die erkannte
     Bett-Nummer (number.…_betttemperatur_einstellen) nicht
     verdrängen – genau das ließ das Bett kalt. */
  if (out.nozzleEntity && out.bedEntity) out.kind = 'number';
  else if ((out.nozzleEntity || out.bedEntity) && out.service) {
    out.kind = 'mixed';
  } else if (out.service) out.kind = 'service';
  else if (out.nozzleEntity || out.bedEntity) out.kind = 'number';
  else if (out.preheatButton || out.coolButton) {
    out.kind = 'button';
  }
  return out;
}
function haBuildHeatingCalls(heating, map, nozzle, bed, mode) {
  var h = heating || {};
  var m = map || {};
  var cool = mode === 'cool';
  var nozzleTarget = cool ? 0 : Math.round(Number(nozzle));
  var bedTarget = cool ? 0 : Math.round(Number(bed));
  var base = { nozzleTarget: nozzleTarget, bedTarget: bedTarget,
    coversNozzle: false, coversBed: false, missing: [],
    partial: false, buttonOnly: false };
  if (!cool && (!(nozzleTarget >= 150 && nozzleTarget <= 300) ||
      !(bedTarget >= 30 && bedTarget <= 110))) {
    return Object.assign(base, { calls: [], error: 'Bitte ' +
      'sinnvolle Zielwerte eintragen: Düse 150–300 °C, ' +
      'Bett 30–110 °C.' });
  }
  var hasAny = h.nozzleEntity || h.bedEntity || h.service ||
    (h.services && h.services.length) || h.preheatButton ||
    h.coolButton;
  if (!hasAny || h.kind === 'none') {
    return Object.assign(base, { calls: [], error: 'Home ' +
      'Assistant bietet für diesen Drucker keine Heiz-Aktion ' +
      '(keine Zieltemperatur-Nummern, kein Vorheiz-Knopf, ' +
      'keine Heiz-Aktion der Integration). Vorheizen geht ' +
      'dann nur am Drucker selbst oder in der Anycubic-App.' });
  }
  var calls = [];
  var covered = { nozzle: false, bed: false };
  var targets = { nozzle: nozzleTarget, bed: bedTarget };
  var labels = { nozzle: 'Düse', bed: 'Bett' };
  /* 1) Erkannte Ziel-Nummern zuerst – Düse UND Bett.
     Payload exakt number.set_value: nur entity_id + value
     als Zahl, auf Min/Max/Step der Entität geklemmt/gerundet
     (sonst 400, z. B. Bett 85 bei Max 80 am Kobra 3). */
  [['nozzle', h.nozzleEntity, h.nozzleLimits],
   ['bed', h.bedEntity, h.bedLimits]]
    .forEach(function (pair) {
      if (!pair[1]) return;
      var value = haClampNumberValue(targets[pair[0]], pair[2]);
      targets[pair[0]] = value;
      if (pair[0] === 'nozzle') base.nozzleTarget = value;
      else base.bedTarget = value;
      calls.push({ domain: 'number', service: 'set_value',
        data: { entity_id: pair[1], value: value },
        part: pair[0], target: value,
        label: labels[pair[0]] + ' auf ' + value + ' °C' });
      covered[pair[0]] = true;
    });
  /* 2) Integrations-Aktionen nur für den noch fehlenden Teil
     (eine Aktion kann beide, oder je eine für Düse/Bett). */
  var serviceReason = '';
  var svcList = h.services && h.services.length ? h.services
    : h.service ? [h.service] : [];
  svcList.forEach(function (svc) {
    if (covered.nozzle && covered.bed) return;
    var cover = svc.coverage || haHeatingServiceFields(svc);
    var needed = ['nozzle', 'bed'].filter(function (part) {
      return !covered[part] && (cover[part] ||
        cover.unknownBoth);
    });
    if (!needed.length) return;
    if (cool && cover.unknownBoth &&
        !/cool|abkuehl|abkühl/.test(
          String(svc.service || '').toLowerCase())) return;
    /* Service-Payload exakt aus der Beschreibung: nur deren
       Felder (+ target), Required ehrlich, Typen aus dem
       Selektor. Kein Zusatzfeld, kein Leerwert. */
    if (!svc.fields) {
      serviceReason = 'Für die Heiz-Aktion fehlt die ' +
        'Beschreibung aus Home Assistant (/api/services).';
      return;
    }
    var data = {};
    var missingId = '';
    var idValues = { configEntry: m.configEntry,
      printerId: m.printerId, deviceId: m.deviceId,
      entityId: m.entityId || m.status };
    haFlattenServiceFields(svc.fields).forEach(function (f) {
      var k = f.key.toLowerCase();
      var sel = (f.def && f.def.selector) || {};
      var sem = '';
      if (sel.config_entry || /config|entry/.test(k)) {
        sem = 'configEntry';
      } else if (sel.device || k === 'device_id' ||
          k === 'device') sem = 'deviceId';
      else if (sel.entity || k === 'entity_id') sem = 'entityId';
      else if (/printer/.test(k)) sem = 'printerId';
      var part = needed.filter(function (pt) {
        return cover[pt] === f.key;
      })[0];
      var value = part ? targets[part]
        : sem ? idValues[sem] : undefined;
      if ((value === undefined || value === '' ||
          value === null) && f.def.default !== undefined) {
        value = f.def.default;
      }
      if (value === undefined || value === '' || value === null) {
        if (f.def.required || sem === 'configEntry' ||
            sem === 'deviceId') missingId = f.key;
        return;
      }
      value = haCoerceServiceValue(value, f.def);
      if (part) {
        targets[part] = value;
        if (part === 'nozzle') base.nozzleTarget = value;
        else base.bedTarget = value;
      }
      data[f.key] = value;
    });
    if (/anycubic/.test(String(svc.domain || ''))) {
      if (!('config_entry' in data) && m.configEntry) {
        data.config_entry = String(m.configEntry);
      }
      if (!('device_id' in data) && m.deviceId) {
        data.device_id = String(m.deviceId);
      }
      if (!data.config_entry) missingId = 'config_entry';
      if (!data.device_id) missingId = 'device_id';
    }
    if (svc.target && svc.target.device &&
        !('device_id' in data) && m.deviceId) {
      data.device_id = String(m.deviceId);
    }
    if (svc.target && svc.target.entity &&
        !('entity_id' in data) && idValues.entityId) {
      data.entity_id = String(idValues.entityId);
    }
    if (missingId) {
      serviceReason = 'Die Heiz-Aktion braucht noch die ' +
        'Angabe ' + missingId + ' (Auswahl-Assistent beim ' +
        'Drucken findet sie automatisch).';
      return;
    }
    calls.push({ domain: svc.domain, service: svc.service,
      data: data,
      part: needed.length === 2 ? 'both' : needed[0],
      target: needed.length === 2 ? null
        : targets[needed[0]],
      label: needed.map(function (part) {
        return labels[part] + ' auf ' + targets[part] + ' °C';
      }).join(' · ') });
    needed.forEach(function (part) { covered[part] = true; });
  });
  /* 3) Nur Knopf: Drucker-Vorgaben, Zielwerte danach prüfen. */
  var buttonOnly = false;
  if (!calls.length && (h.preheatButton || h.coolButton)) {
    var btn = cool ? h.coolButton : h.preheatButton;
    if (!btn) {
      return Object.assign(base, { calls: [], error: cool
        ? 'Home Assistant bietet für diesen Drucker keinen ' +
          'Abkühl-Knopf.'
        : 'Home Assistant bietet für diesen Drucker keinen ' +
          'Vorheiz-Knopf.' });
    }
    calls.push({ domain: 'button', service: 'press',
      data: { entity_id: btn }, part: 'both', target: null,
      label: cool ? 'Abkühlen (Knopf)' : 'Vorheizen (Knopf)' });
    covered.nozzle = true;
    covered.bed = true;
    buttonOnly = true;
  }
  base.coversNozzle = covered.nozzle;
  base.coversBed = covered.bed;
  base.buttonOnly = buttonOnly;
  var missing = ['nozzle', 'bed'].filter(function (part) {
    return !covered[part];
  });
  base.missing = missing;
  base.partial = missing.length > 0;
  if (missing.length) {
    /* Klarer Fehler statt still nur Düse heizen: Es wird
       nichts gesendet, solange ein Teil nicht setzbar ist. */
    var missingText = missing.map(function (part) {
      return part === 'bed'
        ? 'Bett-Ziel kann nicht gesetzt werden: In Home ' +
          'Assistant wurde keine Bett-Zieltemperatur-Nummer ' +
          'für diesen Drucker gefunden (z. B. ' +
          'number.…_betttemperatur_einstellen) und keine ' +
          'Heiz-Aktion mit Bett-Wert'
        : 'Düsen-Ziel kann nicht gesetzt werden: In Home ' +
          'Assistant wurde keine Düsen-Zieltemperatur-Nummer ' +
          'für diesen Drucker gefunden (z. B. ' +
          'number.…_duesentemperatur_einstellen) und keine ' +
          'Heiz-Aktion mit Düsen-Wert';
    }).join('. ');
    return Object.assign(base, { calls: [], error: missingText +
      '. Es wurde nichts gesendet, damit nicht nur ' +
      (missing.indexOf('bed') >= 0 ? 'die Düse heizt und ' +
        'das Bett kalt bleibt' : 'das Bett heizt') + '.' +
      (serviceReason ? ' ' + serviceReason : '') +
      ' Bitte Status aktualisieren und die Entitäten-' +
      'Zuordnung (Bett/Düse Ziel) in den Einstellungen → ' +
      'Diagnose prüfen.' });
  }
  return Object.assign(base, { calls: calls, error: '' });
}
/* Rückmeldung Ziel/Ist für Düse UND Bett nach dem Senden.
   Bett-Ziel nicht bestätigt = klarer Fehler, kein „gesendet“. */
function haPreheatFeedbackText(name, mode, targets, status) {
  var cool = mode === 'cool';
  var nozzleTarget = cool ? 0 : Math.round(Number(
    targets && targets.nozzleTarget !== undefined
      ? targets.nozzleTarget : targets && targets.nozzle));
  var bedTarget = cool ? 0 : Math.round(Number(
    targets && targets.bedTarget !== undefined
      ? targets.bedTarget : targets && targets.bed));
  var fmt = function (v) {
    return v === null || v === undefined || !isFinite(Number(v))
      ? 'unbekannt' : Math.round(Number(v)) + ' °C';
  };
  var head = name + ': Düse Ziel ' + nozzleTarget + ' °C · Ist ' +
    fmt(status && status.nozzle) + ' · Bett Ziel ' + bedTarget +
    ' °C · Ist ' + fmt(status && status.bed) + '.';
  if (!status) {
    return { ok: false, bedOk: false, nozzleOk: false,
      text: head + ' Ziel/Ist konnten in Home Assistant nicht ' +
        'geprüft werden – bitte Status aktualisieren und ' +
        'besonders das Bett-Ziel (' + bedTarget + ' °C) ' +
        'kontrollieren.' };
  }
  var targetOk = function (actual, wanted) {
    if (wanted === 0) {
      return actual === null || actual === undefined ||
        Math.round(Number(actual)) === 0;
    }
    return actual !== null && actual !== undefined &&
      Math.round(Number(actual)) === wanted;
  };
  var nozzleOk = targetOk(status.nozzleTarget, nozzleTarget);
  var bedOk = targetOk(status.bedTarget, bedTarget);
  var text = head;
  if (!bedOk) {
    text += ' Bett-Ziel wurde NICHT gesetzt: Home Assistant ' +
      'meldet Bett-Ziel ' + fmt(status.bedTarget) + ' statt ' +
      bedTarget + ' °C (Bett-Ist ' + fmt(status.bed) + '). ' +
      'Das Bett bleibt so kalt – bitte Bett-Ziel-Entität ' +
      '(number.…_betttemperatur_einstellen) in Home ' +
      'Assistant prüfen und erneut vorheizen.';
  }
  if (!nozzleOk) {
    text += ' Düsen-Ziel wurde NICHT bestätigt: Home ' +
      'Assistant meldet Düsen-Ziel ' +
      fmt(status.nozzleTarget) + ' statt ' + nozzleTarget +
      ' °C.';
  }
  if (bedOk && nozzleOk) {
    text += cool
      ? ' Düse und Bett sind auf 0 °C gestellt.'
      : ' Düse und Bett heizen auf ihre Zielwerte.';
  }
  return { ok: bedOk && nozzleOk, bedOk: bedOk,
    nozzleOk: nozzleOk, text: text };
}

/* ---------- Verlauf-Schnellstart ----------
   Nur wenn die Datei noch da ist: importierter G-Code (erneut
   senden), gesliceter G-Code mit Pfad (erneut senden) oder Modell
   (erneut slicen). Sonst ehrlich „Datei fehlt“. */
function haHistoryQuickStart(entry, context) {
  var ctx = context || {};
  if (!entry || !entry.fileName) {
    return { available: false,
      reason: 'Dieser Eintrag hat keinen Dateinamen.' };
  }
  var myFiles = ctx.myFiles || [];
  var findMy = function (name, format) {
    return myFiles.filter(function (f) {
      return f && !f.missing && f.name === name &&
        (!format || f.format === format);
    })[0] || null;
  };
  if (/\.gcode$/i.test(entry.fileName)) {
    var gcodeFile = findMy(entry.fileName, 'GCODE');
    if (gcodeFile) {
      return { available: true, kind: 'gcode', fileId: gcodeFile.id,
        internalName: gcodeFile.internalName, size: gcodeFile.size,
        label: 'Erneut über Home Assistant senden …' };
    }
    if (entry.gcodePath && ctx.gcodeExists) {
      return { available: true, kind: 'gcode',
        gcodePath: entry.gcodePath, size: entry.gcodeSize || 0,
        label: 'Erneut über Home Assistant senden …' };
    }
  }
  var modelName = entry.modelName || '';
  if (!modelName && entry.note) {
    var m = /Modell:\s*(.+)$/.exec(entry.note);
    if (m) modelName = m[1].trim();
  }
  if (modelName && !/\.gcode$/i.test(modelName)) {
    var myModel = findMy(modelName, null);
    if (myModel && myModel.format !== 'GCODE') {
      return { available: true, kind: 'slice-my', fileId: myModel.id,
        modelName: modelName, label: 'Erneut slicen …' };
    }
    var archive = (ctx.archiveEntries || []).filter(function (e) {
      return e && e.f && e.f.name === modelName;
    })[0];
    if (archive) {
      return { available: true, kind: 'slice-archive',
        projectId: archive.p.id, index: archive.i,
        modelName: modelName, label: 'Erneut slicen …' };
    }
    return { available: false, modelName: modelName,
      reason: 'Die Modelldatei „' + modelName + '“ ist nicht mehr ' +
        'in der App vorhanden. Bitte erneut importieren, dann geht ' +
        'der Schnellstart wieder.' };
  }
  if (/\.gcode$/i.test(entry.fileName)) {
    return { available: false,
      reason: 'Die G-Code-Datei „' + entry.fileName + '“ ist nicht ' +
        'mehr auf dem Handy vorhanden (Verlauf merkt nur den ' +
        'Namen). Bitte das Modell erneut slicen oder die Datei ' +
        'erneut importieren.' };
  }
  return { available: false,
    reason: 'Für diesen Eintrag ist keine Datei mehr vorhanden.' };
}
function haNotifyEventEnabled(settings, event) {
  if (!settings || !settings.notify || !settings.notify.enabled) {
    return false;
  }
  var events = settings.notify.events || {};
  return events[event] !== false;
}
function haPrinterKeyFromName(name, last) {
  var t = String(name || '').toLowerCase();
  if (/kobra 3|k3/.test(t)) return 'k3v2';
  if (/s1/.test(t)) return 's1';
  return last && (last.printer === 's1' || last.printer === 'k3v2')
    ? last.printer : 's1';
}

/* ---------- Geführter HA-Testdruck (reine Logik) ----------
   Reihenfolge: Verbindung -> Datei -> Upload (startet nichts)
   -> EINE Bestätigung (Bett frei, richtiger Drucker, Filament
   passt, erste Schicht beobachten) -> Knopf „Druck starten“
   -> erste Schicht beobachten. Keine Haken/Checkliste, keine
   Blockade. Kein Auto-Start/Retry: haTestPrintBlockers nennt
   nur echte fehlende Schritte (Verbindung/Datei/Upload/Status)
   auf Deutsch. */
var HA_START_CONFIRM_POINTS = [
  'Bett frei und sauber (kein altes Teil, keine Werkzeuge)',
  'Richtiger Drucker ausgewählt',
  'Filament/ACE-Slot passt zum gesliceten Material',
  'Erste Schicht beobachten (nicht weggehen)'
];
function haTestPrintBlockers(state) {
  var st = state || {};
  var blockers = [];
  if (!st.configured) blockers.push(
    'Home Assistant ist noch nicht eingerichtet.');
  else if (!st.connectionOk) blockers.push(
    'Verbindung noch nicht geprüft (Schritt 1).');
  if (!st.fileName) blockers.push(
    'Noch kein Test-G-Code gewählt (Schritt 2).');
  if (st.printerState === 'printing' ||
      st.printerState === 'paused') blockers.push(
    'Der Drucker druckt schon oder ist pausiert – erst fertig ' +
    'werden lassen.');
  else if (st.configured && st.connectionOk &&
      !haIsReadyState(st.printerState)) blockers.push(
    (st.printerName || 'Drucker') + ' ist nicht bereit ' +
    '(Status: ' + (st.printerRawState || st.printerState ||
    'unbekannt') + '). Es wird nichts gestartet.');
  if (!st.uploaded) blockers.push(
    'Datei noch nicht hochgeladen (Schritt 3, startet nichts).');
  return blockers;
}
function haTestPrintSteps(state) {
  var st = state || {};
  return [
    { id: 'connection', label: 'Verbindung prüfen',
      done: !!st.connectionOk },
    { id: 'file', label: 'Kleines Testmodell/G-Code wählen oder slicen',
      done: !!st.fileName },
    { id: 'upload', label: 'Upload an Home Assistant (startet nichts)',
      done: !!st.uploaded },
    { id: 'start', label: 'Eine Bestätigung (Bett frei, richtiger ' +
      'Drucker, Filament passt, erste Schicht beobachten) – ' +
      'Knopf „Druck starten“', done: !!st.started },
    { id: 'watch', label: 'Erste Schicht beobachten (Status/Kamera, ' +
      'Pause/Abbruch bereit)', done: !!st.started }
  ];
}
/* Kleinste vorhandene G-Code-Dateien zuerst (Test = klein). */
function haTestGcodeCandidates(files, limit) {
  return (files || []).filter(function (f) {
    return f && !f.missing && f.format === 'GCODE' &&
      f.internalName && Number(f.size) > 0;
  }).slice().sort(function (a, b) {
    return (Number(a.size) || 0) - (Number(b.size) || 0);
  }).slice(0, limit || 20);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    haNormalizeUrl: haNormalizeUrl, haUrlProblem: haUrlProblem,
    haIsLocalHost: haIsLocalHost, haStateClass: haStateClass,
    haIsReadyState: haIsReadyState, haReadyBlocker: haReadyBlocker,
    haTransitionEvent: haTransitionEvent, haEntityRole: haEntityRole,
    haGuessPrinter: haGuessPrinter,
    haDiscoverEntities: haDiscoverEntities,
    haCandidateInfo: haCandidateInfo,
    haCandidateLines: haCandidateLines,
    haAttrRoles: haAttrRoles,
    haProgressUsable: haProgressUsable,
    haSanitizeStatus: haSanitizeStatus,
    haMergeMapping: haMergeMapping, haParseStatus: haParseStatus,
    haParseAce: haParseAce, haParseAceSlots: haParseAceSlots,
    haFindServices: haFindServices, haSlotList: haSlotList,
    haBuildPrintData: haBuildPrintData, haSizeProblem: haSizeProblem,
    haFlattenServiceFields: haFlattenServiceFields,
    haCoerceServiceValue: haCoerceServiceValue,
    haClampNumberValue: haClampNumberValue,
    haServiceDescriptionLines: haServiceDescriptionLines,
    haLastErrorFromResponse: haLastErrorFromResponse,
    haIsValidPrinterId: haIsValidPrinterId,
    haIsHaFileId: haIsHaFileId,
    haMaskIdForDiag: haMaskIdForDiag,
    haSanitizePayloadForDiag: haSanitizePayloadForDiag,
    haPayloadDiagLines: haPayloadDiagLines,
    haDiagButtonsHtml: haDiagButtonsHtml,
    haDiscoverPrintIds: haDiscoverPrintIds,
    haMergePrintIds: haMergePrintIds,
    haPrintIdWizardHtml: haPrintIdWizardHtml,
    haSavePrintIdChoice: haSavePrintIdChoice,
    haUploadedFileFromResponse: haUploadedFileFromResponse,
    haChooseCamera: haChooseCamera,
    haCameraCandidates: haCameraCandidates,
    haPreheatTargets: haPreheatTargets,
    haFindHeating: haFindHeating,
    haBuildHeatingCalls: haBuildHeatingCalls,
    haPreheatFeedbackText: haPreheatFeedbackText,
    haCameraErrorText: haCameraErrorText,
    haCameraEntityPicture: haCameraEntityPicture,
    haCameraStateFor: haCameraStateFor,
    haPrinterMenuHtml: haPrinterMenuHtml,
    haPrintIdSummary: haPrintIdSummary,
    haTextPrinterKey: haTextPrinterKey,
    haSizeWarning: haSizeWarning,
    haParseDurationSec: haParseDurationSec, haParseEtaTs: haParseEtaTs,
    haErrorKindOf: haErrorKindOf, haErrorText: haErrorText,
    haStepErrorText: haStepErrorText, haMappingEntryOk: haMappingEntryOk,
    haHttpText: haHttpText, haDiagnosisText: haDiagnosisText,
    haScrubDiagText: haScrubDiagText,
    HA_STATUS_TIMEOUT_MS: HA_STATUS_TIMEOUT_MS,
    HA_REQUEST_TIMEOUTS_MS: HA_REQUEST_TIMEOUTS_MS,
    haIsAnycubicEntity: haIsAnycubicEntity,
    haGuessPrinter: haGuessPrinter,
    haViaText: haViaText, haNormalizeChecks: haNormalizeChecks,
    haDiagnosticList: haDiagnosticList,
    haAceSyncProposal: haAceSyncProposal,
    haApplyAceSync: haApplyAceSync, haChooseCamera: haChooseCamera,
    haHistoryQuickStart: haHistoryQuickStart,
    HA_START_CONFIRM_POINTS: HA_START_CONFIRM_POINTS,
    haTestPrintBlockers: haTestPrintBlockers,
    haTestPrintSteps: haTestPrintSteps,
    haTestGcodeCandidates: haTestGcodeCandidates,
    haPrinterKeyFromName: haPrinterKeyFromName,
    haNotifyEventEnabled: haNotifyEventEnabled,
  };
}

/* ---------- Einstellungen (ohne Token!) ---------- */

function haSettings() {
  var s = store.get('haSettings', {});
  s.mapping = s.mapping || {};
  s.mapping.s1 = s.mapping.s1 || {};
  s.mapping.k3v2 = s.mapping.k3v2 || {};
  s.notify = Object.assign({ enabled: false, background: false },
    s.notify || {});
  s.notify.events = Object.assign(
    { fertig: true, pausiert: true, fehler: true },
    s.notify.events || {});
  if (s.saveInCloud === undefined) s.saveInCloud = true;
  /* Kamera-Standbild standardmäßig alle 10 Sek. aktualisieren,
     solange die HA-Ansicht offen ist (abschaltbar). */
  if (s.cameraAuto === undefined) s.cameraAuto = true;
  s.last = s.last || {}; /* letzte Drucker-/Slot-/Filament-Wahl */
  s.cameraByPrinter = s.cameraByPrinter || {};
  s.aceSpoolMap = s.aceSpoolMap || {}; /* Drucker -> Slot -> Spule */
  return s;
}
function saveHaSettings(s) { store.set('haSettings', s); }
function haConfig() {
  if (window.Android && Android.haConfig) {
    try { return JSON.parse(Android.haConfig()); } catch (e) { /* unten */ }
  }
  return { ok: false, configured: false, localUrl: '', remoteUrl: '',
    notificationsAllowed: false };
}
function haConfigured() { return !!haConfig().configured; }

/* ---------- HA-Aufrufe (laufen in Java, Token bleibt dort) ---------- */

var haCallbacks = {};
var haSeq = 0;
function haRequest(kind, payload, callback) {
  if (!window.Android || !Android.haRequest) {
    callback({ ok: false, status: 0, errorKind: 'unreachable',
      error: 'Home Assistant ist in dieser Umgebung nicht verfügbar.' });
    return;
  }
  var id = 'ha' + (++haSeq) + '_' + Date.now().toString(36);
  var timeoutMs = HA_REQUEST_TIMEOUTS_MS[kind] || 0;
  var timer = null;
  var done = false;
  var payloadDiag = null;
  if (kind === 'callService' && payload) {
    payloadDiag = haSanitizePayloadForDiag(payload.domain,
      payload.service, payload.data || {});
  } else if (kind === 'upload' && payload) {
    payloadDiag = { service: 'POST /api/file_upload',
      data: { file: String(payload.gcodeName || '') } };
  }
  var finish = function (res) {
    if (done) return;
    done = true;
    if (timer) clearTimeout(timer);
    delete haCallbacks[id];
    haRecordMeta(res, kind, payloadDiag);
    callback(res);
  };
  haCallbacks[id] = finish;
  if (timeoutMs && typeof setTimeout === 'function') {
    timer = setTimeout(function () {
      /* Späte Java-Antwort wird danach ignoriert (Callback weg),
         die Oberfläche bleibt nicht im Ladezustand hängen. */
      finish({ ok: false, status: 0, errorKind: 'timeout',
        timeoutMs: timeoutMs,
        error: 'Home Assistant hat nicht innerhalb von ' +
          Math.round(timeoutMs / 1000) + ' Sekunden geantwortet ' +
          '(Zeitlimit).' });
    }, timeoutMs);
  }
  try {
    Android.haRequest(id, kind, JSON.stringify(payload || {}));
  } catch (e) {
    finish({ ok: false, status: 0, errorKind: 'unreachable',
      error: 'Home Assistant konnte nicht gefragt werden.' });
  }
}
if (typeof window !== 'undefined') {
  window.__haResult = function (id, json) {
    var cb = haCallbacks[id];
    delete haCallbacks[id];
    if (!cb) return;
    var data;
    try { data = JSON.parse(json); }
    catch (e) { data = { ok: false, error: 'Unlesbare Antwort von ' +
      'Home Assistant.' }; }
    cb(data);
  };
}

var haState = {
  states: null, services: null, discovered: null, found: null,
  status: {}, ace: {}, error: '', updatedAt: null, loading: false,
  testResult: '', cameraDataUrl: '', cameraError: '',
  cameraUpdatedAt: null, via: '', fallbackUsed: false,
  errorKind: '', checks: [], diagOpen: false,
  reachable: null, tokenOk: null, httpStatus: null,
  lastAttemptAt: null, lastSuccessAt: null, entityCounts: null,
  cachedStatus: null, cachedAt: null, cacheLoaded: false,
  pendingDiagTest: false, overviewTried: false,
  cameras: {}, cameraPrinter: '',
  printIdInfo: null, printIdDiscoveryAt: 0,
  printIdDiscoveryLoading: false, registryErrors: [],
  lastError: null
};
function haLoadStatusCache() {
  if (haState.cacheLoaded) return;
  haState.cacheLoaded = true;
  try {
    if (typeof store === 'undefined' || !store.get) return;
    var c = store.get('haStatusCache', null);
    if (c && c.status && c.updatedAt) {
      haState.cachedStatus = {};
      Object.keys(c.status).forEach(function (key) {
        haState.cachedStatus[key] =
          haSanitizeStatus(c.status[key]);
      });
      haState.cachedAt = c.updatedAt;
      if (c.entityCounts && !haState.entityCounts) {
        haState.entityCounts = c.entityCounts;
      }
    }
  } catch (e) { /* Cache ist nur Anzeige-Hilfe */ }
}
function haSaveStatusCache() {
  var any = PRINTERS.some(function (pr) {
    return !!haState.status[pr.key];
  });
  if (!any || !haState.updatedAt) return;
  haState.cachedStatus = JSON.parse(JSON.stringify(haState.status));
  haState.cachedAt = haState.updatedAt;
  try {
    if (typeof store !== 'undefined' && store.set) {
      store.set('haStatusCache', { updatedAt: haState.cachedAt,
        status: haState.cachedStatus,
        entityCounts: haState.entityCounts });
    }
  } catch (e) { /* nicht kritisch */ }
}
function haMissingPrinters() {
  if (!haState.states) return [];
  return PRINTERS.filter(function (pr) {
    return !haState.status[pr.key];
  });
}
function haDiagnosisInput() {
  haLoadStatusCache();
  var cfg = haConfig();
  var settings = haSettings();
  var roles = {};
  PRINTERS.forEach(function (pr) {
    roles[pr.key] = Object.assign({},
      (haState.discovered && haState.discovered.byPrinter[pr.key]) || {},
      settings.mapping[pr.key] || {});
    delete roles[pr.key].configEntry;
    delete roles[pr.key].printerId;
    delete roles[pr.key].deviceId;
    delete roles[pr.key].configEntrySource;
    delete roles[pr.key].printerIdSource;
    delete roles[pr.key].deviceIdSource;
  });
  return { at: Date.now(), configured: !!cfg.configured,
    localUrl: cfg.localUrl || '', remoteUrl: cfg.remoteUrl || '',
    via: haState.via, fallbackUsed: haState.fallbackUsed,
    reachable: haState.reachable, tokenOk: haState.tokenOk,
    httpStatus: haState.httpStatus, timeoutMs: HA_STATUS_TIMEOUT_MS,
    lastAttemptAt: haState.lastAttemptAt,
    lastSuccessAt: haState.lastSuccessAt,
    counts: haState.entityCounts,
    missingPrinters: haMissingPrinters().map(function (pr) {
      return pr.name;
    }),
    error: haState.error, errorKind: haState.errorKind,
    rolesByPrinter: roles,
    uncertain: haState.discovered ? haState.discovered.uncertain : [],
    candidateLines: haState.states
      ? haCandidateLines(haState.states, settings.mapping) : [],
    printIds: haState.printIdInfo ? {
      s1: haPrintIdSummary(haState.printIdInfo.s1),
      k3v2: haPrintIdSummary(haState.printIdInfo.k3v2) } : null,
    checks: haState.checks,
    lastError: haState.lastError || haStoredLastError(),
    serviceLines: haState.found
      ? haServiceDescriptionLines(haState.found.printSave ||
          haState.found.printNoSave) : [] };
}
function haRememberChoice(printer, aceSlot, material) {
  var settings = haSettings();
  if (printer) settings.last.printer = printer;
  if (aceSlot) settings.last.aceSlot = String(aceSlot);
  if (material) settings.last.material = material;
  saveHaSettings(settings);
  /* Slicer-Vorbelegung gleich mitziehen, wenn möglich. */
  try {
    if (typeof sliceState === 'function' &&
        typeof getCombo === 'function' && printer && material) {
      var st = sliceState();
      st.printer = printer;
      st.material = material;
      if (aceSlot) getCombo(st, printer, material).aceSlot =
        String(aceSlot);
      saveSliceState(st);
    }
  } catch (e) { /* Slicer nicht geladen (Tests) */ }
}
function haStoredLastError() {
  try {
    if (typeof store !== 'undefined' && store.get) {
      return store.get('haLastError', null);
    }
  } catch (e) { /* Diagnose ist nur Anzeige */ }
  return null;
}
function haRecordMeta(res, kind, payloadDiag) {
  if (!res) return;
  if (!res.ok && (Number(res.status || 0) >= 400 ||
      res.errorBody || payloadDiag)) {
    /* Letzten HA-Fehler (Status + Body bereinigt, ohne Token)
       für Einstellungen → Diagnose merken – auch nach
       Neustart der App, damit Nutzer ihn kopieren kann. */
    haState.lastError = haLastErrorFromResponse(res, kind,
      payloadDiag);
    try {
      if (typeof store !== 'undefined' && store.set) {
        store.set('haLastError', haState.lastError);
      }
    } catch (e) { /* nicht kritisch */ }
  }
  haState.lastAttemptAt = Date.now();
  if (res.via === 'zuhause' || res.via === 'fern') haState.via = res.via;
  if (res.fallbackUsed !== undefined) {
    haState.fallbackUsed = !!res.fallbackUsed;
  }
  if (res.errorKind !== undefined) {
    haState.errorKind = String(res.errorKind || '');
  }
  var status = Number(res.status || 0);
  if ('status' in res || res.ok) haState.httpStatus = status || 200;
  if (res.ok) {
    haState.reachable = true;
    haState.tokenOk = true;
    haState.lastSuccessAt = Date.now();
    haState.errorKind = '';
  } else if (status === 401 || status === 403 ||
      res.errorKind === 'auth') {
    haState.reachable = status !== 0;
    haState.tokenOk = false;
  } else if (status !== 0) {
    /* HA hat geantwortet und den Token nicht abgelehnt. */
    haState.reachable = true;
    haState.tokenOk = true;
  } else if (res.errorKind === 'timeout' ||
      res.errorKind === 'unreachable') {
    haState.reachable = false;
    haState.tokenOk = null;
  }
  if (res.reachable !== undefined) haState.reachable = !!res.reachable;
  if (res.tokenOk !== undefined) haState.tokenOk = !!res.tokenOk;
  var statesArr = Array.isArray(res.body) && kind === 'states'
    ? res.body : (Array.isArray(res.states) ? res.states : null);
  if (statesArr) {
    var disc = haDiscoverEntities(statesArr);
    haState.entityCounts = { total: statesArr.length,
      anycubic: disc.anycubic.length, cameras: disc.cameras.length };
  }
  var checks = haNormalizeChecks(res);
  if (checks.length) haState.checks = checks;
}

function haApplyStates(states) {
  haState.states = states;
  haState.discovered = haDiscoverEntities(states);
  var settings = haSettings();
  var merged = haMergeMapping(settings.mapping, haState.discovered);
  if (JSON.stringify(merged) !== JSON.stringify(settings.mapping)) {
    settings.mapping = merged;
    saveHaSettings(settings);
  }
  PRINTERS.forEach(function (printer) {
    haState.ace[printer.key] = haParseAce(states, printer.key);
    var status = haParseStatus(states, settings.mapping[printer.key],
      printer.key);
    haState.status[printer.key] = status;
    if (status) {
      haObserveStatus(printer.key, status.state, 'ha', status.fileName);
    }
  });
  haState.updatedAt = Date.now();
  haState.reachable = true;
  haState.tokenOk = true;
  haState.lastSuccessAt = haState.updatedAt;
  haState.entityCounts = { total: states.length,
    anycubic: haState.discovered.anycubic.length,
    cameras: haState.discovered.cameras.length };
  haSaveStatusCache();
  if (typeof refreshAceInfoBoxes === 'function') refreshAceInfoBoxes();
}

/* Start-Angaben (config_entry/printer_id/device_id) automatisch
   suchen und speichern. Nur lesend (Java: /api/states,
   /api/services + Registry per WebSocket) – lädt nichts hoch
   und startet nichts. Manuelle Werte gewinnen (haMergePrintIds). */
function haApplyPrintIdDiscovery(res, selectedPrinter) {
  var states = res && Array.isArray(res.states) ? res.states
    : (res && Array.isArray(res.body) && res.kind === 'states'
      ? res.body : null);
  var services = res && Array.isArray(res.services)
    ? res.services : null;
  if (states) haApplyStates(states);
  if (services) {
    haState.services = services;
    haState.found = haFindServices(services);
  }
  if (res && Array.isArray(res.registryErrors)) {
    haState.registryErrors = res.registryErrors;
  }
  var settings = haSettings();
  var discovered = haDiscoverPrintIds({
    states: states || haState.states || [],
    services: services || haState.services || [],
    registry: (res && res.registry) || {}
  }, settings.mapping, selectedPrinter || '');
  var merged = haMergePrintIds(settings.mapping, discovered);
  if (merged.changed) {
    settings.mapping = merged.mapping;
    saveHaSettings(settings);
  }
  haState.printIdInfo = merged.info;
  haState.printIdDiscoveryAt = Date.now();
  return { discovered: discovered, info: merged.info,
    changed: merged.changed };
}
function haDiscoverPrintIdsRemote(done, selectedPrinter) {
  if (haState.printIdDiscoveryLoading) {
    if (done) done(null, null);
    return;
  }
  haState.printIdDiscoveryLoading = true;
  haState.printIdDiscoveryAt = Date.now();
  var settings = haSettings();
  var entityIds = [];
  ['s1', 'k3v2'].forEach(function (key) {
    Object.keys(settings.mapping[key] || {}).forEach(function (role) {
      var v = settings.mapping[key][role];
      if (typeof v === 'string' &&
          /^[a-z0-9_]+\.[a-z0-9_]+$/i.test(v) &&
          entityIds.indexOf(v) < 0) entityIds.push(v);
    });
  });
  haRequest('discovery', { entityIds: entityIds.slice(0, 100) },
    function (res) {
      haState.printIdDiscoveryLoading = false;
      var applied = null;
      if (res && (res.ok || Array.isArray(res.states) ||
          Array.isArray(res.services) || res.registry)) {
        applied = haApplyPrintIdDiscovery(res, selectedPrinter);
      }
      if (done) done(res, applied);
    });
}
function haPrintIdsMissing() {
  var settings = haSettings();
  return ['s1', 'k3v2'].some(function (key) {
    var map = settings.mapping[key] || {};
    return HA_PRINT_ID_FIELDS.some(function (f) {
      return !map[f[0]];
    });
  });
}
/* Auf der HA-Seite einmal automatisch suchen, wenn Angaben
   fehlen (gedrosselt, kein Dauer-Polling). */
function haEnsurePrintIdDiscovery() {
  if (!haConfigured() || haState.printIdDiscoveryLoading) return;
  if (!haPrintIdsMissing() && haState.printIdInfo) return;
  if (Date.now() - haState.printIdDiscoveryAt < 60000) return;
  /* Ausgewählter Drucker ist verbindlich: Discovery filtert
     Kandidaten für genau ihn, der andere Drucker blockiert nie. */
  haDiscoverPrintIdsRemote(function (res, applied) {
    if (applied) haRerenderCurrent();
  });
}

function haRefreshStatus(rerender, done) {
  if (!haConfigured() || haState.loading) {
    if (done) done(false);
    return;
  }
  haLoadStatusCache();
  haState.loading = true;
  haRequest('states', {}, function (res) {
    haState.loading = false;
    if (res.ok && Array.isArray(res.body)) {
      haState.error = '';
      haApplyStates(res.body);
    } else {
      haState.error = haErrorText(res).full;
    }
    if (rerender) haUpdateStatusDom();
    if (done) done(!!res.ok);
  });
}
/* Status-Bereiche an Ort und Stelle aktualisieren (Scrollposition,
   offene Details und Kamera-Vollbild bleiben erhalten). Nur wenn
   die Ansicht die Bereiche noch nicht hat, wird neu gezeichnet. */
function haUpdateStatusDom() {
  if (typeof document === 'undefined' || !document.querySelectorAll) {
    haRerenderCurrent();
    return;
  }
  var active = document.activeElement;
  if (active && (active.tagName === 'INPUT' ||
      active.tagName === 'SELECT' || active.tagName === 'TEXTAREA')) {
    return;
  }
  var hashNow = (typeof location !== 'undefined' && location.hash) || '';
  if (hashNow.indexOf('#/homeassistant') === 0 && haState.discovered &&
      !haState.haPageReady) {
    /* Erste Entitätenliste: Zuordnung + Kamera-Auswahl neu zeichnen */
    haRerenderCurrent();
    return;
  }
  var boxes = document.querySelectorAll('[data-ha-status-for]');
  var overview = document.getElementById('ha-overview');
  if (overview && typeof haOverviewInnerHtml === 'function') {
    overview.innerHTML = haOverviewInnerHtml();
    if (typeof bindHaOverview === 'function') bindHaOverview();
  }
  if (!boxes.length) {
    var hash = (typeof location !== 'undefined' && location.hash) || '';
    if (hash.indexOf('#/printers') === 0 ||
        hash.indexOf('#/homeassistant') === 0) {
      /* Erste Daten: Zuordnung/Kamera-Auswahl brauchen die Liste. */
      if (!haState.domReady) { haState.domReady = true;
        haRerenderCurrent(); }
    }
    return;
  }
  haState.domReady = true;
  boxes.forEach(function (box) {
    var key = box.getAttribute('data-ha-status-for');
    var status = haState.status[key];
    box.innerHTML = status
      ? printerStatusHtml(status, null, haState.updatedAt, false)
      : haState.states
        ? '<p class="status-error">Home Assistant ist erreichbar, ' +
          'aber für diesen Drucker wurde keine passende ' +
          'Status-Entität gefunden oder zugeordnet. Zuordnung/' +
          'Diagnose prüfen.</p>'
        : haState.loading
          ? '<p class="small-note">Status wird geladen … ' +
            '(Zeitlimit ' + Math.round(HA_STATUS_TIMEOUT_MS / 1000) +
            ' Sekunden)</p>'
          : '<p class="small-note">Noch kein Status geladen.</p>';
  });
  document.querySelectorAll('[data-ha-controls-for]').forEach(
    function (box) {
      var key = box.getAttribute('data-ha-controls-for');
      box.innerHTML = haControlButtonsHtml(key, haState.status[key]);
    });
  document.querySelectorAll('[data-ha-ace-for]').forEach(function (box) {
    box.innerHTML = haAceSectionInnerHtml(
      box.getAttribute('data-ha-ace-for'));
  });
  var errBox = document.getElementById('ha-error-box');
  if (errBox) {
    errBox.innerHTML = haState.error
      ? '<p class="status-error">' + esc(haState.error) + '</p>' +
        '<div class="actions"><button class="btn" data-ha-retry>' +
        'Erneut versuchen</button><button class="btn" ' +
        'data-ha-diagnose="test">Verbindung prüfen / Diagnose' +
        '</button></div>' : '';
  }
  bindHaActionButtons(document);
  var viaBox = document.getElementById('ha-via-box');
  if (viaBox) viaBox.textContent = haViaText(haState);
  bindHaDynamicButtons();
}
function haRerenderCurrent() {
  /* Nicht neu zeichnen, während Nutzer gerade etwas eintippt. */
  var active = typeof document !== 'undefined' && document.activeElement;
  if (active && (active.tagName === 'INPUT' ||
      active.tagName === 'SELECT' || active.tagName === 'TEXTAREA')) {
    return;
  }
  var hash = (typeof location !== 'undefined' && location.hash) || '';
  if (hash.indexOf('#/printers') === 0) renderPrinters();
  else if (hash.indexOf('#/homeassistant') === 0) renderHomeAssistant();
  else if (hash.indexOf('#/einstellungen') === 0 &&
      typeof renderSettings === 'function') renderSettings();
  else if (hash === '#/' || hash === '' || hash === '#') {
    haUpdateStatusDom();
  }
}

/* Auto-Aktualisierung alle 15 Sek., nur bei offener Drucker- oder
   HA-Ansicht. Ansicht verlassen = Pause (Timer wird gestoppt). */
var haAutoTimer = null;
function haAutoViewOpen() {
  var hash = (typeof location !== 'undefined' && location.hash) || '';
  return hash.indexOf('#/printers') === 0 ||
    hash.indexOf('#/homeassistant') === 0;
}
function haSyncAutoRefresh() {
  if (haAutoTimer) { clearInterval(haAutoTimer); haAutoTimer = null; }
  if (!haConfigured() || !haAutoViewOpen() ||
      typeof setInterval !== 'function') return;
  haAutoTimer = setInterval(function () {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!haAutoViewOpen()) {
      clearInterval(haAutoTimer);
      haAutoTimer = null;
      return;
    }
    haRefreshStatus(true);
  }, 15000);
}

/* ---------- Benachrichtigungen + Verlauf-Aktualisierung ---------- */

function activePrints() { return store.get('activePrints', {}); }
function setActivePrint(key, info) {
  var all = activePrints();
  if (info) all[key] = info; else delete all[key];
  store.set('activePrints', all);
}
function haWatchLast() { return store.get('haWatchLast', {}); }

function haNotify(title, text, key, event) {
  var settings = haSettings();
  if (!haNotifyEventEnabled(settings, event)) return;
  if (window.Android && Android.showNotification) {
    Android.showNotification(title, text,
      key === 's1' ? 1000 : key === 'k3v2' ? 1001 : 1002);
  }
}

/* Statuswechsel erkennen (HA und LAN): melden + Verlauf aktualisieren.
   Nur melden, wenn vorher wirklich gedruckt/pausiert wurde. */
function haObserveStatus(key, state, source, fileName) {
  var cls = haStateClass(state);
  var last = haWatchLast();
  var prev = last[key] && last[key].cls;
  var event = haTransitionEvent(prev, cls);
  last[key] = { cls: cls, source: source, ts: Date.now() };
  store.set('haWatchLast', last);
  if (!event) return;
  var printerName = printerNameFor(key);
  var active = activePrints()[key];
  var name = fileName || (active && active.fileName) || '';
  var result = event === 'fertig' ? 'fertig'
    : event === 'pausiert' ? 'pausiert' : 'fehler';
  if (active && active.historyId &&
      typeof DruckVerlauf !== 'undefined' && DruckVerlauf.updateResult) {
    DruckVerlauf.updateResult(active.historyId, result,
      'Ergebnis beobachtet über ' +
      (source === 'ha' ? 'Home Assistant' : 'LAN') + ': ' + result + '.');
  } else if (typeof DruckVerlauf !== 'undefined') {
    logHistory({
      type: source === 'ha' ? 'ha-control' : 'lan-control',
      fileName: name, printer: printerName, material: '',
      result: result, source: source,
      note: 'Statuswechsel beobachtet: ' + result + '.'
    });
  }
  if (event !== 'pausiert') setActivePrint(key, null);
  haNotify(
    event === 'fertig' ? 'Druck fertig: ' + printerName
      : event === 'pausiert' ? 'Druck pausiert: ' + printerName
      : 'Druck-Problem: ' + printerName,
    (name ? name + ' · ' : '') +
    (event === 'fertig'
      ? 'Der Druck ist fertig. Bitte Teil vom Bett nehmen und Bett ' +
        'sauber machen.'
      : event === 'pausiert' ? 'Der Druck ist pausiert.'
      : 'Der Druck meldet einen Fehler oder wurde abgebrochen. ' +
        'Bitte am Drucker schauen.'),
    key, event);
  haSyncBackgroundWatch();
}

/* LAN-Status kommt aus printers.js hier an. */
function haOnLanStatus(key, status) {
  if (status && status.state) {
    haObserveStatus(key, status.state, 'lan', status.fileName);
  }
}

/* Ereignisse des Hintergrund-Checks in den Verlauf übernehmen. */
function haCollectWatchEvents() {
  if (!window.Android || !Android.haWatchEvents) return;
  var events;
  try { events = JSON.parse(Android.haWatchEvents() || '[]'); }
  catch (e) { return; }
  if (!Array.isArray(events) || !events.length) return;
  events.forEach(function (ev) {
    if (ev.historyId && typeof DruckVerlauf !== 'undefined' &&
        DruckVerlauf.updateResult) {
      DruckVerlauf.updateResult(ev.historyId, ev.result,
        'Ergebnis im Hintergrund über Home Assistant beobachtet: ' +
        ev.result + '.');
    }
    if (ev.event !== 'pausiert' && ev.key) setActivePrint(ev.key, null);
    var last = haWatchLast();
    if (ev.key) {
      last[ev.key] = { cls: ev.event === 'fertig' ? 'finished'
        : ev.event === 'pausiert' ? 'paused' : 'failed',
        source: 'ha', ts: ev.ts || Date.now() };
      store.set('haWatchLast', last);
    }
  });
}

/* Hintergrund-Check nur mit des Nutzers ausdrücklichem Einschalten und nur
   für Drucker mit zugeordneter Status-Entität + laufendem Druck. */
function haSyncBackgroundWatch() {
  if (!window.Android || !Android.haWatchConfigure) return;
  var settings = haSettings();
  var active = activePrints();
  var printers = [];
  var anyEvent = ['fertig', 'pausiert', 'fehler'].some(function (e) {
    return haNotifyEventEnabled(settings, e);
  });
  if (settings.notify.enabled && settings.notify.background &&
      anyEvent && haConfigured()) {
    PRINTERS.forEach(function (printer) {
      var map = settings.mapping[printer.key] || {};
      var act = active[printer.key];
      var last = haWatchLast()[printer.key];
      var running = act || (last &&
        (last.cls === 'printing' || last.cls === 'paused'));
      if (map.status && running) {
        printers.push({
          key: printer.key, name: printer.name,
          statusEntity: map.status,
          lastClass: last ? last.cls : 'printing',
          historyId: act && act.historyId ? act.historyId : '',
          fileName: act && act.fileName ? act.fileName : ''
        });
      }
    });
  }
  Android.haWatchConfigure(JSON.stringify({
    enabled: printers.length > 0, printers: printers,
    notifyEvents: settings.notify.events
  }));
}

/* Solange die App offen ist: bei eingeschalteten Meldungen alle 60 s
   nachsehen (HA; LAN nur für laufende LAN-Drucke). Kein Polling ohne
   des Nutzers Einschalten. */
var haPollTimer = null;
function haStartPolling() {
  if (haPollTimer || typeof setInterval !== 'function') return;
  haPollTimer = setInterval(function () {
    if (typeof document !== 'undefined' && document.hidden) return;
    var settings = haSettings();
    if (!settings.notify.enabled) return;
    var active = activePrints();
    var hash = (typeof location !== 'undefined' && location.hash) || '';
    var watching = Object.keys(active).length > 0 ||
      hash.indexOf('#/printers') === 0 ||
      hash.indexOf('#/homeassistant') === 0;
    if (!watching) return;
    if (haConfigured()) haRefreshStatus(false);
    Object.keys(active).forEach(function (key) {
      if (active[key] && active[key].source === 'lan' &&
          typeof refreshLan === 'function') {
        refreshLan(key);
      }
    });
  }, 60000);
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  haCollectWatchEvents();
  haStartPolling();
}

/* ---------- Steuerung über HA (Pause/Fortsetzen/Abbrechen) ---------- */

function haControlButtonsHtml(key, status) {
  if (!status || !status.online) return '';
  var map = haSettings().mapping[key] || {};
  var buttons = '';
  var add = function (action, label, cls) {
    if (map[action] || (haState.found && haState.found.control[action])) {
      buttons += '<button class="btn ' + (cls || '') +
        '" data-ha-control="' + action + '" data-printer="' + key +
        '">' + label + '</button>';
    }
  };
  if (status.state === 'printing') add('pause', '⏸ Pause');
  if (status.state === 'paused') add('resume', '▶ Fortsetzen', 'primary');
  if (status.state === 'printing' || status.state === 'paused') {
    add('cancel', '⏹ Abbrechen', 'danger');
  }
  return buttons ? '<div class="actions">' + buttons + '</div>' : '';
}

function askHaControl(key, action) {
  var printerName = printerNameFor(key);
  var text = CONTROL_TEXTS[action === 'cancel' ? 'stop' : action];
  if (!text) return;
  showConfirm({
    title: text.title,
    bodyHtml: '<p><strong>' + esc(printerName) + '</strong> über ' +
      'Home Assistant</p><p>' + text.body + '</p>',
    confirmLabel: text.label,
    danger: action === 'cancel',
    onConfirm: function () { doHaControl(key, action); }
  });
}

function doHaControl(key, action) {
  var map = haSettings().mapping[key] || {};
  var type = 'ha-' + action;
  var finish = function (res) {
    var resultByAction = { pause: 'pausiert', resume: 'fortgesetzt',
      cancel: 'abgebrochen' };
    logHistory({
      type: type, fileName: '', printer: printerNameFor(key),
      material: '', result: res.ok ? resultByAction[action] : 'fehler',
      source: 'ha',
      note: res.ok ? 'Über Home Assistant gesendet.'
        : haErrorText(res).full.slice(0, 200)
    });
    if (res.ok) {
      showInfo('Home Assistant', '<p>Gesendet: ' +
        esc(printerNameFor(key)) + ' – ' +
        esc(resultByAction[action]) + '. Der neue Status kommt beim ' +
        'nächsten Aktualisieren.</p>');
      setTimeout(function () { haRefreshStatus(true); }, 2500);
    } else {
      showInfo('Hat nicht geklappt', '<p>' +
        esc(haErrorText(res).full) + '</p>' +
        (res.maybeSent ? '<p><strong>Nicht gleich nochmal tippen</strong>' +
          ' – der Befehl könnte schon angekommen sein. Erst den ' +
          'Status aktualisieren.</p>' : ''));
    }
  };
  if (map[action]) {
    haRequest('callService', { domain: 'button', service: 'press',
      kind: 'control', data: { entity_id: map[action] } }, finish);
    return;
  }
  var svc = haState.found && haState.found.control[action];
  if (svc) {
    var built = haBuildPrintData(svc, map, '', []);
    delete built.data.file_id;
    var missingControl = built.missing.filter(function (k) {
      return k !== 'file_id' &&
        !/uploaded|gcode_file|file_?name|filename/.test(k);
    });
    if (missingControl.length) {
      showInfo('Angaben fehlen', '<p>Für diese Steuerung fehlen ' +
        'noch Angaben (' + esc(missingControl.join(', ')) + '). ' +
        'Bitte unter „Home Assistant“ die automatische Suche ' +
        'laufen lassen oder den manuellen Fallback ergänzen. ' +
        'Es wurde nichts gesendet.</p>');
      return;
    }
    haRequest('callService', { domain: svc.domain, service: svc.service,
      kind: 'control', data: built.data }, finish);
    return;
  }
  showInfo('Keine Steuer-Entität', '<p>Für ' + esc(printerNameFor(key)) +
    ' wurde keine ' + esc(action) + '-Entität in Home Assistant ' +
    'gefunden. Bitte unter „Home Assistant“ die Zuordnung prüfen – ' +
    'oder in der Anycubic-App steuern.</p>');
}

/* ---------- Über Home Assistant drucken ---------- */

var haSendState = null; /* {gcode, cfg, fileId, service, built} */

function startHaFlow(gcode, sliceCfg) {
  if (sliceCfg && sliceCfg.printer === 'i3') {
    showInfo('i3 Mega S', '<p>Der i3 Mega S hat kein Netzwerk und ' +
      'keine Cloud. Für ihn den G-Code über „G-Code teilen / ' +
      'speichern“ auf SD-Karte oder USB kopieren.</p>');
    return;
  }
  if (!haConfigured()) {
    showConfirm({
      title: 'Home Assistant einrichten',
      bodyHtml: '<p>Für „Über Home Assistant drucken“ fehlt noch die ' +
        'Verbindung: Adresse deines Home Assistant und ein Long-Lived ' +
        'Token. Die Einrichtung dauert zwei Minuten und steht Schritt ' +
        'für Schritt in der App. Der Drucker bleibt dabei im ' +
        'Anycubic-Konto – kein LAN-Modus nötig.</p>',
      confirmLabel: 'Zur Einrichtung',
      cancelLabel: 'Schließen',
      onConfirm: function () { location.hash = '#/homeassistant'; }
    });
    return;
  }
  var size = gcode.gcodeSize || 0;
  if (!size && window.Android && Android.gcodeFileSize) {
    size = Android.gcodeFileSize(gcode.gcodePath);
  }
  var problem = haSizeProblem(size);
  if (problem) {
    showInfo('Datei zu groß für Home Assistant',
      '<p>' + esc(problem) + '</p>');
    return;
  }
  haRememberChoice(sliceCfg.printer,
    sliceCfg.aceSlot === 'extern' ? 'extern' : sliceCfg.aceSlot,
    sliceCfg.material);
  var settings = haSettings();
  var map = settings.mapping[sliceCfg.printer] || {};
  var slots = haSlotList(sliceCfg.objects, sliceCfg.aceSlot);
  var slotText = slots.length ? 'ACE-Slot ' + slots.join(', ')
    : 'externe Spule';
  var warning = haSizeWarning(size);
  showConfirm({
    title: 'Über Home Assistant drucken?',
    bodyHtml: '<p><strong>' + esc(gcode.gcodeName) + '</strong> wird ' +
      'zuerst an dein Home Assistant hochgeladen. Das startet noch ' +
      '<strong>nichts</strong> – danach kommt eine eigene ' +
      'Start-Bestätigung, erst dann startet der Druck auf dem ' +
      '<strong>' + esc(printerNameFor(sliceCfg.printer)) + '</strong> ' +
      '(gesliced für ' + esc(sliceCfg.material) + ', ' +
      esc(slotText) + ').</p>' +
      '<p>Der Drucker bleibt im Anycubic-Konto und in Home Assistant ' +
      '– kein LAN-Modus, keine Neu-Kopplung.</p>' +
      (warning ? '<p class="warn">' + esc(warning) + '</p>' : '') +
      (!map.status ? '<p class="warn">Für diesen Drucker ist noch ' +
        'keine Status-Entität zugeordnet. Die App kann dann nicht ' +
        'prüfen, ob er schon druckt. Besser zuerst unter „Home ' +
        'Assistant“ zuordnen.</p>' : ''),
    confirmLabel: '1. An Home Assistant hochladen',
    cancelLabel: 'Abbrechen',
    onConfirm: function () {
      haSendState = { gcode: gcode, cfg: sliceCfg, fileId: '',
        service: null, built: null, slots: slots };
      haPrepareUpload();
    }
  });
}

/* Vor dem Upload: Start-Angaben automatisch suchen (nur lesend),
   Aktionen + Status frisch prüfen (druckt er schon?). Erst wenn
   alles eindeutig da ist, wird hochgeladen – der Start selbst
   braucht danach weiter die ausdrückliche Bestätigung. */
function haPrepareUpload() {
  setSendHtml('<div class="send-status">Prüfe Home Assistant, ' +
    'suche die Start-Angaben automatisch und prüfe den ' +
    'Druckerstatus …</div>');
  haDiscoverPrintIdsRemote(function (res, applied) {
    if (!res || (!res.ok && !applied)) {
      return haSendError(haErrorText(res || {}).full +
        ' Es wurde nichts hochgeladen und nichts gestartet.');
    }
    var settings = haSettings();
    var svc = settings.saveInCloud
      ? (haState.found && (haState.found.printSave ||
          haState.found.printNoSave))
      : (haState.found && (haState.found.printNoSave ||
          haState.found.printSave));
    if (!svc) {
      return haSendError('In Home Assistant wurde keine ' +
        'Upload+Start-Aktion der Anycubic-Integration gefunden ' +
        '(print_and_upload_…). Ist die Integration „Anycubic Cloud“ ' +
        '(hass-anycubic_cloud_v3) eingerichtet und aktuell? ' +
        'Alternativ „Über Cloud drucken“ nehmen. Es wurde nichts ' +
        'hochgeladen und nichts gestartet.');
    }
    haSendState.service = svc;
    var map = settings.mapping[haSendState.cfg.printer] || {};
    /* Platzhalter nur für die Feld-Prüfung: file_id und
       uploaded_gcode_file entstehen erst beim Upload und sind
       vorher keine fehlenden Start-Angaben. */
    var probe = haBuildPrintData(svc, map, 'probe',
      haSendState.slots, { uploadedGcodeFile: 'probe.gcode',
        fileName: haSendState.gcode.gcodeName });
    var missing = probe.missing.filter(function (k) {
      return k !== 'file_id' &&
        !/uploaded|gcode_file|file_?name|filename/.test(k);
    });
    if (missing.length) {
      /* Auswahl-Assistent direkt hier im Fehler – auch bei
         nur einem Kandidaten oder leerer Kandidatenliste mit
         Pool-Werten, mit Druckernamen statt IDs. Speichern
         geht danach hier weiter (haShowPrintIdWizard). Kein
         manuelles ID-Eintragen im Normalweg. */
      if (haShowPrintIdWizard(haSendState.cfg.printer,
          missing)) {
        return;
      }
      return haSendError('Für den Start fehlen noch Angaben, die ' +
        'die Integration braucht: ' + missing.join(', ') + '. ' +
        'Ich habe automatisch gesucht (Entitäten, Auswahlfelder ' +
        'der Start-Aktion und Registry in Home Assistant), aber ' +
        'diese Angaben dort nicht gefunden – es gab auch keine ' +
        'Einträge für den Auswahl-Assistenten. Bitte in ' +
        'Home Assistant prüfen, ob der Drucker ' +
        'in der Anycubic-Integration zu sehen ist, und es dann ' +
        'erneut versuchen. Du musst keine ID eintragen. ' +
        'Es wurde nichts hochgeladen und nichts gestartet.');
    }
    var status = haState.status[haSendState.cfg.printer];
    var statesOk = !!(res && Array.isArray(res.states));
    if (statesOk && status && (status.state === 'printing' ||
        status.state === 'paused')) {
      return haSendError('Der ' +
        printerNameFor(haSendState.cfg.printer) + ' druckt schon ' +
        '(' + status.stateLabel + '). Es wurde nichts gesendet. ' +
        'Bitte warten, bis er fertig ist.');
    }
    /* Testdruck: Status muss frisch und sicher „Bereit“ sein,
       sonst kein Upload (unbekannt zählt nicht als bereit). */
    if (haTestState.guidedTest &&
        (!statesOk || !status || !haIsReadyState(status.state))) {
      return haSendError(haReadyBlocker(
        printerNameFor(haSendState.cfg.printer), status) +
        ' Bitte Verbindung prüfen und am Drucker nachsehen.');
    }
    haBeginUpload();
  }, haSendState.cfg.printer);
}

function haBeginUpload() {
  setSendHtml('<div class="send-status">Lade ' +
    esc(haSendState.gcode.gcodeName) + ' an Home Assistant hoch … ' +
    '(startet noch nichts)</div>');
  haRequest('upload', { gcodePath: haSendState.gcode.gcodePath,
    gcodeName: haSendState.gcode.gcodeName }, function (res) {
    logHistory({
      type: 'ha-upload', fileName: haSendState.gcode.gcodeName,
      printer: printerNameFor(haSendState.cfg.printer),
      printerKey: haSendState.cfg.printer,
      aceSlot: haSendState.slots.join(',') || 'extern',
      gcodePath: haSendState.gcode.gcodePath || '',
      gcodeSize: haSendState.gcode.gcodeSize || 0,
      material: haSendState.cfg.material,
      estTimeSec: haSendState.gcode.print_time_s,
      filamentG: haSendState.gcode.filament_g,
      result: res.ok ? 'gesendet' : 'fehler', source: 'ha',
      note: res.ok ? 'An Home Assistant hochgeladen, noch nicht ' +
          'gestartet.'
        : haStepErrorText('upload', res).slice(0, 200)
    });
    if (!res.ok) return haSendError(haStepErrorText('upload', res));
    haSendState.fileId = res.fileId;
    haSendState.uploadedGcodeFile =
      haUploadedFileFromResponse(res, haSendState.gcode.gcodeName);
    haSendState.uploadedFileName = haSendState.uploadedGcodeFile;
    setSendHtml('<div class="send-status ok">✓ Datei ist in Home ' +
      'Assistant' + (haViaText(res)
        ? ' (' + esc(haViaText(res)) + ')' : '') +
      '. Noch nichts gestartet.</div><p class="form-note">Prüfe Bett und Filament, ' +
      'dann hier starten:</p>' +
      '<div class="actions"><button class="btn primary" ' +
      'id="ha-start-print">▶ Druck über Home Assistant starten …' +
      '</button></div>');
    var start = document.getElementById('ha-start-print');
    if (start) start.addEventListener('click', askHaStart);
  });
}

function haDiagButtonsHtml() {
  return '<div class="actions">' +
    '<button class="btn" id="ha-diag-copy">Diagnose kopieren' +
    '</button>' +
    '<button class="btn" id="ha-diag-share">Diagnose teilen' +
    '</button></div>' +
    '<p class="form-note">Diagnose enthält die gesendete ' +
    'Payload (IDs gekürzt/Hash) und die HA-Antwort – keine ' +
    'Tokens/Secrets.</p>';
}
function haShareDiagnosis() {
  var text = haDiagnosisText(haDiagnosisInput());
  if (window.Android && Android.shareText) {
    Android.shareText('druckwerk-ha-diagnose.txt', text);
  } else {
    haCopyDiagnosis();
  }
}
function bindHaDiagButtons() {
  var copy = document.getElementById('ha-diag-copy');
  if (copy) copy.addEventListener('click', haCopyDiagnosis);
  var share = document.getElementById('ha-diag-share');
  if (share) share.addEventListener('click', haShareDiagnosis);
}
function haSendError(message) {
  setSendHtml('<div class="send-status error">' +
    esc(message || 'Hat nicht geklappt.') + '</div>' +
    '<div class="actions"><button class="btn" id="ha-goto-setup">' +
    'Home-Assistant-Einrichtung öffnen</button></div>' +
    haDiagButtonsHtml());
  var btn = document.getElementById('ha-goto-setup');
  if (btn) btn.addEventListener('click', function () {
    location.hash = '#/homeassistant';
  });
  bindHaDiagButtons();
}

function haAceSlotWarningHtml(printerKey, material, slot) {
  if (!slot || slot === 'extern') return '';
  var ace = haState.ace[printerKey];
  var info = ace && ace.slots ? ace.slots.filter(function (x) {
    return String(x.slot) === String(slot);
  })[0] : null;
  if (!info) {
    return '<p class="warn">ACE-Slot ' + esc(slot) + ': Home ' +
      'Assistant liefert keine Slot-Details – bitte selbst prüfen, ' +
      'dass dort ' + esc(material) + ' steckt.</p>';
  }
  var text = 'ACE-Slot ' + slot + ' laut Home Assistant: ' +
    esc(info.material || 'Material unbekannt') +
    (info.remaining !== null && info.remaining !== undefined
      ? ' · ' + esc(String(info.remaining).replace('.', ',')) +
        ' % übrig' : '') +
    (info.active ? ' · gerade aktiv' : '');
  var conflict = info.material && material &&
    info.material.toUpperCase().indexOf(
      String(material).toUpperCase()) < 0;
  return '<p class="' + (conflict ? 'warn' : '') + '">' +
    (conflict ? 'Achtung Material-Konflikt: ' : '') + text +
    (conflict ? ', gesliced wurde aber für ' + esc(material) + '.' : '') +
    '</p>';
}
function askHaStart() {
  if (!haSendState || !haSendState.fileId) return;
  if (haTestState.guidedTest && !haTestState.freshStatusOk) {
    /* Frischer Status direkt vor dem Start, kein alter Stand. */
    haRequest('states', {}, function (stRes) {
      if (stRes.ok && Array.isArray(stRes.body)) {
        haApplyStates(stRes.body);
        haTestState.freshStatusOk = true;
        askHaStart();
        haTestState.freshStatusOk = false;
      } else {
        showInfo('Testdruck: noch nicht starten',
          '<p>Druckerstatus konnte gerade nicht frisch geprüft ' +
          'werden. Es wurde nichts gestartet. Bitte Verbindung ' +
          'prüfen und nochmal versuchen.</p>');
      }
    });
    return;
  }
  if (haTestState.guidedTest) {
    /* Zustand aus dem echten Upload (XYZ-Wuerfel frisch
       gesliced steht nicht in den G-Code-Kandidaten):
       Upload ok = Verbindung ok, Datei = hochgeladene. */
    var sendCfg = haSendState.cfg || {};
    var sendStatus = haState.status[sendCfg.printer];
    var testState = haTestCurrentState();
    testState.connectionOk = true;
    testState.fileName = haSendState.gcode
      ? haSendState.gcode.gcodeName : '';
    testState.printerState = sendStatus ? sendStatus.state : '';
    testState.uploaded = !!haSendState.fileId;
    /* Nur echte Blocker (Status/Datei/Upload) – keine Haken,
       keine Diagnose-Pflicht in diesem Dialog. */
    var blockers = haTestPrintBlockers(testState);
    if (blockers.length) {
      showInfo('Testdruck: noch nicht starten',
        '<p>Bitte erst erledigen:</p><ul class="check">' +
        blockers.map(function (b) {
          return '<li>' + esc(b) + '</li>';
        }).join('') + '</ul><p>Es wurde nichts gestartet.</p>');
      return;
    }
  }
  var cfg = haSendState.cfg;
  var last = haSettings().last || {};
  var selected = haSendState.slots.length
    ? String(haSendState.slots[0])
    : (cfg.aceSlot === 'extern' ? 'extern'
      : String(last.aceSlot || cfg.aceSlot || '1'));
  haSendState.selectedSlot = selected;
  var slotOptions = ['1', '2', '3', '4', 'extern'].map(function (v) {
    return '<option value="' + v + '"' +
      (v === selected ? ' selected' : '') + '>' +
      (v === 'extern' ? 'Externe Spule (kein ACE-Slot)'
        : 'ACE-Slot ' + v) + '</option>';
  }).join('');
  showConfirm({
    title: 'Druck starten?',
    bodyHtml: startConfirmationHtml(printerNameFor(cfg.printer),
      'über Home Assistant', haSendState.gcode.gcodeName, cfg.material,
      selected === 'extern' ? 'extern' : selected, cfg) +
      '<div class="field"><label for="ha-start-slot">ACE-Slot ' +
      'für diesen Start (Auswahl wird gemerkt)</label>' +
      '<select id="ha-start-slot">' + slotOptions + '</select></div>' +
      '<div id="ha-start-slot-note">' +
      haAceSlotWarningHtml(cfg.printer, cfg.material, selected) +
      '</div>' +
      (haSendState.slots.length > 1
        ? '<p class="warn">Mehrere Objekt-Slots gewählt (' +
          haSendState.slots.join(', ') + '): Gestartet wird mit dem ' +
          'hier gewählten Slot, kein automatischer Farbwechsel.</p>'
        : '') +
      '<p>Gestartet wird über die Anycubic-Integration in deinem ' +
      'Home Assistant. Der Drucker bleibt im Konto.</p>',
    /* EINE Bestätigung, ein Knopf. Frueher standen hier vier
       Checkboxen; showConfirm schliesst den Dialog VOR onConfirm,
       die Abfrage fand dann 0 Boxen und blockierte immer
       und blockierte immer – darum keine Haken mehr. */
    confirmLabel: 'Druck starten',
    cancelLabel: 'Noch nicht',
    onConfirm: function () { doHaStart(); }
  });
  var select = document.getElementById('ha-start-slot');
  if (select) select.addEventListener('change', function () {
    haSendState.selectedSlot = select.value;
    haSendState.slots = select.value === 'extern'
      ? [] : [parseInt(select.value, 10)];
    haRememberChoice(cfg.printer, select.value, cfg.material);
    var note = document.getElementById('ha-start-slot-note');
    if (note) {
      note.innerHTML = haAceSlotWarningHtml(cfg.printer,
        cfg.material, select.value);
    }
  });
}

function doHaStart() {
  if (haSendState.selectedSlot) {
    haSendState.slots = haSendState.selectedSlot === 'extern'
      ? [] : [parseInt(haSendState.selectedSlot, 10)];
    haRememberChoice(haSendState.cfg.printer,
      haSendState.selectedSlot, haSendState.cfg.material);
  }
  var settings = haSettings();
  var map = settings.mapping[haSendState.cfg.printer] || {};
  var built = haBuildPrintData(haSendState.service, map,
    haSendState.fileId, haSendState.slots, {
      uploadedGcodeFile: haSendState.uploadedGcodeFile ||
        haSendState.gcode.gcodeName,
      fileName: haSendState.gcode.gcodeName });
  if (built.missing.length) {
    setSendHtml('<div class="send-status error">Für den Start ' +
      'fehlen noch Angaben: ' + esc(built.missing.join(', ')) +
      '. Ich habe vor dem Upload automatisch gesucht, sie aber ' +
      'nicht eindeutig gefunden. Bitte unter „Home Assistant“ ' +
      'beim Drucker den manuellen Fallback ergänzen. Es wurde ' +
      'nichts gestartet.</div>' + haDiagButtonsHtml());
    bindHaDiagButtons();
    return;
  }
  setSendHtml('<div class="send-status">Start wird über Home ' +
    'Assistant gesendet …</div>');
  haRequest('callService', {
    domain: haSendState.service.domain,
    service: haSendState.service.service,
    kind: 'start', data: built.data
  }, function (res) {
    var entry = logHistory({
      type: 'ha-start', fileName: haSendState.gcode.gcodeName,
      printer: printerNameFor(haSendState.cfg.printer),
      printerKey: haSendState.cfg.printer,
      aceSlot: haSendState.slots.join(',') || 'extern',
      gcodePath: haSendState.gcode.gcodePath || '',
      gcodeSize: haSendState.gcode.gcodeSize || 0,
      material: haSendState.cfg.material,
      estTimeSec: haSendState.gcode.print_time_s,
      filamentG: haSendState.gcode.filament_g,
      result: res.ok ? 'gestartet' : 'fehler', source: 'ha',
      note: res.ok ? 'Über Home Assistant gestartet.'
        : haStepErrorText('start', res).slice(0, 200)
    });
    if (!res.ok) {
      setSendHtml('<div class="send-status error">' +
        esc(haStepErrorText('start', res)) + '</div>' +
        (res.maybeSent
          ? '<p class="form-note"><strong>Nicht gleich nochmal ' +
            'starten</strong> – der Befehl könnte schon angekommen ' +
            'sein. Erst im Drucker-Tab den Status prüfen.</p>' : '') +
        haDiagButtonsHtml());
      bindHaDiagButtons();
      return;
    }
    haTestState.started = true;
    setActivePrint(haSendState.cfg.printer, {
      historyId: entry && entry.id,
      fileName: haSendState.gcode.gcodeName,
      source: 'ha', startedAt: Date.now()
    });
    var last = haWatchLast();
    last[haSendState.cfg.printer] = { cls: 'printing', source: 'ha',
      ts: Date.now() };
    store.set('haWatchLast', last);
    haSyncBackgroundWatch();
    setSendHtml('<div class="send-status ok">✓ Druck über Home ' +
      'Assistant gestartet: ' + esc(haSendState.gcode.gcodeName) +
      '</div><p class="form-note">Bitte die erste Schicht ' +
      'beobachten. Status, Pause und Abbrechen findest du im ' +
      'Drucker-Tab.</p>' +
      '<div class="actions"><button class="btn" id="ha-goto-printers">' +
      'Zum Drucker-Tab (Status/Pause/Abbrechen)</button></div>' +
      deductButtonHtml(haSendState.gcode, haSendState.cfg));
    var go = document.getElementById('ha-goto-printers');
    if (go) go.addEventListener('click', function () {
      location.hash = '#/printers';
    });
    bindDeductButton(haSendState.gcode, haSendState.cfg,
      entry && entry.id);
    setTimeout(function () { haRefreshStatus(false); }, 4000);
  });
}

/* ---------- Kamera je Drucker (Standbild über HA) ----------
   Richtig zugeordnet je ausgewähltem Drucker, Küchen-/Fremd-
   kamera nie automatisch. Laden mit Zeitlimit (12 Sek.),
   deutschem Fehler + „Erneut laden“, kein Endlos-Laden.
   Letztes Bild bleibt mit Zeitstempel sichtbar (Cache), bis
   ein neues da ist. Standbild statt Stream: Ein Stream bräuchte
   den Token in der URL – das machen wir nicht; dafür wird das
   Standbild automatisch alle 10 Sek. erneuert. */

var haCameraTimer = null;
function haCameraPrinterKey(printerKey) {
  if (printerKey === 's1' || printerKey === 'k3v2') return printerKey;
  var last = haSettings().last.printer;
  return last === 'k3v2' ? 'k3v2' : 's1';
}
function haCameraStateFor(printerKey) {
  var key = haCameraPrinterKey(printerKey);
  if (!haState.cameras[key]) {
    haState.cameras[key] = { dataUrl: '', error: '',
      updatedAt: null, loading: false, entityId: '',
      fromCache: false };
    try {
      var cache = typeof store !== 'undefined' && store.get
        ? store.get('haCameraCache', null) : null;
      var hit = cache && cache[key];
      if (hit && hit.dataUrl && hit.updatedAt) {
        haState.cameras[key].dataUrl = hit.dataUrl;
        haState.cameras[key].updatedAt = hit.updatedAt;
        haState.cameras[key].entityId = hit.entityId || '';
        haState.cameras[key].fromCache = true;
      }
    } catch (e) { /* Cache ist nur Anzeige-Hilfe */ }
  }
  return haState.cameras[key];
}
function haCameraChoice(printerKey) {
  var key = haCameraPrinterKey(printerKey);
  var settings = haSettings();
  var cams = haState.discovered ? haState.discovered.cameras : [];
  var selected = (settings.cameraByPrinter &&
    settings.cameraByPrinter[key]) || '';
  if (!selected && settings.cameraEntity) {
    /* Alte globale Auswahl nur übernehmen, wenn sie eindeutig
       zu diesem Drucker gehört – eine früher automatisch
       genommene Küchenkamera wird so nicht weiter benutzt. */
    var legacy = cams.filter(function (c) {
      return c.entity_id === settings.cameraEntity;
    })[0];
    if (legacy && haGuessPrinter(legacy) === key) {
      selected = settings.cameraEntity;
    }
  }
  var choice = haChooseCamera(cams, selected, key);
  choice.printerKey = key;
  return choice;
}
function haCameraEntity(printerKey) {
  return haCameraChoice(printerKey).entityId;
}
/* entity_picture der gewählten Druckerkamera (relativer
   HA-Pfad) für den Fallback in Java. Nur zur selben Entität,
   nie anzeigen/loggen (signierte Query). */
function haCameraEntityPicture(cameras, entityId) {
  var hit = (cameras || []).filter(function (c) {
    return c && c.entity_id === entityId;
  })[0];
  var path = hit && hit.attributes
    ? String(hit.attributes.entity_picture || '') : '';
  var prefix = '/api/camera_proxy/' + entityId;
  if (path.indexOf(prefix) !== 0) return '';
  var rest = path.slice(prefix.length);
  if (rest && rest.charAt(0) !== '?') return '';
  if (/\.\.|\s|\\/.test(rest) || rest.length >= 512) return '';
  return path;
}
function haCameraErrorText(res, printerKey) {
  var name = printerKey === 'k3v2' ? 'Kobra 3 V2'
    : 'Kobra S1 Combo';
  if (res && (res.errorKind === 'timeout' ||
      /Zeitlimit|nicht innerhalb/.test(String(res.error || '')))) {
    return 'Kamera-Bild für den ' + name + ' kam nicht ' +
      'innerhalb von ' +
      Math.round((HA_REQUEST_TIMEOUTS_MS.camera || 12000) / 1000) +
      ' Sekunden (Zeitlimit). Das Laden wurde gestoppt – bitte ' +
      '„Erneut laden“ tippen. Bleibt es dabei, in Home Assistant ' +
      'prüfen, ob die Druckerkamera dort ein Bild zeigt.';
  }
  if (res && (res.errorKind === 'camera_500' ||
      Number(res.status) >= 500)) {
    return 'Home Assistant meldet einen internen Fehler (' +
      (Number(res.status) || 500) + ') bei der Druckerkamera ' +
      'des ' + name + '. Die Live-Ansicht („Live view“) ' +
      'liefert gerade kein Standbild – Standbild, Live-Stream ' +
      'und entity_picture wurden versucht. Bitte „Erneut ' +
      'laden“ tippen; bleibt es dabei, in Home Assistant ' +
      'prüfen, ob die Druckerkamera dort ein Bild zeigt, und ' +
      'ggf. die Anycubic-Integration neu laden. Eine andere ' +
      'Kamera (z. B. Küche) wird nicht automatisch genommen.';
  }
  var base = haErrorText(res || {}).full;
  return 'Kamera-Bild für den ' + name + ' konnte nicht ' +
    'geladen werden. ' + base + ' Bitte „Erneut laden“ tippen ' +
    'oder unten die Druckerkamera prüfen.';
}
function haLoadCamera(printerKey) {
  var key = haCameraPrinterKey(printerKey);
  var cam = haCameraStateFor(key);
  if (cam.loading) return;
  var choice = haCameraChoice(key);
  var entity = choice.entityId;
  var name = key === 'k3v2' ? 'Kobra 3 V2' : 'Kobra S1 Combo';
  if (!entity) {
    cam.loading = false;
    cam.error = choice.missingSelected
      ? 'Die für den ' + name + ' gewählte Kamera-Entität (' +
        choice.selected + ') gibt es in Home Assistant nicht ' +
        'mehr. Bitte unten eine andere auswählen – es wird ' +
        'keine fremde Kamera automatisch genommen.'
      : choice.ambiguous
        ? 'Mehrere Kameras passen zum ' + name + ' – bitte ' +
          'unten die richtige Druckerkamera auswählen. Es wird ' +
          'nichts geraten.'
        : 'Keine Kamera für den ' + name + ' in Home Assistant ' +
          'gefunden. Eine Küchen- oder Fremdkamera wird nicht ' +
          'automatisch genommen. Wenn der Drucker in Home ' +
          'Assistant eine Kamera hat, bitte unten auswählen ' +
          'oder die Verbindung testen.';
    haUpdateCameraDom(key);
    return;
  }
  cam.loading = true;
  cam.error = '';
  cam.entityId = entity;
  haState.cameraPrinter = key;
  haUpdateCameraDom(key);
  /* Fallback nur innerhalb desselben Druckers: z. B. Charlie
     Druck Cloud-Kamera (Live view/500) -> Mein Kobra 3 Kamera
     und umgekehrt. Nie Küche/anderer Drucker. */
  var camList = [entity];
  ((choice.candidates && choice.candidates.matching) || [])
    .slice().sort(function (a, b) {
      var score = function (c) {
        var s = String(c.state || '').toLowerCase() ===
          'unavailable' ? -10 : 10;
        if (/cloud/.test(haEntityText(c))) s -= 3;
        return s;
      };
      return score(b) - score(a);
    }).forEach(function (c) {
      if (camList.indexOf(c.entity_id) < 0) camList.push(c.entity_id);
    });
  var tryCamera = function (idx) {
  var currentEntity = camList[idx];
  cam.entityId = currentEntity;
  var entityPicture = haCameraEntityPicture(
    haState.discovered ? haState.discovered.cameras : [],
    currentEntity);
  haRequest('camera', { entityId: currentEntity,
    entityPicture: entityPicture }, function (res) {
    if (!(res.ok && res.dataUrl) && idx + 1 < camList.length) {
      tryCamera(idx + 1);
      return;
    }
    cam.loading = false;
    if (res.ok && res.dataUrl) {
      cam.dataUrl = res.dataUrl;
      cam.error = '';
      cam.updatedAt = Date.now();
      cam.fromCache = false;
      cam.source = res.source || 'standbild';
      haState.cameraDataUrl = res.dataUrl;
      haState.cameraError = '';
      haState.cameraUpdatedAt = cam.updatedAt;
      try {
        if (typeof store !== 'undefined' && store.set &&
            res.dataUrl.length < 1500000) {
          var cache = store.get('haCameraCache', {}) || {};
          cache[key] = { dataUrl: res.dataUrl,
            updatedAt: cam.updatedAt, entityId: currentEntity };
          store.set('haCameraCache', cache);
        }
      } catch (e) { /* Cache optional */ }
    } else {
      /* Letztes Bild bleibt mit Zeitstempel stehen. */
      cam.error = haCameraErrorText(res, key);
      haState.cameraError = cam.error;
    }
    haUpdateCameraDom(key);
  });
  };
  tryCamera(0);
}
function haCameraStampText(cam) {
  if (!cam || !cam.updatedAt) return '';
  return (cam.fromCache ? 'Letztes Bild (Cache) · ' : '') +
    (cam.source === 'live-stream' ? 'Live-Stream-Bild · '
      : cam.source === 'entity-picture'
        ? 'Bild über entity_picture · ' : '') +
    fmtUpdatedAt(cam.updatedAt, haSettings().cameraAuto ? 10 : 0) +
    ' · Tippen für Vollbild';
}
/* Kamera an Ort und Stelle aktualisieren (kein Scroll-Sprung). */
function haUpdateCameraDom(printerKey) {
  if (typeof document === 'undefined' || !document.getElementById) {
    return;
  }
  var keys = printerKey ? [haCameraPrinterKey(printerKey)]
    : ['s1', 'k3v2'];
  keys.forEach(function (key) {
    var cam = haCameraStateFor(key);
    var img = document.getElementById('ha-camera-img-' + key);
    var err = document.getElementById('ha-camera-error-' + key);
    var stamp = document.getElementById('ha-camera-stamp-' + key);
    var load = document.getElementById('ha-camera-load-' + key);
    if (img && cam.dataUrl) {
      img.src = cam.dataUrl;
      img.style.display = '';
    }
    if (err) {
      err.innerHTML = cam.loading
        ? '<p class="small-note">Kamera-Bild wird geladen … ' +
          '(Zeitlimit ' +
          Math.round((HA_REQUEST_TIMEOUTS_MS.camera || 12000) /
            1000) + ' Sekunden)</p>'
        : cam.error
          ? '<p class="status-error">' + esc(cam.error) + '</p>'
          : '';
    }
    if (stamp) stamp.textContent = haCameraStampText(cam);
    if (load) {
      load.disabled = !!cam.loading;
      load.textContent = cam.loading ? 'Lädt …'
        : cam.error ? 'Erneut laden'
        : 'Standbild laden / aktualisieren';
    }
  });
  var full = document.getElementById('ha-camera-full-img');
  var current = haCameraStateFor(haState.cameraPrinter || 's1');
  if (full && current.dataUrl) full.src = current.dataUrl;
}
function haOpenCameraFullscreen(printerKey) {
  var key = haCameraPrinterKey(printerKey);
  var cam = haCameraStateFor(key);
  if (!cam.dataUrl || typeof document === 'undefined') return;
  haState.cameraPrinter = key;
  haState.cameraDataUrl = cam.dataUrl;
  haCloseCameraFullscreen();
  var overlay = document.createElement('div');
  overlay.className = 'ha-camera-full';
  overlay.id = 'ha-camera-full';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Kamera-Vollbild');
  overlay.innerHTML = '<img id="ha-camera-full-img" ' +
    'alt="Kamera-Standbild aus Home Assistant (Vollbild)">' +
    '<button type="button" class="btn ha-camera-close" ' +
    'id="ha-camera-close">✕ Schließen</button>' +
    '<div class="ha-camera-full-note">Tippen oder ✕ schließt · ' +
    'Standbild, kein Live-Video</div>';
  document.body.appendChild(overlay);
  var fullImg = document.getElementById('ha-camera-full-img');
  if (fullImg) fullImg.src = cam.dataUrl;
  overlay.addEventListener('click', haCloseCameraFullscreen);
}
function haCloseCameraFullscreen() {
  var el = typeof document !== 'undefined' &&
    document.getElementById('ha-camera-full');
  if (el && el.parentNode) el.parentNode.removeChild(el);
  return !!el;
}
if (typeof window !== 'undefined') {
  window.__closeCameraFullscreen = haCloseCameraFullscreen;
}
function haCameraOptionsHtml(printerKey, choice) {
  var key = haCameraPrinterKey(printerKey);
  var name = key === 'k3v2' ? 'Kobra 3 V2' : 'Kobra S1 Combo';
  var cand = choice.candidates ||
    haCameraCandidates([], key);
  var opt = function (c, suffix) {
    var label = (c.attributes && c.attributes.friendly_name) ||
      c.entity_id;
    return '<option value="' + esc(c.entity_id) + '"' +
      (c.entity_id === choice.entityId ? ' selected' : '') + '>' +
      esc(label) + suffix + ' (' + esc(c.entity_id) + ')</option>';
  };
  var html = '<option value=""' +
    (!choice.entityId ? ' selected' : '') +
    '>– Druckerkamera automatisch erkennen –</option>';
  if (choice.missingSelected) {
    html += '<option value="" selected>– gewählte Kamera ' +
      'fehlt: ' + esc(choice.selected) + ' –</option>';
  }
  html += cand.matching.map(function (c) {
    return opt(c, ' · Druckerkamera ' + name);
  }).join('');
  html += cand.other.map(function (c) {
    return opt(c, ' · andere Kamera (nur bei ausdrücklicher ' +
      'Wahl)');
  }).join('');
  return html;
}
function haCameraSectionHtml(printerKey) {
  var key = haCameraPrinterKey(printerKey);
  var name = key === 'k3v2' ? 'Kobra 3 V2' : 'Kobra S1 Combo';
  var cam = haCameraStateFor(key);
  var choice = haCameraChoice(key);
  var cams = haState.discovered ? haState.discovered.cameras : [];
  var html = '<div class="field"><label for="ha-camera-select-' +
    key + '">Kamera für ' + esc(name) +
    ' (Auswahl wird für diesen Drucker gespeichert)</label>' +
    '<select id="ha-camera-select-' + key +
    '" data-ha-camera-select="' + key + '">' +
    haCameraOptionsHtml(key, choice) + '</select></div>';
  if (!cams.length) {
    html += '<p class="small-note">Noch keine Kamera-Entität ' +
      'gefunden. Verbindung testen – findet Home Assistant ' +
      'keine Druckerkamera, gibt es dort keine für den ' +
      esc(name) + '.</p>';
  } else if (choice.noneForPrinter) {
    html += '<p class="warn">Keine Kamera gehört eindeutig ' +
      'zum ' + esc(name) + '. Küchen-/Fremdkameras werden ' +
      'nicht automatisch genommen – bitte oben ausdrücklich ' +
      'auswählen, wenn eine davon die Druckerkamera ist.</p>';
  } else if (choice.ambiguous) {
    html += '<p class="warn">Mehrere Kameras passen zum ' +
      esc(name) + ' – bitte oben die richtige auswählen.</p>';
  }
  html += '<img class="ha-camera-img" id="ha-camera-img-' + key +
    '" data-ha-camera-img="' + key +
    '" alt="Kamera-Standbild ' + esc(name) +
    ' – Tippen für Vollbild"' +
    (cam.dataUrl ? ' src="' + cam.dataUrl + '"'
      : ' style="display:none"') + '>' +
    '<div class="updated" id="ha-camera-stamp-' + key + '">' +
    esc(haCameraStampText(cam)) + '</div>' +
    '<div id="ha-camera-error-' + key + '">' +
    (cam.loading
      ? '<p class="small-note">Kamera-Bild wird geladen …</p>'
      : cam.error
        ? '<p class="status-error">' + esc(cam.error) + '</p>'
        : '') + '</div>' +
    '<p class="small-note">Standbild über Home Assistant, ' +
    'alle 10 Sek. erneuert (kein Stream mit Token in der ' +
    'URL).</p>' +
    '<div class="actions"><button class="btn" ' +
    'id="ha-camera-load-' + key + '" data-ha-camera-load="' +
    key + '"' + (cam.loading ? ' disabled' : '') + '>' +
    (cam.loading ? 'Lädt …'
      : cam.error ? 'Erneut laden'
      : 'Standbild laden / aktualisieren') + '</button></div>';
  return html;
}
function haCameraHtml() {
  var html = '<section class="printer-card" id="ha-camera">' +
    '<h2>📷 Kamera je Drucker</h2>';
  if (!haConfigured()) {
    return html + '<p class="small-note">Erst Home Assistant ' +
      'verbinden, dann kann hier das Standbild der ' +
      'Druckerkamera erscheinen.</p></section>';
  }
  html += '<p class="small-note">Automatisch zählt nur die ' +
    'Kamera, die eindeutig zum Drucker gehört – keine ' +
    'Küchenkamera. Standbild über Home Assistant ' +
    '(/api/camera_proxy), alle 10 Sek. erneuert statt Stream ' +
    '(ein Stream bräuchte den Token in der URL). Tippen ' +
    'vergrößert auf Vollbild.</p>';
  PRINTERS.forEach(function (printer) {
    html += '<h3 class="ha-printer-name">' + esc(printer.name) +
      '</h3>' + haCameraSectionHtml(printer.key);
  });
  html += '<label class="gp-toggle"><input type="checkbox" ' +
    'id="ha-camera-auto"' +
    (haSettings().cameraAuto ? ' checked' : '') +
    '> Automatisch aktualisieren (alle 10 Sek., nur solange ' +
    'diese Ansicht offen ist)</label></section>';
  return html;
}
function bindHaCamera() {
  document.querySelectorAll('[data-ha-camera-load]')
    .forEach(function (btn) {
      btn.addEventListener('click', function () {
        haLoadCamera(btn.getAttribute('data-ha-camera-load'));
      });
    });
  document.querySelectorAll('[data-ha-camera-img]')
    .forEach(function (img) {
      img.addEventListener('click', function () {
        haOpenCameraFullscreen(
          img.getAttribute('data-ha-camera-img'));
      });
    });
  document.querySelectorAll('[data-ha-camera-select]')
    .forEach(function (select) {
      select.addEventListener('change', function () {
        var key = select.getAttribute('data-ha-camera-select');
        var settings = haSettings();
        settings.cameraByPrinter = settings.cameraByPrinter || {};
        if (select.value) {
          settings.cameraByPrinter[key] = select.value;
        } else {
          delete settings.cameraByPrinter[key];
        }
        saveHaSettings(settings);
        var cam = haCameraStateFor(key);
        cam.error = '';
        haLoadCamera(key);
      });
    });
  var auto = document.getElementById('ha-camera-auto');
  if (auto) auto.addEventListener('change', function () {
    var settings = haSettings();
    settings.cameraAuto = !!auto.checked;
    saveHaSettings(settings);
    haSyncCameraTimer();
    if (auto.checked) {
      haLoadCamera('s1');
      haLoadCamera('k3v2');
    }
  });
  haSyncCameraTimer();
  if (haSettings().cameraAuto && haConfigured()) {
    ['s1', 'k3v2'].forEach(function (key) {
      var cam = haCameraStateFor(key);
      if (haCameraEntity(key) && !cam.dataUrl && !cam.loading) {
        haLoadCamera(key);
      }
    });
  }
}
function haSyncCameraTimer() {
  if (haCameraTimer) { clearInterval(haCameraTimer); haCameraTimer = null; }
  var hash = (typeof location !== 'undefined' && location.hash) || '';
  if (!haSettings().cameraAuto || !haConfigured() ||
      (hash.indexOf('#/homeassistant') !== 0 &&
       hash.indexOf('#/printers') !== 0) ||
      typeof setInterval !== 'function') return;
  haCameraTimer = setInterval(function () {
    if (typeof document !== 'undefined' && document.hidden) return;
    var h = (typeof location !== 'undefined' && location.hash) || '';
    if (h.indexOf('#/homeassistant') === 0 ||
        h.indexOf('#/printers') === 0) {
      ['s1', 'k3v2'].forEach(function (key) {
        if (!haCameraStateFor(key).loading &&
            haCameraEntity(key)) haLoadCamera(key);
      });
    } else {
      clearInterval(haCameraTimer);
      haCameraTimer = null;
      haCloseCameraFullscreen();
    }
  }, 10000);
}

/* ---------- ACE-Anzeige + Übernahme in Filament-Verwaltung ---------- */
function haAceSectionInnerHtml(printerKey) {
  var ace = haState.ace[printerKey];
  if (!haConfigured()) return '';
  if (!ace || !ace.slots.length) {
    return '<p class="small-note">ACE: Home Assistant liefert für ' +
      'diesen Drucker keine Slot-Details (Material/Farbe/' +
      'Restmenge). Direkt aus der Anycubic Cloud geht das hier ' +
      'nicht ohne geheimes Anycubic-App-Passwort – Slot bitte ' +
      'manuell prüfen oder LAN als Alternative laden.</p>';
  }
  var rows = ace.slots.map(function (slot) {
    var color = slot.color && /^#[0-9a-fA-F]{6}$/.test(slot.color)
      ? '<span class="ace-color" style="background:' + slot.color +
        '"></span> ' : '';
    return '<div class="ha-ace-row' + (slot.active ? ' active' : '') +
      '"><span>' + color + '<strong>Slot ' + esc(slot.slot) +
      '</strong>' + (slot.active ? ' · aktiv' : '') + '</span>' +
      '<span>' + esc(slot.material || 'Material liefert HA nicht') +
      (slot.color ? ' · ' + esc(slot.color) : ' · Farbe liefert HA nicht') +
      (slot.remaining !== null && slot.remaining !== undefined
        ? ' · ' + esc(String(slot.remaining).replace('.', ',')) +
          ' % übrig'
        : ' · Restmenge liefert HA nicht') + '</span></div>';
  }).join('');
  return '<div class="ha-ace-list" aria-label="ACE-Slots aus Home ' +
    'Assistant">' + rows + '</div>' +
    '<div class="actions"><button class="btn" ' +
    'data-ha-ace-sync="' + printerKey + '">ACE-Slots in ' +
    'Filament-Verwaltung übernehmen …</button></div>' +
    '<p class="small-note">Übernahme nur nach Bestätigung im ' +
    'nächsten Schritt – bestehende Spulen werden nicht ungefragt ' +
    'überschrieben.</p>';
}
function askHaAceSync(printerKey) {
  var ace = haState.ace[printerKey];
  if (!ace || !ace.slots.length) {
    showInfo('ACE übernehmen', '<p>Home Assistant liefert für ' +
      'diesen Drucker keine ACE-Slot-Details, also gibt es nichts ' +
      'zu übernehmen.</p>');
    return;
  }
  var spools = typeof filamentSpools === 'function'
    ? filamentSpools() : [];
  var settings = haSettings();
  var proposal = haAceSyncProposal(ace.slots, spools,
    (settings.aceSpoolMap || {})[printerKey] || {});
  var lines = proposal.map(function (item) {
    return '<li><strong>Slot ' + esc(item.slot) + '</strong>' +
      (item.active ? ' (aktiv)' : '') + ': ' +
      esc(item.material || 'Material unbekannt') +
      (item.color ? ' ' + esc(item.color) : '') +
      (item.remaining !== null && item.remaining !== undefined
        ? ', ' + esc(String(item.remaining).replace('.', ',')) +
          ' % übrig' : '') + ' → ' + esc(item.action) +
      (item.changes.length
        ? '<br>' + item.changes.map(esc).join('<br>') : '') +
      (item.conflict
        ? '<br><span class="warn">Achtung: Die zugeordnete Spule ' +
          'hat ein anderes Material eingetragen. Übernehmen ' +
          'ändert es auf den HA-Wert.</span>' : '') + '</li>';
  }).join('');
  showConfirm({
    title: 'ACE-Slots übernehmen?',
    bodyHtml: '<p>Für <strong>' + esc(printerNameFor(printerKey)) +
      '</strong> aus Home Assistant:</p><ul class="check">' + lines +
      '</ul><p>Hersteller und Gesamtgewicht bestehender Spulen ' +
      'bleiben. Die Zuordnung Slot → Spule wird gemerkt. ' +
      'Restmengen sind Schätzungen aus der Prozentzahl.</p>',
    confirmLabel: 'Ja, übernehmen',
    cancelLabel: 'Abbrechen',
    onConfirm: function () {
      var result = haApplyAceSync(spools, proposal, function () {
        return typeof newId === 'function' ? newId('sp')
          : 'sp' + Date.now().toString(36) +
            Math.floor(Math.random() * 1e6).toString(36);
      });
      if (typeof saveFilamentSpools === 'function') {
        saveFilamentSpools(result.spools);
      }
      var fresh = haSettings();
      fresh.aceSpoolMap[printerKey] = result.slotToSpool;
      saveHaSettings(fresh);
      if ((location.hash || '').indexOf('#/filament') === 0 &&
          typeof renderFilament === 'function') {
        renderFilament();
      }
      showInfo('ACE übernommen', '<p>✓ ' + proposal.length +
        ' Slot(s) in die Filament-Verwaltung übernommen. ' +
        'Gesamtgewichte neuer Spulen bitte dort prüfen ' +
        '(1000 g angenommen).</p>');
    }
  });
}

/* ---------- Diagnose-Ansicht ---------- */
function haDiagnosticsHtml() {
  var diag = haDiagnosticList(haState.states || [], null,
    { via: haState.via, fallbackUsed: haState.fallbackUsed,
      checks: haState.checks }, haSettings().mapping);
  /* Upload+Start aus dem letzten Services-Abruf, falls vorhanden */
  if (haState.found && (haState.found.printSave ||
      haState.found.printNoSave)) {
    var svc = haState.found.printSave || haState.found.printNoSave;
    diag.uploadStart = { found: true,
      label: svc.domain + '.' + svc.service };
  }
  var entityRow = function (e) {
    return '<div class="ha-diag-row"><div><strong>' + esc(e.name) +
      '</strong> <span class="meta">' + esc(e.entityId) + '</span>' +
      '</div><div class="meta">Rolle: ' + esc(e.roleLabel) +
      (e.printer ? ' · Drucker: ' +
        esc(printerNameFor(e.printer)) : ' · Drucker: unklar') +
      ' · Zustand: ' + esc(e.state || '–') +
      (e.attrRoles && e.attrRoles.length
        ? ' · Attribut-Werte: ' + esc(e.attrRoles.join(', '))
        : '') + '</div>' +
      (e.attrs.length
        ? '<div class="meta">' + e.attrs.map(function (a) {
            return esc(a.key) + ': ' + esc(a.value);
          }).join(' · ') + '</div>' : '') + '</div>';
  };
  var input = haDiagnosisInput();
  var counts = input.counts || {};
  var summaryRows = [
    ['Adresse zuhause', input.localUrl || '–'],
    ['Adresse fern', input.remoteUrl || '–'],
    ['Home Assistant erreichbar', haYesNoUnknown(input.reachable)],
    ['HTTP', haHttpText(input.httpStatus)],
    ['Zeitlimit Status', Math.round(HA_STATUS_TIMEOUT_MS / 1000) +
      ' Sekunden'],
    ['Entitäten gesamt / Anycubic / Kameras',
      (counts.total == null ? 'unbekannt' : counts.total) + ' / ' +
      (counts.anycubic == null ? 'unbekannt' : counts.anycubic) +
      ' / ' + (counts.cameras == null ? 'unbekannt' : counts.cameras)],
    ['Letzter Versuch', haDiagTime(input.lastAttemptAt)],
    ['Letzter Erfolg', haDiagTime(input.lastSuccessAt)]
  ];
  if (input.missingPrinters.length) {
    summaryRows.push(['Keine passende Status-Entität',
      input.missingPrinters.join(', ') +
      ' – Zuordnung unten prüfen oder erneut laden']);
  }
  PRINTERS.forEach(function (pr) {
    var roles = input.rolesByPrinter[pr.key] || {};
    var names = Object.keys(roles).filter(function (r) {
      return roles[r];
    }).map(function (r) { return r + ': ' + roles[r]; });
    summaryRows.push(['Rollen ' + pr.name,
      names.length ? names.join(' · ') : 'keine erkannt/zugeordnet']);
  });
  if (input.uncertain.length) {
    summaryRows.push(['Unsichere Entitäten',
      input.uncertain.join(', ')]);
  }
  var html = '<details class="slice-group ha-diag" id="ha-diag"' +
    (haState.diagOpen ? ' open' : '') + '>' +
    '<summary>Was Home Assistant liefert (Diagnose)</summary>' +
    summaryRows.map(function (row) {
      return '<div class="ha-diag-row"><strong>' + esc(row[0]) +
        ':</strong> ' + esc(row[1]) + '</div>';
    }).join('') +
    '<div class="field"><label for="ha-diag-text">Diagnose kopieren ' +
    '(ohne Token/Secrets)</label>' +
    '<textarea id="ha-diag-text" readonly rows="10">' +
    esc(haDiagnosisText(input)) + '</textarea></div>' +
    '<div class="actions">' +
    '<button class="btn" data-ha-copy-diag>Diagnose kopieren</button>' +
    '<button class="btn" data-ha-diag-test>Verbindung prüfen</button>' +
    '<button class="btn" data-ha-retry>Erneut laden</button></div>';
  if (!haState.states) {
    html += '<p class="small-note">Noch keine Entitäten geladen. ' +
      '„Verbindung prüfen“ sagt, ob Home Assistant erreichbar ist, ' +
      'der Token stimmt und wie viele Entitäten gefunden wurden.</p>';
  } else {
    html += '<p class="small-note" id="ha-via-box">' +
      esc(diag.viaText || 'Verbindungsweg (zuhause/fern) meldet ' +
        'die App erst nach dem nächsten Abruf.') + '</p>';
    if (diag.checks.length) {
      html += '<h3 class="ha-diag-title">Verbindungstest</h3>' +
        diag.checks.map(function (c) {
          return '<div class="ha-diag-row">' + (c.ok ? '✓ ' : '✗ ') +
            '<strong>' + esc(c.label) + '</strong>' +
            (c.detail ? '<div class="meta">' + esc(c.detail) +
              '</div>' : '') + '</div>';
        }).join('');
    }
    html += '<h3 class="ha-diag-title">Kandidaten je Drucker/' +
      'Rolle</h3>' +
      (diag.candidateLines && diag.candidateLines.length
        ? diag.candidateLines.map(function (line) {
            return '<div class="ha-diag-row">' + esc(line) +
              '</div>';
          }).join('')
        : '<p class="small-note">Keine Kandidaten gefunden.</p>');
    html += '<h3 class="ha-diag-title">Anycubic-Entitäten (' +
      diag.entities.length + ')</h3>' +
      (diag.entities.length
        ? diag.entities.map(entityRow).join('')
        : '<p class="small-note">Keine Anycubic-Entitäten ' +
          'gefunden – Integration in Home Assistant prüfen.</p>');
    html += '<h3 class="ha-diag-title">Kamera-Entitäten (' +
      diag.cameras.length + ')</h3>' +
      (diag.cameras.length
        ? diag.cameras.map(entityRow).join('')
        : '<p class="small-note">Keine Kamera-Entität – Home ' +
          'Assistant liefert keine Kamera für diese Drucker.</p>');
    html += '<h3 class="ha-diag-title">Upload+Start-Aktion</h3>' +
      '<p class="small-note">' + (diag.uploadStart.found
        ? '✓ Gefunden: ' + esc(diag.uploadStart.label)
        : '✗ Nicht gefunden (oder noch nicht geprüft – ' +
          '„Verbindung testen“ lädt die Aktionen). Ohne sie geht ' +
          'Status/Steuerung, Start dann über „Über Cloud ' +
          'drucken“.') + '</p>';
    if (diag.uncertain.length) {
      html += '<p class="small-note">Unsichere Zuordnung bei ' +
        diag.uncertain.length + ' Entität(en): ' +
        esc(diag.uncertain.join(', ')) +
        ' – bitte unten bei den Druckern korrigieren.</p>';
    }
    html += '<p class="small-note">Tokens werden hier nie ' +
      'angezeigt.</p>';
  }
  return html + '</details>';
}
function haEnsureServices() {
  if (!haConfigured() || haState.found || haState.servicesLoading) {
    return;
  }
  haState.servicesLoading = true;
  haRequest('services', {}, function (res) {
    haState.servicesLoading = false;
    if (res.ok && Array.isArray(res.body)) {
      haState.services = res.body;
      haState.found = haFindServices(res.body);
      var hash = (typeof location !== 'undefined' &&
        location.hash) || '';
      if (hash.indexOf('#/homeassistant') === 0) haRerenderCurrent();
    }
  });
}
function haCopyDiagnosis() {
  var text = haDiagnosisText(haDiagnosisInput());
  var box = document.getElementById('ha-diag-text');
  if (box) box.value = text;
  var done = function () {
    if (typeof showInfo === 'function') {
      showInfo('Diagnose kopiert',
        '<p>Die Diagnose ist in der Zwischenablage – ohne ' +
        'Token/Secrets. Du kannst sie in eine Nachricht einfügen.</p>');
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () {
      if (box) { box.focus(); box.select(); }
    });
  } else if (box) {
    box.focus(); box.select();
    try { document.execCommand('copy'); done(); } catch (e) { }
  }
}
function bindHaActionButtons(root) {
  var scope = root || document;
  if (!scope.querySelectorAll) return;
  scope.querySelectorAll('[data-ha-retry]').forEach(function (el) {
    if (el.__haBound) return; el.__haBound = true;
    el.addEventListener('click', function (ev) {
      ev.stopPropagation();
      haState.overviewTried = true;
      haRefreshStatus(true);
      haUpdateStatusDom();
    });
  });
  scope.querySelectorAll('[data-ha-diagnose]').forEach(function (el) {
    if (el.__haBound) return; el.__haBound = true;
    el.addEventListener('click', function (ev) {
      ev.stopPropagation();
      haState.diagOpen = true;
      haState.pendingDiagTest =
        el.getAttribute('data-ha-diagnose') === 'test';
      location.hash = '#/einstellungen/diagnose';
    });
  });
  scope.querySelectorAll('[data-ha-copy-diag]').forEach(function (el) {
    if (el.__haBound) return; el.__haBound = true;
    el.addEventListener('click', function (ev) {
      ev.stopPropagation(); haCopyDiagnosis();
    });
  });
  scope.querySelectorAll('[data-ha-diag-test]').forEach(function (el) {
    if (el.__haBound) return; el.__haBound = true;
    el.addEventListener('click', function (ev) {
      ev.stopPropagation(); doHaTest();
    });
  });
  scope.querySelectorAll('[data-ha-mapping]').forEach(function (el) {
    if (el.__haBound) return; el.__haBound = true;
    el.addEventListener('click', function (ev) {
      ev.stopPropagation();
      haState.diagOpen = true;
      location.hash = '#/einstellungen/diagnose';
    });
  });
}
function bindHaDiagnostics() {
  var diag = document.getElementById('ha-diag');
  if (diag) diag.addEventListener('toggle', function () {
    haState.diagOpen = !!diag.open;
  });
  bindHaActionButtons(document);
}

/* ---------- Übersichtskarte „Drucker auf einen Blick“ ---------- */
function haStatusBits(status) {
  status = haSanitizeStatus(status);
  var label = status.stateLabel || 'Unbekannt';
  if (!status.online && status.state !== 'offline') {
    label += ' (offline)';
  }
  var bits = [label];
  if (status.progress !== null && status.progress !== undefined &&
      haProgressUsable(status.state)) {
    bits.push(Math.round(status.progress) + ' %');
  }
  if (haProgressUsable(status.state) &&
      fmtRemaining(status.remainingSec)) {
    bits.push(fmtRemaining(status.remainingSec));
  }
  if (haProgressUsable(status.state) && status.etaTs &&
      fmtEtaClock(status.etaTs)) {
    bits.push('fertig ca. ' + fmtEtaClock(status.etaTs));
  }
  bits.push('Düse ' + fmtTemp(status.nozzle) +
    ' · Bett ' + fmtTemp(status.bed) +
    ' · Kammer ' + fmtTemp(status.chamber));
  if (status.fileName) bits.push(status.fileName);
  return bits;
}
function haOverviewInnerHtml() {
  haLoadStatusCache();
  var html = '<div class="section-head"><h2>Drucker auf einen ' +
    'Blick</h2></div>';
  var missing = haMissingPrinters();
  if (haState.error) {
    html += '<article class="card ha-overview-card"><span class="body">' +
      '<span class="title-row"><span class="title">Home Assistant: ' +
      'Status nicht geladen</span></span>' +
      '<span class="meta">' + esc(haState.error) + '</span>' +
      '<span class="actions">' +
      '<button class="btn" data-ha-retry>Erneut versuchen</button>' +
      '<button class="btn" data-ha-diagnose="test">Verbindung ' +
      'prüfen / Diagnose</button></span></span></article>';
  } else if (missing.length) {
    /* HA hat geantwortet (states geladen), aber haParseStatus fand
       keine status/printing/progress-Entität. Das ist KEIN Laden. */
    var counts = haState.entityCounts || {};
    html += '<article class="card ha-overview-card"><span class="body">' +
      '<span class="title-row"><span class="title">Home Assistant ' +
      'erreichbar, aber kein Drucker-Status gefunden</span></span>' +
      '<span class="meta">Für ' +
      esc(missing.map(function (pr) { return pr.name; }).join(', ')) +
      ' wurde keine passende Drucker-Status-Entität gefunden oder ' +
      'zugeordnet. Entitäten gesamt: ' +
      (counts.total == null ? 'unbekannt' : counts.total) +
      ', Anycubic: ' +
      (counts.anycubic == null ? 'unbekannt' : counts.anycubic) +
      ', Kameras: ' +
      (counts.cameras == null ? 'unbekannt' : counts.cameras) +
      '. Bitte Zuordnung prüfen – die Bibliothek geht trotzdem.</span>' +
      '<span class="actions">' +
      '<button class="btn" data-ha-retry>Erneut laden</button>' +
      '<button class="btn" data-ha-mapping>Zuordnung prüfen</button>' +
      '<button class="btn" data-ha-diagnose="open">Diagnose</button>' +
      '</span></span></article>';
  }
  PRINTERS.forEach(function (printer) {
    var status = haState.status[printer.key];
    var cached = !status && haState.cachedStatus
      ? haState.cachedStatus[printer.key] : null;
    html += '<article class="card ha-overview-card" ' +
      'data-ha-overview="' + printer.key + '"><span class="body">' +
      '<span class="title-row"><span class="title">' +
      esc(printer.name) + '</span></span>';
    if (status) {
      html += '<span class="meta">' +
        haStatusBits(status).map(esc).join(' · ') + '</span>';
    } else if (cached) {
      html += '<span class="meta">' +
        haStatusBits(cached).map(esc).join(' · ') +
        '<br>Letzter bekannter Stand von ' +
        esc(haDiagTime(haState.cachedAt)) +
        ' (nicht aktuell).</span>';
    } else if (haState.states) {
      html += '<span class="meta">Keine passende Status-Entität ' +
        'gefunden/zugeordnet – siehe Diagnose.</span>';
    } else if (haState.error) {
      html += '<span class="meta">Status nicht geladen – siehe ' +
        'Meldung oben.</span>';
    } else if (haState.loading) {
      html += '<span class="meta">Status wird über Home Assistant ' +
        'geladen … (Zeitlimit ' +
        Math.round(HA_STATUS_TIMEOUT_MS / 1000) +
        ' Sekunden)</span>';
    } else {
      html += '<span class="meta">Noch kein Status geladen.</span>' +
        '<span class="actions"><button class="btn" data-ha-retry>' +
        'Status laden</button></span>';
    }
    html += '</span></article>';
  });
  if (haState.updatedAt) {
    html += '<div class="updated">' +
      esc(fmtUpdatedAt(haState.updatedAt, 0)) + '</div>';
  } else if (haState.cachedAt) {
    html += '<div class="updated">Letzter bekannter Stand: ' +
      esc(haDiagTime(haState.cachedAt)) + '</div>';
  }
  return html;
}
function haOverviewHtml() {
  if (typeof haConfigured !== 'function' || !haConfigured()) return '';
  return '<section id="ha-overview" aria-label="Drucker auf einen ' +
    'Blick">' + haOverviewInnerHtml() + '</section>';
}
function bindHaOverview() {
  if (typeof document === 'undefined' || !document.querySelectorAll) {
    return;
  }
  bindHaActionButtons(document);
  document.querySelectorAll('[data-ha-overview]').forEach(
    function (el) {
      if (el.__haCardBound) return; el.__haCardBound = true;
      el.addEventListener('click', function (ev) {
        if (ev.target && ev.target.closest &&
            ev.target.closest('button')) return;
        location.hash = '#/printers';
      });
    });
  /* Nur einmal laden – bei Fehler nicht in Schleife erneut fragen */
  if (haConfigured() && !haState.states && !haState.loading &&
      !haState.overviewTried && !haState.error) {
    haState.overviewTried = true;
    haRefreshStatus(true);
    /* Ladeanzeige sofort zeigen (mit Zeitlimit-Hinweis) */
    var overview = document.getElementById('ha-overview');
    if (overview) {
      overview.innerHTML = haOverviewInnerHtml();
      bindHaActionButtons(document);
    }
  }
}
function bindHaDynamicButtons() {
  if (typeof document === 'undefined' || !document.querySelectorAll) {
    return;
  }
  document.querySelectorAll('[data-ha-control]').forEach(
    function (el) {
      if (el.__haBound) return;
      el.__haBound = true;
      el.addEventListener('click', function () {
        askHaControl(el.getAttribute('data-printer'),
          el.getAttribute('data-ha-control'));
      });
    });
  document.querySelectorAll('[data-ha-ace-sync]').forEach(
    function (el) {
      if (el.__haBound) return;
      el.__haBound = true;
      el.addEventListener('click', function () {
        askHaAceSync(el.getAttribute('data-ha-ace-sync'));
      });
    });
}

/* ---------- Verlauf-Schnellstart (UI) ---------- */
function haHistoryQuickStartUi(entryId) {
  var entries = typeof printHistory === 'function' ? printHistory() : [];
  var entry = entries.filter(function (e) {
    return e.id === entryId;
  })[0];
  if (!entry) return;
  var gcodeExists = false;
  if (entry.gcodePath && window.Android && Android.gcodeFileSize) {
    try { gcodeExists = Android.gcodeFileSize(entry.gcodePath) > 0; }
    catch (e) { gcodeExists = false; }
  }
  var quick = haHistoryQuickStart(entry, {
    myFiles: typeof myFiles === 'function' ? myFiles() : [],
    archiveEntries: typeof allEntries === 'function'
      ? allEntries() : [],
    gcodeExists: gcodeExists
  });
  if (!quick.available) {
    showInfo('Schnellstart geht nicht',
      '<p>' + esc(quick.reason) + '</p>');
    return;
  }
  var last = haSettings().last || {};
  var printerKey = entry.printerKey ||
    haPrinterKeyFromName(entry.printer, last);
  var material = entry.material || last.material || 'PETG';
  var aceSlot = entry.aceSlot || last.aceSlot || '1';
  haRememberChoice(printerKey,
    String(aceSlot).split(',')[0], material);
  if (quick.kind === 'gcode') {
    var gcode = {
      gcodePath: quick.gcodePath ||
        ('imports/' + quick.internalName),
      gcodeName: entry.fileName,
      gcodeSize: quick.size || entry.gcodeSize || 0,
      print_time_s: entry.estTimeSec || null,
      filament_g: entry.filamentG || null
    };
    /* startHaFlow: erst Upload-Bestätigung, dann eine
       Start-Bestätigung vor dem Start. */
    startHaFlow(gcode, { printer: printerKey, material: material,
      aceSlot: String(aceSlot).split(',')[0] });
    return;
  }
  showConfirm({
    title: 'Erneut slicen?',
    bodyHtml: '<p><strong>' + esc(quick.modelName) + '</strong> ' +
      'wird im Slicer geöffnet (Drucker ' +
      esc(printerNameFor(printerKey)) + ', ' + esc(material) +
      ', ACE-Slot ' + esc(String(aceSlot).split(',')[0]) +
      ' vorbelegt).</p><p>Es startet noch nichts. Vor einem ' +
      'späteren Druckstart kommt eine Bestätigung: Bett frei, ' +
      'richtiger Drucker, Filament passt, erste Schicht ' +
      'beobachten – ein Knopf „Druck starten“.</p>',
    confirmLabel: 'Zum Slicer',
    cancelLabel: 'Abbrechen',
    onConfirm: function () {
      location.hash = quick.kind === 'slice-my'
        ? '#/s/my/' + quick.fileId
        : '#/s/' + quick.projectId + '/' + quick.index;
    }
  });
}

/* ---------- Benachrichtigungs-Einstellungen ---------- */

function haNotifyHtml() {
  var settings = haSettings();
  var allowed = haConfig().notificationsAllowed;
  return '<section class="printer-card"><h2>🔔 Meldungen</h2>' +
    '<p class="small-note">Meldung aufs Handy, wenn ein Druck ' +
    '<strong>fertig, pausiert oder fehlgeschlagen</strong> ist ' +
    '(Status über Home Assistant, bei LAN-Drucken über LAN).</p>' +
    '<label class="gp-toggle"><input type="checkbox" id="ha-notify-on"' +
    (settings.notify.enabled ? ' checked' : '') + '> Meldungen ' +
    'einschalten</label>' +
    (settings.notify.enabled && !allowed
      ? '<p class="status-error">Android hat die Berechtigung für ' +
        'Meldungen noch nicht erteilt. Schalte die Meldungen aus und ' +
        'wieder ein, dann fragt Android erneut – oder erlaube sie in ' +
        'den Handy-Einstellungen unter Apps → DruckWerk → ' +
        'Benachrichtigungen.</p>' : '') +
    ['fertig', 'pausiert', 'fehler'].map(function (ev) {
      var labels = { fertig: 'Meldung bei fertig',
        pausiert: 'Meldung bei pausiert',
        fehler: 'Meldung bei Fehler / abgebrochen' };
      return '<label class="gp-toggle"><input type="checkbox" ' +
        'data-ha-notify-event="' + ev + '"' +
        (settings.notify.events[ev] !== false ? ' checked' : '') +
        (settings.notify.enabled ? '' : ' disabled') + '> ' +
        labels[ev] + '</label>';
    }).join('') +
    '<label class="gp-toggle"><input type="checkbox" ' +
    'id="ha-notify-bg"' +
    (settings.notify.background ? ' checked' : '') +
    (settings.notify.enabled ? '' : ' disabled') + '> Auch im ' +
    'Hintergrund prüfen (nur Home Assistant, nur während eines ' +
    'laufenden Drucks)</label>' +
    '<p class="small-note"><strong>Ehrlich:</strong> Solange die App ' +
    'offen ist, prüft sie den Status jede Minute. Ist die App zu, ' +
    'geht das nur mit dem Hintergrund-Check – und Android erlaubt ' +
    'den frühestens <strong>alle 15 Minuten</strong>, die Meldung ' +
    'kann also bis zu 15 Minuten nach Druckende kommen. Er läuft ' +
    'nur, wenn du ihn hier einschaltest und ein Druck läuft, und ' +
    'endet nach dem Druck von selbst (nach einem Handy-Neustart ' +
    'startet er nicht neu). LAN-Drucke meldet die App nur bei ' +
    'geöffneter App.</p>' +
    '<div class="actions"><button class="btn" id="ha-notify-stop">' +
    'Hintergrund-Check jetzt stoppen</button></div></section>';
}
function bindHaNotify() {
  var on = document.getElementById('ha-notify-on');
  if (on) on.addEventListener('change', function () {
    var settings = haSettings();
    settings.notify.enabled = !!on.checked;
    saveHaSettings(settings);
    if (on.checked && window.Android &&
        Android.requestNotificationPermission) {
      /* Berechtigung nur jetzt anfragen, auf des Nutzers Einschalten. */
      Android.requestNotificationPermission();
    }
    haSyncBackgroundWatch();
    haRerenderCurrent();
  });
  app.querySelectorAll('[data-ha-notify-event]').forEach(
    function (el) {
      el.addEventListener('change', function () {
        var settings = haSettings();
        settings.notify.events[el.getAttribute(
          'data-ha-notify-event')] = !!el.checked;
        saveHaSettings(settings);
        haSyncBackgroundWatch();
      });
    });
  var bg = document.getElementById('ha-notify-bg');
  if (bg) bg.addEventListener('change', function () {
    var settings = haSettings();
    settings.notify.background = !!bg.checked;
    saveHaSettings(settings);
    haSyncBackgroundWatch();
    haRerenderCurrent();
  });
  var stop = document.getElementById('ha-notify-stop');
  if (stop) stop.addEventListener('click', function () {
    var settings = haSettings();
    settings.notify.background = false;
    saveHaSettings(settings);
    haSyncBackgroundWatch();
    showInfo('Hintergrund-Check', '<p>Gestoppt. Meldungen kommen ' +
      'jetzt nur noch, solange die App offen ist.</p>');
    haRerenderCurrent();
  });
}
if (typeof window !== 'undefined') {
  window.__notificationPermission = function (granted) {
    if (!granted) {
      showInfo('Meldungen', '<p>Android hat keine Berechtigung für ' +
        'Meldungen erteilt. Du kannst sie in den Handy-Einstellungen ' +
        'unter Apps → DruckWerk → Benachrichtigungen erlauben.</p>');
    }
    haRerenderCurrent();
  };
}

/* ---------- Drucker-Tab: HA-Bereich ---------- */


/* ---------- Geführter HA-Testdruck (UI) ---------- */
var haTestState = { fileId: '', connectionOk: false,
  started: false, guidedTest: false };
function haTestCurrentState() {
  var cfg = haConfig();
  var settings = haSettings();
  var printer = settings.last.printer || 's1';
  var status = haState.status[printer];
  var candidates = haTestGcodeCandidates(
    typeof myFiles === 'function' ? myFiles() : [], 20);
  var file = candidates.filter(function (f) {
    return f.id === haTestState.fileId;
  })[0] || candidates[0] || null;
  return {
    configured: !!cfg.configured,
    connectionOk: !!haTestState.connectionOk,
    fileName: file ? file.name : '',
    file: file,
    printer: printer,
    printerState: status ? status.state : '',
    uploaded: !!(haSendState && haSendState.fileId && file &&
      haSendState.cfg && haSendState.cfg.printer === printer &&
      haSendState.gcode &&
      haSendState.gcode.gcodeName === file.name),
    started: haTestState.started
  };
}
/* Testdrucke prominent: Bibliothek, Modell erstellen und
   Slicen-Menue unten zeigen dieselbe Karte. XYZ-Wuerfel ist
   das Testmodell; Start bleibt gefuehrt: slicen -> Upload
   getrennt bestaetigen -> eine Bestaetigung -> Druck starten. */
function haTestModelProject() {
  if (typeof DATA === 'undefined' || !DATA.projects) return null;
  return DATA.projects.filter(function (p) {
    return p.id === 'testmodelle';
  })[0] || null;
}
function haXyzTestRoute() {
  var p = haTestModelProject();
  if (!p) return '#/testdrucke';
  var i = 0;
  p.files.forEach(function (f, idx) {
    if (/xyz/i.test(f.name)) i = idx;
  });
  return '#/s/' + p.id + '/' + i;
}
function xyzTestCardHtml(context) {
  var p = haTestModelProject();
  var count = p ? p.files.length : 12;
  return '<section class="printer-card test-print-card">' +
    '<h2>🧪 Testdrucke · XYZ-Würfel</h2>' +
    '<p class="small-note">XYZ-Würfel 20 × 20 × 20 mm und ' +
    count + ' Kalibrier-/Testmodelle (Testboot, Temperaturturm, ' +
    'Brücken, Überhang …). Suche findet sie auch mit „Test“ ' +
    'oder „XYZ“. Geführt: slicen, dann Upload und Start über ' +
    'Home Assistant getrennt bestätigen, dann eine Bestätigung ' +
    '(Bett frei, richtiger Drucker, Filament passt, erste ' +
    'Schicht beobachten) und „Druck starten“ – nichts startet ' +
    'von allein.</p>' +
    '<div class="actions">' +
    '<button class="btn primary" data-testdruck-xyz="1">' +
    '🧪 XYZ-Würfel-Testdruck (geführt)</button>' +
    '<button class="btn" data-nav="#/testdrucke">' +
    'Alle Testdrucke</button>' +
    (context === 'generator'
      ? '<button class="btn" data-testdruck-gen="1">' +
        'XYZ-Würfel erstellen (Maße)</button>'
      : '<button class="btn" data-nav="#/p/testmodelle">' +
        'Testmodelle-Ordner</button>') +
    '</div></section>';
}
function startTestPrintRoute(route) {
  haTestState.guidedTest = true;
  haTestState.started = false;
  haTestState.fileId = '';
  location.hash = route || haXyzTestRoute();
}
function bindTestPrintCards(rootEl) {
  var scope = rootEl || document;
  scope.querySelectorAll('[data-testdruck-xyz]').forEach(
    function (btn) {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', function () {
        startTestPrintRoute(haXyzTestRoute());
      });
    });
  scope.querySelectorAll('[data-testdruck-open]').forEach(
    function (btn) {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', function () {
        startTestPrintRoute(btn.getAttribute(
          'data-testdruck-open'));
      });
    });
  scope.querySelectorAll('[data-testdruck-gen]').forEach(
    function (btn) {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', function () {
        location.hash = '#/generator/test-xyz';
      });
    });
}
function haTestPrintHtml() {
  var st = haTestCurrentState();
  var settings = haSettings();
  var material = settings.last.material || 'PETG';
  var slot = settings.last.aceSlot || '1';
  var candidates = haTestGcodeCandidates(
    typeof myFiles === 'function' ? myFiles() : [], 20);
  var blockers = haTestPrintBlockers(st);
  var steps = haTestPrintSteps(st).map(function (step, i) {
    return '<li>' + (step.done ? '✓ ' : (i + 1) + '. ') +
      esc(step.label) + '</li>';
  }).join('');
  var printerOptions = PRINTERS.filter(function (printer) {
    return printer.key === 's1' || printer.key === 'k3v2';
  }).map(function (printer) {
    return '<option value="' + printer.key + '"' +
      (printer.key === st.printer ? ' selected' : '') + '>' +
      esc(printer.name) + '</option>';
  }).join('');
  var materialOptions = ['PETG', 'PLA', 'ABS', 'TPU'].map(
    function (m) {
      return '<option value="' + m + '"' +
        (m === material ? ' selected' : '') + '>' + m + '</option>';
    }).join('');
  var slotOptions = ['1', '2', '3', '4', 'extern'].map(function (v) {
    return '<option value="' + v + '"' +
      (v === String(slot) ? ' selected' : '') + '>' +
      (v === 'extern' ? 'Externe Spule' : 'ACE-Slot ' + v) +
      '</option>';
  }).join('');
  var fileOptions = candidates.length ? candidates.map(function (f) {
    return '<option value="' + esc(f.id) + '"' +
      (st.file && f.id === st.file.id ? ' selected' : '') + '>' +
      esc(f.name) + ' (' +
      (typeof fmtSize === 'function' ? fmtSize(f.size) : f.size) +
      ')</option>';
  }).join('') : '<option value="">Kein G-Code vorhanden – erst ' +
    'kleines Testmodell slicen</option>';
  var uploadBlockers = blockers.filter(function (b) {
    return b.indexOf('hochgeladen') < 0;
  });
  return '<section class="printer-card" id="ha-test-print">' +
    '<h2>🧪 Testdruck über Home Assistant (geführt)</h2>' +
    '<p class="small-note">Testmodell: <strong>XYZ-Würfel ' +
    '20 × 20 × 20 mm</strong>. Hier startet nichts von allein: ' +
    'Upload und Druckstart sind strikt getrennt. Vor dem Start ' +
    'eine Bestätigung: Bett frei, richtiger Drucker, Filament ' +
    'passt, erste Schicht beobachten – ein Knopf „Druck ' +
    'starten“. Kein Auto-Start, kein automatischer Neustart.</p>' +
    '<ol class="check">' + steps + '</ol>' +
    '<div class="actions"><button class="btn" id="ha-test-check">' +
    '1. Verbindung prüfen</button>' +
    '<button class="btn primary" data-testdruck-xyz="1">' +
    '🧪 XYZ-Würfel slicen (Testdruck)</button>' +
    '<button class="btn" data-nav="#/testdrucke">' +
    'Alle Testdrucke</button></div>' +
    '<div class="field"><label for="ha-test-printer">Drucker</label>' +
    '<select id="ha-test-printer">' + printerOptions + '</select></div>' +
    '<div class="field"><label for="ha-test-material">Material ' +
    '(wie gesliced)</label><select id="ha-test-material">' +
    materialOptions + '</select></div>' +
    '<div class="field"><label for="ha-test-slot">ACE-Slot</label>' +
    '<select id="ha-test-slot">' + slotOptions + '</select></div>' +
    '<div class="field"><label for="ha-test-file">2. Test-G-Code ' +
    '(kleinste zuerst)</label><select id="ha-test-file">' +
    fileOptions + '</select></div>' +
    '<div class="actions"><button class="btn primary" ' +
    'id="ha-test-upload"' +
    (uploadBlockers.length ? ' disabled' : '') +
    '>3. Nur hochladen (startet nichts) …</button></div>' +
    (uploadBlockers.length
      ? '<p class="warn">Noch offen: ' +
        esc(uploadBlockers.join(' ')) + '</p>' : '') +
    '<p class="small-note">4. Nach dem Upload erscheint unten der ' +
    'Start-Knopf. Antippen zeigt eine Bestätigung (Bett frei, ' +
    'richtiger Drucker, Filament passt, erste Schicht ' +
    'beobachten) – „Druck starten“ startet. 5. Danach erste ' +
    'Schicht beobachten: Status und Pause/Abbrechen stehen bei ' +
    'den Druckern, Kamera weiter unten in der ' +
    'Home-Assistant-Ansicht.</p>' +
    (st.started
      ? '<p class="send-status ok">✓ Testdruck gestartet – erste ' +
        'Schicht jetzt beobachten. Bei Problemen Pause/Abbrechen ' +
        'oben bei den Druckern.</p>' : '') +
    '<div class="send-box" id="send-box"></div></section>';
}
function bindHaTestPrint(rerender) {
  bindTestPrintCards(document);
  var check = document.getElementById('ha-test-check');
  if (check) check.addEventListener('click', function () {
    haTestState.guidedTest = true;
    doHaTest();
  });
  ['ha-test-printer', 'ha-test-material', 'ha-test-slot',
   'ha-test-file'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', function () {
      var printer = document.getElementById('ha-test-printer');
      var material = document.getElementById('ha-test-material');
      var slot = document.getElementById('ha-test-slot');
      var file = document.getElementById('ha-test-file');
      if (file) haTestState.fileId = file.value;
      haTestState.started = false;
      haRememberChoice(printer ? printer.value : 's1',
        slot ? slot.value : '1',
        material ? material.value : 'PETG');
      if (rerender) rerender();
    });
  });
  var upload = document.getElementById('ha-test-upload');
  if (upload) upload.addEventListener('click', function () {
    var st = haTestCurrentState();
    if (!st.file) return;
    haTestState.guidedTest = true;
    haTestState.started = false;
    var materialEl = document.getElementById('ha-test-material');
    var slotEl = document.getElementById('ha-test-slot');
    /* startHaFlow bestätigt erst den Upload, danach kommt der
       getrennte Start mit einer Bestätigung (askHaStart). */
    startHaFlow({
      gcodePath: 'imports/' + st.file.internalName,
      gcodeName: st.file.name,
      gcodeSize: st.file.size || 0,
      print_time_s: null, filament_g: null
    }, {
      printer: st.printer,
      material: materialEl ? materialEl.value : 'PETG',
      aceSlot: slotEl ? slotEl.value : '1'
    });
  });
}

/* Drucker-Menü je ausgewähltem Drucker: Status/Temperaturen
   stehen oben in der Karte, hier Vorheizen/Abkühlen mit
   Zielwerten aus Filament/Profil und die eigene Kamera.
   Alles wirkt nur auf genau diesen Drucker. */
function haPrinterMenuHtml(printer) {
  var settings = haSettings();
  var material = settings.last.material || 'PETG';
  var targets = haPreheatTargets(material, printer.key);
  var heating = haFindHeating(haState.states || [],
    haState.services || [], settings.mapping, printer.key);
  var status = haState.status[printer.key];
  var busy = status && (status.state === 'printing' ||
    status.state === 'paused');
  var materials = ['PETG', 'PLA', 'ABS', 'ASA', 'TPU', 'PETG-CF'];
  if (materials.indexOf(material) < 0) materials.unshift(material);
  var html = '<div data-ha-menu-for="' + printer.key + '">' +
    '<h3 class="ha-diag-title">Drucker-Menü ' + esc(printer.name) +
    '</h3>';
  if (status) {
    html += '<p class="small-note">Status: <strong>' +
      esc(status.stateLabel || status.state || 'unbekannt') +
      '</strong> · Düse ' +
      (status.nozzle !== null && status.nozzle !== undefined
        ? Math.round(status.nozzle) + ' °C' : '–') +
      (status.nozzleTarget ? ' / Ziel ' +
        Math.round(status.nozzleTarget) + ' °C' : '') +
      ' · Bett ' +
      (status.bed !== null && status.bed !== undefined
        ? Math.round(status.bed) + ' °C' : '–') +
      (status.bedTarget ? ' / Ziel ' +
        Math.round(status.bedTarget) + ' °C' : '') + '</p>';
  }
  html += '<div class="field"><label for="ha-preheat-material-' +
    printer.key + '">Filament fürs Vorheizen</label>' +
    '<select id="ha-preheat-material-' + printer.key +
    '" data-ha-preheat-material="' + printer.key + '">' +
    materials.map(function (m) {
      return '<option value="' + m + '"' +
        (m === material ? ' selected' : '') + '>' + m +
        '</option>';
    }).join('') + '</select></div>' +
    '<div class="field"><label for="ha-preheat-nozzle-' +
    printer.key + '">Düse Ziel (°C)</label>' +
    '<input type="number" inputmode="numeric" min="150" ' +
    'max="300" id="ha-preheat-nozzle-' + printer.key +
    '" value="' + targets.nozzle + '"></div>' +
    '<div class="field"><label for="ha-preheat-bed-' +
    printer.key + '">Bett Ziel (°C)</label>' +
    '<input type="number" inputmode="numeric" min="30" ' +
    'max="110" id="ha-preheat-bed-' + printer.key +
    '" value="' + targets.bed + '"></div>' +
    '<p class="small-note">Zielwerte aus ' + esc(targets.source) +
    ' – kannst du ändern. Heizen startet erst nach deiner ' +
    'Bestätigung und nur am ' + esc(printer.name) + '.</p>';
  if (heating.kind === 'none') {
    html += '<p class="warn">Home Assistant bietet für den ' +
      esc(printer.name) + ' keine Heiz-Aktion (keine ' +
      'Zieltemperatur-Nummern, kein Vorheiz-Knopf, keine ' +
      'Heiz-Aktion der Integration). Vorheizen geht dann nur ' +
      'am Drucker selbst oder in der Anycubic-App.</p>';
  } else if (heating.kind === 'button') {
    html += '<p class="small-note">Home Assistant bietet hier ' +
      'nur einen Vorheiz-/Abkühl-Knopf – die Zielwerte oben ' +
      'werden dann nicht gesendet, der Drucker nimmt seine ' +
      'eigenen Werte. Danach prüft die App Ziel/Ist für ' +
      'Düse und Bett.</p>';
  } else {
    var builtMenu = haBuildHeatingCalls(heating,
      settings.mapping[printer.key] || {}, targets.nozzle,
      targets.bed, 'preheat');
    if (builtMenu.error) {
      html += '<p class="warn">' + esc(builtMenu.error) + '</p>';
    } else {
      html += '<p class="small-note">Vorheizen setzt Düse ' +
        'auf ' + targets.nozzle + ' °C und Bett auf ' +
        targets.bed + ' °C (' + esc(material) + ') – beide, ' +
        'nicht nur die Düse.</p>';
    }
  }
  html += '<div class="actions">' +
    '<button class="btn primary" data-ha-preheat="' +
    printer.key + '"' + (busy ? ' disabled' : '') +
    '>🔥 Vorheizen …</button>' +
    '<button class="btn" data-ha-cooldown="' + printer.key +
    '"' + (busy ? ' disabled' : '') + '>Abkühlen …</button>' +
    '</div>' +
    (busy ? '<p class="warn">Der Drucker druckt/pausiert – ' +
      'Vorheizen/Abkühlen ist dann gesperrt, damit der Druck ' +
      'nicht kaputtgeht.</p>' : '') +
    haCameraSectionHtml(printer.key) + '</div>';
  return html;
}
function askHaPreheat(printerKey, mode) {
  var key = haCameraPrinterKey(printerKey);
  var name = key === 'k3v2' ? 'Kobra 3 V2' : 'Kobra S1 Combo';
  var status = haState.status[key];
  if (status && (status.state === 'printing' ||
      status.state === 'paused')) {
    showInfo('Nicht während des Drucks',
      '<p>Der ' + esc(name) + ' druckt gerade (' +
      esc(status.stateLabel) + '). Vorheizen/Abkühlen würde ' +
      'den Druck stören – es wurde nichts gesendet.</p>');
    return;
  }
  if (status && status.state === 'offline') {
    showInfo('Drucker offline', '<p>Der ' + esc(name) +
      ' meldet sich in Home Assistant nicht (offline). Es ' +
      'wurde nichts gesendet. Bitte Drucker einschalten und ' +
      'Status aktualisieren.</p>');
    return;
  }
  var materialEl = document.getElementById(
    'ha-preheat-material-' + key);
  var nozzleEl = document.getElementById(
    'ha-preheat-nozzle-' + key);
  var bedEl = document.getElementById('ha-preheat-bed-' + key);
  var material = materialEl ? materialEl.value
    : (haSettings().last.material || 'PETG');
  var targets = haPreheatTargets(material, key);
  var nozzle = nozzleEl ? parseFloat(nozzleEl.value)
    : targets.nozzle;
  var bed = bedEl ? parseFloat(bedEl.value) : targets.bed;
  var settings = haSettings();
  var heating = haFindHeating(haState.states || [],
    haState.services || [], settings.mapping, key);
  var built = haBuildHeatingCalls(heating,
    settings.mapping[key] || {}, nozzle, bed, mode);
  if (built.error && !haState.services) {
    /* Aktionen noch nicht geladen: einmal lesend holen, falls
       eine Heiz-Aktion den fehlenden Teil (z. B. Bett) setzt. */
    haRequest('services', {}, function (res) {
      if (res.ok && Array.isArray(res.body)) {
        haState.services = res.body;
        haState.found = haFindServices(res.body);
      } else {
        haState.services = [];
      }
      askHaPreheat(key, mode);
    });
    return;
  }
  if (built.error || !built.calls.length) {
    showInfo(mode === 'cool' ? 'Abkühlen geht nicht'
      : 'Vorheizen geht nicht',
      '<p>' + esc(built.error || 'Keine Heiz-Aktion gefunden.') +
      '</p><p>Es wurde nichts gesendet.</p>');
    return;
  }
  var cool = mode === 'cool';
  showConfirm({
    title: cool ? 'Abkühlen?' : 'Vorheizen?',
    bodyHtml: '<p><strong>' + esc(name) + '</strong> über ' +
      'Home Assistant</p>' + (cool
        ? '<p>Düse und Bett werden auf <strong>0 °C</strong> ' +
          'gestellt (Heizung aus). Die Teile bleiben noch eine ' +
          'Weile heiß – nicht anfassen.</p>'
        : '<p>Düse auf <strong>' + Math.round(nozzle) +
          ' °C</strong>, Bett auf <strong>' + Math.round(bed) +
          ' °C</strong> (' + esc(material) + ', Zielwerte aus ' +
          esc(targets.source) + ').</p>' +
          '<p><strong>Achtung heiß:</strong> Düse und Bett ' +
          'werden heiß. Nur vorheizen, wenn du dabei bist und ' +
          'nichts Brennbares am Drucker liegt. Es startet ' +
          'kein Druck.</p>') +
      '<p>Gesendet wird: ' + esc(built.calls.map(function (c) {
        return c.label;
      }).join(' · ')) + '. Danach prüft die App Ziel/Ist ' +
      'für Düse und Bett.</p>' +
      (built.buttonOnly
        ? '<p>Home Assistant bietet nur einen Knopf – der ' +
          'Drucker nimmt seine eigenen Zielwerte.</p>' : ''),
    confirmLabel: cool ? 'Ja, abkühlen' : 'Ja, vorheizen',
    cancelLabel: 'Abbrechen',
    onConfirm: function () {
      doHaPreheat(key, mode, built.calls, material, built);
    }
  });
}
function doHaPreheat(printerKey, mode, calls, material, built) {
  var key = printerKey;
  var name = key === 'k3v2' ? 'Kobra 3 V2' : 'Kobra S1 Combo';
  var targets = built || {};
  if (targets.nozzleTarget === undefined) {
    targets = { nozzleTarget: 0, bedTarget: 0 };
    (calls || []).forEach(function (c) {
      if (c.part === 'nozzle') targets.nozzleTarget = c.target;
      if (c.part === 'bed') targets.bedTarget = c.target;
    });
  }
  var index = 0;
  var succeeded = [];
  var failures = [];
  var finish = function () {
    if (failures.length) {
      var failedParts = failures.map(function (f) {
        return f.call.part;
      });
      var bedFailed = failedParts.indexOf('bed') >= 0 ||
        failedParts.indexOf('both') >= 0;
      var nozzleFailed = failedParts.indexOf('nozzle') >= 0 ||
        failedParts.indexOf('both') >= 0;
      logHistory({ type: mode === 'cool' ? 'ha-cooldown'
          : 'ha-preheat',
        fileName: '', printer: name, printerKey: key,
        material: material || '', result: 'fehler',
        source: 'ha',
        note: failures.map(function (f) {
          return f.call.label + ': ' +
            haErrorText(f.res).full.slice(0, 120);
        }).join(' · ') });
      showInfo('Vorheizen nicht vollständig',
        '<p><strong>' + esc(name) + '</strong></p>' +
        (succeeded.length
          ? '<p>Gesetzt: ' + esc(succeeded.map(function (c) {
              return c.label;
            }).join(' · ')) + '.</p>' : '') +
        (bedFailed
          ? '<p><strong>Bett wurde NICHT gesetzt</strong> ' +
            '(Bett-Ziel ' + targets.bedTarget + ' °C) – das ' +
            'Bett bleibt kalt.</p>' : '') +
        (nozzleFailed
          ? '<p><strong>Düse wurde NICHT gesetzt</strong> ' +
            '(Düsen-Ziel ' + targets.nozzleTarget +
            ' °C).</p>' : '') +
        failures.map(function (f) {
          return '<p>' + esc(f.call.label) + ': ' +
            esc(haErrorText(f.res).full) + '</p>' +
            (f.res.maybeSent
              ? '<p><strong>Nicht gleich nochmal tippen</strong>' +
                ' – der Befehl könnte schon angekommen sein. ' +
                'Erst den Status aktualisieren.</p>' : '');
        }).join(''));
      setTimeout(function () { haRefreshStatus(true); }, 2500);
      return;
    }
    logHistory({ type: mode === 'cool' ? 'ha-cooldown'
        : 'ha-preheat',
      fileName: '', printer: name, printerKey: key,
      material: material || '', result: 'gesendet',
      source: 'ha',
      note: (mode === 'cool' ? 'Abkühlen' : 'Vorheizen') +
        ' über HA gesendet: Düse Ziel ' +
        targets.nozzleTarget + ' °C, Bett Ziel ' +
        targets.bedTarget + ' °C.' });
    var statusNow = haState.status[key] || {};
    var fmtNow = function (v) {
      return v === null || v === undefined
        ? 'unbekannt' : Math.round(Number(v)) + ' °C';
    };
    showInfo(mode === 'cool' ? 'Abkühlen gesendet'
      : 'Vorheizen gesendet',
      '<p>' + esc(name) + ': Düse Ziel ' +
      targets.nozzleTarget + ' °C · Ist ' +
      fmtNow(statusNow.nozzle) + ' · Bett Ziel ' +
      targets.bedTarget + ' °C · Ist ' +
      fmtNow(statusNow.bed) + '.</p><p>Ziel/Ist für Düse ' +
      'und Bett werden gleich noch einmal frisch in Home ' +
      'Assistant geprüft.</p>');
    /* Frisch prüfen: Meldet HA das Bett-Ziel wirklich?
       Sonst klarer Fehler statt falschem „gesendet“. */
    setTimeout(function () {
      haRequest('states', {}, function (res) {
        var status = null;
        if (res && res.ok && Array.isArray(res.body)) {
          haApplyStates(res.body);
          status = haState.status[key] || null;
        }
        var feedback = haPreheatFeedbackText(name, mode,
          targets, status);
        showInfo(feedback.ok
          ? (mode === 'cool' ? 'Abkühlen bestätigt'
            : 'Vorheizen bestätigt')
          : (!feedback.bedOk
            ? 'Bett-Ziel nicht gesetzt'
            : 'Vorheizen nicht bestätigt'),
          '<p>' + esc(feedback.text) + '</p>');
        haUpdateStatusDom();
      });
    }, 2500);
  };
  var step = function () {
    if (index >= calls.length) { finish(); return; }
    var call = calls[index++];
    haRequest('callService', { domain: call.domain,
      service: call.service, kind: 'control', data: call.data },
      function (res) {
        /* Auch bei Fehler den anderen Teil noch versuchen:
           Düse UND Bett, dann ehrlich melden, was fehlt. */
        if (!res.ok) failures.push({ call: call, res: res });
        else succeeded.push(call);
        step();
      });
  };
  step();
}
function bindHaPrinterMenus() {
  document.querySelectorAll('[data-ha-preheat]')
    .forEach(function (btn) {
      btn.addEventListener('click', function () {
        askHaPreheat(btn.getAttribute('data-ha-preheat'),
          'preheat');
      });
    });
  document.querySelectorAll('[data-ha-cooldown]')
    .forEach(function (btn) {
      btn.addEventListener('click', function () {
        askHaPreheat(btn.getAttribute('data-ha-cooldown'),
          'cool');
      });
    });
  document.querySelectorAll('[data-ha-preheat-material]')
    .forEach(function (select) {
      select.addEventListener('change', function () {
        var key = select.getAttribute(
          'data-ha-preheat-material');
        var targets = haPreheatTargets(select.value, key);
        var nozzleEl = document.getElementById(
          'ha-preheat-nozzle-' + key);
        var bedEl = document.getElementById(
          'ha-preheat-bed-' + key);
        if (nozzleEl) nozzleEl.value = targets.nozzle;
        if (bedEl) bedEl.value = targets.bed;
        haRememberChoice(key, null, select.value);
      });
    });
  bindHaCamera();
}
/* Normale Ansicht: nur Drucker wählen, Status, Temperaturen,
   Vorheizen, Kamera, Drucken. Keine technischen Listen –
   Diagnose/Entitäten stehen eingeklappt in Experten/Diagnose. */
function haSelectedPrinter() {
  var last = haSettings().last.printer;
  return PRINTERS.filter(function (pr) {
    return pr.key === last;
  })[0] || PRINTERS[0];
}
function haPrinterSelectHtml() {
  var selected = haSelectedPrinter();
  return '<div class="field"><label for="ha-printer-select">' +
    'Drucker wählen</label><select id="ha-printer-select" ' +
    'data-ha-printer-select="1">' +
    PRINTERS.map(function (pr) {
      return '<option value="' + pr.key + '"' +
        (pr.key === selected.key ? ' selected' : '') + '>' +
        esc(pr.name) + '</option>';
    }).join('') + '</select></div>';
}
function haSimplePrinterHtml(printer) {
  var status = haState.status[printer.key];
  return haPrinterSelectHtml() +
    '<h3 class="ha-printer-name">' + esc(printer.name) + '</h3>' +
    '<div data-ha-status-for="' + printer.key + '">' +
    (status ? printerStatusHtml(status, null,
        haState.updatedAt, false)
      : haState.states
        ? '<p class="small-note">Drucker wird automatisch ' +
          'erkannt … Falls kein Status kommt: Experten / ' +
          'Einstellungen → Diagnose nachsehen.</p>'
        : '<p class="small-note">Status wird geladen …</p>') +
    '</div>' +
    '<div data-ha-controls-for="' + printer.key + '">' +
    haControlButtonsHtml(printer.key, status) + '</div>' +
    '<div data-ha-ace-for="' + printer.key + '">' +
    haAceSectionInnerHtml(printer.key) + '</div>' +
    haPrinterMenuHtml(printer) +
    '<div class="actions"><button class="btn primary" ' +
    'data-nav="#/slicer-schnell">🖨 Drucken (Schneller ' +
    'Slicer)</button>' +
    '<button class="btn" id="ha-refresh">Status ' +
    'aktualisieren</button></div>';
}
function bindHaPrinterSelect() {
  document.querySelectorAll('[data-ha-printer-select]')
    .forEach(function (select) {
      select.addEventListener('change', function () {
        haRememberChoice(select.value, null, null);
        haRerenderCurrent();
      });
    });
}
function haPrintersSectionHtml() {
  var cfg = haConfig();
  var html = '<section class="printer-card"><h2>🏠 Home Assistant</h2>';
  if (!cfg.configured) {
    return html + '<p class="small-note"><strong>Optional:</strong> ' +
      'Die App geht komplett ohne Home Assistant (direkt im ' +
      'Heimnetz, Anycubic-App oder SD-Karte/USB – siehe „Wie ' +
      'druckst du?“ oben). Mit Home Assistant kannst du zusätzlich ' +
      'Status sehen, pausieren/abbrechen und geslicete Dateien ' +
      'starten – <strong>ohne LAN-Modus</strong>, der Drucker ' +
      'bleibt im Anycubic-Konto. Dafür einmal Adresse + Long-Lived ' +
      'Token eintragen (Anleitung in der App).</p>' +
      '<div class="actions"><button class="btn primary" ' +
      'data-nav="#/homeassistant">Home Assistant einrichten</button>' +
      '</div></section>';
  }
  html += '<p class="small-note">Verbunden' +
    (cfg.localUrl ? ' · zuhause: ' + esc(cfg.localUrl) : '') +
    (cfg.remoteUrl ? ' · fern: ' + esc(cfg.remoteUrl) : '') +
    '. Status kommt von der Anycubic-Integration in deinem Home ' +
    'Assistant und aktualisiert sich hier alle 15 Sek.</p>' +
    '<p class="small-note" id="ha-via-box">' +
    esc(haViaText(haState)) + '</p>' +
    '<div id="ha-error-box">' + (haState.error
      ? '<p class="status-error">' + esc(haState.error) + '</p>' : '') +
    '</div>';
  html += haSimplePrinterHtml(haSelectedPrinter());
  html += '<p class="small-note">Diagnose und Entitäten ' +
    'stehen in den <strong>Einstellungen → Diagnose</strong>, ' +
    'falls du sie brauchst.</p></section>';
  return html;
}
function bindHaPrinters() {
  bindHaPrinterSelect();
  bindHaPrinterMenus();
  haEnsureServices();
  bindHaActionButtons(document);
  bindHaTestPrint(function () { renderPrinters(); });
  var refresh = document.getElementById('ha-refresh');
  if (refresh) refresh.addEventListener('click', function () {
    haRefreshStatus(true);
  });
  bindHaDynamicButtons();
  haSyncAutoRefresh();
  if (!haState.states && !haState.loading && !haState.error) {
    haRefreshStatus(true);
  }
}

/* ---------- Einrichtungs-Seite ---------- */

var HA_ROLES = [
  ['status', 'Status'], ['progress', 'Fortschritt'],
  ['remaining', 'Restzeit'], ['eta', 'Voraussichtliches Ende'],
  ['layer', 'Schicht aktuell'], ['totalLayers', 'Schichten gesamt'],
  ['fileName', 'Dateiname'],
  ['nozzle', 'Düsen-Temperatur (Ist)'],
  ['nozzleTarget', 'Düsen-Temperatur (Ziel)'],
  ['bed', 'Bett-Temperatur (Ist)'],
  ['bedTarget', 'Bett-Temperatur (Ziel)'],
  ['chamber', 'Kammer-Temperatur (Ist)'],
  ['chamberTarget', 'Kammer-Temperatur (Ziel)'],
  ['fan', 'Lüfter'], ['speed', 'Geschwindigkeit'],
  ['flow', 'Flow'],
  ['online', 'Online (ja/nein)'],
  ['printing', 'Druckt (ja/nein)'],
  ['camera', 'Kamera (kann Status/Temperaturen als Attribute tragen)'],
  ['pause', 'Pause-Knopf'], ['resume', 'Fortsetzen-Knopf'],
  ['cancel', 'Abbrechen-Knopf']
];
function haRoleOptions(role, selected) {
  var isButton = role === 'pause' || role === 'resume' ||
    role === 'cancel';
  var entities = (haState.discovered
    ? (haState.discovered.candidates || haState.discovered.anycubic)
    : [])
    .filter(function (e) {
      if (isButton) return e.entity_id.indexOf('button.') === 0;
      /* Auch binary_sensor/camera: sie können Status/
         Temperaturen als Attribute tragen (manuelle Wahl). */
      return e.entity_id.indexOf('sensor.') === 0 ||
        e.entity_id.indexOf('number.') === 0 ||
        e.entity_id.indexOf('fan.') === 0 ||
        e.entity_id.indexOf('binary_sensor.') === 0 ||
        e.entity_id.indexOf('camera.') === 0;
    });
  var html = '<option value="">– keine –</option>';
  var seen = {};
  entities.forEach(function (e) {
    seen[e.entity_id] = 1;
    var label = (e.attributes && e.attributes.friendly_name) ||
      e.entity_id;
    html += '<option value="' + esc(e.entity_id) + '"' +
      (e.entity_id === selected ? ' selected' : '') + '>' +
      esc(label) + ' (' + esc(e.entity_id) + ')</option>';
  });
  if (selected && !seen[selected]) {
    html += '<option value="' + esc(selected) + '" selected>' +
      esc(selected) + '</option>';
  }
  return html;
}

/* Start-Angaben je Drucker: automatisch gefunden anzeigen,
   manuelle Felder nur eingeklappt als Fallback. */
function haPrintIdSectionHtml(printer) {
  var settings = haSettings();
  var map = settings.mapping[printer.key] || {};
  var info = haState.printIdInfo &&
    haState.printIdInfo[printer.key];
  var rows = HA_PRINT_ID_FIELDS.map(function (f) {
    var field = f[0];
    var item = info && info[field];
    var value = map[field] || (item && item.value) || '';
    var origin = item && item.origin
      ? item.origin
      : value
        ? (/^auto/.test(map[field + 'Source'] || '') ? 'auto'
          : /^auswahl/.test(map[field + 'Source'] || '')
            ? 'auswahl' : 'manuell')
        : '';
    var source = item && item.source ? item.source
      : origin === 'auto'
        ? String(map[field + 'Source'] || '')
            .replace(/^auto:/, '')
        : origin === 'auswahl'
          ? 'von dir ausgewählt (Assistent)'
          : origin === 'manuell' ? 'manuell eingetragen' : '';
    var stateText = value
      ? (origin === 'auto'
          ? '✓ automatisch gefunden'
          : origin === 'auswahl'
            ? '✓ von dir ausgewählt (Assistent, gespeichert)'
            : '✓ manuell eingetragen (gewinnt über automatisch)')
      : item && (item.ambiguous ||
          haPrintIdWizardCandidates(item).length)
        ? '✗ Eintrag für diesen Drucker noch nicht bestätigt – ' +
          'nicht geraten, bitte unten im Auswahl-Assistenten ' +
          'den passenden Druckernamen wählen (keine ID eintragen)'
        : haState.printIdDiscoveryLoading
          ? '… wird automatisch gesucht'
          : '– noch nicht gefunden (automatische Suche läuft ' +
            'beim Verbindungstest und vor jedem Upload)';
    return '<p class="small-note"><strong>' + f[1] +
      ':</strong> ' + stateText +
      (value ? '<br><code>' + esc(value) + '</code>' : '') +
      (source ? '<br>Herkunft: ' + esc(source) : '') + '</p>';
  }).join('');
  var manualFields = HA_PRINT_ID_FIELDS.map(function (f) {
    return '<div class="field"><label>' + f[1] +
      ' (manuell, nur Fallback)</label>' +
      '<input type="text" data-ha-extra="' + f[0] +
      '" data-printer="' + printer.key +
      '" autocomplete="off" autocapitalize="off" value="' +
      esc(map[f[0]] || '') + '"></div>';
  }).join('');
  var wizard = haPrintIdWizardHtml(printer.key, info, null);
  return '<h3 class="ha-diag-title">Start-Angaben ' +
    '(automatisch aus Home Assistant)</h3>' +
    '<p class="small-note">config_entry, printer_id und ' +
    'device_id sucht die App selbst in Home Assistant ' +
    '(Entitäten, Auswahlfelder der Start-Aktion, Registry) ' +
    'und speichert sie hier. Du musst nichts eintragen. ' +
    'Ist etwas mehrdeutig, hilft der Auswahl-Assistent mit ' +
    'Druckernamen statt IDs; der eingeklappte manuelle ' +
    'Fallback ist nur die letzte Reserve.</p>' + rows +
    (wizard ? '<div data-ha-wizard-for="' + printer.key + '">' +
      wizard + '</div>' : '') +
    '<div class="actions"><button class="btn" ' +
    'data-ha-discover-ids="1"' +
    (haState.printIdDiscoveryLoading ? ' disabled' : '') +
    '>' + (haState.printIdDiscoveryLoading
      ? 'Suche läuft …'
      : 'Angaben jetzt automatisch suchen') +
    '</button></div>' +
    '<details class="slice-group"><summary>Manuell eintragen ' +
    '(nur Fallback)</summary>' + manualFields +
    '<p class="small-note">Nur ausfüllen, wenn oben etwas ' +
    'fehlt oder mehrdeutig ist. Die Werte stehen in Home ' +
    'Assistant unter Entwicklerwerkzeuge → Aktionen bei ' +
    '„print_and_upload_save_in_cloud“ in den Auswahlfeldern. ' +
    'Feld leeren = wieder automatisch suchen lassen.</p>' +
    '</details>';
}

/* Einstellungen → Diagnose: Entitäten-Zuordnung, Start-Angaben
   und Diagnose nur hier, falls man sie braucht – nicht im
   Drucker-/HA-Normalweg. */
function haSettingsDiagnoseHtml() {
  var settings = haSettings();
  var html = '<section class="printer-card" id="settings-diagnose">' +
    '<h2>🩺 Diagnose</h2>' +
    '<p class="small-note">Nur falls etwas nicht geht: ' +
    'Entitäten-Zuordnung, Start-Angaben und Diagnose zu Home ' +
    'Assistant. Im Normalweg erkennt die App Mein S1 und ' +
    'den Kobra 3 V2 automatisch.</p>';
  if (!haConfigured()) {
    return html + '<p class="small-note">Home Assistant ist ' +
      'noch nicht verbunden.</p>' +
      '<div class="actions"><button class="btn" ' +
      'data-nav="#/homeassistant">Home Assistant ' +
      'einrichten</button></div></section>';
  }
  PRINTERS.forEach(function (printer) {
    var map = settings.mapping[printer.key] || {};
    html += '<details class="slice-group"><summary>' +
      esc(printer.name) + ': Entitäten &amp; Start-Angaben' +
      '</summary>' + haPrintIdSectionHtml(printer) +
      '<p class="small-note">Automatisch erkannt – nur bei ' +
      'falscher Zuordnung hier korrigieren, deine Auswahl ' +
      'gewinnt.</p>' +
      HA_ROLES.map(function (role) {
        return '<div class="field"><label>' + role[1] +
          '</label><select data-ha-role="' + role[0] +
          '" data-printer="' + printer.key + '">' +
          haRoleOptions(role[0], map[role[0]] || '') +
          '</select></div>';
      }).join('') + '</details>';
  });
  var lastErr = haState.lastError || haStoredLastError();
  html += '<div id="ha-error-box">' + (haState.error
    ? '<p class="status-error">' + esc(haState.error) + '</p>'
    : '') + '</div>' +
    (lastErr
      ? '<h3 class="ha-diag-title">Letzter HA-Fehler (HTTP ' +
        esc(String(lastErr.status || 0)) + ')</h3>' +
        '<p class="small-note">Antwort von Home Assistant, ' +
        'bereinigt und ohne Token – kopieren und mitschicken, ' +
        'wenn etwas abgelehnt wird (z. B. 400).</p>' +
        '<div class="field"><label for="ha-last-error-text">' +
        'Diagnose inkl. HA-Fehler kopieren</label>' +
        '<textarea id="ha-last-error-text" readonly rows="8">' +
        esc(haDiagnosisText(haDiagnosisInput())) +
        '</textarea></div><div class="actions">' +
        '<button class="btn" data-ha-copy-diag>Diagnose ' +
        'kopieren</button></div>'
      : '<p class="small-note">Kein HA-Fehler gemerkt. Wird ' +
        'eine Anfrage abgelehnt (z. B. HTTP 400), steht die ' +
        'bereinigte Antwort hier kopierbar.</p>') +
    haDiagnosticsHtml() + haTestPrintHtml() + '</section>';
  return html;
}
function bindHaSettingsDiagnose() {
  bindHaDiagnostics();
  bindHaTestPrint(function () {
    if (typeof renderSettings === 'function') renderSettings();
  });
  bindHaDynamicButtons();
  app.querySelectorAll('[data-ha-role]').forEach(function (el) {
    el.addEventListener('change', function () {
      var settings = haSettings();
      var key = el.getAttribute('data-printer');
      settings.mapping[key] = settings.mapping[key] || {};
      settings.mapping[key][el.getAttribute('data-ha-role')] =
        el.value;
      saveHaSettings(settings);
      if (haState.states) haApplyStates(haState.states);
      haSyncBackgroundWatch();
      if (typeof renderSettings === 'function') {
        renderSettings();
      }
    });
  });
  app.querySelectorAll('[data-ha-extra]').forEach(function (el) {
    el.addEventListener('change', function () {
      var settings = haSettings();
      var key = el.getAttribute('data-printer');
      var field = el.getAttribute('data-ha-extra');
      settings.mapping[key] = settings.mapping[key] || {};
      settings.mapping[key][field] = el.value.trim();
      settings.mapping[key][field + 'Source'] =
        el.value.trim() ? 'manuell' : '';
      saveHaSettings(settings);
      if (typeof renderSettings === 'function') {
        renderSettings();
      }
    });
  });
  app.querySelectorAll('[data-ha-wizard-for]').forEach(
    function (box) {
      var key = box.getAttribute('data-ha-wizard-for');
      var saveBtn = box.querySelector('#ha-choose-save');
      if (saveBtn) saveBtn.addEventListener('click', function () {
        var choices = {};
        box.querySelectorAll('[data-ha-choose-field]')
          .forEach(function (el) {
            choices[el.getAttribute('data-ha-choose-field')] =
              el.value;
          });
        haSavePrintIdChoice(key, choices);
        if (typeof renderSettings === 'function') {
          renderSettings();
        }
      });
    });
  app.querySelectorAll('[data-ha-discover-ids]').forEach(
    function (el) {
      el.addEventListener('click', function () {
        haState.printIdDiscoveryAt = 0;
        haDiscoverPrintIdsRemote(function () {
          if (typeof renderSettings === 'function') {
            renderSettings();
          }
        });
      });
    });
  haEnsureServices();
  haEnsurePrintIdDiscovery();
  if (!haState.states && !haState.loading && !haState.error) {
    haRefreshStatus(false);
  }
}
function renderHomeAssistant() {
  haState.haPageReady = !!haState.discovered;
  haCollectWatchEvents();
  var cfg = haConfig();
  var settings = haSettings();
  var html = '<button class="back" id="back">‹ Mehr</button>' +
    '<header class="top"><div class="eyebrow">Home Assistant</div>' +
    '<h1>Home Assistant</h1>' +
    '<div class="sub">Drucker wählen, Status, Vorheizen, ' +
    'Kamera, Drucken. Diagnose/Entitäten stehen in den ' +
    'Einstellungen → Diagnose.</div></header>';
  if (cfg.configured) {
    html += '<section class="printer-card">' +
      haSimplePrinterHtml(haSelectedPrinter()) + '</section>' +
      '<details class="slice-group"><summary>Einrichtung &amp; ' +
      'Verbindung</summary>';
  }

  html += '<section class="printer-card"><h2>So richtest du es ein</h2>' +
    '<ol class="check">' +
    '<li><strong>Eigenen Benutzer empfohlen:</strong> In Home ' +
    'Assistant unter Einstellungen → Personen → Benutzer einen ' +
    'eigenen Benutzer nur für diese App anlegen (nicht Admin, wenn ' +
    'es geht). So kannst du den Zugang jederzeit getrennt ' +
    'abschalten.</li>' +
    '<li>Mit diesem Benutzer in Home Assistant anmelden, unten links ' +
    'aufs <strong>Profil</strong> tippen → Reiter ' +
    '<strong>Sicherheit</strong> → „Long-Lived Access Tokens“ → ' +
    '<strong>Token erstellen</strong> (Name z. B. „Druckarchiv“). ' +
    'Den Token kopieren – er wird nur einmal angezeigt.</li>' +
    '<li>Hier unten die <strong>Adresse</strong> eintragen (zuhause ' +
    'z. B. http://192.168.1.10:8123 – die IP deines Home Assistant; ' +
    'von fern nur https://…) und den Token einfügen. ' +
    '<strong>Unterwegs ohne Heim-WLAN</strong> geht es über die ' +
    'Fern-Adresse (https, z. B. deine eigene Domain oder ' +
    'Home Assistant Cloud) oder über dein <strong>WireGuard-' +
    'VPN</strong> nach Hause – dann zählt die Zuhause-Adresse. ' +
    'Token nur hier in der App eintragen, nie in einen Chat.</li>' +
    '<li><strong>Speichern &amp; Verbindung testen</strong> tippen. ' +
    'Die App sagt dir dann, ob Home Assistant erreichbar ist, der ' +
    'Token stimmt und Anycubic-Entitäten gefunden wurden.</li></ol>' +
    '<p class="small-note">Voraussetzung: Die Integration ' +
    '<strong>„Anycubic Cloud“ (hass-anycubic_cloud_v3)</strong> ist in ' +
    'Home Assistant eingerichtet und deine Drucker sind dort zu ' +
    'sehen. Der Token wird nur verschlüsselt auf diesem Handy ' +
    'gespeichert (Android Keystore), nie angezeigt, nie in der ' +
    'Sicherung und nie an Anycubic geschickt. Ein HA-Token gibt ' +
    'Zugriff auf dein Home Assistant – behandle ihn wie ein ' +
    'Passwort.</p></section>';

  html += '<section class="printer-card" id="ha-connection">' +
    '<h2>Verbindung</h2>' +
    (cfg.configured
      ? '<p class="small-note">✓ Verbunden. Token ist gespeichert ' +
        '(wird nie angezeigt). Adressen kannst du ändern; Token-Feld ' +
        'leer lassen = Token bleibt.</p>'
      : '<p class="small-note">Noch nicht verbunden.</p>') +
    '<div class="field"><label for="ha-local-url">Adresse zuhause ' +
    '(Heimnetz)</label><input type="text" id="ha-local-url" ' +
    'inputmode="url" autocomplete="off" autocapitalize="off" ' +
    'placeholder="http://192.168.1.10:8123" value="' +
    esc(cfg.localUrl || settings.localUrl || '') + '"></div>' +
    '<p class="small-note"><strong>Unterwegs:</strong> Ohne ' +
    'Heim-WLAN erreicht die App Home Assistant über die Fern-' +
    'Adresse (nur https) oder über dein WireGuard-VPN nach ' +
    'Hause (dann Zuhause-Adresse). Der Verbindungstest sagt ' +
    'ehrlich, ob die Verbindung über <strong>zuhause</strong> ' +
    'oder <strong>fern</strong> lief. Mobile Daten können dabei ' +
    'Datenvolumen verbrauchen.</p>' +
    '<div class="field"><label for="ha-remote-url">Adresse von fern ' +
    '(optional, nur https)</label><input type="text" ' +
    'id="ha-remote-url" inputmode="url" autocomplete="off" ' +
    'autocapitalize="off" placeholder="https://ha.deine-domain.de" ' +
    'value="' + esc(cfg.remoteUrl || settings.remoteUrl || '') +
    '"></div>' +
    '<div class="field"><label for="ha-token">Long-Lived Token' +
    (cfg.configured ? ' (leer = gespeicherter bleibt)' : '') +
    '</label><input type="password" id="ha-token" autocomplete="off" ' +
    'autocapitalize="off" placeholder="Token hier einfügen"></div>' +
    '<label class="gp-toggle"><input type="checkbox" id="ha-save-cloud"' +
    (settings.saveInCloud ? ' checked' : '') + '> Datei beim Start in ' +
    'der Anycubic-Cloud speichern (sonst nur einmalig drucken)</label>' +
    '<div class="actions"><button class="btn primary" id="ha-save">' +
    'Speichern &amp; Verbindung testen</button>' +
    (cfg.configured
      ? '<button class="btn" id="ha-test">Nur Verbindung testen</button>'
      : '') + '</div>' +
    (haState.testResult
      ? '<div class="send-status" id="ha-test-result">' +
        haState.testResult + '</div>' : '') +
    (cfg.configured
      ? '<div class="actions"><button class="btn danger" ' +
        'id="ha-disconnect">Verbindung trennen (Token löschen)</button>' +
        '</div>' : '') +
    '</section>';

  html += haNotifyHtml() +
    '<p class="small-note">Diagnose und Entitäten stehen in ' +
    'den <strong>Einstellungen → Diagnose</strong>, falls du ' +
    'sie brauchst.</p>' +
    (cfg.configured ? '</details>' : '') +
    '<p class="local-note">Token nur verschlüsselt auf diesem Handy · ' +
    'kein Anycubic-Secret in der App</p>' + bottomNav('mehr');
  app.innerHTML = html;
  bindCommon();
  document.getElementById('back').addEventListener('click', function () {
    location.hash = '#/mehr';
  });
  bindHomeAssistant();
  bindHaPrinterSelect();
  bindHaPrinterMenus();
  bindHaTestPrint(function () { renderHomeAssistant(); });
  bindHaNotify();
  bindHaDiagnostics();
  haEnsureServices();
  haEnsurePrintIdDiscovery();
  bindHaDynamicButtons();
  haSyncAutoRefresh();
  if (cfg.configured && haState.pendingDiagTest) {
    haState.pendingDiagTest = false;
    haState.diagOpen = true;
    setTimeout(function () { doHaTest(); }, 50);
  } else if (cfg.configured && !haState.states && !haState.loading &&
      !haState.error) {
    haRefreshStatus(true);
  }
  if (haState.focusSection) {
    var target = document.getElementById(haState.focusSection);
    haState.focusSection = '';
    if (target && target.scrollIntoView) target.scrollIntoView();
  }
}
function gotoHaSection(sectionId) {
  haState.focusSection = sectionId || '';
  if ((location.hash || '') === '#/homeassistant') {
    renderHomeAssistant();
  } else {
    location.hash = '#/homeassistant';
  }
}

function haTestText(res, printIdInfo) {
  if (!res.ok) {
    var err = haErrorText(res);
    var checksErr = haNormalizeChecks(res);
    return esc(err.full) + (haViaText(res)
      ? '<br>' + esc(haViaText(res)) : '') +
      (checksErr.length ? '<br>' + checksErr.map(function (c) {
        return (c.ok ? '✓ ' : '✗ ') + esc(c.label) +
          (c.detail ? ': ' + esc(c.detail) : '');
      }).join('<br>') : '');
  }
  var discovered = haDiscoverEntities(res.states || []);
  var found = haFindServices(res.services || []);
  var parts = ['✓ Home Assistant erreichbar' +
    (haViaText(res) ? ' (' + esc(haViaText(res)) + ')' : ''),
    '✓ Token in Ordnung'];
  haNormalizeChecks(res).forEach(function (c) {
    parts.push((c.ok ? '✓ ' : '✗ ') + esc(c.label) +
      (c.detail ? ': ' + esc(c.detail) : ''));
  });
  parts.push(discovered.anycubic.length
    ? '✓ Anycubic-Entitäten gefunden: ' + discovered.anycubic.length
    : '✗ Keine Anycubic-Entitäten gefunden – ist die Integration ' +
      '„Anycubic Cloud“ eingerichtet und sind die Drucker dort zu ' +
      'sehen?');
  parts.push(found.printSave || found.printNoSave
    ? '✓ Upload+Start-Aktion der Integration gefunden'
    : '✗ Keine Upload+Start-Aktion (print_and_upload_…) gefunden – ' +
      'Status/Steuerung kann trotzdem gehen, Start dann über ' +
      '„Über Cloud drucken“.');
  parts.push(discovered.cameras.length
    ? 'Kamera-Entitäten: ' + discovered.cameras.length
    : 'Keine Kamera-Entität gefunden.');
  if (printIdInfo) {
    var labels = { s1: 'Kobra S1 Combo', k3v2: 'Kobra 3 V2' };
    ['s1', 'k3v2'].forEach(function (key) {
      parts.push('Start-Angaben ' + labels[key] +
        ' (automatisch gesucht): ' +
        esc(haPrintIdSummary(printIdInfo[key])));
    });
  }
  if (discovered.uncertain.length) {
    parts.push('Bei ' + discovered.uncertain.length + ' Entität(en) ' +
      'war die Zuordnung unsicher – bitte unten bei den Druckern ' +
      'prüfen.');
  }
  return parts.join('<br>');
}

function doHaTest() {
  haState.testResult = 'Teste Verbindung …';
  haRerenderCurrent();
  haRequest('test', {}, function (res) {
    var applied = null;
    if (res.ok) {
      haTestState.connectionOk = true;
      /* Verbindungstest sucht gleich die Start-Angaben
         automatisch (nur lesend) und speichert sie. */
      applied = haApplyPrintIdDiscovery(res);
      haState.error = '';
    } else {
      haState.error = haErrorText(res).full;
    }
    haState.testResult = haTestText(res,
      applied ? applied.info : haState.printIdInfo);
    haRerenderCurrent();
  });
}

function bindHomeAssistant() {
  var save = document.getElementById('ha-save');
  if (save) save.addEventListener('click', function () {
    var local = document.getElementById('ha-local-url').value;
    var remote = document.getElementById('ha-remote-url').value;
    var tokenInput = document.getElementById('ha-token');
    var problem = haUrlProblem(local, 'Adresse zuhause') ||
      haUrlProblem(remote, 'Adresse von fern') ||
      (!local.trim() && !remote.trim()
        ? 'Bitte mindestens eine Adresse eintragen.' : null);
    if (problem) {
      haState.testResult = esc(problem);
      haRerenderCurrent();
      return;
    }
    var settings = haSettings();
    settings.localUrl = haNormalizeUrl(local);
    settings.remoteUrl = haNormalizeUrl(remote);
    settings.saveInCloud =
      !!document.getElementById('ha-save-cloud').checked;
    saveHaSettings(settings);
    if (!window.Android || !Android.haSave) {
      haState.testResult = 'Speichern ist in dieser Umgebung nicht ' +
        'verfügbar.';
      haRerenderCurrent();
      return;
    }
    /* Token nur hier, einmalig an Java; Feld sofort leeren. */
    var result = JSON.parse(Android.haSave(
      settings.localUrl, settings.remoteUrl, tokenInput.value));
    tokenInput.value = '';
    if (!result.ok) {
      haState.testResult = esc(result.error || 'Speichern hat nicht ' +
        'geklappt.');
      haRerenderCurrent();
      return;
    }
    doHaTest();
  });
  var test = document.getElementById('ha-test');
  if (test) test.addEventListener('click', doHaTest);
  var disconnect = document.getElementById('ha-disconnect');
  if (disconnect) disconnect.addEventListener('click', function () {
    showConfirm({
      title: 'Verbindung trennen?',
      bodyHtml: '<p>Token und Adressen werden von diesem Handy ' +
        'gelöscht, der Hintergrund-Check endet. In Home Assistant ' +
        'selbst bleibt der Token gültig – dort kannst du ihn unter ' +
        'Profil → Sicherheit zusätzlich löschen.</p>',
      confirmLabel: 'Ja, trennen',
      danger: true,
      onConfirm: function () {
        if (window.Android && Android.haDisconnect) {
          Android.haDisconnect();
        }
        var settings = haSettings();
        settings.mapping = { s1: {}, k3v2: {} };
        settings.cameraEntity = '';
        saveHaSettings(settings);
        haState.status = {};
        haState.ace = {};
        haState.states = null;
        haState.discovered = null;
        haState.found = null;
        haState.via = '';
        haState.fallbackUsed = false;
        haState.checks = [];
        haState.error = ''; haState.errorKind = '';
        haState.reachable = null; haState.tokenOk = null;
        haState.httpStatus = null; haState.entityCounts = null;
        haState.cachedStatus = null; haState.cachedAt = null;
        haState.updatedAt = null; haState.overviewTried = false;
        try { store.set('haStatusCache', null); } catch (e) { }
        haState.printIdInfo = null;
        haState.printIdDiscoveryAt = 0;
        haState.registryErrors = [];
        haState.services = null;
        haState.cameraDataUrl = '';
        haCloseCameraFullscreen();
        haSyncAutoRefresh();
        haSyncCameraTimer();
        haState.testResult = 'Verbindung getrennt. Token gelöscht.';
        renderHomeAssistant();
      }
    });
  });
  var refresh = document.getElementById('ha-refresh');
  if (refresh) refresh.addEventListener('click', function () {
    haRefreshStatus(true);
  });
  bindHaDynamicButtons();
  app.querySelectorAll('[data-ha-role]').forEach(function (el) {
    el.addEventListener('change', function () {
      var settings = haSettings();
      var key = el.getAttribute('data-printer');
      settings.mapping[key] = settings.mapping[key] || {};
      settings.mapping[key][el.getAttribute('data-ha-role')] = el.value;
      saveHaSettings(settings);
      if (haState.states) haApplyStates(haState.states);
      haSyncBackgroundWatch();
      renderHomeAssistant();
    });
  });
  app.querySelectorAll('[data-ha-extra]').forEach(function (el) {
    el.addEventListener('change', function () {
      var settings = haSettings();
      var key = el.getAttribute('data-printer');
      var field = el.getAttribute('data-ha-extra');
      settings.mapping[key] = settings.mapping[key] || {};
      settings.mapping[key][field] = el.value.trim();
      /* Herkunft merken: manuell gewinnt; geleert heißt
         „wieder automatisch suchen“. */
      settings.mapping[key][field + 'Source'] =
        el.value.trim() ? 'manuell' : '';
      saveHaSettings(settings);
      if (haState.printIdInfo && haState.printIdInfo[key] &&
          haState.printIdInfo[key][field]) {
        haState.printIdInfo[key][field].value = el.value.trim();
        haState.printIdInfo[key][field].origin =
          el.value.trim() ? 'manuell' : '';
        haState.printIdInfo[key][field].source =
          el.value.trim() ? 'manuell eingetragen' : '';
      }
      renderHomeAssistant();
    });
  });
  app.querySelectorAll('[data-ha-wizard-for]').forEach(
    function (box) {
      var key = box.getAttribute('data-ha-wizard-for');
      var saveBtn = box.querySelector('#ha-choose-save');
      if (saveBtn) saveBtn.addEventListener('click', function () {
        var choices = {};
        box.querySelectorAll('[data-ha-choose-field]')
          .forEach(function (el) {
            choices[el.getAttribute('data-ha-choose-field')] =
              el.value;
          });
        haSavePrintIdChoice(key, choices);
        renderHomeAssistant();
      });
      var cancelBtn = box.querySelector('#ha-choose-cancel');
      if (cancelBtn) cancelBtn.addEventListener('click',
        function () { renderHomeAssistant(); });
    });
  app.querySelectorAll('[data-ha-discover-ids]').forEach(
    function (el) {
      el.addEventListener('click', function () {
        haState.printIdDiscoveryAt = 0;
        haDiscoverPrintIdsRemote(function () {
          haRerenderCurrent();
        });
        haRerenderCurrent();
      });
    });
}
