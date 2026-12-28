/**
 * Antigravity-style Multi-Tab Built-in Browser for FLUX AI
 * Features:
 *  - Multiple browser tabs (+ new tab, close tab, live page titles)
 *  - URL address bar with Back / Forward / Reload / Proxy-or-Direct toggle / Open External
 *  - Direct iframe mode for localhost / 127.0.0.1 / embeddable apps
 *  - Built-in /api/browser?mode=proxy mode for external sites (bypasses X-Frame-Options)
 *  - Programmatic control from Flux AI agent via `browser:open` event
 */
import { on } from './state.js';

function normalizeUrlInput(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s === 'about:blank' || s.startsWith('flux://')) return s;
  if (/^https?:\/\//i.test(s)) return s;
  // Localhost / IP:port patterns
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(s)) {
    return `http://${s}`;
  }
  // Looks like domain/path
  if (/^[^\s]+\.[^\s]+/.test(s)) {
    return `https://${s}`;
  }
  // Search query fallback via DuckDuckGo HTML / Google
  return `https://duckduckgo.com/?q=${encodeURIComponent(s)}`;
}

function isLocalOrSameOrigin(url) {
  try {
    const u = new URL(url);
    if (u.origin === window.location.origin) return true;
    return /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(u.hostname);
  } catch {
    return false;
  }
}

function shortLabelFromUrl(url) {
  if (!url || url === 'about:blank') return 'New Tab';
  try {
    const u = new URL(url);
    return u.host + (u.pathname && u.pathname !== '/' ? u.pathname.slice(0, 18) : '');
  } catch {
    return url.slice(0, 24);
  }
}

function buildHomeHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    background: #0d0e11;
    color: #f3f4f6;
    font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  .home-wrap {
    width: 100%;
    max-width: 560px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
  }
  .logo-row {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  .sub {
    color: #9ca3af;
    font-size: 13px;
    margin: -8px 0 4px;
    line-height: 1.5;
  }
  .quick-grid {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .q-card {
    background: #16181e;
    border: 1px solid #262934;
    border-radius: 12px;
    padding: 13px 10px;
    color: #e5e7eb;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    transition: border-color 0.14s, background 0.14s, transform 0.12s;
  }
  .q-card:hover {
    background: #1d2029;
    border-color: #38bdf8;
    transform: translateY(-1px);
  }
  .q-ico { font-size: 18px; }
  .q-url { font-size: 10.5px; color: #71717a; }
</style>
</head>
<body>
  <div class="home-wrap">
    <div class="logo-row">
      <svg viewBox="0 0 40 22" width="32" height="18" fill="none">
        <path d="M11.2 17.5C6.8 17.5 3.5 14.6 3.5 11C3.5 7.4 6.8 4.5 11.2 4.5C15.1 4.5 17.6 7.5 20 11C22.4 14.5 24.9 17.5 28.8 17.5C33.2 17.5 36.5 14.6 36.5 11C36.5 7.4 33.2 4.5 28.8 4.5C24.9 4.5 22.4 7.5 20 11C17.6 14.5 15.1 17.5 11.2 17.5Z" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/>
      </svg>
      <span>FLUX Browser</span>
    </div>
    <p class="sub">Enter any <code>localhost:PORT</code> dev server or live website URL above. FLUX AI can open, inspect, and work with web pages right here.</p>
    <div class="quick-grid">
      <button class="q-card" data-go="http://127.0.0.1:3000"><span class="q-ico">⚡</span><span>Local :3000</span><span class="q-url">127.0.0.1:3000</span></button>
      <button class="q-card" data-go="http://127.0.0.1:5173"><span class="q-ico">🚀</span><span>Vite :5173</span><span class="q-url">127.0.0.1:5173</span></button>
      <button class="q-card" data-go="http://127.0.0.1:8000"><span class="q-ico">🐍</span><span>Python :8000</span><span class="q-url">127.0.0.1:8000</span></button>
      <button class="q-card" data-go="https://en.wikipedia.org"><span class="q-ico">🌐</span><span>Wikipedia</span><span class="q-url">wikipedia.org</span></button>
      <button class="q-card" data-go="https://github.com"><span class="q-ico">🐙</span><span>GitHub</span><span class="q-url">github.com</span></button>
      <button class="q-card" data-go="https://developer.mozilla.org"><span class="q-ico">📚</span><span>MDN Docs</span><span class="q-url">developer.mozilla.org</span></button>
    </div>
  </div>
  <script>
    document.querySelectorAll('[data-go]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        window.parent.postMessage({ type: 'flux-browser-nav', url: btn.getAttribute('data-go') }, '*');
      });
    });
  </script>
</body>
</html>`;
}

export function initBuiltInBrowser({ openWorkspaceTab, showToast }) {
  const tabsStrip = document.getElementById('browserTabsStrip');
  const btnNewTab = document.getElementById('btnBrowserNewTab');
  const btnBack = document.getElementById('btnBrowserBack');
  const btnForward = document.getElementById('btnBrowserForward');
  const btnReload = document.getElementById('btnBrowserReload');
  const btnModeToggle = document.getElementById('btnBrowserModeToggle');
  const btnOpenExt = document.getElementById('btnBrowserOpenExternal');
  const urlForm = document.getElementById('browserUrlForm');
  const urlInput = document.getElementById('browserUrlInput');
  const iframe = document.getElementById('browserIframe');
  const loadingBar = document.getElementById('browserLoadingBar');
  const viewportEl = document.getElementById('browserViewport');
  const agentHud = document.getElementById('browserAgentHud');
  const agentHudText = document.getElementById('browserAgentHudText');
  const btnAgentStop = document.getElementById('btnBrowserAgentStop');
  const viewportBtns = Array.from(document.querySelectorAll('[data-browser-vp]'));

  if (!tabsStrip || !iframe) {
    return { openUrl() {}, getActiveUrl: () => '', newTab() {}, reload() {}, automate: async () => ({ ok: false }) };
  }

  let tabSeq = 1;
  let automationAborted = false;
  let hudHideTimer = null;
  const pendingCmdResolvers = new Map();

  function showAgentHud(statusText, { autoHideMs = 0 } = {}) {
    if (!agentHud) return;
    clearTimeout(hudHideTimer);
    if (agentHudText) agentHudText.textContent = statusText || 'Browser Agent running...';
    agentHud.classList.remove('hidden');
    if (autoHideMs > 0) {
      hudHideTimer = setTimeout(() => agentHud.classList.add('hidden'), autoHideMs);
    }
  }

  function hideAgentHud() {
    clearTimeout(hudHideTimer);
    agentHud?.classList.add('hidden');
  }

  btnAgentStop?.addEventListener('click', () => {
    automationAborted = true;
    hideAgentHud();
    showToast?.('Browser Agent automation stopped', 'info');
  });

  viewportBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const vp = btn.getAttribute('data-browser-vp') || 'desktop';
      viewportBtns.forEach((b) => b.classList.toggle('active', b === btn));
      if (viewportEl) {
        viewportEl.classList.remove('vp-desktop', 'vp-tablet', 'vp-mobile');
        viewportEl.classList.add(`vp-${vp}`);
      }
    });
  });

  const tabs = [
    {
      id: `btab_${tabSeq++}`,
      title: 'FLUX Browser',
      url: '',
      mode: 'auto', // auto | direct | proxy
      history: [],
      historyIndex: -1
    }
  ];
  let activeTabId = tabs[0].id;

  function getActiveTab() {
    return tabs.find((t) => t.id === activeTabId) || tabs[0];
  }

  function effectiveMode(tab) {
    if (!tab.url) return 'direct';
    if (tab.mode === 'direct' || tab.mode === 'proxy') return tab.mode;
    return isLocalOrSameOrigin(tab.url) ? 'direct' : 'proxy';
  }

  function setLoading(onFlag) {
    if (loadingBar) loadingBar.classList.toggle('active', Boolean(onFlag));
  }

  function renderTabs() {
    tabsStrip.innerHTML = '';
    for (const tab of tabs) {
      const pill = document.createElement('div');
      pill.className = `browser-tab-pill${tab.id === activeTabId ? ' active' : ''}`;
      pill.setAttribute('role', 'tab');
      pill.setAttribute('aria-selected', String(tab.id === activeTabId));
      pill.title = tab.url || tab.title;

      const globe = document.createElement('span');
      globe.className = 'browser-tab-globe';
      globe.innerHTML =
        '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.35"><circle cx="8" cy="8" r="5.6"/><path d="M2.6 8h10.8M8 2.4c1.6 1.5 2.4 3.4 2.4 5.6S9.6 12.1 8 13.6C6.4 12.1 5.6 10.2 5.6 8S6.4 3.9 8 2.4Z"/></svg>';

      const label = document.createElement('span');
      label.className = 'browser-tab-title';
      label.textContent = tab.title || shortLabelFromUrl(tab.url);

      pill.appendChild(globe);
      pill.appendChild(label);

      if (tabs.length > 1) {
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'browser-tab-close';
        closeBtn.textContent = '×';
        closeBtn.title = 'Close tab';
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeTab(tab.id);
        });
        pill.appendChild(closeBtn);
      }

      pill.addEventListener('click', () => {
        activeTabId = tab.id;
        syncActiveTabToViewport({ reload: false });
      });

      tabsStrip.appendChild(pill);
    }
  }

  function updateToolbarState() {
    const tab = getActiveTab();
    urlInput.value = tab.url ? tab.url.replace(/^https?:\/\//i, '') : '';
    btnBack.disabled = tab.historyIndex <= 0;
    btnForward.disabled = tab.historyIndex >= tab.history.length - 1;
    const eff = effectiveMode(tab);
    btnModeToggle.textContent = eff === 'proxy' ? 'Proxy' : 'Direct';
    btnModeToggle.title =
      eff === 'proxy'
        ? 'Proxy mode active (lets external websites open inside FLUX Browser). Click to switch to Direct mode.'
        : 'Direct iframe mode active (best for localhost & embeddable apps). Click to switch to Proxy mode.';
  }

  function loadTabFrame(tab) {
    setLoading(true);
    if (!tab.url) {
      iframe.removeAttribute('src');
      iframe.srcdoc = buildHomeHtml();
      setTimeout(() => setLoading(false), 120);
      return;
    }

    iframe.removeAttribute('srcdoc');
    const eff = effectiveMode(tab);
    if (eff === 'proxy') {
      iframe.src = `/api/browser?mode=proxy&url=${encodeURIComponent(tab.url)}`;
    } else {
      iframe.src = tab.url;
    }
  }

  function syncActiveTabToViewport() {
    const tab = getActiveTab();
    renderTabs();
    updateToolbarState();
    loadTabFrame(tab);
  }

  function navigateTab(tab, rawUrl, { pushHistory = true, title = '' } = {}) {
    const normalized = normalizeUrlInput(rawUrl);
    tab.url = normalized;
    tab.title = title || shortLabelFromUrl(normalized);
    if (pushHistory && normalized) {
      tab.history = tab.history.slice(0, tab.historyIndex + 1);
      tab.history.push(normalized);
      tab.historyIndex = tab.history.length - 1;
    }
    if (tab.id === activeTabId) {
      renderTabs();
      updateToolbarState();
      loadTabFrame(tab);
    } else {
      renderTabs();
    }
  }

  function createNewTab(initialUrl = '', title = '') {
    const tab = {
      id: `btab_${tabSeq++}`,
      title: title || (initialUrl ? shortLabelFromUrl(initialUrl) : 'New Tab'),
      url: '',
      mode: 'auto',
      history: [],
      historyIndex: -1
    };
    tabs.push(tab);
    activeTabId = tab.id;
    if (initialUrl) {
      navigateTab(tab, initialUrl, { pushHistory: true, title });
    } else {
      syncActiveTabToViewport();
      urlInput.focus();
    }
    return tab;
  }

  function closeTab(id) {
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    tabs.splice(idx, 1);
    if (activeTabId === id) {
      activeTabId = tabs[Math.max(0, idx - 1)].id;
    }
    syncActiveTabToViewport();
  }

  function openUrl(rawUrl, { title = '', newTab = false, mode = 'auto', focusDrawer = true, agentStatus = '' } = {}) {
    const targetTab = newTab ? createNewTab() : getActiveTab();
    if (mode === 'direct' || mode === 'proxy' || mode === 'auto') {
      targetTab.mode = mode;
    }
    navigateTab(targetTab, rawUrl, { pushHistory: true, title });
    if (focusDrawer && typeof openWorkspaceTab === 'function') {
      openWorkspaceTab('browser');
    }
    if (agentStatus) {
      showAgentHud(agentStatus, { autoHideMs: 4500 });
    }
  }

  async function runDomAction(cmd) {
    automationAborted = false;
    const { action, url, selector, text, value, viewport } = cmd || {};
    openWorkspaceTab?.('browser');

    if (viewport && viewportEl) {
      viewportBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-browser-vp') === viewport));
      viewportEl.classList.remove('vp-desktop', 'vp-tablet', 'vp-mobile');
      viewportEl.classList.add(`vp-${viewport}`);
    }

    if (url) {
      showAgentHud(`Navigate to ${url} and ${action || 'inspect'}...`);
      openUrl(url, { focusDrawer: true });
      await new Promise((r) => setTimeout(r, 1500));
    } else {
      showAgentHud(`Browser Agent: ${action || 'inspect'} ${selector || text || ''}`.trim());
    }

    if (automationAborted) return { ok: false, error: 'Stopped by user' };

    if (!action || action === 'navigate' || action === 'open') {
      showAgentHud(`Opened ${getActiveTab().url || url}`, { autoHideMs: 2200 });
      return { ok: true, url: getActiveTab().url, title: getActiveTab().title };
    }

    // Try direct same-origin DOM manipulation first (e.g. localhost)
    try {
      const doc = iframe.contentDocument;
      if (doc && doc.body) {
        if (action === 'click') {
          let el = selector ? doc.querySelector(selector) : null;
          if (!el && text) {
            const needle = String(text).toLowerCase();
            el = Array.from(doc.querySelectorAll('button, a, input[type="submit"], [role="button"]')).find((n) =>
              (n.textContent || n.value || '').toLowerCase().includes(needle)
            );
          }
          if (el) {
            el.click();
            showAgentHud(`Clicked ${selector || text}`, { autoHideMs: 2200 });
            return { ok: true, clicked: (el.textContent || el.tagName).trim().slice(0, 80) };
          }
          hideAgentHud();
          return { ok: false, error: `Element not found: ${selector || text}` };
        }
        if (action === 'fill') {
          const inp = selector ? doc.querySelector(selector) : null;
          if (inp) {
            inp.focus();
            inp.value = String(value || '');
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            showAgentHud(`Filled ${selector}`, { autoHideMs: 2200 });
            return { ok: true, filled: selector };
          }
          hideAgentHud();
          return { ok: false, error: `Input not found: ${selector}` };
        }
        if (action === 'inspect_dom' || action === 'check_errors') {
          const buttons = Array.from(doc.querySelectorAll('button, [role="button"]'))
            .slice(0, 20)
            .map((b) => (b.textContent || '').trim().slice(0, 50))
            .filter(Boolean);
          const inputs = Array.from(doc.querySelectorAll('input, textarea, select'))
            .slice(0, 15)
            .map((i) => ({ tag: i.tagName.toLowerCase(), id: i.id, name: i.name, type: i.type, placeholder: i.placeholder }));
          const textPreview = (doc.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
          showAgentHud(`Inspected ${doc.title || getActiveTab().url}`, { autoHideMs: 2200 });
          return { ok: true, title: doc.title, url: getActiveTab().url, buttons, inputs, textPreview, consoleErrors: [], networkErrors: [] };
        }
      }
    } catch {
      // Cross-origin frame — fall through to postMessage proxy bridge
    }

    // Send command to proxied page bridge via postMessage
    const reqId = `bcmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const result = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingCmdResolvers.delete(reqId);
        resolve({ ok: false, error: 'Browser frame did not reply (switch to Proxy mode for external sites).' });
      }, 4000);
      pendingCmdResolvers.set(reqId, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
      try {
        iframe.contentWindow?.postMessage({ type: 'flux-browser-cmd', reqId, action, selector, text, value }, '*');
      } catch {
        clearTimeout(timer);
        pendingCmdResolvers.delete(reqId);
        resolve({ ok: false, error: 'Could not message browser frame.' });
      }
    });

    showAgentHud(result.ok ? `Completed: ${action}` : `Check: ${result.error || action}`, { autoHideMs: 2200 });
    return result;
  }

  window.__fluxBrowserAutomate = runDomAction;

  // Event wiring
  btnNewTab?.addEventListener('click', () => createNewTab());

  urlForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = urlInput.value.trim();
    if (!raw) return;
    navigateTab(getActiveTab(), raw, { pushHistory: true });
  });

  urlInput?.addEventListener('focus', () => {
    const tab = getActiveTab();
    if (tab.url) {
      urlInput.value = tab.url;
      urlInput.select();
    }
  });

  btnBack?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (tab.historyIndex > 0) {
      tab.historyIndex -= 1;
      navigateTab(tab, tab.history[tab.historyIndex], { pushHistory: false });
    }
  });

  btnForward?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (tab.historyIndex < tab.history.length - 1) {
      tab.historyIndex += 1;
      navigateTab(tab, tab.history[tab.historyIndex], { pushHistory: false });
    }
  });

  btnReload?.addEventListener('click', () => {
    loadTabFrame(getActiveTab());
  });

  btnModeToggle?.addEventListener('click', () => {
    const tab = getActiveTab();
    const current = effectiveMode(tab);
    tab.mode = current === 'proxy' ? 'direct' : 'proxy';
    updateToolbarState();
    loadTabFrame(tab);
    showToast?.(`Browser switched to ${tab.mode === 'proxy' ? 'Proxy' : 'Direct'} mode`, 'info');
  });

  btnOpenExt?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab.url) {
      showToast?.('Enter a URL first to open in a new window.', 'info');
      return;
    }
    window.open(tab.url, '_blank', 'noopener,noreferrer');
  });

  iframe.addEventListener('load', () => {
    setLoading(false);
    try {
      const docTitle = iframe.contentDocument?.title;
      if (docTitle && getActiveTab().url) {
        getActiveTab().title = docTitle.slice(0, 40);
        renderTabs();
      }
    } catch {
      // Cross-origin frame
    }
  });

  // Listen for navigation, title updates, and automation results from proxied pages
  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'flux-browser-nav' && msg.url) {
      navigateTab(getActiveTab(), msg.url, { pushHistory: true });
    } else if (msg.type === 'flux-browser-meta' && msg.title) {
      const tab = getActiveTab();
      tab.title = String(msg.title).slice(0, 42);
      if (msg.url) {
        tab.url = msg.url;
        updateToolbarState();
      }
      renderTabs();
    } else if (msg.type === 'flux-browser-cmd-result' && msg.reqId) {
      const fn = pendingCmdResolvers.get(msg.reqId);
      if (fn) {
        pendingCmdResolvers.delete(msg.reqId);
        fn(msg);
      }
    }
  });

  // Agent / app programmatic browser events
  on('browser:open', (payload) => {
    if (!payload) return;
    if (typeof payload === 'string') {
      openUrl(payload, { focusDrawer: true, agentStatus: `Navigate to ${payload}...` });
    } else if (payload.url) {
      openUrl(payload.url, {
        title: payload.title || '',
        newTab: Boolean(payload.newTab),
        mode: payload.mode || 'auto',
        focusDrawer: payload.focusDrawer !== false,
        agentStatus: payload.agentStatus || `Navigate to ${payload.url}...`
      });
    }
  });

  // Initial render
  syncActiveTabToViewport();

  return {
    openUrl,
    getActiveUrl: () => getActiveTab().url,
    newTab: createNewTab,
    reload: () => loadTabFrame(getActiveTab()),
    automate: runDomAction,
    showAgentHud,
    hideAgentHud
  };
}
