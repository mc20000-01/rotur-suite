package dev.rotur.suite;

import org.json.JSONObject;

import java.util.TimeZone;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/** WebSocket channels for Sable, Games, Reel and Connect (same frames as desktop). */
public class WsChannels {
    private final RoturBridge bridge;
    private final RoturService service;
    private final OkHttpClient client;

    private WebSocket socket;
    private String mode;
    private ScheduledExecutorService pinger;
    private CountDownLatch openLatch;
    private volatile String connectError;
    private volatile boolean opened;

    public WsChannels(RoturBridge bridge, RoturService service) {
        this.bridge = bridge;
        this.service = service;
        this.client = service.client();
    }

    private static String t(String value, String fallback) {
        return value == null || value.isEmpty() ? fallback : value;
    }

    private void stopPing() {
        if (pinger != null) {
            pinger.shutdownNow();
            pinger = null;
        }
    }

    private boolean raw(JSONObject frame) {
        WebSocket ws = socket;
        if (ws == null) return false;
        try {
            return ws.send(frame.toString());
        } catch (Throwable t) {
            return false;
        }
    }

    private void emit(String app, JSONObject msg) {
        bridge.emitEvent(app, msg);
    }

    private JSONObject connectBlocking(String app, String wsMode, String url, final Runnable onOpenAction, final String failMessage) throws Exception {
        close();
        mode = wsMode;
        opened = false;
        connectError = null;
        final CountDownLatch latch = new CountDownLatch(1);
        openLatch = latch;
        Request request = new Request.Builder().url(url).build();
        WebSocket ws = client.newWebSocket(request, new WebSocketListener() {
            @Override public void onOpen(WebSocket webSocket, Response response) {
                socket = webSocket;
                opened = true;
                try { if (onOpenAction != null) onOpenAction.run(); } catch (Throwable ignored) {}
                latch.countDown();
            }

            @Override public void onMessage(WebSocket webSocket, String text) {
                JSONObject msg;
                try {
                    msg = new JSONObject(text);
                } catch (Throwable t) {
                    return;
                }
                if ("connect".equals(wsMode) && "hello".equals(msg.optString("type", ""))) {
                    JSONObject device = new JSONObject();
                    JSONObject auth = new JSONObject();
                    try {
                        device.put("name", "Rotur Connect Android");
                        device.put("os", "android");
                        auth.put("type", "auth");
                        auth.put("client", "agent");
                        auth.put("token", service.currentToken());
                        auth.put("device", device);
                    } catch (Throwable ignored) {}
                    raw(auth);
                    return;
                }
                emit(app, msg);
            }

            @Override public void onClosing(WebSocket webSocket, int code, String reason) {
                try { webSocket.close(1000, null); } catch (Throwable ignored) {}
            }

            @Override public void onClosed(WebSocket webSocket, int code, String reason) {
                if (webSocket == socket) {
                    socket = null;
                    if ("sable".equals(wsMode)) stopPing();
                    if (opened) {
                        JSONObject closed = new JSONObject();
                        try { closed.put("type", "closed"); } catch (Throwable ignored) {}
                        emit(app, closed);
                    }
                    opened = false;
                }
            }

            @Override public void onFailure(WebSocket webSocket, Throwable t, Response response) {
                if (webSocket == socket) {
                    socket = null;
                    if ("sable".equals(wsMode)) stopPing();
                    if (opened) {
                        JSONObject closed = new JSONObject();
                        try { closed.put("type", "closed"); } catch (Throwable ignored) {}
                        emit(app, closed);
                    }
                    opened = false;
                }
                if (connectError == null) connectError = failMessage;
                latch.countDown();
            }
        });
        boolean done = latch.await(25, TimeUnit.SECONDS);
        if (!done) {
            try { ws.cancel(); } catch (Throwable ignored) {}
            throw new Exception(failMessage);
        }
        if (connectError != null) throw new Exception(connectError);
        if (!opened) throw new Exception(failMessage);
        JSONObject out = new JSONObject();
        out.put("ok", true);
        return out;
    }

    public synchronized JSONObject close() {
        stopPing();
        WebSocket ws = socket;
        socket = null;
        if (ws != null) {
            try { ws.close(1000, "bye"); } catch (Throwable ignored) {}
        }
        opened = false;
        return new JSONObject();
    }

    // ---------------------------------------------------------------- sable

    public synchronized JSONObject sableConnect() throws Exception {
        if (socket != null && opened && "sable".equals(mode)) {
            JSONObject out = new JSONObject();
            out.put("ok", true);
            return out;
        }
        final String token = service.currentToken();
        return connectBlocking("sable", "sable", "https://sable.rotur.dev/api/ws", new Runnable() {
            @Override public void run() {
                JSONObject frame = new JSONObject();
                try {
                    frame.put("type", "auth");
                    frame.put("token", token == null ? JSONObject.NULL : token);
                    frame.put("tz", TimeZone.getDefault().getID());
                } catch (Throwable ignored) {}
                raw(frame);
                stopPing();
                pinger = Executors.newSingleThreadScheduledExecutor();
                pinger.scheduleAtFixedRate(new Runnable() {
                    @Override public void run() {
                        JSONObject ping = new JSONObject();
                        try { ping.put("type", "ping"); } catch (Throwable ignored) {}
                        raw(ping);
                    }
                }, 25, 25, TimeUnit.SECONDS);
            }
        }, "Could not connect to Sable");
    }

    public JSONObject sableOpenThread(JSONObject payload) throws Exception {
        JSONObject frame = new JSONObject();
        frame.put("type", "open");
        frame.put("thread", t(payload == null ? null : payload.optString("thread", ""), "main"));
        frame.put("limit", 60);
        if (payload != null && payload.has("before") && !payload.isNull("before")) {
            String before = payload.optString("before", "");
            if (!before.isEmpty()) frame.put("before", before);
        }
        if (!raw(frame)) throw new Exception("Not connected");
        JSONObject out = new JSONObject();
        out.put("ok", true);
        return out;
    }

    public JSONObject sableSend(JSONObject payload) throws Exception {
        JSONObject frame = new JSONObject();
        frame.put("type", "send");
        frame.put("thread", t(payload == null ? null : payload.optString("thread", ""), "main"));
        frame.put("text", payload == null ? "" : payload.optString("text", ""));
        String nonce = payload == null ? null : payload.optString("nonce", "");
        if (nonce == null || nonce.isEmpty()) nonce = System.currentTimeMillis() + "-" + Math.random();
        frame.put("nonce", nonce);
        if (!raw(frame)) throw new Exception("Not connected");
        JSONObject out = new JSONObject();
        out.put("ok", true);
        return out;
    }

    public JSONObject sableStop(JSONObject payload) throws Exception {
        JSONObject frame = new JSONObject();
        frame.put("type", "stop");
        frame.put("thread", t(payload == null ? null : payload.optString("thread", ""), "main"));
        raw(frame);
        JSONObject out = new JSONObject();
        out.put("ok", true);
        return out;
    }

    public JSONObject sableNewThread(JSONObject payload) throws Exception {
        JSONObject frame = new JSONObject();
        frame.put("type", "thread.create");
        Object reqValue = payload == null ? null : payload.opt("request");
        frame.put("request", reqValue == null || reqValue == JSONObject.NULL ? JSONObject.NULL : reqValue);
        frame.put("scope", "personal");
        if (!raw(frame)) throw new Exception("Not connected");
        JSONObject out = new JSONObject();
        out.put("ok", true);
        return out;
    }

    public JSONObject sableClose() {
        close();
        return closeResult();
    }

    // ---------------------------------------------------------------- games

    public synchronized JSONObject gamesConnect() throws Exception {
        final String token = service.currentToken();
        return connectBlocking("games", "games", "https://games.rotur.dev/api/live", new Runnable() {
            @Override public void run() {
                JSONObject frame = new JSONObject();
                try {
                    frame.put("type", "auth");
                    frame.put("token", token == null ? JSONObject.NULL : token);
                } catch (Throwable ignored) {}
                raw(frame);
            }
        }, "Could not connect to Games");
    }

    public JSONObject gamesClose() {
        close();
        return closeResult();
    }

    // ----------------------------------------------------------------- reel

    public synchronized JSONObject reelConnect() throws Exception {
        final String token = service.currentToken();
        return connectBlocking("reel", "reel", "https://api.rotur.dev/status/ws", new Runnable() {
            @Override public void run() {
                JSONObject frame = new JSONObject();
                try {
                    frame.put("type", "auth");
                    frame.put("key", token == null ? JSONObject.NULL : token);
                } catch (Throwable ignored) {}
                raw(frame);
            }
        }, "Could not connect to Rotur presence");
    }

    public JSONObject reelJoin(JSONObject payload) throws Exception {
        JSONObject frame = new JSONObject();
        frame.put("type", "join");
        frame.put("room", payload == null ? "" : payload.optString("room", ""));
        if (!raw(frame)) throw new Exception("Not connected");
        JSONObject out = new JSONObject();
        out.put("ok", true);
        return out;
    }

    public JSONObject reelActivity(JSONObject payload) throws Exception {
        String video = payload == null ? "" : payload.optString("video", "");
        String room = payload == null ? "" : payload.optString("room", "");
        JSONObject activity = new JSONObject();
        activity.put("name", "reel");
        activity.put("url", "https://reel.rotur.dev");
        activity.put("details", video == null || video.isEmpty() ? "Watching a video" : video);
        JSONObject frame = new JSONObject();
        frame.put("type", "add_activity");
        frame.put("activity", activity);
        if (!raw(frame)) throw new Exception("Not connected");
        if (room != null && !room.isEmpty()) {
            JSONObject join = new JSONObject();
            join.put("type", "join");
            join.put("room", room);
            raw(join);
        }
        JSONObject out = new JSONObject();
        out.put("ok", true);
        return out;
    }

    // -------------------------------------------------------------- connect

    public synchronized JSONObject connectWs() throws Exception {
        return connectBlocking("connect", "connect", "https://connect.rotur.dev/ws", null, "Could not connect to Connect");
    }

    private JSONObject closeResult() {
        JSONObject out = new JSONObject();
        try { out.put("ok", true); } catch (Throwable ignored) {}
        return out;
    }
}
