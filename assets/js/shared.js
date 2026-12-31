/* PrivTools — shared.js
   Theme toggle, support modal, toast notifications, drop zones, file handoff */

(function () {
  'use strict';

  /* ── Theme ──────────────────────────────────────────────────── */
  const THEME_KEY = 'pt-theme';

  function getPreferred() {
    try { const s = localStorage.getItem(THEME_KEY); if (s) return s; } catch(_) {}
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyTheme(theme, save) {
    document.documentElement.setAttribute('data-theme', theme);
    if (save) { try { localStorage.setItem(THEME_KEY, theme); } catch(_) {} }
    const btn = document.getElementById('theme-toggle');
    if (btn) btn.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
    window.dispatchEvent(new CustomEvent('themeChanged', { detail: { theme } }));
  }

  function initTheme() {
    applyTheme(getPreferred(), false);

    document.addEventListener('click', function (e) {
      if (e.target.closest('#theme-toggle')) {
        const cur = document.documentElement.getAttribute('data-theme') || 'light';
        applyTheme(cur === 'dark' ? 'light' : 'dark', true);
      }
    });

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (e) {
      let saved = null;
      try { saved = localStorage.getItem(THEME_KEY); } catch(_) {}
      if (!saved) applyTheme(e.matches ? 'dark' : 'light', false);
    });
  }

  /* ── Toast notifications ─────────────────────────────────── */
  function ensureContainer() {
    let c = document.getElementById('toast-container');
    if (!c) {
      c = document.createElement('div');
      c.id = 'toast-container';
      c.setAttribute('role', 'status');
      document.body.appendChild(c);
    }
    return c;
  }

  window.showToast = function (msg, type) {
    type = type || 'success';
    const c = ensureContainer();
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    c.appendChild(t);
    requestAnimationFrame(function () { requestAnimationFrame(function () { t.classList.add('show'); }); });
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 350);
    }, 3000);
  };

  /* Alias for pages that use showNotification */
  window.showNotification = window.showToast;

  /* ── Support modal ───────────────────────────────────────── */
  function initSupportModal() {
    const fab = document.getElementById('support-fab');
    const modal = document.getElementById('support-modal');
    const closeBtn = document.getElementById('support-modal-close');
    if (!fab || !modal) return;

    function open() {
      modal.classList.remove('hidden');
      const first = modal.querySelector('a, button');
      if (first) first.focus();
    }
    function close() {
      if (modal.classList.contains('hidden')) return;
      modal.classList.add('hidden');
      fab.focus();
    }

    fab.addEventListener('click', open);
    if (closeBtn) closeBtn.addEventListener('click', close);
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    document.addEventListener('keydown', function (e) {
      if (modal.classList.contains('hidden')) return;
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab') return;
      const items = modal.querySelectorAll('a, button');
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  /* ── Drop zones work from the keyboard ───────────────────── */
  function initDropZones() {
    document.querySelectorAll('.drop-zone').forEach(function (zone) {
      zone.tabIndex = 0;
      zone.setAttribute('role', 'button');
      zone.addEventListener('keydown', function (e) {
        if (e.target !== zone || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        zone.click();
      });
    });
  }

  /* ── File handoff: home page → tool page ─────────────────────
     The home page keeps the chosen files in IndexedDB on this device,
     then opens a tool with #file. The tool takes them and deletes them. */
  function handoffStore(mode, work) {
    return new Promise(function (resolve, reject) {
      const req = indexedDB.open('pt-handoff', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('files'); };
      req.onerror = function () { reject(req.error); };
      req.onsuccess = function () {
        const db = req.result;
        const tx = db.transaction('files', mode);
        const out = work(tx.objectStore('files'));
        tx.oncomplete = function () { db.close(); resolve(out && out.result); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
      };
    });
  }

  window.handOffFiles = function (files) {
    return handoffStore('readwrite', function (st) { st.put(files, 'current'); });
  };

  function accepts(input, file) {
    const rules = input.accept.split(',').map(function (r) { return r.trim().toLowerCase(); }).filter(Boolean);
    if (!rules.length) return true;
    const name = file.name.toLowerCase(), type = file.type.toLowerCase();
    return rules.some(function (r) {
      if (r[0] === '.') return name.endsWith(r);
      if (r.endsWith('/*')) return type.startsWith(r.slice(0, -1));
      return type === r;
    });
  }

  function receiveFiles() {
    if (location.hash !== '#file') return;
    history.replaceState(null, '', location.pathname + location.search);
    handoffStore('readwrite', function (st) {
      const got = st.get('current');
      st.delete('current');
      return got;
    }).then(function (files) {
      if (!files || !files.length) return;
      const input = Array.from(document.querySelectorAll('main input[type="file"]'))
        .find(function (i) { return accepts(i, files[0]); });
      if (!input) return;
      const panel = input.closest('.tab-panel');
      if (panel && !panel.classList.contains('active')) {
        const tab = document.querySelector('.tab-btn[data-tab="' + panel.id.replace('tab-', '') + '"]');
        if (tab) tab.click();
      }
      const dt = new DataTransfer();
      (input.multiple ? files : files.slice(0, 1)).forEach(function (f) { dt.items.add(f); });
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }).catch(function () { showToast('Choose the file again to open it here', 'warning'); });
  }

  /* ── Clipboard helper ────────────────────────────────────── */
  window.copyText = function (text, msg) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(function () {
        showToast(msg || 'Copied!');
      }).catch(function () { showToast('Copy failed', 'error'); });
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(msg || 'Copied!');
    }
  };

  /* ── Download helper ─────────────────────────────────────── */
  window.downloadBlob = function (blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  window.downloadText = function (content, filename, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain' });
    downloadBlob(blob, filename);
  };

  /* ── Init ────────────────────────────────────────────────── */
  function init() {
    initTheme();
    initSupportModal();
    initDropZones();
    receiveFiles();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
