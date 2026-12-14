// Rotur Place — local desktop build (bundled web UI) with remote fallback.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLocalApp } from '../../shared/local-app.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runLocalApp({ name: 'Rotur Place', dir: dirname, slug: 'place', targetUrl: 'https://place.rotur.dev' });
