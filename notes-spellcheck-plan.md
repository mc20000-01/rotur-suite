# Rotur Notes — Spellcheck / Grammar / Syntax Checker Plan

Status: **updated plan, implementation starting**. Updated for the shared checker library and the Account spelling help.

Date: 2026-12-19

## 1. Current setup

- **App:** Rotur Notes (`apps/notes/`).
- **Framework:** none. Plain HTML, CSS, and JavaScript.
- **Shell:** Electron 45. Renderer is sandboxed, `contextIsolation` is on, Node is off in the page.
- **Editor:** one `<textarea id="note-body">` in `apps/notes/index.html`.
  - Styled in `apps/notes/style.css`.
  - Logic in `apps/notes/renderer.js`.
  - `spellcheck="false"` today.
- **Markdown:** not rendered today. The body is stored as raw text.
- **CSP:** strict. `script-src 'self'`, `style-src 'self'`, `connect-src 'none'`. All libraries must be local. No CDN. No inline scripts.
- **Shared layer:** `shared/theme.css`, `shared/app.js`, local vendor files in `shared/vendor/`.
- **Android:** WebView ports copy all of `apps/notes` and `shared`. The same web code must work in Electron and Android.
- **Build:** no renderer bundler. Scripts are classic `<script>` tags.

## 2. Libraries (dev only, 100% free, offline, no WASM)

| Need | Library | Reason |
| --- | --- | --- |
| Spelling | `nspell` + `dictionary-en` | Small, maintained, Hunspell dictionaries. `correct()`, `suggest()`, personal words. |
| Grammar / style | Own rule module (LanguageTool-style) | Safe rules with exact fixes. No large runtime. |
| Code syntax in fences | `@lezer/javascript`, `@lezer/json`, `@lezer/python`, `@lezer/css`, `@lezer/html` | Real parsers with exact error positions. No WebAssembly. |
| Markdown syntax outside fences | Own scanner | One scanner gives prose, code, URL, and syntax ranges. |
| Markdown preview | `markdown-it` + `dompurify` | Classic builds. GFM tables built in. Sanitizes HTML. |
| Build tool | `esbuild` | Bundles the checker once. Built files are committed. |

Not used: `harper.js` (about 20 MB WASM, needs CSP change, early access), `write-good` (old, style only), LanguageTool (needs a server).

## 3. Shared checker library layout

Core checker and reusable UI live in `shared/text-checker/`, not inside `apps/notes/`.

```text
shared/text-checker/
  src/
    core.mjs           # runCheck(text, options) -> diagnostics
    markdown-ranges.mjs# Markdown scanner: prose, code, URL ranges + Markdown syntax rules
    grammar-rules.mjs  # Blue rules and suggestions
    spelling.mjs       # nspell setup, personal words, custom corrections
    code-syntax.mjs    # Lezer checks for fenced code blocks
    worker.mjs         # Web Worker entry
    fallback.mjs       # Main-thread entry (same core)
  text-checker.js      # TextChecker.attach(), store, toggle chips, popover logic
  editor-overlay.js    # Backdrop, underline spans, scroll/resize sync, click hit-test
  text-checker.css     # Backdrop, wavy underlines, popover, toggle chips
shared/vendor/text-checker/
  worker.js            # Built bundle (nspell + dictionaries embedded)
  fallback.js          # Built bundle for main-thread fallback
shared/vendor/
  markdown-it.min.js   # Vendored
  purify.min.js        # Vendored
```

### API

```js
const instance = TextChecker.attach(textarea, {
  storagePrefix: 'notes.checker',          // toggle state key prefix
  dictionaryKey: 'rotur.checker.dictionary', // shared personal dictionary key
  mode: 'markdown',                        // 'markdown' (Notes) or 'plain' (Rmail)
  tiers: { spelling: true, grammar: true, syntax: true },
  toggleContainer: element,                // optional. Chips are created here.
});
```

Methods:

- `instance.refresh()` — re-read the dictionary, re-render backdrop, re-check now.
- `instance.recheck()` — re-check current text.
- `instance.clear()` — wipe backdrop and diagnostics, close popover, cancel pending check. Used on note switch and vault lock.
- `instance.destroy()` — clear, remove listeners, unwrap textarea, stop worker.
- `instance.setTiers(...)` / `instance.getDiagnostics()`.

Options:

- `storagePrefix` — keeps toggle settings separate per app (`notes.checker`, `rmail.checker`).
- `dictionaryKey` — default `'rotur.checker.dictionary'`.
- `mode` — `'markdown'` runs Markdown rules and code syntax. `'plain'` runs spelling + grammar only.
- `tiers` — default on for all three.
- `toggleContainer` — if given, Spelling / Grammar / Syntax chips are rendered there. In `plain` mode the Syntax chip is hidden.

### Personal dictionary and cross-app sharing

On desktop, the dictionary is stored in one shared file for the whole suite:

```text
~/.config/rotur-suite/text-checker.json
```

Shape:

```json
{
  "words": ["Rotur", "originOS"],
  "corrections": [{ "from": "teh", "to": "the" }]
}
```

- New IPC handlers `checker:load` and `checker:save` live in `shared/rotur-lib.mjs`.
- Exposed as `window.roturSuite.checker` in `shared/preload.cjs` and the legacy preload files.
- All apps read the same file, so a word added in Notes is known in Rmail, and Account edits apply everywhere. Apps re-read it when the window gains focus.
- Android (per-app WebView storage) falls back to `localStorage` under `dictionaryKey`. No cross-app sharing on Android.

## 4. Tiers

### Red — Spelling
- `nspell` + US English dictionary.
- Skip fenced code, inline code, URLs, HTML tags, and Markdown syntax tokens.
- Ignore short all-caps words and camelCase words.
- Personal words (`words`) are never flagged.
- Custom corrections (`corrections`) are checked first and override normal spelling, even when the normal dictionary would accept the word. Red underline with the custom fix.
- Fixes: suggestions, "Ignore" (this session), "Add to dictionary".

### Blue — Grammar / style (prose only, never code)
- Repeated words, double spaces, space before punctuation, missing space after punctuation.
- Sentence start capitalization.
- Common confusions: `could of` / `should of` / `would of` / `must of` / `might of` → `have`, `their is/are/was/were` → `there`, `your welcome` → `you're welcome`, `irregardless` → `regardless`, `could care less` → `couldn't care less`, `for all intensive purposes` → `for all intents and purposes`.
- `a` / `an` before vowel sounds (simple heuristic).
- Repeated `!!` / `??` as style.
- A few wordy phrases (`in order to` → `to`, `due to the fact that` → `because`).
- Overlapping spelling errors are dropped when a grammar rule covers the same text.

### Green — Syntax
- **Markdown outside code:** unclosed fence, malformed link/image (missing `)`, empty URL), broken table (column count mismatch), heading without a space after `#`, more than six `#`.
- **Code inside fenced blocks:**
  - `js`, `javascript`, `jsx`, `mjs`, `cjs` → JavaScript parser
  - `ts`, `typescript`, `tsx` → TypeScript parser
  - `json` → JSON parser
  - `py`, `python`, `python3` → Python parser
  - `css` → CSS parser
  - `html`, `htm` → HTML parser
  - Unknown tag: skip. No false positives.
  - No auto-fix for code syntax errors.

## 5. Underline overlay and worker

- Keep the native textarea. No replacement. Cursor, selection, undo/redo, IME stay native.
- Attach wraps the textarea in `.tc-wrap` and inserts a `.tc-backdrop` behind a transparent-text textarea.
- Backdrop shows the same text with `<span>` markers. CSS wavy underlines:
  - Red `#ef4444`: spelling
  - Blue `#3b82f6`: grammar
  - Green `#22c55e`: syntax
- JS copies font, line height, padding, wrapping, width, and height to the backdrop. Scroll and resize are synced.
- 350 ms debounce. Worker gets `{ id, text, tiers, mode, words, corrections }`. Stale ids are dropped. Worker failure falls back to `fallback.js` on the main thread.
- Only code/URL/HTML ranges are masked out for prose checks. Backdrop text updates on input. Underline spans update only when results arrive.

### Popover
- Click an underlined span. Read the caret offset and open a popover near the click.
- Shows category, message, and one-click fixes.
- Spelling also shows "Ignore" and "Add to dictionary".
- Close on Esc, outside click, typing, scroll, or clear.
- Apply a fix with `execCommand('insertText')` (keeps undo history), fallback `setRangeText` + input event.

## 6. Notes app changes (app-specific)

- `apps/notes/index.html`: add `text-checker.css`, scripts, workspace wrapper, preview pane, toggle container, Preview button, CSP `worker-src 'self'`.
- `apps/notes/markdown-preview.js`: preview with `markdown-it` + `DOMPurify`. Links open with `openExternal`. GFM tables, headings, bold/italic, lists, blockquotes, links, fenced code with language tags.
- **Preview layout:** side-by-side split when the window is wide (≥ 980 px). On narrow windows and Android, the Preview button swaps between editor and preview.
- `apps/notes/style.css`: workspace layout, preview style, tools row.
- `apps/notes/renderer.js`: attach checker (`mode: 'markdown'`, `storagePrefix: 'notes.checker'`), call `refresh()` in `fillEditor`, `clear()` in `resetEditor`, wire preview, and scroll sync.

Vault safety: `resetEditor()` calls `checker.clear()`. No decrypted text stays in the backdrop or popover after note switch or vault lock.

## 7. Account app — Spelling help

New card in the Account app:

- **Test box:** small plain-mode textarea using `TextChecker.attach` (`mode: 'plain'`, `storagePrefix: 'account.checker'`). Shows underlines and the click popover, so users can test words and add a wrongly flagged word right there.
- **Personal words:** add and remove words that should never be flagged. Saved in shared `words`.
- **Custom corrections:** add and remove `misspelling → correction` pairs. Saved in shared `corrections`. Used before normal spelling in every app.
- Loading, adding, removing, and validation live in `apps/account/spelling.js`. Card markup in `apps/account/index.html`, styles in `apps/account/style.css`.
- Works without sign-in? No: Account content is behind sign-in as today. The dictionary file is local, not synced to Rotur.

## 8. Shared desktop and preload changes

| File | Change |
| --- | --- |
| `shared/rotur-lib.mjs` | Add `checker:load` / `checker:save` IPC with safe read/write of `~/.config/rotur-suite/text-checker.json` and input limits. |
| `shared/preload.cjs` | Expose `checker: { load, save }`. |
| `apps/{account,beam,drive,gate,mail,notes}/preload.cjs` | Same two lines. |

No change to `shared/android-bridge.js`. Android uses the localStorage fallback.

## 9. Files summary

### Create
- `shared/text-checker/src/core.mjs`
- `shared/text-checker/src/markdown-ranges.mjs`
- `shared/text-checker/src/grammar-rules.mjs`
- `shared/text-checker/src/spelling.mjs`
- `shared/text-checker/src/code-syntax.mjs`
- `shared/text-checker/src/worker.mjs`
- `shared/text-checker/src/fallback.mjs`
- `shared/text-checker/text-checker.js`
- `shared/text-checker/editor-overlay.js`
- `shared/text-checker/text-checker.css`
- `shared/vendor/text-checker/worker.js` (built)
- `shared/vendor/text-checker/fallback.js` (built)
- `shared/vendor/markdown-it.min.js`
- `shared/vendor/purify.min.js`
- `scripts/build-text-checker.mjs`
- `apps/notes/markdown-preview.js`
- `apps/account/spelling.js`

### Modify
- `apps/notes/index.html`, `apps/notes/style.css`, `apps/notes/renderer.js`
- `apps/account/index.html`, `apps/account/style.css`
- `shared/rotur-lib.mjs`
- `shared/preload.cjs`, six legacy `preload.cjs` files
- `package.json` (devDependencies + `build:text-checker`)
- `README.md` (short build note)

## 10. Build and checks

- `npm run build:text-checker` builds worker + fallback + copies vendor scripts.
- Smoke checks: run the checker in Node on sample Markdown and code, check spelling, grammar, Markdown rules, code syntax, custom corrections, and personal words.
- Check that Notes and Account pages load without console errors if Electron can start here.
