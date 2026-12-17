'use strict';
/* Modell-Plattformen (MakerWorld, Printables, Thingiverse,
   MyMiniFactory, Cults3D, Thangs, GrabCAD): offizielle Seiten in
   einem eigenen Fenster mit dauerhafter Sitzung pro Plattform.
   Regelkonform: Anmeldung nur auf der offiziellen Seite (inkl.
   deren Login-Anbietern im Popup), keine Passwörter in DruckWerk,
   keine Login-/Bezahl-Schranken umgehen, kein Scraping. */
const path = require('path');

const PLATFORM_DOMAINS = {
  printables: ['printables.com', 'prusa3d.com'],
  makerworld: ['makerworld.com', 'bambulab.com'],
  thingiverse: ['thingiverse.com', 'makerbot.com'],
  myminifactory: ['myminifactory.com'],
  cults3d: ['cults3d.com'],
  thangs: ['thangs.com'],
  grabcad: ['grabcad.com']
};
/* Login-Anbieter, die die Plattformen selbst einbetten. Popups
   dorthin müssen in derselben Sitzung laufen, sonst bricht die
   Anmeldung ab (früher wurden Popups ins Hauptfenster gezwungen). */
const AUTH_DOMAINS = ['accounts.google.com', 'appleid.apple.com',
  'facebook.com', 'github.com', 'login.microsoftonline.com',
  'login.live.com', 'auth0.com', 'okta.com'];
const IMPORT_EXT = /\.(stl|3mf|gcode|bgcode|step|stp|obj|amf|zip)$/i;

function platformPartition(platform) {
  if (!PLATFORM_DOMAINS[platform]) throw new Error('Unbekannte Plattform.');
  return 'persist:druckwerk-platform-' + platform;
}
function hostMatches(host, domains) {
  return domains.some(d => host === d || host.endsWith('.' + d));
}
function platformUrlAllowed(platform, url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return false;
    return hostMatches(u.hostname.toLowerCase(),
      PLATFORM_DOMAINS[platform] || []);
  } catch { return false; }
}
/* Popup-Ziele: Plattform selbst oder deren Login-Anbieter. */
function platformPopupAllowed(platform, url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return hostMatches(host, PLATFORM_DOMAINS[platform] || []) ||
      hostMatches(host, AUTH_DOMAINS);
  } catch { return false; }
}
/* Navigation im Plattform-Fenster: https erlaubt (Login-Weiter-
   leitungen der Plattform), alles andere (http, file, javascript)
   wird gestoppt. */
function platformNavigationAllowed(url) {
  try { return new URL(String(url || '')).protocol === 'https:'; }
  catch { return false; }
}
/* Normaler Chrome-User-Agent ohne Electron-/App-Token: Viele
   Login-Seiten lehnen den Electron-Agent pauschal ab, obwohl die
   Anmeldung selbst normal über die offizielle Seite läuft. */
function chromeUserAgent(chromeVersion, platform) {
  const v = String(chromeVersion || '130.0.0.0');
  const os = platform === 'darwin'
    ? 'Macintosh; Intel Mac OS X 10_15_7'
    : platform === 'linux'
      ? 'X11; Linux x86_64'
      : 'Windows NT 10.0; Win64; x64';
  return 'Mozilla/5.0 (' + os + ') AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/' + v + ' Safari/537.36';
}
function downloadFileName(rawName) {
  let base = path.basename(String(rawName || 'modell.stl')
    .replace(/\\/g, '/'))
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
    .replace(/[. ]+$/, '');
  if (!base || /^\.+$/.test(base)) base = 'modell.stl';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(base))
    base = '_' + base;
  if (base.length > 180) {
    const ext = path.extname(base).slice(0, 12);
    base = base.slice(0, 180 - ext.length).replace(/[. ]+$/, '') + ext;
  }
  return base;
}
function isImportableDownload(name) {
  return IMPORT_EXT.test(String(name || ''));
}

module.exports = { PLATFORM_DOMAINS, AUTH_DOMAINS, platformPartition,
  platformUrlAllowed, platformPopupAllowed,
  platformNavigationAllowed, chromeUserAgent, downloadFileName,
  isImportableDownload };
