// Main-thread fallback for the shared text checker (used when a Web Worker
// cannot load, for example in a restricted WebView).
import { runCheck } from './core.mjs';

globalThis.TextCheckerEngine = { runCheck };
