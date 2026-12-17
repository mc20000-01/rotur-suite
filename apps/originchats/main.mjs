// Rotur originChats — native server info and activity browser.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runNativeApp({
  name: 'Rotur originChats',
  dir: dirname,
  iconSlug: 'originchats',
  hosts: ['chats.mistium.com', 'originchats.mistium.com', 'originchats.com', 'api.rotur.dev'],
});
