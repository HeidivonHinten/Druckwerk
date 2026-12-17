'use strict';
/* Seitenmenü: Gruppen, Unterpunkte, gespeicherter Zustand,
   aktive Gruppe, Einfach/Experte und keine verlorenen Wege. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(
  path.join(root, 'src/renderer/app.js'), 'utf8');
const index = fs.readFileSync(
  path.join(root, 'src/renderer/index.html'), 'utf8');
const css = fs.readFileSync(
  path.join(root, 'src/renderer/style.css'), 'utf8');
const i18n = fs.readFileSync(
  path.join(root, 'src/renderer/shared/i18n.js'), 'utf8');

const menuOrder = ['bibliothek', 'slicen', 'teile', 'modelle',
  'server', 'drucker', 'mehr'];
assert.deepStrictEqual(
  [...app.matchAll(/\{ id:'(\w+)', icon:/g)].map(m => m[1]),
  menuOrder, 'Dynamische Seitenleiste Reihenfolge');
assert.deepStrictEqual(
  [...index.matchAll(/data-menu-group="(\w+)"/g)].map(m => m[1]),
  menuOrder, 'Statische Seitenleiste Reihenfolge');
assert.ok(app.includes("label:'Modell erstellen'") &&
  app.includes("label:'Modell suchen'") &&
  index.includes('Modell erstellen') &&
  index.includes('Modell suchen'), 'Neue Menü-Labels');
for (const g of menuOrder) {
  assert.ok(app.includes("id:'" + g + "'"), 'Gruppe ' + g);
  assert.ok(index.includes('data-menu-group="' + g + '"'),
    'Statische Gruppe ' + g);
}
for (const view of ['start', 'bibliothek', 'favoriten', 'import',
  'verlauf', 'modelle', 'modelle-verlauf', 'generator',
  'baukasten', 'waehlen', 'slicer', 'gcode',
  'original', 'drucker', 'drucker-ha', 'drucker-anycubic',
  'drucker-offline', 'drucker-test', 'handy', 'sync', 'server',
  'filament', 'einstellungen', 'handbuch', 'about']) {
  assert.ok(app.includes("['" + view + "'") ||
    app.includes('data-view="' + view + '"') ||
    index.includes('data-view="' + view + '"'),
    'Menüweg ' + view);
}
assert.ok(app.includes("setting('menuGroups')"),
  'Zustand wird gelesen');
assert.ok(app.includes("setting('menuGroups', state)"),
  'Zustand wird gespeichert');
assert.ok(app.includes('menuForcedGroup = activeGroup'),
  'Aktive Gruppe öffnet sich');
assert.ok(app.includes('toggleMenuGroup'), 'Auf-/Zuklappen');
assert.ok(app.includes('modeAtLeastDesk(item[2])'),
  'Menü-Unterpunkte nach Modus-Stufe');
assert.ok(!app.includes('mode-toggle') &&
  !app.includes('start-mode'),
  'Kein Modus-Schalter in Menü/Start');
assert.ok(app.includes('name="set-uimode"'),
  'Moduswahl nur in Einstellungen');
assert.ok(css.includes('body.simple-mode #nav .nav-sub'),
  'Große Ziele im Einfach-Modus');
assert.ok(app.includes('function viewHistory') &&
  app.includes('function viewFilament'),
  'Verlauf und Filament-Spulen sind echte Ansichten');
assert.ok(app.includes('thumbCache') &&
  app.includes('IntersectionObserver') &&
  app.includes('filter.limit'),
  'Bibliothek: Vorschaubilder zwischengespeichert, Liste begrenzt');
assert.ok(app.includes('searchTimer = setTimeout') &&
  app.includes('genSearchTimer = setTimeout') &&
  app.includes('requestAnimationFrame'),
  'Suche und Generator-Vorschau entprellt');
for (const word of ['Alle', 'Plattformen', 'Verlauf', 'Generator',
  'Baukasten', 'Schneller Slicer', 'Alle 525 Einstellungen',
  'Slicer auswählen', 'G-Code']) {
  assert.ok(i18n.includes("['" + word + "'"),
    'Übersetzung ' + word);
}
/* Menü Slicen: getrennte Wege, Testdrucke ganz unten in dieser Reihenfolge,
   dynamisch (app.js) und statisch (index.html). */
{
  const slicen = app.slice(app.indexOf("id:'slicen'"),
    app.indexOf("id:'teile'"));
  const order = [...slicen.matchAll(/\['(\w+)','([^']+)'\]/g)]
    .map(m => m[1] + '=' + m[2]);
  assert.deepStrictEqual(order, ['slicer=Schneller Slicer',
    'waehlen=Alle 525 Einstellungen', 'original=Slicer auswählen',
    'gcode=G-Code', 'testdrucke=◎ Testdrucke (XYZ-Würfel)'],
    'Menü Slicen Reihenfolge/Labels: ' + order);
  const statik = index.slice(index.indexOf('data-menu-group="slicen"'),
    index.indexOf('data-menu-group="teile"'));
  const sOrder = [...statik.matchAll(/data-view="(\w+)"[^>]*>([^<]+)</g)]
    .map(m => m[1] + '=' + m[2]);
  assert.deepStrictEqual(sOrder, ['slicer=Schneller Slicer',
    'waehlen=Alle 525 Einstellungen', 'original=Slicer auswählen',
    'gcode=G-Code', 'testdrucke=◎ Testdrucke (XYZ-Würfel)'],
    'Statisches Menü Slicen: ' + sOrder);
  assert.ok(!app.includes('Slicer mit allen 525 Einstellungen'),
    'Alter Doppel-Name weg');
}
assert.ok(app.includes("view='platte'") && app.includes('function viewPlate'),
  'Druckplatte 3D über Schnellen Slicer/G-Code erreichbar, kein eigener Menüpunkt');
for (const view of ['drucker-bambu', 'drucker-klipper',
  'drucker-octoprint', 'drucker-prusalink']) {
  assert.ok(!index.includes('data-view="' + view + '"'),
    'kein fremder Menüweg ' + view);
}
console.log('Alle Desktop-Menü-Tests OK');
