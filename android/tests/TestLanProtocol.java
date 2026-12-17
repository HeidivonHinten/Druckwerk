import de.oskar.druckarchiv.LanProtocol;

/**
 * Mock-Test für den LAN-Handshake (Signatur + AES-Entschlüsselung).
 * Testvektoren mit openssl erzeugt, keine echten Zugangsdaten.
 * Läuft auf der JVM: javac + java, siehe build.sh.
 */
public class TestLanProtocol {
    public static void main(String[] args) throws Exception {
        String token = "0123456789abcdeffedcba9876543210";
        String sign = LanProtocol.sign(token, 1754640000000L, "Ab3xY9");
        check("Signatur", "11ad2b74fd6c48c4d0c370b502eb3343".equals(sign));

        String cipher = "IvyCKVFsHXMBBONzlVLC3qT5meHil4LWJW2qzGTwPIFwjJYZM16dR6b/MlhXVOBhnQsBcqfRBBrLEjSOFAwpaXK+ml+lLlm6Vj/rRBnz31mbSYQOnANiPr+CkRq2NNWjj5Fo8yVMiL2+8xGcuuE9hibZEagDT8IlakkJo93Hl/MO4wjSlVZ23i1NbM6ZCSf+";
        String plain = LanProtocol.decryptCredentials(token, "ivsource123", cipher);
        check("Entschlüsselung Broker", plain.contains("mqtts://192.168.1.50:9883"));
        check("Entschlüsselung Nutzer", plain.contains("printer-user"));
        check("Entschlüsselung deviceId",
                plain.contains("372d94454cf5d746d07a8100df8674aa"));

        // Falsches Token muss fehlschlagen (Padding/JSON), nicht still liefern
        boolean failed = false;
        try {
            String bad = LanProtocol.decryptCredentials(
                    "ffffffffffffffff0000000000000000", "ivsource123", cipher);
            failed = !bad.contains("printer-user");
        } catch (Exception e) {
            failed = true;
        }
        check("Falsches Token wird erkannt", failed);

        System.out.println("LAN-Protokoll-Test: alle Prüfungen ok");
    }

    private static void check(String name, boolean ok) {
        System.out.println((ok ? "OK  " : "FEHLER ") + name);
        if (!ok) System.exit(1);
    }
}
