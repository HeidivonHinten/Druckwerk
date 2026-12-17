'use strict';
/* Regressionen Audit 2.10.15: Kontrast Dunkel, Async-Races,
   Timer-Leaks/Hintergrund-Polls, Fetch-Zeitlimits, Sicherung
   ohne Secrets, Version + unveraenderte Navigation. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

/* Version ueberall gleich */
assert.ok(read('AndroidManifest.xml').includes('versionCode="57"'));
assert.ok(read('AndroidManifest.xml').includes('versionName="2.10.16"'));
assert.ok(read('assets/www/index.html').includes('Version 2.10.16'));
assert.ok(read('build.sh').includes('DruckWerk-2.10.16.apk'));

/* Navigation unveraendert, Testdrucke unten im Slicen-Panel */
const index = read('assets/www/index.html');
const order = ['Start', 'Bibliothek', 'Slicen', 'Modell erstellen',
  'Modell suchen', 'Server', 'Drucker', 'Mehr']
  .map(x => index.indexOf('drawer-label">' + x + '<'));
assert.ok(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])),
  'Menue-Reihenfolge unveraendert');
const slicenPanel = index.slice(index.indexOf('drawer-panel-slicen'),
  index.indexOf('drawer-panel-teile'));
assert.ok(slicenPanel.lastIndexOf('Testdrucke') >
  slicenPanel.indexOf('G-Code'), 'Testdrucke Slicen ganz unten');

/* Kontrast: kein Weiss auf #e8710a (3,09:1) mehr, Akzent+On-Accent */
const css = read('assets/www/style.css');
assert.ok(!css.includes('#e8710a'), 'kein #e8710a mit Weiss');
assert.ok(!/background: var\(--accent\); color: #fff/.test(css));
function lum(hex) {
  const c = hex.replace('#', '');
  const v = [0, 2, 4].map(i => parseInt(c.substr(i, 2), 16) / 255)
    .map(x => x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4));
  return .2126 * v[0] + .7152 * v[1] + .0722 * v[2];
}
const ratio = (a, b) =>
  (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
assert.ok(ratio('#111111', '#ff8a1e') >= 4.5, 'Dunkel On-Accent');
assert.ok(ratio('#fff8ec', '#a85b21') >= 4.5, 'Original On-Accent');
assert.ok(css.includes('--bg-a:#000000'), 'Dunkel echtes Schwarz');

/* Sicherung: camelCase-PIN + Token in Links fliegen raus,
   harmlose Slicer-Keys (wiping/stamping) bleiben */
const lib = require(path.join(root, 'assets/www/library.js'));
const clean = lib.sanitizeSecrets({
  serverPin: '1234', syncPin: '5678', haToken: 'geheim',
  wiping_volumes_extruders: ['1'], filament_stamping_distance: '2',
  findLinks: [{ name: 'x', url: 'https://e.de/m?token=abc123&ok=1' },
    { name: 'y', url: 'https://user:pw@e.de/m' }],
  note: 'Bearer abcdef'
});
assert.strictEqual(clean.serverPin, undefined);
assert.strictEqual(clean.syncPin, undefined);
assert.strictEqual(clean.haToken, undefined);
assert.deepStrictEqual(clean.wiping_volumes_extruders, ['1']);
assert.strictEqual(clean.filament_stamping_distance, '2');
assert.ok(!JSON.stringify(clean).includes('abc123'));
assert.ok(!JSON.stringify(clean).includes('user:pw'));
assert.ok(!JSON.stringify(clean).includes('abcdef'));
assert.ok(clean.findLinks[0].url.includes('ok=1'));

/* Async-Races / Leaks / Zeitlimits (Quelltext-Waechter) */
const app = read('assets/www/app.js');
assert.ok(app.includes('if (!infoEl || !glEl) return;'),
  'Viewer schreibt nicht nach Wegnavigieren');
assert.ok(app.includes("if (!$('do-slice') || !$('slice-result')) return;"),
  'Platten-Slice startet nicht nach Wegnavigieren');
assert.ok(app.includes("'$1=[entfernt]'"), 'Fehlerbericht scrubbt Werte');
const library = read('assets/www/library.js');
assert.ok(library.includes('if (!infoEl || !glEl) return;'));
const plate = read('assets/www/plate.js');
assert.ok(plate.includes("window.removeEventListener('resize', onResize)"),
  'G-Code-Vorschau Resize-Leak');
const ui = read('assets/www/ui-state.js');
assert.ok(ui.includes('delete copy.__restoreScroll'),
  'Restore-Scroll wird nicht persistiert');
assert.ok(ui.includes('!select.parentNode'), 'Enhance ohne Parent sicher');
assert.ok(ui.includes('try { enhanceAll(r); } catch (e) {}'));
const easy = read('assets/www/easy.js');
assert.ok(easy.includes('findSearchSeq') && easy.includes('AbortController'),
  'Printables-Suche Sequenz + Zeitlimit');
const server = read('assets/www/server.js');
assert.ok(server.includes('function srvWebFetch') &&
  server.includes('srvWebPrinterLoading'),
  'Server-Web Fetch-Zeitlimit + kein Doppel-Laden');
const ha = read('assets/www/ha.js');
assert.strictEqual((ha.match(/document\.hidden/g) || []).length >= 3, true,
  'HA-Timer pausieren im Hintergrund');
assert.ok(read('assets/www/printers.js').includes('document.hidden'),
  'LAN-Timer pausiert im Hintergrund');

/* Anycubic-only in der Oberflaeche */
for (const gone of ['Bambu', 'Creality', 'Elegoo', 'Moonraker',
    'OctoPrint', 'PrusaLink']) {
  assert.ok(!index.includes(gone), gone + ' nicht im Menue');
}
console.log('test_audit_2_10_13.js: ok (Version, Kontrast, ' +
  'Sicherung, Races, Timer, Zeitlimits, Navigation)');
