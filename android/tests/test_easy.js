'use strict';
/* Einfach-/Experten-Modus v2.5.3: Standard Einfach, Auswahl
   gespeichert, Start-Hauptwege, Schritte, Qualität,
   freundliche Fehler. Reine Logik + HTML, ohne Browser. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const www = path.join(__dirname, '..', 'assets', 'www');
const easyJs = fs.readFileSync(path.join(www, 'modes.js'), 'utf8') +
  '\n' + fs.readFileSync(path.join(www, 'easy.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
const styleCss = fs.readFileSync(path.join(www, 'style.css'), 'utf8');

function load(storage) {
  const sandbox = {
    console: console,
    esc: s => String(s).replace(/[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;',
        '"': '&quot;', "'": '&#39;' }[c])),
    store: {
      get: (k, fb) => (k in storage ? storage[k] : fb),
      set: (k, v) => { storage[k] = v; }
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(easyJs, sandbox);
  return sandbox;
}

/* Neu ohne Bestand: Normal; Bestand ohne Wert: Einfach */
let storage = {};
let E = load(storage);
assert.strictEqual(E.uiMode(), 'normal', 'Standard neu Normal');
assert.strictEqual(E.isEasyMode(), false);
assert.strictEqual(load({ theme: 'hell' }).uiMode(), 'einfach',
  'Bestand bleibt Einfach');
assert.strictEqual(load({ uiMode: 'easy' }).uiMode(), 'einfach');
assert.strictEqual(load({ uiMode: 'expert' }).uiMode(), 'experte');

/* Umschalter speichert die Auswahl (und bleibt gespeichert) */
assert.strictEqual(E.setUiMode('experte'), 'experte');
assert.strictEqual(storage.uiMode, 'experte');
E = load(storage); /* Neustart mit gleicher Ablage */
assert.strictEqual(E.uiMode(), 'experte', 'Experte gespeichert');
assert.strictEqual(E.setUiMode('einfach'), 'einfach');
assert.strictEqual(load(storage).uiMode(), 'einfach');
assert.strictEqual(E.setUiMode('quatsch'), 'einfach',
  'ungültig fällt auf Einfach zurück');

/* Umschalter-HTML: beide Wege, aktiver markiert, Erklärung */
storage = {};
E = load(storage);
E.setUiMode('einfach');
let html = E.modeSwitchHtml();
assert.ok(html.includes('data-ui-mode="einfach"'));
assert.ok(html.includes('mode-option active'));
for (const m of ['normal', 'experte', 'maximal']) {
  assert.ok(html.includes('data-ui-mode="' + m + '"'), m);
}
assert.ok(html.includes('Nur hier in den Einstellungen'));
assert.ok(html.includes('Keine'));
E.setUiMode('experte');
html = E.modeSwitchHtml();
assert.ok(html.includes('data-ui-mode="experte"'));

/* Start-Hauptwege: alle sechs, klare Ziele */
E = load({});
assert.strictEqual(E.EASY_HOME_WAYS.map(w => w.title).join('|'),
  'Bibliothek|Modelle finden|Teile erstellen|Slicen|' +
  'Drucker|Handy / PC verbinden');
assert.strictEqual(E.EASY_HOME_WAYS.map(w => w.hash).join('|'),
  '#/bibliothek|#/finden|#/generator|#/slicer-schnell|' +
  '#/printers|#/server');
E.EASY_HOME_WAYS.forEach(w => {
  const card = E.easyWayCardHtml(w);
  assert.ok(card.includes('data-nav="' + w.hash + '"'));
  assert.ok(card.includes(w.title) && card.includes(w.sub));
});

/* Geführte Schritte 1-4 */
assert.strictEqual(E.EASY_STEPS.join('|'),
  'Modell wählen|Drucker & Filament|Slicen|Drucken');
const steps = E.easyStepsHtml(2);
assert.ok(steps.includes('aria-current="step"'));
assert.ok(steps.includes('✓'), 'Schritt 1 erledigt');
assert.ok(steps.includes('Modell wählen') &&
  steps.includes('Drucken'));

/* Hilfe-Leiste: nur Handbuch, kein Modus-Schalter */
let help = E.helpBarHtml('slicer');
assert.ok(help.includes('#/handbuch/slicer'));
assert.ok(help.includes('Hilfe / Handbuch'));
assert.ok(!help.includes('ansehen'));
assert.ok(E.helpBarHtml().includes('#/handbuch"'));

/* Qualität: Schnell = 0,28 (des Nutzers Profil), schreibt values */
const values = { layer_height: '0.28' };
assert.strictEqual(E.easyQualityFor(values), 'schnell');
E.applyEasyQuality(values, 'fein');
assert.strictEqual(values.layer_height, '0.12');
E.applyEasyQuality(values, 'normal');
assert.strictEqual(values.layer_height, '0.2');
E.applyEasyQuality(values, 'quatsch');
assert.strictEqual(values.layer_height, '0.28');
const qHtml = E.easyQualityCardsHtml({ layer_height: '0.28' });
assert.ok(qHtml.includes('data-easy-quality="schnell"'));
assert.ok(qHtml.includes('Schnell') && qHtml.includes('Fein'));
assert.ok(!/layer_height|0,28|mm/.test(qHtml),
  'keine Fachbegriffe in der Qualitätswahl');

/* Schalter An/Aus in einfacher Sprache */
const tog = E.easyToggleHtml('x', 'Stützen', 'Hilft bei …', true);
assert.ok(tog.includes('aria-pressed="true"') &&
  tog.includes('>An<'));
assert.ok(E.easyToggleHtml('x', 'Stützen', 'Hilft', false)
  .includes('>Aus<'));

/* Freundliche Fehler mit Lösung + Hilfe-Knopf */
const err = E.friendlySliceError('engine exploded xyz');
assert.ok(err.includes('Slicen hat nicht geklappt.'));
assert.ok(err.includes('nichts kaputt'));
assert.ok(err.includes('#/handbuch/fehlerbehebung'));
assert.ok(err.includes('engine exploded xyz'),
  'Technik-Text ehrlich dabei');
assert.ok(E.friendlySliceError('Spiralvase Infill')
  .includes('0 % Füllung'));

/* Seitenmenü: kein Modus-Schalter, Hauptwege + Hilfe */
assert.ok(!indexHtml.includes('data-drawer-mode'));
assert.ok(indexHtml.includes('data-menu-level="maximal"'));
assert.ok(indexHtml.includes('modes.js'));
['#/', '#/bibliothek', '#/finden', '#/slicer-schnell', '#/slicer-alle', '#/gcode',
 '#/printers/status', '#/server/handy', '#/handbuch', '#/einstellungen']
  .forEach(h => assert.ok(
    indexHtml.includes('data-drawer-nav="' + h + '"'), h));
assert.ok(indexHtml.includes('Version 2.10.16'));
assert.ok(indexHtml.includes('easy.js'));

/* Große Ziele/Schrift im CSS, alle Designs über Variablen */
assert.ok(styleCss.includes('.easy-way {'));
assert.ok(styleCss.includes('min-height:84px'));
assert.ok(styleCss.includes('body.easy-mode'));
assert.ok(styleCss.includes('.mode-option'));
assert.ok(styleCss.includes('min-height:62px'));

console.log('Alle Modi-Tests ok (v2.10.16)');
