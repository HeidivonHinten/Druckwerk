'use strict';
/* v2.9.5 Slicer-Verfeinerung: Layout-Sicherungen gegen die
   Mängel aus des Nutzers Screenshots (ACE-Riesentext, Knöpfe laufen
   rechts raus, Aktionsleiste unter Android-Navigation,
   Schnell-Felder versetzt) + Gruppen/Zurück/Auswahl bleiben. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('assets/www/style.css');
const app = read('assets/www/app.js');
const slicer = require('../assets/www/slicer.js');
global.esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plate = require('../assets/www/plate.js');

/* ACE: Kerninfo zuerst, links, normal; Detail kleiner darunter */
const ace = plate.aceInfoHtml('s1', 'PETG', '1');
assert.ok(ace.includes('class="ace-main"') &&
  ace.includes('ACE-Slot 1 manuell gewählt · PETG prüfen'),
  'ACE Kerninfo: Slot 1 manuell, PETG prüfen');
assert.ok(ace.indexOf('ace-main') < ace.indexOf('ace-detail') &&
  ace.includes('Home Assistant') && ace.includes('per LAN'),
  'ACE Detail kleiner danach, HA/LAN erklärt');
assert.ok(!ace.includes('text-align:center') &&
  css.includes('.ace-main { display: block;') &&
  css.includes('text-align: left; overflow-wrap: anywhere; }'),
  'ACE nicht zentriert');
const aceMain = css.match(/\.ace-main \{([^}]*)\}/)[1];
assert.ok(/font-size: 15\.5px/.test(aceMain) &&
  /font-weight: 650/.test(aceMain),
  'ACE Kerninfo normale Größe, nicht riesig/fett');
const aceDetail = css.match(/\.ace-detail \{([^}]*)\}/)[1];
assert.ok(/font-size: 13\.5px/.test(aceDetail) &&
  /font-weight: 400/.test(aceDetail), 'ACE Detail kleiner/normal');
assert.ok(css.includes('#ace-info-box .v, #plate-ace-info .v') &&
  css.includes('text-align: left; font-weight: 400'),
  'ACE-Wert linksbündig statt rechts/fett (.info .v überschrieben)');

/* ACE-Knöpfe: untereinander, volle Breite, Umbruch erlaubt */
assert.ok(app.includes('actions ace-actions') &&
  app.includes('ACE-Status über Home Assistant laden') &&
  app.includes('Per LAN laden (Alternative)'), 'ACE-Knöpfe vorhanden');
assert.ok(/#ace-info-box \.ace-actions \{ display: grid;\s*\n?\s*grid-template-columns: minmax\(0,1fr\);/.test(css),
  'ACE-Knöpfe einspaltig auf dem Handy');
assert.ok(css.includes('#ace-info-box .ace-actions .btn { width: 100%;') &&
  css.includes('white-space: normal; overflow-wrap: anywhere;'),
  'ACE-Knöpfe volle Breite, kein Overflow rechts');

/* Untere Aktionsleiste: sticky über Safe-Area, deckend,
   Scroll-Padding, deckender Nav-Streifen */
assert.ok(app.includes('class="slice-action-bar"') &&
  app.includes('id="preset-badge-bottom"') &&
  app.includes('id="do-slice">Slicen</button>'),
  'Aktionsleiste mit Zusammenfassung + Slicen');
assert.ok(/\.slice-action-bar \{ position: sticky;/.test(css) &&
  css.includes('bottom: calc(10px + var(--inset-bottom,') &&
  css.includes('env(safe-area-inset-bottom)))'),
  'Aktionsleiste über Safe-Area');
assert.ok(css.includes('background: var(--surface, #fdfaf0); ' +
  'color: var(--text, #2e2a22);') &&
  css.includes('html[data-theme="dunkel"] .slice-action-bar ' +
  '{ background: #111111;'), 'Aktionsleiste deckend, Dunkel lesbar');
assert.ok(css.includes('scroll-padding-bottom:') &&
  css.includes('body::after {') &&
  css.includes('height: var(--inset-bottom, ' +
    'env(safe-area-inset-bottom));'),
  'Scroll-Padding + deckender Streifen über Android-Navigation');
assert.ok(app.includes("const badgeBottom = $('preset-badge-bottom');"),
  'Untere Zusammenfassung bleibt aktuell');

/* Schnell-Felder: gleiche Labelhöhe, Checkbox auf Eingabehöhe,
   Defaults unverändert */
assert.ok(css.includes('.slice-form .field > label { display: flex;') &&
  css.includes('min-height: 34px; line-height: 1.25;'),
  'Labels gleich hoch, Eingaben auf einer Linie');
assert.ok(css.includes('.slice-form .field.check { margin-top: 40px;') &&
  css.includes('grid-template-columns: minmax(0,1fr) minmax(0,1fr);'),
  'Checkbox ausgerichtet, Spalten ohne Overflow');
const quick = slicer.SLICER_FIELDS.filter(f => f[2] === 'quick')
  .map(f => f[0]);
assert.deepStrictEqual(quick, ['layer_height', 'wall_loops',
  'sparse_infill_density', 'sparse_infill_pattern',
  'enable_support', 'support_type', 'brim_type',
  'nozzle_temperature', 'hot_plate_temp'], 'Schnell-Felder unverändert');
assert.ok(app.includes("wall_loops: String(defaults.slicer.walls)") &&
  app.includes("sparse_infill_pattern: 'crosshatch', " +
    "enable_support: '0'") &&
  app.includes("brim_type: defaults.slicer.brim ? " +
    "'outer_only' : 'no_brim'"),
  'Defaults: Wände/Infill/Crosshatch/Stützen aus/Kein Brim');

/* Gruppen: Reihenfolge/Namen wie bisher, Meta rechts, Chevron */
assert.deepStrictEqual(slicer.SLICER_GROUPS.map(g => g[1]),
  ['Schnell', 'Qualität', 'Wände & Oberflächen', 'Füllung (Infill)',
   'Stützen', 'Haftung (Brim / Skirt / Raft)',
   'Geschwindigkeiten & Beschleunigung', 'Kühlung & Filament',
   'Sonstiges'], 'Gruppen-Reihenfolge und Namen behalten');
assert.ok(app.includes('class="slice-group-name"') &&
  app.includes('class="slice-group-meta" data-group-meta=') &&
  app.includes('Mein Profil aus') &&
  css.includes('details.slice-group summary { min-height: 60px;') &&
  css.includes("details.slice-group summary::after"),
  'Gruppen: große Touchfläche, Meta rechts, Chevron');
assert.ok(app.includes('function groupMeta(gid)') &&
  app.includes("groupVal('enable_support') === '1' ? 'An' : 'Aus'") &&
  app.includes("app.querySelectorAll('[data-group-meta]')"),
  'Gruppen-Meta aus echten Werten, bleibt aktuell');

/* Kopfbereich bleibt: Drucker/Filament/Preset/ACE-Slot */
['Modell', 'Drucker', 'Filament', 'Prozess-Preset', 'ACE-Slot (S1/K3)']
  .forEach(l => assert.ok(app.includes("fieldWrap('" + l + "'"),
    'Kopfbereich: ' + l));

/* Auswahl/Zurück-Fixes aus 2.9.4 erhalten (Details: test_back.js
   + test_slicer.js DOM-Test) */
const slicerSrc = read('assets/www/slicer.js');
const ui = read('assets/www/ui-state.js');
assert.ok(!slicerSrc.includes('history.pushState') &&
  !slicerSrc.includes('try { history.back'),
  'Auswahl ohne History-Eingriff');
assert.ok(ui.includes('__dwHandleBack') &&
  ui.includes("select.closest('.slice-form')"),
  'Zurück-Logik + nur ein Auswahl-System im Slicer');

console.log('test_slicer_layout.js: ok (v2.9.8)');
