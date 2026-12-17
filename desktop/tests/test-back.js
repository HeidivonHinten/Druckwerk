'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const root = path.join(__dirname, '..');
const isDesktop = fs.existsSync(path.join(root, 'src/renderer/app.js'));
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const ui = read(isDesktop ? 'src/renderer/ui-state.js' : 'assets/www/ui-state.js');
const app = read(isDesktop ? 'src/renderer/app.js' : 'assets/www/app.js');

assert.ok(ui.includes('__dwHandleBack') && ui.includes('backStack') &&
  ui.includes('closeTopDialog') && ui.includes('confirm-modal') &&
  ui.includes('dw-select-overlay') || ui.includes('openSheet'),
  'Zurück: Blatt/Dialog vor Verlauf');
assert.ok(ui.includes("e.key === 'Escape'") &&
  ui.includes('__dwHandleBack()'), 'Escape nutzt Zurück-Logik');
if (isDesktop) {
  assert.ok(app.includes('dwViewStack') && app.includes("'dw-back'") &&
    app.includes("e.altKey && e.key === 'ArrowLeft'"),
    'Desktop Ansicht-Verlauf + Alt+Links');
} else {
  const main = read('src/de/oskar/druckarchiv/MainActivity.java');
  assert.ok(main.includes('__dwHandleBack') &&
    main.indexOf('__dwHandleBack') < main.indexOf('__drawerOpen'),
    'Android fragt zuerst JS-Zurück (Blatt/Dialog/Menü/Verlauf)');
}

/* Funktions-Test mit kleiner DOM-Attrappe */
const listeners = {};
const dialogs = {};
const documentStub = {
  readyState: 'complete',
  body: { classList: { add() {}, remove() {}, toggle() {} }, dataset: {} },
  documentElement: { style: { setProperty() {} } },
  addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
  getElementById(id) { return dialogs[id] || null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  createElement() { return { style: {}, classList: { add() {} },
    setAttribute() {}, querySelector() { return null; },
    querySelectorAll() { return []; } }; }
};
class CustomEventStub {
  constructor(type, opts) { this.type = type; this.cancelable = !!(opts && opts.cancelable); }
}
const sandbox = {
  console, setTimeout, clearTimeout, CustomEvent: CustomEventStub,
  document: documentStub,
  localStorage: { getItem: () => '{}', setItem() {} },
  location: { hash: '#/einstellungen' },
  history: { replaceState() {}, back() {} },
  CSS: { escape: s => s },
  Event: class { constructor(type) { this.type = type; } }
};
sandbox.window = sandbox;
sandbox.addEventListener = (type, fn) => { (listeners[type] ||= []).push(fn); };
sandbox.dispatchEvent = ev => {
  let prevented = false;
  ev.preventDefault = () => { prevented = true; };
  (listeners[ev.type] || []).forEach(fn => fn(ev));
  return !prevented;
};
vm.createContext(sandbox);
vm.runInContext(ui, sandbox);

/* Wiederhergestellte Ansicht: Zurück geht zur Startseite, nicht raus */
assert.deepStrictEqual([...sandbox.__dwBackStack()], ['#/', '#/einstellungen']);
assert.strictEqual(sandbox.__dwHandleBack(), true);
assert.strictEqual(sandbox.location.hash, '#/');
assert.strictEqual(sandbox.__dwHandleBack(), false,
  'Erst auf Startseite darf App verlassen werden');

/* Verlauf: Bibliothek -> Modell -> zurück -> zurück -> Start */
function go(hash) {
  sandbox.location.hash = hash;
  (listeners.hashchange || []).forEach(fn => fn());
}
go('#/bibliothek'); go('#/v/1');
assert.deepStrictEqual([...sandbox.__dwBackStack()],
  ['#/', '#/bibliothek', '#/v/1']);
assert.strictEqual(sandbox.__dwHandleBack(), true);
assert.strictEqual(sandbox.location.hash, '#/bibliothek');

/* Offenes Seitenmenü schließt zuerst, Route bleibt */
let drawer = true;
sandbox.__drawerOpen = () => drawer;
sandbox.__closeDrawer = () => { drawer = false; return true; };
assert.strictEqual(sandbox.__dwHandleBack(), true);
assert.strictEqual(drawer, false);
assert.strictEqual(sandbox.location.hash, '#/bibliothek');

/* Offener Dialog schließt zuerst, Route bleibt */
let dialogClosed = false;
dialogs['confirm-modal'] = {
  hidden: false,
  getAttribute: () => null,
  querySelector: sel => sel.includes('#confirm-no')
    ? { click() { dialogClosed = true; delete dialogs['confirm-modal']; } }
    : null
};
assert.strictEqual(sandbox.__dwHandleBack(), true);
assert.strictEqual(dialogClosed, true);
assert.strictEqual(sandbox.location.hash, '#/bibliothek');

assert.strictEqual(sandbox.__dwHandleBack(), true);
assert.strictEqual(sandbox.location.hash, '#/');
assert.strictEqual(sandbox.__dwHandleBack(), false);
const slicerSrc = read(isDesktop ? 'src/renderer/shared/slicer.js' : 'assets/www/slicer.js');
assert.ok(!slicerSrc.includes('history.pushState') &&
  !slicerSrc.includes('try { history.back'),
  'Auswahl ohne History-Crash');
assert.ok(ui.includes("select.closest('.slice-form')"),
  'Nur ein Auswahl-System im Slicer (kein Doppel-Blatt)');
if (!isDesktop) {
  for (const x of ['basic-model','basic-printer','basic-material',
      'basic-quality','basic-walls','basic-infill','basic-support',
      'basic-brim','f-quality','f-walls','f-infill','do-slice',
      'slice-result','__dwAutoSliceRoute'])
    assert.ok(app.includes(x), 'Früher Slicer: ' + x);
}
console.log('Zurück-Navigation ok: Dialog/Menü, Verlauf, Start erst zuletzt');
