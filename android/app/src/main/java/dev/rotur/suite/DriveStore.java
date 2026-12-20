package dev.rotur.suite;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/** Android port of apps/drive/drive-files.mjs and drive-backup.mjs. */
public class DriveStore {
    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("txt", "text/plain");
        MIME.put("md", "text/markdown");
        MIME.put("json", "application/json");
        MIME.put("csv", "text/csv");
        MIME.put("html", "text/html");
        MIME.put("css", "text/css");
        MIME.put("js", "text/javascript");
        MIME.put("png", "image/png");
        MIME.put("jpg", "image/jpeg");
        MIME.put("jpeg", "image/jpeg");
        MIME.put("gif", "image/gif");
        MIME.put("webp", "image/webp");
        MIME.put("svg", "image/svg+xml");
        MIME.put("pdf", "application/pdf");
        MIME.put("zip", "application/zip");
        MIME.put("mp3", "audio/mpeg");
        MIME.put("mp4", "video/mp4");
        MIME.put("wav", "audio/wav");
        MIME.put("ico", "image/x-icon");
    }

    private static final String[] TEXT_EXT = { "txt", "md", "json", "csv", "html", "css", "js", "svg" };

    private final RoturService service;
    private final Ofsf ofsf;
    private final MainActivity activity;
    private final SharedPreferences prefs;
    private String drivePassword;

    public DriveStore(RoturService service, Ofsf ofsf, MainActivity activity) {
        this.service = service;
        this.ofsf = ofsf;
        this.activity = activity;
        this.prefs = activity.getSharedPreferences("rotur_drive", Context.MODE_PRIVATE);
    }

    private static String optString(JSONObject obj, String key) {
        if (obj == null || !obj.has(key) || obj.isNull(key)) return null;
        return obj.optString(key, null);
    }

    private static String mimeForExt(String ext) {
        String key = ext.startsWith(".") ? ext.substring(1) : ext;
        return MIME.get(key.toLowerCase(Locale.ROOT));
    }

    private JSONObject driveRoot() throws Exception {
        JSONObject info = ofsf.fileRoot();
        String root = optString(info, "root");
        if (root == null || root.isEmpty()) {
            throw new Exception("Rotur did not say where your files are (missing file access?)");
        }
        String username = optString(info, "username");
        JSONObject out = new JSONObject();
        out.put("root", Ofsf.normalizeLocation(root));
        out.put("username", username == null ? JSONObject.NULL : username);
        return out;
    }

    private JSONObject toItem(JSONArray entry) throws Exception {
        String type = entry.optString(0, "");
        String name = entry.optString(1, "");
        boolean isFolder = Ofsf.FOLDER.equals(type);
        double edited = entry.optDouble(9, 0);
        double created = entry.optDouble(8, 0);
        double id = entry.optDouble(7, 0);
        double modified = edited != 0 ? edited : (created != 0 ? created : id);
        JSONObject item = new JSONObject();
        item.put("uuid", entry.optString(13, ""));
        item.put("isFolder", isFolder);
        item.put("name", isFolder ? name : name + type);
        item.put("ext", isFolder ? "folder" : type.replace(".", "").substring(0, Math.min(4, type.replace(".", "").length())));
        item.put("size", (long) entry.optDouble(11, 0));
        item.put("modified", (long) modified);
        return item;
    }

    public JSONObject listing(String folder) throws Exception {
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String current = Ofsf.normalizeLocation(folder == null || folder.isEmpty() ? root : folder);
        if (!current.equals(root) && !current.startsWith(root + "/")) {
            throw new Exception("That folder is outside the drive");
        }
        List<JSONArray> entries = ofsf.allEntries();
        List<JSONObject> items = new ArrayList<>();
        for (JSONArray entry : entries) {
            if (Ofsf.normalizeLocation(entry.optString(2, "")).equals(current)) {
                items.add(toItem(entry));
            }
        }
        Collections.sort(items, new Comparator<JSONObject>() {
            @Override public int compare(JSONObject a, JSONObject b) {
                boolean fa = a.optBoolean("isFolder"), fb = b.optBoolean("isFolder");
                if (fa != fb) return fa ? -1 : 1;
                return a.optString("name", "").compareToIgnoreCase(b.optString("name", ""));
            }
        });
        JSONArray outItems = new JSONArray();
        for (JSONObject item : items) outItems.put(item);
        JSONObject out = new JSONObject();
        out.put("root", root);
        out.put("username", rootInfo.opt("username"));
        out.put("path", current);
        out.put("items", outItems);
        return out;
    }

    public JSONObject upload(String folder) throws Exception {
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String current = Ofsf.normalizeLocation(folder == null || folder.isEmpty() ? root : folder);
        List<Uri> uris = activity.pickFilesBlocking();
        JSONArray added = new JSONArray();
        for (Uri uri : uris) {
            try {
                String name = activity.displayName(uri);
                byte[] data = activity.readUri(uri);
                if (data == null) continue;
                String lower = name.toLowerCase(Locale.ROOT);
                int dot = lower.lastIndexOf('.');
                String extension = dot >= 0 ? lower.substring(dot) : "";
                String base = (dot >= 0 ? lower.substring(0, dot) : lower).replaceAll("[^a-z0-9._ -]", "_");
                String mime = mimeForExt(extension);
                if (mime == null) mime = "application/octet-stream";
                ofsf.writeFile(current + "/" + base + extension, data, mime);
                JSONObject item = new JSONObject();
                item.put("name", base + extension);
                item.put("size", data.length);
                added.put(item);
            } catch (Exception ignored) {}
        }
        JSONObject out = new JSONObject();
        out.put("added", added);
        return out;
    }

    public JSONObject openEntry(JSONObject entry) throws Exception {
        if (entry == null) throw new Exception("Nothing to open");
        String uuid = optString(entry, "uuid");
        String name = optString(entry, "name");
        if (uuid == null || uuid.isEmpty() || name == null || name.isEmpty()) throw new Exception("Nothing to open");
        JSONObject rootInfo = driveRoot();
        String folder = optString(entry, "folder");
        if (folder == null || folder.isEmpty()) folder = rootInfo.optString("root");
        String normalized = Ofsf.normalizeLocation(folder);
        byte[] bytes = ofsf.readBytes((normalized + "/" + name).toLowerCase());
        if (bytes == null) throw new Exception("Rotur returned no content for that file");
        String baseName = name;
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0) baseName = name.substring(slash + 1);
        String savedPath = activity.saveDownload(baseName, bytes);
        JSONObject out = new JSONObject();
        out.put("path", savedPath);
        out.put("size", bytes.length);
        return out;
    }

    public JSONObject removeByUuid(String uuid) throws Exception {
        if (uuid == null || uuid.isEmpty()) throw new Exception("Nothing to delete");
        ofsf.removeEntry(uuid);
        JSONObject out = new JSONObject();
        out.put("deleted", true);
        return out;
    }

    public JSONObject makeFolder(String folder, String name) throws Exception {
        String clean = (name == null ? "" : name).trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9._ -]", "_");
        if (clean.isEmpty()) throw new Exception("Give the folder a name");
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String current = Ofsf.normalizeLocation(folder == null || folder.isEmpty() ? root : folder);
        ofsf.createFolder(current + "/" + clean);
        JSONObject out = new JSONObject();
        out.put("created", clean);
        return out;
    }

    public Object usage() throws Exception {
        JSONObject result = service.apiGet("/v3/files/usage");
        if (!result.optBoolean("ok")) return null;
        Object body = result.opt("body");
        return body == null || body == JSONObject.NULL ? null : body;
    }

    // ------------------------------------------------------------ encryption

    public JSONObject unlocked() {
        JSONObject out = new JSONObject();
        try { out.put("unlocked", drivePassword != null && !drivePassword.isEmpty()); } catch (Exception ignored) {}
        return out;
    }

    private byte[] deriveKey(String pw, String saltB64) throws Exception {
        return CryptoUtil.scrypt(pw.getBytes(StandardCharsets.UTF_8), CryptoUtil.fromBase64(saltB64), 32768, 8, 1, 32);
    }

    public JSONObject unlock(String password) throws Exception {
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        List<JSONArray> entries = ofsf.allEntries();
        List<JSONArray> kids = new ArrayList<>();
        for (JSONArray e : ofsf.childrenOf(entries, root)) {
            if (!Ofsf.isFolder(e) && e.optString(1, "").toLowerCase().endsWith(".enc")) kids.add(e);
        }
        if (kids.isEmpty()) {
            drivePassword = password != null ? String.valueOf(password) : null;
            JSONObject out = new JSONObject();
            out.put("unlocked", true);
            out.put("empty", true);
            return out;
        }
        JSONArray sample = kids.get(0);
        String name = sample.optString(1, "") + sample.optString(0, "");
        byte[] bytes = ofsf.readBytes((root + "/" + name).toLowerCase().replaceAll("/+", "/"));
        JSONObject blob;
        try {
            blob = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new Exception("Could not read an encrypted file");
        }
        byte[] key = deriveKey(String.valueOf(password), blob.optString("salt", ""));
        try {
            CryptoUtil.decryptBytes(key, blob.optString("iv", ""), blob.optString("data", ""), blob.optString("tag", ""));
        } catch (Exception e) {
            throw new Exception("Wrong password");
        }
        drivePassword = String.valueOf(password);
        JSONObject out = new JSONObject();
        out.put("unlocked", true);
        return out;
    }

    public JSONObject lock(String password) {
        drivePassword = null;
        JSONObject out = new JSONObject();
        try { out.put("unlocked", false); } catch (Exception ignored) {}
        return out;
    }

    public JSONObject encryptDriveFile(String id, String folder) throws Exception {
        if (drivePassword == null || drivePassword.isEmpty()) throw new Exception("Unlock the drive password first");
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String base = folder != null && !folder.isEmpty() ? folder : root;
        String path = (base + "/" + id).toLowerCase();
        byte[] bytes = ofsf.readBytes(path);
        if (bytes == null) throw new Exception("Rotur returned no content for that file");
        List<JSONArray> entries = ofsf.allEntries();
        JSONArray found = null;
        for (JSONArray e : entries) {
            if (Ofsf.isFolder(e)) continue;
            if ((e.optString(1, "") + e.optString(0, "")).equalsIgnoreCase(id)
                && Ofsf.normalizeLocation(e.optString(2, "")).equals(Ofsf.normalizeLocation(base))) {
                found = e;
                break;
            }
        }
        String originalName = found != null ? found.optString(1, "") + found.optString(0, "") : id;
        String ext = found != null ? found.optString(0, "").replace(".", "").toLowerCase(Locale.ROOT) : "";
        String mime = MIME.get(ext);
        if (mime == null) mime = "application/octet-stream";
        String salt = CryptoUtil.base64(CryptoUtil.randomBytes(16));
        byte[] key = deriveKey(drivePassword, salt);
        byte[] iv = CryptoUtil.randomBytes(12);
        JSONObject blob = CryptoUtil.encryptBytes(key, iv, bytes);
        JSONObject payload = new JSONObject();
        payload.put("salt", salt);
        payload.put("iv", blob.optString("iv"));
        payload.put("tag", blob.optString("tag"));
        payload.put("data", blob.optString("data"));
        payload.put("name", originalName);
        payload.put("mime", mime);
        String newId = CryptoUtil.hex(CryptoUtil.randomBytes(8)) + ".enc";
        ofsf.writeFile((base + "/" + newId).toLowerCase(), payload.toString(), "text/plain");
        if (found != null) ofsf.removeEntry(found.optString(13));
        JSONObject out = new JSONObject();
        out.put("id", newId);
        out.put("encrypted", true);
        out.put("originalName", originalName);
        return out;
    }

    public JSONObject decryptDriveFile(String id, String folder) throws Exception {
        if (!id.toLowerCase().endsWith(".enc")) {
            JSONObject out = new JSONObject();
            out.put("id", id);
            out.put("encrypted", false);
            out.put("skipped", true);
            return out;
        }
        if (drivePassword == null || drivePassword.isEmpty()) throw new Exception("Unlock the drive password first");
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String base = folder != null && !folder.isEmpty() ? folder : root;
        String path = (base + "/" + id).toLowerCase();
        byte[] bytes = ofsf.readBytes(path);
        if (bytes == null) throw new Exception("Rotur returned no content for that file");
        JSONObject blob;
        try {
            blob = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new Exception("That file is not an encrypted drive file");
        }
        byte[] key = deriveKey(drivePassword, blob.optString("salt", ""));
        byte[] data;
        try {
            data = CryptoUtil.decryptBytes(key, blob.optString("iv", ""), blob.optString("data", ""), blob.optString("tag", ""));
        } catch (Exception e) {
            throw new Exception("Wrong password");
        }
        String originalName = blob.optString("name", id.replaceAll("(?i)\\.enc$", ""));
        String mime = blob.optString("mime", "application/octet-stream");
        ofsf.writeFile((base + "/" + originalName).toLowerCase(), data, mime);
        List<JSONArray> entries = ofsf.allEntries();
        for (JSONArray e : entries) {
            if (Ofsf.isFolder(e)) continue;
            if ((e.optString(1, "") + e.optString(0, "")).equalsIgnoreCase(id)
                && Ofsf.normalizeLocation(e.optString(2, "")).equals(Ofsf.normalizeLocation(base))) {
                ofsf.removeEntry(e.optString(13));
                break;
            }
        }
        JSONObject out = new JSONObject();
        out.put("id", originalName);
        out.put("encrypted", false);
        out.put("originalName", originalName);
        return out;
    }

    public byte[] readDriveFileBytes(String id, String folder) throws Exception {
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String base = folder != null && !folder.isEmpty() ? folder : root;
        String path = (base + "/" + id).toLowerCase();
        byte[] bytes = ofsf.readBytes(path);
        if (bytes == null) return null;
        if (!id.toLowerCase().endsWith(".enc")) return bytes;
        if (drivePassword == null || drivePassword.isEmpty()) return null;
        try {
            JSONObject blob = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
            byte[] key = deriveKey(drivePassword, blob.optString("salt", ""));
            return CryptoUtil.decryptBytes(key, blob.optString("iv", ""), blob.optString("data", ""), blob.optString("tag", ""));
        } catch (Exception e) {
            return null;
        }
    }

    public JSONObject saveText(String name, String content, String folder) throws Exception {
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String base = folder != null && !folder.isEmpty() ? folder : root;
        ofsf.writeFile((base + "/" + name).toLowerCase(), content == null ? "" : content, "text/plain");
        JSONObject out = new JSONObject();
        out.put("saved", true);
        return out;
    }

    public JSONObject lockFolder(String folder) throws Exception {
        if (drivePassword == null || drivePassword.isEmpty()) throw new Exception("Unlock the drive password first");
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String base = folder != null && !folder.isEmpty() ? folder : root;
        lockWalk(base.toLowerCase().replaceAll("/+$", ""));
        JSONObject out = new JSONObject();
        out.put("locked", true);
        return out;
    }

    private void lockWalk(String loc) throws Exception {
        List<JSONArray> entries = ofsf.allEntries();
        List<JSONArray> kids = new ArrayList<>(ofsf.childrenOf(entries, loc));
        for (JSONArray e : kids) {
            if (Ofsf.isFolder(e)) {
                lockWalk((loc + "/" + e.optString(1, "")).toLowerCase());
            } else {
                String name = e.optString(1, "") + e.optString(0, "");
                if (!name.toLowerCase().endsWith(".enc")) encryptDriveFile(name, loc);
            }
        }
    }

    public JSONObject unlockFolder(String folder) throws Exception {
        if (drivePassword == null || drivePassword.isEmpty()) throw new Exception("Unlock the drive password first");
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        String base = folder != null && !folder.isEmpty() ? folder : root;
        int[] counts = unlockWalk(base.toLowerCase().replaceAll("/+$", ""));
        JSONObject out = new JSONObject();
        out.put("unlocked", true);
        out.put("changed", counts[0]);
        out.put("unchanged", counts[1]);
        return out;
    }

    private int[] unlockWalk(String loc) throws Exception {
        int changed = 0;
        int skipped = 0;
        List<JSONArray> entries = ofsf.allEntries();
        List<JSONArray> kids = new ArrayList<>(ofsf.childrenOf(entries, loc));
        for (JSONArray e : kids) {
            if (Ofsf.isFolder(e)) {
                int[] sub = unlockWalk((loc + "/" + e.optString(1, "")).toLowerCase());
                changed += sub[0];
                skipped += sub[1];
            } else {
                String name = e.optString(1, "") + e.optString(0, "");
                if (name.toLowerCase().endsWith(".enc")) {
                    try {
                        decryptDriveFile(name, loc);
                        changed++;
                    } catch (Exception ex) {
                        skipped++;
                    }
                } else {
                    skipped++;
                }
            }
        }
        return new int[] { changed, skipped };
    }

    // -------------------------------------------------------------- backups

    private File backupRootDefault() {
        return new File(activity.getFilesDir(), "drive-backups");
    }

    private JSONObject defaultSettings() {
        JSONObject out = new JSONObject();
        try {
            out.put("backupEnabled", true);
            out.put("intervalHours", 1);
            out.put("retentionHourly", 4);
            out.put("retentionMilestone", 12);
            out.put("backupDir", backupRootDefault().getAbsolutePath());
        } catch (Exception ignored) {}
        return out;
    }

    public JSONObject loadSettings() {
        JSONObject out = defaultSettings();
        try {
            String stored = prefs.getString("settings", null);
            if (stored != null) {
                JSONObject obj = new JSONObject(stored);
                java.util.Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    out.put(key, obj.opt(key));
                }
            }
        } catch (Exception ignored) {}
        return out;
    }

    public JSONObject setSettings(JSONObject settings) {
        try {
            prefs.edit().putString("settings", settings == null ? "{}" : settings.toString()).apply();
        } catch (Exception ignored) {}
        return loadSettings();
    }

    private File getBackupDir() {
        JSONObject settings = loadSettings();
        String dir = settings.optString("backupDir", "");
        if (dir == null || dir.isEmpty()) return backupRootDefault();
        return new File(dir);
    }

    public JSONObject backupNow() throws Exception {
        JSONObject settings = loadSettings();
        File dir = getBackupDir();
        if (!dir.exists() && !dir.mkdirs()) throw new Exception("Could not create the backup folder");
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        List<JSONArray> entries = ofsf.allEntries();
        List<String[]> files = new ArrayList<>();
        List<byte[]> fileBytes = new ArrayList<>();
        collectFiles(root, root, files, fileBytes, entries);
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH-mm-ss-SSS'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        String stamp = iso.format(new Date());
        File dest = new File(dir, stamp);
        if (!dest.exists() && !dest.mkdirs()) throw new Exception("Could not create the backup folder");
        long total = 0;
        for (int i = 0; i < files.size(); i++) {
            String rel = files.get(i)[0];
            byte[] bytes = fileBytes.get(i);
            File target = new File(dest, rel);
            File parent = target.getParentFile();
            if (parent != null) parent.mkdirs();
            FileOutputStream out = new FileOutputStream(target);
            if (bytes != null) {
                out.write(bytes);
                total += bytes.length;
            } else {
                out.write(new byte[0]);
            }
            out.close();
        }
        JSONObject meta = new JSONObject();
        meta.put("timestamp", System.currentTimeMillis());
        meta.put("iso", stamp);
        meta.put("size", total);
        meta.put("fileCount", files.size());
        FileOutputStream metaOut = new FileOutputStream(new File(dest, "meta.json"));
        metaOut.write(meta.toString().getBytes(StandardCharsets.UTF_8));
        metaOut.close();
        pruneBackups(dir, settings);
        return meta;
    }

    private void collectFiles(String root, String loc, List<String[]> out, List<byte[]> bytesOut, List<JSONArray> entries) {
        for (JSONArray e : ofsf.childrenOf(entries, loc)) {
            if (Ofsf.isFolder(e)) {
                collectFiles(root, (loc + "/" + e.optString(1, "")).toLowerCase().replaceAll("/+$", ""), out, bytesOut, entries);
            } else {
                String name = e.optString(1, "") + e.optString(0, "");
                String full = (loc + "/" + name).toLowerCase();
                byte[] bytes = null;
                try { bytes = ofsf.readBytes(full); } catch (Exception ignored) {}
                String rel = full.startsWith(root + "/") ? full.substring(root.length() + 1) : full;
                out.add(new String[] { rel, loc, name });
                bytesOut.add(bytes);
            }
        }
    }

    private void pruneBackups(File dir, JSONObject settings) {
        File[] children = dir.listFiles();
        if (children == null) return;
        List<JSONObject> entries = new ArrayList<>();
        for (File d : children) {
            if (!d.isDirectory()) continue;
            JSONObject meta = new JSONObject();
            try {
                meta = new JSONObject(readFileText(new File(d, "meta.json")));
            } catch (Exception ignored) {}
            JSONObject item = new JSONObject();
            try {
                item.put("name", d.getName());
                item.put("file", d);
                item.put("timestamp", meta.optLong("timestamp", 0));
                item.put("size", meta.optLong("size", 0));
                entries.add(item);
            } catch (Exception ignored) {}
        }
        Collections.sort(entries, new Comparator<JSONObject>() {
            @Override public int compare(JSONObject a, JSONObject b) {
                return Long.compare(b.optLong("timestamp", 0), a.optLong("timestamp", 0));
            }
        });
        int hourly = settings.optInt("retentionHourly", 4);
        int milestoneCap = settings.optInt("retentionMilestone", 12);
        java.util.Set<String> keep = new java.util.HashSet<>();
        for (int i = 0; i < Math.min(hourly, entries.size()); i++) keep.add(entries.get(i).optString("name"));
        List<JSONObject> chronological = new ArrayList<>(entries);
        Collections.reverse(chronological);
        List<String> milestones = new ArrayList<>();
        for (int i = 1; i < chronological.size(); i++) {
            long prev = chronological.get(i - 1).optLong("size", 0);
            long cur = chronological.get(i).optLong("size", 0);
            long base = Math.max(prev, 1);
            double change = Math.abs(cur - prev) / (double) base;
            if (change >= 0.5) milestones.add(chronological.get(i).optString("name"));
        }
        for (int i = Math.max(0, milestones.size() - milestoneCap); i < milestones.size(); i++) keep.add(milestones.get(i));
        if (!entries.isEmpty()) keep.add(entries.get(0).optString("name"));
        for (JSONObject entry : entries) {
            if (!keep.contains(entry.optString("name"))) {
                try { deleteRecursive((File) entry.opt("file")); } catch (Exception ignored) {}
            }
        }
    }

    public JSONArray listBackups() {
        File dir = getBackupDir();
        List<JSONObject> items = new ArrayList<>();
        File[] children = dir.listFiles();
        if (children != null) {
            for (File d : children) {
                if (!d.isDirectory()) continue;
                JSONObject meta = new JSONObject();
                try { meta = new JSONObject(readFileText(new File(d, "meta.json"))); } catch (Exception ignored) {}
                try {
                    JSONObject item = new JSONObject();
                    item.put("id", d.getName());
                    item.put("timestamp", meta.optLong("timestamp", 0));
                    item.put("iso", meta.optString("iso", d.getName()));
                    item.put("size", meta.optLong("size", 0));
                    item.put("fileCount", meta.optInt("fileCount", 0));
                    items.add(item);
                } catch (Exception ignored) {}
            }
        }
        Collections.sort(items, new Comparator<JSONObject>() {
            @Override public int compare(JSONObject a, JSONObject b) {
                return Long.compare(b.optLong("timestamp", 0), a.optLong("timestamp", 0));
            }
        });
        JSONArray out = new JSONArray();
        for (JSONObject item : items) out.put(item);
        return out;
    }

    public JSONObject restoreBackup(String id) throws Exception {
        File dir = new File(getBackupDir(), id);
        if (!dir.exists()) throw new Exception("Backup not found");
        JSONObject rootInfo = driveRoot();
        String root = rootInfo.optString("root");
        List<String> rel = new ArrayList<>();
        walkBackup(dir, "", rel);
        int ok = 0;
        for (String r : rel) {
            byte[] data = readFileBytes(new File(dir, r));
            ofsf.writeFile((root + "/" + r).toLowerCase(), data, "application/octet-stream");
            ok++;
        }
        JSONObject out = new JSONObject();
        out.put("restored", ok);
        return out;
    }

    private void walkBackup(File base, String rel, List<String> out) {
        File dir = rel.isEmpty() ? base : new File(base, rel);
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            String r = rel.isEmpty() ? child.getName() : rel + "/" + child.getName();
            if (child.isDirectory()) walkBackup(base, r, out);
            else if (!child.getName().equals("meta.json")) out.add(r);
        }
    }

    public JSONObject deleteBackup(String id) {
        File dir = new File(getBackupDir(), id);
        if (dir.exists()) deleteRecursive(dir);
        JSONObject out = new JSONObject();
        try { out.put("deleted", true); } catch (Exception ignored) {}
        return out;
    }

    private static void deleteRecursive(File file) {
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) for (File c : children) deleteRecursive(c);
        }
        file.delete();
    }

    private static String readFileText(File file) throws Exception {
        return new String(readFileBytes(file), StandardCharsets.UTF_8);
    }

    private static byte[] readFileBytes(File file) throws Exception {
        FileInputStream in = new FileInputStream(file);
        try {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) >= 0) out.write(buffer, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }
}
