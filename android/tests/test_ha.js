'use strict';
/* Mock-Tests Etappe C: Home-Assistant-Brücke, Meldungen, Kamera-Logik.
   Keine echten Adressen/Tokens/Drucker – alles erfunden. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const www = path.join(root, 'assets', 'www');
const ha = require(path.join(www, 'ha.js'));
const library = require(path.join(www, 'library.js'));

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}

/* --- Adressen: http nur Heimnetz, fern nur https --- */
check('Adresse: LAN http ok',
  ha.haUrlProblem('http://192.168.1.10:8123', 'x') === null);
check('Adresse: homeassistant.local ok',
  ha.haUrlProblem('http://homeassistant.local:8123', 'x') === null);
check('Adresse: öffentliche http-Adresse abgelehnt',
  /https/.test(ha.haUrlProblem('http://ha.example.de:8123', 'x')));
check('Adresse: fern https ok',
  ha.haUrlProblem('https://ha.example.de', 'x') === null);
check('Adresse: ohne Schema wird Heimnetz-http',
  ha.haNormalizeUrl('192.168.1.10:8123') === 'http://192.168.1.10:8123');
check('Adresse: Unsinn abgelehnt',
  ha.haUrlProblem('http://', 'x') !== null);

/* --- Entitäten-Erkennung (Mock-Zustände wie /api/states) --- */
function ent(id, state, friendly) {
  return { entity_id: id, state: state,
    attributes: { friendly_name: friendly || id } };
}
const states = [
  ent('sensor.kobra_s1_status', 'printing', 'Kobra S1 Status'),
  ent('sensor.kobra_s1_print_progress', '42', 'Kobra S1 Fortschritt'),
  ent('sensor.kobra_s1_nozzle_temperature', '250'),
  ent('sensor.kobra_s1_bed_temperature', '70'),
  ent('sensor.kobra_s1_current_file_name', 'box.gcode'),
  ent('button.kobra_s1_pause_print', 'unknown'),
  ent('button.kobra_s1_resume_print', 'unknown'),
  ent('button.kobra_s1_cancel_print', 'unknown'),
  ent('sensor.kobra_3_v2_status', 'idle', 'Kobra 3 V2 Status'),
  ent('button.kobra_3_v2_pause', 'unknown'),
  ent('camera.kobra_3_v2_camera', 'idle', 'Kobra 3 V2 Kamera'),
  ent('camera.haustuer', 'idle', 'Haustür'),
  ent('sensor.wohnzimmer_temperatur', '21'),
  ent('sensor.anycubic_status', 'idle', 'Anycubic Status')
];
const discovered = ha.haDiscoverEntities(states);
check('Entitäten: Anycubic gefunden, fremde ignoriert',
  discovered.anycubic.length === 12 &&
  !discovered.anycubic.some(e => e.entity_id.includes('wohnzimmer')));
check('Entitäten: S1-Rollen erkannt',
  discovered.byPrinter.s1.status === 'sensor.kobra_s1_status' &&
  discovered.byPrinter.s1.progress ===
    'sensor.kobra_s1_print_progress' &&
  discovered.byPrinter.s1.pause === 'button.kobra_s1_pause_print' &&
  discovered.byPrinter.s1.resume === 'button.kobra_s1_resume_print' &&
  discovered.byPrinter.s1.cancel === 'button.kobra_s1_cancel_print');
check('Entitäten: K3 V2 + Kamera erkannt',
  discovered.byPrinter.k3v2.status === 'sensor.kobra_3_v2_status' &&
  discovered.cameras.length === 2);
check('Entitäten: unsichere Zuordnung gemeldet',
  discovered.uncertain.includes('sensor.anycubic_status'));
const merged = ha.haMergeMapping(
  { s1: { status: 'sensor.meine_wahl' }, k3v2: {} }, discovered);
check('Zuordnung: des Nutzers Wahl gewinnt, Rest auto',
  merged.s1.status === 'sensor.meine_wahl' &&
  merged.s1.pause === 'button.kobra_s1_pause_print');

/* --- Status-Parsing --- */
const status = ha.haParseStatus(states,
  ha.haMergeMapping({}, discovered).s1);
check('Status: druckt + Fortschritt + Temperaturen + Datei',
  status.state === 'printing' && status.progress === 42 &&
  status.nozzle === 250 && status.bed === 70 &&
  status.fileName === 'box.gcode' && status.online);
check('Status: ohne Zuordnung ehrlich null',
  ha.haParseStatus(states, {}) === null);
const idleStatus = ha.haParseStatus(
  [ent('sensor.kobra_s1_status', 'idle')],
  { status: 'sensor.kobra_s1_status' });
check('Status: bereit', idleStatus.state === 'idle' &&
  idleStatus.stateLabel === 'Bereit');

/* --- ACE-Slots aus Home Assistant --- */
const aceStates = [
  { entity_id: 'sensor.kobra_s1_ace_slot_1', state: 'PETG #112233',
    attributes: { friendly_name: 'Kobra S1 ACE Slot 1',
      remaining_percent: 62 } },
  { entity_id: 'sensor.kobra_s1_ace_slot_2', state: 'PLA',
    attributes: { friendly_name: 'Kobra S1 ACE Slot 2',
      color: [255, 0, 0] } },
  { entity_id: 'sensor.kobra_3_v2_ace_slot_1', state: 'ABS #00ff00',
    attributes: { friendly_name: 'Kobra 3 V2 ACE Slot 1' } },
  { entity_id: 'sensor.kobra_s1_status', state: 'idle',
    attributes: { friendly_name: 'Kobra S1 Status' } }
];
const aceS1 = ha.haParseAce(aceStates, 's1');
check('ACE HA: Slot-Sensoren Material/Farbe/Restmenge',
  aceS1.details && aceS1.slots.length === 2 &&
  aceS1.slots[0].material === 'PETG' &&
  aceS1.slots[0].color === '#112233' &&
  aceS1.slots[0].remaining === 62 &&
  aceS1.slots[1].material === 'PLA' &&
  aceS1.slots[1].color === '#ff0000');
const aceAttr = ha.haParseAce([
  { entity_id: 'sensor.kobra_s1_ace_spools', state: '4',
    attributes: { friendly_name: 'Kobra S1 ACE Spools', loaded_slot: 2,
      slots: [
        { slot: 1, material_type: 'PETG', color: 'aabbcc',
          consumables_percent: 41 },
        { slot_number: 3, type: 'TPU', rgb: [1, 2, 3] }] } }
], 's1');
check('ACE HA: Attribute slots + loaded_slot',
  aceAttr.slots.length === 2 && aceAttr.loadedSlot === '2' &&
  aceAttr.slots[0].remaining === 41 &&
  aceAttr.slots[1].material === 'TPU' &&
  aceAttr.slots[1].color === '#010203');
const aceSeparate = ha.haParseAce([
  { entity_id: 'sensor.kobra_s1_filament_slot_4_type', state: 'ASA',
    attributes: { friendly_name: 'Kobra S1 Filament Slot 4 Type' } },
  { entity_id: 'sensor.kobra_s1_filament_slot_4_color', state: '#123456',
    attributes: { friendly_name: 'Kobra S1 Filament Slot 4 Color' } }
], 's1');
check('ACE HA: getrennte Typ-/Farb-Sensoren zusammengeführt',
  aceSeparate.slots.length === 1 &&
  aceSeparate.slots[0].slot === '4' &&
  aceSeparate.slots[0].material === 'ASA' &&
  aceSeparate.slots[0].color === '#123456');
const aceNone = ha.haParseAce(states, 's1');
check('ACE HA: ohne Slot-Details ehrlich leer',
  aceNone.details === false && aceNone.slots.length === 0);
const statusAce = ha.haParseStatus(aceStates,
  { status: 'sensor.kobra_s1_status' }, 's1');
check('ACE HA: Status trägt ACE-Slots für Drucker-Ansicht',
  statusAce.aceSlots.length === 2 && statusAce.aceSource === 'ha');

/* --- Services finden + Daten bauen (Slot-Liste) --- */
const services = [
  { domain: 'light', services: { turn_on: {} } },
  { domain: 'anycubic_cloud', services: {
    print_and_upload_save_in_cloud: { fields: {
      config_entry: { required: true,
        selector: { config_entry: { integration: 'anycubic_cloud' } } },
      device_id: { required: false,
        selector: { device: { integration: 'anycubic_cloud' } } },
      printer_id: { required: false,
        selector: { number: { min: 0, step: 1 } } },
      slot_number: { required: false, example: [1, 2],
        selector: { object: {} } },
      uploaded_gcode_file: { required: true,
        selector: { file: { accept: '.gcode' } } } } },
    print_and_upload_no_cloud_save: { fields: {
      config_entry: { required: true,
        selector: { config_entry: {} } },
      device_id: { selector: { device: {} } },
      printer_id: { selector: { number: { min: 0, step: 1 } } },
      slot_number: { selector: { object: {} } },
      uploaded_gcode_file: { required: true,
        selector: { file: {} } } } },
    pause_print: { fields: { printer_id: {} } }
  } }
];
const found = ha.haFindServices(services);
check('Services: print_and_upload_* gefunden',
  found.domain === 'anycubic_cloud' &&
  found.printSave.service === 'print_and_upload_save_in_cloud' &&
  found.printNoSave.service === 'print_and_upload_no_cloud_save');
const built = ha.haBuildPrintData(found.printSave,
  { configEntry: 'entry1', deviceId: 'dev-s1', printerId: '42' },
  '0123456789abcdef0123456789abcdef', [2, 3]);
check('Service-Daten: file_id/config/device/Slot, printer_id Zahl',
  built.data.uploaded_gcode_file === '0123456789abcdef0123456789abcdef' &&
  built.data.device_id === 'dev-s1' &&
  built.data.config_entry === 'entry1' &&
  built.data.printer_id === 42 &&
  JSON.stringify(built.data.slot_number) === '[2,3]' &&
  built.missing.length === 0);
const builtMissing = ha.haBuildPrintData(found.printSave, {}, 'f', [1]);
check('Service-Daten: fehlende Angaben gemeldet',
  builtMissing.missing.includes('config_entry') &&
  builtMissing.missing.includes('device_id') &&
  !builtMissing.missing.includes('printer_id'));
check('Slots: Objekt-Slots gewinnen, extern leer',
  JSON.stringify(ha.haSlotList([{ slot: '2' }, { slot: '2' },
    { slot: '4' }], '1')) === '[2,4]' &&
  ha.haSlotList(null, 'extern').length === 0 &&
  JSON.stringify(ha.haSlotList(null, '3')) === '[3]');

/* --- Größenlimit ehrlich --- */
check('Größe: 20 MB abgelehnt mit Cloud-Empfehlung',
  /Cloud/.test(ha.haSizeProblem(20 * 1024 * 1024)));
check('Größe: 12 MB Warnung, 5 MB ok',
  ha.haSizeWarning(12 * 1024 * 1024) !== null &&
  ha.haSizeWarning(5 * 1024 * 1024) === null &&
  ha.haSizeProblem(5 * 1024 * 1024) === null);

/* --- Benachrichtigungs-Wechsel --- */
check('Wechsel: druckt -> fertig/pausiert/fehler',
  ha.haTransitionEvent('printing', 'finished') === 'fertig' &&
  ha.haTransitionEvent('printing', 'idle') === 'fertig' &&
  ha.haTransitionEvent('printing', 'paused') === 'pausiert' &&
  ha.haTransitionEvent('paused', 'failed') === 'fehler');
check('Wechsel: kein Fehlalarm ohne vorherigen Druck',
  ha.haTransitionEvent('idle', 'finished') === null &&
  ha.haTransitionEvent('unknown', 'paused') === null &&
  ha.haTransitionEvent('printing', 'printing') === null);

/* --- Sicherung enthält nie HA-Token/Einstellungen --- */
const backup = library.buildBackup({
  theme: 'dunkel',
  haSettings: { localUrl: 'http://192.168.1.10:8123',
    token: 'GEHEIM-TOKEN' },
  haToken: 'GEHEIM-TOKEN',
  printHistory: [{ id: 'h1', type: 'ha-start', note: 'ok',
    authorization: 'Bearer GEHEIM-TOKEN' }]
}, '2026-12-15T00:00:00Z');
const backupText = JSON.stringify(backup);
check('Sicherung: kein Token, keine HA-Einstellungen',
  !backupText.includes('GEHEIM-TOKEN') &&
  !backupText.includes('haSettings') &&
  backup.data.theme === 'dunkel');

/* --- Quelltext-Prüfungen: Token-Wege --- */
const haJs = fs.readFileSync(path.join(www, 'ha.js'), 'utf8');
const bridge = fs.readFileSync(path.join(root,
  'src/de/oskar/druckarchiv/Bridge.java'), 'utf8');
const haClient = fs.readFileSync(path.join(root,
  'src/de/oskar/druckarchiv/HaClient.java'), 'utf8');
const manifest = fs.readFileSync(path.join(root,
  'AndroidManifest.xml'), 'utf8');
check('Token: JS speichert ihn nicht (kein store/localStorage)',
  !/store\.set\([^)]*token/i.test(haJs) &&
  !/localStorage[^\n]*token/i.test(haJs));
check('Token: Passwort-Feld, wird nach Speichern geleert',
  haJs.includes('type="password" id="ha-token"') &&
  haJs.includes("tokenInput.value = ''"));
check('Token: kein Log in Java-Bridge/Client',
  !/Log\.[a-z]\(/.test(bridge) && !/Log\.[a-z]\(/.test(haClient) &&
  !/System\.out/.test(haClient));
check('Berechtigungen: Netz/Meldungen + Server (standardmäßig aus)',
  (manifest.match(/uses-permission/g) || []).length === 7 &&
  manifest.includes('POST_NOTIFICATIONS') &&
  manifest.includes('FOREGROUND_SERVICE_SPECIAL_USE') &&
  manifest.includes('RECEIVE_BOOT_COMPLETED') &&
  manifest.includes('WAKE_LOCK'));
check('Kein Anycubic-Secret/Cloud-Endpunkt in ha.js',
  !/cloud-universe|app[_-]?secret/i.test(haJs));

/* --- Ablauf-Mock: Upload getrennt von Start, Steuerung, Fehler --- */
const printersJs = fs.readFileSync(path.join(www, 'printers.js'), 'utf8');
const storage = {};
const history = [];
const notifications = [];
const requests = [];
let confirmOpts = null;
let infoShown = '';
const sandbox = {
  console: console,
  location: { hash: '#/s/x/0' },
  document: { getElementById: () => null, activeElement: null },
  store: {
    get: (k, fb) => (k in storage ? storage[k] : fb),
    set: (k, v) => { storage[k] = v; }
  },
  esc: s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  bottomNav: () => '',
  app: { innerHTML: '', querySelectorAll: () => [] },
  setInterval: () => 0,
  clearInterval: () => {},
  setTimeout: () => 0,
  DruckVerlauf: {
    add: e => { const entry = Object.assign({ id: 'h' + history.length }, e);
      history.push(entry); return entry; },
    updateResult: (id, result) => {
      const e = history.find(x => x.id === id);
      if (e) e.result = result;
    }
  },
  Android: {
    haConfig: () => JSON.stringify({ ok: true, configured: true,
      localUrl: 'http://192.168.1.10:8123', remoteUrl: '',
      notificationsAllowed: true }),
    haRequest: (id, kind, payload) => {
      requests.push({ id, kind, payload: JSON.parse(payload) });
    },
    showNotification: (t, text) => notifications.push(t + ' ' + text),
    haWatchConfigure: () => {},
    haWatchEvents: () => '[]',
    gcodeFileSize: () => 1024
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(printersJs, sandbox);
vm.runInContext(haJs, sandbox);
/* Dialoge abfangen statt DOM */
sandbox.showConfirm = opts => { confirmOpts = opts; };
sandbox.showInfo = (title, body) => { infoShown = title + body; };
sandbox.setSendHtml = html => { sandbox.__sendHtml = html; };

storage.haSettings = {
  mapping: { s1: { status: 'sensor.kobra_s1_status',
    pause: 'button.kobra_s1_pause_print',
    configEntry: 'entry1', deviceId: 'dev-s1', printerId: '42' }, k3v2: {} },
  notify: { enabled: true, background: false }, saveInCloud: true
};
const gcode = { gcodePath: '/files/gcode/box.gcode',
  gcodeName: 'box.gcode', gcodeSize: 2048, print_time_s: 3600,
  filament_g: 12.5 };
const cfg = { printer: 's1', material: 'PETG', aceSlot: '2',
  objects: [{ name: 'Box', slot: '2' }] };

sandbox.startHaFlow(gcode, cfg);
check('Ablauf: erst Upload-Bestätigung, kein Auto-Start',
  confirmOpts && /hochladen/.test(confirmOpts.confirmLabel) &&
  requests.length === 0);
confirmOpts.onConfirm();
check('Ablauf: Discovery (lesend) vor Upload, kein Upload/Start',
  requests.length === 1 && requests[0].kind === 'discovery');
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: true,
  states: [ent('sensor.kobra_s1_status', 'idle')],
  services: services, registry: {} }));
check('Ablauf: Upload an HA (startet nichts)',
  requests.length === 2 && requests[1].kind === 'upload' &&
  requests[1].payload.gcodeName === 'box.gcode');
sandbox.__haResult(requests[1].id, JSON.stringify({ ok: true,
  fileId: '0123456789abcdef0123456789abcdef', via: 'zuhause' }));
check('Ablauf: nach Upload Start-Knopf, noch kein Start-Aufruf',
  sandbox.__sendHtml.includes('ha-start-print') &&
  requests.length === 2 &&
  history.some(e => e.type === 'ha-upload' && e.result === 'gesendet'));
sandbox.askHaStart();
check('Ablauf: eine Bestätigung vor Start, Knopf Druck starten',
  confirmOpts.confirmLabel === 'Druck starten' &&
  confirmOpts.bodyHtml.includes('Bett frei und sauber') &&
  confirmOpts.bodyHtml.includes('Richtiger Drucker') &&
  confirmOpts.bodyHtml.includes('Filament passt') &&
  confirmOpts.bodyHtml.includes('Erste Schicht beobachten') &&
  !confirmOpts.bodyHtml.includes('checkbox'));
confirmOpts.onConfirm();
const startReq = requests[requests.length - 1];
check('Ablauf: genau ein print_and_upload mit Slot-Liste',
  startReq.kind === 'callService' &&
  startReq.payload.service === 'print_and_upload_save_in_cloud' &&
  startReq.payload.data.uploaded_gcode_file === '0123456789abcdef0123456789abcdef' &&
  startReq.payload.data.printer_id === 42 &&
  startReq.payload.data.device_id === 'dev-s1' &&
  startReq.payload.data.config_entry === 'entry1' &&
  JSON.stringify(startReq.payload.data.slot_number) === '[2]');
sandbox.__haResult(startReq.id, JSON.stringify({ ok: true }));
check('Ablauf: ha-start im Verlauf, aktiver Druck gemerkt',
  history.some(e => e.type === 'ha-start' &&
    e.result === 'gestartet') &&
  !!storage.activePrints.s1);

/* Fertig-Wechsel: Meldung + Verlauf aktualisiert */
sandbox.haObserveStatus('s1', 'finished', 'ha', 'box.gcode');
check('Meldung: fertig gemeldet + Verlauf fertig',
  notifications.some(n => n.includes('Druck fertig')) &&
  history.find(e => e.type === 'ha-start').result === 'fertig' &&
  !storage.activePrints.s1);

/* Steuerung: Pause über Button-Entität mit Bestätigung */
sandbox.askHaControl('s1', 'pause');
confirmOpts.onConfirm();
const pauseReq = requests[requests.length - 1];
check('Steuerung: button.press auf Pause-Entität',
  pauseReq.payload.domain === 'button' &&
  pauseReq.payload.data.entity_id === 'button.kobra_s1_pause_print');
sandbox.__haResult(pauseReq.id, JSON.stringify({ ok: true }));
check('Steuerung: ha-pause im Verlauf',
  history.some(e => e.type === 'ha-pause' && e.result === 'pausiert'));

/* Fehlerfall: HA nicht erreichbar beim Start -> kein Retry, Warnung */
sandbox.haSendState.fileId = 'fedcba9876543210fedcba9876543210';
sandbox.doHaStart();
const failReq = requests[requests.length - 1];
const before = requests.length;
sandbox.__haResult(failReq.id, JSON.stringify({ ok: false, status: 0,
  maybeSent: true,
  error: 'Home Assistant ist nicht erreichbar.' }));
check('Fehler: kein automatischer Retry, Prüfen-Hinweis',
  requests.length === before &&
  sandbox.__sendHtml.includes('Nicht gleich nochmal') &&
  history.some(e => e.type === 'ha-start' && e.result === 'fehler'));

/* Fehlerfall: Drucker druckt schon -> nichts senden */
requests.length = 0;
sandbox.startHaFlow(gcode, cfg);
confirmOpts.onConfirm();
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: true,
  states: [ent('sensor.kobra_s1_status', 'printing')],
  services: services, registry: {} }));
check('Fehler: laufender Druck blockiert Upload',
  requests.length === 1 &&
  sandbox.__sendHtml.includes('druckt schon'));

/* Fehlerfall: zu große Datei -> gar kein Dialog/Upload */
requests.length = 0;
confirmOpts = null;
sandbox.startHaFlow(Object.assign({}, gcode,
  { gcodeSize: 30 * 1024 * 1024 }), cfg);
check('Fehler: zu groß ehrlich abgelehnt',
  requests.length === 0 && /zu groß/.test(infoShown));


/* --- v2.3: Status maximal (Schicht/Restzeit/Ende/Temperaturen/
   Lüfter/Geschwindigkeit/Flow) --- */
const richStates = [
  ent('sensor.kobra_s1_status', 'printing', 'Kobra S1 Status'),
  ent('sensor.kobra_s1_print_progress', '42'),
  ent('sensor.kobra_s1_current_layer', '132'),
  ent('sensor.kobra_s1_total_layers', '300'),
  { entity_id: 'sensor.kobra_s1_remaining_time', state: '97',
    attributes: { friendly_name: 'Kobra S1 Restzeit',
      unit_of_measurement: 'min' } },
  ent('sensor.kobra_s1_current_file_name', 'box.gcode'),
  ent('sensor.kobra_s1_nozzle_temperature', '248'),
  ent('sensor.kobra_s1_nozzle_target_temperature', '250'),
  ent('sensor.kobra_s1_bed_temperature', '69'),
  ent('sensor.kobra_s1_bed_target_temperature', '70'),
  ent('sensor.kobra_s1_chamber_temperature', '38'),
  ent('sensor.kobra_s1_fan_speed', '80'),
  { entity_id: 'sensor.kobra_s1_print_speed', state: '120',
    attributes: { friendly_name: 'Kobra S1 Speed',
      unit_of_measurement: 'mm/s' } },
  ent('sensor.kobra_s1_flow_rate', '95'),
  { entity_id: 'binary_sensor.kobra_s1_online', state: 'on',
    attributes: { friendly_name: 'Kobra S1 Online' } },
  { entity_id: 'sensor.kobra_s1_ace_slot_2', state: 'PETG #112233',
    attributes: { friendly_name: 'Kobra S1 ACE Slot 2',
      remaining_percent: 62, active: true } }
];
const richMap = ha.haMergeMapping({}, ha.haDiscoverEntities(richStates)).s1;
const richNow = Date.parse('2026-12-15T14:00:00');
const rich = ha.haParseStatus(richStates, richMap, 's1', richNow);
check('v2.3 Status: Schicht/Restzeit/Ende aus Minuten-Einheit',
  rich.layer === 132 && rich.totalLayers === 300 &&
  rich.remainingSec === 97 * 60 &&
  rich.etaTs === richNow + 97 * 60 * 1000);
check('v2.3 Status: Ist+Ziel-Temperaturen + Kammer',
  rich.nozzle === 248 && rich.nozzleTarget === 250 &&
  rich.bed === 69 && rich.bedTarget === 70 && rich.chamber === 38);
check('v2.3 Status: Lüfter/Geschwindigkeit/Flow + online + Datei',
  rich.fan === 80 && rich.speed === 120 && rich.speedUnit === 'mm/s' &&
  rich.flow === 95 && rich.online && rich.fileName === 'box.gcode');
check('v2.3 ACE: aktiver Slot markiert',
  rich.aceActiveSlot === '2' && rich.aceSlots[0].active === true);
check('v2.3 Dauer: Uhrzeit- und Textformate',
  ha.haParseDurationSec('1:37:00') === 5820 &&
  ha.haParseDurationSec('1:37') === 5820 &&
  ha.haParseDurationSec('1h 20m') === 4800 &&
  ha.haParseDurationSec('90', 'min') === 5400 &&
  ha.haParseDurationSec('unbekannt') === null);
const etaStatus = ha.haParseStatus([
  ent('sensor.kobra_s1_status', 'printing'),
  ent('sensor.kobra_s1_finish_time', '2026-12-15T16:30:00')
], { status: 'sensor.kobra_s1_status',
  eta: 'sensor.kobra_s1_finish_time' }, 's1', richNow);
check('v2.3 Status: Ende-Zeitstempel -> Restzeit abgeleitet',
  etaStatus.etaTs === Date.parse('2026-12-15T16:30:00') &&
  etaStatus.remainingSec === 9000);
const sparse = ha.haParseStatus(
  [ent('sensor.kobra_s1_status', 'printing')],
  { status: 'sensor.kobra_s1_status' }, 's1', richNow);
check('v2.3 Status: Fehlendes bleibt ehrlich null',
  sparse.progress === null && sparse.layer === null &&
  sparse.remainingSec === null && sparse.fan === null &&
  sparse.nozzleTarget === null && sparse.source === 'ha');

/* --- v2.3: Diagnose-Liste ohne Geheimnisse --- */
const diag = ha.haDiagnosticList(richStates.concat([
  { entity_id: 'camera.kobra_s1_camera', state: 'idle',
    attributes: { friendly_name: 'Kobra S1 Kamera',
      entity_picture: '/api/camera_proxy/x?token=GEHEIM',
      access_token: 'GEHEIM' } }
]), services, { via: 'fern', fallbackUsed: true,
  checks: [{ label: 'Adresse zuhause', ok: false, detail: 'Timeout' },
    { label: 'Adresse fern', ok: true, detail: 'ok' }] });
check('v2.3 Diagnose: Entitäten mit Rolle/Zustand, Kamera, Aktion',
  diag.entities.some(e => e.role === 'remaining' &&
    e.roleLabel === 'Restzeit') &&
  diag.cameras.length === 1 && diag.uploadStart.found &&
  diag.uploadStart.label.includes('print_and_upload'));
check('v2.3 Diagnose: via fern + Fallback + Einzelprüfungen',
  diag.via === 'fern' && diag.fallbackUsed &&
  /fern/.test(diag.viaText) && /Ersatz/.test(diag.viaText) &&
  diag.checks.length === 2 && diag.checks[0].ok === false);
check('v2.3 Diagnose: keine Tokens in Attributen',
  !JSON.stringify(diag).includes('GEHEIM'));

/* --- v2.3: Fehlertexte je errorKind + via --- */
const errCases = [
  ['unreachable', /nicht erreichbar/], ['auth', /Token/],
  ['integration_missing', /Integration/],
  ['entities_missing', /Entitäten fehlen/],
  ['too_large', /zu groß/], ['not_configured', /nicht eingerichtet/]
];
errCases.forEach(([kind, re]) => {
  const t = ha.haErrorText({ ok: false, errorKind: kind,
    error: 'roh' });
  check('v2.3 Fehlertext ' + kind + ' deutsch + nächster Schritt',
    re.test(t.text) && t.next.length > 20 && t.full.includes(t.next));
});
check('v2.3 Fehlertext: unbekannt behält HA-Meldung',
  ha.haErrorText({ ok: false, error: 'Komischer Fehler.' })
    .text === 'Komischer Fehler.');
check('v2.3 via: zuhause/fern/Fallback, fehlend leer',
  /zuhause/.test(ha.haViaText({ via: 'zuhause' })) &&
  /fern/.test(ha.haViaText({ via: 'fern', fallbackUsed: true })) &&
  ha.haViaText({}) === '');

/* --- v2.3: ACE-Sync-Vorschlag + Anwendung --- */
const spoolsBefore = [
  { id: 'sp1', material: 'PLA', colorName: 'Rot', colorHex: '#ff0000',
    manufacturer: 'Anycubic', totalG: 1000, remainingG: 500,
    aceSlot: '2' },
  { id: 'sp9', material: 'ABS', colorName: '', colorHex: '#111111',
    manufacturer: 'X', totalG: 750, remainingG: 750, aceSlot: '' }
];
const proposal = ha.haAceSyncProposal([
  { slot: '2', material: 'PETG', color: '#112233', remaining: 62,
    active: true },
  { slot: '3', material: 'TPU', color: '#00ff00', remaining: 40 }
], spoolsBefore, {});
check('v2.3 ACE-Sync: Konflikt + neu anlegen im Vorschlag',
  proposal[0].action === 'aktualisieren' && proposal[0].conflict &&
  proposal[0].spoolId === 'sp1' &&
  proposal[1].action === 'neu anlegen');
let idSeq = 0;
const applied = ha.haApplyAceSync(spoolsBefore, proposal,
  () => 'neu' + (++idSeq));
const updated = applied.spools.find(x => x.id === 'sp1');
check('v2.3 ACE-Sync: Hersteller/Gesamtgewicht bleiben, Rest aus %',
  updated.manufacturer === 'Anycubic' && updated.totalG === 1000 &&
  updated.material === 'PETG' && updated.remainingG === 620 &&
  applied.slotToSpool['2'] === 'sp1' &&
  applied.slotToSpool['3'] === 'neu1' &&
  applied.spools.find(x => x.id === 'sp9').remainingG === 750);
check('v2.3 ACE-Sync: Zuordnung Slot->Spule wird genutzt',
  ha.haAceSyncProposal([{ slot: '4', material: 'PETG' }],
    spoolsBefore, { '4': 'sp9' })[0].spoolId === 'sp9');

/* --- v2.3: Kamera-Auswahl --- */
const cams = [ent('camera.haustuer', 'idle'),
  ent('camera.kobra_3_v2_camera', 'idle')];
check('v2.3 Kamera: Auswahl gemerkt, sonst Anycubic bevorzugt',
  ha.haChooseCamera(cams, 'camera.haustuer').entityId ===
    'camera.haustuer' &&
  ha.haChooseCamera(cams, '').entityId === 'camera.kobra_3_v2_camera');
check('v2.3 Kamera: verschwundene Auswahl ehrlich gemeldet',
  ha.haChooseCamera(cams, 'camera.weg').missingSelected === true &&
  ha.haChooseCamera([], '').entityId === '');

/* --- v2.3: Verlauf-Schnellstart-Bedingungen --- */
const myFilesMock = [
  { id: 'g1', name: 'box.gcode', format: 'GCODE', missing: false,
    internalName: 'g1_box.gcode', size: 1234 },
  { id: 'm1', name: 'halter.stl', format: 'STL', missing: false,
    internalName: 'm1_halter.stl' },
  { id: 'm2', name: 'weg.stl', format: 'STL', missing: true,
    internalName: 'm2_weg.stl' }
];
check('v2.3 Schnellstart: importierter G-Code erneut senden',
  ha.haHistoryQuickStart({ fileName: 'box.gcode' },
    { myFiles: myFilesMock }).kind === 'gcode');
check('v2.3 Schnellstart: gesliceter G-Code nur wenn Datei da',
  ha.haHistoryQuickStart({ fileName: 'x.gcode', gcodePath: '/x' },
    { myFiles: [], gcodeExists: true }).available &&
  !ha.haHistoryQuickStart({ fileName: 'x.gcode', gcodePath: '/x' },
    { myFiles: [], gcodeExists: false }).available);
check('v2.3 Schnellstart: Modell erneut slicen (eigene + Archiv)',
  ha.haHistoryQuickStart({ fileName: 'h.gcode',
      note: 'Modell: halter.stl' }, { myFiles: myFilesMock })
    .kind === 'slice-my' &&
  ha.haHistoryQuickStart({ fileName: 'h.gcode',
      modelName: 'archiv.stl' },
    { myFiles: [], archiveEntries: [{ p: { id: 'p1' },
      f: { name: 'archiv.stl' }, i: 2 }] }).kind === 'slice-archive');
check('v2.3 Schnellstart: fehlende Datei ehrlich abgelehnt',
  /nicht mehr/.test(ha.haHistoryQuickStart(
    { fileName: 'weg.gcode' }, { myFiles: myFilesMock }).reason) &&
  /nicht mehr/.test(ha.haHistoryQuickStart(
    { fileName: 'w.gcode', modelName: 'weg.stl' },
    { myFiles: myFilesMock }).reason));

/* --- v2.3: Slot-Auswahl in Start-Bestätigung + Wahl gemerkt --- */
sandbox.haSendState.fileId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
sandbox.haSendState.slots = [2];
sandbox.askHaStart();
check('v2.3 Start: Slot-Auswahl in Start-Bestätigung',
  confirmOpts.bodyHtml.includes('id="ha-start-slot"') &&
  confirmOpts.bodyHtml.includes('ACE-Slot 2') &&
  confirmOpts.bodyHtml.includes('Bett frei und sauber'));
sandbox.haSendState.selectedSlot = '3';
sandbox.doHaStart();
const slotReq = requests[requests.length - 1];
check('v2.3 Start: gewählter Slot gesendet + Wahl gemerkt',
  JSON.stringify(slotReq.payload.data.slot_number) === '[3]' &&
  storage.haSettings.last.aceSlot === '3' &&
  storage.haSettings.last.printer === 's1' &&
  storage.haSettings.last.material === 'PETG');
sandbox.__haResult(slotReq.id, JSON.stringify({ ok: true,
  via: 'fern', fallbackUsed: true }));


/* --- v2.3 Einstellungen: Meldungs-Filter je Ereignis --- */
check('Meldungs-Filter: einzeln an/aus, Hauptschalter gewinnt',
  ha.haNotifyEventEnabled({ notify: { enabled: true,
    events: { fertig: false } } }, 'fertig') === false &&
  ha.haNotifyEventEnabled({ notify: { enabled: true,
    events: { fertig: false } } }, 'fehler') === true &&
  ha.haNotifyEventEnabled({ notify: { enabled: false,
    events: {} } }, 'fertig') === false &&
  ha.haNotifyEventEnabled({ notify: { enabled: true } },
    'pausiert') === true);
storage.haSettings.notify.events = { fertig: false,
  pausiert: true, fehler: true };
const notifyBefore = notifications.length;
sandbox.haObserveStatus('k3v2', 'printing', 'ha', 'x.gcode');
sandbox.haObserveStatus('k3v2', 'finished', 'ha', 'x.gcode');
check('Meldungs-Filter: fertig aus = keine Meldung, Verlauf bleibt',
  notifications.length === notifyBefore &&
  history.some(e => e.result === 'fertig'));
storage.haSettings.notify.events.fertig = true;
sandbox.haObserveStatus('k3v2', 'printing', 'ha', 'x.gcode');
sandbox.haObserveStatus('k3v2', 'finished', 'ha', 'x.gcode');
check('Meldungs-Filter: fertig an = Meldung kommt wieder',
  notifications.length === notifyBefore + 1);


/* --- Geführter HA-Testdruck --- */
const testBlockers = ha.haTestPrintBlockers({
  configured: true, connectionOk: false, fileName: '',
  printerState: 'printing', uploaded: false
});
check('Testdruck: nur echte Blocker deutsch, keine Haken-Blockade',
  testBlockers.length === 4 &&
  testBlockers.some(b => b.includes('Verbindung')) &&
  testBlockers.some(b => b.includes('druckt schon')) &&
  !testBlockers.some(b => b.includes('Bett frei')) &&
  !testBlockers.some(b => b.includes('Checkliste')));
check('Testdruck: bereit nach Upload, ohne Haken',
  ha.haTestPrintBlockers({
    configured: true, connectionOk: true, fileName: 'test.gcode',
    printerState: 'idle', uploaded: true
  }).length === 0);
check('Testdruck: Schritte ohne Checkliste, eine Bestätigung',
  ha.haTestPrintSteps({}).map(s => s.id).join(',') ===
    'connection,file,upload,start,watch' &&
  ha.haTestPrintSteps({})[3].label.includes('Druck starten') &&
  ha.HA_START_CONFIRM_POINTS.length === 4);
check('Testdruck: kleinste G-Codes zuerst, fehlende raus',
  ha.haTestGcodeCandidates([
    { id: '1', name: 'gross.gcode', format: 'GCODE', size: 900,
      internalName: 'a' },
    { id: '2', name: 'klein.gcode', format: 'GCODE', size: 10,
      internalName: 'b' },
    { id: '3', name: 'weg.gcode', format: 'GCODE', size: 1,
      internalName: 'c', missing: true },
    { id: '4', name: 'box.stl', format: 'STL', size: 1,
      internalName: 'd' }
  ])[0].name === 'klein.gcode');
const haSrc = fs.readFileSync(path.join(www, 'ha.js'), 'utf8');
check('Testdruck UI: XYZ-Wuerfel, kein Auto-Start, keine Haken',
  haSrc.includes('XYZ-Würfel') &&
  haSrc.includes('startet nichts von allein') &&
  !haSrc.includes('data-ha-start-check') &&
  !haSrc.includes('data-ha-test-check') &&
  !haSrc.includes('Checkliste offen') &&
  haSrc.includes("confirmLabel: 'Druck starten'"));
/* Regression 2.10.15: gefuehrter Testdruck nach Upload darf
   nicht mehr an Haken scheitern (showConfirm schliesst den
   Dialog vor onConfirm, die alte Checkbox-Abfrage fand 0
   Boxen und blockierte immer). Eine Bestätigung startet. */
sandbox.haTestState.guidedTest = true;
sandbox.haTestState.freshStatusOk = true;
sandbox.haSendState.fileId = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
sandbox.haState.status.s1 = { state: 'idle',
  stateLabel: 'Bereit' };
infoShown = '';
const reqBeforeGuided = requests.length;
sandbox.askHaStart();
check('Regression: Testdruck eine Bestätigung, keine Checkboxen',
  confirmOpts && confirmOpts.confirmLabel === 'Druck starten' &&
  confirmOpts.bodyHtml.includes('Bett frei') &&
  !confirmOpts.bodyHtml.includes('checkbox') &&
  !confirmOpts.bodyHtml.includes('Diagnose kopieren'));
confirmOpts.onConfirm();
check('Regression: Druck starten sendet genau einen Start',
  requests.length === reqBeforeGuided + 1 &&
  requests[requests.length - 1].kind === 'callService' &&
  !infoShown.includes('Checkliste'));
sandbox.__haResult(requests[requests.length - 1].id,
  JSON.stringify({ ok: true }));
sandbox.haTestState.guidedTest = false;
sandbox.haTestState.freshStatusOk = false;

check('Testdruck: unbekannter Status blockiert Start',
  ha.haTestPrintBlockers({
    configured: true, connectionOk: true, fileName: 'test.gcode',
    printerState: 'unknown', printerName: 'Mein S1',
    printerRawState: 'unknown', uploaded: true
  }).some(b => b.includes('Mein S1 ist nicht bereit')));
check('Testdruck: offline/Fehler blockiert, fertig erlaubt',
  ha.haTestPrintBlockers({
    configured: true, connectionOk: true, fileName: 't.gcode',
    printerState: 'offline', uploaded: true
  }).length > 0 &&
  ha.haTestPrintBlockers({
    configured: true, connectionOk: true, fileName: 't.gcode',
    printerState: 'finished', uploaded: true
  }).length === 0);

/* --- v2.10.3: Endlos-Laden / fehlende Status-Entität / Diagnose --- */
check('Zeitlimit Status 8-12 Sek.',
  ha.HA_STATUS_TIMEOUT_MS >= 8000 && ha.HA_STATUS_TIMEOUT_MS <= 12000 &&
  ha.HA_REQUEST_TIMEOUTS_MS.states === ha.HA_STATUS_TIMEOUT_MS);
const timeoutText = ha.haErrorText({ ok: false, status: 0,
  errorKind: 'timeout', error: 'roh' });
check('Timeout-Fehler deutsch + nächster Schritt',
  /Zeitlimit/.test(timeoutText.full) &&
  /Erneut versuchen|Verbindung prüfen/.test(timeoutText.full));
check('HTTP-Fehler verständlich deutsch',
  /Token abgelehnt/.test(ha.haHttpText(401)) &&
  /nicht gefunden/.test(ha.haHttpText(404)) &&
  /Interner Fehler/.test(ha.haHttpText(500)) &&
  /Keine HTTP-Antwort/.test(ha.haHttpText(0)));
const diagText = ha.haDiagnosisText({ configured: true,
  localUrl: 'http://192.168.1.10:8123', remoteUrl: '',
  reachable: true, tokenOk: true, httpStatus: 200,
  counts: { total: 120, anycubic: 0, cameras: 2 },
  missingPrinters: ['Kobra S1 Combo', 'Kobra 3 V2'],
  rolesByPrinter: { s1: {}, k3v2: { status: 'sensor.x_status' } },
  uncertain: ['sensor.anycubic_status'],
  error: 'Bearer GEHEIM-TOKEN token=GEHEIM-TOKEN' });
check('Diagnose kopierbar: Adresse/Zahlen/Rollen, kein Token-Feld',
  diagText.includes('192.168.1.10:8123') &&
  diagText.includes('erreichbar: ja') &&
  !/token/i.test(diagText) &&
  diagText.includes('Entitäten gesamt: 120') &&
  diagText.includes('Anycubic-Entitäten: 0') &&
  diagText.includes('Kamera-Entitäten: 2') &&
  diagText.includes('Keine passende Status-Entität') &&
  diagText.includes('sensor.x_status') &&
  diagText.includes('sensor.anycubic_status'));
check('Diagnose ohne Token/Secrets',
  !diagText.includes('GEHEIM-TOKEN'));
check('Erkennung: umbenannt S1/K3 V2 mit Drucker-Wort',
  ha.haIsAnycubicEntity(ent('sensor.s1_status', 'idle', 'S1 Status')) &&
  ha.haGuessPrinter(ent('sensor.s1_status', 'idle', 'S1 Status')) === 's1' &&
  ha.haGuessPrinter(ent('sensor.k3_v2_status', 'idle',
    'K3 V2 Status')) === 'k3v2');
check('Erkennung: Raum-Sensor S1 Temperatur kein Drucker',
  !ha.haIsAnycubicEntity(ent('sensor.s1_temperatur', '21',
    'S1 Temperatur')));
check('Erkennung: Hersteller/Modell in Attributen',
  ha.haIsAnycubicEntity({ entity_id: 'sensor.drucker_status',
    state: 'idle', attributes: { friendly_name: 'Drucker Status',
      manufacturer: 'Anycubic', model: 'Kobra S1' } }));
const renamed = [ent('sensor.s1_print_status', 'printing', 'S1 Status'),
  ent('sensor.fremder_drucker_status', 'idle', 'Fremder Drucker Status')];
const renamedDisc = ha.haDiscoverEntities(renamed);
check('Erkennung: Kandidat nur manuell, keine Fehlzuordnung',
  renamedDisc.byPrinter.s1.status === 'sensor.s1_print_status' &&
  renamedDisc.candidates.some(e =>
    e.entity_id === 'sensor.fremder_drucker_status') &&
  !renamedDisc.anycubic.some(e =>
    e.entity_id === 'sensor.fremder_drucker_status'));
check('Status: Auto-Entität auch ohne gespeicherte Zuordnung',
  ha.haParseStatus(states, {}, 's1').state === 'printing');

/* Fehlende Status-Entität: HA antwortet, Status null -> kein Laden */
sandbox.haState.error = '';
sandbox.haApplyStates([ent('sensor.wohnzimmer_temperatur', '21'),
  ent('camera.haustuer', 'idle', 'Haustür')]);
let overview = sandbox.haOverviewInnerHtml();
check('Übersicht: fehlende Entität ehrlich statt Endlos-Laden',
  overview.includes('erreichbar, aber kein Drucker-Status') &&
  overview.includes('Entitäten gesamt: 2') &&
  overview.includes('Anycubic: 0') &&
  overview.includes('Kameras: 1') &&
  overview.includes('data-ha-retry') &&
  overview.includes('data-ha-mapping') &&
  overview.includes('data-ha-diagnose') &&
  !overview.includes('wird über Home Assistant geladen'));
check('Diagnose-Input: erreichbar/Token/Zahlen/Rollen',
  (() => { const d = sandbox.haDiagnosisInput();
    return d.reachable === true && d.tokenOk === true &&
      d.counts.total === 2 && d.counts.anycubic === 0 &&
      d.missingPrinters.length === 2; })());

/* Cache: letzter bekannter Stand mit Zeitstempel */
sandbox.haApplyStates(states);
check('Cache: letzter Stand gespeichert',
  !!storage.haStatusCache && !!storage.haStatusCache.updatedAt &&
  storage.haStatusCache.status.s1.state === 'printing');
sandbox.haState.status = {};
sandbox.haState.states = null;
sandbox.haState.error = 'Home Assistant ist nicht erreichbar.';
overview = sandbox.haOverviewInnerHtml();
check('Übersicht: Fehler + Cache mit Zeitstempel + Retry',
  overview.includes('Erneut versuchen') &&
  overview.includes('Letzter bekannter Stand von') &&
  overview.includes('nicht aktuell') &&
  !overview.includes('wird über Home Assistant geladen'));

/* Timeout: Java-Antwort bleibt aus -> Fehler statt Laden */
const timers = [];
sandbox.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
sandbox.clearTimeout = () => {};
sandbox.haState.error = '';
sandbox.haState.loading = false;
sandbox.haRefreshStatus(true);
check('Timeout: Timer mit Status-Zeitlimit gesetzt',
  timers.length === 1 && timers[0].ms === ha.HA_STATUS_TIMEOUT_MS &&
  sandbox.haState.loading === true);
timers[0].fn();
check('Timeout: Laden endet, deutscher Fehler, Diagnose-Daten',
  sandbox.haState.loading === false &&
  /Zeitlimit/.test(sandbox.haState.error) &&
  sandbox.haState.reachable === false &&
  sandbox.haState.tokenOk === null);
overview = sandbox.haOverviewInnerHtml();
check('Übersicht nach Timeout: Retry/Diagnose, kein Laden',
  overview.includes('Erneut versuchen') &&
  overview.includes('Verbindung prüfen / Diagnose') &&
  !overview.includes('wird über Home Assistant geladen'));
check('Quelle: Diagnose kopierbar + Buttons verdrahtet',
  haSrc.includes('data-ha-copy-diag') &&
  haSrc.includes('haDiagnosisText(haDiagnosisInput())') &&
  haSrc.includes('bindHaActionButtons(document)'));


/* --- v2.10.4: Screenshot-Fall + Attribute + Kandidaten --- */
const shotS1 = ha.haParseStatus([
  ent('sensor.kobra_s1_status', 'unknown', 'Kobra S1 Combo Status'),
  ent('sensor.kobra_s1_print_progress', '100')
], {}, 's1');
check('Screenshot S1: Unbekannt ohne irreführende 100 %',
  shotS1.state === 'unknown' && shotS1.progress === null &&
  shotS1.nozzle === null &&
  !sandbox.haStatusBits(shotS1).join(' ').includes('100 %'));
const shotK3 = ha.haParseStatus([
  ent('sensor.kobra_3_v2_status', 'unavailable'),
  ent('sensor.kobra_3_v2_print_progress', '100'),
  ent('sensor.kobra_3_v2_nozzle_temperature', '210')
], {}, 'k3v2');
check('Screenshot K3: unavailable = klar Offline, keine Alt-Werte',
  shotK3.state === 'offline' && shotK3.stateLabel === 'Offline' &&
  shotK3.online === false && shotK3.progress === null &&
  shotK3.nozzle === null &&
  sandbox.haStatusBits(shotK3)[0] === 'Offline');
check('Alt-Cache: unbekannt + 100 % wird bereinigt',
  ha.haSanitizeStatus({ state: 'unknown', stateLabel: 'Unbekannt',
    online: true, progress: 100, remainingSec: 60 }).progress === null);
check('Statuswerte: Enum/offline-Varianten',
  ha.haStateClass('PrintStatus.PAUSED') === 'paused' &&
  ha.haStateClass('disconnected') === 'offline' &&
  ha.haStateClass('unavailable') === 'offline' &&
  ha.haStateClass('') === 'unknown' &&
  ha.haStateClass('online') === 'unknown');

const camAttr = ha.haParseStatus([
  ent('sensor.kobra_s1_status', 'unknown'),
  { entity_id: 'camera.kobra_s1_camera', state: 'idle',
    attributes: { friendly_name: 'Kobra S1 Kamera',
      print_status: 'printing', print_progress: 37,
      nozzle_temp: 249, nozzle_target_temperature: 250,
      bed_temperature: 69, chamber_temp: 36,
      access_token: 'GEHEIM' } }
], {}, 's1');
check('Attribute Kamera: Status/Fortschritt/Temperaturen gelesen',
  camAttr.state === 'printing' && camAttr.progress === 37 &&
  camAttr.nozzle === 249 && camAttr.nozzleTarget === 250 &&
  camAttr.bed === 69 && camAttr.chamber === 36 && camAttr.online);
const binAttr = ha.haParseStatus([
  { entity_id: 'binary_sensor.kobra_3_v2_online', state: 'on',
    attributes: { friendly_name: 'Kobra 3 V2 Online',
      device_status: 'idle', print_progress: 100,
      extruder_temperature: 24, hotbed_temp: 23,
      enclosure_temperature: 22 } }
], {}, 'k3v2');
check('Attribute binary_sensor: bereit + Temperaturen, kein Alt-%',
  binAttr.state === 'idle' && binAttr.progress === null &&
  binAttr.nozzle === 24 && binAttr.bed === 23 &&
  binAttr.chamber === 22 && binAttr.online);
const nestedAttr = ha.haParseStatus([
  { entity_id: 'sensor.kobra_s1_printer', state: 'unknown',
    attributes: { friendly_name: 'Kobra S1 Combo',
      printer: { status: 'paused',
        nozzle_temperature: { current: 210, target: 215 },
        nozzle_target_temperature: 215, bed_temp: 60,
        print_progress: 55 } } }
], {}, 's1');
check('Attribute verschachtelt/Wert-Objekt gelesen',
  nestedAttr.state === 'paused' && nestedAttr.progress === 55 &&
  nestedAttr.nozzle === 210 && nestedAttr.nozzleTarget === 215 &&
  nestedAttr.bed === 60);
const manualCam = ha.haParseStatus([
  { entity_id: 'camera.meine_kamera', state: 'streaming',
    attributes: { friendly_name: 'Meine Kamera',
      print_status: 'printing', nozzle_temp: 240,
      print_progress: 12 } }
], { status: 'camera.meine_kamera' }, 's1');
check('Manuell zugeordnete Kamera: Attribut statt Kamera-Zustand',
  manualCam.state === 'printing' && manualCam.nozzle === 240 &&
  manualCam.progress === 12);

const variantDisc = ha.haDiscoverEntities([
  { entity_id: 'sensor.kobra_s1_nozzle', state: '248',
    attributes: { friendly_name: 'Kobra S1 Düse',
      unit_of_measurement: '°C' } },
  { entity_id: 'sensor.kobra_s1_bed', state: '69',
    attributes: { friendly_name: 'Kobra S1 Bett',
      unit_of_measurement: '°C' } },
  ent('sensor.kobra_s1_chamber', '36'),
  ent('sensor.kobra_s1_percent_complete', '42'),
  ent('sensor.kobra_s1_extruder_temperature', '247'),
  ent('sensor.kobra_s1_ace_slot_1_humidity', '40')
]);
check('Rollen-Varianten: Düse/Bett/Kammer ohne temp, Prozent',
  variantDisc.byPrinter.s1.nozzle === 'sensor.kobra_s1_nozzle' &&
  variantDisc.byPrinter.s1.bed === 'sensor.kobra_s1_bed' &&
  variantDisc.byPrinter.s1.chamber === 'sensor.kobra_s1_chamber' &&
  variantDisc.byPrinter.s1.progress ===
    'sensor.kobra_s1_percent_complete' &&
  variantDisc.uncertain.includes(
    'sensor.kobra_s1_extruder_temperature'));
const fraction = ha.haParseStatus([
  ent('sensor.kobra_s1_status', 'printing'),
  ent('sensor.kobra_s1_progress', '0.42')
], {}, 's1');
check('Fortschritt als Anteil 0,42 = 42 %',
  fraction.progress === 42);

const foreign = ha.haParseStatus([
  ent('sensor.kobra_s1_status', 'unknown'),
  { entity_id: 'sensor.fremder_drucker', state: 'printing',
    attributes: { friendly_name: 'Fremder Drucker',
      print_status: 'printing', nozzle_temp: 200 } }
], {}, 's1');
check('Keine Fehlzuordnung: fremde Attribute werden ignoriert',
  foreign.state === 'unknown' && foreign.nozzle === null);
const unclearOnly = [
  ent('sensor.anycubic_status', 'printing', 'Anycubic Status'),
  ent('sensor.anycubic_nozzle_temperature', '200')
];
check('Keine Fehlzuordnung: Drucker unklar = kein Status',
  ha.haParseStatus(unclearOnly, {}, 's1') === null &&
  ha.haCandidateLines(unclearOnly, {})
    .some(l => l.includes('Drucker unklar') &&
      l.includes('sensor.anycubic_status')));
const acePercent = ha.haParseStatus([
  ent('sensor.kobra_s1_status', 'printing'),
  { entity_id: 'sensor.kobra_s1_ace_slot_1', state: 'PETG',
    attributes: { friendly_name: 'Kobra S1 ACE Slot 1',
      percent: 62 } }
], {}, 's1');
check('Keine Fehlzuordnung: ACE-Prozent ist kein Fortschritt',
  acePercent.progress === null);
const conflict = ha.haParseStatus([
  ent('sensor.kobra_s1_status', 'printing'),
  { entity_id: 'camera.kobra_s1_camera', state: 'idle',
    attributes: { friendly_name: 'Kobra S1 Kamera',
      nozzle_temp: 240 } },
  { entity_id: 'binary_sensor.kobra_s1_online', state: 'on',
    attributes: { friendly_name: 'Kobra S1 Online',
      nozzle_temp: 200 } }
], {}, 's1');
check('Widersprüchliche Attribut-Temperaturen werden verworfen',
  conflict.state === 'printing' && conflict.nozzle === null);
const offlineEnt = ha.haParseStatus([
  ent('sensor.kobra_s1_status', 'printing'),
  ent('sensor.kobra_s1_print_progress', '80'),
  ent('sensor.kobra_s1_nozzle_temperature', '250'),
  { entity_id: 'binary_sensor.kobra_s1_online', state: 'off',
    attributes: { friendly_name: 'Kobra S1 Online' } }
], {}, 's1');
check('Online-Entität aus = Offline trotz Alt-Status/-Werten',
  offlineEnt.state === 'offline' && offlineEnt.progress === null &&
  offlineEnt.nozzle === null && !offlineEnt.online);

const manualStates = [
  ent('sensor.kobra_s1_status', 'printing'),
  ent('sensor.kobra_s1_print_progress', '42'),
  ent('sensor.meine_wahl_status', 'idle', 'Meine Wahl Status')
];
check('Manuelle Zuordnung gewinnt über Auto-Erkennung',
  ha.haParseStatus(manualStates,
    { status: 'sensor.meine_wahl_status' }, 's1').state === 'idle');
check('Manuelles „keine“ bleibt leer (kein Auto-Ersatz)',
  ha.haParseStatus(manualStates,
    { status: 'sensor.kobra_s1_status', progress: '' }, 's1')
    .progress === null &&
  ha.haMergeMapping({ s1: { progress: '' }, k3v2: {} },
    ha.haDiscoverEntities(manualStates)).s1.progress === '');
const manualMissing = ha.haParseStatus(manualStates,
  { status: 'sensor.geloescht_status' }, 's1');
check('Manuell zugeordnet aber fehlend: kein stiller Ersatz',
  manualMissing.state === 'unknown' &&
  manualMissing.progress === null &&
  ha.haCandidateLines(manualStates,
    { s1: { status: 'sensor.geloescht_status' }, k3v2: {} })
    .some(l => l.includes('nicht gefunden') &&
      l.includes('nicht automatisch')));

const candStates = [
  ent('sensor.kobra_s1_status', 'unknown'),
  ent('sensor.kobra_s1_status_2', 'printing'),
  { entity_id: 'camera.kobra_s1_camera', state: 'idle',
    attributes: { friendly_name: 'Kobra S1 Kamera',
      print_status: 'printing', nozzle_temp: 249,
      access_token: 'GEHEIM' } },
  { entity_id: 'sensor.fremder_drucker_status', state: 'idle',
    attributes: { friendly_name: 'Fremder Drucker Status' } }
];
const candLines = ha.haCandidateLines(candStates, {});
check('Kandidaten: je Drucker/Rolle mit Grund warum nicht',
  candLines.some(l => l.startsWith('Kobra S1 Combo · Status:') &&
    l.includes('sensor.kobra_s1_status_2') &&
    l.includes('Doppeltreffer')) &&
  candLines.some(l => l.includes('camera.kobra_s1_camera') &&
    l.includes('Attribut')) &&
  candLines.some(l => l.includes('Drucker unklar') &&
    l.includes('kein Anycubic')));
const candDiagText = ha.haDiagnosisText({ configured: true,
  reachable: true, tokenOk: true, httpStatus: 200,
  counts: { total: 4, anycubic: 3, cameras: 1 },
  rolesByPrinter: { s1: { status: 'sensor.kobra_s1_status' },
    k3v2: {} },
  candidateLines: candLines,
  error: 'Bearer GEHEIM token=GEHEIM' });
check('Diagnose kopierbar: Kandidaten + Gründe, ohne Token',
  candDiagText.includes('Kandidaten je Drucker/Rolle') &&
  candDiagText.includes('Doppeltreffer') &&
  !candDiagText.includes('GEHEIM'));
const candList = ha.haDiagnosticList(candStates, null, {}, {});
check('Diagnose-Liste: Kandidaten + Attribut-Rollen, kein Secret',
  candList.candidates.some(c =>
    c.entityId === 'camera.kobra_s1_camera' &&
    c.attrRoles.includes('nozzle')) &&
  candList.candidateLines.length > 0 &&
  !JSON.stringify(candList).includes('GEHEIM'));
check('Quelle: Kandidaten-Abschnitt + manuelle Kamera/Binary-Wahl',
  haSrc.includes('Kandidaten je Drucker/') &&
  haSrc.includes("indexOf('camera.') === 0") &&
  haSrc.includes("indexOf('binary_sensor.') === 0"));


/* --- v2.10.7: Start-Angaben automatisch finden (Mock HA) --- */
function idEnt(id, attrs, friendly) {
  return { entity_id: id, state: 'idle',
    attributes: Object.assign({ friendly_name: friendly || id },
      attrs || {}) };
}
/* 1) /api/states Attribute rekursiv, Fremde ignoriert */
const discStates = ha.haDiscoverPrintIds({ states: [
  idEnt('sensor.kobra_s1_status', { printer: {
    printer_id: 111, config_entry: 'entryA', device_id: 'devS1' } }),
  idEnt('sensor.kobra_3_v2_status', { printerId: '222',
    configEntryId: 'entryA', deviceId: 'devK3' }),
  idEnt('sensor.fremder_drucker_status', { printer_id: '999',
    config_entry: 'fremd', device_id: 'fremd' },
    'Fremder Drucker Status'),
  idEnt('sensor.anycubic_zentrale', { printers: [
    { model: 'Kobra 3 V2', printer_id: '222' },
    { model: 'Kobra S1 Combo', printer_id: '111' } ] },
    'Anycubic Zentrale')
], services: [], registry: {} }, {});
check('Discovery States: IDs je Drucker rekursiv, Fremde raus',
  discStates.s1.configEntry === 'entryA' &&
  discStates.s1.printerId === '111' &&
  discStates.s1.deviceId === 'devS1' &&
  discStates.k3v2.printerId === '222' &&
  discStates.k3v2.deviceId === 'devK3' &&
  discStates.s1.sources.printerId.includes('Entitäten'));
const discManualEnt = ha.haDiscoverPrintIds({ states: [
  idEnt('sensor.mein_status', { printer_id: '777',
    config_entry_id: 'entryM', device_id: 'devM' }, 'Mein Status')
], services: [], registry: {} },
  { s1: { status: 'sensor.mein_status' }, k3v2: {} });
check('Discovery States: manuell zugeordnete Entität zählt sicher',
  discManualEnt.s1.printerId === '777' &&
  discManualEnt.s1.deviceId === 'devM' &&
  !discManualEnt.k3v2.printerId);

/* 2) /api/services Optionen/Default/Example */
const svcOptions = [{ domain: 'anycubic_ha_integration', services: {
  print_and_upload_save_in_cloud: { fields: {
    config_entry: { selector: { config_entry: {
      integration: 'anycubic_ha_integration' } } },
    printer_id: { selector: { select: { options: [
      { value: 111, label: 'Kobra S1 Combo' },
      { value: 222, label: 'Kobra 3 V2' } ] } } },
    device_id: { selector: { device: {
      integration: 'anycubic_ha_integration' } } },
    file_id: {}, slot_number: {} } } } }];
const discSvc = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_s1_status'),
    idEnt('sensor.kobra_3_v2_status')],
  services: svcOptions, registry: {} }, {});
check('Discovery Services: Optionen mit Modell-Beschriftung',
  discSvc.s1.printerId === '111' && discSvc.k3v2.printerId === '222' &&
  discSvc.s1.sources.printerId.includes('Auswahlfeld'));
const svcPool = [{ domain: 'anycubic_ha_integration', services: {
  print_and_upload_save_in_cloud: { fields: {
    config_entry: { selector: { select: { options: ['entryA'] } } },
    printer_id: { selector: { select: { options: ['111', '222'] } },
      example: 'example-printer-id' },
    device_id: { default: 'devNurEiner' },
    file_id: {} } } } }];
const discPoolBoth = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_s1_status'),
    idEnt('sensor.kobra_3_v2_status')],
  services: svcPool, registry: {} }, {});
check('Discovery Pool: config_entry einzeln = beide, Rest mehrdeutig',
  discPoolBoth.s1.configEntry === 'entryA' &&
  discPoolBoth.k3v2.configEntry === 'entryA' &&
  !discPoolBoth.s1.printerId && !discPoolBoth.k3v2.printerId &&
  discPoolBoth.ambiguous.s1.printerId.values.length === 2 &&
  !discPoolBoth.s1.deviceId &&
  discPoolBoth.ambiguous.s1.deviceId.values.length === 1);
const discPoolOne = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_s1_status')],
  services: [{ domain: 'anycubic_ha_integration', services: {
    print_and_upload_save_in_cloud: { fields: {
      printer_id: { default: '111' },
      device_id: { example: 'a1b2c3device' },
      config_entry: { example: 'example-entry' },
      file_id: {} } } } }],
  registry: {} }, {});
check('Discovery Default/Example: nur ein Drucker bekannt = eindeutig',
  discPoolOne.s1.printerId === '111' &&
  discPoolOne.s1.deviceId === 'a1b2c3device' &&
  !discPoolOne.s1.configEntry);
const discElim = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_s1_status', { printer_id: '111' }),
    idEnt('sensor.kobra_3_v2_status')],
  services: svcPool, registry: {} }, {});
check('Discovery Ausschluss: Optionsliste 2 Werte, einer bekannt',
  discElim.s1.printerId === '111' &&
  discElim.k3v2.printerId === '222');

/* 3) Registry: config_entries/device/entity */
const registryMock = {
  configEntries: [
    { entry_id: 'entryA', domain: 'anycubic_ha_integration',
      title: 'Anycubic Cloud' },
    { entry_id: 'fremd', domain: 'light', title: 'Licht' } ],
  devices: [
    { id: 'devS1', name: 'Kobra S1 Combo',
      manufacturer: 'Anycubic', model: 'Kobra S1',
      config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', '111']] },
    { id: 'devAceS1', name: 'ACE 2 Pro', manufacturer: 'Anycubic',
      model: 'ACE 2 Pro', config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', 'ace1']] },
    { id: 'devK3', name: 'Kobra 3 V2', manufacturer: 'Anycubic',
      model: 'Kobra 3 V2', config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', '222']] } ],
  entities: [
    { entity_id: 'sensor.kobra_s1_status', device_id: 'devS1',
      config_entry_id: 'entryA', platform: 'anycubic_ha_integration' },
    { entity_id: 'sensor.kobra_s1_ace_slot_1', device_id: 'devAceS1',
      config_entry_id: 'entryA', platform: 'anycubic_ha_integration' },
    { entity_id: 'sensor.kobra_3_v2_status', device_id: 'devK3',
      config_entry_id: 'entryA', platform: 'anycubic_ha_integration' } ]
};
const discReg = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_s1_status'),
    idEnt('sensor.kobra_3_v2_status')],
  services: [], registry: registryMock }, {});
check('Discovery Registry: config/device je Drucker, ACE schwächer',
  discReg.s1.configEntry === 'entryA' &&
  discReg.k3v2.configEntry === 'entryA' &&
  discReg.s1.deviceId === 'devS1' &&
  discReg.k3v2.deviceId === 'devK3' &&
  discReg.s1.printerId === '111' &&
  discReg.k3v2.printerId === '222');
const discRegVsSvc = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_s1_status'),
    idEnt('sensor.kobra_3_v2_status')],
  services: svcOptions, registry: registryMock }, {});
check('Discovery: starke Quellen schlagen Geräte-Kennung',
  discRegVsSvc.s1.printerId === '111' &&
  discRegVsSvc.s1.sources.printerId.includes('Auswahlfeld'));

/* Mehrdeutigkeit: widersprüchliche gleich starke Werte */
const discAmb = ha.haDiscoverPrintIds({ states: [
  idEnt('sensor.kobra_s1_status', { printer_id: '111' }),
  idEnt('sensor.kobra_s1_nozzle_temperature', { printer_id: '999' }),
  idEnt('sensor.kobra_3_v2_status', { printer_id: '222' })
], services: [], registry: {} }, {});
check('Discovery Mehrdeutigkeit: kein Raten, anderer Drucker ok',
  !discAmb.s1.printerId &&
  discAmb.ambiguous.s1.printerId.values.length === 2 &&
  discAmb.k3v2.printerId === '222');

/* Merge: manuell gewinnt, auto füllt/aktualisiert, Herkunft */
const mergedIds = ha.haMergePrintIds(
  { s1: { printerId: '555' }, k3v2: {} }, discReg);
check('Merge IDs: manuell gewinnt, leere auto gefüllt + Herkunft',
  mergedIds.mapping.s1.printerId === '555' &&
  mergedIds.mapping.s1.configEntry === 'entryA' &&
  mergedIds.mapping.s1.deviceId === 'devS1' &&
  /^auto:/.test(mergedIds.mapping.s1.deviceIdSource) &&
  mergedIds.info.s1.printerId.origin === 'manuell' &&
  mergedIds.info.s1.deviceId.origin === 'auto' &&
  mergedIds.changed);
const mergedAutoUpdate = ha.haMergePrintIds(
  { s1: { deviceId: 'devAlt', deviceIdSource: 'auto:Registry' },
    k3v2: {} }, discReg);
check('Merge IDs: auto-Wert wird eindeutig aktualisiert',
  mergedAutoUpdate.mapping.s1.deviceId === 'devS1');
const mergedLegacy = ha.haMergePrintIds(
  { s1: { deviceId: 'devAlt' }, k3v2: {} }, discReg);
check('Merge IDs: alter Wert ohne Herkunft gilt als manuell',
  mergedLegacy.mapping.s1.deviceId === 'devAlt' &&
  mergedLegacy.info.s1.deviceId.origin === 'manuell');
check('ID-Zusammenfassung deutsch',
  ha.haPrintIdSummary(mergedIds.info.s1)
    .includes('config_entry: automatisch gefunden') &&
  ha.haPrintIdSummary(mergedIds.info.s1)
    .includes('printer_id: manuell eingetragen'));

/* haBuildPrintData: device_id getrennt, Selektor-Felder, Pflicht */
const builtIds = ha.haBuildPrintData({ fields: {
  config_entry: {}, printer_id: {}, device_id: {}, file_id: {},
  slot_number: {} } },
  { configEntry: 'entryA', printerId: '111', deviceId: 'devS1' },
  'file-1', [2]);
check('Service-Daten: device_id getrennt von printer_id',
  builtIds.data.device_id === 'devS1' &&
  builtIds.data.printer_id === 111 &&
  builtIds.data.config_entry === 'entryA' &&
  builtIds.missing.length === 0);
const builtNoDevice = ha.haBuildPrintData({ fields: {
  printer_id: {}, device_id: {}, file_id: {} } },
  { printerId: '111' }, 'file-1', [1]);
check('Service-Daten: device_id fehlt ehrlich statt printer_id',
  builtNoDevice.missing.includes('device_id') &&
  !('device_id' in builtNoDevice.data));
const builtSelector = ha.haBuildPrintData({ fields: {
  entry: { selector: { config_entry: {} } },
  printer: { selector: { select: { options: [
    { value: 111, label: 'Kobra S1 Combo' } ] } } },
  device: { selector: { device: {} } },
  file_id: {}, unbekannt_pflicht: { required: true } } },
  { configEntry: 'entryA', printerId: '111', deviceId: 'devS1' },
  'file-1', [1]);
check('Service-Daten: Selektor-Felder + Options-Typ + Pflichtfeld',
  builtSelector.data.entry === 'entryA' &&
  builtSelector.data.printer === 111 &&
  builtSelector.data.device === 'devS1' &&
  builtSelector.missing.includes('unbekannt_pflicht'));

/* Java-Quelle: lesende Discovery-Allowlist, kein Log/Token-Weg */
check('Java Discovery: nur lesende Registry-Kommandos',
  haClient.includes('config_entries/get') &&
  haClient.includes('config/device_registry/list') &&
  haClient.includes('config/entity_registry/list') &&
  haClient.includes('isAllowedWsCommand') &&
  haClient.includes('"discovery".equals(kind)') &&
  !/Log\.[a-z]\(/.test(haClient));
check('UI Quelle: auto anzeigen, manuell nur eingeklappt',
  haSrc.includes('automatisch gefunden') &&
  haSrc.includes('Manuell eintragen') &&
  haSrc.includes('nur Fallback') &&
  haSrc.includes('data-ha-discover-ids') &&
  haSrc.includes('deviceId'));

/* Ablauf-Mock: leere Angaben -> Discovery füllt -> Upload ->
   Start erst nach Bestätigung, device_id getrennt gesendet */
storage.haSettings.mapping = { s1: {
  status: 'sensor.kobra_s1_status' }, k3v2: {} };
requests.length = 0;
sandbox.haState.printIdDiscoveryLoading = false;
sandbox.startHaFlow(gcode, cfg);
check('Discovery-Ablauf: Upload-Bestätigung, noch nichts gesendet',
  confirmOpts && requests.length === 0);
confirmOpts.onConfirm();
check('Discovery-Ablauf: erst lesende Discovery',
  requests.length === 1 && requests[0].kind === 'discovery');
const svcWithDevice = [{ domain: 'anycubic_ha_integration',
  services: { print_and_upload_save_in_cloud: { fields: {
    config_entry: {}, printer_id: {}, device_id: {},
    file_id: {}, slot_number: {} } } } }];
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: true,
  states: [idEnt('sensor.kobra_s1_status', { printer: {
    printer_id: '111', config_entry: 'entryA',
    device_id: 'devS1' } })],
  services: svcWithDevice, registry: registryMock }));
check('Discovery-Ablauf: Angaben auto gespeichert, dann Upload',
  storage.haSettings.mapping.s1.configEntry === 'entryA' &&
  storage.haSettings.mapping.s1.printerId === '111' &&
  storage.haSettings.mapping.s1.deviceId === 'devS1' &&
  /^auto:/.test(storage.haSettings.mapping.s1.deviceIdSource) &&
  requests.length === 2 && requests[1].kind === 'upload' &&
  !requests.some(r => r.kind === 'callService'));
sandbox.__haResult(requests[1].id, JSON.stringify({ ok: true,
  fileId: 'file-auto', via: 'zuhause' }));
check('Discovery-Ablauf: nach Upload kein Auto-Start',
  requests.length === 2 &&
  sandbox.__sendHtml.includes('ha-start-print'));
sandbox.askHaStart();
confirmOpts.onConfirm();
const autoStartReq = requests[requests.length - 1];
check('Discovery-Ablauf: Start erst nach Bestätigung, IDs getrennt',
  autoStartReq.kind === 'callService' &&
  autoStartReq.payload.data.config_entry === 'entryA' &&
  autoStartReq.payload.data.printer_id === 111 &&
  autoStartReq.payload.data.device_id === 'devS1');
sandbox.__haResult(autoStartReq.id, JSON.stringify({ ok: true }));

/* Ablauf-Mock: mehrdeutig -> kein Upload/Start, deutscher Fehler */
storage.haSettings.mapping = { s1: {
  status: 'sensor.kobra_s1_status' }, k3v2: {} };
requests.length = 0;
sandbox.startHaFlow(gcode, cfg);
confirmOpts.onConfirm();
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: true,
  states: [
    idEnt('sensor.kobra_s1_status', { printer_id: '111',
      config_entry: 'entryA', device_id: 'devS1' }),
    idEnt('sensor.kobra_s1_nozzle_temperature',
      { printer_id: '999' }) ],
  services: svcWithDevice, registry: {} }));
check('Discovery-Ablauf: printer_id mehrdeutig, device_id-Ziel reicht',
  requests.length === 2 && requests[1].kind === 'upload' &&
  !requests.some(r => r.kind === 'callService'));
check('Discovery-Ablauf: mehrdeutiger Wert nicht gespeichert',
  !storage.haSettings.mapping.s1.printerId &&
  storage.haSettings.mapping.s1.configEntry === 'entryA');


/* --- v2.10.7: ausgewählter Drucker verbindlich, ACE raus,
   Auswahl-Assistent, uploaded_gcode_file, Kamera, Vorheizen --- */
/* Registry mit ACE-Geräten, die den Druckernamen tragen */
const registryAce = {
  configEntries: [
    { entry_id: 'entryA', domain: 'anycubic_ha_integration',
      title: 'Anycubic Cloud' } ],
  devices: [
    { id: 'devS1', name: 'Kobra S1 Combo',
      manufacturer: 'Anycubic', model: 'Kobra S1',
      config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', '111']] },
    { id: 'devAceS1', name: 'Kobra S1 Combo ACE',
      manufacturer: 'Anycubic', model: 'ACE 2 Pro',
      via_device_id: 'devS1', config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', 'ace-s1-999']] },
    { id: 'devK3', name: 'Kobra 3 V2', manufacturer: 'Anycubic',
      model: 'Kobra 3 V2', config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', '222']] },
    { id: 'devAceK3', name: 'Kobra 3 V2 ACE',
      manufacturer: 'Anycubic', model: 'ACE Pro',
      via_device_id: 'devK3', config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', 'ace-k3-888']] } ],
  entities: [
    { entity_id: 'sensor.anycubic_status_1', device_id: 'devS1',
      config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration',
      original_name: 'Status' },
    { entity_id: 'sensor.kobra_s1_ace_slot_1',
      device_id: 'devAceS1', config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration' },
    { entity_id: 'sensor.anycubic_status_2', device_id: 'devK3',
      config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration',
      original_name: 'Status' },
    { entity_id: 'sensor.kobra_3_v2_ace_slot_1',
      device_id: 'devAceK3', config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration' } ]
};
const discAce = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_s1_status'),
    idEnt('sensor.kobra_3_v2_status')],
  services: [], registry: registryAce }, {}, 's1');
check('v2.10.7 Registry: ACE-Gerät macht nichts mehrdeutig',
  discAce.s1.deviceId === 'devS1' &&
  discAce.k3v2.deviceId === 'devK3' &&
  discAce.s1.printerId === '111' &&
  discAce.k3v2.printerId === '222' &&
  discAce.s1.configEntry === 'entryA' &&
  !discAce.ambiguous.s1.deviceId &&
  !discAce.ambiguous.s1.printerId);
check('v2.10.7 Ausgewählt S1: Kandidaten nur für S1 gefiltert',
  discAce.selectedPrinter === 's1' &&
  Object.keys(discAce.selectedCandidates).length === 0);
/* Nur K3 mehrdeutig, S1 ausgewählt -> S1 nicht blockiert */
const discOnlyK3Amb = ha.haDiscoverPrintIds({ states: [
  idEnt('sensor.kobra_s1_status', { printer_id: '111',
    config_entry: 'entryA', device_id: 'devS1' }),
  idEnt('sensor.kobra_3_v2_status', { printer_id: '222' }),
  idEnt('sensor.kobra_3_v2_nozzle_temperature',
    { printer_id: '999' }) ], services: [], registry: {} },
  {}, 's1');
check('v2.10.7 Mehrdeutigkeit nur beim K3 blockiert S1 nicht',
  discOnlyK3Amb.s1.printerId === '111' &&
  !!discOnlyK3Amb.ambiguous.k3v2.printerId &&
  Object.keys(discOnlyK3Amb.selectedCandidates).length === 0);
/* Unbeschriftete Optionsliste + K3 sicher -> S1 per Ausschluss */
const discSelExcl = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_s1_status'),
    idEnt('sensor.kobra_3_v2_status', { printer_id: '222' })],
  services: svcPool, registry: {} }, {}, 's1');
check('v2.10.7 S1 aus Optionsliste per Ausschluss des K3',
  discSelExcl.s1.printerId === '111' &&
  discSelExcl.s1.configEntry === 'entryA');
/* Auswahl-Assistent: Namen statt IDs, Auswahl gespeichert */
const discWizard = ha.haDiscoverPrintIds({ states: [
  idEnt('sensor.kobra_s1_status', { printer_id: '111' },
    'Kobra S1 Combo Status'),
  idEnt('sensor.kobra_s1_nozzle_temperature',
    { printer_id: '999' }, 'Kobra S1 Combo Düse') ],
  services: [], registry: {} }, {}, 's1');
const wizardInfo = ha.haMergePrintIds({}, discWizard).info;
const wizardHtml = sandbox.haPrintIdWizardHtml('s1', wizardInfo.s1,
  ['printer_id']);
check('v2.10.7 Assistent: Druckernamen, kein Raten, S1-Text',
  wizardHtml.includes('Welcher Eintrag gehört zu deinem ' +
    'Kobra S1 Combo?') &&
  wizardHtml.includes('Kobra S1 Combo Status') &&
  wizardHtml.includes('Auswahl speichern und weiter') &&
  wizardHtml.includes('nichts hochgeladen'));
storage.haSettings.mapping = { s1: {}, k3v2: {} };
sandbox.haSavePrintIdChoice('s1', { printerId: '111' });
check('v2.10.7 Assistent: Auswahl gespeichert (Herkunft auswahl)',
  storage.haSettings.mapping.s1.printerId === '111' &&
  storage.haSettings.mapping.s1.printerIdSource ===
    'auswahl:Assistent' &&
  !storage.haSettings.mapping.k3v2.printerId);
const mergedChoice = ha.haMergePrintIds(
  storage.haSettings.mapping, discWizard);
check('v2.10.7 Assistent: gespeicherte Auswahl gewinnt',
  mergedChoice.mapping.s1.printerId === '111' &&
  mergedChoice.info.s1.printerId.origin === 'auswahl');
/* uploaded_gcode_file: aus Upload-Antwort/Dateiname, vor Upload ok */
const svcUploaded = { fields: { config_entry: {}, printer_id: {},
  device_id: {}, uploaded_gcode_file: { required: true },
  slot_number: {} } };
const builtUploaded = ha.haBuildPrintData(svcUploaded,
  { configEntry: 'entryA', printerId: '111', deviceId: 'devS1' },
  'file-9', [1], { uploadedGcodeFile: 'box_1.gcode',
    fileName: 'box.gcode' });
check('v2.10.7 uploaded_gcode_file aus Upload-Antwort gefüllt',
  builtUploaded.data.uploaded_gcode_file === 'file-9' &&
  builtUploaded.missing.length === 0);
const builtProbe = ha.haBuildPrintData(svcUploaded,
  { configEntry: 'entryA', printerId: '111', deviceId: 'devS1' },
  'probe', [1], { uploadedGcodeFile: 'probe.gcode' });
check('v2.10.7 uploaded_gcode_file vor Upload nicht fehlend',
  builtProbe.missing.length === 0);
check('v2.10.7 uploaded_gcode_file Ableitung Antwort/Dateiname',
  ha.haUploadedFileFromResponse(
    { uploadedGcodeFile: 'a.gcode' }, 'b.gcode') === 'a.gcode' &&
  ha.haUploadedFileFromResponse({}, 'b.gcode') === 'b.gcode' &&
  ha.haUploadedFileFromResponse(
    { body: { uploaded_gcode_file: 'c.gcode' } }, 'b.gcode') ===
    'c.gcode');
/* Kamera je Drucker: Küche nie automatisch */
const camList = [
  ent('camera.kueche', 'idle', 'Küchenkamera'),
  ent('camera.kobra_3_v2_camera', 'idle', 'Kobra 3 V2 Kamera'),
  ent('camera.kobra_s1_combo_camera', 'idle',
    'Kobra S1 Combo Kamera') ];
check('v2.10.7 Kamera: S1 bekommt S1-Kamera, nicht Küche/K3',
  ha.haChooseCamera(camList, '', 's1').entityId ===
    'camera.kobra_s1_combo_camera' &&
  ha.haChooseCamera(camList, '', 'k3v2').entityId ===
    'camera.kobra_3_v2_camera');
check('v2.10.7 Kamera: nur Küche = keine, nie automatisch',
  ha.haChooseCamera([camList[0]], '', 's1').entityId === '' &&
  ha.haChooseCamera([camList[0]], '', 's1').noneForPrinter);
check('v2.10.7 Kamera: ausdrückliche Wahl + Mehrdeutigkeit',
  ha.haChooseCamera(camList, 'camera.kueche', 's1').entityId ===
    'camera.kueche' &&
  ha.haChooseCamera(camList.concat([
    ent('camera.kobra_s1_zweite', 'idle', 'Kobra S1 Kamera 2')]),
    '', 's1').fallbacks.length === 2);
/* Vorheizen: Zielwerte, nur ausgewählter Drucker, Grenzen */
check('v2.10.7 Vorheizen Zielwerte PETG + Profil',
  ha.haPreheatTargets('PETG', 's1').nozzle === 250 &&
  ha.haPreheatTargets('PETG', 's1').bed === 85 &&
  ha.haPreheatTargets('PLA', 's1',
    { nozzle_temperature: '215', hot_plate_temp: '65' })
    .nozzle === 215);
const heatStates = [
  ent('number.kobra_s1_nozzle_target_temperature', '0'),
  ent('number.kobra_s1_bed_target_temperature', '0'),
  ent('number.kobra_3_v2_nozzle_target_temperature', '0'),
  ent('number.kobra_3_v2_bed_target_temperature', '0'),
  ent('button.kobra_3_v2_preheat', 'unknown') ];
const heatingS1 = ha.haFindHeating(heatStates, [], {}, 's1');
const heatCalls = ha.haBuildHeatingCalls(heatingS1, {},
  250, 85, 'preheat');
check('v2.10.7 Heizen: nur S1-Nummern, K3 ausgeschlossen',
  heatingS1.kind === 'number' &&
  heatCalls.calls.length === 2 &&
  heatCalls.calls.every(c =>
    c.data.entity_id.includes('kobra_s1')) &&
  heatCalls.calls[0].data.value === 250 &&
  heatCalls.calls[1].data.value === 85);
check('v2.10.7 Abkühlen 0 Grad + Grenzen + keine Aktion ehrlich',
  ha.haBuildHeatingCalls(heatingS1, {}, 250, 85, 'cool')
    .calls.every(c => c.data.value === 0) &&
  ha.haBuildHeatingCalls(heatingS1, {}, 999, 85, 'preheat')
    .calls.length === 0 &&
  ha.haBuildHeatingCalls({ kind: 'none' }, {}, 250, 85,
    'preheat').error.includes('keine Heiz-Aktion'));
const heatSvcFields = {
  config_entry: { required: true,
    selector: { config_entry: {} } },
  device_id: { selector: { device: {} } },
  printer_id: { selector: { number: { min: 0, step: 1 } } },
  temperature: { required: true,
    selector: { number: { min: 0, max: 400, step: 1 } } } };
const heatingSvc = ha.haFindHeating([], [{ domain:
  'anycubic_cloud', services: {
    print_and_upload_save_in_cloud: { fields: {} },
    change_print_target_nozzle_temperature:
      { fields: heatSvcFields },
    change_print_target_hotbed_temperature:
      { fields: heatSvcFields } } }],
  {}, 's1');
const svcHeatCalls = ha.haBuildHeatingCalls(heatingSvc,
  { configEntry: 'entryA', deviceId: 'devS1', printerId: '111' },
  250, 85, 'preheat');
check('Heizen über Anycubic-Aktionen config+device-Ziel',
  heatingSvc.kind === 'service' &&
  svcHeatCalls.calls.length === 2 &&
  svcHeatCalls.calls.every(c =>
    c.data.config_entry === 'entryA' &&
    c.data.device_id === 'devS1' &&
    c.data.printer_id === 111) &&
  svcHeatCalls.calls.some(c => c.data.temperature === 250) &&
  svcHeatCalls.calls.some(c => c.data.temperature === 85));
/* Kamera-Laden Mock: Erfolg, Fehler, Timeout-Text, falsche Kamera */
storage.haSettings = { mapping: { s1: {}, k3v2: {} },
  cameraByPrinter: {}, last: { printer: 's1', material: 'PETG' },
  notify: { enabled: false }, saveInCloud: true,
  cameraAuto: false };
sandbox.haState.discovered = { cameras: camList,
  anycubic: [], candidates: [], byPrinter: { s1: {}, k3v2: {} },
  uncertain: [] };
requests.length = 0;
sandbox.haLoadCamera('s1');
check('v2.10.7 Kamera-Laden: richtige S1-Kamera angefragt',
  requests.length === 1 && requests[0].kind === 'camera' &&
  requests[0].payload.entityId ===
    'camera.kobra_s1_combo_camera' &&
  sandbox.haCameraStateFor('s1').loading === true);
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: true,
  dataUrl: 'data:image/jpeg;base64,QUJD' }));
check('v2.10.7 Kamera-Laden: Erfolg, Cache mit Zeitstempel',
  sandbox.haCameraStateFor('s1').loading === false &&
  sandbox.haCameraStateFor('s1').dataUrl.includes('QUJD') &&
  !!sandbox.haCameraStateFor('s1').updatedAt &&
  storage.haCameraCache.s1.entityId ===
    'camera.kobra_s1_combo_camera');
sandbox.haLoadCamera('s1');
sandbox.__haResult(requests[1].id, JSON.stringify({ ok: false,
  status: 0, errorKind: 'timeout',
  error: 'Zeitlimit' }));
check('v2.10.7 Kamera-Laden: Timeout deutsch, kein Endlos-Laden',
  sandbox.haCameraStateFor('s1').loading === false &&
  sandbox.haCameraStateFor('s1').error.includes('Zeitlimit') &&
  sandbox.haCameraStateFor('s1').error.includes('Erneut laden') &&
  sandbox.haCameraStateFor('s1').dataUrl.includes('QUJD'));
sandbox.haState.discovered.cameras = [camList[0]];
requests.length = 0;
sandbox.haLoadCamera('k3v2');
check('v2.10.7 Kamera-Laden: Küche wird nicht geladen',
  requests.length === 0 &&
  sandbox.haCameraStateFor('k3v2').error.includes('Küchen'));
sandbox.haState.discovered.cameras = camList;
/* Drucker-Menü + Vorheizen-Ablauf mit Bestätigung */
sandbox.haState.states = heatStates;
sandbox.haState.services = [];
sandbox.haState.status.s1 = { state: 'idle',
  stateLabel: 'Bereit', nozzle: 24, bed: 23 };
const menuHtml = sandbox.haPrinterMenuHtml(
  { key: 's1', name: 'Kobra S1 Combo' });
check('v2.10.7 Drucker-Menü: Vorheizen/Abkühlen/Kamera/Status',
  menuHtml.includes('Drucker-Menü Kobra S1 Combo') &&
  menuHtml.includes('Vorheizen') &&
  menuHtml.includes('Abkühlen') &&
  menuHtml.includes('Kamera für Kobra S1 Combo') &&
  menuHtml.includes('value="250"') &&
  menuHtml.includes('value="85"'));
requests.length = 0;
confirmOpts = null;
sandbox.askHaPreheat('s1', 'preheat');
check('v2.10.7 Vorheizen: erst Bestätigung, nichts gesendet',
  confirmOpts && confirmOpts.title === 'Vorheizen?' &&
  confirmOpts.bodyHtml.includes('Kobra S1 Combo') &&
  confirmOpts.bodyHtml.includes('250') &&
  requests.length === 0);
confirmOpts.onConfirm();
check('v2.10.7 Vorheizen: Düse dann Bett nur am S1',
  requests.length === 1 &&
  requests[0].payload.domain === 'number' &&
  requests[0].payload.data.entity_id.includes('kobra_s1') &&
  requests[0].payload.data.value === 250);
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: true }));
check('v2.10.7 Vorheizen: zweiter Aufruf Bett 85',
  requests.length === 2 &&
  requests[1].payload.data.value === 85);
sandbox.__haResult(requests[1].id, JSON.stringify({ ok: true }));
check('v2.10.7 Quelle: via_device_id + uploaded in Java',
  haClient.includes('via_device_id') &&
  haClient.includes('uploadedGcodeFile') &&
  haSrc.includes('Küchenkamera') === false ||
  haSrc.includes('Küchen-/Fremdkamera'));

/* Kamera-Fallbacks: 500, Live-Stream, entity_picture */
const s1CamEnt = { entity_id: 'camera.charlies_s1_kamera',
  state: 'idle', attributes: { friendly_name: 'Mein S1 Kamera',
    entity_picture: '/api/camera_proxy/camera.charlies_s1_kamera' +
      '?token=signiert' } };
check('Kamera entity_picture nur zur selben Entität',
  ha.haCameraEntityPicture([s1CamEnt],
    'camera.charlies_s1_kamera').includes('camera_proxy') &&
  ha.haCameraEntityPicture([s1CamEnt], 'camera.kueche') === '' &&
  ha.haChooseCamera([camList[0], s1CamEnt], '', 's1').entityId ===
    'camera.charlies_s1_kamera');
check('Kamera 500 deutsch mit erneut laden, Küche nie Standard',
  ha.haCameraErrorText({ status: 500, errorKind: 'camera_500' },
    's1').includes('internen Fehler (500)') &&
  ha.haCameraErrorText({ status: 500 }, 's1')
    .includes('Erneut laden') &&
  ha.haCameraErrorText({ status: 500 }, 's1')
    .includes('Live view'));
storage.haSettings.cameraByPrinter = {};
sandbox.haState.discovered.cameras = [camList[0], s1CamEnt];
requests.length = 0;
sandbox.haLoadCamera('s1');
check('Kamera-Laden S1: Mein S1 Kamera + entity_picture',
  requests.length === 1 &&
  requests[0].payload.entityId ===
    'camera.charlies_s1_kamera' &&
  requests[0].payload.entityPicture.includes('camera_proxy'));
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: false,
  status: 500, errorKind: 'camera_500',
  error: 'interner Fehler' }));
check('Kamera-Laden 500: deutsch, kein Endlos-Laden, Retry-Text',
  sandbox.haCameraStateFor('s1').loading === false &&
  sandbox.haCameraStateFor('s1').error.includes('500') &&
  sandbox.haCameraStateFor('s1').error.includes('Erneut laden'));
sandbox.haLoadCamera('s1');
sandbox.__haResult(requests[1].id, JSON.stringify({ ok: true,
  source: 'live-stream',
  dataUrl: 'data:image/jpeg;base64,U1RSRUFN' }));
check('Kamera-Laden: Live-Stream-Bild als Fallback ok',
  sandbox.haCameraStateFor('s1').source === 'live-stream' &&
  sandbox.haCameraStateFor('s1').error === '');
sandbox.haLoadCamera('s1');
sandbox.__haResult(requests[2].id, JSON.stringify({ ok: true,
  source: 'entity-picture',
  dataUrl: 'data:image/jpeg;base64,UElD' }));
check('Kamera-Laden: entity_picture als Fallback ok',
  sandbox.haCameraStateFor('s1').source === 'entity-picture');
check('Java Kamera: Stream/entity_picture/500-Fallbacks',
  haClient.includes('camera_proxy_stream') &&
  haClient.includes('entityPicture') &&
  haClient.includes('camera_500') &&
  haClient.includes('extractJpeg'));

/* Mein S1 Entitätsmuster automatisch erkennen */
const charlieStates = [
  ent('sensor.charlies_s1_aktueller_status', 'idle',
    'Mein S1 Aktueller Status'),
  ent('sensor.charlies_s1_betttemperatur', '24',
    'Mein S1 Betttemperatur'),
  ent('sensor.charlies_s1_duesentemperatur', '25',
    'Mein S1 Düsentemperatur'),
  { entity_id: 'number.charlies_s1_bett_einstellen', state: '85',
    attributes: { friendly_name: 'Mein S1 Bett einstellen' } },
  { entity_id: 'number.charlies_s1_duese_einstellen', state: '250',
    attributes: { friendly_name: 'Mein S1 Düse einstellen' } },
  ent('sensor.charlies_s1_ace_fach_1', 'PETG',
    'Mein S1 ACE Fach 1'),
  ent('sensor.charlies_s1_ace_fach_2', 'PLA #ff0000',
    'Mein S1 ACE Fach 2'),
  ent('camera.charlies_s1_kamera', 'unavailable',
    'Mein S1 Kamera'),
  ent('camera.charlies_s1_cloud_kamera', 'idle',
    'Mein S1 Cloud Kamera'),
  ent('camera.kueche', 'idle', 'Küchenkamera') ];
const charlieDisc = ha.haDiscoverEntities(charlieStates);
check('Mein S1: Status/Bett Ist/Düse Ist automatisch',
  charlieDisc.byPrinter.s1.status ===
    'sensor.charlies_s1_aktueller_status' &&
  charlieDisc.byPrinter.s1.bed ===
    'sensor.charlies_s1_betttemperatur' &&
  charlieDisc.byPrinter.s1.nozzle ===
    'sensor.charlies_s1_duesentemperatur');
check('Mein S1: Soll number einstellen = Zieltemperaturen',
  charlieDisc.byPrinter.s1.bedTarget ===
    'number.charlies_s1_bett_einstellen' &&
  charlieDisc.byPrinter.s1.nozzleTarget ===
    'number.charlies_s1_duese_einstellen');
const charlieStatus = ha.haParseStatus(charlieStates,
  ha.haMergeMapping({}, charlieDisc).s1, 's1');
check('Mein S1: Status + Temperaturen Ist/Soll gelesen',
  charlieStatus.state === 'idle' && charlieStatus.bed === 24 &&
  charlieStatus.bedTarget === 85 &&
  charlieStatus.nozzle === 25 &&
  charlieStatus.nozzleTarget === 250);
check('Mein S1: ACE Fach PETG/PLA erkannt',
  charlieStatus.aceSlots.length === 2 &&
  charlieStatus.aceSlots[0].material === 'PETG' &&
  charlieStatus.aceSlots[1].material === 'PLA');
check('Mein S1: cloud_kamera idle statt kamera unavailable',
  ha.haChooseCamera(charlieStates.filter(e =>
    e.entity_id.startsWith('camera.')), '', 's1').entityId ===
    'camera.charlies_s1_cloud_kamera');
const charlieHeat = ha.haFindHeating(charlieStates, [], {}, 's1');
check('Mein S1: Vorheizen über einstellen-Nummern',
  charlieHeat.kind === 'number' &&
  charlieHeat.nozzleEntity ===
    'number.charlies_s1_duese_einstellen' &&
  charlieHeat.bedEntity === 'number.charlies_s1_bett_einstellen');
check('Einfach: Normalweg ohne Diagnose-Listen, Einstellungen',
  haSrc.includes('Drucker wählen') &&
  haSrc.includes('Einstellungen → Diagnose') &&
  haSrc.includes('haSettingsDiagnoseHtml') &&
  !haSrc.includes("summary>Experten / ' +\n    'Diagnose (Testdruck"));

/* --- Fix: Mein S1 printer_id + Auswahl-Assistent ---
   Mock wie bei Nutzer: Mein S1 (Status/Bett/Cloud-Kamera/
   ACE PETG) + Kobra 3 V2 + ACE-Geräte. */
const charliePrintStates = [
  ent('sensor.charlies_s1_aktueller_status', 'idle',
    'Mein S1 Aktueller Status'),
  ent('sensor.charlies_s1_betttemperatur', '24',
    'Mein S1 Betttemperatur'),
  ent('camera.charlies_s1_cloud_kamera', 'idle',
    'Mein S1 Cloud Kamera'),
  ent('sensor.charlies_s1_ace_fach_1', 'PETG',
    'Mein S1 ACE Fach 1'),
  ent('sensor.kobra_3_v2_status', 'idle', 'Kobra 3 V2 Status')
];
function svcPrinterOptions(options) {
  return [{ domain: 'anycubic_ha_integration', services: {
    print_and_upload_save_in_cloud: { fields: {
      config_entry: { selector: { select: {
        options: ['entryA'] } } },
      printer_id: { selector: { select: { options } } },
      device_id: {}, file_id: {}, slot_number: {} } } } }];
}
/* Service-Optionen beschriftet: alle S1-Namen ordnen zu,
   ACE-Option fällt raus, Kobra 3 blockiert S1 nicht. */
['Mein S1', 'S1', 'Kobra S1', 'Charlie']
  .forEach(label => {
    const disc = ha.haDiscoverPrintIds({
      states: charliePrintStates,
      services: svcPrinterOptions([
        { value: 111, label },
        { value: 222, label: 'Kobra 3 V2' },
        { value: 999, label: 'Mein S1 ACE' } ]),
      registry: {} }, {}, 's1');
    check('Service-Label „' + label + '“ = S1, ACE raus',
      disc.s1.printerId === '111' &&
      disc.k3v2.printerId === '222' &&
      !disc.ambiguous.s1.printerId);
  });
/* Service-Optionen unbeschriftet + Registry: Geräte-Kennung
   (identifiers) und config_entry am Gerät „Mein Kobra 3“,
   Entitäten desselben Geräts (auch opake), ACE ausgeschlossen. */
const charlieRegistry = {
  configEntries: [
    { entry_id: 'entryA', domain: 'anycubic_ha_integration',
      title: 'Anycubic Cloud' },
    { entry_id: 'fremd', domain: 'light', title: 'Licht' } ],
  devices: [
    { id: 'devCharlie', name: 'Mein Kobra 3',
      name_by_user: 'Mein S1', manufacturer: 'Anycubic',
      model: '', config_entries: ['fremd', 'entryA'],
      identifiers: [['anycubic_ha_integration',
        'charlies_s1_111'],
        ['anycubic_ha_integration', 'ace_999']] },
    { id: 'devAceCharlie', name: 'Mein S1 ACE',
      manufacturer: 'Anycubic', model: 'ACE 2 Pro',
      via_device_id: 'devCharlie', config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', 'ace_999']] },
    { id: 'devK3', name: 'Kobra 3 V2', manufacturer: 'Anycubic',
      model: 'Kobra 3 V2', config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', '222']] },
    { id: 'devAceK3', name: 'Kobra 3 V2 ACE',
      manufacturer: 'Anycubic', model: 'ACE Pro',
      via_device_id: 'devK3', config_entries: ['entryA'],
      identifiers: [['anycubic_ha_integration', 'ace_888']] } ],
  entities: [
    { entity_id: 'sensor.charlies_s1_aktueller_status',
      device_id: 'devCharlie', config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration',
      original_name: 'Aktueller Status' },
    { entity_id: 'sensor.charlies_s1_betttemperatur',
      device_id: 'devCharlie', config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration' },
    { entity_id: 'camera.charlies_s1_cloud_kamera',
      device_id: 'devCharlie', config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration' },
    { entity_id: 'sensor.opak_wohnzimmer',
      device_id: 'devCharlie', config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration' },
    { entity_id: 'sensor.charlies_s1_ace_fach_1',
      device_id: 'devAceCharlie', config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration' },
    { entity_id: 'sensor.kobra_3_v2_status',
      device_id: 'devK3', config_entry_id: 'entryA',
      platform: 'anycubic_ha_integration' } ]
};
const discCharliePool = ha.haDiscoverPrintIds({
  states: charliePrintStates,
  services: svcPrinterOptions(['111', '222']),
  registry: charlieRegistry }, {}, 's1');
check('Pool unbeschriftet + Registry-Kennung: S1 eindeutig',
  discCharliePool.s1.printerId === '111' &&
  discCharliePool.k3v2.printerId === '222' &&
  discCharliePool.s1.configEntry === 'entryA' &&
  discCharliePool.s1.deviceId === 'devCharlie' &&
  !discCharliePool.ambiguous.s1.printerId &&
  Object.keys(discCharliePool.selectedCandidates).length === 0);
check('Pool-Kandidaten mit Geräte-/Entitätsnamen angereichert',
  discCharliePool.pool.printerId.some(c =>
    c.value === '111' && /Charlie/.test(c.label)) &&
  discCharliePool.pool.printerId.some(c =>
    c.value === '222' && /Kobra 3/.test(c.label)) &&
  !JSON.stringify(discCharliePool.pool).includes('999'));
/* Assistent bei nur einem Kandidaten: bestätigen statt Fehler */
const wizardOneHtml = sandbox.haPrintIdWizardHtml('s1', {
  printerId: { value: '', ambiguous: true,
    ambiguousCandidates: [{ value: '111', label: 'Mein S1',
      source: 'Auswahlfeld der Start-Aktion' }],
    poolCandidates: [] } }, ['printer_id']);
check('Assistent 1 Kandidat: Name statt ID, speichern+weiter',
  wizardOneHtml.includes('einen möglichen Eintrag') &&
  wizardOneHtml.includes('Mein S1') &&
  wizardOneHtml.includes('Auswahl speichern und weiter') &&
  wizardOneHtml.includes('keine ID eintragen') &&
  !wizardOneHtml.includes('>111'));
/* Assistent bei leerer Kandidatenliste, aber Pool-Werten */
const wizardPoolHtml = sandbox.haPrintIdWizardHtml('s1', {
  printerId: { value: '', ambiguous: false,
    ambiguousCandidates: [],
    poolCandidates: [
      { value: '111', label: 'Mein S1',
        source: 'Auswahlfeld der Start-Aktion' },
      { value: '222', label: 'Kobra 3 V2',
        source: 'Auswahlfeld der Start-Aktion' } ] } },
  ['printer_id']);
check('Assistent leer+Pool: Pool-Werte mit Druckernamen',
  wizardPoolHtml.includes('Mein S1') &&
  wizardPoolHtml.includes('Kobra 3 V2') &&
  wizardPoolHtml.includes('Auswahl speichern und weiter'));
const discPoolOnly = ha.haDiscoverPrintIds({
  states: [], services: svcPrinterOptions(['111', '222']),
  registry: {} }, {}, 's1');
const poolOnlyInfo = ha.haMergePrintIds({}, discPoolOnly).info;
check('Discovery Pool ohne Entitäten: Assistent für S1 da',
  discPoolOnly.ambiguous.s1.printerId.candidates.length === 2 &&
  sandbox.haPrintIdWizardHtml('s1', poolOnlyInfo.s1, ['printer_id'])
    .includes('Auswahl speichern und weiter'));
/* Gefilterte Liste leer (Pool nur Kobra 3), Pool bleibt sichtbar */
const discPoolOther = ha.haDiscoverPrintIds({
  states: [idEnt('sensor.kobra_3_v2_status',
    { printer_id: '222' }, 'Kobra 3 V2 Status')],
  services: svcPrinterOptions(['222']), registry: {} },
  {}, 's1');
const poolOtherInfo = ha.haMergePrintIds({}, discPoolOther).info;
check('Discovery Kandidaten leer + Pool: Assistent statt Fehler',
  discPoolOther.ambiguous.s1.printerId.candidates.length === 0 &&
  discPoolOther.ambiguous.s1.printerId.poolCandidates.length ===
    1 &&
  sandbox.haPrintIdWizardHtml('s1', poolOtherInfo.s1, ['printer_id'])
    .includes('Kobra 3'));
/* Ablauf Schneller Slicer: 1 Pool-Kandidat -> Assistent direkt
   im Fehler, Auswahl speichern -> weiter zum Upload. */
storage.haSettings = { mapping: { s1: {
  status: 'sensor.charlies_s1_aktueller_status' }, k3v2: {} },
  cameraByPrinter: {}, last: { printer: 's1', material: 'PETG' },
  notify: { enabled: false }, saveInCloud: true };
requests.length = 0;
sandbox.haState.printIdDiscoveryLoading = false;
sandbox.haState.services = null;
sandbox.startHaFlow(gcode, cfg);
confirmOpts.onConfirm();
check('Slicer-Ablauf: erst lesende Discovery',
  requests.length === 1 && requests[0].kind === 'discovery');
const wizardFlowRes = { ok: true, states: charliePrintStates,
  services: svcPrinterOptions(['111']),
  registry: charlieRegistry };
/* Registry-Kennung würde 111 zuordnen; für den Assistenten-
   Ablauf Kennung entfernen, Pool bleibt 1 Kandidat. */
wizardFlowRes.registry = JSON.parse(
  JSON.stringify(charlieRegistry));
wizardFlowRes.registry.devices.forEach(d => {
  d.identifiers = [];
});
sandbox.__haResult(requests[0].id, JSON.stringify(wizardFlowRes));
check('Slicer-Ablauf: device_id-Ziel reicht, Upload getrennt',
  requests.length === 2 && requests[1].kind === 'upload' &&
  !requests.some(r => r.kind === 'callService'));

/* --- Fix: Vorheizen Düse UND Bett (Mein S1, PETG 85) --- */
const charlieHeatStates = [
  ent('sensor.charlies_s1_aktueller_status', 'idle',
    'Mein S1 Aktueller Status'),
  ent('sensor.charlies_s1_betttemperatur', '24',
    'Mein S1 Betttemperatur'),
  { entity_id: 'number.charlies_s1_betttemperatur',
    state: '0', attributes: {
      friendly_name: 'Mein S1 Betttemperatur' } },
  { entity_id: 'number.charlies_s1_betttemperatur_einstellen',
    state: '0', attributes: {
      friendly_name: 'Mein S1 Betttemperatur einstellen' } },
  { entity_id: 'number.charlies_s1_duesentemperatur_einstellen',
    state: '0', attributes: {
      friendly_name: 'Mein S1 Düsentemperatur einstellen' } },
  { entity_id: 'number.charlies_s1_ace_temperatur_einstellen',
    state: '0', attributes: {
      friendly_name: 'Mein S1 ACE Temperatur einstellen' } },
  { entity_id: 'number.kobra_3_v2_betttemperatur_einstellen',
    state: '0', attributes: {
      friendly_name: 'Kobra 3 V2 Betttemperatur einstellen' } }
];
const svcHeatNozzleOnly = [{ domain: 'anycubic_ha_integration',
  services: { preheat_printer: { fields: { printer_id: {},
    nozzle_temperature: {} } } } }];
const heatingCharlie = ha.haFindHeating(charlieHeatStates,
  svcHeatNozzleOnly, {}, 's1');
check('Vorheizen: Bett-Nummer einstellen erkannt, ACE/K3 raus',
  heatingCharlie.kind === 'number' &&
  heatingCharlie.bedEntity ===
    'number.charlies_s1_betttemperatur_einstellen' &&
  heatingCharlie.nozzleEntity ===
    'number.charlies_s1_duesentemperatur_einstellen');
const charlieHeatCalls = ha.haBuildHeatingCalls(heatingCharlie,
  { printerId: '111' }, 250, 85, 'preheat');
check('Vorheizen PETG: Düse 250 UND Bett 85 als number-Aufrufe',
  charlieHeatCalls.error === '' &&
  charlieHeatCalls.calls.length === 2 &&
  charlieHeatCalls.calls[0].data.entity_id ===
    'number.charlies_s1_duesentemperatur_einstellen' &&
  charlieHeatCalls.calls[0].data.value === 250 &&
  charlieHeatCalls.calls[1].data.entity_id ===
    'number.charlies_s1_betttemperatur_einstellen' &&
  charlieHeatCalls.calls[1].data.value === 85 &&
  charlieHeatCalls.coversNozzle && charlieHeatCalls.coversBed);
/* Service nur Düse + Bett-Nummer: gemischt, Bett wird gesetzt */
const heatingMixed = ha.haFindHeating(
  charlieHeatStates.filter(e =>
    !e.entity_id.includes('duesentemperatur_einstellen')),
  svcHeatNozzleOnly, {}, 's1');
const mixedCalls = ha.haBuildHeatingCalls(heatingMixed,
  { configEntry: 'entryA', deviceId: 'devS1', printerId: '111' },
  250, 85, 'preheat');
check('Vorheizen gemischt: Service Düse + Nummer Bett 85',
  mixedCalls.error === '' && mixedCalls.calls.length === 2 &&
  mixedCalls.calls.some(c =>
    c.data.nozzle_temperature === 250) &&
  mixedCalls.calls.some(c => c.data.entity_id ===
    'number.charlies_s1_betttemperatur_einstellen' &&
    c.data.value === 85));
/* Service-Felder deutsch: bett/duese zählen */
const heatingGermanSvc = ha.haFindHeating([], [{
  domain: 'anycubic_ha_integration', services: {
    vorheizen: { fields: { printer_id: {},
      duese_temperatur: {}, bett_temperatur: {} } } } }],
  {}, 's1');
const germanCalls = ha.haBuildHeatingCalls(heatingGermanSvc,
  { configEntry: 'entryA', deviceId: 'devS1', printerId: '111' },
  250, 85, 'preheat');
check('Vorheizen Service deutsch: Düse+Bett-Felder gesetzt',
  germanCalls.calls.length === 1 &&
  germanCalls.calls[0].data.duese_temperatur === 250 &&
  germanCalls.calls[0].data.bett_temperatur === 85);
/* Bett nicht setzbar: klarer Fehler, nichts senden */
const heatingNoBed = ha.haFindHeating(
  charlieHeatStates.filter(e =>
    !e.entity_id.includes('betttemperatur')), [], {}, 's1');
const noBedCalls = ha.haBuildHeatingCalls(heatingNoBed, {},
  250, 85, 'preheat');
check('Vorheizen ohne Bett: klarer Fehler, kein Düse-only',
  noBedCalls.calls.length === 0 &&
  noBedCalls.error.includes('Bett-Ziel kann nicht gesetzt') &&
  noBedCalls.error.includes('betttemperatur_einstellen') &&
  noBedCalls.error.includes('nicht nur die Düse'));
/* Rückmeldung Ziel/Ist für beide, Bett-Fehler klar */
const feedbackBedCold = ha.haPreheatFeedbackText(
  'Kobra S1 Combo', 'preheat',
  { nozzleTarget: 250, bedTarget: 85 },
  { nozzle: 24, nozzleTarget: 250, bed: 24, bedTarget: 0 });
check('Rückmeldung: Ziel/Ist beide + Bett NICHT gesetzt',
  feedbackBedCold.ok === false &&
  feedbackBedCold.bedOk === false &&
  feedbackBedCold.text.includes('Düse Ziel 250 °C') &&
  feedbackBedCold.text.includes('Bett Ziel 85 °C') &&
  feedbackBedCold.text.includes('Ist 24 °C') &&
  feedbackBedCold.text.includes('Bett-Ziel wurde NICHT'));
const feedbackOk = ha.haPreheatFeedbackText('Kobra S1 Combo',
  'preheat', { nozzleTarget: 250, bedTarget: 85 },
  { nozzle: 30, nozzleTarget: 250, bed: 26, bedTarget: 85 });
check('Rückmeldung: Düse+Bett Ziel bestätigt',
  feedbackOk.ok === true &&
  feedbackOk.text.includes('Düse und Bett heizen'));
/* Ablauf-Mock Vorheizen Mein S1: Bestätigung, Düse dann
   Bett, Rückmeldung + frische Ziel/Ist-Prüfung. */
storage.haSettings.mapping = { s1: {
  status: 'sensor.charlies_s1_aktueller_status',
  bed: 'sensor.charlies_s1_betttemperatur',
  bedTarget: 'number.charlies_s1_betttemperatur_einstellen',
  nozzleTarget:
    'number.charlies_s1_duesentemperatur_einstellen',
  printerId: '111' }, k3v2: {} };
storage.haSettings.last = { printer: 's1', material: 'PETG' };
sandbox.haState.states = charlieHeatStates;
sandbox.haState.services = svcHeatNozzleOnly;
sandbox.haState.status.s1 = { state: 'idle',
  stateLabel: 'Bereit', nozzle: 24, nozzleTarget: 0,
  bed: 24, bedTarget: 0 };
requests.length = 0;
timers.length = 0;
confirmOpts = null;
sandbox.askHaPreheat('s1', 'preheat');
check('Vorheizen-Ablauf: Bestätigung Düse 250 + Bett 85 PETG',
  confirmOpts && confirmOpts.title === 'Vorheizen?' &&
  confirmOpts.bodyHtml.includes('250') &&
  confirmOpts.bodyHtml.includes('85') &&
  confirmOpts.bodyHtml.includes('Bett auf') &&
  requests.length === 0);
confirmOpts.onConfirm();
check('Vorheizen-Ablauf: erst Düse-Nummer 250',
  requests.length === 1 &&
  requests[0].payload.data.entity_id ===
    'number.charlies_s1_duesentemperatur_einstellen' &&
  requests[0].payload.data.value === 250);
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: true }));
check('Vorheizen-Ablauf: dann Bett-Nummer 85',
  requests.length === 2 &&
  requests[1].payload.data.entity_id ===
    'number.charlies_s1_betttemperatur_einstellen' &&
  requests[1].payload.data.value === 85);
sandbox.__haResult(requests[1].id, JSON.stringify({ ok: true }));
check('Vorheizen-Ablauf: Rückmeldung Ziel Düse+Bett',
  infoShown.includes('Düse Ziel 250 °C') &&
  infoShown.includes('Bett Ziel 85 °C') &&
  timers.length >= 1);
timers[timers.length - 1].fn();
check('Vorheizen-Ablauf: frische Ziel/Ist-Prüfung angefragt',
  requests.length === 3 && requests[2].kind === 'states');
sandbox.__haResult(requests[2].id, JSON.stringify({ ok: true,
  body: charlieHeatStates.map(e => {
    if (e.entity_id ===
        'number.charlies_s1_betttemperatur_einstellen') {
      return Object.assign({}, e, { state: '85' });
    }
    if (e.entity_id ===
        'number.charlies_s1_duesentemperatur_einstellen') {
      return Object.assign({}, e, { state: '250' });
    }
    return e;
  }) }));
check('Vorheizen-Ablauf: Ziel/Ist beide bestätigt',
  infoShown.includes('Vorheizen bestätigt') &&
  infoShown.includes('Bett Ziel 85 °C') &&
  infoShown.includes('Düse und Bett heizen'));
/* Bett-Aufruf schlägt fehl: klarer Fehler, Düse gesetzt */
requests.length = 0;
timers.length = 0;
sandbox.haState.states = charlieHeatStates;
sandbox.haState.status.s1 = { state: 'idle',
  stateLabel: 'Bereit', nozzle: 24, bed: 24 };
sandbox.askHaPreheat('s1', 'preheat');
confirmOpts.onConfirm();
sandbox.__haResult(requests[0].id, JSON.stringify({ ok: true }));
sandbox.__haResult(requests[1].id, JSON.stringify({ ok: false,
  status: 500, error: 'Bett-Aktion abgelehnt' }));
check('Vorheizen-Ablauf Bett-Fehler: Bett NICHT gesetzt klar',
  infoShown.includes('Bett wurde NICHT gesetzt') &&
  infoShown.includes('Gesetzt: Düse auf 250 °C'));


/* --- v2.10.8: Payload exakt aus /api/services, 400-Diagnose,
   Kobra 3 V2 Vorheizen (Min/Max/Step, nur eigene Entitäten) --- */
const svcExact = { domain: 'anycubic_ha_integration',
  service: 'print_and_upload_save_in_cloud',
  fields: {
    config_entry: { required: true,
      selector: { select: { options: [
        { value: 'entryA', label: 'Anycubic Cloud' } ] } } },
    printer_id: { required: true,
      selector: { number: { min: 1, max: 999999, step: 1 } } },
    device_id: { selector: { device: {} } },
    file_id: { required: true, selector: { text: {} } },
    uploaded_gcode_file: { required: true,
      selector: { text: {} } },
    slot_number: { selector: { number: { min: 1, max: 8,
      step: 1 } } },
    unbekannt_optional: { selector: { boolean: {} } },
    optionen: { fields: {
      save_in_cloud: { required: true,
        selector: { boolean: {} }, default: true } } }
  } };
const builtExact = ha.haBuildPrintData(svcExact,
  { configEntry: 'entryA', printerId: '111', deviceId: 'devS1' },
  '0123456789abcdef0123456789abcdef', [2], { uploadedGcodeFile: 'box.gcode' });
check('v2.10.8 Payload exakt: nur Beschreibungs-Felder, keine Zusatz',
  JSON.stringify(Object.keys(builtExact.data).sort()) ===
    JSON.stringify(['config_entry', 'device_id', 'file_id',
      'printer_id', 'save_in_cloud', 'slot_number',
      'uploaded_gcode_file']) &&
  builtExact.missing.length === 0);
check('v2.10.8 Payload Typen: printer_id/Slot Zahl, Boolean, Text',
  builtExact.data.printer_id === 111 &&
  typeof builtExact.data.printer_id === 'number' &&
  builtExact.data.slot_number === 2 &&
  builtExact.data.save_in_cloud === true &&
  builtExact.data.file_id === '0123456789abcdef0123456789abcdef' &&
  builtExact.data.uploaded_gcode_file === '0123456789abcdef0123456789abcdef');
const builtNoExtra = ha.haBuildPrintData({ fields: {
  printer_id: { required: true }, file_id: { required: true } } },
  { configEntry: 'entryA', printerId: '111', deviceId: 'devS1' },
  'file-1', [1]);
check('v2.10.8 Keine Zusatzfelder trotz vorhandener IDs',
  JSON.stringify(Object.keys(builtNoExtra.data).sort()) ===
    JSON.stringify(['file_id', 'printer_id']));
const builtTarget = ha.haBuildPrintData(
  { fields: { file_id: { required: true } },
    target: { device: {} } },
  { deviceId: 'devS1' }, 'file-1', []);
check('v2.10.8 target.device -> device_id in Payload',
  builtTarget.data.device_id === 'devS1' &&
  builtTarget.missing.length === 0);
check('v2.10.8 target ohne Gerät ehrlich fehlend',
  ha.haBuildPrintData({ fields: { file_id: {} },
    target: { device: {} } }, {}, 'file-1', [])
    .missing.includes('device_id'));
check('v2.10.8 Ohne Service-Beschreibung nichts erfinden',
  ha.haBuildPrintData({ fields: null },
    { printerId: '111' }, 'file-1', [1]).missing
    .includes('service_beschreibung'));
/* Mein S1: Optionsliste mit Zahlenwerten, S1 gewinnt */
const svcCharlie = ha.haFindServices([{
  domain: 'anycubic_ha_integration', services: {
    print_and_upload_save_in_cloud: { fields: {
      config_entry: { required: true },
      printer_id: { required: true,
        selector: { select: { options: [
          { value: 111, label: 'Mein S1' },
          { value: 222, label: 'Kobra 3 V2' } ] } } },
      file_id: { required: true },
      slot_number: {} } } } }]).printSave;
const builtCharlie = ha.haBuildPrintData(svcCharlie,
  { configEntry: 'entryA', deviceId: 'devS1', printerId: '111' },
  'file-1', [1, 2]);
check('v2.10.8 Mein S1: printer_id 111 als Zahl, Slot-Liste',
  builtCharlie.data.printer_id === 111 &&
  JSON.stringify(builtCharlie.data.slot_number) === '[1,2]' &&
  builtCharlie.missing.length === 0);
/* Mock 400 mit Fehlerbody -> Diagnose kopierbar, ohne Token */
const mock400 = { ok: false, status: 400,
  error: 'Home Assistant hat die Anfrage als ungültig ' +
    'abgelehnt (400).',
  errorBody: '{"message":"required key not provided @ ' +
    'data[printer_id]","token":"GEHEIM-TOKEN-123",' +
    '"authorization":"Bearer GEHEIM-TOKEN-123"}' };
const lastErr400 = ha.haLastErrorFromResponse(mock400, 'start');
const diag400 = ha.haDiagnosisText({ lastError: lastErr400,
  serviceLines: ha.haServiceDescriptionLines(svcExact) });
check('v2.10.8 Mock 400: Diagnose mit Status + Body, ohne Token',
  diag400.includes('Letzter HA-Fehler: HTTP 400') &&
  diag400.includes('required key not provided') &&
  diag400.includes('Feld printer_id (Pflicht)') &&
  !diag400.includes('GEHEIM-TOKEN-123'));
check('v2.10.8 Mock 400: Fehlertext zeigt Body bereinigt',
  ha.haErrorText(mock400).full
    .includes('required key not provided') &&
  !ha.haErrorText(mock400).full.includes('GEHEIM-TOKEN-123'));
/* Kobra 3 V2 Vorheizen: nur K3-Entitäten, Min/Max/Step */
const k3HeatStates = [
  ent('sensor.kobra_3_v2_aktueller_status', 'idle',
    'Kobra 3 V2 Aktueller Status'),
  { entity_id: 'number.kobra_3_v2_duesentemperatur_einstellen',
    state: '0', attributes: {
      friendly_name: 'Kobra 3 V2 Düsentemperatur einstellen',
      min: 0, max: 300, step: 5 } },
  { entity_id: 'number.kobra_3_v2_betttemperatur_einstellen',
    state: '0', attributes: {
      friendly_name: 'Kobra 3 V2 Betttemperatur einstellen',
      min: 0, max: 80, step: 1 } },
  { entity_id: 'number.charlies_s1_duesentemperatur_einstellen',
    state: '0', attributes: {
      friendly_name: 'Mein S1 Düsentemperatur einstellen',
      min: 0, max: 300, step: 1 } },
  { entity_id: 'number.charlies_s1_betttemperatur_einstellen',
    state: '0', attributes: {
      friendly_name: 'Mein S1 Betttemperatur einstellen',
      min: 0, max: 110, step: 1 } } ];
const heatingK3 = ha.haFindHeating(k3HeatStates, [], { k3v2: {
  nozzleTarget: 'number.charlies_s1_duesentemperatur_einstellen',
  bedTarget: 'number.charlies_s1_betttemperatur_einstellen' } },
  'k3v2');
check('v2.10.8 Kobra 3: keine S1-Entitäten, auch nicht per Zuordnung',
  heatingK3.nozzleEntity ===
    'number.kobra_3_v2_duesentemperatur_einstellen' &&
  heatingK3.bedEntity ===
    'number.kobra_3_v2_betttemperatur_einstellen');
const k3Calls = ha.haBuildHeatingCalls(heatingK3, {}, 253, 85,
  'preheat');
check('v2.10.8 Kobra 3 Vorheizen: Step 5 rundet, Bett-Max 80 klemmt',
  k3Calls.error === '' && k3Calls.calls.length === 2 &&
  k3Calls.calls[0].domain === 'number' &&
  k3Calls.calls[0].service === 'set_value' &&
  JSON.stringify(Object.keys(k3Calls.calls[0].data).sort()) ===
    JSON.stringify(['entity_id', 'value']) &&
  k3Calls.calls[0].data.value === 255 &&
  typeof k3Calls.calls[0].data.value === 'number' &&
  k3Calls.calls[1].data.value === 80 &&
  k3Calls.bedTarget === 80 && k3Calls.coversBed);
check('v2.10.8 Clamp Min/Max/Step direkt',
  ha.haClampNumberValue(252, { min: 0, max: 300, step: 5 }) ===
    250 &&
  ha.haClampNumberValue(-5, { min: 0, max: 80, step: 1 }) === 0 &&
  ha.haClampNumberValue(85, { min: 0, max: 80, step: 1 }) === 80);
/* Ablauf-Mock Kobra 3 Vorheizen + 400 -> Diagnose gespeichert */
storage.haSettings.mapping = { s1: {}, k3v2: {
  status: 'sensor.kobra_3_v2_aktueller_status' } };
storage.haSettings.last = { printer: 'k3v2', material: 'PETG' };
sandbox.haState.states = k3HeatStates;
sandbox.haState.services = [];
sandbox.haState.status.k3v2 = { state: 'idle',
  stateLabel: 'Bereit', nozzle: 24, nozzleTarget: 0,
  bed: 24, bedTarget: 0 };
requests.length = 0;
confirmOpts = null;
sandbox.askHaPreheat('k3v2', 'preheat');
check('v2.10.8 Kobra 3 Ablauf: Bestätigung, noch nichts gesendet',
  confirmOpts && confirmOpts.title === 'Vorheizen?' &&
  requests.length === 0);
confirmOpts.onConfirm();
check('v2.10.8 Kobra 3 Ablauf: Düse number.set_value exakt',
  requests.length === 1 &&
  requests[0].payload.domain === 'number' &&
  requests[0].payload.service === 'set_value' &&
  requests[0].payload.data.entity_id ===
    'number.kobra_3_v2_duesentemperatur_einstellen' &&
  requests[0].payload.data.value === 250 &&
  Object.keys(requests[0].payload.data).length === 2);
sandbox.__haResult(requests[0].id, JSON.stringify(mock400));
check('v2.10.8 Kobra 3 Ablauf: danach Bett, geklemmt auf 80',
  requests.length === 2 &&
  requests[1].payload.data.entity_id ===
    'number.kobra_3_v2_betttemperatur_einstellen' &&
  requests[1].payload.data.value === 80);
sandbox.__haResult(requests[1].id, JSON.stringify(mock400));
check('v2.10.8 Kobra 3 Ablauf: 400 ehrlich + Diagnose ohne Token',
  infoShown.includes('Vorheizen nicht vollständig') &&
  infoShown.includes('required key not provided') &&
  !infoShown.includes('GEHEIM-TOKEN-123') &&
  storage.haLastError && storage.haLastError.status === 400 &&
  !JSON.stringify(storage.haLastError)
    .includes('GEHEIM-TOKEN-123'));

/* --- v2.10.11: Mein Kobra 3 = Kobra 3, Target, Kamera --- */
const charlieDruckStates = [
  ent('camera.charlie_druck_cloud_kamera', 'idle',
    'Mein Kobra 3 Cloud-Kamera'),
  ent('camera.charlie_druck_kamera', 'idle',
    'Mein Kobra 3 Kamera'),
  ent('camera.charlies_s1_cloud_kamera', 'idle',
    'Mein S1 Cloud Kamera'),
  { entity_id: 'number.charlie_druck_set_nozzle_temperature',
    state: '0', attributes: {
      friendly_name: 'Mein Kobra 3 Set Nozzle Temperature',
      min: 0, max: 300, step: 1 } },
  { entity_id: 'number.charlie_druck_set_bed_temperature',
    state: '0', attributes: {
      friendly_name: 'Mein Kobra 3 Set Bed Temperature',
      min: 0, max: 80, step: 1 } },
  { entity_id: 'number.charlies_s1_set_nozzle_temperature',
    state: '0', attributes: {
      friendly_name: 'Mein S1 Set Nozzle Temperature',
      min: 0, max: 300, step: 1 } },
  { entity_id: 'number.charlies_s1_set_bed_temperature',
    state: '0', attributes: {
      friendly_name: 'Mein S1 Set Bed Temperature',
      min: 0, max: 110, step: 1 } } ];
check('Mein Kobra 3 = Kobra 3, Mein S1 = S1',
  ha.haGuessPrinter(charlieDruckStates[0]) === 'k3v2' &&
  ha.haGuessPrinter(charlieDruckStates[2]) === 's1' &&
  ha.haTextPrinterKey('Mein Kobra 3') === 'k3v2' &&
  ha.haTextPrinterKey('Mein S1') === 's1');
const charlieCamChoice = ha.haChooseCamera(
  charlieDruckStates.filter(e =>
    e.entity_id.startsWith('camera.')), '', 'k3v2');
check('Kobra 3 Kamera: cloud idle zuerst, lokal als Fallback',
  charlieCamChoice.entityId ===
    'camera.charlie_druck_cloud_kamera' &&
  JSON.stringify(charlieCamChoice.fallbacks) === JSON.stringify([
    'camera.charlie_druck_cloud_kamera',
    'camera.charlie_druck_kamera']));
const heatingCharlieDruck = ha.haFindHeating(
  charlieDruckStates, [], {}, 'k3v2');
const charlieDruckCalls = ha.haBuildHeatingCalls(
  heatingCharlieDruck, {}, 250, 85, 'preheat');
check('Kobra 3 Vorheizen: Charlie-Druck-number.set_value exakt',
  charlieDruckCalls.calls.length === 2 &&
  charlieDruckCalls.calls[0].data.entity_id ===
    'number.charlie_druck_set_nozzle_temperature' &&
  charlieDruckCalls.calls[0].data.value === 250 &&
  charlieDruckCalls.calls[1].data.entity_id ===
    'number.charlie_druck_set_bed_temperature' &&
  charlieDruckCalls.calls[1].data.value === 80 &&
  charlieDruckCalls.calls.every(c =>
    Object.keys(c.data).length === 2));
const svcAnycubicReal = { domain: 'anycubic_cloud',
  service: 'print_and_upload_save_in_cloud', fields: {
    config_entry: { required: true,
      selector: { config_entry: {} } },
    device_id: { selector: { device: {} } },
    printer_id: { selector: { number: { min: 0, step: 1 } } },
    slot_number: { example: [1, 2], selector: { object: {} } },
    uploaded_gcode_file: { required: true,
      selector: { file: {} } } } };
const builtTargetReal = ha.haBuildPrintData(svcAnycubicReal,
  { configEntry: 'entryA', deviceId: 'devK3', printerId: '222' },
  '0123456789abcdef0123456789abcdef', [1], { uploadedGcodeFile: 'box.gcode' });
check('Anycubic Payload: config+device-Ziel+file_id+Slot-Liste',
  builtTargetReal.missing.length === 0 &&
  builtTargetReal.data.config_entry === 'entryA' &&
  builtTargetReal.data.device_id === 'devK3' &&
  builtTargetReal.data.printer_id === 222 &&
  builtTargetReal.data.uploaded_gcode_file === '0123456789abcdef0123456789abcdef' &&
  JSON.stringify(builtTargetReal.data.slot_number) === '[1]');
check('Anycubic Payload: printer_id allein blockiert',
  ha.haBuildPrintData(svcAnycubicReal,
    { configEntry: 'entryA', printerId: '222' },
    '0123456789abcdef0123456789abcdef', [1]).missing.includes('device_id'));


/* --- v2.10.11: HA 400 print_and_upload (Nino6689) ---
   Echte Schema-Form: config_entry Pflicht, device_id Ziel,
   printer_id optional Zahl, slot_number Liste,
   uploaded_gcode_file = file_id (32 Hex). Geräte-Kennung
   "<user>-<printer>" darf nie als printer_id raus. */
const svcNino = { domain: 'anycubic_cloud',
  service: 'print_and_upload_save_in_cloud', fields: {
    config_entry: { required: true, selector: {
      config_entry: { integration: 'anycubic_cloud' } } },
    device_id: { required: false, selector: {
      device: { integration: 'anycubic_cloud' } } },
    printer_id: { required: false, selector: { number: {
      min: 0, max: 9999999999999999999, step: 1, mode: 'box' } } },
    slot_number: { required: false, example: [1, 2],
      selector: { object: {} } },
    uploaded_gcode_file: { required: true, selector: {
      file: { accept: '.gcode,.pwsp,.pwsq,.zip' } } } } };
const builtNinoBad = ha.haBuildPrintData(svcNino,
  { configEntry: 'entryA', deviceId: 'devS1',
    printerId: '98765-12345678' },
  '0123456789abcdef0123456789abcdef', [1],
  { uploadedGcodeFile: 'box.gcode' });
check('v2.10.11 Nino-Payload: exakt 4 Felder, kein printer_id',
  JSON.stringify(Object.keys(builtNinoBad.data).sort()) ===
    JSON.stringify(['config_entry', 'device_id', 'slot_number',
      'uploaded_gcode_file']) &&
  builtNinoBad.missing.length === 0 &&
  builtNinoBad.data.uploaded_gcode_file ===
    '0123456789abcdef0123456789abcdef' &&
  JSON.stringify(builtNinoBad.data.slot_number) === '[1]');
check('v2.10.11 Dateiname statt file_id wird nicht gesendet',
  ha.haBuildPrintData(svcNino,
    { configEntry: 'entryA', deviceId: 'devS1' },
    'box.gcode', [1]).missing.includes('uploaded_gcode_file'));
check('v2.10.11 printer_id-Format + file_id-Format',
  ha.haIsValidPrinterId('12345678') &&
  !ha.haIsValidPrinterId('98765-12345678') &&
  !ha.haIsValidPrinterId('') &&
  ha.haIsHaFileId('0123456789abcdef0123456789abcdef') &&
  !ha.haIsHaFileId('box.gcode'));
/* Registry wie Nino: identifiers user-printer / user-printer-ace0,
   serial_number + hw_version mit printer_id */
const discNino = ha.haDiscoverPrintIds({
  states: [], services: [], registry: {
    configEntries: [{ entry_id: 'entryA',
      domain: 'anycubic_cloud', title: 'Anycubic Cloud' }],
    devices: [
      { id: 'devS1', name: 'Mein S1', model: 'Kobra S1 Combo',
        manufacturer: 'Anycubic', config_entries: ['entryA'],
        serial_number: '12345678',
        hw_version: 'Printer ID: 12345678',
        identifiers: [['anycubic_cloud', '98765-12345678']] },
      { id: 'devAceS1', name: 'Mein S1 ACE Pro',
        model: 'ACE Pro', manufacturer: 'Anycubic',
        via_device_id: 'devS1', config_entries: ['entryA'],
        identifiers: [['anycubic_cloud',
          '98765-12345678-ace0']] },
      { id: 'devK3', name: 'Mein Kobra 3', model: 'Kobra 3 V2',
        manufacturer: 'Anycubic', config_entries: ['entryA'],
        serial_number: '87654321',
        hw_version: 'Printer ID: 87654321',
        identifiers: [['anycubic_cloud', '98765-87654321']] } ],
    entities: [
      { entity_id: 'sensor.charlies_s1_status', device_id: 'devS1',
        config_entry_id: 'entryA', platform: 'anycubic_cloud' },
      { entity_id: 'sensor.charlie_druck_status',
        device_id: 'devK3', config_entry_id: 'entryA',
        platform: 'anycubic_cloud' } ] } }, {}, 's1');
check('v2.10.11 Discovery: printer_id aus Kennung/serial, ACE raus',
  discNino.s1.printerId === '12345678' &&
  discNino.k3v2.printerId === '87654321' &&
  discNino.s1.deviceId === 'devS1' &&
  discNino.s1.configEntry === 'entryA');
const mergedBadStored = ha.haMergePrintIds(
  { s1: { printerId: '98765-12345678',
      printerIdSource: 'manuell' }, k3v2: {} }, discNino);
check('v2.10.11 Alt gespeichertes Kennungs-printer_id ersetzt',
  mergedBadStored.mapping.s1.printerId === '12345678' &&
  mergedBadStored.changed);
const mergedBadCleared = ha.haMergePrintIds(
  { s1: { printerId: '98765-12345678' }, k3v2: {} },
  { s1: { sources: {} }, k3v2: { sources: {} },
    ambiguous: { s1: {}, k3v2: {} }, pool: {} });
check('v2.10.11 Ungültiges printer_id ohne Fund gelöscht',
  !mergedBadCleared.mapping.s1.printerId &&
  mergedBadCleared.changed);
/* Diagnose: Payload bereinigt + HA-Antwort, IDs gekürzt/Hash */
const payloadDiag = ha.haSanitizePayloadForDiag(
  'anycubic_cloud', 'print_and_upload_save_in_cloud',
  builtNinoBad.data);
const diagPayloadText = ha.haDiagnosisText({ lastError:
  ha.haLastErrorFromResponse({ ok: false, status: 400,
    error: 'abgelehnt', errorBody: '' }, 'callService',
    payloadDiag) });
check('v2.10.11 Diagnose: Payload + leere 400-Antwort erklärt',
  diagPayloadText.includes('Gesendete Payload') &&
  diagPayloadText.includes(
    'anycubic_cloud.print_and_upload_save_in_cloud') &&
  diagPayloadText.includes('slot_number: [1]') &&
  diagPayloadText.includes('HA-Antwort: (leer') &&
  !diagPayloadText.includes('entryA') &&
  !diagPayloadText.includes('devS1') &&
  !diagPayloadText.includes('0123456789abcdef0123456789abcdef'));
check('v2.10.11 Diagnose-Knöpfe kopieren + teilen',
  ha.haDiagButtonsHtml().includes('Diagnose kopieren') &&
  ha.haDiagButtonsHtml().includes('Diagnose teilen'));
/* Ablauf: Start-400 zeigt Diagnose-Knöpfe direkt, kein Retry */
storage.haSettings = { mapping: { s1: {
  status: 'sensor.kobra_s1_status', configEntry: 'entry1',
  deviceId: 'dev-s1', printerId: '98765-12345678' }, k3v2: {} },
  notify: { enabled: false }, saveInCloud: true,
  last: { printer: 's1', material: 'PETG' } };
sandbox.haState.found = found;
sandbox.haSendState = { gcode: gcode, cfg: cfg,
  fileId: '0123456789abcdef0123456789abcdef',
  service: found.printSave, slots: [2], selectedSlot: '2' };
requests.length = 0;
sandbox.doHaStart();
const start400Req = requests[requests.length - 1];
check('v2.10.11 Ablauf: Payload ohne printer_id gesendet',
  start400Req.kind === 'callService' &&
  !('printer_id' in start400Req.payload.data) &&
  start400Req.payload.data.device_id === 'dev-s1');
sandbox.__haResult(start400Req.id, JSON.stringify({
  ok: false, status: 400, error: 'HA 400', errorBody: '' }));
check('v2.10.11 Ablauf: 400 mit Diagnose-Knöpfen, kein Retry',
  requests.length === 1 &&
  sandbox.__sendHtml.includes('Diagnose kopieren') &&
  sandbox.__sendHtml.includes('Diagnose teilen') &&
  storage.haLastError && storage.haLastError.status === 400 &&
  storage.haLastError.payload &&
  storage.haLastError.payload.service.includes(
    'print_and_upload_save_in_cloud') &&
  !JSON.stringify(storage.haLastError).includes('dev-s1'));


/* --- Diagnose-Fall: Rollen vertauscht, Kamera unavailable,
   Bett-Ist war number. Strikt je Drucker korrigieren. --- */
const swapStates = [
  ent('sensor.charlies_s1_aktueller_status', 'idle',
    'Mein S1 Aktueller Status'),
  ent('sensor.charlie_druck_aktueller_status', 'printing',
    'Mein Kobra 3 Aktueller Status'),
  ent('sensor.charlies_s1_aktuelle_schicht', '12',
    'Mein S1 Aktuelle Schicht'),
  ent('sensor.charlie_druck_aktuelle_schicht', '34',
    'Mein Kobra 3 Aktuelle Schicht'),
  ent('sensor.charlies_s1_betttemperatur', '24',
    'Mein S1 Betttemperatur'),
  { entity_id: 'number.charlies_s1_betttemperatur',
    state: '85', attributes: { friendly_name:
      'Mein S1 Betttemperatur' } },
  ent('camera.charlies_s1_kamera', 'unavailable',
    'Mein S1 Kamera'),
  ent('camera.charlies_s1_cloud_kamera', 'idle',
    'Mein S1 Cloud-Kamera'),
  /* friendly_name/Modell des anderen Druckers darf nicht ziehen */
  { entity_id: 'sensor.charlie_druck_fortschritt', state: '55',
    attributes: { friendly_name: 'Mein S1 Fortschritt',
      model: 'Kobra S1' } },
];
const swapDisc = ha.haDiscoverEntities(swapStates);
check('Rollen strikt: S1-Schicht von Mein S1, K3 von Mein Kobra 3',
  swapDisc.byPrinter.s1.layer ===
    'sensor.charlies_s1_aktuelle_schicht' &&
  swapDisc.byPrinter.k3v2.layer ===
    'sensor.charlie_druck_aktuelle_schicht');
check('Rollen strikt: Status je Drucker, nicht vertauscht',
  swapDisc.byPrinter.s1.status ===
    'sensor.charlies_s1_aktueller_status' &&
  swapDisc.byPrinter.k3v2.status ===
    'sensor.charlie_druck_aktueller_status');
check('Bett-Ist ist sensor, number ist Bett-Ziel',
  swapDisc.byPrinter.s1.bed ===
    'sensor.charlies_s1_betttemperatur' &&
  swapDisc.byPrinter.s1.bedTarget ===
    'number.charlies_s1_betttemperatur');
check('Kamera-Discovery: cloud_kamera idle statt kamera unavailable',
  swapDisc.byPrinter.s1.camera ===
    'camera.charlies_s1_cloud_kamera');
check('Kamera-Wahl: gespeicherte unavailable -> cloud idle',
  ha.haChooseCamera(swapStates.filter(e =>
      e.entity_id.startsWith('camera.')),
    'camera.charlies_s1_kamera', 's1').entityId ===
    'camera.charlies_s1_cloud_kamera');
const swapMerged = ha.haMergeMapping({
  s1: { layer: 'sensor.charlie_druck_aktuelle_schicht',
    bed: 'number.charlies_s1_betttemperatur',
    camera: 'camera.charlies_s1_kamera' },
  k3v2: { status: 'sensor.charlies_s1_aktueller_status' }
}, swapDisc);
check('Gespeicherte vertauschte Rollen werden korrigiert',
  swapMerged.s1.layer ===
    'sensor.charlies_s1_aktuelle_schicht' &&
  swapMerged.s1.bed === 'sensor.charlies_s1_betttemperatur' &&
  swapMerged.s1.camera ===
    'camera.charlies_s1_cloud_kamera' &&
  swapMerged.k3v2.status ===
    'sensor.charlie_druck_aktueller_status');
const swapParsed = ha.haParseStatus(swapStates, {
  status: 'sensor.charlie_druck_aktueller_status',
  bed: 'number.charlies_s1_betttemperatur' }, 's1');
check('Status-Lesen ignoriert fremden Drucker + number als Ist',
  swapParsed && swapParsed.state === 'idle' &&
  swapParsed.bed === 24);


/* --- v2.10.12 Diagnose 16.12.: ACE-Restzeit, Lüfter, Binary,
   Token-Feld, Schritt-Fehler, Payload-Typen --- */
const diagStates = [
  ent('sensor.charlies_s1_aktueller_status', 'idle'),
  ent('sensor.charlies_s1_betttemperatur', '24'),
  ent('number.charlies_s1_betttemperatur_einstellen', '85'),
  ent('sensor.charlies_s1_ace_trocknung_restzeit', '30'),
  ent('sensor.charlies_s1_restzeit', '90'),
  ent('sensor.charlie_druck_aktuelle_schicht', '34'),
  ent('sensor.charlies_s1_aktuelle_schicht', '12'),
  ent('sensor.charlies_s1_schichten_gesamt', '100'),
  ent('sensor.charlie_druck_aktueller_status', 'printing'),
  ent('binary_sensor.charlies_s1_druck_lauft', 'off',
    'Mein S1 Druck läuft'),
  ent('sensor.charlie_druck_druckgeschwindigkeit', '100'),
  ent('number.charlie_druck_luftergeschwindigkeit_einstellen', '50',
    'Mein Kobra 3 Lüftergeschwindigkeit einstellen'),
  ent('camera.charlies_s1_kamera', 'unavailable'),
  ent('camera.charlies_s1_cloud_kamera', 'idle'),
  ent('camera.charlie_druck_kamera', 'unavailable'),
  ent('camera.charlie_druck_cloud_kamera', 'idle')
];
const diagDisc = ha.haDiscoverEntities(diagStates);
check('Diagnose S1: Bett-Ist sensor, Restzeit nicht ACE-Trocknung',
  diagDisc.byPrinter.s1.bed ===
    'sensor.charlies_s1_betttemperatur' &&
  diagDisc.byPrinter.s1.bedTarget ===
    'number.charlies_s1_betttemperatur_einstellen' &&
  diagDisc.byPrinter.s1.remaining ===
    'sensor.charlies_s1_restzeit' &&
  diagDisc.byPrinter.s1.layer ===
    'sensor.charlies_s1_aktuelle_schicht' &&
  diagDisc.byPrinter.s1.totalLayers ===
    'sensor.charlies_s1_schichten_gesamt' &&
  diagDisc.byPrinter.s1.camera ===
    'camera.charlies_s1_cloud_kamera');
check('Diagnose K3: Status/Speed/Kamera strikt Mein Kobra 3',
  diagDisc.byPrinter.k3v2.status ===
    'sensor.charlie_druck_aktueller_status' &&
  diagDisc.byPrinter.k3v2.speed ===
    'sensor.charlie_druck_druckgeschwindigkeit' &&
  diagDisc.byPrinter.k3v2.fan ===
    'number.charlie_druck_luftergeschwindigkeit_einstellen' &&
  diagDisc.byPrinter.k3v2.camera ===
    'camera.charlie_druck_cloud_kamera' &&
  ha.haEntityRole(diagStates[9]) === 'printing');
const diagMerged = ha.haMergeMapping({
  s1: { bed: 'number.charlies_s1_betttemperatur_einstellen',
    remaining: 'sensor.charlies_s1_ace_trocknung_restzeit',
    layer: 'sensor.charlie_druck_aktuelle_schicht',
    camera: 'camera.charlies_s1_kamera' },
  k3v2: { status: 'binary_sensor.charlies_s1_druck_lauft',
    speed: 'number.charlie_druck_luftergeschwindigkeit_einstellen',
    camera: 'camera.charlie_druck_kamera' }
}, diagDisc);
check('Diagnose Migration: falsche Alt-Rollen korrigiert',
  diagMerged.s1.bed === 'sensor.charlies_s1_betttemperatur' &&
  diagMerged.s1.remaining === 'sensor.charlies_s1_restzeit' &&
  diagMerged.s1.layer ===
    'sensor.charlies_s1_aktuelle_schicht' &&
  diagMerged.s1.camera === 'camera.charlies_s1_cloud_kamera' &&
  diagMerged.k3v2.status ===
    'sensor.charlie_druck_aktueller_status' &&
  diagMerged.k3v2.speed ===
    'sensor.charlie_druck_druckgeschwindigkeit' &&
  diagMerged.k3v2.camera ===
    'camera.charlie_druck_cloud_kamera');
check('Diagnose Kamera-Fallback: gespeichert unavailable -> cloud',
  ha.haChooseCamera(diagStates.filter(e =>
      e.entity_id.startsWith('camera.')),
    'camera.charlie_druck_kamera', 'k3v2').entityId ===
    'camera.charlie_druck_cloud_kamera');
const diagExport = ha.haDiagnosisText({ configured: true,
  tokenOk: true, reachable: true,
  error: 'token=GEHEIM-TOKEN-123',
  lastError: ha.haLastErrorFromResponse({ ok: false, status: 400,
    error: 'abgelehnt',
    errorBody: '{"token":"GEHEIM-TOKEN-123","message":"x"}' },
    'start') });
check('Diagnose-Export: kein Token-Feld, kein Token-Wert',
  !/token/i.test(diagExport) &&
  !diagExport.includes('GEHEIM-TOKEN-123'));
check('Schritt-Fehler: Upload vs. Start-Aktion klar getrennt',
  /Schritt 1 \(Upload/.test(
    ha.haStepErrorText('upload', { ok: false, status: 400,
      error: 'x' })) &&
  /Schritt 2 \(Start-Aktion/.test(
    ha.haStepErrorText('start', { ok: false, status: 400,
      error: 'x' })) &&
  /Upload \(Schritt 1\) war in Ordnung/.test(
    ha.haStepErrorText('start', { ok: false, status: 400,
      error: 'x' })));
const builtDiag = ha.haBuildPrintData(svcNino,
  { configEntry: 'entryA', deviceId: 'devS1',
    printerId: '12345678', status: 'sensor.charlies_s1_status' },
  '0123456789abcdef0123456789abcdef', [2],
  { uploadedGcodeFile: 'box.gcode' });
check('Payload Diagnose: printer_id Zahl, Slot Liste, exakt Felder',
  builtDiag.missing.length === 0 &&
  builtDiag.data.printer_id === 12345678 &&
  typeof builtDiag.data.printer_id === 'number' &&
  JSON.stringify(builtDiag.data.slot_number) === '[2]' &&
  JSON.stringify(Object.keys(builtDiag.data).sort()) ===
    JSON.stringify(['config_entry', 'device_id', 'printer_id',
      'slot_number', 'uploaded_gcode_file']));
check('Payload: Entitäts-ID als config_entry wird blockiert',
  ha.haBuildPrintData(svcNino,
    { configEntry: 'sensor.charlies_s1_status',
      deviceId: 'devS1', printerId: '12345678' },
    '0123456789abcdef0123456789abcdef', [1])
    .missing.includes('config_entry'));

check('Bereit: available/finished/idle/bereit',
  ['available','finished','idle','bereit'].every(x =>
    ha.haIsReadyState(x)));
check('Blockiert: printing/paused/offline/unavailable',
  ['printing','paused','offline','unavailable'].every(x =>
    !ha.haIsReadyState(x)));
check('Blocker nennt Drucker und Status',
  ha.haReadyBlocker('Mein S1',
    { state: 'printing', rawState: 'printing' })
    .includes('Mein S1 ist nicht bereit (Status: printing)'));
console.log('HA-Test: '  + (failures ? failures + ' Fehler'
  : 'alle Prüfungen ok'));
if (failures) process.exit(1);
