// Rotur Embed — native widget inspector for comments, polls and reactions.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runNativeApp({
  name: 'Rotur Embed',
  dir: dirname,
  iconSlug: 'embed',
  hosts: ['embed.rotur.dev', 'api.rotur.dev'],
  authKey: 'rotur-embed',
});
