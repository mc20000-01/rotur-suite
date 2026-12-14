#!/usr/bin/env node
// Installs the suite's AppImages for the current user so rofi and the app menu launch them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { WEB_APPS } from '../shared/rotur-apps.mjs';

const home = os.homedir();
const binDir = path.join(home, '.local', 'bin');
const iconDir = path.join(home, '.local', 'share', 'icons', 'hicolor', '512x512', 'apps');
const applicationsDir = path.join(home, '.local', 'share', 'applications');

const nativeApps = [
  { key: 'account', name: 'Rotur Account', artifact: 'dist/account/RoturAccount.AppImage', icon: 'build/account/icon.png', exec: 'rotur-account', categories: 'Network;Utility;', keywords: 'rotur;account;token;api;', comment: 'Your Rotur account, token and API console' },
  { key: 'drive', name: 'Rotur Drive', artifact: 'dist/drive/RoturDrive.AppImage', icon: 'build/drive/icon.png', exec: 'rotur-drive', categories: 'Network;FileManager;Utility;', keywords: 'rotur;drive;files;storage;', comment: "Your Rotur app's files and folders" },
  { key: 'notes', name: 'Rotur Notes', artifact: 'dist/notes/RoturNotes.AppImage', icon: 'build/notes/icon.png', exec: 'rotur-notes', categories: 'Utility;TextEditor;', keywords: 'rotur;notes;encrypted;password;', comment: 'Notes with optional password encryption, stored in your Rotur drive' },
  { key: 'mail', name: 'Rotur Mail', artifact: 'dist/mail/RoturMail.AppImage', icon: 'build/mail/icon.png', exec: 'rotur-mail', categories: 'Network;Utility;', keywords: 'rotur;mail;rmail;email;', comment: 'Read and send rMail with your Rotur account' },
  { key: 'beam', name: 'Rotur Beam', artifact: 'dist/beam/RoturBeam.AppImage', icon: 'build/beam/icon.png', exec: 'rotur-beam', categories: 'Network;Utility;', keywords: 'rotur;beam;files;transfer;webrtc;', comment: 'Send files directly between your Rotur devices' },
  { key: 'gate', name: 'Rotur Gate', artifact: 'dist/gate/RoturGate.AppImage', icon: 'build/gate/icon.png', exec: 'rotur-gate', categories: 'Network;Utility;', keywords: 'rotur;gate;links;url;shortener;', comment: 'Create and manage short links with gate.rotur.dev' },
];

const webApps = WEB_APPS.map((app) => ({
  key: app.slug,
  name: app.window,
  artifact: `dist/${app.slug}/Rotur${app.product.replace(/\s+/g, '')}.AppImage`,
  icon: `build/${app.slug}/icon.png`,
  exec: `rotur-${app.slug}`,
  categories: 'Network;Utility;',
  keywords: app.keywords,
  comment: app.comment,
}));

const apps = [...nativeApps, ...webApps];

const available = apps.filter((app) => {
  if (fs.existsSync(path.resolve(app.artifact))) return true;
  console.warn(`Skipping ${app.name}: ${app.artifact} not built yet.`);
  return false;
});
if (!available.length) {
  console.error('No AppImages found. Run "npm run dist" or "bash scripts/build.sh all" first.');
  process.exit(1);
}

fs.mkdirSync(binDir, { recursive: true });
fs.mkdirSync(iconDir, { recursive: true });
fs.mkdirSync(applicationsDir, { recursive: true });

// Drop the earlier single-app install so rofi does not show two of everything.
for (const stale of ['rotur-suite.AppImage', 'rotur-web.AppImage']) {
  fs.rmSync(path.join(binDir, stale), { force: true });
}
for (const stale of ['rotur-suite.desktop', 'rotur-web.desktop']) {
  fs.rmSync(path.join(applicationsDir, stale), { force: true });
}
fs.rmSync(path.join(iconDir, 'rotur-suite.png'), { force: true });
fs.rmSync(path.join(iconDir, 'rotur-web.png'), { force: true });

const installed = [];
for (const app of available) {
  const target = path.join(binDir, `${app.exec}.AppImage`);
  fs.copyFileSync(path.resolve(app.artifact), target);
  fs.chmodSync(target, 0o755);

  const iconTarget = path.join(iconDir, `${app.exec}.png`);
  fs.copyFileSync(path.resolve(app.icon), iconTarget);

  const desktopFile = path.join(applicationsDir, `${app.exec}.desktop`);
  fs.writeFileSync(
    desktopFile,
    `[Desktop Entry]
Type=Application
Name=${app.name}
GenericName=${app.name}
Comment=${app.comment}
Exec=sh -c 'exec "$1" \${WAYLAND_DISPLAY:+--ozone-platform=wayland} "\${@:2}"' _ "${target}" %U
TryExec=${target}
Icon=${iconTarget}
Terminal=false
Categories=${app.categories}
Keywords=${app.keywords}
StartupWMClass=${app.exec}
`,
  );
  fs.chmodSync(desktopFile, 0o644);
  installed.push({ target, desktopFile, iconTarget });
}

// Background (no-GUI) launcher for Rotur Drive: mounts ~/RoturDrive and stays running.
const noguiDesktop = path.join(applicationsDir, 'rotur-drive-nogui.desktop');
const driveTarget = path.join(binDir, 'rotur-drive.AppImage');
fs.writeFileSync(
  noguiDesktop,
  `[Desktop Entry]
Type=Application
Name=Rotur Drive (Background)
GenericName=Rotur Drive Background
Comment=Mounts ~/RoturDrive and stays running without a window
Exec=sh -c 'exec "$1" \${WAYLAND_DISPLAY:+--ozone-platform=wayland} --nogui "\${@:2}"' _ "${driveTarget}" %U
TryExec=${driveTarget}
Icon=${path.join(iconDir, 'rotur-drive.png')}
Terminal=false
Categories=Network;FileManager;Utility;
Keywords=rotur;drive;mount;background;nogui;
StartupNotify=false
`,
);
fs.chmodSync(noguiDesktop, 0o644);
console.log(`  ${noguiDesktop}`);

for (const [command, args] of [
  ['update-desktop-database', [applicationsDir]],
  ['gtk-update-icon-cache', [path.join(home, '.local', 'share', 'icons', 'hicolor')]],
]) {
  try {
    execFileSync(command, args, { stdio: 'ignore' });
  } catch {
    /* optional tooling */
  }
}

console.log('Installed:');
for (const item of installed) {
  console.log(`  ${item.target}`);
  console.log(`  ${item.desktopFile}`);
}
console.log(`\nLaunch any of them from rofi: ${available.map((a) => a.name).join(', ')}.`);
