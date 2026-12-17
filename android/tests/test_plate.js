'use strict';
/* Etappe B: G-Code-Parser (Schichten/Z/Linienarten), Platten-
   Transformationen (Rotation/Skalierung/Position/Bounding-Box/
   Kollision/außerhalb), STL-Merge, ACE-Zuordnung/Material-Warnung. */
const fs = require('fs');
const path = require('path');
const plate = require('../assets/www/plate.js');
const parser = require('../assets/www/parser.js');

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 0.01);

/* ---------- G-Code-Parser: Orca-Kommentare ---------- */
const orca = [
  'M82 ;absolute extrusion mode',
  'G92 E0',
  ';LAYER_CHANGE', ';Z:0.2', ';HEIGHT:0.2',
  ';TYPE:Skirt', 'G1 X10 Y10 F3000', 'G1 X20 Y10 E0.5',
  ';TYPE:Outer wall', 'G1 X20 Y20 E1.0', 'G1 X10 Y20 E1.5',
  ';TYPE:Sparse infill', 'G0 X12 Y12', 'G1 X18 Y18 E2.0',
  ';LAYER_CHANGE', ';Z:0.48', ';HEIGHT:0.28',
  ';TYPE:Inner wall', 'G1 X11 Y11 E2.2', 'G1 X19 Y11 E2.6',
  ';TYPE:Support', 'G1 X5 Y5 E2.8',
  ';TYPE:Bridge', 'G1 X6 Y5 E2.9',
  'T1', ';TYPE:Top surface', 'G1 X12 Y12 E3.1'
].join('\n');
const r = plate.parseGcodeText(orca);
check('Parser: 2 Schichten aus LAYER_CHANGE', r.layers.length === 2);
check('Parser: Z-Höhen 0,2 / 0,48',
  near(r.layers[0].z, 0.2) && near(r.layers[1].z, 0.48));
check('Parser: Linienarten erkannt',
  ['skirt', 'outer', 'infill', 'inner', 'support', 'bridge', 'skin',
   'travel'].every(t => r.typesPresent.includes(t)));
check('Parser: Werkzeugwechsel T1 gesehen',
  r.tools.length === 1 && r.tools[0] === 1);
check('Parser: Bounds aus Extrusion',
  near(r.bounds.minX, 5) && near(r.bounds.maxX, 20));
const outerSegs = [];
for (let i = 0; i < r.layers[0].seg.length; i += 5) {
  if (plate.GCODE_LINE_TYPES[r.layers[0].seg[i + 4]][0] === 'outer') {
    outerSegs.push(r.layers[0].seg.slice(i, i + 4));
  }
}
check('Parser: Außenwand-Segmente mit Koordinaten',
  outerSegs.length === 2 && near(outerSegs[0][0], 20) &&
  near(outerSegs[0][3], 20));

/* Häppchen-Parser: Zeilen an Chunk-Grenzen */
const p = plate.createGcodeParser({});
for (let i = 0; i < orca.length; i += 7) p.push(orca.slice(i, i + 7));
const chunked = p.finish();
check('Parser: Chunk-Grenzen egal',
  chunked.layers.length === 2 &&
  chunked.totalSegments === r.totalSegments);

/* Ohne Kommentare: Extrusion vs. Leerfahrt, Schichten über Z */
const plain = [
  'M83', 'G1 Z0.2 F600', 'G1 X10 Y10 F3000', 'G1 X20 Y10 E0.5',
  'G0 X30 Y30', 'G1 X40 Y30 E0.5',
  'G1 Z0.48', 'G1 X10 Y10 E0.5', 'G1 X20 Y10 E0.5'
].join('\n');
const rp = plate.parseGcodeText(plain);
check('Parser ohne Kommentare: 2 Schichten über Z',
  rp.layers.length === 2 && near(rp.layers[1].z, 0.48));
check('Parser ohne Kommentare: Extrusion + Leerfahrt',
  rp.typesPresent.includes('other') &&
  rp.typesPresent.includes('travel'));

/* Prusa-Stil ;LAYER: / ;TYPE:WALL-OUTER */
const prusa = ';LAYER:0\n;TYPE:WALL-OUTER\nG1 X1 Y1 E0.1\n' +
  'G1 X9 Y1 E0.5\n;LAYER:1\n;TYPE:FILL\nG1 X2 Y2 E0.7\nG1 X8 Y2 E1.0';
const rpr = plate.parseGcodeText(prusa);
check('Parser Prusa-Stil: Schichten + WALL-OUTER=Außenwand',
  rpr.layers.length === 2 && rpr.typesPresent.includes('outer') &&
  rpr.typesPresent.includes('infill'));

/* Vereinfachung bei vielen Segmenten */
let big = ';LAYER_CHANGE\n;Z:0.2\n;TYPE:Outer wall\nG1 X0 Y0\n';
for (let i = 1; i <= 5000; i++) {
  big += 'G1 X' + (i % 100) + ' Y' + (i % 50) + ' E' + i + '\n';
}
const rb = plate.parseGcodeText(big, { maxSegmentsPerLayer: 500 });
check('Parser: große Schicht wird vereinfacht statt zu wachsen',
  rb.simplified && rb.layers[0].seg.length / 5 <= 600);

/* ---------- Transformationen / Bounding-Box ---------- */
const geoBox = { min: [-45, -30, 0], max: [45, 30, 32],
                 size: [90, 60, 32] };
let bb = plate.objectBBox(geoBox, { x: 125, y: 125, rot: 0, scale: 1 });
check('BBox: 90×60 mittig auf 250er Platte',
  near(bb.minX, 80) && near(bb.maxX, 170) && near(bb.w, 90) &&
  near(bb.d, 60) && near(bb.sizeZ, 32));
bb = plate.objectBBox(geoBox, { x: 125, y: 125, rot: 90, scale: 1 });
check('BBox: 90° Drehung tauscht B/T',
  near(bb.w, 60) && near(bb.d, 90));
bb = plate.objectBBox(geoBox, { x: 125, y: 125, rot: 0, scale: 0.5 });
check('BBox: 50 % Skalierung', near(bb.w, 45) && near(bb.sizeZ, 16));
bb = plate.objectBBox(geoBox, { x: 125, y: 125, rot: 45, scale: 1 });
check('BBox: 45° Drehung größer als Grundfläche',
  bb.w > 100 && near(bb.w, bb.d));

const plate250 = plate.PLATE_PRINTERS.s1;
check('Plattengrößen S1/K3/i3',
  plate250.w === 250 && plate.PLATE_PRINTERS.k3v2.w === 255 &&
  plate.PLATE_PRINTERS.i3.w === 210);
let warn = plate.plateWarnings([
  { uid: 'a', bbox: plate.objectBBox(geoBox,
      { x: 60, y: 125, rot: 0, scale: 1 }) },
  { uid: 'b', bbox: plate.objectBBox(geoBox,
      { x: 200, y: 125, rot: 0, scale: 1 }) }
], plate250);
check('Warnung: getrennt = keine Kollision, nichts außerhalb',
  !warn.collisions.length && !warn.outside.length);
warn = plate.plateWarnings([
  { uid: 'a', bbox: plate.objectBBox(geoBox,
      { x: 100, y: 125, rot: 0, scale: 1 }) },
  { uid: 'b', bbox: plate.objectBBox(geoBox,
      { x: 150, y: 125, rot: 0, scale: 1 }) },
  { uid: 'c', bbox: plate.objectBBox(geoBox,
      { x: 240, y: 125, rot: 0, scale: 1 }) }
], plate250);
check('Warnung: Kollision a/b + c außerhalb',
  warn.collisions.length === 1 && warn.outside.join() === 'c');

/* Automatisch anordnen */
const items = [0, 1, 2].map(i => ({
  obj: { uid: 'o' + i, x: 125, y: 125, rot: 0, scale: 1 },
  bboxW: 90, bboxD: 60
}));
check('Auto-Anordnen: 3× 90×60 passt auf 250×250',
  plate.autoArrange(items, plate250, 4) === true);
const arranged = items.map(it => ({
  uid: it.obj.uid,
  bbox: plate.objectBBox(geoBox, it.obj)
}));
warn = plate.plateWarnings(arranged, plate250);
check('Auto-Anordnen: keine Kollision/Außerhalb danach',
  !warn.collisions.length && !warn.outside.length);

/* ---------- STL-Merge mit echten Modellen ---------- */
async function mergeTest() {
  const dir = path.join(__dirname, '..', 'assets', 'models',
    'aufbewahrungsbox');
  const load = async name => {
    const b = fs.readFileSync(path.join(dir, name));
    return parser.parseModel(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), name);
  };
  const box = await load('box_90x60x32.stl');
  const deckel = await load('deckel_90x60.stl');
  const merged = plate.mergePlateStl([
    { geo: box, obj: { x: 65, y: 125, rot: 0, scale: 1, slot: '1' } },
    { geo: deckel,
      obj: { x: 185, y: 125, rot: 90, scale: 0.5, slot: '2' } }
  ], plate250);
  check('Merge: Dreieckszahl = Summe',
    merged.triangles === box.triangles + deckel.triangles);
  check('Merge: Binär-STL Größe 84 + n*50',
    merged.buffer.byteLength === 84 + merged.triangles * 50);
  check('Merge: Unterkante auf Z=0, Höhe = Box (32 mm)',
    near(merged.bbox.min[2], 0) && near(merged.bbox.max[2], 32, 0.1));
  /* Plattenmitte = Ursprung: Box-Mitte 65 -> -60, halbe Breite 45 */
  check('Merge: Position relativ zur Plattenmitte',
    near(merged.bbox.min[0], -105, 0.1));
  /* Deckel 90×60, 50 %, 90° gedreht: BBox 30×45, Mitte 185->60 */
  check('Merge: Rotation+Skalierung in BBox',
    near(merged.bbox.max[0], 75, 0.1) &&
    near(merged.bbox.size[1], 60, 0.1));
  const reparsed = parser.parseSTL(merged.buffer);
  check('Merge: Ergebnis wieder als STL lesbar',
    reparsed.triangles === merged.triangles &&
    near(reparsed.size[0], merged.bbox.size[0], 0.1));
  check('Merge: Base64-Länge plausibel',
    plate.bufferToBase64(merged.buffer).length >
      merged.buffer.byteLength);
  /* 3MF-Objekt über Parser in Dreiecke überführen */
  const mf = await load('aufbewahrungsbox_90x60x32.3mf');
  const merged3mf = plate.mergePlateStl([
    { geo: mf, obj: { x: 125, y: 125, rot: 0, scale: 0.5 } }
  ], plate250);
  check('Merge: 3MF-Geometrie skaliert zusammengeführt',
    merged3mf.triangles === mf.triangles &&
    near(merged3mf.bbox.size[2], mf.size[2] * 0.5, 0.1));
}

/* ---------- ACE-Zuordnung ---------- */
check('Slot-Label extern/Slot',
  plate.slotLabel('extern') === 'Externe Spule' &&
  plate.slotLabel('2') === 'ACE-Slot 2');
const aceSlots = [
  { slot: 1, material: 'PETG', color: '#111111', remaining: 80 },
  { slot: 2, material: 'PLA', color: '#ff0000', remaining: 50 }
];
check('ACE-Info aus LAN-Status',
  plate.aceSlotInfo(aceSlots, '2').material === 'PLA' &&
  plate.aceSlotInfo(aceSlots, 'extern') === null &&
  plate.aceSlotInfo(null, '1') === null);
check('Material-Match',
  plate.materialMatches('PETG', 'PETG') &&
  !plate.materialMatches('PLA', 'PETG') &&
  plate.materialMatches('', 'PETG'));
let aw = plate.aceWarnings(
  [{ name: 'Box', slot: '2' }], 'PETG', aceSlots);
check('ACE-Warnung: PLA im Slot, PETG gesliced',
  aw.length === 1 && aw[0].includes('PLA'));
aw = plate.aceWarnings(
  [{ name: 'Box', slot: '1' }, { name: 'Deckel', slot: '2' }],
  'PETG', aceSlots);
check('ACE-Warnung: mehrere Slots ehrlich kein Farbwechsel',
  aw.some(w => w.includes('keinen echten Farbwechsel')) &&
  aw.some(w => w.includes('PLA')));
aw = plate.aceWarnings([{ name: 'Box', slot: '1' }], 'PETG', aceSlots);
check('ACE: passender Slot = keine Warnung', aw.length === 0);
aw = plate.aceWarnings(
  [{ name: 'Box', slot: '1' }, { name: 'Deckel', slot: '1' }],
  'PETG', null);
check('ACE: gleicher Slot ohne Status = keine Warnung', aw.length === 0);
check('Zuordnungstext für Cloud/LAN',
  plate.aceAssignmentText({ objects: [
    { name: 'Box', slot: '1' }, { name: 'Deckel', slot: 'extern' }] })
    === 'Box → ACE-Slot 1; Deckel → Externe Spule' &&
  plate.aceAssignmentText({ objects: [{ name: 'Box', slot: '1' }] })
    === '');

mergeTest().then(() => {
  console.log('Platten-Test: ' +
    (failures ? failures + ' Fehler' : 'alle Prüfungen ok'));
  if (failures) process.exit(1);
}).catch(err => {
  console.log('FEHLER Merge-Test: ' + (err && err.stack || err));
  process.exit(1);
});
