'use strict';
/* Testet die Parser gegen alle echten Modelldateien in den Assets. */
const fs = require('fs');
const path = require('path');
const { parseModel } = require('../assets/www/parser.js');

async function main() {
  const modelsDir = path.join(__dirname, '..', 'assets', 'models');
  let count = 0, failures = 0;
  for (const project of fs.readdirSync(modelsDir).sort()) {
    const dir = path.join(modelsDir, project);
    for (const name of fs.readdirSync(dir).sort()) {
      if (!/\.(stl|3mf)$/i.test(name)) continue;
      count++;
      try {
        const buf = fs.readFileSync(path.join(dir, name));
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        const geo = await parseModel(ab, name);
        const ok = geo.triangles > 0 &&
          geo.size.every(v => isFinite(v) && v > 0) &&
          geo.positions.length === geo.triangles * 9;
        console.log((ok ? 'OK  ' : 'FEHLER ') + name +
          ' | Dreiecke: ' + geo.triangles +
          ' | Maße mm: ' + geo.size.map(v => v.toFixed(1)).join(' x '));
        if (!ok) failures++;
      } catch (err) {
        failures++;
        console.log('FEHLER ' + name + ': ' + err.message);
      }
    }
  }
  // ASCII-STL synthetisch
  const ascii = 'solid test\n facet normal 0 0 1\n  outer loop\n' +
    '   vertex 0 0 0\n   vertex 10 0 0\n   vertex 0 10 0\n' +
    '  endloop\n endfacet\nendsolid test\n';
  const geo = await parseModel(new TextEncoder().encode(ascii).buffer, 'test.stl');
  console.log('ASCII-STL Dreiecke:', geo.triangles, '| Maße:', geo.size.join(' x '));
  if (geo.triangles !== 1) failures++;

  console.log('Getestet: ' + count + ' Dateien, Fehler: ' + failures);
  if (count !== 46 || failures) process.exit(1);
}
main();
