# Rotur Suite

A set of native desktop apps for [Rotur](https://rotur.dev), built with Electron and
sharing **one Rotur sign-in**. Each app is its own AppImage with its own window and
desktop entry, so they launch from rofi or the app menu.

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

- `shared/theme.css` — the **one stylesheet**: solid colours, the account's accent, and
  the shared components (toolbar, list, fields, tabs, toast, permissions banner).
- `shared/app.js` — the **one script base**: sign-in UI (`SuiteAuth`), small helpers
  (`Suite`), and the permissions banner (`SuitePermissions`).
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

- Electron 45, `asar: false`, sandboxed renderers.
- Network calls in renderers go through IPC; the shared session never reaches an app's
  page except where a protocol needs it (Beam).
- Secrets, tokens, backups and databases are ignored by `.gitignore`.

## Licence

MIT
