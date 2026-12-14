// Rotur originChats — local desktop build (bundled web UI) with remote fallback.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLocalApp } from '../../shared/local-app.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
runLocalApp({ name: 'Rotur originChats', dir: dirname, slug: 'originchats', targetUrl: 'https://originchats.com' });
