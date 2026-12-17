'use strict';
/* Echter Electron-Smoke: Zwischenablage -> Token-Feld per Strg+V,
   Umschalt+Einfg, Einfügen-Knopf und Menü-Rolle (webContents.paste,
   wie Rechtsklick > Einfügen). Start: npm run smoke:paste
   (headless: xvfb-run -a npx electron tests/smoke-paste.js --no-sandbox)
   Es wird nur ein Dummy-Text benutzt und nie ein Wert protokolliert. */
const { app, BrowserWindow, clipboard } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'druckwerk-smoke-')));
app.disableHardwareAcceleration();
require('../src/main.js');

const DUMMY = 'SMOKE-TOKEN-12345';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(name, ok) {
  console.log((ok ? 'OK  ' : 'FAIL') + ' ' + name);
  if (!ok) failures++;
}

app.whenReady().then(async () => {
  try {
    let win = null;
    for (let i = 0; i < 50 && !win; i++) {
      win = BrowserWindow.getAllWindows()[0] || null;
      if (!win) await sleep(200);
    }
    if (!win) throw new Error('Kein Fenster');
    const wc = win.webContents;
    const js = code => wc.executeJavaScript(code, true);
    const waitFor = async (code, what) => {
      for (let i = 0; i < 60; i++) {
        if (await js(code).catch(() => false)) return;
        await sleep(250);
      }
      throw new Error('Timeout: ' + what);
    };
    await waitFor(`!!document.querySelector('[data-view="drucker"]')`, 'Navigation');
    await sleep(800);
    await js(`(() => { const b = [...document.querySelectorAll('button')]
      .find(x => x.textContent.trim() === 'Überspringen');
      if (b) b.click(); })()`);
    await sleep(400);
    await js(`document.querySelector('[data-view="einstellungen"]').click()`);
    await waitFor(`!!document.getElementById('set-ha-token')`,
      'Token-Feld in Einstellungen → Diagnose');
    await js(`(() => { const d =
      document.getElementById('settings-diagnose');
      if (d && d.tagName === 'DETAILS') d.open = true; })()`);
    await sleep(300);
    check('Einfügen-Knopf am Token-Feld',
      await js(`!!document.querySelector('[data-paste-for="set-ha-token"]')`));

    const focusClear = () => js(`(() => { const el = document.getElementById('set-ha-token');
      el.focus(); el.value = ''; return document.activeElement === el; })()`);
    const valueIs = async () =>
      (await js(`document.getElementById('set-ha-token').value`)) === DUMMY;
    const key = (keyCode, modifiers) => {
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    };

    // 1) Strg+V
    clipboard.writeText(DUMMY);
    check('Token-Feld fokussiert', await focusClear());
    key('V', ['control']);
    await sleep(400);
    check('Strg+V fügt ein', await valueIs());

    // 2) Aus dem Passwortfeld darf nichts kopiert werden (Chromium-Regel)
    key('A', ['control']); await sleep(200);
    clipboard.writeText('LEER');
    key('C', ['control']); await sleep(400);
    check('Passwortfeld kopiert nichts', clipboard.readText() === 'LEER');

    // 3) Strg+A + Strg+C + Strg+X im Adressfeld (Textfeld)
    clipboard.writeText(DUMMY);
    await js(`(() => { const el = document.getElementById('set-ha-base');
      el.focus(); el.value = ''; })()`);
    key('V', ['control']); await sleep(400);
    check('Strg+V im Adressfeld',
      (await js(`document.getElementById('set-ha-base').value`)) === DUMMY);
    key('A', ['control']); await sleep(200);
    clipboard.writeText('LEER');
    key('C', ['control']); await sleep(400);
    check('Strg+A/Strg+C kopiert', clipboard.readText() === DUMMY);
    key('X', ['control']); await sleep(400);
    check('Strg+X schneidet aus',
      (await js(`document.getElementById('set-ha-base').value`)) === '');

    // 4) Umschalt+Einfg
    clipboard.writeText(DUMMY);
    await focusClear();
    key('Insert', ['shift']);
    await sleep(400);
    check('Umschalt+Einfg fügt ein', await valueIs());

    // 5) Einfügen-Knopf
    await focusClear();
    await js(`document.querySelector('[data-paste-for="set-ha-token"]').click()`);
    await sleep(400);
    check('Einfügen-Knopf fügt ein', await valueIs());

    // 6) Menü-Rolle wie Rechtsklick > Einfügen
    await focusClear();
    wc.paste();
    await sleep(400);
    check('Kontextmenü-Rolle Einfügen', await valueIs());

    // 7) Kein doppeltes Einfügen bei einem Strg+V
    await focusClear();
    key('V', ['control']);
    await sleep(400);
    check('Strg+V fügt genau einmal ein',
      (await js(`document.getElementById('set-ha-token').value.length`)) === DUMMY.length);
    // 8) Keine KI: Generator ohne Beschreibungsfeld, Sync + HA-Testdruck da
    await js(`document.querySelector('[data-view="generator"]').click()`);
    await waitFor(`document.body.textContent.includes('Teile-Generator')`, 'Generator');
    check('Generator ohne KI-Feld', await js(
      `!document.getElementById('ki-text') &&
       !document.body.textContent.includes('Beschreibe dein Teil')`));
    await js(`document.querySelector('[data-view="sync"]').click()`);
    await waitFor(`document.body.textContent.includes('Sync PC')`, 'Sync');
    check('Sync-Ansicht vorhanden', await js(
      `!!document.getElementById('sync-preview')`));
    await js(`document.querySelector('[data-view="drucker-test"]').click()`);
    await waitFor(`!!document.getElementById('ha-testdruck')`, 'HA-Testdruck');
    check('HA-Start gesperrt ohne Bestätigung', await js(
      `document.getElementById('ha-start').disabled === true`));
    // 9) PC-Server startet wirklich (Regression: fehlende KI-Funktion)
    const srv = await js(`window.druckwerk.serverStart('1234', true, 18770)
      .then(r => ({ ok: true, port: r.port, addrs: (r.addresses||[]).length }))
      .catch(e => ({ ok: false, error: e.message }))`);
    check('PC-Server startet mit PIN', srv.ok && srv.port === 18770);
    const info = await js(`window.druckwerk.serverInfo()`);
    check('Server-Info mit Adressen', info.running === true &&
      Array.isArray(info.addresses));
    await js(`window.druckwerk.serverStop()`);
  } catch (e) {
    console.error('SMOKE FEHLER:', e.message);
    failures++;
  }
  console.log(failures ? `SMOKE ROT (${failures})` : 'SMOKE GRÜN');
  app.exit(failures ? 1 : 0);
});
