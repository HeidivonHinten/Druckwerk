#!/usr/bin/env python3
"""Generiert assets/www/slicer-presets.js aus den Anycubic-Profilen,
die in der Engine stecken (assets/orca/Anycubic.zip, AGPL-3.0).
Nur die Keys aus dem Schema in slicer.js werden übernommen,
Vererbung (inherits) wird aufgelöst. Für den Kobra S1 enthält das
Profilpaket nur „0.20mm Standard“; die anderen Schichthöhen sind
daraus abgeleitet (nur Schichthöhe + erste Schicht geändert) und
als derived markiert.
"""
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).parent
ZIP = ROOT / "assets/orca/Anycubic.zip"
OUT = ROOT / "assets/www/slicer-presets.js"

# Schema-Keys + Typen aus slicer.js lesen (eine Quelle der Wahrheit)
src = (ROOT / "assets/www/slicer.js").read_text(encoding="utf-8")
FIELDS = re.findall(r"\['([a-z0-9_]+)',\s*'[^']*',\s*'[a-z]+',\s*'(num|pct|accel|check|select)'", src)
FIELD_TYPE = dict(FIELDS)
assert len(FIELDS) >= 90, len(FIELDS)


def load_profiles(zf):
    profiles = {}  # (category, stem) -> dict
    for name in zf.namelist():
        m = re.match(r"Anycubic/(process|filament|machine)/(.+)\.json$", name)
        if m:
            profiles[(m.group(1), m.group(2))] = json.loads(
                zf.read(name).decode("utf-8"))
    # Orca-Filamentbibliothek (Engine-Baseline für i3 Mega S)
    lib = ROOT / "assets/orca/OrcaFilamentLibrary.zip"
    with zipfile.ZipFile(lib) as lzf:
        for name in lzf.namelist():
            m = re.match(r"OrcaFilamentLibrary/filament/(.+)\.json$", name)
            if m:
                profiles[("filament", m.group(1))] = json.loads(
                    lzf.read(name).decode("utf-8"))
    return profiles


def resolve(profiles, category, stem, seen=None):
    seen = seen or set()
    if stem in seen:
        return {}
    seen.add(stem)
    data = profiles.get((category, stem))
    if data is None:
        raise KeyError(f"Profil fehlt: {category}/{stem}")
    merged = {}
    parent = data.get("inherits")
    if parent:
        merged.update(resolve(profiles, category, parent, seen))
    merged.update(data)
    return merged


def normalize(key, raw):
    if raw is None:
        return ""
    if isinstance(raw, list):
        raw = raw[0] if raw else ""
    v = str(raw).strip()
    if v in ("", "nil", "null"):
        return ""
    t = FIELD_TYPE[key]
    if t == "pct":
        v = v.rstrip("%")
    if t == "check":
        return "1" if v in ("1", "true", "True") else "0"
    if t in ("num", "pct"):
        try:
            n = float(v.replace(",", "."))
        except ValueError:
            return ""
        return str(int(n)) if n == int(n) else repr(n)
    return v


def values_for(profiles, category, stem):
    resolved = resolve(profiles, category, stem)
    out = {}
    for key in FIELD_TYPE:
        if key in resolved:
            v = normalize(key, resolved[key])
            if v != "":
                out[key] = v
    return out


def process_preset(pid, label, engine_name, values, base_values=None,
                   derived=False):
    return {
        "id": pid, "label": label, "engineName": engine_name,
        "derived": derived, "values": values,
        "baseValues": base_values if base_values is not None else values,
    }


def main():
    with zipfile.ZipFile(ZIP) as zf:
        profiles = load_profiles(zf)

    # --- Kobra S1: nur 0.20 Standard echt, Rest abgeleitet ---
    s1_base_name = "0.20mm Standard @Anycubic Kobra S1 0.4 nozzle"
    s1_base = values_for(profiles, "process", s1_base_name)
    s1_presets = []
    for pid, label, layer in [
        ("s1-012", "0,12 fein", "0.12"),
        ("s1-016", "0,16", "0.16"),
        ("s1-020", "0,20 Standard (Anycubic)", None),
        ("s1-024", "0,24", "0.24"),
        ("s1-028", "0,28 schnell", "0.28"),
    ]:
        if layer is None:
            s1_presets.append(process_preset(pid, label, s1_base_name, s1_base))
        else:
            vals = dict(s1_base)
            vals["layer_height"] = layer
            vals["initial_layer_print_height"] = str(
                min(0.2, float(layer))).rstrip("0").rstrip(".") \
                if float(layer) < 0.2 else "0.2"
            s1_presets.append(process_preset(
                pid, label, s1_base_name, vals, base_values=s1_base,
                derived=True))

    # --- Kobra 3 V2: echte Presets aus dem Paket ---
    k3_presets = []
    for stem, label in [
        ("0.08mm Standard @Anycubic Kobra 3 V2 0.4 nozzle", "0,08 fein"),
        ("0.12mm Standard @Anycubic Kobra 3 V2 0.4 nozzle", "0,12 Standard"),
        ("0.12mm High Quality @Anycubic Kobra 3 V2 0.4 nozzle", "0,12 High Quality"),
        ("0.16mm Standard @Anycubic Kobra 3 V2 0.4 nozzle", "0,16 Standard"),
        ("0.16mm High Quality @Anycubic Kobra 3 V2 0.4 nozzle", "0,16 High Quality"),
        ("0.20mm Standard @Anycubic Kobra 3 V2 0.4 nozzle", "0,20 Standard"),
        ("0.20mm High Quality @Anycubic Kobra 3 V2 0.4 nozzle", "0,20 High Quality"),
        ("0.24mm Standard @Anycubic Kobra 3 V2 0.4 nozzle", "0,24 Standard"),
        ("0.28mm Standard @Anycubic Kobra 3 V2 0.4 nozzle", "0,28 Standard"),
    ]:
        vals = values_for(profiles, "process", stem)
        pid = "k3-" + stem.split(" ")[0].replace(".", "")
        if "High Quality" in stem:
            pid += "-hq"
        k3_presets.append(process_preset(pid, label, stem, vals))

    # --- i3 Mega S ---
    i3_presets = []
    for stem, label in [
        ("0.15mm Optimal @Anycubic i3MegaS", "0,15 Optimal"),
        ("0.20mm Standard @Anycubic i3MegaS", "0,20 Standard"),
        ("0.30mm Draft @Anycubic i3MegaS", "0,30 Draft"),
    ]:
        vals = values_for(profiles, "process", stem)
        i3_presets.append(process_preset(
            "i3-" + stem.split(" ")[0].replace(".", ""), label, stem, vals))

    # --- Filamente ---
    def filaments(stem_template, engine_template):
        out = {}
        for mat in ["PETG", "PLA", "ABS", "TPU"]:
            stem = stem_template.format(mat=mat)
            out[mat] = {
                "engineName": engine_template.format(mat=mat),
                "values": values_for(profiles, "filament", stem),
            }
        return out

    data = {
        "s1": {
            "label": "Kobra S1 Combo",
            "enginePrinter": "Anycubic Kobra S1 0.4 nozzle",
            "defaultPreset": "s1-028",
            "process": s1_presets,
            "filaments": filaments(
                "Anycubic {mat} @Anycubic Kobra S1 0.4 nozzle",
                "Anycubic {mat} @Anycubic Kobra S1 0.4 nozzle"),
        },
        "k3v2": {
            "label": "Kobra 3 V2",
            "enginePrinter": "Anycubic Kobra 3 V2 0.4 nozzle",
            "defaultPreset": "k3-028mm",
            "process": k3_presets,
            "filaments": filaments(
                "Anycubic {mat} @Anycubic Kobra 3 V2 0.4 nozzle",
                "Anycubic {mat} @Anycubic Kobra 3 V2 0.4 nozzle"),
        },
        "i3": {
            "label": "i3 Mega S",
            "enginePrinter": "Anycubic i3 Mega S 0.4 nozzle",
            "defaultPreset": "i3-020mm",
            "process": i3_presets,
            "filaments": filaments(
                "Generic {mat} @System",
                "Generic {mat} @System"),
        },
    }

    # Bericht: welche Schema-Keys fehlen in welchem Preset?
    for printer, cfg in data.items():
        for preset in cfg["process"]:
            missing = [k for k in FIELD_TYPE
                       if k not in preset["values"]
                       and k not in ("nozzle_temperature", "hot_plate_temp")]
            fil_missing = []
            print(printer, preset["label"], "Werte:",
                  len(preset["values"]), "fehlend:", missing)
        for mat, fil in cfg["filaments"].items():
            print(printer, mat, "Filament-Werte:", len(fil["values"]),
                  fil["values"].get("nozzle_temperature"),
                  fil["values"].get("hot_plate_temp"))

    js = ("'use strict';\n"
          "/* Generiert von gen_slicer_presets.py aus den Anycubic-\n"
          "   Profilen der Engine (AGPL-3.0). Nicht von Hand ändern. */\n"
          "var SLICER_PRESETS = " +
          json.dumps(data, ensure_ascii=False, indent=1) + ";\n"
          "if (typeof module !== 'undefined' && module.exports) {\n"
          "  module.exports = SLICER_PRESETS;\n}\n")
    OUT.write_text(js, encoding="utf-8")
    print("geschrieben:", OUT, len(js), "Bytes")


if __name__ == "__main__":
    main()
