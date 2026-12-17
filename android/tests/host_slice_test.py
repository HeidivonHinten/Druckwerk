#!/usr/bin/env python3
"""Host-Slice-Tests mit echter Orca-Engine (x86_64, nur zum Testen).

Die App-Engine ist arm64 und läuft hier nicht; deshalb wird die
Aufbewahrungsbox mit OrcaSlicer für Linux gesliced – mit denselben
Anycubic-Profilen (assets/orca/Anycubic.zip) und denselben Overrides,
die die App aus Schema + Presets berechnet. So sind Keys, Enum-Werte
und Kernwerte (G9111, Temperaturen, Schichtzahl) echt geprüft.

Voraussetzung: tools/orca-host/OrcaSlicer.AppImage (entpackt als
squashfs-root). Fehlende GUI-/Media-Libs (EGL, WebKitGTK, ffmpeg,
gstreamer) werden durch Stub-Libs in tools/orca-host/stublibs
ersetzt – die CLI-Slice-Funktion ruft sie nicht auf.
Aufruf: python3 tests/host_slice_test.py
"""
import json
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).parent.parent
ORCA = ROOT / "tools/orca-host/squashfs-root/bin/orca-slicer"
MODEL = ROOT / "assets/models/aufbewahrungsbox/box_90x60x32.stl"
DECKEL = ROOT / "assets/models/aufbewahrungsbox/deckel_90x60.stl"
WORK = ROOT / "tools/orca-host/test-out"

# Prozent-Keys + Filament-Keys aus dem Schema (slicer.js)
src = (ROOT / "assets/www/slicer.js").read_text(encoding="utf-8")
PCT_KEYS = set(re.findall(
    r"\['([a-z0-9_]+)',\s*'[^']*',\s*'[a-z]+',\s*'pct'", src))
fil_block = src[src.index("var FILAMENT_KEYS"):src.index("].forEach")]
FILAMENT_KEYS = set(re.findall(r"'([a-z0-9_]+)'", fil_block))

presets_js = (ROOT / "assets/www/slicer-presets.js").read_text(encoding="utf-8")
_start = presets_js.index("{", presets_js.index("var SLICER_PRESETS"))
PRESETS, _ = json.JSONDecoder().raw_decode(presets_js[_start:])


def load_profiles():
    profiles = {}
    with zipfile.ZipFile(ROOT / "assets/orca/Anycubic.zip") as zf:
        for name in zf.namelist():
            m = re.match(r"Anycubic/(process|filament|machine)/(.+)\.json$", name)
            if m:
                profiles[(m.group(1), m.group(2))] = json.loads(
                    zf.read(name).decode("utf-8"))
    return profiles


def resolve(profiles, category, stem, seen=None):
    seen = seen or set()
    if stem in seen:
        return {}
    seen.add(stem)
    data = profiles[(category, stem)]
    merged = {}
    if data.get("inherits"):
        merged.update(resolve(profiles, category, data["inherits"], seen))
    merged.update(data)
    return merged


def overrides(values, base):
    process, filament = {}, {}
    for key, v in values.items():
        if v == "" or str(base.get(key, "")) == str(v):
            continue
        engine_v = v + "%" if key in PCT_KEYS else v
        (filament if key in FILAMENT_KEYS else process)[key] = engine_v
    return process, filament


def variant_values(preset_id, extra):
    preset = next(p for p in PRESETS["s1"]["process"] if p["id"] == preset_id)
    fil = PRESETS["s1"]["filaments"]["PETG"]
    values = dict(preset["values"])
    values.update(fil["values"])
    values.update(extra)
    base = dict(preset["baseValues"])
    base.update(fil["values"])
    return preset, fil, values, base


OSKAR = {"wall_loops": "3", "sparse_infill_density": "15",
         "sparse_infill_pattern": "crosshatch", "enable_support": "0",
         "brim_type": "no_brim", "skirt_loops": "0",
         "curr_bed_type": "High Temp Plate"}
VARIANTS = [
    ("oskar-028-petg", "s1-028", dict(OSKAR), (100, 130)),
    ("standard-020", "s1-020", {}, (145, 175)),  # reines Preset: Cool Plate = 55 °C Bett
    ("arachne-028", "s1-028", dict(OSKAR, wall_generator="arachne"),
     (100, 130)),
    ("tree-support-028", "s1-028",
     dict(OSKAR, enable_support="1", **{"support_type": "tree(auto)"}),
     (100, 130)),
    ("ironing-028", "s1-028", dict(OSKAR, ironing_type="top"), (100, 130)),
    # Alle übrigen Enum-Werte der UI gegen die Engine validieren
    ("enum-check-028", "s1-028", dict(
        OSKAR, seam_position="back", fuzzy_skin="external",
        gap_fill_target="everywhere",
        wall_sequence="inner-outer-inner wall",
        enable_support="1", support_style="organic",
        ironing_type="all", top_surface_pattern="concentric",
        bottom_surface_pattern="hilbertcurve",
        sparse_infill_pattern="lightning",
        support_interface_pattern="rectilinear_interlaced",
        **{"support_type": "tree(auto)"}), (100, 130)),
    ("spiral-028", "s1-028", dict(
        OSKAR, spiral_mode="1", wall_loops="1",
        sparse_infill_density="0", top_shell_layers="0"), (100, 130)),
    # Neue Muster/Enums (2026-12-15 gegen die Engine belegt):
    # 6. Element = erwartete Config-Block-Werte im G-Code.
    # Fällt ein Wert still aufs Preset zurück, schlägt der
    # Echo-Check fehl – so ist „Engine nimmt es an“ bewiesen.
    ("hilbert-oberflaeche-028", "s1-028", dict(
        OSKAR, top_surface_pattern="hilbertcurve",
        bottom_surface_pattern="archimedeanchords",
        internal_solid_infill_pattern="octagramspiral"),
     (100, 130), None,
     {"top_surface_pattern": "hilbertcurve",
      "bottom_surface_pattern": "archimedeanchords",
      "internal_solid_infill_pattern": "octagramspiral"}),
    ("gyroid-infill-028", "s1-028", dict(
        OSKAR, sparse_infill_pattern="gyroid"), (100, 130), None,
     {"sparse_infill_pattern": "gyroid"}),
    ("tpmsd-infill-028", "s1-028", dict(
        OSKAR, sparse_infill_pattern="tpmsd"), (100, 130), None,
     {"sparse_infill_pattern": "tpmsd"}),
    ("neue-enums-028", "s1-028", dict(
        OSKAR, seam_position="aligned_back", brim_type="brim_ears",
        ironing_type="solid", ironing_pattern="concentric",
        enable_support="1",
        support_interface_pattern="rectilinear_interlaced",
        sparse_infill_pattern="crosszag"), (100, 130), None,
     {"seam_position": "aligned_back", "brim_type": "brim_ears",
      "ironing_type": "solid", "ironing_pattern": "concentric",
      "support_interface_pattern": "rectilinear_interlaced",
      "sparse_infill_pattern": "crosszag"}),
    # Etappe B: Zwei-Objekte-Platte (Merge-STL aus plate.js)
    ("platte-2-objekte-028", "s1-028", dict(OSKAR), (100, 130),
     "plate"),
    # v2.9.8 Mein Profil: des Nutzers persönliche Presets
    # (S1 + PETG 250/85 Flow 0,95 + 0,28/3 Wände/10 %).
    # Overrides kommen aus der App-Logik selbst
    # (tests/personal_slice_config.js), Config-Echos unten.
    ("mein-profil-028-petg", "s1-028", {}, (100, 130), None,
     {"layer_height": "0.28", "wall_loops": "3",
      "sparse_infill_density": "10%", "brim_type": "outer_only",
      "curr_bed_type": "Textured PEI Plate",
      "nozzle_temperature": "250", "hot_plate_temp": "85",
      "textured_plate_temp": "85", "filament_flow_ratio": "0.95"}),
]


def make_plate_stl(out_path):
    """Zwei-Objekte-Platte wie in der App: Box + kopierter, kleinerer,
    gedrehter Deckel, per mergePlateStl (plate.js) zusammengeführt."""
    script = """
const fs = require('fs');
const plate = require(process.argv[1]);
const parser = require(process.argv[2]);
async function load(p) {
  const b = fs.readFileSync(p);
  return parser.parseModel(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), p);
}
(async () => {
  const box = await load(process.argv[3]);
  const deckel = await load(process.argv[4]);
  const merged = plate.mergePlateStl([
    { geo: box, obj: { x: 65, y: 125, rot: 0, scale: 1, slot: '1' } },
    { geo: deckel,
      obj: { x: 185, y: 125, rot: 90, scale: 0.5, slot: '2' } }
  ], plate.PLATE_PRINTERS.s1);
  fs.writeFileSync(process.argv[5], Buffer.from(merged.buffer));
  console.log(JSON.stringify({ triangles: merged.triangles,
    size: merged.bbox.size }));
})();
"""
    run = subprocess.run(
        ["node", "-e", script,
         str(ROOT / "assets/www/plate.js"),
         str(ROOT / "assets/www/parser.js"),
         str(MODEL), str(DECKEL), str(out_path)],
        capture_output=True, text=True, timeout=120)
    if run.returncode != 0:
        raise RuntimeError("Plate-Merge fehlgeschlagen: " + run.stderr)
    return json.loads(run.stdout.strip().splitlines()[-1])


def main():
    if not ORCA.exists():
        print("FEHLER: Host-Orca fehlt:", ORCA)
        return 1
    profiles = load_profiles()
    WORK.mkdir(parents=True, exist_ok=True)
    # Datadir wie in der App: System-Profile aus den Engine-Assets
    system = WORK / "datadir" / "system"
    if not (system / "Anycubic.json").exists():
        system.mkdir(parents=True, exist_ok=True)
        for zname in ("Anycubic.zip", "OrcaFilamentLibrary.zip"):
            with zipfile.ZipFile(ROOT / "assets/orca" / zname) as zf:
                zf.extractall(system)
    failures = 0
    plate_info = None
    sizes = {}
    for variant in VARIANTS:
        name, preset_id, extra, layer_range = variant[:4]
        model = MODEL
        if len(variant) > 4 and variant[4] == "plate":
            plate_stl = WORK / "druckplatte_2_objekte.stl"
            plate_info = make_plate_stl(plate_stl)
            model = plate_stl
        preset, fil, values, base = variant_values(preset_id, extra)
        proc_ov, fil_ov = overrides(values, base)
        if name == "mein-profil-028-petg":
            # Exakt die Overrides, die die App aus Mein Profil
            # berechnet (Standard + Experten), statt der
            # Python-Nachbildung oben.
            cfg = json.loads(subprocess.run(
                ["node", str(ROOT / "tests/personal_slice_config.js")],
                capture_output=True, text=True, timeout=60,
                check=True).stdout)
            assert cfg["processPreset"] == preset["engineName"], cfg
            assert cfg["filamentPreset"] == fil["engineName"], cfg
            proc_ov = cfg["processOverrides"]
            fil_ov = cfg["filamentOverrides"]
        # Voll aufgelöste Presets (Vererbung gemergt) + Overrides,
        # Dateinamen = Presetnamen, from=user: so nimmt die
        # Orca-CLI sie an. Inhaltlich dasselbe wie in der App
        # (Engine-Baseline-Preset + Override-Abweichungen).
        def full(category, stem, ov, wrap=False):
            d = resolve(profiles, category, stem)
            d.pop("inherits", None)
            d["from"] = "user"
            for k, v in ov.items():
                d[k] = [v] if wrap else v
            return d
        machine = full("machine", "Anycubic Kobra S1 0.4 nozzle", {})
        process = full("process", preset["engineName"], proc_ov)
        filament = full("filament", fil["engineName"], fil_ov, wrap=True)
        vdir = WORK / name
        vdir.mkdir(exist_ok=True)
        machine_file = vdir / "Anycubic Kobra S1 0.4 nozzle.json"
        process_file = vdir / (preset["engineName"] + ".json")
        filament_file = vdir / (fil["engineName"] + ".json")
        machine_file.write_text(json.dumps(machine))
        process_file.write_text(json.dumps(process))
        filament_file.write_text(json.dumps(filament))
        outdir = vdir / "out"
        outdir.mkdir(exist_ok=True)
        for old in outdir.glob("*.gcode"):
            old.unlink()
        env = dict(os.environ, HOME=str(vdir), LC_ALL="C",
                   APPDIR=str(ROOT / "tools/orca-host/squashfs-root"),
                   LD_LIBRARY_PATH=str(ROOT / "tools/orca-host/stublibs")
                   + ":" + str(ROOT / "tools/orca-host/squashfs-root"
                               "/lib/orca-runtime"))
        cmd = [str(ORCA), "--datadir", str(WORK / "datadir"),
               "--load-settings",
               f"{machine_file};{process_file}",
               "--load-filaments", str(filament_file),
               "--slice", "0", "--outputdir", str(outdir), str(model)]
        try:
            run = subprocess.run(cmd, capture_output=True, text=True,
                                 timeout=600, env=env)
        except subprocess.TimeoutExpired:
            print(f"FEHLER {name}: Timeout")
            failures += 1
            continue
        gcodes = list(outdir.glob("*.gcode"))
        if not gcodes:
            print(f"FEHLER {name}: kein G-Code, rc={run.returncode}")
            print((run.stdout + run.stderr)[-2000:])
            failures += 1
            continue
        text = gcodes[0].read_text(encoding="utf-8", errors="replace")
        layers = text.count("AFTER_LAYER_CHANGE")
        grams = re.search(r"; filament used \[g\] = ([\d.]+)", text)
        if name == "mein-profil-028-petg":
            # Erste Schicht: Bett 85 (Textured PEI), Düse 255
            # (nozzle_temperature_initial_layer aus seinem Profil)
            expected_bed, expected_nozzle = 85, 255
        else:
            expected_bed = 70 if "curr_bed_type" in extra else 55
            expected_nozzle = 250
        checks = {
            f"G9111 {expected_bed}/{expected_nozzle}":
                f"G9111 bedTemp={expected_bed} "
                f"extruderTemp={expected_nozzle}" in text,
            "Schichten plausibel": layer_range[0] <= layers <= layer_range[1],
            "Filament > 0 g": bool(grams) and float(grams.group(1)) > 0,
            "Größe > 100 KB": gcodes[0].stat().st_size > 100_000,
        }
        sizes[name] = gcodes[0].stat().st_size
        # Erwartete Enum-Werte müssen unverändert im Config-Block
        # stehen (kein stiller Rückfall aufs Preset) und das
        # Muster muss wirken (andere G-Code-Größe als Nutzer-Basis).
        expected_cfg = variant[5] if len(variant) > 5 else None
        if expected_cfg:
            for cfg_key, cfg_val in expected_cfg.items():
                checks[f"Config {cfg_key}={cfg_val}"] = bool(re.search(
                    rf"^; {re.escape(cfg_key)} = {re.escape(cfg_val)}$",
                    text, re.M))
            if "oskar-028-petg" in sizes:
                checks["Muster wirkt (Größe != Basis)"] = \
                    sizes[name] != sizes["oskar-028-petg"]
        if len(variant) > 4 and variant[4] == "plate":
            xs = [float(v) for v in
                  re.findall(r"G1 X([\d.]+) Y[\d.]+ E", text)]
            ys = [float(v) for v in
                  re.findall(r"G1 X[\d.]+ Y([\d.]+) E", text)]
            checks["Platte: Merge-Dreiecke > Box allein"] = \
                plate_info["triangles"] > 352
            checks["Platte: XY-Ausdehnung > 120 mm (2 Objekte)"] = \
                bool(xs) and max(xs) - min(xs) > 120
            checks["Platte: innerhalb 250x250"] = \
                bool(xs) and min(xs) >= 0 and max(xs) <= 250 \
                and min(ys) >= 0 and max(ys) <= 250
        ok = all(checks.values())
        print(f"{'OK  ' if ok else 'FEHLER'} {name}: "
              f"{layers} Schichten, "
              f"{grams.group(1) if grams else '?'} g, "
              f"{gcodes[0].stat().st_size // 1024} KB, "
              f"Overrides Prozess={len(proc_ov)} Filament={len(fil_ov)}"
              + ("" if ok else f"  Checks: {checks}"))
        if not ok:
            failures += 1
    print("Host-Slice-Test:", "alle Varianten ok" if not failures
          else f"{failures} Fehler")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
