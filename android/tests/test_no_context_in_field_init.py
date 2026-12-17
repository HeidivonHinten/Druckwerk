#!/usr/bin/env python3
"""Regressionstest zum v2.1/v2.1.1-Startabsturz.

Feld-Initialisierer laufen im Konstruktor, bevor Android
attachBaseContext() aufruft. Wer dort Context nutzt
(getSharedPreferences, getFilesDir, getSystemService, Keystore,
WebView, JobScheduler, NotificationManager oder `new X(this)`),
stürzt beim Start mit NullPointerException ab
(HaStore -> HaClient -> MainActivity.<init>).

Dieser Test prüft alle Activity-/Service-/Provider-Klassen:
Kein Feld-Initialisierer darf Context anfassen oder `this`
an einen Konstruktor geben. Konstanten und reine Java-Objekte
(HashSet, SecureRandom, ...) sind ok.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "de" / "oskar" / "druckarchiv"

CONTEXT_CALLS = [
    "getSharedPreferences", "getFilesDir", "getCacheDir",
    "getSystemService", "getApplicationContext", "getBaseContext",
    "getResources", "getAssets", "getPackageManager",
    "KeyStore", "AndroidKeyStore", "new WebView",
    "JobScheduler", "NotificationManager", "getWindow",
    "getContentResolver", "getSharedPreferences",
]

# Feld-Deklaration mit Initialisierer auf Klassenebene:
# Einrückung 4 Leerzeichen, endet mit ;, kein Methoden-Kopf.
FIELD_RE = re.compile(
    r"^    (?=\S)(?:private|protected|public)?\s*"
    r"(?:static\s+)?(?:final\s+)?(?:volatile\s+)?"
    r"[\w<>\[\].]+\s+\w+\s*=\s*(.+);$"
)
COMPONENT_RE = re.compile(
    r"extends\s+(Activity|JobService|Service|BroadcastReceiver|"
    r"ContentProvider)\b"
)


def strip_comments(text):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    text = re.sub(r"//[^\n]*", "", text)
    return text


def main():
    failures = []
    checked = 0
    for path in sorted(SRC.glob("*.java")):
        text = strip_comments(path.read_text(encoding="utf-8"))
        if not COMPONENT_RE.search(text):
            continue
        checked += 1
        for lineno, line in enumerate(text.splitlines(), 1):
            m = FIELD_RE.match(line)
            if not m:
                continue
            init = m.group(1)
            if re.search(r"\bnew\s+\w+\s*\(\s*this\b", init):
                failures.append(
                    "%s:%d Feld-Initialisierer gibt `this` weiter: %s"
                    % (path.name, lineno, line.strip()))
            for call in CONTEXT_CALLS:
                if call in init:
                    failures.append(
                        "%s:%d Feld-Initialisierer nutzt %s: %s"
                        % (path.name, lineno, call, line.strip()))
        # Auch kein expliziter Konstruktor mit Context-Zugriff.
        for m in re.finditer(
                r"public\s+" + path.stem + r"\s*\([^)]*\)\s*\{([^}]*)\}",
                text):
            body = m.group(1)
            for call in CONTEXT_CALLS:
                if call in body:
                    failures.append(
                        "%s Konstruktor nutzt %s" % (path.name, call))
    if checked == 0:
        print("FEHLER: keine Komponenten-Klassen gefunden")
        return 1
    if failures:
        print("FEHLER: Context-Nutzung vor attachBaseContext:")
        for f in failures:
            print(" -", f)
        return 1
    print("OK: %d Komponenten-Klassen, kein Context in "
          "Feld-Initialisierern/Konstruktoren" % checked)
    return 0


if __name__ == "__main__":
    sys.exit(main())
