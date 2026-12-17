package de.oskar.druckarchiv;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Anycubic-LAN-Handshake (Protokoll-Fakten aus den Community-Projekten
 * chrisfore/anycubic_ha_local und Nino6689/anycubic-lan, MIT; eigene
 * Implementierung):
 *
 * GET http://<drucker>:18910/info liefert u. a. ein 32-Zeichen-Token.
 * Erste Hälfte = Signatur-Schlüssel, zweite Hälfte = AES-128-Schlüssel.
 * POST <ctrlInfoUrl>?ts=…&nonce=…&sign=…&did=… liefert einen
 * AES-128-CBC-verschlüsselten Blob mit den MQTT-Zugangsdaten, die der
 * Drucker selbst herausgibt. Kein eingebettetes Anycubic-Secret und
 * kein Fleet-Zertifikat nötig. Zugangsdaten nur im Speicher halten,
 * nie speichern, nie loggen.
 */
public final class LanProtocol {
    private LanProtocol() { }

    public static String md5Hex(String value) throws Exception {
        MessageDigest md = MessageDigest.getInstance("MD5");
        byte[] digest = md.digest(value.getBytes(StandardCharsets.US_ASCII));
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    /** sign = md5(md5(token[0:16]) + ts + nonce), alles Kleinschreibung. */
    public static String sign(String token, long ts, String nonce)
            throws Exception {
        String keyed = md5Hex(token.substring(0, 16));
        return md5Hex(keyed + ts + nonce);
    }

    /**
     * Entschlüsselt den Credential-Blob aus der /ctrl-Antwort.
     * Schlüssel: ASCII-Bytes von token[16:32]. IV: data.token,
     * auf 16 Bytes gekürzt bzw. mit Nullbytes aufgefüllt.
     * Ergebnis ist JSON mit broker/username/password/deviceId.
     */
    public static String decryptCredentials(String token, String ivSource,
                                            String base64Cipher)
            throws Exception {
        byte[] key = token.substring(16, 32)
                .getBytes(StandardCharsets.US_ASCII);
        byte[] ivRaw = ivSource.getBytes(StandardCharsets.US_ASCII);
        byte[] iv = new byte[16];
        System.arraycopy(ivRaw, 0, iv, 0, Math.min(ivRaw.length, 16));
        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(Cipher.DECRYPT_MODE,
                new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
        byte[] plain = cipher.doFinal(Base64.getDecoder().decode(base64Cipher));
        return new String(plain, StandardCharsets.UTF_8);
    }
}
