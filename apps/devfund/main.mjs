// Rotur devFund — local desktop build (bundled web UI) with remote fallback.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLocalApp } from '../../shared/local-app.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runLocalApp({ name: 'Rotur devFund', dir: dirname, slug: 'devfund', targetUrl: 'https://devfund.rotur.dev' });
