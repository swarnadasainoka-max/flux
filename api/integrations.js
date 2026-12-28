/**
 * POST /api/integrations
 * Unified server-side proxy allowing Flux AI agent tools to interact with
 * user-authorized third-party services (Vercel, GitHub, and Custom REST APIs/Webhooks)
 * without browser CORS errors. Credentials are supplied per-request from the user's
 * browser Plugin settings and are never stored on the server.
 */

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

function isBlockedHost(urlStr) {
  try {
    const u = new URL(urlStr);
    if (!['https:', 'http:'].includes(u.protocol)) return true;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      h === '::1' ||
      h.startsWith('169.254.') ||
      h.startsWith('10.') ||
      h.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

async function handleVercel(action, token, params = {}) {
  if (!token) return { ok: false, error: 'Vercel plugin not connected. Add your Vercel Access Token in Plugins.' };
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  if (action === 'test') {
    const res = await fetch('https://api.vercel.com/v2/user', { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error?.message || `Vercel HTTP ${res.status}` };
    return { ok: true, username: data.user?.username, email: data.user?.email };
  }

  if (action === 'list_projects') {
    const qs = params.teamId ? `?teamId=${encodeURIComponent(params.teamId)}` : '';
    const res = await fetch(`https://api.vercel.com/v9/projects${qs}`, { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error?.message || `Vercel HTTP ${res.status}` };
    return {
      ok: true,
      projects: (data.projects || []).slice(0, 20).map((p) => ({
        id: p.id,
        name: p.name,
        updatedAt: p.updatedAt
      }))
    };
  }

  if (action === 'deploy') {
    const projectName = String(params.projectName || 'flux-app')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'flux-app';

    const filesObj = params.files || {};
    const entries = Object.entries(filesObj);
    if (entries.length === 0) {
      return { ok: false, error: 'Workspace has no files to deploy.' };
    }

    const files = entries.map(([relPath, content]) => ({
      file: relPath.replace(/^\/+/, ''),
      data: String(content ?? '')
    }));

    const teamQs = params.teamId ? `&teamId=${encodeURIComponent(params.teamId)}` : '';
    const createRes = await fetch(
      `https://api.vercel.com/v13/deployments?skipAutoDetectionConfirmation=1${teamQs}`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: projectName,
          target: 'production',
          projectSettings: {
            framework: null,
            buildCommand: null,
            installCommand: null,
            outputDirectory: null
          },
          files
        })
      }
    );

    const created = await createRes.json().catch(() => ({}));
    if (!createRes.ok) {
      return { ok: false, error: created?.error?.message || `Vercel deploy failed (${createRes.status})` };
    }

    const depId = created.id;
    const pollQs = params.teamId ? `?teamId=${encodeURIComponent(params.teamId)}` : '';
    let finalInfo = created;

    for (let i = 0; i < 18; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const pRes = await fetch(`https://api.vercel.com/v13/deployments/${depId}${pollQs}`, { headers });
      finalInfo = await pRes.json().catch(() => finalInfo);
      const st = finalInfo.readyState || finalInfo.status;
      if (st === 'READY') break;
      if (st === 'ERROR' || st === 'CANCELED') {
        return { ok: false, error: finalInfo.errorMessage || `Deployment ${st}` };
      }
    }

    const primaryDomain = (Array.isArray(finalInfo.alias) && finalInfo.alias[0]) || finalInfo.url;
    return {
      ok: true,
      deploymentId: depId,
      status: finalInfo.readyState || finalInfo.status || 'READY',
      url: primaryDomain ? `https://${primaryDomain}` : '',
      aliases: (finalInfo.alias || []).map((a) => `https://${a}`),
      projectName
    };
  }

  return { ok: false, error: `Unknown Vercel action: ${action}` };
}

async function handleGitHub(action, token, params = {}) {
  if (!token) return { ok: false, error: 'GitHub plugin not connected. Add your GitHub Personal Access Token in Plugins.' };
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'Flux-AI-IDE'
  };

  if (action === 'test') {
    const res = await fetch('https://api.github.com/user', { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.message || `GitHub HTTP ${res.status}` };
    return { ok: true, login: data.login, name: data.name, url: data.html_url };
  }

  if (action === 'list_repos') {
    const res = await fetch('https://api.github.com/user/repos?sort=updated&per_page=20', { headers });
    const data = await res.json().catch(() => []);
    if (!res.ok) return { ok: false, error: data?.message || `GitHub HTTP ${res.status}` };
    return {
      ok: true,
      repos: data.map((r) => ({
        full_name: r.full_name,
        private: r.private,
        url: r.html_url,
        default_branch: r.default_branch
      }))
    };
  }

  if (action === 'create_repo') {
    const name = String(params.name || 'flux-project')
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '-');
    const res = await fetch('https://api.github.com/user/repos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name,
        description: params.description || 'Created with Flux AI',
        private: Boolean(params.private),
        auto_init: true
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.message || `GitHub HTTP ${res.status}` };
    return {
      ok: true,
      full_name: data.full_name,
      url: data.html_url,
      default_branch: data.default_branch || 'main'
    };
  }

  if (action === 'push_files') {
    let repoFull = String(params.repo || '').trim();
    if (!repoFull.includes('/')) {
      const meRes = await fetch('https://api.github.com/user', { headers });
      const me = await meRes.json().catch(() => ({}));
      if (!me.login) return { ok: false, error: 'Could not determine GitHub username.' };
      repoFull = `${me.login}/${repoFull}`;
    }

    const branch = String(params.branch || 'main');
    const message = String(params.message || 'feat: update project files via Flux AI');
    const filesObj = params.files || {};
    const entries = Object.entries(filesObj);
    if (entries.length === 0) return { ok: false, error: 'No workspace files to push.' };

    // Ensure repo has an initial ref
    const refRes = await fetch(`https://api.github.com/repos/${repoFull}/git/ref/heads/${branch}`, { headers });
    if (!refRes.ok) {
      // Fallback: create files sequentially via Contents API (handles empty repos cleanly)
      let pushed = 0;
      for (const [relPath, content] of entries) {
        const clean = relPath.replace(/^\/+/, '');
        const b64 = Buffer.from(String(content ?? ''), 'utf8').toString('base64');
        const putRes = await fetch(`https://api.github.com/repos/${repoFull}/contents/${clean}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ message, content: b64, branch })
        });
        if (putRes.ok) pushed += 1;
      }
      return {
        ok: pushed > 0,
        repo: repoFull,
        url: `https://github.com/${repoFull}`,
        pushedFiles: pushed
      };
    }

    const refData = await refRes.json();
    const parentSha = refData.object.sha;

    const treeItems = [];
    for (const [relPath, content] of entries) {
      const blobRes = await fetch(`https://api.github.com/repos/${repoFull}/git/blobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ content: String(content ?? ''), encoding: 'utf-8' })
      });
      const blob = await blobRes.json();
      if (!blobRes.ok) return { ok: false, error: blob?.message || 'Blob upload failed' };
      treeItems.push({
        path: relPath.replace(/^\/+/, ''),
        mode: '100644',
        type: 'blob',
        sha: blob.sha
      });
    }

    const treeRes = await fetch(`https://api.github.com/repos/${repoFull}/git/trees`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ tree: treeItems })
    });
    const tree = await treeRes.json();
    if (!treeRes.ok) return { ok: false, error: tree?.message || 'Tree creation failed' };

    const commitRes = await fetch(`https://api.github.com/repos/${repoFull}/git/commits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message, tree: tree.sha, parents: [parentSha] })
    });
    const commit = await commitRes.json();
    if (!commitRes.ok) return { ok: false, error: commit?.message || 'Commit creation failed' };

    const updRes = await fetch(`https://api.github.com/repos/${repoFull}/git/refs/heads/${branch}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ sha: commit.sha, force: false })
    });
    if (!updRes.ok) {
      const err = await updRes.json().catch(() => ({}));
      return { ok: false, error: err?.message || 'Failed updating branch ref' };
    }

    return {
      ok: true,
      repo: repoFull,
      branch,
      commitSha: commit.sha.slice(0, 7),
      pushedFiles: entries.length,
      url: `https://github.com/${repoFull}`
    };
  }

  return { ok: false, error: `Unknown GitHub action: ${action}` };
}

async function handleCustomHttp(params = {}) {
  const url = String(params.url || '').trim();
  if (!url || isBlockedHost(url)) {
    return { ok: false, error: 'Invalid or restricted target URL. Only public https/http endpoints are allowed.' };
  }

  const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(params.method || 'GET').toUpperCase())
    ? String(params.method || 'GET').toUpperCase()
    : 'GET';

  const reqHeaders = { ...(params.headers || {}) };
  if (params.authHeaderName && params.authHeaderValue) {
    reqHeaders[params.authHeaderName] = params.authHeaderValue;
  }

  const fetchOpts = { method, headers: reqHeaders };
  if (params.body !== undefined && params.body !== null && method !== 'GET') {
    if (typeof params.body === 'string') {
      fetchOpts.body = params.body;
    } else {
      fetchOpts.body = JSON.stringify(params.body);
      if (!reqHeaders['Content-Type'] && !reqHeaders['content-type']) {
        reqHeaders['Content-Type'] = 'application/json';
      }
    }
  }

  const res = await fetch(url, fetchOpts);
  const rawText = await res.text();
  const truncated = rawText.length > 8000 ? `${rawText.slice(0, 8000)}... [truncated]` : rawText;

  let parsed = truncated;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    // Keep text response
  }

  return {
    ok: res.ok,
    status: res.status,
    url,
    data: parsed
  };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Integration-Token');
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    res.status(400).json({ ok: false, error: 'Invalid JSON body' });
    return;
  }

  const token = (req.headers['x-integration-token'] || body.token || '').toString().trim();
  const provider = String(body.provider || '').toLowerCase();
  const action = String(body.action || '').toLowerCase();

  try {
    let result;
    if (provider === 'vercel') {
      result = await handleVercel(action, token, body.params || {});
    } else if (provider === 'github') {
      result = await handleGitHub(action, token, body.params || {});
    } else if (provider === 'custom_http') {
      result = await handleCustomHttp(body.params || {});
    } else {
      result = { ok: false, error: `Unsupported integration provider: ${provider}` };
    }
    res.status(200).json(result);
  } catch (err) {
    res.status(502).json({ ok: false, error: err?.message || 'Integration request failed' });
  }
}
