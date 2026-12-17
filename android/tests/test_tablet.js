'use strict';
/* v2.9.8: Tablet-Optimierung. Breiten: Handy 390, Tablet
   hoch 800, Tablet quer/groß 1024 + 1280. Ab 700 zweispaltig
   (Bibliothek/Generator/Slicer), ab 1024 dauerhafte
   Seitenleiste (einklappbar), Handy-Layout erhalten. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('assets/www/style.css');
const app = read('assets/www/app.js');
const generator = read('assets/www/generator.js');

/* Breakpoint-Logik (gleiche Schwellen in JS und CSS) */
function tabletLayoutForWidth(width) {
  if (width >= 1024) return 'tablet-nav';
  if (width >= 700) return 'tablet';
  return 'phone';
}
assert.strictEqual(tabletLayoutForWidth(390), 'phone', 'Handy 390');
assert.strictEqual(tabletLayoutForWidth(699), 'phone');
assert.strictEqual(tabletLayoutForWidth(700), 'tablet');
assert.strictEqual(tabletLayoutForWidth(800), 'tablet',
  'Tablet hoch 800');
assert.strictEqual(tabletLayoutForWidth(1023), 'tablet');
assert.strictEqual(tabletLayoutForWidth(1024), 'tablet-nav',
  'Tablet quer 1024: dauerhafte Seitenleiste');
assert.strictEqual(tabletLayoutForWidth(1280), 'tablet-nav',
  'Tablet quer 1280');
assert.ok(app.includes('const TABLET_MIN_WIDTH = 700') &&
  app.includes('const TABLET_NAV_MIN_WIDTH = 1024') &&
  app.includes("'(min-width: ' + TABLET_NAV_MIN_WIDTH"),
  'JS-Schwellen 700/1024 wie CSS');

/* Media-Blöcke extrahieren und Regeln je Breite prüfen */
function mediaBlock(minWidth) {
  const marker = '@media (min-width: ' + minWidth + 'px)';
  const start = css.indexOf(marker);
  assert.ok(start >= 0, 'Media-Block ' + minWidth + ' vorhanden');
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(start, i + 1);
    }
  }
  throw new Error('Media-Block nicht geschlossen: ' + minWidth);
}
const tablet = mediaBlock(700);
const tabletNav = mediaBlock(1024);
const wide = mediaBlock(1280);

/* 800 (Tablet hoch): zweispaltig überall, große Touch-Ziele */
assert.ok(tablet.includes('#app { max-width: 980px'),
  '800: Inhalt breiter als Handy (720)');
assert.ok(/\.cards, \.cards\.grid \{ display: grid;\s*\n?\s*grid-template-columns: minmax\(0,1fr\) minmax\(0,1fr\)/
  .test(tablet), '800: Bibliothek zweispaltig');
assert.ok(/\.gen-cards, \.gen-basic-cards \{ grid-template-columns:/
  .test(tablet) && tablet.includes('.gen-detail { display: grid'),
  '800: Generator Karten + Detail zweispaltig');
assert.ok(tablet.includes(
  '.slice-form details.slice-group { float: left;') &&
  tablet.includes('width: calc(50% - 16px)'),
  '800: Slicer-Gruppen zweispaltig');
assert.ok(tablet.includes(
  '.slice-form details.slice-group .grid2') &&
  tablet.includes('grid-template-columns: minmax(0,1fr); }'),
  '800: Felder in Gruppen einspaltig (nicht gequetscht)');
assert.ok(tablet.includes('.btn { min-height: 56px; }') &&
  tablet.includes('.drawer-nav button { min-height: 56px; }') &&
  tablet.includes('.search { min-height: 56px; }'),
  '800: große Touch-Ziele');
assert.ok(tablet.includes('.gen-col-preview { position: sticky'),
  '800: Generator-Vorschau bleibt sichtbar (sticky)');
assert.ok(generator.includes('class="gen-detail"') &&
  generator.includes('gen-col gen-col-preview'),
  'Generator-Detail hat zwei Spalten-Wrapper');

/* 1024/1280: dauerhafte Seitenleiste, Inhalt daneben */
assert.ok(tabletNav.includes(
  'body.tablet-nav #drawer { transform: translateX(0);') &&
  tabletNav.includes('width: 300px'),
  '1024: Seitenleiste dauerhaft sichtbar');
assert.ok(tabletNav.includes(
  'body.tablet-nav.tablet-nav-collapsed #drawer') &&
  tabletNav.includes('transform: translateX(-105%)'),
  '1024: Seitenleiste einklappbar');
assert.ok(tabletNav.includes(
  'body.tablet-nav #drawer-backdrop { display: none !important; }'),
  '1024: kein Backdrop/Overlay');
assert.ok(tabletNav.includes(
  'body.tablet-nav #app { margin-left: 300px;'),
  '1024: Inhalt neben der Leiste, keine Überlappung');
assert.ok(tabletNav.includes('body.tablet-nav #menu-btn') &&
  tabletNav.includes('left: calc(312px'),
  '1024: Menü-Knopf neben der Leiste, nicht darüber');
assert.ok(wide.includes('body.tablet-nav #app { max-width: 1240px; }'),
  '1280: Inhalt nutzt die Breite');

/* JS-Verhalten: einklappen gespeichert, Navigation und
   Zurück-Taste schließen die Leiste nicht, Drehung/Resize */
assert.ok(app.includes("store.get('tabletNavCollapsed', false)") &&
  app.includes("store.set('tabletNavCollapsed', !!collapsed)"),
  'Einklapp-Zustand gespeichert');
assert.ok(app.includes('setTabletNavCollapsed(!tabletNavCollapsed())'),
  'Menü-Knopf klappt auf Tablet ein/aus');
assert.ok(/function closeDrawer\(\) \{\s*\n\s*\/\* Tablet:/.test(app) &&
  app.includes('if (isTabletNav()) return false;'),
  'Navigation schließt Tablet-Leiste nicht');
assert.ok(app.includes('return !isTabletNav() && drawerOpen;'),
  'Zurück-Taste schließt Tablet-Leiste nicht');
assert.ok(app.includes("window.addEventListener('resize'") &&
  app.includes("window.addEventListener('orientationchange'"),
  'Resize/Drehung aktualisiert Tablet-Layout');
assert.ok(app.includes("document.body.classList.toggle('tablet-nav'") &&
  app.includes("'tablet-nav-collapsed'"),
  'Body-Klassen für Tablet-Layout');

/* Handy-Layout erhalten: Basisregeln unverändert, Tablet-
   Regeln nur in Media-Blöcken */
const base = css.slice(0, css.indexOf('@media (min-width: 700px)'));
assert.ok(base.includes('#app { max-width: 720px'),
  'Handy: Inhalt max. 720 px wie bisher');
assert.ok(base.includes(
  '.cards { display: flex; flex-direction: column; gap: 12px; }'),
  'Handy: Bibliothek einspaltig wie bisher');
assert.ok(base.includes('transform: translateX(-105%);'),
  'Handy: Seitenmenü als Overlay wie bisher');
assert.ok(!base.includes('body.tablet-nav #app'),
  'Tablet-Regeln lecken nicht ins Handy-Layout');

console.log('test_tablet.js: ok (v2.9.8, 390/800/1024/1280)');
