/**
 * Shared UI helpers: toast messages, modal dialogs, prompt and confirm.
 */
(function () {
  'use strict';

  const toastIcons = {
    success: 'fa-circle-check',
    error: 'fa-circle-exclamation',
    warning: 'fa-triangle-exclamation',
    info: 'fa-circle-info'
  };

  window.showToast = function (message, type = 'info', duration = 3500) {
    const container = document.getElementById('toastContainer');
    if (!container) {
      console.log(`[${type}] ${message}`);
      return;
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<i class="fa-solid ${toastIcons[type] || toastIcons.info}"></i><span></span>`;
    toast.querySelector('span').textContent = message;
    container.appendChild(toast);

    const remove = () => {
      if (!toast.isConnected) return;
      toast.classList.add('hide');
      setTimeout(() => toast.remove(), 260);
    };
    const timer = setTimeout(remove, duration);
    toast.addEventListener('click', () => {
      clearTimeout(timer);
      remove();
    });
  };

  window.escapeHtml = function (value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  };

  const root = document.getElementById('modalRoot');
  const card = document.getElementById('modalCard');
  const titleEl = document.getElementById('modalTitle');
  const bodyEl = document.getElementById('modalBody');
  const footerEl = document.getElementById('modalFooter');

  let onCloseCallback = null;
  let previousFocus = null;

  function isOpen() {
    return !!root && !root.classList.contains('hidden');
  }

  window.closeModal = function () {
    if (!isOpen()) return;
    root.classList.add('hidden');
    card.className = 'modal-card';
    bodyEl.innerHTML = '';
    footerEl.innerHTML = '';
    const callback = onCloseCallback;
    onCloseCallback = null;
    if (previousFocus && typeof previousFocus.focus === 'function') {
      try { previousFocus.focus(); } catch (err) { /* ignore */ }
    }
    previousFocus = null;
    if (callback) callback();
  };

  window.openModal = function ({ title = '', body = '', footer = '', size = '', onClose = null } = {}) {
    if (!root) return;
    if (!isOpen()) previousFocus = document.activeElement;
    titleEl.textContent = title;
    bodyEl.innerHTML = body;
    footerEl.innerHTML = footer;
    card.className = `modal-card ${size}`.trim();
    onCloseCallback = onClose;
    root.classList.remove('hidden');

    const focusTarget = bodyEl.querySelector('input, select, textarea, button') || footerEl.querySelector('button');
    if (focusTarget) {
      setTimeout(() => {
        try {
          focusTarget.focus();
          if (typeof focusTarget.select === 'function') focusTarget.select();
        } catch (err) { /* ignore */ }
      }, 30);
    }
  };

  if (root) {
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-modal-close]')) {
        e.preventDefault();
        closeModal();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      e.stopPropagation();
      closeModal();
    }
  }, true);

  window.showConfirm = function ({
    title = 'Emin misiniz?',
    message = '',
    confirmText = 'Onayla',
    cancelText = 'Vazgeç',
    danger = false
  } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(value);
      };

      openModal({
        title,
        body: `<p class="modal-message">${escapeHtml(message)}</p>`,
        footer: `
          <button class="btn btn-secondary" id="modalCancelBtn">${escapeHtml(cancelText)}</button>
          <button class="btn ${danger ? 'btn-danger-outline' : 'btn-primary'}" id="modalConfirmBtn">${escapeHtml(confirmText)}</button>
        `,
        onClose: () => finish(false)
      });

      document.getElementById('modalCancelBtn').addEventListener('click', () => finish(false));
      document.getElementById('modalConfirmBtn').addEventListener('click', () => finish(true));
    });
  };

  window.showPrompt = function ({
    title = 'Giriş',
    label = '',
    value = '',
    placeholder = '',
    confirmText = 'Kaydet'
  } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(result);
      };

      openModal({
        title,
        body: `
          <div class="form-field">
            <label for="modalPromptInput">${escapeHtml(label)}</label>
            <input id="modalPromptInput" class="text-input" type="text" maxlength="60"
              value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}">
          </div>
        `,
        footer: `
          <button class="btn btn-secondary" id="modalCancelBtn">Vazgeç</button>
          <button class="btn btn-primary" id="modalConfirmBtn">${escapeHtml(confirmText)}</button>
        `,
        onClose: () => finish(null)
      });

      const input = document.getElementById('modalPromptInput');
      const submit = () => {
        const result = input.value.trim();
        if (!result) {
          input.focus();
          return;
        }
        finish(result);
      };

      document.getElementById('modalCancelBtn').addEventListener('click', () => finish(null));
      document.getElementById('modalConfirmBtn').addEventListener('click', submit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
      });
    });
  };
})();
