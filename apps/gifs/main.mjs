// Rotur Gifs — native GIF search for originChats.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runNativeApp({
  name: 'Rotur Gifs',
  dir: dirname,
  iconSlug: 'gifs',
  hosts: ['gifs.originchats.com', 'api.rotur.dev'],
});
