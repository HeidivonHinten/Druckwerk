'use strict';
/* Mock-Tests für die Drucker-Status-Anzeige (Cloud/LAN, nur lesend).
   Keine echten Drucker, keine echten Zugangsdaten. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const www = path.join(__dirname, '..', 'assets', 'www');
const printersJs = fs.readFileSync(path.join(www, 'printers.js'), 'utf8');

const sandbox = {
  console: console,
  location: { hash: '#/printers' },
  document: { getElementById: () => null },
  store: {
    get: (key, fallback) => fallback,
    set: () => {}
  },
  esc: s => String(s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  bottomNav: () => '',
  app: { innerHTML: '', querySelectorAll: () => [] },
  setInterval: () => 0,
  clearInterval: () => {}
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(printersJs, sandbox);

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}

// Druck läuft (LAN-Mock)
const printing = sandbox.printerStatusHtml({
  online: true, state: 'printing', stateLabel: 'Druckt',
  progress: 44, nozzle: 250, nozzleTarget: 250, bed: 70, bedTarget: 70,
  chamber: null, layer: 132, totalLayers: 300, remainingSec: 5820,
  fileName: 'halterung.gcode',
  aceSlots: [
    { slot: 1, material: 'PETG', color: '#000000', remaining: 63 },
    { slot: 2, material: 'PLA', color: '#ff0000', remaining: null }
  ]
}, null, Date.now(), false);
check('Status: Druckt + Fortschritt', printing.includes('Druckt') &&
  printing.includes('44 %'));
check('Status: Schicht + Restzeit', printing.includes('Schicht 132 von 300') &&
  printing.includes('noch ca. 1 Std. 37 Min.'));
check('Status: Temperaturen', printing.includes('250 °C') &&
  printing.includes('70 °C'));
check('Status: ACE-Slots mit Material/Farbe',
  printing.includes('Slot 1 · PETG · 63 %') && printing.includes('#ff0000'));
check('Status: Dateiname', printing.includes('halterung.gcode'));

// Bereit / offline / Fehler / Laden
const idle = sandbox.printerStatusHtml({
  online: true, state: 'idle', stateLabel: 'Bereit', progress: null,
  nozzle: 24, bed: 23, chamber: null, aceSlots: []
}, null, null, false);
check('Status: Bereit ohne Fortschrittsbalken',
  idle.includes('Bereit') && !idle.includes('progress-line'));
const offline = sandbox.printerStatusHtml({
  online: false, state: 'offline', stateLabel: 'Offline',
  nozzle: null, bed: null, chamber: null, aceSlots: []
}, null, null, false);
check('Status: Offline', offline.includes('Offline') &&
  offline.includes('status-dot off'));
const err = sandbox.printerStatusHtml(null,
  'Drucker nicht erreichbar. Ist der LAN-Modus eingeschaltet?', null, false);
check('Status: deutscher Fehlertext', err.includes('LAN-Modus'));
const loading = sandbox.printerStatusHtml(null, null, null, true);
check('Status: Laden', loading.includes('Verbinde'));
const empty = sandbox.printerStatusHtml(null, null, null, false);
check('Status: Leerzustand', empty.includes('Aktualisieren'));

// Formatierungen
check('Restzeit Minuten', sandbox.fmtRemaining(900) === 'noch ca. 15 Min.');
check('Temperatur leer', sandbox.fmtTemp(null) === '–');


/* --- Etappe 4: Steuerung, Senden, Cloud-Weg (Mock, keine echten Daten) --- */
// Steuerknöpfe je nach Status
const printingBtns = sandbox.controlButtonsHtml('s1',
  { online: true, state: 'printing' });
check('Steuerung: Druckt -> Pause + Abbrechen',
  printingBtns.includes('data-control="pause"') &&
  printingBtns.includes('data-control="stop"') &&
  !printingBtns.includes('data-control="resume"'));
const pausedBtns = sandbox.controlButtonsHtml('s1',
  { online: true, state: 'paused' });
check('Steuerung: Pausiert -> Fortsetzen + Abbrechen',
  pausedBtns.includes('data-control="resume"') &&
  pausedBtns.includes('data-control="stop"'));
check('Steuerung: Bereit -> keine Knöpfe',
  sandbox.controlButtonsHtml('s1', { online: true, state: 'idle' }) === '');
check('Steuerung: Offline -> keine Knöpfe',
  sandbox.controlButtonsHtml('s1', { online: false, state: 'printing' }) === '');
check('Steuerung: kein Status -> keine Knöpfe',
  sandbox.controlButtonsHtml('s1', null) === '');

// Sende-Zielprüfung
check('Senden: i3 Mega S wird ehrlich abgelehnt',
  /kein Netzwerk/.test(sandbox.sendTargetProblem(
    { printer: 'i3' }, { s1: { mode: 'lan', ip: '192.168.1.50' } })));
check('Senden: Cloud-Modus -> LAN-Hinweis mit HA-Warnung',
  /Home Assistant/.test(sandbox.sendTargetProblem(
    { printer: 's1' }, { s1: { mode: 'cloud', ip: '' } })));
check('Senden: LAN ohne IP -> IP-Hinweis',
  /IP-Adresse/.test(sandbox.sendTargetProblem(
    { printer: 'k3v2' }, { k3v2: { mode: 'lan', ip: '  ' } })));
check('Senden: LAN mit IP -> ok',
  sandbox.sendTargetProblem({ printer: 's1' },
    { s1: { mode: 'lan', ip: '192.168.1.50' } }) === null);

// Eine Bestätigung vor Druckstart, keine Haken
const safety = sandbox.startConfirmationHtml('Kobra S1 Combo',
  '192.168.1.50', 'box_s1_PETG_0.28mm.gcode', 'PETG', '1');
check('Bestätigung: Bett/Drucker/Filament/erste Schicht, ein Knopf',
  safety.includes('Bett frei und sauber') &&
  safety.includes('Richtiger Drucker') &&
  safety.includes('Filament passt') &&
  safety.includes('ACE-Slot 1') &&
  safety.includes('Erste Schicht beobachten') &&
  safety.includes('Druck starten') &&
  !safety.includes('checkbox'));
check('Bestätigung: externe Spule',
  sandbox.startConfirmationHtml('Kobra 3 V2', '192.168.1.51',
    'x.gcode', 'PLA', 'extern').includes('externe Spule'));

// Cloud-Weg: Schritte ohne Zugangsdaten, mit HA-Hinweis
const cloud = sandbox.cloudStepsHtml(
  { gcodeName: 'box_s1_PETG_0.28mm.gcode' },
  { printer: 's1', material: 'PETG', aceSlot: '2' });
check('Cloud: Schritte speichern/App-Upload/Start Now',
  cloud.includes('Datei speichern') && cloud.includes('Cloud Space') &&
  cloud.includes('Start Now'));
check('Cloud: bleibt im Konto und Home Assistant',
  cloud.includes('Home Assistant') && cloud.includes('Kobra S1 Combo'));
check('Cloud: keine Zugangsdaten in der App',
  cloud.includes('speichert keine Zugangsdaten'));

// Bestätigungsdialog-Texte
check('Abbruch-Dialog ist deutlich',
  vm.runInContext('CONTROL_TEXTS.stop.body', sandbox).includes('endgültig'));

/* --- v2.3: HA-Status maximal + ehrliche Lücken --- */
const haRich = sandbox.printerStatusHtml({
  online: true, state: 'printing', stateLabel: 'Druckt',
  rawState: 'printing', source: 'ha', autoRefreshSec: 15,
  progress: 42, layer: 132, totalLayers: 300, remainingSec: 5820,
  etaTs: Date.now() + 5820 * 1000, fileName: 'box.gcode',
  nozzle: 248, nozzleTarget: 250, bed: 69, bedTarget: 70,
  chamber: 38, chamberTarget: null, fan: 80, fanUnit: '%',
  speed: 120, speedUnit: 'mm/s', flow: null,
  aceActiveSlot: '2',
  aceSlots: [{ slot: '2', material: 'PETG', color: '#112233',
    remaining: 62, active: true }]
}, null, Date.now(), false);
check('v2.3 Status: Ende-Uhrzeit + Ziel-Temperaturen',
  haRich.includes('fertig ca.') && haRich.includes('Ziel 250 °C') &&
  haRich.includes('Ziel 70 °C'));
check('v2.3 Status: Lüfter/Speed, Flow ehrlich fehlt',
  haRich.includes('80 %') && haRich.includes('120 mm/s') &&
  haRich.includes('Flow: liefert HA nicht'));
check('v2.3 Status: online, aktiver ACE-Slot, aktualisiert 15 Sek.',
  haRich.includes('online') && haRich.includes('aktiv') &&
  haRich.includes('aktualisiert') &&
  haRich.includes('automatisch alle 15 Sek.'));
const haSparse = sandbox.printerStatusHtml({
  online: true, state: 'printing', stateLabel: 'Druckt',
  source: 'ha', progress: null, layer: null, remainingSec: null,
  etaTs: null, fileName: '', nozzle: null, bed: null,
  chamber: null, fan: null, speed: null, flow: null, aceSlots: []
}, null, null, false);
check('v2.3 Status: Lücken als „liefert Home Assistant nicht“',
  haSparse.includes('liefert Home Assistant nicht') &&
  haSparse.includes('Dateiname: liefert'));

console.log('Drucker-Test: ' +
  (failures ? failures + ' Fehler' : 'alle Prüfungen ok'));
if (failures) process.exit(1);
