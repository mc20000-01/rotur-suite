/* Account spelling help: test field, personal words and custom corrections.
   Uses the shared TextChecker store so Notes and other apps see the same data. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const KEY = 'rotur.checker.dictionary';
  const WORD_RE = /^[\p{L}][\p{L}'’-]*$/u;
  const FIX_TO_RE = /^[\p{L}\p{N}][\p{L}\p{N}'’ -]*$/u;

  if (!window.TextChecker || !$('spelling-help')) return;

  const store = window.TextChecker.store;
  let current = { words: [], corrections: [], settings: { ...store.DEFAULT_SETTINGS } };
  const AUTO_CONTROLS = [
    ['autoCapitalize', 'auto-capitalize'],
    ['autoCapitalizeI', 'auto-capitalize-i'],
    ['autoClosePairs', 'auto-close-pairs'],
  ];

  const testArea = $('spell-test');
  if (testArea) {
    window.TextChecker.attach(testArea, {
      storagePrefix: 'account.checker',
      dictionaryKey: KEY,
      mode: 'plain',
      tiers: { spelling: true, grammar: true, syntax: false },
    });
  }

  function toast(message, kind) {
    if (window.Suite && typeof window.Suite.toast === 'function') {
      window.Suite.toast(message, kind);
    }
  }

  function listItem(label, value, title, onRemove) {
    const li = document.createElement('li');
    const text = document.createElement('span');
    text.className = 'spell-value';
    text.textContent = value;
    text.title = title || value;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn ghost small danger';
    button.textContent = 'Remove';
    button.addEventListener('click', onRemove);

    li.append(text, button);
    return li;
  }

  function renderLists() {
    const wordList = $('dict-word-list');
    const fixList = $('dict-fix-list');
    if (wordList) {
      wordList.replaceChildren();
      for (const word of current.words) {
        wordList.appendChild(listItem(word, word, `Remove "${word}" from your dictionary`, async () => {
          await store.removeWord(KEY, word);
          await refreshStore();
          toast(`Removed "${word}".`);
        }));
      }
    }
    if ($('dict-word-empty')) $('dict-word-empty').hidden = current.words.length > 0;

    if (fixList) {
      fixList.replaceChildren();
      for (const correction of current.corrections) {
        fixList.appendChild(listItem(
          correction.from,
          `${correction.from}  →  ${correction.to}`,
          `Remove custom correction "${correction.from} → ${correction.to}"`,
          async () => {
            await store.removeCorrection(KEY, correction.from);
            await refreshStore();
            toast(`Removed "${correction.from} → ${correction.to}".`);
          },
        ));
      }
    }
    if ($('dict-fix-empty')) $('dict-fix-empty').hidden = current.corrections.length > 0;
  }

  function renderSettings() {
    const settings = current.settings || store.DEFAULT_SETTINGS;
    for (const [setting, id] of AUTO_CONTROLS) {
      const input = $(id);
      if (input) input.checked = Boolean(settings[setting]);
    }
  }

  async function refreshStore() {
    try {
      current = await store.get(KEY);
    } catch {
      current = { words: [], corrections: [], settings: { ...store.DEFAULT_SETTINGS } };
    }
    renderLists();
    renderSettings();
  }

  let settingsQueue = Promise.resolve();
  for (const [setting, id] of AUTO_CONTROLS) {
    const input = $(id);
    if (!input) continue;
    input.addEventListener('change', () => {
      const checked = input.checked;
      settingsQueue = settingsQueue
        .then(async () => {
          await store.setSettings(KEY, { [setting]: checked });
          await refreshStore();
        })
        .catch(() => {});
    });
  }

  const wordForm = $('dict-word-form');
  if (wordForm) {
    wordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = $('dict-word-input');
      const value = input.value.trim();
      if (!value) return;
      if (value.length > 64 || !WORD_RE.test(value)) {
        toast('Use one word (letters, apostrophe or hyphen).', 'bad');
        input.focus();
        return;
      }
      if (current.words.some((word) => word.toLowerCase() === value.toLowerCase())) {
        toast(`"${value}" is already in your dictionary.`);
        input.select();
        return;
      }
      await store.addWord(KEY, value);
      input.value = '';
      await refreshStore();
      toast(`Added "${value}" to your dictionary.`);
    });
  }

  const fixForm = $('dict-fix-form');
  if (fixForm) {
    fixForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const fromInput = $('dict-fix-from');
      const toInput = $('dict-fix-to');
      const from = fromInput.value.trim();
      const to = toInput.value.trim();
      if (!from || !to) return;
      if (from.length > 64 || !WORD_RE.test(from)) {
        toast('The misspelling must be one word (letters, apostrophe or hyphen).', 'bad');
        fromInput.focus();
        return;
      }
      if (to.length > 64 || !FIX_TO_RE.test(to)) {
        toast('The correction can use letters, numbers, spaces, apostrophes or hyphens.', 'bad');
        toInput.focus();
        return;
      }
      if (from.toLowerCase() === to.toLowerCase()) {
        toast('The misspelling and the correction are the same.', 'bad');
        toInput.focus();
        return;
      }
      await store.addCorrection(KEY, from, to);
      fromInput.value = '';
      toInput.value = '';
      await refreshStore();
      toast(`Added custom correction: "${from} → ${to}".`);
    });
  }

  store.onChange(() => {
    refreshStore();
  });

  refreshStore();
})();
