'use strict';
/* 1.8.15 Regression: keine Checkliste mehr. Datei hochgeladen +
   alles bestätigt, trotzdem „Checkliste offen“ – Ursache waren
   viele Reset-Stellen (Auswahl/Assistent/Zuordnung) und ein
   Bestätigungs-Stand nur im DOM (Rerender = Haken weg).
   Jetzt: EINE Bestätigung, Stand in haWizard, Knopf
   „Druck starten“, kein Checkliste-Dialog, keine Diagnose-Pflicht.
   Keine Secrets, kein echter Drucker/HA. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const haTest = require('../src/lib/ha-testprint');

const CONF = 'Bett frei, richtiger Drucker, Filament passt, ' +
  'ich beobachte die erste Schicht.';
assert.strictEqual(haTest.CONFIRMATION, CONF);
assert.strictEqual(haTest.CHECKLIST, undefined,
  'keine Checklisten-Definition mehr');

/* Hochgeladen + eine Bestätigung = Start erlaubt, ganz ohne
   checklist-Feld (beide Startwege). */
assert.deepStrictEqual(haTest.validateStart({
  connected: true, uploaded: true, confirmed: true,
  startEntity: 'button.start' }), []);
assert.deepStrictEqual(haTest.validateServiceStart({
  connected: true, file: 'x.gcode', confirmed: true,
  printerKey: 'kobra-s1', service: { domain: 'a', name: 'b' } }), []);

/* Fehlt die Bestätigung: konkrete Punkte statt generischem
   „Checkliste offen“. */
for (const errs of [
  haTest.validateStart({ connected: true, uploaded: true,
    confirmed: false, startEntity: 'button.start' }),
  haTest.validateServiceStart({ connected: true, file: 'x.gcode',
    confirmed: false, printerKey: 'kobra-s1',
    service: { domain: 'a', name: 'b' } })]) {
  assert.ok(errs.some(e => e.includes(CONF)),
    'Meldung nennt Bett/Drucker/Filament/erste Schicht');
  assert.ok(!errs.some(e => /Checkliste/.test(e)),
    'kein Checkliste-offen-Dialog');
}

const app = read('src/renderer/app.js');
const main = read('src/main.js');
for (const src of [app, main]) {
  assert.ok(!src.includes('Checkliste offen'));
  assert.ok(!src.includes('data-ha-check'));
  assert.ok(!src.includes('ha-checklist'));
  assert.ok(!src.includes('checklist:'));
}
/* Genau eine Bestätigungs-Box im Drucken-Bereich + ein Knopf. */
assert.strictEqual((app.match(/id="ha-confirm"/g) || []).length, 1);
assert.ok(app.includes('<b>' + CONF + '</b>'));
assert.ok(app.includes('id="ha-start" disabled>Druck starten</button>'));
/* Stand persistent: in haWizard, beim Rerender als checked
   gerendert, onchange speichert, updateHaStart synchronisiert
   den sichtbaren Haken. */
assert.ok(app.includes('confirmed: false, uploaded: null'));
assert.ok(app.includes(
  "id=\"ha-confirm\" ${haWizard.confirmed ? 'checked' : ''}"));
assert.ok(app.includes('haWizard.confirmed = e.target.checked'));
assert.ok(app.includes('if (confEl) confEl.checked = !!haWizard.confirmed;'));
assert.ok(app.includes('confirmed: haWizard.confirmed'));
/* Upload löscht die Bestätigung nicht: Upload-Handler rufen
   updateHaStart, aber kein haSetConfirmed(false) dazwischen. */
const upStart = app.indexOf("$('#ha-upload-service').onclick");
const upEnd = app.indexOf('const HA_WATCHDOG_MS', upStart);
assert.ok(upStart > 0 && upEnd > upStart);
const uploadBlock = app.slice(upStart, upEnd);
assert.ok(uploadBlock.includes('updateHaStart();'));
assert.ok(!uploadBlock.includes('haSetConfirmed(false)'),
  'Bestätigung überlebt den Upload');
/* Auswahl/Assistent/Zuordnung/Startweg löschen sie auch nicht
   mehr: haSetConfirmed(false) nur bei Drucker-/Dateiwechsel
   und nach erfolgreichem Start (wenige, gezielte Stellen). */
const resets = (app.match(/haSetConfirmed\(false\)/g) || []).length;
assert.ok(resets >= 4 && resets <= 8,
  'nur gezielte Resets, keine Blockade-Resets: ' + resets);
assert.ok(app.includes('Kein zweiter Start mit alter Bestätigung'));
/* Fehlende Bestätigung im UI konkret benannt. */
assert.ok(app.includes('Bestätigung setzen: „Bett frei, richtiger '));

const pkg = JSON.parse(read('package.json'));
assert.strictEqual(pkg.version, '1.8.15');
assert.ok(pkg.scripts['pack:win'].includes('--app-version=1.8.15'));
assert.ok(read('src/renderer/index.html')
  .includes('DruckWerk Desktop 1.8.15'));

console.log('Bestätigung 1.8.15 OK: eine Bestätigung statt ' +
  'Checkliste, Haken bleibt bei Rerender/Upload, Druck starten');
