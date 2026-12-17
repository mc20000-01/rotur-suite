// Rotur Forums — native community forum client.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runNativeApp({
  name: 'Rotur Forums',
  dir: dirname,
  iconSlug: 'forums',
  hosts: ['forums.rotur.dev', 'api.rotur.dev'],
  authKey: 'rotur-forums',
});
