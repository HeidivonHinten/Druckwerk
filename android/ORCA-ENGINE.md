# Orca-Engine in der Druckarchiv-App — Herkunft und Lizenz

Stand: 2026-12-15, App v1.2 (Etappe 1+2: Engine + Slicer-Oberfläche).

## Was eingebaut ist

- `jniLibs/arm64-v8a/liborca_jni.so` (23.349.248 Bytes): echte
  OrcaSlicer-`libslic3r`-Engine (OrcaSlicer 2.5.0-dev, Commit
  `2769b12ce702f32a2aed72ee9c0d6a5946bf229a`) mit JNI-JSON-Brücke.
- `assets/orca/resources.zip`, `assets/orca/Anycubic.zip`,
  `assets/orca/OrcaFilamentLibrary.zip`: Engine-Ressourcen und
  Anycubic-/Filament-Profile (u. a. Kobra S1, Kobra 3 V2, i3 Mega S).

## Herkunft (verifiziert)

- Quelle: Release-APK `orca-android-0.1.9.apk` des Open-Source-Projekts
  cl1x/Orca-Android, https://github.com/cl1x/Orca-Android/releases/tag/v0.1.9
- SHA-256 der Release-APK laut mitgelieferter `.sha256`-Datei:
  `2ce06a4b640f39c25ef704fd642d9e5b98362c8dd200faaca2f3525d273c37e6`
  (lokal geprüft: OK). Die benötigten Dateien wurden daraus entnommen;
  Download und Prüfsumme liegen unter `orca-engine/`.
- Warum kein Eigenbau: Ein libslic3r-Superbuild (Boost/TBB/CGAL/OCCT/
  OpenCV …) braucht erfahrungsgemäß ~1 Stunde auf starker Hardware und
  viel RAM; diese VM hat 4 Kerne und wenig freien RAM. Der Port ist
  quelloffen, seine CI-/Release-Herkunft ist dokumentiert, die Engine
  ist unverändertes Upstream-OrcaSlicer plus dünne JNI-Brücke.
  Eigenbau aus den Quellen bleibt als späterer Schritt möglich
  (`android/scripts/build.sh` im Port-Repo, NDK 28.2).

## Lizenz

- Orca-Android, OrcaSlicer/libslic3r und Profile: **AGPL-3.0**.
  Drittkomponenten mit eigenen Lizenzen (Boost BSL, TBB/OpenCV
  Apache-2.0, CGAL GPL/LGPL, OCCT LGPL+Exception u. a.), Details in
  `THIRD_PARTY_NOTICES.md` des Port-Repos.
- Die App ist für des Nutzers private Nutzung auf seinem eigenen Handy
  gebaut. Rein private Nutzung ohne Weitergabe löst keine
  AGPL-Offenlegungspflicht aus.
- **Bei Weitergabe der APK an andere** (auch kostenlos) muss das
  kombinierte Werk als Ganzes unter AGPL-3.0 stehen und der
  korrespondierende Quellcode (App + Brücke + Build-Skripte +
  Verweis auf die Engine-Quelle) bereitgestellt werden.
  „OrcaSlicer“/„Anycubic“ sind Marken der jeweiligen Inhaber;
  diese App ist kein offizielles Produkt.
- Anycubic Slicer Next (des Nutzers Referenz) ist selbst ein
  OrcaSlicer-Fork (ANYCUBIC-3D/AnycubicSlicerNext, AGPL-3.0);
  Profile und Begriffe in der Slicer-Oberfläche folgen ihm.

## Grenzen

- Nur arm64-v8a, Android 10+ (minSdk 29 wegen der Engine).
- Engine ist ein junger Community-Port (v0.1.9, ein Entwickler,
  „as is“). G-Code vor langen Drucken prüfen, erste Schicht beobachten.
- ACE-Mehrfarbdruck ist noch nicht umgesetzt (Slot-Auswahl wird
  gespeichert), Drucker-Verbindung (Cloud/LAN) ist Etappe 3.
