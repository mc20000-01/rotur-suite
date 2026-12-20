package dev.rotur.suite;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** The single shared Android bridge behind window.roturSuite. */
public class RoturBridge {
    private static final Map<String, String[]> HOSTS = new HashMap<>();
    private static final Map<String, String> AUTH_KEYS = new HashMap<>();
    static {
        HOSTS.put("account", new String[] { "api.rotur.dev" });
        HOSTS.put("drive", new String[] { "api.rotur.dev" });
        HOSTS.put("notes", new String[] { "api.rotur.dev" });
        HOSTS.put("mail", new String[] { "mail.rotur.dev", "api.rotur.dev" });
        HOSTS.put("gate", new String[] { "gate.rotur.dev", "api.rotur.dev" });
        HOSTS.put("beam", new String[] { "beam.rotur.dev", "api.rotur.dev" });
        HOSTS.put("photos", new String[] { "photos.rotur.dev", "api.rotur.dev" });
        HOSTS.put("sable", new String[] { "sable.rotur.dev", "api.rotur.dev" });
        HOSTS.put("authenticator", new String[] { "api.rotur.dev", "authenticator.rotur.dev" });
        HOSTS.put("originchats", new String[] { "chats.mistium.com", "originchats.mistium.com", "originchats.com", "api.rotur.dev" });
        HOSTS.put("pounce", new String[] { "api.rotur.dev", "pounce.rotur.dev" });
        HOSTS.put("reel", new String[] { "reel.rotur.dev", "api.rotur.dev" });
        HOSTS.put("forums", new String[] { "forums.rotur.dev", "api.rotur.dev" });
        HOSTS.put("embed", new String[] { "embed.rotur.dev", "api.rotur.dev" });
        HOSTS.put("devfund", new String[] { "devfund.rotur.dev", "api.rotur.dev" });
        HOSTS.put("connect", new String[] { "connect.rotur.dev", "api.rotur.dev" });
        HOSTS.put("git", new String[] { "git.rotur.dev", "api.rotur.dev" });
        HOSTS.put("place", new String[] { "place.rotur.dev", "api.rotur.dev" });
        HOSTS.put("games", new String[] { "games.rotur.dev", "api.rotur.dev" });
        HOSTS.put("gifs", new String[] { "gifs.originchats.com", "gifs.mistium.com", "api.rotur.dev" });

        AUTH_KEYS.put("photos", "rotur-photos");
        AUTH_KEYS.put("forums", "rotur-forums");
        AUTH_KEYS.put("embed", "rotur-embed");
        AUTH_KEYS.put("devfund", "rotur-devfund");
        AUTH_KEYS.put("connect", "rotur-connect");
        AUTH_KEYS.put("place", "rotur-place");
    }

    private static final String SLUG = BuildConfig.APP_SLUG;
    private final MainActivity activity;
    private final RoturService service;
    private final Ofsf ofsf;
    private final NotesStore notes;
    private final DriveStore drive;
    private final WsChannels ws;

    public RoturBridge(MainActivity activity, RoturService service) {
        this.activity = activity;
        this.service = service;
        this.ofsf = new Ofsf(service);
        this.notes = new NotesStore(ofsf);
        this.drive = new DriveStore(service, ofsf, activity);
        this.ws = new WsChannels(this, service);
    }

    private static String optStr(JSONObject obj, String key) {
        if (obj == null || !obj.has(key) || obj.isNull(key)) return null;
        return obj.optString(key, null);
    }

    private boolean hostAllowed(String url) {
        try {
            URI uri = new URI(url);
            String host = uri.getHost();
            String[] allowed = HOSTS.get(SLUG);
            if (host == null || allowed == null) return false;
            for (String h : allowed) if (h.equalsIgnoreCase(host)) return true;
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    public void emitEvent(String app, JSONObject msg) {
        activity.emitEvent(app, msg == null ? "{}" : msg.toString());
    }

    @JavascriptInterface
    public String invoke(String method, String argsJson) {
        try {
            JSONArray args;
            try {
                args = new JSONArray(argsJson == null || argsJson.isEmpty() ? "[]" : argsJson);
            } catch (Exception e) {
                args = new JSONArray();
            }
            Object result = dispatch(method == null ? "" : method, args);
            return serialize(result);
        } catch (Throwable t) {
            try {
                JSONObject err = new JSONObject();
                err.put("__error", true);
                String message = t.getMessage();
                err.put("message", message == null || message.isEmpty() ? String.valueOf(t) : message);
                return err.toString();
            } catch (Throwable ignored) {
                return "{\"__error\":true,\"message\":\"Bridge failure\"}";
            }
        }
    }

    private static String serialize(Object result) throws Exception {
        if (result == null) return "null";
        if (result instanceof JSONObject || result instanceof JSONArray) return result.toString();
        if (result instanceof String) return JSONObject.quote((String) result);
        if (result instanceof Boolean || result instanceof Number) return String.valueOf(result);
        return JSONObject.quote(result.toString());
    }

    private Object dispatch(String method, JSONArray args) throws Exception {
        switch (method) {
            case "auth:signed-in":
                return service.isSignedIn();
            case "auth:start":
                return service.startLink();
            case "auth:poll":
                return service.pollLink();
            case "auth:cancel":
                service.cancelLink();
                return null;
            case "auth:sign-out":
                return service.signOut();
            case "auth:token":
                return service.currentToken();
            case "api:call": {
                String verb = args.optString(0, "GET").toUpperCase();
                String path = args.optString(1, "");
                if (!verb.equals("GET") && !verb.equals("POST") && !verb.equals("PUT") && !verb.equals("PATCH") && !verb.equals("DELETE")) {
                    throw new Exception("Unsupported method");
                }
                if (!path.startsWith("/v3/")) throw new Exception("Only relative /v3 paths can be called");
                String body = null;
                if (args.length() > 2 && !args.isNull(2)) {
                    Object b = args.opt(2);
                    if (b instanceof String) body = (String) b;
                    else if (b != null && b != JSONObject.NULL) body = b.toString();
                }
                return service.apiJson(path, verb, body);
            }
            case "shell:open": {
                String url = args.optString(0, "");
                URI uri;
                try { uri = new URI(url); } catch (Exception e) { throw new Exception("Only https links can be opened"); }
                if (!"https".equalsIgnoreCase(uri.getScheme())) throw new Exception("Only https links can be opened");
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(intent);
                return true;
            }
            case "app:info": {
                JSONObject info = new JSONObject();
                info.put("version", BuildConfig.VERSION_NAME);
                info.put("authBase", RoturService.AUTH_BASE);
                info.put("packaged", true);
                JSONArray perms = new JSONArray();
                for (String p : RoturService.REQUESTED_PERMISSIONS) perms.put(p);
                info.put("permissions", perms);
                return info;
            }
            case "session:identity":
                return service.identity();
            case "permissions:check":
                return service.checkPermissions();
            case "service:call": {
                JSONObject req = args.optJSONObject(0);
                if (req == null) throw new Exception("Bad service request");
                String url = req.optString("url", "");
                URI uri;
                try { uri = new URI(url); } catch (Exception e) { throw new Exception("Bad service URL"); }
                String host = uri.getHost();
                if (host == null || !(host.equals("mail.rotur.dev") || host.equals("gate.rotur.dev") || host.equals("api.rotur.dev"))) {
                    throw new Exception("That service is not allowed");
                }
                return service.serviceRequest(req, true, true);
            }
            case "svc:request": {
                JSONObject req = args.optJSONObject(0);
                if (req == null) throw new Exception("Bad service request");
                if (!hostAllowed(req.optString("url", ""))) throw new Exception("That service is not allowed");
                return service.serviceRequest(req, false, false);
            }
            case "svc:session": {
                JSONObject payload = args.optJSONObject(0);
                if (payload == null) payload = new JSONObject();
                String host = payload.optString("host", "");
                String[] allowed = HOSTS.get(SLUG);
                boolean ok = false;
                if (allowed != null) for (String h : allowed) if (h.equalsIgnoreCase(host)) ok = true;
                if (!ok) throw new Exception("That service is not allowed");
                String key = optStr(payload, "key");
                if (key == null || key.isEmpty()) key = AUTH_KEYS.getOrDefault(SLUG, "rotur-suite");
                String path = optStr(payload, "path");
                return service.exchangeSession(host, key, path);
            }
            case "svc:has-session": {
                String host = args.optString(0, "");
                String[] allowed = HOSTS.get(SLUG);
                boolean ok = false;
                if (allowed != null) for (String h : allowed) if (h.equalsIgnoreCase(host)) ok = true;
                return ok && service.hasSession(host);
            }
            case "svc:binary": {
                JSONObject req = args.optJSONObject(0);
                if (req == null) throw new Exception("Bad service request");
                if (!hostAllowed(req.optString("url", ""))) throw new Exception("That service is not allowed");
                return service.serviceBinary(req);
            }
            case "app:invoke": {
                String channel = args.optString(0, "");
                Object payloadValue = args.length() > 1 ? args.opt(1) : null;
                JSONObject payload = payloadValue instanceof JSONObject ? (JSONObject) payloadValue : new JSONObject();
                return invokeChannel(channel, payload);
            }
            default:
                throw new Exception("Unknown bridge method: " + method);
        }
    }

    private Object invokeChannel(String channel, JSONObject payload) throws Exception {
        switch (channel) {
            // ---------------- authenticator
            case "vault:load": {
                File file = new File(activity.getFilesDir(), "totp-vault.json");
                if (!file.exists()) {
                    JSONObject empty = new JSONObject();
                    empty.put("accounts", new JSONArray());
                    return empty;
                }
                byte[] data = activity.readFile(file);
                try {
                    return new JSONObject(new String(data, StandardCharsets.UTF_8));
                } catch (Exception e) {
                    JSONObject empty = new JSONObject();
                    empty.put("accounts", new JSONArray());
                    return empty;
                }
            }
            case "vault:save": {
                File file = new File(activity.getFilesDir(), "totp-vault.json");
                FileOutputStream out = new FileOutputStream(file);
                out.write(payload.toString().getBytes(StandardCharsets.UTF_8));
                out.close();
                try { file.setReadable(true, true); } catch (Exception ignored) {}
                JSONObject outObj = new JSONObject();
                outObj.put("ok", true);
                return outObj;
            }

            // ---------------- mail / gate
            case "mail:request":
                return service.mailRequest(payload);
            case "gate:request":
                return service.gateRequest(payload);

            // ---------------- websocket apps
            case "sable:connect": return ws.sableConnect();
            case "sable:open-thread": return ws.sableOpenThread(payload);
            case "sable:send": return ws.sableSend(payload);
            case "sable:stop": return ws.sableStop(payload);
            case "sable:new-thread": return ws.sableNewThread(payload);
            case "sable:close": return ws.sableClose();
            case "games:connect": return ws.gamesConnect();
            case "games:close": return ws.gamesClose();
            case "reel:connect": return ws.reelConnect();
            case "reel:join": return ws.reelJoin(payload);
            case "reel:activity": return ws.reelActivity(payload);
            case "connect:ws": return ws.connectWs();

            // ---------------- beam
            case "beam:save": {
                String name = payload.optString("name", "beam-file");
                String safeName = name.replaceAll("[/\\\\]", "_");
                byte[] bytes = Base64.decode(payload.optString("data", ""), Base64.DEFAULT);
                String path = activity.saveDownload(safeName, bytes);
                JSONObject out = new JSONObject();
                out.put("saved", true);
                out.put("path", path);
                return out;
            }

            // ---------------- notes
            case "notes:list": return notes.listNotes(optStr(payload, "password"));
            case "notes:open": return notes.openNote(payload.optString("id", ""), optStr(payload, "password"));
            case "notes:save": return notes.saveNote(payload);
            case "notes:remove": return notes.deleteNote(payload.optString("id", ""));
            case "notes:vault": return notes.vaultStatus();
            case "notes:unlock": return notes.unlock(optStr(payload, "password"));
            case "notes:lock": return notes.lockVault(optStr(payload, "password"));

            // ---------------- drive
            case "drive:list": return drive.listing(optStr(payload, "folder"));
            case "drive:upload": return drive.upload(optStr(payload, "folder"));
            case "drive:open": return drive.openEntry(payload);
            case "drive:remove": return drive.removeByUuid(payload.optString("uuid", ""));
            case "drive:mkdir": return drive.makeFolder(optStr(payload, "folder"), optStr(payload, "name"));
            case "drive:usage": return drive.usage();
            case "drive:mount": {
                JSONObject out = new JSONObject();
                out.put("ok", false);
                out.put("error", "Mounting is not available on Android");
                return out;
            }
            case "drive:mountStatus": {
                JSONObject out = new JSONObject();
                out.put("mounted", false);
                out.put("mount", "");
                return out;
            }
            case "drive:autoMount": {
                JSONObject out = new JSONObject();
                out.put("mounted", false);
                out.put("mount", "");
                return out;
            }
            case "drive:unmount": {
                JSONObject out = new JSONObject();
                out.put("unmounted", false);
                out.put("error", "Mounting is not available on Android");
                return out;
            }
            case "drive:getSettings": return drive.loadSettings();
            case "drive:setSettings": return drive.setSettings(payload);
            case "drive:backupNow": return drive.backupNow();
            case "drive:listBackups": return drive.listBackups();
            case "drive:restoreBackup": return drive.restoreBackup(payload.optString("id", ""));
            case "drive:deleteBackup": return drive.deleteBackup(payload.optString("id", ""));
            case "drive:unlock": return drive.unlock(optStr(payload, "password"));
            case "drive:lock": return drive.lock(optStr(payload, "password"));
            case "drive:unlocked": return drive.unlocked();
            case "drive:saveText": return drive.saveText(payload.optString("name", ""), payload.optString("content", ""), optStr(payload, "folder"));
            case "drive:readBytes": {
                String id = payload.optString("id", "");
                String folder = optStr(payload, "folder");
                byte[] bytes = drive.readDriveFileBytes(id, folder);
                if (bytes == null) return null;
                JSONObject out = new JSONObject();
                out.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
                return out;
            }
            case "drive:encrypt": return drive.encryptDriveFile(payload.optString("id", ""), optStr(payload, "folder"));
            case "drive:decrypt": return drive.decryptDriveFile(payload.optString("id", ""), optStr(payload, "folder"));
            case "drive:lockFolder": return drive.lockFolder(optStr(payload, "folder"));
            case "drive:unlockFolder": return drive.unlockFolder(optStr(payload, "folder"));
            default:
                throw new Exception("Channel not allowed");
        }
    }
}
