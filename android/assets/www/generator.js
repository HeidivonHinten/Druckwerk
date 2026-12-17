'use strict';
/* Teile-Generator: parametrische Haushalts-/Werkstattteile statt
   FreeCAD/MakerWorld. Geometrie wird selbst erzeugt (CSG-frei:
   Extrusionen mit Löchern, Schalen, Ringe, Omega-Profile mit
   Nahtstellen), als wasserdichte/manifold STL (jede Kante genau
   2 Dreiecke, entgegengesetzt orientiert, Volumen > 0).
   Einteilig, gerade Kanten, flach auf dem Bett, kein Brim nötig,
   PETG-tauglich. Alle Maße in mm. Keine neue Engine/Library,
   kein Konto, keine Cloud, offline.
   Reine Logik ist Node-testbar (tests/test_generator.js), die
   Oberfläche nutzt store/esc/app aus app.js + library.js. */

/* ---------- Druckbetten (wie PLATE_PRINTERS in plate.js) ---------- */
var GEN_BEDS = {
  s1: { name: 'Kobra S1 Combo', w: 250, d: 250 },
  k3v2: { name: 'Kobra 3 V2', w: 255, d: 255 },
  i3: { name: 'i3 Mega S', w: 210, d: 210 }
};

/* ---------- Mesh-Grundlagen ---------- */
function genMesh() { return { tris: [] }; }
function genTri(mesh, a, b, c) { mesh.tris.push([a, b, c]); }
function genQuad(mesh, a, b, c, d) {
  /* a-b-c-d der Reihe nach um die Fläche */
  genTri(mesh, a, b, c); genTri(mesh, a, c, d);
}
function genLoopStrip(mesh, loopA, loopB, flip) {
  var n = loopA.length;
  for (var i = 0; i < n; i++) {
    var j = (i + 1) % n;
    if (flip) genQuad(mesh, loopA[i], loopB[i], loopB[j], loopA[j]);
    else genQuad(mesh, loopA[i], loopA[j], loopB[j], loopB[i]);
  }
}
function genFan(mesh, loop, flip) {
  for (var i = 1; i + 1 < loop.length; i++) {
    if (flip) genTri(mesh, loop[0], loop[i + 1], loop[i]);
    else genTri(mesh, loop[0], loop[i], loop[i + 1]);
  }
}
function genTransform(mesh, fn) {
  mesh.tris = mesh.tris.map(function (t) {
    return [fn(t[0]), fn(t[1]), fn(t[2])];
  });
  return mesh;
}
function genTranslate(mesh, dx, dy, dz) {
  return genTransform(mesh, function (p) {
    return [p[0] + dx, p[1] + dy, p[2] + dz];
  });
}
function genMeshStats(mesh) {
  var min = [Infinity, Infinity, Infinity];
  var max = [-Infinity, -Infinity, -Infinity];
  var volume = 0;
  mesh.tris.forEach(function (t) {
    t.forEach(function (p) {
      for (var a = 0; a < 3; a++) {
        if (p[a] < min[a]) min[a] = p[a];
        if (p[a] > max[a]) max[a] = p[a];
      }
    });
    var a = t[0], b = t[1], c = t[2];
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  });
  return {
    triangles: mesh.tris.length, volume: volume,
    min: min, max: max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2,
      (min[2] + max[2]) / 2]
  };
}
/* Manifold-Prüfung: jede ungerichtete Kante genau 2 Dreiecke,
   gerichtet entgegengesetzt (konsistente Außen-Normalen). */
function genCheckManifold(mesh) {
  var edges = {};
  var bad = 0;
  function key(p) {
    return p.map(function (v) {
      return Math.round(v * 10000) / 10000;
    }).join(',');
  }
  mesh.tris.forEach(function (t) {
    for (var i = 0; i < 3; i++) {
      var a = key(t[i]), b = key(t[(i + 1) % 3]);
      if (a === b) { bad++; continue; }
      var uk = a < b ? a + '|' + b : b + '|' + a;
      if (!edges[uk]) edges[uk] = [];
      edges[uk].push(a + '>' + b);
    }
  });
  var open = 0, inconsistent = 0;
  Object.keys(edges).forEach(function (uk) {
    var list = edges[uk];
    if (list.length !== 2) open++;
    else if (list[0] === list[1]) inconsistent++;
  });
  return { ok: open === 0 && inconsistent === 0 && bad === 0,
    openEdges: open, inconsistentEdges: inconsistent,
    degenerateEdges: bad, edgeCount: Object.keys(edges).length };
}

/* ---------- 2D-Hilfen ---------- */
function genSignedArea(pts) {
  var s = 0;
  for (var i = 0; i < pts.length; i++) {
    var a = pts[i], b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
function genCircleLoop(cx, cy, r, seg) {
  var pts = [];
  seg = seg || 32;
  for (var i = 0; i < seg; i++) {
    var a = i / seg * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}
function genRectLoop(x0, y0, x1, y1) {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}
/* Abgerundetes Rechteck, CCW, gleiche Punktzahl/ Reihenfolge für
   jede Größe (damit Außen-/Innen-Schleifen per Index verbinden). */
function genRoundedRectLoop(cx, cy, w, h, r, segPerCorner) {
  var seg = segPerCorner || 6;
  r = Math.max(0.05, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  var corners = [
    [cx + w / 2 - r, cy - h / 2 + r, -Math.PI / 2],
    [cx + w / 2 - r, cy + h / 2 - r, 0],
    [cx - w / 2 + r, cy + h / 2 - r, Math.PI / 2],
    [cx - w / 2 + r, cy - h / 2 + r, Math.PI]
  ];
  var pts = [];
  corners.forEach(function (c) {
    for (var i = 0; i <= seg; i++) {
      var a = c[2] + i / seg * Math.PI / 2;
      pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
    }
  });
  return pts;
}
function genLoop3D(loop, z, dx, dy) {
  return loop.map(function (p) {
    return [p[0] + (dx || 0), p[1] + (dy || 0), z];
  });
}

/* ---------- Triangulation: Ear-Clipping mit Löchern ----------
   Löcher werden per sichtbarer Brücke in die Außenkontur
   eingefügt. Kollineare Randpunkte (Nahtstellen) bleiben als
   eigene Kanten erhalten. */
function genPointInTri(p, a, b, c) {
  function sign(p1, p2, p3) {
    return (p1[0] - p3[0]) * (p2[1] - p3[1]) -
      (p2[0] - p3[0]) * (p1[1] - p3[1]);
  }
  var d1 = sign(p, a, b), d2 = sign(p, b, c), d3 = sign(p, c, a);
  var eps = 1e-9;
  return d1 > eps && d2 > eps && d3 > eps;
}
function genSegProperIntersect(p1, p2, p3, p4) {
  function orient(a, b, c) {
    var v = (b[0] - a[0]) * (c[1] - a[1]) -
      (b[1] - a[1]) * (c[0] - a[0]);
    return Math.abs(v) < 1e-10 ? 0 : (v > 0 ? 1 : -1);
  }
  var o1 = orient(p1, p2, p3), o2 = orient(p1, p2, p4);
  var o3 = orient(p3, p4, p1), o4 = orient(p3, p4, p2);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o3 !== 0;
}
function genPointInPolygon(p, poly) {
  var inside = false;
  for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    var xi = poly[i][0], yi = poly[i][1];
    var xj = poly[j][0], yj = poly[j][1];
    if ((yi > p[1]) !== (yj > p[1]) &&
        p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}
/* Triangulation nach dem Earcut-Verfahren (verkettete Liste,
   Loch-Brücken per Strahl, lokale Reparatur + Aufspalten als
   Fallback). Anpassung: kollineare Randpunkte werden NICHT
   entfernt, weil sie Nahtstellen zu Nachbarflächen sind und
   als eigene Kanten erhalten bleiben müssen. */
function genTriangulate(outerIn, holesIn) {
  var outer = outerIn.slice();
  if (genSignedArea(outer) < 0) outer.reverse();
  var holes = (holesIn || []).map(function (h) {
    var copy = h.slice();
    if (genSignedArea(copy) > 0) copy.reverse();
    return copy;
  });
  var points = outer.slice();
  var holeIndices = [];
  holes.forEach(function (h) {
    holeIndices.push(points.length);
    points = points.concat(h);
  });
  var data = [];
  points.forEach(function (pt) { data.push(pt[0], pt[1]); });
  var dim = 2;
  var triangles = [];

  function Node(i, x, y) {
    this.i = i; this.x = x; this.y = y;
    this.prev = null; this.next = null; this.steiner = false;
  }
  function insertNode(i, x, y, last) {
    var node = new Node(i, x, y);
    if (!last) { node.prev = node; node.next = node; }
    else {
      node.next = last.next; node.prev = last;
      last.next.prev = node; last.next = node;
    }
    return node;
  }
  function eliminateNode(p) {
    p.next.prev = p.prev; p.prev.next = p.next;
  }
  function area(p, q, r) {
    return (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
  }
  function equals(p1, p2) { return p1.x === p2.x && p1.y === p2.y; }
  function signedAreaFlat(start, end) {
    var sum = 0;
    for (var i = start, j = end - dim; i < end; i += dim) {
      sum += (data[j] - data[i]) * (data[i + 1] + data[j + 1]);
      j = i;
    }
    return sum;
  }
  function linkedList(start, end, clockwise) {
    var last = null, i;
    if (clockwise) {
      for (i = start; i < end; i += dim) {
        last = insertNode(i, data[i], data[i + 1], last);
      }
    } else {
      for (i = end - dim; i >= start; i -= dim) {
        last = insertNode(i, data[i], data[i + 1], last);
      }
    }
    if (last && equals(last, last.next)) {
      eliminateNode(last); last = last.next;
    }
    return last;
  }
  function filterPoints(start, end) {
    if (!start) return start;
    if (!end) end = start;
    var p = start, again;
    do {
      again = false;
      if (!p.steiner && equals(p, p.next)) {
        eliminateNode(p);
        p = end = p.prev;
        if (p === p.next) break;
        again = true;
      } else {
        p = p.next;
      }
    } while (again || p !== end);
    return end;
  }
  function pointInTriangle(ax, ay, bx, by, cx, cy, px, py) {
    return ((cx - px) * (ay - py) >= (ax - px) * (cy - py)) &&
      ((ax - px) * (by - py) >= (bx - px) * (ay - py)) &&
      ((bx - px) * (cy - py) >= (cx - px) * (by - py));
  }
  function isEar(ear) {
    var a = ear.prev, b = ear, c = ear.next;
    if (area(a, b, c) >= 0) return false;
    var p = ear.next.next;
    while (p !== ear.prev) {
      if (pointInTriangle(a.x, a.y, b.x, b.y, c.x, c.y, p.x, p.y) &&
          area(p.prev, p, p.next) >= 0) {
        return false;
      }
      p = p.next;
    }
    return true;
  }
  function locallyInside(a, b) {
    return area(a.prev, a, a.next) < 0 ?
      area(a, b, a.next) >= 0 && area(a, a.prev, b) >= 0 :
      area(a, b, a.prev) < 0 || area(a, a.next, b) < 0;
  }
  function sectorContainsSector(a, b) {
    return area(a.prev, a, b.prev) >= 0 &&
      area(b.next, a, a.next) >= 0;
  }
  function splitPolygon(a, b) {
    var a2 = new Node(a.i, a.x, a.y);
    var b2 = new Node(b.i, b.x, b.y);
    var an = a.next, bp = b.prev;
    a.next = b; b.prev = a;
    a2.next = an; an.prev = a2;
    b2.next = a2; a2.prev = b2;
    bp.next = b2; b2.prev = bp;
    return b2;
  }
  function findHoleBridge(hole, outerNode) {
    var p = outerNode;
    var hx = hole.x, hy = hole.y;
    var qx = -Infinity, m = null;
    do {
      if (hy <= p.y && hy >= p.next.y && p.next.y !== p.y) {
        var x = p.x + (hy - p.y) * (p.next.x - p.x) /
          (p.next.y - p.y);
        if (x <= hx && x > qx) {
          qx = x;
          if (x === hx) {
            if (hy === p.y) return p;
            if (hy === p.next.y) return p.next;
          }
          m = p.x < p.next.x ? p : p.next;
        }
      }
      p = p.next;
    } while (p !== outerNode);
    if (!m) return null;
    if (hx === qx) return m.prev;
    var stop = m, mx = m.x, my = m.y;
    var tanMin = Infinity, tan;
    p = m.next;
    while (p !== stop) {
      if (hx >= p.x && p.x >= mx && hx !== p.x &&
          pointInTriangle(
            hy < my ? hx : qx, hy, mx, my,
            hy < my ? qx : hx, hy, p.x, p.y)) {
        tan = Math.abs(hy - p.y) / (hx - p.x);
        if (locallyInside(p, hole) &&
            (tan < tanMin || (tan === tanMin &&
              (p.x > m.x || sectorContainsSector(m, p))))) {
          m = p; tanMin = tan;
        }
      }
      p = p.next;
    }
    return m;
  }
  function eliminateHole(hole, outerNode) {
    outerNode = findHoleBridge(hole, outerNode);
    if (outerNode) {
      var b = splitPolygon(outerNode, hole);
      filterPoints(outerNode, outerNode.next);
      return filterPoints(b, b.next);
    }
    return outerNode;
  }
  function getLeftmost(start) {
    var p = start, leftmost = start;
    do {
      if (p.x < leftmost.x) leftmost = p;
      p = p.next;
    } while (p !== start);
    return leftmost;
  }
  function eliminateHoles(dataLen, holeIdx, outerNode) {
    var queue = [];
    holeIdx.forEach(function (start, hi) {
      var end = hi < holeIdx.length - 1 ?
        holeIdx[hi + 1] * dim : dataLen;
      var list = linkedList(start * dim, end,
        signedAreaFlat(start * dim, end) < 0); /* Lochliste gegenläufig zur Außenliste */
      if (list === list.next) list.steiner = true;
      queue.push(getLeftmost(list));
    });
    queue.sort(function (a, b) { return a.x - b.x; });
    queue.forEach(function (hole) {
      outerNode = eliminateHole(hole, outerNode);
    });
    return outerNode;
  }
  function intersects(p1, q1, p2, q2) {
    var o1 = Math.sign(area(p1, q1, p2));
    var o2 = Math.sign(area(p1, q1, q2));
    var o3 = Math.sign(area(p2, q2, p1));
    var o4 = Math.sign(area(p2, q2, q1));
    if (o1 !== o2 && o3 !== o4) return true;
    function onSegment(p, q, r) {
      return q.x <= Math.max(p.x, r.x) && q.x >= Math.min(p.x, r.x) &&
        q.y <= Math.max(p.y, r.y) && q.y >= Math.min(p.y, r.y);
    }
    return (o1 === 0 && onSegment(p1, p2, q1)) ||
      (o2 === 0 && onSegment(p1, q2, q1)) ||
      (o3 === 0 && onSegment(p2, p1, q2)) ||
      (o4 === 0 && onSegment(p2, q1, q2));
  }
  function cureLocalIntersections(start) {
    var p = start;
    do {
      var a = p.prev, b = p.next.next;
      if (!equals(a, b) && intersects(a, p, p.next, b) &&
          locallyInside(a, b) && locallyInside(b, a)) {
        triangles.push(a.i / dim, p.i / dim, b.i / dim);
        eliminateNode(p);
        eliminateNode(p.next);
        p = start = b;
      } else {
        p = p.next;
      }
    } while (p !== start);
    return filterPoints(p);
  }
  function intersectsPolygon(a, b) {
    var p = a;
    do {
      if (p.i !== a.i && p.next.i !== a.i &&
          p.i !== b.i && p.next.i !== b.i &&
          intersects(p, p.next, a, b)) {
        return true;
      }
      p = p.next;
    } while (p !== a);
    return false;
  }
  function middleInside(a, b) {
    var p = a, inside = false;
    var px = (a.x + b.x) / 2, py = (a.y + b.y) / 2;
    do {
      if (((p.y > py) !== (p.next.y > py)) && p.next.y !== p.y &&
          px < (p.next.x - p.x) * (py - p.y) /
            (p.next.y - p.y) + p.x) {
        inside = !inside;
      }
      p = p.next;
    } while (p !== a);
    return inside;
  }
  function isValidDiagonal(a, b) {
    return a.next.i !== b.i && a.prev.i !== b.i &&
      !intersectsPolygon(a, b) &&
      ((locallyInside(a, b) && locallyInside(b, a) &&
        middleInside(a, b) &&
        (area(a.prev, a, a.next) !== 0 ||
         area(b.prev, b, b.next) !== 0)) ||
       (equals(a, b) && area(a.prev, a, a.next) > 0 &&
        area(b.prev, b, b.next) > 0));
  }
  function splitEarcut(start) {
    var a = start;
    do {
      var b = a.next.next;
      while (b !== a.prev) {
        if (a.i !== b.i && isValidDiagonal(a, b)) {
          var c = splitPolygon(a, b);
          a = filterPoints(a, a.next);
          c = filterPoints(c, c.next);
          earcutLinked(a, 0);
          earcutLinked(c, 0);
          return;
        }
        b = b.next;
      }
      a = a.next;
    } while (a !== start);
  }
  function earcutLinked(ear, pass) {
    if (!ear) return;
    var stop = ear, prev, next;
    var guard = 0;
    while (ear.prev !== ear.next) {
      if (++guard > 100000) break;
      prev = ear.prev; next = ear.next;
      if (isEar(ear)) {
        triangles.push(prev.i / dim, ear.i / dim, next.i / dim);
        eliminateNode(ear);
        ear = next.next;
        stop = next;
        continue;
      }
      ear = next;
      if (ear === stop) {
        if (!pass) {
          earcutLinked(filterPoints(ear), 1);
        } else if (pass === 1) {
          ear = cureLocalIntersections(filterPoints(ear));
          earcutLinked(ear, 2);
        } else if (pass === 2) {
          splitEarcut(ear);
        }
        break;
      }
    }
  }

  var outerEnd = holeIndices.length ?
    holeIndices[0] * dim : data.length;
  var outerNode = linkedList(0, outerEnd,
    signedAreaFlat(0, outerEnd) > 0);
  if (!outerNode || outerNode.next === outerNode.prev) {
    throw new Error('Fläche konnte nicht trianguliert werden.');
  }
  if (holeIndices.length) {
    outerNode = eliminateHoles(data.length, holeIndices, outerNode);
  }
  earcutLinked(outerNode, 0);

  var tris = [];
  var totalArea = 0;
  for (var ti = 0; ti + 2 < triangles.length; ti += 3) {
    var t = [triangles[ti], triangles[ti + 1], triangles[ti + 2]];
    var pa = points[t[0]], pb = points[t[1]], pc = points[t[2]];
    totalArea += ((pb[0] - pa[0]) * (pc[1] - pa[1]) -
      (pb[1] - pa[1]) * (pc[0] - pa[0])) / 2;
    tris.push(t);
  }
  var expected = Math.abs(genSignedArea(outer)) -
    holes.reduce(function (sum, h) {
      return sum + Math.abs(genSignedArea(h));
    }, 0);
  if (!tris.length || Math.abs(Math.abs(totalArea) - expected) >
      Math.max(1, expected * 0.02)) {
    throw new Error('Fläche konnte nicht sauber trianguliert ' +
      'werden (Loch zu nah am Rand oder Löcher überlappen).');
  }
  if (totalArea < 0) {
    tris = tris.map(function (t) { return [t[0], t[2], t[1]]; });
  }
  return { points: points, tris: tris };
}

/* ---------- Extrusion mit Löchern ----------
   Profil-Koordinaten je Achse: z -> (x,y), x -> (y,z),
   y -> (x,z). Alle Frames rechtshändig, Profil CCW. */
function genFrameMap(axis) {
  if (axis === 'x') return function (u, v, w) { return [w, u, v]; };
  if (axis === 'y') return function (u, v, w) { return [u, -w, v]; };
  return function (u, v, w) { return [u, v, w]; };
}
function genFrameW(axis, coord) { return axis === 'y' ? -coord : coord; }
function genCap(mesh, axis, loop, holes, coord, flip) {
  var map = genFrameMap(axis);
  var w = genFrameW(axis, coord);
  var tri = genTriangulate(loop, holes || []);
  tri.tris.forEach(function (t) {
    var a = map(tri.points[t[0]][0], tri.points[t[0]][1], w);
    var b = map(tri.points[t[1]][0], tri.points[t[1]][1], w);
    var c = map(tri.points[t[2]][0], tri.points[t[2]][1], w);
    if (flip) genTri(mesh, a, c, b); else genTri(mesh, a, b, c);
  });
}
/* Wand entlang einer Kontur zwischen c0 und c1.
   skip: Set von Segment-Indizes (Nahtstellen zu Nachbarteilen).
   reverse: Normalen nach innen (Lochwände). */
function genWall(mesh, axis, loop, c0, c1, skip, reverse) {
  var map = genFrameMap(axis);
  var w0 = genFrameW(axis, c0), w1 = genFrameW(axis, c1);
  var rev = (axis === 'y') !== !!reverse;
  for (var i = 0; i < loop.length; i++) {
    if (skip && skip[i]) continue;
    var a2 = loop[i], b2 = loop[(i + 1) % loop.length];
    var a = map(a2[0], a2[1], w0), b = map(b2[0], b2[1], w0);
    var c = map(b2[0], b2[1], w1), d = map(a2[0], a2[1], w1);
    if (rev) genQuad(mesh, a, d, c, b);
    else genQuad(mesh, a, b, c, d);
  }
}
/* Geschlossener Extrusionskörper. opts:
   cap0Loop/cap0Holes/cap1Loop/cap1Holes (abweichende Deckflächen,
   z. B. Nahtstelle), skipWalls, omitCap0/omitCap1. */
function genExtrude(mesh, axis, loop, holes, c0, c1, opts) {
  opts = opts || {};
  holes = holes || [];
  var flipCap1 = axis === 'y';
  if (!opts.omitCap0) {
    genCap(mesh, axis, opts.cap0Loop || loop,
      opts.cap0Holes || holes, c0, !flipCap1);
  }
  if (!opts.omitCap1) {
    genCap(mesh, axis, opts.cap1Loop || loop,
      opts.cap1Holes || holes, c1, flipCap1);
  }
  genWall(mesh, axis, loop, c0, c1, opts.skipWalls, false);
  holes.forEach(function (hole) {
    genWall(mesh, axis, hole, c0, c1, null, true);
  });
  return mesh;
}
function genHoleLoop(cx, cy, d, seg) {
  return genCircleLoop(cx, cy, d / 2, seg || 28);
}

/* ---------- Parameter-/Warnungs-Hilfen ---------- */
function genP(key, label, def, min, max, step, hint) {
  return { key: key, label: label, def: def, min: min, max: max,
    step: step || 0.5, unit: 'mm', hint: hint || '' };
}
function genSel(key, label, def, options, hint) {
  return { key: key, label: label, def: def, type: 'select',
    options: options, hint: hint || '' };
}
function genFmt(v) {
  var s = (Math.round(v * 10) / 10).toString().replace('.', ',');
  return s.replace(/,0$/, '');
}
function genWarn(list, code, message, fixLabel, patch) {
  list.push({ code: code, message: message,
    fixLabel: fixLabel || '', patch: patch || null });
}
function genWallWarn(list, value, label, patchKey) {
  if (value < 1.2) {
    var patch = {}; patch[patchKey] = 1.6;
    genWarn(list, 'wand-duenn',
      label + ' ' + genFmt(value) + ' mm ist sehr dünn und ' +
      'bricht leicht. 1,6 mm hält besser (PETG, 3 Wände).',
      'Auf 1,6 mm erhöhen', patch);
  }
}
function genHoleEdgeWarn(list, edge, d, fixLabel, patch) {
  if (edge < 2) {
    genWarn(list, 'loch-rand',
      'Ein Loch sitzt nur ' + genFmt(Math.max(edge, 0)) +
      ' mm vom Rand (Loch Ø ' + genFmt(d) + ' mm) – da reißt ' +
      'es leicht aus. Mindestens 2–3 mm Rand lassen.',
      fixLabel, patch);
  }
}
function genRound05(v) { return Math.round(v * 2) / 2; }

/* ---------- Vorlage 1: Box mit Steckdeckel ---------- */
function genBuildBox(p) {
  var mesh = genMesh();
  var w = p.wand;
  var seg = 6;
  var outer = genRoundedRectLoop(0, 0, p.laenge, p.breite,
    Math.max(p.radius, 0.05), seg);
  var inner = genRoundedRectLoop(0, 0, p.laenge - 2 * w,
    p.breite - 2 * w, Math.max(p.radius - w, 0.05), seg);
  /* Box-Schale: Boden, Außenwand, Rand, Innenwand, Boden innen */
  genFan(mesh, genLoop3D(outer, 0), true);
  genLoopStrip(mesh, genLoop3D(outer, 0), genLoop3D(outer, p.hoehe));
  genLoopStrip(mesh, genLoop3D(outer, p.hoehe),
    genLoop3D(inner, p.hoehe));
  genLoopStrip(mesh, genLoop3D(inner, p.hoehe), genLoop3D(inner, w));
  genFan(mesh, genLoop3D(inner, w), false);
  /* Steckdeckel daneben (Lippe nach oben, druckt flach):
     Platte + Lippe, die mit 0,3 mm Spiel je Seite in die Box
     steckt. Kein Scharnier – ehrlich nur Steckdeckel. */
  var dx = p.laenge + 6;
  var lipT = Math.max(1.2, Math.min(w, 3));
  var lipOuterW = p.laenge - 2 * w - 0.6;
  var lipOuterH = p.breite - 2 * w - 0.6;
  var lipOuter = genRoundedRectLoop(0, 0, lipOuterW, lipOuterH,
    Math.max(p.radius - w - 0.3, 0.05), seg);
  var lipInner = genRoundedRectLoop(0, 0, lipOuterW - 2 * lipT,
    lipOuterH - 2 * lipT,
    Math.max(p.radius - w - 0.3 - lipT, 0.05), seg);
  var lidTop = w + p.lippe;
  genFan(mesh, genLoop3D(outer, 0, dx), true);
  genLoopStrip(mesh, genLoop3D(outer, 0, dx),
    genLoop3D(outer, w, dx));
  genLoopStrip(mesh, genLoop3D(outer, w, dx),
    genLoop3D(lipOuter, w, dx));
  genLoopStrip(mesh, genLoop3D(lipOuter, w, dx),
    genLoop3D(lipOuter, lidTop, dx));
  genLoopStrip(mesh, genLoop3D(lipOuter, lidTop, dx),
    genLoop3D(lipInner, lidTop, dx));
  genLoopStrip(mesh, genLoop3D(lipInner, lidTop, dx),
    genLoop3D(lipInner, w, dx));
  genFan(mesh, genLoop3D(lipInner, w, dx), false);
  genTranslate(mesh, -p.laenge / 2, -p.breite / 2, 0);
  return { mesh: mesh, holes: [] };
}

/* ---------- Vorlage 2: L-Winkel ---------- */
function genBuildWinkel(p) {
  var mesh = genMesh();
  var t = p.dicke, A = p.schenkelA, B = p.schenkelB, W = p.breite;
  var n = Math.round(p.loecher);
  var footHoles = [], upHoles = [], features = [];
  for (var i = 0; i < n; i++) {
    var fx = A - p.abstand * (i + 1);
    var uz = B - p.abstand * (i + 1);
    footHoles.push(genHoleLoop(fx, W / 2, p.lochD));
    upHoles.push(genHoleLoop(W / 2, uz, p.lochD));
    features.push({ x: fx, y: 0, z: t / 2, d: p.lochD, axis: 'z' });
    features.push({ x: t / 2, y: 0, z: uz, d: p.lochD, axis: 'x' });
  }
  /* Senkrechter Schenkel inkl. Eckblock (x 0..t, z 0..B).
     Deckfläche x=t nur oberhalb des Fußes (Nahtstelle). */
  var upLoop = [[0, 0], [W, 0], [W, t], [W, B], [0, B], [0, t]];
  var upCap1 = [[0, t], [W, t], [W, B], [0, B]];
  genExtrude(mesh, 'x', upLoop, upHoles, 0, t,
    { cap1Loop: upCap1 });
  /* Fuß-Verlängerung (x t..A), linke Wand = Nahtstelle offen */
  var footLoop = genRectLoop(t, 0, A, W);
  genExtrude(mesh, 'z', footLoop, footHoles, 0, t,
    { skipWalls: { 3: true } });
  genTranslate(mesh, -A / 2, -W / 2, 0);
  features.forEach(function (f) { f.x -= A / 2; });
  return { mesh: mesh, holes: features };
}

/* ---------- Vorlage 3: Wandhaken (+ Doppel/Garderobe) ----------
   Maße nach Recherche zu gedruckten Wandhaken (alpaco.it,
   MakerWorld Parametric Wall Hook, CoveHook; nur Formen/Ideen,
   nichts kopiert): Platte schmal/hoch ca. 24-28 x 62-78 mm,
   5-6 mm dick, Arm 38-48 mm tief, 14-25 mm breit, 6-9 mm
   stark, Lippe/Spitze, 2 Schraublöcher übereinander (oben
   Zug, unten Scher), Loch Ø 4,5 für 4er-Schraube mit
   Senkung, Armwurzel dicker (Dreiecksrippe/Taper) statt
   scharfer Innenecke. Druckt flach auf dem Rücken, Last
   entlang der Schichten, PETG mit 4-5 Wänden empfohlen. */
function genHookHoleZ(p) {
  /* Löcher in den freien Zonen über/unter dem Hakenansatz:
     1 = oben (Zug), 2 = oben+unten, 3 = 2 oben + 1 unten,
     4 = 2+2, 0 = Klebehaken ohne Löcher. */
  var n = Math.round(p.loecher);
  if (n <= 0) return [];
  var edge = Math.max(9, p.lochD / 2 + 5);
  var topLo = p.hakenHoehe + p.hakenStaerke + p.lochD / 2 + 4;
  var topHi = p.hoehe - edge;
  var botLo = edge;
  var botHi = p.hakenHoehe - p.lochD / 2 - 4;
  function zone(lo, hi, count, preferHi) {
    var out = [];
    if (count <= 0) return out;
    if (hi < lo) { /* zu eng: Mitte der Zone, Validate meldet */
      for (var i = 0; i < count; i++) out.push((lo + hi) / 2);
      return out;
    }
    for (var j = 0; j < count; j++)
      out.push(count === 1 ? (preferHi ? hi : lo) :
        lo + (hi - lo) * j / (count - 1));
    return out;
  }
  var nTop = n === 1 ? 1 : Math.ceil(n / 2);
  var nBot = n - nTop;
  /* Oben ans Plattenende (Zug), unten ans Ende (Scher) –
     so bleibt zwischen den Löchern Platz für die Rippe. */
  return zone(topLo, topHi, nTop, true)
    .concat(zone(botLo, botHi, nBot, false));
}
/* Hakenplatte mit 1..n Armen. arms=[{x,width}], holes=[{x,z}].
   Senklöcher: hinten Ø lochD, vorne Ø lochD+3,0 (Kegel),
   damit der Schraubenkopf bündig sitzt. */
function genBuildHookPlate(p, arms, holes) {
  var mesh = genMesh();
  var plateLoop = genRoundedRectLoop(0, p.hoehe / 2, p.breite,
    p.hoehe, Math.max(p.radius, 0.05), 5);
  var back = holes.map(function (h) {
    return genHoleLoop(h.x, h.z, p.lochD);
  });
  var front = holes.map(function (h) {
    return genHoleLoop(h.x, h.z, p.lochD + 3.0);
  });
  var armZ = p.hakenHoehe;
  /* Rippe/Taper: Armwurzel läuft dreieckig zur Platte aus
     (Innenecke ausgerundet gedacht, 3-5 mm Fillet-Ersatz). */
  var gusset = Math.max(0, Math.min(p.hakenLaenge * 0.42, 20,
    armZ - 5));
  holes.forEach(function (h) {
    if (h.z < armZ) gusset = Math.min(gusset,
      Math.max(0, armZ - (h.z + p.lochD / 2 + 3.7)));
  });
  var footprints = arms.map(function (a) {
    return genRectLoop(a.x - a.width / 2, armZ - gusset,
      a.x + a.width / 2, armZ + p.hakenStaerke);
  });
  genExtrude(mesh, 'y', plateLoop, [], 0, p.dicke, {
    cap0Holes: back,
    cap1Holes: front.concat(footprints)
  });
  /* Senkkegel je Loch (vorne groß -> hinten klein) */
  holes.forEach(function (h) {
    var seg = 28, big = [], small = [];
    for (var i = 0; i < seg; i++) {
      var a = i / seg * Math.PI * 2;
      big.push([h.x + Math.cos(a) * (p.lochD / 2 + 1.5),
        p.dicke, h.z + Math.sin(a) * (p.lochD / 2 + 1.5)]);
      small.push([h.x + Math.cos(a) * p.lochD / 2, 0,
        h.z + Math.sin(a) * p.lochD / 2]);
    }
    genLoopStrip(mesh, small, big, false);
  });
  arms.forEach(function (a) {
    var y1 = p.dicke + p.hakenLaenge;
    var prof = [[p.dicke, armZ - gusset],
      [p.dicke + Math.min(p.hakenLaenge * 0.55, 26), armZ],
      [y1, armZ]];
    if (p.spitze > 0) {
      prof.push([y1, armZ + p.hakenStaerke + p.spitze],
        [y1 - p.hakenStaerke,
          armZ + p.hakenStaerke + p.spitze],
        [y1 - p.hakenStaerke, armZ + p.hakenStaerke]);
    } else {
      prof.push([y1, armZ + p.hakenStaerke]);
    }
    prof.push([p.dicke, armZ + p.hakenStaerke]);
    var skip = {}; skip[prof.length - 1] = true;
    genExtrude(mesh, 'x', prof, [], a.x - a.width / 2,
      a.x + a.width / 2, { skipWalls: skip });
  });
  /* Drucklage: flach auf dem Rücken, Haken zeigt nach oben */
  genTransform(mesh, function (pt) {
    return [pt[0], p.hoehe - pt[2], pt[1]];
  });
  var features = holes.map(function (h) {
    return { x: h.x, y: p.hoehe - h.z, z: p.dicke / 2,
      d: p.lochD, axis: 'z' };
  });
  return { mesh: mesh, holes: features };
}
function genBuildHaken(p) {
  return genBuildHookPlate(p,
    [{ x: 0, width: p.hakenBreite }],
    genHookHoleZ(p).map(function (z) { return { x: 0, z: z }; }));
}
function genValidateHaken(p, errors, warnings) {
  var r = p.lochD / 2;
  if (p.hakenBreite >= p.breite - 3) {
    errors.push('Hakenbreite muss kleiner als die ' +
      'Plattenbreite sein (mindestens 3 mm Rand gesamt).');
  }
  if (p.hakenHoehe + p.hakenStaerke >= p.hoehe - 8) {
    errors.push('Der Haken sitzt zu hoch auf der Platte – ' +
      'oben muss Platz für das Zug-Schraubloch bleiben.');
  }
  if (p.hakenLaenge <= p.hakenStaerke + 4) {
    errors.push('Hakenlänge ist zu kurz für diese Hakenstärke.');
  }
  if (p.radius > Math.min(p.breite, p.hoehe) / 2 - 2) {
    errors.push('Eckenradius ist zu groß für diese Platte.');
  }
  genHookHoleZ(p).forEach(function (z) {
    var dz = z < p.hakenHoehe ? p.hakenHoehe - z :
      (z > p.hakenHoehe + p.hakenStaerke ?
        z - (p.hakenHoehe + p.hakenStaerke) : 0);
    if (dz < r + 3) {
      errors.push('Ein Schraubloch trifft den Hakenansatz – ' +
        'weniger Löcher oder höhere Platte wählen.');
    }
    genHoleEdgeWarn(warnings,
      Math.min(z, p.hoehe - z) - r - 2.2, p.lochD,
      'Platte höher machen', { hoehe: p.hoehe + 16 });
  });
  if (p.breite > p.hakenBreite + 26) {
    genWarn(warnings, 'platte-breit',
      'Die Platte ist viel breiter als der Haken (' +
      genFmt(p.breite) + ' mm Platte, ' +
      genFmt(p.hakenBreite) + ' mm Haken) – das wirkt ' +
      'klobig und braucht unnötig Material. Schmal/hoch ' +
      'hält genauso.',
      'Platte auf ' + genFmt(p.hakenBreite + 8) + ' mm schmaler',
      { breite: genRound05(p.hakenBreite + 8) });
  }
  if (p.hoehe > 110 && p.hakenLaenge < 55) {
    genWarn(warnings, 'platte-hoch',
      'Platte mit ' + genFmt(p.hoehe) + ' mm ist sehr hoch ' +
      'für diesen Haken. 62-78 mm reichen meist.',
      'Platte auf 72 mm', { hoehe: 72 });
  }
  genWallWarn(warnings, p.dicke, 'Plattendicke', 'dicke');
  if (p.hakenStaerke < 5) {
    genWarn(warnings, 'haken-duenn',
      'Hakenstärke ' + genFmt(p.hakenStaerke) + ' mm trägt ' +
      'kaum was. 6-9 mm mit PETG und 4-5 Wänden ist der ' +
      'sichere Bereich.',
      'Auf 7 mm erhöhen', { hakenStaerke: 7 });
  }
  if (Math.round(p.loecher) === 1) {
    genWarn(warnings, 'ein-loch',
      'Nur ein Schraubloch: Der Haken kann sich drehen. ' +
      'Zwei Löcher übereinander (oben Zug, unten Scher) ' +
      'halten deutlich besser.',
      '2 Löcher', { loecher: 2 });
  }
}

/* ---------- Vorlage 4: Knopf / Drehgriff ---------- */
function genBuildKnopf(p) {
  var mesh = genMesh();
  var seg = 72, R = p.durchmesser / 2, a = p.lochD / 2;
  var amp = Math.min(0.8, R * 0.04);
  function outerLoop(scale, z) {
    var pts = [];
    for (var i = 0; i < seg; i++) {
      var th = i / seg * Math.PI * 2;
      var r = (R - amp * (0.5 - 0.5 * Math.cos(12 * th))) * scale;
      pts.push([r * Math.cos(th), r * Math.sin(th), z]);
    }
    return pts;
  }
  function innerLoop(z) {
    var pts = [];
    var flatX = a - p.abflachung;
    for (var i = 0; i < seg; i++) {
      var th = i / seg * Math.PI * 2;
      var r = a;
      if (p.profil === 'd' && Math.cos(th) > 0 &&
          a * Math.cos(th) > flatX) {
        r = flatX / Math.cos(th);
      }
      pts.push([r * Math.cos(th), r * Math.sin(th), z]);
    }
    return pts;
  }
  var oB = outerLoop(1, 0), oT = outerLoop(0.9, p.hoehe);
  var iB = innerLoop(0), iT = innerLoop(p.hoehe);
  genLoopStrip(mesh, iB, oB);          /* Unterseite */
  genLoopStrip(mesh, oB, oT);          /* geriffelte Außenwand */
  genLoopStrip(mesh, oT, iT);          /* Oberseite */
  genLoopStrip(mesh, iT, iB);          /* Achsenloch */
  return { mesh: mesh, holes: [{ x: 0, y: 0, z: p.hoehe / 2,
    d: p.lochD, axis: 'z' }] };
}

/* ---------- Vorlage 5: Abstandshalter ---------- */
function genBuildSpacer(p) {
  var mesh = genMesh();
  var seg = 56;
  var oB = genLoop3D(genCircleLoop(0, 0, p.aussen / 2, seg), 0);
  var oT = genLoop3D(genCircleLoop(0, 0, p.aussen / 2, seg), p.hoehe);
  var iB = genLoop3D(genCircleLoop(0, 0, p.innen / 2, seg), 0);
  var iT = genLoop3D(genCircleLoop(0, 0, p.innen / 2, seg), p.hoehe);
  genLoopStrip(mesh, iB, oB);
  genLoopStrip(mesh, oB, oT);
  genLoopStrip(mesh, oT, iT);
  genLoopStrip(mesh, iT, iB);
  return { mesh: mesh, holes: [{ x: 0, y: 0, z: p.hoehe / 2,
    d: p.innen, axis: 'z' }] };
}

/* ---------- Vorlagen 6+8: Omega-Bogen (Kabelclip/Rohrschelle) -- */
function genBuildOmega(p, spiel, holeCount) {
  var mesh = genMesh();
  var rc = p.durchmesser / 2 + spiel;
  var ro = rc + p.band;
  var t = p.fussDicke;
  var stub = Math.max(3, p.band);
  var splitR = ro + stub;
  var splitL = holeCount === 1 ? ro + p.fuss : ro + stub;
  var seg = 36;
  var xArc = Math.sqrt(Math.max(ro * ro - t * t, 0.01));
  var a0 = Math.asin(Math.min(t / ro, 1));
  var prof = [[-splitL, 0], [-rc, 0]];
  var i, ang;
  for (i = 1; i < seg; i++) {
    ang = Math.PI - i / seg * Math.PI;
    prof.push([rc * Math.cos(ang), rc * Math.sin(ang)]);
  }
  prof.push([rc, 0], [splitR, 0], [splitR, t], [xArc, t]);
  for (i = 1; i < seg; i++) {
    ang = a0 + i / seg * (Math.PI - 2 * a0);
    prof.push([ro * Math.cos(ang), ro * Math.sin(ang)]);
  }
  prof.push([-xArc, t], [-splitL, t]);
  var skip = {};
  prof.forEach(function (pt, idx) {
    var next = prof[(idx + 1) % prof.length];
    if (Math.abs(pt[0] - splitR) < 1e-9 && pt[1] === 0 &&
        Math.abs(next[0] - splitR) < 1e-9 && next[1] === t) {
      skip[idx] = true; /* Nahtstelle rechter Fuß */
    }
    if (holeCount > 1 && Math.abs(pt[0] + splitL) < 1e-9 &&
        pt[1] === t && Math.abs(next[0] + splitL) < 1e-9 &&
        next[1] === 0) {
      skip[idx] = true; /* Nahtstelle linker Fuß */
    }
  });
  genExtrude(mesh, 'y', prof, [], -p.breite / 2, p.breite / 2,
    { skipWalls: skip });
  var features = [];
  /* Rechter Fuß mit Schraubloch, linke Wand = Nahtstelle */
  var rLoop = genRectLoop(splitR, -p.breite / 2,
    splitR + p.fuss, p.breite / 2);
  genExtrude(mesh, 'z', rLoop,
    [genHoleLoop(splitR + p.fuss / 2, 0, p.lochD)], 0, t,
    { skipWalls: { 3: true } });
  features.push({ x: splitR + p.fuss / 2, y: 0, z: t / 2,
    d: p.lochD, axis: 'z' });
  if (holeCount > 1) {
    var lLoop = genRectLoop(-splitL - p.fuss, -p.breite / 2,
      -splitL, p.breite / 2);
    genExtrude(mesh, 'z', lLoop,
      [genHoleLoop(-splitL - p.fuss / 2, 0, p.lochD)], 0, t,
      { skipWalls: { 1: true } });
    features.push({ x: -splitL - p.fuss / 2, y: 0, z: t / 2,
      d: p.lochD, axis: 'z' });
  }
  return { mesh: mesh, holes: features };
}
function genValidateOmega(p, errors, warnings, label) {
  var ro = p.durchmesser / 2 + 0.5 + p.band;
  if (p.fussDicke >= ro - 0.5) {
    errors.push('Fußdicke ist zu groß für den Bogen ' +
      '(muss unter ' + genFmt(ro - 0.5) + ' mm bleiben).');
  }
  genWallWarn(warnings, p.band, 'Bandstärke', 'band');
  genWallWarn(warnings, p.fussDicke, 'Fußdicke', 'fussDicke');
  genHoleEdgeWarn(warnings, p.fuss / 2 - p.lochD / 2, p.lochD,
    'Fuß auf ' + genFmt(p.lochD + 6) + ' mm verlängern',
    { fuss: genRound05(p.lochD + 6) });
  if (p.breite < p.lochD + 4) {
    genWarn(warnings, 'loch-rand',
      'Die Breite ist knapp für ein Ø ' + genFmt(p.lochD) +
      '-Loch. ' + genFmt(p.lochD + 6) + ' mm Breite hält besser.',
      'Breite auf ' + genFmt(p.lochD + 6) + ' mm',
      { breite: genRound05(p.lochD + 6) });
  }
  if (p.durchmesser < 3) {
    errors.push(label + ' bitte mindestens 3 mm eintragen.');
  }
}

/* ---------- Vorlage 7: Platte mit Lochraster ---------- */
function genBuildPlatte(p) {
  var mesh = genMesh();
  var loop = genRoundedRectLoop(0, 0, p.laenge, p.breite,
    Math.max(p.radius, 0.05), 5);
  var nx = Math.round(p.anzahlX), ny = Math.round(p.anzahlY);
  var holes = [], features = [];
  for (var ix = 0; ix < nx; ix++) {
    for (var iy = 0; iy < ny; iy++) {
      var x = nx === 1 ? 0 :
        -p.laenge / 2 + p.rand + ix * (p.laenge - 2 * p.rand) / (nx - 1);
      var y = ny === 1 ? 0 :
        -p.breite / 2 + p.rand + iy * (p.breite - 2 * p.rand) / (ny - 1);
      holes.push(genHoleLoop(x, y, p.lochD));
      features.push({ x: x, y: y, z: p.dicke / 2,
        d: p.lochD, axis: 'z' });
    }
  }
  genExtrude(mesh, 'z', loop, holes, 0, p.dicke, {});
  return { mesh: mesh, holes: features };
}

/* ---------- Vorlagen-Definitionen ---------- */
var GEN_TEMPLATES = [
  {
    id: 'box', name: 'Box mit Deckel', icon: '▦',
    benefit: 'Box mit Steckdeckel für Schrauben & Kleinteile',
    keywords: 'box dose deckel aufbewahrung schrauben kleinteile',
    note: 'Steckdeckel mit Lippe (0,3 mm Spiel je Seite), ' +
      'liegt daneben auf dem Bett. Ein Scharnier gibt es ' +
      'ehrlich nicht – Steckdeckel hält ohne Kleben.',
    scaleKeys: ['laenge', 'breite'],
    params: [
      genP('laenge', 'Länge (außen)', 90, 30, 200, 1),
      genP('breite', 'Breite (außen)', 60, 25, 180, 1),
      genP('hoehe', 'Höhe (ohne Deckel)', 32, 12, 120, 1),
      genP('wand', 'Wandstärke', 2, 0.8, 5, 0.2,
        '2 mm ist ein guter PETG-Standard.'),
      genP('radius', 'Eckenradius', 4, 0, 20, 0.5),
      genP('lippe', 'Lippenhöhe Deckel', 6, 3, 15, 0.5),
      genSel('deckel', 'Deckeltyp', 'steck',
        [['steck', 'Steckdeckel (Lippe innen)']])
    ],
    presets: [
      { name: 'Klein', values: { laenge: 60, breite: 40, hoehe: 25 } },
      { name: 'Mittel', values: { laenge: 90, breite: 60, hoehe: 32 } },
      { name: 'Groß', values: { laenge: 140, breite: 100, hoehe: 50 } },
      { name: 'Stabil', values: { wand: 3 } },
      { name: 'Sparsam', values: { wand: 1.6 } }
    ],
    validate: function (p, errors, warnings) {
      if (p.laenge <= 2 * p.wand + 8 || p.breite <= 2 * p.wand + 8) {
        errors.push('Box ist zu klein für diese Wandstärke – ' +
          'innen bliebe fast nichts übrig.');
      }
      if (p.hoehe <= p.wand + 5) {
        errors.push('Höhe bitte größer als Wandstärke + 5 mm.');
      }
      if (p.radius > Math.min(p.laenge, p.breite) / 2 - 2) {
        errors.push('Eckenradius ist zu groß für diese Box.');
      }
      genWallWarn(warnings, p.wand, 'Wand', 'wand');
      if (p.lippe > p.hoehe - p.wand) {
        genWarn(warnings, 'lippe',
          'Die Deckel-Lippe ist länger als die Box innen tief ' +
          'ist – der Deckel sitzt dann nicht bündig.',
          'Lippe auf ' + genFmt(Math.max(p.hoehe - p.wand - 1, 3)) +
          ' mm kürzen',
          { lippe: genRound05(Math.max(p.hoehe - p.wand - 1, 3)) });
      }
    },
    build: genBuildBox,
    fileName: function (p) {
      return 'Box_' + genFmt(p.laenge) + 'x' + genFmt(p.breite) +
        'x' + genFmt(p.hoehe) + '_Steckdeckel.stl';
    }
  },
  {
    id: 'winkel', name: 'L-Winkel / Halterung', icon: '⌐',
    benefit: 'Winkel zum Anschrauben, z. B. Regal oder Gehäuse',
    keywords: 'winkel halterung l-winkel regal anschrauben ecke',
    note: 'Fuß flach auf dem Bett, senkrechter Schenkel steht. ' +
      'Löcher je Schenkel, Abstand = vom Schenkelende und ' +
      'untereinander.',
    scaleKeys: ['schenkelA', 'schenkelB'],
    params: [
      genP('schenkelA', 'Schenkel Fuß (Länge)', 50, 20, 160, 1),
      genP('schenkelB', 'Schenkel senkrecht (Höhe)', 50, 20, 160, 1),
      genP('breite', 'Breite', 30, 12, 100, 1),
      genP('dicke', 'Dicke', 3, 0.8, 8, 0.5),
      genP('lochD', 'Schraubloch Ø', 4.5, 2, 10, 0.1,
        '4,5 mm passt für M4 / 4er-Schrauben.'),
      genP('loecher', 'Löcher je Schenkel', 2, 1, 3, 1),
      genP('abstand', 'Lochabstand vom Ende', 15, 6, 60, 0.5)
    ],
    presets: [
      { name: 'Klein', values: { schenkelA: 35, schenkelB: 35,
        breite: 24, dicke: 2.5, loecher: 1 } },
      { name: 'Standard', values: { schenkelA: 50, schenkelB: 50,
        breite: 30, dicke: 3 } },
      { name: 'Stabil', values: { schenkelA: 70, schenkelB: 70,
        breite: 40, dicke: 4, loecher: 2 } },
      { name: 'Sparsam', values: { dicke: 2 } }
    ],
    validate: function (p, errors, warnings) {
      var n = Math.round(p.loecher), r = p.lochD / 2;
      var fx = p.schenkelA - p.abstand * n;
      var uz = p.schenkelB - p.abstand * n;
      if (fx - r <= p.dicke + 1 || uz - r <= p.dicke + 1) {
        errors.push('Die Löcher laufen in die Ecke – ' +
          'Lochabstand kleiner oder Schenkel länger machen.');
      }
      genWallWarn(warnings, p.dicke, 'Dicke', 'dicke');
      genHoleEdgeWarn(warnings, p.breite / 2 - r, p.lochD,
        'Breite auf ' + genFmt(p.lochD + 6) + ' mm',
        { breite: genRound05(p.lochD + 6) });
      genHoleEdgeWarn(warnings, p.abstand - r, p.lochD,
        'Lochabstand auf ' + genFmt(r + 3) + ' mm',
        { abstand: genRound05(r + 3) });
    },
    build: genBuildWinkel,
    fileName: function (p) {
      return 'Winkel_' + genFmt(p.schenkelA) + 'x' +
        genFmt(p.schenkelB) + 'x' + genFmt(p.breite) + '.stl';
    }
  },
  {
    id: 'haken', name: 'Wandhaken', icon: '⚓',
    benefit: 'Schmale hohe Platte, starker Arm mit Lippe – ' +
      'Handtuch, Kabel, Werkzeug, Kopfhörer',
    keywords: 'haken wandhalterung handtuch kabel werkzeug ' +
      'kopfhoerer klebehaken j-haken l-haken',
    note: 'Platte schmal/hoch (28 × 72 mm), Arm 44 mm tief ' +
      'mit Dreiecksrippe an der Wurzel und Lippe, ' +
      '2 Senklöcher Ø 4,5 übereinander. Druckt flach auf ' +
      'dem Rücken, keine Stützen. Für Last: PETG, 4-5 ' +
      'Wände, 15-35 % Infill, Last entlang der Schichten.',
    scaleKeys: ['hakenLaenge', 'hakenBreite', 'breite', 'hoehe'],
    params: [
      genP('breite', 'Plattenbreite', 28, 20, 90, 1,
        'Schmal ist gut: 24-28 mm reichen für einen Haken.'),
      genP('hoehe', 'Plattenhöhe', 72, 44, 160, 1,
        '62-78 mm: oben Zugloch, unten Scherloch.'),
      genP('dicke', 'Plattendicke', 5.5, 2, 10, 0.5),
      genP('hakenLaenge', 'Hakenlänge (von der Wand)', 44, 15, 120, 1),
      genP('hakenStaerke', 'Hakenstärke', 8, 3, 14, 0.5,
        '6-9 mm trägt sicher (PETG, 4-5 Wände).'),
      genP('hakenBreite', 'Hakenbreite', 22, 10, 60, 1),
      genP('hakenHoehe', 'Hakenhöhe vom unteren Rand', 24, 10, 110, 1),
      genP('spitze', 'Lippenhöhe (Spitze)', 20, 0, 60, 1,
        '0 = L-Haken ohne Lippe.'),
      genP('lochD', 'Schraubloch Ø (mit Senkung)', 4.5, 2, 8, 0.1,
        '4,5 mm für 4er-Schraube, Kopf sitzt in der Senkung.'),
      genP('loecher', 'Schraublöcher (0 = Kleben)', 2, 0, 4, 1),
      genP('radius', 'Eckenradius Platte', 6, 0, 14, 0.5)
    ],
    presets: [
      { name: 'Standard', values: { breite: 28, hoehe: 72,
        dicke: 5.5, hakenLaenge: 44, hakenStaerke: 8,
        hakenBreite: 22, spitze: 20, loecher: 2 } },
      { name: 'Handtuch', values: { breite: 26, hoehe: 68,
        hakenLaenge: 40, hakenStaerke: 7, hakenBreite: 20,
        spitze: 22 } },
      { name: 'Kopfhörer', values: { breite: 46, hoehe: 60,
        dicke: 6, hakenLaenge: 48, hakenStaerke: 7,
        hakenBreite: 25, hakenHoehe: 20, spitze: 14,
        loecher: 2 } },
      { name: 'Werkzeug schwer', values: { breite: 34,
        hoehe: 84, dicke: 6, hakenLaenge: 50,
        hakenStaerke: 9, hakenBreite: 26, spitze: 24 } },
      { name: 'Klebehaken (ohne Löcher)', values: {
        breite: 40, hoehe: 64, dicke: 3.5, hakenLaenge: 36,
        hakenStaerke: 6, hakenBreite: 20, spitze: 18,
        loecher: 0 } },
      { name: 'Klein', values: { breite: 24, hoehe: 56,
        hakenLaenge: 32, hakenStaerke: 6, hakenBreite: 16,
        spitze: 16 } }
    ],
    validate: genValidateHaken,
    build: genBuildHaken,
    fileName: function (p) {
      return 'Wandhaken_' + genFmt(p.breite) + 'x' +
        genFmt(p.hoehe) + '_Arm' + genFmt(p.hakenLaenge) + '.stl';
    }
  },
  {
    id: 'knopf', name: 'Knopf / Drehgriff', icon: '◉',
    benefit: 'Drehknopf für Achsen, rund oder mit D-Profil',
    keywords: 'knopf drehgriff achse d-profil poti griff',
    note: 'Geriffelte Außenwand, leicht verjüngt. Achsenloch ' +
      'geht durch – D-Profil für abgeflachte Achsen.',
    scaleKeys: ['durchmesser'],
    params: [
      genP('durchmesser', 'Durchmesser', 36, 14, 90, 1),
      genP('hoehe', 'Höhe', 18, 8, 50, 0.5),
      genP('lochD', 'Achsenloch Ø', 6, 2, 30, 0.1),
      genSel('profil', 'Achsenprofil', 'rund',
        [['rund', 'Rund'], ['d', 'D-Profil (abgeflacht)']]),
      genP('abflachung', 'Abflachung (nur D-Profil)', 1.2, 0.2, 8, 0.1,
        'Wie viel vom Kreis an der flachen Seite fehlt.')
    ],
    presets: [
      { name: 'Klein', values: { durchmesser: 24, hoehe: 14,
        lochD: 4 } },
      { name: 'Standard', values: { durchmesser: 36, hoehe: 18,
        lochD: 6 } },
      { name: 'Groß / griffig', values: { durchmesser: 50,
        hoehe: 24, lochD: 8 } },
      { name: 'D-Achse 6 mm', values: { profil: 'd', lochD: 6,
        abflachung: 1.2 } }
    ],
    validate: function (p, errors, warnings) {
      if (p.lochD >= p.durchmesser - 4) {
        errors.push('Achsenloch ist zu groß für diesen Knopf.');
      }
      if (p.profil === 'd' && p.abflachung >= p.lochD / 2 - 0.3) {
        errors.push('Abflachung ist zu tief – vom Loch bliebe ' +
          'fast nichts übrig.');
      }
      if ((p.durchmesser - p.lochD) / 2 < 3) {
        genWarn(warnings, 'wand-duenn',
          'Zwischen Achsenloch und Außenwand sind nur ' +
          genFmt((p.durchmesser - p.lochD) / 2) + ' mm Material.',
          'Durchmesser auf ' + genFmt(p.lochD + 12) + ' mm',
          { durchmesser: genRound05(p.lochD + 12) });
      }
    },
    build: genBuildKnopf,
    fileName: function (p) {
      return 'Knopf_' + genFmt(p.durchmesser) + 'x' +
        genFmt(p.hoehe) + '_Achse' + genFmt(p.lochD) +
        (p.profil === 'd' ? '_D' : '') + '.stl';
    }
  },
  {
    id: 'spacer', name: 'Abstandshalter', icon: '◎',
    benefit: 'Distanzhülse für Schrauben, z. B. M4/M5/M6',
    keywords: 'abstandshalter distanzhuelse huelse spacer schraube',
    note: 'Innen-Ø etwas größer als die Schraube wählen ' +
      '(M4 → 4,3 mm), dann rutscht sie leicht durch.',
    scaleKeys: ['aussen'],
    params: [
      genP('aussen', 'Außendurchmesser', 12, 5, 60, 0.5),
      genP('innen', 'Innendurchmesser (Loch)', 5.3, 1.5, 50, 0.1),
      genP('hoehe', 'Höhe', 10, 2, 80, 0.5)
    ],
    presets: [
      { name: 'Für M4', values: { aussen: 10, innen: 4.3, hoehe: 8 } },
      { name: 'Für M5', values: { aussen: 12, innen: 5.3, hoehe: 10 } },
      { name: 'Für M6', values: { aussen: 14, innen: 6.3, hoehe: 12 } },
      { name: 'Stabil', values: { aussen: 16, hoehe: 15 } }
    ],
    validate: function (p, errors, warnings) {
      if (p.innen >= p.aussen - 0.8) {
        errors.push('Innendurchmesser muss deutlich kleiner als ' +
          'der Außendurchmesser sein.');
      }
      var wall = (p.aussen - p.innen) / 2;
      if (wall < 1.2) {
        genWarn(warnings, 'wand-duenn',
          'Wand ' + genFmt(wall) + ' mm ist sehr dünn. ' +
          'Außen-Ø ' + genFmt(p.innen + 3.2) +
          ' mm gibt 1,6 mm Wand.',
          'Außen-Ø auf ' + genFmt(p.innen + 3.2) + ' mm',
          { aussen: genRound05(p.innen + 3.2) });
      }
    },
    build: genBuildSpacer,
    fileName: function (p) {
      return 'Abstandshalter_' + genFmt(p.aussen) + 'x' +
        genFmt(p.innen) + 'x' + genFmt(p.hoehe) + '.stl';
    }
  },
  {
    id: 'kabelclip', name: 'Kabelclip', icon: '∩',
    benefit: 'Kabel an Wand oder Möbel schrauben, ohne Kabelbinder',
    keywords: 'kabelclip kabelfuehrung kabel clip schelle',
    note: 'Bogen über dem Kabel, 0,3 mm Spiel. Ein Fuß mit ' +
      'Schraubloch reicht meist, zwei halten fester.',
    scaleKeys: ['durchmesser', 'breite'],
    params: [
      genP('durchmesser', 'Kabeldurchmesser', 8, 3, 40, 0.5),
      genP('breite', 'Breite (entlang Kabel)', 12, 6, 50, 0.5),
      genP('band', 'Bandstärke', 2, 0.8, 6, 0.2),
      genP('fussDicke', 'Fußdicke', 2.5, 0.8, 8, 0.5),
      genP('fuss', 'Fußlänge', 10, 6, 40, 0.5),
      genP('lochD', 'Schraubloch Ø', 4, 2, 8, 0.1),
      genSel('loecher', 'Schraublöcher', '1',
        [['1', '1 (einseitig)'], ['2', '2 (beide Füße)']])
    ],
    presets: [
      { name: '1 dünnes Kabel', values: { durchmesser: 5,
        breite: 10, loecher: '1' } },
      { name: 'Standard', values: { durchmesser: 8, breite: 12,
        loecher: '1' } },
      { name: 'Dickes Kabel', values: { durchmesser: 14,
        breite: 16, band: 2.5, loecher: '2' } }
    ],
    validate: function (p, errors, warnings) {
      genValidateOmega(p, errors, warnings, 'Kabeldurchmesser');
    },
    build: function (p) {
      return genBuildOmega(p, 0.3, parseInt(p.loecher, 10) || 1);
    },
    fileName: function (p) {
      return 'Kabelclip_' + genFmt(p.durchmesser) + 'mm.stl';
    }
  },
  {
    id: 'platte', name: 'Platte mit Löchern', icon: '⊞',
    benefit: 'Montageplatte mit Lochraster zum Anschrauben',
    keywords: 'platte lochraster montageplatte loecher raster',
    note: 'Randabstand = Mitte der äußeren Löcher bis zur ' +
      'Plattenkante.',
    scaleKeys: ['laenge', 'breite'],
    params: [
      genP('laenge', 'Länge', 100, 20, 260, 1),
      genP('breite', 'Breite', 60, 15, 260, 1),
      genP('dicke', 'Dicke', 3, 0.8, 12, 0.5),
      genP('lochD', 'Loch Ø', 5, 1.5, 20, 0.1),
      genP('anzahlX', 'Löcher längs', 3, 1, 10, 1),
      genP('anzahlY', 'Löcher quer', 2, 1, 8, 1),
      genP('rand', 'Randabstand (Lochmitte–Kante)', 12, 4, 60, 0.5),
      genP('radius', 'Eckenradius', 4, 0, 25, 0.5)
    ],
    presets: [
      { name: 'Lochraster', values: { laenge: 100, breite: 60,
        anzahlX: 4, anzahlY: 3 } },
      { name: 'Montageplatte groß', values: { laenge: 160,
        breite: 100, dicke: 4, anzahlX: 2, anzahlY: 2, rand: 15 } },
      { name: 'Schmal', values: { laenge: 120, breite: 30,
        anzahlX: 4, anzahlY: 1 } },
      { name: 'Stabil', values: { dicke: 5 } },
      { name: 'Sparsam', values: { dicke: 2 } }
    ],
    validate: function (p, errors, warnings) {
      if (Math.round(p.anzahlX) > 1 && 2 * p.rand >= p.laenge) {
        errors.push('Randabstand ist zu groß für die Länge.');
      }
      if (Math.round(p.anzahlY) > 1 && 2 * p.rand >= p.breite) {
        errors.push('Randabstand ist zu groß für die Breite.');
      }
      if (p.radius > Math.min(p.laenge, p.breite) / 2 - 2) {
        errors.push('Eckenradius ist zu groß für diese Platte.');
      }
      genWallWarn(warnings, p.dicke, 'Dicke', 'dicke');
      genHoleEdgeWarn(warnings, p.rand - p.lochD / 2, p.lochD,
        'Randabstand auf ' + genFmt(p.lochD / 2 + 3) + ' mm',
        { rand: genRound05(p.lochD / 2 + 3) });
      var nx = Math.round(p.anzahlX), ny = Math.round(p.anzahlY);
      if (nx > 1) {
        var sx = (p.laenge - 2 * p.rand) / (nx - 1);
        if (sx - p.lochD < 2) {
          genWarn(warnings, 'loch-eng',
            'Die Löcher längs sitzen nur ' + genFmt(sx) +
            ' mm auseinander (Ø ' + genFmt(p.lochD) +
            ') – zwischen ihnen bleibt kaum Material.',
            'Platte auf ' +
            genFmt(2 * p.rand + (nx - 1) * (p.lochD + 3)) +
            ' mm verlängern',
            { laenge: genRound05(
              2 * p.rand + (nx - 1) * (p.lochD + 3)) });
        }
      }
      if (ny > 1) {
        var sy = (p.breite - 2 * p.rand) / (ny - 1);
        if (sy - p.lochD < 2) {
          genWarn(warnings, 'loch-eng',
            'Die Löcher quer sitzen nur ' + genFmt(sy) +
            ' mm auseinander (Ø ' + genFmt(p.lochD) + ').',
            'Platte auf ' +
            genFmt(2 * p.rand + (ny - 1) * (p.lochD + 3)) +
            ' mm verbreitern',
            { breite: genRound05(
              2 * p.rand + (ny - 1) * (p.lochD + 3)) });
        }
      }
    },
    build: genBuildPlatte,
    fileName: function (p) {
      return 'Platte_' + genFmt(p.laenge) + 'x' + genFmt(p.breite) +
        'x' + genFmt(p.dicke) + '_Loecher' +
        Math.round(p.anzahlX) + 'x' + Math.round(p.anzahlY) + '.stl';
    }
  },
  {
    id: 'rohrschelle', name: 'Rohrschelle', icon: 'Ω',
    benefit: 'Rohr an der Wand halten, beide Füße geschraubt',
    keywords: 'rohrschelle rohr halterung rund schelle heizung',
    note: 'Halbrunder Bügel, 0,5 mm Spiel zum Rohr. Füße ' +
      'liegen flach auf der Wand / dem Bett.',
    scaleKeys: ['durchmesser', 'breite'],
    params: [
      genP('durchmesser', 'Rohrdurchmesser (außen)', 32, 8, 120, 0.5),
      genP('breite', 'Breite (entlang Rohr)', 20, 8, 60, 0.5),
      genP('band', 'Bandstärke', 3, 0.8, 8, 0.2),
      genP('fussDicke', 'Fußdicke', 3, 0.8, 10, 0.5),
      genP('fuss', 'Fußlänge', 16, 8, 50, 0.5),
      genP('lochD', 'Schraubloch Ø', 5, 2, 10, 0.1)
    ],
    presets: [
      { name: 'Rohr 20 mm', values: { durchmesser: 20, breite: 16 } },
      { name: 'Rohr 32 mm', values: { durchmesser: 32, breite: 20 } },
      { name: 'Rohr 50 mm', values: { durchmesser: 50, breite: 24,
        band: 3.5, fuss: 20 } },
      { name: 'Stabil', values: { band: 4, fussDicke: 4 } }
    ],
    validate: function (p, errors, warnings) {
      genValidateOmega(p, errors, warnings, 'Rohrdurchmesser');
    },
    build: function (p) { return genBuildOmega(p, 0.5, 2); },
    fileName: function (p) {
      return 'Rohrschelle_' + genFmt(p.durchmesser) + 'mm.stl';
    }
  }
];
/* ---------- Maximierter Generator: weitere Vorlagen + Baukasten ---------- */
function genLathe(profile, seg) {
  // profile: [[r,z],...] geschlossener Querschnitt, r>=0.
  // Orientierung normalisieren (positives Volumen), Achsenpunkte
  // als Fächer statt entarteter Schleifen.
  var prof = profile.slice();
  var area = 0;
  for (var i = 0; i < prof.length; i++) {
    var a = prof[i], b = prof[(i + 1) % prof.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) prof.reverse();
  var mesh = genMesh(); seg = seg || 48;
  function loop(pt) {
    if (pt[0] <= 0.0001) return null;
    var out = [];
    for (var j = 0; j < seg; j++) {
      var ang = j / seg * Math.PI * 2;
      out.push([pt[0] * Math.cos(ang), pt[0] * Math.sin(ang), pt[1]]);
    }
    return out;
  }
  var loops = prof.map(loop);
  for (var k = 0; k < prof.length; k++) {
    var cur = prof[k], nxt = prof[(k + 1) % prof.length];
    var lc = loops[k], ln = loops[(k + 1) % prof.length];
    if (lc && ln) genLoopStrip(mesh, lc, ln);
    else if (!lc && ln) {
      var center = [0, 0, cur[1]];
      for (var j2 = 0; j2 < seg; j2++)
        genTri(mesh, center, ln[(j2 + 1) % seg], ln[j2]);
    } else if (lc && !ln) {
      var center2 = [0, 0, nxt[1]];
      for (var j3 = 0; j3 < seg; j3++)
        genTri(mesh, center2, lc[j3], lc[(j3 + 1) % seg]);
    }
  }
  return mesh;
}
function genBoxMesh(x0,y0,z0,x1,y1,z1) {
  var m = genMesh();
  genExtrude(m,'z',genRectLoop(x0,y0,x1,y1),[],z0,z1,{});
  return m;
}
function genMergeMeshes(list) {
  var out = genMesh();
  list.forEach(function(m){ out.tris = out.tris.concat(m.tris); });
  return out;
}
function genPlateWithHoles(w,d,t,radius,holes) {
  var m = genMesh();
  genExtrude(m,'z',genRoundedRectLoop(0,0,w,d,Math.max(radius,0.05),5),
    holes.map(function(h){return genHoleLoop(h[0],h[1],h[2]);}),0,t,{});
  return m;
}
function genBuildRing(p) {
  return { mesh: genLathe([[p.innen/2,0],[p.aussen/2,0],[p.aussen/2,p.dicke],[p.innen/2,p.dicke]],56),
    holes:[{x:0,y:0,z:p.dicke/2,d:p.innen,axis:'z'}] };
}
function genBuildCap(p) {
  var r=p.innen/2, w=p.wand, h=p.hoehe;
  return { mesh: genLathe([[0,h],[r+w,h],[r+w,0],[r,0],[r,h-w],[0,h-w]],56), holes:[] };
}
function genBuildFunnel(p) {
  var r1=p.oben/2,r2=p.unten/2,w=p.wand,h=p.hoehe,rohr=p.rohr;
  return { mesh: genLathe([[r2,0],[r2+w,0],[r2+w,rohr],[r1+w,h],[r1,h],[r2,rohr]],56), holes:[] };
}
function genBuildVase(p) {
  var r=p.durchmesser/2,w=p.wand,h=p.hoehe;
  function radius(t){ /* Fuß schmal, Bauch, Hals enger */
    return r*(0.68+0.32*Math.sin(Math.min(t*1.15,1)*Math.PI*0.72))
      *(1+p.welle/100*Math.sin(t*Math.PI*4)); }
  var prof=[[0,0],[radius(0),0]],i,t;
  for(i=1;i<=10;i++){t=i/10;prof.push([radius(t),h*t]);}
  for(i=10;i>=1;i--){t=i/10;
    prof.push([Math.max(radius(t)-w,1),h*t]);}
  prof.push([Math.max(radius(0)-w,1),w],[0,w]);
  return {mesh:genLathe(prof,64),holes:[]};
}
function genBuildGear(p) {
  var teeth=Math.round(p.zaehne),r=p.durchmesser/2,root=r-p.zahnTiefe,loop=[];
  for(var i=0;i<teeth;i++){
    var a=i/teeth*Math.PI*2,step=Math.PI*2/teeth;
    [[root,0],[r,0.18],[r,0.42],[root,0.6]].forEach(function(q){
      loop.push([q[0]*Math.cos(a+step*q[1]),q[0]*Math.sin(a+step*q[1])]);});
  }
  var m=genMesh();genExtrude(m,'z',loop,[genHoleLoop(0,0,p.lochD)],0,p.dicke,{});
  return {mesh:m,holes:[{x:0,y:0,z:p.dicke/2,d:p.lochD,axis:'z'}]};
}
function genBuildNut(p) {
  var loop=[];for(var i=0;i<6;i++){var a=i/6*Math.PI*2+Math.PI/6;
    loop.push([p.schluessel/2/Math.cos(Math.PI/6)*Math.cos(a),p.schluessel/2/Math.cos(Math.PI/6)*Math.sin(a)]);}
  var m=genMesh();genExtrude(m,'z',loop,[genHoleLoop(0,0,p.lochD)],0,p.hoehe,{});
  return {mesh:m,holes:[{x:0,y:0,z:p.hoehe/2,d:p.lochD,axis:'z'}]};
}
function genBuildScrew(p) {
  var r=p.durchmesser/2,prof=[[0,0],[r*0.7,0]];
  var turns=Math.max(2,Math.round(p.laenge/p.steigung));
  for(var i=0;i<=turns*2;i++){prof.push([i%2?r:r*0.82,p.laenge*i/(turns*2)]);}
  prof.push([p.kopf/2,p.laenge],[p.kopf/2,p.laenge+p.kopfHoehe],[0,p.laenge+p.kopfHoehe]);
  return {mesh:genLathe(prof,40),holes:[]};
}
function genBuildHinge(p) {
  var parts=[],w=p.breite/2;
  var left=genPlateWithHoles(p.blatt,p.breite,p.dicke,2,[[-p.blatt/4,-w/2,p.lochD],[-p.blatt/4,w/2,p.lochD]]);
  genTranslate(left,-p.blatt/2-1,0,0); parts.push(left);
  var right=genPlateWithHoles(p.blatt,p.breite,p.dicke,2,[[p.blatt/4,-w/2,p.lochD],[p.blatt/4,w/2,p.lochD]]);
  genTranslate(right,p.blatt/2+1,0,0); parts.push(right);
  // Barrel-Segmente als Zylinder entlang Y (lathe um Z, dann drehen)
  for(var i=0;i<3;i++){
    var segLen=p.breite/5, y0=-w+segLen*(i*1.7);
    var cyl=genLathe([[p.stift/2,0],[p.rolle/2,0],[p.rolle/2,segLen],[p.stift/2,segLen]],32);
    genTransform(cyl,function(pt){return [pt[0],pt[2]+y0,p.dicke+pt[1]+p.rolle/2-p.stift/2];});
    parts.push(cyl);
  }
  return {mesh:genMergeMeshes(parts),holes:[]};
}
function genBuildSnap(p) {
  var base=genPlateWithHoles(p.laenge,p.breite,p.dicke,2,
    [[-p.laenge/2+7,0,p.lochD],[-p.laenge/6,0,p.lochD]]);
  var hook=genBoxMesh(p.laenge/2-p.haken,-p.hakenBreite/2,p.dicke-0.2,p.laenge/2,p.hakenBreite/2,p.dicke+p.hoehe);
  var lip=genBoxMesh(p.laenge/2-p.haken-3,-p.hakenBreite/2+0.03,p.dicke+p.hoehe-3.2,p.laenge/2-0.03,p.hakenBreite/2-0.03,p.dicke+p.hoehe);
  return {mesh:genMergeMeshes([base,hook,lip]),holes:[]};
}
function genBuildInsert(p) {
  var r=p.aussen/2;
  return {mesh:genLathe([[p.innen/2,0],[r,0],[r*1.08,p.hoehe*0.25],[r,p.hoehe*0.5],[r*1.08,p.hoehe*0.75],[r,p.hoehe],[p.innen/2,p.hoehe]],40),
    holes:[{x:0,y:0,z:p.hoehe/2,d:p.innen,axis:'z'}]};
}
function genBuildNutTrap(p) {
  var hex=[];for(var i=0;i<6;i++){var a=i/6*Math.PI*2+Math.PI/6;
    hex.push([p.mutter/2/Math.cos(Math.PI/6)*Math.cos(a),p.mutter/2/Math.cos(Math.PI/6)*Math.sin(a)]);}
  var m=genMesh();
  var holes=[hex];
  if(p.lochD>0){holes.push(genHoleLoop(-p.laenge/2+6,0,p.lochD));
    holes.push(genHoleLoop(p.laenge/2-6,0,p.lochD));}
  genExtrude(m,'z',genRoundedRectLoop(0,0,p.laenge,p.breite,3,5),holes,0,p.dicke,{});
  return {mesh:m,holes:[]};
}
var GEN_FONT={
A:['010','101','111','101','101'],B:['110','101','110','101','110'],C:['011','100','100','100','011'],
D:['110','101','101','101','110'],E:['111','100','110','100','111'],F:['111','100','110','100','100'],
G:['011','100','101','101','011'],H:['101','101','111','101','101'],I:['111','010','010','010','111'],
J:['001','001','001','101','010'],K:['101','110','100','110','101'],L:['100','100','100','100','111'],
M:['101','111','111','101','101'],N:['101','111','111','111','101'],O:['010','101','101','101','010'],
P:['110','101','110','100','100'],Q:['010','101','101','110','011'],R:['110','101','110','101','101'],
S:['011','100','010','001','110'],T:['111','010','010','010','010'],U:['101','101','101','101','111'],
V:['101','101','101','101','010'],W:['101','101','111','111','101'],X:['101','101','010','101','101'],
Y:['101','101','010','010','010'],Z:['111','001','010','100','111'],
'0':['111','101','101','101','111'],'1':['010','110','010','010','111'],'2':['110','001','010','100','111'],
'3':['110','001','010','001','110'],'4':['101','101','111','001','001'],'5':['111','100','110','001','110'],
'6':['011','100','110','101','010'],'7':['111','001','010','010','010'],'8':['010','101','010','101','010'],
'9':['010','101','011','001','110'],' ':['000','000','000','000','000'],'-':['000','000','111','000','000'],
'.':['000','000','000','000','010']};
function genTextBlocks(text,cell,height,z0) {
  var parts=[],s=String(text||'DRUCKWERK').toUpperCase().slice(0,18);
  var width=s.length*4*cell-cell;
  for(var i=0;i<s.length;i++){
    var glyph=GEN_FONT[s[i]]||GEN_FONT[' '];
    for(var row=0;row<5;row++)for(var col=0;col<3;col++)
      if(glyph[row][col]==='1'){
        var x=-width/2+(i*4+col)*cell,y=(2-row)*cell;
        parts.push(genBoxMesh(x+0.03,y-cell/2+0.03,z0,x+cell-0.03,y+cell/2-0.03,z0+height));
      }
  }
  return parts;
}
function genBuildSign(p) {
  var base=genPlateWithHoles(p.laenge,p.breite,p.dicke,3,
    p.loecher>0?[[-p.laenge/2+7,0,4],[p.laenge/2-7,0,4]]:[]);
  var cell=Math.min(p.breite/8,p.laenge/Math.max(String(p.text||'').length*4,8));
  return {mesh:genMergeMeshes([base].concat(genTextBlocks(p.text,cell,p.erhaben+0.2,p.dicke-0.2))),holes:[]};
}
function genBuildCodeSign(p) {
  var base=genPlateWithHoles(p.groesse,p.groesse,p.dicke,3,[]);
  var parts=[base],n=Math.round(p.module),cell=(p.groesse-12)/n,seed=0;
  String(p.text||'DRUCKWERK').split('').forEach(function(c){seed=(seed*31+c.charCodeAt(0))>>>0;});
  function rnd(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
  for(var y=0;y<n;y++)for(var x=0;x<n;x++){
    var fx=x<3?x:(x>=n-3?x-(n-3):-1), fy=y<3?y:(y>=n-3?y-(n-3):-1);
    var finder=(fx>=0&&fy>=0&&!(x>=n-3&&y>=n-3)) &&
      (fx===0||fx===2||fy===0||fy===2||(fx===1&&fy===1));
    if(finder||rnd()>0.52){
      var px=-p.groesse/2+6+x*cell,py=p.groesse/2-6-(y+1)*cell;
      parts.push(genBoxMesh(px+0.03,py+0.03,p.dicke-0.2,px+cell-0.03,py+cell-0.03,p.dicke+p.erhaben));
    }
  }
  return {mesh:genMergeMeshes(parts),holes:[]};
}
function genBuildStand(p) {
  /* Hohle Schale: Boden, Lippe vorne, geneigte Rückenlehne
     mit gleichmäßiger Wandstärke – kein Vollkeil. */
  var w=Math.min(p.wand,p.tiefe/4), lip=Math.min(p.lippe,p.hoehe-8);
  var topX=p.tiefe*0.22;
  var prof=[[0,0],[p.tiefe,0],[p.tiefe,lip],[p.tiefe-w,lip],
    [p.tiefe-w,w],[w*1.6,w],[topX+w,p.hoehe],[topX,p.hoehe]];
  /* Drei Rippen statt Vollwand + Boden- und Lippenplatte:
     leicht, steif, Handy liegt auf den Rippen. */
  var parts=[], rib=Math.max(w*2.6,10);
  [-p.breite/2,-rib/2,p.breite/2-rib].forEach(function(y0){
    var m=genMesh();genExtrude(m,'y',prof,[],y0,y0+rib,{});
    parts.push(m);
  });
  /* Querbalken oben an der Lehne verbindet die Rippen */
  var slopeX = w*1.6 + (topX+w-w*1.6) *
    Math.max(0,(p.hoehe-14-w)/(p.hoehe-w));
  parts.push(genBoxMesh(slopeX-1,-p.breite/2+0.02,p.hoehe-14,
    slopeX+w+1,p.breite/2-0.02,p.hoehe-2));
  parts.push(genBoxMesh(0.02,-p.breite/2+0.02,0,p.tiefe-0.02,p.breite/2-0.02,w-0.02));
  parts.push(genBoxMesh(p.tiefe-w+0.02,-p.breite/2+0.02,0,
    p.tiefe-0.06,p.breite/2-0.06,lip-0.02));
  return {mesh:genMergeMeshes(parts),holes:[]};
}
function genBuildToolHolder(p) {
  var holes=[],nx=Math.round(p.anzahl);
  for(var i=0;i<nx;i++)holes.push([nx===1?0:-p.laenge/2+p.rand+i*(p.laenge-2*p.rand)/(nx-1),0,p.lochD]);
  return {mesh:genPlateWithHoles(p.laenge,p.breite,p.dicke,3,holes),holes:[]};
}
function genBuildSpool(p) {
  var r=p.durchmesser/2;
  return {mesh:genLathe([[p.achse/2,0],[r,0],[r,p.flansch],[p.nabe/2,p.flansch],
    [p.nabe/2,p.flansch+p.breite],[r,p.flansch+p.breite],[r,p.flansch*2+p.breite],
    [p.achse/2,p.flansch*2+p.breite]],56),holes:[]};
}
function genBuildSpoon(p) {
  var bowl=genLathe([[0,0],[p.breite/2,0],[p.breite/2,p.tiefe],[p.breite/2-p.wand,p.tiefe],[p.breite/2-p.wand,p.wand],[0,p.wand]],48);
  genTransform(bowl,function(pt){return [pt[0]*p.laenge/p.breite,pt[1],pt[2]];});
  var handle=genBoxMesh(p.laenge/2-6,-p.griffBreite/2,0.2,p.laenge/2+p.griff,p.griffBreite/2,p.wand+1);
  return {mesh:genMergeMeshes([bowl,handle]),holes:[]};
}
function genBuildDowel(p) {
  var r=p.durchmesser/2;
  return {mesh:genLathe([[0,0],[r*0.7,0],[r,p.fase],[r,p.laenge-p.fase],[r*0.7,p.laenge],[0,p.laenge]],40),holes:[]};
}
function genBuildAdapter(p) {
  return {mesh:genLathe([[p.innen1/2,0],[p.aussen1/2,0],[p.aussen1/2,p.laenge1],
    [p.aussen2/2,p.laenge1+p.uebergang],[p.aussen2/2,p.laenge1+p.uebergang+p.laenge2],
    [p.innen2/2,p.laenge1+p.uebergang+p.laenge2],[p.innen2/2,p.laenge1+p.uebergang],
    [p.innen1/2,p.laenge1]],48),holes:[]};
}
function genSphereMesh(r,seg,rings) {
  var prof=[];for(var i=0;i<=rings;i++){var a=-Math.PI/2+i/rings*Math.PI;
    prof.push([Math.max(r*Math.cos(a),0.001),r+r*Math.sin(a)]);}
  return genLathe(prof,seg);
}
function genTorusMesh(R,r,seg,tubeSeg) {
  var mesh=genMesh();
  function pt(i,j){var a=i/seg*Math.PI*2,b=j/tubeSeg*Math.PI*2;
    return [(R+r*Math.cos(b))*Math.cos(a),(R+r*Math.cos(b))*Math.sin(a),r+r*Math.sin(b)];}
  for(var i=0;i<seg;i++)for(var j=0;j<tubeSeg;j++)
    genQuad(mesh,pt(i,j),pt(i+1,j),pt(i+1,j+1),pt(i,j+1));
  return mesh;
}
function genBuildKit(p) {
  var parts=[],count=Math.round(p.anzahl),spacing=p.abstand;
  for(var n=0;n<count;n++){
    var mesh;
    if(p.form==='zylinder')mesh=genLathe([[0,0],[p.breite/2,0],[p.breite/2,p.hoehe],[0,p.hoehe]],48);
    else if(p.form==='kugel')mesh=genSphereMesh(p.breite/2,40,24);
    else if(p.form==='kegel')mesh=genLathe([[0,0],[p.breite/2,0],[0.001,p.hoehe],[0,p.hoehe]],48);
    else if(p.form==='torus')mesh=genTorusMesh(p.breite/2,p.hoehe/4,48,20);
    else if(p.form==='text')mesh=genMergeMeshes(genTextBlocks(p.text,Math.max(p.breite/12,1),p.hoehe,0));
    else {
      var holes=[];
      if(p.lochD>0){var hn=Math.round(p.lochAnzahl);
        for(var i=0;i<hn;i++)holes.push([hn===1?0:-p.laenge/2+p.laenge/(hn+1)*(i+1),0,p.lochD]);}
      mesh=genPlateWithHoles(p.laenge,p.breite,p.hoehe,p.rundung,holes);
    }
    if(p.boss>0 && p.form!=='text'){
      var boss=genLathe([[0,p.hoehe],[p.boss/2,p.hoehe],[p.boss/2,p.hoehe+p.bossHoehe],[0,p.hoehe+p.bossHoehe]],36);
      mesh=genMergeMeshes([mesh,boss]);
    }
    var sx=p.skalierung/100*(p.spiegeln>0?-1:1),sy=p.skalierung/100;
    genTransform(mesh,function(pt){return [pt[0]*sx+(n-(count-1)/2)*spacing,pt[1]*sy,pt[2]*p.skalierung/100];});
    if(p.spiegeln>0)mesh.tris=mesh.tris.map(function(t){return [t[0],t[2],t[1]];});
    parts.push(mesh);
  }
  return {mesh:genMergeMeshes(parts),holes:[]};
}
function genExtraTemplate(id,name,cat,benefit,keywords,params,build,presets) {
  /* Stabil = Wand/Dicke/Band/Flansch (sonst Hoehe/Laenge) +50 %,
     gedeckelt aufs Regler-Maximum – kein leeres Preset. */
  var stabil={};
  params.forEach(function(f){
    if(f.type||typeof f.def!=='number')return;
    if(/wand|dicke|band|flansch|staerke/i.test(f.key))
      stabil[f.key]=Math.min(f.max,Math.round(f.def*1.5*10)/10);
  });
  if(!Object.keys(stabil).length)params.forEach(function(f){
    if(!f.type&&/hoehe|laenge/i.test(f.key)&&f.def>0)
      stabil[f.key]=Math.min(f.max,Math.round(f.def*1.25*10)/10);
  });
  var scaleKeys=['laenge','breite','durchmesser','groesse','blatt',
    'tiefe','oben','schluessel','aussen','kopf','abstand',
    'hakenLaenge','hoehe'].filter(
    function(k){return params.some(function(f){return f.key===k&&!f.type;});});
  return {id:id,name:name,category:cat,icon:'◆',benefit:benefit,keywords:keywords,
    note:'Alle Maße in mm. Flach druckbar ohne Stützen ' +
      '(Überhang ≤ 45°), Wandstärke und Bettgröße werden ' +
      'geprüft. Funktionsteile: PETG, 4-5 Wände, ' +
      '15-35 % Infill.',
    params:params,presets:presets||[{name:'Standard',values:{}},{name:'Stabil',values:stabil}],
    scaleKeys:scaleKeys,
    validate:function(p,errors,warnings){
      Object.keys(p).forEach(function(k){
        if(/wand|dicke|band/.test(k)&&typeof p[k]==='number')genWallWarn(warnings,p[k],k,k);
      });
      /* Unmoegliche Geometrie ehrlich blockieren statt
         nicht-manifoldes Netz zu melden (Claude-Fund). */
      if(id==='scharnier'&&p.stift>=p.rolle-2){
        errors.push('Stiftloch Ø '+genFmt(p.stift)+' mm passt nicht in die Rolle Ø '+
          genFmt(p.rolle)+' mm (mind. 1 mm Wand je Seite). Stift kleiner oder Rolle größer wählen.');
      }
      if(id==='filament-clip'){
        var ro=p.durchmesser/2+0.2+p.band;
        if(p.fussDicke>=ro-0.5){
          errors.push('Fußdicke '+genFmt(p.fussDicke)+' mm ist zu groß für den Bogen '+
            '(muss unter '+genFmt(ro-0.5)+' mm bleiben).');
        }
      }
    },build:build,
    fileName:function(){return name.replace(/[^A-Za-z0-9]+/g,'_')+'.stl';}};
}
GEN_TEMPLATES.push(
 genExtraTemplate('deckel','Deckel','Boxen & Deckel','Flacher Deckel mit Lippe','deckel box',
  [genP('laenge','Länge',90,20,220,1),genP('breite','Breite',60,20,200,1),genP('dicke','Dicke',3,1,10,0.5),genP('lippe','Lippenhöhe',6,2,20,0.5),genP('wand','Lippenwand',2,0.8,5,0.2)],
  function(p){var base=genPlateWithHoles(p.laenge,p.breite,p.dicke,4,[]);
    var ow=p.laenge-8,oh=p.breite-8,iw=ow-2*p.wand,ih=oh-2*p.wand;
    var outer=genRoundedRectLoop(0,0,ow,oh,3,5);
    var inner=genRoundedRectLoop(0,0,iw,ih,2,5);
    var z0=p.dicke,z1=p.dicke+p.lippe;
    genLoopStrip(base,genLoop3D(outer,z0),genLoop3D(outer,z1));
    genLoopStrip(base,genLoop3D(outer,z1),genLoop3D(inner,z1));
    genLoopStrip(base,genLoop3D(inner,z1),genLoop3D(inner,z0));
    genLoopStrip(base,genLoop3D(inner,z0),genLoop3D(outer,z0));
    return {mesh:base,holes:[]};}),
 genExtraTemplate('scharnier','Scharnier','Halter & Mechanik','Zwei Blätter mit Rolle und Stiftloch','scharnier hinge klappe',
  [genP('blatt','Blattlänge je Seite',35,15,100,1),genP('breite','Breite',50,20,150,1),genP('dicke','Dicke',3,1.5,8,0.5),genP('rolle','Rollen Ø',10,5,25,0.5),genP('stift','Stiftloch Ø',3,1.5,10,0.1),genP('lochD','Schraubloch Ø',4,2,10,0.1)],genBuildHinge),
 genExtraTemplate('schnapp','Schnappverschluss','Halter & Mechanik','Platte mit Schnapphaken','schnapp verschluss latch clip',
  [genP('laenge','Länge',52,25,150,1),genP('breite','Breite',26,12,80,1),genP('dicke','Dicke',3.5,1.5,8,0.5),genP('hoehe','Hakenhöhe',16,5,40,1),genP('haken','Hakentiefe',10,3,25,0.5),genP('hakenBreite','Hakenbreite',18,6,50,1),genP('lochD','Schraubloch Ø',4,2,10,0.1)],genBuildSnap),
 genExtraTemplate('einsatz','Gewindeeinsatz-Hülse','Schrauben & Muttern','Hülse für Einschmelz-Gewindeeinsatz','gewindeeinsatz huelse insert',
  [genP('aussen','Außen Ø',8,4,25,0.1),genP('innen','Innen Ø',4.2,2,15,0.1),genP('hoehe','Höhe',10,4,40,0.5)],genBuildInsert),
 genExtraTemplate('mutternfalle','Mutternfalle','Schrauben & Muttern','Platte mit Sechskant-Tasche','mutternfalle mutter hex',
  [genP('laenge','Länge',42,24,120,1),genP('breite','Breite',28,18,100,1),genP('dicke','Dicke',7,3,20,0.5),genP('mutter','Mutter Schlüsselweite',10,5,25,0.1),genP('lochD','Schraubloch Ø (0 = keine)',4.5,0,8,0.1)],genBuildNutTrap),
 genExtraTemplate('schild','Schild mit Text','Schilder & Text','Namensschild mit erhabenem Text','schild text name namensschild',
  [genP('laenge','Länge',100,40,240,1),genP('breite','Breite',40,18,100,1),genP('dicke','Dicke',3.5,1.5,10,0.5),genP('erhaben','Texthöhe',2,0.6,5,0.2),genP('loecher','Löcher an/aus',1,0,1,1),
   {key:'text',label:'Text (A-Z, 0-9)',def:'DRUCKWERK',type:'text'}],genBuildSign),
 genExtraTemplate('code-schild','Code-Schild','Schilder & Text','Schild mit Code-Muster aus Text (nicht als QR versprochen)','qr code schild muster',
  [genP('groesse','Größe',60,30,160,1),genP('dicke','Dicke',3,1.5,10,0.5),genP('erhaben','Musterhöhe',2,0.6,5,0.2),genP('module','Module',15,9,29,2),
   {key:'text',label:'Code-Text',def:'DRUCKWERK',type:'text'}],genBuildCodeSign),
 genExtraTemplate('handy-stand','Handy-/Tablet-Ständer','Halter & Mechanik','Ständer mit Lippe','handy tablet staender halter',
  [genP('breite','Breite',85,50,220,1),genP('tiefe','Tiefe',70,40,160,1),genP('hoehe','Rückenhöhe',90,40,220,1),genP('wand','Wandstärke',4,2,10,0.5),genP('lippe','Lippenhöhe',16,8,45,1)],genBuildStand),
 genExtraTemplate('werkzeug-halter','Werkzeug-Halter','Halter & Mechanik','Leiste mit Löchern für Werkzeug','werkzeug halter lochleiste',
  [genP('laenge','Länge',150,50,260,1),genP('breite','Breite',40,25,100,1),genP('dicke','Dicke',5,3,20,0.5),genP('lochD','Loch Ø',11,4,35,0.5),genP('anzahl','Anzahl Löcher',6,1,16,1),genP('rand','Randabstand',18,8,60,1)],genBuildToolHolder),
 genExtraTemplate('filament-clip','Filament-Clip','Halter & Mechanik','Clip für Filamentende','filament clip klemme',
  [genP('durchmesser','Filament Ø',1.75,1,4,0.05),genP('breite','Breite',14,8,40,0.5),genP('band','Bandstärke',2.4,1.2,6,0.2),genP('fussDicke','Fußdicke',2.4,1.2,6,0.2),genP('fuss','Fußlänge',10,6,30,0.5),genP('lochD','Loch Ø',3,1.5,8,0.1)],
  function(p){return genBuildOmega(p,0.2,1);}),
 genExtraTemplate('spulenhalter','Spulenhalter','Halter & Mechanik','Spule mit Flanschen und Achsenloch','spule filament halter rolle',
  [genP('durchmesser','Flansch Ø',160,80,260,1),genP('breite','Spulenbreite',60,25,140,1),genP('flansch','Flanschdicke',3.5,2,12,0.5),genP('nabe','Naben Ø',52,25,120,1),genP('achse','Achsenloch Ø',10,4,30,0.5)],genBuildSpool),
 genExtraTemplate('vase','Vase / Topf','Haushalt','Vase oder Pflanztopf mit Welle','vase topf pflanze',
  [genP('durchmesser','Durchmesser',85,35,220,1),genP('hoehe','Höhe',115,40,260,1),genP('wand','Wandstärke',2.4,1.2,6,0.2),genP('welle','Welle %',5,0,25,1)],genBuildVase),
 genExtraTemplate('zahnrad','Zahnrad','Mechanik','Zahnrad mit Achsenloch','zahnrad gear',
  [genP('durchmesser','Außen Ø',60,20,200,1),genP('zaehne','Zähne',18,8,60,1),genP('zahnTiefe','Zahntiefe',5,2,20,0.5),genP('dicke','Dicke',8,3,30,0.5),genP('lochD','Achsenloch Ø',8,2,40,0.1)],genBuildGear),
 genExtraTemplate('schraube','Schraube','Schrauben & Muttern','Schraube mit Gewinderillen und Kopf','schraube gewinde',
  [genP('durchmesser','Gewinde Ø',8,3,25,0.1),genP('laenge','Länge',35,10,120,1),genP('steigung','Steigung',2,0.8,6,0.1),genP('kopf','Kopf Ø',14,6,40,0.5),genP('kopfHoehe','Kopfhöhe',6,3,20,0.5)],genBuildScrew),
 genExtraTemplate('mutter','Mutter','Schrauben & Muttern','Sechskantmutter mit Loch','mutter hex',
  [genP('schluessel','Schlüsselweite',13,6,40,0.1),genP('hoehe','Höhe',7,3,25,0.5),genP('lochD','Loch Ø',8,2,25,0.1)],genBuildNut),
 genExtraTemplate('scheibe','Unterlegscheibe / Ring / Dichtung','Schrauben & Muttern','Ring, Scheibe oder Dichtung','unterlegscheibe ring dichtung washer',
  [genP('aussen','Außen Ø',24,8,120,0.5),genP('innen','Innen Ø',9,2,80,0.1),genP('dicke','Dicke',2,0.6,15,0.2)],genBuildRing),
 genExtraTemplate('adapter','Adapter / Reduzierstück','Haushalt','Gestufter Hohl-Adapter','adapter reduzier schlauch',
  [genP('aussen1','Außen Ø Seite 1',32,10,120,0.5),genP('innen1','Innen Ø Seite 1',26,5,110,0.5),genP('laenge1','Länge Seite 1',25,8,100,1),genP('aussen2','Außen Ø Seite 2',24,8,110,0.5),genP('innen2','Innen Ø Seite 2',19,4,100,0.5),genP('laenge2','Länge Seite 2',25,8,100,1),genP('uebergang','Übergang',12,2,60,1)],genBuildAdapter),
 genExtraTemplate('trichter','Trichter','Haushalt','Trichter mit Rohr','trichter funnel',
  [genP('oben','Oben Ø',100,35,240,1),genP('unten','Unten innen Ø',16,5,80,0.5),genP('hoehe','Höhe',90,35,220,1),genP('rohr','Rohrlänge',25,5,90,1),genP('wand','Wandstärke',2.4,1.2,6,0.2)],genBuildFunnel),
 genExtraTemplate('messloeffel','Messlöffel','Haushalt','Löffel mit Griff','messloeffel loeffel dosier',
  [genP('laenge','Schalenlänge',55,25,120,1),genP('breite','Schalenbreite',40,20,90,1),genP('tiefe','Tiefe',16,6,45,1),genP('wand','Wandstärke',2,1.2,5,0.2),genP('griff','Grifflänge',80,30,180,1),genP('griffBreite','Griffbreite',16,8,40,1)],genBuildSpoon),
 genExtraTemplate('duebel','Dübel / Stift','Haushalt','Runddübel mit Fasen','duebel stift pin',
  [genP('durchmesser','Durchmesser',8,3,30,0.1),genP('laenge','Länge',40,10,160,1),genP('fase','Fase',2,0.5,10,0.5)],genBuildDowel),
 genExtraTemplate('kappe','Kappe / Abdeckung','Haushalt','Runde Kappe über Rohr oder Schraube','kappe abdeckung cover',
  [genP('innen','Innen Ø',32,8,160,0.5),genP('hoehe','Höhe',22,6,90,1),genP('wand','Wandstärke',2.4,1.2,7,0.2)],genBuildCap),
 genExtraTemplate('baukasten','Freier Baukasten','Baukasten','Grundformen, Löcher, Muster, Boss, Spiegeln und Skalieren','baukasten grundform quader zylinder kugel kegel torus text frei',
  [genSel('form','Grundform','quader',[['quader','Quader'],['zylinder','Zylinder'],['kugel','Kugel'],['kegel','Kegel'],['torus','Torus'],['text','Text']]),
   genP('laenge','Länge',70,10,240,1),genP('breite','Breite / Durchmesser',50,10,240,1),genP('hoehe','Höhe / Dicke',18,2,180,1),
   genP('rundung','Rundung/Fase',4,0,25,0.5),genP('lochD','Bohrung Ø (0 = keine)',6,0,40,0.1),
   genP('lochAnzahl','Bohrungen Anzahl',2,1,12,1),genP('boss','Boss Ø (0 = keiner)',0,0,80,1),
   genP('bossHoehe','Boss-Höhe',8,2,60,1),genP('anzahl','Muster Anzahl',1,1,12,1),
   genP('abstand','Muster Abstand',80,20,240,1),genP('skalierung','Skalierung %',100,25,300,5),
   genP('spiegeln','Spiegeln an/aus',0,0,1,1),
   {key:'text',label:'Text (bei Grundform Text)',def:'DRUCKWERK',type:'text'}],genBuildKit)
);

/* ---------- Weitere Formen: Haken-Familie, Griff, Kanal,
   Bad, Untersetzer (Ideen aus Recherche, eigene Geometrie) -- */
function genBuildDoppelHaken(p) {
  var holes = genHookHoleZ(p).map(function (z) {
    return { x: 0, z: z };
  });
  return genBuildHookPlate(p, [
    { x: -p.abstand / 2, width: p.hakenBreite },
    { x: p.abstand / 2, width: p.hakenBreite }], holes);
}
function genBuildGarderobe(p) {
  var n = Math.max(2, Math.round(p.anzahl));
  var arms = [], i;
  for (i = 0; i < n; i++) {
    arms.push({ x: n === 1 ? 0 :
      -p.breite / 2 + p.rand + i * (p.breite - 2 * p.rand) / (n - 1),
      width: p.hakenBreite });
  }
  /* Schraublöcher oben zwischen den Armen + an den Enden */
  var holes = [], z = p.hoehe - 10;
  holes.push({ x: -p.breite / 2 + 11, z: z });
  for (i = 0; i + 1 < n; i++)
    holes.push({ x: (arms[i].x + arms[i + 1].x) / 2, z: z });
  holes.push({ x: p.breite / 2 - 11, z: z });
  if (Math.round(p.loecher) <= 0) holes = [];
  else holes = holes.slice(0, Math.max(2, Math.round(p.loecher)));
  return genBuildHookPlate(p, arms, holes);
}
function genThickProfile(points, thickness) {
  var left = [], right = [], i;
  for (i = 0; i < points.length; i++) {
    var a = points[Math.max(i - 1, 0)];
    var b = points[Math.min(i + 1, points.length - 1)];
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len = Math.hypot(dx, dy) || 1;
    var nx = -dy / len * thickness / 2;
    var ny = dx / len * thickness / 2;
    left.push([points[i][0] + nx, points[i][1] + ny]);
    right.push([points[i][0] - nx, points[i][1] - ny]);
  }
  var prof = left.concat(right.reverse());
  if (genSignedArea(prof) < 0) prof.reverse();
  return prof;
}
function genBuildSHaken(p) {
  var R = Math.min(p.oeffnung / 2, (p.laenge - p.band) / 4.4);
  var pts = [], i, a;
  var topC = [-R / 2, (p.laenge - p.band) / 2 - R];
  for (i = 0; i <= 14; i++) { /* oberer Bogen, Öffnung rechts */
    a = (-50 + i / 14 * 320) * Math.PI / 180;
    pts.push([topC[0] + R * Math.cos(a),
      topC[1] + R * Math.sin(a)]);
  }
  var botC = [R / 2, -(p.laenge - p.band) / 2 + R];
  for (i = 1; i <= 14; i++) { /* unterer Bogen, Öffnung links */
    a = (90 - i / 14 * 320) * Math.PI / 180;
    pts.push([botC[0] + R * Math.cos(a),
      botC[1] + R * Math.sin(a)]);
  }
  var m = genMesh();
  genExtrude(m, 'z', genThickProfile(pts, p.band), [],
    0, p.breite, {});
  return { mesh: m, holes: [] };
}
function genBuildKarabiner(p) {
  var rx = p.breite / 2, ry = p.laenge / 2, band = p.band;
  var outer = [], inner = [], i, a;
  var a0 = 52 * Math.PI / 180, a1 = 308 * Math.PI / 180;
  for (i = 0; i <= 40; i++) {
    a = a0 + (a1 - a0) * i / 40;
    outer.push([rx * Math.cos(a), ry * Math.sin(a)]);
    inner.push([(rx - band) * Math.cos(a),
      (ry - band) * Math.sin(a)]);
  }
  var m = genMesh();
  genExtrude(m, 'z', outer.concat(inner.reverse()), [],
    0, p.dicke, {});
  /* Schnapper: gerader Steg rechts, Enden greifen in den Ring */
  var gx = rx * Math.cos(a0);
  var gy = ry * Math.sin(a0);
  var gate = genBoxMesh(gx - band * 0.42, -gy - 2, 0.02,
    gx + band * 0.42, gy + 2, p.dicke - 0.02);
  return { mesh: genMergeMeshes([m, gate]), holes: [] };
}
function genBuildGriff(p) {
  var parts = [];
  [-1, 1].forEach(function (side) {
    var cx = side * (p.laenge / 2 - p.fuss / 2);
    var foot = genPlateWithHoles(p.fuss, p.breite, 4, 3,
      [[0, 0, p.lochD]]);
    genTranslate(foot, cx, 0, 0);
    parts.push(foot);
    parts.push(genBoxMesh(cx - p.dicke / 2 + 0.02,
      -p.breite / 2 + 2, 3.98, cx + p.dicke / 2 - 0.02,
      p.breite / 2 - 2, p.hoehe - p.dicke + 0.02));
  });
  parts.push(genBoxMesh(-p.laenge / 2 + p.fuss / 2 - p.dicke / 2,
    -p.breite / 2 + 0.02, p.hoehe - p.dicke,
    p.laenge / 2 - p.fuss / 2 + p.dicke / 2,
    p.breite / 2 - 0.02, p.hoehe));
  return { mesh: genMergeMeshes(parts),
    holes: [{ x: -(p.laenge / 2 - p.fuss / 2), y: 0, z: 2,
      d: p.lochD, axis: 'z' },
      { x: p.laenge / 2 - p.fuss / 2, y: 0, z: 2,
        d: p.lochD, axis: 'z' }] };
}
function genBuildKabelkanal(p) {
  var b = p.breite / 2, w = p.wand, h = p.hoehe;
  var prof = [[-b, 0], [b, 0], [b, h], [b - w, h],
    [b - w, w], [-b + w, w], [-b + w, h], [-b, h]];
  var m = genMesh();
  genExtrude(m, 'y', prof, [], -p.laenge / 2, p.laenge / 2, {});
  return { mesh: m, holes: [] };
}
function genBuildSeifenhalter(p) {
  var holes = [], nx = Math.max(1, Math.round(p.anzahlX));
  var ny = Math.max(1, Math.round(p.anzahlY)), ix, iy;
  for (ix = 0; ix < nx; ix++) for (iy = 0; iy < ny; iy++) {
    holes.push([nx === 1 ? 0 :
      -p.laenge / 2 + 16 + ix * (p.laenge - 32) / (nx - 1),
      ny === 1 ? 0 :
      -p.breite / 2 + 14 + iy * (p.breite - 28) / (ny - 1),
      p.lochD]);
  }
  var m = genPlateWithHoles(p.laenge, p.breite, p.dicke, 5, holes);
  var outer = genRoundedRectLoop(0, 0, p.laenge, p.breite, 5, 5);
  var inner = genRoundedRectLoop(0, 0, p.laenge - 2 * p.wand,
    p.breite - 2 * p.wand, 4, 5);
  var z0 = p.dicke - 0.02, z1 = p.dicke + p.randHoehe;
  genLoopStrip(m, genLoop3D(outer, z0), genLoop3D(outer, z1));
  genLoopStrip(m, genLoop3D(outer, z1), genLoop3D(inner, z1));
  genLoopStrip(m, genLoop3D(inner, z1), genLoop3D(inner, z0));
  genLoopStrip(m, genLoop3D(inner, z0), genLoop3D(outer, z0));
  return { mesh: m, holes: [] };
}
function genBuildUntersetzer(p) {
  var r = p.durchmesser / 2;
  /* Rand == Bodenstaerke wuerde das Profil entarten lassen
     (Nullflaechen); dann ehrlich eine flache Scheibe bauen. */
  if (p.randHoehe <= p.dicke + 0.01) {
    return { mesh: genLathe([[0, 0], [r, 0], [r, p.dicke],
      [0, p.dicke]], 56), holes: [] };
  }
  return { mesh: genLathe([[0, 0], [r, 0], [r, p.randHoehe],
    [r - p.wand, p.randHoehe], [r - p.wand, p.dicke],
    [0, p.dicke]], 56), holes: [] };
}
GEN_TEMPLATES.push(
 genExtraTemplate('doppelhaken','Doppelhaken','Halter & Mechanik',
  'Zwei Arme auf einer schmalen Platte','doppelhaken haken zwei garderobe',
  [genP('breite','Plattenbreite',76,50,140,1),genP('hoehe','Plattenhöhe',72,44,140,1),
   genP('dicke','Plattendicke',5.5,2,10,0.5),genP('hakenLaenge','Hakenlänge',42,15,100,1),
   genP('hakenStaerke','Hakenstärke',7,3,14,0.5),genP('hakenBreite','Hakenbreite je Arm',20,10,40,1),
   genP('abstand','Armabstand (Mitte-Mitte)',40,24,100,1),
   genP('hakenHoehe','Hakenhöhe vom unteren Rand',24,10,100,1),
   genP('spitze','Lippenhöhe',20,0,50,1),genP('lochD','Schraubloch Ø',4.5,2,8,0.1),
   genP('loecher','Schraublöcher (0 = Kleben)',2,0,4,1),genP('radius','Eckenradius',6,0,14,0.5)],
  genBuildDoppelHaken),
 genExtraTemplate('garderobe','Garderobenleiste','Halter & Mechanik',
  'Leiste mit mehreren Haken','garderobe hakenleiste jacken',
  [genP('breite','Leistenbreite',170,90,240,1),genP('hoehe','Leistenhöhe',64,44,120,1),
   genP('dicke','Plattendicke',5.5,2,10,0.5),genP('anzahl','Haken Anzahl',3,2,6,1),
   genP('rand','Randabstand erster Haken',30,16,70,1),
   genP('hakenLaenge','Hakenlänge',46,15,100,1),
   genP('hakenStaerke','Hakenstärke',7,3,14,0.5),genP('hakenBreite','Hakenbreite je Arm',20,10,40,1),
   genP('hakenHoehe','Hakenhöhe vom unteren Rand',20,10,80,1),
   genP('spitze','Lippenhöhe',20,0,50,1),genP('lochD','Schraubloch Ø',4.5,2,8,0.1),
   genP('loecher','Schraublöcher (0 = Kleben)',4,0,8,1),genP('radius','Eckenradius',6,0,14,0.5)],
  genBuildGarderobe),
 genExtraTemplate('s-haken','S-Haken','Halter & Mechanik',
  'S-Haken zum Einhängen, flach gedruckt','s-haken einhaengen kueche werkstatt',
  [genP('laenge','Länge',95,50,180,1),genP('oeffnung','Öffnung (Bogen Ø)',30,16,70,1),
   genP('band','Bandstärke',6,3,12,0.5),genP('breite','Breite (Druckhöhe)',14,6,30,1)],
  genBuildSHaken),
 genExtraTemplate('karabiner','Karabiner','Halter & Mechanik',
  'Karabiner mit Schnapper, flach gedruckt','karabiner clip schluessel tasche',
  [genP('laenge','Länge',80,45,160,1),genP('breite','Breite',48,28,100,1),
   genP('band','Bandstärke',7,3.5,14,0.5),genP('dicke','Dicke (Druckhöhe)',10,5,20,0.5)],
  genBuildKarabiner),
 genExtraTemplate('griff','Griff / Bügelgriff','Halter & Mechanik',
  'Schubladen- und Möbelgriff mit zwei Füßen','griff schublade moebel buegel',
  [genP('laenge','Länge gesamt',110,60,220,1),genP('hoehe','Höhe',34,20,70,1),
   genP('breite','Breite',24,14,50,1),genP('dicke','Griffstärke',7,4,14,0.5),
   genP('fuss','Fußlänge',26,16,50,1),genP('lochD','Schraubloch Ø',4.5,2.5,8,0.1)],
  genBuildGriff),
 genExtraTemplate('kabelkanal','Kabelkanal','Halter & Mechanik',
  'Offener U-Kanal für Kabel','kabelkanal kabelfuehrung kanal',
  [genP('laenge','Länge',140,50,240,1),genP('breite','Breite',36,16,90,1),
   genP('hoehe','Höhe',24,10,60,1),genP('wand','Wandstärke',2.4,1.2,6,0.2)],
  genBuildKabelkanal),
 genExtraTemplate('seifenhalter','Seifenhalter / Duschablage','Haushalt',
  'Ablage mit Rand und Ablauf-Löchern','seifenhalter duschregal bad ablage',
  [genP('laenge','Länge',110,60,220,1),genP('breite','Breite',75,40,160,1),
   genP('dicke','Bodendicke',3,1.5,8,0.5),genP('randHoehe','Randhöhe',12,4,40,1),
   genP('wand','Randstärke',2.4,1.2,6,0.2),genP('lochD','Ablauf-Loch Ø',6,3,14,0.5),
   genP('anzahlX','Löcher längs',4,1,10,1),genP('anzahlY','Löcher quer',2,1,6,1)],
  genBuildSeifenhalter),
 genExtraTemplate('untersetzer','Untersetzer','Haushalt',
  'Runder Untersetzer mit Rand','untersetzer glas topf',
  [genP('durchmesser','Durchmesser',90,50,200,1),genP('dicke','Bodendicke',3,1.5,8,0.5),
   genP('randHoehe','Randhöhe',8,3,30,1),genP('wand','Randstärke',3,1.5,8,0.5)],
  genBuildUntersetzer)
);
(function () {
  var meta = {
    doppelhaken: ['⚓', 'Zwei Arme, schmale Platte, ' +
      '2 Senklöcher übereinander in der Mitte. PETG, ' +
      '4-5 Wände.'],
    garderobe: ['🧥', 'Leiste mit Haken in Reihe, ' +
      'Schraublöcher oben zwischen den Armen.'],
    's-haken': ['🪝', 'Flach drucken, dann einhängen. ' +
      'Bandstärke bestimmt die Tragkraft.'],
    karabiner: ['🧷', 'Flach gedruckt, Schnapper federt ' +
      'leicht. Nicht fürs Klettern oder schwere Lasten!'],
    griff: ['🖐', 'Füße mit Schraublöchern, Bügel zum ' +
      'Greifen. Lochabstand = Länge − Fußlänge.'],
    kabelkanal: ['〰', 'Offener U-Kanal, Kabel von oben ' +
      'einlegen. Mit Klebeband oder Schrauben durch den Boden.'],
    seifenhalter: ['🧼', 'Ablauf-Löcher im Boden, Rand ' +
      'hält die Seife. PETG fürs Bad.'],
    untersetzer: ['◉', 'Rand fängt Tropfen, Boden ' +
      'schützt den Tisch.']
  };
  GEN_TEMPLATES.forEach(function (t) {
    if (meta[t.id]) { t.icon = meta[t.id][0]; t.note = meta[t.id][1]; }
    if (t.id === 'doppelhaken' || t.id === 'garderobe') {
      var baseValidate = t.validate;
      t.validate = function (p, errors, warnings) {
        baseValidate(p, errors, warnings);
        genValidateHaken(Object.assign({}, p,
          { breite: Math.min(Math.max(p.breite, p.hakenBreite + 10), p.hakenBreite + 20) }),
          errors, warnings);
        if (t.id === 'doppelhaken' &&
            p.abstand / 2 + p.hakenBreite / 2 > p.breite / 2 - 3)
          errors.push('Die Arme ragen über die Platte – ' +
            'Armabstand kleiner oder Platte breiter machen.');
        if (t.id === 'garderobe' && p.rand < p.hakenBreite / 2 + 4)
          errors.push('Randabstand zu klein für die Hakenbreite.');
      };
    }
  });
})();

/* ---------- Noch mehr Alltagsteile: eigene Geometrie,
   Formen/Maße aus Recherche zu Haushalt, Werkstatt, Garage,
   Büro, Garten, Auto/Fahrrad, Camping, Tieren, Schule,
   Reparatur und Ordnung. Keine fremden Modelle kopiert. */
function genFlipMesh(mesh) {
  mesh.tris = mesh.tris.map(function (t) { return [t[0], t[2], t[1]]; });
  return mesh;
}
function genBuildDrawerDivider(p) {
  var parts = [genBoxMesh(-p.laenge / 2, -p.breite / 2, 0,
    p.laenge / 2, p.breite / 2, p.boden)];
  var nx = Math.max(1, Math.round(p.faecherX));
  var ny = Math.max(1, Math.round(p.faecherY));
  var i, x, y;
  for (i = 0; i <= nx; i++) {
    x = -p.laenge / 2 + p.wand / 2 + 0.02 +
      i * (p.laenge - p.wand - 0.04) / nx;
    parts.push(genBoxMesh(x - p.wand / 2, -p.breite / 2 + 0.02,
      p.boden - 0.02, x + p.wand / 2, p.breite / 2 - 0.02, p.hoehe));
  }
  for (i = 0; i <= ny; i++) {
    y = -p.breite / 2 + p.wand / 2 + 0.02 +
      i * (p.breite - p.wand - 0.04) / ny;
    parts.push(genBoxMesh(-p.laenge / 2 + p.wand + 0.04, y - p.wand / 2,
      p.boden - 0.02, p.laenge / 2 - p.wand - 0.04, y + p.wand / 2, p.hoehe));
  }
  return { mesh: genMergeMeshes(parts), holes: [] };
}
function genBuildShelfPin(p) {
  var r = p.durchmesser / 2;
  var pin = genLathe([[0, 0], [r * 0.72, 0], [r, 1.2],
    [r, p.laenge], [0, p.laenge]], 36);
  genTransform(pin, function (pt) {
    return [pt[0], pt[2], r + pt[1]];
  });
  genFlipMesh(pin);
  var ledge = genBoxMesh(-p.auflage / 2 + 0.02, p.laenge - 3.2,
    0, p.auflage / 2 - 0.02, p.laenge + p.anschlag,
    Math.max(3, p.durchmesser * 0.72));
  return { mesh: genMergeMeshes([pin, ledge]), holes: [] };
}
function genBuildTubePlug(p) {
  var r = p.durchmesser / 2, w = Math.min(p.wand, r - 1);
  var prof = [[0, 0], [r + p.kragen, 0], [r + p.kragen, p.kragenHoehe],
    [r, p.kragenHoehe]];
  var ribs = Math.max(1, Math.round(p.rippen));
  for (var i = 0; i < ribs; i++) {
    var z = p.kragenHoehe + (p.laenge - p.kragenHoehe) *
      (i + 0.35) / ribs;
    prof.push([r, z], [r + 0.7, z + 1.2], [r, z + 2.4]);
  }
  prof.push([r, p.laenge], [r - w, p.laenge],
    [r - w, p.kragenHoehe + w], [0, p.kragenHoehe + w]);
  return { mesh: genLathe(prof, 48), holes: [] };
}
function genBuildCableWinder(p) {
  var mesh = genLathe([
    [p.kern / 2 - p.wand, 0], [p.durchmesser / 2, 0],
    [p.durchmesser / 2, p.flansch], [p.kern / 2, p.flansch],
    [p.kern / 2, p.breite - p.flansch],
    [p.durchmesser / 2, p.breite - p.flansch],
    [p.durchmesser / 2, p.breite],
    [p.kern / 2 - p.wand, p.breite]], 56);
  return { mesh: mesh, holes: [] };
}
function genBuildBatteryHolder(p) {
  var n = Math.max(1, Math.round(p.anzahl));
  var rows = Math.max(1, Math.round(p.reihen));
  var cell = p.zellD + p.wand;
  var laenge = n * cell + p.wand;
  var breite = rows * cell + p.wand;
  var parts = [genBoxMesh(-laenge / 2, -breite / 2, 0, laenge / 2, breite / 2, p.boden)];
  var i, x, y;
  for (i = 0; i <= n; i++) {
    x = -laenge / 2 + p.wand / 2 + 0.02 + i * (cell - 0.04 / Math.max(n, 1));
    parts.push(genBoxMesh(x - p.wand / 2, -breite / 2 + 0.02,
      p.boden - 0.02, x + p.wand / 2, breite / 2 - 0.02, p.hoehe));
  }
  for (i = 0; i <= rows; i++) {
    y = -breite / 2 + p.wand / 2 + 0.02 + i * (cell - 0.04 / Math.max(rows, 1));
    parts.push(genBoxMesh(-laenge / 2 + p.wand + 0.04, y - p.wand / 2,
      p.boden - 0.02, laenge / 2 - p.wand - 0.04, y + p.wand / 2, p.hoehe));
  }
  return { mesh: genMergeMeshes(parts), holes: [] };
}
function genBuildPlantSign(p) {
  var plate = genPlateWithHoles(p.breite, p.hoehe, p.dicke, 4, []);
  genTransform(plate, function (pt) {
    return [pt[0], pt[2] - p.dicke / 2,
      p.stiel + p.hoehe / 2 + pt[1]];
  });
  genFlipMesh(plate);
  var spikeProf = [[-p.stielBreite / 2, p.stiel + 8],
    [-p.stielBreite / 4, 18], [0, 0],
    [p.stielBreite / 4, 18], [p.stielBreite / 2, p.stiel + 8]];
  var spike = genMesh();
  genExtrude(spike, 'z', spikeProf, [], 0, p.dicke, {});
  genTransform(spike, function (pt) {
    return [pt[0], pt[2] - p.dicke / 2, pt[1]];
  });
  genFlipMesh(spike);
  var cell = Math.min(p.hoehe / 8,
    p.breite / Math.max(String(p.text || '').length * 4, 8));
  var text = genTextBlocks(p.text, cell, 1.6, 0).map(function (m) {
    genTransform(m, function (pt) {
      return [pt[0], p.dicke / 2 - 0.2 + pt[2], p.stiel + p.hoehe / 2 + pt[1]];
    });
    return genFlipMesh(m);
  });
  return { mesh: genMergeMeshes([plate, spike].concat(text)),
    holes: [] };
}
function genBuildDoorStop(p) {
  var prof = [[-p.laenge / 2, 0], [p.laenge / 2, 0],
    [p.laenge / 2, p.hoehe], [-p.laenge / 2 + p.spitze, 2.2]];
  var m = genMesh();
  genExtrude(m, 'y', prof, [], -p.breite / 2, p.breite / 2, {});
  var parts = [m];
  var ribs = Math.max(0, Math.round(p.rippen));
  for (var i = 0; i < ribs; i++) {
    var x = -p.laenge / 2 + p.spitze + 8 +
      i * Math.max(8, (p.laenge - p.spitze - 16) /
        Math.max(ribs - 1, 1));
    var z = 2.2 + (p.hoehe - 2.2) *
      (x + p.laenge / 2 - p.spitze) / Math.max(p.laenge - p.spitze, 1);
    parts.push(genBoxMesh(x - 1.2, -p.breite / 2 + 2, z - 1,
      x + 1.2, p.breite / 2 - 2, z + 1.2));
  }
  return { mesh: genMergeMeshes(parts), holes: [] };
}
function genBuildBookend(p) {
  var prof = [[-p.tiefe / 2, 0], [p.tiefe / 2, 0],
    [p.tiefe / 2, p.wand], [-p.tiefe / 2 + p.wand, p.wand],
    [-p.tiefe / 2 + p.wand, p.hoehe], [-p.tiefe / 2, p.hoehe]];
  var m = genMesh();
  genExtrude(m, 'y', prof, [], -p.breite / 2, p.breite / 2, {});
  var ribProf = [[-p.tiefe / 2 + p.wand, p.wand],
    [p.tiefe / 2 - 8, p.wand],
    [-p.tiefe / 2 + p.wand, p.hoehe - 12]];
  var rib = genMesh();
  genExtrude(rib, 'y', ribProf, [], -p.wand / 2, p.wand / 2, {});
  return { mesh: genMergeMeshes([m, rib]), holes: [] };
}
function genBuildPegboardHolder(p) {
  var parts = [genPlateWithHoles(p.breite, p.hoehe, p.dicke, 4, [])];
  genTransform(parts[0], function (pt) {
    return [pt[0], pt[2], pt[1] + p.hoehe / 2];
  });
  genFlipMesh(parts[0]);
  [-p.abstand / 2, p.abstand / 2].forEach(function (x) {
    var peg = genLathe([[0, 0], [p.pegD / 2, 0],
      [p.pegD / 2, p.pegLaenge], [0, p.pegLaenge]], 28);
    genTransform(peg, function (pt) {
      return [x + pt[0], -pt[2] + 1, p.hoehe - 14 + pt[1]];
    });
    parts.push(genFlipMesh(peg));
  });
  parts.push(genBoxMesh(-p.breite / 2 + 4.02, p.dicke - 0.5,
    8, p.breite / 2 - 4.02, p.dicke + p.arm, 8 + p.armStaerke));
  parts.push(genBoxMesh(-p.breite / 2 + 4.04,
    p.dicke + p.arm - p.armStaerke, 8.02,
    p.breite / 2 - 4.04, p.dicke + p.arm - 0.02, 8 + p.lippe));
  return { mesh: genMergeMeshes(parts), holes: [] };
}
function genBuildCornerGuard(p) {
  var prof = [[0, 0], [p.schenkel, 0], [p.schenkel, p.wand],
    [p.wand, p.wand], [p.wand, p.schenkel], [0, p.schenkel]];
  var m = genMesh();
  genExtrude(m, 'z', prof, [], 0, p.laenge, {});
  genTranslate(m, -p.schenkel / 2, -p.schenkel / 2, 0);
  return { mesh: m, holes: [] };
}
function genBuildLegCap(p) {
  var outer = p.innen + 2 * p.wand;
  var parts = [genBoxMesh(-outer / 2, -outer / 2, 0, outer / 2, outer / 2, p.boden)];
  var h = p.hoehe;
  parts.push(genBoxMesh(-outer / 2 + 0.02, -outer / 2 + 0.02, p.boden - 0.02,
    outer / 2 - 0.02, -p.innen / 2, h));
  parts.push(genBoxMesh(-outer / 2 + 0.02, p.innen / 2, p.boden - 0.02,
    outer / 2 - 0.02, outer / 2 - 0.02, h));
  parts.push(genBoxMesh(-outer / 2 + 0.02, -p.innen / 2 + 0.02, p.boden - 0.02,
    -p.innen / 2, p.innen / 2 - 0.02, h));
  parts.push(genBoxMesh(p.innen / 2, -p.innen / 2 + 0.02, p.boden - 0.02,
    outer / 2 - 0.02, p.innen / 2 - 0.02, h));
  return { mesh: genMergeMeshes(parts), holes: [] };
}
function genBuildHoleCover(p) {
  var r = p.lochD / 2, capR = r + p.rand;
  var mesh = genLathe([[0, 0], [capR, 0], [capR, p.dicke],
    [r, p.dicke], [r, p.dicke + p.stoepsel],
    [r - p.wand, p.dicke + p.stoepsel],
    [r - p.wand, p.dicke + p.wand],
    [0, p.dicke + p.wand]], 48);
  return { mesh: mesh, holes: [] };
}
function genBuildCupHolder(p) {
  var ring = genLathe([[p.innen / 2, 0],
    [p.innen / 2 + p.wand, 0],
    [p.innen / 2 + p.wand, p.ringHoehe],
    [p.innen / 2, p.ringHoehe]], 56);
  genTranslate(ring, 0, p.abstand, p.bodenHoehe);
  var plate = genPlateWithHoles(p.plattenBreite, p.plattenHoehe,
    p.wand, 4, [[-p.plattenBreite / 2 + 9, 0, 4.5],
      [p.plattenBreite / 2 - 9, 0, 4.5]]);
  genTransform(plate, function (pt) {
    return [pt[0], pt[2], pt[1] + p.plattenHoehe / 2];
  });
  genFlipMesh(plate);
  var arm = genBoxMesh(-p.wand, 0, p.bodenHoehe,
    p.wand, p.abstand, p.bodenHoehe + p.wand + 2);
  var floor = genLathe([[0, 0], [p.innen / 2 + p.wand, 0],
    [p.innen / 2 + p.wand, p.wand], [0, p.wand]], 48);
  genTranslate(floor, 0, p.abstand, p.bodenHoehe);
  return { mesh: genMergeMeshes([ring, plate, arm, floor]),
    holes: [] };
}
function genBuildTray(p) {
  var parts = [genBoxMesh(-p.laenge / 2, -p.breite / 2, 0, p.laenge / 2, p.breite / 2, p.boden)];
  var nx = Math.max(1, Math.round(p.faecherX));
  var ny = Math.max(1, Math.round(p.faecherY));
  var i, x, y;
  for (i = 0; i <= nx; i++) {
    x = -p.laenge / 2 + p.wand / 2 + 0.02 +
      i * (p.laenge - p.wand - 0.04) / nx;
    parts.push(genBoxMesh(x - p.wand / 2, -p.breite / 2 + 0.02,
      p.boden - 0.02, x + p.wand / 2, p.breite / 2 - 0.02, p.hoehe));
  }
  for (i = 0; i <= ny; i++) {
    y = -p.breite / 2 + p.wand / 2 + 0.02 +
      i * (p.breite - p.wand - 0.04) / ny;
    parts.push(genBoxMesh(-p.laenge / 2 + p.wand + 0.04, y - p.wand / 2,
      p.boden - 0.02, p.laenge / 2 - p.wand - 0.04, y + p.wand / 2, p.hoehe));
  }
  if (p.griffe > 0) {
    [-1, 1].forEach(function (s) {
      parts.push(genBoxMesh(s * p.laenge / 2 - (s > 0 ? 2 : 14),
        -18, p.hoehe - 5,
        s * p.laenge / 2 + (s > 0 ? 14 : 2), 18, p.hoehe - 0.02));
    });
  }
  return { mesh: genMergeMeshes(parts), holes: [] };
}
function genBuildWallPocket(p) {
  var parts = [];
  var back = genPlateWithHoles(p.breite, p.hoehe, p.wand, 5,
    [[-p.breite / 2 + 12, p.hoehe / 2 - 12, 4.5],
     [p.breite / 2 - 12, p.hoehe / 2 - 12, 4.5]]);
  genTransform(back, function (pt) {
    return [pt[0], pt[2], pt[1] + p.hoehe / 2];
  });
  parts.push(genFlipMesh(back));
  parts.push(genBoxMesh(-p.breite / 2 + 0.02, p.wand - 0.5, 0,
    p.breite / 2 - 0.02, p.tiefe - 0.02, p.wand));
  parts.push(genBoxMesh(-p.breite / 2 + 0.02, p.tiefe - p.wand,
    p.wand - 0.5, p.breite / 2 - 0.02, p.tiefe - 0.02,
    p.frontHoehe));
  [-1, 1].forEach(function (s) {
    var x0 = s < 0 ? -p.breite / 2 + 0.02
      : p.breite / 2 - p.wand - 0.02;
    parts.push(genBoxMesh(x0, p.wand - 0.5, p.wand - 0.5,
      x0 + p.wand, p.tiefe - p.wand + 0.5, p.frontHoehe - 0.02));
  });
  return { mesh: genMergeMeshes(parts), holes: [] };
}
function genBuildToolClip(p) {
  var r = p.durchmesser / 2 + 0.4;
  var pts = [], i, a;
  for (i = 0; i <= 28; i++) {
    a = (-55 + i / 28 * 290) * Math.PI / 180;
    pts.push([r * Math.cos(a), r + 4 + r * Math.sin(a)]);
  }
  var clip = genMesh();
  genExtrude(clip, 'z', genThickProfile(pts, p.band), [],
    0, p.breite, {});
  var foot = genPlateWithHoles(p.fussLaenge, p.breite + 14,
    p.fussDicke, 4, [[-p.fussLaenge / 2 + 8, 0, 4.5],
      [p.fussLaenge / 2 - 8, 0, 4.5]]);
  genTranslate(foot, 0, 0, -p.fussDicke + 0.02);
  var mesh = genMergeMeshes([clip, foot]);
  genTranslate(mesh, 0, 0, p.fussDicke);
  return { mesh: mesh, holes: [] };
}
function genBuildPenCup(p) {
  var r = p.durchmesser / 2, w = p.wand, h = p.hoehe;
  var cup = genLathe([[0, 0], [r, 0], [r, h], [r - w, h],
    [r - w, p.boden], [0, p.boden]], 56);
  var parts = [cup];
  var n = Math.max(0, Math.round(p.teiler));
  for (var i = 0; i < n; i++) {
    var a = i / Math.max(n, 1) * Math.PI;
    var divider = genBoxMesh(-r + w, -w / 2, p.boden - 0.02,
      r - w, w / 2, h - 4);
    genTransform(divider, function (pt) {
      return [pt[0] * Math.cos(a) - pt[1] * Math.sin(a),
        pt[0] * Math.sin(a) + pt[1] * Math.cos(a), pt[2]];
    });
    parts.push(divider);
  }
  return { mesh: genMergeMeshes(parts), holes: [] };
}
function genBuildGrommet(p) {
  var r = p.lochD / 2, w = p.wand;
  var mesh = genLathe([[r - w, 0], [r + p.rand, 0],
    [r + p.rand, p.randHoehe], [r, p.randHoehe],
    [r, p.randHoehe + p.tiefe],
    [r - w, p.randHoehe + p.tiefe]], 48);
  return { mesh: mesh, holes: [] };
}
function genBuildFurnitureFoot(p) {
  var r = p.durchmesser / 2;
  var mesh = genLathe([[0, 0], [r, 0], [r, p.hoehe * 0.45],
    [r * 0.78, p.hoehe], [p.zapfen / 2, p.hoehe],
    [p.zapfen / 2, p.hoehe + p.zapfenHoehe],
    [0, p.hoehe + p.zapfenHoehe]], 48);
  return { mesh: mesh, holes: [] };
}
function genBuildIceScraper(p) {
  var blade = genBoxMesh(-p.breite / 2, 0, 0,
    p.breite / 2, p.klinge, p.dicke);
  var edge = genBoxMesh(-p.breite / 2, -4, 0,
    p.breite / 2, 1, 1.2);
  var handle = genBoxMesh(-p.griffBreite / 2, p.klinge - 4,
    0, p.griffBreite / 2, p.klinge + p.griff, p.dicke + 5);
  var hole = genLathe([[p.lochD / 2, 0],
    [p.lochD / 2 + 3, 0], [p.lochD / 2 + 3, p.dicke + 5],
    [p.lochD / 2, p.dicke + 5]], 32);
  genTranslate(hole, 0, p.klinge + p.griff - 12, 0);
  return { mesh: genMergeMeshes([blade, edge, handle, hole]),
    holes: [] };
}
GEN_TEMPLATES.push(
 genExtraTemplate('schubladenteiler','Schubladenteiler','Lager/Ordnung',
  'Einsatz mit Fächern für Schubladen','schublade teiler organizer einsatz',
  [genP('laenge','Länge',160,60,240,1),genP('breite','Breite',110,50,220,1),
   genP('hoehe','Höhe',42,18,100,1),genP('wand','Wandstärke',2.4,1.2,6,0.2),
   genP('boden','Bodendicke',2.2,1.2,6,0.2),
   genP('faecherX','Fächer längs',3,1,8,1),
   genP('faecherY','Fächer quer',2,1,6,1)],genBuildDrawerDivider),
 genExtraTemplate('regalstift','Regalstift / Bodenträger','Möbel & Wohnen',
  'Stift für Regalböden mit Auflage','regalstift bodentraeger regal pin',
  [genP('durchmesser','Stift Ø',5,3,10,0.1),
   genP('laenge','Stiftlänge',18,8,45,1),
   genP('auflage','Auflagebreite',18,10,45,1),
   genP('anschlag','Anschlagtiefe',7,3,20,0.5)],genBuildShelfPin),
 genExtraTemplate('rohrstopfen','Rohrstopfen','Ersatzteile',
  'Stopfen mit Kragen und Rippen für Rohre','rohrstopfen endkappe rohr plug',
  [genP('durchmesser','Rohr innen Ø',25,10,90,0.5),
   genP('laenge','Gesamtlänge',28,12,90,1),
   genP('wand','Wandstärke',2.4,1.2,6,0.2),
   genP('kragen','Kragenüberstand',4,1,15,0.5),
   genP('kragenHoehe','Kragenhöhe',5,2,18,0.5),
   genP('rippen','Rippen Anzahl',3,1,8,1)],genBuildTubePlug),
 genExtraTemplate('kabelaufwickler','Kabelaufwickler','Kabel',
  'Spule zum Aufwickeln von Kabeln','kabelaufwickler kabelrolle winder',
  [genP('durchmesser','Flansch Ø',82,45,180,1),
   genP('breite','Breite',34,16,90,1),
   genP('kern','Kern Ø',34,18,90,1),
   genP('flansch','Flanschdicke',3.5,2,10,0.5),
   genP('wand','Kernwand',2.6,1.4,7,0.2)],genBuildCableWinder),
 genExtraTemplate('batteriehalter','Batteriehalter','Lager/Ordnung',
  'Fächer für Batterien und Akkus','batteriehalter akku aa aaa 18650',
  [genP('zellD','Zelle Ø',15,8,35,0.5),
   genP('anzahl','Zellen nebeneinander',6,1,14,1),
   genP('reihen','Reihen',2,1,6,1),
   genP('hoehe','Höhe',34,14,90,1),
   genP('wand','Wandstärke',2.2,1.2,6,0.2),
   genP('boden','Bodendicke',2.2,1.2,6,0.2)],genBuildBatteryHolder),
 genExtraTemplate('pflanzenschild','Pflanzenschild','Garten',
  'Steckschild mit Text für Pflanzen','pflanzenschild steckschild garten label',
  [genP('breite','Schildbreite',82,45,180,1),
   genP('hoehe','Schildhöhe',38,22,90,1),
   genP('dicke','Dicke',3,1.5,8,0.5),
   genP('stiel','Stiellänge',72,30,180,1),
   genP('stielBreite','Stielbreite',18,8,45,1),
   {key:'text',label:'Text (A-Z, 0-9)',def:'TOMATE',type:'text'}],
  genBuildPlantSign),
 genExtraTemplate('tuerstopper','Türstopper / Keil','Haus',
  'Keil mit Rippen gegen Zuschlagen','tuerstopper keil door stop',
  [genP('laenge','Länge',118,60,220,1),
   genP('breite','Breite',42,24,100,1),
   genP('hoehe','Höhe hinten',34,16,80,1),
   genP('spitze','Spitzenlänge',28,8,80,1),
   genP('rippen','Rippen Anzahl',5,0,12,1)],genBuildDoorStop),
 genExtraTemplate('buchstuetze','Buchstütze','Möbel & Wohnen',
  'L-Stütze mit Dreiecksrippe für Bücher','buchstuetze bookend regal',
  [genP('tiefe','Tiefe',118,60,220,1),
   genP('breite','Breite',92,45,200,1),
   genP('hoehe','Höhe',148,70,240,1),
   genP('wand','Wandstärke',4,2,10,0.5)],genBuildBookend),
 genExtraTemplate('pegboard-halter','Lochwand-Halter','Werkstatt',
  'Halter für Lochwand mit zwei Pegs und Ablage','pegboard lochwand skadis halter',
  [genP('breite','Breite',92,50,220,1),
   genP('hoehe','Höhe',86,45,180,1),
   genP('dicke','Plattendicke',5,2.5,10,0.5),
   genP('abstand','Peg-Abstand',40,20,100,1),
   genP('pegD','Peg Ø',5,3,10,0.1),
   genP('pegLaenge','Peg-Länge',18,8,45,1),
   genP('arm','Ablagetiefe',52,24,130,1),
   genP('armStaerke','Ablagestärke',6,3,14,0.5),
   genP('lippe','Lippenhöhe',24,8,70,1)],genBuildPegboardHolder),
 genExtraTemplate('eckschutz','Eckschutz / Kantenschutz','Haus',
  'L-Profil zum Schutz von Ecken und Kanten','eckschutz kantenschutz profil',
  [genP('schenkel','Schenkellänge',34,14,90,1),
   genP('wand','Wandstärke',3,1.5,8,0.5),
   genP('laenge','Länge',120,30,240,1)],genBuildCornerGuard),
 genExtraTemplate('tischbeinkappe','Tischbein-Kappe eckig','Möbel & Wohnen',
  'Kappe für eckige Tisch- und Stuhlbeine','tischbeinkappe stuhlbein kappe eckig',
  [genP('innen','Bein innen Maß',25,12,80,0.5),
   genP('hoehe','Höhe',24,10,70,1),
   genP('wand','Wandstärke',2.8,1.4,7,0.2),
   genP('boden','Bodendicke',3.5,1.5,10,0.5)],genBuildLegCap),
 genExtraTemplate('lochabdeckung','Lochabdeckung','Ersatzteile',
  'Abdeckung mit Stopfen für Bohrlöcher','lochabdeckung bohrloch cover plug',
  [genP('lochD','Loch Ø',35,8,100,0.5),
   genP('rand','Randüberstand',5,2,20,0.5),
   genP('dicke','Deckeldicke',3.5,1.5,10,0.5),
   genP('stoepsel','Stopfentiefe',9,3,35,0.5),
   genP('wand','Wandstärke',2.4,1.2,6,0.2)],genBuildHoleCover),
 genExtraTemplate('getraenkehalter','Getränkehalter','Halter',
  'Ringhalter mit Boden und Wandplatte','getraenkehalter becherhalter flaschenhalter',
  [genP('innen','Becher innen Ø',76,45,130,1),
   genP('ringHoehe','Ringhöhe',42,18,110,1),
   genP('wand','Wandstärke',3.5,1.8,8,0.5),
   genP('abstand','Abstand zur Wand',58,30,140,1),
   genP('bodenHoehe','Bodenhöhe',18,6,70,1),
   genP('plattenBreite','Plattenbreite',92,55,180,1),
   genP('plattenHoehe','Plattenhöhe',86,45,180,1)],genBuildCupHolder),
 genExtraTemplate('tablett','Tablett / Sortierschale','Lager/Ordnung',
  'Schale mit Fächern und Griffen','tablett sortierschale tray organizer',
  [genP('laenge','Länge',170,70,240,1),
   genP('breite','Breite',115,55,220,1),
   genP('hoehe','Höhe',38,16,100,1),
   genP('wand','Wandstärke',2.6,1.4,7,0.2),
   genP('boden','Bodendicke',2.6,1.4,7,0.2),
   genP('faecherX','Fächer längs',3,1,8,1),
   genP('faecherY','Fächer quer',2,1,6,1),
   genP('griffe','Griffe an/aus',1,0,1,1)],genBuildTray),
 genExtraTemplate('wandtasche','Wandtasche / Ablage','Lager/Ordnung',
  'Offene Wandtasche für Post, Handy und Kleinteile','wandtasche ablage post handy',
  [genP('breite','Breite',132,65,240,1),
   genP('hoehe','Rückenhöhe',128,60,240,1),
   genP('tiefe','Tiefe',42,20,110,1),
   genP('frontHoehe','Fronthöhe',68,28,160,1),
   genP('wand','Wandstärke',3.2,1.6,8,0.4)],genBuildWallPocket),
 genExtraTemplate('werkzeugclip','Werkzeugclip','Werkstatt',
  'Federnder Clip für Rohre und Werkzeuggriffe','werkzeugclip rohrclip clip halter',
  [genP('durchmesser','Griff/Rohr Ø',28,10,80,0.5),
   genP('breite','Breite',30,14,80,1),
   genP('band','Bandstärke',3.6,1.8,9,0.2),
   genP('fussLaenge','Fußlänge',72,35,160,1),
   genP('fussDicke','Fußdicke',4,2,10,0.5)],genBuildToolClip),
 genExtraTemplate('stifthalter','Stifthalter / Becher','Büro',
  'Becher mit optionalen Teilern','stifthalter becher stifte buero',
  [genP('durchmesser','Durchmesser',86,45,180,1),
   genP('hoehe','Höhe',104,45,220,1),
   genP('wand','Wandstärke',2.8,1.4,7,0.2),
   genP('boden','Bodendicke',3.5,1.5,10,0.5),
   genP('teiler','Teiler Anzahl',1,0,4,1)],genBuildPenCup),
 genExtraTemplate('kabeldurchfuehrung','Kabeldurchführung','Kabel',
  'Tülle für Kabel durch Tisch oder Wand','kabeldurchfuehrung tuelle grommet',
  [genP('lochD','Loch Ø',60,18,140,1),
   genP('rand','Randüberstand',7,3,25,0.5),
   genP('randHoehe','Randhöhe',5,2,18,0.5),
   genP('tiefe','Tiefe',24,8,80,1),
   genP('wand','Wandstärke',2.8,1.4,7,0.2)],genBuildGrommet),
 genExtraTemplate('moebelfuss','Möbelfuß / Gleiter','Möbel & Wohnen',
  'Runder Fuß mit Zapfen','moebelfuss gleiter fuss ersatz',
  [genP('durchmesser','Fuß Ø',42,20,110,1),
   genP('hoehe','Fußhöhe',24,10,80,1),
   genP('zapfen','Zapfen Ø',10,4,35,0.5),
   genP('zapfenHoehe','Zapfenhöhe',14,5,50,1)],genBuildFurnitureFoot),
 genExtraTemplate('eiskratzer','Eiskratzer','Auto',
  'Kratzer mit Griff und Aufhängeloch','eiskratzer auto winter scheibe',
  [genP('breite','Klingenbreite',104,55,200,1),
   genP('klinge','Klingenlänge',42,20,100,1),
   genP('dicke','Klingendicke',4,2,10,0.5),
   genP('griff','Grifflänge',92,45,190,1),
   genP('griffBreite','Griffbreite',34,18,80,1),
   genP('lochD','Aufhängeloch Ø',10,4,30,0.5)],genBuildIceScraper)
);

/* ---------- Kalibrier-/Testmodelle (eigene Geometrie) ----------
   Wie die Testmodelle in Anycubic Slicer Next, aber eigene
   parametrische Teile (kein Benchy-/Fremdmodell kopiert).
   Dieselben Modelle liegen als STL in der Bibliothek
   (Ordner „Kalibrier- & Testmodelle“). */
function genTestBox(cx, cy, z0, w, d, h) {
  return genBoxMesh(cx - w / 2, cy - d / 2, z0,
    cx + w / 2, cy + d / 2, z0 + h);
}
function genTestCyl(cx, cy, z0, r, h, rTop) {
  var m = genLathe([[0, 0], [r, 0], [rTop === undefined ? r : rTop, h],
    [0, h]], 36);
  return genTranslate(m, cx, cy, z0);
}
function genTestProfile(points, depth) {
  var m = genMesh();
  genExtrude(m, 'y', points, [], -depth / 2, depth / 2, {});
  return m;
}
function genTestTemplate(id, name, benefit, keywords, note,
    params, build) {
  var tpl = genExtraTemplate(id, name, 'Kalibrierung & Test',
    benefit, keywords, params, build);
  tpl.note = note;
  tpl.icon = '◎';
  var stabil = tpl.presets.filter(function (x) {
    return x.name === 'Stabil';
  })[0];
  if (stabil && !Object.keys(stabil.values).length) {
    var first = tpl.params.filter(function (f) {
      return f.type !== 'select' && f.type !== 'text';
    })[0];
    if (first) stabil.values[first.key] =
      Math.min(first.max, Math.round(first.def * 1.25 * 10) / 10);
  }
  return tpl;
}
GEN_TEMPLATES.push(
 genTestTemplate('test-xyz', 'XYZ-Würfel (Kalibrierung)',
  '20×20×20 mm Würfel mit X/Y/Z – Achsen und Maßhaltigkeit prüfen',
  'xyz wuerfel cube kalibrierung achsen masshaltigkeit testmodell calibration',
  'Anleitung: Würfel messen (Soll 20,0 mm je Achse). X zeigt ' +
  'nach vorne, Y zur Seite, Z nach oben. Abweichung je Achse ' +
  'notieren, erst dann Schritte/mm oder Fluss ändern.',
  [genP('groesse', 'Kantenlänge', 20, 10, 50, 1),
   genP('erhaben', 'Buchstaben erhaben', 0.8, 0.4, 2, 0.2),
   genP('schrift', 'Schriftgröße (Anteil)', 0.7, 0.4, 0.9, 0.1)],
  function (p) {
    var s = p.groesse, parts = [genTestBox(0, 0, 0, s, s, s)];
    var cell = s * p.schrift / 5;
    /* Z oben, X vorne, Y rechts als erhabene Buchstaben */
    parts = parts.concat(genTextBlocks('Z', cell, p.erhaben, s - 0.2));
    var xBlocks = genTextBlocks('X', cell, p.erhaben, 0);
    genTransform(genMergeMeshes(xBlocks), function () { return [0,0,0]; });
    xBlocks.forEach(function (b) {
      genTransform(b, function (pt) {
        return [pt[0], -s / 2 - 0.6 + pt[2], s / 2 + pt[1]];
      });
      parts.push(b);
    });
    var yBlocks = genTextBlocks('Y', cell, p.erhaben, 0);
    yBlocks.forEach(function (b) {
      genTransform(b, function (pt) {
        return [s / 2 - 0.2 + pt[2], -pt[0], s / 2 + pt[1]];
      });
      parts.push(b);
    });
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-boot', 'Testboot (eigenes Modell)',
  'Eigenes Testboot 60×31×48 mm statt Benchy: Rumpf, Kabine, Schornstein, Überhang',
  'testboot benchy boot schiff testmodell ueberhang bruecke kuehlung',
  'Anleitung: Eigenes Testboot (kein Benchy). Achte auf Bug-' +
  'Überhang, Kabinendach (Brücke), Schornstein (Kühlung) und ' +
  'saubere Wände. Ohne Stützen drucken, 0,2 mm Schichten.',
  [genP('laenge', 'Länge', 60, 40, 110, 1),
   genP('breite', 'Breite', 31, 20, 60, 1),
   genP('hoehe', 'Höhe gesamt', 48, 30, 90, 1)],
  function (p) {
    var L = p.laenge, B = p.breite, H = p.hoehe;
    var hullH = H * 0.38;
    var hull = genTestProfile([
      [-L / 2, 0], [L * 0.28, 0], [L / 2, hullH * 0.72],
      [L * 0.38, hullH], [-L / 2, hullH]], B);
    var parts = [hull,
      genTestBox(-L * 0.08, 0, hullH - 0.2, L * 0.42, B * 0.72,
        H * 0.30),
      genTestBox(-L * 0.08, 0, hullH + H * 0.30 - 0.2,
        L * 0.50, B * 0.84, 2.4),
      genTestCyl(-L * 0.30, 0, hullH - 0.2, B * 0.16,
        H - hullH + 0.2),
      genTestCyl(L * 0.30, 0, hullH - 0.2, 1.6, H * 0.34, 1.2)];
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-temperaturturm', 'Temperaturturm',
  'Turm 30×30 mm, 6 Stufen à 8 mm – beste Düsentemperatur finden',
  'temperaturturm temperature tower temperatur kalibrierung testmodell',
  'Anleitung: Im Slicer je Stufe die Düsentemperatur ändern ' +
  '(z. B. unten heiß, nach oben je 5 °C weniger). Stufe mit ' +
  'saubersten Brücken/Überhängen und wenig Fäden wählen.',
  [genP('breite', 'Breite/Tiefe', 30, 20, 60, 1),
   genP('stufen', 'Stufen', 6, 3, 10, 1),
   genP('stufenhoehe', 'Stufenhöhe', 8, 5, 15, 1)],
  function (p) {
    var parts = [], n = Math.round(p.stufen);
    for (var i = 0; i < n; i++) {
      var w = p.breite * (1 - i * 0.07);
      parts.push(genTestBox(0, 0, i * p.stufenhoehe, w, w,
        p.stufenhoehe + 0.01));
      /* Brücken-Steg je Stufe */
      parts.push(genTestBox(0, -w / 2 - 3, i * p.stufenhoehe +
        p.stufenhoehe - 2, w * 0.7, 6, 2));
    }
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-retraction', 'Retraction-Test (zwei Türme)',
  'Zwei Türme 10×10×30 mm, Abstand 40 mm – Rückzug einstellen',
  'retraction rueckzug stringing faeden testmodell kalibrierung',
  'Anleitung: Zwischen den Türmen dürfen keine Fäden sein. ' +
  'Rückzugslänge/-geschwindigkeit in kleinen Schritten ändern, ' +
  'bis es sauber ist – nicht zu viel, sonst Lücken.',
  [genP('abstand', 'Turmabstand (Mitte-Mitte)', 40, 25, 90, 1),
   genP('hoehe', 'Turmhöhe', 30, 15, 60, 1),
   genP('turm', 'Turm-Kante', 10, 6, 20, 1)],
  function (p) {
    return { mesh: genMergeMeshes([
      genTestBox(-p.abstand / 2, 0, 0, p.turm, p.turm, p.hoehe),
      genTestBox(p.abstand / 2, 0, 0, p.turm, p.turm, p.hoehe)]),
      holes: [] };
  }),
 genTestTemplate('test-bruecken', 'Brücken-Test',
  '52×52×25 mm, Brücken mit 10/20/30/40 mm Spannweite – Kühlung prüfen',
  'bruecken bridge spannweite kuehlung testmodell',
  'Anleitung: Ohne Stützen drucken. Die längste saubere ' +
  'Brücke (kaum Durchhang) zeigt, ob Kühlung und Brücken-' +
  'Fördermenge passen. Spannweiten: 10/20/30/40 mm.',
  [genP('reihenabstand', 'Reihenabstand', 14, 11, 25, 1),
   genP('steghoehe', 'Brücken-Steghöhe', 3, 2, 6, 0.5),
   genP('hoehe', 'Höhe', 25, 15, 50, 1)],
  function (p) {
    var parts = [], spans = [10, 20, 30, 40];
    var x = -26;
    spans.forEach(function (span, i) {
      var y = (i - 1.5) * p.reihenabstand;
      parts.push(genTestBox(x + 3, y, 0, 6, 10, p.hoehe));
      parts.push(genTestBox(x + 6 + span + 3, y, 0, 6, 10,
        p.hoehe));
      parts.push(genTestBox(x + 6 + span / 2, y, p.hoehe - p.steghoehe,
        span + 6, 10, p.steghoehe));
    });
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-ueberhang', 'Überhang-Test',
  '57×25×40 mm, Stufen mit 30/40/50/60/70° Überhang – Grenze ohne Stützen finden',
  'ueberhang overhang winkel testmodell kuehlung',
  'Anleitung: Ohne Stützen drucken. Die steilste noch saubere ' +
  'Stufe (30/40/50/60/70°) ist deine Überhang-Grenze für ' +
  'dieses Filament und diese Kühlung.',
  [genP('laenge', 'Länge', 60, 40, 110, 1),
   genP('breite', 'Breite', 25, 15, 60, 1),
   genP('hoehe', 'Höhe', 40, 25, 80, 1)],
  function (p) {
    var angles = [30, 40, 50, 60, 70], parts = [];
    var segH = p.hoehe / angles.length;
    var x = -p.laenge / 2, z = 0;
    angles.forEach(function (a) {
      var run = segH / Math.tan(a * Math.PI / 180);
      var prof = [[x, z], [x + p.laenge * 0.32, z],
        [x + p.laenge * 0.32 + run, z + segH], [x, z + segH]];
      parts.push(genTestProfile(prof, p.breite - (parts.length % 2) * 0.04));
      x += run; z += segH;
    });
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-toleranz', 'Toleranz-Test (Löcher + Stifte)',
  'Platte 80×32×4 mm, Löcher Ø 5,0–5,8 mm plus Ø-5-Stifte – Passung prüfen',
  'toleranz passung loch stift clearance testmodell',
  'Anleitung: Ø-5-Stift in die Löcher stecken (5,0/5,2/5,4/' +
  '5,6/5,8 mm). Das kleinste Loch, das leicht geht, ist dein ' +
  'Spiel für Steckverbindungen mit diesem Filament.',
  [genP('laenge', 'Plattenlänge', 80, 60, 140, 1),
   genP('breite', 'Plattenbreite', 32, 24, 60, 1),
   genP('plattendicke', 'Plattendicke', 4, 3, 8, 0.5)],
  function (p) {
    var holes = [], dias = [5.0, 5.2, 5.4, 5.6, 5.8];
    dias.forEach(function (d, i) {
      holes.push([-p.laenge / 2 + 12 + i * (p.laenge - 24) / 4,
        0, d]);
    });
    var parts = [genPlateWithHoles(p.laenge, p.breite, p.plattendicke, 3,
      holes)];
    parts.push(genTestCyl(-12, -p.breite / 2 - 9, 0, 2.5, 14));
    parts.push(genTestCyl(12, -p.breite / 2 - 9, 0, 2.5, 14));
    return { mesh: genMergeMeshes(parts),
      holes: holes.map(function (h) {
        return { x: h[0], y: h[1], z: 2, d: h[2], axis: 'z' };
      }) };
  }),
 genTestTemplate('test-erste-schicht', 'Erste-Schicht-Test',
  'Platte 60×60×0,6 mm – Z-Versatz und Bett-Haftung prüfen',
  'erste schicht first layer z-offset bett haftung testmodell',
  'Anleitung: Platte muss glatt und geschlossen sein, Linien ' +
  'leicht verschmolzen. Rau/geriffelt = Düse zu nah, Lücken ' +
  'oder lose Linien = Düse zu weit weg.',
  [genP('groesse', 'Kantenlänge', 60, 30, 120, 1),
   genP('hoehe', 'Dicke', 0.6, 0.2, 2, 0.2),
   genP('kreuzbreite', 'Kreuz-Linienbreite', 2, 1, 6, 0.5)],
  function (p) {
    var parts = [genTestBox(0, 0, 0, p.groesse, p.groesse,
      p.hoehe)];
    parts.push(genTestBox(0, 0, p.hoehe - 0.05, p.groesse * 0.7,
      p.kreuzbreite, 0.25));
    parts.push(genTestBox(0, 0, p.hoehe - 0.05, p.kreuzbreite,
      p.groesse * 0.7, 0.25));
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-flow', 'Flow-Test (offener Würfel)',
  'Offener Würfel 30×30×30 mm – Wandstärke messen, Fluss einstellen',
  'flow fluss foerdermenge wuerfel wandstaerke testmodell kalibrierung',
  'Anleitung: Mit 1 Wand und 0 % Füllung drucken, Wand mit ' +
  'Messschieber messen. Soll = Linienbreite (z. B. 0,45 mm). ' +
  'Fluss-Verhältnis entsprechend anpassen.',
  [genP('groesse', 'Kantenlänge', 30, 20, 60, 1),
   genP('hoehe', 'Höhe', 30, 15, 60, 1),
   genP('wand', 'Wandstärke Modell', 1.6, 1.2, 4, 0.2)],
  function (p) {
    var s = p.groesse, w = p.wand, h = p.hoehe;
    var parts = [genTestBox(0, 0, 0, s - 0.04, s - 0.04, w),
      genTestBox(0, -s / 2 + w / 2, 0, s, w, h),
      genTestBox(0, s / 2 - w / 2, 0, s, w, h),
      genTestBox(-s / 2 + w / 2, 0, 0, w, s - 2 * w + 0.04, h),
      genTestBox(s / 2 - w / 2, 0, 0, w, s - 2 * w + 0.04, h)];
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-pressure-advance',
  'Pressure-Advance-Test (Eckenmuster)',
  'Platte 80×40 mm mit Zickzack-Linien – Ecken ohne Beulen finden',
  'pressure advance druckvorlauf ecken testmodell kalibrierung pa',
  'Anleitung: Mit mehreren Pressure-Advance-Werten drucken ' +
  '(z. B. 0,00–0,08). Beste Ecken: scharf, ohne Beule und ' +
  'ohne Lücke nach der Ecke.',
  [genP('laenge', 'Länge', 80, 50, 140, 1),
   genP('breite', 'Breite', 40, 25, 80, 1),
   genP('linienhoehe', 'Linienhöhe', 2.2, 1.2, 5, 0.2)],
  function (p) {
    var parts = [genTestBox(0, 0, 0, p.laenge, p.breite, 2)];
    for (var row = 0; row < 3; row++) {
      var y = (row - 1) * p.breite * 0.28;
      for (var i = 0; i < 5; i++) {
        var x = -p.laenge / 2 + 10 + i * (p.laenge - 20) / 4;
        parts.push(genTestBox(x, y, 1.8, 2.96, p.breite * 0.18, p.linienhoehe));
        if (i < 4) parts.push(genTestBox(
          x + (p.laenge - 20) / 8, y + (row % 2 ? -1 : 1) *
          p.breite * 0.07, 1.8, (p.laenge - 20) / 4 - 0.04, 2.96, p.linienhoehe));
      }
    }
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-stringing', 'Stringing-Test (vier Spitzen)',
  'Vier Spitzen Ø 5 mm, 30 mm hoch, Abstand 40 mm – Fäden prüfen',
  'stringing faeden spitzen retraction testmodell',
  'Anleitung: Zwischen den Spitzen dürfen keine Fäden ' +
  'hängen. Hilft: Rückzug, etwas weniger Temperatur, ' +
  'trockenes Filament. Nur eine Sache auf einmal ändern.',
  [genP('abstand', 'Abstand der Spitzen', 40, 25, 90, 1),
   genP('hoehe', 'Höhe', 30, 15, 60, 1),
   genP('radius', 'Spitzen-Radius unten', 3.2, 2, 6, 0.2)],
  function (p) {
    var parts = [], a = p.abstand / 2;
    [[-a, -a], [a, -a], [-a, a], [a, a]].forEach(function (c) {
      parts.push(genTestCyl(c[0], c[1], 0, p.radius, p.hoehe * 0.55));
      parts.push(genTestCyl(c[0], c[1], p.hoehe * 0.55 - 0.02,
        p.radius - 0.02, p.hoehe * 0.45 + 0.02, 0.6));
    });
    return { mesh: genMergeMeshes(parts), holes: [] };
  }),
 genTestTemplate('test-masshaltigkeit', 'Maßhaltigkeit (Stufen + Loch)',
  'Block 50×30 mm, Stufen 5/10/15 mm, Loch Ø 10 mm – Maße prüfen',
  'masshaltigkeit dimension stufen loch messen testmodell kalibrierung',
  'Anleitung: Länge 50, Breite 30, Stufen 5/10/15 mm und ' +
  'Loch Ø 10 mm nachmessen. Abweichungen zeigen, ob Achsen, ' +
  'Fluss oder Loch-Kompensation angepasst werden müssen.',
  [genP('laenge', 'Länge', 50, 35, 100, 1),
   genP('breite', 'Breite', 30, 20, 60, 1),
   genP('loch', 'Lochdurchmesser', 10, 5, 16, 1)],
  function (p) {
    var plate = genPlateWithHoles(p.laenge, p.breite, 5, 2,
      [[-p.laenge / 2 + 12, 0, p.loch]]);
    var parts = [plate,
      genTestBox(p.laenge * 0.08, 0, 4.8, p.laenge * 0.28,
        p.breite * 0.8, 5.2),
      genTestBox(p.laenge * 0.36, 0, 4.8, p.laenge * 0.24,
        p.breite * 0.8, 10.2)];
    return { mesh: genMergeMeshes(parts),
      holes: [{ x: -p.laenge / 2 + 12, y: 0, z: 2.5, d: p.loch,
        axis: 'z' }] };
  })
);

var GEN_CATEGORIES = ["Alle", "Zuhause", "Haus", "Werkstatt", "Büro", "Garage", "Auto", "Fahrrad", "Garten", "Bad", "Küche", "Kinder", "Tiere", "Elektronik", "Modellbau", "Camping", "Sport", "Schule", "Lager/Ordnung", "Reparatur/Ersatzteile", "Saison/Deko", "Grundformen/Baukasten", "Haken", "Halter", "Boxen & Organizer", "Winkel & Montage", "Knöpfe & Griffe", "Kabel", "Bad & Küche", "Auto & Fahrrad", "Ersatzteile", "Schrauben & Verbindung", "Schilder & Text", "Spiel & Figuren", "Baukasten", "Möbel & Wohnen", "Reise", "Musik", "Gesundheit & Hilfe", "Aquarium & Terrarium", "Handwerk & Bau", "Landwirtschaft & Hof", "Boot & Wasser", "Foto & Video", "Gaming", "Nähen & Basteln", "Haushalt & Reinigung", "Heizung & Sanitär", "Türen & Fenster", "3D-Druck & Filament", "Kalibrierung & Test"];
(function(){
  var map={box:'Boxen & Deckel',winkel:'Halter & Mechanik',haken:'Halter & Mechanik',
    knopf:'Mechanik',spacer:'Schrauben & Muttern',kabelclip:'Halter & Mechanik',
    platte:'Halter & Mechanik',rohrschelle:'Halter & Mechanik'};
  GEN_TEMPLATES.forEach(function(t){ if(!t.category)t.category=map[t.id]||'Haushalt'; });
})();

/* ---------- Teile-Bibliothek: Kategorien, Unterordner,
   Varianten. Jede Variante = Vorlage + geprüfte Maße/Form,
   mit eigener Vorschau. Ehrlich gezählt in der UI
   (GEN_CATALOG.length Varianten, GEN_TEMPLATES.length
   Vorlagen). Formen/Ideen u. a. aus Recherche zu
   Wandhaken/Kopfhörer-Haltern und Alltags-Kategorien
   (alpaco.it, MakerWorld Parametric Wall Hook, CoveHook,
   MadeGoodDesigns, 3d-scan.online, Genstrio) – keine
   fremden Modelle kopiert. */
function genVar(id, name, cat, sub, template, params, benefit,
    keywords) {
  return { id: id, name: name, category: cat, sub: sub,
    template: template, params: params || {},
    benefit: benefit || '', keywords: keywords || '' };
}
var GEN_CATALOG = [
 /* Haken */
 genVar('haken-standard','Wandhaken Standard','Haken','Wandhaken','haken',{},'Schmale Platte 28×72, Arm 44 mm, 2 Senklöcher','wandhaken standard'),
 genVar('haken-handtuch','Handtuchhaken','Haken','Wandhaken','haken',{breite:26,hoehe:68,hakenLaenge:40,hakenStaerke:7,hakenBreite:20,spitze:22},'Für Handtuch im Bad','handtuch bad'),
 genVar('haken-werkzeug','Werkzeughaken schwer','Haken','Werkzeug','haken',{breite:34,hoehe:84,dicke:6,hakenLaenge:50,hakenStaerke:9,hakenBreite:26,spitze:24},'Dicker Arm für schweres Werkzeug','werkzeug schwer'),
 genVar('haken-klein','Wandhaken klein','Haken','Wandhaken','haken',{breite:24,hoehe:56,hakenLaenge:32,hakenStaerke:6,hakenBreite:16,spitze:16},'Für Schlüssel und leichte Sachen','klein schluessel'),
 genVar('haken-j','J-Haken','Haken','Wandhaken','haken',{hakenLaenge:38,spitze:32,hakenBreite:18},'Hohe Lippe, nichts rutscht ab','j-haken lippe'),
 genVar('haken-l','L-Haken (ohne Lippe)','Haken','Wandhaken','haken',{hakenLaenge:46,spitze:0,hakenBreite:24},'Flache Auflage, z. B. für Regalboden','l-haken auflage'),
 genVar('haken-peg','Peg-Haken schmal','Haken','Wandhaken','haken',{breite:24,hakenBreite:13,hakenLaenge:52,hakenStaerke:7,spitze:10},'Schmaler Stift-Haken für Lochwand-Stil','peg stift'),
 genVar('haken-knob','Knopf-Haken','Haken','Wandhaken','haken',{hakenLaenge:30,spitze:28,hakenBreite:24,hoehe:64},'Kurzer Arm, große Lippe wie ein Knopf','knob knopf'),
 genVar('haken-kopfhoerer','Kopfhörer-Haken Wand','Haken','Kopfhörer','haken',{breite:46,hoehe:60,dicke:6,hakenLaenge:48,hakenStaerke:7,hakenBreite:25,hakenHoehe:20,spitze:14},'Auflage 48 mm für Over-Ear, Platte 46×60','kopfhoerer over-ear headset'),
 genVar('haken-kopfhoerer-tisch','Kopfhörer unter Tisch','Haken','Kopfhörer','haken',{breite:40,hoehe:56,dicke:5,hakenLaenge:44,hakenStaerke:7,hakenBreite:25,hakenHoehe:18,spitze:16},'Kompakt für unter der Tischplatte schrauben','kopfhoerer tisch'),
 genVar('haken-klebe','Klebehaken','Haken','Klebehaken','haken',{breite:40,hoehe:64,dicke:3.5,hakenLaenge:36,hakenStaerke:6,hakenBreite:20,spitze:18,loecher:0},'Ohne Löcher, mit Klebepad (nicht im Lieferumfang)','klebe ohne bohren'),
 genVar('haken-klebe-klein','Klebehaken klein','Haken','Klebehaken','haken',{breite:32,hoehe:52,dicke:3,hakenLaenge:28,hakenStaerke:5,hakenBreite:16,spitze:14,spitze:14,loecher:0,hakenHoehe:16},'Für leichte Sachen an glatter Wand','klebe klein'),
 genVar('haken-doppel','Doppelhaken','Haken','Doppelhaken','doppelhaken',{},'Zwei Arme nebeneinander','doppel zwei'),
 genVar('haken-doppel-klein','Doppelhaken klein','Haken','Doppelhaken','doppelhaken',{breite:64,hoehe:60,hakenLaenge:36,hakenBreite:16,abstand:34,spitze:16},'Für zwei Handtücher','doppel handtuch'),
 genVar('haken-garderobe3','Garderobe 3 Haken','Haken','Garderobe','garderobe',{},'Jackenleiste mit 3 Haken','garderobe jacken'),
 genVar('haken-garderobe2','Garderobe 2 Haken','Haken','Garderobe','garderobe',{breite:120,anzahl:2,loecher:3},'Kurze Leiste für den Flur','garderobe flur'),
 genVar('haken-garderobe5','Garderobe 5 Haken','Haken','Garderobe','garderobe',{breite:220,anzahl:5,rand:26,loecher:6},'Lange Leiste, passt aufs 250er Bett','garderobe lang'),
 genVar('haken-s','S-Haken','Haken','S-Haken','s-haken',{},'Zum Einhängen an Stange oder Regal','s-haken einhaengen'),
 genVar('haken-s-klein','S-Haken klein','Haken','S-Haken','s-haken',{laenge:70,oeffnung:22,band:5,breite:10},'Für Küche und Werkstatt','s-haken kueche'),
 genVar('haken-s-gross','S-Haken groß','Haken','S-Haken','s-haken',{laenge:130,oeffnung:42,band:8,breite:18},'Für Garten und Garage','s-haken garten'),
 genVar('haken-wire','Draht-Haken dünn','Haken','S-Haken','s-haken',{laenge:85,oeffnung:26,band:4,breite:8},'Dünn wie Draht, nur leichte Sachen','wire draht'),
 genVar('haken-karabiner','Karabiner','Haken','Karabiner','karabiner',{},'Mit Schnapper, nicht zum Klettern','karabiner clip'),
 genVar('haken-karabiner-gross','Karabiner groß','Haken','Karabiner','karabiner',{laenge:110,breite:64,band:9,dicke:12},'Für Taschen und Seile','karabiner gross'),
 genVar('haken-karabiner-klein','Karabiner klein','Haken','Karabiner','karabiner',{laenge:58,breite:36,band:5.5,dicke:8},'Für Schlüsselbund','karabiner schluessel'),
 genVar('haken-pin','Pin-Haken / Stift','Haken','Wandhaken','duebel',{durchmesser:10,laenge:45,fase:3},'Runder Stift zum Einhängen','pin stift'),
 /* Halter */
 genVar('halter-handy','Handy-Ständer','Halter','Handy & Tablet','handy-stand',{},'Mit Lippe, Rippen statt Vollblock','handy staender'),
 genVar('halter-tablet','Tablet-Ständer','Halter','Handy & Tablet','handy-stand',{breite:150,tiefe:85,hoehe:120,wand:5,lippe:20},'Breit und hoch fürs Tablet','tablet'),
 genVar('halter-handy-flach','Handy-Ständer flach','Halter','Handy & Tablet','handy-stand',{breite:75,tiefe:60,hoehe:62,lippe:14},'Flacher Winkel zum Lesen','handy flach'),
 genVar('halter-werkzeug','Werkzeug-Leiste','Halter','Werkzeug','werkzeug-halter',{},'6 Löcher für Schraubendreher & Co.','werkzeug leiste'),
 genVar('halter-bits','Bit-Halter','Halter','Werkzeug','werkzeug-halter',{laenge:140,breite:32,dicke:5,lochD:7,anzahl:8,rand:14},'8 kleine Löcher für Bits','bits'),
 genVar('halter-bohrer','Bohrer-Halter','Halter','Werkzeug','werkzeug-halter',{laenge:130,breite:36,dicke:6,lochD:10,anzahl:6,rand:16},'Für Bohrer und Stifte','bohrer'),
 genVar('halter-spule','Spulenhalter','Halter','Filament','spulenhalter',{},'Spule mit Flanschen und Achsenloch','spule filament'),
 genVar('halter-spule-klein','Spule klein','Halter','Filament','spulenhalter',{durchmesser:120,breite:45,nabe:42},'Für kleine Filamentmengen','spule klein'),
 genVar('halter-rohr32','Rohrschelle 32 mm','Halter','Rohr','rohrschelle',{},'Beide Füße geschraubt','rohr schelle'),
 genVar('halter-rohr20','Rohrschelle 20 mm','Halter','Rohr','rohrschelle',{durchmesser:20,breite:16,fuss:14},'Für dünne Rohre und Kabel','rohr 20'),
 genVar('halter-rohr50','Rohrschelle 50 mm','Halter','Rohr','rohrschelle',{durchmesser:50,breite:24,band:3.5,fuss:20},'Für dicke Rohre','rohr 50'),
 /* Boxen & Organizer */
 genVar('box-mittel','Box mit Deckel mittel','Boxen & Organizer','Boxen','box',{},'90×60×32 mit Steckdeckel','box deckel'),
 genVar('box-klein','Box klein','Boxen & Organizer','Boxen','box',{laenge:60,breite:40,hoehe:25},'Für Schrauben und Kleinteile','box klein'),
 genVar('box-gross','Box groß','Boxen & Organizer','Boxen','box',{laenge:120,breite:85,hoehe:50,wand:2.4},'Große Aufbewahrung','box gross'),
 genVar('box-schrauben','Schraubenbox','Boxen & Organizer','Organizer','box',{laenge:110,breite:75,hoehe:38},'Werkstatt-Organizer mit Deckel','schrauben organizer'),
 genVar('box-organizer-flach','Organizer flach','Boxen & Organizer','Organizer','box',{laenge:110,breite:80,hoehe:24,wand:1.8},'Flach für Schublade','organizer schublade'),
 genVar('box-schublade','Schubladen-Einsatz','Boxen & Organizer','Organizer','box',{laenge:115,breite:90,hoehe:45,wand:1.6},'Ohne viel Material, mit Deckel daneben','schublade einsatz'),
 genVar('box-raster42','Raster-Box 42er','Boxen & Organizer','Raster','box',{laenge:84,breite:84,hoehe:42},'42-mm-Rastermaß (2×2), ehrlich kein Gridfinity-Original','raster gridfinity'),
 genVar('box-raster126','Raster-Box 3×2','Boxen & Organizer','Raster','box',{laenge:84,breite:126,hoehe:42},'84×126 im 42er Raster (Deckel daneben)','raster'),
 genVar('box-elektronik','Elektronikgehäuse','Boxen & Organizer','Gehäuse','box',{laenge:100,breite:70,hoehe:35,wand:2},'Gehäuse mit Steckdeckel für Platinen','elektronik gehaeuse platine'),
 genVar('box-deckel','Deckel einzeln','Boxen & Organizer','Deckel','deckel',{},'Flacher Deckel mit hohler Lippe','deckel'),
 genVar('box-deckel-klein','Deckel klein','Boxen & Organizer','Deckel','deckel',{laenge:60,breite:45},'Ersatzdeckel klein','deckel klein'),
 /* Winkel & Montage */
 genVar('winkel-standard','L-Winkel Standard','Winkel & Montage','Winkel','winkel',{},'50×50, je 2 Löcher','winkel'),
 genVar('winkel-klein','Winkel klein','Winkel & Montage','Winkel','winkel',{schenkelA:35,schenkelB:35,breite:24,dicke:2.5,loecher:1,abstand:12},'Für leichte Montage','winkel klein'),
 genVar('winkel-regal','Regalwinkel stabil','Winkel & Montage','Winkel','winkel',{schenkelA:70,schenkelB:70,breite:40,dicke:4,loecher:2,abstand:18},'Breit und dick fürs Regal','regal'),
 genVar('winkel-platte','Montageplatte','Winkel & Montage','Platten','platte',{},'100×60 mit Lochraster','platte montage'),
 genVar('winkel-lochraster','Lochraster-Platte','Winkel & Montage','Platten','platte',{laenge:120,breite:80,anzahlX:4,anzahlY:3},'Viele Löcher zum Anschrauben','lochraster'),
 genVar('winkel-platte-schmal','Platte schmal','Winkel & Montage','Platten','platte',{laenge:120,breite:30,anzahlX:4,anzahlY:1},'Schmale Leiste mit Löchern','platte schmal'),
 /* Knöpfe & Griffe */
 genVar('knopf-standard','Drehknopf Standard','Knöpfe & Griffe','Knöpfe','knopf',{},'Geriffelt, Achsenloch 6 mm','knopf drehgriff'),
 genVar('knopf-klein','Knopf klein / Poti','Knöpfe & Griffe','Knöpfe','knopf',{durchmesser:24,hoehe:14,lochD:6},'Für Potentiometer','poti knopf'),
 genVar('knopf-gross','Knopf groß griffig','Knöpfe & Griffe','Knöpfe','knopf',{durchmesser:50,hoehe:24,lochD:8},'Groß und griffig','knopf gross'),
 genVar('knopf-d','Knopf D-Achse','Knöpfe & Griffe','Knöpfe','knopf',{profil:'d',lochD:6,abflachung:1.2},'Für abgeflachte Achsen','d-achse'),
 genVar('griff-standard','Bügelgriff Standard','Knöpfe & Griffe','Griffe','griff',{},'110 mm, zwei Füße mit Löchern','griff schublade'),
 genVar('griff-klein','Griff klein','Knöpfe & Griffe','Griffe','griff',{laenge:80,hoehe:28,breite:20,fuss:22},'Für kleine Schubladen','griff klein'),
 genVar('griff-kueche','Küchengriff lang','Knöpfe & Griffe','Griffe','griff',{laenge:140,hoehe:36,breite:24,dicke:8},'Langer Griff für Küchenfronten','griff kueche'),
 /* Kabel */
 genVar('kabel-clip8','Kabelclip 8 mm','Kabel','Clips','kabelclip',{},'Ein Fuß mit Schraubloch','kabel clip'),
 genVar('kabel-clip5','Kabelclip dünn 5 mm','Kabel','Clips','kabelclip',{durchmesser:5,breite:10},'Für dünne Kabel','kabel duenn'),
 genVar('kabel-clip14','Kabelclip dick 14 mm','Kabel','Clips','kabelclip',{durchmesser:14,breite:16,band:2.5,loecher:'2'},'Zwei Füße für dicke Kabel','kabel dick'),
 genVar('kabel-kanal','Kabelkanal','Kabel','Kanal','kabelkanal',{},'Offener U-Kanal 140 mm','kanal'),
 genVar('kabel-kanal-schmal','Kabelkanal schmal','Kabel','Kanal','kabelkanal',{breite:24,hoehe:18,laenge:160},'Schmal für ein Kabel','kanal schmal'),
 genVar('kabel-durchfuehrung','Kabeldurchführung','Kabel','Durchführung','scheibe',{aussen:34,innen:22,dicke:3},'Ring für Loch in Platte/Tisch','durchfuehrung ring'),
 genVar('kabel-filament','Filament-Clip','Kabel','Clips','filament-clip',{},'Filamentende festklemmen','filament clip'),
 genVar('kabel-haken','Kabel-Haken','Kabel','Haken','haken',{breite:26,hoehe:60,hakenLaenge:52,hakenBreite:20,hakenStaerke:7,spitze:24},'Kabel an der Wand aufhängen','kabel haken'),
 /* Werkstatt */
 genVar('werkstatt-werkzeug','Werkzeug-Halter','Werkstatt','Halter','werkzeug-halter',{},'Leiste mit 6 Löchern','werkzeug'),
 genVar('werkstatt-einsatz-m4','Gewindeeinsatz M4','Werkstatt','Einsätze','einsatz',{aussen:7,innen:4.2,hoehe:9},'Hülse zum Einschmelzen','einsatz m4'),
 genVar('werkstatt-einsatz-m5','Gewindeeinsatz M5','Werkstatt','Einsätze','einsatz',{aussen:8.5,innen:5.2,hoehe:10},'Hülse zum Einschmelzen','einsatz m5'),
 genVar('werkstatt-mutternfalle','Mutternfalle','Werkstatt','Muttern','mutternfalle',{},'Sechskant-Tasche mit Schraublöchern','mutternfalle'),
 genVar('werkstatt-zahnrad','Zahnrad','Werkstatt','Mechanik','zahnrad',{},'18 Zähne, Achsenloch 8 mm','zahnrad'),
 genVar('werkstatt-scharnier','Scharnier','Werkstatt','Mechanik','scharnier',{},'Zwei Blätter mit Rolle','scharnier'),
 genVar('werkstatt-schnapp','Schnappverschluss','Werkstatt','Mechanik','schnapp',{},'Platte mit Schnapphaken, 2 Löcher','schnapp'),
 /* Zuhause */
 genVar('zuhause-garderobe','Garderobe','Zuhause','Flur','garderobe',{},'3 Haken für Jacken','garderobe'),
 genVar('zuhause-bilderhaken','Bilderhaken','Zuhause','Wand','haken',{breite:24,hoehe:52,hakenLaenge:24,hakenStaerke:5,hakenBreite:16,spitze:14,hakenHoehe:16},'Klein für Bilderrahmen','bild'),
 genVar('zuhause-untersetzer','Untersetzer','Zuhause','Tisch','untersetzer',{},'Mit Rand gegen Tropfen','untersetzer'),
 genVar('zuhause-vase','Vase','Zuhause','Deko','vase',{},'Mit Welle, Öffnung oben','vase'),
 genVar('zuhause-topf','Blumentopf','Zuhause','Pflanzen','vase',{durchmesser:95,hoehe:85,wand:2.8,welle:0},'Glatter Topf ohne Welle','topf pflanze'),
 genVar('zuhause-kappe','Abdeckkappe','Zuhause','Abdeckungen','kappe',{},'Runde Kappe über Rohr/Schraube','kappe'),
 /* Bad & Küche */
 genVar('bad-seife','Seifenhalter','Bad & Küche','Bad','seifenhalter',{},'Ablauf-Löcher, Rand','seife'),
 genVar('bad-duschablage','Duschablage','Bad & Küche','Bad','seifenhalter',{laenge:160,breite:95,randHoehe:18,anzahlX:5,anzahlY:3},'Große Ablage mit Ablauf','dusche regal'),
 genVar('bad-zahnbuerste','Zahnbürsten-Halter','Bad & Küche','Bad','werkzeug-halter',{laenge:110,breite:34,dicke:5,lochD:9,anzahl:4,rand:16},'4 Löcher für Zahnbürsten','zahnbuerste'),
 genVar('bad-handtuch','Handtuchhaken Bad','Bad & Küche','Bad','haken',{breite:26,hoehe:68,hakenLaenge:40,hakenStaerke:7,hakenBreite:20,spitze:22},'PETG fürs feuchte Bad','handtuch'),
 genVar('kueche-messloeffel','Messlöffel','Bad & Küche','Küche','messloeffel',{},'Schale mit Griff','loeffel dosier'),
 genVar('kueche-trichter','Trichter','Bad & Küche','Küche','trichter',{},'Mit Rohr zum Umfüllen','trichter'),
 genVar('kueche-gewuerz','Gewürz-Box schmal','Bad & Küche','Küche','box',{laenge:120,breite:55,hoehe:60},'Schmal für Gewürzgläser','gewuerz'),
 genVar('kueche-s-haken','Küchen S-Haken','Bad & Küche','Küche','s-haken',{laenge:75,oeffnung:24,band:5,breite:10},'Utensilien an Stange hängen','kueche haken'),
 /* Garten */
 genVar('garten-schild','Pflanzschild','Garten','Schilder','schild',{laenge:90,breite:30,text:'TOMATE',loecher:0},'Mit erhabenem Text','pflanze schild'),
 genVar('garten-topf','Pflanztopf','Garten','Pflanzen','vase',{durchmesser:100,hoehe:90,wand:3,welle:0},'Robuster Topf','topf'),
 genVar('garten-adapter','Schlauchadapter','Garten','Wasser','adapter',{},'Gestufter Hohl-Adapter','schlauch adapter'),
 genVar('garten-s-haken','Garten S-Haken','Garten','Haken','s-haken',{laenge:130,oeffnung:42,band:8,breite:18},'Für Eimer und Geräte','garten haken'),
 genVar('garten-rohr','Rohrschelle Garten','Garten','Rohr','rohrschelle',{durchmesser:40,breite:22,fuss:18},'Bewässerungsrohr halten','rohr'),
 /* Auto & Fahrrad */
 genVar('auto-lenker','Rohrschelle Lenker','Auto & Fahrrad','Fahrrad','rohrschelle',{durchmesser:32,breite:20},'Am Lenker/Rahmen klemmen','lenker fahrrad'),
 genVar('auto-kabelclip','Kabelclip Rahmen','Auto & Fahrrad','Fahrrad','kabelclip',{durchmesser:6,breite:12,loecher:'2'},'Kabel am Rahmen führen','rahmen kabel'),
 genVar('auto-handy','Handy-Ständer Auto','Auto & Fahrrad','Auto','handy-stand',{breite:80,tiefe:65,hoehe:80,lippe:18},'Fürs Armaturenbrett (kleben)','auto handy'),
 genVar('auto-kappe','Ventil-/Endkappe','Auto & Fahrrad','Kappen','kappe',{innen:14,hoehe:18,wand:2.2},'Kleine Kappe','kappe ventil'),
 genVar('auto-karabiner','Karabiner Tasche','Auto & Fahrrad','Karabiner','karabiner',{laenge:90,breite:54,band:8,dicke:11},'Taschen zusammenhalten','karabiner tasche'),
 /* Elektronik */
 genVar('elektronik-gehaeuse','Elektronikgehäuse','Elektronik','Gehäuse','box',{laenge:100,breite:70,hoehe:35,wand:2},'Mit Steckdeckel','gehaeuse platine'),
 genVar('elektronik-kanal','Kabelkanal Elektronik','Elektronik','Kabel','kabelkanal',{breite:30,hoehe:20,laenge:160},'Kabel sauber führen','kanal'),
 genVar('elektronik-spacer-m3','Abstandshalter M3','Elektronik','Platinen','spacer',{aussen:8,innen:3.4,hoehe:6},'Platine auf Abstand','spacer m3 platine'),
 genVar('elektronik-spacer-m4','Abstandshalter M4','Elektronik','Platinen','spacer',{aussen:10,innen:4.3,hoehe:8},'Platine auf Abstand','spacer m4'),
 genVar('elektronik-knopf','Poti-Knopf','Elektronik','Knöpfe','knopf',{durchmesser:26,hoehe:16,lochD:6},'Für Drehregler','poti'),
 genVar('elektronik-winkel','Platinen-Winkel','Elektronik','Platinen','winkel',{schenkelA:35,schenkelB:35,breite:24,dicke:2.5,loecher:1,abstand:12},'Platine senkrecht montieren','platine winkel'),
 /* Ersatzteile */
 genVar('ersatz-zahnrad','Ersatzzahnrad','Ersatzteile','Mechanik','zahnrad',{},'Maße ans Original anpassen','zahnrad ersatz'),
 genVar('ersatz-knopf','Ersatzknopf','Ersatzteile','Knöpfe','knopf',{},'Achsenloch ans Gerät anpassen','knopf ersatz'),
 genVar('ersatz-griff','Ersatzgriff','Ersatzteile','Griffe','griff',{},'Lochabstand messen und eintragen','griff ersatz'),
 genVar('ersatz-deckel','Ersatzdeckel','Ersatzteile','Deckel','deckel',{},'Lippe hohl, Maße anpassen','deckel ersatz'),
 genVar('ersatz-kappe','Ersatzkappe','Ersatzteile','Kappen','kappe',{},'Innenmaß messen','kappe ersatz'),
 genVar('ersatz-adapter','Reduzier-Adapter','Ersatzteile','Adapter','adapter',{},'Zwei Durchmesser verbinden','adapter'),
 genVar('ersatz-scharnier','Ersatzscharnier','Ersatzteile','Mechanik','scharnier',{},'Blätter mit Rolle','scharnier'),
 genVar('ersatz-schnapp','Ersatz-Schnappverschluss','Ersatzteile','Mechanik','schnapp',{},'Hakenhöhe anpassen','schnapp'),
 /* Schrauben & Verbindung */
 genVar('schraube-m8','Schraube M8','Schrauben & Verbindung','Schrauben','schraube',{},'Gewinderillen und Kopf','schraube m8'),
 genVar('schraube-m6','Schraube M6','Schrauben & Verbindung','Schrauben','schraube',{durchmesser:6,laenge:30,kopf:11,kopfHoehe:5,steigung:1.6},'Kleinere Schraube','schraube m6'),
 genVar('mutter-m8','Mutter M8','Schrauben & Verbindung','Muttern','mutter',{},'Schlüsselweite 13','mutter m8'),
 genVar('mutter-m6','Mutter M6','Schrauben & Verbindung','Muttern','mutter',{schluessel:10,hoehe:6,lochD:6},'Schlüsselweite 10','mutter m6'),
 genVar('scheibe-standard','Unterlegscheibe','Schrauben & Verbindung','Scheiben','scheibe',{},'Ring/Dichtung','scheibe ring'),
 genVar('spacer-m5','Abstandshalter M5','Schrauben & Verbindung','Abstand','spacer',{},'Distanzhülse','spacer m5'),
 genVar('duebel-standard','Dübel / Stift','Schrauben & Verbindung','Stifte','duebel',{},'Mit Fasen an beiden Enden','duebel stift'),
 genVar('einsatz-standard','Gewindeeinsatz-Hülse','Schrauben & Verbindung','Einsätze','einsatz',{},'Zum Einschmelzen','einsatz'),
 /* Schilder & Text */
 genVar('schild-standard','Schild mit Text','Schilder & Text','Schilder','schild',{},'Erhabener Text, 2 Löcher','schild text'),
 genVar('schild-name','Namensschild','Schilder & Text','Schilder','schild',{laenge:80,breite:32,text:'OSKAR'},'Kleines Namensschild','name'),
 genVar('schild-tuer','Türschild groß','Schilder & Text','Schilder','schild',{laenge:150,breite:50,dicke:4,erhaben:2.4,text:'WERKSTATT'},'Groß und gut lesbar','tuer'),
 genVar('schild-code','Code-Schild','Schilder & Text','Code','code-schild',{},'Code-Muster aus Text (kein echter QR)','code qr muster'),
 genVar('schild-code-gross','Code-Schild groß','Schilder & Text','Code','code-schild',{groesse:90,module:19},'Größeres Muster','code gross'),
 genVar('schild-text-baukasten','Text als Baukasten','Schilder & Text','Text','baukasten',{form:'text',breite:52,hoehe:10,text:'DRUCKWERK'},'Freie Buchstaben','text buchstaben'),
 /* Spiel & Figuren */
 genVar('spiel-quader','Baukasten Quader','Spiel & Figuren','Grundformen','baukasten',{},'Mit Bohrungen','quader'),
 genVar('spiel-zylinder','Baukasten Zylinder','Spiel & Figuren','Grundformen','baukasten',{form:'zylinder',breite:50,hoehe:60},'Runde Grundform','zylinder'),
 genVar('spiel-kugel','Baukasten Kugel','Spiel & Figuren','Grundformen','baukasten',{form:'kugel',breite:55,hoehe:55},'Kugel (Stützen evtl. nötig)','kugel'),
 genVar('spiel-kegel','Baukasten Kegel','Spiel & Figuren','Grundformen','baukasten',{form:'kegel',breite:55,hoehe:70},'Kegel','kegel'),
 genVar('spiel-torus','Baukasten Torus / Ring','Spiel & Figuren','Grundformen','baukasten',{form:'torus',breite:70,hoehe:24},'Ringform','torus ring'),
 genVar('spiel-zahnrad-gross','Zahnrad groß','Spiel & Figuren','Mechanik','zahnrad',{durchmesser:90,zaehne:22,dicke:10,lochD:10},'Zum Spielen und Lernen','zahnrad gross')
];

/* Extrem große Teile-Bibliothek für alles: Zuhause bis Baukasten.
   Ehrlich: Varianten sind geprüfte Presets aus 70 Vorlagen, keine
   fremden Modelle. Maße bleiben in der Detailansicht änderbar. */
(function(){
 var rows=[["alles-1", "Schlüsselhaken", "Zuhause", "Flur", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Zuhause · Flur; Maße frei änderbar.", "Schlüsselhaken Zuhause Flur"], ["alles-2", "Schlüsselbrett", "Zuhause", "Flur", "garderobe", {}, "Preset für Zuhause · Flur; Maße frei änderbar.", "Schlüsselbrett Zuhause Flur"], ["alles-3", "Mützenhaken", "Zuhause", "Flur", "doppelhaken", {"breite": 68, "hoehe": 64, "hakenLaenge": 38, "abstand": 36}, "Preset für Zuhause · Flur; Maße frei änderbar.", "Mützenhaken Zuhause Flur"], ["alles-4", "Taschenhaken", "Zuhause", "Flur", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Zuhause · Flur; Maße frei änderbar.", "Taschenhaken Zuhause Flur"], ["alles-5", "Regenschirmhaken", "Zuhause", "Flur", "s-haken", {}, "Preset für Zuhause · Flur; Maße frei änderbar.", "Regenschirmhaken Zuhause Flur"], ["alles-6", "Fernbedienungsablage", "Zuhause", "Wohnen", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Zuhause · Wohnen; Maße frei änderbar.", "Fernbedienungsablage Zuhause Wohnen"], ["alles-7", "Kabelbox Sofa", "Zuhause", "Wohnen", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Zuhause · Wohnen; Maße frei änderbar.", "Kabelbox Sofa Zuhause Wohnen"], ["alles-8", "Untersetzer groß", "Zuhause", "Wohnen", "untersetzer", {}, "Preset für Zuhause · Wohnen; Maße frei änderbar.", "Untersetzer groß Zuhause Wohnen"], ["alles-9", "Bilderrahmen-Winkel", "Zuhause", "Wohnen", "winkel", {"schenkelA": 40, "schenkelB": 40, "breite": 26}, "Preset für Zuhause · Wohnen; Maße frei änderbar.", "Bilderrahmen-Winkel Zuhause Wohnen"], ["alles-10", "Pflanzenuntersetzer", "Zuhause", "Wohnen", "untersetzer", {"durchmesser": 108, "randHoehe": 10}, "Preset für Zuhause · Wohnen; Maße frei änderbar.", "Pflanzenuntersetzer Zuhause Wohnen"], ["alles-11", "Nachttisch-Organizer", "Zuhause", "Schlafzimmer", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Zuhause · Schlafzimmer; Maße frei änderbar.", "Nachttisch-Organizer Zuhause Schlafzimmer"], ["alles-12", "Brillenablage", "Zuhause", "Schlafzimmer", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Zuhause · Schlafzimmer; Maße frei änderbar.", "Brillenablage Zuhause Schlafzimmer"], ["alles-13", "Ladekabel-Halter", "Zuhause", "Schlafzimmer", "kabelclip", {"durchmesser": 12, "breite": 15, "band": 2.4}, "Preset für Zuhause · Schlafzimmer; Maße frei änderbar.", "Ladekabel-Halter Zuhause Schlafzimmer"], ["alles-14", "Schmuckbox", "Zuhause", "Schlafzimmer", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Zuhause · Schlafzimmer; Maße frei änderbar.", "Schmuckbox Zuhause Schlafzimmer"], ["alles-15", "Wecker-Ständer", "Zuhause", "Schlafzimmer", "handy-stand", {"breite": 78, "tiefe": 62, "hoehe": 78, "lippe": 14}, "Preset für Zuhause · Schlafzimmer; Maße frei änderbar.", "Wecker-Ständer Zuhause Schlafzimmer"], ["alles-16", "Schubladenbox", "Zuhause", "Ordnung", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Zuhause · Ordnung; Maße frei änderbar.", "Schubladenbox Zuhause Ordnung"], ["alles-17", "Deckel-Ersatz", "Zuhause", "Ordnung", "deckel", {}, "Preset für Zuhause · Ordnung; Maße frei änderbar.", "Deckel-Ersatz Zuhause Ordnung"], ["alles-18", "Etikettenschild", "Zuhause", "Ordnung", "schild", {"laenge": 84, "breite": 34, "text": "ETIKETTENSCHILD"}, "Preset für Zuhause · Ordnung; Maße frei änderbar.", "Etikettenschild Zuhause Ordnung"], ["alles-19", "Aufbewahrungsring", "Zuhause", "Ordnung", "scheibe", {}, "Preset für Zuhause · Ordnung; Maße frei änderbar.", "Aufbewahrungsring Zuhause Ordnung"], ["alles-20", "Stapelbox", "Zuhause", "Ordnung", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Zuhause · Ordnung; Maße frei änderbar.", "Stapelbox Zuhause Ordnung"], ["alles-21", "Regalwinkel", "Haus", "Wand & Montage", "winkel", {"schenkelA": 40, "schenkelB": 40, "breite": 26}, "Preset für Haus · Wand & Montage; Maße frei änderbar.", "Regalwinkel Haus Wand & Montage"], ["alles-22", "Montageplatte", "Haus", "Wand & Montage", "platte", {"laenge": 130, "breite": 85, "anzahlX": 4, "anzahlY": 3}, "Preset für Haus · Wand & Montage; Maße frei änderbar.", "Montageplatte Haus Wand & Montage"], ["alles-23", "Rohrschelle Heizung", "Haus", "Wand & Montage", "rohrschelle", {}, "Preset für Haus · Wand & Montage; Maße frei änderbar.", "Rohrschelle Heizung Haus Wand & Montage"], ["alles-24", "Kabelkanal Wand", "Haus", "Wand & Montage", "kabelkanal", {"laenge": 120, "breite": 28, "hoehe": 20}, "Preset für Haus · Wand & Montage; Maße frei änderbar.", "Kabelkanal Wand Haus Wand & Montage"], ["alles-25", "Dübel-Stift", "Haus", "Wand & Montage", "duebel", {}, "Preset für Haus · Wand & Montage; Maße frei änderbar.", "Dübel-Stift Haus Wand & Montage"], ["alles-26", "Türstopper-Kappe", "Haus", "Türen & Fenster", "kappe", {}, "Preset für Haus · Türen & Fenster; Maße frei änderbar.", "Türstopper-Kappe Haus Türen & Fenster"], ["alles-27", "Fenstergriff-Knopf", "Haus", "Türen & Fenster", "knopf", {"durchmesser": 28, "hoehe": 15}, "Preset für Haus · Türen & Fenster; Maße frei änderbar.", "Fenstergriff-Knopf Haus Türen & Fenster"], ["alles-28", "Scharnier klein", "Haus", "Türen & Fenster", "scharnier", {}, "Preset für Haus · Türen & Fenster; Maße frei änderbar.", "Scharnier klein Haus Türen & Fenster"], ["alles-29", "Schnappverschluss Tür", "Haus", "Türen & Fenster", "schnapp", {}, "Preset für Haus · Türen & Fenster; Maße frei änderbar.", "Schnappverschluss Tür Haus Türen & Fenster"], ["alles-30", "Griffleiste", "Haus", "Türen & Fenster", "griff", {"laenge": 88, "hoehe": 30, "breite": 22, "fuss": 22}, "Preset für Haus · Türen & Fenster; Maße frei änderbar.", "Griffleiste Haus Türen & Fenster"], ["alles-31", "Thermostat-Schutzring", "Haus", "Heizung & Wasser", "scheibe", {}, "Preset für Haus · Heizung & Wasser; Maße frei änderbar.", "Thermostat-Schutzring Haus Heizung & Wasser"], ["alles-32", "Rohrclip", "Haus", "Heizung & Wasser", "kabelclip", {}, "Preset für Haus · Heizung & Wasser; Maße frei änderbar.", "Rohrclip Haus Heizung & Wasser"], ["alles-33", "Adapter Rohr", "Haus", "Heizung & Wasser", "adapter", {}, "Preset für Haus · Heizung & Wasser; Maße frei änderbar.", "Adapter Rohr Haus Heizung & Wasser"], ["alles-34", "Abdeckkappe Rohr", "Haus", "Heizung & Wasser", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Haus · Heizung & Wasser; Maße frei änderbar.", "Abdeckkappe Rohr Haus Heizung & Wasser"], ["alles-35", "Trichter Heizung", "Haus", "Heizung & Wasser", "trichter", {}, "Preset für Haus · Heizung & Wasser; Maße frei änderbar.", "Trichter Heizung Haus Heizung & Wasser"], ["alles-36", "Hausnummernschild", "Haus", "Außen", "schild", {"laenge": 84, "breite": 34, "text": "HAUSNUMMERNSCHILD"}, "Preset für Haus · Außen; Maße frei änderbar.", "Hausnummernschild Haus Außen"], ["alles-37", "Briefkasten-Schild", "Haus", "Außen", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "BRIEFKASTEN-SCHILD"}, "Preset für Haus · Außen; Maße frei änderbar.", "Briefkasten-Schild Haus Außen"], ["alles-38", "Gartenhaken Hauswand", "Haus", "Außen", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Haus · Außen; Maße frei änderbar.", "Gartenhaken Hauswand Haus Außen"], ["alles-39", "Kabelclip außen", "Haus", "Außen", "kabelclip", {"durchmesser": 6, "breite": 11}, "Preset für Haus · Außen; Maße frei änderbar.", "Kabelclip außen Haus Außen"], ["alles-40", "Endkappe Zaun", "Haus", "Außen", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Haus · Außen; Maße frei änderbar.", "Endkappe Zaun Haus Außen"], ["alles-41", "Werkzeughaken schwer", "Werkstatt", "Werkzeugwand", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Werkstatt · Werkzeugwand; Maße frei änderbar.", "Werkzeughaken schwer Werkstatt Werkzeugwand"], ["alles-42", "Schraubendreher-Leiste", "Werkstatt", "Werkzeugwand", "werkzeug-halter", {"laenge": 120, "breite": 34, "lochD": 8, "anzahl": 6, "rand": 14}, "Preset für Werkstatt · Werkzeugwand; Maße frei änderbar.", "Schraubendreher-Leiste Werkstatt Werkzeugwand"], ["alles-43", "Zangenhalter", "Werkstatt", "Werkzeugwand", "werkzeug-halter", {"laenge": 180, "breite": 46, "lochD": 13, "anzahl": 7, "rand": 20}, "Preset für Werkstatt · Werkzeugwand; Maße frei änderbar.", "Zangenhalter Werkstatt Werkzeugwand"], ["alles-44", "Maßband-Haken", "Werkstatt", "Werkzeugwand", "s-haken", {}, "Preset für Werkstatt · Werkzeugwand; Maße frei änderbar.", "Maßband-Haken Werkstatt Werkzeugwand"], ["alles-45", "Peg-Haken", "Werkstatt", "Werkzeugwand", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Werkstatt · Werkzeugwand; Maße frei änderbar.", "Peg-Haken Werkstatt Werkzeugwand"], ["alles-46", "Schraubenbox", "Werkstatt", "Schrauben & Kleinteile", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Werkstatt · Schrauben & Kleinteile; Maße frei änderbar.", "Schraubenbox Werkstatt Schrauben & Kleinteile"], ["alles-47", "Mutternbox", "Werkstatt", "Schrauben & Kleinteile", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Werkstatt · Schrauben & Kleinteile; Maße frei änderbar.", "Mutternbox Werkstatt Schrauben & Kleinteile"], ["alles-48", "Bitbox", "Werkstatt", "Schrauben & Kleinteile", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Werkstatt · Schrauben & Kleinteile; Maße frei änderbar.", "Bitbox Werkstatt Schrauben & Kleinteile"], ["alles-49", "Dübelbox", "Werkstatt", "Schrauben & Kleinteile", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Werkstatt · Schrauben & Kleinteile; Maße frei änderbar.", "Dübelbox Werkstatt Schrauben & Kleinteile"], ["alles-50", "Sortierbox flach", "Werkstatt", "Schrauben & Kleinteile", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Werkstatt · Schrauben & Kleinteile; Maße frei änderbar.", "Sortierbox flach Werkstatt Schrauben & Kleinteile"], ["alles-51", "Ersatzknopf Maschine", "Werkstatt", "Maschinen", "knopf", {"durchmesser": 28, "hoehe": 15}, "Preset für Werkstatt · Maschinen; Maße frei änderbar.", "Ersatzknopf Maschine Werkstatt Maschinen"], ["alles-52", "Handrad-Knopf", "Werkstatt", "Maschinen", "knopf", {"durchmesser": 46, "hoehe": 22, "lochD": 8}, "Preset für Werkstatt · Maschinen; Maße frei änderbar.", "Handrad-Knopf Werkstatt Maschinen"], ["alles-53", "Zahnrad Ersatz", "Werkstatt", "Maschinen", "zahnrad", {}, "Preset für Werkstatt · Maschinen; Maße frei änderbar.", "Zahnrad Ersatz Werkstatt Maschinen"], ["alles-54", "Abstandshalter", "Werkstatt", "Maschinen", "spacer", {}, "Preset für Werkstatt · Maschinen; Maße frei änderbar.", "Abstandshalter Werkstatt Maschinen"], ["alles-55", "Kabelclip Maschine", "Werkstatt", "Maschinen", "kabelclip", {"durchmesser": 12, "breite": 15, "band": 2.4}, "Preset für Werkstatt · Maschinen; Maße frei änderbar.", "Kabelclip Maschine Werkstatt Maschinen"], ["alles-56", "Messlöffel Werkstatt", "Werkstatt", "Messen & Markieren", "messloeffel", {}, "Preset für Werkstatt · Messen & Markieren; Maße frei änderbar.", "Messlöffel Werkstatt Werkstatt Messen & Markieren"], ["alles-57", "Schablonenplatte", "Werkstatt", "Messen & Markieren", "platte", {"laenge": 80, "breite": 50, "anzahlX": 2, "anzahlY": 2}, "Preset für Werkstatt · Messen & Markieren; Maße frei änderbar.", "Schablonenplatte Werkstatt Messen & Markieren"], ["alles-58", "Anreißwinkel", "Werkstatt", "Messen & Markieren", "winkel", {"schenkelA": 68, "schenkelB": 68, "breite": 38, "dicke": 4}, "Preset für Werkstatt · Messen & Markieren; Maße frei änderbar.", "Anreißwinkel Werkstatt Messen & Markieren"], ["alles-59", "Namensschild Werkstatt", "Werkstatt", "Messen & Markieren", "schild", {"text": "NAMENSSCHILD WERKS"}, "Preset für Werkstatt · Messen & Markieren; Maße frei änderbar.", "Namensschild Werkstatt Werkstatt Messen & Markieren"], ["alles-60", "Rasterplatte", "Werkstatt", "Messen & Markieren", "platte", {"laenge": 80, "breite": 50, "anzahlX": 2, "anzahlY": 2}, "Preset für Werkstatt · Messen & Markieren; Maße frei änderbar.", "Rasterplatte Werkstatt Messen & Markieren"], ["alles-61", "Stiftebox", "Büro", "Schreibtisch", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Büro · Schreibtisch; Maße frei änderbar.", "Stiftebox Büro Schreibtisch"], ["alles-62", "Handy-Ständer Büro", "Büro", "Schreibtisch", "handy-stand", {}, "Preset für Büro · Schreibtisch; Maße frei änderbar.", "Handy-Ständer Büro Büro Schreibtisch"], ["alles-63", "Tablet-Ständer Büro", "Büro", "Schreibtisch", "handy-stand", {"breite": 78, "tiefe": 62, "hoehe": 78, "lippe": 14}, "Preset für Büro · Schreibtisch; Maße frei änderbar.", "Tablet-Ständer Büro Büro Schreibtisch"], ["alles-64", "Kopfhörer-Haken Tisch", "Büro", "Schreibtisch", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Büro · Schreibtisch; Maße frei änderbar.", "Kopfhörer-Haken Tisch Büro Schreibtisch"], ["alles-65", "Kabelclip Schreibtisch", "Büro", "Schreibtisch", "kabelclip", {}, "Preset für Büro · Schreibtisch; Maße frei änderbar.", "Kabelclip Schreibtisch Büro Schreibtisch"], ["alles-66", "Klammernbox", "Büro", "Papier & Ordnung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Büro · Papier & Ordnung; Maße frei änderbar.", "Klammernbox Büro Papier & Ordnung"], ["alles-67", "Karteikartenbox", "Büro", "Papier & Ordnung", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Büro · Papier & Ordnung; Maße frei änderbar.", "Karteikartenbox Büro Papier & Ordnung"], ["alles-68", "Etikettenschild Büro", "Büro", "Papier & Ordnung", "schild", {"text": "ETIKETTENSCHILD BÜ"}, "Preset für Büro · Papier & Ordnung; Maße frei änderbar.", "Etikettenschild Büro Büro Papier & Ordnung"], ["alles-69", "Ablagebox flach", "Büro", "Papier & Ordnung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Büro · Papier & Ordnung; Maße frei änderbar.", "Ablagebox flach Büro Papier & Ordnung"], ["alles-70", "Deckel Ablage", "Büro", "Papier & Ordnung", "deckel", {"laenge": 120, "breite": 85}, "Preset für Büro · Papier & Ordnung; Maße frei änderbar.", "Deckel Ablage Büro Papier & Ordnung"], ["alles-71", "USB-Stick-Box", "Büro", "Technik", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Büro · Technik; Maße frei änderbar.", "USB-Stick-Box Büro Technik"], ["alles-72", "Ladegerät-Box", "Büro", "Technik", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Büro · Technik; Maße frei änderbar.", "Ladegerät-Box Büro Technik"], ["alles-73", "Monitor-Kabelkanal", "Büro", "Technik", "kabelkanal", {"laenge": 180, "breite": 44, "hoehe": 30}, "Preset für Büro · Technik; Maße frei änderbar.", "Monitor-Kabelkanal Büro Technik"], ["alles-74", "Platinen-Abstand", "Büro", "Technik", "spacer", {}, "Preset für Büro · Technik; Maße frei änderbar.", "Platinen-Abstand Büro Technik"], ["alles-75", "Gehäuse Büro", "Büro", "Technik", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Büro · Technik; Maße frei änderbar.", "Gehäuse Büro Büro Technik"], ["alles-76", "Whiteboard-Haken", "Büro", "Wand", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Büro · Wand; Maße frei änderbar.", "Whiteboard-Haken Büro Wand"], ["alles-77", "Kalenderhaken", "Büro", "Wand", "s-haken", {}, "Preset für Büro · Wand; Maße frei änderbar.", "Kalenderhaken Büro Wand"], ["alles-78", "Türschild Büro", "Büro", "Wand", "schild", {"laenge": 84, "breite": 34, "text": "TÜRSCHILD BÜRO"}, "Preset für Büro · Wand; Maße frei änderbar.", "Türschild Büro Büro Wand"], ["alles-79", "Regalwinkel Büro", "Büro", "Wand", "winkel", {"schenkelA": 68, "schenkelB": 68, "breite": 38, "dicke": 4}, "Preset für Büro · Wand; Maße frei änderbar.", "Regalwinkel Büro Büro Wand"], ["alles-80", "Garderobe Büro", "Büro", "Wand", "garderobe", {}, "Preset für Büro · Wand; Maße frei änderbar.", "Garderobe Büro Büro Wand"], ["alles-81", "Garagenhaken schwer", "Garage", "Wand & Regal", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Garage · Wand & Regal; Maße frei änderbar.", "Garagenhaken schwer Garage Wand & Regal"], ["alles-82", "Gartengeräte-Leiste", "Garage", "Wand & Regal", "garderobe", {"breite": 210, "anzahl": 5, "rand": 26, "loecher": 6}, "Preset für Garage · Wand & Regal; Maße frei änderbar.", "Gartengeräte-Leiste Garage Wand & Regal"], ["alles-83", "Reifenhaken", "Garage", "Wand & Regal", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Garage · Wand & Regal; Maße frei änderbar.", "Reifenhaken Garage Wand & Regal"], ["alles-84", "Leiterhaken", "Garage", "Wand & Regal", "doppelhaken", {"breite": 68, "hoehe": 64, "hakenLaenge": 38, "abstand": 36}, "Preset für Garage · Wand & Regal; Maße frei änderbar.", "Leiterhaken Garage Wand & Regal"], ["alles-85", "Seilhaken", "Garage", "Wand & Regal", "s-haken", {"laenge": 118, "oeffnung": 38, "band": 7, "breite": 16}, "Preset für Garage · Wand & Regal; Maße frei änderbar.", "Seilhaken Garage Wand & Regal"], ["alles-86", "Öl-Trichter", "Garage", "Auto-Zubehör", "trichter", {}, "Preset für Garage · Auto-Zubehör; Maße frei änderbar.", "Öl-Trichter Garage Auto-Zubehör"], ["alles-87", "Messbecher-Box", "Garage", "Auto-Zubehör", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Garage · Auto-Zubehör; Maße frei änderbar.", "Messbecher-Box Garage Auto-Zubehör"], ["alles-88", "Ventilkappe", "Garage", "Auto-Zubehör", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Garage · Auto-Zubehör; Maße frei änderbar.", "Ventilkappe Garage Auto-Zubehör"], ["alles-89", "Kabelclip Garage", "Garage", "Auto-Zubehör", "kabelclip", {}, "Preset für Garage · Auto-Zubehör; Maße frei änderbar.", "Kabelclip Garage Garage Auto-Zubehör"], ["alles-90", "Kennzeichen-Schild", "Garage", "Auto-Zubehör", "schild", {"laenge": 84, "breite": 34, "text": "KENNZEICHEN-SCHILD"}, "Preset für Garage · Auto-Zubehör; Maße frei änderbar.", "Kennzeichen-Schild Garage Auto-Zubehör"], ["alles-91", "Ersatzteilbox", "Garage", "Lager", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Garage · Lager; Maße frei änderbar.", "Ersatzteilbox Garage Lager"], ["alles-92", "Schraubenbox Garage", "Garage", "Lager", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Garage · Lager; Maße frei änderbar.", "Schraubenbox Garage Garage Lager"], ["alles-93", "Sortierbox groß", "Garage", "Lager", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Garage · Lager; Maße frei änderbar.", "Sortierbox groß Garage Lager"], ["alles-94", "Etikett Regal", "Garage", "Lager", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "ETIKETT REGAL"}, "Preset für Garage · Lager; Maße frei änderbar.", "Etikett Regal Garage Lager"], ["alles-95", "Deckel Lagerbox", "Garage", "Lager", "deckel", {}, "Preset für Garage · Lager; Maße frei änderbar.", "Deckel Lagerbox Garage Lager"], ["alles-96", "Werkzeugleiste Garage", "Garage", "Werkzeug", "werkzeug-halter", {"laenge": 120, "breite": 34, "lochD": 8, "anzahl": 6, "rand": 14}, "Preset für Garage · Werkzeug; Maße frei änderbar.", "Werkzeugleiste Garage Garage Werkzeug"], ["alles-97", "Bohrerhalter Garage", "Garage", "Werkzeug", "werkzeug-halter", {"laenge": 180, "breite": 46, "lochD": 13, "anzahl": 7, "rand": 20}, "Preset für Garage · Werkzeug; Maße frei änderbar.", "Bohrerhalter Garage Garage Werkzeug"], ["alles-98", "Karabiner Garage", "Garage", "Werkzeug", "karabiner", {}, "Preset für Garage · Werkzeug; Maße frei änderbar.", "Karabiner Garage Garage Werkzeug"], ["alles-99", "Griff Ersatz Garage", "Garage", "Werkzeug", "griff", {"laenge": 88, "hoehe": 30, "breite": 22, "fuss": 22}, "Preset für Garage · Werkzeug; Maße frei änderbar.", "Griff Ersatz Garage Garage Werkzeug"], ["alles-100", "Winkel Regal Garage", "Garage", "Werkzeug", "winkel", {"schenkelA": 68, "schenkelB": 68, "breite": 38, "dicke": 4}, "Preset für Garage · Werkzeug; Maße frei änderbar.", "Winkel Regal Garage Garage Werkzeug"], ["alles-101", "Handy-Ständer Auto", "Auto", "Innenraum", "handy-stand", {}, "Preset für Auto · Innenraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Handy-Ständer Auto Auto Innenraum"], ["alles-102", "Münzbox Auto", "Auto", "Innenraum", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Auto · Innenraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Münzbox Auto Auto Innenraum"], ["alles-103", "Kabelclip Auto", "Auto", "Innenraum", "kabelclip", {"durchmesser": 12, "breite": 15, "band": 2.4}, "Preset für Auto · Innenraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kabelclip Auto Auto Innenraum"], ["alles-104", "Getränke-Untersetzer", "Auto", "Innenraum", "untersetzer", {}, "Preset für Auto · Innenraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Getränke-Untersetzer Auto Innenraum"], ["alles-105", "Kopfhörer-Haken Auto", "Auto", "Innenraum", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Auto · Innenraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kopfhörer-Haken Auto Auto Innenraum"], ["alles-106", "Kofferraum-Organizer", "Auto", "Kofferraum", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Auto · Kofferraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kofferraum-Organizer Auto Kofferraum"], ["alles-107", "Taschenhaken Kofferraum", "Auto", "Kofferraum", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Auto · Kofferraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Taschenhaken Kofferraum Auto Kofferraum"], ["alles-108", "Karabiner Kofferraum", "Auto", "Kofferraum", "karabiner", {"laenge": 64, "breite": 40, "band": 6, "dicke": 9}, "Preset für Auto · Kofferraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Karabiner Kofferraum Auto Kofferraum"], ["alles-109", "Netz-Haken", "Auto", "Kofferraum", "s-haken", {"laenge": 118, "oeffnung": 38, "band": 7, "breite": 16}, "Preset für Auto · Kofferraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Netz-Haken Auto Kofferraum"], ["alles-110", "Werkzeugbox Auto", "Auto", "Kofferraum", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Auto · Kofferraum; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Werkzeugbox Auto Auto Kofferraum"], ["alles-111", "Öl-Trichter Auto", "Auto", "Pflege & Wartung", "trichter", {}, "Preset für Auto · Pflege & Wartung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Öl-Trichter Auto Auto Pflege & Wartung"], ["alles-112", "Messlöffel Auto", "Auto", "Pflege & Wartung", "messloeffel", {}, "Preset für Auto · Pflege & Wartung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Messlöffel Auto Auto Pflege & Wartung"], ["alles-113", "Ventilkappe Auto", "Auto", "Pflege & Wartung", "kappe", {}, "Preset für Auto · Pflege & Wartung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Ventilkappe Auto Auto Pflege & Wartung"], ["alles-114", "Abdeckkappe Auto", "Auto", "Pflege & Wartung", "kappe", {"innen": 22, "hoehe": 18}, "Preset für Auto · Pflege & Wartung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Abdeckkappe Auto Auto Pflege & Wartung"], ["alles-115", "Adapter Schlauch", "Auto", "Pflege & Wartung", "adapter", {}, "Preset für Auto · Pflege & Wartung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Adapter Schlauch Auto Pflege & Wartung"], ["alles-116", "Ersatzknopf Auto", "Auto", "Ersatz & Montage", "knopf", {}, "Preset für Auto · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Ersatzknopf Auto Auto Ersatz & Montage"], ["alles-117", "Clip-Platte Auto", "Auto", "Ersatz & Montage", "platte", {"laenge": 80, "breite": 50, "anzahlX": 2, "anzahlY": 2}, "Preset für Auto · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Clip-Platte Auto Auto Ersatz & Montage"], ["alles-118", "Abstandshalter Auto", "Auto", "Ersatz & Montage", "spacer", {}, "Preset für Auto · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Abstandshalter Auto Auto Ersatz & Montage"], ["alles-119", "Schnappverschluss Auto", "Auto", "Ersatz & Montage", "schnapp", {}, "Preset für Auto · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schnappverschluss Auto Auto Ersatz & Montage"], ["alles-120", "Schild Auto", "Auto", "Ersatz & Montage", "schild", {"laenge": 84, "breite": 34, "text": "SCHILD AUTO"}, "Preset für Auto · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schild Auto Auto Ersatz & Montage"], ["alles-121", "Handyhalter-Basis", "Fahrrad", "Lenker & Rahmen", "handy-stand", {"breite": 130, "tiefe": 82, "hoehe": 112, "lippe": 18}, "Preset für Fahrrad · Lenker & Rahmen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Handyhalter-Basis Fahrrad Lenker & Rahmen"], ["alles-122", "Kabelclip Rahmen", "Fahrrad", "Lenker & Rahmen", "kabelclip", {}, "Preset für Fahrrad · Lenker & Rahmen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kabelclip Rahmen Fahrrad Lenker & Rahmen"], ["alles-123", "Flaschenhalter-Winkel", "Fahrrad", "Lenker & Rahmen", "winkel", {"schenkelA": 40, "schenkelB": 40, "breite": 26}, "Preset für Fahrrad · Lenker & Rahmen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Flaschenhalter-Winkel Fahrrad Lenker & Rahmen"], ["alles-124", "Endkappe Lenker", "Fahrrad", "Lenker & Rahmen", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Fahrrad · Lenker & Rahmen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Endkappe Lenker Fahrrad Lenker & Rahmen"], ["alles-125", "Schild Fahrrad", "Fahrrad", "Lenker & Rahmen", "schild", {"text": "SCHILD FAHRRAD"}, "Preset für Fahrrad · Lenker & Rahmen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schild Fahrrad Fahrrad Lenker & Rahmen"], ["alles-126", "Werkzeugleiste Fahrrad", "Fahrrad", "Werkstatt Fahrrad", "werkzeug-halter", {"laenge": 120, "breite": 34, "lochD": 8, "anzahl": 6, "rand": 14}, "Preset für Fahrrad · Werkstatt Fahrrad; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Werkzeugleiste Fahrrad Fahrrad Werkstatt Fahrrad"], ["alles-127", "Kleinteilebox Fahrrad", "Fahrrad", "Werkstatt Fahrrad", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Fahrrad · Werkstatt Fahrrad; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kleinteilebox Fahrrad Fahrrad Werkstatt Fahrrad"], ["alles-128", "Kettenöl-Trichter", "Fahrrad", "Werkstatt Fahrrad", "trichter", {}, "Preset für Fahrrad · Werkstatt Fahrrad; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kettenöl-Trichter Fahrrad Werkstatt Fahrrad"], ["alles-129", "Messlöffel Fahrrad", "Fahrrad", "Werkstatt Fahrrad", "messloeffel", {}, "Preset für Fahrrad · Werkstatt Fahrrad; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Messlöffel Fahrrad Fahrrad Werkstatt Fahrrad"], ["alles-130", "Karabiner Fahrrad", "Fahrrad", "Werkstatt Fahrrad", "karabiner", {"laenge": 100, "breite": 58, "band": 8, "dicke": 11}, "Preset für Fahrrad · Werkstatt Fahrrad; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Karabiner Fahrrad Fahrrad Werkstatt Fahrrad"], ["alles-131", "Wandhaken Fahrrad-Zubehör", "Fahrrad", "Aufbewahrung", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Fahrrad · Aufbewahrung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Wandhaken Fahrrad-Zubehör Fahrrad Aufbewahrung"], ["alles-132", "Helmhaken", "Fahrrad", "Aufbewahrung", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Fahrrad · Aufbewahrung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Helmhaken Fahrrad Aufbewahrung"], ["alles-133", "Schlosshaken", "Fahrrad", "Aufbewahrung", "doppelhaken", {"breite": 88, "hoehe": 80, "hakenLaenge": 50, "abstand": 46}, "Preset für Fahrrad · Aufbewahrung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schlosshaken Fahrrad Aufbewahrung"], ["alles-134", "Taschenhaken Fahrrad", "Fahrrad", "Aufbewahrung", "s-haken", {}, "Preset für Fahrrad · Aufbewahrung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Taschenhaken Fahrrad Fahrrad Aufbewahrung"], ["alles-135", "Ersatzteilbox Fahrrad", "Fahrrad", "Aufbewahrung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Fahrrad · Aufbewahrung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Ersatzteilbox Fahrrad Fahrrad Aufbewahrung"], ["alles-136", "Ersatzknopf Fahrrad", "Fahrrad", "Ersatz", "knopf", {"durchmesser": 46, "hoehe": 22, "lochD": 8}, "Preset für Fahrrad · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Ersatzknopf Fahrrad Fahrrad Ersatz"], ["alles-137", "Abstandshalter Fahrrad", "Fahrrad", "Ersatz", "spacer", {}, "Preset für Fahrrad · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Abstandshalter Fahrrad Fahrrad Ersatz"], ["alles-138", "Scheibe Fahrrad", "Fahrrad", "Ersatz", "scheibe", {}, "Preset für Fahrrad · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Scheibe Fahrrad Fahrrad Ersatz"], ["alles-139", "Adapter Fahrrad", "Fahrrad", "Ersatz", "adapter", {}, "Preset für Fahrrad · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Adapter Fahrrad Fahrrad Ersatz"], ["alles-140", "Schnappverschluss Fahrrad", "Fahrrad", "Ersatz", "schnapp", {}, "Preset für Fahrrad · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schnappverschluss Fahrrad Fahrrad Ersatz"], ["alles-141", "Blumentopf", "Garten", "Pflanzen", "vase", {"durchmesser": 72, "hoehe": 92}, "Preset für Garten · Pflanzen; Maße frei änderbar.", "Blumentopf Garten Pflanzen"], ["alles-142", "Pflanzenschild", "Garten", "Pflanzen", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "PFLANZENSCHILD"}, "Preset für Garten · Pflanzen; Maße frei änderbar.", "Pflanzenschild Garten Pflanzen"], ["alles-143", "Gieß-Trichter", "Garten", "Pflanzen", "trichter", {}, "Preset für Garten · Pflanzen; Maße frei änderbar.", "Gieß-Trichter Garten Pflanzen"], ["alles-144", "Messlöffel Dünger", "Garten", "Pflanzen", "messloeffel", {}, "Preset für Garten · Pflanzen; Maße frei änderbar.", "Messlöffel Dünger Garten Pflanzen"], ["alles-145", "Untersetzer Topf", "Garten", "Pflanzen", "untersetzer", {"durchmesser": 108, "randHoehe": 10}, "Preset für Garten · Pflanzen; Maße frei änderbar.", "Untersetzer Topf Garten Pflanzen"], ["alles-146", "Gartengeräte-Haken", "Garten", "Geräte", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Garten · Geräte; Maße frei änderbar.", "Gartengeräte-Haken Garten Geräte"], ["alles-147", "Schlauchhaken", "Garten", "Geräte", "doppelhaken", {"breite": 68, "hoehe": 64, "hakenLaenge": 38, "abstand": 36}, "Preset für Garten · Geräte; Maße frei änderbar.", "Schlauchhaken Garten Geräte"], ["alles-148", "Werkzeugleiste Garten", "Garten", "Geräte", "werkzeug-halter", {"laenge": 180, "breite": 46, "lochD": 13, "anzahl": 7, "rand": 20}, "Preset für Garten · Geräte; Maße frei änderbar.", "Werkzeugleiste Garten Garten Geräte"], ["alles-149", "S-Haken Garten", "Garten", "Geräte", "s-haken", {}, "Preset für Garten · Geräte; Maße frei änderbar.", "S-Haken Garten Garten Geräte"], ["alles-150", "Karabiner Garten", "Garten", "Geräte", "karabiner", {"laenge": 64, "breite": 40, "band": 6, "dicke": 9}, "Preset für Garten · Geräte; Maße frei änderbar.", "Karabiner Garten Garten Geräte"], ["alles-151", "Schlauchadapter", "Garten", "Bewässerung", "adapter", {}, "Preset für Garten · Bewässerung; Maße frei änderbar.", "Schlauchadapter Garten Bewässerung"], ["alles-152", "Rohrschelle Garten", "Garten", "Bewässerung", "rohrschelle", {}, "Preset für Garten · Bewässerung; Maße frei änderbar.", "Rohrschelle Garten Garten Bewässerung"], ["alles-153", "Kabelclip Bewässerung", "Garten", "Bewässerung", "kabelclip", {"durchmesser": 6, "breite": 11}, "Preset für Garten · Bewässerung; Maße frei änderbar.", "Kabelclip Bewässerung Garten Bewässerung"], ["alles-154", "Endkappe Schlauch", "Garten", "Bewässerung", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Garten · Bewässerung; Maße frei änderbar.", "Endkappe Schlauch Garten Bewässerung"], ["alles-155", "Trichter Bewässerung", "Garten", "Bewässerung", "trichter", {}, "Preset für Garten · Bewässerung; Maße frei änderbar.", "Trichter Bewässerung Garten Bewässerung"], ["alles-156", "Gartenschild", "Garten", "Deko & Ordnung", "schild", {"laenge": 84, "breite": 34, "text": "GARTENSCHILD"}, "Preset für Garten · Deko & Ordnung; Maße frei änderbar.", "Gartenschild Garten Deko & Ordnung"], ["alles-157", "Vase Garten", "Garten", "Deko & Ordnung", "vase", {"durchmesser": 105, "hoehe": 130, "wand": 2.8}, "Preset für Garten · Deko & Ordnung; Maße frei änderbar.", "Vase Garten Garten Deko & Ordnung"], ["alles-158", "Box Samen", "Garten", "Deko & Ordnung", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Garten · Deko & Ordnung; Maße frei änderbar.", "Box Samen Garten Deko & Ordnung"], ["alles-159", "Deckel Gartenbox", "Garten", "Deko & Ordnung", "deckel", {"laenge": 70, "breite": 50}, "Preset für Garten · Deko & Ordnung; Maße frei änderbar.", "Deckel Gartenbox Garten Deko & Ordnung"], ["alles-160", "Haken Gartenhaus", "Garten", "Deko & Ordnung", "garderobe", {"breite": 210, "anzahl": 5, "rand": 26, "loecher": 6}, "Preset für Garten · Deko & Ordnung; Maße frei änderbar.", "Haken Gartenhaus Garten Deko & Ordnung"], ["alles-161", "Handtuchhaken Bad", "Bad", "Wand", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Bad · Wand; Maße frei änderbar.", "Handtuchhaken Bad Bad Wand"], ["alles-162", "Doppelhaken Bad", "Bad", "Wand", "doppelhaken", {"breite": 68, "hoehe": 64, "hakenLaenge": 38, "abstand": 36}, "Preset für Bad · Wand; Maße frei änderbar.", "Doppelhaken Bad Bad Wand"], ["alles-163", "Klebehaken Bad", "Bad", "Wand", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Bad · Wand; Maße frei änderbar.", "Klebehaken Bad Bad Wand"], ["alles-164", "Bademantel-Haken", "Bad", "Wand", "garderobe", {}, "Preset für Bad · Wand; Maße frei änderbar.", "Bademantel-Haken Bad Wand"], ["alles-165", "S-Haken Dusche", "Bad", "Wand", "s-haken", {"laenge": 78, "oeffnung": 24, "band": 5, "breite": 12}, "Preset für Bad · Wand; Maße frei änderbar.", "S-Haken Dusche Bad Wand"], ["alles-166", "Seifenhalter", "Bad", "Ablage", "seifenhalter", {"laenge": 126, "breite": 84}, "Preset für Bad · Ablage; Maße frei änderbar.", "Seifenhalter Bad Ablage"], ["alles-167", "Zahnbürsten-Box", "Bad", "Ablage", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Bad · Ablage; Maße frei änderbar.", "Zahnbürsten-Box Bad Ablage"], ["alles-168", "Kosmetikbox", "Bad", "Ablage", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Bad · Ablage; Maße frei änderbar.", "Kosmetikbox Bad Ablage"], ["alles-169", "Ablagebox Bad", "Bad", "Ablage", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Bad · Ablage; Maße frei änderbar.", "Ablagebox Bad Bad Ablage"], ["alles-170", "Untersetzer Bad", "Bad", "Ablage", "untersetzer", {}, "Preset für Bad · Ablage; Maße frei änderbar.", "Untersetzer Bad Bad Ablage"], ["alles-171", "Wattestäbchen-Box", "Bad", "Ordnung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Bad · Ordnung; Maße frei änderbar.", "Wattestäbchen-Box Bad Ordnung"], ["alles-172", "Medikamentenbox", "Bad", "Ordnung", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Bad · Ordnung; Maße frei änderbar.", "Medikamentenbox Bad Ordnung"], ["alles-173", "Etikett Bad", "Bad", "Ordnung", "schild", {"text": "ETIKETT BAD"}, "Preset für Bad · Ordnung; Maße frei änderbar.", "Etikett Bad Bad Ordnung"], ["alles-174", "Deckel Badbox", "Bad", "Ordnung", "deckel", {"laenge": 70, "breite": 50}, "Preset für Bad · Ordnung; Maße frei änderbar.", "Deckel Badbox Bad Ordnung"], ["alles-175", "Kabelclip Bad", "Bad", "Ordnung", "kabelclip", {"durchmesser": 12, "breite": 15, "band": 2.4}, "Preset für Bad · Ordnung; Maße frei änderbar.", "Kabelclip Bad Bad Ordnung"], ["alles-176", "Ersatzknopf Bad", "Bad", "Ersatz", "knopf", {}, "Preset für Bad · Ersatz; Maße frei änderbar.", "Ersatzknopf Bad Bad Ersatz"], ["alles-177", "Griff Badschrank", "Bad", "Ersatz", "griff", {"laenge": 88, "hoehe": 30, "breite": 22, "fuss": 22}, "Preset für Bad · Ersatz; Maße frei änderbar.", "Griff Badschrank Bad Ersatz"], ["alles-178", "Abdeckkappe Bad", "Bad", "Ersatz", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Bad · Ersatz; Maße frei änderbar.", "Abdeckkappe Bad Bad Ersatz"], ["alles-179", "Rohrschelle Bad", "Bad", "Ersatz", "rohrschelle", {}, "Preset für Bad · Ersatz; Maße frei änderbar.", "Rohrschelle Bad Bad Ersatz"], ["alles-180", "Adapter Bad", "Bad", "Ersatz", "adapter", {}, "Preset für Bad · Ersatz; Maße frei änderbar.", "Adapter Bad Bad Ersatz"], ["alles-181", "Besteckbox", "Küche", "Schublade & Ordnung", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Küche · Schublade & Ordnung; Maße frei änderbar.", "Besteckbox Küche Schublade & Ordnung"], ["alles-182", "Gewürzbox", "Küche", "Schublade & Ordnung", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Küche · Schublade & Ordnung; Maße frei änderbar.", "Gewürzbox Küche Schublade & Ordnung"], ["alles-183", "Schubladen-Organizer", "Küche", "Schublade & Ordnung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Küche · Schublade & Ordnung; Maße frei änderbar.", "Schubladen-Organizer Küche Schublade & Ordnung"], ["alles-184", "Etikett Küche", "Küche", "Schublade & Ordnung", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "ETIKETT KÜCHE"}, "Preset für Küche · Schublade & Ordnung; Maße frei änderbar.", "Etikett Küche Küche Schublade & Ordnung"], ["alles-185", "Deckel Küchenbox", "Küche", "Schublade & Ordnung", "deckel", {}, "Preset für Küche · Schublade & Ordnung; Maße frei änderbar.", "Deckel Küchenbox Küche Schublade & Ordnung"], ["alles-186", "Messlöffel Küche", "Küche", "Kochen & Backen", "messloeffel", {}, "Preset für Küche · Kochen & Backen; Maße frei änderbar.", "Messlöffel Küche Küche Kochen & Backen"], ["alles-187", "Trichter Küche", "Küche", "Kochen & Backen", "trichter", {}, "Preset für Küche · Kochen & Backen; Maße frei änderbar.", "Trichter Küche Küche Kochen & Backen"], ["alles-188", "Topf-Untersetzer", "Küche", "Kochen & Backen", "untersetzer", {}, "Preset für Küche · Kochen & Backen; Maße frei änderbar.", "Topf-Untersetzer Küche Kochen & Backen"], ["alles-189", "Handy-Ständer Rezept", "Küche", "Kochen & Backen", "handy-stand", {"breite": 78, "tiefe": 62, "hoehe": 78, "lippe": 14}, "Preset für Küche · Kochen & Backen; Maße frei änderbar.", "Handy-Ständer Rezept Küche Kochen & Backen"], ["alles-190", "Tablet-Ständer Rezept", "Küche", "Kochen & Backen", "handy-stand", {"breite": 130, "tiefe": 82, "hoehe": 112, "lippe": 18}, "Preset für Küche · Kochen & Backen; Maße frei änderbar.", "Tablet-Ständer Rezept Küche Kochen & Backen"], ["alles-191", "Küchenhaken", "Küche", "Wand & Haken", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Küche · Wand & Haken; Maße frei änderbar.", "Küchenhaken Küche Wand & Haken"], ["alles-192", "Topflappen-Haken", "Küche", "Wand & Haken", "doppelhaken", {"breite": 68, "hoehe": 64, "hakenLaenge": 38, "abstand": 36}, "Preset für Küche · Wand & Haken; Maße frei änderbar.", "Topflappen-Haken Küche Wand & Haken"], ["alles-193", "S-Haken Küche", "Küche", "Wand & Haken", "s-haken", {"laenge": 118, "oeffnung": 38, "band": 7, "breite": 16}, "Preset für Küche · Wand & Haken; Maße frei änderbar.", "S-Haken Küche Küche Wand & Haken"], ["alles-194", "Geschirrtuch-Leiste", "Küche", "Wand & Haken", "garderobe", {}, "Preset für Küche · Wand & Haken; Maße frei änderbar.", "Geschirrtuch-Leiste Küche Wand & Haken"], ["alles-195", "Kabelclip Küche", "Küche", "Wand & Haken", "kabelclip", {"durchmesser": 6, "breite": 11}, "Preset für Küche · Wand & Haken; Maße frei änderbar.", "Kabelclip Küche Küche Wand & Haken"], ["alles-196", "Ersatzknopf Herd", "Küche", "Ersatz", "knopf", {"durchmesser": 46, "hoehe": 22, "lochD": 8}, "Preset für Küche · Ersatz; Maße frei änderbar.", "Ersatzknopf Herd Küche Ersatz"], ["alles-197", "Griff Küchenschrank", "Küche", "Ersatz", "griff", {}, "Preset für Küche · Ersatz; Maße frei änderbar.", "Griff Küchenschrank Küche Ersatz"], ["alles-198", "Ersatzdeckel Küche", "Küche", "Ersatz", "deckel", {"laenge": 70, "breite": 50}, "Preset für Küche · Ersatz; Maße frei änderbar.", "Ersatzdeckel Küche Küche Ersatz"], ["alles-199", "Abdeckkappe Küche", "Küche", "Ersatz", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Küche · Ersatz; Maße frei änderbar.", "Abdeckkappe Küche Küche Ersatz"], ["alles-200", "Schnappverschluss Küche", "Küche", "Ersatz", "schnapp", {}, "Preset für Küche · Ersatz; Maße frei änderbar.", "Schnappverschluss Küche Küche Ersatz"], ["alles-201", "Spielzeugbox", "Kinder", "Spielzeug-Ordnung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Kinder · Spielzeug-Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Spielzeugbox Kinder Spielzeug-Ordnung"], ["alles-202", "Bausteine-Box", "Kinder", "Spielzeug-Ordnung", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Kinder · Spielzeug-Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Bausteine-Box Kinder Spielzeug-Ordnung"], ["alles-203", "Stiftebox Kinder", "Kinder", "Spielzeug-Ordnung", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Kinder · Spielzeug-Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Stiftebox Kinder Kinder Spielzeug-Ordnung"], ["alles-204", "Namensschild Kinder", "Kinder", "Spielzeug-Ordnung", "schild", {"laenge": 84, "breite": 34, "text": "NAMENSSCHILD KINDE"}, "Preset für Kinder · Spielzeug-Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Namensschild Kinder Kinder Spielzeug-Ordnung"], ["alles-205", "Deckel Spielbox", "Kinder", "Spielzeug-Ordnung", "deckel", {"laenge": 120, "breite": 85}, "Preset für Kinder · Spielzeug-Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Deckel Spielbox Kinder Spielzeug-Ordnung"], ["alles-206", "Kinder-Garderobe", "Kinder", "Zimmer", "garderobe", {}, "Preset für Kinder · Zimmer; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kinder-Garderobe Kinder Zimmer"], ["alles-207", "Rucksackhaken", "Kinder", "Zimmer", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Kinder · Zimmer; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Rucksackhaken Kinder Zimmer"], ["alles-208", "Jackenhaken Kinder", "Kinder", "Zimmer", "doppelhaken", {"breite": 88, "hoehe": 80, "hakenLaenge": 50, "abstand": 46}, "Preset für Kinder · Zimmer; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Jackenhaken Kinder Kinder Zimmer"], ["alles-209", "Bilderhaken Kinder", "Kinder", "Zimmer", "s-haken", {}, "Preset für Kinder · Zimmer; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Bilderhaken Kinder Kinder Zimmer"], ["alles-210", "Regalwinkel Kinder", "Kinder", "Zimmer", "winkel", {"schenkelA": 40, "schenkelB": 40, "breite": 26}, "Preset für Kinder · Zimmer; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Regalwinkel Kinder Kinder Zimmer"], ["alles-211", "Baukasten Quader Kinder", "Kinder", "Spielen & Lernen", "baukasten", {"form": "zylinder", "breite": 52, "hoehe": 58}, "Preset für Kinder · Spielen & Lernen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Baukasten Quader Kinder Kinder Spielen & Lernen"], ["alles-212", "Baukasten Zylinder Kinder", "Kinder", "Spielen & Lernen", "baukasten", {"form": "zylinder", "breite": 52, "hoehe": 58}, "Preset für Kinder · Spielen & Lernen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Baukasten Zylinder Kinder Kinder Spielen & Lernen"], ["alles-213", "Zahnrad Spiel", "Kinder", "Spielen & Lernen", "zahnrad", {}, "Preset für Kinder · Spielen & Lernen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Zahnrad Spiel Kinder Spielen & Lernen"], ["alles-214", "Messlöffel Spiel", "Kinder", "Spielen & Lernen", "messloeffel", {}, "Preset für Kinder · Spielen & Lernen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Messlöffel Spiel Kinder Spielen & Lernen"], ["alles-215", "Trichter Spiel", "Kinder", "Spielen & Lernen", "trichter", {}, "Preset für Kinder · Spielen & Lernen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Trichter Spiel Kinder Spielen & Lernen"], ["alles-216", "Bastelbox", "Kinder", "Schule & Basteln", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Kinder · Schule & Basteln; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Bastelbox Kinder Schule & Basteln"], ["alles-217", "Kleinteilebox Kinder", "Kinder", "Schule & Basteln", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Kinder · Schule & Basteln; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kleinteilebox Kinder Kinder Schule & Basteln"], ["alles-218", "Etikett Kinder", "Kinder", "Schule & Basteln", "schild", {"text": "ETIKETT KINDER"}, "Preset für Kinder · Schule & Basteln; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Etikett Kinder Kinder Schule & Basteln"], ["alles-219", "Kabelclip Kinderzimmer", "Kinder", "Schule & Basteln", "kabelclip", {"durchmesser": 6, "breite": 11}, "Preset für Kinder · Schule & Basteln; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kabelclip Kinderzimmer Kinder Schule & Basteln"], ["alles-220", "Handy-Ständer Kinder", "Kinder", "Schule & Basteln", "handy-stand", {"breite": 130, "tiefe": 82, "hoehe": 112, "lippe": 18}, "Preset für Kinder · Schule & Basteln; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Handy-Ständer Kinder Kinder Schule & Basteln"], ["alles-221", "Futter-Messlöffel", "Tiere", "Futter & Wasser", "messloeffel", {}, "Preset für Tiere · Futter & Wasser; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Futter-Messlöffel Tiere Futter & Wasser"], ["alles-222", "Futterbox", "Tiere", "Futter & Wasser", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Tiere · Futter & Wasser; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Futterbox Tiere Futter & Wasser"], ["alles-223", "Napf-Untersetzer", "Tiere", "Futter & Wasser", "untersetzer", {"durchmesser": 108, "randHoehe": 10}, "Preset für Tiere · Futter & Wasser; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Napf-Untersetzer Tiere Futter & Wasser"], ["alles-224", "Trichter Futter", "Tiere", "Futter & Wasser", "trichter", {}, "Preset für Tiere · Futter & Wasser; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Trichter Futter Tiere Futter & Wasser"], ["alles-225", "Deckel Futterbox", "Tiere", "Futter & Wasser", "deckel", {"laenge": 70, "breite": 50}, "Preset für Tiere · Futter & Wasser; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Deckel Futterbox Tiere Futter & Wasser"], ["alles-226", "Leinenhaken", "Tiere", "Leine & Zubehör", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Tiere · Leine & Zubehör; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Leinenhaken Tiere Leine & Zubehör"], ["alles-227", "Halsband-Haken", "Tiere", "Leine & Zubehör", "doppelhaken", {}, "Preset für Tiere · Leine & Zubehör; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Halsband-Haken Tiere Leine & Zubehör"], ["alles-228", "Karabiner Tier", "Tiere", "Leine & Zubehör", "karabiner", {"laenge": 64, "breite": 40, "band": 6, "dicke": 9}, "Preset für Tiere · Leine & Zubehör; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Karabiner Tier Tiere Leine & Zubehör"], ["alles-229", "S-Haken Tier", "Tiere", "Leine & Zubehör", "s-haken", {"laenge": 118, "oeffnung": 38, "band": 7, "breite": 16}, "Preset für Tiere · Leine & Zubehör; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "S-Haken Tier Tiere Leine & Zubehör"], ["alles-230", "Namensschild Tier", "Tiere", "Leine & Zubehör", "schild", {"text": "NAMENSSCHILD TIER"}, "Preset für Tiere · Leine & Zubehör; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Namensschild Tier Tiere Leine & Zubehör"], ["alles-231", "Spielzeugbox Tier", "Tiere", "Ordnung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Tiere · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Spielzeugbox Tier Tiere Ordnung"], ["alles-232", "Pflegebox Tier", "Tiere", "Ordnung", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Tiere · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Pflegebox Tier Tiere Ordnung"], ["alles-233", "Etikett Tier", "Tiere", "Ordnung", "schild", {"text": "ETIKETT TIER"}, "Preset für Tiere · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Etikett Tier Tiere Ordnung"], ["alles-234", "Kabelclip Aquarium", "Tiere", "Ordnung", "kabelclip", {"durchmesser": 6, "breite": 11}, "Preset für Tiere · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kabelclip Aquarium Tiere Ordnung"], ["alles-235", "Rohrschelle Aquarium", "Tiere", "Ordnung", "rohrschelle", {}, "Preset für Tiere · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Rohrschelle Aquarium Tiere Ordnung"], ["alles-236", "Ersatzknopf Tiergerät", "Tiere", "Ersatz & Montage", "knopf", {}, "Preset für Tiere · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Ersatzknopf Tiergerät Tiere Ersatz & Montage"], ["alles-237", "Adapter Aquarium", "Tiere", "Ersatz & Montage", "adapter", {}, "Preset für Tiere · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Adapter Aquarium Tiere Ersatz & Montage"], ["alles-238", "Abdeckkappe Tier", "Tiere", "Ersatz & Montage", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Tiere · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Abdeckkappe Tier Tiere Ersatz & Montage"], ["alles-239", "Winkel Tiergehege", "Tiere", "Ersatz & Montage", "winkel", {}, "Preset für Tiere · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Winkel Tiergehege Tiere Ersatz & Montage"], ["alles-240", "Schnappverschluss Tierbox", "Tiere", "Ersatz & Montage", "schnapp", {}, "Preset für Tiere · Ersatz & Montage; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schnappverschluss Tierbox Tiere Ersatz & Montage"], ["alles-241", "Platinen-Abstand M3", "Elektronik", "Platinen", "spacer", {}, "Preset für Elektronik · Platinen; Maße frei änderbar.", "Platinen-Abstand M3 Elektronik Platinen"], ["alles-242", "Platinen-Abstand M4", "Elektronik", "Platinen", "spacer", {}, "Preset für Elektronik · Platinen; Maße frei änderbar.", "Platinen-Abstand M4 Elektronik Platinen"], ["alles-243", "Platinen-Winkel", "Elektronik", "Platinen", "winkel", {"schenkelA": 40, "schenkelB": 40, "breite": 26}, "Preset für Elektronik · Platinen; Maße frei änderbar.", "Platinen-Winkel Elektronik Platinen"], ["alles-244", "Montageplatte Elektronik", "Elektronik", "Platinen", "platte", {"laenge": 130, "breite": 85, "anzahlX": 4, "anzahlY": 3}, "Preset für Elektronik · Platinen; Maße frei änderbar.", "Montageplatte Elektronik Elektronik Platinen"], ["alles-245", "Gehäuse Platine", "Elektronik", "Platinen", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Elektronik · Platinen; Maße frei änderbar.", "Gehäuse Platine Elektronik Platinen"], ["alles-246", "Kabelkanal Elektronik", "Elektronik", "Kabel", "kabelkanal", {"laenge": 120, "breite": 28, "hoehe": 20}, "Preset für Elektronik · Kabel; Maße frei änderbar.", "Kabelkanal Elektronik Elektronik Kabel"], ["alles-247", "Kabelclip Elektronik", "Elektronik", "Kabel", "kabelclip", {"durchmesser": 12, "breite": 15, "band": 2.4}, "Preset für Elektronik · Kabel; Maße frei änderbar.", "Kabelclip Elektronik Elektronik Kabel"], ["alles-248", "Kabeldurchführung", "Elektronik", "Kabel", "scheibe", {}, "Preset für Elektronik · Kabel; Maße frei änderbar.", "Kabeldurchführung Elektronik Kabel"], ["alles-249", "Netzteil-Box", "Elektronik", "Kabel", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Elektronik · Kabel; Maße frei änderbar.", "Netzteil-Box Elektronik Kabel"], ["alles-250", "Adapter Elektronik", "Elektronik", "Kabel", "adapter", {}, "Preset für Elektronik · Kabel; Maße frei änderbar.", "Adapter Elektronik Elektronik Kabel"], ["alles-251", "Poti-Knopf", "Elektronik", "Bedienung", "knopf", {}, "Preset für Elektronik · Bedienung; Maße frei änderbar.", "Poti-Knopf Elektronik Bedienung"], ["alles-252", "Drehknopf Elektronik", "Elektronik", "Bedienung", "knopf", {"durchmesser": 28, "hoehe": 15}, "Preset für Elektronik · Bedienung; Maße frei änderbar.", "Drehknopf Elektronik Elektronik Bedienung"], ["alles-253", "Griff Elektronikgehäuse", "Elektronik", "Bedienung", "griff", {"laenge": 136, "hoehe": 38, "breite": 26, "dicke": 8, "fuss": 30}, "Preset für Elektronik · Bedienung; Maße frei änderbar.", "Griff Elektronikgehäuse Elektronik Bedienung"], ["alles-254", "Schild Elektronik", "Elektronik", "Bedienung", "schild", {"text": "SCHILD ELEKTRONIK"}, "Preset für Elektronik · Bedienung; Maße frei änderbar.", "Schild Elektronik Elektronik Bedienung"], ["alles-255", "Abdeckkappe Elektronik", "Elektronik", "Bedienung", "kappe", {"innen": 22, "hoehe": 18}, "Preset für Elektronik · Bedienung; Maße frei änderbar.", "Abdeckkappe Elektronik Elektronik Bedienung"], ["alles-256", "Filament-Clip", "Elektronik", "3D-Druck & Filament", "filament-clip", {}, "Preset für Elektronik · 3D-Druck & Filament; Maße frei änderbar.", "Filament-Clip Elektronik 3D-Druck & Filament"], ["alles-257", "Spulenhalter", "Elektronik", "3D-Druck & Filament", "spulenhalter", {}, "Preset für Elektronik · 3D-Druck & Filament; Maße frei änderbar.", "Spulenhalter Elektronik 3D-Druck & Filament"], ["alles-258", "Düsenbox", "Elektronik", "3D-Druck & Filament", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Elektronik · 3D-Druck & Filament; Maße frei änderbar.", "Düsenbox Elektronik 3D-Druck & Filament"], ["alles-259", "Werkzeugleiste Drucker", "Elektronik", "3D-Druck & Filament", "werkzeug-halter", {"laenge": 180, "breite": 46, "lochD": 13, "anzahl": 7, "rand": 20}, "Preset für Elektronik · 3D-Druck & Filament; Maße frei änderbar.", "Werkzeugleiste Drucker Elektronik 3D-Druck & Filament"], ["alles-260", "Kabelclip Drucker", "Elektronik", "3D-Druck & Filament", "kabelclip", {}, "Preset für Elektronik · 3D-Druck & Filament; Maße frei änderbar.", "Kabelclip Drucker Elektronik 3D-Druck & Filament"], ["alles-261", "Modellbau-Box", "Modellbau", "Kleinteile", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Modellbau · Kleinteile; Maße frei änderbar.", "Modellbau-Box Modellbau Kleinteile"], ["alles-262", "Schraubenbox Modellbau", "Modellbau", "Kleinteile", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Modellbau · Kleinteile; Maße frei änderbar.", "Schraubenbox Modellbau Modellbau Kleinteile"], ["alles-263", "Sortierbox Modellbau", "Modellbau", "Kleinteile", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Modellbau · Kleinteile; Maße frei änderbar.", "Sortierbox Modellbau Modellbau Kleinteile"], ["alles-264", "Etikett Modellbau", "Modellbau", "Kleinteile", "schild", {"laenge": 84, "breite": 34, "text": "ETIKETT MODELLBAU"}, "Preset für Modellbau · Kleinteile; Maße frei änderbar.", "Etikett Modellbau Modellbau Kleinteile"], ["alles-265", "Deckel Modellbox", "Modellbau", "Kleinteile", "deckel", {"laenge": 120, "breite": 85}, "Preset für Modellbau · Kleinteile; Maße frei änderbar.", "Deckel Modellbox Modellbau Kleinteile"], ["alles-266", "Werkzeugleiste Modellbau", "Modellbau", "Werkzeug", "werkzeug-halter", {}, "Preset für Modellbau · Werkzeug; Maße frei änderbar.", "Werkzeugleiste Modellbau Modellbau Werkzeug"], ["alles-267", "Pinselhalter-Leiste", "Modellbau", "Werkzeug", "werkzeug-halter", {"laenge": 120, "breite": 34, "lochD": 8, "anzahl": 6, "rand": 14}, "Preset für Modellbau · Werkzeug; Maße frei änderbar.", "Pinselhalter-Leiste Modellbau Werkzeug"], ["alles-268", "Messlöffel Modellbau", "Modellbau", "Werkzeug", "messloeffel", {}, "Preset für Modellbau · Werkzeug; Maße frei änderbar.", "Messlöffel Modellbau Modellbau Werkzeug"], ["alles-269", "Trichter Modellbau", "Modellbau", "Werkzeug", "trichter", {}, "Preset für Modellbau · Werkzeug; Maße frei änderbar.", "Trichter Modellbau Modellbau Werkzeug"], ["alles-270", "Karabiner Modellbau", "Modellbau", "Werkzeug", "karabiner", {"laenge": 64, "breite": 40, "band": 6, "dicke": 9}, "Preset für Modellbau · Werkzeug; Maße frei änderbar.", "Karabiner Modellbau Modellbau Werkzeug"], ["alles-271", "Zahnrad Modellbau", "Modellbau", "Mechanik", "zahnrad", {}, "Preset für Modellbau · Mechanik; Maße frei änderbar.", "Zahnrad Modellbau Modellbau Mechanik"], ["alles-272", "Abstandshalter Modellbau", "Modellbau", "Mechanik", "spacer", {}, "Preset für Modellbau · Mechanik; Maße frei änderbar.", "Abstandshalter Modellbau Modellbau Mechanik"], ["alles-273", "Scheibe Modellbau", "Modellbau", "Mechanik", "scheibe", {}, "Preset für Modellbau · Mechanik; Maße frei änderbar.", "Scheibe Modellbau Modellbau Mechanik"], ["alles-274", "Adapter Modellbau", "Modellbau", "Mechanik", "adapter", {}, "Preset für Modellbau · Mechanik; Maße frei änderbar.", "Adapter Modellbau Modellbau Mechanik"], ["alles-275", "Schnappverschluss Modellbau", "Modellbau", "Mechanik", "schnapp", {}, "Preset für Modellbau · Mechanik; Maße frei änderbar.", "Schnappverschluss Modellbau Modellbau Mechanik"], ["alles-276", "Baukasten Quader Modell", "Modellbau", "Grundformen", "baukasten", {"form": "quader", "laenge": 60, "breite": 44, "hoehe": 16}, "Preset für Modellbau · Grundformen; Maße frei änderbar.", "Baukasten Quader Modell Modellbau Grundformen"], ["alles-277", "Baukasten Zylinder Modell", "Modellbau", "Grundformen", "baukasten", {"form": "zylinder", "breite": 52, "hoehe": 58}, "Preset für Modellbau · Grundformen; Maße frei änderbar.", "Baukasten Zylinder Modell Modellbau Grundformen"], ["alles-278", "Baukasten Kegel Modell", "Modellbau", "Grundformen", "baukasten", {"form": "kegel", "breite": 56, "hoehe": 68}, "Preset für Modellbau · Grundformen; Maße frei änderbar.", "Baukasten Kegel Modell Modellbau Grundformen"], ["alles-279", "Baukasten Ring Modell", "Modellbau", "Grundformen", "baukasten", {"form": "torus", "breite": 70, "hoehe": 24}, "Preset für Modellbau · Grundformen; Maße frei änderbar.", "Baukasten Ring Modell Modellbau Grundformen"], ["alles-280", "Schild Modellbau", "Modellbau", "Grundformen", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "SCHILD MODELLBAU"}, "Preset für Modellbau · Grundformen; Maße frei änderbar.", "Schild Modellbau Modellbau Grundformen"], ["alles-281", "S-Haken Camping", "Camping", "Zelt & Plane", "s-haken", {}, "Preset für Camping · Zelt & Plane; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "S-Haken Camping Camping Zelt & Plane"], ["alles-282", "Karabiner Camping", "Camping", "Zelt & Plane", "karabiner", {"laenge": 64, "breite": 40, "band": 6, "dicke": 9}, "Preset für Camping · Zelt & Plane; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Karabiner Camping Camping Zelt & Plane"], ["alles-283", "Seilhaken Camping", "Camping", "Zelt & Plane", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Camping · Zelt & Plane; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Seilhaken Camping Camping Zelt & Plane"], ["alles-284", "Endkappe Zeltstange", "Camping", "Zelt & Plane", "kappe", {}, "Preset für Camping · Zelt & Plane; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Endkappe Zeltstange Camping Zelt & Plane"], ["alles-285", "Adapter Zeltstange", "Camping", "Zelt & Plane", "adapter", {}, "Preset für Camping · Zelt & Plane; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Adapter Zeltstange Camping Zelt & Plane"], ["alles-286", "Messlöffel Camping", "Camping", "Küche draußen", "messloeffel", {}, "Preset für Camping · Küche draußen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Messlöffel Camping Camping Küche draußen"], ["alles-287", "Trichter Camping", "Camping", "Küche draußen", "trichter", {}, "Preset für Camping · Küche draußen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Trichter Camping Camping Küche draußen"], ["alles-288", "Untersetzer Camping", "Camping", "Küche draußen", "untersetzer", {"durchmesser": 78}, "Preset für Camping · Küche draußen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Untersetzer Camping Camping Küche draußen"], ["alles-289", "Gewürzbox Camping", "Camping", "Küche draußen", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Camping · Küche draußen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Gewürzbox Camping Camping Küche draußen"], ["alles-290", "Deckel Campingbox", "Camping", "Küche draußen", "deckel", {}, "Preset für Camping · Küche draußen; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Deckel Campingbox Camping Küche draußen"], ["alles-291", "Kleinteilebox Camping", "Camping", "Ordnung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Camping · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kleinteilebox Camping Camping Ordnung"], ["alles-292", "Kabelclip Camping", "Camping", "Ordnung", "kabelclip", {"durchmesser": 12, "breite": 15, "band": 2.4}, "Preset für Camping · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kabelclip Camping Camping Ordnung"], ["alles-293", "Handy-Ständer Camping", "Camping", "Ordnung", "handy-stand", {}, "Preset für Camping · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Handy-Ständer Camping Camping Ordnung"], ["alles-294", "Etikett Camping", "Camping", "Ordnung", "schild", {"laenge": 84, "breite": 34, "text": "ETIKETT CAMPING"}, "Preset für Camping · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Etikett Camping Camping Ordnung"], ["alles-295", "Taschenhaken Camping", "Camping", "Ordnung", "doppelhaken", {"breite": 88, "hoehe": 80, "hakenLaenge": 50, "abstand": 46}, "Preset für Camping · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Taschenhaken Camping Camping Ordnung"], ["alles-296", "Ersatzknopf Camping", "Camping", "Ersatz", "knopf", {}, "Preset für Camping · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Ersatzknopf Camping Camping Ersatz"], ["alles-297", "Griff Campingbox", "Camping", "Ersatz", "griff", {"laenge": 88, "hoehe": 30, "breite": 22, "fuss": 22}, "Preset für Camping · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Griff Campingbox Camping Ersatz"], ["alles-298", "Schnappverschluss Camping", "Camping", "Ersatz", "schnapp", {}, "Preset für Camping · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schnappverschluss Camping Camping Ersatz"], ["alles-299", "Scharnier Campingbox", "Camping", "Ersatz", "scharnier", {}, "Preset für Camping · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Scharnier Campingbox Camping Ersatz"], ["alles-300", "Abstandshalter Camping", "Camping", "Ersatz", "spacer", {}, "Preset für Camping · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Abstandshalter Camping Camping Ersatz"], ["alles-301", "Handy-Ständer Training", "Sport", "Training", "handy-stand", {"breite": 130, "tiefe": 82, "hoehe": 112, "lippe": 18}, "Preset für Sport · Training; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Handy-Ständer Training Sport Training"], ["alles-302", "Tablet-Ständer Training", "Sport", "Training", "handy-stand", {}, "Preset für Sport · Training; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Tablet-Ständer Training Sport Training"], ["alles-303", "Flaschen-Untersetzer", "Sport", "Training", "untersetzer", {"durchmesser": 78}, "Preset für Sport · Training; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Flaschen-Untersetzer Sport Training"], ["alles-304", "Handtuchhaken Sport", "Sport", "Training", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Sport · Training; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Handtuchhaken Sport Sport Training"], ["alles-305", "Taschenhaken Sport", "Sport", "Training", "doppelhaken", {}, "Preset für Sport · Training; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Taschenhaken Sport Sport Training"], ["alles-306", "Helmhaken Sport", "Sport", "Ausrüstung", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Sport · Ausrüstung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Helmhaken Sport Sport Ausrüstung"], ["alles-307", "Schuhhaken Sport", "Sport", "Ausrüstung", "garderobe", {"breite": 210, "anzahl": 5, "rand": 26, "loecher": 6}, "Preset für Sport · Ausrüstung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schuhhaken Sport Sport Ausrüstung"], ["alles-308", "Karabiner Sport", "Sport", "Ausrüstung", "karabiner", {}, "Preset für Sport · Ausrüstung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Karabiner Sport Sport Ausrüstung"], ["alles-309", "S-Haken Sport", "Sport", "Ausrüstung", "s-haken", {"laenge": 78, "oeffnung": 24, "band": 5, "breite": 12}, "Preset für Sport · Ausrüstung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "S-Haken Sport Sport Ausrüstung"], ["alles-310", "Namensschild Sport", "Sport", "Ausrüstung", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "NAMENSSCHILD SPORT"}, "Preset für Sport · Ausrüstung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Namensschild Sport Sport Ausrüstung"], ["alles-311", "Sport-Kleinteilebox", "Sport", "Ordnung", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Sport · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Sport-Kleinteilebox Sport Ordnung"], ["alles-312", "Ersatzteilbox Sport", "Sport", "Ordnung", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Sport · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Ersatzteilbox Sport Sport Ordnung"], ["alles-313", "Etikett Sport", "Sport", "Ordnung", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "ETIKETT SPORT"}, "Preset für Sport · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Etikett Sport Sport Ordnung"], ["alles-314", "Kabelclip Sportgerät", "Sport", "Ordnung", "kabelclip", {}, "Preset für Sport · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Kabelclip Sportgerät Sport Ordnung"], ["alles-315", "Deckel Sportbox", "Sport", "Ordnung", "deckel", {"laenge": 70, "breite": 50}, "Preset für Sport · Ordnung; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Deckel Sportbox Sport Ordnung"], ["alles-316", "Ersatzknopf Sportgerät", "Sport", "Ersatz", "knopf", {"durchmesser": 46, "hoehe": 22, "lochD": 8}, "Preset für Sport · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Ersatzknopf Sportgerät Sport Ersatz"], ["alles-317", "Griff Sportgerät", "Sport", "Ersatz", "griff", {}, "Preset für Sport · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Griff Sportgerät Sport Ersatz"], ["alles-318", "Abdeckkappe Sport", "Sport", "Ersatz", "kappe", {"innen": 22, "hoehe": 18}, "Preset für Sport · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Abdeckkappe Sport Sport Ersatz"], ["alles-319", "Adapter Sport", "Sport", "Ersatz", "adapter", {}, "Preset für Sport · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Adapter Sport Sport Ersatz"], ["alles-320", "Schnappverschluss Sport", "Sport", "Ersatz", "schnapp", {}, "Preset für Sport · Ersatz; Maße frei änderbar. Nicht für sicherheitskritische Teile; Maße am Original prüfen.", "Schnappverschluss Sport Sport Ersatz"], ["alles-321", "Stiftebox Schule", "Schule", "Schreibtisch Schule", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Schule · Schreibtisch Schule; Maße frei änderbar.", "Stiftebox Schule Schule Schreibtisch Schule"], ["alles-322", "Handy-Ständer Schule", "Schule", "Schreibtisch Schule", "handy-stand", {"breite": 130, "tiefe": 82, "hoehe": 112, "lippe": 18}, "Preset für Schule · Schreibtisch Schule; Maße frei änderbar.", "Handy-Ständer Schule Schule Schreibtisch Schule"], ["alles-323", "Tablet-Ständer Schule", "Schule", "Schreibtisch Schule", "handy-stand", {}, "Preset für Schule · Schreibtisch Schule; Maße frei änderbar.", "Tablet-Ständer Schule Schule Schreibtisch Schule"], ["alles-324", "Kopfhörer-Haken Schule", "Schule", "Schreibtisch Schule", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Schule · Schreibtisch Schule; Maße frei änderbar.", "Kopfhörer-Haken Schule Schule Schreibtisch Schule"], ["alles-325", "Kabelclip Schule", "Schule", "Schreibtisch Schule", "kabelclip", {"durchmesser": 12, "breite": 15, "band": 2.4}, "Preset für Schule · Schreibtisch Schule; Maße frei änderbar.", "Kabelclip Schule Schule Schreibtisch Schule"], ["alles-326", "Karteikartenbox Schule", "Schule", "Ordnung Schule", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Schule · Ordnung Schule; Maße frei änderbar.", "Karteikartenbox Schule Schule Ordnung Schule"], ["alles-327", "Kleinteilebox Schule", "Schule", "Ordnung Schule", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Schule · Ordnung Schule; Maße frei änderbar.", "Kleinteilebox Schule Schule Ordnung Schule"], ["alles-328", "Etikett Schule", "Schule", "Ordnung Schule", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "ETIKETT SCHULE"}, "Preset für Schule · Ordnung Schule; Maße frei änderbar.", "Etikett Schule Schule Ordnung Schule"], ["alles-329", "Namensschild Schule", "Schule", "Ordnung Schule", "schild", {"text": "NAMENSSCHILD SCHUL"}, "Preset für Schule · Ordnung Schule; Maße frei änderbar.", "Namensschild Schule Schule Ordnung Schule"], ["alles-330", "Deckel Schulbox", "Schule", "Ordnung Schule", "deckel", {"laenge": 70, "breite": 50}, "Preset für Schule · Ordnung Schule; Maße frei änderbar.", "Deckel Schulbox Schule Ordnung Schule"], ["alles-331", "Baukasten Quader Schule", "Schule", "Basteln & Lernen", "baukasten", {"form": "zylinder", "breite": 52, "hoehe": 58}, "Preset für Schule · Basteln & Lernen; Maße frei änderbar.", "Baukasten Quader Schule Schule Basteln & Lernen"], ["alles-332", "Zahnrad Schule", "Schule", "Basteln & Lernen", "zahnrad", {}, "Preset für Schule · Basteln & Lernen; Maße frei änderbar.", "Zahnrad Schule Schule Basteln & Lernen"], ["alles-333", "Messlöffel Schule", "Schule", "Basteln & Lernen", "messloeffel", {}, "Preset für Schule · Basteln & Lernen; Maße frei änderbar.", "Messlöffel Schule Schule Basteln & Lernen"], ["alles-334", "Trichter Schule", "Schule", "Basteln & Lernen", "trichter", {}, "Preset für Schule · Basteln & Lernen; Maße frei änderbar.", "Trichter Schule Schule Basteln & Lernen"], ["alles-335", "Rasterplatte Schule", "Schule", "Basteln & Lernen", "platte", {}, "Preset für Schule · Basteln & Lernen; Maße frei änderbar.", "Rasterplatte Schule Schule Basteln & Lernen"], ["alles-336", "Rucksackhaken Schule", "Schule", "Wand Schule", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Schule · Wand Schule; Maße frei änderbar.", "Rucksackhaken Schule Schule Wand Schule"], ["alles-337", "Jackenleiste Schule", "Schule", "Wand Schule", "garderobe", {"breite": 210, "anzahl": 5, "rand": 26, "loecher": 6}, "Preset für Schule · Wand Schule; Maße frei änderbar.", "Jackenleiste Schule Schule Wand Schule"], ["alles-338", "Bilderhaken Schule", "Schule", "Wand Schule", "s-haken", {}, "Preset für Schule · Wand Schule; Maße frei änderbar.", "Bilderhaken Schule Schule Wand Schule"], ["alles-339", "Türschild Schule", "Schule", "Wand Schule", "schild", {"laenge": 84, "breite": 34, "text": "TÜRSCHILD SCHULE"}, "Preset für Schule · Wand Schule; Maße frei änderbar.", "Türschild Schule Schule Wand Schule"], ["alles-340", "Regalwinkel Schule", "Schule", "Wand Schule", "winkel", {"schenkelA": 68, "schenkelB": 68, "breite": 38, "dicke": 4}, "Preset für Schule · Wand Schule; Maße frei änderbar.", "Regalwinkel Schule Schule Wand Schule"], ["alles-341", "Lagerbox klein", "Lager/Ordnung", "Boxen", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Lager/Ordnung · Boxen; Maße frei änderbar.", "Lagerbox klein Lager/Ordnung Boxen"], ["alles-342", "Lagerbox mittel", "Lager/Ordnung", "Boxen", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Lager/Ordnung · Boxen; Maße frei änderbar.", "Lagerbox mittel Lager/Ordnung Boxen"], ["alles-343", "Lagerbox groß", "Lager/Ordnung", "Boxen", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Lager/Ordnung · Boxen; Maße frei änderbar.", "Lagerbox groß Lager/Ordnung Boxen"], ["alles-344", "Sortierbox Lager", "Lager/Ordnung", "Boxen", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Lager/Ordnung · Boxen; Maße frei änderbar.", "Sortierbox Lager Lager/Ordnung Boxen"], ["alles-345", "Stapelbox Lager", "Lager/Ordnung", "Boxen", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Lager/Ordnung · Boxen; Maße frei änderbar.", "Stapelbox Lager Lager/Ordnung Boxen"], ["alles-346", "Regal-Etikett", "Lager/Ordnung", "Regal", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "REGAL-ETIKETT"}, "Preset für Lager/Ordnung · Regal; Maße frei änderbar.", "Regal-Etikett Lager/Ordnung Regal"], ["alles-347", "Regalwinkel Lager", "Lager/Ordnung", "Regal", "winkel", {}, "Preset für Lager/Ordnung · Regal; Maße frei änderbar.", "Regalwinkel Lager Lager/Ordnung Regal"], ["alles-348", "Montageplatte Lager", "Lager/Ordnung", "Regal", "platte", {"laenge": 80, "breite": 50, "anzahlX": 2, "anzahlY": 2}, "Preset für Lager/Ordnung · Regal; Maße frei änderbar.", "Montageplatte Lager Lager/Ordnung Regal"], ["alles-349", "Haken Regal", "Lager/Ordnung", "Regal", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Lager/Ordnung · Regal; Maße frei änderbar.", "Haken Regal Lager/Ordnung Regal"], ["alles-350", "Kabelkanal Lager", "Lager/Ordnung", "Regal", "kabelkanal", {}, "Preset für Lager/Ordnung · Regal; Maße frei änderbar.", "Kabelkanal Lager Lager/Ordnung Regal"], ["alles-351", "Schubladenbox Lager", "Lager/Ordnung", "Schublade", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Lager/Ordnung · Schublade; Maße frei änderbar.", "Schubladenbox Lager Lager/Ordnung Schublade"], ["alles-352", "Schubladen-Organizer Lager", "Lager/Ordnung", "Schublade", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Lager/Ordnung · Schublade; Maße frei änderbar.", "Schubladen-Organizer Lager Lager/Ordnung Schublade"], ["alles-353", "Griff Schublade Lager", "Lager/Ordnung", "Schublade", "griff", {}, "Preset für Lager/Ordnung · Schublade; Maße frei änderbar.", "Griff Schublade Lager Lager/Ordnung Schublade"], ["alles-354", "Deckel Schubladenbox", "Lager/Ordnung", "Schublade", "deckel", {"laenge": 70, "breite": 50}, "Preset für Lager/Ordnung · Schublade; Maße frei änderbar.", "Deckel Schubladenbox Lager/Ordnung Schublade"], ["alles-355", "Etikett Schublade", "Lager/Ordnung", "Schublade", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "ETIKETT SCHUBLADE"}, "Preset für Lager/Ordnung · Schublade; Maße frei änderbar.", "Etikett Schublade Lager/Ordnung Schublade"], ["alles-356", "Schraubenbox Lager", "Lager/Ordnung", "Kleinteile", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Lager/Ordnung · Kleinteile; Maße frei änderbar.", "Schraubenbox Lager Lager/Ordnung Kleinteile"], ["alles-357", "Mutternbox Lager", "Lager/Ordnung", "Kleinteile", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Lager/Ordnung · Kleinteile; Maße frei änderbar.", "Mutternbox Lager Lager/Ordnung Kleinteile"], ["alles-358", "Dübelbox Lager", "Lager/Ordnung", "Kleinteile", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Lager/Ordnung · Kleinteile; Maße frei änderbar.", "Dübelbox Lager Lager/Ordnung Kleinteile"], ["alles-359", "Bitbox Lager", "Lager/Ordnung", "Kleinteile", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Lager/Ordnung · Kleinteile; Maße frei änderbar.", "Bitbox Lager Lager/Ordnung Kleinteile"], ["alles-360", "Rasterbox Lager", "Lager/Ordnung", "Kleinteile", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Lager/Ordnung · Kleinteile; Maße frei änderbar.", "Rasterbox Lager Lager/Ordnung Kleinteile"], ["alles-361", "Ersatzknopf Reparatur", "Reparatur/Ersatzteile", "Knöpfe & Griffe", "knopf", {"durchmesser": 46, "hoehe": 22, "lochD": 8}, "Preset für Reparatur/Ersatzteile · Knöpfe & Griffe; Maße frei änderbar.", "Ersatzknopf Reparatur Reparatur/Ersatzteile Knöpfe & Griffe"], ["alles-362", "Drehknopf Reparatur", "Reparatur/Ersatzteile", "Knöpfe & Griffe", "knopf", {}, "Preset für Reparatur/Ersatzteile · Knöpfe & Griffe; Maße frei änderbar.", "Drehknopf Reparatur Reparatur/Ersatzteile Knöpfe & Griffe"], ["alles-363", "Ersatzgriff Reparatur", "Reparatur/Ersatzteile", "Knöpfe & Griffe", "griff", {"laenge": 88, "hoehe": 30, "breite": 22, "fuss": 22}, "Preset für Reparatur/Ersatzteile · Knöpfe & Griffe; Maße frei änderbar.", "Ersatzgriff Reparatur Reparatur/Ersatzteile Knöpfe & Griffe"], ["alles-364", "Bügelgriff Reparatur", "Reparatur/Ersatzteile", "Knöpfe & Griffe", "griff", {"laenge": 136, "hoehe": 38, "breite": 26, "dicke": 8, "fuss": 30}, "Preset für Reparatur/Ersatzteile · Knöpfe & Griffe; Maße frei änderbar.", "Bügelgriff Reparatur Reparatur/Ersatzteile Knöpfe & Griffe"], ["alles-365", "Knopf D-Achse Reparatur", "Reparatur/Ersatzteile", "Knöpfe & Griffe", "knopf", {}, "Preset für Reparatur/Ersatzteile · Knöpfe & Griffe; Maße frei änderbar.", "Knopf D-Achse Reparatur Reparatur/Ersatzteile Knöpfe & Griffe"], ["alles-366", "Ersatzdeckel Reparatur", "Reparatur/Ersatzteile", "Deckel & Kappen", "deckel", {"laenge": 70, "breite": 50}, "Preset für Reparatur/Ersatzteile · Deckel & Kappen; Maße frei änderbar.", "Ersatzdeckel Reparatur Reparatur/Ersatzteile Deckel & Kappen"], ["alles-367", "Abdeckkappe Reparatur", "Reparatur/Ersatzteile", "Deckel & Kappen", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Reparatur/Ersatzteile · Deckel & Kappen; Maße frei änderbar.", "Abdeckkappe Reparatur Reparatur/Ersatzteile Deckel & Kappen"], ["alles-368", "Endkappe Reparatur", "Reparatur/Ersatzteile", "Deckel & Kappen", "kappe", {}, "Preset für Reparatur/Ersatzteile · Deckel & Kappen; Maße frei änderbar.", "Endkappe Reparatur Reparatur/Ersatzteile Deckel & Kappen"], ["alles-369", "Rohrkappe Reparatur", "Reparatur/Ersatzteile", "Deckel & Kappen", "kappe", {"innen": 22, "hoehe": 18}, "Preset für Reparatur/Ersatzteile · Deckel & Kappen; Maße frei änderbar.", "Rohrkappe Reparatur Reparatur/Ersatzteile Deckel & Kappen"], ["alles-370", "Ventilkappe Reparatur", "Reparatur/Ersatzteile", "Deckel & Kappen", "kappe", {"innen": 44, "hoehe": 28, "wand": 2.8}, "Preset für Reparatur/Ersatzteile · Deckel & Kappen; Maße frei änderbar.", "Ventilkappe Reparatur Reparatur/Ersatzteile Deckel & Kappen"], ["alles-371", "Ersatzzahnrad Reparatur", "Reparatur/Ersatzteile", "Mechanik", "zahnrad", {}, "Preset für Reparatur/Ersatzteile · Mechanik; Maße frei änderbar.", "Ersatzzahnrad Reparatur Reparatur/Ersatzteile Mechanik"], ["alles-372", "Ersatzscharnier Reparatur", "Reparatur/Ersatzteile", "Mechanik", "scharnier", {}, "Preset für Reparatur/Ersatzteile · Mechanik; Maße frei änderbar.", "Ersatzscharnier Reparatur Reparatur/Ersatzteile Mechanik"], ["alles-373", "Schnappverschluss Reparatur", "Reparatur/Ersatzteile", "Mechanik", "schnapp", {}, "Preset für Reparatur/Ersatzteile · Mechanik; Maße frei änderbar.", "Schnappverschluss Reparatur Reparatur/Ersatzteile Mechanik"], ["alles-374", "Adapter Reparatur", "Reparatur/Ersatzteile", "Mechanik", "adapter", {}, "Preset für Reparatur/Ersatzteile · Mechanik; Maße frei änderbar.", "Adapter Reparatur Reparatur/Ersatzteile Mechanik"], ["alles-375", "Abstandshalter Reparatur", "Reparatur/Ersatzteile", "Mechanik", "spacer", {}, "Preset für Reparatur/Ersatzteile · Mechanik; Maße frei änderbar.", "Abstandshalter Reparatur Reparatur/Ersatzteile Mechanik"], ["alles-376", "Schraube Reparatur", "Reparatur/Ersatzteile", "Verbindung", "schraube", {}, "Preset für Reparatur/Ersatzteile · Verbindung; Maße frei änderbar.", "Schraube Reparatur Reparatur/Ersatzteile Verbindung"], ["alles-377", "Mutter Reparatur", "Reparatur/Ersatzteile", "Verbindung", "mutter", {}, "Preset für Reparatur/Ersatzteile · Verbindung; Maße frei änderbar.", "Mutter Reparatur Reparatur/Ersatzteile Verbindung"], ["alles-378", "Unterlegscheibe Reparatur", "Reparatur/Ersatzteile", "Verbindung", "scheibe", {}, "Preset für Reparatur/Ersatzteile · Verbindung; Maße frei änderbar.", "Unterlegscheibe Reparatur Reparatur/Ersatzteile Verbindung"], ["alles-379", "Gewindeeinsatz Reparatur", "Reparatur/Ersatzteile", "Verbindung", "einsatz", {}, "Preset für Reparatur/Ersatzteile · Verbindung; Maße frei änderbar.", "Gewindeeinsatz Reparatur Reparatur/Ersatzteile Verbindung"], ["alles-380", "Mutternfalle Reparatur", "Reparatur/Ersatzteile", "Verbindung", "mutternfalle", {}, "Preset für Reparatur/Ersatzteile · Verbindung; Maße frei änderbar.", "Mutternfalle Reparatur Reparatur/Ersatzteile Verbindung"], ["alles-381", "Vase Frühling", "Saison/Deko", "Frühling & Ostern", "vase", {"durchmesser": 72, "hoehe": 92}, "Preset für Saison/Deko · Frühling & Ostern; Maße frei änderbar.", "Vase Frühling Saison/Deko Frühling & Ostern"], ["alles-382", "Blumentopf Saison", "Saison/Deko", "Frühling & Ostern", "vase", {"durchmesser": 105, "hoehe": 130, "wand": 2.8}, "Preset für Saison/Deko · Frühling & Ostern; Maße frei änderbar.", "Blumentopf Saison Saison/Deko Frühling & Ostern"], ["alles-383", "Schild Frühling", "Saison/Deko", "Frühling & Ostern", "schild", {"text": "SCHILD FRÜHLING"}, "Preset für Saison/Deko · Frühling & Ostern; Maße frei änderbar.", "Schild Frühling Saison/Deko Frühling & Ostern"], ["alles-384", "Haken Deko Frühling", "Saison/Deko", "Frühling & Ostern", "s-haken", {"laenge": 78, "oeffnung": 24, "band": 5, "breite": 12}, "Preset für Saison/Deko · Frühling & Ostern; Maße frei änderbar.", "Haken Deko Frühling Saison/Deko Frühling & Ostern"], ["alles-385", "Box Deko Frühling", "Saison/Deko", "Frühling & Ostern", "box", {"laenge": 110, "breite": 75, "hoehe": 42, "wand": 2.2}, "Preset für Saison/Deko · Frühling & Ostern; Maße frei änderbar.", "Box Deko Frühling Saison/Deko Frühling & Ostern"], ["alles-386", "Untersetzer Sommer", "Saison/Deko", "Sommer & Gartenfest", "untersetzer", {}, "Preset für Saison/Deko · Sommer & Gartenfest; Maße frei änderbar.", "Untersetzer Sommer Saison/Deko Sommer & Gartenfest"], ["alles-387", "Schild Sommerfest", "Saison/Deko", "Sommer & Gartenfest", "schild", {"laenge": 84, "breite": 34, "text": "SCHILD SOMMERFEST"}, "Preset für Saison/Deko · Sommer & Gartenfest; Maße frei änderbar.", "Schild Sommerfest Saison/Deko Sommer & Gartenfest"], ["alles-388", "Karabiner Deko Sommer", "Saison/Deko", "Sommer & Gartenfest", "karabiner", {"laenge": 100, "breite": 58, "band": 8, "dicke": 11}, "Preset für Saison/Deko · Sommer & Gartenfest; Maße frei änderbar.", "Karabiner Deko Sommer Saison/Deko Sommer & Gartenfest"], ["alles-389", "Haken Lichterkette", "Saison/Deko", "Sommer & Gartenfest", "s-haken", {}, "Preset für Saison/Deko · Sommer & Gartenfest; Maße frei änderbar.", "Haken Lichterkette Saison/Deko Sommer & Gartenfest"], ["alles-390", "Kabelclip Lichterkette", "Saison/Deko", "Sommer & Gartenfest", "kabelclip", {"durchmesser": 6, "breite": 11}, "Preset für Saison/Deko · Sommer & Gartenfest; Maße frei änderbar.", "Kabelclip Lichterkette Saison/Deko Sommer & Gartenfest"], ["alles-391", "Schild Herbst", "Saison/Deko", "Herbst & Halloween", "schild", {"laenge": 140, "breite": 48, "dicke": 4, "text": "SCHILD HERBST"}, "Preset für Saison/Deko · Herbst & Halloween; Maße frei änderbar.", "Schild Herbst Saison/Deko Herbst & Halloween"], ["alles-392", "Vase Herbst", "Saison/Deko", "Herbst & Halloween", "vase", {}, "Preset für Saison/Deko · Herbst & Halloween; Maße frei änderbar.", "Vase Herbst Saison/Deko Herbst & Halloween"], ["alles-393", "Box Deko Herbst", "Saison/Deko", "Herbst & Halloween", "box", {"laenge": 70, "breite": 50, "hoehe": 28}, "Preset für Saison/Deko · Herbst & Halloween; Maße frei änderbar.", "Box Deko Herbst Saison/Deko Herbst & Halloween"], ["alles-394", "Haken Deko Herbst", "Saison/Deko", "Herbst & Halloween", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Saison/Deko · Herbst & Halloween; Maße frei änderbar.", "Haken Deko Herbst Saison/Deko Herbst & Halloween"], ["alles-395", "Baukasten Kugel Deko", "Saison/Deko", "Herbst & Halloween", "baukasten", {"form": "kugel", "breite": 55, "hoehe": 55}, "Preset für Saison/Deko · Herbst & Halloween; Maße frei änderbar.", "Baukasten Kugel Deko Saison/Deko Herbst & Halloween"], ["alles-396", "Schild Weihnachten", "Saison/Deko", "Winter & Weihnachten", "schild", {"laenge": 84, "breite": 34, "text": "SCHILD WEIHNACHTEN"}, "Preset für Saison/Deko · Winter & Weihnachten; Maße frei änderbar.", "Schild Weihnachten Saison/Deko Winter & Weihnachten"], ["alles-397", "Haken Weihnachtsdeko", "Saison/Deko", "Winter & Weihnachten", "s-haken", {"laenge": 118, "oeffnung": 38, "band": 7, "breite": 16}, "Preset für Saison/Deko · Winter & Weihnachten; Maße frei änderbar.", "Haken Weihnachtsdeko Saison/Deko Winter & Weihnachten"], ["alles-398", "Box Weihnachtsdeko", "Saison/Deko", "Winter & Weihnachten", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Saison/Deko · Winter & Weihnachten; Maße frei änderbar.", "Box Weihnachtsdeko Saison/Deko Winter & Weihnachten"], ["alles-399", "Untersetzer Winter", "Saison/Deko", "Winter & Weihnachten", "untersetzer", {"durchmesser": 78}, "Preset für Saison/Deko · Winter & Weihnachten; Maße frei änderbar.", "Untersetzer Winter Saison/Deko Winter & Weihnachten"], ["alles-400", "Baukasten Kegel Deko", "Saison/Deko", "Winter & Weihnachten", "baukasten", {"form": "kegel", "breite": 56, "hoehe": 68}, "Preset für Saison/Deko · Winter & Weihnachten; Maße frei änderbar.", "Baukasten Kegel Deko Saison/Deko Winter & Weihnachten"], ["alles-401", "Quader Grundform", "Grundformen/Baukasten", "Quader & Platten", "baukasten", {"form": "kegel", "breite": 56, "hoehe": 68}, "Preset für Grundformen/Baukasten · Quader & Platten; Maße frei änderbar.", "Quader Grundform Grundformen/Baukasten Quader & Platten"], ["alles-402", "Platte Grundform", "Grundformen/Baukasten", "Quader & Platten", "platte", {"laenge": 80, "breite": 50, "anzahlX": 2, "anzahlY": 2}, "Preset für Grundformen/Baukasten · Quader & Platten; Maße frei änderbar.", "Platte Grundform Grundformen/Baukasten Quader & Platten"], ["alles-403", "Winkel Grundform", "Grundformen/Baukasten", "Quader & Platten", "winkel", {"schenkelA": 68, "schenkelB": 68, "breite": 38, "dicke": 4}, "Preset für Grundformen/Baukasten · Quader & Platten; Maße frei änderbar.", "Winkel Grundform Grundformen/Baukasten Quader & Platten"], ["alles-404", "Box Grundform", "Grundformen/Baukasten", "Quader & Platten", "box", {"laenge": 90, "breite": 60, "hoehe": 32}, "Preset für Grundformen/Baukasten · Quader & Platten; Maße frei änderbar.", "Box Grundform Grundformen/Baukasten Quader & Platten"], ["alles-405", "Deckel Grundform", "Grundformen/Baukasten", "Quader & Platten", "deckel", {"laenge": 70, "breite": 50}, "Preset für Grundformen/Baukasten · Quader & Platten; Maße frei änderbar.", "Deckel Grundform Grundformen/Baukasten Quader & Platten"], ["alles-406", "Zylinder Grundform", "Grundformen/Baukasten", "Rundformen", "baukasten", {"form": "zylinder", "breite": 52, "hoehe": 58}, "Preset für Grundformen/Baukasten · Rundformen; Maße frei änderbar.", "Zylinder Grundform Grundformen/Baukasten Rundformen"], ["alles-407", "Kugel Grundform", "Grundformen/Baukasten", "Rundformen", "baukasten", {"form": "kugel", "breite": 55, "hoehe": 55}, "Preset für Grundformen/Baukasten · Rundformen; Maße frei änderbar.", "Kugel Grundform Grundformen/Baukasten Rundformen"], ["alles-408", "Kegel Grundform", "Grundformen/Baukasten", "Rundformen", "baukasten", {"form": "kegel", "breite": 56, "hoehe": 68}, "Preset für Grundformen/Baukasten · Rundformen; Maße frei änderbar.", "Kegel Grundform Grundformen/Baukasten Rundformen"], ["alles-409", "Ring Grundform", "Grundformen/Baukasten", "Rundformen", "baukasten", {"form": "torus", "breite": 70, "hoehe": 24}, "Preset für Grundformen/Baukasten · Rundformen; Maße frei änderbar.", "Ring Grundform Grundformen/Baukasten Rundformen"], ["alles-410", "Scheibe Grundform", "Grundformen/Baukasten", "Rundformen", "scheibe", {}, "Preset für Grundformen/Baukasten · Rundformen; Maße frei änderbar.", "Scheibe Grundform Grundformen/Baukasten Rundformen"], ["alles-411", "Schraube Grundform", "Grundformen/Baukasten", "Verbindung", "schraube", {}, "Preset für Grundformen/Baukasten · Verbindung; Maße frei änderbar.", "Schraube Grundform Grundformen/Baukasten Verbindung"], ["alles-412", "Mutter Grundform", "Grundformen/Baukasten", "Verbindung", "mutter", {}, "Preset für Grundformen/Baukasten · Verbindung; Maße frei änderbar.", "Mutter Grundform Grundformen/Baukasten Verbindung"], ["alles-413", "Dübel Grundform", "Grundformen/Baukasten", "Verbindung", "duebel", {}, "Preset für Grundformen/Baukasten · Verbindung; Maße frei änderbar.", "Dübel Grundform Grundformen/Baukasten Verbindung"], ["alles-414", "Abstandshalter Grundform", "Grundformen/Baukasten", "Verbindung", "spacer", {}, "Preset für Grundformen/Baukasten · Verbindung; Maße frei änderbar.", "Abstandshalter Grundform Grundformen/Baukasten Verbindung"], ["alles-415", "Adapter Grundform", "Grundformen/Baukasten", "Verbindung", "adapter", {}, "Preset für Grundformen/Baukasten · Verbindung; Maße frei änderbar.", "Adapter Grundform Grundformen/Baukasten Verbindung"], ["alles-416", "Text Grundform", "Grundformen/Baukasten", "Text & Schilder", "baukasten", {"form": "text", "breite": 52, "hoehe": 10, "text": "DRUCKWERK"}, "Preset für Grundformen/Baukasten · Text & Schilder; Maße frei änderbar.", "Text Grundform Grundformen/Baukasten Text & Schilder"], ["alles-417", "Schild Grundform", "Grundformen/Baukasten", "Text & Schilder", "schild", {"laenge": 84, "breite": 34, "text": "SCHILD GRUNDFORM"}, "Preset für Grundformen/Baukasten · Text & Schilder; Maße frei änderbar.", "Schild Grundform Grundformen/Baukasten Text & Schilder"], ["alles-418", "Code-Schild Grundform", "Grundformen/Baukasten", "Text & Schilder", "code-schild", {}, "Preset für Grundformen/Baukasten · Text & Schilder; Maße frei änderbar.", "Code-Schild Grundform Grundformen/Baukasten Text & Schilder"], ["alles-419", "Namensschild Grundform", "Grundformen/Baukasten", "Text & Schilder", "schild", {"text": "NAMENSSCHILD GRUND"}, "Preset für Grundformen/Baukasten · Text & Schilder; Maße frei änderbar.", "Namensschild Grundform Grundformen/Baukasten Text & Schilder"], ["alles-420", "Etikett Grundform", "Grundformen/Baukasten", "Text & Schilder", "schild", {"laenge": 84, "breite": 34, "text": "ETIKETT GRUNDFORM"}, "Preset für Grundformen/Baukasten · Text & Schilder; Maße frei änderbar.", "Etikett Grundform Grundformen/Baukasten Text & Schilder"], ["alles-421", "Wandhaken schmal", "Haken", "Wandhaken Auswahl", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Haken · Wandhaken Auswahl; Maße frei änderbar.", "Wandhaken schmal Haken Wandhaken Auswahl"], ["alles-422", "Wandhaken breit", "Haken", "Wandhaken Auswahl", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Haken · Wandhaken Auswahl; Maße frei änderbar.", "Wandhaken breit Haken Wandhaken Auswahl"], ["alles-423", "Wandhaken kurz", "Haken", "Wandhaken Auswahl", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Haken · Wandhaken Auswahl; Maße frei änderbar.", "Wandhaken kurz Haken Wandhaken Auswahl"], ["alles-424", "Wandhaken lang", "Haken", "Wandhaken Auswahl", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Haken · Wandhaken Auswahl; Maße frei änderbar.", "Wandhaken lang Haken Wandhaken Auswahl"], ["alles-425", "Wandhaken ohne Lippe", "Haken", "Wandhaken Auswahl", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Haken · Wandhaken Auswahl; Maße frei änderbar.", "Wandhaken ohne Lippe Haken Wandhaken Auswahl"], ["alles-426", "Doppelhaken Auswahl", "Haken", "Doppel & Garderobe", "doppelhaken", {"breite": 68, "hoehe": 64, "hakenLaenge": 38, "abstand": 36}, "Preset für Haken · Doppel & Garderobe; Maße frei änderbar.", "Doppelhaken Auswahl Haken Doppel & Garderobe"], ["alles-427", "Garderobe Auswahl", "Haken", "Doppel & Garderobe", "garderobe", {"breite": 210, "anzahl": 5, "rand": 26, "loecher": 6}, "Preset für Haken · Doppel & Garderobe; Maße frei änderbar.", "Garderobe Auswahl Haken Doppel & Garderobe"], ["alles-428", "Kopfhörer-Haken Auswahl", "Haken", "Doppel & Garderobe", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Haken · Doppel & Garderobe; Maße frei änderbar.", "Kopfhörer-Haken Auswahl Haken Doppel & Garderobe"], ["alles-429", "Handtuchhaken Auswahl", "Haken", "Doppel & Garderobe", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Haken · Doppel & Garderobe; Maße frei änderbar.", "Handtuchhaken Auswahl Haken Doppel & Garderobe"], ["alles-430", "Werkzeughaken Auswahl", "Haken", "Doppel & Garderobe", "haken", {"breite": 34, "hoehe": 82, "hakenLaenge": 54, "hakenBreite": 24, "spitze": 22}, "Preset für Haken · Doppel & Garderobe; Maße frei änderbar.", "Werkzeughaken Auswahl Haken Doppel & Garderobe"], ["alles-431", "S-Haken Auswahl", "Haken", "Einhängen", "s-haken", {}, "Preset für Haken · Einhängen; Maße frei änderbar.", "S-Haken Auswahl Haken Einhängen"], ["alles-432", "Karabiner Auswahl", "Haken", "Einhängen", "karabiner", {"laenge": 64, "breite": 40, "band": 6, "dicke": 9}, "Preset für Haken · Einhängen; Maße frei änderbar.", "Karabiner Auswahl Haken Einhängen"], ["alles-433", "Pin-Haken Auswahl", "Haken", "Einhängen", "duebel", {}, "Preset für Haken · Einhängen; Maße frei änderbar.", "Pin-Haken Auswahl Haken Einhängen"], ["alles-434", "Klebehaken Auswahl", "Haken", "Einhängen", "haken", {"breite": 46, "hoehe": 60, "hakenLaenge": 48, "hakenBreite": 25, "spitze": 14}, "Preset für Haken · Einhängen; Maße frei änderbar.", "Klebehaken Auswahl Haken Einhängen"], ["alles-435", "Peg-Haken Auswahl", "Haken", "Einhängen", "haken", {"breite": 26, "hoehe": 64, "hakenLaenge": 38, "hakenBreite": 20, "spitze": 16}, "Preset für Haken · Einhängen; Maße frei änderbar.", "Peg-Haken Auswahl Haken Einhängen"]];
 rows.forEach(function(r){GEN_CATALOG.push(genVar(r[0],r[1],r[2],r[3],r[4],r[5],r[6],r[7]));});
/* Noch mehr Modelle: 480 zusätzliche Varianten aus
   Alltagskategorien. Namen/Use-Cases sind eigene Presets,
   Maße werden je Variante sinnvoll variiert und bleiben
   änderbar. Keine fremden Modelle kopiert. */
(function () {
  var specs = [["Zuhause", "Eingang & Flur", "haken", {}, "Schlüsselhaken Eingang|Jackenhaken Flur|Taschenhaken Eingang|Hut-Haken Flur|Schal-Haken Eingang|Regenschirm-Haken Flur|Hundeleinen-Haken Eingang|Kinderjacken-Haken|Sporttaschen-Haken Flur|Einkaufstaschen-Haken"], ["Möbel & Wohnen", "Schubladen & Einsätze", "schubladenteiler", {}, "Besteck-Schubladenteiler|Wäsche-Schubladenteiler|Sockenteiler Schublade|Kosmetik-Schubladenteiler|Schreibtisch-Schubladenteiler|Werkzeug-Schubladenteiler|Kabel-Schubladenteiler|Spielzeug-Schubladenteiler|Nähzeug-Schubladenteiler|Batterie-Schubladenteiler"], ["Möbel & Wohnen", "Regale & Böden", "regalstift", {}, "Regalstift 3 mm|Regalstift 5 mm|Regalstift 6 mm|Regalstift breit|Bodenträger Küche|Bodenträger Schrank|Bodenträger Regalwand|Bodenträger Vitrine|Bodenträger Kinderregal|Bodenträger Werkstattregal"], ["Möbel & Wohnen", "Füße & Kappen", "tischbeinkappe", {}, "Stuhlbein-Kappe klein|Stuhlbein-Kappe standard|Tischbein-Kappe groß|Regalbein-Kappe|Hockerbein-Kappe|Werkbankbein-Kappe|Kinderstuhl-Kappe|Gartenstuhl-Kappe|Schrankfuß-Kappe|Bettbein-Kappe"], ["Möbel & Wohnen", "Bücher & Medien", "buchstuetze", {}, "Buchstütze klein|Buchstütze standard|Buchstütze groß|Kochbuch-Stütze|Comic-Stütze|Aktenordner-Stütze|Schallplatten-Stütze|Spielkarten-Stütze|Tablet-Buchstütze|Kinderbuch-Stütze"], ["Werkstatt", "Lochwand & Werkzeugwand", "pegboard-halter", {}, "Lochwand-Ablage klein|Lochwand-Ablage standard|Lochwand-Schraubenablage|Lochwand-Zangenablage|Lochwand-Messablage|Lochwand-Kleinteileablage|Lochwand-Bohrerablage|Lochwand-Pinselablage|Lochwand-Kabelablage|Lochwand-Werkzeugablage"], ["Werkstatt", "Bits, Bohrer & Sockets", "werkzeug-halter", {}, "Bohrerhalter klein|Bohrerhalter groß|Bit-Halter Werkbank|Innensechskant-Halter|Schraubendreher-Halter|Zangen-Halter Leiste|Feilen-Halter|Pinsel-Halter Werkstatt|Stecknuss-Halter|Fräser-Halter"], ["Werkstatt", "Messen, Schleifen & Jigs", "platte", {}, "Bohrschablone klein|Bohrschablone groß|Winkelanschlag Platte|Schleifklotz-Platte|Markierplatte Werkstatt|Abstandsplatte Montage|Montageplatte klein|Montageplatte groß|Prüfplatte Löcher|Schablone Schraublöcher"], ["Büro", "Schreibtisch-Ordnung", "stifthalter", {}, "Stifthalter klein|Stifthalter geteilt|Stifthalter groß|Pinselbecher Büro|Schere-Becher Büro|Marker-Becher|USB-Stick-Becher|Lineal-Becher|Kabel-Becher Schreibtisch|Notizstift-Becher"], ["Büro", "Kabel & Laden", "kabelaufwickler", {}, "Ladekabel-Aufwickler|USB-Kabel-Aufwickler|Kopfhörerkabel-Aufwickler|Mauskabel-Aufwickler|Netzteilkabel-Aufwickler|HDMI-Kabel-Aufwickler|Verlängerungskabel-Aufwickler klein|Druckerkabel-Aufwickler|Handy-Ladekabel-Rolle|Tablet-Kabel-Rolle"], ["Garage", "Wand, Regal & Ordnung", "pegboard-halter", {}, "Garagen-Lochwandablage|Garagen-Schraubenablage|Garagen-Ölflaschenablage|Garagen-Handschuhablage|Garagen-Taschenlampenablage|Garagen-Klebebandablage|Garagen-Schlüsselablage|Garagen-Putzmittelablage|Garagen-Werkzeugablage|Garagen-Kleinteileablage"], ["Garage", "Batterien & Kleinteile", "batteriehalter", {}, "AA-Batteriehalter|AAA-Batteriehalter|18650-Akkuhalter|9V-Batteriehalter|C-Batteriehalter|D-Batteriehalter|Knopfzellen-Boxhalter|Akkuhalter Werkbank|Batteriehalter Garage|Batteriehalter Schublade"], ["Auto", "Innenraum & Ordnung", "getraenkehalter", {}, "Auto-Becherhalter schmal|Auto-Becherhalter standard|Auto-Flaschenhalter|Auto-Dosenhalter|Kofferraum-Becherhalter|Camper-Becherhalter|Werkstatt-Becherhalter|Garten-Becherhalter|Büro-Becherhalter Wand|Kinderwagen-Becherhalter"], ["Auto", "Pflege, Winter & Wartung", "eiskratzer", {}, "Eiskratzer klein|Eiskratzer standard|Eiskratzer breit|Eiskratzer mit Loch|Scheibenkratzer Auto|Frostkratzer Garage|Eiskratzer Camping|Eiskratzer Fahrradschuppen|Eiskratzer Ersatz|Eiskratzer Geschenk"], ["Fahrrad", "Rahmen, Lenker & Flasche", "getraenkehalter", {}, "Fahrrad-Flaschenhalter|E-Bike-Flaschenhalter|Kinderfahrrad-Flaschenhalter|Lenker-Becherhalter|Rahmen-Dosenhalter|Fahrrad-Werkzeugbecher|Fahrrad-Lampenhalter Ring|Fahrrad-Schlosshalter Ring|Fahrrad-Taschenhalter Ring|Fahrrad-Pumpenhalter Ring"], ["Garten", "Pflanzen, Saat & Schilder", "pflanzenschild", {}, "Tomaten-Schild|Kräuter-Schild|Salat-Schild|Blumen-Schild|Saatgut-Schild|Gemüsebeet-Schild|Topfpflanzen-Schild|Balkonpflanzen-Schild|Gewächshaus-Schild|Kompost-Schild"], ["Garten", "Wasser, Schlauch & Bewässerung", "adapter", {}, "Gartenschlauch-Adapter klein|Gartenschlauch-Adapter groß|Regentonnen-Adapter|Bewässerungs-Adapter|Pumpen-Adapter Garten|Sprühflaschen-Adapter|Wasserhahn-Adapter|Teichschlauch-Adapter|Druckschlauch-Adapter|Gießkannen-Adapter"], ["Bad", "Dusche, Wanne & Ablage", "seifenhalter", {}, "Seifenhalter Dusche|Shampoo-Ablage Bad|Rasierer-Ablage Bad|Zahnbürsten-Ablage|Schwammhalter Bad|Badewannen-Ablage|Kinderbad-Ablage|Kosmetik-Ablage Bad|Handtuch-Ablage Bad|Duschgel-Ablage"], ["Küche", "Schubladen & Vorrat", "tablett", {}, "Besteck-Einsatz Küche|Gewürz-Einsatz Küche|Tee-Einsatz Küche|Kaffee-Einsatz Küche|Backzutaten-Einsatz|Snack-Einsatz Küche|Deckel-Einsatz Küche|Messer-Einsatz Küche|Vorrat-Einsatz klein|Vorrat-Einsatz groß"], ["Küche", "Gewürze, Flaschen & Servieren", "tablett", {}, "Gewürz-Tablett|Ölflaschen-Tablett|Frühstücks-Tablett klein|Servier-Tablett|Tee-Tablett|Kaffee-Tablett|Back-Tablett|Grill-Tablett|Snack-Tablett|Küchen-Sortiertablett"], ["Kinder", "Spielen, Bauen & Ordnung", "baukasten", {}, "Bauklotz Quader Kinder|Bauklotz Zylinder Kinder|Spielkugel Kinder|Spielkegel Kinder|Spielring Kinder|Zählklotz Kinder|Formenlernen Quader|Formenlernen Zylinder|Formenlernen Kugel|Formenlernen Kegel"], ["Tiere", "Futter, Wasser & Pflege", "messloeffel", {}, "Hundefutter-Messlöffel|Katzenfutter-Messlöffel|Vogelfutter-Messlöffel|Kleintier-Messlöffel|Aquarium-Messlöffel|Pferdefutter-Messlöffel klein|Tiermedikament-Messlöffel|Leckerli-Messlöffel|Futter-Messlöffel groß|Wasser-Messlöffel Tiere"], ["Elektronik", "Kabel, Laden & Akkus", "kabelaufwickler", {}, "Elektronik-Kabelrolle klein|Elektronik-Kabelrolle groß|Lötstation-Kabelrolle|Netzwerkkabel-Rolle|Audiokabel-Rolle|Videokabel-Rolle|Messleitung-Rolle|USB-C-Kabelrolle|Micro-USB-Kabelrolle|Lightning-Kabelrolle"], ["Elektronik", "Gehäuse, Platinen & Module", "box", {}, "Platinen-Box klein|Platinen-Box groß|Sensor-Box Elektronik|Modul-Box Elektronik|Akku-Box Elektronik|Kabel-Box Elektronik|Adapter-Box Elektronik|Messgerät-Box|Ersatzteil-Box Elektronik|Projekt-Box Elektronik"], ["Modellbau", "Werkbank & Kleinteile", "tablett", {}, "Modellbau-Sortiertablett|Schrauben-Tablett Modellbau|Farben-Tablett Modellbau|Pinsel-Tablett Modellbau|Teile-Tablett Modellbau|RC-Teile-Tablett|Eisenbahn-Teiletablett|Flugmodell-Teiletablett|Schiffsmodell-Teiletablett|Miniaturen-Tablett"], ["Camping", "Zelt, Plane & Outdoor-Küche", "s-haken", {}, "Zelt-S-Haken|Planen-S-Haken|Campingküchen-Haken|Laternen-S-Haken|Rucksack-S-Haken|Hängematten-S-Haken leicht|Wäscheleine-S-Haken Camping|Wasserbeutel-S-Haken|Kochgeschirr-S-Haken|Taschen-S-Haken Camping"], ["Sport", "Training & Ausrüstung", "griff", {}, "Trainingsgriff klein|Trainingsgriff standard|Widerstandsband-Griff|Klettergriff leicht|Gymnastik-Griff|Yoga-Griff Hilfe|Sporttaschen-Griff|Fahrrad-Trainingsgriff|Ruder-Griff Hilfe|Dehnband-Griff"], ["Schule", "Stifte, Papier & Basteln", "stifthalter", {}, "Schul-Stifthalter|Buntstift-Becher Schule|Filzstift-Becher Schule|Pinselbecher Schule|Schere-Becher Schule|Kleber-Becher Schule|Lineal-Becher Schule|Radiergummi-Becher|Bastel-Becher Schule|Lehrer-Schreibtischbecher"], ["Lager/Ordnung", "Boxen, Einsätze & Sortieren", "tablett", {}, "Sortiertablett klein|Sortiertablett standard|Sortiertablett groß|Schrauben-Sortiertablett|Muttern-Sortiertablett|Dübel-Sortiertablett|Kabelbinder-Tablett|Elektronik-Sortiertablett|Bastel-Sortiertablett|Werkstatt-Sortiertablett"], ["Reparatur/Ersatzteile", "Möbel & Haushalt Ersatz", "regalstift", {}, "Ersatz-Regalstift 3 mm|Ersatz-Regalstift 5 mm|Ersatz-Bodenträger Küche|Ersatz-Bodenträger Schrank|Ersatz-Regalhalter klein|Ersatz-Regalhalter groß|Ersatz-Vitrinenstift|Ersatz-Kinderregalstift|Ersatz-Werkstattregalstift|Ersatz-Bücherregalstift"], ["Saison/Deko", "Feste, Deko & Geschenke", "schild", {}, "Geburtstags-Schild|Hochzeits-Schild|Weihnachts-Schild|Oster-Schild|Halloween-Schild|Sommerfest-Schild|Gartenparty-Schild|Willkommen-Schild|Geschenk-Schild|Familien-Schild"], ["Reise", "Koffer, Taschen & Unterwegs", "karabiner", {}, "Reise-Karabiner klein|Reise-Karabiner standard|Koffer-Karabiner|Rucksack-Karabiner|Schlüssel-Karabiner Reise|Flaschen-Karabiner Reise|Taschen-Karabiner|Camping-Reise-Karabiner|Handgepäck-Karabiner|Sport-Reise-Karabiner"], ["Musik", "Instrumente & Zubehör", "haken", {}, "Gitarren-Haken leicht|Kopfhörer-Haken Musik|Kabel-Haken Musik|Mikrofon-Haken leicht|Notenheft-Haken|Stimmgerät-Haken|Plektrum-Haken|Instrumenten-Taschenhaken|Studio-Kabelhaken|Übungsraum-Haken"], ["Gesundheit & Hilfe", "Alltagshilfen & Griffhilfen", "griff", {}, "Griffhilfe klein|Griffhilfe standard|Griffhilfe breit|Tür-Griffhilfe|Schubladen-Griffhilfe|Taschen-Griffhilfe|Gehstock-Griffhilfe leicht|Rollator-Taschenhaken Griff|Bad-Griffhilfe leicht|Küchen-Griffhilfe"], ["Aquarium & Terrarium", "Wasser, Technik & Pflege", "adapter", {}, "Aquarium-Schlauchadapter|Filter-Adapter Aquarium|Pumpen-Adapter Aquarium|Terrarium-Schlauchadapter|Wasserwechsel-Adapter|Luftschlauch-Adapter|CO2-Schlauchadapter leicht|Becken-Adapter klein|Becken-Adapter groß|Technik-Adapter Aquarium"], ["Handwerk & Bau", "Baustelle & Montage", "winkel", {}, "Montagewinkel klein|Montagewinkel standard|Montagewinkel groß|Regalwinkel Bau|Rohrwinkel Montage|Kabelwinkel Bau|Plattenwinkel Montage|Eckwinkel Bau|Halterwinkel Baustelle|Verstärkungswinkel leicht"], ["Landwirtschaft & Hof", "Stall, Hof & Gartenarbeit", "haken", {}, "Stall-Haken leicht|Hof-Werkzeughaken|Futtereimer-Haken leicht|Gartenwerkzeug-Haken Hof|Schlauch-Haken Hof|Seil-Haken Hof|Eimer-Haken Hof|Handschuh-Haken Hof|Besen-Haken Hof|Schaufel-Haken Hof"], ["Boot & Wasser", "Boot, Steg & Wasser", "karabiner", {}, "Boot-Karabiner leicht|Steg-Karabiner leicht|Segel-Karabiner leicht|Angel-Karabiner|Wasserflaschen-Karabiner|Taschen-Karabiner Boot|Seil-Karabiner leicht|Rettungswesten-Karabiner leicht|Kajak-Karabiner leicht|SUP-Karabiner leicht"], ["Foto & Video", "Kamera, Licht & Studio", "winkel", {}, "Kamera-Winkel klein|Kamera-Winkel standard|Licht-Winkel Studio|Mikrofon-Winkel Foto|Stativ-Winkel leicht|Monitor-Winkel Foto|Akku-Winkel Studio|Kabel-Winkel Studio|Hintergrund-Winkel Foto|Requisiten-Winkel Foto"], ["Gaming", "Controller & Setup", "handy-stand", {}, "Controller-Ständer Gaming|Handy-Ständer Gaming|Tablet-Ständer Gaming|Headset-Ständer Gaming|Handheld-Ständer Gaming|Stream-Tablet-Ständer|Retro-Handheld-Ständer|Gaming-Fernbedienungs-Ständer|Tastatur-Ständer Gaming|Maus-Ständer Gaming"], ["Nähen & Basteln", "Nähen, Stoff & Basteln", "tablett", {}, "Nähzeug-Tablett|Knopf-Tablett Basteln|Garn-Tablett Nähen|Perlen-Tablett Basteln|Papier-Tablett Basteln|Stoffreste-Tablett|Schere-Tablett Basteln|Kleber-Tablett Basteln|Farben-Tablett Basteln|Werkzeug-Tablett Basteln"], ["Haushalt & Reinigung", "Besen, Wischen & Putzen", "rohrschelle", {}, "Besenhalter Rohrschelle|Wischmopp-Halter Schelle|Staubsaugerrohr-Schelle|Putzmittel-Rohrhalter|Gartenbesen-Schelle|Schrubber-Halter Schelle|Fensterwischer-Schelle|Kehrblech-Rohrhalter|Moppstiel-Schelle|Reinigungsgeräte-Schelle"], ["Heizung & Sanitär", "Rohre, Ventile & Montage", "rohrschelle", {}, "Heizungsrohr-Schelle klein|Heizungsrohr-Schelle standard|Wasserrohr-Schelle|Abflussrohr-Schelle leicht|Kupferrohr-Schelle|Kunststoffrohr-Schelle|Sanitär-Rohrhalter|Ventil-Rohrschelle|Rohrhalter Bad|Rohrhalter Keller"], ["Türen & Fenster", "Tür, Fenster & Sicherheit leicht", "tuerstopper", {}, "Türstopper klein|Türstopper standard|Türstopper groß|Fensterkeil|Balkontür-Stopper|Kinderzimmer-Türstopper|Büro-Türstopper|Werkstatt-Türstopper|Garagen-Türkeil|Gartenhaus-Türstopper"], ["3D-Druck & Filament", "Drucker-Zubehör & Filament", "filament-clip", {}, "Filament-Clip PLA|Filament-Clip PETG|Filament-Clip ABS|Filament-Clip TPU|Filament-Clip Spulenrand|Filament-Clip klein|Filament-Clip groß|Filament-Clip ACE|Filament-Clip AMS|Filament-Clip Ersatz"], ["Grundformen/Baukasten", "Verbindung, Adapter & Stopfen", "rohrstopfen", {}, "Rohrstopfen 15 mm|Rohrstopfen 20 mm|Rohrstopfen 25 mm|Rohrstopfen 32 mm|Rohrstopfen 40 mm|Rohrstopfen 50 mm|Rohrstopfen mit Kragen|Rohrstopfen leicht|Rohrstopfen stabil|Rohrstopfen Ersatz"], ["Haus", "Wand, Montage & Abdeckungen", "lochabdeckung", {}, "Lochabdeckung klein|Lochabdeckung standard|Lochabdeckung groß|Schrankloch-Abdeckung|Wandloch-Abdeckung|Kabel-Lochabdeckung|Möbel-Lochabdeckung|Tür-Lochabdeckung|Regal-Lochabdeckung|Ersatz-Lochabdeckung"], ["Werkstatt", "Clips & Schnellhalter", "werkzeugclip", {}, "Schraubendreher-Clip|Zangen-Clip Werkstatt|Rohr-Clip Werkstatt|Taschenlampen-Clip|Messschieber-Clip|Pinsel-Clip Werkstatt|Bohrer-Clip Werkstatt|Kabel-Clip Werkstatt groß|Werkzeuggriff-Clip|Gartengeräte-Clip"]];
  var factors = [0.78, 0.86, 0.94, 1, 1.08, 1.16, 1.25,
    0.9, 1.12, 1.32];
  var countKeys = { anzahl: 1, reihen: 1, faecherX: 1,
    faecherY: 1, loecher: 1, rippen: 1, teiler: 1,
    griffe: 1, zaehne: 1, module: 1 };
  function scaledParams(template, base, index) {
    var tpl = genTemplateById(template);
    var out = {};
    if (!tpl) return out;
    var f = factors[index % factors.length];
    tpl.params.forEach(function (field) {
      if (field.type) return;
      var v = base[field.key] !== undefined ? base[field.key]
        : field.def;
      if (countKeys[field.key]) {
        v = Math.max(field.min, Math.min(field.max,
          Math.round(v + (index % 3) - 1)));
      } else if (/wand|dicke|band|boden|flansch|staerke/
          .test(field.key)) {
        v = v * (0.92 + (index % 4) * 0.08);
      } else {
        v = v * f;
      }
      v = Math.max(field.min, Math.min(field.max, v));
      out[field.key] = Math.round(v * 10) / 10;
    });
    if (template === 'winkel' && out.loecher > 2) out.loecher = 2;
    return out;
  }
  var serial = 1;
  specs.forEach(function (spec) {
    var names = spec[4].split('|');
    names.forEach(function (name, index) {
      var benefit = 'Preset für ' + spec[0] + ' · ' + spec[1] +
        '; Maße frei änderbar.';
      if (/Auto|Fahrrad|Kinder|Tiere|Sport|Camping|Boot|Gesundheit/
          .test(spec[0])) {
        benefit += ' Nicht für sicherheitskritische Lasten.';
      }
      GEN_CATALOG.push(genVar(
        'mehr-' + serial++, name, spec[0], spec[1], spec[2],
        scaledParams(spec[2], spec[3] || {}, index), benefit,
        name + ' ' + spec[0] + ' ' + spec[1]));
    });
  });
})();

})();

/* Kalibrier-/Testmodelle auch in der Teile-Bibliothek. */
GEN_CATALOG.push(
 genVar('test-xyz-wuerfel','XYZ-Würfel 20 mm','Kalibrierung & Test','Würfel & Maß','test-xyz',{},'20×20×20 mm, Achsen und Maße prüfen','xyz cube kalibrierung'),
 genVar('test-boot-modell','Testboot (eigenes Modell)','Kalibrierung & Test','Testboot','test-boot',{},'60×31×48 mm, eigenes Modell statt Benchy','benchy boot'),
 genVar('test-temp-turm','Temperaturturm','Kalibrierung & Test','Temperatur & Fluss','test-temperaturturm',{},'6 Stufen, Temperatur je Stufe ändern','temperature tower'),
 genVar('test-retraction-tuerme','Retraction-Test','Kalibrierung & Test','Retraction & Stringing','test-retraction',{},'Zwei Türme, keine Fäden','retraction rueckzug'),
 genVar('test-bruecken-spannweiten','Brücken-Test','Kalibrierung & Test','Brücken & Überhang','test-bruecken',{},'Spannweiten 10/20/30/40 mm','bridge bruecke'),
 genVar('test-ueberhang-stufen','Überhang-Test','Kalibrierung & Test','Brücken & Überhang','test-ueberhang',{},'30/40/50/60/70 Grad ohne Stützen','overhang ueberhang'),
 genVar('test-toleranz-loecher','Toleranz-Test','Kalibrierung & Test','Toleranz & erste Schicht','test-toleranz',{},'Löcher 5,0–5,8 mm plus Stifte','toleranz passung'),
 genVar('test-erste-schicht-platte','Erste-Schicht-Test','Kalibrierung & Test','Toleranz & erste Schicht','test-erste-schicht',{},'60×60×0,6 mm Platte','first layer z-offset'),
 genVar('test-flow-wuerfel','Flow-Test','Kalibrierung & Test','Temperatur & Fluss','test-flow',{},'Offener Würfel, Wand messen','flow fluss'),
 genVar('test-pa-muster','Pressure-Advance-Test','Kalibrierung & Test','Temperatur & Fluss','test-pressure-advance',{},'Eckenmuster für Druckvorlauf','pressure advance pa'),
 genVar('test-stringing-spitzen','Stringing-Test','Kalibrierung & Test','Retraction & Stringing','test-stringing',{},'Vier Spitzen, Fäden prüfen','stringing faeden'),
 genVar('test-mass-block','Maßhaltigkeit','Kalibrierung & Test','Würfel & Maß','test-masshaltigkeit',{},'Stufen 5/10/15 mm, Loch Ø 10 mm','masshaltigkeit dimension')
);
/* Vorlagen-Kategorie = erste Katalog-Kategorie der Vorlage
   (alte Sammel-Kategorien ersetzt, Baukasten bleibt). */
GEN_TEMPLATES.forEach(function (tpl) {
  if (tpl.id === 'baukasten') { tpl.category = 'Baukasten'; return; }
  var first = GEN_CATALOG.filter(function (v) {
    return v.template === tpl.id;
  })[0];
  if (first) tpl.category = first.category;
});
function genCatalogById(id) {
  return GEN_CATALOG.filter(function (v) { return v.id === id; })[0] ||
    null;
}
function genCatalogSearch(query, category) {
  var q = String(query || '').trim().toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  return GEN_CATALOG.filter(function (v) {
    if (category && category !== 'Alle' &&
        v.category !== category) return false;
    if (!q) return true;
    var tpl = genTemplateById(v.template);
    var hay = (v.name + ' ' + v.category + ' ' + v.sub + ' ' +
      v.benefit + ' ' + v.keywords + ' ' +
      (tpl ? tpl.name + ' ' + tpl.keywords : '')).toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue').replace(/ß/g, 'ss');
    return q.split(/\s+/).every(function (w) {
      return hay.indexOf(w) >= 0;
    });
  });
}
function genCatalogCounts() {
  var counts = {};
  GEN_CATALOG.forEach(function (v) {
    counts[v.category] = (counts[v.category] || 0) + 1;
  });
  return counts;
}

function genTemplateById(id) {
  return GEN_TEMPLATES.filter(function (t) { return t.id === id; })[0] ||
    null;
}
function genDefaultParams(tpl) {
  var out = {};
  tpl.params.forEach(function (f) { out[f.key] = f.def; });
  return out;
}
function genCoerceParams(tpl, input) {
  var out = genDefaultParams(tpl);
  tpl.params.forEach(function (f) {
    if (!input || input[f.key] === undefined) return;
    if (f.type === 'text') {
      out[f.key] = String(input[f.key]).slice(0, 40);
    } else if (f.type === 'select') {
      var ok = f.options.some(function (o) {
        return String(o[0]) === String(input[f.key]);
      });
      if (ok) out[f.key] = input[f.key];
    } else {
      var v = parseFloat(String(input[f.key]).replace(',', '.'));
      if (isFinite(v)) out[f.key] = v;
    }
  });
  return out;
}

/* Erzeugt ein Teil: {ok, mesh, stats, size, volume, warnings,
   errors, name, holes, params, template, bed}.
   Ungültige Maße -> ok=false mit deutschen Meldungen. */
function generatePart(id, params, printerKey) {
  var tpl = genTemplateById(id);
  if (!tpl) {
    return { ok: false, errors: ['Vorlage nicht gefunden.'],
      warnings: [] };
  }
  var bed = GEN_BEDS[printerKey] || GEN_BEDS.s1;
  var p = genCoerceParams(tpl, params);
  var errors = [], warnings = [];
  tpl.params.forEach(function (f) {
    if (f.type === 'select' || f.type === 'text') return;
    var v = p[f.key];
    var allowZero = f.min === 0 || f.key === 'radius' ||
      f.key === 'spitze'; /* 0 = aus/keiner, z. B. Boss, Löcher */
    if (!isFinite(v) || v < 0 || (v === 0 && !allowZero)) {
      errors.push('„' + f.label + '“ bitte als Zahl über 0 ' +
        'eintragen (mm).');
    } else if (v > 500) {
      errors.push('„' + f.label + '“ ist mit ' + genFmt(v) +
        ' mm unrealistisch groß.');
    }
  });
  if (!errors.length) tpl.validate(p, errors, warnings);
  if (errors.length) {
    return { ok: false, errors: errors, warnings: warnings,
      params: p, template: tpl, bed: bed };
  }
  var built;
  try {
    built = tpl.build(p);
  } catch (e) {
    return { ok: false, errors: [e.message || String(e)],
      warnings: warnings, params: p, template: tpl, bed: bed };
  }
  var stats = genMeshStats(built.mesh);
  if (!(stats.volume > 0)) {
    return { ok: false, params: p, template: tpl, bed: bed,
      warnings: warnings,
      errors: ['Geometrie ist ungültig (Volumen ≤ 0). ' +
        'Bitte Maße prüfen.'] };
  }
  if (stats.size[0] > bed.w || stats.size[1] > bed.d) {
    var factor = Math.min(bed.w / stats.size[0],
      bed.d / stats.size[1]) * 0.98;
    var patch = {};
    (tpl.scaleKeys || []).forEach(function (k) {
      if (typeof p[k] === 'number') {
        patch[k] = Math.max(genRound05(p[k] * factor), 5);
      }
    });
    genWarn(warnings, 'bett-zu-gross',
      'Das Teil ist ' + genFmt(stats.size[0]) + ' × ' +
      genFmt(stats.size[1]) + ' mm groß, das Bett vom ' +
      bed.name + ' hat ' + bed.w + ' × ' + bed.d +
      ' mm. So passt es nicht drauf' +
      (tpl.id === 'box' ? ' (Box + Deckel nebeneinander)' : '') +
      '.',
      Object.keys(patch).length ? 'Auf Bettgröße verkleinern' : '',
      Object.keys(patch).length ? patch : null);
  }
  var manifold = genCheckManifold(built.mesh);
  if (!manifold.ok) {
    genWarn(warnings, 'nicht-manifold',
      'Achtung: Das Netz ist nicht geschlossen/sauber (' +
      manifold.openEdges + ' offene Kanten, ' +
      manifold.degenerateEdges + ' entartete Kanten). ' +
      'Bitte Maße ändern – so kann der Slicer Fehler melden.',
      '', null);
  }
  return { ok: true, mesh: built.mesh, stats: stats,
    manifold: manifold,
    size: stats.size, volume: stats.volume, warnings: warnings,
    errors: [], name: tpl.fileName(p), holes: built.holes || [],
    params: p, template: tpl, bed: bed };
}

/* ---------- STL-Ausgabe ---------- */
function genTriNormal(t) {
  var ux = t[1][0] - t[0][0], uy = t[1][1] - t[0][1],
    uz = t[1][2] - t[0][2];
  var vx = t[2][0] - t[0][0], vy = t[2][1] - t[0][1],
    vz = t[2][2] - t[0][2];
  var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz,
    nz = ux * vy - uy * vx;
  var len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}
function genStlBinary(mesh) {
  var n = mesh.tris.length;
  var buffer = new ArrayBuffer(84 + n * 50);
  var view = new DataView(buffer);
  view.setUint32(80, n, true);
  mesh.tris.forEach(function (t, i) {
    var base = 84 + i * 50;
    var normal = genTriNormal(t);
    for (var k = 0; k < 3; k++) {
      view.setFloat32(base + k * 4, normal[k], true);
    }
    t.forEach(function (pt, vi) {
      for (var a = 0; a < 3; a++) {
        view.setFloat32(base + 12 + (vi * 3 + a) * 4, pt[a], true);
      }
    });
    view.setUint16(base + 48, 0, true);
  });
  return buffer;
}
function genStlAscii(mesh, name) {
  var lines = ['solid ' + String(name || 'teil').replace(/\s+/g, '_')];
  mesh.tris.forEach(function (t) {
    var n = genTriNormal(t);
    lines.push(' facet normal ' + n.map(function (v) {
      return v.toFixed(6);
    }).join(' '));
    lines.push('  outer loop');
    t.forEach(function (pt) {
      lines.push('   vertex ' + pt.map(function (v) {
        return v.toFixed(5);
      }).join(' '));
    });
    lines.push('  endloop');
    lines.push(' endfacet');
  });
  lines.push('endsolid');
  return lines.join('\n') + '\n';
}
function genBufferToBase64(buffer) {
  var bytes = new Uint8Array(buffer);
  var out = '';
  for (var i = 0; i < bytes.length; i += 32768) {
    out += String.fromCharCode.apply(null,
      bytes.subarray(i, Math.min(i + 32768, bytes.length)));
  }
  if (typeof btoa !== 'undefined') return btoa(out);
  return Buffer.from(bytes).toString('base64');
}
function genSanitizeFileName(name) {
  var clean = String(name || 'Teil.stl')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss').replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  if (!/\.stl$/i.test(clean)) clean += '.stl';
  return clean.slice(0, 80);
}

/* ---------- Reine UI-Logik (testbar) ---------- */
function genSearchTemplates(query) {
  var q = String(query || '').trim().toLowerCase();
  if (!q) return GEN_TEMPLATES.slice();
  return GEN_TEMPLATES.filter(function (t) {
    var variantText = GEN_CATALOG.filter(function (v) {
      return v.template === t.id;
    }).map(function (v) {
      return v.name + ' ' + v.category + ' ' + v.sub + ' ' +
        v.keywords;
    }).join(' ');
    var hay = (t.name + ' ' + t.benefit + ' ' + t.keywords +
      ' ' + (t.category || '') + ' ' + variantText)
      .toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue').replace(/ß/g, 'ss');
    return q.split(/\s+/).every(function (word) {
      return hay.indexOf(word) >= 0;
    });
  });
}
function genToggleFavorite(favs, id) {
  var list = (favs || []).slice();
  var i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1); else list.push(id);
  return list;
}
function genPushRecent(recent, id, cap) {
  var list = (recent || []).filter(function (x) { return x !== id; });
  list.unshift(id);
  return list.slice(0, cap || 4);
}
function genApplyPreset(params, presetValues) {
  return Object.assign({}, params, presetValues || {});
}
function genAddOwnPreset(presets, name, values) {
  name = String(name || '').trim().slice(0, 40);
  if (!name) return { error: 'Bitte einen Namen für die ' +
    'Voreinstellung eintragen.' };
  var list = (presets || []).filter(function (x) {
    return x.name.toLowerCase() !== name.toLowerCase();
  });
  list.push({ name: name, values: Object.assign({}, values),
    own: true });
  return { presets: list.slice(-12) };
}
/* Druckbarkeit auf einen Blick: Bett, Wand, manifold. */
function genPrintability(result) {
  if (!result || !result.ok) {
    return { ok: false, bedOk: false, wallOk: false,
      manifoldOk: false, manifold: null };
  }
  var bedOk = result.size[0] <= result.bed.w &&
    result.size[1] <= result.bed.d;
  var wallOk = !(result.warnings || []).some(function (w) {
    return w.code === 'wand-duenn';
  });
  var manifold = genCheckManifold(result.mesh);
  return { ok: bedOk && wallOk && manifold.ok, bedOk: bedOk,
    wallOk: wallOk, manifoldOk: manifold.ok,
    manifold: manifold };
}
function genApplyWarningFix(params, warning) {
  if (!warning || !warning.patch) return Object.assign({}, params);
  return Object.assign({}, params, warning.patch);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GEN_BEDS: GEN_BEDS, GEN_TEMPLATES: GEN_TEMPLATES, GEN_CATEGORIES: GEN_CATEGORIES,
    genTemplateById: genTemplateById,
    genDefaultParams: genDefaultParams,
    genCoerceParams: genCoerceParams,
    generatePart: generatePart,
    genMeshStats: genMeshStats,
    genCheckManifold: genCheckManifold,
    genStlBinary: genStlBinary, genStlAscii: genStlAscii,
    genBufferToBase64: genBufferToBase64,
    genSanitizeFileName: genSanitizeFileName,
    genSearchTemplates: genSearchTemplates,
    genToggleFavorite: genToggleFavorite,
    genPushRecent: genPushRecent,
    genApplyPreset: genApplyPreset,
    genAddOwnPreset: genAddOwnPreset,
    genApplyWarningFix: genApplyWarningFix,
    genPrintability: genPrintability,
    GEN_CATALOG: GEN_CATALOG, genCatalogById: genCatalogById,
    genCatalogSearch: genCatalogSearch,
    genDefaultResult: genDefaultResult,
    genVariantResult: genVariantResult,
    genCatalogCounts: genCatalogCounts,
    genFmt: genFmt,
    genTriangulate: genTriangulate,
    genRoundedRectLoop: genRoundedRectLoop,
    genHoleLoop: genHoleLoop, genRectLoop: genRectLoop
  };
}

/* ---------- Oberfläche ----------
   Nutzt store/esc/app aus app.js und myFiles/myFolders/
   generateThumb aus library.js (erst zur Laufzeit, nicht beim
   Laden – generator.js wird vor app.js eingebunden). */
var genState = null;
var genListQuery = '';
var genListCategory = 'Alle';
var genListSub = 'Alle';
try {
  var __dwUi = JSON.parse(localStorage.getItem('druckwerk.uiState.v1') || '{}');
  if (__dwUi.generatorSearch) genListQuery = String(__dwUi.generatorSearch);
  if (__dwUi.generatorCategory) genListCategory = String(__dwUi.generatorCategory);
  if (__dwUi.generatorSub) genListSub = String(__dwUi.generatorSub);
} catch (e) {}
var genPendingParams = null;
var genThumbCache = {};

function genStoreGet(key, fallback) {
  try { return store.get(key, fallback); } catch (e) { return fallback; }
}
function genStoreSet(key, value) {
  try { store.set(key, value); } catch (e) { /* egal */ }
}
function genPrinterKey() {
  try {
    var key = sliceState().printer;
    return GEN_BEDS[key] ? key : 's1';
  } catch (e) { return 's1'; }
}
function genFavs() { return genStoreGet('generatorFavs', []); }
function genRecent() { return genStoreGet('generatorRecent', []); }
function genOwnPresets(id) {
  return (genStoreGet('generatorPresets', {}) || {})[id] || [];
}
function genSavedParams(id) {
  return (genStoreGet('generatorParams', {}) || {})[id] || null;
}
function genPersistParams(id, params) {
  var all = genStoreGet('generatorParams', {}) || {};
  all[id] = params;
  genStoreSet('generatorParams', all);
}

/* ---------- Speichern in der Bibliothek ----------
   Ehrlich zur Bridge: Android.savePlateModel schreibt die STL
   in den Import-Ordner, räumt aber plate_*.stl auf die neuesten
   3 auf (für die Druckplatte gedacht). Darum speichern wir die
   Generator-Parameter am Bibliothekseintrag mit und erzeugen
   die Datei bei Bedarf neu (ensureGeneratorFile) – das Teil
   geht nie verloren, ohne Java-Änderung. */
function genEnsureFolder() {
  var folders = myFolders();
  var found = folders.filter(function (f) {
    return f.name.toLowerCase() === 'generator';
  })[0];
  if (found) return found;
  var res = addFolderTo(folders, 'Generator', newId('folder'),
    Date.now());
  if (res.error) throw new Error(res.error);
  saveMyFolders(res.folders);
  return res.folder;
}
function genMaterialize(result, name) {
  if (typeof window === 'undefined' || !window.Android ||
      !Android.savePlateModel) {
    throw new Error('Speichern geht nur in der App auf dem ' +
      'Handy (hier fehlt die Android-Brücke). Teilen geht ' +
      'trotzdem.');
  }
  var saved = JSON.parse(Android.savePlateModel(
    genBufferToBase64(genStlBinary(result.mesh)), name) || '{}');
  if (saved.error || !saved.internalName) {
    throw new Error(saved.error ||
      'Datei konnte nicht gespeichert werden.');
  }
  return saved;
}
function saveGeneratorPart(id, params, name) {
  var result = generatePart(id, params, genPrinterKey());
  if (!result.ok) throw new Error(result.errors.join(' '));
  /* Druckbarkeit (Bett/Wand/geschlossen) muss bestehen,
     sonst kein STL/Slice – auch nicht über die Bibliothek. */
  if (!genPrintability(result).ok) {
    throw new Error('Druckbarkeit passt noch nicht: ' +
      'Bitte Bettgröße, Wandstärke und Maße prüfen. ' +
      'Speichern und Slicen sind blockiert, bis alles passt.');
  }
  var fileName = genSanitizeFileName(name || result.name);
  var folder = genEnsureFolder();
  var saved = genMaterialize(result, fileName);
  var files = myFiles();
  var existing = files.filter(function (f) {
    return f.folderId === folder.id && f.name === fileName;
  })[0];
  var file = {
    id: existing ? existing.id : newId('gen'),
    name: fileName, format: 'STL', size: saved.size,
    folderId: folder.id, internalName: saved.internalName,
    importedAt: Date.now(),
    generator: { template: id, params: result.params }
  };
  saveMyFiles(existing ?
    files.map(function (f) { return f.id === file.id ? file : f; }) :
    files.concat([file]));
  if (typeof generateThumb === 'function') {
    try { generateThumb(file); } catch (e) { /* egal */ }
  }
  return file;
}
/* Bibliothekseintrag öffnen/slicen: falls die plate_*.stl-Datei
   inzwischen aufgeräumt wurde, aus den Parametern neu erzeugen. */
function ensureGeneratorFile(file) {
  if (!file || !file.generator) return file;
  try {
    if (window.Android && Android.importedFileExists &&
        Android.importedFileExists(file.internalName)) {
      return file;
    }
  } catch (e) { /* neu erzeugen versuchen */ }
  try {
    var result = generatePart(file.generator.template,
      file.generator.params, genPrinterKey());
    if (!result.ok) return file;
    var saved = genMaterialize(result, file.name);
    var updated = Object.assign({}, file, {
      internalName: saved.internalName, size: saved.size });
    delete updated.missing;
    saveMyFiles(myFiles().map(function (f) {
      return f.id === file.id ? updated : f;
    }));
    return updated;
  } catch (e) { return file; }
}
if (typeof window !== 'undefined') {
  window.ensureGeneratorFile = ensureGeneratorFile;
  window.saveGeneratorPart = saveGeneratorPart;
}

/* ---------- Vorschau-Zeichnung (Canvas, drehbar) ---------- */
function genDrawPreview(canvas, result, view, bed) {
  if (!canvas || !canvas.getContext || !result || !result.ok) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var w = canvas.clientWidth || 320, h = canvas.clientHeight || 240;
  if (canvas.width !== Math.round(w * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  var darkBg = document.documentElement &&
    document.documentElement.dataset.theme === 'dunkel';
  var grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, darkBg ? '#16242e' : '#eef3ee');
  grad.addColorStop(1, darkBg ? '#08141c' : '#d9e2d8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  var stats = result.stats;
  var cx = (stats.min[0] + stats.max[0]) / 2;
  var cy = (stats.min[1] + stats.max[1]) / 2;
  /* Teil groß zeigen, Bett als Rahmen/Raster dahinter –
     nicht aufs ganze 250er Bett schrumpfen. */
  var radius = Math.max(stats.size[0], stats.size[1],
    stats.size[2] * 1.25, 30) / 2 || 1;
  var scale = Math.min(w, h) * 0.44 / radius * (view.zoom || 1);
  var cosY = Math.cos(view.yaw), sinY = Math.sin(view.yaw);
  var cosP = Math.cos(view.pitch), sinP = Math.sin(view.pitch);
  function project(x, y, z) {
    var px = x - cx, py = y - cy, pz = z - stats.min[2];
    var x1 = px * cosY - py * sinY;
    var y1 = px * sinY + py * cosY;
    var y2 = y1 * cosP - pz * sinP;
    var z2 = y1 * sinP + pz * cosP;
    return [w / 2 + x1 * scale, h / 2 - z2 * scale +
      stats.size[2] * scale * 0.18, y2];
  }
  var dark = document.documentElement &&
    document.documentElement.dataset.theme === 'dunkel';
  if (bed) {
    var corners = [
      [cx - bed.w / 2, cy - bed.d / 2, 0],
      [cx + bed.w / 2, cy - bed.d / 2, 0],
      [cx + bed.w / 2, cy + bed.d / 2, 0],
      [cx - bed.w / 2, cy + bed.d / 2, 0]
    ].map(function (pt) { return project(pt[0], pt[1], pt[2]); });
    ctx.beginPath();
    corners.forEach(function (pt, i) {
      if (i === 0) ctx.moveTo(pt[0], pt[1]);
      else ctx.lineTo(pt[0], pt[1]);
    });
    ctx.closePath();
    ctx.fillStyle = dark ? 'rgba(255,138,30,.07)' :
      'rgba(96,116,98,.12)';
    ctx.fill();
    ctx.strokeStyle = dark ? 'rgba(255,138,30,.75)' :
      'rgba(90,110,90,.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.strokeStyle = dark ? 'rgba(255,255,255,.14)' :
      'rgba(96,116,98,.25)';
    ctx.lineWidth = 1;
    var g;
    for (g = -Math.floor(bed.w / 100) * 50; g <= bed.w / 2; g += 50) {
      var a = project(cx + g, cy - bed.d / 2, 0);
      var b = project(cx + g, cy + bed.d / 2, 0);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    for (g = -Math.floor(bed.d / 100) * 50; g <= bed.d / 2; g += 50) {
      var c = project(cx - bed.w / 2, cy + g, 0);
      var d = project(cx + bed.w / 2, cy + g, 0);
      ctx.beginPath(); ctx.moveTo(c[0], c[1]);
      ctx.lineTo(d[0], d[1]); ctx.stroke();
    }
  }
  /* Weicher Schatten: Fußabdruck versetzt aufs Bett */
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath();
  [[stats.min[0], stats.min[1]], [stats.max[0], stats.min[1]],
   [stats.max[0], stats.max[1]], [stats.min[0], stats.max[1]]]
    .forEach(function (c, i) {
      var pt = project(c[0] + stats.size[2] * 0.16,
        c[1] + stats.size[2] * 0.10, stats.min[2]);
      if (i === 0) ctx.moveTo(pt[0], pt[1]);
      else ctx.lineTo(pt[0], pt[1]);
    });
  ctx.closePath(); ctx.fill(); ctx.restore();
  var base = dark ? [64, 175, 185] : [28, 112, 122];
  var polys = result.mesh.tris.map(function (t) {
    var pts = t.map(function (pt) {
      return project(pt[0], pt[1], pt[2]);
    });
    var n = genTriNormal(t);
    var nx = n[0] * cosY - n[1] * sinY;
    var ny = n[0] * sinY + n[1] * cosY;
    var nz = ny * sinP + n[2] * cosP;
    /* Gerichtetes Licht von oben links + schwaches
       Gegenlicht, keine Betrags-Aufhellung der Rückseiten */
    var light = Math.max(0, nx * -0.42 + ny * -0.30 + nz * 0.86);
    var rim = Math.max(0, nx * 0.55 + nz * 0.25) * 0.16;
    return { pts: pts,
      depth: (pts[0][2] + pts[1][2] + pts[2][2]) / 3,
      shade: Math.max(0.30, Math.min(1.28,
        0.34 + light * 0.82 + rim)) };
  });
  polys.sort(function (a, b) { return b.depth - a.depth; });
  polys.forEach(function (poly) {
    var s = poly.shade;
    ctx.beginPath();
    ctx.moveTo(poly.pts[0][0], poly.pts[0][1]);
    ctx.lineTo(poly.pts[1][0], poly.pts[1][1]);
    ctx.lineTo(poly.pts[2][0], poly.pts[2][1]);
    ctx.closePath();
    ctx.fillStyle = 'rgb(' +
      Math.min(255, Math.round(base[0] * s + 18)) + ',' +
      Math.min(255, Math.round(base[1] * s + 18)) + ',' +
      Math.min(255, Math.round(base[2] * s + 18)) + ')';
    ctx.fill();
    ctx.strokeStyle = dark ? 'rgba(0,0,0,.35)' :
      'rgba(20,50,55,.22)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  });
}

/* ---------- Vorlagen-Übersicht ---------- */
function genDefaultResult(tpl) {
  return genCachedResult('t:' + tpl.id, function () {
    return genDefaultResultInner(tpl);
  });
}
function genDefaultResultInner(tpl) {
  if (!genThumbCache[tpl.id]) {
    genThumbCache[tpl.id] = generatePart(tpl.id, {}, genPrinterKey());
  }
  return genThumbCache[tpl.id];
}
var genResultCache = new Map();
function genCachedResult(key, make) {
  if (genResultCache.has(key)) return genResultCache.get(key);
  var r = make();
  genResultCache.set(key, r);
  if (genResultCache.size > 80) {
    genResultCache.delete(genResultCache.keys().next().value);
  }
  return r;
}
function genVariantResult(vv) {
  return genCachedResult('v:' + vv.id, function () {
    return genVariantResultInner(vv);
  });
}
function genVariantResultInner(vv) {
  var key = 'var:' + vv.id;
  if (!genThumbCache[key]) {
    genThumbCache[key] = generatePart(vv.template,
      vv.params || {}, genPrinterKey());
  }
  return genThumbCache[key];
}
function genCardsHtml() {
  var favs = genFavs();
  var catalogMode = true; /* Bibliothek in allen Modi */
  if (!catalogMode || typeof genCatalogSearch !== 'function') {
    var list = genSearchTemplates(genListQuery)
      .filter(function (tpl) {
        if (genListCategory === 'Alle') {
          return !!genListQuery || tpl.id !== 'baukasten';
        }
        if (genListCategory === 'Favoriten') {
          return favs.indexOf(tpl.id) >= 0;
        }
        return tpl.category === genListCategory;
      });
    if (!list.length) {
      return '<div class="empty">Keine Vorlage gefunden. ' +
        'Versuch es z. B. mit „Box“, „Haken“ oder „Kabel“.</div>';
    }
    return '<div class="gen-cards">' + list.map(function (tpl) {
      var res = genDefaultResult(tpl);
      var size = res.ok ? res.size.map(genFmt).join(' × ') +
        ' mm' : '';
      var fav = favs.indexOf(tpl.id) >= 0;
      return '<article class="gen-card" data-gen-open="' + esc(tpl.id) +
        '" tabindex="0" role="button" aria-label="' +
        esc(tpl.name) + ' öffnen">' +
        '<canvas class="gen-thumb" data-gen-thumb="' + esc(tpl.id) +
        '" aria-hidden="true"></canvas>' +
        '<button type="button" class="gen-fav' +
        (fav ? ' fav' : '') + '" data-gen-fav="' + esc(tpl.id) +
        '" aria-pressed="' + fav + '">' + (fav ? '★' : '☆') +
        '</button>' +
        '<span class="gen-card-title">' +
        esc(tpl.icon + ' ' + tpl.name) + '</span>' +
        '<span class="gen-card-cat">' + esc(tpl.category) +
        '</span><span class="gen-card-benefit">' +
        esc(tpl.benefit) + '</span>' +
        '<span class="gen-card-meta">Standard: ' + esc(size) +
        '</span></article>';
    }).join('') + '</div>';
  }
  /* Normal+: Teile-Bibliothek mit Varianten + Unterordnern */
  var variants = genCatalogSearch(genListQuery,
    genListCategory === 'Favoriten' ? 'Alle' : genListCategory);
  if (genListSub !== 'Alle') variants = variants.filter(function(vv){return vv.sub===genListSub;});
  if (genListCategory === 'Favoriten') {
    variants = variants.filter(function (vv) {
      return favs.indexOf(vv.id) >= 0 ||
        favs.indexOf(vv.template) >= 0;
    });
  }
  if (!variants.length) {
    return '<div class="empty">Keine Variante gefunden. ' +
      'Anderes Wort versuchen, z. B. „Haken“, „Kopfhörer“ ' +
      'oder „Box“.</div>';
  }
  var shown = variants.slice(0, 36);
  var lastSub = null;
  var html = '';
  shown.forEach(function (vv) {
    if ((genListCategory !== 'Alle' || genListQuery) &&
        vv.sub !== lastSub) {
      html += '<h3 class="gen-sub">' + esc(vv.category) +
        ' · ' + esc(vv.sub) + '</h3>';
    }
    lastSub = vv.sub;
    var tpl = genTemplateById(vv.template);
    var res = genVariantResult(vv);
    var size = res.ok ? res.size.map(genFmt).join(' × ') +
      ' mm' : '';
    var fav = favs.indexOf(vv.id) >= 0;
    html += '<article class="gen-card" data-gen-variant="' +
      esc(vv.id) + '" tabindex="0" role="button" aria-label="' +
      esc(vv.name) + ' öffnen">' +
      '<canvas class="gen-thumb" data-gen-vthumb="' + esc(vv.id) +
      '" aria-hidden="true"></canvas>' +
      '<button type="button" class="gen-fav' +
      (fav ? ' fav' : '') + '" data-gen-fav="' + esc(vv.id) +
      '" aria-pressed="' + fav + '">' + (fav ? '★' : '☆') +
      '</button>' +
      '<span class="gen-card-title">' +
      esc((tpl ? tpl.icon : '◆') + ' ' + vv.name) + '</span>' +
      '<span class="gen-card-cat">' + esc(vv.category) +
      ' · ' + esc(vv.sub) + '</span>' +
      '<span class="gen-card-benefit">' + esc(vv.benefit || '') +
      '</span><span class="gen-card-meta">' + esc(size) +
      '</span></article>';
  });
  if (variants.length > shown.length) {
    html += '<p class="guide-note">' + variants.length +
      ' Varianten – erste ' + shown.length +
      ' gezeigt. Suche oder Kategorie eingrenzen.</p>';
  }
  return '<div class="gen-cards">' + html + '</div>';
}
function genDrawThumbs() {
  var canvases = Array.prototype.slice.call(
    app.querySelectorAll('[data-gen-thumb],[data-gen-vthumb]'));
  var i = 0;
  function chunk() {
    var end = Math.min(i + 3, canvases.length);
    for (; i < end; i++) {
      var canvas = canvases[i];
      if (!canvas.isConnected) continue;
      try {
        if (canvas.hasAttribute('data-gen-thumb')) {
          var tpl = genTemplateById(canvas.getAttribute('data-gen-thumb'));
          if (tpl) genDrawPreview(canvas, genDefaultResult(tpl),
            { yaw: -0.6, pitch: 0.55, zoom: 1.05 }, null);
        } else {
          var vv = genCatalogById(canvas.getAttribute('data-gen-vthumb'));
          if (vv) genDrawPreview(canvas, genVariantResult(vv),
            { yaw: -0.6, pitch: 0.55, zoom: 1.05 }, null);
        }
      } catch (e) { /* Vorschau optional, Bedienung bleibt frei */ }
    }
    if (i < canvases.length) {
      if (window.requestIdleCallback) requestIdleCallback(chunk, {timeout:120});
      else setTimeout(chunk, 16);
    }
  }
  if (window.requestAnimationFrame) requestAnimationFrame(chunk);
  else setTimeout(chunk, 0);
}
function genBindCards() {
  app.querySelectorAll('[data-gen-variant]').forEach(function (el) {
    el.addEventListener('click', function (ev) {
      if (ev.target && ev.target.getAttribute &&
          ev.target.getAttribute('data-gen-fav')) return;
      var vv = (typeof genCatalogById === 'function')
        ? genCatalogById(el.getAttribute('data-gen-variant'))
        : null;
      if (!vv) return;
      var tpl = genTemplateById(vv.template);
      genPendingParams = { id: vv.template,
        params: Object.assign({}, tpl ? genDefaultParams(tpl) : {},
          vv.params || {}) };
      genState = null;
      genStoreSet('generatorRecent',
        genPushRecent(genRecent(), vv.id, 6));
      location.hash = '#/generator/' + vv.template;
    });
  });
  app.querySelectorAll('[data-gen-open]').forEach(function (el) {
    el.addEventListener('click', function () {
      location.hash = '#/generator/' +
        el.getAttribute('data-gen-open');
    });
  });
  app.querySelectorAll('[data-gen-fav]').forEach(function (btn) {
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      genStoreSet('generatorFavs', genToggleFavorite(genFavs(),
        btn.getAttribute('data-gen-fav')));
      renderGenerator();
    });
  });
  genDrawThumbs();
}

/* Wichtigste Grundmodelle direkt gross, alle Kategorien
   klein und ausklappbar unten (des Nutzers Wunsch). */
var GEN_BASIC_MODELS = ['haken','werkzeug-halter','box','winkel',
  'knopf','griff','kabelclip','schild','handy-stand','deckel',
  'rohrschelle','regalstift'];
function genBasicCardsHtml() {
  var favs = genFavs();
  return '<div class="gen-basic-cards">' + GEN_BASIC_MODELS.map(function(id){
    var tpl = genTemplateById(id); if (!tpl) return '';
    var res = genDefaultResult(tpl);
    var size = res.ok ? res.size.map(genFmt).join(' × ') + ' mm' : '';
    var fav = favs.indexOf(tpl.id) >= 0;
    return '<article class="gen-card gen-basic-card" data-gen-open="' + esc(tpl.id) +
      '" tabindex="0" role="button" aria-label="' + esc(tpl.name) + ' öffnen">' +
      '<canvas class="gen-thumb gen-basic-thumb" data-gen-thumb="' + esc(tpl.id) +
      '" aria-hidden="true"></canvas>' +
      '<button type="button" class="gen-fav' + (fav ? ' fav' : '') +
      '" data-gen-fav="' + esc(tpl.id) + '" aria-pressed="' + fav + '">' +
      (fav ? '★' : '☆') + '</button>' +
      '<span class="gen-card-title">' + esc(tpl.icon + ' ' + tpl.name) + '</span>' +
      '<span class="gen-card-benefit">' + esc(tpl.benefit || '') + '</span>' +
      '<span class="gen-card-meta">Grundmodell · Standard: ' + esc(size) +
      '</span></article>';
  }).join('') + '</div>';
}
function genCategoriesFoldHtml(counts) {
  var cats = GEN_CATEGORIES.slice(1);
  var open = genListCategory !== 'Alle' && genListCategory !== 'Favoriten';
  return '<details class="gen-cat-fold"' + (open ? ' open' : '') + '>' +
    '<summary><span>Alle Kategorien</span><small>' + cats.length +
    ' Kategorien · ' + GEN_CATALOG.length + ' Varianten · antippen zum Ausklappen</small></summary>' +
    '<div class="gen-cat-list">' + cats.map(function(cat){
      var subs = Array.from(new Set(GEN_CATALOG.filter(function(vv){
        return vv.category === cat; }).map(function(vv){ return vv.sub; })));
      return '<details class="gen-cat-small"' +
        (genListCategory === cat ? ' open' : '') + '><summary><span>' +
        esc(cat) + '</span><small>' + (counts[cat] || 0) + ' Varianten · ' +
        subs.length + ' Unterordner</small></summary>' +
        '<div class="gen-cat-subs">' +
        '<button type="button" class="gen-chip gen-chip-small' +
        (genListCategory === cat && genListSub === 'Alle' ? ' active' : '') +
        '" data-gen-cat="' + esc(cat) + '" data-gen-sub="Alle">Alle in ' +
        esc(cat) + '</button>' + subs.map(function(sub){
          return '<button type="button" class="gen-chip gen-chip-small' +
            (genListCategory === cat && genListSub === sub ? ' active' : '') +
            '" data-gen-cat="' + esc(cat) + '" data-gen-sub="' + esc(sub) +
            '">' + esc(sub) + '</button>';
        }).join('') + '</div></details>';
    }).join('') + '</div></details>';
}
function genMainHtml() {
  var filtered = !!genListQuery || genListCategory !== 'Alle' ||
    genListSub !== 'Alle';
  if (!filtered) {
    return '<h2 class="guide-title">Wichtigste Grundmodelle</h2>' +
      '<p class="guide-note">Direkt antippen, Maße einstellen, fertig. ' +
      'Alle weiteren Modelle stehen unten bei „Alle Kategorien“.</p>' +
      genBasicCardsHtml();
  }
  var label = genListCategory === 'Favoriten' ? '★ Favoriten' :
    genListCategory !== 'Alle' ? genListCategory +
      (genListSub !== 'Alle' ? ' · ' + genListSub : '') :
      'Suche: „' + genListQuery + '“';
  return '<div class="gen-result-head"><h2 class="guide-title">' + esc(label) +
    '</h2><button type="button" class="gen-chip" data-gen-clear="1">' +
    '× Filter löschen</button></div>' + genCardsHtml();
}
function renderGenerator() {
  var recent = genRecent().map(function (id) {
    var vv = (typeof genCatalogById === 'function')
      ? genCatalogById(id) : null;
    if (vv) return { id: vv.template, icon: '◆',
      name: vv.name, variant: vv.id };
    return genTemplateById(id);
  }).filter(Boolean);
  var counts = (typeof genCatalogCounts === 'function')
    ? genCatalogCounts() : {};
  var catalogTotal = (typeof GEN_CATALOG !== 'undefined')
    ? GEN_CATALOG.length : 0;
  var maximal = typeof modeAtLeastHere === 'function' &&
    modeAtLeastHere('maximal');
  var saved = [];
  try {
    saved = myFiles().filter(function (f) { return f.generator; });
  } catch (e) { saved = []; }
  var steps = typeof guidedStepsHtml === 'function'
    ? guidedStepsHtml(['Grundmodell', 'Maße',
        'Speichern / Slicen'], 1, 'Schritte im Teile-Generator') : '';
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Teile-Generator</div>' +
    '<h1>Teile-Generator</h1>' +
     '<div class="sub">Wichtigste Grundmodelle direkt antippen, Maße mit dem Schieberegler einstellen, fertig. Alle Kategorien stehen klein unten zum Ausklappen. Offline, kein Konto.</div></header>' +
    steps +
    (typeof xyzTestCardHtml === 'function'
      ? xyzTestCardHtml('generator') : '') +
    '<section class="guide-section"><h2 class="guide-title">' +
    '<span class="guide-num">1</span> Suchen oder Grundmodell wählen</h2>' +
    '<input class="search" id="gen-search" type="search" ' +
    'placeholder="Teil suchen, z. B. Test, XYZ, Box oder Haken …" value="' +
    esc(genListQuery) + '" autocomplete="off">' +
    '<div class="gen-cats" role="group" aria-label="Schnellwahl">' +
    '<button type="button" class="gen-chip' +
    (genListCategory === 'Alle' && !genListQuery ? ' active' : '') +
    '" data-gen-clear="1">Grundmodelle</button>' +
    '<button type="button" class="gen-chip' +
    (genListCategory === 'Favoriten' ? ' active' : '') +
    '" data-gen-cat="Favoriten" aria-pressed="' +
    (genListCategory === 'Favoriten') + '">★ Favoriten</button></div>' +
    (recent.length && !genListQuery ?
      '<p class="guide-note">Zuletzt benutzt: ' +
      recent.map(function (tpl) {
        return '<button type="button" class="gen-chip" ' +
          (tpl.variant
            ? 'data-gen-variant="' + tpl.variant + '"'
            : 'data-gen-open="' + esc(tpl.id) + '"') + '>' +
          esc(tpl.icon + ' ' + tpl.name) + '</button>';
      }).join(' ') + '</p>' : '') + '</section>' +
    '<section class="guide-section">' +
    '<p class="guide-note">' + GEN_TEMPLATES.length +
    ' Vorlagen, ' + catalogTotal + ' Varianten in ' +
    Object.keys(counts).length + ' Kategorien mit Unterordnern.</p>' +
    '<div id="gen-cards">' + genMainHtml() + '</div>' +
    genCategoriesFoldHtml(counts) + '</section>' +
    (maximal
      ? '<section class="guide-section"><h2 class="guide-title">' +
        '<span class="guide-num">＋</span> Freier Baukasten</h2>' +
        '<p class="guide-note">Nur wenn keine Vorlage passt: ' +
        'Grundform wählen und selbst zusammenbauen.</p>' +
        '<button type="button" class="gen-kit-card" ' +
        'data-gen-open="baukasten"><span class="easy-way-icon">' +
        '🧩</span><span class="easy-way-body">' +
        '<span class="easy-way-title">Freier Baukasten</span>' +
        '<span class="easy-way-sub">Quader, Zylinder, Kugel, ' +
        'Text und Löcher selbst bauen</span></span>' +
        '<span class="easy-way-arrow">›</span></button></section>'
      : '<p class="guide-note">Freier Baukasten und ' +
        'Freiform gibt es im Maximal-Modus ' +
        '(Einstellungen → Modus).</p>') +
    (saved.length ?
      '<section class="guide-section"><h2 class="guide-title">' +
      'Gespeicherte Teile</h2>' +
      saved.map(function (f) {
        var tpl = genTemplateById(f.generator.template);
        return '<article class="card gen-saved">' +
          '<span class="body"><span class="title">' +
          esc(f.name) + '</span>' +
          '<span class="meta">' +
          esc(tpl ? tpl.name : f.generator.template) + ' · ' +
          fmtSize(f.size) + '</span></span>' +
          '<span class="gen-saved-actions">' +
          '<button type="button" class="btn small" ' +
          'data-gen-reopen="' + esc(f.id) + '">Maße ändern</button>' +
          '<button type="button" class="btn small" ' +
          'data-gen-library="' + esc(f.id) + '">Bibliothek</button>' +
          '</span></article>';
      }).join('') + '</section>' : '') +
    '<p class="local-note">Alle Teile einteilig, flach auf dem ' +
    'Bett, kein Brim nötig · PETG-tauglich · Maße in mm</p>';
  var search = document.getElementById('gen-search');
  var searchTimer = null;
  search.addEventListener('input', function () {
    genListQuery = search.value;
    /* Kurz warten: 30 Karten-Vorschauen neu zu zeichnen
       kostet auf schwachen Handys sonst jeden Tastenschlag. */
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      var box = document.getElementById('gen-cards');
      if (!box) return;
      box.innerHTML = genMainHtml();
      genBindCards();
    }, 140);
  });
  app.querySelectorAll('[data-gen-cat]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      genListCategory = btn.getAttribute('data-gen-cat');
      genListSub = btn.getAttribute('data-gen-sub') || 'Alle';
      renderGenerator();
      var box = document.getElementById('gen-cards');
      if (box) box.scrollIntoView({ block: 'start' });
    });
  });
  app.querySelectorAll('[data-gen-sub]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (btn.hasAttribute('data-gen-cat')) return;
      genListSub = btn.getAttribute('data-gen-sub');
      renderGenerator();
    });
  });
  app.querySelectorAll('[data-gen-reopen]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var file = myFileById(btn.getAttribute('data-gen-reopen'));
      if (!file || !file.generator) return;
      genPendingParams = { id: file.generator.template,
        params: Object.assign({}, file.generator.params),
        name: file.name };
      genState = null;
      var target = '#/generator/' + file.generator.template;
      if ((location.hash || '') === target) {
        renderGeneratorDetail(file.generator.template);
      } else {
        location.hash = target;
      }
    });
  });
  app.querySelectorAll('[data-gen-library]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      location.hash = '#/v/my/' + btn.getAttribute('data-gen-library');
    });
  });
  genBindCards();
  if (typeof bindTestPrintCards === 'function') {
    bindTestPrintCards(app);
  }
}
/* ---------- Vorlagen-Detail ---------- */
function genFieldHtml(field, value) {
  if (field.type === 'text') {
    return '<div class="gen-field"><label for="gen-t-' +
      field.key + '">' + esc(field.label) + '</label>' +
      '<input type="text" id="gen-t-' + field.key +
      '" data-gen-text="' + field.key + '" maxlength="40" ' +
      'value="' + esc(value) + '" autocomplete="off" ' +
      'aria-label="' + esc(field.label) + '">' +
      (field.hint ? '<div class="gen-hint">' + esc(field.hint) +
        '</div>' : '') + '</div>';
  }
  if (field.type === 'select') {
    return '<div class="gen-field"><label for="gen-f-' + field.key +
      '">' + esc(field.label) + '</label>' +
      '<select class="gen-select" id="gen-f-' + field.key +
      '" data-gen-select="' + field.key + '">' +
      field.options.map(function (o) {
        return '<option value="' + esc(o[0]) + '"' +
          (String(o[0]) === String(value) ? ' selected' : '') +
          '>' + esc(o[1]) + '</option>';
      }).join('') + '</select>' +
      (field.hint ? '<div class="gen-hint">' + esc(field.hint) +
        '</div>' : '') + '</div>';
  }
  var max = Math.max(field.max, value);
  return '<div class="gen-field">' +
    '<div class="gen-field-head"><label for="gen-n-' + field.key +
    '">' + esc(field.label) + '</label>' +
    '<span class="gen-value" id="gen-v-' + field.key + '">' +
    genFmt(value) + ' ' + field.unit + '</span></div>' +
    '<div class="gen-control">' +
    '<input type="range" class="big-range gen-range" ' +
    'data-gen-range="' + field.key + '" min="' + field.min +
    '" max="' + max + '" step="' + field.step + '" value="' +
    value + '" aria-label="' + esc(field.label) +
    ' (Schieberegler)">' +
    '<input type="number" class="gen-number" id="gen-n-' +
    field.key + '" data-gen-number="' + field.key + '" min="0" ' +
    'step="' + field.step + '" inputmode="decimal" value="' +
    value + '" aria-label="' + esc(field.label) +
    ' in Millimeter">' +
    '</div>' +
    (field.hint ? '<div class="gen-hint">' + esc(field.hint) +
      '</div>' : '') + '</div>';
}
function genWarningsHtml(result, printOk) {
  var html = '';
  if (result.ok && printOk === false) {
    html += '<div class="gen-error" role="alert">⚠ ' +
      'Druckbarkeit passt noch nicht (Bett, Wand oder ' +
      'geschlossen). Speichern, Slicen, Platte und Teilen ' +
      'sind blockiert, bis alles passt – Maße ändern ' +
      'oder Vorschlag antippen.</div>';
  }
  if (result.errors && result.errors.length) {
    html += result.errors.map(function (msg) {
      return '<div class="gen-error" role="alert">⚠ ' +
        esc(msg) + ' Speichern ist so blockiert.</div>';
    }).join('');
  }
  (result.warnings || []).forEach(function (warn, i) {
    html += '<div class="gen-warn"><span>' + esc(warn.message) +
      '</span>' +
      (warn.patch && warn.fixLabel ?
        '<button type="button" class="btn small" ' +
        'data-gen-fix="' + i + '">' + esc(warn.fixLabel) +
        '</button>' : '') + '</div>';
  });
  return html;
}
function genPrintabilityText(result) {
  var key = genState.id + '|' + genState.printer + '|' +
    JSON.stringify(result.params);
  if (genState.printKey !== key) {
    genState.printKey = key;
    genState.printInfo = genPrintability(result);
  }
  var info = genState.printInfo;
  function mark(ok, label) {
    return (ok ? '✓ ' : '⚠ ') + label;
  }
  return esc(mark(info.bedOk, 'Bett') + ' · ' +
    mark(info.wallOk, 'Wand') + ' · ' +
    mark(info.manifoldOk, 'geschlossen und druckbar'));
}
var genRefreshFrame = 0;
function genRefreshDetailSoon() {
  if (genRefreshFrame) return;
  var raf = typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : function (fn) { return setTimeout(fn, 16); };
  genRefreshFrame = raf(function () {
    genRefreshFrame = 0;
    genRefreshDetail();
  });
}
function genRefreshDetail() {
  if (!genState) return;
  var tpl = genTemplateById(genState.id);
  var result = generatePart(genState.id, genState.params,
    genState.printer);
  genState.result = result;
  if (result.ok) genState.lastOk = result;
  var info = document.getElementById('gen-info');
  if (info && result.ok &&
      typeof isEasyMode === 'function' && isEasyMode()) {
    info.innerHTML =
      '<div class="row"><span class="k">Größe (B × T × H)</span>' +
      '<span class="v">' + result.size.map(function (v) {
        return genFmt(v);
      }).join(' × ') + ' mm</span></div>' +
      '<div class="row"><span class="k">Druckbarkeit</span>' +
      '<span class="v">' + genPrintabilityText(result) +
      '</span></div>';
  } else if (info && result.ok) {
    info.innerHTML =
      '<div class="row"><span class="k">Maße (B × T × H)</span>' +
      '<span class="v">' + result.size.map(function (v) {
        return genFmt(v);
      }).join(' × ') + ' mm</span></div>' +
      '<div class="row"><span class="k">Volumen</span>' +
      '<span class="v">' + genFmt(result.volume / 1000) +
      ' cm³</span></div>' +
      '<div class="row"><span class="k">Druckbett</span>' +
      '<span class="v">' + esc(result.bed.name) + ' · ' +
      result.bed.w + ' × ' + result.bed.d + ' mm</span></div>' +
      '<div class="row"><span class="k">Datei</span>' +
      '<span class="v">' + esc(result.name) + '</span></div>' +
      '<div class="row"><span class="k">Druckbarkeit</span>' +
      '<span class="v">' + genPrintabilityText(result) +
      '</span></div>';
  }
  var printOk = result.ok && genState.printInfo &&
    genState.printInfo.ok;
  var warnBox = document.getElementById('gen-warnings');
  if (warnBox) {
    warnBox.innerHTML = genWarningsHtml(result, printOk);
    warnBox.querySelectorAll('[data-gen-fix]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var warn = result.warnings[
          Number(btn.getAttribute('data-gen-fix'))];
        genApplyParams(genApplyWarningFix(genState.params, warn));
      });
    });
  }
  ['gen-save', 'gen-slice', 'gen-plate', 'gen-share']
    .forEach(function (id) {
      var btn = document.getElementById(id);
      if (btn) btn.disabled = !printOk;
    });
  var undoBtn = document.getElementById('gen-undo');
  if (undoBtn) undoBtn.disabled = !genState.undo.length;
  var nameInput = document.getElementById('gen-name');
  if (nameInput && !genState.nameTouched && result.ok) {
    nameInput.value = result.name;
  }
  var canvas = document.getElementById('gen-preview');
  if (canvas && genState.lastOk) {
    genDrawPreview(canvas, genState.lastOk, genState.view,
      result.bed);
  }
  tpl.params.forEach(function (field) {
    var label = document.getElementById('gen-v-' + field.key);
    if (label && !field.type) {
      label.textContent = genFmt(genState.params[field.key]) +
        ' ' + field.unit;
    }
  });
}
function genApplyParams(nextParams) {
  if (!genState) return;
  genState.undo.push(Object.assign({}, genState.params));
  if (genState.undo.length > 30) genState.undo.shift();
  genState.params = Object.assign({}, nextParams);
  genState.committed = Object.assign({}, nextParams);
  genPersistParams(genState.id, genState.params);
  renderGeneratorDetail(genState.id, true);
}
function genNotice(text, isError) {
  var box = document.getElementById('gen-notice');
  if (box) {
    box.innerHTML = '<div class="' +
      (isError ? 'gen-error' : 'gen-ok') + '">' + esc(text) +
      '</div>';
  }
}
function genCurrentFile() {
  var nameInput = document.getElementById('gen-name');
  return saveGeneratorPart(genState.id, genState.params,
    nameInput ? nameInput.value : '');
}
function renderGeneratorDetail(id, keepState) {
  /* Alte KI-Links landen in der Teile-Bibliothek. */
  if (id === 'ki') { renderGenerator(); return; }
  if (id === 'baukasten' &&
      typeof modeAtLeastHere === 'function' &&
      !modeAtLeastHere('maximal')) {
    location.hash = '#/generator';
    return;
  }
  var tpl = genTemplateById(id);
  if (!tpl) { location.hash = '#/generator'; return; }
  if (!keepState || !genState || genState.id !== id) {
    var params = genSavedParams(id) || genDefaultParams(tpl);
    var name = '';
    if (genPendingParams && genPendingParams.id === id) {
      params = genPendingParams.params;
      name = genPendingParams.name || '';
      genPendingParams = null;
    }
    genState = {
      id: id,
      params: genCoerceParams(tpl, params),
      committed: genCoerceParams(tpl, params),
      undo: [], nameTouched: !!name, name: name,
      printer: genPrinterKey(),
      view: { yaw: -0.6, pitch: 0.55, zoom: 1 },
      result: null, lastOk: null
    };
    genStoreSet('generatorRecent',
      genPushRecent(genRecent(), id, 4));
  }
  var fav = genFavs().indexOf(id) >= 0;
  var own = genOwnPresets(id);
  var bed = GEN_BEDS[genState.printer];
  app.innerHTML =
    '<button class="back" id="gen-back">‹ Teile-Generator</button>' +
    '<div class="gen-head"><span class="grow">' +
    '<div class="eyebrow">Teile-Generator</div>' +
    '<h1>' + esc(tpl.icon + ' ' + tpl.name) + '</h1>' +
    '<div class="sub">' + esc(tpl.category + ' · ' +
    tpl.benefit) + '</div></span>' +
    '<button type="button" class="gen-fav gen-fav-head' +
    (fav ? ' fav' : '') + '" id="gen-fav" aria-pressed="' + fav +
    '" aria-label="Als Favorit merken">' + (fav ? '★' : '☆') +
    '</button></div>' +
    (typeof guidedStepsHtml === 'function'
      ? guidedStepsHtml(['Grundmodell', 'Maße',
          'Speichern / Slicen'], 3,
          'Schritte im Teile-Generator') : '') +
    '<div class="gen-detail"><div class="gen-col">' +
    '<section class="printer-card gen-section">' +
    '<h2>1. Maße einstellen</h2><p class="guide-note">Schnellstart: Voreinstellung antippen oder unten die Schieberegler bewegen.</p><div class="gen-presets">' +
    tpl.presets.map(function (preset, i) {
      return '<button type="button" class="gen-chip" ' +
        'data-gen-preset="' + i + '">' + esc(preset.name) +
        '</button>';
    }).join('') +
    own.map(function (preset, i) {
      return '<span class="gen-chip gen-chip-own">' +
        '<button type="button" data-gen-own="' + i + '">' +
        esc(preset.name) + '</button>' +
        '<button type="button" data-gen-own-del="' + i +
        '" aria-label="Voreinstellung ' + esc(preset.name) +
        ' löschen">✕</button></span>';
    }).join('') +
    '</div><div class="gen-preset-save">' +
    '<input type="text" id="gen-preset-name" maxlength="40" ' +
    'placeholder="Eigene Voreinstellung, z. B. Meine Box">' +
    '<button type="button" class="btn small" ' +
    'id="gen-preset-save">Merken</button></div>' +
    '<div class="actions">' +
    '<button type="button" class="btn" id="gen-reset">' +
    '↺ Standard</button>' +
    '<button type="button" class="btn" id="gen-undo">' +
    '↩ Rückgängig</button></div></section>' +
    '<section class="printer-card gen-section">' +
    '<h2>Maße mit Schieberegler (mm)</h2>' +
    tpl.params.map(function (field) {
      return genFieldHtml(field, genState.params[field.key]);
    }).join('') +
    '<div class="gen-field"><label for="gen-printer">' +
    'Drucker (für Bettgröße)</label>' +
    '<select class="gen-select" id="gen-printer">' +
    Object.keys(GEN_BEDS).map(function (key) {
      return '<option value="' + key + '"' +
        (key === genState.printer ? ' selected' : '') + '>' +
        esc(GEN_BEDS[key].name) + ' · Bett ' + GEN_BEDS[key].w +
        ' × ' + GEN_BEDS[key].d + ' mm</option>';
    }).join('') + '</select></div>' +
    '<p class="small-note">' + esc(tpl.note) +
    ' Druckzeit und Filament erscheinen nach dem Slicen im ' +
    'Slice-Ergebnis.</p></section></div>' +
    '<div class="gen-col gen-col-preview">' +
    '<section class="guide-section"><h2 class="guide-title">' +
    '<span class="guide-num">2</span> Vorschau ansehen</h2>' +
    '<p class="guide-note">So sieht dein Teil aus. Mit dem ' +
    'Finger drehen, mit zwei Fingern zoomen. Wenn etwas nicht ' +
    'passt, oben die Maße ändern.</p>' +
    '<section class="viewer-window"><div class="viewer-wrap ' +
    'gen-preview-wrap"><canvas id="gen-preview" ' +
    'aria-label="3D-Vorschau, mit Finger drehen"></canvas>' +
    '<div class="hint">Ziehen: drehen · Pinch: zoomen · ' +
    'Rahmen = Bett ' + bed.w + ' × ' + bed.d + ' mm</div>' +
    '</div></section>' +
    '<div class="info" id="gen-info"></div>' +
    '<div id="gen-warnings"></div>' +
    '</section>' +
    '<section class="printer-card gen-section">' +
    '<h2>3. Speichern oder drucken</h2>' +
    '<div class="gen-field"><label for="gen-name">' +
    'Dateiname</label><input type="text" id="gen-name" ' +
    'maxlength="80" value="' + esc(genState.name) + '"></div>' +
    '<div class="gen-actions">' +
    '<button type="button" class="btn primary" id="gen-save">' +
    '💾 In Bibliothek speichern</button>' +
    '<button type="button" class="btn primary" id="gen-slice">' +
    '▶ Slicen</button>' +
    '<button type="button" class="btn" id="gen-plate">' +
    '▦ 3D-Ansicht</button>' +
    '<button type="button" class="btn" id="gen-share">' +
    '↗ Teilen</button></div>' +
    '<div id="gen-notice" aria-live="polite"></div>' +
    '<p class="small-note">Gespeichert wird im Ordner ' +
    '„Generator“ in der Bibliothek, mit den Maßen – die Datei ' +
    'kann jederzeit neu erzeugt werden.</p></section></div></div>';

  document.getElementById('gen-back').addEventListener('click',
    function () { location.hash = '#/generator'; });
  document.getElementById('gen-fav').addEventListener('click',
    function () {
      genStoreSet('generatorFavs',
        genToggleFavorite(genFavs(), id));
      renderGeneratorDetail(id, true);
    });
  app.querySelectorAll('[data-gen-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var preset = tpl.presets[
        Number(btn.getAttribute('data-gen-preset'))];
      genApplyParams(genApplyPreset(genState.params, preset.values));
    });
  });
  app.querySelectorAll('[data-gen-own]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var preset = genOwnPresets(id)[
        Number(btn.getAttribute('data-gen-own'))];
      if (preset) {
        genApplyParams(genApplyPreset(genState.params,
          preset.values));
      }
    });
  });
  app.querySelectorAll('[data-gen-own-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var all = genStoreGet('generatorPresets', {}) || {};
      var list = genOwnPresets(id);
      list.splice(Number(btn.getAttribute('data-gen-own-del')), 1);
      all[id] = list;
      genStoreSet('generatorPresets', all);
      renderGeneratorDetail(id, true);
    });
  });
  document.getElementById('gen-preset-save')
    .addEventListener('click', function () {
      var name = document.getElementById('gen-preset-name').value;
      var res = genAddOwnPreset(genOwnPresets(id), name,
        genState.params);
      if (res.error) { genNotice(res.error, true); return; }
      var all = genStoreGet('generatorPresets', {}) || {};
      all[id] = res.presets;
      genStoreSet('generatorPresets', all);
      renderGeneratorDetail(id, true);
      genNotice('Voreinstellung „' + name.trim() +
        '“ gespeichert (nur auf diesem Handy).');
    });
  document.getElementById('gen-reset').addEventListener('click',
    function () { genApplyParams(genDefaultParams(tpl)); });
  document.getElementById('gen-undo').addEventListener('click',
    function () {
      if (!genState.undo.length) return;
      genState.params = genState.undo.pop();
      genState.committed = Object.assign({}, genState.params);
      genPersistParams(id, genState.params);
      renderGeneratorDetail(id, true);
    });

  function commitIfChanged() {
    var changed = JSON.stringify(genState.params) !==
      JSON.stringify(genState.committed);
    if (changed) {
      genState.undo.push(Object.assign({}, genState.committed));
      if (genState.undo.length > 30) genState.undo.shift();
      genState.committed = Object.assign({}, genState.params);
      genPersistParams(id, genState.params);
      genRefreshDetail();
    }
  }
  tpl.params.forEach(function (field) {
    if (field.type === 'text') {
      var textInput = app.querySelector(
        '[data-gen-text="' + field.key + '"]');
      if (textInput) {
        textInput.addEventListener('input', function () {
          genState.params[field.key] = textInput.value;
          genRefreshDetailSoon();
        });
        textInput.addEventListener('change', commitIfChanged);
      }
      return;
    }
    if (field.type === 'select') {
      var sel = app.querySelector(
        '[data-gen-select="' + field.key + '"]');
      if (sel) sel.addEventListener('change', function () {
        genState.params[field.key] = sel.value;
        genRefreshDetail();
        commitIfChanged();
      });
      return;
    }
    var range = app.querySelector(
      '[data-gen-range="' + field.key + '"]');
    var number = app.querySelector(
      '[data-gen-number="' + field.key + '"]');
    if (range) {
      range.addEventListener('input', function () {
        genState.params[field.key] = parseFloat(range.value);
        if (number) number.value = range.value;
        genRefreshDetailSoon();
      });
      range.addEventListener('change', commitIfChanged);
    }
    if (number) {
      number.addEventListener('input', function () {
        var v = parseFloat(String(number.value).replace(',', '.'));
        if (isFinite(v)) {
          genState.params[field.key] = v;
          if (range) {
            range.value = Math.max(Number(range.min),
              Math.min(Number(range.max), v));
          }
          genRefreshDetailSoon();
        }
      });
      number.addEventListener('change', commitIfChanged);
    }
  });
  document.getElementById('gen-printer')
    .addEventListener('change', function (ev) {
      genState.printer = ev.target.value;
      try {
        var st = sliceState();
        st.printer = genState.printer;
        saveSliceState(st);
      } catch (e) { /* nur Bettanzeige */ }
      renderGeneratorDetail(id, true);
    });
  document.getElementById('gen-name')
    .addEventListener('input', function (ev) {
      genState.nameTouched = true;
      genState.name = ev.target.value;
    });

  /* Vorschau drehen/zoomen */
  var canvas = document.getElementById('gen-preview');
  var pointers = {};
  var lastPinch = 0;
  canvas.addEventListener('pointerdown', function (ev) {
    canvas.setPointerCapture(ev.pointerId);
    pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
    lastPinch = 0;
  });
  canvas.addEventListener('pointermove', function (ev) {
    if (!pointers[ev.pointerId]) return;
    var prev = pointers[ev.pointerId];
    var dx = ev.clientX - prev.x, dy = ev.clientY - prev.y;
    pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
    var ids = Object.keys(pointers);
    if (ids.length === 1) {
      genState.view.yaw += dx * 0.01;
      genState.view.pitch = Math.max(-1.4, Math.min(1.4,
        genState.view.pitch + dy * 0.01));
    } else if (ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      var pinch = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastPinch > 0) {
        genState.view.zoom = Math.max(0.4, Math.min(4,
          genState.view.zoom * pinch / lastPinch));
      }
      lastPinch = pinch;
    }
    if (genState.lastOk) {
      genDrawPreview(canvas, genState.lastOk, genState.view,
        GEN_BEDS[genState.printer]);
    }
  });
  function endPointer(ev) {
    delete pointers[ev.pointerId];
    lastPinch = 0;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    genState.view.zoom = Math.max(0.4, Math.min(4,
      genState.view.zoom * (ev.deltaY > 0 ? 0.9 : 1.1)));
    if (genState.lastOk) {
      genDrawPreview(canvas, genState.lastOk, genState.view,
        GEN_BEDS[genState.printer]);
    }
  }, { passive: false });

  document.getElementById('gen-save').addEventListener('click',
    function () {
      try {
        var file = genCurrentFile();
        genNotice('Gespeichert: ' + file.name +
          ' im Ordner „Generator“ in der Bibliothek.');
      } catch (e) { genNotice(e.message || String(e), true); }
    });
  document.getElementById('gen-slice').addEventListener('click',
    function () {
      try {
        var file = genCurrentFile();
        location.hash = '#/s/my/' + file.id;
      } catch (e) { genNotice(e.message || String(e), true); }
    });
  document.getElementById('gen-plate').addEventListener('click',
    function () {
      try {
        var file = genCurrentFile();
        addToPlate({ kind: 'my', id: file.id, name: file.name });
      } catch (e) { genNotice(e.message || String(e), true); }
    });
  document.getElementById('gen-share').addEventListener('click',
    function () {
      try {
        var file = genCurrentFile();
        if (window.Android && Android.shareModel) {
          Android.shareModel('imports/' + file.internalName,
            file.name);
        } else {
          throw new Error('Teilen ist hier nicht verfügbar.');
        }
      } catch (e) {
        /* Fallback ohne Bridge: ASCII-STL als Text teilen */
        try {
          var result = genState.result;
          if (result && result.ok && window.Android &&
              Android.shareText) {
            Android.shareText(genSanitizeFileName(
              document.getElementById('gen-name').value ||
              result.name), genStlAscii(result.mesh, result.name));
          } else {
            genNotice(e.message || String(e), true);
          }
        } catch (e2) {
          genNotice(e.message || String(e), true);
        }
      }
    });

  genRefreshDetail();
}
