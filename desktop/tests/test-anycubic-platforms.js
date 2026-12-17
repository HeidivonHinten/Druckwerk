'use strict';
/* 1.8.10: nur Anycubic, Plattform-Anmeldung/Sitzung repariert,
   Server PIN-Pflicht/privat/aus, Layout unverändert. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const platforms = require('../src/lib/platforms');
const { PcServer, isPrivateIp, hashPin } = require('../src/lib/server');
const { CATALOG } = require('../src/lib/original-slicers');
const syncLib = require('../src/lib/sync');

(async () => {
  // Version
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.version, '1.8.15');
  assert.ok(pkg.scripts['pack:win'].includes('--app-version=1.8.15'));
  assert.ok(read('src/renderer/index.html')
    .includes('DruckWerk Desktop 1.8.15'));

  // Nur Anycubic: keine fremden Drucker/Slicer/Verbindungen im Code
  const app = read('src/renderer/app.js');
  const index = read('src/renderer/index.html');
  const main = read('src/main.js');
  for (const gone of ['src/renderer/shared/printer-profiles.js',
    'src/lib/printer-link.js'])
    assert.ok(!fs.existsSync(path.join(root, gone)), gone + ' entfernt');
  assert.ok(!index.includes('printer-profiles.js'));
  for (const name of ['Bambu Studio', 'PrusaSlicer', 'Creality Print',
    'Elegoo Slicer', 'Qidi Studio', 'Snapmaker', 'UltiMaker Cura',
    'Moonraker', 'OctoPrint', 'PrusaLink'])
    assert.ok(!app.includes(name), 'app.js ohne ' + name);
  assert.deepStrictEqual(CATALOG.map(x => x.id),
    ['anycubic-next', 'orcaslicer'], 'Original-Slicer nur Anycubic + Orca');
  assert.ok(app.includes("const ANYCUBIC_PRINTERS") &&
    app.includes("'Kobra S1 Combo'") || app.includes('Kobra S1 Combo'));
  assert.ok(!syncLib.PROFILE_KEYS['eigene-drucker'],
    'keine eigenen/fremden Drucker per Sync');
  // Layout/Seitenleiste unverändert: Gruppenreihenfolge wie vorher
  const groups = [...app.matchAll(/\{ id:'(\w+)', icon:/g)].map(m => m[1]);
  assert.deepStrictEqual(groups,
    ['bibliothek', 'slicen', 'teile', 'modelle', 'server', 'drucker', 'mehr'],
    'Seitenleiste Reihenfolge unverändert');
  const slicen = app.slice(app.indexOf("id:'slicen'"),
    app.indexOf("id:'teile'"));
  assert.deepStrictEqual(
    [...slicen.matchAll(/\['(\w+)','([^']+)'\]/g)].map(m => m[1]),
    ['slicer', 'waehlen', 'original', 'gcode', 'testdrucke'],
    'Slicen-Menü + Testdrucke ganz unten');

  // Plattformen: persistente Partition pro Plattform, URLs, Popups
  for (const id of ['makerworld', 'printables', 'thingiverse',
    'myminifactory', 'cults3d', 'thangs', 'grabcad']) {
    assert.strictEqual(platforms.platformPartition(id),
      'persist:druckwerk-platform-' + id, id + ' persistente Sitzung');
    assert.ok(app.includes("id:'" + id + "'"), id + ' in Modelle suchen');
  }
  assert.throws(() => platforms.platformPartition('fremd'));
  assert.ok(platforms.platformUrlAllowed('makerworld',
    'https://makerworld.com/de/search/models?keyword=x'));
  assert.ok(platforms.platformUrlAllowed('makerworld',
    'https://bambulab.com/login'), 'MakerWorld-Konto-Domain erlaubt');
  assert.ok(!platforms.platformUrlAllowed('makerworld',
    'https://evil.example/login'), 'fremde Start-URL abgelehnt');
  assert.ok(!platforms.platformUrlAllowed('printables',
    'http://www.printables.com'), 'nur https');
  assert.ok(platforms.platformPopupAllowed('makerworld',
    'https://accounts.google.com/o/oauth2/auth'), 'Google-Login-Popup');
  assert.ok(platforms.platformPopupAllowed('thingiverse',
    'https://appleid.apple.com/auth/authorize'), 'Apple-Login-Popup');
  assert.ok(!platforms.platformPopupAllowed('thangs',
    'https://evil.example/phish'), 'fremdes Popup abgelehnt');
  assert.ok(platforms.platformNavigationAllowed('https://x.example/'));
  assert.ok(!platforms.platformNavigationAllowed('file:///etc/passwd'));
  assert.ok(!platforms.platformNavigationAllowed('javascript:alert(1)'));
  const ua = platforms.chromeUserAgent('130.0.0.0', 'win32');
  assert.ok(ua.includes('Chrome/130.0.0.0') && !/electron/i.test(ua),
    'Chrome-UA ohne Electron-Token');
  assert.strictEqual(platforms.downloadFileName('../../evil.stl'), 'evil.stl');
  assert.ok(platforms.isImportableDownload('teil.3mf'));
  assert.ok(!platforms.isImportableDownload('setup.exe'));
  // Main: Popup in gleicher Partition, Menü Zurück/Weiter/Abmelden,
  // Download einmalig registriert + Meldung an Hauptansicht
  for (const needle of ['platformPopupAllowed', "action: 'allow'",
    'overrideBrowserWindowOptions', 'platformPartition(platform)',
    "'Zurück'", "'Weiter'", "'Neu laden'",
    "'Abmelden / Sitzung löschen'", 'platformDownloadSessions',
    "mainWindow.webContents.send('platform:download'",
    'clearPlatformSession', 'platform:sessionInfo',
    'platform:openExternal', 'setPermissionRequestHandler'])
    assert.ok(main.includes(needle), 'main.js Plattform: ' + needle);
  const preload = read('src/preload.js');
  for (const needle of ['platformSessionInfo', 'platformOpenExternal',
    'onPlatformDownload'])
    assert.ok(preload.includes(needle), 'preload ' + needle);
  assert.ok(!preload.includes('printerTest'), 'kein fremder Verbindungstest');
  for (const needle of ['data-session-state', 'data-external',
    'Im Systembrowser öffnen', 'Abmelden / Sitzung löschen',
    'Kein Passwort wird', 'Kauf-/Login-Schranken werden nicht umgangen',
    'onPlatformDownload'])
    assert.ok(app.includes(needle), 'app.js Plattform: ' + needle);

  // Server: PIN-Pflicht, nur privat, Aus = Sitzungen weg
  assert.ok(isPrivateIp('192.168.43.1'), 'Android-Hotspot privat');
  assert.ok(isPrivateIp('172.20.10.1'), 'iPhone-Hotspot privat');
  assert.ok(!isPrivateIp('8.8.8.8'), 'Internet-IP nicht privat');
  const noPin = new PcServer(() => ({ allowUpload: false }));
  await assert.rejects(() => noPin.start(18771), /PIN/,
    'Server startet nie ohne PIN');
  const srv = new PcServer(() => ({ pinHash: hashPin('1234'),
    allowUpload: false, libraryRoot: root, favorites: [] }));
  await srv.start(18772);
  try {
    const login = await fetch('http://127.0.0.1:18772/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'pin=1234' });
    assert.ok(login.ok, 'PIN-Login geht');
    assert.ok((login.headers.get('set-cookie') || '')
      .includes('Max-Age='), 'Sitzungs-Cookie mit Laufzeit');
    assert.strictEqual(srv.sessionCount(), 1, 'eine Sitzung');
    const anon = await fetch('http://127.0.0.1:18772/api/bibliothek');
    assert.strictEqual(anon.status, 401, 'ohne PIN keine Bibliothek');
  } finally { await srv.stop(); }
  assert.strictEqual(srv.sessionCount(), 0,
    'Ausschalten beendet alle Sitzungen');
  assert.ok(app.includes('Eigene Cloud im privaten Netz') &&
    app.includes('angemeldete(s) Gerät(e)') &&
    app.includes('Hotspot: PC mit dem Handy-Hotspot verbinden'),
    'Server-Ansicht Adressen/Sitzungen/Hotspot');
  assert.ok(main.includes('sessions: pcServer ? pcServer.sessionCount()'),
    'Server-Info mit Sitzungen');

  console.log('Anycubic-only/Plattform-Sitzung/Server OK: ' +
    '3 Drucker, 7 Plattformen persistent, PIN-Pflicht, Layout gleich');
})().catch(e => { console.error('TEST FEHLER:', e); process.exit(1); });
