'use strict';
/* Teile-Generator: Geometrie (Bounding Box, Volumen, manifold,
   Löcher), Warnungen mit Vorschlag, ungültige Maße, STL-Ausgabe,
   UI-Logik (Karten/Suche/Favoriten/Voreinstellungen) und
   Integration (Seitenmenü, Route, Mehr-Karte, Designs). */
const fs = require('fs');
const path = require('path');
const gen = require('../assets/www/generator.js');
const parser = require('../assets/www/parser.js');

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 0.15);

/* ---------- Alle Vorlagen: Maße, Volumen, manifold, Löcher --- */
const EXPECTED = {
  box: { size: [186, 60, 32], volume: 42009 },
  winkel: { size: [50, 30, 50], volume: 8541 },
  haken: { size: [28, 72, 49.5], volume: 24266 },
  knopf: { size: [36, 36, 18], volume: 15368 },
  spacer: { size: [12, 12, 10], volume: 908 },
  kabelclip: { size: [35.6, 12, 6.3], volume: 1069 },
  platte: { size: [100, 60, 3], volume: 17606 },
  rohrschelle: { size: [77, 20, 19.5], volume: 5565 }
};
function verticesOf(mesh) {
  const seen = new Set();
  const out = [];
  mesh.tris.forEach(t => t.forEach(p => {
    const key = p.map(v => Math.round(v * 1000)).join(',');
    if (!seen.has(key)) { seen.add(key); out.push(p); }
  }));
  return out;
}
function holePresent(mesh, hole) {
  const r = hole.d / 2;
  let onCircle = 0;
  let insideVoid = 0;
  verticesOf(mesh).forEach(p => {
    let radial, axial;
    if (hole.axis === 'x') {
      radial = Math.hypot(p[1] - hole.y, p[2] - hole.z);
      axial = Math.abs(p[0] - hole.x);
    } else {
      radial = Math.hypot(p[0] - hole.x, p[1] - hole.y);
      axial = Math.abs(p[2] - hole.z);
    }
    if (Math.abs(radial - r) < 0.35) onCircle++;
    if (radial < r - 0.45 && axial < 2) insideVoid++;
  });
  return onCircle >= 8 && insideVoid === 0;
}

check('70 Vorlagen vorhanden', gen.GEN_TEMPLATES.length === 70);
check('Vorlagen-IDs eindeutig',
  new Set(gen.GEN_TEMPLATES.map(t => t.id)).size === 70);
check('Jede Vorlage hat Kategorie aus GEN_CATEGORIES',
  gen.GEN_TEMPLATES.every(t => t.category &&
    gen.GEN_CATEGORIES.includes(t.category)));
check('Kategorien: Alle + 33 Bereiche + Baukasten', gen.GEN_CATEGORIES.length >= 34 && gen.GEN_CATEGORIES.includes('Garage') && gen.GEN_CATEGORIES.includes('Grundformen/Baukasten'));
check('Abstandshalter hat Katalog-Kategorie',
  gen.GEN_CATEGORIES.includes(
    gen.genTemplateById('spacer').category));
gen.GEN_TEMPLATES.forEach(tpl => {
  const r = gen.generatePart(tpl.id, {}, 's1');
  check(tpl.id + ': erzeugt ohne Fehler', r.ok &&
    r.errors.length === 0);
  if (!r.ok) return;
  const exp = EXPECTED[tpl.id];
  if (exp) {
    check(tpl.id + ': Bounding Box = Maße (' +
      exp.size.join('×') + ')',
      exp.size.every((v, i) => near(r.size[i], v)));
  }
  check(tpl.id + ': Volumen plausibel (' +
    Math.round(r.volume) + ' mm³)',
    r.volume > 0 &&
    (!exp || (r.volume > exp.volume * 0.75 &&
      r.volume < exp.volume * 1.25)) &&
    r.volume < r.size[0] * r.size[1] * r.size[2]);
  const man = gen.genCheckManifold(r.mesh);
  check(tpl.id + ': manifold (jede Kante 2×, orientiert)',
    man.ok && man.openEdges === 0 &&
    man.inconsistentEdges === 0);
  check(tpl.id + ': keine Warnung bei Standardmaßen',
    r.warnings.length === 0);
  if (EXPECTED[tpl.id] && tpl.id !== 'box') {
    check(tpl.id + ': Loch/Löcher vorhanden (' +
      r.holes.length + ')',
      r.holes.length > 0 &&
      r.holes.every(h => holePresent(r.mesh, h)));
  }
  const print = gen.genPrintability(r);
  check(tpl.id + ': Druckbarkeit Bett/Wand/manifold ok',
    print.ok && print.bedOk && print.wallOk &&
    print.manifoldOk);
  /* Alle Voreinstellungen müssen sauber erzeugen */
  tpl.presets.forEach(preset => {
    const pr = gen.generatePart(tpl.id, preset.values, 's1');
    check(tpl.id + ' Preset „' + preset.name + '“ manifold',
      pr.ok && gen.genCheckManifold(pr.mesh).ok &&
      pr.volume > 0);
  });
});

/* Box: Deckel liegt daneben, Innenraum hohl */
const box = gen.generatePart('box', {}, 's1');
check('Box: Volumen deutlich unter Vollkörper (hohl + Deckel)',
  box.volume < 90 * 60 * 32 * 0.35);
check('Box: Dateiname mit Maßen',
  box.name === 'Box_90x60x32_Steckdeckel.stl');

/* Knopf D-Profil: flache Seite wirklich flach */
const knobD = gen.generatePart('knopf',
  { profil: 'd', lochD: 6, abflachung: 1.2 }, 's1');
const innerMaxX = Math.max.apply(null, verticesOf(knobD.mesh)
  .filter(p => Math.hypot(p[0], p[1]) < 3.1)
  .map(p => p[0]));
check('Knopf D-Profil: Loch flach bei x ≤ 1,8',
  knobD.ok && innerMaxX <= 1.85 &&
  gen.genCheckManifold(knobD.mesh).ok);

/* Varianten mit vielen Löchern / Extremmaßen */
[
  ['platte', { anzahlX: 10, anzahlY: 8, laenge: 220, breite: 180 }],
  ['platte', { anzahlX: 6, anzahlY: 5, laenge: 160, breite: 120 }],
  ['platte', { radius: 0, anzahlX: 5, anzahlY: 4 }],
  ['haken', { loecher: 4, hoehe: 140 }],
  ['haken', { spitze: 0 }],
  ['winkel', { loecher: 3, schenkelA: 90, schenkelB: 90 }],
  ['box', { radius: 0, wand: 1.2 }],
  ['kabelclip', { loecher: '2', durchmesser: 25, breite: 24 }],
  ['rohrschelle', { durchmesser: 100, breite: 40, band: 5, fuss: 30 }]
].forEach(([id, params]) => {
  const r = gen.generatePart(id, params, 's1');
  check(id + ' Variante ' + JSON.stringify(params) + ' manifold',
    r.ok && gen.genCheckManifold(r.mesh).ok && r.volume > 0);
});

/* ---------- Warnungen mit Vorschlag + Übernehmen ---------- */
const thin = gen.generatePart('box', { wand: 0.8 }, 's1');
const thinWarn = thin.warnings.find(w => w.code === 'wand-duenn');
check('Warnung: Wand 0,8 mm zu dünn, Vorschlag 1,6 mm',
  thin.ok && !!thinWarn && thinWarn.patch.wand === 1.6 &&
  /1,6 mm hält besser/.test(thinWarn.message));
const thinFixed = gen.generatePart('box',
  gen.genApplyWarningFix(thin.params, thinWarn), 's1');
check('Warnungs-Vorschlag übernehmen beseitigt Warnung',
  thinFixed.ok &&
  !thinFixed.warnings.some(w => w.code === 'wand-duenn'));

const edge = gen.generatePart('platte',
  { rand: 4.5, lochD: 6 }, 's1');
check('Warnung: Loch zu nah am Rand mit Fix',
  edge.warnings.some(w => w.code === 'loch-rand' && w.patch));

const big = gen.generatePart('platte',
  { laenge: 300, breite: 60 }, 's1');
const bedWarn = big.warnings.find(w => w.code === 'bett-zu-gross');
check('Warnung: Teil größer als S1-Bett (250) mit Fix',
  !!bedWarn && bedWarn.patch.laenge < 250 &&
  /Kobra S1/.test(bedWarn.message));
const bigFixed = gen.generatePart('platte',
  gen.genApplyWarningFix(big.params, bedWarn), 's1');
check('Bett-Fix verkleinert aufs Bett',
  bigFixed.ok && bigFixed.size[0] <= 250 &&
  !bigFixed.warnings.some(w => w.code === 'bett-zu-gross'));
check('Bettgrößen S1/K3 V2/i3 = 250/255/210',
  gen.GEN_BEDS.s1.w === 250 && gen.GEN_BEDS.k3v2.w === 255 &&
  gen.GEN_BEDS.i3.w === 210);
const fitsS1 = gen.generatePart('platte',
  { laenge: 220, breite: 60 }, 's1');
const tooBigI3 = gen.generatePart('platte',
  { laenge: 220, breite: 60 }, 'i3');
check('220er Platte passt auf S1, nicht auf i3 Mega S',
  !fitsS1.warnings.some(w => w.code === 'bett-zu-gross') &&
  tooBigI3.warnings.some(w => w.code === 'bett-zu-gross'));

/* ---------- Ungültige Maße blockieren ---------- */
[
  ['spacer', { aussen: 10, innen: 10 }, 'Innen ≥ Außen'],
  ['box', { laenge: 12, wand: 3 }, 'Box zu klein für Wand'],
  ['winkel', { schenkelA: 25, abstand: 20, loecher: 1 },
    'Loch in der Ecke'],
  ['knopf', { durchmesser: 20, lochD: 18 }, 'Achsenloch zu groß'],
  ['platte', { laenge: 0 }, 'Maß 0'],
  ['rohrschelle', { durchmesser: 10, fussDicke: 9 },
    'Fußdicke zu groß für Bogen']
].forEach(([id, params, label]) => {
  const r = gen.generatePart(id, params, 's1');
  check('Ungültig blockiert: ' + label,
    !r.ok && r.errors.length > 0 && !r.mesh);
});

/* ---------- STL-Ausgabe ---------- */
const stlBuf = gen.genStlBinary(box.mesh);
const parsed = parser.parseSTL(stlBuf);
check('Binär-STL lesbar, Maße + Dreiecke stimmen',
  near(parsed.size[0], 186) && near(parsed.size[1], 60) &&
  parsed.triangles === box.stats.triangles);
const ascii = gen.genStlAscii(box.mesh, box.name);
check('ASCII-STL beginnt/endet korrekt',
  ascii.startsWith('solid ') && ascii.includes('endsolid'));
check('Base64-STL hat richtige Länge',
  Buffer.from(gen.genBufferToBase64(stlBuf), 'base64').length ===
  stlBuf.byteLength);
check('Dateiname säubern (Umlaute/Leerzeichen)',
  gen.genSanitizeFileName('Meine Box für Öl') ===
  'Meine_Box_fuer_Oel.stl');

/* ---------- UI-Logik: Suche/Favoriten/Zuletzt/Presets ------ */
check('Suche „box“ findet Box mit Deckel',
  gen.genSearchTemplates('box').some(t => t.id === 'box'));
check('Suche „kabel“ findet Kabelclip',
  gen.genSearchTemplates('kabel').some(t => t.id === 'kabelclip'));
check('Suche ohne Treffer ist leer',
  gen.genSearchTemplates('quatschxyz').length === 0);
check('Suche leer zeigt alle 58',
  gen.genSearchTemplates('').length === 70);
check('Suche „baukasten“ findet freien Baukasten',
  gen.genSearchTemplates('baukasten')
    .some(t => t.id === 'baukasten'));
check('Suche „schild text“ findet Schild mit Text',
  gen.genSearchTemplates('schild text')
    .some(t => t.id === 'schild'));
check('Suche über Kategorie „Schilder“',
  gen.genSearchTemplates('Schilder').length >= 2);
let favs = gen.genToggleFavorite([], 'box');
check('Favorit setzen', favs.join() === 'box');
favs = gen.genToggleFavorite(favs, 'box');
check('Favorit wieder entfernen', favs.length === 0);
let recent = [];
['box', 'haken', 'box', 'knopf', 'platte', 'winkel']
  .forEach(id => { recent = gen.genPushRecent(recent, id, 4); });
check('Zuletzt benutzt: neueste zuerst, ohne Duplikate, max 4',
  recent.join() === 'winkel,platte,knopf,box');
const presetApplied = gen.genApplyPreset(
  { laenge: 90, wand: 2 }, { laenge: 60 });
check('Voreinstellung anwenden lässt andere Maße stehen',
  presetApplied.laenge === 60 && presetApplied.wand === 2);
let own = gen.genAddOwnPreset([], 'Meine Box', { laenge: 77 });
check('Eigene Voreinstellung speichern',
  !own.error && own.presets.length === 1 &&
  own.presets[0].values.laenge === 77);
own = gen.genAddOwnPreset(own.presets, 'Meine Box', { laenge: 88 });
check('Eigene Voreinstellung gleichen Namens ersetzt',
  own.presets.length === 1 && own.presets[0].values.laenge === 88);
check('Eigene Voreinstellung ohne Namen = Fehler',
  !!gen.genAddOwnPreset([], '  ', {}).error);
check('Jede Vorlage hat Nutzen-Satz + Voreinstellungen',
  gen.GEN_TEMPLATES.every(t => t.benefit.length > 10 &&
    t.presets.length >= 2 && t.params.length >= 3));
check('Stabil-Preset ist kein leeres Preset (neue Vorlagen)',
  gen.GEN_TEMPLATES.filter(t => !EXPECTED[t.id]).every(t => {
    const stabil = t.presets.find(x => x.name === 'Stabil');
    return stabil && Object.keys(stabil.values).length > 0;
  }));

/* ---------- Text-Parameter + Baukasten-Formen ---------- */
[['schild', { text: 'OSKAR' }], ['schild', { loecher: 0 }],
 ['code-schild', { text: 'TEST 1' }],
 ['baukasten', { form: 'text', text: 'OSKAR 1' }]].forEach(
  ([id, params]) => {
    const r = gen.generatePart(id, params, 's1');
    check(id + ' Text-Parameter ' + JSON.stringify(params) +
      ' manifold', r.ok && gen.genCheckManifold(r.mesh).ok);
  });
['quader', 'zylinder', 'kugel', 'kegel', 'torus', 'text']
  .forEach(form => {
    const r = gen.generatePart('baukasten', { form }, 's1');
    check('Baukasten Grundform ' + form + ' manifold',
      r.ok && gen.genCheckManifold(r.mesh).ok &&
      r.volume > 0 && r.warnings.length === 0);
  });
[{ boss: 20 }, { spiegeln: 1 }, { anzahl: 3, abstand: 60 },
 { lochD: 0 }, { lochAnzahl: 5 }, { skalierung: 150 },
 { form: 'zylinder', boss: 16, anzahl: 2, abstand: 70 }]
  .forEach(params => {
    const r = gen.generatePart('baukasten', params, 's1');
    check('Baukasten ' + JSON.stringify(params) + ' manifold',
      r.ok && gen.genCheckManifold(r.mesh).ok);
  });
check('Baukasten: Select-Parameter Grundform mit 6 Formen',
  gen.genTemplateById('baukasten').params
    .find(f => f.key === 'form').options.length === 6);

/* Druckbarkeit erkennt Bett/Wand-Probleme */
check('Druckbarkeit: zu groß = Bett nicht ok',
  gen.genPrintability(big).bedOk === false &&
  gen.genPrintability(big).manifoldOk === true);
check('Druckbarkeit: Wand 0,8 = Wand nicht ok',
  gen.genPrintability(thin).wallOk === false);
check('Druckbarkeit: ungültig = nicht ok',
  gen.genPrintability({ ok: false }).ok === false);

/* Bett-Fix auch bei neuen Vorlagen (scaleKeys) */
[['vase', { durchmesser: 300 }],
 ['spulenhalter', { durchmesser: 300 }],
 ['baukasten', { laenge: 300, breite: 100 }],
 ['schild', { laenge: 300 }]].forEach(([id, params]) => {
  const r = gen.generatePart(id, params, 's1');
  const warn = r.warnings.find(w => w.code === 'bett-zu-gross');
  const fixed = warn && warn.patch
    ? gen.generatePart(id, gen.genApplyWarningFix(r.params, warn),
      's1') : null;
  check(id + ': Bett-Warnung mit Übernehmen-Fix aufs Bett',
    !!fixed && fixed.ok && fixed.size[0] <= 250 &&
    fixed.size[1] <= 250 &&
    !fixed.warnings.some(w => w.code === 'bett-zu-gross'));
});

/* ---------- Integration ---------- */
const www = path.join(__dirname, '..', 'assets', 'www');
const indexHtml = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(www, 'app.js'), 'utf8');
const libraryJs = fs.readFileSync(path.join(www, 'library.js'), 'utf8');
const styleCss = fs.readFileSync(path.join(www, 'style.css'), 'utf8');
const generatorJs = fs.readFileSync(
  path.join(www, 'generator.js'), 'utf8');
check('Seitenmenü: Teile-erstellen-Eintrag (Generator)',
  indexHtml.includes('data-drawer-nav="#/generator"') &&
  indexHtml.includes('Modell erstellen'));
check('generator.js wird eingebunden',
  indexHtml.includes('<script src="generator.js"></script>'));
check('Route #/generator + Detail in app.js',
  appJs.includes("parts[0] === 'generator'") &&
  appJs.includes('renderGeneratorDetail') &&
  appJs.includes('renderGenerator()'));
check('Mehr-Karte Teile-Generator',
  libraryJs.includes("menuCard('#/generator'"));
check('Styles: Karten/Slider/Warnungen + Dunkel-Design',
  styleCss.includes('.gen-card') &&
  styleCss.includes('.gen-range') &&
  styleCss.includes('.gen-warn') &&
  styleCss.includes('html[data-theme="dunkel"] .gen-warn'));
check('UI: Suche/Favoriten/Zuletzt/Presets/Rückgängig',
  generatorJs.includes('gen-search') &&
  generatorJs.includes('data-gen-fav') &&
  generatorJs.includes('Zuletzt benutzt') &&
  generatorJs.includes('gen-preset-save') &&
  generatorJs.includes('gen-undo'));
check('UI: Kategorie-Chips + Kategorie auf Karte + Favoriten-Filter',
  generatorJs.includes('data-gen-cat') &&
  generatorJs.includes('gen-card-cat') &&
  generatorJs.includes('★ Favoriten') &&
  generatorJs.includes('GEN_CATEGORIES'));
check('UI: Text-Parameter als Textfeld, Select als Auswahl',
  generatorJs.includes('data-gen-text') &&
  generatorJs.includes("field.type === 'text'") &&
  generatorJs.includes('data-gen-select'));
check('UI: Druckbarkeit Bett/Wand/Manifold in der Info',
  generatorJs.includes('Druckbarkeit') &&
  generatorJs.includes('geschlossen und druckbar') &&
  generatorJs.includes('genPrintability'));
check('Styles: Grundmodelle/Kategorien-Fold/Karten-Kategorie',
  styleCss.includes('.gen-basic-cards') &&
  styleCss.includes('.gen-cat-fold') &&
  styleCss.includes('.gen-cat-small') &&
  generatorJs.includes('GEN_BASIC_MODELS') &&
  generatorJs.includes('genCategoriesFoldHtml') &&
  styleCss.includes('.gen-cats') &&
  styleCss.includes('.gen-chip.active') &&
  styleCss.includes('.gen-card-cat'));
/* Keine Deklarations-Kollisionen aller geladenen Skripte:
   Top-Level var/let/const/function-Namen eindeutig. */
const scriptOrder = ['models.js', 'parser.js', 'printers.js',
  'slicer-presets.js', 'settings-catalog.js', 'slicer.js',
  'library.js', 'plate.js', 'ha.js', 'generator.js',
  'server.js', 'manual.js', 'i18n.js',
  'app.js'];
const declared = {};
const collisions = [];
scriptOrder.forEach(file => {
  const src = fs.readFileSync(path.join(www, file), 'utf8');
  src.split('\n').forEach(line => {
    const m = /^(?:var|let|const|function)\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (!m) return;
    if (declared[m[1]]) collisions.push(m[1] + ' (' +
      declared[m[1]] + ' + ' + file + ')');
    else declared[m[1]] = file;
  });
});
check('Keine Deklarations-Kollisionen (' +
  Object.keys(declared).length + ' Top-Level-Namen)',
  collisions.length === 0);
if (collisions.length) console.log('  Kollisionen: ' +
  collisions.join(', '));
check('UI: Speichern/Slicen/Platte/Teilen direkt',
  generatorJs.includes('gen-save') &&
  generatorJs.includes('gen-slice') &&
  generatorJs.includes('gen-plate') &&
  generatorJs.includes('gen-share') &&
  generatorJs.includes('saveGeneratorPart'));
check('Speichern: Ordner Generator + Parameter-Regenerierung',
  generatorJs.includes("=== 'generator'") &&
  generatorJs.includes('ensureGeneratorFile') &&
  libraryJs.includes('ensureGeneratorFile') &&
  appJs.includes('ensureGeneratorFile'));
check('Keine neue Berechtigung/Cloud im Generator',
  !generatorJs.includes('fetch(') &&
  !generatorJs.includes('XMLHttpRequest'));

if (failures) {
  console.log(failures + ' Fehler');
  process.exit(1);
}
console.log('Alle Generator-Tests ok');
