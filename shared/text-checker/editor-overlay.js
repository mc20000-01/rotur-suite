/* Shared editor underline overlay and click popover.
   Works with any <textarea>. Keeps the native textarea so cursor, selection,
   undo/redo and IME stay native. Underlines are drawn on a mirrored backdrop. */
(function () {
  'use strict';

  const CATEGORY_LABEL = { spelling: 'Spelling', grammar: 'Grammar', syntax: 'Syntax', context: 'Context' };

  function categoryLabel(category) {
    return CATEGORY_LABEL[category] || 'Issue';
  }

  class Overlay {
    constructor(textarea) {
      this.textarea = textarea;
      this.diagnostics = [];
      this.active = null;
      this.handlers = {};
      this.destroyed = false;

      // Keep the textarea's background on the wrapper while the textarea itself
      // becomes transparent so the backdrop is visible through it.
      let initial = null;
      try {
        initial = window.getComputedStyle(textarea);
      } catch {
        initial = null;
      }

      this.wrap = document.createElement('div');
      this.wrap.className = 'tc-wrap';
      if (initial) {
        if (initial.backgroundColor && initial.backgroundColor !== 'rgba(0, 0, 0, 0)') {
          this.wrap.style.backgroundColor = initial.backgroundColor;
        }
        if (initial.borderRadius) this.wrap.style.borderRadius = initial.borderRadius;
      }
      const parent = textarea.parentNode;
      if (parent) parent.insertBefore(this.wrap, textarea);
      this.wrap.appendChild(textarea);

      this.backdrop = document.createElement('div');
      this.backdrop.className = 'tc-backdrop';
      this.backdrop.setAttribute('aria-hidden', 'true');
      this.wrap.insertBefore(this.backdrop, textarea);

      this.popover = document.createElement('div');
      this.popover.className = 'tc-popover';
      this.popover.hidden = true;
      document.body.appendChild(this.popover);

      this._hadTcInput = textarea.classList.contains('tc-input');
      textarea.classList.add('tc-input');

      this._onScroll = () => {
        this.syncScroll();
        if (!this.popover.hidden) this.hidePopover();
      };
      this._onInput = () => {
        this.diagnostics = [];
        this.active = null;
        this.hidePopover();
        this.renderText();
        this.syncGeometry();
      };
      this._onClick = (event) => this.handleClick(event);
      this._onKeyDown = (event) => {
        if (event.key === 'Escape') this.hidePopover();
      };
      this._onDocMouseDown = (event) => {
        if (this.popover.hidden) return;
        if (this.popover.contains(event.target)) return;
        this.hidePopover();
      };
      this._onResize = () => this.syncGeometry();
      this._onWindowScroll = () => {
        if (!this.popover.hidden) this.hidePopover();
      };

      textarea.addEventListener('scroll', this._onScroll, { passive: true });
      textarea.addEventListener('input', this._onInput);
      textarea.addEventListener('click', this._onClick);
      textarea.addEventListener('keydown', this._onKeyDown);
      document.addEventListener('mousedown', this._onDocMouseDown, true);
      window.addEventListener('resize', this._onResize);
      window.addEventListener('scroll', this._onWindowScroll, true);

      if (typeof ResizeObserver !== 'undefined') {
        this._resizeObserver = new ResizeObserver(() => this.syncGeometry());
        this._resizeObserver.observe(textarea);
      }

      this.syncGeometry();
      this.renderText();
    }

    setHandlers(handlers) {
      this.handlers = handlers || {};
    }

    getDiagnostics() {
      return this.diagnostics.slice();
    }

    syncGeometry() {
      if (this.destroyed) return;
      const ta = this.textarea;
      const bd = this.backdrop;
      let cs;
      try {
        cs = window.getComputedStyle(ta);
      } catch {
        return;
      }
      const props = [
        'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch',
        'fontKerning', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textAlign', 'textIndent',
        'textTransform', 'whiteSpace', 'overflowWrap', 'wordBreak', 'tabSize',
        'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
      ];
      for (const prop of props) {
        try {
          bd.style[prop] = cs[prop];
        } catch {
          /* ignore unsupported style property */
        }
      }
      bd.style.boxSizing = 'border-box';
      bd.style.whiteSpace = 'pre-wrap';
      bd.style.overflow = 'hidden';
      bd.style.left = `${ta.offsetLeft + ta.clientLeft}px`;
      bd.style.top = `${ta.offsetTop + ta.clientTop}px`;
      bd.style.width = `${ta.clientWidth}px`;
      bd.style.height = `${ta.clientHeight}px`;
      this.syncScroll();
    }

    syncScroll() {
      this.backdrop.scrollTop = this.textarea.scrollTop;
      this.backdrop.scrollLeft = this.textarea.scrollLeft;
    }

    renderText() {
      if (this.destroyed) return;
      const text = this.textarea.value || '';
      const diags = this.diagnostics || [];
      const frag = document.createDocumentFragment();
      let pos = 0;
      for (let i = 0; i < diags.length; i += 1) {
        const diag = diags[i];
        if (diag.from < pos) continue;
        if (diag.from > text.length) break;
        const end = Math.min(text.length, diag.to);
        if (end <= diag.from) continue;
        if (diag.from > pos) frag.appendChild(document.createTextNode(text.slice(pos, diag.from)));
        const span = document.createElement('span');
        span.className = `tc-mark tc-${diag.category}`;
        span.textContent = text.slice(diag.from, end);
        frag.appendChild(span);
        pos = end;
      }
      if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
      if (text.endsWith('\n')) frag.appendChild(document.createTextNode('\u200b'));
      this.backdrop.replaceChildren(frag);
      this.syncScroll();
    }

    setDiagnostics(diagnostics) {
      if (this.destroyed) return;
      this.diagnostics = Array.isArray(diagnostics)
        ? diagnostics.slice().sort((a, b) => a.from - b.from || a.to - b.to)
        : [];
      this.hidePopover();
      this.syncGeometry();
      this.renderText();
    }

    clear() {
      if (this.destroyed) return;
      this.diagnostics = [];
      this.hidePopover();
      this.renderText();
      this.syncScroll();
    }

    findDiagnosticAt(pos) {
      for (const diag of this.diagnostics) {
        if (pos >= diag.from && pos < diag.to) return diag;
      }
      for (const diag of this.diagnostics) {
        if (pos > diag.from && pos <= diag.to) return diag;
      }
      return null;
    }

    handleClick(event) {
      const ta = this.textarea;
      if (ta.selectionStart !== ta.selectionEnd) {
        this.hidePopover();
        return;
      }
      const diag = this.findDiagnosticAt(ta.selectionStart);
      if (!diag) {
        this.hidePopover();
        return;
      }
      this.active = diag;
      this.showPopover(diag, event.clientX, event.clientY);
    }

    showPopover(diag, x, y) {
      const pop = this.popover;
      pop.replaceChildren();
      pop.className = `tc-popover tc-popover-${diag.category}`;

      const head = document.createElement('div');
      head.className = 'tc-pop-head';
      const label = document.createElement('span');
      label.textContent = categoryLabel(diag.category);
      head.append(label);

      const message = document.createElement('p');
      message.className = 'tc-pop-msg';
      message.textContent = diag.message || categoryLabel(diag.category);

      const actions = document.createElement('div');
      actions.className = 'tc-pop-actions';

      const addButton = (className, text, onClick) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className;
        button.textContent = text;
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => {
          this.hidePopover();
          onClick();
        });
        actions.appendChild(button);
        return button;
      };

      const suggestions = Array.isArray(diag.suggestions) ? diag.suggestions : [];
      for (const suggestion of suggestions) {
        if (typeof suggestion.replacement !== 'string') continue;
        addButton('tc-pop-fix', suggestion.label || `Use "${suggestion.replacement}"`, () => {
          if (this.handlers.onFix) this.handlers.onFix(diag, suggestion);
        });
      }

      if (diag.category === 'spelling' && diag.word) {
        addButton('tc-pop-action', 'Ignore', () => {
          if (this.handlers.onIgnore) this.handlers.onIgnore(diag);
        });
        addButton('tc-pop-action', 'Add to dictionary', () => {
          if (this.handlers.onAddWord) this.handlers.onAddWord(diag);
        });
      }

      pop.append(head, message);
      if (actions.children.length) pop.appendChild(actions);
      pop.hidden = false;

      const rect = pop.getBoundingClientRect();
      const margin = 8;
      let left = x - rect.width / 2;
      if (left < margin) left = margin;
      if (left + rect.width > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - margin - rect.width);
      }
      let top = y + 12;
      if (top + rect.height > window.innerHeight - margin) top = y - rect.height - 12;
      if (top < margin) top = margin;
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }

    hidePopover() {
      if (this.popover.hidden) {
        this.active = null;
        return;
      }
      this.popover.hidden = true;
      this.popover.replaceChildren();
      this.active = null;
    }

    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.hidePopover();
      const ta = this.textarea;
      ta.removeEventListener('scroll', this._onScroll);
      ta.removeEventListener('input', this._onInput);
      ta.removeEventListener('click', this._onClick);
      ta.removeEventListener('keydown', this._onKeyDown);
      document.removeEventListener('mousedown', this._onDocMouseDown, true);
      window.removeEventListener('resize', this._onResize);
      window.removeEventListener('scroll', this._onWindowScroll, true);
      if (this._resizeObserver) this._resizeObserver.disconnect();
      if (!this._hadTcInput) ta.classList.remove('tc-input');
      if (this.wrap.parentNode) {
        this.wrap.parentNode.insertBefore(ta, this.wrap);
        this.wrap.remove();
      }
      this.popover.remove();
    }
  }

  window.TextCheckerOverlay = Overlay;
})();
