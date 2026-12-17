import { app } from 'electron';

// Must run before app is ready. Keeps the desktop apps opening reliably across
// mixed Linux GPU/Wayland setups (software rendering is fine for these UIs).
export function applyElectronFixes() {
  app.disableHardwareAcceleration();

  if (!process.argv.some((a) => a.startsWith('--ozone-platform'))) {
    if (process.env.WAYLAND_DISPLAY) {
      app.commandLine.appendSwitch('ozone-platform', 'wayland');
    } else {
      app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
    }
  }
}

// Show a hidden window even if Electron never fires 'ready-to-show' (some pages
// never report a first paint, which left the GUI invisible).
export function revealWhenReady(window, timeoutMs = 1500) {
  let shown = false;
  const reveal = () => {
    if (shown) return;
    shown = true;
    try {
      if (!window.isDestroyed()) window.show();
    } catch {}
  };
  window.once('ready-to-show', reveal);
  window.webContents.once('did-finish-load', reveal);
  window.webContents.once('did-fail-load', reveal);
  const timer = setTimeout(reveal, timeoutMs);
  window.once('closed', () => clearTimeout(timer));
}
