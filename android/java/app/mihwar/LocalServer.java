package app.mihwar;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Gives the files of the app to a browser on the same device, and to nobody else. */
final class LocalServer {
    interface Files {
        /** Throws an IOException when there is no such file. */
        InputStream open(String path) throws IOException;
    }

    /** The browser ties the saved data to this exact address: another port would hide it. */
    static final int PORT = 3000;
    static final String ADDRESS = "http://localhost:" + PORT;
    private static final int MAX_REQUEST_BYTES = 32 * 1024;

    private final Files files;
    private final ServerSocket socket = new ServerSocket();
    private final ExecutorService workers = Executors.newFixedThreadPool(8);

    LocalServer(Files files) throws IOException {
        this.files = files;
        socket.setReuseAddress(true);
        // Only this address: other devices cannot connect.
        socket.bind(new InetSocketAddress(InetAddress.getByAddress(new byte[] {127, 0, 0, 1}), PORT));
        new Thread(this::accept, "server").start();
    }

    void stop() {
        try {
            socket.close();
        } catch (IOException e) {
            // Closed already.
        }
        workers.shutdownNow();
    }

    private void accept() {
        while (!socket.isClosed()) {
            try {
                Socket client = socket.accept();
                workers.execute(() -> answer(client));
            } catch (IOException | java.util.concurrent.RejectedExecutionException e) {
                // Stopped, or a browser that went away. The loop looks which one.
            }
        }
    }

    private void answer(Socket client) {
        try (Socket open = client) {
            open.setSoTimeout(10_000);
            String request = readHead(new BufferedInputStream(open.getInputStream()));
            OutputStream out = open.getOutputStream();
            String[] line = request.split("\r\n", 2)[0].split(" ");
            // A web page elsewhere could point its own name at this device.
            if (!request.toLowerCase(Locale.ROOT).contains("\r\nhost: localhost:" + PORT + "\r\n")) {
                send(out, "403 Forbidden", "text/plain", "no-store", new byte[0], true);
            } else if (line.length != 3 || !(line[0].equals("GET") || line[0].equals("HEAD"))) {
                send(out, "405 Method Not Allowed", "text/plain", "no-store", new byte[0], true);
            } else {
                String path = line[1].split("\\?", 2)[0];
                if (path.equals("/")) path = "/index.html";
                byte[] body;
                try {
                    if (path.contains("..")) throw new IOException(path);
                    body = readAll(files.open(path.substring(1)));
                } catch (IOException e) {
                    send(out, "404 Not Found", "text/plain", "no-store", new byte[0], true);
                    return;
                }
                String cache = path.startsWith("/assets/") ? "max-age=31536000, immutable" : "no-cache";
                send(out, "200 OK", typeOf(path), cache, body, line[0].equals("GET"));
            }
        } catch (IOException e) {
            // The browser closed the connection.
        }
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int end = 0;
        while (end < 4) {
            int next = in.read();
            if (next < 0 || head.size() > MAX_REQUEST_BYTES) throw new IOException("Not a request");
            head.write(next);
            end = next == (end % 2 == 0 ? '\r' : '\n') ? end + 1 : next == '\r' ? 1 : 0;
        }
        return new String(head.toByteArray(), StandardCharsets.ISO_8859_1);
    }

    private static byte[] readAll(InputStream file) throws IOException {
        try (InputStream in = file) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[64 * 1024];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return out.toByteArray();
        }
    }

    private static void send(OutputStream out, String status, String type, String cache, byte[] body, boolean withBody)
            throws IOException {
        String head = "HTTP/1.1 " + status + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Cache-Control: " + cache + "\r\n"
                + "X-Content-Type-Options: nosniff\r\n"
                + "X-Frame-Options: DENY\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.ISO_8859_1));
        if (withBody) out.write(body);
        out.flush();
    }

    private static String typeOf(String path) {
        switch (path.substring(path.lastIndexOf('.') + 1)) {
            case "html": return "text/html; charset=utf-8";
            case "js": return "text/javascript; charset=utf-8";
            case "css": return "text/css; charset=utf-8";
            case "wasm": return "application/wasm";
            case "woff2": return "font/woff2";
            case "woff": return "font/woff";
            default: return "application/octet-stream";
        }
    }
}
