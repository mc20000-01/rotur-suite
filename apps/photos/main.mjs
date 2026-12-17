// Rotur Photos — native photo gallery.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runNativeApp({
  name: 'Rotur Photos',
  dir: dirname,
  iconSlug: 'photos',
  hosts: ['photos.rotur.dev', 'api.rotur.dev'],
  authKey: 'rotur-photos',
});
