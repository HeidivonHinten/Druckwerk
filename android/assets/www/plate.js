'use strict';
/* Etappe B (v2.0-Vorbereitung, Version bleibt 1.5.1):
   1. G-Code-Schichtvorschau (Canvas, Schieberegler, Linienarten aus
      Orca-Kommentaren ;TYPE:/;LAYER_CHANGE/;Z:, sonst Extrusion vs.
      Leerfahrt). Datei wird in Häppchen gelesen/geparst (Fortschritt,
      Abbrechen), große Dateien werden ehrlich vereinfacht.
   2. Mehrere Objekte auf der Druckplatte: anordnen (Ziehen), drehen
      (Z), skalieren, kopieren, löschen, Kollision/Außerhalb-Warnung
      (Bounding-Box). Gesliced wird als eine zusammengeführte Binär-STL
      über den vorhandenen Slicer-Ablauf, weil die Engine-JNI nur eine
      Datei + ein Filament pro Slice annimmt (loadModels/setSelection
      in Slicer.java, keine Objekt->Extruder-Zuordnung exponiert).
   3. ACE-Objekt-Farben: Slot pro Objekt (1-4/extern), Material/Farbe
      aus LAN-Status wenn verfügbar, Warnung bei Material-Konflikt.
      Ehrlich: Echter Mehrfarbdruck mit Werkzeugwechseln ist über
      diese Engine-Schnittstelle nicht tragfähig (ein Objekt, ein
      Filament, keine T-Kommandos/Flush-Steuerung). Die Zuordnung
      wird dokumentiert (Cloud-Anleitung, LAN-Start-Slot = erstes
      Objekt, Verlauf), aber nicht als Farbwechsel vorgetäuscht.
      Flächen bemalen gibt es deshalb auch nicht.

   Schnittstelle für Etappe C (Home-Assistant-Brücke):
   Nach erfolgreichem Slice (Einzelmodell oder Platte) liegt
   window.__lastSliceResult = {gcodePath, gcodeName, gcodeSize,
   printer, material, aceSlot, objects:[{name,slot}], historyId}
   bereit. HA-Upload/Start muss daraus lesen und den Start erst
   nach ausdrücklicher Bestätigung auslösen (wie LAN: erst
   hochladen, dann getrennt mit Sicherheitsdialog starten) und
   über DruckVerlauf.add({type:'ha-upload'|'ha-start', ...})
   protokollieren. G-Code in Häppchen lesen:
   Android.readGcodeChunk(gcodePath, offset, length) -> Base64,
   Android.gcodeFileSize(gcodePath) -> Bytes.
   Importierte Dateien: EigeneDateien.open(id).readChunk(o,l). */

/* ---------- Reine Logik (Node-testbar) ---------- */

var PLATE_PRINTERS = {
  s1: { name: 'Kobra S1 Combo', w: 250, d: 250, ace: true },
  k3v2: { name: 'Kobra 3 V2', w: 255, d: 255, ace: true },
  i3: { name: 'i3 Mega S', w: 210, d: 210, ace: false }
};

/* Linienarten: key, deutsches Label, Farbe (auf hell + dunkel lesbar) */
var GCODE_LINE_TYPES = [
  ['outer', 'Außenwand', '#e8710a'],
  ['inner', 'Innenwand', '#f2a541'],
  ['skin', 'Ober-/Unterfläche', '#2e9e6b'],
  ['infill', 'Infill', '#3a86c8'],
  ['support', 'Stützen', '#9b6dd6'],
  ['bridge', 'Brücke', '#d64570'],
  ['skirt', 'Skirt/Brim/Raft', '#8a8f98'],
  ['gap', 'Lückenfüllung', '#17a2a8'],
  ['other', 'Extrusion (sonstige)', '#c9a227'],
  ['travel', 'Leerfahrt', '#b0b6bd']
];
var GCODE_TYPE_INDEX = {};
GCODE_LINE_TYPES.forEach(function (t, i) { GCODE_TYPE_INDEX[t[0]] = i; });

function classifyGcodeType(raw) {
  var s = String(raw || '').toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!s) return 'other';
  if (/outer wall|wall outer|perimeter/.test(s)) return 'outer';
  if (/inner wall|wall inner/.test(s)) return 'inner';
  if (/bridge/.test(s)) return 'bridge';
  if (/support/.test(s)) return 'support';
  if (/skirt|brim|raft/.test(s)) return 'skirt';
  if (/gap/.test(s)) return 'gap';
  if (/top surface|bottom surface|solid infill|skin|surface/.test(s)) {
    return 'skin';
  }
  if (/infill|fill/.test(s)) return 'infill';
  if (/wipe|custom|prime|purge/.test(s)) return 'other';
  return 'other';
}

/* Inkrementeller G-Code-Parser: push(textHäppchen) -> finish().
   Segmente pro Schicht flach [x1,y1,x2,y2,typIndex,...]. Bei sehr
   großen Dateien wird pro Schicht ausgedünnt (simplified=true),
   statt einzufrieren oder den Speicher zu sprengen. */
function createGcodeParser(opts) {
  opts = opts || {};
  var maxPerLayer = opts.maxSegmentsPerLayer || 40000;
  var maxTotal = opts.maxTotalSegments || 3000000;
  var layers = [];
  var layer = null;
  var explicitLayers = false;
  var pendingLayer = false;
  var x = 0, y = 0, z = 0, e = 0, hasPos = false;
  var absE = true, relXYZ = false;
  var typeKey = 'other';
  var tool = 0, toolsSeen = {};
  var totalSeg = 0, simplified = false, arcs = 0, lines = 0;
  var bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity,
                 maxY: -Infinity, maxZ: 0 };
  var rest = '';

  function newLayer(zVal) {
    layer = { z: (zVal === null || zVal === undefined) ? z : zVal,
              seg: [], stride: 1, seen: 0 };
    layers.push(layer);
    pendingLayer = false;
  }
  function addSegment(x1, y1, x2, y2, key) {
    if (!layer) return;
    if (totalSeg >= maxTotal) { simplified = true; return; }
    layer.seen++;
    if (layer.stride > 1) {
      if (key === 'travel') { simplified = true; return; }
      if (layer.seen % layer.stride !== 0) { simplified = true; return; }
    }
    if (layer.seg.length / 5 >= maxPerLayer) {
      /* Schicht ausdünnen: jedes zweite Segment behalten */
      var kept = [];
      for (var i = 0; i < layer.seg.length; i += 10) {
        for (var k = 0; k < 5; k++) kept.push(layer.seg[i + k]);
      }
      layer.seg = kept;
      layer.stride *= 2;
      simplified = true;
    }
    layer.seg.push(x1, y1, x2, y2, GCODE_TYPE_INDEX[key]);
    totalSeg++;
    if (key !== 'travel') {
      bounds.minX = Math.min(bounds.minX, x1, x2);
      bounds.maxX = Math.max(bounds.maxX, x1, x2);
      bounds.minY = Math.min(bounds.minY, y1, y2);
      bounds.maxY = Math.max(bounds.maxY, y1, y2);
      bounds.maxZ = Math.max(bounds.maxZ, layer.z);
    }
  }
  function word(line, letter) {
    var m = new RegExp('(?:^|\\s)' + letter +
      '(-?\\d+(?:\\.\\d+)?)').exec(line);
    return m ? parseFloat(m[1]) : null;
  }
  function handleComment(c) {
    var m;
    if (/^LAYER_CHANGE\b/.test(c) || /^LAYER_CHANGE/.test(c)) {
      explicitLayers = true; pendingLayer = true; return;
    }
    if ((m = /^Z:\s*(-?[\d.]+)/.exec(c))) {
      if (pendingLayer) newLayer(parseFloat(m[1]));
      return;
    }
    if ((m = /^LAYER:\s*(\d+)/.exec(c))) {
      explicitLayers = true; newLayer(z); return;
    }
    if ((m = /^TYPE:\s*(.+)$/.exec(c))) {
      typeKey = classifyGcodeType(m[1]); return;
    }
  }
  function handleLine(raw) {
    lines++;
    var semi = raw.indexOf(';');
    var code = (semi >= 0 ? raw.slice(0, semi) : raw).trim();
    if (semi >= 0) handleComment(raw.slice(semi + 1).trim());
    if (!code) return;
    var cmdM = /^([GMT])(\d+)\b/.exec(code);
    if (!cmdM) return;
    var cmd = cmdM[1] + cmdM[2];
    if (cmdM[1] === 'T') {
      tool = parseInt(cmdM[2], 10); toolsSeen[tool] = true; return;
    }
    if (cmd === 'M82') { absE = true; return; }
    if (cmd === 'M83') { absE = false; return; }
    if (cmd === 'G90') { relXYZ = false; return; }
    if (cmd === 'G91') { relXYZ = true; return; }
    if (cmd === 'G92') {
      var ge = word(code, 'E'); if (ge !== null) e = ge;
      var gx = word(code, 'X'); if (gx !== null) x = gx;
      var gy = word(code, 'Y'); if (gy !== null) y = gy;
      var gz = word(code, 'Z'); if (gz !== null) z = gz;
      return;
    }
    if (cmd !== 'G0' && cmd !== 'G1' && cmd !== 'G2' && cmd !== 'G3') return;
    if (cmd === 'G2' || cmd === 'G3') arcs++;
    var nx = word(code, 'X'), ny = word(code, 'Y'),
        nz = word(code, 'Z'), ne = word(code, 'E');
    var tx = nx === null ? x : (relXYZ ? x + nx : nx);
    var ty = ny === null ? y : (relXYZ ? y + ny : ny);
    var tz = nz === null ? z : (relXYZ ? z + nz : nz);
    var dE = 0;
    if (ne !== null) {
      dE = absE ? ne - e : ne;
      e = absE ? ne : e + ne;
    }
    var moved = Math.abs(tx - x) > 1e-9 || Math.abs(ty - y) > 1e-9;
    var extruding = dE > 1e-7 && moved;
    if (pendingLayer && (moved || extruding)) newLayer(tz);
    if (!explicitLayers && extruding &&
        (!layer || tz > layer.z + 0.05)) {
      newLayer(tz);
    }
    if (hasPos && moved && layer) {
      if (extruding) addSegment(x, y, tx, ty, typeKey);
      else if (Math.hypot(tx - x, ty - y) > 0.2) {
        addSegment(x, y, tx, ty, 'travel');
      }
    }
    x = tx; y = ty; z = tz; hasPos = true;
  }
  return {
    push: function (text) {
      var data = rest + String(text || '');
      var parts = data.split('\n');
      rest = parts.pop();
      for (var i = 0; i < parts.length; i++) handleLine(parts[i]);
    },
    finish: function () {
      if (rest) { handleLine(rest); rest = ''; }
      /* Leere Schichten (z. B. Start-/End-G-Code) aussortieren,
         aber mindestens eine behalten. */
      var filled = layers.filter(function (l) { return l.seg.length; });
      if (filled.length) layers = filled;
      var typesPresent = {};
      layers.forEach(function (l) {
        for (var i = 4; i < l.seg.length; i += 5) {
          typesPresent[GCODE_LINE_TYPES[l.seg[i]][0]] = true;
        }
      });
      return {
        layers: layers, bounds: bounds, totalSegments: totalSeg,
        simplified: simplified, arcs: arcs, lines: lines,
        tools: Object.keys(toolsSeen).map(Number),
        typesPresent: Object.keys(typesPresent)
      };
    }
  };
}
function parseGcodeText(text, opts) {
  var p = createGcodeParser(opts);
  p.push(text);
  return p.finish();
}

/* ---------- Platten-Objekte: Transformationen ---------- */
/* obj: {x,y (Mitte der Grundfläche in Platten-mm, Ursprung links
   unten), rot (Grad, Z), scale (1=100%), slot}
   geo: {min:[..], max:[..], size:[..], positions} aus parser.js */
function objectBBox(geo, obj) {
  var s = obj.scale || 1;
  var hw = geo.size[0] * s / 2, hd = geo.size[1] * s / 2;
  var rad = (obj.rot || 0) * Math.PI / 180;
  var cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
  var ex = hw * cos + hd * sin, ey = hw * sin + hd * cos;
  return {
    minX: obj.x - ex, maxX: obj.x + ex,
    minY: obj.y - ey, maxY: obj.y + ey,
    w: ex * 2, d: ey * 2,
    sizeX: geo.size[0] * s, sizeY: geo.size[1] * s,
    sizeZ: geo.size[2] * s
  };
}
function bboxOverlap(a, b, gap) {
  gap = gap || 0;
  return a.minX < b.maxX + gap && b.minX < a.maxX + gap &&
         a.minY < b.maxY + gap && b.minY < a.maxY + gap;
}
/* items: [{uid, bbox}] -> {outside:[uid], collisions:[[uid,uid]]} */
function plateWarnings(items, plate) {
  var outside = [], collisions = [];
  items.forEach(function (it) {
    var b = it.bbox;
    if (b.minX < -0.5 || b.minY < -0.5 ||
        b.maxX > plate.w + 0.5 || b.maxY > plate.d + 0.5) {
      outside.push(it.uid);
    }
  });
  for (var i = 0; i < items.length; i++) {
    for (var j = i + 1; j < items.length; j++) {
      if (bboxOverlap(items[i].bbox, items[j].bbox, -1)) {
        collisions.push([items[i].uid, items[j].uid]);
      }
    }
  }
  return { outside: outside, collisions: collisions };
}
/* Regal-Packung: Objekte zeilenweise mit Abstand anordnen.
   items: [{obj, bboxW, bboxD}] verändert obj.x/obj.y, liefert
   true wenn alles auf die Platte passt. */
function clampPlateObject(obj, plate, bbox) {
  if (!bbox) return obj;
  var hw = bbox.w / 2, hd = bbox.d / 2;
  obj.x = hw * 2 >= plate.w ? plate.w / 2 :
    Math.max(hw, Math.min(plate.w - hw, obj.x));
  obj.y = hd * 2 >= plate.d ? plate.d / 2 :
    Math.max(hd, Math.min(plate.d - hd, obj.y));
  return obj;
}
function autoArrange(items, plate, gap) {
  gap = gap === undefined ? 4 : gap;
  var sorted = items.slice().sort(function (a, b) {
    return Math.max(b.bboxW, b.bboxD) - Math.max(a.bboxW, a.bboxD);
  });
  var cx = gap, cy = gap, rowH = 0, fits = true, maxX = gap;
  sorted.forEach(function (it) {
    var w = it.bboxW, d = it.bboxD, rotated = false;
    /* 90° drehen, wenn es so in die Zeile / auf die Platte passt. */
    if ((cx + w + gap > plate.w || w + gap * 2 > plate.w) &&
        d + gap * 2 <= plate.w && cx + d + gap <= plate.w) {
      w = it.bboxD; d = it.bboxW; rotated = true;
    }
    if (cx + w + gap > plate.w && cx > gap) {
      cx = gap; cy += rowH + gap; rowH = 0;
      if (w + gap * 2 > plate.w && it.bboxD + gap * 2 <= plate.w) {
        w = it.bboxD; d = it.bboxW; rotated = true;
      }
    }
    if (rotated && it.obj) {
      it.obj.rot = ((it.obj.rot || 0) + 90) % 360;
      var t = it.bboxW; it.bboxW = it.bboxD; it.bboxD = t;
    }
    it.obj.x = cx + w / 2;
    it.obj.y = cy + d / 2;
    if (w + gap * 2 > plate.w || cy + d + gap > plate.d) fits = false;
    cx += w + gap; maxX = Math.max(maxX, cx - gap);
    rowH = Math.max(rowH, d);
  });
  if (fits && sorted.length) {
    var dx = (plate.w - maxX) / 2 - gap;
    var dy = (plate.d - (cy + rowH)) / 2 - gap;
    if (dx > 0 || dy > 0) sorted.forEach(function (it) {
      it.obj.x += Math.max(0, dx); it.obj.y += Math.max(0, dy);
    });
  }
  return fits;
}

/* Objekte zu einer Binär-STL zusammenführen. Koordinaten relativ
   zur Plattenmitte (Engine zentriert die Szene auf der Platte),
   jedes Objekt sitzt mit der Unterkante auf Z=0. */
function mergePlateStl(items, plate) {
  var totalTris = 0;
  items.forEach(function (it) { totalTris += it.geo.positions.length / 9; });
  var buffer = new ArrayBuffer(84 + totalTris * 50);
  var view = new DataView(buffer);
  var header = 'DruckWerk Druckplatte';
  for (var h = 0; h < header.length && h < 80; h++) {
    view.setUint8(h, header.charCodeAt(h));
  }
  view.setUint32(80, totalTris, true);
  var out = 84;
  var minX = Infinity, minY = Infinity, minZ = Infinity;
  var maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  items.forEach(function (it) {
    var geo = it.geo, obj = it.obj, s = obj.scale || 1;
    var cx = (geo.min[0] + geo.max[0]) / 2;
    var cy = (geo.min[1] + geo.max[1]) / 2;
    var rad = (obj.rot || 0) * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    var tx = obj.x - plate.w / 2, ty = obj.y - plate.d / 2;
    var pos = geo.positions;
    function xf(i) {
      var lx = (pos[i] - cx) * s, ly = (pos[i + 1] - cy) * s;
      return [lx * cos - ly * sin + tx,
              lx * sin + ly * cos + ty,
              (pos[i + 2] - geo.min[2]) * s];
    }
    for (var t = 0; t < pos.length; t += 9) {
      var a = xf(t), b = xf(t + 3), c = xf(t + 6);
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz,
          nz = ux * vy - uy * vx;
      var len = Math.hypot(nx, ny, nz) || 1;
      var vals = [nx / len, ny / len, nz / len,
                  a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]];
      for (var k = 0; k < 12; k++) {
        view.setFloat32(out + k * 4, vals[k], true);
      }
      view.setUint16(out + 48, 0, true);
      out += 50;
      [a, b, c].forEach(function (p) {
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
        minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
      });
    }
  });
  return {
    buffer: buffer, triangles: totalTris,
    bbox: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ],
            size: [maxX - minX, maxY - minY, maxZ - minZ] }
  };
}
function bufferToBase64(buffer) {
  var bytes = new Uint8Array(buffer);
  var out = '';
  for (var i = 0; i < bytes.length; i += 32768) {
    out += String.fromCharCode.apply(null,
      bytes.subarray(i, Math.min(i + 32768, bytes.length)));
  }
  if (typeof btoa !== 'undefined') return btoa(out);
  return Buffer.from(bytes).toString('base64'); /* Node-Tests */
}

/* ---------- ACE-Zuordnung ---------- */
var ACE_SLOTS = ['1', '2', '3', '4', 'extern'];
var ACE_SLOT_COLORS = {
  '1': '#e8710a', '2': '#3a86c8', '3': '#2e9e6b',
  '4': '#d64570', 'extern': '#8a8f98'
};
function slotLabel(slot) {
  return slot === 'extern' ? 'Externe Spule' : 'ACE-Slot ' + slot;
}
/* aceSlots aus LAN-Status: [{slot, material, color, remaining}] */
function aceSlotInfo(aceSlots, slot) {
  if (!aceSlots || slot === 'extern') return null;
  return aceSlots.filter(function (s) {
    return String(s.slot) === String(slot);
  })[0] || null;
}
function materialMatches(slotMaterial, material) {
  if (!slotMaterial || !material) return true;
  return String(slotMaterial).toUpperCase()
    .indexOf(String(material).toUpperCase()) >= 0;
}
/* Warnungen zur Zuordnung; objects: [{name, slot}] */
function aceWarnings(objects, material, aceSlots) {
  var warnings = [];
  var slotsUsed = {};
  (objects || []).forEach(function (o) {
    slotsUsed[o.slot || '1'] = true;
    var info = aceSlotInfo(aceSlots, o.slot || '1');
    if (info && info.material &&
        !materialMatches(info.material, material)) {
      warnings.push(o.name + ': In ' + slotLabel(o.slot) + ' steckt ' +
        'laut Home Assistant/Drucker ' + info.material + ', gesliced wird aber für ' +
        material + '.');
    }
  });
  var distinct = Object.keys(slotsUsed);
  if (distinct.length > 1) {
    warnings.push('Mehrere ACE-Slots gewählt (' +
      distinct.map(slotLabel).join(', ') + '): Die App-Engine kann ' +
      'keinen echten Farbwechsel mit Werkzeugwechseln slicen. ' +
      'Gedruckt wird in einem Material (Slot des ersten Objekts: ' +
      slotLabel(objects[0].slot || '1') + '), die übrigen Farben ' +
      'sind nur Zuordnung. Für echte Farben Objekte getrennt ' +
      'drucken oder die Farbdatei in der Anycubic-App slicen.');
  }
  return warnings;
}
function aceAssignmentText(sliceCfg) {
  if (!sliceCfg || !sliceCfg.objects || sliceCfg.objects.length < 2) {
    return '';
  }
  return sliceCfg.objects.map(function (o) {
    return o.name + ' → ' + slotLabel(o.slot || '1');
  }).join('; ');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PLATE_PRINTERS: PLATE_PRINTERS,
    GCODE_LINE_TYPES: GCODE_LINE_TYPES,
    classifyGcodeType: classifyGcodeType,
    createGcodeParser: createGcodeParser,
    parseGcodeText: parseGcodeText,
    objectBBox: objectBBox, bboxOverlap: bboxOverlap,
    plateWarnings: plateWarnings, autoArrange: autoArrange,
    plateCameraPreset: plateCameraPreset,
    plateProjectPoint: plateProjectPoint,
    mergePlateStl: mergePlateStl, bufferToBase64: bufferToBase64,
    ACE_SLOTS: ACE_SLOTS, ACE_SLOT_COLORS: ACE_SLOT_COLORS,
    slotLabel: slotLabel, aceSlotInfo: aceSlotInfo,
    materialMatches: materialMatches, aceWarnings: aceWarnings,
    aceAssignmentText: aceAssignmentText,
    aceInfoHtml: aceInfoHtml
  };
}

/* ---------- Oberfläche (nur im Browser/WebView) ---------- */

function plateState() {
  var st = store.get('plateV1', null);
  if (!st || !Array.isArray(st.objects)) st = { objects: [] };
  return st;
}
function savePlateState(st) { store.set('plateV1', st); }
function platePrinterKey() {
  var key = sliceState().printer;
  return PLATE_PRINTERS[key] ? key : 's1';
}
var plateGeoCache = {};
var plateSelectedUid = null;
function plateSourceKey(src) {
  return src.kind === 'my' ? 'my:' + src.id : 'arc:' + src.path;
}
async function loadPlateGeo(src) {
  var key = plateSourceKey(src);
  if (plateGeoCache[key]) return plateGeoCache[key];
  var buffer;
  if (src.kind === 'my') {
    var file = myFileById(src.id);
    if (!file || file.missing || !window.Android ||
        !Android.readImportedFile) {
      throw new Error('Datei fehlt: ' + src.name);
    }
    buffer = base64ToBuffer(Android.readImportedFile(file.internalName));
  } else {
    if (!window.Android || !Android.readModel) {
      throw new Error('Dateizugriff nicht verfügbar.');
    }
    buffer = base64ToBuffer(Android.readModel(src.path));
  }
  if (!buffer.byteLength) throw new Error('Datei ist leer: ' + src.name);
  var geo = await parseModel(buffer, src.name);
  plateGeoCache[key] = geo;
  return geo;
}
function defaultAceSlot() {
  try {
    var st = sliceState();
    return getCombo(st, st.printer, st.material).aceSlot || '1';
  } catch (e) { return '1'; }
}
function addToPlate(source) {
  /* Handy: keine Platten-Bearbeitung. Ein Modell ruhig in der
     Mitte ansehen; ausführlich anordnen geht am Desktop. */
  var plate = PLATE_PRINTERS[platePrinterKey()];
  var obj = {
    uid: newId('obj'), source: source,
    x: plate.w / 2, y: plate.d / 2,
    rot: 0, scale: 1, slot: defaultAceSlot()
  };
  savePlateState({ objects: [obj] });
  plateSelectedUid = obj.uid;
  plateCam = plateCameraPreset('3d');
  if ((location.hash || '') === '#/plate') route(true);
  else location.hash = '#/plate';
}
function plateItemsWithGeo(st) {
  return st.objects.map(function (obj) {
    var geo = plateGeoCache[plateSourceKey(obj.source)] || null;
    return { obj: obj, geo: geo,
             bbox: geo ? objectBBox(geo, obj) : null };
  });
}
function currentAceSlots(printerKey) {
  /* Zuerst Home Assistant (kein LAN-Modus nötig), LAN als Alternative. */
  try {
    if (typeof haState !== 'undefined' && haState.status &&
        haState.status[printerKey] &&
        haState.status[printerKey].aceSlots &&
        haState.status[printerKey].aceSlots.length) {
      return haState.status[printerKey].aceSlots;
    }
    if (typeof haState !== 'undefined' && haState.ace &&
        haState.ace[printerKey] && haState.ace[printerKey].slots &&
        haState.ace[printerKey].slots.length) {
      return haState.ace[printerKey].slots;
    }
  } catch (e) { /* LAN unten */ }
  try {
    var entry = printerState.lan[printerKey];
    return entry && entry.status ? entry.status.aceSlots || null : null;
  } catch (e) { return null; }
}
function aceSourceLabel(info) {
  return info && info.source === 'ha'
    ? 'laut Home Assistant' : 'laut Drucker';
}
/* ACE-Info für einen Slot: Farbe/Material zuerst aus Home Assistant,
   LAN als Alternative, sonst ehrlich „manuell gewählt“. */
function aceInfoHtml(printerKey, material, slot) {
  /* v2.9.5: ruhige Info statt Riesentext – kurze Kerninfo
     zuerst (links, normal), Erklärung kleiner darunter. */
  var main = function (t) {
    return '<span class="ace-main">' + t + '</span>'; };
  var detail = function (t) {
    return '<span class="ace-detail">' + t + '</span>'; };
  var plate = PLATE_PRINTERS[printerKey];
  if (!plate || !plate.ace) {
    return main('Der i3 Mega S hat kein ACE – externe Spule.');
  }
  if (slot === 'extern') {
    return main('Externe Spule gewählt') +
      detail('Kein ACE-Slot. Gesliced für ' + esc(material) +
        ' – genau das muss geladen sein.');
  }
  var info = aceSlotInfo(currentAceSlots(printerKey), slot);
  if (!info) {
    var haReady = typeof haConfigured === 'function' && haConfigured();
    var haChecked = typeof haState !== 'undefined' && haState.states;
    var head = main(slotLabel(slot) + ' manuell gewählt · ' +
      esc(material) + ' prüfen');
    if (haReady && haChecked) {
      return head + detail('Home Assistant ist verbunden, liefert ' +
        'aber keine ACE-Slot-Details (Material/Farbe/Restmenge) ' +
        'für diesen Drucker. Direkt aus der Anycubic Cloud geht ' +
        'das hier nicht ohne geheimes Anycubic-App-Passwort – ' +
        'prüfe selbst, dass dort ' + esc(material) +
        ' steckt, oder lade den Status per LAN als Alternative.');
    }
    if (haReady) {
      return head + detail('ACE-Status über Home Assistant laden ' +
        '(Knopf unten) – kein LAN-Modus nötig. Direkt aus der ' +
        'Anycubic Cloud geht das hier nicht ohne geheimes ' +
        'Anycubic-App-Passwort.');
    }
    return head + detail('ACE-Status geht über Home Assistant ' +
      '(einmal einrichten, kein LAN-Modus nötig) oder per LAN ' +
      'als Alternative. Direkt aus der Anycubic Cloud geht das ' +
      'hier nicht ohne geheimes Anycubic-App-Passwort – prüfe ' +
      'selbst, dass dort ' + esc(material) + ' steckt.');
  }
  var color = info.color && /^#[0-9a-fA-F]{6}$/.test(info.color)
    ? '<span class="ace-color" style="background:' + info.color +
      '"></span> ' : '';
  var warn = info.material && !materialMatches(info.material, material)
    ? '<span class="ace-detail warn-text"><strong>Achtung ' +
      'Material-Konflikt: Im Slot steckt ' + aceSourceLabel(info) +
      ' ' + esc(info.material) + ', gesliced wird für ' +
      esc(material) + '.</strong></span>' : '';
  return main(color + slotLabel(slot) + ' ' +
      aceSourceLabel(info) + ': ' +
      esc(info.material || 'Material unbekannt')) +
    detail((info.remaining !== null && info.remaining !== undefined &&
     info.remaining !== '' ? esc(info.remaining) + ' % übrig'
     : 'Restmenge liefert Home Assistant nicht') +
    (info.active ? ' · gerade aktiv' : '')) + warn;
}
function refreshAceInfoBoxes() {
  document.querySelectorAll('[data-ace-info]').forEach(function (el) {
    el.innerHTML = aceInfoHtml(el.getAttribute('data-printer'),
      el.getAttribute('data-material'), el.getAttribute('data-slot'));
  });
}
function onAceStatusUpdated() { refreshAceInfoBoxes(); }

function slotSelectHtml(obj, printerKey) {
  if (!PLATE_PRINTERS[printerKey].ace) return '';
  return '<label class="obj-field">Farbe / Slot' +
    '<select data-obj-slot="' + obj.uid + '">' +
    ACE_SLOTS.map(function (s) {
      return '<option value="' + s + '"' +
        (String(obj.slot || '1') === s ? ' selected' : '') + '>' +
        slotLabel(s) + '</option>';
    }).join('') + '</select></label>';
}

var plateCam = { yaw: -0.65, pitch: 0.62, zoom: 1, panX: 0, panY: 0, mode: '3d' };
var plateCanvasSize = null;
var plateLabels = true;
function renderPlate() {
  /* Ruhige 3D-Ansicht zum Angucken – keine Bearbeitung am Handy.
     Ausführliche Druckplatte gibt es in der Desktop-App. */
  var st = plateState();
  var plate = PLATE_PRINTERS[platePrinterKey()];
  var names = st.objects.map(function (o, i) {
    return (i + 1) + '. ' + prettyName(o.source.name);
  }).join(' · ');
  app.innerHTML =
    '<button class="back" id="back">‹ Start</button>' +
    '<header class="top"><div class="eyebrow">3D-Ansicht</div>' +
    '<h1 style="font-size:26px">3D-Ansicht</h1>' +
    '<div class="sub">Nur angucken: ganze Platte ' + plate.w +
    ' × ' + plate.d + ' mm, ziehen dreht, zwei Finger zoomen. ' +
    'Anordnen und Bearbeiten geht ausführlich am Desktop.</div></header>' +
    (names ? '<p class="guide-note">' + esc(names) + '</p>' :
      '<p class="guide-note">Noch kein Modell. Erstelle ein Teil ' +
      'oder öffne eins in der Bibliothek und tippe auf ' +
      '„3D-Ansicht“.</p>') +
    '<div class="plate-wrap"><canvas id="plate-canvas"></canvas>' +
    '<div class="hint">Ziehen: drehen · Zwei Finger: zoomen</div></div>' +
    '<div class="actions plate-view-buttons" role="group" ' +
    'aria-label="Ansicht">' +
    '<button class="btn" data-plate-view="3d">3D</button>' +
    '<button class="btn" data-plate-view="oben">Von oben</button>' +
    '<button class="btn" data-plate-view="seite">Seitlich</button>' +
    '<button class="btn" data-plate-view="vorne">Vorne</button></div>' +
    '<div class="actions plate-zoom">' +
    '<button class="btn" id="plate-zoom-out" ' +
    'aria-label="Ansicht verkleinern">−</button>' +
    '<button class="btn" id="plate-zoom-fit">Ganze Platte zeigen</button>' +
    '<button class="btn" id="plate-zoom-in" ' +
    'aria-label="Ansicht vergrößern">+</button>' +
    '<button class="btn" id="plate-labels" aria-pressed="' +
    plateLabels + '">Nummern ' + (plateLabels ? 'aus' : 'an') +
    '</button></div>' +
    '<div id="plate-warnings"></div>' +
    '<div class="actions">' +
    '<button class="btn primary easy-big-btn" data-nav="#/slicer-schnell">Schneller Slicer</button>' +
    '<button class="btn easy-big-btn" data-nav="#/slicer-alle">Alle 525 Einstellungen</button></div>' +
    '<div class="actions">' +
    '<button class="btn" data-nav="#/generator">Teil erstellen</button>' +
    '<button class="btn" data-nav="#/gcode">G-Code</button></div>' +
    bottomNav('mehr');
  bindCommon();
  document.getElementById('back').addEventListener('click', function () {
    location.hash = '#/';
  });
  document.getElementById('plate-zoom-in')
    .addEventListener('click', function () { zoomPlate(1.3); });
  document.getElementById('plate-zoom-out')
    .addEventListener('click', function () { zoomPlate(1 / 1.3); });
  document.getElementById('plate-zoom-fit')
    .addEventListener('click', function () {
      plateCam = plateCameraPreset('3d'); drawPlate();
    });
  document.getElementById('plate-labels')
    .addEventListener('click', function () {
      plateLabels = !plateLabels; renderPlate();
    });
  document.querySelectorAll('[data-plate-view]').forEach(function (b) {
    b.addEventListener('click', function () {
      plateCam = plateCameraPreset(b.getAttribute('data-plate-view'));
      drawPlate();
    });
  });
  bindPlateCanvas();
  drawPlate();
  st.objects.forEach(function (obj) {
    loadPlateGeo(obj.source).then(function (geo) {
      if (geo) {
        var bb = objectBBox(geo, obj);
        var ox = obj.x, oy = obj.y;
        clampPlateObject(obj, plate, bb);
        if (obj.x !== ox || obj.y !== oy) {
          var cur = plateState();
          cur.objects.forEach(function (o) {
            if (o.uid === obj.uid) { o.x = obj.x; o.y = obj.y; }
          });
          savePlateState(cur);
        }
      }
      drawPlate();
    }).catch(function () { drawPlate(); });
  });
}
function plateStateWith(items) {
  var st = plateState();
  items.forEach(function (it) {
    var obj = st.objects.filter(function (o) {
      return o.uid === it.obj.uid;
    })[0];
    if (obj) { obj.x = it.obj.x; obj.y = it.obj.y; }
  });
  return st;
}
function zoomPlate(factor) {
  plateCam.zoom = Math.max(0.45, Math.min(4, plateCam.zoom * factor));
  drawPlate();
}
function plateCanvasSetup(canvas, plate) {
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) ||
      canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  plateCanvasSize = { w: w, h: h, dpr: dpr };
  return plateCanvasSize;
}
function plateCameraPreset(name) {
  if (name === 'oben') return { yaw: 0, pitch: 1.52, zoom: 1,
    panX: 0, panY: 0, mode: 'oben' };
  if (name === 'seite') return { yaw: -Math.PI / 2, pitch: 0.08,
    zoom: 1, panX: 0, panY: 0, mode: 'seite' };
  if (name === 'vorne') return { yaw: 0, pitch: 0.08, zoom: 1,
    panX: 0, panY: 0, mode: 'vorne' };
  return { yaw: -0.65, pitch: 0.62, zoom: 1, panX: 0, panY: 0,
    mode: '3d' };
}
function plateProjectPoint(x, y, z, plate, cam, w, h) {
  cam = cam || plateCam;
  var cosY = Math.cos(cam.yaw), sinY = Math.sin(cam.yaw);
  var cosP = Math.cos(cam.pitch), sinP = Math.sin(cam.pitch);
  function raw(px, py, pz) {
    var cx = px - plate.w / 2, cy = py - plate.d / 2;
    var x1 = cx * cosY - cy * sinY;
    var y1 = cx * sinY + cy * cosY;
    return [x1, y1 * sinP + (pz || 0) * cosP,
      y1 * cosP - (pz || 0) * sinP];
  }
  /* Ganze Platte einpassen: projizierte Ecken inkl. Dicke und
     etwas Höhe fürs Modell, mit Rand – nichts abgeschnitten. */
  var pts = [];
  [[0,0,-7],[plate.w,0,-7],[plate.w,plate.d,-7],[0,plate.d,-7],
   [0,0,55],[plate.w,0,55],[plate.w,plate.d,55],[0,plate.d,55]
  ].forEach(function (c) { pts.push(raw(c[0], c[1], c[2])); });
  var minX = Math.min.apply(null, pts.map(function (q) { return q[0]; }));
  var maxX = Math.max.apply(null, pts.map(function (q) { return q[0]; }));
  var minZ = Math.min.apply(null, pts.map(function (q) { return q[1]; }));
  var maxZ = Math.max.apply(null, pts.map(function (q) { return q[1]; }));
  var pad = 18;
  var fit = Math.min((w - pad * 2) / Math.max(1, maxX - minX),
    (h - pad * 2) / Math.max(1, maxZ - minZ));
  var scale = fit * (cam.zoom || 1);
  var r = raw(x, y, z || 0);
  var persp = 1200 / Math.max(500, 1200 + r[2] * scale * 0.18);
  return [w / 2 + (cam.panX || 0) +
      (r[0] - (minX + maxX) / 2) * scale * persp,
    h / 2 + (cam.panY || 0) -
      (r[1] - (minZ + maxZ) / 2) * scale * persp,
    r[2], scale * persp];
}
function plateToScreen(px, py, plate) {
  var size = plateCanvasSize || { w: 600, h: 520 };
  return plateProjectPoint(px, py, 0, plate, plateCam,
    size.w, size.h);
}
function screenDeltaToPlate(dx, dy, obj, plate) {
  var size = plateCanvasSize || { w: 600, h: 520 };
  var origin = plateProjectPoint(obj.x, obj.y, 0, plate,
    plateCam, size.w, size.h);
  var px = plateProjectPoint(obj.x + 10, obj.y, 0, plate,
    plateCam, size.w, size.h);
  var py = plateProjectPoint(obj.x, obj.y + 10, 0, plate,
    plateCam, size.w, size.h);
  var ax = (px[0] - origin[0]) / 10, ay = (px[1] - origin[1]) / 10;
  var bx = (py[0] - origin[0]) / 10, by = (py[1] - origin[1]) / 10;
  var det = ax * by - ay * bx;
  if (Math.abs(det) < 0.0001) return [dx / 2, -dy / 2];
  return [(dx * by - dy * bx) / det,
    (ax * dy - ay * dx) / det];
}
function screenToPlate(sx, sy, plate) {
  /* Für Hit-Test in Oben-Ansicht exakt, sonst Näherung über
     die Plattenmitte. Objekt-Ziehen nutzt Screen-Deltas. */
  var center = { x: plate.w / 2, y: plate.d / 2 };
  var size = plateCanvasSize || { w: 600, h: 520 };
  var c = plateProjectPoint(center.x, center.y, 0, plate,
    plateCam, size.w, size.h);
  var d = screenDeltaToPlate(sx - c[0], sy - c[1], center, plate);
  return [center.x + d[0], center.y + d[1]];
}
function themeColor(name, fallback) {
  try {
    var v = getComputedStyle(document.documentElement)
      .getPropertyValue(name).trim();
    return v || fallback;
  } catch (e) { return fallback; }
}
function plateHexRgb(hex) {
  var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return [232, 113, 10];
  var n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function drawPlate() {
  var canvas = document.getElementById('plate-canvas');
  if (!canvas || !canvas.getContext) return;
  var plate = PLATE_PRINTERS[platePrinterKey()];
  var setup = plateCanvasSetup(canvas, plate);
  var ctx = canvas.getContext('2d');
  ctx.setTransform(setup.dpr, 0, 0, setup.dpr, 0, 0);
  var grad = ctx.createLinearGradient(0, 0, 0, setup.h);
  grad.addColorStop(0, themeColor('--viewer-bg', '#20313a'));
  grad.addColorStop(1, themeColor('--bg', '#101820'));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, setup.w, setup.h);
  function P(x, y, z) {
    return plateProjectPoint(x, y, z || 0, plate, plateCam,
      setup.w, setup.h);
  }
  function poly(points, fill, stroke, width) {
    ctx.beginPath();
    points.forEach(function (p, i) {
      if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
    });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) {
      ctx.strokeStyle = stroke; ctx.lineWidth = width || 1;
      ctx.stroke();
    }
  }
  function line(a, b, stroke, width) {
    ctx.beginPath(); ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]); ctx.strokeStyle = stroke;
    ctx.lineWidth = width || 1; ctx.stroke();
  }
  var bedT = 7;
  var corners = [[0, 0], [plate.w, 0], [plate.w, plate.d],
    [0, plate.d]];
  /* Bettseiten = echte Dicke, nicht nur flache Fläche */
  for (var side = 0; side < 4; side++) {
    var a = corners[side], b = corners[(side + 1) % 4];
    poly([P(a[0], a[1], 0), P(b[0], b[1], 0),
      P(b[0], b[1], -bedT), P(a[0], a[1], -bedT)],
      side % 2 ? 'rgba(35,52,64,.96)' : 'rgba(48,68,82,.96)',
      'rgba(160,210,235,.35)', 1);
  }
  poly(corners.map(function (c) { return P(c[0], c[1], 0); }),
    themeColor('--surface', '#dfe7e4'),
    themeColor('--accent', '#e8710a'), 2.5);
  for (var gx = 0; gx <= plate.w; gx += 25) {
    line(P(gx, 0, 0.15), P(gx, plate.d, 0.15),
      gx === plate.w / 2 ? 'rgba(232,113,10,.55)'
        : 'rgba(70,110,130,.28)', gx % 50 === 0 ? 1.2 : 0.7);
  }
  for (var gy = 0; gy <= plate.d; gy += 25) {
    line(P(0, gy, 0.15), P(plate.w, gy, 0.15),
      gy === plate.d / 2 ? 'rgba(232,113,10,.55)'
        : 'rgba(70,110,130,.28)', gy % 50 === 0 ? 1.2 : 0.7);
  }
  ctx.fillStyle = themeColor('--text', '#fff');
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  var front = P(plate.w / 2, -8, 0);
  var back = P(plate.w / 2, plate.d + 8, 0);
  ctx.fillText('vorne', front[0], front[1] + 14);
  ctx.fillText('hinten', back[0], back[1] - 6);

  var items = plateItemsWithGeo(plateState());
  var warn = plateWarnings(items.filter(function (it) {
    return it.bbox;
  }).map(function (it) {
    return { uid: it.obj.uid, bbox: it.bbox };
  }), plate);
  var bad = {};
  warn.outside.forEach(function (u) { bad[u] = true; });
  warn.collisions.forEach(function (pair) {
    bad[pair[0]] = true; bad[pair[1]] = true;
  });
  var faces = [];
  items.forEach(function (it) {
    var obj = it.obj;
    var color = ACE_SLOT_COLORS[obj.slot || '1'] || '#e8710a';
    var rgb = plateHexRgb(color);
    if (it.bbox) {
      var sh = [[it.bbox.minX + 4, it.bbox.minY + 3],
        [it.bbox.maxX + 4, it.bbox.minY + 3],
        [it.bbox.maxX + 4, it.bbox.maxY + 3],
        [it.bbox.minX + 4, it.bbox.maxY + 3]];
      poly(sh.map(function (c) { return P(c[0], c[1], 0.25); }),
        'rgba(0,0,0,.28)', null);
    }
    if (!it.geo) return;
    var geo = it.geo, s = obj.scale || 1;
    var cx = (geo.min[0] + geo.max[0]) / 2;
    var cy = (geo.min[1] + geo.max[1]) / 2;
    var rad = (obj.rot || 0) * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    var pos = geo.positions;
    var totalTris = Math.floor(pos.length / 9);
    var step = Math.max(1, Math.ceil(totalTris / 4200));
    function vertex(offset) {
      var lx = (pos[offset] - cx) * s;
      var ly = (pos[offset + 1] - cy) * s;
      var lz = (pos[offset + 2] - geo.min[2]) * s;
      return [lx * cos - ly * sin + obj.x,
        lx * sin + ly * cos + obj.y, lz];
    }
    for (var t = 0; t < pos.length; t += 9 * step) {
      var v = [vertex(t), vertex(t + 3), vertex(t + 6)];
      var u = [v[1][0] - v[0][0], v[1][1] - v[0][1],
        v[1][2] - v[0][2]];
      var wv = [v[2][0] - v[0][0], v[2][1] - v[0][1],
        v[2][2] - v[0][2]];
      var n = [u[1] * wv[2] - u[2] * wv[1],
        u[2] * wv[0] - u[0] * wv[2],
        u[0] * wv[1] - u[1] * wv[0]];
      var len = Math.hypot(n[0], n[1], n[2]) || 1;
      var shade = 0.38 + 0.62 * Math.max(0,
        (n[0] * -0.35 + n[1] * -0.25 + n[2] * 0.9) / len);
      var pts = v.map(function (p) { return P(p[0], p[1], p[2]); });
      faces.push({ pts: pts, rgb: rgb, shade: shade,
        depth: (pts[0][2] + pts[1][2] + pts[2][2]) / 3,
        selected: obj.uid === plateSelectedUid,
        bad: !!bad[obj.uid] });
    }
  });
  faces.sort(function (a, b) { return b.depth - a.depth; });
  faces.forEach(function (f) {
    var r = Math.min(255, Math.round(f.rgb[0] * f.shade + 18));
    var g = Math.min(255, Math.round(f.rgb[1] * f.shade + 18));
    var b = Math.min(255, Math.round(f.rgb[2] * f.shade + 18));
    poly(f.pts, 'rgb(' + r + ',' + g + ',' + b + ')',
      f.bad ? 'rgba(220,40,40,.75)'
        : 'rgba(20,35,45,.28)', f.selected ? 0.9 : 0.45);
  });
  items.forEach(function (it) {
    if (!it.bbox) return;
    var obj = it.obj, bb = it.bbox;
    var z0 = 0, z1 = Math.max(bb.sizeZ, 2);
    var cs = [[bb.minX, bb.minY], [bb.maxX, bb.minY],
      [bb.maxX, bb.maxY], [bb.minX, bb.maxY]];
    var stroke = bad[obj.uid] ? '#e5484d'
      : (obj.uid === plateSelectedUid ? '#ffffff'
        : 'rgba(255,255,255,.55)');
    for (var i = 0; i < 4; i++) {
      var a = cs[i], b = cs[(i + 1) % 4];
      line(P(a[0], a[1], z0), P(b[0], b[1], z0), stroke,
        obj.uid === plateSelectedUid ? 2.5 : 1.2);
      line(P(a[0], a[1], z1), P(b[0], b[1], z1), stroke,
        obj.uid === plateSelectedUid ? 2.5 : 1.2);
      line(P(a[0], a[1], z0), P(a[0], a[1], z1), stroke,
        obj.uid === plateSelectedUid ? 2.5 : 1.2);
    }
    if (plateLabels) {
      var labelP = P(obj.x, obj.y, z1 + 4);
      var num = String(items.indexOf(it) + 1);
      ctx.font = '700 10px system-ui, sans-serif';
      var tw = ctx.measureText(num).width + 10;
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(labelP[0] - tw / 2, labelP[1] - 8, tw, 15);
      ctx.fillStyle = '#fff';
      ctx.fillText(num, labelP[0], labelP[1] + 3);
    }
  });
  if (!items.length) {
    ctx.fillStyle = themeColor('--text', '#fff');
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText('3D-Ansicht leer – Teil erstellen',
      setup.w / 2, setup.h / 2);
  }
  ctx.fillStyle = 'rgba(255,255,255,.88)';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(plate.name + ' · ' + plate.w + ' × ' + plate.d +
    ' mm · Ansicht ' + plateCam.mode.toUpperCase(),
    12, setup.h - 12);
}

function platePanelsHtml() {
  var st = plateState();
  var printerKey = platePrinterKey();
  var plate = PLATE_PRINTERS[printerKey];
  var material = sliceState().material;
  var items = plateItemsWithGeo(st);
  var warn = plateWarnings(items.filter(function (it) { return it.bbox; })
    .map(function (it) { return { uid: it.obj.uid, bbox: it.bbox }; }), plate);
  var nameOf = function (uid) {
    var o = st.objects.filter(function (x) { return x.uid === uid; })[0];
    return o ? prettyName(o.source.name) : uid;
  };
  var warnHtml = '';
  warn.outside.forEach(function (uid) {
    warnHtml += '<div class="plate-warn">⚠ ' + esc(nameOf(uid)) +
      ' ragt über den Rand. Tippe auf „Automatisch anordnen“ ' +
      'oder mache es kleiner.</div>';
  });
  warn.collisions.forEach(function (pair) {
    warnHtml += '<div class="plate-warn">⚠ ' + esc(nameOf(pair[0])) +
      ' und ' + esc(nameOf(pair[1])) +
      ' liegen übereinander. Tippe auf „Automatisch ' +
      'anordnen“, dann haben sie Abstand.</div>';
  });
  var mm = function (v) { return v.toFixed(1).replace('.', ','); };
  var objectsHtml = items.map(function (it, idx) {
    var obj = it.obj;
    var sizeText = it.bbox
      ? mm(it.bbox.sizeX) + ' × ' + mm(it.bbox.sizeY) + ' × ' +
        mm(it.bbox.sizeZ) + ' mm'
      : 'wird geladen … / Datei fehlt';
    var pct = Math.round((obj.scale || 1) * 100);
    return '<section class="obj-card' +
      (obj.uid === plateSelectedUid ? ' selected' : '') +
      '" data-obj-card="' + obj.uid + '">' +
      '<h3><span class="ace-color" style="background:' +
      (ACE_SLOT_COLORS[obj.slot || '1'] || '#888') + '"></span> ' +
      (idx + 1) + '. ' + esc(prettyName(obj.source.name)) + '</h3>' +
      '<div class="meta">' + esc(obj.source.name) + ' · ' + sizeText +
      ' · Position ' + mm(obj.x) + ' / ' + mm(obj.y) + ' mm</div>' +
      '<div class="obj-controls">' + slotSelectHtml(obj, printerKey) +
      '<label class="obj-field">Größe %' +
      '<input type="number" data-obj-scale="' + obj.uid + '" value="' +
      pct + '" min="10" max="400" step="5" inputmode="numeric"></label>' +
      '<label class="obj-field">Drehung °' +
      '<input type="number" data-obj-rot="' + obj.uid + '" value="' +
      Math.round(obj.rot || 0) + '" min="0" max="359" step="5" ' +
      'inputmode="numeric"></label></div>' +
      '<input type="range" class="big-range" data-obj-scale-range="' +
      obj.uid + '" min="25" max="200" step="1" value="' +
      Math.min(200, Math.max(25, pct)) +
      '" aria-label="Größe in Prozent">' +
      '<input type="range" class="big-range" data-obj-rot-range="' +
      obj.uid + '" min="0" max="359" step="1" value="' +
      Math.round(obj.rot || 0) + '" aria-label="Drehung in Grad">' +
      '<div class="actions obj-actions">' +
      '<button class="btn" data-obj-rotstep="' + obj.uid +
      '|-45">↺ 45°</button>' +
      '<button class="btn" data-obj-rotstep="' + obj.uid +
      '|-5">↺ 5°</button>' +
      '<button class="btn" data-obj-rotstep="' + obj.uid +
      '|5">↻ 5°</button>' +
      '<button class="btn" data-obj-rotstep="' + obj.uid +
      '|45">↻ 45°</button></div>' +
      '<div class="obj-move" role="group" ' +
      'aria-label="Modell verschieben">' +
      '<span class="obj-move-label">Verschieben</span>' +
      '<button class="btn" data-obj-move="' + obj.uid +
      '|0|10" aria-label="Nach hinten">↑</button>' +
      '<button class="btn" data-obj-move="' + obj.uid +
      '|-10|0" aria-label="Nach links">←</button>' +
      '<button class="btn" data-obj-move="' + obj.uid +
      '|10|0" aria-label="Nach rechts">→</button>' +
      '<button class="btn" data-obj-move="' + obj.uid +
      '|0|-10" aria-label="Nach vorne">↓</button></div>' +
      '<div class="actions obj-actions">' +
      '<button class="btn" data-obj-size="' + obj.uid +
      '|-10">− Kleiner</button>' +
      '<button class="btn" data-obj-size="' + obj.uid +
      '|10">＋ Größer</button></div>' +
      '<div class="actions obj-actions">' +
      '<button class="btn" data-obj-center="' + obj.uid +
      '">In die Mitte</button>' +
      '<button class="btn" data-obj-copy="' + obj.uid +
      '">Kopieren</button>' +
      '<button class="btn danger" data-obj-delete="' + obj.uid +
      '">Von Platte nehmen</button></div></section>';
  }).join('');
  if (!items.length) {
    objectsHtml = '<div class="empty">Noch nichts auf der ' +
      'Platte. Lege oben in Schritt 2 ein Modell drauf.</div>';
  }
  var aceHtml = '';
  {
    var objects = st.objects.map(function (o) {
      return { name: prettyName(o.source.name), slot: o.slot || '1' };
    });
    var warnings = aceWarnings(objects, material,
      currentAceSlots(printerKey));
    aceHtml =
      '<div class="row"><span class="k">ACE-Zuordnung</span>' +
      '<span class="v">' +
      (objects.length
        ? esc(aceAssignmentText({ objects: objects }) ||
              objects[0].name + ' → ' + slotLabel(objects[0].slot))
        : 'keine Objekte') + '</span></div>' +
      objects.map(function (o) {
        return '<div class="row"><span class="k">' + esc(o.name) +
          '</span><span class="v" data-ace-info data-printer="' +
          printerKey + '" data-material="' + esc(material) +
          '" data-slot="' + esc(o.slot) + '">' +
          aceInfoHtml(printerKey, material, o.slot) + '</span></div>';
      }).join('') +
      warnings.map(function (w) {
        return '<div class="plate-warn">⚠ ' + esc(w) + '</div>';
      }).join('');
  }
  return { warningsHtml: warnHtml, objectsHtml: objectsHtml,
           aceHtml: aceHtml };
}
function refreshPlate() {
  drawPlate();
  var box = document.getElementById('plate-objects');
  if (!box) return;
  var panels = platePanelsHtml();
  var warnBox = document.getElementById('plate-warnings');
  if (warnBox) warnBox.innerHTML = panels.warningsHtml;
  box.innerHTML = panels.objectsHtml;
  var aceBox = document.getElementById('plate-ace-info');
  if (aceBox) aceBox.innerHTML = panels.aceHtml;
  bindPlateObjectControls();
}
function updatePlateObject(uid, change) {
  var st = plateState();
  var obj = st.objects.filter(function (o) { return o.uid === uid; })[0];
  if (!obj) return;
  change(obj, st);
  savePlateState(st);
  refreshPlate();
}
function bindPlateObjectControls() {
  var plate = PLATE_PRINTERS[platePrinterKey()];
  document.querySelectorAll('[data-obj-card]').forEach(function (card) {
    card.addEventListener('click', function () {
      plateSelectedUid = card.getAttribute('data-obj-card');
      drawPlate();
      document.querySelectorAll('[data-obj-card]').forEach(function (c) {
        c.classList.toggle('selected',
          c.getAttribute('data-obj-card') === plateSelectedUid);
      });
    });
  });
  document.querySelectorAll('[data-obj-slot]').forEach(function (el) {
    el.addEventListener('change', function () {
      updatePlateObject(el.getAttribute('data-obj-slot'), function (o) {
        o.slot = el.value;
      });
    });
  });
  var scaleChange = function (uid, pct) {
    var v = parseFloat(String(pct).replace(',', '.'));
    if (!isFinite(v)) return;
    updatePlateObject(uid, function (o) {
      o.scale = Math.max(0.1, Math.min(4, v / 100));
    });
  };
  document.querySelectorAll('[data-obj-scale]').forEach(function (el) {
    el.addEventListener('change', function () {
      scaleChange(el.getAttribute('data-obj-scale'), el.value);
    });
  });
  document.querySelectorAll('[data-obj-scale-range]').forEach(function (el) {
    el.addEventListener('change', function () {
      scaleChange(el.getAttribute('data-obj-scale-range'), el.value);
    });
  });
  var rotChange = function (uid, deg) {
    var v = parseFloat(String(deg).replace(',', '.'));
    if (!isFinite(v)) return;
    updatePlateObject(uid, function (o) {
      o.rot = ((Math.round(v) % 360) + 360) % 360;
    });
  };
  document.querySelectorAll('[data-obj-rot]').forEach(function (el) {
    el.addEventListener('change', function () {
      rotChange(el.getAttribute('data-obj-rot'), el.value);
    });
  });
  document.querySelectorAll('[data-obj-rot-range]').forEach(function (el) {
    el.addEventListener('change', function () {
      rotChange(el.getAttribute('data-obj-rot-range'), el.value);
    });
  });
  document.querySelectorAll('[data-obj-rotstep]').forEach(function (el) {
    el.addEventListener('click', function () {
      var parts = el.getAttribute('data-obj-rotstep').split('|');
      updatePlateObject(parts[0], function (o) {
        o.rot = (((o.rot || 0) + Number(parts[1])) % 360 + 360) % 360;
      });
    });
  });
  document.querySelectorAll('[data-obj-move]').forEach(function (el) {
    el.addEventListener('click', function () {
      var parts = el.getAttribute('data-obj-move').split('|');
      updatePlateObject(parts[0], function (o) {
        o.x = Math.max(0, Math.min(plate.w, o.x + Number(parts[1])));
        o.y = Math.max(0, Math.min(plate.d, o.y + Number(parts[2])));
      });
    });
  });
  document.querySelectorAll('[data-obj-size]').forEach(function (el) {
    el.addEventListener('click', function () {
      var parts = el.getAttribute('data-obj-size').split('|');
      updatePlateObject(parts[0], function (o) {
        var pct = Math.round((o.scale || 1) * 100) + Number(parts[1]);
        o.scale = Math.max(0.1, Math.min(4, pct / 100));
      });
    });
  });
  document.querySelectorAll('[data-obj-center]').forEach(function (el) {
    el.addEventListener('click', function () {
      updatePlateObject(el.getAttribute('data-obj-center'), function (o) {
        o.x = plate.w / 2; o.y = plate.d / 2;
      });
    });
  });
  document.querySelectorAll('[data-obj-copy]').forEach(function (el) {
    el.addEventListener('click', function () {
      var st = plateState();
      var src = st.objects.filter(function (o) {
        return o.uid === el.getAttribute('data-obj-copy');
      })[0];
      if (!src) return;
      var copy = JSON.parse(JSON.stringify(src));
      copy.uid = newId('obj');
      copy.x = Math.min(plate.w - 5, copy.x + 12);
      copy.y = Math.min(plate.d - 5, copy.y + 12);
      st.objects.push(copy);
      savePlateState(st);
      plateSelectedUid = copy.uid;
      refreshPlate();
    });
  });
  document.querySelectorAll('[data-obj-delete]').forEach(function (el) {
    el.addEventListener('click', function () {
      var uid = el.getAttribute('data-obj-delete');
      var st = plateState();
      st.objects = st.objects.filter(function (o) { return o.uid !== uid; });
      savePlateState(st);
      if (plateSelectedUid === uid) plateSelectedUid = null;
      refreshPlate();
    });
  });
}
function bindPlateCanvas() {
  var canvas = document.getElementById('plate-canvas');
  if (!canvas || !canvas.getContext) return;
  var pointers = new Map();
  var dragObj = null, lastPinch = 0, lastMid = null, lastAngle = 0;
  var moved = false;
  function localPos(e) {
    var rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }
  function hitObject(pos, plate) {
    var items = plateItemsWithGeo(plateState());
    var size = plateCanvasSize || { w: canvas.clientWidth,
      h: canvas.clientHeight };
    for (var i = items.length - 1; i >= 0; i--) {
      var it = items[i];
      if (!it.bbox) continue;
      var bb = it.bbox, z1 = Math.max(bb.sizeZ, 4);
      var pts = [];
      [[bb.minX, bb.minY, 0], [bb.maxX, bb.minY, 0],
       [bb.maxX, bb.maxY, 0], [bb.minX, bb.maxY, 0],
       [bb.minX, bb.minY, z1], [bb.maxX, bb.minY, z1],
       [bb.maxX, bb.maxY, z1], [bb.minX, bb.maxY, z1]
      ].forEach(function (p) {
        pts.push(plateProjectPoint(p[0], p[1], p[2], plate,
          plateCam, size.w, size.h));
      });
      var xs = pts.map(function (p) { return p[0]; });
      var ys = pts.map(function (p) { return p[1]; });
      if (pos[0] >= Math.min.apply(null, xs) - 8 &&
          pos[0] <= Math.max.apply(null, xs) + 8 &&
          pos[1] >= Math.min.apply(null, ys) - 8 &&
          pos[1] <= Math.max.apply(null, ys) + 8) {
        return it.obj;
      }
    }
    return null;
  }
  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, localPos(e));
    moved = false;
    if (pointers.size === 1) {
      var plate = PLATE_PRINTERS[platePrinterKey()];
      dragObj = null; /* Handy: nur Ansicht drehen, nichts anfassen */
    }
    lastPinch = 0; lastMid = null; lastAngle = 0;
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    var prev = pointers.get(e.pointerId);
    var now = localPos(e);
    pointers.set(e.pointerId, now);
    var plate = PLATE_PRINTERS[platePrinterKey()];
    if (Math.abs(now[0] - prev[0]) + Math.abs(now[1] - prev[1]) > 1) {
      moved = true;
    }
    if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      var dist = Math.hypot(pts[0][0] - pts[1][0],
        pts[0][1] - pts[1][1]);
      var mid = [(pts[0][0] + pts[1][0]) / 2,
        (pts[0][1] + pts[1][1]) / 2];
      var angle = Math.atan2(pts[1][1] - pts[0][1],
        pts[1][0] - pts[0][0]);
      if (lastPinch > 0) {
        plateCam.zoom = Math.max(0.45, Math.min(4,
          plateCam.zoom * dist / lastPinch));
      }
      if (lastAngle) {
        var da = angle - lastAngle;
        if (da > Math.PI) da -= Math.PI * 2;
        if (da < -Math.PI) da += Math.PI * 2;
        plateCam.yaw += da;
        plateCam.mode = 'frei';
      }
      if (lastMid) {
        plateCam.panX += (mid[0] - lastMid[0]) * 0.35;
        plateCam.panY += (mid[1] - lastMid[1]) * 0.35;
      }
      lastPinch = dist; lastMid = mid; lastAngle = angle;
      dragObj = null;
      drawPlate();
      return;
    }
    if (dragObj) {
      var d = screenDeltaToPlate(now[0] - prev[0],
        now[1] - prev[1], dragObj, plate);
      dragObj.x = Math.max(0, Math.min(plate.w, dragObj.x + d[0]));
      dragObj.y = Math.max(0, Math.min(plate.d, dragObj.y + d[1]));
      drawPlate();
    } else {
      /* Leere Fläche ziehen = Kamera drehen. Objekt ziehen bleibt
         Verschieben, große Pfeile bleiben im Einfach-Modus. */
      plateCam.yaw += (now[0] - prev[0]) * 0.008;
      plateCam.pitch = Math.max(0.04, Math.min(1.52,
        plateCam.pitch + (now[1] - prev[1]) * 0.006));
      plateCam.mode = 'frei';
      drawPlate();
    }
  });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoomPlate(e.deltaY < 0 ? 1.12 : 0.89);
  }, { passive: false });
  function endPointer(e) {
    pointers.delete(e.pointerId);
    lastPinch = 0; lastMid = null; lastAngle = 0;
    if (dragObj && moved) {
      var st = plateState();
      var obj = st.objects.filter(function (o) {
        return o.uid === dragObj.uid;
      })[0];
      if (obj) { obj.x = dragObj.x; obj.y = dragObj.y; }
      savePlateState(st);
      dragObj = null;
      refreshPlate();
    } else if (dragObj) {
      dragObj = null;
      refreshPlate();
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
}

/* Platte zu einer STL zusammenführen und über die Bridge ablegen.
   Liefert {slicePath, name, objects, warnings} für den Slicer. */
async function preparePlateSlice(printerKey) {
  var st = plateState();
  if (!st.objects.length) throw new Error('Die Platte ist leer.');
  var plate = PLATE_PRINTERS[printerKey] || PLATE_PRINTERS.s1;
  var items = [];
  for (var i = 0; i < st.objects.length; i++) {
    var obj = st.objects[i];
    var geo = await loadPlateGeo(obj.source);
    items.push({ obj: obj, geo: geo, bbox: objectBBox(geo, obj) });
  }
  var warnings = plateWarnings(items.map(function (it) {
    return { uid: it.obj.uid, bbox: it.bbox };
  }), plate);
  if (warnings.outside.length) {
    throw new Error('Mindestens ein Objekt ragt über die ' +
      plate.w + ' × ' + plate.d + ' mm Platte hinaus. Bitte auf ' +
      'der Platte zurechtrücken oder kleiner skalieren.');
  }
  var merged = mergePlateStl(items, plate);
  if (!window.Android || !Android.savePlateModel) {
    throw new Error('Platten-Datei kann in dieser Umgebung nicht ' +
      'abgelegt werden.');
  }
  var saved = JSON.parse(Android.savePlateModel(
    bufferToBase64(merged.buffer), 'Druckplatte.stl') || '{}');
  if (saved.error || !saved.internalName) {
    throw new Error(saved.error || 'Platten-Datei konnte nicht ' +
      'gespeichert werden.');
  }
  return {
    slicePath: 'imports/' + saved.internalName,
    name: 'Druckplatte_' + st.objects.length + '_Objekte.stl',
    triangles: merged.triangles,
    warnings: warnings,
    objects: st.objects.map(function (o) {
      return { name: prettyName(o.source.name), slot: o.slot || '1' };
    })
  };
}

/* ---------- G-Code-Schichtvorschau (Overlay) ---------- */
/* source: {title, size, readChunk(offset,length)->Base64,
   printerKey, material} */
var gcodePreviewToken = 0;
function closeGcodePreview() {
  gcodePreviewToken++;
  var el = document.getElementById('gcode-preview');
  if (el && el.parentNode) el.parentNode.removeChild(el);
}
async function openGcodePreview(source) {
  closeGcodePreview();
  var token = ++gcodePreviewToken;
  var maxBytes = 96 * 1024 * 1024;
  var overlay = document.createElement('div');
  overlay.className = 'gcode-overlay';
  overlay.id = 'gcode-preview';
  overlay.innerHTML =
    '<div class="gcode-head"><span class="grow">' +
    '<div class="eyebrow">G-Code-Vorschau</div>' +
    '<h2>' + esc(source.title || 'G-Code') + '</h2>' +
    '<div class="meta" id="gp-meta">' +
    (source.size ? fmtSize(source.size) + ' · ' : '') +
    'wird gelesen …</div></span>' +
    '<button class="icon-btn" id="gp-close" ' +
    'aria-label="Vorschau schließen">✕</button></div>' +
    '<div class="progress-wrap on" id="gp-progress-wrap">' +
    '<div class="progress-bar"><div class="progress-fill" ' +
    'id="gp-progress-fill"></div></div>' +
    '<div class="progress-text" id="gp-progress-text">Start …</div>' +
    '<div class="actions"><button class="btn" id="gp-cancel">' +
    'Abbrechen</button></div></div>' +
    '<div id="gp-body" style="display:none">' +
    '<div class="plate-wrap gcode-wrap"><canvas id="gp-canvas"></canvas>' +
    '<div class="hint">Ziehen: verschieben · Pinch: zoomen</div></div>' +
    '<div class="gp-layer-row"><button class="btn" id="gp-prev" ' +
    'aria-label="Schicht zurück">‹</button>' +
    '<div class="gp-layer-label" id="gp-layer-label">Schicht –</div>' +
    '<button class="btn" id="gp-next" ' +
    'aria-label="Schicht weiter">›</button></div>' +
    '<input type="range" class="big-range" id="gp-slider" min="0" ' +
    'max="0" step="1" value="0" aria-label="Schicht auswählen">' +
    '<div class="actions plate-zoom">' +
    '<button class="btn" id="gp-play">▶ Abspielen</button>' +
    '<button class="btn" id="gp-zoom-out" aria-label="Verkleinern">−</button>' +
    '<button class="btn" id="gp-fit">Einpassen</button>' +
    '<button class="btn" id="gp-zoom-in" aria-label="Vergrößern">+</button>' +
    '</div>' +
    '<label class="gp-toggle"><input type="checkbox" id="gp-travel"> ' +
    'Leerfahrten zeigen</label>' +
    '<label class="gp-toggle"><input type="checkbox" id="gp-below" ' +
    'checked> Schicht darunter schwach zeigen</label>' +
    '<div class="gp-legend" id="gp-legend"></div>' +
    '<p class="form-note" id="gp-note"></p></div>';
  document.body.appendChild(overlay);
  var $ = function (id) { return document.getElementById(id); };
  $('gp-close').addEventListener('click', closeGcodePreview);
  $('gp-cancel').addEventListener('click', closeGcodePreview);
  if (source.size && source.size > maxBytes) {
    $('gp-progress-text').textContent = 'Datei ist ' +
      fmtSize(source.size) + ' groß – die Vorschau geht bis ' +
      fmtSize(maxBytes) + '. Bitte am PC prüfen.';
    return;
  }
  /* In Häppchen lesen + parsen, UI bleibt bedienbar */
  var parser = createGcodeParser({});
  var decoder = new TextDecoder('utf-8');
  var offset = 0, chunkSize = 256 * 1024;
  var total = source.size || 0;
  try {
    while (true) {
      if (token !== gcodePreviewToken) return; /* abgebrochen */
      var b64 = source.readChunk(offset, chunkSize);
      if (!b64) break;
      var bytes = new Uint8Array(base64ToBuffer(b64));
      if (!bytes.length) break;
      parser.push(decoder.decode(bytes, { stream: true }));
      offset += bytes.length;
      var pct = total ? Math.min(100, Math.round(offset / total * 100)) : 0;
      $('gp-progress-fill').style.width = pct + '%';
      $('gp-progress-text').textContent = pct + ' % · ' +
        fmtSize(offset) + (total ? ' von ' + fmtSize(total) : '') +
        ' gelesen';
      if (bytes.length < chunkSize) break;
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
    }
    parser.push(decoder.decode());
  } catch (err) {
    if (token !== gcodePreviewToken) return;
    $('gp-progress-text').textContent =
      'G-Code konnte nicht gelesen werden: ' + (err.message || err);
    return;
  }
  if (token !== gcodePreviewToken) return;
  var result = parser.finish();
  if (!result.layers.length || !result.totalSegments) {
    $('gp-progress-text').textContent =
      'Keine druckbaren Schichten in der Datei gefunden.';
    return;
  }
  $('gp-progress-wrap').style.display = 'none';
  $('gp-body').style.display = '';
  $('gp-meta').textContent =
    (source.size ? fmtSize(source.size) + ' · ' : '') +
    result.layers.length + ' Schichten · ' +
    result.totalSegments.toLocaleString('de-DE') + ' Linien' +
    (result.tools.length > 1
      ? ' · Werkzeugwechsel: ' + result.tools.join(', ') : '');
  $('gp-note').textContent =
    (result.simplified
      ? 'Große Datei: Linien wurden für die Vorschau vereinfacht ' +
        '(ausgedünnt), die Druckdatei selbst ist unverändert. '
      : '') +
    (result.arcs
      ? 'Bögen (G2/G3) werden als gerade Linien gezeigt. ' : '') +
    'Farben kommen aus den ;TYPE:-Kommentaren der Datei; ohne ' +
    'Kommentare wird nur Extrusion von Leerfahrten unterschieden.';
  $('gp-legend').innerHTML = GCODE_LINE_TYPES
    .filter(function (t) {
      return result.typesPresent.indexOf(t[0]) >= 0;
    })
    .map(function (t) {
      return '<span class="ace-slot"><span class="ace-color" ' +
        'style="background:' + t[2] + '"></span>' + t[1] + '</span>';
    }).join('');
  if (typeof DruckVerlauf !== 'undefined') {
    DruckVerlauf.add({
      type: 'gcode-vorschau', fileName: source.title || '',
      printer: source.printerKey ? printerNameFor(source.printerKey) : '',
      material: source.material || '', result: 'unbekannt',
      source: 'app',
      note: result.layers.length + ' Schichten angesehen'
    });
  }
  bindGcodeCanvas(result);
}
function bindGcodeCanvas(result) {
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('gp-canvas');
  var slider = $('gp-slider');
  var layers = result.layers;
  var current = 0;
  var view = null;
  var playTimer = null;
  slider.max = String(layers.length - 1);
  slider.value = '0';
  function fitView() {
    var b = result.bounds;
    var w = canvas.clientWidth, h = canvas.clientHeight;
    var bw = Math.max(10, b.maxX - b.minX + 10);
    var bh = Math.max(10, b.maxY - b.minY + 10);
    var scale = Math.min(w / bw, h / bh);
    view = { scale: scale,
      ox: (w - (b.maxX - b.minX) * scale) / 2 - b.minX * scale,
      oy: (h - (b.maxY - b.minY) * scale) / 2 + b.maxY * scale };
  }
  function drawLayer(ctx, layer, alpha, showTravel) {
    var seg = layer.seg;
    var byType = {};
    for (var i = 0; i < seg.length; i += 5) {
      var t = seg[i + 4];
      if (!showTravel && GCODE_LINE_TYPES[t][0] === 'travel') continue;
      (byType[t] = byType[t] || []).push(i);
    }
    Object.keys(byType).forEach(function (t) {
      var type = GCODE_LINE_TYPES[Number(t)];
      ctx.strokeStyle = type[2];
      ctx.globalAlpha = type[0] === 'travel' ? alpha * 0.55 : alpha;
      ctx.lineWidth = type[0] === 'travel'
        ? 1 : Math.max(1, Math.min(5, 0.45 * view.scale));
      ctx.beginPath();
      byType[t].forEach(function (i) {
        ctx.moveTo(view.ox + seg[i] * view.scale,
                   view.oy - seg[i + 1] * view.scale);
        ctx.lineTo(view.ox + seg[i + 2] * view.scale,
                   view.oy - seg[i + 3] * view.scale);
      });
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  function draw() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    if (!view) fitView();
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = themeColor('--viewer-bg', '#f3efe0');
    ctx.fillRect(0, 0, w, h);
    /* 10-mm-Raster */
    ctx.strokeStyle = themeColor('--grid-line', 'rgba(0,0,0,.08)');
    ctx.lineWidth = 1;
    var b = result.bounds;
    for (var gx = Math.floor(b.minX / 10) * 10; gx <= b.maxX; gx += 10) {
      ctx.beginPath();
      ctx.moveTo(view.ox + gx * view.scale, 0);
      ctx.lineTo(view.ox + gx * view.scale, h);
      ctx.stroke();
    }
    for (var gy = Math.floor(b.minY / 10) * 10; gy <= b.maxY; gy += 10) {
      ctx.beginPath();
      ctx.moveTo(0, view.oy - gy * view.scale);
      ctx.lineTo(w, view.oy - gy * view.scale);
      ctx.stroke();
    }
    var showTravel = $('gp-travel').checked;
    if ($('gp-below').checked && current > 0) {
      drawLayer(ctx, layers[current - 1], 0.22, false);
    }
    drawLayer(ctx, layers[current], 1, showTravel);
    var zText = layers[current].z
      ? ' · Z ' + layers[current].z.toFixed(2).replace('.', ',') + ' mm'
      : '';
    $('gp-layer-label').textContent = 'Schicht ' + (current + 1) +
      ' von ' + layers.length + zText;
    if (Number(slider.value) !== current) slider.value = String(current);
  }
  function setLayer(n) {
    current = Math.max(0, Math.min(layers.length - 1, n));
    draw();
  }
  slider.addEventListener('input', function () {
    setLayer(Number(slider.value));
  });
  $('gp-prev').addEventListener('click', function () {
    setLayer(current - 1);
  });
  $('gp-next').addEventListener('click', function () {
    setLayer(current + 1);
  });
  $('gp-travel').addEventListener('change', draw);
  $('gp-below').addEventListener('change', draw);
  $('gp-fit').addEventListener('click', function () {
    view = null; draw();
  });
  function zoom(factor) {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    view.ox = w / 2 - (w / 2 - view.ox) * factor;
    view.oy = h / 2 - (h / 2 - view.oy) * factor;
    view.scale *= factor;
    draw();
  }
  $('gp-zoom-in').addEventListener('click', function () { zoom(1.35); });
  $('gp-zoom-out').addEventListener('click', function () {
    zoom(1 / 1.35);
  });
  $('gp-play').addEventListener('click', function () {
    if (playTimer) {
      clearInterval(playTimer); playTimer = null;
      $('gp-play').textContent = '▶ Abspielen';
      return;
    }
    if (current >= layers.length - 1) current = 0;
    $('gp-play').textContent = '⏸ Pause';
    var stepMs = Math.max(40, Math.min(400,
      Math.round(20000 / layers.length)));
    playTimer = setInterval(function () {
      if (!document.getElementById('gp-canvas')) {
        clearInterval(playTimer); playTimer = null; return;
      }
      if (current >= layers.length - 1) {
        clearInterval(playTimer); playTimer = null;
        var btn = $('gp-play');
        if (btn) btn.textContent = '▶ Abspielen';
        return;
      }
      setLayer(current + 1);
    }, stepMs);
  });
  var pointers = new Map();
  var lastPinch = 0, lastMid = null;
  function localPos(e) {
    var rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }
  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, localPos(e));
    lastPinch = 0; lastMid = null;
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId) || !view) return;
    var prev = pointers.get(e.pointerId);
    var now = localPos(e);
    pointers.set(e.pointerId, now);
    if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      var dist = Math.hypot(pts[0][0] - pts[1][0],
        pts[0][1] - pts[1][1]);
      var mid = [(pts[0][0] + pts[1][0]) / 2,
                 (pts[0][1] + pts[1][1]) / 2];
      if (lastPinch > 0) {
        var factor = dist / lastPinch;
        view.ox = mid[0] - (mid[0] - view.ox) * factor;
        view.oy = mid[1] - (mid[1] - view.oy) * factor;
        view.scale *= factor;
      }
      if (lastMid) {
        view.ox += mid[0] - lastMid[0];
        view.oy += mid[1] - lastMid[1];
      }
      lastPinch = dist; lastMid = mid;
    } else {
      view.ox += now[0] - prev[0];
      view.oy += now[1] - prev[1];
    }
    draw();
  });
  function endPointer(e) {
    pointers.delete(e.pointerId);
    lastPinch = 0; lastMid = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  var onResize = function () {
    /* Vorschau geschlossen: Listener + grosse Schichtdaten loslassen,
       statt bei jedem Oeffnen einen weiteren zu sammeln. */
    if (!canvas.isConnected) {
      window.removeEventListener('resize', onResize);
      if (playTimer) { clearInterval(playTimer); playTimer = null; }
      return;
    }
    draw();
  };
  window.addEventListener('resize', onResize);
  draw();
}
