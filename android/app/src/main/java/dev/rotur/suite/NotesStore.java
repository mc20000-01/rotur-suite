package dev.rotur.suite;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/** Android port of apps/notes/notes-store.mjs (same files and crypto as desktop). */
public class NotesStore {
    private final Ofsf ofsf;
    private String password;
    private String notesBase;

    public NotesStore(Ofsf ofsf) {
        this.ofsf = ofsf;
    }

    private static String optString(JSONObject obj, String key) {
        if (obj == null || !obj.has(key) || obj.isNull(key)) return null;
        return obj.optString(key, null);
    }

    private String resolveBase() throws Exception {
        if (notesBase != null) return notesBase;
        JSONObject info = ofsf.fileRoot();
        String root = optString(info, "root");
        if (root == null || root.isEmpty()) {
            throw new Exception("Rotur did not say where your files are (missing file access?)");
        }
        notesBase = Ofsf.normalizeLocation(root) + "/application data/notes@rotur";
        return notesBase;
    }

    private static byte[] deriveKey(String pw, String saltB64) throws Exception {
        return CryptoUtil.scrypt(pw.getBytes(StandardCharsets.UTF_8), CryptoUtil.fromBase64(saltB64), 32768, 8, 1, 32);
    }

    private static String decryptPayload(byte[] key, JSONObject blob) throws Exception {
        return CryptoUtil.decryptText(key, blob.optString("iv", ""), blob.optString("data", ""), blob.optString("tag", ""));
    }

    public JSONObject unlock(String newPassword) throws Exception {
        String base = resolveBase();
        List<JSONArray> entries = ofsf.allEntries();
        List<JSONArray> kids = new ArrayList<>();
        for (JSONArray e : ofsf.childrenOf(entries, base)) {
            if (!Ofsf.isFolder(e) && e.optString(0, "").equalsIgnoreCase(".enc")) kids.add(e);
        }
        if (kids.isEmpty()) {
            password = newPassword != null ? String.valueOf(newPassword) : null;
            JSONObject out = new JSONObject();
            out.put("unlocked", true);
            out.put("empty", true);
            return out;
        }
        JSONArray sample = kids.get(0);
        String name = sample.optString(1, "") + sample.optString(0, "");
        String text = ofsf.readText((base + "/" + name).toLowerCase());
        JSONObject blob;
        try {
            blob = new JSONObject(text);
        } catch (Exception e) {
            throw new Exception("The notes file on Rotur could not be read");
        }
        byte[] key = deriveKey(String.valueOf(newPassword), blob.optString("salt", ""));
        try {
            decryptPayload(key, blob);
        } catch (Exception e) {
            throw new Exception("Wrong password");
        }
        password = String.valueOf(newPassword);
        JSONObject out = new JSONObject();
        out.put("unlocked", true);
        return out;
    }

    public JSONArray listNotes(String providedPassword) throws Exception {
        String base = resolveBase();
        List<JSONArray> entries = ofsf.allEntries();
        List<JSONArray> kids = new ArrayList<>();
        for (JSONArray e : ofsf.childrenOf(entries, base)) {
            if (!Ofsf.isFolder(e)) kids.add(e);
        }
        String pw = (providedPassword != null && !providedPassword.isEmpty()) ? providedPassword : password;
        List<JSONObject> items = new ArrayList<>();
        for (JSONArray e : kids) {
            String ext = e.optString(0, "").toLowerCase();
            if (ext.equals(".json")) continue;
            String baseName = e.optString(1, "");
            String fullName = baseName + e.optString(0, "");
            boolean encrypted = ext.equals(".enc");
            String title = null;
            if (!encrypted) {
                title = baseName;
            } else if (pw != null && !pw.isEmpty()) {
                try {
                    String text = ofsf.readText((base + "/" + fullName).toLowerCase());
                    JSONObject blob = new JSONObject(text);
                    byte[] key = deriveKey(pw, blob.optString("salt", ""));
                    JSONObject parsed = new JSONObject(decryptPayload(key, blob));
                    title = parsed.optString("title", null);
                } catch (Exception ignored) {
                    title = null;
                }
            }
            double updated = e.optDouble(9, 0);
            if (updated == 0) updated = e.optDouble(8, 0);
            if (updated == 0) updated = e.optDouble(7, 0);
            JSONObject item = new JSONObject();
            item.put("id", fullName);
            item.put("encrypted", encrypted);
            item.put("locked", encrypted && title == null);
            item.put("title", title == null ? JSONObject.NULL : title);
            item.put("updatedAt", (long) updated);
            items.add(item);
        }
        Collections.sort(items, new Comparator<JSONObject>() {
            @Override public int compare(JSONObject a, JSONObject b) {
                long ua = a.optLong("updatedAt", 0), ub = b.optLong("updatedAt", 0);
                return Long.compare(ub, ua);
            }
        });
        JSONArray out = new JSONArray();
        for (JSONObject item : items) out.put(item);
        return out;
    }

    public JSONObject openNote(String id, String providedPassword) throws Exception {
        String base = resolveBase();
        String path = (base + "/" + id).toLowerCase();
        String text = ofsf.readText(path);
        if (text == null) throw new Exception("That note no longer exists");
        int lastDot = id.lastIndexOf('.');
        String ext = lastDot >= 0 ? id.substring(lastDot).toLowerCase() : "";
        JSONObject out = new JSONObject();
        if (!ext.equals(".enc")) {
            String baseName = lastDot >= 0 ? id.substring(0, lastDot) : id;
            out.put("id", id);
            out.put("title", baseName);
            out.put("body", text);
            out.put("encrypted", false);
            out.put("updatedAt", System.currentTimeMillis());
            return out;
        }
        String pw = (providedPassword != null && !providedPassword.isEmpty()) ? providedPassword : password;
        if (pw == null || pw.isEmpty()) throw new Exception("A password is required to open this note");
        JSONObject blob;
        try {
            blob = new JSONObject(text);
        } catch (Exception e) {
            throw new Exception("The notes file on Rotur could not be read");
        }
        byte[] key = deriveKey(pw, blob.optString("salt", ""));
        JSONObject parsed;
        try {
            parsed = new JSONObject(decryptPayload(key, blob));
        } catch (Exception e) {
            throw new Exception("Wrong password");
        }
        out.put("id", id);
        out.put("title", parsed.optString("title", ""));
        out.put("body", parsed.optString("body", ""));
        out.put("encrypted", true);
        out.put("updatedAt", System.currentTimeMillis());
        return out;
    }

    public JSONObject saveNote(JSONObject note) throws Exception {
        String base = resolveBase();
        String id = optString(note, "id");
        String title = note.optString("title", "");
        if (title.length() > 200) title = title.substring(0, 200);
        String body = note.optString("body", "");
        boolean encrypted = note.optBoolean("encrypted", false);
        String providedPassword = optString(note, "password");
        long now = System.currentTimeMillis();
        JSONObject out = new JSONObject();

        if (encrypted) {
            String pw = (providedPassword != null && !providedPassword.isEmpty()) ? providedPassword : password;
            if (pw == null || pw.isEmpty()) throw new Exception("A password is required to encrypt this note");
            String salt = CryptoUtil.base64(CryptoUtil.randomBytes(16));
            byte[] key = deriveKey(pw, salt);
            byte[] iv = CryptoUtil.randomBytes(12);
            JSONObject inner = new JSONObject();
            inner.put("title", title);
            inner.put("body", body);
            JSONObject blob = CryptoUtil.encryptText(key, iv, inner.toString());
            JSONObject fileContent = new JSONObject();
            fileContent.put("salt", salt);
            fileContent.put("iv", blob.optString("iv"));
            fileContent.put("tag", blob.optString("tag"));
            fileContent.put("data", blob.optString("data"));

            String newId;
            if (id != null && id.toLowerCase().endsWith(".enc")) {
                newId = id;
            } else {
                newId = CryptoUtil.hex(CryptoUtil.randomBytes(8)) + ".enc";
                if (id != null && !id.isEmpty()) {
                    try {
                        JSONArray entry = ofsf.entryAtPath((base + "/" + id).toLowerCase());
                        if (entry != null) ofsf.removeEntry(entry.optString(13));
                    } catch (Exception ignored) {}
                }
            }
            ofsf.writeFile((base + "/" + newId).toLowerCase(), fileContent.toString(), "text/plain");
            password = pw;
            out.put("id", newId);
            out.put("encrypted", true);
            out.put("updatedAt", now);
            return out;
        }

        String safeName = title.toLowerCase().replaceAll("[\\\\/\\x00-\\x1f]", "").trim();
        if (safeName.isEmpty()) safeName = "untitled";
        String newId = safeName + ".txt";
        if (id != null && !id.isEmpty() && !id.equals(newId)) {
            try {
                JSONArray entry = ofsf.entryAtPath((base + "/" + id).toLowerCase());
                if (entry != null) ofsf.removeEntry(entry.optString(13));
            } catch (Exception ignored) {}
            List<JSONArray> entries = ofsf.allEntries();
            List<String> kids = new ArrayList<>();
            for (JSONArray e : ofsf.childrenOf(entries, base)) {
                kids.add((e.optString(1, "") + e.optString(0, "")).toLowerCase());
            }
            if (kids.contains(newId.toLowerCase()) && !newId.toLowerCase().equals(id.toLowerCase())) {
                int n = 2;
                while (kids.contains((safeName + " (" + n + ").txt").toLowerCase())) n++;
                newId = safeName + " (" + n + ").txt";
            }
        }
        ofsf.writeFile((base + "/" + newId).toLowerCase(), body, "text/plain");
        out.put("id", newId);
        out.put("encrypted", false);
        out.put("updatedAt", now);
        return out;
    }

    public JSONObject deleteNote(String id) throws Exception {
        String base = resolveBase();
        JSONArray entry = ofsf.entryAtPath((base + "/" + id).toLowerCase());
        if (entry == null) throw new Exception("That note no longer exists");
        ofsf.removeEntry(entry.optString(13));
        JSONObject out = new JSONObject();
        out.put("deleted", true);
        return out;
    }

    public JSONObject lockVault(String pw) throws Exception {
        if (pw != null && !pw.isEmpty()) {
            try {
                String base = resolveBase();
                List<JSONArray> entries = ofsf.allEntries();
                List<JSONArray> kids = new ArrayList<>();
                for (JSONArray e : ofsf.childrenOf(entries, base)) {
                    if (!Ofsf.isFolder(e) && e.optString(0, "").equalsIgnoreCase(".txt")) kids.add(e);
                }
                for (JSONArray e : kids) {
                    String name = e.optString(1, "") + e.optString(0, "");
                    String text = ofsf.readText((base + "/" + name).toLowerCase());
                    String salt = CryptoUtil.base64(CryptoUtil.randomBytes(16));
                    byte[] key = deriveKey(pw, salt);
                    String title = e.optString(1, "");
                    JSONObject inner = new JSONObject();
                    inner.put("title", title);
                    inner.put("body", text == null ? "" : text);
                    JSONObject blob = CryptoUtil.encryptText(key, CryptoUtil.randomBytes(12), inner.toString());
                    JSONObject fileContent = new JSONObject();
                    fileContent.put("salt", salt);
                    fileContent.put("iv", blob.optString("iv"));
                    fileContent.put("tag", blob.optString("tag"));
                    fileContent.put("data", blob.optString("data"));
                    String newId = CryptoUtil.hex(CryptoUtil.randomBytes(8)) + ".enc";
                    ofsf.writeFile((base + "/" + newId).toLowerCase(), fileContent.toString(), "text/plain");
                    JSONArray entry = ofsf.entryAtPath((base + "/" + name).toLowerCase());
                    if (entry != null) ofsf.removeEntry(entry.optString(13));
                }
            } catch (Exception ignored) {}
        }
        password = null;
        JSONObject out = new JSONObject();
        out.put("unlocked", false);
        return out;
    }

    public JSONObject vaultStatus() {
        JSONObject out = new JSONObject();
        try {
            out.put("unlocked", password != null && !password.isEmpty());
            out.put("path", notesBase == null ? JSONObject.NULL : notesBase);
        } catch (Exception ignored) {}
        return out;
    }
}
