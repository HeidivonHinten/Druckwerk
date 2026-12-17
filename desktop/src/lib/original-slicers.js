'use strict';
/* Original-Slicer (nur Anycubic Slicer Next + Orca-Engine):
   aus DruckWerk heraus finden, öffnen
   und – nur von offizieller Quelle – die Installationsdatei laden.
   Keine stille Installation: Nutzer startet den Windows-Installer selbst.
   Keine fremden Quellen, keine Zugangsdaten. */
const fs = require('fs'), path = require('path'), https = require('https');
const { execFile, spawn } = require('child_process');

const OFFICIAL_DOMAINS = ['anycubic.com', 'orcaslicer.com', 'github.com'];

const CATALOG = [
  { id: 'anycubic-next', name: 'Anycubic Slicer Next', brand: 'Anycubic',
    note: 'Für Kobra S1, Kobra 3 V2 und ACE – des Nutzers Standard-Slicer.',
    exeNames: ['AnycubicSlicerNext.exe'],
    dirs: ['%ProgramFiles%\\AnycubicSlicerNext', '%ProgramFiles%\\Anycubic Slicer Next',
      '%ProgramFiles(x86)%\\AnycubicSlicerNext', '%LocalAppData%\\Programs\\AnycubicSlicerNext'],
    registry: /anycubic slicer next/i,
    downloadPage: 'https://www.anycubic.com', githubRepo: null },
  { id: 'orcaslicer', name: 'OrcaSlicer', brand: 'OrcaSlicer',
    note: 'Offene Orca-Engine für des Nutzers Anycubic-Drucker – nur von orcaslicer.com oder GitHub laden.',
    exeNames: ['orca-slicer.exe', 'OrcaSlicer.exe'],
    dirs: ['%ProgramFiles%\\OrcaSlicer', '%ProgramFiles(x86)%\\OrcaSlicer',
      '%LocalAppData%\\Programs\\OrcaSlicer'],
    registry: /^orcaslicer/i,
    downloadPage: 'https://www.orcaslicer.com',
    githubRepo: 'OrcaSlicer/OrcaSlicer' },
];

function expandEnv(p, env) {
  return String(p).replace(/%([^%]+)%/g, (m, k) => env[k] || env[k.toUpperCase()] || m);
}
function candidatePaths(slicer, env) {
  const out = [];
  for (const d of slicer.dirs) for (const exe of slicer.exeNames)
    out.push(expandEnv(d, env) + '\\' + exe);
  return out;
}
function versionFromPath(p) {
  const m = String(p).match(/(\d+\.\d+(?:\.\d+){0,2})/);
  return m ? m[1] : null;
}
/* Windows-Registry (Deinstallieren-Liste) parsen – testbar ohne Windows. */
function parseRegistryOutput(text) {
  const entries = [];
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) { if (cur) entries.push(cur); cur = {}; continue; }
    const m = line.match(/^\s+(\S+)\s+REG_\w+\s+(.*)$/);
    if (m && cur) cur[m[1]] = m[2].trim();
  }
  if (cur) entries.push(cur);
  return entries.filter(e => e.DisplayName);
}
function fetchRegistryEntries(execImpl) {
  const exec = execImpl || execFile;
  if (process.platform !== 'win32' && !execImpl) return Promise.resolve([]);
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'];
  return Promise.all(keys.map(k => new Promise(resolve => {
    try {
      exec('reg', ['query', k, '/s'], { timeout: 15000, maxBuffer: 32 * 1024 * 1024 },
        (err, stdout) => resolve(err ? [] : parseRegistryOutput(stdout)));
    } catch { resolve([]); }
  }))).then(lists => lists.flat());
}
/* Erkennung mit injizierbaren Mocks (Tests ohne Windows). */
function detectSlicers(opts = {}) {
  const env = opts.env || process.env;
  const exists = opts.exists || (p => { try { return fs.existsSync(p); } catch { return false; } });
  const registry = opts.registryEntries || [];
  const custom = opts.customPaths || {};
  return CATALOG.map(s => {
    let found = null, source = null, version = null;
    if (custom[s.id] && exists(custom[s.id])) {
      found = custom[s.id]; source = 'manuell';
    } else {
      for (const p of candidatePaths(s, env)) {
        if (!p.includes('%') && exists(p)) { found = p; source = 'Installationsordner'; break; }
      }
    }
    const reg = registry.find(e => s.registry.test(e.DisplayName || ''));
    if (reg) {
      version = reg.DisplayVersion || version;
      if (!found && reg.InstallLocation) {
        for (const exe of s.exeNames) {
          const p = String(reg.InstallLocation).replace(/[\\/]+$/, '') + '\\' + exe;
          if (exists(p)) { found = p; source = 'Registry'; break; }
        }
      }
      if (!found && reg.DisplayIcon) {
        const p = String(reg.DisplayIcon).split(',')[0].replace(/^"|"$/g, '');
        if (/\.exe$/i.test(p) && exists(p)) { found = p; source = 'Registry'; }
      }
    }
    if (!version && found) version = versionFromPath(found);
    return { id: s.id, name: s.name, brand: s.brand, note: s.note,
      downloadPage: s.downloadPage, githubRepo: s.githubRepo,
      installed: !!found, path: found, source, version,
      customPath: custom[s.id] || null };
  });
}
function isOfficialUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return OFFICIAL_DOMAINS.some(d => u.hostname === d || u.hostname.endsWith('.' + d));
  } catch { return false; }
}
function pickWindowsAsset(assets) {
  const list = (assets || []).filter(a => a && a.name && a.browser_download_url);
  const bad = /(arm|aarch|mac|darwin|linux|appimage|dmg|source|\.zip$|\.tar)/i;
  const good = list.filter(a => /\.(exe|msi)$/i.test(a.name) && !bad.test(a.name));
  const score = a => (/win|windows|x64|64/i.test(a.name) ? 2 : 0) +
    (/setup|installer|install/i.test(a.name) ? 1 : 0);
  return good.sort((a, b) => score(b) - score(a))[0] || null;
}
function httpsGetJson(url, fetchImpl) {
  if (fetchImpl) return fetchImpl(url).then(r => r.json ? r.json() : r);
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'DruckWerk-Desktop',
      Accept: 'application/vnd.github+json' } }, res => {
      if (res.statusCode !== 200) { res.resume();
        return reject(new Error('Offizielle Quelle antwortet mit HTTP ' +
          res.statusCode + '.')); }
      let data = '', size = 0;
      res.on('data', c => { size += c.length;
        if (size > 4 * 1024 * 1024) { req.destroy();
          reject(new Error('Antwort der offiziellen Quelle zu groß.')); }
        else data += c; });
      res.on('error', reject);
      res.on('end', () => { try { resolve(JSON.parse(data)); }
        catch { reject(new Error('Antwort der offiziellen Quelle nicht lesbar.')); } });
    });
    req.setTimeout(20000, () => req.destroy(
      new Error('Offizielle Quelle antwortet nicht (Zeitüberschreitung).')));
    req.on('error', reject);
  });
}
function httpsDownload(url, dest, fetchImpl, redirects = 0) {
  if (fetchImpl) return fetchImpl(url).then(async r => {
    const buf = Buffer.isBuffer(r) ? r : Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(dest, buf); return dest;
  });
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'DruckWerk-Desktop' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects > 5) return reject(new Error('Zu viele Weiterleitungen beim Download.'));
        const next = res.headers.location;
        const host = new URL(next).hostname;
        if (!(host === 'github.com' || host.endsWith('.githubusercontent.com') ||
              isOfficialUrl(next)))
          return reject(new Error('Download-Weiterleitung auf fremde Quelle abgelehnt.'));
        return resolve(httpsDownload(next, dest, null, redirects + 1));
      }
      if (res.statusCode !== 200) { res.resume();
        return reject(new Error('Download fehlgeschlagen (HTTP ' + res.statusCode + ').')); }
      /* Erst in Temp-Datei, dann umbenennen: keine halbe
         Installationsdatei bei Abbruch. */
      const tmp = dest + '.druckwerk-tmp';
      const out = fs.createWriteStream(tmp);
      let size = 0, failed = false;
      const fail = e => { if (failed) return; failed = true;
        try { out.destroy(); } catch {}
        try { fs.unlinkSync(tmp); } catch {}
        reject(e); };
      res.on('data', c => { size += c.length;
        if (size > 1024 * 1024 * 1024)
          fail(new Error('Download zu groß – abgebrochen.')); });
      res.on('error', fail);
      res.pipe(out);
      out.on('finish', () => out.close(() => {
        if (failed) return;
        try { fs.renameSync(tmp, dest); resolve(dest); }
        catch (e) { fail(e); } }));
      out.on('error', fail);
    });
    req.setTimeout(120000, () => req.destroy(
      new Error('Download hängt (Zeitüberschreitung) – abgebrochen.')));
    req.on('error', reject);
  });
}
/* Installationsdatei nur von offizieller Quelle laden. Ohne offizielles
   GitHub-Release wird ehrlich die Herstellerseite zurückgegeben, statt
   eine Datei von fremder Quelle zu holen. Gestartet wird nichts. */
async function downloadInstaller(id, destDir, opts = {}) {
  const s = CATALOG.find(x => x.id === id);
  if (!s) throw new Error('Unbekannter Slicer.');
  if (!isOfficialUrl(s.downloadPage)) throw new Error('Download-Seite ist keine offizielle Quelle.');
  if (!s.githubRepo) return { kind: 'page', url: s.downloadPage, name: s.name };
  const rel = await httpsGetJson(
    `https://api.github.com/repos/${s.githubRepo}/releases/latest`, opts.fetchImpl);
  const asset = pickWindowsAsset(rel && rel.assets);
  if (!asset) return { kind: 'page', url: s.downloadPage, name: s.name };
  const url = asset.browser_download_url;
  if (!isOfficialUrl(url) || !url.includes(`/${s.githubRepo}/`))
    throw new Error('Installationsdatei stammt nicht aus dem offiziellen Projekt – abgelehnt.');
  fs.mkdirSync(destDir, { recursive: true });
  const safeName = path.basename(asset.name).replace(/[^\w.\- ]/g, '_');
  const dest = path.join(destDir, safeName);
  await httpsDownload(url, dest, opts.fetchImpl);
  return { kind: 'file', path: dest, name: s.name, version: rel.tag_name || null };
}
function openSlicer(exePath, file, spawnImpl) {
  if (!exePath) throw new Error('Slicer nicht gefunden – bitte installieren oder Pfad wählen.');
  const spawnFn = spawnImpl || spawn;
  const args = file ? [file] : [];
  const child = spawnFn(exePath, args, { detached: true, stdio: 'ignore' });
  /* Fehlende EXE darf den Hauptprozess nicht reißen. */
  if (child && child.on) child.on('error', () => {});
  if (child && child.unref) child.unref();
  return { exe: exePath, file: file || null };
}
module.exports = { CATALOG, OFFICIAL_DOMAINS, candidatePaths, expandEnv,
  parseRegistryOutput, fetchRegistryEntries, detectSlicers, isOfficialUrl,
  pickWindowsAsset, downloadInstaller, openSlicer, versionFromPath };
