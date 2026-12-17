'use strict';
/* DruckWerk Modi: vier Stufen, Auswahl NUR in den Einstellungen
   (und einmal in der Ersteinrichtung). Kein Schalter auf Start,
   im Seitenmenü, im Slicer oder in der Teile-Bibliothek.
   einfach  = geführt, große Karten, wenige Knöpfe
   normal   = Hauptfunktionen übersichtlich (Standard neu)
   experte  = alle Einstellungen, 525 Slicer-Werte, extrem große Teile-Bibliothek
   maximal  = alles + Baukasten/Freiform, Server-Parameter,
              Diagnose
   Migration: easy -> einfach, expert -> experte. Bestand ohne
   gespeicherten Modus bleibt einfach (wie bisher), Neuinstallation
   startet normal und die Ersteinrichtung fragt. Keine Funktion
   geht verloren: höhere Stufe zeigt alles der niedrigeren. */
var UI_MODES = [
  { id: 'einfach', label: 'Einfach', icon: '🏠',
    desc: 'Geführt Schritt für Schritt: große Karten, wenige ' +
      'Knöpfe, einfache Sprache. Teil beschreiben, Maße ' +
      'prüfen, slicen, drucken.' },
  { id: 'normal', label: 'Normal', icon: '🧭',
    desc: 'Hauptfunktionen übersichtlich: Bibliothek, ' +
      'Teile-Bibliothek mit Suche, Unterordnern und Varianten ' +
      'mit Rückfragen, Slicer mit 115 Standard-Einstellungen.' },
  { id: 'experte', label: 'Experte', icon: '🎛️',
    desc: 'Alle Bereiche und alle 525 Slicer-Einstellungen, ' +
      'Original-Slicer, alle Druckerwege und Server ' +
      'mit lokalem Modell.' },
  { id: 'maximal', label: 'Maximal', icon: '🚀',
    desc: 'Alles aus Experte plus freier Baukasten, ' +
      'Server-Parameter (Modell-Erkennung, Temperatur, ' +
      'Warteschlange) und Diagnose.' }
];
var UI_MODE_IDS = UI_MODES.map(function (m) { return m.id; });

function normalizeUiMode(raw, hasExistingData) {
  var v = String(raw || '').trim().toLowerCase();
  if (v === 'easy') return 'einfach';
  if (v === 'expert') return 'experte';
  if (UI_MODE_IDS.indexOf(v) >= 0) return v;
  /* Kein/ungültiger Wert: Bestand respektieren (bisher war
     einfach Standard für alle), neu = normal. */
  return hasExistingData ? 'einfach' : 'normal';
}
function modeLevel(mode) {
  var i = UI_MODE_IDS.indexOf(normalizeUiMode(mode, true));
  return i < 0 ? 0 : i;
}
function modeAtLeast(mode, min) {
  return modeLevel(mode) >= modeLevel(min);
}
function modeInfo(mode) {
  var id = normalizeUiMode(mode, true);
  return UI_MODES.filter(function (m) { return m.id === id; })[0];
}
/* Sichtbarkeits-Matrix: Feature -> Mindest-Modus. UI fragt
   modeCan(uiMode(), 'baukasten') statt eigener Vergleiche. */
var MODE_FEATURES = {
  start: 'einfach', bibliothek: 'einfach', modelle: 'einfach',
  generator: 'einfach', drucker: 'einfach',
  handy: 'einfach', einstellungen: 'einfach', handbuch: 'einfach',
  favoriten: 'normal', verlauf: 'normal', katalog: 'normal',
  varianten: 'normal', presets: 'normal', platte: 'normal',
  slicerStandard: 'normal', filament: 'normal',
  slicerExpert: 'experte', originalSlicer: 'experte',
  slicerWaehlen: 'experte', gcode: 'experte',
  druckerWege: 'experte',
  lokalesModell: 'experte', server: 'experte',
  baukasten: 'maximal', freiform: 'maximal',
  serverParameter: 'maximal', diagnose: 'maximal'
};
function modeCan(mode, feature) {
  var min = MODE_FEATURES[feature];
  if (!min) return true;
  return modeAtLeast(mode, min);
}
var MODES_API = {
  UI_MODES: UI_MODES, UI_MODE_IDS: UI_MODE_IDS,
  normalizeUiMode: normalizeUiMode, modeLevel: modeLevel,
  modeAtLeast: modeAtLeast, modeInfo: modeInfo,
  MODE_FEATURES: MODE_FEATURES, modeCan: modeCan
};
if (typeof module !== 'undefined' && module.exports) {
  module.exports = MODES_API;
}
if (typeof window !== 'undefined') {
  window.DruckWerkModes = MODES_API;
  window.UI_MODES = UI_MODES;
  window.normalizeUiMode = normalizeUiMode;
  window.modeLevel = modeLevel;
  window.modeAtLeast = modeAtLeast;
  window.modeInfo = modeInfo;
  window.modeCan = modeCan;
}
