'use strict';
/* HA-Testdruck: geführter Ablauf, Sicherheit zuerst.
   Upload und Druckstart sind strikt getrennt. Kein Auto-Start,
   kein Auto-Retry. Start nur nach EINER klaren Bestätigung
   (keine Checkliste) + eindeutig zugeordneter HA-Entität.
   Entitäten werden nur vorgeschlagen, nie geraten ausgeführt.
   Keine Tokens hier. */
const { writeStl } = require('./stl');
const haStatus = require('./ha-status');

const CONFIRMATION = 'Bett frei, richtiger Drucker, Filament passt, ich beobachte die erste Schicht.';
const ACTIONS = ['upload', 'start', 'pause', 'resume', 'cancel'];
const KEYWORDS = {
  start: /(start|print|drucken|druck_start|begin)/i,
  resume: /(resume|fortsetzen|weiter|continue)/i,
  pause: /(pause|pausieren)/i,
  cancel: /(cancel|abort|stop|abbrechen|abbruch)/i,
  upload: /(upload|hochladen|senden|send_file|datei)/i,
  status: /(status|state|zustand|print_status|druckstatus)/i,
  progress: /(progress|fortschritt|percent|prozent)/i
};
function isPrinterEntity(e) {
  return /anycubic|kobra|drucker|printer/i
    .test(String(e.id || '') + ' ' + String(e.name || ''));
}
function domainOf(id) { return String(id || '').split('.')[0] || ''; }
/* Vorschläge aus Entitätenliste: Aktionen per Schlüsselwort,
   Status/Fortschritt/Temperaturen nur aus der sicheren Erkennung
   (ha-status: eigene Entität oder Attribute, keine Sollwerte,
   keine mehrdeutigen Entitäten). Manuelle Zuordnung bleibt. */
function suggestEntities(entities, manual, opts = {}) {
  const out = { start: [], resume: [], pause: [], cancel: [],
    upload: [], status: [], progress: [], nozzle: [], bed: [],
    chamber: [], remaining: [], layer: [], totalLayers: [],
    speed: [], cameras: [], byPrinter: {} };
  for (const e of entities || []) {
    if (!e || !e.id) continue;
    const domain = domainOf(e.id);
    const hay = e.id + ' ' + (e.name || '');
    if (domain === 'camera') {
      /* Nur Druckerkameras vorschlagen, nie z. B. die Küchenkamera. */
      if (haStatus.isPrinterCamera(e)) out.cameras.push(e.id);
      continue;
    }
    if (!isPrinterEntity(e) && domain !== 'button') continue;
    if (domain === 'button' || domain === 'switch') {
      /* Reihenfolge wichtig: resume/cancel/pause vor start,
         damit „pause_print“ nicht als Start gilt. */
      if (KEYWORDS.resume.test(hay)) out.resume.push(e.id);
      else if (KEYWORDS.cancel.test(hay)) out.cancel.push(e.id);
      else if (KEYWORDS.pause.test(hay)) out.pause.push(e.id);
      else if (KEYWORDS.upload.test(hay)) out.upload.push(e.id);
      else if (KEYWORDS.start.test(hay)) out.start.push(e.id);
    }
  }
  const analysis = haStatus.analyzePrinters(entities || [],
    manual || {}, opts);
  for (const role of ['status', 'progress', 'nozzle', 'bed',
      'chamber', 'remaining', 'layer', 'totalLayers', 'speed',
      'camera']) {
    const key = role === 'camera' ? 'cameras' : role;
    for (const id of analysis.suggestions[role] || [])
      if (!out[key].includes(id)) out[key].push(id);
  }
  /* Vorschläge strikt je Drucker (charlies_s1 != charlie_druck):
     der Renderer ersetzt damit falsche Alt-Zuordnungen nur
     durch Entitäten des ausgewählten Druckers. */
  for (const printer of analysis.printers || []) {
    const roles = {};
    for (const [role, src] of Object.entries(printer.sources || {}))
      roles[role] = src.entity;
    out.byPrinter[printer.key] = roles;
  }
  out.analysis = analysis;
  return out;
}
/* Erlaubter HA-Service für eine zugeordnete Entität. Alles andere
   wird abgelehnt – DruckWerk ruft keine beliebigen Services. */
function serviceForAction(action, entityId) {
  if (!ACTIONS.includes(action))
    throw new Error('Unbekannte Drucker-Aktion.');
  const domain = domainOf(entityId);
  if (!entityId || !/^[a-z_]+\.[a-z0-9_]+$/i.test(entityId))
    throw new Error('Bitte zuerst eine Home-Assistant-Entität für diese Aktion auswählen. DruckWerk rät keine Entität.');
  if (domain === 'button')
    return { domain: 'button', service: 'press',
      data: { entity_id: entityId } };
  if (domain === 'switch' && (action === 'start' || action === 'resume'))
    return { domain: 'switch', service: 'turn_on',
      data: { entity_id: entityId } };
  throw new Error('Diese Entität (' + entityId + ') kann DruckWerk nicht sicher als „' +
    action + '“ auslösen. Bitte eine Button-Entität des Druckers in Home Assistant auswählen.');
}
function validateStart(state) {
  const s = state || {};
  const errors = [];
  if (!s.connected)
    errors.push('Home Assistant ist noch nicht verbunden. Zuerst „Verbindung prüfen“.');
  if (s.printerStatus && !haStatus.isReadyPhase(s.printerStatus.phase || s.printerStatus.state))
    errors.push(haStatus.readyBlocker(s.printerName, s.printerStatus));
  if (!s.uploaded)
    errors.push('Die Testdatei ist noch nicht hochgeladen. Upload ist ein eigener Schritt vor dem Start.');
  if (!s.confirmed)
    errors.push('Bitte bestätigen: „' + CONFIRMATION + '“');
  if (!s.startEntity)
    errors.push('Keine Start-Entität ausgewählt. Bitte die Start-/Drucken-Entität deines Druckers in Home Assistant zuordnen.');
  return errors;
}
/* print_and_upload-Aktion: Upload+Start in einem HA-Aufruf,
   deshalb dieselben Tore wie Start (eine Bestätigung +
   verbunden) plus gewählte G-Code-Datei und
   Drucker. Kein Auto-Upload/Start, genau ein Aufruf. */
function validateServiceStart(state) {
  const s = state || {};
  const errors = [];
  if (!s.connected)
    errors.push('Home Assistant ist noch nicht verbunden. Zuerst „Verbindung prüfen“.');
  if (s.printerStatus && !haStatus.isReadyPhase(s.printerStatus.phase || s.printerStatus.state))
    errors.push(haStatus.readyBlocker(s.printerName, s.printerStatus));
  if (!s.file && !s.uploadedName)
    errors.push('Keine G-Code-Datei gewählt. Die Start-Aktion braucht die lokale .gcode-Datei oder die bereits hochgeladene Datei (uploaded_gcode_file kommt aus dem Upload).');
  if (!s.confirmed)
    errors.push('Bitte bestätigen: „' + CONFIRMATION + '“');
  if (!s.printerKey)
    errors.push('Kein Drucker für die print_and_upload-Aktion ausgewählt.');
  if (!s.service)
    errors.push('Keine print_and_upload-Aktion in Home Assistant gefunden. Start dann über die Button-Entität.');
  return errors;
}
function interpretStatus(entity) {
  if (!entity) return { label: 'Kein Status', phase: 'unbekannt' };
  /* Attribute alternativer Entitäten mitlesen (print_status/state/
     status, progress-Varianten); unavailable = offline, nicht
     „unbekannt“. 100 % ohne Status ist kein Fortschritt. */
  const a = haStatus.analyzePrinters([entity], {});
  const p = a.printers[0];
  if (p) return { label: p.statusLabel, phase: p.phase,
    progress: p.progress, progressNote: p.progressNote,
    temps: p.temps, offline: p.offline, display: p.display,
    raw: entity.state };
  const attrs = entity.attrs || entity.attributes || {};
  const st = haStatus.parseStatus(attrs.print_status ||
    attrs.printer_status || attrs.status || attrs.state ||
    entity.state);
  let progress = null;
  for (const k of ['progress', 'print_progress', 'progress_percent',
      'percentage', 'percent'])
    if (attrs[k] !== undefined) {
      progress = haStatus.parseProgress(attrs[k], k, ''); break;
    }
  if (progress !== null && progress >= 100 && !st) progress = null;
  if (st) return { label: st.label, phase: st.phase, progress,
    offline: st.phase === 'offline', raw: entity.state };
  if (String(entity.state || '').toLowerCase() === 'unavailable')
    return { label: 'Offline', phase: 'offline', progress: null,
      raw: entity.state };
  return { label: entity.state || 'unbekannt', phase: 'unbekannt',
    progress, raw: entity.state };
}
/* Kleines Testmodell: 20×20×10 mm Block mit Fase-freier, geschlossener
   Geometrie. Temperaturen/Startsequenz kommen NICHT aus dieser Datei,
   sondern aus deinem Slicer-Profil (Mein Profil) beim Slicen. */
function testModelStl() {
  const x = 20, y = 20, z = 10;
  const v = [[0,0,0],[x,0,0],[x,y,0],[0,y,0],
             [0,0,z],[x,0,z],[x,y,z],[0,y,z]];
  const faces = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],
    [1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
  const tris = faces.map(f => f.map(i => v[i]));
  return { name: 'DruckWerk-Testdruck-20x20x10.stl',
    text: writeStl(tris, 'DruckWerk-Testdruck'),
    sizeMm: [x, y, z], triangles: tris.length };
}
module.exports = { CONFIRMATION, ACTIONS, suggestEntities, serviceForAction,
  validateStart, validateServiceStart, interpretStatus, testModelStl, isPrinterEntity };
