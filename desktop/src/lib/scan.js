'use strict';
const fs = require('fs'), path = require('path');
const TYPES = { '.stl':'STL', '.3mf':'3MF', '.gcode':'G-Code', '.bgcode':'G-Code',
  '.step':'CAD', '.stp':'CAD', '.f3d':'CAD', '.scad':'CAD', '.obj':'CAD', '.amf':'CAD' };
function scanLibrary(root, maxFiles = 20000) {
  const files = [], folders = new Map();
  const visitedDirs = new Set();
  const walk = (dir, rel) => {
    try {
      const real = fs.realpathSync(dir);
      if (visitedDirs.has(real)) return; /* Junction-/Link-Schleife */
      visitedDirs.add(real);
    } catch { return; }
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files.length >= maxFiles) return;
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = path.join(dir, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { walk(full, r); continue; }
      if (!e.isFile() && !e.isSymbolicLink()) continue;
      if (e.isSymbolicLink()) {
        let st0; try { st0 = fs.statSync(full); } catch { continue; }
        if (st0.isDirectory()) { walk(full, r); continue; }
        if (!st0.isFile()) continue;
      }
      const ext = path.extname(e.name).toLowerCase();
      let st; try { st = fs.statSync(full); } catch { continue; }
      const folder = rel || '';
      files.push({ name: e.name, rel: r, folder, ext, type: TYPES[ext] || 'Sonstige',
        size: st.size, mtime: st.mtimeMs });
      if (!folders.has(folder)) folders.set(folder, { name: folder || '(Hauptordner)', count: 0, size: 0 });
      const f = folders.get(folder); f.count++; f.size += st.size;
    }
  };
  walk(root, '');
  const counts = { total: files.length, STL: 0, '3MF': 0, 'G-Code': 0, CAD: 0, Sonstige: 0 };
  for (const f of files) counts[f.type]++;
  return { root, files, folders: [...folders.values()].sort((a,b)=>a.name.localeCompare(b.name)), counts };
}
module.exports = { scanLibrary, TYPES };
/* Async-Scan: gibt dem Hauptprozess regelmäßig Luft, damit große
   Bibliotheken (10k+ Dateien) Fenster/Server nicht einfrieren. */
async function scanLibraryAsync(root, maxFiles = 20000) {
  const files = [], folders = new Map();
  const visitedDirs = new Set();
  let seen = 0;
  const walk = async (dir, rel) => {
    try {
      const real = await fs.promises.realpath(dir);
      if (visitedDirs.has(real)) return;
      visitedDirs.add(real);
    } catch { return; }
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch { return; }
    for (const e of entries) {
      if (files.length >= maxFiles) return;
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = path.join(dir, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { await walk(full, r); continue; }
      if (!e.isFile() && !e.isSymbolicLink()) continue;
      if (e.isSymbolicLink()) {
        let st0; try { st0 = await fs.promises.stat(full); }
        catch { continue; }
        if (st0.isDirectory()) { await walk(full, r); continue; }
        if (!st0.isFile()) continue;
      }
      let st; try { st = await fs.promises.stat(full); } catch { continue; }
      const folder = rel || '';
      files.push({ name: e.name, rel: r, folder,
        ext: path.extname(e.name).toLowerCase(),
        type: TYPES[path.extname(e.name).toLowerCase()] || 'Sonstige',
        size: st.size, mtime: st.mtimeMs });
      if (!folders.has(folder)) folders.set(folder, { name: folder || '(Hauptordner)', count: 0, size: 0 });
      const f = folders.get(folder); f.count++; f.size += st.size;
      if (++seen % 400 === 0) await new Promise(r2 => setImmediate(r2));
    }
  };
  await walk(root, '');
  const counts = { total: files.length, STL: 0, '3MF': 0, 'G-Code': 0, CAD: 0, Sonstige: 0 };
  for (const f of files) counts[f.type]++;
  return { root, files, folders: [...folders.values()].sort((a,b)=>a.name.localeCompare(b.name)), counts };
}
module.exports.scanLibraryAsync = scanLibraryAsync;
