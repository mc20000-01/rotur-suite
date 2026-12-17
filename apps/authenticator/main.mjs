// Rotur Authenticator — native local TOTP vault.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));

runNativeApp({
  name: 'Rotur Authenticator',
  dir: dirname,
  iconSlug: 'authenticator',
  hosts: ['api.rotur.dev', 'authenticator.rotur.dev'],
  setup({ handle }) {
    const vaultFile = () => path.join(app.getPath('userData'), 'totp-vault.json');
    handle('vault:load', () => {
      try { return JSON.parse(fs.readFileSync(vaultFile(), 'utf8')); } catch { return { accounts: [] }; }
    });
    handle('vault:save', (vault) => {
      const file = vaultFile();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(vault || { accounts: [] }, null, 2), { mode: 0o600 });
      try { fs.chmodSync(file, 0o600); } catch { /* best effort */ }
      return { ok: true };
    });
  },
});
