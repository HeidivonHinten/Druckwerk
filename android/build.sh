#!/usr/bin/env bash
# Baut die Druckarchiv-APK ohne Gradle: aapt2 + javac + d8 + zipalign + apksigner.
set -euo pipefail
cd "$(dirname "$0")"

export JAVA_HOME="$PWD/tools/jdk"
export PATH="$JAVA_HOME/bin:$PATH"
# Android 16 (API 36): Plattform android-36 + Build-Tools 36.0.0
# (direkt von dl.google.com in tools/sdk gelegt, sdkmanager kommt
# hier nicht durch den Proxy). zipalign -P 16 aligniert native Libs
# auf 16-KB-Seiten (Android 15+/neue Geräte mit 16-KB-Page-Size).
BT="$PWD/tools/sdk/build-tools/36.0.0"
ANDROID_JAR="$PWD/tools/sdk/platforms/android-36/android.jar"
# Eindeutiger Dateiname mit Version: Downloads mit "(1)/(2)"-Suffix
# erkennt des Nutzers Handy nicht als App.
OUT="$PWD/../your_files/druckarchiv-app/DruckWerk-2.10.16.apk"
BUILD="$PWD/build"

python3 prepare_assets.py
python3 make_icon.py
node --check assets/www/parser.js
node --check assets/www/app.js
node --check assets/www/printers.js
node --check assets/www/settings-catalog.js
node --check assets/www/personal-profiles.js
node --check assets/www/slicer.js
node --check assets/www/slicer-presets.js
node --check assets/www/models.js
node --check assets/www/library.js
node --check assets/www/plate.js
node --check assets/www/ha.js
node --check assets/www/generator.js
node --check assets/www/manual.js
node --check assets/www/server.js
node --check assets/www/i18n.js
node --check assets/www/easy.js
node --check assets/www/catalog.js
node --check assets/www/modes.js
node --check assets/www/ui-state.js
node tests/test_ui.js >/dev/null
node tests/test_menu.js >/dev/null
node tests/test_easy.js >/dev/null
node tests/test_printers.js >/dev/null
node tests/test_slicer.js >/dev/null
node tests/test_slicer_layout.js >/dev/null
node tests/test_personal_profiles.js >/dev/null
node tests/test_tablet.js >/dev/null
node tests/test_slicer_big.js >/dev/null
node tests/test_expert.js >/dev/null
node tests/test_parser.js >/dev/null
node tests/test_import.js >/dev/null
node tests/test_plate.js >/dev/null
node tests/test_ha.js >/dev/null
node tests/test_generator.js >/dev/null
node tests/test_testmodels.js >/dev/null
node tests/test_library_contrast.js >/dev/null
node tests/test_manual.js >/dev/null
node tests/test_server.js >/dev/null
node tests/test_i18n.js >/dev/null
node tests/test_catalog.js >/dev/null
node tests/test_modes.js >/dev/null
node tests/test_ui_state.js >/dev/null
node tests/test_audit_2_10_13.js >/dev/null
node tests/test_back.js >/dev/null
node tests/test_performance.js >/dev/null
node tests/test_sync.js >/dev/null
node tests/test_claude_2_10_16.js >/dev/null
# Regressionstest v2.1-Startabsturz: kein Context in Feld-Initialisierern
python3 tests/test_no_context_in_field_init.py >/dev/null
# LAN-Handshake + Kommandos als JVM-Tests mit Mock-Vektoren
mkdir -p build/lantest
"$JAVA_HOME/bin/javac" -encoding UTF-8 -d build/lantest \
  src/de/oskar/druckarchiv/LanProtocol.java \
  src/de/oskar/druckarchiv/LanCommands.java \
  tests/TestLanProtocol.java tests/TestLanCommands.java
# HA-Logik + Token-Verschlüsselung (Testschlüssel statt Keystore)
"$JAVA_HOME/bin/javac" -encoding UTF-8 -cp "$ANDROID_JAR" -d build/lantest \
  src/de/oskar/druckarchiv/HaLogic.java \
  src/de/oskar/druckarchiv/HaStore.java \
  tests/TestHaLogic.java
"$JAVA_HOME/bin/java" -cp "build/lantest:$ANDROID_JAR" TestHaLogic >/dev/null
"$JAVA_HOME/bin/java" -cp build/lantest TestLanProtocol >/dev/null
"$JAVA_HOME/bin/java" -cp build/lantest TestLanCommands >/dev/null
# G-Code-Metadaten (paint_info/Listen-Footer, Claude-Fund)
"$JAVA_HOME/bin/javac" -encoding UTF-8 -d build/lantest \
  src/de/oskar/druckarchiv/GcodeMeta.java tests/TestGcodeMeta.java
"$JAVA_HOME/bin/java" -cp build/lantest TestGcodeMeta >/dev/null
# Lokaler Server: reine Logik (Standard aus, PIN, Pfade, Boot-Regeln)
"$JAVA_HOME/bin/javac" -encoding UTF-8 -d build/lantest \
  src/de/oskar/druckarchiv/ServerLogic.java \
  tests/TestServerLogic.java
"$JAVA_HOME/bin/java" -cp build/lantest TestServerLogic >/dev/null
# Sync-Logik (Adresse/Hash/ID, ohne Android)
"$JAVA_HOME/bin/javac" -encoding UTF-8 -cp "$ANDROID_JAR" -d build/lantest \
  src/de/oskar/druckarchiv/ServerLogic.java \
  src/de/oskar/druckarchiv/SyncLogic.java \
  tests/TestSyncLogic.java
"$JAVA_HOME/bin/java" -cp "build/lantest:$ANDROID_JAR" TestSyncLogic >/dev/null

rm -rf "$BUILD"
mkdir -p "$BUILD/classes" "$BUILD/dex" "$(dirname "$OUT")"

# Ressourcen + Manifest + Assets -> unsigned APK
"$BT/aapt2" compile --dir res -o "$BUILD/res.zip"
"$BT/aapt2" link -o "$BUILD/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml \
  -A assets \
  "$BUILD/res.zip"

# Java -> Klassen -> DEX
find src -name '*.java' > "$BUILD/sources.txt"
"$JAVA_HOME/bin/javac" --release 8 -g:none -encoding UTF-8 \
  -classpath "$ANDROID_JAR" -d "$BUILD/classes" @"$BUILD/sources.txt"
# shellcheck disable=SC2046
"$BT/d8" --lib "$ANDROID_JAR" --min-api 29 --output "$BUILD/dex" \
  $(find "$BUILD/classes" -name '*.class')

# classes.dex in die APK
python3 - "$BUILD/unsigned.apk" "$BUILD/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as z:
    z.write(dex, "classes.dex")
    # Echte Orca-Engine (arm64), unkomprimiert fuer mmap/zipalign
    z.write("jniLibs/arm64-v8a/liborca_jni.so",
            "lib/arm64-v8a/liborca_jni.so", compress_type=zipfile.ZIP_STORED)
PY

# Signatur-Keystore einmalig erzeugen und behalten (für spätere Updates)
if [ ! -f keystore.jks ]; then
  umask 077
  { head -c 24 /dev/urandom | base64 | tr -d '\n'; echo; } > keystore.pass
  chmod 600 keystore.pass
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore keystore.jks -alias druckarchiv \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass:file keystore.pass -keypass:file keystore.pass \
    -dname "CN=Druckarchiv, O=Nutzer, C=DE" >/dev/null 2>&1
  chmod 600 keystore.jks
fi

# .so unkomprimiert auf 16-KB-Seiten alignieren (nicht nur 4 KB wie -p)
"$BT/zipalign" -f -P 16 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"
KS_PASS="$(cat keystore.pass)"
export KS_PASS
# Alle Signatur-Schemata explizit an (Defaults haengen von minSdk ab)
"$BT/apksigner" sign --ks keystore.jks --ks-key-alias druckarchiv \
  --ks-pass env:KS_PASS --key-pass env:KS_PASS \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "$OUT" "$BUILD/aligned.apk"

echo "--- Verifikation ---"
"$BT/zipalign" -c -P 16 4 "$OUT" && echo "zipalign 16-KB-Check: ok"
"$BT/apksigner" verify --verbose "$OUT" > "$BUILD/verify.txt"; head -8 "$BUILD/verify.txt"
# Bei minSdk 29 meldet apksigner oben nur v3 (staerkstes anwendbares
# Schema); mit --min-sdk-version 21 sieht man, dass v1+v2+v3 in der
# APK vorhanden und gueltig sind.
"$BT/apksigner" verify --verbose --min-sdk-version 21 "$OUT" | head -5
"$BT/aapt2" dump badging "$OUT" > "$BUILD/badging.txt"; head -6 "$BUILD/badging.txt"
python3 - "$OUT" <<'PY'
import struct, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
# Native Lib muss 16-KB-seitenaligniert in der APK liegen
for info in z.infolist():
    if info.filename.endswith(".so"):
        assert info.compress_type == zipfile.ZIP_STORED, info.filename
        with open(sys.argv[1], "rb") as f:
            f.seek(info.header_offset)
            hdr = f.read(30)
        nlen, elen = struct.unpack("<HH", hdr[26:30])
        data_off = info.header_offset + 30 + nlen + elen
        print(info.filename, "Datenstart", data_off,
              "mod 16384 =", data_off % 16384)
        assert data_off % 16384 == 0, (info.filename, data_off)
models = [n for n in z.namelist()
          if n.startswith("assets/models/") and n.lower().endswith((".stl", ".3mf"))]
print("Modelle in APK:", len(models))
libs = [n for n in z.namelist() if n.startswith("lib/")]
print("Native Libs:", libs)
assert "lib/arm64-v8a/liborca_jni.so" in libs
for asset in ["assets/orca/resources.zip", "assets/orca/Anycubic.zip",
              "assets/orca/OrcaFilamentLibrary.zip"]:
    assert asset in z.namelist(), asset
print("Orca-Engine + Profile: ok")
assert len(models) == 46, models
names = z.namelist()
for gone in ["assets/www/bambu.js",
             "assets/www/printer-profiles.js"]:
    assert gone not in names, gone
easy = z.read("assets/www/easy.js").decode("utf-8", "ignore")
for platform in ["Printables", "MakerWorld", "Thingiverse",
                 "MyMiniFactory", "Cults3D", "Thangs", "GrabCAD"]:
    assert platform in easy, platform
index = z.read("assets/www/index.html").decode("utf-8", "ignore")
assert "2.10.16" in index
for gone in ["Bambu", "Creality", "Elegoo", "Qidi", "Snapmaker",
             "Flashforge", "Moonraker", "OctoPrint", "PrusaLink"]:
    assert gone not in index, gone
print("Anycubic-only + Plattformen: ok")
bad = z.testzip()
assert bad is None, bad
print("ZIP-Test: ok")
PY
cp "$OUT" "$PWD/../your_files/druckarchiv-app/Druckarchiv.apk"
ls -lh "$OUT"
echo "Fertig: $OUT"
