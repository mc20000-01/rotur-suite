// Classic Web Worker entry for the shared text checker.
import { runCheck } from './core.mjs';

self.onmessage = async (event) => {
  const { id, text, options } = event.data || {};
  try {
    const diagnostics = await runCheck(text, options || {});
    self.postMessage({ id, diagnostics });
  } catch (error) {
    self.postMessage({ id, error: String(error && error.message ? error.message : error) });
  }
};
