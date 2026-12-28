/**
 * GET / POST /api/browser
 * Built-in Browser Proxy & Page Inspector for FLUX AI:
 *  - mode=proxy   : Fetches external URL, strips X-Frame-Options/CSP, injects <base> & link interceptor so
 *                   users can browse live websites inside FLUX AI's Built-in Browser tab.
 *  - mode=inspect : Returns structured JSON { ok, url, finalUrl, status, title, description, text, links }
 *                   so the Flux AI agent can read, analyze, and work with web pages.
 */

function isBlockedHost(hostname) {
  const h = (hostname || '').toLowerCase();
  if (!h) return true;
  if (h === 'metadata.google.internal' || h === '169.254.169.254') return true;
  if (h.startsWith('10.') || h.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (h === '0.0.0.0' || h === '[::]' || h === '::1') return true;
  return false;
}

function normalizeTargetUrl(raw) {
  let str = String(raw || '').trim();
  if (!str) return '';
  if (!/^https?:\/\//i.test(str)) {
    str = `https://${str}`;
  }
  const u = new URL(str);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (isBlockedHost(u.hostname)) {
    throw new Error('Private network / metadata addresses are blocked in cloud proxy mode.');
  }
  return u.toString();
}

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractPageInfo(html, finalUrl) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);

  const links = [];
  const seen = new Set();
  const linkRe = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = linkRe.exec(html)) && links.length < 30) {
    try {
      const resolved = new URL(m[1], finalUrl).toString();
      const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 80);
      if (!seen.has(resolved) && /^https?:\/\//i.test(resolved)) {
        seen.add(resolved);
        links.push({ text: label || resolved, href: resolved });
      }
    } catch {
      // Ignore malformed href
    }
  }

  const stripped = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  ).slice(0, 6000);

  return {
    title: decodeHtmlEntities(titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '') || finalUrl,
    description: decodeHtmlEntities(descMatch ? descMatch[1].trim() : ''),
    text: stripped,
    links
  };
}

function injectProxyBridge(html, finalUrl) {
  const safeBase = finalUrl.replace(/"/g, '&quot;');
  const bridge = `
<base href="${safeBase}" target="_self" />
<script>
(function(){
  try {
    window.parent && window.parent.postMessage({
      type: 'flux-browser-meta',
      url: ${JSON.stringify(finalUrl)},
      title: document.title || ${JSON.stringify(finalUrl)}
    }, '*');
  } catch (e) {}
  document.addEventListener('click', function(ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
    try {
      var resolved = new URL(href, ${JSON.stringify(finalUrl)}).toString();
      if (/^https?:\\/\\//i.test(resolved)) {
        ev.preventDefault();
        window.parent.postMessage({ type: 'flux-browser-nav', url: resolved }, '*');
      }
    } catch (e) {}
  }, true);
})();
</script>`;

  // Strip meta CSP or frame-busting headers inside HTML
  let clean = html.replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, '');
  if (/<head[^>]*>/i.test(clean)) {
    clean = clean.replace(/<head[^>]*>/i, (match) => `${match}${bridge}`);
  } else {
    clean = `${bridge}${clean}`;
  }
  return clean;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  const reqUrl = new URL(req.url || '/api/browser', `http://${req.headers.host || 'localhost'}`);
  let targetRaw = reqUrl.searchParams.get('url') || '';
  let mode = (reqUrl.searchParams.get('mode') || 'inspect').toLowerCase();

  if (req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (body.url) targetRaw = body.url;
      if (body.mode) mode = String(body.mode).toLowerCase();
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
    }
  }

  let targetUrl;
  try {
    targetUrl = normalizeTargetUrl(targetRaw);
    if (!targetUrl) throw new Error('URL parameter is required.');
  } catch (err) {
    if (mode === 'proxy') {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(`<body style="background:#0d0e11;color:#e5e7eb;font-family:system-ui;padding:28px;"><h3>Invalid URL</h3><p>${err.message}</p></body>`);
    }
    return res.status(400).json({ ok: false, error: err.message });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);
  try {
    const upstream = await fetch(targetUrl, {
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 FLUX-Browser/1.0',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      signal: controller.signal
    });

    const finalUrl = upstream.url || targetUrl;
    const contentType = upstream.headers.get('content-type') || 'text/html; charset=utf-8';
    const textBody = await upstream.text();

    if (mode === 'proxy') {
      res.statusCode = 200;
      if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.end(injectProxyBridge(textBody, finalUrl));
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end(textBody.slice(0, 120000));
    }

    const info = extractPageInfo(textBody, finalUrl);
    return res.status(200).json({
      ok: upstream.ok,
      status: upstream.status,
      url: targetUrl,
      finalUrl,
      contentType,
      ...info
    });
  } catch (err) {
    const msg = err?.name === 'AbortError' ? 'Page timed out after 16s.' : err?.message || 'Failed to load URL.';
    if (mode === 'proxy') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(
        `<!doctype html><html><body style="margin:0;background:#0d0e11;color:#e5e7eb;font-family:Inter,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;">
          <div style="max-width:480px;background:#16181e;border:1px solid #2b2f3a;border-radius:14px;padding:22px;">
            <div style="font-size:15px;font-weight:600;margin-bottom:8px;">Could not load page via Proxy</div>
            <div style="font-size:12.5px;color:#9ca3af;line-height:1.5;margin-bottom:12px;">${msg}</div>
            <div style="font-size:11.5px;color:#60a5fa;word-break:break-all;">${targetUrl}</div>
            <div style="margin-top:14px;font-size:11.5px;color:#9ca3af;">Tip: Switch to <strong>Direct</strong> mode for <code>localhost</code> / embeddable sites, or open directly in a new tab.</div>
          </div>
        </body></html>`
      );
    }
    return res.status(200).json({ ok: false, url: targetUrl, error: msg });
  } finally {
    clearTimeout(timer);
  }
}
