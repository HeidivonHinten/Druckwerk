package de.oskar.druckarchiv;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Ablage der Home-Assistant-Verbindung (Etappe C).
 *
 * Der Long-Lived Token wird mit einem Schlüssel aus dem Android
 * Keystore (AES-256-GCM, Schlüssel verlässt nie den Keystore)
 * verschlüsselt und nur als Chiffretext in den privaten
 * SharedPreferences abgelegt. Entschlüsselt wird ausschließlich in
 * Java, direkt für den Authorization-Header (HaClient). Die
 * Web-Oberfläche bekommt den Token nie zurück – sie erfährt nur
 * „verbunden ja/nein“ und die Adressen. Keine Sicherung, kein Export,
 * kein Log enthält den Token (allowBackup ist ohnehin aus).
 *
 * Die reine Ver-/Entschlüsselung (encryptWith/decryptWith) ist ohne
 * Android testbar (JVM-Test mit eigenem Testschlüssel).
 */
public final class HaStore {
    private static final String PREFS = "ha_bridge";
    private static final String KEY_ALIAS = "druckarchiv_ha_token";
    private static final String P_LOCAL = "local_url";
    private static final String P_REMOTE = "remote_url";
    private static final String P_ACTIVE = "active_url";
    private static final String P_TOKEN = "token_enc";
    private static final String P_WATCH = "watch_config";
    private static final String P_EVENTS = "watch_events";
    private static final int GCM_TAG_BITS = 128;

    private final SharedPreferences prefs;

    public HaStore(Context context) {
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /* ---------- reine Krypto-Logik (JVM-testbar) ---------- */

    /** IV (12 Byte) + Chiffretext, zusammen Base64-fähig. */
    public static byte[] encryptWith(SecretKey key, String plain)
            throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        byte[] body = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        byte[] out = new byte[iv.length + body.length];
        System.arraycopy(iv, 0, out, 0, iv.length);
        System.arraycopy(body, 0, out, iv.length, body.length);
        return out;
    }

    public static String decryptWith(SecretKey key, byte[] blob)
            throws Exception {
        if (blob == null || blob.length <= 12) {
            throw new IllegalArgumentException("leer");
        }
        byte[] iv = new byte[12];
        System.arraycopy(blob, 0, iv, 0, 12);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key,
                new GCMParameterSpec(GCM_TAG_BITS, iv));
        byte[] plain = cipher.doFinal(blob, 12, blob.length - 12);
        return new String(plain, StandardCharsets.UTF_8);
    }

    /* ---------- Keystore-Schlüssel ---------- */

    private SecretKey keystoreKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null))
                    .getSecretKey();
        }
        KeyGenerator gen = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT
                        | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return gen.generateKey();
    }

    /* ---------- Verbindung speichern / lesen / trennen ---------- */

    /**
     * Adressen + (optional) neuen Token speichern. token == null/leer
     * heißt: vorhandenen Token behalten (nur Adresse ändern).
     * Liefert null bei Erfolg oder einen deutschen Fehlertext.
     */
    public String save(String localUrl, String remoteUrl, String token) {
        String local = localUrl == null || localUrl.trim().isEmpty()
                ? "" : HaLogic.normalizeBaseUrl(localUrl);
        String remote = remoteUrl == null || remoteUrl.trim().isEmpty()
                ? "" : HaLogic.normalizeBaseUrl(remoteUrl);
        if (local == null || remote == null) {
            return "Bitte die Adresse prüfen: zuhause z. B. "
                    + "http://192.168.1.10:8123, von fern nur mit "
                    + "https:// (sonst ginge der Token unverschlüsselt "
                    + "durchs Internet).";
        }
        if (local.isEmpty() && remote.isEmpty()) {
            return "Bitte mindestens eine Home-Assistant-Adresse eintragen "
                    + "(zuhause z. B. http://192.168.1.10:8123).";
        }
        SharedPreferences.Editor ed = prefs.edit();
        ed.putString(P_LOCAL, local);
        ed.putString(P_REMOTE, remote);
        if (token != null && !token.trim().isEmpty()) {
            try {
                byte[] blob = encryptWith(keystoreKey(), token.trim());
                ed.putString(P_TOKEN,
                        Base64.encodeToString(blob, Base64.NO_WRAP));
            } catch (Exception e) {
                return "Der Token konnte auf diesem Handy nicht sicher "
                        + "gespeichert werden (Keystore). Es wurde nichts "
                        + "gespeichert.";
            }
        } else if (!hasToken()) {
            return "Bitte den Long-Lived Token eintragen. Du erstellst "
                    + "ihn in Home Assistant unter Profil → Sicherheit → "
                    + "Long-Lived Access Tokens.";
        }
        ed.apply();
        return null;
    }

    public boolean hasToken() {
        String v = prefs.getString(P_TOKEN, "");
        return v != null && !v.isEmpty();
    }

    public boolean isConfigured() {
        return hasToken()
                && (!localUrl().isEmpty() || !remoteUrl().isEmpty());
    }

    public String localUrl() {
        String v = prefs.getString(P_LOCAL, "");
        return v == null ? "" : v;
    }

    public String remoteUrl() {
        String v = prefs.getString(P_REMOTE, "");
        return v == null ? "" : v;
    }

    /** Zuhause-Adresse eingetragen? (für ehrliche Fehlertexte) */
    public boolean hasLocalAddress() {
        return !localUrl().isEmpty();
    }

    /** Fern-Adresse (https) eingetragen? Ohne sie kein Ausweichen
     *  von unterwegs – das meldet der Fehlertext ausdrücklich. */
    public boolean hasRemoteAddress() {
        return !remoteUrl().isEmpty();
    }

    /** Zuletzt erfolgreich erreichte Adresse (für Aktionen ohne Retry). */
    public String activeUrl() {
        String v = prefs.getString(P_ACTIVE, "");
        if (v != null && (v.equals(localUrl()) || v.equals(remoteUrl()))) {
            return v;
        }
        return !localUrl().isEmpty() ? localUrl() : remoteUrl();
    }

    public void setActiveUrl(String url) {
        if (url != null && (url.equals(localUrl())
                || url.equals(remoteUrl()))) {
            prefs.edit().putString(P_ACTIVE, url).apply();
        }
    }

    /**
     * Token entschlüsseln – NUR für den Authorization-Header in
     * HaClient. Nie an die Oberfläche geben, nie loggen.
     * Liefert null, wenn keiner gespeichert/lesbar ist.
     */
    String tokenForRequest() {
        try {
            String enc = prefs.getString(P_TOKEN, "");
            if (enc == null || enc.isEmpty()) return null;
            return decryptWith(keystoreKey(),
                    Base64.decode(enc, Base64.NO_WRAP));
        } catch (Exception e) {
            return null;
        }
    }

    /** Trennen: Token + Adressen + Wächter-Konfiguration löschen. */
    public void clear() {
        prefs.edit().clear().apply();
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) ks.deleteEntry(KEY_ALIAS);
        } catch (Exception ignored) { }
    }

    /* ---------- Hintergrund-Wächter (nur Entitäten, kein Token) ---------- */

    public void saveWatchConfig(String json) {
        prefs.edit().putString(P_WATCH, json == null ? "" : json).apply();
    }

    public String watchConfig() {
        String v = prefs.getString(P_WATCH, "");
        return v == null ? "" : v;
    }

    /** Ereignisse des Hintergrund-Checks für Verlauf/Aktualisierung,
     *  sobald die App wieder offen ist (JSON-Array als Text). */
    public void saveWatchEvents(String json) {
        prefs.edit().putString(P_EVENTS, json == null ? "" : json).apply();
    }

    public String watchEvents() {
        String v = prefs.getString(P_EVENTS, "");
        return v == null ? "" : v;
    }
}
