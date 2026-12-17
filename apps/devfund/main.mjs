// Rotur devFund — native crowdfunding browser.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runNativeApp({
  name: 'Rotur devFund',
  dir: dirname,
  iconSlug: 'devfund',
  hosts: ['devfund.rotur.dev', 'api.rotur.dev'],
  authKey: 'rotur-devfund',
});
