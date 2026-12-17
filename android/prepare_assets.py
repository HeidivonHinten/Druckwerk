#!/usr/bin/env python3
"""Kopiert des Nutzers Modelldateien aus den Originalordnern in die App-Assets,
erzeugt models.js mit der Projektliste (natürliche Sortierung) und rendert
für jede Datei ein echtes Vorschaubild (PNG) aus der Modellgeometrie."""
import json
import math
import re
import shutil
import struct
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
WORKSPACE = ROOT.parent

PROJECTS = [
    ("kartenschieber", "Kartenschieber",
     "goals/card-slider-replacement-3d-print/files/karten-slider"),
    ("messerscheide", "Messerscheide (Crivit)",
     "goals/crivit-knife-sheath-3d-print/files/messerscheide"),
    ("wand-rack", "Wand-Rack für HDMI-Sync-Box",
     "goals/hdmi-sync-box-wall-rack-3d-print/files/wand-rack-syncbox"),
    ("thermostat-schutz", "Thermostat-Schutzgehäuse",
     "goals/thermostat-protective-housing-3d-print/files/thermostat-schutz"),
    ("aufbewahrungsbox", "Aufbewahrungsbox",
     "your_files/3mf-starter"),
    ("testmodelle", "Kalibrier- & Testmodelle",
     "druckarchiv-android/testmodelle-src"),
]

# Repräsentative Datei für die Ordner-Vorschau (sonst letzte Datei)
PROJECT_THUMB = {
    "messerscheide": "messerscheide_einteilig_v2.stl",
    "wand-rack": "wand_rack_abschluss_einteilig.stl",
    "thermostat-schutz": "thermostat_wandgehaeuse_waben_v17_180mm.stl",
    "aufbewahrungsbox": "aufbewahrungsbox_90x60x32.stl",
    "testmodelle": "02_testboot_eigen_60x31x48.stl",
}


def natural_key(name):
    return [int(t) if t.isdigit() else t.lower()
            for t in re.split(r"(\d+)", name)]


# ---------- Geometrie lesen (STL binär/ASCII, 3MF) ----------
def read_stl(path):
    data = path.read_bytes()
    tris = []
    if len(data) >= 84:
        n = struct.unpack_from("<I", data, 80)[0]
        if n > 0 and 84 + n * 50 == len(data):
            for t in range(n):
                base = 84 + t * 50 + 12
                tris.append(struct.unpack_from("<9f", data, base))
            return tris
    text = data.decode("utf-8", "ignore")
    verts = [tuple(map(float, m)) for m in re.findall(
        r"vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)", text)]
    for i in range(0, len(verts) - 2, 3):
        tris.append(verts[i] + verts[i + 1] + verts[i + 2])
    return tris


def _attr(tag, name):
    m = re.search(r'\b%s\s*=\s*"([^"]*)"' % name, tag)
    return m.group(1) if m else None


def read_3mf(path):
    tris = []
    unit_scale = {"micron": 0.001, "millimeter": 1, "centimeter": 10,
                  "meter": 1000, "inch": 25.4, "foot": 304.8}
    with zipfile.ZipFile(path) as z:
        for name in z.namelist():
            if not name.lower().endswith(".model"):
                continue
            xml = z.read(name).decode("utf-8", "ignore")
            m = re.search(r'<model[^>]*\bunit\s*=\s*"([^"]*)"', xml)
            scale = unit_scale.get(m.group(1) if m else "millimeter", 1)
            objects = {}
            for om in re.finditer(r"<object\b([^>]*)>([\s\S]*?)</object>", xml):
                oid, body = _attr(om.group(1), "id"), om.group(2)
                verts = [(float(_attr(v, "x")) * scale,
                          float(_attr(v, "y")) * scale,
                          float(_attr(v, "z")) * scale)
                         for v in re.findall(r"<vertex\b([^>]*)/>", body)]
                faces = [(int(_attr(t, "v1")), int(_attr(t, "v2")),
                          int(_attr(t, "v3")))
                         for t in re.findall(r"<triangle\b([^>]*)/>", body)]
                if oid is not None and verts and faces:
                    objects[oid] = (verts, faces)
            items = [(_attr(i, "objectid"), _attr(i, "transform"))
                     for i in re.findall(r"<item\b([^>]*)/>", xml)]
            items = [(o, t) for o, t in items if o in objects]
            if not items:
                items = [(o, None) for o in objects]
            for oid, transform in items:
                verts, faces = objects[oid]
                mat = None
                if transform:
                    parts = [float(x) for x in transform.split()]
                    if len(parts) == 12:
                        mat = parts
                for face in faces:
                    tri = []
                    for vi in face:
                        x, y, z = verts[vi]
                        if mat:
                            x, y, z = (mat[0] * x + mat[3] * y + mat[6] * z + mat[9] * scale,
                                       mat[1] * x + mat[4] * y + mat[7] * z + mat[10] * scale,
                                       mat[2] * x + mat[5] * y + mat[8] * z + mat[11] * scale)
                        tri += [x, y, z]
                    tris.append(tuple(tri))
    return tris


def read_model(path):
    if path.suffix.lower() == ".3mf":
        return read_3mf(path)
    return read_stl(path)


# ---------- Vorschaubild rendern (Software-Renderer, Painter-Algorithmus) ----------
def render_thumb(tris, out_path, width=320, height=240):
    ss = 2  # Supersampling
    w, h = width * ss, height * ss
    img = Image.new("RGB", (w, h), (24, 36, 42))
    d = ImageDraw.Draw(img)
    # Dunkler Petrol-Verlauf wie die Vorschaubilder im Original
    top, bottom = (36, 54, 60), (17, 27, 32)
    for y in range(h):
        t = y / max(h - 1, 1)
        d.line([(0, y), (w, y)],
               fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    if not tris:
        img.resize((width, height), Image.LANCZOS).save(out_path)
        return

    xs = [t[i] for t in tris for i in (0, 3, 6)]
    ys = [t[i] for t in tris for i in (1, 4, 7)]
    zs = [t[i] for t in tris for i in (2, 5, 8)]
    cx, cy, cz = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2,
                  (min(zs) + max(zs)) / 2)

    yaw = math.radians(-38)     # Drehung um die Hochachse
    elev = math.radians(27)     # Blick von schräg oben
    cyaw, syaw = math.cos(yaw), math.sin(yaw)
    cel, sel = math.cos(elev), math.sin(elev)

    def project(x, y, z):
        x, y, z = x - cx, y - cy, z - cz
        x1 = x * cyaw - y * syaw
        y1 = x * syaw + y * cyaw          # Tiefe (größer = weiter weg)
        up = z * cel + y1 * sel           # Bildschirm-Höhe
        depth = y1 * cel - z * sel        # größer = weiter weg
        return x1, up, depth

    light = (-0.45, -0.55, 0.72)
    llen = math.sqrt(sum(v * v for v in light))
    light = tuple(v / llen for v in light)
    base = (233, 221, 198)  # warmes Creme wie die Karten im Original

    faces = []
    for t in tris:
        pts = [project(t[i], t[i + 1], t[i + 2]) for i in (0, 3, 6)]
        ux, uy, uz = t[3] - t[0], t[4] - t[1], t[5] - t[2]
        vx, vy, vz = t[6] - t[0], t[7] - t[1], t[8] - t[2]
        nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        nl = math.sqrt(nx * nx + ny * ny + nz * nz)
        if nl == 0:
            continue
        diffuse = abs((nx * light[0] + ny * light[1] + nz * light[2]) / nl)
        shade = 0.34 + 0.66 * diffuse
        color = tuple(min(255, int(c * shade)) for c in base)
        edge = tuple(int(c * 0.78) for c in color)
        faces.append((sum(p[2] for p in pts) / 3, pts, color, edge))

    all_x = [p[0] for _, pts, _, _ in faces for p in pts]
    all_y = [p[1] for _, pts, _, _ in faces for p in pts]
    span_x = max(all_x) - min(all_x) or 1
    span_y = max(all_y) - min(all_y) or 1
    pad = 20 * ss
    scale = min((w - 2 * pad) / span_x, (h - 2 * pad) / span_y)
    ox = w / 2 - (min(all_x) + max(all_x)) / 2 * scale
    oy = h / 2 + (min(all_y) + max(all_y)) / 2 * scale

    # Feines Raster am Boden
    grid_y = oy - min(all_y) * scale + 6 * ss
    for gx in range(0, w, 26 * ss):
        d.line([(gx, grid_y), (gx - 30 * ss, h)], fill=(52, 72, 76), width=ss)
    for gy in range(int(grid_y), h, 16 * ss):
        d.line([(0, gy), (w, gy)], fill=(52, 72, 76), width=ss)

    for _, pts, color, edge in sorted(faces, key=lambda f: -f[0]):
        poly = [(ox + p[0] * scale, oy - p[1] * scale) for p in pts]
        d.polygon(poly, fill=color, outline=edge)
    img.resize((width, height), Image.LANCZOS).quantize(
        colors=160, method=Image.MEDIANCUT).save(out_path, optimize=True)


def main():
    models_dir = ROOT / "assets" / "models"
    thumbs_dir = ROOT / "assets" / "www" / "thumbs"
    for folder in (models_dir, thumbs_dir):
        if folder.exists():
            shutil.rmtree(folder)
    projects = []
    total = 0
    for pid, name, rel in PROJECTS:
        src_dir = WORKSPACE / rel
        files = sorted(
            (p for p in src_dir.iterdir()
             if p.is_file() and p.suffix.lower() in (".stl", ".3mf")),
            key=lambda p: natural_key(p.name))
        dest_dir = models_dir / pid
        dest_dir.mkdir(parents=True, exist_ok=True)
        thumb_dir = thumbs_dir / pid
        thumb_dir.mkdir(parents=True, exist_ok=True)
        meta = {}
        meta_file = src_dir / "testmodelle.json"
        if meta_file.exists():
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
        entries = []
        for f in files:
            shutil.copyfile(f, dest_dir / f.name)
            thumb_name = f.stem + "-" + f.suffix.lower().lstrip(".") + ".png"
            render_thumb(read_model(f), thumb_dir / thumb_name)
            entry = {
                "name": f.name,
                "path": "models/%s/%s" % (pid, f.name),
                "size": f.stat().st_size,
                "thumb": "thumbs/%s/%s" % (pid, thumb_name),
            }
            if f.name in meta:
                entry.update(meta[f.name])
            entries.append(entry)
        total += len(entries)
        wanted = PROJECT_THUMB.get(pid)
        rep = next((e for e in entries if e["name"] == wanted),
                   entries[-1] if entries else None)
        project = {"id": pid, "name": name, "files": entries,
                         "thumb": rep["thumb"] if rep else None,
                         "thumbFormat": ("3MF" if rep and rep["name"].lower().endswith(".3mf")
                                         else "STL")}
        if pid == "testmodelle":
            project["description"] = (
                "Eigene Kalibrier-/Testmodelle wie in Anycubic "
                "Slicer Next: XYZ-Würfel, eigenes Testboot statt "
                "Benchy, Temperaturturm, Retraction, Brücken, "
                "Überhang, Toleranz, erste Schicht, Flow, "
                "Pressure Advance, Stringing, Maßhaltigkeit. "
                "Maße und kurze Anleitung stehen an jeder Datei; "
                "im Generator unter „Kalibrierung & Test“ auch "
                "mit eigenen Maßen.")
        projects.append(project)
        print("%s: %d Dateien" % (name, len(entries)))
    out = ROOT / "assets" / "www" / "models.js"
    out.write_text("window.MODELS = " +
                   json.dumps({"projects": projects}, ensure_ascii=False) + ";\n",
                   encoding="utf-8")
    print("Gesamt: %d Dateien in %d Projekten" % (total, len(projects)))
    if total != 46:
        raise SystemExit("FEHLER: erwartet 46 Dateien, gefunden %d" % total)


if __name__ == "__main__":
    main()
