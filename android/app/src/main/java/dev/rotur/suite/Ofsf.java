package dev.rotur.suite;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;

/** Android port of shared/ofsf.mjs: the OriginFS (OFSF) file-system client. */
public class Ofsf {
    public static final String FOLDER = ".folder";

    private final RoturService service;
    private List<JSONArray> entriesCache;
    private long entriesTime;

    public Ofsf(RoturService service) {
        this.service = service;
    }

    public static String newUuid() {
        return CryptoUtil.hex(CryptoUtil.randomBytes(16));
    }

    public static String normalizeLocation(String location) {
        String value = location == null ? "" : location;
        while (value.endsWith("/") && value.length() > 0) value = value.substring(0, value.length() - 1);
        return value.toLowerCase();
    }

    public static String entryPath(JSONArray entry) {
        String type = entry.optString(0, "");
        String name = entry.optString(1, "");
        String location = normalizeLocation(entry.optString(2, ""));
        return location + "/" + name.toLowerCase() + (FOLDER.equals(type) ? "" : type.toLowerCase());
    }

    public static boolean isFolder(JSONArray entry) {
        return entry != null && FOLDER.equals(entry.optString(0, ""));
    }

    public static String encodePath(String path) {
        StringBuilder sb = new StringBuilder();
        String[] parts = path.split("/", -1);
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) sb.append('/');
            sb.append(RoturService.encodeURIComponent(parts[i]));
        }
        return sb.toString();
    }

    private static String fail(JSONObject result, String fallback) {
        Object body = result.opt("body");
        String message = fallback;
        if (body instanceof JSONObject) {
            JSONObject b = (JSONObject) body;
            Object err = b.opt("error");
            if (err instanceof String && !((String) err).isEmpty()) message = (String) err;
            else if (b.has("payload") && !b.isNull("payload")) message = b.optString("payload", fallback);
        }
        return message;
    }

    private static String rootFromIndex(JSONObject index, String username) {
        if (index == null) return null;
        List<String> clean = new ArrayList<>();
        Iterator<String> keys = index.keys();
        while (keys.hasNext()) {
            String key = keys.next().replaceAll("(?i)\\.folder$", "").toLowerCase();
            clean.add(key);
        }
        List<String> top = new ArrayList<>();
        for (String item : clean) {
            if (item.startsWith("origin/") && item.split("/").length == 3) top.add(item);
        }
        Collections.sort(top);
        if (username != null && !username.isEmpty()) {
            String wanted = username.toLowerCase();
            for (String item : top) {
                String[] parts = item.split("/");
                if (parts[parts.length - 1].equals(wanted)) return item;
            }
        }
        return top.isEmpty() ? null : top.get(0);
    }

    public JSONObject fileRoot() throws Exception {
        JSONObject result = service.apiGet("/v3/files/path-index");
        if (!result.optBoolean("ok")) throw new Exception(fail(result, "Rotur refused to read your files"));
        Object bodyValue = result.opt("body");
        JSONObject body = bodyValue instanceof JSONObject ? (JSONObject) bodyValue : new JSONObject();
        JSONObject index = body.optJSONObject("index");
        String username = body.has("username") && !body.isNull("username") ? body.optString("username", null) : null;
        String root = body.has("root") && !body.isNull("root") ? body.optString("root", null) : null;
        if (root == null || root.isEmpty()) root = rootFromIndex(index, username);
        JSONObject out = new JSONObject();
        out.put("root", root == null ? JSONObject.NULL : root);
        out.put("username", username == null ? JSONObject.NULL : username);
        out.put("index", index == null ? JSONObject.NULL : index);
        return out;
    }

    public List<JSONArray> allEntries() throws Exception {
        return allEntries(false);
    }

    public synchronized List<JSONArray> allEntries(boolean force) throws Exception {
        if (!force && entriesCache != null && System.currentTimeMillis() - entriesTime < 30000) return entriesCache;
        JSONObject result = service.apiGet("/v3/files/index");
        if (!result.optBoolean("ok")) throw new Exception(fail(result, "Rotur refused to list your files"));
        Object body = result.opt("body");
        JSONArray files = null;
        if (body instanceof JSONObject) {
            JSONObject b = (JSONObject) body;
            Object f = b.opt("files");
            if (f instanceof JSONArray) files = (JSONArray) f;
        } else if (body instanceof JSONArray) {
            files = (JSONArray) body;
        }
        List<JSONArray> entries = new ArrayList<>();
        if (files == null) {
            entriesCache = entries;
            entriesTime = System.currentTimeMillis();
            return entries;
        }
        if (files.length() > 0 && files.opt(0) instanceof JSONArray) {
            for (int i = 0; i < files.length(); i++) {
                JSONArray item = files.optJSONArray(i);
                if (item != null) entries.add(item);
            }
        } else {
            for (int i = 0; i + 14 <= files.length(); i += 14) {
                JSONArray entry = new JSONArray();
                for (int k = 0; k < 14; k++) {
                    Object value = files.opt(i + k);
                    entry.put(value == null ? JSONObject.NULL : value);
                }
                entries.add(entry);
            }
        }
        entriesCache = entries;
        entriesTime = System.currentTimeMillis();
        return entries;
    }

    public synchronized void invalidateEntries() {
        entriesCache = null;
        entriesTime = 0;
    }

    public JSONObject applyChanges(JSONArray changes) throws Exception {
        String[] bodies = new String[3];
        bodies[0] = new JSONObject().put("updates", changes).toString();
        bodies[1] = changes.toString();
        bodies[2] = new JSONObject().put("payload", changes).toString();
        JSONObject last = null;
        for (String body : bodies) {
            last = service.apiJson("/v3/files", "POST", body);
            if (last.optBoolean("ok")) {
                invalidateEntries();
                return last;
            }
            if (last.optInt("status", 0) != 400) break;
        }
        throw new Exception(fail(last == null ? new JSONObject() : last, "Rotur refused that file change"));
    }

    public List<JSONArray> childrenOf(List<JSONArray> entries, String location) {
        String wanted = normalizeLocation(location);
        List<JSONArray> out = new ArrayList<>();
        for (JSONArray entry : entries) {
            if (normalizeLocation(entry.optString(2, "")).equals(wanted)) out.add(entry);
        }
        return out;
    }

    public JSONArray ensureFolder(String root, String[] segments) throws Exception {
        String location = normalizeLocation(root);
        for (String raw : segments) {
            String name = raw.toLowerCase();
            List<JSONArray> entries = allEntries();
            JSONArray existing = null;
            for (JSONArray entry : childrenOf(entries, location)) {
                if (FOLDER.equals(entry.optString(0, "")) && entry.optString(1, "").toLowerCase().equals(name)) {
                    existing = entry;
                    break;
                }
            }
            if (existing == null) {
                String uuid = newUuid();
                long now = System.currentTimeMillis();
                JSONArray entry = new JSONArray();
                entry.put(FOLDER).put(name).put(location).put("[]").put(JSONObject.NULL)
                    .put(0).put(0).put(now).put(now).put(now).put("").put(0).put(new JSONArray()).put(uuid);
                JSONObject change = new JSONObject();
                change.put("command", "UUIDa");
                change.put("uuid", uuid);
                change.put("dta", entry);
                applyChanges(new JSONArray().put(change));
            }
            location = location + "/" + name;
        }
        JSONArray out = new JSONArray();
        out.put(location);
        return out;
    }

    public JSONArray entryAtPath(String path) throws Exception {
        JSONObject result = service.apiGet("/v3/files/by-path/" + encodePath(normalizeLocation(path)));
        if (result.optInt("status", 0) == 404) return null;
        if (!result.optBoolean("ok")) throw new Exception(fail(result, "Rotur refused to read that file"));
        Object body = result.opt("body");
        if (body instanceof JSONObject) {
            Object file = ((JSONObject) body).opt("file");
            if (file instanceof JSONArray) return (JSONArray) file;
        }
        if (body instanceof JSONArray) return (JSONArray) body;
        return null;
    }

    public byte[] readBytes(String path) throws Exception {
        JSONArray entry = entryAtPath(path);
        if (entry == null) return null;
        Object value = entry.opt(3);
        if (value instanceof String && !((String) value).isEmpty()) {
            String text = (String) value;
            if (text.startsWith("data:")) {
                int comma = text.indexOf(',');
                if (comma > 0) {
                    String meta = text.substring(0, comma);
                    if (meta.contains("base64")) {
                        return Base64.decode(text.substring(comma + 1), Base64.DEFAULT);
                    }
                    return text.substring(comma + 1).getBytes(StandardCharsets.UTF_8);
                }
            }
            return text.getBytes(StandardCharsets.UTF_8);
        }
        String uuid = entry.optString(13, "");
        if (uuid.isEmpty()) return null;
        return service.apiFetchRaw("/v3/files/" + encodePath(uuid) + "/content");
    }

    public String readText(String path) throws Exception {
        byte[] bytes = readBytes(path);
        return bytes == null ? null : new String(bytes, StandardCharsets.UTF_8);
    }

    public JSONObject writeFile(String target, Object data, String mime) throws Exception {
        String safeMime = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
        String normalized = normalizeLocation(target);
        int slash = normalized.lastIndexOf('/');
        String location = slash >= 0 ? normalized.substring(0, slash) : "";
        String base = slash >= 0 ? normalized.substring(slash + 1) : normalized;
        int dot = base.lastIndexOf('.');
        String type = dot > 0 ? base.substring(dot) : "";
        String name = dot > 0 ? base.substring(0, dot) : base;

        boolean isText = data instanceof String && safeMime.startsWith("text/");
        String payload;
        long size;
        if (isText) {
            payload = (String) data;
            size = payload.getBytes(StandardCharsets.UTF_8).length;
        } else {
            byte[] bytes = data instanceof byte[] ? (byte[]) data : String.valueOf(data).getBytes(StandardCharsets.UTF_8);
            payload = "data:" + safeMime + ";base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
            size = bytes.length;
        }

        List<JSONArray> entries = allEntries();
        JSONArray existing = null;
        for (JSONArray entry : childrenOf(entries, location)) {
            if (FOLDER.equals(entry.optString(0, ""))) continue;
            if (entry.optString(1, "").toLowerCase().equals(name)
                && entry.optString(0, "").toLowerCase().equals(type)) {
                existing = entry;
                break;
            }
        }
        long now = System.currentTimeMillis();
        JSONObject out = new JSONObject();
        if (existing != null) {
            String uuid = existing.optString(13, "");
            JSONArray changes = new JSONArray();
            changes.put(new JSONObject().put("command", "UUIDr").put("uuid", uuid).put("idx", 4).put("dta", payload));
            changes.put(new JSONObject().put("command", "UUIDr").put("uuid", uuid).put("idx", 12).put("dta", size));
            changes.put(new JSONObject().put("command", "UUIDr").put("uuid", uuid).put("idx", 10).put("dta", now));
            applyChanges(changes);
            out.put("uuid", uuid);
            out.put("updated", true);
            return out;
        }
        String uuid = newUuid();
        JSONArray entry = new JSONArray();
        entry.put(type).put(name).put(location).put(payload).put(JSONObject.NULL)
            .put(0).put(0).put(now).put(now).put(now).put("").put(size).put(new JSONArray()).put(uuid);
        JSONObject change = new JSONObject();
        change.put("command", "UUIDa");
        change.put("uuid", uuid);
        change.put("dta", entry);
        applyChanges(new JSONArray().put(change));
        out.put("uuid", uuid);
        out.put("updated", false);
        return out;
    }

    public void removeEntry(String uuid) throws Exception {
        JSONObject change = new JSONObject();
        change.put("command", "UUIDd");
        change.put("uuid", uuid);
        applyChanges(new JSONArray().put(change));
    }

    public String createFolder(String path) throws Exception {
        String normalized = normalizeLocation(path);
        int slash = normalized.lastIndexOf('/');
        String location = slash >= 0 ? normalized.substring(0, slash) : "";
        String name = slash >= 0 ? normalized.substring(slash + 1) : normalized;
        String uuid = newUuid();
        long now = System.currentTimeMillis();
        JSONArray entry = new JSONArray();
        entry.put(FOLDER).put(name).put(location).put("[]").put(JSONObject.NULL)
            .put(0).put(0).put(now).put(now).put(now).put("").put(0).put(new JSONArray()).put(uuid);
        JSONObject change = new JSONObject();
        change.put("command", "UUIDa");
        change.put("uuid", uuid);
        change.put("dta", entry);
        applyChanges(new JSONArray().put(change));
        return uuid;
    }
}
