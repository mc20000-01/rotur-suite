/* Notes Markdown preview: renders the note body with markdown-it and sanitizes
   with DOMPurify. Side-by-side on wide windows, edit/preview swap on narrow. */
window.NotesMarkdownPreview = (function () {
  'use strict';

  let engine = null;

  function getEngine() {
    if (engine) return engine;
    if (!window.markdownit) return null;
    engine = window.markdownit({ html: false, linkify: true, breaks: false, typographer: false });
    return engine;
  }

  function init({ workspace, textarea, pane, output, toggleButton }) {
    let visible = false;

    function render() {
      if (!output) return;
      const md = getEngine();
      const source = textarea.value || '';
      if (!md || !window.DOMPurify) {
        output.textContent = source;
        return;
      }
      let html = '';
      try {
        html = md.render(source);
      } catch {
        output.textContent = source;
        return;
      }
      output.innerHTML = window.DOMPurify.sanitize(html, {
        FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'link', 'meta'],
        FORBID_ATTR: ['style', 'id', 'name', 'tabindex', 'autofocus'],
      });
    }

    function syncScroll() {
      if (!visible || !pane || !output) return;
      const editorMax = textarea.scrollHeight - textarea.clientHeight;
      const previewMax = pane.scrollHeight - pane.clientHeight;
      if (editorMax <= 0 || previewMax <= 0) return;
      const ratio = Math.min(1, Math.max(0, textarea.scrollTop / editorMax));
      pane.scrollTop = Math.round(ratio * previewMax);
    }

    function setVisible(next) {
      visible = Boolean(next);
      if (pane) pane.hidden = !visible;
      if (workspace) workspace.classList.toggle('show-preview', visible);
      if (toggleButton) {
        toggleButton.setAttribute('aria-pressed', String(visible));
        toggleButton.classList.toggle('is-active', visible);
        toggleButton.textContent = visible ? 'Edit' : 'Preview';
      }
      if (visible) {
        render();
        requestAnimationFrame(syncScroll);
      }
    }

    if (toggleButton) {
      toggleButton.addEventListener('click', () => setVisible(!visible));
    }
    textarea.addEventListener('input', () => {
      if (visible) render();
    });
    textarea.addEventListener('scroll', () => {
      if (visible) syncScroll();
    }, { passive: true });
    if (pane) {
      pane.addEventListener('click', (event) => {
        const link = event.target.closest ? event.target.closest('a') : null;
        if (!link) return;
        const href = link.getAttribute('href') || '';
        event.preventDefault();
        if (/^https?:\/\//i.test(href) && window.roturSuite && typeof window.roturSuite.openExternal === 'function') {
          window.roturSuite.openExternal(href).catch(() => {});
        }
      });
    }

    setVisible(false);

    return {
      render,
      refresh() {
        if (visible) {
          render();
          requestAnimationFrame(syncScroll);
        }
      },
      clear() {
        if (output) output.replaceChildren();
      },
      setVisible,
      isVisible() {
        return visible;
      },
    };
  }

  return { init };
})();
