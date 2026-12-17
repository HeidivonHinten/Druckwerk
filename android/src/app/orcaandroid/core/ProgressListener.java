package app.orcaandroid.core;

/** Receives progress from the native Orca core, on the calling thread. */
public interface ProgressListener {
    void onProgress(int percent, String text);
}
