package de.oskar.druckarchiv;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.List;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Minimaler MQTT-3.1.1-Client ohne Fremdbibliotheken: CONNECT,
 * SUBSCRIBE, PUBLISH (QoS 0), PINGREQ, eingehende PUBLISH-Nachrichten.
 * Reicht für Statusanzeige und Druck-Kommandos per LAN-MQTT.
 * Kein Client-Zertifikat nötig: Der Drucker gibt die Zugangsdaten
 * beim LAN-Handshake selbst heraus. Kommandos sendet nur LanClient,
 * und nur nach Bestätigung in der Oberfläche.
 */
public class MqttClient {
    public interface Listener {
        void onMessage(String topic, byte[] payload);
    }

    public static class Options {
        public String host;
        public int port = 1883;
        public boolean tls = false;
        /** true: Server-Zertifikat nicht prüfen (nur LAN-Drucker mit
         *  selbstsigniertem Zertifikat im Heimnetz). */
        public boolean trustAllCerts = false;
        public String clientId = "druckarchiv";
        public String username;
        public String password;
        public int connectTimeoutMs = 8000;
        public int keepAliveSec = 30;
    }

    private final Options opt;
    private final Listener listener;
    private Socket socket;
    private DataInputStream in;
    private OutputStream out;
    private volatile boolean running = false;
    private Thread readerThread;
    private Thread pingThread;
    private int packetId = 1;

    public MqttClient(Options opt, Listener listener) {
        this.opt = opt;
        this.listener = listener;
    }

    public void connect() throws Exception {
        if (opt.tls) {
            SSLContext ctx = SSLContext.getInstance("TLS");
            TrustManager[] trustManagers = null;
            if (opt.trustAllCerts) {
                trustManagers = new TrustManager[]{new X509TrustManager() {
                    @Override public void checkClientTrusted(
                            X509Certificate[] chain, String authType) { }
                    @Override public void checkServerTrusted(
                            X509Certificate[] chain, String authType) { }
                    @Override public X509Certificate[] getAcceptedIssuers() {
                        return new X509Certificate[0];
                    }
                }};
            }
            ctx.init(null, trustManagers, new SecureRandom());
            SSLSocket ssl = (SSLSocket) ctx.getSocketFactory().createSocket();
            ssl.connect(new InetSocketAddress(opt.host, opt.port),
                    opt.connectTimeoutMs);
            ssl.startHandshake();
            socket = ssl;
        } else {
            socket = new Socket();
            socket.connect(new InetSocketAddress(opt.host, opt.port),
                    opt.connectTimeoutMs);
        }
        socket.setTcpNoDelay(true);
        in = new DataInputStream(socket.getInputStream());
        out = socket.getOutputStream();

        // CONNECT-Paket
        ByteArrayOutputStream variable = new ByteArrayOutputStream();
        writeUtf(variable, "MQTT");
        variable.write(4); // Protokoll-Level 3.1.1
        int flags = 0x02; // Clean Session
        if (opt.username != null) flags |= 0x80;
        if (opt.password != null) flags |= 0x40;
        variable.write(flags);
        variable.write((opt.keepAliveSec >> 8) & 0xFF);
        variable.write(opt.keepAliveSec & 0xFF);
        ByteArrayOutputStream payload = new ByteArrayOutputStream();
        writeUtf(payload, opt.clientId);
        if (opt.username != null) writeUtf(payload, opt.username);
        if (opt.password != null) writeUtf(payload, opt.password);
        sendPacket(0x10, concat(variable.toByteArray(), payload.toByteArray()));

        // CONNACK erwarten
        socket.setSoTimeout(opt.connectTimeoutMs);
        Packet connack = readPacket();
        if (connack == null || connack.type != 2 || connack.body.length < 2) {
            throw new IOException("Keine Antwort vom MQTT-Server.");
        }
        int returnCode = connack.body[1] & 0xFF;
        if (returnCode != 0) {
            throw new IOException("MQTT-Anmeldung abgelehnt (Code "
                    + returnCode + ").");
        }
        socket.setSoTimeout(0);
        running = true;
        readerThread = new Thread(new ReaderTask(this), "mqtt-reader");
        readerThread.setDaemon(true);
        readerThread.start();
        pingThread = new Thread(new PingTask(this), "mqtt-ping");
        pingThread.setDaemon(true);
        pingThread.start();
    }

    private static class ReaderTask implements Runnable {
        private final MqttClient client;
        ReaderTask(MqttClient client) { this.client = client; }
        @Override public void run() { client.readLoop(); }
    }

    private static class PingTask implements Runnable {
        private final MqttClient client;
        PingTask(MqttClient client) { this.client = client; }
        @Override public void run() {
            while (client.running) {
                try {
                    Thread.sleep(Math.max(5, client.opt.keepAliveSec / 2) * 1000L);
                    if (client.running) client.sendPacket(0xC0, new byte[0]);
                } catch (Exception e) {
                    return;
                }
            }
        }
    }

    public void subscribe(String topic) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        int id = nextPacketId();
        body.write((id >> 8) & 0xFF);
        body.write(id & 0xFF);
        writeUtf(body, topic);
        body.write(0); // QoS 0
        sendPacket(0x82, body.toByteArray());
    }

    /** QoS-0-Publish für Status-Anfragen und Druck-Kommandos. */
    public void publish(String topic, byte[] payload) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        writeUtf(body, topic);
        body.write(payload);
        sendPacket(0x30, body.toByteArray());
    }

    public boolean isConnected() {
        return running && socket != null && socket.isConnected()
                && !socket.isClosed();
    }

    public void close() {
        running = false;
        try {
            if (out != null) sendPacket(0xE0, new byte[0]);
        } catch (Exception ignored) { }
        try {
            if (socket != null) socket.close();
        } catch (Exception ignored) { }
    }

    private synchronized int nextPacketId() {
        packetId = (packetId % 65535) + 1;
        return packetId;
    }

    private void readLoop() {
        try {
            Packet packet;
            while (running && (packet = readPacket()) != null) {
                if (packet.type == 3) { // PUBLISH
                    int qos = (packet.flags >> 1) & 0x03;
                    int pos = 0;
                    int topicLen = ((packet.body[pos] & 0xFF) << 8)
                            | (packet.body[pos + 1] & 0xFF);
                    pos += 2;
                    String topic = new String(packet.body, pos, topicLen,
                            StandardCharsets.UTF_8);
                    pos += topicLen;
                    if (qos > 0) pos += 2; // Paket-ID überspringen
                    byte[] payload = new byte[packet.body.length - pos];
                    System.arraycopy(packet.body, pos, payload, 0, payload.length);
                    if (listener != null) listener.onMessage(topic, payload);
                }
                // SUBACK/PINGRESP brauchen keine Behandlung.
            }
        } catch (Exception ignored) {
            // Verbindung weg; Aufrufer merkt es über fehlende Daten/Timeout.
        } finally {
            running = false;
        }
    }

    private static class Packet {
        int type;
        int flags;
        byte[] body;
    }

    private Packet readPacket() throws IOException {
        int first = in.read();
        if (first < 0) return null;
        int remaining = 0;
        int multiplier = 1;
        int digit;
        do {
            digit = in.read();
            if (digit < 0) throw new IOException("Verbindung abgebrochen.");
            remaining += (digit & 0x7F) * multiplier;
            multiplier *= 128;
            if (multiplier > 128 * 128 * 128) {
                throw new IOException("Ungültiges MQTT-Paket.");
            }
        } while ((digit & 0x80) != 0);
        byte[] body = new byte[remaining];
        in.readFully(body);
        Packet packet = new Packet();
        packet.type = (first >> 4) & 0x0F;
        packet.flags = first & 0x0F;
        packet.body = body;
        return packet;
    }

    private synchronized void sendPacket(int header, byte[] body)
            throws IOException {
        ByteArrayOutputStream packet = new ByteArrayOutputStream();
        packet.write(header);
        int remaining = body.length;
        do {
            int digit = remaining % 128;
            remaining /= 128;
            if (remaining > 0) digit |= 0x80;
            packet.write(digit);
        } while (remaining > 0);
        packet.write(body);
        out.write(packet.toByteArray());
        out.flush();
    }

    private static void writeUtf(ByteArrayOutputStream out, String value)
            throws IOException {
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        out.write((bytes.length >> 8) & 0xFF);
        out.write(bytes.length & 0xFF);
        out.write(bytes);
    }

    private static byte[] concat(byte[] a, byte[] b) {
        byte[] out = new byte[a.length + b.length];
        System.arraycopy(a, 0, out, 0, a.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
    }

    /** Hilfsliste, falls mehrere Topics abonniert werden. */
    static List<String> topicList(String... topics) {
        List<String> list = new ArrayList<>();
        for (String t : topics) list.add(t);
        return list;
    }
}
