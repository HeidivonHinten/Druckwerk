'use strict';
/* Prüft die UI-Logik (Startseite, Favoriten, Ordneransicht) mit einem
   minimalen DOM-Stub in Node – ohne Browser. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const www = path.join(__dirname, '..', 'assets', 'www');
const modelsJs = fs.readFileSync(path.join(www, 'models.js'), 'utf8');
const parserJs = fs.readFileSync(path.join(www, 'parser.js'), 'utf8');
const appJs = fs.readFileSync(path.join(www, 'app.js'), 'utf8');
const printersJs = fs.readFileSync(path.join(www, 'printers.js'), 'utf8');
const slicerPresetsJs = fs.readFileSync(path.join(www, 'slicer-presets.js'), 'utf8');
const catalogJs = fs.readFileSync(path.join(www, 'settings-catalog.js'), 'utf8');
const slicerJs = fs.readFileSync(path.join(www, 'slicer.js'), 'utf8');
const libraryJs = fs.readFileSync(path.join(www, 'library.js'), 'utf8');
const plateJs = fs.readFileSync(path.join(www, 'plate.js'), 'utf8');
const haJs = fs.readFileSync(path.join(www, 'ha.js'), 'utf8');
const generatorJs = fs.readFileSync(path.join(www, 'generator.js'), 'utf8');
const serverJs = fs.readFileSync(path.join(www, 'server.js'), 'utf8');
const manualJs = fs.readFileSync(path.join(www, 'manual.js'), 'utf8');
const i18nJs = fs.readFileSync(path.join(www, 'i18n.js'), 'utf8');
const easyJs = fs.readFileSync(path.join(www, 'modes.js'), 'utf8') +
  '\n' + fs.readFileSync(path.join(www, 'easy.js'), 'utf8');
const drawerIndexHtml = fs.readFileSync(path.join(www, 'index.html'), 'utf8');

function render(hash, storage, android) {
  const stubEl = () => ({ addEventListener: () => {},
    value: 'name', innerHTML: '', textContent: '',
    disabled: false, querySelectorAll: () => [],
    querySelector: () => null, style: {} });
  const appEl = { innerHTML: '', querySelectorAll: () => [],
    querySelector: () => stubEl() };
  const sandbox = {
    console: console,
    location: { hash: hash },
    localStorage: {
      getItem: k => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = v; }
    },
    document: {
      documentElement: { dataset: {} },
      getElementById: id => (id === 'app' ? appEl
        : { addEventListener: () => {}, value: 'name',
            innerHTML: '', textContent: '', disabled: false,
            querySelectorAll: () => [] }),
      querySelectorAll: () => []
    },
    addEventListener: () => {},
    scrollTo: () => {},
    scrollY: 0,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {}
  };
  if (android) sandbox.Android = android;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(modelsJs, sandbox);
  vm.runInContext(parserJs, sandbox);
  vm.runInContext(printersJs, sandbox);
  vm.runInContext(slicerPresetsJs, sandbox);
  vm.runInContext(catalogJs, sandbox);
  vm.runInContext(slicerJs, sandbox);
  vm.runInContext(libraryJs, sandbox);
  vm.runInContext(plateJs, sandbox);
  vm.runInContext(haJs, sandbox);
  vm.runInContext(generatorJs, sandbox);
  vm.runInContext(serverJs, sandbox);
  vm.runInContext(manualJs, sandbox);
  vm.runInContext(i18nJs, sandbox);
  vm.runInContext(easyJs, sandbox);
  vm.runInContext(appJs, sandbox);
  render.lastDataset = sandbox.document.documentElement.dataset;
  render.lastStorage = storage;
  render.lastSandbox = sandbox;
  render.lastAppEl = appEl;
  return appEl.innerHTML;
}

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}

// Alle Vorschaubilder aus models.js existieren als Datei
const data = JSON.parse(modelsJs.replace(/^window\.MODELS = /, '').replace(/;\s*$/, ''));
let thumbs = 0;
for (const p of data.projects) {
  check('Ordner-Vorschau vorhanden: ' + p.name, !!p.thumb && fs.existsSync(path.join(www, p.thumb)));
  for (const f of p.files) {
    thumbs++;
    if (!f.thumb || !fs.existsSync(path.join(www, f.thumb))) {
      check('Datei-Vorschau vorhanden: ' + f.name, false);
    }
  }
}
check('46 Datei-Vorschaubilder', thumbs === 46);

// Ersteinrichtung: neue Installation ohne Daten zeigt Assistent
const freshStorage = {};
const freshHome = render('#/', freshStorage);
check('Ersteinrichtung: neu zeigt Willkommen + Fortschritt + Überspringen',
  freshHome.includes('Willkommen bei DruckWerk') &&
  freshHome.includes('icon.png') &&
  freshHome.includes('Schritt 1 von 8') &&
  freshHome.includes('Überspringen') &&
  freshHome.includes('id="onboard-next"') &&
  !freshHome.includes('Ordnerübersicht'));
check('Ersteinrichtung: Auto-Show markiert started',
  JSON.parse(freshStorage['druckarchiv.ersteinrichtung'])
    .status === 'started');
check('Ersteinrichtung: Auto-Show-Logik rein (neu ja, Bestand nein)',
  render.lastSandbox.shouldAutoShowOnboarding({}) === true &&
  render.lastSandbox.shouldAutoShowOnboarding(
    { druckweg: 'ha' }) === false &&
  render.lastSandbox.shouldAutoShowOnboarding(
    { haConfigured: true }) === false &&
  render.lastSandbox.shouldAutoShowOnboarding(
    { favCount: 1 }) === false &&
  render.lastSandbox.shouldAutoShowOnboarding(
    { importCount: 1 }) === false &&
  render.lastSandbox.shouldAutoShowOnboarding(
    { settingsPresent: true }) === false &&
  render.lastSandbox.shouldAutoShowOnboarding(
    { ersteinrichtung: { status: 'done' } }) === false &&
  render.lastSandbox.shouldAutoShowOnboarding(
    { ersteinrichtung: { status: 'skipped' } }) === false &&
  render.lastSandbox.shouldAutoShowOnboarding(
    { ersteinrichtung: { status: 'started' },
      settingsPresent: true }) === true);

// v2.5.3 Start = Einfach-Hauptwege, Bibliothek eigener Weg
const startEasy = render('#/', {
  'druckarchiv.favFolders': JSON.stringify([]),
  'druckarchiv.uiMode': JSON.stringify('einfach') });
check('Start Einfach: Hauptwege + Suche + Schritte, kein Schalter',
  startEasy.includes('Start · v2.10.16') &&
  ['Bibliothek', 'Modelle finden', 'Teile erstellen',
   'Slicen', 'Drucker', 'Handy / PC verbinden']
    .every(t => startEasy.includes(t)) &&
  startEasy.includes('data-nav="#/bibliothek"') &&
  startEasy.includes('data-nav="#/finden"') &&
  startEasy.includes('id="easy-search"') &&
  startEasy.includes('Modell wählen') &&
  !startEasy.includes('data-ui-mode=') &&
  startEasy.includes('Hilfe / Handbuch') &&
  !startEasy.includes('Ordnerübersicht'));
const startExpert = render('#/', {
  'druckarchiv.favFolders': JSON.stringify([]),
  'druckarchiv.uiMode': JSON.stringify('experte') });
check('Start Experte: Bibliothek wie bisher',
  startExpert.includes('Ordnerübersicht') &&
  startExpert.includes('Bibliothek · v2.10.16'));
const findView = render('#/finden', {
  'druckarchiv.favFolders': JSON.stringify([]) });
check('Modelle finden: nur Suche, Plattformen ehrlich, keine Kategorien',
  findView.includes('Modelle finden') &&
  findView.includes('id="find-q"') &&
  !findView.includes('data-find-cat') &&
  !findView.includes('find-cats') &&
  ['MakerWorld','Printables','Thingiverse','MyMiniFactory',
   'Cults3D','Thangs','GrabCAD']
    .every(t => findView.includes(t)) &&
  findView.includes('Direkt + Anmeldung in App') &&
  findView.includes('Anmelden / verbunden bleiben') &&
  findView.includes('Sitzung löschen') &&
  findView.includes('Heruntergeladene Datei importieren') &&
  findView.includes('Teil selbst erstellen') &&
  findView.includes('Experte: Filter, eigene Links, Verlauf') &&
  findView.includes('Hilfe / Handbuch'));
// Bibliothek (Bestand: Favoriten-Key vorhanden)
const home = render('#/bibliothek', {
  'druckarchiv.favFolders': JSON.stringify([]) });
check('Bibliothek: v2.10.16', home.includes('Bibliothek · v2.10.16'));
check('Start: Statistik 6/46/45/1',
  home.includes('>6<') && home.includes('>46<') && home.includes('>45<') && home.includes('>1<') &&
  home.includes('Projektordner') && home.includes('Alle Dateien'));
check('Start: Ordnerübersicht + Tabs', home.includes('Ordnerübersicht') &&
  home.includes('>Ordner<') && home.includes('>Dateien<'));
check('Start: Suchfeld', home.includes('Suchen: Test, XYZ, Name, Ordner, Tags') &&
  home.includes('Testdrucke · XYZ-Würfel') &&
  home.includes('data-testdruck-xyz'));
check('Start: 6 Ordner-Karten', (home.match(/data-project=/g) || []).length === 6);
check('Start: ORDNER-Badges + Chips', (home.match(/ORDNER/g) || []).length === 6 &&
  home.includes('STL 18') && home.includes('3MF 1'));
check('Start: Sterne an Ordnern', (home.match(/data-star-kind="folder"/g) || []).length === 6);
check('Start: keine untere Navigation', !home.includes('bottom-nav'));
check('Start: Archiv bleibt lokal', home.includes('Archiv bleibt lokal'));
check('Start: Drucker im Seitenmenü statt unterer Navigation', drawerIndexHtml.includes('Drucker') && drawerIndexHtml.includes('#/printers') && !home.includes('bottom-nav'));

// Favoriten leer + mit gespeicherten Favoriten
const favEmpty = render('#/fav', {});
check('Favoriten: Leerzustand', favEmpty.includes('Noch keine Favoriten'));
const storage = {
  'druckarchiv.favFolders': JSON.stringify(['wand-rack']),
  'druckarchiv.favFiles': JSON.stringify(['models/aufbewahrungsbox/aufbewahrungsbox_90x60x32.3mf'])
};
const fav = render('#/fav', storage);
check('Favoriten: Ordner + Datei aus Speicher',
  fav.includes('Wand-Rack für HDMI-Sync-Box') && fav.includes('aufbewahrungsbox_90x60x32.3mf'));
check('Favoriten: Sterne als aktiv markiert', (fav.match(/star fav/g) || []).length >= 2);

// Ordneransicht
const project = render('#/p/thermostat-schutz', {});
check('Ordner: Titel + 18 Dateien', project.includes('Thermostat-Schutzgehäuse') &&
  (project.match(/data-open=/g) || []).length === 18);
check('Ordner: Vorschau je Datei', (project.match(/<img /g) || []).length >= 18);


// Drucker-Ansicht (Cloud empfohlen, LAN mit Warnung + Steuerung)
const printers = render('#/printers', {});
check('Drucker: Titel + Modus-Erklärung',
  printers.includes('Drucker') && printers.includes('LAN-Modus'));
check('Drucker: Cloud über offizielle Seite, kein Token/Secret',
  printers.includes('Anycubic Cloud öffnen') &&
  printers.includes('geheimes Anycubic-App-Passwort'));
check('Drucker: S1 + Kobra 3 V2 Karten',
  printers.includes('Kobra S1 Combo') && printers.includes('Kobra 3 V2'));
check('Drucker: Modus-Umschalter Cloud/LAN',
  (printers.match(/data-mode=/g) || []).length === 4);
check('Drucker: keine i3-Karte',
  !printers.includes('<h2>i3 Mega S</h2>'));
check('Drucker: Cloud empfohlen, LAN-Warnung mit Home Assistant',
  printers.includes('Anycubic Cloud (empfohlen)') &&
  printers.includes('Home Assistant') &&
  printers.includes('Steuerung nur per LAN und nur nach Bestätigung'));
const printersLan = render('#/printers', {
  'druckarchiv.printerSettings': JSON.stringify(
    { s1: { mode: 'lan', ip: '192.168.1.10' }, k3v2: { mode: 'cloud', ip: '' } })
});
check('Drucker: LAN-IP-Feld mit gespeicherter IP',
  printersLan.includes('192.168.1.10') && printersLan.includes('IP-Adresse'));

// Slicer-Ansicht v1.5: Presets, Gruppen, Suche, Import
const slicer = render('#/s/aufbewahrungsbox/2', {
  'druckarchiv.uiMode': JSON.stringify('normal') });
check('Slicer: Prozess-Preset + angepasst-Markierung',
  slicer.includes('0,28 schnell') && slicer.includes('angepasst'));
check('Slicer: Einstellungsgruppen wie Slicer Next',
  ['Qualität', 'Wände & Oberflächen', 'Füllung (Infill)', 'Stützen',
   'Haftung (Brim / Skirt / Raft)', 'Geschwindigkeiten & Beschleunigung',
   'Kühlung & Filament', 'Sonstiges'].every(g => slicer.includes(g)));
check('Slicer: viele Einstellungen (data-key)',
  (slicer.match(/data-key=/g) || []).length >= 100);
check('Slicer: Suche + Profil-Import ohne Token',
  slicer.includes('Einstellung suchen') &&
  slicer.includes('Mein Profil aus') &&
  slicer.includes('Keinen Token'));
check('Slicer: Standard kein Brim, PETG 250/70',
  slicer.includes('value="no_brim" selected') &&
  slicer.includes('value="250"') && slicer.includes('value="70"'));
// Modi: Normal = 115 Standard, Experte = 525, kein Schalter
check('Slicer Normal: 115 Standard, kein Modus-Schalter',
  !slicer.includes('data-ui-mode=') &&
  !slicer.includes('id="mode-expert"') &&
  !slicer.includes('data-expert-key='));
const expertStorage = {
  'druckarchiv.uiMode': JSON.stringify('experte'),
  'druckarchiv.sliceProfilesV15': JSON.stringify({
    printer: 's1', material: 'PETG', imports: {},
    combos: { 's1|PETG': {
      presetId: 's1-028', values: { layer_height: '0.28' },
      aceSlot: '1', pricePerKg: '', expertMode: 'expert',
      expertSection: 'process',
      expert: { process: { accel_to_decel_factor: '60%' },
        filament: {}, machine: { z_offset: '0.05' } } } }
  })
};
const expertView = render('#/s/aufbewahrungsbox/2', expertStorage);
check('Experte: Bereiche Prozess 300/Filament 116/Drucker 109',
  expertView.includes('Prozess (300)') &&
  expertView.includes('Filament (116)') &&
  expertView.includes('Drucker (109)'));
check('Experte: Prozess-Gruppen lazy, keine 300 Felder auf einmal',
  ['Qualität', 'Stärke', 'Geschwindigkeit', 'Stützen',
   'Multimaterial', 'Sonstiges']
    .every(g => expertView.includes(g)) &&
  expertView.includes('data-expert-lazy=') &&
  (expertView.match(/data-expert-key=/g) || []).length < 20);
check('Experte: Suche, geändert, Reset, Export, ehrliche Grenze',
  expertView.includes('In allen 525 suchen') &&
  expertView.includes('Geändert: Prozess') &&
  expertView.includes('Prozess zurücksetzen') &&
  expertView.includes('Alle Expertenwerte zurücksetzen') &&
  expertView.includes('Expertenprofil exportieren') &&
  expertView.includes('Druckerwerte nimmt die Engine-'));
check('Alle 525: kompakter Kontext, kein Schnell-Formular, Slicen bleibt',
  expertView.includes('Alle 525 Einstellungen') &&
  expertView.includes('Preset:') &&
  !expertView.includes('id="f-preset"') &&
  !expertView.includes('id="f-ace"') &&
  !expertView.includes('Mein Profil aus') &&
  expertView.includes('id="do-slice"'));

// v2.5.3 Einfach-Slicer: wenige Knöpfe, einfache Sprache
const slicerEasy = render('#/s/aufbewahrungsbox/2', {
  'druckarchiv.uiMode': JSON.stringify('einfach') });
check('Slicer Einfach: Schritte + Drucker/Filament + Qualität',
  slicerEasy.includes('Slicen · Einfach') &&
  slicerEasy.includes('Schritt 2') &&
  slicerEasy.includes('id="f-printer"') &&
  slicerEasy.includes('id="f-material"') &&
  slicerEasy.includes('Qualität / Schicht') &&
  slicerEasy.includes('id="f-quality"') &&
  slicerEasy.includes('id="f-walls"') &&
  slicerEasy.includes('id="f-infill"') &&
  slicerEasy.includes('id="easy-support"') &&
  slicerEasy.includes('id="easy-brim"') &&
  slicerEasy.includes('id="do-slice"'));
check('Slicer Einfach: 115/525 verborgen, kein Schalter',
  !slicerEasy.includes('data-key=') &&
  !slicerEasy.includes('data-expert-key=') &&
  !slicerEasy.includes('Standard (115)') &&
  !slicerEasy.includes('data-ui-mode=') &&
  slicerEasy.includes('525 Experten-Einstellungen') &&
  slicerEasy.includes('Einstellungen') &&
  slicerEasy.includes('Hilfe / Handbuch'));

// Design-Umschalter nur in Einstellungen: Original/Hell/Dunkel, gespeichert
const themeDefault = render('#/einstellungen', {});
check('Design: Umschalter mit Original/Hell/Dunkel',
  ['Original', 'Hell', 'Dunkel'].every(t => themeDefault.includes(t)) &&
  themeDefault.includes('data-theme-choice="original" class="active"'));
check('Design: Standard ist Original',
  render.lastDataset.theme === 'original');
const themeDark = render('#/einstellungen', {
  'druckarchiv.theme': JSON.stringify('dunkel') });
check('Design: Dunkel aus Speicher aktiv',
  render.lastDataset.theme === 'dunkel' &&
  themeDark.includes('data-theme-choice="dunkel" class="active"'));
const themeLight = render('#/einstellungen', {
  'druckarchiv.theme': JSON.stringify('hell') });
check('Design: Hell aus Speicher aktiv',
  render.lastDataset.theme === 'hell' &&
  themeLight.includes('data-theme-choice="hell" class="active"'));
const themeBogus = render('#/einstellungen', {
  'druckarchiv.theme': JSON.stringify('quatsch') });
check('Design: ungültiger Wert fällt auf Original zurück',
  render.lastDataset.theme === 'original');
// Dunkel muss echtes Schwarz/neutrales Grau sein, kein Braun (v1.5.1)
const styleCss = fs.readFileSync(path.join(www, 'style.css'), 'utf8');
const darkBlock = styleCss.split('html[data-theme="dunkel"] {')[1].split('}')[0];
check('Design: Dunkel ist schwarz/neutralgrau, nicht braun',
  darkBlock.includes('--bg-a:#000000') &&
  darkBlock.includes('--surface:#161616') &&
  darkBlock.includes('--text:#f5f5f5') &&
  !/#26221c|#2d2922|#4a3826|#3a352c/.test(styleCss));

// Etappe A: Import, eigene Ordner, Mehr/Filament/Verlauf/Sicherung
check('Start: Import-Knopf + Ordner anlegen + Mehr im Seitenmenü',
  home.includes('Datei importieren') && home.includes('＋ Ordner') &&
  drawerIndexHtml.includes('#/mehr') && drawerIndexHtml.includes('Mehr'));
check('Start: Suche nennt Tags/Notizen',
  home.includes('Test, XYZ, Name, Ordner, Tags'));
const myStorage = {
  'druckarchiv.myFolders': JSON.stringify(
    [{ id: 'ord1', name: 'Werkstatt', createdAt: 1 }]),
  'druckarchiv.myFiles': JSON.stringify([
    { id: 'f1', name: 'halter.stl', format: 'STL', size: 1234,
      folderId: 'ord1', internalName: 'f1_halter.stl', importedAt: 1 },
    { id: 'f3', name: 'druck.gcode', format: 'GCODE', size: 999,
      folderId: null, internalName: 'f3_druck.gcode', importedAt: 2 }]),
  'druckarchiv.fileMeta': JSON.stringify(
    { 'my:f1': { tags: ['Ersatzteil'], note: 'Nur mit Stützen' } }),
  'druckarchiv.filamentSpools': JSON.stringify([
    { id: 'sp1', material: 'PETG', colorName: 'Schwarz',
      colorHex: '#111111', manufacturer: 'Anycubic', totalG: 1000,
      remainingG: 694.6, aceSlot: '2' }]),
  'druckarchiv.printHistory': JSON.stringify([
    { id: 'h1', ts: 1765800000000, type: 'cloud',
      fileName: 'box_s1_PETG.gcode', printer: 'Kobra S1 Combo',
      material: 'PETG', estTimeSec: 4560, filamentG: 55.9,
      result: 'unbekannt', source: 'cloud', note: '',
      filamentDeducted: false }])
};
const homeMy = render('#/bibliothek', myStorage);
check('Start: eigener Ordner + Importiert sichtbar',
  homeMy.includes('Werkstatt') && homeMy.includes('Importiert') &&
  homeMy.includes('MEIN ORDNER') && homeMy.includes('data-myfolder="ord1"'));
const myFolder = render('#/myfolder/ord1', myStorage);
check('Eigener Ordner: Datei + Tags + Verwalten',
  myFolder.includes('halter.stl') && myFolder.includes('#Ersatzteil') &&
  myFolder.includes('Ordner umbenennen') &&
  myFolder.includes('Ordner löschen'));
const gcodeView = render('#/g/my/f3', myStorage);
check('G-Code-Ansicht: Teilen + Schicht-Vorschau-Knopf',
  gcodeView.includes('G-Code teilen') &&
  gcodeView.includes('Schicht-Vorschau ansehen') &&
  !gcodeView.includes('kommt in einer späteren'));
const mehr = render('#/mehr', myStorage);
check('Mehr: Filament/Verlauf/Sicherung/Einstellungen, kein Design-Schalter',
  !mehr.includes('Filament-Spulen') && mehr.includes('Druck-Verlauf') &&
  mehr.includes('Sicherung') && mehr.includes('#/einstellungen') &&
  mehr.includes('Einstellungen') &&
  !mehr.includes('data-theme-choice'));
const filament = render('#/filament', myStorage);
check('Filament-Spulen am Handy entfernt, Weg führt zum Slicer',
  !filament.includes('Spulen suchen') &&
  filament.includes('Schneller Slicer'));
const verlauf = render('#/verlauf', myStorage);
check('Verlauf: Eintrag ehrlich unbekannt + Abziehen-Knopf',
  verlauf.includes('box_s1_PETG.gcode') &&
  verlauf.includes('Ergebnis unbekannt') &&
  verlauf.includes('Filament abziehen') &&
  verlauf.includes('Gesamten Verlauf löschen'));
const sicherung = render('#/sicherung', myStorage);
check('Sicherung: Export/Import + keine Tokens/Modelldateien',
  sicherung.includes('Sicherung teilen / speichern') &&
  sicherung.includes('Sicherungsdatei auswählen') &&
  sicherung.includes('keine') && sicherung.includes('Tokens') &&
  sicherung.includes('nur Metadaten'));
const favMy = render('#/fav', Object.assign({}, myStorage, {
  'druckarchiv.favFiles': JSON.stringify(['my:f1']),
  'druckarchiv.favFolders': JSON.stringify(['myfolder:ord1'])
}));
check('Favoriten: eigene Datei + eigener Ordner',
  favMy.includes('halter.stl') && favMy.includes('Werkstatt'));

// Etappe B: Druckplatte in Mehr + Platten-Ansicht + Platten-Slicer
check('Mehr: 3D-Ansicht-Karte', mehr.includes('3D-Ansicht') &&
  mehr.includes('#/plate'));
const plateView = render('#/plate', myStorage);
check('Handy 3D-Ansicht: nur angucken, keine Bearbeitung',
  plateView.includes('plate-canvas') &&
  plateView.includes('Nur angucken') &&
  plateView.includes('ganze Platte') &&
  plateView.includes('Schneller Slicer') &&
  plateView.includes('Alle 525 Einstellungen') &&
  !plateView.includes('Automatisch anordnen') &&
  !plateView.includes('Auf die Platte legen') &&
  !plateView.includes('Zusammen slicen'));
const plateStorage = Object.assign({}, myStorage, {
  'druckarchiv.plateV1': JSON.stringify({ objects: [
    { uid: 'o1', source: { kind: 'archive', projectId: 'aufbewahrungsbox',
        index: 2, path: 'models/aufbewahrungsbox/box_90x60x32.stl',
        name: 'box_90x60x32.stl' },
      x: 125, y: 125, rot: 0, scale: 1, slot: '1' }] })
});
const plateFull = render('#/plate', plateStorage);
check('Handy 3D-Ansicht: Modellname, Nummern-Schalter, kein Editieren',
  plateFull.includes('Box 90x60x32') &&
  plateFull.includes('Nummern') &&
  !plateFull.includes('data-obj-slot=') &&
  !plateFull.includes('data-obj-move=') &&
  !plateFull.includes('Kopieren'));
const plateSlicer = render('#/s/plate/0', Object.assign({},
  plateStorage,
  { 'druckarchiv.uiMode': JSON.stringify('experte') }));
check('Platten-Slicer: gleiche Einstellungen + ACE-Zuordnung + Warnung',
  plateSlicer.includes('Druckplatte') &&
  plateSlicer.includes('ACE-Zuordnung') &&
  plateSlicer.includes('ACE-Slot 1') &&
  plateSlicer.includes('data-expert-lazy='));
const slicerAce = render('#/slicer-schnell', {
  'druckarchiv.uiMode': JSON.stringify('experte') });
check('Schneller Slicer: ACE über Home Assistant, LAN Alternative, Cloud ehrlich',
  slicerAce.includes('ACE / Farbe') &&
  slicerAce.includes('ACE-Status über Home Assistant laden') &&
  slicerAce.includes('Per LAN laden (Alternative)') &&
  slicerAce.includes('geheimes Anycubic-App-Passwort'));

// Etappe C: Home Assistant in Mehr, Drucker-Tab und Einrichtungsseite
check('Mehr: Home-Assistant-Karte', mehr.includes('#/homeassistant') &&
  mehr.includes('Home Assistant'));
check('Drucker: Home-Assistant-Bereich ohne LAN-Zwang',
  printers.includes('Home Assistant einrichten') &&
  printers.includes('ohne LAN-Modus'));
const haPage = render('#/homeassistant', {});
check('HA-Seite: Anleitung Token/Profil/Sicherheit',
  haPage.includes('Long-Lived') && haPage.includes('Sicherheit') &&
  haPage.includes('Eigenen Benutzer'));
check('HA-Seite: Passwort-Feld + Test + Kamera + Meldungen ehrlich',
  haPage.includes('type="password" id="ha-token"') &&
  haPage.includes('Verbindung testen') &&
  haPage.includes('Kamera') &&
  haPage.includes('alle 15 Minuten'));

// Aufklapp-Menü oben links (Seitenleiste wie Muse) + Insets
const drawerStyleCss = fs.readFileSync(path.join(www, 'style.css'), 'utf8');
check('Menü: Hamburger-Knopf oben links mit Beschriftung',
  drawerIndexHtml.includes('id="menu-btn"') &&
  drawerIndexHtml.includes('aria-label="Menü öffnen"') &&
  drawerIndexHtml.includes('☰'));
check('Menü: Seitenleiste mit Name + Version, kein Modus-Schalter',
  drawerIndexHtml.includes('id="drawer"') &&
  drawerIndexHtml.includes('DruckWerk') &&
  drawerIndexHtml.includes('Version 2.10.16') &&
  !drawerIndexHtml.includes('data-drawer-mode') &&
  drawerIndexHtml.includes('data-menu-level="maximal"'));
for (const [label, hash] of [['Start', '#/'],
    ['Bibliothek', '#/bibliothek'],
    ['Modell suchen', '#/finden'],
    ['Modell erstellen', '#/generator'],
    ['Slicen', '#/slicer-schnell'], ['Favoriten', '#/fav'],
    ['Drucker', '#/printers/status'],
    ['Server', '#/server/handy'], ['Handy', '#/server/handy'],
    ['PC', '#/server/pc'],
    ['Alles anzeigen', '#/mehr'],
    ['Verlauf', '#/verlauf'], ['Home Assistant', '#/homeassistant'],
    ['Sicherung', '#/sicherung'],
    ['Handbuch', '#/handbuch'],
    ['Einstellungen', '#/einstellungen']]) {
  check('Menü: Eintrag ' + label,
    drawerIndexHtml.includes('data-drawer-nav="' + hash + '"') &&
    drawerIndexHtml.includes(label));
}
check('Menü: Datei importieren + Einstellungen, kein Design-Schalter',
  drawerIndexHtml.includes('data-drawer-action="import"') &&
  drawerIndexHtml.includes('Importieren') &&
  drawerIndexHtml.includes('data-drawer-nav="#/einstellungen"') &&
  drawerIndexHtml.includes('⚙') &&
  !drawerIndexHtml.includes('data-drawer-theme'));
check('Menü: Logik öffnen/schließen/Zurück/Wischen vorhanden',
  appJs.includes('function openDrawer') &&
  appJs.includes('function closeDrawer') &&
  appJs.includes('window.__closeDrawer') &&
  appJs.includes('touchstart') &&
  appJs.includes('updateMenuButton'));
check('Menü: keine untere Navigation, nur Seitenmenü',
  !home.includes('bottom-nav') && drawerIndexHtml.includes('#/mehr'));
check('Insets: CSS-Variablen für Kopf + unteren Rand',
  drawerStyleCss.includes('var(--inset-top') &&
  drawerStyleCss.includes('var(--inset-bottom') &&
  drawerStyleCss.includes('#drawer') &&
  drawerStyleCss.includes('#menu-btn'));
check('Menü: Dunkel echtes Schwarz',
  drawerStyleCss.includes('html[data-theme="dunkel"] #drawer') &&
  drawerStyleCss.includes('background: #0a0a0a'));
// v2.4.2: Menü-Knopf in sticky, deckender Kopfzeile, keine Überlappung
check('Kopfzeile: sticky + deckend + Insets oben',
  drawerStyleCss.includes('header.top {') &&
  drawerStyleCss.includes('position: sticky') &&
  drawerStyleCss.includes('top: var(--inset-top') &&
  drawerStyleCss.includes('background: var(--bg-a') &&
  drawerStyleCss.includes('body::before'));
check('Kopfzeile: Platz für Knopf nur mit Menü, kompakt beim Scrollen',
  drawerStyleCss.includes('body.has-menu header.top') &&
  drawerStyleCss.includes('78px + var(--inset-left') &&
  drawerStyleCss.includes('body.scrolled header.top') &&
  drawerStyleCss.includes('body.scrolled header.top .eyebrow') &&
  appJs.includes("classList.toggle('has-menu'") &&
  appJs.includes("classList.toggle('scrolled'") &&
  appJs.includes("addEventListener('scroll'"));
check('Kopfzeile: Knopf unter Dialogen/Seitenleiste',
  drawerStyleCss.includes('position: fixed; z-index: 45') &&
  drawerStyleCss.includes('z-index: 70') &&
  drawerStyleCss.includes('z-index: 80'));
// v2.5.3: Schrumpfen darf die Dokumenthöhe nicht ändern,
// sonst springt der Inhalt und die Zeile flackert auf/zu
// (des Nutzers Video Startseite Einfach-Modus).
check('Kopfzeile: Höhen-Ausgleich statt Springen/Flackern',
  drawerStyleCss.includes(
    'margin-bottom: calc(14px + var(--header-collapse, 0px))') &&
  drawerStyleCss.includes('overflow-anchor: none') &&
  !drawerStyleCss.includes('background-attachment: fixed') &&
  appJs.includes("'--header-collapse'") &&
  appJs.includes('headerCompact ? y > 8 : y > 24') &&
  appJs.includes('window.__resetScrollHeader') &&
  appJs.includes('const onScroll = () => { applyScrollHeader(); };'));
check('Start Einfach: Schritte/Suche/Karten unter Kopfzeile',
  drawerStyleCss.includes(
    '.easy-steps, .easy-search, .easy-printer, .easy-ways') &&
  drawerStyleCss.includes('position:relative; z-index:0'));

// Einstellungen: Design nur dort, Meldungen, Verweise, App-Info
const settingsView = render('#/einstellungen', {});
check('Einstellungen: Design/Meldungen/Verweise/App-Info',
  settingsView.includes('<h1>Einstellungen</h1>') &&
  settingsView.includes('data-theme-choice="original"') &&
  settingsView.includes('data-theme-choice="hell"') &&
  settingsView.includes('data-theme-choice="dunkel"') &&
  settingsView.includes('Meldungen einschalten') &&
  settingsView.includes('data-ha-goto="ha-connection"') &&
  settingsView.includes('#/server') &&
  settingsView.includes('#/sicherung') &&
  settingsView.includes('Über die App') &&
  settingsView.includes('2.10.16 · Android 16') &&
  settingsView.includes('data-ui-mode="einfach"'));
check('Design-Schalter nicht auf Start/Mehr/Seitenleiste',
  !home.includes('data-theme-choice') &&
  !mehr.includes('data-theme-choice') &&
  !drawerIndexHtml.includes('data-drawer-theme'));
check('Einstellungen: keine untere Navigation',
  !settingsView.includes('bottom-nav'));


// v2.3: Übersichtskarte nur wenn HA verbunden, Diagnose, Schnellstart
const haAndroid = {
  haConfig: () => JSON.stringify({ ok: true, configured: true,
    localUrl: 'http://192.168.1.10:8123', remoteUrl: '',
    notificationsAllowed: true }),
  haRequest: () => {},
  haWatchEvents: () => '[]',
  haWatchConfigure: () => {}
};
const homeHa = render('#/bibliothek', {}, haAndroid);
check('v2.3 Start: Übersichtskarte Drucker auf einen Blick',
  homeHa.includes('Drucker auf einen Blick') &&
  homeHa.includes('data-ha-overview="s1"') &&
  homeHa.includes('data-ha-overview="k3v2"'));
check('v2.3 Start: ohne HA keine Übersichtskarte',
  !home.includes('Drucker auf einen Blick'));
const haPage2 = render('#/homeassistant', {}, haAndroid);
check('HA-Seite einfach: Drucker wählen, Diagnose in Einstellungen',
  haPage2.includes('Drucker wählen') &&
  haPage2.includes('Einstellungen → Diagnose') &&
  haPage2.includes('alle 10 Sek.') &&
  !haPage2.includes('Was Home Assistant liefert'));
const settingsDiag = render('#/einstellungen/diagnose', {},
  haAndroid);
check('Einstellungen → Diagnose: Entitäten + Diagnose dort',
  settingsDiag.includes('Diagnose') &&
  settingsDiag.includes('Was Home Assistant liefert') &&
  settingsDiag.includes('Entitäten'));
const printersHa = render('#/printers', {}, haAndroid);
check('v2.3 Drucker: HA-Statusbereiche + 15-Sek.-Hinweis',
  printersHa.includes('data-ha-status-for="s1"') &&
  printersHa.includes('alle 15 Sek.'));
check('v2.3 Verlauf: Schnellstart-Knopf',
  verlauf.includes('data-history-quickstart="h1"') &&
  verlauf.includes('Erneut senden / slicen'));
const styleV23 = fs.readFileSync(path.join(www, 'style.css'), 'utf8');
check('v2.3 CSS: Vollbild-Kamera + Diagnose + große Ziele',
  styleV23.includes('.ha-camera-full') &&
  styleV23.includes('.ha-diag-row') &&
  styleV23.includes('min-height:58px'));


// v2.3 Einstellungen: Gruppen, Standardwerte, Persistenz, Wirksamkeit
const settingsGroups = render('#/einstellungen', {});
check('Einstellungen: nur App-Gruppen, keine Drucker-Grundeinstellungen',
  ['Darstellung', 'Home Assistant', 'Meldungen', 'Daten',
   'Über die App'].every(g => settingsGroups.includes(g)) &&
  !settingsGroups.includes('id="set-printer"') &&
  !settingsGroups.includes('id="set-material"') &&
  !settingsGroups.includes('id="set-layer"') &&
  !settingsGroups.includes('id="set-ace"') &&
  !settingsGroups.includes('id="set-walls"') &&
  !settingsGroups.includes('id="set-infill"') &&
  !settingsGroups.includes('Standard-Drucker'));
check('Einstellungen: Meldungen einzeln + Grenzen-Text',
  settingsGroups.includes('data-ha-notify-event="fertig"') &&
  settingsGroups.includes('data-ha-notify-event="pausiert"') &&
  settingsGroups.includes('data-ha-notify-event="fehler"') &&
  settingsGroups.includes('alle 15 Minuten'));
check('Einstellungen: Daten/Speicher-Schätzung/Verlauf löschen',
  settingsGroups.includes('Speicher (Schätzung)') &&
  settingsGroups.includes('set-history-clear') &&
  settingsGroups.includes('#/sicherung'));
check('Einstellungen: Über/Lizenzen/Diagnose-Verweis, kein Token',
  settingsGroups.includes('AGPL') &&
  settingsGroups.includes('Was Home Assistant liefert') &&
  settingsGroups.includes('Kein Absturz-/Fehlerbericht') &&
  !settingsGroups.includes('ha-token'));
const presetStorage = {
  'druckarchiv.appSettings': JSON.stringify({
    thumbs: false, routeOrder: ['ha', 'lan', 'cloud'],
    defaultLayerHeight: 0.2,
    slicer: { walls: 4, infill: 20, brim: true,
      pricePerKg: '19.5', showWarnings: false } }),
  'druckarchiv.view': JSON.stringify('grid'),
  'druckarchiv.theme': JSON.stringify('dunkel')
};
const settingsPreset = render('#/einstellungen', presetStorage);
check('Einstellungen: gespeicherte App-Werte vorbelegt (Persistenz)',
  settingsPreset.includes('value="grid" selected') &&
  !/id="set-thumbs" checked/.test(settingsPreset) &&
  !settingsPreset.includes('id="set-walls"'));
const sb = render.lastSandbox;
check('Einstellungen: appSettings liest Speicher + klemmt Werte',
  sb.appSettings().thumbs === false &&
  sb.appSettings().slicer.walls === 4 &&
  JSON.stringify(sb.appSettings().routeOrder) ===
    '["ha","lan","cloud"]' &&
  sb.normalizeRouteOrder(['lan', 'quatsch']).join(',') ===
    'lan,cloud,ha');
const routeBtns = sb.printRouteButtonsHtml(['ha', 'lan', 'cloud']);
check('Einstellungen: Druckweg-Reihenfolge im Ergebnis wirksam',
  routeBtns.indexOf('ha-print') < routeBtns.indexOf('send-gcode') &&
  routeBtns.indexOf('send-gcode') < routeBtns.indexOf('cloud-print') &&
  routeBtns.includes('btn primary" id="ha-print"'));
const comboPreset = sb.getCombo(sb.sliceState(), 'k3v2', 'PLA');
check('Einstellungen: Slicer-Standards in neuer Combo wirksam',
  comboPreset.values.wall_loops === '4' &&
  comboPreset.values.sparse_infill_density === '20' &&
  comboPreset.values.brim_type === 'outer_only' &&
  comboPreset.values.layer_height === '0.2' &&
  comboPreset.pricePerKg === '19.5');
sb.saveAppSettings({ thumbs: true, slicer: { walls: 99 } });
check('Einstellungen: Speichern + Klemmen (Wände max 10)',
  sb.appSettings().thumbs === true &&
  sb.appSettings().slicer.walls === 10 &&
  JSON.parse(presetStorage['druckarchiv.appSettings'])
    .slicer.walls === 10);
const homeNoThumbs = render('#/bibliothek', {
  'druckarchiv.appSettings': JSON.stringify({ thumbs: false }) });
check('Einstellungen: Bibliothek ohne Vorschaubilder sauber',
  homeNoThumbs.includes('thumb-compact') &&
  !homeNoThumbs.includes('loading="lazy"') &&
  homeNoThumbs.includes('Ordnerübersicht'));
const libraryModule = require(path.join(www, 'library.js'));
check('Einstellungen: Speicher-Schätzung rechnet ehrlich',
  libraryModule.storageEstimate(
    [{ key: 'druckarchiv.x', value: '12345' }],
    [{ size: 1000, missing: false },
     { size: 500, missing: true }]).totalBytes ===
    ('druckarchiv.x'.length + 5) * 2 + 1000);
check('Einstellungen: Sicherung enthält appSettings, kein Token',
  JSON.stringify(libraryModule.buildBackup({
    appSettings: { thumbs: false }, haSettings: { token: 'GEHEIM' }
  })).includes('appSettings') &&
  !JSON.stringify(libraryModule.buildBackup({
    appSettings: { thumbs: false }, haSettings: { token: 'GEHEIM' }
  })).includes('GEHEIM'));


// v2.4.5 Server-Reiter: Drawer, Mehr-Karte, eigene Ansicht,
// Einstellungen nur Verweis (keine doppelten Schalter)
check('Server: Menü heißt Server mit Unterpunkten Handy + PC',
  drawerIndexHtml.includes('data-menu-group="server"') &&
  drawerIndexHtml.includes('>Server</span>') &&
  drawerIndexHtml.includes('data-drawer-nav="#/server/handy"') &&
  drawerIndexHtml.includes('data-drawer-nav="#/server/pc"') &&
  drawerIndexHtml.includes('drawer-sub') &&
  !drawerIndexHtml.includes('Handy / PC verbinden'));
check('Server: Schnellzugriff-Karte in Mehr mit Status',
  mehr.includes('#/server') && mehr.includes('Server') &&
  mehr.includes('Status: Aus'));
const serverView = render('#/server', {
  'druckarchiv.favFolders': JSON.stringify([]) });
check('Server-Ansicht: Kopfzeile + großer Schalter + Status aus',
  serverView.includes('<h1>Server</h1>') &&
  serverView.includes('server-power') &&
  serverView.includes('id="srv-start"') &&
  serverView.includes('Server einschalten') &&
  serverView.includes('Standardmäßig aus') &&
  serverView.includes('PIN ist immer Pflicht') && serverView.includes('nicht abschaltbar'));
check('Server-Ansicht: Schritte, PIN, Upload, Hotspot, Modus',
  serverView.includes('Ohne USB/SD: so geht es') &&
  serverView.includes('id="srv-pin-new"') &&
  serverView.includes('id="srv-allow-upload"') &&
  serverView.includes('id="srv-allow-hotspot"') &&
  serverView.includes('id="srv-network-mode"') &&
  serverView.includes('Server läuft in'));
const serverPc = render('#/server/pc', {
  'druckarchiv.favFolders': JSON.stringify([]) });
check('Server PC: Unterpunkt mit Handshake + PC-Server ehrlich',
  serverPc.includes('<h1>Server</h1>') &&
  serverPc.includes('PC verbinden') &&
  serverPc.includes('Handshake') &&
  serverPc.includes('PC-Server') &&
  serverPc.includes('data-nav="#/server/handy"') &&
  serverView.includes('data-nav="#/server/pc"'));
const genView = render('#/generator', {
  'druckarchiv.favFolders': JSON.stringify([]),
  'druckarchiv.uiMode': JSON.stringify('maximal') });
check('Generator Maximal: Katalog + Baukasten getrennt',
  genView.includes('Kategorie') && genView.includes('Vorlage') &&
  genView.includes('70 Vorlagen') &&
  genView.includes('1060 Varianten') &&
  genView.includes('Freier Baukasten') &&
  genView.includes('Nur wenn keine Vorlage passt'));
check('Server-Ansicht: Autostart/Akku/Auto-Aus erweitert aufklappbar',
  serverView.includes('id="srv-advanced"') &&
  serverView.includes('Erweiterte Einstellungen') &&
  serverView.includes('id="srv-boot-start"') &&
  serverView.includes('id="srv-wake-lock"') &&
  serverView.includes('id="srv-auto-off"') &&
  serverView.includes('id="srv-low-battery-stop"'));
check('Server-Ansicht: Warnungen schwache Handys/Datenvolumen',
  serverView.includes('schwache') &&
  serverView.includes('Datenvolumen'));
const serverAndroid = {
  serverConfig: () => JSON.stringify({
    ok: true, hasPin: true, running: true, state: 'laeuft',
    url: 'http://192.168.43.1:8765', networkKind: 'hotspot',
    settings: { enabled: true, pinProtection: true,
      allowUpload: false, allowHotspot: true,
      networkMode: 'both' } }),
  serverHousekeeping: undefined
};
const serverOn = render('#/server', {
  'druckarchiv.favFolders': JSON.stringify([]) }, serverAndroid);
check('Server-Ansicht läuft: Stopp, Adresse, Netz, QR groß',
  serverOn.includes('id="srv-stop"') &&
  serverOn.includes('192.168.43.1:8765') &&
  serverOn.includes('>Hotspot<') &&
  serverOn.includes('srv-qr') &&
  serverOn.includes('width="280"'));
const settingsServer = render('#/einstellungen', {});
check('Einstellungen: Server nur Verweis-Karte, keine Schalter',
  settingsServer.includes('id="server-reference"') &&
  settingsServer.includes('data-nav="#/server"') &&
  settingsServer.includes('Server öffnen') &&
  !settingsServer.includes('id="srv-start"') &&
  !settingsServer.includes('id="srv-pin-new"') &&
  !settingsServer.includes('id="srv-allow-upload"') &&
  !settingsServer.includes('id="srv-allow-hotspot"'));
check('Einstellungen: Ersteinrichtung erneut starten + Druckweg',
  settingsServer.includes('id="restart-onboarding"') &&
  settingsServer.includes('Ersteinrichtung erneut starten') &&
  settingsServer.includes('Wie druckst du?') &&
  settingsServer.includes('data-print-path="ha"'));

// v2.4.5 Ersteinrichtung: Bestand zeigt nicht, Schritte,
// Auswahl gespeichert, überspringen, erneut starten, fertig
const bestandFav = render('#/', {
  'druckarchiv.favFiles': JSON.stringify(['x.stl']) });
check('Ersteinrichtung: Bestand (Favorit) zeigt Start',
  bestandFav.includes('Modelle finden') &&
  !bestandFav.includes('Willkommen bei DruckWerk'));
const bestandWeg = render('#/', {
  'druckarchiv.druckweg': JSON.stringify(
    { choice: 'sd', done: true }) });
check('Ersteinrichtung: Bestand (druckweg) zeigt Start',
  bestandWeg.includes('Modelle finden'));
check('Ersteinrichtung: Bestand (HA verbunden) zeigt Bibliothek',
  homeHa.includes('Ordnerübersicht') &&
  !homeHa.includes('Willkommen bei DruckWerk'));
const wizStorage = {};
let wiz = render('#/ersteinrichtung', wizStorage);
const wizSb = render.lastSandbox;
check('Assistent Schritt 1 Willkommen mit Symbol',
  wiz.includes('Willkommen bei DruckWerk') &&
  wiz.includes('Schritt 1 von 8'));
wizSb.onboardingStep = 1; wizSb.renderOnboarding();
wiz = render.lastAppEl.innerHTML;
check('Assistent Schritt 2 Sprache + Design',
  wiz.includes('Sprache &amp; Design') &&
  wiz.includes('id="onboard-language"') &&
  wiz.includes('data-theme-choice="dunkel"'));
wizSb.onboardingStep = 2; wizSb.renderOnboarding();
wiz = render.lastAppEl.innerHTML;
check('Assistent Schritt 3 nur Anycubic-Drucker',
  wiz.includes('Welchen Drucker hast du?') &&
  wiz.includes('data-onboard-brand="anycubic"') &&
  !wiz.includes('data-onboard-brand="bambu"') &&
  !wiz.includes('data-onboard-brand="andere"') &&
  !wiz.includes('data-onboard-brand="generisch"') &&
  wiz.includes('id="onboard-printer"'));
wizSb.onboardingApplyPrinter('k3v2');
check('Assistent: Drucker-Auswahl gespeichert (Standard-Drucker)',
  JSON.parse(wizStorage['druckarchiv.ersteinrichtung'])
    .printerKey === 'k3v2' &&
  JSON.parse(wizStorage['druckarchiv.sliceProfilesV15'])
    .printer === 'k3v2');
wizSb.onboardingStep = 3; wizSb.renderOnboarding();
wiz = render.lastAppEl.innerHTML;
check('Assistent Schritt 4 Wie druckst du? alle Wege',
  wiz.includes('Wie druckst du?') &&
  ['ha', 'lan', 'hersteller', 'sd', 'nur-slicen'].every(k =>
    wiz.includes('data-onboard-path="' + k + '"')));
wizSb.setPrintPathChoice('ha');
wizSb.onboardingSave({ path: 'ha', status: 'started' });
check('Assistent: Druckweg gespeichert (druckweg)',
  JSON.parse(wizStorage['druckarchiv.druckweg']).choice === 'ha');
wizSb.onboardingStep = 4; wizSb.renderOnboarding();
wiz = render.lastAppEl.innerHTML;
check('Assistent Schritt 5 HA-Einrichtung Adresse+Token nur App',
  wiz.includes('id="onboard-ha-local"') &&
  wiz.includes('type="password" id="onboard-ha-token"') &&
  wiz.includes('nie exportiert'));
wizSb.setPrintPathChoice('lan');
wizSb.onboardingStep = 4; wizSb.renderOnboarding();
wiz = render.lastAppEl.innerHTML;
check('Assistent Schritt 5 LAN-Adresse + Konto-Warnung',
  wiz.includes('id="onboard-lan-ip"') &&
  wiz.includes('Anycubic-Konto'));
wizSb.onboardingStep = 5; wizSb.renderOnboarding();
wiz = render.lastAppEl.innerHTML;
check('Assistent Schritt 6 Server optional, aus, Verweis Reiter',
  wiz.includes('Server (optional)') &&
  wiz.includes('Standardmäßig aus') &&
  wiz.includes('data-nav="#/server"'));
wizSb.onboardingStep = 6; wizSb.renderOnboarding();
wiz = render.lastAppEl.innerHTML;
check('Assistent Schritt 7 Moduswahl',
  wiz.includes('Wie viel willst du sehen?') &&
  wiz.includes('data-onboard-mode="normal"') &&
  wiz.includes('data-onboard-mode="maximal"'));
wizSb.onboardingStep = 7; wizSb.renderOnboarding();
wiz = render.lastAppEl.innerHTML;
check('Assistent Schritt 8 Zusammenfassung',
  wiz.includes('Fertig') && wiz.includes('Kobra 3 V2') &&
  wiz.includes('Direkt im Heimnetz') &&
  wiz.includes('Fertig – zum Start'));
wizSb.onboardingFinish('#/');
check('Assistent: Fertig speichert done + Druckweg',
  JSON.parse(wizStorage['druckarchiv.ersteinrichtung'])
    .status === 'done' &&
  JSON.parse(wizStorage['druckarchiv.druckweg']).choice ===
    'lan');
const afterDone = render('#/', wizStorage);
check('Assistent: nach Fertig keine Auto-Anzeige',
  afterDone.includes('Modelle finden') &&
  !afterDone.includes('Willkommen bei DruckWerk'));
const skipStorage = {};
render('#/', skipStorage);
render.lastSandbox.onboardingSkip();
check('Assistent: Überspringen speichert skipped',
  JSON.parse(skipStorage['druckarchiv.ersteinrichtung'])
    .status === 'skipped');
const afterSkip = render('#/', skipStorage);
check('Assistent: nach Überspringen keine Auto-Anzeige',
  afterSkip.includes('Modelle finden') &&
  !afterSkip.includes('Willkommen bei DruckWerk'));
const restartStorage = {
  'druckarchiv.ersteinrichtung': JSON.stringify(
    { status: 'done', path: 'sd' }),
  'druckarchiv.druckweg': JSON.stringify(
    { choice: 'sd', done: true }) };
render('#/einstellungen', restartStorage);
render.lastSandbox.startOnboarding();
check('Assistent: erneut starten setzt started + Route',
  JSON.parse(restartStorage['druckarchiv.ersteinrichtung'])
    .status === 'started' &&
  render.lastSandbox.location.hash === '#/ersteinrichtung');
const restarted = render('#/ersteinrichtung', restartStorage);
check('Assistent: erneut gestartet zeigt Willkommen',
  restarted.includes('Willkommen bei DruckWerk'));

/* Teile-Generator v2.5.3: Liste (30 Karten, Kategorien,
   Suche, Favoriten) + Detail (Textfeld, Select, Druckbarkeit) */
const genList = render('#/generator', {
  'druckarchiv.favFolders': JSON.stringify([]),
  'druckarchiv.uiMode': JSON.stringify('normal') });
check('Generator Normal: Grundmodelle gross, 70/1060, kein Baukasten',
  genList.includes('70 Vorlagen') &&
  genList.includes('1060 Varianten') &&
  genList.includes('Maximal-Modus') &&
  genList.includes('Wichtigste Grundmodelle') &&
  (genList.match(/gen-basic-card/g) || []).length >= 12 &&
  genList.includes('data-gen-open="haken"') &&
  genList.includes('data-gen-open="box"') &&
  genList.includes('data-gen-open="kabelclip"'));
check('Generator: Kategorien klein unten ausklappbar',
  genList.indexOf('Wichtigste Grundmodelle') <
    genList.indexOf('Alle Kategorien') &&
  genList.includes('gen-cat-fold') &&
  genList.includes('gen-cat-small') &&
  genList.includes('data-gen-cat="Baukasten"') &&
  genList.includes('data-gen-cat="Garage"') &&
  genList.includes('data-gen-cat="Favoriten"') &&
  (genList.includes('Schilder &amp; Text') ||
   genList.includes('Schilder & Text')));
check('Generator: Suche vorhanden',
  genList.includes('id="gen-search"'));
const genEasy = render('#/generator', {
  'druckarchiv.favFolders': JSON.stringify([]),
  'druckarchiv.uiMode': JSON.stringify('einfach') });
check('Bibliothek Einfach: keine KI, Suche/Kategorien da',
  !genEasy.includes('id="ki-text"') && !genEasy.includes('Beschreibe dein Teil'));
const genExpert = render('#/generator', {
  'druckarchiv.favFolders': JSON.stringify([]),
  'druckarchiv.uiMode': JSON.stringify('experte') });
check('Bibliothek Experte: 1060 Varianten, Garage, keine KI',
  genExpert.includes('1060 Varianten') && genExpert.includes('Garage') &&
  !genExpert.includes('KI für Fortgeschrittene'));
const genOldKiRoute = render('#/generator/ki', {
  'druckarchiv.favFolders': JSON.stringify([]),
  'druckarchiv.uiMode': JSON.stringify('experte') });
check('Alte KI-Route zeigt Teile-Bibliothek ohne KI-Feld',
  genOldKiRoute.includes('1060 Varianten') && !genOldKiRoute.includes('id="ki-text"'));
const genKit = render('#/generator/baukasten', {
  'druckarchiv.favFolders': JSON.stringify([]),
  'druckarchiv.uiMode': JSON.stringify('maximal') });
check('Generator-Detail Baukasten: Select Grundform + Textfeld',
  genKit.includes('data-gen-select="form"') &&
  genKit.includes('data-gen-text="text"') &&
  genKit.includes('Quader') && genKit.includes('Torus'));
check('Generator-Detail: Slider+Zahlenfeld, Presets, Aktionen',
  genKit.includes('data-gen-range="laenge"') &&
  genKit.includes('data-gen-number="laenge"') &&
  genKit.includes('data-gen-preset=') &&
  genKit.includes('id="gen-save"') &&
  genKit.includes('id="gen-slice"') &&
  genKit.includes('id="gen-plate"') &&
  genKit.includes('id="gen-share"') &&
  genKit.includes('id="gen-undo"'));
const genSign = render('#/generator/schild', {
  'druckarchiv.favFolders': JSON.stringify([]) });
check('Generator-Detail Schild: Textfeld statt Zahlenfeld',
  genSign.includes('data-gen-text="text"') &&
  !genSign.includes('data-gen-number="text"'));

console.log('UI-Test: ' + (failures ? failures + ' Fehler' : 'alle Prüfungen ok'));
if (failures) process.exit(1);

