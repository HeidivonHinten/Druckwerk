'use strict';
/* Parser für STL (binär + ASCII) und 3MF (ZIP + XML). Keine Abhängigkeiten. */

function computeGeometry(positions) {
  const count = positions.length / 9;
  const normals = new Float32Array(positions.length);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = positions[i + a];
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  for (let t = 0; t < count; t++) {
    const o = t * 9;
    const ux = positions[o + 3] - positions[o], uy = positions[o + 4] - positions[o + 1], uz = positions[o + 5] - positions[o + 2];
    const vx = positions[o + 6] - positions[o], vy = positions[o + 7] - positions[o + 1], vz = positions[o + 8] - positions[o + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (let k = 0; k < 3; k++) {
      normals[o + k * 3] = nx; normals[o + k * 3 + 1] = ny; normals[o + k * 3 + 2] = nz;
    }
  }
  return {
    positions: positions,
    normals: normals,
    triangles: count,
    min: min, max: max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
  };
}

function parseSTL(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength >= 84) {
    const n = view.getUint32(80, true);
    if (n > 0 && 84 + n * 50 === buffer.byteLength) {
      const positions = new Float32Array(n * 9);
      let p = 0;
      for (let t = 0; t < n; t++) {
        const base = 84 + t * 50 + 12; // Normal überspringen, selbst berechnen
        for (let k = 0; k < 9; k++) positions[p++] = view.getFloat32(base + k * 4, true);
      }
      return computeGeometry(positions);
    }
  }
  // ASCII-STL
  const text = new TextDecoder('utf-8').decode(buffer);
  const verts = [];
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) verts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
  if (!verts.length || verts.length % 9 !== 0) throw new Error('STL konnte nicht gelesen werden.');
  return computeGeometry(new Float32Array(verts));
}

/* --- Minimaler ZIP-Leser für 3MF --- */
function zipEntries(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 66000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('3MF: ZIP-Verzeichnis nicht gefunden.');
  const total = view.getUint16(eocd + 10, true);
  let off = view.getUint32(eocd + 16, true);
  const entries = [];
  const decoder = new TextDecoder('utf-8');
  for (let i = 0; i < total; i++) {
    if (view.getUint32(off, true) !== 0x02014b50) break;
    const method = view.getUint16(off + 10, true);
    const compSize = view.getUint32(off + 20, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOff = view.getUint32(off + 42, true);
    const name = decoder.decode(bytes.subarray(off + 46, off + 46 + nameLen));
    entries.push({ name: name, method: method, compSize: compSize, localOff: localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function zipExtract(buffer, entry) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const off = entry.localOff;
  if (view.getUint32(off, true) !== 0x04034b50) throw new Error('3MF: ungültiger ZIP-Eintrag.');
  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const start = off + 30 + nameLen + extraLen;
  const data = bytes.subarray(start, start + entry.compSize);
  if (entry.method === 0) return data.slice().buffer;
  if (entry.method === 8) {
    if (typeof DecompressionStream !== 'undefined') {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(stream).arrayBuffer();
    }
    if (typeof require !== 'undefined') { // nur für Node-Tests
      const zlib = require('zlib');
      const out = zlib.inflateRawSync(Buffer.from(data));
      return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    }
    throw new Error('3MF: Entpacken wird nicht unterstützt.');
  }
  throw new Error('3MF: unbekannte Kompression (' + entry.method + ').');
}

function attr(tag, name) {
  const m = new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"').exec(tag);
  return m ? m[1] : null;
}

async function parse3MF(buffer) {
  const entries = zipEntries(buffer);
  const modelEntries = entries.filter(e => /\.model$/i.test(e.name));
  if (!modelEntries.length) throw new Error('3MF: keine Modelldatei gefunden.');
  const unitScale = { micron: 0.001, millimeter: 1, centimeter: 10, meter: 1000, inch: 25.4, foot: 304.8 };
  const allPositions = [];

  for (const entry of modelEntries) {
    const xml = new TextDecoder('utf-8').decode(await zipExtract(buffer, entry));
    const unitM = /<model[^>]*\bunit\s*=\s*"([^"]*)"/.exec(xml);
    const scale = unitScale[(unitM && unitM[1]) || 'millimeter'] || 1;

    // Objekte mit eigenen Vertices/Triangles einsammeln
    const objects = {};
    const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
    let om;
    while ((om = objRe.exec(xml)) !== null) {
      const id = attr(om[1], 'id');
      const body = om[2];
      const verts = [];
      const vRe = /<vertex\b([^>]*)\/>/g;
      let vm;
      while ((vm = vRe.exec(body)) !== null) {
        verts.push(parseFloat(attr(vm[1], 'x')) * scale,
                   parseFloat(attr(vm[1], 'y')) * scale,
                   parseFloat(attr(vm[1], 'z')) * scale);
      }
      const tris = [];
      const tRe = /<triangle\b([^>]*)\/>/g;
      let tm;
      while ((tm = tRe.exec(body)) !== null) {
        tris.push(parseInt(attr(tm[1], 'v1'), 10), parseInt(attr(tm[1], 'v2'), 10), parseInt(attr(tm[1], 'v3'), 10));
      }
      if (id !== null && verts.length && tris.length) objects[id] = { verts: verts, tris: tris };
    }
    if (!Object.keys(objects).length) continue;

    // Build-Items bestimmen, welche Objekte (ggf. mit Transform) gezeigt werden
    const items = [];
    const iRe = /<item\b([^>]*)\/>/g;
    let im;
    while ((im = iRe.exec(xml)) !== null) {
      const oid = attr(im[1], 'objectid');
      if (oid !== null && objects[oid]) items.push({ oid: oid, transform: attr(im[1], 'transform') });
    }
    const toShow = items.length ? items : Object.keys(objects).map(id => ({ oid: id, transform: null }));

    for (const item of toShow) {
      const obj = objects[item.oid];
      let m = null;
      if (item.transform) {
        const parts = item.transform.trim().split(/\s+/).map(Number);
        if (parts.length === 12 && parts.every(isFinite)) m = parts;
      }
      for (const vi of obj.tris) {
        let x = obj.verts[vi * 3], y = obj.verts[vi * 3 + 1], z = obj.verts[vi * 3 + 2];
        if (m) { // 3MF-Transform: 3x3-Matrix (spaltenweise) + Verschiebung, in mm
          const nx = m[0] * x + m[3] * y + m[6] * z + m[9] * scale;
          const ny = m[1] * x + m[4] * y + m[7] * z + m[10] * scale;
          const nz = m[2] * x + m[5] * y + m[8] * z + m[11] * scale;
          x = nx; y = ny; z = nz;
        }
        allPositions.push(x, y, z);
      }
    }
  }
  if (!allPositions.length) throw new Error('3MF: keine Geometrie gefunden.');
  return computeGeometry(new Float32Array(allPositions));
}

async function parseModel(buffer, filename) {
  if (/\.3mf$/i.test(filename)) return parse3MF(buffer);
  return parseSTL(buffer);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseSTL: parseSTL, parse3MF: parse3MF, parseModel: parseModel, computeGeometry: computeGeometry };
}
