'use strict';
/* Seitenmenü: Gruppen, Unterpunkte, gespeicherter Zustand,
   aktive Gruppe, Einfach/Experte und keine verlorenen Wege. */
const fs = require('fs');
const path = require('path');
const www = path.join(__dirname, '..', 'assets', 'www');
const index = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(www, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(www, 'style.css'), 'utf8');
const i18n = fs.readFileSync(path.join(www, 'i18n.js'), 'utf8');
let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}
const groups = ['bibliothek', 'slicen', 'teile', 'modelle',
  'server', 'drucker', 'mehr'];
check('Seitenleiste Reihenfolge Bibliothek/Slicen/Modell erstellen/Modell suchen/Server/Rest',
  JSON.stringify([...index.matchAll(/data-menu-group="(\w+)"/g)].map(m => m[1])) ===
    JSON.stringify(groups) &&
  index.includes('Modell erstellen') && index.includes('Modell suchen'));
groups.forEach(g => check('Gruppe ' + g,
  index.includes('data-menu-group="' + g + '"') &&
  index.includes('data-drawer-group="' + g + '"') &&
  index.includes('id="drawer-panel-' + g + '"') &&
  index.includes('aria-controls="drawer-panel-' + g + '"')));
[
  '#/', '#/bibliothek', '#/fav', '#/verlauf', '#/finden',
  '#/finden/verlauf', '#/generator', '#/generator/baukasten',
  '#/slicer-schnell', '#/slicer-alle', '#/slicer-waehlen/anycubic',
  '#/einstellungen', '#/gcode',
  '#/printers/status', '#/homeassistant',
  '#/printers/anycubic',
  '#/server/handy', '#/server/pc',
  '#/sicherung', '#/mehr', '#/einstellungen', '#/handbuch',
  '#/einstellungen/about'
].forEach(route => check('Menüweg ' + route,
  index.includes('data-drawer-nav="' + route + '"')));
check('Importieren bleibt Aktion',
  index.includes('data-drawer-action="import"'));
check('Zustand gespeichert',
  app.includes("store.get('menuGroups'") &&
  app.includes("store.set('menuGroups'"));
check('Aktive Gruppe öffnet sich',
  app.includes('menuForcedGroup = activeGroup') &&
  app.includes('menuActiveGroup(hash)'));
check('Auf-/Zuklappen verdrahtet',
  app.includes('[data-drawer-group]') &&
  app.includes('toggleMenuGroup'));
check('Menü-Unterpunkte nach Modus-Stufe, kein Schalter',
  app.includes('data-menu-level') &&
  app.includes('modeAtLeastHere') &&
  index.includes('data-menu-level="experte"') &&
  index.includes('data-menu-level="maximal"') &&
  !index.includes('data-drawer-mode'));
check('Große Touch-Ziele',
  css.includes('min-height: 58px') &&
  css.includes('body.easy-mode .drawer-nav button.drawer-sub'));
check('Neue Menübegriffe übersetzt',
  ['Alle', 'Plattformen', 'Verlauf', 'Generator', 'Baukasten',
   'Schneller Slicer', 'G-Code'].every(x =>
    i18n.includes("['" + x + "'")));
check('Schneller/525/Slicer auswählen/G-Code sind echte Ansichten',
  app.includes('function renderBasicSlicer(depth)') &&
  app.includes('function renderSlicerChoose(focusId)') &&
  app.includes('function renderGcodeLibrary()') &&
  index.indexOf('Schneller Slicer') <
    index.indexOf('Alle 525 Einstellungen') &&
  index.indexOf('Alle 525 Einstellungen') <
    index.indexOf('Slicer auswählen') &&
  index.indexOf('Slicer auswählen') < index.indexOf('#/gcode'));
check('Suche und Experten-Suche entprellt',
  app.includes('searchTimer = setTimeout') &&
  app.includes('expertSearchTimer = setTimeout'));
if (failures) {
  console.error(failures + ' Menü-Test(s) fehlgeschlagen');
  process.exit(1);
}
console.log('Alle Menü-Tests OK');
