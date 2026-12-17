'use strict';
// Minimaler STL-Parser (binär + ASCII) und Mesh-Helfer, ohne Abhängigkeiten.
function parseStl(buf) {
  const tris = [];
  if (buf.length >= 84) {
    const count = buf.readUInt32LE(80);
    if (84 + count * 50 === buf.length && count > 0 && count < 5000000) {
      for (let i = 0; i < count; i++) {
        const o = 84 + i * 50, t = [];
        for (let v = 0; v < 3; v++)
          t.push([buf.readFloatLE(o+12+v*12), buf.readFloatLE(o+16+v*12), buf.readFloatLE(o+20+v*12)]);
        tris.push(t);
      }
      return tris;
    }
  }
  const text = buf.toString('utf8');
  const re = /vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g;
  let m, cur = [];
  while ((m = re.exec(text))) {
    cur.push([+m[1], +m[2], +m[3]]);
    if (cur.length === 3) { tris.push(cur); cur = []; }
    if (tris.length > 500000) break;
  }
  return tris;
}
function bounds(tris) {
  const min = [1e9,1e9,1e9], max = [-1e9,-1e9,-1e9];
  let seen = false;
  for (const t of tris) for (const v of t) {
    if (!v.every(Number.isFinite)) continue;
    seen = true;
    for (let i=0;i<3;i++) {
      if (v[i]<min[i]) min[i]=v[i]; if (v[i]>max[i]) max[i]=v[i];
    }
  }
  if (!seen) return { min: [0,0,0], max: [0,0,0], size: [0,0,0] };
  return { min, max, size: max.map((v,i)=>+(v-min[i]).toFixed(2)) };
}
function volume(tris) {
  let v = 0;
  for (const [a,b,c] of tris)
    v += (a[0]*(b[1]*c[2]-c[1]*b[2]) - a[1]*(b[0]*c[2]-c[0]*b[2]) + a[2]*(b[0]*c[1]-c[0]*b[1])) / 6;
  return Math.abs(v);
}
function writeStl(tris, name) {
  let out = 'solid ' + (name || 'DruckWerk') + '\n';
  for (const t of tris) {
    const [a,b,c] = t;
    const u = b.map((v,i)=>v-a[i]), w = c.map((v,i)=>v-a[i]);
    let n = [u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]];
    const l = Math.hypot(...n) || 1; n = n.map(v=>v/l);
    out += ` facet normal ${n.join(' ')}\n  outer loop\n`;
    for (const v of t) out += `   vertex ${v.map(x=>+x.toFixed(4)).join(' ')}\n`;
    out += '  endloop\n endfacet\n';
  }
  return out + 'endsolid ' + (name || 'DruckWerk') + '\n';
}
// 3MF-Vorschaubild: minimaler ZIP-Leser (Stored/Deflate via zlib).
const zlib = require('zlib');
function zipEntry(buf, wanted) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 22) return null;
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0 && i > buf.length - 70000; i--)
      if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return null;
    let off = buf.readUInt32LE(eocd + 16);
    const total = buf.readUInt16LE(eocd + 10);
    for (let i = 0; i < total; i++) {
      if (off + 46 > buf.length ||
          buf.readUInt32LE(off) !== 0x02014b50) break;
      const method = buf.readUInt16LE(off + 10);
      const csize = buf.readUInt32LE(off + 20);
      const usize = buf.readUInt32LE(off + 24);
      const nlen = buf.readUInt16LE(off + 28),
        elen = buf.readUInt16LE(off + 30),
        clen = buf.readUInt16LE(off + 32);
      if (off + 46 + nlen > buf.length) break;
      const name = buf.toString('utf8', off + 46, off + 46 + nlen);
      const lho = buf.readUInt32LE(off + 42);
      if (wanted.test(name)) {
        /* Vorschaubild begrenzen: keine Zip-Bombe in den Speicher. */
        if (usize > 16 * 1024 * 1024 || csize > 16 * 1024 * 1024)
          return null;
        if (lho + 30 > buf.length ||
            buf.readUInt32LE(lho) !== 0x04034b50) return null;
        const ln = buf.readUInt16LE(lho + 26),
          le = buf.readUInt16LE(lho + 28);
        const start = lho + 30 + ln + le;
        if (start < 0 || start + csize > buf.length) return null;
        const data = buf.subarray(start, start + csize);
        try {
          const out = method === 8
            ? zlib.inflateRawSync(data,
                { maxOutputLength: 16 * 1024 * 1024 })
            : Buffer.from(data);
          return out.length > 16 * 1024 * 1024 ? null : out;
        } catch { return null; }
      }
      off += 46 + nlen + elen + clen;
    }
  } catch { return null; }
  return null;
}
module.exports = { parseStl, bounds, volume, writeStl, zipEntry };
/* Vorschau ohne Speicher-Hänger: Binär-STL wird im Stride gelesen
   (max. maxTris Dreiecke für die Anzeige), Maße/Volumen trotzdem
   über alle Dreiecke gerechnet, ohne sie alle zu speichern. */
function parseStlPreview(buf, maxTris = 4000) {
  if (buf.length >= 84) {
    const count = buf.readUInt32LE(80);
    if (84 + count * 50 === buf.length && count > 0 && count < 20000000) {
      const step = Math.max(1, Math.ceil(count / maxTris));
      const preview = [];
      const min = [1e9,1e9,1e9], max = [-1e9,-1e9,-1e9];
      let vol = 0;
      for (let i = 0; i < count; i++) {
        const o = 84 + i * 50, t = [];
        for (let v = 0; v < 3; v++) {
          const p = [buf.readFloatLE(o+12+v*12),
            buf.readFloatLE(o+16+v*12), buf.readFloatLE(o+20+v*12)];
          t.push(p);
          for (let a = 0; a < 3; a++) {
            if (p[a] < min[a]) min[a] = p[a];
            if (p[a] > max[a]) max[a] = p[a];
          }
        }
        const [a,b,c] = t;
        vol += (a[0]*(b[1]*c[2]-c[1]*b[2]) - a[1]*(b[0]*c[2]-c[0]*b[2]) +
          a[2]*(b[0]*c[1]-c[0]*b[1])) / 6;
        if (i % step === 0 && preview.length < maxTris) preview.push(t);
      }
      return { triangles: count, preview,
        bounds: { min, max, size: max.map((v,i)=>+(v-min[i]).toFixed(2)) },
        volumeCm3: +(Math.abs(vol) / 1000).toFixed(2) };
    }
  }
  const tris = parseStl(buf);
  const step = Math.max(1, Math.ceil(tris.length / maxTris));
  return { triangles: tris.length,
    preview: tris.filter((_, i) => i % step === 0).slice(0, maxTris),
    bounds: bounds(tris), volumeCm3: +(volume(tris) / 1000).toFixed(2) };
}
module.exports.parseStlPreview = parseStlPreview;
