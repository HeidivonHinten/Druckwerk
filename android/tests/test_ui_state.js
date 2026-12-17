'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.join(__dirname, '..');
const isDesktop = fs.existsSync(path.join(root, 'src/renderer/app.js'));
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const ui = read(isDesktop ? 'src/renderer/ui-state.js' : 'assets/www/ui-state.js');
const css = read(isDesktop ? 'src/renderer/style.css' : 'assets/www/style.css');
const app = read(isDesktop ? 'src/renderer/app.js' : 'assets/www/app.js');
const index = read(isDesktop ? 'src/renderer/index.html' : 'assets/www/index.html');
const gen = require(path.join(root, isDesktop
  ? 'src/renderer/shared/generator.js' : 'assets/www/generator.js'));

assert.strictEqual(gen.GEN_TEMPLATES.length, 70, '70 Vorlagen');
assert.strictEqual(gen.GEN_CATALOG.length, 1060, '1060 Varianten');
assert.strictEqual(new Set(gen.GEN_CATALOG.map(v => v.category)).size, 49,
  '49 Kategorien');
assert.strictEqual(new Set(gen.GEN_CATALOG.map(v =>
  v.category + '/' + v.sub)).size, 204, '204 Unterordner');
for (const v of gen.GEN_CATALOG) {
  const r = gen.generatePart(v.template, v.params, 's1');
  assert.ok(r.ok, v.id + ' ' + v.name + ' ' + r.errors);
  assert.ok(gen.genCheckManifold(r.mesh).ok,
    v.id + ' ' + v.name + ' manifold');
}
assert.ok(index.includes('ui-state.js'), 'ui-state geladen');
assert.ok(ui.includes('dw-select-overlay') &&
  ui.includes('Abbrechen') && ui.includes('Zurück') &&
  ui.includes('selectstart') && ui.includes('MutationObserver'),
  'eigene Auswahl mit Abbrechen/Zurück, keine Textmarkierung');
assert.ok(ui.includes('shown >= 120') &&
  ui.includes('span.textContent !== text'),
  'Auswahl begrenzt (120) + Sync ohne Observer-Schleife');
assert.ok(css.includes('-webkit-user-select:none') &&
  css.includes('.dw-select-option') &&
  css.includes('min-height:58px'), 'große Auswahlziele, kein Markieren');
assert.ok(ui.includes('druckwerk.uiState.v1') &&
  ui.includes('settingsSection') && ui.includes('generatorCategory') &&
  ui.includes('slicerPrinter') && ui.includes('scrollY'),
  'letzter Zustand gespeichert');
assert.ok(!/localStorage\.setItem\([^)]*(token|password|secret)/i.test(ui),
  'keine sensiblen Daten im UI-Zustand');

if (isDesktop) {
  assert.ok(app.includes('dwRestoreScrollY') &&
    app.includes('allowedViews.includes(ui.view)'),
    'Desktop stellt Ansicht/Scroll wieder her');
  assert.ok(app.includes('data-plate-view="oben"') &&
    app.includes('data-plate-view="seite"') &&
    app.includes('setPlateCamera') &&
    app.includes('Bett-Dicke als Seitenflächen') &&
    app.includes('plateWarningsDesk') &&
    app.includes('plateClamp') &&
    app.includes("cv.style.touchAction = 'none'") &&
    app.includes('requestAnimationFrame') &&
    app.includes('Ganze Platte zeigen') &&
    !app.includes('Math.min(...all.map'),
    'Desktop ausführliche Platte: Warnungen, Klemmen, Touch-sicher');
  assert.ok(!app.includes("['Kobra S1 Combo','Kobra 3 V2','i3 Mega S']"),
    'Desktop Drucker-Auswahl ohne i3-Karte');
} else {
  const plate = require(path.join(root, 'assets/www/plate.js'));
  const printers = read('assets/www/printers.js');
  const p250 = plate.PLATE_PRINTERS.s1;
  const cam3d = plate.plateCameraPreset('3d');
  const camTop = plate.plateCameraPreset('oben');
  const camSide = plate.plateCameraPreset('seite');
  const a = plate.plateProjectPoint(0, 0, 0, p250, cam3d, 600, 520);
  const b = plate.plateProjectPoint(250, 250, 60, p250, cam3d, 600, 520);
  const topA = plate.plateProjectPoint(0, 0, 0, p250, camTop, 600, 520);
  const topB = plate.plateProjectPoint(250, 0, 0, p250, camTop, 600, 520);
  assert.ok(Math.abs(a[0] - b[0]) > 50 && Math.abs(a[1] - b[1]) > 20,
    '3D-Projektion perspektivisch');
  assert.ok(topB[0] > topA[0] + 100, 'Oben-Ansicht projiziert X');
  assert.ok(camSide.pitch < 0.2, 'Seitenansicht flach');
  const plateSrc = read('assets/www/plate.js');
  assert.ok(plateSrc.includes('data-plate-view="oben"') &&
    plateSrc.includes('Bettseiten = echte Dicke') &&
    plateSrc.includes('Nur angucken') &&
    plateSrc.includes('ganze Platte') &&
    !plateSrc.includes('id="plate-arrange"') &&
    !plateSrc.includes('id="plate-add"'),
    'Android nur ruhige 3D-Ansicht, keine Platten-Bearbeitung');
  for (const c of [[0,0,0],[250,0,0],[250,250,0],[0,250,0],[0,0,-7],[250,250,55]]) {
    const q = plate.plateProjectPoint(c[0],c[1],c[2],p250,cam3d,390,420);
    assert.ok(q[0] > 4 && q[0] < 386 && q[1] > 4 && q[1] < 416,
      'Ganze Platte im Bild: ' + c.join('/'));
  }
  assert.ok(!printers.includes('<h2>i3 Mega S</h2>'),
    'Android Drucker-Seite ohne i3-Karte');
}
const findSrc = isDesktop ? app : read('assets/www/easy.js');
assert.ok(findSrc.includes('Anmelden / verbunden bleiben') &&
  findSrc.includes('Sitzung löschen') &&
  !findSrc.includes('find-big-cats') &&
  !findSrc.includes('data-find-cat'),
  'Modelle finden ohne Kategorien, mit Anmeldung');
if (isDesktop) {
  const main = read('src/main.js');
  assert.ok(main.includes('persist:druckwerk-platform-') &&
    main.includes('clearStorageData') &&
    main.includes('will-download'),
    'Desktop Plattform-Sitzung persistent + löschbar + Download');
} else {
  const activity = read(
    'src/de/oskar/druckarchiv/PlatformBrowserActivity.java');
  const manifest = read('AndroidManifest.xml');
  const bridge = read('src/de/oskar/druckarchiv/Bridge.java');
  const easy = read('assets/www/easy.js');
  ['makerworld','printables','thingiverse','myminifactory',
   'cults3d','thangs','grabcad'].forEach(k => {
    assert.ok(activity.includes('"' + k + '"') &&
      manifest.includes(':platform_' + k),
      'Plattform eigener Prozess/Sitzung: ' + k);
  });
  assert.ok(activity.includes('CookieManager') &&
    activity.includes('setDataDirectorySuffix') &&
    activity.includes('setAcceptThirdPartyCookies') &&
    activity.includes('setDomStorageEnabled(true)') &&
    activity.includes('onCreateWindow') &&
    activity.includes('setSupportMultipleWindows(true)') &&
    activity.includes('Weiter') && activity.includes('canGoForward') &&
    activity.includes('clearOwnSession') &&
    activity.includes('removeAllCookies') &&
    activity.includes('deleteAllData') &&
    activity.includes('DownloadManager') &&
    activity.includes('ACTION_DOWNLOAD_COMPLETE') &&
    activity.includes('In DruckWerk importieren?') &&
    activity.includes('EXTRA_IMPORT_URI') &&
    activity.includes('saveState') &&
    activity.includes('restoreState') &&
    !activity.includes('Log.') &&
    !/savePassword|setSavePassword/.test(activity),
    'Android Plattform-Sitzung persistent + Popup + Zurück/Weiter + löschbar + Download-Import');
  assert.ok(bridge.includes('activityClassFor') &&
    bridge.includes('EXTRA_CLEAR'),
    'Sitzung löschen läuft im Plattform-Prozess');
  assert.ok(easy.includes('Printables') &&
    easy.includes('MakerWorld') && easy.includes('Thingiverse') &&
    easy.includes('MyMiniFactory') && easy.includes('Cults3D') &&
    easy.includes('Thangs') && easy.includes('GrabCAD') &&
    easy.includes('speichert kein Passwort') &&
    easy.includes('Social Login'),
    'Plattformen bleiben, ehrliche Grenzen in UI');
}
const uiStateSrc = read(isDesktop ? 'src/renderer/ui-state.js' :
  'assets/www/ui-state.js');
assert.ok(uiStateSrc.includes('Einstellung suchen') &&
  uiStateSrc.includes('settings-group') &&
  uiStateSrc.includes('nur im Slicer') &&
  uiStateSrc.includes('openCount'),
  'Einstellungen vereinfacht: Suche, Gruppen, Modus-Tiefe');
const menuSrc = isDesktop ? app : read('assets/www/index.html');
['Schneller Slicer','Alle 525 Einstellungen','Slicer auswählen','G-Code',
 'Anycubic'].forEach(x =>
  assert.ok(menuSrc.includes(x), 'Slicer-Menü: ' + x));
['Bambu','Prusa','Creality','Elegoo','Qidi','Snapmaker','Cura',
 'Flashforge','Moonraker','OctoPrint','PrusaLink'].forEach(x =>
  assert.ok(!menuSrc.includes(x), 'Slicer-Menü ohne Fremdmarke: ' + x));
assert.ok(menuSrc.indexOf('Schneller Slicer') < menuSrc.indexOf('Alle 525 Einstellungen') && menuSrc.indexOf('Alle 525 Einstellungen') < menuSrc.indexOf('Slicer auswählen') && menuSrc.indexOf('Slicer auswählen') < menuSrc.indexOf('G-Code'),
  'Slicer-Menü Reihenfolge');
console.log('UI-Zustand/Auswahl/3D-Platte/i3/Plattform-Anmeldung/Einstellungen/Slicer-Menü ok: 70/1060/49/204');
