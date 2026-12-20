package dev.rotur.suite;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.Headers;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Shared Rotur HTTP, session, service-cookie and permission logic for Android. */
public class RoturService {
    public static final String API_BASE = "https://api.rotur.dev";
    public static final String AUTH_BASE = "https://rotur.dev";

    public static final String[] REQUESTED_PERMISSIONS = {
        "account:view", "account:settings", "files:view", "files:manage",
        "mail:read", "mail:send", "notifications:view", "posts:view",
        "friends:view", "validators:generate",
    };

    public static final Map<String, String[]> PERMISSION_PROBES = new LinkedHashMap<>();
    static {
        PERMISSION_PROBES.put("account:view", new String[] { "/v3/me" });
        PERMISSION_PROBES.put("account:settings", new String[] { "/v3/me/privacy" });
        PERMISSION_PROBES.put("account:email", new String[] { "/v3/me/emails" });
        PERMISSION_PROBES.put("files:view", new String[] { "/v3/files/index" });
        PERMISSION_PROBES.put("notifications:view", new String[] { "/v3/notifications" });
        PERMISSION_PROBES.put("friends:view", new String[] { "/v3/friends" });
        PERMISSION_PROBES.put("posts:view", new String[] { "/v2/feed/following?limit=1" });
    }

    public static class HttpResult {
        public int status;
        public byte[] bytes;
        public String text;
        public String contentType;
        public List<String> setCookies = new ArrayList<>();
    }

    private static class Link {
        String code;
        String url;
        long expiresAt;
    }

    private final SharedPreferences prefs;
    private final OkHttpClient client;
    private final Map<String, String> cookies = new LinkedHashMap<>();
    private final SecureRandom random = new SecureRandom();
    private String token;
    private Link link;
    private String gateSession;
    private long gateSessionTime;

    public RoturService(Context context) {
        this.prefs = context.getSharedPreferences("rotur_suite", Context.MODE_PRIVATE);
        this.token = prefs.getString("token", null);
        this.client = new OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(45, TimeUnit.SECONDS)
            .build();
    }

    public OkHttpClient client() { return client; }
    public SecureRandom random() { return random; }

    public synchronized boolean isSignedIn() { return token != null && !token.isEmpty(); }
    public synchronized String currentToken() { return token; }

    public synchronized String getCookie(String host) {
        return cookies.get(host);
    }

    public synchronized boolean hasSession(String host) {
        String value = cookies.get(host);
        return value != null && !value.isEmpty();
    }

    public synchronized void setCookie(String host, String value) {
        cookies.put(host, value);
    }

    public synchronized void updateCookies(String host, List<String> setCookies) {
        if (setCookies == null || setCookies.isEmpty()) return;
        Map<String, String> jar = new LinkedHashMap<>();
        String existing = cookies.get(host);
        if (existing != null) {
            for (String part : existing.split(";\\s*")) {
                int i = part.indexOf('=');
                if (i > 0) jar.put(part.substring(0, i), part.substring(i + 1));
            }
        }
        for (String raw : setCookies) {
            String pair = raw.split(";", 2)[0];
            int i = pair.indexOf('=');
            if (i > 0) jar.put(pair.substring(0, i).trim(), pair.substring(i + 1).trim());
        }
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> e : jar.entrySet()) {
            if (sb.length() > 0) sb.append("; ");
            sb.append(e.getKey()).append('=').append(e.getValue());
        }
        cookies.put(host, sb.toString());
    }

    // ------------------------------------------------------------------ HTTP

    public HttpResult request(String url, String method, Map<String, String> headers, String body, String contentType) throws IOException {
        String verb = (method == null ? "GET" : method).toUpperCase();
        Request.Builder rb = new Request.Builder().url(url);
        if (headers != null) {
            for (Map.Entry<String, String> e : headers.entrySet()) {
                if (e.getKey() == null || e.getValue() == null) continue;
                if (e.getKey().equalsIgnoreCase("Content-Type")) continue;
                rb.header(e.getKey(), e.getValue());
            }
        }
        String ct = contentType;
        if (ct == null && headers != null) {
            for (Map.Entry<String, String> e : headers.entrySet()) {
                if (e.getKey() != null && e.getKey().equalsIgnoreCase("Content-Type")) ct = e.getValue();
            }
        }
        boolean sendsBody = body != null || verb.equals("POST") || verb.equals("PUT") || verb.equals("PATCH");
        if (sendsBody && !verb.equals("GET") && !verb.equals("HEAD")) {
            MediaType mt = ct != null ? MediaType.parse(ct) : MediaType.parse("application/json; charset=utf-8");
            RequestBody reqBody = RequestBody.create(mt, body != null ? body : "");
            rb.method(verb, reqBody);
        } else {
            rb.method(verb, null);
        }
        Response response = null;
        try {
            response = client.newCall(rb.build()).execute();
            HttpResult result = new HttpResult();
            result.status = response.code();
            result.contentType = response.header("Content-Type");
            Headers h = response.headers();
            List<String> sc = h.values("Set-Cookie");
            if (sc != null) result.setCookies.addAll(sc);
            ResponseBody rb2 = response.body();
            result.bytes = rb2 != null ? rb2.bytes() : new byte[0];
            result.text = new String(result.bytes, StandardCharsets.UTF_8);
            return result;
        } finally {
            if (response != null) response.close();
        }
    }

    public static Object parseJson(String text) {
        if (text == null || text.isEmpty()) return null;
        try {
            return new JSONTokener(text).nextValue();
        } catch (Throwable t) {
            return text;
        }
    }

    public static JSONObject resultObject(boolean ok, int status, Object body) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("ok", ok);
            obj.put("status", status);
            obj.put("body", body == null ? JSONObject.NULL : body);
        } catch (Throwable ignored) {}
        return obj;
    }

    public static String encodeURIComponent(String value) {
        try {
            return java.net.URLEncoder.encode(value == null ? "" : value, "UTF-8")
                .replace("+", "%20")
                .replace("%7E", "~");
        } catch (Exception e) {
            return value == null ? "" : value;
        }
    }

    private static String queryString(JSONObject params) {
        if (params == null) return "";
        StringBuilder sb = new StringBuilder();
        Iterator<String> keys = params.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            Object value = params.opt(key);
            if (value == null || value == JSONObject.NULL) continue;
            if (sb.length() > 0) sb.append('&');
            sb.append(encodeURIComponent(key)).append('=').append(encodeURIComponent(String.valueOf(value)));
        }
        return sb.toString();
    }

    // ------------------------------------------------------------------ auth

    public synchronized JSONObject startLink() throws Exception {
        String perms = String.join(",", REQUESTED_PERMISSIONS);
        String url = API_BASE + "/v3/link/code?name=" + encodeURIComponent("Rotur Suite")
            + "&permissions=" + encodeURIComponent(perms);
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Accept", "application/json");
        HttpResult res = request(url, "GET", headers, null, null);
        Object parsed = parseJson(res.text);
        JSONObject data = parsed instanceof JSONObject ? (JSONObject) parsed : new JSONObject();
        String code = data.optString("code", "");
        if (res.status < 200 || res.status >= 300 || code.isEmpty()) {
            String error = data.optString("error", "");
            throw new Exception(!error.isEmpty() ? error : "Rotur could not create a link code (" + res.status + ")");
        }
        Link fresh = new Link();
        fresh.code = code;
        fresh.url = AUTH_BASE + "/auth?link_code=" + encodeURIComponent(code);
        long expiresIn = data.optLong("expires_in", 600);
        fresh.expiresAt = System.currentTimeMillis() + expiresIn * 1000L;
        this.link = fresh;
        JSONObject out = new JSONObject();
        out.put("code", fresh.code);
        out.put("url", fresh.url);
        out.put("expiresAt", fresh.expiresAt);
        return out;
    }

    public synchronized JSONObject pollLink() {
        JSONObject out = new JSONObject();
        try {
            if (link == null) {
                out.put("state", "idle");
                return out;
            }
            if (System.currentTimeMillis() > link.expiresAt) {
                link = null;
                out.put("state", "expired");
                return out;
            }
            String url = API_BASE + "/v3/link/user?code=" + encodeURIComponent(link.code);
            HttpResult res;
            try {
                Map<String, String> headers = new LinkedHashMap<>();
                headers.put("Accept", "application/json");
                res = request(url, "GET", headers, null, null);
            } catch (Exception network) {
                out.put("state", "pending");
                out.put("softError", String.valueOf(network.getMessage()));
                return out;
            }
            if (res.status == 404) {
                out.put("state", "pending");
                return out;
            }
            Object parsed = parseJson(res.text);
            JSONObject data = parsed instanceof JSONObject ? (JSONObject) parsed : new JSONObject();
            if (res.status < 200 || res.status >= 300) {
                link = null;
                String error = data.optString("error", "");
                out.put("state", "error");
                out.put("error", !error.isEmpty() ? error : "Rotur answered " + res.status);
                return out;
            }
            String newToken = data.optString("token", "");
            if (!data.optBoolean("linked", false) || newToken.isEmpty()) {
                out.put("state", "pending");
                return out;
            }
            token = newToken;
            prefs.edit().putString("token", token).apply();
            link = null;
            out.put("state", "linked");
            return out;
        } catch (Throwable t) {
            out.remove("state");
            try {
                out.put("state", "error");
                out.put("error", String.valueOf(t.getMessage()));
            } catch (Throwable ignored) {}
            return out;
        }
    }

    public synchronized void cancelLink() { link = null; }

    public synchronized JSONObject signOut() {
        token = null;
        link = null;
        gateSession = null;
        gateSessionTime = 0;
        cookies.clear();
        prefs.edit().remove("token").apply();
        JSONObject out = new JSONObject();
        try { out.put("signedIn", false); } catch (Throwable ignored) {}
        return out;
    }

    // ------------------------------------------------------------------ API

    public JSONObject apiJson(String apiPath, String method, String bodyString) throws IOException {
        String verb = method == null ? "GET" : method.toUpperCase();
        JSONObject fail = new JSONObject();
        if (!isSignedIn()) {
            try {
                fail.put("ok", false);
                fail.put("status", 403);
                JSONObject err = new JSONObject();
                err.put("code", "auth_missing");
                err.put("error", "Sign in first");
                fail.put("body", err);
            } catch (Throwable ignored) {}
            return fail;
        }
        long started = System.currentTimeMillis();
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + currentToken());
        headers.put("Accept", "application/json");
        String contentType = null;
        if (bodyString != null) contentType = "application/json";
        HttpResult res = request(API_BASE + apiPath, verb, headers, bodyString, contentType);
        Object body = parseJson(res.text);
        JSONObject out = resultObject(res.status >= 200 && res.status < 300, res.status, body);
        try { out.put("ms", System.currentTimeMillis() - started); } catch (Throwable ignored) {}
        return out;
    }

    public JSONObject apiGet(String apiPath) throws IOException {
        return apiJson(apiPath, "GET", null);
    }

    public byte[] apiFetchRaw(String apiPath) throws IOException {
        if (!isSignedIn()) return null;
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + currentToken());
        headers.put("Accept", "*/*");
        HttpResult res = request(API_BASE + apiPath, "GET", headers, null, null);
        return res.status >= 200 && res.status < 300 ? res.bytes : null;
    }

    public String makeValidator(String key) throws Exception {
        String current = currentToken();
        if (current == null) throw new Exception("Sign in first");
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + current);
        headers.put("Accept", "application/json");
        headers.put("Content-Type", "application/json");
        JSONObject payload = new JSONObject();
        payload.put("key", key == null ? "rotur-suite" : key);
        HttpResult res = request(API_BASE + "/v3/validators", "POST", headers, payload.toString(), "application/json");
        Object parsed = parseJson(res.text);
        JSONObject data = parsed instanceof JSONObject ? (JSONObject) parsed : new JSONObject();
        String validator = null;
        for (String candidate : new String[] { "validator", "token", "value" }) {
            if (data.has(candidate) && !data.isNull(candidate)) {
                validator = data.optString(candidate, "");
                if (!validator.isEmpty()) break;
            }
        }
        if (res.status < 200 || res.status >= 300 || validator == null || validator.isEmpty()) {
            String error = data.optString("error", "");
            if (error.isEmpty()) error = data.optString("message", "");
            throw new Exception(!error.isEmpty() ? error : "Rotur refused a validator (" + res.status + ")");
        }
        return validator;
    }

    // ------------------------------------------------------------------ services

    public JSONObject exchangeSession(String host, String key, String authPath) throws Exception {
        String validator = makeValidator(key == null ? "rotur-suite" : key);
        String path = (authPath == null || authPath.isEmpty()) ? "/api/auth" : authPath;
        String origin = "https://" + host;
        String encoded = encodeURIComponent(validator);
        String[][] attempts = new String[][] {
            { "GET", origin + path + "?v=" + encoded, null },
            { "POST", origin + path + "?v=" + encoded, "{}" },
            { "POST", origin + path, new JSONObject().put("validator", validator).toString() },
            { "POST", origin + path, new JSONObject().put("v", validator).toString() },
            { "POST", origin + path, new JSONObject().put("token", validator).toString() },
        };
        String lastError = "The service refused the sign-in";
        for (String[] attempt : attempts) {
            try {
                Map<String, String> headers = new LinkedHashMap<>();
                headers.put("Accept", "application/json");
                if (attempt[2] != null) headers.put("Content-Type", "application/json");
                HttpResult res = request(attempt[1], attempt[0], headers, attempt[2], attempt[2] != null ? "application/json" : null);
                updateCookies(host, res.setCookies);
                Object parsed = parseJson(res.text);
                JSONObject body = parsed instanceof JSONObject ? (JSONObject) parsed : null;
                String sid = null;
                if (body != null) {
                    for (String candidate : new String[] { "session_id", "sessionId", "token" }) {
                        if (body.has(candidate) && !body.isNull(candidate)) {
                            String value = body.optString(candidate, "");
                            if (!value.isEmpty()) { sid = value; break; }
                        }
                    }
                }
                if (res.status >= 200 && res.status < 300 && (hasSession(host) || sid != null)) {
                    if (sid != null && !hasSession(host)) setCookie(host, "session_id=" + sid);
                    JSONObject ok = new JSONObject();
                    ok.put("ok", true);
                    ok.put("host", host);
                    return ok;
                }
                if (body != null && body.has("error") && !body.isNull("error")) {
                    Object err = body.opt("error");
                    if (err instanceof String) lastError = (String) err;
                    else if (err instanceof JSONObject) lastError = ((JSONObject) err).optString("message", lastError);
                }
            } catch (Throwable t) {
                lastError = t.getMessage() != null ? t.getMessage() : lastError;
            }
        }
        throw new Exception(lastError);
    }

    public JSONObject serviceRequest(JSONObject request, boolean forceNoAuth, boolean forceNoCookie) throws Exception {
        if (request == null) request = new JSONObject();
        String url = request.optString("url", "");
        URI uri;
        try {
            uri = new URI(url);
        } catch (Exception e) {
            throw new Exception("Bad service URL");
        }
        if (!"https".equalsIgnoreCase(uri.getScheme())) throw new Exception("Only https services are allowed");
        String host = uri.getHost();
        String method = request.optString("method", "GET").toUpperCase();
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Accept", "application/json");
        JSONObject extra = request.optJSONObject("headers");
        if (extra != null) {
            Iterator<String> keys = extra.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                if (extra.isNull(key)) continue;
                headers.put(key, extra.optString(key, ""));
            }
        }
        boolean auth = !forceNoAuth && (!request.has("auth") || request.optBoolean("auth", true));
        boolean cookie = !forceNoCookie && (!request.has("cookie") || request.optBoolean("cookie", true));
        if (auth && currentToken() != null) headers.put("Authorization", "Bearer " + currentToken());
        if (cookie) {
            String jar = getCookie(host);
            if (jar != null && !jar.isEmpty()) headers.put("Cookie", jar);
        }
        Object bodyValue = request.has("body") ? request.opt("body") : null;
        String bodyString = null;
        if (bodyValue != null && bodyValue != JSONObject.NULL) {
            bodyString = bodyValue instanceof String ? (String) bodyValue : bodyValue.toString();
        }
        String ct = headers.get("Content-Type");
        long started = System.currentTimeMillis();
        HttpResult res = request(url, method, headers, bodyString, ct);
        updateCookies(host, res.setCookies);
        Object body = parseJson(res.text);
        JSONObject out = resultObject(res.status >= 200 && res.status < 300, res.status, body);
        out.put("ms", System.currentTimeMillis() - started);
        return out;
    }

    public String serviceBinary(JSONObject request) throws Exception {
        if (request == null) request = new JSONObject();
        String url = request.optString("url", "");
        URI uri;
        try {
            uri = new URI(url);
        } catch (Exception e) {
            throw new Exception("Bad service URL");
        }
        if (!"https".equalsIgnoreCase(uri.getScheme())) throw new Exception("Only https services are allowed");
        String host = uri.getHost();
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Accept", "*/*");
        if (request.optBoolean("auth", false) && currentToken() != null) {
            headers.put("Authorization", "Bearer " + currentToken());
        }
        String jar = getCookie(host);
        if (jar != null && !jar.isEmpty()) headers.put("Cookie", jar);
        HttpResult res = request(url, "GET", headers, null, null);
        if (res.status < 200 || res.status >= 300) throw new Exception("Image answered " + res.status);
        String ct = res.contentType;
        if (ct == null || ct.isEmpty()) ct = request.optString("type", "image/jpeg");
        return "data:" + ct + ";base64," + Base64.encodeToString(res.bytes, Base64.NO_WRAP);
    }

    public JSONObject mailRequest(JSONObject payload) throws Exception {
        String method = payload == null ? "GET" : payload.optString("method", "GET");
        String path = payload == null ? "" : payload.optString("path", "");
        JSONObject params = payload == null ? null : payload.optJSONObject("params");
        String current = currentToken();
        if (current == null) throw new Exception("Sign in first");
        String url = "https://mail.rotur.dev/api/v1" + path;
        String query = queryString(params);
        if (!query.isEmpty()) url += (url.contains("?") ? "&" : "?") + query;
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + current);
        headers.put("Accept", "application/json");
        HttpResult res = request(url, method, headers, null, null);
        Object body = parseJson(res.text);
        return resultObject(res.status >= 200 && res.status < 300, res.status, body);
    }

    private String sessionFromCookies(List<String> list) {
        if (list == null) return null;
        for (String cookie : list) {
            String pair = cookie.split(";", 2)[0];
            if (pair.startsWith("session_id=")) return pair.substring("session_id=".length());
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("session_id=([^;]+)").matcher(cookie);
            if (m.find()) return m.group(1);
        }
        return null;
    }

    private synchronized String gateSession(boolean force) throws Exception {
        if (!force && gateSession != null && System.currentTimeMillis() - gateSessionTime < 30 * 60 * 1000L) {
            return gateSession;
        }
        String validator = makeValidator("rotur-gate");
        String encoded = encodeURIComponent(validator);
        String gate = "https://gate.rotur.dev";
        String[][] attempts = new String[][] {
            { "GET", gate + "/api/auth?v=" + encoded, null },
            { "POST", gate + "/api/auth?v=" + encoded, "{}" },
            { "POST", gate + "/api/auth", new JSONObject().put("validator", validator).toString() },
            { "POST", gate + "/api/auth", new JSONObject().put("v", validator).toString() },
        };
        String lastError = "Gate refused the sign-in";
        for (String[] attempt : attempts) {
            try {
                Map<String, String> headers = new LinkedHashMap<>();
                headers.put("Accept", "application/json");
                if (attempt[2] != null) headers.put("Content-Type", "application/json");
                HttpResult res = request(attempt[1], attempt[0], headers, attempt[2], attempt[2] != null ? "application/json" : null);
                String fromCookie = sessionFromCookies(res.setCookies);
                Object parsed = parseJson(res.text);
                JSONObject body = parsed instanceof JSONObject ? (JSONObject) parsed : null;
                String found = fromCookie;
                if (found == null && body != null) {
                    if (body.has("session_id") && !body.isNull("session_id")) found = body.optString("session_id", null);
                    if (found == null && body.has("sessionId") && !body.isNull("sessionId")) found = body.optString("sessionId", null);
                }
                if (res.status >= 200 && res.status < 300 && found != null && !found.isEmpty()) {
                    gateSession = found;
                    gateSessionTime = System.currentTimeMillis();
                    return gateSession;
                }
                if (body != null && body.has("error") && !body.isNull("error")) {
                    Object err = body.opt("error");
                    lastError = err instanceof String ? (String) err : String.valueOf(err);
                }
            } catch (Throwable t) {
                lastError = t.getMessage() != null ? t.getMessage() : lastError;
            }
        }
        throw new Exception(lastError);
    }

    public JSONObject gateRequest(JSONObject payload) throws Exception {
        String method = payload == null ? "GET" : payload.optString("method", "GET");
        String path = payload == null ? "" : payload.optString("path", "");
        JSONObject params = payload == null ? null : payload.optJSONObject("params");
        String url = "https://gate.rotur.dev" + path;
        String query = queryString(params);
        if (!query.isEmpty()) url += (url.contains("?") ? "&" : "?") + query;
        String secret = gateSession(false);
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + secret);
        headers.put("Accept", "application/json");
        HttpResult res = request(url, method, headers, null, null);
        if (res.status == 401) {
            secret = gateSession(true);
            headers.put("Authorization", "Bearer " + secret);
            res = request(url, method, headers, null, null);
        }
        Object body = parseJson(res.text);
        return resultObject(res.status >= 200 && res.status < 300, res.status, body);
    }

    // ------------------------------------------------------------------ permissions

    public JSONObject checkPermissions() {
        JSONObject result = new JSONObject();
        try {
            JSONArray requested = new JSONArray();
            for (String p : REQUESTED_PERMISSIONS) requested.put(p);
            JSONArray granted = new JSONArray();
            JSONArray missing = new JSONArray();
            JSONObject errors = new JSONObject();
            if (!isSignedIn()) {
                result.put("signedIn", false);
                result.put("requested", requested);
                result.put("granted", granted);
                result.put("missing", requested);
                result.put("errors", errors);
                return result;
            }
            for (Map.Entry<String, String[]> entry : PERMISSION_PROBES.entrySet()) {
                String permission = entry.getKey();
                String probe = entry.getValue()[0];
                try {
                    JSONObject probeResult = apiGet(probe);
                    if (probeResult.optBoolean("ok")) {
                        if (!contains(granted, permission)) granted.put(permission);
                        continue;
                    }
                    Object body = probeResult.opt("body");
                    String code = null;
                    if (body instanceof JSONObject) {
                        JSONObject b = (JSONObject) body;
                        if (b.has("code")) code = b.optString("code", null);
                        Object err = b.opt("error");
                        if (err instanceof String) {
                            if (code == null) code = (String) err;
                            if (!b.has("code")) errors.put(permission, err);
                        } else if (err instanceof JSONObject && code == null) {
                            code = ((JSONObject) err).optString("code", null);
                        }
                    }
                    int status = probeResult.optInt("status", 0);
                    if (status == 403 || "permission_missing".equals(code) || "forbidden".equals(code) || "insufficient_scope".equals(code)) {
                        if (!contains(missing, permission)) missing.put(permission);
                        if (!errors.has(permission)) {
                            Object err = body instanceof JSONObject ? ((JSONObject) body).opt("error") : null;
                            errors.put(permission, err instanceof String ? err : (code != null ? code : "HTTP " + status));
                        }
                        continue;
                    }
                    errors.put(permission, "HTTP " + status);
                } catch (Throwable t) {
                    errors.put(permission, String.valueOf(t.getMessage()));
                }
            }
            try {
                JSONObject probe = apiGet("/v3/files/index");
                if (probe.optBoolean("ok")) {
                    if (!contains(granted, "files:manage") && !contains(missing, "files:manage")) granted.put("files:manage");
                } else {
                    Object body = probe.opt("body");
                    String code = body instanceof JSONObject ? ((JSONObject) body).optString("code", "") : "";
                    if ((probe.optInt("status", 0) == 403 || "permission_missing".equals(code)) && !contains(missing, "files:manage")) {
                        missing.put("files:manage");
                    }
                }
            } catch (Throwable ignored) {}
            try {
                Map<String, String> headers = new LinkedHashMap<>();
                headers.put("Authorization", "Bearer " + currentToken());
                headers.put("Accept", "application/json");
                HttpResult mail = request("https://mail.rotur.dev/api/v1/me", "GET", headers, null, null);
                Object parsed = parseJson(mail.text);
                JSONObject body = parsed instanceof JSONObject ? (JSONObject) parsed : new JSONObject();
                String code = body.optString("code", "");
                Object err = body.opt("error");
                if (err instanceof JSONObject && code.isEmpty()) code = ((JSONObject) err).optString("code", "");
                if (mail.status >= 200 && mail.status < 300) {
                    if (!contains(granted, "mail:read")) granted.put("mail:read");
                    if (!contains(granted, "mail:send")) granted.put("mail:send");
                } else if ("permission_missing".equals(code) || mail.status == 403) {
                    if (!contains(missing, "mail:read")) missing.put("mail:read");
                    if (!contains(missing, "mail:send")) missing.put("mail:send");
                }
            } catch (Throwable ignored) {}
            try {
                Map<String, String> headers = new LinkedHashMap<>();
                headers.put("Authorization", "Bearer " + currentToken());
                headers.put("Accept", "application/json");
                headers.put("Content-Type", "application/json");
                JSONObject payload = new JSONObject();
                payload.put("key", "rotur-suite-permission-probe");
                HttpResult probe = request(API_BASE + "/v3/validators", "POST", headers, payload.toString(), "application/json");
                Object parsed = parseJson(probe.text);
                JSONObject body = parsed instanceof JSONObject ? (JSONObject) parsed : new JSONObject();
                String code = body.optString("code", "");
                if (probe.status >= 200 && probe.status < 300) {
                    if (!contains(granted, "validators:generate")) granted.put("validators:generate");
                } else if ("permission_missing".equals(code) || probe.status == 403) {
                    if (!contains(missing, "validators:generate")) missing.put("validators:generate");
                }
            } catch (Throwable ignored) {}

            JSONArray missingRequested = new JSONArray();
            for (String p : REQUESTED_PERMISSIONS) if (contains(missing, p)) missingRequested.put(p);
            JSONArray known = new JSONArray();
            for (String key : PERMISSION_PROBES.keySet()) known.put(key);
            result.put("signedIn", true);
            result.put("requested", requested);
            result.put("granted", granted);
            result.put("missing", missingRequested);
            result.put("known", known);
            result.put("errors", errors);
        } catch (Throwable t) {
            try { result.put("error", String.valueOf(t.getMessage())); } catch (Throwable ignored) {}
        }
        return result;
    }

    private static boolean contains(JSONArray array, String value) {
        for (int i = 0; i < array.length(); i++) {
            if (value.equals(array.optString(i))) return true;
        }
        return false;
    }

    public JSONObject identity() {
        try {
            JSONObject me = apiGet("/v3/me");
            if (!me.optBoolean("ok")) return null;
            Object body = me.opt("body");
            if (!(body instanceof JSONObject)) return null;
            JSONObject b = (JSONObject) body;
            JSONObject out = new JSONObject();
            out.put("username", b.has("username") ? b.opt("username") : JSONObject.NULL);
            out.put("displayName", b.has("display_name") ? b.opt("display_name") : JSONObject.NULL);
            return out;
        } catch (Throwable t) {
            return null;
        }
    }
}
