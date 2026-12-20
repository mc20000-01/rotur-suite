# Rotur Suite

A set of native desktop apps for [Rotur](https://rotur.dev), built with Electron and
sharing **one Rotur sign-in**. Each app is its own AppImage with its own window and
desktop entry, so they launch from rofi or the app menu.

Each app also has an Android port in `android/` (one APK per app), built from the same
shared web layer.

## Apps

| App | What it does |
| --- | --- |
| **Rotur Account** | Profile, token facts, permissions and a raw `/v3` API console. |
| **Rotur Drive** | Your real Rotur file system (originOS), per-file encryption, a local FUSE mount at `~/RoturDrive`, hourly local backups and a built-in text editor. |
| **Rotur Notes** | Notes stored in `application data/notes@rotur/` with optional password encryption. |
| **Rotur Mail** | Read and send rMail (`mail.rotur.dev`). |
| **Rotur Beam** | Send files straight between your own devices over WebRTC. |
| **Rotur Gate** | Create and manage short links on `gate.rotur.dev`. |
| **Rotur Photos, Sable, Authenticator, originChats, Pounce, Reel, Forums, Embed, devFund, Connect, GIT, Place, Games, Gifs** | Each of Rotur's other apps, built locally as its own desktop app with its own icon and window. |

## Shared layer

Every app uses the same base so they look and behave the same:

- `shared/theme.css` — the **one stylesheet** for every app: the design tokens and
  components (topbar, cards, buttons, inputs, toggles, modal, toast), dark/zinc/light
themes, local Inter / JetBrains Mono fonts in `shared/fonts/`, and the shared app
  layout and components (sign-in, toolbar, list, fields, tabs, permissions banner).
- `shared/app.js` — the **one script base**: sign-in UI (`SuiteAuth`), small helpers
  (`Suite`), the permissions banner (`SuitePermissions`) and the Lucide icon renderer
  (`SuiteIcons`).
- `shared/vendor/lucide.min.js` — the **one icon library** loaded by every app, so
  every UI icon is a Lucide icon.
- `shared/android-bridge.js` — the **one Android bridge** loaded by every app. It maps
  `window.roturSuite` to the native Android bridge and stays inert on desktop.
- `shared/rotur.mjs` — auth (device-link sign-in), the shared session file, and the
  allowlisted service calls.
- `shared/ofsf.mjs` — the originOS file-system client used by Drive and Notes.
- `shared/rotur-apps.mjs` — the metadata for Rotur's other apps, each built as its own
  desktop app under `apps/<slug>/`.
- `shared/menu.mjs` — the shared application menu.

## Sign-in and permissions

Signing in to any app signs in the whole suite: the token is stored once at
`~/.config/rotur-suite/session.json` (mode `600`). The suite asks for the full set of
permissions it uses and shows a banner in every app (especially Account) listing any it
is still missing, with a button to grant them.

## Build and install

```bash
npm install

# build every AppImage (or name the ones you want)
bash scripts/build.sh all
bash scripts/build.sh drive mail

# install the built AppImages for the current user
bash scripts/install.sh

# or build and install in one go
bash scripts/install.sh --build
```

Built images land in `dist/<app>/` and are copied to `builds/`. Installing writes the
AppImages to `~/.local/bin`, icons to `~/.local/share/icons`, and `.desktop` entries to
`~/.local/share/applications` (including a background no-GUI Drive launcher).

You can also run any app from source:

```bash
npm run start:account
npm run start:drive -- --nogui
npm run start:notes
npm run start:mail
npm run start:beam
npm run start:gate
npm run start:sable
```

## Android ports

The Android ports live in `android/`, one product flavor per suite app, and share one
native bridge (`shared/android-bridge.js` + `android/app/src/main/java/dev/rotur/suite/`).

You need Java 17 and an Android SDK with platform 34 and build-tools 34 (`ANDROID_HOME`
or `ANDROID_SDK_ROOT`).

```bash
# build every Android APK (one per app)
npm run build:android

# or name the apps you want
bash scripts/build-android.sh account notes sable
```

Debug APKs land in `dist/android/<app>.apk` and are copied to `builds/android/`. Install
one with `adb install -r dist/android/<app>.apk`.

What the Android ports cover:

- Every app loads its bundled page in a WebView over a local origin, with the same
  shared CSS, fonts, Lucide icons and `window.roturSuite` API as desktop.
- Rotur device-link sign-in, `/v3` API calls, service sessions, permissions checks and
  external https links work natively.
- Mail and Gate requests, the Authenticator vault, Notes (including encrypted notes with
  scrypt + AES-256-GCM), Drive browsing/upload/download/delete/encryption/folders and
  local backups, Beam receive-to-Downloads, and the WebSocket apps (Sable, Games, Reel,
  Connect) are ported.
- Each APK keeps its own Rotur session in private app storage. The Drive FUSE mount is
  desktop-only and returns "not available on Android"; Drive backups are started with
  the Backup button (no hourly background scheduler). Downloaded files are saved to
  Downloads/Rotur.

## Rotur Drive

- Browses the account root (`/`) and the folders inside it.
- **Encrypt / Decrypt** a single file, or **Lock folder / Unlock folder** a whole subtree.
  Unlocking only touches encrypted files; everything else is left exactly as it was.
- **Mount** exposes the drive at `~/RoturDrive` with transparent decryption of `.enc`
  files while the password is unlocked. `--nogui` mounts and runs without a window.
- **Backups** run hourly in the background, keeping the last four plus up to twelve
  "milestone" backups where the drive size changed by 50% or more. Settings and the
  backup list live in the app's Settings dialog.

## Development notes

- Electron 45, `asar: false`, sandboxed renderers. Android uses a WebView, minSdk 26,
  targetSdk 34, OkHttp 3.14 and Gradle 8.7 / AGP 8.5.
- Network calls in renderers go through IPC on desktop and through the shared Android
  bridge on Android; the shared session never reaches an app's page except where a
  protocol needs it (Beam).
- Every app loads the same `shared/theme.css`, `shared/app.js`,
  `shared/vendor/lucide.min.js` and `shared/android-bridge.js`; app-specific style files
  only add layout for that one app.
- Shared text checker lives in `shared/text-checker/`. Rebuild its worker bundles after
  changing its source with `npm run build:text-checker`. Personal spelling words, custom
  corrections, auto-apply settings and shared checker settings are stored once for the suite at
  `~/.config/rotur-suite/text-checker.json`. It is used by Notes, Account, Mail, Drive, Sable,
  Forums and Pounce. Purple context marks are for app-specific checks such as name and username
  suggestions. Auto-apply settings live in Account because they apply to every editor.
- Secrets, tokens, backups and databases are ignored by `.gitignore`.

## Licence

MIT
