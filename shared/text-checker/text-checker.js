/* Shared text checker client for every Rotur Suite app.
   Exposes window.TextChecker.attach(textarea, options) and TextChecker.store. */
(function () {
  'use strict';

  const SCRIPT_URL = (document.currentScript && document.currentScript.src) || window.location.href;
  const WORKER_URL = new URL('../vendor/text-checker/worker.js', SCRIPT_URL).href;
  const FALLBACK_URL = new URL('../vendor/text-checker/fallback.js', SCRIPT_URL).href;
  const DEFAULT_DICTIONARY_KEY = 'rotur.checker.dictionary';
  const TIERS = ['spelling', 'grammar', 'syntax'];
  const SETTING_KEYS = ['autoCapitalize', 'autoCapitalizeI', 'autoClosePairs'];
  const DEFAULT_SETTINGS = { autoCapitalize: false, autoCapitalizeI: false, autoClosePairs: false };

  /* ------------------------------------------------------------ dictionary store */

  function sanitizeStore(raw) {
    const words = [];
    const seenWords = new Set();
    if (raw && Array.isArray(raw.words)) {
      for (const item of raw.words) {
        const value = String(item == null ? '' : item).trim();
        if (!value || value.length > 64) continue;
        const key = value.toLowerCase();
        if (seenWords.has(key)) continue;
        seenWords.add(key);
        words.push(value);
        if (words.length >= 2000) break;
      }
    }
    const corrections = [];
    const seenCorrections = new Set();
    if (raw && Array.isArray(raw.corrections)) {
      for (const item of raw.corrections) {
        if (!item) continue;
        const from = String(item.from == null ? '' : item.from).trim();
        const to = String(item.to == null ? '' : item.to).trim();
        if (!from || !to || from.length > 64 || to.length > 64) continue;
        const key = from.toLowerCase();
        if (seenCorrections.has(key)) continue;
        seenCorrections.add(key);
        corrections.push({ from, to });
        if (corrections.length >= 2000) break;
      }
    }
    const rawSettings = raw && raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    const settings = { ...DEFAULT_SETTINGS };
    for (const key of SETTING_KEYS) {
      if (rawSettings[key] === true) settings[key] = true;
    }
    return { words, corrections, settings };
  }

  const storeListeners = new Set();
  let ipcFailed = false;

  function ipcStore() {
    if (ipcFailed) return null;
    const api = window.roturSuite && window.roturSuite.checker;
    if (!api || typeof api.load !== 'function' || typeof api.save !== 'function') return null;
    return api;
  }

  function emitStore(data, key) {
    for (const listener of Array.from(storeListeners)) {
      try {
        listener(data, key);
      } catch {
        /* keep other listeners alive */
      }
    }
  }

  async function storeGet(key) {
    const dictKey = key || DEFAULT_DICTIONARY_KEY;
    const ipc = ipcStore();
    if (ipc) {
      try {
        return sanitizeStore(await ipc.load());
      } catch {
        ipcFailed = true;
      }
    }
    try {
      return sanitizeStore(JSON.parse(window.localStorage.getItem(dictKey) || 'null'));
    } catch {
      return sanitizeStore(null);
    }
  }

  async function storeSet(key, data, options = {}) {
    const dictKey = key || DEFAULT_DICTIONARY_KEY;
    const clean = sanitizeStore(data);
    const ipc = ipcStore();
    let saved = false;
    if (ipc) {
      try {
        await ipc.save(clean);
        saved = true;
      } catch {
        ipcFailed = true;
      }
    }
    if (!saved) {
      try {
        window.localStorage.setItem(dictKey, JSON.stringify(clean));
      } catch {
        /* storage may be unavailable; keep the in-memory result */
      }
    }
    if (!options.silent) emitStore(clean, dictKey);
    return clean;
  }

  async function storeUpdate(key, mutate) {
    const current = await storeGet(key);
    const draft = {
      words: current.words.slice(),
      corrections: current.corrections.map((item) => ({ ...item })),
      settings: { ...current.settings },
    };
    const next = mutate(draft) || draft;
    return storeSet(key, next);
  }

  const store = {
    DEFAULT_KEY: DEFAULT_DICTIONARY_KEY,
    DEFAULT_SETTINGS: { ...DEFAULT_SETTINGS },
    sanitize: sanitizeStore,
    get(key) {
      return storeGet(key || DEFAULT_DICTIONARY_KEY);
    },
    set(key, data) {
      return storeSet(key, data);
    },
    async addWord(key, word) {
      const value = String(word == null ? '' : word).trim();
      if (!value) return storeGet(key);
      return storeUpdate(key, (data) => {
        if (!data.words.some((item) => item.toLowerCase() === value.toLowerCase())) {
          data.words.push(value);
        }
        data.corrections = data.corrections.filter((item) => item.from.toLowerCase() !== value.toLowerCase());
        return data;
      });
    },
    async removeWord(key, word) {
      const value = String(word == null ? '' : word).trim().toLowerCase();
      return storeUpdate(key, (data) => {
        data.words = data.words.filter((item) => item.toLowerCase() !== value);
        return data;
      });
    },
    async addCorrection(key, from, to) {
      const f = String(from == null ? '' : from).trim();
      const t = String(to == null ? '' : to).trim();
      if (!f || !t) return storeGet(key);
      return storeUpdate(key, (data) => {
        data.corrections = data.corrections.filter((item) => item.from.toLowerCase() !== f.toLowerCase());
        data.corrections.push({ from: f, to: t });
        data.words = data.words.filter((item) => item.toLowerCase() !== f.toLowerCase());
        return data;
      });
    },
    async removeCorrection(key, from) {
      const value = String(from == null ? '' : from).trim().toLowerCase();
      return storeUpdate(key, (data) => {
        data.corrections = data.corrections.filter((item) => item.from.toLowerCase() !== value);
        return data;
      });
    },
    async setSettings(key, patch) {
      return storeUpdate(key, (data) => {
        const next = { ...DEFAULT_SETTINGS, ...data.settings };
        if (patch && typeof patch === 'object') {
          for (const name of SETTING_KEYS) {
            if (Object.prototype.hasOwnProperty.call(patch, name)) next[name] = Boolean(patch[name]);
          }
        }
        data.settings = next;
        return data;
      });
    },
    onChange(callback) {
      if (typeof callback !== 'function') return () => {};
      storeListeners.add(callback);
      return () => storeListeners.delete(callback);
    },
  };

  /* ------------------------------------------------------------ worker engine */

  let engine = null;

  function loadFallbackScript() {
    if (window.TextCheckerEngine && typeof window.TextCheckerEngine.runCheck === 'function') {
      return Promise.resolve(window.TextCheckerEngine);
    }
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-text-checker-fallback]');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.TextCheckerEngine), { once: true });
        existing.addEventListener('error', () => reject(new Error('Could not load the text checker fallback.')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = FALLBACK_URL;
      script.dataset.textCheckerFallback = '1';
      script.addEventListener('load', () => resolve(window.TextCheckerEngine), { once: true });
      script.addEventListener('error', () => reject(new Error('Could not load the text checker fallback.')), { once: true });
      document.head.appendChild(script);
    });
  }

  function switchToFallback(reason) {
    if (!engine || engine.mode === 'fallback') return;
    engine.mode = 'fallback';
    const pending = Array.from(engine.pending.values());
    engine.pending.clear();
    try {
      if (engine.worker) engine.worker.terminate();
    } catch {
      /* ignore */
    }
    engine.worker = null;
    for (const item of pending) item.reject(reason || new Error('Worker unavailable'));
  }

  function getEngine() {
    if (engine) return engine;
    engine = { mode: 'worker', worker: null, pending: new Map(), nextId: 1 };
    if (typeof window.Worker === 'function') {
      try {
        const worker = new window.Worker(WORKER_URL);
        engine.worker = worker;
        worker.onmessage = (event) => {
          const data = event.data || {};
          const item = engine.pending.get(data.id);
          if (!item) return;
          engine.pending.delete(data.id);
          if (data.error) item.reject(new Error(data.error));
          else item.resolve(Array.isArray(data.diagnostics) ? data.diagnostics : []);
        };
        worker.onerror = () => switchToFallback(new Error('Checker worker failed.'));
        worker.onmessageerror = () => switchToFallback(new Error('Checker worker message failed.'));
      } catch {
        engine.mode = 'fallback';
        engine.worker = null;
      }
    } else {
      engine.mode = 'fallback';
    }
    return engine;
  }

  function runWorkerCheck(text, options) {
    const eng = getEngine();
    if (eng.mode !== 'worker' || !eng.worker) {
      return Promise.reject(new Error('Worker unavailable'));
    }
    const id = eng.nextId;
    eng.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (eng.pending.has(id)) {
          eng.pending.delete(id);
          reject(new Error('Checker timed out.'));
        }
      }, 12000);
      eng.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        eng.worker.postMessage({ id, text, options });
      } catch (error) {
        eng.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  async function runCheckRequest(text, options) {
    try {
      return await runWorkerCheck(text, options);
    } catch (error) {
      switchToFallback(error);
      const api = await loadFallbackScript();
      if (!api || typeof api.runCheck !== 'function') {
        throw new Error('Text checker engine is not available.');
      }
      return api.runCheck(text, options);
    }
  }

  /* ------------------------------------------------------------ context helpers */

  function distance(a, b) {
    const m = a.length;
    const n = b.length;
    if (!m) return n;
    if (!n) return m;
    const d = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i += 1) d[i][0] = i;
    for (let j = 0; j <= n; j += 1) d[0][j] = j;
    for (let i = 1; i <= m; i += 1) {
      for (let j = 1; j <= n; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }
    return d[m][n];
  }

  function matchCase(original, replacement) {
    if (!replacement) return replacement;
    if (/^[A-Z\s]+$/.test(original)) return replacement.toUpperCase();
    if (/^[A-Z]/.test(original)) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
    return replacement;
  }

  // Builds a purple context check that warns about misspelled names and @mentions
  // compared with the app's known usernames and display names.
  function createNameCheck(getPeople) {
    return function checkNames(text) {
      let people = [];
      try {
        people = typeof getPeople === 'function' ? getPeople() : getPeople;
      } catch {
        people = [];
      }
      const usernames = new Map();
      const names = new Map();
      const addUsername = (value) => {
        const clean = String(value || '').trim().replace(/^@/, '');
        if (clean.length < 2 || !/^[\p{L}\p{N}_-]+$/u.test(clean)) return;
        const key = clean.toLowerCase();
        if (!usernames.has(key)) usernames.set(key, clean);
      };
      const addName = (value) => {
        const clean = String(value || '').trim();
        if (clean.length < 3) return;
        for (const part of clean.split(/[\s_-]+/)) {
          if (part.length < 3 || !/^[\p{L}][\p{L}'’-]*$/u.test(part)) continue;
          const key = part.toLowerCase();
          if (!names.has(key)) names.set(key, part);
        }
      };
      for (const person of Array.isArray(people) ? people : []) {
        if (!person) continue;
        if (typeof person === 'string') {
          addUsername(person);
          addName(person);
          continue;
        }
        addUsername(person.username || person.user || person.handle || person.author?.username);
        addName(person.displayName || person.display_name || person.name || person.display || person.author?.display_name);
      }

      const candidates = new Map();
      for (const [key, value] of names) candidates.set(key, value);
      for (const [key, value] of usernames) {
        if (!candidates.has(key)) candidates.set(key, value.charAt(0).toUpperCase() + value.slice(1));
      }
      const diagnostics = [];
      const clamp = (value) => Math.max(0, Math.min(text.length, value));

      // @mentions close to a known username.
      for (const match of text.matchAll(/(^|[^\p{L}\p{N}_])@([\p{L}\p{N}_-]{2,})/gu)) {
        const at = match.index + match[1].length;
        const token = match[2];
        const lower = token.toLowerCase();
        if (usernames.has(lower)) continue;
        let best = null;
        for (const known of usernames.keys()) {
          const max = Math.max(1, Math.floor(Math.min(lower.length, known.length) / 3) + (lower.length >= 5 ? 1 : 0));
          const d = distance(lower, known);
          if (d > 0 && d <= Math.min(2, max)) {
            if (!best || d < best.d) best = { d, value: usernames.get(known) };
          }
        }
        if (!best) continue;
        const replacement = `@${best.value}`;
        diagnostics.push({
          from: clamp(at),
          to: clamp(at + token.length + 1),
          category: 'context',
          message: `Username may be misspelled. Did you mean "${replacement}"?`,
          suggestions: [{ label: `Change to "${replacement}"`, replacement }],
        });
      }

      // Capitalized words close to a known display name or username.
      for (const match of text.matchAll(/\b\p{Lu}[\p{L}'’-]{3,}\b/gu)) {
        const token = match[0];
        const lower = token.toLowerCase();
        if (names.has(lower) || usernames.has(lower)) continue;
        let best = null;
        for (const [key, canonical] of candidates) {
          if (key.length < 4) continue;
          if (Math.abs(key.length - lower.length) > 1) continue;
          const max = Math.min(2, lower.length >= 7 ? 2 : 1);
          const d = distance(lower, key);
          if (d > 0 && d <= max) {
            if (!best || d < best.d) best = { d, value: canonical };
          }
        }
        if (!best) continue;
        const replacement = matchCase(token, best.value);
        diagnostics.push({
          from: clamp(match.index),
          to: clamp(match.index + token.length),
          category: 'context',
          message: `This name may not match a known username or display name. Did you mean "${replacement}"?`,
          suggestions: [{ label: `Change to "${replacement}"`, replacement }],
        });
      }
      return diagnostics;
    };
  }

  function sanitizeContextDiagnostics(list, textLength) {
    if (!Array.isArray(list)) return [];
    const valid = [];
    for (const item of list) {
      if (!item) continue;
      const from = Math.max(0, Math.min(textLength, Number(item.from) || 0));
      const to = Math.max(0, Math.min(textLength, Number(item.to) || 0));
      if (to <= from) continue;
      const suggestions = Array.isArray(item.suggestions)
        ? item.suggestions.filter((s) => s && typeof s.label === 'string').map((s) => ({
          label: s.label,
          replacement: typeof s.replacement === 'string' ? s.replacement : undefined,
          from: Number.isFinite(s.from) ? Math.max(0, Math.min(textLength, s.from)) : undefined,
          to: Number.isFinite(s.to) ? Math.max(0, Math.min(textLength, s.to)) : undefined,
        }))
        : [];
      valid.push({
        from,
        to,
        category: 'context',
        message: String(item.message || 'Check this text.'),
        suggestions,
      });
    }
    valid.sort((a, b) => a.from - b.from || b.to - a.to);
    const kept = [];
    for (const diag of valid) {
      if (kept.some((other) => diag.from < other.to && other.from < diag.to)) continue;
      kept.push(diag);
    }
    return kept;
  }

  function mergeContextDiagnostics(base, context) {
    if (!context.length) return base;
    const kept = context.slice();
    for (const diag of base) {
      if (context.some((other) => diag.from < other.to && other.from < diag.to)) continue;
      kept.push(diag);
    }
    kept.sort((a, b) => a.from - b.from || a.to - b.to);
    return kept;
  }

  /* ------------------------------------------------------------ edit helper */

  function applyEdit(textarea, from, to, replacement) {
    const value = textarea.value || '';
    const a = Math.max(0, Math.min(value.length, from));
    const b = Math.max(a, Math.min(value.length, to));
    textarea.focus();
    try {
      textarea.setSelectionRange(a, b);
    } catch {
      /* ignore */
    }
    let inserted = false;
    try {
      if (typeof document.execCommand === 'function') {
        inserted = document.execCommand('insertText', false, replacement);
      }
    } catch {
      inserted = false;
    }
    if (!inserted) {
      textarea.setRangeText(replacement, a, b, 'end');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  /* ------------------------------------------------------------ attach */

  function attach(textarea, options = {}) {
    if (!textarea) throw new Error('TextChecker.attach needs a textarea element.');
    if (!window.TextCheckerOverlay) {
      throw new Error('Load editor-overlay.js before text-checker.js.');
    }

    const mode = options.mode === 'plain' ? 'plain' : 'markdown';
    const storagePrefix = String(options.storagePrefix || 'textchecker');
    const dictionaryKey = String(options.dictionaryKey || DEFAULT_DICTIONARY_KEY);
    const debounceMs = Number.isFinite(options.debounceMs) ? Math.max(0, options.debounceMs) : 350;
    const tierDefaults = { spelling: true, grammar: true, syntax: true, ...(options.tiers || {}) };
    const contextCheck = typeof options.contextCheck === 'function' ? options.contextCheck : null;
    const overlay = new window.TextCheckerOverlay(textarea);

    let destroyed = false;
    let requestSeq = 0;
    let debounceTimer = 0;
    let dictionary = { words: [], corrections: [], settings: { ...DEFAULT_SETTINGS } };
    let settings = { ...DEFAULT_SETTINGS };
    let autoBusy = false;
    const ignored = new Set();

    function readTier(tier) {
      try {
        const raw = window.localStorage.getItem(`${storagePrefix}.${tier}`);
        if (raw === '0') return false;
        if (raw === '1') return true;
      } catch {
        /* storage unavailable */
      }
      return tierDefaults[tier] !== false;
    }

    const tiers = {
      spelling: readTier('spelling'),
      grammar: readTier('grammar'),
      syntax: mode === 'markdown' ? readTier('syntax') : false,
    };

    function saveTier(tier, on) {
      try {
        window.localStorage.setItem(`${storagePrefix}.${tier}`, on ? '1' : '0');
      } catch {
        /* storage unavailable */
      }
    }

    const chipButtons = new Map();

    function renderChips() {
      for (const [tier, button] of chipButtons) {
        const on = Boolean(tiers[tier]);
        button.setAttribute('aria-pressed', String(on));
        button.classList.toggle('is-off', !on);
      }
    }

    function makeChips(container) {
      if (!container) return;
      for (const tier of TIERS) {
        if (mode === 'plain' && tier === 'syntax') continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `tc-chip tc-chip-${tier}`;
        button.title = `Toggle ${tier} checks`;
        const text = document.createElement('span');
        text.textContent = tier.charAt(0).toUpperCase() + tier.slice(1);
        button.append(text);
        button.addEventListener('click', () => setTier(tier, !tiers[tier]));
        container.appendChild(button);
        chipButtons.set(tier, button);
      }
      renderChips();
    }

    function anyTierOn() {
      return Boolean(tiers.spelling || tiers.grammar || (mode === 'markdown' && tiers.syntax));
    }

    function readSettings(raw) {
      const next = { ...DEFAULT_SETTINGS };
      if (raw && typeof raw === 'object') {
        for (const key of SETTING_KEYS) if (raw[key] === true) next[key] = true;
      }
      return next;
    }

    async function loadDictionary() {
      try {
        dictionary = await store.get(dictionaryKey);
      } catch {
        dictionary = { words: [], corrections: [], settings: { ...DEFAULT_SETTINGS } };
      }
      settings = readSettings(dictionary && dictionary.settings);
    }

    /* Auto-apply helpers */

    function replaceTextRange(from, to, replacement, selectionStart, selectionEnd) {
      const ta = textarea;
      const before = ta.value || '';
      const prevBusy = autoBusy;
      let native = false;
      autoBusy = true;
      try {
        try {
          ta.setSelectionRange(from, to);
        } catch {
          /* ignore */
        }
        try {
          if (typeof document.execCommand === 'function') {
            native = document.execCommand('insertText', false, replacement);
          }
        } catch {
          native = false;
        }
        if (!native) {
          ta.setRangeText(replacement, from, to, 'end');
        }
        if (Number.isFinite(selectionStart)) {
          try {
            ta.setSelectionRange(selectionStart, Number.isFinite(selectionEnd) ? selectionEnd : selectionStart);
          } catch {
            /* ignore */
          }
        }
      } finally {
        autoBusy = prevBusy;
      }
      const changed = (ta.value || '') !== before;
      if (changed && !native) {
        overlay.setDiagnostics([]);
        overlay.syncGeometry();
      }
      return changed;
    }

    const AUTO_ABBREVIATIONS = new Set([
      'mr', 'mrs', 'ms', 'dr', 'prof', 'st', 'vs', 'etc', 'eg', 'ie', 'no', 'fig',
      'approx', 'dept', 'inc', 'ltd', 'jr', 'sr', 'al', 'co', 'corp', 'vol', 'pp',
    ]);

    function isSentenceStart(value, wordStart) {
      if (wordStart <= 0) return true;
      let i = wordStart - 1;
      let newlines = 0;
      while (i >= 0 && /[ \t\r\n]/.test(value[i])) {
        if (value[i] === '\n') newlines += 1;
        i -= 1;
      }
      if (i < 0) return true;
      const ch = value[i];
      if (ch === '.' || ch === '!' || ch === '?') {
        const before = value.slice(Math.max(0, i - 40), i);
        const token = before.match(/([A-Za-z]+(?:\.[A-Za-z]+)*)$/);
        const prev = token ? token[1] : '';
        if (prev) {
          const normalized = prev.toLowerCase().replace(/\./g, '');
          if (prev.length === 1 || AUTO_ABBREVIATIONS.has(normalized)) return false;
        }
        return true;
      }
      return newlines >= 2;
    }

    function isBoundaryChar(ch) {
      return /[\s.,;:!?()[\]{}"'”’]/u.test(ch);
    }

    function applyAutoFixes(event) {
      if (!settings.autoCapitalize && !settings.autoCapitalizeI) return false;
      const ta = textarea;
      const value = ta.value || '';
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (start == null || end == null || start !== end) return false;
      const caret = start;

      if (settings.autoCapitalize && caret > 0) {
        const ch = value[caret - 1];
        if (ch >= 'a' && ch <= 'z') {
          const wordStart = caret - 1;
          const before = wordStart === 0 ? '' : value[wordStart - 1];
          if (!before || !/[\p{L}\p{N}'’]/u.test(before)) {
            if (isSentenceStart(value, wordStart)) {
              return replaceTextRange(wordStart, wordStart + 1, ch.toUpperCase(), caret, caret);
            }
          }
        }
      }

      if (settings.autoCapitalizeI && event) {
        const typedBoundary = event.inputType === 'insertLineBreak'
          || event.inputType === 'insertParagraph'
          || (typeof event.data === 'string' && event.data.length === 1 && isBoundaryChar(event.data));
        if (typedBoundary) {
          let tokenEnd = caret;
          while (tokenEnd > 0 && /[\s.,;:!?()[\]{}"”’]/u.test(value[tokenEnd - 1])) tokenEnd -= 1;
          const before = value.slice(0, tokenEnd);
          const match = before.match(/(^|[^\p{L}\p{N}'’])(i(?:['’](?:m|ve|ll|d))?)$/iu);
          if (match) {
            const token = match[2];
            const from = tokenEnd - token.length;
            if (from >= 0 && value[from] === 'i') {
              return replaceTextRange(from, from + 1, 'I', caret, caret);
            }
          }
        }
      }
      return false;
    }

    const AUTO_PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
    const AUTO_CLOSERS = new Set([')', ']', '}', '"', "'", '`']);

    function onKeyDownAutoPair(event) {
      if (destroyed || !settings.autoClosePairs) return;
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;
      if (!key || key.length !== 1) return;
      const ta = textarea;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (start == null || end == null) return;
      const value = ta.value || '';

      if (AUTO_CLOSERS.has(key) && start === end && value[start] === key) {
        event.preventDefault();
        try {
          ta.setSelectionRange(start + 1, start + 1);
        } catch {
          /* ignore */
        }
        return;
      }

      const close = AUTO_PAIRS[key];
      if (!close) return;
      if (key === "'" && start === end && start > 0 && /[\p{L}\p{N}]/u.test(value[start - 1])) return;

      if (start !== end) {
        event.preventDefault();
        const selected = value.slice(start, end);
        replaceTextRange(start, end, key + selected + close, start + 1, start + 1 + selected.length);
        scheduleCheck(debounceMs);
        return;
      }

      if ((key === '"' || key === "'" || key === '`') && start < value.length && /[\p{L}\p{N}]/u.test(value[start])) return;
      event.preventDefault();
      replaceTextRange(start, start, key + close, start + 1, start + 1);
      scheduleCheck(debounceMs);
    }

    async function runContextCheck(text) {
      if (!contextCheck) return [];
      try {
        const list = await contextCheck(text, { textarea });
        return sanitizeContextDiagnostics(list, text.length);
      } catch (error) {
        console.warn('[TextChecker]', error && error.message ? error.message : error);
        return [];
      }
    }

    async function checkNow() {
      if (destroyed) return;
      clearTimeout(debounceTimer);
      const text = textarea.value || '';
      if (!text || !anyTierOn()) {
        overlay.setDiagnostics([]);
        return;
      }
      const seq = requestSeq + 1;
      requestSeq = seq;
      const payload = {
        mode,
        tiers: {
          spelling: Boolean(tiers.spelling),
          grammar: Boolean(tiers.grammar),
          syntax: mode === 'markdown' && Boolean(tiers.syntax),
        },
        words: dictionary.words,
        corrections: dictionary.corrections,
      };
      try {
        const [result, contextList] = await Promise.all([
          runCheckRequest(text, payload),
          runContextCheck(text),
        ]);
        if (destroyed || seq !== requestSeq) return;
        if ((textarea.value || '') !== text) return;
        const filtered = result.filter((diag) => !(
          diag.category === 'spelling' && diag.word && ignored.has(diag.word.toLowerCase())
        ));
        overlay.setDiagnostics(mergeContextDiagnostics(filtered, contextList));
      } catch (error) {
        if (!destroyed && seq === requestSeq) {
          console.warn('[TextChecker]', error && error.message ? error.message : error);
        }
      }
    }

    function scheduleCheck(delay) {
      if (destroyed) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        checkNow();
      }, delay == null ? debounceMs : delay);
    }

    function runNow() {
      if (destroyed) return;
      requestSeq += 1;
      clearTimeout(debounceTimer);
      overlay.setDiagnostics([]);
      checkNow();
    }

    function onInput(event) {
      requestSeq += 1;
      clearTimeout(debounceTimer);
      if (!autoBusy) applyAutoFixes(event);
      debounceTimer = setTimeout(() => {
        checkNow();
      }, debounceMs);
    }

    async function onFocus() {
      if (destroyed) return;
      await loadDictionary();
      if (!destroyed) scheduleCheck(0);
    }

    function setTier(tier, on) {
      tiers[tier] = Boolean(on);
      saveTier(tier, tiers[tier]);
      renderChips();
      runNow();
    }

    overlay.setHandlers({
      onFix(diag, suggestion) {
        if (typeof suggestion.replacement !== 'string') return;
        const from = Number.isFinite(suggestion.from) ? suggestion.from : diag.from;
        const to = Number.isFinite(suggestion.to) ? suggestion.to : diag.to;
        applyEdit(textarea, from, to, suggestion.replacement);
        runNow();
      },
      onIgnore(diag) {
        if (diag.word) ignored.add(diag.word.toLowerCase());
        const current = overlay.getDiagnostics().filter((item) => !(
          item.category === 'spelling' && item.word && ignored.has(item.word.toLowerCase())
        ));
        overlay.setDiagnostics(current);
      },
      async onAddWord(diag) {
        if (!diag.word) return;
        try {
          await store.addWord(dictionaryKey, diag.word);
        } catch {
          /* ignore and re-read */
        }
        ignored.delete(diag.word.toLowerCase());
        await loadDictionary();
        runNow();
      },
    });

    makeChips(options.toggleContainer || null);
    textarea.addEventListener('input', onInput);
    textarea.addEventListener('keydown', onKeyDownAutoPair);
    window.addEventListener('focus', onFocus);
    const offStore = store.onChange(async () => {
      if (destroyed) return;
      await loadDictionary();
      if (!destroyed) scheduleCheck(0);
    });

    // Initial load and first check.
    loadDictionary().then(() => {
      if (!destroyed) runNow();
    });

    return {
      element: textarea,
      dictionaryKey,
      refresh() {
        if (destroyed) return Promise.resolve();
        return (async () => {
          await loadDictionary();
          if (!destroyed) runNow();
        })();
      },
      recheck() {
        if (!destroyed) runNow();
      },
      clear() {
        requestSeq += 1;
        clearTimeout(debounceTimer);
        overlay.clear();
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        requestSeq += 1;
        clearTimeout(debounceTimer);
        textarea.removeEventListener('input', onInput);
        textarea.removeEventListener('keydown', onKeyDownAutoPair);
        window.removeEventListener('focus', onFocus);
        offStore();
        overlay.destroy();
        for (const button of chipButtons.values()) button.remove();
        chipButtons.clear();
      },
      setTiers(next) {
        if (!next) return;
        for (const tier of TIERS) {
          if (!(tier in next)) continue;
          if (mode === 'plain' && tier === 'syntax') continue;
          tiers[tier] = Boolean(next[tier]);
          saveTier(tier, tiers[tier]);
        }
        renderChips();
        runNow();
      },
      getTiers() {
        return { ...tiers };
      },
      getDiagnostics() {
        return overlay.getDiagnostics();
      },
    };
  }

  window.TextChecker = {
    version: '1.1.0',
    attach,
    store,
    createNameCheck,
  };
})();
