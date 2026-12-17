#!/usr/bin/env python3
"""XYZ-Wuerfel Host-Slice (des Nutzers Testdruck) + GcodeMeta-Pruefung.

Sliced assets/models/testmodelle/01_xyz-wuerfel_20x20x20.stl mit
des Nutzers Profil (Kobra S1, PETG 250/85, 0,28) ueber die Host-Orca-
Engine, wendet danach dieselbe Java-Logik wie die App an
(GcodeMeta.apply) und prueft Header/Footer exakt.
Aufruf: python3 tests/host_slice_xyz.py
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
MODEL = ROOT / "assets/models/testmodelle/01_xyz-wuerfel_20x20x20.stl"
WORK = ROOT / "tools/orca-host/test-out/xyz-2-10-16"


def load_profiles():
    profiles = {}
    with zipfile.ZipFile(ROOT / "assets/orca/Anycubic.zip") as zf:
        for name in zf.namelist():
            m = re.match(r"Anycubic/(process|filament|machine)/(.+)\.json$",
                         name)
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


def main():
    if not ORCA.exists():
        print("FEHLER: Host-Orca fehlt:", ORCA)
        return 1
    cfg = json.loads(subprocess.run(
        ["node", str(ROOT / "tests/personal_slice_config.js")],
        capture_output=True, text=True, timeout=60, check=True).stdout)
    profiles = load_profiles()
    WORK.mkdir(parents=True, exist_ok=True)

    def full(category, stem, ov, wrap=False):
        d = resolve(profiles, category, stem)
        d.pop("inherits", None)
        d["from"] = "user"
        for k, v in ov.items():
            d[k] = [v] if wrap else v
        return d

    machine = full("machine", "Anycubic Kobra S1 0.4 nozzle", {})
    process = full("process", cfg["processPreset"],
                   cfg["processOverrides"])
    filament = full("filament", cfg["filamentPreset"],
                    cfg["filamentOverrides"], wrap=True)
    files = {}
    for name, data in [("Anycubic Kobra S1 0.4 nozzle", machine),
                       (cfg["processPreset"], process),
                       (cfg["filamentPreset"], filament)]:
        f = WORK / (name + ".json")
        f.write_text(json.dumps(data))
        files[name] = f
    outdir = WORK / "out"
    outdir.mkdir(exist_ok=True)
    for old in outdir.glob("*.gcode"):
        old.unlink()
    env = dict(os.environ, HOME=str(WORK), LC_ALL="C",
               APPDIR=str(ROOT / "tools/orca-host/squashfs-root"),
               LD_LIBRARY_PATH=str(ROOT / "tools/orca-host/stublibs")
               + ":" + str(ROOT / "tools/orca-host/squashfs-root"
                           "/lib/orca-runtime"))
    run = subprocess.run(
        [str(ORCA), "--datadir",
         str(ROOT / "tools/orca-host/test-out/datadir"),
         "--load-settings",
         f"{files['Anycubic Kobra S1 0.4 nozzle']};"
         f"{files[cfg['processPreset']]}",
         "--load-filaments", str(files[cfg["filamentPreset"]]),
         "--slice", "0", "--outputdir", str(outdir), str(MODEL)],
        capture_output=True, text=True, timeout=600, env=env)
    gcodes = list(outdir.glob("*.gcode"))
    if not gcodes:
        print("FEHLER: kein G-Code, rc=", run.returncode)
        print((run.stdout + run.stderr)[-2000:])
        return 1
    gcode = gcodes[0]
    # Dieselbe Nachbearbeitung wie in der App (Java GcodeMeta)
    java = ROOT / "tools/jdk/bin/java"
    javac = ROOT / "tools/jdk/bin/javac"
    classes = ROOT / "build/lantest"
    classes.mkdir(parents=True, exist_ok=True)
    helper = WORK / "ApplyMeta.java"
    helper.write_text(
        "import de.oskar.druckarchiv.GcodeMeta;\n"
        "import java.io.File;\n"
        "public class ApplyMeta { public static void main(String[] a)"
        " throws Exception { System.out.println(GcodeMeta.apply("
        "new File(a[0]), \"PETG\", \"Anycubic Kobra S1\", \"3\")); } }\n")
    subprocess.run([str(javac), "-encoding", "UTF-8", "-d",
                    str(classes),
                    str(ROOT / "src/de/oskar/druckarchiv/GcodeMeta.java"),
                    str(helper)], check=True)
    applied = subprocess.run([str(java), "-cp", str(classes),
                              "ApplyMeta", str(gcode)],
                             capture_output=True, text=True, check=True)
    text = gcode.read_text(encoding="utf-8", errors="replace")
    lines = [l for l in text.splitlines() if l.strip()]
    head = text.split("; HEADER_BLOCK_END")[0]
    checks = {
        "GcodeMeta angewendet": applied.stdout.strip() == "true",
        "G9111 Bett 85 / Duese 255 (erste Schicht)":
            "G9111 bedTemp=85 extruderTemp=255" in text,
        "Schicht 0,28 im Config": bool(re.search(
            r"^; layer_height = 0\.28$", text, re.M)),
        "Header printer_model": "; printer_model = Anycubic Kobra S1"
            in head,
        "Header filament_type PETG": "; filament_type = PETG" in head,
        "Footer g Liste": bool(re.match(
            r"; filament used \[g\] = \[[\d.]+\]$", lines[-4])),
        "Footer mm Liste": bool(re.match(
            r"; filament used \[mm\] = \[[\d.]+\]$", lines[-3])),
        "Footer cm3 Liste": bool(re.match(
            r"; filament used \[cm3\] = \[[\d.]+\]$", lines[-2])),
        "Footer paint_info exakt": lines[-1] == (
            '; paint_info = [{"paint_index":0,'
            '"material_type":"PETG"}]'),
        "Footer nach Orca-Zeilen":
            text.rindex("; filament used [g] = [")
            > text.index("; filament used [g] = "),
    }
    layers = text.count("AFTER_LAYER_CHANGE")
    grams = re.search(r"; filament used \[g\] = \[([\d.]+)\]", text)
    for name, ok in checks.items():
        print(("OK  " if ok else "FEHLER ") + name)
    print(f"XYZ: {layers} Schichten, "
          f"{grams.group(1) if grams else '?'} g, "
          f"{gcode.stat().st_size // 1024} KB, Datei {gcode}")
    print("Kopf:\n" + "\n".join(text.splitlines()[:22]))
    print("Ende:\n" + "\n".join(lines[-6:]))
    return 0 if all(checks.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
