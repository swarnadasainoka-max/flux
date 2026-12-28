import { getActiveProject, state } from './state.js';

const CONSOLE_BRIDGE_SCRIPT = `
<script>
(function() {
  const send = (level, args) => {
    try {
      const text = args.map((arg) => {
        if (arg instanceof Error) return arg.stack || arg.message;
        if (typeof arg === 'object' && arg !== null) {
          try { return JSON.stringify(arg, null, 2); } catch { return String(arg); }
        }
        return String(arg);
      }).join(' ');
      window.parent.postMessage({ type: 'aether-console', level, text, time: Date.now() }, '*');
    } catch {}
  };
  ['log', 'info', 'warn', 'error'].forEach((level) => {
    const orig = console[level];
    console[level] = function(...args) {
      send(level, args);
      if (orig) orig.apply(console, args);
    };
  });
  window.addEventListener('error', (e) => {
    send('error', [e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')]);
  });
  window.addEventListener('unhandledrejection', (e) => {
    send('error', ['Unhandled Promise Rejection: ' + (e.reason?.message || e.reason)]);
  });
})();
</script>`;

/**
 * Bundles virtual workspace files into a single self-contained HTML string
 * by inlining local CSS stylesheets and JS scripts referenced from index.html.
 * Also displays clean multi-language project info when non-HTML stacks are open.
 */
export function bundleWorkspaceHtml(filesMap, { includeBridge = true } = {}) {
  const keys = Object.keys(filesMap || {});
  const fileCount = keys.length;
  const htmlKey = 'index.html' in filesMap
    ? 'index.html'
    : keys.find((k) => k.endsWith('.html'));

  if (!htmlKey) {
    if (fileCount === 0) {
      return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><style>
        body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07080a;color:#9aa0ab;font-family:Inter,system-ui,sans-serif;text-align:center;padding:24px;}
        .box{max-width:360px;display:flex;flex-direction:column;align-items:center;gap:10px;}
        h2{margin:0;font-size:15px;font-weight:600;color:#eceff4;}
        p{margin:0;font-size:12.5px;line-height:1.55;}
      </style></head><body><div class="box"><h2>Empty Workspace</h2><p>Ask Flux to build a project in Python, React, Node.js, Go, Rust, Java, C++, or Web — or pick a folder on your PC.</p></div></body></html>`;
    }

    const fileListHtml = keys
      .slice(0, 12)
      .map((f) => `<span style="padding:3px 9px;border-radius:6px;background:#121316;border:1px solid #262932;font-family:monospace;font-size:11.5px;color:#cbd5e1;">${f}</span>`)
      .join('');
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><style>
      body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07080a;color:#9aa0ab;font-family:Inter,system-ui,sans-serif;text-align:center;padding:24px;}
      .box{max-width:440px;display:flex;flex-direction:column;align-items:center;gap:12px;}
      h2{margin:0;font-size:16px;font-weight:600;color:#eceff4;}
      p{margin:0;font-size:12.5px;line-height:1.55;}
      .chips{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-top:4px;}
    </style></head><body><div class="box">
      <h2>Multi-Language Project (${fileCount} ${fileCount === 1 ? 'file' : 'files'})</h2>
      <p>Switch to the <strong>Code</strong> tab to inspect source files, or open the <strong>Terminal</strong> tab to compile &amp; run on your PC. When a dev server starts, Live Preview connects automatically!</p>
      <div class="chips">${fileListHtml}</div>
    </div></body></html>`;
  }

  let html = filesMap[htmlKey];

  const lookupFile = (ref) => {
    const clean = String(ref || '').replace(/^(\.\.?\/)+/, '').replace(/^\/+/, '').split('?')[0].split('#')[0];
    if (clean in filesMap) return filesMap[clean];
    const base = clean.split('/').pop();
    const fallbackKey = keys.find((k) => k === clean || k.endsWith(`/${clean}`) || (base && k === base));
    return fallbackKey ? filesMap[fallbackKey] : null;
  };

  const inlinedCssKeys = new Set();
  const inlinedJsKeys = new Set();

  // Inline local <link rel="stylesheet" href="...">
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (match, href) => {
      if (/^https?:\/\//i.test(href)) return match;
      const css = lookupFile(href);
      if (css !== null) {
        inlinedCssKeys.add(href.split('/').pop());
        return `<style data-source="${href}">\n${css}\n</style>`;
      }
      return match;
    }
  );

  html = html.replace(
    /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["'][^>]*\/?>/gi,
    (match, href) => {
      if (/^https?:\/\//i.test(href)) return match;
      const css = lookupFile(href);
      if (css !== null) {
        inlinedCssKeys.add(href.split('/').pop());
        return `<style data-source="${href}">\n${css}\n</style>`;
      }
      return match;
    }
  );

  // If workspace has CSS files that weren't matched by exact href, auto-inject them so UI is NEVER unstyled!
  const extraCss = keys
    .filter((k) => k.endsWith('.css') && !inlinedCssKeys.has(k.split('/').pop()) && !html.includes(`data-source="${k}"`))
    .map((k) => `<style data-auto-source="${k}">\n${filesMap[k]}\n</style>`)
    .join('\n');
  if (extraCss) {
    html = /<\/head>/i.test(html)
      ? html.replace(/<\/head>/i, `${extraCss}\n</head>`)
      : `${extraCss}\n${html}`;
  }

  // Inline local <script src="..."></script>
  html = html.replace(
    /<script\b([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi,
    (match, pre, src, post) => {
      if (/^https?:\/\//i.test(src)) return match;
      const js = lookupFile(src);
      if (js === null) return match;
      inlinedJsKeys.add(src.split('/').pop());
      const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
      const attrs = `${pre} ${post}`.trim();
      return `<script ${attrs} data-source="${src}">\n${safeJs}\n</script>`;
    }
  );

  if (includeBridge) {
    if (/<head\b[^>]*>/i.test(html)) {
      html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${CONSOLE_BRIDGE_SCRIPT}`);
    } else {
      html = `${CONSOLE_BRIDGE_SCRIPT}\n${html}`;
    }
  }

  return html;
}

export function initPreview({ onAskFixError }) {
  const iframe = document.getElementById('previewIframe');
  const frameContainer = document.getElementById('previewFrameContainer');
  const previewUrlText = document.getElementById('previewUrlText');
  const btnReload = document.getElementById('btnReloadPreview');
  const btnOpenExternal = document.getElementById('btnOpenExternalPreview');
  const btnToggleConsole = document.getElementById('btnToggleConsole');
  const btnCloseConsole = document.getElementById('btnCloseConsole');
  const btnClearConsole = document.getElementById('btnClearConsole');
  const consoleDrawer = document.getElementById('consoleDrawer');
  const consoleOutput = document.getElementById('consoleOutput');
  const consoleBadge = document.getElementById('consoleBadge');
  const consoleCountLabel = document.getElementById('consoleCountLabel');
  const viewportBtns = document.querySelectorAll('[data-viewport]');

  let refreshTimer = null;
  let activeLiveUrl = '';

  function renderConsole() {
    const logs = state.consoleLogs;
    const errorCount = logs.filter((l) => l.level === 'error').length;
    consoleCountLabel.textContent = `${logs.length} ${logs.length === 1 ? 'entry' : 'entries'}`;

    if (errorCount > 0) {
      consoleBadge.textContent = String(errorCount);
      consoleBadge.classList.remove('hidden');
    } else {
      consoleBadge.classList.add('hidden');
    }

    if (logs.length === 0) {
      consoleOutput.innerHTML = '<div class="console-empty">No console output yet.</div>';
      return;
    }

    consoleOutput.innerHTML = '';
    for (const entry of logs) {
      const row = document.createElement('div');
      row.className = `console-row level-${entry.level}`;

      const textSpan = document.createElement('span');
      textSpan.className = 'console-row-text';
      textSpan.textContent = `[${entry.level.toUpperCase()}] ${entry.text}`;
      row.appendChild(textSpan);

      if (entry.level === 'error' && onAskFixError) {
        const fixBtn = document.createElement('button');
        fixBtn.className = 'btn btn-secondary btn-xs';
        fixBtn.textContent = 'Fix with Flux';
        fixBtn.addEventListener('click', () => onAskFixError(entry.text));
        row.appendChild(fixBtn);
      }
      consoleOutput.appendChild(row);
    }
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
  }

  function clearConsole() {
    state.consoleLogs = [];
    renderConsole();
  }

  function setLiveUrl(url = '') {
    activeLiveUrl = String(url || '').trim();
    refreshNow();
  }

  function refreshNow() {
    const proj = getActiveProject();
    clearConsole();

    if (activeLiveUrl && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(activeLiveUrl)) {
      iframe.removeAttribute('srcdoc');
      iframe.src = activeLiveUrl;
      previewUrlText.textContent = `${activeLiveUrl} (Live Local Server)`;
      return;
    }

    iframe.removeAttribute('src');
    const html = bundleWorkspaceHtml(proj?.files || {}, { includeBridge: true });
    iframe.srcdoc = html;
    const slug = (proj?.name || 'empty').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'workspace';
    previewUrlText.textContent = proj?.localFolderName
      ? `disk://${proj.localFolderName}/index.html`
      : `flux://${slug}/index.html`;
  }

  function scheduleRefresh(delayMs = 280) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refreshNow, delayMs);
  }

  window.addEventListener('message', (event) => {
    if (event.data?.type !== 'aether-console') return;
    state.consoleLogs.push({
      level: event.data.level || 'log',
      text: event.data.text || '',
      time: event.data.time || Date.now()
    });
    if (state.consoleLogs.length > 100) {
      state.consoleLogs.shift();
    }
    renderConsole();
  });

  btnReload.addEventListener('click', refreshNow);

  btnOpenExternal.addEventListener('click', () => {
    if (activeLiveUrl) {
      window.open(activeLiveUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    const proj = getActiveProject();
    const html = bundleWorkspaceHtml(proj?.files || {}, { includeBridge: false });
    const blob = new Blob([html], { type: 'text/html; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  });

  btnToggleConsole.addEventListener('click', () => {
    consoleDrawer.classList.toggle('collapsed');
  });
  btnCloseConsole.addEventListener('click', () => {
    consoleDrawer.classList.add('collapsed');
  });
  btnClearConsole.addEventListener('click', clearConsole);

  viewportBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const vp = btn.getAttribute('data-viewport');
      viewportBtns.forEach((b) => b.classList.toggle('active', b === btn));
      frameContainer.className = `preview-frame-container viewport-${vp}`;
    });
  });

  renderConsole();
  refreshNow();

  return { refreshNow, scheduleRefresh, clearConsole, setLiveUrl };
}
