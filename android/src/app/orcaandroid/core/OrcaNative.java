package app.orcaandroid.core;

/**
 * JNI bindings to liborca_jni.so (echte OrcaSlicer/libslic3r-Engine,
 * Android-Port cl1x/Orca-Android v0.1.9, AGPL-3.0; siehe ORCA-ENGINE.md).
 * Klassenname und Paket müssen exakt so bleiben, die JNI-Symbole der
 * Bibliothek sind daran gebunden. Alle Funktionen liefern JSON;
 * Fehler kommen als {"error": "..."}. Alle Aufrufe außer cancel()
 * blockieren und laufen auf einem eigenen Thread.
 */
public final class OrcaNative {
    static {
        System.loadLibrary("orca_jni");
    }

    private OrcaNative() {}

    public static native String init(String resourcesDir, String dataDir, String cacheDir);
    public static native String call(String method, String argsJson);
    public static native String slice(int plate, String gcodeOut, String previewDir,
                                      ProgressListener listener);
    public static native String viewGcode(String gcode, String previewDir,
                                          ProgressListener listener);
    public static native void cancel();
}
