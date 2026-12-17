// Rotur Pounce — native microblog client.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runNativeApp({
  name: 'Rotur Pounce',
  dir: dirname,
  iconSlug: 'pounce',
  hosts: ['api.rotur.dev'],
});
